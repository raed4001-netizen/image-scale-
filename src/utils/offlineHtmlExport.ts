import {
  AppLanguage,
  DuctGaugeGuidelineConfig,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
  Project,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatNumeric } from './geometry';
import { DuctDimUnit } from './hvacFittingAutoNameInfo';
import { formatReducerAlignmentShortTag } from './measurementGroupEngine';
import { buildQuantitiesBreakdown, DuctRunBreakdown } from './quantitiesBreakdown';
import { computeQuantitiesRowsAndTotals, QuantitiesComputedRow } from './quantitiesDuctSummary';
import {
  DEFAULT_SHEET_LENGTH_M,
  DEFAULT_SHEET_WIDTH_M,
  formatDimMmInMeters,
  normalizeGuidelineConfig,
  SMACNA_GAUGE_CHART,
  SMACNA_GAUGE_LIST,
} from './smacnaGaugeGuideline';
import {
  DEFAULT_MIN_CLEARANCE_MM,
  normalizeMinClearanceMm,
  resolveEffectiveMinClearanceMm,
} from './clearanceMeasureEngine';
import { CustomOrderAccessoryItem } from './hvacProcurementOrder';
import { buildOfflineHtmlOrganizerAndAiScript } from './offlineHtmlAiScript';

export interface OfflineHtmlExportInput {
  project: Project;
  measurements: MeasurementItem[];
  calibrations: Record<number, PageCalibration | undefined>;
  pageDimensions: Record<number, { width: number; height: number }>;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  scopePageIndex?: number;
  ductDimUnit?: DuctDimUnit;
  selectedIds?: ReadonlySet<string>;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  minClearanceMm?: number;
  insulationEnabled?: boolean;
  insulationThicknessMm?: number;
  sheetWidthM?: number;
  sheetLengthM?: number;
  calculatorItems?: CustomOrderAccessoryItem[];
}

