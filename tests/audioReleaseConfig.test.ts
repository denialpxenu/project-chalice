import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..');
const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

describe('1.1.2 audio release configuration', () => {
  it('declares the 1.1.2 native runtime in both release manifests', () => {
    expect(app.expo.version).toBe('1.1.2');
    expect(pkg.version).toBe('1.1.2');
  });

  it('includes expo-audio without requesting microphone permission', () => {
    expect(pkg.dependencies['expo-audio']).toMatch(/^~1\.1\.1$/);
    expect(app.expo.plugins).toContainEqual(['expo-audio', { recordAudioAndroid: false }]);
  });
});
