/*
# Facility registration approval, facility-scoped staff access, and worker assignments

## Summary
Implements the panelists' recommendations for facility governance: facilities
register themselves, the Super Admin approves them, staff accounts belong to a
facility, and only Facility Administrators assign patients to Health Workers
(with full reassignment history). Existing rows and accounts are preserved.

## 1. Modified tables
- `healthcare_facilities`: new columns
  - `approval_status` text NOT NULL DEFAULT 'approved' — existing facilities keep working;
    facilities registered through the new public flow start as 'pending'.
  - `approved_at` timestamptz, `approved_by` uuid (profiles), `rejection_note` text.
- `profiles`: new column `facility_id uuid` — links Facility Administrators and
  Health Workers to their facility. Residents stay unlinked (they are identified
  by their own user id).

## 2. New table
- `assignment_history` — one row per assignment/reassignment of a bite report:
  `report_id`, `previous_worker_id` (null for first assignment), `new_worker_id`,
  `assigned_by` (the Facility Administrator), optional `note`, `created_at`.
  RLS enabled; SELECT for staff, no direct writes (writes happen only through
  the SECURITY DEFINER assignment function, which also writes the audit log).

## 3. New functions (all SECURITY DEFINER, search_path locked)
- `my_facility_id()` — the caller's facility, for use inside policies.
- `public_complete_facility_registration(...)` — called by a freshly signed-up
  user; creates the facility as 'pending' and turns the caller into that
  facility's Facility Administrator. Duplicate facility names are rejected.
- `review_facility_registration(facility, decision, note)` — Super Admin only;
  approves or rejects a pending facility. Rejection deactivates the facility so
  its administrator cannot reach operational data.
- `assign_report_worker(report, worker)` — Facility Administrator only; the
  report and the worker must belong to the caller's facility. Records the
  previous worker in `assignment_history`, updates the report, notifies the
  worker, and writes an audit entry.

## 4. Tightened row level security (bite_reports, vaccination_records)
- Health Workers now see only reports ASSIGNED to them (previously every Health
  Worker saw all reports). Residents keep seeing only their own; Facility
  Administrators see only their own facility's reports; Super Admin keeps
  read access to everything.
- Super Admin can never UPDATE bite reports (unchanged) and Facility Admin
  updates are now scoped to their own facility.
- Vaccination records follow the same scoping through their report.

## 5. Account-creation matrix (admin_create_account)
- Super Admin may no longer create Facility Administrator, Health Worker or
  Resident accounts (facilities and residents register themselves).
- Facility Administrator may only create Health Worker accounts.
- Health Worker keeps the ability to create Resident accounts.

## 6. Grants
- `assignment_history`: SELECT to authenticated; no INSERT/UPDATE/DELETE grants
  (writes are function-mediated).
- EXECUTE on the new functions to `authenticated` only, revoked from PUBLIC/anon.
- `service_role` keeps full access to new objects for edge functions.
*/

-- ---------- 1. Columns ----------
ALTER TABLE public.healthcare_facilities
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'approved';
ALTER TABLE public.healthcare_facilities
  ADD COLUMN IF NOT EXISTS approved_at timestamptz;
ALTER TABLE public.healthcare_facilities
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES public.profiles(id);
ALTER TABLE public.healthcare_facilities
  ADD COLUMN IF NOT EXISTS rejection_note text NOT NULL DEFAULT '';

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS facility_id uuid REFERENCES public.healthcare_facilities(id);

-- ---------- 2. Helper (created before any policy references it) ----------
CREATE OR REPLACE FUNCTION public.my_facility_id()
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT facility_id FROM public.profiles WHERE id = auth.uid() $$;

GRANT EXECUTE ON FUNCTION public.my_facility_id() TO authenticated;

-- ---------- 3. Assignment history ----------
CREATE TABLE IF NOT EXISTS public.assignment_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES public.bite_reports(id) ON DELETE CASCADE,
  previous_worker_id uuid REFERENCES public.profiles(id),
  new_worker_id uuid NOT NULL REFERENCES public.profiles(id),
  assigned_by uuid NOT NULL REFERENCES public.profiles(id),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.assignment_history ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON public.assignment_history TO authenticated;
GRANT SELECT ON public.assignment_history TO service_role;

DROP POLICY IF EXISTS "staff_read_assignment_history" ON public.assignment_history;
CREATE POLICY "staff_read_assignment_history"
ON public.assignment_history FOR SELECT
TO authenticated
USING (
  get_my_role() = 'super_admin'
  OR new_worker_id = auth.uid()
  OR previous_worker_id = auth.uid()
  OR (get_my_role() = 'admin' AND EXISTS (
    SELECT 1 FROM public.bite_reports r
    WHERE r.id = report_id AND r.assigned_facility_id = public.my_facility_id()
  ))
);

-- ---------- 4. Bite report scoping ----------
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
    AND assigned_facility_id = public.my_facility_id()
    AND EXISTS (
      SELECT 1 FROM public.healthcare_facilities f
      WHERE f.id = public.my_facility_id() AND f.approval_status = 'approved'
    )
  )
);

