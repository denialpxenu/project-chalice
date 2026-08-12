/**
 * Portuguese — Brazil (pt-BR).
 *
 * Brazilian register: "você", "configurações", "aparências", no Iberian
 * "definições"/"telemóvel" vocabulary.
 *
 * Translation decisions, kept consistent throughout this file:
 *  - vessel   -> vasilha (feminine; the shared glass container. Chosen over
 *               "recipiente", which is clinical, and over "cálice", which is
 *               liturgical and no longer matches the shipping name)
 *  - marble   -> bolinha de gude, shortened to "bolinha" wherever context is
 *               already clear; the skin category uses the full "GUDE"
 *  - glass    -> vidro (the material, for the skin category and the tagline)
 *  - pedestal -> pedestal
 *  - token    -> fichas (soft currency; "token" is an unneeded anglicism)
 *  - skin     -> aparência / aparências
 *
 * ALL-CAPS English UI strings stay uppercase, which is idiomatic for Brazilian
 * buttons and badges.
 *
 * LEN-marked keys stay within the English budget: SOLTAR (6), CHEIA! (6),
 * NÍVEL {level}, EM USO (5), USAR (4).
 *
 * Plurals supply one|other.
 */

export const PT_BR: Record<string, string> = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': 'Juntos enchemos o vidro.',

  // ---- Primary actions ----
  'action.begin': 'COMEÇAR',
  'action.drop': 'SOLTAR',
  'action.dropA11y': 'Soltar uma bolinha de gude na vasilha',
  'action.continue': 'CONTINUAR',
  'action.cancel': 'Cancelar',
  'action.retry': 'Tentar de novo',
  'action.close': 'Fechar',
  'action.create': 'CRIAR VASILHA',
  'action.join': 'ENTRAR COM CÓDIGO',

  // ---- HUD ----
  'hud.full': 'CHEIA!',
  'hud.level': 'NÍVEL {level}',
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': 'Abrir as configurações',
  'hud.rosterA11y': 'Ver quem está nesta vasilha',
  'hud.returnA11y': 'Voltar para a vasilha compartilhada',
  'hud.shopA11y': 'Fichas: {n}. Abrir a loja de aparências',
  'hud.skinsA11y': 'Abrir a galeria de aparências',

  // ---- Vessel creation / joining ----
  'vessel.shared': 'Vasilha compartilhada',
  'vessel.nameLabel': 'Nome (opcional)',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': 'Pública',
  'vessel.private': 'Privada',
  'vessel.listedPublicly': 'Na lista pública',
  'vessel.privateCodeOnly': 'Privada — só com código',
  'vessel.publicHint': 'Qualquer pessoa pode encontrar esta vasilha e entrar.',
  'vessel.privateHint': 'Só quem tem o código pode entrar.',
  'vessel.findableHint': 'Qualquer pessoa pode encontrar esta vasilha na lista pública.',
  'vessel.noContributors': 'Ainda sem colaboradores',

  // ---- Vessel errors: each says plainly what did not happen. ----
  'vessel.err.create': 'A vasilha não foi criada.',
  'vessel.err.insecureDevice': 'Não é possível criar uma vasilha com segurança neste aparelho.',
  'vessel.err.codeGen': 'O código não foi gerado. Tente de novo.',
  'vessel.err.offline': 'Sem conexão. Tente de novo quando estiver online.',
  'vessel.err.codeReserve': 'Não foi possível reservar um código. Tente de novo.',
  'vessel.err.join': 'Não foi possível entrar nessa vasilha.',
  'vessel.err.codeInvalid': 'Esse código de vasilha não é válido.',
  'vessel.err.codeNotFound': 'Nenhuma vasilha foi encontrada com esse código.',
  'vessel.err.visibility': 'A visibilidade não mudou. Sua vasilha continua como estava.',

  // ---- Guessing ----
  'guess.exact': 'EXATO',
  'guess.soClose': 'QUASE',
  'guess.notBad': 'NADA MAL',
  'guess.aBitOff': 'UM POUCO LONGE',
  'guess.wayOff': 'BEM LONGE',
  'guess.revealed': 'REVELADO',
  'guess.noTokens': 'Sem fichas desta vez',
  'guess.skipA11y': 'Pular o palpite e começar o nível',
  'guess.continueA11y': 'Continuar para a próxima geração',

  // ---- Settings ----
  'settings.title': 'Configurações',
  'settings.closeA11y': 'Fechar as configurações',
  'settings.reduceGraphics': 'Reduzir gráficos',
  'settings.sound': 'Som',
  'settings.privacy': 'Política de privacidade',
  'settings.skins': 'Skins',
  'settings.languageBack': 'Voltar',
  'settings.language': 'Idioma',
  'settings.languageSystem': 'Padrão do sistema',

  // ---- Skins ----
  'skins.title': 'APARÊNCIAS',
  'skins.closeA11y': 'Fechar a galeria de aparências',
  'skins.cat.marbles': 'GUDE',
  'skins.cat.glass': 'VIDRO',
  'skins.cat.pedestal': 'PEDESTAL',
  'skins.cat.desert': 'DESERTO',
  'skins.owned': 'Adquirida',
  'skins.free': 'Grátis',
  'skins.onYourVessel': 'Na sua vasilha',
  'skins.worn': 'EM USO',
  'skins.wear': 'USAR',
  'skins.err.alreadyOwned': 'Você já tem esta.',
  'skins.err.offline': 'Parece que você está sem conexão. Nada foi cobrado.',
  'skins.err.purchase': 'A compra não foi concluída. Nada foi cobrado.',
  'skins.err.ownerOnly': 'Só quem criou a vasilha pode mudar o que as visitas veem.',
  'skins.err.buyFirst': 'Adquira primeiro; depois ela pode ir para a vasilha.',
  'skins.err.apply': 'Não foi possível aplicar essa aparência. Sua vasilha continua como estava.',
  'skins.unlocked': '{name} foi desbloqueada.',
  'skins.nowWorn': '{name} já está na sua vasilha.',

  // ---- Rewarded ads. `capped` and `dismissed` are plain facts, not faults. ----
  'ad.watch': 'ASSISTIR · +{tokens}',
  'ad.declineA11y': 'Não, obrigado: continuar sem assistir a um anúncio',
  'ad.notice.credited': 'Fichas adicionadas. Aproveite a vasilha.',
  'ad.notice.pending': 'Obrigado por assistir: suas fichas aparecem em instantes.',
  'ad.notice.capped':
    'Essas foram todas as recompensas por anúncios de hoje. O limite recomeça à meia-noite (UTC).',
  'ad.notice.unauthenticated': 'Entre na sua conta para ganhar fichas com anúncios.',
  'ad.notice.noFill': 'Nenhum anúncio disponível agora. Tente de novo mais tarde.',
  'ad.notice.dismissed': 'O anúncio foi fechado antes do fim: sem fichas desta vez.',
  'ad.notice.timeout':
    'O anúncio demorou demais para carregar. Verifique sua conexão e tente de novo.',
  'ad.notice.error': 'Não foi possível carregar um anúncio agora. Nada foi cobrado.',

  // ---- Plurals: one|other ----
  'plural.marbles': '{count} bolinha de gude|{count} bolinhas de gude',
  'plural.contributors': '{count} colaborador|{count} colaboradores',
  'plural.tokens': '{count} ficha|{count} fichas',
  'plural.adsLeft': 'Resta {count} anúncio hoje|Restam {count} anúncios hoje',
};
