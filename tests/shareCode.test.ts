import {
  generateShareCode,
  normalizeShareCode,
  formatShareCode,
  containsBlockedWord,
  CODE_LENGTH,
  SHARE_CODE_ALPHABET,
} from '../src/net/shareCode';

/**
 * Deterministic byte source so generation is reproducible.
 *
 * NOTE it varies per call. A source returning identical bytes on every attempt
 * cannot recover from a blocked candidate — and a degenerate all-same-byte code
 * genuinely does hit the blocklist: byte 20 yields "KKKKKKKK", which contains the
 * blocked 3-letter entry "KKK". A real RNG never repeats like that, so the source
 * mimics that by perturbing each attempt.
 */
const bytesFrom = (values: number[]) => {
  let call = 0;
  return (n: number) => {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      out[i] = (values[i % values.length] + call * 7 + i) & 0xff;
    }
    call++;
    return out;
  };
};

describe('share code alphabet', () => {
  it('excludes the characters that are confusable when typed', () => {
    // I/1, L/1, O/0 are the classic misreads; U is excluded by Crockford to
    // reduce accidental profanity.
    for (const ch of ['I', 'L', 'O', 'U']) {
      expect(SHARE_CODE_ALPHABET).not.toContain(ch);
    }
  });

  it('has exactly 32 symbols so each character carries 5 clean bits', () => {
    expect(SHARE_CODE_ALPHABET).toHaveLength(32);
  });

  it('has no duplicate symbols', () => {
    expect(new Set(SHARE_CODE_ALPHABET).size).toBe(32);
  });
});

describe('generateShareCode', () => {
  it('produces a code of the declared length', () => {
    expect(generateShareCode(bytesFrom([0]))).toHaveLength(CODE_LENGTH);
  });

  it('only ever emits alphabet characters', () => {
    // Walk every possible byte value: a masking bug would surface as an
    // undefined index concatenated as "undefined".
    for (let b = 0; b < 256; b++) {
      const code = generateShareCode(bytesFrom([b]));
      for (const ch of code) {
        expect(SHARE_CODE_ALPHABET).toContain(ch);
      }
    }
  });

  it('maps the full byte range uniformly across the alphabet', () => {
    // 256 % 32 === 0, so masking the low 5 bits is unbiased. If someone later
    // changes the alphabet length to a non-power-of-two this test fails loudly
    // rather than silently skewing codes.
    const seen = new Set<string>();
    for (let b = 0; b < 256; b++) {
      seen.add(SHARE_CODE_ALPHABET[b & 0x1f]);
    }
    expect(seen.size).toBe(32);
  });

  it('carries at least 40 bits of entropy', () => {
    const bits = CODE_LENGTH * Math.log2(SHARE_CODE_ALPHABET.length);
    expect(bits).toBeGreaterThanOrEqual(40);
  });

  it('produces different codes for different byte input', () => {
    expect(generateShareCode(bytesFrom([0]))).not.toBe(
      generateShareCode(bytesFrom([31])),
    );
  });

  /**
   * Bytes that spell a given word literally.
   *
   * The word MUST consist only of alphabet characters. Words containing the
   * excluded letters (I, L, O, U) cannot be spelled literally at all —
   * `indexOf` returns -1, which becomes 255 in a Uint8Array, and `255 & 0x1f`
   * is 31 ('Z'). So "SHITSHIT" silently generates "SHZTSHZT", which is NOT
   * blocked, and a test built on it would assert nothing. "TWAT" is entirely
   * in-alphabet, so it round-trips.
   */
  const bytesSpelling = (word: string) => {
    const idx = word.split('').map((c) => {
      const i = SHARE_CODE_ALPHABET.indexOf(c);
      if (i < 0) throw new Error(`"${c}" is not in the share-code alphabet`);
      return i;
    });
    return (n: number) => {
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = idx[i % idx.length];
      return out;
    };
  };

  it('rejects and retries when a candidate contains a blocked word', () => {
    // Force the first candidate to spell a blocked word, then a clean one.
    const bad = bytesSpelling('TWAT');
    let call = 0;
    const source = (n: number) => {
      if (call++ === 0) return bad(n);
      const out = new Uint8Array(n);
      for (let i = 0; i < n; i++) out[i] = 2; // '2222...'
      return out;
    };
    const code = generateShareCode(source);
    expect(containsBlockedWord(code)).toBe(false);
    expect(call).toBeGreaterThan(1);
  });

  it('throws rather than returning a blocked code if it cannot find a clean one', () => {
    // Every attempt yields the same blocked candidate, so the attempt budget is
    // exhausted. Must throw, never return a blocked code.
    expect(() => generateShareCode(bytesSpelling('TWAT'), 3)).toThrow();
  });

  it('cannot literally spell a blocked word that uses an excluded letter', () => {
    // Documents WHY the helper above guards: SHIT/DICK/FUCK/NAZI/PISS/ANAL all
    // contain I, L, O or U and are therefore unreachable as literal output. The
    // leetspeak fold in containsBlockedWord is what actually catches those, via
    // digit substitutions like 5H1T.
    expect(() => bytesSpelling('SHIT')).toThrow();
    expect(() => bytesSpelling('FUCK')).toThrow();
  });
});

