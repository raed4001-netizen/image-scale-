import {
  AppLanguage,
  CadCurvePrimitive,
  CadLayerInfo,
  ClearanceAxisOrientation,
  ClearanceLaserMode,
  ClearanceStatus,
  ClearanceSurfaceKind,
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
} from './geometry';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';

export interface ClearanceObstacleEdge {
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  kind: ClearanceSurfaceKind;
  label?: string;
  layerIndex?: number;
  ductItemId?: string;
  ductSegmentIndex?: number;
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
  edges: ClearanceObstacleEdge[];
  polygon: NormalizedPoint[];
  bounds: DuctOuterCasingBounds;
}

export interface LockedClearanceSource {
  kind: ClearanceSurfaceKind;
  label?: string;
  ductItemId?: string;
  edges: ClearanceObstacleEdge[];
  anchorHint?: NormalizedPoint;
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
  directionTag?: 'N' | 'S' | 'E' | 'W' | 'PERP' | 'PICK';
  gapIso: number;
  trueGapMm?: number;
  formattedText: string;
}

export interface ClearanceProbeResult {
  mode: ClearanceLaserMode;
  probePoint: NormalizedPoint;
  insideDuctId?: string;
  primarySpan: ClearanceSpanCandidate | null;
  crossSpans: ClearanceSpanCandidate[];
  highlightedDuctOuterEdges?: ClearanceObstacleEdge[];
}

export interface ResolveClearanceProbeInput {
  cursorNorm: NormalizedPoint;
  mode: ClearanceLaserMode;
  lockedSource?: LockedClearanceSource | null;
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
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

export function classifyCadLayerSurfaceKind(layerName?: string): ClearanceSurfaceKind {
  if (!layerName) return 'CAD_WALL';
  const clean = layerName.trim().toLowerCase();
  if (!clean) return 'CAD_WALL';
  if (
    /(?:^|[^a-z0-9])(wall|arch|struc|struct|col|column|beam|slab|part|partition|curtain|mullion|core|grid|a-wall|s-col|s-wall)(?:$|[^a-z0-9])/i.test(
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

/**
 * Extracts calibrated outer-casing edges and interior polygons for all saved ducts on a page
 * so clearance rays measure from true duct outer walls (including reducers & curved elbows).
 */
export function buildDuctOuterCasingProfiles(
  savedDucts: MeasurementItem[],
  calibration: PageCalibration | undefined,
  pageWidthPx: number,
  pageHeightPx: number
): DuctOuterCasingProfile[] {
  const W = Math.max(1, pageWidthPx || 1000);
  const H = Math.max(1, pageHeightPx || 1000);
  const aspect = W / H;
  const profiles: DuctOuterCasingProfile[] = [];

  for (const item of savedDucts) {
    if (!item.ductMeta || item.points.length < 2) continue;
    const dm = item.ductMeta;
    const label = dm.mainLineName?.trim() || item.label?.trim() || 'Duct';
    const resolved = resolveRunSectionsWithElevations(item.points, dm, calibration, aspect);
    const segWidths = resolved.sections.map((s) =>
      s.shape === 'ROUND' || s.shape === 'FLEX'
        ? s.diameterMm ?? s.widthMm
        : s.widthMm ?? s.diameterMm
    );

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

    const edges: ClearanceObstacleEdge[] = [];
    const polygon: NormalizedPoint[] = [];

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
      // End caps so longitudinal rays also hit true duct end faces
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
        edges,
        polygon,
        bounds: { minX, minY, maxX, maxY },
      });
    }
  }

  return profiles;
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

/**
 * Returns true if a raw CAD edge belongs to `insideDuct`'s own wall lines or centerline
 * so outward clearance rays don't misfire against the CAD lines that generated the duct itself.
 */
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
  if (!doesProfileIntersectBounds(
    insideDuct,
    Math.min(edge.p1.x, edge.p2.x) - padX,
    Math.min(edge.p1.y, edge.p2.y) - padIso,
    Math.max(edge.p1.x, edge.p2.x) + padX,
    Math.max(edge.p1.y, edge.p2.y) + padIso
  )) {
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

  // Check CAD double-wall line aligned along any duct casing edge or centerline segment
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

function sampleCurvePrimitivesNear(
  primitives: CadCurvePrimitive[] | undefined,
  origin: NormalizedPoint,
  maxRayIso: number,
  aspect: number,
  hiddenLayerIndices: ReadonlySet<number> | undefined,
  layersByIndex: Map<number, CadLayerInfo>
): ClearanceObstacleEdge[] {
  if (!primitives || primitives.length === 0) return [];
  const out: ClearanceObstacleEdge[] = [];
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
    const cx = prim.cx * aspect;
    const cy = prim.cy;
    const rxIso = prim.rx * aspect;
    const ryIso = prim.ry;
    const maxR = Math.max(rxIso, ryIso);
    if (Math.hypot(cx - ox, cy - oy) > maxRayIso + maxR + 0.02) {
      continue;
    }
    const layerName =
      prim.layerIndex !== undefined ? layersByIndex.get(prim.layerIndex)?.name : undefined;
    const kind = classifyCadLayerSurfaceKind(layerName);

    if (prim.kind === 'CIRCLE') {
      const steps = 20;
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
          out.push({ p1: prev, p2: pt, kind, label: layerName, layerIndex: prim.layerIndex });
        }
        prev = pt;
      }
    } else if (prim.kind === 'ARC') {
      const steps = 14;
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
          out.push({ p1: prev, p2: pt, kind, label: layerName, layerIndex: prim.layerIndex });
        }
        prev = pt;
      }
    }
  }
  return out;
}

