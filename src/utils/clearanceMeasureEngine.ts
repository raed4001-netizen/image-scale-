import {
  AppLanguage,
  CadCurvePrimitive,
  CadLayerInfo,
  CadTextAnnotation,
  ClearanceAxisLock,
  ClearanceAxisOrientation,
  ClearanceLaserMode,
  ClearanceMeasurementMeta,
  ClearancePickAnchorMode,
  ClearanceRulePreset,
  ClearanceStatus,
  ClearanceSurfaceKind,
  DuctElevationRef,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  SpatialIndexLike,
} from '../types/scalemeter';
import {
  buildDoubleWallDuctSvgData,
  formatDistanceLabel,
  getScaleFactorPerHeight,
  isPointInPolygonNorm,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import { ParsedHvacCalloutInfo, parseHvacCalloutTexts } from './hvacLeaderTagEngine';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';

export interface ClearanceObstacleEdge {
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  kind: ClearanceSurfaceKind;
  label?: string;
  layerIndex?: number;
  ductItemId?: string;
  ductSegmentIndex?: number;
  isCurveBoundary?: boolean;
}

export interface DuctZEnvelope {
  bopMm: number;
  topMm: number;
  midMm: number;
}

export interface DuctOuterCasingBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DuctOuterCasingProfile {
  item: MeasurementItem;
  label: string;
  /** True for Smart Ducts or General runs carrying HVAC duct dimensions (false for plain AREA/unsized lines). */
  isDuctCasing: boolean;
  edges: ClearanceObstacleEdge[];
  polygon: NormalizedPoint[];
  bounds: DuctOuterCasingBounds;
  segmentsZ: Array<{ p1: NormalizedPoint; p2: NormalizedPoint; z: DuctZEnvelope | null }>;
  defaultZ: DuctZEnvelope | null;
}

export interface LockedClearanceSource {
  kind: ClearanceSurfaceKind;
  label?: string;
  ductItemId?: string;
  edges: ClearanceObstacleEdge[];
  anchorHint?: NormalizedPoint;
  anchorMode?: ClearancePickAnchorMode;
  isContinuousChain?: boolean;
}

export interface ClearanceSpanCandidate {
  id: string;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  sourceKind: ClearanceSurfaceKind;
  targetKind: ClearanceSurfaceKind;
  sourceLabel?: string;
  targetLabel?: string;
  fromDuctRunId?: string;
  toDuctRunId?: string;
  orientation: ClearanceAxisOrientation;
  directionTag?: 'N' | 'S' | 'E' | 'W' | 'PERP' | 'PICK' | 'VERT';
  gapIso: number;
  trueGapMm?: number;
  formattedText: string;
  rulePreset?: ClearanceRulePreset;
  minClearanceMm?: number;
  verticalGapMm?: number;
  slabElevationMm?: number;
  isVerticalClash?: boolean;
  isCurveHit?: boolean;
}

export interface ClearanceCrossingCheck {
  fromLabel: string;
  toLabel: string;
  fromDuctRunId: string;
  toDuctRunId: string;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  verticalGapMm?: number;
  isVerticalClash: boolean;
  reason?: 'DUCT_CROSSING_OVERLAP' | 'DUCT_VERTICAL_TIGHT' | 'DUCT_VERTICAL_OK';
}

export interface ClearanceProbeResult {
  mode: ClearanceLaserMode;
  probePoint: NormalizedPoint;
  insideDuctId?: string;
  primarySpan: ClearanceSpanCandidate | null;
  crossSpans: ClearanceSpanCandidate[];
  highlightedDuctOuterEdges?: ClearanceObstacleEdge[];
  crossingCheck?: ClearanceCrossingCheck | null;
}

export interface ResolveClearanceProbeInput {
  cursorNorm: NormalizedPoint;
  mode: ClearanceLaserMode;
  lockedSource?: LockedClearanceSource | null;
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  cadTextAnnotations?: CadTextAnnotation[];
  spatialIndex?: SpatialIndexLike;
  hiddenLayerIndices?: ReadonlySet<number>;
  layers?: CadLayerInfo[];
  savedDucts: MeasurementItem[];
  precomputedDuctProfiles?: DuctOuterCasingProfile[];
  calibration?: PageCalibration;
  pageWidthPx: number;
  pageHeightPx: number;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  sourceCanvas?: HTMLCanvasElement | null;
  maxRayIso?: number;
  crossSelectDirection?: 'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W';
  activeRulePreset?: ClearanceRulePreset;
  minClearanceMm?: number;
  slabElevationMm?: number;
  zoom?: number;
  isCoarsePointer?: boolean;
  snapToEdges?: boolean;
  axisLock?: ClearanceAxisLock;
  previousPrimaryOrientation?: ClearanceAxisOrientation;
}

export const DEFAULT_MIN_CLEARANCE_MM = 100;
export const DEFAULT_VERTICAL_CLEARANCE_MM = 150;
export const DEFAULT_CLEARANCE_WARN_BUFFER_PCT = 20;
export const CLEARANCE_PRESET_LIMITS_MM = [50, 100, 150, 200] as const;

export const CLEARANCE_RULE_PRESETS: Record<
  Exclude<ClearanceRulePreset, 'CUSTOM'>,
  { defaultMinMm: number; labelEn: string }
> = {
  WALL_DUCT: { defaultMinMm: 100, labelEn: 'Wall ↔ Duct' },
  DUCT_DUCT: { defaultMinMm: 150, labelEn: 'Duct ↔ Duct' },
  ACCESS_SIDE: { defaultMinMm: 400, labelEn: 'Service Access' },
  VERTICAL_Z: { defaultMinMm: 150, labelEn: 'Vertical / Slab' },
};

const NOISY_CAD_LAYER_RE =
  /(?:^|[^a-z0-9])(text|mtext|txt|anno|annot|annotation|dim|dims|dimension|hatch|patt|pattern|fill|grid|axis|axes|centerline|leader|tag|symb|symbol|note|notes|title|border|viewport|defpoints|t-blk|furn|furniture|revcloud)(?:$|[^a-z0-9])/i;

export function isNoisyCadLayerName(layerName?: string): boolean {
  if (!layerName) return false;
  const clean = layerName.trim();
  if (!clean) return false;
  return NOISY_CAD_LAYER_RE.test(clean);
}

export function getPresetMinClearanceMm(
  preset?: ClearanceRulePreset,
  fallbackMinMm = DEFAULT_MIN_CLEARANCE_MM
): number {
  if (preset && preset !== 'CUSTOM' && CLEARANCE_RULE_PRESETS[preset]) {
    return CLEARANCE_RULE_PRESETS[preset].defaultMinMm;
  }
  return normalizeMinClearanceMm(fallbackMinMm);
}

export function resolveEffectiveMinClearanceMm(
  meta: Pick<ClearanceMeasurementMeta, 'minClearanceMm' | 'rulePreset'> | undefined,
  globalMinMm = DEFAULT_MIN_CLEARANCE_MM
): number {
  if (
    meta?.minClearanceMm !== undefined &&
    Number.isFinite(meta.minClearanceMm) &&
    meta.minClearanceMm > 0
  ) {
    return normalizeMinClearanceMm(meta.minClearanceMm);
  }
  if (meta?.rulePreset && meta.rulePreset !== 'CUSTOM') {
    return getPresetMinClearanceMm(meta.rulePreset, globalMinMm);
  }
  return normalizeMinClearanceMm(globalMinMm);
}

/**
 * Computes the live calibrated millimeter gap for a saved clearance item from its current
 * geometry and active page calibration, preserving 0mm vertical crossing clash markers.
 */
export function resolveLiveClearanceGapMm(
  item: Pick<MeasurementItem, 'points' | 'clearanceMeta'>,
  calibration: PageCalibration | undefined,
  pageWidthPx: number,
  pageHeightPx: number
): number | undefined {
  const cm = item.clearanceMeta;
  if (cm?.isVerticalClash && cm.trueGapMm === 0) {
    return 0;
  }
  const W = Math.max(1, pageWidthPx || 1000);
  const H = Math.max(1, pageHeightPx || 1000);
  const aspect = Math.max(0.05, W / H);
  if (cm?.isVerticalClash && item.points.length >= 2) {
    if (isotropicDistance(item.points[0], item.points[1], aspect) <= 0.005) {
      return 0;
    }
  }
  if (calibration && item.points.length >= 2) {
    const mmPerH = getScaleFactorPerHeight(calibration, 'mm');
    if (mmPerH && Number.isFinite(mmPerH) && mmPerH > 0) {
      const gapIso = isotropicDistance(item.points[0], item.points[1], aspect);
      return Math.max(0, Math.round(gapIso * mmPerH));
    }
  }
  return cm?.trueGapMm;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function projectPointOnSegmentIso(
  pt: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspect: number
): { point: NormalizedPoint; distIso: number; t: number; nx: number; ny: number } {
  const ax = a.x * aspect;
  const ay = a.y;
  const bx = b.x * aspect;
  const by = b.y;
  const px = pt.x * aspect;
  const py = pt.y;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  let t = 0;
  if (lenSq > 1e-12) {
    t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  }
  const projX = ax + dx * t;
  const projY = ay + dy * t;
  const distIso = Math.hypot(px - projX, py - projY);
  const len = Math.sqrt(lenSq) || 1;
  return {
    point: { x: projX / aspect, y: projY },
    distIso,
    t,
    nx: -dy / len,
    ny: dx / len,
  };
}

function normalizeAngle0To2Pi(a: number): number {
  const twoPi = Math.PI * 2;
  let r = a % twoPi;
  if (r < 0) r += twoPi;
  return r;
}

function isAngleInArcSweep(theta: number, startAngle: number, endAngle: number): boolean {
  const s = normalizeAngle0To2Pi(startAngle);
  let e = normalizeAngle0To2Pi(endAngle);
  const t = normalizeAngle0To2Pi(theta);
  if (Math.abs(e - s) < 1e-4) return true;
  if (e < s) e += Math.PI * 2;
  const tAdj = t < s ? t + Math.PI * 2 : t;
  return tAdj >= s - 1e-4 && tAdj <= e + 1e-4;
}

function projectPointToCurvePrimitiveIso(
  pt: NormalizedPoint,
  prim: CadCurvePrimitive,
  aspect: number
): {
  point: NormalizedPoint;
  distIso: number;
  nx: number;
  ny: number;
  onInterior: boolean;
} | null {
  if (prim.kind !== 'CIRCLE' && prim.kind !== 'ARC') return null;
  const cx = prim.cx * aspect;
  const cy = prim.cy;
  const rxIso = Math.max(1e-6, prim.rx * aspect);
  const ryIso = Math.max(1e-6, prim.ry);
  const px = pt.x * aspect;
  const py = pt.y;

  // Exact analytical solution for circular arcs/circles (within 6% aspect tolerance)
  const isCircular = Math.abs(rxIso - ryIso) / Math.max(rxIso, ryIso) < 0.06;
  const r = isCircular ? (rxIso + ryIso) * 0.5 : Math.sqrt(rxIso * ryIso);
  let theta = Math.atan2(py - cy, px - cx);
  let onInterior = true;

  if (prim.kind === 'ARC') {
    const startA = prim.startAngle ?? 0;
    const endA = prim.endAngle ?? startA + Math.PI * 2;
    if (!isAngleInArcSweep(theta, startA, endA)) {
      onInterior = false;
      const pStartX = cx + rxIso * Math.cos(startA);
      const pStartY = cy + ryIso * Math.sin(startA);
      const pEndX = cx + rxIso * Math.cos(endA);
      const pEndY = cy + ryIso * Math.sin(endA);
      const dStart = Math.hypot(px - pStartX, py - pStartY);
      const dEnd = Math.hypot(px - pEndX, py - pEndY);
      theta = dStart <= dEnd ? startA : endA;
    }
  }

  const surfX = cx + (isCircular ? r : rxIso) * Math.cos(theta);
  const surfY = cy + (isCircular ? r : ryIso) * Math.sin(theta);
  const distIso = Math.hypot(px - surfX, py - surfY);
  const ux = Math.cos(theta);
  const uy = Math.sin(theta);
  return {
    point: { x: clamp01(surfX / aspect), y: clamp01(surfY) },
    distIso,
    nx: ux,
    ny: uy,
    onInterior,
  };
}

function segmentsIntersect2D(
  a1: NormalizedPoint,
  a2: NormalizedPoint,
  b1: NormalizedPoint,
  b2: NormalizedPoint
): NormalizedPoint | null {
  const dxa = a2.x - a1.x;
  const dya = a2.y - a1.y;
  const dxb = b2.x - b1.x;
  const dyb = b2.y - b1.y;
  const denom = dxa * dyb - dya * dxb;
  if (Math.abs(denom) < 1e-10) return null;
  const qx = b1.x - a1.x;
  const qy = b1.y - a1.y;
  const t = (qx * dyb - qy * dxb) / denom;
  const u = (qx * dya - qy * dxa) / denom;
  if (t >= -0.001 && t <= 1.001 && u >= -0.001 && u <= 1.001) {
    return {
      x: clamp01(a1.x + dxa * t),
      y: clamp01(a1.y + dya * t),
    };
  }
  return null;
}

export function classifyCadLayerSurfaceKind(layerName?: string): ClearanceSurfaceKind {
  if (!layerName) return 'CAD_WALL';
  const clean = layerName.trim().toLowerCase();
  if (!clean) return 'CAD_WALL';
  if (
    /(?:^|[^a-z0-9])(wall|arch|struc|struct|col|column|beam|slab|part|partition|curtain|mullion|core|a-wall|s-col|s-wall)(?:$|[^a-z0-9])/i.test(
      clean
    )
  ) {
    return 'CAD_WALL';
  }
  if (
    /(?:^|[^a-z0-9])(hvac|duct|mep|supply|return|exhaust|fresh|pipe|plumb|elec|tray|equip|unit|vav|fcu|ahu|diffuser|grille|sa|ra|ea|fa|m-duct)(?:$|[^a-z0-9])/i.test(
      clean
    )
  ) {
    return 'CAD_OBJECT';
  }
  return 'CAD_WALL';
}

function computeZEnvelopeFromSpec(
  elevationMm: number | undefined,
  verticalHeightMm: number | undefined,
  ref: DuctElevationRef = 'CL'
): DuctZEnvelope | null {
  if (elevationMm === undefined || !Number.isFinite(elevationMm)) return null;
  const h = Math.max(0, verticalHeightMm ?? 0);
  if (ref === 'BOP') {
    return { bopMm: elevationMm, topMm: elevationMm + h, midMm: elevationMm + h * 0.5 };
  }
  if (ref === 'TOP') {
    return { bopMm: elevationMm - h, topMm: elevationMm, midMm: elevationMm - h * 0.5 };
  }
  return { bopMm: elevationMm - h * 0.5, topMm: elevationMm + h * 0.5, midMm: elevationMm };
}

function resolveGeneralItemDuctParams(item: MeasurementItem): {
  isDuctCasing: boolean;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  segWidths: Array<number | undefined>;
  segZs: Array<DuctZEnvelope | null>;
} {
  const carried = item.groupMeta?.carriedSpec;
  const specs = item.segmentSpecs ?? [];
  const labelParsed: Partial<ParsedHvacCalloutInfo> = item.label
    ? parseHvacCalloutTexts([item.label])
    : {};

  let baseShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    carried?.shape ??
    (labelParsed.diameterMm && !labelParsed.widthMm ? 'ROUND' : 'RECTANGULAR');
  let baseW = carried?.widthMm ?? labelParsed.widthMm ?? item.curveMeta?.ductWidthMm;
  let baseH = carried?.heightMm ?? labelParsed.heightMm ?? baseW;
  let baseD = carried?.diameterMm ?? labelParsed.diameterMm;
  let baseEl = carried?.elevationMm ?? labelParsed.elevationMm;
  let baseElRef: DuctElevationRef = carried?.elevationRef ?? labelParsed.elevationRef ?? 'BOP';

  const segCount = Math.max(1, item.points.length - 1);
  const segWidths: Array<number | undefined> = [];
  const segZs: Array<DuctZEnvelope | null> = [];
  let hasAnySize = Boolean((baseW && baseW > 0) || (baseD && baseD > 0));

  for (let i = 0; i < segCount; i++) {
    const sp = specs.find((s) => s.segmentIndex === i);
    const shape = sp?.shape ?? baseShape;
    const w = sp?.widthMm ?? baseW;
    const h = sp?.heightMm ?? baseH ?? w;
    const d = sp?.diameterMm ?? baseD;
    const el = sp?.elevationMm ?? baseEl;
    const elRef = sp?.elevationRef ?? baseElRef;
    const effW = shape === 'ROUND' || shape === 'FLEX' ? d ?? w : w ?? d;
    if (effW && effW > 0) hasAnySize = true;
    segWidths.push(effW);
    const vH = shape === 'ROUND' || shape === 'FLEX' ? d ?? h ?? w : h ?? w ?? d;
    segZs.push(computeZEnvelopeFromSpec(el, vH, elRef));
    // Carry forward for downstream segments inside general polyline
    baseShape = shape;
    if (w) baseW = w;
    if (h) baseH = h;
    if (d) baseD = d;
    if (el !== undefined) baseEl = el;
    if (sp?.elevationRef) baseElRef = sp.elevationRef;
  }

  return {
    isDuctCasing: hasAnySize,
    shape: baseShape,
    widthMm: segWidths.find((w) => w && w > 0) ?? carried?.widthMm ?? labelParsed.widthMm ?? item.curveMeta?.ductWidthMm,
    heightMm: carried?.heightMm ?? labelParsed.heightMm,
    diameterMm: carried?.diameterMm ?? labelParsed.diameterMm,
    elevationMm: carried?.elevationMm ?? labelParsed.elevationMm,
    elevationRef: carried?.elevationRef ?? labelParsed.elevationRef,
    segWidths,
    segZs,
  };
}

function buildCurvePolylineIfThreePt(item: MeasurementItem, aspect: number): NormalizedPoint[] | null {
  if (item.type !== 'CURVE' || item.points.length !== 3) return null;
  const arc = solveCircularArcFromThreePoints(
    item.points[0],
    item.points[1],
    item.points[2],
    aspect
  );
  if (!arc || arc.isCollinear || arc.radiusIso <= 1e-6) return null;
  if (!item.curveMeta?.closed) {
    return arc.samplePoints(16);
  }
  const steps = 28;
  const pts: NormalizedPoint[] = [];
  const startA = Math.atan2(
    item.points[0].y - arc.centerNorm.y,
    (item.points[0].x - arc.centerNorm.x) * aspect
  );
  for (let i = 0; i <= steps; i++) {
    const a = startA + (Math.PI * 2 * i) / steps;
    pts.push({
      x: clamp01(arc.centerNorm.x + (arc.radiusIso * Math.cos(a)) / aspect),
      y: clamp01(arc.centerNorm.y + arc.radiusIso * Math.sin(a)),
    });
  }
  return pts;
}

/**
 * Extracts calibrated outer-casing edges, interior polygons, and 3D Z-envelopes for all saved ducts
 * and General HVAC measurements on a page (plus solid obstacle edges for plain General geometries).
 */
export function buildDuctOuterCasingProfiles(
  savedDucts: MeasurementItem[],
  calibration: PageCalibration | undefined,
  pageWidthPx: number,
  pageHeightPx: number
): DuctOuterCasingProfile[] {
  const W = Math.max(1, pageWidthPx || 1000);
  const H = Math.max(1, pageHeightPx || 1000);
  const aspect = Math.max(0.05, W / H);
  const profiles: DuctOuterCasingProfile[] = [];

  for (const item of savedDucts) {
    if (item.clearanceMeta || item.type === 'NOTE' || item.type === 'ANGLE' || item.points.length < 2) {
      continue;
    }

    const dm = item.ductMeta;
    const isArea = item.type === 'AREA' && item.points.length >= 3;
    const generalResolved = !dm && !isArea ? resolveGeneralItemDuctParams(item) : null;
    const isDuctCasing = Boolean(dm) || Boolean(generalResolved?.isDuctCasing);

    const label =
      dm?.mainLineName?.trim() ||
      item.groupMeta?.groupName?.trim() ||
      item.label?.trim() ||
      (isArea ? 'Zone' : 'Duct');

    const edges: ClearanceObstacleEdge[] = [];
    const polygon: NormalizedPoint[] = [];
    const segmentsZ: Array<{ p1: NormalizedPoint; p2: NormalizedPoint; z: DuctZEnvelope | null }> = [];
    let defaultZ: DuctZEnvelope | null = null;

    if (dm) {
      const resolved = resolveRunSectionsWithElevations(item.points, dm, calibration, aspect);
      const segWidths = resolved.sections.map((s) =>
        s.shape === 'ROUND' || s.shape === 'FLEX'
          ? s.diameterMm ?? s.widthMm
          : s.widthMm ?? s.diameterMm
      );

      for (let i = 0; i < Math.min(resolved.sections.length, item.points.length - 1); i++) {
        const sec = resolved.sections[i];
        const zEnv =
          sec.bopMm !== undefined && sec.topMm !== undefined
            ? {
                bopMm: sec.bopMm,
                topMm: sec.topMm,
                midMm: sec.clMm ?? (sec.bopMm + sec.topMm) * 0.5,
              }
            : null;
        if (!defaultZ && zEnv) defaultZ = zEnv;
        segmentsZ.push({ p1: item.points[i], p2: item.points[i + 1], z: zEnv });
      }
      if (!defaultZ) {
        const vH =
          dm.shape === 'ROUND' || dm.shape === 'FLEX'
            ? dm.diameterMm ?? dm.heightMm ?? dm.widthMm
            : dm.heightMm ?? dm.widthMm;
        defaultZ = computeZEnvelopeFromSpec(dm.elevationMm, vH, dm.elevationRef ?? 'CL');
      }

      const dw = buildDoubleWallDuctSvgData(
        item.points,
        dm.segmentCurves,
        dm.widthMm,
        dm.diameterMm,
        dm.shape,
        calibration,
        W,
        H,
        segWidths
      );

      if (dw && dw.leftWallPoints.length >= 2 && dw.rightWallPoints.length >= 2) {
        const leftNorm = dw.leftWallPoints.map((pt) => ({ x: pt.x / W, y: pt.y / H }));
        const rightNorm = dw.rightWallPoints.map((pt) => ({ x: pt.x / W, y: pt.y / H }));
        for (let i = 0; i < leftNorm.length - 1; i++) {
          edges.push({
            p1: leftNorm[i],
            p2: leftNorm[i + 1],
            kind: 'DUCT_OUTER',
            label,
            ductItemId: item.id,
          });
        }
        for (let i = 0; i < rightNorm.length - 1; i++) {
          edges.push({
            p1: rightNorm[i],
            p2: rightNorm[i + 1],
            kind: 'DUCT_OUTER',
            label,
            ductItemId: item.id,
          });
        }
        edges.push({
          p1: leftNorm[0],
          p2: rightNorm[0],
          kind: 'DUCT_OUTER',
          label,
          ductItemId: item.id,
        });
        edges.push({
          p1: leftNorm[leftNorm.length - 1],
          p2: rightNorm[rightNorm.length - 1],
          kind: 'DUCT_OUTER',
          label,
          ductItemId: item.id,
        });
        for (const lp of leftNorm) polygon.push(lp);
        for (let i = rightNorm.length - 1; i >= 0; i--) polygon.push(rightNorm[i]);
      } else {
        for (let i = 0; i < item.points.length - 1; i++) {
          edges.push({
            p1: item.points[i],
            p2: item.points[i + 1],
            kind: 'DUCT_OUTER',
            label,
            ductItemId: item.id,
            ductSegmentIndex: i,
          });
        }
      }
    } else if (generalResolved?.isDuctCasing) {
      const curvePts = buildCurvePolylineIfThreePt(item, aspect);
      const ptsForCasing = curvePts ?? item.points;
      const segWidthsForCasing = curvePts
        ? Array.from({ length: curvePts.length - 1 }, () => generalResolved.segWidths[0])
        : generalResolved.segWidths;

      for (let i = 0; i < item.points.length - 1; i++) {
        const zEnv = generalResolved.segZs[i] ?? null;
        if (!defaultZ && zEnv) defaultZ = zEnv;
        segmentsZ.push({ p1: item.points[i], p2: item.points[i + 1], z: zEnv });
      }

      const dw = buildDoubleWallDuctSvgData(
        ptsForCasing,
        item.segmentCurves,
        generalResolved.widthMm,
        generalResolved.diameterMm,
        generalResolved.shape,
        calibration,
        W,
        H,
        segWidthsForCasing
      );

      if (dw && dw.leftWallPoints.length >= 2 && dw.rightWallPoints.length >= 2) {
        const leftNorm = dw.leftWallPoints.map((pt) => ({ x: pt.x / W, y: pt.y / H }));
        const rightNorm = dw.rightWallPoints.map((pt) => ({ x: pt.x / W, y: pt.y / H }));
        for (let i = 0; i < leftNorm.length - 1; i++) {
          edges.push({
            p1: leftNorm[i],
            p2: leftNorm[i + 1],
            kind: 'DUCT_OUTER',
            label,
            ductItemId: item.id,
            isCurveBoundary: Boolean(curvePts),
          });
        }
        for (let i = 0; i < rightNorm.length - 1; i++) {
          edges.push({
            p1: rightNorm[i],
            p2: rightNorm[i + 1],
            kind: 'DUCT_OUTER',
            label,
            ductItemId: item.id,
            isCurveBoundary: Boolean(curvePts),
          });
        }
        edges.push({
          p1: leftNorm[0],
          p2: rightNorm[0],
          kind: 'DUCT_OUTER',
          label,
          ductItemId: item.id,
        });
        edges.push({
          p1: leftNorm[leftNorm.length - 1],
          p2: rightNorm[rightNorm.length - 1],
          kind: 'DUCT_OUTER',
          label,
          ductItemId: item.id,
        });
        for (const lp of leftNorm) polygon.push(lp);
        for (let i = rightNorm.length - 1; i >= 0; i--) polygon.push(rightNorm[i]);
      } else {
        for (let i = 0; i < ptsForCasing.length - 1; i++) {
          edges.push({
            p1: ptsForCasing[i],
            p2: ptsForCasing[i + 1],
            kind: 'DUCT_OUTER',
            label,
            ductItemId: item.id,
            ductSegmentIndex: i,
            isCurveBoundary: Boolean(curvePts),
          });
        }
      }
    } else if (isArea) {
      for (let i = 0; i < item.points.length; i++) {
        const a = item.points[i];
        const b = item.points[(i + 1) % item.points.length];
        edges.push({
          p1: a,
          p2: b,
          kind: 'CAD_OBJECT',
          label,
          ductItemId: item.id,
          ductSegmentIndex: i,
        });
      }
    } else {
      // Unsized General DISTANCE / CURVE measurement treated as solid CAD_OBJECT boundary
      const curvePts = buildCurvePolylineIfThreePt(item, aspect);
      const pts = curvePts ?? item.points;
      for (let i = 0; i < pts.length - 1; i++) {
        edges.push({
          p1: pts[i],
          p2: pts[i + 1],
          kind: 'CAD_OBJECT',
          label,
          ductItemId: item.id,
          ductSegmentIndex: i,
          isCurveBoundary: Boolean(curvePts),
        });
      }
    }

    if (edges.length > 0) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const ed of edges) {
        if (ed.p1.x < minX) minX = ed.p1.x;
        if (ed.p2.x < minX) minX = ed.p2.x;
        if (ed.p1.x > maxX) maxX = ed.p1.x;
        if (ed.p2.x > maxX) maxX = ed.p2.x;
        if (ed.p1.y < minY) minY = ed.p1.y;
        if (ed.p2.y < minY) minY = ed.p2.y;
        if (ed.p1.y > maxY) maxY = ed.p1.y;
        if (ed.p2.y > maxY) maxY = ed.p2.y;
      }
      profiles.push({
        item,
        label,
        isDuctCasing,
        edges,
        polygon,
        bounds: { minX, minY, maxX, maxY },
        segmentsZ,
        defaultZ,
      });
    }
  }

  return profiles;
}

