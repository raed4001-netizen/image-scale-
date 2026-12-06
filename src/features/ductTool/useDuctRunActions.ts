import React, { useCallback, useMemo } from 'react';
import type {
  AppLanguage,
  CadLayerInfo,
  CadTextAnnotation,
  DuctAttachedSymbol,
  DuctCorridorBoundary,
  DuctElevationRef,
  DuctFittingGroupRow,
  DuctLayerSizeGroupRow,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctVertexFittingType,
  DuctWallMode,
  GiantDuctTraceResult,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  RenderedPage,
  SmartDetectedHvacSymbol,
  SmartDuctAiAssistResponse,
  SymbolMatchResult,
  ToolMode,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import type {
  ReducerEndMetaState,
  SmartDuctDraftMetaState,
} from '../../components/SmartDuctRunHud';
import type { DwgScene } from '../../utils/dwgEngine';
import { renderDwgSceneToCanvas } from '../../utils/dwgEngine';
import type { LoadedDocument } from '../../utils/pdfEngine';
import {
  computeViewportNormBounds,
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from '../../utils/geometry';
import {
  analyzeDuctDraftPath,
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
  classifyHvacLayerSystem,
  extractVectorSegmentsFromGpuBuffers,
  isDuctOrFlexLayer,
} from '../../utils/hvacDuctTakeoff';
import {
  findMatchingSymbolsAcrossDrawing,
  scanBulkDuctPolylinesAndCenterlines,
} from '../../utils/hvacFittingsAndSizesEngine';
import { buildBranchForkDraft } from '../../utils/hvacBranchTreeEngine';
import { traceDuctZoneNetwork } from '../../utils/hvacZoneNetworkEngine';
import {
  ActiveDuctZoneState,
  AutoPromotedTransitionInfo,
  buildSegmentSpecFromActiveZone,
  createActiveDuctZoneFromMeta,
  hasZoneSizeChanged,
  propagateMainDuctSizeToSegments,
  reconcileDuctRunTransitions,
  ReconcileTriggerKind,
  resolveInLineReducerSegmentTransition,
  shouldPreferPreviousBridgeReducerOverCurrentSegment,
} from '../../utils/ductSnapAndReducer';
import { sanitizeDuctSegmentsList } from '../../utils/ductMainLineSegments';
import { getNextDuctLineNumber } from '../../utils/ductOrderGroups';
import {
  findNearbySymbolsForDuctPath,
  mergeAiSmartScanIntoViewport,
  traceLineWithConnectedBranches,
} from '../../utils/smartDuctViewportEngine';
import type { FocusedVertexTarget } from './useDuctToolState';
import type { SmartScanAiOverlayState } from './useDuctViewportScanners';
import {
  resolveFirstClickDuctAutoFill,
  shouldSuppressStopBoundaryForArc,
} from './ductAimingHelpers';

export interface UseDuctRunActionsParams {
  projectId: string;
  currentPageIndex: number;
  doc: LoadedDocument | null;
  renderedPage: RenderedPage | null;
  activeDwgScene: DwgScene | undefined;
  dwgLayers: CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  cadTextAnnotationsList: CadTextAnnotation[];
  hiddenLayerIndices: ReadonlySet<number>;
  currentCalibration: PageCalibration | undefined;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  preferredStrokeWidth: number;
  ductColor: string;
  cadDarkMode: boolean;
  cadLineWeight: number;
  pan: { x: number; y: number };
  zoom: number;
  viewportSize: { width: number; height: number };
  hoverNorm: NormalizedPoint | null;
  currentPageMeasurements: MeasurementItem[];
  editingDuctMeasurement: MeasurementItem | null;
  activeDuctPoints: NormalizedPoint[];
  activeDuctSegments: DuctSegmentSpec[];
  draftPoints: NormalizedPoint[];
  draftSegmentCurves: DuctSegmentCurve[];
  ductDraftSegments: DuctSegmentSpec[];
  draftAttachedSymbols: DuctAttachedSymbol[];
  ductDraftMeta: SmartDuctDraftMetaState;
  reducerEndMeta: ReducerEndMetaState;
  ductPlacementMode: DuctPlacementMode;
  pendingArcApex: NormalizedPoint | null;
  activeDuctZone: ActiveDuctZoneState;
  autoReducerOnDuctZoneChange: boolean;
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
  ductShapeManuallyLocked: boolean;
  ductSystemManuallySet?: boolean;
  ductStopAtCrossLines: boolean;
  isSmartAiScanning: boolean;
  mergedSmartSymbols: SmartDetectedHvacSymbol[];
  liveDuctLineInfoRef: React.MutableRefObject<DuctLineInfoSnapshot | null>;
  getLayerLabel: (layerIndex?: number) => string;
  getFastRecognitionPool: (probe: NormalizedPoint) => PdfVectorSegment[];
  applyDuctLineInfoToDraft: (
    info: DuctLineInfoSnapshot,
    options?: { forceIfDetected?: boolean }
  ) => void;
  computeDuctSegmentLengthsMeters: (pts: NormalizedPoint[]) => number[] | undefined;
  notifyAutoPromotedTransitions: (promoted: AutoPromotedTransitionInfo[]) => void;
  pushUndoSnapshot: () => void;
  commitPolylineDistance: (
    points: NormalizedPoint[],
    label: string,
    color: string,
    ductMeta?: DuctRunMetadata
  ) => string | null | undefined;
  showToast: (
    msg: string,
    action?: { label: string; layerIndex: number } | null
  ) => void;
  setMeasurements: React.Dispatch<React.SetStateAction<MeasurementItem[]>>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolMode>>;
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  setDraftSegmentCurves: React.Dispatch<React.SetStateAction<DuctSegmentCurve[]>>;
  setDuctDraftSegments: React.Dispatch<React.SetStateAction<DuctSegmentSpec[]>>;
  setDuctVertexOverrides: React.Dispatch<
    React.SetStateAction<Record<number, Partial<DuctVertexEvent>>>
  >;
  setFocusedVertex: React.Dispatch<React.SetStateAction<FocusedVertexTarget | null>>;
  setPendingArcApex: React.Dispatch<React.SetStateAction<NormalizedPoint | null>>;
  setDuctPlacementMode: React.Dispatch<React.SetStateAction<DuctPlacementMode>>;
  setActiveDuctZone: React.Dispatch<React.SetStateAction<ActiveDuctZoneState>>;
  setReducerEndMeta: React.Dispatch<React.SetStateAction<ReducerEndMetaState>>;
  setDuctDraftMeta: React.Dispatch<React.SetStateAction<SmartDuctDraftMetaState>>;
  setEditingDuctMeasurementId: React.Dispatch<React.SetStateAction<string | null>>;
  setFocusedDuctSegmentIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setAiReadingSegmentIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setDraftAttachedSymbols: React.Dispatch<React.SetStateAction<DuctAttachedSymbol[]>>;
  setHoveredCadArc: React.Dispatch<
    React.SetStateAction<{ hit: CadArcElbowHit; label: string } | null>
  >;
  setHoveredCadElbow: React.Dispatch<
    React.SetStateAction<{ hit: CadViewportElbowHighlight; label: string } | null>
  >;
  setAiReadDuctSummary: React.Dispatch<React.SetStateAction<string | null>>;
  setAiReadDuctError: React.Dispatch<React.SetStateAction<string | null>>;
  setIsDuctBoxScanMode: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctMarqueePurpose: React.Dispatch<React.SetStateAction<'SCAN' | 'ZONE_NETWORK'>>;
  setLatestScanLayerSizeGroups: React.Dispatch<React.SetStateAction<DuctLayerSizeGroupRow[]>>;
  setLatestScanSummaryText: React.Dispatch<React.SetStateAction<string | null>>;
  setIsDuctOrderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSymbolMatchResult: React.Dispatch<React.SetStateAction<SymbolMatchResult | null>>;
  setHighlightedFittingGroup: React.Dispatch<React.SetStateAction<DuctFittingGroupRow | null>>;
  setIsSmartAiScanning: React.Dispatch<React.SetStateAction<boolean>>;
  setSmartScanAiOverlay: React.Dispatch<React.SetStateAction<SmartScanAiOverlayState | null>>;
}

export function useDuctRunActions({
  projectId,
  currentPageIndex,
  doc,
  renderedPage,
  activeDwgScene,
  dwgLayers,
  layerRoles,
  cadTextAnnotationsList,
  hiddenLayerIndices,
  currentCalibration,
  displayUnit,
  language,
  preferredStrokeWidth,
  ductColor,
  cadDarkMode,
  cadLineWeight,
  pan,
  zoom,
  viewportSize,
  hoverNorm,
  currentPageMeasurements,
  editingDuctMeasurement,
  activeDuctPoints,
  activeDuctSegments,
  draftPoints,
  draftSegmentCurves,
  ductDraftSegments,
  draftAttachedSymbols,
  ductDraftMeta,
  reducerEndMeta,
  ductPlacementMode,
  pendingArcApex,
  activeDuctZone,
  autoReducerOnDuctZoneChange,
  ductVertexOverrides,
  smartDuctAnalysis,
  mergedDuctEvents,
  ductMainFallbackMeta,
  ductShapeManuallyLocked,
  ductSystemManuallySet = false,
  ductStopAtCrossLines,
  isSmartAiScanning,
  mergedSmartSymbols,
  liveDuctLineInfoRef,
  getLayerLabel,
  getFastRecognitionPool,
  applyDuctLineInfoToDraft,
  computeDuctSegmentLengthsMeters,
  notifyAutoPromotedTransitions,
  pushUndoSnapshot,
  commitPolylineDistance,
  showToast,
  setMeasurements,
  setSelectedId,
  setActiveTool,
  setDraftPoints,
  setDraftSegmentCurves,
  setDuctDraftSegments,
  setDuctVertexOverrides,
  setFocusedVertex,
  setPendingArcApex,
  setDuctPlacementMode,
  setActiveDuctZone,
  setReducerEndMeta,
  setDuctDraftMeta,
  setEditingDuctMeasurementId,
  setFocusedDuctSegmentIndex,
  setAiReadingSegmentIndex,
  setDraftAttachedSymbols,
  setHoveredCadArc,
  setHoveredCadElbow,
  setAiReadDuctSummary,
  setAiReadDuctError,
  setIsDuctBoxScanMode,
  setDuctMarqueePurpose,
  setLatestScanLayerSizeGroups,
  setLatestScanSummaryText,
  setIsDuctOrderOpen,
  setSymbolMatchResult,
  setHighlightedFittingGroup,
  setIsSmartAiScanning,
  setSmartScanAiOverlay,
}: UseDuctRunActionsParams) {
  const t = TRANSLATIONS[language];

  const placeDuctPointWithMode = useCallback(
    (
      pt: NormalizedPoint,
      arcHit: CadArcElbowHit | null,
      centerlineWidthIso?: number,
      rawStopBoundary?: DuctCorridorBoundary | null
    ) => {
      if (!renderedPage) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const prevLen = draftPoints.length;
      const stopBoundary = shouldSuppressStopBoundaryForArc(arcHit, rawStopBoundary);

      // Synchronously resolve first-click CAD autofill & double-wall width before reading meta/zone
      let effectiveDraftMeta = ductDraftMeta;
      let effectiveZone = activeDuctZone;
      let resolvedInferredWidthMm: number | undefined = arcHit?.inferredWidthMm;

      if (prevLen === 0) {
        const autoFill = resolveFirstClickDuctAutoFill({
          prevDraftMeta: ductDraftMeta,
          prevZone: activeDuctZone,
          liveInfo: liveDuctLineInfoRef.current,
          centerlineWidthIso,
          arcHit,
          currentCalibration,
          ductSystemManuallySet,
          ductShapeManuallyLocked,
        });
        effectiveDraftMeta = autoFill.nextDraftMeta;
        effectiveZone = autoFill.nextZone;
        resolvedInferredWidthMm = autoFill.resolvedInferredWidthMm;
        if (autoFill.metaChanged) {
          setDuctDraftMeta(autoFill.nextDraftMeta);
          setActiveDuctZone(autoFill.nextZone);
        }
      } else {
        const effectiveCenterlineWidthIso =
          centerlineWidthIso && centerlineWidthIso > 0
            ? centerlineWidthIso
            : arcHit?.inferredWidthIso;
        if (
          effectiveCenterlineWidthIso &&
          effectiveCenterlineWidthIso > 0 &&
          !effectiveDraftMeta.widthMm &&
          effectiveDraftMeta.sizeTagSource !== 'MANUAL' &&
          currentCalibration
        ) {
          const mmPerH = getScaleFactorPerHeight(currentCalibration, 'mm');
          if (mmPerH && mmPerH > 0) {
            const estW =
              arcHit?.inferredWidthMm ??
              Math.round((effectiveCenterlineWidthIso * mmPerH) / 25) * 25;
            if (estW >= 100 && estW <= 3000) {
              resolvedInferredWidthMm = estW;
              effectiveDraftMeta = {
                ...effectiveDraftMeta,
                widthMm: String(estW),
                sizeTagSource: 'AUTO_WALL_WIDTH',
              };
              setDuctDraftMeta((prev) =>
                prev.widthMm || prev.sizeTagSource === 'MANUAL'
                  ? prev
                  : { ...prev, widthMm: String(estW), sizeTagSource: 'AUTO_WALL_WIDTH' }
              );
            }
          }
        }
      }

      const effWNum = Number(effectiveDraftMeta.widthMm);
      const effHNum = Number(effectiveDraftMeta.heightMm);
      const effDNum = Number(effectiveDraftMeta.diameterMm);
      const effElNum = Number(effectiveDraftMeta.elevationMm);
      const effCfmNum = Number(effectiveDraftMeta.cfm);
      const effectiveFallbackMeta = {
        shape: effectiveDraftMeta.shape,
        widthMm:
          (Number.isFinite(effWNum) && effWNum > 0 ? Math.round(effWNum) : undefined) ??
          ductMainFallbackMeta.widthMm,
        heightMm:
          (Number.isFinite(effHNum) && effHNum > 0 ? Math.round(effHNum) : undefined) ??
          ductMainFallbackMeta.heightMm,
        diameterMm:
          (Number.isFinite(effDNum) && effDNum > 0 ? Math.round(effDNum) : undefined) ??
          ductMainFallbackMeta.diameterMm,
        elevationMm:
          effectiveDraftMeta.elevationMm.trim() !== '' && Number.isFinite(effElNum)
            ? Math.round(effElNum)
            : ductMainFallbackMeta.elevationMm,
        elevationRef: effectiveDraftMeta.elevationRef ?? ductMainFallbackMeta.elevationRef,
        cfm:
          Number.isFinite(effCfmNum) && effCfmNum > 0
            ? Math.round(effCfmNum)
            : ductMainFallbackMeta.cfm,
      };

      const effWidthMm = getEffectiveElbowWidthMm({
        shape: effectiveDraftMeta.shape,
        widthMm:
          Number(effectiveDraftMeta.widthMm) > 0
            ? Number(effectiveDraftMeta.widthMm)
            : resolvedInferredWidthMm,
        diameterMm:
          Number(effectiveDraftMeta.diameterMm) > 0
            ? Number(effectiveDraftMeta.diameterMm)
            : undefined,
      });

      const defaultTargetInput = Number(effectiveDraftMeta.defaultElbowRadiusMm);
      const hasLockedRadius = Number.isFinite(defaultTargetInput) && defaultTargetInput > 0;
      const lockedClRadiusMm = hasLockedRadius
        ? effectiveDraftMeta.elbowRadiusMode === 'HEEL'
          ? heelToCenterlineRadiusMm(defaultTargetInput, effWidthMm)
          : Math.round(defaultTargetInput)
        : undefined;
      const lockedHeelRadiusMm = hasLockedRadius
        ? effectiveDraftMeta.elbowRadiusMode === 'HEEL'
          ? Math.round(defaultTargetInput)
          : centerlineToHeelRadiusMm(defaultTargetInput, effWidthMm)
        : undefined;

      // Capture full curved elbow arc on first click when clicking directly onto a CAD ARC elbow
      if (prevLen === 0) {
        if (
          arcHit &&
          !pendingArcApex &&
          (ductPlacementMode === 'ELBOW_ARC' || ductPlacementMode === 'STRAIGHT') &&
          arcHit.arcSamples.length >= 2
        ) {
          const mmPerH = currentCalibration
            ? getScaleFactorPerHeight(currentCalibration, 'mm')
            : null;
          let resolvedApex = arcHit.snapPoint;
          let rMm = lockedClRadiusMm ?? (arcHit.radiusMm && arcHit.radiusMm > 0 ? arcHit.radiusMm : undefined);
          let hMm =
            lockedHeelRadiusMm ??
            (arcHit.heelRadiusMm && arcHit.heelRadiusMm > 0
              ? arcHit.heelRadiusMm
              : rMm && effWidthMm
                ? centerlineToHeelRadiusMm(rMm, effWidthMm)
                : undefined);
          let sweepDeg = Math.round(arcHit.sweepDeg);

          if (lockedClRadiusMm && mmPerH && mmPerH > 0) {
            resolvedApex = solveArcApexFromRadius(
              arcHit.startPoint,
              arcHit.endPoint,
              lockedClRadiusMm / mmPerH,
              aspect,
              arcHit.snapPoint
            );
            const sol = solveCircularArcFromThreePoints(
              arcHit.startPoint,
              resolvedApex,
              arcHit.endPoint,
              aspect
            );
            if (!sol.isCollinear) sweepDeg = Math.round(sol.sweepDeg);
            rMm = lockedClRadiusMm;
            hMm = lockedHeelRadiusMm;
          }

          const arcLenMm =
            arcHit.arcLengthMm && !lockedClRadiusMm
              ? arcHit.arcLengthMm
              : computeElbowArcLengthMm(rMm, sweepDeg);
          const heelArcLenMm =
            arcHit.heelArcLengthMm && !lockedClRadiusMm
              ? arcHit.heelArcLengthMm
              : computeElbowArcLengthMm(hMm, sweepDeg);

          setDraftPoints([arcHit.startPoint, arcHit.endPoint]);
          setDraftSegmentCurves([
            {
              segmentIndex: 0,
              kind: 'ELBOW_ARC',
              apex: resolvedApex,
              arcRadiusMm: rMm,
              heelRadiusMm: hMm,
              arcLengthMm: arcLenMm,
              heelArcLengthMm: heelArcLenMm,
              angleDeg: sweepDeg,
            },
          ]);
          const firstSegSpec = buildSegmentSpecFromActiveZone(
            0,
            effectiveZone,
            effectiveFallbackMeta
          );
          if (firstSegSpec) {
            setDuctDraftSegments([firstSegSpec]);
          }
          setActiveDuctZone((prev) => (prev.name ? { ...prev, name: '' } : prev));
          setDuctVertexOverrides((prev) => ({
            ...prev,
            1: {
              vertexIndex: 1,
              segmentIndex: 0,
              fittingType: 'ELBOW_ARC',
              angleDeg: sweepDeg,
              arcRadiusMm: rMm,
              heelRadiusMm: hMm,
              arcLengthMm: arcLenMm,
              heelArcLengthMm: heelArcLenMm,
              detectedFromCad: !hasLockedRadius,
            },
          }));
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: 1 });
          showToast(t.ductArcSnappedNotice);
          return;
        }
        setDraftPoints([pt]);
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
        return;
      }

      const prevPt = draftPoints[prevLen - 1];

      // Path A: 1-tap snap directly onto a CAD ARC elbow
      if (
        (ductPlacementMode === 'ELBOW_ARC' || ductPlacementMode === 'STRAIGHT') &&
        arcHit &&
        !pendingArcApex &&
        arcHit.arcSamples.length >= 2
      ) {
        const s0 = arcHit.arcSamples[0];
        const sLast = arcHit.arcSamples[arcHit.arcSamples.length - 1];
        const d0 = Math.hypot((s0.x - prevPt.x) * aspect, s0.y - prevPt.y);
        const dLast = Math.hypot((sLast.x - prevPt.x) * aspect, sLast.y - prevPt.y);
        const nearEnd = d0 <= dLast ? s0 : sLast;
        const farEnd = d0 <= dLast ? sLast : s0;
        const needBridgeToArcStart = Math.min(d0, dLast) > 0.015;

        const nextCurveSegIdx = needBridgeToArcStart ? prevLen : prevLen - 1;
        const nextVertexEventIdx = needBridgeToArcStart ? prevLen + 1 : prevLen;
        const segStartPt = needBridgeToArcStart ? nearEnd : prevPt;
        const mmPerH = currentCalibration
          ? getScaleFactorPerHeight(currentCalibration, 'mm')
          : null;
        let resolvedApex = arcHit.snapPoint;
        let finalRadiusMm =
          arcHit.radiusMm && arcHit.radiusMm > 0 ? arcHit.radiusMm : undefined;
        let finalHeelMm =
          arcHit.heelRadiusMm && arcHit.heelRadiusMm > 0
            ? arcHit.heelRadiusMm
            : finalRadiusMm && effWidthMm
              ? centerlineToHeelRadiusMm(finalRadiusMm, effWidthMm)
              : undefined;
        let finalSweepDeg = Math.round(arcHit.sweepDeg);

        if (lockedClRadiusMm && mmPerH && mmPerH > 0) {
          resolvedApex = solveArcApexFromRadius(
            segStartPt,
            farEnd,
            lockedClRadiusMm / mmPerH,
            aspect,
            arcHit.snapPoint
          );
          const sol = solveCircularArcFromThreePoints(segStartPt, resolvedApex, farEnd, aspect);
          if (!sol.isCollinear) finalSweepDeg = Math.round(sol.sweepDeg);
          finalRadiusMm = lockedClRadiusMm;
          finalHeelMm = lockedHeelRadiusMm;
        }

        const arcLenMm = computeElbowArcLengthMm(finalRadiusMm, finalSweepDeg) ?? arcHit.arcLengthMm;
        const heelArcLenMm =
          computeElbowArcLengthMm(finalHeelMm, finalSweepDeg) ?? arcHit.heelArcLengthMm;

        setDraftSegmentCurves((prev) => [
          ...prev.filter((c) => c.segmentIndex !== nextCurveSegIdx),
          {
            segmentIndex: nextCurveSegIdx,
            kind: 'ELBOW_ARC',
            apex: resolvedApex,
            arcRadiusMm: finalRadiusMm,
            heelRadiusMm: finalHeelMm,
            arcLengthMm: arcLenMm,
            heelArcLengthMm: heelArcLenMm,
            angleDeg: finalSweepDeg,
          },
        ]);
        const arcZoneSpec = buildSegmentSpecFromActiveZone(
          nextCurveSegIdx,
          activeDuctZone,
          ductMainFallbackMeta
        );
        const bridgeZoneSpec = needBridgeToArcStart
          ? buildSegmentSpecFromActiveZone(prevLen - 1, activeDuctZone, ductMainFallbackMeta)
          : null;
        if (arcZoneSpec || bridgeZoneSpec) {
          setDuctDraftSegments((prev) => {
            const next = [...prev];
            if (bridgeZoneSpec) {
              const bIdx = next.findIndex((s) => s.segmentIndex === bridgeZoneSpec.segmentIndex);
              if (bIdx >= 0) next[bIdx] = bridgeZoneSpec;
              else next.push(bridgeZoneSpec);
            }
            if (arcZoneSpec) {
              const aIdx = next.findIndex((s) => s.segmentIndex === arcZoneSpec.segmentIndex);
              if (aIdx >= 0) next[aIdx] = arcZoneSpec;
              else next.push(arcZoneSpec);
            }
            return sanitizeDuctSegmentsList(next);
          });
        }
        setActiveDuctZone((prev) => (prev.name ? { ...prev, name: '' } : prev));
        setDuctVertexOverrides((prev) => ({
          ...prev,
          [nextVertexEventIdx]: {
            vertexIndex: nextVertexEventIdx,
            segmentIndex: nextCurveSegIdx,
            fittingType: 'ELBOW_ARC',
            angleDeg: finalSweepDeg,
            arcRadiusMm: finalRadiusMm,
            heelRadiusMm: finalHeelMm,
            arcLengthMm: arcLenMm,
            heelArcLengthMm: heelArcLenMm,
            detectedFromCad: !hasLockedRadius,
          },
        }));
        setDraftPoints((prev) =>
          needBridgeToArcStart ? [...prev, nearEnd, farEnd] : [...prev, farEnd]
        );
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: nextVertexEventIdx });
        setPendingArcApex(null);
        showToast(t.ductArcSnappedNotice);
        return;
      }

      if (ductPlacementMode === 'ELBOW_ARC') {
        // Path B: 3-point curve capture
        if (!pendingArcApex) {
          setPendingArcApex(pt);
          return;
        }
        const mmPerH = currentCalibration
          ? getScaleFactorPerHeight(currentCalibration, 'mm')
          : null;
        let resolvedApex = pendingArcApex;
        if (lockedClRadiusMm && mmPerH && mmPerH > 0) {
          resolvedApex = solveArcApexFromRadius(
            prevPt,
            pt,
            lockedClRadiusMm / mmPerH,
            aspect,
            pendingArcApex
          );
        }
        const sol = solveCircularArcFromThreePoints(prevPt, resolvedApex, pt, aspect);
        const arcRadiusMm =
          lockedClRadiusMm ??
          (!sol.isCollinear && mmPerH && mmPerH > 0 && sol.radiusIso > 0
            ? Math.round(sol.radiusIso * mmPerH)
            : undefined);
        const heelRadiusMm =
          lockedHeelRadiusMm ??
          (arcRadiusMm && effWidthMm ? centerlineToHeelRadiusMm(arcRadiusMm, effWidthMm) : undefined);
        const arcSweepDeg = !sol.isCollinear ? Math.round(sol.sweepDeg) : 90;
        const arcLenMm =
          (!sol.isCollinear && mmPerH && mmPerH > 0
            ? Math.round(sol.arcLengthIso * mmPerH)
            : undefined) ?? computeElbowArcLengthMm(arcRadiusMm, arcSweepDeg);
        const heelArcLenMm = computeElbowArcLengthMm(heelRadiusMm, arcSweepDeg);
        const segIdx = prevLen - 1;
        setDraftSegmentCurves((prev) => [
          ...prev.filter((c) => c.segmentIndex !== segIdx),
          {
            segmentIndex: segIdx,
            kind: 'ELBOW_ARC',
            apex: resolvedApex,
            arcRadiusMm,
            heelRadiusMm,
            arcLengthMm: arcLenMm,
            heelArcLengthMm: heelArcLenMm,
            angleDeg: arcSweepDeg,
          },
        ]);
        const elbowZoneSpec = buildSegmentSpecFromActiveZone(
          segIdx,
          activeDuctZone,
          ductMainFallbackMeta
        );
        if (elbowZoneSpec) {
          setDuctDraftSegments((prev) =>
            sanitizeDuctSegmentsList([...prev.filter((s) => s.segmentIndex !== segIdx), elbowZoneSpec])
          );
        }
        setActiveDuctZone((prev) => (prev.name ? { ...prev, name: '' } : prev));
        setDuctVertexOverrides((prev) => ({
          ...prev,
          [prevLen]: {
            vertexIndex: prevLen,
            segmentIndex: segIdx,
            fittingType: 'ELBOW_ARC',
            angleDeg: arcSweepDeg,
            arcRadiusMm,
            heelRadiusMm,
            arcLengthMm: arcLenMm,
            heelArcLengthMm: heelArcLenMm,
            detectedFromCad: false,
          },
        }));
        setDraftPoints((prev) => [...prev, pt]);
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: prevLen });
        setPendingArcApex(null);
        return;
      }

      const prevSegIdx = prevLen - 2;
      const prevSegSpec =
        prevSegIdx >= 0
          ? ductDraftSegments.find((s) => s.segmentIndex === prevSegIdx)
          : undefined;
      const prevWasReducer =
        prevSegIdx >= 0 &&
        (draftSegmentCurves.some((c) => c.segmentIndex === prevSegIdx && c.kind === 'REDUCER') ||
          ductVertexOverrides[prevLen - 1]?.fittingType === 'REDUCER');
      const prevSegLengthM =
        prevSegIdx >= 0 && currentCalibration
          ? (() => {
              const mmPerH = getScaleFactorPerHeight(currentCalibration, 'mm');
              if (!mmPerH || mmPerH <= 0) return undefined;
              return (
                (isotropicDistance(draftPoints[prevSegIdx], draftPoints[prevSegIdx + 1], aspect) *
                  mmPerH) /
                1000
              );
            })()
          : undefined;
      const prevWasOffset =
        prevSegIdx >= 0 &&
        (draftSegmentCurves.some((c) => c.segmentIndex === prevSegIdx && c.kind === 'OFFSET') ||
          ductVertexOverrides[prevLen - 1]?.fittingType === 'OFFSET');
      const prevWasElbowArc =
        prevSegIdx >= 0 &&
        (draftSegmentCurves.some((c) => c.segmentIndex === prevSegIdx && c.kind === 'ELBOW_ARC') ||
          ductVertexOverrides[prevLen - 1]?.fittingType === 'ELBOW_ARC');
      const prevSegLengthIso =
        prevSegIdx >= 0
          ? isotropicDistance(draftPoints[prevSegIdx], draftPoints[prevSegIdx + 1], aspect)
          : 0;
      const prevPrevSegLengthIso =
        prevLen >= 3
          ? isotropicDistance(draftPoints[prevLen - 3], draftPoints[prevLen - 2], aspect)
          : 0;
      const currentSegLengthIso =
        prevLen >= 1 ? isotropicDistance(draftPoints[prevLen - 1], pt, aspect) : 0;
      const isPrevShortBridgeSpan = shouldPreferPreviousBridgeReducerOverCurrentSegment({
        pointCount: prevLen,
        prevSegLengthMeters: prevSegLengthM,
        prevSegLengthIso,
        prevPrevSegLengthIso,
        currentSegLengthIso,
        prevWasReducer,
        prevWasOffset,
        prevWasElbowArc,
        prevSegManualStraightLock: Boolean(prevSegSpec?.manualStraightLock),
      });
      const shouldAutoReducer =
        ductPlacementMode === 'STRAIGHT' &&
        prevLen >= 2 &&
        autoReducerOnDuctZoneChange &&
        !prevWasReducer &&
        !isPrevShortBridgeSpan &&
        hasZoneSizeChanged(prevSegSpec, activeDuctZone, ductMainFallbackMeta);

      if (ductPlacementMode === 'REDUCER' || shouldAutoReducer) {
        const segIdx = prevLen - 1;
        const transition = resolveInLineReducerSegmentTransition({
          segmentIndex: segIdx,
          endVertexIndex: prevLen,
          currentZone: activeDuctZone,
          prevSegmentSpec: prevSegSpec,
          reducerEndMeta: ductPlacementMode === 'REDUCER' ? reducerEndMeta : undefined,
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
        setReducerEndMeta({
          shape: undefined,
          widthMm: '',
          heightMm: '',
          diameterMm: '',
          reducerAlignment: 'MIDDLE',
          hasExplicitAlignment: false,
          eccentricSide: 'CENTER',
        });
        showToast(t.ductReducerRecordedHint);
        return;
      }

      if (ductPlacementMode === 'OFFSET') {
        const segIdx = prevLen - 1;
        const mmPerH = currentCalibration
          ? getScaleFactorPerHeight(currentCalibration, 'mm')
          : null;
        const jogIso = Math.min(Math.abs(pt.x - prevPt.x) * aspect, Math.abs(pt.y - prevPt.y));
        const depthMm =
          mmPerH && mmPerH > 0 && jogIso > 1e-4
            ? Math.round((jogIso * mmPerH) / 10) * 10
            : undefined;
        setDraftSegmentCurves((prev) => [
          ...prev.filter((c) => c.segmentIndex !== segIdx),
          {
            segmentIndex: segIdx,
            kind: 'OFFSET',
            offsetElbowAngleDeg: 45,
            angleDeg: 45,
            ...(depthMm && depthMm >= 40 ? { offsetDepthMm: depthMm } : {}),
          },
        ]);
        const offsetZoneSpec = buildSegmentSpecFromActiveZone(
          segIdx,
          activeDuctZone,
          ductMainFallbackMeta
        );
        if (offsetZoneSpec) {
          setDuctDraftSegments((prev) =>
            sanitizeDuctSegmentsList([
              ...prev.filter((s) => s.segmentIndex !== segIdx),
              offsetZoneSpec,
            ])
          );
        }
        setActiveDuctZone((prev) => (prev.name ? { ...prev, name: '' } : prev));
        setDuctVertexOverrides((prev) => ({
          ...prev,
          [prevLen]: {
            vertexIndex: prevLen,
            segmentIndex: segIdx,
            fittingType: 'OFFSET',
            angleDeg: 45,
            offsetDepthMm: depthMm && depthMm >= 40 ? depthMm : undefined,
            detectedFromCad: false,
          },
        }));
        setDraftPoints((prev) => [...prev, pt]);
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: prevLen });
        setDuctPlacementMode('STRAIGHT');
        return;
      }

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

      if (stopBoundary && prevLen > 0) {
        const mmPerH = currentCalibration
          ? getScaleFactorPerHeight(currentCalibration, 'mm')
          : null;
        if (stopBoundary.kind === 'OFFSET_STEP') {
          const shiftMm =
            mmPerH && mmPerH > 0 && stopBoundary.offsetShiftIso
              ? Math.round((stopBoundary.offsetShiftIso * mmPerH) / 5) * 5
              : undefined;
          nextOverrides[prevLen] = {
            vertexIndex: prevLen,
            segmentIndex: prevLen - 1,
            fittingType: 'OFFSET',
            angleDeg: 45,
            ...(shiftMm && shiftMm >= 40 ? { offsetDepthMm: shiftMm } : {}),
            detectedFromCad: true,
          };
        } else if (stopBoundary.kind === 'END_CAP') {
          nextOverrides[prevLen] = {
            vertexIndex: prevLen,
            segmentIndex: prevLen - 1,
            fittingType: 'END_CAP',
            detectedFromCad: true,
          };
        } else if (stopBoundary.kind === 'DAMPER_OR_SEAM') {
          nextOverrides[prevLen] = {
            vertexIndex: prevLen,
            segmentIndex: prevLen - 1,
            fittingType: 'DAMPER',
            detectedFromCad: true,
          };
        }
      }

      // Auto-detect bridging Reducers/Offsets and reconcile upstream REDUCER/OFFSET transitions
      if (straightSegIdx >= 1) {
        const existingEvList = Object.values(nextOverrides).filter(
          (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined && ev.fittingType)
        );
        const hasStraightSize = Boolean(
          straightZoneSpec &&
            (straightZoneSpec.shape ||
              straightZoneSpec.widthMm ||
              straightZoneSpec.heightMm ||
              straightZoneSpec.diameterMm)
        );
        const hasStraightEl = straightZoneSpec?.elevationMm !== undefined;
        const straightTriggerKind: ReconcileTriggerKind =
          hasStraightSize && hasStraightEl
            ? 'SEGMENT_SPEC'
            : hasStraightEl
              ? 'SEGMENT_EL'
              : 'SEGMENT_SIZE';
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
    },
    [
      renderedPage,
      draftPoints,
      ductDraftMeta.shape,
      ductDraftMeta.widthMm,
      ductDraftMeta.heightMm,
      ductDraftMeta.diameterMm,
      ductDraftMeta.sizeTagSource,
      ductDraftMeta.elbowRadiusMode,
      ductDraftMeta.defaultElbowRadiusMm,
      ductDraftSegments,
      activeDuctZone,
      autoReducerOnDuctZoneChange,
      ductMainFallbackMeta,
      currentCalibration,
      ductPlacementMode,
      pendingArcApex,
      reducerEndMeta,
      draftSegmentCurves,
      ductVertexOverrides,
      liveDuctLineInfoRef,
      applyDuctLineInfoToDraft,
      computeDuctSegmentLengthsMeters,
      notifyAutoPromotedTransitions,
      showToast,
      t.ductArcSnappedNotice,
      t.ductReducerRecordedHint,
      setDuctDraftMeta,
      setDraftPoints,
      setDraftSegmentCurves,
      setDuctDraftSegments,
      setActiveDuctZone,
      setDuctVertexOverrides,
      setFocusedVertex,
      setPendingArcApex,
      setDuctPlacementMode,
      setReducerEndMeta,
      ductSystemManuallySet,
      ductShapeManuallyLocked,
    ]
  );

  const handleFinishSmartDuctRun = useCallback(() => {
    if (!renderedPage || activeDuctPoints.length < 2) return;
    const widthNum = Number(ductDraftMeta.widthMm);
    const heightNum = Number(ductDraftMeta.heightMm);
    const diaNum = Number(ductDraftMeta.diameterMm);
    const elevNum = Number(ductDraftMeta.elevationMm);
    const cfmNum = Number(ductDraftMeta.cfm);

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

    const curvesToSave = editingDuctMeasurement
      ? editingDuctMeasurement.ductMeta?.segmentCurves
      : draftSegmentCurves;

    const attachToSave = editingDuctMeasurement
      ? editingDuctMeasurement.ductMeta?.attachedSymbols
      : draftAttachedSymbols;
    const baseSegmentsForSave = editingDuctMeasurement?.ductMeta
      ? propagateMainDuctSizeToSegments(
          editingDuctMeasurement.ductMeta.segments,
          {
            shape: editingDuctMeasurement.ductMeta.shape,
            widthMm: editingDuctMeasurement.ductMeta.widthMm,
            heightMm: editingDuctMeasurement.ductMeta.heightMm,
            diameterMm: editingDuctMeasurement.ductMeta.diameterMm,
            elevationMm: editingDuctMeasurement.ductMeta.elevationMm,
            elevationRef: editingDuctMeasurement.ductMeta.elevationRef ?? 'CL',
            cfm: editingDuctMeasurement.ductMeta.cfm,
          },
          {
            shape: ductDraftMeta.shape,
            widthMm: resolvedWidthMm,
            heightMm: resolvedHeightMm,
            diameterMm: resolvedDiaMm,
            elevationMm: resolvedElevMm,
            elevationRef: ductDraftMeta.elevationRef ?? 'CL',
            cfm: resolvedCfm,
          },
          { forceFirstSegment: true }
        )
      : ductDraftSegments;
    const segmentsToSave = sanitizeDuctSegmentsList(
      baseSegmentsForSave,
      Math.max(0, activeDuctPoints.length - 1)
    );

    const defaultTargetNum = Number(ductDraftMeta.defaultElbowRadiusMm);
    const resolvedLineNumber =
      editingDuctMeasurement?.ductMeta?.lineNumber ??
      getNextDuctLineNumber(currentPageMeasurements);
    const resolvedOptionGroup = ductDraftMeta.optionGroup?.trim() || undefined;
    const finalMeta: DuctRunMetadata = {
      ...(ductDraftMeta.mainLineName.trim()
        ? { mainLineName: ductDraftMeta.mainLineName.trim() }
        : {}),
      lineNumber: resolvedLineNumber,
      ...(resolvedOptionGroup ? { optionGroup: resolvedOptionGroup } : {}),
      ...(editingDuctMeasurement?.ductMeta?.exportStatus
        ? { exportStatus: editingDuctMeasurement.ductMeta.exportStatus }
        : {}),
      ...(editingDuctMeasurement?.ductMeta?.exportedAt !== undefined
        ? { exportedAt: editingDuctMeasurement.ductMeta.exportedAt }
        : {}),
      system: ductDraftMeta.system || smartDuctAnalysis?.suggestedSize.system || 'SUPPLY',
      shape: ductDraftMeta.shape || smartDuctAnalysis?.suggestedSize.shape || 'RECTANGULAR',
      widthMm: resolvedWidthMm,
      heightMm: resolvedHeightMm,
      diameterMm: resolvedDiaMm,
      elevationMm: resolvedElevMm,
      ...(ductDraftMeta.elevationRef && ductDraftMeta.elevationRef !== 'CL'
        ? { elevationRef: ductDraftMeta.elevationRef }
        : {}),
      ...(resolvedCfm !== undefined ? { cfm: resolvedCfm } : {}),
      notes: ductDraftMeta.notes.trim() || undefined,
      elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
      ...(Number.isFinite(defaultTargetNum) && defaultTargetNum > 0
        ? { defaultElbowRadiusMm: Math.round(defaultTargetNum) }
        : {}),
      ...(ductDraftMeta.parentRunId ? { parentRunId: ductDraftMeta.parentRunId } : {}),
      ...(ductDraftMeta.branchVertexIndex !== undefined
        ? { branchVertexIndex: ductDraftMeta.branchVertexIndex }
        : {}),
      ...(ductDraftMeta.branchLabel ? { branchLabel: ductDraftMeta.branchLabel } : {}),
      events: mergedDuctEvents.filter(
        (ev) =>
          ev.fittingType !== 'NONE' ||
          Boolean(ev.note?.trim()) ||
          ev.downstreamElevationMm !== undefined ||
          ev.downstreamCfm !== undefined
      ),
      ...(curvesToSave && curvesToSave.length > 0 ? { segmentCurves: curvesToSave } : {}),
      ...(attachToSave && attachToSave.length > 0 ? { attachedSymbols: attachToSave } : {}),
      ...(segmentsToSave.length > 0 ? { segments: segmentsToSave } : {}),
    };

    const label = buildSmartDuctMeasurementLabel(
      finalMeta,
      language,
      smartDuctAnalysis?.netLengthMeters
    );

    if (editingDuctMeasurement) {
      pushUndoSnapshot();
      setMeasurements((prev) =>
        prev.map((m) =>
          m.id === editingDuctMeasurement.id
            ? { ...m, label, ductMeta: finalMeta, color: ductColor }
            : m
        )
      );
      setEditingDuctMeasurementId(null);
      setDuctDraftMeta((prev) => ({
        ...prev,
        mainLineName: '',
        optionGroup: '',
        notes: '',
        cfm: '',
        parentRunId: undefined,
        branchVertexIndex: undefined,
        branchLabel: undefined,
      }));
      setDuctVertexOverrides({});
      setFocusedVertex(null);
      setFocusedDuctSegmentIndex(null);
      setAiReadingSegmentIndex(null);
      showToast(t.ductSavedNotice(label));
      return;
    }

    commitPolylineDistance(activeDuctPoints, label, ductColor, finalMeta);
    setDuctDraftMeta((prev) => {
      const next = {
        ...prev,
        mainLineName: '',
        optionGroup: '',
        notes: '',
        cfm: '',
        parentRunId: undefined,
        branchVertexIndex: undefined,
        branchLabel: undefined,
      };
      setActiveDuctZone(createActiveDuctZoneFromMeta(next));
      return next;
    });
    setDuctVertexOverrides({});
    setDraftSegmentCurves([]);
    setDuctDraftSegments([]);
    setFocusedDuctSegmentIndex(null);
    setAiReadingSegmentIndex(null);
    setDraftAttachedSymbols([]);
    setPendingArcApex(null);
    setDuctPlacementMode('STRAIGHT');
    setFocusedVertex(null);
    setHoveredCadArc(null);
    setHoveredCadElbow(null);
    setAiReadDuctSummary(null);
    setAiReadDuctError(null);
    showToast(t.ductSavedNotice(label));
  }, [
    renderedPage,
    activeDuctPoints,
    currentPageMeasurements,
    ductDraftMeta,
    ductDraftSegments,
    smartDuctAnalysis,
    editingDuctMeasurement,
    draftSegmentCurves,
    draftAttachedSymbols,
    mergedDuctEvents,
    language,
    ductColor,
    pushUndoSnapshot,
    commitPolylineDistance,
    showToast,
    t,
    setMeasurements,
    setEditingDuctMeasurementId,
    setDuctDraftMeta,
    setDuctVertexOverrides,
    setFocusedVertex,
    setFocusedDuctSegmentIndex,
    setAiReadingSegmentIndex,
    setActiveDuctZone,
    setDraftSegmentCurves,
    setDuctDraftSegments,
    setDraftAttachedSymbols,
    setPendingArcApex,
    setDuctPlacementMode,
    setHoveredCadArc,
    setHoveredCadElbow,
    setAiReadDuctSummary,
    setAiReadDuctError,
  ]);

  const handleBranchFromVertex = useCallback(
    (vertexIndex: number) => {
      if (!renderedPage || activeDuctPoints.length < 2) return;
      const clampedIdx = Math.max(0, Math.min(activeDuctPoints.length - 1, vertexIndex));
      const tapPt = activeDuctPoints[clampedIdx];

      const widthNum = Number(ductDraftMeta.widthMm);
      const heightNum = Number(ductDraftMeta.heightMm);
      const diaNum = Number(ductDraftMeta.diameterMm);
      const elevNum = Number(ductDraftMeta.elevationMm);
      const cfmNum = Number(ductDraftMeta.cfm);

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

      const tempId = editingDuctMeasurement?.id ?? `pending-${Date.now()}`;
      const existingChildrenCount = currentPageMeasurements.filter(
        (m) => m.ductMeta?.parentRunId === (editingDuctMeasurement?.id ?? '')
      ).length;

      const fork = buildBranchForkDraft({
        parentRunId: tempId,
        parentBranchLabel: ductDraftMeta.branchLabel,
        existingBranchesCount: existingChildrenCount,
        vertexIndex: clampedIdx,
        vertexPoint: tapPt,
        parentMeta: {
          system: ductDraftMeta.system,
          shape: ductDraftMeta.shape,
          widthMm: resolvedWidthMm,
          heightMm: resolvedHeightMm,
          diameterMm: resolvedDiaMm,
          elevationMm: resolvedElevMm,
          elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
        },
      });

      const updatedEvents = mergedDuctEvents
        .map((ev) =>
          ev.vertexIndex === clampedIdx
            ? {
                ...ev,
                fittingType: 'TEE_CONNECTION' as DuctVertexFittingType,
                connectionSize: ev.connectionSize || fork.connectionSizeTag,
              }
            : ev
        )
        .filter(
          (ev) =>
            ev.fittingType !== 'NONE' ||
            Boolean(ev.note?.trim()) ||
            ev.downstreamElevationMm !== undefined ||
            ev.downstreamCfm !== undefined
        );

      if (!updatedEvents.some((ev) => ev.vertexIndex === clampedIdx)) {
        updatedEvents.push({
          vertexIndex: clampedIdx,
          fittingType: 'TEE_CONNECTION',
          connectionSize: fork.connectionSizeTag,
          detectedFromCad: false,
        });
      }

      const curvesToSave = editingDuctMeasurement
        ? editingDuctMeasurement.ductMeta?.segmentCurves
        : draftSegmentCurves;
      const defaultTargetNum = Number(ductDraftMeta.defaultElbowRadiusMm);

      const parentMeta: DuctRunMetadata = {
        ...(ductDraftMeta.mainLineName.trim()
          ? { mainLineName: ductDraftMeta.mainLineName.trim() }
          : {}),
        lineNumber:
          editingDuctMeasurement?.ductMeta?.lineNumber ??
          getNextDuctLineNumber(currentPageMeasurements),
        ...(ductDraftMeta.optionGroup?.trim()
          ? { optionGroup: ductDraftMeta.optionGroup.trim() }
          : {}),
        ...(editingDuctMeasurement?.ductMeta?.exportStatus
          ? { exportStatus: editingDuctMeasurement.ductMeta.exportStatus }
          : {}),
        ...(editingDuctMeasurement?.ductMeta?.exportedAt !== undefined
          ? { exportedAt: editingDuctMeasurement.ductMeta.exportedAt }
          : {}),
        system: ductDraftMeta.system || smartDuctAnalysis?.suggestedSize.system || 'SUPPLY',
        shape: ductDraftMeta.shape || smartDuctAnalysis?.suggestedSize.shape || 'RECTANGULAR',
        widthMm: resolvedWidthMm,
        heightMm: resolvedHeightMm,
        diameterMm: resolvedDiaMm,
        elevationMm: resolvedElevMm,
        ...(resolvedCfm !== undefined ? { cfm: resolvedCfm } : {}),
        notes: ductDraftMeta.notes.trim() || undefined,
        elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
        ...(Number.isFinite(defaultTargetNum) && defaultTargetNum > 0
          ? { defaultElbowRadiusMm: Math.round(defaultTargetNum) }
          : {}),
        ...(ductDraftMeta.parentRunId ? { parentRunId: ductDraftMeta.parentRunId } : {}),
        ...(ductDraftMeta.branchVertexIndex !== undefined
          ? { branchVertexIndex: ductDraftMeta.branchVertexIndex }
          : {}),
        ...(ductDraftMeta.branchLabel ? { branchLabel: ductDraftMeta.branchLabel } : {}),
        events: updatedEvents,
        ...(curvesToSave && curvesToSave.length > 0 ? { segmentCurves: curvesToSave } : {}),
        ...(activeDuctSegments.length > 0
          ? {
              segments: sanitizeDuctSegmentsList(
                activeDuctSegments,
                Math.max(0, activeDuctPoints.length - 1)
              ),
            }
          : {}),
      };
      const parentLabel = buildSmartDuctMeasurementLabel(
        parentMeta,
        language,
        smartDuctAnalysis?.netLengthMeters
      );

      let committedParentId = editingDuctMeasurement?.id ?? null;
      if (editingDuctMeasurement) {
        pushUndoSnapshot();
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id === editingDuctMeasurement.id
              ? { ...m, label: parentLabel, ductMeta: parentMeta, color: ductColor }
              : m
          )
        );
      } else {
        committedParentId =
          commitPolylineDistance(activeDuctPoints, parentLabel, ductColor, parentMeta) ?? null;
      }
      if (!committedParentId) return;

      setEditingDuctMeasurementId(null);
      setActiveTool('DUCT');
      setDraftPoints([fork.branchStartPoint]);
      setDraftSegmentCurves([]);
      setDuctDraftSegments([]);
      setFocusedDuctSegmentIndex(null);
      setDuctVertexOverrides({});
      setFocusedVertex(null);
      setPendingArcApex(null);
      setDuctPlacementMode('STRAIGHT');
      setDuctDraftMeta({
        ...fork.branchMeta,
        optionGroup: '',
        parentRunId: committedParentId,
      });
      setActiveDuctZone(createActiveDuctZoneFromMeta(fork.branchMeta));
      showToast(t.ductBranchStartedNotice(fork.branchMeta.branchLabel));
    },
    [
      renderedPage,
      activeDuctPoints,
      activeDuctSegments,
      ductDraftMeta,
      smartDuctAnalysis,
      editingDuctMeasurement,
      currentPageMeasurements,
      mergedDuctEvents,
      draftSegmentCurves,
      language,
      ductColor,
      pushUndoSnapshot,
      commitPolylineDistance,
      showToast,
      t,
      setMeasurements,
      setEditingDuctMeasurementId,
      setActiveTool,
      setDraftPoints,
      setDraftSegmentCurves,
      setDuctDraftSegments,
      setFocusedDuctSegmentIndex,
      setDuctVertexOverrides,
      setFocusedVertex,
      setPendingArcApex,
      setDuctPlacementMode,
      setDuctDraftMeta,
      setActiveDuctZone,
    ]
  );

  const handleRunBulkDuctScan = useCallback(
    (opts: {
      boundsRect?: NormalizedRect;
      targetLayerIndices?: number[];
      wallMode?: DuctWallMode;
      wastePercent?: number;
      stickLengthMeters?: number;
    }) => {
      if (!renderedPage) return;
      const targetLayers =
        opts.targetLayerIndices && opts.targetLayerIndices.length > 0
          ? opts.targetLayerIndices
          : dwgLayers
              .filter(
                (l) =>
                  !hiddenLayerIndices.has(l.index) &&
                  isDuctOrFlexLayer(l.index, dwgLayers, layerRoles)
              )
              .map((l) => l.index);

      const targetLayerSet = targetLayers.length > 0 ? new Set(targetLayers) : undefined;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const { segments: candidateSegments } = extractVectorSegmentsFromGpuBuffers({
        gpuLineCoords: activeDwgScene?.gpuLineCoords,
        gpuLineLayers: activeDwgScene?.gpuLineLayers,
        gpuLineVertexCount: activeDwgScene?.gpuLineVertexCount,
        gpuBlockInstances: activeDwgScene?.blockInstances,
        fallbackSegments: renderedPage.vectorSegments,
        hiddenLayerIndices,
        targetLayerIndices: targetLayerSet,
        boundsRect: opts.boundsRect,
        aspectRatio: aspect,
        maxSegments: 45000,
      });

      const scanRes = scanBulkDuctPolylinesAndCenterlines({
        projectId,
        pageIndex: currentPageIndex,
        segments: candidateSegments,
        layers: dwgLayers,
        layerRoles,
        textAnnotations: cadTextAnnotationsList,
        hiddenLayerIndices,
        targetLayerIndices: targetLayerSet,
        boundsRect: opts.boundsRect,
        pageWidthPx: renderedPage.width,
        pageHeightPx: renderedPage.height,
        calibration: currentCalibration,
        displayUnit,
        language,
        wastePercent: opts.wastePercent ?? 10,
        stickLengthMeters: opts.stickLengthMeters ?? 1.5,
      });

      if (scanRes.runs.length === 0) {
        showToast(t.layerTakeoffEmptyNotice);
        return;
      }

      const newItems: MeasurementItem[] = scanRes.runs.slice(0, 600).map((run) => ({
        ...run,
        strokeWidth: preferredStrokeWidth,
      }));

      pushUndoSnapshot();
      setMeasurements((prev) => [...prev, ...newItems]);
      setSelectedId(null);
      setDraftPoints([]);
      setIsDuctBoxScanMode(false);
      setLatestScanLayerSizeGroups(scanRes.layerSizeGroups);
      const summary = t.ductBoxScanSummaryNotice(
        newItems.length,
        scanRes.pairedDoubleWallCount,
        scanRes.bridgedGapCount
      );
      setLatestScanSummaryText(summary);
      setIsDuctOrderOpen(true);
      showToast(summary);
    },
    [
      renderedPage,
      dwgLayers,
      layerRoles,
      hiddenLayerIndices,
      activeDwgScene,
      cadTextAnnotationsList,
      currentCalibration,
      displayUnit,
      language,
      projectId,
      currentPageIndex,
      preferredStrokeWidth,
      pushUndoSnapshot,
      showToast,
      t,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      setIsDuctBoxScanMode,
      setLatestScanLayerSizeGroups,
      setLatestScanSummaryText,
      setIsDuctOrderOpen,
    ]
  );

  const handleCaptureDuctLayerRuns = useCallback(
    (layerIndices: number[], wallMode: DuctWallMode) => {
      if (!renderedPage || layerIndices.length === 0) return;
      handleRunBulkDuctScan({
        targetLayerIndices: layerIndices,
        wallMode,
      });
    },
    [renderedPage, handleRunBulkDuctScan]
  );

  const handleTraceDuctZoneNetwork = useCallback(
    (boundsRect: NormalizedRect) => {
      if (!renderedPage) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const { segments: candidateSegments } = extractVectorSegmentsFromGpuBuffers({
        gpuLineCoords: activeDwgScene?.gpuLineCoords,
        gpuLineLayers: activeDwgScene?.gpuLineLayers,
        gpuLineVertexCount: activeDwgScene?.gpuLineVertexCount,
        gpuBlockInstances: activeDwgScene?.blockInstances,
        fallbackSegments: renderedPage.vectorSegments,
        hiddenLayerIndices,
        boundsRect,
        aspectRatio: aspect,
        maxSegments: 45000,
      });

      const netRes = traceDuctZoneNetwork({
        boundsRect,
        segments: candidateSegments,
        curvePrimitives: renderedPage.curvePrimitives,
        layers: dwgLayers,
        layerRoles,
        textAnnotations: cadTextAnnotationsList,
        hiddenLayerIndices,
        calibration: currentCalibration,
        aspectRatio: aspect,
      });

      setIsDuctBoxScanMode(false);
      setDuctMarqueePurpose('SCAN');

      if (netRes.runs.length === 0) {
        showToast(t.ductZoneNetworkEmptyNotice);
        return;
      }

      const now = Date.now();
      const idByLocal = new Map<string, string>();
      netRes.runs.forEach((r, idx) => {
        idByLocal.set(r.localId, `m-${now}-zn${idx}-${Math.random().toString(36).slice(2, 5)}`);
      });

      const branchSeqByParent = new Map<string, number>();
      let trunkCounter = 1;
      const newItems: MeasurementItem[] = netRes.runs.slice(0, 300).map((run) => {
        const realId = idByLocal.get(run.localId)!;
        const parentRealId = run.parentLocalId ? idByLocal.get(run.parentLocalId) : undefined;
        let branchLabel: string;
        if (parentRealId) {
          const seq = (branchSeqByParent.get(parentRealId) ?? 0) + 1;
          branchSeqByParent.set(parentRealId, seq);
          branchLabel = `B${seq}`;
        } else {
          branchLabel = `T${trunkCounter++}`;
        }

        const ductMeta: DuctRunMetadata = {
          system: run.system,
          shape: run.shape,
          widthMm: run.widthMm,
          heightMm: run.heightMm,
          diameterMm: run.diameterMm,
          cfm: run.cfm,
          parentRunId: parentRealId,
          branchVertexIndex: run.branchVertexIndex,
          branchLabel,
          segmentCurves: run.segmentCurves,
          events: run.events,
        };
        return {
          id: realId,
          projectId,
          pageIndex: currentPageIndex,
          type: 'DISTANCE',
          points: run.points,
          label: buildSmartDuctMeasurementLabel(ductMeta, language),
          color: ductColor,
          strokeWidth: preferredStrokeWidth,
          createdAt: now,
          ductMeta,
        };
      });

      pushUndoSnapshot();
      setMeasurements((prev) => [...prev, ...newItems]);
      setSelectedId(null);
      setDraftPoints([]);
      const summary = t.ductZoneNetworkSuccessNotice(
        netRes.trunksCount,
        netRes.branchesCount,
        netRes.teesLinkedCount,
        netRes.cfmTagsMatchedCount
      );
      setLatestScanSummaryText(summary);
      setIsDuctOrderOpen(true);
      showToast(summary);
    },
    [
      renderedPage,
      activeDwgScene,
      hiddenLayerIndices,
      dwgLayers,
      layerRoles,
      cadTextAnnotationsList,
      currentCalibration,
      projectId,
      currentPageIndex,
      language,
      ductColor,
      preferredStrokeWidth,
      pushUndoSnapshot,
      showToast,
      t,
      setIsDuctBoxScanMode,
      setDuctMarqueePurpose,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      setLatestScanSummaryText,
      setIsDuctOrderOpen,
    ]
  );

  const commitTracedGiantDuct = useCallback(
    (hit: GiantDuctTraceResult) => {
      if (!renderedPage || hit.points.length < 2) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const layerLabel = getLayerLabel(hit.layerIndex);
      const detectedSys = layerLabel ? classifyHvacLayerSystem(layerLabel) : 'OTHER';
      const mmPerH = currentCalibration
        ? getScaleFactorPerHeight(currentCalibration, 'mm')
        : null;
      const rawInferredW =
        hit.widthNormIso && hit.widthNormIso > 0 && mmPerH && mmPerH > 0
          ? Math.round((hit.widthNormIso * mmPerH) / 25) * 25
          : undefined;
      const inferredWidthMm =
        rawInferredW && rawInferredW >= 100 && rawInferredW <= 3000 ? rawInferredW : undefined;

      const draftW = Number(ductDraftMeta.widthMm);
      const draftH = Number(ductDraftMeta.heightMm);
      const draftD = Number(ductDraftMeta.diameterMm);

      const analysis = analyzeDuctDraftPath({
        points: hit.points,
        aspectRatio: aspect,
        calibration: currentCalibration,
        displayUnit,
        segments: renderedPage.vectorSegments,
        curvePrimitives: renderedPage.curvePrimitives,
        segmentCurves: hit.segmentCurves,
        layers: dwgLayers,
        layerRoles,
        textAnnotations: cadTextAnnotationsList,
        spatialIndex: renderedPage.spatialIndex,
        hiddenLayerIndices,
        manualEvents: hit.events,
        manualMeta: {
          system: detectedSys !== 'OTHER' ? detectedSys : ductDraftMeta.system,
          shape: ductDraftMeta.shape,
          widthMm: inferredWidthMm ?? (Number.isFinite(draftW) && draftW > 0 ? draftW : undefined),
          heightMm: Number.isFinite(draftH) && draftH > 0 ? draftH : undefined,
          diameterMm: Number.isFinite(draftD) && draftD > 0 ? draftD : undefined,
          elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
        },
      });

      const finalWidthMm = analysis.suggestedSize.widthMm ?? inferredWidthMm;
      const finalCurves: DuctSegmentCurve[] | undefined =
        hit.segmentCurves && hit.segmentCurves.length > 0
          ? hit.segmentCurves.map((sc) => {
              if (sc.kind !== 'ELBOW_ARC') return sc;
              const effW = getEffectiveElbowWidthMm({
                shape: analysis.suggestedSize.shape,
                widthMm: finalWidthMm,
                diameterMm: analysis.suggestedSize.diameterMm,
              });
              return {
                ...sc,
                heelRadiusMm:
                  sc.heelRadiusMm ??
                  (sc.arcRadiusMm ? centerlineToHeelRadiusMm(sc.arcRadiusMm, effW) : undefined),
              };
            })
          : undefined;

      const autoShape =
        !ductShapeManuallyLocked && hit.detectedShape
          ? hit.detectedShape
          : ductDraftMeta.shape;

      const finalMeta: DuctRunMetadata = {
        system: analysis.suggestedSize.system,
        shape:
          analysis.suggestedSize.shape && analysis.suggestedSize.sourceTag
            ? analysis.suggestedSize.shape
            : autoShape,
        widthMm: finalWidthMm,
        heightMm: analysis.suggestedSize.heightMm,
        diameterMm: analysis.suggestedSize.diameterMm,
        elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
        events: analysis.autoEvents.filter((ev) => ev.fittingType !== 'NONE'),
        ...(finalCurves ? { segmentCurves: finalCurves } : {}),
      };

      const label = buildSmartDuctMeasurementLabel(finalMeta, language, analysis.netLengthMeters);
      commitPolylineDistance(hit.points, label, ductColor, finalMeta);
      showToast(
        t.ductGiantCapturedNotice(hit.segmentCount, layerLabel || t.toolDuct),
        hit.layerIndex !== undefined
          ? { label: t.toastAllOnLayerBtn, layerIndex: hit.layerIndex }
          : null
      );
    },
    [
      renderedPage,
      getLayerLabel,
      currentCalibration,
      displayUnit,
      dwgLayers,
      layerRoles,
      cadTextAnnotationsList,
      hiddenLayerIndices,
      ductDraftMeta.system,
      ductDraftMeta.shape,
      ductDraftMeta.widthMm,
      ductDraftMeta.heightMm,
      ductDraftMeta.diameterMm,
      ductDraftMeta.elbowRadiusMode,
      ductShapeManuallyLocked,
      language,
      ductColor,
      commitPolylineDistance,
      showToast,
      t,
    ]
  );

  const activeRunNearbySymbols = useMemo(() => {
    if (!renderedPage || activeDuctPoints.length < 2 || mergedSmartSymbols.length === 0) {
      return null;
    }
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const mmPerH = currentCalibration ? getScaleFactorPerHeight(currentCalibration, 'mm') : null;
    const wMm = Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : 400;
    const widthNormIso = mmPerH && mmPerH > 0 ? wMm / mmPerH : 0.012;
    return findNearbySymbolsForDuctPath({
      points: activeDuctPoints,
      symbols: mergedSmartSymbols,
      aspectRatio: aspect,
      widthNormIso,
    });
  }, [
    renderedPage,
    activeDuctPoints,
    mergedSmartSymbols,
    currentCalibration,
    ductDraftMeta.widthMm,
  ]);

  const handleCountMatchingSmartSymbol = useCallback(
    (sym: SmartDetectedHvacSymbol) => {
      if (!renderedPage) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const pageScreenH = Math.max(1, renderedPage.height * zoom);
      const pool = getFastRecognitionPool(sym.center);
      const searchSegs =
        renderedPage.vectorSegments.length > 0 ? renderedPage.vectorSegments : pool;
      const matchRes = findMatchingSymbolsAcrossDrawing({
        seedPoint: sym.center,
        aspectRatio: aspect,
        vectorSegments: searchSegs,
        curvePrimitives: renderedPage.curvePrimitives,
        blockInstances: activeDwgScene?.blockInstances,
        layers: dwgLayers,
        hiddenLayerIndices,
        seedRadiusIso: Math.max(sym.radiusNorm * 1.15, 22 / pageScreenH),
        language,
      });

      if (matchRes && matchRes.matches.length > 0) {
        setSymbolMatchResult(matchRes);
        setHighlightedFittingGroup({
          key: `SMART_SYM::${sym.category}`,
          kind: 'CUSTOM_SYMBOL',
          label: `${sym.label} (${matchRes.matches.length})`,
          system: sym.system,
          count: matchRes.matches.length,
          sizeBreakdown: matchRes.source,
          items: matchRes.matches.map((m, idx) => ({
            id: `smart-match-${idx}`,
            kind: 'CUSTOM_SYMBOL',
            label: matchRes.signatureLabel,
            system: sym.system,
            layerIndex: m.layerIndex,
            center: m.center,
            radiusNorm: matchRes.radiusNorm,
            source: 'SYMBOL_MATCH',
            confidence: m.score,
            boundsNorm: m.boundsNorm,
          })),
        });
        showToast(
          t.ductSymbolMatchFoundNotice(matchRes.matches.length, matchRes.signatureLabel)
        );
        return;
      }

      // Fallback: count matching category symbols across visible viewport scan
      const sameCat = mergedSmartSymbols.filter((s) => s.category === sym.category);
      if (sameCat.length > 0) {
        setHighlightedFittingGroup({
          key: `SMART_CAT::${sym.category}`,
          kind: 'CUSTOM_SYMBOL',
          label: `${sym.label} (${sameCat.length})`,
          system: sym.system,
          count: sameCat.length,
          sizeBreakdown: sym.source,
          items: sameCat.map((s) => ({
            id: s.id,
            kind: 'CUSTOM_SYMBOL',
            label: s.label,
            system: sym.system,
            layerIndex: s.layerIndex,
            center: s.center,
            radiusNorm: s.radiusNorm,
            source: 'SYMBOL_MATCH',
            confidence: s.confidence,
            boundsNorm: s.boundsNorm,
          })),
        });
        showToast(t.ductSymbolMatchFoundNotice(sameCat.length, sym.label));
      } else {
        showToast(t.ductSymbolMatchNoneNotice);
      }
    },
    [
      renderedPage,
      zoom,
      getFastRecognitionPool,
      activeDwgScene?.blockInstances,
      dwgLayers,
      hiddenLayerIndices,
      language,
      mergedSmartSymbols,
      showToast,
      t,
      setSymbolMatchResult,
      setHighlightedFittingGroup,
    ]
  );

  const handleAttachSymbolOrNearbyToRun = useCallback(
    (singleSym?: SmartDetectedHvacSymbol) => {
      if (!renderedPage || activeDuctPoints.length < 2) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const candidates = singleSym ? [singleSym] : mergedSmartSymbols;
      const match = findNearbySymbolsForDuctPath({
        points: activeDuctPoints,
        symbols: candidates,
        aspectRatio: aspect,
        maxDistIso: singleSym ? 0.08 : undefined,
      });
      if (match.attachedSymbols.length === 0) {
        showToast(t.ductSymbolMatchNoneNotice);
        return;
      }

      if (editingDuctMeasurement && editingDuctMeasurement.ductMeta) {
        pushUndoSnapshot();
        const prevEvents = [...(editingDuctMeasurement.ductMeta.events ?? [])];
        const byV = new Map<number, DuctVertexEvent>();
        for (const ev of prevEvents) byV.set(ev.vertexIndex, ev);
        for (const ev of match.suggestedEvents) {
          if (!byV.has(ev.vertexIndex) || byV.get(ev.vertexIndex)?.fittingType === 'NONE') {
            byV.set(ev.vertexIndex, ev);
          }
        }
        const prevAttached = editingDuctMeasurement.ductMeta.attachedSymbols ?? [];
        const existingIds = new Set(prevAttached.map((a) => a.id));
        const mergedAttached = [
          ...prevAttached,
          ...match.attachedSymbols.filter((a) => !existingIds.has(a.id)),
        ];
        const nextMeta: DuctRunMetadata = {
          ...editingDuctMeasurement.ductMeta,
          events: Array.from(byV.values()),
          attachedSymbols: mergedAttached,
        };
        const nextLabel = buildSmartDuctMeasurementLabel(nextMeta, language);
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id !== editingDuctMeasurement.id
              ? m
              : { ...m, label: nextLabel, ductMeta: nextMeta }
          )
        );
        showToast(t.smartAttachedNotice(match.attachedSymbols.length));
        return;
      }

      setDuctVertexOverrides((prev) => {
        const next = { ...prev };
        for (const ev of match.suggestedEvents) {
          if (!next[ev.vertexIndex] || next[ev.vertexIndex]?.fittingType === 'NONE') {
            next[ev.vertexIndex] = ev;
          }
        }
        return next;
      });
      setDraftAttachedSymbols((prev) => {
        const seen = new Set(prev.map((a) => a.id));
        return [...prev, ...match.attachedSymbols.filter((a) => !seen.has(a.id))];
      });
      showToast(t.smartAttachedNotice(match.attachedSymbols.length));
    },
    [
      renderedPage,
      activeDuctPoints,
      mergedSmartSymbols,
      editingDuctMeasurement,
      pushUndoSnapshot,
      language,
      showToast,
      t,
      setMeasurements,
      setDuctVertexOverrides,
      setDraftAttachedSymbols,
    ]
  );

  const handleTraceFullLineWithBranches = useCallback(
    (seedPt?: NormalizedPoint) => {
      if (!renderedPage) return;
      const fallbackCenter: NormalizedPoint = {
        x: Math.max(0, Math.min(1, ((viewportSize.width / 2 - pan.x) / zoom) / renderedPage.width)),
        y: Math.max(0, Math.min(1, ((viewportSize.height / 2 - pan.y) / zoom) / renderedPage.height)),
      };
      const probe = seedPt ?? hoverNorm ?? fallbackCenter;
      if (!probe) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const pool = getFastRecognitionPool(probe);
      const spatial =
        pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
      const net = traceLineWithConnectedBranches({
        segments: pool,
        seedPoint: probe,
        aspectRatio: aspect,
        layers: dwgLayers,
        layerRoles,
        hiddenLayerIndices,
        spatialIndex: spatial,
        curvePrimitives: renderedPage.curvePrimitives,
        calibration: currentCalibration,
        stopAtCrossLines: ductStopAtCrossLines,
      });
      if (!net) return;

      const buildRunPayload = (
        trace: GiantDuctTraceResult,
        opts?: { parentRunId?: string; branchVertexIndex?: number; branchLabel?: string }
      ): { meta: DuctRunMetadata; label: string } => {
        const lName = getLayerLabel(trace.layerIndex);
        const sys = lName ? classifyHvacLayerSystem(lName) : 'OTHER';
        const mmPerH = currentCalibration ? getScaleFactorPerHeight(currentCalibration, 'mm') : null;
        const estW =
          trace.widthNormIso && trace.widthNormIso > 0 && mmPerH && mmPerH > 0
            ? Math.round((trace.widthNormIso * mmPerH) / 25) * 25
            : undefined;
        const analysis = analyzeDuctDraftPath({
          points: trace.points,
          aspectRatio: aspect,
          calibration: currentCalibration,
          displayUnit,
          segments: renderedPage.vectorSegments,
          curvePrimitives: renderedPage.curvePrimitives,
          segmentCurves: trace.segmentCurves,
          layers: dwgLayers,
          layerRoles,
          textAnnotations: cadTextAnnotationsList,
          spatialIndex: renderedPage.spatialIndex,
          hiddenLayerIndices,
          manualEvents: trace.events,
          manualMeta: {
            system: sys !== 'OTHER' ? sys : ductDraftMeta.system,
            shape:
              !ductShapeManuallyLocked && trace.detectedShape
                ? trace.detectedShape
                : ductDraftMeta.shape,
            widthMm: estW && estW >= 100 && estW <= 3000 ? estW : undefined,
            elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
          },
        });
        const nearby = findNearbySymbolsForDuctPath({
          points: trace.points,
          symbols: mergedSmartSymbols,
          aspectRatio: aspect,
          widthNormIso: trace.widthNormIso ?? 0.012,
        });
        const evMap = new Map<number, DuctVertexEvent>();
        for (const ev of analysis.autoEvents) {
          if (ev.fittingType !== 'NONE') evMap.set(ev.vertexIndex, ev);
        }
        for (const sev of nearby.suggestedEvents) {
          if (!evMap.has(sev.vertexIndex)) evMap.set(sev.vertexIndex, sev);
        }
        const meta: DuctRunMetadata = {
          system: analysis.suggestedSize.system,
          shape: analysis.suggestedSize.shape,
          widthMm: analysis.suggestedSize.widthMm ?? estW,
          heightMm: analysis.suggestedSize.heightMm,
          diameterMm: analysis.suggestedSize.diameterMm,
          elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
          ...(opts?.parentRunId ? { parentRunId: opts.parentRunId } : {}),
          ...(opts?.branchVertexIndex !== undefined
            ? { branchVertexIndex: opts.branchVertexIndex }
            : {}),
          ...(opts?.branchLabel ? { branchLabel: opts.branchLabel } : {}),
          events: Array.from(evMap.values()),
          ...(trace.segmentCurves && trace.segmentCurves.length > 0
            ? { segmentCurves: trace.segmentCurves }
            : {}),
          ...(nearby.attachedSymbols.length > 0
            ? { attachedSymbols: nearby.attachedSymbols }
            : {}),
        };
        return {
          meta,
          label: buildSmartDuctMeasurementLabel(meta, language, analysis.netLengthMeters),
        };
      };

      const now = Date.now();
      const mainId = `m-${now}-tr-${Math.random().toString(36).slice(2, 5)}`;
      const mainBuilt = buildRunPayload(net.mainRun, { branchLabel: 'T1' });
      let totalAttached = mainBuilt.meta.attachedSymbols?.length ?? 0;

      // Ensure tee connection events on main trunk at branch vertices
      const mainEventByV = new Map<number, DuctVertexEvent>();
      for (const ev of mainBuilt.meta.events) mainEventByV.set(ev.vertexIndex, ev);
      const branchItems: MeasurementItem[] = net.branches.map((br, idx) => {
        const built = buildRunPayload(br.trace, {
          parentRunId: mainId,
          branchVertexIndex: br.branchVertexIndex,
          branchLabel: br.branchLabel,
        });
        totalAttached += built.meta.attachedSymbols?.length ?? 0;
        if (!mainEventByV.has(br.branchVertexIndex)) {
          mainEventByV.set(br.branchVertexIndex, {
            vertexIndex: br.branchVertexIndex,
            fittingType: 'TEE_CONNECTION',
            detectedFromCad: true,
          });
        }
        return {
          id: `m-${now}-br${idx}-${Math.random().toString(36).slice(2, 5)}`,
          projectId,
          pageIndex: currentPageIndex,
          type: 'DISTANCE',
          points: br.trace.points,
          label: built.label,
          color: ductColor,
          strokeWidth: preferredStrokeWidth,
          createdAt: now,
          ductMeta: built.meta,
        };
      });

      mainBuilt.meta.events = Array.from(mainEventByV.values());
      mainBuilt.label = buildSmartDuctMeasurementLabel(mainBuilt.meta, language);

      const mainItem: MeasurementItem = {
        id: mainId,
        projectId,
        pageIndex: currentPageIndex,
        type: 'DISTANCE',
        points: net.mainRun.points,
        label: mainBuilt.label,
        color: ductColor,
        strokeWidth: preferredStrokeWidth,
        createdAt: now,
        ductMeta: mainBuilt.meta,
      };

      pushUndoSnapshot();
      setMeasurements((prev) => [...prev, mainItem, ...branchItems]);
      setSelectedId(mainItem.id);
      setDraftPoints([]);
      showToast(
        t.smartTracedBranchesNotice(
          net.mainRun.segmentCount,
          branchItems.length,
          totalAttached
        )
      );
    },
    [
      renderedPage,
      hoverNorm,
      viewportSize.width,
      viewportSize.height,
      pan.x,
      pan.y,
      zoom,
      getFastRecognitionPool,
      hiddenLayerIndices,
      currentCalibration,
      ductStopAtCrossLines,
      getLayerLabel,
      displayUnit,
      dwgLayers,
      layerRoles,
      cadTextAnnotationsList,
      ductDraftMeta.system,
      ductDraftMeta.shape,
      ductDraftMeta.elbowRadiusMode,
      ductShapeManuallyLocked,
      mergedSmartSymbols,
      language,
      projectId,
      currentPageIndex,
      ductColor,
      preferredStrokeWidth,
      pushUndoSnapshot,
      showToast,
      t,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
    ]
  );

  const handleRunSmartAiViewportAssist = useCallback(async () => {
    if (!renderedPage || isSmartAiScanning) return;
    setIsSmartAiScanning(true);
    try {
      const vis = computeViewportNormBounds(
        pan.x,
        pan.y,
        zoom,
        viewportSize.width,
        viewportSize.height,
        renderedPage.width,
        renderedPage.height
      );
      const roi: NormalizedRect = {
        x: vis.minX,
        y: vis.minY,
        w: Math.max(0.1, vis.maxX - vis.minX),
        h: Math.max(0.1, vis.maxY - vis.minY),
      };
      const cropW = 1024;
      const cropH = Math.max(
        384,
        Math.min(
          1152,
          Math.round(
            (cropW * (roi.h * renderedPage.height)) / Math.max(1, roi.w * renderedPage.width)
          )
        )
      );

      let snapCanvas: HTMLCanvasElement;
      if (doc?.sourceType === 'DWG' && activeDwgScene) {
        snapCanvas = renderDwgSceneToCanvas(
          activeDwgScene,
          cropW,
          cropH,
          { normX: roi.x, normY: roi.y, normW: roi.w, normH: roi.h },
          1.25,
          {
            darkTheme: cadDarkMode,
            lineWeight: cadLineWeight,
            hiddenLayerIndices,
          }
        );
      } else {
        snapCanvas = document.createElement('canvas');
        snapCanvas.width = cropW;
        snapCanvas.height = cropH;
        const sctx = snapCanvas.getContext('2d');
        if (!sctx) throw new Error('Canvas unavailable');
        sctx.drawImage(
          renderedPage.canvas,
          roi.x * renderedPage.width,
          roi.y * renderedPage.height,
          roi.w * renderedPage.width,
          roi.h * renderedPage.height,
          0,
          0,
          cropW,
          cropH
        );
      }

      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.85);
      const imageBase64 = dataUrl.split(',')[1] ?? '';
      const hintsInRoi = cadTextAnnotationsList
        .filter(
          (tx) =>
            tx.x >= roi.x &&
            tx.x <= roi.x + roi.w &&
            tx.y >= roi.y &&
            tx.y <= roi.y + roi.h
        )
        .slice(0, 45)
        .map((tx) => ({
          text: tx.text,
          x: (tx.x - roi.x) / roi.w,
          y: (tx.y - roi.y) / roi.h,
        }));

      const resp = await fetch('/api/ai/smart-duct-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          textHints: hintsInRoi,
          layerNames: dwgLayers.filter((l) => !hiddenLayerIndices.has(l.index)).map((l) => l.name),
          language,
        }),
      });
      const json = (await resp.json()) as SmartDuctAiAssistResponse & { error?: string };
      if (!resp.ok || json.error) {
        throw new Error(json.error || `HTTP ${resp.status}`);
      }

      const merged = mergeAiSmartScanIntoViewport({
        aiResponse: json,
        cropRoi: roi,
        language,
      });
      setSmartScanAiOverlay({
        ductLines: merged.ductLines,
        symbols: merged.symbols,
        summary: json.summary,
      });
      showToast(t.smartAiOverlayNotice(merged.ductLines.length, merged.symbols.length));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'AI Assist scan failed');
    } finally {
      setIsSmartAiScanning(false);
    }
  }, [
    renderedPage,
    isSmartAiScanning,
    pan.x,
    pan.y,
    zoom,
    viewportSize.width,
    viewportSize.height,
    doc?.sourceType,
    activeDwgScene,
    cadDarkMode,
    cadLineWeight,
    hiddenLayerIndices,
    cadTextAnnotationsList,
    dwgLayers,
    language,
    showToast,
    t,
    setIsSmartAiScanning,
    setSmartScanAiOverlay,
  ]);

  return {
    placeDuctPointWithMode,
    handleFinishSmartDuctRun,
    handleBranchFromVertex,
    handleRunBulkDuctScan,
    handleCaptureDuctLayerRuns,
    handleTraceDuctZoneNetwork,
    commitTracedGiantDuct,
    activeRunNearbySymbols,
    handleCountMatchingSmartSymbol,
    handleAttachSymbolOrNearbyToRun,
    handleTraceFullLineWithBranches,
    handleRunSmartAiViewportAssist,
  };
}