function queryLocalObstacleEdges(params: {
  origin: NormalizedPoint;
  maxRayIso: number;
  aspect: number;
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  spatialIndex?: SpatialIndexLike;
  hiddenLayerIndices?: ReadonlySet<number>;
  layersByIndex: Map<number, CadLayerInfo>;
  ductProfiles: DuctOuterCasingProfile[];
}): ClearanceObstacleEdge[] {
  const {
    origin,
    maxRayIso,
    aspect,
    vectorSegments,
    curvePrimitives,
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

  const edges: ClearanceObstacleEdge[] = [];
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
    edges.push({
      p1: seg.p1,
      p2: seg.p2,
      kind: classifyCadLayerSurfaceKind(layerName),
      label: layerName,
      layerIndex: seg.layerIndex,
    });
  }

  if (curvePrimitives && curvePrimitives.length > 0) {
    const curveEdges = sampleCurvePrimitivesNear(
      curvePrimitives,
      origin,
      maxRayIso,
      aspect,
      hiddenLayerIndices,
      layersByIndex
    );
    for (const ce of curveEdges) edges.push(ce);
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

  return edges;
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

  // Sample entire ray bounding strip in a single getImageData call instead of 1x1 readbacks per step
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
  };
}

/**
 * Picks a Duct outer face or CAD line under the cursor so PICK_SOURCE mode can lock onto it
 * and sweep-measure true clearances to surrounding walls or equipment.
 */
