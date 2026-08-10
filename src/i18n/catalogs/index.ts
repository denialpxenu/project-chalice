/**
 * Catalog registry — the one place a locale is bound to its strings.
 *
 * Static imports, not `require(`./${locale}`)`. Metro bundles statically: a
 * dynamic require of a template path either fails to resolve at build time or
 * silently pulls in nothing, and the failure surfaces as every string falling
 * back to English on device while working fine in Jest. Ten static imports are
 * ~40KB of strings in the bundle, which is cheaper than the debugging.
 *
 * Adding a locale is three edits: catalog file, SUPPORTED_LOCALES, this map.
 * resolve.test.ts fails if any of the three is missed.
 */

import type { Locale } from '../locales';
import { EN } from './en-US';
import { HI_IN } from './hi-IN';
import { ES_419 } from './es-419';
import { PT_BR } from './pt-BR';
import { ID } from './id';
import { RU_RU } from './ru-RU';
import { JA_JP } from './ja-JP';
import { DE_DE } from './de-DE';
import { FR_FR } from './fr-FR';
import { KO_KR } from './ko-KR';

export const CATALOGS: Record<Locale, Record<string, string>> = {
  'en-US': EN as unknown as Record<string, string>,
  'hi-IN': HI_IN,
  'es-419': ES_419,
  'pt-BR': PT_BR,
  id: ID,
  'ru-RU': RU_RU,
  'ja-JP': JA_JP,
  'de-DE': DE_DE,
  'fr-FR': FR_FR,
  'ko-KR': KO_KR,
};
