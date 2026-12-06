import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEffectiveDuctHiddenLayers,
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
