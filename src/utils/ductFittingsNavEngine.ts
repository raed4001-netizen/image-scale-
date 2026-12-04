import {
  AppLanguage,
  DuctVertexFittingType,
  HvacSystemCategory,
  MeasurementItem,
  NormalizedPoint,
} from '../types/scalemeter';
import type { DuctDimUnit } from './hvacFittingAutoNameInfo';
import type { MergedFittingOrderRow, OrderFittingKind } from './hvacProcurementOrder';
import { getDuctFittingEventShortLabel } from './smartDuctPathEngine';

export type DuctFittingNavCategory =
  | 'ALL'
  | 'ELBOW'
  | 'OFFSET_REDUCER'
  | 'TEE_BRANCH'
  | 'DAMPER_TERM'
  | 'CAP_SYMBOL';

export const DUCT_FITTING_NAV_CATEGORIES: readonly DuctFittingNavCategory[] = [
  'ALL',
  'ELBOW',
  'OFFSET_REDUCER',
  'TEE_BRANCH',
  'DAMPER_TERM',
  'CAP_SYMBOL',
];

export interface FittingCategoryCountSummary {
  rowCount: number;
  qtyTotal: number;
}

export interface DrawnRunFittingNavItem {
  id: string;
  runId: string;
  runLabel: string;
  system: HvacSystemCategory;
  sourceKind: 'POINT' | 'SEGMENT';
  vertexIndex?: number;
  segmentIndex?: number;
  fittingType: DuctVertexFittingType | 'REDUCER' | 'OFFSET';
  navCategory: Exclude<DuctFittingNavCategory, 'ALL'>;
  title: string;
  detail: string;
  sizeText: string;
  point: NormalizedPoint;
  measurementItem: MeasurementItem;
}

export function classifyFittingNavCategory(
  kind: OrderFittingKind | DuctVertexFittingType | string
): Exclude<DuctFittingNavCategory, 'ALL'> {
  switch (kind) {
    case 'ELBOW_90':
    case 'ELBOW_60':
    case 'ELBOW_45':
    case 'ELBOW_30':
    case 'ELBOW_ARC':
    case 'RISER_ELBOW':
      return 'ELBOW';
    case 'OFFSET':
    case 'REDUCER':
      return 'OFFSET_REDUCER';
    case 'TEE':
    case 'TEE_CONNECTION':
    case 'FLEX_CONN':
      return 'TEE_BRANCH';
    case 'DAMPER':
    case 'DIFFUSER':
    case 'VAV_EQUIPMENT':
      return 'DAMPER_TERM';
    case 'END_CAP':
    case 'CUSTOM_SYMBOL':
    default:
      return 'CAP_SYMBOL';
  }
}

export function countFittingsByNavCategory(
  rows: readonly MergedFittingOrderRow[]
): Record<DuctFittingNavCategory, FittingCategoryCountSummary> {
  const counts: Record<DuctFittingNavCategory, FittingCategoryCountSummary> = {
    ALL: { rowCount: 0, qtyTotal: 0 },
    ELBOW: { rowCount: 0, qtyTotal: 0 },
    OFFSET_REDUCER: { rowCount: 0, qtyTotal: 0 },
    TEE_BRANCH: { rowCount: 0, qtyTotal: 0 },
    DAMPER_TERM: { rowCount: 0, qtyTotal: 0 },
    CAP_SYMBOL: { rowCount: 0, qtyTotal: 0 },
  };

  for (const r of rows) {
    const qty = Math.max(0, r.finalCount);
    counts.ALL.rowCount += 1;
    counts.ALL.qtyTotal += qty;
    const cat = classifyFittingNavCategory(r.kind);
    counts[cat].rowCount += 1;
    counts[cat].qtyTotal += qty;
  }

  return counts;
}

export function filterFittingOrderRows(
  rows: readonly MergedFittingOrderRow[],
  category: DuctFittingNavCategory,
  query: string,
  getSystemLabel?: (sys: HvacSystemCategory) => string
): MergedFittingOrderRow[] {
  const q = query.trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];

  return rows.filter((row) => {
    if (category !== 'ALL' && classifyFittingNavCategory(row.kind) !== category) {
      return false;
    }
    if (tokens.length === 0) return true;

    const sysName = getSystemLabel ? getSystemLabel(row.system) : row.system;
    const haystack = [row.label, row.kind, row.system, sysName, row.sizeBreakdown]
      .join(' ')
      .toLowerCase();
    return tokens.every((tok) => haystack.includes(tok));
  });
}

export function stepCycleIndex(currentIndex: number, total: number, delta: 1 | -1): number {
  if (total <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= total) {
    return delta > 0 ? 0 : total - 1;
  }
  return (currentIndex + delta + total) % total;
}

