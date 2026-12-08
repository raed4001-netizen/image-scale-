import {
  AppLanguage,
  DuctAttachedSymbol,
  DuctElbowRadiusRef,
  DuctElevationRef,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  HvacSystemCategory,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import { resolveDuctRunOptionGroupName } from './ductOrderGroups';
import {
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import {
  analyzeDuctDraftPath,
  buildSmartDuctMeasurementLabel,
  centerlineToHeelRadiusMm,
  computeElbowArcLengthMm,
  solveArcApexFromRadius,
} from './smartDuctPathEngine';

export interface Vec2Iso {
  x: number;
  y: number;
}

export type DuctTerminalEnd = 'START' | 'END';

export type DuctAnyPointKind = 'START' | 'END' | 'VERTEX' | 'SEGMENT_POINT';

export interface DuctRunTerminal {
  measurement: MeasurementItem;
  end: DuctTerminalEnd;
  point: NormalizedPoint;
  /** Unit vector in isotropic coords pointing outward FROM the straight run INTO the elbow gap. */
  intoElbowDirIso: Vec2Iso;
  /** Unit vector in isotropic coords pointing AWAY from the elbow gap along the straight run. */
  alongRunDirIso: Vec2Iso;
  distIso?: number;
}

export interface DuctRunPointSnap extends DuctRunTerminal {
  pointKind: DuctAnyPointKind;
  vertexIndex?: number;
  segmentIndex: number;
  tRatio?: number;
}

export interface BetweenPointsElbowSolution {
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  apex: NormalizedPoint;
  centerPoint: NormalizedPoint;
  radiusIso: number;
  radiusMm?: number;
  heelRadiusMm?: number;
  throatRadiusMm?: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
  sweepDeg: number;
  arcSamples: NormalizedPoint[];
  bowSide: 1 | -1;
}

export interface DuctTwoPointElbowBridgeCandidate {
  runA: MeasurementItem;
  termA: DuctRunTerminal;
  runB: MeasurementItem;
  termB: DuctRunTerminal;
  solution: BetweenPointsElbowSolution;
  cornerIntersection?: NormalizedPoint;
  gapIso: number;
  cursorDistIso: number;
  score: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function toIso(p: NormalizedPoint, aspect: number): Vec2Iso {
  return { x: p.x * aspect, y: p.y };
}

function fromIso(v: Vec2Iso, aspect: number): NormalizedPoint {
  return {
    x: clamp01(v.x / aspect),
    y: clamp01(v.y),
  };
}

function normalizeVec(v: Vec2Iso): Vec2Iso | null {
  const len = Math.hypot(v.x, v.y);
  if (!Number.isFinite(len) || len < 1e-6) return null;
  return { x: v.x / len, y: v.y / len };
}

function dot(a: Vec2Iso, b: Vec2Iso): number {
  return a.x * b.x + a.y * b.y;
}

function cross(a: Vec2Iso, b: Vec2Iso): number {
  return a.x * b.y - a.y * b.x;
}

function distPointToSegmentIso(
  p: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspect: number
): number {
  const px = p.x * aspect;
  const py = p.y;
  const ax = a.x * aspect;
  const ay = a.y;
  const bx = b.x * aspect;
  const by = b.y;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

export function isSavedDuctMeasurement(m: MeasurementItem): boolean {
  if (m.points.length < 2 || m.clearanceMeta) return false;
  if (m.type !== 'DISTANCE') return false;
  if (m.ductMeta) return true;
  return m.color.trim().toUpperCase() === '#F59E0B';
}

export function computeIncomingDirectionIso(
  fromPt: NormalizedPoint,
  toPt: NormalizedPoint,
  aspectRatio: number
): Vec2Iso | null {
  const aspect = Math.max(0.1, aspectRatio || 1);
  return normalizeVec({
    x: (toPt.x - fromPt.x) * aspect,
    y: toPt.y - fromPt.y,
  });
}

function getTerminalDirectionIso(
  points: NormalizedPoint[],
  end: DuctTerminalEnd,
  aspect: number
): Vec2Iso | null {
  if (points.length < 2) return null;
  const anchor = end === 'START' ? points[0] : points[points.length - 1];
  const anchorIso = toIso(anchor, aspect);
  if (end === 'START') {
    for (let i = 1; i < points.length; i++) {
      const otherIso = toIso(points[i], aspect);
      const d = Math.hypot(anchorIso.x - otherIso.x, anchorIso.y - otherIso.y);
      if (d >= 0.0015 || i === points.length - 1) {
        return normalizeVec({ x: anchorIso.x - otherIso.x, y: anchorIso.y - otherIso.y });
      }
    }
  } else {
    for (let i = points.length - 2; i >= 0; i--) {
      const otherIso = toIso(points[i], aspect);
      const d = Math.hypot(anchorIso.x - otherIso.x, anchorIso.y - otherIso.y);
      if (d >= 0.0015 || i === 0) {
        return normalizeVec({ x: anchorIso.x - otherIso.x, y: anchorIso.y - otherIso.y });
      }
    }
  }
  return null;
}

/**
 * Collects both open terminal endpoints (`START` & `END`) from saved straight/polyline duct runs
 * on the active page so ELBOW_ARC mode can snap directly to either straight duct endpoint.
 */
export function collectDuctRunTerminals(
  measurements: readonly MeasurementItem[],
  aspectRatio: number
): DuctRunTerminal[] {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const terminals: DuctRunTerminal[] = [];

  for (const m of measurements) {
    if (!isSavedDuctMeasurement(m)) continue;
    const pts = m.points;
    const startDir = getTerminalDirectionIso(pts, 'START', aspect);
    if (startDir) {
      terminals.push({
        measurement: m,
        end: 'START',
        point: pts[0],
        intoElbowDirIso: startDir,
        alongRunDirIso: { x: -startDir.x, y: -startDir.y },
      });
    }
    const endDir = getTerminalDirectionIso(pts, 'END', aspect);
    if (endDir) {
      terminals.push({
        measurement: m,
        end: 'END',
        point: pts[pts.length - 1],
        intoElbowDirIso: endDir,
        alongRunDirIso: { x: -endDir.x, y: -endDir.y },
      });
    }
  }

  return terminals;
}

/**
 * Finds the closest saved duct terminal endpoint within `maxSnapPx` (for snapping point 1 / point 2
 * directly onto straight duct endpoints in ELBOW_ARC mode).
 */
export function findDuctRunTerminalSnap(
  probePt: NormalizedPoint,
  measurements: readonly MeasurementItem[],
  options: {
    pageWidthScreenPx: number;
    pageHeightScreenPx: number;
    tolerancePx?: number;
    excludeMeasurementId?: string;
    excludePointIso?: { point: NormalizedPoint; minDistIso: number };
  }
): DuctRunTerminal | null {
  const w = Math.max(1, options.pageWidthScreenPx || 1000);
  const h = Math.max(1, options.pageHeightScreenPx || 1000);
  const aspect = w / h;
  const maxPx = options.tolerancePx ?? 24;
  const terminals = collectDuctRunTerminals(measurements, aspect);

  let best: DuctRunTerminal | null = null;
  let bestPx = maxPx;

  for (const term of terminals) {
    if (options.excludeMeasurementId && term.measurement.id === options.excludeMeasurementId) {
      continue;
    }
    if (options.excludePointIso) {
      const exD = isotropicDistance(term.point, options.excludePointIso.point, aspect);
      if (exD < options.excludePointIso.minDistIso) continue;
    }
    const dxPx = (probePt.x - term.point.x) * w;
    const dyPx = (probePt.y - term.point.y) * h;
    const dPx = Math.hypot(dxPx, dyPx);
    if (dPx < bestPx) {
      bestPx = dPx;
      best = {
        ...term,
        distIso: isotropicDistance(probePt, term.point, aspect),
      };
    }
  }

  return best;
}

function closestPointOnSegmentNorm(
  probePt: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  w: number,
  h: number
): { point: NormalizedPoint; distPx: number; t: number } {
  const px = probePt.x * w;
  const py = probePt.y * h;
  const ax = a.x * w;
  const ay = a.y * h;
  const bx = b.x * w;
  const by = b.y * h;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) {
    return { point: a, distPx: Math.hypot(px - ax, py - ay), t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return {
    point: {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
    },
    distPx: Math.hypot(px - (ax + dx * t), py - (ay + dy * t)),
    t,
  };
}

/**
 * Snaps to ANY point along an existing saved duct run (or optionally any DISTANCE line):
 * - Priority 1: `START` (vertex 0), `END` (vertex n-1), or any intermediate `VERTEX` (1..n-2).
 * - Priority 2: Closest point along any straight or curved (`ELBOW_ARC`) segment (`SEGMENT_POINT`).
 * Allows seamless continuation or mid-run branching from literally any point on an existing line.
 */
export function findDuctRunPointSnap(
  probePt: NormalizedPoint,
  measurements: readonly MeasurementItem[],
  options: {
    pageWidthScreenPx: number;
    pageHeightScreenPx: number;
    tolerancePx?: number;
    segmentTolerancePx?: number;
    excludeMeasurementId?: string;
    excludePointIso?: { point: NormalizedPoint; minDistIso: number };
    includeGenericDistance?: boolean;
  }
): DuctRunPointSnap | null {
  const w = Math.max(1, options.pageWidthScreenPx || 1000);
  const h = Math.max(1, options.pageHeightScreenPx || 1000);
  const aspect = w / h;
  const vertexTolPx = options.tolerancePx ?? 22;
  const segTolPx = options.segmentTolerancePx ?? Math.max(12, Math.round(vertexTolPx * 0.72));

  let bestVertexSnap: DuctRunPointSnap | null = null;
  let bestVertexPx = vertexTolPx;
  let bestSegSnap: DuctRunPointSnap | null = null;
  let bestSegPx = segTolPx;

  for (const m of measurements) {
    if (m.points.length < 2 || m.clearanceMeta || m.type !== 'DISTANCE') continue;
    if (!options.includeGenericDistance && !isSavedDuctMeasurement(m)) continue;
    if (options.excludeMeasurementId && m.id === options.excludeMeasurementId) continue;

    const pts = m.points;
    const segCount = pts.length - 1;

    // Priority 1: Any vertex on the line (START, END, or intermediate VERTEX)
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (options.excludePointIso) {
        const exD = isotropicDistance(p, options.excludePointIso.point, aspect);
        if (exD < options.excludePointIso.minDistIso) continue;
      }
      const dPx = Math.hypot((probePt.x - p.x) * w, (probePt.y - p.y) * h);
      if (dPx >= bestVertexPx) continue;

      const isStart = i === 0;
      const isEnd = i === pts.length - 1;
      const pointKind: DuctAnyPointKind = isStart ? 'START' : isEnd ? 'END' : 'VERTEX';
      const end: DuctTerminalEnd = isStart ? 'START' : 'END';
      let intoElbowDirIso: Vec2Iso | null = null;
      if (isStart) {
        intoElbowDirIso = getTerminalDirectionIso(pts, 'START', aspect);
      } else if (isEnd) {
        intoElbowDirIso = getTerminalDirectionIso(pts, 'END', aspect);
      } else {
        const prevDir = computeIncomingDirectionIso(pts[i - 1], pts[i], aspect);
        if (prevDir) intoElbowDirIso = { x: -prevDir.y, y: prevDir.x };
      }
      const dirSafe = intoElbowDirIso ?? { x: 1, y: 0 };
      const adjSegIdx = isStart ? 0 : Math.max(0, Math.min(segCount - 1, i - 1));
      bestVertexPx = dPx;
      bestVertexSnap = {
        measurement: m,
        pointKind,
        end,
        vertexIndex: i,
        segmentIndex: adjSegIdx,
        point: p,
        intoElbowDirIso: dirSafe,
        alongRunDirIso: { x: -dirSafe.x, y: -dirSafe.y },
        distIso: isotropicDistance(probePt, p, aspect),
      };
    }

    if (bestVertexSnap && bestVertexPx <= Math.min(vertexTolPx * 0.65, 10)) {
      continue;
    }

    // Priority 2: Closest point anywhere along any segment (straight or ELBOW_ARC)
    const curveBySeg = new Map<number, DuctSegmentCurve>();
    if (m.ductMeta?.segmentCurves) {
      for (const c of m.ductMeta.segmentCurves) curveBySeg.set(c.segmentIndex, c);
    } else if (m.segmentCurves) {
      for (const c of m.segmentCurves) curveBySeg.set(c.segmentIndex, c);
    }

    for (let sIdx = 0; sIdx < segCount; sIdx++) {
      const a = pts[sIdx];
      const b = pts[sIdx + 1];
      const curve = curveBySeg.get(sIdx);
      const polyPts =
        curve?.kind === 'ELBOW_ARC' && curve.apex
          ? solveCircularArcFromThreePoints(a, curve.apex, b, aspect).samplePoints(12)
          : [a, b];

      for (let k = 0; k < polyPts.length - 1; k++) {
        const hit = closestPointOnSegmentNorm(probePt, polyPts[k], polyPts[k + 1], w, h);
        if (hit.distPx >= bestSegPx) continue;
        if (options.excludePointIso) {
          const exD = isotropicDistance(hit.point, options.excludePointIso.point, aspect);
          if (exD < options.excludePointIso.minDistIso) continue;
        }
        const tangent = computeIncomingDirectionIso(polyPts[k], polyPts[k + 1], aspect) ?? {
          x: 1,
          y: 0,
        };
        const perp = { x: -tangent.y, y: tangent.x };
        bestSegPx = hit.distPx;
        bestSegSnap = {
          measurement: m,
          pointKind: 'SEGMENT_POINT',
          end: 'END',
          segmentIndex: sIdx,
          tRatio: polyPts.length === 2 ? hit.t : (k + hit.t) / Math.max(1, polyPts.length - 1),
          point: hit.point,
          intoElbowDirIso: perp,
          alongRunDirIso: tangent,
          distIso: isotropicDistance(probePt, hit.point, aspect),
        };
      }
    }
  }

  return bestVertexSnap ?? bestSegSnap;
}

/**
 * Solves a smooth tangent circular elbow (`ELBOW_ARC`) connecting `startPoint` -> `endPoint`
 * using either:
 *  - BOTH incoming & outgoing straight duct directions (`incomingDirIso` + `outgoingDirIso`), or
 *  - A single incoming (or outgoing) straight duct direction passing tangentially through both endpoints.
 * No CAD arc primitive detection required.
 */
export function solveTangentElbowArcFromDirections(input: {
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  aspectRatio: number;
  incomingDirIso?: Vec2Iso | null;
  outgoingDirIso?: Vec2Iso | null;
  calibration?: PageCalibration;
  ductWidthMm?: number;
  lockedCenterlineRadiusMm?: number;
}): BetweenPointsElbowSolution | null {
  const aspect = Math.max(0.1, input.aspectRatio || 1);
  const { startPoint, endPoint, calibration, ductWidthMm, lockedCenterlineRadiusMm } = input;
  const p1Iso = toIso(startPoint, aspect);
  const p2Iso = toIso(endPoint, aspect);

  const dx = p2Iso.x - p1Iso.x;
  const dy = p2Iso.y - p1Iso.y;
  const chordLen = Math.hypot(dx, dy);
  if (!Number.isFinite(chordLen) || chordLen < 0.0008) return null;

  const cHat: Vec2Iso = { x: dx / chordLen, y: dy / chordLen };
  const perp: Vec2Iso = { x: -cHat.y, y: cHat.x };
  const midIso: Vec2Iso = { x: (p1Iso.x + p2Iso.x) * 0.5, y: (p1Iso.y + p2Iso.y) * 0.5 };

  const inDir = input.incomingDirIso ? normalizeVec(input.incomingDirIso) : null;
  const outDir = input.outgoingDirIso ? normalizeVec(input.outgoingDirIso) : null;

  let candidateApex: NormalizedPoint | null = null;
  let bowSide: 1 | -1 = 1;

  if (inDir && outDir) {
    const cosTurn = Math.max(-1, Math.min(1, dot(inDir, outDir)));
    const turnRad = Math.acos(cosTurn);
    const turnDeg = (turnRad * 180) / Math.PI;
    if (turnDeg >= 8 && turnDeg <= 165) {
      // Corner intersection lies in the direction of `inDir` from P1 AND `-outDir` from P2.
      const bowScore = dot(inDir, perp) + dot({ x: -outDir.x, y: -outDir.y }, perp);
      if (Math.abs(bowScore) >= 0.04) {
        bowSide = bowScore >= 0 ? 1 : -1;
        const sagitta = (chordLen * 0.5) * Math.tan(turnRad * 0.25);
        candidateApex = fromIso(
          {
            x: midIso.x + perp.x * bowSide * sagitta,
            y: midIso.y + perp.y * bowSide * sagitta,
          },
          aspect
        );
      }
    }
  }

  const solveSingleTangent = (
    pOriginIso: Vec2Iso,
    tangentUnit: Vec2Iso,
    pTargetIso: Vec2Iso
  ): { apex: NormalizedPoint; bowSign: 1 | -1 } | null => {
    const dVec: Vec2Iso = { x: pTargetIso.x - pOriginIso.x, y: pTargetIso.y - pOriginIso.y };
    const tProj = dot(dVec, tangentUnit);
    const latUnit: Vec2Iso = { x: -tangentUnit.y, y: tangentUnit.x };
    const sLat = dot(dVec, latUnit);
    if (Math.abs(sLat) <= 1e-5 || tProj < -chordLen * 0.06) return null;

    const halfAngle = Math.atan2(Math.abs(sLat), tProj);
    const sweepDegEst = (halfAngle * 2 * 180) / Math.PI;
    if (sweepDegEst < 6 || sweepDegEst > 172) return null;

    const r = (chordLen * chordLen) / (2 * Math.abs(sLat));
    if (!Number.isFinite(r) || r < 0.0005 || r > chordLen * 25) return null;

    const latSign: 1 | -1 = sLat >= 0 ? 1 : -1;
    const centerIso: Vec2Iso = {
      x: pOriginIso.x + latUnit.x * latSign * r,
      y: pOriginIso.y + latUnit.y * latSign * r,
    };
    const r1 = normalizeVec({ x: pOriginIso.x - centerIso.x, y: pOriginIso.y - centerIso.y });
    if (!r1) return null;

    const r1Angle = Math.atan2(r1.y, r1.x);
    const midAngle = r1Angle + latSign * halfAngle;
    const midRad: Vec2Iso = { x: Math.cos(midAngle), y: Math.sin(midAngle) };

    const apexIso: Vec2Iso = {
      x: centerIso.x + midRad.x * r,
      y: centerIso.y + midRad.y * r,
    };
    const signVsChord: 1 | -1 = dot({ x: apexIso.x - midIso.x, y: apexIso.y - midIso.y }, perp) >= 0 ? 1 : -1;
    return { apex: fromIso(apexIso, aspect), bowSign: signVsChord };
  };

  if (!candidateApex && inDir) {
    const single = solveSingleTangent(p1Iso, inDir, p2Iso);
    if (single) {
      candidateApex = single.apex;
      bowSide = single.bowSign;
    }
  } else if (!candidateApex && outDir) {
    const single = solveSingleTangent(p2Iso, { x: -outDir.x, y: -outDir.y }, p1Iso);
    if (single) {
      candidateApex = single.apex;
      bowSide = single.bowSign;
    }
  }

  if (!candidateApex) return null;

  const mmPerH = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  let finalApex = candidateApex;
  if (lockedCenterlineRadiusMm && lockedCenterlineRadiusMm > 0 && mmPerH && mmPerH > 0) {
    finalApex = solveArcApexFromRadius(
      startPoint,
      endPoint,
      lockedCenterlineRadiusMm / mmPerH,
      aspect,
      candidateApex
    );
  }

  const sol = solveCircularArcFromThreePoints(startPoint, finalApex, endPoint, aspect);
  if (sol.isCollinear || sol.sweepDeg < 6 || sol.sweepDeg > 168) return null;

  const sweepDeg = Math.round(sol.sweepDeg);
  const radiusMm =
    lockedCenterlineRadiusMm && lockedCenterlineRadiusMm > 0
      ? Math.round(lockedCenterlineRadiusMm)
      : mmPerH && mmPerH > 0 && sol.radiusIso > 0
        ? Math.round(sol.radiusIso * mmPerH)
        : undefined;
  const effW = ductWidthMm && ductWidthMm > 0 ? ductWidthMm : 400;
  const heelRadiusMm =
    radiusMm && radiusMm > 0 ? centerlineToHeelRadiusMm(radiusMm, effW) : undefined;
  const throatRadiusMm =
    radiusMm && radiusMm > 0 ? Math.max(10, Math.round(radiusMm - effW * 0.5)) : undefined;
  const arcLengthMm =
    (lockedCenterlineRadiusMm && mmPerH && mmPerH > 0
      ? computeElbowArcLengthMm(lockedCenterlineRadiusMm, sweepDeg)
      : mmPerH && mmPerH > 0
        ? Math.round(sol.arcLengthIso * mmPerH)
        : undefined) ?? computeElbowArcLengthMm(radiusMm, sweepDeg);
  const heelArcLengthMm = computeElbowArcLengthMm(heelRadiusMm, sweepDeg);

  return {
    startPoint,
    endPoint,
    apex: sol.midPoint,
    centerPoint: sol.centerNorm,
    radiusIso: sol.radiusIso,
    radiusMm,
    heelRadiusMm,
    throatRadiusMm,
    arcLengthMm,
    heelArcLengthMm,
    sweepDeg,
    arcSamples: sol.samplePoints(16),
    bowSide,
  };
}

function computeCornerIntersectionIso(
  p1: Vec2Iso,
  d1: Vec2Iso,
  p2: Vec2Iso,
  d2Backward: Vec2Iso,
  maxRadiusFromMidIso: number
): Vec2Iso | null {
  const det = cross(d1, d2Backward);
  if (Math.abs(det) < 0.08) return null;
  const dp = { x: p2.x - p1.x, y: p2.y - p1.y };
  const t1 = cross(dp, d2Backward) / det;
  const t2 = cross(dp, d1) / det;
  if (t1 < -maxRadiusFromMidIso * 0.3 || t2 < -maxRadiusFromMidIso * 0.3) return null;
  const ix = p1.x + d1.x * t1;
  const iy = p1.y + d1.y * t1;
  const midX = (p1.x + p2.x) * 0.5;
  const midY = (p1.y + p2.y) * 0.5;
  if (Math.hypot(ix - midX, iy - midY) > maxRadiusFromMidIso) return null;
  return { x: ix, y: iy };
}

/**
 * Detects an elbow gap between two already-captured straight ducts (`MeasurementItem`s) near the
 * cursor, OR locks between `anchorStartPoint` (if Point 1 was already snapped onto a duct end)
 * and the target second duct endpoint.
 */
export function findTwoPointDuctElbowBridge(
  probePt: NormalizedPoint,
  measurements: readonly MeasurementItem[],
  options: {
    aspectRatio: number;
    calibration?: PageCalibration;
    ductWidthMm?: number;
    lockedCenterlineRadiusMm?: number;
    maxCursorDistIso?: number;
    maxGapIso?: number;
    anchorStartPoint?: NormalizedPoint | null;
  }
): DuctTwoPointElbowBridgeCandidate | null {
  const aspect = Math.max(0.1, options.aspectRatio || 1);
  const maxCursorDist = options.maxCursorDistIso ?? 0.04;
  const maxGap = options.maxGapIso ?? (options.anchorStartPoint ? 0.55 : 0.32);
  const terminals = collectDuctRunTerminals(measurements, aspect);
  if (terminals.length < 2) return null;

  let anchoredTermIdx: number | null = null;
  if (options.anchorStartPoint) {
    let bestAnchorD = 0.012;
    for (let i = 0; i < terminals.length; i++) {
      const d = isotropicDistance(options.anchorStartPoint, terminals[i].point, aspect);
      if (d < bestAnchorD) {
        bestAnchorD = d;
        anchoredTermIdx = i;
      }
    }
    if (anchoredTermIdx === null) return null;
  }

  let best: DuctTwoPointElbowBridgeCandidate | null = null;

  const evalPair = (tA: DuctRunTerminal, tB: DuctRunTerminal, isAnchored: boolean) => {
    if (tA.measurement.id === tB.measurement.id) return;
    const gapIso = isotropicDistance(tA.point, tB.point, aspect);
    if (gapIso < 0.0004 || gapIso > maxGap) return;

    const pAIso = toIso(tA.point, aspect);
    const pBIso = toIso(tB.point, aspect);
    const chordVec = normalizeVec({ x: pBIso.x - pAIso.x, y: pBIso.y - pAIso.y });
    if (!chordVec) return;

    // Require BOTH terminals to face into/toward the elbow corner rather than away in opposite outer directions
    const forwardA = dot(chordVec, tA.intoElbowDirIso);
    const forwardB = dot({ x: -chordVec.x, y: -chordVec.y }, tB.intoElbowDirIso);
    if (forwardA < -0.35 || forwardB < -0.35) return;

    const outgoingB = tB.alongRunDirIso;
    const turnCos = Math.max(-1, Math.min(1, dot(tA.intoElbowDirIso, outgoingB)));
    const turnDeg = (Math.acos(turnCos) * 180) / Math.PI;
    if (turnDeg < 8 || turnDeg > 168) return;

    const sol = solveTangentElbowArcFromDirections({
      startPoint: tA.point,
      endPoint: tB.point,
      aspectRatio: aspect,
      incomingDirIso: tA.intoElbowDirIso,
      outgoingDirIso: outgoingB,
      calibration: options.calibration,
      ductWidthMm: options.ductWidthMm,
      lockedCenterlineRadiusMm: options.lockedCenterlineRadiusMm,
    });
    if (!sol) return;

    const cornerIso = computeCornerIntersectionIso(
      pAIso,
      tA.intoElbowDirIso,
      pBIso,
      tB.intoElbowDirIso,
      gapIso * 1.75
    );
    const cornerNorm = cornerIso ? fromIso(cornerIso, aspect) : undefined;

    let cursorDist: number;
    if (isAnchored) {
      // When Point 1 is already locked, cursor is targeting Point 2 or the bridge region
      const dToB = isotropicDistance(probePt, tB.point, aspect);
      const dToArc = Math.min(
        distPointToSegmentIso(probePt, tA.point, sol.apex, aspect),
        distPointToSegmentIso(probePt, sol.apex, tB.point, aspect),
        distPointToSegmentIso(probePt, tA.point, tB.point, aspect)
      );
      cursorDist = Math.min(dToB, dToArc * 1.15);
    } else {
      const dChord = distPointToSegmentIso(probePt, tA.point, tB.point, aspect);
      const dLeg1 = distPointToSegmentIso(probePt, tA.point, sol.apex, aspect);
      const dLeg2 = distPointToSegmentIso(probePt, sol.apex, tB.point, aspect);
      const dCorner = cornerNorm
        ? isotropicDistance(probePt, cornerNorm, aspect) * 1.08
        : Infinity;
      cursorDist = Math.min(dChord, dLeg1, dLeg2, dCorner);
    }

    if (cursorDist > maxCursorDist) return;

    // Slight preference for compact clean gaps & close cursor hits
    const score = cursorDist + gapIso * 0.08;
    if (!best || score < best.score) {
      best = {
        runA: tA.measurement,
        termA: tA,
        runB: tB.measurement,
        termB: tB,
        solution: sol,
        cornerIntersection: cornerNorm,
        gapIso,
        cursorDistIso: cursorDist,
        score,
      };
    }
  };

  if (anchoredTermIdx !== null) {
    const tA = terminals[anchoredTermIdx];
    for (let j = 0; j < terminals.length; j++) {
      if (j === anchoredTermIdx) continue;
      evalPair(tA, terminals[j], true);
    }
  } else {
    for (let i = 0; i < terminals.length; i++) {
      for (let j = i + 1; j < terminals.length; j++) {
        evalPair(terminals[i], terminals[j], false);
      }
    }
  }

  return best;
}

interface OrientedDuctData {
  points: NormalizedPoint[];
  segments: DuctSegmentSpec[];
  segmentCurves: DuctSegmentCurve[];
  events: DuctVertexEvent[];
  attachedSymbols: DuctAttachedSymbol[];
}

function orientDuctRun(
  run: MeasurementItem,
  keepTerminalAtEnd: boolean
): OrientedDuctData {
  const n = run.points.length;
  const segCount = Math.max(0, n - 1);
  const meta = run.ductMeta;
  const rawSegments = meta?.segments ?? [];
  const rawCurves = meta?.segmentCurves ?? [];
  const rawEvents = meta?.events ?? [];
  const rawSymbols = meta?.attachedSymbols ?? [];

  if (keepTerminalAtEnd) {
    return {
      points: run.points.map((p) => ({ ...p })),
      segments: rawSegments.map((s) => ({ ...s })),
      segmentCurves: rawCurves.map((c) => ({ ...c })),
      events: rawEvents.map((e) => ({ ...e })),
      attachedSymbols: rawSymbols.map((sym) => ({ ...sym })),
    };
  }

  // Reverse points and remap all 0-based vertex/segment indices accurately
  const points = [...run.points].reverse().map((p) => ({ ...p }));
  const segments: DuctSegmentSpec[] = rawSegments
    .filter((s) => s.segmentIndex >= 0 && s.segmentIndex < segCount)
    .map((s) => ({
      ...s,
      segmentIndex: segCount - 1 - s.segmentIndex,
    }));

  const segmentCurves: DuctSegmentCurve[] = rawCurves
    .filter((c) => c.segmentIndex >= 0 && c.segmentIndex < segCount)
    .map((c) => ({
      ...c,
      segmentIndex: segCount - 1 - c.segmentIndex,
    }));

  const events: DuctVertexEvent[] = rawEvents
    .filter((ev) => ev.vertexIndex >= 0 && ev.vertexIndex < n)
    .map((ev) => ({
      ...ev,
      vertexIndex: n - 1 - ev.vertexIndex,
      ...(ev.segmentIndex !== undefined && ev.segmentIndex >= 0 && ev.segmentIndex < segCount
        ? { segmentIndex: segCount - 1 - ev.segmentIndex }
        : {}),
    }));

  const attachedSymbols: DuctAttachedSymbol[] = rawSymbols.map((sym) => ({
    ...sym,
    ...(sym.vertexIndex !== undefined ? { vertexIndex: n - 1 - sym.vertexIndex } : {}),
  }));

  return { points, segments, segmentCurves, events, attachedSymbols };
}

function buildFallbackBaseSegmentSpec(
  run: MeasurementItem,
  segIdx: number
): DuctSegmentSpec | null {
  const dm = run.ductMeta;
  if (!dm) return null;
  if (!dm.widthMm && !dm.diameterMm && !dm.elevationMm && !dm.cfm) return null;
  return {
    segmentIndex: segIdx,
    shape: dm.shape,
    widthMm: dm.widthMm,
    heightMm: dm.heightMm,
    diameterMm: dm.diameterMm,
    elevationMm: dm.elevationMm,
    elevationRef: dm.elevationRef,
    cfm: dm.cfm,
  };
}

/**
 * Merges two separate saved straight duct runs (`runA` and `runB`) by snapping a smooth `ELBOW_ARC`
 * cleanly between their two facing endpoints (`termA` and `termB`) into one continuous `MeasurementItem`.
 */
export function mergeTwoDuctRunsWithElbowBridge(input: {
  candidate: DuctTwoPointElbowBridgeCandidate;
  aspectRatio: number;
  calibration?: PageCalibration;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  fallbackMeta?: Partial<DuctRunMetadata>;
  defaultColor?: string;
}): MeasurementItem {
  const { candidate, aspectRatio, calibration, displayUnit, language, fallbackMeta } = input;
  const { runA, termA, runB, termB, solution } = candidate;

  // Run A must END at termA; Run B must START at termB
  const partA = orientDuctRun(runA, termA.end === 'END');
  const partB = orientDuctRun(runB, termB.end === 'START');

  const nA = partA.points.length;
  const bOffset = nA;
  const bridgeSegIdx = nA - 1;
  const bridgeVertexIdx = nA;

  const mergedPoints = [...partA.points, ...partB.points];

  // Ensure every segment in Run A & Run B retains its own size/spec even if Run A != Run B
  const partASegs = [...partA.segments];
  if (!runA.ductMeta?.segments?.length) {
    for (let s = 0; s < Math.max(0, nA - 1); s++) {
      const fb = buildFallbackBaseSegmentSpec(runA, s);
      if (fb) partASegs.push(fb);
    }
  }
  const partBSegs: DuctSegmentSpec[] = partB.segments.map((s) => ({
    ...s,
    segmentIndex: s.segmentIndex + bOffset,
  }));
  if (!runB.ductMeta?.segments?.length) {
    for (let s = 0; s < Math.max(0, partB.points.length - 1); s++) {
      const fb = buildFallbackBaseSegmentSpec(runB, s + bOffset);
      if (fb) partBSegs.push(fb);
    }
  }

  const endSpecA =
    partASegs.find((s) => s.segmentIndex === Math.max(0, nA - 2)) ??
    buildFallbackBaseSegmentSpec(runA, bridgeSegIdx);
  const startSpecB =
    partBSegs.find((s) => s.segmentIndex === bOffset) ??
    buildFallbackBaseSegmentSpec(runB, bridgeSegIdx);

  const bridgeSpec: DuctSegmentSpec | null =
    endSpecA || startSpecB
      ? {
          ...(startSpecB ?? {}),
          ...(endSpecA ?? {}),
          segmentIndex: bridgeSegIdx,
        }
      : null;

  const segMap = new Map<number, DuctSegmentSpec>();
  for (const s of partASegs) segMap.set(s.segmentIndex, s);
  if (bridgeSpec) segMap.set(bridgeSegIdx, bridgeSpec);
  for (const s of partBSegs) segMap.set(s.segmentIndex, s);
  const mergedSegments = Array.from(segMap.values()).sort(
    (a, b) => a.segmentIndex - b.segmentIndex
  );

  const bridgeCurve: DuctSegmentCurve = {
    segmentIndex: bridgeSegIdx,
    kind: 'ELBOW_ARC',
    apex: solution.apex,
    arcRadiusMm: solution.radiusMm,
    heelRadiusMm: solution.heelRadiusMm,
    arcLengthMm: solution.arcLengthMm,
    heelArcLengthMm: solution.heelArcLengthMm,
    angleDeg: solution.sweepDeg,
  };

  const mergedCurves: DuctSegmentCurve[] = [
    ...partA.segmentCurves,
    bridgeCurve,
    ...partB.segmentCurves.map((c) => ({
      ...c,
      segmentIndex: c.segmentIndex + bOffset,
    })),
  ].sort((a, b) => a.segmentIndex - b.segmentIndex);

  const bridgeEvent: DuctVertexEvent = {
    vertexIndex: bridgeVertexIdx,
    segmentIndex: bridgeSegIdx,
    fittingType: 'ELBOW_ARC',
    angleDeg: solution.sweepDeg,
    arcRadiusMm: solution.radiusMm,
    heelRadiusMm: solution.heelRadiusMm,
    arcLengthMm: solution.arcLengthMm,
    heelArcLengthMm: solution.heelArcLengthMm,
    detectedFromCad: false,
  };

  const mergedEvents: DuctVertexEvent[] = [
    ...partA.events,
    bridgeEvent,
    ...partB.events.map((ev) => ({
      ...ev,
      vertexIndex: ev.vertexIndex + bOffset,
      ...(ev.segmentIndex !== undefined ? { segmentIndex: ev.segmentIndex + bOffset } : {}),
    })),
  ].sort((a, b) => a.vertexIndex - b.vertexIndex);

  const mergedSymbols: DuctAttachedSymbol[] = [
    ...partA.attachedSymbols,
    ...partB.attachedSymbols.map((sym) => ({
      ...sym,
      ...(sym.vertexIndex !== undefined ? { vertexIndex: sym.vertexIndex + bOffset } : {}),
    })),
  ];

  const baseMetaA = runA.ductMeta;
  const baseMetaB = runB.ductMeta;
  const nextMeta: DuctRunMetadata = {
    system: baseMetaA?.system ?? baseMetaB?.system ?? fallbackMeta?.system ?? 'SUPPLY',
    shape: baseMetaA?.shape ?? baseMetaB?.shape ?? fallbackMeta?.shape ?? 'RECTANGULAR',
    widthMm: baseMetaA?.widthMm ?? baseMetaB?.widthMm ?? fallbackMeta?.widthMm,
    heightMm: baseMetaA?.heightMm ?? baseMetaB?.heightMm ?? fallbackMeta?.heightMm,
    diameterMm: baseMetaA?.diameterMm ?? baseMetaB?.diameterMm ?? fallbackMeta?.diameterMm,
    elevationMm: baseMetaA?.elevationMm ?? baseMetaB?.elevationMm ?? fallbackMeta?.elevationMm,
    elevationRef: baseMetaA?.elevationRef ?? baseMetaB?.elevationRef ?? fallbackMeta?.elevationRef,
    cfm: baseMetaA?.cfm ?? baseMetaB?.cfm ?? fallbackMeta?.cfm,
    lineNumber: baseMetaA?.lineNumber ?? baseMetaB?.lineNumber,
    mainLineName: baseMetaA?.mainLineName || baseMetaB?.mainLineName,
    optionGroup: baseMetaA?.optionGroup || baseMetaB?.optionGroup,
    notes: [baseMetaA?.notes, baseMetaB?.notes].filter(Boolean).join(' · ') || undefined,
    elbowRadiusMode:
      baseMetaA?.elbowRadiusMode ?? fallbackMeta?.elbowRadiusMode ?? 'CENTERLINE',
    defaultElbowRadiusMm: baseMetaA?.defaultElbowRadiusMm ?? fallbackMeta?.defaultElbowRadiusMm,
    events: mergedEvents,
    segmentCurves: mergedCurves,
    ...(mergedSymbols.length > 0 ? { attachedSymbols: mergedSymbols } : {}),
    ...(mergedSegments.length > 0 ? { segments: mergedSegments } : {}),
  };

  const analysis = analyzeDuctDraftPath({
    points: mergedPoints,
    segments: [],
    aspectRatio,
    calibration,
    displayUnit,
    manualEvents: mergedEvents,
    manualMeta: nextMeta,
    segmentCurves: mergedCurves,
  });

  const label = buildSmartDuctMeasurementLabel(
    nextMeta,
    language,
    analysis?.netLengthMeters
  );

  return {
    ...runA,
    label,
    color: runA.color || input.defaultColor || '#F59E0B',
    ductMeta: nextMeta,
    points: mergedPoints,
  };
}

export interface DuctTerminalContinuationDraft {
  parentMeasurementId: string;
  end: DuctTerminalEnd;
  optionGroup: string;
  sizeSummary: string;
  hasExplicitSize: boolean;
  draftMeta: {
    mainLineName: string;
    optionGroup: string;
    system: HvacSystemCategory;
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm: string;
    heightMm: string;
    diameterMm: string;
    elevationMm: string;
    elevationRef: DuctElevationRef;
    cfm: string;
    notes: string;
    sizeTagSource?: 'AUTO_TEXT' | 'AUTO_WALL_WIDTH' | 'MANUAL' | 'AI';
    elbowRadiusMode: DuctElbowRadiusRef;
    defaultElbowRadiusMm: string;
    parentRunId?: string;
    branchVertexIndex?: number;
    branchLabel?: string;
  };
}

/**
 * Extracts all engineering metadata and Order Group identity from the snapped terminal endpoint
 * (`START` or `END`) of an existing duct run so clicking that point starts a continuous line
 * inheriting the last point's exact specs and procurement ordering group.
 */
export function extractTerminalContinuationDraft(
  terminal: Pick<DuctRunTerminal, 'measurement' | 'end'>,
  measurements: readonly MeasurementItem[],
  language: AppLanguage
): DuctTerminalContinuationDraft {
  const m = terminal.measurement;
  const dm = m.ductMeta;
  const n = Math.max(2, m.points.length);
  const segCount = Math.max(1, n - 1);
  const vertexIndex = terminal.end === 'START' ? 0 : n - 1;
  const adjSegIndex = terminal.end === 'START' ? 0 : segCount - 1;

  const segSpec = dm?.segments?.find((s) => s.segmentIndex === adjSegIndex);
  const segCurve = dm?.segmentCurves?.find((c) => c.segmentIndex === adjSegIndex);
  const vertexEvent = dm?.events?.find((ev) => ev.vertexIndex === vertexIndex);

  const isAtEnd = terminal.end === 'END';
  const reducerEndDia = isAtEnd
    ? (vertexEvent?.endDiameterMm ??
      (segCurve?.kind === 'REDUCER' ? segCurve.endDiameterMm : undefined))
    : undefined;
  const reducerEndW = isAtEnd
    ? (vertexEvent?.endWidthMm ??
      (segCurve?.kind === 'REDUCER' ? segCurve.endWidthMm : undefined))
    : undefined;
  const reducerEndH = isAtEnd
    ? (vertexEvent?.endHeightMm ??
      (segCurve?.kind === 'REDUCER' ? segCurve.endHeightMm : undefined))
    : undefined;

  const baseShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    segSpec?.shape ?? dm?.shape ?? 'RECTANGULAR';
  const resolvedShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    reducerEndDia && reducerEndDia > 0 && !(reducerEndW && reducerEndW > 0)
      ? baseShape === 'FLEX'
        ? 'FLEX'
        : 'ROUND'
      : reducerEndW && reducerEndW > 0
        ? 'RECTANGULAR'
        : baseShape;

  const rawWidthMm =
    resolvedShape === 'RECTANGULAR'
      ? (reducerEndW ?? segSpec?.widthMm ?? dm?.widthMm)
      : undefined;
  const rawHeightMm =
    resolvedShape === 'RECTANGULAR'
      ? (reducerEndH ?? segSpec?.heightMm ?? dm?.heightMm)
      : undefined;
  const rawDiaMm =
    resolvedShape === 'ROUND' || resolvedShape === 'FLEX'
      ? (reducerEndDia ?? segSpec?.diameterMm ?? dm?.diameterMm)
      : undefined;

  const widthMm =
    rawWidthMm && Number.isFinite(rawWidthMm) && rawWidthMm > 0
      ? String(Math.round(rawWidthMm))
      : '';
  const heightMm =
    rawHeightMm && Number.isFinite(rawHeightMm) && rawHeightMm > 0
      ? String(Math.round(rawHeightMm))
      : '';
  const diameterMm =
    rawDiaMm && Number.isFinite(rawDiaMm) && rawDiaMm > 0
      ? String(Math.round(rawDiaMm))
      : '';

  const rawElev =
    vertexEvent?.downstreamElevationMm ?? segSpec?.elevationMm ?? dm?.elevationMm;
  const elevationMm =
    rawElev !== undefined && Number.isFinite(rawElev) ? String(Math.round(rawElev)) : '';
  const elevationRef: DuctElevationRef = segSpec?.elevationRef ?? dm?.elevationRef ?? 'CL';

  const rawCfm = vertexEvent?.downstreamCfm ?? segSpec?.cfm ?? dm?.cfm;
  const cfm =
    rawCfm !== undefined && Number.isFinite(rawCfm) && rawCfm > 0
      ? String(Math.round(rawCfm))
      : '';

  const system: HvacSystemCategory = dm?.system ?? 'SUPPLY';
  const elbowRadiusMode: DuctElbowRadiusRef = dm?.elbowRadiusMode ?? 'CENTERLINE';
  const defaultElbowRadiusMm =
    dm?.defaultElbowRadiusMm && dm.defaultElbowRadiusMm > 0
      ? String(Math.round(dm.defaultElbowRadiusMm))
      : '';
  const mainLineName = dm?.mainLineName?.trim() ?? '';
  const notes = dm?.notes?.trim() ?? '';

  const ductRuns = measurements.filter((item) => Boolean(item.ductMeta));
  const idxInRuns = ductRuns.findIndex((item) => item.id === m.id);
  const fallbackIndex = idxInRuns >= 0 ? idxInRuns : 0;
  const optionGroup = resolveDuctRunOptionGroupName({
    optionGroup: dm?.optionGroup,
    mainLineName: dm?.mainLineName,
    lineNumber: dm?.lineNumber,
    fallbackIndex,
    language,
  });

  const hasExplicitSize = Boolean(widthMm || heightMm || diameterMm);
  const sizeSummary =
    resolvedShape === 'ROUND' || resolvedShape === 'FLEX'
      ? diameterMm
        ? resolvedShape === 'FLEX'
          ? `Ø${diameterMm} FLEX`
          : `Ø${diameterMm}`
        : ''
      : widthMm && heightMm
        ? `${widthMm}×${heightMm}`
        : widthMm
          ? `${widthMm}`
          : '';

  return {
    parentMeasurementId: m.id,
    end: terminal.end,
    optionGroup,
    sizeSummary,
    hasExplicitSize,
    draftMeta: {
      mainLineName,
      optionGroup,
      system,
      shape: resolvedShape,
      widthMm,
      heightMm,
      diameterMm,
      elevationMm,
      elevationRef,
      cfm,
      notes,
      ...(hasExplicitSize ? { sizeTagSource: 'MANUAL' as const } : {}),
      elbowRadiusMode,
      defaultElbowRadiusMm,
      parentRunId: undefined,
      branchVertexIndex: undefined,
      branchLabel: undefined,
    },
  };
}

export interface DuctPointContinuationDraft extends DuctTerminalContinuationDraft {
  pointKind: DuctAnyPointKind;
  isMidRunBranch: boolean;
  vertexIndex?: number;
  segmentIndex: number;
}

/**
 * Extracts continuation specs & Order Group / parent linkage from ANY point along an existing line/duct:
 * - `START` / `END`: delegates cleanly to `extractTerminalContinuationDraft` (extends the same line/group).
 * - `VERTEX` / `SEGMENT_POINT`: resolves the exact section specs (including upstream reducer changes,
 *   elevation, CFM, shape, and Order Group) at that segment/vertex so the user can seamlessly continue
 *   or branch from anywhere along the run.
 */
export function extractPointContinuationDraft(
  snap: Pick<DuctRunPointSnap, 'measurement' | 'end' | 'pointKind' | 'vertexIndex' | 'segmentIndex'>,
  measurements: readonly MeasurementItem[],
  language: AppLanguage
): DuctPointContinuationDraft {
  if (snap.pointKind === 'START' || snap.pointKind === 'END') {
    const base = extractTerminalContinuationDraft(snap, measurements, language);
    return {
      ...base,
      pointKind: snap.pointKind,
      isMidRunBranch: false,
      vertexIndex: snap.pointKind === 'START' ? 0 : Math.max(0, snap.measurement.points.length - 1),
      segmentIndex:
        snap.pointKind === 'START' ? 0 : Math.max(0, snap.measurement.points.length - 2),
    };
  }

  const m = snap.measurement;
  const dm = m.ductMeta;
  const segCount = Math.max(1, m.points.length - 1);
  const segIdx = Math.max(0, Math.min(segCount - 1, snap.segmentIndex));
  const vertexIdx = snap.vertexIndex;

  const segSpec = dm?.segments?.find((s) => s.segmentIndex === segIdx);
  const segCurve = dm?.segmentCurves?.find((c) => c.segmentIndex === segIdx);
  const vertexEvent =
    vertexIdx !== undefined ? dm?.events?.find((ev) => ev.vertexIndex === vertexIdx) : undefined;

  // Inherit any reducer size change that already took effect at or before this vertex/segment
  let effectiveReducerW: number | undefined;
  let effectiveReducerH: number | undefined;
  let effectiveReducerDia: number | undefined;
  const maxUpstreamIdx = vertexIdx !== undefined ? vertexIdx : segIdx;
  if (dm?.segmentCurves) {
    for (const sc of dm.segmentCurves) {
      if (sc.kind === 'REDUCER' && sc.segmentIndex < maxUpstreamIdx) {
        if (sc.endWidthMm) effectiveReducerW = sc.endWidthMm;
        if (sc.endHeightMm) effectiveReducerH = sc.endHeightMm;
        if (sc.endDiameterMm) effectiveReducerDia = sc.endDiameterMm;
      }
    }
  }
  if (vertexEvent?.endWidthMm) effectiveReducerW = vertexEvent.endWidthMm;
  if (vertexEvent?.endHeightMm) effectiveReducerH = vertexEvent.endHeightMm;
  if (vertexEvent?.endDiameterMm) effectiveReducerDia = vertexEvent.endDiameterMm;
  if (snap.pointKind === 'SEGMENT_POINT' && segCurve?.kind === 'REDUCER') {
    // Mid-reducer point: fall back to segment spec if present, else main meta
    effectiveReducerW = segSpec?.widthMm ?? effectiveReducerW;
    effectiveReducerH = segSpec?.heightMm ?? effectiveReducerH;
    effectiveReducerDia = segSpec?.diameterMm ?? effectiveReducerDia;
  }

  const baseShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    segSpec?.shape ?? dm?.shape ?? 'RECTANGULAR';
  const resolvedShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    effectiveReducerDia && effectiveReducerDia > 0 && !(effectiveReducerW && effectiveReducerW > 0)
      ? baseShape === 'FLEX'
        ? 'FLEX'
        : 'ROUND'
      : effectiveReducerW && effectiveReducerW > 0
        ? 'RECTANGULAR'
        : baseShape;

  const rawWidthMm =
    resolvedShape === 'RECTANGULAR'
      ? (segSpec?.widthMm ?? effectiveReducerW ?? dm?.widthMm)
      : undefined;
  const rawHeightMm =
    resolvedShape === 'RECTANGULAR'
      ? (segSpec?.heightMm ?? effectiveReducerH ?? dm?.heightMm)
      : undefined;
  const rawDiaMm =
    resolvedShape === 'ROUND' || resolvedShape === 'FLEX'
      ? (segSpec?.diameterMm ?? effectiveReducerDia ?? dm?.diameterMm)
      : undefined;

  const widthMm =
    rawWidthMm && Number.isFinite(rawWidthMm) && rawWidthMm > 0
      ? String(Math.round(rawWidthMm))
      : '';
  const heightMm =
    rawHeightMm && Number.isFinite(rawHeightMm) && rawHeightMm > 0
      ? String(Math.round(rawHeightMm))
      : '';
  const diameterMm =
    rawDiaMm && Number.isFinite(rawDiaMm) && rawDiaMm > 0
      ? String(Math.round(rawDiaMm))
      : '';

  const rawElev =
    vertexEvent?.downstreamElevationMm ?? segSpec?.elevationMm ?? dm?.elevationMm;
  const elevationMm =
    rawElev !== undefined && Number.isFinite(rawElev) ? String(Math.round(rawElev)) : '';
  const elevationRef: DuctElevationRef = segSpec?.elevationRef ?? dm?.elevationRef ?? 'CL';

  const rawCfm = vertexEvent?.downstreamCfm ?? segSpec?.cfm ?? dm?.cfm;
  const cfm =
    rawCfm !== undefined && Number.isFinite(rawCfm) && rawCfm > 0
      ? String(Math.round(rawCfm))
      : '';

  const system: HvacSystemCategory = dm?.system ?? 'SUPPLY';
  const elbowRadiusMode: DuctElbowRadiusRef = dm?.elbowRadiusMode ?? 'CENTERLINE';
  const defaultElbowRadiusMm =
    dm?.defaultElbowRadiusMm && dm.defaultElbowRadiusMm > 0
      ? String(Math.round(dm.defaultElbowRadiusMm))
      : '';
  const mainLineName = dm?.mainLineName?.trim() ?? '';
  const notes = dm?.notes?.trim() ?? '';

  const ductRuns = measurements.filter((item) => Boolean(item.ductMeta));
  const idxInRuns = ductRuns.findIndex((item) => item.id === m.id);
  const fallbackIndex = idxInRuns >= 0 ? idxInRuns : 0;
  const optionGroup = resolveDuctRunOptionGroupName({
    optionGroup: dm?.optionGroup,
    mainLineName: dm?.mainLineName,
    lineNumber: dm?.lineNumber,
    fallbackIndex,
    language,
  });

  const hasExplicitSize = Boolean(widthMm || heightMm || diameterMm);
  const sizeSummary =
    resolvedShape === 'ROUND' || resolvedShape === 'FLEX'
      ? diameterMm
        ? resolvedShape === 'FLEX'
          ? `Ø${diameterMm} FLEX`
          : `Ø${diameterMm}`
        : ''
      : widthMm && heightMm
        ? `${widthMm}×${heightMm}`
        : widthMm
          ? `${widthMm}`
          : '';

  return {
    parentMeasurementId: m.id,
    end: snap.end,
    pointKind: snap.pointKind,
    isMidRunBranch: true,
    vertexIndex: vertexIdx,
    segmentIndex: segIdx,
    optionGroup,
    sizeSummary,
    hasExplicitSize,
    draftMeta: {
      mainLineName,
      optionGroup,
      system,
      shape: resolvedShape,
      widthMm,
      heightMm,
      diameterMm,
      elevationMm,
      elevationRef,
      cfm,
      notes,
      ...(hasExplicitSize ? { sizeTagSource: 'MANUAL' as const } : {}),
      elbowRadiusMode,
      defaultElbowRadiusMm,
      parentRunId: dm ? m.id : undefined,
      branchVertexIndex: vertexIdx,
      branchLabel: undefined,
    },
  };
}

