/*
# Staff Login ID returned by Facility Administrator self-registration

1. Problem
- When a visitor self-registers a Facility Administrator account, the
  database correctly generates a unique Staff Login ID (BC-ADM-XXXXXX) via
  the `set_staff_id` trigger when `claim_facility_admin_role` sets
  role = 'admin'. However, the function returned only `{ok, role}`, so the
  registration success screen could never display the ID — the very screen
  where the new administrator must be told to save it.

2. Changes
- `claim_facility_admin_role(p_full_name text, p_phone text)`:
  - After the role update, reads the profile's `staff_id` and RETURNS it in
    the JSON result (`staff_id` field) alongside `ok` and `role`.
  - Adds a safety backstop: if the profile somehow has no Staff ID after the
    update (for example, a profile created before the trigger existed), it
    allocates one through the existing `generate_staff_id('admin')`
    sequence-backed generator and saves it. Existing IDs are never
    regenerated — the backstop only runs when `staff_id IS NULL`.
- No table, column, or row changes. Existing accounts (including their IDs,
  roles, and facility links) are untouched.

3. Security
- Same function signature, same SECURITY DEFINER with a fixed search_path,
  same authentication requirement (`auth.uid()` must be present), same
  grants: EXECUTE revoked from PUBLIC and anon, granted to `authenticated`
  only. The function still refuses accounts that already chose a role.
- Re-running this migration is safe (CREATE OR REPLACE).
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
  v_staff_id text;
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

  -- The set_staff_id trigger assigns the ID when role changes to 'admin'.
  SELECT staff_id INTO v_staff_id FROM public.profiles WHERE id = v_uid;

  -- Backstop for profiles created before the trigger existed: allocate once.
  IF v_staff_id IS NULL THEN
    v_staff_id := public.generate_staff_id('admin');
    UPDATE public.profiles SET staff_id = v_staff_id, updated_at = now() WHERE id = v_uid;
  END IF;

  RETURN json_build_object('ok', true, 'role', 'admin', 'staff_id', v_staff_id);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_facility_admin_role(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_facility_admin_role(text, text) TO authenticated;
