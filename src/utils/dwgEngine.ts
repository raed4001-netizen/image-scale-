import type {
  DwgArcAlignedTextEntity,
  DwgArcEntity,
  DwgAttdefEntity,
  DwgAttribEntity,
  DwgBlockRecordTableEntry,
  DwgCircleEntity,
  DwgDatabase,
  DwgDimensionEntity,
  DwgEllipseEntity,
  DwgEntity,
  DwgHatchEntity,
  DwgImageEntity,
  DwgInsertEntity,
  DwgLayerTableEntry,
  DwgLeaderEntity,
  DwgLineEntity,
  DwgLWPolylineEntity,
  DwgMLineEntity,
  DwgMTextEntity,
  DwgMultiLeaderEntity,
  DwgOle2FrameEntity,
  DwgPointEntity,
  DwgPolyline2dEntity,
  DwgPolyline3dEntity,
  DwgRayEntity,
  DwgSectionEntity,
  DwgSolidEntity,
  DwgSplineEntity,
  DwgTableEntity,
  DwgTextBase,
  DwgTextEntity,
  DwgToleranceEntity,
  DwgWipeoutEntity,
  DwgXlineEntity,
  LibreDwg as LibreDwgClass,
} from '@mlightcad/libredwg-web';
import { isDxfBuffer } from './fileDetection';
import {
  CadAutoScaleInfo,
  EngineLoadProgress,
  HdViewportTile,
  MeasurementUnit,
  PdfDimensionTextHint,
  PdfVectorSegment,
  RenderedPage,
} from '../types/scalemeter';
import {
  aciToDisplayHex,
  bridgePolygonHoles,
  bulgeToArcPoints,
  CadWorldBounds,
  cleanCadText,
  clipLineToBounds2D,
  computeRobustBoundsFromSamples,
  computeSegmentIntersectionsFast,
  decodeMLeaderRawColor,
  evaluateBSpline,
  generateHatchPatternSegments,
  getOcsBasis,
  interpolateCatmullRom,
  isPointInPolygon2D,
  mapInsUnitsToUnit,
  ocsAngleToWcsAngle,
  OcsBasis,
  ocsToWcs2D,
  Point2D,
  Point3D,
  rgbToDisplayHex,
  signedPolygonArea2D,
  transformPoint2D,
  triangulateSimplePolygon,
} from './cadGeometry';
import { SpatialGridIndex, ViewportRoiPlan } from './spatialIndex';
import {
  colorHexToRgbaBytes,
  renderDwgLinesWithWebGLOffscreen,
  transformCadHexForTheme,
} from './webglCadRenderer';

export interface DwgPolylinePrimitive {
  kind: 'POLYLINE';
  coords: number[]; // flat [x0, y0, x1, y1, ...] in CAD WCS
  closed: boolean;
  color: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DwgFillPrimitive {
  kind: 'FILL';
  coords: number[]; // flat triangle vertices [x0, y0, x1, y1, x2, y2, ...] in CAD WCS
  color: string;
  alpha?: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DwgCirclePrimitive {
  kind: 'CIRCLE' | 'ARC';
  cx: number;
  cy: number;
  r: number;
  startAngle: number;
  endAngle: number;
  color: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DwgTextPrimitive {
  kind: 'TEXT';
  x: number;
  y: number;
  text: string;
  height: number;
  rotation: number;
  color: string;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
}

export type DwgPrimitive =
  | DwgPolylinePrimitive
  | DwgFillPrimitive
  | DwgCirclePrimitive
  | DwgTextPrimitive;

export interface DwgScene {
  primitives: DwgPrimitive[];
  texts?: DwgTextPrimitive[];
  bounds: CadWorldBounds;
  paddedBounds: CadWorldBounds;
  aspectRatio: number;
  insUnitsCode: number;
  cadAutoScale: CadAutoScaleInfo | null;
  textHints: PdfDimensionTextHint[];
  vectorSegments: PdfVectorSegment[];
  intersections: { x: number; y: number }[];
  spatialIndex: SpatialGridIndex;
  gpuLineCoords: Float32Array;
  gpuLineColors: Uint8Array;
  gpuLineVertexCount: number;
  gpuFillCoords: Float32Array;
  gpuFillColors: Uint8Array;
  gpuFillVertexCount: number;
}

const DIM_REGEX = /(\d+(?:[.,]\d+)?)\s*(mm|cm|m|in|ft|مم|سم|م|بوصة|قدم)?/i;

let libreDwgPromise: Promise<LibreDwgClass> | null = null;
let cachedWasmPath = '/wasm';

export async function getLibreDwgInstance(wasmBasePath = '/wasm'): Promise<LibreDwgClass> {
  if (!libreDwgPromise || wasmBasePath !== cachedWasmPath) {
    cachedWasmPath = wasmBasePath;
    libreDwgPromise = import('@mlightcad/libredwg-web')
      .then(({ LibreDwg }) => LibreDwg.create(wasmBasePath))
      .catch((err) => {
        libreDwgPromise = null;
        throw err;
      });
  }
  return libreDwgPromise;
}

interface FlattenContext {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  rot: number;
  blockColorIndex?: number;
  blockTrueColor?: number;
  blockHasTrueColor?: boolean;
  blockColorName?: string;
  blockResolvedColor?: string;
  blockLayerName?: string;
  depth: number;
}

function composeTransform(
  parent: FlattenContext,
  localTx: number,
  localTy: number,
  localSx: number,
  localSy: number,
  localRot: number,
  blockColorIndex?: number,
  blockLayerName?: string,
  blockColorMeta?: {
    trueColor?: number;
    hasTrueColor?: boolean;
    colorName?: string;
    resolvedColor?: string;
  }
): FlattenContext {
  const origin = transformPoint2D(
    localTx,
    localTy,
    parent.tx,
    parent.ty,
    parent.sx,
    parent.sy,
    parent.rot
  );
  const inheritColor = blockColorIndex !== undefined && blockColorIndex !== 0;
  return {
    tx: origin.x,
    ty: origin.y,
    sx: parent.sx * localSx,
    sy: parent.sy * localSy,
    rot: parent.rot + localRot,
    blockColorIndex: inheritColor ? blockColorIndex : parent.blockColorIndex,
    blockTrueColor: inheritColor || blockColorMeta?.hasTrueColor
      ? blockColorMeta?.trueColor
      : parent.blockTrueColor,
    blockHasTrueColor: inheritColor || blockColorMeta?.hasTrueColor
      ? blockColorMeta?.hasTrueColor
      : parent.blockHasTrueColor,
    blockColorName: blockColorMeta?.colorName ?? parent.blockColorName,
    blockResolvedColor: blockColorMeta?.resolvedColor ?? parent.blockResolvedColor,
    blockLayerName: blockLayerName ?? parent.blockLayerName,
    depth: parent.depth + 1,
  };
}

function mapDimUnitFallback(unit: MeasurementUnit): MeasurementUnit {
  return unit;
}

function normalizeHandleFast(h: unknown): string {
  if (h === undefined || h === null) return '';
  const s = typeof h === 'string' ? h : String(h);
  const trimmed = s.trim();
  if (!trimmed) return '';
  let upper = trimmed.toUpperCase();
  if (upper.startsWith('0X')) upper = upper.slice(2);
  let start = 0;
  while (start < upper.length && upper.charCodeAt(start) === 48 /* '0' */) {
    start++;
  }
  return start >= upper.length ? '0' : start > 0 ? upper.slice(start) : upper;
}

/**
 * Packs CAD vector primitives into normalized [0..1] GPU line-pair & fill-triangle buffers
 * (Float32Array positions + Uint8Array RGBA colors) for single-draw-call WebGL rendering.
 */
export function packDwgSceneGpuBuffers(
  primitives: DwgPrimitive[],
  paddedBounds: CadWorldBounds,
  onProgress?: (packed: number, total: number) => void
): {
  gpuLineCoords: Float32Array;
  gpuLineColors: Uint8Array;
  gpuLineVertexCount: number;
  gpuFillCoords: Float32Array;
  gpuFillColors: Uint8Array;
  gpuFillVertexCount: number;
} {
  const pbW = Math.max(1e-9, paddedBounds.width);
  const pbH = Math.max(1e-9, paddedBounds.height);
  const pbMinX = paddedBounds.minX;
  const pbMaxY = paddedBounds.maxY;
  const invW = 1 / pbW;
  const invH = 1 / pbH;

  const veryDense = primitives.length > 80000;
  const dense = primitives.length > 15000;
  const circleSteps = veryDense ? 20 : dense ? 28 : 64;
  const arcSteps = veryDense ? 10 : dense ? 16 : 36;

  // Pass 1: count exact total line-pair & fill-triangle vertices to allocate exact typed buffers
  let totalVerts = 0;
  let totalFillVerts = 0;
  for (let i = 0; i < primitives.length; i++) {
    const prim = primitives[i];
    if (prim.kind === 'POLYLINE') {
      const nPts = prim.coords.length >> 1;
      if (nPts < 2) continue;
      const segs = prim.closed ? nPts : nPts - 1;
      totalVerts += segs * 2;
    } else if (prim.kind === 'FILL') {
      totalFillVerts += Math.floor(prim.coords.length / 6) * 3;
    } else if (prim.kind === 'CIRCLE') {
      totalVerts += circleSteps * 2;
    } else if (prim.kind === 'ARC') {
      totalVerts += arcSteps * 2;
    }
  }

  const gpuLineCoords = new Float32Array(totalVerts * 2);
  const gpuLineColors = new Uint8Array(totalVerts * 4);
  const gpuFillCoords = new Float32Array(totalFillVerts * 2);
  const gpuFillColors = new Uint8Array(totalFillVerts * 4);
  const colorCache = new Map<string, [number, number, number, number]>();

  const getColor = (hex: string): [number, number, number, number] => {
    let c = colorCache.get(hex);
    if (!c) {
      c = colorHexToRgbaBytes(hex);
      colorCache.set(hex, c);
    }
    return c;
  };

  let vIdx = 0;
  let fIdx = 0;
  const pushSeg = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rgba: [number, number, number, number]
  ) => {
    const pOff = vIdx * 2;
    gpuLineCoords[pOff] = x1;
    gpuLineCoords[pOff + 1] = y1;
    gpuLineCoords[pOff + 2] = x2;
    gpuLineCoords[pOff + 3] = y2;

    const cOff = vIdx * 4;
    gpuLineColors[cOff] = rgba[0];
    gpuLineColors[cOff + 1] = rgba[1];
    gpuLineColors[cOff + 2] = rgba[2];
    gpuLineColors[cOff + 3] = rgba[3];
    gpuLineColors[cOff + 4] = rgba[0];
    gpuLineColors[cOff + 5] = rgba[1];
    gpuLineColors[cOff + 6] = rgba[2];
    gpuLineColors[cOff + 7] = rgba[3];

    vIdx += 2;
  };

  const progressStep = primitives.length > 20000 ? Math.max(8000, Math.floor(primitives.length / 8)) : 0;

  for (let i = 0; i < primitives.length; i++) {
    if (progressStep > 0 && onProgress && i > 0 && i % progressStep === 0) {
      onProgress(i, primitives.length);
    }
    const prim = primitives[i];
    if (prim.kind === 'TEXT') continue;
    const rgba = getColor(prim.color);

    if (prim.kind === 'FILL') {
      const coords = prim.coords;
      const triCount = Math.floor(coords.length / 6);
      const alphaByte = Math.round(Math.max(0.08, Math.min(1, prim.alpha ?? 0.55)) * 255);
      for (let t = 0; t < triCount; t++) {
        const base = t * 6;
        const pOff = fIdx * 2;
        gpuFillCoords[pOff] = (coords[base] - pbMinX) * invW;
        gpuFillCoords[pOff + 1] = (pbMaxY - coords[base + 1]) * invH;
        gpuFillCoords[pOff + 2] = (coords[base + 2] - pbMinX) * invW;
        gpuFillCoords[pOff + 3] = (pbMaxY - coords[base + 3]) * invH;
        gpuFillCoords[pOff + 4] = (coords[base + 4] - pbMinX) * invW;
        gpuFillCoords[pOff + 5] = (pbMaxY - coords[base + 5]) * invH;

        const cOff = fIdx * 4;
        for (let k = 0; k < 3; k++) {
          const vk = cOff + k * 4;
          gpuFillColors[vk] = rgba[0];
          gpuFillColors[vk + 1] = rgba[1];
          gpuFillColors[vk + 2] = rgba[2];
          gpuFillColors[vk + 3] = alphaByte;
        }
        fIdx += 3;
      }
    } else if (prim.kind === 'POLYLINE') {
      const coords = prim.coords;
      const nPts = coords.length >> 1;
      if (nPts < 2) continue;
      const limit = prim.closed ? nPts : nPts - 1;
      for (let k = 0; k < limit; k++) {
        const nextK = (k + 1) % nPts;
        pushSeg(
          (coords[k * 2] - pbMinX) * invW,
          (pbMaxY - coords[k * 2 + 1]) * invH,
          (coords[nextK * 2] - pbMinX) * invW,
          (pbMaxY - coords[nextK * 2 + 1]) * invH,
          rgba
        );
      }
    } else if (prim.kind === 'CIRCLE') {
      let prevX = (prim.cx + prim.r - pbMinX) * invW;
      let prevY = (pbMaxY - prim.cy) * invH;
      for (let s = 1; s <= circleSteps; s++) {
        const ang = (s / circleSteps) * Math.PI * 2;
        const nx = (prim.cx + Math.cos(ang) * prim.r - pbMinX) * invW;
        const ny = (pbMaxY - (prim.cy + Math.sin(ang) * prim.r)) * invH;
        pushSeg(prevX, prevY, nx, ny, rgba);
        prevX = nx;
        prevY = ny;
      }
    } else if (prim.kind === 'ARC') {
      let prevX = (prim.cx + Math.cos(prim.startAngle) * prim.r - pbMinX) * invW;
      let prevY = (pbMaxY - (prim.cy + Math.sin(prim.startAngle) * prim.r)) * invH;
      const span = prim.endAngle - prim.startAngle;
      for (let s = 1; s <= arcSteps; s++) {
        const ang = prim.startAngle + (span * s) / arcSteps;
        const nx = (prim.cx + Math.cos(ang) * prim.r - pbMinX) * invW;
        const ny = (pbMaxY - (prim.cy + Math.sin(ang) * prim.r)) * invH;
        pushSeg(prevX, prevY, nx, ny, rgba);
        prevX = nx;
        prevY = ny;
      }
    }
  }

  return {
    gpuLineCoords,
    gpuLineColors,
    gpuLineVertexCount: vIdx,
    gpuFillCoords,
    gpuFillColors,
    gpuFillVertexCount: fIdx,
  };
}

/**
 * Pure converter from a parsed `DwgDatabase` object into a flattened, bounded,
 * GPU-packed & spatially indexed `DwgScene` ready for instant rendering and CAD snapping.
 */
export function buildDwgSceneFromDatabase(
  db: DwgDatabase,
  options?: {
    skipSpatialIndex?: boolean;
    fileSizeBytes?: number;
    onProgress?: (p: EngineLoadProgress) => void;
  }
): DwgScene {
  const normalizeHandle = normalizeHandleFast;
  const onProgress = options?.onProgress;
  const fileSizeBytes = options?.fileSizeBytes;
  onProgress?.({
    percent: 75,
    stage: 'FLATTENING_BLOCKS',
    metrics: { fileSizeBytes },
  });
  const lowerKeyCache = new Map<string, string>();
  const toLowerTrim = (raw: string): string => {
    let cached = lowerKeyCache.get(raw);
    if (cached === undefined) {
      cached = raw.trim().toLowerCase();
      if (lowerKeyCache.size < 4096) lowerKeyCache.set(raw, cached);
    }
    return cached;
  };

  const layerMap = new Map<string, DwgLayerTableEntry>();
  for (const layer of db.tables?.LAYER?.entries ?? []) {
    if (layer?.name) {
      layerMap.set(layer.name.trim().toLowerCase(), layer);
    }
  }

  const blockMap = new Map<string, DwgBlockRecordTableEntry>();
  const blockHandleMap = new Map<string, DwgBlockRecordTableEntry>();
  for (const blk of db.tables?.BLOCK_RECORD?.entries ?? []) {
    if (blk?.name) {
      const k = blk.name.trim().toLowerCase();
      const prev = blockMap.get(k);
      if (!prev || (blk.entities?.length ?? 0) > (prev.entities?.length ?? 0)) {
        blockMap.set(k, blk);
      }
    }
    const nh = normalizeHandle(blk?.handle);
    if (nh) {
      const prevH = blockHandleMap.get(nh);
      if (!prevH || (blk.entities?.length ?? 0) > (prevH.entities?.length ?? 0)) {
        blockHandleMap.set(nh, blk);
      }
    }
  }

  const primitives: DwgPrimitive[] = [];
  const rawTexts: DwgTextPrimitive[] = [];
  const deferredRays: { origin: Point2D; dir: Point2D; color: string; isRay: boolean }[] = [];
  const deferredPoints: { x: number; y: number; color: string }[] = [];

  // Incremental exact bounds + bounded quantile reservoir/stride sample (O(1) memory, zero sort stall)
  const SAMPLE_CAP = 8192;
  let totalRecordedPts = 0;
  let sampleStride = 1;
  let rawMinX = Infinity;
  let rawMaxX = -Infinity;
  let rawMinY = Infinity;
  let rawMaxY = -Infinity;
  const sampleXs: number[] = [];
  const sampleYs: number[] = [];

  const recordPoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < rawMinX) rawMinX = x;
    if (x > rawMaxX) rawMaxX = x;
    if (y < rawMinY) rawMinY = y;
    if (y > rawMaxY) rawMaxY = y;
    if (totalRecordedPts % sampleStride === 0) {
      if (sampleXs.length >= SAMPLE_CAP) {
        // Halve stored samples deterministically and double stride so coverage remains uniform across the whole drawing
        let writeIdx = 0;
        for (let i = 0; i < sampleXs.length; i += 2) {
          sampleXs[writeIdx] = sampleXs[i];
          sampleYs[writeIdx] = sampleYs[i];
          writeIdx++;
        }
        sampleXs.length = writeIdx;
        sampleYs.length = writeIdx;
        sampleStride *= 2;
      }
      sampleXs.push(x);
      sampleYs.push(y);
    }
    totalRecordedPts++;
  };

  let nextFlattenReportAt = 8000;

  const toWorldPt = (
    x: number,
    y: number,
    basis: OcsBasis,
    ctx: FlattenContext,
    z = 0
  ): Point2D => {
    const wcs = basis.isIdentity ? { x, y } : ocsToWcs2D(x, y, z, basis);
    return transformPoint2D(wcs.x, wcs.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
  };

  const pushTextPrimitive = (
    x: number,
    y: number,
    text: string,
    height: number,
    rotation: number,
    color: string,
    align?: CanvasTextAlign,
    baseline?: CanvasTextBaseline
  ) => {
    if (!text || !Number.isFinite(x) || !Number.isFinite(y)) return;
    recordPoint(x, y);
    const item: DwgTextPrimitive = {
      kind: 'TEXT',
      x,
      y,
      text,
      height: Math.max(1e-4, height),
      rotation: Number.isFinite(rotation) ? rotation : 0,
      color,
      align,
      baseline,
    };
    primitives.push(item);
    rawTexts.push(item);
  };

  const mapAttachmentToCanvasAlign = (
    att?: number
  ): { align: CanvasTextAlign; baseline: CanvasTextBaseline } => {
    switch (att) {
      case 1:
        return { align: 'left', baseline: 'top' };
      case 2:
        return { align: 'center', baseline: 'top' };
      case 3:
        return { align: 'right', baseline: 'top' };
      case 4:
        return { align: 'left', baseline: 'middle' };
      case 5:
        return { align: 'center', baseline: 'middle' };
      case 6:
        return { align: 'right', baseline: 'middle' };
      case 7:
        return { align: 'left', baseline: 'bottom' };
      case 8:
        return { align: 'center', baseline: 'bottom' };
      case 9:
        return { align: 'right', baseline: 'bottom' };
      default:
        return { align: 'left', baseline: 'top' };
    }
  };

  const pushPolyline = (pts: Point2D[], closed: boolean, color: string) => {
    if (pts.length < 2) return;
    const coords: number[] = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const p of pts) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      coords.push(p.x, p.y);
      recordPoint(p.x, p.y);
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    if (coords.length >= 4) {
      primitives.push({
        kind: 'POLYLINE',
        coords,
        closed,
        color,
        minX,
        minY,
        maxX,
        maxY,
      });
    }
  };

  const pushFillTriangles = (triCoords: number[], color: string, alpha = 0.55) => {
    if (triCoords.length < 6) return;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i + 1 < triCoords.length; i += 2) {
      const x = triCoords[i];
      const y = triCoords[i + 1];
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    primitives.push({
      kind: 'FILL',
      coords: triCoords,
      color,
      alpha,
      minX,
      minY,
      maxX,
      maxY,
    });
  };

