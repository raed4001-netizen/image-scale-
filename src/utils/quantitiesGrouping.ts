import { AppLanguage, HvacSystemCategory } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import type { QuantitiesComputedRow } from './quantitiesDuctSummary';
import { compareGaugeLabels } from './quantitiesSearchAndMatrix';

export type QuantitiesGroupMode =
  | 'NONE'
  | 'GROUP'
  | 'SYSTEM'
  | 'SHAPE'
  | 'GAUGE'
  | 'STATUS'
  | 'PAGE';

export interface QuantitiesRowGroup {
  key: string;
  label: string;
  accentColor: string;
  rows: QuantitiesComputedRow[];
  totalLength: number;
  totalArea: number;
  totalGiAreaSqM: number;
  totalWeightKg: number;
}

const SYSTEM_COLORS: Record<HvacSystemCategory, string> = {
  SUPPLY: '#38BDF8',
  RETURN: '#34D399',
  EXHAUST: '#FB7185',
  FRESH: '#22D3EE',
  FLEX: '#A78BFA',
  MAIN_DUCT: '#F59E0B',
  OTHER: '#94A3B8',
};

const SYSTEM_ORDER: HvacSystemCategory[] = [
  'SUPPLY',
  'RETURN',
  'EXHAUST',
  'FRESH',
  'MAIN_DUCT',
  'FLEX',
  'OTHER',
];

function summarizeGroupMetrics(rows: QuantitiesComputedRow[]) {
  let totalLength = 0;
  let totalArea = 0;
  let totalGiAreaSqM = 0;
  let totalWeightKg = 0;
  for (const r of rows) {
    totalLength += r.lengthInUnit;
    totalArea += r.areaInUnitSq;
    if (r.ductDetails) {
      totalGiAreaSqM += r.ductDetails.totalGiAreaSqM;
      totalWeightKg += r.ductDetails.totalWeightKg;
    }
  }
  return { totalLength, totalArea, totalGiAreaSqM, totalWeightKg };
}

/**
 * Organizes Quantities rows into structured buckets by Status, Group, System, Shape, Gauge, or Page.
 * Returns a single unheaded group when mode === 'NONE'.
 */
