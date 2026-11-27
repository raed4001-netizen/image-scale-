import {
  AppLanguage,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';

export const UNIT_TO_METERS: Record<MeasurementUnit, number> = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  in: 0.0254,
  ft: 0.3048,
};

export function convertLength(
  value: number,
  fromUnit: MeasurementUnit,
  toUnit: MeasurementUnit
): number {
  if (fromUnit === toUnit) return value;
  const meters = value * UNIT_TO_METERS[fromUnit];
  return meters / UNIT_TO_METERS[toUnit];
}

export function convertArea(
  valueSq: number,
  fromUnit: MeasurementUnit,
  toUnit: MeasurementUnit
): number {
  if (fromUnit === toUnit) return valueSq;
  const factor = UNIT_TO_METERS[fromUnit] / UNIT_TO_METERS[toUnit];
  return valueSq * factor * factor;
}

/**
 * Computes isotropic normalized distance (scaled by aspectRatio = width / height)
 * so distances are invariant under page re-rendering at different DPIs.
 * Specifically: isotropic unit 1.0 == full page height.
 */
export function isotropicDistance(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  aspectRatio: number
): number {
  const dx = (p2.x - p1.x) * aspectRatio;
  const dy = p2.y - p1.y;
  return Math.hypot(dx, dy);
}

export function pixelDistance(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  pageWidthPx: number,
  pageHeightPx: number
): number {
  const dx = (p2.x - p1.x) * pageWidthPx;
  const dy = (p2.y - p1.y) * pageHeightPx;
  return Math.hypot(dx, dy);
}

/**
 * Returns real units per 1.0 isotropic height unit, in `displayUnit`.
 */
export function getScaleFactorPerHeight(
  calibration: PageCalibration,
  displayUnit: MeasurementUnit
): number | null {
  const aspect = calibration.pageWidthPx / Math.max(1, calibration.pageHeightPx);
  const refIso = isotropicDistance(calibration.p1, calibration.p2, aspect);
  if (refIso <= 1e-7 || calibration.realLength <= 0) return null;
  const realInDisplay = convertLength(calibration.realLength, calibration.unit, displayUnit);
  return realInDisplay / refIso;
}

/**
 * Returns pixels (on current rendered page height) per 1 displayUnit.
 */
export function getPixelsPerDisplayUnit(
  calibration: PageCalibration,
  displayUnit: MeasurementUnit,
  currentPageHeightPx?: number
): number | null {
  const realPerHeight = getScaleFactorPerHeight(calibration, displayUnit);
  if (!realPerHeight || realPerHeight <= 0) return null;
  const heightPx = currentPageHeightPx ?? calibration.pageHeightPx;
  return heightPx / realPerHeight;
}

export function formatNumeric(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 1000) return value.toFixed(1);
  if (abs >= 100) return value.toFixed(1);
  if (abs >= 10) return value.toFixed(2);
  if (abs >= 1) return value.toFixed(2);
  return value.toFixed(3);
}

export function formatDistanceLabel(
  p1: NormalizedPoint,
  p2: NormalizedPoint,
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage
): { value: number; text: string; calibrated: boolean } {
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  if (calibration) {
    const scalePerHeight = getScaleFactorPerHeight(calibration, displayUnit);
    if (scalePerHeight !== null) {
      const iso = isotropicDistance(p1, p2, aspect);
      const val = iso * scalePerHeight;
      const unitShort = TRANSLATIONS[language].units[displayUnit].short;
      return {
        value: val,
        text: `${formatNumeric(val)} ${unitShort}`,
        calibrated: true,
      };
    }
  }
  const px = pixelDistance(p1, p2, pageWidthPx, pageHeightPx);
  return {
    value: px,
    text: `${Math.round(px)} px`,
    calibrated: false,
  };
}

export interface PolylineMetrics {
  totalValue: number;
  text: string;
  calibrated: boolean;
  labelAnchor: NormalizedPoint;
  segmentDistances: { value: number; text: string; mid: NormalizedPoint }[];
}

/**
 * Computes cumulative distance across a multi-vertex open polyline (`DISTANCE`)
 * plus individual segment lengths and an arc-length midpoint label anchor.
 */
