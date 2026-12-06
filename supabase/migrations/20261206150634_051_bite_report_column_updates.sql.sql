/*
# Restrict bite report edits to the columns clients may change

1. Purpose
- The wide UPDATE grant on `bite_reports` let a signed-in user (within the RLS
  policy's own-row/facility bounds) change nearly every column directly from
  the browser, including `reporter_id`, `assigned_worker_id` and
  `assigned_facility_id`. Those three fields are decided by the system: a
  reporter is whoever files the report, and assignment is done exclusively by
  the server-side assignment function, which also writes the history trail and
  notifies the worker. Editing them directly would bypass both.

2. Security changes (table: bite_reports)
- Column-level UPDATE for authenticated is narrowed to the fields the app's
  own flows edit: the report form (resident edits their own pending report) and
  the location picker. `reporter_id`, `assigned_worker_id`,
  `assigned_facility_id` and `created_at` are removed from the grant.
- The RLS policy `update_own_bite_reports` still decides WHICH rows; this grant
  decides WHICH COLUMNS. Server-side functions are unaffected.

3. Notes
- Direct UPDATE statements on unlisted columns now fail with a column
  privilege error instead of silently succeeding.
*/

REVOKE UPDATE ON public.bite_reports FROM authenticated;
GRANT UPDATE (
  patient_name, patient_age, patient_sex, patient_phone, patient_email,
  patient_address, patient_barangay_id, bite_date, bite_time,
  animal_type, animal_type_other, animal_status, animal_vaccinated,
  bite_site, wound_type, category, number_of_wounds, provoked,
  incident_location, incident_latitude, incident_longitude, incident_barangay_id,
  first_aid_given, first_aid_details, notes, severity, status, closed_at, updated_at
) ON public.bite_reports TO authenticated;
