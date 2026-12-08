import {
  AppLanguage,
  CadCurvePrimitive,
  CurveMeasurementMeta,
  NormalizedPoint,
  PdfVectorSegment,
} from '../types/scalemeter';
import {
  ComputedCurveMetrics,
  computeArcFromThreePoints,
  isotropicDistance,
} from './geometry';

const TWO_PI = Math.PI * 2;

export interface RadialCadPrimitiveHit {
  kind: 'ARC' | 'CIRCLE';
  curveIndex: number;
  primitive: CadCurvePrimitive;
  center: NormalizedPoint;
  radiusIso: number;
  rxNorm: number;
  ryNorm: number;
  arcLengthIso: number;
  areaIso?: number;
  sweepDeg: number;
  chordIso: number;
  startAngle: number;
  endAngle: number;
  snapPoint: NormalizedPoint;
  points: NormalizedPoint[];
  distIso: number;
  distPx?: number;
  layerIndex?: number;
}

export interface FindRadialPrimitiveOptions {
  aspectRatio: number;
  hiddenLayerIndices?: ReadonlySet<number>;
  maxDistIso?: number;
  pageWidthScreenPx?: number;
  pageHeightScreenPx?: number;
  snapTolerancePx?: number;
}

function normalizeAngle0To2Pi(a: number): number {
  const n = a % TWO_PI;
  return n < 0 ? n + TWO_PI : n;
}

function isAngleInsideCcwSector(
  angle: number,
  startAngle: number,
  sweepRad: number,
  tolRad = 0.04
): boolean {
  if (sweepRad >= TWO_PI - 1e-4) return true;
  const delta = normalizeAngle0To2Pi(angle - startAngle);
  return delta <= sweepRad + tolRad || delta >= TWO_PI - tolRad;
}

export function sampleRadialCadPrimitivePoints(
  primitive: CadCurvePrimitive,
  steps = 32
): {
  points: NormalizedPoint[];
  sweepRad: number;
  sweepDeg: number;
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  midPoint: NormalizedPoint;
} {
  if (primitive.kind === 'CIRCLE') {
    const pts: NormalizedPoint[] = [];
    const count = Math.max(24, steps);
    for (let i = 0; i < count; i++) {
      const a = (TWO_PI * i) / count;
      pts.push({
        x: Math.max(0, Math.min(1, primitive.cx + Math.cos(a) * primitive.rx)),
        y: Math.max(0, Math.min(1, primitive.cy - Math.sin(a) * primitive.ry)),
      });
    }
    return {
      points: pts,
      sweepRad: TWO_PI,
      sweepDeg: 360,
      startPoint: pts[0],
      endPoint: pts[0],
      midPoint: pts[Math.floor(pts.length / 2)],
    };
  }

  let sweep = normalizeAngle0To2Pi(primitive.endAngle - primitive.startAngle);
  if (sweep < 1e-4) sweep = TWO_PI;
  const count = Math.max(12, Math.round((steps * sweep) / TWO_PI));
  const pts: NormalizedPoint[] = [];
  for (let i = 0; i <= count; i++) {
    const a = primitive.startAngle + (sweep * i) / count;
    pts.push({
      x: Math.max(0, Math.min(1, primitive.cx + Math.cos(a) * primitive.rx)),
      y: Math.max(0, Math.min(1, primitive.cy - Math.sin(a) * primitive.ry)),
    });
  }
  return {
    points: pts,
    sweepRad: sweep,
    sweepDeg: Math.round((sweep * 1800) / Math.PI) / 10,
    startPoint: pts[0],
    endPoint: pts[pts.length - 1],
    midPoint: pts[Math.floor(pts.length / 2)],
  };
}

/**
 * Finds the nearest visible CAD CIRCLE or ARC primitive near the cursor for radial measurement.
 * Supports hovering near the arc/circle perimeter OR near a circle's center point.
 */
