import {
  CadDiffAlignment,
  CadDiffViewMode,
  CadGpuBlockInstances,
} from '../types/scalemeter';
import { DwgScene, iterateDwgBlockInstanceSegments } from './dwgEngine';

export interface CadDiffSceneResult {
  baseLabel: string;
  revisionLabel: string;
  addedCount: number;
  removedCount: number;
  unchangedCount: number;
  alignMode: CadDiffAlignment;
  buildBuffers: (viewMode: CadDiffViewMode) => {
    lineCoords: Float32Array;
    lineColors: Uint8Array;
    lineDashes: Float32Array;
    lineVertexCount: number;
    fillCoords: Float32Array;
    fillColors: Uint8Array;
    fillVertexCount: number;
    blockInstances: CadGpuBlockInstances | null;
  };
}

interface FlatSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
  g: number;
  b: number;
  a: number;
  dashCycle: number;
  dashRatio: number;
}

const ADDED_RGBA: [number, number, number, number] = [52, 211, 153, 245]; // #34D399
const REMOVED_RGBA: [number, number, number, number] = [251, 113, 133, 245]; // #FB7185
const UNCHANGED_RGBA: [number, number, number, number] = [100, 116, 139, 130]; // #64748B dimmed

function collectSceneSegmentsInTargetNorm(
  scene: DwgScene,
  targetScene: DwgScene,
  alignMode: CadDiffAlignment,
  hiddenLayers?: ReadonlySet<number>
): FlatSegment[] {
  const out: FlatSegment[] = [];
  const sameBounds =
    alignMode === 'BOUNDS' ||
    (Math.abs(scene.paddedBounds.minX - targetScene.paddedBounds.minX) < 1e-6 &&
      Math.abs(scene.paddedBounds.maxX - targetScene.paddedBounds.maxX) < 1e-6 &&
      Math.abs(scene.paddedBounds.minY - targetScene.paddedBounds.minY) < 1e-6 &&
      Math.abs(scene.paddedBounds.maxY - targetScene.paddedBounds.maxY) < 1e-6);

  const srcPb = scene.paddedBounds;
  const dstPb = targetScene.paddedBounds;
  const dstInvW = 1 / Math.max(1e-9, dstPb.width);
  const dstInvH = 1 / Math.max(1e-9, dstPb.height);
  const dashScale = sameBounds
    ? 1
    : Math.max(srcPb.width, srcPb.height) / Math.max(1e-9, Math.max(dstPb.width, dstPb.height));

  const mapNorm = (nx: number, ny: number): [number, number] => {
    if (sameBounds) return [nx, ny];
    const wx = srcPb.minX + nx * srcPb.width;
    const wy = srcPb.maxY - ny * srcPb.height;
    return [(wx - dstPb.minX) * dstInvW, (dstPb.maxY - wy) * dstInvH];
  };

  const lineSegCount = Math.floor(scene.gpuLineVertexCount / 2);
  const dashes = scene.gpuLineDashes;
  const layers = scene.gpuLineLayers;
  for (let s = 0; s < lineSegCount; s++) {
    if (hiddenLayers && layers && hiddenLayers.has(layers[s])) continue;
    const pOff = s * 4;
    const [x1, y1] = mapNorm(scene.gpuLineCoords[pOff], scene.gpuLineCoords[pOff + 1]);
    const [x2, y2] = mapNorm(scene.gpuLineCoords[pOff + 2], scene.gpuLineCoords[pOff + 3]);
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
      continue;
    }
    if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) continue;
    const cOff = s * 8;
    const dc = dashes && dashes.length > s * 2 + 1 ? dashes[s * 2] * dashScale : 0;
    const dr = dashes && dashes.length > s * 2 + 1 ? dashes[s * 2 + 1] : 1;
    out.push({
      x1,
      y1,
      x2,
      y2,
      r: scene.gpuLineColors[cOff],
      g: scene.gpuLineColors[cOff + 1],
      b: scene.gpuLineColors[cOff + 2],
      a: scene.gpuLineColors[cOff + 3],
      dashCycle: dc,
      dashRatio: dr,
    });
  }

  if (scene.blockInstances && scene.blockInstances.instanceCount > 0) {
    iterateDwgBlockInstanceSegments(
      scene.blockInstances,
      (lx1, ly1, lx2, ly2, layerIdx, hex, dc, dr) => {
        if (hiddenLayers?.has(layerIdx)) return;
        const [x1, y1] = mapNorm(lx1, ly1);
        const [x2, y2] = mapNorm(lx2, ly2);
        if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
          return;
        }
        if (Math.hypot(x2 - x1, y2 - y1) < 1e-6) return;
        const cleaned = hex.replace('#', '');
        const r = Number.parseInt(cleaned.slice(0, 2), 16) || 0;
        const g = Number.parseInt(cleaned.slice(2, 4), 16) || 0;
        const b = Number.parseInt(cleaned.slice(4, 6), 16) || 0;
        out.push({
          x1,
          y1,
          x2,
          y2,
          r,
          g,
          b,
          a: 255,
          dashCycle: dc * dashScale,
          dashRatio: dr,
        });
      }
    );
  }

  return out;
}

