import {
  DuctEccentricSide,
  DuctElevationRef,
  DuctGaugeGuidelineConfig,
  DuctOffsetDirection,
  DuctReducerAlignment,
  DuctSectionSizingSegment,
  DuctSectionSizingSummary,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVelocityStatus,
  DuctVertexEvent,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import {
  computeElevationTriad,
  getDuctSectionVerticalHeightMm,
  getElevationValueForRef,
  propagateElevationAcrossReducer,
} from './ductSnapAndReducer';
import {
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import { getSmacnaGaugeLabel } from './hvacFittingsAndSizesEngine';

const CFM_TO_M3S = 0.00047194745;
export const CFM_TO_LPS = 0.47194745;
export const LPS_TO_CFM = 2.11888;

export function cfmToLps(cfm: number): number {
  if (!Number.isFinite(cfm) || cfm <= 0) return 0;
  return Math.round(cfm * CFM_TO_LPS);
}

export function lpsToCfm(lps: number): number {
  if (!Number.isFinite(lps) || lps <= 0) return 0;
  return Math.round(lps * LPS_TO_CFM);
}

export interface ParsedAirflowValue {
  cfm: number;
  lps: number;
  unit: 'CFM' | 'LS' | 'CMH' | 'M3S';
  rawMatch: string;
}

export function parseAirflowFromCadText(text: string): ParsedAirflowValue | undefined {
  if (!text) return undefined;
  const cleaned = text.replace(/(\d),(?=\d{3}(?:\b|[^\d]))/g, '$1');

  // Parse explicit L/s & CFM independently first so combined callouts like "850 L/s (1800 CFM)"
  // or "1800 CFM / 850 L/s" preserve exact L/s without losing CFM.
  const lsAfter = cleaned.match(
    /(?:^|[^\d.])(\d{1,5}(?:\.\d+)?)\s*(?:L\s*[\/.\\]\s*S(?:EC)?|LIT(?:ERS?)?\s*\/\s*S(?:EC)?|LPS|LS)\b/i
  );
  const lsBefore = !lsAfter
    ? cleaned.match(/(?:^|[^A-Za-z0-9])(?:L\s*[\/.\\]\s*S(?:EC)?|LPS)\s*[:=@-]?\s*(\d{1,5}(?:\.\d+)?)\b/i)
    : null;
  const lsM = lsAfter ?? lsBefore;

  const cfmAfter = cleaned.match(
    /(?:^|[^\d.])(\d{1,6}(?:\.\d+)?)\s*(?:C\.?\s*F\.?\s*M\.?|CFM)\b/i
  );
  const cfmBefore = !cfmAfter
    ? cleaned.match(/(?:^|[^A-Za-z0-9])(?:C\.?\s*F\.?\s*M\.?|CFM)\s*[:=@-]?\s*(\d{1,6}(?:\.\d+)?)\b/i)
    : null;
  const cfmM = cfmAfter ?? cfmBefore;

  if (lsM && cfmM) {
    const lsVal = Number(lsM[1]);
    const cfmVal = Number(cfmM[1]);
    if (Number.isFinite(lsVal) && Number.isFinite(cfmVal)) {
      const lps = Math.round(lsVal);
      const cfm = Math.round(cfmVal);
      if (cfm >= 15 && cfm <= 250000 && lps > 0) {
        return { cfm, lps, unit: 'LS', rawMatch: `${lsM[0].trim()} / ${cfmM[0].trim()}` };
      }
    }
  }

  // 1) CFM: e.g. "1,200 CFM", "1200CFM", "CFM: 1200", "1200-CFM"
  if (cfmM) {
    const val = Number(cfmM[1]);
    if (Number.isFinite(val)) {
      const cfm = Math.round(val);
      if (cfm >= 15 && cfm <= 250000) {
        return { cfm, lps: cfmToLps(cfm), unit: 'CFM', rawMatch: cfmM[0].trim() };
      }
    }
  }

  // 2) Liters per second: e.g. "850 L/s", "850 lps", "850 LS", "Q=850 L/SEC", "L/s: 850"
  if (lsM) {
    const val = Number(lsM[1]);
    if (Number.isFinite(val)) {
      const lps = Math.round(val);
      const cfm = lpsToCfm(val);
      if (cfm >= 15 && cfm <= 250000) {
        return { cfm, lps, unit: 'LS', rawMatch: lsM[0].trim() };
      }
    }
  }

  // 3) Cubic meters per second: e.g. "0.85 m³/s", "0.85 M3/S", "0.85 CMS"
  const m3sM = cleaned.match(/(?:^|[^\d.])(\d{1,4}(?:\.\d+)?)\s*(?:M[³3]\s*\/\s*S(?:EC)?|CMS)\b/i);
  if (m3sM) {
    const val = Number(m3sM[1]);
    if (Number.isFinite(val)) {
      const lps = Math.round(val * 1000);
      const cfm = lpsToCfm(lps);
      if (cfm >= 15 && cfm <= 250000) {
        return { cfm, lps, unit: 'M3S', rawMatch: m3sM[0].trim() };
      }
    }
  }

  // 4) Cubic meters per hour: e.g. "1800 CMH", "1800 m³/h", "CMH: 1800"
  const cmhAfter = cleaned.match(
    /(?:^|[^\d.])(\d{2,6}(?:\.\d+)?)\s*(?:C\.?\s*M\.?\s*H\.?|CMH|M[³3]\s*\/\s*HR?)\b/i
  );
  const cmhBefore = !cmhAfter
    ? cleaned.match(/(?:^|[^A-Za-z0-9])CMH\s*[:=@-]?\s*(\d{2,6}(?:\.\d+)?)\b/i)
    : null;
  const cmhM = cmhAfter ?? cmhBefore;
  if (cmhM) {
    const val = Number(cmhM[1]);
    if (Number.isFinite(val)) {
      const cfm = Math.round(val * 0.588578);
      if (cfm >= 15 && cfm <= 250000) {
        return { cfm, lps: cfmToLps(cfm), unit: 'CMH', rawMatch: cmhM[0].trim() };
      }
    }
  }

  // 5) Liters per minute: e.g. "12000 L/M", "12000 LPM"
  const lpmM = cleaned.match(/(?:^|[^\d.])(\d{3,6}(?:\.\d+)?)\s*(?:L\s*\/\s*M(?:IN)?|LPM)\b/i);
  if (lpmM) {
    const val = Number(lpmM[1]);
    if (Number.isFinite(val)) {
      const lps = Math.round(val / 60);
      const cfm = lpsToCfm(lps);
      if (cfm >= 15 && cfm <= 250000) {
        return { cfm, lps, unit: 'LS', rawMatch: lpmM[0].trim() };
      }
    }
  }

  // 6) Labeled airflow without explicit unit (e.g. "FLOW: 1200", "AIRFLOW = 1400", "Q = 850")
  const labeledFlowM = cleaned.match(
    /(?:^|[^A-Za-z0-9])(?:AIR\s*FLOW|FLOW\s*RATE|FLOW|AIRFLOW|AF|Q)\s*[:=@]\s*(\d{2,6}(?:\.\d+)?)(?=$|[^A-Za-z0-9.])/i
  );
  if (labeledFlowM) {
    const val = Number(labeledFlowM[1]);
    if (Number.isFinite(val)) {
      const cfm = Math.round(val);
      if (cfm >= 25 && cfm <= 250000) {
        return { cfm, lps: cfmToLps(cfm), unit: 'CFM', rawMatch: labeledFlowM[0].trim() };
      }
    }
  }

  return undefined;
}

export function parseCfmFromCadText(text: string): number | undefined {
  return parseAirflowFromCadText(text)?.cfm;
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
 * reducer vertical alignment (`MIDDLE` / `FLAT_TOP` / `FLAT_BOTTOM`) & `BOP/CL/TOP` triad,
 * explicit per-segment `segments` overrides, vertical ΔEL riser duct additions,
 * 3D slant `OFFSET` depth/length/elbows, and ASHRAE velocity / friction drop checks.
 */
export function resolveRunSectionsWithElevations(
  points: NormalizedPoint[],
  meta: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    elevationRef?: DuctElevationRef;
    cfm?: number;
    segmentCurves?: DuctSegmentCurve[];
    events?: DuctVertexEvent[];
    segments?: DuctSegmentSpec[];
  },
  calibration: PageCalibration | undefined,
  aspectRatio: number,
  overrideStartCfm?: number,
  gaugeGuideline?: DuctGaugeGuidelineConfig | null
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
  const segSpecByIdx = new Map<number, DuctSegmentSpec>();
  if (meta.segments) {
    for (const s of meta.segments) segSpecByIdx.set(s.segmentIndex, s);
  }
  const eventByVertex = new Map<number, DuctVertexEvent>();
  const reducerEventBySeg = new Map<number, DuctVertexEvent>();
  const offsetEventBySeg = new Map<number, DuctVertexEvent>();
  if (meta.events) {
    for (const ev of meta.events) {
      eventByVertex.set(ev.vertexIndex, ev);
      if (ev.fittingType === 'REDUCER') {
        const segIdx = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
        reducerEventBySeg.set(segIdx, ev);
      } else if (ev.fittingType === 'OFFSET') {
        const segIdx = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
        offsetEventBySeg.set(segIdx, ev);
      }
    }
  }

  let currShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = meta.shape;
  let currW = meta.widthMm;
  let currH = meta.heightMm;
  let currD = meta.diameterMm;
  let currEl = meta.elevationMm;
  let currElRef: DuctElevationRef = meta.elevationRef ?? 'CL';
  let currCfm = overrideStartCfm ?? meta.cfm;

  const sections: DuctSectionSizingSegment[] = [];
  let horizontalLengthMeters = 0;
  let riserLengthMeters = 0;
  let totalLengthMeters = 0;
  let riserElbowsCount = 0;
  let totalSurfaceAreaSqM = 0;
  let maxVelocityMs = 0;
  let maxFrictionPaPerM = 0;
  let hasSizeChanges = false;
  let hasElevationChanges = false;
  let prevSectionEl: number | undefined = currEl;
  let prevSectionClMm: number | undefined =
    currEl !== undefined
      ? computeElevationTriad(
          currEl,
          currElRef,
          getDuctSectionVerticalHeightMm(currShape, currH, currW, currD)
        ).clMm
      : undefined;
  let elConsumedAtVertex = -1;

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const curve = curveBySeg.get(i);
    const startVertexEv = eventByVertex.get(i);
    const segOverride = segSpecByIdx.get(i);

    const prevShape = currShape;
    const prevW = currW;
    const prevH = currH;
    const prevD = currD;

    const effShape = segOverride?.shape ?? currShape;
    const effElRef: DuctElevationRef = segOverride?.elevationRef ?? currElRef;
    const isStartEvConsumedTransition = elConsumedAtVertex === i;

    let riserDeltaMm = 0;
    let riserDirection: 'RISE' | 'DROP' | undefined;
    if (
      startVertexEv?.downstreamElevationMm !== undefined &&
      Number.isFinite(startVertexEv.downstreamElevationMm)
    ) {
      const nextEl = Math.round(startVertexEv.downstreamElevationMm);
      if (!isStartEvConsumedTransition && currEl !== undefined && Number.isFinite(currEl)) {
        const signed = nextEl - currEl;
        riserDeltaMm = Math.abs(signed);
        if (riserDeltaMm >= 25) {
          riserDirection = signed >= 0 ? 'RISE' : 'DROP';
        }
      }
      if (riserDeltaMm >= 25) {
        hasElevationChanges = true;
      }
      currEl = nextEl;
    }

    if (startVertexEv?.downstreamCfm !== undefined && startVertexEv.downstreamCfm > 0) {
      currCfm = startVertexEv.downstreamCfm;
    }

    const curveIsOffset = curve?.kind === 'OFFSET';
    const offsetEvForSeg = offsetEventBySeg.get(i);
    const isOffsetSeg =
      curveIsOffset ||
      Boolean(offsetEvForSeg) ||
      Boolean(
        segOverride?.offsetDirection &&
          segOverride?.offsetDepthMm !== undefined &&
          segOverride.offsetDepthMm >= 25
      );
    const redSource = curve?.kind === 'REDUCER' ? curve : reducerEventBySeg.get(i);
    const isReducerSeg = Boolean(redSource);

    const hasExplicitSegSize = Boolean(
      segOverride &&
        (segOverride.shape ||
          (segOverride.widthMm !== undefined && segOverride.widthMm > 0) ||
          (segOverride.heightMm !== undefined && segOverride.heightMm > 0) ||
          (segOverride.diameterMm !== undefined && segOverride.diameterMm > 0))
    );

    const effCfm =
      segOverride?.cfm !== undefined && segOverride.cfm > 0 ? segOverride.cfm : currCfm;

    const iso =
      curve?.kind === 'ELBOW_ARC' && curve.apex
        ? solveCircularArcFromThreePoints(a, curve.apex, b, aspect).arcLengthIso
        : isotropicDistance(a, b, aspect);
    const segHorizM = (iso * mmPerHeight) / 1000;

    let effW = currW;
    let effH = currH;
    let effD = currD;

    const reducerAlignment: DuctReducerAlignment | undefined = isReducerSeg
      ? curve?.reducerAlignment ?? segOverride?.reducerAlignment ?? redSource?.reducerAlignment ?? 'MIDDLE'
      : undefined;
    const eccentricSide: DuctEccentricSide | undefined = isReducerSeg
      ? curve?.eccentricSide ?? segOverride?.eccentricSide ?? redSource?.eccentricSide ?? 'CENTER'
      : undefined;

    if (
      redSource &&
      (redSource.endWidthMm ||
        redSource.endHeightMm ||
        redSource.endDiameterMm ||
        hasExplicitSegSize)
    ) {
      hasSizeChanges = true;
      const isNextRound = effShape === 'ROUND' || effShape === 'FLEX';
      effW = isNextRound
        ? undefined
        : (redSource.endWidthMm ?? segOverride?.widthMm ?? currW);
      effH = isNextRound
        ? undefined
        : (redSource.endHeightMm ?? segOverride?.heightMm ?? currH);
      effD = isNextRound
        ? (redSource.endDiameterMm ?? segOverride?.diameterMm ?? segOverride?.widthMm ?? currD)
        : undefined;
    } else if (hasExplicitSegSize && segOverride) {
      const isSegRound = effShape === 'ROUND' || effShape === 'FLEX';
      if (isSegRound) {
        effD = segOverride.diameterMm ?? segOverride.widthMm ?? (currShape === effShape ? currD : undefined);
        effW = undefined;
        effH = undefined;
      } else {
        effW = segOverride.widthMm ?? (currShape === 'RECTANGULAR' ? currW : undefined);
        effH = segOverride.heightMm ?? (currShape === 'RECTANGULAR' ? currH : undefined);
        effD = undefined;
      }
    }

    const explicitDownEl =
      startVertexEv?.downstreamElevationMm !== undefined &&
      Number.isFinite(startVertexEv.downstreamElevationMm);

    let effEl =
      !isOffsetSeg &&
      segOverride?.elevationMm !== undefined &&
      Number.isFinite(segOverride.elevationMm)
        ? Math.round(segOverride.elevationMm)
        : currEl;

    if (
      !isOffsetSeg &&
      !isReducerSeg &&
      segOverride?.elevationMm !== undefined &&
      Number.isFinite(segOverride.elevationMm) &&
      prevSectionEl !== undefined &&
      Number.isFinite(prevSectionEl) &&
      !isStartEvConsumedTransition
    ) {
      const signedSegDelta = effEl! - prevSectionEl;
      const segElDelta = Math.abs(signedSegDelta);
      if (segElDelta >= 25) {
        if (segElDelta >= riserDeltaMm) {
          riserDeltaMm = segElDelta;
          riserDirection = signedSegDelta >= 0 ? 'RISE' : 'DROP';
        }
        hasElevationChanges = true;
      }
    }

    // Offset calculation (3D slant length, depth, direction, 2x elbows)
    let segOffsetDepthMm: number | undefined;
    let segOffsetDir: DuctOffsetDirection | undefined;
    let segOffsetAngleDeg: number | undefined;
    let segOffsetSlantM: number | undefined;
    let nextDownElForPrevOffset: number | undefined;
    let nextDownClForPrevOffset: number | undefined;

    if (isOffsetSeg) {
      segOffsetAngleDeg =
        segOverride?.offsetElbowAngleDeg ??
        curve?.offsetElbowAngleDeg ??
        offsetEvForSeg?.angleDeg ??
        45;
      const explicitDepth =
        segOverride?.offsetDepthMm ?? curve?.offsetDepthMm ?? offsetEvForSeg?.offsetDepthMm;
      const explicitDir =
        segOverride?.offsetDirection ?? curve?.offsetDirection ?? offsetEvForSeg?.offsetDirection;

      const nextSegSp = segSpecByIdx.get(i + 1);
      const endEv = eventByVertex.get(i + 1);
      const nextElRaw =
        nextSegSp?.elevationMm ??
        (i + 1 >= points.length - 1 ? segOverride?.elevationMm : undefined) ??
        endEv?.downstreamElevationMm;
      const nextShape = nextSegSp?.shape ?? effShape;
      const nextVertH = getDuctSectionVerticalHeightMm(
        nextShape,
        nextSegSp?.heightMm ?? effH,
        nextSegSp?.widthMm ?? effW,
        nextSegSp?.diameterMm ?? effD
      );
      const nextRef = nextSegSp?.elevationRef ?? effElRef;

      if (
        prevSectionClMm !== undefined &&
        nextElRaw !== undefined &&
        Number.isFinite(nextElRaw)
      ) {
        const nextTriad = computeElevationTriad(nextElRaw, nextRef, nextVertH);
        const deltaCl = nextTriad.clMm - prevSectionClMm;
        const absDelta = Math.abs(Math.round(deltaCl));
        if (absDelta > 0) {
          segOffsetDepthMm = absDelta;
          segOffsetDir = deltaCl < 0 ? 'DROP' : 'RISE';
          nextDownElForPrevOffset = Math.round(nextElRaw);
          nextDownClForPrevOffset = nextTriad.clMm;
        } else {
          segOffsetDepthMm = explicitDepth && explicitDepth > 0 ? Math.round(explicitDepth) : undefined;
          segOffsetDir = segOffsetDepthMm ? explicitDir ?? 'LATERAL' : 'LATERAL';
        }
      } else if (explicitDepth && explicitDepth > 0) {
        segOffsetDepthMm = Math.round(explicitDepth);
        segOffsetDir = explicitDir ?? 'LATERAL';
        if (prevSectionClMm !== undefined && (segOffsetDir === 'DROP' || segOffsetDir === 'RISE')) {
          const signed = segOffsetDir === 'DROP' ? -segOffsetDepthMm : segOffsetDepthMm;
          nextDownClForPrevOffset = prevSectionClMm + signed;
          const nextTriad = computeElevationTriad(nextDownClForPrevOffset, 'CL', nextVertH);
          nextDownElForPrevOffset = getElevationValueForRef(nextTriad, nextRef);
        }
      } else {
        segOffsetDir = explicitDir ?? 'LATERAL';
      }
    }

    const hasVerticalOffset =
      isOffsetSeg &&
      segOffsetDepthMm !== undefined &&
      segOffsetDepthMm > 0 &&
      (segOffsetDir === 'DROP' || segOffsetDir === 'RISE');

    let segRiserM = !isOffsetSeg && riserDeltaMm >= 25 ? riserDeltaMm / 1000 : 0;
    let segRiserElbows = segRiserM > 0 ? 2 : 0;
    let segTotalM = segHorizM + segRiserM;

    if (hasVerticalOffset && segOffsetDepthMm) {
      hasElevationChanges = true;
      const effAng = segOffsetAngleDeg ?? 45;
      segOffsetSlantM =
        effAng >= 89.5
          ? segHorizM + segOffsetDepthMm / 1000
          : Math.hypot(segHorizM, segOffsetDepthMm / 1000);
      segTotalM = segOffsetSlantM;
      segRiserM = 0;
      segRiserElbows = 2;
      riserDeltaMm = segOffsetDepthMm;
      riserDirection = segOffsetDir === 'DROP' ? 'DROP' : 'RISE';
      elConsumedAtVertex = i + 1;
    } else if (isOffsetSeg) {
      segOffsetSlantM = segHorizM;
    }

    // Surface area & carry-forward
    let segAreaSqM = 0;
    if (
      redSource &&
      (redSource.endWidthMm ||
        redSource.endHeightMm ||
        redSource.endDiameterMm ||
        hasExplicitSegSize)
    ) {
      const pStartM = calcPerimeterMeters(prevShape, prevW, prevH, prevD);
      const pEndM = calcPerimeterMeters(effShape, effW, effH, effD);
      const avgPerimM =
        pStartM > 0 && pEndM > 0
          ? (pStartM + pEndM) * 0.5
          : Math.max(pStartM, pEndM);
      const effReducerHorizM = hasVerticalOffset ? segTotalM : segHorizM;
      segAreaSqM = effShape === 'FLEX' ? 0 : effReducerHorizM * avgPerimM + segRiserM * pStartM;
      currShape = effShape;
      currW = effW;
      currH = effH;
      currD = effD;

      // Compute aligned downstream elevation if upstream triad exists & no explicit downstream override
      const prevVertH = getDuctSectionVerticalHeightMm(prevShape, prevH, prevW, prevD);
      const nextVertH = getDuctSectionVerticalHeightMm(effShape, effH, effW, effD);
      const explicitTargetEl =
        segOverride?.elevationMm !== undefined && Number.isFinite(segOverride.elevationMm)
          ? Math.round(segOverride.elevationMm)
          : explicitDownEl
            ? Math.round(startVertexEv!.downstreamElevationMm!)
            : undefined;

      if (
        explicitTargetEl !== undefined &&
        prevSectionEl !== undefined &&
        prevVertH > 0 &&
        nextVertH > 0
      ) {
        const upTriad =
          prevSectionClMm !== undefined
            ? computeElevationTriad(prevSectionClMm, 'CL', prevVertH)
            : computeElevationTriad(prevSectionEl, effElRef, prevVertH);
        const alignedTriad = propagateElevationAcrossReducer(
          upTriad,
          nextVertH,
          reducerAlignment ?? 'MIDDLE'
        );
        const explicitTriad = computeElevationTriad(explicitTargetEl, effElRef, nextVertH);
        const residualClShift = explicitTriad.clMm - alignedTriad.clMm;
        if (
          !isOffsetSeg &&
          segRiserM === 0 &&
          segOverride?.elevationMm !== undefined &&
          Math.abs(residualClShift) >= 35
        ) {
          // Seg elevation override shifted beyond reducer flush alignment -> attach vertical offset transition too
          const offDepth = Math.round(Math.abs(residualClShift));
          segOffsetDir = residualClShift >= 0 ? 'RISE' : 'DROP';
          segOffsetDepthMm = offDepth;
          segOffsetAngleDeg = segOverride?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? 45;
          segOffsetSlantM =
            segOffsetAngleDeg >= 89.5
              ? segHorizM + offDepth / 1000
              : Math.hypot(segHorizM, offDepth / 1000);
          segRiserM = 0;
          segTotalM = segOffsetSlantM;
          segAreaSqM = effShape === 'FLEX' ? 0 : segTotalM * avgPerimM;
          riserDeltaMm = offDepth;
          riserDirection = segOffsetDir;
          hasElevationChanges = true;
        }
        effEl = explicitTargetEl;
      } else if (effEl !== undefined && prevVertH > 0 && nextVertH > 0) {
        const upTriad = computeElevationTriad(effEl, effElRef, prevVertH);
        const downTriad = propagateElevationAcrossReducer(
          upTriad,
          nextVertH,
          reducerAlignment ?? 'MIDDLE'
        );
        const alignedEl = getElevationValueForRef(downTriad, effElRef);
        const nextSpec = segSpecByIdx.get(i + 1);
        if (nextSpec?.elevationMm === undefined) {
          currEl = alignedEl;
          elConsumedAtVertex = i + 1;
        }
        effEl = alignedEl;
      } else if (segOverride?.elevationMm !== undefined && Number.isFinite(segOverride.elevationMm)) {
        effEl = Math.round(segOverride.elevationMm);
      }
    } else if (hasExplicitSegSize && segOverride) {
      const pSegM = calcPerimeterMeters(effShape, effW, effH, effD);
      if (pSegM > 0 && effShape !== 'FLEX') {
        segAreaSqM = segTotalM * pSegM;
      }
      currShape = effShape;
      currW = effW;
      currH = effH;
      currD = effD;
    } else {
      const pStartM = calcPerimeterMeters(effShape, effW, effH, effD);
      if (pStartM > 0 && effShape !== 'FLEX') {
        segAreaSqM = segTotalM * pStartM;
      }
    }

    const vertHForTriad = getDuctSectionVerticalHeightMm(effShape, effH, effW, effD);
    const triad =
      effEl !== undefined && Number.isFinite(effEl)
        ? computeElevationTriad(effEl, effElRef, vertHForTriad)
        : undefined;

    if (hasVerticalOffset && nextDownElForPrevOffset !== undefined) {
      currEl = nextDownElForPrevOffset;
      prevSectionEl = nextDownElForPrevOffset;
      prevSectionClMm = nextDownClForPrevOffset ?? triad?.clMm;
    } else {
      currEl = effEl;
      prevSectionEl = effEl;
      prevSectionClMm = triad?.clMm;
    }
    currElRef = effElRef;

    const airflow = computeDuctAirflowMetrics(effShape, effW, effH, effD, effCfm);
    if ((airflow.velocityMs ?? 0) > maxVelocityMs) maxVelocityMs = airflow.velocityMs ?? 0;
    if ((airflow.frictionPaPerM ?? 0) > maxFrictionPaPerM) {
      maxFrictionPaPerM = airflow.frictionPaPerM ?? 0;
    }

    const maxSideMm =
      effShape === 'ROUND' || effShape === 'FLEX'
        ? effD ?? effW ?? 0
        : Math.max(effW ?? 0, effH ?? effW ?? 0);

    horizontalLengthMeters += segHorizM;
    riserLengthMeters += segRiserM;
    totalLengthMeters += segTotalM;
    riserElbowsCount += segRiserElbows;
    totalSurfaceAreaSqM += segAreaSqM;

    const sizeText = formatSectionSizeText(effShape, effW, effH, effD);
    if (sections.length > 0) {
      const firstSec = sections[0];
      if (firstSec.sizeText !== sizeText || firstSec.shape !== effShape) {
        hasSizeChanges = true;
      }
    }

    sections.push({
      segmentIndex: i,
      ...(segOverride?.name?.trim() ? { name: segOverride.name.trim() } : {}),
      ...(segOverride?.info?.trim() ? { info: segOverride.info.trim() } : {}),
      ...(segOverride?.source ? { source: segOverride.source } : {}),
      hasOverride: Boolean(
        segOverride &&
          (segOverride.name?.trim() ||
            segOverride.info?.trim() ||
            hasExplicitSegSize ||
            segOverride.elevationMm !== undefined ||
            segOverride.cfm !== undefined ||
            isReducerSeg ||
            isOffsetSeg)
      ),
      shape: effShape,
      sizeText,
      widthMm: effW,
      heightMm: effH,
      diameterMm: effD,
      elevationMm: effEl,
      elevationRef: effElRef,
      bopMm: triad?.bopMm,
      clMm: triad?.clMm,
      topMm: triad?.topMm,
      ...(isReducerSeg
        ? {
            isReducer: true,
            reducerAlignment,
            eccentricSide,
            startShape: prevShape,
            ...(prevW !== undefined ? { startWidthMm: prevW } : {}),
            ...(prevH !== undefined ? { startHeightMm: prevH } : {}),
            ...(prevD !== undefined ? { startDiameterMm: prevD } : {}),
          }
        : {}),
      ...(isOffsetSeg || (segOffsetDir !== undefined && segOffsetDepthMm !== undefined && segOffsetDepthMm >= 25)
        ? {
            isOffset: true,
            offsetDepthMm: segOffsetDepthMm,
            offsetDirection: segOffsetDir,
            offsetElbowAngleDeg: segOffsetAngleDeg,
            offsetSlantLengthMeters: segOffsetSlantM,
          }
        : {}),
      riserDeltaMm,
      ...(riserDirection ? { riserDirection } : {}),
      riserLengthMeters: segRiserM,
      riserElbowsAdded: segRiserElbows,
      horizontalLengthMeters: segHorizM,
      totalLengthMeters: segTotalM,
      surfaceAreaSqM: segAreaSqM,
      gaugeLabel: effShape === 'FLEX' ? 'FLEX' : maxSideMm > 0 ? getSmacnaGaugeLabel(maxSideMm, gaugeGuideline) : '—',
      cfm: effCfm,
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
    prevSectionEl !== undefined &&
    elConsumedAtVertex !== points.length - 1
  ) {
    const signedEnd = Math.round(lastEv.downstreamElevationMm) - prevSectionEl;
    const endDelta = Math.abs(signedEnd);
    if (endDelta >= 25) {
      const endRiserM = endDelta / 1000;
      const lastSec = sections[sections.length - 1];
      const lastShape = lastSec?.shape ?? meta.shape;
      const pLastM = calcPerimeterMeters(
        lastShape,
        lastSec?.widthMm ?? currW,
        lastSec?.heightMm ?? currH,
        lastSec?.diameterMm ?? currD
      );
      const endAreaM2 = lastShape === 'FLEX' ? 0 : endRiserM * pLastM;
      hasElevationChanges = true;
      riserLengthMeters += endRiserM;
      totalLengthMeters += endRiserM;
      riserElbowsCount += 2;
      totalSurfaceAreaSqM += endAreaM2;
      if (lastSec) {
        lastSec.riserDeltaMm += endDelta;
        lastSec.riserDirection = signedEnd >= 0 ? 'RISE' : 'DROP';
        lastSec.riserLengthMeters += endRiserM;
        lastSec.riserElbowsAdded += 2;
        lastSec.totalLengthMeters += endRiserM;
        lastSec.surfaceAreaSqM += endAreaM2;
      }
    }
  }

  return {
    sections,
    horizontalLengthMeters,
    riserLengthMeters,
    totalLengthMeters,
    riserElbowsCount,
    totalSurfaceAreaSqM,
    maxVelocityMs,
    maxFrictionPaPerM,
    hasSizeChanges,
    hasElevationChanges,
  };
}