export function findClearanceSourceAtPoint(params: {
  cursorNorm: NormalizedPoint;
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  spatialIndex?: SpatialIndexLike;
  hiddenLayerIndices?: ReadonlySet<number>;
  layers?: CadLayerInfo[];
  savedDucts: MeasurementItem[];
  precomputedDuctProfiles?: DuctOuterCasingProfile[];
  calibration?: PageCalibration;
  pageWidthPx: number;
  pageHeightPx: number;
  tolerancePx?: number;
}): LockedClearanceSource | null {
  const {
    cursorNorm,
    vectorSegments,
    curvePrimitives,
    spatialIndex,
    hiddenLayerIndices,
    layers,
    savedDucts,
    precomputedDuctProfiles,
    calibration,
    pageWidthPx,
    pageHeightPx,
    tolerancePx = 18,
  } = params;

  const aspect = Math.max(0.05, pageWidthPx / Math.max(1, pageHeightPx));
  const tolIso = Math.max(0.005, tolerancePx / Math.max(1, pageHeightPx));
  const ductProfiles =
    precomputedDuctProfiles ??
    buildDuctOuterCasingProfiles(savedDucts, calibration, pageWidthPx, pageHeightPx);

  // Priority 1: Check saved ducts (either cursor inside duct casing OR near outer face)
  const tolX = tolIso / aspect;
  let bestDuct: { profile: DuctOuterCasingProfile; distIso: number } | null = null;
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
    if (dp.polygon.length >= 3 && isPointInPolygonNorm(cursorNorm, dp.polygon)) {
      return {
        kind: 'DUCT_OUTER',
        label: dp.label,
        ductItemId: dp.item.id,
        edges: dp.edges,
        anchorHint: cursorNorm,
      };
    }
    for (const edge of dp.edges) {
      const proj = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
      if (proj.distIso <= tolIso && (!bestDuct || proj.distIso < bestDuct.distIso)) {
        bestDuct = { profile: dp, distIso: proj.distIso };
      }
    }
  }
  if (bestDuct) {
    return {
      kind: 'DUCT_OUTER',
      label: bestDuct.profile.label,
      ductItemId: bestDuct.profile.item.id,
      edges: bestDuct.profile.edges,
      anchorHint: cursorNorm,
    };
  }

  // Priority 2: Nearest visible CAD vector line or curve edge
  const layersByIndex = new Map<number, CadLayerInfo>();
  if (layers) {
    for (const l of layers) layersByIndex.set(l.index, l);
  }
  const localEdges = queryLocalObstacleEdges({
    origin: cursorNorm,
    maxRayIso: tolIso * 2.2,
    aspect,
    vectorSegments,
    curvePrimitives,
    spatialIndex,
    hiddenLayerIndices,
    layersByIndex,
    ductProfiles: [],
  });

  let bestEdge: { edge: ClearanceObstacleEdge; distIso: number; proj: NormalizedPoint } | null =
    null;
  for (const edge of localEdges) {
    const p = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
    if (p.distIso <= tolIso && (!bestEdge || p.distIso < bestEdge.distIso)) {
      bestEdge = { edge, distIso: p.distIso, proj: p.point };
    }
  }
  if (bestEdge) {
    return {
      kind: bestEdge.edge.kind,
      label: bestEdge.edge.label,
      edges: [bestEdge.edge],
      anchorHint: bestEdge.proj,
    };
  }

  return null;
}

/**
 * Resolves live laser-snap clearances at the pointer in <1-2ms using the spatial grid,
 * calibrated duct outer casings, adaptive wall normals, and raster fallback.
 */
