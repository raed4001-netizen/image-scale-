import { CadLayerInfo } from '../types/scalemeter';
import { isLikelyDuctLayer } from './hvacDuctTakeoff';

/**
 * Computes the effective hidden-layer set used by the DUCT tool for snapping,
 * elbow detection, centerline pairing, and path tracing.
 *
 * When `targetLayerIndices` is `null` or empty (or when no CAD layers exist),
 * this returns `baseHiddenLayerIndices` unchanged ("All Visible").
 * Otherwise, every CAD layer outside `targetLayerIndices` is treated as hidden
 * for DUCT recognition only, while keeping the canvas rendering untouched.
 */
export function computeEffectiveDuctHiddenLayers(
  dwgLayers: CadLayerInfo[],
  baseHiddenLayerIndices: ReadonlySet<number>,
  targetLayerIndices: readonly number[] | null | undefined
): ReadonlySet<number> {
  if (!targetLayerIndices || targetLayerIndices.length === 0 || dwgLayers.length === 0) {
    return baseHiddenLayerIndices;
  }
  const allowed = new Set<number>(targetLayerIndices);
  let hasAnyValidTarget = false;
  for (let i = 0; i < dwgLayers.length; i++) {
    if (allowed.has(dwgLayers[i].index)) {
      hasAnyValidTarget = true;
      break;
    }
  }
  if (!hasAnyValidTarget) {
    return baseHiddenLayerIndices;
  }

  const nextHidden = new Set<number>(baseHiddenLayerIndices);
  for (let i = 0; i < dwgLayers.length; i++) {
    const idx = dwgLayers[i].index;
    if (!allowed.has(idx)) {
      nextHidden.add(idx);
    }
  }
  return nextHidden;
}

/**
 * Picks CAD layer indices likely to contain ductwork (`isLikelyDuctLayer`).
 * Prefers currently visible layers, falling back to all matching layers if all
 * duct layers are currently hidden.
 */
export function pickAutoDuctTargetLayerIndices(
  dwgLayers: CadLayerInfo[],
  baseHiddenLayerIndices: ReadonlySet<number>
): number[] {
  if (dwgLayers.length === 0) return [];
  const visibleMatches = dwgLayers
    .filter((l) => !baseHiddenLayerIndices.has(l.index) && isLikelyDuctLayer(l.name))
    .map((l) => l.index);
  if (visibleMatches.length > 0) {
    return visibleMatches;
  }
  return dwgLayers.filter((l) => isLikelyDuctLayer(l.name)).map((l) => l.index);
}

/**
 * Toggles a single layer index inside the DUCT tool's target-layer selection.
 * Returns `null` ("All Visible") when the last selected layer is turned off.
 */
export function toggleDuctTargetLayerIndex(
  current: readonly number[] | null | undefined,
  layerIndex: number
): number[] | null {
  if (!current || current.length === 0) {
    return [layerIndex];
  }
  if (current.includes(layerIndex)) {
    const next = current.filter((idx) => idx !== layerIndex);
    return next.length > 0 ? next : null;
  }
  return [...current, layerIndex].sort((a, b) => a - b);
}

/**
 * Computes a deterministic cache key for a hidden-layer set so GPU spatial pools
 * can be cached separately per layer filter without cross-contamination.
 */
export function getHiddenLayerSetKey(hiddenSet: ReadonlySet<number>): string {
  if (hiddenSet.size === 0) return '';
  return Array.from(hiddenSet)
    .sort((a, b) => a - b)
    .join(',');
}
