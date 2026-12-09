import {
  AppLanguage,
  DuctGaugeGuidelineConfig,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
  Project,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  computeAngleDegrees,
  computeCurveMeasurementMetrics,
  computePolygonMetrics,
  computePolylineMetrics,
  formatNumeric,
} from './geometry';
import { resolveAngleSectorGeometry } from './angleMeasureEngine';

import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import {
  classifyGeneralMeasurementFittings,
  resolveGeneralMeasurementHvacSummary,
} from './generalMeasureFittingEngine';
import {
  DuctDimUnit,
  resolveDuctSegmentDisplayNameAndInfo,
} from './hvacFittingAutoNameInfo';
import { formatReducerAlignmentShortTag } from './measurementGroupEngine';
import {
  buildQuantitiesDuctCsvSection,
  computeDuctRunLengthAndGiArea,
} from './smartDuctPathEngine';
import { computeGiWeightKg } from './smacnaGaugeGuideline';
import {
  DEFAULT_MIN_CLEARANCE_MM,
  evaluateClearanceStatus,
  resolveEffectiveMinClearanceMm,
  resolveLiveClearanceGapMm,
} from './clearanceMeasureEngine';
import { computeDuctInsulationWrapAreaSqM } from './ductLineInfoEngine';
import { buildQuantitiesBreakdown } from './quantitiesBreakdown';
import { computeQuantitiesRowsAndTotals } from './quantitiesDuctSummary';
import { CustomOrderAccessoryItem } from './hvacProcurementOrder';

export interface MeasurementsCsvOptions {
  selectedIds?: ReadonlySet<string>;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  minClearanceMm?: number;
  insulationEnabled?: boolean;
  insulationThicknessMm?: number;
  sheetWidthM?: number;
  sheetLengthM?: number;
  calculatorItems?: CustomOrderAccessoryItem[];
}

