import {
  DuctEccentricSide,
  DuctElbowRadiusRef,
  DuctElevationRef,
  DuctLeaderTagLink,
  DuctOffsetDirection,
  DuctPlacementMode,
  DuctReducerAlignment,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentEditSource,
  DuctSegmentSpec,
  DuctSnapMode,
  DuctVertexEvent,
  HvacSystemCategory,
  MeasurementItem,
  NormalizedPoint,
} from '../types/scalemeter';

export interface DuctSnapPolicy {
  allowBackgroundCadSnap: boolean;
  allowUserVertexSnap: boolean;
  allowCenterlineSnap: boolean;
  allowCorridorGuide: boolean;
  allowArcElbowSnap: boolean;
  useOrtho: boolean;
  userVertexTolerancePx: number;
  cadSnapTolerancePx: number;
  centerlineMaxSearchIso: number;
  arcMaxDistIso: number;
}

/**
 * Computes disciplined snapping behavior for the DUCT tool so background CAD clutter
 * never yanks points "all over the place" when drawing straight runs, elbows, or reducers.
 */
export function resolveDuctSnapPolicy(input: {
  ductSnapMode: DuctSnapMode;
  ductPlacementMode: DuctPlacementMode;
  shiftHeld: boolean;
  globalOrthoEnabled: boolean;
  pageScreenH: number;
  isCoarsePointer: boolean;
}): DuctSnapPolicy {
  const {
    ductSnapMode,
    ductPlacementMode,
    shiftHeld,
    globalOrthoEnabled,
    pageScreenH,
    isCoarsePointer,
  } = input;

  const safeH = Math.max(200, pageScreenH || 800);
  const cadSnapTolerancePx = isCoarsePointer ? 15 : 10;
  const userVertexTolerancePx = isCoarsePointer ? 12 : 8;

  // Strict screen-pixel bounds without large normalized floors so zoomed-in plans never jump far away
  const centerlineMaxSearchIso = Math.min(0.016, (cadSnapTolerancePx * 1.35) / safeH);
  const arcMaxDistIso = Math.min(
    0.026,
    (isCoarsePointer ? 26 : 16) / safeH
  );

  if (ductSnapMode === 'FREE') {
    return {
      allowBackgroundCadSnap: false,
      allowUserVertexSnap: false,
      allowCenterlineSnap: false,
      allowCorridorGuide: false,
      allowArcElbowSnap: false,
      useOrtho: shiftHeld,
      userVertexTolerancePx,
      cadSnapTolerancePx,
      centerlineMaxSearchIso,
      arcMaxDistIso,
    };
  }

  if (ductSnapMode === 'STRAIGHT') {
    return {
      allowBackgroundCadSnap: false,
      allowUserVertexSnap: true,
      allowCenterlineSnap: false,
      allowCorridorGuide: false,
      // Only snap to a CAD arc when explicitly placing an Elbow Arc, never in Straight/Reducer/Offset
      allowArcElbowSnap: ductPlacementMode === 'ELBOW_ARC',
      useOrtho: true,
      userVertexTolerancePx,
      cadSnapTolerancePx,
      centerlineMaxSearchIso,
      arcMaxDistIso,
    };
  }

  // 'CAD' (Tight CAD Snap): never hijack Reducer or Offset points with Arc Elbow snap
  return {
    allowBackgroundCadSnap: true,
    allowUserVertexSnap: true,
    allowCenterlineSnap: true,
    allowCorridorGuide: true,
    allowArcElbowSnap:
      ductPlacementMode === 'ELBOW_ARC' || ductPlacementMode === 'STRAIGHT',
    useOrtho: globalOrthoEnabled || shiftHeld,
    userVertexTolerancePx,
    cadSnapTolerancePx,
    centerlineMaxSearchIso,
    arcMaxDistIso,
  };
}

/**
 * Tight endpoint snap ONLY against the user's own drawn measurement vertices
 * (e.g. continuing cleanly from a reducer end or branch tee without snapping onto random CAD lines).
 */
export function findNearestUserVertex(
  rawNorm: NormalizedPoint,
  measurements: MeasurementItem[],
  pageWidthScreenPx: number,
  pageHeightScreenPx: number,
  tolerancePx = 8
): NormalizedPoint | null {
  if (!measurements || measurements.length === 0) return null;
  const rawX = rawNorm.x * pageWidthScreenPx;
  const rawY = rawNorm.y * pageHeightScreenPx;
  let bestPt: NormalizedPoint | null = null;
  let bestDist = tolerancePx;

  for (let i = 0; i < measurements.length; i++) {
    const pts = measurements[i].points;
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j];
      const d = Math.hypot(rawX - p.x * pageWidthScreenPx, rawY - p.y * pageHeightScreenPx);
      if (d < bestDist) {
        bestDist = d;
        bestPt = p;
      }
    }
  }

  return bestPt;
}

export interface ReducerContinueInput {
  points: NormalizedPoint[];
  currentMeta: {
    mainLineName?: string;
    system: HvacSystemCategory;
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    cfm?: number;
    notes?: string;
    elbowRadiusMode?: DuctElbowRadiusRef;
    defaultElbowRadiusMm?: number;
    parentRunId?: string;
    branchVertexIndex?: number;
    branchLabel?: string;
    segments?: DuctSegmentSpec[];
  };
  reducerEndMeta: {
    shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: string;
    heightMm?: string;
    diameterMm?: string;
  };
  existingEvents: DuctVertexEvent[];
  segmentCurves?: DuctSegmentCurve[];
}

export interface ReducerContinueResult {
  upstreamMeta: DuctRunMetadata;
  nextStartPoint: NormalizedPoint;
  nextDraftMeta: {
    mainLineName: string;
    system: HvacSystemCategory;
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm: string;
    heightMm: string;
    diameterMm: string;
    elevationMm: string;
    cfm: string;
    notes: string;
    sizeTagSource: 'MANUAL';
    elbowRadiusMode: DuctElbowRadiusRef;
    defaultElbowRadiusMm: string;
  };
  downstreamSizeLabel: string;
  hasExplicitDownstreamSize: boolean;
}

/**
 * Splits cleanly at a reducer point:
 * 1) Finalizes the upstream run with a REDUCER fitting event + optional downstream size tag,
 * 2) Carries the exact terminal point forward as P1 of the downstream run with the new size/shape.
 */
export function buildReducerContinueTransition(
  input: ReducerContinueInput
): ReducerContinueResult | null {
  const { points, currentMeta, reducerEndMeta, existingEvents, segmentCurves } = input;
  if (points.length < 2) return null;

  const lastIdx = points.length - 1;
  const segIdx = Math.max(0, lastIdx - 1);
  const lastPt = points[lastIdx];

  const nextShape = reducerEndMeta.shape ?? currentMeta.shape;
  const ewNum = Number(reducerEndMeta.widthMm);
  const ehNum = Number(reducerEndMeta.heightMm);
  const edNum = Number(reducerEndMeta.diameterMm);

  const validW = Number.isFinite(ewNum) && ewNum > 0 ? Math.round(ewNum) : undefined;
  const validH = Number.isFinite(ehNum) && ehNum > 0 ? Math.round(ehNum) : undefined;
  const validD = Number.isFinite(edNum) && edNum > 0 ? Math.round(edNum) : undefined;

  const isNextRound = nextShape === 'ROUND' || nextShape === 'FLEX';
  const hasExplicitDownstreamSize = isNextRound ? Boolean(validD) : Boolean(validW || validH);

  const downstreamSizeLabel = isNextRound
    ? validD
      ? `Ø${validD}`
      : ''
    : validW
      ? `${validW}×${validH ?? currentMeta.heightMm ?? validW}`
      : validH
        ? `${currentMeta.widthMm ?? validH}×${validH}`
        : '';

  const alreadyHasReducer = existingEvents.some(
    (ev) =>
      ev.fittingType === 'REDUCER' &&
      (ev.vertexIndex === lastIdx || ev.vertexIndex === lastIdx - 1)
  );

  const filteredEvents = existingEvents.filter(
    (ev) =>
      ev.fittingType !== 'NONE' ||
      Boolean(ev.note?.trim()) ||
      ev.downstreamElevationMm !== undefined ||
      ev.downstreamCfm !== undefined
  );

  const upstreamEvents: DuctVertexEvent[] = alreadyHasReducer
    ? filteredEvents.map((ev) => {
        if (
          ev.fittingType === 'REDUCER' &&
          (ev.vertexIndex === lastIdx || ev.vertexIndex === lastIdx - 1) &&
          hasExplicitDownstreamSize
        ) {
          return {
            ...ev,
            endWidthMm: validW ?? ev.endWidthMm,
            endHeightMm: validH ?? ev.endHeightMm,
            endDiameterMm: validD ?? ev.endDiameterMm,
            connectionSize: ev.connectionSize || downstreamSizeLabel || undefined,
          };
        }
        return ev;
      })
    : [
        ...filteredEvents.filter((ev) => ev.vertexIndex !== lastIdx),
        {
          vertexIndex: lastIdx,
          segmentIndex: segIdx,
          fittingType: 'REDUCER',
          ...(validW ? { endWidthMm: validW } : {}),
          ...(validH ? { endHeightMm: validH } : {}),
          ...(validD ? { endDiameterMm: validD } : {}),
          ...(downstreamSizeLabel ? { connectionSize: downstreamSizeLabel } : {}),
          detectedFromCad: false,
        },
      ];

  const upstreamMeta: DuctRunMetadata = {
    ...(currentMeta.mainLineName?.trim() ? { mainLineName: currentMeta.mainLineName.trim() } : {}),
    system: currentMeta.system,
    shape: currentMeta.shape,
    widthMm: currentMeta.widthMm,
    heightMm: currentMeta.heightMm,
    diameterMm: currentMeta.diameterMm,
    elevationMm: currentMeta.elevationMm,
    ...(currentMeta.cfm !== undefined ? { cfm: currentMeta.cfm } : {}),
    notes: currentMeta.notes?.trim() || undefined,
    elbowRadiusMode: currentMeta.elbowRadiusMode ?? 'CENTERLINE',
    ...(currentMeta.defaultElbowRadiusMm !== undefined
      ? { defaultElbowRadiusMm: currentMeta.defaultElbowRadiusMm }
      : {}),
    ...(currentMeta.parentRunId ? { parentRunId: currentMeta.parentRunId } : {}),
    ...(currentMeta.branchVertexIndex !== undefined
      ? { branchVertexIndex: currentMeta.branchVertexIndex }
      : {}),
    ...(currentMeta.branchLabel ? { branchLabel: currentMeta.branchLabel } : {}),
    events: upstreamEvents,
    ...(segmentCurves && segmentCurves.length > 0 ? { segmentCurves } : {}),
    ...(currentMeta.segments && currentMeta.segments.length > 0
      ? { segments: currentMeta.segments }
      : {}),
  };

  const carriedH =
    !isNextRound && validW && !validH && currentMeta.heightMm
      ? String(currentMeta.heightMm)
      : validH
        ? String(validH)
        : '';

  return {
    upstreamMeta,
    nextStartPoint: { x: lastPt.x, y: lastPt.y },
    nextDraftMeta: {
      mainLineName: '',
      system: currentMeta.system,
      shape: nextShape,
      widthMm: isNextRound ? '' : validW ? String(validW) : '',
      heightMm: isNextRound ? '' : carriedH,
      diameterMm: isNextRound && validD ? String(validD) : '',
      elevationMm:
        currentMeta.elevationMm !== undefined ? String(currentMeta.elevationMm) : '',
      cfm: '',
      notes: '',
      sizeTagSource: 'MANUAL',
      elbowRadiusMode: currentMeta.elbowRadiusMode ?? 'CENTERLINE',
      defaultElbowRadiusMm:
        currentMeta.defaultElbowRadiusMm !== undefined
          ? String(currentMeta.defaultElbowRadiusMm)
          : '',
    },
    downstreamSizeLabel,
    hasExplicitDownstreamSize,
  };
}

export interface ActiveDuctZoneState {
  name: string;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm: string;
  heightMm: string;
  diameterMm: string;
  elevationMm: string;
  elevationRef?: DuctElevationRef;
  reducerAlignment?: DuctReducerAlignment;
  hasExplicitReducerAlignment?: boolean;
  eccentricSide?: DuctEccentricSide;
  cfm: string;
  info?: string;
  leaderLink?: DuctLeaderTagLink;
  source?: DuctSegmentEditSource;
  isOverriddenFromMain: boolean;
}

