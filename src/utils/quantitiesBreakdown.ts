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
  return ar ? 'أوفست جانبي ↔' : 'Lateral Offset ↔';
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
        const seg0 = gh.segments[0];
        const hasCurveOffset = Boolean(
          seg0?.isOffset && seg0.offsetDirection && seg0.offsetDepthMm && seg0.offsetDepthMm >= 25
        );
        const curveRedFrac = gh.isReducer && hasCurveOffset ? 0.5 : 1;
        const curveRedGi = gh.isReducer ? gh.giAreaSqM * curveRedFrac : 0;
        const curveRedWt = gh.isReducer ? gh.weightKg * curveRedFrac : 0;
        const curveOffGi = hasCurveOffset ? (gh.isReducer ? gh.giAreaSqM - curveRedGi : gh.giAreaSqM) : 0;
        const curveOffWt = hasCurveOffset ? (gh.isReducer ? gh.weightKg - curveRedWt : gh.weightKg) : 0;

        if (gh.isReducer) {
          const fromShape = gh.shape;
          const toShape = gh.endShape ?? gh.shape;
          const fromSizeText =
            formatDuctSizeTupleForUnit(fromShape, gh.widthMm, gh.heightMm, gh.diameterMm, ductDimUnit) ||
            '—';
          const toSizeText =
            formatDuctSizeTupleForUnit(toShape, gh.endWidthMm, gh.endHeightMm, gh.endDiameterMm, ductDimUnit) ||
            '—';
          const align: DuctReducerAlignment =
            gh.reducerAlignment ?? item.groupMeta?.reducerAlignment ?? 'MIDDLE';
          const alignSpecText = formatReducerAlignmentSpec(align, 'CENTER', language);
          const redRow: ReducerPieceBreakdown = {
            measurementId: item.id,
            runName,
            system,
            segmentIndex: 0,
            code: hasCurveOffset ? 'R1' : 'S1',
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
            lengthMeters: hasCurveOffset ? gh.lengthMeters * 0.5 : gh.lengthMeters,
            lengthMm: Math.round((hasCurveOffset ? gh.lengthMeters * 0.5 : gh.lengthMeters) * 1000),
            gaugeLabel: gh.gaugeLabel,
            giAreaSqM: curveRedGi,
            weightKg: curveRedWt,
            alignment: align,
            eccentricSide: 'CENTER',
            alignmentText: alignSpecText,
            info: `${fromSizeText} → ${toSizeText} ${unitTag} · ${alignSpecText}`,
          };
          reducers.push(redRow);
          allReducers.push(redRow);
        }

        if (hasCurveOffset && seg0) {
          const dir: DuctOffsetDirection = seg0.offsetDirection ?? 'LATERAL';
          const curveAngleDeg = seg0.offsetElbowAngleDeg ?? 45;
          const offShape = gh.isReducer ? (gh.endShape ?? gh.shape) : gh.shape;
          const offW = gh.isReducer ? gh.endWidthMm : gh.widthMm;
          const offH = gh.isReducer ? gh.endHeightMm : gh.heightMm;
          const offD = gh.isReducer ? gh.endDiameterMm : gh.diameterMm;
          const offSizeText =
            formatDuctSizeTupleForUnit(offShape, offW, offH, offD, ductDimUnit) || gh.sizeText;
          const geo = computeDuctOffsetGeometry(seg0.offsetDepthMm, curveAngleDeg);
          const travelMeters =
            seg0.offsetSlantLengthMeters ?? (geo ? geo.travelMm / 1000 : gh.lengthMeters);
          const horizRunMeters = geo ? geo.runMm / 1000 : gh.lengthMeters;
          const offRow: OffsetPieceBreakdown = {
            measurementId: item.id,
            runName,
            system,
            segmentIndex: 0,
            code: 'O1',
            shape: offShape,
            widthMm: offW,
            heightMm: offH,
            diameterMm: offD,
            sizeText: offSizeText,
            direction: dir,
            directionText: formatOffsetDirectionLabel(dir, language),
            depthMm: seg0.offsetDepthMm,
            depthText:
              seg0.offsetDepthMm && seg0.offsetDepthMm > 0
                ? `${formatMmForUnit(seg0.offsetDepthMm, ductDimUnit)} ${unitTag}`
                : '—',
            angleDeg: Math.round(curveAngleDeg),
            travelMeters,
            travelMm: Math.round(travelMeters * 1000),
            horizRunMeters,
            horizRunMm: Math.round(horizRunMeters * 1000),
            gaugeLabel: gh.gaugeLabel,
            giAreaSqM: curveOffGi,
            weightKg: curveOffWt,
            info: formatOffsetDirectionSpec(
              dir,
              seg0.offsetDepthMm,
              curveAngleDeg,
              ductDimUnit,
              language
            ),
          };
          offsets.push(offRow);
          allOffsets.push(offRow);
        }

        if (!gh.isReducer && !hasCurveOffset) {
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
          const segIsRed = Boolean(seg.isReducer);
          const segIsOff = Boolean(seg.isOffset);
          const redFrac = segIsRed && segIsOff ? 0.5 : 1;
          const redGi = segIsRed ? seg.surfaceAreaSqM * redFrac : 0;
          const redWt = segIsRed ? seg.weightKg * redFrac : 0;
          const offGi = segIsOff ? (segIsRed ? seg.surfaceAreaSqM - redGi : seg.surfaceAreaSqM) : 0;
          const offWt = segIsOff ? (segIsRed ? seg.weightKg - redWt : seg.weightKg) : 0;

          if (segIsRed) {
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
            const segAlign: DuctReducerAlignment =
              seg.reducerAlignment ??
              gh.reducerAlignment ??
              item.groupMeta?.reducerAlignment ??
              'MIDDLE';
            const alignText = formatReducerAlignmentSpec(segAlign, 'CENTER', language);
            const redLenM = segIsOff ? seg.lengthMeters * 0.5 : seg.lengthMeters;
            const redRow: ReducerPieceBreakdown = {
              measurementId: item.id,
              runName,
              system,
              segmentIndex: seg.segmentIndex,
              code: segIsOff ? `R${seg.segmentIndex + 1}` : code,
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
              lengthMeters: redLenM,
              lengthMm: Math.round(redLenM * 1000),
              gaugeLabel: seg.gaugeLabel,
              giAreaSqM: redGi,
              weightKg: redWt,
              alignment: segAlign,
              eccentricSide: 'CENTER',
              alignmentText: alignText,
              info: `${fromSizeText} → ${toSizeText} ${unitTag} · ${alignText}`,
            };
            reducers.push(redRow);
            allReducers.push(redRow);
          }

          if (segIsOff) {
            const dir: DuctOffsetDirection = seg.offsetDirection ?? 'LATERAL';
            const segAngleDeg = seg.offsetElbowAngleDeg ?? 45;
            const geo = computeDuctOffsetGeometry(seg.offsetDepthMm, segAngleDeg);
            const offTravelM =
              seg.offsetSlantLengthMeters ?? (geo ? geo.travelMm / 1000 : seg.lengthMeters);
            const offHorizM = geo ? geo.runMm / 1000 : seg.lengthMeters;
            const offSizeText =
              formatDuctSizeTupleForUnit(
                seg.shape,
                seg.widthMm,
                seg.heightMm,
                seg.diameterMm,
                ductDimUnit
              ) || seg.sizeText;
            const offRow: OffsetPieceBreakdown = {
              measurementId: item.id,
              runName,
              system,
              segmentIndex: seg.segmentIndex,
              code: segIsRed ? `O${seg.segmentIndex + 1}` : code,
              shape: seg.shape,
              widthMm: seg.widthMm,
              heightMm: seg.heightMm,
              diameterMm: seg.diameterMm,
              sizeText: offSizeText,
              direction: dir,
              directionText: formatOffsetDirectionLabel(dir, language),
              depthMm: seg.offsetDepthMm,
              depthText:
                seg.offsetDepthMm && seg.offsetDepthMm > 0
                  ? `${formatMmForUnit(seg.offsetDepthMm, ductDimUnit)} ${unitTag}`
                  : '—',
              angleDeg: Math.round(segAngleDeg),
              travelMeters: offTravelM,
              travelMm: Math.round(offTravelM * 1000),
              horizRunMeters: offHorizM,
              horizRunMm: Math.round(offHorizM * 1000),
              gaugeLabel: seg.gaugeLabel,
              giAreaSqM: offGi,
              weightKg: offWt,
              info: formatOffsetDirectionSpec(
                dir,
                seg.offsetDepthMm,
                segAngleDeg,
                ductDimUnit,
                language
              ),
            };
            offsets.push(offRow);
            allOffsets.push(offRow);
          }

          if (!segIsRed && !segIsOff) {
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
      const isOffset = Boolean(sec?.isOffset || curve?.kind === 'OFFSET');
      const code = `S${idx + 1}`;

      const effShape = spec?.shape ?? sec?.shape ?? dm.shape;
      const effW = spec?.widthMm ?? sec?.widthMm ?? dm.widthMm;
      const effH = spec?.heightMm ?? sec?.heightMm ?? dm.heightMm;
      const effD = spec?.diameterMm ?? sec?.diameterMm ?? dm.diameterMm;
      const sizeText =
        sec?.sizeText && sec.sizeText !== '—'
          ? sec.sizeText
          : formatDuctSizeTupleForUnit(effShape, effW, effH, effD, 'mm') || ductDetails.sizeText;

      const secTotalGi = sec?.surfaceAreaSqM ?? 0;
      const secGauge = sec?.gaugeLabel ?? ductDetails.gaugeLabel;
      const secTotalWeight =
        effShape === 'FLEX' || system === 'FLEX'
          ? 0
          : computeGiWeightKg(secTotalGi, secGauge);
      const redShare = isReducer && isOffset ? 0.5 : 1;
      const redGiArea = isReducer ? secTotalGi * redShare : 0;
      const redWeight = isReducer ? secTotalWeight * redShare : 0;
      const offGiArea = isOffset ? (isReducer ? secTotalGi - redGiArea : secTotalGi) : 0;
      const offWeight = isOffset ? (isReducer ? secTotalWeight - redWeight : secTotalWeight) : 0;

      if (isReducer) {
        handledReducerSegs.add(idx);
        const fromShape = sec?.startShape ?? prevSec?.shape ?? dm.shape;
        const fromW = sec?.startWidthMm ?? prevSec?.widthMm ?? dm.widthMm;
        const fromH = sec?.startHeightMm ?? prevSec?.heightMm ?? dm.heightMm;
        const fromD = sec?.startDiameterMm ?? prevSec?.diameterMm ?? dm.diameterMm;
        const toW =
          curve?.endWidthMm ?? (sec?.isReducer ? sec.widthMm : undefined) ?? spec?.widthMm ?? effW;
        const toH =
          curve?.endHeightMm ??
          (sec?.isReducer ? sec.heightMm : undefined) ??
          spec?.heightMm ??
          effH;
        const toD =
          curve?.endDiameterMm ??
          (sec?.isReducer ? sec.diameterMm : undefined) ??
          spec?.diameterMm ??
          effD;
        const fromSizeText =
          formatDuctSizeTupleForUnit(fromShape, fromW, fromH, fromD, ductDimUnit) || '—';
        const toSizeText =
          formatDuctSizeTupleForUnit(effShape, toW, toH, toD, ductDimUnit) || sizeText;

        const alignment: DuctReducerAlignment =
          spec?.reducerAlignment ?? curve?.reducerAlignment ?? sec?.reducerAlignment ?? 'MIDDLE';
        const eccentricSide: DuctEccentricSide =
          spec?.eccentricSide ?? curve?.eccentricSide ?? sec?.eccentricSide ?? 'CENTER';
        const alignmentSpecText = formatReducerAlignmentSpec(alignment, eccentricSide, language);
        const redLenM = isOffset
          ? (sec?.horizontalLengthMeters ?? sec?.totalLengthMeters ?? 0) * 0.5
          : (sec?.totalLengthMeters ?? 0);

        const reducerRow: ReducerPieceBreakdown = {
          measurementId: item.id,
          runName,
          system,
          segmentIndex: idx,
          code: isOffset ? `R${idx + 1}` : code,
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
          gaugeLabel: secGauge,
          giAreaSqM: redGiArea,
          weightKg: redWeight,
          alignment,
          eccentricSide,
          alignmentText: alignmentSpecText,
          info: isOffset
            ? `${fromSizeText} → ${toSizeText} · ${alignmentSpecText}`
            : disp.displayInfo || `${fromSizeText} → ${toSizeText} · ${alignmentSpecText}`,
        };
        reducers.push(reducerRow);
        allReducers.push(reducerRow);
      }

      if (isOffset) {
        handledOffsetSegs.add(idx);
        const direction: DuctOffsetDirection =
          spec?.offsetDirection ?? curve?.offsetDirection ?? sec?.offsetDirection ?? 'LATERAL';
        const depthMm = spec?.offsetDepthMm ?? curve?.offsetDepthMm ?? sec?.offsetDepthMm;
        const angleDeg =
          spec?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? sec?.offsetElbowAngleDeg ?? 45;
        const travelMeters = sec?.offsetSlantLengthMeters ?? sec?.totalLengthMeters ?? 0;
        const horizRunMeters = sec?.horizontalLengthMeters ?? 0;
        const unitSizeText =
          formatDuctSizeTupleForUnit(effShape, effW, effH, effD, ductDimUnit) || sizeText;
        const offsetSpecText = formatOffsetDirectionSpec(
          direction,
          depthMm,
          angleDeg,
          ductDimUnit,
          language
        );

        const offsetRow: OffsetPieceBreakdown = {
          measurementId: item.id,
          runName,
          system,
          segmentIndex: idx,
          code: isReducer ? `O${idx + 1}` : code,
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
          gaugeLabel: secGauge,
          giAreaSqM: offGiArea,
          weightKg: offWeight,
          info: isReducer ? offsetSpecText : disp.displayInfo || offsetSpecText,
        };
        offsets.push(offsetRow);
        allOffsets.push(offsetRow);
      }

      if (!isReducer && !isOffset) {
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
          const upstreamSec =
            ev.vertexIndex > 0 ? ductDetails.sections[ev.vertexIndex - 1] : undefined;
          const vFromShape = adjSec?.startShape ?? upstreamSec?.shape ?? dm.shape;
          const vFromW = adjSec?.startWidthMm ?? upstreamSec?.widthMm ?? dm.widthMm;
          const vFromH = adjSec?.startHeightMm ?? upstreamSec?.heightMm ?? dm.heightMm;
          const vFromD = adjSec?.startDiameterMm ?? upstreamSec?.diameterMm ?? dm.diameterMm;
          const vToShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = ev.endDiameterMm
            ? 'ROUND'
            : adjSec?.shape ?? dm.shape;
          const vToW = ev.endWidthMm ?? (!ev.endDiameterMm ? adjSec?.widthMm ?? dm.widthMm : undefined);
          const vToH =
            ev.endHeightMm ??
            (vToW ? adjSec?.heightMm ?? dm.heightMm ?? vToW : undefined);
          const vToD = ev.endDiameterMm;
          const fromSizeText =
            formatDuctSizeTupleForUnit(vFromShape, vFromW, vFromH, vFromD, ductDimUnit) || '—';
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