export function resolveClearanceProbe(input: ResolveClearanceProbeInput): ClearanceProbeResult {
  const {
    cursorNorm,
    mode,
    lockedSource,
    vectorSegments,
    curvePrimitives,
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

  const useRasterFallback = vectorSegments.length === 0 && (curvePrimitives?.length ?? 0) === 0;

  // Mode: PICK_SOURCE when source surface is locked
  if (mode === 'PICK_SOURCE' && lockedSource && lockedSource.edges.length > 0) {
    const localEdges = queryLocalObstacleEdges({
      origin: cursorNorm,
      maxRayIso: 0.06,
      aspect,
      vectorSegments,
      curvePrimitives,
      spatialIndex,
      hiddenLayerIndices,
      layersByIndex,
      ductProfiles,
    }).filter((e) => !lockedSource.ductItemId || e.ductItemId !== lockedSource.ductItemId);

    // Find hovered target edge under cursor (or fall back to cursor position itself)
    let hoveredTargetEdge: {
      edge: ClearanceObstacleEdge;
      point: NormalizedPoint;
      distIso: number;
    } | null = null;
    const snapTolIso = Math.max(0.012, 22 / H);
    for (const edge of localEdges) {
      const p = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
      if (
        p.distIso <= snapTolIso &&
        (!hoveredTargetEdge || p.distIso < hoveredTargetEdge.distIso)
      ) {
        hoveredTargetEdge = { edge, point: p.point, distIso: p.distIso };
      }
    }

    const targetPt = hoveredTargetEdge ? hoveredTargetEdge.point : cursorNorm;
    let bestSourceProj: { point: NormalizedPoint; distIso: number } | null = null;
    for (const srcEdge of lockedSource.edges) {
      const p = projectPointOnSegmentIso(targetPt, srcEdge.p1, srcEdge.p2, aspect);
      if (!bestSourceProj || p.distIso < bestSourceProj.distIso) {
        bestSourceProj = { point: p.point, distIso: p.distIso };
      }
    }

    if (bestSourceProj && bestSourceProj.distIso > minTIso) {
      let finalTargetPt = targetPt;
      if (hoveredTargetEdge) {
        // Re-project from the source anchor onto the target edge so nearly-parallel walls get true perpendicular shortest line
        const reProj = projectPointOnSegmentIso(
          bestSourceProj.point,
          hoveredTargetEdge.edge.p1,
          hoveredTargetEdge.edge.p2,
          aspect
        );
        if (isotropicDistance(reProj.point, targetPt, aspect) <= 0.12) {
          finalTargetPt = reProj.point;
          let refinedSource: { point: NormalizedPoint; distIso: number } | null = null;
          for (const srcEdge of lockedSource.edges) {
            const sp = projectPointOnSegmentIso(finalTargetPt, srcEdge.p1, srcEdge.p2, aspect);
            if (!refinedSource || sp.distIso < refinedSource.distIso) {
              refinedSource = { point: sp.point, distIso: sp.distIso };
            }
          }
          if (refinedSource) bestSourceProj = refinedSource;
        }
      }

      const dx = (finalTargetPt.x - bestSourceProj.point.x) * aspect;
      const dy = finalTargetPt.y - bestSourceProj.point.y;
      const angAbs = Math.abs(Math.atan2(dy, dx));
      const orientation: ClearanceAxisOrientation =
        angAbs < 0.06 || Math.abs(angAbs - Math.PI) < 0.06
          ? 'H'
          : Math.abs(angAbs - Math.PI / 2) < 0.06
            ? 'V'
            : 'PERP';

      const span = makeSpanCandidate({
        id: 'pick-span',
        p1: bestSourceProj.point,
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
      });
      return {
        mode,
        probePoint: finalTargetPt,
        primarySpan: span,
        crossSpans: [span],
        highlightedDuctOuterEdges:
          lockedSource.kind === 'DUCT_OUTER' ? lockedSource.edges : undefined,
      };
    }
  }

  // Detect if cursor is inside a calibrated saved duct casing (AABB pre-check)
  let insideDuct: DuctOuterCasingProfile | null = null;
  for (const dp of ductProfiles) {
    if (!doesProfileIntersectBounds(dp, cursorNorm.x, cursorNorm.y, cursorNorm.x, cursorNorm.y)) {
      continue;
    }
    if (dp.polygon.length >= 3 && isPointInPolygonNorm(cursorNorm, dp.polygon)) {
      insideDuct = dp;
      break;
    }
  }

  const localEdges = queryLocalObstacleEdges({
    origin: cursorNorm,
    maxRayIso,
    aspect,
    vectorSegments,
    curvePrimitives,
    spatialIndex,
    hiddenLayerIndices,
    layersByIndex,
    ductProfiles,
  });

  // Inside a saved duct: cast rays outward from the duct's outer casing walls, filtering own CAD lines!
  if (insideDuct) {
    const extObstacleEdges = localEdges.filter(
      (ed) => !isEdgeOwnedByDuctCasing(ed, insideDuct!, aspect)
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

    // Find nearest outer wall projection & normal for perpendicular outward casting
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
      // Find where ray from cursor exits the duct's own casing polygon/edges
      const selfExit = castVectorRay(
        cursorNorm,
        dx,
        dy,
        insideDuct!.edges,
        aspect,
        0.18,
        1e-5
      );
      if (!selfExit) return null;
      // Nudge slightly outside casing to start external ray cleanly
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
        skipDuctId: insideDuct!.item.id,
        sourceCanvas,
        useRasterFallback,
      });
      if (!extHit) return null;
      return makeSpanCandidate({
        id: `duct-out-${tag}`,
        p1: selfExit.point,
        p2: extHit.point,
        sourceKind: 'DUCT_OUTER',
        targetKind: extHit.edge.kind,
        sourceLabel: insideDuct!.label,
        targetLabel: extHit.edge.label,
        fromDuctRunId: insideDuct!.item.id,
        toDuctRunId: extHit.edge.ductItemId,
        orientation,
        directionTag: tag,
        calibration,
        pageWidthPx: W,
        pageHeightPx: H,
        displayUnit,
        language,
      });
    };

    const crossSpans: ClearanceSpanCandidate[] = [];
    for (const d of cardinalDirs) {
      const span = castOutFromDuctAxis(d.dx, d.dy, d.orientation, d.tag);
      if (span) crossSpans.push(span);
    }

    // Also cast perpendicular to the duct wall normal (critical for angled/diagonal ducts!)
    const perpCandidates: ClearanceSpanCandidate[] = [];
    if (nearestWallProj) {
      const s1 = castOutFromDuctAxis(nearestWallProj.nx, nearestWallProj.ny, 'PERP', 'PERP');
      const s2 = castOutFromDuctAxis(-nearestWallProj.nx, -nearestWallProj.ny, 'PERP', 'PERP');
      if (s1) perpCandidates.push(s1);
      if (s2) perpCandidates.push(s2);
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
      const all = [...perpCandidates, ...crossSpans];
      if (all.length > 0) {
        all.sort((a, b) => {
          // Slight tie-breaker favoring H/V when within 1.5%
          const diff = a.gapIso - b.gapIso;
          if (Math.abs(diff) <= Math.min(a.gapIso, b.gapIso) * 0.015) {
            const aHv = a.orientation === 'H' || a.orientation === 'V' ? 0 : 1;
            const bHv = b.orientation === 'H' || b.orientation === 'V' ? 0 : 1;
            if (aHv !== bHv) return aHv - bHv;
          }
          return diff;
        });
        primarySpan = all[0];
      }
    }

    return {
      mode,
      probePoint: cursorNorm,
      insideDuctId: insideDuct.item.id,
      primarySpan,
      crossSpans,
      highlightedDuctOuterEdges: insideDuct.edges,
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
    };
  }

  // AUTO_PAIR mode: build opposing pairs (Horizontal W<->E, Vertical N<->S, plus Perpendicular to nearest angled edge)
  const pairCandidates: ClearanceSpanCandidate[] = [];

  if (hitW && hitE) {
    // Prefer DUCT_OUTER as sourceKind if one of the hits is a duct outer wall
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
      })
    );
  }

  if (hitN && hitS) {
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
      })
    );
  }

  // Adaptive nearest edge perpendicular pair (handles angled walls / 45-deg ducts)
  let nearestEdgeProj: { edge: ClearanceObstacleEdge; nx: number; ny: number; distIso: number } | null =
    null;
  const adaptiveRadiusIso = maxRayIso * 0.55;
  for (const edge of localEdges) {
    const p = projectPointOnSegmentIso(cursorNorm, edge.p1, edge.p2, aspect);
    if (p.distIso <= adaptiveRadiusIso && (!nearestEdgeProj || p.distIso < nearestEdgeProj.distIso)) {
      nearestEdgeProj = { edge, nx: p.nx, ny: p.ny, distIso: p.distIso };
    }
  }
  if (nearestEdgeProj) {
    const isNearHV =
      Math.abs(nearestEdgeProj.nx) < 0.035 || Math.abs(nearestEdgeProj.ny) < 0.035;
    if (!isNearHV) {
      const hitPos = castCombinedRay({
        origin: cursorNorm,
        dxIso: nearestEdgeProj.nx,
        dyIso: nearestEdgeProj.ny,
        edges: localEdges,
        aspect,
        maxRayIso,
        minTIso,
        sourceCanvas,
        useRasterFallback,
      });
      const hitNeg = castCombinedRay({
        origin: cursorNorm,
        dxIso: -nearestEdgeProj.nx,
        dyIso: -nearestEdgeProj.ny,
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
            id: 'pair-perp',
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
          })
        );
      }
    }
  }

  let primarySpan: ClearanceSpanCandidate | null = null;
  if (pairCandidates.length > 0) {
    pairCandidates.sort((a, b) => {
      const aHasDuct = a.sourceKind === 'DUCT_OUTER' || a.targetKind === 'DUCT_OUTER' ? 0 : 1;
      const bHasDuct = b.sourceKind === 'DUCT_OUTER' || b.targetKind === 'DUCT_OUTER' ? 0 : 1;
      const diff = a.gapIso - b.gapIso;
      if (Math.abs(diff) <= Math.min(a.gapIso, b.gapIso) * 0.015) {
        if (aHasDuct !== bHasDuct) return aHasDuct - bHasDuct;
        const aHv = a.orientation === 'H' || a.orientation === 'V' ? 0 : 1;
        const bHv = b.orientation === 'H' || b.orientation === 'V' ? 0 : 1;
        if (aHv !== bHv) return aHv - bHv;
      }
      return diff;
    });
    primarySpan = pairCandidates[0];
  } else if (crossSpans.length > 0) {
    // Single-wall fallback when one side is open beyond maxRayIso: surface shortest available ray
    const sortedSingle = [...crossSpans].sort((a, b) => {
      const aHasDuct = a.targetKind === 'DUCT_OUTER' ? 0 : 1;
      const bHasDuct = b.targetKind === 'DUCT_OUTER' ? 0 : 1;
      const diff = a.gapIso - b.gapIso;
      if (Math.abs(diff) <= Math.min(a.gapIso, b.gapIso) * 0.015 && aHasDuct !== bHasDuct) {
        return aHasDuct - bHasDuct;
      }
      return diff;
    });
    primarySpan = sortedSingle[0];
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
  };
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

