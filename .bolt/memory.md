# Project memory

## Product intent & audience

- Web application for animal bite management, monitoring, and decision support in Bacolid City, Philippines.
- Core features: role-based access control (RBAC), interactive GIS mapping, automated vaccination scheduling.
- Audience: healthcare workers, public health officials, and administrative staff involved in animal bite case tracking and response.
- Deployment target: Cloudflare Pages with custom domain `bitecare.com`.

## Brand personality & voice

- Clinical-public-health tool; professional, trustworthy, and task-oriented.
- Name "BiteCare" emphasizes care and proactive health management.
- Communication likely blends operational clarity (for staff workflows) with accessible public-health tone.

## Visual design & UX direction

- Stack: Vite + React, Tailwind CSS, Lucide React icons; `@/` path alias maps to `src/`.
- User expects production-grade, distinctive (non-cookie-cutter) UI; avoid generic dashboard templates.
- Avoid installing extra UI/icon/theme packages unless explicitly requested or unavoidable.
- GIS mapping is a central UX element — interactive maps should be a first-class, polished component.
- Production readiness includes Lighthouse audit performance, canonical redirect verification, and search-visibility settings.

## Decisions, constraints & rationale

- Domain `bitecare.com` has been purchased/registered by the user.
- `bitecare.com` is currently serving an unrelated health-news site — not this app — indicating the domain is not yet pointed to the project deployment.
- `bitecare.pages.dev` does not resolve, implying no live Cloudflare Pages deployment exists yet.
- Deployment path decided: Cloudflare Pages, with `bitecare.com` and `www.bitecare.com` as custom domains; Cloudflare handles DNS automatically only if the domain is in the same Cloudflare account.
- If domain was registered outside Cloudflare, nameservers must be updated at the registrar or DNS records manually configured.
- Assistant has no direct access to the user's Cloudflare account; deployment and domain attachment must be user-driven.

## Open questions & assumptions

- Confirm the user actually owns `bitecare.com` and not a lookalike TLD or spelling (e.g., `bitecare.co`, `bite-care.com`).
- Registrar where the domain was purchased (Cloudflare vs. third-party) — determines whether nameserver changes are needed.
- Whether a Cloudflare Pages project has been created or still pending.
- Actual live URL once deployment is connected — needed to re-run Lighthouse audits and verify canonical/search settings.
- RBAC roles and permissions structure not yet detailed in context.
- GIS data source and map provider (e.g., Leaflet, Mapbox) not yet confirmed.
- Vaccination schedule rules and automation logic not yet specified.