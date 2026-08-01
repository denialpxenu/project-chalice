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
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  useSettingsStore,
  PRIVACY_POLICY_URL,
} from '../state/settingsStore';
import { useGameStore } from '../state/store';
import { getQualityProfile } from '../render/quality';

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
};

export function SettingsMenu({ visible, onClose }: SettingsMenuProps) {
  const insets = useSafeAreaInsets();
  const quality = useSettingsStore((s) => s.quality);
  const soundEnabled = useSettingsStore((s) => s.soundEnabled);
  const setQuality = useSettingsStore((s) => s.setQuality);
  const toggleSound = useSettingsStore((s) => s.toggleSound);
  const applyBodyCap = useGameStore((s) => s.applyBodyCap);

  const reducedGraphics = quality === 'low';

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
        accessibilityLabel="Close settings"
      />

      <View style={[styles.sheet, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.header}>
          <Text style={styles.headerTitle}>SETTINGS</Text>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityLabel="Close settings"
          >
            <Text style={styles.closeBtnText}>✕</Text>
          </TouchableOpacity>
        </View>

        {/* Graphics */}
        <View style={styles.row}>
          <View style={styles.rowLabelWrap}>
            <Text style={styles.rowLabel}>Reduce graphics</Text>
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
            accessibilityLabel="Reduce graphics"
          />
        </View>

        {/* Sound */}
        <View style={styles.row}>
          <View style={styles.rowLabelWrap}>
            <Text style={styles.rowLabel}>Sound</Text>
            <Text style={styles.rowHint}>Marble drop and level effects.</Text>
          </View>
          <Switch
            value={soundEnabled}
            onValueChange={() => toggleSound()}
            trackColor={{ false: '#334155', true: '#0E7490' }}
            thumbColor={soundEnabled ? '#22D3EE' : '#94A3B8'}
            accessibilityLabel="Sound"
          />
        </View>

        <View style={styles.divider} />

        {/* Privacy policy */}
        <TouchableOpacity
          style={styles.linkRow}
          onPress={openPrivacy}
          accessibilityRole="link"
          accessibilityLabel="Privacy policy"
        >
          <Text style={styles.linkText}>Privacy policy</Text>
          <Text style={styles.linkChevron}>↗</Text>
        </TouchableOpacity>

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
  footer: {
    color: '#334155',
    fontSize: 10,
    textAlign: 'center',
    marginTop: 6,
    letterSpacing: 1,
  },
});
