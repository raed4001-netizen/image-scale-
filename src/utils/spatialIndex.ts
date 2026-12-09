import { NormalizedPoint, PdfVectorSegment } from '../types/scalemeter';

export interface SpatialIndexConfig {
  gridSize?: number;
}

/**
 * Uniform 2D Spatial Hash Grid over normalized page space [0, 1] x [0, 1].
 * Enables O(1) magnetic snap & hover segment queries even on dense CAD drawings
 * with 20,000+ vector segments and 10,000+ intersections.
 */
export class SpatialGridIndex {
  readonly gridSize: number;
  readonly segments: PdfVectorSegment[];
  readonly intersections: NormalizedPoint[];

  private readonly segmentCells: Map<number, number[]>;
  private readonly intersectionCells: Map<number, number[]>;

  constructor(
    segments: PdfVectorSegment[],
    intersections: NormalizedPoint[],
    config: SpatialIndexConfig = {}
  ) {
    this.gridSize = Math.max(8, Math.min(160, config.gridSize ?? 64));
    this.segments = segments;
    this.intersections = intersections;
    this.segmentCells = new Map();
    this.intersectionCells = new Map();

    this.buildSegmentGrid();
    this.buildIntersectionGrid();
  }

  private clampCell(v: number): number {
    if (!Number.isFinite(v)) return 0;
    return Math.max(0, Math.min(this.gridSize - 1, Math.floor(v * this.gridSize)));
  }

  private cellKey(cx: number, cy: number): number {
    return cy * this.gridSize + cx;
  }

  private buildSegmentGrid(): void {
    const gs = this.gridSize;
    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      const minX = this.clampCell(Math.min(seg.p1.x, seg.p2.x));
      const maxX = this.clampCell(Math.max(seg.p1.x, seg.p2.x));
      const minY = this.clampCell(Math.min(seg.p1.y, seg.p2.y));
      const maxY = this.clampCell(Math.max(seg.p1.y, seg.p2.y));

      // Walk cells touched by the segment's AABB, or step along long diagonal lines
      // so huge diagonal lines don't pollute unrelated interior cells.
      const spanCells = (maxX - minX + 1) * (maxY - minY + 1);
      if (spanCells <= 16) {
        for (let cy = minY; cy <= maxY; cy++) {
          for (let cx = minX; cx <= maxX; cx++) {
            const k = cy * gs + cx;
            const bucket = this.segmentCells.get(k);
            if (bucket) bucket.push(i);
            else this.segmentCells.set(k, [i]);
          }
        }
      } else {
        // Supercover-like dense stepping along segment for long lines
        const steps = Math.max(
          2,
          Math.ceil(Math.hypot((seg.p2.x - seg.p1.x) * gs, (seg.p2.y - seg.p1.y) * gs) * 2)
        );
        let lastKey = -1;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const x = seg.p1.x + (seg.p2.x - seg.p1.x) * t;
          const y = seg.p1.y + (seg.p2.y - seg.p1.y) * t;
          const cx = this.clampCell(x);
          const cy = this.clampCell(y);
          const k = cy * gs + cx;
          if (k !== lastKey) {
            const bucket = this.segmentCells.get(k);
            if (!bucket) {
              this.segmentCells.set(k, [i]);
            } else if (bucket[bucket.length - 1] !== i) {
              bucket.push(i);
            }
            lastKey = k;
          }
        }
      }
    }
  }

  private buildIntersectionGrid(): void {
    for (let i = 0; i < this.intersections.length; i++) {
      const pt = this.intersections[i];
      const cx = this.clampCell(pt.x);
      const cy = this.clampCell(pt.y);
      const k = this.cellKey(cx, cy);
      const bucket = this.intersectionCells.get(k);
      if (bucket) bucket.push(i);
      else this.intersectionCells.set(k, [i]);
    }
  }

  querySegmentsNear(
    pt: NormalizedPoint,
    radiusNormX: number,
    radiusNormY: number
  ): PdfVectorSegment[] {
    if (this.segments.length === 0) return [];
    const minX = this.clampCell(pt.x - radiusNormX);
    const maxX = this.clampCell(pt.x + radiusNormX);
    const minY = this.clampCell(pt.y - radiusNormY);
    const maxY = this.clampCell(pt.y + radiusNormY);

    const seen = new Set<number>();
    const out: PdfVectorSegment[] = [];

    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const bucket = this.segmentCells.get(this.cellKey(cx, cy));
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          const idx = bucket[b];
          if (!seen.has(idx)) {
            seen.add(idx);
            out.push(this.segments[idx]);
          }
        }
      }
    }
    return out;
  }

  querySegmentsInSegmentAnchorNeighborhood(
    pt: NormalizedPoint,
    anchor: NormalizedPoint | null,
    radiusNormX: number,
    radiusNormY: number
  ): PdfVectorSegment[] {
    // Same localized query around cursor; perpendicular snap tests segments touching the cursor tolerance box.
    void anchor;
    return this.querySegmentsNear(pt, radiusNormX, radiusNormY);
  }

  queryIntersectionsNear(
    pt: NormalizedPoint,
    radiusNormX: number,
    radiusNormY: number
  ): NormalizedPoint[] {
    if (this.intersections.length === 0) return [];
    const minX = this.clampCell(pt.x - radiusNormX);
    const maxX = this.clampCell(pt.x + radiusNormX);
    const minY = this.clampCell(pt.y - radiusNormY);
    const maxY = this.clampCell(pt.y + radiusNormY);

    const out: NormalizedPoint[] = [];
    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const bucket = this.intersectionCells.get(this.cellKey(cx, cy));
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b++) {
          out.push(this.intersections[bucket[b]]);
        }
      }
    }
    return out;
  }
}

