import { CadLayerInfo, NormalizedPoint, PdfVectorSegment } from '../types/scalemeter';
import { isLikelyDuctLayer } from './hvacDuctTakeoff';
import { pointToSegmentDistancePx } from './geometry';

export interface NearestDuctLayerHit {
  layerIndex: number;
  layerName: string;
  color?: string;
  distPx: number;
}

/**
 * Detects the nearest CAD layer at a given normalized canvas point from visible/candidate segments.
 * Used by the DUCT tool "Pick Layer from Drawing" mode so users can click on any duct line
 * to instantly restrict snapping & tracing to that specific duct layer.
 */
export function findNearestDuctLayerAtPoint(
  rawNorm: NormalizedPoint,
  segments: readonly PdfVectorSegment[],
  dwgLayers: readonly CadLayerInfo[],
  pageWidthPx: number,
  pageHeightPx: number,
  tolerancePx = 28
): NearestDuctLayerHit | null {
  if (segments.length === 0 || dwgLayers.length === 0) return null;
  const rawX = rawNorm.x * pageWidthPx;
  const rawY = rawNorm.y * pageHeightPx;
  let bestDist = tolerancePx;
  let bestHit: NearestDuctLayerHit | null = null;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.layerIndex === undefined) continue;
    const x1 = seg.p1.x * pageWidthPx;
    const y1 = seg.p1.y * pageHeightPx;
    const x2 = seg.p2.x * pageWidthPx;
    const y2 = seg.p2.y * pageHeightPx;
    const d = pointToSegmentDistancePx(rawX, rawY, x1, y1, x2, y2);
    if (d < bestDist) {
      bestDist = d;
      const layerObj = dwgLayers.find((l) => l.index === seg.layerIndex);
      bestHit = {
        layerIndex: seg.layerIndex,
        layerName: layerObj?.name ?? `Layer ${seg.layerIndex}`,
        color: layerObj?.color,
        distPx: d,
      };
    }
  }

  return bestHit;
}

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
