# FirstPing build brief

Updated 21 December 2026. The founder’s development request supersedes the earlier instruction to defer implementation. Work in tested increments, use the PRD as the reference, keep the UI restrained, and commit only after a useful step works with a real database.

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

## Limitations and next milestones

1. **Identity and relevance** — implement verified sign-up, sign-out, account deletion and editable job preferences. Allow onboarding without a CV. Test authorization with two accounts. Add transparent eligibility checks and match reasons. Current early-career ordering uses title and job-type signals only. A city list can miss roles and some sources omit job type, work mode or publication date. A published listing may be old or already filled.
2. **Timely alerts** — choose worker hosting and a verified sender. Implement persistent, deduplicated instant alerts and local-time daily digests with unsubscribe controls. Test retries and ineligible matches. Confirm polling terms per board and validate the employer shortlist before expanding toward 30–50 employers.
3. **Pilot readiness** — add optional private CV handling, reporting, application dates, notes and history, stronger verification and cross-source deduplication, staging configuration, operations and accessibility checks. Revisit all 12 PRD scenarios. Keep referrals and payments out of this release.

Outstanding founder decisions include the final brand, employer coverage, alert thresholds and infrastructure budget. The [PRD roadmap](../FirstPing-PRD.md#16-release-roadmap) remains the reference for later phases.