export function formatMmForUnit(
  mm: number | string | undefined,
  unit: 'mm' | 'cm'
): string {
  if (mm === undefined || mm === null || mm === '') return '';
  const num = typeof mm === 'string' ? Number(mm) : mm;
  if (!Number.isFinite(num)) return '';
  if (unit === 'cm') {
    const cm = num / 10;
    const rounded = Math.round(cm * 10) / 10;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1).replace(/\.0$/, '');
  }
  return String(Math.round(num));
}

export function parseDisplayDimToMm(
  raw: string,
  unit: 'mm' | 'cm',
  allowZeroOrNegative = false
): number | undefined {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '.') return undefined;
  const num = Number(trimmed);
  if (!Number.isFinite(num)) return undefined;
  const mm = unit === 'cm' ? Math.round(num * 10) : Math.round(num);
  if (!allowZeroOrNegative && mm <= 0) return undefined;
  return mm;
}

export function getDuctSectionVerticalHeightMm(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  heightMm?: number,
  widthMm?: number,
  diameterMm?: number
): number {
  if (shape === 'ROUND' || shape === 'FLEX') {
    return diameterMm && diameterMm > 0 ? diameterMm : widthMm && widthMm > 0 ? widthMm : 0;
  }
  if (heightMm && heightMm > 0) return heightMm;
  if (widthMm && widthMm > 0) return widthMm;
  return 0;
}

export interface ElevationTriadMm {
  bopMm: number;
  clMm: number;
  topMm: number;
}

export function computeElevationTriad(
  elMm: number,
  elRef: DuctElevationRef = 'CL',
  ductHeightMm = 0
): ElevationTriadMm {
  const h = Math.max(0, Math.round(ductHeightMm || 0));
  const halfH = h / 2;
  const val = Math.round(elMm);
  if (elRef === 'BOP') {
    return {
      bopMm: val,
      clMm: Math.round(val + halfH),
      topMm: Math.round(val + h),
    };
  }
  if (elRef === 'TOP') {
    return {
      bopMm: Math.round(val - h),
      clMm: Math.round(val - halfH),
      topMm: val,
    };
  }
  return {
    bopMm: Math.round(val - halfH),
    clMm: val,
    topMm: Math.round(val + halfH),
  };
}

export function getElevationValueForRef(
  triad: ElevationTriadMm,
  elRef: DuctElevationRef = 'CL'
): number {
  if (elRef === 'BOP') return triad.bopMm;
  if (elRef === 'TOP') return triad.topMm;
  return triad.clMm;
}

export function inferReducerAlignmentFromLevels(input: {
  upTriad?: ElevationTriadMm;
  upVertH?: number;
  downElevationMm?: number;
  downElevationRef?: DuctElevationRef;
  downVertH?: number;
}): DuctReducerAlignment {
  const {
    upTriad,
    upVertH,
    downElevationMm,
    downElevationRef = 'CL',
    downVertH,
  } = input;
  if (
    !upTriad ||
    downElevationMm === undefined ||
    !Number.isFinite(downElevationMm) ||
    !downVertH ||
    downVertH <= 0
  ) {
    return 'MIDDLE';
  }
  const heightDiff = Math.abs((upVertH ?? downVertH) - downVertH);
  if (heightDiff < 5) {
    return 'MIDDLE';
  }

  const downTriad = computeElevationTriad(downElevationMm, downElevationRef, downVertH);
  const dTop = Math.abs(downTriad.topMm - upTriad.topMm);
  const dBop = Math.abs(downTriad.bopMm - upTriad.bopMm);
  const dCl = Math.abs(downTriad.clMm - upTriad.clMm);

  if (dTop <= 15 && dTop <= dBop && (downElevationRef === 'TOP' || dTop < dCl)) {
    return 'FLAT_TOP';
  }
  if (dBop <= 15 && dBop <= dTop && (downElevationRef === 'BOP' || dBop < dCl)) {
    return 'FLAT_BOTTOM';
  }
  if (dCl <= 15) {
    return 'MIDDLE';
  }
  if (dTop < dBop && dTop < dCl) return 'FLAT_TOP';
  if (dBop < dTop && dBop < dCl) return 'FLAT_BOTTOM';
  return 'MIDDLE';
}

export function shouldPreferPreviousBridgeReducerOverCurrentSegment(input: {
  pointCount: number;
  prevSegLengthMeters?: number;
  prevSegLengthIso?: number;
  prevPrevSegLengthIso?: number;
  currentSegLengthIso?: number;
  prevWasReducer: boolean;
  prevWasOffset?: boolean;
  prevWasElbowArc?: boolean;
  prevSegManualStraightLock?: boolean;
}): boolean {
  const {
    pointCount,
    prevSegLengthMeters,
    prevSegLengthIso = 0,
    prevPrevSegLengthIso = 0,
    currentSegLengthIso = 0,
    prevWasReducer,
    prevWasOffset = false,
    prevWasElbowArc = false,
    prevSegManualStraightLock = false,
  } = input;
  if (
    pointCount < 3 ||
    prevWasReducer ||
    prevWasOffset ||
    prevWasElbowArc ||
    prevSegManualStraightLock
  ) {
    return false;
  }
  const maxNeighborIso = Math.max(prevPrevSegLengthIso, currentSegLengthIso);
  if (prevSegLengthMeters !== undefined && prevSegLengthMeters > 0) {
    if (prevSegLengthMeters <= 2.4) return true;
    return maxNeighborIso > 0 && prevSegLengthIso <= 0.72 * maxNeighborIso;
  }
  // Uncalibrated mobile/desktop drawing: treat P2-P3 as a bridge reducer if it's shorter than neighbor runs
  if (maxNeighborIso > 0 && prevSegLengthIso <= 0.85 * maxNeighborIso) {
    return true;
  }
  return false;
}

export function propagateElevationAcrossReducer(
  prevTriad: ElevationTriadMm,
  nextHeightMm: number,
  alignment: DuctReducerAlignment = 'MIDDLE'
): ElevationTriadMm {
  const h = Math.max(0, Math.round(nextHeightMm || 0));
  const halfH = h / 2;
  if (alignment === 'FLAT_TOP') {
    const topMm = prevTriad.topMm;
    return {
      topMm,
      clMm: Math.round(topMm - halfH),
      bopMm: Math.round(topMm - h),
    };
  }
  if (alignment === 'FLAT_BOTTOM') {
    const bopMm = prevTriad.bopMm;
    return {
      bopMm,
      clMm: Math.round(bopMm + halfH),
      topMm: Math.round(bopMm + h),
    };
  }
  const clMm = prevTriad.clMm;
  return {
    bopMm: Math.round(clMm - halfH),
    clMm,
    topMm: Math.round(clMm + halfH),
  };
}

export function createActiveDuctZoneFromMeta(meta: {
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: string | number;
  heightMm?: string | number;
  diameterMm?: string | number;
  elevationMm?: string | number;
  elevationRef?: DuctElevationRef;
  cfm?: string | number;
}): ActiveDuctZoneState {
  return {
    name: '',
    shape: meta.shape,
    widthMm: meta.widthMm !== undefined ? String(meta.widthMm) : '',
    heightMm: meta.heightMm !== undefined ? String(meta.heightMm) : '',
    diameterMm: meta.diameterMm !== undefined ? String(meta.diameterMm) : '',
    elevationMm: meta.elevationMm !== undefined ? String(meta.elevationMm) : '',
    elevationRef: meta.elevationRef ?? 'CL',
    reducerAlignment: 'MIDDLE',
    eccentricSide: 'CENTER',
    cfm: meta.cfm !== undefined ? String(meta.cfm) : '',
    isOverriddenFromMain: false,
  };
}

export function buildSegmentSpecFromActiveZone(
  segmentIndex: number,
  zone: ActiveDuctZoneState,
  fallbackMeta?: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    elevationRef?: DuctElevationRef;
    cfm?: number;
  }
): DuctSegmentSpec | null {
  const shape = zone.shape ?? fallbackMeta?.shape ?? 'RECTANGULAR';
  const isRound = shape === 'ROUND' || shape === 'FLEX';
  const wNum = Number(zone.widthMm);
  const hNum = Number(zone.heightMm);
  const dNum = Number(zone.diameterMm);
  const elNum = Number(zone.elevationMm);
  const cfmNum = Number(zone.cfm);

  const widthMm = !isRound
    ? Number.isFinite(wNum) && wNum > 0
      ? Math.round(wNum)
      : fallbackMeta?.widthMm
    : undefined;
  const heightMm = !isRound
    ? Number.isFinite(hNum) && hNum > 0
      ? Math.round(hNum)
      : fallbackMeta?.heightMm
    : undefined;
  const diameterMm = isRound
    ? Number.isFinite(dNum) && dNum > 0
      ? Math.round(dNum)
      : fallbackMeta?.diameterMm
    : undefined;
  const elevationMm =
    zone.elevationMm.trim() !== '' && Number.isFinite(elNum)
      ? Math.round(elNum)
      : fallbackMeta?.elevationMm;
  const elevationRef = zone.elevationRef ?? fallbackMeta?.elevationRef;
  const cfm =
    zone.cfm.trim() !== '' && Number.isFinite(cfmNum) && cfmNum > 0
      ? Math.round(cfmNum)
      : fallbackMeta?.cfm;

  const trimmedName = zone.name.trim();
  const trimmedInfo = zone.info?.trim() || '';
  const hasAnySize = isRound ? Boolean(diameterMm) : Boolean(widthMm || heightMm);
  if (
    !hasAnySize &&
    !trimmedName &&
    !trimmedInfo &&
    !zone.leaderLink &&
    elevationMm === undefined &&
    cfm === undefined &&
    !zone.isOverriddenFromMain
  ) {
    return null;
  }

  return {
    segmentIndex,
    ...(trimmedName ? { name: trimmedName } : {}),
    shape,
    ...(widthMm !== undefined ? { widthMm } : {}),
    ...(heightMm !== undefined ? { heightMm } : {}),
    ...(diameterMm !== undefined ? { diameterMm } : {}),
    ...(elevationMm !== undefined ? { elevationMm } : {}),
    ...(elevationRef && elevationRef !== 'CL' ? { elevationRef } : {}),
    ...(cfm !== undefined ? { cfm } : {}),
    ...(trimmedInfo ? { info: trimmedInfo } : {}),
    ...(zone.leaderLink ? { leaderLink: zone.leaderLink } : {}),
    source: zone.source ?? 'MANUAL',
  };
}

export function hasZoneSizeChanged(
  prevSpec:
    | {
        shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
        widthMm?: number;
        heightMm?: number;
        diameterMm?: number;
      }
    | undefined,
  nextZone: ActiveDuctZoneState,
  fallbackBase: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
  }
): boolean {
  const prevShape = prevSpec?.shape ?? fallbackBase.shape;
  const nextShape = nextZone.shape ?? prevShape;
  const prevRound = prevShape === 'ROUND' || prevShape === 'FLEX';
  const nextRound = nextShape === 'ROUND' || nextShape === 'FLEX';

  const prevD = prevSpec?.diameterMm ?? fallbackBase.diameterMm;
  const prevW = prevSpec?.widthMm ?? fallbackBase.widthMm;
  const prevH = prevSpec?.heightMm ?? fallbackBase.heightMm;

  const nextW = Number(nextZone.widthMm) > 0 ? Math.round(Number(nextZone.widthMm)) : prevW;
  const nextH = Number(nextZone.heightMm) > 0 ? Math.round(Number(nextZone.heightMm)) : prevH;
  const nextD = Number(nextZone.diameterMm) > 0 ? Math.round(Number(nextZone.diameterMm)) : prevD;

  if (prevShape !== nextShape) {
    if (nextRound ? Boolean(nextD) : Boolean(nextW || nextH)) return true;
  }
  if (nextRound) {
    return Boolean(prevD && nextD && prevD !== nextD);
  }
  return Boolean((prevW && nextW && prevW !== nextW) || (prevH && nextH && prevH !== nextH));
}

export interface MainDuctSizeSnapshot {
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  cfm?: number;
}

function sameOptionalNum(a: number | undefined, b: number | undefined): boolean {
  if (a === undefined && b === undefined) return true;
  if (a === undefined || b === undefined) return false;
  return Math.round(a) === Math.round(b);
}

/**
 * Propagates Main Line shape/dimension edits to non-divergent main trunk segments so changing
 * main duct width/diameter immediately updates drawn segments and the double-wall highlight
 * without overwriting downstream reducer branches that intentionally diverged.
 */
