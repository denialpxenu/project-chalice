/**
 * Hindi (hi-IN) catalog.
 *
 * Translation decisions, kept consistent throughout this file:
 *  - vessel   -> पात्र  (a shared holding-vessel; neutral, not religious like कलश)
 *  - marble   -> कंचा / कंचे (the everyday North-Indian word for a playing marble;
 *               गोली would read as "pill/bullet", संगमरमर is the stone)
 *  - glass    -> कांच  (the material, used for the GLASS skin category and tagline)
 *  - pedestal -> चौकी  (a low stand; short enough for a category chip.
 *               पीठिका is technically closer but is Sanskritised and long)
 *  - token    -> टोकन  (established loanword for soft currency; it is also
 *               invariant in the plural, which is correct Hindi)
 *  - skin     -> स्किन (established gaming loanword)
 *  - level    -> स्तर
 *
 * Devanagari has no letter case, so the ALL-CAPS emphatic English UI strings
 * (BEGIN, DROP, SKINS, WORN...) are rendered as ordinary Devanagari words; the
 * emphasis is carried by the UI, not the script.
 *
 * LEN-marked keys (action.drop, hud.full, hud.level, skins.worn, skins.wear)
 * use the shortest idiomatic form available: छोड़ें, भर गया!, लगा है, लगाएँ.
 *
 * Plurals supply one|other. Hindi treats the count-noun as invariant for
 * टोकन and योगदानकर्ता, so those two segments differ only where the noun
 * genuinely inflects (कंचा -> कंचे).
 */

