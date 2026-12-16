# Project memory

## Product intent & audience

- Web application for animal bite management, monitoring, and decision support in Bacolod City, Philippines ("BiteCare").
- Core features: multi-role RBAC with facility-based scoping, interactive GIS mapping, automated vaccination scheduling, centralized patient assignment management, barangay-level bite-report analytics, Education content, and a notification system.
- Audience: City Health Office (Super Admin), Facility Administrators, Health Workers, and Residents/Patients.
- Deployment target: Cloudflare Pages, custom domain `bitecare.com`.

## Brand personality & voice

- Clinical public-health tool; professional, trustworthy, task-oriented.
- "BiteCare" emphasizes care and proactive health management; operational clarity with accessible public-health tone.

## Visual design & UX direction

- Stack: Vite + React, Tailwind CSS, Lucide React icons; `@/` alias maps to `src/`.
- Production-grade, distinctive UI; avoid generic dashboard templates and extra UI/icon packages unless unavoidable.
- All analytics graphs are horizontal bars (no vertical bar charts anywhere): labels left, counts right; long barangay names truncate with tooltips; responsive mobile→desktop.
- **Map marker system (standardized across all roles):** all markers share one pin shape/size with white border + drop shadow; single source of truth in `src/lib/mapColors.ts` shared by markers and legend so they cannot drift.
  - ABC/ABTC: red `#DC2626`, medical cross · Health Center: blue `#2563EB`, medical building · Hospital: green `#16A34A`, hospital building · Incident: orange `#F97316`, warning triangle · Current location: purple `#9333EA`, circular with navigation arrow. White glyphs, distinguishable when overlapping/clustered, visible on light and dark tiles.
  - Incident severity no longer colors markers — severity shows as a colored tag in popups and heatmap; density gradient and severity swatches remain in legend.
  - Legend renders miniature copies of the real pins and reflects filtered data (markers and legend derive from the same filtered source).
- GIS map is a first-class component: markers, filtering (incl. per-facility filter), clustering/heatmap, search, navigation/directions; public map exposes no patient PII.
- Responsive for desktop and mobile browsers.
- Pending facilities see a holding/approval-gate screen; facility-less admins see a "Register your facility" card.
- Facility Admin Patient Management: centralized case table with All/Unassigned/Assigned tabs + search; assign/reassign dialog limited to active same-facility workers with live patient counts; roster strip (inactive workers crossed out, unselectable); assignment-history viewer; "New intake" marker; pagination.
- Resident Dashboard: "Upcoming Vaccination Schedules" with dose label, date, ABC Center, status badge (Scheduled / Due Today / Overdue / Completed / Rescheduled); due-today orange, overdue red; rows open My Vaccinations; empty state; realtime sync.
- Super Admin dashboard: Barangay Bite Report Analytics — horizontal bar per barangay (all 61, zero-case included) plus "No barangay set" row; summary cards; period in title; exception-safe loader (error banner, never infinite spinner), request-sequence guard against stale responses; realtime refresh.
- Analytics filters: Today / This Week / This Month / This Year / Custom range; live DB change listening.
- Super Admin Bite Reports: "Cases by barangay" chip strip with live counts, sorted by count, click filters table; combines with facility/status filters; missing barangay under "Unspecified location".
- Education page: read-only for Facility Admins, Workers, Residents; Super Admin manages.
- Navigation: sidebar (desktop, mobile slide-out, mobile bottom bar via shared `useNavItems`) has no Notification entry. Notifications accessed via **bell icon in dashboard header beside "Install App" button**, consistent across all four role dashboards, unread badge capped at "9+", refreshes every 30s and after actions; opens existing notifications page. One shared unread-count fetcher serves bell and refreshing pages.
- Proper loading, empty, and error states expected on all screens.

## Decisions, constraints & rationale

- **Role model:** Super Admin (City Health Office), Facility Administrator (one per facility), Health Worker (facility-linked), Resident/User. Existing accounts preserved.
- **Admin account flow:** two-step account+facility registration (SMS-verified account creation, then facility registration pending Super Admin approval); duplicate emails/mobiles rejected.
- **Facility lifecycle:** self-registration, Super Admin approval/rejection (rejection requires reason); unapproved facilities blocked at UI and DB; public map shows only approved facilities.
- **Super Admin is READ-ONLY on patient records** (DB-enforced); facility drill-down shows no patient data.
- **Analytics privacy-safe:** fetches only incident barangay per report; counted once under recorded barangay; real data only, no mock values.
- **Patient assignment (server/DB-enforced):** only Facility Administrators of approved facilities assign/reassign; history written server-side; duplicates rejected; first assignment auto-admits facility-less reports; no takeovers.
- **Health Workers** see only assigned cases; manage appointments, vaccination schedules, notifications, treatment progress.
- **Vaccination records** in `vaccination_records` (dose, scheduled date, facility, status); no appointments table — "appointment time" renders as scheduled date (date-only). Realtime-synced. Vaccinations removed from Facility Admin dashboard (route guards enforced).
- **Facility isolation (DB-enforced):** admins load/update only their own facility row; other facilities' rows fail on direct URL/API.
- **Education permissions (DB-enforced):** only Super Admin writes articles.
- **Patient data privacy:** resident schedule fetches use authenticated patient ID; row-level DB policies enforce access server-side.
- **Notifications:** full system available to all four roles. Workers and residents/reporter notified on assign/reassign; treatment records preserved across reassignment; audit log for assignment/admission. Notification DB records and SMS preserved through UI changes.
- **Security hardening:** closed TRUNCATE grants, forged audit-log writes, client-writable assignment history, scoped public facility visibility, locked RPC helpers, admin facility-update scoping.
- Auth: OTP via SMS (Semaphore) only for registration verification, first login, password change/reset; password reset via one-time server-side recovery token.
- **Mapping change (recent):** marker colors/icons standardized and legend synced via shared `mapColors.ts`; map functionality, data sources, filters, clustering, access restrictions, and privacy untouched; no fake facilities/markers created. Severity moved to popup tag + heatmap.
- Standing preference: minimal targeted changes, no rebuilds, backward compatible, no mock data, no unnecessary migrations, no record deletion; enforce RBAC at backend, not just UI.
- Domain `bitecare.com` registered but serving an unrelated site; `bitecare.pages.dev` not resolving — no live deployment. Deployment is user-driven.
- Data snapshot: 61 barangay rows, 18 real patient reports (16 with incident barangay, 2 without); top barangays Banago 3, Alijis 2, Villamonte 2.
- Preview "Failed to fetch" / "Invalid Refresh Token" errors are network/stale-session level, not code defects; analytics loader catches these and shows an error banner. Build verified passing; in-session browser click-through testing not possible.

## Open questions & assumptions

- **Map marker/legend changes verified via build/lint only** — need visual check per role (desktop + mobile): pins, glyphs, legend sync with filters, location arrow, clustering.
- Assumes all analytics surfaces stay horizontal-bar based; new chart types should respect long-label readability.
- Whether expired-session ("I…