export function propagateMainDuctSizeToSegments(
  segments: DuctSegmentSpec[] | undefined,
  prevMain: MainDuctSizeSnapshot,
  nextMain: MainDuctSizeSnapshot,
  options?: {
    syncShape?: boolean;
    syncWidth?: boolean;
    syncHeight?: boolean;
    syncDiameter?: boolean;
    syncElevation?: boolean;
    syncCfm?: boolean;
    forceFirstSegment?: boolean;
  }
): DuctSegmentSpec[] {
  if (!segments || segments.length === 0) return [];
  const syncShape = options?.syncShape ?? prevMain.shape !== nextMain.shape;
  const syncWidth =
    options?.syncWidth ?? !sameOptionalNum(prevMain.widthMm, nextMain.widthMm);
  const syncHeight =
    options?.syncHeight ?? !sameOptionalNum(prevMain.heightMm, nextMain.heightMm);
  const syncDiameter =
    options?.syncDiameter ?? !sameOptionalNum(prevMain.diameterMm, nextMain.diameterMm);
  const syncElevation =
    options?.syncElevation ??
    (!sameOptionalNum(prevMain.elevationMm, nextMain.elevationMm) ||
      (nextMain.elevationRef !== undefined && prevMain.elevationRef !== nextMain.elevationRef));
  const syncCfm = options?.syncCfm ?? !sameOptionalNum(prevMain.cfm, nextMain.cfm);

  const nextRound = nextMain.shape === 'ROUND' || nextMain.shape === 'FLEX';

  const updated = segments.map((seg) => {
    const isTransitionSeg = Boolean(
      seg.reducerAlignment ||
        seg.eccentricSide ||
        seg.offsetDepthMm !== undefined ||
        seg.offsetDirection !== undefined ||
        seg.autoDetectedKind === 'REDUCER' ||
        seg.autoDetectedKind === 'OFFSET'
    );
    if (isTransitionSeg) return seg;

    const segShape = seg.shape ?? prevMain.shape;
    const shapeMatchesPrev = seg.shape === undefined || segShape === prevMain.shape;
    const widthMatchesPrev =
      seg.widthMm === undefined ||
      prevMain.widthMm === undefined ||
      sameOptionalNum(seg.widthMm, prevMain.widthMm);
    const heightMatchesPrev =
      seg.heightMm === undefined ||
      prevMain.heightMm === undefined ||
      sameOptionalNum(seg.heightMm, prevMain.heightMm);
    const diaMatchesPrev =
      seg.diameterMm === undefined ||
      prevMain.diameterMm === undefined ||
      sameOptionalNum(seg.diameterMm, prevMain.diameterMm);

    const tracksMainSize =
      (options?.forceFirstSegment && seg.segmentIndex === 0) ||
      (shapeMatchesPrev &&
        (prevMain.shape === 'ROUND' || prevMain.shape === 'FLEX'
          ? diaMatchesPrev
          : widthMatchesPrev && heightMatchesPrev));

    if (!tracksMainSize && !syncElevation && !syncCfm) {
      return seg;
    }

    const nextSeg: DuctSegmentSpec = { ...seg };

    if (tracksMainSize) {
      if (syncShape) {
        nextSeg.shape = nextMain.shape;
        if (nextRound) {
          nextSeg.widthMm = undefined;
          nextSeg.heightMm = undefined;
          if (nextMain.diameterMm !== undefined) {
            nextSeg.diameterMm = nextMain.diameterMm;
          }
        } else {
          nextSeg.diameterMm = undefined;
          if (nextMain.widthMm !== undefined) nextSeg.widthMm = nextMain.widthMm;
          if (nextMain.heightMm !== undefined) nextSeg.heightMm = nextMain.heightMm;
        }
      }
      if (!nextRound) {
        if (syncWidth) {
          nextSeg.widthMm = nextMain.widthMm;
          nextSeg.diameterMm = undefined;
        }
        if (syncHeight) {
          nextSeg.heightMm = nextMain.heightMm;
        }
      } else {
        if (syncDiameter) {
          nextSeg.diameterMm = nextMain.diameterMm;
          nextSeg.widthMm = undefined;
          nextSeg.heightMm = undefined;
        }
      }
    }

    if (
      syncElevation &&
      (seg.segmentIndex === 0 ||
        seg.elevationMm === undefined ||
        sameOptionalNum(seg.elevationMm, prevMain.elevationMm))
    ) {
      nextSeg.elevationMm = nextMain.elevationMm;
      nextSeg.elevationRef = nextMain.elevationRef;
    }

    if (
      syncCfm &&
      (seg.segmentIndex === 0 ||
        seg.cfm === undefined ||
        sameOptionalNum(seg.cfm, prevMain.cfm))
    ) {
      nextSeg.cfm = nextMain.cfm;
    }

    return nextSeg;
  });

  return updated;
}

/**
 * Overlays live Main Line editor changes onto an existing MeasurementItem's ductMeta
 * so canvas double-wall highlights resize immediately during live editing.
 */
export function overlayLiveMainDraftMetaOnDuctMeta(
  savedMeta: DuctRunMetadata,
  liveMain: MainDuctSizeSnapshot & {
    mainLineName?: string;
    system?: HvacSystemCategory;
    notes?: string;
  }
): DuctRunMetadata {
  const prevMain: MainDuctSizeSnapshot = {
    shape: savedMeta.shape,
    widthMm: savedMeta.widthMm,
    heightMm: savedMeta.heightMm,
    diameterMm: savedMeta.diameterMm,
    elevationMm: savedMeta.elevationMm,
    elevationRef: savedMeta.elevationRef ?? 'CL',
    cfm: savedMeta.cfm,
  };
  const nextSegments = propagateMainDuctSizeToSegments(
    savedMeta.segments,
    prevMain,
    liveMain,
    { forceFirstSegment: true }
  );
  const nextRound = liveMain.shape === 'ROUND' || liveMain.shape === 'FLEX';
  const nextName =
    'mainLineName' in liveMain ? liveMain.mainLineName || undefined : savedMeta.mainLineName;
  const nextNotes = 'notes' in liveMain ? liveMain.notes || undefined : savedMeta.notes;
  const nextCfm = 'cfm' in liveMain ? liveMain.cfm : savedMeta.cfm;
  const nextElev = 'elevationMm' in liveMain ? liveMain.elevationMm : savedMeta.elevationMm;
  return {
    ...savedMeta,
    mainLineName: nextName,
    ...(liveMain.system !== undefined ? { system: liveMain.system } : {}),
    shape: liveMain.shape,
    widthMm: nextRound ? undefined : liveMain.widthMm,
    heightMm: nextRound ? undefined : liveMain.heightMm,
    diameterMm: nextRound ? liveMain.diameterMm : undefined,
    elevationMm: nextElev,
    ...(liveMain.elevationRef ? { elevationRef: liveMain.elevationRef } : {}),
    cfm: nextCfm,
    notes: nextNotes,
    ...(savedMeta.segments ? { segments: nextSegments } : {}),
  };
}

export interface InLineReducerTransitionResult {
  segmentCurve: DuctSegmentCurve;
  vertexEvent: DuctVertexEvent;
  segmentSpec: DuctSegmentSpec;
  nextActiveZone: ActiveDuctZoneState;
  nextPlacementMode: 'STRAIGHT';
}

/**
 * Transitions a point-to-point segment inside the SAME Main Line through a Reducer
 * (e.g., P1->P2 = 400x400, P2->P3 = 400x300 Reducer, P3->P4 = 400x300 Straight)
 * without splitting or ending the Main Line, while preserving alignment (`MIDDLE`, `FLAT_TOP`, `FLAT_BOTTOM`)
 * and computing the downstream BOP/CL/TOP level.
 */
export function resolveInLineReducerSegmentTransition(input: {
  segmentIndex: number;
  endVertexIndex: number;
  currentZone: ActiveDuctZoneState;
  prevSegmentSpec?: DuctSegmentSpec;
  reducerEndMeta?: {
    shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm: string;
    heightMm: string;
    diameterMm: string;
    reducerAlignment?: DuctReducerAlignment;
    hasExplicitAlignment?: boolean;
    eccentricSide?: DuctEccentricSide;
  };
  fallbackMeta: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    elevationRef?: DuctElevationRef;
    cfm?: number;
  };
}): InLineReducerTransitionResult {
  const {
    segmentIndex,
    endVertexIndex,
    currentZone,
    prevSegmentSpec,
    reducerEndMeta,
    fallbackMeta,
  } = input;
  const nextShape = reducerEndMeta?.shape ?? currentZone.shape ?? fallbackMeta.shape;
  const isNextRound = nextShape === 'ROUND' || nextShape === 'FLEX';
  const eccentricSide: DuctEccentricSide =
    reducerEndMeta?.eccentricSide ?? currentZone.eccentricSide ?? 'CENTER';

  const redW = Number(reducerEndMeta?.widthMm);
  const redH = Number(reducerEndMeta?.heightMm);
  const redD = Number(reducerEndMeta?.diameterMm);
  const zoneW = Number(currentZone.widthMm);
  const zoneH = Number(currentZone.heightMm);
  const zoneD = Number(currentZone.diameterMm);

  const resolvedW = !isNextRound
    ? Number.isFinite(redW) && redW > 0
      ? Math.round(redW)
      : Number.isFinite(zoneW) && zoneW > 0
        ? Math.round(zoneW)
        : fallbackMeta.widthMm
    : undefined;
  const resolvedH = !isNextRound
    ? Number.isFinite(redH) && redH > 0
      ? Math.round(redH)
      : Number.isFinite(zoneH) && zoneH > 0
        ? Math.round(zoneH)
        : fallbackMeta.heightMm
    : undefined;
  const resolvedD = isNextRound
    ? Number.isFinite(redD) && redD > 0
      ? Math.round(redD)
      : Number.isFinite(zoneD) && zoneD > 0
        ? Math.round(zoneD)
        : fallbackMeta.diameterMm
    : undefined;

  const upstreamElRef: DuctElevationRef =
    prevSegmentSpec?.elevationRef ??
    fallbackMeta.elevationRef ??
    currentZone.elevationRef ??
    'CL';
  const prevElRaw =
    prevSegmentSpec?.elevationMm ?? fallbackMeta.elevationMm;
  const zoneElRaw =
    currentZone.elevationMm.trim() !== '' && Number.isFinite(Number(currentZone.elevationMm))
      ? Math.round(Number(currentZone.elevationMm))
      : undefined;
  const zoneElRef: DuctElevationRef = currentZone.elevationRef ?? upstreamElRef;
  const hasExplicitZoneElevationChange =
    zoneElRaw !== undefined &&
    (prevElRaw === undefined ||
      zoneElRaw !== Math.round(prevElRaw) ||
      zoneElRef !== upstreamElRef);

  const prevShape = prevSegmentSpec?.shape ?? currentZone.shape ?? fallbackMeta.shape;
  const prevH = getDuctSectionVerticalHeightMm(
    prevShape,
    prevSegmentSpec?.heightMm ?? fallbackMeta.heightMm ?? (Number(currentZone.heightMm) || undefined),
    prevSegmentSpec?.widthMm ?? fallbackMeta.widthMm ?? (Number(currentZone.widthMm) || undefined),
    prevSegmentSpec?.diameterMm ?? fallbackMeta.diameterMm ?? (Number(currentZone.diameterMm) || undefined)
  );
  const nextH = getDuctSectionVerticalHeightMm(nextShape, resolvedH, resolvedW, resolvedD);

  const hasManualAlignment = Boolean(
    reducerEndMeta?.hasExplicitAlignment || currentZone.hasExplicitReducerAlignment
  );
  let alignment: DuctReducerAlignment =
    (hasManualAlignment
      ? reducerEndMeta?.reducerAlignment ?? currentZone.reducerAlignment
      : undefined) ??
    reducerEndMeta?.reducerAlignment ??
    currentZone.reducerAlignment ??
    'MIDDLE';

  if (
    !hasManualAlignment &&
    prevElRaw !== undefined &&
    Number.isFinite(prevElRaw) &&
    prevH > 0 &&
    nextH > 0
  ) {
    const upTriad = computeElevationTriad(prevElRaw, upstreamElRef, prevH);
    if (hasExplicitZoneElevationChange && zoneElRaw !== undefined) {
      alignment = inferReducerAlignmentFromLevels({
        upTriad,
        upVertH: prevH,
        downElevationMm: zoneElRaw,
        downElevationRef: zoneElRef,
        downVertH: nextH,
      });
    } else if (upstreamElRef === 'TOP' || upstreamElRef === 'BOP') {
      alignment = inferReducerAlignmentFromLevels({
        upTriad,
        upVertH: prevH,
        downElevationMm: prevElRaw,
        downElevationRef: upstreamElRef,
        downVertH: nextH,
      });
    }
  }

  let elRef: DuctElevationRef = hasExplicitZoneElevationChange ? zoneElRef : upstreamElRef;
  let resolvedEl = hasExplicitZoneElevationChange ? zoneElRaw : prevElRaw;
  if (
    !hasExplicitZoneElevationChange &&
    prevElRaw !== undefined &&
    Number.isFinite(prevElRaw) &&
    nextH > 0 &&
    prevH > 0
  ) {
    const prevTriad = computeElevationTriad(prevElRaw, upstreamElRef, prevH);
    const nextTriad = propagateElevationAcrossReducer(prevTriad, nextH, alignment);
    resolvedEl = getElevationValueForRef(nextTriad, upstreamElRef);
    elRef = upstreamElRef;
  }

  const cfmNum = Number(currentZone.cfm);
  const resolvedCfm =
    currentZone.cfm.trim() !== '' && Number.isFinite(cfmNum) && cfmNum > 0
      ? Math.round(cfmNum)
      : fallbackMeta.cfm;

  const connLabel = isNextRound
    ? resolvedD
      ? `Ø${resolvedD}`
      : undefined
    : resolvedW
      ? `${resolvedW}×${resolvedH ?? resolvedW}`
      : undefined;

  const trimmedName = currentZone.name.trim();
  const trimmedInfo = currentZone.info?.trim() || '';

  return {
    segmentCurve: {
      segmentIndex,
      kind: 'REDUCER',
      ...(resolvedW !== undefined ? { endWidthMm: resolvedW } : {}),
      ...(resolvedH !== undefined ? { endHeightMm: resolvedH } : {}),
      ...(resolvedD !== undefined ? { endDiameterMm: resolvedD } : {}),
      reducerAlignment: alignment,
      ...(eccentricSide !== 'CENTER' ? { eccentricSide } : {}),
    },
    vertexEvent: {
      vertexIndex: endVertexIndex,
      segmentIndex,
      fittingType: 'REDUCER',
      ...(resolvedW !== undefined ? { endWidthMm: resolvedW } : {}),
      ...(resolvedH !== undefined ? { endHeightMm: resolvedH } : {}),
      ...(resolvedD !== undefined ? { endDiameterMm: resolvedD } : {}),
      reducerAlignment: alignment,
      ...(eccentricSide !== 'CENTER' ? { eccentricSide } : {}),
      ...(connLabel ? { connectionSize: connLabel } : {}),
      ...(resolvedEl !== undefined && resolvedEl !== prevElRaw
        ? { downstreamElevationMm: resolvedEl }
        : {}),
      detectedFromCad: false,
    },
    segmentSpec: {
      segmentIndex,
      ...(trimmedName ? { name: trimmedName } : {}),
      shape: nextShape,
      ...(resolvedW !== undefined ? { widthMm: resolvedW } : {}),
      ...(resolvedH !== undefined ? { heightMm: resolvedH } : {}),
      ...(resolvedD !== undefined ? { diameterMm: resolvedD } : {}),
      ...(resolvedEl !== undefined ? { elevationMm: resolvedEl } : {}),
      ...(elRef !== 'CL' ? { elevationRef: elRef } : {}),
      reducerAlignment: alignment,
      ...(eccentricSide !== 'CENTER' ? { eccentricSide } : {}),
      ...(resolvedCfm !== undefined ? { cfm: resolvedCfm } : {}),
      ...(trimmedInfo ? { info: trimmedInfo } : {}),
      ...(currentZone.leaderLink ? { leaderLink: currentZone.leaderLink } : {}),
      source: currentZone.source ?? 'MANUAL',
    },
    nextActiveZone: {
      name: '',
      shape: nextShape,
      widthMm: !isNextRound && resolvedW ? String(resolvedW) : '',
      heightMm: !isNextRound && resolvedH ? String(resolvedH) : '',
      diameterMm: isNextRound && resolvedD ? String(resolvedD) : '',
      elevationMm: resolvedEl !== undefined ? String(resolvedEl) : '',
      elevationRef: elRef,
      reducerAlignment: alignment,
      eccentricSide,
      cfm: resolvedCfm !== undefined ? String(resolvedCfm) : '',
      ...(trimmedInfo ? { info: trimmedInfo } : {}),
      ...(currentZone.leaderLink ? { leaderLink: currentZone.leaderLink } : {}),
      ...(currentZone.source ? { source: currentZone.source } : {}),
      isOverriddenFromMain: true,
    },
    nextPlacementMode: 'STRAIGHT',
  };
}

