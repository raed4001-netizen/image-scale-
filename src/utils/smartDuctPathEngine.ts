import {
  AppLanguage,
  CadCurvePrimitive,
  CadDetectedShape,
  CadLayerInfo,
  CadTextAnnotation,
  DuctElbowRadiusRef,
  DuctRunMetadata,
  DuctSectionSizingSegment,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctVertexFittingType,
  HvacSystemCategory,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  SpatialIndexLike,
} from '../types/scalemeter';
import {
  getScaleFactorPerHeight,
  isPointInPolygonNorm,
  isotropicDistance,
  resolveMinorCadArcAngles,
  solveCircularArcFromThreePoints,
} from './geometry';
export { resolveMinorCadArcAngles };
import {
  autoClassifyProjectLayerRole,
  classifyHvacLayerSystem,
  getActiveDuctLayersContext,
  getActiveProjectLayerRolesContext,
  hasConfiguredDuctLayers,
  isDiffuserGrilleLayer,
  isDuctLayer,
} from './hvacDuctTakeoff';
import { detectVectorDuctCenterline } from './ductCenterlineEngine';
import { getSmacnaGaugeLabel, parseDuctSizeTag } from './hvacFittingsAndSizesEngine';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import {
  remapDuctSegmentsOnDelete,
  remapDuctSegmentsOnInsert,
  summarizeMixedDuctGaugeLabel,
  summarizeMixedDuctSizeLabel,
} from './ductMainLineSegments';
import { formatMmForUnit } from './ductSnapAndReducer';
import {
  DuctDimUnit,
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from './hvacFittingAutoNameInfo';

export interface CadArcElbowHit {
  curve: CadCurvePrimitive;
  sweepDeg: number;
  radiusIso: number;
  radiusMm?: number;
  heelRadiusMm?: number;
  throatRadiusMm?: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
  inferredWidthIso?: number;
  inferredWidthMm?: number;
  centerPoint?: NormalizedPoint;
  heelRole?: 'CONCENTRIC_PAIR' | 'OUTER_HEEL_ARC' | 'INNER_THROAT_ARC' | 'SINGLE_ARC';
  concentricMate?: CadCurvePrimitive;
  centerlineSamples?: NormalizedPoint[];
  heelSamples?: NormalizedPoint[];
  throatSamples?: NormalizedPoint[];
  midPoint: NormalizedPoint;
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  arcSamples: NormalizedPoint[];
  snapPoint: NormalizedPoint;
  distIso: number;
}

export interface CadViewportElbowHighlight {
  id: string;
  kind: 'ARC' | 'MITER';
  sweepDeg: number;
  snapPoint: NormalizedPoint;
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  arcSamples: NormalizedPoint[];
  heelSamples?: NormalizedPoint[];
  throatSamples?: NormalizedPoint[];
  heelCorner?: NormalizedPoint;
  throatCorner?: NormalizedPoint;
  centerPoint?: NormalizedPoint;
  radiusIso?: number;
  radiusMm?: number;
  heelRadiusMm?: number;
  throatRadiusMm?: number;
  inferredWidthIso?: number;
  inferredWidthMm?: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
  layerIndex?: number;
  arcHit?: CadArcElbowHit;
}

export function computeElbowArcLengthMm(
  radiusMm: number | undefined,
  angleDeg: number | undefined
): number | undefined {
  if (!radiusMm || !Number.isFinite(radiusMm) || radiusMm <= 0) return undefined;
  const deg = angleDeg && Number.isFinite(angleDeg) && angleDeg > 0 ? angleDeg : 90;
  return Math.max(1, Math.round(radiusMm * ((deg * Math.PI) / 180)));
}

export interface SmartDuctDraftAnalysis {
  autoEvents: DuctVertexEvent[];
  branchHintVertices: number[];
  arcHitsByVertex: Map<number, CadArcElbowHit>;
  suggestedSize: {
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    system: HvacSystemCategory;
    sourceTag?: string;
  };
  netLengthMeters: number;
  netLengthDisplay: number;
  surfaceAreaSqM: number;
  gaugeLabel: string;
  sections?: DuctSectionSizingSegment[];
}

export function getEffectiveElbowWidthMm(meta: {
  shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  diameterMm?: number;
}): number | undefined {
  const isRound = meta.shape === 'ROUND' || meta.shape === 'FLEX';
  const w = isRound
    ? meta.diameterMm && meta.diameterMm > 0
      ? meta.diameterMm
      : meta.widthMm
    : meta.widthMm && meta.widthMm > 0
      ? meta.widthMm
      : meta.diameterMm;
  return w && w > 0 ? w : undefined;
}

export function centerlineToHeelRadiusMm(
  arcRadiusMm: number,
  ductWidthMm?: number
): number {
  if (ductWidthMm && ductWidthMm > 0) {
    return Math.round(arcRadiusMm + ductWidthMm * 0.5);
  }
  return Math.round(arcRadiusMm);
}

export function heelToCenterlineRadiusMm(
  heelRadiusMm: number,
  ductWidthMm?: number
): number {
  if (ductWidthMm && ductWidthMm > 0) {
    return Math.max(10, Math.round(heelRadiusMm - ductWidthMm * 0.5));
  }
  return Math.round(heelRadiusMm);
}

/**
 * Given chord endpoints `p1 -> p2` and a desired centerline arc radius in isotropic space (`targetRadiusIso`),
 * computes the unique minor-arc midpoint (`apex`) on the same bulge side as `hintApex` (or `turnSignFallback`).
 */
export function solveArcApexFromRadius(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  targetRadiusIso: number,
  aspectRatio: number,
  hintApex?: NormalizedPoint | null,
  turnSignFallback: 1 | -1 = 1
): NormalizedPoint {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const x1 = p1.x * aspect;
  const y1 = p1.y;
  const x2 = p2.x * aspect;
  const y2 = p2.y;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const chord = Math.hypot(dx, dy);
  const mx = (x1 + x2) * 0.5;
  const my = (y1 + y2) * 0.5;
  if (chord < 1e-6 || !Number.isFinite(targetRadiusIso) || targetRadiusIso <= 0) {
    return hintApex ? { ...hintApex } : { x: mx / aspect, y: my };
  }

  const ux = dx / chord;
  const uy = dy / chord;
  const nx = -uy;
  const ny = ux;

  let side: 1 | -1 = turnSignFallback;
  if (hintApex) {
    const hx = hintApex.x * aspect - mx;
    const hy = hintApex.y - my;
    const dot = hx * nx + hy * ny;
    if (Math.abs(dot) > 1e-7) {
      side = dot >= 0 ? 1 : -1;
    }
  }

  const halfChord = chord * 0.5;
  const rClamped = Math.max(halfChord + 1e-6, targetRadiusIso);
  const centerDist = Math.sqrt(Math.max(0, rClamped * rClamped - halfChord * halfChord));
  const sagitta = Math.max(1e-5, rClamped - centerDist);
  const axIso = mx + nx * side * sagitta;
  const ayIso = my + ny * side * sagitta;

  return {
    x: Math.max(0, Math.min(1, axIso / aspect)),
    y: Math.max(0, Math.min(1, ayIso)),
  };
}

const TWO_PI = Math.PI * 2;

export function getCadArcSweepCCW(startAngle: number, endAngle: number): number {
  let sweep = ((endAngle - startAngle) % TWO_PI + TWO_PI) % TWO_PI;
  if (sweep < 1e-4) sweep = TWO_PI;
  return sweep;
}

/**
 * Samples points along a `CadCurvePrimitive` `'ARC'` using DWG world Y-up CCW angle convention:
 * `x = cx + cos(a) * rx`, `y = cy - sin(a) * ry`.
 */
export function sampleCadArcPoints(
  curve: CadCurvePrimitive,
  steps = 7
): {
  midPoint: NormalizedPoint;
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  startWorldAngle: number;
  endWorldAngle: number;
  midWorldAngle: number;
  samples: NormalizedPoint[];
  sweepRad: number;
} {
  const resolved = resolveMinorCadArcAngles(curve.startAngle, curve.endAngle);
  const sweep = resolved.sweepRad;
  const samples: NormalizedPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = resolved.startAngle + (sweep * i) / steps;
    samples.push({
      x: Math.max(0, Math.min(1, curve.cx + Math.cos(a) * curve.rx)),
      y: Math.max(0, Math.min(1, curve.cy - Math.sin(a) * curve.ry)),
    });
  }
  const midWorldAngle = resolved.startAngle + sweep * 0.5;
  return {
    startPoint: samples[0],
    endPoint: samples[samples.length - 1],
    midPoint: samples[Math.floor(samples.length / 2)],
    startWorldAngle: resolved.startAngle,
    endWorldAngle: resolved.endAngle,
    midWorldAngle,
    samples,
    sweepRad: sweep,
  };
}

const NON_DUCT_ARC_LAYER_RE =
  /(DOOR|WALL|WIND|GLAZ|ARCH|FURN|EQUIP|EQPT|DIFF|GRILL|CDFF|GRID|AXIS|DIM|ANNO|TEXT|TXT|NOTE|BORDER|TITLE|FRAME|DEFPOINTS|VIEWPORT|GRID|PLUMB|SAN|STORM|DRAIN|PIPE|ELEC|LIGHT|FIRE|SPRINK|CHILLER|PUMP|VALVE|STAT|THERM|VAV|FCU|AHU|STAIR|COL|STRUCT|SLAB|HATCH)/;

export function isExplicitNonDuctArcLayer(layerName: string): boolean {
  const upper = (layerName || '').trim().toUpperCase();
  if (!upper) return false;
  if (autoClassifyProjectLayerRole(upper) === 'DUCT') return false;
  return NON_DUCT_ARC_LAYER_RE.test(upper);
}

export interface ArcVectorSpatialIndex {
  cellSize: number;
  cells: Map<string, number[]>;
}

export function buildArcVectorSpatialIndex(
  vectorSegments: PdfVectorSegment[] | undefined,
  aspect: number,
  hiddenLayerIndices?: ReadonlySet<number>,
  cellSize = 0.032
): ArcVectorSpatialIndex | null {
  if (!vectorSegments || vectorSegments.length === 0) return null;
  const cells = new Map<string, number[]>();
  const addPoint = (nx: number, ny: number, idx: number) => {
    const gx = Math.floor((nx * aspect) / cellSize);
    const gy = Math.floor(ny / cellSize);
    const key = `${gx},${gy}`;
    let list = cells.get(key);
    if (!list) {
      list = [];
      cells.set(key, list);
    }
    if (list[list.length - 1] !== idx) {
      list.push(idx);
    }
  };
  for (let i = 0; i < vectorSegments.length; i++) {
    const s = vectorSegments[i];
    if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
      continue;
    }
    const dx = (s.p2.x - s.p1.x) * aspect;
    const dy = s.p2.y - s.p1.y;
    if (Math.hypot(dx, dy) < 0.0008) continue;
    addPoint(s.p1.x, s.p1.y, i);
    addPoint(s.p2.x, s.p2.y, i);
    addPoint((s.p1.x + s.p2.x) * 0.5, (s.p1.y + s.p2.y) * 0.5, i);
  }
  return { cellSize, cells };
}

const arcVectorIndexCache = new WeakMap<
  PdfVectorSegment[],
  Map<string, ArcVectorSpatialIndex | null>
>();

/**
 * Cached wrapper around `buildArcVectorSpatialIndex` keyed by segment list identity,
 * aspect, cell size, and hidden layer set.
 */
export function getCachedArcVectorSpatialIndex(
  vectorSegments: PdfVectorSegment[] | undefined,
  aspect: number,
  hiddenLayerIndices?: ReadonlySet<number>,
  cellSize = 0.032
): ArcVectorSpatialIndex | null {
  if (!vectorSegments || vectorSegments.length === 0) return null;
  const hiddenKey =
    hiddenLayerIndices && hiddenLayerIndices.size > 0
      ? Array.from(hiddenLayerIndices)
          .sort((a, b) => a - b)
          .join(',')
      : '';
  const key = `${aspect}|${cellSize}|${hiddenKey}`;
  let perList = arcVectorIndexCache.get(vectorSegments);
  if (!perList) {
    perList = new Map();
    arcVectorIndexCache.set(vectorSegments, perList);
  }
  if (perList.has(key)) return perList.get(key) ?? null;
  const built = buildArcVectorSpatialIndex(vectorSegments, aspect, hiddenLayerIndices, cellSize);
  if (perList.size >= 4) perList.clear();
  perList.set(key, built);
  return built;
}

const ENDPOINT_GRID_CELL = 0.02;
const ENDPOINT_GRID_CLAMP = 4096;
const ENDPOINT_GRID_STRIDE = 16384;
const endpointGridCache = new WeakMap<PdfVectorSegment[], Map<number, number[]>>();

function clampEndpointGridCoord(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const cell = Math.floor(v / ENDPOINT_GRID_CELL);
  if (cell < -ENDPOINT_GRID_CLAMP) return -ENDPOINT_GRID_CLAMP;
  if (cell > ENDPOINT_GRID_CLAMP) return ENDPOINT_GRID_CLAMP;
  return cell;
}

/** Normalized-coordinate grid of segment endpoints, built once per segment list. */
function getCachedEndpointGrid(vectorSegments: PdfVectorSegment[]): Map<number, number[]> {
  const hit = endpointGridCache.get(vectorSegments);
  if (hit) return hit;
  const grid = new Map<number, number[]>();
  const add = (x: number, y: number, idx: number) => {
    const gx = clampEndpointGridCoord(x) + ENDPOINT_GRID_CLAMP;
    const gy = clampEndpointGridCoord(y) + ENDPOINT_GRID_CLAMP;
    const key = gx * ENDPOINT_GRID_STRIDE + gy;
    let list = grid.get(key);
    if (!list) {
      list = [];
      grid.set(key, list);
    }
    if (list[list.length - 1] !== idx) list.push(idx);
  };
  for (let i = 0; i < vectorSegments.length; i++) {
    const s = vectorSegments[i];
    add(s.p1.x, s.p1.y, i);
    add(s.p2.x, s.p2.y, i);
  }
  endpointGridCache.set(vectorSegments, grid);
  return grid;
}

/**
 * Ascending indices of segments where p1 or p2 falls inside the padded box
 * (matches `inBounds(p1) || inBounds(p2)` filtering in viewport elbow scanning).
 */
function querySegmentIndicesWithEndpointsInBox(
  vectorSegments: PdfVectorSegment[],
  minX: number,
  maxX: number,
  minY: number,
  maxY: number
): number[] {
  const grid = getCachedEndpointGrid(vectorSegments);
  const gx0 = clampEndpointGridCoord(minX) + ENDPOINT_GRID_CLAMP;
  const gx1 = clampEndpointGridCoord(maxX) + ENDPOINT_GRID_CLAMP;
  const gy0 = clampEndpointGridCoord(minY) + ENDPOINT_GRID_CLAMP;
  const gy1 = clampEndpointGridCoord(maxY) + ENDPOINT_GRID_CLAMP;
  const seen = new Set<number>();
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gy = gy0; gy <= gy1; gy++) {
      const list = grid.get(gx * ENDPOINT_GRID_STRIDE + gy);
      if (!list) continue;
      for (let k = 0; k < list.length; k++) seen.add(list[k]);
    }
  }
  return Array.from(seen).sort((a, b) => a - b);
}

export function queryArcVectorSpatialIndex(
  index: ArcVectorSpatialIndex,
  ptIsoX: number,
  ptIsoY: number,
  radiusIso: number
): number[] {
  const span = Math.max(1, Math.ceil(radiusIso / index.cellSize));
  const cgx = Math.floor(ptIsoX / index.cellSize);
  const cgy = Math.floor(ptIsoY / index.cellSize);
  const out: number[] = [];
  const seen = new Set<number>();
  for (let gx = cgx - span; gx <= cgx + span; gx++) {
    for (let gy = cgy - span; gy <= cgy + span; gy++) {
      const list = index.cells.get(`${gx},${gy}`);
      if (!list) continue;
      for (let k = 0; k < list.length; k++) {
        const idx = list[k];
        if (!seen.has(idx)) {
          seen.add(idx);
          out.push(idx);
        }
      }
    }
  }
  return out;
}

/**
 * Rejects architectural door swings and radial symbols where a straight leaf/radius line
 * connects the arc center `(cx, cy)` directly to an arc endpoint.
 */
export function hasRadialDoorLeafSegment(
  c: CadCurvePrimitive,
  startAngle: number,
  endAngle: number,
  rIso: number,
  vectorSegments: PdfVectorSegment[] | undefined,
  vecSpatial: ArcVectorSpatialIndex | null,
  aspect: number,
  hiddenLayerIndices?: ReadonlySet<number>
): boolean {
  if (!vectorSegments || vectorSegments.length === 0) return false;
  const cxIso = c.cx * aspect;
  const cyIso = c.cy;
  const sxIso = cxIso + Math.cos(startAngle) * rIso;
  const syIso = cyIso - Math.sin(startAngle) * rIso;
  const exIso = cxIso + Math.cos(endAngle) * rIso;
  const eyIso = cyIso - Math.sin(endAngle) * rIso;

  const centerTol = Math.max(0.0025, rIso * 0.18);
  const endTol = Math.max(0.003, rIso * 0.22);

  const candidateIndices = vecSpatial
    ? queryArcVectorSpatialIndex(vecSpatial, cxIso, cyIso, Math.max(centerTol, vecSpatial.cellSize))
    : null;
  const count = candidateIndices ? candidateIndices.length : vectorSegments.length;

  for (let k = 0; k < count; k++) {
    const idx = candidateIndices ? candidateIndices[k] : k;
    const s = vectorSegments[idx];
    if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
      continue;
    }
    if (c.layerIndex !== undefined && s.layerIndex !== undefined && c.layerIndex !== s.layerIndex) {
      continue;
    }
    const p1x = s.p1.x * aspect;
    const p1y = s.p1.y;
    const p2x = s.p2.x * aspect;
    const p2y = s.p2.y;
    const segLen = Math.hypot(p2x - p1x, p2y - p1y);
    if (segLen < rIso * 0.65 || segLen > rIso * 1.45) continue;

    const p1AtC = Math.hypot(p1x - cxIso, p1y - cyIso) <= centerTol;
    const p2AtC = Math.hypot(p2x - cxIso, p2y - cyIso) <= centerTol;
    if (!p1AtC && !p2AtC) continue;

    const farX = p1AtC ? p2x : p1x;
    const farY = p1AtC ? p2y : p1y;
    if (
      Math.hypot(farX - sxIso, farY - syIso) <= endTol ||
      Math.hypot(farX - exIso, farY - eyIso) <= endTol
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Verifies whether an arc endpoint meets a straight tangent duct wall segment cleanly.
 */
export function hasTangentDuctWallNearArc(
  c: CadCurvePrimitive,
  startAngle: number,
  endAngle: number,
  rIso: number,
  vectorSegments: PdfVectorSegment[] | undefined,
  vecSpatial: ArcVectorSpatialIndex | null,
  aspect: number,
  hiddenLayerIndices?: ReadonlySet<number>
): boolean {
  if (!vectorSegments || vectorSegments.length === 0) return false;
  const cxIso = c.cx * aspect;
  const cyIso = c.cy;
  const endTol = Math.max(0.0038, rIso * 0.26);
  const minSegLen = Math.max(0.0018, rIso * 0.25);

  for (const ang of [startAngle, endAngle]) {
    const px = cxIso + Math.cos(ang) * rIso;
    const py = cyIso - Math.sin(ang) * rIso;
    const tx = -Math.sin(ang);
    const ty = -Math.cos(ang);

    const candidateIndices = vecSpatial
      ? queryArcVectorSpatialIndex(vecSpatial, px, py, Math.max(endTol, vecSpatial.cellSize))
      : null;
    const count = candidateIndices ? candidateIndices.length : vectorSegments.length;

    for (let k = 0; k < count; k++) {
      const idx = candidateIndices ? candidateIndices[k] : k;
      const s = vectorSegments[idx];
      if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
        continue;
      }
      if (c.layerIndex !== undefined && s.layerIndex !== undefined && c.layerIndex !== s.layerIndex) {
        continue;
      }
      const p1x = s.p1.x * aspect;
      const p1y = s.p1.y;
      const p2x = s.p2.x * aspect;
      const p2y = s.p2.y;
      const dx = p2x - p1x;
      const dy = p2y - p1y;
      const segLen = Math.hypot(dx, dy);
      if (segLen < minSegLen) continue;
      const dirDot = Math.abs((dx / segLen) * tx + (dy / segLen) * ty);
      if (dirDot < 0.78) continue;

      const d1 = Math.hypot(p1x - px, p1y - py);
      const d2 = Math.hypot(p2x - px, p2y - py);
      if (Math.min(d1, d2) <= endTol) return true;
    }
  }
  return false;
}

export function buildCurveCenterSpatialIndex(
  curvePrimitives: CadCurvePrimitive[],
  aspect: number,
  cellSize = 0.04
): Map<string, number[]> {
  const map = new Map<string, number[]>();
  for (let i = 0; i < curvePrimitives.length; i++) {
    const c = curvePrimitives[i];
    if (c.kind !== 'ARC') continue;
    const gx = Math.floor((c.cx * aspect) / cellSize);
    const gy = Math.floor(c.cy / cellSize);
    const key = `${gx},${gy}`;
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push(i);
  }
  return map;
}

const curveCenterIndexCache = new WeakMap<
  CadCurvePrimitive[],
  { aspect: number; index: Map<string, number[]> }
>();

/** Builds the curve-center grid once per curve list + aspect and reuses it on every cursor move. */
function getCachedCurveCenterSpatialIndex(
  curvePrimitives: CadCurvePrimitive[],
  aspect: number
): Map<string, number[]> | undefined {
  if (curvePrimitives.length <= 16) return undefined;
  const hit = curveCenterIndexCache.get(curvePrimitives);
  if (hit && hit.aspect === aspect) return hit.index;
  const index = buildCurveCenterSpatialIndex(curvePrimitives, aspect, 0.04);
  curveCenterIndexCache.set(curvePrimitives, { aspect, index });
  return index;
}

const MAX_PAIRED_ARC_RADIUS_TO_GAP_RATIO = 4;

function isPairedArcRadiusExcessive(hit: {
  heelRole?: CadArcElbowHit['heelRole'];
  inferredWidthIso?: number;
  radiusIso: number;
}): boolean {
  return (
    hit.heelRole === 'CONCENTRIC_PAIR' &&
    hit.inferredWidthIso !== undefined &&
    hit.inferredWidthIso > 0 &&
    hit.radiusIso > hit.inferredWidthIso * MAX_PAIRED_ARC_RADIUS_TO_GAP_RATIO
  );
}

interface DiffuserShapeSpatialGrid {
  gridSize: number;
  cells: Map<number, number[]>;
  oversized: number[];
}

const diffuserShapeGridCache = new WeakMap<CadDetectedShape[], DiffuserShapeSpatialGrid>();

function getDiffuserShapeSpatialGrid(vectorShapes: CadDetectedShape[]): DiffuserShapeSpatialGrid {
  const cached = diffuserShapeGridCache.get(vectorShapes);
  if (cached) return cached;

  const gridSize = 64;
  const cells = new Map<number, number[]>();
  const oversized: number[] = [];
  const clampCell = (v: number) =>
    !Number.isFinite(v) ? 0 : Math.max(0, Math.min(gridSize - 1, Math.floor(v * gridSize)));

  for (let i = 0; i < vectorShapes.length; i++) {
    const s = vectorShapes[i];
    if (!s.closed || s.points.length < 3 || s.layerIndex === undefined) continue;
    if (!Number.isFinite(s.minX) || !Number.isFinite(s.maxX) || !Number.isFinite(s.minY) || !Number.isFinite(s.maxY)) {
      oversized.push(i);
      continue;
    }
    const minCx = clampCell(s.minX);
    const maxCx = clampCell(s.maxX);
    const minCy = clampCell(s.minY);
    const maxCy = clampCell(s.maxY);
    const spanCells = (maxCx - minCx + 1) * (maxCy - minCy + 1);
    if (spanCells > 196) {
      oversized.push(i);
      continue;
    }
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const key = cy * gridSize + cx;
        let bucket = cells.get(key);
        if (!bucket) {
          bucket = [];
          cells.set(key, bucket);
        }
        bucket.push(i);
      }
    }
  }

  const built: DiffuserShapeSpatialGrid = { gridSize, cells, oversized };
  diffuserShapeGridCache.set(vectorShapes, built);
  return built;
}

