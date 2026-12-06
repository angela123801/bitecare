/*
# Scope profile visibility to each facility

1. Purpose
- Panelists' recommendation: "Health Workers access only their assigned cases",
  and a Facility Administrator manages only their own facility's staff. The
  previous SELECT policy let ANY health worker read EVERY profile in the city,
  including other facilities' staff and every resident's contact details.

2. Security changes (table: profiles, policy: users_read_own_profile)
- Everyone keeps reading their own profile.
- Super Admin keeps reading all profiles (city-wide monitoring is read-only).
- A Facility Administrator reads profiles in their own facility, and only while
  that facility is approved. Residents (role 'user') stay excluded: they were
  never meant to be a directory, and the administrator's facility view is about
  staff management.
- A Health Worker reads profiles of their own facility's staff, so an
  administrator's name or a colleague's contact is reachable, but never the
  resident directory or another facility's staff.

3. Notes
- No grants change. The write policy is untouched: the server-side account
  function already stamps `facility_id` from the creator's own profile and the
  role matrix limits who can create which role.
- Update policies remain as they were, so this change cannot affect the
  password, contact or role flows that already work.
*/

DROP POLICY IF EXISTS "users_read_own_profile" ON profiles;

CREATE POLICY "users_read_own_profile"
ON profiles FOR SELECT
TO authenticated
USING (
  auth.uid() = id
  OR get_my_role() = 'super_admin'
  OR (
    get_my_role() = 'admin'
    AND facility_id = public.my_facility_id()
    AND facility_id IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM healthcare_facilities f
      WHERE f.id = public.my_facility_id()
        AND f.approval_status = 'approved'
    )
  )
  OR (
    get_my_role() = 'health_worker'
    AND role IN ('health_worker', 'admin')
    AND facility_id = public.my_facility_id()
    AND facility_id IS NOT NULL
  )
);