export type ReconcileTriggerKind =
  | 'SEGMENT_SIZE'
  | 'SEGMENT_EL'
  | 'SEGMENT_SPEC'
  | 'SEGMENT_ALIGNMENT'
  | 'OFFSET_DEPTH'
  | 'REDUCER_TOGGLE'
  | 'OFFSET_TOGGLE'
  | 'STRAIGHT_TOGGLE';

export interface ReconcileDuctTransitionsInput {
  segmentCount: number;
  baseMeta: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    elevationRef?: DuctElevationRef;
    cfm?: number;
  };
  segments: DuctSegmentSpec[];
  segmentCurves: DuctSegmentCurve[];
  events: DuctVertexEvent[];
  segmentLengthsMeters?: number[];
  trigger?: {
    kind: ReconcileTriggerKind;
    segmentIndex: number;
  };
}

export interface AutoPromotedTransitionInfo {
  segmentIndex: number;
  kind: 'REDUCER' | 'OFFSET';
  fromSize?: string;
  toSize?: string;
  offsetDepthMm?: number;
  offsetDirection?: DuctOffsetDirection;
}

export interface ReconcileDuctTransitionsResult {
  segments: DuctSegmentSpec[];
  segmentCurves: DuctSegmentCurve[];
  events: DuctVertexEvent[];
  autoPromotedTransitions: AutoPromotedTransitionInfo[];
}

function formatConnSizeText(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX',
  widthMm?: number,
  heightMm?: number,
  diameterMm?: number
): string | undefined {
  if (shape === 'ROUND' || shape === 'FLEX') {
    return diameterMm && diameterMm > 0 ? `Ø${diameterMm}` : undefined;
  }
  if (widthMm && widthMm > 0) {
    return `${widthMm}×${heightMm && heightMm > 0 ? heightMm : widthMm}`;
  }
  return undefined;
}

function normalizeSpecSizeTuple(
  sp:
    | {
        shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
        widthMm?: number;
        heightMm?: number;
        diameterMm?: number;
      }
    | undefined,
  fallback: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
  }
) {
  const shape = sp?.shape ?? fallback.shape;
  const isRound = shape === 'ROUND' || shape === 'FLEX';
  return {
    shape,
    widthMm: isRound ? undefined : sp?.widthMm ?? (fallback.shape === 'RECTANGULAR' ? fallback.widthMm : undefined),
    heightMm: isRound ? undefined : sp?.heightMm ?? (fallback.shape === 'RECTANGULAR' ? fallback.heightMm : undefined),
    diameterMm: isRound ? sp?.diameterMm ?? sp?.widthMm ?? fallback.diameterMm : undefined,
  };
}

function hasExplicitSizeFields(sp: DuctSegmentSpec | undefined): boolean {
  if (!sp) return false;
  const isRound = sp.shape === 'ROUND' || sp.shape === 'FLEX';
  if (isRound) return Boolean((sp.diameterMm && sp.diameterMm > 0) || sp.shape);
  return Boolean((sp.widthMm && sp.widthMm > 0) || (sp.heightMm && sp.heightMm > 0) || sp.shape);
}

function ductSizesOrShapesMatch(
  a: { shape: 'RECTANGULAR' | 'ROUND' | 'FLEX'; widthMm?: number; heightMm?: number; diameterMm?: number },
  b: { shape: 'RECTANGULAR' | 'ROUND' | 'FLEX'; widthMm?: number; heightMm?: number; diameterMm?: number }
): boolean {
  if (a.shape !== b.shape) return false;
  const isRound = a.shape === 'ROUND' || a.shape === 'FLEX';
  if (isRound) {
    if (!a.diameterMm || !b.diameterMm) return true;
    return Math.round(a.diameterMm) === Math.round(b.diameterMm);
  }
  const aw = a.widthMm ?? 0;
  const ah = a.heightMm ?? aw;
  const bw = b.widthMm ?? 0;
  const bh = b.heightMm ?? bw;
  if (!aw || !bw) return true;
  return Math.round(aw) === Math.round(bw) && Math.round(ah) === Math.round(bh);
}

/**
 * Two-way parametric reconciliation engine for duct runs:
 * 1) Auto-Detect Middle Bridge Spans (P1-P2 -> P2-P3 -> P3-P4):
 *    - When P1-P2 and P3-P4 have different sizes/shapes, auto-promotes P2-P3 to REDUCER.
 *    - When P1-P2 and P3-P4 have different levels across a short transition span, auto-promotes P2-P3 to OFFSET.
 * 2) Forward & Backward Reducer Sync:
 *    - Editing REDUCER segment k updates segment k+1 size + aligned elevation (MIDDLE / FLAT_TOP / FLAT_BOTTOM).
 *    - Editing downstream segment k+1 size when segment k is a REDUCER updates REDUCER k end size, curve & event.
 * 3) Parametric Elevation Offset:
 *    - When segment k is an OFFSET and adjacent elevations (k-1 vs k+1, or k-1 vs k) differ,
 *      auto-calculates offset depth, rise/drop direction, and 2x elbow angle.
 *    - When offset depth & direction are edited on segment k, propagates downstream elevation to segment k+1.
 */
