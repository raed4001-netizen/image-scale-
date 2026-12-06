import React, { useCallback } from 'react';
import type {
  AppLanguage,
  DuctAttachedSymbol,
  DuctElevationRef,
  DuctPlacementMode,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctVertexFittingType,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  RenderedPage,
  ToolMode,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import type {
  ReducerEndMetaState,
  SmartDuctDraftMetaState,
} from '../../components/SmartDuctRunHud';
import type { DuctMeasurementUpdatePayload } from '../../components/QuantitiesDrawer';
import {
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from '../../utils/geometry';
import {
  buildSmartDuctMeasurementLabel,
  CadArcElbowHit,
  CadViewportElbowHighlight,
  centerlineToHeelRadiusMm,
  computeElbowArcLengthMm,
  getEffectiveElbowWidthMm,
  heelToCenterlineRadiusMm,
  SmartDuctDraftAnalysis,
  solveArcApexFromRadius,
} from '../../utils/smartDuctPathEngine';
import {
  ActiveDuctZoneState,
  AutoPromotedTransitionInfo,
  buildReducerContinueTransition,
  createActiveDuctZoneFromMeta,
  formatMmForUnit,
  reconcileDuctRunTransitions,
  ReconcileTriggerKind,
} from '../../utils/ductSnapAndReducer';
import { sanitizeDuctSegmentsList } from '../../utils/ductMainLineSegments';
import { getNextDuctLineNumber } from '../../utils/ductOrderGroups';
import type { FocusedVertexTarget } from './useDuctToolState';
import {
  findElbowArcCurveForVertex,
  undoLastDuctDraftPointState,
} from './ductAimingHelpers';

export interface UseDuctMutationsParams {
  renderedPage: RenderedPage | null;
  currentCalibration: PageCalibration | undefined;
  language: AppLanguage;
  ductDimUnit: 'mm' | 'cm';
  viewportSize: { width: number; height: number };
  currentPageMeasurements: MeasurementItem[];
  editingDuctMeasurement: MeasurementItem | null;
  activeDuctPoints: NormalizedPoint[];
  draftPoints: NormalizedPoint[];
  pendingArcApex?: NormalizedPoint | null;
  draftSegmentCurves: DuctSegmentCurve[];
  ductDraftSegments: DuctSegmentSpec[];
  ductDraftMeta: SmartDuctDraftMetaState;
  reducerEndMeta: ReducerEndMetaState;
  ductVertexOverrides: Record<number, Partial<DuctVertexEvent>>;
  smartDuctAnalysis: SmartDuctDraftAnalysis | null;
  mergedDuctEvents: DuctVertexEvent[];
  ductMainFallbackMeta: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    elevationRef: DuctElevationRef;
    cfm?: number;
  };
  ductColor: string;
  setMeasurements: React.Dispatch<React.SetStateAction<MeasurementItem[]>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolMode>>;
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  setDraftSegmentCurves: React.Dispatch<React.SetStateAction<DuctSegmentCurve[]>>;
  setDuctDraftSegments: React.Dispatch<React.SetStateAction<DuctSegmentSpec[]>>;
  setDuctVertexOverrides: React.Dispatch<
    React.SetStateAction<Record<number, Partial<DuctVertexEvent>>>
  >;
  setEditingDuctMeasurementId: React.Dispatch<React.SetStateAction<string | null>>;
  setPendingArcApex: React.Dispatch<React.SetStateAction<NormalizedPoint | null>>;
  setFocusedVertex: React.Dispatch<React.SetStateAction<FocusedVertexTarget | null>>;
  setFocusedDuctSegmentIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setAiReadingSegmentIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setDuctSystemManuallySet: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctShapeManuallyLocked: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctDraftMeta: React.Dispatch<React.SetStateAction<SmartDuctDraftMetaState>>;
  setAiReadDuctError: React.Dispatch<React.SetStateAction<string | null>>;
  setAiReadDuctSummary: React.Dispatch<React.SetStateAction<string | null>>;
  setDuctHudSheetSignal: React.Dispatch<React.SetStateAction<number>>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsScaleSelected: React.Dispatch<React.SetStateAction<boolean>>;
  setSegmentFocusScrollSignal: React.Dispatch<React.SetStateAction<number>>;
  setQuickEditSegPopover: React.Dispatch<
    React.SetStateAction<{ segIdx: number; clientX: number; clientY: number } | null>
  >;
  setDraftAttachedSymbols: React.Dispatch<React.SetStateAction<DuctAttachedSymbol[]>>;
  setDuctPlacementMode: React.Dispatch<React.SetStateAction<DuctPlacementMode>>;
  setHoveredCadArc: React.Dispatch<
    React.SetStateAction<{ hit: CadArcElbowHit; label: string } | null>
  >;
  setHoveredCadElbow: React.Dispatch<
    React.SetStateAction<{ hit: CadViewportElbowHighlight; label: string } | null>
  >;
  setActiveDuctZone: React.Dispatch<React.SetStateAction<ActiveDuctZoneState>>;
  setReducerEndMeta: React.Dispatch<React.SetStateAction<ReducerEndMetaState>>;
  setFocusDuctSizeSignal: React.Dispatch<React.SetStateAction<number>>;
  pushUndoSnapshot: () => void;
  commitPolylineDistance: (
    points: NormalizedPoint[],
    label: string,
    color: string,
    ductMeta?: DuctRunMetadata
  ) => void;
  showToast: (msg: string, action?: { label: string; layerIndex: number }) => void;
}

export function useDuctMutations({
  renderedPage,
  currentCalibration,
  language,
  ductDimUnit,
  viewportSize,
  currentPageMeasurements,
  editingDuctMeasurement,
  activeDuctPoints,
  draftPoints,
  pendingArcApex = null,
  draftSegmentCurves,
  ductDraftSegments,
  ductDraftMeta,
  reducerEndMeta,
  ductVertexOverrides,
  smartDuctAnalysis,
  mergedDuctEvents,
  ductMainFallbackMeta,
  ductColor,
  setMeasurements,
  setActiveTool,
  setDraftPoints,
  setDraftSegmentCurves,
  setDuctDraftSegments,
  setDuctVertexOverrides,
  setEditingDuctMeasurementId,
  setPendingArcApex,
  setFocusedVertex,
  setFocusedDuctSegmentIndex,
  setAiReadingSegmentIndex,
  setDuctSystemManuallySet,
  setDuctShapeManuallyLocked,
  setDuctDraftMeta,
  setAiReadDuctError,
  setAiReadDuctSummary,
  setDuctHudSheetSignal,
  setSelectedId,
  setIsScaleSelected,
  setSegmentFocusScrollSignal,
  setQuickEditSegPopover,
  setDraftAttachedSymbols,
  setDuctPlacementMode,
  setHoveredCadArc,
  setHoveredCadElbow,
  setActiveDuctZone,
  setReducerEndMeta,
  setFocusDuctSizeSignal,
  pushUndoSnapshot,
  commitPolylineDistance,
  showToast,
}: UseDuctMutationsParams) {
  const t = TRANSLATIONS[language];

  const computeDuctSegmentLengthsMeters = useCallback(
    (pts: NormalizedPoint[]): number[] | undefined => {
      if (!renderedPage || !currentCalibration || pts.length < 2) return undefined;
      const mmPerH = getScaleFactorPerHeight(currentCalibration, 'mm');
      if (!mmPerH || mmPerH <= 0) return undefined;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const lengths: number[] = [];
      for (let i = 0; i < pts.length - 1; i++) {
        lengths.push((isotropicDistance(pts[i], pts[i + 1], aspect) * mmPerH) / 1000);
      }
      return lengths;
    },
    [renderedPage, currentCalibration]
  );

  const notifyAutoPromotedTransitions = useCallback(
    (promoted: AutoPromotedTransitionInfo[]) => {
      if (!promoted || promoted.length === 0) return;
      const first = promoted[0];
      const segLabel = `P${first.segmentIndex + 1}–P${first.segmentIndex + 2}`;
      if (first.kind === 'REDUCER') {
        showToast(
          t.ductAutoReducerToast(segLabel, first.fromSize || '—', first.toSize || '—')
        );
      } else if (first.kind === 'OFFSET' && first.offsetDepthMm) {
        const arrow =
          first.offsetDirection === 'DROP'
            ? '↓ '
            : first.offsetDirection === 'RISE'
              ? '↑ '
              : '';
        showToast(
          t.ductAutoOffsetToast(
            segLabel,
            `${arrow}${formatMmForUnit(first.offsetDepthMm, ductDimUnit)}${ductDimUnit}`
          )
        );
      }
    },
    [ductDimUnit, showToast, t]
  );

  const applyReconciledDuctState = useCallback(
    (
      nextSegments: DuctSegmentSpec[],
      nextCurves: DuctSegmentCurve[],
      trigger?: { kind: ReconcileTriggerKind; segmentIndex: number }
    ) => {
      const segCount = Math.max(0, activeDuctPoints.length - 1);
      if (segCount === 0) {
        return {
          segments: nextSegments,
          segmentCurves: nextCurves,
          events: mergedDuctEvents,
          autoPromotedTransitions: [] as AutoPromotedTransitionInfo[],
        };
      }
      const res = reconcileDuctRunTransitions({
        segmentCount: segCount,
        baseMeta: ductMainFallbackMeta,
        segments: nextSegments,
        segmentCurves: nextCurves,
        events: mergedDuctEvents,
        segmentLengthsMeters: computeDuctSegmentLengthsMeters(activeDuctPoints),
        trigger,
      });
      const existingByVertex = new Map<number, DuctVertexEvent>();
      for (const prevEv of mergedDuctEvents) {
        existingByVertex.set(prevEv.vertexIndex, prevEv);
      }
      const preservedEventsMap = new Map<number, DuctVertexEvent>();
      const ovMap: Record<number, Partial<DuctVertexEvent>> = {};
      for (const ev of res.events) {
        const existingEv = existingByVertex.get(ev.vertexIndex);
        const keepCornerElbow =
          existingEv &&
          (existingEv.fittingType === 'ELBOW_90' ||
            existingEv.fittingType === 'ELBOW_60' ||
            existingEv.fittingType === 'ELBOW_45' ||
            existingEv.fittingType === 'ELBOW_30' ||
            existingEv.fittingType === 'ELBOW_ARC' ||
            existingEv.fittingType === 'DAMPER') &&
          ev.fittingType === 'REDUCER';
        const effectiveEv = keepCornerElbow ? existingEv : ev;
        if (
          effectiveEv.fittingType !== 'NONE' ||
          Boolean(effectiveEv.note?.trim()) ||
          effectiveEv.downstreamElevationMm !== undefined ||
          effectiveEv.downstreamCfm !== undefined
        ) {
          ovMap[effectiveEv.vertexIndex] = effectiveEv;
          preservedEventsMap.set(effectiveEv.vertexIndex, effectiveEv);
        }
      }
      setDuctVertexOverrides(ovMap);
      return {
        ...res,
        events: Array.from(preservedEventsMap.values()).sort(
          (a, b) => a.vertexIndex - b.vertexIndex
        ),
      };
    },
    [
      activeDuctPoints,
      computeDuctSegmentLengthsMeters,
      ductMainFallbackMeta,
      mergedDuctEvents,
      setDuctVertexOverrides,
    ]
  );

  const handleUpdateDuctSegmentSpec = useCallback(
    (segIdx: number, patch: Partial<DuctSegmentSpec> | null) => {
      const applyUpdate = (prevSegs: DuctSegmentSpec[]): DuctSegmentSpec[] => {
        const filtered = prevSegs.filter((s) => s.segmentIndex !== segIdx);
        if (patch === null) {
          return sanitizeDuctSegmentsList(filtered);
        }
        const existing = prevSegs.find((s) => s.segmentIndex === segIdx) ?? {
          segmentIndex: segIdx,
        };
        const merged: DuctSegmentSpec = {
          ...existing,
          ...patch,
          segmentIndex: segIdx,
        };
        if (patch.shape === 'ROUND' || patch.shape === 'FLEX') {
          merged.widthMm = undefined;
          merged.heightMm = undefined;
        } else if (patch.shape === 'RECTANGULAR') {
          merged.diameterMm = undefined;
        }
        return sanitizeDuctSegmentsList([...filtered, merged]);
      };

      const hasSizePatch =
        patch !== null &&
        (patch.widthMm !== undefined ||
          patch.heightMm !== undefined ||
          patch.diameterMm !== undefined ||
          patch.shape !== undefined);
      const hasElPatch =
        patch !== null && (patch.elevationMm !== undefined || patch.elevationRef !== undefined);

      const triggerKind: ReconcileTriggerKind | undefined =
        patch === null
          ? undefined
          : patch.offsetDepthMm !== undefined ||
              patch.offsetDirection !== undefined ||
              patch.offsetElbowAngleDeg !== undefined
            ? 'OFFSET_DEPTH'
            : patch.reducerAlignment !== undefined || patch.eccentricSide !== undefined
              ? 'SEGMENT_ALIGNMENT'
              : hasSizePatch && hasElPatch
                ? 'SEGMENT_SPEC'
                : hasSizePatch
                  ? 'SEGMENT_SIZE'
                  : hasElPatch
                    ? 'SEGMENT_EL'
                    : undefined;

      if (editingDuctMeasurement) {
        const curSegs = editingDuctMeasurement.ductMeta?.segments ?? [];
        const curCurves = editingDuctMeasurement.ductMeta?.segmentCurves ?? [];
        const nextSegs = applyUpdate(curSegs);
        const reconciled = triggerKind
          ? applyReconciledDuctState(nextSegs, curCurves, {
              kind: triggerKind,
              segmentIndex: segIdx,
            })
          : {
              segments: nextSegs,
              segmentCurves: curCurves,
              events: undefined,
              autoPromotedTransitions: [] as AutoPromotedTransitionInfo[],
            };
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id !== editingDuctMeasurement.id || !m.ductMeta
              ? m
              : {
                  ...m,
                  ductMeta: {
                    ...m.ductMeta,
                    segments: sanitizeDuctSegmentsList(reconciled.segments),
                    segmentCurves: reconciled.segmentCurves,
                    ...(reconciled.events ? { events: reconciled.events } : {}),
                  },
                }
          )
        );
        if (reconciled.autoPromotedTransitions.length > 0) {
          notifyAutoPromotedTransitions(reconciled.autoPromotedTransitions);
        }
      } else {
        const nextSegs = applyUpdate(ductDraftSegments);
        if (triggerKind && activeDuctPoints.length >= 2) {
          const reconciled = applyReconciledDuctState(nextSegs, draftSegmentCurves, {
            kind: triggerKind,
            segmentIndex: segIdx,
          });
          setDuctDraftSegments(sanitizeDuctSegmentsList(reconciled.segments));
          setDraftSegmentCurves(reconciled.segmentCurves);
          if (reconciled.autoPromotedTransitions.length > 0) {
            notifyAutoPromotedTransitions(reconciled.autoPromotedTransitions);
          }
        } else {
          setDuctDraftSegments(nextSegs);
        }
      }
    },
    [
      editingDuctMeasurement,
      ductDraftSegments,
      draftSegmentCurves,
      activeDuctPoints.length,
      applyReconciledDuctState,
      notifyAutoPromotedTransitions,
      setMeasurements,
      setDuctDraftSegments,
      setDraftSegmentCurves,
    ]
  );

  const handleChangeDuctSegmentKind = useCallback(
    (segIdx: number, kind: 'STRAIGHT' | 'REDUCER' | 'OFFSET') => {
      const triggerKind: ReconcileTriggerKind =
        kind === 'REDUCER'
          ? 'REDUCER_TOGGLE'
          : kind === 'OFFSET'
            ? 'OFFSET_TOGGLE'
            : 'STRAIGHT_TOGGLE';

      if (editingDuctMeasurement) {
        const curSegs = editingDuctMeasurement.ductMeta?.segments ?? [];
        const curCurves = editingDuctMeasurement.ductMeta?.segmentCurves ?? [];
        const reconciled = applyReconciledDuctState(curSegs, curCurves, {
          kind: triggerKind,
          segmentIndex: segIdx,
        });
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id !== editingDuctMeasurement.id || !m.ductMeta
              ? m
              : {
                  ...m,
                  ductMeta: {
                    ...m.ductMeta,
                    segments: sanitizeDuctSegmentsList(reconciled.segments),
                    segmentCurves: reconciled.segmentCurves,
                    events: reconciled.events,
                  },
                }
          )
        );
      } else {
        const reconciled = applyReconciledDuctState(ductDraftSegments, draftSegmentCurves, {
          kind: triggerKind,
          segmentIndex: segIdx,
        });
        setDuctDraftSegments(sanitizeDuctSegmentsList(reconciled.segments));
        setDraftSegmentCurves(reconciled.segmentCurves);
      }
    },
    [
      editingDuctMeasurement,
      ductDraftSegments,
      draftSegmentCurves,
      applyReconciledDuctState,
      setMeasurements,
      setDuctDraftSegments,
      setDraftSegmentCurves,
    ]
  );

  const handleUpdateDuctVertexEvent = useCallback(
    (vertexIndex: number, patch: Partial<DuctVertexEvent>) => {
      const effW = getEffectiveElbowWidthMm({
        shape: ductDraftMeta.shape,
        widthMm:
          (Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined) ??
          smartDuctAnalysis?.suggestedSize.widthMm,
        diameterMm:
          (Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined) ??
          smartDuctAnalysis?.suggestedSize.diameterMm,
      });

      const resolvedPatch: Partial<DuctVertexEvent> = { ...patch };
      if (patch.arcRadiusMm !== undefined && patch.heelRadiusMm === undefined) {
        if (Number.isFinite(patch.arcRadiusMm) && patch.arcRadiusMm > 0) {
          resolvedPatch.arcRadiusMm = Math.round(patch.arcRadiusMm);
          resolvedPatch.heelRadiusMm = centerlineToHeelRadiusMm(resolvedPatch.arcRadiusMm, effW);
        } else {
          resolvedPatch.arcRadiusMm = undefined;
          resolvedPatch.heelRadiusMm = undefined;
        }
      } else if (patch.heelRadiusMm !== undefined && patch.arcRadiusMm === undefined) {
        if (Number.isFinite(patch.heelRadiusMm) && patch.heelRadiusMm > 0) {
          resolvedPatch.heelRadiusMm = Math.round(patch.heelRadiusMm);
          resolvedPatch.arcRadiusMm = heelToCenterlineRadiusMm(resolvedPatch.heelRadiusMm, effW);
        } else {
          resolvedPatch.heelRadiusMm = undefined;
          resolvedPatch.arcRadiusMm = undefined;
        }
      }

      // If an ELBOW_ARC radius changed, solve updated circular arc apex & total arc length live
      if (
        resolvedPatch.arcRadiusMm &&
        resolvedPatch.arcRadiusMm > 0 &&
        renderedPage &&
        currentCalibration
      ) {
        const mmPerH = getScaleFactorPerHeight(currentCalibration, 'mm');
        const aspect = renderedPage.width / Math.max(1, renderedPage.height);
        if (mmPerH && mmPerH > 0) {
          const targetRadiusIso = resolvedPatch.arcRadiusMm / mmPerH;
          if (editingDuctMeasurement) {
            const pts = editingDuctMeasurement.points;
            const prevCurves = editingDuctMeasurement.ductMeta?.segmentCurves ?? [];
            const existingCurve = findElbowArcCurveForVertex(
              prevCurves,
              vertexIndex,
              patch.segmentIndex
            );
            const segIdx = existingCurve?.segmentIndex ?? Math.max(0, vertexIndex - 1);
            if (segIdx >= 0 && segIdx + 1 < pts.length && existingCurve) {
              const newApex = solveArcApexFromRadius(
                pts[segIdx],
                pts[segIdx + 1],
                targetRadiusIso,
                aspect,
                existingCurve.apex ?? null
              );
              const sol = solveCircularArcFromThreePoints(
                pts[segIdx],
                newApex,
                pts[segIdx + 1],
                aspect
              );
              const nextDeg = !sol.isCollinear
                ? Math.round(sol.sweepDeg)
                : resolvedPatch.angleDeg ?? existingCurve.angleDeg ?? 90;
              if (!sol.isCollinear) {
                resolvedPatch.angleDeg = nextDeg;
              }
              resolvedPatch.arcLengthMm = computeElbowArcLengthMm(resolvedPatch.arcRadiusMm, nextDeg);
              resolvedPatch.heelArcLengthMm = computeElbowArcLengthMm(
                resolvedPatch.heelRadiusMm,
                nextDeg
              );
              setMeasurements((prev) =>
                prev.map((m) =>
                  m.id !== editingDuctMeasurement.id || !m.ductMeta
                    ? m
                    : {
                        ...m,
                        ductMeta: {
                          ...m.ductMeta,
                          segmentCurves: (m.ductMeta.segmentCurves ?? []).map((sc) =>
                            sc.segmentIndex === segIdx && sc.kind === 'ELBOW_ARC'
                              ? {
                                  ...sc,
                                  apex: newApex,
                                  arcRadiusMm: resolvedPatch.arcRadiusMm,
                                  heelRadiusMm: resolvedPatch.heelRadiusMm,
                                  arcLengthMm: resolvedPatch.arcLengthMm,
                                  heelArcLengthMm: resolvedPatch.heelArcLengthMm,
                                  angleDeg: nextDeg,
                                }
                              : sc
                          ),
                        },
                      }
                )
              );
            }
          } else {
            const pts = draftPoints;
            const existingCurve = findElbowArcCurveForVertex(
              draftSegmentCurves,
              vertexIndex,
              patch.segmentIndex
            );
            const segIdx = existingCurve?.segmentIndex ?? Math.max(0, vertexIndex - 1);
            if (segIdx >= 0 && segIdx + 1 < pts.length && existingCurve) {
              const newApex = solveArcApexFromRadius(
                pts[segIdx],
                pts[segIdx + 1],
                targetRadiusIso,
                aspect,
                existingCurve.apex ?? null
              );
              const sol = solveCircularArcFromThreePoints(
                pts[segIdx],
                newApex,
                pts[segIdx + 1],
                aspect
              );
              const nextDeg = !sol.isCollinear
                ? Math.round(sol.sweepDeg)
                : resolvedPatch.angleDeg ?? existingCurve.angleDeg ?? 90;
              if (!sol.isCollinear) {
                resolvedPatch.angleDeg = nextDeg;
              }
              resolvedPatch.arcLengthMm = computeElbowArcLengthMm(resolvedPatch.arcRadiusMm, nextDeg);
              resolvedPatch.heelArcLengthMm = computeElbowArcLengthMm(
                resolvedPatch.heelRadiusMm,
                nextDeg
              );
              setDraftSegmentCurves((prev) =>
                prev.map((sc) =>
                  sc.segmentIndex === segIdx && sc.kind === 'ELBOW_ARC'
                    ? {
                        ...sc,
                        apex: newApex,
                        arcRadiusMm: resolvedPatch.arcRadiusMm,
                        heelRadiusMm: resolvedPatch.heelRadiusMm,
                        arcLengthMm: resolvedPatch.arcLengthMm,
                        heelArcLengthMm: resolvedPatch.heelArcLengthMm,
                        angleDeg: nextDeg,
                      }
                    : sc
                )
              );
            }
          }
        }
      } else if (resolvedPatch.arcRadiusMm && resolvedPatch.arcRadiusMm > 0) {
        const refDeg = resolvedPatch.angleDeg ?? 90;
        resolvedPatch.arcLengthMm = computeElbowArcLengthMm(resolvedPatch.arcRadiusMm, refDeg);
        resolvedPatch.heelArcLengthMm = computeElbowArcLengthMm(
          resolvedPatch.heelRadiusMm,
          refDeg
        );
      }

      const nextOverrides = {
        ...ductVertexOverrides,
        [vertexIndex]: {
          ...(ductVertexOverrides[vertexIndex] ?? { fittingType: 'NONE' as DuctVertexFittingType }),
          ...resolvedPatch,
          vertexIndex,
        },
      };
      setDuctVertexOverrides(nextOverrides);

      // Sync mid-run REDUCER downstream dimensions into segmentCurves so double-wall SVG & GI area update immediately
      const touchesReducerDims =
        patch.endWidthMm !== undefined ||
        patch.endHeightMm !== undefined ||
        patch.endDiameterMm !== undefined ||
        patch.fittingType !== undefined;
      if (touchesReducerDims) {
        const mergedVertex = nextOverrides[vertexIndex];
        const segIdx = Math.max(0, vertexIndex - 1);
        const upsertReducerCurve = (prevCurves: DuctSegmentCurve[]): DuctSegmentCurve[] => {
          const filtered = prevCurves.filter(
            (sc) => !(sc.segmentIndex === segIdx && sc.kind === 'REDUCER')
          );
          if (
            mergedVertex?.fittingType === 'REDUCER' &&
            (mergedVertex.endWidthMm || mergedVertex.endHeightMm || mergedVertex.endDiameterMm)
          ) {
            return [
              ...filtered,
              {
                segmentIndex: segIdx,
                kind: 'REDUCER',
                endWidthMm: mergedVertex.endWidthMm,
                endHeightMm: mergedVertex.endHeightMm,
                endDiameterMm: mergedVertex.endDiameterMm,
              },
            ];
          }
          return filtered;
        };

        if (editingDuctMeasurement) {
          setMeasurements((prev) =>
            prev.map((m) =>
              m.id !== editingDuctMeasurement.id || !m.ductMeta
                ? m
                : {
                    ...m,
                    ductMeta: {
                      ...m.ductMeta,
                      segmentCurves: upsertReducerCurve(m.ductMeta.segmentCurves ?? []),
                    },
                  }
            )
          );
        } else {
          setDraftSegmentCurves((prev) => upsertReducerCurve(prev));
        }
      }
    },
    [
      ductDraftMeta.shape,
      ductDraftMeta.widthMm,
      ductDraftMeta.diameterMm,
      ductVertexOverrides,
      smartDuctAnalysis,
      renderedPage,
      currentCalibration,
      editingDuctMeasurement,
      draftPoints,
      draftSegmentCurves,
      setMeasurements,
      setDraftSegmentCurves,
      setDuctVertexOverrides,
    ]
  );

  const handleOpenEditDuctMeta = useCallback(
    (item: MeasurementItem, initialSegIdx: number | null = null) => {
      setEditingDuctMeasurementId(item.id);
      setPendingArcApex(null);
      setFocusedVertex(null);
      setFocusedDuctSegmentIndex(initialSegIdx);
      setAiReadingSegmentIndex(null);
      const dm = item.ductMeta;
      setDuctSystemManuallySet(Boolean(dm?.system));
      setDuctShapeManuallyLocked(true);
      setDuctDraftMeta({
        mainLineName: dm?.mainLineName ?? '',
        optionGroup: dm?.optionGroup ?? '',
        system: dm?.system ?? 'SUPPLY',
        shape: dm?.shape ?? 'RECTANGULAR',
        widthMm: dm?.widthMm ? String(dm.widthMm) : '',
        heightMm: dm?.heightMm ? String(dm.heightMm) : '',
        diameterMm: dm?.diameterMm ? String(dm.diameterMm) : '',
        elevationMm: dm?.elevationMm !== undefined ? String(dm.elevationMm) : '',
        elevationRef: dm?.elevationRef ?? 'CL',
        cfm: dm?.cfm !== undefined ? String(dm.cfm) : '',
        notes: dm?.notes ?? '',
        elbowRadiusMode: dm?.elbowRadiusMode ?? 'CENTERLINE',
        defaultElbowRadiusMm: dm?.defaultElbowRadiusMm ? String(dm.defaultElbowRadiusMm) : '',
        parentRunId: dm?.parentRunId,
        branchVertexIndex: dm?.branchVertexIndex,
        branchLabel: dm?.branchLabel,
      });
      const ovMap: Record<number, Partial<DuctVertexEvent>> = {};
      if (dm?.events) {
        for (const ev of dm.events) {
          ovMap[ev.vertexIndex] = ev;
        }
      }
      setDuctVertexOverrides(ovMap);
      setAiReadDuctError(null);
      setAiReadDuctSummary(null);
      setDuctHudSheetSignal((s) => s + 1);
    },
    [
      setEditingDuctMeasurementId,
      setPendingArcApex,
      setFocusedVertex,
      setFocusedDuctSegmentIndex,
      setAiReadingSegmentIndex,
      setDuctSystemManuallySet,
      setDuctShapeManuallyLocked,
      setDuctDraftMeta,
      setDuctVertexOverrides,
      setAiReadDuctError,
      setAiReadDuctSummary,
      setDuctHudSheetSignal,
    ]
  );

  const focusDuctSegmentForQuickEdit = useCallback(
    (
      segIdx: number,
      clientPt?: { x: number; y: number },
      itemToEdit?: MeasurementItem
    ) => {
      if (itemToEdit) {
        setSelectedId(itemToEdit.id);
        setIsScaleSelected(false);
        handleOpenEditDuctMeta(itemToEdit, segIdx);
      } else {
        setFocusedDuctSegmentIndex(segIdx);
      }
      setSegmentFocusScrollSignal((n) => n + 1);
      const pt = clientPt ?? {
        x: Math.round(viewportSize.width * 0.5),
        y: Math.round(viewportSize.height * 0.45),
      };
      setQuickEditSegPopover({
        segIdx,
        clientX: pt.x,
        clientY: pt.y,
      });
    },
    [
      handleOpenEditDuctMeta,
      viewportSize.width,
      viewportSize.height,
      setSelectedId,
      setIsScaleSelected,
      setFocusedDuctSegmentIndex,
      setSegmentFocusScrollSignal,
      setQuickEditSegPopover,
    ]
  );

  const handleReducerContinueNewSize = useCallback(() => {
    if (!renderedPage || activeDuctPoints.length < 2 || editingDuctMeasurement) return;
    const widthNum = Number(ductDraftMeta.widthMm);
    const heightNum = Number(ductDraftMeta.heightMm);
    const diaNum = Number(ductDraftMeta.diameterMm);
    const elevNum = Number(ductDraftMeta.elevationMm);
    const cfmNum = Number(ductDraftMeta.cfm);
    const defaultTargetNum = Number(ductDraftMeta.defaultElbowRadiusMm);

    const resolvedWidthMm =
      Number.isFinite(widthNum) && widthNum > 0
        ? widthNum
        : smartDuctAnalysis?.suggestedSize.widthMm;
    const resolvedHeightMm =
      Number.isFinite(heightNum) && heightNum > 0
        ? heightNum
        : smartDuctAnalysis?.suggestedSize.heightMm;
    const resolvedDiaMm =
      Number.isFinite(diaNum) && diaNum > 0
        ? diaNum
        : smartDuctAnalysis?.suggestedSize.diameterMm;
    const resolvedElevMm =
      ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(elevNum)
        ? elevNum
        : undefined;
    const resolvedCfm =
      ductDraftMeta.cfm.trim() !== '' && Number.isFinite(cfmNum) && cfmNum > 0
        ? Math.round(cfmNum)
        : undefined;

    const transition = buildReducerContinueTransition({
      points: activeDuctPoints,
      currentMeta: {
        mainLineName: ductDraftMeta.mainLineName.trim() || undefined,
        system: ductDraftMeta.system || smartDuctAnalysis?.suggestedSize.system || 'SUPPLY',
        shape: ductDraftMeta.shape || smartDuctAnalysis?.suggestedSize.shape || 'RECTANGULAR',
        widthMm: resolvedWidthMm,
        heightMm: resolvedHeightMm,
        diameterMm: resolvedDiaMm,
        elevationMm: resolvedElevMm,
        cfm: resolvedCfm,
        notes: ductDraftMeta.notes,
        elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
        defaultElbowRadiusMm:
          Number.isFinite(defaultTargetNum) && defaultTargetNum > 0
            ? Math.round(defaultTargetNum)
            : undefined,
        parentRunId: ductDraftMeta.parentRunId,
        branchVertexIndex: ductDraftMeta.branchVertexIndex,
        branchLabel: ductDraftMeta.branchLabel,
        segments: sanitizeDuctSegmentsList(
          ductDraftSegments,
          Math.max(0, activeDuctPoints.length - 1)
        ),
      },
      reducerEndMeta,
      existingEvents: mergedDuctEvents,
      segmentCurves: draftSegmentCurves,
    });
    if (!transition) return;

    const explicitOptionGroup = ductDraftMeta.optionGroup?.trim() || undefined;
    const upstreamMetaWithLine: DuctRunMetadata = {
      ...transition.upstreamMeta,
      lineNumber: getNextDuctLineNumber(currentPageMeasurements),
      ...(explicitOptionGroup ? { optionGroup: explicitOptionGroup } : {}),
    };

    const upstreamLabel = buildSmartDuctMeasurementLabel(
      upstreamMetaWithLine,
      language,
      smartDuctAnalysis?.netLengthMeters
    );

    commitPolylineDistance(activeDuctPoints, upstreamLabel, ductColor, upstreamMetaWithLine);

    const carriedNextDraftMeta: SmartDuctDraftMetaState = {
      ...transition.nextDraftMeta,
      optionGroup: explicitOptionGroup ?? '',
    };

    setActiveTool('DUCT');
    setDraftPoints([transition.nextStartPoint]);
    setDraftSegmentCurves([]);
    setDuctDraftSegments([]);
    setFocusedDuctSegmentIndex(null);
    setDuctVertexOverrides({});
    setDraftAttachedSymbols([]);
    setPendingArcApex(null);
    setDuctPlacementMode('STRAIGHT');
    setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
    setHoveredCadArc(null);
    setHoveredCadElbow(null);
    setAiReadDuctSummary(null);
    setAiReadDuctError(null);
    setDuctShapeManuallyLocked(true);
    setDuctDraftMeta(carriedNextDraftMeta);
    setActiveDuctZone(createActiveDuctZoneFromMeta(carriedNextDraftMeta));
    setReducerEndMeta({
      shape: undefined,
      widthMm: '',
      heightMm: '',
      diameterMm: '',
      reducerAlignment: 'MIDDLE',
      hasExplicitAlignment: false,
      eccentricSide: 'CENTER',
    });
    if (!transition.hasExplicitDownstreamSize) {
      setFocusDuctSizeSignal((n) => n + 1);
    }
    showToast(t.ductReducerContinuedNotice(transition.downstreamSizeLabel));
  }, [
    renderedPage,
    activeDuctPoints,
    currentPageMeasurements,
    editingDuctMeasurement,
    ductDraftMeta,
    ductDraftSegments,
    smartDuctAnalysis,
    reducerEndMeta,
    mergedDuctEvents,
    draftSegmentCurves,
    language,
    ductColor,
    commitPolylineDistance,
    showToast,
    t,
    setActiveTool,
    setDraftPoints,
    setDraftSegmentCurves,
    setDuctDraftSegments,
    setFocusedDuctSegmentIndex,
    setDuctVertexOverrides,
    setDraftAttachedSymbols,
    setPendingArcApex,
    setDuctPlacementMode,
    setFocusedVertex,
    setHoveredCadArc,
    setHoveredCadElbow,
    setAiReadDuctSummary,
    setAiReadDuctError,
    setDuctShapeManuallyLocked,
    setDuctDraftMeta,
    setActiveDuctZone,
    setReducerEndMeta,
    setFocusDuctSizeSignal,
  ]);

  const handleUpdateDuctMeasurement = useCallback(
    (id: string, payload: DuctMeasurementUpdatePayload) => {
      if (payload.pushUndo) {
        pushUndoSnapshot();
      }
      setMeasurements((prev) =>
        prev.map((m) =>
          m.id !== id
            ? m
            : {
                ...m,
                ...(payload.points ? { points: payload.points } : {}),
                ductMeta: payload.ductMeta,
                label: payload.label,
              }
        )
      );
      if (editingDuctMeasurement?.id === id && payload.ductMeta) {
        const dm = payload.ductMeta;
        setDuctDraftMeta((prev) => ({
          ...prev,
          mainLineName: dm.mainLineName ?? '',
          optionGroup: dm.optionGroup ?? '',
          system: dm.system,
          shape: dm.shape,
          widthMm: dm.widthMm ? String(dm.widthMm) : '',
          heightMm: dm.heightMm ? String(dm.heightMm) : '',
          diameterMm: dm.diameterMm ? String(dm.diameterMm) : '',
          elevationMm: dm.elevationMm !== undefined ? String(dm.elevationMm) : '',
          cfm: dm.cfm !== undefined ? String(dm.cfm) : '',
          notes: dm.notes ?? '',
        }));
        const ovMap: Record<number, Partial<DuctVertexEvent>> = {};
        for (const ev of dm.events ?? []) {
          ovMap[ev.vertexIndex] = ev;
        }
        setDuctVertexOverrides(ovMap);
      }
    },
    [
      editingDuctMeasurement?.id,
      pushUndoSnapshot,
      setMeasurements,
      setDuctDraftMeta,
      setDuctVertexOverrides,
    ]
  );

  const handleUndoLastDuctPoint = useCallback(() => {
    const undone = undoLastDuctDraftPointState({
      draftPoints,
      draftSegmentCurves,
      ductDraftSegments,
      ductDraftMeta,
      ductVertexOverrides,
      pendingArcApex,
    });
    if (!undone.changed) return;
    if (undone.handledPendingArcApex) {
      setPendingArcApex(null);
      return;
    }
    setDraftPoints(undone.nextPoints);
    setDraftSegmentCurves(undone.nextCurves);
    setDuctDraftSegments(undone.nextSegs);
    setActiveDuctZone(undone.nextZone);
    setDuctVertexOverrides(undone.nextOverrides);
  }, [
    draftPoints,
    draftSegmentCurves,
    ductDraftSegments,
    ductDraftMeta,
    ductVertexOverrides,
    pendingArcApex,
    setPendingArcApex,
    setDraftPoints,
    setDraftSegmentCurves,
    setDuctDraftSegments,
    setActiveDuctZone,
    setDuctVertexOverrides,
  ]);

  return {
    computeDuctSegmentLengthsMeters,
    notifyAutoPromotedTransitions,
    applyReconciledDuctState,
    handleUpdateDuctSegmentSpec,
    handleChangeDuctSegmentKind,
    handleUpdateDuctVertexEvent,
    handleOpenEditDuctMeta,
    focusDuctSegmentForQuickEdit,
    handleReducerContinueNewSize,
    handleUpdateDuctMeasurement,
    handleUndoLastDuctPoint,
  };
}
