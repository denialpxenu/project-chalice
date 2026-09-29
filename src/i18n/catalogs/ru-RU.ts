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
  // Localized UI prose and first-party skin names.
  "action.back": "Назад",
  "action.enterVessel": "ВОЙТИ В СОСУД",
  "hud.levelLabel": "УРОВЕНЬ",
  "hud.fillCount": "· внутри: {count}",
  "hud.sharedVessel": "общий сосуд",
  "hud.sent": "отправлено: {count}",
  "hud.fullNext": "СОСУД ПОЛОН · ДАЛЕЕ",
  "hud.previewRejoin": "ПРОСМОТР · ВЕРНУТЬСЯ",
  "vessel.newTitle": "Новый сосуд",
  "vessel.createdTitle": "Сосуд создан",
  "vessel.joinTitle": "Войти в сосуд",
  "vessel.shareCodeHint": "Поделись кодом, чтобы другие могли бросать шарики. Тебе понадобится их помощь.",
  "vessel.ownershipWarning": "Внимание: защищённое хранилище недоступно. После перезапуска приложения ты потеряешь право управлять этим сосудом и не сможешь переименовать его или убрать из списка.",
  "vessel.publicListTitle": "Открытые сосуды",
  "vessel.publicListEmpty": "Открытых сосудов пока нет. Создай свой и добавь его в список.",
  "vessel.rosterEmpty": "В этом поколении пока никто не бросил ни одного шарика. Поделись кодом: после уровня 6 понадобится помощь.",
  "vessel.notOwnerPublic": "В открытом списке · изменить может только создатель",
  "vessel.notOwnerPrivate": "Закрытый сосуд · изменить может только создатель",
  "vessel.you": "(ты)",
  "vessel.listEntry": "Уровень {level} · {marbles}",
  "vessel.rosterLevel": "Уровень {level} · {code}",
  "guess.question": "Сколько шариков понадобится?",
  "guess.description": "Выбери диапазон. За самый близкий ответ можно получить до {tokens} жетонов. Результат откроется, когда сосуд наполнится.",
  "guess.windowClosed": "Приём ответов закрыт: в этот сосуд уже бросили шарики.",
  "guess.bucketA11y": "Предположить {range} шариков",
  "guess.skip": "ПРОПУСТИТЬ · ИГРАТЬ",
  "guess.levelComplete": "УРОВЕНЬ {level} ПРОЙДЕН",
  "guess.nextGeneration": "СЛЕДУЮЩЕЕ ПОКОЛЕНИЕ",
  "settings.graphicsHint": "Отключает тени и снижает детализацию. Включи, если игра тормозит при большом числе шариков.",
  "settings.soundHint": "Звуки падения шариков и завершения уровней.",
  "settings.languageA11y": "Язык: {language}",
  "skins.err.insufficientBalance": "Недостаточно жетонов: цена — {price}, у тебя {balance}.",
  "skins.err.insufficient": "Недостаточно жетонов: цена — {price}.",
  "skins.buy": "КУПИТЬ",
  "skins.buyA11y": "Купить {name}",
  "skins.wearA11y": "Надеть {name}",
  "skins.nonOwnerHint": "Ты можешь покупать облики в любом сосуде. Применить их может только владелец сосуда.",
  "ad.beforeLevel": "ПЕРЕД УРОВНЕМ {level}",
  "ad.question": "Посмотреть рекламу за жетоны?",
  "ad.description": "За короткое видео можно получить до {tokens} жетонов. Жетоны открывают облики и сосуды. Это необязательно — уровень останется прежним.",
  "ad.decline": "НЕТ, СПАСИБО",
  "ad.watchA11y": "Посмотреть рекламу и получить до {tokens} жетонов",
  "plural.revealMarbles": "Понадобился {count} шарик|Понадобилось {count} шарика|Понадобилось {count} шариков",
  "plural.tokensAwarded": "+{count} жетон|+{count} жетона|+{count} жетонов",
  "plural.guessDistance": "Твой ответ отличался на {count} диапазон.|Твой ответ отличался на {count} диапазона.|Твой ответ отличался на {count} диапазонов.",
  "skins.name.classic_amber": "Классический янтарь",
  "skins.name.frosted_pearl": "Морозный жемчуг",
  "skins.name.cobalt_swirl": "Кобальтовый вихрь",
  "skins.name.molten_core": "Расплавленное ядро",
  "skins.name.galaxy_shard": "Осколок галактики",
  "skins.name.clear_glass": "Прозрачное стекло",
  "skins.name.sea_glass": "Морское стекло",
  "skins.name.smoked_quartz": "Дымчатый кварц",
  "skins.name.stone_plinth": "Каменный пьедестал",
  "skins.name.sandstone_plinth": "Песчаниковый пьедестал",
  "skins.name.obsidian_plinth": "Обсидиановый пьедестал",
  "skins.name.dune_dusk": "Сумеречные дюны",
  "skins.name.red_mesa": "Красное плато",
  "skins.name.salt_flats": "Солончак",

};
