import React, { useState } from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChaliceScene } from '@/render/ChaliceScene';
import { getLevelConfig } from '@/game/leveling';

// Version line for OTA verification — shown in HUD.
const OTA_TAG = 'v0.1.0+ota0';

export default function GameScreen() {
  const [level, setLevel] = useState(1);
  const config = getLevelConfig(level);

  return (
    <View style={styles.root}>
      <ChaliceScene config={config} />
      <SafeAreaView style={styles.hud} pointerEvents="box-none">
        <View style={styles.topRow} pointerEvents="box-none">
          <Text style={styles.title}>Chalice</Text>
          <Text style={styles.version}>{OTA_TAG}</Text>
        </View>
        <View style={styles.bottomRow} pointerEvents="box-none">
          <View style={styles.levelPill}>
            <Text style={styles.levelLabel}>LEVEL</Text>
            <Text style={styles.levelValue}>{config.level}</Text>
            <Text style={styles.levelTarget}>· need {config.requiredCount}</Text>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }} pointerEvents="auto">
            <TouchableOpacity
              style={styles.btn}
              onPress={() => setLevel((l) => Math.max(1, l - 1))}
            >
              <Text style={styles.btnText}>−</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.btn}
              onPress={() => setLevel((l) => l + 1)}
            >
              <Text style={styles.btnText}>+</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0B1220' },
  hud: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 24,
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  title: { color: '#F8FAFC', fontSize: 18, fontWeight: '900', letterSpacing: 2 },
  version: { color: '#64748B', fontSize: 11, fontVariant: ['tabular-nums'] },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  levelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(15,23,42,0.85)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  levelLabel: { color: '#94A3B8', fontSize: 10, fontWeight: '800', marginRight: 6, letterSpacing: 1 },
  levelValue: { color: '#F8FAFC', fontSize: 20, fontWeight: '900', marginRight: 6 },
  levelTarget: { color: '#64748B', fontSize: 12 },
  btn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: 'rgba(34,211,238,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#22D3EE',
  },
  btnText: { color: '#22D3EE', fontSize: 24, fontWeight: '900' },
});
