import { useCallback, useLayoutEffect, useRef } from 'react';
import {
  ActiveDuctZoneState,
  createActiveDuctZoneFromMeta,
  DuctSnapPolicy,
  findNearestUserDuctGrab,
  resolveInLineReducerSegmentTransition,
  UserDuctGrabHit,
} from '../utils/ductSnapAndReducer';
import { sanitizeDuctSegmentsList } from '../utils/ductMainLineSegments';
import {
  DuctEccentricSide,
  DuctPlacementMode,
  DuctReducerAlignment,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctLineInfoSnapshot,
  MeasurementItem,
  NormalizedPoint,
} from '../types/scalemeter';
import { ReducerEndMetaState, SmartDuctDraftMetaState } from '../components/SmartDuctRunHud';
import { TranslationDict } from '../i18n/translations';
import { DuctFallbackMeta, DuctFocusedVertexState, DuctToolSetState } from './types';

/**
 * REDUCER tool — owns the whole reducer placement flow:
 * 1. `useReducerTool().captureReducerGrab`      — first-point snap onto an
 *    existing USER duct run (vertex first, then edge projection) and remember
 *    that duct as the reducer's upstream size source.
 * 2. `useReducerTool().tryCommitReducerFirstPoint` — auto-carry the grabbed
 *    duct's W1×H1 as the reducer start size, clear the same-size W2×H2
 *    prefill and focus the W2 field so the user only types the NEW size.
 * 3. `commitReducerTransition`                  — per-segment in-line reducer
 *    commit driven by resolveInLineReducerSegmentTransition.
 */

/** Explicit dependency surface of the reducer grab flow. */
export interface ReducerToolDeps {
  ductPlacementMode: DuctPlacementMode;
  currentPageMeasurements: MeasurementItem[];
  ductDraftMeta: SmartDuctDraftMetaState;
  setDuctDraftMeta: DuctToolSetState<SmartDuctDraftMetaState>;
  setActiveDuctZone: DuctToolSetState<ActiveDuctZoneState>;
  setReducerEndMeta: DuctToolSetState<ReducerEndMetaState>;
  setFocusDuctSizeSignal: DuctToolSetState<number>;
  setDraftPoints: DuctToolSetState<NormalizedPoint[]>;
  setFocusedVertex: DuctToolSetState<DuctFocusedVertexState | null>;
  showToast: (msg: string) => void;
  t: TranslationDict;
  /** Late-bound getter for the live CAD line-info ref (declared below the workspace hook call). */
  getLiveDuctLineInfo: () => DuctLineInfoSnapshot | null;
  /** Late-bound applyDuctLineInfoToDraft (declared further down the workspace). */
  applyDuctLineInfoToDraft: (
    info: DuctLineInfoSnapshot | null | undefined,
    options?: { forceIfDetected?: boolean; forceApplyDetectedSize?: boolean }
  ) => void;
}

export interface ReducerGrabCapture {
  point: NormalizedPoint;
  /** 'VERTEX' for exact duct-corner grabs, 'EDGE' for mid-run projected grabs. */
  snap: { point: NormalizedPoint; kind: 'VERTEX' | 'EDGE' };
}

/** Fresh reducer end-size meta: empty W2×H2, middle alignment, no eccentric side. */
export function createResetReducerEndMeta(): ReducerEndMetaState {
  return {
    shape: undefined,
    widthMm: '',
    heightMm: '',
    diameterMm: '',
    reducerAlignment: 'MIDDLE',
    hasExplicitAlignment: false,
    eccentricSide: 'CENTER',
  };
}

