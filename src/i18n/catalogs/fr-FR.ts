/**
 * French catalog (fr-FR).
 *
 * Translation decisions:
 * - Address form: informal **tu** throughout (casual co-op game). Imperatives
 *   are 2nd person singular: "Réessaie", "Connecte-toi", "Vérifie".
 * - vessel  → **vase** (le vase) — a glass vessel standing on a socle; used
 *   consistently, never alternated with "récipient" or "bocal".
 * - marble  → **bille** (la bille)
 * - glass   → **verre**
 * - pedestal→ **socle**
 * - token   → **jeton** (le jeton)
 * - skin    → **apparence** (l'apparence) for the feature/category UI.
 * - LEN keys stay terse: DROP → "LÂCHER" (6), FULL! → "PLEIN !",
 *   WORN → "PORTÉ", WEAR → "PORTER", and LEVEL → "NIV. {level}" abbreviated
 *   so the chip does not overflow.
 * - Errors name what did not happen and whether retrying helps; they never
 *   blame the player. `ad.notice.capped` / `ad.notice.dismissed` are factual.
 * - Plurals: two segments, one|other, each carrying {count}. French treats 0 as
 *   singular, so the first segment reads correctly for both 0 and 1
 *   ("0 bille", "0 pub restante aujourd'hui").
 */

export const FR_FR: Record<string, string> = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': 'Ensemble, nous remplissons le verre.',

  // ---- Primary actions ----
  'action.begin': 'COMMENCER',
  'action.drop': 'LÂCHER',
  'action.dropA11y': 'Lâcher une bille',
  'action.continue': 'CONTINUER',
  'action.cancel': 'Annuler',
  'action.retry': 'Réessayer',
  'action.close': 'Fermer',
  'action.create': 'CRÉER UN VASE',
  'action.join': 'REJOINDRE AVEC UN CODE',

  // ---- HUD ----
  'hud.full': 'PLEIN !',
  'hud.level': 'NIV. {level}',
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': 'Ouvrir les réglages',
  'hud.rosterA11y': 'Voir qui se trouve dans ce vase',
  'hud.returnA11y': 'Revenir au vase partagé',
  'hud.shopA11y': 'Jetons : {n}. Ouvrir la boutique d’apparences',
  'hud.skinsA11y': 'Ouvrir les apparences',

  // ---- Vessel creation / joining ----
  'vessel.shared': 'Vase partagé',
  'vessel.nameLabel': 'Nom (facultatif)',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': 'Public',
  'vessel.private': 'Privé',
  'vessel.listedPublicly': 'Visible publiquement',
  'vessel.privateCodeOnly': 'Privé — code uniquement',
  'vessel.publicHint': 'Tout le monde peut trouver ce vase et le rejoindre.',
  'vessel.privateHint': 'Seules les personnes qui ont le code peuvent rejoindre.',
  'vessel.findableHint':
    'Tout le monde peut trouver ce vase dans la liste publique.',
  'vessel.noContributors': 'Aucun participant pour l’instant',

  // ---- Vessel errors ----
  'vessel.err.create': 'La création du vase n’a pas abouti.',
  'vessel.err.insecureDevice':
    'Impossible de créer un vase en toute sécurité sur cet appareil.',
  'vessel.err.codeGen': 'Le code n’a pas pu être généré. Réessaie.',
  'vessel.err.offline': 'Pas de connexion. Réessaie une fois en ligne.',
  'vessel.err.codeReserve': 'Le code n’a pas pu être réservé. Réessaie.',
  'vessel.err.join': 'Impossible de rejoindre ce vase.',
  'vessel.err.codeInvalid': 'Ce code de vase n’est pas valide.',
  'vessel.err.codeNotFound': 'Aucun vase ne correspond à ce code.',
  'vessel.err.visibility':
    'La visibilité n’a pas pu être modifiée. Ton vase reste inchangé.',

  // ---- Guessing ----
  'guess.exact': 'EXACT',
  'guess.soClose': 'TOUT PRÈS',
  'guess.notBad': 'PAS MAL',
  'guess.aBitOff': 'UN PEU LOIN',
  'guess.wayOff': 'TRÈS LOIN',
  'guess.revealed': 'RÉVÉLÉ',
  'guess.noTokens': 'Pas de jetons cette fois',
  'guess.skipA11y': 'Passer l’estimation et démarrer le niveau',
  'guess.continueA11y': 'Continuer vers la génération suivante',

  // ---- Settings ----
  'settings.title': 'Réglages',
  'settings.closeA11y': 'Fermer les réglages',
  'settings.reduceGraphics': 'Réduire les graphismes',
  'settings.sound': 'Son',
  'settings.privacy': 'Politique de confidentialité',
  'settings.skins': 'Apparences',
  'settings.languageBack': 'Retour',
  'settings.language': 'Langue',
  'settings.languageSystem': 'Langue du système',

  // ---- Skins ----
  'skins.title': 'APPARENCES',
  'skins.closeA11y': 'Fermer les apparences',
  'skins.cat.marbles': 'BILLES',
  'skins.cat.glass': 'VERRE',
  'skins.cat.pedestal': 'SOCLE',
  'skins.cat.desert': 'DÉSERT',
  'skins.owned': 'Obtenu',
  'skins.free': 'Gratuit',
  'skins.onYourVessel': 'Sur ton vase',
  'skins.worn': 'PORTÉ',
  'skins.wear': 'PORTER',
  'skins.err.alreadyOwned': 'Déjà obtenu.',
  'skins.err.offline': 'Tu sembles hors ligne. Rien n’a été débité.',
  'skins.err.purchase': 'L’achat n’a pas abouti. Rien n’a été débité.',
  'skins.err.ownerOnly':
    'Seul le propriétaire du vase peut changer ce que voient les visiteurs.',
  'skins.err.buyFirst': 'Achète-le d’abord — ensuite il pourra aller sur le vase.',
  'skins.err.apply':
    'Cette apparence n’a pas pu être appliquée. Ton vase reste inchangé.',
  'skins.unlocked': '{name} débloqué.',
  'skins.nowWorn': '{name} est maintenant sur ton vase.',

  // ---- Rewarded ads. `capped` et `dismissed` ne sont pas des erreurs. ----
  'ad.watch': 'REGARDER · +{tokens}',
  'ad.declineA11y': 'Non merci, continuer sans publicité',
  'ad.notice.credited': 'Jetons ajoutés. Profite bien du vase.',
  'ad.notice.pending':
    'Merci d’avoir regardé — tes jetons arrivent dans un instant.',
  'ad.notice.capped':
    'C’est tout pour les récompenses publicitaires du jour. La limite est réinitialisée à minuit UTC.',
  'ad.notice.unauthenticated':
    'Connecte-toi pour gagner des jetons avec les publicités.',
  'ad.notice.noFill':
    'Aucune publicité disponible pour le moment. Réessaie un peu plus tard.',
  'ad.notice.dismissed':
    'Publicité fermée avant la fin — pas de jetons cette fois.',
  'ad.notice.timeout':
    'La publicité a mis trop de temps à charger. Vérifie ta connexion et réessaie.',
  'ad.notice.error':
    'Impossible de charger une publicité pour l’instant. Rien n’a été débité.',

  // ---- Plurals: one|other (le segment « one » vaut aussi pour 0) ----
  'plural.marbles': '{count} bille|{count} billes',
  'plural.contributors': '{count} participant|{count} participants',
  'plural.tokens': '{count} jeton|{count} jetons',
  'plural.adsLeft':
    '{count} pub restante aujourd’hui|{count} pubs restantes aujourd’hui',
};
