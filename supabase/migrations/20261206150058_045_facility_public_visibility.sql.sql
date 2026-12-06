/*
# Hide unapproved facilities from public map visibility

1. Purpose
- Facilities that registered through the public form start as `pending` and may
  also end up `rejected`. The previous public read policy (`read_active_facilities`)
  showed every active facility to everyone, including unapproved ones.
- Approved facilities (all 24 existing ones, which defaulted to `approved`)
  remain publicly visible exactly as before.

2. Security changes
- Recreate `read_active_facilities` on `healthcare_facilities` so anonymous and
  non-staff users only see active AND approved facilities.
- Administrators and Super Admins keep full read access to all facilities so
  they can review pending registrations.

3. Notes
- No grants change: the existing table grants already include SELECT for anon
  and authenticated; RLS alone decides visibility.
*/

DROP POLICY IF EXISTS "read_active_facilities" ON healthcare_facilities;

CREATE POLICY "read_active_facilities"
ON healthcare_facilities FOR SELECT
TO anon, authenticated
USING (
  (
    is_active = true
    AND approval_status = 'approved'
  )
  OR get_my_role() = ANY (ARRAY['admin'::text, 'super_admin'::text])
);
