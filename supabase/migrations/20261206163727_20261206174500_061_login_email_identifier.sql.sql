/*
# Allow email as a sign-in identifier for staff accounts

1. Problem
- A self-registered Facility Administrator signs up with an email and
  password, but their auto-generated Staff ID is only shown after the first
  sign-in — which itself required the Staff ID. The sign-in resolver
  (`get_user_by_login_id`) matched Staff IDs and resident phone numbers
  only, so a new administrator could not complete their first sign-in with
  the email they registered.

2. Changes
- `get_user_by_login_id`: adds a final resolution branch matching the
  public profile email (case-insensitive) after the Staff ID and resident
  phone branches. Staff ID remains the first match, so existing behavior is
  unchanged; this only widens what resolves.

3. Security
- Exact, case-insensitive email match only; no partial matching, so accounts
  cannot be enumerated by prefix. No role or privilege change; the function
  keeps its SECURITY DEFINER, fixed search_path, and existing grants.
- Residents who sign in with phone numbers are unaffected: the phone branch
  precedes the email branch, and phone-only accounts (no email) simply skip
  it.
*/

CREATE OR REPLACE FUNCTION public.get_user_by_login_id(p_login_id text)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public'
AS $function$
DECLARE
  v_profile record;
  v_auth_email text;
BEGIN
  SELECT * INTO v_profile FROM public.profiles WHERE staff_id = p_login_id;
  IF FOUND THEN
    SELECT u.email INTO v_auth_email FROM auth.users u WHERE u.id = v_profile.id;
    RETURN json_build_object(
      'id', v_profile.id,
      'email', v_profile.email,
      'auth_email', v_auth_email,
      'staff_id', v_profile.staff_id,
      'role', v_profile.role,
      'full_name', v_profile.full_name,
      'phone', v_profile.phone,
      'is_active', v_profile.is_active
    );
  END IF;

  SELECT * INTO v_profile FROM public.profiles
  WHERE public.normalize_phone(phone) = public.normalize_phone(p_login_id)
  AND role = 'user';
  IF FOUND THEN
    SELECT u.email INTO v_auth_email FROM auth.users u WHERE u.id = v_profile.id;
    RETURN json_build_object(
      'id', v_profile.id,
      'email', v_profile.email,
      'auth_email', v_auth_email,
      'role', v_profile.role,
      'full_name', v_profile.full_name,
      'phone', v_profile.phone,
      'is_active', v_profile.is_active
    );
  END IF;

  SELECT * INTO v_profile FROM public.profiles
  WHERE lower(email) = lower(trim(p_login_id));
  IF FOUND THEN
    SELECT u.email INTO v_auth_email FROM auth.users u WHERE u.id = v_profile.id;
    RETURN json_build_object(
      'id', v_profile.id,
      'email', v_profile.email,
      'auth_email', v_auth_email,
      'staff_id', v_profile.staff_id,
      'role', v_profile.role,
      'full_name', v_profile.full_name,
      'phone', v_profile.phone,
      'is_active', v_profile.is_active
    );
  END IF;

  RETURN json_build_object('error', 'No account found with that ID');
END;
$function$;