function isPointInsideDiffuserGrilleShape(
  pt: NormalizedPoint | undefined,
  vectorShapes: CadDetectedShape[] | undefined,
  layers: readonly CadLayerInfo[],
  layerRoles: ProjectLayerRolesMap,
  hiddenLayerIndices?: ReadonlySet<number>
): boolean {
  if (!pt || !vectorShapes || vectorShapes.length === 0) return false;

  const matchesShape = (sh: CadDetectedShape): boolean => {
    if (!sh.closed || sh.points.length < 3 || sh.layerIndex === undefined) return false;
    if (hiddenLayerIndices && hiddenLayerIndices.has(sh.layerIndex)) return false;
    if (!isDiffuserGrilleLayer(sh.layerIndex, layers, layerRoles)) return false;
    if (
      Number.isFinite(sh.minX) &&
      Number.isFinite(sh.maxX) &&
      Number.isFinite(sh.minY) &&
      Number.isFinite(sh.maxY) &&
      (pt.x < sh.minX || pt.x > sh.maxX || pt.y < sh.minY || pt.y > sh.maxY)
    ) {
      return false;
    }
    return isPointInPolygonNorm(pt, sh.points);
  };

  if (vectorShapes.length < 48) {
    for (let i = 0; i < vectorShapes.length; i++) {
      if (matchesShape(vectorShapes[i])) return true;
    }
    return false;
  }

  const grid = getDiffuserShapeSpatialGrid(vectorShapes);
  const clampCell = (v: number) =>
    !Number.isFinite(v) ? 0 : Math.max(0, Math.min(grid.gridSize - 1, Math.floor(v * grid.gridSize)));
  const key = clampCell(pt.y) * grid.gridSize + clampCell(pt.x);
  const bucket = grid.cells.get(key);
  if (bucket) {
    for (let i = 0; i < bucket.length; i++) {
      if (matchesShape(vectorShapes[bucket[i]])) return true;
    }
  }
  for (let i = 0; i < grid.oversized.length; i++) {
    if (matchesShape(vectorShapes[grid.oversized[i]])) return true;
  }
  return false;
}

function isArcElbowInsideDiffuserShape(
  hit: Pick<CadArcElbowHit, 'centerPoint' | 'snapPoint'>,
  vectorShapes: CadDetectedShape[] | undefined,
  layers: readonly CadLayerInfo[],
  layerRoles: ProjectLayerRolesMap,
  hiddenLayerIndices?: ReadonlySet<number>
): boolean {
  if (!vectorShapes || vectorShapes.length === 0) return false;
  return (
    isPointInsideDiffuserGrilleShape(
      hit.centerPoint,
      vectorShapes,
      layers,
      layerRoles,
      hiddenLayerIndices
    ) ||
    isPointInsideDiffuserGrilleShape(
      hit.snapPoint,
      vectorShapes,
      layers,
      layerRoles,
      hiddenLayerIndices
    )
  );
}

const arcMateMemo = new WeakMap<
  CadCurvePrimitive[],
  {
    aspect: number;
    byIdx: Map<number, { mate: CadCurvePrimitive; mateIdx: number; mateRIso: number } | null>;
  }
>();

/**
 * Finds the nearest CAD `ARC` primitive around a cursor or vertex — ideal for detecting
 * curved HVAC elbow arcs (`كوع آرك`), matching concentric inner/outer arc pairs,
 * and reporting both Centerline Radius and Heel Radius (`R_Heel = R_CL + W/2`).
 */
function findConcentricArcMate(
  c: CadCurvePrimitive,
  cIdx: number,
  rIso: number,
  sweepDeg: number,
  curvePrimitives: CadCurvePrimitive[],
  aspect: number,
  curveCenterSpatial?: Map<string, number[]>,
  curveCellSize = 0.04
): { mate: CadCurvePrimitive; mateIdx: number; mateRIso: number } | null {
  let memo = arcMateMemo.get(curvePrimitives);
  if (!memo || memo.aspect !== aspect) {
    memo = { aspect, byIdx: new Map() };
    arcMateMemo.set(curvePrimitives, memo);
  }
  if (memo.byIdx.has(cIdx)) return memo.byIdx.get(cIdx) ?? null;
  const result = findConcentricArcMateUncached(
    c,
    cIdx,
    rIso,
    sweepDeg,
    curvePrimitives,
    aspect,
    curveCenterSpatial,
    curveCellSize
  );
  memo.byIdx.set(cIdx, result);
  return result;
}

function findConcentricArcMateUncached(
  c: CadCurvePrimitive,
  cIdx: number,
  rIso: number,
  sweepDeg: number,
  curvePrimitives: CadCurvePrimitive[],
  aspect: number,
  curveCenterSpatial?: Map<string, number[]>,
  curveCellSize = 0.04
): { mate: CadCurvePrimitive; mateIdx: number; mateRIso: number } | null {
  let concentricMate: CadCurvePrimitive | undefined;
  let mateIdx = -1;
  let mateR = rIso;
  let bestMateScore = Infinity;
  const centerTol = Math.max(0.0024, rIso * 0.2);

  let candidateIndices: number[] | null = null;
  if (curveCenterSpatial) {
    const span = Math.max(1, Math.ceil(centerTol / curveCellSize));
    const cgx = Math.floor((c.cx * aspect) / curveCellSize);
    const cgy = Math.floor(c.cy / curveCellSize);
    candidateIndices = [];
    for (let gx = cgx - span; gx <= cgx + span; gx++) {
      for (let gy = cgy - span; gy <= cgy + span; gy++) {
        const list = curveCenterSpatial.get(`${gx},${gy}`);
        if (list) {
          for (let k = 0; k < list.length; k++) candidateIndices.push(list[k]);
        }
      }
    }
  }

  const count = candidateIndices ? candidateIndices.length : curvePrimitives.length;
  for (let k = 0; k < count; k++) {
    const j = candidateIndices ? candidateIndices[k] : k;
    if (j === cIdx) continue;
    const m = curvePrimitives[j];
    if (m.kind !== 'ARC') continue;
    const isCrossLayer =
      c.layerIndex !== undefined &&
      m.layerIndex !== undefined &&
      c.layerIndex !== m.layerIndex;
    const mCenterDist = Math.hypot((m.cx - c.cx) * aspect, m.cy - c.cy);
    if (mCenterDist > (isCrossLayer ? centerTol * 0.65 : centerTol)) continue;
    const mRIso = (m.rx * aspect + m.ry) * 0.5;
    const dr = Math.abs(mRIso - rIso);
    if (dr < 0.00018 || dr > 0.16) continue;
    const mSweepDeg = Math.round(
      (resolveMinorCadArcAngles(m.startAngle, m.endAngle).sweepRad * 180) / Math.PI
    );
    if (Math.abs(mSweepDeg - sweepDeg) > (isCrossLayer ? 12 : 18)) continue;
    const mateScore = dr + (isCrossLayer ? 0.02 : 0);
    if (mateScore < bestMateScore) {
      bestMateScore = mateScore;
      concentricMate = m;
      mateIdx = j;
      mateR = mRIso;
    }
  }

  return concentricMate ? { mate: concentricMate, mateIdx, mateRIso: mateR } : null;
}

function buildCadArcCanonicalKey(
  curve: CadCurvePrimitive,
  mate: CadCurvePrimitive | undefined,
  sweepDeg: number,
  aspect: number
): string {
  const cx = mate ? (curve.cx + mate.cx) * 0.5 : curve.cx;
  const cy = mate ? (curve.cy + mate.cy) * 0.5 : curve.cy;
  const rA = (curve.rx * aspect + curve.ry) * 0.5;
  const rMid = mate ? (rA + (mate.rx * aspect + mate.ry) * 0.5) * 0.5 : rA;
  const qx = Math.round(cx * aspect * 650);
  const qy = Math.round(cy * 650);
  const qr = mate ? Math.round(rMid * 400) : Math.round(rA * 220);
  const qs = Math.round(sweepDeg / 6);
  const layerKey =
    mate && mate.layerIndex !== undefined && curve.layerIndex !== undefined
      ? Math.min(curve.layerIndex, mate.layerIndex)
      : (curve.layerIndex ?? -1);
  return `${layerKey}:${qx},${qy}:${qr}:${qs}`;
}

function isAngleInArcSector(angle: number, startAngle: number, sweepRad: number, padRad = 0.14): boolean {
  const rel = ((angle - startAngle) % TWO_PI + TWO_PI) % TWO_PI;
  if (rel <= sweepRad + padRad) return true;
  if (TWO_PI - rel <= padRad) return true;
  return false;
}

function makeOffsetArcPrimitive(
  base: CadCurvePrimitive,
  targetRadiusIso: number,
  aspect: number,
  startWorldAngle: number,
  endWorldAngle: number
): CadCurvePrimitive {
  return {
    kind: 'ARC',
    cx: base.cx,
    cy: base.cy,
    rx: Math.max(1e-5, targetRadiusIso / aspect),
    ry: Math.max(1e-5, targetRadiusIso),
    startAngle: startWorldAngle,
    endAngle: endWorldAngle,
    layerIndex: base.layerIndex,
  };
}

/**
 * Fits a CAD `ARC` primitive to an ordered chain of 4+ vertices from tessellated polylines or PDF Bezier curves.
 * Returns `null` if the chain deviates beyond strict circular tolerances (e.g. a square or beveled miter).
 */
export function fitCircularArcFromSamples(
  samples: NormalizedPoint[],
  aspectRatio: number,
  layerIndex?: number
): {
  curve: CadCurvePrimitive;
  radiusIso: number;
  sweepDeg: number;
  maxResidualIso: number;
} | null {
  if (!samples || samples.length < 4) return null;
  const aspect = Math.max(0.1, aspectRatio || 1);
  const pFirst = samples[0];
  const pMid = samples[Math.floor(samples.length / 2)];
  const pLast = samples[samples.length - 1];

  const sol = solveCircularArcFromThreePoints(pFirst, pMid, pLast, aspect);
  if (sol.isCollinear) return null;
  if (sol.radiusIso < 0.00045 || sol.radiusIso > 0.35) return null;
  if (sol.sweepDeg < 12 || sol.sweepDeg > 155) return null;

  const cx = sol.centerNorm.x;
  const cy = sol.centerNorm.y;
  const maxAllowedErr = Math.max(0.00065, sol.radiusIso * 0.065);
  let maxResidualIso = 0;
  let polyLen = 0;

  for (let i = 0; i < samples.length; i++) {
    const pt = samples[i];
    const r = isotropicDistance(pt, sol.centerNorm, aspect);
    const err = Math.abs(r - sol.radiusIso);
    if (err > maxAllowedErr) return null;
    if (err > maxResidualIso) maxResidualIso = err;
    if (i > 0) {
      const chord = isotropicDistance(samples[i - 1], pt, aspect);
      if (chord > sol.radiusIso * 1.15) return null;
      polyLen += chord;
    }
  }

  if (
    sol.arcLengthIso > 1e-6 &&
    (polyLen < sol.arcLengthIso * 0.85 || polyLen > sol.arcLengthIso * 1.14)
  ) {
    return null;
  }

  const worldAngle = (p: NormalizedPoint) =>
    Math.atan2(-(p.y - cy), (p.x - cx) * aspect);
  const w1 = worldAngle(pFirst);
  const wMid = worldAngle(pMid);
  const w3 = worldAngle(pLast);
  const norm = (a: number) => ((a % TWO_PI) + TWO_PI) % TWO_PI;
  const ccwTotal = norm(w3 - w1);
  const ccwMid = norm(wMid - w1);
  const isCcw = ccwMid <= ccwTotal;
  const startAngle = isCcw ? w1 : w3;
  const endAngle = isCcw ? w3 : w1;

  const curve: CadCurvePrimitive = {
    kind: 'ARC',
    cx,
    cy,
    rx: sol.radiusIso / aspect,
    ry: sol.radiusIso,
    startAngle,
    endAngle,
    layerIndex,
  };

  return {
    curve,
    radiusIso: sol.radiusIso,
    sweepDeg: Math.round(sol.sweepDeg),
    maxResidualIso,
  };
}

/**
 * When a CAD or PDF curved arc has no explicit concentric arc mate (e.g. curved outer heel with
 * mitered/straight throat, or inner throat arc with opposite straight wall), inspects nearby
 * tangent walls/endpoints to determine whether the arc is the outer Heel or inner Throat and its duct width.
 */
function inferOppositeWallForSingleArc(
  c: CadCurvePrimitive,
  rIso: number,
  startWorldAngle: number,
  endWorldAngle: number,
  vectorSegments: PdfVectorSegment[] | undefined,
  aspect: number,
  hidden?: ReadonlySet<number>,
  vecSpatial?: ArcVectorSpatialIndex | null
): { role: 'OUTER_HEEL_ARC' | 'INNER_THROAT_ARC'; widthIso: number } | null {
  if (!vectorSegments || vectorSegments.length === 0) return null;

  const probeAngles = [startWorldAngle, endWorldAngle];
  const minW = 0.0014;
  const maxW = 0.078;
  const cxIso = c.cx * aspect;
  const cyIso = c.cy;

  let innerSum = 0;
  let innerCount = 0;
  let outerSum = 0;
  let outerCount = 0;

  for (const ang of probeAngles) {
    // World Y-up angle -> screen-Y-down isotropic unit radial (nx, ny) & tangent (tx, ty)
    const nx = Math.cos(ang);
    const ny = -Math.sin(ang);
    const tx = -Math.sin(ang);
    const ty = -Math.cos(ang);
    const pxIso = cxIso + nx * rIso;
    const pyIso = cyIso + ny * rIso;

    let bestIn: number | null = null;
    let bestOut: number | null = null;

    const candidateIndices = vecSpatial
      ? queryArcVectorSpatialIndex(vecSpatial, pxIso, pyIso, maxW + 0.025)
      : null;
    const segCount = candidateIndices ? candidateIndices.length : vectorSegments.length;

    for (let k = 0; k < segCount; k++) {
      const i = candidateIndices ? candidateIndices[k] : k;
      const s = vectorSegments[i];
      if (hidden && s.layerIndex !== undefined && hidden.has(s.layerIndex)) continue;
      if (
        c.layerIndex !== undefined &&
        s.layerIndex !== undefined &&
        c.layerIndex !== s.layerIndex
      ) {
        continue;
      }

      const sx1 = s.p1.x * aspect;
      const sy1 = s.p1.y;
      const sx2 = s.p2.x * aspect;
      const sy2 = s.p2.y;
      const sdx = sx2 - sx1;
      const sdy = sy2 - sy1;
      const sLen = Math.hypot(sdx, sdy);
      if (sLen < 0.002) continue;

      const midSegDist = Math.hypot((sx1 + sx2) * 0.5 - pxIso, (sy1 + sy2) * 0.5 - pyIso);
      if (midSegDist > maxW + sLen * 0.65) continue;

      const dirDot = Math.abs((sdx / sLen) * tx + (sdy / sLen) * ty);
      if (dirDot < 0.92) continue;

      // Project probe point onto segment infinite line to get signed radial offset & along-wall distance
      const ux = sdx / sLen;
      const uy = sdy / sLen;
      const along1 = (sx1 - pxIso) * ux + (sy1 - pyIso) * uy;
      const along2 = (sx2 - pxIso) * ux + (sy2 - pyIso) * uy;
      const minAlong = Math.min(along1, along2);
      const maxAlong = Math.max(along1, along2);
      if (minAlong > 0.015 || maxAlong < -0.015) continue;

      // Signed radial distance from probe point along outward normal n:
      // Pick closest point on segment near t_closest
      const tProj = Math.max(0, Math.min(1, ((pxIso - sx1) * ux + (pyIso - sy1) * uy) / sLen));
      const clx = sx1 + tProj * sdx;
      const cly = sy1 + tProj * sdy;
      const radialSigned = (clx - pxIso) * nx + (cly - pyIso) * ny;
      const perpTol = Math.abs((clx - pxIso) * tx + (cly - pyIso) * ty);
      if (perpTol > Math.max(0.014, rIso * 0.45)) continue;

      const absRad = Math.abs(radialSigned);
      if (absRad < minW || absRad > maxW) continue;

      if (radialSigned < 0 && absRad < rIso * 0.96) {
        if (bestIn === null || absRad < bestIn) bestIn = absRad;
      } else if (radialSigned > 0) {
        if (bestOut === null || absRad < bestOut) bestOut = absRad;
      }
    }

    if (bestIn !== null) {
      innerSum += bestIn;
      innerCount++;
    }
    if (bestOut !== null) {
      outerSum += bestOut;
      outerCount++;
    }
  }

  if (innerCount === 2 && innerCount > outerCount) {
    return { role: 'OUTER_HEEL_ARC', widthIso: innerSum / innerCount };
  }
  if (outerCount === 2 && outerCount > innerCount) {
    return { role: 'INNER_THROAT_ARC', widthIso: outerSum / outerCount };
  }
  if (innerCount >= 1 && outerCount === 0) {
    return { role: 'OUTER_HEEL_ARC', widthIso: innerSum / innerCount };
  }
  if (outerCount >= 1 && innerCount === 0) {
    return { role: 'INNER_THROAT_ARC', widthIso: outerSum / outerCount };
  }
  return null;
}

