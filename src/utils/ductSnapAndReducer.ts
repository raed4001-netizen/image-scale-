import {
  DuctElbowRadiusRef,
  DuctPlacementMode,
  DuctRunMetadata,
  DuctSegmentCurve,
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
    0.016,
    ((isCoarsePointer ? 18 : 12) / safeH)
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
  cfm: string;
  isOverriddenFromMain: boolean;
}

export function createActiveDuctZoneFromMeta(meta: {
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: string | number;
  heightMm?: string | number;
  diameterMm?: string | number;
  elevationMm?: string | number;
  cfm?: string | number;
}): ActiveDuctZoneState {
  return {
    name: '',
    shape: meta.shape,
    widthMm: meta.widthMm !== undefined ? String(meta.widthMm) : '',
    heightMm: meta.heightMm !== undefined ? String(meta.heightMm) : '',
    diameterMm: meta.diameterMm !== undefined ? String(meta.diameterMm) : '',
    elevationMm: meta.elevationMm !== undefined ? String(meta.elevationMm) : '',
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
  const cfm =
    zone.cfm.trim() !== '' && Number.isFinite(cfmNum) && cfmNum > 0
      ? Math.round(cfmNum)
      : fallbackMeta?.cfm;

  const trimmedName = zone.name.trim();
  const hasAnySize = isRound ? Boolean(diameterMm) : Boolean(widthMm || heightMm);
  if (!hasAnySize && !trimmedName && elevationMm === undefined && cfm === undefined && !zone.isOverriddenFromMain) {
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
    ...(cfm !== undefined ? { cfm } : {}),
    source: 'MANUAL',
  };
}

export function hasZoneSizeChanged(
  prevSpec: {
    shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
  } | undefined,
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
 * without splitting or ending the Main Line.
 */
export function resolveInLineReducerSegmentTransition(input: {
  segmentIndex: number;
  endVertexIndex: number;
  currentZone: ActiveDuctZoneState;
  reducerEndMeta?: {
    shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm: string;
    heightMm: string;
    diameterMm: string;
  };
  fallbackMeta: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    cfm?: number;
  };
}): InLineReducerTransitionResult {
  const { segmentIndex, endVertexIndex, currentZone, reducerEndMeta, fallbackMeta } = input;
  const nextShape = reducerEndMeta?.shape ?? currentZone.shape ?? fallbackMeta.shape;
  const isNextRound = nextShape === 'ROUND' || nextShape === 'FLEX';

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

  const elNum = Number(currentZone.elevationMm);
  const resolvedEl =
    currentZone.elevationMm.trim() !== '' && Number.isFinite(elNum)
      ? Math.round(elNum)
      : fallbackMeta.elevationMm;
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

  return {
    segmentCurve: {
      segmentIndex,
      kind: 'REDUCER',
      ...(resolvedW !== undefined ? { endWidthMm: resolvedW } : {}),
      ...(resolvedH !== undefined ? { endHeightMm: resolvedH } : {}),
      ...(resolvedD !== undefined ? { endDiameterMm: resolvedD } : {}),
    },
    vertexEvent: {
      vertexIndex: endVertexIndex,
      segmentIndex,
      fittingType: 'REDUCER',
      ...(resolvedW !== undefined ? { endWidthMm: resolvedW } : {}),
      ...(resolvedH !== undefined ? { endHeightMm: resolvedH } : {}),
      ...(resolvedD !== undefined ? { endDiameterMm: resolvedD } : {}),
      ...(connLabel ? { connectionSize: connLabel } : {}),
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
      ...(resolvedCfm !== undefined ? { cfm: resolvedCfm } : {}),
      source: 'MANUAL',
    },
    nextActiveZone: {
      name: '',
      shape: nextShape,
      widthMm: !isNextRound && resolvedW ? String(resolvedW) : '',
      heightMm: !isNextRound && resolvedH ? String(resolvedH) : '',
      diameterMm: isNextRound && resolvedD ? String(resolvedD) : '',
      elevationMm: resolvedEl !== undefined ? String(resolvedEl) : '',
      cfm: resolvedCfm !== undefined ? String(resolvedCfm) : '',
      isOverriddenFromMain: true,
    },
    nextPlacementMode: 'STRAIGHT',
  };
}

/**
 * Resolves per-segment start widths for double-wall SVG duct rendering so REDUCER segments
 * taper smoothly from the upstream segment's width down to `curve.endWidthMm` / `endDiameterMm`.
 */
export function resolveDoubleWallSegmentStartWidths(
  sections: Array<{
    segmentIndex: number;
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    diameterMm?: number;
  }> | undefined,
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
    const secW = s.shape === 'ROUND' || s.shape === 'FLEX' ? (s.diameterMm ?? s.widthMm) : s.widthMm;
    const curve = curveBySeg.get(s.segmentIndex);
    if (curve?.kind === 'REDUCER') {
      widths.push(prevW ?? secW);
      prevW =
        (s.shape === 'ROUND' || s.shape === 'FLEX'
          ? curve.endDiameterMm ?? curve.endWidthMm
          : curve.endWidthMm ?? curve.endDiameterMm) ?? secW ?? prevW;
    } else {
      widths.push(secW);
      if (secW && secW > 0) prevW = secW;
    }
  }
  return widths;
}

