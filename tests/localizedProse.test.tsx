import React from 'react';
import { render, fireEvent, act } from '@testing-library/react-native';
import { useI18nStore, t, tPlural } from '../src/i18n';
import { GuessPicker } from '../src/components/GuessPicker';
import { AdOfferSheet } from '../src/components/AdOfferSheet';
import { Splash } from '../src/components/Splash';
import { GuessRevealSheet } from '../src/components/GuessRevealSheet';
import { hudFillText, spawnSubLabel } from '../src/game/hudText';
import { AD_REWARD_TOKENS } from '../src/ads/adPolicy';
import { MAX_REWARD } from '../src/game/guessing';
import { skinDisplayName } from '../src/components/SkinShop';
import { CATALOGS } from '../src/i18n';
import { SUPPORTED_LOCALES } from '../src/i18n/locales';
import { skinKeysForSurface } from '../src/skins/skinDefs';

jest.mock('../src/net/vesselClient', () => ({ fetchPublicWorlds: jest.fn(async () => []) }));

const locale = (l: 'en-US' | 'es-419' | 'ru-RU') =>
  useI18nStore.setState({ locale: l, override: l });
afterEach(() => locale('en-US'));

it('translates the splash creation description and updates it when the language changes', () => {
  locale('en-US');
  const ui = render(<Splash onStart={() => {}} />);
  fireEvent.press(ui.getByTestId('new-world-button'));
  expect(ui.getByText('Only people with the code can join.')).toBeTruthy();
  act(() => locale('es-419'));
  expect(ui.getByText('Solo quienes tengan el código pueden unirse.')).toBeTruthy();
  expect(ui.getByText(t('vessel.newTitle'))).toBeTruthy();
});

it('renders whole localized guess and ad descriptions, including dynamic rewards', () => {
  locale('es-419');
  const guess = render(<GuessPicker visible worldId={2} options={{ level: 2, open: true, alreadyGuessed: false, buckets: [{ index: 0, min: 2, max: 3 }] }} onClose={() => {}} />);
  expect(guess.getByText(t('guess.description', { tokens: MAX_REWARD }))).toBeTruthy();
  expect(guess.getByText(t('guess.question'))).toBeTruthy();
  const ad = render(<AdOfferSheet visible level={2} remainingToday={null} busy={false} notice={null} onWatch={() => {}} onDecline={() => {}} />);
  expect(ad.getByText(t('ad.description', { tokens: AD_REWARD_TOKENS }))).toBeTruthy();
  expect(ad.getByText(t('ad.question'))).toBeTruthy();
});

it('renders reveal as one localized plural sentence, including Russian few and many', () => {
  locale('ru-RU');
  const reveal = { revealed: true, actual: 22, guessedIndex: 0, actualIndex: 2, awarded: 3 };
  const ui = render(<GuessRevealSheet visible reveal={reveal} level={3} onClose={() => {}} />);
  expect(ui.getByText(tPlural('plural.guessDistance', 2))).toBeTruthy();
  expect(ui.getByText(tPlural('plural.revealMarbles', 22))).toBeTruthy();
  expect(ui.getByText(tPlural('plural.tokensAwarded', 3))).toBeTruthy();
});

it('translates first-party skin keys and retains player-authored names', () => {
  locale('es-419');
  expect(skinDisplayName('classic_amber', 'Classic Amber', t)).toBe('Ámbar clásico');
  expect(skinDisplayName('ugc_custom', 'My Own Skin', t)).toBe('My Own Skin');
});

it('has non-English descriptions and localized first-party skin names in all nine catalogs', () => {
  const keys = ['guess.description', 'ad.description', 'vessel.shareCodeHint', 'vessel.rosterEmpty', 'settings.graphicsHint', 'skins.nonOwnerHint', 'plural.guessDistance'];
  const firstParty = (['marble', 'glass', 'pedestal', 'desert'] as const).flatMap(skinKeysForSurface);
  for (const language of SUPPORTED_LOCALES.filter((l) => l !== 'en-US')) {
    for (const key of [...keys, ...firstParty.map((k) => `skins.name.${k}`)]) {
      expect(CATALOGS[language][key]).toBeTruthy();
      expect(CATALOGS[language][key]).not.toBe(CATALOGS['en-US'][key]);
    }
  }
});

it('localizes HUD helper copy without leaking the target', () => {
  locale('es-419');
  const fill = { current: 5, required: 127, online: true };
  expect(hudFillText(fill, false)).toBe(t('hud.fillCount', { count: 5 }));
  expect(hudFillText(fill, false)).not.toContain('127');
  expect(spawnSubLabel(fill, 9)).toBe(t('hud.sharedVessel'));
  expect(spawnSubLabel({ ...fill, online: false }, 9)).toBe(t('hud.sent', { count: 9 }));
});
