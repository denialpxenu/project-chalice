# Marble Universe — Product Summary and Milestones

**Last updated:** 2026-08-13  
**Current release:** 1.1.0 / Android versionCode 7  
**Distribution:** Google Play internal testing  
**Repository:** `project-chalice`  
**Public app name:** Marble Universe

## Product summary

Marble Universe is a 3D cooperative multiplayer marble-physics game from Onyx Moon LLC. Every player contributes marbles to a shared vessel and shared level. The server-backed count is authoritative: when the vessel fills, the generation advances for everyone, and the next vessel requires a larger cooperative contribution.

The central product idea is that progression is collective rather than player-local. A level can eventually exceed what one person can reasonably fill alone, making shared vessels, joining, contribution, and discovery the core loop.

The app is built as a native Android application with Expo SDK 54, React Native, React Three Fiber, Three.js, Cannon-ES physics, Zustand state management, and Supabase-backed persistence/realtime behavior.

## Current shipped capabilities

### Cooperative vessel gameplay

- 3D rotatable camera and interactive vessel scene.
- Physics-based marble drops using Cannon-ES.
- Procedurally scaling vessels and level capacity.
- Server-authoritative shared contribution count.
- Fill-to-advance progression.
- Create a vessel and join an existing vessel by share code.
- Vessel roster and shared-world state.
- Anonymous sessions with durable SecureStore-backed session persistence.
- Single-flight anonymous-session initialization prevents concurrent launch callers from creating multiple abandoned users.
- Static settled-fill rendering keeps high-capacity levels performant without simulating every settled marble as a physics body.

### Marble and progression systems

- Normal, multiplier, exploder, and eraser marble types are represented in the game model.
- Guessing mechanic before eligible levels, with bucket selection and completion reveal.
- Server-side jitter prevents guessing from being reduced to a fixed client-visible curve.
- Guess rewards are credited through server-authoritative logic.
- Guessing is optional and skippable, so a backend or network failure does not block entry to the vessel.

### Skins and token economy

- Per-vessel cosmetic selections for four surfaces: marbles, glass, pedestal, and desert.
- The vessel owner's environmental selection is what visitors see.
- First-party skins are parameter packs rather than large texture assets.
- Skin catalogue and prices are server-authoritative.
- Skin ownership and selection use protected RPC/server paths; the client is not an entitlement authority.
- Earn-only token flow currently includes guessing rewards and rewarded-ad rewards.
- Rewarded-ad policy is **10 tokens per completed view**, capped at **5 views per UTC day**.
- Skin price parity is protected between database migrations and client definitions.

### Rewarded advertising

- AdMob rewarded-ad integration with consent gating.
- The client offers the ad but does not credit the wallet locally.
- AdMob server-side verification (SSV), nonce tickets, replay protection, beneficiary binding, and server-side daily caps protect the grant path.
- Production and test-device handling are separated.
- Revenue reporting reads paid SSV grants rather than trusting client callbacks.

The current economy also has an operational reporting path. The initial measured baseline was small and explicitly treated as directional: six SSV-paid views, three viewers, 60 ad tokens, 220 guessing tokens, 300 tokens spent, and 30 tokens of wallet float. Estimated revenue based on a placeholder eCPM is not settled AdMob revenue.

### Localization and accessibility-oriented UI work

- Ten shipped locale catalogs with parity tests.
- Store listing source text maintained for the shipped locales.
- Player-facing strings are routed through the project i18n system.
- Interactive controls were brought to the 48dp touch-target floor where applicable.
- Production builds omit preview/debug controls through build-variant gating.

### Audio in version 1.1.0

Version 1.1.0 adds the first native audio implementation:

- `expo-audio` is bundled as a native dependency.
- Deterministic 16-bit, mono, 44.1 kHz WAV cues are included:
  - `assets/audio/drop.wav`
  - `assets/audio/level-complete.wav`
- Audio loading is lazy; native audio is not probed during launch.
- One player is cached per cue.
- Drop playback is rate-limited to 80 ms.
- Level-complete playback is rate-limited to 1.5 seconds.
- Playback failures are contained and cannot crash gameplay.
- The existing persisted sound setting controls actual playback.
- The audio source generator and reproducibility settings are retained in the repository.

## Technical architecture

| Area | Implementation |
|---|---|
| Mobile framework | Expo SDK 54 / React Native 0.81 / React 19 |
| 3D rendering | Three.js, React Three Fiber, Drei, Expo GL |
| Physics | Cannon-ES and React Three Cannon |
| Client state | Zustand |
| Backend | Supabase database, RPCs, Realtime, Edge Functions |
| Authentication | Anonymous Supabase sessions now; Play Games Services account upgrade planned |
| Ads | AdMob rewarded ads with SSV |
| Audio | Expo Audio with lazy cue players |
| Tests | Jest, jest-expo, ts-jest, TypeScript strict typecheck |
| Release | EAS Build / EAS Update / Google Play internal testing |
| Localization | In-repository catalogs and parity tests; no external i18n dependency |

Immutable store/EAS identity:

- Expo slug: `marbles-generations`
- Android package: `com.onyxmoon.marblesgenerations`
- EAS project/channel: production channel for store builds

The repository name and slug are historical identity values and are intentionally not being renamed to the public product name.

## Major accomplishments by release

### Foundation and gameplay

- Spun the 3D cooperative concept out of Project Marbles.
- Established the shared-vessel progression model.
- Built the 3D scene, camera, vessel, marble rendering, physics, level scaling, and fill progression.
- Corrected vessel-capacity and high-level performance issues with static settled-fill rendering.
- Hardened vessel creation and join flows so expected failures do not crash the game.

