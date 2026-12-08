import {
  AppLanguage,
  DuctSegmentCurve,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';

export const UNIT_TO_METERS: Record<MeasurementUnit, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  in: 0.0254,
  ft: 0.3048,
};

export function convertLength(
  value: number,
  fromUnit: MeasurementUnit,
  toUnit: MeasurementUnit
): number {
  if (fromUnit === toUnit) return value;
  const meters = value * UNIT_TO_METERS[fromUnit];
  return meters / UNIT_TO_METERS[toUnit];
}

export function convertArea(
  valueSq: number,
  fromUnit: MeasurementUnit,
  toUnit: MeasurementUnit
): number {
  if (fromUnit === toUnit) return valueSq;
  const factor = UNIT_TO_METERS[fromUnit] / UNIT_TO_METERS[toUnit];
  return valueSq * factor * factor;
}

/**
 * Computes isotropic normalized distance (scaled by aspectRatio = width / height)
 * so distances are invariant under page re-rendering at different DPIs.
 * Specifically: isotropic unit 1.0 == full page height.
 */
export function isotropicDistance(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  aspectRatio: number
): number {
  const dx = (p2.x - p1.x) * aspectRatio;
  const dy = p2.y - p1.y;
  return Math.hypot(dx, dy);
}

export function pixelDistance(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  pageWidthPx: number,
  pageHeightPx: number
): number {
  const dx = (p2.x - p1.x) * pageWidthPx;
  const dy = (p2.y - p1.y) * pageHeightPx;
  return Math.hypot(dx, dy);
}

/**
 * Returns real units per 1.0 isotropic height unit, in `displayUnit`.
 */
export function getScaleFactorPerHeight(
  calibration: PageCalibration,
  displayUnit: MeasurementUnit
): number | null {
  const aspect = calibration.pageWidthPx / Math.max(1, calibration.pageHeightPx);
  const refIso = isotropicDistance(calibration.p1, calibration.p2, aspect);
  if (refIso <= 1e-7 || calibration.realLength <= 0) return null;
  const realInDisplay = convertLength(calibration.realLength, calibration.unit, displayUnit);
  return realInDisplay / refIso;
}

/**
 * Returns pixels (on current rendered page height) per 1 displayUnit.
 */
export function getPixelsPerDisplayUnit(
  calibration: PageCalibration,
  displayUnit: MeasurementUnit,
  currentPageHeightPx?: number
): number | null {
  const realPerHeight = getScaleFactorPerHeight(calibration, displayUnit);
  if (!realPerHeight || realPerHeight <= 0) return null;
  const heightPx = currentPageHeightPx ?? calibration.pageHeightPx;
  return heightPx / realPerHeight;
}

export function formatNumeric(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1000) return value.toFixed(1);
  if (abs >= 100) return value.toFixed(1);
  if (abs >= 10) return value.toFixed(2);
  if (abs >= 1) return value.toFixed(2);
  return value.toFixed(3);
}

export function formatDistanceLabel(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage
): { value: number; text: string; calibrated: boolean } {
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  if (calibration) {
    const scalePerHeight = getScaleFactorPerHeight(calibration, displayUnit);
    if (scalePerHeight !== null) {
      const iso = isotropicDistance(p1, p2, aspect);
      const val = iso * scalePerHeight;
      const unitShort = TRANSLATIONS[language].units[displayUnit].short;
      return {
        value: val,
        text: `${formatNumeric(val)} ${unitShort}`,
        calibrated: true,
      };
    }
  }
  const px = pixelDistance(p1, p2, pageWidthPx, pageHeightPx);
  return {
    value: px,
    text: `${Math.round(px)} px`,
    calibrated: false,
  };
}

export interface CircularArcSolution {
  isCollinear: boolean;
  centerNorm: NormalizedPoint;
  radiusIso: number;
  sweepRad: number;
  sweepDeg: number;
  arcLengthIso: number;
  svgLargeArc: 0 | 1;
  svgSweepFlag: 0 | 1;
  midPoint: NormalizedPoint;
  samplePoints: (steps?: number) => NormalizedPoint[];
}

/**
 * Solves the unique circular arc in isotropic space passing through p1 -> apex -> p2.
 */
export function solveCircularArcFromThreePoints(
  p1: NormalizedPoint,
  apex: NormalizedPoint,
  p2: NormalizedPoint,
  aspectRatio: number
): CircularArcSolution {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const x1 = p1.x * aspect;
  const y1 = p1.y;
  const x2 = apex.x * aspect;
  const y2 = apex.y;
  const x3 = p2.x * aspect;
  const y3 = p2.y;

  const d = 2 * (x1 * (y2 - y3) + x2 * (y3 - y1) + x3 * (y1 - y2));
  const chordIso = Math.hypot(x3 - x1, y3 - y1);

  const fallback = (): CircularArcSolution => {
    const mid = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
    return {
      isCollinear: true,
      centerNorm: mid,
      radiusIso: 0,
      sweepRad: 0,
      sweepDeg: 0,
      arcLengthIso: chordIso,
      svgLargeArc: 0,
      svgSweepFlag: 1,
      midPoint: apex,
      samplePoints: () => [p1, apex, p2],
    };
  };

  if (Math.abs(d) < 1e-8 || chordIso < 1e-8) {
    return fallback();
  }

  const sq1 = x1 * x1 + y1 * y1;
  const sq2 = x2 * x2 + y2 * y2;
  const sq3 = x3 * x3 + y3 * y3;

  const cx = (sq1 * (y2 - y3) + sq2 * (y3 - y1) + sq3 * (y1 - y2)) / d;
  const cy = (sq1 * (x3 - x2) + sq2 * (x1 - x3) + sq3 * (x2 - x1)) / d;
  const radiusIso = Math.hypot(x1 - cx, y1 - cy);

  if (!Number.isFinite(radiusIso) || radiusIso > chordIso * 40 || radiusIso < 1e-6) {
    return fallback();
  }

  const TWO_PI = Math.PI * 2;
  const normAngle = (a: number) => ((a % TWO_PI) + TWO_PI) % TWO_PI;

  const a1 = Math.atan2(y1 - cy, x1 - cx);
  const aMid = Math.atan2(y2 - cy, x2 - cx);
  const a3 = Math.atan2(y3 - cy, x3 - cx);

  const ccwTotal = normAngle(a3 - a1);
  const ccwMid = normAngle(aMid - a1);
  const sweepSigned = ccwMid <= ccwTotal ? ccwTotal : ccwTotal - TWO_PI;
  const sweepRad = Math.abs(sweepSigned);
  const svgLargeArc: 0 | 1 = sweepRad > Math.PI ? 1 : 0;
  const svgSweepFlag: 0 | 1 = sweepSigned >= 0 ? 1 : 0;

  const pointAtFraction = (t: number): NormalizedPoint => {
    const a = a1 + sweepSigned * t;
    return {
      x: (cx + Math.cos(a) * radiusIso) / aspect,
      y: cy + Math.sin(a) * radiusIso,
    };
  };

  return {
    isCollinear: false,
    centerNorm: { x: cx / aspect, y: cy },
    radiusIso,
    sweepRad,
    sweepDeg: Math.round((sweepRad * 180) / Math.PI),
    arcLengthIso: radiusIso * sweepRad,
    svgLargeArc,
    svgSweepFlag,
    midPoint: pointAtFraction(0.5),
    samplePoints: (steps = 14) => {
      const n = Math.max(2, steps);
      const pts: NormalizedPoint[] = [];
      for (let i = 0; i <= n; i++) {
        pts.push(pointAtFraction(i / n));
      }
      return pts;
    },
  };
}

/**
 * Builds an SVG `d` path string for an open polyline that may contain `ELBOW_ARC` segments.
 */
export function buildSvgPathWithCurves(
  points: NormalizedPoint[],
  segmentCurves: DuctSegmentCurve[] | undefined,
  widthPx: number,
  heightPx: number
): string {
  if (points.length === 0) return '';
  const aspect = widthPx / Math.max(1, heightPx);
  const curveBySeg = new Map<number, DuctSegmentCurve>();
  if (segmentCurves) {
    for (const c of segmentCurves) curveBySeg.set(c.segmentIndex, c);
  }

  const cmds: string[] = [
    `M ${(points[0].x * widthPx).toFixed(2)} ${(points[0].y * heightPx).toFixed(2)}`,
  ];

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const endX = (p2.x * widthPx).toFixed(2);
    const endY = (p2.y * heightPx).toFixed(2);
    const curve = curveBySeg.get(i);
    if (curve?.kind === 'ELBOW_ARC' && curve.apex) {
      const arc = solveCircularArcFromThreePoints(p1, curve.apex, p2, aspect);
      if (!arc.isCollinear && arc.radiusIso > 1e-6) {
        const rPx = (arc.radiusIso * heightPx).toFixed(2);
        cmds.push(`A ${rPx} ${rPx} 0 ${arc.svgLargeArc} ${arc.svgSweepFlag} ${endX} ${endY}`);
        continue;
      }
    }
    cmds.push(`L ${endX} ${endY}`);
  }
  return cmds.join(' ');
}