function quantizeSegmentKey(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  qStep: number,
  dxOff = 0,
  dyOff = 0
): string {
  const ax = Math.round(x1 / qStep) + dxOff;
  const ay = Math.round(y1 / qStep) + dyOff;
  const bx = Math.round(x2 / qStep) + dxOff;
  const by = Math.round(y2 / qStep) + dyOff;
  // Canonical endpoint order
  if (ax < bx || (ax === bx && ay <= by)) {
    return `${ax},${ay}:${bx},${by}`;
  }
  return `${bx},${by}:${ax},${ay}`;
}

function packSegmentsToGpu(
  entries: Array<{ seg: FlatSegment; colorOverride?: [number, number, number, number] }>
): {
  lineCoords: Float32Array;
  lineColors: Uint8Array;
  lineDashes: Float32Array;
  lineVertexCount: number;
} {
  const count = entries.length;
  const lineCoords = new Float32Array(count * 4);
  const lineColors = new Uint8Array(count * 8);
  const lineDashes = new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    const { seg, colorOverride } = entries[i];
    const pOff = i * 4;
    lineCoords[pOff] = seg.x1;
    lineCoords[pOff + 1] = seg.y1;
    lineCoords[pOff + 2] = seg.x2;
    lineCoords[pOff + 3] = seg.y2;

    const r = colorOverride ? colorOverride[0] : seg.r;
    const g = colorOverride ? colorOverride[1] : seg.g;
    const b = colorOverride ? colorOverride[2] : seg.b;
    const a = colorOverride ? colorOverride[3] : seg.a;
    const cOff = i * 8;
    lineColors[cOff] = r;
    lineColors[cOff + 1] = g;
    lineColors[cOff + 2] = b;
    lineColors[cOff + 3] = a;
    lineColors[cOff + 4] = r;
    lineColors[cOff + 5] = g;
    lineColors[cOff + 6] = b;
    lineColors[cOff + 7] = a;

    const dOff = i * 2;
    lineDashes[dOff] = seg.dashCycle;
    lineDashes[dOff + 1] = seg.dashRatio;
  }

  return {
    lineCoords,
    lineColors,
    lineDashes,
    lineVertexCount: count * 2,
  };
}

/**
 * Compares two DWG/DXF scenes in O(N) via spatial endpoint quantization into Added / Removed / Unchanged
 * segments and builds instant WebGL2 buffers for OVERLAY / BASE / REVISION views.
 */