function lookupProfileZAtPoint(
  dp: DuctOuterCasingProfile | undefined,
  pt: NormalizedPoint,
  aspect: number
): DuctZEnvelope | null {
  if (!dp) return null;
  let bestZ: DuctZEnvelope | null = dp.defaultZ;
  let bestDist = Infinity;
  for (const s of dp.segmentsZ) {
    if (!s.z) continue;
    const p = projectPointOnSegmentIso(pt, s.p1, s.p2, aspect);
    if (p.distIso < bestDist) {
      bestDist = p.distIso;
      bestZ = s.z;
    }
  }
  return bestZ;
}

export interface VerticalClearanceCheckResult {
  verticalGapMm?: number;
  slabElevationMm?: number;
  isVerticalClash: boolean;
  reason?: 'DUCT_CROSSING_OVERLAP' | 'DUCT_VERTICAL_TIGHT' | 'DUCT_VERTICAL_OK' | 'SLAB_CLASH' | 'SLAB_OK';
}

export function evaluateVerticalClearance(params: {
  sourceZ?: DuctZEnvelope | null;
  targetZ?: DuctZEnvelope | null;
  slabElevationMm?: number;
  verticalMinMm?: number;
}): VerticalClearanceCheckResult {
  const minVert = normalizeMinClearanceMm(params.verticalMinMm ?? DEFAULT_VERTICAL_CLEARANCE_MM);
  const { sourceZ, targetZ, slabElevationMm } = params;

  if (sourceZ && targetZ) {
    const overlapMm = Math.min(sourceZ.topMm, targetZ.topMm) - Math.max(sourceZ.bopMm, targetZ.bopMm);
    if (overlapMm > 0) {
      return {
        verticalGapMm: -Math.round(overlapMm),
        isVerticalClash: true,
        reason: 'DUCT_CROSSING_OVERLAP',
      };
    }
    const clearVertMm = Math.round(
      Math.max(sourceZ.bopMm - targetZ.topMm, targetZ.bopMm - sourceZ.topMm)
    );
    return {
      verticalGapMm: clearVertMm,
      isVerticalClash: clearVertMm < minVert,
      reason: clearVertMm < minVert ? 'DUCT_VERTICAL_TIGHT' : 'DUCT_VERTICAL_OK',
    };
  }

  const singleZ = sourceZ ?? targetZ;
  if (
    singleZ &&
    slabElevationMm !== undefined &&
    Number.isFinite(slabElevationMm)
  ) {
    const headroomMm = Math.round(slabElevationMm - singleZ.topMm);
    return {
      verticalGapMm: headroomMm,
      slabElevationMm: Math.round(slabElevationMm),
      isVerticalClash: headroomMm < minVert,
      reason: headroomMm < minVert ? 'SLAB_CLASH' : 'SLAB_OK',
    };
  }

  return { isVerticalClash: false };
}

function doesProfileIntersectBounds(
  dp: DuctOuterCasingProfile,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): boolean {
  const b = dp.bounds;
  if (!b) return true;
  return !(b.maxX < minX || b.minX > maxX || b.maxY < minY || b.minY > maxY);
}