export interface ViewportRoiPlan {
  /** Base-page pixel coordinates [0..baseWidth, 0..baseHeight] */
  baseX: number;
  baseY: number;
  baseW: number;
  baseH: number;
  /** Normalized coordinates [0..1] */
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  /** Target PDF point scale for crisp rendering */
  targetPdfScale: number;
  /** Target backing canvas pixel dimensions */
  canvasWidth: number;
  canvasHeight: number;
}

/**
 * Computes an optimal clipped Region-Of-Interest (ROI) tile plan for crisp Hi-DPI
 * PDF vector rendering at deep zoom levels without exceeding browser canvas memory limits.
 */
export function computeViewportRoiPlan(params: {
  viewportWidth: number;
  viewportHeight: number;
  panX: number;
  panY: number;
  zoom: number;
  dpr: number;
  baseWidth: number;
  baseHeight: number;
  basePdfScale: number;
  maxCanvasDim?: number;
  marginRatio?: number;
  minZoomTrigger?: number;
}): ViewportRoiPlan | null {
  const {
    viewportWidth,
    viewportHeight,
    panX,
    panY,
    zoom,
    dpr,
    baseWidth,
    baseHeight,
    basePdfScale,
    maxCanvasDim = 3072,
    marginRatio = 0.55,
    minZoomTrigger = 1.12,
  } = params;

  if (
    viewportWidth <= 0 ||
    viewportHeight <= 0 ||
    baseWidth <= 0 ||
    baseHeight <= 0 ||
    zoom <= 0 ||
    basePdfScale <= 0
  ) {
    return null;
  }

  const effectivePixelRatio = zoom * Math.max(1, Math.min(3, dpr));
  if (effectivePixelRatio <= minZoomTrigger) {
    return null;
  }

  // Visible region in base-page pixel coordinates
  const visLeft = Math.max(0, -panX / zoom);
  const visTop = Math.max(0, -panY / zoom);
  const visRight = Math.min(baseWidth, (viewportWidth - panX) / zoom);
  const visBottom = Math.min(baseHeight, (viewportHeight - panY) / zoom);

  const visW = visRight - visLeft;
  const visH = visBottom - visTop;
  if (visW < 4 || visH < 4) return null;

  const padX = visW * marginRatio;
  const padY = visH * marginRatio;

  const baseX = Math.max(0, Math.floor(visLeft - padX));
  const baseY = Math.max(0, Math.floor(visTop - padY));
  const baseRight = Math.min(baseWidth, Math.ceil(visRight + padX));
  const baseBottom = Math.min(baseHeight, Math.ceil(visBottom + padY));

  const baseW = Math.max(1, baseRight - baseX);
  const baseH = Math.max(1, baseBottom - baseY);

  // Clamp backing canvas size so we never blow up memory on huge screens or extreme zoom
  const maxSafeMultiplier = Math.min(
    effectivePixelRatio,
    maxCanvasDim / baseW,
    maxCanvasDim / baseH
  );

  if (maxSafeMultiplier <= 1.08) {
    return null;
  }

  const canvasWidth = Math.max(1, Math.round(baseW * maxSafeMultiplier));
  const canvasHeight = Math.max(1, Math.round(baseH * maxSafeMultiplier));
  const targetPdfScale = basePdfScale * (canvasWidth / baseW);

  return {
    baseX,
    baseY,
    baseW,
    baseH,
    normX: baseX / baseWidth,
    normY: baseY / baseHeight,
    normW: baseW / baseWidth,
    normH: baseH / baseHeight,
    targetPdfScale,
    canvasWidth,
    canvasHeight,
  };
}

/**
 * Returns true whenever an existing HD ROI tile intersects the visible viewport,
 * keeping rendered Hi-DPI pixels visible during fast panning instead of snapping back to blurry base raster.
 */