export interface DoubleWallDuctSvgData {
  leftWallPath: string;
  rightWallPath: string;
  casingPolygonPath: string;
  effectiveWidthPx: number;
  leftWallPoints: Array<{ x: number; y: number }>;
  rightWallPoints: Array<{ x: number; y: number }>;
}

/**
 * Generates left/right double-wall SVG polyline paths and closed translucent casing polygon
 * from a calibrated duct run's cross-section width/diameter, supporting `ELBOW_ARC` curves
 * and conical `REDUCER` tapers.
 */
export function buildDoubleWallDuctSvgData(
  points: NormalizedPoint[],
  segmentCurves: DuctSegmentCurve[] | undefined,
  baseWidthMm: number | undefined,
  baseDiameterMm: number | undefined,
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' | undefined,
  calibration: PageCalibration | undefined,
  pageWidthPx: number,
  pageHeightPx: number,
  segmentWidthsMm?: Array<number | undefined>
): DoubleWallDuctSvgData | null {
  if (points.length < 2) return null;
  const rawMmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const mmPerHeight =
    rawMmPerHeight && rawMmPerHeight > 0 ? rawMmPerHeight : 14000;

  const isRound = shape === 'ROUND' || shape === 'FLEX';
  const fallbackWidthMm = isRound
    ? baseDiameterMm && baseDiameterMm > 0
      ? baseDiameterMm
      : baseWidthMm
    : baseWidthMm && baseWidthMm > 0
      ? baseWidthMm
      : baseDiameterMm;

  const firstSegW = segmentWidthsMm?.[0];
  const startWidthMm = firstSegW && firstSegW > 0 ? firstSegW : fallbackWidthMm;

  if (!startWidthMm || startWidthMm <= 0) return null;

  const pxPerMm = pageHeightPx / mmPerHeight;
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const curveBySeg = new Map<number, DuctSegmentCurve>();
  if (segmentCurves) {
    for (const c of segmentCurves) curveBySeg.set(c.segmentIndex, c);
  }

  interface SampleNode {
    x: number;
    y: number;
    halfW: number;
    shiftPx: number;
  }
  const nodes: SampleNode[] = [];
  let currW = startWidthMm;
  let currShiftPx = 0;
  let lastNodeHalfW: number | null = null;
  const clampHalfPx = (wMm: number) => Math.max(2, Math.min(360, wMm * 0.5 * pxPerMm));

  for (let i = 0; i < points.length - 1; i++) {
    const p1 = points[i];
    const p2 = points[i + 1];
    const curve = curveBySeg.get(i);
    const explicitSegW = segmentWidthsMm?.[i];
    const segStartW = explicitSegW && explicitSegW > 0 ? explicitSegW : currW;
    const nextW =
      curve?.kind === 'REDUCER'
        ? curve.endDiameterMm && !curve.endWidthMm
          ? curve.endDiameterMm
          : curve.endWidthMm && !curve.endDiameterMm
            ? curve.endWidthMm
            : isRound
              ? curve.endDiameterMm || curve.endWidthMm || segStartW
              : curve.endWidthMm || curve.endDiameterMm || segStartW
        : segStartW;

    const hw1 = clampHalfPx(segStartW);
    const hw2 = clampHalfPx(nextW);
    const deltaHalf = hw2 - hw1;
    let nextShiftPx = currShiftPx;
    if (curve?.kind === 'REDUCER') {
      if (curve.eccentricSide === 'LEFT') {
        nextShiftPx = currShiftPx + deltaHalf;
      } else if (curve.eccentricSide === 'RIGHT') {
        nextShiftPx = currShiftPx - deltaHalf;
      }
    }

    let segSamples: NormalizedPoint[] | null = null;
    if (curve?.kind === 'ELBOW_ARC' && curve.apex) {
      const arc = solveCircularArcFromThreePoints(p1, curve.apex, p2, aspect);
      if (!arc.isCollinear && arc.radiusIso > 1e-6) {
        segSamples = arc.samplePoints(12);
      }
    }

    if (segSamples && segSamples.length >= 2) {
      const lastIdx = segSamples.length - 1;
      for (let s = 0; s <= lastIdx; s++) {
        if (i > 0 && s === 0) continue;
        const frac = s / lastIdx;
        nodes.push({
          x: segSamples[s].x * pageWidthPx,
          y: segSamples[s].y * pageHeightPx,
          halfW: hw1 + (hw2 - hw1) * frac,
          shiftPx: currShiftPx + (nextShiftPx - currShiftPx) * frac,
        });
      }
    } else {
      if (i === 0 || (lastNodeHalfW !== null && Math.abs(hw1 - lastNodeHalfW) > 0.25)) {
        nodes.push({
          x: p1.x * pageWidthPx,
          y: p1.y * pageHeightPx,
          halfW: hw1,
          shiftPx: currShiftPx,
        });
      }
      nodes.push({
        x: p2.x * pageWidthPx,
        y: p2.y * pageHeightPx,
        halfW: hw2,
        shiftPx: nextShiftPx,
      });
    }
    currW = nextW;
    currShiftPx = nextShiftPx;
    lastNodeHalfW = hw2;
  }

  if (nodes.length < 2) return null;

  const leftPts: { x: number; y: number }[] = [];
  const rightPts: { x: number; y: number }[] = [];

  for (let i = 0; i < nodes.length; i++) {
    const prev = i > 0 ? nodes[i - 1] : null;
    const curr = nodes[i];
    const next = i < nodes.length - 1 ? nodes[i + 1] : null;

    let n1x = 0;
    let n1y = 0;
    let has1 = false;
    if (prev) {
      const dx = curr.x - prev.x;
      const dy = curr.y - prev.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-4) {
        n1x = -dy / len;
        n1y = dx / len;
        has1 = true;
      }
    }

    let n2x = 0;
    let n2y = 0;
    let has2 = false;
    if (next) {
      const dx = next.x - curr.x;
      const dy = next.y - curr.y;
      const len = Math.hypot(dx, dy);
      if (len > 1e-4) {
        n2x = -dy / len;
        n2y = dx / len;
        has2 = true;
      }
    }

    let nx = 0;
    let ny = -1;
    let miterScale = 1;
    if (has1 && has2) {
      const bx = n1x + n2x;
      const by = n1y + n2y;
      const bLen = Math.hypot(bx, by);
      if (bLen > 1e-4) {
        nx = bx / bLen;
        ny = by / bLen;
        const dot = nx * n1x + ny * n1y;
        miterScale = dot > 0.35 ? Math.min(2.1, 1 / dot) : 1.5;
      } else {
        nx = n1x;
        ny = n1y;
      }
    } else if (has1) {
      nx = n1x;
      ny = n1y;
    } else if (has2) {
      nx = n2x;
      ny = n2y;
    }

    const leftOffset = (curr.shiftPx + curr.halfW) * miterScale;
    const rightOffset = (curr.shiftPx - curr.halfW) * miterScale;
    leftPts.push({ x: curr.x + nx * leftOffset, y: curr.y + ny * leftOffset });
    rightPts.push({ x: curr.x + nx * rightOffset, y: curr.y + ny * rightOffset });
  }

  const fmt = (p: { x: number; y: number }) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
  const leftWallPath = leftPts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${fmt(p)}`)
    .join(' ');
  const rightWallPath = rightPts
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${fmt(p)}`)
    .join(' ');
  const reversedRight = [...rightPts].reverse().map((p) => `L ${fmt(p)}`).join(' ');
  const casingPolygonPath = `${leftWallPath} ${reversedRight} Z`;

  return {
    leftWallPath,
    rightWallPath,
    casingPolygonPath,
    effectiveWidthPx: clampHalfPx(startWidthMm) * 2,
    leftWallPoints: leftPts,
    rightWallPoints: rightPts,
  };
}

export function findSegmentMidpointHandle(
  normPt: NormalizedPoint,
  points: NormalizedPoint[],
  segmentCurves: DuctSegmentCurve[] | undefined,
  pageWidthScreenPx: number,
  pageHeightScreenPx: number,
  closed = false,
  tolerancePx = 13
): { segmentIndex: number; point: NormalizedPoint } | null {
  if (points.length < 2) return null;
  const aspect = pageWidthScreenPx / Math.max(1, pageHeightScreenPx);
  const curveBySeg = new Map<number, DuctSegmentCurve>();
  if (segmentCurves) {
    for (const c of segmentCurves) curveBySeg.set(c.segmentIndex, c);
  }
  const sx = normPt.x * pageWidthScreenPx;
  const sy = normPt.y * pageHeightScreenPx;
  const count = closed ? points.length : points.length - 1;

  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const curve = curveBySeg.get(i);
    const mid =
      curve?.kind === 'ELBOW_ARC' && curve.apex
        ? solveCircularArcFromThreePoints(a, curve.apex, b, aspect).midPoint
        : { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
    const dist = Math.hypot(sx - mid.x * pageWidthScreenPx, sy - mid.y * pageHeightScreenPx);
    if (dist <= tolerancePx) {
      return { segmentIndex: i, point: mid };
    }
  }
  return null;
}

