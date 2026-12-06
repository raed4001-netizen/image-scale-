import {
  CadAutoScaleInfo,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
} from '../../types/scalemeter';

export const PDF_SCALE_RATIOS = [10, 20, 25, 50, 75, 100, 150, 200, 250, 500];

/**
 * Projects a source PageCalibration proportionally onto a target page with possibly
 * different dimensions or aspect ratio so the true pixels-per-real-unit density stays
 * identical across heterogeneous sheets while keeping both reference endpoints inside [0.04..0.96].
 */
export function scaleCalibrationForPage(
  sourceCal: PageCalibration,
  targetPageIndex: number,
  targetWidthPx: number,
  targetHeightPx: number,
  projectId: string = sourceCal.projectId,
  now: number = Date.now()
): PageCalibration {
  const safeTargetW = Math.max(1, targetWidthPx);
  const safeTargetH = Math.max(1, targetHeightPx);
  const safeSourceW = Math.max(1, sourceCal.pageWidthPx);
  const safeSourceH = Math.max(1, sourceCal.pageHeightPx);

  if (
    Math.abs(safeTargetW - safeSourceW) < 0.5 &&
    Math.abs(safeTargetH - safeSourceH) < 0.5
  ) {
    return {
      ...sourceCal,
      id: `${projectId}:${targetPageIndex}`,
      projectId,
      pageIndex: targetPageIndex,
      pageWidthPx: safeTargetW,
      pageHeightPx: safeTargetH,
      updatedAt: now,
      pendingReconcile: false,
    };
  }

  const dxPx = (sourceCal.p2.x - sourceCal.p1.x) * safeSourceW;
  const dyPx = (sourceCal.p2.y - sourceCal.p1.y) * safeSourceH;

  const midNormX = Math.max(0.08, Math.min(0.92, (sourceCal.p1.x + sourceCal.p2.x) * 0.5));
  const midNormY = Math.max(0.08, Math.min(0.92, (sourceCal.p1.y + sourceCal.p2.y) * 0.5));
  const midPxX = midNormX * safeTargetW;
  const midPxY = midNormY * safeTargetH;

  const halfDxPx = dxPx * 0.5;
  const halfDyPx = dyPx * 0.5;

  const marginX = safeTargetW * 0.04;
  const marginY = safeTargetH * 0.04;
  const availHalfX = Math.max(1, Math.min(midPxX - marginX, safeTargetW - marginX - midPxX));
  const availHalfY = Math.max(1, Math.min(midPxY - marginY, safeTargetH - marginY - midPxY));

  let scaleFactor = 1;
  if (Math.abs(halfDxPx) > 1e-3 && Math.abs(halfDxPx) > availHalfX) {
    scaleFactor = Math.min(scaleFactor, availHalfX / Math.abs(halfDxPx));
  }
  if (Math.abs(halfDyPx) > 1e-3 && Math.abs(halfDyPx) > availHalfY) {
    scaleFactor = Math.min(scaleFactor, availHalfY / Math.abs(halfDyPx));
  }
  scaleFactor = Math.max(1e-4, scaleFactor);

  const scaledHalfDxPx = halfDxPx * scaleFactor;
  const scaledHalfDyPx = halfDyPx * scaleFactor;

  const p1: NormalizedPoint = {
    x: Math.max(0.02, Math.min(0.98, (midPxX - scaledHalfDxPx) / safeTargetW)),
    y: Math.max(0.02, Math.min(0.98, (midPxY - scaledHalfDyPx) / safeTargetH)),
  };
  const p2: NormalizedPoint = {
    x: Math.max(0.02, Math.min(0.98, (midPxX + scaledHalfDxPx) / safeTargetW)),
    y: Math.max(0.02, Math.min(0.98, (midPxY + scaledHalfDyPx) / safeTargetH)),
  };

  return {
    ...sourceCal,
    id: `${projectId}:${targetPageIndex}`,
    projectId,
    pageIndex: targetPageIndex,
    p1,
    p2,
    realLength: Number((sourceCal.realLength * scaleFactor).toFixed(4)),
    pageWidthPx: safeTargetW,
    pageHeightPx: safeTargetH,
    updatedAt: now,
    pendingReconcile: false,
  };
}

/**
 * Reconciles a pending calibration copied across pages when an uncached sheet finishes rendering.
 * Returns null if the calibration is already reconciled.
 */
export function reconcilePendingPageCalibration(
  cal: PageCalibration | undefined,
  actualWidthPx: number,
  actualHeightPx: number,
  now: number = Date.now()
): PageCalibration | null {
  if (!cal || !cal.pendingReconcile) return null;
  return scaleCalibrationForPage(
    cal,
    cal.pageIndex,
    actualWidthPx,
    actualHeightPx,
    cal.projectId,
    now
  );
}