  const resolveColor = (entity: DwgEntity, ctx: FlattenContext): string => {
    const extEnt = entity as DwgEntity & { __hasTrueColor?: boolean; colorName?: string };
    const hasExplicitTrue = Boolean(extEnt.__hasTrueColor);
    const hasNumericTrue = typeof entity.color === 'number' && entity.color > 0;
    const rawColorName = extEnt.colorName;

    // AutoCAD ByBlock (colorIndex === 0): inherit enclosing INSERT / DIMENSION resolved color directly
    if (
      entity.colorIndex === 0 &&
      !hasExplicitTrue &&
      !hasNumericTrue &&
      !rawColorName &&
      ctx.blockResolvedColor
    ) {
      return ctx.blockResolvedColor;
    }

    const entLayerName = entity.layer ? toLowerTrim(entity.layer) : '';
    const effectiveLayerName =
      (!entLayerName || entLayerName === '0') && ctx.blockLayerName
        ? toLowerTrim(ctx.blockLayerName)
        : entLayerName;
    const layer = effectiveLayerName ? layerMap.get(effectiveLayerName) : undefined;

    let cIdx = entity.colorIndex;
    let tCol = entity.color;
    let expTrue = hasExplicitTrue;
    let cName = rawColorName;
    if (cIdx === 0 && !expTrue && !hasNumericTrue) {
      if (ctx.blockHasTrueColor || (ctx.blockTrueColor !== undefined && ctx.blockTrueColor > 0)) {
        tCol = ctx.blockTrueColor;
        expTrue = Boolean(ctx.blockHasTrueColor);
      }
      if (ctx.blockColorIndex !== undefined) cIdx = ctx.blockColorIndex;
      if (!cName && ctx.blockColorName) cName = ctx.blockColorName;
    }
    return aciToDisplayHex(cIdx, tCol, layer?.colorIndex, layer?.color, cName, expTrue);
  };

  const resolveMLeaderColor = (
    rawColor: number | undefined,
    entity: DwgEntity,
    fallbackColor: string,
    ctx: FlattenContext
  ): string => {
    const decoded = decodeMLeaderRawColor(rawColor);
    if (!decoded) return fallbackColor;
    if (decoded.colorIndex === 256) {
      const entLayerName = entity.layer?.trim().toLowerCase() ?? '';
      const effectiveLayerName =
        (!entLayerName || entLayerName === '0') && ctx.blockLayerName
          ? ctx.blockLayerName.trim().toLowerCase()
          : entLayerName;
      const layer = effectiveLayerName ? layerMap.get(effectiveLayerName) : undefined;
      return aciToDisplayHex(256, undefined, layer?.colorIndex, layer?.color);
    }
    if (decoded.colorIndex === 0) {
      return ctx.blockResolvedColor ?? fallbackColor;
    }
    if (decoded.trueColor !== undefined) {
      return aciToDisplayHex(undefined, decoded.trueColor, undefined, undefined, undefined, true);
    }
    if (decoded.colorIndex !== undefined) {
      return aciToDisplayHex(decoded.colorIndex);
    }
    return fallbackColor;
  };

  let includeHiddenLayers = false;

  const isEntityHidden = (entity: DwgEntity): boolean => {
    if (includeHiddenLayers) return false;
    if (entity.isVisible === false) return true;
    if (entity.layer) {
      const layer = layerMap.get(entity.layer.trim().toLowerCase());
      if (layer && (layer.off || layer.frozen)) return true;
    }
    return false;
  };

  const MAX_PRIMITIVES = 1_200_000;
  const MAX_BLOCK_PRIMITIVES = 1_020_000;

  const formatDimMeasurement = (dim: DwgDimensionEntity, isAngular: boolean): string => {
    if (!Number.isFinite(dim.measurement)) return '';
    const meas = dim.measurement as number;
    if (isAngular) {
      const deg = Math.abs(meas) <= Math.PI * 2 + 1e-4 ? (meas * 180) / Math.PI : meas;
      return `${Number(deg.toFixed(2))}°`;
    }
    return String(Number(meas.toFixed(3)));
  };

  const formatDimLabel = (
    dim: DwgDimensionEntity,
    isAngular: boolean,
    dimTypeBase: number
  ): string => {
    if (dim.text === ' ') return '';
    const rawMeas = formatDimMeasurement(dim, isAngular);
    let label = '';
    if (dim.text && dim.text.trim().length > 0) {
      if (dim.text.includes('<>')) {
        label = cleanCadText(dim.text.replace(/<>/g, rawMeas));
      } else {
        label = cleanCadText(dim.text);
      }
    } else if (rawMeas) {
      label = rawMeas;
    }
    if (!label) return '';
    if (dimTypeBase === 3 && !label.startsWith('Ø') && !/^R/i.test(label)) {
      return `Ø${label}`;
    }
    if (dimTypeBase === 4 && !/^R/i.test(label) && !label.startsWith('Ø')) {
      return `R${label}`;
    }
    return label;
  };