export function computePolylineMetrics(
  points: NormalizedPoint[],
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage
): PolylineMetrics {
  if (points.length < 2) {
    return {
      totalValue: 0,
      text: '0',
      calibrated: Boolean(calibration),
      labelAnchor: points[0] ?? { x: 0.5, y: 0.5 },
      segmentDistances: [],
    };
  }

  let totalValue = 0;
  let allCalibrated = Boolean(calibration);
  const segLengthsIso: number[] = [];
  let totalIso = 0;
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const segmentDistances: { value: number; text: string; mid: NormalizedPoint }[] = [];

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const segLabel = formatDistanceLabel(
      a,
      b,
      pageWidthPx,
      pageHeightPx,
      calibration,
      displayUnit,
      language
    );
    if (!segLabel.calibrated) allCalibrated = false;
    totalValue += segLabel.value;
    const iso = isotropicDistance(a, b, aspect);
    segLengthsIso.push(iso);
    totalIso += iso;
    segmentDistances.push({
      value: segLabel.value,
      text: segLabel.text,
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    });
  }

  // Arc-length midpoint anchor along the polyline
  let labelAnchor: NormalizedPoint = {
    x: (points[0].x + points[points.length - 1].x) / 2,
    y: (points[0].y + points[points.length - 1].y) / 2,
  };
  if (totalIso > 1e-9) {
    const halfIso = totalIso * 0.5;
    let accum = 0;
    for (let i = 0; i < segLengthsIso.length; i++) {
      const segIso = segLengthsIso[i];
      if (accum + segIso >= halfIso && segIso > 1e-9) {
        const t = (halfIso - accum) / segIso;
        const a = points[i];
        const b = points[i + 1];
        labelAnchor = {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        };
        break;
      }
      accum += segIso;
    }
  }

  const text = allCalibrated
    ? `${formatNumeric(totalValue)} ${TRANSLATIONS[language].units[displayUnit].short}`
    : `${Math.round(totalValue)} px`;

  return {
    totalValue,
    text,
    calibrated: allCalibrated,
    labelAnchor,
    segmentDistances,
  };
}

/**
 * Angle at vertex (points[1]) between rays vertex->p1 and vertex->p2 in degrees [0..180].
 */
export function computeAngleDegrees(
  p1: NormalizedPoint,
  vertex: NormalizedPoint,
  p2: NormalizedPoint,
  aspectRatio: number
): number {
  const v1x = (p1.x - vertex.x) * aspectRatio;
  const v1y = p1.y - vertex.y;
  const v2x = (p2.x - vertex.x) * aspectRatio;
  const v2y = p2.y - vertex.y;
  const a1 = Math.atan2(v1y, v1x);
  const a2 = Math.atan2(v2y, v2x);
  let diff = Math.abs(a2 - a1);
  if (diff > Math.PI) diff = 2 * Math.PI - diff;
  return (diff * 180) / Math.PI;
}

/**
 * Shoelace area and perimeter of a closed polygon in normalized coordinates.
 */
export function computePolygonMetrics(
  points: NormalizedPoint[],
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage
): {
  areaValue: number;
  perimeterValue: number;
  areaText: string;
  perimeterText: string;
  centroid: NormalizedPoint;
  calibrated: boolean;
} {
  if (points.length < 3) {
    return {
      areaValue: 0,
      perimeterValue: 0,
      areaText: '0',
      perimeterText: '0',
      centroid: points[0] ?? { x: 0.5, y: 0.5 },
      calibrated: Boolean(calibration),
    };
  }

  const aspect = pageWidthPx / Math.max(1, pageHeightPx);

  // Shoelace in isotropic space
  let doubleAreaIso = 0;
  let perimeterIso = 0;
  let cx = 0;
  let cy = 0;

  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const ax = a.x * aspect;
    const ay = a.y;
    const bx = b.x * aspect;
    const by = b.y;
    doubleAreaIso += ax * by - bx * ay;
    perimeterIso += Math.hypot(bx - ax, by - ay);
    cx += a.x;
    cy += a.y;
  }

  const areaIso = Math.abs(doubleAreaIso) / 2;
  const centroid = { x: cx / points.length, y: cy / points.length };

  if (calibration) {
    const scalePerHeight = getScaleFactorPerHeight(calibration, displayUnit);
    if (scalePerHeight !== null) {
      const areaReal = areaIso * scalePerHeight * scalePerHeight;
      const perimeterReal = perimeterIso * scalePerHeight;
      const areaUnit = TRANSLATIONS[language].areaUnits[displayUnit];
      const lenUnit = TRANSLATIONS[language].units[displayUnit].short;
      return {
        areaValue: areaReal,
        perimeterValue: perimeterReal,
        areaText: `${formatNumeric(areaReal)} ${areaUnit}`,
        perimeterText: `${formatNumeric(perimeterReal)} ${lenUnit}`,
        centroid,
        calibrated: true,
      };
    }
  }

  const areaPx = areaIso * pageHeightPx * pageHeightPx;
  const perimeterPx = perimeterIso * pageHeightPx;
  return {
    areaValue: areaPx,
    perimeterValue: perimeterPx,
    areaText: `${Math.round(areaPx).toLocaleString()} px²`,
    perimeterText: `${Math.round(perimeterPx)} px`,
    centroid,
    calibrated: false,
  };
}

