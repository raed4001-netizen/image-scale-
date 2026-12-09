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
  DwgLayoutObject,
  DwgLeaderEntity,
  DwgLineEntity,
  DwgLTypeTableEntry,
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
  DwgStyleTableEntry,
  DwgTableEntity,
  DwgTextBase,
  DwgTextEntity,
  DwgToleranceEntity,
  DwgViewportEntity,
  DwgWipeoutEntity,
  DwgXlineEntity,
  LibreDwg as LibreDwgClass,
} from '@mlightcad/libredwg-web';
import { isDxfBuffer } from './fileDetection';
import {
  CadAutoScaleInfo,
  CadCurvePrimitive,
  CadDetectedShape,
  CadGpuBlockInstances,
  CadGpuBlockTemplate,
  CadLayerInfo,
  CadLayoutMeta,
  CadShapeSourceKind,
  CadStyleFontInfo,
  EngineLoadProgress,
  HdViewportTile,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PdfDimensionTextHint,
  PdfVectorSegment,
  RenderedPage,
} from '../types/scalemeter';
import {
  aciToDisplayHex,
  bridgePolygonHoles,
  buildDetectedShapeFromNormPoints,
  bulgeToArcPoints,
  CadWorldBounds,
  cleanCadText,
  clipLineToBounds2D,
  computeNormalizedFocusBounds,
  computeRobustBoundsFromSamples,
  computeSegmentIntersectionsFast,
  decodeMLeaderRawColor,
  evaluateBSpline,
  extractConnectedVectorShapes,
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
  signedPolygonArea2D,
  transformPoint2D,
  triangulateSimplePolygon,
} from './cadGeometry';
import { SpatialGridIndex, ViewportRoiPlan } from './spatialIndex';
import {
  AndroidCadDeviceTier,
  computeAndroidDwgExecutionPlan,
  detectBrowserAndroidCadCapabilities,
  renderDwgThumbnailFast2D,
} from './androidCadEngine';
import {
  colorHexToRgbaBytes,
  renderDwgLinesWithWebGLOffscreen,
  transformCadHexForTheme,
} from './webglCadRenderer';
import { buildShxTextVectorStrokes, getRegisteredShxFont } from './shxFontRegistry';

export interface DwgPolylinePrimitive {
  kind: 'POLYLINE';
  coords: number[]; // flat [x0, y0, x1, y1, ...] in CAD WCS
  closed: boolean;
  color: string;
  layerIndex?: number;
  dashCycleWorld?: number;
  dashRatio?: number;
  isHatchPattern?: boolean;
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
  layerIndex?: number;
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
  layerIndex?: number;
  dashCycleWorld?: number;
  dashRatio?: number;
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
  layerIndex?: number;
  fontName?: string;
  widthFactor?: number;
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
  layers?: CadLayerInfo[];
  layouts?: CadLayoutMeta[];
  activeLayoutIndex?: number;
  secondaryLayouts?: Record<number, DwgScene>;
  cadStyles?: CadStyleFontInfo[];
  vectorShapes?: CadDetectedShape[];
  bounds: CadWorldBounds;
  paddedBounds: CadWorldBounds;
  focusNormBounds?: NormalizedRect | null;
  aspectRatio: number;
  insUnitsCode: number;
  cadAutoScale: CadAutoScaleInfo | null;
  textHints: PdfDimensionTextHint[];
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  intersections: { x: number; y: number }[];
  spatialIndex: SpatialGridIndex;
  gpuLineCoords: Float32Array;
  gpuLineColors: Uint8Array;
  gpuLineLayers?: Uint16Array;
  gpuLineDashes?: Float32Array;
  gpuLineVertexCount: number;
  gpuFillCoords: Float32Array;
  gpuFillColors: Uint8Array;
  gpuFillLayers?: Uint16Array;
  gpuFillVertexCount: number;
  blockInstances?: CadGpuBlockInstances;
  cadReady?: boolean;
}

export interface DwgNativeShapeInput {
  pts: Point2D[];
  closed: boolean;
  layerIndex: number;
  sourceKind?: CadShapeSourceKind;
}

