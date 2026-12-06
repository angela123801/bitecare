/*
# Restrict assignment_history to read-only for client roles

1. Purpose
- The project's default privileges grant every new table's full CRUD to anon
  and authenticated automatically. RLS currently limits which rows are visible,
  but a future policy mistake would silently allow forged history rows. The
  history table is an append-only audit record written exclusively by the
  server-side assignment function.

2. Security changes
- Revoke INSERT, UPDATE, DELETE and TRUNCATE on `assignment_history` from anon
  and authenticated. SELECT stays granted so the staff history view keeps
  working, with RLS still deciding which rows each staff member sees.
- service_role keeps full access for server-side maintenance.
*/

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.assignment_history FROM anon, authenticated;
