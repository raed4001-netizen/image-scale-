import { AppLanguage, HvacSystemCategory, MeasurementItem } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import type { DrawnDuctRunOrderRow } from './hvacProcurementOrder';

export type DuctExportStatus = 'PENDING' | 'EXPORTED';
export type DuctExportStatusFilter = 'ALL' | 'PENDING' | 'EXPORTED';
export type SmartOptionGroupStrategy =
  | 'AUTO_SMART'
  | 'SPLIT_OWN'
  | 'SYSTEM_SIZE'
  | 'CUSTOM_PREFIX';

export interface DuctLineCounterSummary {
  savedCount: number;
  nextLineNumber: number;
  activeLineNumber: number;
  startedCount: number;
  isDraftStarted: boolean;
}

export interface DuctOptionGroupSummary {
  groupKey: string;
  groupName: string;
  runs: DrawnDuctRunOrderRow[];
  runsCount: number;
  includedCount: number;
  pendingCount: number;
  exportedCount: number;
  allIncluded: boolean;
  someIncluded: boolean;
  totalNetMeters: number;
  totalBuyMeters: number;
  totalBuyAreaSqM: number;
  totalWeightKg: number;
  totalSticks: number;
  totalFittings: number;
  systems: HvacSystemCategory[];
}

export interface DuctExportProgressSummary {
  total: number;
  pending: number;
  exported: number;
  percentExported: number;
}

export function getNextDuctLineNumber(measurements: MeasurementItem[]): number {
  let maxNum = 0;
  let seq = 0;
  for (const m of measurements) {
    if (!m.ductMeta) continue;
    seq += 1;
    const explicit = m.ductMeta.lineNumber;
    const candidate =
      typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0
        ? Math.round(explicit)
        : seq;
    if (candidate > maxNum) maxNum = candidate;
  }
  return maxNum + 1;
}

export function getDuctLineCounterSummary(
  measurements: MeasurementItem[],
  draftPointsCount: number,
  editingMeasurementId?: string | null
): DuctLineCounterSummary {
  const ductRuns = measurements.filter((m) => Boolean(m.ductMeta));
  const savedCount = ductRuns.length;
  const nextLineNumber = getNextDuctLineNumber(ductRuns);
  const isDraftStarted = !editingMeasurementId && draftPointsCount >= 1;

  let activeLineNumber = nextLineNumber;
  if (editingMeasurementId) {
    const idx = ductRuns.findIndex((m) => m.id === editingMeasurementId);
    if (idx >= 0) {
      const explicit = ductRuns[idx].ductMeta?.lineNumber;
      activeLineNumber =
        typeof explicit === 'number' && Number.isFinite(explicit) && explicit > 0
          ? Math.round(explicit)
          : idx + 1;
    }
  }

  return {
    savedCount,
    nextLineNumber,
    activeLineNumber,
    startedCount: savedCount + (isDraftStarted ? 1 : 0),
    isDraftStarted,
  };
}

export function resolveDuctRunOptionGroupName(input: {
  optionGroup?: string;
  mainLineName?: string;
  lineNumber?: number;
  fallbackIndex: number;
  language: AppLanguage;
}): string {
  const trimmedGroup = input.optionGroup?.trim();
  if (trimmedGroup) return trimmedGroup;
  const trimmedMain = input.mainLineName?.trim();
  if (trimmedMain) return trimmedMain;
  const num =
    typeof input.lineNumber === 'number' &&
    Number.isFinite(input.lineNumber) &&
    input.lineNumber > 0
      ? Math.round(input.lineNumber)
      : input.fallbackIndex + 1;
  return input.language === 'ar' ? `خط ${num}` : `Line ${num}`;
}

export function listUniqueOptionGroups(
  measurements: MeasurementItem[],
  language: AppLanguage
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  let idx = 0;
  for (const m of measurements) {
    if (!m.ductMeta) continue;
    const name = resolveDuctRunOptionGroupName({
      optionGroup: m.ductMeta.optionGroup,
      mainLineName: m.ductMeta.mainLineName,
      lineNumber: m.ductMeta.lineNumber,
      fallbackIndex: idx,
      language,
    });
    idx += 1;
    const key = name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(name);
    }
  }
  return out;
}

