/*
# Revoke TRUNCATE from client roles on all public tables

1. Purpose
- The project's default privileges grant anon and authenticated every table
  privilege, including TRUNCATE, on every table created in `public`. RLS does
  not filter TRUNCATE: a single authenticated or even anonymous REST call with
  the table's privileges could empty an entire table. No feature in the app
  truncates anything.

2. Security changes
- REVOKE TRUNCATE ON ALL TABLES in schema public FROM anon, authenticated.
- Service role and postgres keep their privileges. Row-level policies and the
  remaining grants are untouched.
*/

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.oid
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
  LOOP
    EXECUTE format('REVOKE TRUNCATE ON %s FROM anon, authenticated', t.oid::regclass);
  END LOOP;
END $$;
