/**
 * Japanese (ja-JP) catalog.
 *
 * Terminology decisions, kept consistent throughout:
 * - vessel   → 「器（うつわ）」 the shared glass container. Chosen over 「容器」
 *              (too utilitarian/packaging) and 「聖杯」 (too religious).
 *              The shared one is 「みんなの器」.
 * - marble   → 「ビー玉」 the standard Japanese word for a glass playing marble.
 * - glass    → 「ガラス」 (material)
 * - pedestal → 「台座」
 * - desert   → 「砂漠」
 * - token    → 「トークン」 (katakana loanword; standard for in-app currency)
 *
 * Counter words used in the plural entries:
 * - ビー玉  → 個（こ）  small round objects
 * - people  → 人（にん） contributors
 * - トークン → 個（こ）  countable items
 * - 広告    → 本（ほん） video clips / reels
 *
 * Plurals: Japanese has no grammatical plural, so every `plural.*` entry is a
 * SINGLE segment with no pipe, in the natural 「数 + 助数詞」 order.
 *
 * Case/emphasis: Japanese has no letter case, so the English ALL-CAPS labels are
 * rendered as short, plain kanji/katakana labels rather than shouted text. That
 * also keeps the LEN-marked HUD chips comfortably short (落とす／満タン！／
 * Lv {level}／着用中／着る).
 *
 * Tone: polite ですます throughout. Errors state what did not happen and whether
 * retrying helps, never blaming the player. `ad.notice.capped` and
 * `ad.notice.dismissed` are plain statements of fact, not failures.
 */

