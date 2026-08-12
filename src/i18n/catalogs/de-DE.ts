/**
 * German catalog (de-DE).
 *
 * Translation decisions:
 * - Address form: informal **du** throughout (casual co-op game, not enterprise
 *   software). Imperatives are singular: "Versuch es nochmal", "Melde dich an".
 * - vessel  → **Gefäß** (das Gefäß). In ALL-CAPS UI strings ß becomes SS per
 *   German orthography: "GEFÄSS ERSTELLEN".
 * - marble  → **Murmel** (die Murmel, pl. Murmeln)
 * - glass   → **Glas**
 * - pedestal→ **Sockel**
 * - token   → **Token** (established gaming loanword; casual plural "Tokens")
 * - skin    → **Skin** (der Skin) — kept, as in German gaming usage.
 * - LEN keys stay terse: DROP → "WERFEN" (6), FULL! → "VOLL!" (5),
 *   WORN → "AKTIV" (5), WEAR → "TRAGEN" (6), and "LEVEL" is kept rather than
 *   "EBENE"/"SPIELSTUFE" because it is both idiomatic and short.
 * - Errors name what did not happen and whether a retry helps; they never blame
 *   the player. `ad.notice.capped` / `ad.notice.dismissed` are purely factual.
 * - Plurals: two segments, one|other, each carrying {count}.
 */