export function computeDwgDiff(
  baseScene: DwgScene,
  revisionScene: DwgScene,
  alignMode: CadDiffAlignment = 'WORLD',
  baseLabel = 'Base',
  revisionLabel = 'Revision',
  baseHiddenLayers?: ReadonlySet<number>
): CadDiffSceneResult {
  const baseSegs = collectSceneSegmentsInTargetNorm(baseScene, baseScene, 'BOUNDS', baseHiddenLayers);
  const revSegs = collectSceneSegmentsInTargetNorm(revisionScene, baseScene, alignMode);

  const qStep = 0.0022;
  const revExactBuckets = new Map<string, number[]>();
  for (let i = 0; i < revSegs.length; i++) {
    const s = revSegs[i];
    const key = quantizeSegmentKey(s.x1, s.y1, s.x2, s.y2, qStep);
    let bucket = revExactBuckets.get(key);
    if (!bucket) {
      bucket = [];
      revExactBuckets.set(key, bucket);
    }
    bucket.push(i);
  }

  const revMatched = new Uint8Array(revSegs.length);
  const unchangedSegs: FlatSegment[] = [];
  const removedSegs: FlatSegment[] = [];
  const addedSegs: FlatSegment[] = [];

  const tolDist = 0.0032;
  const checkSegPairMatch = (a: FlatSegment, b: FlatSegment): boolean => {
    const dFwd = Math.max(
      Math.hypot(a.x1 - b.x1, a.y1 - b.y1),
      Math.hypot(a.x2 - b.x2, a.y2 - b.y2)
    );
    if (dFwd <= tolDist) return true;
    const dRev = Math.max(
      Math.hypot(a.x1 - b.x2, a.y1 - b.y2),
      Math.hypot(a.x2 - b.x1, a.y2 - b.y1)
    );
    return dRev <= tolDist;
  };

  for (let i = 0; i < baseSegs.length; i++) {
    const bs = baseSegs[i];
    let matchedRevIdx = -1;
    // Check 3x3 quantized neighborhood around endpoint pair
    for (let dx = -1; dx <= 1 && matchedRevIdx < 0; dx++) {
      for (let dy = -1; dy <= 1 && matchedRevIdx < 0; dy++) {
        const key = quantizeSegmentKey(bs.x1, bs.y1, bs.x2, bs.y2, qStep, dx, dy);
        const candidates = revExactBuckets.get(key);
        if (!candidates) continue;
        for (let k = 0; k < candidates.length; k++) {
          const rIdx = candidates[k];
          if (revMatched[rIdx]) continue;
          if (checkSegPairMatch(bs, revSegs[rIdx])) {
            matchedRevIdx = rIdx;
            break;
          }
        }
      }
    }

    if (matchedRevIdx >= 0) {
      revMatched[matchedRevIdx] = 1;
      unchangedSegs.push(bs);
    } else {
      removedSegs.push(bs);
    }
  }

  for (let i = 0; i < revSegs.length; i++) {
    if (!revMatched[i]) {
      addedSegs.push(revSegs[i]);
    }
  }

  // Pre-build cached buffers per viewMode for instant 0ms toggling
  const cachedBuffers = new Map<
    CadDiffViewMode,
    ReturnType<CadDiffSceneResult['buildBuffers']>
  >();

  const buildBuffers = (viewMode: CadDiffViewMode) => {
    const existing = cachedBuffers.get(viewMode);
    if (existing) return existing;

    let packed: {
      lineCoords: Float32Array;
      lineColors: Uint8Array;
      lineDashes: Float32Array;
      lineVertexCount: number;
    };

    if (viewMode === 'BASE') {
      packed = packSegmentsToGpu(baseSegs.map((seg) => ({ seg })));
    } else if (viewMode === 'REVISION') {
      packed = packSegmentsToGpu(revSegs.map((seg) => ({ seg })));
    } else {
      // Draw unchanged dimmed underneath, then removed & added vividly on top
      const entries: Array<{ seg: FlatSegment; colorOverride?: [number, number, number, number] }> =
        [];
      for (const seg of unchangedSegs) entries.push({ seg, colorOverride: UNCHANGED_RGBA });
      for (const seg of removedSegs) entries.push({ seg, colorOverride: REMOVED_RGBA });
      for (const seg of addedSegs) entries.push({ seg, colorOverride: ADDED_RGBA });
      packed = packSegmentsToGpu(entries);
    }

    const res = {
      ...packed,
      fillCoords: new Float32Array(0),
      fillColors: new Uint8Array(0),
      fillVertexCount: 0,
      blockInstances: null,
    };
    cachedBuffers.set(viewMode, res);
    return res;
  };

  return {
    baseLabel,
    revisionLabel,
    addedCount: addedSegs.length,
    removedCount: removedSegs.length,
    unchangedCount: unchangedSegs.length,
    alignMode,
    buildBuffers,
  };
}
