/**
 * Indonesian (id) catalog.
 *
 * Terminology decisions, kept consistent throughout:
 * - vessel   → "bejana" (the shared glass container; "wadah" reads too generic,
 *              "bejana" carries the ceremonial/vessel sense the game wants)
 * - marble   → "kelereng" (the everyday Indonesian word for a playing marble)
 * - glass    → "kaca" (the material of the vessel)
 * - pedestal → "PEDESTAL" (established loanword in Indonesian design copy)
 * - desert   → "gurun"
 * - token    → "token" (loanword; standard in Indonesian game/app UI)
 *
 * Plurals: Indonesian has no grammatical plural, so every `plural.*` entry is a
 * SINGLE segment with no pipe. Reduplication ("kelereng-kelereng") is wrong here
 * because an explicit numeral already marks quantity.
 *
 * ALL-CAPS English UI labels stay ALL-CAPS (Latin script, same emphatic effect).
 * LEN-marked keys are kept short: LEPAS, PENUH!, LV {level}, DIPAKAI, PAKAI.
 * Error strings say what did not happen without blaming the player; the ad
 * "capped"/"dismissed" notices are phrased as neutral facts, not failures.
 */

export const ID: Record<string, string> = {
  // ---- Brand / identity. Never translated. ----
  'brand.name': 'Marble Universe',
  'brand.tagline': 'Bersama Kita Isi Kacanya.',

  // ---- Primary actions ----
  'action.begin': 'MULAI',
  'action.drop': 'LEPAS', // LEN
  'action.dropA11y': 'Jatuhkan kelereng',
  'action.continue': 'LANJUT',
  'action.cancel': 'Batal',
  'action.retry': 'Coba lagi',
  'action.close': 'Tutup',
  'action.create': 'BUAT BEJANA',
  'action.join': 'GABUNG PAKAI KODE',

  // ---- HUD ----
  'hud.full': 'PENUH!', // LEN
  'hud.level': 'LV {level}', // LEN
  'hud.progress': '{count}/{target}',
  'hud.settingsA11y': 'Buka pengaturan',
  'hud.rosterA11y': 'Lihat siapa saja yang ada di bejana ini',
  'hud.returnA11y': 'Kembali ke bejana bersama',
  'hud.shopA11y': 'Token: {n}. Buka toko skin',
  'hud.skinsA11y': 'Buka koleksi skin',

  // ---- Vessel creation / joining ----
  'vessel.shared': 'Bejana Bersama',
  'vessel.nameLabel': 'Nama (opsional)',
  'vessel.codePlaceholder': 'XXXX-XXXX',
  'vessel.public': 'Publik',
  'vessel.private': 'Privat',
  'vessel.listedPublicly': 'Terdaftar secara publik',
  'vessel.privateCodeOnly': 'Privat — hanya dengan kode',
  'vessel.publicHint': 'Siapa pun bisa menemukan dan bergabung ke bejana ini.',
  'vessel.privateHint': 'Hanya orang yang punya kode bisa bergabung.',
  'vessel.findableHint': 'Siapa pun bisa menemukan bejana ini di daftar publik.',
  'vessel.noContributors': 'Belum ada yang ikut menyumbang',

  // ---- Vessel errors ----
  'vessel.err.create': 'Ada yang tidak berjalan lancar saat membuat bejana.',
  'vessel.err.insecureDevice':
    'Bejana tidak bisa dibuat dengan aman di perangkat ini.',
  'vessel.err.codeGen': 'Kode belum bisa dibuat. Coba lagi.',
  'vessel.err.offline': 'Tidak ada koneksi. Coba lagi setelah online.',
  'vessel.err.codeReserve': 'Kode belum bisa dipesan. Coba lagi.',
  'vessel.err.join': 'Bejana itu belum bisa dimasuki.',
  'vessel.err.codeInvalid': 'Itu bukan kode bejana yang valid.',
  'vessel.err.codeNotFound': 'Tidak ada bejana dengan kode itu.',
  'vessel.err.visibility':
    'Visibilitas belum bisa diubah. Bejanamu tetap seperti semula.',

  // ---- Guessing ----
  'guess.exact': 'TEPAT',
  'guess.soClose': 'HAMPIR TEPAT',
  'guess.notBad': 'CUKUP BAIK',
  'guess.aBitOff': 'SEDIKIT MELESET',
  'guess.wayOff': 'JAUH MELESET',
  'guess.revealed': 'TERUNGKAP',
  'guess.noTokens': 'Belum ada token kali ini',
  'guess.skipA11y': 'Lewati tebakan dan mulai levelnya',
  'guess.continueA11y': 'Lanjut ke generasi berikutnya',

  // ---- Settings ----
  'settings.title': 'Pengaturan',
  'settings.closeA11y': 'Tutup pengaturan',
  'settings.reduceGraphics': 'Turunkan kualitas grafis',
  'settings.sound': 'Suara',
  'settings.privacy': 'Kebijakan privasi',
  'settings.skins': 'Skin',
  'settings.languageBack': 'Kembali',
  'settings.language': 'Bahasa',
  'settings.languageSystem': 'Bawaan sistem',

  // ---- Skins ----
  'skins.title': 'SKIN',
  'skins.closeA11y': 'Tutup koleksi skin',
  'skins.cat.marbles': 'KELERENG',
  'skins.cat.glass': 'KACA',
  'skins.cat.pedestal': 'PEDESTAL',
  'skins.cat.desert': 'GURUN',
  'skins.owned': 'Dimiliki',
  'skins.free': 'Gratis',
  'skins.onYourVessel': 'Terpasang di bejanamu',
  'skins.worn': 'DIPAKAI', // LEN
  'skins.wear': 'PAKAI', // LEN
  'skins.err.alreadyOwned': 'Sudah dimiliki.',
  'skins.err.offline': 'Sepertinya kamu sedang offline. Tidak ada biaya ditarik.',
  'skins.err.purchase': 'Pembelian belum berhasil. Tidak ada biaya ditarik.',
  'skins.err.ownerOnly':
    'Hanya pemilik bejana yang bisa mengubah tampilan untuk pengunjung.',
  'skins.err.buyFirst': 'Beli dulu — setelah itu bisa dipasang di bejana.',
  'skins.err.apply':
    'Skin itu belum bisa dipasang. Bejanamu tetap seperti semula.',
  'skins.unlocked': '{name} terbuka.',
  'skins.nowWorn': '{name} sekarang terpasang di bejanamu.',

  // ---- Rewarded ads ----
  'ad.watch': 'TONTON · +{tokens}',
  'ad.declineA11y': 'Tidak perlu, lanjut tanpa iklan',
  'ad.notice.credited': 'Token sudah ditambahkan. Nikmati bejananya.',
  'ad.notice.pending':
    'Terima kasih sudah menonton — tokenmu akan muncul sebentar lagi.',
  'ad.notice.capped':
    'Hadiah iklan untuk hari ini sudah lengkap. Batasnya diatur ulang tengah malam UTC.',
  'ad.notice.unauthenticated': 'Masuk dulu untuk mendapat token dari iklan.',
  'ad.notice.noFill': 'Belum ada iklan saat ini. Coba lagi sebentar lagi.',
  'ad.notice.dismissed': 'Iklan ditutup lebih awal — belum ada token kali ini.',
  'ad.notice.timeout':
    'Iklan terlalu lama dimuat. Periksa koneksimu lalu coba lagi.',
  'ad.notice.error': 'Iklan belum bisa dimuat sekarang. Tidak ada biaya ditarik.',

  // ---- Plurals: Indonesian has no plural — exactly ONE segment each. ----
  'plural.marbles': '{count} kelereng',
  'plural.contributors': '{count} penyumbang',
  'plural.tokens': '{count} token',
  'plural.adsLeft': 'Sisa {count} iklan hari ini',
  // Localized UI prose and first-party skin names.
  "action.back": "Kembali",
  "action.enterVessel": "MASUK KE WADAH",
  "hud.levelLabel": "LEVEL",
  "hud.fillCount": "· {count} di dalam",
  "hud.sharedVessel": "wadah bersama",
  "hud.sent": "{count} terkirim",
  "hud.fullNext": "WADAH PENUH · LANJUT",
  "hud.previewRejoin": "PRATINJAU · KETUK UNTUK KEMBALI",
  "vessel.newTitle": "Wadah Baru",
  "vessel.createdTitle": "Wadah Dibuat",
  "vessel.joinTitle": "Gabung ke Wadah",
  "vessel.shareCodeHint": "Bagikan kode ini agar orang lain bisa memasukkan kelereng. Kamu akan membutuhkan bantuan mereka.",
  "vessel.ownershipWarning": "Peringatan: penyimpanan aman tidak tersedia. Kepemilikan wadah ini akan hilang saat aplikasi dimulai ulang; kamu tidak bisa mengganti namanya atau menghapusnya dari daftar.",
  "vessel.publicListTitle": "Wadah publik",
  "vessel.publicListEmpty": "Belum ada wadah publik. Buat satu dan tampilkan di daftar.",
  "vessel.rosterEmpty": "Belum ada yang memasukkan kelereng pada generasi ini. Bagikan kodemu — kamu akan butuh bantuan setelah level 6.",
  "vessel.notOwnerPublic": "Terdaftar secara publik · hanya pembuatnya yang bisa mengubah ini",
  "vessel.notOwnerPrivate": "Wadah privat · hanya pembuatnya yang bisa mengubah ini",
  "vessel.you": "(kamu)",
  "vessel.listEntry": "Level {level} · {marbles}",
  "vessel.rosterLevel": "Level {level} · {code}",
  "guess.question": "Berapa banyak kelereng yang diperlukan?",
  "guess.description": "Tebak kisarannya. Tebakan terdekat bisa mendapat hingga {tokens} token. Hasilnya muncul saat wadah penuh.",
  "guess.windowClosed": "Tebakan ditutup — kelereng sudah dimasukkan ke wadah ini.",
  "guess.bucketA11y": "Tebak {range} kelereng",
  "guess.skip": "LEWATI · LANGSUNG MAIN",
  "guess.levelComplete": "LEVEL {level} SELESAI",
  "guess.nextGeneration": "GENERASI BERIKUTNYA",
  "settings.graphicsHint": "Mematikan bayangan dan mengurangi detail. Gunakan saat permainan melambat karena terlalu banyak kelereng.",
  "settings.soundHint": "Efek saat kelereng dijatuhkan dan level selesai.",
  "settings.languageA11y": "Bahasa: {language}",
  "skins.err.insufficientBalance": "Token tidak cukup — harganya {price} dan kamu punya {balance}.",
  "skins.err.insufficient": "Token tidak cukup — harganya {price}.",
  "skins.buy": "BELI",
  "skins.buyA11y": "Beli {name}",
  "skins.wearA11y": "Pakai {name}",
  "skins.nonOwnerHint": "Kamu bisa membeli skin di wadah mana pun. Hanya pemilik wadah yang bisa menerapkannya.",
  "ad.beforeLevel": "SEBELUM LEVEL {level}",
  "ad.question": "Tonton iklan untuk mendapat token?",
  "ad.description": "Dapatkan hingga {tokens} token dari satu video singkat. Token membuka skin dan wadah. Sepenuhnya opsional — levelnya tetap sama.",
  "ad.decline": "TIDAK, TERIMA KASIH",
  "ad.watchA11y": "Tonton iklan untuk mendapat hingga {tokens} token",
  "plural.revealMarbles": "Butuh {count} kelereng",
  "plural.tokensAwarded": "+{count} token",
  "plural.guessDistance": "Tebakanmu meleset {count} kisaran.",
  "skins.name.classic_amber": "Ambar Klasik",
  "skins.name.frosted_pearl": "Mutiara Buram",
  "skins.name.cobalt_swirl": "Pusaran Kobalt",
  "skins.name.molten_core": "Inti Membara",
  "skins.name.galaxy_shard": "Pecahan Galaksi",
  "skins.name.clear_glass": "Kaca Bening",
  "skins.name.sea_glass": "Kaca Laut",
  "skins.name.smoked_quartz": "Kuarsa Asap",
  "skins.name.stone_plinth": "Alas Batu",
  "skins.name.sandstone_plinth": "Alas Batu Pasir",
  "skins.name.obsidian_plinth": "Alas Obsidian",
  "skins.name.dune_dusk": "Bukit Pasir Senja",
  "skins.name.red_mesa": "Dataran Merah",
  "skins.name.salt_flats": "Padang Garam",

};