export function doesRoiOverlapViewport(
  tile: { baseX: number; baseY: number; baseW: number; baseH: number },
  visLeft: number,
  visTop: number,
  visRight: number,
  visBottom: number
): boolean {
  if (tile.baseW <= 0 || tile.baseH <= 0) return false;
  return (
    visRight > tile.baseX + 0.5 &&
    visLeft < tile.baseX + tile.baseW - 0.5 &&
    visBottom > tile.baseY + 0.5 &&
    visTop < tile.baseY + tile.baseH - 0.5
  );
}

/**
 * Returns true if an existing HD ROI tile still covers the entire visible viewport
 * (accounting for page edge clamping) at matching scale.
 */
export function isRoiMarginSufficient(
  tile: { baseX: number; baseY: number; baseW: number; baseH: number; pdfScale: number },
  visLeft: number,
  visTop: number,
  visRight: number,
  visBottom: number,
  targetPdfScale: number
): boolean {
  const coversViewport =
    visLeft >= tile.baseX - 1 &&
    visTop >= tile.baseY - 1 &&
    visRight <= tile.baseX + tile.baseW + 1 &&
    visBottom <= tile.baseY + tile.baseH + 1;
  if (!coversViewport) return false;
  return Math.abs(tile.pdfScale - targetPdfScale) / Math.max(1e-6, targetPdfScale) < 0.22;
}

export interface AdaptiveCanvasProfile {
  isMobileProfile: boolean;
  pageCacheSize: number;
  baseMaxDim: number;
  roiMaxDim: number;
  maxWebGlDpr: number;
  minLineWidthBoost: number;
}

/**
 * Computes safe GPU framebuffer, raster canvas, and LRU cache budgets so Android phones
 * and low-memory devices get crisp rendering without thermal throttling or OOM crashes.
 */
export function getAdaptiveCanvasProfile(params: {
  viewportWidth: number;
  viewportHeight?: number;
  devicePixelRatio?: number;
  deviceMemoryGb?: number;
  isCoarsePointer?: boolean;
}): AdaptiveCanvasProfile {
  const {
    viewportWidth,
    devicePixelRatio = 1,
    deviceMemoryGb,
    isCoarsePointer = false,
  } = params;

  const lowMemory = typeof deviceMemoryGb === 'number' && deviceMemoryGb > 0 && deviceMemoryGb <= 4;
  const compactScreen = viewportWidth > 0 && viewportWidth < 768;
  const touchTablet = isCoarsePointer && viewportWidth > 0 && viewportWidth < 1024;
  const isMobileProfile = lowMemory || compactScreen || touchTablet;

  if (isMobileProfile) {
    return {
      isMobileProfile: true,
      pageCacheSize: lowMemory ? 2 : 3,
      baseMaxDim: lowMemory ? 1440 : 1680,
      roiMaxDim: lowMemory ? 2048 : 2560,
      maxWebGlDpr: devicePixelRatio >= 2.5 ? 2.0 : Math.max(1, Math.min(2.0, devicePixelRatio)),
      minLineWidthBoost: devicePixelRatio >= 2 ? 1.18 : 1.08,
    };
  }

  return {
    isMobileProfile: false,
    pageCacheSize: 8,
    baseMaxDim: 2400,
    roiMaxDim: 3072,
    maxWebGlDpr: Math.max(1, Math.min(2.5, devicePixelRatio || 1)),
    minLineWidthBoost: 1.0,
  };
}

export interface HdTileBounds {
  pageIndex: number;
  baseX: number;
  baseY: number;
  baseW: number;
  baseH: number;
  pdfScale: number;
}

/**
 * Inserts or promotes a rendered overscan ROI tile in an MRU-ordered cache (newest at tail),
 * evicting near-identical overlapping rectangles on the same page so stale zoom levels don't pile up
 * while keeping adjacent panned regions cached for instant 0ms back-panning.
 */
export function mergeHdTileCache<T extends HdTileBounds>(
  existing: readonly T[],
  nextTile: T,
  maxTiles = 6
): T[] {
  const limit = Math.max(1, maxTiles);
  const filtered: T[] = [];
  for (let i = 0; i < existing.length; i++) {
    const t = existing[i];
    if (t === nextTile) continue;
    const isNearDuplicateRect =
      t.pageIndex === nextTile.pageIndex &&
      Math.abs(t.baseX - nextTile.baseX) < 12 &&
      Math.abs(t.baseY - nextTile.baseY) < 12 &&
      Math.abs(t.baseW - nextTile.baseW) < 24 &&
      Math.abs(t.baseH - nextTile.baseH) < 24;
    if (!isNearDuplicateRect) {
      filtered.push(t);
    }
  }
  filtered.push(nextTile);
  if (filtered.length > limit) {
    return filtered.slice(filtered.length - limit);
  }
  return filtered;
}

