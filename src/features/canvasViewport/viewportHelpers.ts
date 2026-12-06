import {
  HdViewportTile,
  NormalizedPoint,
  ProjectSourceType,
} from '../../types/scalemeter';

export const DEFAULT_PDF_BASE_SCALE = 1.65;

export const DWG_CACHE_MAX_VERTS_MOBILE = 4_000_000;
export const DWG_CACHE_MAX_VERTS_DESKTOP = 6_000_000;

export function getDwgSceneCacheMaxVerts(isMobileProfile: boolean): number {
  return isMobileProfile ? DWG_CACHE_MAX_VERTS_MOBILE : DWG_CACHE_MAX_VERTS_DESKTOP;
}

export interface LiveViewportTransform {
  zoom: number;
  panX: number;
  panY: number;
}

export interface ViewportRectLike {
  left: number;
  top: number;
  width?: number;
  height?: number;
}

/**
 * Converts client coordinates into normalized [0..1] page coordinates using the
 * synchronous live GPU transform rather than throttled React state.
 */
export function clientPointToNorm(
  clientX: number,
  clientY: number,
  rect: ViewportRectLike,
  transform: LiveViewportTransform,
  pageWidthPx: number,
  pageHeightPx: number
): NormalizedPoint {
  const vx = clientX - rect.left;
  const vy = clientY - rect.top;
  const safeZoom = Math.max(1e-6, transform.zoom);
  const px = (vx - transform.panX) / safeZoom;
  const py = (vy - transform.panY) / safeZoom;
  return {
    x: Math.max(0, Math.min(1, px / Math.max(1, pageWidthPx))),
    y: Math.max(0, Math.min(1, py / Math.max(1, pageHeightPx))),
  };
}

/**
 * Projects a normalized [0..1] page point into viewport-relative screen pixels
 * using the live GPU transform.
 */
export function normPointToScreen(
  norm: NormalizedPoint,
  transform: LiveViewportTransform,
  pageWidthPx: number,
  pageHeightPx: number
): { x: number; y: number } {
  return {
    x: norm.x * pageWidthPx * transform.zoom + transform.panX,
    y: norm.y * pageHeightPx * transform.zoom + transform.panY,
  };
}

/**
 * Computes live rendered page dimensions in screen pixels directly from the
 * real-time transform ref so fast wheel/pinch gestures never suffer 90ms lag.
 */
export function resolveLivePageScreenSize(
  pageWidthPx: number,
  pageHeightPx: number,
  transform: LiveViewportTransform
): { width: number; height: number } {
  const safeZoom = Math.max(1e-6, transform.zoom);
  return {
    width: pageWidthPx * safeZoom,
    height: pageHeightPx * safeZoom,
  };
}

/**
 * DWG/DXF renders (both WebGL2 and CPU Canvas2D fallback) handle dark mode natively
 * with CAD palette luminance mapping. CSS invert filters must only apply to raster/PDF layers.
 */
export function shouldApplyCssDarkInvertFilter(
  cadDarkMode: boolean,
  sourceType: ProjectSourceType | undefined,
  isWebGLCadActive: boolean
): boolean {
  if (!cadDarkMode || isWebGLCadActive) return false;
  return sourceType !== 'DWG';
}

/**
 * Determines whether CPU Canvas2D DWG fallback needs a fresh scene re-render instead
 * of blitting the default light-theme base canvas.
 */
export function shouldReRenderCpuDwgBase(params: {
  cadDarkMode: boolean;
  cadLineWeight: number;
  hiddenLayerCount: number;
  hasDefaultHiddenLayer: boolean;
  shxRevision: number;
}): boolean {
  return (
    params.cadDarkMode ||
    Math.abs(params.cadLineWeight - 1.0) > 0.01 ||
    params.hiddenLayerCount > 0 ||
    params.hasDefaultHiddenLayer ||
    params.shxRevision > 0
  );
}

/**
 * Releases offscreen canvas backing memory for evicted or cleared HD ROI tiles
 * while leaving any currently retained tiles untouched.
 */
export function releaseUnusedHdTileCanvases(
  prevTiles: readonly HdViewportTile[],
  nextTiles: readonly HdViewportTile[]
): void {
  if (prevTiles.length === 0) return;
  const retained = new Set(nextTiles);
  for (let i = 0; i < prevTiles.length; i++) {
    const tile = prevTiles[i];
    if (!retained.has(tile) && tile.canvas) {
      tile.canvas.width = 0;
      tile.canvas.height = 0;
    }
  }
}

export function computeZoomAroundViewportPoint(params: {
  currentTransform: LiveViewportTransform;
  anchorX: number;
  anchorY: number;
  factor: number;
  minZoom: number;
  maxZoom: number;
}): LiveViewportTransform {
  const { currentTransform, anchorX, anchorY, factor, minZoom, maxZoom } = params;
  const nextZoom = Math.max(minZoom, Math.min(maxZoom, currentTransform.zoom * factor));
  const ratio = nextZoom / Math.max(1e-6, currentTransform.zoom);
  return {
    zoom: nextZoom,
    panX: anchorX - (anchorX - currentTransform.panX) * ratio,
    panY: anchorY - (anchorY - currentTransform.panY) * ratio,
  };
}

export function computeFitMetricsForPage(params: {
  viewportWidth: number;
  viewportHeight: number;
  pageWidth: number;
  pageHeight: number;
  focusBounds?: { x: number; y: number; w: number; h: number } | null;
}): {
  vw: number;
  vh: number;
  fullFit: number;
  focusFit: number;
  fb: { x: number; y: number; w: number; h: number } | null;
} {
  const { viewportWidth: vw, viewportHeight: vh, pageWidth, pageHeight, focusBounds } = params;
  const padX = vw < 640 ? 24 : 56;
  const padY = vw < 640 ? 72 : 88;
  const availW = Math.max(40, vw - padX);
  const availH = Math.max(40, vh - padY);
  const fullFit = Math.max(0.05, Math.min(availW / Math.max(1, pageWidth), availH / Math.max(1, pageHeight)));
  const fb = focusBounds ?? null;
  const focusW = fb ? Math.max(1e-3, fb.w) * pageWidth : pageWidth;
  const focusH = fb ? Math.max(1e-3, fb.h) * pageHeight : pageHeight;
  const focusFit = fb
    ? Math.max(0.05, Math.min(availW / Math.max(1, focusW), availH / Math.max(1, focusH)))
    : fullFit;
  return { vw, vh, fullFit, focusFit, fb };
}
