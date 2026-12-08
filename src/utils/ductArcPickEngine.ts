import {
  CadCurvePrimitive,
  CadLayerInfo,
  DuctElbowRadiusSource,
  DuctPickedArcRole,
  DuctSegmentCurve,
  DuctVertexEvent,
  NormalizedPoint,
  PageCalibration,
  ProjectLayerRolesMap,
} from '../types/scalemeter';
import {
  getScaleFactorPerHeight,
  isotropicDistance,
  resolveMinorCadArcAngles,
} from './geometry';
import {
  centerlineToHeelRadiusMm,
  computeElbowArcLengthMm,
  heelToCenterlineRadiusMm,
  sampleCadArcPoints,
} from './smartDuctPathEngine';
import { formatPickedElbowSummaryLabel, DuctDimUnit } from './hvacFittingAutoNameInfo';

const TWO_PI = Math.PI * 2;

export type PickedArcClassificationSource =
  | 'CONCENTRIC_PARTNER'
  | 'RADIUS_VS_WIDTH'
  | 'SECOND_ARC_TAP'
  | 'USER_CHOICE';

export interface PickedCadArcMatch {
  curveIndex: number;
  curve: CadCurvePrimitive;
  centerPoint: NormalizedPoint;
  rIso: number;
  pickedRadiusMm: number | null;
  startAngle: number;
  endAngle: number;
  sweepDeg: number;
  distIso: number;
  distPx?: number;
  snapPoint: NormalizedPoint;
  startPoint: NormalizedPoint;
  midPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  arcSamples: NormalizedPoint[];
}

export interface PickedArcElbowResolution {
  primaryArc: PickedCadArcMatch;
  partnerArc?: PickedCadArcMatch | null;
  secondArc?: PickedCadArcMatch | null;
  role: DuctPickedArcRole;
  classificationSource: PickedArcClassificationSource;
  needsRoleChoice: boolean;
  canConfirmWidthWithSecondArc: boolean;
  ductWidthMm?: number;
  confirmedWidthMm?: number;
  throatRadiusMm?: number;
  arcRadiusMm?: number;
  heelRadiusMm?: number;
  angleDeg: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
  radiusSource: DuctElbowRadiusSource;
  centerPoint: NormalizedPoint;
  startPoint: NormalizedPoint;
  midPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  apex: NormalizedPoint;
  arcSamples: NormalizedPoint[];
  throatSamples?: NormalizedPoint[];
  heelSamples?: NormalizedPoint[];
  label: string;
}