export const HI_IN: Record<string, string> = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': 'मिलकर हम कांच भरते हैं।',

  // ---- Primary actions ----
  'action.begin': 'शुरू करें',
  'action.drop': 'छोड़ें',
  'action.dropA11y': 'पात्र में एक कंचा छोड़ें',
  'action.continue': 'आगे बढ़ें',
  'action.cancel': 'रद्द करें',
  'action.retry': 'फिर कोशिश करें',
  'action.close': 'बंद करें',
  'action.create': 'पात्र बनाएँ',
  'action.join': 'कोड से जुड़ें',

  // ---- HUD ----
  'hud.full': 'भर गया!',
  'hud.level': 'स्तर {level}',
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': 'सेटिंग्स खोलें',
  'hud.rosterA11y': 'देखें कि इस पात्र में कौन-कौन है',
  'hud.returnA11y': 'साझा पात्र पर वापस जाएँ',
  'hud.shopA11y': 'टोकन: {n}. स्किन स्टोर खोलें',
  'hud.skinsA11y': 'स्किन गैलरी खोलें',

  // ---- Vessel creation / joining ----
  'vessel.shared': 'साझा पात्र',
  'vessel.nameLabel': 'नाम (वैकल्पिक)',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': 'सार्वजनिक',
  'vessel.private': 'निजी',
  'vessel.listedPublicly': 'सार्वजनिक सूची में',
  'vessel.privateCodeOnly': 'निजी — केवल कोड से',
  'vessel.publicHint': 'कोई भी इस पात्र को खोजकर इसमें शामिल हो सकता है।',
  'vessel.privateHint': 'केवल कोड रखने वाले लोग ही शामिल हो सकते हैं।',
  'vessel.findableHint': 'कोई भी इस पात्र को सार्वजनिक सूची में पा सकता है।',
  'vessel.noContributors': 'अभी कोई योगदानकर्ता नहीं',

  // ---- Vessel errors: each says plainly what did not happen. ----
  'vessel.err.create': 'पात्र नहीं बन पाया।',
  'vessel.err.insecureDevice': 'इस डिवाइस पर पात्र सुरक्षित रूप से नहीं बनाया जा सकता।',
  'vessel.err.codeGen': 'कोड नहीं बन पाया। फिर कोशिश करें।',
  'vessel.err.offline': 'कनेक्शन नहीं है। ऑनलाइन होने पर फिर कोशिश करें।',
  'vessel.err.codeReserve': 'कोड सुरक्षित नहीं हो पाया। फिर कोशिश करें।',
  'vessel.err.join': 'उस पात्र में शामिल नहीं हो पाए।',
  'vessel.err.codeInvalid': 'यह पात्र कोड मान्य नहीं है।',
  'vessel.err.codeNotFound': 'इस कोड से कोई पात्र नहीं मिला।',
  'vessel.err.visibility': 'दृश्यता नहीं बदल पाई। आपका पात्र पहले जैसा ही है।',

  // ---- Guessing ----
  'guess.exact': 'बिल्कुल सही',
  'guess.soClose': 'बहुत करीब',
  'guess.notBad': 'ठीक-ठाक',
  'guess.aBitOff': 'थोड़ा दूर',
  'guess.wayOff': 'बहुत दूर',
  'guess.revealed': 'खुल गया',
  'guess.noTokens': 'इस बार कोई टोकन नहीं',
  'guess.skipA11y': 'अनुमान छोड़कर सीधे स्तर शुरू करें',
  'guess.continueA11y': 'अगली पीढ़ी पर आगे बढ़ें',

  // ---- Settings ----
  'settings.title': 'सेटिंग्स',
  'settings.closeA11y': 'सेटिंग्स बंद करें',
  'settings.reduceGraphics': 'ग्राफ़िक्स कम करें',
  'settings.sound': 'ध्वनि',
  'settings.privacy': 'गोपनीयता नीति',
  'settings.skins': 'स्किन',
  'settings.languageBack': 'वापस',
  'settings.language': 'भाषा',
  'settings.languageSystem': 'सिस्टम की भाषा',

  // ---- Skins ----
  'skins.title': 'स्किन',
  'skins.closeA11y': 'स्किन गैलरी बंद करें',
  'skins.cat.marbles': 'कंचे',
  'skins.cat.glass': 'कांच',
  'skins.cat.pedestal': 'चौकी',
  'skins.cat.desert': 'रेगिस्तान',
  'skins.owned': 'आपके पास है',
  'skins.free': 'मुफ़्त',
  'skins.onYourVessel': 'आपके पात्र पर',
  'skins.worn': 'लगा है',
  'skins.wear': 'लगाएँ',
  'skins.err.alreadyOwned': 'यह पहले से आपके पास है।',
  'skins.err.offline': 'आप ऑफ़लाइन लग रहे हैं। कोई शुल्क नहीं लिया गया।',
  'skins.err.purchase': 'यह पूरा नहीं हो पाया। कोई शुल्क नहीं लिया गया।',
  'skins.err.ownerOnly': 'आने वाले लोग क्या देखेंगे, यह केवल पात्र का मालिक बदल सकता है।',
  'skins.err.buyFirst': 'पहले इसे लें — फिर यह पात्र पर लग सकेगी।',
  'skins.err.apply': 'यह स्किन नहीं लग पाई। आपका पात्र पहले जैसा ही है।',
  'skins.unlocked': '{name} खुल गई।',
  'skins.nowWorn': '{name} अब आपके पात्र पर है।',

  // ---- Rewarded ads. `capped` and `dismissed` are plain facts, not faults. ----
  'ad.watch': 'देखें · +{tokens}',
  'ad.declineA11y': 'नहीं, धन्यवाद — विज्ञापन देखे बिना आगे बढ़ें',
  'ad.notice.credited': 'टोकन जुड़ गए। पात्र का आनंद लें।',
  'ad.notice.pending': 'देखने के लिए धन्यवाद — आपके टोकन कुछ ही पल में दिखेंगे।',
  'ad.notice.capped':
    'आज के विज्ञापन इनाम इतने ही थे। यह सीमा आधी रात (UTC) पर फिर से शुरू होती है।',
  'ad.notice.unauthenticated': 'विज्ञापनों से टोकन कमाने के लिए साइन इन करें।',
  'ad.notice.noFill': 'अभी कोई विज्ञापन उपलब्ध नहीं है। कुछ देर बाद फिर कोशिश करें।',
  'ad.notice.dismissed': 'विज्ञापन पूरा होने से पहले बंद हुआ — इस बार कोई टोकन नहीं।',
  'ad.notice.timeout':
    'विज्ञापन लोड होने में बहुत समय लगा। अपना कनेक्शन देखकर फिर कोशिश करें।',
  'ad.notice.error': 'अभी विज्ञापन लोड नहीं हो पाया। कोई शुल्क नहीं लिया गया।',

  // ---- Plurals: one|other ----
  'plural.marbles': '{count} कंचा|{count} कंचे',
  'plural.contributors': '{count} योगदानकर्ता|{count} योगदानकर्ता',
  'plural.tokens': '{count} टोकन|{count} टोकन',
  'plural.adsLeft': 'आज {count} विज्ञापन बाकी|आज {count} विज्ञापन बाकी',
};
