# Localization — implementation and operating guide

Marble Universe ships in **ten languages**. This document is the authority for how
that works, what is enforced by tests, and what a human still has to do in the
Play Console.

Status verified 2026-08-09 by running the commands quoted here — not inherited
from an earlier revision.

| Thing | State | How it was checked |
|---|---|---|
| i18n runtime | shipped, dependency-free, OTA-eligible | `npx jest src/i18n` — 66 tests |
| 10 app catalogs | complete, key-for-key with English | catalog-parity tests, same run |
| 10 store listings | written, all within Play's limits | `npx jest tests/storeListing` — 100 tests |
| Listing push to Play | **staged all 10 against the live API; `:commit` blocked by 403** | `node scripts/push_play_listings.js` |
| Full suite | 76 suites / 873 tests green, `tsc --noEmit` clean | `npm test`, `npx tsc --noEmit` |

---

## 1. The ten locales, and why these ten

Chosen by **Google Play user base**, not by global speaker counts. Those lists
differ enough that using the wrong one wastes the whole translation budget.

| # | Play code | Language | Why |
|---|---|---|---|
| 1 | `en-US` | English | Source of truth; fallback for every miss |
| 2 | `hi-IN` | Hindi | India is Play's largest market by installs |
| 3 | `es-419` | Spanish (LatAm) | **Not `es-ES`** — the Play base is Mexico + LatAm |
| 4 | `pt-BR` | Portuguese (Brazil) | Top-3 Play market; `pt-PT` is a rounding error |
| 5 | `id` | Indonesian | Very large, chronically under-served Android base |
| 6 | `ru-RU` | Russian | Spans CIS markets beyond RU itself |
| 7 | `ja-JP` | Japanese | Small population, outsized spend per user |
| 8 | `de-DE` | German | Highest-ARPU European market |
| 9 | `fr-FR` | French | France plus francophone Africa, which is Android-dominant |
| 10 | `ko-KR` | Korean | High spend, high review volume |

### The omission that looks like a mistake

**There is no Simplified Chinese (`zh-CN`), on purpose.** Google Play does not
operate in mainland China. Mandarin is the largest language on earth and close to
worthless *on this storefront* — adding it buys Singapore and diaspora installs
only. If Chinese is ever wanted it should be `zh-TW` (Taiwan, where Play does
operate), and it should **displace** the weakest entry rather than being bolted on.
`resolve.test.ts` asserts `zh-CN` is absent so this decision is not quietly
reversed.

### Next in line

If an eleventh locale is added, take it from `NEXT_IN_LINE` in
`src/i18n/locales.ts` rather than guessing again: `tr-TR`, `vi`, `th`, `it-IT`,
`zh-TW`.

### Arabic is deliberately NOT on the list

`RTL_LOCALES` in `src/i18n/locales.ts` is an empty array and a test asserts it
stays empty. **RTL is a layout task, not a translation task.** The HUD, offer
sheet and roster all use absolute positioning with hard-coded left/right offsets,
so adding `ar` without an RTL layout pass ships a visibly broken app rather than a
translated one. If that array ever becomes non-empty, `I18nManager.isRTL` handling
and a full layout audit are **prerequisites, not follow-ups**.

---

## 2. Architecture

```
src/i18n/
  locales.ts           the ten locales, fallback map, RTL tripwire
  resolve.ts           locale resolution, interpolation, plural rules
  deviceLocales.ts     reads the device language WITHOUT a native module
  index.ts             the store, t(), tPlural(), useT(), LOCALE_LABELS
  catalogs/
    index.ts           static registry binding locale -> catalog
    en-US.ts           SOURCE OF TRUTH (exports EN, type MessageKey)
    hi-IN.ts es-419.ts pt-BR.ts id.ts ru-RU.ts ja-JP.ts de-DE.ts fr-FR.ts ko-KR.ts
  resolve.test.ts      resolution, parity, placeholder and brand guards
  plural.test.ts       per-language segment counts against the real catalogs
```

### Three build-relevant decisions

**No i18n library.** `i18n-js` and `react-intl` were both rejected. This app needs
~110 keys and four plural rules; the whole runtime is under 100 lines. Every added
dependency is EAS Build install time plus a peer-dep negotiation with
RN 0.81 / React 19, and this project's SDK 54 peer graph is already fragile
(see `AGENTS.md`).

**No `Intl.PluralRules`.** Hermes ships without full ICU data unless built with
it, so `Intl.PluralRules` is either absent or English-only on many Android
devices. It would appear to work in Jest (Node has full ICU) and silently degrade
on device — the worst possible failure shape. The four rules are hand-implemented
and unit-tested.