describe('containsBlockedWord', () => {
  it('catches a plain blocked word', () => {
    expect(containsBlockedWord('AAFUCKAA')).toBe(true);
  });

  it('catches leetspeak substitutions', () => {
    // A code the alphabet CAN produce that reads as a slur must be rejected.
    expect(containsBlockedWord('5H1T2345')).toBe(true);
  });

  it('ignores dashes and case', () => {
    expect(containsBlockedWord('shit-1234')).toBe(true);
  });

  it('passes an innocuous code', () => {
    expect(containsBlockedWord('7GQX2M9P')).toBe(false);
  });
});

describe('normalizeShareCode', () => {
  it('accepts a canonical code unchanged', () => {
    expect(normalizeShareCode('7GQX2M9P')).toBe('7GQX2M9P');
  });

  it('accepts the dashed display format', () => {
    expect(normalizeShareCode('7GQX-2M9P')).toBe('7GQX2M9P');
  });

  it('accepts lowercase', () => {
    expect(normalizeShareCode('7gqx2m9p')).toBe('7GQX2M9P');
  });

  it('strips spaces from a sloppy paste', () => {
    expect(normalizeShareCode('  7GQX 2M9P ')).toBe('7GQX2M9P');
  });

  it('folds O to zero and I/L to one', () => {
    // This is the whole reason those characters are excluded: a player reading a
    // code off a screenshot WILL type the letter. Both must resolve.
    expect(normalizeShareCode('OI2345L7')).toBe('01234517');
  });

  it('folds U to V, its nearest in-alphabet neighbour', () => {
    expect(normalizeShareCode('U1234567')).toBe('V1234567');
  });

  it('rejects a code of the wrong length', () => {
    expect(normalizeShareCode('7GQX2M9')).toBeNull();
    expect(normalizeShareCode('7GQX2M9PP')).toBeNull();
  });

  it('rejects an empty string', () => {
    expect(normalizeShareCode('')).toBeNull();
  });

  it('rejects non-string input without throwing', () => {
    // The text field can hand us undefined during a controlled-input race.
    expect(normalizeShareCode(undefined as unknown as string)).toBeNull();
    expect(normalizeShareCode(null as unknown as string)).toBeNull();
  });

  it('does not let stripped punctuation smuggle in a short code', () => {
    // '!!!!' vanishing must not turn a 4-char code into a valid 8-char one.
    expect(normalizeShareCode('7GQX!!!!')).toBeNull();
  });

  it('round-trips every generated code', () => {
    for (let b = 0; b < 256; b++) {
      const code = generateShareCode(bytesFrom([b]));
      expect(normalizeShareCode(formatShareCode(code))).toBe(code);
    }
  });
});

describe('formatShareCode render safety', () => {
  /**
   * formatShareCode is called during RENDER (the created-code screen and the vessel
   * roster interpolate it straight into JSX), so a throw is an instant blank-screen
   * crash rather than a logged warning. `code.replace` on null threw "Cannot read
   * properties of null", and the value comes from an RPC field typed as present but
   * not guaranteed at runtime.
   */
  it('returns empty string rather than throwing on null/undefined', () => {
    expect(formatShareCode(null as unknown as string)).toBe('');
    expect(formatShareCode(undefined as unknown as string)).toBe('');
  });

  it('returns empty string for a non-string', () => {
    expect(formatShareCode(1234 as unknown as string)).toBe('');
    expect(formatShareCode({} as unknown as string)).toBe('');
  });

  it('still formats a normal code', () => {
    expect(formatShareCode('ABCD1234')).toBe('ABCD-1234');
  });
});

describe('formatShareCode', () => {
  it('groups into two readable blocks of four', () => {
    expect(formatShareCode('7GQX2M9P')).toBe('7GQX-2M9P');
  });

  it('is idempotent on already-formatted input', () => {
    expect(formatShareCode('7GQX-2M9P')).toBe('7GQX-2M9P');
  });
});
