/*
# Make approved_abc_facilities strictly read-only

1. Purpose
- The project's default privileges had already granted INSERT / UPDATE /
  DELETE / TRUNCATE on new objects to anon and authenticated. Applied to the
  new `approved_abc_facilities` view, that would let a client write through
  it. The view exists only to READ the approved ABC Centers, so all write
  grants are revoked; SELECT stays exactly as granted in the previous
  migration.

2. Security changes
- REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER on
  `approved_abc_facilities` from anon and authenticated.

3. Notes
- Writes to facility records continue to flow through the Super Admin's
  facility management screen against the base table, which keeps its own
  RLS policies.
*/

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
ON public.approved_abc_facilities FROM anon, authenticated;