export function findNearestRadialPrimitive(
  cursorNorm: NormalizedPoint,
  curvePrimitives: CadCurvePrimitive[] | undefined,
  options: FindRadialPrimitiveOptions
): RadialCadPrimitiveHit | null {
  if (!curvePrimitives || curvePrimitives.length === 0) return null;
  const aspect = Math.max(0.1, options.aspectRatio || 1);
  const wPx = options.pageWidthScreenPx;
  const hPx = options.pageHeightScreenPx;
  const hasScreen = Boolean(wPx && hPx && wPx > 0 && hPx > 0);
  const maxDistIso =
    options.maxDistIso ??
    (hasScreen && options.snapTolerancePx ? options.snapTolerancePx / hPx! : 0.018);

  let best: RadialCadPrimitiveHit | null = null;
  let bestScore = Infinity;

  for (let idx = 0; idx < curvePrimitives.length; idx++) {
    const prim = curvePrimitives[idx];
    if (
      options.hiddenLayerIndices &&
      prim.layerIndex !== undefined &&
      options.hiddenLayerIndices.has(prim.layerIndex)
    ) {
      continue;
    }

    const rIso = (prim.rx * aspect + prim.ry) * 0.5;
    if (!Number.isFinite(rIso) || rIso < 0.0012 || rIso > 1.5) continue;

    const sampled = sampleRadialCadPrimitivePoints(prim, prim.kind === 'CIRCLE' ? 36 : 32);
    const center: NormalizedPoint = { x: prim.cx, y: prim.cy };
    const dxCenterIso = (cursorNorm.x - prim.cx) * aspect;
    const dyCenterIso = cursorNorm.y - prim.cy;
    const distToCenterIso = Math.hypot(dxCenterIso, dyCenterIso);
    const radialAngle = Math.atan2(-dyCenterIso, dxCenterIso);
    const radialRimPt: NormalizedPoint = {
      x: Math.max(0, Math.min(1, prim.cx + Math.cos(radialAngle) * prim.rx)),
      y: Math.max(0, Math.min(1, prim.cy - Math.sin(radialAngle) * prim.ry)),
    };

    let snapPoint = sampled.midPoint;
    let distIso = Infinity;

    if (prim.kind === 'CIRCLE') {
      snapPoint = radialRimPt;
      const distRimIso = Math.abs(distToCenterIso - rIso);
      const centerSnapThresholdIso = hasScreen
        ? Math.min(rIso * 0.45, 10 / Math.max(1, hPx!))
        : Math.min(rIso * 0.45, 0.008);
      // Allow clicking either the circle rim OR right on the circle center crosshair
      distIso =
        distToCenterIso <= centerSnapThresholdIso
          ? distToCenterIso * 0.95
          : distRimIso;
    } else {
      const candidates: NormalizedPoint[] = [
        sampled.startPoint,
        sampled.endPoint,
        sampled.midPoint,
        ...sampled.points,
      ];
      if (isAngleInsideCcwSector(radialAngle, prim.startAngle, sampled.sweepRad, 0.06)) {
        candidates.push(radialRimPt);
      }
      for (const cand of candidates) {
        const d = isotropicDistance(cursorNorm, cand, aspect);
        if (d < distIso) {
          distIso = d;
          snapPoint = cand;
        }
      }
    }

    let distPx: number | undefined;
    if (hasScreen) {
      const distCenterPx = Math.hypot(
        (cursorNorm.x - center.x) * wPx!,
        (cursorNorm.y - center.y) * hPx!
      );
      const rimPx = Math.hypot(
        (cursorNorm.x - snapPoint.x) * wPx!,
        (cursorNorm.y - snapPoint.y) * hPx!
      );
      distPx =
        prim.kind === 'CIRCLE' && distCenterPx <= 10
          ? distCenterPx
          : rimPx;
      if (options.snapTolerancePx && distPx > options.snapTolerancePx && distIso > maxDistIso) {
        continue;
      }
    } else if (distIso > maxDistIso) {
      continue;
    }

    if (distIso > maxDistIso && (!distPx || !options.snapTolerancePx || distPx > options.snapTolerancePx)) {
      continue;
    }

    // Prefer perimeter hits & clean CAD shapes
    const score = distIso + rIso * 0.015;
    if (score < bestScore) {
      bestScore = score;
      const arcLengthIso =
        prim.kind === 'CIRCLE' ? TWO_PI * rIso : rIso * sampled.sweepRad;
      const areaIso = prim.kind === 'CIRCLE' ? Math.PI * rIso * rIso : undefined;
      const chordIso =
        prim.kind === 'CIRCLE'
          ? 0
          : isotropicDistance(sampled.startPoint, sampled.endPoint, aspect);

      best = {
        kind: prim.kind,
        curveIndex: idx,
        primitive: prim,
        center,
        radiusIso: rIso,
        rxNorm: prim.rx,
        ryNorm: prim.ry,
        arcLengthIso,
        areaIso,
        sweepDeg: sampled.sweepDeg,
        chordIso,
        startAngle: prim.startAngle,
        endAngle: prim.endAngle,
        snapPoint,
        points: sampled.points,
        distIso,
        distPx,
        layerIndex: prim.layerIndex,
      };
    }
  }

  return best;
}

export interface RadialCurveCommitPayload {
  points: NormalizedPoint[];
  curveMeta: CurveMeasurementMeta;
  label: string;
}

