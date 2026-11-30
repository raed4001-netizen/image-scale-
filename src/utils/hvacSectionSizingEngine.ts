import {
  DuctSectionSizingSegment,
  DuctSectionSizingSummary,
  DuctSegmentCurve,
  DuctVelocityStatus,
  DuctVertexEvent,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import {
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import { getSmacnaGaugeLabel } from './hvacFittingsAndSizesEngine';

const CFM_TO_M3S = 0.00047194745;

export function parseCfmFromCadText(text: string): number | undefined {
  if (!text) return undefined;
  const cleaned = text.replace(/,(?=\d{3}\b)/g, '').replace(/,/g, ' ');
  const cfmMatch = cleaned.match(/\b(\d{2,6}(?:\.\d+)?)\s*CFM\b/i);
  if (cfmMatch) {
    const v = Math.round(Number(cfmMatch[1]));
    return v >= 20 && v <= 200000 ? v : undefined;
  }
  const lsMatch = cleaned.match(/\b(\d{2,5}(?:\.\d+)?)\s*L\s*\/\s*S\b/i);
  if (lsMatch) {
    const cfm = Math.round(Number(lsMatch[1]) * 2.11888);
    return cfm >= 20 && cfm <= 200000 ? cfm : undefined;
  }
  const cmhMatch = cleaned.match(/\b(\d{2,6}(?:\.\d+)?)\s*(?:CMH|M3\/H)\b/i);
  if (cmhMatch) {
    const cfm = Math.round(Number(cmhMatch[1]) * 0.588578);
    return cfm >= 20 && cfm <= 200000 ? cfm : undefined;
  }
  return undefined;
}

export function computeEquivalentRoundMm(
  widthMm: number,
  heightMm: number
): number {
  if (widthMm <= 0 || heightMm <= 0) return 0;
  return 1.3 * (Math.pow(widthMm * heightMm, 0.625) / Math.pow(widthMm + heightMm, 0.25));
}

export function computeDuctAirflowMetrics(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  widthMm: number | undefined,
  heightMm: number | undefined,
  diameterMm: number | undefined,
  cfm: number | undefined
): {
  velocityMs?: number;
  velocityFpm?: number;
  frictionPaPerM?: number;
  velocityStatus: DuctVelocityStatus;
} {
  if (!cfm || !Number.isFinite(cfm) || cfm <= 0) {
    return { velocityStatus: 'UNRATED' };
  }

  let areaM2 = 0;
  let eqDiaM = 0;
  if ((shape === 'ROUND' || shape === 'FLEX') && diameterMm && diameterMm > 0) {
    const dM = diameterMm / 1000;
    areaM2 = Math.PI * (dM * 0.5) ** 2;
    eqDiaM = dM;
  } else if (widthMm && widthMm > 0) {
    const h = heightMm && heightMm > 0 ? heightMm : widthMm;
    areaM2 = (widthMm / 1000) * (h / 1000);
    eqDiaM = computeEquivalentRoundMm(widthMm, h) / 1000;
  } else if (diameterMm && diameterMm > 0) {
    const dM = diameterMm / 1000;
    areaM2 = Math.PI * (dM * 0.5) ** 2;
    eqDiaM = dM;
  }

  if (areaM2 <= 1e-6 || eqDiaM <= 1e-4) {
    return { velocityStatus: 'UNRATED' };
  }

  const flowM3s = cfm * CFM_TO_M3S;
  const velocityMs = flowM3s / areaM2;
  const velocityFpm = Math.round(velocityMs * 196.8504);

  // Standard ASHRAE galvanized steel duct Darcy-Weisbach friction estimate (rho = 1.204 kg/m³)
  const rho = 1.204;
  const f = shape === 'FLEX' ? 0.048 : 0.021;
  const frictionPaPerM = (f * rho * velocityMs * velocityMs) / (2 * eqDiaM);

  const velocityStatus: DuctVelocityStatus =
    velocityMs > 7.5 ? 'HIGH_VEL' : velocityMs < 1.2 ? 'LOW_VEL' : 'OK';

  return {
    velocityMs: Number(velocityMs.toFixed(2)),
    velocityFpm,
    frictionPaPerM: Number(frictionPaPerM.toFixed(2)),
    velocityStatus,
  };
}

function calcPerimeterMeters(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  wMm?: number,
  hMm?: number,
  dMm?: number
): number {
  if ((shape === 'ROUND' || shape === 'FLEX') && dMm && dMm > 0) {
    return (Math.PI * dMm) / 1000;
  }
  if (wMm && wMm > 0) {
    const h = hMm && hMm > 0 ? hMm : wMm;
    return (2 * (wMm + h)) / 1000;
  }
  if (dMm && dMm > 0) {
    return (Math.PI * dMm) / 1000;
  }
  return 0;
}

function formatSectionSizeText(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  wMm?: number,
  hMm?: number,
  dMm?: number
): string {
  if ((shape === 'ROUND' || shape === 'FLEX') && dMm && dMm > 0) {
    return `Ø${dMm}`;
  }
  if (wMm && wMm > 0) {
    const h = hMm && hMm > 0 ? hMm : wMm;
    return `${wMm}×${h}`;
  }
  if (dMm && dMm > 0) {
    return `Ø${dMm}`;
  }
  return '—';
}

/**
 * Resolves per-segment duct sections with mid-run Reducer size carry-forward,
 * vertical ΔEL riser duct additions, and ASHRAE velocity / friction drop checks.
 */
export function resolveRunSectionsWithElevations(
  points: NormalizedPoint[],
  meta: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    cfm?: number;
    segmentCurves?: DuctSegmentCurve[];
    events?: DuctVertexEvent[];
  },
  calibration: PageCalibration | undefined,
  aspectRatio: number,
  overrideStartCfm?: number
): DuctSectionSizingSummary {
  const empty: DuctSectionSizingSummary = {
    sections: [],
    horizontalLengthMeters: 0,
    riserLengthMeters: 0,
    totalLengthMeters: 0,
    riserElbowsCount: 0,
    totalSurfaceAreaSqM: 0,
    maxVelocityMs: 0,
    maxFrictionPaPerM: 0,
    hasSizeChanges: false,
    hasElevationChanges: false,
  };
  if (points.length < 2 || !calibration) return empty;
  const mmPerHeight = getScaleFactorPerHeight(calibration, 'mm');
  if (!mmPerHeight || mmPerHeight <= 0) return empty;

  const aspect = Math.max(0.1, aspectRatio || 1);
  const curveBySeg = new Map<number, DuctSegmentCurve>();
  if (meta.segmentCurves) {
    for (const c of meta.segmentCurves) curveBySeg.set(c.segmentIndex, c);
  }
  const eventByVertex = new Map<number, DuctVertexEvent>();
  const reducerEventBySeg = new Map<number, DuctVertexEvent>();
  if (meta.events) {
    for (const ev of meta.events) {
      eventByVertex.set(ev.vertexIndex, ev);
      if (ev.fittingType === 'REDUCER') {
        const segIdx = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
        reducerEventBySeg.set(segIdx, ev);
      }
    }
  }

  let currW = meta.widthMm;
  let currH = meta.heightMm;
  let currD = meta.diameterMm;
  let currEl = meta.elevationMm;
  let currCfm = overrideStartCfm ?? meta.cfm;

  const sections: DuctSectionSizingSegment[] = [];
  let horizontalLengthMeters = 0;
  let riserLengthMeters = 0;
  let riserElbowsCount = 0;
  let totalSurfaceAreaSqM = 0;
  let maxVelocityMs = 0;
  let maxFrictionPaPerM = 0;
  let hasSizeChanges = false;
  let hasElevationChanges = false;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const curve = curveBySeg.get(i);
    const startVertexEv = eventByVertex.get(i);

    let riserDeltaMm = 0;
    if (
      startVertexEv?.downstreamElevationMm !== undefined &&
      Number.isFinite(startVertexEv.downstreamElevationMm)
    ) {
      const nextEl = Math.round(startVertexEv.downstreamElevationMm);
      if (currEl !== undefined && Number.isFinite(currEl)) {
        riserDeltaMm = Math.abs(nextEl - currEl);
      }
      if (riserDeltaMm >= 50) {
        hasElevationChanges = true;
      }
      currEl = nextEl;
    }

    if (startVertexEv?.downstreamCfm !== undefined && startVertexEv.downstreamCfm > 0) {
      currCfm = startVertexEv.downstreamCfm;
    }

    const iso =
      curve?.kind === 'ELBOW_ARC' && curve.apex
        ? solveCircularArcFromThreePoints(a, curve.apex, b, aspect).arcLengthIso
        : isotropicDistance(a, b, aspect);
    const segHorizM = (iso * mmPerHeight) / 1000;
    const segRiserM = riserDeltaMm >= 50 ? riserDeltaMm / 1000 : 0;
    const segRiserElbows = segRiserM > 0 ? 2 : 0;
    const segTotalM = segHorizM + segRiserM;

    const pStartM = calcPerimeterMeters(meta.shape, currW, currH, currD);
    const redSource = curve?.kind === 'REDUCER' ? curve : reducerEventBySeg.get(i);
    let effW = currW;
    let effH = currH;
    let effD = currD;
    let segAreaSqM = 0;

    if (
      redSource &&
      (redSource.endWidthMm || redSource.endHeightMm || redSource.endDiameterMm)
    ) {
      hasSizeChanges = true;
      const nextW = redSource.endWidthMm ?? currW;
      const nextH = redSource.endHeightMm ?? currH;
      const nextD = redSource.endDiameterMm ?? currD;
      const pEndM = calcPerimeterMeters(meta.shape, nextW, nextH, nextD);
      const avgPerimM =
        pStartM > 0 && pEndM > 0
          ? (pStartM + pEndM) * 0.5
          : Math.max(pStartM, pEndM);
      segAreaSqM = segHorizM * avgPerimM + segRiserM * pStartM;
      currW = nextW;
      currH = nextH;
      currD = nextD;
      effW = nextW;
      effH = nextH;
      effD = nextD;
    } else if (pStartM > 0) {
      segAreaSqM = segTotalM * pStartM;
    }

    const airflow = computeDuctAirflowMetrics(meta.shape, effW, effH, effD, currCfm);
    if ((airflow.velocityMs ?? 0) > maxVelocityMs) maxVelocityMs = airflow.velocityMs ?? 0;
    if ((airflow.frictionPaPerM ?? 0) > maxFrictionPaPerM) {
      maxFrictionPaPerM = airflow.frictionPaPerM ?? 0;
    }

    const maxSideMm =
      meta.shape === 'ROUND' || meta.shape === 'FLEX'
        ? effD ?? effW ?? 0
        : Math.max(effW ?? 0, effH ?? effW ?? 0);

    horizontalLengthMeters += segHorizM;
    riserLengthMeters += segRiserM;
    riserElbowsCount += segRiserElbows;
    totalSurfaceAreaSqM += segAreaSqM;

    sections.push({
      segmentIndex: i,
      shape: meta.shape,
      sizeText: formatSectionSizeText(meta.shape, effW, effH, effD),
      widthMm: effW,
      heightMm: effH,
      diameterMm: effD,
      elevationMm: currEl,
      riserDeltaMm,
      riserLengthMeters: segRiserM,
      riserElbowsAdded: segRiserElbows,
      horizontalLengthMeters: segHorizM,
      totalLengthMeters: segTotalM,
      surfaceAreaSqM: segAreaSqM,
      gaugeLabel: meta.shape === 'FLEX' ? 'FLEX' : maxSideMm > 0 ? getSmacnaGaugeLabel(maxSideMm) : '—',
      cfm: currCfm,
      velocityMs: airflow.velocityMs,
      velocityFpm: airflow.velocityFpm,
      frictionPaPerM: airflow.frictionPaPerM,
      velocityStatus: airflow.velocityStatus,
    });
  }

  // Also check end vertex downstreamElevationMm (drop into FCU / diffuser at run termination)
  const lastEv = eventByVertex.get(points.length - 1);
  if (
    lastEv?.downstreamElevationMm !== undefined &&
    Number.isFinite(lastEv.downstreamElevationMm) &&
    currEl !== undefined
  ) {
    const endDelta = Math.abs(Math.round(lastEv.downstreamElevationMm) - currEl);
    if (endDelta >= 50) {
      const endRiserM = endDelta / 1000;
      const pLastM = calcPerimeterMeters(meta.shape, currW, currH, currD);
      hasElevationChanges = true;
      riserLengthMeters += endRiserM;
      riserElbowsCount += 2;
      totalSurfaceAreaSqM += endRiserM * pLastM;
      if (sections.length > 0) {
        const lastSec = sections[sections.length - 1];
        lastSec.riserDeltaMm += endDelta;
        lastSec.riserLengthMeters += endRiserM;
        lastSec.riserElbowsAdded += 2;
        lastSec.totalLengthMeters += endRiserM;
        lastSec.surfaceAreaSqM += endRiserM * pLastM;
      }
    }
  }

  return {
    sections,
    horizontalLengthMeters,
    riserLengthMeters,
    totalLengthMeters: horizontalLengthMeters + riserLengthMeters,
    riserElbowsCount,
    totalSurfaceAreaSqM,
    maxVelocityMs,
    maxFrictionPaPerM,
    hasSizeChanges,
    hasElevationChanges,
  };
}
