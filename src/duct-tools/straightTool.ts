import {
  ActiveDuctZoneState,
  AutoPromotedTransitionInfo,
  buildSegmentSpecFromActiveZone,
  reconcileDuctRunTransitions,
  ReconcileTriggerKind,
} from '../utils/ductSnapAndReducer';
import { sanitizeDuctSegmentsList } from '../utils/ductMainLineSegments';
import {
  DuctCorridorBoundary,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  NormalizedPoint,
} from '../types/scalemeter';
import { DuctToolCommitContext } from './types';

/**
 * STRAIGHT tool — the default duct run placement: lock the segment's Active
 * Zone specs, stamp CAD stop-boundary fittings (offset step / end cap /
 * damper-seam) and reconcile upstream REDUCER/OFFSET transitions.
 */

/**
 * Pure: build the vertex override stamped when the straight span ends on a
 * CAD stop boundary. Returns null when the boundary needs no stamp.
 */
export function resolveStraightStopOverride(
  stopBoundary: DuctCorridorBoundary,
  mmPerH: number | null,
  vertexIndex: number
): Partial<DuctVertexEvent> | null {
  if (stopBoundary.kind === 'OFFSET_STEP') {
    const shiftMm =
      mmPerH && mmPerH > 0 && stopBoundary.offsetShiftIso
        ? Math.round((stopBoundary.offsetShiftIso * mmPerH) / 5) * 5
        : undefined;
    return {
      vertexIndex,
      segmentIndex: vertexIndex - 1,
      fittingType: 'OFFSET',
      angleDeg: 45,
      ...(shiftMm && shiftMm >= 40 ? { offsetDepthMm: shiftMm } : {}),
      detectedFromCad: true,
    };
  }
  if (stopBoundary.kind === 'END_CAP') {
    return {
      vertexIndex,
      segmentIndex: vertexIndex - 1,
      fittingType: 'END_CAP',
      detectedFromCad: true,
    };
  }
  if (stopBoundary.kind === 'DAMPER_OR_SEAM') {
    return {
      vertexIndex,
      segmentIndex: vertexIndex - 1,
      fittingType: 'DAMPER',
      detectedFromCad: true,
    };
  }
  return null;
}

/**
 * Pure: pick the reconcile trigger kind from what the straight segment spec
 * carries (size + elevation / elevation only / size only).
 */
export function resolveStraightTriggerKind(
  straightZoneSpec: DuctSegmentSpec | null | undefined
): ReconcileTriggerKind {
  const hasStraightSize = Boolean(
    straightZoneSpec &&
      (straightZoneSpec.shape ||
        straightZoneSpec.widthMm ||
        straightZoneSpec.heightMm ||
        straightZoneSpec.diameterMm)
  );
  const hasStraightEl = straightZoneSpec?.elevationMm !== undefined;
  return hasStraightSize && hasStraightEl
    ? 'SEGMENT_SPEC'
    : hasStraightEl
      ? 'SEGMENT_EL'
      : 'SEGMENT_SIZE';
}

/** Inputs for the default straight-mode point commit. */
export interface StraightPointContext extends DuctToolCommitContext {
  pt: NormalizedPoint;
  prevLen: number;
  draftPoints: NormalizedPoint[];
  ductDraftSegments: DuctSegmentSpec[];
  draftSegmentCurves: DuctSegmentCurve[];
  ductVertexOverrides: Record<number, Partial<DuctVertexEvent>>;
  stopBoundary?: DuctCorridorBoundary | null;
  computeDuctSegmentLengthsMeters: (pts: NormalizedPoint[]) => number[] | undefined;
  notifyAutoPromotedTransitions: (promoted: AutoPromotedTransitionInfo[]) => void;
}

/** Default STRAIGHT-mode point commit (moved verbatim from the workspace). */
export function commitStraightPoint(ctx: StraightPointContext): void {
  const {
    pt,
    prevLen,
    draftPoints,
    aspect,
    mmPerH,
    ductDraftSegments,
    draftSegmentCurves,
    ductVertexOverrides,
    stopBoundary,
    activeDuctZone,
    ductMainFallbackMeta,
    computeDuctSegmentLengthsMeters,
    notifyAutoPromotedTransitions,
    setDraftPoints,
    setDraftSegmentCurves,
    setDuctDraftSegments,
    setDuctVertexOverrides,
    setActiveDuctZone,
    setFocusedVertex,
  } = ctx;

  // Default 'STRAIGHT' mode point — lock this span's own Active Zone specs & tag boundary stops
  const straightSegIdx = prevLen - 1;
  const straightZoneSpec = buildSegmentSpecFromActiveZone(
    straightSegIdx,
    activeDuctZone,
    ductMainFallbackMeta
  );
  let nextDraftSegs = straightZoneSpec
    ? sanitizeDuctSegmentsList([
        ...ductDraftSegments.filter((s) => s.segmentIndex !== straightSegIdx),
        straightZoneSpec,
      ])
    : ductDraftSegments;
  let nextDraftCurves = draftSegmentCurves;
  const nextOverrides: Record<number, Partial<DuctVertexEvent>> = { ...ductVertexOverrides };

  const stopOverride =
    stopBoundary && prevLen > 0 ? resolveStraightStopOverride(stopBoundary, mmPerH, prevLen) : null;
  if (stopOverride) {
    nextOverrides[prevLen] = stopOverride;
  }

  // Auto-detect bridging Reducers/Offsets and reconcile upstream REDUCER/OFFSET transitions
  if (straightSegIdx >= 1) {
    const existingEvList = Object.values(nextOverrides).filter(
      (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined && ev.fittingType)
    );
    const straightTriggerKind = resolveStraightTriggerKind(straightZoneSpec);
    const rec = reconcileDuctRunTransitions({
      segmentCount: prevLen,
      baseMeta: ductMainFallbackMeta,
      segments: nextDraftSegs,
      segmentCurves: nextDraftCurves,
      events: existingEvList,
      segmentLengthsMeters: computeDuctSegmentLengthsMeters([...draftPoints, pt]),
      trigger: {
        kind: straightTriggerKind,
        segmentIndex: straightSegIdx,
      },
    });
    nextDraftSegs = sanitizeDuctSegmentsList(rec.segments);
    nextDraftCurves = rec.segmentCurves;
    for (const ev of rec.events) {
      if (
        ev.fittingType !== 'NONE' ||
        Boolean(ev.note?.trim()) ||
        ev.downstreamElevationMm !== undefined ||
        ev.downstreamCfm !== undefined
      ) {
        nextOverrides[ev.vertexIndex] = ev;
      }
    }
    if (rec.autoPromotedTransitions.length > 0) {
      notifyAutoPromotedTransitions(rec.autoPromotedTransitions);
    }
  }

  setDuctDraftSegments(nextDraftSegs);
  if (nextDraftCurves !== draftSegmentCurves) {
    setDraftSegmentCurves(nextDraftCurves);
  }
  setDuctVertexOverrides(nextOverrides);
  setActiveDuctZone((prev) => (prev.name ? { ...prev, name: '' } : prev));
  setDraftPoints((prev) => [...prev, pt]);
  setFocusedVertex({ scope: 'DRAFT', vertexIndex: prevLen });
}
