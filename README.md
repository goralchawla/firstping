# FirstPing

FirstPing is a free portfolio project for finding internships and early-career jobs in India. Browse listings from Greenhouse and Lever, save roles, follow employers and track applications. A private personal instance can match reviewed CV details and email one morning digest to its owner. There are no paid plans or multi-user email subscriptions.

**Live demo:** [Open FirstPing](https://firstping-pi.vercel.app/)

The public demo is for browsing and tracking. To receive a personal digest, fork the repository or deploy your own copy and configure its private profile and email service.

**Live demo:** [Open FirstPing](https://firstping-pi.vercel.app/)

## Run locally

Use Node.js 24 or newer.

```sh
npm ci
cp .env.example .env.local
npm run sync
npm run dev
```

Open [FirstPing](http://127.0.0.1:3000). The default mode is public and does not expose a CV profile. For a private local profile, set `FIRSTPING_MODE=personal` and `FIRSTPING_PERSONAL_KEY` in `.env.local`. Keep the same personal key when reopening the same database.

- Run `npm run sync` to refresh the job catalogue, or `npm run sync -- rubrik wayground` for selected employers.
- Run `npm run watch:jobs` in another terminal for repeated local checks. It syncs immediately and then waits ten minutes between passes. Stop with Ctrl+C.
- The default database is `data/firstping.sqlite`. Set `FIRSTPING_DB` to override it. Keep database files and `.env.local` private.
- Explore, saved jobs, applications and company follows are isolated by a secure browser cookie. Clearing that browser's data removes access to its local activity.

## Private CV profile

Open **My CV profile** in personal mode. FirstPing can parse text-based PDF, DOCX and TXT files in the browser. It never uploads the original CV. Review the suggested roles, skills and graduation year, then add location, job type, work mode and experience preferences. Only the reviewed fields are saved to the private database.

Preview shows current matches. The daily email includes matching roles first discovered after the profile is saved. A role must match a selected role and, when supplied, at least one skill. Missing employer details are treated as unknown, not as proof of eligibility. Check requirements and apply on the employer's own page.

The owner verifies one email address before saving the profile. The email contains the employer, role, location, match explanation and official application link. Empty digests are skipped. Unsubscribe removes the verified address and cancels pending sends. Provider acceptance does not prove inbox delivery.

## Email setup

Email is optional until the private instance is configured. In Resend, create an API key and verify a sender domain. Add these values to `.env.local` for local use or to the private Vercel project's encrypted environment variables:

```dotenv
RESEND_API_KEY=
FIRSTPING_FROM=FirstPing <alerts@your-verified-domain.example>
FIRSTPING_URL=https://your-private-firstping-domain.example
```

Never commit the key or paste it into the repository. A sender on a verified domain is needed for normal delivery. After configuration, restart the local server or redeploy the private Vercel project, then verify the recipient from **My CV profile**.

## Vercel and Supabase

The repository supports separate deployments from the same code:

- **Public demo** — `FIRSTPING_MODE=public`. Visitors can browse and track jobs. The route and server actions for personal CV and email preferences are disabled. The public database login can read job listings and write visitor tracking, but it has no grants on profile, contact, digest or verification tables.
- **Personal instance** — `FIRSTPING_MODE=personal`, `FIRSTPING_PERSONAL_KEY` set, and Vercel Authentication enabled. The owner configures their recipient and Resend sender privately. The browser never receives database credentials.

For hosted storage, apply all SQL migrations in `supabase/migrations/` to your own Supabase project. Use the transaction pooler URL for `DATABASE_URL`; the private app and public demo should use separate database logins. The personal runtime uses `firstping_app`. The public demo uses `firstping_public`. The migration creates the public role and limits its table grants.

Vercel's private scheduled function checks profile delivery hourly. It refreshes employer boards no more than once per six hours, collects new matches and sends the digest around the selected local time. On Hobby, scheduled calls may arrive up to 15 minutes late. The public deployment receives the same schedule definition but exits before opening the database; it never sends personal email. A local `watch:jobs` process can provide repeated local checks while it is running.

## Checks

```sh
npm test
npm run typecheck
npm run build
npm run test:browser
```

The automated browser check uses synthetic listings and local SQLite. It does not send email.