function buildResolvedArcElbowHit(input: {
  curve: CadCurvePrimitive;
  curveIdx: number;
  allCurves: CadCurvePrimitive[];
  vectorSegments?: PdfVectorSegment[];
  aspect: number;
  mmPerHeight: number | null;
  hiddenLayerIndices?: ReadonlySet<number>;
  ductWidthMm?: number;
  radiusRef?: DuctElbowRadiusRef;
  distIso: number;
  snapPointOverride?: NormalizedPoint;
  curveCenterSpatial?: Map<string, number[]>;
  vecSpatial?: ArcVectorSpatialIndex | null;
}): CadArcElbowHit & { mateIdx?: number; rInIso: number; rOutIso: number; startAngle: number; sweepRad: number } {
  const {
    curve: c,
    curveIdx,
    allCurves,
    vectorSegments,
    aspect,
    mmPerHeight,
    hiddenLayerIndices,
    ductWidthMm,
    radiusRef,
    distIso,
    snapPointOverride,
    curveCenterSpatial,
    vecSpatial,
  } = input;

  const rIso = (c.rx * aspect + c.ry) * 0.5;
  const resolvedArc = resolveMinorCadArcAngles(c.startAngle, c.endAngle);
  const sweepRad = resolvedArc.sweepRad;
  const sweepDeg = Math.round((sweepRad * 180) / Math.PI);
  const mateMatch = findConcentricArcMate(
    c,
    curveIdx,
    rIso,
    sweepDeg,
    allCurves,
    aspect,
    curveCenterSpatial
  );
  const concentricMate = mateMatch?.mate;

  let resolvedCenterlineRIso = rIso;
  let resolvedHeelRIso: number | undefined;
  let resolvedThroatRIso: number | undefined;
  let inferredWidthIso: number | undefined;
  let heelRole: CadArcElbowHit['heelRole'] = 'SINGLE_ARC';
  let clCx = c.cx;
  let clCy = c.cy;

  if (mateMatch && concentricMate) {
    const rInner = Math.min(rIso, mateMatch.mateRIso);
    const rOuter = Math.max(rIso, mateMatch.mateRIso);
    clCx = (c.cx + concentricMate.cx) * 0.5;
    clCy = (c.cy + concentricMate.cy) * 0.5;
    resolvedCenterlineRIso = (rInner + rOuter) * 0.5;
    resolvedHeelRIso = rOuter;
    resolvedThroatRIso = rInner;
    inferredWidthIso = rOuter - rInner;
    heelRole = 'CONCENTRIC_PAIR';
  } else {
    const opp = inferOppositeWallForSingleArc(
      c,
      rIso,
      resolvedArc.startAngle,
      resolvedArc.endAngle,
      vectorSegments,
      aspect,
      hiddenLayerIndices,
      vecSpatial
    );
    if (opp) {
      inferredWidthIso = opp.widthIso;
      if (opp.role === 'OUTER_HEEL_ARC') {
        heelRole = 'OUTER_HEEL_ARC';
        resolvedHeelRIso = rIso;
        resolvedThroatRIso = Math.max(0.00025, rIso - opp.widthIso);
        resolvedCenterlineRIso = (resolvedHeelRIso + resolvedThroatRIso) * 0.5;
      } else {
        heelRole = 'INNER_THROAT_ARC';
        resolvedThroatRIso = rIso;
        resolvedHeelRIso = rIso + opp.widthIso;
        resolvedCenterlineRIso = rIso + opp.widthIso * 0.5;
      }
    } else if (ductWidthMm && ductWidthMm > 0 && mmPerHeight && mmPerHeight > 0) {
      const wIso = ductWidthMm / mmPerHeight;
      if (radiusRef === 'HEEL') {
        heelRole = 'OUTER_HEEL_ARC';
        resolvedHeelRIso = rIso;
        resolvedThroatRIso = Math.max(0.00025, rIso - wIso);
        resolvedCenterlineRIso = (resolvedHeelRIso + resolvedThroatRIso) * 0.5;
      } else {
        resolvedCenterlineRIso = rIso;
        resolvedHeelRIso = rIso + wIso * 0.5;
        resolvedThroatRIso = Math.max(0.00025, rIso - wIso * 0.5);
      }
    }
  }

  const baseClCurve: CadCurvePrimitive = {
    kind: 'ARC',
    cx: clCx,
    cy: clCy,
    rx: resolvedCenterlineRIso / aspect,
    ry: resolvedCenterlineRIso,
    startAngle: resolvedArc.startAngle,
    endAngle: resolvedArc.endAngle,
    layerIndex: c.layerIndex,
  };
  const clSampled = sampleCadArcPoints(baseClCurve, 12);

  const heelSamples =
    resolvedHeelRIso !== undefined
      ? sampleCadArcPoints(
          makeOffsetArcPrimitive(
            baseClCurve,
            resolvedHeelRIso,
            aspect,
            resolvedArc.startAngle,
            resolvedArc.endAngle
          ),
          12
        ).samples
      : undefined;

  const throatSamples =
    resolvedThroatRIso !== undefined
      ? sampleCadArcPoints(
          makeOffsetArcPrimitive(
            baseClCurve,
            resolvedThroatRIso,
            aspect,
            resolvedArc.startAngle,
            resolvedArc.endAngle
          ),
          12
        ).samples
      : undefined;

  const inferredWidthMm =
    inferredWidthIso && mmPerHeight && mmPerHeight > 0
      ? Math.round((inferredWidthIso * mmPerHeight) / 25) * 25
      : undefined;
  const effectiveWMm = inferredWidthMm ?? ductWidthMm;

  let radiusMm: number | undefined;
  let heelRadiusMm: number | undefined;
  let throatRadiusMm: number | undefined;

  if (mmPerHeight && mmPerHeight > 0) {
    if (heelRole === 'CONCENTRIC_PAIR' || heelRole === 'OUTER_HEEL_ARC' || heelRole === 'INNER_THROAT_ARC') {
      radiusMm = Math.round(resolvedCenterlineRIso * mmPerHeight);
      if (resolvedHeelRIso !== undefined) heelRadiusMm = Math.round(resolvedHeelRIso * mmPerHeight);
      if (resolvedThroatRIso !== undefined) throatRadiusMm = Math.round(resolvedThroatRIso * mmPerHeight);
    } else {
      const rawMm = Math.round(rIso * mmPerHeight);
      if (radiusRef === 'HEEL' && effectiveWMm && effectiveWMm > 0) {
        heelRadiusMm = rawMm;
        radiusMm = heelToCenterlineRadiusMm(rawMm, effectiveWMm);
        throatRadiusMm = Math.max(10, Math.round(heelRadiusMm - effectiveWMm));
      } else {
        radiusMm = rawMm;
        if (effectiveWMm && effectiveWMm > 0) {
          heelRadiusMm = centerlineToHeelRadiusMm(rawMm, effectiveWMm);
          throatRadiusMm = Math.max(10, Math.round(rawMm - effectiveWMm * 0.5));
        }
      }
    }
  }

  const arcLengthMm = computeElbowArcLengthMm(radiusMm, sweepDeg);
  const heelArcLengthMm = computeElbowArcLengthMm(heelRadiusMm, sweepDeg);

  return {
    curve: c,
    sweepDeg,
    radiusIso: resolvedCenterlineRIso,
    radiusMm,
    heelRadiusMm,
    throatRadiusMm,
    arcLengthMm,
    heelArcLengthMm,
    inferredWidthIso,
    inferredWidthMm,
    centerPoint: { x: clCx, y: clCy },
    heelRole,
    concentricMate,
    centerlineSamples:
      heelRole !== 'SINGLE_ARC' ? clSampled.samples : undefined,
    heelSamples,
    throatSamples,
    midPoint: clSampled.midPoint,
    startPoint: clSampled.startPoint,
    endPoint: clSampled.endPoint,
    arcSamples: clSampled.samples,
    snapPoint:
      heelRole !== 'SINGLE_ARC'
        ? clSampled.midPoint
        : (snapPointOverride ?? clSampled.midPoint),
    distIso,
    mateIdx: mateMatch?.mateIdx,
    rInIso: resolvedThroatRIso ?? resolvedCenterlineRIso,
    rOutIso: resolvedHeelRIso ?? resolvedCenterlineRIso,
    startAngle: resolvedArc.startAngle,
    sweepRad,
  };
}

export function findNearestCadArcElbow(
  pt: NormalizedPoint,
  curvePrimitives: CadCurvePrimitive[] | undefined,
  options: {
    aspectRatio: number;
    calibration?: PageCalibration;
    hiddenLayerIndices?: ReadonlySet<number>;
    maxDistIso?: number;
    ductWidthMm?: number;
    radiusRef?: DuctElbowRadiusRef;
    vectorSegments?: PdfVectorSegment[];
    vectorShapes?: CadDetectedShape[];
    fallbackElbows?: CadViewportElbowHighlight[];
    layers?: readonly CadLayerInfo[];
    layerRoles?: ProjectLayerRolesMap;
    candidateFilter?: (hit: CadArcElbowHit) => boolean;
  }
): CadArcElbowHit | null {
  const aspect = Math.max(0.1, options.aspectRatio || 1);
  const maxDist = options.maxDistIso ?? 0.025;
  const hidden = options.hiddenLayerIndices;
  const resolvedLayers = options.layers ?? getActiveDuctLayersContext();
  const resolvedLayerRoles = options.layerRoles ?? getActiveProjectLayerRolesContext();
  const layerByIndex = new Map<number, CadLayerInfo>();
  for (const l of resolvedLayers) layerByIndex.set(l.index, l);
  const mmPerHeight = options.calibration
    ? getScaleFactorPerHeight(options.calibration, 'mm')
    : null;

  let best: CadArcElbowHit | null = null;
  let bestDist = maxDist;

  if (curvePrimitives && curvePrimitives.length > 0) {
    const curveCenterSpatial = getCachedCurveCenterSpatialIndex(curvePrimitives, aspect);
    for (let i = 0; i < curvePrimitives.length; i++) {
      const c = curvePrimitives[i];
      if (c.kind !== 'ARC') continue;
      if (hidden && c.layerIndex !== undefined && hidden.has(c.layerIndex)) continue;
      if (
        resolvedLayers.length > 0 &&
        c.layerIndex !== undefined &&
        layerByIndex.has(c.layerIndex) &&
        !isDuctLayer(c.layerIndex, resolvedLayers, resolvedLayerRoles)
      ) {
        continue;
      }

      const rIso = (c.rx * aspect + c.ry) * 0.5;
      if (rIso < 0.00045 || rIso > 0.35) continue;

      const resolvedArc = resolveMinorCadArcAngles(c.startAngle, c.endAngle);
      const sweepRadPre = resolvedArc.sweepRad;
      const sweepDeg = Math.round((sweepRadPre * 180) / Math.PI);
      if (sweepDeg < 12 || sweepDeg > 150) continue;

      // Fast pre-bound before mate search (a concentric mate can exceed rIso by at most 0.16)
      const preSec = sweepDeg <= 105 ? 1 / Math.max(0.45, Math.cos(sweepRadPre * 0.5)) : 1.05;
      const preBound = (rIso + 0.16) * preSec + bestDist + 0.045;
      if (Math.abs(c.cy - pt.y) > preBound) continue;
      if (Math.abs((pt.x - c.cx) * aspect) > preBound) continue;

      const mateMatch = findConcentricArcMate(
        c,
        i,
        rIso,
        sweepDeg,
        curvePrimitives,
        aspect,
        curveCenterSpatial
      );
      if (mateMatch) {
        const pairGap = Math.abs(mateMatch.mateRIso - rIso);
        const pairRadius = (rIso + mateMatch.mateRIso) * 0.5;
        if (pairGap > 0 && pairRadius > pairGap * MAX_PAIRED_ARC_RADIUS_TO_GAP_RATIO) {
          continue;
        }
      }
      if (
        isPointInsideDiffuserGrilleShape(
          { x: c.cx, y: c.cy },
          options.vectorShapes,
          resolvedLayers,
          resolvedLayerRoles,
          hidden
        )
      ) {
        continue;
      }
      const maxPairR = mateMatch ? Math.max(rIso, mateMatch.mateRIso) : rIso;

      // Allow tangent-apex overshoot for sharper miter-to-arc bends up to 110 deg & wide heel walls
      const secApexMult =
        sweepDeg <= 105 ? 1 / Math.max(0.45, Math.cos(sweepRadPre * 0.5)) : 1.05;
      const boundIso = maxPairR * secApexMult + bestDist + 0.045;
      if (Math.abs(c.cy - pt.y) > boundIso) continue;
      const dxCenterIso = (pt.x - c.cx) * aspect;
      if (Math.abs(dxCenterIso) > boundIso) continue;
      const dyCenterIso = pt.y - c.cy;
      const centerDist = Math.hypot(dxCenterIso, dyCenterIso);
      if (centerDist > boundIso) continue;

      const { midPoint, samples } = sampleCadArcPoints(c, 12);

      let closestPt = midPoint;
      let minD = isotropicDistance(pt, midPoint, aspect);
      for (let s = 0; s < samples.length; s++) {
        const d = isotropicDistance(pt, samples[s], aspect);
        if (d < minD) {
          minD = d;
          closestPt = samples[s];
        }
      }

      const ptAngleWorld = Math.atan2(-(pt.y - c.cy), (pt.x - c.cx) * aspect);
      if (isAngleInArcSector(ptAngleWorld, resolvedArc.startAngle, sweepRadPre, 0.14)) {
        const radialD = Math.abs(centerDist - rIso);
        if (radialD < minD) {
          minD = radialD;
        }
      }

      if (sweepDeg >= 12 && sweepDeg <= 115) {
        const midAng = resolvedArc.startAngle + sweepRadPre * 0.5;
        const apexDistFromCenter = rIso / Math.max(0.45, Math.cos(sweepRadPre * 0.5));
        const tanApex: NormalizedPoint = {
          x: Math.max(0, Math.min(1, c.cx + Math.cos(midAng) * (apexDistFromCenter / aspect))),
          y: Math.max(0, Math.min(1, c.cy - Math.sin(midAng) * apexDistFromCenter)),
        };
        const apexD = isotropicDistance(pt, tanApex, aspect);
        if (apexD <= maxDist * 0.85 && apexD * 0.88 < minD) {
          minD = apexD * 0.88;
        }
      }

      let effectiveDist = Math.min(minD, centerDist < rIso * 1.35 ? minD * 0.72 : minD);

      if (mateMatch && isAngleInArcSector(ptAngleWorld, resolvedArc.startAngle, sweepRadPre, 0.16)) {
        const rIn = Math.min(rIso, mateMatch.mateRIso);
        const rOut = Math.max(rIso, mateMatch.mateRIso);
        const rMid = (rIn + rOut) * 0.5;
        const bandPad = Math.max(0.003, maxDist * 0.65);
        if (centerDist >= rIn - bandPad && centerDist <= rOut + bandPad) {
          // Hovering on outer heel arc, inner throat arc, or centerline must always capture cleanly even on wide ducts
          const minFeatureD = Math.min(
            Math.abs(centerDist - rOut),
            Math.abs(centerDist - rIn),
            Math.abs(centerDist - rMid)
          );
          const bandD =
            centerDist >= rIn && centerDist <= rOut
              ? Math.min(minFeatureD * 0.65, maxDist * 0.62)
              : minFeatureD * 0.78;
          effectiveDist = Math.min(effectiveDist, bandD);
        }
      }

      if (effectiveDist < bestDist) {
        const resolved = buildResolvedArcElbowHit({
          curve: c,
          curveIdx: i,
          allCurves: curvePrimitives,
          vectorSegments: options.vectorSegments,
          aspect,
          mmPerHeight,
          hiddenLayerIndices: hidden,
          ductWidthMm: options.ductWidthMm,
          radiusRef: options.radiusRef,
          distIso: effectiveDist,
          snapPointOverride: closestPt,
          curveCenterSpatial,
          vecSpatial: getCachedArcVectorSpatialIndex(options.vectorSegments, aspect, hidden, 0.032),
        });

        // Re-check band distance if unpaired opposite wall revealed outer heel or inner throat radius
        if (!mateMatch && resolved.inferredWidthIso && isAngleInArcSector(ptAngleWorld, resolvedArc.startAngle, sweepRadPre, 0.16)) {
          const bandPad = Math.max(0.003, maxDist * 0.65);
          if (centerDist >= resolved.rInIso - bandPad && centerDist <= resolved.rOutIso + bandPad) {
            const minFeatureD = Math.min(
              Math.abs(centerDist - resolved.rOutIso),
              Math.abs(centerDist - resolved.rInIso),
              Math.abs(centerDist - resolved.radiusIso)
            );
            const bandD =
              centerDist >= resolved.rInIso && centerDist <= resolved.rOutIso
                ? Math.min(minFeatureD * 0.65, maxDist * 0.62)
                : minFeatureD * 0.78;
            effectiveDist = Math.min(effectiveDist, bandD);
            resolved.distIso = effectiveDist;
          }
        }

        if (
          isPairedArcRadiusExcessive(resolved) ||
          isArcElbowInsideDiffuserShape(
            resolved,
            options.vectorShapes,
            resolvedLayers,
            resolvedLayerRoles,
            hidden
          )
        ) {
          continue;
        }

        if (
          effectiveDist < bestDist &&
          (!options.candidateFilter || options.candidateFilter(resolved))
        ) {
          bestDist = effectiveDist;
          best = resolved;
        }
      }
    }
  }

  // Fallback to pre-scanned viewport elbows (includes fitted tessellated & PDF Bezier curved elbows)
  if (!best && options.fallbackElbows && options.fallbackElbows.length > 0) {
    const filteredFallbacks = options.fallbackElbows.filter(
      (e) =>
        e.kind === 'ARC' &&
        Boolean(e.arcHit) &&
        !isPairedArcRadiusExcessive(e.arcHit!) &&
        !isArcElbowInsideDiffuserShape(
          e.arcHit!,
          options.vectorShapes,
          resolvedLayers,
          resolvedLayerRoles,
          hidden
        ) &&
        (!options.candidateFilter || options.candidateFilter(e.arcHit!))
    );
    if (filteredFallbacks.length > 0) {
      const vpHit = findNearestCadElbowFromHighlights(pt, filteredFallbacks, aspect, bestDist);
      if (vpHit?.kind === 'ARC' && vpHit.arcHit) {
        best = vpHit.arcHit;
      }
    }
  }

  // On-demand local vector segment curve fitting when no curvePrimitives matched (e.g. draft analysis / refine / PDFs)
  if (!best && options.vectorSegments && options.vectorSegments.length >= 4) {
    const roi = Math.max(0.09, maxDist * 3.5);
    const localElbows = scanCadElbowsInViewport({
      vectorSegments: options.vectorSegments,
      vectorShapes: options.vectorShapes,
      layers: resolvedLayers,
      layerRoles: resolvedLayerRoles,
      hiddenLayerIndices: hidden,
      aspectRatio: aspect,
      calibration: options.calibration,
      ductWidthMm: options.ductWidthMm,
      radiusRef: options.radiusRef,
      boundsNorm: {
        minX: pt.x - roi,
        maxX: pt.x + roi,
        minY: pt.y - roi,
        maxY: pt.y + roi,
      },
      maxCount: 24,
    }).filter(
      (e) =>
        e.kind === 'ARC' &&
        Boolean(e.arcHit) &&
        !isPairedArcRadiusExcessive(e.arcHit!) &&
        !isArcElbowInsideDiffuserShape(
          e.arcHit!,
          options.vectorShapes,
          resolvedLayers,
          resolvedLayerRoles,
          hidden
        ) &&
        (!options.candidateFilter || options.candidateFilter(e.arcHit!))
    );
    if (localElbows.length > 0) {
      const vpHit = findNearestCadElbowFromHighlights(pt, localElbows, aspect, bestDist);
      if (vpHit?.arcHit) {
        best = vpHit.arcHit;
      }
    }
  }

  return best;
}

/**
 * Scans visible CAD `ARC` primitives AND mitered/tessellated vector bends (especially 30°, 40°, 45°, 60°, 90°)
 * so the Duct Tool can prominently highlight detected elbows across the viewport, expose Heel Lines, and snap cleanly onto them.
 */
