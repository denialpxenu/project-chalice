import React from 'react';
import {
  StyleSheet,
  View,
  Text,
  Switch,
  TouchableOpacity,
  Modal,
  Linking,
  Pressable,
  ScrollView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useSettingsStore,
  PRIVACY_POLICY_URL,
} from '../state/settingsStore';
import { useGameStore } from '../state/store';
import { getQualityProfile } from '../render/quality';
import { useT, useI18nStore, LOCALE_LABELS } from '../i18n';
import { SUPPORTED_LOCALES, type Locale } from '../i18n/locales';
import { MIN_TOUCH_TARGET } from '../ui/touchTargets';

/**
 * Settings sheet.
 *
 * Presented as a Modal rather than a route so it overlays the live GL scene
 * without unmounting it. Unmounting the Canvas would drop every marble body and
 * force a full reconcile against the shared vessel on close — a visible stutter
 * and a burst of spawns for a menu open.
 *
 * ACCESSIBILITY: every row is a labelled control. The graphics row is a Switch
 * whose ON state means "reduced graphics", phrased positively in the label so the
 * switch direction matches the sentence rather than inverting it.
 */

export type SettingsMenuProps = {
  visible: boolean;
  onClose: () => void;
  /**
   * Opens the skin shop. A CALLBACK, not a local modal, deliberately:
   * `openShop()` in app/index.tsx also resolves the owner token, and
   * `select_world_skin` is owner-token gated — a second mount path here would
   * render a shop where every WEAR silently fails. The caller also closes this
   * sheet first, because two stacked modals swallow each other's presses on
   * Android and z-order should be a safety net, not the mechanism.
   */
  onOpenSkins: () => void;
};

