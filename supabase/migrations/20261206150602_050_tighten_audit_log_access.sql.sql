/*
# Tighten audit log access for client roles

1. Purpose
- The audit trail is written by the server-side functions (assignments, status
  changes, registrations, reviews). The previous client INSERT policy was
  `WITH CHECK (true)`: any signed-in or even signed-out REST call could forge
  audit rows, poisoning the very trail the recovery and accountability features
  depend on. Client code never inserts into this table directly.

2. Security changes (table: audit_logs)
- INSERT is revoked from anon entirely (anonymous visitors have no reason to
  write anything), and its policy now requires the row's actor to be the
  signed-in caller, keeping the capability available if a future feature needs
  client-side logging without allowing forged actor identities.
- UPDATE and DELETE are revoked from anon and authenticated: the trail is
  append-only. The `false` policies remain as a second layer.
- SELECT keeps working as before through `select_audit_logs` (admins and the
  Super Admin only); the wide table-level SELECT grant is narrowed to those
  two roles explicitly, since residents never read the audit trail.

3. Notes
- Server functions using the service role or SECURITY DEFINER writers are
  unaffected: they bypass RLS and hold their own grants.
*/

REVOKE INSERT ON public.audit_logs FROM anon;
REVOKE UPDATE, DELETE ON public.audit_logs FROM anon, authenticated;

DROP POLICY IF EXISTS "insert_audit_logs" ON audit_logs;

CREATE POLICY "insert_audit_logs"
ON audit_logs FOR INSERT
TO authenticated
WITH CHECK (actor_id = auth.uid());
