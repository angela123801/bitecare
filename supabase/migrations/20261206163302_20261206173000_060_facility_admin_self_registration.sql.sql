/*
# Facility Administrator self-registration (account first, facility later)

1. Purpose
- Splits the combined "account + facility" registration into two steps:
  a) a visitor creates a Facility Administrator ACCOUNT from the login page;
  b) after signing in, the administrator registers their FACILITY from the
     dashboard. The facility is NOT created or approved during account signup.

2. New Functions
- `claim_facility_admin_role(p_full_name text, p_phone text)`: called right
  after a fresh sign-up. Refuses any account that already picked a role
  (role_selected_at IS NOT NULL), so existing accounts cannot be converted.
  Normalizes and uniqueness-checks the mobile number, sets role='admin',
  records role_selected_at (which also makes the staff-ID trigger allocate a
  Staff ID), syncs the sign-in token's role claim, and writes an audit entry.
  It can ONLY ever produce a Facility Administrator — never a Super Admin or
  Health Worker.
- `register_facility_for_admin(p_facility_name, p_facility_type, p_address,
  p_barangay_id, p_latitude, p_longitude, p_phone)`: called by a signed-in
  Facility Administrator whose account has no facility yet. Rejects non-admin
  callers and admins already linked to a facility; only Animal Bite Centers
  are accepted; rejects duplicate facility names; inserts the facility as
  pending Super Admin approval (same lifecycle as before), links it to the
  caller's profile, and writes the same 'facility_registration_submitted'
  audit entry the previous flow used.

3. Security
- Both functions are SECURITY DEFINER with a fixed search_path, require an
  authenticated session, and are granted EXECUTE to `authenticated` only
  (revoked from PUBLIC and anon).
- Facility linkage still cannot be set by clients directly; the profile
  update happens inside the definer function after its own checks.
- Existing accounts, roles, the approval workflow, and
  `public_complete_facility_registration` (kept for compatibility) untouched.

4. Note
- Re-applies the previous attempt with the corrected GRANT argument order
  (the functions themselves were rolled back with it, so this file is the
  complete definition).
*/

CREATE OR REPLACE FUNCTION public.claim_facility_admin_role(p_full_name text, p_phone text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_phone text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = v_uid AND role_selected_at IS NULL
  ) THEN
    RAISE EXCEPTION 'A role has already been set for this account';
  END IF;

  v_phone := public.normalize_phone(COALESCE(NULLIF(trim(p_phone), ''), ''));
  IF v_phone IS NULL THEN
    RAISE EXCEPTION 'A valid Philippine mobile number is required (for example 09171234567)';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles WHERE phone = v_phone AND id <> v_uid
  ) THEN
    RAISE EXCEPTION 'This mobile number is already registered to another account';
  END IF;

  UPDATE public.profiles
  SET role = 'admin',
      full_name = COALESCE(NULLIF(trim(p_full_name), ''), full_name),
      phone = v_phone,
      role_selected_at = now(),
      updated_at = now()
  WHERE id = v_uid;

  UPDATE auth.users
  SET raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb)
    || jsonb_build_object('role', 'admin')
  WHERE id = v_uid;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
  VALUES (v_uid, 'account_role_selected', 'account', v_uid,
    jsonb_build_object('role', 'admin', 'source', 'facility_admin_registration'));

  RETURN json_build_object('ok', true, 'role', 'admin');
END;
$$;

CREATE OR REPLACE FUNCTION public.register_facility_for_admin(
  p_facility_name text,
  p_facility_type text,
  p_address text,
  p_barangay_id uuid,
  p_latitude double precision,
  p_longitude double precision,
  p_phone text
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_facility_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Unauthorized';
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Profile not found';
  END IF;

  IF v_profile.role IS DISTINCT FROM 'admin' THEN
    RAISE EXCEPTION 'Only a Facility Administrator can register a facility';
  END IF;

  IF v_profile.facility_id IS NOT NULL THEN
    RAISE EXCEPTION 'Your account is already linked to a facility';
  END IF;

  IF COALESCE(trim(p_facility_name), '') = '' THEN
    RAISE EXCEPTION 'Facility name is required';
  END IF;

  IF p_facility_type IS DISTINCT FROM 'animal_bite_center' THEN
    RAISE EXCEPTION 'Only Animal Bite Centers can register in BiteCare';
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
     p_latitude, p_longitude, COALESCE(NULLIF(trim(p_phone), ''), v_profile.phone, ''),
     COALESCE(v_profile.email, ''),
     v_uid, 'unverified', 'pending', 'facility_registration')
  RETURNING id INTO v_facility_id;

  UPDATE public.profiles
  SET facility_id = v_facility_id,
      updated_at = now()
  WHERE id = v_uid;

  INSERT INTO public.audit_logs (actor_id, action, entity_type, entity_id, new_values)
  VALUES (v_uid, 'facility_registration_submitted', 'healthcare_facility', v_facility_id,
    jsonb_build_object('facility_name', trim(p_facility_name), 'role', 'admin'));

  RETURN json_build_object('ok', true, 'facility_id', v_facility_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_facility_admin_role(text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.register_facility_for_admin(text, text, text, uuid, double precision, double precision, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_facility_admin_role(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_facility_for_admin(text, text, text, uuid, double precision, double precision, text) TO authenticated;
