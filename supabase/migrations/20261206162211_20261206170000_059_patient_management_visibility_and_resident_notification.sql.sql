/*
# Fix Patient Management: admin intake visibility + resident notifications

1. Problem (root causes)
- The admin SELECT policy on `bite_reports` only allowed a Facility Administrator
  to see reports already linked to their facility (`assigned_facility_id = my_facility_id()`).
  Brand-new patient reports have no facility yet, so the Patient Management list
  was permanently empty and no assignment could ever start.
- The `assign_report_worker` function notified only the health worker; the
  resident who reported the case was never notified (missing requirement).

2. Changes
- `bite_reports` policy "select_bite_reports": the admin branch now also matches
  reports with NO facility (`assigned_facility_id IS NULL`), so new/intake cases
  appear in Patient Management for admins of approved facilities. The approved
  facility EXISTS check is unchanged. Reporter, assigned-worker, and Super Admin
  branches are unchanged.
- `assign_report_worker`: after the health-worker notification, insert one
  notification for the reporter (when the report has a reporter account and the
  reporter is not the assigned worker themselves), announcing the assignment or
  reassignment. Audit and assignment-history behavior is unchanged.

3. Security
- Intake visibility is admin-only and still requires the caller's own facility
  to be approved; workers and residents see only their own/assigned reports.
- No grants changed (function privileges are preserved by CREATE OR REPLACE).
*/

DROP POLICY IF EXISTS "select_bite_reports" ON public.bite_reports;
CREATE POLICY "select_bite_reports"
ON public.bite_reports FOR SELECT
TO authenticated
USING (
  reporter_id = auth.uid()
  OR assigned_worker_id = auth.uid()
  OR get_my_role() = 'super_admin'
  OR (
    get_my_role() = 'admin'
    AND (assigned_facility_id = my_facility_id() OR assigned_facility_id IS NULL)
    AND EXISTS (
      SELECT 1 FROM public.healthcare_facilities f
      WHERE f.id = my_facility_id()
        AND f.approval_status = 'approved'
    )
  )
);

CREATE OR REPLACE FUNCTION public.assign_report_worker(p_report_id uuid, p_worker_id uuid, p_note text DEFAULT '')
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_caller_facility uuid := public.my_facility_id();
  v_report public.bite_reports%ROWTYPE;
  v_worker record;
  v_facility record;
  v_previous uuid;
BEGIN
  IF get_my_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only the Facility Administrator can assign patients';
  END IF;

  IF v_caller_facility IS NULL THEN
    RAISE EXCEPTION 'Your account is not linked to a facility';
  END IF;

  SELECT type, approval_status, is_active INTO v_facility
  FROM public.healthcare_facilities WHERE id = v_caller_facility;
  IF NOT FOUND
    OR v_facility.type <> 'animal_bite_center'
    OR v_facility.approval_status <> 'approved'
    OR v_facility.is_active <> true THEN
    RAISE EXCEPTION 'Patient assignments are only available at approved Animal Bite Centers';
  END IF;

  SELECT * INTO v_report FROM public.bite_reports WHERE id = p_report_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;

  -- First assignment: adopt an unlinked case into the caller's facility.
  -- A case already owned by a different facility is rejected as before.
  IF v_report.assigned_facility_id IS NULL THEN
    UPDATE public.bite_reports
    SET assigned_facility_id = v_caller_facility
    WHERE id = p_report_id;
    v_report.assigned_facility_id := v_caller_facility;
  ELSIF v_report.assigned_facility_id IS DISTINCT FROM v_caller_facility THEN
    RAISE EXCEPTION 'This report does not belong to your facility';
  END IF;

  SELECT role, facility_id, is_active INTO v_worker
  FROM public.profiles WHERE id = p_worker_id;
  IF NOT FOUND OR v_worker.role <> 'health_worker'
    OR v_worker.facility_id IS DISTINCT FROM v_caller_facility
    OR v_worker.is_active <> true THEN
    RAISE EXCEPTION 'Selected health worker does not belong to your facility';
  END IF;

  v_previous := v_report.assigned_worker_id;
  IF v_previous IS NOT DISTINCT FROM p_worker_id THEN
    RAISE EXCEPTION 'This health worker is already assigned';
  END IF;

  UPDATE public.bite_reports
  SET assigned_worker_id = p_worker_id, updated_at = now()
  WHERE id = p_report_id;

  INSERT INTO public.assignment_history (report_id, previous_worker_id, new_worker_id, assigned_by, note)
  VALUES (p_report_id, v_previous, p_worker_id, auth.uid(), COALESCE(p_note, ''));

  INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id)
  VALUES (
    p_worker_id,
    CASE WHEN v_previous IS NULL THEN 'New patient assignment' ELSE 'Case reassigned to you' END,
    CASE WHEN v_previous IS NULL
      THEN 'A patient has been assigned to you for case management.'
      ELSE 'A patient case has been reassigned to you.' END,
    'assignment',
    'bite_report',
    p_report_id
  );

  -- Notify the resident who reported the case (when the report has a reporter
  -- account that is not the assigned worker themselves).
  IF v_report.reporter_id IS NOT NULL AND v_report.reporter_id <> p_worker_id THEN
    INSERT INTO public.notifications (user_id, title, message, type, reference_type, reference_id)
    VALUES (
      v_report.reporter_id,
      CASE WHEN v_previous IS NULL
        THEN 'Health Worker assigned to your case'
        ELSE 'Your case has a new Health Worker' END,
      CASE WHEN v_previous IS NULL
        THEN 'A Health Worker has been assigned to your animal bite report and will contact you with next steps.'
        ELSE 'A new Health Worker has been assigned to your animal bite report.' END,
      'assignment',
      'bite_report',
      p_report_id
    );
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
  VALUES (auth.uid(), 'patient_assignment', 'bite_report', p_report_id,
    jsonb_build_object(
      'previous_worker_id', v_previous,
      'new_worker_id', p_worker_id,
      'facility_id', v_caller_facility,
      'note', COALESCE(p_note, '')
    ));

  RETURN json_build_object('ok', true, 'previous_worker_id', v_previous, 'new_worker_id', p_worker_id);
END;
$$;
