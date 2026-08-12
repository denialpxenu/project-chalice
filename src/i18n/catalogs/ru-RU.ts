/**
 * Russian (ru-RU) catalog.
 *
 * Terminology decisions, kept consistent throughout:
 * - vessel   → «сосуд» (the shared glass container; «ваза» would imply decor,
 *              «ёмкость» is technical — «сосуд» matches the ceremonial tone)
 * - marble   → «шарик» (the normal Russian word for a glass playing marble)
 * - glass    → «стекло» (the material)
 * - pedestal → «постамент»
 * - desert   → «пустыня»
 * - token    → «жетон» (in-game currency; «токен» reads like crypto/auth)
 * - ad       → «реклама», counted as «ролик» so the plural forms stay natural
 *
 * Plurals: Russian CLDR one|few|many, exactly THREE pipe-separated segments in
 * that order — nominative singular / genitive singular (2–4) / genitive plural
 * (5+). Every segment keeps {count}.
 *
 * Length: Russian runs 20–35% longer than English, so the LEN-marked HUD chips
 * use deliberately terse forms rather than fully accurate phrases:
 *   action.drop  → «БРОСОК» (6)   instead of «БРОСИТЬ ШАРИК»
 *   hud.full     → «ПОЛНО!» (6)   instead of «СОСУД ПОЛОН!»
 *   hud.level    → «УР. {level}»  instead of «УРОВЕНЬ {level}»
 *   skins.worn   → «НАДЕТ» (5)    skins.wear → «НАДЕТЬ» (6)
 * ALL-CAPS labels stay ALL-CAPS — Cyrillic carries the same emphatic UI effect.
 *
 * Tone: errors state plainly what did not happen and whether a retry helps, and
 * never blame the player (no «вы ввели неверно»-style phrasing). `capped` and
 * `dismissed` are written as neutral facts, not failures.
 */

