import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEffectiveDuctHiddenLayers,
  findNearestDuctLayerAtPoint,
  getHiddenLayerSetKey,
  pickAutoDuctTargetLayerIndices,
  toggleDuctTargetLayerIndex,
} from './ductLayerFilter';
import type { CadLayerInfo } from '../types/scalemeter';

const SAMPLE_LAYERS: CadLayerInfo[] = [
  { index: 0, name: 'A-WALL', color: '#ffffff', defaultVisible: true, entityCount: 10 },
  { index: 1, name: 'A-FURN', color: '#94a3b8', defaultVisible: true, entityCount: 10 },
  { index: 2, name: 'M-DUCT-SUP', color: '#38bdf8', defaultVisible: true, entityCount: 10 },
  { index: 3, name: 'M-DUCT-RET', color: '#34d399', defaultVisible: true, entityCount: 10 },
  { index: 4, name: 'M-TEXT', color: '#facc15', defaultVisible: true, entityCount: 10 },
];

test('computeEffectiveDuctHiddenLayers returns base set when no target layers selected', () => {
  const baseHidden = new Set<number>([1]);
  assert.equal(computeEffectiveDuctHiddenLayers(SAMPLE_LAYERS, baseHidden, null), baseHidden);
  assert.equal(computeEffectiveDuctHiddenLayers(SAMPLE_LAYERS, baseHidden, []), baseHidden);
});

test('computeEffectiveDuctHiddenLayers hides non-target layers while preserving base hidden layers', () => {
  const baseHidden = new Set<number>([1]);
  const effective = computeEffectiveDuctHiddenLayers(SAMPLE_LAYERS, baseHidden, [2]);
  assert.notEqual(effective, baseHidden);
  assert.equal(effective.has(0), true);
  assert.equal(effective.has(1), true);
  assert.equal(effective.has(2), false);
  assert.equal(effective.has(3), true);
  assert.equal(effective.has(4), true);
});

test('pickAutoDuctTargetLayerIndices detects HVAC duct layers and respects visibility', () => {
  const baseHidden = new Set<number>([2]);
  const picked = pickAutoDuctTargetLayerIndices(SAMPLE_LAYERS, baseHidden);
  assert.deepEqual(picked, [3]);

  const allHidden = new Set<number>([2, 3]);
  const fallbackPicked = pickAutoDuctTargetLayerIndices(SAMPLE_LAYERS, allHidden);
  assert.deepEqual(fallbackPicked, [2, 3]);
});

test('toggleDuctTargetLayerIndex toggles individual layer indices and clears to null when empty', () => {
  assert.deepEqual(toggleDuctTargetLayerIndex(null, 2), [2]);
  assert.deepEqual(toggleDuctTargetLayerIndex([2], 3), [2, 3]);
  assert.deepEqual(toggleDuctTargetLayerIndex([2, 3], 2), [3]);
  assert.equal(toggleDuctTargetLayerIndex([3], 3), null);
});

test('getHiddenLayerSetKey produces sorted deterministic cache keys', () => {
  assert.equal(getHiddenLayerSetKey(new Set()), '');
  assert.equal(getHiddenLayerSetKey(new Set([4, 0, 2])), '0,2,4');
});

test('findNearestDuctLayerAtPoint detects the layer of the closest segment within pixel tolerance', () => {
  const segments = [
    // Wall segment on layer 0 from (100, 100) to (500, 100)
    { p1: { x: 0.1, y: 0.1 }, p2: { x: 0.5, y: 0.1 }, lengthNorm: 0.4, layerIndex: 0 },
    // Duct supply segment on layer 2 from (100, 200) to (500, 200)
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.5, y: 0.2 }, lengthNorm: 0.4, layerIndex: 2 },
  ];

  // Point right near duct supply at y = 0.205 (5px below line on 1000px page)
  const hit = findNearestDuctLayerAtPoint(
    { x: 0.3, y: 0.205 },
    segments,
    SAMPLE_LAYERS,
    1000,
    1000,
    20
  );
  assert.ok(hit);
  assert.equal(hit.layerIndex, 2);
  assert.equal(hit.layerName, 'M-DUCT-SUP');
  assert.ok(hit.distPx < 6);

  // Point far away (> 50px)
  const miss = findNearestDuctLayerAtPoint(
    { x: 0.3, y: 0.6 },
    segments,
    SAMPLE_LAYERS,
    1000,
    1000,
    20
  );
  assert.equal(miss, null);
});
