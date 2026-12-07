/*
# Super Admin becomes sole manager of education content

1. Summary
   The Education feature becomes Super-Admin-managed. Previously Facility
   Administrators ('admin') could also insert, update and delete articles.
   From now on only the Super Admin can add, edit, publish or remove
   educational articles; every other role keeps read access to PUBLISHED
   articles.

2. Tables affected
   - education_content: the three write policies (INSERT, UPDATE, DELETE) are
     recreated scoped to 'super_admin' only. No columns or rows change.

3. Security changes
   - admin_insert_education, admin_update_education and
     admin_delete_education now require get_my_role() = 'super_admin'.
   - read_published_education is unchanged: published articles stay readable
     by every signed-in role (and unpublished drafts remain visible to the
     Super Admin only).
   - Column grants are unchanged: RLS is the gate. Facility Administrators,
     Health Workers and Residents can still SELECT, but every write now fails
     at the database even if a request is crafted directly against the API.

4. Important notes
   - Idempotent: each policy is dropped before it is recreated.
   - Existing articles, drafts and their authors are untouched.
   - No other tables, features or dashboards are affected.
*/

DROP POLICY IF EXISTS "admin_insert_education" ON education_content;
CREATE POLICY "admin_insert_education"
ON education_content FOR INSERT
TO authenticated
WITH CHECK (get_my_role() = 'super_admin');

DROP POLICY IF EXISTS "admin_update_education" ON education_content;
CREATE POLICY "admin_update_education"
ON education_content FOR UPDATE
TO authenticated
USING (get_my_role() = 'super_admin')
WITH CHECK (get_my_role() = 'super_admin');

DROP POLICY IF EXISTS "admin_delete_education" ON education_content;
CREATE POLICY "admin_delete_education"
ON education_content FOR DELETE
TO authenticated
USING (get_my_role() = 'super_admin');