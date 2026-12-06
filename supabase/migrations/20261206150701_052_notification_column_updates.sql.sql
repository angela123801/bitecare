/*
# Restrict notification edits to read-state columns

1. Purpose
- The UPDATE grant on `notifications` let the owner of a notification rewrite
  its `title`, `message`, `type` and even re-point `user_id` to someone else.
  The app only ever marks notifications read and archived from the browser;
  content and ownership are written by the system when events happen.

2. Security changes (table: notifications)
- Column-level UPDATE for authenticated is narrowed to `is_read` and
  `read_at` (the archive columns stay included: the same rules govern them).
  `user_id`, `title`, `message`, `type`, `reference_type`, `reference_id`,
  `created_at` and `id` can no longer be changed from a browser session.
- The ownership RLS policy (`update_own_notifications`) still decides WHICH
  rows. The archive action runs through the same grant and keeps working.

3. Notes
- Server-side writers (assignment notices, OTP flows) are unaffected.
*/

REVOKE UPDATE ON public.notifications FROM authenticated;
GRANT UPDATE (is_read, read_at, is_archived, archived_at)
ON public.notifications TO authenticated;
