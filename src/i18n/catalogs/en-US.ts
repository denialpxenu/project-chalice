/**
 * English source catalog — the ONE place a player-facing sentence is authored.
 *
 * Rules that keep this file translatable:
 *
 * 1. **Keys are semantic, not literal.** `ad.notice.capped`, never
 *    `thats_all_the_ad_rewards`. When the English wording changes the key must
 *    not, or every other catalog silently orphans.
 * 2. **No sentence assembled from fragments at the call site.** Word order is
 *    not universal; Japanese and Korean put the verb last. Interpolate a whole
 *    sentence with `{placeholders}`, never `t('a') + count + t('b')`.
 * 3. **Plurals go through `plural.*` entries**, not `n === 1` at the call site.
 *    Russian has one/few/many; Japanese has none at all.
 * 4. **The brand is not a string to translate.** `brand.name` is asserted
 *    identical in all ten catalogs by resolve.test.ts.
 *
 * Length discipline: German and Russian run 20-35% longer than English, Japanese
 * shorter. Anything living in a fixed-width HUD chip is marked LEN in a comment
 * so a translator knows to stay terse rather than accurate-but-clipped.
 */

export const EN = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': 'Together We Fill The Glass.',

  // ---- Primary actions ----
  'action.begin': 'BEGIN',
  'action.drop': 'DROP', // LEN: main button, keep <= 8 chars
  'action.dropA11y': 'Drop marble',
  'action.continue': 'CONTINUE',
  'action.cancel': 'Cancel',
  'action.retry': 'Try again',
  'action.close': 'Close',
  'action.create': 'CREATE VESSEL',
  'action.join': 'JOIN WITH CODE',

  // ---- HUD ----
  'hud.full': 'FULL!', // LEN: overlay chip, keep very short
  'hud.level': 'LEVEL {level}', // LEN: chip
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': 'Open settings',
  'hud.rosterA11y': 'Show who is in this vessel',
  'hud.returnA11y': 'Return to shared vessel',
  'hud.shopA11y': 'Tokens: {n}. Open the skin shop',
  'hud.skinsA11y': 'Open skins',

  // ---- Vessel creation / joining ----
  'vessel.shared': 'Shared Vessel',
  'vessel.nameLabel': 'Name (optional)',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': 'Public',
  'vessel.private': 'Private',
  'vessel.listedPublicly': 'Listed publicly',
  'vessel.privateCodeOnly': 'Private — code only',
  'vessel.publicHint': 'Anyone can find and join this vessel.',
  'vessel.privateHint': 'Only people with the code can join.',
  'vessel.findableHint': 'Anyone can find this vessel in the public list.',
  'vessel.noContributors': 'No contributors yet',

  // ---- Vessel errors. Each names what did NOT happen, so the player knows
  //      whether to retry. Never collapse these into one generic message. ----
  'vessel.err.create': 'Something went wrong creating the vessel.',
  'vessel.err.insecureDevice': 'Cannot create a vessel securely on this device.',
  'vessel.err.codeGen': 'Could not generate a code. Try again.',
  'vessel.err.offline': 'No connection. Try again when online.',
  'vessel.err.codeReserve': 'Could not reserve a code. Try again.',
  'vessel.err.join': 'Could not join that vessel.',
  'vessel.err.codeInvalid': 'That is not a valid vessel code.',
  'vessel.err.codeNotFound': 'No vessel found with that code.',
  'vessel.err.visibility': 'Could not change visibility. Your vessel is unchanged.',

  // ---- Guessing ----
  'guess.exact': 'EXACT',
  'guess.soClose': 'SO CLOSE',
  'guess.notBad': 'NOT BAD',
  'guess.aBitOff': 'A BIT OFF',
  'guess.wayOff': 'WAY OFF',
  'guess.revealed': 'REVEALED',
  'guess.noTokens': 'No tokens this time',
  'guess.skipA11y': 'Skip guessing and start the level',
  'guess.continueA11y': 'Continue to the next generation',

  // ---- Settings ----
  'settings.title': 'Settings',
  'settings.closeA11y': 'Close settings',
  'settings.reduceGraphics': 'Reduce graphics',
  'settings.sound': 'Sound',
  'settings.privacy': 'Privacy policy',
  'settings.skins': 'Skins',
  'settings.languageBack': 'Back',
  'settings.language': 'Language',
  'settings.languageSystem': 'System default',

  // ---- Skins ----
  'skins.title': 'SKINS',
  'skins.closeA11y': 'Close skins',
  'skins.cat.marbles': 'MARBLES',
  'skins.cat.glass': 'GLASS',
  'skins.cat.pedestal': 'PEDESTAL',
  'skins.cat.desert': 'DESERT',
  'skins.owned': 'Owned',
  'skins.free': 'Free',
  'skins.onYourVessel': 'On your vessel',
  'skins.worn': 'WORN', // LEN: badge
  'skins.wear': 'WEAR', // LEN: badge
  'skins.err.alreadyOwned': 'Already owned.',
  'skins.err.offline': 'You appear to be offline. Nothing was charged.',
  'skins.err.purchase': 'That did not go through. Nothing was charged.',
  'skins.err.ownerOnly': 'Only the vessel owner can change what visitors see.',
  'skins.err.buyFirst': 'Buy it first — then it can go on the vessel.',
  'skins.err.apply': 'Could not apply that skin. Your vessel is unchanged.',
  'skins.unlocked': '{name} unlocked.',
  'skins.nowWorn': '{name} is now on your vessel.',

  // ---- Rewarded ads ----
  // Wording rationale lives in src/ads/adOfferCopy.ts and applies to every
  // locale: `capped` and `dismissed` are NOT errors and must not read as faults.
  'ad.watch': 'WATCH · +{tokens}',
  'ad.declineA11y': 'No thanks, continue without an ad',
  'ad.notice.credited': 'Tokens added. Enjoy the vessel.',
  'ad.notice.pending': 'Thanks for watching — your tokens will appear in a moment.',
  'ad.notice.capped':
    "That's all the ad rewards for today. The limit resets at midnight UTC.",
  'ad.notice.unauthenticated': 'Sign in to earn tokens from ads.',
  'ad.notice.noFill': 'No ad available right now. Try again in a little while.',
  'ad.notice.dismissed': 'Ad closed early — no tokens this time.',
  'ad.notice.timeout':
    'The ad took too long to load. Check your connection and try again.',
  'ad.notice.error': 'Could not load an ad just now. Nothing was charged.',

  // ---- Plurals. Pipe-separated by CDLR category in the order
  //      zero|one|two|few|many|other, with absent categories omitted from the
  //      END only. English supplies one|other; Russian supplies one|few|many.
  //      Resolution is in pluralCategory(); call sites never branch on n. ----
  'plural.marbles': '{count} marble|{count} marbles',
  'plural.contributors': '{count} contributor|{count} contributors',
  'plural.tokens': '{count} token|{count} tokens',
  'plural.adsLeft': '{count} ad left today|{count} ads left today',
} as const;

export type MessageKey = keyof typeof EN;
