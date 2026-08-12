/**
 * Korean catalog (ko-KR).
 *
 * Translation decisions:
 * - Register: polite **해요체** throughout (친근하고 부드러운 캐주얼 게임 톤).
 *   No 하십시오체, no 반말.
 * - vessel  → **유리병** (the shared glass container). Used consistently;
 *   never alternated with 그릇/용기.
 * - marble  → **구슬**
 * - glass   → **유리** (the material / skin category)
 * - pedestal→ **받침대**
 * - token   → **토큰**
 * - skin    → **스킨**
 * - ALL-CAPS English has no Korean equivalent (한글에는 대소문자가 없음), so
 *   emphatic labels become short, plain Hangul: DROP → 떨어뜨리기 → shortened to
 *   "놓기" for the LEN-constrained main button, FULL! → "가득!", WORN → "적용 중",
 *   WEAR → "적용", LEVEL → "레벨 {level}".
 * - Plurals: exactly ONE segment (Korean has no grammatical plural).
 *   Counter words: 구슬/토큰/광고 → **개**, people → **명**.
 *   Korean puts the counter after the noun: "구슬 {count}개".
 * - Errors state plainly what did not happen and whether retrying helps; they
 *   never blame the player. `ad.notice.capped` / `ad.notice.dismissed` are
 *   neutral statements of fact, not faults.
 */

export const KO_KR: Record<string, string> = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': '함께 유리병을 채워요.',

  // ---- Primary actions ----
  'action.begin': '시작',
  'action.drop': '놓기',
  'action.dropA11y': '구슬을 떨어뜨려요',
  'action.continue': '계속하기',
  'action.cancel': '취소',
  'action.retry': '다시 시도',
  'action.close': '닫기',
  'action.create': '유리병 만들기',
  'action.join': '코드로 참여하기',

  // ---- HUD ----
  'hud.full': '가득!',
  'hud.level': '레벨 {level}',
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': '설정을 열어요',
  'hud.rosterA11y': '이 유리병에 누가 있는지 보여줘요',
  'hud.returnA11y': '함께 쓰는 유리병으로 돌아가요',
  'hud.shopA11y': '토큰: {n}개. 스킨 상점을 열어요',
  'hud.skinsA11y': '스킨 화면을 열어요',

  // ---- Vessel creation / joining ----
  'vessel.shared': '함께 쓰는 유리병',
  'vessel.nameLabel': '이름 (선택)',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': '공개',
  'vessel.private': '비공개',
  'vessel.listedPublicly': '공개 목록에 표시됨',
  'vessel.privateCodeOnly': '비공개 — 코드로만 참여',
  'vessel.publicHint': '누구나 이 유리병을 찾아서 참여할 수 있어요.',
  'vessel.privateHint': '코드를 가진 사람만 참여할 수 있어요.',
  'vessel.findableHint': '누구나 공개 목록에서 이 유리병을 찾을 수 있어요.',
  'vessel.noContributors': '아직 참여한 사람이 없어요',

  // ---- Vessel errors ----
  'vessel.err.create': '유리병을 만드는 중에 문제가 생겼어요.',
  'vessel.err.insecureDevice': '이 기기에서는 유리병을 안전하게 만들 수 없어요.',
  'vessel.err.codeGen': '코드를 만들지 못했어요. 다시 시도해 주세요.',
  'vessel.err.offline': '연결이 없어요. 온라인이 되면 다시 시도해 주세요.',
  'vessel.err.codeReserve': '코드를 확보하지 못했어요. 다시 시도해 주세요.',
  'vessel.err.join': '그 유리병에 참여하지 못했어요.',
  'vessel.err.codeInvalid': '올바른 유리병 코드가 아니에요.',
  'vessel.err.codeNotFound': '그 코드에 해당하는 유리병이 없어요.',
  'vessel.err.visibility': '공개 설정을 바꾸지 못했어요. 유리병은 그대로예요.',

  // ---- Guessing ----
  'guess.exact': '정확해요',
  'guess.soClose': '아주 가까워요',
  'guess.notBad': '괜찮아요',
  'guess.aBitOff': '조금 빗나갔어요',
  'guess.wayOff': '많이 빗나갔어요',
  'guess.revealed': '공개됨',
  'guess.noTokens': '이번에는 토큰이 없어요',
  'guess.skipA11y': '예측을 건너뛰고 레벨을 시작해요',
  'guess.continueA11y': '다음 세대로 넘어가요',

  // ---- Settings ----
  'settings.title': '설정',
  'settings.closeA11y': '설정을 닫아요',
  'settings.reduceGraphics': '그래픽 낮추기',
  'settings.sound': '소리',
  'settings.privacy': '개인정보 처리방침',
  'settings.skins': '스킨',
  'settings.languageBack': '뒤로',
  'settings.language': '언어',
  'settings.languageSystem': '시스템 기본값',

  // ---- Skins ----
  'skins.title': '스킨',
  'skins.closeA11y': '스킨 화면을 닫아요',
  'skins.cat.marbles': '구슬',
  'skins.cat.glass': '유리',
  'skins.cat.pedestal': '받침대',
  'skins.cat.desert': '사막',
  'skins.owned': '보유 중',
  'skins.free': '무료',
  'skins.onYourVessel': '내 유리병에 적용 중',
  'skins.worn': '적용 중',
  'skins.wear': '적용',
  'skins.err.alreadyOwned': '이미 가지고 있어요.',
  'skins.err.offline': '오프라인 상태인 것 같아요. 결제된 금액은 없어요.',
  'skins.err.purchase': '구매가 완료되지 않았어요. 결제된 금액은 없어요.',
  'skins.err.ownerOnly':
    '방문자에게 보이는 모습은 유리병 주인만 바꿀 수 있어요.',
  'skins.err.buyFirst': '먼저 구매하면 유리병에 적용할 수 있어요.',
  'skins.err.apply': '그 스킨을 적용하지 못했어요. 유리병은 그대로예요.',
  'skins.unlocked': '{name}이(가) 해제되었어요.',
  'skins.nowWorn': '{name}이(가) 이제 내 유리병에 적용되었어요.',

  // ---- Rewarded ads. capped/dismissed는 오류가 아니라 사실 안내예요. ----
  'ad.watch': '시청 · +{tokens}',
  'ad.declineA11y': '광고를 보지 않고 계속 진행해요',
  'ad.notice.credited': '토큰이 추가되었어요. 유리병을 즐겨 보세요.',
  'ad.notice.pending': '시청해 주셔서 고마워요 — 토큰이 곧 표시돼요.',
  'ad.notice.capped':
    '오늘 받을 수 있는 광고 보상은 여기까지예요. 한도는 UTC 자정에 초기화돼요.',
  'ad.notice.unauthenticated': '광고로 토큰을 받으려면 로그인해 주세요.',
  'ad.notice.noFill': '지금은 표시할 광고가 없어요. 잠시 후에 다시 시도해 주세요.',
  'ad.notice.dismissed': '광고가 도중에 닫혔어요 — 이번에는 토큰이 없어요.',
  'ad.notice.timeout':
    '광고를 불러오는 데 시간이 너무 오래 걸렸어요. 연결을 확인하고 다시 시도해 주세요.',
  'ad.notice.error': '지금은 광고를 불러오지 못했어요. 결제된 금액은 없어요.',

  // ---- Plurals: single segment (한국어는 복수형이 없어요) ----
  'plural.marbles': '구슬 {count}개',
  'plural.contributors': '참여자 {count}명',
  'plural.tokens': '토큰 {count}개',
  'plural.adsLeft': '오늘 광고 {count}개 남음',
};
