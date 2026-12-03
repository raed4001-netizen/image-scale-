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

import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import {
  DuctDimUnit,
  resolveDuctSegmentDisplayNameAndInfo,
} from './hvacFittingAutoNameInfo';
import {
  buildQuantitiesDuctCsvSection,
  computeDuctRunLengthAndGiArea,
} from './smartDuctPathEngine';
import { computeGiWeightKg } from './smacnaGaugeGuideline';

export interface MeasurementsCsvOptions {
  selectedIds?: ReadonlySet<string>;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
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

    if (item.type === 'DISTANCE' && item.points.length >= 2) {
      const dist = computePolylineMetrics(
        item.points,
        dims.width,
        dims.height,
        cal,
        displayUnit,
        language,
        item.ductMeta?.segmentCurves
      );
      primary = dist.text;
      if (item.clearanceMeta) {
        secondary = `${t.clearanceSurfaceNames[item.clearanceMeta.sourceKind]} ↔ ${t.clearanceSurfaceNames[item.clearanceMeta.targetKind]}`;
      } else {
        if (item.points.length > 2) {
          secondary = `${item.points.length - 1} ${language === 'ar' ? 'أضلاع' : 'segs'}`;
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
      if (cm.radiusText) parts.push(`R: ${cm.radiusText}`);
      if (cm.sweepDeg !== undefined) parts.push(`${cm.sweepDeg.toFixed(1)}°`);
      if (cm.areaText) parts.push(cm.areaText);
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
      const deg = computeAngleDegrees(
        item.points[0],
        item.points[1],
        item.points[2],
        aspect
      );
      primary = `${deg.toFixed(1)}°`;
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
      gaugeWeightSummary =
        runWeightKg > 0
          ? `${uniqueGauges.join('/') || '—'} · ${runWeightKg.toFixed(1)} kg`
          : uniqueGauges.join('/') || '—';
      ductStatusSummary =
        item.ductMeta.exportStatus === 'EXPORTED'
          ? language === 'ar'
            ? 'منتهي'
            : 'Done'
          : language === 'ar'
            ? 'غير منتهي'
            : 'Not Done';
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
  const csvBody = ductSection ? `${baseBody}\r\n${ductSection}` : baseBody;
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