function isEdgeOwnedByDuctCasing(
  edge: ClearanceObstacleEdge,
  insideDuct: DuctOuterCasingProfile,
  aspect: number
): boolean {
  if (edge.ductItemId) {
    return edge.ductItemId === insideDuct.item.id;
  }
  const padIso = 0.0045;
  const padX = padIso / aspect;
  if (
    !doesProfileIntersectBounds(
      insideDuct,
      Math.min(edge.p1.x, edge.p2.x) - padX,
      Math.min(edge.p1.y, edge.p2.y) - padIso,
      Math.max(edge.p1.x, edge.p2.x) + padX,
      Math.max(edge.p1.y, edge.p2.y) + padIso
    )
  ) {
    return false;
  }

  const mid: NormalizedPoint = {
    x: (edge.p1.x + edge.p2.x) * 0.5,
    y: (edge.p1.y + edge.p2.y) * 0.5,
  };
  const ex = (edge.p2.x - edge.p1.x) * aspect;
  const ey = edge.p2.y - edge.p1.y;
  const eLen = Math.hypot(ex, ey);
  if (eLen < 1e-6) return false;
  const ux = ex / eLen;
  const uy = ey / eLen;

  const poly = insideDuct.polygon;
  const p1In = poly.length >= 3 && isPointInPolygonNorm(edge.p1, poly);
  const p2In = poly.length >= 3 && isPointInPolygonNorm(edge.p2, poly);
  const midIn = poly.length >= 3 && isPointInPolygonNorm(mid, poly);
  if (p1In && p2In) return true;

  const ownEdges = insideDuct.edges;
  for (let i = 0; i < ownEdges.length; i++) {
    const de = ownEdges[i];
    const dx = (de.p2.x - de.p1.x) * aspect;
    const dy = de.p2.y - de.p1.y;
    const dLen = Math.hypot(dx, dy);
    if (dLen < 1e-6) continue;
    const dotAbs = Math.abs((ux * dx + uy * dy) / dLen);
    if (dotAbs < 0.9) continue;
    const pm = projectPointOnSegmentIso(mid, de.p1, de.p2, aspect);
    const p1p = projectPointOnSegmentIso(edge.p1, de.p1, de.p2, aspect);
    const p2p = projectPointOnSegmentIso(edge.p2, de.p1, de.p2, aspect);
    if (pm.distIso <= padIso && (p1p.distIso <= padIso * 1.4 || p2p.distIso <= padIso * 1.4)) {
      return true;
    }
  }

  const pts = insideDuct.item.points;
  if (midIn || pts.length >= 2) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = (b.x - a.x) * aspect;
      const dy = b.y - a.y;
      const dLen = Math.hypot(dx, dy);
      if (dLen < 1e-6) continue;
      const dotAbs = Math.abs((ux * dx + uy * dy) / dLen);
      if (dotAbs >= 0.9 && projectPointOnSegmentIso(mid, a, b, aspect).distIso <= padIso) {
        return true;
      }
    }
  }

  return false;
}

function buildTextExclusionBoxes(
  annotations: CadTextAnnotation[] | undefined
): Array<{ minX: number; minY: number; maxX: number; maxY: number }> {
  if (!annotations || annotations.length === 0) return [];
  const boxes: Array<{ minX: number; minY: number; maxX: number; maxY: number }> = [];
  for (const ann of annotations) {
    if (!ann.text || !Number.isFinite(ann.x) || !Number.isFinite(ann.y)) continue;
    const charW = Math.min(0.06, Math.max(0.012, ann.text.trim().length * 0.0024));
    const padY = 0.009;
    boxes.push({
      minX: ann.x - charW * 0.65,
      maxX: ann.x + charW * 0.65,
      minY: ann.y - padY,
      maxY: ann.y + padY,
    });
  }
  return boxes;
}

function isShortStrokeInsideTextBox(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  aspect: number,
  boxes: Array<{ minX: number; minY: number; maxX: number; maxY: number }>
): boolean {
  if (boxes.length === 0) return false;
  const lenIso = Math.hypot((p2.x - p1.x) * aspect, p2.y - p1.y);
  if (lenIso > 0.022) return false;
  const mx = (p1.x + p2.x) * 0.5;
  const my = (p1.y + p2.y) * 0.5;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (mx >= b.minX && mx <= b.maxX && my >= b.minY && my <= b.maxY) {
      return true;
    }
  }
  return false;
}