export const JA_JP: Record<string, string> = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': 'みんなでガラスを満たしていきましょう。',

  // ---- Primary actions ----
  'action.begin': 'はじめる',
  'action.drop': '落とす', // LEN
  'action.dropA11y': 'ビー玉を落とします',
  'action.continue': 'つづける',
  'action.cancel': 'キャンセル',
  'action.retry': 'もう一度試す',
  'action.close': '閉じる',
  'action.create': '器をつくる',
  'action.join': 'コードで参加',

  // ---- HUD ----
  'hud.full': '満タン！', // LEN
  'hud.level': 'Lv {level}', // LEN
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': '設定を開きます',
  'hud.rosterA11y': 'この器にいる参加者を表示します',
  'hud.returnA11y': 'みんなの器に戻ります',
  'hud.shopA11y': 'トークン: {n}。スキンショップを開きます',
  'hud.skinsA11y': 'スキン一覧を開きます',

  // ---- Vessel creation / joining ----
  'vessel.shared': 'みんなの器',
  'vessel.nameLabel': '名前（任意）',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': '公開',
  'vessel.private': '非公開',
  'vessel.listedPublicly': '一覧に公開されています',
  'vessel.privateCodeOnly': '非公開 — コードのみ',
  'vessel.publicHint': 'だれでもこの器を見つけて参加できます。',
  'vessel.privateHint': 'コードを知っている人だけが参加できます。',
  'vessel.findableHint': 'だれでも公開一覧からこの器を見つけられます。',
  'vessel.noContributors': 'まだ参加者はいません',

  // ---- Vessel errors ----
  'vessel.err.create': '器の作成中に問題が起きました。',
  'vessel.err.insecureDevice': 'この端末では器を安全に作成できません。',
  'vessel.err.codeGen': 'コードを生成できませんでした。もう一度お試しください。',
  'vessel.err.offline': '接続がありません。オンラインになってからお試しください。',
  'vessel.err.codeReserve': 'コードを確保できませんでした。もう一度お試しください。',
  'vessel.err.join': 'その器に参加できませんでした。',
  'vessel.err.codeInvalid': 'これは有効な器のコードではありません。',
  'vessel.err.codeNotFound': 'そのコードの器は見つかりませんでした。',
  'vessel.err.visibility': '公開設定を変更できませんでした。器はそのままです。',

  // ---- Guessing ----
  'guess.exact': 'ぴったり',
  'guess.soClose': 'あと少し',
  'guess.notBad': 'いい感じ',
  'guess.aBitOff': 'すこしずれ',
  'guess.wayOff': 'おおきくずれ',
  'guess.revealed': '答え',
  'guess.noTokens': '今回はトークンなしです',
  'guess.skipA11y': '予想をスキップしてレベルを開始します',
  'guess.continueA11y': '次の世代へ進みます',

  // ---- Settings ----
  'settings.title': '設定',
  'settings.closeA11y': '設定を閉じます',
  'settings.reduceGraphics': '画質を下げる',
  'settings.sound': 'サウンド',
  'settings.privacy': 'プライバシーポリシー',
  'settings.skins': 'スキン',
  'settings.languageBack': '戻る',
  'settings.language': '言語',
  'settings.languageSystem': '端末の設定に合わせる',

  // ---- Skins ----
  'skins.title': 'スキン',
  'skins.closeA11y': 'スキン一覧を閉じます',
  'skins.cat.marbles': 'ビー玉',
  'skins.cat.glass': 'ガラス',
  'skins.cat.pedestal': '台座',
  'skins.cat.desert': '砂漠',
  'skins.owned': '所持済み',
  'skins.free': '無料',
  'skins.onYourVessel': 'あなたの器に設定中',
  'skins.worn': '着用中', // LEN
  'skins.wear': '着る', // LEN
  'skins.err.alreadyOwned': 'すでに所持しています。',
  'skins.err.offline': 'オフラインのようです。料金はかかっていません。',
  'skins.err.purchase': '購入は完了しませんでした。料金はかかっていません。',
  'skins.err.ownerOnly': '訪問者に見える内容を変えられるのは器の所有者だけです。',
  'skins.err.buyFirst': 'まず購入すると、器に設定できるようになります。',
  'skins.err.apply': 'そのスキンを適用できませんでした。器はそのままです。',
  'skins.unlocked': '{name} が解放されました。',
  'skins.nowWorn': '{name} をあなたの器に設定しました。',

  // ---- Rewarded ads ----
  'ad.watch': '視聴 · +{tokens}',
  'ad.declineA11y': '広告を見ずにそのまま進みます',
  'ad.notice.credited': 'トークンを追加しました。器をお楽しみください。',
  'ad.notice.pending': 'ご視聴ありがとうございます — トークンはまもなく反映されます。',
  'ad.notice.capped':
    '本日の広告報酬はここまでです。上限は UTC の午前0時にリセットされます。',
  'ad.notice.unauthenticated':
    '広告でトークンを獲得するにはサインインしてください。',
  'ad.notice.noFill': '今は表示できる広告がありません。少し後にお試しください。',
  'ad.notice.dismissed': '広告が早めに閉じられました — 今回はトークンなしです。',
  'ad.notice.timeout':
    '広告の読み込みに時間がかかりすぎました。接続を確認してもう一度お試しください。',
  'ad.notice.error': '今は広告を読み込めませんでした。料金はかかっていません。',

  // ---- Plurals: Japanese has no plural — exactly ONE segment each. ----
  'plural.marbles': 'ビー玉 {count} 個',
  'plural.contributors': '参加者 {count} 人',
  'plural.tokens': 'トークン {count} 個',
  'plural.adsLeft': '本日はあと {count} 本の広告を視聴できます',
  // Localized UI prose and first-party skin names.
  "action.back": "戻る",
  "action.enterVessel": "器に入る",
  "hud.levelLabel": "レベル",
  "hud.fillCount": "· 中に{count}個",
  "hud.sharedVessel": "共有の器",
  "hud.sent": "送信済み {count}個",
  "hud.fullNext": "器が満杯 · 次へ",
  "hud.previewRejoin": "プレビュー · タップして戻る",
  "vessel.newTitle": "新しい器",
  "vessel.createdTitle": "器を作成しました",
  "vessel.joinTitle": "器に参加",
  "vessel.shareCodeHint": "このコードを共有して、ほかの人にもビー玉を入れてもらいましょう。協力が必要です。",
  "vessel.ownershipWarning": "警告：安全な保存領域を利用できません。アプリを再起動するとこの器の所有権が失われ、名前の変更や公開の取り消しができなくなります。",
  "vessel.publicListTitle": "公開中の器",
  "vessel.publicListEmpty": "公開中の器はまだありません。器を作って公開しましょう。",
  "vessel.rosterEmpty": "この世代にはまだ誰もビー玉を入れていません。コードを共有しましょう。レベル6以降は協力が必要です。",
  "vessel.notOwnerPublic": "公開中 · 変更できるのは作成者のみ",
  "vessel.notOwnerPrivate": "非公開の器 · 変更できるのは作成者のみ",
  "vessel.you": "（あなた）",
  "vessel.listEntry": "レベル{level} · {marbles}",
  "vessel.rosterLevel": "レベル{level} · {code}",
  "guess.question": "ビー玉は何個必要？",
  "guess.description": "範囲を予想しましょう。最も近い予想で最大{tokens}トークンを獲得できます。結果は器が満杯になると分かります。",
  "guess.windowClosed": "予想の受付は終了しました。この器にはすでにビー玉が入っています。",
  "guess.bucketA11y": "ビー玉{range}個と予想",
  "guess.skip": "スキップ · すぐ遊ぶ",
  "guess.levelComplete": "レベル{level}クリア",
  "guess.nextGeneration": "次の世代へ",
  "settings.graphicsHint": "影を消して描画を簡略化します。ビー玉が増えて動作が遅いときに使ってください。",
  "settings.soundHint": "ビー玉を落としたときとレベル達成時の効果音。",
  "settings.languageA11y": "言語：{language}",
  "skins.err.insufficientBalance": "トークンが足りません。価格は{price}、所持数は{balance}です。",
  "skins.err.insufficient": "トークンが足りません。価格は{price}です。",
  "skins.buy": "購入",
  "skins.buyA11y": "{name}を購入",
  "skins.wearA11y": "{name}を装着",
  "skins.nonOwnerHint": "スキンはどの器でも購入できます。装着できるのは器の所有者だけです。",
  "ad.beforeLevel": "レベル{level}の前",
  "ad.question": "広告を見てトークンを獲得しますか？",
  "ad.description": "短い動画1本で最大{tokens}トークンを獲得できます。トークンでスキンや器を解放できます。任意で、レベルの内容は変わりません。",
  "ad.decline": "結構です",
  "ad.watchA11y": "広告を見て最大{tokens}トークンを獲得",
  "plural.revealMarbles": "必要だったビー玉は{count}個",
  "plural.tokensAwarded": "+{count}トークン",
  "plural.guessDistance": "予想は{count}範囲ずれました。",
  "skins.name.classic_amber": "クラシックアンバー",
  "skins.name.frosted_pearl": "霜の真珠",
  "skins.name.cobalt_swirl": "コバルトの渦",
  "skins.name.molten_core": "溶岩の核",
  "skins.name.galaxy_shard": "銀河のかけら",
  "skins.name.clear_glass": "透明なガラス",
  "skins.name.sea_glass": "シーグラス",
  "skins.name.smoked_quartz": "スモーキークォーツ",
  "skins.name.stone_plinth": "石の台座",
  "skins.name.sandstone_plinth": "砂岩の台座",
  "skins.name.obsidian_plinth": "黒曜石の台座",
  "skins.name.dune_dusk": "夕暮れの砂丘",
  "skins.name.red_mesa": "赤い台地",
  "skins.name.salt_flats": "塩の平原",

};