export function buildCadRadialMeasurementPayload(
  hit: RadialCadPrimitiveHit,
  layerLabel = ''
): RadialCurveCommitPayload {
  const curveMeta: CurveMeasurementMeta = {
    kind: hit.kind,
    closed: hit.kind === 'CIRCLE',
    lengthIso: hit.arcLengthIso,
    radiusIso: hit.radiusIso,
    ...(hit.areaIso !== undefined ? { areaIso: hit.areaIso } : {}),
    sweepDeg: hit.sweepDeg,
    chordIso: hit.chordIso,
    center: hit.center,
  };
  return {
    points: hit.points.map((p) => ({ ...p })),
    curveMeta,
    label: layerLabel,
  };
}

/**
 * Builds a 3-point circular arc CURVE measurement.
 * Intentionally keeps `curveMeta.lengthIso` undefined so vertex-handle drags automatically
 * recompute radius, sweep, arc length, and center via `computeCurveMeasurementMetrics`.
 */
export function buildThreePointArcMeasurementPayload(
  p1: NormalizedPoint,
  pointOnArc: NormalizedPoint,
  p2: NormalizedPoint,
  aspectRatio: number
): RadialCurveCommitPayload {
  const arc = computeArcFromThreePoints(p1, pointOnArc, p2, aspectRatio);
  const curveMeta: CurveMeasurementMeta = {
    kind: 'ARC',
    closed: false,
    ...(arc.valid && arc.centerNorm ? { center: arc.centerNorm } : {}),
  };
  return {
    points: [{ ...p1 }, { ...pointOnArc }, { ...p2 }],
    curveMeta,
    label: '',
  };
}

export function formatRadialMeasurementBadgeLines(
  metrics: ComputedCurveMetrics,
  options?: {
    title?: string;
    compact?: boolean;
    closed?: boolean;
    language?: AppLanguage;
  }
): string[] {
  const ar = options?.language === 'ar';
  const rawTitle = options?.title?.trim() ?? '';
  const isOpenArc = !options?.closed;

  if (isOpenArc) {
    const elbowWord = ar ? 'كوع' : 'Elbow';
    const degText =
      metrics.sweepDeg !== undefined && Number.isFinite(metrics.sweepDeg)
        ? `${metrics.sweepDeg.toFixed(1)}°`
        : '';
    const hasElbowWord = /elbow|كوع/i.test(rawTitle);
    const headerTitle = rawTitle
      ? hasElbowWord
        ? rawTitle
        : `${rawTitle} · ${elbowWord}${degText ? ` ${degText}` : ''}`
      : `${elbowWord}${degText ? ` ${degText}` : ''}`;

    const effHeelR = metrics.heelRadiusText ?? metrics.radiusText;
    const effHeelL = metrics.heelLengthText ?? metrics.lengthText;

    if (options?.compact) {
      if (effHeelR) {
        return [headerTitle, `Heel R ${effHeelR} · Heel L ${effHeelL}`];
      }
      return [headerTitle, `Heel L ${effHeelL}`];
    }

    const detailParts: string[] = [];
    if (effHeelR) detailParts.push(`Heel R ${effHeelR}`);
    detailParts.push(`Heel L ${effHeelL}`);
    if (metrics.radiusText && metrics.heelRadiusText && metrics.radiusText !== metrics.heelRadiusText) {
      detailParts.push(`CL R ${metrics.radiusText}`);
    }
    if (metrics.chordText && metrics.radiusText) {
      detailParts.push(`C ${metrics.chordText}`);
    }
    return [headerTitle, detailParts.join(' · ')];
  }

  const lines: string[] = [];
  if (rawTitle) {
    lines.push(rawTitle);
  }

  if (options?.compact) {
    if (metrics.radiusText) {
      lines.push(`R ${metrics.radiusText}`);
    } else {
      lines.push(`L ${metrics.lengthText}`);
    }
    return lines;
  }

  const radialParts: string[] = [];
  if (metrics.radiusText) radialParts.push(`R ${metrics.radiusText}`);
  if (metrics.diameterText) radialParts.push(`Ø ${metrics.diameterText}`);
  if (radialParts.length > 0) {
    lines.push(radialParts.join(' · '));
  }

  const arcParts: string[] = [`L ${metrics.lengthText}`];
  if (options?.closed && metrics.areaText) {
    arcParts.push(metrics.areaText);
  } else if (metrics.sweepDeg !== undefined && Number.isFinite(metrics.sweepDeg)) {
    arcParts.push(`${metrics.sweepDeg.toFixed(1)}°`);
  }
  if (!options?.closed && metrics.chordText && metrics.radiusText) {
    arcParts.push(`C ${metrics.chordText}`);
  }
  lines.push(arcParts.join(' · '));
  return lines;
}

export type SmartTwoPointArcMode = 'AUTO_2PT' | 'ELBOW_90' | 'HALF_180';

