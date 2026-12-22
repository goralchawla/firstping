# FirstPing

FirstPing finds jobs and internships in India from Greenhouse and Lever. Subscribe to matching openings, follow companies, save jobs and track applications. The web app and worker share a local SQLite database.

**Live demo:** [Open FirstPing](https://firstping-pi.vercel.app/)

## Run locally

Use Node.js 24 or newer. From the project root, run the following commands.

```sh
npm ci
npm run sync
npm run dev
```

Open [FirstPing](http://127.0.0.1:3000). The first successful sync populates the database. No account, API key or database server is required.

- Run `npm run sync` again for a fresh snapshot, or `npm run sync -- rubrik wayground` for individual employers. The approved boards and application hosts are in [scripts/sync.ts](scripts/sync.ts).
- For automatic updates, run `npm run watch:jobs` in another terminal. It syncs immediately, then waits ten minutes between passes. Failing sources retry after 20, 40 and then 60 minutes. Stop with Ctrl+C. Run one worker per database.
- Open **Last sync** to check each board. A failed sync preserves its existing listings. The open page checks for updates every minute while visible or while desktop notifications are enabled.
- Use **Guest → Clear my data** before removing cookies if you want to delete your records. The browser holds the guest key. A different browser or hostname will have a separate workspace.

The default database is `data/firstping.sqlite`. Set `FIRSTPING_DB` to the same writable path for the web app and sync process to override it. Keep the database and its journal files private. This version needs persistent local disk and a stable browser cookie. A verified delivery address does not provide account recovery.

## Subscribe to matching jobs

1. Open [Job alerts](http://127.0.0.1:3000/alerts) or choose **Get job alerts** on Explore.
2. Choose an optional text-based PDF, DOCX or UTF-8 TXT CV up to 5 MB. The browser reads it locally. Edit the suggested roles, skills and graduation year, or enter them manually. Scans and encrypted PDFs require manual entry.
3. Choose instant updates, a daily time and time zone, or both. Use **Preview matches** to check real listings before saving. Preview transfers the fields for evaluation. The file and its raw text stay in the browser.
4. Choose **Subscribe**. One editable subscription belongs to this browser. Existing jobs remain under **Current matches**. Explore all results with **My matches**. New discoveries appear in **Inbox**. Optional desktop notifications work while the page is open and the browser allows them.
5. Keep `npm run watch:jobs` running for automatic checks. Jobs are polled about every ten minutes, with digest and email processing every minute between passes. Instant means after discovery. Sleeping or stopping the machine interrupts delivery. Pausing, changing criteria or resuming starts a new window and cancels outstanding deliveries. **Delete alert** removes preferences, contact and inbox history.

Roles match titles. If both roles and skills are present, at least one of each must match. Exact location, type and mode filters require known metadata. Early-career mode excludes senior titles and recognized experience requirements above two years. Rules can miss unusual wording and cannot guarantee eligibility. Check the employer’s original requirements.

## Optional email

In-app alerts work without an email service. To enable email delivery, configure the variables from [.env.example](.env.example) in the ignored `.env.local` for both processes. Use a Resend key, a sender on a verified domain and the application's public HTTPS origin. A reachable unsubscribe page is required. Restart both processes after configuration. Never commit keys.

A six-digit code verifies the recipient before opt-in. Removing the address stops queued email. The unsubscribe link opens a confirmation that removes the email address while preserving in-app alerts. Provider acceptance is distinct from receipt. The local build has no bounce webhook or mail deliverability monitoring. Do not expose the development server publicly.

## Hosted deployment

The hosted app uses the private `firstping` schema in Supabase Postgres. The Vercel server connection uses Supabase's shared transaction pooler, a dedicated `firstping_app` login and the Supabase Root 2021 CA for certificate verification; the browser never receives database credentials. While a visitor uses the site, a server-side refresh checks all employer boards about every ten minutes and processes matching subscriptions. Visiting again starts a refresh when the last one is stale. The Hobby deployment does not sync while nobody is visiting. Vercel sign-in protection remains enabled, so visitors need access to the Vercel project. Email remains unavailable until a verified sender and Resend key are configured.

## Checks

```sh
npm test
npm run typecheck
npm run build
npm run test:browser
```

Unit tests use mocked feeds, a simulated email provider and in-memory SQLite. The browser check requires Google Chrome and free loopback port 3189. It starts a production server with a disposable database, synthetic CVs and email disabled, then runs axe checks on key screens. To run the production build on loopback after building, use `npm start` with the development server stopped.

See the [build brief](research/BUILD_BRIEF.md) for scope, validation and remaining work, and [company icons](research/company-icons.md) for asset sources.