export interface PolylineMetrics {
  totalValue: number;
  text: string;
  calibrated: boolean;
  labelAnchor: NormalizedPoint;
  segmentDistances: { value: number; text: string; mid: NormalizedPoint }[];
}

/**
 * Computes cumulative distance across a multi-vertex open polyline (`DISTANCE`)
 * plus individual segment lengths and an arc-length midpoint label anchor,
 * supporting curved `ELBOW_ARC` segments when `segmentCurves` is provided.
 */
export function computePolylineMetrics(
  points: NormalizedPoint[],
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage,
  segmentCurves?: DuctSegmentCurve[]
): PolylineMetrics {
  if (points.length < 2) {
    return {
      totalValue: 0,
      text: '0',
      calibrated: Boolean(calibration),
      labelAnchor: points[0] ?? { x: 0.5, y: 0.5 },
      segmentDistances: [],
    };
  }

  const curveBySeg = new Map<number, DuctSegmentCurve>();
  if (segmentCurves) {
    for (const c of segmentCurves) curveBySeg.set(c.segmentIndex, c);
  }

  let totalValue = 0;
  let allCalibrated = Boolean(calibration);
  const segLengthsIso: number[] = [];
  const segSamples: (NormalizedPoint[] | null)[] = [];
  let totalIso = 0;
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const scalePerHeight = calibration ? getScaleFactorPerHeight(calibration, displayUnit) : null;
  const unitShort = TRANSLATIONS[language].units[displayUnit].short;
  const segmentDistances: { value: number; text: string; mid: NormalizedPoint }[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const curve = curveBySeg.get(i);
    if (curve?.kind === 'ELBOW_ARC' && curve.apex) {
      const arc = solveCircularArcFromThreePoints(a, curve.apex, b, aspect);
      const iso = arc.arcLengthIso;
      let val: number;
      let text: string;
      if (calibration && scalePerHeight !== null) {
        val = iso * scalePerHeight;
        text = `${formatNumeric(val)} ${unitShort}`;
      } else {
        allCalibrated = false;
        val = iso * pageHeightPx;
        text = `${Math.round(val)} px`;
      }
      totalValue += val;
      segLengthsIso.push(iso);
      segSamples.push(arc.isCollinear ? null : arc.samplePoints(14));
      totalIso += iso;
      segmentDistances.push({
        value: val,
        text,
        mid: arc.midPoint,
      });
      continue;
    }

    const segLabel = formatDistanceLabel(
      a,
      b,
      pageWidthPx,
      pageHeightPx,
      calibration,
      displayUnit,
      language
    );
    if (!segLabel.calibrated) allCalibrated = false;
    totalValue += segLabel.value;
    const iso = isotropicDistance(a, b, aspect);
    segLengthsIso.push(iso);
    segSamples.push(null);
    totalIso += iso;
    segmentDistances.push({
      value: segLabel.value,
      text: segLabel.text,
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    });
  }

  // Arc-length midpoint anchor along the polyline (or curved arc)
  let labelAnchor: NormalizedPoint = {
    x: (points[0].x + points[points.length - 1].x) / 2,
    y: (points[0].y + points[points.length - 1].y) / 2,
  };
  if (totalIso > 1e-9) {
    const halfIso = totalIso * 0.5;
    let accum = 0;
    for (let i = 0; i < segLengthsIso.length; i++) {
      const segIso = segLengthsIso[i];
      if (accum + segIso >= halfIso && segIso > 1e-9) {
        const t = (halfIso - accum) / segIso;
        const samples = segSamples[i];
        if (samples && samples.length >= 2) {
          const idxF = t * (samples.length - 1);
          const idx0 = Math.min(samples.length - 2, Math.floor(idxF));
          const subT = idxF - idx0;
          labelAnchor = {
            x: samples[idx0].x + (samples[idx0 + 1].x - samples[idx0].x) * subT,
            y: samples[idx0].y + (samples[idx0 + 1].y - samples[idx0].y) * subT,
          };
        } else {
          const a = points[i];
          const b = points[i + 1];
          labelAnchor = {
            x: a.x + (b.x - a.x) * t,
            y: a.y + (b.y - a.y) * t,
          };
        }
        break;
      }
      accum += segIso;
    }
  }

  const text = allCalibrated
    ? `${formatNumeric(totalValue)} ${unitShort}`
    : `${Math.round(totalValue)} px`;

  return {
    totalValue,
    text,
    calibrated: allCalibrated,
    labelAnchor,
    segmentDistances,
  };
}

/**
 * Angle at vertex (points[1]) between rays vertex->p1 and vertex->p2 in degrees [0..180].
 */
export function computeAngleDegrees(
  p1: NormalizedPoint,
  vertex: NormalizedPoint,
  p2: NormalizedPoint,
  aspectRatio: number
): number {
  const v1x = (p1.x - vertex.x) * aspectRatio;
  const v1y = p1.y - vertex.y;
  const v2x = (p2.x - vertex.x) * aspectRatio;
  const v2y = p2.y - vertex.y;
  const a1 = Math.atan2(v1y, v1x);
  const a2 = Math.atan2(v2y, v2x);
  let diff = Math.abs(a2 - a1);
  if (diff > Math.PI) diff = 2 * Math.PI - diff;
  return (diff * 180) / Math.PI;
}

/**
 * Shoelace area and perimeter of a closed polygon in normalized coordinates.
 */
export function computePolygonMetrics(
  points: NormalizedPoint[],
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage,
  segmentCurves?: DuctSegmentCurve[]
): {
  areaValue: number;
  perimeterValue: number;
  areaText: string;
  perimeterText: string;
  centroid: NormalizedPoint;
  calibrated: boolean;
} {
  if (points.length < 3) {
    return {
      areaValue: 0,
      perimeterValue: 0,
      areaText: '0',
      perimeterText: '0',
      centroid: points[0] ?? { x: 0.5, y: 0.5 },
      calibrated: Boolean(calibration),
    };
  }

  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const curveMap = new Map<number, DuctSegmentCurve>();
  if (segmentCurves) {
    for (const sc of segmentCurves) {
      if (sc.kind === 'ELBOW_ARC' && sc.apex) {
        curveMap.set(sc.segmentIndex, sc);
      }
    }
  }

  // Shoelace in isotropic space
  let doubleAreaIso = 0;
  let perimeterIso = 0;
  let cx = 0;
  let cy = 0;
  let totalSampleCount = 0;

  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const curve = curveMap.get(i);

    if (curve && curve.apex) {
      const arcSol = solveCircularArcFromThreePoints(a, curve.apex, b, aspect);
      if (!arcSol.isCollinear) {
        perimeterIso += arcSol.arcLengthIso;
        const arcPts = arcSol.samplePoints(16);
        for (let k = 0; k < arcPts.length - 1; k++) {
          const pA = arcPts[k];
          const pB = arcPts[k + 1];
          const ax = pA.x * aspect;
          const ay = pA.y;
          const bx = pB.x * aspect;
          const by = pB.y;
          doubleAreaIso += ax * by - bx * ay;
          cx += pA.x;
          cy += pA.y;
          totalSampleCount++;
        }
        continue;
      }
    }

    const ax = a.x * aspect;
    const ay = a.y;
    const bx = b.x * aspect;
    const by = b.y;
    doubleAreaIso += ax * by - bx * ay;
    perimeterIso += Math.hypot(bx - ax, by - ay);
    cx += a.x;
    cy += a.y;
    totalSampleCount++;
  }

  const areaIso = Math.abs(doubleAreaIso) / 2;
  const centroid = {
    x: totalSampleCount > 0 ? cx / totalSampleCount : points[0].x,
    y: totalSampleCount > 0 ? cy / totalSampleCount : points[0].y,
  };

  if (calibration) {
    const scalePerHeight = getScaleFactorPerHeight(calibration, displayUnit);
    if (scalePerHeight !== null) {
      const areaReal = areaIso * scalePerHeight * scalePerHeight;
      const perimeterReal = perimeterIso * scalePerHeight;
      const areaUnit = TRANSLATIONS[language].areaUnits[displayUnit];
      const lenUnit = TRANSLATIONS[language].units[displayUnit].short;
      return {
        areaValue: areaReal,
        perimeterValue: perimeterReal,
        areaText: `${formatNumeric(areaReal)} ${areaUnit}`,
        perimeterText: `${formatNumeric(perimeterReal)} ${lenUnit}`,
        centroid,
        calibrated: true,
      };
    }
  }

  const areaPx = areaIso * pageHeightPx * pageHeightPx;
  const perimeterPx = perimeterIso * pageHeightPx;
  return {
    areaValue: areaPx,
    perimeterValue: perimeterPx,
    areaText: `${Math.round(areaPx).toLocaleString()} px²`,
    perimeterText: `${Math.round(perimeterPx)} px`,
    centroid,
    calibrated: false,
  };
}