export interface SmartTwoPointArcResult {
  valid: boolean;
  points: [NormalizedPoint, NormalizedPoint, NormalizedPoint];
  centerNorm?: NormalizedPoint;
  radiusIso?: number;
  sweepDeg: number;
  source: 'CAD_ARC' | 'VECTOR_CHAIN' | 'TANGENT_CORNER' | 'ELBOW_90' | 'HALF_180';
  side: 1 | -1;
}

export interface SolveSmartTwoPointArcOptions {
  aspectRatio: number;
  mode?: SmartTwoPointArcMode;
  side?: 1 | -1;
  curvePrimitives?: CadCurvePrimitive[];
  vectorSegments?: PdfVectorSegment[];
  hiddenLayerIndices?: ReadonlySet<number>;
}

function isoDistPt(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function detectSideRelativeToChord(
  p1: NormalizedPoint,
  mid: NormalizedPoint,
  p2: NormalizedPoint,
  aspect: number
): 1 | -1 {
  const dx = (p2.x - p1.x) * aspect;
  const dy = p2.y - p1.y;
  const mx = (mid.x - p1.x) * aspect;
  const my = mid.y - p1.y;
  const cross = dx * my - dy * mx;
  return cross >= 0 ? 1 : -1;
}

/**
 * Builds a circular arc from endpoint `p1` to endpoint `p2` with exact sweep angle (e.g. 90° elbow or 180° half-circle).
 */
export function buildTwoPointArcBySweep(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  sweepDeg: number,
  side: 1 | -1,
  aspectRatio: number
): {
  valid: boolean;
  points: [NormalizedPoint, NormalizedPoint, NormalizedPoint];
  centerNorm?: NormalizedPoint;
  radiusIso?: number;
  sweepDeg: number;
} {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const clampedSweep = Math.max(5, Math.min(350, sweepDeg));
  const p1Iso = { x: p1.x * aspect, y: p1.y };
  const p2Iso = { x: p2.x * aspect, y: p2.y };
  const dx = p2Iso.x - p1Iso.x;
  const dy = p2Iso.y - p1Iso.y;
  const chord = Math.hypot(dx, dy);
  if (!Number.isFinite(chord) || chord < 1e-6) {
    return { valid: false, points: [p1, p1, p2], sweepDeg: 0 };
  }
  const ux = dx / chord;
  const uy = dy / chord;
  const nx = -uy * side;
  const ny = ux * side;
  const midIso = { x: (p1Iso.x + p2Iso.x) * 0.5, y: (p1Iso.y + p2Iso.y) * 0.5 };
  const thetaRad = (clampedSweep * Math.PI) / 180;
  const sagitta = chord * 0.5 * Math.tan(thetaRad / 4);
  const bulgeIso = { x: midIso.x + nx * sagitta, y: midIso.y + ny * sagitta };
  const pointOnArc: NormalizedPoint = { x: bulgeIso.x / aspect, y: bulgeIso.y };
  const arc = computeArcFromThreePoints(p1, pointOnArc, p2, aspect);
  return {
    valid: arc.valid,
    points: [p1, pointOnArc, p2],
    centerNorm: arc.centerNorm ?? undefined,
    radiusIso: arc.radiusIso,
    sweepDeg: arc.valid ? arc.sweepDeg : clampedSweep,
  };
}

function tryMatchCadArcBetweenTips(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  curvePrimitives: CadCurvePrimitive[] | undefined,
  hiddenLayerIndices: ReadonlySet<number> | undefined,
  aspect: number,
  chordIso: number
): SmartTwoPointArcResult | null {
  if (!curvePrimitives || curvePrimitives.length === 0) return null;
  const endpointTol = Math.max(0.014, Math.min(0.045, chordIso * 0.16));
  let bestErr = Infinity;
  let bestResult: SmartTwoPointArcResult | null = null;

  for (const prim of curvePrimitives) {
    if (
      hiddenLayerIndices &&
      prim.layerIndex !== undefined &&
      hiddenLayerIndices.has(prim.layerIndex)
    ) {
      continue;
    }
    if (prim.kind !== 'ARC') continue;
    const sampled = sampleRadialCadPrimitivePoints(prim, 24);
    const fwdErr =
      isotropicDistance(p1, sampled.startPoint, aspect) +
      isotropicDistance(p2, sampled.endPoint, aspect);
    const revErr =
      isotropicDistance(p1, sampled.endPoint, aspect) +
      isotropicDistance(p2, sampled.startPoint, aspect);
    const isFwd =
      isotropicDistance(p1, sampled.startPoint, aspect) <= endpointTol &&
      isotropicDistance(p2, sampled.endPoint, aspect) <= endpointTol;
    const isRev =
      isotropicDistance(p1, sampled.endPoint, aspect) <= endpointTol &&
      isotropicDistance(p2, sampled.startPoint, aspect) <= endpointTol;

    if (!isFwd && !isRev) continue;
    const err = isFwd && (!isRev || fwdErr <= revErr) ? fwdErr : revErr;
    if (err >= bestErr) continue;

    const snapStart = isFwd ? sampled.startPoint : sampled.endPoint;
    const snapEnd = isFwd ? sampled.endPoint : sampled.startPoint;
    const arc = computeArcFromThreePoints(snapStart, sampled.midPoint, snapEnd, aspect);
    if (!arc.valid) continue;
    bestErr = err;
    bestResult = {
      valid: true,
      points: [snapStart, sampled.midPoint, snapEnd],
      centerNorm: arc.centerNorm ?? undefined,
      radiusIso: arc.radiusIso,
      sweepDeg: arc.sweepDeg,
      source: 'CAD_ARC',
      side: detectSideRelativeToChord(snapStart, sampled.midPoint, snapEnd, aspect),
    };
  }

  return bestResult;
}

function tryMatchVectorCurvedChainBetweenTips(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  vectorSegments: PdfVectorSegment[] | undefined,
  hiddenLayerIndices: ReadonlySet<number> | undefined,
  aspect: number,
  chordIso: number
): SmartTwoPointArcResult | null {
  if (!vectorSegments || vectorSegments.length < 3) return null;
  const endpointTol = Math.max(0.016, Math.min(0.045, chordIso * 0.16));
  const gapTol = Math.max(0.005, chordIso * 0.035);
  const padY = Math.max(0.03, chordIso * 0.78);
  const padX = padY / aspect;
  const minX = Math.min(p1.x, p2.x) - padX;
  const maxX = Math.max(p1.x, p2.x) + padX;
  const minY = Math.min(p1.y, p2.y) - padY;
  const maxY = Math.max(p1.y, p2.y) + padY;

  const shortSegs: Array<{
    p1: NormalizedPoint;
    p2: NormalizedPoint;
    i1: { x: number; y: number };
    i2: { x: number; y: number };
  }> = [];

  for (const s of vectorSegments) {
    if (
      hiddenLayerIndices &&
      s.layerIndex !== undefined &&
      hiddenLayerIndices.has(s.layerIndex)
    ) {
      continue;
    }
    const mx = (s.p1.x + s.p2.x) * 0.5;
    const my = (s.p1.y + s.p2.y) * 0.5;
    if (mx < minX || mx > maxX || my < minY || my > maxY) continue;
    const i1 = { x: s.p1.x * aspect, y: s.p1.y };
    const i2 = { x: s.p2.x * aspect, y: s.p2.y };
    const len = isoDistPt(i1, i2);
    if (len >= 1e-4 && len <= chordIso * 0.48) {
      shortSegs.push({ p1: s.p1, p2: s.p2, i1, i2 });
    }
  }

  if (shortSegs.length < 3 || shortSegs.length > 800) return null;

  const p1Iso = { x: p1.x * aspect, y: p1.y };
  const p2Iso = { x: p2.x * aspect, y: p2.y };

  // Seed chains from short segments starting near p1
  const seeds: Array<{ segIdx: number; startAtP1: boolean; d: number }> = [];
  for (let i = 0; i < shortSegs.length; i++) {
    const d1 = isoDistPt(p1Iso, shortSegs[i].i1);
    const d2 = isoDistPt(p1Iso, shortSegs[i].i2);
    if (d1 <= endpointTol) seeds.push({ segIdx: i, startAtP1: true, d: d1 });
    if (d2 <= endpointTol) seeds.push({ segIdx: i, startAtP1: false, d: d2 });
  }
  seeds.sort((a, b) => a.d - b.d);

  for (const seed of seeds.slice(0, 6)) {
    const used = new Set<number>([seed.segIdx]);
    const chainVerts: NormalizedPoint[] = seed.startAtP1
      ? [shortSegs[seed.segIdx].p1, shortSegs[seed.segIdx].p2]
      : [shortSegs[seed.segIdx].p2, shortSegs[seed.segIdx].p1];

    let reachedP2 = false;
    let bestP2Idx = -1;
    let bestP2Dist = Infinity;
    for (let step = 0; step < 64; step++) {
      const tip = chainVerts[chainVerts.length - 1];
      const tipIso = { x: tip.x * aspect, y: tip.y };
      const dToP2 = isoDistPt(tipIso, p2Iso);
      if (chainVerts.length >= 4 && dToP2 <= endpointTol) {
        if (dToP2 < bestP2Dist) {
          bestP2Dist = dToP2;
          bestP2Idx = chainVerts.length - 1;
        }
        if (dToP2 <= gapTol) {
          reachedP2 = true;
          break;
        }
      }

      let bestNext = -1;
      let bestNextFromP1 = true;
      let bestDist = gapTol;
      for (let j = 0; j < shortSegs.length; j++) {
        if (used.has(j)) continue;
        const d1 = isoDistPt(tipIso, shortSegs[j].i1);
        if (d1 < bestDist) {
          bestDist = d1;
          bestNext = j;
          bestNextFromP1 = true;
        }
        const d2 = isoDistPt(tipIso, shortSegs[j].i2);
        if (d2 < bestDist) {
          bestDist = d2;
          bestNext = j;
          bestNextFromP1 = false;
        }
      }
      if (bestNext < 0) break;
      const nextPt = bestNextFromP1 ? shortSegs[bestNext].p2 : shortSegs[bestNext].p1;
      const nextDToP2 = isoDistPt({ x: nextPt.x * aspect, y: nextPt.y }, p2Iso);
      // Stop if we were already inside endpointTol and the next step moves further away from p2
      if (bestP2Idx >= 0 && nextDToP2 > bestP2Dist + 1e-4) {
        reachedP2 = true;
        break;
      }
      used.add(bestNext);
      chainVerts.push(nextPt);
    }

    if (bestP2Idx >= 3) {
      reachedP2 = true;
      chainVerts.length = bestP2Idx + 1;
    } else if (!reachedP2 && chainVerts.length >= 4) {
      const last = chainVerts[chainVerts.length - 1];
      if (isoDistPt({ x: last.x * aspect, y: last.y }, p2Iso) <= endpointTol) {
        reachedP2 = true;
      }
    }
    if (!reachedP2 || chainVerts.length < 4) continue;

    const startSnap = chainVerts[0];
    const endSnap = chainVerts[chainVerts.length - 1];
    const midPt = chainVerts[Math.floor(chainVerts.length / 2)];
    const arc = computeArcFromThreePoints(startSnap, midPt, endSnap, aspect);
    if (!arc.valid || !arc.centerNorm || arc.sweepDeg < 18 || arc.sweepDeg > 205) continue;

    const maxResidual = Math.max(0.006, chordIso * 0.055);
    let maxErr = 0;
    for (const v of chainVerts) {
      const d = Math.abs(isotropicDistance(v, arc.centerNorm, aspect) - arc.radiusIso);
      if (d > maxErr) maxErr = d;
    }
    if (maxErr <= maxResidual) {
      return {
        valid: true,
        points: [startSnap, midPt, endSnap],
        centerNorm: arc.centerNorm,
        radiusIso: arc.radiusIso,
        sweepDeg: arc.sweepDeg,
        source: 'VECTOR_CHAIN',
        side: detectSideRelativeToChord(startSnap, midPt, endSnap, aspect),
      };
    }
  }

  return null;
}

function tryMatchTangentCornerBetweenTips(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  vectorSegments: PdfVectorSegment[] | undefined,
  hiddenLayerIndices: ReadonlySet<number> | undefined,
  aspect: number,
  chordIso: number
): SmartTwoPointArcResult | null {
  if (!vectorSegments || vectorSegments.length < 2) return null;
  const endpointTol = Math.max(0.014, Math.min(0.04, chordIso * 0.14));
  const minLegLen = Math.max(0.008, chordIso * 0.12);
  const p1Iso = { x: p1.x * aspect, y: p1.y };
  const p2Iso = { x: p2.x * aspect, y: p2.y };

  interface LegRay {
    dir: { x: number; y: number };
    dist: number;
  }
  const legs1: LegRay[] = [];
  const legs2: LegRay[] = [];

  for (const s of vectorSegments) {
    if (
      hiddenLayerIndices &&
      s.layerIndex !== undefined &&
      hiddenLayerIndices.has(s.layerIndex)
    ) {
      continue;
    }
    const i1 = { x: s.p1.x * aspect, y: s.p1.y };
    const i2 = { x: s.p2.x * aspect, y: s.p2.y };
    const len = isoDistPt(i1, i2);
    if (len < minLegLen) continue;

    const d1ToI1 = isoDistPt(p1Iso, i1);
    const d1ToI2 = isoDistPt(p1Iso, i2);
    if (d1ToI1 <= endpointTol || d1ToI2 <= endpointTol) {
      const far = d1ToI1 <= d1ToI2 ? i2 : i1;
      const near = d1ToI1 <= d1ToI2 ? i1 : i2;
      // Vector pointing out of leg into elbow corner
      const vx = (near.x - far.x) / len;
      const vy = (near.y - far.y) / len;
      legs1.push({ dir: { x: vx, y: vy }, dist: Math.min(d1ToI1, d1ToI2) });
    }

    const d2ToI1 = isoDistPt(p2Iso, i1);
    const d2ToI2 = isoDistPt(p2Iso, i2);
    if (d2ToI1 <= endpointTol || d2ToI2 <= endpointTol) {
      const far = d2ToI1 <= d2ToI2 ? i2 : i1;
      const near = d2ToI1 <= d2ToI2 ? i1 : i2;
      const vx = (near.x - far.x) / len;
      const vy = (near.y - far.y) / len;
      legs2.push({ dir: { x: vx, y: vy }, dist: Math.min(d2ToI1, d2ToI2) });
    }
  }

  if (legs1.length === 0 || legs2.length === 0) return null;
  legs1.sort((a, b) => a.dist - b.dist);
  legs2.sort((a, b) => a.dist - b.dist);

  for (const l1 of legs1.slice(0, 4)) {
    for (const l2 of legs2.slice(0, 4)) {
      const det = l1.dir.x * l2.dir.y - l1.dir.y * l2.dir.x;
      if (Math.abs(det) < 0.25) continue; // nearly parallel
      const rx = p2Iso.x - p1Iso.x;
      const ry = p2Iso.y - p1Iso.y;
      const t1 = (rx * l2.dir.y - ry * l2.dir.x) / det;
      const s2 = (rx * l1.dir.y - ry * l1.dir.x) / det;
      // Rays P1 + t1*l1 and P2 + s2*l2 must both meet ahead into the external elbow corner
      if (t1 <= chordIso * 0.15 || s2 <= chordIso * 0.15) continue;
      const cornerIso = { x: p1Iso.x + t1 * l1.dir.x, y: p1Iso.y + t1 * l1.dir.y };
      const dot = Math.max(-1, Math.min(1, l1.dir.x * l2.dir.x + l1.dir.y * l2.dir.y));
      const interiorAngle = (Math.acos(dot) * 180) / Math.PI;
      const turnDeg = 180 - interiorAngle;
      if (turnDeg < 20 || turnDeg > 160) continue;

      const snapSweep = Math.abs(turnDeg - 90) <= 6 ? 90 : Math.round(turnDeg);
      const side = detectSideRelativeToChord(
        p1,
        { x: cornerIso.x / aspect, y: cornerIso.y },
        p2,
        aspect
      );
      const built = buildTwoPointArcBySweep(p1, p2, snapSweep, side, aspect);
      if (built.valid) {
        return {
          ...built,
          source: 'TANGENT_CORNER',
          side,
        };
      }
    }
  }

  return null;
}

/**
 * Smart 2-point arc solver when the user places Tip 1 (`p1`) and Tip 2 (`p2`):
 * - In `AUTO_2PT`, attempts CAD `ARC` endpoint match -> PDF/vector curved chain fit -> tangent leg corner -> 90° quarter-circle heel.
 * - In `ELBOW_90`, fits an exact 90° quarter-circle elbow arc (`R = chord / sqrt(2)`).
 * - In `HALF_180`, fits an exact 180° half-circle (`R = chord / 2`, diameter `p1-p2`).
 */
export function solveSmartTwoPointArc(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  options: SolveSmartTwoPointArcOptions
): SmartTwoPointArcResult {
  const aspect = Math.max(0.1, options.aspectRatio || 1);
  const mode = options.mode ?? 'AUTO_2PT';
  const side: 1 | -1 = options.side === -1 ? -1 : 1;
  const chordIso = isotropicDistance(p1, p2, aspect);

  if (!Number.isFinite(chordIso) || chordIso < 1e-5) {
    return {
      valid: false,
      points: [p1, p1, p2],
      sweepDeg: 0,
      source: mode === 'HALF_180' ? 'HALF_180' : 'ELBOW_90',
      side,
    };
  }

  if (mode === 'AUTO_2PT') {
    const cadMatch = tryMatchCadArcBetweenTips(
      p1,
      p2,
      options.curvePrimitives,
      options.hiddenLayerIndices,
      aspect,
      chordIso
    );
    if (cadMatch) return cadMatch;

    const chainMatch = tryMatchVectorCurvedChainBetweenTips(
      p1,
      p2,
      options.vectorSegments,
      options.hiddenLayerIndices,
      aspect,
      chordIso
    );
    if (chainMatch) return chainMatch;

    const cornerMatch = tryMatchTangentCornerBetweenTips(
      p1,
      p2,
      options.vectorSegments,
      options.hiddenLayerIndices,
      aspect,
      chordIso
    );
    if (cornerMatch) return cornerMatch;
  }

  const targetSweep = mode === 'HALF_180' ? 180 : 90;
  const built = buildTwoPointArcBySweep(p1, p2, targetSweep, side, aspect);
  return {
    ...built,
    source: mode === 'HALF_180' ? 'HALF_180' : 'ELBOW_90',
    side,
  };
}

export function buildSmartTwoPointArcPayload(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  options: SolveSmartTwoPointArcOptions
): RadialCurveCommitPayload {
  const res = solveSmartTwoPointArc(p1, p2, options);
  const [s, m, e] = res.points;
  return buildThreePointArcMeasurementPayload(s, m, e, options.aspectRatio);
}

/**
 * Transforms an existing CURVE measurement between Tip 1 and Tip 2:
 * - `'FLIP'`: reflects the arc bulge across the chord (`p1-p2`).
 * - `'SET_90'`: converts to an exact 90° elbow quarter-circle between `p1` and `p2`.
 * - `'SET_180'`: converts to an exact 180° half-circle (`Ø = |p1-p2|`).
 * - `'SET_360'`: converts to a full closed circle (`Ø = |p1-p2|`, diameter `p1-p2`).
 */
export function transformCurveMeasurementGeometry(
  points: NormalizedPoint[],
  curveMeta: CurveMeasurementMeta | undefined,
  action: 'FLIP' | 'SET_90' | 'SET_180' | 'SET_360',
  aspectRatio: number
): { points: NormalizedPoint[]; curveMeta: CurveMeasurementMeta } | null {
  if (points.length < 2) return null;
  const aspect = Math.max(0.1, aspectRatio || 1);
  const p1 = points[0];
  const p2 = points.length === 3 && !curveMeta?.closed ? points[2] : points[points.length - 1];
  const currentMid = points.length >= 3 ? points[Math.floor(points.length / 2)] : p2;
  const currentSide: 1 | -1 =
    points.length >= 3 && !curveMeta?.closed
      ? detectSideRelativeToChord(p1, currentMid, p2, aspect)
      : 1;

  if (action === 'SET_360') {
    const chordIso = isotropicDistance(p1, p2, aspect);
    if (chordIso < 1e-5) return null;
    const radiusIso = chordIso * 0.5;
    const cx = (p1.x + p2.x) * 0.5;
    const cy = (p1.y + p2.y) * 0.5;
    const rx = radiusIso / aspect;
    const ry = radiusIso;
    const circlePts: NormalizedPoint[] = [];
    const count = 36;
    for (let i = 0; i < count; i++) {
      const a = (TWO_PI * i) / count;
      circlePts.push({
        x: Math.max(0, Math.min(1, cx + Math.cos(a) * rx)),
        y: Math.max(0, Math.min(1, cy - Math.sin(a) * ry)),
      });
    }
    return {
      points: circlePts,
      curveMeta: {
        kind: 'CIRCLE',
        closed: true,
        center: { x: cx, y: cy },
        radiusIso,
        lengthIso: TWO_PI * radiusIso,
        areaIso: Math.PI * radiusIso * radiusIso,
        sweepDeg: 360,
        chordIso: 0,
      },
    };
  }

  // If currently a closed circle without preserved endpoints, infer horizontal diameter endpoints
  const startPt =
    curveMeta?.closed && curveMeta.center && curveMeta.radiusIso
      ? {
          x: Math.max(0, Math.min(1, curveMeta.center.x - curveMeta.radiusIso / aspect)),
          y: curveMeta.center.y,
        }
      : p1;
  const endPt =
    curveMeta?.closed && curveMeta.center && curveMeta.radiusIso
      ? {
          x: Math.max(0, Math.min(1, curveMeta.center.x + curveMeta.radiusIso / aspect)),
          y: curveMeta.center.y,
        }
      : p2;

  if (action === 'FLIP') {
    if (curveMeta?.closed || points.length !== 3) return null;
    const dx = (endPt.x - startPt.x) * aspect;
    const dy = endPt.y - startPt.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq < 1e-10) return null;
    const mx = (points[1].x - startPt.x) * aspect;
    const my = points[1].y - startPt.y;
    const proj = (mx * dx + my * dy) / lenSq;
    const footX = startPt.x * aspect + proj * dx;
    const footY = startPt.y + proj * dy;
    const flippedMid: NormalizedPoint = {
      x: (2 * footX - points[1].x * aspect) / aspect,
      y: 2 * footY - points[1].y,
    };
    const arc = computeArcFromThreePoints(startPt, flippedMid, endPt, aspect);
    return {
      points: [startPt, flippedMid, endPt],
      curveMeta: {
        kind: 'ARC',
        closed: false,
        ...(arc.valid && arc.centerNorm ? { center: arc.centerNorm } : {}),
      },
    };
  }

  const targetSweep = action === 'SET_90' ? 90 : 180;
  const built = buildTwoPointArcBySweep(startPt, endPt, targetSweep, currentSide, aspect);
  if (!built.valid) return null;
  return {
    points: built.points,
    curveMeta: {
      kind: 'ARC',
      closed: false,
      ...(built.centerNorm ? { center: built.centerNorm } : {}),
    },
  };
}