export function scanCadElbowsInViewport(input: {
  curvePrimitives?: CadCurvePrimitive[];
  vectorSegments?: PdfVectorSegment[];
  vectorShapes?: CadDetectedShape[];
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  hiddenLayerIndices?: ReadonlySet<number>;
  aspectRatio: number;
  calibration?: PageCalibration;
  ductWidthMm?: number;
  radiusRef?: DuctElbowRadiusRef;
  boundsNorm?: { minX: number; maxX: number; minY: number; maxY: number };
  maxCount?: number;
}): CadViewportElbowHighlight[] {
  const {
    curvePrimitives = [],
    vectorSegments = [],
    vectorShapes,
    layers = [],
    layerRoles,
    hiddenLayerIndices,
    aspectRatio,
    calibration,
    ductWidthMm,
    radiusRef,
    boundsNorm,
    maxCount = 80,
  } = input;

  const aspect = Math.max(0.1, aspectRatio || 1);
  const mmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const resolvedLayers = layers.length > 0 ? layers : getActiveDuctLayersContext();
  const resolvedLayerRoles = layerRoles ?? getActiveProjectLayerRolesContext();
  const layerByIndex = new Map<number, CadLayerInfo>();
  for (const l of resolvedLayers) layerByIndex.set(l.index, l);

  const inBounds = (p: NormalizedPoint, pad = 0.04) => {
    if (!boundsNorm) return true;
    return (
      p.x >= boundsNorm.minX - pad &&
      p.x <= boundsNorm.maxX + pad &&
      p.y >= boundsNorm.minY - pad &&
      p.y <= boundsNorm.maxY + pad
    );
  };

  const results: CadViewportElbowHighlight[] = [];
  const seenArcIdx = new Set<number>();
  const seenArcKeys = new Set<string>();
  const hasDuctNamedLayer = hasConfiguredDuctLayers(resolvedLayers, resolvedLayerRoles);

  const vecSpatial =
    curvePrimitives.length > 0 && vectorSegments.length > 0
      ? getCachedArcVectorSpatialIndex(vectorSegments, aspect, hiddenLayerIndices, 0.032)
      : null;
  const curveCenterSpatial = getCachedCurveCenterSpatialIndex(curvePrimitives, aspect);

  // 1. Collect deduplicated CAD ARC elbows ONLY (strictly exclude non-Duct layers, door swings & decorative curves)
  for (let i = 0; i < curvePrimitives.length && results.length < maxCount; i++) {
    if (seenArcIdx.has(i)) continue;
    const c = curvePrimitives[i];
    if (c.kind !== 'ARC') continue;
    if (hiddenLayerIndices && c.layerIndex !== undefined && hiddenLayerIndices.has(c.layerIndex)) {
      continue;
    }

    const lName = c.layerIndex !== undefined ? layerByIndex.get(c.layerIndex)?.name ?? '' : '';
    if (resolvedLayers.length > 0 && c.layerIndex !== undefined) {
      if (layerByIndex.has(c.layerIndex)) {
        if (!isDuctLayer(c.layerIndex, resolvedLayers, resolvedLayerRoles)) continue;
      } else if (isExplicitNonDuctArcLayer(lName)) {
        continue;
      }
    }

    const rIso = (c.rx * aspect + c.ry) * 0.5;
    if (rIso < 0.00045 || rIso > 0.35) continue;
    const resolvedArc = resolveMinorCadArcAngles(c.startAngle, c.endAngle);
    const sweepDeg = Math.round((resolvedArc.sweepRad * 180) / Math.PI);
    if (sweepDeg < 12 || sweepDeg > 150) continue;

    // Early viewport bounds check BEFORE running concentric mate & tangent wall analysis
    if (boundsNorm) {
      const midAng = resolvedArc.startAngle + resolvedArc.sweepRad * 0.5;
      const startPtRough = {
        x: c.cx + Math.cos(resolvedArc.startAngle) * (rIso / aspect),
        y: c.cy - Math.sin(resolvedArc.startAngle) * rIso,
      };
      const midPtRough = {
        x: c.cx + Math.cos(midAng) * (rIso / aspect),
        y: c.cy - Math.sin(midAng) * rIso,
      };
      const endPtRough = {
        x: c.cx + Math.cos(resolvedArc.endAngle) * (rIso / aspect),
        y: c.cy - Math.sin(resolvedArc.endAngle) * rIso,
      };
      const padBound = Math.max(0.04, rIso * 0.45);
      if (
        !inBounds(midPtRough, padBound) &&
        !inBounds(startPtRough, padBound) &&
        !inBounds(endPtRough, padBound)
      ) {
        continue;
      }
    }

    // Reject door-swing / pie-slice arcs that have a radial leaf segment from arc center to endpoint
    if (
      hasRadialDoorLeafSegment(
        c,
        resolvedArc.startAngle,
        resolvedArc.endAngle,
        rIso,
        vectorSegments,
        vecSpatial,
        aspect,
        hiddenLayerIndices
      )
    ) {
      continue;
    }

    const arcHit = buildResolvedArcElbowHit({
      curve: c,
      curveIdx: i,
      allCurves: curvePrimitives,
      vectorSegments,
      aspect,
      mmPerHeight,
      hiddenLayerIndices,
      ductWidthMm,
      radiusRef,
      distIso: 0,
      curveCenterSpatial,
      vecSpatial,
    });
    if (arcHit.mateIdx !== undefined && arcHit.mateIdx >= 0) {
      seenArcIdx.add(arcHit.mateIdx);
    }
    seenArcIdx.add(i);

    if (
      isPairedArcRadiusExcessive(arcHit) ||
      isArcElbowInsideDiffuserShape(
        arcHit,
        vectorShapes,
        resolvedLayers,
        resolvedLayerRoles,
        hiddenLayerIndices
      )
    ) {
      continue;
    }

    // Reject unpaired architectural/decorative arcs on dense drawings without tangent duct walls or concentric mates
    const isPairedOrWalled = arcHit.heelRole !== 'SINGLE_ARC';
    if (!isPairedOrWalled) {
      if (rIso > 0.14) continue;
      const isVerifiedDuctLayer = isDuctLayer(c.layerIndex, resolvedLayers, resolvedLayerRoles);
      if (!isVerifiedDuctLayer && vectorSegments.length >= 24) {
        const hasTangentLeg = hasTangentDuctWallNearArc(
          c,
          resolvedArc.startAngle,
          resolvedArc.endAngle,
          rIso,
          vectorSegments,
          vecSpatial,
          aspect,
          hiddenLayerIndices
        );
        if (!hasTangentLeg) continue;
      }
    }

    const arcKey = buildCadArcCanonicalKey(c, arcHit.concentricMate, sweepDeg, aspect);
    if (seenArcKeys.has(arcKey)) continue;
    seenArcKeys.add(arcKey);

    if (
      !inBounds(arcHit.midPoint) &&
      !inBounds(arcHit.startPoint) &&
      !inBounds(arcHit.endPoint)
    ) {
      continue;
    }

    results.push({
      id: `cad-arc-${i}`,
      kind: 'ARC',
      sweepDeg: arcHit.sweepDeg,
      snapPoint: arcHit.snapPoint,
      startPoint: arcHit.startPoint,
      endPoint: arcHit.endPoint,
      arcSamples: arcHit.arcSamples,
      heelSamples: arcHit.heelSamples,
      throatSamples: arcHit.throatSamples,
      centerPoint: arcHit.centerPoint,
      radiusIso: arcHit.radiusIso,
      radiusMm: arcHit.radiusMm,
      heelRadiusMm: arcHit.heelRadiusMm,
      throatRadiusMm: arcHit.throatRadiusMm,
      inferredWidthIso: arcHit.inferredWidthIso,
      inferredWidthMm: arcHit.inferredWidthMm,
      arcLengthMm: arcHit.arcLengthMm,
      heelArcLengthMm: arcHit.heelArcLengthMm,
      layerIndex: c.layerIndex,
      arcHit,
    });
  }

  // 2. Collect mitered 30°/40°/45°/60°/90° CAD vector corners in viewport (excludes corners inside ARC elbows & reducer tapers)
  if (vectorSegments.length >= 2 && results.length < maxCount) {
    interface NodeInc {
      segIdx: number;
      ux: number;
      uy: number;
      len: number;
      pt: NormalizedPoint;
      farPt: NormalizedPoint;
      layerIndex?: number;
    }
    const localSegs: PdfVectorSegment[] = [];
    const candidateIdx =
      boundsNorm && vectorSegments.length > 4000
        ? querySegmentIndicesWithEndpointsInBox(
            vectorSegments,
            boundsNorm.minX - 0.06,
            boundsNorm.maxX + 0.06,
            boundsNorm.minY - 0.06,
            boundsNorm.maxY + 0.06
          )
        : null;
    const candidateCount = candidateIdx ? candidateIdx.length : vectorSegments.length;
    for (let ci = 0; ci < candidateCount && localSegs.length < 16000; ci++) {
      const i = candidateIdx ? candidateIdx[ci] : ci;
      const s = vectorSegments[i];
      if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
        continue;
      }
      if (!inBounds(s.p1, 0.06) && !inBounds(s.p2, 0.06)) continue;
      if (
        resolvedLayers.length > 0 &&
        s.layerIndex !== undefined &&
        layerByIndex.has(s.layerIndex) &&
        !isDuctLayer(s.layerIndex, resolvedLayers, resolvedLayerRoles)
      ) {
        continue;
      }
      const len = isotropicDistance(s.p1, s.p2, aspect);
      if (len < 0.00065) continue;
      localSegs.push(s);
    }

    const qScale = 1600;
    interface NodeBucket {
      key: string;
      layerKey: number;
      qx: number;
      qy: number;
      pt: NormalizedPoint;
      list: NodeInc[];
    }
    const nodeMap = new Map<string, NodeBucket>();
    const addInc = (pt: NormalizedPoint, inc: NodeInc) => {
      const qx = Math.round(pt.x * aspect * qScale);
      const qy = Math.round(pt.y * qScale);
      const layerKey = inc.layerIndex ?? -1;
      const key = `${layerKey}:${qx},${qy}`;
      let bucket = nodeMap.get(key);
      if (!bucket) {
        bucket = { key, layerKey, qx, qy, pt, list: [] };
        nodeMap.set(key, bucket);
      }
      if (bucket.list.length < 6) bucket.list.push(inc);
    };
    for (let i = 0; i < localSegs.length; i++) {
      const s = localSegs[i];
      const dx = (s.p2.x - s.p1.x) * aspect;
      const dy = s.p2.y - s.p1.y;
      const len = Math.hypot(dx, dy);
      if (len < 1e-6) continue;
      addInc(s.p1, { segIdx: i, ux: dx / len, uy: dy / len, len, pt: s.p1, farPt: s.p2, layerIndex: s.layerIndex });
      addInc(s.p2, { segIdx: i, ux: -dx / len, uy: -dy / len, len, pt: s.p2, farPt: s.p1, layerIndex: s.layerIndex });
    }

    // Stitch dangling 1-incident endpoints within micro rounding gaps (<= 0.0024 iso) across nearby grid cells
    const stitchedKeys = new Set<string>();
    const cornerGroups: Array<{ pt: NormalizedPoint; list: NodeInc[] }> = [];
    const stitchCellTol = 4; // 4 / 1600 = 0.0025 iso
    for (const bucketA of nodeMap.values()) {
      if (stitchedKeys.has(bucketA.key)) continue;
      if (bucketA.list.length === 1) {
        const incA = bucketA.list[0];
        let bestPartner: NodeBucket | null = null;
        let bestDist = 0.0024;
        for (let dx = -stitchCellTol; dx <= stitchCellTol; dx++) {
          for (let dy = -stitchCellTol; dy <= stitchCellTol; dy++) {
            const partner = nodeMap.get(`${bucketA.layerKey}:${bucketA.qx + dx},${bucketA.qy + dy}`);
            if (!partner || partner.key === bucketA.key || stitchedKeys.has(partner.key)) continue;
            if (partner.list.length !== 1) continue;
            const incB = partner.list[0];
            if (incB.segIdx === incA.segIdx) continue;
            const d = isotropicDistance(incA.pt, incB.pt, aspect);
            if (d <= bestDist && d <= Math.min(incA.len, incB.len) * 0.48) {
              bestDist = d;
              bestPartner = partner;
            }
          }
        }
        if (bestPartner) {
          stitchedKeys.add(bucketA.key);
          stitchedKeys.add(bestPartner.key);
          const incB = bestPartner.list[0];
          const midPt: NormalizedPoint = {
            x: (incA.pt.x + incB.pt.x) * 0.5,
            y: (incA.pt.y + incB.pt.y) * 0.5,
          };
          cornerGroups.push({
            pt: midPt,
            list: [
              { ...incA, pt: midPt },
              { ...incB, pt: midPt },
            ],
          });
          continue;
        }
      }
      cornerGroups.push({ pt: bucketA.pt, list: bucketA.list });
    }

    const isNearExistingArc = (pt: NormalizedPoint) => {
      for (let k = 0; k < results.length; k++) {
        const r = results[k];
        if (r.kind !== 'ARC') continue;
        const tol = Math.max(0.015, (r.radiusIso ?? 0.01) * 1.45);
        if (isotropicDistance(pt, r.snapPoint, aspect) <= tol) return true;
        if (isotropicDistance(pt, r.startPoint, aspect) <= tol * 0.7) return true;
        if (isotropicDistance(pt, r.endPoint, aspect) <= tol * 0.7) return true;
      }
      return false;
    };

    interface RawMiterNode {
      pt: NormalizedPoint;
      d0: NodeInc;
      d1: NodeInc;
      defDeg: number;
      avgDirX: number;
      avgDirY: number;
      layerIndex?: number;
      minLegLen: number;
    }

    const rawMiterNodes: RawMiterNode[] = [];
    for (const grp of cornerGroups) {
      const list = grp.list;
      let d0: NodeInc;
      let d1: NodeInc;
      if (list.length === 2) {
        d0 = list[0];
        d1 = list[1];
      } else if (list.length === 3 || list.length === 4) {
        // Support 45°/90°/custom CAD elbows where a short transverse flange or miter seam meets the corner vertex
        let hasThroughTrunk = false;
        for (let a = 0; a < list.length && !hasThroughTrunk; a++) {
          for (let b = a + 1; b < list.length; b++) {
            const pairDot = list[a].ux * list[b].ux + list[a].uy * list[b].uy;
            if (pairDot <= -0.94 && Math.min(list[a].len, list[b].len) >= 0.005) {
              hasThroughTrunk = true;
              break;
            }
          }
        }
        if (hasThroughTrunk) continue;
        let bestPair: [NodeInc, NodeInc] | null = null;
        let bestMinLen = 0;
        for (let a = 0; a < list.length; a++) {
          for (let b = a + 1; b < list.length; b++) {
            const ml = Math.min(list[a].len, list[b].len);
            if (ml > bestMinLen) {
              bestMinLen = ml;
              bestPair = [list[a], list[b]];
            }
          }
        }
        if (!bestPair) continue;
        const [candA, candB] = bestPair;
        if (Math.min(candA.len, candB.len) < 0.0038 || Math.max(candA.len, candB.len) < 0.008) {
          continue;
        }
        const maxExtraLimit = Math.max(0.06, Math.min(candA.len, candB.len) * 0.95);
        const extraArmsValid = list.every(
          (item) => item === candA || item === candB || item.len <= maxExtraLimit
        );
        if (!extraArmsValid) continue;
        d0 = candA;
        d1 = candB;
      } else {
        continue;
      }

      const minLeg = Math.min(d0.len, d1.len);
      if (minLeg < 0.00065) continue;
      if (!inBounds(grp.pt, 0.02)) continue;
      const dot = Math.max(-1, Math.min(1, d0.ux * d1.ux + d0.uy * d1.uy));
      const defDeg = (Math.acos(-dot) * 180) / Math.PI;
      if (defDeg < 1.2 || defDeg > 150) continue;
      if (isNearExistingArc(grp.pt)) continue;

      const avgX = d0.ux + d1.ux;
      const avgY = d0.uy + d1.uy;
      const avgLen = Math.hypot(avgX, avgY) || 1;
      rawMiterNodes.push({
        pt: grp.pt,
        d0,
        d1,
        defDeg,
        avgDirX: avgX / avgLen,
        avgDirY: avgY / avgLen,
        layerIndex: d0.layerIndex,
        minLegLen: minLeg,
      });
    }

    // Collapse adjacent same-direction beveled/chamfered heel facets OR multi-chord tessellated arc curves
    // (2..32 short chords, e.g. mirrored DWG arcs or PDF Bezier bends) into one logical elbow corner.
    const rawBySegIdx = new Map<number, number[]>();
    for (let i = 0; i < rawMiterNodes.length; i++) {
      const r = rawMiterNodes[i];
      for (const sId of [r.d0.segIdx, r.d1.segIdx]) {
        let arr = rawBySegIdx.get(sId);
        if (!arr) {
          arr = [];
          rawBySegIdx.set(sId, arr);
        }
        arr.push(i);
      }
    }

    interface MiterCandidate {
      pt: NormalizedPoint;
      armStart: NormalizedPoint;
      armEnd: NormalizedPoint;
      chainSamples?: NormalizedPoint[];
      sweepDeg: number;
      avgDirX: number;
      avgDirY: number;
      layerIndex?: number;
      minLegLen: number;
    }

    const miterCands: MiterCandidate[] = [];
    const tessArcPrimitives: CadCurvePrimitive[] = [];
    const consumedRawMiter = new Set<number>();

    const makeArmStub = (origin: NormalizedPoint, ux: number, uy: number, legLen: number): NormalizedPoint => {
      const stubLen = Math.min(0.018, Math.max(0.004, legLen * 0.45));
      return {
        x: Math.max(0, Math.min(1, origin.x + (ux * stubLen) / aspect)),
        y: Math.max(0, Math.min(1, origin.y + uy * stubLen)),
      };
    };

    const findChainNeighbor = (
      fromIdx: number,
      viaArm: NodeInc,
      visitedSet: Set<number>,
      maxSharedLen: number
    ): { nextIdx: number; crossFrom: number } | null => {
      if (viaArm.len > maxSharedLen) return null;
      const n1 = rawMiterNodes[fromIdx];
      const other1 = n1.d0.segIdx === viaArm.segIdx ? n1.d1 : n1.d0;
      const cands = rawBySegIdx.get(viaArm.segIdx) ?? [];
      for (const j of cands) {
        if (j === fromIdx || visitedSet.has(j)) continue;
        const n2 = rawMiterNodes[j];
        if (n1.layerIndex !== undefined && n2.layerIndex !== undefined && n1.layerIndex !== n2.layerIndex) {
          continue;
        }
        const sharedAt2 = n2.d0.segIdx === viaArm.segIdx ? n2.d0 : n2.d1;
        const other2 = n2.d0.segIdx === viaArm.segIdx ? n2.d1 : n2.d0;
        const cross1 = (-other1.ux) * viaArm.uy - (-other1.uy) * viaArm.ux;
        const cross2 = (-sharedAt2.ux) * other2.uy - (-sharedAt2.uy) * other2.ux;
        if (cross1 * cross2 > 1e-6) {
          return { nextIdx: j, crossFrom: cross1 };
        }
      }
      return null;
    };

    const resolveOuterLegLen = (arm: NodeInc): number => {
      if (arm.len >= 0.0045) return arm.len;
      let total = arm.len;
      let curArm = arm;
      const seenSegs = new Set<number>([arm.segIdx]);
      for (let step = 0; step < 3 && total < 0.008; step++) {
        const qx = Math.round(curArm.farPt.x * aspect * qScale);
        const qy = Math.round(curArm.farPt.y * qScale);
        const nb = nodeMap.get(`${curArm.layerIndex ?? -1}:${qx},${qy}`);
        if (!nb || nb.list.length !== 2) break;
        const nextInc = nb.list[0].segIdx === curArm.segIdx ? nb.list[1] : nb.list[0];
        if (seenSegs.has(nextInc.segIdx)) break;
        const alignDot = curArm.ux * nextInc.ux + curArm.uy * nextInc.uy;
        if (alignDot < 0.992) break;
        seenSegs.add(nextInc.segIdx);
        total += nextInc.len;
        curArm = nextInc;
      }
      return total;
    };

    for (let i = 0; i < rawMiterNodes.length; i++) {
      if (consumedRawMiter.has(i)) continue;
      const nStart = rawMiterNodes[i];

      // Walk backwards from node i along d0 as far as short tessellation chords chain, then forwards
      const chainVisited = new Set<number>([i]);
      const backNodes: number[] = [];
      let curIdx = i;
      let backSeg = nStart.d0.segIdx;
      while (backNodes.length < 30) {
        const curN = rawMiterNodes[curIdx];
        const arm = curN.d0.segIdx === backSeg ? curN.d0 : curN.d1;
        const step = findChainNeighbor(curIdx, arm, chainVisited, 0.055);
        if (!step) break;
        const prevN = rawMiterNodes[step.nextIdx];
        if (prevN.defDeg > 78) break;
        backNodes.push(step.nextIdx);
        chainVisited.add(step.nextIdx);
        curIdx = step.nextIdx;
        backSeg = arm.segIdx;
      }

      const chainNodes: number[] = [...backNodes.reverse(), i];
      let fwdCurIdx = i;
      let fwdEnterSeg = nStart.d0.segIdx;
      if (backNodes.length > 0) {
        const prevB = rawMiterNodes[chainNodes[chainNodes.length - 2]];
        if (prevB.d0.segIdx === nStart.d0.segIdx || prevB.d1.segIdx === nStart.d0.segIdx) {
          fwdEnterSeg = nStart.d0.segIdx;
        } else {
          fwdEnterSeg = nStart.d1.segIdx;
        }
      }
      while (chainNodes.length < 32) {
        const curN = rawMiterNodes[fwdCurIdx];
        const outArm = curN.d0.segIdx === fwdEnterSeg ? curN.d1 : curN.d0;
        const stepMax = chainNodes.length === 1 ? 0.095 : 0.055;
        const step = findChainNeighbor(fwdCurIdx, outArm, chainVisited, stepMax);
        if (!step) break;
        const nextN = rawMiterNodes[step.nextIdx];
        if (nextN.defDeg > 78) break;
        // Stop before absorbing a 2-node long segment when chaining 3+ curve chords
        if (chainNodes.length >= 2 && outArm.len > 0.055) break;
        chainNodes.push(step.nextIdx);
        chainVisited.add(step.nextIdx);
        fwdCurIdx = step.nextIdx;
        fwdEnterSeg = outArm.segIdx;
      }

      if (chainNodes.length >= 2) {
        const firstIdx = chainNodes[0];
        const secondIdx = chainNodes[1];
        const prevLastIdx = chainNodes[chainNodes.length - 2];
        const lastIdx = chainNodes[chainNodes.length - 1];
        const nFirst = rawMiterNodes[firstIdx];
        const nSecond = rawMiterNodes[secondIdx];
        const nPrevLast = rawMiterNodes[prevLastIdx];
        const nLast = rawMiterNodes[lastIdx];

        const firstSharedSeg =
          nFirst.d0.segIdx === nSecond.d0.segIdx || nFirst.d0.segIdx === nSecond.d1.segIdx
            ? nFirst.d0.segIdx
            : nFirst.d1.segIdx;
        const lastSharedSeg =
          nLast.d0.segIdx === nPrevLast.d0.segIdx || nLast.d0.segIdx === nPrevLast.d1.segIdx
            ? nLast.d0.segIdx
            : nLast.d1.segIdx;

        const outer1 = nFirst.d0.segIdx === firstSharedSeg ? nFirst.d1 : nFirst.d0;
        const outer2 = nLast.d0.segIdx === lastSharedSeg ? nLast.d1 : nLast.d0;
        const firstSharedArm = nFirst.d0.segIdx === firstSharedSeg ? nFirst.d0 : nFirst.d1;
        const sumTurn = chainNodes.reduce((acc, idx) => acc + rawMiterNodes[idx].defDeg, 0);
        const effLen1 = resolveOuterLegLen(outer1);
        const effLen2 = resolveOuterLegLen(outer2);
        const minOuter = Math.min(effLen1, effLen2);
        const isTwoNodeValid =
          chainNodes.length > 2 ||
          (Math.max(nFirst.defDeg, nLast.defDeg) <= 78 &&
            firstSharedArm.len <= Math.max(effLen1, effLen2) * 1.15);

        // Try fitting a circular arc to multi-chord tessellated bends (PDF Bezier or exploded DWG polylines)
        if (chainNodes.length >= 4 && sumTurn >= 12 && sumTurn <= 155) {
          const combinedDeg = Math.round(
            (Math.acos(Math.max(-1, Math.min(1, -(outer1.ux * outer2.ux + outer1.uy * outer2.uy)))) *
              180) /
              Math.PI
          );
          const arcPts = chainNodes.map((idx) => rawMiterNodes[idx].pt);
          if (outer2.len < 0.012 && effLen2 > outer2.len * 1.45) {
            arcPts.push(outer2.farPt);
          }
          const fitted = fitCircularArcFromSamples(arcPts, aspect, nFirst.layerIndex);
          if (fitted) {
            for (const idx of chainNodes) consumedRawMiter.add(idx);
            const curveWithTangentSweep: CadCurvePrimitive =
              combinedDeg >= 12 &&
              combinedDeg <= 150 &&
              Math.abs(combinedDeg - fitted.sweepDeg) <= 10
                ? (() => {
                    const extraHalfRad =
                      (((combinedDeg - fitted.sweepDeg) * Math.PI) / 180) * 0.5;
                    const resA = resolveMinorCadArcAngles(
                      fitted.curve.startAngle,
                      fitted.curve.endAngle
                    );
                    return {
                      ...fitted.curve,
                      startAngle: resA.startAngle - extraHalfRad,
                      endAngle: resA.endAngle + extraHalfRad,
                    };
                  })()
                : fitted.curve;
            tessArcPrimitives.push(curveWithTangentSweep);
            continue;
          }
        }

        if (minOuter >= 0.0045 && sumTurn >= 12 && sumTurn <= 155 && isTwoNodeValid) {
          for (const idx of chainNodes) consumedRawMiter.add(idx);
          const combinedDeg = Math.round(
            (Math.acos(Math.max(-1, Math.min(1, -(outer1.ux * outer2.ux + outer1.uy * outer2.uy)))) *
              180) /
              Math.PI
          );
          if (combinedDeg >= 12 && combinedDeg <= 150 && Math.abs(combinedDeg - sumTurn) <= 24) {
            const denom = outer1.ux * outer2.uy - outer1.uy * outer2.ux;
            const midNode = rawMiterNodes[chainNodes[Math.floor(chainNodes.length / 2)]];
            let apexPt: NormalizedPoint =
              chainNodes.length === 2
                ? { x: (nFirst.pt.x + nLast.pt.x) * 0.5, y: (nFirst.pt.y + nLast.pt.y) * 0.5 }
                : midNode.pt;
            if (Math.abs(denom) > 0.15) {
              const dxIso = (nLast.pt.x - nFirst.pt.x) * aspect;
              const dyIso = nLast.pt.y - nFirst.pt.y;
              const t1 = (dxIso * outer2.uy - dyIso * outer2.ux) / denom;
              if (Math.abs(t1) <= 0.14) {
                apexPt = {
                  x: Math.max(0, Math.min(1, nFirst.pt.x + (outer1.ux * t1) / aspect)),
                  y: Math.max(0, Math.min(1, nFirst.pt.y + outer1.uy * t1)),
                };
              }
            }
            const armStart = makeArmStub(nFirst.pt, outer1.ux, outer1.uy, outer1.len);
            const armEnd = makeArmStub(nLast.pt, outer2.ux, outer2.uy, outer2.len);
            const chainSamples =
              chainNodes.length >= 3
                ? [armStart, ...chainNodes.map((idx) => rawMiterNodes[idx].pt), armEnd]
                : undefined;
            const snapMidPt = chainNodes.length >= 3 ? midNode.pt : apexPt;
            const avgX = outer1.ux + outer2.ux;
            const avgY = outer1.uy + outer2.uy;
            const avgLen = Math.hypot(avgX, avgY) || 1;
            miterCands.push({
              pt: snapMidPt,
              armStart: chainNodes.length >= 3 ? armStart : makeArmStub(apexPt, outer1.ux, outer1.uy, minOuter),
              armEnd: chainNodes.length >= 3 ? armEnd : makeArmStub(apexPt, outer2.ux, outer2.uy, minOuter),
              chainSamples,
              sweepDeg: combinedDeg,
              avgDirX: avgX / avgLen,
              avgDirY: avgY / avgLen,
              layerIndex: nFirst.layerIndex,
              minLegLen: minOuter,
            });
            continue;
          }
        }
      }

      consumedRawMiter.add(i);
      if (nStart.minLegLen < 0.0045 || nStart.defDeg < 12 || nStart.defDeg > 150) continue;
      miterCands.push({
        pt: nStart.pt,
        armStart: makeArmStub(nStart.pt, nStart.d0.ux, nStart.d0.uy, nStart.minLegLen),
        armEnd: makeArmStub(nStart.pt, nStart.d1.ux, nStart.d1.uy, nStart.minLegLen),
        sweepDeg: Math.round(nStart.defDeg),
        avgDirX: nStart.avgDirX,
        avgDirY: nStart.avgDirY,
        layerIndex: nStart.layerIndex,
        minLegLen: nStart.minLegLen,
      });
    }

    // Emit fitted tessellated curved elbows (paired concentric inner+outer arcs OR single curved arc + inferred opposite wall)
    if (tessArcPrimitives.length > 0) {
      const usedTessIdx = new Set<number>();
      for (let ti = 0; ti < tessArcPrimitives.length && results.length < maxCount; ti++) {
        if (usedTessIdx.has(ti)) continue;
        const tc = tessArcPrimitives[ti];
        const tHit = buildResolvedArcElbowHit({
          curve: tc,
          curveIdx: ti,
          allCurves: tessArcPrimitives,
          vectorSegments: localSegs,
          aspect,
          mmPerHeight,
          hiddenLayerIndices,
          ductWidthMm,
          radiusRef,
          distIso: 0,
        });
        if (tHit.mateIdx !== undefined && tHit.mateIdx >= 0) {
          usedTessIdx.add(tHit.mateIdx);
        }
        usedTessIdx.add(ti);

        if (
          isPairedArcRadiusExcessive(tHit) ||
          isArcElbowInsideDiffuserShape(
            tHit,
            vectorShapes,
            resolvedLayers,
            resolvedLayerRoles,
            hiddenLayerIndices
          )
        ) {
          continue;
        }

        const tessKey = buildCadArcCanonicalKey(tc, tHit.concentricMate, tHit.sweepDeg, aspect);
        if (seenArcKeys.has(tessKey)) continue;
        seenArcKeys.add(tessKey);

        if (
          !inBounds(tHit.midPoint) &&
          !inBounds(tHit.startPoint) &&
          !inBounds(tHit.endPoint)
        ) {
          continue;
        }

        results.push({
          id: `cad-tess-arc-${ti}`,
          kind: 'ARC',
          sweepDeg: tHit.sweepDeg,
          snapPoint: tHit.snapPoint,
          startPoint: tHit.startPoint,
          endPoint: tHit.endPoint,
          arcSamples: tHit.arcSamples,
          heelSamples: tHit.heelSamples,
          throatSamples: tHit.throatSamples,
          centerPoint: tHit.centerPoint,
          radiusIso: tHit.radiusIso,
          radiusMm: tHit.radiusMm,
          heelRadiusMm: tHit.heelRadiusMm,
          throatRadiusMm: tHit.throatRadiusMm,
          inferredWidthIso: tHit.inferredWidthIso,
          inferredWidthMm: tHit.inferredWidthMm,
          arcLengthMm: tHit.arcLengthMm,
          heelArcLengthMm: tHit.heelArcLengthMm,
          layerIndex: tc.layerIndex,
          arcHit: tHit,
        });
      }
    }

    // Group opposite-wall miter pairs (supports wide double walls when bisectors align) & identify Heel vs Throat corners
    const usedMiter = new Set<number>();
    for (let i = 0; i < miterCands.length && results.length < maxCount; i++) {
      if (usedMiter.has(i)) continue;
      const a = miterCands[i];
      let partnerIdx = -1;
      let partnerDist = Infinity;
      let isReducerPair = false;

      for (let j = i + 1; j < miterCands.length; j++) {
        if (usedMiter.has(j)) continue;
        const b = miterCands[j];
        if (a.layerIndex !== undefined && b.layerIndex !== undefined && a.layerIndex !== b.layerIndex) {
          continue;
        }
        const dist = isotropicDistance(a.pt, b.pt, aspect);
        if (dist > 0.16) continue;

        const degDiff = Math.abs(a.sweepDeg - b.sweepDeg);
        const sameHalfSpace = a.avgDirX * b.avgDirX + a.avgDirY * b.avgDirY;
        if (
          dist <= 0.048 &&
          degDiff <= 16 &&
          sameHalfSpace < -0.2 &&
          a.sweepDeg < 38 &&
          Math.min(a.minLegLen, b.minLegLen) < 0.022
        ) {
          isReducerPair = true;
          usedMiter.add(j);
          break;
        }
        const abDx = (a.pt.x - b.pt.x) * aspect;
        const abDy = a.pt.y - b.pt.y;
        const bisLen = Math.hypot(a.avgDirX + b.avgDirX, a.avgDirY + b.avgDirY) || 1;
        const bisAlign =
          dist > 1e-6
            ? Math.abs(
                (abDx * ((a.avgDirX + b.avgDirX) / bisLen) +
                  abDy * ((a.avgDirY + b.avgDirY) / bisLen)) /
                  dist
              )
            : 1;
        const canPairDoubleWall =
          (dist <= 0.048 && degDiff <= 16 && sameHalfSpace >= 0.45) ||
          (dist <= 0.085 && degDiff <= 14 && sameHalfSpace >= 0.72) ||
          (dist <= 0.16 && degDiff <= 8 && sameHalfSpace >= 0.88 && bisAlign >= 0.8);
        if (canPairDoubleWall && dist < partnerDist) {
          partnerDist = dist;
          partnerIdx = j;
        }
      }

      if (isReducerPair) {
        usedMiter.add(i);
        continue;
      }

      usedMiter.add(i);
      if (partnerIdx >= 0) {
        const b = miterCands[partnerIdx];
        usedMiter.add(partnerIdx);
        const centerPt: NormalizedPoint = {
          x: (a.pt.x + b.pt.x) * 0.5,
          y: (a.pt.y + b.pt.y) * 0.5,
        };
        if (
          isPointInsideDiffuserGrilleShape(
            centerPt,
            vectorShapes,
            resolvedLayers,
            resolvedLayerRoles,
            hiddenLayerIndices
          )
        ) {
          continue;
        }
        const armStart: NormalizedPoint = {
          x: (a.armStart.x + b.armStart.x) * 0.5,
          y: (a.armStart.y + b.armStart.y) * 0.5,
        };
        const armEnd: NormalizedPoint = {
          x: (a.armEnd.x + b.armEnd.x) * 0.5,
          y: (a.armEnd.y + b.armEnd.y) * 0.5,
        };
        const avgDeg = Math.round((a.sweepDeg + b.sweepDeg) * 0.5);

        // Identify Heel (outer) vs Throat (inner) using the inward corner bisector
        const bisX = a.avgDirX + b.avgDirX;
        const bisY = a.avgDirY + b.avgDirY;
        const bisLen = Math.hypot(bisX, bisY) || 1;
        const abX = (a.pt.x - b.pt.x) * aspect;
        const abY = a.pt.y - b.pt.y;
        const aIsHeel = (abX * bisX + abY * bisY) / bisLen <= 0;
        const heelCand = aIsHeel ? a : b;
        const throatCand = aIsHeel ? b : a;

        const cornerDistIso = isotropicDistance(heelCand.pt, throatCand.pt, aspect);
        const halfRad = ((avgDeg * Math.PI) / 180) * 0.5;
        const inferredWidthIso = cornerDistIso * Math.max(0.25, Math.cos(halfRad));
        const inferredWidthMm =
          mmPerHeight && mmPerHeight > 0 && inferredWidthIso > 0.0005
            ? Math.round((inferredWidthIso * mmPerHeight) / 25) * 25
            : undefined;

        results.push({
          id: `cad-miter-${i}-${partnerIdx}`,
          kind: 'MITER',
          sweepDeg: avgDeg,
          snapPoint: centerPt,
          startPoint: armStart,
          endPoint: armEnd,
          arcSamples: [armStart, centerPt, armEnd],
          heelSamples: heelCand.chainSamples ?? [heelCand.armStart, heelCand.pt, heelCand.armEnd],
          throatSamples: throatCand.chainSamples ?? [throatCand.armStart, throatCand.pt, throatCand.armEnd],
          heelCorner: heelCand.pt,
          throatCorner: throatCand.pt,
          inferredWidthIso,
          inferredWidthMm,
          layerIndex: a.layerIndex,
        });
      } else if (
        !hasDuctNamedLayer ||
        (a.layerIndex !== undefined &&
          (!layerByIndex.has(a.layerIndex) ||
            isDuctLayer(a.layerIndex, resolvedLayers, resolvedLayerRoles)))
      ) {
        // Single-line CAD miter corner (when on named HVAC layer or prominent corner leg)
        if (
          a.minLegLen >= 0.008 &&
          !isPointInsideDiffuserGrilleShape(
            a.pt,
            vectorShapes,
            resolvedLayers,
            resolvedLayerRoles,
            hiddenLayerIndices
          )
        ) {
          results.push({
            id: `cad-miter-single-${i}`,
            kind: 'MITER',
            sweepDeg: a.sweepDeg,
            snapPoint: a.pt,
            startPoint: a.armStart,
            endPoint: a.armEnd,
            arcSamples: a.chainSamples ?? [a.armStart, a.pt, a.armEnd],
            layerIndex: a.layerIndex,
          });
        }
      }
    }
  }

  return results;
}

