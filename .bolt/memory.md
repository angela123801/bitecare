# Project memory

## Product intent & audience

- Web application for animal bite management, monitoring, and decision support in Bacolod City, Philippines ("BiteCare").
- Core features: multi-role RBAC with facility-based scoping, interactive GIS mapping, automated vaccination scheduling.
- Audience: City Health Office (Super Admin), Facility Administrators, Health Workers, and Residents/Patients.
- Deployment target: Cloudflare Pages, custom domain `bitecare.com`.

## Brand personality & voice

- Clinical public-health tool; professional, trustworthy, task-oriented.
- "BiteCare" emphasizes care and proactive health management; blend operational clarity with accessible public-health tone.

## Visual design & UX direction

- Stack: Vite + React, Tailwind CSS, Lucide React icons; `@/` alias maps to `src/`.
- Production-grade, distinctive UI; avoid generic dashboard templates and extra UI/icon packages unless unavoidable.
- GIS map is a first-class polished component: markers, filtering (now including per-facility filter), report visualization; public map exposes no patient PII (names, contacts, private addresses, medical data).
- Responsive for desktop and mobile browsers.
- Resident dashboard focused on personal case/treatment monitoring (status, schedules, appointments, notifications).
- Pending facilities see a holding/approval-gate screen instead of operational features.

## Decisions, constraints & rationale

- **Role model (implemented):** Super Admin (City Health Office), Facility Administrator (renamed from Admin; accounts only originate from facility registration, one per facility), Health Worker (facility-linked), Resident/User (public self-registration on login page). Existing accounts preserved; Admin accounts migrated to Facility Administrator.
- **Facility lifecycle:** facilities self-register (public screen, SMS-verified admin account via existing OTP machinery), remain pending until Super Admin approves/rejects (rejection requires reason, deactivates facility, keeps note). Unapproved facilities blocked at both UI gate and database level; public map shows only approved facilities.
- **Super Admin is strictly READ-ONLY on patient records/bite reports** — no editing, no account creation (DB rejects attempts); has centralized monitoring dashboard with facility filtering on reports, user directory, and map; facility name shown per report.
- **Assignments:** only Facility Administrator assigns/reassigns patients to Health Workers (same-facility workers only), via server-enforced function writing an assignment-history trail (previous/current worker). Reassignment preserves facility association. Health Workers cannot assign/reassign.
- **Health Workers** access only their assigned cases and their own facility's records; manage appointments, vaccination schedules, notifications, treatment progress.
- **Security hardening (DB-enforced, verified against live policies):** closed TRUNCATE grants on all tables (bypassed RLS), forged audit-log writes, client-writable assignment history, and client edits to system-owned fields (`reporter_id`, `assigned_worker_id`) on reports/notifications/vaccination records; scoped public facility visibility; locked down two RPC helpers from signed-out callers.
- **Data relationships:** Facility Admin/Health Worker → facility ID; Bite Report → facility ID + resident ID; Assignment → bite report ID + worker ID.
- Activity logs maintained for facility approvals, account creation, assignments/reassignments.
- Auth: OTP via SMS (Semaphore); OTP only for registration verification, first login, password change/reset; normal logins credential-only. First-login verification via `verification_status` flag. Password reset via one-time server-side recovery token.
- Standing preference: minimal targeted changes, no rebuilds, backward compatible, no mock data replacing working features.
- Domain `bitecare.com` registered but serving an unrelated site; `bitecare.pages.dev` not resolving — no live deployment yet. Assistant has no Cloudflare access; deployment is user-driven.

## Open questions & assumptions

- Registrar for `bitecare.com` (Cloudflare vs. third-party) — affects nameserver steps; Pages project creation status unknown.
- 12-scenario end-to-end walkthrough (facility registration → approval → worker creation → assignment → access restrictions) needs real sign-ins on user's side.
- SMS gateway phone issue (jobs accepted, sends not completing) still unresolved; first-login OTP e2e test unverified.
- GIS data source / map provider details not confirmed.
- Vaccination schedule automation rules not fully specified.