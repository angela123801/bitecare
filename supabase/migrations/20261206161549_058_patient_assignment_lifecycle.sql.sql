/*
# Patient assignment management: facility admission + worker auto-claim

1. Purpose
- The panelists' patient-assignment feature needs a complete, server-enforced
  lifecycle for how a patient case reaches a facility and then a Health
  Worker. Two gaps existed:
    a) Clients had lost the ability to set `assigned_facility_id` on
       `bite_reports` at all (it was revoked to stop forged assignments), so
       a Facility Administrator could not admit a NEW patient case into their
       center. Without this, new reports can never be assigned a worker.
    b) `assign_report_worker` required the report to ALREADY belong to the
       caller's facility, so there was no legitimate path for (a) to happen.

2. New function: `admit_report_to_facility(p_report_id uuid)`
- Callable only by a signed-in Facility Administrator ('admin') whose
  facility is an approved, active Animal Bite Center.
- Moves a patient case into the caller's facility by setting
  `assigned_facility_id` — but only when the case is not yet owned by any
  facility (NULL). Cases already admitted to another center can never be
  taken over; that is a conflict and is rejected.
- Writes an audit-log entry for the admission. Returns the report id.

3. Modified function: `assign_report_worker`
- Unchanged behavior for reports already assigned to a worker (reassignment
  with history, notification to the new worker, audit entry).
- New behavior for a case with NO worker yet (first assignment): the case
  does not yet need to be admitted — the function now admits it to the
  caller's facility automatically when `assigned_facility_id` is NULL, so
  "assign" is a single action for the administrator. If the case already
  belongs to a DIFFERENT facility, it is still rejected exactly as before.
  History rows for a first assignment record NULL previous worker.

4. New function: `claim_assigned_reports()` (Health Worker convenience)
- Callable by a signed-in health_worker. Reports that reference the worker
  (`assigned_worker_id = auth.uid()`) but are not yet linked to the worker's
  facility (historical or cross-facility edge cases) are adopted into the
  worker's facility. This keeps a worker's own case list consistent with the
  facility-scoping rules. Returns the number of reports claimed. Writes one
  audit entry per claim.

5. Security
- All functions are SECURITY DEFINER with a fixed search_path, the
  established pattern in this schema. Role/facility checks are inside the
  function bodies, so no new client-facing write path is opened: anon and
  authenticated still cannot write `assigned_facility_id` or
  `assigned_worker_id` directly (column grants stay revoked).
- EXECUTE on the two new functions is revoked from PUBLIC/anon and granted
  to authenticated only. `assign_report_worker` keeps its existing grants.

6. Notes
- No existing rows are changed by this migration; the functions act only
  when an administrator or worker actually invokes them.
- Assignment history, notifications, and all existing modules are untouched.
*/

CREATE OR REPLACE FUNCTION public.admit_report_to_facility(p_report_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_caller_facility uuid := public.my_facility_id();
  v_report public.bite_reports%ROWTYPE;
  v_facility record;
BEGIN
  IF get_my_role() IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only the Facility Administrator can admit patients';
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
    RAISE EXCEPTION 'Patient management is only available at approved Animal Bite Centers';
  END IF;

  SELECT * INTO v_report FROM public.bite_reports WHERE id = p_report_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;

  IF v_report.assigned_facility_id IS NOT NULL THEN
    IF v_report.assigned_facility_id = v_caller_facility THEN
      RETURN json_build_object('ok', true, 'already', true);
    END IF;
    RAISE EXCEPTION 'This patient case already belongs to another facility';
  END IF;

  UPDATE public.bite_reports
  SET assigned_facility_id = v_caller_facility, updated_at = now()
  WHERE id = p_report_id;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
  VALUES (auth.uid(), 'patient_admitted', 'bite_report', p_report_id,
    jsonb_build_object('facility_id', v_caller_facility));

  RETURN json_build_object('ok', true, 'already', false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.claim_assigned_reports()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_facility uuid;
  v_count integer := 0;
BEGIN
  IF get_my_role() IS DISTINCT FROM 'health_worker' THEN
    RAISE EXCEPTION 'Only Health Workers can claim their assigned cases';
  END IF;

  SELECT facility_id INTO v_facility FROM public.profiles WHERE id = auth.uid();
  IF v_facility IS NULL THEN
    RETURN 0;
  END IF;

  WITH claimed AS (
    UPDATE public.bite_reports
    SET assigned_facility_id = v_facility, updated_at = now()
    WHERE assigned_worker_id = auth.uid()
      AND assigned_facility_id IS NULL
    RETURNING id
  )
  SELECT count(*) INTO v_count FROM claimed;

  IF v_count > 0 THEN
    INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
    SELECT auth.uid(), 'case_claimed_for_facility', 'bite_report', r.id,
      jsonb_build_object('facility_id', v_facility)
    FROM public.bite_reports r
    WHERE r.assigned_worker_id = auth.uid() AND r.assigned_facility_id = v_facility;
  END IF;

  RETURN v_count;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admit_report_to_facility(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admit_report_to_facility(uuid) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.claim_assigned_reports() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_assigned_reports() TO authenticated;

CREATE OR REPLACE FUNCTION public.assign_report_worker(
  p_report_id uuid,
  p_worker_id uuid,
  p_note text DEFAULT ''
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
$function$;