export function findNearestCadElbowFromHighlights(
  pt: NormalizedPoint,
  elbows: CadViewportElbowHighlight[] | undefined,
  aspectRatio: number,
  maxDistIso: number
): CadViewportElbowHighlight | null {
  if (!elbows || elbows.length === 0) return null;
  const aspect = Math.max(0.1, aspectRatio || 1);
  let best: CadViewportElbowHighlight | null = null;
  let bestD = maxDistIso;

  const minPolylineDist = (samples: NormalizedPoint[] | undefined): number => {
    if (!samples || samples.length === 0) return Infinity;
    let m = Infinity;
    for (let s = 0; s < samples.length; s++) {
      const d = isotropicDistance(pt, samples[s], aspect);
      if (d < m) m = d;
      if (s > 0) {
        // Segment distance check improves wide-chord mitered heel/throat line hover accuracy
        const x1 = samples[s - 1].x * aspect;
        const y1 = samples[s - 1].y;
        const x2 = samples[s].x * aspect;
        const y2 = samples[s].y;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const l2 = dx * dx + dy * dy;
        if (l2 > 1e-10) {
          const t = Math.max(0, Math.min(1, ((pt.x * aspect - x1) * dx + (pt.y - y1) * dy) / l2));
          const sd = Math.hypot(pt.x * aspect - (x1 + t * dx), pt.y - (y1 + t * dy));
          if (sd < m) m = sd;
        }
      }
    }
    return m;
  };

  for (let i = 0; i < elbows.length; i++) {
    const e = elbows[i];
    let minD = Math.min(
      isotropicDistance(pt, e.snapPoint, aspect),
      minPolylineDist(e.arcSamples),
      minPolylineDist(e.heelSamples),
      minPolylineDist(e.throatSamples)
    );

    if (e.kind === 'ARC' && e.centerPoint && e.radiusIso && e.radiusIso > 0) {
      const halfW = (e.inferredWidthIso ?? 0) * 0.5;
      const rIn = Math.max(0.0002, e.radiusIso - halfW);
      const rOut = e.radiusIso + halfW;
      const cd = isotropicDistance(pt, e.centerPoint, aspect);
      const bandPad = Math.max(0.003, maxDistIso * 0.65);
      if (cd >= rIn - bandPad && cd <= rOut + bandPad) {
        const hitArc = e.arcHit;
        const resolved = hitArc
          ? resolveMinorCadArcAngles(hitArc.curve.startAngle, hitArc.curve.endAngle)
          : null;
        const ptAngle = Math.atan2(
          -(pt.y - e.centerPoint.y),
          (pt.x - e.centerPoint.x) * aspect
        );
        if (!resolved || isAngleInArcSector(ptAngle, resolved.startAngle, resolved.sweepRad, 0.16)) {
          const minFeature = Math.min(
            Math.abs(cd - rOut),
            Math.abs(cd - rIn),
            Math.abs(cd - e.radiusIso)
          );
          const bandD =
            cd >= rIn && cd <= rOut
              ? Math.min(minFeature * 0.65, maxDistIso * 0.62)
              : minFeature * 0.78;
          if (bandD < minD) minD = bandD;
        }
      }
    }

    if (minD < bestD) {
      bestD = minD;
      best = e;
    }
  }
  return best;
}

/**
 * Signed turn angle in degrees (-180..+180) from segment (a->b) to (b->c) in isotropic sheet coordinates.
 */
