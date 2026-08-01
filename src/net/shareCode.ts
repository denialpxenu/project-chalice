/**
 * Vessel share codes.
 *
 * A share code is how one player reaches another player's vessel. It is typed by
 * hand and read aloud, so the encoding matters more than it looks.
 *
 * ALPHABET — Crockford base32.
 * Excludes I, L, O and U. The first three are excluded because they are visually
 * confusable with 1 and 0 when typed from a screenshot or a photo; U is excluded
 * by Crockford specifically to avoid accidental profanity. Decoding is
 * case-insensitive and folds the confusable pairs (O->0, I/L->1) so a player who
 * types what they *see* still lands on the right vessel.
 *
 * ENTROPY — 8 symbols x 5 bits = 40 bits (~1.1e12 codes).
 * Codes are necessarily semi-public: anything short enough to type is short
 * enough to brute force given unlimited attempts, so the security model is
 * "unguessable at a sane request rate", enforced by rate-limiting the lookup RPC
 * server-side. Vessels are not secrets — the whole point is that strangers
 * contribute. 40 bits makes blind enumeration impractical while keeping the code
 * to two readable groups of four.
 *
 * PROFANITY — the alphabet still permits unfortunate words. A blocklist check
 * rejects and regenerates at mint time.
 */

/** Crockford base32, excluding I, L, O, U. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const CODE_LENGTH = 8;

/** Where the visual separator goes: XXXX-XXXX. */
const GROUP_SIZE = 4;

/**
 * Substrings that must never appear in a generated code.
 * Checked against the code with digits folded to look-alike letters, because
 * "5H1T" reads as a word even though it is not spelled with letters.
 */
const BLOCKED = [
  'FUCK',
  'SHIT',
  'CUNT',
  'DICK',
  'COCK',
  'RAPE',
  'NAZI',
  'KKK',
  'SEX',
  'ANAL',
  'TWAT',
  'PISS',
  'WANK',
  'FAG',
  'JEW',
  'NGGR',
  'NIGR',
];

/** Fold digits to the letters they resemble, for profanity checking only. */
const leetFold = (s: string): string =>
  s
    .replace(/0/g, 'O')
    .replace(/1/g, 'I')
    .replace(/3/g, 'E')
    .replace(/4/g, 'A')
    .replace(/5/g, 'S')
    .replace(/7/g, 'T')
    .replace(/8/g, 'B');

export const containsBlockedWord = (code: string): boolean => {
  const bare = code.replace(/-/g, '').toUpperCase();
  const folded = leetFold(bare);
  return BLOCKED.some((w) => bare.includes(w) || folded.includes(w));
};

/**
 * Normalise a user-typed code to canonical form.
 *
 * Handles the realistic input mess: lowercase, missing or extra dashes, spaces
 * from a copy/paste, and the confusable characters the alphabet excludes. Returns
 * null when the result is not a structurally valid code, so callers get one
 * unambiguous failure mode instead of querying with garbage.
 */
export const normalizeShareCode = (input: string): string | null => {
  if (typeof input !== 'string') return null;

  const cleaned = input
    .toUpperCase()
    // Strip anything that is not a candidate symbol: dashes, spaces, unicode
    // separators, invisible characters from a paste.
    .replace(/[^0-9A-Z]/g, '')
    // Fold the excluded confusables onto their intended symbol.
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    // U is not in the alphabet and has no obvious fold target; V is the nearest
    // visual neighbour and IS in the alphabet.
    .replace(/U/g, 'V');

  if (cleaned.length !== CODE_LENGTH) return null;
  for (const ch of cleaned) {
    if (!ALPHABET.includes(ch)) return null;
  }
  return cleaned;
};

/**
 * Insert the display separator: ABCD1234 -> ABCD-1234.
 *
 * Tolerates a null/undefined/non-string input by returning ''.
 *
 * This is called during RENDER — the created-code screen and the vessel roster
 * both interpolate it directly into JSX — so a throw here is not a rejected
 * promise that logs a warning, it is an immediate render crash with a blank
 * screen. `code.replace` on null threw "Cannot read properties of null", and the
 * value arrives from an RPC response field that is typed as present but is not
 * guaranteed to be at runtime.
 */
export const formatShareCode = (code: string): string => {
  if (typeof code !== 'string' || code.length === 0) return '';
  const bare = code.replace(/-/g, '').toUpperCase();
  const groups: string[] = [];
  for (let i = 0; i < bare.length; i += GROUP_SIZE) {
    groups.push(bare.slice(i, i + GROUP_SIZE));
  }
  return groups.join('-');
};

/**
 * Generate a code from a byte source.
 *
 * The byte source is injected so this stays a pure, testable function. Callers on
 * device pass expo-crypto's getRandomBytes — NOT crypto.getRandomValues, which is
 * unpolyfilled in Hermes and throws (this is a known, previously-hit trap in this
 * project).
 *
 * Rejection sampling rather than modulo: 256 is not a multiple of 32... it is, in
 * fact, exactly 8x32, so a plain mask is unbiased here. We mask the low 5 bits,
 * which is uniform over the alphabet.
 */
export const generateShareCode = (
  randomBytes: (n: number) => Uint8Array,
  maxAttempts = 8,
): string => {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const bytes = randomBytes(CODE_LENGTH);
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i++) {
      // 5 low bits: uniform over a 32-symbol alphabet since 256 % 32 === 0.
      code += ALPHABET[bytes[i] & 0x1f];
    }
    if (!containsBlockedWord(code)) return code;
  }
  // Every attempt produced a blocked word — astronomically unlikely, but never
  // return a blocked code, and never loop forever.
  throw new Error('could not generate an acceptable share code');
};

export const SHARE_CODE_ALPHABET = ALPHABET;
