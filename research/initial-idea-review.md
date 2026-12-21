# Initial idea review — 2026-12-21

## Founder idea

A personalized job and internship alert portal that discovers newly published openings across sources, matches them to a candidate's CV and preferences, and sends instant alerts or a daily digest at a selected time. A future referral feature would help users identify relevant people and prepare outreach.

## Competition

- [GetReferral](https://getreferral.in/) already advertises resume matching, company career-page monitoring, morning emails and personalized referral outreach. This is the closest identified competitor.
- [LinkedIn](https://www.linkedin.com/help/linkedin/answer/a511279/job-alerts-on-linkedin?lang=en) provides daily or weekly matching job alerts.
- [CareerOwl](https://careerowl.in/tools/job-alerts?country=IN&role=Software&seniority=Internship%2CEntry%2CJunior) offers free daily or weekly filtered alerts across company career pages.
- [PlacementIndia](https://www.placementindia.com/job-search/create-free-job-alert.php) advertises free alerts within 30 minutes of posting.
- [Presio](https://presio.co/) advertises verified roles, matching and referral requests.

These are advertised capabilities, not independently tested performance.

## Proposed initial positioning

Focus on Indian college students seeking software internships and entry-level roles. Distinguish through speed, eligibility accuracy, direct employer links, deduplication, verified freshness and a small number of relevant alerts. Offer instant notifications for strong matches plus an optional digest. This positioning remains a hypothesis.

## Feasibility and risks

Start with supported employer job feeds using [Greenhouse](https://docs.greenhouse.io/job-board.html), [Lever](https://github.com/lever/postings-api) and [Ashby](https://developers.ashbyhq.com/docs/public-job-posting-api). Store first-seen timestamps separately from source publication timestamps. Monitor a limited company list, handle closed jobs, and avoid collecting account passwords. Obtain permission before sharing CVs or sending referral requests. Universal coverage, pricing, user acquisition, notification quality and willingness to pay remain unvalidated.

## Validation proposal

Recruit 20–30 student testers for a two-week pilot. Monitor a shortlist of 30–50 employers. Measure useful matches, speed against existing alerts, application clicks, repeat engagement, and willingness to pay. Compare free daily alerts against an experimental ₹99–199/month instant-alert tier. Consider short-term passes because job searches often end when the candidate gets hired.

The claimed change in selection probability from 90% to 50% is unverified. Early application can matter, but there is no universal quantified benefit. Measure actual outcomes and avoid guarantees.

No build has been approved. These are research findings and proposed experiments.
