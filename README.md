# FirstPing

Browse jobs and internships in India from Greenhouse and Lever, follow employers, save openings and track applications. This first build runs locally with Next.js, TypeScript and SQLite.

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
- Open **Last sync** to check each board. A failed sync preserves its existing listings. The web page rereads SQLite once per minute while visible.
- Use **Guest → Clear my data** before removing cookies if you want to delete your records. The browser holds the guest key. A different browser or hostname will have a separate workspace.

The default database is `data/firstping.sqlite`. Set `FIRSTPING_DB` to the same writable path for the web app and sync process to override it. Keep the database and its journal files private. This version needs a persistent local disk and has no cross-device sign-in or email delivery.

## Checks

```sh
npm test
npm run typecheck
npm run build
```

Tests use mocked feed responses and in-memory SQLite. To run the production build on loopback after building, use `npm start` with the development server stopped.

See the [build brief](research/BUILD_BRIEF.md) for scope, validation and remaining work, and [company icons](research/company-icons.md) for asset sources.