export function summarizeExportProgress(
  runs: ReadonlyArray<Pick<DrawnDuctRunOrderRow, 'exportStatus'>>
): DuctExportProgressSummary {
  const total = runs.length;
  let exported = 0;
  for (const r of runs) {
    if (r.exportStatus === 'EXPORTED') exported += 1;
  }
  const pending = Math.max(0, total - exported);
  const percentExported = total > 0 ? Math.round((exported / total) * 100) : 0;
  return { total, pending, exported, percentExported };
}

export function filterRunsByExportStatus<T extends { exportStatus: DuctExportStatus }>(
  runs: T[],
  filter: DuctExportStatusFilter
): T[] {
  if (filter === 'PENDING') {
    return runs.filter((r) => r.exportStatus !== 'EXPORTED');
  }
  if (filter === 'EXPORTED') {
    return runs.filter((r) => r.exportStatus === 'EXPORTED');
  }
  return runs;
}

export function buildDuctOptionGroups(
  runs: DrawnDuctRunOrderRow[],
  language: AppLanguage
): DuctOptionGroupSummary[] {
  const buckets = new Map<
    string,
    {
      groupName: string;
      runs: DrawnDuctRunOrderRow[];
      systemsSet: Set<HvacSystemCategory>;
    }
  >();

  runs.forEach((run, idx) => {
    const groupName = resolveDuctRunOptionGroupName({
      optionGroup: run.optionGroup,
      mainLineName: run.mainLineName,
      lineNumber: run.lineNumber,
      fallbackIndex: idx,
      language,
    });
    const key = groupName.trim().toLowerCase();
    const existing = buckets.get(key);
    if (existing) {
      existing.runs.push(run);
      existing.systemsSet.add(run.system);
    } else {
      buckets.set(key, {
        groupName,
        runs: [run],
        systemsSet: new Set([run.system]),
      });
    }
  });

  const result: DuctOptionGroupSummary[] = [];
  for (const [groupKey, bucket] of buckets.entries()) {
    let includedCount = 0;
    let pendingCount = 0;
    let exportedCount = 0;
    let totalNetMeters = 0;
    let totalBuyMeters = 0;
    let totalBuyAreaSqM = 0;
    let totalWeightKg = 0;
    let totalSticks = 0;
    let totalFittings = 0;

    for (const r of bucket.runs) {
      if (r.included) includedCount += 1;
      if (r.exportStatus === 'EXPORTED') exportedCount += 1;
      else pendingCount += 1;
      totalNetMeters += r.netLengthMeters;
      totalBuyMeters += r.buyLengthMeters;
      totalBuyAreaSqM += r.buyAreaSqM;
      totalWeightKg += r.buyWeightKg ?? 0;
      totalSticks += r.stickCount;
      totalFittings += r.fittingsCount;
    }

    result.push({
      groupKey,
      groupName: bucket.groupName,
      runs: bucket.runs,
      runsCount: bucket.runs.length,
      includedCount,
      pendingCount,
      exportedCount,
      allIncluded: bucket.runs.length > 0 && includedCount === bucket.runs.length,
      someIncluded: includedCount > 0 && includedCount < bucket.runs.length,
      totalNetMeters,
      totalBuyMeters,
      totalBuyAreaSqM,
      totalWeightKg,
      totalSticks,
      totalFittings,
      systems: Array.from(bucket.systemsSet),
    });
  }

  return result;
}

function formatCompactSizeForGroup(run: DrawnDuctRunOrderRow): string {
  const firstSegSize = run.segments?.[0]?.sizeText;
  const raw = firstSegSize && firstSegSize !== '—' ? firstSegSize : run.sizeText;
  return raw
    .replace(/\s*\(\d+\s*sizes?\)\s*/i, '')
    .replace(/\s*mm\b/gi, '')
    .trim();
}