export function useReducerTool(deps: ReducerToolDeps) {
  const depsRef = useRef<ReducerToolDeps>(deps);
  useLayoutEffect(() => {
    depsRef.current = deps;
  });

  /** Grab hit detected during first-point placement; consumed on commit. */
  const reducerGrabSourceRef = useRef<UserDuctGrabHit | null>(null);

  /**
   * Reducer grab: prefer snapping onto an existing USER duct run (vertex
   * first, then edge projection) so the reducer auto-grabs that duct's
   * W1×H1 start size. Only active for the reducer's first draft point.
   */
  const captureReducerGrab = useCallback(
    (
      rawNorm: NormalizedPoint,
      draftPointsLen: number,
      policy: DuctSnapPolicy,
      pageW: number,
      pageH: number
    ): ReducerGrabCapture | null => {
      const d = depsRef.current;
      if (d.ductPlacementMode !== 'REDUCER' || draftPointsLen !== 0) return null;
      const grabHit = findNearestUserDuctGrab(
        rawNorm,
        d.currentPageMeasurements,
        pageW,
        pageH,
        Math.max(policy.userVertexTolerancePx, 12)
      );
      if (!grabHit) return null;
      reducerGrabSourceRef.current = grabHit;
      // Edge-projected mid-run grabs report kind 'EDGE' so the crosshair snap
      // glyph draws the edge marker instead of the vertex corner glyph.
      return {
        point: grabHit.point,
        snap: { point: grabHit.point, kind: grabHit.segmentIndex >= 0 ? 'EDGE' : 'VERTEX' },
      };
    },
    []
  );

  /**
   * Reducer grab: the snapped duct IS the reducer's upstream — auto-carry its
   * size as W1×H1, clear the same-size W2×H2 prefill and focus the W2 field so
   * the user only types the NEW downstream size.
   *
   * Returns true when the reducer first-point commit was handled and the
   * caller must return early.
   */
  const tryCommitReducerFirstPoint = useCallback(
    (pt: NormalizedPoint, draftPoints: NormalizedPoint[]): boolean => {
      const d = depsRef.current;
      if (draftPoints.length !== 0 || d.ductPlacementMode !== 'REDUCER') return false;

      const grabHit = reducerGrabSourceRef.current;
      reducerGrabSourceRef.current = null;
      let grabbedStartLabel = '';
      if (grabHit) {
        const srcMeta = d.currentPageMeasurements.find(
          (m) => m.id === grabHit.measurementId
        )?.ductMeta;
        if (srcMeta) {
          const nextMeta: SmartDuctDraftMetaState = {
            ...d.ductDraftMeta,
            shape: srcMeta.shape,
            widthMm:
              srcMeta.shape === 'RECTANGULAR' && (srcMeta.widthMm ?? 0) > 0
                ? String(srcMeta.widthMm)
                : '',
            heightMm:
              srcMeta.shape === 'RECTANGULAR' && (srcMeta.heightMm ?? 0) > 0
                ? String(srcMeta.heightMm)
                : '',
            diameterMm:
              srcMeta.shape !== 'RECTANGULAR' && (srcMeta.diameterMm ?? 0) > 0
                ? String(srcMeta.diameterMm)
                : '',
            sizeTagSource: 'AUTO_WALL_WIDTH',
          };
          d.setDuctDraftMeta(nextMeta);
          // draftPoints.length is guaranteed 0 here (guarded at the top), so the
          // grabbed duct's size always seeds the fresh reducer zone.
          d.setActiveDuctZone(createActiveDuctZoneFromMeta(nextMeta));
          grabbedStartLabel =
            srcMeta.shape === 'RECTANGULAR'
              ? `${srcMeta.widthMm ?? ''}×${srcMeta.heightMm ?? ''}`
              : `Ø${srcMeta.diameterMm ?? ''}`;
        }
      } else {
        const liveInfo = d.getLiveDuctLineInfo();
        if (
          liveInfo &&
          liveInfo.sizeSource !== 'NONE' &&
          d.ductDraftMeta.sizeTagSource !== 'MANUAL'
        ) {
          // No user duct under the grab: follow the CAD-detected duct (tag or
          // wall-width) even when the meta still holds the previous run's size.
          d.applyDuctLineInfoToDraft(liveInfo, {
            forceIfDetected: true,
            forceApplyDetectedSize: true,
          });
          grabbedStartLabel =
            liveInfo.shape === 'ROUND' || liveInfo.shape === 'FLEX'
              ? liveInfo.diameterMm
                ? `Ø${liveInfo.diameterMm}`
                : ''
              : liveInfo.widthMm
                ? `${liveInfo.widthMm}×${liveInfo.heightMm ?? ''}`
                : '';
        }
      }
      d.setReducerEndMeta((prev) => ({
        ...prev,
        widthMm: '',
        heightMm: '',
        diameterMm: '',
      }));
      d.setFocusDuctSizeSignal((n) => n + 1);
      d.showToast(
        grabbedStartLabel
          ? d.t.ductReducerGrabbedStartNotice(grabbedStartLabel)
          : d.t.ductReducerEnterEndSizeNotice
      );
      d.setDraftPoints([pt]);
      d.setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
      return true;
    },
    []
  );

  return { captureReducerGrab, tryCommitReducerFirstPoint };
}