export function reconcileDuctRunTransitions(
  input: ReconcileDuctTransitionsInput
): ReconcileDuctTransitionsResult {
  const segCount = Math.max(0, input.segmentCount);
  const segMap = new Map<number, DuctSegmentSpec>();
  for (const s of input.segments) {
    if (s.segmentIndex >= 0 && (segCount === 0 || s.segmentIndex < segCount)) {
      segMap.set(s.segmentIndex, { ...s });
    }
  }
  const curveMap = new Map<number, DuctSegmentCurve>();
  for (const c of input.segmentCurves) {
    if (c.segmentIndex >= 0 && (segCount === 0 || c.segmentIndex < segCount)) {
      curveMap.set(c.segmentIndex, { ...c });
    }
  }
  const eventMap = new Map<number, DuctVertexEvent>();
  for (const ev of input.events) {
    eventMap.set(ev.vertexIndex, { ...ev });
  }
  const autoPromotedTransitions: AutoPromotedTransitionInfo[] = [];

  const getSegCurve = (segIdx: number) => curveMap.get(segIdx);
  const findSegEvent = (segIdx: number): DuctVertexEvent | undefined => {
    for (const ev of eventMap.values()) {
      if (ev.segmentIndex === segIdx && (ev.fittingType === 'REDUCER' || ev.fittingType === 'OFFSET')) {
        return ev;
      }
    }
    const endEv = eventMap.get(segIdx + 1);
    if (endEv && (endEv.fittingType === 'REDUCER' || endEv.fittingType === 'OFFSET')) {
      return endEv;
    }
    return undefined;
  };
  const isReducerSeg = (segIdx: number) => {
    const c = getSegCurve(segIdx);
    if (c?.kind === 'REDUCER') return true;
    return findSegEvent(segIdx)?.fittingType === 'REDUCER';
  };
  const isOffsetSeg = (segIdx: number) => {
    const c = getSegCurve(segIdx);
    if (c?.kind === 'OFFSET') return true;
    return findSegEvent(segIdx)?.fittingType === 'OFFSET';
  };

  // Compute effective upstream state entering segment `segIdx`
  const getUpstreamState = (segIdx: number) => {
    let shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = input.baseMeta.shape;
    let w = input.baseMeta.widthMm;
    let h = input.baseMeta.heightMm;
    let d = input.baseMeta.diameterMm;
    let el = input.baseMeta.elevationMm;
    let elRef: DuctElevationRef = input.baseMeta.elevationRef ?? 'CL';

    for (let i = 0; i < segIdx; i++) {
      const sp = segMap.get(i);
      const cv = curveMap.get(i);
      const ev = eventMap.get(i);
      if (ev?.downstreamElevationMm !== undefined) {
        el = ev.downstreamElevationMm;
      }
      if (sp?.shape) shape = sp.shape;
      const isR = shape === 'ROUND' || shape === 'FLEX';
      if (cv?.kind === 'REDUCER') {
        if (isR) {
          d = cv.endDiameterMm ?? cv.endWidthMm ?? sp?.diameterMm ?? d;
          w = undefined;
          h = undefined;
        } else {
          w = cv.endWidthMm ?? sp?.widthMm ?? w;
          h = cv.endHeightMm ?? sp?.heightMm ?? h;
          d = undefined;
        }
      } else if (sp) {
        if (isR) {
          if (sp.diameterMm) d = sp.diameterMm;
          w = undefined;
          h = undefined;
        } else {
          if (sp.widthMm) w = sp.widthMm;
          if (sp.heightMm) h = sp.heightMm;
          d = undefined;
        }
      }
      if (sp?.elevationRef) elRef = sp.elevationRef;
      if (sp?.elevationMm !== undefined) el = sp.elevationMm;
      const endEv = eventMap.get(i + 1);
      if (endEv?.downstreamElevationMm !== undefined) {
        el = endEv.downstreamElevationMm;
      }
    }
    const vertH = getDuctSectionVerticalHeightMm(shape, h, w, d);
    const triad = el !== undefined ? computeElevationTriad(el, elRef, vertH) : undefined;
    return { shape, widthMm: w, heightMm: h, diameterMm: d, elevationMm: el, elevationRef: elRef, triad };
  };

  const trigger = input.trigger;

  // Handle explicit segment type toggles first
  if (trigger) {
    const k = trigger.segmentIndex;
    if (trigger.kind === 'STRAIGHT_TOGGLE') {
      const existingCurve = curveMap.get(k);
      if (existingCurve?.kind === 'REDUCER' || existingCurve?.kind === 'OFFSET') {
        curveMap.delete(k);
      }
      const ev = findSegEvent(k);
      if (ev) {
        eventMap.set(ev.vertexIndex, {
          vertexIndex: ev.vertexIndex,
          fittingType: 'NONE',
          detectedFromCad: false,
        });
      }
      const sp = segMap.get(k);
      segMap.set(k, {
        ...(sp ?? { segmentIndex: k }),
        segmentIndex: k,
        reducerAlignment: undefined,
        eccentricSide: undefined,
        offsetDepthMm: undefined,
        offsetDirection: undefined,
        offsetElbowAngleDeg: undefined,
        autoDetectedKind: undefined,
        manualStraightLock: true,
      });
    } else if (trigger.kind === 'REDUCER_TOGGLE') {
      const up = getUpstreamState(k);
      const curSp = segMap.get(k);
      const nextSp = k + 1 < segCount ? segMap.get(k + 1) : undefined;
      const nextHasSize = hasExplicitSizeFields(nextSp);
      const baseSameShapeFallback =
        (nextSp?.shape ?? input.baseMeta.shape) === input.baseMeta.shape ? input.baseMeta : up;
      const baseNorm = normalizeSpecSizeTuple(undefined, input.baseMeta);
      const downRefSpec = nextHasSize
        ? normalizeSpecSizeTuple(nextSp, baseSameShapeFallback)
        : !nextSp && !ductSizesOrShapesMatch(up, baseNorm)
          ? baseNorm
          : undefined;
      const targetShape = downRefSpec?.shape ?? curSp?.shape ?? up.shape;
      const targetIsRound = targetShape === 'ROUND' || targetShape === 'FLEX';
      const endW = !targetIsRound
        ? downRefSpec?.widthMm ?? curSp?.widthMm ?? up.widthMm
        : undefined;
      const endH = !targetIsRound
        ? downRefSpec?.heightMm ?? curSp?.heightMm ?? up.heightMm
        : undefined;
      const endD = targetIsRound
        ? downRefSpec?.diameterMm ?? curSp?.diameterMm ?? up.diameterMm
        : undefined;
      const nextH = getDuctSectionVerticalHeightMm(targetShape, endH, endW, endD);
      const upVertH = getDuctSectionVerticalHeightMm(
        up.shape,
        up.heightMm,
        up.widthMm,
        up.diameterMm
      );
      const inferredAlign =
        !curSp?.reducerAlignment &&
        up.triad &&
        nextH > 0 &&
        (nextSp?.elevationMm !== undefined || curSp?.elevationMm !== undefined)
          ? inferReducerAlignmentFromLevels({
              upTriad: up.triad,
              upVertH,
              downElevationMm: nextSp?.elevationMm ?? curSp?.elevationMm,
              downElevationRef: nextSp?.elevationRef ?? curSp?.elevationRef ?? up.elevationRef,
              downVertH: nextH,
            })
          : !curSp?.reducerAlignment &&
              up.triad &&
              nextH > 0 &&
              (up.elevationRef === 'TOP' || up.elevationRef === 'BOP')
            ? inferReducerAlignmentFromLevels({
                upTriad: up.triad,
                upVertH,
                downElevationMm: up.elevationMm,
                downElevationRef: up.elevationRef,
                downVertH: nextH,
              })
            : undefined;
      const align: DuctReducerAlignment = curSp?.reducerAlignment ?? inferredAlign ?? 'MIDDLE';
      const side: DuctEccentricSide = curSp?.eccentricSide ?? 'CENTER';
      curveMap.set(k, {
        segmentIndex: k,
        kind: 'REDUCER',
        ...(endW ? { endWidthMm: endW } : {}),
        ...(endH ? { endHeightMm: endH } : {}),
        ...(endD ? { endDiameterMm: endD } : {}),
        reducerAlignment: align,
        ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
      });
      segMap.set(k, {
        ...(curSp ?? { segmentIndex: k }),
        segmentIndex: k,
        shape: targetShape,
        ...(endW ? { widthMm: endW } : {}),
        ...(endH ? { heightMm: endH } : {}),
        ...(endD ? { diameterMm: endD } : {}),
        reducerAlignment: align,
        ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
        autoDetectedKind: undefined,
        manualStraightLock: undefined,
      });
      const vIdx = k + 1;
      const prevEv = eventMap.get(vIdx);
      const conn = formatConnSizeText(targetShape, endW, endH, endD);
      eventMap.set(vIdx, {
        ...(prevEv ?? { vertexIndex: vIdx }),
        vertexIndex: vIdx,
        segmentIndex: k,
        fittingType: 'REDUCER',
        ...(endW ? { endWidthMm: endW } : {}),
        ...(endH ? { endHeightMm: endH } : {}),
        ...(endD ? { endDiameterMm: endD } : {}),
        reducerAlignment: align,
        ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
        ...(conn ? { connectionSize: conn } : {}),
        detectedFromCad: false,
      });
    } else if (trigger.kind === 'OFFSET_TOGGLE') {
      const curSp = segMap.get(k);
      const angle = curSp?.offsetElbowAngleDeg ?? 45;
      curveMap.set(k, {
        segmentIndex: k,
        kind: 'OFFSET',
        ...(curSp?.offsetDepthMm ? { offsetDepthMm: curSp.offsetDepthMm } : {}),
        ...(curSp?.offsetDirection ? { offsetDirection: curSp.offsetDirection } : {}),
        offsetElbowAngleDeg: angle,
        angleDeg: angle,
      });
      if (curSp) {
        segMap.set(k, {
          ...curSp,
          autoDetectedKind: undefined,
          manualStraightLock: undefined,
        });
      }
      const vIdx = k + 1;
      const prevEv = eventMap.get(vIdx);
      eventMap.set(vIdx, {
        ...(prevEv ?? { vertexIndex: vIdx }),
        vertexIndex: vIdx,
        segmentIndex: k,
        fittingType: 'OFFSET',
        angleDeg: angle,
        ...(curSp?.offsetDepthMm ? { offsetDepthMm: curSp.offsetDepthMm } : {}),
        ...(curSp?.offsetDirection ? { offsetDirection: curSp.offsetDirection } : {}),
        detectedFromCad: false,
      });
    } else if (
      trigger.kind === 'SEGMENT_ALIGNMENT' ||
      trigger.kind === 'OFFSET_DEPTH'
    ) {
      const curSp = segMap.get(k);
      if (curSp && (curSp.autoDetectedKind || curSp.manualStraightLock)) {
        segMap.set(k, {
          ...curSp,
          autoDetectedKind: undefined,
          manualStraightLock: undefined,
        });
      }
    }
  }

  // Step 0: Auto-Detect & Clean Up Bridge Spans (P1-P2 -> P2-P3 -> P3-P4)
  for (let k = 1; k < segCount - 1; k++) {
    const midSp = segMap.get(k);
    const midCurve = curveMap.get(k);
    const downSp = segMap.get(k + 1);
    if (midCurve?.kind === 'ELBOW_ARC') continue;
    if (midSp?.manualStraightLock) continue;

    const up = getUpstreamState(k);
    const isEditingCurrentSegSizeOrToggle =
      trigger?.segmentIndex === k &&
      (trigger.kind === 'SEGMENT_SIZE' ||
        trigger.kind === 'SEGMENT_SPEC' ||
        trigger.kind === 'REDUCER_TOGGLE');

    const getEffectiveDownNorm = () => {
      if (downSp && hasExplicitSizeFields(downSp)) {
        const downShape = downSp.shape ?? input.baseMeta.shape;
        const baseFallback = downShape === input.baseMeta.shape ? input.baseMeta : up;
        return normalizeSpecSizeTuple(downSp, baseFallback);
      }
      return normalizeSpecSizeTuple(undefined, input.baseMeta);
    };

    // If k was previously auto-detected as REDUCER/OFFSET, check if upstream and downstream now match again
    if (
      !isEditingCurrentSegSizeOrToggle &&
      midSp?.autoDetectedKind === 'REDUCER' &&
      isReducerSeg(k)
    ) {
      const downNorm = getEffectiveDownNorm();
      if (ductSizesOrShapesMatch(up, downNorm)) {
        curveMap.delete(k);
        const ev = findSegEvent(k);
        if (ev) {
          eventMap.set(ev.vertexIndex, {
            vertexIndex: ev.vertexIndex,
            fittingType: 'NONE',
            detectedFromCad: false,
          });
        }
        segMap.set(k, {
          ...midSp,
          reducerAlignment: undefined,
          eccentricSide: undefined,
          autoDetectedKind: undefined,
        });
        continue;
      }
    }
    if (
      midSp?.autoDetectedKind === 'OFFSET' &&
      isOffsetSeg(k) &&
      up.triad &&
      downSp?.elevationMm !== undefined &&
      Number.isFinite(downSp.elevationMm)
    ) {
      const downNorm = normalizeSpecSizeTuple(downSp, up);
      const downVertH = getDuctSectionVerticalHeightMm(
        downNorm.shape,
        downNorm.heightMm,
        downNorm.widthMm,
        downNorm.diameterMm
      );
      const downTriad = computeElevationTriad(
        downSp.elevationMm,
        downSp.elevationRef ?? midSp?.elevationRef ?? up.elevationRef,
        downVertH
      );
      if (Math.abs(Math.round(downTriad.clMm - up.triad.clMm)) < 25) {
        curveMap.delete(k);
        const ev = findSegEvent(k);
        if (ev) {
          eventMap.set(ev.vertexIndex, {
            vertexIndex: ev.vertexIndex,
            fittingType: 'NONE',
            detectedFromCad: false,
          });
        }
        const cleaned = { ...midSp };
        delete cleaned.offsetDepthMm;
        delete cleaned.offsetDirection;
        delete cleaned.offsetElbowAngleDeg;
        delete cleaned.autoDetectedKind;
        segMap.set(k, cleaned);
        continue;
      }
    }

    if (isReducerSeg(k) || isOffsetSeg(k)) continue;

    // 1) Auto-Detect REDUCER whenever P1-P2 (upstream) and P3-P4 (downstream) have differing sizes or shapes
    const downNorm = getEffectiveDownNorm();
    const sizesDiffer = !ductSizesOrShapesMatch(up, downNorm);

    if (sizesDiffer) {
      const upVertH = getDuctSectionVerticalHeightMm(
        up.shape,
        up.heightMm,
        up.widthMm,
        up.diameterMm
      );
      const downVertH = getDuctSectionVerticalHeightMm(
        downNorm.shape,
        downNorm.heightMm,
        downNorm.widthMm,
        downNorm.diameterMm
      );
      const downElForInfer = downSp?.elevationMm ?? midSp?.elevationMm;
      const downElRefForInfer =
        downSp?.elevationRef ?? midSp?.elevationRef ?? up.elevationRef;
      const inferredAlign: DuctReducerAlignment | undefined =
        !midSp?.reducerAlignment && up.triad && downVertH > 0
          ? downElForInfer !== undefined && Number.isFinite(downElForInfer)
            ? inferReducerAlignmentFromLevels({
                upTriad: up.triad,
                upVertH,
                downElevationMm: downElForInfer,
                downElevationRef: downElRefForInfer,
                downVertH,
              })
            : up.elevationRef === 'TOP' || up.elevationRef === 'BOP'
              ? inferReducerAlignmentFromLevels({
                  upTriad: up.triad,
                  upVertH,
                  downElevationMm: up.elevationMm,
                  downElevationRef: up.elevationRef,
                  downVertH,
                })
              : undefined
          : undefined;
      const align: DuctReducerAlignment =
        midSp?.reducerAlignment ?? inferredAlign ?? 'MIDDLE';
      const side: DuctEccentricSide = midSp?.eccentricSide ?? 'CENTER';
      const fromSize = formatConnSizeText(up.shape, up.widthMm, up.heightMm, up.diameterMm);
      const toSize = formatConnSizeText(
        downNorm.shape,
        downNorm.widthMm,
        downNorm.heightMm,
        downNorm.diameterMm
      );

      curveMap.set(k, {
        segmentIndex: k,
        kind: 'REDUCER',
        ...(downNorm.widthMm ? { endWidthMm: downNorm.widthMm } : {}),
        ...(downNorm.heightMm ? { endHeightMm: downNorm.heightMm } : {}),
        ...(downNorm.diameterMm ? { endDiameterMm: downNorm.diameterMm } : {}),
        reducerAlignment: align,
        ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
      });
      segMap.set(k, {
        ...(midSp ?? { segmentIndex: k }),
        segmentIndex: k,
        shape: downNorm.shape,
        ...(downNorm.widthMm ? { widthMm: downNorm.widthMm } : { widthMm: undefined }),
        ...(downNorm.heightMm ? { heightMm: downNorm.heightMm } : { heightMm: undefined }),
        ...(downNorm.diameterMm ? { diameterMm: downNorm.diameterMm } : { diameterMm: undefined }),
        reducerAlignment: align,
        ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
        autoDetectedKind: 'REDUCER',
      });
      const vIdx = k + 1;
      const prevEv = eventMap.get(vIdx);
      eventMap.set(vIdx, {
        ...(prevEv ?? { vertexIndex: vIdx }),
        vertexIndex: vIdx,
        segmentIndex: k,
        fittingType: 'REDUCER',
        ...(downNorm.widthMm ? { endWidthMm: downNorm.widthMm } : {}),
        ...(downNorm.heightMm ? { endHeightMm: downNorm.heightMm } : {}),
        ...(downNorm.diameterMm ? { endDiameterMm: downNorm.diameterMm } : {}),
        reducerAlignment: align,
        ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
        ...(toSize ? { connectionSize: toSize } : {}),
        detectedFromCad: false,
      });
      autoPromotedTransitions.push({
        segmentIndex: k,
        kind: 'REDUCER',
        fromSize,
        toSize,
      });
      continue;
    }

    if (!downSp) continue;

    // 2) Auto-Detect OFFSET when P1-P2 and P3-P4 differ in level across a short transition span
    if (
      !sizesDiffer &&
      up.triad !== undefined &&
      downSp.elevationMm !== undefined &&
      Number.isFinite(downSp.elevationMm)
    ) {
      const downVertH = getDuctSectionVerticalHeightMm(
        downNorm.shape,
        downNorm.heightMm,
        downNorm.widthMm,
        downNorm.diameterMm
      );
      const downRef = downSp.elevationRef ?? midSp?.elevationRef ?? up.elevationRef;
      const downTriad = computeElevationTriad(downSp.elevationMm, downRef, downVertH);
      const deltaCl = downTriad.clMm - up.triad.clMm;
      const absDelta = Math.abs(Math.round(deltaCl));

      if (absDelta >= 25) {
        const lenK = input.segmentLengthsMeters?.[k];
        const lenPrev = input.segmentLengthsMeters?.[k - 1] ?? 0;
        const lenNext = input.segmentLengthsMeters?.[k + 1] ?? 0;
        const hasValidLengths = lenK !== undefined && Number.isFinite(lenK) && lenK > 0;
        const isShortSpan = hasValidLengths
          ? lenK <= 1.8 ||
            (Math.max(lenPrev, lenNext) > 0 && lenK <= 0.65 * Math.max(lenPrev, lenNext))
          : midSp?.elevationMm === undefined ||
            midSp.elevationMm === up.elevationMm ||
            midSp.elevationMm === downSp.elevationMm;

        if (isShortSpan) {
          const dir: DuctOffsetDirection = deltaCl < 0 ? 'DROP' : 'RISE';
          const angle = midSp?.offsetElbowAngleDeg ?? 45;
          curveMap.set(k, {
            segmentIndex: k,
            kind: 'OFFSET',
            offsetDepthMm: absDelta,
            offsetDirection: dir,
            offsetElbowAngleDeg: angle,
            angleDeg: angle,
          });
          segMap.set(k, {
            ...(midSp ?? { segmentIndex: k }),
            segmentIndex: k,
            offsetDepthMm: absDelta,
            offsetDirection: dir,
            offsetElbowAngleDeg: angle,
            autoDetectedKind: 'OFFSET',
          });
          const vIdx = k + 1;
          const prevEv = eventMap.get(vIdx);
          eventMap.set(vIdx, {
            ...(prevEv ?? { vertexIndex: vIdx }),
            vertexIndex: vIdx,
            segmentIndex: k,
            fittingType: 'OFFSET',
            angleDeg: angle,
            offsetDepthMm: absDelta,
            offsetDirection: dir,
            downstreamElevationMm: downSp.elevationMm,
            detectedFromCad: false,
          });
          autoPromotedTransitions.push({
            segmentIndex: k,
            kind: 'OFFSET',
            offsetDepthMm: absDelta,
            offsetDirection: dir,
          });
        }
      }
    }
  }

  // Step A: Two-Way Reducer Sync
  // Pass 1: Backward sync when user edited downstream segment (k+1) and previous segment k is REDUCER
  if (
    trigger &&
    (trigger.kind === 'SEGMENT_SIZE' ||
      trigger.kind === 'SEGMENT_SPEC' ||
      trigger.kind === 'SEGMENT_EL') &&
    trigger.segmentIndex > 0 &&
    isReducerSeg(trigger.segmentIndex - 1)
  ) {
    const redIdx = trigger.segmentIndex - 1;
    const downIdx = trigger.segmentIndex;
    const downSp = segMap.get(downIdx);
    const prevUp = getUpstreamState(redIdx);
    const oldCurve = curveMap.get(redIdx);
    const oldRedSp = segMap.get(redIdx);
    let align: DuctReducerAlignment =
      oldCurve?.reducerAlignment ?? oldRedSp?.reducerAlignment ?? 'MIDDLE';
    const side: DuctEccentricSide =
      oldCurve?.eccentricSide ?? oldRedSp?.eccentricSide ?? 'CENTER';

    if (downSp) {
      const targetShape =
        trigger.kind === 'SEGMENT_SIZE' || trigger.kind === 'SEGMENT_SPEC'
          ? downSp.shape ?? oldRedSp?.shape ?? prevUp.shape
          : oldRedSp?.shape ?? downSp.shape ?? prevUp.shape;
      const isRound = targetShape === 'ROUND' || targetShape === 'FLEX';
      const endW = !isRound
        ? (trigger.kind === 'SEGMENT_SIZE' || trigger.kind === 'SEGMENT_SPEC'
            ? downSp.widthMm
            : undefined) ??
          oldCurve?.endWidthMm ??
          oldRedSp?.widthMm ??
          downSp.widthMm ??
          prevUp.widthMm
        : undefined;
      const endH = !isRound
        ? (trigger.kind === 'SEGMENT_SIZE' || trigger.kind === 'SEGMENT_SPEC'
            ? downSp.heightMm
            : undefined) ??
          oldCurve?.endHeightMm ??
          oldRedSp?.heightMm ??
          downSp.heightMm ??
          prevUp.heightMm
        : undefined;
      const endD = isRound
        ? (trigger.kind === 'SEGMENT_SIZE' || trigger.kind === 'SEGMENT_SPEC'
            ? downSp.diameterMm
            : undefined) ??
          oldCurve?.endDiameterMm ??
          oldRedSp?.diameterMm ??
          downSp.diameterMm ??
          prevUp.diameterMm
        : undefined;

      const nextHForInfer = getDuctSectionVerticalHeightMm(targetShape, endH, endW, endD);
      const prevUpVertH = getDuctSectionVerticalHeightMm(
        prevUp.shape,
        prevUp.heightMm,
        prevUp.widthMm,
        prevUp.diameterMm
      );
      if (
        (trigger.kind === 'SEGMENT_EL' || trigger.kind === 'SEGMENT_SPEC') &&
        prevUp.triad &&
        nextHForInfer > 0 &&
        downSp.elevationMm !== undefined &&
        Number.isFinite(downSp.elevationMm)
      ) {
        align = inferReducerAlignmentFromLevels({
          upTriad: prevUp.triad,
          upVertH: prevUpVertH,
          downElevationMm: downSp.elevationMm,
          downElevationRef:
            downSp.elevationRef ?? oldRedSp?.elevationRef ?? prevUp.elevationRef,
          downVertH: nextHForInfer,
        });
      }

      curveMap.set(redIdx, {
        ...(oldCurve ?? { segmentIndex: redIdx, kind: 'REDUCER' }),
        segmentIndex: redIdx,
        kind: 'REDUCER',
        endWidthMm: endW,
        endHeightMm: endH,
        endDiameterMm: endD,
        reducerAlignment: align,
        ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
      });
      segMap.set(redIdx, {
        ...(oldRedSp ?? { segmentIndex: redIdx }),
        segmentIndex: redIdx,
        shape: targetShape,
        widthMm: endW,
        heightMm: endH,
        diameterMm: endD,
        reducerAlignment: align,
        ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
      });

      const vIdx = redIdx + 1;
      const prevEv = findSegEvent(redIdx) ?? eventMap.get(vIdx);
      const conn = formatConnSizeText(targetShape, endW, endH, endD);
      eventMap.set(vIdx, {
        ...(prevEv ?? { vertexIndex: vIdx }),
        vertexIndex: vIdx,
        segmentIndex: redIdx,
        fittingType: 'REDUCER',
        endWidthMm: endW,
        endHeightMm: endH,
        endDiameterMm: endD,
        reducerAlignment: align,
        ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
        ...(conn ? { connectionSize: conn } : {}),
        detectedFromCad: false,
      });

      // Align downstream elevation ONLY when downstream segment has no explicit elevation yet
      const nextH = getDuctSectionVerticalHeightMm(targetShape, endH, endW, endD);
      if (prevUp.triad && nextH > 0 && downSp.elevationMm === undefined) {
        const nextTriad = propagateElevationAcrossReducer(prevUp.triad, nextH, align);
        const downRef = downSp.elevationRef ?? prevUp.elevationRef;
        const alignedEl = getElevationValueForRef(nextTriad, downRef);
        segMap.set(downIdx, {
          ...downSp,
          elevationMm: alignedEl,
          ...(downRef !== 'CL' ? { elevationRef: downRef } : {}),
        });
        const evAtV = eventMap.get(vIdx);
        if (evAtV) {
          eventMap.set(vIdx, {
            ...evAtV,
            downstreamElevationMm: alignedEl !== prevUp.elevationMm ? alignedEl : undefined,
          });
        }
      }
    }
  }

  // Pass 2: Forward sync across all REDUCER segments (push end size & aligned elevation to k+1)
  for (let k = 0; k < segCount; k++) {
    if (!isReducerSeg(k)) continue;
    const prevUp = getUpstreamState(k);
    const sp = segMap.get(k);
    const cv = curveMap.get(k);
    const ev = findSegEvent(k);
    const downIdx = k + 1;
    const downSp = downIdx < segCount ? segMap.get(downIdx) : undefined;

    const align: DuctReducerAlignment =
      (trigger?.segmentIndex === k
        ? sp?.reducerAlignment ?? cv?.reducerAlignment ?? ev?.reducerAlignment
        : cv?.reducerAlignment ?? sp?.reducerAlignment ?? ev?.reducerAlignment) ?? 'MIDDLE';
    const side: DuctEccentricSide =
      (trigger?.segmentIndex === k
        ? sp?.eccentricSide ?? cv?.eccentricSide ?? ev?.eccentricSide
        : cv?.eccentricSide ?? sp?.eccentricSide ?? ev?.eccentricSide) ?? 'CENTER';

    const targetShape =
      (trigger?.segmentIndex === k ? sp?.shape : undefined) ??
      sp?.shape ??
      downSp?.shape ??
      prevUp.shape;
    const isRound = targetShape === 'ROUND' || targetShape === 'FLEX';

    // Prefer whichever side matches the active edit, otherwise curve -> segSpec -> downSpec -> upstream
    const editedOnReducer =
      trigger?.segmentIndex === k &&
      (trigger.kind === 'SEGMENT_SIZE' ||
        trigger.kind === 'SEGMENT_SPEC' ||
        trigger.kind === 'SEGMENT_ALIGNMENT' ||
        trigger.kind === 'REDUCER_TOGGLE');

    const endW = !isRound
      ? (editedOnReducer ? sp?.widthMm : undefined) ??
        cv?.endWidthMm ??
        ev?.endWidthMm ??
        sp?.widthMm ??
        downSp?.widthMm ??
        prevUp.widthMm
      : undefined;
    const endH = !isRound
      ? (editedOnReducer ? sp?.heightMm : undefined) ??
        cv?.endHeightMm ??
        ev?.endHeightMm ??
        sp?.heightMm ??
        downSp?.heightMm ??
        prevUp.heightMm
      : undefined;
    const endD = isRound
      ? (editedOnReducer ? sp?.diameterMm : undefined) ??
        cv?.endDiameterMm ??
        ev?.endDiameterMm ??
        sp?.diameterMm ??
        downSp?.diameterMm ??
        prevUp.diameterMm
      : undefined;

    curveMap.set(k, {
      ...(cv ?? { segmentIndex: k, kind: 'REDUCER' }),
      segmentIndex: k,
      kind: 'REDUCER',
      ...(endW !== undefined ? { endWidthMm: endW } : {}),
      ...(endH !== undefined ? { endHeightMm: endH } : {}),
      ...(endD !== undefined ? { endDiameterMm: endD } : {}),
      reducerAlignment: align,
      ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
    });

    segMap.set(k, {
      ...(sp ?? { segmentIndex: k }),
      segmentIndex: k,
      shape: targetShape,
      ...(endW !== undefined ? { widthMm: endW } : {}),
      ...(endH !== undefined ? { heightMm: endH } : {}),
      ...(endD !== undefined ? { diameterMm: endD } : {}),
      reducerAlignment: align,
      ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
    });

    const vIdx = k + 1;
    const existingEndEv = ev ?? eventMap.get(vIdx);
    const conn = formatConnSizeText(targetShape, endW, endH, endD);

    let alignedDownEl: number | undefined;
    const nextH = getDuctSectionVerticalHeightMm(targetShape, endH, endW, endD);
    if (prevUp.triad && nextH > 0) {
      const nextTriad = propagateElevationAcrossReducer(prevUp.triad, nextH, align);
      const downRef = downSp?.elevationRef ?? sp?.elevationRef ?? prevUp.elevationRef;
      alignedDownEl = getElevationValueForRef(nextTriad, downRef);
    }

    eventMap.set(vIdx, {
      ...(existingEndEv ?? { vertexIndex: vIdx }),
      vertexIndex: vIdx,
      segmentIndex: k,
      fittingType: 'REDUCER',
      ...(endW !== undefined ? { endWidthMm: endW } : {}),
      ...(endH !== undefined ? { endHeightMm: endH } : {}),
      ...(endD !== undefined ? { endDiameterMm: endD } : {}),
      reducerAlignment: align,
      ...(side !== 'CENTER' ? { eccentricSide: side } : {}),
      ...(conn ? { connectionSize: conn } : {}),
      ...(alignedDownEl !== undefined && alignedDownEl !== prevUp.elevationMm
        ? { downstreamElevationMm: alignedDownEl }
        : {}),
      detectedFromCad: false,
    });

    // Push reducer's end size (and aligned elevation when reducer/alignment was edited) to k+1
    if (downIdx < segCount) {
      const nextElRef = downSp?.elevationRef ?? sp?.elevationRef ?? prevUp.elevationRef;
      const shouldSyncDownEl =
        alignedDownEl !== undefined &&
        (editedOnReducer || downSp?.elevationMm === undefined);
      segMap.set(downIdx, {
        ...(downSp ?? { segmentIndex: downIdx }),
        segmentIndex: downIdx,
        shape: targetShape,
        widthMm: endW,
        heightMm: endH,
        diameterMm: endD,
        ...(shouldSyncDownEl
          ? { elevationMm: alignedDownEl }
          : downSp?.elevationMm !== undefined
            ? { elevationMm: downSp.elevationMm }
            : {}),
        ...(nextElRef !== 'CL' ? { elevationRef: nextElRef } : {}),
        source: downSp?.source ?? 'MANUAL',
      });
    }
  }

  // Step B: Parametric Elevation Offset Calculation
  for (let k = 0; k < segCount; k++) {
    const isExplicitSegOffset =
      curveMap.get(k)?.kind === 'OFFSET' ||
      (trigger?.segmentIndex === k &&
        (trigger.kind === 'OFFSET_TOGGLE' || trigger.kind === 'OFFSET_DEPTH'));
    if (!isExplicitSegOffset) continue;
    const up = getUpstreamState(k);
    const sp = segMap.get(k);
    const cv = curveMap.get(k);
    const ev = findSegEvent(k);
    const downIdx = k + 1;
    const downSp = downIdx < segCount ? segMap.get(downIdx) : undefined;
    const angleDeg = sp?.offsetElbowAngleDeg ?? cv?.offsetElbowAngleDeg ?? ev?.angleDeg ?? 45;

    const editedOffsetDepth =
      trigger?.segmentIndex === k && trigger.kind === 'OFFSET_DEPTH';

    if (editedOffsetDepth && up.triad) {
      const depthMm = Math.max(
        0,
        Math.round(sp?.offsetDepthMm ?? cv?.offsetDepthMm ?? ev?.offsetDepthMm ?? 0)
      );
      const dir: DuctOffsetDirection =
        sp?.offsetDirection ?? cv?.offsetDirection ?? ev?.offsetDirection ?? 'DROP';
      const signedDelta = dir === 'DROP' ? -depthMm : dir === 'RISE' ? depthMm : 0;
      const nextCl = up.triad.clMm + signedDelta;
      const nextRef = downSp?.elevationRef ?? sp?.elevationRef ?? up.elevationRef;
      const nextH = getDuctSectionVerticalHeightMm(
        downSp?.shape ?? up.shape,
        downSp?.heightMm ?? up.heightMm,
        downSp?.widthMm ?? up.widthMm,
        downSp?.diameterMm ?? up.diameterMm
      );
      const nextTriad = computeElevationTriad(nextCl, 'CL', nextH);
      const nextElVal = getElevationValueForRef(nextTriad, nextRef);

      curveMap.set(k, {
        ...(cv ?? { segmentIndex: k, kind: 'OFFSET' }),
        segmentIndex: k,
        kind: 'OFFSET',
        offsetDepthMm: depthMm > 0 ? depthMm : undefined,
        offsetDirection: dir,
        offsetElbowAngleDeg: angleDeg,
        angleDeg,
      });
      segMap.set(k, {
        ...(sp ?? { segmentIndex: k }),
        segmentIndex: k,
        offsetDepthMm: depthMm > 0 ? depthMm : undefined,
        offsetDirection: dir,
        offsetElbowAngleDeg: angleDeg,
      });
      const vIdx = k + 1;
      eventMap.set(vIdx, {
        ...(ev ?? eventMap.get(vIdx) ?? { vertexIndex: vIdx }),
        vertexIndex: vIdx,
        segmentIndex: k,
        fittingType: 'OFFSET',
        angleDeg,
        offsetDepthMm: depthMm > 0 ? depthMm : undefined,
        offsetDirection: dir,
        downstreamElevationMm: nextElVal,
        detectedFromCad: false,
      });
      if (downIdx < segCount) {
        segMap.set(downIdx, {
          ...(downSp ?? { segmentIndex: downIdx }),
          segmentIndex: downIdx,
          elevationMm: nextElVal,
          ...(nextRef !== 'CL' ? { elevationRef: nextRef } : {}),
          source: downSp?.source ?? 'MANUAL',
        });
      }
      continue;
    }

    // Derive Offset Drop/Rise from upstream EL vs downstream EL!
    const vIdx = k + 1;
    const endEv = ev ?? eventMap.get(vIdx);
    const downElRaw =
      downSp?.elevationMm ??
      (downIdx >= segCount ? sp?.elevationMm : undefined) ??
      endEv?.downstreamElevationMm;

    if (up.triad && downElRaw !== undefined && Number.isFinite(downElRaw)) {
      const downShape = downSp?.shape ?? sp?.shape ?? up.shape;
      const downH = getDuctSectionVerticalHeightMm(
        downShape,
        downSp?.heightMm ?? sp?.heightMm ?? up.heightMm,
        downSp?.widthMm ?? sp?.widthMm ?? up.widthMm,
        downSp?.diameterMm ?? sp?.diameterMm ?? up.diameterMm
      );
      const downRef = downSp?.elevationRef ?? sp?.elevationRef ?? up.elevationRef;
      const downTriad = computeElevationTriad(downElRaw, downRef, downH);
      const deltaCl = downTriad.clMm - up.triad.clMm;
      const depthMm = Math.abs(Math.round(deltaCl));

      if (depthMm > 0) {
        const dir: DuctOffsetDirection = deltaCl < 0 ? 'DROP' : 'RISE';
        curveMap.set(k, {
          ...(cv ?? { segmentIndex: k, kind: 'OFFSET' }),
          segmentIndex: k,
          kind: 'OFFSET',
          offsetDepthMm: depthMm,
          offsetDirection: dir,
          offsetElbowAngleDeg: angleDeg,
          angleDeg,
        });
        segMap.set(k, {
          ...(sp ?? { segmentIndex: k }),
          segmentIndex: k,
          offsetDepthMm: depthMm,
          offsetDirection: dir,
          offsetElbowAngleDeg: angleDeg,
        });
        eventMap.set(vIdx, {
          ...(endEv ?? { vertexIndex: vIdx }),
          vertexIndex: vIdx,
          segmentIndex: k,
          fittingType: 'OFFSET',
          angleDeg,
          offsetDepthMm: depthMm,
          offsetDirection: dir,
          downstreamElevationMm: downElRaw,
          detectedFromCad: false,
        });
        continue;
      }
    }

    // Lateral or fallback offset depth
    const hasEqualAdjacentEls =
      up.triad !== undefined && downElRaw !== undefined && Number.isFinite(downElRaw);
    const fallbackDepth = hasEqualAdjacentEls
      ? undefined
      : sp?.offsetDepthMm ?? cv?.offsetDepthMm ?? endEv?.offsetDepthMm;
    const fallbackDir: DuctOffsetDirection = hasEqualAdjacentEls
      ? 'LATERAL'
      : sp?.offsetDirection ?? cv?.offsetDirection ?? endEv?.offsetDirection ?? 'LATERAL';
    const baseCv = cv
      ? (() => {
          const copy = { ...cv };
          delete copy.offsetDepthMm;
          return copy;
        })()
      : { segmentIndex: k, kind: 'OFFSET' as const };
    curveMap.set(k, {
      ...baseCv,
      segmentIndex: k,
      kind: 'OFFSET',
      ...(fallbackDepth ? { offsetDepthMm: fallbackDepth } : {}),
      offsetDirection: fallbackDir,
      offsetElbowAngleDeg: angleDeg,
      angleDeg,
    });
    if (sp || fallbackDepth) {
      const baseSp = sp
        ? (() => {
            const copy = { ...sp };
            delete copy.offsetDepthMm;
            return copy;
          })()
        : { segmentIndex: k };
      segMap.set(k, {
        ...baseSp,
        segmentIndex: k,
        ...(fallbackDepth ? { offsetDepthMm: fallbackDepth } : {}),
        offsetDirection: fallbackDir,
        offsetElbowAngleDeg: angleDeg,
      });
    }
    const baseEndEv = endEv
      ? (() => {
          const copy = { ...endEv };
          delete copy.offsetDepthMm;
          if (hasEqualAdjacentEls) delete copy.downstreamElevationMm;
          return copy;
        })()
      : { vertexIndex: vIdx };
    eventMap.set(vIdx, {
      ...baseEndEv,
      vertexIndex: vIdx,
      segmentIndex: k,
      fittingType: 'OFFSET',
      angleDeg,
      ...(fallbackDepth ? { offsetDepthMm: fallbackDepth } : {}),
      offsetDirection: fallbackDir,
      detectedFromCad: endEv?.detectedFromCad ?? false,
    });
  }

  // Step C: Auto-detect boundary vertex OFFSET Up/Down on direct elevation steps between equal-size adjacent runs
  for (let vIdx = 1; vIdx < segCount; vIdx++) {
    if (isReducerSeg(vIdx - 1) || isReducerSeg(vIdx)) continue;
    if (curveMap.get(vIdx - 1)?.kind === 'OFFSET' || curveMap.get(vIdx)?.kind === 'OFFSET') continue;
    const prevUp = getUpstreamState(vIdx);
    const curSp = segMap.get(vIdx);
    const existingEv = eventMap.get(vIdx);
    if (
      existingEv &&
      existingEv.fittingType !== 'NONE' &&
      !(existingEv.fittingType === 'OFFSET' && !existingEv.detectedFromCad)
    ) {
      continue;
    }
    const curElRaw = curSp?.elevationMm;
    if (
      prevUp.triad !== undefined &&
      curElRaw !== undefined &&
      Number.isFinite(curElRaw)
    ) {
      const curNorm = normalizeSpecSizeTuple(curSp, prevUp);
      if (!ductSizesOrShapesMatch(prevUp, curNorm)) continue;
      const curVertH = getDuctSectionVerticalHeightMm(
        curNorm.shape,
        curNorm.heightMm,
        curNorm.widthMm,
        curNorm.diameterMm
      );
      const curRef = curSp?.elevationRef ?? prevUp.elevationRef;
      const curTriad = computeElevationTriad(curElRaw, curRef, curVertH);
      const deltaCl = curTriad.clMm - prevUp.triad.clMm;
      const absDelta = Math.abs(Math.round(deltaCl));
      if (absDelta >= 25) {
        const dir: DuctOffsetDirection = deltaCl < 0 ? 'DROP' : 'RISE';
        const { downstreamElevationMm: _omitDownEl, segmentIndex: _omitSegIdx, ...restEv } =
          existingEv ?? { vertexIndex: vIdx };
        eventMap.set(vIdx, {
          ...restEv,
          vertexIndex: vIdx,
          fittingType: 'OFFSET',
          angleDeg: existingEv?.angleDeg ?? 45,
          offsetDepthMm: absDelta,
          offsetDirection: dir,
          detectedFromCad: false,
        });
      } else if (existingEv?.fittingType === 'OFFSET' && !existingEv.detectedFromCad) {
        eventMap.set(vIdx, {
          vertexIndex: vIdx,
          fittingType: 'NONE',
          detectedFromCad: false,
        });
      }
    } else if (existingEv?.fittingType === 'OFFSET' && !existingEv.detectedFromCad) {
      eventMap.set(vIdx, {
        vertexIndex: vIdx,
        fittingType: 'NONE',
        detectedFromCad: false,
      });
    }
  }

  return {
    segments: Array.from(segMap.values()).sort((a, b) => a.segmentIndex - b.segmentIndex),
    segmentCurves: Array.from(curveMap.values()).sort((a, b) => a.segmentIndex - b.segmentIndex),
    events: Array.from(eventMap.values()).sort((a, b) => a.vertexIndex - b.vertexIndex),
    autoPromotedTransitions,
  };
}