export interface OfflineHtmlCalculatorPayload {
  schemaVersion: '1.0';
  generator: 'ScaleMeter';
  project: {
    id: string;
    title: string;
    sourceType: Project['sourceType'];
    exportedAtIso: string;
    scope: 'ALL' | 'PAGE';
    scopePageNumber?: number;
    pageCount: number;
    displayUnit: MeasurementUnit;
    ductDimUnit: DuctDimUnit;
    insulationEnabled: boolean;
    insulationThicknessMm: number;
    sheetWidthM: number;
    sheetLengthM: number;
    minClearanceMm: number;
  };
  summary: {
    totalLengthM: number;
    totalAreaSqM: number;
    totalGiAreaSqM: number;
    totalInsulationSqM: number;
    totalWeightKg: number;
    totalSheets: number;
    straightLengthM: number;
    straightCount: number;
    reducerCount: number;
    offsetCount: number;
    elbowCount: number;
    otherFittingsCount: number;
    clearanceCounts: {
      pass: number;
      warn: number;
      clash: number;
      unrated: number;
    };
  };
  runs: Array<{
    id: string;
    runName: string;
    groupName?: string;
    pageNumber: number;
    system: string;
    shape: string;
    widthMm: number | null;
    heightMm: number | null;
    diameterMm: number | null;
    gaugeLabel: string;
    lengthM: number;
    lengthMm: number;
    giAreaSqM: number;
    insulationSqM: number;
    weightKg: number;
    sheetCount: number;
    cfm: number | null;
    elevationMm: number | null;
    velocityMs: number | null;
    frictionPaPerM: number | null;
    exportStatus: string;
  }>;
  straights: Array<{
    runId: string;
    runName: string;
    code: string;
    segmentName: string;
    system: string;
    shape: string;
    widthMm: number | null;
    heightMm: number | null;
    diameterMm: number | null;
    lengthM: number;
    lengthMm: number;
    gauge: string;
    giAreaSqM: number;
    insulationSqM: number;
    weightKg: number;
    elevationMm: number | null;
    cfm: number | null;
    velocityMs: number | null;
    frictionPaPerM: number | null;
    riserDeltaMm: number;
    riserLengthM: number;
    notes: string;
  }>;
  reducers: Array<{
    runId: string;
    runName: string;
    code: string;
    system: string;
    fromShape: string;
    fromWidthMm: number | null;
    fromHeightMm: number | null;
    fromDiameterMm: number | null;
    toShape: string;
    toWidthMm: number | null;
    toHeightMm: number | null;
    toDiameterMm: number | null;
    lengthM: number;
    lengthMm: number;
    alignment: string;
    eccentricSide: string;
    gauge: string;
    giAreaSqM: number;
    weightKg: number;
    info: string;
  }>;
  offsets: Array<{
    runId: string;
    runName: string;
    code: string;
    system: string;
    shape: string;
    widthMm: number | null;
    heightMm: number | null;
    diameterMm: number | null;
    direction: string;
    depthMm: number | null;
    angleDeg: number;
    travelM: number;
    travelMm: number;
    horizRunM: number;
    horizRunMm: number;
    gauge: string;
    giAreaSqM: number;
    weightKg: number;
    info: string;
  }>;
  elbowsAndFittings: Array<{
    runId: string;
    runName: string;
    code: string;
    system: string;
    category: 'ELBOW' | 'OTHER';
    fittingType: string;
    name: string;
    shape: string;
    widthMm: number | null;
    heightMm: number | null;
    diameterMm: number | null;
    angleDeg: number | null;
    radiusClMm: number | null;
    radiusHeelMm: number | null;
    arcLengthMm: number | null;
    connectionSize: string | null;
    elevationMm: number | null;
    cfm: number | null;
    note: string;
  }>;
  clearances: Array<{
    id: string;
    pageNumber: number;
    label: string;
    sourceKind: string;
    targetKind: string;
    sourceLabel: string;
    targetLabel: string;
    orientation: string;
    trueGapMm: number | null;
    minClearanceMm: number;
    rulePreset: string;
    verticalGapMm: number | null;
    slabElevationMm: number | null;
    isVerticalClash: boolean;
    fixNote: string;
    isAutoAudit: boolean;
    status: string;
    deficitMm: number | null;
    marginMm: number | null;
  }>;
  calculatorItems: Array<{
    id: string;
    name: string;
    fittingType: string;
    specText: string;
    qty: number;
    unit: string;
    gaugeLabel: string;
    areaSqM: number;
    netWeightKg: number;
    jointingKg: number;
    totalWeightKg: number;
    sheetCount: number;
  }>;
  gaugeGuideline: {
    rules: Array<{ maxDimMm: number; gaugeLabel: string }>;
    upperGaugeLabel: string;
    chart: typeof SMACNA_GAUGE_LIST;
  };
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function serializeJsonForHtmlScript(value: unknown): string {
  return JSON.stringify(value, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function extractOfflineHtmlCalculatorData(
  htmlContent: string
): OfflineHtmlCalculatorPayload | null {
  const match = htmlContent.match(
    /<script[^>]*id=["']scalemeter-duct-data["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (!match || !match[1]) return null;
  try {
    return JSON.parse(match[1].trim()) as OfflineHtmlCalculatorPayload;
  } catch {
    return null;
  }
}

function numAttr(name: string, val: number | null | undefined, decimals?: number): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '';
  const formatted = decimals !== undefined ? val.toFixed(decimals) : String(Math.round(val));
  return ` ${name}="${escapeHtml(formatted)}"`;
}

function strAttr(name: string, val: string | null | undefined): string {
  if (!val) return '';
  return ` ${name}="${escapeHtml(val)}"`;
}

function fmtDimCell(val: number | null | undefined, isRect: boolean): string {
  if (!isRect) return '—';
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return '—';
  return String(Math.round(val));
}

function fmtDiaCell(val: number | null | undefined, isRound: boolean): string {
  if (!isRound) return '—';
  if (typeof val !== 'number' || !Number.isFinite(val) || val <= 0) return '—';
  return String(Math.round(val));
}

function shapeShortLabel(shape: string, ar: boolean): string {
  if (shape === 'ROUND') return ar ? 'دائري' : 'RND';
  if (shape === 'FLEX') return ar ? 'فليكس' : 'FLX';
  return ar ? 'مستطيل' : 'RECT';
}

function buildRunSpecSummary(runBd: DuctRunBreakdown | undefined, language: AppLanguage): string {
  if (!runBd) return '—';
  const t = TRANSLATIONS[language];
  const parts: string[] = [];
  if (runBd.straights.length > 0) {
    parts.push(`${t.quantitiesCatStraight} ${runBd.straightLengthMeters.toFixed(2)}m (${runBd.straights.length})`);
  }
  if (runBd.reducers.length > 0) {
    parts.push(`${t.quantitiesCatReducer} ${runBd.reducers.length}`);
  }
  if (runBd.offsets.length > 0) {
    parts.push(`${t.quantitiesCatOffset} ${runBd.offsets.length}`);
  }
  if (runBd.elbowCount > 0) {
    parts.push(`${t.quantitiesCatElbow} ${runBd.elbowCount}`);
  }
  if (runBd.otherCount > 0) {
    parts.push(`${t.quantitiesCatFittings} ${runBd.otherCount}`);
  }
  return parts.length > 0 ? parts.join(' · ') : '—';
}

export function buildQuantitiesOfflineHtml(input: OfflineHtmlExportInput): {
  htmlContent: string;
  filename: string;
} {
  const {
    project,
    measurements,
    calibrations,
    pageDimensions,
    displayUnit,
    language,
    scopePageIndex,
    ductDimUnit = displayUnit === 'cm' ? 'cm' : 'mm',
  } = input;

  const t = TRANSLATIONS[language];
  const ar = language === 'ar';
  const dir = ar ? 'rtl' : 'ltr';
  const dimUnitTag = ar ? (ductDimUnit === 'cm' ? 'سم' : 'مم') : ductDimUnit;
  const safeMinClr = normalizeMinClearanceMm(input.minClearanceMm ?? DEFAULT_MIN_CLEARANCE_MM);
  const insulationEnabled = Boolean(input.insulationEnabled);
  const insulationThicknessMm = Math.max(0, input.insulationThicknessMm ?? 25);
  const sheetWidthM = input.sheetWidthM ?? DEFAULT_SHEET_WIDTH_M;
  const sheetLengthM = input.sheetLengthM ?? DEFAULT_SHEET_LENGTH_M;

  const scopeFiltered =
    scopePageIndex !== undefined
      ? measurements.filter((m) => m.pageIndex === scopePageIndex)
      : measurements;
  const filtered = input.selectedIds
    ? scopeFiltered.filter((m) => input.selectedIds!.has(m.id))
    : scopeFiltered;

  const defaultDims = pageDimensions[scopePageIndex ?? 0] ?? { width: 1000, height: 1000 };
  const summary = computeQuantitiesRowsAndTotals(
    filtered,
    calibrations,
    defaultDims.width,
    defaultDims.height,
    displayUnit,
    language,
    t.typeNames.NOTE,
    ductDimUnit,
    input.gaugeGuideline,
    {
      minClearanceMm: safeMinClr,
      insulationEnabled,
      insulationThicknessMm,
      sheetWidthM,
      sheetLengthM,
    }
  );
  const activeGuideline = normalizeGuidelineConfig(input.gaugeGuideline);

  const breakdown = buildQuantitiesBreakdown(summary.rows, language, ductDimUnit, {
    insulationEnabled,
    insulationThicknessMm,
  });

  const lenUnit = t.units[displayUnit].short;
  const areaUnit = t.areaUnits[displayUnit];
  const sqMUnit = ar ? 'م²' : 'm²';
  const meterUnit = ar ? 'م' : 'm';

  const calibratedPages = Object.values(calibrations).filter(Boolean) as PageCalibration[];
  const calBadgeText =
    calibratedPages.length > 0
      ? calibratedPages
          .slice(0, 3)
          .map(
            (c) =>
              `P${c.pageIndex + 1}: ${formatNumeric(c.realLength)} ${t.units[c.unit].short}`
          )
          .join(' · ')
      : t.uncalibratedStatus;

  const scopeLabel =
    scopePageIndex !== undefined
      ? `${ar ? 'الصفحة' : 'Page'} ${scopePageIndex + 1}`
      : `${t.quantitiesScopeAll} (${project.pageCount})`;

  const exportedAtIso = new Date().toISOString();
  const exportedAtDisplay = new Date().toLocaleString(ar ? 'ar-EG' : 'en-US');

  const safeTitle =
    project.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'ScaleMeter';

  const calcItems = (input.calculatorItems ?? []).filter(
    (c) => c.source === 'CALCULATOR' || (c.areaSqM ?? 0) > 0
  );

  const clearanceRows = summary.rows.filter((r) => Boolean(r.item.clearanceMeta));

  // Build canonical JSON payload for external calculator interoperability
  const payload: OfflineHtmlCalculatorPayload = {
    schemaVersion: '1.0',
    generator: 'ScaleMeter',
    project: {
      id: project.id,
      title: project.title,
      sourceType: project.sourceType,
      exportedAtIso,
      scope: scopePageIndex !== undefined ? 'PAGE' : 'ALL',
      ...(scopePageIndex !== undefined ? { scopePageNumber: scopePageIndex + 1 } : {}),
      pageCount: project.pageCount,
      displayUnit,
      ductDimUnit,
      insulationEnabled,
      insulationThicknessMm,
      sheetWidthM,
      sheetLengthM,
      minClearanceMm: safeMinClr,
    },
    summary: {
      totalLengthM: Number(summary.totalLength.toFixed(4)),
      totalAreaSqM: Number(summary.totalArea.toFixed(4)),
      totalGiAreaSqM: Number(summary.totalDuctGiAreaSqM.toFixed(3)),
      totalInsulationSqM: Number(summary.totalDuctInsulationSqM.toFixed(3)),
      totalWeightKg: Number(summary.totalDuctWeightKg.toFixed(2)),
      totalSheets: summary.totalDuctSheets,
      straightLengthM: Number(breakdown.totals.totalStraightLengthMeters.toFixed(3)),
      straightCount: breakdown.totals.totalStraightCount,
      reducerCount: breakdown.totals.totalReducerCount,
      offsetCount: breakdown.totals.totalOffsetCount,
      elbowCount: breakdown.totals.totalElbowCount,
      otherFittingsCount: breakdown.totals.totalOtherFittingsCount,
      clearanceCounts: { ...summary.clearanceCounts },
    },
    runs: breakdown.runs.map((r) => {
      const srcItem = filtered.find((m) => m.id === r.measurementId);
      return {
        id: r.measurementId,
        runName: r.runName,
        ...(srcItem?.groupMeta?.groupName ? { groupName: srcItem.groupMeta.groupName } : {}),
        pageNumber: r.pageNumber,
      system: r.system,
      shape: r.shape,
      widthMm: r.widthMm ?? null,
      heightMm: r.heightMm ?? null,
      diameterMm: r.diameterMm ?? null,
      gaugeLabel: r.gaugeLabel,
      lengthM: Number(r.netLengthMeters.toFixed(4)),
      lengthMm: r.netLengthMm,
      giAreaSqM: Number(r.totalGiAreaSqM.toFixed(3)),
      insulationSqM: Number(r.totalInsulationSqM.toFixed(3)),
      weightKg: Number(r.totalWeightKg.toFixed(2)),
      sheetCount: r.estimatedSheets,
      cfm: r.cfm ?? null,
      elevationMm: r.elevationMm ?? null,
      velocityMs: r.velocityMs ?? null,
      frictionPaPerM: r.frictionPaPerM ?? null,
      exportStatus: r.exportStatus ?? 'PENDING',
      };
    }),
    straights: breakdown.straights.map((s) => ({
      runId: s.measurementId,
      runName: s.runName,
      code: s.code,
      segmentName: s.name,
      system: s.system,
      shape: s.shape,
      widthMm: s.widthMm ?? null,
      heightMm: s.heightMm ?? null,
      diameterMm: s.diameterMm ?? null,
      lengthM: Number(s.lengthMeters.toFixed(4)),
      lengthMm: s.lengthMm,
      gauge: s.gaugeLabel,
      giAreaSqM: Number(s.giAreaSqM.toFixed(3)),
      insulationSqM: Number(s.insulationSqM.toFixed(3)),
      weightKg: Number(s.weightKg.toFixed(2)),
      elevationMm: s.elevationMm ?? null,
      cfm: s.cfm ?? null,
      velocityMs: s.velocityMs ?? null,
      frictionPaPerM: s.frictionPaPerM ?? null,
      riserDeltaMm: s.riserDeltaMm,
      riserLengthM: Number(s.riserLengthMeters.toFixed(3)),
      notes: s.info || s.sourceLabel,
    })),
    reducers: breakdown.reducers.map((r) => ({
      runId: r.measurementId,
      runName: r.runName,
      code: r.code,
      system: r.system,
      fromShape: r.fromShape,
      fromWidthMm: r.fromWidthMm ?? null,
      fromHeightMm: r.fromHeightMm ?? null,
      fromDiameterMm: r.fromDiameterMm ?? null,
      toShape: r.toShape,
      toWidthMm: r.toWidthMm ?? null,
      toHeightMm: r.toHeightMm ?? null,
      toDiameterMm: r.toDiameterMm ?? null,
      lengthM: Number(r.lengthMeters.toFixed(4)),
      lengthMm: r.lengthMm,
      alignment: r.alignment,
      eccentricSide: r.eccentricSide,
      gauge: r.gaugeLabel,
      giAreaSqM: Number(r.giAreaSqM.toFixed(3)),
      weightKg: Number(r.weightKg.toFixed(2)),
      info: r.info,
    })),
    offsets: breakdown.offsets.map((o) => ({
      runId: o.measurementId,
      runName: o.runName,
      code: o.code,
      system: o.system,
      shape: o.shape,
      widthMm: o.widthMm ?? null,
      heightMm: o.heightMm ?? null,
      diameterMm: o.diameterMm ?? null,
      direction: o.direction,
      depthMm: o.depthMm ?? null,
      angleDeg: o.angleDeg,
      travelM: Number(o.travelMeters.toFixed(4)),
      travelMm: o.travelMm,
      horizRunM: Number(o.horizRunMeters.toFixed(4)),
      horizRunMm: o.horizRunMm,
      gauge: o.gaugeLabel,
      giAreaSqM: Number(o.giAreaSqM.toFixed(3)),
      weightKg: Number(o.weightKg.toFixed(2)),
      info: o.info,
    })),
    elbowsAndFittings: breakdown.elbowsAndFittings.map((f) => ({
      runId: f.measurementId,
      runName: f.runName,
      code: f.code,
      system: f.system,
      category: f.category,
      fittingType: f.fittingType,
      name: f.name,
      shape: f.shape,
      widthMm: f.widthMm ?? null,
      heightMm: f.heightMm ?? null,
      diameterMm: f.diameterMm ?? null,
      angleDeg: f.angleDeg ?? null,
      radiusClMm: f.radiusClMm ?? null,
      radiusHeelMm: f.radiusHeelMm ?? null,
      arcLengthMm: f.arcLengthMm ?? null,
      connectionSize: f.connectionSize ?? null,
      elevationMm: f.elevationMm ?? null,
      cfm: f.cfm ?? null,
      note: f.note || f.info || '',
    })),
    clearances: clearanceRows.map((row) => ({
      id: row.item.id,
      pageNumber: row.item.pageIndex + 1,
      label: row.item.label || '',
      sourceKind: row.item.clearanceMeta?.sourceKind ?? '',
      targetKind: row.item.clearanceMeta?.targetKind ?? '',
      sourceLabel: row.item.clearanceMeta?.sourceLabel ?? '',
      targetLabel: row.item.clearanceMeta?.targetLabel ?? '',
      orientation: row.item.clearanceMeta?.orientation ?? '',
      trueGapMm: row.clearanceStatus?.trueGapMm ?? row.item.clearanceMeta?.trueGapMm ?? null,
      minClearanceMm: row.item.clearanceMeta
        ? resolveEffectiveMinClearanceMm(row.item.clearanceMeta, safeMinClr)
        : safeMinClr,
      rulePreset: row.item.clearanceMeta?.rulePreset ?? '',
      verticalGapMm: row.item.clearanceMeta?.verticalGapMm ?? null,
      slabElevationMm: row.item.clearanceMeta?.slabElevationMm ?? null,
      isVerticalClash: Boolean(row.item.clearanceMeta?.isVerticalClash),
      fixNote: row.item.clearanceMeta?.fixNote ?? '',
      isAutoAudit: Boolean(row.item.clearanceMeta?.isAutoAudit),
      status: row.clearanceStatus?.status ?? 'UNRATED',
      deficitMm: row.clearanceStatus?.deficitMm ?? null,
      marginMm: row.clearanceStatus?.marginMm ?? null,
    })),
    calculatorItems: calcItems.map((c) => ({
      id: c.id,
      name: c.name,
      fittingType: c.fittingType ?? '',
      specText: c.specText ?? '',
      qty: c.qty,
      unit: c.unit,
      gaugeLabel: c.gaugeLabel ?? '',
      areaSqM: Number((c.areaSqM ?? 0).toFixed(3)),
      netWeightKg: Number((c.netWeightKg ?? 0).toFixed(2)),
      jointingKg: Number((c.jointingKg ?? 0).toFixed(2)),
      totalWeightKg: Number((c.totalWeightKg ?? 0).toFixed(2)),
      sheetCount: c.sheetCount ?? 0,
    })),
    gaugeGuideline: {
      rules: activeGuideline.rules.map((r) => ({
        maxDimMm: r.maxDimMm,
        gaugeLabel: r.gaugeLabel,
      })),
      upperGaugeLabel: activeGuideline.upperGaugeLabel,
      chart: SMACNA_GAUGE_LIST,
    },
  };

  // 1. Main Summary Rows (with separate numeric W, H, D, L columns + data-* attrs)
  const mainRowsHtml = summary.rows
    .map((row: QuantitiesComputedRow, idx: number) => {
      const { item, primary, secondary, ductDetails } = row;
      const runBd = breakdown.byRunId[item.id];
      const dm = item.ductMeta;
      const gh = !dm && row.generalHvac?.hasDuctSpecs ? row.generalHvac : undefined;
      const effShape = dm?.shape ?? gh?.shape;
      const effSystem = dm?.system ?? gh?.system;
      const rowCategory = dm
        ? 'DUCT'
        : item.clearanceMeta
          ? 'CLEARANCE'
          : item.type;
      const typeLabel = dm
        ? t.toolDuct
        : item.clearanceMeta
          ? t.typeNames.CLEARANCE
          : t.typeNames[item.type];
      const desc = ductDetails ? ductDetails.mainLineDisplayName : item.label || '—';
      const ghOffSeg = gh?.segments.find((s) => s.isOffset && s.offsetDepthMm);
      const subParts = [
        item.groupMeta?.groupName && !desc.includes(item.groupMeta.groupName)
          ? item.groupMeta.groupName
          : '',
        item.cadLayerName ? `${item.cadLayerName}` : '',
        ductDetails ? ductDetails.sizeText : '',
        gh?.isReducer && gh.reducerAlignment
          ? formatReducerAlignmentShortTag(gh.reducerAlignment, language)
          : '',
        ghOffSeg && ghOffSeg.offsetDirection && ghOffSeg.offsetDepthMm
          ? `${
              ghOffSeg.offsetDirection === 'DROP'
                ? ar
                  ? 'أوفست نزول ↓'
                  : 'Offset Down ↓'
                : ghOffSeg.offsetDirection === 'RISE'
                  ? ar
                    ? 'أوفست صعود ↑'
                    : 'Offset Up ↑'
                  : ar
                    ? 'أوفست جانبي ↔'
                    : 'Lateral Offset ↔'
            } ${ghOffSeg.offsetDepthMm}mm (2×${Math.round(ghOffSeg.offsetElbowAngleDeg ?? 45)}°)`
          : '',
        dm?.notes || (secondary !== '—' ? secondary : ''),
        item.clearanceMeta
          ? `${t.clearanceRuleShortNames[item.clearanceMeta.rulePreset ?? 'WALL_DUCT']} (${resolveEffectiveMinClearanceMm(item.clearanceMeta, safeMinClr)}mm)`
          : '',
        item.clearanceMeta?.fixNote || '',
      ].filter(Boolean);
      const subText = subParts.join(' · ');
      const giOrPerim = ductDetails?.ductAreaText
        ? ductDetails.ductAreaText
        : item.type === 'AREA' && secondary !== '—'
          ? `${ar ? 'محيط:' : 'P:'} ${secondary}`
          : '—';

      const statusHtml = dm
        ? `<button type="button" class="done-toggle-btn status ${
            dm.exportStatus === 'EXPORTED' ? 'status-ok' : 'status-warn'
          }" data-done-for="${escapeHtml(item.id)}" onclick="toggleRowDone(this)">${
            dm.exportStatus === 'EXPORTED'
              ? `✓ ${escapeHtml(t.ductExportStatusDoneBadge)}`
              : `◷ ${escapeHtml(t.ductExportStatusPendingBadge)}`
          }</button>`
        : row.clearanceStatus && row.clearanceStatus.status !== 'UNRATED'
          ? row.clearanceStatus.status === 'PASS'
            ? `<span class="status status-ok">✓ ${escapeHtml(t.clearancePassLabel)}</span>`
            : row.clearanceStatus.status === 'WARN'
              ? `<span class="status status-warn">⚠ ${escapeHtml(t.clearanceWarnLabel)}</span>`
              : row.clearanceStatus.isVerticalClash
                ? `<span class="status status-clash">✕ ${escapeHtml(t.clearanceZClashLabel)}${item.clearanceMeta?.verticalGapMm !== undefined ? ` (${item.clearanceMeta.verticalGapMm}mm)` : ''}</span>`
                : `<span class="status status-clash">✕ ${escapeHtml(t.clearanceClashLabel)} (-${Math.round(row.clearanceStatus.deficitMm ?? 0)}mm)</span>`
          : '<span class="muted">—</span>';

      const isRect = effShape === 'RECTANGULAR';
      const isRound = effShape === 'ROUND' || effShape === 'FLEX';
      const endIsRect = gh?.endShape === 'RECTANGULAR';
      const endIsRound = gh?.endShape === 'ROUND' || gh?.endShape === 'FLEX';

      const formatTransitionDim = (start?: number, end?: number): string => {
        const hasStart = start !== undefined && start > 0;
        const hasEnd = end !== undefined && end > 0;
        if (hasStart && hasEnd && Math.round(start) !== Math.round(end)) {
          return `${Math.round(start)} → ${Math.round(end)}`;
        }
        if (hasStart) return `${Math.round(start)}`;
        if (hasEnd) return `${Math.round(end)}`;
        return '—';
      };

      const wCell = dm
        ? fmtDimCell(dm.widthMm, isRect)
        : gh
          ? gh.isReducer && (isRect || endIsRect)
            ? formatTransitionDim(
                isRect ? gh.widthMm : undefined,
                endIsRect ? gh.endWidthMm : undefined
              )
            : fmtDimCell(gh.widthMm, isRect)
          : '—';
      const hCell = dm
        ? fmtDimCell(dm.heightMm, isRect)
        : gh
          ? gh.isReducer && (isRect || endIsRect)
            ? formatTransitionDim(
                isRect ? gh.heightMm : undefined,
                endIsRect ? gh.endHeightMm : undefined
              )
            : fmtDimCell(gh.heightMm, isRect)
          : '—';
      const dCell = dm
        ? fmtDiaCell(dm.diameterMm, isRound)
        : gh
          ? gh.isReducer && (isRound || endIsRound)
            ? isRound &&
              endIsRound &&
              gh.diameterMm &&
              gh.endDiameterMm &&
              Math.round(gh.diameterMm) !== Math.round(gh.endDiameterMm)
              ? `Ø${Math.round(gh.diameterMm)} → Ø${Math.round(gh.endDiameterMm)}`
              : fmtDiaCell(
                  isRound ? gh.diameterMm : gh.endDiameterMm,
                  Boolean(isRound || endIsRound)
                )
            : fmtDiaCell(gh.diameterMm, isRound)
          : '—';

      const wAttrVal = dm ? (isRect ? dm.widthMm : undefined) : gh && isRect ? gh.widthMm : undefined;
      const hAttrVal = dm ? (isRect ? dm.heightMm : undefined) : gh && isRect ? gh.heightMm : undefined;
      const dAttrVal = dm ? (isRound ? dm.diameterMm : undefined) : gh && isRound ? gh.diameterMm : undefined;

      const lMeters = ductDetails?.netLengthMeters;
      const lMm = lMeters !== undefined ? Math.round(lMeters * 1000) : undefined;
      const weightCell =
        ductDetails && ductDetails.totalWeightKg > 0
          ? `${ductDetails.totalGiAreaSqM.toFixed(1)} ${sqMUnit} · ${ductDetails.totalWeightKg.toFixed(1)} kg${
              ductDetails.estimatedSheets > 0 ? ` · ${ductDetails.estimatedSheets} sh` : ''
            }${
              ductDetails.totalInsulationSqM > 0
                ? ` · Ins ${ductDetails.totalInsulationSqM.toFixed(1)}`
                : ''
            }`
          : giOrPerim;

      const dataAttrs = [
        `data-cat="${escapeHtml(rowCategory)}"`,
        `data-row-kind="${dm ? 'run' : item.clearanceMeta ? 'clearance' : 'measurement'}"`,
        strAttr('data-id', item.id),
        numAttr('data-page', item.pageIndex + 1),
        strAttr('data-run', desc),
        strAttr('data-group', item.groupMeta?.groupName),
        strAttr('data-system', effSystem),
        strAttr('data-shape', effShape),
        strAttr('data-export-status', dm?.exportStatus),
        numAttr('data-w-mm', wAttrVal),
        numAttr('data-h-mm', hAttrVal),
        numAttr('data-d-mm', dAttrVal),
        numAttr('data-end-w-mm', gh?.isReducer && endIsRect ? gh.endWidthMm : undefined),
        numAttr('data-end-h-mm', gh?.isReducer && endIsRect ? gh.endHeightMm : undefined),
        numAttr('data-end-d-mm', gh?.isReducer && endIsRound ? gh.endDiameterMm : undefined),
        numAttr('data-l-m', lMeters, 3),
        numAttr('data-l-mm', lMm),
        strAttr('data-gauge', ductDetails?.gaugeLabel),
        numAttr('data-area-sqm', ductDetails?.totalGiAreaSqM, 3),
        numAttr('data-ins-sqm', ductDetails?.totalInsulationSqM, 3),
        numAttr('data-weight-kg', ductDetails?.totalWeightKg, 2),
        numAttr('data-sheets', ductDetails?.estimatedSheets),
      ].join('');

      return `<tr class="q-row"${dataAttrs}>
        <td class="num muted">${idx + 1}</td>
        <td class="num muted">P${item.pageIndex + 1}</td>
        <td><span class="type-label">${escapeHtml(typeLabel)}</span></td>
        <td>
          <div class="row-title">${escapeHtml(desc)}</div>
          ${subText ? `<div class="row-sub">${escapeHtml(subText)}</div>` : ''}
        </td>
        <td class="num muted">${effShape ? escapeHtml(shapeShortLabel(effShape, ar)) : '—'}</td>
        <td class="num strong" dir="ltr">${escapeHtml(wCell)}</td>
        <td class="num strong" dir="ltr">${escapeHtml(hCell)}</td>
        <td class="num strong" dir="ltr">${escapeHtml(dCell)}</td>
        <td class="num strong" dir="ltr">${
          item.type === 'NOTE'
            ? '—'
            : lMeters !== undefined && lMeters > 0
              ? `${lMeters.toFixed(2)}`
              : escapeHtml(primary)
        }</td>
        <td class="muted">${escapeHtml(buildRunSpecSummary(runBd, language))}</td>
        <td>${statusHtml}</td>
        <td class="num accent" dir="ltr">${escapeHtml(weightCell)}</td>
        <td class="no-print"><input type="text" class="zone-input" data-zone-for="${escapeHtml(item.id)}" placeholder="${ar ? 'زون / دفعة' : 'Zone / Batch'}" oninput="onZoneInput(this)" /></td>
      </tr>`;
    })
    .join('\n');

  // 2. Straight Ducts Cut-List Schedule (W, H, D, L_m, L_mm)
  const straightRowsHtml = breakdown.straights
    .map((s) => {
      const isRect = s.shape === 'RECTANGULAR';
      const isRound = s.shape === 'ROUND' || s.shape === 'FLEX';
      const dataAttrs = [
        `data-cat="DUCT"`,
        `data-row-kind="straight"`,
        strAttr('data-id', s.measurementId),
        strAttr('data-run', s.runName),
        strAttr('data-code', s.code),
        strAttr('data-system', s.system),
        strAttr('data-shape', s.shape),
        numAttr('data-w-mm', isRect ? s.widthMm : undefined),
        numAttr('data-h-mm', isRect ? s.heightMm : undefined),
        numAttr('data-d-mm', isRound ? s.diameterMm : undefined),
        numAttr('data-l-m', s.lengthMeters, 3),
        numAttr('data-l-mm', s.lengthMm),
        strAttr('data-gauge', s.gaugeLabel),
        numAttr('data-area-sqm', s.giAreaSqM, 3),
        numAttr('data-ins-sqm', s.insulationSqM, 3),
        numAttr('data-weight-kg', s.weightKg, 2),
        numAttr('data-elevation-mm', s.elevationMm),
        numAttr('data-cfm', s.cfm),
        numAttr('data-friction-pa', s.frictionPaPerM, 2),
      ].join('');

      return `<tr class="q-row"${dataAttrs}>
        <td><b>${escapeHtml(s.runName)}</b></td>
        <td class="num muted">${escapeHtml(s.code)}</td>
        <td>${escapeHtml(s.name)}</td>
        <td class="num muted">${escapeHtml(shapeShortLabel(s.shape, ar))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDimCell(s.widthMm, isRect))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDimCell(s.heightMm, isRect))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDiaCell(s.diameterMm, isRound))}</td>
        <td class="num strong" dir="ltr">${s.lengthMeters.toFixed(2)}</td>
        <td class="num muted" dir="ltr">${s.lengthMm}</td>
        <td class="num" dir="ltr">${escapeHtml(s.gaugeLabel)}</td>
        <td class="num accent" dir="ltr">${s.giAreaSqM.toFixed(2)}</td>
        ${insulationEnabled ? `<td class="num" dir="ltr">${s.insulationSqM.toFixed(2)}</td>` : ''}
        <td class="num strong" dir="ltr">${s.weightKg.toFixed(1)}</td>
        <td class="num" dir="ltr">${s.elevationMm !== undefined ? s.elevationMm : '—'}</td>
        <td class="num" dir="ltr">${s.cfm ?? '—'}</td>
        <td class="muted">${escapeHtml(s.info || s.sourceLabel)}</td>
      </tr>`;
    })
    .join('\n');

  // 3. Reducers & Transitions Schedule (From W/H/D -> To W/H/D + L_m / L_mm)
  const reducerRowsHtml = breakdown.reducers
    .map((r) => {
      const fromRect = r.fromShape === 'RECTANGULAR';
      const fromRound = r.fromShape === 'ROUND' || r.fromShape === 'FLEX';
      const toRect = r.toShape === 'RECTANGULAR';
      const toRound = r.toShape === 'ROUND' || r.toShape === 'FLEX';
      const dataAttrs = [
        `data-cat="DUCT"`,
        `data-row-kind="reducer"`,
        strAttr('data-id', r.measurementId),
        strAttr('data-run', r.runName),
        strAttr('data-code', r.code),
        strAttr('data-system', r.system),
        strAttr('data-shape', r.fromShape),
        numAttr('data-w-mm', fromRect ? r.fromWidthMm : undefined),
        numAttr('data-h-mm', fromRect ? r.fromHeightMm : undefined),
        numAttr('data-d-mm', fromRound ? r.fromDiameterMm : undefined),
        numAttr('data-end-w-mm', toRect ? r.toWidthMm : undefined),
        numAttr('data-end-h-mm', toRect ? r.toHeightMm : undefined),
        numAttr('data-end-d-mm', toRound ? r.toDiameterMm : undefined),
        numAttr('data-l-m', r.lengthMeters, 3),
        numAttr('data-l-mm', r.lengthMm),
        strAttr('data-gauge', r.gaugeLabel),
        numAttr('data-area-sqm', r.giAreaSqM, 3),
        numAttr('data-weight-kg', r.weightKg, 2),
      ].join('');

      return `<tr class="q-row"${dataAttrs}>
        <td><b>${escapeHtml(r.runName)}</b></td>
        <td class="num muted">${escapeHtml(r.code)}</td>
        <td class="num" dir="ltr">${escapeHtml(fmtDimCell(r.fromWidthMm, fromRect))}</td>
        <td class="num" dir="ltr">${escapeHtml(fmtDimCell(r.fromHeightMm, fromRect))}</td>
        <td class="num" dir="ltr">${escapeHtml(fmtDiaCell(r.fromDiameterMm, fromRound))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDimCell(r.toWidthMm, toRect))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDimCell(r.toHeightMm, toRect))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDiaCell(r.toDiameterMm, toRound))}</td>
        <td class="num strong" dir="ltr">${r.lengthMeters > 0 ? r.lengthMeters.toFixed(2) : '—'}</td>
        <td class="num muted" dir="ltr">${r.lengthMm > 0 ? r.lengthMm : '—'}</td>
        <td>${escapeHtml(r.alignmentText)}</td>
        <td class="num accent" dir="ltr">${r.giAreaSqM > 0 ? `${r.giAreaSqM.toFixed(2)} · ${r.weightKg.toFixed(1)} kg` : '—'}</td>
        <td class="muted">${escapeHtml(r.info || `${r.fromSizeText} → ${r.toSizeText}`)}</td>
      </tr>`;
    })
    .join('\n');

  // 4. Offsets Schedule
  const offsetRowsHtml = breakdown.offsets
    .map((o) => {
      const isRect = o.shape === 'RECTANGULAR';
      const isRound = o.shape === 'ROUND' || o.shape === 'FLEX';
      const dataAttrs = [
        `data-cat="DUCT"`,
        `data-row-kind="offset"`,
        strAttr('data-id', o.measurementId),
        strAttr('data-run', o.runName),
        strAttr('data-code', o.code),
        strAttr('data-system', o.system),
        strAttr('data-shape', o.shape),
        numAttr('data-w-mm', isRect ? o.widthMm : undefined),
        numAttr('data-h-mm', isRect ? o.heightMm : undefined),
        numAttr('data-d-mm', isRound ? o.diameterMm : undefined),
        numAttr('data-depth-mm', o.depthMm),
        numAttr('data-angle-deg', o.angleDeg),
        numAttr('data-l-m', o.travelMeters, 3),
        numAttr('data-l-mm', o.travelMm),
        numAttr('data-area-sqm', o.giAreaSqM, 3),
        numAttr('data-weight-kg', o.weightKg, 2),
      ].join('');

      return `<tr class="q-row"${dataAttrs}>
        <td><b>${escapeHtml(o.runName)}</b></td>
        <td class="num muted">${escapeHtml(o.code)}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDimCell(o.widthMm, isRect))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDimCell(o.heightMm, isRect))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDiaCell(o.diameterMm, isRound))}</td>
        <td>${escapeHtml(o.directionText)}</td>
        <td class="num strong" dir="ltr">${escapeHtml(o.depthText)}</td>
        <td class="num" dir="ltr">2×${o.angleDeg}°</td>
        <td class="num strong" dir="ltr">${o.travelMeters > 0 ? o.travelMeters.toFixed(2) : '—'}</td>
        <td class="num" dir="ltr">${o.horizRunMeters > 0 ? o.horizRunMeters.toFixed(2) : '—'}</td>
        <td class="num accent" dir="ltr">${o.giAreaSqM > 0 ? `${o.giAreaSqM.toFixed(2)} ${sqMUnit}` : '—'}</td>
      </tr>`;
    })
    .join('\n');

  // 5. Elbows & Fittings Schedule
  const elbowRowsHtml = breakdown.elbowsAndFittings
    .map((f) => {
      const isRect = f.shape === 'RECTANGULAR';
      const isRound = f.shape === 'ROUND' || f.shape === 'FLEX';
      const dataAttrs = [
        `data-cat="DUCT"`,
        `data-row-kind="fitting"`,
        strAttr('data-id', f.measurementId),
        strAttr('data-run', f.runName),
        strAttr('data-code', f.code),
        strAttr('data-system', f.system),
        strAttr('data-shape', f.shape),
        numAttr('data-w-mm', isRect ? f.widthMm : undefined),
        numAttr('data-h-mm', isRect ? f.heightMm : undefined),
        numAttr('data-d-mm', isRound ? f.diameterMm : undefined),
        numAttr('data-angle-deg', f.angleDeg),
        numAttr('data-l-mm', f.arcLengthMm),
      ].join('');

      return `<tr class="q-row"${dataAttrs}>
        <td><b>${escapeHtml(f.runName)}</b></td>
        <td class="num muted">${escapeHtml(f.code)}</td>
        <td><b>${escapeHtml(f.name)}</b></td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDimCell(f.widthMm, isRect))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDimCell(f.heightMm, isRect))}</td>
        <td class="num strong" dir="ltr">${escapeHtml(fmtDiaCell(f.diameterMm, isRound))}</td>
        <td class="num" dir="ltr">${f.angleDeg !== undefined ? `${f.angleDeg}°` : '—'}</td>
        <td class="num" dir="ltr">${
          f.radiusClMm || f.radiusHeelMm
            ? `CL ${f.radiusClMm ?? '—'} / Heel ${f.radiusHeelMm ?? '—'} mm`
            : '—'
        }</td>
        <td class="num" dir="ltr">${f.arcLengthMm ? `${f.arcLengthMm} mm` : '—'}</td>
        <td class="muted">${escapeHtml(f.info || f.note || f.connectionSize || '—')}</td>
      </tr>`;
    })
    .join('\n');

  // 6. Per-Run Compact Cards (kept collapsible in Specs/All for quick fabrication reference)
  const perRunCardsHtml = breakdown.runs
    .map((run) => {
      const pieceRows: string[] = [];
      for (const s of run.straights) {
        pieceRows.push(`<tr>
          <td>${escapeHtml(t.quantitiesCatStraight)}</td>
          <td class="num muted">${escapeHtml(s.code)}</td>
          <td>${escapeHtml(s.name)}</td>
          <td class="num" dir="ltr">${escapeHtml(s.sizeText)} · ${escapeHtml(s.gaugeLabel)}</td>
          <td class="num strong" dir="ltr">${s.lengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}</td>
          <td class="num accent" dir="ltr">${s.giAreaSqM.toFixed(2)} ${escapeHtml(sqMUnit)} · ${s.weightKg.toFixed(1)} kg</td>
          <td class="muted">${escapeHtml(s.info || s.sourceLabel)}</td>
        </tr>`);
      }
      for (const r of run.reducers) {
        pieceRows.push(`<tr>
          <td>${escapeHtml(t.quantitiesCatReducer)}</td>
          <td class="num muted">${escapeHtml(r.code)}</td>
          <td>${escapeHtml(t.quantitiesCatReducer)}</td>
          <td class="num" dir="ltr">${escapeHtml(r.fromSizeText)} → ${escapeHtml(r.toSizeText)}</td>
          <td class="num strong" dir="ltr">${r.lengthMeters > 0 ? `${r.lengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}` : '—'}</td>
          <td class="num accent" dir="ltr">${r.giAreaSqM > 0 ? `${r.giAreaSqM.toFixed(2)} ${escapeHtml(sqMUnit)}` : '—'}</td>
          <td class="muted">${escapeHtml(r.alignmentText)}</td>
        </tr>`);
      }
      for (const o of run.offsets) {
        pieceRows.push(`<tr>
          <td>${escapeHtml(t.quantitiesCatOffset)}</td>
          <td class="num muted">${escapeHtml(o.code)}</td>
          <td>${escapeHtml(o.directionText)}</td>
          <td class="num" dir="ltr">${escapeHtml(o.sizeText)} · ${escapeHtml(o.depthText)} (2×${o.angleDeg}°)</td>
          <td class="num strong" dir="ltr">${o.travelMeters > 0 ? `${o.travelMeters.toFixed(2)} ${escapeHtml(meterUnit)}` : '—'}</td>
          <td class="num accent" dir="ltr">${o.giAreaSqM > 0 ? `${o.giAreaSqM.toFixed(2)} ${escapeHtml(sqMUnit)}` : '—'}</td>
          <td class="muted">${escapeHtml(o.info)}</td>
        </tr>`);
      }
      for (const e of [...run.elbows, ...run.otherFittings]) {
        pieceRows.push(`<tr>
          <td>${escapeHtml(e.name)}</td>
          <td class="num muted">${escapeHtml(e.code)}</td>
          <td>${escapeHtml(e.name)}</td>
          <td class="num" dir="ltr">${escapeHtml(e.sizeText)}</td>
          <td class="num" dir="ltr">${e.angleDeg !== undefined ? `${e.angleDeg}°` : '—'}</td>
          <td class="num">—</td>
          <td class="muted">${escapeHtml(e.info || '—')}</td>
        </tr>`);
      }

      return `<details class="run-card q-card"${strAttr('data-system', run.system)}${strAttr('data-shape', run.shape)}${strAttr('data-gauge', run.gaugeLabel)} open>
        <summary>
          <div class="run-head">
            <div>
              <span class="run-title">${escapeHtml(run.runName)}</span>
              <span class="run-meta">${escapeHtml(run.systemLabel)} · P${run.pageNumber} · ${escapeHtml(run.gaugeLabel)}</span>
            </div>
            <div class="run-stats" dir="ltr">
              <span>${run.netLengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}</span>
              <span class="accent">${run.totalGiAreaSqM.toFixed(1)} ${escapeHtml(sqMUnit)}</span>
              <span>${run.totalWeightKg.toFixed(1)} kg</span>
            </div>
          </div>
          <div class="row-sub">${escapeHtml(buildRunSpecSummary(run, language))}</div>
        </summary>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${ar ? 'الفئة' : 'Category'}</th>
                <th>#</th>
                <th>${ar ? 'القطعة' : 'Component'}</th>
                <th>${ar ? 'المقاس / التفاصيل' : 'Size / Spec'}</th>
                <th>${ar ? 'الطول / الزاوية' : 'Length / Angle'}</th>
                <th>${ar ? 'صاج GI / وزن' : 'GI / Wt'}</th>
                <th>${ar ? 'ملاحظات' : 'Notes'}</th>
              </tr>
            </thead>
            <tbody>${pieceRows.join('')}</tbody>
          </table>
        </div>
      </details>`;
    })
    .join('\n');

  const safeJsonScript = serializeJsonForHtmlScript(payload);

  const tabItems: Array<{ id: string; label: string; count?: number }> = [
    { id: 'all', label: ar ? 'التقرير الكامل' : 'All Sheet' },
    { id: 'summary', label: ar ? 'الملخص' : 'Summary', count: summary.rows.length },
    { id: 'matrix', label: ar ? 'مصفوفة المقاسات والجيج' : 'Size & Gauge Matrix' },
    { id: 'straights', label: ar ? 'الدكت المستقيم' : 'Straight Ducts', count: breakdown.straights.length },
    {
      id: 'transitions',
      label: ar ? 'النقاصات والأوفست' : 'Reducers & Offsets',
      count: breakdown.reducers.length + breakdown.offsets.length,
    },
    { id: 'fittings', label: ar ? 'الأكواع والقطع' : 'Elbows & Fittings', count: breakdown.elbowsAndFittings.length },
    { id: 'specs', label: ar ? 'الخلوص والمواصفات' : 'Clearances & Specs' },
  ];

  const htmlContent = `<!DOCTYPE html>
<html lang="${ar ? 'ar' : 'en'}" dir="${dir}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(project.title)} — ${escapeHtml(t.quantitiesTitle)}</title>
  <script type="application/json" id="scalemeter-duct-data">${safeJsonScript}</script>
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --header-bg: #0f172a;
      --border: #cbd5e1;
      --border-soft: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --accent: #0284c7;
      --ok: #16a34a;
      --warn: #d97706;
      --clash: #dc2626;
      --mono: ui-monospace, "Cascadia Mono", Consolas, "Liberation Mono", monospace;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 20px;
      background: var(--bg);
      color: var(--text);
      font-family: system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif;
      font-size: 13px;
      line-height: 1.45;
    }
    .container { max-width: 1280px; margin: 0 auto; }
    .report-header {
      background: var(--header-bg);
      color: #f8fafc;
      border-radius: 10px;
      padding: 16px 20px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 14px;
      margin-bottom: 14px;
    }
    .report-header h1 {
      margin: 0 0 4px;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .meta-line {
      font-size: 12px;
      color: #cbd5e1;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .kpi-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .kpi-cell {
      background: var(--surface);
      border: 1px solid var(--border-soft);
      border-radius: 8px;
      padding: 10px 14px;
    }
    .kpi-label {
      display: block;
      font-size: 11px;
      color: var(--muted);
      margin-bottom: 3px;
    }
    .kpi-value {
      font-family: var(--mono);
      font-size: 16px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      color: var(--text);
    }
    .kpi-value.accent { color: var(--accent); }
    .control-bar {
      background: var(--surface);
      border: 1px solid var(--border-soft);
      border-radius: 8px;
      padding: 10px 12px;
      margin-bottom: 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .tab-row {
      display: flex;
      flex-wrap: nowrap;
      overflow-x: auto;
      gap: 6px;
      padding-bottom: 2px;
    }
    .tab-btn {
      border: 1px solid var(--border-soft);
      background: #f8fafc;
      color: var(--muted);
      padding: 7px 12px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      min-height: 34px;
      transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
    }
    .tab-btn:hover { color: var(--text); border-color: var(--border); }
    .tab-btn.active {
      background: var(--header-bg);
      color: #ffffff;
      border-color: var(--header-bg);
    }
    .filter-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      justify-content: space-between;
    }
    .filter-row input {
      flex: 1 1 220px;
      min-height: 36px;
      padding: 6px 12px;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 12.5px;
      color: var(--text);
      background: #ffffff;
    }
    .btn-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .btn {
      border: 1px solid var(--border);
      background: #ffffff;
      color: var(--text);
      padding: 6px 12px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      min-height: 34px;
      transition: background-color 140ms ease, border-color 140ms ease;
    }
    .btn:hover { background: #f1f5f9; }
    .btn.active { background: var(--header-bg); color: #ffffff; border-color: var(--header-bg); }
    .btn-primary { background: var(--accent); color: #ffffff; border-color: var(--accent); }
    .btn-primary:hover { background: #0369a1; border-color: #0369a1; }
    .btn-dark { background: rgba(255,255,255,0.12); color: #ffffff; border-color: rgba(255,255,255,0.24); }
    .btn-dark:hover { background: rgba(255,255,255,0.2); }
    section.panel {
      background: var(--surface);
      border: 1px solid var(--border-soft);
      border-radius: 8px;
      padding: 14px 16px;
      margin-bottom: 14px;
    }
    .panel-head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: baseline;
      gap: 8px;
      margin: 0 0 10px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--border-soft);
    }
    .panel-head h2 {
      margin: 0;
      font-size: 14.5px;
      font-weight: 700;
      color: var(--text);
    }
    .panel-sub {
      font-size: 11.5px;
      color: var(--muted);
    }
    .table-wrap { overflow-x: auto; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    th, td {
      padding: 7px 9px;
      border-bottom: 1px solid var(--border-soft);
      text-align: start;
      vertical-align: middle;
    }
    th {
      background: #f1f5f9;
      color: #334155;
      font-weight: 700;
      font-size: 11px;
      white-space: nowrap;
      position: sticky;
      top: 0;
    }
    th.num, td.num {
      text-align: right;
      font-family: var(--mono);
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    tr:hover td { background: #f8fafc; }
    .strong { font-weight: 700; }
    .accent { color: var(--accent); font-weight: 700; }
    .muted { color: var(--muted); }
    .type-label { font-weight: 600; color: var(--text); }
    .row-title { font-weight: 600; color: var(--text); }
    .row-sub { font-size: 11px; color: var(--muted); margin-top: 1px; }
    .status { font-weight: 700; font-size: 11.5px; white-space: nowrap; }
    .status-ok { color: var(--ok); }
    .status-warn { color: var(--warn); }
    .status-clash { color: var(--clash); }
    .run-card {
      border: 1px solid var(--border-soft);
      border-radius: 8px;
      padding: 10px 12px;
      margin-bottom: 10px;
      background: var(--surface);
      break-inside: avoid;
    }
    .run-card summary { cursor: pointer; list-style: none; margin-bottom: 6px; }
    .run-head { display: flex; justify-content: space-between; align-items: center; gap: 10px; flex-wrap: wrap; }
    .run-title { font-size: 13.5px; font-weight: 700; margin-inline-end: 8px; }
    .run-meta { font-size: 11.5px; color: var(--muted); }
    .run-stats { display: flex; gap: 12px; font-family: var(--mono); font-variant-numeric: tabular-nums; font-weight: 700; font-size: 12.5px; }
    .tab-hidden { display: none !important; }
    .hidden-row { display: none !important; }
    .group-collapsed { display: none !important; }
    .copy-feedback { font-size: 11.5px; color: #7dd3fc; font-weight: 600; min-width: 60px; }
    .org-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      padding-top: 6px;
      border-top: 1px solid var(--border-soft);
    }
    .org-field {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      font-size: 11.5px;
      color: var(--muted);
      font-weight: 600;
    }
    .org-field select, .mx-controls input {
      min-height: 32px;
      padding: 4px 8px;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 12px;
      background: #ffffff;
      color: var(--text);
    }
    .subtotals-bar {
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
      align-items: center;
      padding: 6px 10px;
      border-radius: 6px;
      background: #f8fafc;
      border: 1px solid var(--border-soft);
      font-size: 12px;
      color: var(--muted);
      font-variant-numeric: tabular-nums;
    }
    .subtotals-bar b { color: var(--text); }
    .zone-input {
      width: 108px;
      min-height: 28px;
      padding: 3px 6px;
      border: 1px solid var(--border);
      border-radius: 5px;
      font-size: 11.5px;
      background: #ffffff;
      color: var(--text);
    }
    .done-toggle-btn {
      background: transparent;
      border: 1px solid var(--border-soft);
      border-radius: 5px;
      padding: 3px 7px;
      cursor: pointer;
    }
    .done-toggle-btn:hover { background: #f1f5f9; }
    .q-group-header td {
      background: #e2e8f0;
      padding: 0;
      border-bottom: 1px solid var(--border);
    }
    .group-toggle-btn {
      width: 100%;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 7px 10px;
      border: none;
      background: transparent;
      color: var(--text);
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      text-align: start;
    }
    .group-toggle-btn:hover { background: #cbd5e1; }
    .grp-metrics {
      font-family: var(--mono);
      font-variant-numeric: tabular-nums;
      font-size: 11.5px;
      color: var(--accent);
    }
    .mx-controls {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      margin-bottom: 10px;
    }
    .mx-controls label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
    }
    .mx-controls input { width: 76px; font-family: var(--mono); font-variant-numeric: tabular-nums; }
    .mx-gauge-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 8px;
      margin-bottom: 12px;
    }
    .mx-gauge-card {
      border: 1px solid var(--border-soft);
      border-radius: 6px;
      padding: 8px 10px;
      background: #f8fafc;
    }
    .mx-gauge-total { background: #f0f9ff; border-color: #bae6fd; }
    .mx-g-title { font-size: 12px; font-weight: 700; margin-bottom: 2px; }
    .mx-g-nums { font-size: 11.5px; font-family: var(--mono); font-variant-numeric: tabular-nums; color: var(--muted); }
    .mx-g-nums b { color: var(--text); }
    .mx-row { cursor: pointer; }
    .mx-row:hover td { background: #f0f9ff; }
    .ai-panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px 14px;
      margin-bottom: 14px;
    }
    .ai-header {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 8px;
    }
    .ai-title { font-size: 14px; font-weight: 700; color: var(--text); }
    .ai-sub { font-size: 11.5px; color: var(--muted); }
    .ai-prompts {
      display: flex;
      flex-wrap: nowrap;
      overflow-x: auto;
      gap: 6px;
      padding-bottom: 6px;
      margin-bottom: 8px;
    }
    .ai-input-row {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-bottom: 10px;
    }
    .ai-input-row input {
      flex: 1 1 240px;
      min-height: 36px;
      padding: 6px 12px;
      border: 1px solid var(--border);
      border-radius: 6px;
      font-size: 12.5px;
      color: var(--text);
      background: #ffffff;
    }
    .ai-card {
      border: 1px solid var(--border-soft);
      border-radius: 6px;
      padding: 10px 12px;
      background: #f8fafc;
    }
    .ai-card-title { font-size: 12.5px; font-weight: 700; color: var(--text); margin-bottom: 4px; }
    .ai-card-body p { margin: 4px 0; font-size: 12px; }
    .ai-list { margin: 6px 0; padding-inline-start: 18px; font-size: 12px; }
    .ai-list li { margin-bottom: 3px; font-variant-numeric: tabular-nums; }
    .ai-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .ai-mini-inputs { display: flex; flex-wrap: wrap; gap: 10px; margin: 6px 0; }
    .ai-mini-inputs label { display: inline-flex; align-items: center; gap: 5px; font-size: 11.5px; font-weight: 600; }
    .ai-mini-inputs input { width: 80px; min-height: 30px; padding: 3px 6px; border: 1px solid var(--border); border-radius: 5px; font-family: var(--mono); }
    @media (max-width: 768px) {
      body { padding: 10px; }
      .report-header { padding: 14px; }
      .btn, .tab-btn { min-height: 40px; }
      .org-field select { min-height: 38px; }
    }
    @media print {
      body { background: #ffffff; padding: 0; font-size: 11px; }
      .no-print { display: none !important; }
      .tab-hidden { display: block !important; }
      section.panel, .kpi-cell, .run-card { border-color: #cbd5e1; break-inside: avoid-page; }
      th { position: static; background: #f1f5f9 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="report-header">
      <div>
        <h1>${escapeHtml(project.title)} — ${escapeHtml(t.quantitiesTitle)}</h1>
        <div class="meta-line">
          <span>${ar ? 'النطاق:' : 'Scope:'} <b>${escapeHtml(scopeLabel)}</b></span>
          <span aria-hidden="true">·</span>
          <span>${ar ? 'المقياس:' : 'Scale:'} <b>${escapeHtml(calBadgeText)}</b></span>
          <span aria-hidden="true">·</span>
          <span>${ar ? 'الوحدة:' : 'Units:'} <b>${escapeHtml(lenUnit)} / ${escapeHtml(dimUnitTag)}</b></span>
          <span aria-hidden="true">·</span>
          <span>${escapeHtml(exportedAtDisplay)}</span>
        </div>
      </div>
      <div class="no-print btn-group">
        <button type="button" class="btn btn-dark" onclick="exportOfflineCsv()">${ar ? 'تصدير CSV (W-H-L)' : 'Export CSV'}</button>
        <button type="button" class="btn btn-dark" onclick="downloadEmbeddedJson()">${ar ? 'تنزيل JSON' : 'Download JSON'}</button>
        <button type="button" class="btn btn-dark" onclick="copyEmbeddedJson(this)">${ar ? 'نسخ JSON' : 'Copy JSON'}</button>
        <button type="button" class="btn btn-primary" onclick="window.print()">${ar ? 'طباعة / PDF' : 'Print / Save PDF'}</button>
      </div>
    </header>

    <div class="kpi-strip">
      <div class="kpi-cell">
        <span class="kpi-label">${escapeHtml(t.quantitiesCatStraight)} (${breakdown.totals.totalStraightCount})</span>
        <span class="kpi-value accent" dir="ltr">${breakdown.totals.totalStraightLengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}</span>
      </div>
      <div class="kpi-cell">
        <span class="kpi-label">${escapeHtml(t.quantitiesTotalGiArea)}</span>
        <span class="kpi-value accent" dir="ltr">${summary.totalDuctGiAreaSqM.toFixed(1)} ${escapeHtml(sqMUnit)}</span>
      </div>
      <div class="kpi-cell">
        <span class="kpi-label">${ar ? 'وزن الصاج والألواح' : 'GI Weight & Sheets'}</span>
        <span class="kpi-value" dir="ltr">${summary.totalDuctWeightKg.toFixed(1)} kg · ${summary.totalDuctSheets} sh</span>
      </div>
      <div class="kpi-cell">
        <span class="kpi-label">${ar ? 'النقاصات / الأوفست / الأكواع' : 'Reducers · Offsets · Elbows'}</span>
        <span class="kpi-value" dir="ltr">${breakdown.totals.totalReducerCount} · ${breakdown.totals.totalOffsetCount} · ${breakdown.totals.totalElbowCount}</span>
      </div>
      <div class="kpi-cell">
        <span class="kpi-label">${
          summary.totalDuctInsulationSqM > 0
            ? escapeHtml(t.ductInsulLabel)
            : escapeHtml(t.quantitiesTotalLength)
        }</span>
        <span class="kpi-value" dir="ltr">${
          summary.totalDuctInsulationSqM > 0
            ? `${summary.totalDuctInsulationSqM.toFixed(1)} ${escapeHtml(sqMUnit)}`
            : `${escapeHtml(formatNumeric(summary.totalLength))} ${escapeHtml(lenUnit)}`
        }</span>
      </div>
      <div class="kpi-cell">
        <span class="kpi-label">${
          clearanceRows.length > 0
            ? ar
              ? 'فحص الخلوص'
              : 'Clearances (P / W / C)'
            : escapeHtml(t.quantitiesTotalArea)
        }</span>
        <span class="kpi-value" dir="ltr">${
          clearanceRows.length > 0
            ? `${summary.clearanceCounts.pass} / ${summary.clearanceCounts.warn} / ${summary.clearanceCounts.clash}`
            : `${escapeHtml(formatNumeric(summary.totalArea))} ${escapeHtml(areaUnit)}`
        }</span>
      </div>
    </div>

    <div class="control-bar no-print">
      <div class="tab-row" role="tablist">
        ${tabItems
          .map(
            (tab, i) => `<button type="button" class="tab-btn${i === 0 ? ' active' : ''}" data-tab-btn="${tab.id}" onclick="setReportTab('${tab.id}', this)">${escapeHtml(tab.label)}${tab.count !== undefined ? ` (${tab.count})` : ''}</button>`
          )
          .join('')}
      </div>
      <div class="filter-row">
        <input id="q-search" type="search" placeholder="${escapeHtml(t.quantitiesSearchPlaceholder)}" oninput="filterReport()" />
        <div class="btn-group">
          <button type="button" class="btn active" data-filter="ALL" onclick="setCatFilter('ALL', this)">${escapeHtml(t.quantitiesFilterAll)}</button>
          <button type="button" class="btn" data-filter="DUCT" onclick="setCatFilter('DUCT', this)">${escapeHtml(t.quantitiesFilterDucts)}</button>
          <button type="button" class="btn" data-filter="CLEARANCE" onclick="setCatFilter('CLEARANCE', this)">${escapeHtml(t.quantitiesFilterClearance)}</button>
          <button type="button" class="btn" data-filter="DISTANCE" onclick="setCatFilter('DISTANCE', this)">${escapeHtml(t.typeNames.DISTANCE)}</button>
          <button type="button" class="btn" data-filter="AREA" onclick="setCatFilter('AREA', this)">${escapeHtml(t.typeNames.AREA)}</button>
          <button type="button" class="btn" onclick="toggleAllRuns(true)">${escapeHtml(t.quantitiesExpandAllBtn)}</button>
          <button type="button" class="btn" onclick="toggleAllRuns(false)">${escapeHtml(t.quantitiesCollapseAllBtn)}</button>
        </div>
      </div>
      <div class="org-row">
        <label class="org-field">${ar ? 'النظام:' : 'System:'}
          <select id="f-system" onchange="filterReport()">
            <option value="ALL">${ar ? 'الكل' : 'All'}</option>
          </select>
        </label>
        <label class="org-field">${ar ? 'الشكل:' : 'Shape:'}
          <select id="f-shape" onchange="filterReport()">
            <option value="ALL">${ar ? 'الكل' : 'All'}</option>
            <option value="RECTANGULAR">${ar ? 'مستطيل' : 'Rectangular'}</option>
            <option value="ROUND">${ar ? 'دائري' : 'Round'}</option>
            <option value="FLEX">${ar ? 'فليكس' : 'Flex'}</option>
          </select>
        </label>
        <label class="org-field">${ar ? 'الجيج:' : 'Gauge:'}
          <select id="f-gauge" onchange="filterReport()">
            <option value="ALL">${ar ? 'الكل' : 'All'}</option>
          </select>
        </label>
        <label class="org-field">${ar ? 'تجميع:' : 'Group:'}
          <select id="f-group" onchange="filterReport()">
            <option value="NONE">${ar ? 'بدون تجميع' : 'Flat List'}</option>
            <option value="SYSTEM">${ar ? 'النظام' : 'System'}</option>
            <option value="GAUGE">${ar ? 'الجيج (Gauge)' : 'Gauge'}</option>
            <option value="SHAPE">${ar ? 'الشكل' : 'Shape'}</option>
            <option value="GROUP">${ar ? 'المجموعة' : 'Run Group'}</option>
            <option value="ZONE">${ar ? 'المنطقة / الزون' : 'Zone / Batch'}</option>
            <option value="STATUS">${ar ? 'الحالة' : 'Status'}</option>
          </select>
        </label>
        <label class="org-field">${ar ? 'ترتيب:' : 'Sort:'}
          <select id="f-sort" onchange="filterReport()">
            <option value="DEFAULT">${ar ? 'الافتراضي' : 'Default Order'}</option>
            <option value="WEIGHT_DESC">${ar ? 'الوزن (الأثقل)' : 'Weight (High→Low)'}</option>
            <option value="AREA_DESC">${ar ? 'مساحة GI' : 'GI Area (High→Low)'}</option>
            <option value="LENGTH_DESC">${ar ? 'الطول (الأطول)' : 'Length (High→Low)'}</option>
            <option value="SIZE_DESC">${ar ? 'المقاس (الأكبر)' : 'Largest Duct Size'}</option>
            <option value="NAME_ASC">${ar ? 'الاسم (أ-ي)' : 'Label (A→Z)'}</option>
          </select>
        </label>
        <button type="button" id="btn-reset-filters" class="btn" onclick="resetAllFilters()">${ar ? 'إعادة ضبط' : 'Reset'}</button>
        <button type="button" id="btn-ai-toggle" class="btn active" onclick="toggleAiPanel()">${ar ? 'المساعد الذكي (مجاني)' : 'Offline AI Organizer'}</button>
      </div>
      <div id="filtered-subtotals-bar" class="subtotals-bar"></div>
    </div>

    <section id="offline-ai-panel" class="ai-panel no-print">
      <div class="ai-header">
        <div>
          <div class="ai-title">${ar ? 'المساعد الذكي المجاني لتنظيم وتجميع الكميات' : 'Free Offline AI Organizer & Sheet Planner'}</div>
          <div class="ai-sub">${ar ? 'مجاني 100% · يعمل محلياً بدون إنترنت أو مفاتيح API مباشرة على بيانات المشروع' : '100% Free · Zero Internet · Analyzes embedded project data directly in your browser'}</div>
        </div>
        <button type="button" class="btn" onclick="toggleAiPanel()">${ar ? 'طي / إظهار' : 'Hide / Show'}</button>
      </div>
      <div class="ai-prompts">
        <button type="button" class="btn" onclick="askAiQuick('${ar ? 'اجمع حسب الجيج' : 'group by gauge'}')">${ar ? 'تجميع حسب الجيج' : 'Group by Gauge'}</button>
        <button type="button" class="btn" onclick="askAiQuick('${ar ? 'تغذية فقط' : 'supply only'}')">${ar ? 'تغذية فقط' : 'Supply Only'}</button>
        <button type="button" class="btn" onclick="askAiQuick('${ar ? 'رتب حسب الوزن' : 'heaviest first'}')">${ar ? 'الأثقل أولاً' : 'Heaviest First'}</button>
        <button type="button" class="btn" onclick="askAiQuick('${ar ? 'خطة الألواح هالك 15%' : 'sheet cut plan waste 15%'}')">${ar ? 'ألواح الصاج (هالك 15%)' : 'Sheet Plan (15% Waste)'}</button>
        <button type="button" class="btn" onclick="askAiQuick('${ar ? 'فحص التعارضات والملاحظات' : 'audit clashes and issues'}')">${ar ? 'فحص هندسي وتعارضات' : 'Engineering Audit'}</button>
        <button type="button" class="btn" onclick="askAiQuick('${ar ? 'حاسبة التكلفة والوزن' : 'material cost estimator'}')">${ar ? 'حاسبة التكلفة' : 'Cost Estimator'}</button>
        <button type="button" class="btn" onclick="askAiQuick('${ar ? 'تقسيم زونات تلقائي' : 'auto organize zones'}')">${ar ? 'تقسيم زونات تلقائي' : 'Auto Zones'}</button>
      </div>
      <div class="ai-input-row">
        <input id="ai-prompt-input" type="search" placeholder="${ar ? 'اكتب طلباً مثل: اجمع حسب الجيج، هالك 12%، تغذية >800mm، سعر الكيلو 14، فحص...' : 'Ask anything: group by gauge, supply only, >800mm, waste 15%, price 12, audit clashes...'}" onkeydown="if(event.key==='Enter'){event.preventDefault();runOfflineAiPrompt();}" />
        <button type="button" class="btn btn-primary" onclick="runOfflineAiPrompt()">${ar ? 'تنفيذ / تحليل' : 'Ask Offline AI'}</button>
      </div>
      <div id="ai-output"></div>
    </section>

    <section class="panel report-section" data-section="matrix">
      <div class="panel-head">
        <h2>${ar ? 'مصفوفة تجميع المقاسات والجيج (تلقائي)' : 'Consolidated Size & Gauge Matrix'}</h2>
        <span class="panel-sub">${ar ? 'انقر على أي مقاس لفلترة جدول الملخص مباشرة · يتحدث فورياً مع نسبة الهالك' : 'Click any size row to filter Summary · Live waste & sheet recalculation'}</span>
      </div>
      <div class="mx-controls no-print">
        <label>${ar ? 'نسبة الهالك %:' : 'Waste %:'}
          <input id="mx-waste" type="number" min="0" max="50" step="1" value="10" oninput="renderMatrixTab()" />
        </label>
        <label>${ar ? 'مساحة اللوح (م²):' : 'Sheet Area (m²):'}
          <input id="mx-sheet-area" type="number" min="0.5" max="20" step="0.05" value="${(sheetWidthM * sheetLengthM).toFixed(2)}" oninput="renderMatrixTab()" />
        </label>
        <button type="button" class="btn btn-primary" onclick="exportMatrixCsv()">${ar ? 'تصدير CSV المصفوفة' : 'Export Matrix CSV'}</button>
      </div>
      <div id="mx-gauge-summary" class="mx-gauge-grid"></div>
      <div class="table-wrap">
        <table data-schedule="matrix">
          <thead>
            <tr>
              <th>${ar ? 'النظام' : 'System'}</th>
              <th>${ar ? 'الشكل' : 'Shape'}</th>
              <th>${ar ? 'المقاس' : 'Size'}</th>
              <th class="num">${ar ? 'الجيج' : 'Gauge'}</th>
              <th class="num">${ar ? 'القطع' : 'Pieces'}</th>
              <th class="num">L (${escapeHtml(meterUnit)})</th>
              <th class="num">${ar ? 'GI مع الهالك' : 'Gross GI'} (${escapeHtml(sqMUnit)})</th>
              <th class="num">${ar ? 'الوزن (kg)' : 'Weight (kg)'}</th>
              <th class="num">${ar ? 'الألواح' : 'Sheets'}</th>
            </tr>
          </thead>
          <tbody id="mx-size-tbody"></tbody>
        </table>
      </div>
    </section>

    <section class="panel report-section" data-section="summary">
      <div class="panel-head">
        <h2>${escapeHtml(t.quantitiesTitle)} (${summary.rows.length})</h2>
        <span class="panel-sub">${ar ? 'الأبعاد W / H / D بالملم والطول L بالمتر' : 'Dimensions W / H / D in mm · Length L in m'}</span>
      </div>
      <div class="table-wrap">
        <table data-schedule="summary">
          <thead>
            <tr>
              <th class="num">#</th>
              <th class="num">${ar ? 'ص' : 'Pg'}</th>
              <th>${escapeHtml(t.quantitiesColType)}</th>
              <th>${escapeHtml(t.quantitiesColLabel)}</th>
              <th class="num">${ar ? 'الشكل' : 'Shape'}</th>
              <th class="num">W (mm)</th>
              <th class="num">H (mm)</th>
              <th class="num">D (mm)</th>
              <th class="num">L (${escapeHtml(meterUnit)})</th>
              <th>${escapeHtml(t.quantitiesBreakdownTitle)}</th>
              <th>${ar ? 'الحالة' : 'Status'}</th>
              <th class="num">${ar ? 'صاج GI / وزن' : 'GI / Weight'}</th>
              <th class="no-print">${ar ? 'الزون / الدفعة' : 'Zone / Batch'}</th>
            </tr>
          </thead>
          <tbody>${mainRowsHtml || `<tr><td colspan="13" class="muted">${escapeHtml(t.quantitiesEmpty)}</td></tr>`}</tbody>
        </table>
      </div>
    </section>

    ${
      breakdown.straights.length > 0
        ? `<section class="panel report-section" data-section="straights">
      <div class="panel-head">
        <h2>${escapeHtml(t.quantitiesHtmlStraightSchedule)} (${breakdown.straights.length})</h2>
        <span class="panel-sub" dir="ltr">${breakdown.totals.totalStraightLengthMeters.toFixed(2)} ${escapeHtml(meterUnit)} · ${breakdown.totals.totalGiAreaSqM.toFixed(1)} ${escapeHtml(sqMUnit)}</span>
      </div>
      <div class="table-wrap">
        <table data-schedule="straights">
          <thead>
            <tr>
              <th>${ar ? 'الخط الرئيسي' : 'Main Line'}</th>
              <th class="num">#</th>
              <th>${ar ? 'القطعة' : 'Segment'}</th>
              <th class="num">${ar ? 'الشكل' : 'Shape'}</th>
              <th class="num">W (mm)</th>
              <th class="num">H (mm)</th>
              <th class="num">D (mm)</th>
              <th class="num">L (m)</th>
              <th class="num">L (mm)</th>
              <th class="num">${ar ? 'الجيج' : 'Gauge'}</th>
              <th class="num">GI (${escapeHtml(sqMUnit)})</th>
              ${insulationEnabled ? `<th class="num">Ins (${escapeHtml(sqMUnit)})</th>` : ''}
              <th class="num">${ar ? 'الوزن (kg)' : 'Wt (kg)'}</th>
              <th class="num">EL</th>
              <th class="num">CFM</th>
              <th>${ar ? 'ملاحظات' : 'Notes'}</th>
            </tr>
          </thead>
          <tbody>${straightRowsHtml}</tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      breakdown.reducers.length > 0
        ? `<section class="panel report-section" data-section="transitions">
      <div class="panel-head">
        <h2>${escapeHtml(t.quantitiesHtmlReducerSchedule)} (${breakdown.reducers.length})</h2>
        <span class="panel-sub">${ar ? 'أبعاد البداية والنهاية بالملم' : 'Start W/H/D → End W/H/D (mm)'}</span>
      </div>
      <div class="table-wrap">
        <table data-schedule="reducers">
          <thead>
            <tr>
              <th>${ar ? 'الخط الرئيسي' : 'Main Line'}</th>
              <th class="num">#</th>
              <th class="num">From W</th>
              <th class="num">From H</th>
              <th class="num">From D</th>
              <th class="num">To W</th>
              <th class="num">To H</th>
              <th class="num">To D</th>
              <th class="num">L (m)</th>
              <th class="num">L (mm)</th>
              <th>${escapeHtml(t.ductReducerAlignLabel)}</th>
              <th class="num">${ar ? 'صاج / وزن' : 'GI / Wt'}</th>
              <th>${ar ? 'التفاصيل' : 'Details'}</th>
            </tr>
          </thead>
          <tbody>${reducerRowsHtml}</tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      breakdown.offsets.length > 0
        ? `<section class="panel report-section" data-section="transitions">
      <div class="panel-head">
        <h2>${escapeHtml(t.quantitiesHtmlOffsetSchedule)} (${breakdown.offsets.length})</h2>
        <span class="panel-sub">${ar ? 'العمق وطول المسار بالملم والمتر' : 'W/H/D (mm) · Depth & Travel Length'}</span>
      </div>
      <div class="table-wrap">
        <table data-schedule="offsets">
          <thead>
            <tr>
              <th>${ar ? 'الخط الرئيسي' : 'Main Line'}</th>
              <th class="num">#</th>
              <th class="num">W (mm)</th>
              <th class="num">H (mm)</th>
              <th class="num">D (mm)</th>
              <th>${escapeHtml(t.quantitiesOffsetDirLabel)}</th>
              <th class="num">${ar ? 'العمق' : 'Depth'}</th>
              <th class="num">${escapeHtml(t.quantitiesOffsetAngleLabel)}</th>
              <th class="num">${escapeHtml(t.quantitiesOffsetTravelLabel)} (m)</th>
              <th class="num">${escapeHtml(t.quantitiesOffsetRunLabel)} (m)</th>
              <th class="num">GI (${escapeHtml(sqMUnit)})</th>
            </tr>
          </thead>
          <tbody>${offsetRowsHtml}</tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      breakdown.elbowsAndFittings.length > 0
        ? `<section class="panel report-section" data-section="fittings">
      <div class="panel-head">
        <h2>${escapeHtml(t.quantitiesHtmlElbowSchedule)} (${breakdown.elbowsAndFittings.length})</h2>
        <span class="panel-sub">${ar ? 'الزوايا ونصف القطر وطول القوس' : 'Angles, Centerline/Heel Radii & Arc Length'}</span>
      </div>
      <div class="table-wrap">
        <table data-schedule="fittings">
          <thead>
            <tr>
              <th>${ar ? 'الخط الرئيسي' : 'Main Line'}</th>
              <th class="num">#</th>
              <th>${ar ? 'القطعة / الكوع' : 'Fitting'}</th>
              <th class="num">W (mm)</th>
              <th class="num">H (mm)</th>
              <th class="num">D (mm)</th>
              <th class="num">${ar ? 'الزاوية' : 'Angle'}</th>
              <th class="num">${ar ? 'نصف القطر' : 'Radius (CL / Heel)'}</th>
              <th class="num">${ar ? 'طول القوس' : 'Arc'}</th>
              <th>${ar ? 'التفاصيل' : 'Details'}</th>
            </tr>
          </thead>
          <tbody>${elbowRowsHtml}</tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      calcItems.length > 0
        ? `<section class="panel report-section" data-section="specs">
      <div class="panel-head">
        <h2>${ar ? 'بنود الحاسبة المضافة للطلبية' : 'Calculator Project Takeoff Items'} (${calcItems.length})</h2>
      </div>
      <div class="table-wrap">
        <table data-schedule="calculator">
          <thead>
            <tr>
              <th>${ar ? 'البند' : 'Item'}</th>
              <th>${ar ? 'المواصفات' : 'Spec'}</th>
              <th class="num">${ar ? 'الكمية' : 'Qty'}</th>
              <th class="num">${ar ? 'الجيج' : 'Gauge'}</th>
              <th class="num">GI (${escapeHtml(sqMUnit)})</th>
              <th class="num">${ar ? 'الوزن (kg)' : 'Wt (kg)'}</th>
              <th class="num">${ar ? 'الألواح' : 'Sheets'}</th>
            </tr>
          </thead>
          <tbody>
            ${calcItems
              .map(
                (c) => `<tr class="q-row" data-cat="DUCT" data-row-kind="calculator"${strAttr('data-id', c.id)}${strAttr('data-gauge', c.gaugeLabel)}${numAttr('data-qty', c.qty)}${numAttr('data-area-sqm', c.areaSqM, 3)}${numAttr('data-weight-kg', c.totalWeightKg, 2)}${numAttr('data-sheets', c.sheetCount)}>
                <td><b>${escapeHtml(c.name)}</b></td>
                <td class="muted">${escapeHtml(c.specText || '—')}</td>
                <td class="num" dir="ltr">${c.qty}</td>
                <td class="num" dir="ltr">${escapeHtml(c.gaugeLabel || '—')}</td>
                <td class="num accent" dir="ltr">${c.areaSqM !== undefined ? c.areaSqM.toFixed(2) : '—'}</td>
                <td class="num strong" dir="ltr">${c.totalWeightKg !== undefined ? c.totalWeightKg.toFixed(1) : '—'}</td>
                <td class="num" dir="ltr">${c.sheetCount !== undefined ? c.sheetCount : '—'}</td>
              </tr>`
              )
              .join('\n')}
          </tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      breakdown.runs.length > 0
        ? `<section class="panel report-section" data-section="specs">
      <div class="panel-head">
        <h2>${escapeHtml(t.quantitiesBreakdownTitle)} (${breakdown.runs.length})</h2>
      </div>
      ${perRunCardsHtml}
    </section>`
        : ''
    }

    ${
      clearanceRows.length > 0
        ? `<section class="panel report-section" data-section="specs">
      <div class="panel-head">
        <h2>${ar ? 'جدول فحص الخلوص والتعارضات ثلاثية الأبعاد' : 'Clearance &amp; 3D Elevation Clash Schedule'} (${clearanceRows.length})</h2>
        <span class="panel-sub" dir="ltr">PASS ${summary.clearanceCounts.pass} · TIGHT ${summary.clearanceCounts.warn} · CLASH ${summary.clearanceCounts.clash}</span>
      </div>
      <div class="table-wrap">
        <table data-schedule="clearances">
          <thead>
            <tr>
              <th class="num">#</th>
              <th class="num">${ar ? 'ص' : 'Pg'}</th>
              <th>${ar ? 'المرجع ↔ الهدف' : 'Source ↔ Target'}</th>
              <th class="num">${ar ? 'الخلوص (مم)' : 'Gap (mm)'}</th>
              <th>${escapeHtml(t.clearanceRulePresetLabel)}</th>
              <th class="num">${ar ? 'الحد (مم)' : 'Min (mm)'}</th>
              <th class="num">${escapeHtml(t.clearanceZGapLabel)}</th>
              <th>${ar ? 'الحالة' : 'Status'}</th>
              <th>${escapeHtml(t.clearanceFixNoteLabel)}</th>
            </tr>
          </thead>
          <tbody>
            ${clearanceRows
              .map((row, idx) => {
                const cm = row.item.clearanceMeta!;
                const effMin = resolveEffectiveMinClearanceMm(cm, safeMinClr);
                const srcTxt = cm.sourceLabel || t.clearanceSurfaceNames[cm.sourceKind];
                const tgtTxt = cm.targetLabel || t.clearanceSurfaceNames[cm.targetKind];
                const stBadge =
                  row.clearanceStatus?.status === 'PASS'
                    ? `<span class="status status-ok">✓ ${escapeHtml(t.clearancePassLabel)}</span>`
                    : row.clearanceStatus?.status === 'WARN'
                      ? `<span class="status status-warn">⚠ ${escapeHtml(t.clearanceWarnLabel)}</span>`
                      : row.clearanceStatus?.status === 'CLASH'
                        ? row.clearanceStatus.isVerticalClash
                          ? `<span class="status status-clash">✕ ${escapeHtml(t.clearanceZClashLabel)}</span>`
                          : `<span class="status status-clash">✕ ${escapeHtml(t.clearanceClashLabel)} (-${Math.round(row.clearanceStatus.deficitMm ?? 0)}mm)</span>`
                        : '<span class="muted">—</span>';
                return `<tr>
                  <td class="num">${idx + 1}</td>
                  <td class="num">${row.item.pageIndex + 1}</td>
                  <td>${escapeHtml(srcTxt)} ↔ ${escapeHtml(tgtTxt)}</td>
                  <td class="num strong" dir="ltr">${(row.clearanceStatus?.trueGapMm ?? cm.trueGapMm) !== undefined ? (row.clearanceStatus?.trueGapMm ?? cm.trueGapMm) : '—'}</td>
                  <td>${escapeHtml(t.clearanceRuleShortNames[cm.rulePreset ?? 'WALL_DUCT'])}</td>
                  <td class="num" dir="ltr">${effMin}</td>
                  <td class="num" dir="ltr">${cm.verticalGapMm !== undefined ? `${cm.verticalGapMm >= 0 ? `+${cm.verticalGapMm}` : cm.verticalGapMm} mm` : '—'}</td>
                  <td>${stBadge}</td>
                  <td>${escapeHtml(cm.fixNote || '—')}</td>
                </tr>`;
              })
              .join('\n')}
          </tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      summary.ductRunCount > 0
        ? `<section class="panel report-section" data-section="specs">
      <div class="panel-head">
        <h2>${ar ? 'دليل الجيج والوزن المعتمد (SMACNA)' : 'SMACNA Duct Gauge Guideline & Weight Chart'}</h2>
      </div>
      <div class="table-wrap">
        <table data-schedule="smacna-guideline">
          <thead>
            <tr>
              <th>${ar ? 'أقصى مقاس (م / مم)' : 'Max Duct Side'}</th>
              <th class="num">${ar ? 'الجيج' : 'Gauge'}</th>
              <th class="num">${ar ? 'السماكة (مم)' : 'Thickness (mm)'}</th>
              <th class="num">kg/m²</th>
              <th class="num">lb/ft²</th>
            </tr>
          </thead>
          <tbody>
            ${activeGuideline.rules
              .map((rule) => {
                const spec = SMACNA_GAUGE_CHART[rule.gaugeLabel];
                return `<tr>
                  <td class="strong" dir="ltr">&le; ${escapeHtml(formatDimMmInMeters(rule.maxDimMm))} m (${rule.maxDimMm} mm)</td>
                  <td class="num strong" dir="ltr">${escapeHtml(rule.gaugeLabel)}</td>
                  <td class="num" dir="ltr">${spec.thicknessMm.toFixed(2)}</td>
                  <td class="num" dir="ltr">${spec.kgPerSqM.toFixed(2)}</td>
                  <td class="num" dir="ltr">${spec.lbPerSqFt.toFixed(3)}</td>
                </tr>`;
              })
              .join('\n')}
            <tr>
              <td class="strong" dir="ltr">&gt; ${escapeHtml(
                activeGuideline.rules.length > 0
                  ? `${formatDimMmInMeters(activeGuideline.rules[activeGuideline.rules.length - 1].maxDimMm)} m`
                  : '1.25 m'
              )}</td>
              <td class="num strong" dir="ltr">${escapeHtml(activeGuideline.upperGaugeLabel)}</td>
              <td class="num" dir="ltr">${SMACNA_GAUGE_CHART[activeGuideline.upperGaugeLabel].thicknessMm.toFixed(2)}</td>
              <td class="num" dir="ltr">${SMACNA_GAUGE_CHART[activeGuideline.upperGaugeLabel].kgPerSqM.toFixed(2)}</td>
              <td class="num" dir="ltr">${SMACNA_GAUGE_CHART[activeGuideline.upperGaugeLabel].lbPerSqFt.toFixed(3)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div style="margin-top:10px" class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>SMACNA Gauge</th>
              <th class="num">mm</th>
              <th class="num">in</th>
              <th class="num">kg/m²</th>
              <th class="num">lb/ft²</th>
              <th class="num">${ar ? 'الحد الأقصى SMACNA' : 'SMACNA Max Duct'}</th>
            </tr>
          </thead>
          <tbody>
            ${SMACNA_GAUGE_LIST.map(
              (g) => `<tr>
                <td class="strong" dir="ltr">${escapeHtml(g.gaugeLabel)}</td>
                <td class="num" dir="ltr">${g.thicknessMm.toFixed(2)}</td>
                <td class="num" dir="ltr">${g.thicknessIn.toFixed(4)}</td>
                <td class="num" dir="ltr">${g.kgPerSqM.toFixed(2)}</td>
                <td class="num" dir="ltr">${g.lbPerSqFt.toFixed(3)}</td>
                <td class="num" dir="ltr">&le; ${escapeHtml(formatDimMmInMeters(g.smacnaMaxDimMm))} m</td>
              </tr>`
            ).join('\n')}
          </tbody>
        </table>
      </div>
    </section>`
        : ''
    }
  </div>

  <script>
${buildOfflineHtmlOrganizerAndAiScript({
  ar,
  safeTitle,
  projectId: project.id,
  sheetAreaSqM: sheetWidthM * sheetLengthM,
  sqMUnit,
  meterUnit,
})}
  </script>
</body>
</html>`;

  return {
    htmlContent,
    filename: `${safeTitle}_quantities.html`,
  };
}
