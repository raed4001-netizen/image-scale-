import type {
  AppLanguage,
  ClearanceLaserMode,
  ClearanceMeasurementMeta,
  ClearanceSurfaceKind,
  MeasurementItem,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import {
  ClearanceEvaluation,
  ClearanceSpanCandidate,
  evaluateClearanceStatus,
  getClearanceStatusStyle,
} from '../../utils/clearanceMeasureEngine';

export function resolveClearanceTickColor(kind: ClearanceSurfaceKind): string {
  if (kind === 'DUCT_OUTER') return '#34D399';
  if (kind === 'CAD_WALL') return '#F59E0B';
  return '#00E5FF';
}

export function formatClearanceVerdictText(
  evalRes: ClearanceEvaluation,
  language: AppLanguage,
  compact = false
): string | null {
  const t = TRANSLATIONS[language];
  if (evalRes.status === 'CLASH') {
    const deficit = !compact && evalRes.deficitMm ? ` (-${evalRes.deficitMm}mm)` : '';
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
  } = params;
  const t = TRANSLATIONS[language];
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
  };
  const autoLabel = `${t.quantitiesClearanceGapTag} · ${t.clearanceSurfaceNames[span.sourceKind]} ↔ ${t.clearanceSurfaceNames[span.targetKind]}`;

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
  language: AppLanguage
): {
  evaluation: ClearanceEvaluation;
  beamColor: string;
  verdictText: string | null;
} {
  const evaluation = evaluateClearanceStatus(trueGapMm, minClearanceMm);
  const beamColor = getClearanceStatusStyle(evaluation.status).stroke;
  const verdictText = formatClearanceVerdictText(evaluation, language, false);
  return { evaluation, beamColor, verdictText };
}
