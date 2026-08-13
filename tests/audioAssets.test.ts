import fs from 'fs';
import path from 'path';

const ROOT = path.resolve(__dirname, '..');
const ASSET_DIR = path.join(ROOT, 'assets', 'audio');
const RECIPE = path.join(ROOT, 'scripts', 'generate_audio_assets.py');

const readAscii = (file: string, start: number, length: number) =>
  fs.readFileSync(file).subarray(start, start + length).toString('ascii');

describe('bundled audio assets', () => {
  it.each(['drop.wav', 'level-complete.wav'])('%s is a mono 44.1 kHz 16-bit PCM WAV', (name) => {
    const file = path.join(ASSET_DIR, name);
    const bytes = fs.readFileSync(file);
    expect(readAscii(file, 0, 4)).toBe('RIFF');
    expect(readAscii(file, 8, 4)).toBe('WAVE');
    expect(bytes.readUInt16LE(20)).toBe(1);
    expect(bytes.readUInt16LE(22)).toBe(1);
    expect(bytes.readUInt32LE(24)).toBe(44_100);
    expect(bytes.readUInt16LE(34)).toBe(16);
    expect(readAscii(file, 36, 4)).toBe('data');
    expect(bytes.readUInt32LE(40)).toBe(bytes.length - 44);
  });

  it('keeps a committed deterministic recipe for the shipped binaries', () => {
    const source = fs.readFileSync(RECIPE, 'utf8');
    expect(source).toContain('"drop.wav"');
    expect(source).toContain('"level-complete.wav"');
    expect(source).toContain('RATE = 44_100');
  });
});
