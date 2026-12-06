/*
# ABC Centers only across Map, Navigation and Report a Bite

1. Purpose
- Per the final evaluation recommendations, ONLY registered and Super
  Admin-approved Animal Bite Centers (ABC Centers) may appear anywhere in the
  system: map markers, the facility directory, navigation/directions targets,
  and any place a facility can be chosen or counted. Hospitals, health centers,
  veterinary clinics and other establishments are no longer offered to any
  role — including Super Admin, Facility Administrator, Health Worker and
  Resident.

2. New view: `approved_abc_facilities`
- The single centralized, database-level source of "facilities the app may
  show or offer". It exposes exactly the facility columns the map already
  selects and only the rows where:
    - facility type = 'animal_bite_center'
    - approval_status = 'approved'
    - is_active = true
- Pending, rejected, inactive and unregistered facilities can never come back
  through this view, no matter which role reads it.
- The view runs with invoker rights (`security_invoker = true`), so row level
  security on `healthcare_facilities` still applies on top: residents and the
  public see only approved+active ABCs (their policy already says so), while
  staff roles cannot widen the facility-type or approval filter either — the
  view's WHERE clause is applied after RLS.
- Nothing is deleted: the 12 health centers and 8 hospitals stay in
  `healthcare_facilities`, untouched and still visible to the Super Admin's
  facility management screen, which keeps reading the base table.

3. Security changes
- Add SELECT grants on the view for anon and authenticated (RLS still scopes
  the rows). No writes are possible on a plain view.
- Recreate `assign_report_worker` with one additional guard: the caller's
  facility must itself be an approved and active Animal Bite Center. A
  Facility Administrator of any other facility type (or an unapproved one)
  can no longer take patient assignments. All previous checks (admin-only
  caller, report belongs to caller's facility, worker belongs to the same
  facility, no same-worker reassignment, history/notification/audit writes)
  are unchanged.
- Revoke the client-side INSERT column grants on `bite_reports` for
  `assigned_facility_id` and `assigned_worker_id`. Facility and worker
  assignment is exclusively the job of `assign_report_worker` (and existing
  server workflows), so a resident or health worker can no longer hand-craft
  an insert pointing a report at a non-ABC facility. Legitimate INSERTs of
  reports by residents are unaffected — those columns were never part of the
  report form.

4. Notes
- No rows are modified or deleted; historical bite reports and their facility
  references are preserved exactly as they are.
- Existing role-based permissions and patient-privacy policies are untouched.
*/

CREATE OR REPLACE VIEW public.approved_abc_facilities
WITH (security_invoker = true) AS
SELECT
  f.id,
  f.name,
  f.type,
  f.address,
  f.latitude,
  f.longitude,
  f.phone,
  f.operating_hours,
  f.services,
  f.is_active,
  f.is_abtc,
  f.verification_status,
  f.source,
  f.barangay_id,
  f.approval_status,
  f.created_at
FROM public.healthcare_facilities f
WHERE f.type = 'animal_bite_center'
  AND f.approval_status = 'approved'
  AND f.is_active = true;

GRANT SELECT ON public.approved_abc_facilities TO anon, authenticated;

-- Facility/worker assignment columns are server-managed only.
REVOKE INSERT (assigned_facility_id) ON bite_reports FROM anon, authenticated;
REVOKE INSERT (assigned_worker_id) ON bite_reports FROM anon, authenticated;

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

  SELECT * INTO v_report FROM public.bite_reports WHERE id = p_report_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;

  IF v_report.assigned_facility_id IS DISTINCT FROM v_caller_facility THEN
    RAISE EXCEPTION 'This report does not belong to your facility';
  END IF;

  SELECT role, facility_id INTO v_worker
  FROM public.profiles WHERE id = p_worker_id;
  IF NOT FOUND OR v_worker.role <> 'health_worker'
     OR v_worker.facility_id IS DISTINCT FROM v_caller_facility THEN
    RAISE EXCEPTION 'Selected health worker does not belong to your facility';
  END IF;

  -- Only approved, active Animal Bite Centers can hold patient assignments.
  SELECT type, approval_status, is_active INTO v_facility
  FROM public.healthcare_facilities WHERE id = v_caller_facility;
  IF NOT FOUND
     OR v_facility.type <> 'animal_bite_center'
     OR v_facility.approval_status <> 'approved'
     OR v_facility.is_active <> true THEN
    RAISE EXCEPTION 'Patient assignments are only available at approved Animal Bite Centers';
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
    'New patient assignment',
    'A patient has been assigned to you for case management.',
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