export interface DwgDeferredSnapInputs {
  primitives: DwgPrimitive[];
  rawNativeShapes: DwgNativeShapeInput[];
  paddedBounds: CadWorldBounds;
  blockInstances?: CadGpuBlockInstances;
  db?: DwgDatabase;
  layouts?: CadLayoutMeta[];
  activeLayoutIndex?: number;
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
  blockLineType?: string;
  clipBox?: CadWorldBounds;
  frozenLayerKeys?: ReadonlySet<string>;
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
    lineType?: string;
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
    blockLineType: blockColorMeta?.lineType ?? parent.blockLineType,
    clipBox: parent.clipBox,
    frozenLayerKeys: parent.frozenLayerKeys,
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
 * Iterates every normalized [0..1] line segment across hardware-instanced CAD blocks.
 */
export function iterateDwgBlockInstanceSegments(
  blockInstances: CadGpuBlockInstances | undefined,
  callback: (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    layerIndex: number,
    colorHex: string,
    dashCycleNorm: number,
    dashRatio: number
  ) => void
): void {
  if (!blockInstances || blockInstances.instanceCount <= 0) return;
  const {
    templates,
    templateLineCoords,
    templateLineColors,
    templateLineDashes,
    instanceMatrices,
    instanceTemplateIdx,
    instanceLayerIdx,
    instanceColors,
    instanceCount,
  } = blockInstances;

  const toHex = (r: number, g: number, b: number) =>
    `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;

  for (let i = 0; i < instanceCount; i++) {
    const tmpl = templates[instanceTemplateIdx[i]];
    if (!tmpl || tmpl.lineSegCount <= 0) continue;

    const mOff = i * 6;
    const a = instanceMatrices[mOff];
    const b = instanceMatrices[mOff + 1];
    const c = instanceMatrices[mOff + 2];
    const d = instanceMatrices[mOff + 3];
    const tx = instanceMatrices[mOff + 4];
    const ty = instanceMatrices[mOff + 5];
    const layerIdx = instanceLayerIdx[i] ?? 0;

    const icOff = i * 4;
    const hasOverride = instanceColors[icOff + 3] > 0;
    const overrideHex = hasOverride
      ? toHex(instanceColors[icOff], instanceColors[icOff + 1], instanceColors[icOff + 2])
      : '';

    const endSeg = tmpl.lineStartSeg + tmpl.lineSegCount;
    for (let s = tmpl.lineStartSeg; s < endSeg; s++) {
      const pOff = s * 4;
      const lx0 = templateLineCoords[pOff];
      const ly0 = templateLineCoords[pOff + 1];
      const lx1 = templateLineCoords[pOff + 2];
      const ly1 = templateLineCoords[pOff + 3];

      const x1 = a * lx0 + c * ly0 + tx;
      const y1 = b * lx0 + d * ly0 + ty;
      const x2 = a * lx1 + c * ly1 + tx;
      const y2 = b * lx1 + d * ly1 + ty;

      let colorHex = overrideHex;
      if (!colorHex) {
        const cOff = s * 8;
        colorHex = toHex(
          templateLineColors[cOff],
          templateLineColors[cOff + 1],
          templateLineColors[cOff + 2]
        );
      }
      const dashCycleNorm = templateLineDashes ? templateLineDashes[s * 2] : 0;
      const dashRatio = templateLineDashes ? templateLineDashes[s * 2 + 1] : 1;
      callback(x1, y1, x2, y2, layerIdx, colorHex, dashCycleNorm, dashRatio);
    }
  }
}

export function getDwgLayoutScene(rootScene: DwgScene, layoutIndex: number): DwgScene {
  if (layoutIndex === (rootScene.activeLayoutIndex ?? 0)) return rootScene;
  return rootScene.secondaryLayouts?.[layoutIndex] ?? rootScene;
}

/**
 * Liang-Barsky 2D segment clipping against an axis-aligned world box.
 */
function clipSegmentToWorldBox(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  box: CadWorldBounds
): [Point2D, Point2D] | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  let t0 = 0;
  let t1 = 1;
  const checks: [number, number][] = [
    [-dx, x1 - box.minX],
    [dx, box.maxX - x1],
    [-dy, y1 - box.minY],
    [dy, box.maxY - y1],
  ];
  for (const [p, q] of checks) {
    if (Math.abs(p) <= 1e-12) {
      if (q < 0) return null;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return null;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return null;
        if (r < t1) t1 = r;
      }
    }
  }
  if (t0 > t1) return null;
  return [
    { x: x1 + t0 * dx, y: y1 + t0 * dy },
    { x: x1 + t1 * dx, y: y1 + t1 * dy },
  ];
}

/**
 * Packs CAD vector primitives into normalized [0..1] GPU line-pair & fill-triangle buffers
 * (Float32Array positions + Uint8Array RGBA colors + Float32Array dash metadata) for WebGL2 rendering.
 */
export function packDwgSceneGpuBuffers(
  primitives: DwgPrimitive[],
  paddedBounds: CadWorldBounds,
  onProgress?: (packed: number, total: number) => void
): {
  gpuLineCoords: Float32Array;
  gpuLineColors: Uint8Array;
  gpuLineLayers: Uint16Array;
  gpuLineDashes: Float32Array;
  gpuLineVertexCount: number;
  gpuFillCoords: Float32Array;
  gpuFillColors: Uint8Array;
  gpuFillLayers: Uint16Array;
  gpuFillVertexCount: number;
} {
  const pbW = Math.max(1e-9, paddedBounds.width);
  const pbH = Math.max(1e-9, paddedBounds.height);
  const pbMaxSpan = Math.max(pbW, pbH);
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

  const segTotal = Math.floor(totalVerts / 2);
  const gpuLineCoords = new Float32Array(totalVerts * 2);
  const gpuLineColors = new Uint8Array(totalVerts * 4);
  const gpuLineLayers = new Uint16Array(segTotal);
  const gpuLineDashes = new Float32Array(segTotal * 2);
  const gpuFillCoords = new Float32Array(totalFillVerts * 2);
  const gpuFillColors = new Uint8Array(totalFillVerts * 4);
  const gpuFillLayers = new Uint16Array(Math.floor(totalFillVerts / 3));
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
    rgba: [number, number, number, number],
    layerIdx: number,
    dashCycleNorm: number,
    dashRatio: number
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

    const segIdx = vIdx >> 1;
    gpuLineLayers[segIdx] = layerIdx;
    const dOff = segIdx * 2;
    gpuLineDashes[dOff] = dashCycleNorm;
    gpuLineDashes[dOff + 1] = dashRatio;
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
    const layerIdx = prim.layerIndex ?? 0;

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
        gpuFillLayers[Math.floor(fIdx / 3)] = layerIdx;
        fIdx += 3;
      }
      continue;
    }

    const dashCycleNorm =
      prim.dashCycleWorld && prim.dashCycleWorld > 0 ? prim.dashCycleWorld / pbMaxSpan : 0;
    const dashRatio = prim.dashRatio ?? 1;

    if (prim.kind === 'POLYLINE') {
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
          rgba,
          layerIdx,
          dashCycleNorm,
          dashRatio
        );
      }
    } else if (prim.kind === 'CIRCLE') {
      let prevX = (prim.cx + prim.r - pbMinX) * invW;
      let prevY = (pbMaxY - prim.cy) * invH;
      for (let s = 1; s <= circleSteps; s++) {
        const ang = (s / circleSteps) * Math.PI * 2;
        const nx = (prim.cx + Math.cos(ang) * prim.r - pbMinX) * invW;
        const ny = (pbMaxY - (prim.cy + Math.sin(ang) * prim.r)) * invH;
        pushSeg(prevX, prevY, nx, ny, rgba, layerIdx, dashCycleNorm, dashRatio);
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
        pushSeg(prevX, prevY, nx, ny, rgba, layerIdx, dashCycleNorm, dashRatio);
        prevX = nx;
        prevY = ny;
      }
    }
  }

  return {
    gpuLineCoords,
    gpuLineColors,
    gpuLineLayers,
    gpuLineDashes,
    gpuLineVertexCount: vIdx,
    gpuFillCoords,
    gpuFillColors,
    gpuFillLayers,
    gpuFillVertexCount: fIdx,
  };
}

type FilteredGpuBuffers = {
  gpuLineCoords: Float32Array;
  gpuLineColors: Uint8Array;
  gpuLineDashes?: Float32Array;
  gpuLineVertexCount: number;
  gpuFillCoords: Float32Array;
  gpuFillColors: Uint8Array;
  gpuFillVertexCount: number;
};

const filteredDwgGpuCache = new WeakMap<DwgScene, Map<string, FilteredGpuBuffers>>();

/**
 * Filters packed WebGL2 line and fill buffers by visible DWG layers.
 * Zero-copy passthrough when no layers are hidden, with per-scene WeakMap caching for instant mobile toggles.
 */
export function filterDwgGpuBuffersByLayers(
  scene: DwgScene,
  hiddenLayers?: ReadonlySet<number>
): FilteredGpuBuffers {
  if (!hiddenLayers || hiddenLayers.size === 0 || (!scene.gpuLineLayers && !scene.gpuFillLayers)) {
    return {
      gpuLineCoords: scene.gpuLineCoords,
      gpuLineColors: scene.gpuLineColors,
      gpuLineDashes: scene.gpuLineDashes,
      gpuLineVertexCount: scene.gpuLineVertexCount,
      gpuFillCoords: scene.gpuFillCoords,
      gpuFillColors: scene.gpuFillColors,
      gpuFillVertexCount: scene.gpuFillVertexCount,
    };
  }

  const cacheKey = Array.from(hiddenLayers).sort((a, b) => a - b).join(',');
  let sceneCache = filteredDwgGpuCache.get(scene);
  const cached = sceneCache?.get(cacheKey);
  if (cached) return cached;

  let outLineCoords = scene.gpuLineCoords;
  let outLineColors = scene.gpuLineColors;
  let outLineDashes = scene.gpuLineDashes;
  let outLineVerts = scene.gpuLineVertexCount;

  if (scene.gpuLineLayers && scene.gpuLineVertexCount >= 2) {
    const segCount = Math.min(scene.gpuLineLayers.length, scene.gpuLineVertexCount >> 1);
    let keptSegs = 0;
    for (let s = 0; s < segCount; s++) {
      if (!hiddenLayers.has(scene.gpuLineLayers[s])) keptSegs++;
    }
    if (keptSegs < segCount) {
      outLineCoords = new Float32Array(keptSegs * 4);
      outLineColors = new Uint8Array(keptSegs * 8);
      const srcDashes = scene.gpuLineDashes;
      const hasDashes = Boolean(srcDashes && srcDashes.length >= segCount * 2);
      outLineDashes = hasDashes ? new Float32Array(keptSegs * 2) : undefined;
      let w = 0;
      for (let s = 0; s < segCount; s++) {
        if (hiddenLayers.has(scene.gpuLineLayers[s])) continue;
        const srcP = s * 4;
        const dstP = w * 4;
        outLineCoords[dstP] = scene.gpuLineCoords[srcP];
        outLineCoords[dstP + 1] = scene.gpuLineCoords[srcP + 1];
        outLineCoords[dstP + 2] = scene.gpuLineCoords[srcP + 2];
        outLineCoords[dstP + 3] = scene.gpuLineCoords[srcP + 3];

        const srcC = s * 8;
        const dstC = w * 8;
        for (let k = 0; k < 8; k++) {
          outLineColors[dstC + k] = scene.gpuLineColors[srcC + k];
        }
        if (outLineDashes && srcDashes) {
          const srcD = s * 2;
          const dstD = w * 2;
          outLineDashes[dstD] = srcDashes[srcD];
          outLineDashes[dstD + 1] = srcDashes[srcD + 1];
        }
        w++;
      }
      outLineVerts = keptSegs * 2;
    }
  }

  let outFillCoords = scene.gpuFillCoords;
  let outFillColors = scene.gpuFillColors;
  let outFillVerts = scene.gpuFillVertexCount;

  if (scene.gpuFillLayers && scene.gpuFillVertexCount >= 3) {
    const triCount = Math.min(scene.gpuFillLayers.length, Math.floor(scene.gpuFillVertexCount / 3));
    let keptTris = 0;
    for (let t = 0; t < triCount; t++) {
      if (!hiddenLayers.has(scene.gpuFillLayers[t])) keptTris++;
    }
    if (keptTris < triCount) {
      outFillCoords = new Float32Array(keptTris * 6);
      outFillColors = new Uint8Array(keptTris * 12);
      let w = 0;
      for (let t = 0; t < triCount; t++) {
        if (hiddenLayers.has(scene.gpuFillLayers[t])) continue;
        const srcP = t * 6;
        const dstP = w * 6;
        for (let k = 0; k < 6; k++) {
          outFillCoords[dstP + k] = scene.gpuFillCoords[srcP + k];
        }
        const srcC = t * 12;
        const dstC = w * 12;
        for (let k = 0; k < 12; k++) {
          outFillColors[dstC + k] = scene.gpuFillColors[srcC + k];
        }
        w++;
      }
      outFillVerts = keptTris * 3;
    }
  }

  const filteredResult: FilteredGpuBuffers = {
    gpuLineCoords: outLineCoords,
    gpuLineColors: outLineColors,
    gpuLineDashes: outLineDashes,
    gpuLineVertexCount: outLineVerts,
    gpuFillCoords: outFillCoords,
    gpuFillColors: outFillColors,
    gpuFillVertexCount: outFillVerts,
  };
  if (!sceneCache) {
    sceneCache = new Map();
    filteredDwgGpuCache.set(scene, sceneCache);
  }
  if (sceneCache.size >= 24) {
    const oldest = sceneCache.keys().next().value;
    if (oldest !== undefined) sceneCache.delete(oldest);
  }
  sceneCache.set(cacheKey, filteredResult);
  return filteredResult;
}

/**
 * Extracts only the line and fill coordinates belonging to `targetLayerIndex` for fast
 * live canvas layer hover spotlighting without rebuilding full WebGL geometry.
 */
export function filterDwgGpuBuffersBySingleLayer(
  scene: DwgScene,
  targetLayerIndex: number
): {
  gpuLineCoords: Float32Array;
  gpuLineVertexCount: number;
  gpuFillCoords: Float32Array;
  gpuFillVertexCount: number;
} {
  let keptLineSegs = 0;
  if (scene.gpuLineLayers && scene.gpuLineVertexCount >= 2) {
    const segCount = Math.min(scene.gpuLineLayers.length, scene.gpuLineVertexCount >> 1);
    for (let s = 0; s < segCount; s++) {
      if (scene.gpuLineLayers[s] === targetLayerIndex) keptLineSegs++;
    }
  }

  let keptBlockSegs = 0;
  const blk = scene.blockInstances;
  if (blk && blk.instanceCount > 0) {
    for (let i = 0; i < blk.instanceCount; i++) {
      if (blk.instanceLayerIdx[i] === targetLayerIndex) {
        const tmpl = blk.templates[blk.instanceTemplateIdx[i]];
        if (tmpl) keptBlockSegs += tmpl.lineSegCount;
      }
    }
  }

  const totalSegs = keptLineSegs + keptBlockSegs;
  const outLineCoords = new Float32Array(totalSegs * 4);
  let wLine = 0;
  if (keptLineSegs > 0 && scene.gpuLineLayers && scene.gpuLineVertexCount >= 2) {
    const segCount = Math.min(scene.gpuLineLayers.length, scene.gpuLineVertexCount >> 1);
    for (let s = 0; s < segCount; s++) {
      if (scene.gpuLineLayers[s] !== targetLayerIndex) continue;
      const srcP = s * 4;
      const dstP = wLine * 4;
      outLineCoords[dstP] = scene.gpuLineCoords[srcP];
      outLineCoords[dstP + 1] = scene.gpuLineCoords[srcP + 1];
      outLineCoords[dstP + 2] = scene.gpuLineCoords[srcP + 2];
      outLineCoords[dstP + 3] = scene.gpuLineCoords[srcP + 3];
      wLine++;
    }
  }
  if (keptBlockSegs > 0 && blk) {
    for (let i = 0; i < blk.instanceCount; i++) {
      if (blk.instanceLayerIdx[i] !== targetLayerIndex) continue;
      const tmpl = blk.templates[blk.instanceTemplateIdx[i]];
      if (!tmpl || tmpl.lineSegCount <= 0) continue;
      const mOff = i * 6;
      const a = blk.instanceMatrices[mOff];
      const b = blk.instanceMatrices[mOff + 1];
      const c = blk.instanceMatrices[mOff + 2];
      const d = blk.instanceMatrices[mOff + 3];
      const tx = blk.instanceMatrices[mOff + 4];
      const ty = blk.instanceMatrices[mOff + 5];
      const endSeg = tmpl.lineStartSeg + tmpl.lineSegCount;
      for (let s = tmpl.lineStartSeg; s < endSeg; s++) {
        const srcP = s * 4;
        const lx0 = blk.templateLineCoords[srcP];
        const ly0 = blk.templateLineCoords[srcP + 1];
        const lx1 = blk.templateLineCoords[srcP + 2];
        const ly1 = blk.templateLineCoords[srcP + 3];
        const dstP = wLine * 4;
        outLineCoords[dstP] = a * lx0 + c * ly0 + tx;
        outLineCoords[dstP + 1] = b * lx0 + d * ly0 + ty;
        outLineCoords[dstP + 2] = a * lx1 + c * ly1 + tx;
        outLineCoords[dstP + 3] = b * lx1 + d * ly1 + ty;
        wLine++;
      }
    }
  }
  const outLineVerts = wLine * 2;

  let keptTris = 0;
  if (scene.gpuFillLayers && scene.gpuFillVertexCount >= 3) {
    const triCount = Math.min(scene.gpuFillLayers.length, Math.floor(scene.gpuFillVertexCount / 3));
    for (let t = 0; t < triCount; t++) {
      if (scene.gpuFillLayers[t] === targetLayerIndex) keptTris++;
    }
  }
  let keptBlockTris = 0;
  if (blk && blk.instanceCount > 0) {
    for (let i = 0; i < blk.instanceCount; i++) {
      if (blk.instanceLayerIdx[i] === targetLayerIndex) {
        const tmpl = blk.templates[blk.instanceTemplateIdx[i]];
        if (tmpl) keptBlockTris += tmpl.fillTriCount;
      }
    }
  }
  const outFillCoords = new Float32Array((keptTris + keptBlockTris) * 6);
  let wFill = 0;
  if (keptTris > 0 && scene.gpuFillLayers && scene.gpuFillVertexCount >= 3) {
    const triCount = Math.min(scene.gpuFillLayers.length, Math.floor(scene.gpuFillVertexCount / 3));
    for (let t = 0; t < triCount; t++) {
      if (scene.gpuFillLayers[t] !== targetLayerIndex) continue;
      const srcP = t * 6;
      const dstP = wFill * 6;
      for (let k = 0; k < 6; k++) {
        outFillCoords[dstP + k] = scene.gpuFillCoords[srcP + k];
      }
      wFill++;
    }
  }
  if (keptBlockTris > 0 && blk) {
    for (let i = 0; i < blk.instanceCount; i++) {
      if (blk.instanceLayerIdx[i] !== targetLayerIndex) continue;
      const tmpl = blk.templates[blk.instanceTemplateIdx[i]];
      if (!tmpl || tmpl.fillTriCount <= 0) continue;
      const mOff = i * 6;
      const a = blk.instanceMatrices[mOff];
      const b = blk.instanceMatrices[mOff + 1];
      const c = blk.instanceMatrices[mOff + 2];
      const d = blk.instanceMatrices[mOff + 3];
      const tx = blk.instanceMatrices[mOff + 4];
      const ty = blk.instanceMatrices[mOff + 5];
      const endTri = tmpl.fillStartTri + tmpl.fillTriCount;
      for (let t = tmpl.fillStartTri; t < endTri; t++) {
        const srcP = t * 6;
        const dstP = wFill * 6;
        for (let k = 0; k < 3; k++) {
          const lx = blk.templateFillCoords[srcP + k * 2];
          const ly = blk.templateFillCoords[srcP + k * 2 + 1];
          outFillCoords[dstP + k * 2] = a * lx + c * ly + tx;
          outFillCoords[dstP + k * 2 + 1] = b * lx + d * ly + ty;
        }
        wFill++;
      }
    }
  }
  const outFillVerts = wFill * 3;

  return {
    gpuLineCoords: outLineCoords,
    gpuLineVertexCount: outLineVerts,
    gpuFillCoords: outFillCoords,
    gpuFillVertexCount: outFillVerts,
  };
}

export function hasRenderableDwgGeometry(scene: DwgScene | null | undefined): boolean {
  if (!scene) return false;
  return (
    scene.primitives.length > 0 ||
    scene.gpuLineVertexCount > 0 ||
    scene.gpuFillVertexCount > 0 ||
    (scene.blockInstances?.instanceCount ?? 0) > 0 ||
    (scene.texts?.length ?? 0) > 0
  );
}

interface DiscoveredLayoutTarget {
  meta: CadLayoutMeta;
  blockRecord: DwgBlockRecordTableEntry | null;
}

export function collectDwgLayouts(db: DwgDatabase): DiscoveredLayoutTarget[] {
  const modelSpaceBlocks: DwgBlockRecordTableEntry[] = [];
  const blockByHandle = new Map<string, DwgBlockRecordTableEntry>();
  const paperBlocks: DwgBlockRecordTableEntry[] = [];

  for (const blk of db.tables?.BLOCK_RECORD?.entries ?? []) {
    if (!blk) continue;
    const nh = normalizeHandleFast(blk.handle);
    if (nh) blockByHandle.set(nh, blk);
    const low = blk.name?.trim().toLowerCase() ?? '';
    if (low === '*model_space') {
      modelSpaceBlocks.push(blk);
    } else if (low.startsWith('*paper_space')) {
      paperBlocks.push(blk);
    }
  }

  const modelEntityCount =
    modelSpaceBlocks.reduce((acc, b) => acc + (b.entities?.length ?? 0), 0) ||
    (Array.isArray(db.entities) ? db.entities.length : 0);

  const rawLayouts = Array.isArray(db.objects?.LAYOUT) ? db.objects.LAYOUT : [];
  const paperDescriptors: Array<{
    name: string;
    blockName: string;
    tabOrder: number;
    blockRecord: DwgBlockRecordTableEntry;
    entityCount: number;
    viewportCount: number;
  }> = [];
  const seenBlockKeys = new Set<string>();

  const countDrawableAndViewports = (entities: DwgEntity[] | undefined) => {
    let entityCount = 0;
    let viewportCount = 0;
    for (const e of entities ?? []) {
      if (!e) continue;
      if (e.type === 'VIEWPORT') {
        const vp = e as DwgViewportEntity;
        if ((vp.viewportId ?? 0) >= 2 && ((vp.statusBitFlags ?? 0) & 131072) === 0) {
          viewportCount++;
        }
      } else {
        entityCount++;
      }
    }
    return { entityCount, viewportCount };
  };

  let modelTabName = 'Model';
  for (const lay of rawLayouts) {
    if (!lay) continue;
    const blk = lay.paperSpaceTableId
      ? blockByHandle.get(normalizeHandleFast(lay.paperSpaceTableId))
      : undefined;
    const blkLow = blk?.name?.trim().toLowerCase() ?? '';
    const layName = lay.layoutName?.trim() || '';
    if (blkLow === '*model_space' || layName.toLowerCase() === 'model') {
      if (layName) modelTabName = layName;
      continue;
    }
    if (!blk || !blk.entities?.length) continue;
    const bKey = blkLow || normalizeHandleFast(blk.handle);
    if (seenBlockKeys.has(bKey)) continue;
    seenBlockKeys.add(bKey);
    const counts = countDrawableAndViewports(blk.entities);
    if (counts.entityCount === 0 && counts.viewportCount === 0) continue;
    paperDescriptors.push({
      name: layName || blk.name || `Layout${paperDescriptors.length + 1}`,
      blockName: blk.name || '*Paper_Space',
      tabOrder: lay.tabOrder ?? 999,
      blockRecord: blk,
      entityCount: counts.entityCount,
      viewportCount: counts.viewportCount,
    });
  }

  // Fallback for DXFs/DWGs where BLOCK_RECORD has *Paper_Space* entries without LAYOUT object links
  for (const blk of paperBlocks) {
    const bKey = blk.name?.trim().toLowerCase() || normalizeHandleFast(blk.handle);
    if (seenBlockKeys.has(bKey)) continue;
    const counts = countDrawableAndViewports(blk.entities);
    if (counts.entityCount === 0 && counts.viewportCount === 0) continue;
    seenBlockKeys.add(bKey);
    const suffixMatch = /\*paper_space(\d*)/i.exec(blk.name || '');
    const layoutNum = suffixMatch && suffixMatch[1] ? Number.parseInt(suffixMatch[1], 10) + 2 : 1;
    paperDescriptors.push({
      name: `Layout${layoutNum}`,
      blockName: blk.name || '*Paper_Space',
      tabOrder: 100 + paperDescriptors.length,
      blockRecord: blk,
      entityCount: counts.entityCount,
      viewportCount: counts.viewportCount,
    });
  }

  paperDescriptors.sort((a, b) => a.tabOrder - b.tabOrder);

  const targets: DiscoveredLayoutTarget[] = [];
  const modelIsSparse = modelEntityCount <= 2 && paperDescriptors.length > 0;
  if (!modelIsSparse) {
    targets.push({
      meta: {
        index: 0,
        name: modelTabName,
        blockName: '*Model_Space',
        isModelSpace: true,
        entityCount: modelEntityCount,
        viewportCount: 0,
      },
      blockRecord: null,
    });
  }

  for (const pd of paperDescriptors) {
    targets.push({
      meta: {
        index: targets.length,
        name: pd.name,
        blockName: pd.blockName,
        isModelSpace: false,
        entityCount: pd.entityCount,
        viewportCount: pd.viewportCount,
      },
      blockRecord: pd.blockRecord,
    });
  }

  if (targets.length === 0) {
    targets.push({
      meta: {
        index: 0,
        name: modelTabName,
        blockName: '*Model_Space',
        isModelSpace: true,
        entityCount: modelEntityCount,
        viewportCount: 0,
      },
      blockRecord: null,
    });
  }

  return targets;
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
    layoutIndex?: number;
    buildSecondaryLayouts?: boolean;
    onProgress?: (p: EngineLoadProgress) => void;
  }
): DwgScene {
  return buildDwgSceneFromDatabaseProgressive(db, {
    ...options,
    deferSnapAndShapes: false,
  }).scene;
}

export function buildDwgSceneFromDatabaseProgressive(
  db: DwgDatabase,
  options?: {
    skipSpatialIndex?: boolean;
    deferSnapAndShapes?: boolean;
    fileSizeBytes?: number;
    layoutIndex?: number;
    buildSecondaryLayouts?: boolean;
    isMobileProfile?: boolean;
    androidTier?: AndroidCadDeviceTier;
    onProgress?: (p: EngineLoadProgress) => void;
  }
): { scene: DwgScene; deferredSnapInputs?: DwgDeferredSnapInputs } {
  const dwgPlan = computeAndroidDwgExecutionPlan(
    options?.androidTier ?? Boolean(options?.isMobileProfile)
  );
  const normalizeHandle = normalizeHandleFast;
  const onProgress = options?.onProgress;
  const fileSizeBytes = options?.fileSizeBytes;
  const deferSnapAndShapes = Boolean(options?.deferSnapAndShapes);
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
  const layerHandleMap = new Map<string, string>();
  const layerList: CadLayerInfo[] = [];
  const layerIndexByKey = new Map<string, number>();

  const ensureLayerEntry = (
    rawName: string | undefined,
    entry?: DwgLayerTableEntry
  ): { index: number; defaultVisible: boolean } => {
    const trimmed = (rawName ?? '').trim() || '0';
    const key = toLowerTrim(trimmed);
    const existing = layerIndexByKey.get(key);
    if (existing !== undefined) {
      return { index: existing, defaultVisible: layerList[existing].defaultVisible };
    }
    const resolvedEntry = entry ?? layerMap.get(key);
    const extLayer = resolvedEntry as
      | (DwgLayerTableEntry & { __hasTrueColor?: boolean; colorName?: string })
      | undefined;
    const defaultVisible = resolvedEntry ? !(resolvedEntry.off || resolvedEntry.frozen) : true;
    const color = resolvedEntry
      ? aciToDisplayHex(
          256,
          undefined,
          resolvedEntry.colorIndex,
          resolvedEntry.color,
          extLayer?.colorName,
          Boolean(extLayer?.__hasTrueColor)
        )
      : '#111827';
    const index = layerList.length;
    layerList.push({
      index,
      name: resolvedEntry?.name?.trim() || trimmed,
      color,
      defaultVisible,
      entityCount: 0,
    });
    layerIndexByKey.set(key, index);
    return { index, defaultVisible };
  };

  for (const layer of db.tables?.LAYER?.entries ?? []) {
    if (layer?.name) {
      const k = layer.name.trim().toLowerCase();
      layerMap.set(k, layer);
      const lh = normalizeHandle(layer.handle);
      if (lh) layerHandleMap.set(lh, k);
    }
  }
  ensureLayerEntry('0', layerMap.get('0'));
  for (const layer of db.tables?.LAYER?.entries ?? []) {
    if (layer?.name) {
      ensureLayerEntry(layer.name, layer);
    }
  }

  // Parse LTYPE table + global LTSCALE for dashed/centerline CAD linetypes
  interface ResolvedLTypePattern {
    cycleLength: number;
    dashRatio: number; // <0 encodes dash-dot-dash
  }
  const ltypeMap = new Map<string, ResolvedLTypePattern>();
  const globalLtScale =
    db.header?.LTSCALE && Number.isFinite(db.header.LTSCALE) && db.header.LTSCALE > 0
      ? db.header.LTSCALE
      : 1;
  for (const lt of (db.tables?.LTYPE?.entries ?? []) as DwgLTypeTableEntry[]) {
    if (!lt?.name) continue;
    const k = toLowerTrim(lt.name);
    if (!k || k === 'continuous' || k === 'bylayer' || k === 'byblock') continue;
    const pattern = Array.isArray(lt.pattern) ? lt.pattern : [];
    if (pattern.length > 0) {
      let totalLen = 0;
      let firstDash = 0;
      let dashCount = 0;
      let gapCount = 0;
      let solidLen = 0;
      for (const el of pattern) {
        const seg = Number(el?.elementLength ?? 0);
        if (!Number.isFinite(seg)) continue;
        const absLen = Math.abs(seg);
        if (seg > 1e-6) {
          if (dashCount === 0) firstDash = seg;
          dashCount++;
          solidLen += seg;
          totalLen += seg;
        } else if (seg < -1e-6) {
          gapCount++;
          totalLen += absLen;
        } else {
          // Dot (0-length)
          dashCount++;
          solidLen += 0.04;
          totalLen += 0.04;
        }
      }
      const cycle =
        lt.totalPatternLength && lt.totalPatternLength > 1e-6 ? lt.totalPatternLength : totalLen;
      if (cycle > 1e-6 && gapCount > 0 && solidLen > 0) {
        const totalRatio = Math.max(0.1, Math.min(0.92, solidLen / cycle));
        const isDashDot = dashCount >= 2 && firstDash > 0;
        const encodedRatio = isDashDot
          ? -Math.max(0.35, Math.min(0.72, firstDash / cycle))
          : totalRatio;
        ltypeMap.set(k, { cycleLength: cycle, dashRatio: encodedRatio });
        continue;
      }
    }
    // Name-based fallback for DXFs/DWGs referencing standard linetype names without element arrays
    if (k.includes('center') || k.includes('dashdot') || k.includes('phantom')) {
      ltypeMap.set(k, { cycleLength: 18, dashRatio: -0.58 });
    } else if (k.includes('hidden') || k.includes('dash')) {
      ltypeMap.set(k, { cycleLength: 10, dashRatio: 0.62 });
    } else if (k.includes('dot')) {
      ltypeMap.set(k, { cycleLength: 4.5, dashRatio: 0.28 });
    }
  }

  const resolveDash = (
    entity: DwgEntity,
    ctx: FlattenContext,
    effectiveLayerName: string
  ): { dashCycleWorld?: number; dashRatio?: number } => {
    const rawLt = (entity.lineType ?? '').trim();
    const rawLow = rawLt ? toLowerTrim(rawLt) : '';
    let ltKey = rawLow;
    if (!ltKey || ltKey === 'bylayer') {
      const layerEntry = layerMap.get(toLowerTrim(effectiveLayerName));
      ltKey = layerEntry?.lineType ? toLowerTrim(layerEntry.lineType) : '';
    } else if (ltKey === 'byblock') {
      ltKey = ctx.blockLineType ? toLowerTrim(ctx.blockLineType) : '';
    }
    if (!ltKey || ltKey === 'continuous' || ltKey === 'bylayer' || ltKey === 'byblock') {
      return {};
    }
    const pat = ltypeMap.get(ltKey);
    if (!pat) return {};
    const entScale =
      entity.lineTypeScale && Number.isFinite(entity.lineTypeScale) && entity.lineTypeScale > 0
        ? entity.lineTypeScale
        : 1;
    const worldScale = Math.max(1e-4, Math.max(Math.abs(ctx.sx), Math.abs(ctx.sy)));
    return {
      dashCycleWorld: pat.cycleLength * globalLtScale * entScale * worldScale,
      dashRatio: pat.dashRatio,
    };
  };

  // Parse STYLE table for SHX / font metadata and width factors
  const styleMap = new Map<string, { fontName: string; widthFactor: number }>();
  const cadStyles: CadStyleFontInfo[] = [];
  for (const st of (db.tables?.STYLE?.entries ?? []) as DwgStyleTableEntry[]) {
    if (!st?.name) continue;
    const fontName = (st.font || st.bigFont || '').trim();
    const widthFactor =
      Number.isFinite(st.widthFactor) && st.widthFactor > 0.05 && st.widthFactor < 20
        ? st.widthFactor
        : 1;
    styleMap.set(toLowerTrim(st.name), { fontName, widthFactor });
    if (fontName) {
      cadStyles.push({
        styleName: st.name.trim(),
        fontFile: fontName,
        bigFontFile: st.bigFont?.trim() || undefined,
        widthFactor: widthFactor !== 1 ? widthFactor : undefined,
      });
    }
  }
  const resolveTextStyle = (styleName?: string): { fontName?: string; widthFactor?: number } => {
    if (!styleName) return {};
    const found = styleMap.get(toLowerTrim(styleName));
    if (!found) return {};
    return {
      fontName: found.fontName || undefined,
      widthFactor: found.widthFactor !== 1 ? found.widthFactor : undefined,
    };
  };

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
  const rawNativeShapes: {
    pts: Point2D[];
    closed: boolean;
    layerIndex: number;
    sourceKind?: CadShapeSourceKind;
  }[] = [];
  const deferredRays: {
    origin: Point2D;
    dir: Point2D;
    color: string;
    isRay: boolean;
    layerIndex: number;
    defaultVisible: boolean;
  }[] = [];
  const deferredPoints: {
    x: number;
    y: number;
    color: string;
    layerIndex: number;
    defaultVisible: boolean;
  }[] = [];

  let currentLayerIndex = 0;
  let currentLayerDefaultVisible = true;
  let currentEntityCounted = false;
  const markCurrentEntityEmitted = () => {
    if (!currentEntityCounted) {
      currentEntityCounted = true;
      if (layerList[currentLayerIndex]) {
        layerList[currentLayerIndex].entityCount++;
      }
    }
  };
  const recordNativeShape = (
    pts: Point2D[],
    closed: boolean,
    layerIndex: number,
    sourceKind?: CadShapeSourceKind
  ) => {
    const minPts =
      sourceKind === 'ARC' ||
      sourceKind === 'ELLIPSE' ||
      sourceKind === 'SPLINE' ||
      (!closed && sourceKind === 'POLYLINE')
        ? 2
        : 3;
    if (rawNativeShapes.length >= 12000 || pts.length < minPts) return;
    rawNativeShapes.push({ pts, closed, layerIndex, sourceKind });
  };

  // Incremental exact bounds + bounded quantile reservoir/stride sample (O(1) memory, zero sort stall)
  // Track BOTH defaultVisible geometry bounds (primary) and all-layers bounds (fallback when all layers are off).
  const SAMPLE_CAP = 8192;
  let totalRecordedPts = 0;
  let sampleStride = 1;
  let rawMinX = Infinity;
  let rawMaxX = -Infinity;
  let rawMinY = Infinity;
  let rawMaxY = -Infinity;
  const sampleXs: number[] = [];
  const sampleYs: number[] = [];

  let allTotalRecordedPts = 0;
  let allSampleStride = 1;
  let allMinX = Infinity;
  let allMaxX = -Infinity;
  let allMinY = Infinity;
  let allMaxY = -Infinity;
  const allSampleXs: number[] = [];
  const allSampleYs: number[] = [];

  const recordPoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;

    if (x < allMinX) allMinX = x;
    if (x > allMaxX) allMaxX = x;
    if (y < allMinY) allMinY = y;
    if (y > allMaxY) allMaxY = y;
    if (allTotalRecordedPts % allSampleStride === 0) {
      if (allSampleXs.length >= SAMPLE_CAP) {
        let writeIdx = 0;
        for (let i = 0; i < allSampleXs.length; i += 2) {
          allSampleXs[writeIdx] = allSampleXs[i];
          allSampleYs[writeIdx] = allSampleYs[i];
          writeIdx++;
        }
        allSampleXs.length = writeIdx;
        allSampleYs.length = writeIdx;
        allSampleStride *= 2;
      }
      allSampleXs.push(x);
      allSampleYs.push(y);
    }
    allTotalRecordedPts++;

    if (!currentLayerDefaultVisible) return;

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

  let activeClipBox: CadWorldBounds | undefined;

  const isInsideClip = (x: number, y: number): boolean => {
    if (!activeClipBox) return true;
    return (
      x >= activeClipBox.minX - 1e-6 &&
      x <= activeClipBox.maxX + 1e-6 &&
      y >= activeClipBox.minY - 1e-6 &&
      y <= activeClipBox.maxY + 1e-6
    );
  };

  const pushTextPrimitive = (
    x: number,
    y: number,
    text: string,
    height: number,
    rotation: number,
    color: string,
    align?: CanvasTextAlign,
    baseline?: CanvasTextBaseline,
    fontName?: string,
    widthFactor?: number
  ) => {
    if (!text || !Number.isFinite(x) || !Number.isFinite(y)) return;
    if (!isInsideClip(x, y)) return;
    recordPoint(x, y);
    markCurrentEntityEmitted();
    const item: DwgTextPrimitive = {
      kind: 'TEXT',
      x,
      y,
      text,
      height: Math.max(1e-4, height),
      rotation: Number.isFinite(rotation) ? rotation : 0,
      color,
      layerIndex: currentLayerIndex,
      fontName,
      widthFactor,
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

  const pushPolyline = (
    pts: Point2D[],
    closed: boolean,
    color: string,
    dash?: { dashCycleWorld?: number; dashRatio?: number },
    isHatchPattern = false
  ) => {
    if (pts.length < 2) return;
    if (activeClipBox) {
      const box = activeClipBox;
      const limit = closed ? pts.length : pts.length - 1;
      for (let i = 0; i < limit; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % pts.length];
        if (!Number.isFinite(a.x) || !Number.isFinite(a.y) || !Number.isFinite(b.x) || !Number.isFinite(b.y)) {
          continue;
        }
        const clipped = clipSegmentToWorldBox(a.x, a.y, b.x, b.y, box);
        if (!clipped) continue;
        recordPoint(clipped[0].x, clipped[0].y);
        recordPoint(clipped[1].x, clipped[1].y);
        markCurrentEntityEmitted();
        primitives.push({
          kind: 'POLYLINE',
          coords: [clipped[0].x, clipped[0].y, clipped[1].x, clipped[1].y],
          closed: false,
          color,
          layerIndex: currentLayerIndex,
          dashCycleWorld: dash?.dashCycleWorld,
          dashRatio: dash?.dashRatio,
          isHatchPattern: isHatchPattern || undefined,
          minX: Math.min(clipped[0].x, clipped[1].x),
          minY: Math.min(clipped[0].y, clipped[1].y),
          maxX: Math.max(clipped[0].x, clipped[1].x),
          maxY: Math.max(clipped[0].y, clipped[1].y),
        });
      }
      return;
    }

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
      markCurrentEntityEmitted();
      primitives.push({
        kind: 'POLYLINE',
        coords,
        closed,
        color,
        layerIndex: currentLayerIndex,
        dashCycleWorld: dash?.dashCycleWorld,
        dashRatio: dash?.dashRatio,
        isHatchPattern: isHatchPattern || undefined,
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
    if (activeClipBox) {
      if (
        maxX < activeClipBox.minX ||
        minX > activeClipBox.maxX ||
        maxY < activeClipBox.minY ||
        minY > activeClipBox.maxY
      ) {
        return;
      }
    }
    markCurrentEntityEmitted();
    primitives.push({
      kind: 'FILL',
      coords: triCoords,
      color,
      alpha,
      layerIndex: currentLayerIndex,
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

  const isEntityHidden = (entity: DwgEntity): boolean => {
    // Only skip entities with explicit entity-level DXF invisible flag (group 60);
    // off/frozen layers are still flattened and tagged with defaultVisible=false for the Layers panel.
    return entity.isVisible === false;
  };

  const MAX_PRIMITIVES = dwgPlan.maxPrimitives;
  const MAX_BLOCK_PRIMITIVES = dwgPlan.maxBlockPrimitives;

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
    const prevClipBox = activeClipBox;
    if (ctx.clipBox !== undefined) activeClipBox = ctx.clipBox;

    try {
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

      const entLayerRaw = ent.layer?.trim() ?? '';
      const effectiveLayerName =
        (!entLayerRaw || entLayerRaw === '0') && ctx.blockLayerName
          ? ctx.blockLayerName
          : entLayerRaw || '0';
      if (ctx.frozenLayerKeys && ctx.frozenLayerKeys.has(toLowerTrim(effectiveLayerName))) {
        continue;
      }
      const resolvedLayer = ensureLayerEntry(effectiveLayerName);
      currentLayerIndex = resolvedLayer.index;
      currentLayerDefaultVisible = resolvedLayer.defaultVisible;
      currentEntityCounted = false;

      const tp = ent.type;
      const color = resolveColor(ent, ctx);
      const dash = resolveDash(ent, ctx, effectiveLayerName);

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
        pushPolyline([p1, p2], false, color, dash);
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
          layerIndex: currentLayerIndex,
          defaultVisible: currentLayerDefaultVisible,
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
          pushPolyline(polyPts, false, color, dash);
          if ((closed && polyPts.length >= 3) || (!closed && polyPts.length >= 2)) {
            recordNativeShape(polyPts, closed, currentLayerIndex, closed ? 'POLYGON' : 'POLYLINE');
          }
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
          pushPolyline(finalPts, closed && isSmoothed, color, dash);
          if ((closed && finalPts.length >= 3) || (!closed && finalPts.length >= 2)) {
            recordNativeShape(finalPts, closed, currentLayerIndex, closed ? 'POLYGON' : 'POLYLINE');
          }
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
          !activeClipBox &&
          (basis.isIdentity || basis.isSimpleZMirror) &&
          Math.abs(Math.abs(ctx.sx) - Math.abs(ctx.sy)) < 1e-3
        ) {
          const center = toWorldPt(c.center.x, c.center.y, basis, ctx, z);
          recordPoint(center.x - r, center.y - r);
          recordPoint(center.x + r, center.y + r);
          markCurrentEntityEmitted();
          primitives.push({
            kind: 'CIRCLE',
            cx: center.x,
            cy: center.y,
            r,
            startAngle: 0,
            endAngle: Math.PI * 2,
            color,
            layerIndex: currentLayerIndex,
            dashCycleWorld: dash.dashCycleWorld,
            dashRatio: dash.dashRatio,
            minX: center.x - r,
            minY: center.y - r,
            maxX: center.x + r,
            maxY: center.y + r,
          });
          const circleRing: Point2D[] = [];
          for (let s = 0; s < 32; s++) {
            const a = (s / 32) * Math.PI * 2;
            circleRing.push({
              x: center.x + Math.cos(a) * r,
              y: center.y + Math.sin(a) * r,
            });
          }
          recordNativeShape(circleRing, true, currentLayerIndex, 'CIRCLE');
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
          pushPolyline(pts, true, color, dash);
          recordNativeShape(pts.slice(0, -1), true, currentLayerIndex, 'CIRCLE');
        }
      } else if (tp === 'ARC') {
        const a = ent as DwgArcEntity;
        if (!a.center || !Number.isFinite(a.radius) || a.radius <= 0) continue;
        const basis = getOcsBasis(a.extrusionDirection);
        const z = a.center.z ?? 0;
        const uniformPositive =
          basis.isIdentity && Math.abs(ctx.sx - ctx.sy) < 1e-3 && ctx.sx > 0;
        if (!activeClipBox && uniformPositive) {
          const center = toWorldPt(a.center.x, a.center.y, basis, ctx, z);
          const r = a.radius * ctx.sx;
          const sa = a.startAngle + ctx.rot;
          let ea = a.endAngle + ctx.rot;
          while (ea <= sa) ea += Math.PI * 2;
          const steps = 24;
          const arcPts: Point2D[] = [];
          for (let s = 0; s <= steps; s++) {
            const ang = sa + ((ea - sa) * s) / steps;
            const ap = {
              x: center.x + Math.cos(ang) * r,
              y: center.y + Math.sin(ang) * r,
            };
            recordPoint(ap.x, ap.y);
            arcPts.push(ap);
          }
          markCurrentEntityEmitted();
          primitives.push({
            kind: 'ARC',
            cx: center.x,
            cy: center.y,
            r,
            startAngle: sa,
            endAngle: ea,
            color,
            layerIndex: currentLayerIndex,
            dashCycleWorld: dash.dashCycleWorld,
            dashRatio: dash.dashRatio,
            minX: center.x - r,
            minY: center.y - r,
            maxX: center.x + r,
            maxY: center.y + r,
          });
          recordNativeShape(arcPts, false, currentLayerIndex, 'ARC');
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
          pushPolyline(pts, false, color, dash);
          recordNativeShape(pts, false, currentLayerIndex, 'ARC');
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
        pushPolyline(pts, closed, color, dash);
        if (pts.length >= 3) {
          recordNativeShape(closed ? pts.slice(0, -1) : pts, closed, currentLayerIndex, 'ELLIPSE');
        }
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
        pushPolyline(evaluated, closed, color, dash);
        if (evaluated.length >= 3) {
          recordNativeShape(evaluated, closed, currentLayerIndex, 'SPLINE');
        }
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
          recordNativeShape(polyPts, true, currentLayerIndex, 'POLYGON');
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

        for (const bLoop of boundaryLoops) {
          if (bLoop.length >= 3) {
            recordNativeShape(bLoop, true, currentLayerIndex, 'POLYGON');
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
              pushPolyline([s1, s2], false, hatchColor, undefined, true);
            }
          }
        }
      } else if (tp === 'POINT') {
        const pt = ent as DwgPointEntity;
        if (pt.position) {
          const p = transformPoint2D(pt.position.x, pt.position.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          recordPoint(p.x, p.y);
          if (deferredPoints.length < 600) {
            deferredPoints.push({
              x: p.x,
              y: p.y,
              color,
              layerIndex: currentLayerIndex,
              defaultVisible: currentLayerDefaultVisible,
            });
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
        const { fontName, widthFactor } = resolveTextStyle(txt.styleName);
        pushTextPrimitive(pos.x, pos.y, cleaned, h, effRot, color, align, baseline, fontName, widthFactor);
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
        const { fontName, widthFactor } = resolveTextStyle(mt.styleName);
        pushTextPrimitive(pos.x, pos.y, cleaned, h, effRot, color, align, baseline, fontName, widthFactor);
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
      } else if (tp === 'VIEWPORT') {
        const vp = ent as DwgViewportEntity;
        // viewportId === 1 is the paper outer sheet border; viewports >= 2 render Model Space views
        if (
          ctx.depth === 0 &&
          (vp.viewportId ?? 0) >= 2 &&
          ((vp.statusBitFlags ?? 0) & 131072) === 0 &&
          vp.viewportCenter &&
          Number.isFinite(vp.width) &&
          Number.isFinite(vp.height) &&
          vp.width > 1e-6 &&
          vp.height > 1e-6 &&
          Number.isFinite(vp.viewHeight) &&
          vp.viewHeight > 1e-6
        ) {
          const vHalfW = vp.width * 0.5;
          const vHalfH = vp.height * 0.5;
          const vCx = vp.viewportCenter.x;
          const vCy = vp.viewportCenter.y;
          const box: CadWorldBounds = {
            minX: vCx - vHalfW,
            minY: vCy - vHalfH,
            maxX: vCx + vHalfW,
            maxY: vCy + vHalfH,
            width: vp.width,
            height: vp.height,
          };
          // Subtle paper viewport frame
          pushPolyline(
            [
              { x: box.minX, y: box.minY },
              { x: box.maxX, y: box.minY },
              { x: box.maxX, y: box.maxY },
              { x: box.minX, y: box.maxY },
            ],
            true,
            color === '#111827' ? '#94A3B8' : color
          );
          const vpScale = vp.height / vp.viewHeight;
          const twist = vp.viewTwistAngle || 0;
          const modelCenterX = (vp.targetPoint?.x ?? 0) + (vp.displayCenter?.x ?? 0);
          const modelCenterY = (vp.targetPoint?.y ?? 0) + (vp.displayCenter?.y ?? 0);
          const originShift = transformPoint2D(
            -modelCenterX,
            -modelCenterY,
            vCx,
            vCy,
            vpScale,
            vpScale,
            twist
          );
          let frozenSet: Set<string> | undefined;
          if (Array.isArray(vp.frozenLayerIds) && vp.frozenLayerIds.length > 0) {
            frozenSet = new Set<string>();
            for (const fid of vp.frozenLayerIds) {
              const lKey = layerHandleMap.get(normalizeHandle(fid));
              if (lKey) frozenSet.add(lKey);
            }
          }
          const vpCtx: FlattenContext = {
            tx: originShift.x,
            ty: originShift.y,
            sx: vpScale,
            sy: vpScale,
            rot: twist,
            clipBox: box,
            frozenLayerKeys: frozenSet,
            depth: ctx.depth + 1,
          };
          visitModelSpace(vpCtx);
        }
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
          const tmplEntry =
            !activeClipBox && !ctx.frozenLayerKeys ? compiledBlockTemplates.get(blk) : undefined;
          const insHasTrue = Boolean((ins as DwgEntity & { __hasTrueColor?: boolean }).__hasTrueColor);
          const hasExplicitInsColor =
            (ins.colorIndex !== undefined && ins.colorIndex !== 0 && ins.colorIndex !== 256) ||
            insHasTrue ||
            (typeof ins.color === 'number' && ins.color > 0) ||
            Boolean((ins as DwgEntity & { colorName?: string }).colorName);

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
                  hasTrueColor: insHasTrue,
                  colorName: (ins as DwgEntity & { colorName?: string }).colorName,
                  resolvedColor: color,
                  lineType: ins.lineType,
                }
              );

              if (tmplEntry && !tmplEntry.usesByLayer) {
                // Hardware GPU block instancing fast path: record 2D affine matrix + bounds
                const cosT = Math.cos(nextCtx.rot);
                const sinT = Math.sin(nextCtx.rot);
                const ma = nextCtx.sx * cosT;
                const mb = nextCtx.sx * sinT;
                const mc = -nextCtx.sy * sinT;
                const md = nextCtx.sy * cosT;
                const mtx = nextCtx.tx;
                const mty = nextCtx.ty;
                const b = tmplEntry.localBounds;
                const corners = [
                  [b.minX, b.minY],
                  [b.maxX, b.minY],
                  [b.maxX, b.maxY],
                  [b.minX, b.maxY],
                ];
                for (const [lx, ly] of corners) {
                  recordPoint(ma * lx + mc * ly + mtx, mb * lx + md * ly + mty);
                }
                const instLayerName =
                  tmplEntry.uniformLayerName && tmplEntry.uniformLayerName !== '0'
                    ? tmplEntry.uniformLayerName
                    : nextCtx.blockLayerName || '0';
                const instLayer = ensureLayerEntry(instLayerName);
                const prevLayerIdx = currentLayerIndex;
                currentLayerIndex = instLayer.index;
                currentLayerDefaultVisible = instLayer.defaultVisible;
                currentEntityCounted = false;
                markCurrentEntityEmitted();
                currentLayerIndex = prevLayerIdx;

                const overrideHex =
                  tmplEntry.hasByBlock
                    ? hasExplicitInsColor
                      ? color
                      : ctx.blockResolvedColor ?? color
                    : undefined;
                pendingBlockInstances.push({
                  tmplIdx: tmplEntry.tmplIdx,
                  ma,
                  mb,
                  mc,
                  md,
                  mtx,
                  mty,
                  layerIndex: instLayer.index,
                  overrideHex,
                });
                continue;
              }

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
            if (pts.length >= 3) {
              recordNativeShape(pts, closed, currentLayerIndex);
            }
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
          if (pts.length >= 3) {
            recordNativeShape(pts, false, currentLayerIndex);
          }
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
            recordNativeShape(poly, true, currentLayerIndex);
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
    } finally {
      activeClipBox = prevClipBox;
    }
  };

  // GPU Block Instancing pre-pass: count INSERT/MINSERT usage and compile eligible leaf blocks once
  interface CompiledBlockTemplateInfo {
    tmplIdx: number;
    localBounds: CadWorldBounds;
    hasByBlock: boolean;
    usesByLayer: boolean;
    uniformLayerName: string;
  }
  interface PendingBlockInstance {
    tmplIdx: number;
    ma: number;
    mb: number;
    mc: number;
    md: number;
    mtx: number;
    mty: number;
    layerIndex: number;
    overrideHex?: string;
  }
  const compiledBlockTemplates = new Map<DwgBlockRecordTableEntry, CompiledBlockTemplateInfo>();
  const templateMetaList: CadGpuBlockTemplate[] = [];
  const templateLineCoordsChunks: number[] = [];
  const templateLineColorsChunks: number[] = [];
  const templateLineDashesChunks: number[] = [];
  const templateFillCoordsChunks: number[] = [];
  const templateFillColorsChunks: number[] = [];
  const pendingBlockInstances: PendingBlockInstance[] = [];

  const blockUseCounts = new Map<DwgBlockRecordTableEntry, number>();
  const countBlockUses = (arr: DwgEntity[] | undefined, depth = 0) => {
    if (!Array.isArray(arr) || depth > 8) return;
    for (const e of arr) {
      if (!e || (e.type !== 'INSERT' && e.type !== 'MINSERT')) continue;
      const ins = e as DwgInsertEntity & { __blockHeaderHandle?: string };
      const blk =
        (ins.name ? blockMap.get(ins.name.trim().toLowerCase()) : undefined) ??
        (ins.__blockHeaderHandle
          ? blockHandleMap.get(normalizeHandle(ins.__blockHeaderHandle))
          : undefined);
      if (!blk || !blk.entities?.length) continue;
      const mult = Math.max(1, Math.min(20, ins.columnCount || 1)) * Math.max(1, Math.min(20, ins.rowCount || 1));
      blockUseCounts.set(blk, (blockUseCounts.get(blk) ?? 0) + mult);
    }
  };

  const isLeafBlockEligible = (blk: DwgBlockRecordTableEntry, count: number): {
    eligible: boolean;
    uniformLayerName: string;
    usesByLayer: boolean;
    hasByBlock: boolean;
  } => {
    const lowName = blk.name?.trim().toLowerCase() ?? '';
    if (!lowName || lowName.startsWith('*') || count < 4) {
      return { eligible: false, uniformLayerName: '0', usesByLayer: false, hasByBlock: false };
    }
    const ents = blk.entities ?? [];
    if (ents.length < 1 || ents.length > 450) {
      return { eligible: false, uniformLayerName: '0', usesByLayer: false, hasByBlock: false };
    }
    let uniformLayer = '';
    let usesByLayer = false;
    let hasByBlock = false;
    for (const e of ents) {
      if (!e) continue;
      const t = e.type;
      if (
        t === 'INSERT' ||
        t === 'MINSERT' ||
        t === 'VIEWPORT' ||
        t === 'TEXT' ||
        t === 'MTEXT' ||
        t === 'ATTRIB' ||
        t === 'ATTDEF' ||
        t === 'DIMENSION' ||
        t === 'MULTILEADER' ||
        t === 'ACAD_TABLE' ||
        t === 'RAY' ||
        t === 'XLINE' ||
        t === 'POINT'
      ) {
        return { eligible: false, uniformLayerName: '0', usesByLayer: false, hasByBlock: false };
      }
      const rawLay = (e.layer ?? '').trim() || '0';
      if (!uniformLayer) uniformLayer = rawLay;
      else if (toLowerTrim(rawLay) !== toLowerTrim(uniformLayer)) {
        return { eligible: false, uniformLayerName: '0', usesByLayer: false, hasByBlock: false };
      }
      const extE = e as DwgEntity & { __hasTrueColor?: boolean; colorName?: string };
      if (e.colorIndex === 256 && !extE.__hasTrueColor && !(typeof e.color === 'number' && e.color > 0)) {
        usesByLayer = true;
      }
      if (e.colorIndex === 0 && !extE.__hasTrueColor && !(typeof e.color === 'number' && e.color > 0)) {
        hasByBlock = true;
      }
    }
    return {
      eligible: Boolean(uniformLayer),
      uniformLayerName: uniformLayer || '0',
      usesByLayer,
      hasByBlock,
    };
  };

  // Discover layouts first so we only compile blocks if we are not inside a VIEWPORT-only paper space
  const layoutTargets = collectDwgLayouts(db);
  const layoutsMeta = layoutTargets.map((t) => t.meta);
  const requestedLayoutIndex = Math.max(
    0,
    Math.min(layoutTargets.length - 1, options?.layoutIndex ?? 0)
  );
  const activeLayoutTarget = layoutTargets[requestedLayoutIndex];

  for (const blk of blockMap.values()) {
    if (blk.entities?.length) countBlockUses(blk.entities, 1);
  }
  for (const b of db.tables?.BLOCK_RECORD?.entries ?? []) {
    if (b?.entities?.length) countBlockUses(b.entities, 0);
  }
  if (Array.isArray(db.entities)) {
    countBlockUses(db.entities, 0);
  }

  for (const [blk, count] of blockUseCounts.entries()) {
    const check = isLeafBlockEligible(blk, count);
    if (!check.eligible || check.usesByLayer) continue;

    // Flatten the block once in local coordinates (origin 0,0) into temporary slice of primitives
    const startPrimIdx = primitives.length;
    const savedTotal = totalRecordedPts;
    const savedStride = sampleStride;
    const savedRMinX = rawMinX;
    const savedRMaxX = rawMaxX;
    const savedRMinY = rawMinY;
    const savedRMaxY = rawMaxY;
    const savedSXLen = sampleXs.length;
    const savedAllTotal = allTotalRecordedPts;
    const savedAllStride = allSampleStride;
    const savedAMinX = allMinX;
    const savedAMaxX = allMaxX;
    const savedAMinY = allMinY;
    const savedAMaxY = allMaxY;
    const savedASXLen = allSampleXs.length;
    const savedLayerCounts = layerList.map((l) => l.entityCount);

    visitEntities(blk.entities ?? [], {
      tx: 0,
      ty: 0,
      sx: 1,
      sy: 1,
      rot: 0,
      blockLayerName: check.uniformLayerName,
      depth: 1,
    });

    const compiledPrims = primitives.splice(startPrimIdx, primitives.length - startPrimIdx);
    // Restore entity counts & sample bounds since template pass is purely for geometry capture
    totalRecordedPts = savedTotal;
    sampleStride = savedStride;
    rawMinX = savedRMinX;
    rawMaxX = savedRMaxX;
    rawMinY = savedRMinY;
    rawMaxY = savedRMaxY;
    sampleXs.length = savedSXLen;
    sampleYs.length = savedSXLen;
    allTotalRecordedPts = savedAllTotal;
    allSampleStride = savedAllStride;
    allMinX = savedAMinX;
    allMaxX = savedAMaxX;
    allMinY = savedAMinY;
    allMaxY = savedAMaxY;
    allSampleXs.length = savedASXLen;
    allSampleYs.length = savedASXLen;
    for (let li = 0; li < savedLayerCounts.length; li++) {
      layerList[li].entityCount = savedLayerCounts[li];
    }

    if (compiledPrims.length === 0) continue;

    let minBx = Infinity;
    let minBy = Infinity;
    let maxBx = -Infinity;
    let maxBy = -Infinity;
    const expandBox = (x: number, y: number) => {
      if (x < minBx) minBx = x;
      if (x > maxBx) maxBx = x;
      if (y < minBy) minBy = y;
      if (y > maxBy) maxBy = y;
    };

    const lineStartSeg = templateLineCoordsChunks.length >> 2;
    const fillStartTri = Math.floor(templateFillCoordsChunks.length / 6);

    for (const p of compiledPrims) {
      if (p.kind === 'TEXT') continue;
      const rgba = colorHexToRgbaBytes(p.color);
      if (p.kind === 'FILL') {
        const triCount = Math.floor(p.coords.length / 6);
        const alphaByte = Math.round(Math.max(0.08, Math.min(1, p.alpha ?? 0.55)) * 255);
        for (let t = 0; t < triCount; t++) {
          const base = t * 6;
          for (let k = 0; k < 3; k++) {
            const x = p.coords[base + k * 2];
            const y = p.coords[base + k * 2 + 1];
            expandBox(x, y);
            templateFillCoordsChunks.push(x, y);
            templateFillColorsChunks.push(rgba[0], rgba[1], rgba[2], alphaByte);
          }
        }
        continue;
      }

      const dCycle = p.dashCycleWorld ?? 0;
      const dRatio = p.dashRatio ?? 1;
      const pushTmplSeg = (x1: number, y1: number, x2: number, y2: number) => {
        expandBox(x1, y1);
        expandBox(x2, y2);
        templateLineCoordsChunks.push(x1, y1, x2, y2);
        templateLineColorsChunks.push(
          rgba[0],
          rgba[1],
          rgba[2],
          rgba[3],
          rgba[0],
          rgba[1],
          rgba[2],
          rgba[3]
        );
        templateLineDashesChunks.push(dCycle, dRatio);
      };

      if (p.kind === 'POLYLINE') {
        const nPts = p.coords.length >> 1;
        const limit = p.closed ? nPts : nPts - 1;
        for (let k = 0; k < limit; k++) {
          const nk = (k + 1) % nPts;
          pushTmplSeg(p.coords[k * 2], p.coords[k * 2 + 1], p.coords[nk * 2], p.coords[nk * 2 + 1]);
        }
      } else if (p.kind === 'CIRCLE') {
        const steps = 20;
        let px = p.cx + p.r;
        let py = p.cy;
        for (let s = 1; s <= steps; s++) {
          const a = (s / steps) * Math.PI * 2;
          const nx = p.cx + Math.cos(a) * p.r;
          const ny = p.cy + Math.sin(a) * p.r;
          pushTmplSeg(px, py, nx, ny);
          px = nx;
          py = ny;
        }
      } else if (p.kind === 'ARC') {
        const steps = 12;
        const span = p.endAngle - p.startAngle;
        let px = p.cx + Math.cos(p.startAngle) * p.r;
        let py = p.cy + Math.sin(p.startAngle) * p.r;
        for (let s = 1; s <= steps; s++) {
          const a = p.startAngle + (span * s) / steps;
          const nx = p.cx + Math.cos(a) * p.r;
          const ny = p.cy + Math.sin(a) * p.r;
          pushTmplSeg(px, py, nx, ny);
          px = nx;
          py = ny;
        }
      }
    }

    const lineSegCount = (templateLineCoordsChunks.length >> 2) - lineStartSeg;
    const fillTriCount = Math.floor(templateFillCoordsChunks.length / 6) - fillStartTri;
    if ((lineSegCount >= 2 || fillTriCount >= 1) && Number.isFinite(minBx)) {
      const tmplIdx = templateMetaList.length;
      templateMetaList.push({
        name: blk.name?.trim() || String(tmplIdx),
        lineStartSeg,
        lineSegCount,
        fillStartTri,
        fillTriCount,
      });
      compiledBlockTemplates.set(blk, {
        tmplIdx,
        localBounds: {
          minX: minBx,
          minY: minBy,
          maxX: maxBx,
          maxY: maxBy,
          width: Math.max(1e-6, maxBx - minBx),
          height: Math.max(1e-6, maxBy - minBy),
        },
        hasByBlock: check.hasByBlock,
        usesByLayer: check.usesByLayer,
        uniformLayerName: check.uniformLayerName,
      });
    }
  }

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
    rawNativeShapes.length = 0;
    deferredRays.length = 0;
    deferredPoints.length = 0;
    pendingBlockInstances.length = 0;
    for (const l of layerList) {
      l.entityCount = 0;
    }
    totalRecordedPts = 0;
    sampleStride = 1;
    rawMinX = Infinity;
    rawMaxX = -Infinity;
    rawMinY = Infinity;
    rawMaxY = -Infinity;
    sampleXs.length = 0;
    sampleYs.length = 0;
    allTotalRecordedPts = 0;
    allSampleStride = 1;
    allMinX = Infinity;
    allMaxX = -Infinity;
    allMinY = Infinity;
    allMaxY = -Infinity;
    allSampleXs.length = 0;
    allSampleYs.length = 0;
  };

  const visitModelSpace = (baseCtx: FlattenContext = identityCtx) => {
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
        visitEntities(batch, baseCtx);
      }
    }
    // Also merge any unvisited entities belonging to *Model_Space (or top-level recovered entities with valid handle)
    if (Array.isArray(db.entities) && db.entities.length > 0) {
      if (visitedModelEntities === 0) {
        visitEntities(db.entities, baseCtx);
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
        if (extras.length > 0) visitEntities(extras, baseCtx);
      }
    }
  };

  const runPass = () => {
    if (activeLayoutTarget && !activeLayoutTarget.meta.isModelSpace && activeLayoutTarget.blockRecord?.entities) {
      visitEntities(activeLayoutTarget.blockRecord.entities, identityCtx);
      return;
    }

    visitModelSpace(identityCtx);

    if (
      primitives.length === 0 &&
      deferredRays.length === 0 &&
      pendingBlockInstances.length === 0 &&
      options?.layoutIndex === undefined
    ) {
      for (const blk of blockMap.values()) {
        if (blk.entities?.length) {
          visitEntities(blk.entities, identityCtx);
        }
      }
    }
  };

  runPass();

  // Fallback anchor points when drawing consists strictly of construction RAY/XLINE entities
  if (totalRecordedPts === 0 && allTotalRecordedPts === 0 && deferredRays.length > 0) {
    for (const r of deferredRays) {
      currentLayerIndex = r.layerIndex;
      currentLayerDefaultVisible = r.defaultVisible;
      recordPoint(r.origin.x, r.origin.y);
      const stepLen = 50;
      const dLen = Math.hypot(r.dir.x, r.dir.y) || 1;
      recordPoint(r.origin.x + (r.dir.x / dLen) * stepLen, r.origin.y + (r.dir.y / dLen) * stepLen);
    }
  }

  // Compute robust bounding box prioritizing defaultVisible layers (fallback to all layers or header EXTMIN/EXTMAX)
  const useVisBounds = totalRecordedPts > 0;
  let bounds = computeRobustBoundsFromSamples(
    useVisBounds ? rawMinX : allMinX,
    useVisBounds ? rawMaxX : allMaxX,
    useVisBounds ? rawMinY : allMinY,
    useVisBounds ? rawMaxY : allMaxY,
    useVisBounds ? sampleXs : allSampleXs,
    useVisBounds ? sampleYs : allSampleYs,
    useVisBounds ? totalRecordedPts : allTotalRecordedPts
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
      currentLayerIndex = pt.layerIndex;
      currentLayerDefaultVisible = pt.defaultVisible;
      currentEntityCounted = false;
      pushPolyline([{ x: pt.x - ptArm, y: pt.y }, { x: pt.x + ptArm, y: pt.y }], false, pt.color);
      pushPolyline([{ x: pt.x, y: pt.y - ptArm }, { x: pt.x, y: pt.y + ptArm }], false, pt.color);
    }
  }

  // Clip infinite/half-infinite XLINE & RAY construction lines cleanly to finalized paddedBounds
  for (const r of deferredRays) {
    if (primitives.length >= MAX_PRIMITIVES) break;
    currentLayerIndex = r.layerIndex;
    currentLayerDefaultVisible = r.defaultVisible;
    currentEntityCounted = false;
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
  const pbMaxSpan = Math.max(paddedBounds.width, paddedBounds.height, 1e-9);
  const toNormX = (wx: number) => (wx - pbMinX) * invPbW;
  const toNormY = (wy: number) => (pbMaxY - wy) * invPbH;

  // Pack hardware-instanced CAD block templates & normalized [0..1] Y-down instance matrices
  let blockInstances: CadGpuBlockInstances | undefined;
  if (pendingBlockInstances.length > 0 && templateMetaList.length > 0) {
    const instCount = pendingBlockInstances.length;
    const tDashes = new Float32Array(templateLineDashesChunks.length);
    for (let i = 0; i < templateLineDashesChunks.length; i += 2) {
      const cycW = templateLineDashesChunks[i];
      tDashes[i] = cycW > 0 ? cycW / pbMaxSpan : 0;
      tDashes[i + 1] = templateLineDashesChunks[i + 1];
    }
    const instMats = new Float32Array(instCount * 6);
    const instTmplIdx = new Uint16Array(instCount);
    const instLayerIdx = new Uint16Array(instCount);
    const instColors = new Uint8Array(instCount * 4);
    for (let i = 0; i < instCount; i++) {
      const pi = pendingBlockInstances[i];
      const mOff = i * 6;
      // N * M_world: x_norm = (ma * x + mc * y + mtx - pbMinX) * invPbW; y_norm = (pbMaxY - (mb * x + md * y + mty)) * invPbH
      instMats[mOff] = pi.ma * invPbW;
      instMats[mOff + 1] = -pi.mb * invPbH;
      instMats[mOff + 2] = pi.mc * invPbW;
      instMats[mOff + 3] = -pi.md * invPbH;
      instMats[mOff + 4] = (pi.mtx - pbMinX) * invPbW;
      instMats[mOff + 5] = (pbMaxY - pi.mty) * invPbH;
      instTmplIdx[i] = pi.tmplIdx;
      instLayerIdx[i] = pi.layerIndex;
      if (pi.overrideHex) {
        const rgba = colorHexToRgbaBytes(pi.overrideHex);
        const cOff = i * 4;
        instColors[cOff] = rgba[0];
        instColors[cOff + 1] = rgba[1];
        instColors[cOff + 2] = rgba[2];
        instColors[cOff + 3] = 255;
      }
    }
    blockInstances = {
      templates: templateMetaList,
      templateLineCoords: new Float32Array(templateLineCoordsChunks),
      templateLineColors: new Uint8Array(templateLineColorsChunks),
      templateLineDashes: tDashes,
      templateFillCoords: new Float32Array(templateFillCoordsChunks),
      templateFillColors: new Uint8Array(templateFillColorsChunks),
      instanceMatrices: instMats,
      instanceTemplateIdx: instTmplIdx,
      instanceLayerIdx: instLayerIdx,
      instanceColors: instColors,
      instanceCount: instCount,
    };
  }

  let vectorSegments: PdfVectorSegment[] = [];
  let vectorShapes: CadDetectedShape[] = [];
  let intersections: { x: number; y: number }[] = [];
  let curvePrimitives: CadCurvePrimitive[] = [];

  if (!deferSnapAndShapes) {
    const snapResult = extractDwgSnapAndShapesPhase(
      primitives,
      rawNativeShapes,
      paddedBounds,
      undefined,
      blockInstances,
      { isMobileProfile: options?.isMobileProfile, androidTier: options?.androidTier }
    );
    vectorSegments = snapResult.vectorSegments;
    vectorShapes = snapResult.vectorShapes;
    intersections = snapResult.intersections;
    curvePrimitives = snapResult.curvePrimitives;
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

  const spatialIndex =
    deferSnapAndShapes || options?.skipSpatialIndex
      ? new SpatialGridIndex([], [], { gridSize: dwgPlan.spatialGridSize })
      : new SpatialGridIndex(vectorSegments, intersections, { gridSize: dwgPlan.spatialGridSize });

  const {
    gpuLineCoords,
    gpuLineColors,
    gpuLineLayers,
    gpuLineDashes,
    gpuLineVertexCount,
    gpuFillCoords,
    gpuFillColors,
    gpuFillLayers,
    gpuFillVertexCount,
  } = packDwgSceneGpuBuffers(primitives, paddedBounds, (packed, total) => {
    const ratio = total > 0 ? packed / total : 0;
    onProgress?.({
      percent: 90 + Math.round(ratio * 8),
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

  if (!deferSnapAndShapes) {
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
  }

  if (deferSnapAndShapes || !options?.skipSpatialIndex) {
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

  // Build dimension text hints & normalized text coords for smart inner-drawing focus detection
  const textHints: PdfDimensionTextHint[] = [];
  const normTexts: { x: number; y: number }[] = [];
  const defaultUnit: MeasurementUnit = unitInfo?.unit ?? 'm';
  for (const rt of rawTexts) {
    const nx = Math.max(0, Math.min(1, toNormX(rt.x)));
    const ny = Math.max(0, Math.min(1, toNormY(rt.y)));
    if (useVisBounds ? layerList[rt.layerIndex ?? 0]?.defaultVisible !== false : true) {
      normTexts.push({ x: nx, y: ny });
    }
    const m = DIM_REGEX.exec(rt.text);
    if (!m) continue;
    const val = Number.parseFloat(m[1].replace(',', '.'));
    if (!Number.isFinite(val) || val <= 0) continue;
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

  // Keep layers ordered with active/populated layers first, preserving index identity
  const populatedLayers = layerList.filter((l) => l.entityCount > 0 || !l.defaultVisible || l.name === '0');
  const defaultHiddenLayers = new Set<number>();
  if (useVisBounds) {
    for (const l of layerList) {
      if (!l.defaultVisible) defaultHiddenLayers.add(l.index);
    }
  }
  const focusGpu = filterDwgGpuBuffersByLayers(
    {
      primitives: [],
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
      gpuLineLayers,
      gpuLineDashes,
      gpuLineVertexCount,
      gpuFillCoords,
      gpuFillColors,
      gpuFillLayers,
      gpuFillVertexCount,
    },
    defaultHiddenLayers
  );

  const focusNormBounds = computeNormalizedFocusBounds(
    focusGpu.gpuLineCoords,
    focusGpu.gpuLineVertexCount,
    focusGpu.gpuFillCoords,
    focusGpu.gpuFillVertexCount,
    normTexts
  );

  let secondaryLayouts: Record<number, DwgScene> | undefined;
  if (options?.buildSecondaryLayouts && layoutsMeta.length > 1) {
    secondaryLayouts = {};
    for (const lay of layoutsMeta) {
      if (lay.index === requestedLayoutIndex) continue;
      secondaryLayouts[lay.index] = buildDwgSceneFromDatabaseProgressive(db, {
        skipSpatialIndex: options?.skipSpatialIndex,
        deferSnapAndShapes: false,
        layoutIndex: lay.index,
        buildSecondaryLayouts: false,
        isMobileProfile: options?.isMobileProfile,
        androidTier: options?.androidTier,
      }).scene;
    }
  }

  const scene: DwgScene = {
    primitives: deferSnapAndShapes ? [] : primitives,
    texts: rawTexts,
    layers: populatedLayers,
    layouts: layoutsMeta,
    activeLayoutIndex: requestedLayoutIndex,
    secondaryLayouts,
    cadStyles: cadStyles.length > 0 ? cadStyles : undefined,
    vectorShapes,
    bounds,
    paddedBounds,
    focusNormBounds,
    aspectRatio,
    insUnitsCode,
    cadAutoScale,
    textHints,
    vectorSegments,
    curvePrimitives,
    intersections,
    spatialIndex,
    gpuLineCoords,
    gpuLineColors,
    gpuLineLayers,
    gpuLineDashes,
    gpuLineVertexCount,
    gpuFillCoords,
    gpuFillColors,
    gpuFillLayers,
    gpuFillVertexCount,
    blockInstances,
    cadReady: !deferSnapAndShapes,
  };

  return deferSnapAndShapes
    ? {
        scene,
        deferredSnapInputs: {
          primitives,
          rawNativeShapes,
          paddedBounds,
          blockInstances,
          db: layoutsMeta.length > 1 ? db : undefined,
          layouts: layoutsMeta,
          activeLayoutIndex: requestedLayoutIndex,
        },
      }
    : { scene };
}

export function buildDwgSecondaryLayouts(
  db: DwgDatabase,
  layouts: CadLayoutMeta[],
  primaryLayoutIndex: number,
  options?: { isMobileProfile?: boolean; androidTier?: AndroidCadDeviceTier }
): Record<number, DwgScene> {
  const out: Record<number, DwgScene> = {};
  for (const lay of layouts) {
    if (lay.index === primaryLayoutIndex) continue;
    out[lay.index] = buildDwgSceneFromDatabaseProgressive(db, {
      skipSpatialIndex: false,
      deferSnapAndShapes: false,
      layoutIndex: lay.index,
      buildSecondaryLayouts: false,
      isMobileProfile: options?.isMobileProfile,
      androidTier: options?.androidTier,
    }).scene;
  }
  return out;
}

/**
 * Extracts normalized CAD snap segments, merged connected polyline/polygon shapes,
 * and line intersections from flattened primitives. Can execute synchronously or in a
 * post-paint background worker pass for near-instant GPU opening on huge DWGs.
 */
export function extractDwgSnapAndShapesPhase(
  primitives: DwgPrimitive[],
  rawNativeShapes: DwgNativeShapeInput[],
  paddedBounds: CadWorldBounds,
  onProgress?: (percent: number, snapSegmentCount: number, intersectionCount: number) => void,
  blockInstances?: CadGpuBlockInstances,
  options?: { isMobileProfile?: boolean; androidTier?: AndroidCadDeviceTier }
): {
  vectorSegments: PdfVectorSegment[];
  vectorShapes: CadDetectedShape[];
  intersections: { x: number; y: number }[];
  curvePrimitives: CadCurvePrimitive[];
} {
  const snapPlan = computeAndroidDwgExecutionPlan(
    options?.androidTier ?? Boolean(options?.isMobileProfile)
  );
  const invPbW = 1 / Math.max(1e-9, paddedBounds.width);
  const invPbH = 1 / Math.max(1e-9, paddedBounds.height);
  const pbMinX = paddedBounds.minX;
  const pbMaxY = paddedBounds.maxY;
  const toNormX = (wx: number) => (wx - pbMinX) * invPbW;
  const toNormY = (wy: number) => (pbMaxY - wy) * invPbH;

  onProgress?.(18, 0, 0);

  const vectorSegments: PdfVectorSegment[] = [];
  const curvePrimitives: CadCurvePrimitive[] = [];
  const MAX_SNAP_SEGMENTS = snapPlan.maxSnapSegments;
  const MAX_CURVE_PRIMITIVES = snapPlan.maxCurvePrimitives;
  const MIN_SNAP_NORM = 0.00025;
  const CIRCLE_SNAP_STEPS = 8;
  const ARC_SNAP_STEPS = 8;
  let primEligible = 0;
  let blockEligible = 0;

  for (let i = 0; i < primitives.length; i++) {
    const prim = primitives[i];
    if (prim.kind === 'POLYLINE') {
      if (prim.isHatchPattern) continue;
      const coords = prim.coords;
      const numPts = coords.length >> 1;
      if (numPts < 2) continue;
      const bboxSpan = Math.hypot((prim.maxX - prim.minX) * invPbW, (prim.maxY - prim.minY) * invPbH);
      if (bboxSpan < MIN_SNAP_NORM) continue;
      const limit = prim.closed ? numPts : numPts - 1;
      for (let k = 0; k < limit; k++) {
        const nextIdx = (k + 1) % numPts;
        const dx = (coords[nextIdx * 2] - coords[k * 2]) * invPbW;
        const dy = (coords[k * 2 + 1] - coords[nextIdx * 2 + 1]) * invPbH;
        if (Math.hypot(dx, dy) >= MIN_SNAP_NORM) primEligible++;
      }
    } else if (prim.kind === 'CIRCLE') {
      const chordW = 2 * prim.r * Math.sin(Math.PI / CIRCLE_SNAP_STEPS);
      if (chordW * Math.max(invPbW, invPbH) >= MIN_SNAP_NORM) {
        primEligible += CIRCLE_SNAP_STEPS;
      }
      if (curvePrimitives.length < MAX_CURVE_PRIMITIVES && prim.r > 0) {
        const rx = prim.r * invPbW;
        const ry = prim.r * invPbH;
        if (Math.max(rx, ry) >= MIN_SNAP_NORM) {
          const cx = toNormX(prim.cx);
          const cy = toNormY(prim.cy);
          if (cx + rx >= -0.05 && cx - rx <= 1.05 && cy + ry >= -0.05 && cy - ry <= 1.05) {
            curvePrimitives.push({
              kind: 'CIRCLE',
              cx,
              cy,
              rx,
              ry,
              startAngle: prim.startAngle,
              endAngle: prim.endAngle,
              layerIndex: prim.layerIndex,
            });
          }
        }
      }
    } else if (prim.kind === 'ARC') {
      const TWO_PI = Math.PI * 2;
      let span = ((prim.endAngle - prim.startAngle) % TWO_PI + TWO_PI) % TWO_PI;
      if (span < 1e-4) span = TWO_PI;
      const stepAng = span / ARC_SNAP_STEPS;
      const chordW = 2 * prim.r * Math.sin(stepAng * 0.5);
      if (chordW * Math.max(invPbW, invPbH) >= MIN_SNAP_NORM) {
        primEligible += ARC_SNAP_STEPS;
      }
      if (curvePrimitives.length < MAX_CURVE_PRIMITIVES && prim.r > 0) {
        const rx = prim.r * invPbW;
        const ry = prim.r * invPbH;
        if (Math.max(rx, ry) >= MIN_SNAP_NORM) {
          const cx = toNormX(prim.cx);
          const cy = toNormY(prim.cy);
          if (cx + rx >= -0.05 && cx - rx <= 1.05 && cy + ry >= -0.05 && cy - ry <= 1.05) {
            curvePrimitives.push({
              kind: 'ARC',
              cx,
              cy,
              rx,
              ry,
              startAngle: prim.startAngle,
              endAngle: prim.endAngle,
              layerIndex: prim.layerIndex,
            });
          }
        }
      }
    }
  }
  if (blockInstances && blockInstances.instanceCount > 0) {
    iterateDwgBlockInstanceSegments(blockInstances, (x1, y1, x2, y2) => {
      if (Math.hypot(x2 - x1, y2 - y1) >= MIN_SNAP_NORM) blockEligible++;
    });
  }

  const eligibleSnapSegs = primEligible + blockEligible;
  const reservedBlockSlots =
    blockEligible > 0
      ? Math.min(
          blockEligible,
          Math.max(
            Math.round((MAX_SNAP_SEGMENTS * blockEligible) / Math.max(1, eligibleSnapSegs)),
            Math.min(blockEligible, 20000)
          )
        )
      : 0;
  const primCap = Math.max(0, MAX_SNAP_SEGMENTS - reservedBlockSlots);

  const primStep = primEligible > primCap && primCap > 0 ? primCap : 1;
  const primDenom = primEligible > primCap && primCap > 0 ? primEligible : 1;
  let primAcc = primDenom;

  const tryPushPrimSeg = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    lenNorm: number,
    layerIndex?: number
  ) => {
    primAcc += primStep;
    if (primAcc < primDenom) return;
    primAcc -= primDenom;
    if (x1 < -0.02 || x1 > 1.02 || x2 < -0.02 || x2 > 1.02 || y1 < -0.02 || y1 > 1.02 || y2 < -0.02 || y2 > 1.02) {
      return;
    }
    vectorSegments.push({
      p1: { x: Math.max(0, Math.min(1, x1)), y: Math.max(0, Math.min(1, y1)) },
      p2: { x: Math.max(0, Math.min(1, x2)), y: Math.max(0, Math.min(1, y2)) },
      lengthNorm: lenNorm,
      layerIndex,
    });
  };

  for (let i = 0; i < primitives.length; i++) {
    if (vectorSegments.length >= primCap) break;
    const prim = primitives[i];
    if (prim.kind === 'POLYLINE') {
      if (prim.isHatchPattern) continue;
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
        tryPushPrimSeg(x1, y1, x2, y2, lenNorm, prim.layerIndex);
        if (vectorSegments.length >= primCap) break;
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
          tryPushPrimSeg(prevX, prevY, nx, ny, lenNorm, prim.layerIndex);
          if (vectorSegments.length >= primCap) break;
        }
        prevX = nx;
        prevY = ny;
      }
    } else if (prim.kind === 'ARC') {
      const TWO_PI = Math.PI * 2;
      let span = ((prim.endAngle - prim.startAngle) % TWO_PI + TWO_PI) % TWO_PI;
      if (span < 1e-4) span = TWO_PI;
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
          tryPushPrimSeg(prevX, prevY, nx, ny, lenNorm, prim.layerIndex);
          if (vectorSegments.length >= primCap) break;
        }
        prevX = nx;
        prevY = ny;
      }
    }
  }
  if (blockInstances && blockInstances.instanceCount > 0 && vectorSegments.length < MAX_SNAP_SEGMENTS) {
    const remainingBlockBudget = MAX_SNAP_SEGMENTS - vectorSegments.length;
    const blockStep = blockEligible > remainingBlockBudget ? remainingBlockBudget : 1;
    const blockDenom = blockEligible > remainingBlockBudget ? blockEligible : 1;
    let blockAcc = blockDenom;
    iterateDwgBlockInstanceSegments(blockInstances, (x1, y1, x2, y2, layerIdx) => {
      if (vectorSegments.length >= MAX_SNAP_SEGMENTS) return;
      const lenNorm = Math.hypot(x2 - x1, y2 - y1);
      if (lenNorm < MIN_SNAP_NORM) return;
      blockAcc += blockStep;
      if (blockAcc < blockDenom) return;
      blockAcc -= blockDenom;
      if (x1 < -0.02 || x1 > 1.02 || x2 < -0.02 || x2 > 1.02 || y1 < -0.02 || y1 > 1.02 || y2 < -0.02 || y2 > 1.02) {
        return;
      }
      vectorSegments.push({
        p1: { x: Math.max(0, Math.min(1, x1)), y: Math.max(0, Math.min(1, y1)) },
        p2: { x: Math.max(0, Math.min(1, x2)), y: Math.max(0, Math.min(1, y2)) },
        lengthNorm: lenNorm,
        layerIndex: layerIdx,
      });
    });
  }

  onProgress?.(48, vectorSegments.length, 0);

  const nativeShapes: CadDetectedShape[] = [];
  let nativeShapeSeq = 0;
  for (const rs of rawNativeShapes) {
    const normPts: NormalizedPoint[] = [];
    let valid = true;
    for (const pt of rs.pts) {
      const nx = toNormX(pt.x);
      const ny = toNormY(pt.y);
      if (nx < -0.02 || nx > 1.02 || ny < -0.02 || ny > 1.02) {
        valid = false;
        break;
      }
      normPts.push({ x: Math.max(0, Math.min(1, nx)), y: Math.max(0, Math.min(1, ny)) });
    }
    if (!valid) continue;
    const built = buildDetectedShapeFromNormPoints(
      `dwg_native_${++nativeShapeSeq}`,
      normPts,
      rs.closed,
      rs.layerIndex,
      rs.sourceKind
    );
    if (built) nativeShapes.push(built);
  }

  const vectorShapes = extractConnectedVectorShapes(vectorSegments, {
    existingShapes: nativeShapes,
    maxShapes: snapPlan.maxShapes,
    maxScanSegments: snapPlan.maxScanSegments,
  });

  onProgress?.(76, vectorSegments.length, 0);

  const intersections = computeSegmentIntersectionsFast(
    vectorSegments,
    snapPlan.isMobileProfile ? 3200 : 8000,
    snapPlan.maxIntersections
  );
  onProgress?.(94, vectorSegments.length, intersections.length);

  return {
    vectorSegments,
    vectorShapes,
    intersections,
    curvePrimitives,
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
    deferSnapAndShapes?: boolean;
    isMobileProfile?: boolean;
    androidTier?: AndroidCadDeviceTier;
    onProgress?: (p: EngineLoadProgress) => void;
  }
): Promise<DwgScene> {
  const res = await executeDwgPipelineProgressive(buffer, filename, wasmBasePath, options);
  return res.scene;
}

export async function executeDwgPipelineProgressive(
  buffer: ArrayBuffer,
  filename: string | undefined,
  wasmBasePath: string,
  options?: {
    skipSpatialIndex?: boolean;
    deferSnapAndShapes?: boolean;
    isMobileProfile?: boolean;
    androidTier?: AndroidCadDeviceTier;
    onProgress?: (p: EngineLoadProgress) => void;
  }
): Promise<{ scene: DwgScene; deferredSnapInputs?: DwgDeferredSnapInputs }> {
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

    const built = buildDwgSceneFromDatabaseProgressive(db, {
      skipSpatialIndex: options?.skipSpatialIndex,
      deferSnapAndShapes: options?.deferSnapAndShapes,
      fileSizeBytes,
      isMobileProfile: options?.isMobileProfile,
      androidTier: options?.androidTier,
      onProgress,
    });

    if (!hasRenderableDwgGeometry(built.scene) && (built.deferredSnapInputs?.primitives.length ?? 0) === 0) {
      throw new Error(
        'This AutoCAD file contains no renderable 2D vector entities (for example, it may contain only 3D ACIS solids or empty layouts).'
      );
    }
    return built;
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
  onProgress?: (p: EngineLoadProgress) => void,
  options?: { isMobileProfile?: boolean; androidTier?: AndroidCadDeviceTier }
): Promise<DwgScene> {
  const scene = await executeDwgPipelineWithProgress(buffer, filename, wasmBasePath, {
    skipSpatialIndex: false,
    deferSnapAndShapes: false,
    isMobileProfile: options?.isMobileProfile,
    androidTier: options?.androidTier,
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
  type?: 'progress' | 'paint' | 'hydrate-progress' | 'hydrate' | 'result';
  progress?: EngineLoadProgress;
  ok?: boolean;
  error?: string;
  payload?: Omit<DwgScene, 'spatialIndex' | 'secondaryLayouts'> & {
    secondaryLayouts?: Record<number, Omit<DwgScene, 'spatialIndex' | 'secondaryLayouts'>>;
  };
  vectorSegments?: PdfVectorSegment[];
  vectorShapes?: CadDetectedShape[];
  intersections?: { x: number; y: number }[];
  curvePrimitives?: CadCurvePrimitive[];
  secondaryLayouts?: Record<number, Omit<DwgScene, 'spatialIndex' | 'secondaryLayouts'>>;
}

interface DwgHydrationListener {
  onProgress?: (p: EngineLoadProgress) => void;
  onComplete?: (scene: DwgScene) => void;
}

const dwgHydrationListeners = new WeakMap<DwgScene, Set<DwgHydrationListener>>();

export function subscribeDwgHydration(
  scene: DwgScene | undefined,
  onProgress?: (p: EngineLoadProgress) => void,
  onComplete?: (scene: DwgScene) => void
): () => void {
  if (!scene) return () => {};
  if (scene.cadReady !== false) {
    onComplete?.(scene);
    return () => {};
  }
  let set = dwgHydrationListeners.get(scene);
  if (!set) {
    set = new Set();
    dwgHydrationListeners.set(scene, set);
  }
  const listener: DwgHydrationListener = { onProgress, onComplete };
  set.add(listener);
  return () => {
    set?.delete(listener);
  };
}

let dwgWorkerInstance: Worker | null = null;
let dwgWorkerSeq = 1;
const dwgWorkerPending = new Map<
  number,
  {
    resolve: (scene: DwgScene) => void;
    reject: (err: Error) => void;
    onProgress?: (p: EngineLoadProgress) => void;
    paintedScene?: DwgScene;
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

      if (msg.type === 'hydrate-progress' && msg.progress && entry.paintedScene) {
        const listeners = dwgHydrationListeners.get(entry.paintedScene);
        listeners?.forEach((l) => l.onProgress?.(msg.progress!));
        return;
      }

      if (msg.type === 'hydrate' && entry.paintedScene) {
        dwgWorkerPending.delete(msg.id);
        const scene = entry.paintedScene;
        const runtimePlan = computeAndroidDwgExecutionPlan(detectBrowserAndroidCadCapabilities());
        const workerGridSize = runtimePlan.spatialGridSize;
        if (msg.ok) {
          const vectorSegments = msg.vectorSegments ?? [];
          const vectorShapes = msg.vectorShapes ?? [];
          const intersections = msg.intersections ?? [];
          const curvePrimitives = msg.curvePrimitives ?? [];
          const spatialIndex = new SpatialGridIndex(vectorSegments, intersections, {
            gridSize: workerGridSize,
          });
          scene.vectorSegments = vectorSegments;
          scene.vectorShapes = vectorShapes;
          scene.intersections = intersections;
          scene.curvePrimitives = curvePrimitives;
          scene.spatialIndex = spatialIndex;
          if (msg.secondaryLayouts) {
            const hydratedSecondary: Record<number, DwgScene> = {};
            for (const [k, rawSec] of Object.entries(msg.secondaryLayouts)) {
              const idx = Number(k);
              hydratedSecondary[idx] = {
                ...rawSec,
                spatialIndex: new SpatialGridIndex(rawSec.vectorSegments, rawSec.intersections, {
                  gridSize: workerGridSize,
                }),
                cadReady: true,
              };
            }
            scene.secondaryLayouts = hydratedSecondary;
          }
        }
        scene.cadReady = true;
        const listeners = dwgHydrationListeners.get(scene);
        if (listeners) {
          for (const l of Array.from(listeners)) {
            l.onComplete?.(scene);
          }
          dwgHydrationListeners.delete(scene);
        }
        return;
      }

      if (msg.type === 'paint' || msg.type === 'result') {
        if (!msg.ok || !msg.payload) {
          dwgWorkerPending.delete(msg.id);
          entry.reject(new Error(msg.error || 'Failed to parse AutoCAD DWG/DXF file.'));
          return;
        }

        const runtimePlan = computeAndroidDwgExecutionPlan(detectBrowserAndroidCadCapabilities());
        const workerGridSize = runtimePlan.spatialGridSize;
        const p = msg.payload;
        const isLazyPaint = msg.type === 'paint' && p.cadReady === false;
        const spatialIndex = isLazyPaint
          ? new SpatialGridIndex([], [], { gridSize: workerGridSize })
          : new SpatialGridIndex(p.vectorSegments, p.intersections, { gridSize: workerGridSize });

        let hydratedSecondary: Record<number, DwgScene> | undefined;
        if (p.secondaryLayouts) {
          hydratedSecondary = {};
          for (const [k, rawSec] of Object.entries(p.secondaryLayouts)) {
            const idx = Number(k);
            hydratedSecondary[idx] = {
              ...rawSec,
              spatialIndex: new SpatialGridIndex(rawSec.vectorSegments, rawSec.intersections, {
                gridSize: workerGridSize,
              }),
              cadReady: true,
            };
          }
        }

        const scene: DwgScene = {
          ...p,
          secondaryLayouts: hydratedSecondary,
          spatialIndex,
          cadReady: isLazyPaint ? false : true,
        };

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

        if (isLazyPaint) {
          entry.paintedScene = scene;
        } else {
          dwgWorkerPending.delete(msg.id);
        }
        entry.resolve(scene);
      }
    };
    worker.onerror = () => {
      for (const [id, pending] of dwgWorkerPending.entries()) {
        dwgWorkerPending.delete(id);
        if (!pending.paintedScene) {
          pending.reject(new Error('DWG worker error'));
        } else {
          pending.paintedScene.cadReady = true;
          const listeners = dwgHydrationListeners.get(pending.paintedScene);
          if (listeners) {
            for (const l of Array.from(listeners)) {
              l.onComplete?.(pending.paintedScene);
            }
            dwgHydrationListeners.delete(pending.paintedScene);
          }
        }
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
 * transfer and lazy post-paint snap/shape hydration, falling back cleanly to main-thread parsing.
 */
export async function parseDwgBufferFast(
  buffer: ArrayBuffer,
  filename?: string,
  wasmBasePath = '/wasm',
  onProgress?: (p: EngineLoadProgress) => void,
  options?: { isMobileProfile?: boolean; androidTier?: AndroidCadDeviceTier }
): Promise<DwgScene> {
  const caps = detectBrowserAndroidCadCapabilities();
  const effectiveTier =
    options?.androidTier ?? computeAndroidDwgExecutionPlan(caps).tier;
  const effectiveMobile =
    options?.isMobileProfile ?? effectiveTier !== 'DESKTOP';
  const worker = getOrCreateDwgWorker();
  if (!worker) {
    return parseDwgBufferToScene(buffer, filename, wasmBasePath, onProgress, {
      isMobileProfile: effectiveMobile,
      androidTier: effectiveTier,
    });
  }

  const id = dwgWorkerSeq++;
  return new Promise<DwgScene>((resolve, reject) => {
    dwgWorkerPending.set(id, { resolve, reject, onProgress });
    try {
      worker.postMessage(
        {
          type: 'parse',
          id,
          buffer,
          filename,
          wasmBasePath,
          isMobileProfile: effectiveMobile,
          androidTier: effectiveTier,
        },
        [buffer]
      );
    } catch {
      dwgWorkerPending.delete(id);
      parseDwgBufferToScene(buffer, filename, wasmBasePath, onProgress, {
        isMobileProfile: effectiveMobile,
        androidTier: effectiveTier,
      }).then(resolve, reject);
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
    hiddenLayerIndices?: ReadonlySet<number>;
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
  const hiddenLayers = options?.hiddenLayerIndices;
  const hasHiddenLayers = Boolean(hiddenLayers && hiddenLayers.size > 0);
  const isLayerHidden = (layerIndex?: number) =>
    hasHiddenLayers && layerIndex !== undefined && hiddenLayers!.has(layerIndex);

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

  const filteredGpu =
    !skipLines && !transparentBg
      ? filterDwgGpuBuffersByLayers(scene, hiddenLayers)
      : {
          gpuLineCoords: scene.gpuLineCoords,
          gpuLineColors: scene.gpuLineColors,
          gpuLineDashes: scene.gpuLineDashes,
          gpuLineVertexCount: scene.gpuLineVertexCount,
          gpuFillCoords: scene.gpuFillCoords,
          gpuFillColors: scene.gpuFillColors,
          gpuFillVertexCount: scene.gpuFillVertexCount,
        };

  // Fast GPU path: render fills + all lines + instanced blocks in WebGL2 AA shader passes
  const hasBlocks = Boolean(scene.blockInstances && scene.blockInstances.instanceCount > 0);
  const linesDrawnByGpu =
    !skipLines &&
    !transparentBg &&
    (filteredGpu.gpuLineVertexCount > 0 || filteredGpu.gpuFillVertexCount > 0 || hasBlocks) &&
    renderDwgLinesWithWebGLOffscreen(
      ctx,
      filteredGpu.gpuLineCoords,
      filteredGpu.gpuLineColors,
      filteredGpu.gpuLineVertexCount,
      canvas.width,
      canvas.height,
      roi,
      filteredGpu.gpuFillVertexCount > 0
        ? {
            coords: filteredGpu.gpuFillCoords,
            colors: filteredGpu.gpuFillColors,
            vertexCount: filteredGpu.gpuFillVertexCount,
          }
        : undefined,
      {
        darkMode: darkTheme,
        lineWidth: effectiveLineWeight,
        lineDashes: filteredGpu.gpuLineDashes,
        blockInstances: scene.blockInstances,
        hiddenLayerIndices: hiddenLayers,
      }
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
      if (isLayerHidden(prim.layerIndex)) continue;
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
    if (isLayerHidden(prim.layerIndex)) return;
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
    const wf = prim.widthFactor && prim.widthFactor > 0.05 ? prim.widthFactor : 1;

    // Attempt exact AutoCAD .shx vector glyph rendering when a matching .shx font is registered
    const shxStrokes = prim.fontName
      ? buildShxTextVectorStrokes(prim.text, prim.fontName, drawPx, wf)
      : null;
    if (shxStrokes) {
      let alignOffX = 0;
      if (prim.align === 'center') alignOffX = -shxStrokes.totalWidth * 0.5;
      else if (prim.align === 'right') alignOffX = -shxStrokes.totalWidth;
      let alignOffY = 0;
      if (prim.baseline === 'top') alignOffY = shxStrokes.height;
      else if (prim.baseline === 'middle') alignOffY = shxStrokes.height * 0.45;
      ctx.strokeStyle = resolveTextColor(prim.color);
      ctx.lineWidth = Math.max(0.85, drawPx * 0.08 * effectiveLineWeight);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (const poly of shxStrokes.polylines) {
        if (poly.length < 2) continue;
        ctx.moveTo(alignOffX + poly[0].x, alignOffY - poly[0].y);
        for (let k = 1; k < poly.length; k++) {
          ctx.lineTo(alignOffX + poly[k].x, alignOffY - poly[k].y);
        }
      }
      ctx.stroke();
      ctx.restore();
      return;
    }

    if (Math.abs(wf - 1) > 0.04) {
      ctx.scale(wf, 1);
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
  if (scene.primitives.length === 0 && (filteredGpu.gpuLineVertexCount > 0 || filteredGpu.gpuFillVertexCount > 0)) {
    const normToCx = (nx: number) => ((nx - normX) / normW) * canvas.width;
    const normToCy = (ny: number) => ((ny - normY) / normH) * canvas.height;
    const fc = filteredGpu.gpuFillCoords;
    const fcol = filteredGpu.gpuFillColors;
    for (let v = 0; v + 2 < filteredGpu.gpuFillVertexCount; v += 3) {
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
    const lc = filteredGpu.gpuLineCoords;
    const lcol = filteredGpu.gpuLineColors;
    const ld = filteredGpu.gpuLineDashes;
    let lastRgba = -1;
    const fullW = canvas.width / normW;
    const fullH = canvas.height / normH;
    const maxDimPx = Math.max(fullW, fullH);
    for (let v = 0; v + 1 < filteredGpu.gpuLineVertexCount; v += 2) {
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
      if (ld && ld.length > v + 1 && ld[v] > 1e-5) {
        const cyc = Math.max(5, Math.min(96, ld[v] * maxDimPx));
        const r = ld[v + 1];
        if (r < 0) {
          const d1 = cyc * Math.min(0.68, Math.max(0.35, -r));
          ctx.setLineDash([d1, cyc * 0.14, cyc * 0.12, Math.max(2, cyc * 0.14)]);
        } else {
          ctx.setLineDash([cyc * r, cyc * (1 - r)]);
        }
      } else {
        ctx.setLineDash([]);
      }
      ctx.beginPath();
      ctx.moveTo(normToCx(x1), normToCy(y1));
      ctx.lineTo(normToCx(x2), normToCy(y2));
      ctx.stroke();
    }
    ctx.setLineDash([]);
    if (scene.blockInstances && scene.blockInstances.instanceCount > 0) {
      iterateDwgBlockInstanceSegments(scene.blockInstances, (x1, y1, x2, y2, layerIdx, hex) => {
        if (isLayerHidden(layerIdx)) return;
        if (
          (x1 < normX && x2 < normX) ||
          (x1 > normX + normW && x2 > normX + normW) ||
          (y1 < normY && y2 < normY) ||
          (y1 > normY + normH && y2 > normY + normH)
        ) {
          return;
        }
        ctx.strokeStyle = darkTheme ? transformCadHexForTheme(hex, true) : hex;
        ctx.beginPath();
        ctx.moveTo(normToCx(x1), normToCy(y1));
        ctx.lineTo(normToCx(x2), normToCy(y2));
        ctx.stroke();
      });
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
    if (isLayerHidden(prim.layerIndex)) continue;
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

  if (scene.blockInstances && scene.blockInstances.instanceCount > 0) {
    const normToCx = (nx: number) => ((nx - normX) / normW) * canvas.width;
    const normToCy = (ny: number) => ((ny - normY) / normH) * canvas.height;
    iterateDwgBlockInstanceSegments(scene.blockInstances, (x1, y1, x2, y2, layerIdx, hex) => {
      if (isLayerHidden(layerIdx)) return;
      if (
        (x1 < normX && x2 < normX) ||
        (x1 > normX + normW && x2 > normX + normW) ||
        (y1 < normY && y2 < normY) ||
        (y1 > normY + normH && y2 > normY + normH)
      ) {
        return;
      }
      ctx.strokeStyle = darkTheme ? transformCadHexForTheme(hex, true) : hex;
      ctx.beginPath();
      ctx.moveTo(normToCx(x1), normToCy(y1));
      ctx.lineTo(normToCx(x2), normToCy(y2));
      ctx.stroke();
    });
  }

  return canvas;
}

export function buildRenderedDwgPage(
  rootScene: DwgScene,
  maxDim = 2200,
  pageIndex = 0,
  options?: { fastCpuProxy?: boolean; maxProxyDrawBudget?: number }
): RenderedPage {
  const scene = getDwgLayoutScene(rootScene, pageIndex);
  const { width, height } = computeDwgCanvasSize(scene.aspectRatio, maxDim);
  const defaultHidden = new Set<number>();
  for (const l of scene.layers ?? []) {
    if (!l.defaultVisible) defaultHidden.add(l.index);
  }
  const hiddenSet = defaultHidden.size > 0 ? defaultHidden : undefined;
  const useFastProxy = Boolean(options?.fastCpuProxy);
  const canvas = useFastProxy
    ? renderDwgThumbnailFast2D(
        scene,
        Math.min(width, 960),
        Math.max(120, Math.round((Math.min(width, 960) / Math.max(1, width)) * height)),
        {
          hiddenLayerIndices: hiddenSet,
          maxDrawBudget: options?.maxProxyDrawBudget ?? 24_000,
        }
      )
    : renderDwgSceneToCanvas(scene, width, height, undefined, 1, {
        hiddenLayerIndices: hiddenSet,
      });
  return {
    pageIndex,
    pageTitle: rootScene.layouts?.[pageIndex]?.name,
    width,
    height,
    baseScale: 1,
    detectedPdfScale: null,
    cadAutoScale: scene.cadAutoScale,
    cadFocusBounds: scene.focusNormBounds ?? null,
    canvas,
    isLightweightProxyCanvas: useFastProxy,
    cadReady: scene.cadReady !== false,
    textHints: scene.textHints,
    vectorSegments: scene.vectorSegments,
    curvePrimitives: scene.curvePrimitives,
    vectorShapes: scene.vectorShapes,
    layers: scene.layers,
    layouts: rootScene.layouts,
    cadStyles: rootScene.cadStyles,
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
    hiddenLayerIndices?: ReadonlySet<number>;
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

interface SpatialTextGrid {
  gridN: number;
  pbMinX: number;
  pbMinY: number;
  pbWidth: number;
  pbHeight: number;
  cellStarts: Int32Array;
  cellCounts: Int32Array;
  cellIndices: Int32Array;
  wideIndices: Int32Array;
}

const TEXT_GRID_N = 24;
const spatialTextGridCache = new WeakMap<DwgScene, SpatialTextGrid>();

function getOrBuildSpatialTextGrid(scene: DwgScene): SpatialTextGrid | null {
  const cached = spatialTextGridCache.get(scene);
  if (cached) return cached;
  const texts = scene.texts;
  const pb = scene.paddedBounds;
  if (!Array.isArray(texts) || texts.length === 0 || !pb || pb.width <= 0 || pb.height <= 0) {
    return null;
  }

  const totalCells = TEXT_GRID_N * TEXT_GRID_N;
  const cellCounts = new Int32Array(totalCells);
  const assignedCell = new Int32Array(texts.length);
  let wideCount = 0;
  const wideSpanThresh = Math.max(pb.width, pb.height) * 0.04;

  for (let i = 0; i < texts.length; i++) {
    const prim = texts[i];
    const approxSpan = prim.height * Math.max(1, prim.text.length * 0.65);
    if (approxSpan > wideSpanThresh) {
      assignedCell[i] = -1;
      wideCount++;
      continue;
    }
    const nx = (prim.x - pb.minX) / pb.width;
    const ny = (pb.maxY - prim.y) / pb.height;
    const gx = Math.max(0, Math.min(TEXT_GRID_N - 1, Math.floor(nx * TEXT_GRID_N)));
    const gy = Math.max(0, Math.min(TEXT_GRID_N - 1, Math.floor(ny * TEXT_GRID_N)));
    const c = gy * TEXT_GRID_N + gx;
    assignedCell[i] = c;
    cellCounts[c]++;
  }

  const cellStarts = new Int32Array(totalCells);
  let offset = 0;
  for (let c = 0; c < totalCells; c++) {
    cellStarts[c] = offset;
    offset += cellCounts[c];
  }

  const writePtr = new Int32Array(cellStarts);
  const cellIndices = new Int32Array(offset);
  const wideIndices = new Int32Array(wideCount);
  let wPtr = 0;

  for (let i = 0; i < texts.length; i++) {
    const c = assignedCell[i];
    if (c < 0) {
      wideIndices[wPtr++] = i;
    } else {
      cellIndices[writePtr[c]++] = i;
    }
  }

  const built: SpatialTextGrid = {
    gridN: TEXT_GRID_N,
    pbMinX: pb.minX,
    pbMinY: pb.minY,
    pbWidth: pb.width,
    pbHeight: pb.height,
    cellStarts,
    cellCounts,
    cellIndices,
    wideIndices,
  };
  spatialTextGridCache.set(scene, built);
  return built;
}

/**
 * Renders crisp native-DPR CAD text primitives directly into a viewport-sized 2D canvas
 * at 60/120fps during pan & zoom, using a 24x24 spatial text grid and zero-save fast path.
 */
export function renderDwgViewportTextOverlay(
  ctx: CanvasRenderingContext2D,
  scene: DwgScene,
  params: {
    viewportWidth: number;
    viewportHeight: number;
    stageWidth: number;
    stageHeight: number;
    panX: number;
    panY: number;
    zoom: number;
    dpr: number;
    darkTheme?: boolean;
    lineWeight?: number;
    hiddenLayerIndices?: ReadonlySet<number>;
    isGesturing?: boolean;
  }
): number {
  const {
    viewportWidth,
    viewportHeight,
    stageWidth,
    stageHeight,
    panX,
    panY,
    zoom,
    dpr,
    darkTheme = false,
    lineWeight = 1.0,
    hiddenLayerIndices,
    isGesturing = false,
  } = params;

  if (viewportWidth <= 0 || viewportHeight <= 0 || stageWidth <= 0 || stageHeight <= 0 || zoom <= 0) {
    return 0;
  }

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, viewportWidth, viewportHeight);

  const texts = scene.texts;
  if (!Array.isArray(texts) || texts.length === 0) return 0;

  const pb = scene.paddedBounds;
  if (!pb || pb.width <= 0 || pb.height <= 0) return 0;

  const wPx = stageWidth * zoom;
  const hPx = stageHeight * zoom;
  const scaleX = wPx / pb.width;
  const scaleY = hPx / pb.height;

  // Visible world bounds with generous margin for rotated/multi-char labels
  const visNormMinX = (-panX - 180) / wPx;
  const visNormMaxX = (viewportWidth - panX + 180) / wPx;
  const visNormMinY = (-panY - 140) / hPx;
  const visNormMaxY = (viewportHeight - panY + 140) / hPx;

  const visMinX = pb.minX + visNormMinX * pb.width;
  const visMaxX = pb.minX + visNormMaxX * pb.width;
  const visMaxY = pb.maxY - visNormMinY * pb.height;
  const visMinY = pb.maxY - visNormMaxY * pb.height;

  const hasHidden = Boolean(hiddenLayerIndices && hiddenLayerIndices.size > 0);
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
  const minFontPx = isGesturing ? 3.2 : 2.2;
  const maxRenderedTexts = isGesturing ? 1400 : 3200;

  let lastFont = '';
  let lastFill = '';
  let lastAlign = '';
  let lastBaseline = '';
  let drawn = 0;

  const drawSingleText = (i: number): boolean => {
    const prim = texts[i];
    if (hasHidden && prim.layerIndex !== undefined && hiddenLayerIndices!.has(prim.layerIndex)) {
      return false;
    }
    if (prim.x < visMinX || prim.x > visMaxX || prim.y < visMinY || prim.y > visMaxY) {
      return false;
    }
    const fontPx = prim.height * scaleY;
    if (fontPx < minFontPx) return false;

    const sx = panX + (prim.x - pb.minX) * scaleX;
    const sy = panY + (pb.maxY - prim.y) * scaleY;
    const drawPx = Math.min(96, Math.max(6, fontPx));
    const wf = prim.widthFactor && prim.widthFactor > 0.05 ? prim.widthFactor : 1;

    const shxStrokes = prim.fontName
      ? buildShxTextVectorStrokes(prim.text, prim.fontName, drawPx, wf)
      : null;

    if (shxStrokes) {
      ctx.save();
      ctx.translate(sx, sy);
      if (Math.abs(prim.rotation) > 1e-4) {
        ctx.rotate(-prim.rotation);
      }
      if (fontPx < drawPx) {
        const ratio = fontPx / drawPx;
        ctx.scale(ratio, ratio);
      }
      let alignOffX = 0;
      if (prim.align === 'center') alignOffX = -shxStrokes.totalWidth * 0.5;
      else if (prim.align === 'right') alignOffX = -shxStrokes.totalWidth;
      let alignOffY = 0;
      if (prim.baseline === 'top') alignOffY = shxStrokes.height;
      else if (prim.baseline === 'middle') alignOffY = shxStrokes.height * 0.45;
      ctx.strokeStyle = resolveTextColor(prim.color);
      ctx.lineWidth = Math.max(0.85, drawPx * 0.08 * lineWeight);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (const poly of shxStrokes.polylines) {
        if (poly.length < 2) continue;
        ctx.moveTo(alignOffX + poly[0].x, alignOffY - poly[0].y);
        for (let k = 1; k < poly.length; k++) {
          ctx.lineTo(alignOffX + poly[k].x, alignOffY - poly[k].y);
        }
      }
      ctx.stroke();
      ctx.restore();
      drawn++;
      return drawn >= maxRenderedTexts;
    }

    const quantizedPx = fontPx >= 6 ? Math.round(drawPx * 2) * 0.5 : drawPx;
    const fontWeight = lineWeight > 1.2 || quantizedPx < 11 ? 600 : 500;
    const fontSpec = `${fontWeight} ${quantizedPx}px "JetBrains Mono", "Cairo", "Plus Jakarta Sans", sans-serif`;
    const align = prim.align ?? 'left';
    const baseline = prim.baseline ?? 'alphabetic';
    const fillHex = resolveTextColor(prim.color);

    const needsTransform =
      Math.abs(prim.rotation) > 1e-4 || fontPx < drawPx || Math.abs(wf - 1) > 0.04;

    if (!needsTransform) {
      if (fontSpec !== lastFont) {
        ctx.font = fontSpec;
        lastFont = fontSpec;
      }
      if (align !== lastAlign) {
        ctx.textAlign = align;
        lastAlign = align;
      }
      if (baseline !== lastBaseline) {
        ctx.textBaseline = baseline;
        lastBaseline = baseline;
      }
      if (!isGesturing && quantizedPx >= 8.5 && (darkTheme || lineWeight > 1.2)) {
        ctx.strokeStyle = haloColor;
        ctx.lineWidth = Math.max(1.6, quantizedPx * 0.14);
        ctx.lineJoin = 'round';
        ctx.strokeText(prim.text, sx, sy);
      }
      if (fillHex !== lastFill) {
        ctx.fillStyle = fillHex;
        lastFill = fillHex;
      }
      ctx.fillText(prim.text, sx, sy);
    } else {
      ctx.save();
      ctx.translate(sx, sy);
      if (Math.abs(prim.rotation) > 1e-4) {
        ctx.rotate(-prim.rotation);
      }
      if (fontPx < drawPx) {
        const ratio = fontPx / drawPx;
        ctx.scale(ratio, ratio);
      }
      if (Math.abs(wf - 1) > 0.04) {
        ctx.scale(wf, 1);
      }
      ctx.font = fontSpec;
      ctx.textAlign = align;
      ctx.textBaseline = baseline;
      if (!isGesturing && drawPx >= 8.5 && (darkTheme || lineWeight > 1.2)) {
        ctx.strokeStyle = haloColor;
        ctx.lineWidth = Math.max(1.6, drawPx * 0.14);
        ctx.lineJoin = 'round';
        ctx.strokeText(prim.text, 0, 0);
      }
      ctx.fillStyle = fillHex;
      ctx.fillText(prim.text, 0, 0);
      ctx.restore();
      lastFont = '';
      lastFill = '';
      lastAlign = '';
      lastBaseline = '';
    }

    drawn++;
    return drawn >= maxRenderedTexts;
  };

  const grid = texts.length >= 250 ? getOrBuildSpatialTextGrid(scene) : null;
  if (grid) {
    for (let w = 0; w < grid.wideIndices.length; w++) {
      if (drawSingleText(grid.wideIndices[w])) return drawn;
    }
    const cStart = Math.max(0, Math.floor(visNormMinX * grid.gridN));
    const cEnd = Math.min(grid.gridN - 1, Math.floor(visNormMaxX * grid.gridN));
    const rStart = Math.max(0, Math.floor(visNormMinY * grid.gridN));
    const rEnd = Math.min(grid.gridN - 1, Math.floor(visNormMaxY * grid.gridN));
    for (let r = rStart; r <= rEnd; r++) {
      for (let c = cStart; c <= cEnd; c++) {
        const cell = r * grid.gridN + c;
        const start = grid.cellStarts[cell];
        const end = start + grid.cellCounts[cell];
        for (let idx = start; idx < end; idx++) {
          if (drawSingleText(grid.cellIndices[idx])) return drawn;
        }
      }
    }
  } else {
    for (let i = 0; i < texts.length; i++) {
      if (drawSingleText(i)) break;
    }
  }

  return drawn;
}
