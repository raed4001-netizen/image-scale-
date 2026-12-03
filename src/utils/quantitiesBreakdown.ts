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
import { centerlineToHeelRadiusMm, getEffectiveElbowWidthMm } from './smartDuctPathEngine';

export interface StraightPieceBreakdown {
  measurementId: string;
  runName: string;
  system: HvacSystemCategory;
  segmentIndex: number;
  code: string;
  name: string;
  sizeText: string;
  gaugeLabel: string;
  lengthMeters: number;
  giAreaSqM: number;
  elevationMm?: number;
  cfm?: number;
  velocityMs?: number;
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
  fromSizeText: string;
  toSizeText: string;
  lengthMeters: number;
  giAreaSqM: number;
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
  sizeText: string;
  direction: DuctOffsetDirection;
  directionText: string;
  depthMm?: number;
  depthText: string;
  angleDeg: number;
  travelMeters: number;
  horizRunMeters: number;
  giAreaSqM: number;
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
  sizeText: string;
  angleDeg?: number;
  radiusClMm?: number;
  radiusHeelMm?: number;
  arcLengthMm?: number;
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
  netLengthMeters: number;
  totalGiAreaSqM: number;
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
  if (dir === 'DROP') return ar ? 'نزول ↓' : 'Drop ↓';
  if (dir === 'RISE') return ar ? 'صعود ↑' : 'Rise ↑';
  return ar ? 'جانبي ↔' : 'Lateral ↔';
}

export function buildQuantitiesBreakdown(
  rows: QuantitiesComputedRow[],
  language: AppLanguage,
  ductDimUnit: DuctDimUnit = 'mm'
): QuantitiesBreakdownSummary {
  const t = TRANSLATIONS[language];
  const ar = language === 'ar';
  const unitTag = getUnitTag(ductDimUnit, language);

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
    const { item, ductDetails } = row;
    const dm = item.ductMeta;
    if (!dm || !ductDetails) continue;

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
        const fromSizeText =
          formatDuctSizeTupleForUnit(fromShape, fromW, fromH, fromD, ductDimUnit) || '—';
        const toSizeText =
          formatDuctSizeTupleForUnit(
            effShape,
            spec?.widthMm ?? curve?.endWidthMm ?? effW,
            spec?.heightMm ?? curve?.endHeightMm ?? effH,
            spec?.diameterMm ?? curve?.endDiameterMm ?? effD,
            ductDimUnit
          ) || sizeText;

        const alignment: DuctReducerAlignment =
          spec?.reducerAlignment ?? curve?.reducerAlignment ?? sec?.reducerAlignment ?? 'MIDDLE';
        const eccentricSide: DuctEccentricSide =
          spec?.eccentricSide ?? curve?.eccentricSide ?? sec?.eccentricSide ?? 'CENTER';

        const reducerRow: ReducerPieceBreakdown = {
          measurementId: item.id,
          runName,
          system,
          segmentIndex: idx,
          code,
          fromSizeText,
          toSizeText,
          lengthMeters: sec?.totalLengthMeters ?? 0,
          giAreaSqM: sec?.surfaceAreaSqM ?? 0,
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
        const unitSizeText =
          formatDuctSizeTupleForUnit(effShape, effW, effH, effD, ductDimUnit) || sizeText;

        const offsetRow: OffsetPieceBreakdown = {
          measurementId: item.id,
          runName,
          system,
          segmentIndex: idx,
          code,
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
          horizRunMeters,
          giAreaSqM: sec?.surfaceAreaSqM ?? 0,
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

        const straightRow: StraightPieceBreakdown = {
          measurementId: item.id,
          runName,
          system,
          segmentIndex: idx,
          code,
          name: disp.displayName,
          sizeText,
          gaugeLabel: sec?.gaugeLabel ?? ductDetails.gaugeLabel,
          lengthMeters: sec?.totalLengthMeters ?? 0,
          giAreaSqM: sec?.surfaceAreaSqM ?? 0,
          elevationMm: sec?.elevationMm,
          cfm: sec?.cfm,
          velocityMs: sec?.velocityMs,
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
            fromSizeText,
            toSizeText,
            lengthMeters: 0,
            giAreaSqM: 0,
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
          const sizeText =
            formatDuctSizeTupleForUnit(
              adjSec?.shape ?? dm.shape,
              adjSec?.widthMm ?? dm.widthMm,
              adjSec?.heightMm ?? dm.heightMm,
              adjSec?.diameterMm ?? dm.diameterMm,
              ductDimUnit
            ) || ductDetails.sizeText;

          const offRow: OffsetPieceBreakdown = {
            measurementId: item.id,
            runName,
            system,
            vertexIndex: ev.vertexIndex,
            code,
            sizeText,
            direction,
            directionText: formatOffsetDirectionLabel(direction, language),
            depthMm: ev.offsetDepthMm,
            depthText:
              ev.offsetDepthMm && ev.offsetDepthMm > 0
                ? `${formatMmForUnit(ev.offsetDepthMm, ductDimUnit)} ${unitTag}`
                : '—',
            angleDeg: Math.round(angleDeg),
            travelMeters: geo ? geo.travelMm / 1000 : 0,
            horizRunMeters: geo ? geo.runMm / 1000 : 0,
            giAreaSqM: 0,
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

      const fittingRow: ElbowFittingBreakdown = {
        measurementId: item.id,
        runName,
        system,
        vertexIndex: ev.vertexIndex,
        code,
        fittingType: ev.fittingType,
        category: isElbow ? 'ELBOW' : 'OTHER',
        name: evDisp.displayName || t.ductVertexTypes[ev.fittingType],
        sizeText: adjSec?.sizeText ?? ductDetails.sizeText,
        angleDeg:
          ev.angleDeg ??
          (ev.fittingType === 'ELBOW_30'
            ? 30
            : ev.fittingType === 'ELBOW_45'
              ? 45
              : ev.fittingType === 'ELBOW_60'
                ? 60
                : ev.fittingType === 'ELBOW_90'
                  ? 90
                  : undefined),
        radiusClMm: ev.arcRadiusMm,
        radiusHeelMm: heelR,
        arcLengthMm: ev.arcLengthMm,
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
      netLengthMeters: ductDetails.netLengthMeters,
      totalGiAreaSqM: ductDetails.totalGiAreaSqM,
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