export const DE_DE: Record<string, string> = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': 'Gemeinsam füllen wir das Glas.',

  // ---- Primary actions ----
  'action.begin': 'STARTEN',
  'action.drop': 'WERFEN',
  'action.dropA11y': 'Murmel fallen lassen',
  'action.continue': 'WEITER',
  'action.cancel': 'Abbrechen',
  'action.retry': 'Nochmal versuchen',
  'action.close': 'Schließen',
  'action.create': 'GEFÄSS ERSTELLEN',
  'action.join': 'MIT CODE BEITRETEN',

  // ---- HUD ----
  'hud.full': 'VOLL!',
  'hud.level': 'LEVEL {level}',
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': 'Einstellungen öffnen',
  'hud.rosterA11y': 'Anzeigen, wer in diesem Gefäß ist',
  'hud.returnA11y': 'Zurück zum gemeinsamen Gefäß',
  'hud.shopA11y': 'Token: {n}. Skin-Shop öffnen',
  'hud.skinsA11y': 'Skins öffnen',

  // ---- Vessel creation / joining ----
  'vessel.shared': 'Gemeinsames Gefäß',
  'vessel.nameLabel': 'Name (optional)',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': 'Öffentlich',
  'vessel.private': 'Privat',
  'vessel.listedPublicly': 'Öffentlich gelistet',
  'vessel.privateCodeOnly': 'Privat — nur mit Code',
  'vessel.publicHint': 'Alle können dieses Gefäß finden und beitreten.',
  'vessel.privateHint': 'Nur wer den Code hat, kann beitreten.',
  'vessel.findableHint':
    'Alle können dieses Gefäß in der öffentlichen Liste finden.',
  'vessel.noContributors': 'Noch keine Beteiligten',

  // ---- Vessel errors ----
  'vessel.err.create': 'Beim Erstellen des Gefäßes ist etwas schiefgelaufen.',
  'vessel.err.insecureDevice':
    'Auf diesem Gerät lässt sich kein Gefäß sicher erstellen.',
  'vessel.err.codeGen': 'Es konnte kein Code erzeugt werden. Versuch es nochmal.',
  'vessel.err.offline': 'Keine Verbindung. Versuch es wieder, wenn du online bist.',
  'vessel.err.codeReserve':
    'Der Code konnte nicht reserviert werden. Versuch es nochmal.',
  'vessel.err.join': 'Der Beitritt zu diesem Gefäß hat nicht funktioniert.',
  'vessel.err.codeInvalid': 'Das ist kein gültiger Gefäß-Code.',
  'vessel.err.codeNotFound': 'Zu diesem Code gibt es kein Gefäß.',
  'vessel.err.visibility':
    'Die Sichtbarkeit konnte nicht geändert werden. Dein Gefäß bleibt unverändert.',

  // ---- Guessing ----
  'guess.exact': 'GENAU',
  'guess.soClose': 'GANZ NAH',
  'guess.notBad': 'NICHT SCHLECHT',
  'guess.aBitOff': 'ETWAS DANEBEN',
  'guess.wayOff': 'WEIT DANEBEN',
  'guess.revealed': 'AUFGEDECKT',
  'guess.noTokens': 'Diesmal keine Token',
  'guess.skipA11y': 'Schätzen überspringen und das Level starten',
  'guess.continueA11y': 'Weiter zur nächsten Generation',

  // ---- Settings ----
  'settings.title': 'Einstellungen',
  'settings.closeA11y': 'Einstellungen schließen',
  'settings.reduceGraphics': 'Grafik reduzieren',
  'settings.sound': 'Ton',
  'settings.privacy': 'Datenschutz',
  'settings.skins': 'Skins',
  'settings.languageBack': 'Zurück',
  'settings.language': 'Sprache',
  'settings.languageSystem': 'Systemsprache',

  // ---- Skins ----
  'skins.title': 'SKINS',
  'skins.closeA11y': 'Skins schließen',
  'skins.cat.marbles': 'MURMELN',
  'skins.cat.glass': 'GLAS',
  'skins.cat.pedestal': 'SOCKEL',
  'skins.cat.desert': 'WÜSTE',
  'skins.owned': 'Im Besitz',
  'skins.free': 'Gratis',
  'skins.onYourVessel': 'Auf deinem Gefäß',
  'skins.worn': 'AKTIV',
  'skins.wear': 'TRAGEN',
  'skins.err.alreadyOwned': 'Hast du schon.',
  'skins.err.offline': 'Du bist offline. Es wurde nichts abgebucht.',
  'skins.err.purchase': 'Der Kauf kam nicht durch. Es wurde nichts abgebucht.',
  'skins.err.ownerOnly':
    'Nur wer das Gefäß besitzt, kann ändern, was Besuchende sehen.',
  'skins.err.buyFirst': 'Erst kaufen — dann kann er aufs Gefäß.',
  'skins.err.apply':
    'Der Skin konnte nicht angewendet werden. Dein Gefäß bleibt unverändert.',
  'skins.unlocked': '{name} freigeschaltet.',
  'skins.nowWorn': '{name} ist jetzt auf deinem Gefäß.',

  // ---- Rewarded ads. `capped` and `dismissed` are NOT faults. ----
  'ad.watch': 'ANSEHEN · +{tokens}',
  'ad.declineA11y': 'Nein danke, ohne Werbung weitermachen',
  'ad.notice.credited': 'Token hinzugefügt. Viel Spaß im Gefäß.',
  'ad.notice.pending':
    'Danke fürs Ansehen — deine Token erscheinen in einem Moment.',
  'ad.notice.capped':
    'Das waren alle Werbe-Belohnungen für heute. Das Limit wird um Mitternacht UTC zurückgesetzt.',
  'ad.notice.unauthenticated': 'Melde dich an, um Token durch Werbung zu erhalten.',
  'ad.notice.noFill':
    'Gerade ist keine Werbung verfügbar. Versuch es später nochmal.',
  'ad.notice.dismissed': 'Werbung früher beendet — diesmal keine Token.',
  'ad.notice.timeout':
    'Die Werbung hat zu lange geladen. Prüf deine Verbindung und versuch es nochmal.',
  'ad.notice.error':
    'Die Werbung konnte gerade nicht geladen werden. Es wurde nichts abgebucht.',

  // ---- Plurals: one|other ----
  'plural.marbles': '{count} Murmel|{count} Murmeln',
  'plural.contributors': '{count} Beteiligter|{count} Beteiligte',
  'plural.tokens': '{count} Token|{count} Tokens',
  'plural.adsLeft': '{count} Anzeige heute übrig|{count} Anzeigen heute übrig',
};