/** W2×H2 end-size meta as accepted by resolveInLineReducerSegmentTransition. */
export interface ReducerEndMetaInput {
  shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm: string;
  heightMm: string;
  diameterMm: string;
  reducerAlignment?: DuctReducerAlignment;
  hasExplicitAlignment?: boolean;
  eccentricSide?: DuctEccentricSide;
}

/** Inputs for the in-line reducer segment commit. */
export interface ReducerTransitionContext {
  pt: NormalizedPoint;
  prevLen: number;
  prevSegSpec?: DuctSegmentSpec;
  currentZone: ActiveDuctZoneState;
  reducerEndMeta?: ReducerEndMetaInput;
  ductMainFallbackMeta: DuctFallbackMeta;
  setDraftPoints: DuctToolSetState<NormalizedPoint[]>;
  setDraftSegmentCurves: DuctToolSetState<DuctSegmentCurve[]>;
  setDuctDraftSegments: DuctToolSetState<DuctSegmentSpec[]>;
  setDuctVertexOverrides: DuctToolSetState<Record<number, Partial<DuctVertexEvent>>>;
  setFocusedVertex: DuctToolSetState<DuctFocusedVertexState | null>;
  setDuctPlacementMode: (mode: DuctPlacementMode) => void;
  setActiveDuctZone: DuctToolSetState<ActiveDuctZoneState>;
  setReducerEndMeta: DuctToolSetState<ReducerEndMetaState>;
  showToast: (msg: string) => void;
  t: TranslationDict;
}

/**
 * Per-segment in-line reducer commit: resolve the REDUCER transition (curve,
 * vertex event, segment spec, next placement mode + zone), apply it to the
 * draft state and reset the W2×H2 fields for the next reducer.
 */
export function commitReducerTransition(ctx: ReducerTransitionContext): void {
  const {
    pt,
    prevLen,
    prevSegSpec,
    currentZone,
    reducerEndMeta,
    ductMainFallbackMeta,
    setDraftPoints,
    setDraftSegmentCurves,
    setDuctDraftSegments,
    setDuctVertexOverrides,
    setFocusedVertex,
    setDuctPlacementMode,
    setActiveDuctZone,
    setReducerEndMeta,
    showToast,
    t,
  } = ctx;
  const segIdx = prevLen - 1;
  const transition = resolveInLineReducerSegmentTransition({
    segmentIndex: segIdx,
    endVertexIndex: prevLen,
    currentZone,
    prevSegmentSpec: prevSegSpec,
    reducerEndMeta,
    fallbackMeta: ductMainFallbackMeta,
  });

  setDraftSegmentCurves((prev) => [
    ...prev.filter((c) => c.segmentIndex !== segIdx),
    transition.segmentCurve,
  ]);
  setDuctVertexOverrides((prev) => ({
    ...prev,
    [prevLen]: transition.vertexEvent,
  }));
  setDuctDraftSegments((prev) =>
    sanitizeDuctSegmentsList([
      ...prev.filter((s) => s.segmentIndex !== segIdx),
      transition.segmentSpec,
    ])
  );
  setDraftPoints((prev) => [...prev, pt]);
  setFocusedVertex({ scope: 'DRAFT', vertexIndex: prevLen });
  setDuctPlacementMode(transition.nextPlacementMode);
  setActiveDuctZone(transition.nextActiveZone);
  setReducerEndMeta(createResetReducerEndMeta());
  showToast(t.ductReducerRecordedHint);
}
