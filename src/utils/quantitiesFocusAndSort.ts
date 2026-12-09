import type { AppLanguage, MeasurementItem, NormalizedPoint } from '../types/scalemeter';
import type { QuantitiesComputedRow } from './quantitiesDuctSummary';
import { getRowMaxDimensionMm } from './quantitiesSearchAndMatrix';

export type QuantitiesSortMode =
  | 'DEFAULT'
  | 'LENGTH_DESC'
  | 'AREA_DESC'
  | 'WEIGHT_DESC'
  | 'SIZE_DESC'
  | 'NAME_ASC'
  | 'PAGE_ASC';

export interface FocusPointsTarget {
  segIdx?: number;
  vertexIndex?: number;
}

export interface CanvasFocusInput {
  points: NormalizedPoint[];
  pageWidthPx: number;
  pageHeightPx: number;
  viewportWidth: number;
  viewportHeight: number;
  currentZoom: number;
  minZoom: number;
  maxZoom: number;
}

export interface CanvasFocusResult {
  zoom: number;
  panX: number;
  panY: number;
  centerXNorm: number;
  centerYNorm: number;
}

/**
 * Extracts exact normalized focus coordinates for a full measurement, a specific segment S(n),
 * or a specific point/fitting vertex P(n).
 */
export function getMeasurementFocusPoints(
  item: MeasurementItem,
  target?: FocusPointsTarget
): NormalizedPoint[] {
  const pts = item.points;
  if (!pts.length) return [];

  if (
    target?.vertexIndex !== undefined &&
    Number.isInteger(target.vertexIndex) &&
    target.vertexIndex >= 0 &&
    target.vertexIndex < pts.length
  ) {
    return [pts[target.vertexIndex]];
  }

  if (
    target?.segIdx !== undefined &&
    Number.isInteger(target.segIdx) &&
    target.segIdx >= 0 &&
    target.segIdx < pts.length - 1
  ) {
    return [pts[target.segIdx], pts[target.segIdx + 1]];
  }

  return pts;
}

/**
 * Computes smart camera zoom and pan to cleanly frame any measurement, segment, or point
 * inside the active canvas viewport while preserving surrounding drawing context.
 */
export function computeCanvasFocusTransform({
  points,
  pageWidthPx,
  pageHeightPx,
  viewportWidth,
  viewportHeight,
  currentZoom,
  minZoom,
  maxZoom,
}: CanvasFocusInput): CanvasFocusResult | null {
  if (!points.length || pageWidthPx <= 0 || pageHeightPx <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return null;
  }

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const centerXNorm = (minX + maxX) * 0.5;
  const centerYNorm = (minY + maxY) * 0.5;
  const cx = centerXNorm * pageWidthPx;
  const cy = centerYNorm * pageHeightPx;

  const rawSpanW = (maxX - minX) * pageWidthPx;
  const rawSpanH = (maxY - minY) * pageHeightPx;
  const isSinglePoint = points.length === 1 || (rawSpanW < 6 && rawSpanH < 6);

  const safeMinZoom = Math.max(0.05, minZoom);
  const safeMaxZoom = Math.max(safeMinZoom, maxZoom);
  const comfortableMaxZoom = Math.max(safeMinZoom, safeMaxZoom * 0.6);

  let targetZoom = Math.max(safeMinZoom, Math.min(safeMaxZoom, currentZoom));

  if (isSinglePoint) {
    // Frame tightly enough to inspect an elbow, reducer, or note clearly while retaining room context
    const detailZoom = Math.min(comfortableMaxZoom, Math.max(safeMinZoom * 2.2, 1.35));
    targetZoom = Math.max(targetZoom, detailZoom);
  } else {
    const spanW = Math.max(12, rawSpanW);
    const spanH = Math.max(12, rawSpanH);
    const curScreenW = spanW * currentZoom;
    const curScreenH = spanH * currentZoom;

    const tooSmallOnScreen =
      curScreenW < viewportWidth * 0.16 && curScreenH < viewportHeight * 0.16;
    const tooLargeForScreen =
      curScreenW > viewportWidth * 0.78 || curScreenH > viewportHeight * 0.78;

    if (tooSmallOnScreen || tooLargeForScreen) {
      const targetFillW = (viewportWidth * 0.46) / spanW;
      const targetFillH = (viewportHeight * 0.46) / spanH;
      const idealZoom = Math.min(targetFillW, targetFillH);
      targetZoom = Math.max(safeMinZoom, Math.min(comfortableMaxZoom, idealZoom));
    }
  }

  const panX = viewportWidth * 0.5 - cx * targetZoom;
  const panY = viewportHeight * 0.5 - cy * targetZoom;

  return {
    zoom: targetZoom,
    panX,
    panY,
    centerXNorm,
    centerYNorm,
  };
}

function getRowDisplayName(row: QuantitiesComputedRow): string {
  return (
    row.item.ductMeta?.mainLineName?.trim() ||
    row.item.label.trim() ||
    row.ductDetails?.mainLineDisplayName ||
    ''
  );
}

/**
 * Deterministically sorts computed Quantities rows without mutating the source array.
 */
export function sortQuantitiesRows(
  rows: QuantitiesComputedRow[],
  mode: QuantitiesSortMode,
  language: AppLanguage
): QuantitiesComputedRow[] {
  if (mode === 'DEFAULT' || rows.length <= 1) return rows;
  const copy = [...rows];
  const locale = language === 'ar' ? 'ar' : 'en';

  switch (mode) {
    case 'LENGTH_DESC':
      copy.sort((a, b) => b.lengthInUnit - a.lengthInUnit);
      break;
    case 'AREA_DESC':
      copy.sort((a, b) => {
        const aArea = a.ductDetails ? a.ductDetails.totalGiAreaSqM : a.areaInUnitSq;
        const bArea = b.ductDetails ? b.ductDetails.totalGiAreaSqM : b.areaInUnitSq;
        return bArea - aArea;
      });
      break;
    case 'WEIGHT_DESC':
      copy.sort((a, b) => {
        const aW = a.ductDetails?.totalWeightKg ?? 0;
        const bW = b.ductDetails?.totalWeightKg ?? 0;
        if (bW !== aW) return bW - aW;
        return b.lengthInUnit - a.lengthInUnit;
      });
      break;
    case 'SIZE_DESC':
      copy.sort((a, b) => {
        const aDim = getRowMaxDimensionMm(a);
        const bDim = getRowMaxDimensionMm(b);
        if (bDim !== aDim) return bDim - aDim;
        return (b.ductDetails?.totalWeightKg ?? 0) - (a.ductDetails?.totalWeightKg ?? 0);
      });
      break;
    case 'NAME_ASC':
      copy.sort((a, b) =>
        getRowDisplayName(a).localeCompare(getRowDisplayName(b), locale, {
          numeric: true,
          sensitivity: 'base',
        })
      );
      break;
    case 'PAGE_ASC':
      copy.sort((a, b) => {
        if (a.item.pageIndex !== b.item.pageIndex) {
          return a.item.pageIndex - b.item.pageIndex;
        }
        return a.item.createdAt - b.item.createdAt;
      });
      break;
  }

  return copy;
}

