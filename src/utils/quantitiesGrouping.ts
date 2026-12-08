import { AppLanguage, HvacSystemCategory } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import type { QuantitiesComputedRow } from './quantitiesDuctSummary';

export type QuantitiesGroupMode = 'NONE' | 'GROUP' | 'SYSTEM' | 'STATUS';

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
 * Organizes Quantities rows into structured buckets by Status (Not Done / Done) or System/Type.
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

  // mode === 'SYSTEM': group HVAC Ducts by system, Clearances together, and General Measurements together
  const bySystem = new Map<HvacSystemCategory, QuantitiesComputedRow[]>();
  const clearanceRows: QuantitiesComputedRow[] = [];
  const generalRows: QuantitiesComputedRow[] = [];

  for (const r of rows) {
    if (r.item.ductMeta) {
      const sys = r.item.ductMeta.system;
      const list = bySystem.get(sys);
      if (list) list.push(r);
      else bySystem.set(sys, [r]);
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