export function computeTurnAngleSignedDeg(
  a: NormalizedPoint,
  b: NormalizedPoint,
  c: NormalizedPoint,
  aspectRatio: number
): number {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const v1x = (b.x - a.x) * aspect;
  const v1y = b.y - a.y;
  const v2x = (c.x - b.x) * aspect;
  const v2y = c.y - b.y;
  const l1 = Math.hypot(v1x, v1y);
  const l2 = Math.hypot(v2x, v2y);
  if (l1 < 1e-7 || l2 < 1e-7) return 0;
  const cross = (v1x * v2y - v1y * v2x) / (l1 * l2);
  const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
  return (Math.atan2(cross, dot) * 180) / Math.PI;
}

/**
 * Computes total centerline length (honoring `ELBOW_ARC` circular arcs) and exact
 * GI sheet-metal surface area (honoring `REDUCER` conical frustum tapers) in meters / m².
 */
export function computeDuctRunLengthAndGiArea(
  points: NormalizedPoint[],
  meta: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    cfm?: number;
    segmentCurves?: DuctSegmentCurve[];
    events?: DuctVertexEvent[];
    segments?: DuctSegmentSpec[];
  },
  calibration: PageCalibration | undefined,
  aspectRatio: number
): { netLengthMeters: number; surfaceAreaSqM: number } {
  const res = resolveRunSectionsWithElevations(points, meta, calibration, aspectRatio);
  return {
    netLengthMeters: res.totalLengthMeters,
    surfaceAreaSqM: res.totalSurfaceAreaSqM,
  };
}

/**
 * Inserts a new vertex at `insertAtIndex` (splitting segment `insertAtIndex - 1`) and
 * remaps `events`, `segmentCurves`, and `segments` cleanly.
 */
export function insertVertexInDuctRun(
  points: NormalizedPoint[],
  insertAtIndex: number,
  newPoint: NormalizedPoint,
  events: DuctVertexEvent[] = [],
  segmentCurves: DuctSegmentCurve[] = [],
  segments: DuctSegmentSpec[] = []
): {
  points: NormalizedPoint[];
  events: DuctVertexEvent[];
  segmentCurves: DuctSegmentCurve[];
  segments: DuctSegmentSpec[];
} {
  const clampedIdx = Math.max(0, Math.min(points.length, insertAtIndex));
  const nextPoints = [
    ...points.slice(0, clampedIdx),
    newPoint,
    ...points.slice(clampedIdx),
  ];
  const splitSeg = clampedIdx - 1;
  const nextEvents = events.map((ev) => ({
    ...ev,
    vertexIndex: ev.vertexIndex >= clampedIdx ? ev.vertexIndex + 1 : ev.vertexIndex,
    segmentIndex:
      ev.segmentIndex !== undefined && ev.segmentIndex > splitSeg
        ? ev.segmentIndex + 1
        : ev.segmentIndex,
  }));
  const nextCurves = segmentCurves
    .filter((c) => c.segmentIndex !== splitSeg || c.kind !== 'ELBOW_ARC')
    .map((c) => ({
      ...c,
      segmentIndex: c.segmentIndex > splitSeg ? c.segmentIndex + 1 : c.segmentIndex,
    }));
  const nextSegments = remapDuctSegmentsOnInsert(segments, clampedIdx);
  return { points: nextPoints, events: nextEvents, segmentCurves: nextCurves, segments: nextSegments };
}

/**
 * Deletes vertex at `removeIndex` if `points.length > minVertices`, remapping `events`, `segmentCurves`, and `segments`.
 */
export function deleteVertexFromDuctRun(
  points: NormalizedPoint[],
  removeIndex: number,
  minVertices = 2,
  events: DuctVertexEvent[] = [],
  segmentCurves: DuctSegmentCurve[] = [],
  segments: DuctSegmentSpec[] = []
): {
  points: NormalizedPoint[];
  events: DuctVertexEvent[];
  segmentCurves: DuctSegmentCurve[];
  segments: DuctSegmentSpec[];
  deleted: boolean;
} {
  if (points.length <= minVertices || removeIndex < 0 || removeIndex >= points.length) {
    return { points, events, segmentCurves, segments, deleted: false };
  }
  const nextPoints = points.filter((_, idx) => idx !== removeIndex);
  const nextEvents = events
    .filter((ev) => ev.vertexIndex !== removeIndex)
    .map((ev) => ({
      ...ev,
      vertexIndex: ev.vertexIndex > removeIndex ? ev.vertexIndex - 1 : ev.vertexIndex,
      segmentIndex:
        ev.segmentIndex !== undefined && ev.segmentIndex >= removeIndex
          ? Math.max(0, ev.segmentIndex - 1)
          : ev.segmentIndex,
    }));
  const nextCurves = segmentCurves
    .filter(
      (c) =>
        c.segmentIndex !== removeIndex - 1 &&
        c.segmentIndex !== removeIndex
    )
    .map((c) => ({
      ...c,
      segmentIndex: c.segmentIndex > removeIndex ? c.segmentIndex - 1 : c.segmentIndex,
    }))
    .filter((c) => c.segmentIndex >= 0 && c.segmentIndex < Math.max(0, nextPoints.length - 1));
  const nextSegments = remapDuctSegmentsOnDelete(segments, removeIndex, nextPoints.length);
  return { points: nextPoints, events: nextEvents, segmentCurves: nextCurves, segments: nextSegments, deleted: true };
}

/**
 * Analyzes a manual point-to-point duct path against CAD arcs, parallel duct walls, branch lines,
 * and nearby size tags to auto-detect elbows (90°/45°/Arc), Z-offsets, connections, and duct size.
 */
export function analyzeDuctDraftPath(input: {
  points: NormalizedPoint[];
  segments: PdfVectorSegment[];
  vectorShapes?: CadDetectedShape[];
  curvePrimitives?: CadCurvePrimitive[];
  textAnnotations?: CadTextAnnotation[];
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  calibration?: PageCalibration;
  displayUnit: MeasurementUnit;
  aspectRatio: number;
  manualEvents?: DuctVertexEvent[];
  manualMeta?: Partial<DuctRunMetadata>;
  segmentCurves?: DuctSegmentCurve[];
}): SmartDuctDraftAnalysis {
  const {
    points,
    segments,
    vectorShapes,
    curvePrimitives = [],
    textAnnotations = [],
    layers = [],
    layerRoles,
    hiddenLayerIndices,
    spatialIndex,
    calibration,
    displayUnit,
    aspectRatio,
    manualEvents = [],
    manualMeta,
    segmentCurves = manualMeta?.segmentCurves ?? [],
  } = input;

  const aspect = Math.max(0.1, aspectRatio || 1);
  const mmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const unitPerHeight = calibration ? getScaleFactorPerHeight(calibration, displayUnit) : null;

  const resolvedLayers = layers.length > 0 ? layers : getActiveDuctLayersContext();
  const resolvedLayerRoles = layerRoles ?? getActiveProjectLayerRolesContext();
  const layerByIndex = new Map<number, CadLayerInfo>();
  for (const l of resolvedLayers) layerByIndex.set(l.index, l);

  const manualByVertex = new Map<number, DuctVertexEvent>();
  for (const ev of manualEvents) {
    manualByVertex.set(ev.vertexIndex, ev);
  }

  const autoEvents: DuctVertexEvent[] = [];
  const arcHitsByVertex = new Map<number, CadArcElbowHit>();
  const branchHintVertices: number[] = [];

  const curveBySeg = new Map<number, DuctSegmentCurve>();
  for (const c of segmentCurves) curveBySeg.set(c.segmentIndex, c);

  // 1. Scan vertices for CAD Arc Elbows, Miter Elbows, Z/S-Offsets, and Perpendicular Branches
  const turnAngles: number[] = new Array(points.length).fill(0);
  for (let i = 1; i < points.length - 1; i++) {
    turnAngles[i] = computeTurnAngleSignedDeg(points[i - 1], points[i], points[i + 1], aspect);
  }

  const offsetConsumed = new Set<number>();
  const collapsedBendVertices = new Set<number>();
  const seenCadArcKeys = new Set<string>();

  // Pre-seed seenCadArcKeys from explicit ELBOW_ARC segments so entry vertices or adjacent points never double-count the same arc
  for (const c of segmentCurves) {
    if (c.kind !== 'ELBOW_ARC') continue;
    const probePt = c.apex ?? (
      c.segmentIndex >= 0 && c.segmentIndex + 1 < points.length
        ? {
            x: (points[c.segmentIndex].x + points[c.segmentIndex + 1].x) * 0.5,
            y: (points[c.segmentIndex].y + points[c.segmentIndex + 1].y) * 0.5,
          }
        : null
    );
    if (probePt && (curvePrimitives.length > 0 || segments.length >= 4)) {
      const preHit = findNearestCadArcElbow(probePt, curvePrimitives, {
        aspectRatio: aspect,
        calibration,
        layers: resolvedLayers,
        layerRoles: resolvedLayerRoles,
        hiddenLayerIndices,
        maxDistIso: 0.04,
        vectorSegments: segments,
        vectorShapes,
      });
      if (preHit) {
        seenCadArcKeys.add(
          buildCadArcCanonicalKey(preHit.curve, preHit.concentricMate, preHit.sweepDeg, aspect)
        );
      }
    }
  }

  for (let i = 0; i < points.length; i++) {
    const manual = manualByVertex.get(i);
    if (manual) {
      // If a manual override already owns this ELBOW_ARC/elbow vertex near a CAD arc, mark that arc used
      if (
        manual.fittingType === 'ELBOW_ARC' &&
        (curvePrimitives.length > 0 || segments.length >= 4)
      ) {
        const probePt =
          manual.vertexIndex > 0 && curveBySeg.get(manual.vertexIndex - 1)?.apex
            ? curveBySeg.get(manual.vertexIndex - 1)!.apex!
            : points[i];
        const mHit = findNearestCadArcElbow(probePt, curvePrimitives, {
          aspectRatio: aspect,
          calibration,
          layers: resolvedLayers,
          layerRoles: resolvedLayerRoles,
          hiddenLayerIndices,
          maxDistIso: 0.04,
          vectorSegments: segments,
          vectorShapes,
        });
        if (mHit) {
          seenCadArcKeys.add(
            buildCadArcCanonicalKey(mHit.curve, mHit.concentricMate, mHit.sweepDeg, aspect)
          );
        }
      }
      autoEvents.push(manual);
      continue;
    }

    const pt = points[i];

    // Check explicit ELBOW_ARC segment curve ending at vertex i (covers 1-click CAD arcs & 3-pt arcs)
    const incomingCurve = i > 0 ? curveBySeg.get(i - 1) : undefined;
    if (incomingCurve?.kind === 'ELBOW_ARC' && i > 0) {
      const arcSol = incomingCurve.apex
        ? solveCircularArcFromThreePoints(points[i - 1], incomingCurve.apex, pt, aspect)
        : null;
      const deg =
        incomingCurve.angleDeg ??
        (arcSol && !arcSol.isCollinear ? Math.round(arcSol.sweepDeg) : 90);
      const rCl =
        incomingCurve.arcRadiusMm ??
        (arcSol && !arcSol.isCollinear && mmPerHeight && mmPerHeight > 0 && arcSol.radiusIso > 0
          ? Math.round(arcSol.radiusIso * mmPerHeight)
          : undefined);
      const preW = getEffectiveElbowWidthMm({
        shape: manualMeta?.shape ?? 'RECTANGULAR',
        widthMm: manualMeta?.widthMm,
        diameterMm: manualMeta?.diameterMm,
      });
      const rHeel =
        incomingCurve.heelRadiusMm ??
        (rCl && preW ? centerlineToHeelRadiusMm(rCl, preW) : undefined);
      const lenMm =
        incomingCurve.arcLengthMm ??
        (arcSol && !arcSol.isCollinear && mmPerHeight && mmPerHeight > 0
          ? Math.round(arcSol.arcLengthIso * mmPerHeight)
          : computeElbowArcLengthMm(rCl, deg));
      const heelLenMm =
        incomingCurve.heelArcLengthMm ?? computeElbowArcLengthMm(rHeel, deg);
      autoEvents.push({
        vertexIndex: i,
        segmentIndex: i - 1,
        fittingType: 'ELBOW_ARC',
        angleDeg: deg,
        arcRadiusMm: rCl,
        heelRadiusMm: rHeel,
        arcLengthMm: lenMm,
        heelArcLengthMm: heelLenMm,
        detectedFromCad: true,
      });
      continue;
    }

    // If vertex i is the entry endpoint of an outgoing ELBOW_ARC segment, the elbow belongs to i+1 (never double-count entry!)
    const outgoingCurve = i < points.length - 1 ? curveBySeg.get(i) : undefined;
    const isElbowArcEntry = outgoingCurve?.kind === 'ELBOW_ARC';

    // Check CAD Arc Elbow near interior vertex (or between prev and curr)
    if (i > 0 && i < points.length - 1 && !isElbowArcEntry) {
      const preEffectiveW = getEffectiveElbowWidthMm({
        shape: manualMeta?.shape ?? 'RECTANGULAR',
        widthMm: manualMeta?.widthMm,
        diameterMm: manualMeta?.diameterMm,
      });
      const arcHit = findNearestCadArcElbow(pt, curvePrimitives, {
        aspectRatio: aspect,
        calibration,
        layers: resolvedLayers,
        layerRoles: resolvedLayerRoles,
        hiddenLayerIndices,
        maxDistIso: 0.032,
        ductWidthMm: preEffectiveW,
        radiusRef: manualMeta?.elbowRadiusMode,
        vectorSegments: segments,
        vectorShapes,
      });
      if (arcHit) {
        const arcKey = buildCadArcCanonicalKey(
          arcHit.curve,
          arcHit.concentricMate,
          arcHit.sweepDeg,
          aspect
        );
        if (seenCadArcKeys.has(arcKey)) {
          // Same CAD arc was already registered on an adjacent vertex/segment — never double-count!
          continue;
        }
        seenCadArcKeys.add(arcKey);
        arcHitsByVertex.set(i, arcHit);
        autoEvents.push({
          vertexIndex: i,
          fittingType: 'ELBOW_ARC',
          angleDeg: arcHit.sweepDeg,
          arcRadiusMm: arcHit.radiusMm,
          heelRadiusMm: arcHit.heelRadiusMm,
          arcLengthMm: arcHit.arcLengthMm,
          heelArcLengthMm: arcHit.heelArcLengthMm,
          detectedFromCad: true,
        });
        continue;
      }

      if (offsetConsumed.has(i) || collapsedBendVertices.has(i)) {
        continue;
      }

      const ang = turnAngles[i];
      const absAng = Math.abs(ang);

      // An entry vertex leading directly into an outgoing ELBOW_ARC curve segment must NEVER emit a second miter elbow
      if (isElbowArcEntry) {
        // Still allow branch tee detection below, never emit chord-angle elbow at tangent entry
      } else {
        // Check for Z/S-Offset across vertex i and i+1 (tight jog length guard so real 30°/45°/60° runs retain their elbows)
        if (i + 1 < points.length - 1 && !curveBySeg.has(i) && !curveBySeg.has(i + 1)) {
          const nextAng = turnAngles[i + 1];
          const absNext = Math.abs(nextAng);
          const jogIso = isotropicDistance(points[i], points[i + 1], aspect);
          const prevLegIso = i > 0 ? isotropicDistance(points[i - 1], points[i], aspect) : 0;
          const nextLegIso = i + 2 < points.length ? isotropicDistance(points[i + 1], points[i + 2], aspect) : 0;
          const minAdjLegIso =
            prevLegIso > 1e-6 && nextLegIso > 1e-6
              ? Math.min(prevLegIso, nextLegIso)
              : Math.max(prevLegIso, nextLegIso);
          const avgDegRaw = (absAng + absNext) * 0.5;
          const depthIso = jogIso * Math.sin((avgDegRaw * Math.PI) / 180);
          const preOffW = getEffectiveElbowWidthMm({
            shape: manualMeta?.shape ?? 'RECTANGULAR',
            widthMm: manualMeta?.widthMm,
            diameterMm: manualMeta?.diameterMm,
          });
          const maxCalDepthIso =
            mmPerHeight && mmPerHeight > 0 && preOffW && preOffW > 0
              ? Math.max((preOffW / mmPerHeight) * 1.9, 0.036)
              : 0.058;
          if (
            ang * nextAng < 0 &&
            absAng >= 20 &&
            absAng <= 72 &&
            absNext >= 20 &&
            absNext <= 72 &&
            Math.abs(absAng - absNext) <= 12 &&
            jogIso <= 0.058 &&
            depthIso <= maxCalDepthIso &&
            (minAdjLegIso <= 1e-6 || jogIso <= minAdjLegIso * 0.68)
          ) {
            const avgDeg = Math.round(avgDegRaw);
            const offsetDepthMm =
              mmPerHeight && mmPerHeight > 0 ? Math.round(depthIso * mmPerHeight) : undefined;
            offsetConsumed.add(i + 1);
            autoEvents.push({
              vertexIndex: i,
              fittingType: 'OFFSET',
              angleDeg: avgDeg,
              offsetDepthMm,
              detectedFromCad: true,
            });
            continue;
          }
        }

        // Collapse short-chord same-direction tessellated facets of ONE elbow (prevents 2–3 sub-chords from registering >1 elbow)
        const incomingIsTransition =
          incomingCurve?.kind === 'REDUCER' || incomingCurve?.kind === 'OFFSET';
        const outgoingIsTransition =
          outgoingCurve?.kind === 'REDUCER' || outgoingCurve?.kind === 'OFFSET';
        if (!incomingIsTransition && !outgoingIsTransition) {
          if (absAng >= 6 && absAng <= 58 && i + 1 < points.length - 1) {
            const chordIso = isotropicDistance(points[i], points[i + 1], aspect);
            const chordNextCurve = curveBySeg.get(i + 1);
            const nextAng = turnAngles[i + 1];
            const absNext = Math.abs(nextAng);
            if (
              chordIso <= 0.032 &&
              !manualByVertex.has(i + 1) &&
              !chordNextCurve &&
              ang * nextAng > 0 &&
              absNext >= 6 &&
              absNext <= 58 &&
              absAng + absNext <= 150
            ) {
              let totalTurn = absAng + absNext;
              let lastIdx = i + 1;
              while (lastIdx + 1 < points.length - 1) {
                const stepDist = isotropicDistance(points[lastIdx], points[lastIdx + 1], aspect);
                const nextStepCurve = curveBySeg.get(lastIdx + 1);
                const stepAng = turnAngles[lastIdx + 1];
                const absStep = Math.abs(stepAng);
                if (
                  stepDist <= 0.032 &&
                  !manualByVertex.has(lastIdx + 1) &&
                  !nextStepCurve &&
                  ang * stepAng > 0 &&
                  absStep >= 6 &&
                  absStep <= 58 &&
                  totalTurn + absStep <= 150
                ) {
                  totalTurn += absStep;
                  lastIdx++;
                } else {
                  break;
                }
              }
              if (totalTurn >= 12) {
                const mergedType = classifyElbowFittingTypeFromAngleDeg(totalTurn);
                if (mergedType) {
                  for (let k = i + 1; k <= lastIdx; k++) {
                    collapsedBendVertices.add(k);
                  }
                  autoEvents.push({
                    vertexIndex: i,
                    fittingType: mergedType,
                    angleDeg: Math.round(totalTurn * 10) / 10,
                    detectedFromCad: false,
                  });
                  continue;
                }
              }
            }
          }

          const elbowType = classifyElbowFittingTypeFromAngleDeg(absAng);
          if (elbowType) {
            autoEvents.push({
              vertexIndex: i,
              fittingType: elbowType,
              angleDeg: Math.round(absAng * 10) / 10,
              detectedFromCad: false,
            });
          }
        }
      }
    }

    // Check for perpendicular CAD branch lines touching pt (potential Tee / Connection)
    if (segments.length > 0 && points.length >= 2) {
      const refPrev = i > 0 ? points[i - 1] : points[i];
      const refNext = i < points.length - 1 ? points[i + 1] : points[i];
      const rdx = (refNext.x - refPrev.x) * aspect;
      const rdy = refNext.y - refPrev.y;
      const rLen = Math.hypot(rdx, rdy);
      if (rLen > 1e-6) {
        const ux = rdx / rLen;
        const uy = rdy / rLen;
        const localSegs = spatialIndex
          ? spatialIndex.querySegmentsNear(pt, 0.025, 0.025)
          : segments;
        let perpTouchCount = 0;
        for (let sIdx = 0; sIdx < localSegs.length; sIdx++) {
          const seg = localSegs[sIdx];
          if (hiddenLayerIndices && seg.layerIndex !== undefined && hiddenLayerIndices.has(seg.layerIndex)) {
            continue;
          }
          const d1 = isotropicDistance(pt, seg.p1, aspect);
          const d2 = isotropicDistance(pt, seg.p2, aspect);
          if (Math.min(d1, d2) > 0.014) continue;
          const sdx = (seg.p2.x - seg.p1.x) * aspect;
          const sdy = seg.p2.y - seg.p1.y;
          const sLen = Math.hypot(sdx, sdy);
          if (sLen < 0.004) continue;
          const dot = Math.abs((sdx / sLen) * ux + (sdy / sLen) * uy);
          if (dot <= 0.35) {
            perpTouchCount++;
            if (perpTouchCount >= 2) break;
          }
        }
        if (perpTouchCount >= 2) {
          branchHintVertices.push(i);
        }
      }
    }
  }

  // 2. Auto-detect Duct Size & HVAC System from CAD Text Annotations & Double-Wall Width
  let detectedSizeTag: ReturnType<typeof parseDuctSizeTag> = null;
  let sourceTag: string | undefined;
  let bestTagDist = 0.055;

  if (textAnnotations.length > 0 && points.length > 0) {
    for (let i = 0; i < textAnnotations.length; i++) {
      const a = textAnnotations[i];
      const parsed = parseDuctSizeTag(a.text);
      if (!parsed) continue;
      for (let p = 0; p < points.length; p++) {
        const d = isotropicDistance(points[p], { x: a.x, y: a.y }, aspect);
        if (d < bestTagDist) {
          bestTagDist = d;
          detectedSizeTag = parsed;
          sourceTag = a.text;
        }
      }
      // Also check segment midpoints
      for (let p = 0; p < points.length - 1; p++) {
        const mid = {
          x: (points[p].x + points[p + 1].x) * 0.5,
          y: (points[p].y + points[p + 1].y) * 0.5,
        };
        const d = isotropicDistance(mid, { x: a.x, y: a.y }, aspect);
        if (d < bestTagDist) {
          bestTagDist = d;
          detectedSizeTag = parsed;
          sourceTag = a.text;
        }
      }
    }
  }

  let detectedSystem: HvacSystemCategory = manualMeta?.system ?? 'SUPPLY';
  let inferredWidthMm: number | undefined;
  if (points.length > 0 && segments.length > 0) {
    const probe =
      points.length >= 2
        ? { x: (points[0].x + points[1].x) * 0.5, y: (points[0].y + points[1].y) * 0.5 }
        : points[0];
    const cl = detectVectorDuctCenterline(segments, probe, {
      aspectRatio: aspect,
      hiddenLayerIndices,
      spatialIndex,
      maxSearchIso: 0.04,
    });
    if (cl) {
      if (cl.layerIndex !== undefined && !manualMeta?.system) {
        const lName = layerByIndex.get(cl.layerIndex)?.name ?? '';
        const sys = classifyHvacLayerSystem(lName);
        if (sys !== 'OTHER') detectedSystem = sys;
      }
      if (mmPerHeight && mmPerHeight > 0 && cl.widthNormIso > 0) {
        const rawW = Math.round((cl.widthNormIso * mmPerHeight) / 25) * 25;
        if (rawW >= 100 && rawW <= 3000) {
          inferredWidthMm = rawW;
        }
      }
    }
  }

  const shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    manualMeta?.shape ??
    (detectedSizeTag?.shape === 'ROUND' ? 'ROUND' : 'RECTANGULAR');

  const widthMm =
    manualMeta?.widthMm ??
    (detectedSizeTag?.shape === 'RECTANGULAR' ? detectedSizeTag.widthMm : inferredWidthMm);
  const heightMm =
    manualMeta?.heightMm ??
    (detectedSizeTag?.shape === 'RECTANGULAR' ? detectedSizeTag.heightMm : undefined);
  const diameterMm =
    manualMeta?.diameterMm ??
    (detectedSizeTag?.shape === 'ROUND' ? detectedSizeTag.widthMm : undefined);

  const effectiveWForHeel = getEffectiveElbowWidthMm({
    shape,
    widthMm,
    diameterMm,
  });

  // Backfill heelRadiusMm / arcRadiusMm / arcLengthMm on ELBOW_ARC events when resolved duct width is available
  for (let idx = 0; idx < autoEvents.length; idx++) {
    const ev = autoEvents[idx];
    if (ev.fittingType === 'ELBOW_ARC') {
      const nextRCl =
        ev.arcRadiusMm ??
        (ev.heelRadiusMm && effectiveWForHeel
          ? heelToCenterlineRadiusMm(ev.heelRadiusMm, effectiveWForHeel)
          : undefined);
      const nextRHeel =
        ev.heelRadiusMm ??
        (nextRCl && effectiveWForHeel
          ? centerlineToHeelRadiusMm(nextRCl, effectiveWForHeel)
          : undefined);
      const segCurve = curveBySeg.get(ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1));
      const deg = ev.angleDeg ?? segCurve?.angleDeg ?? 90;
      const nextArcLenMm =
        ev.arcLengthMm ??
        segCurve?.arcLengthMm ??
        computeElbowArcLengthMm(nextRCl, deg);
      const nextHeelArcLenMm =
        ev.heelArcLengthMm ??
        segCurve?.heelArcLengthMm ??
        computeElbowArcLengthMm(nextRHeel, deg);
      autoEvents[idx] = {
        ...ev,
        ...(nextRCl ? { arcRadiusMm: nextRCl } : {}),
        ...(nextRHeel ? { heelRadiusMm: nextRHeel } : {}),
        ...(nextArcLenMm ? { arcLengthMm: nextArcLenMm } : {}),
        ...(nextHeelArcLenMm ? { heelArcLengthMm: nextHeelArcLenMm } : {}),
      };
    }
  }

  // 3. Calculate total centerline length (with ELBOW_ARC circular lengths) & GI sheet metal area (with REDUCER frustums)

  let totalIso = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const curve = curveBySeg.get(i);
    if (curve?.kind === 'ELBOW_ARC' && curve.apex) {
      totalIso += solveCircularArcFromThreePoints(points[i], curve.apex, points[i + 1], aspect).arcLengthIso;
    } else {
      totalIso += isotropicDistance(points[i], points[i + 1], aspect);
    }
  }
  const netLengthDisplay =
    unitPerHeight && unitPerHeight > 0 ? totalIso * unitPerHeight : 0;

  const sectionsRes = resolveRunSectionsWithElevations(
    points,
    {
      shape,
      widthMm,
      heightMm,
      diameterMm,
      elevationMm: manualMeta?.elevationMm,
      elevationRef: manualMeta?.elevationRef,
      cfm: manualMeta?.cfm,
      segmentCurves,
      events: autoEvents,
      segments: manualMeta?.segments,
    },
    calibration,
    aspect
  );

  const netLengthMeters = sectionsRes.totalLengthMeters;
  const surfaceAreaSqM = sectionsRes.totalSurfaceAreaSqM;

  let maxSideMm = 0;
  if (shape === 'ROUND' && diameterMm && diameterMm > 0) {
    maxSideMm = diameterMm;
  } else if (widthMm && widthMm > 0) {
    const h = heightMm && heightMm > 0 ? heightMm : widthMm;
    maxSideMm = Math.max(widthMm, h);
  }
  const baseGauge = getSmacnaGaugeLabel(maxSideMm);
  const resolvedGaugeLabel =
    sectionsRes.sections.length > 0
      ? summarizeMixedDuctGaugeLabel(sectionsRes.sections, baseGauge)
      : baseGauge;

  return {
    autoEvents,
    branchHintVertices,
    arcHitsByVertex,
    suggestedSize: {
      widthMm,
      heightMm,
      diameterMm,
      shape,
      system: detectedSystem,
      sourceTag,
    },
    netLengthMeters,
    netLengthDisplay,
    surfaceAreaSqM,
    gaugeLabel: resolvedGaugeLabel,
    sections: sectionsRes.sections,
  };
}

