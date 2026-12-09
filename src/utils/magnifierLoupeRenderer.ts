import {
  CadCurvePrimitive,
  CadTextAnnotation,
  HdViewportTile,
  NormalizedPoint,
  PdfVectorSegment,
  ProjectSourceType,
  SpatialIndexLike,
} from '../types/scalemeter';
import { transformCadHexForTheme } from './webglCadRenderer';

export const DESKTOP_LOUPE_SIZE = 152;
export const MOBILE_LOUPE_SIZE = 124;
export const DEFAULT_LOUPE_MAGNIFICATION = 3.5;
export const LOUPE_SHARP_DENSITY_THRESHOLD = 0.78;
export const LOUPE_CSS_DARK_FILTER = 'invert(0.91) hue-rotate(180deg) contrast(1.06)';

export interface LoupeRenderMetrics {
  dpr: number;
  backingSizePx: number;
  magnification: number;
  cropRadiusBasePx: number;
  normRadX: number;
  normRadY: number;
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  loupePxPerBasePx: number;
}

export interface LoupeRasterSharpness {
  sourceKind: 'HD_TILE' | 'BASE_CANVAS';
  rasterDensityRatio: number;
  isSharp: boolean;
}

export interface LoupeClippedDrawRects {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export interface LoupePatchBounds {
  pageIndex: number;
  sourceType: ProjectSourceType;
  styleKey: string;
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  canvasWidth: number;
  canvasHeight: number;
  pdfScale: number;
}

export interface LoupePatchPlan {
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  canvasWidth: number;
  canvasHeight: number;
  targetPdfScale: number;
}

/**
 * Computes native-DPR canvas backing size and zoom-aware normalized crop window
 * so the loupe delivers a true ~3.5x optical zoom of the active viewport pixels
 * instead of regressing to fixed base-canvas pixel radii when zoomed in.
 */
export function computeLoupeRenderMetrics(params: {
  loupeSizeCss: number;
  rawDpr: number;
  zoom: number;
  sourceWidth: number;
  sourceHeight: number;
  normPoint: NormalizedPoint;
  magnification?: number;
}): LoupeRenderMetrics {
  const safeSizeCss = Math.max(48, Number.isFinite(params.loupeSizeCss) ? params.loupeSizeCss : 124);
  const rawDpr = Number.isFinite(params.rawDpr) && params.rawDpr > 0 ? params.rawDpr : 1;
  const dpr = Math.max(1, Math.min(3, rawDpr));
  const backingSizePx = Math.max(64, Math.round(safeSizeCss * dpr));
  const magnification = Math.max(
    1.5,
    Number.isFinite(params.magnification) ? (params.magnification as number) : DEFAULT_LOUPE_MAGNIFICATION
  );
  const safeZoom = Math.max(0.05, Number.isFinite(params.zoom) ? params.zoom : 1);
  const safeW = Math.max(1, params.sourceWidth);
  const safeH = Math.max(1, params.sourceHeight);
  const minDim = Math.min(safeW, safeH);

  const screenRadiusCss = safeSizeCss * 0.5;
  const opticalRadiusBasePx = screenRadiusCss / (magnification * safeZoom);
  const minRadiusBasePx = Math.max(1.8, minDim * 0.0005);
  const maxRadiusBasePx = Math.max(20, minDim * 0.22);
  const cropRadiusBasePx = Math.max(minRadiusBasePx, Math.min(maxRadiusBasePx, opticalRadiusBasePx));

  const normRadX = cropRadiusBasePx / safeW;
  const normRadY = cropRadiusBasePx / safeH;

  return {
    dpr,
    backingSizePx,
    magnification,
    cropRadiusBasePx,
    normRadX,
    normRadY,
    normX: params.normPoint.x - normRadX,
    normY: params.normPoint.y - normRadY,
    normW: normRadX * 2,
    normH: normRadY * 2,
    loupePxPerBasePx: backingSizePx / Math.max(1e-6, cropRadiusBasePx * 2),
  };
}

/**
 * Computes clipped source & destination rects for `ctx.drawImage` when the loupe window
 * overlaps a blueprint edge (`normX < 0` or `normX + normW > 1`), preventing Skia/Android
 * edge smearing or dropped draws from out-of-bounds source rectangles.
 */
export function computeClippedDrawImageRects(params: {
  sourceWidth: number;
  sourceHeight: number;
  srcNormX: number;
  srcNormY: number;
  srcNormW: number;
  srcNormH: number;
  reqNormX: number;
  reqNormY: number;
  reqNormW: number;
  reqNormH: number;
  dstSizePx: number;
}): LoupeClippedDrawRects | null {
  const {
    sourceWidth,
    sourceHeight,
    srcNormX,
    srcNormY,
    srcNormW,
    srcNormH,
    reqNormX,
    reqNormY,
    reqNormW,
    reqNormH,
    dstSizePx,
  } = params;

  if (
    sourceWidth <= 0 ||
    sourceHeight <= 0 ||
    srcNormW <= 1e-8 ||
    srcNormH <= 1e-8 ||
    reqNormW <= 1e-8 ||
    reqNormH <= 1e-8 ||
    dstSizePx <= 0
  ) {
    return null;
  }

  const visMinX = Math.max(srcNormX, reqNormX);
  const visMinY = Math.max(srcNormY, reqNormY);
  const visMaxX = Math.min(srcNormX + srcNormW, reqNormX + reqNormW);
  const visMaxY = Math.min(srcNormY + srcNormH, reqNormY + reqNormH);

  if (visMaxX <= visMinX + 1e-9 || visMaxY <= visMinY + 1e-9) {
    return null;
  }

  const sx = ((visMinX - srcNormX) / srcNormW) * sourceWidth;
  const sy = ((visMinY - srcNormY) / srcNormH) * sourceHeight;
  const sw = ((visMaxX - visMinX) / srcNormW) * sourceWidth;
  const sh = ((visMaxY - visMinY) / srcNormH) * sourceHeight;

  const dx = ((visMinX - reqNormX) / reqNormW) * dstSizePx;
  const dy = ((visMinY - reqNormY) / reqNormH) * dstSizePx;
  const dw = ((visMaxX - visMinX) / reqNormW) * dstSizePx;
  const dh = ((visMaxY - visMinY) / reqNormH) * dstSizePx;

  if (sw <= 0.1 || sh <= 0.1 || dw <= 0.1 || dh <= 0.1) {
    return null;
  }

  return { sx, sy, sw, sh, dx, dy, dw, dh };
}

/**
 * Evaluates whether the active HD ROI tile or base canvas provides sufficient source pixel
 * density (`>= 0.78` source px per loupe backing px) before upscaling looks blurry.
 */
export function assessLoupeRasterSharpness(params: {
  sourceWidth: number;
  sourceHeight: number;
  hdTile?: HdViewportTile | null;
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  loupeBackingSize: number;
}): LoupeRasterSharpness {
  const { sourceWidth, sourceHeight, hdTile, normX, normY, normW, normH, loupeBackingSize } = params;

  const pageVisMinX = Math.max(0, normX);
  const pageVisMinY = Math.max(0, normY);
  const pageVisMaxX = Math.min(1, normX + normW);
  const pageVisMaxY = Math.min(1, normY + normH);

  const hdCoversVisible =
    Boolean(hdTile) &&
    hdTile!.canvas.width > 0 &&
    hdTile!.canvas.height > 0 &&
    pageVisMaxX > pageVisMinX &&
    pageVisMaxY > pageVisMinY &&
    pageVisMinX >= hdTile!.normX - 1e-5 &&
    pageVisMaxX <= hdTile!.normX + hdTile!.normW + 1e-5 &&
    pageVisMinY >= hdTile!.normY - 1e-5 &&
    pageVisMaxY <= hdTile!.normY + hdTile!.normH + 1e-5;

  if (hdCoversVisible && hdTile) {
    const cropPixelsX = (normW / Math.max(1e-6, hdTile.normW)) * hdTile.canvas.width;
    const cropPixelsY = (normH / Math.max(1e-6, hdTile.normH)) * hdTile.canvas.height;
    const density = Math.min(cropPixelsX, cropPixelsY) / Math.max(1, loupeBackingSize);
    return {
      sourceKind: 'HD_TILE',
      rasterDensityRatio: density,
      isSharp: density >= LOUPE_SHARP_DENSITY_THRESHOLD,
    };
  }

  const basePixelsX = normW * Math.max(1, sourceWidth);
  const basePixelsY = normH * Math.max(1, sourceHeight);
  const density = Math.min(basePixelsX, basePixelsY) / Math.max(1, loupeBackingSize);
  return {
    sourceKind: 'BASE_CANVAS',
    rasterDensityRatio: density,
    isSharp: density >= LOUPE_SHARP_DENSITY_THRESHOLD,
  };
}

export function doesLoupePatchCover(
  patch: Pick<
    LoupePatchBounds,
    'pageIndex' | 'sourceType' | 'styleKey' | 'normX' | 'normY' | 'normW' | 'normH' | 'canvasWidth' | 'canvasHeight'
  > | null | undefined,
  req: {
    pageIndex: number;
    sourceType: ProjectSourceType;
    styleKey: string;
    normX: number;
    normY: number;
    normW: number;
    normH: number;
    loupeBackingSize: number;
  }
): boolean {
  if (!patch) return false;
  if (
    patch.pageIndex !== req.pageIndex ||
    patch.sourceType !== req.sourceType ||
    patch.styleKey !== req.styleKey ||
    patch.canvasWidth <= 0 ||
    patch.canvasHeight <= 0
  ) {
    return false;
  }

  const visMinX = Math.max(0, req.normX);
  const visMinY = Math.max(0, req.normY);
  const visMaxX = Math.min(1, req.normX + req.normW);
  const visMaxY = Math.min(1, req.normY + req.normH);
  if (visMaxX <= visMinX || visMaxY <= visMinY) return false;

  const covers =
    visMinX >= patch.normX - 1e-5 &&
    visMaxX <= patch.normX + patch.normW + 1e-5 &&
    visMinY >= patch.normY - 1e-5 &&
    visMaxY <= patch.normY + patch.normH + 1e-5;
  if (!covers) return false;

  const densityX = ((req.normW / Math.max(1e-6, patch.normW)) * patch.canvasWidth) / Math.max(1, req.loupeBackingSize);
  const densityY = ((req.normH / Math.max(1e-6, patch.normH)) * patch.canvasHeight) / Math.max(1, req.loupeBackingSize);
  return Math.min(densityX, densityY) >= LOUPE_SHARP_DENSITY_THRESHOLD;
}

/**
 * Computes an overscanned HD patch plan (~1.75x radius margin around the crosshair)
 * sized to deliver >= 1:1 native DPR pixels inside the loupe while keeping memory small.
 */
export function computeLoupePatchPlan(params: {
  normPoint: NormalizedPoint;
  normRadX: number;
  normRadY: number;
  sourceWidth: number;
  sourceHeight: number;
  basePdfScale: number;
  loupeBackingSize: number;
  overscanFactor?: number;
  maxPatchDim?: number;
}): LoupePatchPlan | null {
  const {
    normPoint,
    normRadX,
    normRadY,
    sourceWidth,
    sourceHeight,
    basePdfScale,
    loupeBackingSize,
    overscanFactor = 1.75,
    maxPatchDim = 768,
  } = params;

  if (sourceWidth <= 0 || sourceHeight <= 0 || normRadX <= 0 || normRadY <= 0 || loupeBackingSize <= 0) {
    return null;
  }

  const halfSpanX = normRadX * overscanFactor;
  const halfSpanY = normRadY * overscanFactor;

  const minX = Math.max(0, normPoint.x - halfSpanX);
  const minY = Math.max(0, normPoint.y - halfSpanY);
  const maxX = Math.min(1, normPoint.x + halfSpanX);
  const maxY = Math.min(1, normPoint.y + halfSpanY);

  const normW = maxX - minX;
  const normH = maxY - minY;
  if (normW <= 1e-6 || normH <= 1e-6) return null;

  const desiredW = (normW / (normRadX * 2)) * loupeBackingSize;
  const desiredH = (normH / (normRadY * 2)) * loupeBackingSize;
  const maxDesired = Math.max(desiredW, desiredH, 1);
  const clampRatio = Math.min(1, maxPatchDim / maxDesired);

  const canvasWidth = Math.max(32, Math.round(desiredW * clampRatio));
  const canvasHeight = Math.max(32, Math.round(desiredH * clampRatio));

  const patchPixelsPerBasePx = canvasWidth / Math.max(1e-6, normW * sourceWidth);
  const targetPdfScale = Math.max(basePdfScale, basePdfScale * patchPixelsPerBasePx);

  return {
    normX: minX,
    normY: minY,
    normW,
    normH,
    canvasWidth,
    canvasHeight,
    targetPdfScale,
  };
}

export interface LoupeVectorCanvas2DLike {
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc?(x: number, y: number, r: number, startAngle: number, endAngle: number, counterclockwise?: boolean): void;
  ellipse?(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
    counterclockwise?: boolean
  ): void;
  stroke(): void;
  fillText?(text: string, x: number, y: number): void;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  globalAlpha: number;
}

/**
 * Renders O(1) localized CAD vector segments, circles/arcs, and text annotations directly onto
 * the MagnifierLoupe Canvas2D context at full native DPR (crisp even on Frame 0 before HD tiles).
 */
export function renderCadVectorsToLoupeCtx(params: {
  ctx: LoupeVectorCanvas2DLike;
  sizePx: number;
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  dpr: number;
  cadDarkMode?: boolean;
  cadLineWeight?: number;
  alpha?: number;
  spatialIndex?: SpatialIndexLike;
  vectorSegments?: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  cadTextAnnotations?: CadTextAnnotation[];
  hiddenLayerIndices?: ReadonlySet<number>;
}): number {
  const {
    ctx,
    sizePx,
    normX,
    normY,
    normW,
    normH,
    dpr,
    cadDarkMode = false,
    cadLineWeight = 1.0,
    alpha = 0.92,
    spatialIndex,
    vectorSegments,
    curvePrimitives,
    cadTextAnnotations,
    hiddenLayerIndices,
  } = params;

  if (sizePx <= 0 || normW <= 1e-8 || normH <= 1e-8) return 0;

  const hasHidden = Boolean(hiddenLayerIndices && hiddenLayerIndices.size > 0);
  const center: NormalizedPoint = {
    x: normX + normW * 0.5,
    y: normY + normH * 0.5,
  };
  const maxX = normX + normW;
  const maxY = normY + normH;

  let candidates: PdfVectorSegment[] = [];
  if (spatialIndex) {
    candidates = spatialIndex.querySegmentsNear(center, normW * 0.6, normH * 0.6);
  } else if (vectorSegments && vectorSegments.length > 0) {
    candidates = vectorSegments;
  }

  const mapX = (nx: number) => ((nx - normX) / normW) * sizePx;
  const mapY = (ny: number) => ((ny - normY) / normH) * sizePx;

  let drawnCount = 0;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = cadDarkMode ? transformCadHexForTheme('#111827', true) : '#0F172A';
  ctx.lineWidth = Math.max(1, 1.15 * cadLineWeight * dpr);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (candidates.length > 0) {
    ctx.beginPath();
    const maxSegments = 800;
    for (let i = 0; i < candidates.length && drawnCount < maxSegments; i++) {
      const seg = candidates[i];
      if (hasHidden && seg.layerIndex !== undefined && hiddenLayerIndices!.has(seg.layerIndex)) {
        continue;
      }
      const sMinX = Math.min(seg.p1.x, seg.p2.x);
      const sMaxX = Math.max(seg.p1.x, seg.p2.x);
      const sMinY = Math.min(seg.p1.y, seg.p2.y);
      const sMaxY = Math.max(seg.p1.y, seg.p2.y);
      if (sMaxX < normX || sMinX > maxX || sMaxY < normY || sMinY > maxY) {
        continue;
      }
      ctx.moveTo(mapX(seg.p1.x), mapY(seg.p1.y));
      ctx.lineTo(mapX(seg.p2.x), mapY(seg.p2.y));
      drawnCount++;
    }
    if (drawnCount > 0) {
      ctx.stroke();
    }
  }

  if (curvePrimitives && curvePrimitives.length > 0 && (ctx.ellipse || ctx.arc)) {
    let curvesDrawn = 0;
    ctx.beginPath();
    for (let i = 0; i < curvePrimitives.length && curvesDrawn < 120; i++) {
      const c = curvePrimitives[i];
      if (hasHidden && c.layerIndex !== undefined && hiddenLayerIndices!.has(c.layerIndex)) {
        continue;
      }
      if (
        c.cx + c.rx < normX ||
        c.cx - c.rx > maxX ||
        c.cy + c.ry < normY ||
        c.cy - c.ry > maxY
      ) {
        continue;
      }
      const cxPx = mapX(c.cx);
      const cyPx = mapY(c.cy);
      const rxPx = (c.rx / normW) * sizePx;
      const ryPx = (c.ry / normH) * sizePx;
      if (rxPx < 0.8 && ryPx < 0.8) continue;

      if (c.kind === 'CIRCLE') {
        if (ctx.ellipse) {
          ctx.moveTo(cxPx + rxPx, cyPx);
          ctx.ellipse(cxPx, cyPx, rxPx, ryPx, 0, 0, Math.PI * 2);
        } else if (ctx.arc) {
          ctx.moveTo(cxPx + rxPx, cyPx);
          ctx.arc(cxPx, cyPx, rxPx, 0, Math.PI * 2);
        }
        curvesDrawn++;
      } else {
        const startA = -c.startAngle;
        const endA = -c.endAngle;
        const sx = cxPx + Math.cos(startA) * rxPx;
        const sy = cyPx + Math.sin(startA) * ryPx;
        ctx.moveTo(sx, sy);
        if (ctx.ellipse) {
          ctx.ellipse(cxPx, cyPx, rxPx, ryPx, 0, startA, endA, true);
        } else if (ctx.arc) {
          ctx.arc(cxPx, cyPx, rxPx, startA, endA, true);
        }
        curvesDrawn++;
      }
    }
    if (curvesDrawn > 0) {
      ctx.stroke();
      drawnCount += curvesDrawn;
    }
  }

  if (cadTextAnnotations && cadTextAnnotations.length > 0 && ctx.fillText) {
    ctx.fillStyle = cadDarkMode ? '#CBD5E1' : '#334155';
    ctx.font = `600 ${Math.round(10 * dpr)}px "JetBrains Mono", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let textsDrawn = 0;
    for (let i = 0; i < cadTextAnnotations.length && textsDrawn < 18; i++) {
      const ann = cadTextAnnotations[i];
      if (hasHidden && ann.layerIndex !== undefined && hiddenLayerIndices!.has(ann.layerIndex)) {
        continue;
      }
      if (ann.x < normX || ann.x > maxX || ann.y < normY || ann.y > maxY) continue;
      ctx.fillText(ann.text, mapX(ann.x), mapY(ann.y));
      textsDrawn++;
    }
  }

  ctx.restore();
  return drawnCount;
}
