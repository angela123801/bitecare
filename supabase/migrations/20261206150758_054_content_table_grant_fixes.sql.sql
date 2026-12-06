/*
# Close grant gaps on remaining content and audit tables

1. Purpose
- Two gaps remain from the default CRUD grants:
  a) `staff_id_sequences` is a system counter for Staff IDs. Its SELECT policy
     denies everyone (`USING (false)`), but the INSERT/UPDATE/DELETE grants
     could still let a client corrupt the counter if RLS were ever loosened.
  b) `bite_report_status_history` has correct INSERT/UPDATE/DELETE policies,
     but the table-level UPDATE/DELETE grants let a client attempt row edits
     that policy denies. Narrowing the grant to match the app's real usage
     (read + insert) fails fast instead of relying on the policy layer alone.

2. Security changes
- `staff_id_sequences`: revoke INSERT, UPDATE, DELETE from anon and
  authenticated (the trigger/sequence path uses SECURITY DEFINER helpers).
- `bite_report_status_history`: revoke UPDATE and DELETE from anon and
  authenticated; history rows are immutable once written. INSERT and SELECT
  keep working through their existing policies.
- `barangays`, `bite_report_photos`, `education_content`, `first_aid_guides`
  keep their grants: their features genuinely write those tables and the
  policies already scope writes by role.

3. Notes
- service_role keeps full access for server-side maintenance.
*/

REVOKE INSERT, UPDATE, DELETE ON public.staff_id_sequences FROM anon, authenticated;
REVOKE UPDATE, DELETE ON public.bite_report_status_history FROM anon, authenticated;