**No `expo-localization`.** It is the obvious choice and it is wrong *right now*:
it is a native module, so adding it means a **native rebuild, not an OTA**, and
release #1 is already on Play's internal track. `deviceLocales.ts` reads the
locale off React Native's existing bridge instead — `I18nManager` on Android,
`SettingsManager.settings.AppleLanguages` on iOS.

> **The one thing this costs us:** only iOS exposes the full *ordered* preference
> list; Android's core bridge gives the single active locale. That is acceptable
> because `resolveLocale` takes a list and a one-element list is valid input. It
> is also the reason to revisit `expo-localization` **at the next native rebuild**,
> where `Localization.getLocales()` would give Android its ordered list too.

### Locale resolution

```
device tags -> canonical() -> exact match? -> language match? -> DEFAULT_LOCALE
```

Handled explicitly, each because it silently drops installs otherwise:

- `pt_BR` (Android's underscore form) and `JA-jp` (mixed case) both normalize.
- `es-419` keeps its numeric UN M.49 region un-uppercased.
- Every Spanish region maps to `es-419`, **including `es-ES`** — imperfect for
  Castilian readers, categorically better than falling back to English.
- `pt-PT` maps to `pt-BR` for the same reason.
- `de-AT` maps to `de-DE`; region misses never fall through to English when the
  language is shipped.
- Device preference **order** is honoured, and each entry is tried
  exactly-then-by-language before moving on, so a supported second choice never
  loses to a language-level match on an unsupported first choice.

### Fallback is per key, not per catalog

`translationFor()` is three tiers: locale catalog → English → **the key itself**.
Returning the key is deliberate. A visible `vessel.err.join` in QA gets reported
and fixed; a blank label ships unnoticed.

---

## 3. Authoring rules for catalogs

`src/i18n/catalogs/en-US.ts` is the only place a player-facing sentence is
authored. Rules, each enforced by a test:

1. **Keys are semantic, never literal.** `ad.notice.capped`, not
   `thats_all_the_ad_rewards`. When English wording changes the key must not, or
   all nine other catalogs orphan.
2. **Never assemble a sentence from fragments at the call site.** Word order is
   not universal — Japanese and Korean put the verb last. Interpolate a whole
   sentence with `{placeholders}`; never `t('a') + count + t('b')`.
3. **Plurals go through `plural.*`**, never `n === 1` at the call site. See §4.
4. **`brand.name` is `Marble Universe` in all ten catalogs.** Asserted. It is a
   proper noun; a transliterated title would not match the app's display name.
5. **Placeholder sets must match English.** A translator dropping `{count}`
   produces a sentence with no number in it and nothing else would notice.
6. **`LEN`-marked keys are length-constrained.** They live in fixed-width HUD
   chips. German and Russian run 20-35% longer than English, so an
   accurate-but-long translation there does not wrap — it clips.
   `plural.test.ts` enforces a codepoint budget on `action.drop`, `hud.full`,
   `skins.worn`, `skins.wear`.

### Tone rules that must survive translation

Carried into all nine translation briefs, because a mistranslation here has a
business cost, not a cosmetic one:

- Error strings state **what did not happen** and whether a retry helps. They
  never blame the player.
- `ad.notice.capped` and `ad.notice.dismissed` are **not errors.** The cap
  working is not a malfunction, and closing a video is the player's own action.
  Reporting either as a fault invites a lost-tokens support ticket and a one-star
  review.
- No message states a token **total** — SSV is asynchronous, and a number the
  server has not agreed to is a support incident.

Register per locale: German `du`, French `tu`, Japanese ですます, Korean 해요체,
Indonesian `kamu`. Consistency within a catalog matters more than the choice.

---

## 4. Plurals

`plural.*` values are **pipe-separated segments in CLDR category order**. The
segment count is a property of the language, not a style choice:

| Segments | Order | Locales |
|---|---|---|
| 1 | `other` | `ja-JP`, `ko-KR`, `id` — no grammatical plural at all |
| 2 | `one\|other` | `en-US`, `de-DE`, `fr-FR`, `es-419`, `pt-BR`, `hi-IN` |
| 3 | `one\|few\|many` | `ru-RU` |

```ts
tPlural('plural.marbles', 22);   // "22 marbles"
tPlural('plural.marbles', 3);    // ru-RU: the `few` (genitive singular) form
```

Three traps this design exists to avoid:

- **Russian is not one/other.** 1 and 21 are `one`; 2-4 are `few`; 5-20 and 11
  are `many`. `n === 1 ? a : b` is grammatically wrong on most real counts.
- **French and Hindi treat 0 as singular.** CLDR puts Hindi with French here, not
  with English — the most likely plural bug in the table, given India is the
  largest market.
- **Japanese and Korean have no plural**, and want a counter word (個, 명, 本).

`plural.test.ts` asserts the segment count per locale, that `{count}` is in every
segment, that Russian's three forms actually differ (catching a copy-paste), and
that `selectPlural` never returns `undefined` for any locale/key/count — the real
crash shape is an index past the end of a short segment list, then `.replace`
throwing inside render.

---

## 5. Using it in code

```tsx
import { useT, tPlural } from '../i18n';

const Component = () => {
  const t = useT();                       // subscribes; re-renders on change
  return <Text accessibilityLabel={t('action.dropA11y')}>{t('action.drop')}</Text>;
};
```

- **In components use `useT()`**, not the imperative `t`. It subscribes to the
  locale so a language change re-renders, and it deliberately returns a **new
  function identity** on change — a stable identity would let memoized subtrees
  keep rendering the old language.
- **The imperative `t()` is for non-components**: stores, flow logic, error
  handlers. It reads the active locale at call time.
- **Never hold `t` in a module-level constant.** `adOfferCopy.ts` exports
  `adCredited()` / `adPending()` as functions for exactly this reason: a constant
  would freeze whatever language was active at import (English, since the store
  hydrates after module load).
- **Never capture `t` in a long-lived RAF/physics closure.** Those closures
  capture state (see `AGENTS.md`); read it fresh.
- `accessibilityLabel` is player-facing and **is** translated. The `*A11y` keys
  exist for this and are full descriptive phrases, not terse button labels.

### Adding a locale

Four edits, and the tests fail if any is missed:

1. `src/i18n/catalogs/<locale>.ts` — full catalog.
2. `SUPPORTED_LOCALES` in `locales.ts`.
3. `CATALOGS` in `catalogs/index.ts` — **static import**. Metro bundles
   statically; a dynamic `require(\`./${locale}\`)` either fails to resolve at
   build time or silently pulls in nothing, surfacing as every string falling back
   to English on device while working fine in Jest.
4. `LOCALE_LABELS` in `i18n/index.ts` — the language's name **in its own
   language**, never translated.

Plus `docs/store-listings/<locale>.md` and the `LOCALES` array in
`scripts/push_play_listings.js`.

---

## 6. The language picker

`SettingsMenu.tsx` lists all ten locales plus **System default**, in a bounded
scroll view so eleven rows cannot push the privacy link off a short sheet.

Two details that are load-bearing:

- Active state compares against `override`, **not** `locale`. Otherwise
  "System default" never looks selected — it ticks "English" instead, and the
  player cannot tell whether they are following the system.
- `null` override means follow the device. This is a **real feature, not a debug
  toggle**: players in multilingual markets (India especially) routinely run an
  English phone and want the app in Hindi, or vice versa. Play reviewers also use
  it to check a listing language without reflashing a device.

The override persists via `kv.ts` under `settings.locale`, hydrated manually —
matching `settingsStore.ts`, because zustand's `persist` rehydrates async, races
first render, and resolves storage at module scope, which has crashed this app
before.

**First render is already localized.** The store's initial value resolves from
`deviceLocales()` synchronously at module load. Waiting for `hydrate()` would
flash English for a frame on every launch, which is the single most-reported
localization complaint in app reviews.

---

## 7. Store listings

Copy lives in markdown, which **is** the artifact — nothing in the app reads it,
so a source constant would be dead code that drifts from what was pasted into the
console.

| Locale | File |
|---|---|
| `en-US` | `docs/STORE_LISTING.md` |
| the other nine | `docs/store-listings/<locale>.md` |

Each file has exactly three fenced blocks in order: **title, short, full**. Order
matters, not headings — a translated file may localize its own markdown headings.

### Measured lengths (all within Play's limits)

| Locale | title /30 | short /80 | full /4000 |
|---|---|---|---|
| en-US | 15 | 63 | 1946 |
| hi-IN | 15 | 53 | 1970 |
| es-419 | 15 | 70 | 2135 |
| pt-BR | 15 | 70 | 2136 |
| id | 15 | 70 | 2303 |
| ru-RU | 15 | 58 | 2092 |
| ja-JP | 15 | 39 | 1073 |
| de-DE | 15 | **71** | 2174 |
| fr-FR | 15 | **71** | 2320 |
| ko-KR | 15 | 35 | 1092 |

German and French sit 9 characters from the 80-char ceiling. Any future edit to
those two short descriptions is the most likely way to break the listing push.

### What `tests/storeListing.test.ts` enforces (100 assertions)

- All three limits, counted in **codepoints** so Devanagari and CJK are not
  over-counted by UTF-16 surrogate pairs.
- Title is the untranslated brand in every locale.
- The real level targets `22` and `98` appear unrounded — a reviewer can see the
  HUD, and "about 20" is a discrepancy they can catch.
- The retired `Marbles Generations` wordmark appears nowhere.
- Localized copy **differs** from English. This catches a placeholder file created
  as an English copy, which would pass every other check while shipping English
  to a Japanese storefront.
- **No deferred feature is claimed.** There is no IAP, no achievements, no
  leaderboards, no platform sign-in.

The last one bans the **claim, not the word**. The English listing legitimately
says *"no leaderboard to climb over anyone"*, and every translation keeps that
denial — a flat word ban would fail on correct copy. Each occurrence must be
preceded by a negation, and the negation list covers all ten languages because a
Latin `\b` word boundary is meaningless in Devanagari, Japanese and Korean.

> **This guard has been seen to fail.** Injecting *"Kletter in der globalen
> Rangliste nach oben und sammle Erfolge!"* into `de-DE.md` turns it red with the
> offending context quoted; removing it turns it green. A guard nobody has watched
> fail is not known to work.

### Pushing to Play

```bash
node scripts/push_play_listings.js            # dry run — stages, then discards
node scripts/push_play_listings.js --commit   # publishes
```

All ten locales go in **one edit**, deliberately: a Play edit is a transaction.
Ten separate edits can leave the listing half-translated if #6 fails, and a
half-translated listing is live and visible. The script validates all ten files
*before* opening the edit, and discards the edit on any failure so no dangling
edit is left on the app.

#### The 403 that is not a broken credential

The dry run stages all ten locales successfully against the live API. `:commit`
returns **403 `PERMISSION_DENIED`**.

The service account is a **Release manager** — it can upload AABs and create
releases. Store listing text is **store presence**, a *different* Play permission.
This is not a key problem, an API-enablement problem, or a package-mismatch
problem, and `verify_play_credential.js` passes throughout.

**Fix (owner):** Play Console → Users and permissions → the service account →
grant **"Edit store listing, pricing & distribution"**. Then re-run with
`--commit`.

**Alternative:** paste the blocks by hand, ten times, from the ten markdown files.

---

## 8. What is NOT localized, and what that costs

Honest gaps. None blocks the launch; all are visible to a player.

- **Store graphics are English-only.** The 512² icon, the 1024×500 feature
  graphic and the three screenshots are generated by
  `scripts/gen_store_assets.js` and carry English text. Play accepts per-locale
  graphics; supplying only English means every storefront shows English artwork.
  The generator draws its wordmark with `ctx.fillText`, so localizing it is a
  code change plus a **vision check of every regenerated PNG** — geometry and
  wordmark bugs are invisible in code review and glaring in the image.
- **Some UI strings remain hard-coded.** The migration covered the keys that
  exist; strings with no matching key were left in English rather than inventing
  keys (adding a key to `en-US.ts` without adding it to nine other catalogs fails
  the parity test). Known remainders include several `Splash.tsx` screen titles,
  the `AdOfferSheet` body copy, `GuessPicker` prompts, `GuessRevealSheet` labels,
  and `CHALICE FULL · NEXT` in the HUD. Finding them:
  ```bash
  grep -rnoE "'[A-Z][^']{3,60}'" app/ src/components/ --include=*.tsx \
    | grep -viE "styles|import|testID|#|flex|center|rgba|absolute|t\('"
  ```
  Each is a catalog key + ten translations. Do it in one batch, not piecemeal.
- **The privacy policy is English-only** at `https://www.onyxmoon.fun/privacy`.
  Play accepts a single-language policy URL; it is not a submission blocker.
- **No pseudo-localization pass.** The clipping tripwire is a character budget,
  which is a proxy. Actual clipping is only visible on a device — check German
  and Russian on the narrowest supported screen.
- **Nothing has been seen rendered in a non-English locale on hardware.** The
  catalogs, resolution, plurals and listing limits are all machine-verified; the
  *appearance* of Hindi, Japanese and Korean glyphs in the real HUD is not.
  Switch language in Settings on the internal-testing build and look.

---

## 9. Shipping this

The app-side work is **pure JS**, so it is OTA-eligible — no native module was
added, which was the deciding factor against `expo-localization`.

```bash
npm test                       # 76 suites / 873 tests
npx tsc --noEmit               # must exit 0
npx eas update --branch production --message "i18n: 10 locales"
```

Bump `OTA_TAG` in `app/index.tsx` first so the in-app credits show which bundle
is loaded, and clear `/tmp/metro-cache*` if credentials changed since the last
update (`eas update` inlines the LOCAL `.env` and babel caches it).

The store listings are independent of the binary — they can be pushed before or
after the OTA, and need only the Play permission in §7.