export interface ThreePointArcResult {
  valid: boolean;
  centerIso: { x: number; y: number } | null;
  centerNorm: NormalizedPoint | null;
  radiusIso: number;
  startAngle: number;
  sweepRad: number;
  sweepDeg: number;
  largeArcFlag: 0 | 1;
  sweepFlag: 0 | 1;
  arcLengthIso: number;
  chordIso: number;
  sagittaIso: number;
}

/**
 * Fits a circular arc passing sequentially through p1 -> mid -> p2 in isotropic normalized coordinates.
 * Handles screen Y-down orientation cleanly for SVG `A` flags.
 */
export function computeArcFromThreePoints(
  p1: NormalizedPoint,
  mid: NormalizedPoint,
  p2: NormalizedPoint,
  aspectRatio: number
): ThreePointArcResult {
  const aspect = Math.max(1e-6, aspectRatio);
  const ax = p1.x * aspect;
  const ay = p1.y;
  const bx = mid.x * aspect;
  const by = mid.y;
  const cx = p2.x * aspect;
  const cy = p2.y;

  const chordIso = Math.hypot(cx - ax, cy - ay);
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));

  if (Math.abs(d) < 1e-8) {
    return {
      valid: false,
      centerIso: null,
      centerNorm: null,
      radiusIso: 0,
      startAngle: 0,
      sweepRad: 0,
      sweepDeg: 0,
      largeArcFlag: 0,
      sweepFlag: 1,
      arcLengthIso: Math.hypot(bx - ax, by - ay) + Math.hypot(cx - bx, cy - by),
      chordIso,
      sagittaIso: 0,
    };
  }

  const aSq = ax * ax + ay * ay;
  const bSq = bx * bx + by * by;
  const cSq = cx * cx + cy * cy;
  const ux = (aSq * (by - cy) + bSq * (cy - ay) + cSq * (ay - by)) / d;
  const uy = (aSq * (cx - bx) + bSq * (ax - cx) + cSq * (bx - ax)) / d;
  const radiusIso = Math.hypot(ax - ux, ay - uy);

  if (!Number.isFinite(radiusIso) || radiusIso > 250 || radiusIso < 1e-7) {
    return {
      valid: false,
      centerIso: null,
      centerNorm: null,
      radiusIso: 0,
      startAngle: 0,
      sweepRad: 0,
      sweepDeg: 0,
      largeArcFlag: 0,
      sweepFlag: 1,
      arcLengthIso: Math.hypot(bx - ax, by - ay) + Math.hypot(cx - bx, cy - by),
      chordIso,
      sagittaIso: 0,
    };
  }

  const TWO_PI = Math.PI * 2;
  const normAng = (ang: number) => ((ang % TWO_PI) + TWO_PI) % TWO_PI;
  const a1 = Math.atan2(ay - uy, ax - ux);
  const aM = Math.atan2(by - uy, bx - ux);
  const a2 = Math.atan2(cy - uy, cx - ux);

  const dM = normAng(aM - a1);
  const d2 = normAng(a2 - a1);

  const goesPositive = dM <= d2;
  const signedSweep = goesPositive ? d2 : d2 - TWO_PI;
  const sweepRad = Math.abs(signedSweep);
  const largeArcFlag: 0 | 1 = sweepRad > Math.PI ? 1 : 0;
  const sweepFlag: 0 | 1 = goesPositive ? 1 : 0;
  const arcLengthIso = radiusIso * sweepRad;
  const halfChord = Math.min(radiusIso, chordIso * 0.5);
  const sagittaIso = radiusIso - Math.sqrt(Math.max(0, radiusIso * radiusIso - halfChord * halfChord));

  return {
    valid: true,
    centerIso: { x: ux, y: uy },
    centerNorm: { x: ux / aspect, y: uy },
    radiusIso,
    startAngle: a1,
    sweepRad: signedSweep,
    sweepDeg: (sweepRad * 180) / Math.PI,
    largeArcFlag,
    sweepFlag,
    arcLengthIso,
    chordIso,
    sagittaIso,
  };
}

export function sampleThreePointArcNorm(
  p1: NormalizedPoint,
  mid: NormalizedPoint,
  p2: NormalizedPoint,
  aspectRatio: number,
  steps = 28
): NormalizedPoint[] {
  const arc = computeArcFromThreePoints(p1, mid, p2, aspectRatio);
  if (!arc.valid || !arc.centerIso) {
    return [p1, mid, p2];
  }
  const aspect = Math.max(1e-6, aspectRatio);
  const pts: NormalizedPoint[] = [];
  const count = Math.max(6, steps);
  for (let i = 0; i <= count; i++) {
    const ang = arc.startAngle + (arc.sweepRad * i) / count;
    pts.push({
      x: (arc.centerIso.x + Math.cos(ang) * arc.radiusIso) / aspect,
      y: arc.centerIso.y + Math.sin(ang) * arc.radiusIso,
    });
  }
  return pts;
}

export function computePolylineMetricsIso(
  points: NormalizedPoint[],
  closed: boolean,
  aspectRatio: number
): { lengthIso: number; areaIso: number; centroid: NormalizedPoint } {
  if (points.length === 0) {
    return { lengthIso: 0, areaIso: 0, centroid: { x: 0.5, y: 0.5 } };
  }
  if (points.length === 1) {
    return { lengthIso: 0, areaIso: 0, centroid: { ...points[0] } };
  }
  const aspect = Math.max(1e-6, aspectRatio);
  let lengthIso = 0;
  let doubleAreaIso = 0;
  let cx = 0;
  let cy = 0;
  const limit = closed ? points.length : points.length - 1;
  for (let i = 0; i < points.length; i++) {
    cx += points[i].x;
    cy += points[i].y;
    if (i < limit) {
      const a = points[i];
      const b = points[(i + 1) % points.length];
      const ax = a.x * aspect;
      const ay = a.y;
      const bx = b.x * aspect;
      const by = b.y;
      lengthIso += Math.hypot(bx - ax, by - ay);
      if (closed && points.length >= 3) {
        doubleAreaIso += ax * by - bx * ay;
      }
    }
  }
  return {
    lengthIso,
    areaIso: closed && points.length >= 3 ? Math.abs(doubleAreaIso) / 2 : 0,
    centroid: { x: cx / points.length, y: cy / points.length },
  };
}

export interface ComputedCurveMetrics {
  lengthValue: number;
  lengthText: string;
  radiusValue?: number;
  radiusText?: string;
  diameterText?: string;
  heelRadiusValue?: number;
  heelRadiusText?: string;
  heelLengthValue?: number;
  heelLengthText?: string;
  areaValue?: number;
  areaText?: string;
  sweepDeg?: number;
  chordText?: string;
  centerNorm: NormalizedPoint;
  labelAnchorNorm: NormalizedPoint;
  calibrated: boolean;
}