export interface PickCadArcOptions {
  aspectRatio: number;
  calibration?: PageCalibration;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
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

function isWorldAngleInMinorArc(
  worldAngle: number,
  startAngle: number,
  sweepRad: number,
  tolRad = 0
): boolean {
  const s = normalizeAngle0To2Pi(startAngle);
  const w = normalizeAngle0To2Pi(worldAngle);
  const delta = normalizeAngle0To2Pi(w - s);
  if (delta <= sweepRad + tolRad) return true;
  if (delta >= TWO_PI - tolRad) return true;
  return false;
}

function computeSectorOverlapFraction(
  startA: number,
  sweepA: number,
  startB: number,
  sweepB: number
): number {
  const sA = normalizeAngle0To2Pi(startA);
  const sB = normalizeAngle0To2Pi(startB);
  const intervalsA: Array<[number, number]> =
    sA + sweepA <= TWO_PI
      ? [[sA, sA + sweepA]]
      : [
          [sA, TWO_PI],
          [0, sA + sweepA - TWO_PI],
        ];
  const intervalsB: Array<[number, number]> =
    sB + sweepB <= TWO_PI
      ? [[sB, sB + sweepB]]
      : [
          [sB, TWO_PI],
          [0, sB + sweepB - TWO_PI],
        ];
  let overlap = 0;
  for (const [a0, a1] of intervalsA) {
    for (const [b0, b1] of intervalsB) {
      const lo = Math.max(a0, b0);
      const hi = Math.min(a1, b1);
      if (hi > lo) overlap += hi - lo;
    }
  }
  const denom = Math.max(1e-6, Math.min(sweepA, sweepB));
  return Math.min(1, overlap / denom);
}

/**
 * Allows picking any visible CAD arc except those explicitly hidden or assigned to IGNORE.
 */
export function isCadCurveAllowedForElbowPick(
  curve: Pick<CadCurvePrimitive, 'kind' | 'layerIndex'>,
  layerRoles?: ProjectLayerRolesMap,
  hiddenLayerIndices?: ReadonlySet<number>,
  layers?: readonly CadLayerInfo[]
): boolean {
  if (curve.kind !== 'ARC') return false;
  if (
    hiddenLayerIndices &&
    curve.layerIndex !== undefined &&
    hiddenLayerIndices.has(curve.layerIndex)
  ) {
    return false;
  }
  if (layerRoles && curve.layerIndex !== undefined) {
    const byIndex = layerRoles[String(curve.layerIndex)] ?? layerRoles[curve.layerIndex];
    if (byIndex === 'IGNORE') return false;
    if (layers && layers.length > 0) {
      const meta = layers.find((l) => l.index === curve.layerIndex);
      if (meta && layerRoles[meta.name] === 'IGNORE') return false;
    }
  }
  return true;
}

/**
 * Computes exact normalized isotropic radius, calibrated mm radius, and sweep angle for a CAD arc.
 */
export function buildPickedCadArcMatch(
  curve: CadCurvePrimitive,
  curveIndex: number,
  aspectRatio: number,
  calibration?: PageCalibration,
  tapPoint?: NormalizedPoint,
  pageWidthScreenPx?: number,
  pageHeightScreenPx?: number
): PickedCadArcMatch | null {
  if (curve.kind !== 'ARC') return null;
  const aspect = Math.max(0.1, aspectRatio || 1);
  const rIso = (curve.rx * aspect + curve.ry) * 0.5;
  if (!Number.isFinite(rIso) || rIso <= 1e-5) return null;

  const resolved = resolveMinorCadArcAngles(curve.startAngle, curve.endAngle);
  const sweepDeg = Math.round((resolved.sweepRad * 180) / Math.PI);
  if (sweepDeg < 5 || sweepDeg > 178) return null;

  const mmPerH = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const pickedRadiusMm =
    mmPerH && Number.isFinite(mmPerH) && mmPerH > 0
      ? Math.max(1, Math.round(rIso * mmPerH))
      : null;

  const sampled = sampleCadArcPoints(curve, 16);

  let snapPoint = sampled.midPoint;
  let distIso = tapPoint ? isotropicDistance(tapPoint, sampled.midPoint, aspect) : 0;
  let distPx: number | undefined;

  if (tapPoint) {
    const dxCenterIso = (tapPoint.x - curve.cx) * aspect;
    const dyCenterIso = tapPoint.y - curve.cy;
    const radialAngle = Math.atan2(-dyCenterIso, dxCenterIso);
    const radialPt: NormalizedPoint = {
      x: Math.max(0, Math.min(1, curve.cx + Math.cos(radialAngle) * curve.rx)),
      y: Math.max(0, Math.min(1, curve.cy - Math.sin(radialAngle) * curve.ry)),
    };

    const candidates: NormalizedPoint[] = [sampled.startPoint, sampled.endPoint, sampled.midPoint];
    // Include quadrants & analytical radial projection when angle sits within arc sector
    if (isWorldAngleInMinorArc(radialAngle, resolved.startAngle, resolved.sweepRad, 0.08)) {
      candidates.push(radialPt);
    }
    for (const qa of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5]) {
      if (isWorldAngleInMinorArc(qa, resolved.startAngle, resolved.sweepRad, 0.02)) {
        candidates.push({
          x: Math.max(0, Math.min(1, curve.cx + Math.cos(qa) * curve.rx)),
          y: Math.max(0, Math.min(1, curve.cy - Math.sin(qa) * curve.ry)),
        });
      }
    }

    let bestD = Infinity;
    for (const cPt of candidates) {
      const d = isotropicDistance(tapPoint, cPt, aspect);
      if (d < bestD) {
        bestD = d;
        snapPoint = cPt;
      }
    }
    for (const sPt of sampled.samples) {
      const d = isotropicDistance(tapPoint, sPt, aspect);
      if (d < bestD) {
        bestD = d;
        snapPoint = sPt;
      }
    }
    distIso = bestD;
    if (pageWidthScreenPx && pageHeightScreenPx) {
      distPx = Math.hypot(
        (tapPoint.x - snapPoint.x) * pageWidthScreenPx,
        (tapPoint.y - snapPoint.y) * pageHeightScreenPx
      );
    }
  }