### Multiplayer and identity

- Added Supabase-backed shared worlds and contribution RPCs.
- Added create-vessel and join-by-code flows.
- Enabled anonymous auth for low-friction entry.
- Added durable session storage and then fixed concurrent session creation with a single-flight identity path.

### Economy and monetization

- Added server-authoritative guessing, jitter, settlement, and token rewards.
- Added skin catalogue, entitlements, per-vessel selections, purchase flow, and parity checks.
- Added rewarded-ad offer flow, consent handling, test-device safeguards, SSV verification, nonce tickets, and UTC quota enforcement.
- Added revenue and economy reporting plus a recurring weekly report process.

### Release operations

- Completed the first production-track release as version 1.0.0 / versionCode 6.
- Added repeatable publishing and post-release closeout runbooks.
- Added binary-level verification for embedded production advertising/backend configuration.
- Added localized Play listing and release-note source material for ten locales.
- Promoted version 1.1.0 / versionCode 7 to the Google Play internal testing track.

### Audio release

- Replaced the silent sound abstraction with a native, failure-safe audio path.
- Added reproducible audio assets and cue-specific rate limits.
- Shipped audio as version 1.1.0, correctly treating the native dependency as a rebuild-required change rather than an OTA-only change.

## Timeline of major accomplishments

| Date | Milestone |
|---|---|
| **2026-07-31** | Locked the core product decisions: Play Games Services as the eventual identity upgrade, anonymous entry, per-vessel skins, rewarded ads plus IAP as the long-term monetization direction, server-authoritative entitlements, trunk-based releases, and the token-economy constraints. |
| **2026-08-01** | Hardened vessel creation; shipped the guessing mechanic, static fill/capacity model, and fill-to-advance gameplay foundations. High-level performance work established a flat-cost settled-fill representation instead of simulating every settled marble. |
| **2026-08-02** | Added the rewarded-ad policy, consent gate, native bridge, server grant path, AdMob SSV Edge Function, server ticket/reward flow, and initial production publishing checklist. |
| **2026-08-03** | Hardened SSV behavior and database permissions; added the first-party skin schema and corrected terminal SSV responses so malformed or rejected callbacks do not cause retry storms. |
| **2026-08-04–06** | Resolved repeated native-ad/GL startup contention and branding/store-asset issues. Corrected the publishing credential verification procedure and removed a deferred native probe that was not a valid fix for the grey-screen path. |
| **2026-08-07** | Fixed a missing rewarded-ad initialization call site that made the WATCH path unreachable at a later level. Added the ordered store-and-ads operational path. |
| **2026-08-08** | Shipped the first-party skin system end to end, applied the skin migration, added revenue-operations automation, and placed a production-AdMob build on the internal track. |
| **2026-08-09** | Added listing-push tooling and re-verified the Play launch state. Added iOS advertising consent/attribution configuration work. |
| **2026-08-10** | Shipped ten locale catalogs and localized store listings. Stabilized the token economy and skin price ladder. Tested and then reverted a per-variant package suffix in favor of the simpler one-channel-per-device policy. |
| **2026-08-11** | Added touch-target improvements, test-device registration and diagnostics, AAB preflight verification, internal-track promotion tooling, observable ad lifecycle logging, skin-shop discoverability, durable anonymous sessions, and the single-flight identity fix. |
| **2026-08-12** | Diagnosed and fixed the AdMob SSV identity/nonce issue, proved the first real reward grant, completed the 1.0.0 release preparation, and submitted versionCode 6 for the 1.0.0 release. |
| **2026-08-13** | Completed the 1.0.0 post-release documentation/revenue closeout. Added the release publishing walkthrough and recurring revenue reporting guidance. Implemented native audio cues, generated reproducible WAV assets, bumped the app to 1.1.0, and submitted versionCode 7 to Google Play internal testing. |

## Current status and known gaps

### Current status

- Repository is on `main` with the release work pushed and the working tree clean at the last verified check.
- Current app version is 1.1.0.
- The 1.1.0 native audio build is the current internal-testing release according to the release handoff.
- Automated test and typecheck gates passed for the 1.1.0 release work according to the release record.

### Remaining product work

- Play Games Services sign-in and anonymous-account linking remain planned rather than shipped.
- IAP/RevenueCat remains a product decision and future monetization phase; the current operational reward path is rewarded ads plus guessing rewards.
- Per-vessel discovery/public-list expansion and broader social features remain backlog work.
- Arabic/RTL support requires a layout pass before it can be added to the localization set.
- Physical-device verification remains the authority for visual layout, native audio feel, and interaction quality. Automated tests and artifact inspection do not replace that check.
- Revenue recommendations should remain conservative until there is sufficient volume and actual AdMob eCPM data. Do not reprice the token reward or skin ladder from the initial small sample.

## Source-of-truth files

- `AGENTS.md` — engineering constraints and operating invariants.
- `docs/PRODUCT_DECISIONS.md` — locked product and economy decisions.
- `docs/BACKLOG.md` — shipped and queued work.
- `docs/NEW_APP_PUBLISHING.md` — repeatable release walkthrough.
- `docs/POST_RELEASE_WRAPUP.md` — required post-release closeout.
- `docs/REVENUE_OPS.md` — revenue/economy operations and tuning guidance.
- `scripts/revenue_report.js` — SSV grant and token-economy reporting.
- `src/audio/sound.ts` — native audio abstraction and rate limiting.
- `scripts/generate_audio_assets.py` — reproducible audio asset generation.