/**
 * Resolves per-segment start widths for double-wall SVG duct rendering so REDUCER segments
 * taper smoothly from the upstream segment's width down to `curve.endWidthMm` / `endDiameterMm`.
 */
export function resolveDoubleWallSegmentStartWidths(
  sections:
    | Array<{
        segmentIndex: number;
        shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
        widthMm?: number;
        diameterMm?: number;
      }>
    | undefined,
  segmentCurves: DuctSegmentCurve[] | undefined,
  fallbackWidthMm: number | undefined
): Array<number | undefined> | undefined {
  if (!sections || sections.length === 0) return undefined;
  const curveBySeg = new Map<number, DuctSegmentCurve>();
  if (segmentCurves) {
    for (const c of segmentCurves) curveBySeg.set(c.segmentIndex, c);
  }
  const widths: Array<number | undefined> = [];
  let prevW = fallbackWidthMm;
  for (let i = 0; i < sections.length; i++) {
    const s = sections[i];
    const secW =
      s.shape === 'ROUND' || s.shape === 'FLEX' ? (s.diameterMm ?? s.widthMm) : s.widthMm;
    const curve = curveBySeg.get(s.segmentIndex);
    if (curve?.kind === 'REDUCER') {
      widths.push(prevW ?? secW);
      prevW =
        (s.shape === 'ROUND' || s.shape === 'FLEX'
          ? curve.endDiameterMm ?? curve.endWidthMm
          : curve.endWidthMm ?? curve.endDiameterMm) ??
        secW ??
        prevW;
    } else {
      widths.push(secW);
      if (secW && secW > 0) prevW = secW;
    }
  }
  return widths;
}