export function pointToSegmentDistancePx(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function isPointInPolygonNorm(pt: NormalizedPoint, polygon: NormalizedPoint[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export interface HitTarget {
  kind: 'CALIBRATION_HANDLE' | 'CALIBRATION_BODY' | 'MEASUREMENT_HANDLE' | 'MEASUREMENT_BODY';
  itemId: string;
  pointIndex?: number;
}

export function findHitTarget(
  normPt: NormalizedPoint,
  pageWidthScreenPx: number,
  pageHeightScreenPx: number,
  calibration: PageCalibration | undefined,
  measurements: MeasurementItem[],
  tolerancePx = 14
): HitTarget | null {
  const sx = normPt.x * pageWidthScreenPx;
  const sy = normPt.y * pageHeightScreenPx;

  // 1. Check measurement handles first (top-most first)
  for (let mIdx = measurements.length - 1; mIdx >= 0; mIdx--) {
    const item = measurements[mIdx];
    for (let pIdx = 0; pIdx < item.points.length; pIdx++) {
      const p = item.points[pIdx];
      const dist = Math.hypot(sx - p.x * pageWidthScreenPx, sy - p.y * pageHeightScreenPx);
      if (dist <= tolerancePx) {
        return { kind: 'MEASUREMENT_HANDLE', itemId: item.id, pointIndex: pIdx };
      }
    }
  }

  // 2. Check calibration handles
  if (calibration) {
    const d1 = Math.hypot(
      sx - calibration.p1.x * pageWidthScreenPx,
      sy - calibration.p1.y * pageHeightScreenPx
    );
    if (d1 <= tolerancePx) {
      return { kind: 'CALIBRATION_HANDLE', itemId: calibration.id, pointIndex: 0 };
    }
    const d2 = Math.hypot(
      sx - calibration.p2.x * pageWidthScreenPx,
      sy - calibration.p2.y * pageHeightScreenPx
    );
    if (d2 <= tolerancePx) {
      return { kind: 'CALIBRATION_HANDLE', itemId: calibration.id, pointIndex: 1 };
    }
  }

  // 3. Check measurement bodies
  for (let mIdx = measurements.length - 1; mIdx >= 0; mIdx--) {
    const item = measurements[mIdx];
    if (item.type === 'DISTANCE' && item.points.length >= 2) {
      for (let i = 0; i < item.points.length - 1; i++) {
        const d = pointToSegmentDistancePx(
          sx,
          sy,
          item.points[i].x * pageWidthScreenPx,
          item.points[i].y * pageHeightScreenPx,
          item.points[i + 1].x * pageWidthScreenPx,
          item.points[i + 1].y * pageHeightScreenPx
        );
        if (d <= tolerancePx) {
          return { kind: 'MEASUREMENT_BODY', itemId: item.id };
        }
      }
    } else if (item.type === 'ANGLE' && item.points.length >= 3) {
      const d1 = pointToSegmentDistancePx(
        sx,
        sy,
        item.points[0].x * pageWidthScreenPx,
        item.points[0].y * pageHeightScreenPx,
        item.points[1].x * pageWidthScreenPx,
        item.points[1].y * pageHeightScreenPx
      );
      const d2 = pointToSegmentDistancePx(
        sx,
        sy,
        item.points[1].x * pageWidthScreenPx,
        item.points[1].y * pageHeightScreenPx,
        item.points[2].x * pageWidthScreenPx,
        item.points[2].y * pageHeightScreenPx
      );
      if (Math.min(d1, d2) <= tolerancePx) {
        return { kind: 'MEASUREMENT_BODY', itemId: item.id };
      }
    } else if (item.type === 'AREA' && item.points.length >= 3) {
      if (isPointInPolygonNorm(normPt, item.points)) {
        return { kind: 'MEASUREMENT_BODY', itemId: item.id };
      }
      for (let i = 0; i < item.points.length; i++) {
        const a = item.points[i];
        const b = item.points[(i + 1) % item.points.length];
        const d = pointToSegmentDistancePx(
          sx,
          sy,
          a.x * pageWidthScreenPx,
          a.y * pageHeightScreenPx,
          b.x * pageWidthScreenPx,
          b.y * pageHeightScreenPx
        );
        if (d <= tolerancePx) {
          return { kind: 'MEASUREMENT_BODY', itemId: item.id };
        }
      }
    } else if (item.type === 'NOTE' && item.points.length >= 1) {
      const p = item.points[0];
      const d = Math.hypot(sx - p.x * pageWidthScreenPx, sy - p.y * pageHeightScreenPx);
      if (d <= 28) {
        return { kind: 'MEASUREMENT_BODY', itemId: item.id };
      }
    }
  }

  // 4. Check calibration reference line body
  if (calibration) {
    const dCal = pointToSegmentDistancePx(
      sx,
      sy,
      calibration.p1.x * pageWidthScreenPx,
      calibration.p1.y * pageHeightScreenPx,
      calibration.p2.x * pageWidthScreenPx,
      calibration.p2.y * pageHeightScreenPx
    );
    if (dCal <= tolerancePx) {
      return { kind: 'CALIBRATION_BODY', itemId: calibration.id };
    }
  }

  return null;
}

export interface ViewportNormBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function computeViewportNormBounds(
  panX: number,
  panY: number,
  zoom: number,
  viewportWidth: number,
  viewportHeight: number,
  pageWidth: number,
  pageHeight: number,
  marginPx = 48
): ViewportNormBounds {
  const wPx = Math.max(1, pageWidth * zoom);
  const hPx = Math.max(1, pageHeight * zoom);
  return {
    minX: (-panX - marginPx) / wPx,
    maxX: (viewportWidth - panX + marginPx) / wPx,
    minY: (-panY - marginPx) / hPx,
    maxY: (viewportHeight - panY + marginPx) / hPx,
  };
}

export function getMeasurementNormBounds(
  points: NormalizedPoint[]
): ViewportNormBounds | null {
  if (!points || points.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  if (!Number.isFinite(minX)) return null;
  return { minX, minY, maxX, maxY };
}

export interface VisibleBulkLabelSelection {
  visibleItemIds: Set<string>;
  detailIds: Set<string>;
  compactLabelIds: Set<string>;
}

/**
 * Selects which measurements should render geometry, full detail callouts, or compact value pills
 * within the current viewport so large bulk takeoffs (hundreds/thousands of ducts) remain both
 * fast (viewport-culled + bounded SVG labels) and readable (collision-suppressed pills as you zoom).
 */
export function selectVisibleBulkMeasurementIds(
  measurements: MeasurementItem[],
  viewportBounds: ViewportNormBounds,
  pageWidthPx: number,
  pageHeightPx: number,
  zoom: number,
  options?: {
    selectedId?: string | null;
    hoveredId?: string | null;
    showLabels?: boolean;
    maxLabels?: number;
    minScreenSpanPx?: number;
    cellWidthPx?: number;
    cellHeightPx?: number;
  }
): VisibleBulkLabelSelection {
  const visibleItemIds = new Set<string>();
  const detailIds = new Set<string>();
  const compactLabelIds = new Set<string>();

  const selectedId = options?.selectedId ?? null;
  const hoveredId = options?.hoveredId ?? null;
  const showLabels = options?.showLabels ?? true;
  const isSmallBatch = measurements.length <= 60;
  const maxLabels = options?.maxLabels ?? 160;
  const minScreenSpanPx = options?.minScreenSpanPx ?? 18;
  const cellW = Math.max(24, options?.cellWidthPx ?? 76);
  const cellH = Math.max(16, options?.cellHeightPx ?? 24);

  const scaleX = Math.max(1, pageWidthPx * zoom);
  const scaleY = Math.max(1, pageHeightPx * zoom);

  interface Candidate {
    id: string;
    spanPx: number;
    anchorScreenX: number;
    anchorScreenY: number;
  }
  const candidates: Candidate[] = [];

  for (let i = 0; i < measurements.length; i++) {
    const item = measurements[i];
    const isPriority = item.id === selectedId || item.id === hoveredId;
    const b = getMeasurementNormBounds(item.points);
    if (!b) continue;

    const intersects =
      b.maxX >= viewportBounds.minX &&
      b.minX <= viewportBounds.maxX &&
      b.maxY >= viewportBounds.minY &&
      b.minY <= viewportBounds.maxY;

    if (intersects || isPriority) {
      visibleItemIds.add(item.id);
    } else {
      continue;
    }

    if (isPriority) {
      detailIds.add(item.id);
      continue;
    }

    if (!showLabels) {
      continue;
    }

    if (isSmallBatch) {
      detailIds.add(item.id);
      continue;
    }

    const spanPx =
      item.type === 'NOTE'
        ? Math.max(minScreenSpanPx, 40)
        : Math.hypot((b.maxX - b.minX) * scaleX, (b.maxY - b.minY) * scaleY);
    if (spanPx < minScreenSpanPx) continue;

    const anchorNormX = (b.minX + b.maxX) * 0.5;
    const anchorNormY = (b.minY + b.maxY) * 0.5;
    candidates.push({
      id: item.id,
      spanPx,
      anchorScreenX: anchorNormX * scaleX,
      anchorScreenY: anchorNormY * scaleY,
    });
  }

  if (showLabels && !isSmallBatch && candidates.length > 0 && maxLabels > 0) {
    candidates.sort((a, b) => b.spanPx - a.spanPx);
    const occupiedCells = new Set<string>();
    for (let i = 0; i < candidates.length && compactLabelIds.size < maxLabels; i++) {
      const c = candidates[i];
      const gx = Math.floor(c.anchorScreenX / cellW);
      const gy = Math.floor(c.anchorScreenY / cellH);
      const cellKey = `${gx},${gy}`;
      if (occupiedCells.has(cellKey)) continue;
      occupiedCells.add(cellKey);
      compactLabelIds.add(c.id);
    }
  }

  return { visibleItemIds, detailIds, compactLabelIds };
}

export function computeMeasurementsTotals(
  measurements: MeasurementItem[],
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage
): {
  count: number;
  distanceCount: number;
  areaCount: number;
  totalLengthValue: number;
  totalLengthText: string;
  totalAreaValue: number;
  totalAreaText: string;
  calibrated: boolean;
} {
  let distanceCount = 0;
  let areaCount = 0;
  let totalLengthValue = 0;
  let totalAreaValue = 0;
  let totalLengthPx = 0;
  let totalAreaPx = 0;
  let hasCalibrated = Boolean(calibration);

  for (let i = 0; i < measurements.length; i++) {
    const m = measurements[i];
    if (m.type === 'DISTANCE' && m.points.length >= 2) {
      distanceCount++;
      const res = computePolylineMetrics(
        m.points,
        pageWidthPx,
        pageHeightPx,
        calibration,
        displayUnit,
        language
      );
      if (res.calibrated) {
        totalLengthValue += res.totalValue;
      } else {
        hasCalibrated = false;
        totalLengthPx += res.totalValue;
      }
    } else if (m.type === 'AREA' && m.points.length >= 3) {
      areaCount++;
      const res = computePolygonMetrics(
        m.points,
        pageWidthPx,
        pageHeightPx,
        calibration,
        displayUnit,
        language
      );
      if (res.calibrated) {
        totalAreaValue += res.areaValue;
      } else {
        hasCalibrated = false;
        totalAreaPx += res.areaValue;
      }
    }
  }

  const resolvedLength = hasCalibrated ? totalLengthValue : totalLengthPx;
  const resolvedArea = hasCalibrated ? totalAreaValue : totalAreaPx;
  const unitShort = TRANSLATIONS[language].units[displayUnit].short;
  const areaShort = TRANSLATIONS[language].areaUnits[displayUnit];

  return {
    count: measurements.length,
    distanceCount,
    areaCount,
    totalLengthValue: resolvedLength,
    totalLengthText: hasCalibrated
      ? `${formatNumeric(resolvedLength)} ${unitShort}`
      : `${Math.round(resolvedLength).toLocaleString()} px`,
    totalAreaValue: resolvedArea,
    totalAreaText: hasCalibrated
      ? `${formatNumeric(resolvedArea)} ${areaShort}`
      : `${Math.round(resolvedArea).toLocaleString()} px²`,
    calibrated: hasCalibrated,
  };
}