  const visitEntities = (entities: DwgEntity[], ctx: FlattenContext) => {
    if (!Array.isArray(entities) || ctx.depth > 16) return;

    for (let i = 0; i < entities.length; i++) {
      if (primitives.length >= MAX_PRIMITIVES) return;
      if (onProgress && primitives.length >= nextFlattenReportAt) {
        nextFlattenReportAt = primitives.length + 12000;
        const flattenPct = Math.min(88, 74 + Math.round((primitives.length / 380000) * 14));
        onProgress({
          percent: flattenPct,
          stage: 'FLATTENING_BLOCKS',
          metrics: {
            fileSizeBytes,
            primitiveCount: primitives.length,
            textCount: rawTexts.length,
          },
        });
      }
      const ent = entities[i];
      if (!ent || isEntityHidden(ent)) continue;

      const tp = ent.type;
      const color = resolveColor(ent, ctx);

      if (tp === 'LINE') {
        const line = ent as DwgLineEntity;
        if (!line.startPoint || !line.endPoint) continue;
        const p1 = transformPoint2D(
          line.startPoint.x,
          line.startPoint.y,
          ctx.tx,
          ctx.ty,
          ctx.sx,
          ctx.sy,
          ctx.rot
        );
        const p2 = transformPoint2D(
          line.endPoint.x,
          line.endPoint.y,
          ctx.tx,
          ctx.ty,
          ctx.sx,
          ctx.sy,
          ctx.rot
        );
        pushPolyline([p1, p2], false, color);
      } else if (tp === 'RAY' || tp === 'XLINE') {
        const ray = ent as DwgRayEntity | DwgXlineEntity;
        if (!ray.firstPoint || !ray.unitDirection) continue;
        const p0 = transformPoint2D(
          ray.firstPoint.x,
          ray.firstPoint.y,
          ctx.tx,
          ctx.ty,
          ctx.sx,
          ctx.sy,
          ctx.rot
        );
        const p1 = transformPoint2D(
          ray.firstPoint.x + ray.unitDirection.x,
          ray.firstPoint.y + ray.unitDirection.y,
          ctx.tx,
          ctx.ty,
          ctx.sx,
          ctx.sy,
          ctx.rot
        );
        deferredRays.push({
          origin: p0,
          dir: { x: p1.x - p0.x, y: p1.y - p0.y },
          color,
          isRay: tp === 'RAY',
        });
      } else if (tp === 'LWPOLYLINE' || tp === 'POLYLINE2D' || tp === 'POLYLINE3D' || tp === 'POLYLINE') {
        const emitMiteredRibbon = (
          samples: { x: number; y: number; hw: number }[],
          isClosedRibbon: boolean,
          ribColor: string
        ) => {
          const m = samples.length;
          if (m < 2) return;
          const clean: { x: number; y: number; hw: number }[] = [samples[0]];
          for (let s = 1; s < m; s++) {
            const prev = clean[clean.length - 1];
            if (Math.hypot(samples[s].x - prev.x, samples[s].y - prev.y) > 1e-6) {
              clean.push(samples[s]);
            }
          }
          if (
            isClosedRibbon &&
            clean.length >= 3 &&
            Math.hypot(clean[clean.length - 1].x - clean[0].x, clean[clean.length - 1].y - clean[0].y) <= 1e-6
          ) {
            clean.pop();
          }
          const k = clean.length;
          if (k < 2) return;
          if (!clean.some((pt) => pt.hw > 1e-5)) return;

          const segNormals: { nx: number; ny: number }[] = [];
          const edgeCount = isClosedRibbon ? k : k - 1;
          for (let s = 0; s < edgeCount; s++) {
            const a = clean[s];
            const b = clean[(s + 1) % k];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const len = Math.hypot(dx, dy) || 1;
            segNormals.push({ nx: -dy / len, ny: dx / len });
          }

          const leftPts: Point2D[] = new Array(k);
          const rightPts: Point2D[] = new Array(k);
          for (let s = 0; s < k; s++) {
            const prevEdge = s > 0 ? segNormals[s - 1] : isClosedRibbon ? segNormals[k - 1] : null;
            const nextEdge = s < edgeCount ? segNormals[s] : null;
            let mx = 0;
            let my = 1;
            let scale = 1;
            if (prevEdge && nextEdge) {
              const bx = prevEdge.nx + nextEdge.nx;
              const by = prevEdge.ny + nextEdge.ny;
              const bLen = Math.hypot(bx, by);
              if (bLen > 1e-4) {
                mx = bx / bLen;
                my = by / bLen;
                const dot = Math.max(0.45, mx * nextEdge.nx + my * nextEdge.ny);
                scale = Math.min(2.0, 1 / dot);
              } else {
                mx = nextEdge.nx;
                my = nextEdge.ny;
              }
            } else if (nextEdge) {
              mx = nextEdge.nx;
              my = nextEdge.ny;
            } else if (prevEdge) {
              mx = prevEdge.nx;
              my = prevEdge.ny;
            }
            const off = clean[s].hw * scale;
            leftPts[s] = { x: clean[s].x + mx * off, y: clean[s].y + my * off };
            rightPts[s] = { x: clean[s].x - mx * off, y: clean[s].y - my * off };
          }

          const tris: number[] = [];
          for (let s = 0; s < edgeCount; s++) {
            const sNext = (s + 1) % k;
            if (clean[s].hw <= 1e-5 && clean[sNext].hw <= 1e-5) continue;
            const l0 = leftPts[s];
            const r0 = rightPts[s];
            const l1 = leftPts[sNext];
            const r1 = rightPts[sNext];
            tris.push(l0.x, l0.y, r0.x, r0.y, r1.x, r1.y);
            tris.push(l0.x, l0.y, r1.x, r1.y, l1.x, l1.y);
          }
          if (tris.length >= 6) {
            pushFillTriangles(tris, ribColor, 0.72);
          }
        };

        if (tp === 'LWPOLYLINE') {
          const lw = ent as DwgLWPolylineEntity;
          const verts = lw.vertices;
          if (!Array.isArray(verts) || verts.length < 2) continue;
          const basis = getOcsBasis((lw as { extrusionDirection?: Point3D }).extrusionDirection);
          const closed = Boolean(((lw.flag ?? 0) & 512) || ((lw.flag ?? 0) & 1));
          const elev = (lw as { elevation?: number }).elevation ?? 0;
          const polyPts: Point2D[] = [];
          const ribbonSamples: { x: number; y: number; hw: number }[] = [];
          const constW = typeof lw.constantWidth === 'number' && Number.isFinite(lw.constantWidth) ? lw.constantWidth : 0;

          for (let v = 0; v < verts.length; v++) {
            const curr = verts[v];
            const vStartW = (curr as { startWidth?: number }).startWidth;
            const vEndW = (curr as { endWidth?: number }).endWidth;
            const w1 = (typeof vStartW === 'number' && vStartW > 0 ? vStartW : constW) * Math.abs(ctx.sy);
            const w2 = (typeof vEndW === 'number' && vEndW > 0 ? vEndW : constW) * Math.abs(ctx.sy);
            const pCurr = toWorldPt(curr.x, curr.y, basis, ctx, elev);
            if (v === 0) {
              polyPts.push(pCurr);
              ribbonSamples.push({ x: pCurr.x, y: pCurr.y, hw: w1 * 0.5 });
            }

            const nextIdx = v + 1 < verts.length ? v + 1 : closed ? 0 : -1;
            if (nextIdx >= 0) {
              const nextV = verts[nextIdx];
              if (curr.bulge && Math.abs(curr.bulge) > 1e-5) {
                const arcOcs = bulgeToArcPoints(
                  { x: curr.x, y: curr.y },
                  { x: nextV.x, y: nextV.y },
                  curr.bulge,
                  20
                );
                const stepCount = Math.max(1, arcOcs.length);
                for (let ai = 0; ai < arcOcs.length; ai++) {
                  const arcW = toWorldPt(arcOcs[ai].x, arcOcs[ai].y, basis, ctx, elev);
                  polyPts.push(arcW);
                  const hwB = (w1 + ((w2 - w1) * (ai + 1)) / stepCount) * 0.5;
                  ribbonSamples.push({ x: arcW.x, y: arcW.y, hw: hwB });
                }
              } else {
                const pNext = toWorldPt(nextV.x, nextV.y, basis, ctx, elev);
                polyPts.push(pNext);
                ribbonSamples.push({ x: pNext.x, y: pNext.y, hw: w2 * 0.5 });
              }
            }
          }
          emitMiteredRibbon(ribbonSamples, closed, color);
          pushPolyline(polyPts, false, color);
        } else {
          const pl = ent as DwgPolyline2dEntity | DwgPolyline3dEntity;
          const verts = pl.vertices;
          if (!Array.isArray(verts) || verts.length < 2) continue;
          const basis =
            tp === 'POLYLINE3D'
              ? getOcsBasis(null)
              : getOcsBasis((pl as { extrusionDirection?: Point3D }).extrusionDirection);
          const closed = Boolean(((pl.flag ?? 0) & 512) || ((pl.flag ?? 0) & 1));
          const hasBulge = verts.some(
            (v) =>
              'bulge' in v &&
              typeof (v as { bulge?: unknown }).bulge === 'number' &&
              Math.abs((v as { bulge: number }).bulge) > 1e-5
          );
          const isSmoothed =
            !hasBulge &&
            (((pl as DwgPolyline2dEntity).smoothType ?? 0) > 0 || (((pl.flag ?? 0) & 6) !== 0));
          const plDefStartW = typeof pl.startWidth === 'number' && pl.startWidth > 0 ? pl.startWidth : 0;
          const plDefEndW = typeof pl.endWidth === 'number' && pl.endWidth > 0 ? pl.endWidth : plDefStartW;
          const pts: Point2D[] = [];
          const ribbonSamples: { x: number; y: number; hw: number }[] = [];
          for (let v = 0; v < verts.length; v++) {
            const curr = verts[v];
            const currZ =
              'z' in curr && typeof (curr as { z?: unknown }).z === 'number' && Number.isFinite((curr as { z: number }).z)
                ? (curr as { z: number }).z
                : 0;
            const pCurr = toWorldPt(curr.x, curr.y, basis, ctx, currZ);
            const vSw = 'startWidth' in curr && typeof (curr as { startWidth?: unknown }).startWidth === 'number' ? (curr as { startWidth: number }).startWidth : 0;
            const vEw = 'endWidth' in curr && typeof (curr as { endWidth?: unknown }).endWidth === 'number' ? (curr as { endWidth: number }).endWidth : 0;
            const w1 = (vSw > 0 ? vSw : plDefStartW) * Math.abs(ctx.sy);
            const w2 = (vEw > 0 ? vEw : plDefEndW) * Math.abs(ctx.sy);
            if (v === 0) {
              pts.push(pCurr);
              ribbonSamples.push({ x: pCurr.x, y: pCurr.y, hw: w1 * 0.5 });
            }
            const nextIdx = v + 1 < verts.length ? v + 1 : closed ? 0 : -1;
            if (nextIdx >= 0) {
              const nextV = verts[nextIdx];
              const nextZ =
                'z' in nextV && typeof (nextV as { z?: unknown }).z === 'number' && Number.isFinite((nextV as { z: number }).z)
                  ? (nextV as { z: number }).z
                  : 0;
              const bulge =
                'bulge' in curr && typeof (curr as { bulge?: unknown }).bulge === 'number'
                  ? (curr as { bulge: number }).bulge
                  : 0;
              if (bulge && Math.abs(bulge) > 1e-5) {
                const arcOcs = bulgeToArcPoints(
                  { x: curr.x, y: curr.y },
                  { x: nextV.x, y: nextV.y },
                  bulge,
                  20
                );
                const stepCount = Math.max(1, arcOcs.length);
                for (let ai = 0; ai < arcOcs.length; ai++) {
                  const apW = toWorldPt(arcOcs[ai].x, arcOcs[ai].y, basis, ctx, currZ);
                  pts.push(apW);
                  const hwB = (w1 + ((w2 - w1) * (ai + 1)) / stepCount) * 0.5;
                  ribbonSamples.push({ x: apW.x, y: apW.y, hw: hwB });
                }
              } else {
                const pNext = toWorldPt(nextV.x, nextV.y, basis, ctx, nextZ);
                pts.push(pNext);
                ribbonSamples.push({ x: pNext.x, y: pNext.y, hw: w2 * 0.5 });
              }
            }
          }
          if (!isSmoothed) emitMiteredRibbon(ribbonSamples, closed, color);
          const finalPts = isSmoothed && pts.length >= 3 ? interpolateCatmullRom(pts, closed, 6) : pts;
          pushPolyline(finalPts, closed && isSmoothed, color);
        }
      } else if (tp === 'POLYLINE_MESH') {
        const mesh = ent as DwgEntity & {
          mVerts?: number;
          nVerts?: number;
          closedM?: boolean;
          closedN?: boolean;
          vertices?: Point3D[];
        };
        const verts = mesh.vertices;
        if (Array.isArray(verts) && verts.length >= 2) {
          const m = Math.max(1, mesh.mVerts || verts.length);
          const n = Math.max(1, mesh.nVerts || 1);
          const getPt = (idx: number) => {
            const v = verts[idx];
            return transformPoint2D(v.x, v.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          };
          if (m * n <= verts.length && n > 1) {
            for (let r = 0; r < m; r++) {
              const rowPts: Point2D[] = [];
              for (let c = 0; c < n; c++) rowPts.push(getPt(r * n + c));
              pushPolyline(rowPts, Boolean(mesh.closedN), color);
            }
            for (let c = 0; c < n; c++) {
              const colPts: Point2D[] = [];
              for (let r = 0; r < m; r++) colPts.push(getPt(r * n + c));
              pushPolyline(colPts, Boolean(mesh.closedM), color);
            }
          } else {
            pushPolyline(verts.map((_, idx) => getPt(idx)), false, color);
          }
        }
      } else if (tp === 'POLYLINE_PFACE') {
        const pface = ent as DwgEntity & { vertices?: Point3D[]; faces?: number[][] };
        if (Array.isArray(pface.vertices) && pface.vertices.length >= 2) {
          const pts = pface.vertices.map((v) =>
            transformPoint2D(v.x, v.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
          );
          if (Array.isArray(pface.faces) && pface.faces.length > 0) {
            for (const face of pface.faces) {
              const poly: Point2D[] = [];
              for (const rawIdx of face) {
                const idx = Math.abs(rawIdx) - 1;
                if (idx >= 0 && idx < pts.length) poly.push(pts[idx]);
              }
              if (poly.length >= 2) pushPolyline(poly, true, color);
            }
          } else {
            pushPolyline(pts, false, color);
          }
        }
      } else if (tp === 'HELIX') {
        const hx = ent as DwgEntity & {
          axisBasePoint?: Point3D;
          startPoint?: Point3D;
          axisVector?: Point3D;
          radius?: number;
          turns?: number;
          turnHeight?: number;
          clockwise?: boolean;
        };
        if (hx.axisBasePoint && hx.startPoint) {
          const r = hx.radius || Math.hypot(hx.startPoint.x - hx.axisBasePoint.x, hx.startPoint.y - hx.axisBasePoint.y);
          const turns = Math.max(0.25, Math.min(24, hx.turns || 1));
          const a0 = Math.atan2(hx.startPoint.y - hx.axisBasePoint.y, hx.startPoint.x - hx.axisBasePoint.x);
          const dir = hx.clockwise ? -1 : 1;
          const totalSteps = Math.max(16, Math.round(turns * 20));
          const pts: Point2D[] = [];
          for (let s = 0; s <= totalSteps; s++) {
            const ang = a0 + dir * ((turns * Math.PI * 2 * s) / totalSteps);
            pts.push(
              transformPoint2D(
                hx.axisBasePoint.x + Math.cos(ang) * r,
                hx.axisBasePoint.y + Math.sin(ang) * r,
                ctx.tx,
                ctx.ty,
                ctx.sx,
                ctx.sy,
                ctx.rot
              )
            );
          }
          pushPolyline(pts, false, color);
        }
      } else if (tp === 'CIRCLE') {
        const c = ent as DwgCircleEntity;
        if (!c.center || !Number.isFinite(c.radius) || c.radius <= 0) continue;
        const basis = getOcsBasis(c.extrusionDirection);
        const z = c.center.z ?? 0;
        const scaleAbs = Math.max(Math.abs(ctx.sx), Math.abs(ctx.sy));
        const r = c.radius * scaleAbs;
        if (
          (basis.isIdentity || basis.isSimpleZMirror) &&
          Math.abs(Math.abs(ctx.sx) - Math.abs(ctx.sy)) < 1e-3
        ) {
          const center = toWorldPt(c.center.x, c.center.y, basis, ctx, z);
          recordPoint(center.x - r, center.y - r);
          recordPoint(center.x + r, center.y + r);
          primitives.push({
            kind: 'CIRCLE',
            cx: center.x,
            cy: center.y,
            r,
            startAngle: 0,
            endAngle: Math.PI * 2,
            color,
            minX: center.x - r,
            minY: center.y - r,
            maxX: center.x + r,
            maxY: center.y + r,
          });
        } else {
          const pts: Point2D[] = [];
          for (let s = 0; s <= 32; s++) {
            const a = (s / 32) * Math.PI * 2;
            pts.push(
              toWorldPt(
                c.center.x + Math.cos(a) * c.radius,
                c.center.y + Math.sin(a) * c.radius,
                basis,
                ctx,
                z
              )
            );
          }
          pushPolyline(pts, true, color);
        }
      } else if (tp === 'ARC') {
        const a = ent as DwgArcEntity;
        if (!a.center || !Number.isFinite(a.radius) || a.radius <= 0) continue;
        const basis = getOcsBasis(a.extrusionDirection);
        const z = a.center.z ?? 0;
        const uniformPositive =
          basis.isIdentity && Math.abs(ctx.sx - ctx.sy) < 1e-3 && ctx.sx > 0;
        if (uniformPositive) {
          const center = toWorldPt(a.center.x, a.center.y, basis, ctx, z);
          const r = a.radius * ctx.sx;
          const sa = a.startAngle + ctx.rot;
          let ea = a.endAngle + ctx.rot;
          while (ea <= sa) ea += Math.PI * 2;
          const steps = 16;
          for (let s = 0; s <= steps; s++) {
            const ang = sa + ((ea - sa) * s) / steps;
            recordPoint(center.x + Math.cos(ang) * r, center.y + Math.sin(ang) * r);
          }
          primitives.push({
            kind: 'ARC',
            cx: center.x,
            cy: center.y,
            r,
            startAngle: sa,
            endAngle: ea,
            color,
            minX: center.x - r,
            minY: center.y - r,
            maxX: center.x + r,
            maxY: center.y + r,
          });
        } else {
          const sa = a.startAngle;
          let ea = a.endAngle;
          while (ea <= sa) ea += Math.PI * 2;
          const pts: Point2D[] = [];
          for (let s = 0; s <= 24; s++) {
            const ang = sa + ((ea - sa) * s) / 24;
            pts.push(
              toWorldPt(
                a.center.x + Math.cos(ang) * a.radius,
                a.center.y + Math.sin(ang) * a.radius,
                basis,
                ctx,
                z
              )
            );
          }
          pushPolyline(pts, false, color);
        }
      } else if (tp === 'ELLIPSE') {
        const el = ent as DwgEllipseEntity;
        if (!el.center || !el.majorAxisEndPoint) continue;
        const mx = el.majorAxisEndPoint.x;
        const my = el.majorAxisEndPoint.y;
        const mz = el.majorAxisEndPoint.z ?? 0;
        const majorR = Math.hypot(mx, my);
        if (majorR < 1e-8) continue;
        const ratio = Math.max(1e-4, el.axisRatio ?? 1);
        const basis = getOcsBasis(el.extrusionDirection);
        // Minor axis in plane: N x majorAxis scaled by axisRatio
        const nx = basis.az.x;
        const ny = basis.az.y;
        const nz = basis.az.z;
        const minVecX = (ny * mz - nz * my) * ratio;
        const minVecY = (nz * mx - nx * mz) * ratio;
        const sa = el.startAngle ?? 0;
        let ea = el.endAngle ?? Math.PI * 2;
        if (ea <= sa) ea += Math.PI * 2;
        const closed = Math.abs(ea - sa - Math.PI * 2) < 1e-3;
        const pts: Point2D[] = [];
        for (let s = 0; s <= 32; s++) {
          const t = sa + ((ea - sa) * s) / 32;
          const wx = el.center.x + mx * Math.cos(t) + minVecX * Math.sin(t);
          const wy = el.center.y + my * Math.cos(t) + minVecY * Math.sin(t);
          pts.push(transformPoint2D(wx, wy, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot));
        }
        pushPolyline(pts, closed, color);
      } else if (tp === 'SPLINE') {
        const sp = ent as DwgSplineEntity & { normal?: Point3D; extrusionDirection?: Point3D };
        const hasCtrl = Array.isArray(sp.controlPoints) && sp.controlPoints.length >= 2;
        const rawCtrl = hasCtrl ? sp.controlPoints : sp.fitPoints;
        if (!Array.isArray(rawCtrl) || rawCtrl.length < 2) continue;
        const basis = getOcsBasis(sp.extrusionDirection ?? sp.normal ?? null);
        const closed = Boolean((sp.flag ?? 0) & 1);
        const ctrl2d = rawCtrl.map((pt) => toWorldPt(pt.x, pt.y, basis, ctx, pt.z ?? 0));
        const evaluated = hasCtrl
          ? evaluateBSpline(sp.degree || 3, sp.knots || [], ctrl2d, sp.weights, 36)
          : interpolateCatmullRom(ctrl2d, closed, 8);
        pushPolyline(evaluated, closed, color);
      } else if (tp === 'SOLID' || tp === '3DFACE' || tp === 'TRACE') {
        const solid = ent as DwgSolidEntity;
        if (solid.corner1 && solid.corner2 && solid.corner3) {
          const basis =
            tp === '3DFACE'
              ? getOcsBasis(null)
              : getOcsBasis((solid as { extrusionDirection?: Point3D }).extrusionDirection);
          const getZ = (p: Point2D | Point3D) =>
            'z' in p && typeof p.z === 'number' && Number.isFinite(p.z) ? p.z : 0;
          // AutoCAD SOLID corners order is 1 -> 2 -> 4 -> 3 for non-bow-tie quad
          const c1 = toWorldPt(solid.corner1.x, solid.corner1.y, basis, ctx, getZ(solid.corner1));
          const c2 = toWorldPt(solid.corner2.x, solid.corner2.y, basis, ctx, getZ(solid.corner2));
          const c3 = toWorldPt(solid.corner3.x, solid.corner3.y, basis, ctx, getZ(solid.corner3));
          const c4Raw = solid.corner4 ?? solid.corner3;
          const c4 = toWorldPt(c4Raw.x, c4Raw.y, basis, ctx, getZ(c4Raw));
          const polyPts = [c1, c2, c4, c3];
          if (tp === 'SOLID' || tp === 'TRACE') {
            pushFillTriangles(triangulateSimplePolygon(polyPts), color, 0.72);
          }
          pushPolyline(polyPts, true, color);
        }
      } else if (tp === 'LEADER') {
        const leader = ent as DwgLeaderEntity & { byBlockColor?: number };
        if (Array.isArray(leader.vertices) && leader.vertices.length >= 2) {
          const leaderCol =
            color === '#111827' && typeof leader.byBlockColor === 'number'
              ? resolveMLeaderColor(leader.byBlockColor, ent, color, ctx)
              : color;
          const pts = leader.vertices.map((pt) =>
            transformPoint2D(pt.x, pt.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
          );
          const finalPts =
            leader.isSpline && pts.length >= 3 ? interpolateCatmullRom(pts, false, 6) : pts;
          pushPolyline(finalPts, false, leaderCol);
        }
      } else if (tp === 'HATCH' || tp === 'MPOLYGON') {
        const hatch = ent as DwgHatchEntity & {
          gradientColors?: Array<{ color?: { rgb?: number; index?: number; method?: number } }>;
        };
        const basis = getOcsBasis(hatch.extrusionDirection);
        let hatchColor = color;
        if (
          hatchColor === '#111827' &&
          hatch.gradientFlag &&
          Array.isArray(hatch.gradientColors) &&
          hatch.gradientColors.length > 0
        ) {
          const gc = hatch.gradientColors[0]?.color;
          if (gc) {
            const gRgb = typeof gc.rgb === 'number' ? gc.rgb & 0xffffff : undefined;
            const gIdx = typeof gc.index === 'number' ? gc.index : undefined;
            hatchColor = aciToDisplayHex(gIdx, gRgb, undefined, undefined, undefined, gRgb !== undefined);
          }
        }

        const isSolidFill =
          hatch.solidFill === 1 ||
          Boolean(hatch.gradientFlag) ||
          (hatch.patternName?.trim().toUpperCase() === 'SOLID');

        const boundaryLoops: Point2D[][] = [];

        for (const path of hatch.boundaryPaths ?? []) {
          if ('vertices' in path && Array.isArray(path.vertices) && path.vertices.length >= 2) {
            const verts = path.vertices;
            const pts: Point2D[] = [];
            const closed = Boolean(path.isClosed);
            for (let v = 0; v < verts.length; v++) {
              const curr = verts[v];
              if (v === 0) pts.push(toWorldPt(curr.x, curr.y, basis, ctx));
              const nextIdx = v + 1 < verts.length ? v + 1 : closed ? 0 : -1;
              if (nextIdx >= 0) {
                const nextV = verts[nextIdx];
                if (curr.bulge && Math.abs(curr.bulge) > 1e-5) {
                  const arcOcs = bulgeToArcPoints(
                    { x: curr.x, y: curr.y },
                    { x: nextV.x, y: nextV.y },
                    curr.bulge,
                    12
                  );
                  for (const ap of arcOcs) {
                    pts.push(toWorldPt(ap.x, ap.y, basis, ctx));
                  }
                } else {
                  pts.push(toWorldPt(nextV.x, nextV.y, basis, ctx));
                }
              }
            }
            pushPolyline(pts, false, hatchColor);
            if (pts.length >= 3) {
              boundaryLoops.push(pts);
            }
          } else if ('edges' in path && Array.isArray(path.edges)) {
            const stitchedLoop: Point2D[] = [];
            const edgeTol = Math.max(1e-4, 1e-2 * Math.max(Math.abs(ctx.sx), Math.abs(ctx.sy), 1));
            let activePoly: Point2D[] = [];

            const flushActivePoly = (forceClosed = false) => {
              if (activePoly.length >= 2) {
                let isClosedPoly = forceClosed;
                const first = activePoly[0];
                const last = activePoly[activePoly.length - 1];
                if (
                  activePoly.length >= 3 &&
                  Math.hypot(last.x - first.x, last.y - first.y) <= edgeTol
                ) {
                  activePoly.pop();
                  isClosedPoly = true;
                }
                if (activePoly.length >= 2) {
                  pushPolyline(activePoly, isClosedPoly, hatchColor);
                }
              }
              activePoly = [];
            };

            const appendEdgePoints = (edgePts: Point2D[], isClosedEdge = false) => {
              if (edgePts.length === 0) return;
              if (isClosedEdge) {
                flushActivePoly(false);
                pushPolyline(edgePts, true, hatchColor);
              } else if (activePoly.length === 0) {
                activePoly.push(...edgePts);
              } else {
                const tail = activePoly[activePoly.length - 1];
                const head = edgePts[0];
                if (Math.hypot(head.x - tail.x, head.y - tail.y) <= edgeTol) {
                  for (let ei = 1; ei < edgePts.length; ei++) {
                    activePoly.push(edgePts[ei]);
                  }
                } else {
                  flushActivePoly(false);
                  activePoly.push(...edgePts);
                }
              }

              for (const ep of edgePts) {
                if (
                  stitchedLoop.length === 0 ||
                  Math.hypot(
                    ep.x - stitchedLoop[stitchedLoop.length - 1].x,
                    ep.y - stitchedLoop[stitchedLoop.length - 1].y
                  ) > 1e-6
                ) {
                  stitchedLoop.push(ep);
                }
              }
            };

            for (const edge of path.edges) {
              if (!edge) continue;
              const edgeType = (edge as { type?: number }).type;
              if (
                edgeType === 1 ||
                ('start' in edge && 'end' in edge && !('center' in edge) && edge.start && edge.end)
              ) {
                const le = edge as { start: Point2D; end: Point2D };
                const p1 = toWorldPt(le.start.x, le.start.y, basis, ctx);
                const p2 = toWorldPt(le.end.x, le.end.y, basis, ctx);
                appendEdgePoints([p1, p2], false);
              } else if (
                edgeType === 2 ||
                ('center' in edge && 'radius' in edge && edge.center && Number.isFinite(edge.radius))
              ) {
                const ce = edge as {
                  center: Point2D;
                  radius: number;
                  startAngle?: number;
                  endAngle?: number;
                  isCCW?: boolean | number;
                };
                const sa = ce.startAngle ?? 0;
                let ea = ce.endAngle ?? Math.PI * 2;
                while (ea <= sa) ea += Math.PI * 2;
                const ccw = ce.isCCW !== false && ce.isCCW !== 0;
                const arcPts: Point2D[] = [];
                for (let s = 0; s <= 16; s++) {
                  const rawAng = sa + ((ea - sa) * s) / 16;
                  const ang = ccw ? rawAng : -rawAng;
                  arcPts.push(
                    toWorldPt(
                      ce.center.x + Math.cos(ang) * ce.radius,
                      ce.center.y + Math.sin(ang) * ce.radius,
                      basis,
                      ctx
                    )
                  );
                }
                appendEdgePoints(arcPts, Math.abs(ea - sa - Math.PI * 2) < 1e-3);
              } else if (
                edgeType === 3 ||
                ('center' in edge && 'lengthOfMinorAxis' in edge && edge.center && 'end' in edge && edge.end)
              ) {
                const ee = edge as {
                  center: Point2D;
                  end: Point2D;
                  lengthOfMinorAxis: number;
                  startAngle?: number;
                  endAngle?: number;
                  isCCW?: boolean | number;
                };
                const majorR = Math.hypot(ee.end.x, ee.end.y);
                if (majorR < 1e-8) continue;
                const minorR = majorR * Math.max(0.005, ee.lengthOfMinorAxis ?? 1);
                const rotEl = Math.atan2(ee.end.y, ee.end.x);
                const cosEl = Math.cos(rotEl);
                const sinEl = Math.sin(rotEl);
                const sa = ee.startAngle ?? 0;
                let ea = ee.endAngle ?? Math.PI * 2;
                while (ea <= sa) ea += Math.PI * 2;
                const ccw = ee.isCCW !== false && ee.isCCW !== 0;
                const elPts: Point2D[] = [];
                for (let s = 0; s <= 24; s++) {
                  const rawT = sa + ((ea - sa) * s) / 24;
                  const t = ccw ? rawT : -rawT;
                  const lx = majorR * Math.cos(t);
                  const ly = minorR * Math.sin(t);
                  const ox = ee.center.x + lx * cosEl - ly * sinEl;
                  const oy = ee.center.y + lx * sinEl + ly * cosEl;
                  elPts.push(toWorldPt(ox, oy, basis, ctx));
                }
                appendEdgePoints(elPts, Math.abs(ea - sa - Math.PI * 2) < 1e-3);
              } else if (edgeType === 4 || 'controlPoints' in edge || 'fitDatum' in edge) {
                const se = edge as {
                  degree?: number;
                  isPeriodic?: boolean;
                  knots?: number[];
                  controlPoints?: (Point2D & { weight?: number })[];
                  fitDatum?: Point2D[];
                };
                if (Array.isArray(se.controlPoints) && se.controlPoints.length >= 2) {
                  const ctrlW = se.controlPoints.map((pt) => toWorldPt(pt.x, pt.y, basis, ctx));
                  const weights = se.controlPoints.some((pt) => pt.weight !== undefined)
                    ? se.controlPoints.map((pt) => pt.weight ?? 1)
                    : undefined;
                  const evalPts = evaluateBSpline(
                    se.degree || 3,
                    se.knots || [],
                    ctrlW,
                    weights,
                    28
                  );
                  appendEdgePoints(evalPts, Boolean(se.isPeriodic));
                } else if (Array.isArray(se.fitDatum) && se.fitDatum.length >= 2) {
                  const fitPts = interpolateCatmullRom(
                    se.fitDatum.map((pt) => toWorldPt(pt.x, pt.y, basis, ctx)),
                    Boolean(se.isPeriodic),
                    6
                  );
                  appendEdgePoints(fitPts, Boolean(se.isPeriodic));
                }
              }
            }
            flushActivePoly(false);
            if (stitchedLoop.length >= 3) {
              boundaryLoops.push(stitchedLoop);
            }
          }
        }

        if (isSolidFill && boundaryLoops.length > 0 && primitives.length < MAX_PRIMITIVES) {
          if (boundaryLoops.length === 1) {
            const tris = triangulateSimplePolygon(boundaryLoops[0]);
            if (tris.length >= 6) {
              pushFillTriangles(tris, hatchColor, 0.52);
            }
          } else {
            // Pair strictly nested island loops into outer polygons so columns/openings render as hollow cutouts
            const loopInfo = boundaryLoops.map((pts, idx) => ({
              idx,
              pts,
              absArea: Math.abs(signedPolygonArea2D(pts)),
              depth: 0,
              parentIdx: -1,
            }));
            for (let a = 0; a < loopInfo.length; a++) {
              const sample = loopInfo[a].pts[0];
              let bestParent = -1;
              let bestParentArea = Infinity;
              for (let b = 0; b < loopInfo.length; b++) {
                if (a === b || loopInfo[b].absArea <= loopInfo[a].absArea * 1.01) continue;
                if (isPointInPolygon2D(sample, loopInfo[b].pts) && loopInfo[b].absArea < bestParentArea) {
                  bestParent = b;
                  bestParentArea = loopInfo[b].absArea;
                }
              }
              if (bestParent >= 0) {
                loopInfo[a].parentIdx = bestParent;
              }
            }
            for (const info of loopInfo) {
              let d = 0;
              let cur = info.parentIdx;
              let guard = loopInfo.length;
              while (cur >= 0 && guard-- > 0) {
                d++;
                cur = loopInfo[cur].parentIdx;
              }
              info.depth = d;
            }
            for (const info of loopInfo) {
              if (primitives.length >= MAX_PRIMITIVES) break;
              if (info.depth % 2 === 1) continue; // odd depth = hole cutout inside outer shell
              const childHoles = loopInfo
                .filter((c) => c.parentIdx === info.idx && c.depth === info.depth + 1)
                .map((c) => c.pts);
              const bridged = childHoles.length > 0 ? bridgePolygonHoles(info.pts, childHoles) : info.pts;
              const tris = triangulateSimplePolygon(bridged);
              if (tris.length >= 6) {
                pushFillTriangles(tris, hatchColor, 0.52);
              }
            }
          }
        } else if (
          !isSolidFill &&
          boundaryLoops.length > 0 &&
          primitives.length < MAX_PRIMITIVES &&
          ((Array.isArray(hatch.definitionLines) && hatch.definitionLines.length > 0) ||
            Boolean(hatch.patternName && hatch.patternName.trim().length > 0))
        ) {
          const defLines =
            Array.isArray(hatch.definitionLines) && hatch.definitionLines.length > 0
              ? hatch.definitionLines
              : (() => {
                  const patUpper = hatch.patternName?.trim().toUpperCase() ?? '';
                  let minBx = Infinity;
                  let maxBx = -Infinity;
                  let minBy = Infinity;
                  let maxBy = -Infinity;
                  for (const loop of boundaryLoops) {
                    for (const pt of loop) {
                      if (pt.x < minBx) minBx = pt.x;
                      if (pt.x > maxBx) maxBx = pt.x;
                      if (pt.y < minBy) minBy = pt.y;
                      if (pt.y > maxBy) maxBy = pt.y;
                    }
                  }
                  const span = Math.max(1e-3, Math.hypot(maxBx - minBx, maxBy - minBy));
                  const step = Math.max(1e-4, span / 18);
                  const baseAng = hatch.patternAngle ?? 0;
                  if (patUpper.includes('CROSS') || patUpper.includes('NET') || patUpper.includes('GRID')) {
                    return [
                      { angle: baseAng, base: { x: 0, y: 0 }, offset: { x: 0, y: step } },
                      { angle: baseAng + Math.PI / 2, base: { x: 0, y: 0 }, offset: { x: 0, y: step } },
                    ];
                  }
                  if (patUpper === 'ANSI37') {
                    return [
                      { angle: baseAng + Math.PI / 4, base: { x: 0, y: 0 }, offset: { x: 0, y: step } },
                      { angle: baseAng + (Math.PI * 3) / 4, base: { x: 0, y: 0 }, offset: { x: 0, y: step } },
                    ];
                  }
                  return [{ angle: baseAng + Math.PI / 4, base: { x: 0, y: 0 }, offset: { x: 0, y: step } }];
                })();
          const defLimit = Math.min(4, defLines.length);
          const scaleFactor = Math.max(Math.abs(ctx.sx), Math.abs(ctx.sy));
          const patScale = hatch.patternScale && hatch.patternScale > 0 ? hatch.patternScale : 1;
          for (let di = 0; di < defLimit; di++) {
            const def = defLines[di];
            if (!def) continue;
            const rawAngle = def.angle ?? hatch.patternAngle ?? 0;
            const angRad = Math.abs(rawAngle) > Math.PI * 2 + 1e-3 ? (rawAngle * Math.PI) / 180 : rawAngle;
            const offStep = def.offset ? Math.hypot(def.offset.x, def.offset.y) : 0;
            const spacing = offStep > 1e-6 ? offStep * scaleFactor * Math.max(0.25, patScale > 10 ? 1 : patScale) : 1;
            const remainBudget = Math.max(6, Math.min(36, Math.floor((MAX_PRIMITIVES - primitives.length) / 4)));
            const segs = generateHatchPatternSegments(
              boundaryLoops,
              angRad + ctx.rot,
              spacing,
              remainBudget
            );
            for (const [s1, s2] of segs) {
              if (primitives.length >= MAX_PRIMITIVES) break;
              pushPolyline([s1, s2], false, hatchColor);
            }
          }
        }
      } else if (tp === 'POINT') {
        const pt = ent as DwgPointEntity;
        if (pt.position) {
          const p = transformPoint2D(pt.position.x, pt.position.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          recordPoint(p.x, p.y);
          if (deferredPoints.length < 600) {
            deferredPoints.push({ x: p.x, y: p.y, color });
          }
        }
      } else if (tp === 'SHAPE') {
        const sh = ent as DwgEntity & {
          insertionPoint?: Point3D;
          size?: number;
          shapeNumber?: number;
        };
        if (sh.insertionPoint) {
          const p = transformPoint2D(sh.insertionPoint.x, sh.insertionPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          const r = Math.max(0.15, (sh.size || 1) * 0.4 * Math.abs(ctx.sy));
          pushPolyline(
            [
              { x: p.x - r, y: p.y },
              { x: p.x, y: p.y + r },
              { x: p.x + r, y: p.y },
              { x: p.x, y: p.y - r },
            ],
            true,
            color
          );
        }
      } else if (tp === 'TEXT' || tp === 'ATTRIB' || tp === 'ATTDEF') {
        if (tp === 'ATTRIB' || tp === 'ATTDEF') {
          const att = ent as DwgAttribEntity | DwgAttdefEntity;
          // Invisible attribute flag (bit 1)
          if (((att.flags ?? 0) & 1) !== 0) continue;
          // Inside block definitions, skip non-constant ATTDEF template prompts
          if (tp === 'ATTDEF' && ctx.depth > 0 && ((att.flags ?? 0) & 2) === 0) continue;
        }
        const nestedText =
          (tp === 'ATTRIB' || tp === 'ATTDEF') &&
          (ent as DwgAttribEntity).text &&
          typeof (ent as DwgAttribEntity).text === 'object'
            ? (ent as DwgAttribEntity).text
            : null;
        const txt = (nestedText ?? (ent as unknown as DwgTextBase)) as Partial<DwgTextBase>;
        const embeddedMtext = (ent as Partial<DwgAttribEntity>).mtext;
        const rawAtt = ent as Partial<DwgAttdefEntity> & {
          textValue?: string;
          defaultValue?: string;
        };
        const rawTextStr =
          typeof txt.text === 'string' && txt.text.trim().length > 0
            ? txt.text
            : typeof rawAtt.textValue === 'string' && rawAtt.textValue.trim().length > 0
              ? rawAtt.textValue
              : typeof rawAtt.defaultValue === 'string'
                ? rawAtt.defaultValue
                : '';
        const cleaned = cleanCadText(rawTextStr);
        if (!cleaned) continue;

        const sp = txt.startPoint ?? embeddedMtext?.insertionPoint;
        const ep = txt.endPoint ?? (ent as Partial<DwgAttribEntity>).alignmentPoint;
        const halign = txt.halign ?? 0;
        const valign = txt.valign ?? 0;
        const isAlignedNonLeft =
          (halign !== 0 || valign !== 0) && halign !== 3 && halign !== 5;
        const epValid =
          Boolean(ep && Number.isFinite(ep.x) && Number.isFinite(ep.y)) &&
          ((ep ? Math.hypot(ep.x, ep.y) > 1e-4 : false) ||
            !sp ||
            Math.hypot(sp.x, sp.y) < 1e-4);
        const rawAnchor = isAlignedNonLeft && epValid ? ep : sp ?? ep;
        if (!rawAnchor) continue;

        const basis = getOcsBasis(txt.extrusionDirection);
        const pos = toWorldPt(rawAnchor.x, rawAnchor.y, basis, ctx, txt.elevation ?? 0);
        const rawHeight = txt.textHeight || embeddedMtext?.rectHeight || 2.5;
        const h = Math.max(1e-4, rawHeight * Math.abs(ctx.sy));
        const baseRot = Number.isFinite(txt.rotation)
          ? (txt.rotation as number)
          : embeddedMtext?.direction &&
              (Math.abs(embeddedMtext.direction.x) > 1e-6 ||
                Math.abs(embeddedMtext.direction.y) > 1e-6)
            ? Math.atan2(embeddedMtext.direction.y, embeddedMtext.direction.x)
            : 0;
        const effRot = basis.isIdentity
          ? baseRot + ctx.rot
          : basis.isSimpleZMirror
            ? -baseRot + ctx.rot
            : ocsAngleToWcsAngle(baseRot, basis) + ctx.rot;

        let align: CanvasTextAlign = 'left';
        let baseline: CanvasTextBaseline = 'alphabetic';
        if (embeddedMtext?.attachmentPoint) {
          const mapped = mapAttachmentToCanvasAlign(embeddedMtext.attachmentPoint);
          align = mapped.align;
          baseline = mapped.baseline;
        } else {
          if (halign === 1 || halign === 4) align = 'center';
          else if (halign === 2) align = 'right';
          if (valign === 3) baseline = 'top';
          else if (valign === 2 || halign === 4) baseline = 'middle';
          else if (valign === 1) baseline = 'bottom';
        }
        pushTextPrimitive(pos.x, pos.y, cleaned, h, effRot, color, align, baseline);
      } else if (tp === 'MTEXT') {
        const mt = ent as DwgMTextEntity;
        const cleaned = cleanCadText(mt.text ?? '');
        if (!cleaned || !mt.insertionPoint) continue;
        const basis = getOcsBasis(mt.extrusionDirection);
        const pos = toWorldPt(
          mt.insertionPoint.x,
          mt.insertionPoint.y,
          basis,
          ctx,
          mt.insertionPoint.z ?? 0
        );
        const h = Math.max(1e-4, (mt.textHeight || 2.5) * Math.abs(ctx.sy));
        const baseRot =
          mt.direction && (Math.abs(mt.direction.x) > 1e-6 || Math.abs(mt.direction.y) > 1e-6)
            ? Math.atan2(mt.direction.y, mt.direction.x)
            : mt.rotation || 0;
        const effRot = basis.isIdentity
          ? baseRot + ctx.rot
          : basis.isSimpleZMirror
            ? -baseRot + ctx.rot
            : ocsAngleToWcsAngle(baseRot, basis) + ctx.rot;
        const { align, baseline } = mapAttachmentToCanvasAlign(mt.attachmentPoint);
        pushTextPrimitive(pos.x, pos.y, cleaned, h, effRot, color, align, baseline);
      } else if (tp === 'ARCALIGNEDTEXT') {
        const arcTxt = ent as DwgArcAlignedTextEntity;
        const cleaned = cleanCadText(arcTxt.text ?? '');
        if (!cleaned || !arcTxt.center || !Number.isFinite(arcTxt.radius)) continue;
        const basis = getOcsBasis(arcTxt.extrusionDirection);
        const sa = arcTxt.startAngle ?? 0;
        let ea = arcTxt.endAngle ?? sa + Math.PI / 2;
        while (ea <= sa) ea += Math.PI * 2;
        const midAng = (sa + ea) / 2;
        const r = Math.max(1e-4, arcTxt.radius + (arcTxt.offsetFromArc || 0));
        const pos = toWorldPt(
          arcTxt.center.x + Math.cos(midAng) * r,
          arcTxt.center.y + Math.sin(midAng) * r,
          basis,
          ctx,
          arcTxt.center.z ?? 0
        );
        const tangentRot =
          (basis.isSimpleZMirror ? -(midAng - Math.PI / 2) : midAng - Math.PI / 2) + ctx.rot;
        const h = Math.max(1e-4, (arcTxt.textSize || 2.5) * Math.abs(ctx.sy));
        pushTextPrimitive(pos.x, pos.y, cleaned, h, tangentRot, color, 'center', 'middle');
      } else if (tp === 'INSERT' || tp === 'MINSERT') {
        const ins = ent as DwgInsertEntity & { __blockHeaderHandle?: string };
        if (!ins.insertionPoint) continue;
        const blk =
          (ins.name ? blockMap.get(ins.name.trim().toLowerCase()) : undefined) ??
          (ins.__blockHeaderHandle
            ? blockHandleMap.get(normalizeHandle(ins.__blockHeaderHandle))
            : undefined);

        const cols = Math.max(1, Math.min(20, ins.columnCount || 1));
        const rows = Math.max(1, Math.min(20, ins.rowCount || 1));
        const colSp = ins.columnSpacing || 0;
        const rowSp = ins.rowSpacing || 0;
        const sx = Number.isFinite(ins.xScale) && ins.xScale !== 0 ? ins.xScale : 1;
        const sy = Number.isFinite(ins.yScale) && ins.yScale !== 0 ? ins.yScale : 1;
        const rot = ins.rotation || 0;
        const basis = getOcsBasis(ins.extrusionDirection);

        if (blk && blk.entities?.length && primitives.length < MAX_BLOCK_PRIMITIVES) {
          const baseX = blk.basePoint?.x ?? 0;
          const baseY = blk.basePoint?.y ?? 0;
          const cosR = Math.cos(rot);
          const sinR = Math.sin(rot);
          const blkLayer = ins.layer || ctx.blockLayerName;

          for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
              const gridX = c * colSp;
              const gridY = r * rowSp;
              const oxOcs = ins.insertionPoint.x + gridX * cosR - gridY * sinR;
              const oyOcs = ins.insertionPoint.y + gridX * sinR + gridY * cosR;

              let localTx: number;
              let localTy: number;
              let effSx = sx;
              const effSy = sy;
              let effRot = rot;
              if (basis.isIdentity) {
                localTx = oxOcs;
                localTy = oyOcs;
              } else if (basis.isSimpleZMirror) {
                localTx = -oxOcs;
                localTy = oyOcs;
                effSx = -sx;
                effRot = -rot;
              } else {
                const proj = ocsToWcs2D(oxOcs, oyOcs, ins.insertionPoint.z ?? 0, basis);
                localTx = proj.x;
                localTy = proj.y;
                effRot = ocsAngleToWcsAngle(rot, basis);
              }

              const shiftedBase = transformPoint2D(
                -baseX,
                -baseY,
                localTx,
                localTy,
                effSx,
                effSy,
                effRot
              );
              const nextCtx = composeTransform(
                ctx,
                shiftedBase.x,
                shiftedBase.y,
                effSx,
                effSy,
                effRot,
                ins.colorIndex,
                blkLayer,
                {
                  trueColor: ins.color,
                  hasTrueColor: Boolean((ins as DwgEntity & { __hasTrueColor?: boolean }).__hasTrueColor),
                  colorName: (ins as DwgEntity & { colorName?: string }).colorName,
                  resolvedColor: color,
                }
              );
              visitEntities(blk.entities, nextCtx);
            }
          }
        }

        if (Array.isArray(ins.attribs) && ins.attribs.length > 0) {
          const insHasTrue = Boolean((ins as DwgEntity & { __hasTrueColor?: boolean }).__hasTrueColor);
          const inheritIns = ins.colorIndex !== undefined && ins.colorIndex !== 0;
          visitEntities(ins.attribs as unknown as DwgEntity[], {
            ...ctx,
            blockColorIndex: inheritIns ? ins.colorIndex : ctx.blockColorIndex,
            blockTrueColor: inheritIns || insHasTrue ? ins.color : ctx.blockTrueColor,
            blockHasTrueColor: inheritIns || insHasTrue ? insHasTrue : ctx.blockHasTrueColor,
            blockColorName: (ins as DwgEntity & { colorName?: string }).colorName ?? ctx.blockColorName,
            blockResolvedColor: color,
            blockLayerName: ins.layer || ctx.blockLayerName,
            depth: ctx.depth + 1,
          });
        }
      } else if (tp === 'MLINE') {
        const ml = ent as DwgMLineEntity;
        const verts = ml.vertices;
        if (Array.isArray(verts) && verts.length >= 2) {
          const closed = Boolean((ml.flags ?? 0) & 2);
          const scale = Number.isFinite(ml.scale) && ml.scale !== 0 ? ml.scale : 1;
          const firstLines = verts[0]?.lines;
          const lineCount = Array.isArray(firstLines) && firstLines.length > 0 ? firstLines.length : 1;
          for (let li = 0; li < lineCount; li++) {
            const pts: Point2D[] = [];
            for (const v of verts) {
              if (!v?.vertex) continue;
              const offset = v.lines?.[li]?.segmentParams?.[0] ?? 0;
              const mx = v.miterDirection?.x ?? 0;
              const my = v.miterDirection?.y ?? 0;
              const wx = v.vertex.x + mx * offset * scale;
              const wy = v.vertex.y + my * offset * scale;
              pts.push(transformPoint2D(wx, wy, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot));
            }
            pushPolyline(pts, closed, color);
          }
        }
      } else if (tp === 'MULTILEADER') {
        const mldRaw = ent as DwgMultiLeaderEntity & {
          contextData?: {
            hasTextContent?: boolean;
            textString?: string;
            textLocation?: Point3D;
            textHeight?: number;
            textColor?: number;
            textRotation?: number;
            contentScale?: number;
            contentBasePosition?: Point3D;
            hasBlockContent?: boolean;
            blockContentId?: string;
            blockContentPosition?: Point3D;
            blockContentScale?: Point3D;
            blockContentRotation?: number;
            blockContentColor?: number;
            leaders?: Array<{
              doglegVectorSet?: boolean;
              doglegVector?: Point3D;
              doglegLength?: number;
              lastLeaderLinePoint?: Point3D;
              leaderLines?: Array<{ vertices?: Point3D[] }>;
            }>;
          };
        };
        const cd = mldRaw.contextData;
        const mldLineColor = resolveMLeaderColor(mldRaw.leaderLineColor, ent, color, ctx);
        const mldTextColor = resolveMLeaderColor(mldRaw.textColor ?? cd?.textColor, ent, color, ctx);
        const mldBlockColor = resolveMLeaderColor(
          mldRaw.blockContent?.color ?? mldRaw.blockContentColor ?? cd?.blockContentColor,
          ent,
          color,
          ctx
        );

        const sections =
          Array.isArray(mldRaw.leaderSections) && mldRaw.leaderSections.length > 0
            ? mldRaw.leaderSections
            : cd?.leaders ?? [];

        for (const sec of sections) {
          const lastPtRaw = sec.lastLeaderLinePoint;
          const lastPtWcs = lastPtRaw
            ? transformPoint2D(lastPtRaw.x, lastPtRaw.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
            : null;
          for (const line of sec.leaderLines ?? []) {
            if (Array.isArray(line.vertices) && line.vertices.length >= 2) {
              const pts = line.vertices.map((pt) =>
                transformPoint2D(pt.x, pt.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
              );
              if (lastPtWcs) {
                const tail = pts[pts.length - 1];
                if (Math.hypot(tail.x - lastPtWcs.x, tail.y - lastPtWcs.y) > 1e-4) {
                  pts.push(lastPtWcs);
                }
              }
              pushPolyline(pts, false, mldLineColor);
            }
          }
          // Render dogleg landing segment between lastLeaderLinePoint and annotation anchor
          if (lastPtRaw && sec.doglegVector && (mldRaw.doglegEnabled || sec.doglegVectorSet)) {
            const dLen =
              sec.doglegLength && Number.isFinite(sec.doglegLength) && sec.doglegLength > 0
                ? sec.doglegLength
                : mldRaw.doglegLength && Number.isFinite(mldRaw.doglegLength) && mldRaw.doglegLength > 0
                  ? mldRaw.doglegLength
                  : 0;
            if (dLen > 1e-6) {
              const vMag = Math.hypot(sec.doglegVector.x, sec.doglegVector.y) || 1;
              const pDogEnd = transformPoint2D(
                lastPtRaw.x + (sec.doglegVector.x / vMag) * dLen,
                lastPtRaw.y + (sec.doglegVector.y / vMag) * dLen,
                ctx.tx,
                ctx.ty,
                ctx.sx,
                ctx.sy,
                ctx.rot
              );
              if (lastPtWcs) {
                pushPolyline([lastPtWcs, pDogEnd], false, mldLineColor);
              }
            }
          }
        }

        const effectiveBlockContent =
          mldRaw.blockContent ??
          (cd?.hasBlockContent || cd?.blockContentId
            ? {
                blockContentId: cd.blockContentId,
                position: cd.blockContentPosition,
                scale: cd.blockContentScale,
                rotation: cd.blockContentRotation,
                color: cd.blockContentColor,
              }
            : undefined);

        // Block content (e.g. callout bubbles, grid markers, door tags inside MLEADER)
        if ((mldRaw.hasBlock || cd?.hasBlockContent || effectiveBlockContent) && effectiveBlockContent) {
          const bc = effectiveBlockContent;
          const handleKey = normalizeHandle(bc.blockContentId ?? mldRaw.blockContentId);
          const blk = handleKey ? blockHandleMap.get(handleKey) : undefined;
          let bp = bc.position ?? mldRaw.contentBasePosition ?? cd?.contentBasePosition;
          let bsx = (bc.scale?.x ?? mldRaw.blockContentScale?.x ?? 1);
          let bsy = (bc.scale?.y ?? mldRaw.blockContentScale?.y ?? 1);
          let brot = bc.rotation ?? mldRaw.blockContentRotation ?? 0;
          const cScale =
            (mldRaw.contentScale && mldRaw.contentScale > 0
              ? mldRaw.contentScale
              : cd?.contentScale && cd.contentScale > 0
                ? cd.contentScale
                : 1);

          // Fallback to 4x4 transformationMatrix when bc.position is missing or origin while matrix translates
          const tm = 'transformationMatrix' in bc ? bc.transformationMatrix : undefined;
          if (Array.isArray(tm) && tm.length === 16 && tm.every(Number.isFinite)) {
            const matTx = tm[3];
            const matTy = tm[7];
            const colTx = tm[12];
            const colTy = tm[13];
            const useMatTx = Math.abs(matTx) > Math.abs(colTx) || Math.abs(matTy) > Math.abs(colTy);
            const effMatTx = useMatTx ? matTx : colTx;
            const effMatTy = useMatTx ? matTy : colTy;
            if (!bp || (Math.abs(bp.x) < 1e-6 && Math.abs(bp.y) < 1e-6 && (Math.abs(effMatTx) > 1e-4 || Math.abs(effMatTy) > 1e-4))) {
              bp = { x: effMatTx, y: effMatTy, z: 0 };
            }
            if (Math.abs(bc.scale?.x ?? 0) < 1e-6 && (Math.abs(tm[0]) > 1e-6 || Math.abs(tm[4]) > 1e-6)) {
              bsx = Math.hypot(tm[0], useMatTx ? tm[4] : tm[1]);
              bsy = Math.hypot(useMatTx ? tm[1] : tm[4], tm[5]);
              if (Math.abs(brot) < 1e-6) {
                brot = Math.atan2(useMatTx ? tm[4] : tm[1], tm[0]);
              }
            }
          }

          if (blk?.entities?.length && bp) {
            const effSx = bsx * cScale;
            const effSy = bsy * cScale;
            const baseX = blk.basePoint?.x ?? 0;
            const baseY = blk.basePoint?.y ?? 0;
            const shifted = transformPoint2D(-baseX, -baseY, bp.x, bp.y, effSx, effSy, brot);
            const nextCtx = composeTransform(
              ctx,
              shifted.x,
              shifted.y,
              effSx,
              effSy,
              brot,
              mldRaw.colorIndex,
              mldRaw.layer || ctx.blockLayerName,
              { resolvedColor: mldBlockColor }
            );
            visitEntities(blk.entities, nextCtx);
          }
          if (Array.isArray(mldRaw.blockAttributes) && mldRaw.blockAttributes.length > 0 && bp) {
            const h = Math.max(1e-4, (mldRaw.textHeight || cd?.textHeight || 2.5) * Math.abs(ctx.sy));
            let attrOffset = 0;
            for (const attr of mldRaw.blockAttributes) {
              const attrTxt = cleanCadText(attr?.text ?? '');
              if (!attrTxt) continue;
              const pos = transformPoint2D(
                bp.x,
                bp.y - attrOffset * h * 1.35,
                ctx.tx,
                ctx.ty,
                ctx.sx,
                ctx.sy,
                ctx.rot
              );
              pushTextPrimitive(pos.x, pos.y, attrTxt, h, ctx.rot, mldTextColor, 'center', 'middle');
              attrOffset++;
            }
          }
        }

        const cleaned = cleanCadText(mldRaw.textContent ?? cd?.textString ?? '');
        const anchorPt = mldRaw.textAnchor ?? mldRaw.contentBasePosition ?? cd?.textLocation ?? cd?.contentBasePosition;
        if (cleaned && anchorPt) {
          const pos = transformPoint2D(
            anchorPt.x,
            anchorPt.y,
            ctx.tx,
            ctx.ty,
            ctx.sx,
            ctx.sy,
            ctx.rot
          );
          const h = Math.max(1e-4, (mldRaw.textHeight || cd?.textHeight || 2.5) * Math.abs(ctx.sy));
          pushTextPrimitive(
            pos.x,
            pos.y,
            cleaned,
            h,
            (mldRaw.textRotation || cd?.textRotation || 0) + ctx.rot,
            mldTextColor,
            'left',
            'middle'
          );
        }
      } else if (tp === 'ACAD_TABLE') {
        const tbl = ent as DwgTableEntity;
        let renderedFromBlock = false;
        if (tbl.blockRecordHandle) {
          const tblKey = normalizeHandle(tbl.blockRecordHandle);
          const tblBlk =
            (tblKey ? blockHandleMap.get(tblKey) : undefined) ??
            Array.from(blockMap.values()).find((b) => b.handle === tbl.blockRecordHandle);
          if (tblBlk?.entities?.length) {
            visitEntities(tblBlk.entities, {
              ...ctx,
              blockColorIndex: tbl.colorIndex,
              blockResolvedColor: color,
              blockLayerName: tbl.layer || ctx.blockLayerName,
              depth: ctx.depth + 1,
            });
            renderedFromBlock = true;
          }
        }
        if (!renderedFromBlock && tbl.startPoint && Array.isArray(tbl.rowHeightArr) && Array.isArray(tbl.columnWidthArr)) {
          const totalW = tbl.columnWidthArr.reduce((acc, w) => acc + (w || 0), 0);
          const totalH = tbl.rowHeightArr.reduce((acc, h) => acc + (h || 0), 0);
          const dirX = tbl.directionVector?.x ?? 1;
          const dirY = tbl.directionVector?.y ?? 0;
          const rotTbl = Math.hypot(dirX, dirY) > 1e-6 ? Math.atan2(dirY, dirX) : 0;
          const tblPt = (lx: number, ly: number) => {
            const cos = Math.cos(rotTbl);
            const sin = Math.sin(rotTbl);
            const wx = tbl.startPoint.x + lx * cos - ly * sin;
            const wy = tbl.startPoint.y + lx * sin + ly * cos;
            return transformPoint2D(wx, wy, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          };
          if (totalW > 0 && totalH > 0) {
            let accY = 0;
            for (let r = 0; r <= tbl.rowHeightArr.length; r++) {
              pushPolyline([tblPt(0, -accY), tblPt(totalW, -accY)], false, color);
              if (r < tbl.rowHeightArr.length) accY += tbl.rowHeightArr[r] || 0;
            }
            let accX = 0;
            for (let c = 0; c <= tbl.columnWidthArr.length; c++) {
              pushPolyline([tblPt(accX, 0), tblPt(accX, -totalH)], false, color);
              if (c < tbl.columnWidthArr.length) accX += tbl.columnWidthArr[c] || 0;
            }

            // Render table cell text entries when cells array is populated
            if (Array.isArray(tbl.cells) && tbl.cells.length > 0) {
              const nCols = tbl.columnCount || tbl.columnWidthArr.length;
              let yCur = 0;
              for (let r = 0; r < tbl.rowHeightArr.length; r++) {
                const rowH = tbl.rowHeightArr[r] || 0;
                let xCur = 0;
                for (let c = 0; c < tbl.columnWidthArr.length; c++) {
                  const colW = tbl.columnWidthArr[c] || 0;
                  const cell = tbl.cells[r * nCols + c];
                  const cellText = cleanCadText(cell?.text ?? cell?.attrText ?? '');
                  if (cellText && rowH > 0 && colW > 0) {
                    const centerPt = tblPt(xCur + colW * 0.5, -(yCur + rowH * 0.5));
                    const rawH = cell.textHeight && cell.textHeight > 0 ? cell.textHeight : rowH * 0.45;
                    const h = Math.max(1e-4, Math.min(rawH, rowH * 0.8) * Math.abs(ctx.sy));
                    pushTextPrimitive(
                      centerPt.x,
                      centerPt.y,
                      cellText,
                      h,
                      (cell.rotation || 0) + rotTbl + ctx.rot,
                      color,
                      'center',
                      'middle'
                    );
                  }
                  xCur += colW;
                }
                yCur += rowH;
              }
            }
          }
        }
      } else if (tp === 'TOLERANCE') {
        const tol = ent as DwgToleranceEntity;
        const cleaned = cleanCadText((tol.text ?? '').replace(/%%v/gi, ' | '));
        if (cleaned && tol.insertionPoint) {
          const basis = getOcsBasis(tol.extrusionDirection);
          const pos = toWorldPt(
            tol.insertionPoint.x,
            tol.insertionPoint.y,
            basis,
            ctx,
            tol.insertionPoint.z ?? 0
          );
          const rot =
            tol.xAxisDirection &&
            (Math.abs(tol.xAxisDirection.x) > 1e-6 || Math.abs(tol.xAxisDirection.y) > 1e-6)
              ? Math.atan2(tol.xAxisDirection.y, tol.xAxisDirection.x) + ctx.rot
              : ctx.rot;
          pushTextPrimitive(pos.x, pos.y, cleaned, 2.5 * Math.abs(ctx.sy), rot, color, 'left', 'middle');
        }
      } else if (tp === 'SECTION') {
        const sec = ent as DwgSectionEntity;
        if (Array.isArray(sec.vertices) && sec.vertices.length >= 2) {
          const pts = sec.vertices.map((pt) =>
            transformPoint2D(pt.x, pt.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
          );
          pushPolyline(pts, false, color);
          const secName = cleanCadText(sec.name ?? '');
          if (secName) {
            const firstPt = pts[0];
            pushTextPrimitive(firstPt.x, firstPt.y, secName, 2.5 * Math.abs(ctx.sy), ctx.rot, color);
          }
        }
        if (Array.isArray(sec.backLineVertices) && sec.backLineVertices.length >= 2) {
          const backPts = sec.backLineVertices.map((pt) =>
            transformPoint2D(pt.x, pt.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
          );
          pushPolyline(backPts, false, color);
        }
      } else if (tp === 'IMAGE' || tp === 'WIPEOUT') {
        const img = ent as DwgImageEntity | DwgWipeoutEntity;
        if (img.position && img.uPixel && img.vPixel) {
          const w = Math.max(1, img.imageSize?.x || 1);
          const h = Math.max(1, img.imageSize?.y || 1);
          const p0 = transformPoint2D(img.position.x, img.position.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          const ux = img.uPixel.x * w;
          const uy = img.uPixel.y * w;
          const vx = img.vPixel.x * h;
          const vy = img.vPixel.y * h;
          if (
            tp === 'WIPEOUT' &&
            Array.isArray(img.clippingBoundaryPath) &&
            img.clippingBoundaryPath.length >= 3
          ) {
            const isUnitSpace = img.clippingBoundaryPath.every(
              (cp) => Math.abs(cp.x) <= 1.5 && Math.abs(cp.y) <= 1.5
            );
            const poly = img.clippingBoundaryPath.map((cp) => {
              const fu = isUnitSpace ? cp.x + 0.5 : (cp.x + 0.5) / w;
              const fv = isUnitSpace ? 0.5 - cp.y : (h - 0.5 - cp.y) / h;
              const wx = img.position.x + fu * ux + fv * vx;
              const wy = img.position.y + fu * uy + fv * vy;
              return transformPoint2D(wx, wy, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
            });
            pushPolyline(poly, true, color);
          } else {
            const p1 = transformPoint2D(
              img.position.x + ux,
              img.position.y + uy,
              ctx.tx,
              ctx.ty,
              ctx.sx,
              ctx.sy,
              ctx.rot
            );
            const p2 = transformPoint2D(
              img.position.x + ux + vx,
              img.position.y + uy + vy,
              ctx.tx,
              ctx.ty,
              ctx.sx,
              ctx.sy,
              ctx.rot
            );
            const p3 = transformPoint2D(
              img.position.x + vx,
              img.position.y + vy,
              ctx.tx,
              ctx.ty,
              ctx.sx,
              ctx.sy,
              ctx.rot
            );
            pushPolyline([p0, p1, p2, p3], true, color);
          }
        }
      } else if (tp === 'OLE2FRAME' || tp === 'OLEFRAME') {
        const ole = ent as DwgOle2FrameEntity;
        if (ole.leftUpPoint && ole.rightDownPoint) {
          const p0 = transformPoint2D(ole.leftUpPoint.x, ole.leftUpPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          const p1 = transformPoint2D(ole.rightDownPoint.x, ole.leftUpPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          const p2 = transformPoint2D(ole.rightDownPoint.x, ole.rightDownPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          const p3 = transformPoint2D(ole.leftUpPoint.x, ole.rightDownPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          pushPolyline([p0, p1, p2, p3], true, color);
        }
      } else if (tp === 'DIMENSION') {
        const dim = ent as DwgDimensionEntity;
        const dimBlk = dim.name ? blockMap.get(dim.name.trim().toLowerCase()) : undefined;
        const dimTypeBase = (dim.dimensionType ?? 0) & 7;
        const isAngular =
          dimTypeBase === 2 ||
          dimTypeBase === 5 ||
          dim.subclassMarker === 'AcDb3PointAngularDimension' ||
          dim.subclassMarker === 'AcDb2LineAngularDimension';
        const dimLabel = formatDimLabel(dim, isAngular, dimTypeBase);

        let dimBlockRendered = false;
        if (dimBlk && dimBlk.entities?.length) {
          const beforePrimCount = primitives.length;
          const beforeTextCount = rawTexts.length;
          visitEntities(dimBlk.entities, {
            ...ctx,
            blockColorIndex: dim.colorIndex,
            blockTrueColor: dim.color,
            blockHasTrueColor: Boolean((dim as DwgEntity & { __hasTrueColor?: boolean }).__hasTrueColor),
            blockResolvedColor: color,
            blockLayerName: dim.layer || ctx.blockLayerName,
            depth: ctx.depth + 1,
          });
          if (primitives.length > beforePrimCount) {
            dimBlockRendered = true;
            // Ensure dimension measurement label renders even if *D block omitted text entity
            if (rawTexts.length === beforeTextCount && dimLabel && dim.textPoint) {
              const txPt = transformPoint2D(
                dim.textPoint.x,
                dim.textPoint.y,
                ctx.tx,
                ctx.ty,
                ctx.sx,
                ctx.sy,
                ctx.rot
              );
              const estH =
                Number.isFinite(dim.measurement) && (dim.measurement ?? 0) > 0 && !isAngular
                  ? Math.max(1e-4, (dim.measurement as number) * 0.05)
                  : 2.5;
              pushTextPrimitive(txPt.x, txPt.y, dimLabel, estH, (dim.textRotation || 0) + ctx.rot, color, 'center', 'middle');
            }
          }
        }
        if (dimBlockRendered) {
          // Rendered cleanly from *D anonymous block
        } else if (isAngular) {
          const vcRaw =
            ('centerPoint' in dim && dim.centerPoint ? dim.centerPoint : undefined) ??
            dim.definitionPoint;
          const p1Raw = 'subDefinitionPoint1' in dim ? dim.subDefinitionPoint1 : undefined;
          const p2Raw = 'subDefinitionPoint2' in dim ? dim.subDefinitionPoint2 : undefined;
          const arcRaw =
            ('arcPoint' in dim && dim.arcPoint ? dim.arcPoint : undefined) ?? dim.definitionPoint;
          if (vcRaw && p1Raw && p2Raw) {
            const vc = transformPoint2D(vcRaw.x, vcRaw.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
            const p1 = transformPoint2D(p1Raw.x, p1Raw.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
            const p2 = transformPoint2D(p2Raw.x, p2Raw.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
            pushPolyline([vc, p1], false, color);
            pushPolyline([vc, p2], false, color);
            const arcPt = arcRaw
              ? transformPoint2D(arcRaw.x, arcRaw.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
              : p2;
            const r = Math.hypot(arcPt.x - vc.x, arcPt.y - vc.y);
            if (r > 1e-6) {
              const a1 = Math.atan2(p1.y - vc.y, p1.x - vc.x);
              let a2 = Math.atan2(p2.y - vc.y, p2.x - vc.x);
              while (a2 < a1) a2 += Math.PI * 2;
              if (a2 - a1 > Math.PI) a2 -= Math.PI * 2;
              const arcPts: Point2D[] = [];
              for (let s = 0; s <= 16; s++) {
                const ang = a1 + ((a2 - a1) * s) / 16;
                arcPts.push({ x: vc.x + Math.cos(ang) * r, y: vc.y + Math.sin(ang) * r });
              }
              pushPolyline(arcPts, false, color);
            }
            if (dimLabel) {
              const txPt = dim.textPoint
                ? transformPoint2D(dim.textPoint.x, dim.textPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
                : arcPt;
              pushTextPrimitive(
                txPt.x,
                txPt.y,
                dimLabel,
                Math.max(1e-4, r * 0.14),
                (dim.textRotation || 0) + ctx.rot,
                color,
                'center',
                'middle'
              );
            }
          }
        } else if (
          dimTypeBase === 3 ||
          dimTypeBase === 4 ||
          dim.subclassMarker === 'AcDbRadialDimension' ||
          dim.subclassMarker === 'AcDbDiametricDimension'
        ) {
          const cpRaw =
            'centerPoint' in dim && dim.centerPoint ? dim.centerPoint : dim.definitionPoint;
          const dpRaw = dim.definitionPoint ?? cpRaw;
          if (cpRaw && dpRaw) {
            const cp = transformPoint2D(cpRaw.x, cpRaw.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
            const dp = transformPoint2D(dpRaw.x, dpRaw.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
            pushPolyline([cp, dp], false, color);
            const span = Math.max(1e-4, Math.hypot(dp.x - cp.x, dp.y - cp.y));
            if (dimLabel) {
              const txPt = dim.textPoint
                ? transformPoint2D(dim.textPoint.x, dim.textPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
                : { x: (cp.x + dp.x) / 2, y: (cp.y + dp.y) / 2 };
              pushTextPrimitive(
                txPt.x,
                txPt.y,
                dimLabel,
                span * 0.14,
                (dim.textRotation || 0) + ctx.rot,
                color,
                'center',
                'middle'
              );
            }
          }
        } else if (
          'subDefinitionPoint1' in dim &&
          'subDefinitionPoint2' in dim &&
          dim.subDefinitionPoint1 &&
          dim.subDefinitionPoint2
        ) {
          const p1 = transformPoint2D(
            dim.subDefinitionPoint1.x,
            dim.subDefinitionPoint1.y,
            ctx.tx,
            ctx.ty,
            ctx.sx,
            ctx.sy,
            ctx.rot
          );
          const p2 = transformPoint2D(
            dim.subDefinitionPoint2.x,
            dim.subDefinitionPoint2.y,
            ctx.tx,
            ctx.ty,
            ctx.sx,
            ctx.sy,
            ctx.rot
          );
          if (dimTypeBase === 6 || dim.subclassMarker === 'AcDbOrdinateDimension') {
            pushPolyline([p1, p2], false, color);
          } else if (dim.definitionPoint) {
            const defPt = transformPoint2D(
              dim.definitionPoint.x,
              dim.definitionPoint.y,
              ctx.tx,
              ctx.ty,
              ctx.sx,
              ctx.sy,
              ctx.rot
            );
            const rotAngle =
              dimTypeBase === 1 || dim.subclassMarker === 'AcDbAlignedDimension'
                ? Math.atan2(p2.y - p1.y, p2.x - p1.x)
                : (('rotationAngle' in dim ? dim.rotationAngle : 0) ?? 0) + ctx.rot;
            const ux = Math.cos(rotAngle);
            const uy = Math.sin(rotAngle);
            const proj1Dist = (p1.x - defPt.x) * ux + (p1.y - defPt.y) * uy;
            const proj2Dist = (p2.x - defPt.x) * ux + (p2.y - defPt.y) * uy;
            const d1 = { x: defPt.x + ux * proj1Dist, y: defPt.y + uy * proj1Dist };
            const d2 = { x: defPt.x + ux * proj2Dist, y: defPt.y + uy * proj2Dist };
            if (Math.hypot(d1.x - p1.x, d1.y - p1.y) > 1e-6) pushPolyline([p1, d1], false, color);
            if (Math.hypot(d2.x - p2.x, d2.y - p2.y) > 1e-6) pushPolyline([p2, d2], false, color);
            pushPolyline([d1, d2], false, color);
          } else {
            pushPolyline([p1, p2], false, color);
          }
          if (dimLabel) {
            const txPt = dim.textPoint
              ? transformPoint2D(dim.textPoint.x, dim.textPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
              : { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
            const span = Math.max(1e-4, Math.hypot(p2.x - p1.x, p2.y - p1.y));
            pushTextPrimitive(
              txPt.x,
              txPt.y,
              dimLabel,
              span * 0.06,
              (dim.textRotation || 0) + ctx.rot,
              color,
              'center',
              'middle'
            );
          }
        } else if (dim.definitionPoint && dim.textPoint) {
          const p1 = transformPoint2D(
            dim.definitionPoint.x,
            dim.definitionPoint.y,
            ctx.tx,
            ctx.ty,
            ctx.sx,
            ctx.sy,
            ctx.rot
          );
          const p2 = transformPoint2D(
            dim.textPoint.x,
            dim.textPoint.y,
            ctx.tx,
            ctx.ty,
            ctx.sx,
            ctx.sy,
            ctx.rot
          );
          pushPolyline([p1, p2], false, color);
          if (dimLabel) {
            pushTextPrimitive(
              p2.x,
              p2.y,
              dimLabel,
              Math.max(1e-4, Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.08),
              (dim.textRotation || 0) + ctx.rot,
              color,
              'center',
              'middle'
            );
          }
        }
      }
    }
  };

  // Collect ALL *Model_Space & *Paper_Space block headers (duplicate *Model_Space records occur in some DXFs/DWGs)
  const identityCtx: FlattenContext = { tx: 0, ty: 0, sx: 1, sy: 1, rot: 0, depth: 0 };
  const modelSpaceBlocks: DwgBlockRecordTableEntry[] = [];
  const modelSpaceHandleSet = new Set<string>();
  const otherBlockHandleSet = new Set<string>();
  const paperSpaceBlocks: DwgEntity[][] = [];
  for (const blk of db.tables?.BLOCK_RECORD?.entries ?? []) {
    const lowName = blk?.name?.trim().toLowerCase() ?? '';
    const nh = normalizeHandle(blk?.handle);
    if (lowName === '*model_space') {
      modelSpaceBlocks.push(blk);
      if (nh) modelSpaceHandleSet.add(nh);
    } else if (lowName.startsWith('*paper_space')) {
      if (nh) otherBlockHandleSet.add(nh);
      if (blk.entities?.length) {
        paperSpaceBlocks.push(blk.entities);
      }
    } else if (nh) {
      otherBlockHandleSet.add(nh);
    }
  }
  const countDrawableEntities = (arr: DwgEntity[]) =>
    arr.reduce((acc, e) => (e && e.type !== 'VIEWPORT' ? acc + 1 : acc), 0);
  paperSpaceBlocks.sort((a, b) => countDrawableEntities(b) - countDrawableEntities(a));

  const resetCollection = () => {
    primitives.length = 0;
    rawTexts.length = 0;
    deferredRays.length = 0;
    deferredPoints.length = 0;
    totalRecordedPts = 0;
    sampleStride = 1;
    rawMinX = Infinity;
    rawMaxX = -Infinity;
    rawMinY = Infinity;
    rawMaxY = -Infinity;
    sampleXs.length = 0;
    sampleYs.length = 0;
  };

  const visitModelSpace = () => {
    const seenHandles = new Set<string>();
    const seenObjs = new Set<object>();
    let visitedModelEntities = 0;
    for (const blk of modelSpaceBlocks) {
      if (!blk.entities?.length) continue;
      const batch: DwgEntity[] = [];
      for (const e of blk.entities) {
        if (!e || seenObjs.has(e)) continue;
        const nh = normalizeHandle(e?.handle);
        if (nh && seenHandles.has(nh)) continue;
        seenObjs.add(e);
        if (nh) seenHandles.add(nh);
        batch.push(e);
      }
      if (batch.length > 0) {
        visitedModelEntities += batch.length;
        visitEntities(batch, identityCtx);
      }
    }
    // Also merge any unvisited entities belonging to *Model_Space (or top-level recovered entities with valid handle)
    if (Array.isArray(db.entities) && db.entities.length > 0) {
      if (visitedModelEntities === 0) {
        visitEntities(db.entities, identityCtx);
      } else {
        const extras: DwgEntity[] = [];
        for (const e of db.entities) {
          if (!e || seenObjs.has(e)) continue;
          const nh = normalizeHandle(e?.handle);
          if (nh && seenHandles.has(nh)) continue;
          const isRecovered = Boolean((e as { __recoveredModel?: boolean }).__recoveredModel);
          const ownerNh = normalizeHandle((e as { ownerBlockRecordSoftId?: string }).ownerBlockRecordSoftId);
          if (otherBlockHandleSet.has(ownerNh)) continue;
          const belongsToModel = isRecovered || (ownerNh ? modelSpaceHandleSet.has(ownerNh) : Boolean(nh));
          if (!belongsToModel) continue;
          seenObjs.add(e);
          if (nh) seenHandles.add(nh);
          extras.push(e);
        }
        if (extras.length > 0) visitEntities(extras, identityCtx);
      }
    }
  };

  const visitPaperSpace = () => {
    for (const psEntities of paperSpaceBlocks) {
      visitEntities(psEntities, identityCtx);
      if (primitives.length > 0 || deferredRays.length > 0) break;
    }
  };

  const runPass = () => {
    visitModelSpace();

    // Smart Paper Space fallback when Model Space is empty or holds only 1-2 viewport placeholders while Paper Space is populated
    if (primitives.length <= 2 && deferredRays.length === 0 && paperSpaceBlocks.length > 0) {
      const savedLen = primitives.length;
      if (savedLen === 0) {
        visitPaperSpace();
      } else {
        const firstPaper = paperSpaceBlocks.find((arr) => arr.filter((e) => e.type !== 'VIEWPORT').length >= 3);
        if (firstPaper) {
          resetCollection();
          visitEntities(firstPaper, identityCtx);
        }
      }
    }

    if (primitives.length === 0 && deferredRays.length === 0) {
      for (const blk of blockMap.values()) {
        if (blk.entities?.length) {
          visitEntities(blk.entities, identityCtx);
        }
      }
    }
  };

  runPass();
  if (primitives.length === 0 && deferredRays.length === 0) {
    includeHiddenLayers = true;
    runPass();
  }

  // Fallback anchor points when drawing consists strictly of construction RAY/XLINE entities
  if (totalRecordedPts === 0 && deferredRays.length > 0) {
    for (const r of deferredRays) {
      recordPoint(r.origin.x, r.origin.y);
      const stepLen = 50;
      const dLen = Math.hypot(r.dir.x, r.dir.y) || 1;
      recordPoint(r.origin.x + (r.dir.x / dLen) * stepLen, r.origin.y + (r.dir.y / dLen) * stepLen);
    }
  }

  // Compute robust bounding box (fallback to header EXTMIN/EXTMAX if empty)
  let bounds = computeRobustBoundsFromSamples(
    rawMinX,
    rawMaxX,
    rawMinY,
    rawMaxY,
    sampleXs,
    sampleYs,
    totalRecordedPts
  );
  if (!bounds) {
    const extMin = db.header?.EXTMIN;
    const extMax = db.header?.EXTMAX;
    if (
      extMin &&
      extMax &&
      Number.isFinite(extMin.x) &&
      Number.isFinite(extMax.x) &&
      extMax.x > extMin.x &&
      extMax.y > extMin.y
    ) {
      bounds = {
        minX: extMin.x,
        minY: extMin.y,
        maxX: extMax.x,
        maxY: extMax.y,
        width: extMax.x - extMin.x,
        height: extMax.y - extMin.y,
      };
    } else {
      bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 };
    }
  }

  // Add clean 4% margin around the CAD drawing sheet
  const pad = Math.max(bounds.width, bounds.height) * 0.04;
  const paddedBounds: CadWorldBounds = {
    minX: bounds.minX - pad,
    minY: bounds.minY - pad,
    maxX: bounds.maxX + pad,
    maxY: bounds.maxY + pad,
    width: bounds.width + pad * 2,
    height: bounds.height + pad * 2,
  };

  // Emit crisp crosshair markers for AutoCAD POINT entities after bounds are known
  if (deferredPoints.length > 0 && primitives.length < MAX_PRIMITIVES) {
    const ptArm = Math.max(bounds.width, bounds.height) * 0.004;
    for (const pt of deferredPoints) {
      if (primitives.length >= MAX_PRIMITIVES) break;
      pushPolyline([{ x: pt.x - ptArm, y: pt.y }, { x: pt.x + ptArm, y: pt.y }], false, pt.color);
      pushPolyline([{ x: pt.x, y: pt.y - ptArm }, { x: pt.x, y: pt.y + ptArm }], false, pt.color);
    }
  }

  // Clip infinite/half-infinite XLINE & RAY construction lines cleanly to finalized paddedBounds
  for (const r of deferredRays) {
    if (primitives.length >= MAX_PRIMITIVES) break;
    const clipped = clipLineToBounds2D(r.origin.x, r.origin.y, r.dir.x, r.dir.y, paddedBounds, r.isRay);
    if (clipped) {
      pushPolyline([clipped[0], clipped[1]], false, r.color);
    }
  }

  const aspectRatio = paddedBounds.width / Math.max(1e-9, paddedBounds.height);

  // Convert CAD world coordinates (Y-up) into normalized canvas coordinates [0..1] (Y-down)
  const invPbW = 1 / Math.max(1e-9, paddedBounds.width);
  const invPbH = 1 / Math.max(1e-9, paddedBounds.height);
  const pbMinX = paddedBounds.minX;
  const pbMaxY = paddedBounds.maxY;
  const toNormX = (wx: number) => (wx - pbMinX) * invPbW;
  const toNormY = (wy: number) => (pbMaxY - wy) * invPbH;

  // Build dense normalized snap vector segments (including POLYLINE, CIRCLE octant chords, and ARC chords)
  // Pass 1 counts strictly eligible segments (>= 0.0012 normalized span) so dense hatch micro-chords never dilute sampling!
  const vectorSegments: PdfVectorSegment[] = [];
  const MAX_SNAP_SEGMENTS = 24000;
  const MIN_SNAP_NORM = 0.0012;
  const CIRCLE_SNAP_STEPS = 8;
  const ARC_SNAP_STEPS = 6;
  let eligibleSnapSegs = 0;

  for (let i = 0; i < primitives.length; i++) {
    const prim = primitives[i];
    if (prim.kind === 'POLYLINE') {
      const coords = prim.coords;
      const numPts = coords.length >> 1;
      if (numPts < 2) continue;
      // Quick bbox rejection for tiny detail polylines
      const bboxSpan = Math.hypot((prim.maxX - prim.minX) * invPbW, (prim.maxY - prim.minY) * invPbH);
      if (bboxSpan < MIN_SNAP_NORM) continue;
      const limit = prim.closed ? numPts : numPts - 1;
      for (let k = 0; k < limit; k++) {
        const nextIdx = (k + 1) % numPts;
        const dx = (coords[nextIdx * 2] - coords[k * 2]) * invPbW;
        const dy = (coords[k * 2 + 1] - coords[nextIdx * 2 + 1]) * invPbH;
        if (Math.hypot(dx, dy) >= MIN_SNAP_NORM) eligibleSnapSegs++;
      }
    } else if (prim.kind === 'CIRCLE') {
      const chordW = 2 * prim.r * Math.sin(Math.PI / CIRCLE_SNAP_STEPS);
      if (chordW * Math.max(invPbW, invPbH) >= MIN_SNAP_NORM) {
        eligibleSnapSegs += CIRCLE_SNAP_STEPS;
      }
    } else if (prim.kind === 'ARC') {
      const span = Math.max(1e-4, prim.endAngle - prim.startAngle);
      const stepAng = span / ARC_SNAP_STEPS;
      const chordW = 2 * prim.r * Math.sin(stepAng * 0.5);
      if (chordW * Math.max(invPbW, invPbH) >= MIN_SNAP_NORM) {
        eligibleSnapSegs += ARC_SNAP_STEPS;
      }
    }
  }

  const sampleAccStep = eligibleSnapSegs > MAX_SNAP_SEGMENTS ? MAX_SNAP_SEGMENTS : 1;
  const sampleDenom = eligibleSnapSegs > MAX_SNAP_SEGMENTS ? eligibleSnapSegs : 1;
  let sampleAcc = sampleDenom;

  const tryPushSnapSeg = (x1: number, y1: number, x2: number, y2: number, lenNorm: number) => {
    sampleAcc += sampleAccStep;
    if (sampleAcc < sampleDenom) return;
    sampleAcc -= sampleDenom;
    if (x1 < -0.02 || x1 > 1.02 || x2 < -0.02 || x2 > 1.02 || y1 < -0.02 || y1 > 1.02 || y2 < -0.02 || y2 > 1.02) {
      return;
    }
    vectorSegments.push({
      p1: { x: Math.max(0, Math.min(1, x1)), y: Math.max(0, Math.min(1, y1)) },
      p2: { x: Math.max(0, Math.min(1, x2)), y: Math.max(0, Math.min(1, y2)) },
      lengthNorm: lenNorm,
    });
  };

  for (let i = 0; i < primitives.length; i++) {
    if (vectorSegments.length >= MAX_SNAP_SEGMENTS) break;
    const prim = primitives[i];
    if (prim.kind === 'POLYLINE') {
      const bboxSpan = Math.hypot((prim.maxX - prim.minX) * invPbW, (prim.maxY - prim.minY) * invPbH);
      if (bboxSpan < MIN_SNAP_NORM) continue;
      const coords = prim.coords;
      const numPts = coords.length >> 1;
      if (numPts < 2) continue;
      const limit = prim.closed ? numPts : numPts - 1;
      for (let k = 0; k < limit; k++) {
        const nextIdx = (k + 1) % numPts;
        const x1 = toNormX(coords[k * 2]);
        const y1 = toNormY(coords[k * 2 + 1]);
        const x2 = toNormX(coords[nextIdx * 2]);
        const y2 = toNormY(coords[nextIdx * 2 + 1]);
        const lenNorm = Math.hypot(x2 - x1, y2 - y1);
        if (lenNorm < MIN_SNAP_NORM) continue;
        tryPushSnapSeg(x1, y1, x2, y2, lenNorm);
        if (vectorSegments.length >= MAX_SNAP_SEGMENTS) break;
      }
    } else if (prim.kind === 'CIRCLE') {
      const chordW = 2 * prim.r * Math.sin(Math.PI / CIRCLE_SNAP_STEPS);
      if (chordW * Math.max(invPbW, invPbH) < MIN_SNAP_NORM) continue;
      let prevX = toNormX(prim.cx + prim.r);
      let prevY = toNormY(prim.cy);
      for (let s = 1; s <= CIRCLE_SNAP_STEPS; s++) {
        const ang = (s / CIRCLE_SNAP_STEPS) * Math.PI * 2;
        const nx = toNormX(prim.cx + Math.cos(ang) * prim.r);
        const ny = toNormY(prim.cy + Math.sin(ang) * prim.r);
        const lenNorm = Math.hypot(nx - prevX, ny - prevY);
        if (lenNorm >= MIN_SNAP_NORM) {
          tryPushSnapSeg(prevX, prevY, nx, ny, lenNorm);
          if (vectorSegments.length >= MAX_SNAP_SEGMENTS) break;
        }
        prevX = nx;
        prevY = ny;
      }
    } else if (prim.kind === 'ARC') {
      const span = Math.max(1e-4, prim.endAngle - prim.startAngle);
      const stepAng = span / ARC_SNAP_STEPS;
      const chordW = 2 * prim.r * Math.sin(stepAng * 0.5);
      if (chordW * Math.max(invPbW, invPbH) < MIN_SNAP_NORM) continue;
      let prevX = toNormX(prim.cx + Math.cos(prim.startAngle) * prim.r);
      let prevY = toNormY(prim.cy + Math.sin(prim.startAngle) * prim.r);
      for (let s = 1; s <= ARC_SNAP_STEPS; s++) {
        const ang = prim.startAngle + stepAng * s;
        const nx = toNormX(prim.cx + Math.cos(ang) * prim.r);
        const ny = toNormY(prim.cy + Math.sin(ang) * prim.r);
        const lenNorm = Math.hypot(nx - prevX, ny - prevY);
        if (lenNorm >= MIN_SNAP_NORM) {
          tryPushSnapSeg(prevX, prevY, nx, ny, lenNorm);
          if (vectorSegments.length >= MAX_SNAP_SEGMENTS) break;
        }
        prevX = nx;
        prevY = ny;
      }
    }
  }

  onProgress?.({
    percent: 89,
    stage: 'PACKING_GPU_BUFFERS',
    metrics: {
      fileSizeBytes,
      primitiveCount: primitives.length,
      textCount: rawTexts.length,
      snapSegmentCount: vectorSegments.length,
    },
  });

  const intersections = computeSegmentIntersectionsFast(vectorSegments, 8000, 4000);
  const spatialIndex = options?.skipSpatialIndex
    ? (null as unknown as SpatialGridIndex)
    : new SpatialGridIndex(vectorSegments, intersections, { gridSize: 64 });

  const {
    gpuLineCoords,
    gpuLineColors,
    gpuLineVertexCount,
    gpuFillCoords,
    gpuFillColors,
    gpuFillVertexCount,
  } = packDwgSceneGpuBuffers(primitives, paddedBounds, (packed, total) => {
    const ratio = total > 0 ? packed / total : 0;
    onProgress?.({
      percent: 90 + Math.round(ratio * 7),
      stage: 'PACKING_GPU_BUFFERS',
      metrics: {
        fileSizeBytes,
        primitiveCount: primitives.length,
        textCount: rawTexts.length,
        snapSegmentCount: vectorSegments.length,
        intersectionCount: intersections.length,
      },
    });
  });

  onProgress?.({
    percent: 98,
    stage: 'INDEXING_SPATIAL_GRID',
    metrics: {
      fileSizeBytes,
      primitiveCount: primitives.length,
      textCount: rawTexts.length,
      gpuVertexCount: gpuLineVertexCount + gpuFillVertexCount,
      snapSegmentCount: vectorSegments.length,
      intersectionCount: intersections.length,
    },
  });

  if (!options?.skipSpatialIndex) {
    onProgress?.({
      percent: 100,
      stage: 'READY',
      metrics: {
        fileSizeBytes,
        primitiveCount: primitives.length,
        textCount: rawTexts.length,
        gpuVertexCount: gpuLineVertexCount + gpuFillVertexCount,
        snapSegmentCount: vectorSegments.length,
        intersectionCount: intersections.length,
      },
    });
  }

  // Auto-detect $INSUNITS for 1-click CAD 1:1 scale
  const insUnitsCode = db.header?.INSUNITS ?? 0;
  const unitInfo = mapInsUnitsToUnit(insUnitsCode, db.header?.MEASUREMENT);
  const cadAutoScale: CadAutoScaleInfo | null = unitInfo
    ? {
        unit: mapDimUnitFallback(unitInfo.unit),
        realLength: paddedBounds.width * unitInfo.multiplierToUnit,
        label: `CAD 1:1 (${unitInfo.unit})`,
        insUnitsCode,
      }
    : null;

  // Build dimension text hints from CAD text entities
  const textHints: PdfDimensionTextHint[] = [];
  const defaultUnit: MeasurementUnit = unitInfo?.unit ?? 'm';
  for (const rt of rawTexts) {
    const m = DIM_REGEX.exec(rt.text);
    if (!m) continue;
    const val = Number.parseFloat(m[1].replace(',', '.'));
    if (!Number.isFinite(val) || val <= 0) continue;
    const nx = Math.max(0, Math.min(1, toNormX(rt.x)));
    const ny = Math.max(0, Math.min(1, toNormY(rt.y)));
    let u = defaultUnit;
    const rawU = (m[2] ?? '').toLowerCase();
    if (rawU === 'mm' || rawU === 'مم') u = 'mm';
    else if (rawU === 'cm' || rawU === 'سم') u = 'cm';
    else if (rawU === 'm' || rawU === 'م') u = 'm';
    else if (rawU === 'in' || rawU === 'بوصة') u = 'in';
    else if (rawU === 'ft' || rawU === 'قدم') u = 'ft';
    textHints.push({
      text: rt.text,
      numericValue: val,
      unit: u,
      x: nx,
      y: ny,
    });
  }

  return {
    primitives,
    texts: rawTexts,
    bounds,
    paddedBounds,
    aspectRatio,
    insUnitsCode,
    cadAutoScale,
    textHints,
    vectorSegments,
    intersections,
    spatialIndex,
    gpuLineCoords,
    gpuLineColors,
    gpuLineVertexCount,
    gpuFillCoords,
    gpuFillColors,
    gpuFillVertexCount,
  };
}

/**
 * Enriches a LibreDWG-converted `DwgDatabase` directly from the live WASM `dwgPtr` before
 * `dwg_free(dwgPtr)` runs:
 *  1) Fixes LibreDWG `getCommonAttrs()` color bugs (clears bogus ByLayer `color: 0` when
 *     `flag & 0x80 === 0`, preserves explicit TrueColor Black `#000000` when `flag & 0x80`,
 *     and decodes missing `method === 195` `0xC3` indexed ACI colors in R2004+ DWGs).
 *  2) Recovers entity types skipped by LibreEntityConverter (`_3DLINE`, `ARC_DIMENSION`,
 *     `LARGE_RADIAL_DIMENSION`, `POLYLINE_MESH`, `POLYLINE_PFACE`, `HELIX`, `MPOLYGON`).
 */
export function enrichDatabaseFromWasm(
  libredwg: LibreDwgClass,
  dwgPtr: unknown,
  db: DwgDatabase,
  onProgress?: (objIdx: number, totalObjs: number) => void
): void {
  const w = libredwg as unknown as Record<string, ((...args: unknown[]) => unknown) | undefined>;
  if (
    typeof w.dwg_get_num_objects !== 'function' ||
    typeof w.dwg_get_object !== 'function' ||
    typeof w.dwg_object_to_entity !== 'function'
  ) {
    return;
  }

  const normalizeHandle = normalizeHandleFast;

  type MutEntity = DwgEntity & {
    __hasTrueColor?: boolean;
    __blockHeaderHandle?: string;
    name?: string;
    colorName?: string;
    ownerBlockRecordSoftId?: string;
    attribs?: DwgEntity[];
  };

  const entityByHandle = new Map<string, MutEntity[]>();
  const indexEntity = (e: MutEntity | undefined) => {
    if (!e) return;
    const nh = normalizeHandle(e.handle);
    if (nh) {
      const list = entityByHandle.get(nh);
      if (list) list.push(e);
      else entityByHandle.set(nh, [e]);
    }
    if (Array.isArray(e.attribs)) {
      for (const a of e.attribs) indexEntity(a as MutEntity);
    }
  };

  for (const e of db.entities ?? []) indexEntity(e as MutEntity);
  const blockByHandle = new Map<string, DwgBlockRecordTableEntry>();
  const nonModelBlockHandles = new Set<string>();
  const layerNameByHandle = new Map<string, string>();
  const layerByHandle = new Map<string, DwgLayerTableEntry & { __hasTrueColor?: boolean }>();
  for (const l of db.tables?.LAYER?.entries ?? []) {
    const lh = normalizeHandle(l.handle);
    if (lh && l.name) layerNameByHandle.set(lh, l.name);
    if (lh) layerByHandle.set(lh, l as DwgLayerTableEntry & { __hasTrueColor?: boolean });
  }
  for (const blk of db.tables?.BLOCK_RECORD?.entries ?? []) {
    const bh = normalizeHandle(blk.handle);
    if (bh) {
      blockByHandle.set(bh, blk);
      const low = blk.name?.trim().toLowerCase() ?? '';
      if (low && low !== '*model_space') {
        nonModelBlockHandles.add(bh);
      }
    }
    for (const e of blk.entities ?? []) indexEntity(e as MutEntity);
  }

  const numObjects = (w.dwg_get_num_objects!(dwgPtr) as number) || 0;
  const subVertsByOwner = new Map<string, Point3D[]>();
  const subFacesByOwner = new Map<string, number[][]>();

  const parseRawColor = (rawCol: {
    index?: number;
    flag?: number;
    method?: number;
    rgb?: number;
    name?: string;
  }) => {
    const method = rawCol.method ?? 0;
    const rgbU32 = (rawCol.rgb ?? 0) >>> 0;
    const topByte = (rgbU32 >>> 24) & 0xff;
    const rgb24 = rgbU32 & 0xffffff;
    const flag = rawCol.flag ?? 0;
    const rawIdx = typeof rawCol.index === 'number' && Number.isFinite(rawCol.index) ? rawCol.index : undefined;
    const absIdx = rawIdx !== undefined ? Math.abs(rawIdx) : undefined;

    if (method === 195 || topByte === 195) {
      const idx = (rgbU32 & 0xff) || (absIdx && absIdx > 0 && absIdx <= 255 ? absIdx : 0);
      return { colorIndex: idx, color: undefined, hasTrueColor: false, colorName: rawCol.name };
    }
    if (method === 192 || topByte === 192 || (absIdx === 256 && !(flag & 0x80) && rgb24 === 0)) {
      return { colorIndex: 256, color: undefined, hasTrueColor: false, colorName: rawCol.name };
    }
    if (
      method === 193 ||
      topByte === 193 ||
      (absIdx === 0 && method !== 194 && topByte !== 194 && !(flag & 0x80))
    ) {
      return { colorIndex: 0, color: undefined, hasTrueColor: false, colorName: rawCol.name };
    }
    if ((flag & 0x80) !== 0 || method === 194 || topByte === 194) {
      return {
        colorIndex: absIdx ?? 256,
        color: rgb24,
        hasTrueColor: true,
        colorName: rawCol.name,
      };
    }
    return {
      colorIndex: absIdx !== undefined ? absIdx : rawCol.index,
      color: undefined,
      hasTrueColor: false,
      colorName: rawCol.name,
    };
  };

  // Pass 1: fix converted LAYER & entity colors, ATTDEF text fallbacks, subvertices/faces, and recover omitted entities
  const extraOwners = new Map<string, MutEntity[]>();
  const getOwnerHex = (entPtr: unknown): string => {
    try {
      const ref = w.dwg_object_entity_get_ownerhandle_object?.(entPtr) as
        | { absolute_ref?: bigint | number }
        | undefined;
      if (ref?.absolute_ref !== undefined) {
        return ref.absolute_ref.toString(16).toUpperCase().replace(/^0+/, '') || '0';
      }
    } catch {
      // ignore
    }
    return '';
  };

  const getEntityLayerName = (entPtr: unknown): string => {
    try {
      const ref = w.dwg_object_entity_get_layer_object_ref?.(entPtr) as
        | { handleref?: { value?: bigint | number }; absolute_ref?: bigint | number }
        | undefined;
      const val = ref?.handleref?.value ?? ref?.absolute_ref;
      if (val !== undefined) {
        const lh = val.toString(16).toUpperCase().replace(/^0+/, '') || '0';
        return layerNameByHandle.get(lh) ?? '0';
      }
    } catch {
      // ignore
    }
    return '0';
  };

  const progressStride = numObjects > 4000 ? Math.max(2500, Math.floor(numObjects / 14)) : 0;

  for (let i = 0; i < numObjects; i++) {
    if (progressStride > 0 && onProgress && i > 0 && i % progressStride === 0) {
      onProgress(i, numObjects);
    }
    try {
      const obj = w.dwg_get_object!(dwgPtr, i);
      if (!obj) continue;
      const fixedtype = (w.dwg_object_get_fixedtype?.(obj) as number) ?? 0;

      // Enrich DWG_TYPE_LAYER (51) colors from WASM (handles negative off-layer ACI, 0xC3, explicit TrueColor)
      if (fixedtype === 51 && w.dwg_object_to_object_tio && w.dwg_dynapi_entity_data) {
        try {
          const objTio = w.dwg_object_to_object_tio(obj);
          const hRef = w.dwg_object_get_handle_object?.(obj) as { value?: bigint | number } | undefined;
          const lh = hRef?.value !== undefined ? hRef.value.toString(16).toUpperCase().replace(/^0+/, '') || '0' : '';
          const layerTarget = lh ? layerByHandle.get(lh) : undefined;
          if (objTio && layerTarget) {
            const rawLayerCol = w.dwg_dynapi_entity_data(objTio, 'color') as
              | { index?: number; flag?: number; method?: number; rgb?: number; name?: string }
              | undefined;
            if (rawLayerCol) {
              const pCol = parseRawColor(rawLayerCol);
              if (pCol.hasTrueColor && pCol.color !== undefined) {
                layerTarget.color = pCol.color;
                layerTarget.colorIndex = 256;
                layerTarget.__hasTrueColor = true;
              } else if (pCol.colorIndex !== undefined && pCol.colorIndex > 0 && pCol.colorIndex <= 255) {
                layerTarget.colorIndex = pCol.colorIndex;
                layerTarget.color = 0xffffff;
              }
              if (pCol.colorName && !layerTarget.colorName) {
                layerTarget.colorName = pCol.colorName;
              }
            }
          }
        } catch {
          // ignore malformed layer color
        }
        continue;
      }

      const entPtr = w.dwg_object_to_entity!(obj);
      if (!entPtr) continue;
      const entTio = w.dwg_object_to_entity_tio?.(obj);

      // Collect VERTEX_MESH (12) / VERTEX_PFACE (13) subentities
      if ((fixedtype === 12 || fixedtype === 13) && entTio && w.dwg_dynapi_entity_data) {
        const pt = w.dwg_dynapi_entity_data(entTio, 'point') as Point3D | undefined;
        const ownerHex = getOwnerHex(entPtr);
        if (pt && ownerHex && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          const arr = subVertsByOwner.get(ownerHex);
          if (arr) arr.push(pt);
          else subVertsByOwner.set(ownerHex, [pt]);
        }
        continue;
      }

      // Collect VERTEX_PFACE_FACE (14) 1-based vertex index tuples
      if (fixedtype === 14 && entTio && w.dwg_dynapi_entity_data) {
        const rawVertind = w.dwg_dynapi_entity_data(entTio, 'vertind') as ArrayLike<number> | undefined;
        const ownerHex = getOwnerHex(entPtr);
        if (ownerHex && rawVertind && rawVertind.length >= 3) {
          const faceIdx: number[] = [];
          for (let k = 0; k < Math.min(4, rawVertind.length); k++) {
            const v = Number(rawVertind[k]);
            if (Number.isFinite(v) && v !== 0) faceIdx.push(v);
          }
          if (faceIdx.length >= 3) {
            const list = subFacesByOwner.get(ownerHex);
            if (list) list.push(faceIdx);
            else subFacesByOwner.set(ownerHex, [faceIdx]);
          }
        }
        continue;
      }

      const hObj = w.dwg_object_entity_get_handle_object?.(entPtr) as
        | { value?: bigint | number }
        | undefined;
      const handleHex =
        hObj?.value !== undefined ? hObj.value.toString(16).toUpperCase().replace(/^0+/, '') || '0' : '';
      const rawCol = w.dwg_object_entity_get_color_object?.(entPtr) as
        | { index?: number; flag?: number; method?: number; rgb?: number; name?: string }
        | undefined;
      const parsedColor = rawCol ? parseRawColor(rawCol) : null;

      const existing = handleHex ? entityByHandle.get(handleHex) : undefined;
      if (existing) {
        for (const target of existing) {
          if (parsedColor) {
            target.colorIndex = parsedColor.colorIndex;
            target.color = parsedColor.color;
            target.__hasTrueColor = parsedColor.hasTrueColor;
            if (parsedColor.colorName) target.colorName = parsedColor.colorName;
          }
          if ((!target.layer || target.layer === '0')) {
            const resolvedLayer = getEntityLayerName(entPtr);
            if (resolvedLayer && resolvedLayer !== '0') {
              target.layer = resolvedLayer;
            }
          }
          // Fix INSERT/MINSERT block reference when name is omitted (dynamic *U blocks / older DWGs)
          if ((fixedtype === 7 || fixedtype === 8) && entTio && w.dwg_dynapi_entity_data) {
            const bhRef = w.dwg_dynapi_entity_data(entTio, 'block_header') as
              | { handleref?: { value?: bigint | number }; absolute_ref?: bigint | number }
              | undefined;
            if (bhRef) {
              const refVal =
                (w.dwg_ref_get_id ? w.dwg_ref_get_id(bhRef) : undefined) ??
                bhRef.handleref?.value ??
                bhRef.absolute_ref;
              if (refVal !== undefined) {
                const bhHex = normalizeHandle(
                  typeof refVal === 'bigint' || typeof refVal === 'number'
                    ? refVal.toString(16)
                    : String(refVal)
                );
                if (bhHex && bhHex !== '0') {
                  target.__blockHeaderHandle = bhHex;
                  if (!target.name || !target.name.trim()) {
                    const matchedBlk = blockByHandle.get(bhHex);
                    if (matchedBlk?.name) {
                      target.name = matchedBlk.name;
                    }
                  }
                }
              }
            }
          }
          // Fix LibreDWG's convertAttdef bug where default_value was overwritten by empty text_value
          if (fixedtype === 3 && entTio && w.dwg_dynapi_entity_data) {
            const defVal = w.dwg_dynapi_entity_data(entTio, 'default_value') as string | undefined;
            if (typeof defVal === 'string' && defVal.trim().length > 0) {
              const attTarget = target as DwgAttdefEntity & { defaultValue?: string; textValue?: string };
              if (attTarget.text && (!attTarget.text.text || !attTarget.text.text.trim())) {
                attTarget.text.text = defVal;
              }
              if (!attTarget.defaultValue) attTarget.defaultValue = defVal;
              if (!attTarget.textValue) attTarget.textValue = defVal;
            }
          }
        }
        continue;
      }

      // Recover entity types omitted by LibreEntityConverter.convert()
      if (!entTio || !w.dwg_dynapi_entity_data) continue;
      const dyn = (field: string) => w.dwg_dynapi_entity_data!(entTio, field);
      const isVisible = !(w.dwg_object_entity_get_invisible?.(entPtr) as boolean);
      const common = {
        handle: handleHex,
        layer: getEntityLayerName(entPtr),
        isVisible,
        colorIndex: parsedColor?.colorIndex ?? 256,
        color: parsedColor?.color,
        __hasTrueColor: parsedColor?.hasTrueColor ?? false,
        colorName: parsedColor?.colorName,
      };
      const ownerHex = getOwnerHex(entPtr);

      let recovered: MutEntity | null = null;
      if (fixedtype === 2 /* standalone DWG_TYPE_ATTRIB */) {
        const textVal = dyn('text_value') as string | undefined;
        const startPt = dyn('ins_pt') as Point3D | undefined;
        if (textVal && startPt) {
          recovered = {
            ...common,
            type: 'ATTRIB',
            flags: (dyn('flags') as number) || 0,
            text: {
              text: textVal,
              startPoint: startPt,
              endPoint: dyn('alignment_pt') as Point3D | undefined,
              textHeight: (dyn('height') as number) || 2.5,
              rotation: (dyn('rotation') as number) || 0,
              halign: (dyn('horiz_alignment') as number) || 0,
              valign: (dyn('vert_alignment') as number) || 0,
              elevation: (dyn('elevation') as number) || 0,
              extrusionDirection: dyn('extrusion') as Point3D | undefined,
            },
          } as unknown as MutEntity;
        }
      } else if (fixedtype === 706 /* DWG_TYPE_RTEXT */) {
        const contents = dyn('contents') as string | undefined;
        const pt = dyn('pt') as Point3D | undefined;
        if (contents && pt) {
          recovered = {
            ...common,
            type: 'TEXT',
            text: contents,
            startPoint: pt,
            textHeight: (dyn('height') as number) || 2.5,
            rotation: (dyn('rot_angle') as number) || 0,
            extrusionDirection: dyn('extrusion') as Point3D | undefined,
          } as unknown as MutEntity;
        }
      } else if (fixedtype === 669 /* DWG_TYPE_MPOLYGON */ && w.dwg_ptr_to_hatch_path_array) {
        const numPaths = (dyn('num_paths') as number) || 0;
        const pathsPtr = dyn('paths');
        if (numPaths > 0 && pathsPtr) {
          const rawPaths = (w.dwg_ptr_to_hatch_path_array(pathsPtr, numPaths) as Array<{
            flag?: number;
            closed?: boolean;
            num_segs_or_paths?: number;
            polyline_paths?: Array<{ point: Point2D; bulge?: number }>;
            segs?: Array<{
              curve_type?: number;
              first_endpoint?: Point2D;
              second_endpoint?: Point2D;
              center?: Point2D;
              radius?: number;
              start_angle?: number;
              end_angle?: number;
              is_ccw?: number;
            }>;
          }>) ?? [];
          const boundaryPaths = rawPaths
            .filter((p) => (p.num_segs_or_paths ?? 0) > 0 || p.polyline_paths?.length || p.segs?.length)
            .map((p) => {
              if ((p.flag ?? 0) & 2 && Array.isArray(p.polyline_paths)) {
                return {
                  boundaryPathTypeFlag: p.flag,
                  isClosed: Boolean(p.closed),
                  vertices: p.polyline_paths.map((v) => ({ x: v.point.x, y: v.point.y, bulge: v.bulge })),
                };
              }
              return {
                boundaryPathTypeFlag: p.flag ?? 0,
                edges: (p.segs ?? []).map((s) => {
                  if (s.curve_type === 1) return { type: 1, start: s.first_endpoint, end: s.second_endpoint };
                  if (s.curve_type === 2) {
                    return {
                      type: 2,
                      center: s.center,
                      radius: s.radius,
                      startAngle: s.start_angle,
                      endAngle: s.end_angle,
                      isCCW: s.is_ccw,
                    };
                  }
                  return null;
                }).filter(Boolean),
              };
            });
          recovered = {
            ...common,
            type: 'MPOLYGON',
            extrusionDirection: dyn('extrusion'),
            patternName: dyn('name') || 'SOLID',
            solidFill: dyn('is_solid_fill') === 0 ? 0 : 1,
            patternAngle: dyn('angle'),
            patternScale: dyn('scale_spacing'),
            boundaryPaths,
          } as unknown as MutEntity;
        }
      } else if (fixedtype === 741 /* DWG_TYPE__3DLINE */) {
        const start = dyn('start') as Point3D | undefined;
        const end = dyn('end') as Point3D | undefined;
        if (start && end) {
          recovered = { ...common, type: 'LINE', startPoint: start, endPoint: end } as unknown as MutEntity;
        }
      } else if (fixedtype === 527 /* ARC_DIMENSION */ || fixedtype === 653 /* LARGE_RADIAL_DIMENSION */) {
        let blkName = '';
        try {
          blkName = (w.dwg_entity_get_block_name?.(entTio, 'block') as string) || '';
        } catch {
          blkName = '';
        }
        recovered = {
          ...common,
          type: 'DIMENSION',
          name: blkName,
          definitionPoint: dyn('def_pt'),
          textPoint: dyn('text_midpt'),
          subDefinitionPoint1: dyn('xline1_pt'),
          subDefinitionPoint2: dyn('xline2_pt'),
          arcPoint: dyn('arc_pt'),
          measurement: dyn('act_measurement'),
          text: dyn('user_text'),
        } as unknown as MutEntity;
      } else if (fixedtype === 645 /* HELIX */) {
        recovered = {
          ...common,
          type: 'HELIX',
          axisBasePoint: dyn('axis_base_pt'),
          startPoint: dyn('start_pt'),
          axisVector: dyn('axis_vector'),
          radius: dyn('radius'),
          turns: dyn('turns'),
          turnHeight: dyn('turn_height'),
          clockwise: Boolean(dyn('handedness')),
        } as unknown as MutEntity;
      } else if (fixedtype === 30 /* POLYLINE_MESH */) {
        const mVerts = (dyn('num_m_verts') as number) || 0;
        const nVerts = (dyn('num_n_verts') as number) || 0;
        const flag = (dyn('flag') as number) || 0;
        recovered = {
          ...common,
          type: 'POLYLINE_MESH',
          mVerts,
          nVerts,
          closedM: Boolean(flag & 1),
          closedN: Boolean(flag & 32),
          vertices: [],
        } as unknown as MutEntity;
      } else if (fixedtype === 29 /* POLYLINE_PFACE */) {
        recovered = {
          ...common,
          type: 'POLYLINE_PFACE',
          vertices: [],
          faces: [],
        } as unknown as MutEntity;
      }

      if (recovered && handleHex) {
        const list = extraOwners.get(ownerHex);
        if (list) list.push(recovered);
        else extraOwners.set(ownerHex, [recovered]);
      }
    } catch {
      // Safeguard against individual malformed WASM object pointers
    }
  }

  // Pass 2: attach collected vertices/faces & insert recovered entities into matching blocks / db.entities
  for (const [ownerHex, items] of extraOwners.entries()) {
    for (const item of items) {
      const nh = normalizeHandle(item.handle);
      if (nh && (item.type === 'POLYLINE_MESH' || item.type === 'POLYLINE_PFACE')) {
        const verts = subVertsByOwner.get(nh);
        if (verts?.length) {
          (item as unknown as { vertices: Point3D[] }).vertices = verts;
        }
        if (item.type === 'POLYLINE_PFACE') {
          const faces = subFacesByOwner.get(nh);
          if (faces?.length) {
            (item as unknown as { faces: number[][] }).faces = faces;
          }
        }
      }
    }
    const blk = ownerHex ? blockByHandle.get(ownerHex) : undefined;
    if (blk) {
      if (!Array.isArray(blk.entities)) blk.entities = [];
      blk.entities.push(...items);
      const low = blk.name?.trim().toLowerCase() ?? '';
      if (low === '*model_space' || low.startsWith('*paper_space')) {
        db.entities.push(...items);
      }
    } else if (!ownerHex || !nonModelBlockHandles.has(ownerHex)) {
      for (const item of items) {
        (item as MutEntity & { __recoveredModel?: boolean }).__recoveredModel = true;
      }
      db.entities.push(...items);
    }
  }
}

/**
 * Shared DWG/DXF execution pipeline with live granular progress instrumentation
 * (hooks `wasmInstance.dwg_get_object` safely during `libredwg.convert` and emits
 * monotonic 0..100% progress across decode -> convert -> enrich -> flatten -> GPU pack -> index).
 */
export async function executeDwgPipelineWithProgress(
  buffer: ArrayBuffer,
  filename: string | undefined,
  wasmBasePath: string,
  options?: {
    skipSpatialIndex?: boolean;
    onProgress?: (p: EngineLoadProgress) => void;
  }
): Promise<DwgScene> {
  const fileSizeBytes = buffer.byteLength;
  const rawOnProgress = options?.onProgress;
  let maxPercentEmitted = 0;
  const onProgress = rawOnProgress
    ? (p: EngineLoadProgress) => {
        const clamped = Math.max(maxPercentEmitted, Math.min(100, p.percent));
        maxPercentEmitted = clamped;
        rawOnProgress({ ...p, percent: clamped });
      }
    : undefined;

  onProgress?.({
    percent: 4,
    stage: 'WASM_INIT',
    metrics: { fileSizeBytes },
  });

  const { Dwg_File_Type } = await import('@mlightcad/libredwg-web');
  const libredwg = await getLibreDwgInstance(wasmBasePath);

  onProgress?.({
    percent: 12,
    stage: 'READING_DWG_BINARY',
    metrics: { fileSizeBytes },
  });

  const isDxf = isDxfBuffer(buffer, filename);
  const tryParse = (asDxf: boolean) => {
    const fileType = asDxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG;
    const inputData = asDxf
      ? new TextDecoder('utf-8', { fatal: false }).decode(buffer).replace(/^\uFEFF/, '')
      : buffer;
    return libredwg.dwg_read_data(inputData, fileType);
  };

  let dwgPtr: ReturnType<typeof libredwg.dwg_read_data> | undefined;
  try {
    dwgPtr = tryParse(isDxf);
  } catch {
    dwgPtr = undefined;
  }

  if (!dwgPtr) {
    try {
      dwgPtr = tryParse(!isDxf);
    } catch {
      dwgPtr = undefined;
    }
  }

  if (!dwgPtr) {
    throw new Error(
      'Could not parse AutoCAD DWG/DXF file. Please verify it is a valid non-encrypted DWG (R13–R2018+) or DXF drawing.'
    );
  }

  try {
    const wAny = libredwg as unknown as {
      dwg_get_num_objects?: (p: unknown) => number;
      wasmInstance?: { dwg_get_object?: (p: unknown, i: number) => unknown };
    };
    const totalObjects = typeof wAny.dwg_get_num_objects === 'function' ? wAny.dwg_get_num_objects(dwgPtr) : 0;

    onProgress?.({
      percent: 22,
      stage: 'CONVERTING_ENTITIES',
      metrics: {
        fileSizeBytes,
        entityCount: 0,
        totalEntities: totalObjects > 0 ? totalObjects : undefined,
      },
    });

    // Track convert(dwgPtr) object visits monotonically without depending on internal pass order
    let db;
    const wasmInst = wAny.wasmInstance;
    const origGetObj = wasmInst?.dwg_get_object;
    if (onProgress && wasmInst && typeof origGetObj === 'function' && totalObjects > 0) {
      let convertCallCount = 0;
      let lastReportAt = 0;
      const estTotalCalls = Math.max(totalObjects * 2, 1);
      wasmInst.dwg_get_object = function (dataPtr: unknown, idx: number) {
        convertCallCount++;
        if ((convertCallCount & 511) === 0 || idx >= totalObjects - 1) {
          const now = Date.now();
          if (now - lastReportAt >= 75) {
            lastReportAt = now;
            const frac = Math.min(0.98, convertCallCount / estTotalCalls);
            const pct = Math.min(62, Math.max(22, 22 + Math.round(frac * 40)));
            onProgress({
              percent: pct,
              stage: 'CONVERTING_ENTITIES',
              metrics: {
                fileSizeBytes,
                entityCount: Math.min(totalObjects, Math.round(frac * totalObjects)),
                totalEntities: totalObjects,
              },
            });
          }
        }
        return origGetObj.call(this, dataPtr, idx);
      };
      try {
        db = libredwg.convert(dwgPtr);
      } finally {
        wasmInst.dwg_get_object = origGetObj;
      }
    } else {
      db = libredwg.convert(dwgPtr);
    }

    onProgress?.({
      percent: 63,
      stage: 'ENRICHING_METADATA',
      metrics: {
        fileSizeBytes,
        entityCount: totalObjects || undefined,
        totalEntities: totalObjects || undefined,
      },
    });

    enrichDatabaseFromWasm(libredwg, dwgPtr, db, (objIdx, numObjs) => {
      const pct = Math.min(73, 63 + Math.round((objIdx / Math.max(1, numObjs)) * 10));
      onProgress?.({
        percent: pct,
        stage: 'ENRICHING_METADATA',
        metrics: {
          fileSizeBytes,
          entityCount: objIdx,
          totalEntities: numObjs,
        },
      });
    });

    onProgress?.({
      percent: 74,
      stage: 'FLATTENING_BLOCKS',
      metrics: { fileSizeBytes },
    });

    const scene = buildDwgSceneFromDatabase(db, {
      skipSpatialIndex: options?.skipSpatialIndex,
      fileSizeBytes,
      onProgress,
    });

    if (scene.primitives.length === 0) {
      throw new Error(
        'This AutoCAD file contains no renderable 2D vector entities (for example, it may contain only 3D ACIS solids or empty layouts).'
      );
    }
    return scene;
  } finally {
    try {
      libredwg.dwg_free(dwgPtr);
    } catch {
      // ignore wasm heap free quirks after scene extraction
    }
  }
}

/**
 * Parses a DWG or DXF `ArrayBuffer` (or ASCII DXF string) into a `DwgScene`.
 */
export async function parseDwgBufferToScene(
  buffer: ArrayBuffer,
  filename?: string,
  wasmBasePath = '/wasm',
  onProgress?: (p: EngineLoadProgress) => void
): Promise<DwgScene> {
  const scene = await executeDwgPipelineWithProgress(buffer, filename, wasmBasePath, {
    skipSpatialIndex: false,
    onProgress,
  });
  onProgress?.({
    percent: 100,
    stage: 'READY',
    metrics: {
      fileSizeBytes: buffer.byteLength,
      primitiveCount: scene.primitives.length,
      textCount: scene.texts?.length ?? 0,
      gpuVertexCount: scene.gpuLineVertexCount + scene.gpuFillVertexCount,
      snapSegmentCount: scene.vectorSegments.length,
      intersectionCount: scene.intersections.length,
    },
  });
  return scene;
}

interface WorkerResponse {
  id: number;
  type?: 'progress' | 'result';
  progress?: EngineLoadProgress;
  ok?: boolean;
  error?: string;
  payload?: Omit<DwgScene, 'spatialIndex'>;
}

let dwgWorkerInstance: Worker | null = null;
let dwgWorkerSeq = 1;
const dwgWorkerPending = new Map<
  number,
  {
    resolve: (scene: DwgScene) => void;
    reject: (err: Error) => void;
    onProgress?: (p: EngineLoadProgress) => void;
  }
>();

function getOrCreateDwgWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null;
  if (dwgWorkerInstance) return dwgWorkerInstance;
  try {
    const worker = new Worker(new URL('./dwgWorker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const msg = event.data;
      if (!msg || typeof msg.id !== 'number') return;
      const entry = dwgWorkerPending.get(msg.id);
      if (!entry) return;

      if (msg.type === 'progress' && msg.progress) {
        entry.onProgress?.(msg.progress);
        return;
      }

      dwgWorkerPending.delete(msg.id);

      if (!msg.ok || !msg.payload) {
        entry.reject(new Error(msg.error || 'Failed to parse AutoCAD DWG/DXF file.'));
        return;
      }

      const p = msg.payload;
      entry.onProgress?.({
        percent: 98,
        stage: 'INDEXING_SPATIAL_GRID',
        metrics: {
          primitiveCount: p.primitives.length,
          textCount: p.texts?.length ?? 0,
          gpuVertexCount: p.gpuLineVertexCount + p.gpuFillVertexCount,
          snapSegmentCount: p.vectorSegments.length,
          intersectionCount: p.intersections.length,
        },
      });
      const spatialIndex = new SpatialGridIndex(p.vectorSegments, p.intersections, {
        gridSize: 64,
      });
      entry.onProgress?.({
        percent: 100,
        stage: 'READY',
        metrics: {
          primitiveCount: p.primitives.length,
          textCount: p.texts?.length ?? 0,
          gpuVertexCount: p.gpuLineVertexCount + p.gpuFillVertexCount,
          snapSegmentCount: p.vectorSegments.length,
          intersectionCount: p.intersections.length,
        },
      });
      entry.resolve({
        ...p,
        spatialIndex,
      });
    };
    worker.onerror = () => {
      // Fail all active jobs cleanly and allow clean fallback
      for (const [id, pending] of dwgWorkerPending.entries()) {
        dwgWorkerPending.delete(id);
        pending.reject(new Error('DWG worker error'));
      }
      dwgWorkerInstance = null;
    };
    dwgWorkerInstance = worker;
    return worker;
  } catch {
    return null;
  }
}

/**
 * Pre-warms the LibreDWG WASM runtime inside the background Web Worker while the user is
 * browsing the Projects Hub so opening a DWG/DXF file skips WASM fetch/compile latency.
 */
export function prewarmDwgParser(wasmBasePath = '/wasm'): void {
  const worker = getOrCreateDwgWorker();
  if (worker) {
    worker.postMessage({ type: 'prewarm', wasmBasePath });
  }
}

/**
 * Parses a DWG/DXF ArrayBuffer on a dedicated background Web Worker with zero-copy GPU buffer
 * transfer, falling back cleanly to main-thread WASM parsing when Workers are unavailable.
 */
export async function parseDwgBufferFast(
  buffer: ArrayBuffer,
  filename?: string,
  wasmBasePath = '/wasm',
  onProgress?: (p: EngineLoadProgress) => void
): Promise<DwgScene> {
  const worker = getOrCreateDwgWorker();
  if (!worker) {
    return parseDwgBufferToScene(buffer, filename, wasmBasePath, onProgress);
  }

  const id = dwgWorkerSeq++;
  return new Promise<DwgScene>((resolve, reject) => {
    dwgWorkerPending.set(id, { resolve, reject, onProgress });
    try {
      worker.postMessage({ type: 'parse', id, buffer, filename, wasmBasePath }, [buffer]);
    } catch {
      dwgWorkerPending.delete(id);
      parseDwgBufferToScene(buffer, filename, wasmBasePath, onProgress).then(resolve, reject);
    }
  });
}

/**
 * Computes canvas dimensions preserving exact CAD aspect ratio inside `maxDim`.
 */
export function computeDwgCanvasSize(aspectRatio: number, maxDim = 2200): { width: number; height: number } {
  const safeRatio = Math.max(0.1, Math.min(10, Number.isFinite(aspectRatio) ? aspectRatio : 1));
  if (safeRatio >= 1) {
    const w = maxDim;
    const h = Math.max(240, Math.round(maxDim / safeRatio));
    return { width: w, height: h };
  }
  const h = maxDim;
  const w = Math.max(240, Math.round(maxDim * safeRatio));
  return { width: w, height: h };
}

/**
 * Renders full `DwgScene` (or a clipped normalized ROI box `[normX..normX+normW, normY..normY+normH]`)
 * directly onto an HTMLCanvasElement. Uses the WebGL2 GPU shader engine for vector lines when available
 * and falls back transparently to CPU Canvas2D when WebGL is unavailable or in text-only overlay mode.
 */
export function renderDwgSceneToCanvas(
  scene: DwgScene,
  canvasWidth: number,
  canvasHeight: number,
  roi?: { normX: number; normY: number; normW: number; normH: number },
  strokeMultiplier = 1,
  options?: {
    skipLines?: boolean;
    transparentBg?: boolean;
    darkTheme?: boolean;
    lineWeight?: number;
  }
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(canvasWidth));
  canvas.height = Math.max(1, Math.round(canvasHeight));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create 2D canvas context');

  const skipLines = Boolean(options?.skipLines);
  const transparentBg = Boolean(options?.transparentBg);
  const darkTheme = Boolean(options?.darkTheme);
  const effectiveLineWeight = (options?.lineWeight ?? 1.0) * strokeMultiplier;

  if (transparentBg) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.fillStyle = darkTheme ? '#0E1520' : '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  const pb = scene.paddedBounds;
  const normX = roi ? roi.normX : 0;
  const normY = roi ? roi.normY : 0;
  const normW = roi ? Math.max(1e-6, roi.normW) : 1;
  const normH = roi ? Math.max(1e-6, roi.normH) : 1;

  // World region visible in this canvas
  const visMinX = pb.minX + normX * pb.width;
  const visMaxX = pb.minX + (normX + normW) * pb.width;
  const visMaxY = pb.maxY - normY * pb.height;
  const visMinY = pb.maxY - (normY + normH) * pb.height;

  const scaleX = canvas.width / Math.max(1e-9, visMaxX - visMinX);
  const scaleY = canvas.height / Math.max(1e-9, visMaxY - visMinY);

  const toCanvasX = (wx: number) => (wx - visMinX) * scaleX;
  const toCanvasY = (wy: number) => (visMaxY - wy) * scaleY;

  // Fast GPU path: render fills + all lines in WebGL2 AA shader passes
  const linesDrawnByGpu =
    !skipLines &&
    !transparentBg &&
    (scene.gpuLineVertexCount > 0 || scene.gpuFillVertexCount > 0) &&
    renderDwgLinesWithWebGLOffscreen(
      ctx,
      scene.gpuLineCoords,
      scene.gpuLineColors,
      scene.gpuLineVertexCount,
      canvas.width,
      canvas.height,
      roi,
      scene.gpuFillVertexCount > 0
        ? {
            coords: scene.gpuFillCoords,
            colors: scene.gpuFillColors,
            vertexCount: scene.gpuFillVertexCount,
          }
        : undefined,
      { darkMode: darkTheme, lineWidth: effectiveLineWeight }
    );

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const baseLineWidth = Math.max(
    0.85,
    Math.min(2.6, (Math.min(canvas.width, canvas.height) / 1150) * effectiveLineWeight)
  );

  // CPU Canvas2D fallback: render FILL primitives BEFORE vector lines so outlines stay crisp on top
  if (!skipLines && !linesDrawnByGpu) {
    for (let i = 0; i < scene.primitives.length; i++) {
      const prim = scene.primitives[i];
      if (prim.kind !== 'FILL') continue;
      if (prim.maxX < visMinX || prim.minX > visMaxX || prim.maxY < visMinY || prim.minY > visMaxY) {
        continue;
      }
      ctx.save();
      ctx.globalAlpha = prim.alpha ?? 0.55;
      ctx.fillStyle = darkTheme ? transformCadHexForTheme(prim.color, true) : prim.color;
      ctx.beginPath();
      const coords = prim.coords;
      for (let t = 0; t + 5 < coords.length; t += 6) {
        ctx.moveTo(toCanvasX(coords[t]), toCanvasY(coords[t + 1]));
        ctx.lineTo(toCanvasX(coords[t + 2]), toCanvasY(coords[t + 3]));
        ctx.lineTo(toCanvasX(coords[t + 4]), toCanvasY(coords[t + 5]));
        ctx.closePath();
      }
      ctx.fill();
      ctx.restore();
    }
  }

  // Batch consecutive segments by color to minimize canvas state switches
  let activeColor = '';
  ctx.lineWidth = baseLineWidth;

  const textMarginX = (visMaxX - visMinX) * 0.14;
  const textMarginY = (visMaxY - visMinY) * 0.14;
  const themeColorCache = new Map<string, string>();
  const resolveTextColor = (hex: string) => {
    if (!darkTheme) return hex;
    let mapped = themeColorCache.get(hex);
    if (!mapped) {
      mapped = transformCadHexForTheme(hex, true);
      themeColorCache.set(hex, mapped);
    }
    return mapped;
  };
  const haloColor = darkTheme ? 'rgba(14, 21, 32, 0.88)' : 'rgba(255, 255, 255, 0.86)';

  const drawTextPrim = (prim: DwgTextPrimitive) => {
    if (prim.x < visMinX - textMarginX || prim.x > visMaxX + textMarginX) return;
    if (prim.y < visMinY - textMarginY || prim.y > visMaxY + textMarginY) return;
    const fontPx = prim.height * scaleY;
    if (fontPx < 1.25) return;
    ctx.save();
    ctx.translate(toCanvasX(prim.x), toCanvasY(prim.y));
    if (Math.abs(prim.rotation) > 1e-4) {
      ctx.rotate(-prim.rotation);
    }
    const drawPx = Math.min(72, Math.max(6, fontPx));
    if (fontPx < drawPx) {
      const ratio = fontPx / drawPx;
      ctx.scale(ratio, ratio);
    }
    const fontWeight = effectiveLineWeight > 1.2 || drawPx < 11 ? 600 : 500;
    ctx.font = `${fontWeight} ${drawPx}px "JetBrains Mono", "Cairo", "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = prim.align ?? 'left';
    ctx.textBaseline = prim.baseline ?? 'alphabetic';

    if (drawPx >= 8.5 && (darkTheme || effectiveLineWeight > 1.2)) {
      ctx.strokeStyle = haloColor;
      ctx.lineWidth = Math.max(1.6, drawPx * 0.14);
      ctx.lineJoin = 'round';
      ctx.strokeText(prim.text, 0, 0);
    }
    ctx.fillStyle = resolveTextColor(prim.color);
    ctx.fillText(prim.text, 0, 0);
    ctx.restore();
  };

  if (skipLines || linesDrawnByGpu) {
    if (Array.isArray(scene.texts)) {
      for (let i = 0; i < scene.texts.length; i++) {
        drawTextPrim(scene.texts[i]);
      }
    } else {
      for (let i = 0; i < scene.primitives.length; i++) {
        const prim = scene.primitives[i];
        if (prim.kind === 'TEXT') drawTextPrim(prim);
      }
    }
    return canvas;
  }

  // Fallback for cached GPU-only scenes when WebGL is unavailable in CPU mode
  if (scene.primitives.length === 0 && (scene.gpuLineVertexCount > 0 || scene.gpuFillVertexCount > 0)) {
    const normToCx = (nx: number) => ((nx - normX) / normW) * canvas.width;
    const normToCy = (ny: number) => ((ny - normY) / normH) * canvas.height;
    const fc = scene.gpuFillCoords;
    const fcol = scene.gpuFillColors;
    for (let v = 0; v + 2 < scene.gpuFillVertexCount; v += 3) {
      const o = v * 2;
      const c = v * 4;
      ctx.fillStyle = `rgba(${fcol[c]},${fcol[c + 1]},${fcol[c + 2]},${(fcol[c + 3] / 255).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(normToCx(fc[o]), normToCy(fc[o + 1]));
      ctx.lineTo(normToCx(fc[o + 2]), normToCy(fc[o + 3]));
      ctx.lineTo(normToCx(fc[o + 4]), normToCy(fc[o + 5]));
      ctx.closePath();
      ctx.fill();
    }
    const lc = scene.gpuLineCoords;
    const lcol = scene.gpuLineColors;
    let lastRgba = -1;
    for (let v = 0; v + 1 < scene.gpuLineVertexCount; v += 2) {
      const o = v * 2;
      const x1 = lc[o];
      const y1 = lc[o + 1];
      const x2 = lc[o + 2];
      const y2 = lc[o + 3];
      if (
        (x1 < normX && x2 < normX) ||
        (x1 > normX + normW && x2 > normX + normW) ||
        (y1 < normY && y2 < normY) ||
        (y1 > normY + normH && y2 > normY + normH)
      ) {
        continue;
      }
      const c = v * 4;
      const key = (lcol[c] << 16) | (lcol[c + 1] << 8) | lcol[c + 2];
      if (key !== lastRgba) {
        lastRgba = key;
        const hex = `#${((1 << 24) | key).toString(16).slice(1)}`;
        ctx.strokeStyle = darkTheme ? transformCadHexForTheme(hex, true) : hex;
      }
      ctx.beginPath();
      ctx.moveTo(normToCx(x1), normToCy(y1));
      ctx.lineTo(normToCx(x2), normToCy(y2));
      ctx.stroke();
    }
    if (Array.isArray(scene.texts)) {
      for (let i = 0; i < scene.texts.length; i++) {
        drawTextPrim(scene.texts[i]);
      }
    }
    return canvas;
  }

  for (let i = 0; i < scene.primitives.length; i++) {
    const prim = scene.primitives[i];
    if (prim.kind === 'FILL') continue;
    if (prim.kind === 'TEXT') {
      drawTextPrim(prim);
      continue;
    }

    // CPU Canvas2D fallback for non-WebGL environments
    // Fast AABB viewport cull
    if (prim.maxX < visMinX || prim.minX > visMaxX || prim.maxY < visMinY || prim.minY > visMaxY) {
      continue;
    }

    if (prim.color !== activeColor) {
      activeColor = prim.color;
      ctx.strokeStyle = darkTheme ? transformCadHexForTheme(activeColor, true) : activeColor;
    }

    if (prim.kind === 'POLYLINE') {
      const coords = prim.coords;
      ctx.beginPath();
      ctx.moveTo(toCanvasX(coords[0]), toCanvasY(coords[1]));
      for (let k = 2; k < coords.length; k += 2) {
        ctx.lineTo(toCanvasX(coords[k]), toCanvasY(coords[k + 1]));
      }
      if (prim.closed) ctx.closePath();
      ctx.stroke();
    } else if (prim.kind === 'CIRCLE') {
      const rPx = prim.r * scaleX;
      if (rPx < 0.4) continue;
      ctx.beginPath();
      ctx.arc(toCanvasX(prim.cx), toCanvasY(prim.cy), rPx, 0, Math.PI * 2);
      ctx.stroke();
    } else if (prim.kind === 'ARC') {
      const rPx = prim.r * scaleX;
      if (rPx < 0.4) continue;
      ctx.beginPath();
      // World Y-up CCW translates to Canvas Y-down CW (anticlockwise=true)
      ctx.arc(
        toCanvasX(prim.cx),
        toCanvasY(prim.cy),
        rPx,
        -prim.startAngle,
        -prim.endAngle,
        true
      );
      ctx.stroke();
    }
  }

  return canvas;
}

export function buildRenderedDwgPage(scene: DwgScene, maxDim = 2200): RenderedPage {
  const { width, height } = computeDwgCanvasSize(scene.aspectRatio, maxDim);
  const canvas = renderDwgSceneToCanvas(scene, width, height);
  return {
    pageIndex: 0,
    width,
    height,
    baseScale: 1,
    detectedPdfScale: null,
    cadAutoScale: scene.cadAutoScale,
    canvas,
    cadReady: true,
    textHints: scene.textHints,
    vectorSegments: scene.vectorSegments,
    intersections: scene.intersections,
    spatialIndex: scene.spatialIndex,
  };
}

export function renderDwgRegionRoi(
  scene: DwgScene,
  pageIndex: number,
  plan: ViewportRoiPlan,
  options?: {
    skipLines?: boolean;
    transparentBg?: boolean;
    darkTheme?: boolean;
    lineWeight?: number;
  }
): HdViewportTile {
  const canvas = renderDwgSceneToCanvas(
    scene,
    plan.canvasWidth,
    plan.canvasHeight,
    {
      normX: plan.normX,
      normY: plan.normY,
      normW: plan.normW,
      normH: plan.normH,
    },
    1.05,
    options
  );
  return {
    pageIndex,
    baseX: plan.baseX,
    baseY: plan.baseY,
    baseW: plan.baseW,
    baseH: plan.baseH,
    normX: plan.normX,
    normY: plan.normY,
    normW: plan.normW,
    normH: plan.normH,
    canvas,
    pdfScale: plan.targetPdfScale,
  };
}