  return {
    curveIndex,
    curve,
    centerPoint: { x: curve.cx, y: curve.cy },
    rIso,
    pickedRadiusMm,
    startAngle: resolved.startAngle,
    endAngle: resolved.endAngle,
    sweepDeg,
    distIso,
    distPx,
    snapPoint,
    startPoint: sampled.startPoint,
    midPoint: sampled.midPoint,
    endPoint: sampled.endPoint,
    arcSamples: sampled.samples,
  };
}

/**
 * Measurement-tool-style snap pick near any CAD arc on non-IGNORE visible layers.
 */
export function pickCadArcNearPoint(
  tapPoint: NormalizedPoint,
  curvePrimitives: CadCurvePrimitive[] | undefined,
  options: PickCadArcOptions
): PickedCadArcMatch | null {
  if (!curvePrimitives || curvePrimitives.length === 0) return null;
  const aspect = Math.max(0.1, options.aspectRatio || 1);
  const tolPx = options.snapTolerancePx ?? 18;
  const maxDistIso =
    options.maxDistIso ??
    (options.pageHeightScreenPx && options.pageHeightScreenPx > 0
      ? Math.max(0.012, tolPx / options.pageHeightScreenPx)
      : 0.025);

  let best: PickedCadArcMatch | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < curvePrimitives.length; i++) {
    const c = curvePrimitives[i];
    if (!isCadCurveAllowedForElbowPick(c, options.layerRoles, options.hiddenLayerIndices, options.layers)) {
      continue;
    }

    const rIso = (c.rx * aspect + c.ry) * 0.5;
    if (rIso < 0.00035 || rIso > 0.45) continue;

    // Fast radial-ring reject before full arc sampling
    const centerDistIso = Math.hypot((tapPoint.x - c.cx) * aspect, tapPoint.y - c.cy);
    if (centerDistIso > rIso + maxDistIso + 0.01 || centerDistIso < rIso - maxDistIso - 0.01) {
      continue;
    }

    const match = buildPickedCadArcMatch(
      c,
      i,
      aspect,
      options.calibration,
      tapPoint,
      options.pageWidthScreenPx,
      options.pageHeightScreenPx
    );
    if (!match) continue;

    const withinIso = match.distIso <= maxDistIso;
    const withinPx = match.distPx !== undefined ? match.distPx <= tolPx : withinIso;
    if (!withinIso && !withinPx) continue;

    const score = match.distPx !== undefined ? match.distPx : match.distIso * 1000;
    if (score < bestScore) {
      bestScore = score;
      best = match;
    }
  }

  return best;
}

/**
 * Finds concentric CAD arc partners around the picked arc (same center & overlapping sweep).
 */
