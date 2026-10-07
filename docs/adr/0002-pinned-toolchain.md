# ADR-0002: Pinned bootstrap toolchain

- Status: Accepted for P01; recheck on upgrades
- Date: 2026-10-07

## Selected versions

| Component | Exact version | Basis |
|---|---:|---|
| Node.js | `24.18.0` (workspace engine range `>=24.15 <25`) | Installed; meets Angular 22 and NestJS requirements |
| npm | `11.12.1` | Installed; npm workspaces and lockfile |
| Angular / Angular CLI | `22.2.1` | Current stable registry version and active Angular line |
| Ionic Angular | `9.0.6` | Ionic v9 official support includes Angular 22 |
| Capacitor Core / CLI / Android | `8.5.2` | Current compatible Capacitor v8 line |
| NestJS Core / Common / Platform Express | `12.1.2` | Current stable registry version; Node 24 supported |
| class-validator | `0.15.1` | Required by NestJS `ValidationPipe` at runtime |
| class-transformer | `0.5.1` | Required by NestJS `ValidationPipe` at runtime |
| TypeScript | `6.0.3` | Angular 22 peer range is `>=6.0 <6.1` |
| RxJS | `7.8.2` | Angular peer-compatible 7.x release |
| zone.js | `0.16.3` | Angular 22 accepts `~0.16.0` |
| Zod | `4.6.5` | Shared runtime schemas in `@secretary/contracts` |
| ESLint / Angular ESLint / TypeScript ESLint | `10.12.0` / `22.5.0` / `8.71.1` | Pinned lint toolchain; TypeScript ESLint peer supports TypeScript 6.0 |
| Prettier | `3.9.9` | Pinned format check/write tool |
| `@types/node` | `24.19.1` | Matches installed Node.js major |
| Supabase CLI | `2.109.0` | Existing executable; use local config only in P01 |
| GitHub Actions | checkout `v7.0.1`, setup-node `v7.0.0` | Current releases checked 2026-10-07 |

All direct npm dependencies are exact pins and a root `package-lock.json` is required. `latest` tags were queried from the npm registry on 2026-10-07; official Angular, Ionic, NestJS, Capacitor and Supabase documentation was checked the same day. The lockfile is the build-time authority after install.

## Compatibility sources

- https://angular.dev/reference/versions
- https://ionicframework.com/docs/angular/overview
- https://docs.nestjs.com/first-steps
- https://capacitorjs.com/docs/android
- https://supabase.com/docs/guides/local-development
- https://github.com/actions/checkout/releases
- https://github.com/actions/setup-node/releases

## Consequences

- Do not run Angular 22 with TypeScript 7; its documented peer range excludes TypeScript 7.
- Do not claim Supabase local runtime is working until Docker is available and `supabase start` succeeds.
- Android SDK already exists on E:; set `ANDROID_HOME` process-scoped and keep Gradle cache/temp on D:.
