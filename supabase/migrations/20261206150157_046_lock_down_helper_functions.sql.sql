/*
# Lock down helper functions from anonymous callers

1. Purpose
- `my_facility_id()` and `set_staff_id()` are internal helpers. Postgres grants
  EXECUTE to PUBLIC on every new function by default, which made them callable
  through the Data API by signed-out visitors. Neither leaks data (both key off
  the caller's own session), but neither has a reason to be publicly callable.

2. Security changes
- REVOKE EXECUTE from PUBLIC and anon on both functions.
- `authenticated` keeps EXECUTE on `my_facility_id()` so facility-scoped client
  queries keep working. `set_staff_id()` is only used by triggers and by the
  service role, so authenticated loses EXECUTE on it.
- `is_open_registration_enabled()` stays public on purpose: the registration
  screen calls it before anyone has signed in.
*/

REVOKE EXECUTE ON FUNCTION public.my_facility_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_facility_id() TO authenticated;

REVOKE EXECUTE ON FUNCTION public.set_staff_id() FROM PUBLIC, anon, authenticated;