export function findConcentricArcPartners(
  primary: PickedCadArcMatch,
  curvePrimitives: CadCurvePrimitive[] | undefined,
  options: {
    aspectRatio: number;
    calibration?: PageCalibration;
    layers?: readonly CadLayerInfo[];
    layerRoles?: ProjectLayerRolesMap;
    hiddenLayerIndices?: ReadonlySet<number>;
  }
): PickedCadArcMatch[] {
  if (!curvePrimitives || curvePrimitives.length === 0) return [];
  const aspect = Math.max(0.1, options.aspectRatio || 1);
  const partners: PickedCadArcMatch[] = [];

  for (let i = 0; i < curvePrimitives.length; i++) {
    if (i === primary.curveIndex) continue;
    const c = curvePrimitives[i];
    if (!isCadCurveAllowedForElbowPick(c, options.layerRoles, options.hiddenLayerIndices, options.layers)) {
      continue;
    }
    const candidate = buildPickedCadArcMatch(c, i, aspect, options.calibration);
    if (!candidate) continue;

    const minR = Math.min(primary.rIso, candidate.rIso);
    const maxR = Math.max(primary.rIso, candidate.rIso);
    if (maxR - minR < 0.0004) continue;

    const centerTol = Math.max(0.0025, minR * 0.14);
    const centerDist = Math.hypot(
      (candidate.centerPoint.x - primary.centerPoint.x) * aspect,
      candidate.centerPoint.y - primary.centerPoint.y
    );
    if (centerDist > centerTol) continue;

    const sweepDiff = Math.abs(candidate.sweepDeg - primary.sweepDeg);
    const maxSweepDiff = Math.max(12, Math.min(candidate.sweepDeg, primary.sweepDeg) * 0.25);
    if (sweepDiff > maxSweepDiff) continue;

    const overlap = computeSectorOverlapFraction(
      primary.startAngle,
      primary.endAngle - primary.startAngle >= 0
        ? resolveMinorCadArcAngles(primary.curve.startAngle, primary.curve.endAngle).sweepRad
        : resolveMinorCadArcAngles(primary.curve.startAngle, primary.curve.endAngle).sweepRad,
      candidate.startAngle,
      resolveMinorCadArcAngles(candidate.curve.startAngle, candidate.curve.endAngle).sweepRad
    );
    if (overlap < 0.35) continue;

    partners.push(candidate);
  }

  partners.sort((a, b) => Math.abs(a.rIso - primary.rIso) - Math.abs(b.rIso - primary.rIso));
  return partners;
}

/**
 * Computes Throat, Center, Heel radii and arc length strictly using centerlineToHeelRadiusMm & heelToCenterlineRadiusMm.
 */
export function computeElbowRadiiFromRole(params: {
  pickedRadiusMm: number;
  role: DuctPickedArcRole;
  ductWidthMm?: number;
  angleDeg: number;
}): {
  throatRadiusMm: number;
  arcRadiusMm: number;
  heelRadiusMm: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
} {
  const rawMm = Math.max(1, Math.round(params.pickedRadiusMm));
  const w = params.ductWidthMm && params.ductWidthMm > 0 ? params.ductWidthMm : undefined;

  let throatRadiusMm: number;
  let arcRadiusMm: number;
  let heelRadiusMm: number;

  if (params.role === 'THROAT') {
    throatRadiusMm = rawMm;
    arcRadiusMm = centerlineToHeelRadiusMm(throatRadiusMm, w);
    heelRadiusMm = centerlineToHeelRadiusMm(arcRadiusMm, w);
  } else if (params.role === 'HEEL') {
    heelRadiusMm = rawMm;
    arcRadiusMm = heelToCenterlineRadiusMm(heelRadiusMm, w);
    throatRadiusMm = heelToCenterlineRadiusMm(arcRadiusMm, w);
  } else {
    arcRadiusMm = rawMm;
    heelRadiusMm = centerlineToHeelRadiusMm(arcRadiusMm, w);
    throatRadiusMm = heelToCenterlineRadiusMm(arcRadiusMm, w);
  }

  return {
    throatRadiusMm,
    arcRadiusMm,
    heelRadiusMm,
    arcLengthMm: computeElbowArcLengthMm(arcRadiusMm, params.angleDeg),
    heelArcLengthMm: computeElbowArcLengthMm(heelRadiusMm, params.angleDeg),
  };
}

function rebuildElbowSamplesFromRadiusIso(
  baseArc: PickedCadArcMatch,
  targetRIso: number,
  aspectRatio: number
): {
  startPoint: NormalizedPoint;
  midPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  arcSamples: NormalizedPoint[];
} {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const prim: CadCurvePrimitive = {
    kind: 'ARC',
    cx: baseArc.centerPoint.x,
    cy: baseArc.centerPoint.y,
    rx: targetRIso / aspect,
    ry: targetRIso,
    startAngle: baseArc.curve.startAngle,
    endAngle: baseArc.curve.endAngle,
    layerIndex: baseArc.curve.layerIndex,
  };
  const sampled = sampleCadArcPoints(prim, 16);
  return {
    startPoint: sampled.startPoint,
    midPoint: sampled.midPoint,
    endPoint: sampled.endPoint,
    arcSamples: sampled.samples,
  };
}