export function generateSmartOptionGroupAssignments(input: {
  runs: DrawnDuctRunOrderRow[];
  strategy: SmartOptionGroupStrategy;
  customPrefix?: string;
  language: AppLanguage;
}): Array<{ id: string; optionGroup: string }> {
  const { runs, strategy, customPrefix, language } = input;
  if (runs.length === 0) return [];
  const t = TRANSLATIONS[language];
  const ar = language === 'ar';

  if (strategy === 'SPLIT_OWN') {
    return runs.map((run, idx) => {
      const lineNum =
        typeof run.lineNumber === 'number' && run.lineNumber > 0
          ? Math.round(run.lineNumber)
          : idx + 1;
      const base = ar ? `خط ${lineNum}` : `Line ${lineNum}`;
      const mainTag = run.mainLineName?.trim();
      const sizeTag = formatCompactSizeForGroup(run);
      const suffix = mainTag
        ? mainTag
        : sizeTag && sizeTag !== '—'
          ? `${t.ductSystems[run.system]} ${sizeTag}`
          : t.ductSystems[run.system];
      return {
        id: run.id,
        optionGroup: `${base} · ${suffix}`,
      };
    });
  }

  if (strategy === 'SYSTEM_SIZE') {
    return runs.map((run) => {
      const sizeTag = formatCompactSizeForGroup(run);
      const sysName = t.ductSystems[run.system];
      const optionGroup =
        sizeTag && sizeTag !== '—' ? `${sysName} · ${sizeTag}` : sysName;
      return { id: run.id, optionGroup };
    });
  }

  if (strategy === 'CUSTOM_PREFIX') {
    const cleanPrefix =
      customPrefix?.trim() || (ar ? 'مجموعة' : 'Zone');
    const currentGroups = buildDuctOptionGroups(runs, language);
    const groupNameByKey = new Map<string, string>();
    currentGroups.forEach((grp, idx) => {
      const sep = /[-_#]$/.test(cleanPrefix) ? '' : ' ';
      groupNameByKey.set(grp.groupKey, `${cleanPrefix}${sep}${idx + 1}`);
    });
    return runs.map((run, idx) => {
      const currentName = resolveDuctRunOptionGroupName({
        optionGroup: run.optionGroup,
        mainLineName: run.mainLineName,
        lineNumber: run.lineNumber,
        fallbackIndex: idx,
        language,
      });
      const next =
        groupNameByKey.get(currentName.trim().toLowerCase()) ??
        `${cleanPrefix} ${idx + 1}`;
      return { id: run.id, optionGroup: next };
    });
  }

  // AUTO_SMART: deterministic smart naming per existing group / run
  const currentGroups = buildDuctOptionGroups(runs, language);
  const autoNameByGroupKey = new Map<string, string>();
  currentGroups.forEach((grp, gIdx) => {
    const first = grp.runs[0];
    const sysName = t.ductSystems[first.system];
    const sizeTag = formatCompactSizeForGroup(first);
    const explicitMain = grp.runs
      .map((r) => r.mainLineName?.trim())
      .find((n): n is string => Boolean(n));
    const codePrefix = ar ? `م${gIdx + 1}` : `G${gIdx + 1}`;
    const core = explicitMain
      ? sizeTag && sizeTag !== '—' && !explicitMain.includes(sizeTag)
        ? `${explicitMain} · ${sizeTag}`
        : explicitMain
      : sizeTag && sizeTag !== '—'
        ? `${sysName} ${sizeTag}`
        : `${sysName}`;
    autoNameByGroupKey.set(grp.groupKey, `${codePrefix} · ${core}`);
  });

  return runs.map((run, idx) => {
    const currentName = resolveDuctRunOptionGroupName({
      optionGroup: run.optionGroup,
      mainLineName: run.mainLineName,
      lineNumber: run.lineNumber,
      fallbackIndex: idx,
      language,
    });
    const next =
      autoNameByGroupKey.get(currentName.trim().toLowerCase()) ??
      currentName;
    return { id: run.id, optionGroup: next };
  });
}
