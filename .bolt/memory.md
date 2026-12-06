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
- Facility Admin Patient Management screen: centralized case table (name, reference number, report date, status, severity, current worker) with All/Unassigned/Assigned tabs + name search; assign/reassign dialog listing only active same-facility workers with live patient counts; roster strip at top (inactive workers crossed out, unselectable); assignment-history viewer (last 100 changes: previous worker, new worker, admin, date, note); unadmitted cases shown marked "New intake"; pagination footer present.

## Decisions, constraints & rationale

- **Role model:** Super Admin (City Health Office), Facility Administrator (one per facility), Health Worker (facility-linked), Resident/User (public self-registration). Existing accounts preserved; Admin accounts migrated to Facility Administrator.
- **Admin account flow (reworked this turn):** combined "account + facility" registration split into two steps. Admin account creation now happens from the admin login page ("Create Facility Administrator Account" link: name, mobile, email, password → SMS verification → redirect to admin login). Facility registration is a separate dashboard step after first sign-in (dashboard card for facility-less admins), filed for City Health Office approval as before. Role-picker screens point "Register your health facility" visitors to the account registration.
  - Two new server functions: one to claim the Facility Administrator role at signup, one to register the facility post-login (the old single function required facility creation in the same call).
  - Server functions only grant the Facility Administrator role; refuse accounts that already have a role (resident/worker accounts can't be converted); duplicate emails and mobile numbers rejected.
  - The staff-ID trigger auto-assigns a Staff ID when a profile's role becomes staff — self-registered admins get sign-in IDs with no schema change.
  - "Create Account" removed from Facility Administrator navigation only; Health Worker and Super Admin account-creation paths untouched.
- **Facility lifecycle:** self-registration with SMS-verified admin account, pending until Super Admin approves/rejects (rejection requires reason). Unapproved facilities blocked at UI and DB level; public map shows only approved facilities.
- **Super Admin is strictly READ-ONLY on patient records** — no editing, no account creation (DB-enforced); centralized monitoring dashboard with facility filtering.
- **Patient assignment (server/DB-enforced):** only Facility Administrators of approved facilities can assign/reassign; Health Workers cannot. Server function writes assignment-history trail. Duplicate assignment rejected. First assignment to a facility-less report auto-admits it to that facility; cases owned by another facility cannot be taken over.
- **Intake visibility:** DB read policy also surfaces facility-less intake cases to admins of approved centers. Admission happens only via first assignment.
- **Health Workers** see only currently assigned cases; manage appointments, vaccination schedules, notifications, treatment progress.
- **Notifications:** workers notified on assign/reassign; resident/reporter also notified. Treatment records, schedules, appointments preserved across reassignment. Assignment/admission events written to audit log.
- **Security hardening (DB-enforced):** closed TRUNCATE grants, forged audit-log writes, client-writable assignment history, client edits to system-owned fields; scoped public facility visibility; locked two RPC helpers from signed-out callers.
- Auth: OTP via SMS (Semaphore) only for registration verification, first login, password change/reset; otherwise credential logins. Password reset via one-time server-side recovery token.
- Standing preference: minimal targeted changes, no rebuilds, backward compatible, no mock data replacing working features.
- Domain `bitecare.com` registered but serving an unrelated site; `bitecare.pages.dev` not resolving — no live deployment yet. Assistant has no Cloudflare access; deployment is user-driven.
- Known test accounts: Nica and Zareth at Dr. Care Villamonte (facility terminology in UI includes "ABC Center" naming); 18 real patient reports exist, all previously unlinked to facilities.

## Open questions & assumptions

- New admin signup → SMS verify → login → facility registration → approval flow not yet clicked through end-to-end on desktop and mobile.
- Live assign → notify → worker-sees-case run not yet tested with Nica/Zareth accounts (18 cases should list for Nica).
- 12-scenario end-to-end walkthrough needs real sign-ins on user's side.
- SMS gateway phone issue (jobs accepted, sends not completing) still unresolved; first-login OTP e2e test unverified.
- GIS data source / map provider details not confirmed.
- Vaccination schedule automation rules not fully specified.
- Registrar for `bitecare.com` (Cloudflare vs. third-party) — affects nameserver steps; Pages project creation status unknown.