export function groupQuantitiesRows(
  rows: QuantitiesComputedRow[],
  mode: QuantitiesGroupMode,
  language: AppLanguage
): QuantitiesRowGroup[] {
  const t = TRANSLATIONS[language];
  const ar = language === 'ar';

  if (mode === 'NONE' || rows.length === 0) {
    return [
      {
        key: 'all',
        label: '',
        accentColor: '#00E5FF',
        rows,
        ...summarizeGroupMetrics(rows),
      },
    ];
  }

  if (mode === 'STATUS') {
    const pendingRows: QuantitiesComputedRow[] = [];
    const doneRows: QuantitiesComputedRow[] = [];
    const nonDuctRows: QuantitiesComputedRow[] = [];

    for (const r of rows) {
      if (!r.item.ductMeta) {
        nonDuctRows.push(r);
      } else if (r.item.ductMeta.exportStatus === 'EXPORTED') {
        doneRows.push(r);
      } else {
        pendingRows.push(r);
      }
    }

    const out: QuantitiesRowGroup[] = [];
    if (pendingRows.length > 0) {
      out.push({
        key: 'status-pending',
        label: t.ductExportStatusPending,
        accentColor: '#F59E0B',
        rows: pendingRows,
        ...summarizeGroupMetrics(pendingRows),
      });
    }
    if (doneRows.length > 0) {
      out.push({
        key: 'status-exported',
        label: t.ductExportStatusExported,
        accentColor: '#34D399',
        rows: doneRows,
        ...summarizeGroupMetrics(doneRows),
      });
    }
    if (nonDuctRows.length > 0) {
      out.push({
        key: 'status-other',
        label: t.quantitiesFilterOther,
        accentColor: '#94A3B8',
        rows: nonDuctRows,
        ...summarizeGroupMetrics(nonDuctRows),
      });
    }
    return out;
  }

  if (mode === 'GROUP') {
    const byGroup = new Map<string, { label: string; rows: QuantitiesComputedRow[] }>();
    const ungrouped: QuantitiesComputedRow[] = [];

    for (const r of rows) {
      const gm = r.item.groupMeta;
      if (!gm) {
        ungrouped.push(r);
      } else {
        const cur = byGroup.get(gm.groupId);
        if (cur) {
          cur.rows.push(r);
        } else {
          byGroup.set(gm.groupId, { label: gm.groupName, rows: [r] });
        }
      }
    }

    const out: QuantitiesRowGroup[] = [];
    for (const [groupId, bucket] of byGroup.entries()) {
      out.push({
        key: `grp-${groupId}`,
        label: bucket.label,
        accentColor: '#38BDF8',
        rows: bucket.rows,
        ...summarizeGroupMetrics(bucket.rows),
      });
    }
    if (ungrouped.length > 0) {
      out.push({
        key: 'grp-ungrouped',
        label: t.quantitiesUngroupedLabel,
        accentColor: '#94A3B8',
        rows: ungrouped,
        ...summarizeGroupMetrics(ungrouped),
      });
    }
    return out;
  }

  if (mode === 'SHAPE') {
    const rectRows: QuantitiesComputedRow[] = [];
    const roundRows: QuantitiesComputedRow[] = [];
    const flexRows: QuantitiesComputedRow[] = [];
    const clearanceRows: QuantitiesComputedRow[] = [];
    const generalRows: QuantitiesComputedRow[] = [];

    for (const r of rows) {
      const effShape = r.item.ductMeta?.shape ?? r.generalHvac?.shape;
      if (effShape === 'RECTANGULAR') rectRows.push(r);
      else if (effShape === 'ROUND') roundRows.push(r);
      else if (effShape === 'FLEX') flexRows.push(r);
      else if (r.item.clearanceMeta) clearanceRows.push(r);
      else generalRows.push(r);
    }

    const out: QuantitiesRowGroup[] = [];
    if (rectRows.length > 0) {
      out.push({
        key: 'shape-rectangular',
        label: ar ? 'دكت مستطيل' : 'Rectangular Ducts',
        accentColor: '#38BDF8',
        rows: rectRows,
        ...summarizeGroupMetrics(rectRows),
      });
    }
    if (roundRows.length > 0) {
      out.push({
        key: 'shape-round',
        label: ar ? 'دكت دائري' : 'Round Ducts',
        accentColor: '#34D399',
        rows: roundRows,
        ...summarizeGroupMetrics(roundRows),
      });
    }
    if (flexRows.length > 0) {
      out.push({
        key: 'shape-flex',
        label: ar ? 'دكت مرن (فليكس)' : 'Flex Ducts',
        accentColor: '#A78BFA',
        rows: flexRows,
        ...summarizeGroupMetrics(flexRows),
      });
    }
    if (clearanceRows.length > 0) {
      out.push({
        key: 'type-clearance',
        label: t.quantitiesFilterClearance,
        accentColor: '#22D3EE',
        rows: clearanceRows,
        ...summarizeGroupMetrics(clearanceRows),
      });
    }
    if (generalRows.length > 0) {
      out.push({
        key: 'type-general',
        label: ar ? 'قياسات عامة' : 'General Measurements',
        accentColor: '#94A3B8',
        rows: generalRows,
        ...summarizeGroupMetrics(generalRows),
      });
    }
    return out;
  }

  if (mode === 'GAUGE') {
    const byGauge = new Map<string, QuantitiesComputedRow[]>();
    const nonDuctRows: QuantitiesComputedRow[] = [];

    for (const r of rows) {
      if (r.ductDetails?.gaugeLabel) {
        const g = r.ductDetails.gaugeLabel;
        const list = byGauge.get(g);
        if (list) list.push(r);
        else byGauge.set(g, [r]);
      } else {
        nonDuctRows.push(r);
      }
    }

    const out: QuantitiesRowGroup[] = [];
    const sortedGauges = Array.from(byGauge.keys()).sort(compareGaugeLabels);
    for (const g of sortedGauges) {
      const list = byGauge.get(g)!;
      out.push({
        key: `gauge-${g.toLowerCase().replace(/\s+/g, '-')}`,
        label: g === 'FLEX' ? (ar ? 'فليكس' : 'FLEX') : `${ar ? 'جيج' : 'Gauge'} ${g}`,
        accentColor: g === '18 Ga' || g === '16 Ga' ? '#F59E0B' : '#38BDF8',
        rows: list,
        ...summarizeGroupMetrics(list),
      });
    }
    if (nonDuctRows.length > 0) {
      out.push({
        key: 'gauge-other',
        label: t.quantitiesFilterOther,
        accentColor: '#94A3B8',
        rows: nonDuctRows,
        ...summarizeGroupMetrics(nonDuctRows),
      });
    }
    return out;
  }

  if (mode === 'PAGE') {
    const byPage = new Map<number, QuantitiesComputedRow[]>();
    for (const r of rows) {
      const list = byPage.get(r.item.pageIndex);
      if (list) list.push(r);
      else byPage.set(r.item.pageIndex, [r]);
    }
    return Array.from(byPage.keys())
      .sort((a, b) => a - b)
      .map((pageIdx) => {
        const list = byPage.get(pageIdx)!;
        return {
          key: `page-${pageIdx + 1}`,
          label: `${ar ? 'صفحة' : 'Page'} ${pageIdx + 1}`,
          accentColor: '#00E5FF',
          rows: list,
          ...summarizeGroupMetrics(list),
        };
      });
  }

  // mode === 'SYSTEM': group HVAC Ducts by system, Clearances together, and General Measurements together
  const bySystem = new Map<HvacSystemCategory, QuantitiesComputedRow[]>();
  const clearanceRows: QuantitiesComputedRow[] = [];
  const generalRows: QuantitiesComputedRow[] = [];

  for (const r of rows) {
    const effSystem = r.item.ductMeta?.system ?? r.generalHvac?.system;
    if (effSystem) {
      const list = bySystem.get(effSystem);
      if (list) list.push(r);
      else bySystem.set(effSystem, [r]);
    } else if (r.item.clearanceMeta) {
      clearanceRows.push(r);
    } else {
      generalRows.push(r);
    }
  }

  const out: QuantitiesRowGroup[] = [];
  for (const sys of SYSTEM_ORDER) {
    const list = bySystem.get(sys);
    if (!list || list.length === 0) continue;
    out.push({
      key: `sys-${sys.toLowerCase()}`,
      label: `${t.ductSystems[sys]} (${t.toolDuct})`,
      accentColor: SYSTEM_COLORS[sys],
      rows: list,
      ...summarizeGroupMetrics(list),
    });
  }
  if (clearanceRows.length > 0) {
    out.push({
      key: 'type-clearance',
      label: t.quantitiesFilterClearance,
      accentColor: '#38BDF8',
      rows: clearanceRows,
      ...summarizeGroupMetrics(clearanceRows),
    });
  }
  if (generalRows.length > 0) {
    out.push({
      key: 'type-general',
      label: ar ? 'قياسات عامة' : 'General Measurements',
      accentColor: '#94A3B8',
      rows: generalRows,
      ...summarizeGroupMetrics(generalRows),
    });
  }
  return out;
}