export function buildResolvedPickedElbow(params: {
  primaryArc: PickedCadArcMatch;
  partnerArc?: PickedCadArcMatch | null;
  secondArc?: PickedCadArcMatch | null;
  role: DuctPickedArcRole;
  classificationSource: PickedArcClassificationSource;
  needsRoleChoice: boolean;
  ductWidthMm?: number;
  confirmedWidthMm?: number;
  aspectRatio: number;
  calibration?: PageCalibration;
  dimUnit?: DuctDimUnit;
  language?: 'en' | 'ar';
}): PickedArcElbowResolution {
  const {
    primaryArc,
    partnerArc = null,
    secondArc = null,
    role,
    classificationSource,
    needsRoleChoice,
    ductWidthMm,
    confirmedWidthMm,
    aspectRatio,
    calibration,
    dimUnit = 'mm',
    language = 'en',
  } = params;

  const effectiveW = confirmedWidthMm ?? ductWidthMm;
  const angleDeg = primaryArc.sweepDeg;
  const mmPerH = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;

  let throatRadiusMm: number | undefined;
  let arcRadiusMm: number | undefined;
  let heelRadiusMm: number | undefined;
  let arcLengthMm: number | undefined;
  let heelArcLengthMm: number | undefined;

  if (primaryArc.pickedRadiusMm && primaryArc.pickedRadiusMm > 0) {
    const calc = computeElbowRadiiFromRole({
      pickedRadiusMm: primaryArc.pickedRadiusMm,
      role,
      ductWidthMm: effectiveW,
      angleDeg,
    });
    throatRadiusMm = calc.throatRadiusMm;
    arcRadiusMm = calc.arcRadiusMm;
    heelRadiusMm = calc.heelRadiusMm;
    arcLengthMm = calc.arcLengthMm;
    heelArcLengthMm = calc.heelArcLengthMm;
  }

  let clRIso = primaryArc.rIso;
  let throatRIso: number | undefined;
  let heelRIso: number | undefined;

  if (mmPerH && mmPerH > 0 && arcRadiusMm && arcRadiusMm > 0) {
    clRIso = arcRadiusMm / mmPerH;
    if (throatRadiusMm && throatRadiusMm > 0) throatRIso = throatRadiusMm / mmPerH;
    if (heelRadiusMm && heelRadiusMm > 0) heelRIso = heelRadiusMm / mmPerH;
  } else if (effectiveW && effectiveW > 0 && mmPerH && mmPerH > 0) {
    const wIso = effectiveW / mmPerH;
    if (role === 'THROAT') {
      throatRIso = primaryArc.rIso;
      clRIso = primaryArc.rIso + wIso * 0.5;
      heelRIso = clRIso + wIso * 0.5;
    } else if (role === 'HEEL') {
      heelRIso = primaryArc.rIso;
      clRIso = Math.max(0.00025, primaryArc.rIso - wIso * 0.5);
      throatRIso = Math.max(0.00025, clRIso - wIso * 0.5);
    } else {
      clRIso = primaryArc.rIso;
      throatRIso = Math.max(0.00025, clRIso - wIso * 0.5);
      heelRIso = clRIso + wIso * 0.5;
    }
  } else if (secondArc || partnerArc) {
    const mate = secondArc ?? partnerArc!;
    const rMin = Math.min(primaryArc.rIso, mate.rIso);
    const rMax = Math.max(primaryArc.rIso, mate.rIso);
    if (role !== 'CENTER') {
      throatRIso = rMin;
      heelRIso = rMax;
      clRIso = (rMin + rMax) * 0.5;
    }
  }

  const clGeom = rebuildElbowSamplesFromRadiusIso(primaryArc, clRIso, aspectRatio);
  const throatGeom =
    throatRIso && throatRIso > 0
      ? rebuildElbowSamplesFromRadiusIso(primaryArc, throatRIso, aspectRatio)
      : undefined;
  const heelGeom =
    heelRIso && heelRIso > 0
      ? rebuildElbowSamplesFromRadiusIso(primaryArc, heelRIso, aspectRatio)
      : undefined;

  const label = formatPickedElbowSummaryLabel({
    throatRadiusMm,
    arcRadiusMm,
    heelRadiusMm,
    angleDeg,
    arcLengthMm,
    heelArcLengthMm,
    dimUnit,
    language,
    includeSource: true,
  });

  return {
    primaryArc,
    partnerArc,
    secondArc,
    role,
    classificationSource,
    needsRoleChoice,
    canConfirmWidthWithSecondArc: !secondArc,
    ductWidthMm: effectiveW,
    confirmedWidthMm,
    throatRadiusMm,
    arcRadiusMm,
    heelRadiusMm,
    angleDeg,
    arcLengthMm,
    heelArcLengthMm,
    radiusSource: 'picked from drawing',
    centerPoint: primaryArc.centerPoint,
    startPoint: clGeom.startPoint,
    midPoint: clGeom.midPoint,
    endPoint: clGeom.endPoint,
    apex: clGeom.midPoint,
    arcSamples: clGeom.arcSamples,
    throatSamples: throatGeom?.arcSamples,
    heelSamples: heelGeom?.arcSamples,
    label,
  };
}

