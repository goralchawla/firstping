# FirstPing product and engineering review

21 December 2026 · Baseline `dc7132c` · [PRD](../FirstPing-PRD.md), sections 5, 6, 8 and 14

The founder requested a critical review, a target above 9.5 in each category and a subscription for new openings matched to a CV. This is the free job alert feature in FR-06. Billing remains outside this release.

## What fails a job seeker today

A student can bookmark a role and return to it, but has to keep coming back to find new ones. FirstPing has no way to remember what the student qualifies for, surface a match or notify them. The useful source adapters and tracker solve the surrounding tasks. They leave the central promise unfulfilled.

The original SQLite snapshot has 613 active records from 18 boards. Only 7 have the internship label. Job type is missing on 325, work mode on 416, and publication date on 124. These are counts of available metadata. The number of roles suitable for students is unknown. “First seen” is a useful timestamp, but a recently imported role may have been open for months.

## Rubric

Scores are engineering judgments on a 0–10 scale. The five categories are weighted equally. A 5 means a partial flow works, 8 means the local path and its failure cases are tested, and 9.5+ requires independent evidence of reliable use under realistic conditions. No score is a hiring metric.

| Category | Before | Finding | Evidence needed for 9.5+ |
| --- | ---: | --- | --- |
| Discovery and usability | 7.5 | The compact explorer works. Old links can silently open a different job. Unknown fields disappear from filters and a management title can rank as junior. | Correct deep links, clear unknowns, discoverable subscription, mobile and keyboard checks, successful student usability trials. |
| CV relevance | 1.0 | A title sort is the only approximation. Neither skills nor eligibility affect the ordering. | Editable evidence, qualification conflicts excluded, representative CV and role evaluations measuring useful matches. |
| Subscriptions | 0.0 | No subscription control, processing or delivery record exists. | New-only opt-in, independent worker, instant and scheduled delivery, no duplicate or stale sends, verified live delivery and unsubscribe. |
| Data reliability | 6.5 | Source failures are handled atomically. Coverage is narrow, old open records persist and independent verification is limited. | Traceable source health, missing-data treatment, closure and recovery tests, measured freshness and broader coverage. |
| Privacy and testing | 7.5 | Scoped SQLite queries and guest isolation work. Clearing a cookie loses access. No account recovery or automated full browser regression suite. | Private CV processing, review before storage, deletion, tested isolation, verified recovery and repeatable end-to-end regression checks. |

**Baseline mean 4.5/10.** The first priority is an explicit path from a reviewed CV to a new matching role. Existing jobs should be available for preview without flooding subscribers. The second priority is to make missing information and delivery failures visible. A paid plan would address neither issue.

## Reassessment on 22 December 2026

The same rubric gives **8.1/10** for the updated product. The core subscription is working locally. The quality target above 9.5 remains unverified. These ratings distinguish local behavior from evidence available only during an actual pilot.

| Category | Before | Now | Change and remaining risk |
| --- | ---: | ---: | --- |
| Discovery and usability | 7.5 | 8.5 | Alerts is visible in navigation and on Explore. My matches keeps filters and pagination. Closed links no longer point at a different vacancy. Mobile and automated accessibility checks passed. Students have yet to try the flow. |
| CV relevance | 1.0 | 8.0 | Local parsing, editable suggestions and requirement checks explain the match. The dictionary and pattern rules miss nonstandard wording, unfamiliar skills and scanned CVs. No representative precision sample exists. |
| Subscriptions | 0.0 | 8.0 | Instant inbox, daily schedule, browser notifications, pause, resume, deletion and conditional email are implemented. Live email delivery, sustained scheduler availability and bounces are open. |
| Data reliability | 6.5 | 7.5 | Twenty boards were checked. Real source outages preserved jobs and recovered. The 671-role snapshot has only 11 internships, 355 missing job types, 447 missing work modes and 151 unknown publication dates. Coverage remains limited. |
| Privacy and testing | 7.5 | 8.5 | Raw documents stay in the browser. An isolated Chrome run covers file import, new arrivals, guest separation, pause and deletion. Four automated accessibility scans were clean. Browser keys still lack recovery and no production access review has taken place. |

The [validation record](BUILD_BRIEF.md#milestone-2--cv-based-subscriptions-22-december-2026) distinguishes automated checks, live source observations and unverified outcomes. A perfect test pass rate on local cases cannot establish relevance, timely email receipt or usability in a real pilot.
