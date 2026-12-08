import {
  AppLanguage,
  DuctEccentricSide,
  DuctOffsetDirection,
  DuctReducerAlignment,
  DuctVertexFittingType,
  HvacSystemCategory,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatMmForUnit } from './ductSnapAndReducer';
import {
  DuctDimUnit,
  formatDuctSizeTupleForUnit,
  formatOffsetDirectionSpec,
  formatReducerAlignmentSpec,
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from './hvacFittingAutoNameInfo';
import {
  computeDuctOffsetGeometry,
  QuantitiesComputedRow,
} from './quantitiesDuctSummary';
import { computeDuctInsulationWrapAreaSqM } from './ductLineInfoEngine';
import { computeGiWeightKg } from './smacnaGaugeGuideline';
import { centerlineToHeelRadiusMm, getEffectiveElbowWidthMm } from './smartDuctPathEngine';

export interface StraightPieceBreakdown {
  measurementId: string;
  runName: string;
  system: HvacSystemCategory;
  segmentIndex: number;
  code: string;
  name: string;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  sizeText: string;
  gaugeLabel: string;
  lengthMeters: number;
  lengthMm: number;
  giAreaSqM: number;
  insulationSqM: number;
  weightKg: number;
  elevationMm?: number;
  cfm?: number;
  velocityMs?: number;
  frictionPaPerM?: number;
  riserDeltaMm: number;
  riserLengthMeters: number;
  sourceLabel: string;
  info: string;
}

export interface ReducerPieceBreakdown {
  measurementId: string;
  runName: string;
  system: HvacSystemCategory;
  segmentIndex?: number;
  vertexIndex?: number;
  code: string;
  fromShape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  fromWidthMm?: number;
  fromHeightMm?: number;
  fromDiameterMm?: number;
  toShape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  toWidthMm?: number;
  toHeightMm?: number;
  toDiameterMm?: number;
  fromSizeText: string;
  toSizeText: string;
  lengthMeters: number;
  lengthMm: number;
  gaugeLabel: string;
  giAreaSqM: number;
  weightKg: number;
  alignment: DuctReducerAlignment;
  eccentricSide: DuctEccentricSide;
  alignmentText: string;
  info: string;
}

export interface OffsetPieceBreakdown {
  measurementId: string;
  runName: string;
  system: HvacSystemCategory;
  segmentIndex?: number;
  vertexIndex?: number;
  code: string;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  sizeText: string;
  direction: DuctOffsetDirection;
  directionText: string;
  depthMm?: number;
  depthText: string;
  angleDeg: number;
  travelMeters: number;
  travelMm: number;
  horizRunMeters: number;
  horizRunMm: number;
  gaugeLabel: string;
  giAreaSqM: number;
  weightKg: number;
  info: string;
}

export interface ElbowFittingBreakdown {
  measurementId: string;
  runName: string;
  system: HvacSystemCategory;
  vertexIndex: number;
  code: string;
  fittingType: DuctVertexFittingType;
  category: 'ELBOW' | 'OTHER';
  name: string;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  sizeText: string;
  angleDeg?: number;
  radiusClMm?: number;
  radiusHeelMm?: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
  connectionSize?: string;
  elevationMm?: number;
  cfm?: number;
  note?: string;
  info: string;
}

export interface DuctRunBreakdown {
  measurementId: string;
  runName: string;
  system: HvacSystemCategory;
  systemLabel: string;
  pageNumber: number;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  gaugeLabel: string;
  netLengthMeters: number;
  netLengthMm: number;
  totalGiAreaSqM: number;
  totalInsulationSqM: number;
  totalWeightKg: number;
  estimatedSheets: number;
  cfm?: number;
  elevationMm?: number;
  velocityMs?: number;
  frictionPaPerM?: number;
  exportStatus?: 'PENDING' | 'EXPORTED';
  straights: StraightPieceBreakdown[];
  reducers: ReducerPieceBreakdown[];
  offsets: OffsetPieceBreakdown[];
  elbows: ElbowFittingBreakdown[];
  otherFittings: ElbowFittingBreakdown[];
  straightLengthMeters: number;
  straightGiAreaSqM: number;
  reducerCount: number;
  offsetCount: number;
  elbowCount: number;
  otherCount: number;
}

export interface QuantitiesBreakdownSummary {
  byRunId: Record<string, DuctRunBreakdown>;
  runs: DuctRunBreakdown[];
  straights: StraightPieceBreakdown[];
  reducers: ReducerPieceBreakdown[];
  offsets: OffsetPieceBreakdown[];
  elbowsAndFittings: ElbowFittingBreakdown[];
  totals: {
    totalStraightLengthMeters: number;
    totalStraightCount: number;
    totalReducerCount: number;
    totalOffsetCount: number;
    totalElbowCount: number;
    totalOtherFittingsCount: number;
    totalGiAreaSqM: number;
  };
}

function getUnitTag(dimUnit: DuctDimUnit, language: AppLanguage): string {
  if (language === 'ar') return dimUnit === 'cm' ? 'سم' : 'مم';
  return dimUnit;
}

function formatOffsetDirectionLabel(
  dir: DuctOffsetDirection,
  language: AppLanguage
): string {
  const ar = language === 'ar';
  if (dir === 'DROP') return ar ? 'أوفست نزول ↓' : 'Offset Down ↓';
  if (dir === 'RISE') return ar ? 'أوفست صعود ↑' : 'Offset Up ↑';
  return ar ? 'جانبي ↔' : 'Lateral ↔';
}

export function buildQuantitiesBreakdown(
  rows: QuantitiesComputedRow[],
  language: AppLanguage,
  ductDimUnit: DuctDimUnit = 'mm',
  options?: {
    insulationEnabled?: boolean;
    insulationThicknessMm?: number;
  }
): QuantitiesBreakdownSummary {
  const t = TRANSLATIONS[language];
  const ar = language === 'ar';
  const unitTag = getUnitTag(ductDimUnit, language);
  const insulationEnabled = Boolean(options?.insulationEnabled);
  const insThickMm = Math.max(0, options?.insulationThicknessMm ?? 25);

  const byRunId: Record<string, DuctRunBreakdown> = {};
  const runs: DuctRunBreakdown[] = [];
  const allStraights: StraightPieceBreakdown[] = [];
  const allReducers: ReducerPieceBreakdown[] = [];
  const allOffsets: OffsetPieceBreakdown[] = [];
  const allElbowsAndFittings: ElbowFittingBreakdown[] = [];

  let totalStraightLengthMeters = 0;
  let totalStraightCount = 0;
  let totalReducerCount = 0;
  let totalOffsetCount = 0;
  let totalElbowCount = 0;
  let totalOtherFittingsCount = 0;
  let totalGiAreaSqM = 0;

  for (const row of rows) {
    const { item, ductDetails, generalHvac } = row;
    const dm = item.ductMeta;
    if ((!dm && !generalHvac?.hasDuctSpecs) || !ductDetails) continue;

    if (!dm && generalHvac?.hasDuctSpecs) {
      const gh = generalHvac;
      const runName = ductDetails.mainLineDisplayName;
      const system = gh.system;
      const systemLabel = t.ductSystems[system];

      const straights: StraightPieceBreakdown[] = [];
      const reducers: ReducerPieceBreakdown[] = [];
      const offsets: OffsetPieceBreakdown[] = [];
      const elbows: ElbowFittingBreakdown[] = [];
      const otherFittings: ElbowFittingBreakdown[] = [];

      if (item.type === 'CURVE') {
        if (gh.isReducer) {
          const fromShape = gh.shape;
          const toShape = gh.endShape ?? gh.shape;
          const fromSizeText =
            formatDuctSizeTupleForUnit(fromShape, gh.widthMm, gh.heightMm, gh.diameterMm, ductDimUnit) ||
            '—';
          const toSizeText =
            formatDuctSizeTupleForUnit(toShape, gh.endWidthMm, gh.endHeightMm, gh.endDiameterMm, ductDimUnit) ||
            '—';
          const redRow: ReducerPieceBreakdown = {
            measurementId: item.id,
            runName,
            system,
            segmentIndex: 0,
            code: 'S1',
            fromShape,
            fromWidthMm: gh.widthMm,
            fromHeightMm: gh.heightMm,
            fromDiameterMm: gh.diameterMm,
            toShape,
            toWidthMm: gh.endWidthMm,
            toHeightMm: gh.endHeightMm,
            toDiameterMm: gh.endDiameterMm,
            fromSizeText,
            toSizeText,
            lengthMeters: gh.lengthMeters,
            lengthMm: Math.round(gh.lengthMeters * 1000),
            gaugeLabel: gh.gaugeLabel,
            giAreaSqM: gh.giAreaSqM,
            weightKg: gh.weightKg,
            alignment: 'MIDDLE',
            eccentricSide: 'CENTER',
            alignmentText: formatReducerAlignmentSpec('MIDDLE', 'CENTER', language),
            info: `${fromSizeText} → ${toSizeText} ${unitTag}`,
          };
          reducers.push(redRow);
          allReducers.push(redRow);
        } else {
          const stRow: StraightPieceBreakdown = {
            measurementId: item.id,
            runName,
            system,
            segmentIndex: 0,
            code: 'S1',
            name: runName,
            shape: gh.shape,
            widthMm: gh.widthMm,
            heightMm: gh.heightMm,
            diameterMm: gh.diameterMm,
            sizeText: gh.sizeText,
            gaugeLabel: gh.gaugeLabel,
            lengthMeters: gh.lengthMeters,
            lengthMm: Math.round(gh.lengthMeters * 1000),
            giAreaSqM: gh.giAreaSqM,
            insulationSqM: gh.insulationSqM,
            weightKg: gh.weightKg,
            elevationMm: gh.elevationMm,
            cfm: gh.cfm,
            riserDeltaMm: 0,
            riserLengthMeters: 0,
            sourceLabel: ar ? 'قياس قوس' : 'Arc Measure',
            info: gh.sizeText,
          };
          straights.push(stRow);
          allStraights.push(stRow);
        }

        if (gh.isCurveElbow) {
          const deg = gh.elbowAngleDeg ?? 90;
          const elbowParts: string[] = [];
          if (gh.elbowRadiusHeelMm) {
            elbowParts.push(`Heel R ${formatMmForUnit(gh.elbowRadiusHeelMm, ductDimUnit)}${unitTag}`);
          }
          if (gh.elbowHeelArcLengthMm) {
            elbowParts.push(`Heel L ${formatMmForUnit(gh.elbowHeelArcLengthMm, ductDimUnit)}${unitTag}`);
          }
          const elbowRow: ElbowFittingBreakdown = {
            measurementId: item.id,
            runName,
            system,
            vertexIndex: 0,
            code: 'P1',
            fittingType: 'ELBOW_ARC',
            category: 'ELBOW',
            name: ar ? `كوع ${deg}°` : `Elbow ${deg}°`,
            shape: gh.shape,
            widthMm: gh.widthMm,
            heightMm: gh.heightMm,
            diameterMm: gh.diameterMm,
            sizeText: gh.sizeText,
            angleDeg: deg,
            radiusClMm: gh.elbowRadiusClMm,
            radiusHeelMm: gh.elbowRadiusHeelMm,
            arcLengthMm: gh.elbowHeelArcLengthMm,
            heelArcLengthMm: gh.elbowHeelArcLengthMm,
            elevationMm: gh.elevationMm,
            cfm: gh.cfm,
            info: elbowParts.join(' · '),
          };
          elbows.push(elbowRow);
          allElbowsAndFittings.push(elbowRow);
        }
      } else {
        for (const seg of gh.segments) {
          const code = `S${seg.segmentIndex + 1}`;
          if (seg.isReducer) {
            const fromShape = seg.startShape ?? gh.shape;
            const fromSizeText =
              formatDuctSizeTupleForUnit(
                fromShape,
                seg.startWidthMm,
                seg.startHeightMm,
                seg.startDiameterMm,
                ductDimUnit
              ) || '—';
            const toSizeText =
              formatDuctSizeTupleForUnit(
                seg.shape,
                seg.widthMm,
                seg.heightMm,
                seg.diameterMm,
                ductDimUnit
              ) || seg.sizeText;
            const redRow: ReducerPieceBreakdown = {
              measurementId: item.id,
              runName,
              system,
              segmentIndex: seg.segmentIndex,
              code,
              fromShape,
              fromWidthMm: seg.startWidthMm,
              fromHeightMm: seg.startHeightMm,
              fromDiameterMm: seg.startDiameterMm,
              toShape: seg.shape,
              toWidthMm: seg.widthMm,
              toHeightMm: seg.heightMm,
              toDiameterMm: seg.diameterMm,
              fromSizeText,
              toSizeText,
              lengthMeters: seg.lengthMeters,
              lengthMm: Math.round(seg.lengthMeters * 1000),
              gaugeLabel: seg.gaugeLabel,
              giAreaSqM: seg.surfaceAreaSqM,
              weightKg: seg.weightKg,
              alignment: 'MIDDLE',
              eccentricSide: 'CENTER',
              alignmentText: formatReducerAlignmentSpec('MIDDLE', 'CENTER', language),
              info: seg.fittingInfo || `${fromSizeText} → ${toSizeText} ${unitTag}`,
            };
            reducers.push(redRow);
            allReducers.push(redRow);
          } else if (seg.isOffset) {
            const dir: DuctOffsetDirection = seg.offsetDirection ?? 'LATERAL';
            const offRow: OffsetPieceBreakdown = {
              measurementId: item.id,
              runName,
              system,
              segmentIndex: seg.segmentIndex,
              code,
              shape: seg.shape,
              widthMm: seg.widthMm,
              heightMm: seg.heightMm,
              diameterMm: seg.diameterMm,
              sizeText: seg.sizeText,
              direction: dir,
              directionText: formatOffsetDirectionLabel(dir, language),
              depthMm: seg.offsetDepthMm,
              depthText:
                seg.offsetDepthMm && seg.offsetDepthMm > 0
                  ? `${formatMmForUnit(seg.offsetDepthMm, ductDimUnit)} ${unitTag}`
                  : '—',
              angleDeg: 45,
              travelMeters: seg.lengthMeters,
              travelMm: Math.round(seg.lengthMeters * 1000),
              horizRunMeters: seg.lengthMeters,
              horizRunMm: Math.round(seg.lengthMeters * 1000),
              gaugeLabel: seg.gaugeLabel,
              giAreaSqM: seg.surfaceAreaSqM,
              weightKg: seg.weightKg,
              info: seg.fittingInfo,
            };
            offsets.push(offRow);
            allOffsets.push(offRow);
          } else {
            const stRow: StraightPieceBreakdown = {
              measurementId: item.id,
              runName,
              system,
              segmentIndex: seg.segmentIndex,
              code,
              name: `${t.ductSegmentPrefix} ${seg.segmentIndex + 1}`,
              shape: seg.shape,
              widthMm: seg.widthMm,
              heightMm: seg.heightMm,
              diameterMm: seg.diameterMm,
              sizeText: seg.sizeText,
              gaugeLabel: seg.gaugeLabel,
              lengthMeters: seg.lengthMeters,
              lengthMm: Math.round(seg.lengthMeters * 1000),
              giAreaSqM: seg.surfaceAreaSqM,
              insulationSqM: seg.insulationSqM,
              weightKg: seg.weightKg,
              elevationMm: seg.elevationMm,
              cfm: seg.cfm,
              riserDeltaMm: 0,
              riserLengthMeters: 0,
              sourceLabel: ar ? 'أداة المسافة' : 'Distance Tool',
              info: seg.fittingInfo,
            };
            straights.push(stRow);
            allStraights.push(stRow);
          }

          if (seg.isElbowArc) {
            const deg = seg.elbowAngleDeg ?? 90;
            const elbowRow: ElbowFittingBreakdown = {
              measurementId: item.id,
              runName,
              system,
              vertexIndex: seg.segmentIndex,
              code: `P${seg.segmentIndex + 1}`,
              fittingType: 'ELBOW_ARC',
              category: 'ELBOW',
              name: ar ? `كوع ${deg}°` : `Elbow ${deg}°`,
              shape: seg.shape,
              widthMm: seg.widthMm,
              heightMm: seg.heightMm,
              diameterMm: seg.diameterMm,
              sizeText: seg.sizeText,
              angleDeg: deg,
              radiusHeelMm: seg.elbowHeelRadiusMm,
              arcLengthMm: seg.elbowHeelLengthMm,
              heelArcLengthMm: seg.elbowHeelLengthMm,
              elevationMm: seg.elevationMm,
              cfm: seg.cfm,
              info: seg.fittingInfo,
            };
            elbows.push(elbowRow);
            allElbowsAndFittings.push(elbowRow);
          }
        }
      }

      const straightLengthMeters = straights.reduce((s, r) => s + r.lengthMeters, 0);
      const straightGiAreaSqM = straights.reduce((s, r) => s + r.giAreaSqM, 0);
      const elbowCount = elbows.length;

      const runSummary: DuctRunBreakdown = {
        measurementId: item.id,
        runName,
        system,
        systemLabel,
        pageNumber: item.pageIndex + 1,
        shape: gh.shape,
        widthMm: gh.widthMm,
        heightMm: gh.heightMm,
        diameterMm: gh.diameterMm,
        gaugeLabel: gh.gaugeLabel,
        netLengthMeters: gh.lengthMeters,
        netLengthMm: Math.round(gh.lengthMeters * 1000),
        totalGiAreaSqM: gh.giAreaSqM,
        totalInsulationSqM: gh.insulationSqM,
        totalWeightKg: gh.weightKg,
        estimatedSheets: gh.estimatedSheets,
        cfm: gh.cfm,
        elevationMm: gh.elevationMm,
        straights,
        reducers,
        offsets,
        elbows,
        otherFittings,
        straightLengthMeters,
        straightGiAreaSqM,
        reducerCount: reducers.length,
        offsetCount: offsets.length,
        elbowCount,
        otherCount: 0,
      };

      byRunId[item.id] = runSummary;
      runs.push(runSummary);

      totalStraightLengthMeters += straightLengthMeters;
      totalStraightCount += straights.length;
      totalReducerCount += reducers.length;
      totalOffsetCount += offsets.length;
      totalElbowCount += elbowCount;
      totalGiAreaSqM += gh.giAreaSqM;
      continue;
    }

    if (!dm) continue;

    const runName = ductDetails.mainLineDisplayName;
    const system = dm.system;
    const systemLabel = t.ductSystems[system];
    const effElbowWidth = getEffectiveElbowWidthMm(dm);

    const straights: StraightPieceBreakdown[] = [];
    const reducers: ReducerPieceBreakdown[] = [];
    const offsets: OffsetPieceBreakdown[] = [];
    const elbows: ElbowFittingBreakdown[] = [];
    const otherFittings: ElbowFittingBreakdown[] = [];

    const handledReducerSegs = new Set<number>();
    const handledOffsetSegs = new Set<number>();

    // 1. Inspect resolved sections (or fallback raw segments if uncalibrated)
    const secCount = Math.max(ductDetails.sections.length, Math.max(0, item.points.length - 1));
    for (let idx = 0; idx < secCount; idx++) {
      const sec = ductDetails.sections[idx];
      const prevSec = idx > 0 ? ductDetails.sections[idx - 1] : undefined;
      const spec = dm.segments?.find((s) => s.segmentIndex === idx);
      const curve = dm.segmentCurves?.find((c) => c.segmentIndex === idx);

      const disp = resolveDuctSegmentDisplayNameAndInfo({
        segmentIndex: idx,
        spec,
        section: sec,
        prevSection: prevSec,
        curve,
        language,
        dimUnit: ductDimUnit,
        fallbackSegmentPrefix: t.ductSegmentPrefix,
      });

      const isReducer = Boolean(sec?.isReducer || curve?.kind === 'REDUCER');
      const isOffset = !isReducer && Boolean(sec?.isOffset || curve?.kind === 'OFFSET');
      const code = `S${idx + 1}`;

      const effShape = spec?.shape ?? sec?.shape ?? dm.shape;
      const effW = spec?.widthMm ?? sec?.widthMm ?? dm.widthMm;
      const effH = spec?.heightMm ?? sec?.heightMm ?? dm.heightMm;
      const effD = spec?.diameterMm ?? sec?.diameterMm ?? dm.diameterMm;
      const sizeText =
        sec?.sizeText && sec.sizeText !== '—'
          ? sec.sizeText
          : formatDuctSizeTupleForUnit(effShape, effW, effH, effD, 'mm') || ductDetails.sizeText;

      if (isReducer) {
        handledReducerSegs.add(idx);
        const fromShape = sec?.startShape ?? prevSec?.shape ?? dm.shape;
        const fromW = sec?.startWidthMm ?? prevSec?.widthMm ?? dm.widthMm;
        const fromH = sec?.startHeightMm ?? prevSec?.heightMm ?? dm.heightMm;
        const fromD = sec?.startDiameterMm ?? prevSec?.diameterMm ?? dm.diameterMm;
        const toW = spec?.widthMm ?? curve?.endWidthMm ?? effW;
        const toH = spec?.heightMm ?? curve?.endHeightMm ?? effH;
        const toD = spec?.diameterMm ?? curve?.endDiameterMm ?? effD;
        const fromSizeText =
          formatDuctSizeTupleForUnit(fromShape, fromW, fromH, fromD, ductDimUnit) || '—';
        const toSizeText =
          formatDuctSizeTupleForUnit(effShape, toW, toH, toD, ductDimUnit) || sizeText;

        const alignment: DuctReducerAlignment =
          spec?.reducerAlignment ?? curve?.reducerAlignment ?? sec?.reducerAlignment ?? 'MIDDLE';
        const eccentricSide: DuctEccentricSide =
          spec?.eccentricSide ?? curve?.eccentricSide ?? sec?.eccentricSide ?? 'CENTER';
        const redLenM = sec?.totalLengthMeters ?? 0;
        const redGiArea = sec?.surfaceAreaSqM ?? 0;
        const redGauge = sec?.gaugeLabel ?? ductDetails.gaugeLabel;
        const redWeight =
          effShape === 'FLEX' || system === 'FLEX'
            ? 0
            : computeGiWeightKg(redGiArea, redGauge);

        const reducerRow: ReducerPieceBreakdown = {
          measurementId: item.id,
          runName,
          system,
          segmentIndex: idx,
          code,
          fromShape,
          fromWidthMm: fromW,
          fromHeightMm: fromH,
          fromDiameterMm: fromD,
          toShape: effShape,
          toWidthMm: toW,
          toHeightMm: toH,
          toDiameterMm: toD,
          fromSizeText,
          toSizeText,
          lengthMeters: redLenM,
          lengthMm: Math.round(redLenM * 1000),
          gaugeLabel: redGauge,
          giAreaSqM: redGiArea,
          weightKg: redWeight,
          alignment,
          eccentricSide,
          alignmentText: formatReducerAlignmentSpec(alignment, eccentricSide, language),
          info: disp.displayInfo,
        };
        reducers.push(reducerRow);
        allReducers.push(reducerRow);
      } else if (isOffset) {
        handledOffsetSegs.add(idx);
        const direction: DuctOffsetDirection =
          spec?.offsetDirection ?? curve?.offsetDirection ?? sec?.offsetDirection ?? 'LATERAL';
        const depthMm = spec?.offsetDepthMm ?? curve?.offsetDepthMm ?? sec?.offsetDepthMm;
        const angleDeg =
          spec?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? sec?.offsetElbowAngleDeg ?? 45;
        const travelMeters = sec?.offsetSlantLengthMeters ?? sec?.totalLengthMeters ?? 0;
        const horizRunMeters = sec?.horizontalLengthMeters ?? 0;
        const offGiArea = sec?.surfaceAreaSqM ?? 0;
        const offGauge = sec?.gaugeLabel ?? ductDetails.gaugeLabel;
        const offWeight =
          effShape === 'FLEX' || system === 'FLEX'
            ? 0
            : computeGiWeightKg(offGiArea, offGauge);
        const unitSizeText =
          formatDuctSizeTupleForUnit(effShape, effW, effH, effD, ductDimUnit) || sizeText;

        const offsetRow: OffsetPieceBreakdown = {
          measurementId: item.id,
          runName,
          system,
          segmentIndex: idx,
          code,
          shape: effShape,
          widthMm: effW,
          heightMm: effH,
          diameterMm: effD,
          sizeText: unitSizeText,
          direction,
          directionText: formatOffsetDirectionLabel(direction, language),
          depthMm,
          depthText:
            depthMm && depthMm > 0
              ? `${formatMmForUnit(depthMm, ductDimUnit)} ${unitTag}`
              : '—',
          angleDeg: Math.round(angleDeg),
          travelMeters,
          travelMm: Math.round(travelMeters * 1000),
          horizRunMeters,
          horizRunMm: Math.round(horizRunMeters * 1000),
          gaugeLabel: offGauge,
          giAreaSqM: offGiArea,
          weightKg: offWeight,
          info:
            disp.displayInfo ||
            formatOffsetDirectionSpec(direction, depthMm, angleDeg, ductDimUnit, language),
        };
        offsets.push(offsetRow);
        allOffsets.push(offsetRow);
      } else {
        const sourceLabel =
          spec?.source === 'AI'
            ? t.ductSegSourceAi
            : spec?.source === 'CAD'
              ? t.ductSegSourceCad
              : sec?.hasOverride
                ? t.ductSegSourceManual
                : t.ductSegInheritDefault;
        const segLenM = sec?.totalLengthMeters ?? 0;
        const segGiArea = sec?.surfaceAreaSqM ?? 0;
        const segGauge = sec?.gaugeLabel ?? ductDetails.gaugeLabel;
        const segWeight =
          effShape === 'FLEX' || system === 'FLEX'
            ? 0
            : computeGiWeightKg(segGiArea, segGauge);
        const segInsSqM =
          insulationEnabled && segLenM > 0
            ? computeDuctInsulationWrapAreaSqM(
                effShape,
                effW,
                effH,
                effD,
                segLenM,
                insThickMm
              )
            : 0;

        const straightRow: StraightPieceBreakdown = {
          measurementId: item.id,
          runName,
          system,
          segmentIndex: idx,
          code,
          name: disp.displayName,
          shape: effShape,
          widthMm: effW,
          heightMm: effH,
          diameterMm: effD,
          sizeText,
          gaugeLabel: segGauge,
          lengthMeters: segLenM,
          lengthMm: Math.round(segLenM * 1000),
          giAreaSqM: segGiArea,
          insulationSqM: segInsSqM,
          weightKg: segWeight,
          elevationMm: sec?.elevationMm,
          cfm: sec?.cfm,
          velocityMs: sec?.velocityMs,
          frictionPaPerM: sec?.frictionPaPerM,
          riserDeltaMm: sec?.riserDeltaMm ?? 0,
          riserLengthMeters: sec?.riserLengthMeters ?? 0,
          sourceLabel,
          info: disp.displayInfo || spec?.info || '',
        };
        straights.push(straightRow);
        allStraights.push(straightRow);
      }
    }

    // 2. Inspect vertex fittings & add any vertex-only Reducers / Offsets / Elbows / Other Fittings
    for (const ev of ductDetails.pointEvents) {
      if (ev.fittingType === 'NONE') continue;
      const adjSegIdx = Math.max(
        0,
        Math.min(Math.max(0, item.points.length - 2), ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1))
      );
      const adjSec = ductDetails.sections[adjSegIdx];
      const evDisp = resolveDuctVertexFittingDisplayNameAndInfo({
        event: ev,
        section: adjSec,
        baseMeta: dm,
        language,
        dimUnit: ductDimUnit,
      });
      const code = `P${ev.vertexIndex + 1}`;
      const linkedSeg = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);

      if (ev.fittingType === 'REDUCER') {
        if (!handledReducerSegs.has(linkedSeg)) {
          handledReducerSegs.add(linkedSeg);
          const vFromShape = adjSec?.startShape ?? dm.shape;
          const vFromW = adjSec?.startWidthMm ?? dm.widthMm;
          const vFromH = adjSec?.startHeightMm ?? dm.heightMm;
          const vFromD = adjSec?.startDiameterMm ?? dm.diameterMm;
          const vToShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = ev.endDiameterMm
            ? 'ROUND'
            : adjSec?.shape ?? dm.shape;
          const vToW = ev.endWidthMm ?? (!ev.endDiameterMm ? adjSec?.widthMm ?? dm.widthMm : undefined);
          const vToH =
            ev.endHeightMm ??
            (vToW ? adjSec?.heightMm ?? dm.heightMm ?? vToW : undefined);
          const vToD = ev.endDiameterMm;
          const fromSizeText =
            adjSec?.startWidthMm || adjSec?.startDiameterMm
              ? formatDuctSizeTupleForUnit(
                  adjSec.startShape ?? dm.shape,
                  adjSec.startWidthMm,
                  adjSec.startHeightMm,
                  adjSec.startDiameterMm,
                  ductDimUnit
                )
              : formatDuctSizeTupleForUnit(dm.shape, dm.widthMm, dm.heightMm, dm.diameterMm, ductDimUnit) ||
                '—';
          const toSizeText = ev.endDiameterMm
            ? `Ø${formatMmForUnit(ev.endDiameterMm, ductDimUnit)}`
            : ev.endWidthMm
              ? `${formatMmForUnit(ev.endWidthMm, ductDimUnit)}×${formatMmForUnit(
                  ev.endHeightMm ?? dm.heightMm ?? ev.endWidthMm,
                  ductDimUnit
                )}`
              : ev.connectionSize || '—';
          const alignment: DuctReducerAlignment = ev.reducerAlignment ?? 'MIDDLE';
          const eccentricSide: DuctEccentricSide = ev.eccentricSide ?? 'CENTER';

          const redRow: ReducerPieceBreakdown = {
            measurementId: item.id,
            runName,
            system,
            vertexIndex: ev.vertexIndex,
            code,
            fromShape: vFromShape,
            fromWidthMm: vFromW,
            fromHeightMm: vFromH,
            fromDiameterMm: vFromD,
            toShape: vToShape,
            toWidthMm: vToW,
            toHeightMm: vToH,
            toDiameterMm: vToD,
            fromSizeText,
            toSizeText,
            lengthMeters: 0,
            lengthMm: 0,
            gaugeLabel: adjSec?.gaugeLabel ?? ductDetails.gaugeLabel,
            giAreaSqM: 0,
            weightKg: 0,
            alignment,
            eccentricSide,
            alignmentText: formatReducerAlignmentSpec(alignment, eccentricSide, language),
            info: evDisp.displayInfo,
          };
          reducers.push(redRow);
          allReducers.push(redRow);
        }
        continue;
      }

      if (ev.fittingType === 'OFFSET') {
        if (!handledOffsetSegs.has(linkedSeg)) {
          handledOffsetSegs.add(linkedSeg);
          const direction: DuctOffsetDirection = ev.offsetDirection ?? 'LATERAL';
          const angleDeg = ev.angleDeg ?? 45;
          const geo = computeDuctOffsetGeometry(ev.offsetDepthMm, angleDeg);
          const vOffShape = adjSec?.shape ?? dm.shape;
          const vOffW = adjSec?.widthMm ?? dm.widthMm;
          const vOffH = adjSec?.heightMm ?? dm.heightMm;
          const vOffD = adjSec?.diameterMm ?? dm.diameterMm;
          const sizeText =
            formatDuctSizeTupleForUnit(
              vOffShape,
              vOffW,
              vOffH,
              vOffD,
              ductDimUnit
            ) || ductDetails.sizeText;
          const travelMeters = geo ? geo.travelMm / 1000 : 0;
          const horizRunMeters = geo ? geo.runMm / 1000 : 0;

          const offRow: OffsetPieceBreakdown = {
            measurementId: item.id,
            runName,
            system,
            vertexIndex: ev.vertexIndex,
            code,
            shape: vOffShape,
            widthMm: vOffW,
            heightMm: vOffH,
            diameterMm: vOffD,
            sizeText,
            direction,
            directionText: formatOffsetDirectionLabel(direction, language),
            depthMm: ev.offsetDepthMm,
            depthText:
              ev.offsetDepthMm && ev.offsetDepthMm > 0
                ? `${formatMmForUnit(ev.offsetDepthMm, ductDimUnit)} ${unitTag}`
                : '—',
            angleDeg: Math.round(angleDeg),
            travelMeters,
            travelMm: Math.round(travelMeters * 1000),
            horizRunMeters,
            horizRunMm: Math.round(horizRunMeters * 1000),
            gaugeLabel: adjSec?.gaugeLabel ?? ductDetails.gaugeLabel,
            giAreaSqM: 0,
            weightKg: 0,
            info:
              evDisp.displayInfo ||
              formatOffsetDirectionSpec(direction, ev.offsetDepthMm, angleDeg, ductDimUnit, language),
          };
          offsets.push(offRow);
          allOffsets.push(offRow);
        }
        continue;
      }

      const isElbow =
        ev.fittingType === 'ELBOW_90' ||
        ev.fittingType === 'ELBOW_60' ||
        ev.fittingType === 'ELBOW_45' ||
        ev.fittingType === 'ELBOW_30' ||
        ev.fittingType === 'ELBOW_ARC';

      const adjEffWidth =
        (adjSec
          ? getEffectiveElbowWidthMm({
              shape: adjSec.shape,
              widthMm: adjSec.widthMm,
              diameterMm: adjSec.diameterMm,
            })
          : undefined) ?? effElbowWidth;

      const heelR =
        ev.heelRadiusMm ??
        (ev.arcRadiusMm && adjEffWidth
          ? centerlineToHeelRadiusMm(ev.arcRadiusMm, adjEffWidth)
          : undefined);

      const fittingAngle =
        ev.angleDeg ??
        (ev.fittingType === 'ELBOW_30'
          ? 30
          : ev.fittingType === 'ELBOW_45'
            ? 45
            : ev.fittingType === 'ELBOW_60'
              ? 60
              : ev.fittingType === 'ELBOW_90'
                ? 90
                : undefined);
      const effHeelRForLen = heelR ?? ev.arcRadiusMm;
      const computedHeelArcLenMm =
        (heelR && ev.heelArcLengthMm ? ev.heelArcLengthMm : undefined) ??
        (effHeelRForLen && fittingAngle
          ? Math.max(1, Math.round(effHeelRForLen * ((fittingAngle * Math.PI) / 180)))
          : ev.arcLengthMm);

      const fittingRow: ElbowFittingBreakdown = {
        measurementId: item.id,
        runName,
        system,
        vertexIndex: ev.vertexIndex,
        code,
        fittingType: ev.fittingType,
        category: isElbow ? 'ELBOW' : 'OTHER',
        name: evDisp.displayName || t.ductVertexTypes[ev.fittingType],
        shape: adjSec?.shape ?? dm.shape,
        widthMm: adjSec?.widthMm ?? dm.widthMm,
        heightMm: adjSec?.heightMm ?? dm.heightMm,
        diameterMm: adjSec?.diameterMm ?? dm.diameterMm,
        sizeText: adjSec?.sizeText ?? ductDetails.sizeText,
        angleDeg: fittingAngle,
        radiusClMm: ev.arcRadiusMm,
        radiusHeelMm: effHeelRForLen,
        arcLengthMm: ev.arcLengthMm,
        heelArcLengthMm: isElbow ? computedHeelArcLenMm : undefined,
        connectionSize: ev.connectionSize,
        elevationMm: ev.downstreamElevationMm,
        cfm: ev.downstreamCfm,
        note: ev.note,
        info: evDisp.displayInfo,
      };

      if (isElbow) {
        elbows.push(fittingRow);
      } else {
        otherFittings.push(fittingRow);
      }
      allElbowsAndFittings.push(fittingRow);
    }

    const straightLengthMeters = straights.reduce((s, r) => s + r.lengthMeters, 0);
    const straightGiAreaSqM = straights.reduce((s, r) => s + r.giAreaSqM, 0);
    const elbowCount = elbows.length + ductDetails.fittingCounts.riserElbows;
    const otherCount = otherFittings.length;

    const runSummary: DuctRunBreakdown = {
      measurementId: item.id,
      runName,
      system,
      systemLabel,
      pageNumber: item.pageIndex + 1,
      shape: dm.shape,
      widthMm: dm.widthMm,
      heightMm: dm.heightMm,
      diameterMm: dm.diameterMm,
      gaugeLabel: ductDetails.gaugeLabel,
      netLengthMeters: ductDetails.netLengthMeters,
      netLengthMm: Math.round(ductDetails.netLengthMeters * 1000),
      totalGiAreaSqM: ductDetails.totalGiAreaSqM,
      totalInsulationSqM: ductDetails.totalInsulationSqM,
      totalWeightKg: ductDetails.totalWeightKg,
      estimatedSheets: ductDetails.estimatedSheets,
      cfm: dm.cfm,
      elevationMm: dm.elevationMm,
      velocityMs: ductDetails.maxVelocityMs,
      frictionPaPerM: ductDetails.frictionPaPerM,
      exportStatus: dm.exportStatus,
      straights,
      reducers,
      offsets,
      elbows,
      otherFittings,
      straightLengthMeters,
      straightGiAreaSqM,
      reducerCount: reducers.length,
      offsetCount: offsets.length,
      elbowCount,
      otherCount,
    };

    byRunId[item.id] = runSummary;
    runs.push(runSummary);

    totalStraightLengthMeters += straightLengthMeters;
    totalStraightCount += straights.length;
    totalReducerCount += reducers.length;
    totalOffsetCount += offsets.length;
    totalElbowCount += elbowCount;
    totalOtherFittingsCount += otherCount;
    totalGiAreaSqM += ductDetails.totalGiAreaSqM;

    if (ductDetails.fittingCounts.riserElbows > 0) {
      allElbowsAndFittings.push({
        measurementId: item.id,
        runName,
        system,
        vertexIndex: -1,
        code: ar ? 'رايزر' : 'Riser',
        fittingType: 'ELBOW_90',
        category: 'ELBOW',
        name: ar
          ? `أكواع رايزر رأسية (${ductDetails.fittingCounts.riserElbows})`
          : `Riser Elbows (${ductDetails.fittingCounts.riserElbows})`,
        shape: dm.shape,
        widthMm: dm.widthMm,
        heightMm: dm.heightMm,
        diameterMm: dm.diameterMm,
        sizeText: ductDetails.sizeText,
        angleDeg: 90,
        info: ar
          ? `رايزر +${ductDetails.riserLengthMeters.toFixed(2)} م`
          : `Riser +${ductDetails.riserLengthMeters.toFixed(2)} m`,
      });
    }
  }

  return {
    byRunId,
    runs,
    straights: allStraights,
    reducers: allReducers,
    offsets: allOffsets,
    elbowsAndFittings: allElbowsAndFittings,
    totals: {
      totalStraightLengthMeters,
      totalStraightCount,
      totalReducerCount,
      totalOffsetCount,
      totalElbowCount,
      totalOtherFittingsCount,
      totalGiAreaSqM,
    },
  };
}