/**
 * Classifies a tapped CAD arc (1: concentric partner -> 2: radius vs duct width -> 3: ask user via 3 buttons)
 * and computes Throat / Center / Heel / Angle / Arc Length with `radiusSource: 'picked from drawing'`.
 */
export function resolvePickedCadArcElbow(params: {
  primaryArc: PickedCadArcMatch;
  curvePrimitives?: CadCurvePrimitive[];
  ductWidthMm?: number;
  aspectRatio: number;
  calibration?: PageCalibration;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  hiddenLayerIndices?: ReadonlySet<number>;
  explicitRole?: DuctPickedArcRole;
  dimUnit?: DuctDimUnit;
  language?: 'en' | 'ar';
}): PickedArcElbowResolution {
  const {
    primaryArc,
    curvePrimitives,
    ductWidthMm,
    aspectRatio,
    calibration,
    layers,
    layerRoles,
    hiddenLayerIndices,
    explicitRole,
    dimUnit = 'mm',
    language = 'en',
  } = params;

  const knownW = ductWidthMm && ductWidthMm > 0 ? Math.round(ductWidthMm) : undefined;
  const partners = findConcentricArcPartners(primaryArc, curvePrimitives, {
    aspectRatio,
    calibration,
    layers,
    layerRoles,
    hiddenLayerIndices,
  });

  if (explicitRole) {
    // Allow explicit user role selection via the 3 buttons
    const partnerArc = partners[0] ?? null;
    return buildResolvedPickedElbow({
      primaryArc,
      partnerArc,
      role: explicitRole,
      classificationSource: 'USER_CHOICE',
      needsRoleChoice: false,
      ductWidthMm: knownW,
      aspectRatio,
      calibration,
      dimUnit,
      language,
    });
  }

  let role: DuctPickedArcRole = 'CENTER';
  let classificationSource: PickedArcClassificationSource = 'USER_CHOICE';
  let needsRoleChoice = true;
  let partnerArc: PickedCadArcMatch | null = null;
  let confirmedWidthMm: number | undefined;

  const mmPerH = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const pMm = primaryArc.pickedRadiusMm;

  // Step 1: Look for concentric partner arc(s)
  if (partners.length >= 2 && pMm) {
    // Check if primary + two partners form a Throat / Center / Heel trio
    const allSorted = [primaryArc, ...partners]
      .filter((a) => a.pickedRadiusMm && a.pickedRadiusMm > 0)
      .sort((a, b) => (a.pickedRadiusMm ?? 0) - (b.pickedRadiusMm ?? 0));
    if (allSorted.length >= 3) {
      const r0 = allSorted[0].pickedRadiusMm!;
      const rLast = allSorted[allSorted.length - 1].pickedRadiusMm!;
      const midTarget = (r0 + rLast) * 0.5;
      const midArc = allSorted.find(
        (a, idx) =>
          idx > 0 &&
          idx < allSorted.length - 1 &&
          Math.abs((a.pickedRadiusMm ?? 0) - midTarget) <= Math.max(20, (rLast - r0) * 0.14)
      );
      if (midArc && rLast - r0 >= 50) {
        confirmedWidthMm = Math.round(rLast - r0);
        classificationSource = 'CONCENTRIC_PARTNER';
        needsRoleChoice = false;
        if (primaryArc.curveIndex === allSorted[0].curveIndex) {
          role = 'THROAT';
          partnerArc = allSorted[allSorted.length - 1];
        } else if (primaryArc.curveIndex === allSorted[allSorted.length - 1].curveIndex) {
          role = 'HEEL';
          partnerArc = allSorted[0];
        } else {
          role = 'CENTER';
          partnerArc = allSorted[allSorted.length - 1];
        }
      }
    }
  }

  if (classificationSource !== 'CONCENTRIC_PARTNER' && partners.length >= 1) {
    const candidatePartner = partners[0];
    const gapMm =
      pMm && candidatePartner.pickedRadiusMm
        ? Math.round(Math.abs(candidatePartner.pickedRadiusMm - pMm))
        : mmPerH && mmPerH > 0
          ? Math.round(Math.abs(candidatePartner.rIso - primaryArc.rIso) * mmPerH)
          : undefined;

    if (gapMm && gapMm >= 50) {
      if (knownW) {
        if (Math.abs(gapMm - knownW) <= Math.max(25, knownW * 0.18)) {
          // Concentric pair gap matches full duct width => Throat + Heel walls
          partnerArc = candidatePartner;
          confirmedWidthMm = gapMm;
          role = primaryArc.rIso < candidatePartner.rIso ? 'THROAT' : 'HEEL';
          classificationSource = 'CONCENTRIC_PARTNER';
          needsRoleChoice = false;
        } else if (Math.abs(gapMm - knownW * 0.5) <= Math.max(20, knownW * 0.15)) {
          // Concentric pair gap is half-width => one is Center, the other is Throat or Heel
          partnerArc = candidatePartner;
          confirmedWidthMm = knownW;
          const smaller = Math.min(pMm ?? 0, candidatePartner.pickedRadiusMm ?? 0);
          if (primaryArc.rIso < candidatePartner.rIso && smaller < knownW * 0.35) {
            role = 'THROAT';
            classificationSource = 'CONCENTRIC_PARTNER';
            needsRoleChoice = false;
          } else {
            // Could be (THROAT, CENTER) or (CENTER, HEEL) — let user confirm via 3 buttons
            role = primaryArc.rIso < candidatePartner.rIso ? 'THROAT' : 'HEEL';
            classificationSource = 'CONCENTRIC_PARTNER';
            needsRoleChoice = true;
          }
        }
      } else {
        // No duct width entered yet: 2 concentric arcs represent Throat (inner) + Heel (outer) walls
        partnerArc = candidatePartner;
        confirmedWidthMm = gapMm;
        role = primaryArc.rIso < candidatePartner.rIso ? 'THROAT' : 'HEEL';
        classificationSource = 'CONCENTRIC_PARTNER';
        needsRoleChoice = false;
      }
    }
  }

  // Step 2: Compare radius to duct width when no unambiguous concentric partner resolved it
  if (classificationSource !== 'CONCENTRIC_PARTNER' && knownW && pMm && pMm > 0) {
    if (pMm < knownW * 0.65) {
      // Strictly tighter than Center/Heel minimum -> definitely inner Throat arc
      role = 'THROAT';
      classificationSource = 'RADIUS_VS_WIDTH';
      needsRoleChoice = false;
    } else {
      // Ambiguous against width (could plausibly be Throat, Center, or Heel) -> ask user with 3 buttons
      role = pMm < knownW ? 'THROAT' : 'CENTER';
      classificationSource = 'USER_CHOICE';
      needsRoleChoice = true;
    }
  }

  return buildResolvedPickedElbow({
    primaryArc,
    partnerArc,
    role,
    classificationSource,
    needsRoleChoice,
    ductWidthMm: knownW,
    confirmedWidthMm,
    aspectRatio,
    calibration,
    dimUnit,
    language,
  });
}

