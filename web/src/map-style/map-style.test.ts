import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MAP_STYLE, mapStyleChoices, mapStyleRanges, normalizeMapStyle, normalizeMapStyleSetting, sameMapStyle } from '../../../packages/contracts/map-style';
import { mapStylePresets, mapStyleSections, presetStyle } from './catalog';
import { circleFill, motionFactor } from './pack-decor';
import { personalMapStyleKey, readPersonalMapStyle, savePersonalMapStyle } from './storage';
import { guardStyle, nameContrast, MIN_CONTRAST, type MapPalette } from './legibility';

test('anything that is not a valid style falls back to the map as it is today', () => {
  for (const value of [undefined, null, 'x', 3, [], {}]) assert.deepEqual(normalizeMapStyle(value), DEFAULT_MAP_STYLE);
  const style = normalizeMapStyle({ fill: 'flat', border: 'glitter', texture: 'dots', borderWeight: 9, textureStrength: 0.333, extra: true });
  assert.equal(style.fill, 'flat');
  assert.equal(style.border, 'line');
  assert.equal(style.texture, 'dots');
  assert.equal(style.borderWeight, mapStyleRanges.borderWeight.max);
  assert.equal(style.textureStrength, 0.35);
  assert.equal('extra' in style, false);
});
test('the organization setting allows personal styles unless it says otherwise', () => {
  assert.equal(normalizeMapStyleSetting(undefined).allowPersonal, true);
  assert.equal(normalizeMapStyleSetting({ allowPersonal: false }).allowPersonal, false);
  assert.deepEqual(normalizeMapStyleSetting({ style: { fill: 'nope' } }).style, DEFAULT_MAP_STYLE);
});
test('the default style draws circles with the same tonal steps as before', () => {
  for (let depth = 0; depth < 8; depth++) assert.equal(circleFill(DEFAULT_MAP_STYLE, depth), `var(--mare-map-level-${Math.min(5, depth + 1)})`);
  assert.equal(motionFactor(DEFAULT_MAP_STYLE), 1);
});
test('every editor option exists in the contract and every choice is offered', () => {
  const offered = new Map<string, Set<string>>();
  for (const section of mapStyleSections) for (const control of section.controls) {
    if (control.kind === 'range') { assert.ok(control.key in mapStyleRanges); continue; }
    offered.set(control.key, new Set(control.options.map(option => String(option.value))));
  }
  for (const [key, values] of Object.entries(mapStyleChoices)) assert.deepEqual([...(offered.get(key) ?? [])].sort(), [...values].sort(), key);
});
test('presets are valid, distinct, and the first one is today\'s map', () => {
  assert.ok(sameMapStyle(presetStyle(mapStylePresets[0]), DEFAULT_MAP_STYLE));
  const styles = mapStylePresets.map(presetStyle);
  for (const style of styles) assert.deepEqual(normalizeMapStyle(style), style);
  for (let i = 0; i < styles.length; i++) for (let j = i + 1; j < styles.length; j++) assert.equal(sameMapStyle(styles[i], styles[j]), false);
});
test('a personal style is scoped to one account and organization', () => {
  const data = new Map<string, string>();
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
  const a = { accountId: 'acc', organizationId: 'org-a' }, b = { accountId: 'acc', organizationId: 'org-b' };
  assert.equal(readPersonalMapStyle(storage, a), null);
  assert.ok(savePersonalMapStyle(storage, a, { ...DEFAULT_MAP_STYLE, texture: 'grain' }));
  assert.equal(readPersonalMapStyle(storage, a)?.texture, 'grain');
  assert.equal(readPersonalMapStyle(storage, b), null);
  data.set(personalMapStyleKey(b), '{broken');
  assert.equal(readPersonalMapStyle(storage, b), null);
  savePersonalMapStyle(storage, a, null);
  assert.equal(readPersonalMapStyle(storage, a), null);
});

const mare: MapPalette = { ink: '#183237', stroke: '#6A969B', levels: ['#DFEEEE', '#C8E0E1', '#B0D2D4', '#96C3C6', '#7EB4B8'] };
const grafite: MapPalette = { ink: '#252B30', stroke: '#8B9890', levels: ['#E6E8EA', '#D6DADE', '#C6CCD2', '#B6BEC6', '#A5AFB9'] };
test('no style can push circle names below AA contrast', () => {
  const deep = [0, 1, 2, 3, 4, 5];
  for (const palette of [mare, grafite]) for (const texture of ['dots', 'lines', 'grain'] as const) for (const weight of ['regular', 'semibold', 'bold'] as const) {
    const wanted = { ...DEFAULT_MAP_STYLE, texture, textureStrength: 1, nameWeight: weight };
    const { style, legibility } = guardStyle(wanted, palette, deep);
    assert.ok(legibility && legibility.ratio >= MIN_CONTRAST, `${texture} ${weight}`);
    assert.ok(nameContrast(style, palette, deep) >= MIN_CONTRAST);
    if (style.textureStrength < 1 || style.texture === 'none') assert.ok(legibility.adjusted.includes('texture'));
  }
});
test('the guard leaves legible styles untouched and reports the default as great', () => {
  const { style, legibility } = guardStyle(DEFAULT_MAP_STYLE, mare, [0, 1, 2]);
  assert.deepEqual(style, DEFAULT_MAP_STYLE);
  assert.equal(legibility?.grade, 'ótima');
  assert.deepEqual(guardStyle(DEFAULT_MAP_STYLE, null, [0]).legibility, null);
  const light = { ...DEFAULT_MAP_STYLE, fill: 'light' as const, texture: 'dots' as const, textureStrength: .3 };
  assert.deepEqual(guardStyle(light, mare, [0, 1, 2, 3]).style, light);
});
