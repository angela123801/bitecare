/*
# Enforce ABC-only facility registration at the database level

1. Purpose
- The facility registration screen was already locked to "Animal Bite Center";
  this closes the same door server-side, so a hand-crafted API call cannot
  register a hospital, health center, veterinary clinic or any other facility
  type into BiteCare.

2. Changes
- Recreate `public_complete_facility_registration` with the facility-type
  whitelist narrowed to exactly 'animal_bite_center'. Everything else
  (session + first-role check, name validation, duplicate-name check,
  pending approval default, admin role assignment, audit log) is unchanged.

3. Notes
- No data changes; purely a validation tightening inside the function.
*/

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
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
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
$function$;