export function computeCurveMeasurementMetrics(
  item: MeasurementItem,
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage
): ComputedCurveMetrics {
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const meta = item.curveMeta;
  const pts = item.points;

  let lengthIso = meta?.lengthIso;
  let radiusIso = meta?.radiusIso;
  let areaIso = meta?.areaIso;
  let sweepDeg = meta?.sweepDeg;
  let chordIso = meta?.chordIso;
  let centerNorm: NormalizedPoint = meta?.center ?? pts[0] ?? { x: 0.5, y: 0.5 };
  let labelAnchorNorm: NormalizedPoint = pts[Math.floor(pts.length / 2)] ?? centerNorm;

  const isManualThreePtArc =
    pts.length === 3 && (!meta || (meta.kind === 'ARC' && meta.lengthIso === undefined));

  if (isManualThreePtArc) {
    const arc = computeArcFromThreePoints(pts[0], pts[1], pts[2], aspect);
    lengthIso = arc.arcLengthIso;
    chordIso = arc.chordIso;
    if (arc.valid) {
      radiusIso = arc.radiusIso;
      sweepDeg = arc.sweepDeg;
      if (arc.centerNorm) centerNorm = arc.centerNorm;
    }
    labelAnchorNorm = pts[1];
  } else if (lengthIso === undefined) {
    const poly = computePolylineMetricsIso(pts, Boolean(meta?.closed), aspect);
    lengthIso = poly.lengthIso;
    areaIso = poly.areaIso > 0 ? poly.areaIso : undefined;
    labelAnchorNorm = meta?.closed ? poly.centroid : pts[Math.floor(pts.length / 2)] ?? poly.centroid;
  } else if (pts.length >= 2 && meta?.kind === 'CIRCLE' && meta.center) {
    labelAnchorNorm = meta.center;
  } else if (pts.length >= 2) {
    if (meta?.closed) {
      let sx = 0;
      let sy = 0;
      for (const p of pts) {
        sx += p.x;
        sy += p.y;
      }
      labelAnchorNorm = { x: sx / pts.length, y: sy / pts.length };
    } else {
      labelAnchorNorm = pts[Math.floor(pts.length / 2)];
    }
  }

  const safeLenIso = lengthIso ?? 0;
  const scalePerHeight = calibration ? getScaleFactorPerHeight(calibration, displayUnit) : null;
  const lenUnit = TRANSLATIONS[language].units[displayUnit].short;
  const areaUnit = TRANSLATIONS[language].areaUnits[displayUnit];

  const isOpenArc = !meta?.closed && (meta?.kind === 'ARC' || meta?.kind === undefined);

  if (scalePerHeight !== null) {
    const lengthValue = safeLenIso * scalePerHeight;
    const radiusValue = radiusIso !== undefined ? radiusIso * scalePerHeight : undefined;
    const areaValue = areaIso !== undefined && areaIso > 0 ? areaIso * scalePerHeight * scalePerHeight : undefined;
    const chordVal = chordIso !== undefined ? chordIso * scalePerHeight : undefined;
    let heelRadiusValue = isOpenArc ? radiusValue : undefined;
    let heelLengthValue = isOpenArc ? lengthValue : undefined;
    if (isOpenArc && radiusValue !== undefined && meta?.ductWidthMm && meta.ductWidthMm > 0) {
      const unitScaleMm =
        displayUnit === 'mm'
          ? 1
          : displayUnit === 'cm'
            ? 10
            : displayUnit === 'm'
              ? 1000
              : displayUnit === 'in'
                ? 25.4
                : 304.8;
      const halfWidthInDisplayUnit = (meta.ductWidthMm * 0.5) / unitScaleMm;
      heelRadiusValue = radiusValue + halfWidthInDisplayUnit;
      const sweepRad =
        sweepDeg !== undefined && Number.isFinite(sweepDeg) && sweepDeg > 0
          ? (sweepDeg * Math.PI) / 180
          : radiusValue > 0
            ? lengthValue / radiusValue
            : Math.PI / 2;
      heelLengthValue = heelRadiusValue * sweepRad;
    }
    return {
      lengthValue,
      lengthText: `${formatNumeric(lengthValue)} ${lenUnit}`,
      radiusValue,
      radiusText: radiusValue !== undefined ? `${formatNumeric(radiusValue)} ${lenUnit}` : undefined,
      diameterText: radiusValue !== undefined ? `${formatNumeric(radiusValue * 2)} ${lenUnit}` : undefined,
      heelRadiusValue,
      heelRadiusText: heelRadiusValue !== undefined ? `${formatNumeric(heelRadiusValue)} ${lenUnit}` : undefined,
      heelLengthValue,
      heelLengthText: heelLengthValue !== undefined ? `${formatNumeric(heelLengthValue)} ${lenUnit}` : undefined,
      areaValue,
      areaText: areaValue !== undefined ? `${formatNumeric(areaValue)} ${areaUnit}` : undefined,
      sweepDeg,
      chordText: chordVal !== undefined ? `${formatNumeric(chordVal)} ${lenUnit}` : undefined,
      centerNorm,
      labelAnchorNorm,
      calibrated: true,
    };
  }

  const lengthPx = safeLenIso * pageHeightPx;
  const radiusPx = radiusIso !== undefined ? radiusIso * pageHeightPx : undefined;
  const areaPx = areaIso !== undefined && areaIso > 0 ? areaIso * pageHeightPx * pageHeightPx : undefined;
  const chordPx = chordIso !== undefined ? chordIso * pageHeightPx : undefined;
  return {
    lengthValue: lengthPx,
    lengthText: `${Math.round(lengthPx)} px`,
    radiusValue: radiusPx,
    radiusText: radiusPx !== undefined ? `${Math.round(radiusPx)} px` : undefined,
    diameterText: radiusPx !== undefined ? `${Math.round(radiusPx * 2)} px` : undefined,
    ...(isOpenArc
      ? {
          heelRadiusValue: radiusPx,
          heelRadiusText: radiusPx !== undefined ? `${Math.round(radiusPx)} px` : undefined,
          heelLengthValue: lengthPx,
          heelLengthText: `${Math.round(lengthPx)} px`,
        }
      : {}),
    areaValue: areaPx,
    areaText: areaPx !== undefined ? `${Math.round(areaPx).toLocaleString()} px²` : undefined,
    sweepDeg,
    chordText: chordPx !== undefined ? `${Math.round(chordPx)} px` : undefined,
    centerNorm,
    labelAnchorNorm,
    calibrated: false,
  };
}