export const RU_RU: Record<string, string> = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': 'Наполняем стекло вместе.',

  // ---- Primary actions ----
  'action.begin': 'НАЧАТЬ',
  'action.drop': 'БРОСОК', // LEN
  'action.dropA11y': 'Бросить шарик',
  'action.continue': 'ДАЛЬШЕ',
  'action.cancel': 'Отмена',
  'action.retry': 'Попробовать снова',
  'action.close': 'Закрыть',
  'action.create': 'СОЗДАТЬ СОСУД',
  'action.join': 'ВОЙТИ ПО КОДУ',

  // ---- HUD ----
  'hud.full': 'ПОЛНО!', // LEN
  'hud.level': 'УР. {level}', // LEN
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': 'Открыть настройки',
  'hud.rosterA11y': 'Посмотреть, кто сейчас в этом сосуде',
  'hud.returnA11y': 'Вернуться к общему сосуду',
  'hud.shopA11y': 'Жетоны: {n}. Открыть магазин скинов',
  'hud.skinsA11y': 'Открыть скины',

  // ---- Vessel creation / joining ----
  'vessel.shared': 'Общий сосуд',
  'vessel.nameLabel': 'Название (необязательно)',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': 'Открытый',
  'vessel.private': 'Закрытый',
  'vessel.listedPublicly': 'Виден в общем списке',
  'vessel.privateCodeOnly': 'Закрытый — только по коду',
  'vessel.publicHint': 'Любой может найти этот сосуд и присоединиться к нему.',
  'vessel.privateHint': 'Присоединиться могут только те, у кого есть код.',
  'vessel.findableHint': 'Любой может найти этот сосуд в общем списке.',
  'vessel.noContributors': 'Пока никто не участвовал',

  // ---- Vessel errors ----
  'vessel.err.create': 'При создании сосуда что-то пошло не так.',
  'vessel.err.insecureDevice':
    'На этом устройстве нельзя создать сосуд безопасно.',
  'vessel.err.codeGen': 'Не удалось сгенерировать код. Попробуйте снова.',
  'vessel.err.offline': 'Нет соединения. Попробуйте снова, когда будете в сети.',
  'vessel.err.codeReserve': 'Не удалось закрепить код. Попробуйте снова.',
  'vessel.err.join': 'Не удалось присоединиться к этому сосуду.',
  'vessel.err.codeInvalid': 'Это не похоже на код сосуда.',
  'vessel.err.codeNotFound': 'Сосуд с таким кодом не найден.',
  'vessel.err.visibility':
    'Не удалось изменить видимость. Сосуд остался без изменений.',

  // ---- Guessing ----
  'guess.exact': 'В ТОЧКУ',
  'guess.soClose': 'ПОЧТИ',
  'guess.notBad': 'НЕПЛОХО',
  'guess.aBitOff': 'ЧУТЬ МИМО',
  'guess.wayOff': 'ДАЛЕКО',
  'guess.revealed': 'ОТВЕТ',
  'guess.noTokens': 'В этот раз без жетонов',
  'guess.skipA11y': 'Пропустить догадку и начать уровень',
  'guess.continueA11y': 'Перейти к следующему поколению',

  // ---- Settings ----
  'settings.title': 'Настройки',
  'settings.closeA11y': 'Закрыть настройки',
  'settings.reduceGraphics': 'Упростить графику',
  'settings.sound': 'Звук',
  'settings.privacy': 'Политика конфиденциальности',
  'settings.skins': 'Скины',
  'settings.languageBack': 'Назад',
  'settings.language': 'Язык',
  'settings.languageSystem': 'Как в системе',

  // ---- Skins ----
  'skins.title': 'СКИНЫ',
  'skins.closeA11y': 'Закрыть скины',
  'skins.cat.marbles': 'ШАРИКИ',
  'skins.cat.glass': 'СТЕКЛО',
  'skins.cat.pedestal': 'ПОСТАМЕНТ',
  'skins.cat.desert': 'ПУСТЫНЯ',
  'skins.owned': 'Есть у вас',
  'skins.free': 'Бесплатно',
  'skins.onYourVessel': 'На вашем сосуде',
  'skins.worn': 'НАДЕТ', // LEN
  'skins.wear': 'НАДЕТЬ', // LEN
  'skins.err.alreadyOwned': 'Уже есть у вас.',
  'skins.err.offline': 'Похоже, соединения нет. Оплата не списана.',
  'skins.err.purchase': 'Покупка не прошла. Оплата не списана.',
  'skins.err.ownerOnly':
    'Менять то, что видят гости, может только владелец сосуда.',
  'skins.err.buyFirst': 'Сначала покупка — потом скин можно надеть на сосуд.',
  'skins.err.apply':
    'Не удалось применить этот скин. Сосуд остался без изменений.',
  'skins.unlocked': '{name} открыт.',
  'skins.nowWorn': '{name} теперь на вашем сосуде.',

  // ---- Rewarded ads ----
  'ad.watch': 'СМОТРЕТЬ · +{tokens}',
  'ad.declineA11y': 'Спасибо, не нужно — продолжить без рекламы',
  'ad.notice.credited': 'Жетоны добавлены. Приятной игры у сосуда.',
  'ad.notice.pending': 'Спасибо за просмотр — жетоны появятся через мгновение.',
  'ad.notice.capped':
    'Это все награды за рекламу на сегодня. Лимит обновится в полночь UTC.',
  'ad.notice.unauthenticated': 'Войдите, чтобы получать жетоны за рекламу.',
  'ad.notice.noFill': 'Сейчас рекламы нет. Попробуйте немного позже.',
  'ad.notice.dismissed': 'Реклама закрыта раньше времени — в этот раз без жетонов.',
  'ad.notice.timeout':
    'Реклама загружалась слишком долго. Проверьте соединение и попробуйте снова.',
  'ad.notice.error': 'Сейчас не удалось загрузить рекламу. Оплата не списана.',

  // ---- Plurals: Russian CLDR — exactly THREE segments, one|few|many. ----
  'plural.marbles': '{count} шарик|{count} шарика|{count} шариков',
  'plural.contributors': '{count} участник|{count} участника|{count} участников',
  'plural.tokens': '{count} жетон|{count} жетона|{count} жетонов',
  'plural.adsLeft':
    'Сегодня остался {count} ролик|Сегодня осталось {count} ролика|Сегодня осталось {count} роликов',
};