/**
 * Searches the multi-tile LRU cache (most-recent first) for an already-rendered tile
 * whose margins fully cover the visible viewport at a matching PDF scale.
 */
export function findCoveringHdTileInCache<T extends HdTileBounds>(
  cache: readonly T[],
  pageIndex: number,
  visLeft: number,
  visTop: number,
  visRight: number,
  visBottom: number,
  targetPdfScale: number
): T | null {
  for (let i = cache.length - 1; i >= 0; i--) {
    const tile = cache[i];
    if (
      tile.pageIndex === pageIndex &&
      isRoiMarginSufficient(tile, visLeft, visTop, visRight, visBottom, targetPdfScale)
    ) {
      return tile;
    }
  }
  return null;
}

/**
 * Returns all cached tiles on the active page intersecting the viewport, sorted bottom-to-top
 * so fallback/stale-scale tiles sit underneath and freshest/closest-scale tiles sit cleanly on top.
 */
export function pickVisibleHdTiles<T extends HdTileBounds>(
  cache: readonly T[],
  pageIndex: number,
  visLeft: number,
  visTop: number,
  visRight: number,
  visBottom: number,
  targetPdfScale?: number
): T[] {
  const indexed: Array<{ tile: T; order: number; scaleDiff: number }> = [];
  for (let i = 0; i < cache.length; i++) {
    const tile = cache[i];
    if (
      tile.pageIndex === pageIndex &&
      doesRoiOverlapViewport(tile, visLeft, visTop, visRight, visBottom)
    ) {
      const scaleDiff =
        typeof targetPdfScale === 'number' && targetPdfScale > 0
          ? Math.abs(tile.pdfScale - targetPdfScale) / targetPdfScale
          : 0;
      indexed.push({ tile, order: i, scaleDiff });
    }
  }

  if (indexed.length <= 1) {
    return indexed.map((item) => item.tile);
  }

  indexed.sort((a, b) => {
    const aNearMatch = a.scaleDiff < 0.22 ? 1 : 0;
    const bNearMatch = b.scaleDiff < 0.22 ? 1 : 0;
    if (aNearMatch !== bNearMatch) {
      return aNearMatch - bNearMatch; // near-matching scale drawn later (on top)
    }
    if (aNearMatch === 0 && Math.abs(a.scaleDiff - b.scaleDiff) > 0.05) {
      return b.scaleDiff - a.scaleDiff; // closer fallback scale on top
    }
    return a.order - b.order; // newer MRU tile on top
  });

  return indexed.map((item) => item.tile);
}

/**
 * Dynamically lowers WebGL backing DPR during active mobile touch gestures on dense scenes
 * to preserve smooth 60fps pan/pinch motion, then restores full Hi-DPI sharpness at rest.
 */
export function computeInteractiveWebGlDpr(params: {
  deviceDpr: number;
  maxDpr: number;
  isMobileProfile: boolean;
  interacting: boolean;
  visibleSegCount: number;
}): number {
  const baseDpr = Math.max(1, Math.min(params.maxDpr, params.deviceDpr || 1));
  if (!params.isMobileProfile || !params.interacting) {
    return baseDpr;
  }
  if (params.visibleSegCount >= 25_000) {
    return Math.min(baseDpr, 1.0);
  }
  if (params.visibleSegCount >= 6_000) {
    return Math.min(baseDpr, 1.25);
  }
  return Math.min(baseDpr, 1.5);
}

/**
 * Uses fast native `gl.LINES` overview path during active mobile interaction on dense drawings
 * or zoomed-out software rasterization when dashed linetypes are not active.
 */
export function shouldUseFastOverviewLines(params: {
  segmentCount: number;
  visibleSegCount: number;
  zoom: number;
  lineWidth: number;
  isSoftwareRenderer: boolean;
  hasActiveDashes: boolean;
  interacting: boolean;
  isMobileProfile: boolean;
  fastOverview?: boolean;
}): boolean {
  if (params.fastOverview && params.visibleSegCount >= 40_000) {
    return true;
  }
  if (params.isMobileProfile && params.interacting && params.visibleSegCount >= 18_000) {
    return true;
  }
  if (
    params.isSoftwareRenderer &&
    params.zoom < 1.35 &&
    params.visibleSegCount >= 35_000
  ) {
    return true;
  }
  if (params.hasActiveDashes || params.lineWidth > 1.6) return false;
  if (
    params.isMobileProfile &&
    params.zoom <= 1.25 &&
    params.visibleSegCount >= 120_000
  ) {
    return true;
  }
  return false;
}

