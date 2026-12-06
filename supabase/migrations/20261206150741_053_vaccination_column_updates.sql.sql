/*
# Restrict vaccination record edits to workflow columns

1. Purpose
- The UPDATE grant on `vaccination_records` let a signed-in staff member change
  `report_id` and `created_by`/`created_at` from the browser: a record could be
  re-pointed at another patient's case or its origin hidden. The app's own
  flows (generate schedule, mark dose done/missed, reschedule) only touch the
  workflow fields.

2. Security changes (table: vaccination_records)
- Column-level UPDATE for authenticated is narrowed to the fields those flows
  use: schedule, status, administration, batch/site/reaction details, notes.
  `report_id`, `created_by` and `created_at` are removed.
- INSERT keeps its full-row grant: creating a schedule legitimately writes
  every column, and the RLS policy plus the report lookup already scope which
  cases a worker can schedule for.

3. Notes
- Server-side writers are unaffected.
*/

REVOKE UPDATE ON public.vaccination_records FROM authenticated;
GRANT UPDATE (
  patient_name, vaccine_type, dose_number, dose_label, scheduled_date,
  administered_date, administered_by, batch_number, site_of_injection,
  adverse_reaction, status, notes, facility_id, updated_at
) ON public.vaccination_records TO authenticated;
