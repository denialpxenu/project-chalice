# Marbles Generations — Agent Operating Notes

## What This Is
A new 3D cooperative-multiplayer marble physics game. Spun out from Project Marbles.
Shipping name is **Marbles Generations**; the repo/directory is still `project-chalice`.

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
