# Project memory

## Product intent & audience

- Web application for animal bite management, monitoring, and decision support in Bacolod City, Philippines ("BiteCare").
- Core features: multi-role RBAC with facility-based scoping, interactive GIS mapping, automated vaccination scheduling, centralized patient assignment management, barangay-level bite-report analytics, and an Education content feature.
- Audience: City Health Office (Super Admin), Facility Administrators, Health Workers, and Residents/Patients.
- Deployment target: Cloudflare Pages, custom domain `bitecare.com`.

## Brand personality & voice

- Clinical public-health tool; professional, trustworthy, task-oriented.
- "BiteCare" emphasizes care and proactive health management; operational clarity with accessible public-health tone.

## Visual design & UX direction

- Stack: Vite + React, Tailwind CSS, Lucide React icons; `@/` alias maps to `src/`.
- Production-grade, distinctive UI; avoid generic dashboard templates and extra UI/icon packages unless unavoidable.
- GIS map is a first-class polished component: markers, filtering (incl. per-facility filter), report visualization; public map exposes no patient PII.
- Responsive for desktop and mobile browsers.
- Pending facilities see a holding/approval-gate screen; facility-less admins see a "Register your facility" card instead of operational features.
- Facility Admin Patient Management: centralized case table with All/Unassigned/Assigned tabs + search; assign/reassign dialog limited to active same-facility workers with live patient counts; roster strip (inactive workers crossed out, unselectable); assignment-history viewer; "New intake" marker; pagination.
- Resident Dashboard: "My Reports"/"Active Cases" stat cards removed; "Upcoming Vaccination Schedules" section with dose label, date, ABC Center, status badge (Scheduled / Due Today / Overdue / Completed / Rescheduled); due-today rows orange, overdue red; rows/"View all" open My Vaccinations; empty state; realtime sync. Report Bite preserved.
- Super Admin Bite Reports: "Cases by barangay" chip strip — one chip per Bacolod barangay with live case count, sorted by count; clicking filters the case table; combines with facility/status filters; cases without barangay group under "Unspecified location".
- Education page: read-only list (no edit controls) for Facility Admins, Workers, and Residents; Super Admin retains article management controls; admins get the public Education page in their menu instead of the management screen.
- Proper loading, empty, and error states expected on new/changed screens.

## Decisions, constraints & rationale

- **Role model:** Super Admin (City Health Office), Facility Administrator (one per facility), Health Worker (facility-linked), Resident/User. Existing accounts preserved; Admins migrated to Facility Administrator.
- **Admin account flow:** two-step account+facility registration (account creation with SMS verification from admin login page, then facility registration from dashboard, pending City Health Office approval). Server refuses accounts with existing roles; duplicate emails/mobiles rejected; Staff-ID trigger on staff role. "Create Account" removed from Facility Admin nav.
- **Facility lifecycle:** self-registration, pending until Super Admin approves/rejects (rejection requires reason); unapproved facilities blocked at UI and DB; public map shows only approved facilities.
- **Super Admin is READ-ONLY on patient records** (DB-enforced); centralized monitoring dashboard with facility filtering.
- **Super Admin facility drill-down (ABC Center View Details) shows no patient data:** patient query/listing removed from the details modal — only facility info, approval status, designated administrator, and registered health workers. Patient records and their facility assignments untouched.
- **Patient assignment (server/DB-enforced):** only Facility Administrators of approved facilities assign/reassign; assignment-history trail written server-side; duplicates rejected; first assignment auto-admits facility-less reports; admission only via first assignment; no takeovers. Facility-less intake cases visible to approved-center admins.
- **Health Workers** see only assigned cases; manage appointments, vaccination schedules, notifications, treatment progress.
- **Vaccination records** in `vaccination_records` (dose, scheduled date, facility, status); no appointments table — "appointment time" renders as scheduled date (date-only, no time slots). Realtime-synced to resident dashboard.
- **Vaccinations removed from Facility Administrator dashboard:** nav entry and dashboard components removed; route guards reject Facility Admins (incl. direct URL). Records, schedules, and treatment history untouched; Workers and residents keep full vaccination functionality.
- **Facility isolation (DB-enforced):** Facility Administrators load only the center linked to their authenticated Facility ID; admins can update only their own facility row; direct facility insert/delete by admins blocked server-side; other facilities' management rows fail on direct URL/API. Approved centers remain publicly readable (directory/map, no patient data) — required for the public map.
- **Education permissions (DB-enforced):** only Super Admin can add, edit, publish, update, or delete articles (verified in live policies); all other roles read published articles; editing controls hidden in UI; management screen read-only for non-Super-Admins. Published articles accessible to all authorized beneficiaries.
- **Patient data privacy:** resident schedule fetches use authenticated patient ID; row-level DB policies enforce patient-level access server-side. No mock data.
- **Notifications:** workers and residents/reporter notified on assign/reassign; treatment records, schedules, appointments preserved across reassignment; audit log entries for assignment/admission.
- **Security hardening:** closed TRUNCATE grants, forged audit-log writes, client-writable assignment history, client edits to system-owned fields, scoped public facility visibility, locked RPC helpers from signed-out callers, education write restrictions, admin facility-update scoping.
- Auth: OTP via SMS (Semaphore) only for registration verification, first login, password change/reset; otherwise credential logins; password reset via one-time server-side recovery token.
- Standing preference: minimal targeted changes, no rebuilds, backward compatible, no mock data, no unnecessary migrations, no record deletion; consistent updates across nav, routes, queries, permissions; enforce RBAC at backend, not just UI.
- Domain `bitecare.com` registered but serving an unrelated site; `bitecare.pages.dev` not resolving — no live deployment. Assistant has no Cloudflare access; deployment is user-driven.
- Known test accounts: Nica and Zareth at Dr. Care Villamonte (facility terminology includes "ABC Center"); 18 real patient reports exist, all previously unlinked to facilities.

## Open questions & assumptions

- Super Admin barangay-grouped reports and patient-free facility drill-down verified by build/lint only — not clicked through in a browser.
- Facility Admin changes (own-facility-only screen, no Vaccinations) not yet confirmed with a signed-in admin (e.g., Nica) on desktop/mobile.
- Education DB policy matrix re-read and matches requirements, but end-to-end browser verification (read-only view per role, Super Admin editing) not yet done.
- Whether patients need true clock times on doses (currently date-only) — requires schema/scheduling change if requested.
- New admin signup → SMS verify → login → facility registration → approval flow not yet clicked through end-to-end.
- Live assign → notify → worker-sees-case run untested with Nica/Zareth.
- SMS gateway phone issue (jobs accepted, sends not completing) unresolved; first-login OTP e2e test unverified.
- GIS data source / map provider details not confirmed.
- Vaccination schedule automation r…