/**
 * Combines an active first-picked arc with a second tapped concentric wall arc to confirm duct width.
 * Returns null if the second arc is NOT concentric / opposite wall (caller should treat it as a fresh pick).
 */
export function confirmPickedArcWidthWithSecondArc(params: {
  firstArc: PickedCadArcMatch;
  secondArc: PickedCadArcMatch;
  aspectRatio: number;
  calibration?: PageCalibration;
  dimUnit?: DuctDimUnit;
  language?: 'en' | 'ar';
}): PickedArcElbowResolution | null {
  const {
    firstArc,
    secondArc,
    aspectRatio,
    calibration,
    dimUnit = 'mm',
    language = 'en',
  } = params;
  if (Math.abs(firstArc.rIso - secondArc.rIso) < 1e-4) return null;

  const aspect = Math.max(0.1, aspectRatio || 1);
  const minR = Math.min(firstArc.rIso, secondArc.rIso);
  const centerTol = Math.max(0.004, minR * 0.18);
  const centerDist = Math.hypot(
    (secondArc.centerPoint.x - firstArc.centerPoint.x) * aspect,
    secondArc.centerPoint.y - firstArc.centerPoint.y
  );
  if (centerDist > centerTol) return null;

  const r1 = firstArc.pickedRadiusMm;
  const r2 = secondArc.pickedRadiusMm;
  if (!r1 || !r2) return null;
  const confirmedWidthMm = Math.round(Math.abs(r2 - r1));
  if (confirmedWidthMm < 50) return null;

  const isFirstInner = r1 <= r2;
  return buildResolvedPickedElbow({
    primaryArc: firstArc,
    partnerArc: secondArc,
    secondArc,
    role: isFirstInner ? 'THROAT' : 'HEEL',
    classificationSource: 'SECOND_ARC_TAP',
    needsRoleChoice: false,
    ductWidthMm: confirmedWidthMm,
    confirmedWidthMm,
    aspectRatio,
    calibration,
    dimUnit,
    language,
  });
}

