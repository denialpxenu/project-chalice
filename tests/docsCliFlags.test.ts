import * as fs from 'fs';
import * as path from 'path';

/**
 * DOCS MUST NOT INSTRUCT NONEXISTENT CLI FLAGS
 * -------------------------------------------
 * `docs/PLAY_SERVICE_ACCOUNT.md` and `docs/PRODUCTION_CHECKLIST.md` both told the
 * operator to verify the Play service account with:
 *
 *     eas submit --platform android --profile production --dry-run
 *
 * No such flag exists on `eas submit` (verified against eas-cli 21.7.0). It fails
 * with `Nonexistent flag: --dry-run` BEFORE authenticating, so it proves nothing
 * about the credential — and because it fails loudly, it reads as a broken
 * credential rather than a broken instruction. Real time was lost to it.
 *
 * This is a class of defect no other test covers: the docs are the interface for
 * every manual release step, they are not executed by CI, and a wrong command
 * here costs a release cycle. Verification now goes through
 * `scripts/verify_play_credential.js`, which calls the Play API directly.
 *
 * The banned list is deliberately narrow — specific flag/command pairs proven not
 * to exist, not a general grep for '--'. A broad matcher would fight every future
 * doc edit and get deleted.
 */

const ROOT = path.resolve(__dirname, '..');
const DOCS = path.join(ROOT, 'docs');

const docFiles = (): string[] =>
  fs.existsSync(DOCS)
    ? fs.readdirSync(DOCS).filter((f) => f.endsWith('.md')).map((f) => path.join(DOCS, f))
    : [];

/** Flags that DO NOT EXIST on the named eas subcommand. */
const BANNED: Array<{ command: string; flag: string; use: string }> = [
  {
    command: 'submit',
    flag: '--dry-run',
    use: 'node scripts/verify_play_credential.js',
  },
];

describe('release docs do not reference nonexistent eas flags', () => {
  const files = docFiles();

  it('finds docs to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(BANNED)(
    'no doc tells the operator to run `eas $command $flag`',
    ({ command, flag, use }) => {
      const offenders: string[] = [];

      for (const file of files) {
        const src = fs.readFileSync(file, 'utf8');
        for (const rawLine of src.split('\n')) {
          const line = rawLine.trim();
          /**
           * Only flag lines that are an INSTRUCTION to run it. These docs now
           * explain at length that the flag does not exist, and prose describing
           * the trap must not trip the guard that documents it — otherwise the
           * fix deletes its own explanation.
           */
          const isProse =
            /there is no|does not exist|nonexistent|in error|previously|used to say/i.test(
              line,
            );
          if (isProse) continue;
          if (line.includes(`eas ${command}`) && line.includes(flag)) {
            offenders.push(`${path.basename(file)}: ${line.slice(0, 100)}`);
          }
        }
      }

      expect(offenders).toEqual([]);
      // The replacement must actually be present somewhere, or removing the bad
      // command just leaves the operator with no verification step at all.
      const anyDocMentionsReplacement = files.some((f) =>
        fs.readFileSync(f, 'utf8').includes(use),
      );
      expect(anyDocMentionsReplacement).toBe(true);
    },
  );

  it('the replacement verification script exists and is executable as node', () => {
    const script = path.join(ROOT, 'scripts', 'verify_play_credential.js');
    expect(fs.existsSync(script)).toBe(true);
    const src = fs.readFileSync(script, 'utf8');
    // Must not depend on eas-cli, or it inherits the problem it exists to avoid.
    expect(src).not.toMatch(/require\(['"]eas-cli/);
    expect(src).toContain('androidpublisher');
  });

  it('documents enabling the Android Publisher API, not just creating the key', () => {
    /**
     * The real first-run failure: the key authenticated fine, then edits.insert
     * returned a 403 saying the API was never enabled on the Cloud project.
     * Google reports that as a 403, which reads as a Play permissions problem and
     * sends the operator to the wrong console entirely.
     */
    const combined = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
    expect(combined).toContain('androidpublisher.googleapis.com');
  });
});
