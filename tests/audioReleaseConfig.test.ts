import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..');
const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

describe('1.1.3 Android tester release configuration', () => {
  it('declares the 1.1.3 runtime in both release manifests', () => {
    expect(app.expo.version).toBe('1.1.3');
    expect(pkg.version).toBe('1.1.3');
  });

  it('includes expo-audio without requesting microphone permission', () => {
    expect(pkg.dependencies['expo-audio']).toMatch(/^~1\.1\.1$/);
    expect(app.expo.plugins).toContainEqual(['expo-audio', { recordAudioAndroid: false }]);
  });
});