export function SettingsMenu({
  visible,
  onClose,
  onOpenSkins,
}: SettingsMenuProps) {
  const insets = useSafeAreaInsets();
  const t = useT();
  const quality = useSettingsStore((s) => s.quality);
  const soundEnabled = useSettingsStore((s) => s.soundEnabled);
  const setQuality = useSettingsStore((s) => s.setQuality);
  const toggleSound = useSettingsStore((s) => s.toggleSound);
  const applyBodyCap = useGameStore((s) => s.applyBodyCap);
  /**
   * The picker marks the player's EXPLICIT choice, not the resolved locale.
   * Marking `locale` instead would tick "English" while "System default" is
   * what is actually selected, so the player could never see that they are
   * following the device.
   */
  const override = useI18nStore((s) => s.override);
  const setOverride = useI18nStore((s) => s.setOverride);

  /**
   * The language list is now behind a button, so this sheet has two panes.
   * Local state, not a store value: it is pure presentation and must reset on
   * every open — a player who left the picker showing should come back to the
   * main pane, not mid-navigation.
   */
  const [langOpen, setLangOpen] = React.useState(false);

  React.useEffect(() => {
    if (!visible) setLangOpen(false);
  }, [visible]);

  const reducedGraphics = quality === 'low';

  /**
   * What the collapsed button DISPLAYS.
   *
   * This is the entire cost of replacing a radio list with a button: the
   * selected value stops being visible unless it is rendered here. `override`
   * is null when following the device, which is not a locale and has no entry
   * in LOCALE_LABELS.
   */
  const currentLanguageLabel =
    override === null ? t('settings.languageSystem') : LOCALE_LABELS[override];

  const onToggleGraphics = (on: boolean) => {
    const tier = on ? 'low' : 'high';
    setQuality(tier);
    // Trim bodies IMMEDIATELY rather than waiting for attrition. The player is
    // opening this menu because the frame rate is already bad; a toggle that
    // only affects marbles spawned from now on would feel like it did nothing.
    /**
     * Trim to the tier's SURFACE budget, not maxBodies.
     *
     * Since static fill landed, the simulated ceiling is `surfaceBodies`
     * (high 240, low 120) because the settled mass below the fill line is drawn
     * as volume; maxBodies (900/400) is an absolute backstop that is never
     * reached. Passing maxBodies here meant the toggle trimmed to 400 while the
     * spawn path capped at 120 — so flipping to low released nothing, at exactly
     * the moment the player is frame-starved and reaching for this switch.
     */
    const profile = getQualityProfile(tier);
    applyBodyCap(Math.min(profile.surfaceBodies, profile.maxBodies));
  };

  const openPrivacy = () => {
    // Fire-and-forget with a catch: a device with no browser (or an intent
    // resolution failure) must not crash the settings sheet.
    Linking.openURL(PRIVACY_POLICY_URL).catch((e) =>
      console.warn('[settings] could not open privacy policy:', e),
    );
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      {/* Tapping the scrim closes. Pressable rather than TouchableOpacity so
          there is no opacity flash on the backdrop. */}
      <Pressable
        style={styles.scrim}
        onPress={onClose}
        accessibilityLabel={t('settings.closeA11y')}
      />

      <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>{t('settings.title')}</Text>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityLabel={t('settings.closeA11y')}
          >
            <Text style={styles.closeBtnText}>✕</Text>
          </TouchableOpacity>
        </View>

        {/* Graphics */}
        <View style={styles.row}>
          <View style={styles.rowLabelWrap}>
            <Text style={styles.rowLabel}>{t('settings.reduceGraphics')}</Text>
            <Text style={styles.rowHint}>
              Turns off shadows and lowers detail. Use this when the frame rate
              drops at high marble counts.
            </Text>
          </View>
          <Switch
            value={reducedGraphics}
            onValueChange={onToggleGraphics}
            trackColor={{ false: '#334155', true: '#0E7490' }}
            thumbColor={reducedGraphics ? '#22D3EE' : '#94A3B8'}
            accessibilityLabel={t('settings.reduceGraphics')}
          />
        </View>

        {/* Sound */}
        <View style={styles.row}>
          <View style={styles.rowLabelWrap}>
            <Text style={styles.rowLabel}>{t('settings.sound')}</Text>
            <Text style={styles.rowHint}>Marble drop and level effects.</Text>
          </View>
          <Switch
            value={soundEnabled}
            onValueChange={() => toggleSound()}
            trackColor={{ false: '#334155', true: '#0E7490' }}
            thumbColor={soundEnabled ? '#22D3EE' : '#94A3B8'}
            accessibilityLabel={t('settings.sound')}
          />
        </View>

        <View style={styles.divider} />

        {/*
          LANGUAGE PICKER PANE.

          Rendered in place of the main controls rather than as a nested Modal:
          a Modal inside a Modal is unreliable on Android and the scrim/press
          handling of the two fight each other. `langOpen` swaps the pane.
        */}
        {langOpen ? (
          <View testID="settings-language-pane">
            <TouchableOpacity
              style={styles.backRow}
              onPress={() => setLangOpen(false)}
              accessibilityRole="button"
              accessibilityLabel={t('settings.languageBack')}
              testID="settings-language-back"
            >
              <Text style={styles.backChevron}>‹</Text>
              <Text style={styles.backText}>{t('settings.languageBack')}</Text>
            </TouchableOpacity>

            {/*
              Every entry is named in its OWN language (LOCALE_LABELS) and is
              NEVER translated: a player looking for their language recognises
              "Русский", not the current UI's word for "Russian". Only the
              system-default entry goes through `t`.

              Still a bounded ScrollView — eleven rows exceed the space on a
              short phone even with the other controls hidden.
            */}
            <ScrollView
              style={styles.langList}
              contentContainerStyle={styles.langListContent}
              /* Nested inside a sheet, so the list must own its own scroll. */
              nestedScrollEnabled
              testID="settings-language-options"
            >
              {/* System default first: it is the default state, and a player who
                  picked a language by mistake needs the way back to be the first
                  thing they find. */}
              <TouchableOpacity
                style={[styles.langRow, override === null && styles.langRowActive]}
                onPress={() => setOverride(null)}
                accessibilityRole="radio"
                accessibilityState={{ selected: override === null }}
                accessibilityLabel={t('settings.languageSystem')}
                testID="settings-language-system"
              >
                <Text
                  style={[
                    styles.langText,
                    override === null && styles.langTextActive,
                  ]}
                >
                  {t('settings.languageSystem')}
                </Text>
                {override === null && <Text style={styles.langCheck}>✓</Text>}
              </TouchableOpacity>

              {SUPPORTED_LOCALES.map((l: Locale) => {
                const active = override === l;
                return (
                  <TouchableOpacity
                    key={l}
                    style={[styles.langRow, active && styles.langRowActive]}
                    onPress={() => setOverride(l)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={LOCALE_LABELS[l]}
                    testID={`settings-language-${l}`}
                  >
                    <Text
                      style={[styles.langText, active && styles.langTextActive]}
                    >
                      {LOCALE_LABELS[l]}
                    </Text>
                    {active && <Text style={styles.langCheck}>✓</Text>}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        ) : (
          <>
            {/*
              SKINS, moved here from the HUD.

              Opens via callback so app/index.tsx stays the single owner of the
              SkinShop mount and its owner-token resolution.
            */}
            <TouchableOpacity
              style={styles.linkRow}
              onPress={onOpenSkins}
              accessibilityRole="button"
              accessibilityLabel={t('hud.skinsA11y')}
              testID="settings-skins"
            >
              <Text style={styles.rowLabel}>{t('settings.skins')}</Text>
              <Text style={styles.linkChevron}>›</Text>
            </TouchableOpacity>

            <View style={styles.divider} />

            {/*
              Language + privacy share one row.

              Language takes the flexible share because it renders a VALUE whose
              width varies by locale ("System default" vs "한국어"); privacy is a
              fixed label and is sized to its content. Both keep the 48dp floor —
              shrinking a control to fit a row is exactly how touch targets get
              lost.
            */}
            <View style={styles.compactRow}>
              <TouchableOpacity
                style={styles.languageBtn}
                onPress={() => setLangOpen(true)}
                accessibilityRole="button"
                accessibilityLabel={`${t('settings.language')}: ${currentLanguageLabel}`}
                testID="settings-language-btn"
              >
                <Text style={styles.compactLabel}>{t('settings.language')}</Text>
                <Text style={styles.compactValue} numberOfLines={1}>
                  {currentLanguageLabel}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.privacyBtn}
                onPress={openPrivacy}
                accessibilityRole="link"
                accessibilityLabel={t('settings.privacy')}
                testID="settings-privacy"
              >
                <Text style={styles.privacyText} numberOfLines={1}>
                  {t('settings.privacy')}
                </Text>
                <Text style={styles.linkChevron}>↗</Text>
              </TouchableOpacity>
            </View>
          </>
        )}

        <Text style={styles.footer}>Onyx Moon LLC</Text>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(4,10,20,0.62)',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0F172A',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingHorizontal: 22,
    paddingTop: 18,
    borderTopWidth: 1,
    borderColor: 'rgba(148,163,184,0.25)',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 14,
  },
  headerTitle: {
    color: '#F8FAFC',
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 2.5,
  },
  closeBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: 'rgba(148,163,184,0.15)',
  },
  closeBtnText: { color: '#94A3B8', fontSize: 15, fontWeight: '800' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    gap: 16,
  },
  rowLabelWrap: { flex: 1 },
  rowLabel: { color: '#E2E8F0', fontSize: 15, fontWeight: '700' },
  rowHint: { color: '#64748B', fontSize: 11, marginTop: 3, lineHeight: 15 },
  divider: {
    height: 1,
    backgroundColor: 'rgba(148,163,184,0.18)',
    marginVertical: 10,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
  },
  linkText: { color: '#22D3EE', fontSize: 14, fontWeight: '700' },
  linkChevron: { color: '#22D3EE', fontSize: 14, fontWeight: '700' },
  /**
   * Language + privacy on one row.
   *
   * `alignItems: 'stretch'` so both children inherit the row height and neither
   * can end up under the touch floor because its text is shorter.
   */
  compactRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    paddingVertical: 6,
  },
  languageBtn: {
    /* Flexible: the VALUE it renders varies in width by locale. */
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: 'rgba(148,163,184,0.10)',
  },
  privacyBtn: {
    /* Content-sized and deliberately smaller — a fixed label, no value. */
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(148,163,184,0.10)',
    maxWidth: '46%',
  },
  compactLabel: {
    color: '#64748B',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  compactValue: {
    color: '#E2E8F0',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 2,
  },
  privacyText: { color: '#22D3EE', fontSize: 12, fontWeight: '700', flexShrink: 1 },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: MIN_TOUCH_TARGET,
    paddingVertical: 8,
  },
  backChevron: { color: '#22D3EE', fontSize: 20, fontWeight: '800' },
  backText: { color: '#22D3EE', fontSize: 14, fontWeight: '700' },
  langHeaderRow: { paddingTop: 4, paddingBottom: 6 },
  /**
   * Hard cap, not a flex share. The sheet has no fixed height, so a flexible
   * list would simply grow to eleven rows and shove the footer off the bottom
   * of a short screen.
   */
  langList: { maxHeight: 320 },
  langListContent: { paddingBottom: 2 },
  langRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
    marginBottom: 4,
    backgroundColor: 'rgba(148,163,184,0.08)',
  },
  langRowActive: {
    backgroundColor: 'rgba(34,211,238,0.14)',
    borderWidth: 1,
    borderColor: 'rgba(34,211,238,0.55)',
  },
  langText: { color: '#E2E8F0', fontSize: 14, fontWeight: '600' },
  langTextActive: { color: '#22D3EE', fontWeight: '800' },
  langCheck: { color: '#22D3EE', fontSize: 14, fontWeight: '900' },
  footer: {
    color: '#334155',
    fontSize: 10,
    textAlign: 'center',
    marginTop: 6,
    letterSpacing: 1,
  },
});
