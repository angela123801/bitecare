/*
# Role-scoped dashboards: worker report submission, vaccination visibility,
# and a read-only Super Admin for facilities

1. Summary
   This migration aligns database permissions with the new role-by-role
   dashboard rules:

   - Health Workers can now PREPARE AND SUBMIT bite reports to their facility.
     Previously only residents could file reports. A worker's report is
     stamped with the worker's own approved facility, so their Facility
     Administrator receives it. Workers still cannot touch other facilities'
     reports or file without a facility.
   - Health Workers' visibility of VACCINATION RECORDS is narrowed: they now
     see only records belonging to patients CURRENTLY assigned to them. The
     old policy also showed any record the worker had created or administered,
     which kept exposing records after a patient was reassigned to another
     worker. When a patient is reassigned, the old records stay in history for
     the facility, but the former worker loses access automatically.
   - The SUPER ADMIN becomes strictly READ-ONLY on healthcare_facilities:
     they can no longer add, edit, deactivate or delete facilities directly.
     Approval of facility registrations is unaffected because it runs through
     the SECURITY DEFINER function review_facility_registration, which the
     Super Admin keeps calling. Facility Administrators keep their existing
     insert/update/delete abilities.

2. Tables and functions affected
   - bite_reports      : INSERT policy rewritten (resident branch unchanged,
                         new health_worker branch added).
   - vaccination_records: SELECT policy rewritten (reporter / admin /
                         super_admin branches preserved, worker branch narrowed
                         to current assignments, created_by / administered_by
                         branches removed).
   - healthcare_facilities: INSERT / UPDATE / DELETE policies recreated with
                         'admin' only (super_admin removed from all three).
   - No columns, rows or tables are added, dropped or modified.

3. Security changes
   - All three facility write policies remain scoped TO authenticated and now
     require get_my_role() = 'admin'.
   - The new worker INSERT branch requires:
       reporter_id = auth.uid()
       AND get_my_role() = 'health_worker'
       AND assigned_facility_id = my_facility_id()
       AND the worker's facility exists with approval_status = 'approved'.
   - The narrowed vaccination SELECT requires, for a worker, that the record's
     bite report currently has assigned_worker_id = auth.uid(). Residents keep
     seeing records for reports they filed; administrators keep seeing records
     for their approved facility; the Super Admin keeps full read access.

4. Important notes
   - Backward compatible: no existing rows are changed, and every existing
     reader role (resident, admin, super_admin) keeps at least its previous
     access. Only workers lose access to old vaccination records of patients
     no longer assigned to them, which is the requested behavior.
   - Re-running this migration is safe: every statement drops the policy it is
     about to create first.
*/

-- ---------------------------------------------------------------------------
-- 1. bite_reports: allow health workers to submit reports for their facility
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "insert_bite_reports" ON bite_reports;

CREATE POLICY "insert_bite_reports"
ON bite_reports FOR INSERT
TO authenticated
WITH CHECK (
  (
    auth.uid() = reporter_id
    AND get_my_role() = 'user'
  )
  OR (
    auth.uid() = reporter_id
    AND get_my_role() = 'health_worker'
    AND assigned_facility_id = my_facility_id()
    AND EXISTS (
      SELECT 1
      FROM healthcare_facilities f
      WHERE f.id = my_facility_id()
        AND f.approval_status = 'approved'
    )
  )
);

-- ---------------------------------------------------------------------------
-- 2. vaccination_records: workers see only their currently assigned patients
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "select_vaccination_records" ON vaccination_records;

CREATE POLICY "select_vaccination_records"
ON vaccination_records FOR SELECT
TO authenticated
USING (
  get_my_role() = 'super_admin'
  OR EXISTS (
    SELECT 1
    FROM bite_reports r
    WHERE r.id = vaccination_records.report_id
      AND (
        r.reporter_id = auth.uid()
        OR (
          get_my_role() = 'health_worker'
          AND r.assigned_worker_id = auth.uid()
        )
        OR (
          get_my_role() = 'admin'
          AND r.assigned_facility_id = my_facility_id()
          AND EXISTS (
            SELECT 1
            FROM healthcare_facilities f
            WHERE f.id = my_facility_id()
              AND f.approval_status = 'approved'
          )
        )
      )
  )
);

-- ---------------------------------------------------------------------------
-- 3. healthcare_facilities: Super Admin becomes read-only
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "admin_insert_facilities" ON healthcare_facilities;
CREATE POLICY "admin_insert_facilities"
ON healthcare_facilities FOR INSERT
TO authenticated
WITH CHECK (get_my_role() = 'admin');

DROP POLICY IF EXISTS "admin_update_facilities" ON healthcare_facilities;
CREATE POLICY "admin_update_facilities"
ON healthcare_facilities FOR UPDATE
TO authenticated
USING (get_my_role() = 'admin')
WITH CHECK (get_my_role() = 'admin');

DROP POLICY IF EXISTS "admin_delete_facilities" ON healthcare_facilities;
CREATE POLICY "admin_delete_facilities"
ON healthcare_facilities FOR DELETE
TO authenticated
USING (get_my_role() = 'admin');