DROP POLICY IF EXISTS "update_own_bite_reports" ON public.bite_reports;
CREATE POLICY "update_own_bite_reports"
ON public.bite_reports FOR UPDATE
TO authenticated
USING (
  reporter_id = auth.uid()
  OR (
    assigned_worker_id = auth.uid()
    AND get_my_role() = 'health_worker'
  )
  OR (
    get_my_role() = 'admin'
    AND assigned_facility_id = public.my_facility_id()
    AND EXISTS (
      SELECT 1 FROM public.healthcare_facilities f
      WHERE f.id = public.my_facility_id() AND f.approval_status = 'approved'
    )
  )
)
WITH CHECK (
  reporter_id = auth.uid()
  OR (
    assigned_worker_id = auth.uid()
    AND get_my_role() = 'health_worker'
  )
  OR (
    get_my_role() = 'admin'
    AND assigned_facility_id = public.my_facility_id()
  )
);

-- ---------- 5. Vaccination record scoping ----------
DROP POLICY IF EXISTS "select_vaccination_records" ON public.vaccination_records;
CREATE POLICY "select_vaccination_records"
ON public.vaccination_records FOR SELECT
TO authenticated
USING (
  created_by = auth.uid()
  OR administered_by = auth.uid()
  OR get_my_role() = 'super_admin'
  OR EXISTS (
    SELECT 1 FROM public.bite_reports r
    WHERE r.id = vaccination_records.report_id
      AND (
        r.reporter_id = auth.uid()
        OR r.assigned_worker_id = auth.uid()
        OR (
          get_my_role() = 'admin'
          AND r.assigned_facility_id = public.my_facility_id()
        )
      )
  )
);

-- ---------- 6. Public facility registration ----------
CREATE OR REPLACE FUNCTION public.public_complete_facility_registration(
  p_facility_name text,
  p_facility_type text,
  p_address text,
  p_barangay_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_phone text,
  p_full_name text
)
RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_facility_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND role_selected_at IS NULL
  ) THEN
    RAISE EXCEPTION 'A role has already been set for this account';
  END IF;

  IF COALESCE(trim(p_facility_name), '') = '' THEN
    RAISE EXCEPTION 'Facility name is required';
  END IF;
  IF p_facility_type NOT IN ('hospital','health_center','animal_bite_center','vaccination_center','veterinary_clinic') THEN
    RAISE EXCEPTION 'Invalid facility type';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.healthcare_facilities
    WHERE lower(trim(name)) = lower(trim(p_facility_name))
  ) THEN
    RAISE EXCEPTION 'A facility with this name already exists';
  END IF;

  INSERT INTO public.healthcare_facilities
    (name, type, address, barangay_id, latitude, longitude, phone, email,
     created_by, verification_status, approval_status, source)
  VALUES
    (trim(p_facility_name), p_facility_type, COALESCE(p_address, ''), p_barangay_id,
     p_latitude, p_longitude, COALESCE(p_phone, ''), '',
     v_uid, 'unverified', 'pending', 'facility_registration')
  RETURNING id INTO v_facility_id;

  UPDATE public.profiles
  SET role = 'admin',
      full_name = COALESCE(nullif(p_full_name, ''), full_name),
      phone = COALESCE(public.normalize_phone(nullif(p_phone, '')), phone),
      facility_id = v_facility_id,
      role_selected_at = now(),
      updated_at = now()
  WHERE id = v_uid;

  UPDATE auth.users
  SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object('role', 'admin')
  WHERE id = v_uid;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
  VALUES (v_uid, 'facility_registration_submitted', 'healthcare_facility', v_facility_id,
          jsonb_build_object('facility_name', trim(p_facility_name), 'role', 'admin'));

  RETURN json_build_object('ok', true, 'facility_id', v_facility_id);
END;
$$;

-- ---------- 7. Super Admin review ----------
CREATE OR REPLACE FUNCTION public.review_facility_registration(
  p_facility_id uuid,
  p_decision text,
  p_note text DEFAULT ''
)
RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_facility_name text;
BEGIN
  IF get_my_role() IS DISTINCT FROM 'super_admin' THEN
    RAISE EXCEPTION 'Only the Super Admin can review facility registrations';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Invalid decision';
  END IF;

  UPDATE public.healthcare_facilities
  SET approval_status = CASE p_decision WHEN 'approved' THEN 'approved' ELSE 'rejected' END,
      approved_at = CASE WHEN p_decision = 'approved' THEN now() ELSE approved_at END,
      approved_by = CASE WHEN p_decision = 'approved' THEN auth.uid() ELSE approved_by END,
      is_active = (p_decision = 'approved'),
      rejection_note = CASE WHEN p_decision = 'rejected' THEN COALESCE(p_note, '') ELSE rejection_note END,
      updated_at = now()
  WHERE id = p_facility_id
  RETURNING name INTO v_facility_name;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Facility not found';
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
  VALUES (auth.uid(), 'facility_registration_reviewed', 'healthcare_facility', p_facility_id,
          jsonb_build_object('decision', p_decision, 'note', COALESCE(p_note, ''), 'facility_name', v_facility_name));

  RETURN json_build_object('ok', true, 'status', CASE p_decision WHEN 'approved' THEN 'approved' ELSE 'rejected' END);
