import type {
  AppLanguage,
  ClearanceLaserMode,
  ClearanceMeasurementMeta,
  ClearanceRulePreset,
  ClearanceSurfaceKind,
  MeasurementItem,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import {
  ClearanceEvaluation,
  ClearanceSpanCandidate,
  DEFAULT_MIN_CLEARANCE_MM,
  evaluateClearanceStatus,
  getClearanceStatusStyle,
  normalizeMinClearanceMm,
  resolveEffectiveMinClearanceMm,
} from '../../utils/clearanceMeasureEngine';

export function resolveClearanceTickColor(kind: ClearanceSurfaceKind): string {
  if (kind === 'DUCT_OUTER') return '#34D399';
  if (kind === 'CAD_WALL') return '#F59E0B';
  return '#00E5FF';
}

export function formatClearanceVerdictText(
  evalRes: ClearanceEvaluation,
  language: AppLanguage,
  compact = false,
  verticalGapMm?: number
): string | null {
  const t = TRANSLATIONS[language];
  if (evalRes.status === 'CLASH') {
    if (evalRes.isVerticalClash) {
      const zTxt =
        verticalGapMm !== undefined
          ? ` (${verticalGapMm < 0 ? `${verticalGapMm}mm` : `${verticalGapMm}mm Z`})`
          : '';
      return `✕ ${t.clearanceZClashLabel}${!compact ? zTxt : ''}`;
    }
    const deficit = !compact && evalRes.deficitMm ? ` (-${Math.round(evalRes.deficitMm)}mm)` : '';
    return `✕ ${t.clearanceClashLabel}${deficit}`;
  }
  if (evalRes.status === 'WARN') {
    return `⚠ ${t.clearanceWarnLabel}`;
  }
  if (evalRes.status === 'PASS') {
    return `✓ ${t.clearancePassLabel}`;
  }
  return null;
}

export function buildClearanceMeasurementPayload(params: {
  projectId: string;
  pageIndex: number;
  span: ClearanceSpanCandidate;
  clearanceLaserMode: ClearanceLaserMode;
  language: AppLanguage;
  preferredStrokeWidth: number;
  strokeColor: string;
  now?: number;
  activeRulePreset?: ClearanceRulePreset;
  minClearanceMm?: number;
  fixNote?: string;
  isAutoAudit?: boolean;
}): MeasurementItem {
  const {
    projectId,
    pageIndex,
    span,
    clearanceLaserMode,
    language,
    preferredStrokeWidth,
    strokeColor,
    now = Date.now(),
    activeRulePreset,
    minClearanceMm,
    fixNote,
    isAutoAudit,
  } = params;
  const t = TRANSLATIONS[language];
  const rulePreset = span.rulePreset ?? activeRulePreset;
  const effMinMm =
    span.minClearanceMm ??
    minClearanceMm ??
    (rulePreset ? resolveEffectiveMinClearanceMm({ rulePreset }, DEFAULT_MIN_CLEARANCE_MM) : undefined);

  const meta: ClearanceMeasurementMeta = {
    mode: clearanceLaserMode,
    sourceKind: span.sourceKind,
    targetKind: span.targetKind,
    ...(span.sourceLabel ? { sourceLabel: span.sourceLabel } : {}),
    ...(span.targetLabel ? { targetLabel: span.targetLabel } : {}),
    ...(span.fromDuctRunId ? { fromDuctRunId: span.fromDuctRunId } : {}),
    ...(span.toDuctRunId ? { toDuctRunId: span.toDuctRunId } : {}),
    orientation: span.orientation,
    ...(span.trueGapMm !== undefined ? { trueGapMm: span.trueGapMm } : {}),
    ...(rulePreset ? { rulePreset } : {}),
    ...(effMinMm !== undefined ? { minClearanceMm: effMinMm } : {}),
    ...(span.verticalGapMm !== undefined ? { verticalGapMm: span.verticalGapMm } : {}),
    ...(span.slabElevationMm !== undefined ? { slabElevationMm: span.slabElevationMm } : {}),
    ...(span.isVerticalClash ? { isVerticalClash: true } : {}),
    ...(fixNote?.trim() ? { fixNote: fixNote.trim() } : {}),
    ...(isAutoAudit ? { isAutoAudit: true } : {}),
  };

  const prefixTag = span.isVerticalClash ? `${t.clearanceZClashLabel}` : t.quantitiesClearanceGapTag;
  const srcName = span.sourceLabel || t.clearanceSurfaceNames[span.sourceKind];
  const tgtName = span.targetLabel || t.clearanceSurfaceNames[span.targetKind];
  const autoLabel = `${prefixTag} · ${srcName} ↔ ${tgtName}`;

  return {
    id: `m-${now}-${Math.random().toString(36).slice(2, 6)}`,
    projectId,
    pageIndex,
    type: 'DISTANCE',
    points: [{ ...span.p1 }, { ...span.p2 }],
    label: autoLabel,
    color: strokeColor,
    strokeWidth: Math.max(1.8, preferredStrokeWidth),
    createdAt: now,
    clearanceMeta: meta,
  };
}

export function resolveClearanceBeamVisual(
  trueGapMm: number | undefined,
  minClearanceMm: number,
  language: AppLanguage,
  isVerticalClash = false,
  verticalGapMm?: number
): {
  evaluation: ClearanceEvaluation;
  beamColor: string;
  verdictText: string | null;
} {
  const safeMin = normalizeMinClearanceMm(minClearanceMm);
  const evaluation = evaluateClearanceStatus(trueGapMm, safeMin, undefined, isVerticalClash);
  const beamColor = getClearanceStatusStyle(evaluation.status).stroke;
  const verdictText = formatClearanceVerdictText(evaluation, language, false, verticalGapMm);
  return { evaluation, beamColor, verdictText };
}
