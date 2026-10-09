# Vercel HTTPS host and relay-size preflight

- Checked: 2026-10-09 (Asia/Bangkok)
- Scope: official platform limits and local NestJS entrypoint/configuration only
- Result: **NestJS hosting is supported; deployment and payload relay remain unverified**

## Official platform facts checked

- Vercel's NestJS integration deploys the application as one Vercel Function and recognizes `src/main.ts` as an entry point. The local API has `apps/api/src/main.ts`; this is a candidate when `apps/api` is selected as the project root.
- Vercel Hobby is free for personal, non-commercial use. The Functions documentation reports a 4.5 MB maximum for each request or response body. A function may also time out according to its plan/runtime duration configuration.
- The current queue worker remains on the Home PC and polls outbound. Hosting the API does not host or replace that worker.

Sources: [NestJS on Vercel](https://vercel.com/docs/frameworks/backend/nestjs), [Vercel Hobby plan](https://vercel.com/docs/plans/hobby), [Vercel Functions limits](https://vercel.com/docs/functions/limitations).

## Local project inspection

- `apps/api/src/main.ts` uses NestJS `app.listen()` and binds `0.0.0.0` when `VERCEL=1`; otherwise it defaults to loopback.
- The local API workspace declares its build script and Supabase Auth dependencies. Vercel CLI 63.1.0 is now cached under `D:\GF_web_APP\.cache\vercel-cli-npm-cache`; it was not installed globally and did not modify package manifests. No project link, deployment, custom domain, or public endpoint exists yet.
- A read-only `whoami` check using the D:-resident CLI global-config directory returned unauthenticated; no account identity or token was emitted. An interactive sign-in window is now open for the user to authenticate an existing account; at the latest check the process was still running and no auth file had been created.
- Source/configuration checks do not establish build success on Vercel, secret configuration, public HTTPS, authenticated mobile reachability, or Home-worker roundtrip.

## Current external prerequisites

- The export helper process is live at `waiting-for-db-password`; the output directory has no encrypted dump, the temporary directory has no plaintext file, and the process has no TCP connection to the Supabase PostgreSQL port. Workspace environment files contain no `SUPABASE_DB_PASSWORD`, `PGPASSWORD`, `PGPASSFILE`, `DATABASE_URL`, or `SUPABASE_DB_URL` key. No credential value was read into evidence.
- `Get-Volume` reports no removable volumes. The only present PnP match for Android/ADB is `spacedesk Android Control`, a virtual device rather than a physical phone.
- `manage-bde -status D:` was denied because the process lacks administrative rights; BitLocker/WMI status was unavailable. D: at-rest volume encryption remains unverified.

## Contract impact

Do not send potentially large ciphertext/audio bodies through a Vercel Function. The proposed D20 relay must either use short-lived run-scoped signed URLs for direct encrypted object upload/download, with owner/run/expiry/size/hash binding and deletion/TTL purge, or enforce and test a strict payload cap no larger than 4.5 MB. Reject oversized payloads; never truncate them or fall back to plaintext. Direct transfer and its expiry/deletion behavior are not implemented or verified.