function formatRunBaseSize(
  dm: NonNullable<MeasurementItem['ductMeta']>,
  dimUnit: DuctDimUnit = 'mm'
): string {
  const factor = dimUnit === 'cm' ? 0.1 : 1;
  const unitTag = dimUnit === 'cm' ? 'cm' : 'mm';
  const fmt = (mm: number) => {
    const v = Math.round(mm * factor * 10) / 10;
    return Number.isInteger(v) ? `${v}` : v.toFixed(1);
  };
  if ((dm.shape === 'ROUND' || dm.shape === 'FLEX') && dm.diameterMm && dm.diameterMm > 0) {
    return `Ø${fmt(dm.diameterMm)} ${unitTag}`;
  }
  if (dm.widthMm && dm.widthMm > 0) {
    const h = dm.heightMm && dm.heightMm > 0 ? dm.heightMm : dm.widthMm;
    return `${fmt(dm.widthMm)}×${fmt(h)} ${unitTag}`;
  }
  return '';
}

export function extractDrawnRunFittingNavItems(input: {
  measurements: readonly MeasurementItem[];
  systemFilter?: HvacSystemCategory | 'ALL';
  category?: DuctFittingNavCategory;
  query?: string;
  language: AppLanguage;
  dimUnit?: DuctDimUnit;
}): DrawnRunFittingNavItem[] {
  const {
    measurements,
    systemFilter = 'ALL',
    category = 'ALL',
    query = '',
    language,
    dimUnit = 'mm',
  } = input;

  const q = query.trim().toLowerCase();
  const tokens = q ? q.split(/\s+/).filter(Boolean) : [];
  const items: DrawnRunFittingNavItem[] = [];

  for (const m of measurements) {
    if (!m.ductMeta) continue;
    const dm = m.ductMeta;
    if (systemFilter !== 'ALL' && dm.system !== systemFilter) continue;

    const runLabel = dm.mainLineName?.trim() || m.label || dm.system;
    const baseSize = formatRunBaseSize(dm, dimUnit);

    // 1. Vertex point fittings
    const events = dm.events ?? [];
    for (const ev of events) {
      if (ev.fittingType === 'NONE') continue;
      const pt = m.points[ev.vertexIndex];
      if (!pt) continue;

      const navCategory = classifyFittingNavCategory(ev.fittingType);
      if (category !== 'ALL' && navCategory !== category) continue;

      const title = getDuctFittingEventShortLabel(
        ev,
        language,
        dm.elbowRadiusMode,
        dimUnit,
        dm
      );

      const parts: string[] = [];
      if (ev.arcRadiusMm && ev.arcRadiusMm > 0) {
        parts.push(`R=${Math.round(ev.arcRadiusMm)}mm`);
      }
      if (ev.heelRadiusMm && ev.heelRadiusMm > 0) {
        parts.push(`Rh=${Math.round(ev.heelRadiusMm)}mm`);
      }
      if (ev.offsetDepthMm && ev.offsetDepthMm > 0) {
        parts.push(`Z=${Math.round(ev.offsetDepthMm)}mm`);
      }
      if (ev.endWidthMm && ev.endWidthMm > 0) {
        const eh = ev.endHeightMm && ev.endHeightMm > 0 ? `×${ev.endHeightMm}` : '';
        parts.push(`${ev.endWidthMm}${eh}mm`);
      } else if (ev.endDiameterMm && ev.endDiameterMm > 0) {
        parts.push(`Ø${ev.endDiameterMm}mm`);
      } else if (ev.connectionSize?.trim()) {
        parts.push(ev.connectionSize.trim());
      }
      if (ev.downstreamCfm && ev.downstreamCfm > 0) {
        parts.push(`${ev.downstreamCfm} CFM`);
      }
      if (ev.note?.trim()) {
        parts.push(ev.note.trim());
      }
      const detail = parts.join(' · ') || `P${ev.vertexIndex + 1}`;

      const item: DrawnRunFittingNavItem = {
        id: `${m.id}:pt:${ev.vertexIndex}`,
        runId: m.id,
        runLabel,
        system: dm.system,
        sourceKind: 'POINT',
        vertexIndex: ev.vertexIndex,
        fittingType: ev.fittingType,
        navCategory,
        title,
        detail,
        sizeText: baseSize,
        point: pt,
        measurementItem: m,
      };

      if (tokens.length > 0) {
        const haystack = [
          item.runLabel,
          item.title,
          item.detail,
          item.sizeText,
          item.system,
          `p${ev.vertexIndex + 1}`,
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((tok) => haystack.includes(tok))) continue;
      }

      items.push(item);
    }

    // 2. Segment-level explicit reducers or offsets (from segmentCurves or segment autoDetectedKind)
    const segments = dm.segments ?? [];
    const seenSegIndices = new Set<number>();
    const segmentCurves = dm.segmentCurves ?? [];
    for (const sc of segmentCurves) {
      if (sc.kind !== 'REDUCER' && sc.kind !== 'OFFSET') continue;
      const p1 = m.points[sc.segmentIndex];
      const p2 = m.points[sc.segmentIndex + 1];
      if (!p1 || !p2) continue;
      seenSegIndices.add(sc.segmentIndex);

      const navCategory = classifyFittingNavCategory(sc.kind);
      if (category !== 'ALL' && navCategory !== category) continue;

      const midpoint: NormalizedPoint = {
        x: (p1.x + p2.x) / 2,
        y: (p1.y + p2.y) / 2,
      };
      const segSize =
        sc.endWidthMm && sc.endWidthMm > 0
          ? `${sc.endWidthMm}${sc.endHeightMm ? `×${sc.endHeightMm}` : ''} mm`
          : sc.endDiameterMm && sc.endDiameterMm > 0
            ? `Ø${sc.endDiameterMm} mm`
            : baseSize;

      const segSpec = segments.find((s) => s.segmentIndex === sc.segmentIndex);
      const title =
        segSpec?.name?.trim() ||
        (sc.kind === 'REDUCER'
          ? language === 'ar'
            ? 'نقّاص (Reducer)'
            : 'Reducer Transition'
          : language === 'ar'
            ? 'أوفست (Offset)'
            : 'Duct Offset');
      const detail =
        segSpec?.info?.trim() ||
        (sc.offsetDepthMm && sc.offsetDepthMm > 0
          ? `S${sc.segmentIndex + 1} · Z=${Math.round(sc.offsetDepthMm)}mm`
          : `S${sc.segmentIndex + 1}`);

      const item: DrawnRunFittingNavItem = {
        id: `${m.id}:seg:${sc.segmentIndex}`,
        runId: m.id,
        runLabel,
        system: dm.system,
        sourceKind: 'SEGMENT',
        segmentIndex: sc.segmentIndex,
        fittingType: sc.kind,
        navCategory,
        title,
        detail,
        sizeText: segSize,
        point: midpoint,
        measurementItem: m,
      };

      if (tokens.length > 0) {
        const haystack = [
          item.runLabel,
          item.title,
          item.detail,
          item.sizeText,
          item.system,
          `s${sc.segmentIndex + 1}`,
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((tok) => haystack.includes(tok))) continue;
      }

      items.push(item);
    }

    for (const seg of segments) {
      if (seenSegIndices.has(seg.segmentIndex)) continue;
      const segKind = seg.autoDetectedKind;
      if (segKind !== 'REDUCER' && segKind !== 'OFFSET') continue;
      const p1 = m.points[seg.segmentIndex];
      const p2 = m.points[seg.segmentIndex + 1];
      if (!p1 || !p2) continue;

      const navCategory = classifyFittingNavCategory(segKind);
      if (category !== 'ALL' && navCategory !== category) continue;

      const midpoint: NormalizedPoint = {
        x: (p1.x + p2.x) / 2,
        y: (p1.y + p2.y) / 2,
      };
      const segSize =
        seg.widthMm && seg.widthMm > 0
          ? `${seg.widthMm}${seg.heightMm ? `×${seg.heightMm}` : ''} mm`
          : seg.diameterMm && seg.diameterMm > 0
            ? `Ø${seg.diameterMm} mm`
            : baseSize;

      const title =
        seg.name?.trim() ||
        (segKind === 'REDUCER'
          ? language === 'ar'
            ? 'نقّاص (Reducer)'
            : 'Reducer Transition'
          : language === 'ar'
            ? 'أوفست (Offset)'
            : 'Duct Offset');
      const detail =
        seg.info?.trim() ||
        (seg.offsetDepthMm && seg.offsetDepthMm > 0
          ? `S${seg.segmentIndex + 1} · Z=${Math.round(seg.offsetDepthMm)}mm`
          : `S${seg.segmentIndex + 1}`);

      const item: DrawnRunFittingNavItem = {
        id: `${m.id}:seg:${seg.segmentIndex}`,
        runId: m.id,
        runLabel,
        system: dm.system,
        sourceKind: 'SEGMENT',
        segmentIndex: seg.segmentIndex,
        fittingType: segKind,
        navCategory,
        title,
        detail,
        sizeText: segSize,
        point: midpoint,
        measurementItem: m,
      };

      if (tokens.length > 0) {
        const haystack = [
          item.runLabel,
          item.title,
          item.detail,
          item.sizeText,
          item.system,
          `s${seg.segmentIndex + 1}`,
        ]
          .join(' ')
          .toLowerCase();
        if (!tokens.every((tok) => haystack.includes(tok))) continue;
      }

      items.push(item);
    }
  }

  return items;
}
