/** Zoom rail bounds and scene safety after removing pinch recognition. */
import * as fs from 'fs';
import * as path from 'path';
import { clampZoom, MIN_ZOOM, MAX_ZOOM } from '../src/render/PinchZoomArea';

const scene = fs.readFileSync(path.join(__dirname, '..', 'src', 'render', 'ChaliceScene.tsx'), 'utf8');
const wrapper = fs.readFileSync(path.join(__dirname, '..', 'src', 'render', 'PinchZoomArea.tsx'), 'utf8');
const screen = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.tsx'), 'utf8');
const codeOnly = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');

describe('HUD zoom rail', () => {
  it('passes through values inside the bounds', () => {
    expect(clampZoom(1)).toBe(1);
    expect(clampZoom(1.5)).toBe(1.5);
  });

  it('clamps to shared bounds', () => {
    expect(clampZoom(0.01)).toBe(MIN_ZOOM);
    expect(clampZoom(99)).toBe(MAX_ZOOM);
  });

  it('uses the shared clamp for both zoom rail buttons', () => {
    expect(screen).toContain('clampZoom(z / ZOOM_STEP)');
    expect(screen).toContain('clampZoom(z * ZOOM_STEP)');
    expect(screen).not.toMatch(/const\s+MIN_ZOOM\s*=|const\s+MAX_ZOOM\s*=/);
  });
});

describe('scene touch safety', () => {
  it('disables OrbitControls two-finger zoom and pan to avoid an unregistered second-pointer crash', () => {
    expect(scene).toMatch(/enableZoom=\{false\}/);
    expect(scene).toMatch(/enablePan=\{false\}/);
    expect(scene).not.toMatch(/enableZoom=\{true\}|enablePan=\{true\}/);
  });

  it('does not restore a pinch recognizer or pinch-to-zoom transform', () => {
    expect(codeOnly(wrapper)).not.toMatch(/Gesture\.Pinch\s*\(|zoomFromPinch/);
  });

  it('keeps the scene wrapper off the HUD and passes zoom directly to the scene', () => {
    expect(screen).toMatch(/<PinchZoomArea[\s\S]*?<ChaliceScene zoom=\{zoom\} \/>[\s\S]*?<\/PinchZoomArea>/);
    expect(screen).toMatch(/<\/PinchZoomArea>[\s\S]*?<View style=\{styles\.zoomRail\}/);
  });

  it('keeps the Android gesture root and non-collapsing scene host', () => {
    const layout = fs.readFileSync(path.join(__dirname, '..', 'app', '_layout.tsx'), 'utf8');
    expect(layout).toContain('GestureHandlerRootView');
    expect(layout).toMatch(/flex:\s*1/);
    expect(wrapper).toContain('collapsable={false}');
  });

  it('composes tap with native touches, not a competing Pan recognizer', () => {
    expect(codeOnly(wrapper)).toMatch(/Gesture\.Simultaneous\(tap,\s*sceneTouches\)/);
    expect(codeOnly(wrapper)).not.toMatch(/Gesture\.Pan\s*\(/);
  });
});
