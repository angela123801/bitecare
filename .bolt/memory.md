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
- All analytics graphs are horizontal bars (no vertical bar charts anywhere in the app): labels left, counts right; long barangay names truncate with tooltips; responsive mobile→desktop.
- GIS map is a first-class polished component: markers, filtering (incl. per-facility filter), report visualization; public map exposes no patient PII.
- Responsive for desktop and mobile browsers.
- Pending facilities see a holding/approval-gate screen; facility-less admins see a "Register your facility" card instead of operational features.
- Facility Admin Patient Management: centralized case table with All/Unassigned/Assigned tabs + search; assign/reassign dialog limited to active same-facility workers with live patient counts; roster strip (inactive workers crossed out, unselectable); assignment-history viewer; "New intake" marker; pagination.
- Resident Dashboard: "Upcoming Vaccination Schedules" section with dose label, date, ABC Center, status badge (Scheduled / Due Today / Overdue / Completed / Rescheduled); due-today rows orange, overdue red; rows/"View all" open My Vaccinations; empty state; realtime sync.
- Super Admin dashboard: Barangay Bite Report Analytics — horizontal bar per barangay (all 61, zero-case included) plus "No barangay set" row; summary cards; period in section title; exception-safe loader (errors show banner, never infinite spinner), request-sequence guard against stale/duplicate responses; realtime refresh on new/changed reports.
- Analytics filters: Today / This Week / This Month / This Year / Custom date range; live DB change listening.
- Super Admin Bite Reports: "Cases by barangay" chip strip with live counts, sorted by count, click filters table; combines with facility/status filters; missing barangay under "Unspecified location".
- Education page: read-only for Facility Admins, Workers, Residents; Super Admin retains management controls.
- **Navigation pattern:** sidebar (desktop, mobile slide-out, mobile bottom bar via shared `useNavItems`) contains no Notification entry. Notification access is a **bell icon in the dashboard header, placed beside the "Install App" button** — consistent across all four role dashboards, with unread badge (count capped at "9+"). Clicking opens the existing notifications page. Unread count refreshes every 30s and updates when screens trigger notification refresh after actions (e.g. assignment). One shared unread-count fetcher serves both the bell and pages that refresh it (duplicates consolidated).
- Proper loading, empty, and error states expected on all screens; analytics errors surface readable messages.

## Decisions, constraints & rationale

- **Role model:** Super Admin (City Health Office), Facility Administrator (one per facility), Health Worker (facility-linked), Resident/User. Existing accounts preserved.
- **Admin account flow:** two-step account+facility registration (SMS-verified account creation, then facility registration pending City Health Office approval); duplicate emails/mobiles rejected.
- **Facility lifecycle:** self-registration, pending Super Admin approval/rejection (rejection requires reason); unapproved facilities blocked at UI and DB; public map shows only approved facilities.
- **Super Admin is READ-ONLY on patient records** (DB-enforced); facility drill-down shows no patient data.
- **Analytics privacy-safe:** queries fetch only incident barangay per report; counted once under recorded incident barangay; real data only, no mock values.
- **Patient assignment (server/DB-enforced):** only Facility Administrators of approved facilities assign/reassign; history written server-side; duplicates rejected; first assignment auto-admits facility-less reports; no takeovers.
- **Health Workers** see only assigned cases; manage appointments, vaccination schedules, notifications, treatment progress.
- **Vaccination records** in `vaccination_records` (dose, scheduled date, facility, status); no appointments table — "appointment time" renders as scheduled date (date-only). Realtime-synced to resident dashboard. Vaccinations removed from Facility Admin dashboard (route guards enforced).
- **Facility isolation (DB-enforced):** admins load/update only their own facility row; direct insert/delete blocked; other facilities' rows fail on direct URL/API.
- **Education permissions (DB-enforced):** only Super Admin writes articles; all others read published ones.
- **Patient data privacy:** resident schedule fetches use authenticated patient ID; row-level DB policies enforce access server-side.
- **Notifications:** full system restored and available to all four roles. Workers and residents/reporter notified on assign/reassign; treatment records preserved across reassignment; audit log for assignment/admission. Notification DB records, SMS, vaccination reminders, appointment alerts, and role-based notification access unchanged — components and queries reused, never duplicated or mocked. Notification DB records and SMS preserved through the earlier sidebar-removal change.
- **Security hardening:** closed TRUNCATE grants, forged audit-log writes, client-writable assignment history, scoped public facility visibility, locked RPC helpers, admin facility-update scoping.
- Auth: OTP via SMS (Semaphore) only for registration verification, first login, password change/reset; password reset via one-time server-side recovery token.
- Standing preference: minimal targeted changes, no rebuilds, backward compatible, no mock data, no unnecessary migrations, no record deletion; enforce RBAC at backend, not just UI.
- Domain `bitecare.com` registered but serving an unrelated site; `bitecare.pages.dev` not resolving — no live deployment. Deployment is user-driven.
- Data snapshot: 61 barangay rows, 18 real patient reports (16 with incident barangay, 2 without); top barangays Banago 3, Alijis 2, Villamonte 2.
- Preview "Failed to fetch" / "Invalid Refresh Token" errors are network/stale-session level, not code defects; analytics loader now catches these and shows an error banner instead of hanging. Build verified passing; browser click-through testing not possible in-session.

## Open questions & assumptions

- Bell icon placement (header, beside Install App) verified via build/lint only; needs a quick per-role visual check on desktop and mobile.
- Assumes all analytics surfaces stay horizontal-bar based; if a new chart type is requested, confirm it respects long-label readability.
- Whether expired-session ("Invalid Refresh Token") states need a friendlier UX beyond a re-login prompt.