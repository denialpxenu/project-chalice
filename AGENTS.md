# Marble Universe — Agent Operating Notes

## What This Is
A new 3D cooperative-multiplayer marble physics game. Spun out from Project Marbles.
Shipping name is **Marble Universe**; the repo/directory is still `project-chalice`,
the Expo slug is still `marbles-generations`, and the Android package is still
`com.onyxmoon.marblesgenerations`. Those three are IDENTITY, not branding:
the slug binds to the EAS project and the package is permanent once published
to Play. Only the user-facing `name` changed.

## Product Decisions — READ FIRST
`docs/PRODUCT_DECISIONS.md` is authoritative for identity, skins, monetization,
and build-variant policy. `docs/BACKLOG.md` holds requested-but-unbuilt work and
the open design questions blocking it. Locked decisions, in brief:
- **Identity: Play Games Services**, not Google OAuth. Supabase has no PGS
  provider, so verification goes through a Supabase Edge Function.
- **Anon auth is enabled** and stays; PGS layers on top. Durable session storage
  is DONE: `src/data/sessionStore.ts` persists the Supabase session into
  `kv.ts` `secret` (SecureStore), chunked to dodge the 2048-byte item limit.
  `ensureAnonSession()` in `src/data/authIdentity.ts` is **single-flight** — it
  must stay that way. Before that fix, three concurrent launch-time callers
  (`store.connect()` + two in `worldActions.ts`) each saw "no session" and each
  called `signInAnonymously()`, minting a fresh user per launch; token balances
  and AdMob SSV rewards landed on abandoned users. Never call
  `supabase.auth.signInAnonymously()` directly — always go through
  `ensureAnonSession()`. The device logs `AUTHIDENTITY user=<8char>
  origin=created|restored durable=<bool>`; `origin=restored` on a second launch
  is the regression check.
- **Skins are per-vessel** (marbles, glass, pedestal, desert); the owner's
  choice is what visitors see.
- **Monetize with BOTH rewarded ads and IAP.** Entitlements are server-side
  only (RLS + `SECURITY DEFINER` RPC + AdMob SSV) — never device-local.
- **Trunk-based, no production branch.** Debug UI (level +/- buttons, version
  string) gates on `process.env.APP_VARIANT !== 'production'` so it is
  dead-stripped from production bundles.

## Localization — 10 locales shipped
`docs/LOCALIZATION.md` is authoritative. Key constraints for anyone touching UI text:
- **All player-facing strings go through `src/i18n`.** In components use `useT()`;
  the imperative `t()` is for stores/flows only. Never hold `t` in a module-level
  constant or a RAF/physics closure — both freeze the language.
- **`src/i18n/catalogs/en-US.ts` is the source of truth.** Adding a key there
  WITHOUT adding it to all nine other catalogs fails a parity test. Do string
  work in batches, not piecemeal.
- **No i18n library, no `Intl.PluralRules`, no `expo-localization`** — each was
  rejected for a specific reason (bundle/peer-dep risk, missing ICU data in
  Hermes, and native-rebuild-vs-OTA respectively). Don't "improve" this by adding
  one; read §2 of the doc first.
- **Plurals are pipe-separated by CLDR category** and the segment count differs
  per language (ru = 3, ja/ko/id = 1, rest = 2). Never branch on `n === 1`.
- **`RTL_LOCALES` is empty and a test keeps it empty.** Arabic needs a layout
  pass, not a translation.

## SDK & Tooling
- **Expo SDK 54 pinned** (matches user's Expo Go install). Read https://docs.expo.dev/versions/v54.0.0/ before native/config changes.
- **Never `expo install <pkg>`** — use `npm install <pkg> --legacy-peer-deps`. SDK 54 + RN 0.81 + React 19 peer deps conflict otherwise.
- After installing any expo-prefixed module, run `npx expo install --check` — the package's internal version differs from the SDK version, and wrong major causes Gradle compile failure on EAS Build.
- React Native 0.81, React 19.1.0, TypeScript 5.9 strict.

## Stack
- 3D: `three` + `@react-three/fiber` + `@react-three/drei` + `expo-gl`
- Physics: `cannon-es` + `@react-three/cannon`
- State: `zustand`
- Realtime/auth (later): Supabase
- Tests: `jest` + `jest-expo` + `ts-jest`

## Filesystem
- **Active path: `/home/andrew/Projects/project-chalice/` (WSL native).**
- Do NOT develop from `/mnt/c/` — Metro bundling 3-5× slower across WSL filesystem boundary.

## Dev Server
```bash
cd /home/andrew/Projects/project-chalice
npm run tunnel     # = npx expo start --tunnel --port 8082
```
Port 8082 — Project Marbles already owns 8081.

## Runtime Constraints (React Native, not browser)
- `crypto.getRandomValues()` NOT polyfilled — `uuid` crashes at module load. Use `expo-crypto` or static sentinels.
- `SafeAreaView` from `react-native` is deprecated — use `react-native-safe-area-context`.
- Three.js + R3F on RN: textures must be loaded via `expo-asset` first, raw URL imports fail.

## 3D / Physics
- `cannon-es` uses `y-up` by default (matches three.js). Chalice opening points +Y, gravity is `-Y`.
- Pure JS — OTA-eligible. Only `expo-gl` is native, and the API surface is stable.
- Render the Canvas inside a single fullscreen `<View>`. Don't nest `<Canvas>` inside scrolling/safe-area wrappers initially — measure first.

## TDD Discipline
- Tests live in `src/**/*.test.ts(x)` and `tests/`. Run with `npm test`.
- Game logic (leveling, scoring, marble effects, fill detection) must have failing test FIRST.
- 3D render components are integration-tested manually on device; pure helpers around them are unit tested.

## OTA / Build
- EAS Update channels: `development`, `preview`, `production`.
- Pure JS changes → OTA. Native module add/remove or `app.json` plugin changes → APK rebuild.
- Bump `OTA_TAG` constant in `app/index.tsx` for each `eas update --branch preview` push so the in-app credits show which build is loaded.

## Git
- Active branch: `main` (trunk-based)
- Remote: TBD (will push to `github.com/denialpxenu/project-chalice`)

## Supabase / Migrations
- Project ref `frtedkwjcdmlsukxstrv` (shared with Project Marbles).
- Apply DDL: `PGPASSWORD='<db-pw>' node scripts/apply_migration.js supabase/migrations/<file>.sql`
- **Pooler host is `aws-1-us-east-2.pooler.supabase.com:5432`, user `postgres.<ref>`.**
  Not the guessable `aws-0-us-east-1`. Wrong pooler hosts still resolve in DNS and
  accept TCP, then fail with "(ENOTFOUND) tenant/user not found" — so DNS/port
  checks prove nothing. `db.<ref>.supabase.co` is AAAA-only, unreachable from WSL2.
- The `service_role` JWT CANNOT run DDL (PostgREST only) and is rejected by the
  Management API (wants a `sbp_` PAT). DDL needs the DB password.
- plpgsql: never name a `RETURNS TABLE` OUT param after a real column — it stays
  in scope for the whole body and raises 42702. Use an `out_` prefix.
- Credentials live in EAS env vars (`eas env:list --environment preview`), NOT in
  `.env` — `.env` is gitignored and EAS builds from the git archive, so a local
  `.env` silently yields a credential-less build.