function csvEscape(val: string | number): string {
  const s = String(val ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildMeasurementsCsv(
  project: Project,
  measurements: MeasurementItem[],
  calibrations: Record<number, PageCalibration | undefined>,
  pageDimensions: Record<number, { width: number; height: number }>,
  displayUnit: MeasurementUnit,
  language: AppLanguage,
  scopePageIndex?: number,
  ductDimUnit: DuctDimUnit = displayUnit === 'cm' ? 'cm' : 'mm',
  options?: MeasurementsCsvOptions
): { csvContent: string; filename: string } {
  const t = TRANSLATIONS[language];
  const scopeFiltered =
    scopePageIndex !== undefined
      ? measurements.filter((m) => m.pageIndex === scopePageIndex)
      : measurements;
  const filtered = options?.selectedIds
    ? scopeFiltered.filter((m) => options.selectedIds!.has(m.id))
    : scopeFiltered;

  const headers = [
    '#',
    language === 'ar' ? 'الصفحة' : 'Page',
    t.quantitiesColType,
    t.quantitiesColLabel,
    t.layerTagLabel,
    t.quantitiesColPrimary,
    t.quantitiesColSecondary,
    language === 'ar' ? 'الجيج / الوزن (كجم)' : 'Gauge / GI Weight (kg)',
    language === 'ar' ? 'حالة الدكت' : 'Status',
    language === 'ar' ? 'المعايرة' : 'Calibration',
  ];

  const rows: string[][] = [headers];

  let totalLength = 0;
  let totalArea = 0;
  let calibratedDistCount = 0;
  let calibratedAreaCount = 0;

  filtered.forEach((item, idx) => {
    const cal = calibrations[item.pageIndex];
    const dims = pageDimensions[item.pageIndex] ?? {
      width: cal?.pageWidthPx ?? 1000,
      height: cal?.pageHeightPx ?? 1000,
    };
    const aspect = dims.width / Math.max(1, dims.height);

    let primary = '—';
    let secondary = '—';
    const calState = cal ? t.calibratedStatus : t.uncalibratedStatus;

    const resolvedGeneral =
      !item.ductMeta &&
      !item.clearanceMeta &&
      (item.type === 'DISTANCE' || item.type === 'CURVE') &&
      item.points.length >= 2
        ? resolveGeneralMeasurementHvacSummary(
            item,
            dims.width,
            dims.height,
            cal,
            displayUnit,
            language,
            ductDimUnit,
            {
              gaugeGuideline: options?.gaugeGuideline,
              insulationEnabled: options?.insulationEnabled,
              insulationThicknessMm: options?.insulationThicknessMm,
              sheetWidthM: options?.sheetWidthM,
              sheetLengthM: options?.sheetLengthM,
            }
          )
        : undefined;

    if (item.type === 'DISTANCE' && item.points.length >= 2) {
      const dist = computePolylineMetrics(
        item.points,
        dims.width,
        dims.height,
        cal,
        displayUnit,
        language,
        item.segmentCurves ?? item.ductMeta?.segmentCurves
      );
      primary = dist.text;
      if (item.clearanceMeta) {
        const cm = item.clearanceMeta;
        const effMin = resolveEffectiveMinClearanceMm(
          cm,
          options?.minClearanceMm ?? DEFAULT_MIN_CLEARANCE_MM
        );
        const liveGapMm = resolveLiveClearanceGapMm(item, cal, dims.width, dims.height);
        const evalRes = evaluateClearanceStatus(
          liveGapMm,
          effMin,
          undefined,
          Boolean(cm.isVerticalClash)
        );
        const statusWord =
          evalRes.status === 'PASS'
            ? t.clearancePassLabel
            : evalRes.status === 'WARN'
              ? t.clearanceWarnLabel
              : evalRes.status === 'CLASH'
                ? evalRes.isVerticalClash
                  ? t.clearanceZClashLabel
                  : t.clearanceClashLabel
                : '—';
        const diffPart =
          evalRes.status === 'CLASH' && evalRes.deficitMm !== undefined
            ? ` (-${Math.round(evalRes.deficitMm)} mm)`
            : evalRes.status !== 'UNRATED' && evalRes.marginMm !== undefined
              ? ` (+${Math.round(evalRes.marginMm)} mm)`
              : '';
        const zPart =
          cm.verticalGapMm !== undefined
            ? ` · Z ${cm.verticalGapMm >= 0 ? `+${cm.verticalGapMm}` : cm.verticalGapMm}mm`
            : '';
        const notePart = cm.fixNote?.trim() ? ` · ${cm.fixNote.trim()}` : '';
        const srcName = cm.sourceLabel || t.clearanceSurfaceNames[cm.sourceKind];
        const tgtName = cm.targetLabel || t.clearanceSurfaceNames[cm.targetKind];
        secondary = `${srcName} ↔ ${tgtName} · ${statusWord}${diffPart}${zPart}${notePart}`;
      } else {
        const secParts: string[] = [];
        if (item.points.length > 2) {
          secParts.push(`${item.points.length - 1} ${language === 'ar' ? 'أضلاع' : 'segs'}`);
        }
        if (item.groupMeta?.groupName && !(item.label || '').includes(item.groupMeta.groupName)) {
          secParts.unshift(item.groupMeta.groupName);
        }
        if (resolvedGeneral?.hasDuctSpecs && resolvedGeneral.sizeText) {
          const redAlignTag =
            resolvedGeneral.isReducer && resolvedGeneral.reducerAlignment
              ? ` · ${formatReducerAlignmentShortTag(resolvedGeneral.reducerAlignment, language)}`
              : '';
          secParts.push(
            resolvedGeneral.isReducer && resolvedGeneral.fromSizeText && resolvedGeneral.toSizeText
              ? `${t.quantitiesCatReducer} ${resolvedGeneral.fromSizeText} → ${resolvedGeneral.toSizeText}${redAlignTag}`
              : resolvedGeneral.sizeText
          );
        }
        if (!item.ductMeta && (item.segmentSpecs?.length || item.segmentCurves?.length)) {
          const genFittings = classifyGeneralMeasurementFittings(
            item,
            dims.width,
            dims.height,
            cal,
            displayUnit,
            language,
            ductDimUnit
          );
          if (genFittings.hasAnyFitting && genFittings.summaryText) {
            secParts.push(genFittings.summaryText);
          }
        }
        if (secParts.length > 0) {
          secondary = secParts.join(' | ');
        }
        if (dist.calibrated) {
          totalLength += dist.totalValue;
          calibratedDistCount++;
        }
      }
    } else if (item.type === 'AREA' && item.points.length >= 3) {
      const m = computePolygonMetrics(
        item.points,
        dims.width,
        dims.height,
        cal,
        displayUnit,
        language
      );
      primary = m.areaText;
      secondary = m.perimeterText;
      if (m.calibrated) {
        totalArea += m.areaValue;
        calibratedAreaCount++;
      }
    } else if (item.type === 'CURVE' && item.points.length >= 2) {
      const cm = computeCurveMeasurementMetrics(
        item,
        dims.width,
        dims.height,
        cal,
        displayUnit,
        language
      );
      primary = cm.lengthText;
      const parts: string[] = [];
      if (item.groupMeta?.groupName && !(item.label || '').includes(item.groupMeta.groupName)) {
        parts.push(item.groupMeta.groupName);
      }
      if (
        resolvedGeneral?.hasDuctSpecs &&
        resolvedGeneral.isReducer &&
        resolvedGeneral.fromSizeText &&
        resolvedGeneral.toSizeText
      ) {
        const alignTag = resolvedGeneral.reducerAlignment
          ? ` · ${formatReducerAlignmentShortTag(resolvedGeneral.reducerAlignment, language)}`
          : '';
        parts.push(
          `${t.quantitiesCatReducer} ${resolvedGeneral.fromSizeText} → ${resolvedGeneral.toSizeText}${alignTag}`
        );
      } else if (resolvedGeneral?.hasDuctSpecs && resolvedGeneral.sizeText) {
        parts.push(resolvedGeneral.sizeText);
      }
      const curveOffSeg = resolvedGeneral?.segments[0];
      if (curveOffSeg?.isOffset && curveOffSeg.offsetDirection && curveOffSeg.offsetDepthMm) {
        const offDirText =
          curveOffSeg.offsetDirection === 'DROP'
            ? language === 'ar'
              ? 'أوفست نزول ↓'
              : 'Offset Down ↓'
            : curveOffSeg.offsetDirection === 'RISE'
              ? language === 'ar'
                ? 'أوفست صعود ↑'
                : 'Offset Up ↑'
              : language === 'ar'
                ? 'أوفست جانبي ↔'
                : 'Lateral Offset ↔';
        parts.push(
          `${offDirText} ${curveOffSeg.offsetDepthMm}mm (2×${Math.round(curveOffSeg.offsetElbowAngleDeg ?? 45)}°)`
        );
      }
      if (!item.curveMeta?.closed) {
        parts.push(language === 'ar' ? 'كوع' : 'Elbow');
        if (cm.sweepDeg !== undefined) parts.push(`${cm.sweepDeg.toFixed(1)}°`);
        if (cm.heelRadiusText) parts.push(`Heel R: ${cm.heelRadiusText}`);
        else if (cm.radiusText) parts.push(`Heel R: ${cm.radiusText}`);
        if (cm.heelLengthText) parts.push(`Heel L: ${cm.heelLengthText}`);
        else parts.push(`Heel L: ${cm.lengthText}`);
      } else {
        if (cm.radiusText) parts.push(`R: ${cm.radiusText}`);
        if (cm.sweepDeg !== undefined) parts.push(`${cm.sweepDeg.toFixed(1)}°`);
        if (cm.areaText) parts.push(cm.areaText);
      }
      secondary = parts.length > 0 ? parts.join(' | ') : '—';
      if (cm.calibrated) {
        totalLength += cm.lengthValue;
        calibratedDistCount++;
        if (cm.areaValue !== undefined && cm.areaValue > 0) {
          totalArea += cm.areaValue;
          calibratedAreaCount++;
        }
      }
    } else if (item.type === 'ANGLE' && item.points.length >= 3) {
      const angGeo = resolveAngleSectorGeometry(
        item.points[0],
        item.points[1],
        item.points[2],
        aspect,
        item.angleMeta
      );
      primary = angGeo.formattedDeg;
      if (
        angGeo.slopeText &&
        (item.angleMeta?.showSlopePct ||
          item.angleMeta?.mode === 'BASELINE_H' ||
          item.angleMeta?.mode === 'BASELINE_V')
      ) {
        secondary = angGeo.pitchRatioText
          ? `${angGeo.slopeText} (${angGeo.pitchRatioText})`
          : angGeo.slopeText;
      }
    } else if (item.type === 'NOTE') {
      primary = item.label || t.typeNames.NOTE;
    }

    let gaugeWeightSummary = '—';
    let ductStatusSummary = '—';
    if (item.ductMeta && item.points.length >= 2) {
      const resolvedForRow = resolveRunSectionsWithElevations(
        item.points,
        item.ductMeta,
        cal,
        aspect,
        undefined,
        options?.gaugeGuideline
      );
      const runWeightKg = resolvedForRow.sections.reduce(
        (acc, sec) =>
          acc +
          (sec.shape === 'FLEX' || item.ductMeta?.system === 'FLEX'
            ? 0
            : computeGiWeightKg(sec.surfaceAreaSqM, sec.gaugeLabel)),
        0
      );
      const uniqueGauges = Array.from(
        new Set(resolvedForRow.sections.map((s) => s.gaugeLabel).filter((g) => g && g !== '—'))
      );
      const insulSqM =
        options?.insulationEnabled && item.ductMeta.system !== 'FLEX'
          ? resolvedForRow.sections.reduce(
              (acc, sec) =>
                acc +
                computeDuctInsulationWrapAreaSqM(
                  sec.shape,
                  sec.widthMm,
                  sec.heightMm,
                  sec.diameterMm,
                  sec.totalLengthMeters,
                  options.insulationThicknessMm ?? 25
                ),
              0
            )
          : 0;
      const sheetArea =
        (options?.sheetWidthM && options.sheetWidthM > 0 ? options.sheetWidthM : 1.22) *
        (options?.sheetLengthM && options.sheetLengthM > 0 ? options.sheetLengthM : 2.44);
      const totalGiSqM = resolvedForRow.sections.reduce((acc, s) => acc + s.surfaceAreaSqM, 0);
      const estSheets = totalGiSqM > 0 ? Math.ceil(totalGiSqM / sheetArea) : 0;
      gaugeWeightSummary =
        runWeightKg > 0
          ? `${uniqueGauges.join('/') || '—'} · ${runWeightKg.toFixed(1)} kg${estSheets > 0 ? ` · ${estSheets} sh` : ''}${insulSqM > 0 ? ` · Ins ${insulSqM.toFixed(1)} m²` : ''}`
          : uniqueGauges.join('/') || '—';
      ductStatusSummary =
        item.ductMeta.exportStatus === 'EXPORTED'
          ? language === 'ar'
            ? 'منتهي'
            : 'Done'
          : language === 'ar'
            ? 'غير منتهي'
            : 'Not Done';
    } else if (item.clearanceMeta) {
      const cm = item.clearanceMeta;
      const effMin = resolveEffectiveMinClearanceMm(
        cm,
        options?.minClearanceMm ?? DEFAULT_MIN_CLEARANCE_MM
      );
      const liveGapMm = resolveLiveClearanceGapMm(item, cal, dims.width, dims.height);
      const evalRes = evaluateClearanceStatus(
        liveGapMm,
        effMin,
        undefined,
        Boolean(cm.isVerticalClash)
      );
      gaugeWeightSummary = `${t.clearanceRuleShortNames[cm.rulePreset ?? 'WALL_DUCT']} (${effMin}mm)${
        cm.verticalGapMm !== undefined
          ? ` · Z ${cm.verticalGapMm >= 0 ? `+${cm.verticalGapMm}` : cm.verticalGapMm}mm`
          : ''
      }${cm.fixNote?.trim() ? ` · ${cm.fixNote.trim()}` : ''}`;
      ductStatusSummary =
        evalRes.status === 'PASS'
          ? t.clearancePassLabel
          : evalRes.status === 'WARN'
            ? t.clearanceWarnLabel
            : evalRes.status === 'CLASH'
              ? evalRes.isVerticalClash
                ? t.clearanceZClashLabel
                : t.clearanceClashLabel
              : '—';
    } else if (resolvedGeneral?.hasDuctSpecs) {
      const hasGauge = Boolean(resolvedGeneral.gaugeLabel && resolvedGeneral.gaugeLabel !== '—');
      if (resolvedGeneral.weightKg > 0) {
        gaugeWeightSummary = `${resolvedGeneral.gaugeLabel || '—'} · ${resolvedGeneral.weightKg.toFixed(1)} kg${
          resolvedGeneral.giAreaSqM > 0 ? ` · ${resolvedGeneral.giAreaSqM.toFixed(1)} m²` : ''
        }${resolvedGeneral.estimatedSheets > 0 ? ` · ${resolvedGeneral.estimatedSheets} sh` : ''}${
          resolvedGeneral.insulationSqM > 0
            ? ` · Ins ${resolvedGeneral.insulationSqM.toFixed(1)} m²`
            : ''
        }`;
      } else if (resolvedGeneral.giAreaSqM > 0) {
        gaugeWeightSummary = `${resolvedGeneral.gaugeLabel || '—'} · ${resolvedGeneral.giAreaSqM.toFixed(1)} m²`;
      } else if (hasGauge) {
        gaugeWeightSummary = resolvedGeneral.gaugeLabel;
      }
    }

    rows.push([
      String(idx + 1),
      String(item.pageIndex + 1),
      item.ductMeta
        ? t.toolDuct
        : item.clearanceMeta
          ? t.typeNames.CLEARANCE
          : t.typeNames[item.type],
      item.label || '—',
      item.cadLayerName || '—',
      primary,
      secondary,
      gaugeWeightSummary,
      ductStatusSummary,
      calState,
    ]);
  });

  // Summary Totals rows
  const lenUnit = t.units[displayUnit].short;
  const areaUnit = t.areaUnits[displayUnit];
  rows.push([]);
  rows.push([
    '',
    '',
    t.quantitiesTotalLength,
    String(calibratedDistCount),
    '',
    `${formatNumeric(totalLength)} ${lenUnit}`,
    '',
    '',
    '',
    '',
  ]);
  rows.push([
    '',
    '',
    t.quantitiesTotalArea,
    String(calibratedAreaCount),
    '',
    `${formatNumeric(totalArea)} ${areaUnit}`,
    '',
    '',
    '',
    '',
  ]);

  const baseBody = rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
  const ductSection = buildQuantitiesDuctCsvSection(
    filtered,
    (idx) => {
      const item = filtered[idx];
      if (!item || item.points.length < 2) return 0;
      const cal = calibrations[item.pageIndex];
      const dims = pageDimensions[item.pageIndex] ?? {
        width: cal?.pageWidthPx ?? 1000,
        height: cal?.pageHeightPx ?? 1000,
      };
      if (item.ductMeta) {
        const aspect = dims.width / Math.max(1, dims.height);
        return computeDuctRunLengthAndGiArea(item.points, item.ductMeta, cal, aspect).netLengthMeters;
      }
      const m = computePolylineMetrics(
        item.points,
        dims.width,
        dims.height,
        cal,
        'm',
        language
      );
      return m.calibrated ? m.totalValue : 0;
    },
    language,
    (idx) => {
      const item = filtered[idx];
      if (!item?.ductMeta || item.points.length < 2) return 0;
      const cal = calibrations[item.pageIndex];
      const dims = pageDimensions[item.pageIndex] ?? {
        width: cal?.pageWidthPx ?? 1000,
        height: cal?.pageHeightPx ?? 1000,
      };
      const aspect = dims.width / Math.max(1, dims.height);
      return computeDuctRunLengthAndGiArea(item.points, item.ductMeta, cal, aspect).surfaceAreaSqM;
    },
    (idx) => {
      const item = filtered[idx];
      if (!item?.ductMeta || item.points.length < 2) return [];
      const cal = calibrations[item.pageIndex];
      const dims = pageDimensions[item.pageIndex] ?? {
        width: cal?.pageWidthPx ?? 1000,
        height: cal?.pageHeightPx ?? 1000,
      };
      const aspect = dims.width / Math.max(1, dims.height);
      const resolved = resolveRunSectionsWithElevations(
        item.points,
        item.ductMeta,
        cal,
        aspect,
        undefined,
        options?.gaugeGuideline
      );
      return resolved.sections.map((sec, secPos) => {
        const spec = item.ductMeta?.segments?.find((s) => s.segmentIndex === sec.segmentIndex);
        const curve = item.ductMeta?.segmentCurves?.find((c) => c.segmentIndex === sec.segmentIndex);
        const display = resolveDuctSegmentDisplayNameAndInfo({
          segmentIndex: sec.segmentIndex,
          spec,
          section: sec,
          prevSection: secPos > 0 ? resolved.sections[secPos - 1] : undefined,
          curve,
          language,
          dimUnit: ductDimUnit,
        });
        return {
          segmentIndex: sec.segmentIndex,
          name: spec?.name?.trim() || (display.isAutoName ? display.displayName : sec.name),
          shape: sec.shape,
          widthMm: sec.widthMm,
          heightMm: sec.heightMm,
          diameterMm: sec.diameterMm,
          elevationMm: sec.elevationMm,
          cfm: sec.cfm,
          lengthMeters: sec.totalLengthMeters,
          giAreaSqM: sec.surfaceAreaSqM,
          gaugeLabel: sec.gaugeLabel,
          source: sec.source,
          info: display.displayInfo || sec.info,
        };
      });
    },
    ductDimUnit
  );

  let separatedPiecesCsv = '';
  if (filtered.length > 0) {
    const fallbackDims = pageDimensions[0] ?? { width: 1000, height: 1000 };
    const summaryForPieces = computeQuantitiesRowsAndTotals(
      filtered,
      calibrations,
      fallbackDims.width,
      fallbackDims.height,
      displayUnit,
      language,
      t.typeNames.NOTE,
      ductDimUnit,
      options?.gaugeGuideline,
      {
        minClearanceMm: options?.minClearanceMm,
        insulationEnabled: options?.insulationEnabled,
        insulationThicknessMm: options?.insulationThicknessMm,
        sheetWidthM: options?.sheetWidthM,
        sheetLengthM: options?.sheetLengthM,
      }
    );
    const piecesBd = buildQuantitiesBreakdown(summaryForPieces.rows, language, ductDimUnit, {
      insulationEnabled: options?.insulationEnabled,
      insulationThicknessMm: options?.insulationThicknessMm,
    });
    const pieceBlocks: string[] = [];
    if (piecesBd.reducers.length > 0) {
      pieceBlocks.push('');
      pieceBlocks.push(
        language === 'ar' ? '=== قطع النقّاصات المنفصلة ===' : '=== REDUCERS PIECES ==='
      );
      pieceBlocks.push(
        [
          'Run',
          'Code',
          'From Shape',
          'From W (mm)',
          'From H (mm)',
          'From D (mm)',
          'To Shape',
          'To W (mm)',
          'To H (mm)',
          'To D (mm)',
          'Length (m)',
          'Alignment',
          'Gauge',
          'GI Area (m2)',
          'Weight (kg)',
          'Info',
        ].join(',')
      );
      for (const r of piecesBd.reducers) {
        pieceBlocks.push(
          [
            r.runName,
            r.code,
            r.fromShape,
            r.fromWidthMm ?? '',
            r.fromHeightMm ?? '',
            r.fromDiameterMm ?? '',
            r.toShape,
            r.toWidthMm ?? '',
            r.toHeightMm ?? '',
            r.toDiameterMm ?? '',
            r.lengthMeters > 0 ? r.lengthMeters.toFixed(2) : '',
            r.alignmentText,
            r.gaugeLabel,
            r.giAreaSqM > 0 ? r.giAreaSqM.toFixed(2) : '',
            r.weightKg > 0 ? r.weightKg.toFixed(1) : '',
            r.info,
          ]
            .map(csvEscape)
            .join(',')
        );
      }
    }
    if (piecesBd.offsets.length > 0) {
      pieceBlocks.push('');
      pieceBlocks.push(
        language === 'ar' ? '=== قطع الأوفست المنفصلة ===' : '=== OFFSETS PIECES ==='
      );
      pieceBlocks.push(
        [
          'Run',
          'Code',
          'Shape',
          'W (mm)',
          'H (mm)',
          'D (mm)',
          'Direction',
          'Depth (mm)',
          'Angle (deg)',
          'Travel (m)',
          'Horiz Run (m)',
          'Gauge',
          'GI Area (m2)',
          'Weight (kg)',
          'Info',
        ].join(',')
      );
      for (const o of piecesBd.offsets) {
        pieceBlocks.push(
          [
            o.runName,
            o.code,
            o.shape,
            o.widthMm ?? '',
            o.heightMm ?? '',
            o.diameterMm ?? '',
            o.directionText,
            o.depthMm ?? '',
            o.angleDeg,
            o.travelMeters > 0 ? o.travelMeters.toFixed(2) : '',
            o.horizRunMeters > 0 ? o.horizRunMeters.toFixed(2) : '',
            o.gaugeLabel,
            o.giAreaSqM > 0 ? o.giAreaSqM.toFixed(2) : '',
            o.weightKg > 0 ? o.weightKg.toFixed(1) : '',
            o.info,
          ]
            .map(csvEscape)
            .join(',')
        );
      }
    }
    if (pieceBlocks.length > 0) {
      separatedPiecesCsv = '\r\n' + pieceBlocks.join('\r\n');
    }
  }

  let extraCalcCsv = '';
  const calcItems = (options?.calculatorItems ?? []).filter(
    (c) => c.source === 'CALCULATOR' || (c.areaSqM ?? 0) > 0
  );
  if (calcItems.length > 0) {
    const calcHeader = [
      language === 'ar' ? 'بنود الحاسبة المضافة للطلبية' : 'Calculator Project Takeoff Items',
      language === 'ar' ? 'المواصفات' : 'Spec',
      language === 'ar' ? 'الكمية' : 'Qty',
      language === 'ar' ? 'الجيج' : 'Gauge',
      'm²',
      'kg',
      language === 'ar' ? 'ألواح' : 'Sheets',
    ];
    const calcRows = calcItems.map((c) => [
      c.name,
      c.specText || '—',
      String(c.qty),
      c.gaugeLabel || '—',
      c.areaSqM !== undefined ? c.areaSqM.toFixed(2) : '—',
      c.totalWeightKg !== undefined ? c.totalWeightKg.toFixed(1) : '—',
      c.sheetCount !== undefined ? String(c.sheetCount) : '—',
    ]);
    extraCalcCsv =
      '\r\n\r\n' + [calcHeader, ...calcRows].map((r) => r.map(csvEscape).join(',')).join('\r\n');
  }
  const csvBody =
    (ductSection ? `${baseBody}\r\n${ductSection}` : baseBody) + separatedPiecesCsv + extraCalcCsv;
  // UTF-8 BOM for clean Arabic support in Microsoft Excel
  const csvContent = '\uFEFF' + csvBody;
  const safeTitle =
    project.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') ||
    'ScaleMeter';

  return {
    csvContent,
    filename: `${safeTitle}_quantities.csv`,
  };
}
