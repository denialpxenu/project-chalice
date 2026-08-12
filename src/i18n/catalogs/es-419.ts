/**
 * Spanish — Latin America (es-419).
 *
 * Regionally neutral LatAm Spanish: `tú` (not `vos`, not `vosotros`),
 * "configuración" rather than the Iberian "ajustes", "adquirir/tener" rather
 * than "comprar" where the copy is about ownership.
 *
 * Translation decisions, kept consistent throughout this file:
 *  - vessel   -> vasija (feminine; the shared glass container. `vaso` would read
 *               as a drinking glass and `recipiente` is clinical)
 *  - marble   -> canica (the pan-LatAm word; `bolita` is regional)
 *  - glass    -> cristal (the material, for the skin category and the tagline)
 *  - pedestal -> pedestal
 *  - token    -> ficha / fichas (soft currency; `token` is an unneeded anglicism)
 *  - skin     -> aspecto / aspectos (kept Spanish; consistent with store copy)
 *
 * ALL-CAPS English UI strings stay uppercase, which is idiomatic for Spanish
 * buttons and badges. Inverted punctuation is preserved: `¡LLENA!`.
 *
 * LEN-marked keys stay within the English budget: SOLTAR (6), ¡LLENA! (7),
 * NIVEL {level}, PUESTO (6), USAR (4).
 *
 * Plurals supply one|other.
 */

export const ES_419: Record<string, string> = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': 'Juntos llenamos la vasija.',

  // ---- Primary actions ----
  'action.begin': 'COMENZAR',
  'action.drop': 'SOLTAR',
  'action.dropA11y': 'Soltar una canica en la vasija',
  'action.continue': 'CONTINUAR',
  'action.cancel': 'Cancelar',
  'action.retry': 'Intentar de nuevo',
  'action.close': 'Cerrar',
  'action.create': 'CREAR VASIJA',
  'action.join': 'UNIRSE CON CÓDIGO',

  // ---- HUD ----
  'hud.full': '¡LLENA!',
  'hud.level': 'NIVEL {level}',
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': 'Abrir la configuración',
  'hud.rosterA11y': 'Ver quiénes están en esta vasija',
  'hud.returnA11y': 'Volver a la vasija compartida',
  'hud.shopA11y': 'Fichas: {n}. Abrir la tienda de aspectos',
  'hud.skinsA11y': 'Abrir la galería de aspectos',

  // ---- Vessel creation / joining ----
  'vessel.shared': 'Vasija compartida',
  'vessel.nameLabel': 'Nombre (opcional)',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': 'Pública',
  'vessel.private': 'Privada',
  'vessel.listedPublicly': 'En la lista pública',
  'vessel.privateCodeOnly': 'Privada — solo con código',
  'vessel.publicHint': 'Cualquiera puede encontrar esta vasija y unirse.',
  'vessel.privateHint': 'Solo quienes tengan el código pueden unirse.',
  'vessel.findableHint': 'Cualquiera puede encontrar esta vasija en la lista pública.',
  'vessel.noContributors': 'Aún no hay colaboradores',

  // ---- Vessel errors: each names plainly what did not happen. ----
  'vessel.err.create': 'La vasija no se creó.',
  'vessel.err.insecureDevice': 'No se puede crear una vasija de forma segura en este dispositivo.',
  'vessel.err.codeGen': 'No se generó un código. Intenta de nuevo.',
  'vessel.err.offline': 'Sin conexión. Intenta de nuevo cuando haya internet.',
  'vessel.err.codeReserve': 'No se pudo reservar un código. Intenta de nuevo.',
  'vessel.err.join': 'No se pudo entrar a esa vasija.',
  'vessel.err.codeInvalid': 'Ese código de vasija no es válido.',
  'vessel.err.codeNotFound': 'No se encontró ninguna vasija con ese código.',
  'vessel.err.visibility': 'La visibilidad no cambió. Tu vasija quedó igual.',

  // ---- Guessing ----
  'guess.exact': 'EXACTO',
  'guess.soClose': 'MUY CERCA',
  'guess.notBad': 'NADA MAL',
  'guess.aBitOff': 'UN POCO LEJOS',
  'guess.wayOff': 'MUY LEJOS',
  'guess.revealed': 'REVELADO',
  'guess.noTokens': 'Esta vez no hay fichas',
  'guess.skipA11y': 'Omitir la adivinanza y comenzar el nivel',
  'guess.continueA11y': 'Continuar a la siguiente generación',

  // ---- Settings ----
  'settings.title': 'Configuración',
  'settings.closeA11y': 'Cerrar la configuración',
  'settings.reduceGraphics': 'Reducir gráficos',
  'settings.sound': 'Sonido',
  'settings.privacy': 'Política de privacidad',
  'settings.skins': 'Aspectos',
  'settings.languageBack': 'Atrás',
  'settings.language': 'Idioma',
  'settings.languageSystem': 'Predeterminado del sistema',

  // ---- Skins ----
  'skins.title': 'ASPECTOS',
  'skins.closeA11y': 'Cerrar la galería de aspectos',
  'skins.cat.marbles': 'CANICAS',
  'skins.cat.glass': 'CRISTAL',
  'skins.cat.pedestal': 'PEDESTAL',
  'skins.cat.desert': 'DESIERTO',
  'skins.owned': 'Adquirido',
  'skins.free': 'Gratis',
  'skins.onYourVessel': 'En tu vasija',
  'skins.worn': 'PUESTO',
  'skins.wear': 'USAR',
  'skins.err.alreadyOwned': 'Ya lo tienes.',
  'skins.err.offline': 'Parece que no hay conexión. No se cobró nada.',
  'skins.err.purchase': 'La compra no se completó. No se cobró nada.',
  'skins.err.ownerOnly': 'Solo quien creó la vasija puede cambiar lo que ven las visitas.',
  'skins.err.buyFirst': 'Primero adquiérelo; después podrá ir en la vasija.',
  'skins.err.apply': 'Ese aspecto no se aplicó. Tu vasija quedó igual.',
  'skins.unlocked': '{name} se desbloqueó.',
  'skins.nowWorn': '{name} ya está en tu vasija.',

  // ---- Rewarded ads. `capped` and `dismissed` are plain facts, not faults. ----
  'ad.watch': 'VER · +{tokens}',
  'ad.declineA11y': 'No, gracias: continuar sin ver un anuncio',
  'ad.notice.credited': 'Fichas agregadas. Disfruta la vasija.',
  'ad.notice.pending': 'Gracias por ver el anuncio: tus fichas aparecerán en un momento.',
  'ad.notice.capped':
    'Esas son todas las recompensas por anuncios de hoy. El límite se reinicia a la medianoche UTC.',
  'ad.notice.unauthenticated': 'Inicia sesión para ganar fichas con los anuncios.',
  'ad.notice.noFill': 'No hay anuncios disponibles por ahora. Intenta de nuevo en un rato.',
  'ad.notice.dismissed': 'El anuncio se cerró antes de terminar: esta vez no hay fichas.',
  'ad.notice.timeout':
    'El anuncio tardó demasiado en cargar. Revisa tu conexión e intenta de nuevo.',
  'ad.notice.error': 'No se pudo cargar un anuncio en este momento. No se cobró nada.',

  // ---- Plurals: one|other ----
  'plural.marbles': '{count} canica|{count} canicas',
  'plural.contributors': '{count} colaborador|{count} colaboradores',
  'plural.tokens': '{count} ficha|{count} fichas',
  'plural.adsLeft': 'Queda {count} anuncio hoy|Quedan {count} anuncios hoy',
};