/**
 * Builds calibration records across one or all pages, projecting immediately for cached
 * pages and flagging uncached pages with `pendingReconcile: true`.
 */
export function buildAppliedCalibrationsForPages(params: {
  prevCalibrations: Record<number, PageCalibration | undefined>;
  projectId: string;
  sourcePageIndex: number;
  sourcePageWidthPx: number;
  sourcePageHeightPx: number;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  realLength: number;
  unit: MeasurementUnit;
  pageCount: number;
  applyAll: boolean;
  cadAutoApplied?: boolean;
  getCachedPageDims?: (pageIndex: number) => { width: number; height: number } | undefined;
  now?: number;
}): { nextCalibrations: Record<number, PageCalibration | undefined>; indices: number[] } {
  const {
    prevCalibrations,
    projectId,
    sourcePageIndex,
    sourcePageWidthPx,
    sourcePageHeightPx,
    p1,
    p2,
    realLength,
    unit,
    pageCount,
    applyAll,
    cadAutoApplied = false,
    getCachedPageDims,
    now = Date.now(),
  } = params;

  const baseCal: PageCalibration = {
    id: `${projectId}:${sourcePageIndex}`,
    projectId,
    pageIndex: sourcePageIndex,
    p1,
    p2,
    realLength,
    unit,
    pageWidthPx: sourcePageWidthPx,
    pageHeightPx: sourcePageHeightPx,
    updatedAt: now,
    cadAutoApplied,
    pendingReconcile: false,
  };

  const next = { ...prevCalibrations };
  const indices =
    applyAll && pageCount > 1
      ? Array.from({ length: pageCount }, (_, i) => i)
      : [sourcePageIndex];

  for (const idx of indices) {
    if (idx === sourcePageIndex) {
      next[idx] = baseCal;
      continue;
    }
    const cachedDims = getCachedPageDims?.(idx);
    if (cachedDims && cachedDims.width > 0 && cachedDims.height > 0) {
      next[idx] = scaleCalibrationForPage(
        baseCal,
        idx,
        cachedDims.width,
        cachedDims.height,
        projectId,
        now
      );
    } else {
      next[idx] = {
        ...baseCal,
        id: `${projectId}:${idx}`,
        pageIndex: idx,
        pendingReconcile: true,
      };
    }
  }

  return { nextCalibrations: next, indices };
}

export function buildCadAutoScaleCalibration(params: {
  projectId: string;
  pageIndex: number;
  pageWidthPx: number;
  pageHeightPx: number;
  cadAutoScale: CadAutoScaleInfo;
  focusBounds?: NormalizedRect | null;
  now?: number;
}): PageCalibration {
  const {
    projectId,
    pageIndex,
    pageWidthPx,
    pageHeightPx,
    cadAutoScale,
    focusBounds,
    now = Date.now(),
  } = params;
  const p1: NormalizedPoint = focusBounds
    ? { x: focusBounds.x + focusBounds.w * 0.12, y: Math.min(0.98, focusBounds.y + focusBounds.h * 0.9) }
    : { x: 0.1, y: 0.9 };
  const p2: NormalizedPoint = focusBounds
    ? { x: focusBounds.x + focusBounds.w * 0.88, y: Math.min(0.98, focusBounds.y + focusBounds.h * 0.9) }
    : { x: 0.9, y: 0.9 };
  const normSpanX = Math.max(1e-4, p2.x - p1.x);
  const spanReal = Number((cadAutoScale.realLength * normSpanX).toFixed(4));
  return {
    id: `${projectId}:${pageIndex}`,
    projectId,
    pageIndex,
    p1,
    p2,
    realLength: spanReal,
    unit: cadAutoScale.unit,
    pageWidthPx,
    pageHeightPx,
    updatedAt: now,
    cadAutoApplied: true,
    pendingReconcile: false,
  };
}

/**
 * Updates `cadAutoScaleDismissedPages` across Undo/Redo transitions so undoing a DWG
 * calibration returns the page to uncalibrated instead of immediately re-triggering auto-scale.
 */
export function reconcileCadAutoScaleDismissedSet(
  prevCalibrations: Record<number, PageCalibration | undefined>,
  nextCalibrations: Record<number, PageCalibration | undefined>,
  dismissedPages: Set<number>
): void {
  const allKeys = new Set<number>([
    ...Object.keys(prevCalibrations).map(Number),
    ...Object.keys(nextCalibrations).map(Number),
  ]);
  for (const idx of allKeys) {
    if (!Number.isFinite(idx)) continue;
    const hadBefore = Boolean(prevCalibrations[idx]);
    const hasAfter = Boolean(nextCalibrations[idx]);
    if (hadBefore && !hasAfter) {
      dismissedPages.add(idx);
    } else if (!hadBefore && hasAfter) {
      dismissedPages.delete(idx);
    }
  }
}
