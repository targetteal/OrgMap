import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MAP_STYLE, mapStyleChoices, mapStyleRanges, normalizeMapStyle, normalizeMapStyleSetting, sameMapStyle } from '../../../packages/contracts/map-style';
import { mapStylePresets, mapStyleSections, presetStyle } from './catalog';
import { circleFill, depthStroke, motionFactor, roleFill, strokeColor, texturedAt } from './pack-decor';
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
test('a style saved by the first version keeps drawing the same map', () => {
  const v1 = { version: 1, fill: 'alternate', border: 'ticks', texture: 'dots', vacant: 'tint', people: 'ring', circleNames: 'pill', nameWeight: 'bold', legend: 'corner', motion: 'calm', borderWeight: 1.5, textureStrength: 0.4 };
  const style = normalizeMapStyle(v1);
  for (const [key, value] of Object.entries(v1)) assert.equal((style as Record<string, unknown>)[key], value, key);
  for (const key of Object.keys(DEFAULT_MAP_STYLE).filter(key => !(key in v1))) assert.equal((style as Record<string, unknown>)[key], (DEFAULT_MAP_STYLE as Record<string, unknown>)[key], key);
  assert.equal(roleFill(style, 2), undefined, 'roles stay white');
  assert.equal(strokeColor(style), undefined, 'outline keeps the map line');
  assert.equal(depthStroke(style, 4), 1);
  assert.equal(texturedAt(style, 0), true);
});
test('the default pack options reproduce the layout as it was', async () => {
  const { packedNodes } = await import('../model');
  const nodes = [
    { nodeId: 'r', entityId: 'cr', kind: 'CIRCLE', parentNodeId: null, name: 'Raiz', version: 1 },
    ...[1, 2, 3].map(i => ({ nodeId: 'c' + i, entityId: 'cc' + i, kind: 'CIRCLE', parentNodeId: 'r', name: 'C' + i, version: 1 })),
    ...[1, 2, 3, 4, 5, 6, 7].map(i => ({ nodeId: 'p' + i, entityId: 'rp' + i, kind: 'ROLE', parentNodeId: 'c' + (1 + i % 3), name: 'P' + i, version: 1 })),
  ] as never[];
  const before = packedNodes(nodes), after = packedNodes(nodes, { spacing: 1, nameSpace: 1 });
  for (let i = 0; i < before.length; i++) for (const key of ['x', 'y', 'r', 'band'] as const) assert.ok(Math.abs(before[i][key] - after[i][key]) < 1e-9, key);
  const weighted = packedNodes(nodes, { rolePeople: id => id === 'rp1' ? 4 : 0 });
  const r = (id: string) => weighted.find(n => n.entityId === id)!.r;
  assert.ok(r('rp1') > r('rp4'), 'a role with more people is larger');
});
test('lowering the color strength washes circles toward white and keeps names legible', () => {
  const style = normalizeMapStyle({ fillStrength: 0.3 });
  assert.match(circleFill(style, 1), /color-mix\(in srgb, var\(--mare-map-level-2\) 30%, var\(--mare-surface\)\)/);
  const palette: MapPalette = { ink: '#183237', stroke: '#5f8f93', surface: '#ffffff', levels: ['#eef5f5', '#dcebeb', '#c5dddd', '#a9cccc', '#8dbaba'] };
  assert.ok(nameContrast(style, palette, [0, 1, 2]) >= nameContrast(DEFAULT_MAP_STYLE, palette, [0, 1, 2]));
  for (const texture of mapStyleChoices.texture) assert.ok(guardStyle({ ...DEFAULT_MAP_STYLE, texture, textureStrength: 1 }, palette, [0, 1, 2, 3, 4]).legibility!.ratio >= MIN_CONTRAST, texture);
});
test('the count line never touches the name or the circle contents, at any zoom', async () => {
  const { arcName, boxName, placeCaption } = await import('./circle-caption');
  const width = (text: string) => text.length * .6;
  const texts = ['6 papéis · 2 círculos · 9 pessoas', '6 papéis · 2 círculos', '6 papéis'];
  let placed = 0;
  for (const r of [20, 60, 140, 300]) for (const scale of [.5, 1, 2, 4, 8]) for (const nameFont of [.06, .1, .13].map(k => Math.min(18 / scale, r * k))) for (const nameEm of [4, 12, 22]) {
    const circle = { x: 0, y: 0, r, band: r * .26 };
    const shapes = [arcName(circle, nameFont, scale, nameEm), boxName(-r + r * .26 * .62 - nameFont * .65, -r + r * .26 * .62 + nameFont * .65)];
    for (const name of shapes) {
      const caption = placeCaption(circle, name, texts, width, scale);
      if (!caption) continue;
      placed++;
      const half = width(caption.text) * caption.font / 2, top = caption.y - caption.font * .69, bottom = caption.y + caption.font * .69;
      assert.ok(bottom <= name.top(half) || top >= name.bottom(half), `overlaps the name (r=${r}, zoom=${scale})`);
      assert.ok(bottom <= circle.y - circle.r + circle.band, `reaches the contents (r=${r}, zoom=${scale})`);
      assert.ok(caption.font * scale >= 7.5, 'never smaller than the readable floor');
    }
  }
  assert.ok(placed > 40, 'large circles do show the count: ' + placed);
});
test('count lines drop parts that are zero and shorten before giving up', async () => {
  const { tallyTexts } = await import('./circle-caption');
  const nouns = { roles: ['papel', 'papéis'], circles: ['círculo', 'círculos'], people: ['pessoa', 'pessoas'] } as const;
  assert.deepEqual(tallyTexts({ roles: 1, circles: 0, people: 3 }, ['roles', 'circles', 'people'], nouns as never), ['1 papel · 3 pessoas', '1 papel']);
  assert.deepEqual(tallyTexts({ roles: 0, circles: 0, people: 0 }, ['roles'], nouns as never), []);
});
test('faces get their own room at the bottom of inner circles', async () => {
  const { packedNodes } = await import('../model');
  const nodes = [
    { nodeId: 'r', entityId: 'cr', kind: 'CIRCLE', parentNodeId: null, name: 'Raiz', version: 1 },
    { nodeId: 'c', entityId: 'cc', kind: 'CIRCLE', parentNodeId: 'r', name: 'C', version: 1 },
    ...[1, 2, 3, 4, 5].map(i => ({ nodeId: 'p' + i, entityId: 'rp' + i, kind: 'ROLE', parentNodeId: 'c', name: 'P' + i, version: 1 })),
  ] as never[];
  const placed = packedNodes(nodes, { footer: .16 });
  const circle = placed.find(n => n.nodeId === 'c')!;
  for (const role of placed.filter(n => n.kind === 'ROLE')) {
    assert.ok(role.y + role.r <= circle.y + circle.r * (1 - .16) + 1e-6, 'roles stay above the faces');
    assert.ok(role.y - role.r >= circle.y - circle.r + circle.band - 1e-6, 'and below the name');
  }
});