/**
 * Resolves per-segment start widths directly from `DuctRunMetadata` without requiring
 * page calibration, so uncalibrated double-wall duct runs and drafts still render
 * tapered `P1–P2 (W1) -> P2–P3 Reducer (W1->W2) -> P3–P4 (W2)` walls accurately.
 */
export function resolveDoubleWallSegmentStartWidthsFromMeta(
  segmentCount: number,
  ductMeta: {
    shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    diameterMm?: number;
    segments?: DuctSegmentSpec[];
    segmentCurves?: DuctSegmentCurve[];
  } | undefined
): Array<number | undefined> | undefined {
  if (segmentCount <= 0 || !ductMeta) return undefined;
  const specBySeg = new Map<number, DuctSegmentSpec>();
  for (const s of ductMeta.segments ?? []) {
    specBySeg.set(s.segmentIndex, s);
  }
  const curveBySeg = new Map<number, DuctSegmentCurve>();
  for (const c of ductMeta.segmentCurves ?? []) {
    curveBySeg.set(c.segmentIndex, c);
  }

  let currShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = ductMeta.shape ?? 'RECTANGULAR';
  const baseIsRound = currShape === 'ROUND' || currShape === 'FLEX';
  let currW = baseIsRound
    ? ductMeta.diameterMm ?? ductMeta.widthMm
    : ductMeta.widthMm ?? ductMeta.diameterMm;

  const widths: Array<number | undefined> = [];
  for (let i = 0; i < segmentCount; i++) {
    const sp = specBySeg.get(i);
    const cv = curveBySeg.get(i);
    if (sp?.shape) currShape = sp.shape;
    const isRound = currShape === 'ROUND' || currShape === 'FLEX';

    if (cv?.kind === 'REDUCER') {
      // Reducer starts at upstream width (`currW`) and ends at `cv.endWidthMm` / `endDiameterMm`
      widths.push(currW);
      const nextEndW = isRound
        ? cv.endDiameterMm ?? cv.endWidthMm ?? sp?.diameterMm ?? sp?.widthMm
        : cv.endWidthMm ?? cv.endDiameterMm ?? sp?.widthMm ?? sp?.diameterMm;
      if (nextEndW && nextEndW > 0) currW = nextEndW;
    } else {
      const explicitW = isRound
        ? sp?.diameterMm ?? sp?.widthMm
        : sp?.widthMm ?? sp?.diameterMm;
      const segW = explicitW && explicitW > 0 ? explicitW : currW;
      widths.push(segW);
      if (segW && segW > 0) currW = segW;
    }
  }
  return widths;
}