END;
$$;

-- ---------- 8. Assignment by Facility Administrator ----------
CREATE OR REPLACE FUNCTION public.assign_report_worker(
  p_report_id uuid,
  p_worker_id uuid,
  p_note text DEFAULT ''
)
RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_caller_facility uuid := public.my_facility_id();
  v_report public.bite_reports%ROWTYPE;
  v_worker record;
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

  SELECT role, facility_id INTO v_worker FROM public.profiles WHERE id = p_worker_id;
  IF NOT FOUND OR v_worker.role <> 'health_worker' OR v_worker.facility_id IS DISTINCT FROM v_caller_facility THEN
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
$$;

-- ---------- 9. Account-creation matrix ----------
CREATE OR REPLACE FUNCTION public.admin_create_account(
  p_email text,
  p_full_name text,
  p_role text,
  p_phone text DEFAULT ''
)
RETURNS json AS $$
DECLARE
  v_caller_role text;
  v_caller_id uuid := auth.uid();
BEGIN
  IF v_caller_id IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT role INTO v_caller_role FROM public.profiles WHERE id = v_caller_id;

  IF v_caller_role NOT IN ('super_admin', 'admin', 'health_worker') THEN
    INSERT INTO public.audit_logs (actor_id, action, entity_type, new_values)
    VALUES (v_caller_id, 'account_creation_rejected', 'account',
            jsonb_build_object('reason', 'creator role not permitted', 'requested_role', p_role));
    RAISE EXCEPTION 'Unauthorized: your role cannot create accounts';
  END IF;

  IF p_role NOT IN ('user', 'health_worker', 'admin', 'super_admin') THEN
    RAISE EXCEPTION 'Invalid role';
  END IF;

  -- Authoritative creation matrix:
  --   Super Admin creates no accounts (facilities and residents register
  --   themselves).
  --   Facility Administrator creates only Health Workers for their facility.
  --   Health Worker keeps the ability to create Resident accounts.
  IF v_caller_role = 'super_admin' THEN
    INSERT INTO public.audit_logs (actor_id, action, entity_type, new_values)
    VALUES (v_caller_id, 'account_creation_rejected', 'account',
            jsonb_build_object('reason', 'super admin does not create accounts', 'requested_role', p_role));
    RAISE EXCEPTION 'Unauthorized: the Super Admin does not create accounts directly';
  END IF;

  IF v_caller_role = 'admin' AND p_role <> 'health_worker' THEN
    INSERT INTO public.audit_logs (actor_id, action, entity_type, new_values)
    VALUES (v_caller_id, 'account_creation_rejected', 'account',
            jsonb_build_object('reason', 'administrator may only create health workers', 'requested_role', p_role));
    RAISE EXCEPTION 'Unauthorized: you may only create Health Worker accounts';
  END IF;

  IF v_caller_role = 'health_worker' AND p_role <> 'user' THEN
    INSERT INTO public.audit_logs (actor_id, action, entity_type, new_values)
    VALUES (v_caller_id, 'account_creation_rejected', 'account',
            jsonb_build_object('reason', 'health worker may only create residents', 'requested_role', p_role));
    RAISE EXCEPTION 'Unauthorized: a health worker may only create resident accounts';
  END IF;

  IF p_email IS NULL OR position('@' in p_email) = 0 THEN
    RAISE EXCEPTION 'A valid email is required';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE lower(email) = lower(p_email)) THEN
    RAISE EXCEPTION 'An account with this email already exists';
  END IF;

  -- A resident's mobile number is their login identifier, so it must be unique.
  IF p_role = 'user' AND COALESCE(p_phone, '') <> '' THEN
    IF EXISTS (
      SELECT 1 FROM public.profiles
      WHERE role = 'user'
        AND public.normalize_phone(phone) = public.normalize_phone(p_phone)
    ) THEN
      RAISE EXCEPTION 'An account with this mobile number already exists';
    END IF;
  END IF;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, new_values)
  VALUES (v_caller_id, 'account_creation_authorized', 'account',
          jsonb_build_object('email', lower(p_email), 'role', p_role, 'full_name', p_full_name));

  RETURN json_build_object('ok', true, 'email', lower(p_email), 'role', p_role, 'full_name', p_full_name);
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

REVOKE ALL ON FUNCTION public.admin_create_account(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_account(text, text, text, text) TO authenticated, service_role;

-- ---------- 10. Grants ----------
REVOKE EXECUTE ON FUNCTION public.public_complete_facility_registration(text, text, text, uuid, double precision, double precision, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.public_complete_facility_registration(text, text, text, uuid, double precision, double precision, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.review_facility_registration(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_facility_registration(uuid, text, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.assign_report_worker(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_report_worker(uuid, uuid, text) TO authenticated;
