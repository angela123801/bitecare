/*
# Add vaccination_records to Supabase Realtime

1. Summary
   Adds the vaccination_records table to the supabase_realtime publication so
   the Resident Dashboard's "Upcoming Vaccination Schedules" section updates
   automatically (without a page refresh) when a Health Worker or Facility
   Administrator creates, reschedules, completes or otherwise changes a
   vaccination record.

2. Tables affected
   - vaccination_records: added to the supabase_realtime publication.

3. Security
   - Realtime respects Row Level Security. The table's SELECT policy already
     restricts each patient to records belonging to their own bite reports, so
     a resident can only receive change events for their own schedules. No new
     policy or grant is created.

4. Important notes
   - Idempotent: re-running re-adds the publication membership safely.
   - No columns, rows or policies are changed.
*/

ALTER PUBLICATION supabase_realtime ADD TABLE public.vaccination_records;