export function classifyElbowFittingTypeFromAngleDeg(
  absDeg: number
): 'ELBOW_30' | 'ELBOW_45' | 'ELBOW_60' | 'ELBOW_90' | null {
  if (!Number.isFinite(absDeg)) return null;
  if (absDeg >= 70 && absDeg <= 150) return 'ELBOW_90';
  if (absDeg >= 52.5 && absDeg < 70) return 'ELBOW_60';
  if (absDeg >= 37.5 && absDeg < 52.5) return 'ELBOW_45';
  if (absDeg >= 12 && absDeg < 37.5) return 'ELBOW_30';
  return null;
}

const CANONICAL_ELBOW_DEGREES = [30, 45, 60, 90] as const;

export function resolveCanonicalOrExactElbowDeg(
  fittingType: DuctVertexFittingType,
  angleDeg?: number
): number {
  if (angleDeg !== undefined && Number.isFinite(angleDeg) && angleDeg > 0) {
    const rounded = Math.round(angleDeg + 1e-4);
    for (const cDeg of CANONICAL_ELBOW_DEGREES) {
      if (Math.abs(rounded - cDeg) <= 2) return cDeg;
    }
    return rounded;
  }
  switch (fittingType) {
    case 'ELBOW_30':
      return 30;
    case 'ELBOW_45':
      return 45;
    case 'ELBOW_60':
      return 60;
    case 'ELBOW_90':
    case 'ELBOW_ARC':
    default:
      return 90;
  }
}

export function groupElbowEventsByDisplayDegree(
  events: Array<Pick<DuctVertexEvent, 'fittingType' | 'angleDeg'>> | undefined
): {
  arcCount: number;
  arcDegrees: number[];
  byDegree: Array<{ deg: number; count: number }>;
  totalElbows: number;
} {
  let arcCount = 0;
  const arcDegSet = new Set<number>();
  const degreeCounts = new Map<number, number>();
  for (const ev of events ?? []) {
    if (ev.fittingType === 'ELBOW_ARC') {
      arcCount++;
      arcDegSet.add(resolveCanonicalOrExactElbowDeg(ev.fittingType, ev.angleDeg));
      continue;
    }
    if (
      ev.fittingType === 'ELBOW_90' ||
      ev.fittingType === 'ELBOW_60' ||
      ev.fittingType === 'ELBOW_45' ||
      ev.fittingType === 'ELBOW_30'
    ) {
      const deg = resolveCanonicalOrExactElbowDeg(ev.fittingType, ev.angleDeg);
      degreeCounts.set(deg, (degreeCounts.get(deg) ?? 0) + 1);
    }
  }
  const byDegree = Array.from(degreeCounts.entries())
    .sort((a, b) => b[0] - a[0])
    .map(([deg, count]) => ({ deg, count }));
  const totalElbows = arcCount + byDegree.reduce((s, r) => s + r.count, 0);
  return {
    arcCount,
    arcDegrees: Array.from(arcDegSet).sort((a, b) => b - a),
    byDegree,
    totalElbows,
  };
}

export function summarizeDuctVertexEvents(events: DuctVertexEvent[]): {
  elbows90: number;
  elbows60: number;
  elbows45: number;
  elbows30: number;
  elbowsArc: number;
  offsets: number;
  connections: number;
  reducers: number;
  dampers: number;
  diffusers: number;
  vavUnits: number;
  endCaps: number;
} {
  let elbows90 = 0;
  let elbows60 = 0;
  let elbows45 = 0;
  let elbows30 = 0;
  let elbowsArc = 0;
  let offsets = 0;
  let connections = 0;
  let reducers = 0;
  let dampers = 0;
  let diffusers = 0;
  let vavUnits = 0;
  let endCaps = 0;
  for (const e of events) {
    switch (e.fittingType) {
      case 'ELBOW_90':
        elbows90++;
        break;
      case 'ELBOW_60':
        elbows60++;
        break;
      case 'ELBOW_45':
        elbows45++;
        break;
      case 'ELBOW_30':
        elbows30++;
        break;
      case 'ELBOW_ARC':
        elbowsArc++;
        break;
      case 'OFFSET':
        offsets++;
        break;
      case 'TEE_CONNECTION':
        connections++;
        break;
      case 'REDUCER':
        reducers++;
        break;
      case 'DAMPER':
        dampers++;
        break;
      case 'DIFFUSER':
        diffusers++;
        break;
      case 'VAV_EQUIPMENT':
        vavUnits++;
        break;
      case 'END_CAP':
        endCaps++;
        break;
      default:
        break;
    }
  }
  return {
    elbows90,
    elbows60,
    elbows45,
    elbows30,
    elbowsArc,
    offsets,
    connections,
    reducers,
    dampers,
    diffusers,
    vavUnits,
    endCaps,
  };
}

export function getDuctFittingEventShortLabel(
  ev: DuctVertexEvent,
  language: AppLanguage,
  elbowRadiusMode: DuctElbowRadiusRef = 'CENTERLINE',
  dimUnit: DuctDimUnit = 'mm',
  contextMeta?: {
    shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    defaultElbowRadiusMm?: number;
  }
): string {
  const ar = language === 'ar';
  const unitTag = ar ? (dimUnit === 'cm' ? 'سم' : 'مم') : dimUnit;
  const elTag =
    ev.downstreamElevationMm !== undefined
      ? ` ΔEL${formatMmForUnit(ev.downstreamElevationMm, dimUnit)}`
      : '';
  if (contextMeta) {
    const resolved = resolveDuctVertexFittingDisplayNameAndInfo({
      event: ev,
      baseMeta: {
        shape: contextMeta.shape ?? 'RECTANGULAR',
        widthMm: contextMeta.widthMm,
        heightMm: contextMeta.heightMm,
        diameterMm: contextMeta.diameterMm,
        elbowRadiusMode,
        defaultElbowRadiusMm: contextMeta.defaultElbowRadiusMm,
      },
      language,
      dimUnit,
    });
    if (resolved.displayName && resolved.displayInfo) {
      return `${resolved.displayName} · ${resolved.displayInfo}`;
    }
    if (resolved.displayName) return resolved.displayName;
    if (resolved.displayInfo) return resolved.displayInfo;
  }
  switch (ev.fittingType) {
    case 'ELBOW_90':
      return (ar
        ? `كوع ${ev.angleDeg ?? 90}°`
        : `${ev.angleDeg ?? 90}° Elbow`) + elTag;
    case 'ELBOW_60':
      return (ar
        ? `كوع ${ev.angleDeg ?? 60}°`
        : `${ev.angleDeg ?? 60}° Elbow`) + elTag;
    case 'ELBOW_45':
      return (ar
        ? `كوع ${ev.angleDeg ?? 45}°`
        : `${ev.angleDeg ?? 45}° Elbow`) + elTag;
    case 'ELBOW_30':
      return (ar
        ? `كوع ${ev.angleDeg ?? 30}°`
        : `${ev.angleDeg ?? 30}° Elbow`) + elTag;
    case 'ELBOW_ARC': {
      const effHeelR = ev.heelRadiusMm ?? ev.arcRadiusMm;
      const clLenMm =
        ev.arcLengthMm ?? computeElbowArcLengthMm(ev.arcRadiusMm, ev.angleDeg);
      const heelLenMm =
        (ev.heelRadiusMm && ev.heelArcLengthMm ? ev.heelArcLengthMm : undefined) ??
        computeElbowArcLengthMm(effHeelR, ev.angleDeg);
      const rParts: string[] = [];
      if (ev.arcRadiusMm) rParts.push(`R${formatMmForUnit(ev.arcRadiusMm, dimUnit)}`);
      if (effHeelR && effHeelR !== ev.arcRadiusMm) {
        rParts.push(`RH${formatMmForUnit(effHeelR, dimUnit)}`);
      } else if (effHeelR && !ev.arcRadiusMm) {
        rParts.push(`RH${formatMmForUnit(effHeelR, dimUnit)}`);
      }
      const radiusSuffix = rParts.length > 0 ? ` ${rParts.join(' · ')}` : '';
      const lParts: string[] = [];
      if (clLenMm) {
        lParts.push(
          ar
            ? `قوس ${formatMmForUnit(clLenMm, dimUnit)}${unitTag}`
            : `L${formatMmForUnit(clLenMm, dimUnit)}${unitTag}`
        );
      }
      if (heelLenMm && heelLenMm !== clLenMm) {
        lParts.push(`Heel L${formatMmForUnit(heelLenMm, dimUnit)}${unitTag}`);
      } else if (heelLenMm && !clLenMm) {
        lParts.push(`Heel L${formatMmForUnit(heelLenMm, dimUnit)}${unitTag}`);
      }
      const lenSuffix = lParts.length > 0 ? ` ${lParts.join(' · ')}` : '';
      return (ar
        ? `كوع آرك ${ev.angleDeg ?? 90}°${lenSuffix}${radiusSuffix}`
        : `Arc ${ev.angleDeg ?? 90}°${lenSuffix}${radiusSuffix}`) + elTag;
    }
    case 'OFFSET': {
      const dirName =
        ev.offsetDirection === 'DROP'
          ? ar
            ? 'أوفست نزول ↓'
            : 'Offset Down ↓'
          : ev.offsetDirection === 'RISE'
            ? ar
              ? 'أوفست صعود ↑'
              : 'Offset Up ↑'
            : ev.offsetDirection === 'LATERAL'
              ? ar
                ? 'أوفست جانبي ↔'
                : 'Lateral Offset ↔'
              : ar
                ? 'أوفست'
                : 'Offset';
      return (
        `${dirName}${ev.offsetDepthMm ? ` ${formatMmForUnit(ev.offsetDepthMm, dimUnit)}${unitTag}` : ''}`
      ) + elTag;
    }
    case 'TEE_CONNECTION':
      return (ar
        ? `كونيكشن${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`
        : `Conn${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`) + elTag;
    case 'REDUCER': {
      const alignTag =
        ev.reducerAlignment === 'FLAT_TOP'
          ? ' FOT'
          : ev.reducerAlignment === 'FLAT_BOTTOM'
            ? ' FOB'
            : '';
      return (ar
        ? `نقّاص${ev.connectionSize ? ` →${ev.connectionSize}` : ''}${alignTag}`
        : `Reducer${ev.connectionSize ? ` →${ev.connectionSize}` : ''}${alignTag}`) + elTag;
    }
    case 'DAMPER':
      return (ar ? 'دنبر' : 'Damper') + elTag;
    case 'DIFFUSER':
      return (ar
        ? `ديفيوزر${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`
        : `Diffuser${ev.connectionSize ? ` (${ev.connectionSize})` : ''}`) + elTag;
    case 'VAV_EQUIPMENT':
      return (ar
        ? `وحدة${ev.connectionSize ? ` ${ev.connectionSize}` : ' VAV/FCU'}`
        : `Unit${ev.connectionSize ? ` ${ev.connectionSize}` : ' VAV/FCU'}`) + elTag;
    case 'END_CAP':
      return (ar ? 'طبة نهاية' : 'End Cap') + elTag;
    case 'NONE':
      return elTag.trim();
    default:
      return elTag.trim();
  }
}