/**
 * Produces synchronized `DuctSegmentCurve` and `DuctVertexEvent` payloads from a resolved picked arc elbow.
 */
export function createElbowEntitiesFromPickedResolution(params: {
  resolution: PickedArcElbowResolution;
  segmentIndex: number;
  vertexIndex: number;
}): {
  segmentCurve: DuctSegmentCurve;
  vertexEvent: DuctVertexEvent;
} {
  const { resolution, segmentIndex, vertexIndex } = params;
  const source: DuctElbowRadiusSource = 'picked from drawing';

  return {
    segmentCurve: {
      segmentIndex,
      kind: 'ELBOW_ARC',
      apex: resolution.apex,
      throatRadiusMm: resolution.throatRadiusMm,
      arcRadiusMm: resolution.arcRadiusMm,
      heelRadiusMm: resolution.heelRadiusMm,
      arcLengthMm: resolution.arcLengthMm,
      heelArcLengthMm: resolution.heelArcLengthMm,
      angleDeg: resolution.angleDeg,
      radiusSource: source,
    },
    vertexEvent: {
      vertexIndex,
      segmentIndex,
      fittingType: 'ELBOW_ARC',
      angleDeg: resolution.angleDeg,
      throatRadiusMm: resolution.throatRadiusMm,
      arcRadiusMm: resolution.arcRadiusMm,
      heelRadiusMm: resolution.heelRadiusMm,
      arcLengthMm: resolution.arcLengthMm,
      heelArcLengthMm: resolution.heelArcLengthMm,
      radiusSource: source,
      detectedFromCad: true,
    },
  };
}