export interface DuctCalloutApplyPayload {
  shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  cfm?: number;
  name?: string;
  info?: string;
}

/**
 * Applies a newly picked arrow/tag callout onto the Active Duct Zone so the updated specs
 * apply forward from the current point onward until changed again, without mutating
 * Main Line defaults or any earlier drawn segments.
 */
export function applyCalloutToActiveDuctZone(
  prevZone: ActiveDuctZoneState,
  callout: DuctCalloutApplyPayload,
  options?: {
    markOverridden?: boolean;
    source?: DuctSegmentEditSource;
    leaderLink?: DuctLeaderTagLink;
  }
): ActiveDuctZoneState {
  const inferredShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    callout.shape ??
    (callout.diameterMm && callout.diameterMm > 0 && !callout.widthMm && !callout.heightMm
      ? 'ROUND'
      : (callout.widthMm && callout.widthMm > 0) || (callout.heightMm && callout.heightMm > 0)
        ? 'RECTANGULAR'
        : prevZone.shape);

  const isNextRound = inferredShape === 'ROUND' || inferredShape === 'FLEX';

  const nextWidthMm = isNextRound
    ? ''
    : callout.widthMm && callout.widthMm > 0
      ? String(Math.round(callout.widthMm))
      : prevZone.shape === 'RECTANGULAR'
        ? prevZone.widthMm
        : '';
  const nextHeightMm = isNextRound
    ? ''
    : callout.heightMm && callout.heightMm > 0
      ? String(Math.round(callout.heightMm))
      : prevZone.shape === 'RECTANGULAR'
        ? prevZone.heightMm
        : '';
  const nextDiameterMm = !isNextRound
    ? ''
    : callout.diameterMm && callout.diameterMm > 0
      ? String(Math.round(callout.diameterMm))
      : prevZone.shape === inferredShape
        ? prevZone.diameterMm
        : '';

  const nextElevationMm =
    callout.elevationMm !== undefined && Number.isFinite(callout.elevationMm)
      ? String(Math.round(callout.elevationMm))
      : prevZone.elevationMm;
  const nextElevationRef = callout.elevationRef ?? prevZone.elevationRef ?? 'CL';
  const nextCfm =
    callout.cfm !== undefined && Number.isFinite(callout.cfm) && callout.cfm > 0
      ? String(Math.round(callout.cfm))
      : prevZone.cfm;

  const nextName = callout.name !== undefined ? callout.name.trim() : '';
  const nextInfo = callout.info?.trim() || undefined;

  return {
    ...prevZone,
    name: nextName,
    shape: inferredShape,
    widthMm: nextWidthMm,
    heightMm: nextHeightMm,
    diameterMm: nextDiameterMm,
    elevationMm: nextElevationMm,
    elevationRef: nextElevationRef,
    cfm: nextCfm,
    ...(nextInfo ? { info: nextInfo } : { info: undefined }),
    ...(options?.leaderLink ? { leaderLink: options.leaderLink } : { leaderLink: undefined }),
    source: options?.source ?? 'CAD',
    isOverriddenFromMain: options?.markOverridden ?? true,
  };
}

export type DuctCalloutTargetAction =
  | { kind: 'MEASUREMENT_SEGMENT'; segIdx: number }
  | { kind: 'DRAFT_SEGMENT'; segIdx: number }
  | { kind: 'INITIAL_MAIN_LINE' }
  | { kind: 'FORWARD_ACTIVE_ZONE' }
  | { kind: 'REQUIRE_SEGMENT_SELECTION' };

function pointToSegmentDistIso(
  pt: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspectRatio: number
): number {
  const ax = a.x * aspectRatio;
  const ay = a.y;
  const bx = b.x * aspectRatio;
  const by = b.y;
  const px = pt.x * aspectRatio;
  const py = pt.y;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Routes where a picked arrow/callout should apply:
 * - Start of a new run (< 2 points): initializes Main Line + Active Zone.
 * - Mid-run while drawing (>= 2 points, no segment selected): applies ONLY forward via Active Zone.
 * - Editing a saved run or selected segment: applies ONLY to the targeted segment.
 */
export function resolveDuctCalloutTargetAction(input: {
  targetMode: 'DRAFT_MAIN' | 'DRAFT_SEGMENT' | 'MEASUREMENT_SEGMENT';
  targetSegIdx?: number;
  focusedSegmentIndex: number | null;
  isEditingExisting: boolean;
  activePointCount: number;
  anchorPoint?: NormalizedPoint;
  activeDuctPoints?: NormalizedPoint[];
  aspectRatio?: number;
}): DuctCalloutTargetAction {
  const {
    targetMode,
    targetSegIdx,
    focusedSegmentIndex,
    isEditingExisting,
    activePointCount,
    anchorPoint,
    activeDuctPoints,
    aspectRatio = 1,
  } = input;

  if (targetMode === 'MEASUREMENT_SEGMENT' && targetSegIdx !== undefined) {
    return { kind: 'MEASUREMENT_SEGMENT', segIdx: targetSegIdx };
  }

  if ((targetMode === 'DRAFT_SEGMENT' || focusedSegmentIndex !== null) && activePointCount >= 2) {
    const segIdx =
      targetSegIdx ?? focusedSegmentIndex ?? Math.max(0, activePointCount - 2);
    return { kind: 'DRAFT_SEGMENT', segIdx };
  }

  if (isEditingExisting) {
    if (activePointCount === 2) {
      return { kind: 'DRAFT_SEGMENT', segIdx: 0 };
    }
    if (anchorPoint && activeDuctPoints && activeDuctPoints.length >= 2) {
      let bestSegIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < activeDuctPoints.length - 1; i++) {
        const d = pointToSegmentDistIso(
          anchorPoint,
          activeDuctPoints[i],
          activeDuctPoints[i + 1],
          aspectRatio
        );
        if (d < bestDist) {
          bestDist = d;
          bestSegIdx = i;
        }
      }
      return { kind: 'DRAFT_SEGMENT', segIdx: bestSegIdx };
    }
    return { kind: 'REQUIRE_SEGMENT_SELECTION' };
  }

  if (activePointCount >= 2) {
    return { kind: 'FORWARD_ACTIVE_ZONE' };
  }

  return { kind: 'INITIAL_MAIN_LINE' };
}