function filterDenseHatchNoise(
  edges: ClearanceObstacleEdge[],
  aspect: number
): ClearanceObstacleEdge[] {
  if (edges.length < 4 || edges.length > 25000) return edges;
  const meta: Array<{
    mx: number;
    my: number;
    lenIso: number;
    ux: number;
    uy: number;
    eligible: boolean;
  }> = edges.map((ed) => {
    const dx = (ed.p2.x - ed.p1.x) * aspect;
    const dy = ed.p2.y - ed.p1.y;
    const lenIso = Math.hypot(dx, dy);
    const eligible = !ed.ductItemId && !ed.isCurveBoundary && lenIso > 1e-6 && lenIso < 0.026;
    return {
      mx: (ed.p1.x + ed.p2.x) * 0.5 * aspect,
      my: (ed.p1.y + ed.p2.y) * 0.5,
      lenIso,
      ux: eligible ? dx / lenIso : 0,
      uy: eligible ? dy / lenIso : 0,
      eligible,
    };
  });

  // Spatial hash grid (cell = 0.018 iso) so >900 edges filter cleanly in O(N)
  const cellSize = 0.018;
  const grid = new Map<string, number[]>();
  for (let i = 0; i < edges.length; i++) {
    const m = meta[i];
    if (!m.eligible) continue;
    const gx = Math.floor(m.mx / cellSize);
    const gy = Math.floor(m.my / cellSize);
    const key = `${gx},${gy}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(i);
  }

  const keep: ClearanceObstacleEdge[] = [];
  const clusterRadiusSq = 0.018 * 0.018;
  for (let i = 0; i < edges.length; i++) {
    const a = meta[i];
    if (!a.eligible) {
      keep.push(edges[i]);
      continue;
    }
    const gx = Math.floor(a.mx / cellSize);
    const gy = Math.floor(a.my / cellSize);
    let parallelNeighbors = 0;
    outer: for (let ox = -1; ox <= 1; ox++) {
      for (let oy = -1; oy <= 1; oy++) {
        const bucket = grid.get(`${gx + ox},${gy + oy}`);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const j = bucket[k];
          if (i === j) continue;
          const b = meta[j];
          const dSq = (a.mx - b.mx) * (a.mx - b.mx) + (a.my - b.my) * (a.my - b.my);
          if (dSq > clusterRadiusSq) continue;
          const dotAbs = Math.abs(a.ux * b.ux + a.uy * b.uy);
          if (dotAbs < 0.965) continue;
          const ratio = a.lenIso / Math.max(1e-6, b.lenIso);
          if (ratio >= 0.55 && ratio <= 1.8) {
            parallelNeighbors++;
            if (parallelNeighbors >= 3) break outer;
          }
        }
      }
    }
    if (parallelNeighbors < 3) {
      keep.push(edges[i]);
    }
  }
  return keep;
}

/**
 * Filters uniform sheet-wide drafting/framing grids (>=6 nearly axis-aligned segments on the
 * same layer spanning >=62% of page width/height at uniform spacing) so clearance beams
 * never lock onto faint background grid lines instead of real walls/ducts.
 */
function filterSheetBackgroundGridEdges(
  edges: ClearanceObstacleEdge[],
  aspect: number
): ClearanceObstacleEdge[] {
  if (edges.length < 6) return edges;

  const isUniformGridSet = (
    items: Array<{ idx: number; coord: number }>
  ): Set<number> | null => {
    if (items.length < 6) return null;
    items.sort((a, b) => a.coord - b.coord);
    const uniqueLines: Array<{ coord: number; indices: number[] }> = [];
    for (const item of items) {
      const last = uniqueLines[uniqueLines.length - 1];
      if (last && Math.abs(item.coord - last.coord) <= 0.002) {
        last.indices.push(item.idx);
      } else {
        uniqueLines.push({ coord: item.coord, indices: [item.idx] });
      }
    }
    if (uniqueLines.length < 6) return null;

    const deltas: number[] = [];
    for (let i = 1; i < uniqueLines.length; i++) {
      const d = uniqueLines[i].coord - uniqueLines[i - 1].coord;
      if (d > 0.004 && d <= 0.14) deltas.push(d);
    }
    if (deltas.length < 5) return null;
    deltas.sort((a, b) => a - b);
    const med = deltas[Math.floor(deltas.length / 2)];
    const tol = Math.max(0.003, med * 0.18);

    const gridIdx = new Set<number>();
    let regularLinks = 0;
    for (let i = 0; i < uniqueLines.length; i++) {
      const dPrev = i > 0 ? uniqueLines[i].coord - uniqueLines[i - 1].coord : Infinity;
      const dNext =
        i + 1 < uniqueLines.length ? uniqueLines[i + 1].coord - uniqueLines[i].coord : Infinity;
      const prevMatches = Math.abs(dPrev - med) <= tol;
      const nextMatches = Math.abs(dNext - med) <= tol;
      if (prevMatches || nextMatches) {
        if (nextMatches) regularLinks++;
        for (const edgeIdx of uniqueLines[i].indices) gridIdx.add(edgeIdx);
      }
    }
    return regularLinks >= 4 ? gridIdx : null;
  };

  const vertByLayer = new Map<number, Array<{ idx: number; coord: number }>>();
  const horizByLayer = new Map<number, Array<{ idx: number; coord: number }>>();
  for (let i = 0; i < edges.length; i++) {
    const ed = edges[i];
    if (ed.ductItemId || ed.isCurveBoundary) continue;
    const dxNorm = Math.abs(ed.p2.x - ed.p1.x);
    const dyNorm = Math.abs(ed.p2.y - ed.p1.y);
    const layerKey = ed.layerIndex ?? -1;
    if (dxNorm * aspect <= 0.003 && dyNorm >= 0.62) {
      const arr = vertByLayer.get(layerKey) ?? [];
      arr.push({ idx: i, coord: (ed.p1.x + ed.p2.x) * 0.5 });
      vertByLayer.set(layerKey, arr);
    } else if (dyNorm <= 0.003 && dxNorm >= 0.62) {
      const arr = horizByLayer.get(layerKey) ?? [];
      arr.push({ idx: i, coord: (ed.p1.y + ed.p2.y) * 0.5 });
      horizByLayer.set(layerKey, arr);
    }
  }

  const dropIndices = new Set<number>();
  for (const grp of vertByLayer.values()) {
    const dropped = isUniformGridSet(grp);
    if (dropped) {
      for (const idx of dropped) dropIndices.add(idx);
    }
  }
  for (const grp of horizByLayer.values()) {
    const dropped = isUniformGridSet(grp);
    if (dropped) {
      for (const idx of dropped) dropIndices.add(idx);
    }
  }
  if (dropIndices.size === 0) return edges;
  return edges.filter((_, idx) => !dropIndices.has(idx));
}

function sampleCurvePrimitivesNear(
  primitives: CadCurvePrimitive[] | undefined,
  origin: NormalizedPoint,
  maxRayIso: number,
  aspect: number,
  hiddenLayerIndices: ReadonlySet<number> | undefined,
  layersByIndex: Map<number, CadLayerInfo>
): { edges: ClearanceObstacleEdge[]; nearbyCurves: CadCurvePrimitive[] } {
  if (!primitives || primitives.length === 0) return { edges: [], nearbyCurves: [] };
  const out: ClearanceObstacleEdge[] = [];
  const nearbyCurves: CadCurvePrimitive[] = [];
  const ox = origin.x * aspect;
  const oy = origin.y;

  for (const prim of primitives) {
    if (
      hiddenLayerIndices &&
      prim.layerIndex !== undefined &&
      hiddenLayerIndices.has(prim.layerIndex)
    ) {
      continue;
    }
    const layerName =
      prim.layerIndex !== undefined ? layersByIndex.get(prim.layerIndex)?.name : undefined;
    if (isNoisyCadLayerName(layerName)) {
      continue;
    }
    const cx = prim.cx * aspect;
    const cy = prim.cy;
    const rxIso = prim.rx * aspect;
    const ryIso = prim.ry;
    const maxR = Math.max(rxIso, ryIso);
    if (Math.hypot(cx - ox, cy - oy) > maxRayIso + maxR + 0.02) {
      continue;
    }
    nearbyCurves.push(prim);
    const kind = classifyCadLayerSurfaceKind(layerName);

    if (prim.kind === 'CIRCLE') {
      const steps = 32;
      const startA = prim.startAngle ?? 0;
      const endA = prim.endAngle ?? Math.PI * 2;
      let prev: NormalizedPoint | null = null;
      for (let s = 0; s <= steps; s++) {
        const a = startA + ((endA - startA) * s) / steps;
        const pt: NormalizedPoint = {
          x: prim.cx + prim.rx * Math.cos(a),
          y: prim.cy + prim.ry * Math.sin(a),
        };
        if (prev) {
          out.push({
            p1: prev,
            p2: pt,
            kind,
            label: layerName,
            layerIndex: prim.layerIndex,
            isCurveBoundary: true,
          });
        }
        prev = pt;
      }
    } else if (prim.kind === 'ARC') {
      const steps = 20;
      const startA = prim.startAngle ?? 0;
      let endA = prim.endAngle ?? startA + Math.PI / 2;
      if (endA <= startA) endA += Math.PI * 2;
      let prev: NormalizedPoint | null = null;
      for (let s = 0; s <= steps; s++) {
        const a = startA + ((endA - startA) * s) / steps;
        const pt: NormalizedPoint = {
          x: prim.cx + prim.rx * Math.cos(a),
          y: prim.cy + prim.ry * Math.sin(a),
        };
        if (prev) {
          out.push({
            p1: prev,
            p2: pt,
            kind,
            label: layerName,
            layerIndex: prim.layerIndex,
            isCurveBoundary: true,
          });
        }
        prev = pt;
      }
    }
  }
  return { edges: out, nearbyCurves };
}

function queryLocalObstacleEdges(params: {
  origin: NormalizedPoint;
  maxRayIso: number;
  aspect: number;
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  textExclusionBoxes?: Array<{ minX: number; minY: number; maxX: number; maxY: number }>;
  spatialIndex?: SpatialIndexLike;
  hiddenLayerIndices?: ReadonlySet<number>;
  layersByIndex: Map<number, CadLayerInfo>;
  ductProfiles: DuctOuterCasingProfile[];
}): { edges: ClearanceObstacleEdge[]; nearbyCurves: CadCurvePrimitive[] } {
  const {
    origin,
    maxRayIso,
    aspect,
    vectorSegments,
    curvePrimitives,
    textExclusionBoxes = [],
    spatialIndex,
    hiddenLayerIndices,
    layersByIndex,
    ductProfiles,
  } = params;

  const rx = maxRayIso / aspect;
  const ry = maxRayIso;
  const rawSegs = spatialIndex
    ? spatialIndex.querySegmentsNear(origin, rx, ry)
    : vectorSegments;

  const minX = origin.x - rx;
  const maxX = origin.x + rx;
  const minY = origin.y - ry;
  const maxY = origin.y + ry;

  const cadEdges: ClearanceObstacleEdge[] = [];
  for (let i = 0; i < rawSegs.length; i++) {
    const seg = rawSegs[i];
    if (
      hiddenLayerIndices &&
      seg.layerIndex !== undefined &&
      hiddenLayerIndices.has(seg.layerIndex)
    ) {
      continue;
    }
    if (
      Math.max(seg.p1.x, seg.p2.x) < minX ||
      Math.min(seg.p1.x, seg.p2.x) > maxX ||
      Math.max(seg.p1.y, seg.p2.y) < minY ||
      Math.min(seg.p1.y, seg.p2.y) > maxY
    ) {
      continue;
    }
    if (Math.hypot((seg.p2.x - seg.p1.x) * aspect, seg.p2.y - seg.p1.y) < 1e-5) {
      continue;
    }
    const layerName =
      seg.layerIndex !== undefined ? layersByIndex.get(seg.layerIndex)?.name : undefined;
    if (isNoisyCadLayerName(layerName)) {
      continue;
    }
    if (isShortStrokeInsideTextBox(seg.p1, seg.p2, aspect, textExclusionBoxes)) {
      continue;
    }
    cadEdges.push({
      p1: seg.p1,
      p2: seg.p2,
      kind: classifyCadLayerSurfaceKind(layerName),
      label: layerName,
      layerIndex: seg.layerIndex,
    });
  }

  const cleanCadEdges = filterSheetBackgroundGridEdges(
    filterDenseHatchNoise(cadEdges, aspect),
    aspect
  );
  const edges: ClearanceObstacleEdge[] = [...cleanCadEdges];
  let nearbyCurves: CadCurvePrimitive[] = [];

  if (curvePrimitives && curvePrimitives.length > 0) {
    const curveRes = sampleCurvePrimitivesNear(
      curvePrimitives,
      origin,
      maxRayIso,
      aspect,
      hiddenLayerIndices,
      layersByIndex
    );
    nearbyCurves = curveRes.nearbyCurves;
    for (const ce of curveRes.edges) edges.push(ce);
  }

  for (const dp of ductProfiles) {
    if (!doesProfileIntersectBounds(dp, minX, minY, maxX, maxY)) continue;
    for (const de of dp.edges) {
      if (
        Math.max(de.p1.x, de.p2.x) < minX ||
        Math.min(de.p1.x, de.p2.x) > maxX ||
        Math.max(de.p1.y, de.p2.y) < minY ||
        Math.min(de.p1.y, de.p2.y) > maxY
      ) {
        continue;
      }
      edges.push(de);
    }
  }

  return { edges, nearbyCurves };
}

interface RayHit {
  point: NormalizedPoint;
  tIso: number;
  edge: ClearanceObstacleEdge;
}

function castVectorRay(
  origin: NormalizedPoint,
  dxIso: number,
  dyIso: number,
  edges: ClearanceObstacleEdge[],
  aspect: number,
  maxRayIso: number,
  minTIso: number,
  skipDuctId?: string
): RayHit | null {
  const ox = origin.x * aspect;
  const oy = origin.y;
  let bestHit: RayHit | null = null;

  for (let i = 0; i < edges.length; i++) {
    const edge = edges[i];
    if (skipDuctId && edge.ductItemId === skipDuctId) continue;

    const ax = edge.p1.x * aspect;
    const ay = edge.p1.y;
    const bx = edge.p2.x * aspect;
    const by = edge.p2.y;
    const sx = bx - ax;
    const sy = by - ay;

    const denom = dxIso * sy - dyIso * sx;
    if (Math.abs(denom) < 1e-9) continue;

    const qx = ax - ox;
    const qy = ay - oy;
    const t = (qx * sy - qy * sx) / denom;
    if (t <= minTIso || t > maxRayIso) continue;
    if (bestHit && t >= bestHit.tIso) continue;

    const u = (qx * dyIso - qy * dxIso) / denom;
    if (u < -0.002 || u > 1.002) continue;

    bestHit = {
      point: {
        x: clamp01((ox + dxIso * t) / aspect),
        y: clamp01(oy + dyIso * t),
      },
      tIso: t,
      edge,
    };
  }

  return bestHit;
}

function castRasterContrastRay(
  origin: NormalizedPoint,
  dxIso: number,
  dyIso: number,
  canvas: HTMLCanvasElement,
  aspect: number,
  maxRayIso: number,
  minTIso: number
): RayHit | null {
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d', { willReadFrequently: true });
  } catch {
    ctx = null;
  }
  if (!ctx || canvas.width < 4 || canvas.height < 4) return null;

  const W = canvas.width;
  const H = canvas.height;
  const maxSteps = Math.max(12, Math.min(600, Math.round(maxRayIso * H)));
  const startStep = Math.max(3, Math.ceil(minTIso * H));

  const oxPx = Math.max(0, Math.min(W - 1, Math.round(origin.x * W)));
  const oyPx = Math.max(0, Math.min(H - 1, Math.round(origin.y * H)));
  const endTIso = maxSteps / H;
  const endNx = clamp01(origin.x + (dxIso * endTIso) / aspect);
  const endNy = clamp01(origin.y + dyIso * endTIso);
  const exPx = Math.max(0, Math.min(W - 1, Math.round(endNx * W)));
  const eyPx = Math.max(0, Math.min(H - 1, Math.round(endNy * H)));

  const minPx = Math.min(oxPx, exPx);
  const maxPx = Math.max(oxPx, exPx);
  const minPy = Math.min(oyPx, eyPx);
  const maxPy = Math.max(oyPx, eyPx);
  const spanW = Math.max(1, maxPx - minPx + 1);
  const spanH = Math.max(1, maxPy - minPy + 1);

  let stripData: Uint8ClampedArray;
  try {
    stripData = ctx.getImageData(minPx, minPy, spanW, spanH).data;
  } catch {
    return null;
  }

  const originIdx = ((oyPx - minPy) * spanW + (oxPx - minPx)) * 4;
  const bgLum =
    0.299 * stripData[originIdx] +
    0.587 * stripData[originIdx + 1] +
    0.114 * stripData[originIdx + 2];

  for (let step = startStep; step <= maxSteps; step++) {
    const tIso = step / H;
    const nx = origin.x + (dxIso * tIso) / aspect;
    const ny = origin.y + dyIso * tIso;
    if (nx < 0 || nx > 1 || ny < 0 || ny > 1) break;
    const px = Math.max(minPx, Math.min(maxPx, Math.round(nx * W)));
    const py = Math.max(minPy, Math.min(maxPy, Math.round(ny * H)));
    const idx = ((py - minPy) * spanW + (px - minPx)) * 4;
    const lum =
      0.299 * stripData[idx] +
      0.587 * stripData[idx + 1] +
      0.114 * stripData[idx + 2];
    if (Math.abs(lum - bgLum) >= 42) {
      return {
        point: { x: nx, y: ny },
        tIso,
        edge: {
          p1: { x: nx, y: ny },
          p2: { x: nx, y: ny },
          kind: 'RASTER_EDGE',
        },
      };
    }
  }
  return null;
}

function castCombinedRay(params: {
  origin: NormalizedPoint;
  dxIso: number;
  dyIso: number;
  edges: ClearanceObstacleEdge[];
  aspect: number;
  maxRayIso: number;
  minTIso: number;
  skipDuctId?: string;
  sourceCanvas?: HTMLCanvasElement | null;
  useRasterFallback: boolean;
}): RayHit | null {
  const vecHit = castVectorRay(
    params.origin,
    params.dxIso,
    params.dyIso,
    params.edges,
    params.aspect,
    params.maxRayIso,
    params.minTIso,
    params.skipDuctId
  );
  if (vecHit) return vecHit;
  if (params.useRasterFallback && params.sourceCanvas) {
    return castRasterContrastRay(
      params.origin,
      params.dxIso,
      params.dyIso,
      params.sourceCanvas,
      params.aspect,
      params.maxRayIso,
      params.minTIso
    );
  }
  return null;
}

function inferOrientationFromPoints(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  aspect: number
): ClearanceAxisOrientation {
  const dx = (p2.x - p1.x) * aspect;
  const dy = p2.y - p1.y;
  if (Math.hypot(dx, dy) < 1e-8) return 'PERP';
  const angAbs = Math.abs(Math.atan2(dy, dx));
  if (angAbs < 0.045 || Math.abs(angAbs - Math.PI) < 0.045) return 'H';
  if (Math.abs(angAbs - Math.PI / 2) < 0.045) return 'V';
  return 'PERP';
}

function makeSpanCandidate(params: {
  id: string;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  sourceKind: ClearanceSurfaceKind;
  targetKind: ClearanceSurfaceKind;
  sourceLabel?: string;
  targetLabel?: string;
  fromDuctRunId?: string;
  toDuctRunId?: string;
  orientation: ClearanceAxisOrientation;
  directionTag?: ClearanceSpanCandidate['directionTag'];
  calibration?: PageCalibration;
  pageWidthPx: number;
  pageHeightPx: number;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  ductProfiles?: DuctOuterCasingProfile[];
  slabElevationMm?: number;
  activeRulePreset?: ClearanceRulePreset;
  explicitMinClearanceMm?: number;
  isCurveHit?: boolean;
}): ClearanceSpanCandidate {
  const aspect = Math.max(0.05, params.pageWidthPx / Math.max(1, params.pageHeightPx));
  const gapIso = isotropicDistance(params.p1, params.p2, aspect);
  const mmPerH = params.calibration ? getScaleFactorPerHeight(params.calibration, 'mm') : null;
  const trueGapMm = mmPerH && mmPerH > 0 ? Math.round(gapIso * mmPerH) : undefined;
  const formatted = formatDistanceLabel(
    params.p1,
    params.p2,
    params.pageWidthPx,
    params.pageHeightPx,
    params.calibration,
    params.displayUnit,
    params.language
  );

  // Check optional 3D vertical separation when ducts have elevation data
  let verticalGapMm: number | undefined;
  let slabElevationMm: number | undefined;
  let isVerticalClash = false;

  if (params.ductProfiles && params.ductProfiles.length > 0) {
    const srcDp = params.fromDuctRunId
      ? params.ductProfiles.find((d) => d.item.id === params.fromDuctRunId && d.isDuctCasing)
      : undefined;
    const dstDp = params.toDuctRunId
      ? params.ductProfiles.find((d) => d.item.id === params.toDuctRunId && d.isDuctCasing)
      : undefined;
    const srcZ = lookupProfileZAtPoint(srcDp, params.p1, aspect);
    const dstZ = lookupProfileZAtPoint(dstDp, params.p2, aspect);
    if (srcZ && dstZ) {
      const vc = evaluateVerticalClearance({
        sourceZ: srcZ,
        targetZ: dstZ,
        verticalMinMm: DEFAULT_VERTICAL_CLEARANCE_MM,
      });
      verticalGapMm = vc.verticalGapMm;
      isVerticalClash = vc.isVerticalClash;
    } else if (
      (srcZ || dstZ) &&
      params.slabElevationMm !== undefined &&
      Number.isFinite(params.slabElevationMm)
    ) {
      const vc = evaluateVerticalClearance({
        sourceZ: srcZ ?? dstZ,
        slabElevationMm: params.slabElevationMm,
        verticalMinMm: DEFAULT_VERTICAL_CLEARANCE_MM,
      });
      verticalGapMm = vc.verticalGapMm;
      slabElevationMm = vc.slabElevationMm;
      isVerticalClash = vc.isVerticalClash;
    }
  }

  let rulePreset = params.activeRulePreset;
  if (!rulePreset) {
    if (params.sourceKind === 'DUCT_OUTER' && params.targetKind === 'DUCT_OUTER') {
      rulePreset = 'DUCT_DUCT';
    } else if (params.sourceKind === 'DUCT_OUTER' || params.targetKind === 'DUCT_OUTER') {
      rulePreset = 'WALL_DUCT';
    }
  }

  return {
    id: params.id,
    p1: params.p1,
    p2: params.p2,
    sourceKind: params.sourceKind,
    targetKind: params.targetKind,
    sourceLabel: params.sourceLabel,
    targetLabel: params.targetLabel,
    fromDuctRunId: params.fromDuctRunId,
    toDuctRunId: params.toDuctRunId,
    orientation: params.orientation,
    directionTag: params.directionTag,
    gapIso,
    trueGapMm,
    formattedText: formatted.text,
    ...(rulePreset ? { rulePreset } : {}),
    ...(params.explicitMinClearanceMm !== undefined
      ? { minClearanceMm: params.explicitMinClearanceMm }
      : {}),
    ...(verticalGapMm !== undefined ? { verticalGapMm } : {}),
    ...(slabElevationMm !== undefined ? { slabElevationMm } : {}),
    ...(isVerticalClash ? { isVerticalClash: true } : {}),
    ...(params.isCurveHit ? { isCurveHit: true } : {}),
  };
}

/**
 * Traces contiguous connected CAD segments across shared endpoints/corners so PICK_SOURCE lock
 * stays locked smoothly along multi-segment corridors, angled walls, and closed columns.
 */
export function traceConnectedWallChain(
  seed: ClearanceObstacleEdge,
  pool: ClearanceObstacleEdge[],
  aspect: number,
  maxSegments = 80
): ClearanceObstacleEdge[] {
  const chain: ClearanceObstacleEdge[] = [seed];
  const used = new Set<ClearanceObstacleEdge>([seed]);
  const jointTolIso = 0.008;

  const isEndpointNear = (a: NormalizedPoint, b: NormalizedPoint): boolean =>
    isotropicDistance(a, b, aspect) <= jointTolIso;

  let expanded = true;
  while (expanded && chain.length < maxSegments) {
    expanded = false;
    const batchStartLen = chain.length;
    for (let c = 0; c < batchStartLen && chain.length < maxSegments; c++) {
      const cur = chain[c];
      for (let i = 0; i < pool.length && chain.length < maxSegments; i++) {
        const cand = pool[i];
        if (used.has(cand) || cand.ductItemId) continue;
        if (
          seed.layerIndex !== undefined &&
          cand.layerIndex !== undefined &&
          seed.layerIndex !== cand.layerIndex
        ) {
          continue;
        }
        const touches =
          isEndpointNear(cur.p1, cand.p1) ||
          isEndpointNear(cur.p1, cand.p2) ||
          isEndpointNear(cur.p2, cand.p1) ||
          isEndpointNear(cur.p2, cand.p2);
        if (touches) {
          used.add(cand);
          chain.push(cand);
          expanded = true;
        }
      }
    }
  }

  return chain;
}

/**
 * Picks a Duct outer face, sized General Measurement, continuous CAD wall chain, or curve under the cursor
 * so PICK_SOURCE mode can lock onto it and sweep-measure true perpendicular clearances.
 */
export function findClearanceSourceAtPoint(params: {
  cursorNorm: NormalizedPoint;
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  cadTextAnnotations?: CadTextAnnotation[];
  spatialIndex?: SpatialIndexLike;
  hiddenLayerIndices?: ReadonlySet<number>;
  layers?: CadLayerInfo[];
  savedDucts: MeasurementItem[];
  precomputedDuctProfiles?: DuctOuterCasingProfile[];
  calibration?: PageCalibration;
  pageWidthPx: number;
  pageHeightPx: number;
  tolerancePx?: number;
  snapToEdges?: boolean;
  preferredAnchorMode?: ClearancePickAnchorMode;
}): LockedClearanceSource | null {
  const {
    cursorNorm,
    vectorSegments,
    curvePrimitives,
    cadTextAnnotations,
    spatialIndex,
    hiddenLayerIndices,
    layers,
    savedDucts,
    precomputedDuctProfiles,
    calibration,
    pageWidthPx,
    pageHeightPx,
    tolerancePx = 18,
    snapToEdges = true,
    preferredAnchorMode = 'EDGE',
  } = params;

  if (!snapToEdges) {
    return {
      kind: 'MANUAL',
      edges: [],
      anchorHint: cursorNorm,
      anchorMode: 'POINT',
      isContinuousChain: false,
    };
  }

  const aspect = Math.max(0.05, pageWidthPx / Math.max(1, pageHeightPx));
  const tolIso = Math.max(0.003, tolerancePx / Math.max(1, pageHeightPx));
  const ductProfiles =
    precomputedDuctProfiles ??
    buildDuctOuterCasingProfiles(savedDucts, calibration, pageWidthPx, pageHeightPx);

  // Priority 1: Check saved ducts & sized General runs (inside casing OR near outer face)
  const tolX = tolIso / aspect;
  let bestDuct: {
    profile: DuctOuterCasingProfile;
    distIso: number;
    projPoint: NormalizedPoint;
  } | null = null;
  for (const dp of ductProfiles) {
    if (
      !doesProfileIntersectBounds(
        dp,
        cursorNorm.x - tolX,
        cursorNorm.y - tolIso,
        cursorNorm.x + tolX,
        cursorNorm.y + tolIso
      )
    ) {
      continue;
    }
    if (
      preferredAnchorMode !== 'POINT' &&
      dp.isDuctCasing &&
      dp.polygon.length >= 3 &&
      isPointInPolygonNorm(cursorNorm, dp.polygon)
    ) {
      return {
        kind: 'DUCT_OUTER',
        label: dp.label,
        ductItemId: dp.item.id,
        edges: dp.edges,
        anchorHint: cursorNorm,
        anchorMode: preferredAnchorMode,
        isContinuousChain: true,
      };
    }
    for (const edge of dp.edges) {
      const proj = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
      if (proj.distIso <= tolIso && (!bestDuct || proj.distIso < bestDuct.distIso)) {
        bestDuct = { profile: dp, distIso: proj.distIso, projPoint: proj.point };
      }
    }
  }
  if (bestDuct) {
    return {
      kind: bestDuct.profile.isDuctCasing ? 'DUCT_OUTER' : 'CAD_OBJECT',
      label: bestDuct.profile.label,
      ductItemId: bestDuct.profile.item.id,
      edges: bestDuct.profile.edges,
      anchorHint: preferredAnchorMode === 'POINT' ? bestDuct.projPoint : cursorNorm,
      anchorMode: preferredAnchorMode,
      isContinuousChain: preferredAnchorMode === 'EDGE',
    };
  }
  if (preferredAnchorMode === 'POINT') {
    for (const dp of ductProfiles) {
      if (dp.isDuctCasing && dp.polygon.length >= 3 && isPointInPolygonNorm(cursorNorm, dp.polygon)) {
        return {
          kind: 'DUCT_OUTER',
          label: dp.label,
          ductItemId: dp.item.id,
          edges: dp.edges,
          anchorHint: cursorNorm,
          anchorMode: 'POINT',
          isContinuousChain: false,
        };
      }
    }
  }

  // Priority 2: Nearest clean CAD vector chain, corner/endpoint, or curve primitive
  const layersByIndex = new Map<number, CadLayerInfo>();
  if (layers) {
    for (const l of layers) layersByIndex.set(l.index, l);
  }
  const textBoxes = buildTextExclusionBoxes(cadTextAnnotations);
  const { edges: localEdges, nearbyCurves } = queryLocalObstacleEdges({
    origin: cursorNorm,
    maxRayIso: Math.max(0.45, tolIso * 6),
    aspect,
    vectorSegments,
    curvePrimitives,
    textExclusionBoxes: textBoxes,
    spatialIndex,
    hiddenLayerIndices,
    layersByIndex,
    ductProfiles: [],
  });

  // Check corners / endpoints slightly ahead of interior segments in POINT mode so corners lock crisply
  let bestCorner: { edge: ClearanceObstacleEdge; distIso: number; pt: NormalizedPoint } | null =
    null;
  let bestEdge: { edge: ClearanceObstacleEdge; distIso: number; proj: NormalizedPoint } | null =
    null;
  for (const edge of localEdges) {
    const p = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
    if (p.distIso <= tolIso && (!bestEdge || p.distIso < bestEdge.distIso)) {
      bestEdge = { edge, distIso: p.distIso, proj: p.point };
    }
    for (const ep of [edge.p1, edge.p2]) {
      const dEp = isotropicDistance(cursorNorm, ep, aspect);
      if (dEp <= tolIso * 0.85 && (!bestCorner || dEp < bestCorner.distIso)) {
        bestCorner = { edge, distIso: dEp, pt: ep };
      }
    }
  }
  for (const prim of nearbyCurves) {
    const cp = projectPointToCurvePrimitiveIso(cursorNorm, prim, aspect);
    if (cp && cp.distIso <= tolIso && (!bestEdge || cp.distIso < bestEdge.distIso)) {
      const layerName =
        prim.layerIndex !== undefined ? layersByIndex.get(prim.layerIndex)?.name : undefined;
      bestEdge = {
        edge: {
          p1: cp.point,
          p2: cp.point,
          kind: classifyCadLayerSurfaceKind(layerName),
          label: layerName,
          layerIndex: prim.layerIndex,
          isCurveBoundary: true,
        },
        distIso: cp.distIso,
        proj: cp.point,
      };
    }
  }

  if (preferredAnchorMode === 'POINT') {
    if (bestCorner && (!bestEdge || bestCorner.distIso <= bestEdge.distIso + tolIso * 0.2)) {
      return {
        kind: bestCorner.edge.kind,
        label: bestCorner.edge.label,
        edges: [bestCorner.edge],
        anchorHint: bestCorner.pt,
        anchorMode: 'POINT',
        isContinuousChain: false,
      };
    }
    if (bestEdge) {
      return {
        kind: bestEdge.edge.kind,
        label: bestEdge.edge.label,
        edges: [bestEdge.edge],
        anchorHint: bestEdge.proj,
        anchorMode: 'POINT',
        isContinuousChain: false,
      };
    }
    // Open coordinate click in POINT mode always starts right where clicked
    return {
      kind: 'MANUAL',
      edges: [],
      anchorHint: cursorNorm,
      anchorMode: 'POINT',
      isContinuousChain: false,
    };
  }

  if (bestEdge) {
    const chainedEdges = traceConnectedWallChain(bestEdge.edge, localEdges, aspect, 80);
    return {
      kind: bestEdge.edge.kind,
      label: bestEdge.edge.label,
      edges: chainedEdges,
      anchorHint: bestEdge.proj,
      anchorMode: 'EDGE',
      isContinuousChain: chainedEdges.length > 1,
    };
  }

  return null;
}

/**
 * Returns true only when an edge itself is genuinely oblique (neither horizontal nor vertical)
 * and has meaningful length so H/V wall corner endpoints never trigger false diagonal snaps.
 */
function isGenuinelyDiagonalSegment(
  edge: ClearanceObstacleEdge,
  aspect: number,
  minLenIso: number
): boolean {
  const dx = (edge.p2.x - edge.p1.x) * aspect;
  const dy = edge.p2.y - edge.p1.y;
  const len = Math.hypot(dx, dy);
  if (len < minLenIso) return false;
  const ux = Math.abs(dx / len);
  const uy = Math.abs(dy / len);
  return ux >= 0.04 && uy >= 0.04;
}

function effectiveGapWithHysteresis(
  span: ClearanceSpanCandidate,
  previousPrimaryOrientation?: ClearanceAxisOrientation
): number {
  if (!previousPrimaryOrientation) return span.gapIso;
  return span.orientation === previousPrimaryOrientation ? span.gapIso * 0.82 : span.gapIso;
}

/**
 * Resolves live laser-snap clearances at the pointer in <1-2ms using noise filtering,
 * calibrated duct & general outer casings, true perpendicular casting to any angled wall/curve,
 * continuous Pick Lock tracking, 3D crossing/slab elevation checks, and raster fallback.
 */
export function resolveClearanceProbe(input: ResolveClearanceProbeInput): ClearanceProbeResult {
  const {
    cursorNorm,
    mode,
    lockedSource,
    vectorSegments,
    curvePrimitives,
    cadTextAnnotations,
    spatialIndex,
    hiddenLayerIndices,
    layers,
    savedDucts,
    precomputedDuctProfiles,
    calibration,
    pageWidthPx,
    pageHeightPx,
    displayUnit,
    language,
    sourceCanvas,
    maxRayIso = 0.4,
    crossSelectDirection = 'AUTO_SHORTEST',
    activeRulePreset,
    minClearanceMm,
    slabElevationMm,
    zoom,
    isCoarsePointer,
    snapToEdges = true,
    axisLock = 'AUTO',
    previousPrimaryOrientation,
  } = input;

  const W = Math.max(1, pageWidthPx || 1000);
  const H = Math.max(1, pageHeightPx || 1000);
  const aspect = Math.max(0.05, W / H);
  const minTIso = Math.max(0.0005, 1.5 / H);

  const layersByIndex = new Map<number, CadLayerInfo>();
  if (layers) {
    for (const l of layers) layersByIndex.set(l.index, l);
  }

  const ductProfiles =
    precomputedDuctProfiles ??
    buildDuctOuterCasingProfiles(savedDucts, calibration, W, H);
  const textBoxes = buildTextExclusionBoxes(cadTextAnnotations);

  const useRasterFallback =
    vectorSegments.length === 0 &&
    (curvePrimitives?.length ?? 0) === 0 &&
    ductProfiles.length === 0;

  // Mode: PICK_SOURCE when starting point or reference wall chain/duct is locked
  if (
    mode === 'PICK_SOURCE' &&
    lockedSource &&
    (lockedSource.anchorMode === 'POINT' || lockedSource.edges.length > 0)
  ) {
    const { edges: rawLocalEdges, nearbyCurves } = queryLocalObstacleEdges({
      origin: cursorNorm,
      maxRayIso: 0.45,
      aspect,
      vectorSegments,
      curvePrimitives,
      textExclusionBoxes: textBoxes,
      spatialIndex,
      hiddenLayerIndices,
      layersByIndex,
      ductProfiles,
    });
    const isSameEdgeEndpoints = (a: ClearanceObstacleEdge, b: ClearanceObstacleEdge): boolean => {
      const eps = 2e-5;
      const fwd =
        Math.abs(a.p1.x - b.p1.x) <= eps &&
        Math.abs(a.p1.y - b.p1.y) <= eps &&
        Math.abs(a.p2.x - b.p2.x) <= eps &&
        Math.abs(a.p2.y - b.p2.y) <= eps;
      if (fwd) return true;
      return (
        Math.abs(a.p1.x - b.p2.x) <= eps &&
        Math.abs(a.p1.y - b.p2.y) <= eps &&
        Math.abs(a.p2.x - b.p1.x) <= eps &&
        Math.abs(a.p2.y - b.p1.y) <= eps
      );
    };
    const excludeLockedCadEdges =
      lockedSource.anchorMode !== 'POINT' && !lockedSource.ductItemId && lockedSource.edges.length > 0;
    const localEdges = rawLocalEdges.filter((e) => {
      if (lockedSource.ductItemId && e.ductItemId === lockedSource.ductItemId) return false;
      if (excludeLockedCadEdges && !e.ductItemId && lockedSource.edges.some((le) => isSameEdgeEndpoints(e, le))) {
        return false;
      }
      return true;
    });

    const effZoom = Math.max(0.25, zoom ?? 1);
    const snapTolIso = !snapToEdges
      ? 0
      : Math.min(0.015, Math.max(0.0014, (isCoarsePointer ? 16 : 10) / (H * effZoom)));
    let hoveredTargetEdge: {
      edge: ClearanceObstacleEdge;
      point: NormalizedPoint;
      distIso: number;
      isCurve: boolean;
    } | null = null;

    if (snapTolIso > 0) {
      // Check corners/endpoints first for crisp target locking
      for (const edge of localEdges) {
        for (const ep of [edge.p1, edge.p2]) {
          const dEp = isotropicDistance(cursorNorm, ep, aspect);
          if (
            dEp <= snapTolIso * 0.78 &&
            (!hoveredTargetEdge || dEp < hoveredTargetEdge.distIso)
          ) {
            hoveredTargetEdge = {
              edge,
              point: ep,
              distIso: dEp,
              isCurve: Boolean(edge.isCurveBoundary),
            };
          }
        }
      }

      // Analytical curve hit check for exact radial perpendicularity on circles/arcs
      for (const prim of nearbyCurves) {
        const cp = projectPointToCurvePrimitiveIso(cursorNorm, prim, aspect);
        if (cp && cp.distIso <= snapTolIso && (!hoveredTargetEdge || cp.distIso < hoveredTargetEdge.distIso)) {
          const layerName =
            prim.layerIndex !== undefined ? layersByIndex.get(prim.layerIndex)?.name : undefined;
          hoveredTargetEdge = {
            edge: {
              p1: cp.point,
              p2: cp.point,
              kind: classifyCadLayerSurfaceKind(layerName),
              label: layerName,
              layerIndex: prim.layerIndex,
              isCurveBoundary: true,
            },
            point: cp.point,
            distIso: cp.distIso,
            isCurve: true,
          };
        }
      }

      for (const edge of localEdges) {
        const p = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
        if (
          p.distIso <= snapTolIso &&
          (!hoveredTargetEdge || p.distIso < hoveredTargetEdge.distIso - snapTolIso * 0.15)
        ) {
          hoveredTargetEdge = {
            edge,
            point: p.point,
            distIso: p.distIso,
            isCurve: Boolean(edge.isCurveBoundary),
          };
        }
      }
    }

    const rawTargetPt = hoveredTargetEdge ? hoveredTargetEdge.point : cursorNorm;

    if (lockedSource.anchorMode === 'POINT' || lockedSource.edges.length === 0) {
      const anchorPt = lockedSource.anchorHint ?? lockedSource.edges[0]?.p1 ?? cursorNorm;
      let finalTargetPt = rawTargetPt;
      let finalTargetEdge = hoveredTargetEdge;

      if (axisLock === 'H') {
        finalTargetPt = { x: rawTargetPt.x, y: anchorPt.y };
        if (snapTolIso > 0) {
          // If cursor aims horizontally onto an edge crossing y=anchorPt.y, snap X crisply onto that edge
          let bestCrossX: { pt: NormalizedPoint; distIso: number; edge: ClearanceObstacleEdge } | null = null;
          const probeAlongH: NormalizedPoint = { x: cursorNorm.x, y: anchorPt.y };
          for (const ed of localEdges) {
            const p = projectPointOnSegmentIso(probeAlongH, ed.p1, ed.p2, aspect);
            if (p.distIso <= snapTolIso && (!bestCrossX || p.distIso < bestCrossX.distIso)) {
              bestCrossX = {
                pt: { x: p.point.x, y: anchorPt.y },
                distIso: p.distIso,
                edge: ed,
              };
            }
          }
          if (bestCrossX) {
            finalTargetPt = bestCrossX.pt;
            finalTargetEdge = {
              edge: bestCrossX.edge,
              point: bestCrossX.pt,
              distIso: bestCrossX.distIso,
              isCurve: Boolean(bestCrossX.edge.isCurveBoundary),
            };
          }
        }
      } else if (axisLock === 'V') {
        finalTargetPt = { x: anchorPt.x, y: rawTargetPt.y };
        if (snapTolIso > 0) {
          let bestCrossY: { pt: NormalizedPoint; distIso: number; edge: ClearanceObstacleEdge } | null = null;
          const probeAlongV: NormalizedPoint = { x: anchorPt.x, y: cursorNorm.y };
          for (const ed of localEdges) {
            const p = projectPointOnSegmentIso(probeAlongV, ed.p1, ed.p2, aspect);
            if (p.distIso <= snapTolIso && (!bestCrossY || p.distIso < bestCrossY.distIso)) {
              bestCrossY = {
                pt: { x: anchorPt.x, y: p.point.y },
                distIso: p.distIso,
                edge: ed,
              };
            }
          }
          if (bestCrossY) {
            finalTargetPt = bestCrossY.pt;
            finalTargetEdge = {
              edge: bestCrossY.edge,
              point: bestCrossY.pt,
              distIso: bestCrossY.distIso,
              isCurve: Boolean(bestCrossY.edge.isCurveBoundary),
            };
          }
        }
      }

      const spanDistIso = isotropicDistance(anchorPt, finalTargetPt, aspect);
      if (spanDistIso <= minTIso) {
        return {
          mode,
          probePoint: cursorNorm,
          primarySpan: null,
          crossSpans: [],
          highlightedDuctOuterEdges:
            lockedSource.edges.length > 0 ? lockedSource.edges : undefined,
        };
      }

      const orientation: ClearanceAxisOrientation =
        axisLock === 'H' || axisLock === 'V'
          ? axisLock
          : inferOrientationFromPoints(anchorPt, finalTargetPt, aspect);
      const span = makeSpanCandidate({
        id: 'pick-span',
        p1: anchorPt,
        p2: finalTargetPt,
        sourceKind: lockedSource.kind,
        targetKind: finalTargetEdge ? finalTargetEdge.edge.kind : 'MANUAL',
        sourceLabel: lockedSource.label,
        targetLabel: finalTargetEdge?.edge.label,
        fromDuctRunId: lockedSource.ductItemId,
        toDuctRunId: finalTargetEdge?.edge.ductItemId,
        orientation,
        directionTag: 'PICK',
        calibration,
        pageWidthPx: W,
        pageHeightPx: H,
        displayUnit,
        language,
        ductProfiles,
        slabElevationMm,
        activeRulePreset,
        explicitMinClearanceMm: minClearanceMm,
        isCurveHit: finalTargetEdge?.isCurve,
      });
      return {
        mode,
        probePoint: cursorNorm,
        primarySpan: span,
        crossSpans: [span],
        highlightedDuctOuterEdges:
          lockedSource.edges.length > 0 ? lockedSource.edges : undefined,
      };
    }

    // EDGE slide mode: perpendicular projection (or axis-locked horizontal/vertical ray) onto locked edges
    let bestSourceProj: { point: NormalizedPoint; distIso: number } | null = null;
    if (axisLock === 'H' || axisLock === 'V') {
      const dirs =
        axisLock === 'H'
          ? [
              { dx: 1, dy: 0 },
              { dx: -1, dy: 0 },
            ]
          : [
              { dx: 0, dy: 1 },
              { dx: 0, dy: -1 },
            ];
      for (const d of dirs) {
        const hit = castVectorRay(
          rawTargetPt,
          d.dx,
          d.dy,
          lockedSource.edges,
          aspect,
          maxRayIso * 2,
          minTIso
        );
        if (hit && (!bestSourceProj || hit.tIso < bestSourceProj.distIso)) {
          bestSourceProj = { point: hit.point, distIso: hit.tIso };
        }
      }
    } else {
      for (const srcEdge of lockedSource.edges) {
        const p = projectPointOnSegmentIso(rawTargetPt, srcEdge.p1, srcEdge.p2, aspect);
        if (!bestSourceProj || p.distIso < bestSourceProj.distIso) {
          bestSourceProj = { point: p.point, distIso: p.distIso };
        }
      }
    }

    if (bestSourceProj && bestSourceProj.distIso > minTIso) {
      const finalSourcePt = bestSourceProj.point;
      const finalTargetPt = rawTargetPt;

      const orientation =
        axisLock === 'H' || axisLock === 'V'
          ? axisLock
          : inferOrientationFromPoints(finalSourcePt, finalTargetPt, aspect);
      const span = makeSpanCandidate({
        id: 'pick-span',
        p1: finalSourcePt,
        p2: finalTargetPt,
        sourceKind: lockedSource.kind,
        targetKind: hoveredTargetEdge ? hoveredTargetEdge.edge.kind : 'MANUAL',
        sourceLabel: lockedSource.label,
        targetLabel: hoveredTargetEdge?.edge.label,
        fromDuctRunId: lockedSource.ductItemId,
        toDuctRunId: hoveredTargetEdge?.edge.ductItemId,
        orientation,
        directionTag: 'PICK',
        calibration,
        pageWidthPx: W,
        pageHeightPx: H,
        displayUnit,
        language,
        ductProfiles,
        slabElevationMm,
        activeRulePreset,
        explicitMinClearanceMm: minClearanceMm,
        isCurveHit: hoveredTargetEdge?.isCurve,
      });
      return {
        mode,
        probePoint: cursorNorm,
        primarySpan: span,
        crossSpans: [span],
        highlightedDuctOuterEdges: lockedSource.edges,
      };
    }

    return {
      mode,
      probePoint: cursorNorm,
      primarySpan: null,
      crossSpans: [],
      highlightedDuctOuterEdges: lockedSource.edges,
    };
  }

  // Detect ALL duct casings containing the cursor (supports 2D crossing + 3D vertical Z clash checks!)
  const insideDucts: DuctOuterCasingProfile[] = [];
  for (const dp of ductProfiles) {
    if (!dp.isDuctCasing) continue;
    if (!doesProfileIntersectBounds(dp, cursorNorm.x, cursorNorm.y, cursorNorm.x, cursorNorm.y)) {
      continue;
    }
    if (dp.polygon.length >= 3 && isPointInPolygonNorm(cursorNorm, dp.polygon)) {
      insideDucts.push(dp);
    }
  }
  const insideDuct = insideDucts[0] ?? null;

  let crossingCheck: ClearanceCrossingCheck | null = null;
  if (insideDucts.length >= 2) {
    const dA = insideDucts[0];
    const dB = insideDucts[1];
    const zA = lookupProfileZAtPoint(dA, cursorNorm, aspect);
    const zB = lookupProfileZAtPoint(dB, cursorNorm, aspect);
    const vc = evaluateVerticalClearance({
      sourceZ: zA,
      targetZ: zB,
      verticalMinMm: DEFAULT_VERTICAL_CLEARANCE_MM,
    });
    const hasElevData = Boolean(zA && zB);
    const isVertClash = hasElevData ? vc.isVerticalClash : true;
    crossingCheck = {
      fromLabel: dA.label,
      toLabel: dB.label,
      fromDuctRunId: dA.item.id,
      toDuctRunId: dB.item.id,
      p1: cursorNorm,
      p2: { x: clamp01(cursorNorm.x + 0.002 / aspect), y: clamp01(cursorNorm.y + 0.002) },
      verticalGapMm: vc.verticalGapMm,
      isVerticalClash: isVertClash,
      reason: vc.reason === 'SLAB_CLASH' || vc.reason === 'SLAB_OK' ? undefined : vc.reason,
    };
  }

  const { edges: localEdges, nearbyCurves } = queryLocalObstacleEdges({
    origin: cursorNorm,
    maxRayIso,
    aspect,
    vectorSegments,
    curvePrimitives,
    textExclusionBoxes: textBoxes,
    spatialIndex,
    hiddenLayerIndices,
    layersByIndex,
    ductProfiles,
  });

  // Inside a saved duct: cast cardinal + true perpendicular outward rays from duct outer faces
  if (insideDuct) {
    const extObstacleEdges = localEdges.filter(
      (ed) => !isEdgeOwnedByDuctCasing(ed, insideDuct, aspect)
    );
    const cardinalDirs: Array<{
      tag: 'N' | 'S' | 'E' | 'W';
      dx: number;
      dy: number;
      orientation: ClearanceAxisOrientation;
    }> = [
      { tag: 'N', dx: 0, dy: -1, orientation: 'V' },
      { tag: 'S', dx: 0, dy: 1, orientation: 'V' },
      { tag: 'E', dx: 1, dy: 0, orientation: 'H' },
      { tag: 'W', dx: -1, dy: 0, orientation: 'H' },
    ];

    let nearestWallProj: {
      point: NormalizedPoint;
      nx: number;
      ny: number;
      distIso: number;
    } | null = null;
    for (const edge of insideDuct.edges) {
      const p = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
      if (!nearestWallProj || p.distIso < nearestWallProj.distIso) {
        nearestWallProj = { point: p.point, nx: p.nx, ny: p.ny, distIso: p.distIso };
      }
    }

    const castOutFromDuctAxis = (
      dx: number,
      dy: number,
      orientation: ClearanceAxisOrientation,
      tag: ClearanceSpanCandidate['directionTag']
    ): ClearanceSpanCandidate | null => {
      const selfExit = castVectorRay(
        cursorNorm,
        dx,
        dy,
        insideDuct.edges,
        aspect,
        0.18,
        1e-5
      );
      if (!selfExit) return null;
      const extOrigin: NormalizedPoint = {
        x: clamp01(selfExit.point.x + (dx * 0.0002) / aspect),
        y: clamp01(selfExit.point.y + dy * 0.0002),
      };
      const extHit = castCombinedRay({
        origin: extOrigin,
        dxIso: dx,
        dyIso: dy,
        edges: extObstacleEdges,
        aspect,
        maxRayIso,
        minTIso,
        skipDuctId: insideDuct.item.id,
        sourceCanvas,
        useRasterFallback,
      });
      if (!extHit) return null;
      return makeSpanCandidate({
        id: `duct-out-${tag}-${Math.round(dx * 100)}_${Math.round(dy * 100)}`,
        p1: selfExit.point,
        p2: extHit.point,
        sourceKind: 'DUCT_OUTER',
        targetKind: extHit.edge.kind,
        sourceLabel: insideDuct.label,
        targetLabel: extHit.edge.label,
        fromDuctRunId: insideDuct.item.id,
        toDuctRunId: extHit.edge.ductItemId,
        orientation: inferOrientationFromPoints(selfExit.point, extHit.point, aspect) || orientation,
        directionTag: tag,
        calibration,
        pageWidthPx: W,
        pageHeightPx: H,
        displayUnit,
        language,
        ductProfiles,
        slabElevationMm,
        activeRulePreset,
        explicitMinClearanceMm: minClearanceMm,
        isCurveHit: Boolean(extHit.edge.isCurveBoundary),
      });
    };

    const crossSpans: ClearanceSpanCandidate[] = [];
    for (const d of cardinalDirs) {
      const span = castOutFromDuctAxis(d.dx, d.dy, d.orientation, d.tag);
      if (span) crossSpans.push(span);
    }

    const perpCandidates: ClearanceSpanCandidate[] = [];
    const allowInsidePerp = mode === 'AUTO_PAIR' && axisLock === 'AUTO' && snapToEdges;
    if (allowInsidePerp && nearestWallProj) {
      const s1 = castOutFromDuctAxis(nearestWallProj.nx, nearestWallProj.ny, 'PERP', 'PERP');
      const s2 = castOutFromDuctAxis(-nearestWallProj.nx, -nearestWallProj.ny, 'PERP', 'PERP');
      if (s1) perpCandidates.push(s1);
      if (s2) perpCandidates.push(s2);
    }

    // Also measure closest true perpendicular gap from the duct face to any angled wall / circular column nearby
    const angledDirsChecked: Array<{ dx: number; dy: number }> = [];
    if (allowInsidePerp) {
      const minAngledLenIso = Math.min(0.012, 10 / H);
      const insideAdaptiveRadiusIso = Math.min(maxRayIso * 0.55, 0.22);
      for (const prim of nearbyCurves) {
        const cp = projectPointToCurvePrimitiveIso(cursorNorm, prim, aspect);
        if (!cp || cp.distIso > insideAdaptiveRadiusIso) continue;
        const dxC = (cp.point.x - cursorNorm.x) * aspect;
        const dyC = cp.point.y - cursorNorm.y;
        const lenC = Math.hypot(dxC, dyC);
        if (lenC > 1e-6) {
          const sCurve = castOutFromDuctAxis(dxC / lenC, dyC / lenC, 'PERP', 'PERP');
          if (sCurve) perpCandidates.push(sCurve);
        }
      }
      for (let i = 0; i < extObstacleEdges.length; i++) {
        const edge = extObstacleEdges[i];
        if (!edge.ductItemId && !isGenuinelyDiagonalSegment(edge, aspect, minAngledLenIso)) {
          continue;
        }
        const p = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
        if (p.distIso > insideAdaptiveRadiusIso || p.t <= 0.01 || p.t >= 0.99) continue;
        const dxE = (p.point.x - cursorNorm.x) * aspect;
        const dyE = p.point.y - cursorNorm.y;
        const lenE = Math.hypot(dxE, dyE);
        if (lenE < 1e-6) continue;
        const ux = dxE / lenE;
        const uy = dyE / lenE;
        const isNearHV = Math.abs(ux) < 0.035 || Math.abs(uy) < 0.035;
        if (isNearHV) continue;
        if (
          angledDirsChecked.some((d) => Math.abs(d.dx * ux + d.dy * uy) > 0.985)
        ) {
          continue;
        }
        angledDirsChecked.push({ dx: ux, dy: uy });
        const sAng = castOutFromDuctAxis(ux, uy, 'PERP', 'PERP');
        if (sAng) perpCandidates.push(sAng);
        if (angledDirsChecked.length >= 6) break;
      }
    }

    let primarySpan: ClearanceSpanCandidate | null = null;
    if (mode === 'FOUR_WAY_CROSS') {
      if (crossSelectDirection !== 'AUTO_SHORTEST') {
        primarySpan = crossSpans.find((s) => s.directionTag === crossSelectDirection) ?? null;
      }
      if (!primarySpan && crossSpans.length > 0) {
        primarySpan = [...crossSpans].sort((a, b) => a.gapIso - b.gapIso)[0];
      }
    } else {
      const axisFilteredCross =
        axisLock === 'H'
          ? crossSpans.filter((s) => s.orientation === 'H')
          : axisLock === 'V'
            ? crossSpans.filter((s) => s.orientation === 'V')
            : crossSpans;
      const all = axisLock === 'AUTO' ? [...perpCandidates, ...axisFilteredCross] : axisFilteredCross;
      if (all.length > 0) {
        all.sort((a, b) => {
          const effA =
            axisLock === 'AUTO' ? effectiveGapWithHysteresis(a, previousPrimaryOrientation) : a.gapIso;
          const effB =
            axisLock === 'AUTO' ? effectiveGapWithHysteresis(b, previousPrimaryOrientation) : b.gapIso;
          const diff = effA - effB;
          if (Math.abs(diff) <= Math.min(effA, effB) * 0.005) {
            const aHv = a.orientation === 'H' || a.orientation === 'V' ? 0 : 1;
            const bHv = b.orientation === 'H' || b.orientation === 'V' ? 0 : 1;
            if (aHv !== bHv) return aHv - bHv;
          }
          return diff;
        });
        primarySpan = all[0];
      }
    }

    // If crossing a second duct in 2D and it has a 3D vertical clash or tighter vertical gap, surface Z data on primarySpan
    if (crossingCheck && (!primarySpan || crossingCheck.isVerticalClash)) {
      const vertCrossSpan = makeSpanCandidate({
        id: 'crossing-z-span',
        p1: crossingCheck.p1,
        p2: crossingCheck.p2,
        sourceKind: 'DUCT_OUTER',
        targetKind: 'DUCT_OUTER',
        sourceLabel: crossingCheck.fromLabel,
        targetLabel: crossingCheck.toLabel,
        fromDuctRunId: crossingCheck.fromDuctRunId,
        toDuctRunId: crossingCheck.toDuctRunId,
        orientation: 'PERP',
        directionTag: 'VERT',
        calibration,
        pageWidthPx: W,
        pageHeightPx: H,
        displayUnit,
        language,
        ductProfiles,
        slabElevationMm,
        activeRulePreset: 'VERTICAL_Z',
        explicitMinClearanceMm: DEFAULT_VERTICAL_CLEARANCE_MM,
      });
      vertCrossSpan.trueGapMm = 0;
      vertCrossSpan.verticalGapMm = crossingCheck.verticalGapMm;
      vertCrossSpan.isVerticalClash = crossingCheck.isVerticalClash;
      crossSpans.push(vertCrossSpan);
      if (!primarySpan) {
        primarySpan = vertCrossSpan;
      }
    }

    return {
      mode,
      probePoint: cursorNorm,
      insideDuctId: insideDuct.item.id,
      primarySpan,
      crossSpans,
      highlightedDuctOuterEdges: insideDuct.edges,
      crossingCheck,
    };
  }

  // Open space / corridor gap: cast 4 cardinal rays
  const hitN = castCombinedRay({
    origin: cursorNorm,
    dxIso: 0,
    dyIso: -1,
    edges: localEdges,
    aspect,
    maxRayIso,
    minTIso,
    sourceCanvas,
    useRasterFallback,
  });
  const hitS = castCombinedRay({
    origin: cursorNorm,
    dxIso: 0,
    dyIso: 1,
    edges: localEdges,
    aspect,
    maxRayIso,
    minTIso,
    sourceCanvas,
    useRasterFallback,
  });
  const hitE = castCombinedRay({
    origin: cursorNorm,
    dxIso: 1,
    dyIso: 0,
    edges: localEdges,
    aspect,
    maxRayIso,
    minTIso,
    sourceCanvas,
    useRasterFallback,
  });
  const hitW = castCombinedRay({
    origin: cursorNorm,
    dxIso: -1,
    dyIso: 0,
    edges: localEdges,
    aspect,
    maxRayIso,
    minTIso,
    sourceCanvas,
    useRasterFallback,
  });

  const crossSpans: ClearanceSpanCandidate[] = [];
  const cardinalRayList: Array<{
    tag: 'N' | 'S' | 'E' | 'W';
    hit: RayHit | null;
    orientation: ClearanceAxisOrientation;
  }> = [
    { tag: 'N', hit: hitN, orientation: 'V' },
    { tag: 'S', hit: hitS, orientation: 'V' },
    { tag: 'E', hit: hitE, orientation: 'H' },
    { tag: 'W', hit: hitW, orientation: 'H' },
  ];
  for (const item of cardinalRayList) {
    if (!item.hit) continue;
    crossSpans.push(
      makeSpanCandidate({
        id: `cross-${item.tag}`,
        p1: cursorNorm,
        p2: item.hit.point,
        sourceKind: 'MANUAL',
        targetKind: item.hit.edge.kind,
        targetLabel: item.hit.edge.label,
        toDuctRunId: item.hit.edge.ductItemId,
        orientation: item.orientation,
        directionTag: item.tag,
        calibration,
        pageWidthPx: W,
        pageHeightPx: H,
        displayUnit,
        language,
        ductProfiles,
        slabElevationMm,
        activeRulePreset,
        explicitMinClearanceMm: minClearanceMm,
        isCurveHit: Boolean(item.hit.edge.isCurveBoundary),
      })
    );
  }

  if (mode === 'FOUR_WAY_CROSS') {
    let primary: ClearanceSpanCandidate | null = null;
    if (crossSelectDirection !== 'AUTO_SHORTEST') {
      primary = crossSpans.find((s) => s.directionTag === crossSelectDirection) ?? null;
    }
    if (!primary && crossSpans.length > 0) {
      primary = [...crossSpans].sort((a, b) => a.gapIso - b.gapIso)[0];
    }
    return {
      mode,
      probePoint: cursorNorm,
      primarySpan: primary,
      crossSpans,
      crossingCheck,
    };
  }

  // AUTO_PAIR mode: build opposing cardinal pairs + (when axis=AUTO & snapToEdges) distinct true perpendicular pairs/single projections to angled walls & curves
  const pairCandidates: ClearanceSpanCandidate[] = [];
  const singlePerpFallbacks: ClearanceSpanCandidate[] = [];

  if (hitW && hitE && axisLock !== 'V') {
    const wIsDuct = hitW.edge.kind === 'DUCT_OUTER';
    const eIsDuct = hitE.edge.kind === 'DUCT_OUTER';
    const first = !wIsDuct && eIsDuct ? hitE : hitW;
    const second = !wIsDuct && eIsDuct ? hitW : hitE;
    pairCandidates.push(
      makeSpanCandidate({
        id: 'pair-h',
        p1: first.point,
        p2: second.point,
        sourceKind: first.edge.kind,
        targetKind: second.edge.kind,
        sourceLabel: first.edge.label,
        targetLabel: second.edge.label,
        fromDuctRunId: first.edge.ductItemId,
        toDuctRunId: second.edge.ductItemId,
        orientation: 'H',
        directionTag: 'E',
        calibration,
        pageWidthPx: W,
        pageHeightPx: H,
        displayUnit,
        language,
        ductProfiles,
        slabElevationMm,
        activeRulePreset,
        explicitMinClearanceMm: minClearanceMm,
        isCurveHit: Boolean(first.edge.isCurveBoundary || second.edge.isCurveBoundary),
      })
    );
  }

  if (hitN && hitS && axisLock !== 'H') {
    const nIsDuct = hitN.edge.kind === 'DUCT_OUTER';
    const sIsDuct = hitS.edge.kind === 'DUCT_OUTER';
    const first = !nIsDuct && sIsDuct ? hitS : hitN;
    const second = !nIsDuct && sIsDuct ? hitN : hitS;
    pairCandidates.push(
      makeSpanCandidate({
        id: 'pair-v',
        p1: first.point,
        p2: second.point,
        sourceKind: first.edge.kind,
        targetKind: second.edge.kind,
        sourceLabel: first.edge.label,
        targetLabel: second.edge.label,
        fromDuctRunId: first.edge.ductItemId,
        toDuctRunId: second.edge.ductItemId,
        orientation: 'V',
        directionTag: 'N',
        calibration,
        pageWidthPx: W,
        pageHeightPx: H,
        displayUnit,
        language,
        ductProfiles,
        slabElevationMm,
        activeRulePreset,
        explicitMinClearanceMm: minClearanceMm,
        isCurveHit: Boolean(first.edge.isCurveBoundary || second.edge.isCurveBoundary),
      })
    );
  }

  if (axisLock === 'AUTO' && snapToEdges) {
    const adaptiveRadiusIso = Math.min(maxRayIso * 0.55, 0.22);
    const minAngledLenIso = Math.min(0.012, 10 / H);

    // Analytical curve perpendicular targets (CIRCLE / ARC)
    const testedNormals: Array<{ nx: number; ny: number }> = [];
    for (const prim of nearbyCurves) {
      const cp = projectPointToCurvePrimitiveIso(cursorNorm, prim, aspect);
      if (!cp || cp.distIso <= minTIso || cp.distIso > adaptiveRadiusIso) continue;
      const dx = (cp.point.x - cursorNorm.x) * aspect;
      const dy = cp.point.y - cursorNorm.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      const ux = dx / len;
      const uy = dy / len;
      const layerName =
        prim.layerIndex !== undefined ? layersByIndex.get(prim.layerIndex)?.name : undefined;
      const curveKind = classifyCadLayerSurfaceKind(layerName);

      const oppHit = castCombinedRay({
        origin: cursorNorm,
        dxIso: -ux,
        dyIso: -uy,
        edges: localEdges,
        aspect,
        maxRayIso,
        minTIso,
        sourceCanvas,
        useRasterFallback,
      });
      if (oppHit) {
        const curveHitEdge: ClearanceObstacleEdge = {
          p1: cp.point,
          p2: cp.point,
          kind: curveKind,
          label: layerName,
          layerIndex: prim.layerIndex,
          isCurveBoundary: true,
        };
        const oppDuct = oppHit.edge.kind === 'DUCT_OUTER';
        const p1 = oppDuct ? oppHit.point : cp.point;
        const p2 = oppDuct ? cp.point : oppHit.point;
        const e1 = oppDuct ? oppHit.edge : curveHitEdge;
        const e2 = oppDuct ? curveHitEdge : oppHit.edge;
        pairCandidates.push(
          makeSpanCandidate({
            id: `pair-curve-${pairCandidates.length}`,
            p1,
            p2,
            sourceKind: e1.kind,
            targetKind: e2.kind,
            sourceLabel: e1.label,
            targetLabel: e2.label,
            fromDuctRunId: e1.ductItemId,
            toDuctRunId: e2.ductItemId,
            orientation: inferOrientationFromPoints(p1, p2, aspect),
            directionTag: 'PERP',
            calibration,
            pageWidthPx: W,
            pageHeightPx: H,
            displayUnit,
            language,
            ductProfiles,
            slabElevationMm,
            activeRulePreset,
            explicitMinClearanceMm: minClearanceMm,
            isCurveHit: true,
          })
        );
      } else {
        singlePerpFallbacks.push(
          makeSpanCandidate({
            id: `single-curve-${singlePerpFallbacks.length}`,
            p1: cursorNorm,
            p2: cp.point,
            sourceKind: 'MANUAL',
            targetKind: curveKind,
            targetLabel: layerName,
            orientation: inferOrientationFromPoints(cursorNorm, cp.point, aspect),
            directionTag: 'PERP',
            calibration,
            pageWidthPx: W,
            pageHeightPx: H,
            displayUnit,
            language,
            ductProfiles,
            slabElevationMm,
            activeRulePreset,
            explicitMinClearanceMm: minClearanceMm,
            isCurveHit: true,
          })
        );
      }
    }

    // True perpendicular projections ONLY onto genuinely diagonal structural segments (interior t in (0.01, 0.99))
    const angledTargets: Array<{
      edge: ClearanceObstacleEdge;
      point: NormalizedPoint;
      nx: number;
      ny: number;
      distIso: number;
    }> = [];
    for (const edge of localEdges) {
      if (!edge.ductItemId && !isGenuinelyDiagonalSegment(edge, aspect, minAngledLenIso)) {
        continue;
      }
      const p = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
      if (p.distIso <= adaptiveRadiusIso && p.distIso > minTIso && p.t > 0.01 && p.t < 0.99) {
        const dx = (p.point.x - cursorNorm.x) * aspect;
        const dy = p.point.y - cursorNorm.y;
        const dLen = Math.hypot(dx, dy);
        if (dLen < 1e-6) continue;
        const ux = dx / dLen;
        const uy = dy / dLen;
        const isNearHV = Math.abs(ux) < 0.035 || Math.abs(uy) < 0.035;
        if (isNearHV) continue;
        angledTargets.push({ edge, point: p.point, nx: ux, ny: uy, distIso: p.distIso });
      }
    }
    angledTargets.sort((a, b) => a.distIso - b.distIso);

    for (const tgt of angledTargets) {
      if (testedNormals.some((n) => Math.abs(n.nx * tgt.nx + n.ny * tgt.ny) > 0.965)) {
        continue;
      }
      testedNormals.push({ nx: tgt.nx, ny: tgt.ny });

      const hitPos = castCombinedRay({
        origin: cursorNorm,
        dxIso: tgt.nx,
        dyIso: tgt.ny,
        edges: localEdges,
        aspect,
        maxRayIso,
        minTIso,
        sourceCanvas,
        useRasterFallback,
      });
      const hitNeg = castCombinedRay({
        origin: cursorNorm,
        dxIso: -tgt.nx,
        dyIso: -tgt.ny,
        edges: localEdges,
        aspect,
        maxRayIso,
        minTIso,
        sourceCanvas,
        useRasterFallback,
      });

      if (hitPos && hitNeg) {
        const posDuct = hitPos.edge.kind === 'DUCT_OUTER';
        const negDuct = hitNeg.edge.kind === 'DUCT_OUTER';
        const first = !negDuct && posDuct ? hitPos : hitNeg;
        const second = !negDuct && posDuct ? hitNeg : hitPos;
        pairCandidates.push(
          makeSpanCandidate({
            id: `pair-perp-${testedNormals.length}`,
            p1: first.point,
            p2: second.point,
            sourceKind: first.edge.kind,
            targetKind: second.edge.kind,
            sourceLabel: first.edge.label,
            targetLabel: second.edge.label,
            fromDuctRunId: first.edge.ductItemId,
            toDuctRunId: second.edge.ductItemId,
            orientation: 'PERP',
            directionTag: 'PERP',
            calibration,
            pageWidthPx: W,
            pageHeightPx: H,
            displayUnit,
            language,
            ductProfiles,
            slabElevationMm,
            activeRulePreset,
            explicitMinClearanceMm: minClearanceMm,
            isCurveHit: Boolean(first.edge.isCurveBoundary || second.edge.isCurveBoundary),
          })
        );
      } else if (hitPos || tgt.distIso <= adaptiveRadiusIso) {
        const ptTarget = hitPos ? hitPos.point : tgt.point;
        const edgeTarget = hitPos ? hitPos.edge : tgt.edge;
        singlePerpFallbacks.push(
          makeSpanCandidate({
            id: `single-perp-${testedNormals.length}`,
            p1: cursorNorm,
            p2: ptTarget,
            sourceKind: 'MANUAL',
            targetKind: edgeTarget.kind,
            targetLabel: edgeTarget.label,
            toDuctRunId: edgeTarget.ductItemId,
            orientation: 'PERP',
            directionTag: 'PERP',
            calibration,
            pageWidthPx: W,
            pageHeightPx: H,
            displayUnit,
            language,
            ductProfiles,
            slabElevationMm,
            activeRulePreset,
            explicitMinClearanceMm: minClearanceMm,
            isCurveHit: Boolean(edgeTarget.isCurveBoundary),
          })
        );
      }
      if (testedNormals.length >= 6) break;
    }
  }

  let primarySpan: ClearanceSpanCandidate | null = null;
  if (snapToEdges && pairCandidates.length > 0) {
    pairCandidates.sort((a, b) => {
      const aHasDuct = a.sourceKind === 'DUCT_OUTER' || a.targetKind === 'DUCT_OUTER' ? 0 : 1;
      const bHasDuct = b.sourceKind === 'DUCT_OUTER' || b.targetKind === 'DUCT_OUTER' ? 0 : 1;
      const effA =
        axisLock === 'AUTO' ? effectiveGapWithHysteresis(a, previousPrimaryOrientation) : a.gapIso;
      const effB =
        axisLock === 'AUTO' ? effectiveGapWithHysteresis(b, previousPrimaryOrientation) : b.gapIso;
      const diff = effA - effB;
      if (Math.abs(diff) <= Math.min(effA, effB) * 0.005) {
        if (aHasDuct !== bHasDuct) return aHasDuct - bHasDuct;
        const aHv = a.orientation === 'H' || a.orientation === 'V' ? 0 : 1;
        const bHv = b.orientation === 'H' || b.orientation === 'V' ? 0 : 1;
        if (aHv !== bHv) return aHv - bHv;
      }
      return diff;
    });
    primarySpan = pairCandidates[0];
  } else {
    const axisFilteredCross =
      axisLock === 'H'
        ? crossSpans.filter((s) => s.orientation === 'H')
        : axisLock === 'V'
          ? crossSpans.filter((s) => s.orientation === 'V')
          : crossSpans;
    const allSingles =
      snapToEdges && axisLock === 'AUTO'
        ? [...singlePerpFallbacks, ...axisFilteredCross]
        : axisFilteredCross;
    if (allSingles.length > 0) {
      allSingles.sort((a, b) => {
        const aHasDuct = a.targetKind === 'DUCT_OUTER' ? 0 : 1;
        const bHasDuct = b.targetKind === 'DUCT_OUTER' ? 0 : 1;
        const effA =
          axisLock === 'AUTO' ? effectiveGapWithHysteresis(a, previousPrimaryOrientation) : a.gapIso;
        const effB =
          axisLock === 'AUTO' ? effectiveGapWithHysteresis(b, previousPrimaryOrientation) : b.gapIso;
        const diff = effA - effB;
        if (Math.abs(diff) <= Math.min(effA, effB) * 0.005 && aHasDuct !== bHasDuct) {
          return aHasDuct - bHasDuct;
        }
        return diff;
      });
      primarySpan = allSingles[0];
    }
  }

  const highlightedDuct = primarySpan?.fromDuctRunId
    ? ductProfiles.find((d) => d.item.id === primarySpan?.fromDuctRunId)?.edges
    : primarySpan?.toDuctRunId
      ? ductProfiles.find((d) => d.item.id === primarySpan?.toDuctRunId)?.edges
      : undefined;

  return {
    mode,
    probePoint: cursorNorm,
    primarySpan,
    crossSpans,
    highlightedDuctOuterEdges: highlightedDuct,
    crossingCheck,
  };
}

/**
 * Deduplicates near-identical spans (forward or reversed endpoints) so Save All Sides
 * and Auto-Audit avoid cluttering the floorplan with duplicate lines.
 */
export function deduplicateClearanceSpans(
  spans: ClearanceSpanCandidate[],
  aspect: number,
  endpointTolIso = 0.014
): ClearanceSpanCandidate[] {
  const unique: ClearanceSpanCandidate[] = [];
  for (const sp of spans) {
    const dup = unique.some((existing) => {
      const sameFwd =
        isotropicDistance(existing.p1, sp.p1, aspect) <= endpointTolIso &&
        isotropicDistance(existing.p2, sp.p2, aspect) <= endpointTolIso;
      const sameRev =
        isotropicDistance(existing.p1, sp.p2, aspect) <= endpointTolIso &&
        isotropicDistance(existing.p2, sp.p1, aspect) <= endpointTolIso;
      return sameFwd || sameRev;
    });
    if (!dup) unique.push(sp);
  }
  return unique;
}

export interface RunClearanceAutoAuditParams {
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  cadTextAnnotations?: CadTextAnnotation[];
  spatialIndex?: SpatialIndexLike;
  hiddenLayerIndices?: ReadonlySet<number>;
  layers?: CadLayerInfo[];
  savedMeasurements: MeasurementItem[];
  calibration?: PageCalibration;
  pageWidthPx: number;
  pageHeightPx: number;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  slabElevationMm?: number;
  activeRulePreset?: ClearanceRulePreset;
  minClearanceMm?: number;
  maxRayIso?: number;
}

export interface RunClearanceAutoAuditResult {
  spans: ClearanceSpanCandidate[];
  clashCount: number;
  verticalClashCount: number;
}

/**
 * One-click page audit across all Smart Ducts & sized General HVAC runs:
 * - Sweeps both true perpendicular outer-wall sides along each run segment
 * - Detects 2D crossing ducts and evaluates 3D Z-elevation separation / overlaps
 * - Evaluates ceiling Slab/Soffit elevation clearance when slabElevationMm is set
 * - Deduplicates against already-saved clearance lines on the page
 */
export function runClearanceAutoAudit(
  params: RunClearanceAutoAuditParams
): RunClearanceAutoAuditResult {
  const {
    vectorSegments,
    curvePrimitives,
    cadTextAnnotations,
    spatialIndex,
    hiddenLayerIndices,
    layers,
    savedMeasurements,
    calibration,
    pageWidthPx,
    pageHeightPx,
    displayUnit,
    language,
    slabElevationMm,
    activeRulePreset,
    minClearanceMm,
    maxRayIso = 0.25,
  } = params;

  const W = Math.max(1, pageWidthPx || 1000);
  const H = Math.max(1, pageHeightPx || 1000);
  const aspect = Math.max(0.05, W / H);
  const minTIso = Math.max(0.0005, 1.5 / H);

  const layersByIndex = new Map<number, CadLayerInfo>();
  if (layers) {
    for (const l of layers) layersByIndex.set(l.index, l);
  }

  const allProfiles = buildDuctOuterCasingProfiles(savedMeasurements, calibration, W, H);
  const ductCasings = allProfiles.filter((p) => p.isDuctCasing);
  if (ductCasings.length === 0) {
    return { spans: [], clashCount: 0, verticalClashCount: 0 };
  }

  const textBoxes = buildTextExclusionBoxes(cadTextAnnotations);
  const candidates: ClearanceSpanCandidate[] = [];

  for (const dp of ductCasings) {
    const pts = dp.item.points;
    const segCurves = dp.item.ductMeta?.segmentCurves ?? dp.item.segmentCurves;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const segDx = (b.x - a.x) * aspect;
      const segDy = b.y - a.y;
      const segLenIso = Math.hypot(segDx, segDy);
      if (segLenIso < 0.012) continue;

      const curve = segCurves?.find((sc) => sc.segmentIndex === i && sc.kind === 'ELBOW_ARC' && sc.apex);
      const sampleStations: Array<{ pt: NormalizedPoint; nx: number; ny: number; tag: string }> = [];

      if (curve?.apex) {
        const sol = solveCircularArcFromThreePoints(a, curve.apex, b, aspect);
        if (sol && !sol.isCollinear && sol.radiusIso > 1e-6) {
          const sampled = sol.samplePoints(4);
          const arcMid = sampled[Math.floor(sampled.length / 2)] ?? curve.apex;
          const rdx = (arcMid.x - sol.centerNorm.x) * aspect;
          const rdy = arcMid.y - sol.centerNorm.y;
          const rLen = Math.hypot(rdx, rdy);
          if (rLen > 1e-6) {
            sampleStations.push({ pt: arcMid, nx: rdx / rLen, ny: rdy / rLen, tag: 'arc' });
          }
        }
      }

      if (sampleStations.length === 0) {
        const nx = -segDy / segLenIso;
        const ny = segDx / segLenIso;
        const tStations = segLenIso > 0.14 ? [0.25, 0.5, 0.75] : [0.5];
        for (const tFrac of tStations) {
          sampleStations.push({
            pt: { x: a.x + (b.x - a.x) * tFrac, y: a.y + (b.y - a.y) * tFrac },
            nx,
            ny,
            tag: String(Math.round(tFrac * 100)),
          });
        }
      }

      const sideBest = new Map<string, ClearanceSpanCandidate>();

      for (const st of sampleStations) {
        const { edges: localEdges } = queryLocalObstacleEdges({
          origin: st.pt,
          maxRayIso,
          aspect,
          vectorSegments,
          curvePrimitives,
          textExclusionBoxes: textBoxes,
          spatialIndex,
          hiddenLayerIndices,
          layersByIndex,
          ductProfiles: allProfiles,
        });
        const extEdges = localEdges.filter((ed) => !isEdgeOwnedByDuctCasing(ed, dp, aspect));

        for (const sign of [1, -1] as const) {
          const dx = st.nx * sign;
          const dy = st.ny * sign;
          const selfExit = castVectorRay(st.pt, dx, dy, dp.edges, aspect, 0.14, 1e-5);
          if (!selfExit) continue;
          const extOrigin: NormalizedPoint = {
            x: clamp01(selfExit.point.x + (dx * 0.0002) / aspect),
            y: clamp01(selfExit.point.y + dy * 0.0002),
          };
          const extHit = castVectorRay(
            extOrigin,
            dx,
            dy,
            extEdges,
            aspect,
            maxRayIso,
            minTIso,
            dp.item.id
          );
          if (!extHit) continue;
          const effRule: ClearanceRulePreset =
            activeRulePreset === 'ACCESS_SIDE' || activeRulePreset === 'CUSTOM'
              ? activeRulePreset
              : extHit.edge.kind === 'DUCT_OUTER'
                ? 'DUCT_DUCT'
                : 'WALL_DUCT';
          const effMin =
            effRule === 'CUSTOM' && minClearanceMm
              ? minClearanceMm
              : getPresetMinClearanceMm(effRule, minClearanceMm ?? DEFAULT_MIN_CLEARANCE_MM);

          const cand = makeSpanCandidate({
            id: `audit-${dp.item.id}-${i}-${st.tag}-${sign > 0 ? 'L' : 'R'}`,
            p1: selfExit.point,
            p2: extHit.point,
            sourceKind: 'DUCT_OUTER',
            targetKind: extHit.edge.kind,
            sourceLabel: dp.label,
            targetLabel: extHit.edge.label,
            fromDuctRunId: dp.item.id,
            toDuctRunId: extHit.edge.ductItemId,
            orientation: inferOrientationFromPoints(selfExit.point, extHit.point, aspect),
            directionTag: 'PERP',
            calibration,
            pageWidthPx: W,
            pageHeightPx: H,
            displayUnit,
            language,
            ductProfiles: allProfiles,
            slabElevationMm,
            activeRulePreset: effRule,
            explicitMinClearanceMm: effMin,
            isCurveHit: Boolean(extHit.edge.isCurveBoundary),
          });
          // Keep tightest gap per (side + target identity) along multi-station long segments
          const sideKey = `${sign > 0 ? 'L' : 'R'}::${cand.toDuctRunId ?? cand.targetLabel ?? cand.targetKind}`;
          const prev = sideBest.get(sideKey);
          if (!prev || cand.gapIso < prev.gapIso) {
            sideBest.set(sideKey, cand);
          }
        }
      }

      for (const sp of sideBest.values()) {
        candidates.push(sp);
      }
    }
  }

  // Pairwise 2D crossing + 3D vertical Z elevation checks
  for (let i = 0; i < ductCasings.length; i++) {
    for (let j = i + 1; j < ductCasings.length; j++) {
      const dA = ductCasings[i];
      const dB = ductCasings[j];
      if (!doesProfileIntersectBounds(dA, dB.bounds.minX, dB.bounds.minY, dB.bounds.maxX, dB.bounds.maxY)) {
        continue;
      }
      let crossPt: NormalizedPoint | null = null;
      for (let sa = 0; sa < dA.item.points.length - 1 && !crossPt; sa++) {
        for (let sb = 0; sb < dB.item.points.length - 1 && !crossPt; sb++) {
          crossPt = segmentsIntersect2D(
            dA.item.points[sa],
            dA.item.points[sa + 1],
            dB.item.points[sb],
            dB.item.points[sb + 1]
          );
        }
      }
      if (!crossPt) continue;

      const zA = lookupProfileZAtPoint(dA, crossPt, aspect);
      const zB = lookupProfileZAtPoint(dB, crossPt, aspect);
      const vc = evaluateVerticalClearance({
        sourceZ: zA,
        targetZ: zB,
        verticalMinMm: DEFAULT_VERTICAL_CLEARANCE_MM,
      });

      const isVertClash = zA && zB ? vc.isVerticalClash : true;
      if (isVertClash || vc.verticalGapMm !== undefined) {
        const span = makeSpanCandidate({
          id: `audit-cross-${dA.item.id}-${dB.item.id}`,
          p1: crossPt,
          p2: { x: clamp01(crossPt.x + 0.002 / aspect), y: clamp01(crossPt.y + 0.002) },
          sourceKind: 'DUCT_OUTER',
          targetKind: 'DUCT_OUTER',
          sourceLabel: dA.label,
          targetLabel: dB.label,
          fromDuctRunId: dA.item.id,
          toDuctRunId: dB.item.id,
          orientation: 'PERP',
          directionTag: 'VERT',
          calibration,
          pageWidthPx: W,
          pageHeightPx: H,
          displayUnit,
          language,
          ductProfiles: allProfiles,
          activeRulePreset: 'VERTICAL_Z',
          explicitMinClearanceMm: DEFAULT_VERTICAL_CLEARANCE_MM,
        });
        span.trueGapMm = 0;
        span.verticalGapMm = vc.verticalGapMm;
        span.isVerticalClash = isVertClash;
        candidates.push(span);
      }
    }
  }

  // Deduplicate among new candidates and against existing saved clearances on the page
  const dedupedNew = deduplicateClearanceSpans(candidates, aspect, 0.015);
  const existingClearances = savedMeasurements.filter(
    (m) => Boolean(m.clearanceMeta) && m.points.length >= 2
  );
  const filtered = dedupedNew.filter((sp) => {
    const alreadyExists = existingClearances.some((ex) => {
      const a = ex.points[0];
      const b = ex.points[1];
      const sameFwd =
        isotropicDistance(a, sp.p1, aspect) <= 0.015 &&
        isotropicDistance(b, sp.p2, aspect) <= 0.015;
      const sameRev =
        isotropicDistance(a, sp.p2, aspect) <= 0.015 &&
        isotropicDistance(b, sp.p1, aspect) <= 0.015;
      return sameFwd || sameRev;
    });
    return !alreadyExists;
  });

  let clashCount = 0;
  let verticalClashCount = 0;
  for (const sp of filtered) {
    const ev = evaluateClearanceStatus(
      sp.trueGapMm,
      sp.minClearanceMm ?? minClearanceMm ?? DEFAULT_MIN_CLEARANCE_MM,
      DEFAULT_CLEARANCE_WARN_BUFFER_PCT,
      sp.isVerticalClash
    );
    if (ev.status === 'CLASH') clashCount++;
    if (sp.isVerticalClash) verticalClashCount++;
  }

  return { spans: filtered, clashCount, verticalClashCount };
}

export function formatClearanceSurfaceTag(
  kind: ClearanceSurfaceKind,
  language: AppLanguage,
  customLabel?: string
): string {
  const ar = language === 'ar';
  if (kind === 'DUCT_OUTER') {
    const base = ar ? 'وجه الدكت الخارجي' : 'Duct Outer';
    return customLabel ? `${base} (${customLabel})` : base;
  }
  if (kind === 'CAD_WALL') {
    const base = ar ? 'جدار CAD' : 'Wall';
    return customLabel ? `${base} (${customLabel})` : base;
  }
  if (kind === 'CAD_OBJECT') {
    const base = ar ? 'عنصر CAD' : 'Object';
    return customLabel ? `${base} (${customLabel})` : base;
  }
  if (kind === 'RASTER_EDGE') {
    return ar ? 'حافة المخطط' : 'Plan Edge';
  }
  return ar ? 'نقطة' : 'Cursor';
}

export interface ClearanceEvaluation {
  status: ClearanceStatus;
  minClearanceMm: number;
  warnLimitMm: number;
  trueGapMm?: number;
  deficitMm?: number;
  marginMm?: number;
  isVerticalClash?: boolean;
}

export function normalizeMinClearanceMm(val: number | undefined): number {
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) {
    return DEFAULT_MIN_CLEARANCE_MM;
  }
  return Math.max(5, Math.min(5000, Math.round(val)));
}

export function evaluateClearanceStatus(
  trueGapMm: number | undefined,
  minClearanceMm = DEFAULT_MIN_CLEARANCE_MM,
  warnBufferPct = DEFAULT_CLEARANCE_WARN_BUFFER_PCT,
  isVerticalClash = false
): ClearanceEvaluation {
  const safeMin = normalizeMinClearanceMm(minClearanceMm);
  const safeBufPct =
    typeof warnBufferPct === 'number' && Number.isFinite(warnBufferPct) && warnBufferPct >= 0
      ? Math.min(100, warnBufferPct)
      : DEFAULT_CLEARANCE_WARN_BUFFER_PCT;
  const warnLimitMm = Math.round(safeMin * (1 + safeBufPct / 100));

  if (typeof trueGapMm !== 'number' || !Number.isFinite(trueGapMm) || trueGapMm < 0) {
    if (isVerticalClash) {
      return {
        status: 'CLASH',
        minClearanceMm: safeMin,
        warnLimitMm,
        isVerticalClash: true,
      };
    }
    return {
      status: 'UNRATED',
      minClearanceMm: safeMin,
      warnLimitMm,
    };
  }

  const roundedGap = Math.round(trueGapMm);
  if (roundedGap < safeMin || isVerticalClash) {
    return {
      status: 'CLASH',
      minClearanceMm: safeMin,
      warnLimitMm,
      trueGapMm: roundedGap,
      ...(roundedGap < safeMin ? { deficitMm: safeMin - roundedGap } : {}),
      ...(isVerticalClash ? { isVerticalClash: true } : {}),
    };
  }
  if (roundedGap < warnLimitMm) {
    return {
      status: 'WARN',
      minClearanceMm: safeMin,
      warnLimitMm,
      trueGapMm: roundedGap,
      marginMm: roundedGap - safeMin,
    };
  }
  return {
    status: 'PASS',
    minClearanceMm: safeMin,
    warnLimitMm,
    trueGapMm: roundedGap,
    marginMm: roundedGap - safeMin,
  };
}

export function getClearanceStatusStyle(status: ClearanceStatus): {
  stroke: string;
  text: string;
  bg: string;
  border: string;
} {
  switch (status) {
    case 'PASS':
      return {
        stroke: '#34D399',
        text: 'text-[#34D399]',
        bg: 'bg-[#16A34A]/18',
        border: 'border-[#34D399]/55',
      };
    case 'WARN':
      return {
        stroke: '#F59E0B',
        text: 'text-[#F59E0B]',
        bg: 'bg-[#D97706]/18',
        border: 'border-[#F59E0B]/55',
      };
    case 'CLASH':
      return {
        stroke: '#FB7185',
        text: 'text-[#FB7185]',
        bg: 'bg-[#DC2626]/22',
        border: 'border-[#FB7185]/65',
      };
    default:
      return {
        stroke: '#00E5FF',
        text: 'text-[#00E5FF]',
        bg: 'bg-[#00E5FF]/14',
        border: 'border-[#00E5FF]/45',
      };
  }
}