export const DEFAULT_MIN_CLEARANCE_MM = 100;
export const DEFAULT_CLEARANCE_WARN_BUFFER_PCT = 20;
export const CLEARANCE_PRESET_LIMITS_MM = [50, 100, 150, 200] as const;

export interface ClearanceEvaluation {
  status: ClearanceStatus;
  minClearanceMm: number;
  warnLimitMm: number;
  trueGapMm?: number;
  deficitMm?: number;
  marginMm?: number;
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
  warnBufferPct = DEFAULT_CLEARANCE_WARN_BUFFER_PCT
): ClearanceEvaluation {
  const safeMin = normalizeMinClearanceMm(minClearanceMm);
  const safeBufPct =
    typeof warnBufferPct === 'number' && Number.isFinite(warnBufferPct) && warnBufferPct >= 0
      ? Math.min(100, warnBufferPct)
      : DEFAULT_CLEARANCE_WARN_BUFFER_PCT;
  const warnLimitMm = Math.round(safeMin * (1 + safeBufPct / 100));

  if (typeof trueGapMm !== 'number' || !Number.isFinite(trueGapMm) || trueGapMm < 0) {
    return {
      status: 'UNRATED',
      minClearanceMm: safeMin,
      warnLimitMm,
    };
  }

  const roundedGap = Math.round(trueGapMm);
  if (roundedGap < safeMin) {
    return {
      status: 'CLASH',
      minClearanceMm: safeMin,
      warnLimitMm,
      trueGapMm: roundedGap,
      deficitMm: safeMin - roundedGap,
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

