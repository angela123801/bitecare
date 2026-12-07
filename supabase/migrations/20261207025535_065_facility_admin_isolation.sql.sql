/*
# Facility-level data isolation for Facility Administrators

1. Summary
   A Facility Administrator must only be able to reach the ONE Animal Bite
   Center officially linked to their account (their profile's facility_id).
   Previously the 'admin' role could read, update, insert and delete ANY
   facility row. This migration narrows those database permissions:

   - READ: an administrator sees their own linked facility (plus the public
     list of approved, active centers everyone sees). Other facilities'
     management rows are no longer reachable, including through direct API
     calls.
   - UPDATE: restricted to the administrator's own linked facility row, so
     they can still maintain their center's details (hours, contact, etc.).
   - INSERT / DELETE: direct inserts and deletes by administrators are
     removed. Facility registration already runs exclusively through the
     audited server function register_facility_for_admin (which refuses
     duplicates and only registers the administrator's own center), and no
     screen deletes facilities. The Super Admin's read-only posture and the
     approval function review_facility_registration are untouched.

2. Tables affected
   - healthcare_facilities: policies admin_insert_facilities and
     admin_delete_facilities are dropped; admin_update_facilities and
     read_active_facilities are recreated with facility scoping.

3. Security changes
   - read_active_facilities admin branch: was "admins see every facility";
     now "admins see their own linked facility" (id = my_facility_id()).
   - admin_update_facilities: now requires the target row to be the
     administrator's own facility.
   - Public (anon) map visibility of approved + active centers is unchanged.

4. Important notes
   - No rows, columns or grants change; only the four policies are rewritten.
   - Other features that read facilities under the administrator's session
     (report intake checks, the registration RPC, the map) keep working: the
     intake checks reference the administrator's OWN facility, and the RPCs
     are SECURITY DEFINER.
   - Idempotent: each policy is dropped before it is recreated.
*/

DROP POLICY IF EXISTS "admin_insert_facilities" ON healthcare_facilities;
DROP POLICY IF EXISTS "admin_delete_facilities" ON healthcare_facilities;

DROP POLICY IF EXISTS "admin_update_facilities" ON healthcare_facilities;
CREATE POLICY "admin_update_facilities"
ON healthcare_facilities FOR UPDATE
TO authenticated
USING (get_my_role() = 'admin' AND id = my_facility_id())
WITH CHECK (get_my_role() = 'admin' AND id = my_facility_id());

DROP POLICY IF EXISTS "read_active_facilities" ON healthcare_facilities;
CREATE POLICY "read_active_facilities"
ON healthcare_facilities FOR SELECT
TO anon, authenticated
USING (
  ((is_active = true) AND (approval_status = 'approved'::text))
  OR (get_my_role() = 'super_admin')
  OR (get_my_role() = 'admin' AND id = my_facility_id())
);