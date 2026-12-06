# Project memory

## Product intent & audience

- Web application for animal bite management, monitoring, and decision support in Bacolod City, Philippines ("BiteCare").
- Core features: multi-role RBAC with facility-based scoping, interactive GIS mapping, automated vaccination scheduling, and centralized patient assignment management.
- Audience: City Health Office (Super Admin), Facility Administrators, Health Workers, and Residents/Patients.
- Deployment target: Cloudflare Pages, custom domain `bitecare.com`.

## Brand personality & voice

- Clinical public-health tool; professional, trustworthy, task-oriented.
- "BiteCare" emphasizes care and proactive health management; operational clarity blended with accessible public-health tone.

## Visual design & UX direction

- Stack: Vite + React, Tailwind CSS, Lucide React icons; `@/` alias maps to `src/`.
- Production-grade, distinctive UI; avoid generic dashboard templates and extra UI/icon packages unless unavoidable.
- GIS map is a first-class polished component: markers, filtering (incl. per-facility filter), report visualization; public map exposes no patient PII.
- Responsive for desktop and mobile browsers.
- Pending facilities see a holding/approval-gate screen instead of operational features.
- Facility-less administrators see a "Register your facility" dashboard card instead of operational features.
- Facility Admin Patient Management screen: centralized case table (name, reference number, report date, status, severity, current worker) with All/Unassigned/Assigned tabs + name search; assign/reassign dialog listing only active same-facility workers with live patient counts; roster strip at top (inactive workers crossed out, unselectable); assignment-history viewer (last 100 changes); unadmitted cases marked "New intake"; pagination footer.
- Resident Dashboard: "My Reports" and "Active Cases" stat cards intentionally removed; replaced by an "Upcoming Vaccination Schedules" section — per-row dose label (e.g. "Day 7 — PVRV"), scheduled date, assigned ABC Center, status badge (Scheduled / Due Today / Overdue / Completed / Rescheduled); due-today rows highlighted orange, overdue red; row tap / "View all" opens existing My Vaccinations page; empty-state message when no schedules. Report Bite feature and remaining dashboard preserved.

## Decisions, constraints & rationale

- **Role model:** Super Admin (City Health Office), Facility Administrator (one per facility), Health Worker (facility-linked), Resident/User (public self-registration). Existing accounts preserved; Admin accounts migrated to Facility Administrator.
- **Admin account flow:** combined "account + facility" registration split into two steps — admin account creation from the admin login page (name, mobile, email, password → SMS verification → redirect to admin login), then facility registration as a dashboard step for facility-less admins, filed for City Health Office approval. Two server functions (claim Facility Administrator role at signup; register facility post-login). Server refuses accounts that already have a role; duplicate emails/mobiles rejected. Staff-ID trigger auto-assigns a Staff ID when role becomes staff. "Create Account" removed from Facility Administrator navigation only.
- **Facility lifecycle:** self-registration with SMS-verified admin account, pending until Super Admin approves/rejects (rejection requires reason). Unapproved facilities blocked at UI and DB level; public map shows only approved facilities.
- **Super Admin is strictly READ-ONLY on patient records** — no editing, no account creation (DB-enforced); centralized monitoring dashboard with facility filtering.
- **Patient assignment (server/DB-enforced):** only Facility Administrators of approved facilities can assign/reassign; server writes assignment-history trail; duplicate assignment rejected; first assignment to a facility-less report auto-admits it; no facility takeovers. Admission happens only via first assignment. Facility-less intake cases visible to admins of approved centers.
- **Health Workers** see only currently assigned cases; manage appointments, vaccination schedules, notifications, treatment progress. Worker/admin vaccination management untouched by resident dashboard changes.
- **Vaccination records** are stored in `vaccination_records` (dose info, scheduled date, facility, status); no appointments table — "appointment time" currently renders as the scheduled date (records store date only, no time slot). Records are on Supabase Realtime; resident dashboard schedules sync live on worker create/reschedule/complete via realtime subscription.
- **Patient data privacy:** resident schedule fetches use the authenticated patient's own ID; row-level DB policies enforce patient-level access server-side, not just frontend filtering. No mock schedule data.
- **Notifications:** workers notified on assign/reassign; resident/reporter also notified. Treatment records, schedules, appointments preserved across reassignment. Assignment/admission events written to audit log.
- **Security hardening (DB-enforced):** closed TRUNCATE grants, forged audit-log writes, client-writable assignment history, client edits to system-owned fields; scoped public facility visibility; locked two RPC helpers from signed-out callers.
- Auth: OTP via SMS (Semaphore) only for registration verification, first login, password change/reset; otherwise credential logins. Password reset via one-time server-side recovery token.
- Standing preference: minimal targeted changes, no rebuilds, backward compatible, no mock data replacing working features.
- Domain `bitecare.com` registered but serving an unrelated site; `bitecare.pages.dev` not resolving — no live deployment yet. Assistant has no Cloudflare access; deployment is user-driven.
- Known test accounts: Nica and Zareth at Dr. Care Villamonte (facility terminology includes "ABC Center" naming); 18 real patient reports exist, all previously unlinked to facilities.

## Open questions & assumptions

- Resident dashboard: realtime schedule sync, status badges, sorting, and patient-level access verified by build/lint only — not yet clicked through in a browser on desktop/mobile with a resident having an active schedule.
- Whether patients need true clock times on doses (currently date-only) — requires schema/scheduling change if requested.
- New admin signup → SMS verify → login → facility registration → approval flow not yet clicked through end-to-end.
- Live assign → notify → worker-sees-case run not yet tested with Nica/Zareth accounts.
- 12-scenario end-to-end walkthrough needs real sign-ins on user's side.
- SMS gateway phone issue (jobs accepted, sends not completing) unresolved; first-login OTP e2e test unverified.
- GIS data source / map provider details not confirmed.
- Vaccination schedule automation rules not fully specified.
- Registrar for `bitecare.com` (Cloudflare vs. third-party) — affects nameserver steps; Pages project creation status unknown.