export function buildSmartDuctMeasurementLabel(
  meta: DuctRunMetadata,
  language: AppLanguage,
  lengthMeters?: number
): string {
  const ar = language === 'ar';
  const sysNames: Record<HvacSystemCategory, string> = ar
    ? {
        SUPPLY: 'تغذية',
        RETURN: 'راجع',
        EXHAUST: 'عادي/سحب',
        FRESH: 'هواء نقي',
        FLEX: 'فلكسبل',
        MAIN_DUCT: 'رئيسي',
        OTHER: 'دكت',
      }
    : {
        SUPPLY: 'Supply',
        RETURN: 'Return',
        EXHAUST: 'Exhaust',
        FRESH: 'Fresh',
        FLEX: 'Flex',
        MAIN_DUCT: 'Main',
        OTHER: 'Duct',
      };

  const primaryTitle =
    meta.mainLineName?.trim() || sysNames[meta.system] || (ar ? 'دكت' : 'Duct');
  const parts: string[] = [primaryTitle];

  const baseSizeText =
    meta.shape === 'ROUND' && meta.diameterMm
      ? `Ø${meta.diameterMm}`
      : meta.widthMm && meta.heightMm
        ? `${meta.widthMm}×${meta.heightMm}`
        : meta.widthMm
          ? `${meta.widthMm}mm`
          : '—';

  if (meta.segments && meta.segments.length > 0) {
    const maxSegIdx = Math.max(...meta.segments.map((s) => s.segmentIndex), 0);
    const segByIdx = new Map(meta.segments.map((s) => [s.segmentIndex, s]));
    const secPreviews: Array<{ sizeText: string }> = [];
    for (let i = 0; i <= maxSegIdx; i++) {
      const ov = segByIdx.get(i);
      const effShape = ov?.shape ?? meta.shape;
      let st = baseSizeText;
      if (ov && (ov.shape || ov.widthMm || ov.heightMm || ov.diameterMm)) {
        if ((effShape === 'ROUND' || effShape === 'FLEX') && (ov.diameterMm || ov.widthMm)) {
          st = `Ø${ov.diameterMm ?? ov.widthMm}`;
        } else if (ov.widthMm) {
          const h = ov.heightMm ?? (meta.shape === 'RECTANGULAR' ? meta.heightMm : undefined) ?? ov.widthMm;
          st = `${ov.widthMm}×${h}`;
        } else if (effShape === 'RECTANGULAR' && meta.widthMm) {
          st = `${meta.widthMm}×${ov.heightMm ?? meta.heightMm ?? meta.widthMm}`;
        }
      }
      secPreviews.push({ sizeText: st });
    }
    const mixedSize = summarizeMixedDuctSizeLabel(secPreviews, baseSizeText);
    if (mixedSize !== '—') {
      parts.push(mixedSize);
    }
  } else if (baseSizeText !== '—') {
    parts.push(baseSizeText);
  }

  if (meta.elevationMm) {
    parts.push(ar ? `ارتفاع ${meta.elevationMm}` : `H:${meta.elevationMm}`);
  }

  const c = summarizeDuctVertexEvents(meta.events);
  const elbowGrouped = groupElbowEventsByDisplayDegree(meta.events);
  const totalElbows = elbowGrouped.totalElbows;
  if (elbowGrouped.arcCount > 0) {
    const customArcTag =
      elbowGrouped.arcDegrees.length === 1 && elbowGrouped.arcDegrees[0] !== 90
        ? ` ${elbowGrouped.arcDegrees[0]}°`
        : '';
    parts.push(
      ar
        ? `${elbowGrouped.arcCount} كوع آرك${customArcTag}`
        : `${elbowGrouped.arcCount} Arc${customArcTag}`
    );
  }
  for (const { deg, count } of elbowGrouped.byDegree) {
    parts.push(ar ? `${count} كوع ${deg}°` : `${count} Elbow ${deg}°`);
  }
  if (totalElbows === 0 && c.offsets === 0 && c.connections === 0 && lengthMeters) {
    parts.push(`${lengthMeters.toFixed(1)}m`);
  }
  if (c.offsets > 0) {
    parts.push(ar ? `${c.offsets} أوفست` : `${c.offsets} Offset`);
  }
  if (c.connections > 0) {
    parts.push(ar ? `${c.connections} كونيكشن` : `${c.connections} Conn`);
  }
  if (c.reducers > 0) {
    parts.push(ar ? `${c.reducers} نقّاص` : `${c.reducers} Red`);
  }
  if (c.dampers > 0) {
    parts.push(ar ? `${c.dampers} دنبر` : `${c.dampers} Damper`);
  }
  if (c.diffusers > 0) {
    parts.push(ar ? `${c.diffusers} ديفيوزر` : `${c.diffusers} Diff`);
  }
  if (c.vavUnits > 0) {
    parts.push(ar ? `${c.vavUnits} وحدة` : `${c.vavUnits} Unit`);
  }

  if (meta.notes?.trim()) {
    parts.push(meta.notes.trim());
  }

  return parts.join(' · ');
}

export interface QuantitiesCsvSegmentRowInput {
  segmentIndex: number;
  name?: string;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  cfm?: number;
  lengthMeters: number;
  giAreaSqM: number;
  gaugeLabel?: string;
  source?: string;
  info?: string;
}

export function buildQuantitiesDuctCsvSection(
  items: Array<{ label: string; points?: NormalizedPoint[]; ductMeta?: DuctRunMetadata }>,
  computeMeters: (idx: number) => number,
  language: AppLanguage,
  computeGiAreaSqM?: (idx: number) => number,
  getSegments?: (idx: number) => QuantitiesCsvSegmentRowInput[],
  dimUnit: DuctDimUnit = 'mm'
): string {
  const ductItems = items.filter((m) => m.ductMeta);
  if (ductItems.length === 0) return '';
  const rows: string[] = [];
  rows.push('');
  rows.push(
    language === 'ar'
      ? '=== مسارات الدكت المقاسة يدوياً ==='
      : '=== SMART POINT-TO-POINT DUCT RUNS ==='
  );
  rows.push(
    'Run Label,System,Shape,Width (mm),Height/Dia (mm),Elevation (mm),Length (m),GI Area (m2),Elbows 90°,Elbows 60°,Elbows 45°,Elbows 30°,Arc Elbows,Offsets,Connections,Reducers,Dampers,Diffusers,VAV/FCU,Notes'
  );
  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  items.forEach((item, idx) => {
    const dm = item.ductMeta;
    if (!dm) return;
    const lenM = computeMeters(idx);
    let computedArea = computeGiAreaSqM ? computeGiAreaSqM(idx) : 0;
    if (computedArea <= 0) {
      const perimM =
        dm.shape === 'ROUND' && dm.diameterMm
          ? (Math.PI * dm.diameterMm) / 1000
          : dm.widthMm
            ? (2 * (dm.widthMm + (dm.heightMm || dm.widthMm))) / 1000
            : 0;
      computedArea = lenM > 0 && perimM > 0 ? lenM * perimM : 0;
    }
    const areaSqM = computedArea > 0 ? computedArea.toFixed(2) : '';
    const c = summarizeDuctVertexEvents(dm.events);
    const mainTitle = dm.mainLineName?.trim()
      ? `${dm.mainLineName.trim()} (${item.label})`
      : item.label;
    rows.push(
      [
        esc(mainTitle),
        dm.system,
        dm.shape,
        dm.widthMm ?? '',
        dm.shape === 'ROUND' ? (dm.diameterMm ?? '') : (dm.heightMm ?? ''),
        dm.elevationMm ?? '',
        lenM > 0 ? lenM.toFixed(2) : '',
        areaSqM,
        c.elbows90,
        c.elbows60,
        c.elbows45,
        c.elbows30,
        c.elbowsArc,
        c.offsets,
        c.connections,
        c.reducers,
        c.dampers,
        c.diffusers,
        c.vavUnits,
        esc(dm.notes ?? ''),
      ].join(',')
    );

    const segRows = getSegments ? getSegments(idx) : [];
    const segCount = segRows.length > 0 ? segRows.length : Math.max(0, (item.points?.length ?? 0) - 1);
    if (segRows.length > 0 && (segRows.length > 1 || segRows.some((s) => s.name || s.info || s.source))) {
      for (const sec of segRows) {
        const segNoteParts: string[] = [];
        if (sec.gaugeLabel && sec.gaugeLabel !== '—') segNoteParts.push(sec.gaugeLabel);
        if (sec.cfm) segNoteParts.push(`${sec.cfm} CFM`);
        if (sec.source) segNoteParts.push(sec.source);
        if (sec.info) segNoteParts.push(sec.info);
        rows.push(
          [
            esc(`  -> S${sec.segmentIndex + 1}${sec.name ? `: ${sec.name}` : ''}`),
            dm.system,
            sec.shape,
            sec.shape === 'RECTANGULAR' ? (sec.widthMm ?? '') : '',
            sec.shape === 'RECTANGULAR' ? (sec.heightMm ?? '') : (sec.diameterMm ?? ''),
            sec.elevationMm ?? '',
            sec.lengthMeters > 0 ? sec.lengthMeters.toFixed(2) : '',
            sec.giAreaSqM > 0 ? sec.giAreaSqM.toFixed(2) : '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            esc(segNoteParts.join(' | ')),
          ].join(',')
        );
      }
    } else if (segCount > 1 && dm.segments && dm.segments.length > 0) {
      for (const spec of dm.segments) {
        const curve = dm.segmentCurves?.find((sc) => sc.segmentIndex === spec.segmentIndex);
        const resolvedSeg = resolveDuctSegmentDisplayNameAndInfo({
          segmentIndex: spec.segmentIndex,
          spec,
          curve,
          language,
          dimUnit,
        });
        const segDisplayTitle =
          spec.name?.trim() || (resolvedSeg.isAutoName ? resolvedSeg.displayName : '');
        const segDisplayInfo = resolvedSeg.displayInfo;
        rows.push(
          [
            esc(`  -> S${spec.segmentIndex + 1}${segDisplayTitle ? `: ${segDisplayTitle}` : ''}`),
            dm.system,
            spec.shape ?? dm.shape,
            spec.widthMm ?? '',
            (spec.shape ?? dm.shape) === 'ROUND' ? (spec.diameterMm ?? '') : (spec.heightMm ?? ''),
            spec.elevationMm ?? '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            esc([spec.cfm ? `${spec.cfm} CFM` : '', spec.source ?? '', segDisplayInfo].filter(Boolean).join(' | ')),
          ].join(',')
        );
      }
    }

    const sortedEvents = [...(dm.events ?? [])]
      .filter(
        (ev) =>
          ev.fittingType !== 'NONE' ||
          Boolean(ev.note?.trim()) ||
          ev.downstreamElevationMm !== undefined ||
          ev.downstreamCfm !== undefined
      )
      .sort((a, b) => a.vertexIndex - b.vertexIndex);

    for (const ev of sortedEvents) {
      const segIdxForEv = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
      const matchingSegRow = segRows.find((s) => s.segmentIndex === segIdxForEv);
      const resolvedEv = resolveDuctVertexFittingDisplayNameAndInfo({
        event: ev,
        section: matchingSegRow
          ? {
              shape: matchingSegRow.shape,
              widthMm: matchingSegRow.widthMm,
              heightMm: matchingSegRow.heightMm,
              diameterMm: matchingSegRow.diameterMm,
              totalLengthMeters: matchingSegRow.lengthMeters,
            }
          : undefined,
        baseMeta: dm,
        language,
        dimUnit,
      });
      const evDetail =
        resolvedEv.displayName && resolvedEv.autoInfo
          ? `${resolvedEv.displayName} · ${resolvedEv.autoInfo}`
          : getDuctFittingEventShortLabel(ev, language, dm.elbowRadiusMode, dimUnit, dm);
      const extraNoteParts = [
        evDetail,
        ev.downstreamElevationMm !== undefined ? `ΔEL:${ev.downstreamElevationMm}mm` : '',
        ev.downstreamCfm !== undefined && ev.downstreamCfm > 0 ? `${ev.downstreamCfm} CFM` : '',
        ev.note?.trim() ?? '',
      ].filter(Boolean);
      rows.push(
        [
          esc(`  -> P${ev.vertexIndex + 1}: ${ev.fittingType}`),
          dm.system,
          '',
          ev.endWidthMm ?? '',
          ev.endDiameterMm ?? ev.endHeightMm ?? '',
          ev.downstreamElevationMm ?? '',
          ev.arcLengthMm ? (ev.arcLengthMm / 1000).toFixed(2) : '',
          '',
          ev.fittingType === 'ELBOW_90' ? 1 : '',
          ev.fittingType === 'ELBOW_60' ? 1 : '',
          ev.fittingType === 'ELBOW_45' ? 1 : '',
          ev.fittingType === 'ELBOW_30' ? 1 : '',
          ev.fittingType === 'ELBOW_ARC' ? 1 : '',
          ev.fittingType === 'OFFSET' ? 1 : '',
          ev.fittingType === 'TEE_CONNECTION' ? 1 : '',
          ev.fittingType === 'REDUCER' ? 1 : '',
          ev.fittingType === 'DAMPER' ? 1 : '',
          ev.fittingType === 'DIFFUSER' ? 1 : '',
          ev.fittingType === 'VAV_EQUIPMENT' ? 1 : '',
          esc(extraNoteParts.join(' | ')),
        ].join(',')
      );
    }
  });
  return rows.join('\r\n');
}

/**
 * Aligns & enhances an existing traced duct run against CAD geometry (centerlines + CAD ARC elbows):
 * - Snaps slightly crooked vertices cleanly onto detected double-wall duct centerlines,
 * - Converts bent corners resting near CAD `ARC` primitives into true curved `ELBOW_ARC` segments
 *   with entry/apex/exit points, centerline + heel radii, and total elbow arc lengths.
 */
export function refineDuctRunWithCadGeometry(input: {
  points: NormalizedPoint[];
  segmentCurves?: DuctSegmentCurve[];
  events?: DuctVertexEvent[];
  segments: PdfVectorSegment[];
  vectorShapes?: CadDetectedShape[];
  curvePrimitives?: CadCurvePrimitive[];
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  calibration?: PageCalibration;
  aspectRatio: number;
  ductWidthMm?: number;
  radiusRef?: DuctElbowRadiusRef;
}): {
  points: NormalizedPoint[];
  segmentCurves: DuctSegmentCurve[];
  events: DuctVertexEvent[];
  snappedVerticesCount: number;
  detectedArcsCount: number;
  inferredWidthMm?: number;
} {
  const {
    points,
    segmentCurves = [],
    events = [],
    segments,
    vectorShapes,
    curvePrimitives = [],
    layers,
    layerRoles,
    hiddenLayerIndices,
    spatialIndex,
    calibration,
    aspectRatio,
    ductWidthMm,
    radiusRef = 'CENTERLINE',
  } = input;

  if (points.length < 2) {
    return {
      points: points.map((p) => ({ ...p })),
      segmentCurves: [...segmentCurves],
      events: [...events],
      snappedVerticesCount: 0,
      detectedArcsCount: 0,
    };
  }

  const resolvedLayers = layers ?? getActiveDuctLayersContext();
  const resolvedLayerRoles = layerRoles ?? getActiveProjectLayerRolesContext();
  const aspect = Math.max(0.1, aspectRatio || 1);
  const mmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const curveByInSeg = new Map<number, DuctSegmentCurve>();
  for (const c of segmentCurves) curveByInSeg.set(c.segmentIndex, c);
  const eventByVertex = new Map<number, DuctVertexEvent>();
  for (const ev of events) eventByVertex.set(ev.vertexIndex, ev);

  const outPts: NormalizedPoint[] = [];
  const outCurves: DuctSegmentCurve[] = [];
  const outEventsMap = new Map<number, DuctVertexEvent>();

  let snappedVerticesCount = 0;
  let detectedArcsCount = 0;
  let inferredWidthMm: number | undefined;
  let workingWidthMm = ductWidthMm;

  const resolveSnappedCenterlinePt = (pt: NormalizedPoint): NormalizedPoint => {
    if (segments.length === 0) return pt;
    const cl = detectVectorDuctCenterline(segments, pt, {
      aspectRatio: aspect,
      layers: resolvedLayers,
      layerRoles: resolvedLayerRoles,
      ductLayersOnly: true,
      hiddenLayerIndices,
      spatialIndex,
      maxSearchIso: 0.045,
    });
    if (!cl) return pt;
    if (!inferredWidthMm && mmPerHeight && mmPerHeight > 0 && cl.widthNormIso > 0) {
      const estW = Math.round((cl.widthNormIso * mmPerHeight) / 25) * 25;
      if (estW >= 100 && estW <= 3000) {
        inferredWidthMm = estW;
        if (!workingWidthMm) workingWidthMm = estW;
      }
    }
    const moveIso = isotropicDistance(pt, cl.snappedPoint, aspect);
    if (moveIso > 0.0004 && moveIso <= 0.018) {
      snappedVerticesCount++;
      return cl.snappedPoint;
    }
    return pt;
  };

  for (let i = 0; i < points.length; i++) {
    const rawPt = points[i];
    const inCurve = i > 0 ? curveByInSeg.get(i - 1) : undefined;
    const outCurve = curveByInSeg.get(i);
    const ev = eventByVertex.get(i);

    const touchesArcCurve =
      inCurve?.kind === 'ELBOW_ARC' || outCurve?.kind === 'ELBOW_ARC';

    // Convert corner bends near a CAD/PDF ARC elbow (that aren't already an explicit ELBOW_ARC curve) into a full curved arc
    if (
      i > 0 &&
      i < points.length - 1 &&
      !touchesArcCurve &&
      (curvePrimitives.length > 0 || segments.length >= 4)
    ) {
      const arcHit = findNearestCadArcElbow(rawPt, curvePrimitives, {
        aspectRatio: aspect,
        calibration,
        layers: resolvedLayers,
        layerRoles: resolvedLayerRoles,
        hiddenLayerIndices,
        maxDistIso: 0.028,
        ductWidthMm: workingWidthMm,
        radiusRef,
        vectorSegments: segments,
        vectorShapes,
      });
      if (arcHit && !inferredWidthMm && arcHit.inferredWidthMm) {
        inferredWidthMm = arcHit.inferredWidthMm;
        if (!workingWidthMm) workingWidthMm = arcHit.inferredWidthMm;
      }
      if (arcHit && arcHit.arcSamples.length >= 2) {
        const prevAnchor = outPts[outPts.length - 1] ?? points[i - 1];
        const dStart = isotropicDistance(prevAnchor, arcHit.startPoint, aspect);
        const dEnd = isotropicDistance(prevAnchor, arcHit.endPoint, aspect);
        const nearEnd = dStart <= dEnd ? arcHit.startPoint : arcHit.endPoint;
        const farEnd = dStart <= dEnd ? arcHit.endPoint : arcHit.startPoint;
        const chordIso = isotropicDistance(nearEnd, farEnd, aspect);
        if (chordIso > 0.002) {
          const skipNear =
            outPts.length > 0 &&
            isotropicDistance(outPts[outPts.length - 1], nearEnd, aspect) <= 0.003;
          const entryIdx = skipNear ? outPts.length - 1 : outPts.length;
          if (!skipNear) {
            outPts.push({ ...nearEnd });
          }
          const exitIdx = entryIdx + 1;
          outPts.push({ ...farEnd });
          outCurves.push({
            segmentIndex: entryIdx,
            kind: 'ELBOW_ARC',
            apex: { ...arcHit.snapPoint },
            angleDeg: arcHit.sweepDeg,
            arcRadiusMm: arcHit.radiusMm,
            heelRadiusMm: arcHit.heelRadiusMm,
            arcLengthMm: arcHit.arcLengthMm,
            heelArcLengthMm: arcHit.heelArcLengthMm,
          });
          outEventsMap.set(exitIdx, {
            vertexIndex: exitIdx,
            segmentIndex: entryIdx,
            fittingType: 'ELBOW_ARC',
            angleDeg: arcHit.sweepDeg,
            arcRadiusMm: arcHit.radiusMm,
            heelRadiusMm: arcHit.heelRadiusMm,
            arcLengthMm: arcHit.arcLengthMm,
            heelArcLengthMm: arcHit.heelArcLengthMm,
            detectedFromCad: true,
          });
          snappedVerticesCount++;
          detectedArcsCount++;
          continue;
        }
      }
    }

    const alignedPt = touchesArcCurve ? { ...rawPt } : resolveSnappedCenterlinePt(rawPt);
    const outIdx = outPts.length;
    outPts.push(alignedPt);

    if (inCurve && outIdx > 0) {
      const segIdx = outIdx - 1;
      if (inCurve.kind === 'ELBOW_ARC' && inCurve.apex) {
        const sol = solveCircularArcFromThreePoints(
          outPts[outIdx - 1],
          inCurve.apex,
          alignedPt,
          aspect
        );
        const deg =
          inCurve.angleDeg ?? (!sol.isCollinear ? Math.round(sol.sweepDeg) : 90);
        const rCl =
          inCurve.arcRadiusMm ??
          (!sol.isCollinear && mmPerHeight && mmPerHeight > 0 && sol.radiusIso > 0
            ? Math.round(sol.radiusIso * mmPerHeight)
            : undefined);
        const rHeel =
          inCurve.heelRadiusMm ??
          (rCl && workingWidthMm ? centerlineToHeelRadiusMm(rCl, workingWidthMm) : undefined);
        const arcLenMm =
          inCurve.arcLengthMm ??
          (!sol.isCollinear && mmPerHeight && mmPerHeight > 0
            ? Math.round(sol.arcLengthIso * mmPerHeight)
            : computeElbowArcLengthMm(rCl, deg));
        const heelLenMm =
          inCurve.heelArcLengthMm ?? computeElbowArcLengthMm(rHeel, deg);
        outCurves.push({
          ...inCurve,
          segmentIndex: segIdx,
          angleDeg: deg,
          arcRadiusMm: rCl,
          heelRadiusMm: rHeel,
          arcLengthMm: arcLenMm,
          heelArcLengthMm: heelLenMm,
        });
      } else {
        outCurves.push({ ...inCurve, segmentIndex: segIdx });
      }
    }

    if (ev && ev.fittingType !== 'NONE') {
      outEventsMap.set(outIdx, {
        ...ev,
        vertexIndex: outIdx,
        segmentIndex: ev.segmentIndex !== undefined && outIdx > 0 ? outIdx - 1 : ev.segmentIndex,
      });
    }
  }

  return {
    points: outPts,
    segmentCurves: outCurves,
    events: Array.from(outEventsMap.values()),
    snappedVerticesCount,
    detectedArcsCount,
    ...(inferredWidthMm ? { inferredWidthMm } : {}),
  };
}