export function pointToSegmentDistancePx(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function isPointInPolygonNorm(pt: NormalizedPoint, polygon: NormalizedPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface HitTarget {
  kind: 'CALIBRATION_HANDLE' | 'CALIBRATION_BODY' | 'MEASUREMENT_HANDLE' | 'MEASUREMENT_BODY';
  itemId: string;
  pointIndex?: number;
  segmentIndex?: number;
}

function getDuctSegmentTolerancePx(
  segIdx: number,
  ductMeta: {
    shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    diameterMm?: number;
    segments?: {
      segmentIndex: number;
      shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
      widthMm?: number;
      diameterMm?: number;
    }[];
  } | undefined,
  calibration: PageCalibration | undefined,
  pageHeightScreenPx: number,
  baseTolerancePx: number
): number {
  if (!ductMeta || !calibration) return baseTolerancePx;
  const mmPerH = getScaleFactorPerHeight(calibration, 'mm');
  if (!mmPerH || mmPerH <= 0) return baseTolerancePx;
  const segSpec = ductMeta.segments?.find((s) => s.segmentIndex === segIdx);
  const effShape = segSpec?.shape ?? ductMeta.shape;
  const isRound = effShape === 'ROUND' || effShape === 'FLEX';
  const dimMm = isRound
    ? (segSpec?.diameterMm ?? ductMeta.diameterMm ?? segSpec?.widthMm ?? ductMeta.widthMm)
    : (segSpec?.widthMm ?? ductMeta.widthMm ?? segSpec?.diameterMm ?? ductMeta.diameterMm);
  if (!dimMm || !Number.isFinite(dimMm) || dimMm <= 0) return baseTolerancePx;
  const halfWidthPx = (dimMm / mmPerH) * pageHeightScreenPx * 0.5 + 4;
  return Math.max(baseTolerancePx, halfWidthPx);
}

export function findHitDuctSegmentIndex(
  normPt: NormalizedPoint,
  points: NormalizedPoint[],
  ductMeta: {
    shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    diameterMm?: number;
    segments?: {
      segmentIndex: number;
      shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
      widthMm?: number;
      diameterMm?: number;
    }[];
    segmentCurves?: DuctSegmentCurve[];
  } | undefined,
  calibration: PageCalibration | undefined,
  pageWidthScreenPx: number,
  pageHeightScreenPx: number,
  tolerancePx = 14
): number | null {
  if (points.length < 2) return null;
  const sx = normPt.x * pageWidthScreenPx;
  const sy = normPt.y * pageHeightScreenPx;
  const aspect = pageWidthScreenPx / Math.max(1, pageHeightScreenPx);
  const curveBySeg = new Map<number, DuctSegmentCurve>();
  if (ductMeta?.segmentCurves) {
    for (const c of ductMeta.segmentCurves) curveBySeg.set(c.segmentIndex, c);
  }

  let bestSegIdx: number | null = null;
  let bestScore = Infinity;

  for (let i = 0; i < points.length - 1; i++) {
    const segTol = getDuctSegmentTolerancePx(i, ductMeta, calibration, pageHeightScreenPx, tolerancePx);
    const curve = curveBySeg.get(i);
    let minSegDist = Infinity;

    if (curve?.kind === 'ELBOW_ARC' && curve.apex) {
      const arc = solveCircularArcFromThreePoints(points[i], curve.apex, points[i + 1], aspect);
      const samples = arc.samplePoints(10);
      for (let s = 0; s < samples.length - 1; s++) {
        const d = pointToSegmentDistancePx(
          sx,
          sy,
          samples[s].x * pageWidthScreenPx,
          samples[s].y * pageHeightScreenPx,
          samples[s + 1].x * pageWidthScreenPx,
          samples[s + 1].y * pageHeightScreenPx
        );
        if (d < minSegDist) minSegDist = d;
      }
    } else {
      minSegDist = pointToSegmentDistancePx(
        sx,
        sy,
        points[i].x * pageWidthScreenPx,
        points[i].y * pageHeightScreenPx,
        points[i + 1].x * pageWidthScreenPx,
        points[i + 1].y * pageHeightScreenPx
      );
    }

    if (minSegDist <= segTol && minSegDist < bestScore) {
      bestScore = minSegDist;
      bestSegIdx = i;
    }
  }

  return bestSegIdx;
}

export function getDuctSegmentAnchorNorm(
  points: NormalizedPoint[],
  segIdx: number,
  segmentCurves?: DuctSegmentCurve[],
  aspectRatio = 1
): NormalizedPoint | null {
  if (segIdx < 0 || segIdx + 1 >= points.length) return null;
  const a = points[segIdx];
  const b = points[segIdx + 1];
  const curve = segmentCurves?.find((c) => c.segmentIndex === segIdx);
  if (curve?.kind === 'ELBOW_ARC' && curve.apex) {
    return solveCircularArcFromThreePoints(a, curve.apex, b, aspectRatio).midPoint;
  }
  return { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
}

export function findHitTarget(
  normPt: NormalizedPoint,
  pageWidthScreenPx: number,
  pageHeightScreenPx: number,
  calibration: PageCalibration | undefined,
  measurements: MeasurementItem[],
  tolerancePx = 14
): HitTarget | null {
  const sx = normPt.x * pageWidthScreenPx;
  const sy = normPt.y * pageHeightScreenPx;

  // 1. Check measurement handles first (top-most first)
  for (let mIdx = measurements.length - 1; mIdx >= 0; mIdx--) {
    const item = measurements[mIdx];
    for (let pIdx = 0; pIdx < item.points.length; pIdx++) {
      const p = item.points[pIdx];
      const dist = Math.hypot(sx - p.x * pageWidthScreenPx, sy - p.y * pageHeightScreenPx);
      if (dist <= tolerancePx) {
        return { kind: 'MEASUREMENT_HANDLE', itemId: item.id, pointIndex: pIdx };
      }
    }
  }

  // 2. Check calibration handles
  if (calibration) {
    const d1 = Math.hypot(
      sx - calibration.p1.x * pageWidthScreenPx,
      sy - calibration.p1.y * pageHeightScreenPx
    );
    if (d1 <= tolerancePx) {
      return { kind: 'CALIBRATION_HANDLE', itemId: calibration.id, pointIndex: 0 };
    }
    const d2 = Math.hypot(
      sx - calibration.p2.x * pageWidthScreenPx,
      sy - calibration.p2.y * pageHeightScreenPx
    );
    if (d2 <= tolerancePx) {
      return { kind: 'CALIBRATION_HANDLE', itemId: calibration.id, pointIndex: 1 };
    }
  }

  // 3. Check measurement bodies
  for (let mIdx = measurements.length - 1; mIdx >= 0; mIdx--) {
    const item = measurements[mIdx];
    if (item.type === 'DISTANCE' && item.points.length >= 2) {
      const hitSegIdx = findHitDuctSegmentIndex(
        normPt,
        item.points,
        item.ductMeta ?? (item.segmentCurves ? { segmentCurves: item.segmentCurves } : undefined),
        calibration,
        pageWidthScreenPx,
        pageHeightScreenPx,
        tolerancePx
      );
      if (hitSegIdx !== null) {
        return { kind: 'MEASUREMENT_BODY', itemId: item.id, segmentIndex: hitSegIdx };
      }
    } else if (item.type === 'ANGLE' && item.points.length >= 3) {
      const d1 = pointToSegmentDistancePx(
        sx,
        sy,
        item.points[0].x * pageWidthScreenPx,
        item.points[0].y * pageHeightScreenPx,
        item.points[1].x * pageWidthScreenPx,
        item.points[1].y * pageHeightScreenPx
      );
      const d2 = pointToSegmentDistancePx(
        sx,
        sy,
        item.points[1].x * pageWidthScreenPx,
        item.points[1].y * pageHeightScreenPx,
        item.points[2].x * pageWidthScreenPx,
        item.points[2].y * pageHeightScreenPx
      );
      if (Math.min(d1, d2) <= tolerancePx) {
        return { kind: 'MEASUREMENT_BODY', itemId: item.id };
      }
    } else if (item.type === 'AREA' && item.points.length >= 3) {
      if (isPointInPolygonNorm(normPt, item.points)) {
        return { kind: 'MEASUREMENT_BODY', itemId: item.id };
      }
      for (let i = 0; i < item.points.length; i++) {
        const a = item.points[i];
        const b = item.points[(i + 1) % item.points.length];
        const d = pointToSegmentDistancePx(
          sx,
          sy,
          a.x * pageWidthScreenPx,
          a.y * pageHeightScreenPx,
          b.x * pageWidthScreenPx,
          b.y * pageHeightScreenPx
        );
        if (d <= tolerancePx) {
          return { kind: 'MEASUREMENT_BODY', itemId: item.id };
        }
      }
    } else if (item.type === 'CURVE' && item.points.length >= 2) {
      const aspect = pageWidthScreenPx / Math.max(1, pageHeightScreenPx);
      const isThreePt =
        item.points.length === 3 &&
        (!item.curveMeta || (item.curveMeta.kind === 'ARC' && item.curveMeta.lengthIso === undefined));
      const hitPts = isThreePt
        ? sampleThreePointArcNorm(item.points[0], item.points[1], item.points[2], aspect, 24)
        : item.points;
      const limit = item.curveMeta?.closed ? hitPts.length : hitPts.length - 1;
      for (let i = 0; i < limit; i++) {
        const a = hitPts[i];
        const b = hitPts[(i + 1) % hitPts.length];
        const d = pointToSegmentDistancePx(
          sx,
          sy,
          a.x * pageWidthScreenPx,
          a.y * pageHeightScreenPx,
          b.x * pageWidthScreenPx,
          b.y * pageHeightScreenPx
        );
        if (d <= tolerancePx) {
          return { kind: 'MEASUREMENT_BODY', itemId: item.id };
        }
      }
    } else if (item.type === 'NOTE' && item.points.length >= 1) {
      const p = item.points[0];
      const d = Math.hypot(sx - p.x * pageWidthScreenPx, sy - p.y * pageHeightScreenPx);
      if (d <= 28) {
        return { kind: 'MEASUREMENT_BODY', itemId: item.id };
      }
    }
  }

  // 4. Check calibration reference line body
  if (calibration) {
    const dCal = pointToSegmentDistancePx(
      sx,
      sy,
      calibration.p1.x * pageWidthScreenPx,
      calibration.p1.y * pageHeightScreenPx,
      calibration.p2.x * pageWidthScreenPx,
      calibration.p2.y * pageHeightScreenPx
    );
    if (dCal <= tolerancePx) {
      return { kind: 'CALIBRATION_BODY', itemId: calibration.id };
    }
  }

  return null;
}

export interface ViewportNormBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function computeViewportNormBounds(
  panX: number,
  panY: number,
  zoom: number,
  viewportWidth: number,
  viewportHeight: number,
  pageWidth: number,
  pageHeight: number,
  marginPx = 48
): ViewportNormBounds {
  const wPx = Math.max(1, pageWidth * zoom);
  const hPx = Math.max(1, pageHeight * zoom);
  return {
    minX: (-panX - marginPx) / wPx,
    maxX: (viewportWidth - panX + marginPx) / wPx,
    minY: (-panY - marginPx) / hPx,
    maxY: (viewportHeight - panY + marginPx) / hPx,
  };
}

export function getMeasurementNormBounds(
  points: NormalizedPoint[]
): ViewportNormBounds | null {
  if (!points || points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

export type CanvasZoomTier = 'OVERVIEW' | 'MID' | 'DETAIL';

export interface VisibleBulkLabelSelection {
  visibleItemIds: Set<string>;
  detailIds: Set<string>;
  compactLabelIds: Set<string>;
  zoomTier: CanvasZoomTier;
  labelOffsets: Record<string, { dx: number; dy: number }>;
}

interface PlacedLabelBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesIntersect(a: PlacedLabelBox, b: PlacedLabelBox): boolean {
  return !(a.x2 < b.x1 || a.x1 > b.x2 || a.y2 < b.y1 || a.y1 > b.y2);
}

/**
 * Selects which measurements should render geometry, full detail callouts, or compact value pills
 * within the current viewport using zoom-tiered progressive disclosure and screen-space collision
 * avoidance so dense blueprints remain crisp even when zoomed out.
 */
export function selectVisibleBulkMeasurementIds(
  measurements: MeasurementItem[],
  viewportBounds: ViewportNormBounds,
  pageWidthPx: number,
  pageHeightPx: number,
  zoom: number,
  options?: {
    selectedId?: string | null;
    hoveredId?: string | null;
    showLabels?: boolean;
    maxLabels?: number;
    minScreenSpanPx?: number;
    cellWidthPx?: number;
    cellHeightPx?: number;
  }
): VisibleBulkLabelSelection {
  const visibleItemIds = new Set<string>();
  const detailIds = new Set<string>();
  const compactLabelIds = new Set<string>();
  const labelOffsets: Record<string, { dx: number; dy: number }> = {};

  const safeZoom = Math.max(0.05, zoom || 1);
  const zoomTier: CanvasZoomTier =
    safeZoom < 0.75 ? 'OVERVIEW' : safeZoom < 1.6 ? 'MID' : 'DETAIL';

  const selectedId = options?.selectedId ?? null;
  const hoveredId = options?.hoveredId ?? null;
  const showLabels = options?.showLabels ?? true;
  const isSmallBatch = measurements.length <= 60;
  const maxLabels = options?.maxLabels ?? (zoomTier === 'OVERVIEW' ? 90 : 160);
  const baseMinSpan = options?.minScreenSpanPx ?? 18;
  const minScreenSpanPx =
    zoomTier === 'OVERVIEW' ? Math.max(baseMinSpan, 24) : baseMinSpan;
  const cellW = Math.max(24, options?.cellWidthPx ?? 76);
  const cellH = Math.max(16, options?.cellHeightPx ?? 24);

  const scaleX = Math.max(1, pageWidthPx * safeZoom);
  const scaleY = Math.max(1, pageHeightPx * safeZoom);

  interface Candidate {
    id: string;
    spanPx: number;
    anchorScreenX: number;
    anchorScreenY: number;
    boxW: number;
    boxH: number;
    isPriority: boolean;
    hasNormalHint: boolean;
    nx: number;
    ny: number;
  }
  const candidates: Candidate[] = [];
  const placedBoxes: PlacedLabelBox[] = [];

  for (let i = 0; i < measurements.length; i++) {
    const item = measurements[i];
    const isPriority = item.id === selectedId || item.id === hoveredId;
    const b = getMeasurementNormBounds(item.points);
    if (!b) continue;

    const intersects =
      b.maxX >= viewportBounds.minX &&
      b.minX <= viewportBounds.maxX &&
      b.maxY >= viewportBounds.minY &&
      b.minY <= viewportBounds.maxY;

    if (intersects || isPriority) {
      visibleItemIds.add(item.id);
    } else {
      continue;
    }

    if (!showLabels && !isPriority) {
      continue;
    }

    const spanPx =
      item.type === 'NOTE'
        ? Math.max(minScreenSpanPx, 40)
        : Math.hypot((b.maxX - b.minX) * scaleX, (b.maxY - b.minY) * scaleY);

    if (!isPriority && !isSmallBatch && spanPx < minScreenSpanPx) {
      continue;
    }

    const anchorNormX = (b.minX + b.maxX) * 0.5;
    const anchorNormY = (b.minY + b.maxY) * 0.5;

    // Estimate perpendicular normal for deterministic radial nudging
    let nx = 0;
    let ny = -1;
    let hasNormalHint = false;
    if (item.points.length >= 2) {
      const p0 = item.points[0];
      const pLast = item.points[item.points.length - 1];
      const dx = (pLast.x - p0.x) * scaleX;
      const dy = (pLast.y - p0.y) * scaleY;
      const len = Math.hypot(dx, dy);
      if (len > 1e-3) {
        nx = -dy / len;
        ny = dx / len;
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }
        hasNormalHint = true;
      }
    }

    const labelChars = Math.min(22, Math.max(7, (item.label?.trim().length || 8)));
    const isMultiLineDetail =
      isPriority || (isSmallBatch && zoomTier !== 'OVERVIEW' && !item.clearanceMeta);
    const boxW = Math.max(cellW, Math.round(labelChars * 6.8 + 16));
    const boxH = isMultiLineDetail ? Math.max(cellH, 34) : Math.max(cellH, 22);

    if (isPriority) {
      detailIds.add(item.id);
      const ax = anchorNormX * scaleX;
      const ay = anchorNormY * scaleY;
      placedBoxes.push({
        x1: ax - boxW * 0.5,
        y1: ay - boxH * 0.5,
        x2: ax + boxW * 0.5,
        y2: ay + boxH * 0.5,
      });
      continue;
    }

    candidates.push({
      id: item.id,
      spanPx,
      anchorScreenX: anchorNormX * scaleX,
      anchorScreenY: anchorNormY * scaleY,
      boxW,
      boxH,
      isPriority: false,
      hasNormalHint,
      nx,
      ny,
    });
  }

  if (showLabels && candidates.length > 0 && maxLabels > 0) {
    // Larger, prominent runs win prime center placement; shorter runs/clearances try nearby nudge slots
    candidates.sort((a, b) => b.spanPx - a.spanPx);

    const placeCandidate = (c: Candidate): { placed: boolean; dx: number; dy: number } => {
      const offsets: Array<[number, number]> = [[0, 0]];
      if (c.hasNormalHint) {
        offsets.push(
          [Math.round(c.nx * 24), Math.round(c.ny * 24)],
          [Math.round(-c.nx * 24), Math.round(-c.ny * 24)]
        );
      }
      offsets.push(
        [0, -24],
        [0, 24],
        [46, -16],
        [-46, -16],
        [46, 16],
        [-46, 16],
        [0, -46],
        [0, 46]
      );

      for (const [dx, dy] of offsets) {
        const cx = c.anchorScreenX + dx;
        const cy = c.anchorScreenY + dy;
        const candBox: PlacedLabelBox = {
          x1: cx - c.boxW * 0.5,
          y1: cy - c.boxH * 0.5,
          x2: cx + c.boxW * 0.5,
          y2: cy + c.boxH * 0.5,
        };
        let collides = false;
        for (let k = 0; k < placedBoxes.length; k++) {
          if (boxesIntersect(candBox, placedBoxes[k])) {
            collides = true;
            break;
          }
        }
        if (!collides) {
          placedBoxes.push(candBox);
          return { placed: true, dx, dy };
        }
      }
      return { placed: false, dx: 0, dy: 0 };
    };

    const limit = isSmallBatch ? candidates.length : maxLabels;
    for (let i = 0; i < candidates.length && (detailIds.size + compactLabelIds.size) < limit + 2; i++) {
      const c = candidates[i];
      if (!isSmallBatch && c.spanPx < minScreenSpanPx) continue;
      if (!isSmallBatch && compactLabelIds.size >= maxLabels) break;

      const res = placeCandidate(c);
      if (!res.placed) {
        // When zoomed out in a small batch, demote colliding secondary items if tightly packed,
        // or skip non-essential micro-labels in bulk mode
        if (isSmallBatch && zoomTier !== 'OVERVIEW') {
          compactLabelIds.add(c.id);
        }
        continue;
      }

      if (res.dx !== 0 || res.dy !== 0) {
        labelOffsets[c.id] = { dx: res.dx, dy: res.dy };
      }

      if (isSmallBatch) {
        if (zoomTier === 'OVERVIEW') {
          compactLabelIds.add(c.id);
        } else {
          detailIds.add(c.id);
        }
      } else {
        compactLabelIds.add(c.id);
      }
    }
  }

  return { visibleItemIds, detailIds, compactLabelIds, zoomTier, labelOffsets };
}

export function computeMeasurementsTotals(
  measurements: MeasurementItem[],
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage
): {
  count: number;
  distanceCount: number;
  areaCount: number;
  totalLengthValue: number;
  totalLengthText: string;
  totalAreaValue: number;
  totalAreaText: string;
  calibrated: boolean;
} {
  let distanceCount = 0;
  let areaCount = 0;
  let totalLengthValue = 0;
  let totalAreaValue = 0;
  let totalLengthPx = 0;
  let totalAreaPx = 0;
  let hasCalibrated = Boolean(calibration);

  for (let i = 0; i < measurements.length; i++) {
    const m = measurements[i];
    if (m.type === 'DISTANCE' && m.points.length >= 2) {
      if (m.clearanceMeta) continue;
      distanceCount++;
      const res = computePolylineMetrics(
        m.points,
        pageWidthPx,
        pageHeightPx,
        calibration,
        displayUnit,
        language,
        m.ductMeta?.segmentCurves ?? m.segmentCurves
      );
      if (res.calibrated) {
        totalLengthValue += res.totalValue;
      } else {
        hasCalibrated = false;
        totalLengthPx += res.totalValue;
      }
    } else if (m.type === 'CURVE' && m.points.length >= 2) {
      distanceCount++;
      const res = computeCurveMeasurementMetrics(
        m,
        pageWidthPx,
        pageHeightPx,
        calibration,
        displayUnit,
        language
      );
      if (res.calibrated) {
        totalLengthValue += res.lengthValue;
        if (res.areaValue && res.areaValue > 0) {
          areaCount++;
          totalAreaValue += res.areaValue;
        }
      } else {
        hasCalibrated = false;
        totalLengthPx += res.lengthValue;
        if (res.areaValue && res.areaValue > 0) {
          areaCount++;
          totalAreaPx += res.areaValue;
        }
      }
    } else if (m.type === 'AREA' && m.points.length >= 3) {
      areaCount++;
      const res = computePolygonMetrics(
        m.points,
        pageWidthPx,
        pageHeightPx,
        calibration,
        displayUnit,
        language,
        m.ductMeta?.segmentCurves
      );
      if (res.calibrated) {
        totalAreaValue += res.areaValue;
      } else {
        hasCalibrated = false;
        totalAreaPx += res.areaValue;
      }
    }
  }

  const resolvedLength = hasCalibrated ? totalLengthValue : totalLengthPx;
  const resolvedArea = hasCalibrated ? totalAreaValue : totalAreaPx;
  const unitShort = TRANSLATIONS[language].units[displayUnit].short;
  const areaShort = TRANSLATIONS[language].areaUnits[displayUnit];

  return {
    count: measurements.length,
    distanceCount,
    areaCount,
    totalLengthValue: resolvedLength,
    totalLengthText: hasCalibrated
      ? `${formatNumeric(resolvedLength)} ${unitShort}`
      : `${Math.round(resolvedLength).toLocaleString()} px`,
    totalAreaValue: resolvedArea,
    totalAreaText: hasCalibrated
      ? `${formatNumeric(resolvedArea)} ${areaShort}`
      : `${Math.round(resolvedArea).toLocaleString()} px²`,
    calibrated: hasCalibrated,
  };
}

/**
 * Normalizes a CAD ARC primitive to its minor HVAC elbow sector (<= 180°).
 * Clockwise or reversed DWG arcs (where CCW `(endAngle - startAngle)` wraps > π, e.g. 320° instead of 40°)
 * are flipped to start at `endAngle` with minor `sweepRad = 2π - ccw`.
 */
export function resolveMinorCadArcAngles(
  startAngle: number,
  endAngle: number
): { startAngle: number; endAngle: number; sweepRad: number; reversed: boolean } {
  const TWO_PI = Math.PI * 2;
  const ccw = ((endAngle - startAngle) % TWO_PI + TWO_PI) % TWO_PI;
  if (ccw < 1e-4) {
    return {
      startAngle,
      endAngle: startAngle + TWO_PI,
      sweepRad: TWO_PI,
      reversed: false,
    };
  }
  if (ccw > Math.PI + 1e-4) {
    const minor = TWO_PI - ccw;
    return {
      startAngle: endAngle,
      endAngle: endAngle + minor,
      sweepRad: minor,
      reversed: true,
    };
  }
  return {
    startAngle,
    endAngle: startAngle + ccw,
    sweepRad: ccw,
    reversed: false,
  };
}

export function tessellateCubicBezierNorm(
  p0: NormalizedPoint,
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  p3: NormalizedPoint
): NormalizedPoint[] {
  const polyLen =
    Math.hypot(p1.x - p0.x, p1.y - p0.y) +
    Math.hypot(p2.x - p1.x, p2.y - p1.y) +
    Math.hypot(p3.x - p2.x, p3.y - p2.y);
  if (!Number.isFinite(polyLen) || polyLen < 1e-6) return [p0, p3];
  const chordLen = Math.hypot(p3.x - p0.x, p3.y - p0.y);
  const flatness = polyLen - chordLen;
  if (polyLen < 0.0022 || (flatness < 0.00018 && chordLen < 0.005)) {
    return [p0, p3];
  }
  const steps = Math.max(4, Math.min(12, Math.round(polyLen / 0.0032) + 3));
  const out: NormalizedPoint[] = [p0];
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const mt = 1 - t;
    const mt2 = mt * mt;
    const t2 = t * t;
    const a = mt2 * mt;
    const b = 3 * mt2 * t;
    const c = 3 * mt * t2;
    const d = t2 * t;
    out.push({
      x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
      y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    });
  }
  out.push(p3);
  return out;
}

export function tessellateQuadraticBezierNorm(
  p0: NormalizedPoint,
  p1: NormalizedPoint,
  p2: NormalizedPoint
): NormalizedPoint[] {
  const polyLen =
    Math.hypot(p1.x - p0.x, p1.y - p0.y) + Math.hypot(p2.x - p1.x, p2.y - p1.y);
  if (!Number.isFinite(polyLen) || polyLen < 1e-6) return [p0, p2];
  const chordLen = Math.hypot(p2.x - p0.x, p2.y - p0.y);
  const flatness = polyLen - chordLen;
  if (polyLen < 0.0022 || (flatness < 0.00018 && chordLen < 0.005)) {
    return [p0, p2];
  }
  const steps = Math.max(4, Math.min(12, Math.round(polyLen / 0.0032) + 3));
  const out: NormalizedPoint[] = [p0];
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const mt = 1 - t;
    out.push({
      x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
      y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
    });
  }
  out.push(p2);
  return out;
}

/**
 * Normalizes and sorts selected vertex indices within `[0, pointsLength - 1]`,
 * falling back to `[fallbackIdx]` when empty.
 */
export function normalizeSelectedVertexIndices(
  indices: readonly number[] | undefined,
  fallbackIdx: number | null | undefined,
  pointsLength: number
): number[] {
  if (pointsLength <= 0) return [];
  const valid = new Set<number>();
  if (indices) {
    for (const raw of indices) {
      if (Number.isInteger(raw) && raw >= 0 && raw < pointsLength) {
        valid.add(raw);
      }
    }
  }
  if (valid.size === 0 && fallbackIdx !== null && fallbackIdx !== undefined) {
    const clamped = Math.max(0, Math.min(pointsLength - 1, Math.round(fallbackIdx)));
    valid.add(clamped);
  }
  return Array.from(valid).sort((a, b) => a - b);
}

/**
 * Toggles a vertex index in a multi-point selection while ensuring at least one vertex remains selected.
 */
export function toggleMultiVertexSelection(
  currentIndices: readonly number[],
  targetIdx: number,
  pointsLength: number
): number[] {
  if (pointsLength <= 0) return [];
  const clamped = Math.max(0, Math.min(pointsLength - 1, Math.round(targetIdx)));
  const next = new Set(normalizeSelectedVertexIndices(currentIndices, null, pointsLength));
  if (next.has(clamped)) {
    if (next.size > 1) next.delete(clamped);
  } else {
    next.add(clamped);
  }
  return Array.from(next).sort((a, b) => a - b);
}

/**
 * Returns the endpoint vertex indices belonging to `segmentIndex` (wrapping for closed polygons).
 */
export function computeSegmentEndpointIndices(
  segmentIndex: number,
  pointsLength: number,
  isClosedPolygon = false
): number[] {
  if (pointsLength < 2) return [];
  const maxSeg = isClosedPolygon ? pointsLength - 1 : pointsLength - 2;
  const clampedSeg = Math.max(0, Math.min(maxSeg, Math.round(segmentIndex)));
  const a = clampedSeg;
  const b = isClosedPolygon ? (clampedSeg + 1) % pointsLength : clampedSeg + 1;
  return a === b ? [a] : [a, b].sort((x, y) => x - y);
}

/**
 * Translates one or more selected vertices by `(dxNorm, dyNorm)` while clamping the shared delta
 * to page bounds `[0, 1]` so rigid segments and multi-point selections never deform near borders.
 * Also translates `ELBOW_ARC` apexes rigidly whenever both endpoints of an arc segment move together.
 */
export function translateSelectedVertices(
  points: readonly NormalizedPoint[],
  indicesToMove: readonly number[] | ReadonlySet<number>,
  dxNorm: number,
  dyNorm: number,
  segmentCurves?: readonly DuctSegmentCurve[],
  isClosedPolygon = false
): {
  points: NormalizedPoint[];
  segmentCurves: DuctSegmentCurve[] | undefined;
  clampedDx: number;
  clampedDy: number;
} {
  const moveSet = new Set<number>();
  for (const idx of indicesToMove) {
    if (Number.isInteger(idx) && idx >= 0 && idx < points.length) {
      moveSet.add(idx);
    }
  }
  if (moveSet.size === 0 || (dxNorm === 0 && dyNorm === 0)) {
    return {
      points: points.map((p) => ({ ...p })),
      segmentCurves: segmentCurves ? segmentCurves.map((c) => ({ ...c })) : undefined,
      clampedDx: 0,
      clampedDy: 0,
    };
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const idx of moveSet) {
    const p = points[idx];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const clampedDx = Math.max(-minX, Math.min(1 - maxX, dxNorm));
  const clampedDy = Math.max(-minY, Math.min(1 - maxY, dyNorm));

  const nextPoints = points.map((p, idx) =>
    moveSet.has(idx)
      ? {
          x: Math.max(0, Math.min(1, p.x + clampedDx)),
          y: Math.max(0, Math.min(1, p.y + clampedDy)),
        }
      : { ...p }
  );

  const nextCurves = segmentCurves
    ? segmentCurves.map((sc) => {
        if (sc.kind !== 'ELBOW_ARC' || !sc.apex) return { ...sc };
        const aIdx = sc.segmentIndex;
        const bIdx = isClosedPolygon ? (aIdx + 1) % points.length : aIdx + 1;
        if (moveSet.has(aIdx) && moveSet.has(bIdx)) {
          return {
            ...sc,
            apex: {
              x: Math.max(0, Math.min(1, sc.apex.x + clampedDx)),
              y: Math.max(0, Math.min(1, sc.apex.y + clampedDy)),
            },
          };
        }
        return { ...sc };
      })
    : undefined;

  return {
    points: nextPoints,
    segmentCurves: nextCurves,
    clampedDx,
    clampedDy,
  };
}
