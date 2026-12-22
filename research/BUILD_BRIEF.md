# FirstPing build brief

Updated 22 December 2026. The founder’s development request supersedes the earlier instruction to defer implementation. Work in tested increments, use the PRD as the reference, keep the UI restrained, and commit only after a useful step works with a real database.

## Goal and evidence

Help students and early-career candidates discover relevant Indian jobs, understand eligibility, follow an official application link and keep track of applications. The [PRD](../FirstPing-PRD.md) defines the product, release scope and pilot criteria. The [initial review](initial-idea-review.md) identifies a possible audience and competitors. Demand, comparative speed and match quality remain unverified.

The first milestone uses the public [Greenhouse Job Board API](https://docs.greenhouse.io/job-board.html) and [Lever Postings API](https://github.com/lever/postings-api). The [source registry](../scripts/sync.ts) lists the boards and trusted application hosts. [Icon sources](company-icons.md) document the employer assets and the need to check terms before redistribution.

## Milestone 1 — Local discovery and tracking

Implemented against FR-02, FR-03, FR-04, FR-07, FR-08 and part of FR-09.

- Import India listings from 14 Greenhouse and four Lever boards. A standalone command can refresh all or selected boards. An optional local worker waits ten minutes between passes and increases delays on failures. Each source has a last-success time and error state.
- Store one record per source and external posting ID. Preserve first discovery across edits, closures and reopenings. A complete successful snapshot reconciles each board atomically. Failed syncs preserve prior results. Public application links require HTTPS and an approved host. Employer descriptions render as text.
- Search job titles, companies and description text. Filter by city, job type, work mode, company and posting date. Sort by early-career titles, publication or discovery, and preserve selections and filters in the URL. Show discovery time when publication is unknown.
- Open the employer link, bookmark jobs, follow companies and track Applied, Interview, Offer, Rejected or Withdrawn separately. Saved and tracked jobs remain accessible after removal. A guest can delete their own records.
- Use compact desktop list and detail panes and a separate mobile detail view. The blue identity, typography, employer list and title-based ordering are provisional.

## Implementation decisions

The repository initially contained the PRD and research only. The first local release uses Next.js with TypeScript, plain CSS and Node’s built-in SQLite driver. A separate Node process handles syncs. No FastAPI service, managed database or email provider is required to run this step. See [local setup and commands](../README.md). Database files and browser keys stay out of Git.

An opaque HTTP-only cookie identifies a browser guest. SQLite stores only a hash of the key with that guest’s records. This does not provide verified identity, account recovery or cross-device access. Before hosting, decide how to migrate guest activity to authenticated profiles and use durable shared storage. Supabase Postgres and Auth remain the PRD’s proposed stack.

## Acceptance and validation

| PRD §14 | Result on 21 December 2026 |
| --- | --- |
| 3–4, source ingestion | Repeated live imports preserved identities. After excluding a general-interest form, the local snapshot contained 613 active records with 613 distinct application URLs across 18 boards. All sources synced successfully. SQLite integrity and foreign keys passed. Tests cover edits, retries, failures, rollback, closure and reopening. |
| 7, exploration | Search, filters, paging, details and empty results worked in Chrome. Spot checks of Wayground, Enterpret and Rubrik returned HTTP 200 with the corresponding role titles. Individual links for the remaining listings were not independently checked. |
| 8–9, persistence and isolation | Saved jobs, company follows and stage changes survived a reload. A separate browser session had no saved jobs. Cleared the test guest’s data. Verified account-level authorization and CV isolation remain pending. |
| 10, responsive use | Checked desktop, tablet and mobile layouts, the keyboard search shortcut, modal dismissal, mobile details and back navigation. Full accessibility testing remains pending. |
| 11, operational checks | Ran the worker for one live cycle and stopped it. Simulated three HTTP 429 responses, checked retry delays of 20, 40 and 60 minutes, then a successful return to ten-minute polling. Long-running operation and email monitoring are untested. |

All 10 tests, TypeScript checks and the production build passed. End-to-end Chrome checks ran against the local production build. The controlled pilot is still pending.

## Milestone 1 handoff, superseded by milestone 2 below

1. **Identity and relevance** — implement verified sign-up, sign-out, account deletion and editable job preferences. Allow onboarding without a CV. Test authorization with two accounts. Add transparent eligibility checks and match reasons. Current early-career ordering uses title and job-type signals only. A city list can miss roles and some sources omit job type, work mode or publication date. A published listing may be old or already filled.
2. **Timely alerts** — choose worker hosting and a verified sender. Implement persistent, deduplicated instant alerts and local-time daily digests with unsubscribe controls. Test retries and ineligible matches. Confirm polling terms per board and validate the employer shortlist before expanding toward 30–50 employers.
3. **Pilot readiness** — add optional private CV handling, reporting, application dates, notes and history, stronger verification and cross-source deduplication, staging configuration, operations and accessibility checks. Revisit all 12 PRD scenarios. Keep referrals and payments out of this release.

Outstanding founder decisions include the final brand, employer coverage, alert thresholds and infrastructure budget. The [PRD roadmap](../FirstPing-PRD.md#16-release-roadmap) remains the reference for later phases.

## Milestone 2 — CV-based subscriptions, 22 December 2026

The founder requested a senior engineering critique, visible subscriptions for new jobs matched to a CV, a 9.5+ quality target and separate commits for meaningful changes. The [review and scorecard](PRODUCT_REVIEW.md) define the benchmark before and after this work. This is the free MVP feature in FR-01, FR-05 and FR-06. No billing or paid plan was introduced.

**Working flow.** In [Alerts](http://127.0.0.1:3000/alerts), import a supported CV or enter roles and skills. Review and edit the suggestions, choose location, job type, work mode, early-career preference, experience and graduation year, then preview or subscribe. Existing matches are separate from the inbox. An active or paused subscriber can browse all current matches with filters and pagination in Explore. Job details explain the rules and flag uncertainty.

**Local architecture.** The static role and skill dictionaries and explicit experience and cohort rules are in [matching.ts](../lib/matching.ts). Files stay in the browser. Only the reviewed fields are persisted. The original file, CV text and name are unnecessary. One subscription belongs to the existing browser guest. Deletion clears settings, inbox and the associated contact. The browser may request desktop notification permission when the user explicitly enables it.

**Worker.** The [sync CLI](../scripts/sync.ts) and web app share SQLite. Every pass checks configured boards, then the worker processes alerts about once per minute between passes. The job ID cursor excludes existing openings. Known publication dates before opt-in are excluded. A job with no publication date relies on discovery. Saved criteria changes and resuming begin a new window. A time-only edit keeps pending matches. Separate instant and daily records have unique owner, job and kind keys. Digest scheduling uses the selected local calendar day. Empty digests are skipped. Retries and edits do not generate new alerts. Failed source checks preserve listings and defer affected pending digest items.

**Email.** Optional email is gated on configuration and a verified recipient. See [setup](../README.md) and [.env.example](../.env.example). This environment has no verified sender configuration. Tests mocked the [Resend submission API](https://resend.com/docs/api-reference/emails/send-email) and its [idempotency behavior](https://resend.com/docs/dashboard/emails/idempotency-keys). Verification codes expire after ten minutes, with five attempts. The verification rate limiter stores keyed pseudonymous identifiers for throttling, pruned on subsequent requests. Delivery stores the retry payload and key, rechecks consent and eligibility and stops after six attempts or 23 hours. Unsubscribe removes the address and pending sends. Provider acceptance does not prove inbox receipt.

### Validation and scope

- PRD §14.2 and §14.7 — Chrome imported synthetic PDF, DOCX and UTF-8 TXT documents locally. A blank scan displayed the manual-entry fallback. The PDF and DOCX uploads generated no POST. The preview and subscription omitted the synthetic candidate name. Edits survived reload. Exact location and work-mode matching, optional fields, negative eligibility checks and older closed links were exercised.
- §14.3–4 and §14.11 — the registry now covers 15 Greenhouse and five Lever employers. The 22 December snapshot after expanding coverage contained 671 active listings with 671 distinct URLs, including 11 labeled internships. Counts change with each sync. Databricks and Coinbase timed out during monitoring, retained earlier records, and both recovered on recheck.
- §14.5–6 — a controlled new job triggered one in-app alert, unrelated and ineligible jobs stayed out, and reprocessing, pausing and restarting did not replay prior items. Tests cover an 08:00 Asia/Kolkata digest, overnight matches after rescheduling, closures, edited eligibility, source recovery, retries, cancellation in flight and removing email. Delivery to a real mailbox and provider bounce handling remain unverified.
- §14.8–10 — browser checks exercised two isolated guests, saving, following, tracking, subscription editing, inbox, read state, deletion and mobile navigation. Automated axe scans found no violations in the tested desktop explorer, setup and inbox and mobile setup. A full manual accessibility audit is pending.
- `npm test` passed 44 tests, `npm run typecheck` and `npm run build` passed, and `npm run test:browser` passed in Chrome against an isolated production server. The [test fixtures](../tests/fixtures) are synthetic. No email was sent.
- Local development and worker processes were launched for this handoff. They depend on the computer and the processes remaining active. There is no public deployment, cross-device account or installed system scheduler.

### Next decisions

1. Establish a verified sender and public HTTPS unsubscribe origin. Check delivery, permanent bounces, retry limits and latency with consenting recipients in staging.
2. Add recoverable accounts and migrate guest activity without exposing one user’s data to another. Define retention for orphaned guest profiles and verification records.
3. Compare recommendations against manually reviewed student CVs and employer requirements. Measure the PRD’s precision and freshness targets. Expand relevant student employers toward 30–50, then test coverage, closure latency and link validity.
4. Finish pilot requirements including account deletion, sign-in, history and notes, reporting, operations monitoring and deployment configuration. Payments and referral workflows remain later releases.

## Cloud deployment — 22 December 2026

The founder authorized deployment to their Vercel account and creating a free Supabase project in Mumbai. The Supabase project is [firstping](https://supabase.com/dashboard/project/jfblsceanqykgukznhri); the Vercel Hobby team is `goralchawla`.

The migration `supabase/migrations/202612220001_firstping.sql` created all 11 tables in the private `firstping` schema. The follow-up `202612220002_firstping_runtime_role.sql` created a `firstping_app` runtime role, enabled row-level security on every application table, and granted access only to that role. Live SQL checks confirm `anon` and `authenticated` have no table access and RLS is enabled on all 11 tables. A server-only PostgreSQL adapter uses transaction-mode pooling, TLS verification, a small connection pool and short transactions. Local SQLite remains the default without `DATABASE_URL`.

The hosted app registers a Next.js `after()` task during home and alerts page requests. A row in `worker` acts as a 10-minute shared cooldown so concurrent visitors do not overlap imports. The task polls the 20 approved boards concurrently, records healthy snapshots or source errors, then processes subscriptions and delivery after the response. This starts the first import when a visitor opens the app and refreshes again when the app is in active use; it cannot run while nobody visits. A Vercel Hobby Cron is limited to once per day, and Vercel documentation says automated requests cannot reach projects protected by Vercel Authentication. The automatic approval reviewer also rejected disabling SSO. No bypass was created. Normal site access may require the founder's Vercel login. Email is still gated until a verified sender, `RESEND_API_KEY`, `FIRSTPING_FROM` and the public `FIRSTPING_URL` are configured. Browser notifications work only while the page is visible or the user enabled them.

The runtime adapter and server-side refresh task pass all 44 tests, TypeScript checks and a production Next.js build. A previous email cancellation race discovered during database adapter work now reserves rate-limit and contact rows atomically and passes its regression test. Both application migrations were applied to Supabase; RLS, role grants and the role's login flag were verified live. Supabase Root 2021 CA is pinned in the server adapter so TLS verification works with the shared pooler. The runtime project is Git-linked and the production database URL is stored as a sensitive Vercel environment value. The dashboard's exact shared transaction-pooler hostname and application-role format are configured. Commit `71a01f7` removed the adapter's global advisory lock. Commit `33833f4` batches job upserts in 50-row chunks, fetches boards concurrently, and caps snapshot persistence at two boards so page reads retain a pool connection. Its production deployment is READY. Live `/` and `/alerts` requests returned HTTP 200; the first refresh checked all 20 registered sources, with zero source errors and 666 active job rows in Supabase. No Vercel runtime errors appeared for the deployment. No user subscription has been created. Email delivery remains gated until a verified sender, `RESEND_API_KEY`, `FIRSTPING_FROM` and the public `FIRSTPING_URL` are configured. Vercel SSO will stay enabled; the automatic approval reviewer rejected disabling it, so visitors must authenticate with Vercel. The worker refreshes at most every ten minutes while the app is actively visited and cannot run while nobody visits. Keep the Vercel Hobby deployment within its personal development and testing limits.

## Milestone 3 — Personal portfolio and public demo, 22 December 2026

The founder's new scope decision supersedes the CV-subscription startup milestone above and the original commercial roadmap in the [PRD](../FirstPing-PRD.md). FirstPing is now a free portfolio project: one protected personal instance stores one reviewed CV profile and can email only its owner; a separate public demo lets visitors browse and track jobs. Visitors can fork the repo and configure their own private copy. Billing and shared visitor email profiles are out of scope.

**Personal profile.** The old alert page is now **My CV profile** at `/profile`. It accepts PDF, DOCX or TXT, parses the file locally and stores only reviewed roles, skills and filters. There are no instant alerts, app inbox, pause/resume controls, paid tiers or product-style subscription flow. A verified recipient and configured Resend sender are required before saving the morning email. Existing jobs can be previewed, while only listings first discovered after setup enter future digests. Email is one digest per selected local calendar day, skipped when there are no matches, with a one-click stop-email link. CV files and raw CV text stay in the browser.

**Scheduling.** Vercel's private scheduled function checks email delivery hourly and shares a six-hour refresh cooldown with open-session requests. A new feed snapshot is matched against the single saved profile; the daily digest is emitted after the selected local time. Vercel Hobby can delay a scheduled call by up to 15 minutes. The hourly function target has no public URL and does not rely on disabling Vercel Authentication. The hourly schedule is included in both projects' build output; the public mode returns before database access.

**Public mode and database isolation.** `FIRSTPING_MODE=public` hides `/profile` and blocks its server actions. `FIRSTPING_MODE=personal` enables the profile. The personal owner key is stable across browsers and is stored only as a Vercel environment secret. The new Supabase public role can read source/job listings and access bookmarks, follows and applications only when the transaction's owner matches a database-local setting derived from the server-verified cookie. It has no privileges on `personal_profiles`, contacts, verification requests, digest batches, matches or the worker. Supabase migrations `202612220003_firstping_public_browse_role.sql` and `202612220004_personal_profile.sql` applied successfully; live catalog and profile grants and the owner-scoped policy predicates were inspected. The historical internal table was renamed to `personal_profiles` without dropping its rows. The previous broad tracker policy was rejected by automatic review and was not applied.

**Validation.** `npm test` passed 42 tests; `npm run typecheck`, `npm run build` and `npm run test:browser` passed. The browser check verified that public mode hides the profile route while personal mode shows the CV fields and parses the synthetic PDF in-browser; axe reported no violations on those tested pages. Unit tests exercise one-digest-per-day behavior, no backfill, source outages, closures, email retries and matching. These tests use synthetic postings; they did not send a live email. The deployment environment has no Resend key or verified sender yet, so actual email delivery and mailbox receipt remain unverified.

**Remaining deployment steps.** Configure `FIRSTPING_MODE=personal` and a stable private `FIRSTPING_PERSONAL_KEY` on the existing SSO-protected Vercel project. Create a separate public `firstping-demo` project using the restricted `firstping_public` role. Configure the owner's Resend API key, verified sender and HTTPS origin only in the private project. After those values are set, deploy, verify live public and private access, and trigger a scheduled run to confirm collection and delivery status.
