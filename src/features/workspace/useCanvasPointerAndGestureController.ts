import React, { useCallback, useEffect, useRef } from 'react';
import type {
  AiRecognizedShapeItem,
  AppLanguage,
  CadLayerInfo,
  DuctCenterlineSnapResult,
  DuctCorridorBoundary,
  DuctFittingGroupRow,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSmartCursorGuide,
  DuctSnapMode,
  DuctVertexEvent,
  FastRecognizedLineResult,
  GiantDuctTraceResult,
  InspectedVectorTarget,
  MeasurementItem,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  RenderedPage,
  SmartDetectedHvacSymbol,
  SnapResult,
  SymbolMatchResult,
  ToolMode,
  UserPreferences,
  WorkspaceSnapshot,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import type { DwgScene } from '../../utils/dwgEngine';
import type { LoadedDocument } from '../../utils/pdfEngine';
import type {
  CadArcElbowHit,
  CadViewportElbowHighlight,
} from '../../utils/smartDuctPathEngine';
import {
  computeElbowArcLengthMm,
  insertVertexInDuctRun,
} from '../../utils/smartDuctPathEngine';
import {
  findHitDuctSegmentIndex,
  findHitTarget,
  findSegmentMidpointHandle,
  getScaleFactorPerHeight,
  HitTarget,
  solveCircularArcFromThreePoints,
} from '../../utils/geometry';
import {
  findHoveredVectorSegment,
  findHoveredVectorShape,
  findLayerAtCanvasPoint,
  HoveredVectorShapeHit,
} from '../../utils/snapEngine';
import { recognizeFastLineChain, traceGiantDuctLine } from '../../utils/hvacDuctTakeoff';
import { resolveSnapToGeometryCenterline } from '../../utils/ductCenterlineEngine';
import { findMatchingSymbolsAcrossDrawing } from '../../utils/hvacFittingsAndSizesEngine';
import { resolveDuctSnapPolicy } from '../../utils/ductSnapAndReducer';
import type {
  ClearanceProbeResult,
  LockedClearanceSource,
} from '../../utils/clearanceMeasureEngine';
import type { SmartDuctDraftMetaState } from '../../components/SmartDuctRunHud';
import type { FocusedVertexTarget } from '../ductTool/useDuctToolState';
import type { DuctLeaderPickTargetState } from '../ductTool/useDuctAiAndLeaderActions';
import type { MergedSmartViewportState } from '../ductTool/useDuctViewportScanners';
import {
  resolveDuctElbowSnapTarget,
  resolveDuctHoverAiming,
} from '../ductTool/ductAimingHelpers';
import type { PendingQuickScaleState } from './useMeasurementAndCalibrationTools';
import { cloneSnapshot, TOOL_COLORS } from './workspaceConstants';

export interface ContextMenuState {
  x: number;
  y: number;
  target: HitTarget | null;
  mode: 'DRAWING' | 'PENDING_SCALE' | 'SCALE' | 'MEASUREMENT' | 'VECTOR';
  vectorTarget?: InspectedVectorTarget;
}

export interface UseCanvasPointerAndGestureControllerParams {
  projectId: string;
  pageCount: number;
  currentPageIndex: number;
  language: AppLanguage;
  doc: LoadedDocument | null;
  renderedPage: RenderedPage | null;
  activeDwgScene: DwgScene | null | undefined;
  dwgLayers: CadLayerInfo[];
  hiddenLayerIndices: ReadonlySet<number>;
  calibrations: Record<number, PageCalibration | undefined>;
  currentCalibration: PageCalibration | undefined;
  measurements: MeasurementItem[];
  currentPageMeasurements: MeasurementItem[];
  selectedId: string | null;
  selectedMeasurement: MeasurementItem | null;
  isScaleSelected: boolean;
  activeTool: ToolMode;
  ductDrawMode: 'P2P' | 'AUTO';
  ductSnapMode: DuctSnapMode;
  ductPlacementMode: DuctPlacementMode;
  ductStopAtCrossLines: boolean;
  ductShapeManuallyLocked: boolean;
  ductDraftMeta: SmartDuctDraftMetaState;
  draftPoints: NormalizedPoint[];
  draftSegmentCurves: DuctSegmentCurve[];
  ductDraftSegments: DuctSegmentSpec[];
  ductVertexOverrides: Record<number, Partial<DuctVertexEvent>>;
  editingDuctMeasurement: MeasurementItem | null;
  pendingArcApex: NormalizedPoint | null;
  pendingQuickScale: PendingQuickScaleState | null;
  pendingCalModal: { p1: NormalizedPoint; p2: NormalizedPoint; isEditExisting: boolean } | null;
  isExportOpen: boolean;
  focusedVertex: FocusedVertexTarget | null;
  applyScaleToAllPages: boolean;
  snapEnabled: boolean;
  geometrySnapEnabled: boolean;
  orthoEnabled: boolean;
  chainMode: boolean;
  hoverMeasureEnabled: boolean;
  shiftHeld: boolean;
  isCrosshairActive: boolean;
  isLayerPickerActive: boolean;
  isSymbolMatchMode: boolean;
  isAiTapMode: boolean;
  isAiTraceMode: boolean;
  isDuctBoxScanMode: boolean;
  ductMarqueePurpose: 'SCAN' | 'ZONE_NETWORK';
  ductBoxMarqueeRect: NormalizedRect | null;
  tagReadMarqueeRect: NormalizedRect | null;
  ductLeaderPickTarget: DuctLeaderPickTargetState | null;
  quickEditSegPopover: { segIdx: number; clientX: number; clientY: number } | null;
  isDraggingAnyHandle: boolean;
  isCoarsePointer: boolean;
  lastPointerType: 'mouse' | 'touch' | 'pen';
  zoom: number;
  fitScale: number;
  minZoomScale: number;
  maxZoomScale: number;
  viewportRef: React.RefObject<HTMLDivElement | null>;
  liveTransformRef: React.MutableRefObject<{ zoom: number; panX: number; panY: number }>;
  wheelIdleTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  hoverRafRef: React.MutableRefObject<number | null>;
  latestHoverProbeRef: React.MutableRefObject<{
    rawNorm: NormalizedPoint;
    clientX: number;
    clientY: number;
    isTouchOrPen: boolean;
    useOrtho: boolean;
  } | null>;
  runHoverDetectionsAtRef: React.MutableRefObject<
    (rawNorm: NormalizedPoint, isTouchOrPen: boolean, useOrtho: boolean) => unknown
  >;
  wasPinchingRef: React.MutableRefObject<boolean>;
  isGesturingFastRef: React.MutableRefObject<boolean>;
  isPanningGestureRef: React.MutableRefObject<boolean>;
  touchHoldTimerRef: React.MutableRefObject<ReturnType<typeof setTimeout> | null>;
  touchAimStateRef: React.MutableRefObject<{
    norm: NormalizedPoint;
    snap: SnapResult | null;
    screenX: number;
    screenY: number;
  } | null>;
  ductBoxMarqueeRef: React.MutableRefObject<{ startNorm: NormalizedPoint } | null>;
  tagReadMarqueeRef: React.MutableRefObject<{
    startNorm: NormalizedPoint;
    startClientX: number;
    startClientY: number;
  } | null>;
  liveDuctLineInfoRef: React.MutableRefObject<DuctLineInfoSnapshot | null>;
  activeDuctSmartGuide: DuctSmartCursorGuide | null;
  viewportCadElbows: CadViewportElbowHighlight[];
  mergedSmartViewport: MergedSmartViewportState;
  hoveredGiantDuct: GiantDuctTraceResult | null;
  hoveredCenterline: DuctCenterlineSnapResult | null;
  hoveredCadArc: { hit: CadArcElbowHit; label: string } | null;
  hoveredDuctGuide: DuctSmartCursorGuide | null;
  clearTouchHoldTimer: () => void;
  clientToNorm: (clientX: number, clientY: number) => NormalizedPoint | null;
  getFastRecognitionPool: (seedNorm: NormalizedPoint) => PdfVectorSegment[];
  resolveSmartPoint: (
    rawNorm: NormalizedPoint,
    anchor: NormalizedPoint | null,
    allowSnap: boolean,
    allowOrtho: boolean
  ) => { point: NormalizedPoint; snap: SnapResult | null };
  getLayerLabel: (layerIndex?: number) => string;
  formatWidthNormText: (widthNormIso: number) => string;
  commitViewportTransform: (
    nextZoom: number,
    nextPanX: number,
    nextPanY: number,
    fastGesture: boolean
  ) => void;
  fitView: () => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  pushUndoSnapshot: (snap?: WorkspaceSnapshot) => void;
  handleUndo: () => void;
  handleRedo: () => void;
  commitDistance: (p1: NormalizedPoint, p2: NormalizedPoint, label?: string) => void;
  commitPolylineDistance: (
    pts: NormalizedPoint[],
    label?: string,
    colorOverride?: string,
    ductMeta?: DuctRunMetadata
  ) => string | null;
  commitArea: (pts: NormalizedPoint[], label?: string) => void;
  commitToolPointAt: (
    pt: NormalizedPoint,
    opts?: {
      arcHit?: CadArcElbowHit | null;
      centerlineWidthIso?: number;
      stopBoundary?: DuctCorridorBoundary | null;
    }
  ) => void;
  handleCommitCrosshairPoint: () => void;
  runClearanceProbeAt: (rawNorm: NormalizedPoint) => ClearanceProbeResult | null;
  handleClearanceActionAt: (rawNorm: NormalizedPoint) => void;
  handleFinishSmartDuctRun: () => void;
  handleSnapDuctToStopLine: () => void;
  handleNudgeVertex: (
    scope: 'DRAFT' | 'MEASUREMENT',
    vertexIndex: number,
    dxScreenPx: number,
    dyScreenPx: number,
    itemId?: string
  ) => void;
  handleDeleteVertex: (
    scope: 'DRAFT' | 'MEASUREMENT',
    vertexIndex: number,
    itemId?: string
  ) => void;
  handleDeleteById: (id: string) => void;
  handleClearCalibration: (clearAllPages?: boolean) => void;
  resetDuctDraftState: () => void;
  focusDuctSegmentForQuickEdit: (
    segmentIndex: number,
    anchorScreen: { x: number; y: number },
    overrideItem?: MeasurementItem
  ) => void;
  placeDuctPointWithMode: (
    pt: NormalizedPoint,
    arcHit: CadArcElbowHit | null,
    centerlineWidthIso?: number,
    stopBoundary?: DuctCorridorBoundary | null
  ) => void;
  commitTracedGiantDuct: (trace: GiantDuctTraceResult) => void;
  applyDuctLineInfoToDraft: (
    info: DuctLineInfoSnapshot,
    opts?: { forceIfDetected?: boolean }
  ) => void;
  handleTraceDuctZoneNetwork: (boundsRect: NormalizedRect) => void;
  handleRunBulkDuctScan: (opts: { boundsRect?: NormalizedRect }) => void;
  handlePickLeaderTagAtPoint: (pt: NormalizedPoint, shiftKey?: boolean) => Promise<void>;
  handlePickLeaderTagInBox: (box: NormalizedRect, shiftKey?: boolean) => Promise<void>;
  handleRunAiTracePath: (tapNorm: NormalizedPoint) => Promise<void>;
  handleRunAiLineSelection: (tapNorm?: NormalizedPoint | null) => Promise<void>;
  setShiftHeld: React.Dispatch<React.SetStateAction<boolean>>;
  setCurrentPageIndex: React.Dispatch<React.SetStateAction<number>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolMode>>;
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  setDraftSegmentCurves: React.Dispatch<React.SetStateAction<DuctSegmentCurve[]>>;
  setDuctDraftSegments: React.Dispatch<React.SetStateAction<DuctSegmentSpec[]>>;
  setDuctVertexOverrides: React.Dispatch<
    React.SetStateAction<Record<number, Partial<DuctVertexEvent>>>
  >;
  setFocusedVertex: React.Dispatch<React.SetStateAction<FocusedVertexTarget | null>>;
  setQuickEditSegPopover: React.Dispatch<
    React.SetStateAction<{ segIdx: number; clientX: number; clientY: number } | null>
  >;
  setPendingQuickScale: React.Dispatch<React.SetStateAction<PendingQuickScaleState | null>>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsScaleSelected: React.Dispatch<React.SetStateAction<boolean>>;
  setCalibrations: React.Dispatch<
    React.SetStateAction<Record<number, PageCalibration | undefined>>
  >;
  setMeasurements: React.Dispatch<React.SetStateAction<MeasurementItem[]>>;
  setContextMenu: React.Dispatch<React.SetStateAction<ContextMenuState | null>>;
  setIsCommandsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsMobileMoreOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsMobileAssistsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsStyleMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsQuantitiesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsLayersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsDuctOrderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setHoveredGiantDuct: React.Dispatch<React.SetStateAction<GiantDuctTraceResult | null>>;
  setHoveredCenterline: React.Dispatch<React.SetStateAction<DuctCenterlineSnapResult | null>>;
  setHoveredDuctGuide: React.Dispatch<React.SetStateAction<DuctSmartCursorGuide | null>>;
  setLockedClearanceSource: React.Dispatch<React.SetStateAction<LockedClearanceSource | null>>;
  setLiveClearanceProbe: React.Dispatch<React.SetStateAction<ClearanceProbeResult | null>>;
  setIsAiPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsAiSelectOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsAiTapMode: React.Dispatch<React.SetStateAction<boolean>>;
  setIsAiTraceMode: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctLeaderPickTarget: React.Dispatch<React.SetStateAction<DuctLeaderPickTargetState | null>>;
  setAiScannedShapes: React.Dispatch<React.SetStateAction<AiRecognizedShapeItem[]>>;
  setAiScannedSummary: React.Dispatch<React.SetStateAction<string | null>>;
  setIsPageNavOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsZoomPresetsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsDisplayMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsGesturingFast: React.Dispatch<React.SetStateAction<boolean>>;
  setIsPanningGesture: React.Dispatch<React.SetStateAction<boolean>>;
  setHoverNorm: React.Dispatch<React.SetStateAction<NormalizedPoint | null>>;
  setSnapInfo: React.Dispatch<React.SetStateAction<SnapResult | null>>;
  setHoveredShape: React.Dispatch<React.SetStateAction<HoveredVectorShapeHit | null>>;
  setHoveredSmartSymbol: React.Dispatch<React.SetStateAction<SmartDetectedHvacSymbol | null>>;
  setDuctDraftMeta: React.Dispatch<React.SetStateAction<SmartDuctDraftMetaState>>;
  setHoveredCadArc: React.Dispatch<
    React.SetStateAction<{ hit: CadArcElbowHit; label: string } | null>
  >;
  setHoveredCadElbow: React.Dispatch<
    React.SetStateAction<{ hit: CadViewportElbowHighlight; label: string } | null>
  >;
  setHoveredSegment: React.Dispatch<
    React.SetStateAction<{
      segment: PdfVectorSegment;
      distPx: number;
      t: number;
      recognizedChain?: FastRecognizedLineResult | null;
    } | null>
  >;
  setCanvasHoveredMeasurementId: React.Dispatch<React.SetStateAction<string | null>>;
  setTouchAimState: React.Dispatch<
    React.SetStateAction<{
      norm: NormalizedPoint;
      snap: SnapResult | null;
      screenX: number;
      screenY: number;
    } | null>
  >;
  setLastPointerType: React.Dispatch<React.SetStateAction<'mouse' | 'touch' | 'pen'>>;
  setHoverScreen: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>;
  setIsPointerDownOnCanvas: React.Dispatch<React.SetStateAction<boolean>>;
  setIsDraggingAnyHandle: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctBoxMarqueeRect: React.Dispatch<React.SetStateAction<NormalizedRect | null>>;
  setTagReadMarqueeRect: React.Dispatch<React.SetStateAction<NormalizedRect | null>>;
  setPickedLayerIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setIsLayerPickerActive: React.Dispatch<React.SetStateAction<boolean>>;
  setIsSymbolMatchMode: React.Dispatch<React.SetStateAction<boolean>>;
  setSymbolMatchResult: React.Dispatch<React.SetStateAction<SymbolMatchResult | null>>;
  setHighlightedFittingGroup: React.Dispatch<React.SetStateAction<DuctFittingGroupRow | null>>;
  showToast: (
    msg: string,
    action?: { label: string; layerIndex: number } | null
  ) => void;
}

export function useCanvasPointerAndGestureController(
  p: UseCanvasPointerAndGestureControllerParams
) {
  const t = TRANSLATIONS[p.language];

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    zoom: number;
    pan: { x: number; y: number };
    midX: number;
    midY: number;
  } | null>(null);
  const pendingGestureRef = useRef<{
    startClientX: number;
    startClientY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  } | null>(null);
  const dragHandleRef = useRef<{
    target:
      | HitTarget
      | { kind: 'DRAFT_VERTEX'; pointIndex: number }
      | { kind: 'DRAFT_ARC_APEX'; segmentIndex: number }
      | { kind: 'MEASUREMENT_ARC_APEX'; itemId: string; segmentIndex: number }
      | {
          kind: 'PENDING_MIDPOINT_SPLIT';
          scope: 'DRAFT' | 'MEASUREMENT';
          itemId?: string;
          segmentIndex: number;
          point: NormalizedPoint;
          isDuct: boolean;
        };
    beforeSnapshot: WorkspaceSnapshot;
    moved: boolean;
    downScreen?: { x: number; y: number };
    closeAreaOnClick?: boolean;
  } | null>(null);
  const dragPendingScaleRef = useRef<{ endpointIndex: 0 | 1 } | null>(null);
  const spacePressedRef = useRef(false);
  const lastWheelOrPinchAtRef = useRef(0);
  const pointerDownAtRef = useRef(0);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  const minZoomRef = useRef(p.minZoomScale);
  minZoomRef.current = p.minZoomScale;
  const maxZoomRef = useRef(p.maxZoomScale);
  maxZoomRef.current = p.maxZoomScale;

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') p.setShiftHeld(true);
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT';
      if (inInput) {
        if (
          e.key === 'Enter' &&
          target?.tagName !== 'TEXTAREA' &&
          target?.closest('[data-testid="smart-duct-run-hud"]') &&
          ((p.activeTool === 'DUCT' && p.draftPoints.length >= 2) ||
            (p.editingDuctMeasurement && p.editingDuctMeasurement.points.length >= 2))
        ) {
          e.preventDefault();
          target.blur();
          p.handleFinishSmartDuctRun();
        }
        return;
      }

      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        spacePressedRef.current = true;
      } else if ((e.metaKey || e.ctrlKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) p.handleRedo();
        else p.handleUndo();
      } else if (e.key === 'Escape') {
        p.resetDuctDraftState();
        p.setPendingQuickScale(null);
        p.setSelectedId(null);
        p.setIsScaleSelected(false);
        p.setContextMenu(null);
        p.setIsCommandsOpen(false);
        p.setIsMobileMoreOpen(false);
        p.setIsMobileAssistsOpen(false);
        p.setIsStyleMenuOpen(false);
        p.setIsQuantitiesOpen(false);
        p.setIsLayersOpen(false);
        p.setIsDuctOrderOpen(false);
        p.setHoveredGiantDuct(null);
        p.setHoveredCenterline(null);
        p.setHoveredDuctGuide(null);
        p.setLockedClearanceSource(null);
        p.setLiveClearanceProbe(null);
        p.setIsAiPanelOpen(false);
        p.setIsAiSelectOpen(false);
        p.setIsAiTapMode(false);
        p.setIsAiTraceMode(false);
        p.setDuctLeaderPickTarget(null);
        p.setAiScannedShapes([]);
        p.setAiScannedSummary(null);
        p.setIsPageNavOpen(false);
        p.setIsZoomPresetsOpen(false);
        p.setIsDisplayMenuOpen(false);
      } else if (
        e.key === 'Tab' &&
        p.activeTool === 'DUCT' &&
        p.ductDrawMode === 'P2P' &&
        p.activeDuctSmartGuide
      ) {
        e.preventDefault();
        p.handleSnapDuctToStopLine();
      } else if (e.key === 'PageDown' && p.pageCount > 1) {
        e.preventDefault();
        p.setCurrentPageIndex((pg) => Math.min(p.pageCount - 1, pg + 1));
      } else if (e.key === 'PageUp' && p.pageCount > 1) {
        e.preventDefault();
        p.setCurrentPageIndex((pg) => Math.max(0, pg - 1));
      } else if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
        if (p.isCrosshairActive) {
          e.preventDefault();
          p.handleCommitCrosshairPoint();
        }
      } else if (e.key === 'Enter') {
        if (p.activeTool === 'AREA' && p.draftPoints.length >= 3) {
          e.preventDefault();
          p.commitArea(p.draftPoints);
        } else if (
          (p.activeTool === 'DUCT' && p.draftPoints.length >= 2) ||
          (p.editingDuctMeasurement && p.editingDuctMeasurement.points.length >= 2)
        ) {
          e.preventDefault();
          p.handleFinishSmartDuctRun();
        } else if (p.isCrosshairActive) {
          e.preventDefault();
          p.handleCommitCrosshairPoint();
        } else if (p.activeTool === 'DISTANCE' && p.draftPoints.length > 0) {
          e.preventDefault();
          p.setDraftPoints([]);
        }
      } else if (
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown' ||
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight'
      ) {
        const targetScope: {
          scope: 'DRAFT' | 'MEASUREMENT';
          vertexIndex: number;
          itemId?: string;
        } | null =
          p.focusedVertex ??
          (p.draftPoints.length > 0
            ? { scope: 'DRAFT', vertexIndex: p.draftPoints.length - 1 }
            : p.selectedMeasurement &&
                p.selectedMeasurement.type !== 'NOTE' &&
                p.selectedMeasurement.points.length > 0
              ? {
                  scope: 'MEASUREMENT',
                  itemId: p.selectedMeasurement.id,
                  vertexIndex: p.selectedMeasurement.points.length - 1,
                }
              : null);
        if (targetScope) {
          e.preventDefault();
          const step = e.shiftKey ? 5 : 1;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          p.handleNudgeVertex(
            targetScope.scope,
            targetScope.vertexIndex,
            dx,
            dy,
            targetScope.itemId
          );
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (p.focusedVertex) {
          if (p.focusedVertex.scope === 'DRAFT') {
            const minPts = p.activeTool === 'AREA' || p.activeTool === 'ANGLE' ? 3 : 2;
            if (p.draftPoints.length > minPts) {
              e.preventDefault();
              p.handleDeleteVertex('DRAFT', p.focusedVertex.vertexIndex);
              return;
            }
          } else if (p.focusedVertex.scope === 'MEASUREMENT' && p.focusedVertex.itemId) {
            const targetMeas = p.measurements.find((m) => m.id === p.focusedVertex?.itemId);
            const minPts =
              targetMeas?.type === 'AREA' || targetMeas?.type === 'ANGLE' ? 3 : 2;
            if (targetMeas && targetMeas.points.length > minPts) {
              e.preventDefault();
              p.handleDeleteVertex(
                'MEASUREMENT',
                p.focusedVertex.vertexIndex,
                p.focusedVertex.itemId
              );
              return;
            }
          }
        }
        if (p.selectedId) {
          e.preventDefault();
          p.handleDeleteById(p.selectedId);
        } else if (p.isScaleSelected && p.currentCalibration) {
          e.preventDefault();
          p.handleClearCalibration(p.applyScaleToAllPages);
        }
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (k === 'v') {
          p.setActiveTool('PAN');
          p.setPendingQuickScale(null);
          p.resetDuctDraftState();
        } else if (k === 's') {
          p.setActiveTool('SCALE');
          p.setPendingQuickScale(null);
          p.resetDuctDraftState();
        } else if (k === 'd') {
          p.setActiveTool('DISTANCE');
          p.setPendingQuickScale(null);
          p.resetDuctDraftState();
        } else if (k === 'k') {
          p.setActiveTool('CLEARANCE');
          p.setPendingQuickScale(null);
          p.resetDuctDraftState();
          p.setLockedClearanceSource(null);
          p.setLiveClearanceProbe(null);
        } else if (k === 'g') {
          p.setActiveTool('DUCT');
          p.setPendingQuickScale(null);
          p.resetDuctDraftState();
        } else if (k === 'a') {
          p.setActiveTool('ANGLE');
          p.setPendingQuickScale(null);
          p.resetDuctDraftState();
        } else if (k === 'r') {
          p.setActiveTool('AREA');
          p.setPendingQuickScale(null);
          p.resetDuctDraftState();
        } else if (k === 'n') {
          p.setActiveTool('NOTE');
          p.setPendingQuickScale(null);
          p.resetDuctDraftState();
        } else if (k === 'm') {
          p.onUpdatePreferences({ snapEnabled: !p.snapEnabled });
        } else if (k === 'o') {
          p.onUpdatePreferences({ orthoEnabled: !p.orthoEnabled });
        } else if (k === 'c') {
          p.onUpdatePreferences({ chainMode: !p.chainMode });
        } else if (k === 'j') {
          p.onUpdatePreferences({ geometrySnapEnabled: !p.geometrySnapEnabled });
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') p.setShiftHeld(false);
      if (e.code === 'Space') spacePressedRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    p.activeTool,
    p.ductDrawMode,
    p.activeDuctSmartGuide,
    p.handleSnapDuctToStopLine,
    p.draftPoints,
    p.editingDuctMeasurement,
    p.focusedVertex,
    p.selectedMeasurement,
    p.measurements,
    p.selectedId,
    p.isScaleSelected,
    p.currentCalibration,
    p.applyScaleToAllPages,
    p.snapEnabled,
    p.geometrySnapEnabled,
    p.orthoEnabled,
    p.chainMode,
    p.isCrosshairActive,
    p.handleCommitCrosshairPoint,
    p.handleFinishSmartDuctRun,
    p.handleDeleteVertex,
    p.handleNudgeVertex,
    p.resetDuctDraftState,
    p.handleUndo,
    p.handleRedo,
    p.commitArea,
    p.handleDeleteById,
    p.handleClearCalibration,
    p.onUpdatePreferences,
    p.pageCount,
  ]);

  // Wheel Zoom, Presets & Pan-to-Normalized
  const zoomBy = useCallback(
    (factor: number) => {
      if (!p.viewportRef.current) return;
      const cx = p.viewportRef.current.clientWidth / 2;
      const cy = p.viewportRef.current.clientHeight / 2;
      const cur = p.liveTransformRef.current;
      const nextZoom = Math.max(
        p.minZoomScale,
        Math.min(p.maxZoomScale, cur.zoom * factor)
      );
      const ratio = nextZoom / cur.zoom;
      p.commitViewportTransform(
        nextZoom,
        cx - (cx - cur.panX) * ratio,
        cy - (cy - cur.panY) * ratio,
        false
      );
    },
    [p.viewportRef, p.liveTransformRef, p.minZoomScale, p.maxZoomScale, p.commitViewportTransform]
  );

  const setZoomPreset = useCallback(
    (fitMultiplier: number) => {
      if (!p.viewportRef.current) return;
      const cx = p.viewportRef.current.clientWidth / 2;
      const cy = p.viewportRef.current.clientHeight / 2;
      const cur = p.liveTransformRef.current;
      const nextZoom = Math.max(
        p.minZoomScale,
        Math.min(p.maxZoomScale, p.fitScale * fitMultiplier)
      );
      const ratio = nextZoom / cur.zoom;
      p.commitViewportTransform(
        nextZoom,
        cx - (cx - cur.panX) * ratio,
        cy - (cy - cur.panY) * ratio,
        false
      );
      p.setIsZoomPresetsOpen(false);
    },
    [
      p.viewportRef,
      p.liveTransformRef,
      p.fitScale,
      p.minZoomScale,
      p.maxZoomScale,
      p.commitViewportTransform,
      p.setIsZoomPresetsOpen,
    ]
  );

  const handlePanToNormalized = useCallback(
    (nx: number, ny: number) => {
      if (!p.renderedPage || !p.viewportRef.current) return;
      const vw = p.viewportRef.current.clientWidth;
      const vh = p.viewportRef.current.clientHeight;
      const curZoom = p.liveTransformRef.current.zoom;
      p.commitViewportTransform(
        curZoom,
        vw / 2 - nx * p.renderedPage.width * curZoom,
        vh / 2 - ny * p.renderedPage.height * curZoom,
        false
      );
    },
    [p.renderedPage, p.viewportRef, p.liveTransformRef, p.commitViewportTransform]
  );

  useEffect(() => {
    const el = p.viewportRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      lastWheelOrPinchAtRef.current = performance.now();
      if (pendingGestureRef.current) {
        pendingGestureRef.current.moved = true;
      }
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;

      const cur = p.liveTransformRef.current;
      const factor = Math.max(0.75, Math.min(1.35, Math.exp(-e.deltaY * 0.0018)));
      const nextZoom = Math.max(minZoomRef.current, Math.min(maxZoomRef.current, cur.zoom * factor));
      const scaleRatio = nextZoom / cur.zoom;

      p.isGesturingFastRef.current = true;
      p.setIsGesturingFast(true);
      if (p.wheelIdleTimerRef.current !== null) {
        clearTimeout(p.wheelIdleTimerRef.current);
      }
      p.wheelIdleTimerRef.current = setTimeout(() => {
        p.wheelIdleTimerRef.current = null;
        p.isGesturingFastRef.current = false;
        p.setIsGesturingFast(false);
        lastWheelOrPinchAtRef.current = performance.now();
        const settled = p.liveTransformRef.current;
        p.commitViewportTransform(settled.zoom, settled.panX, settled.panY, false);
      }, 140);

      p.commitViewportTransform(
        nextZoom,
        cx - (cx - cur.panX) * scaleRatio,
        cy - (cy - cur.panY) * scaleRatio,
        true
      );
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [p.viewportRef, p.liveTransformRef, p.isGesturingFastRef, p.wheelIdleTimerRef, p.commitViewportTransform, p.setIsGesturingFast]);

  const runHoverDetectionsAt = useCallback(
    (rawNorm: NormalizedPoint, isTouchOrPen: boolean, useOrtho: boolean) => {
      if (!p.renderedPage) {
        return {
          point: rawNorm,
          snap: null as SnapResult | null,
          arcHit: null as CadArcElbowHit | null,
        };
      }
      const anchor = p.draftPoints.length > 0 ? p.draftPoints[p.draftPoints.length - 1] : null;
      const pageScreenW = p.renderedPage.width * p.zoom;
      const pageScreenH = p.renderedPage.height * p.zoom;
      const ductPolicy =
        p.activeTool === 'DUCT'
          ? resolveDuctSnapPolicy({
              ductSnapMode: p.ductSnapMode,
              ductPlacementMode: p.ductPlacementMode,
              shiftHeld: p.shiftHeld,
              globalOrthoEnabled: useOrtho,
              pageScreenH,
              isCoarsePointer: isTouchOrPen,
            })
          : null;
      const shouldSnap =
        p.activeTool === 'DUCT'
          ? Boolean(ductPolicy?.allowBackgroundCadSnap || ductPolicy?.allowUserVertexSnap)
          : p.activeTool !== 'PAN' && p.activeTool !== 'CLEARANCE' && p.snapEnabled;
      const { point: smartPt, snap } = p.resolveSmartPoint(
        rawNorm,
        anchor,
        shouldSnap,
        p.activeTool !== 'PAN' &&
          p.activeTool !== 'CLEARANCE' &&
          (ductPolicy ? ductPolicy.useOrtho : useOrtho)
      );
      p.setHoverNorm(smartPt);
      p.setSnapInfo(snap);

      const hoverShapeAllowed =
        !p.isLayerPickerActive &&
        !p.isAiTapMode &&
        !p.isAiTraceMode &&
        p.draftPoints.length === 0 &&
        !p.pendingQuickScale &&
        (p.renderedPage.vectorShapes?.length ?? 0) > 0 &&
        ((p.hoverMeasureEnabled && p.activeTool === 'PAN') ||
          p.activeTool === 'DISTANCE' ||
          p.activeTool === 'AREA');
      if (hoverShapeAllowed) {
        const sHit = findHoveredVectorShape(
          rawNorm,
          p.renderedPage.vectorShapes,
          pageScreenW,
          pageScreenH,
          isTouchOrPen ? 18 : 12,
          p.hiddenLayerIndices,
          p.activeTool === 'AREA' || p.activeTool === 'PAN'
        );
        p.setHoveredShape(sHit);
      } else {
        p.setHoveredShape(null);
      }

      const needLinePool =
        p.hoverMeasureEnabled ||
        p.geometrySnapEnabled ||
        p.activeTool === 'DISTANCE' ||
        p.activeTool === 'SCALE' ||
        p.activeTool === 'DUCT' ||
        p.activeTool === 'CLEARANCE';
      const fastPool = needLinePool ? p.getFastRecognitionPool(rawNorm) : [];
      const fastSpatial =
        fastPool === p.renderedPage.vectorSegments ? p.renderedPage.spatialIndex : undefined;
      const aspect = p.renderedPage.width / Math.max(1, p.renderedPage.height);

      const {
        giantHit,
        closestSymbol,
        nextCenterline,
        nextGuide,
        arcHit,
        miterElbowHit,
        nextCadArc,
        nextCadElbow,
      } = resolveDuctHoverAiming({
        rawNorm,
        anchor,
        snap,
        aspect,
        pageScreenH,
        isTouchOrPen,
        isLayerPickerActive: p.isLayerPickerActive,
        isAiTapMode: p.isAiTapMode,
        isAiTraceMode: p.isAiTraceMode,
        pendingQuickScale: Boolean(p.pendingQuickScale),
        activeTool: p.activeTool,
        ductDrawMode: p.ductDrawMode,
        ductPlacementMode: p.ductPlacementMode,
        ductSnapMode: p.ductSnapMode,
        ductStopAtCrossLines: p.ductStopAtCrossLines,
        geometrySnapEnabled: p.geometrySnapEnabled,
        hoverMeasureEnabled: p.hoverMeasureEnabled,
        draftPointsLength: p.draftPoints.length,
        fastPool,
        fastSpatial,
        curvePrimitives: p.renderedPage.curvePrimitives,
        sourceCanvas: p.renderedPage.canvas,
        currentCalibration: p.currentCalibration,
        hiddenLayerIndices: p.hiddenLayerIndices,
        ductPolicy,
        viewportCadElbows: p.viewportCadElbows,
        mergedSymbols: p.mergedSmartViewport.symbols,
        ductShape: p.ductDraftMeta.shape,
        ductWidthMmStr: p.ductDraftMeta.widthMm,
        ductDiameterMmStr: p.ductDraftMeta.diameterMm,
        elbowRadiusMode: p.ductDraftMeta.elbowRadiusMode,
      });

      p.setHoveredGiantDuct(giantHit);
      p.setHoveredSmartSymbol(p.activeTool === 'DUCT' ? closestSymbol : null);
      if (
        p.activeTool === 'DUCT' &&
        giantHit?.detectedShape &&
        !p.ductShapeManuallyLocked &&
        p.draftPoints.length === 0 &&
        !p.editingDuctMeasurement &&
        p.ductDraftMeta.shape !== giantHit.detectedShape
      ) {
        p.setDuctDraftMeta((prev) =>
          prev.shape === giantHit.detectedShape
            ? prev
            : { ...prev, shape: giantHit.detectedShape! }
        );
      }
      p.setHoveredCenterline(nextCenterline);
      p.setHoveredDuctGuide(nextGuide);
      p.setHoveredCadArc(nextCadArc);
      p.setHoveredCadElbow(nextCadElbow);

      if (
        (p.hoverMeasureEnabled || p.activeTool === 'DISTANCE' || p.activeTool === 'SCALE') &&
        fastPool.length > 0 &&
        !nextCenterline
      ) {
        const segHit = findHoveredVectorSegment(
          rawNorm,
          fastPool,
          pageScreenW,
          pageScreenH,
          isTouchOrPen ? 18 : 13,
          fastSpatial,
          p.hiddenLayerIndices
        );
        if (segHit) {
          const recognizedChain = recognizeFastLineChain(fastPool, rawNorm, {
            aspectRatio: aspect,
            seedSegment: segHit.segment,
            hiddenLayerIndices: p.hiddenLayerIndices,
            spatialIndex: fastSpatial,
          });
          p.setHoveredSegment({ ...segHit, recognizedChain });
        } else {
          p.setHoveredSegment(null);
        }
      } else {
        p.setHoveredSegment(null);
      }

      if (
        p.activeTool === 'PAN' &&
        !p.isDraggingAnyHandle &&
        !p.pendingQuickScale &&
        p.currentPageMeasurements.length > 0 &&
        p.currentPageMeasurements.length <= 2000
      ) {
        const mHit = findHitTarget(
          rawNorm,
          pageScreenW,
          pageScreenH,
          undefined,
          p.currentPageMeasurements,
          isTouchOrPen ? 18 : 12
        );
        p.setCanvasHoveredMeasurementId(
          mHit && (mHit.kind === 'MEASUREMENT_BODY' || mHit.kind === 'MEASUREMENT_HANDLE')
            ? mHit.itemId
            : null
        );
      } else {
        p.setCanvasHoveredMeasurementId(null);
      }

      if (
        p.activeTool === 'CLEARANCE' &&
        !p.isLayerPickerActive &&
        !p.isAiTapMode &&
        !p.isAiTraceMode &&
        !p.pendingQuickScale
      ) {
        p.setLiveClearanceProbe(p.runClearanceProbeAt(rawNorm));
      } else if (p.activeTool !== 'CLEARANCE') {
        p.setLiveClearanceProbe(null);
      }

      const resolvedPoint = arcHit
        ? arcHit.snapPoint
        : miterElbowHit
          ? miterElbowHit.snapPoint
          : smartPt;
      const resolvedSnap: SnapResult | null = arcHit
        ? {
            point: arcHit.snapPoint,
            kind: snap?.kind ?? 'EDGE',
            snappedSegment: snap?.snappedSegment,
            centerlineResult: snap?.centerlineResult,
            stopBoundary: snap?.stopBoundary,
            snappedArcSamples: arcHit.arcSamples,
            snappedArcSweepDeg: Math.round(arcHit.sweepDeg),
          }
        : miterElbowHit
          ? {
              point: miterElbowHit.snapPoint,
              kind: 'INTERSECTION',
              snappedSegment: snap?.snappedSegment,
              centerlineResult: snap?.centerlineResult,
              stopBoundary: snap?.stopBoundary,
              snappedArcSamples: miterElbowHit.arcSamples,
              snappedArcSweepDeg: Math.round(miterElbowHit.sweepDeg),
            }
          : snap;
      return { point: resolvedPoint, snap: resolvedSnap, arcHit };
    },
    [
      p.renderedPage,
      p.draftPoints,
      p.activeTool,
      p.snapEnabled,
      p.resolveSmartPoint,
      p.zoom,
      p.isLayerPickerActive,
      p.isAiTapMode,
      p.isAiTraceMode,
      p.pendingQuickScale,
      p.hoverMeasureEnabled,
      p.hiddenLayerIndices,
      p.geometrySnapEnabled,
      p.ductSnapMode,
      p.ductPlacementMode,
      p.shiftHeld,
      p.getFastRecognitionPool,
      p.viewportCadElbows,
      p.ductDrawMode,
      p.currentCalibration,
      p.ductStopAtCrossLines,
      p.ductDraftMeta.shape,
      p.ductDraftMeta.widthMm,
      p.ductDraftMeta.diameterMm,
      p.ductDraftMeta.elbowRadiusMode,
      p.isDraggingAnyHandle,
      p.currentPageMeasurements,
      p.mergedSmartViewport.symbols,
      p.ductShapeManuallyLocked,
      p.editingDuctMeasurement,
      p.runClearanceProbeAt,
    ]
  );

  useEffect(() => {
    p.runHoverDetectionsAtRef.current = runHoverDetectionsAt;
  }, [runHoverDetectionsAt, p.runHoverDetectionsAtRef]);
  p.runHoverDetectionsAtRef.current = runHoverDetectionsAt;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    p.setContextMenu(null);
    p.setIsCommandsOpen(false);
    p.setIsStyleMenuOpen(false);
    p.setIsMobileMoreOpen(false);
    p.setIsMobileAssistsOpen(false);
    p.setIsZoomPresetsOpen(false);
    p.setIsDisplayMenuOpen(false);
    if (e.button === 2) return;
    if (!p.renderedPage || p.pendingCalModal || p.isExportOpen) return;
    p.clearTouchHoldTimer();
    p.setTouchAimState(null);
    const pKind: 'mouse' | 'touch' | 'pen' =
      e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse';
    p.setLastPointerType(pKind);
    pointerDownAtRef.current = performance.now();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const isTouchOrPen = e.pointerType === 'touch' || e.pointerType === 'pen';
    const pendingTol = isTouchOrPen ? 34 : 24;
    const calTol = isTouchOrPen ? 32 : 22;
    const hitTol = isTouchOrPen ? 24 : 15;
    const midpointHitTol = isTouchOrPen ? 18 : 11;

    if (activePointersRef.current.size === 2) {
      p.clearTouchHoldTimer();
      p.setTouchAimState(null);
      lastWheelOrPinchAtRef.current = performance.now();
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = p.viewportRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
      const cur = p.liveTransformRef.current;
      pinchStartRef.current = {
        dist,
        zoom: cur.zoom,
        pan: { x: cur.panX, y: cur.panY },
        midX,
        midY,
      };
      p.wasPinchingRef.current = true;
      pendingGestureRef.current = null;
      dragHandleRef.current = null;
      dragPendingScaleRef.current = null;
      p.setIsDraggingAnyHandle(false);
      p.isPanningGestureRef.current = false;
      p.setIsPanningGesture(false);
      p.isGesturingFastRef.current = true;
      p.setIsGesturingFast(true);
      return;
    }

    const rawNorm = p.clientToNorm(e.clientX, e.clientY);
    const pageScreenW = p.renderedPage.width * p.liveTransformRef.current.zoom;
    const pageScreenH = p.renderedPage.height * p.liveTransformRef.current.zoom;

    if (rawNorm && (!isTouchOrPen || p.activeTool !== 'PAN')) {
      p.setHoverScreen({ x: e.clientX, y: e.clientY });
    }
    p.setIsPointerDownOnCanvas(true);

    if (e.button === 1 || spacePressedRef.current) {
      const cur = p.liveTransformRef.current;
      pendingGestureRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: cur.panX,
        startPanY: cur.panY,
        moved: false,
      };
      return;
    }

    if (p.isDuctBoxScanMode && rawNorm) {
      p.ductBoxMarqueeRef.current = { startNorm: rawNorm };
      p.setDuctBoxMarqueeRect({ x: rawNorm.x, y: rawNorm.y, w: 0, h: 0 });
      return;
    }

    if (p.ductLeaderPickTarget && rawNorm) {
      p.tagReadMarqueeRef.current = {
        startNorm: rawNorm,
        startClientX: e.clientX,
        startClientY: e.clientY,
      };
      p.setTagReadMarqueeRect(null);
      return;
    }

    if (p.pendingQuickScale && rawNorm) {
      const sx = rawNorm.x * pageScreenW;
      const sy = rawNorm.y * pageScreenH;
      const d1 = Math.hypot(
        sx - p.pendingQuickScale.p1.x * pageScreenW,
        sy - p.pendingQuickScale.p1.y * pageScreenH
      );
      const d2 = Math.hypot(
        sx - p.pendingQuickScale.p2.x * pageScreenW,
        sy - p.pendingQuickScale.p2.y * pageScreenH
      );
      if (Math.min(d1, d2) <= pendingTol) {
        dragPendingScaleRef.current = { endpointIndex: d1 <= d2 ? 0 : 1 };
        p.setIsDraggingAnyHandle(true);
        return;
      }
    }

    const canEditHandles =
      !p.isLayerPickerActive && !p.isSymbolMatchMode && !p.isAiTapMode && !p.isAiTraceMode;

    if (canEditHandles && rawNorm && p.draftPoints.length >= 1) {
      const sx = rawNorm.x * pageScreenW;
      const sy = rawNorm.y * pageScreenH;

      for (const sc of p.draftSegmentCurves) {
        if (sc.kind !== 'ELBOW_ARC' || !sc.apex) continue;
        const dApex = Math.hypot(sc.apex.x * pageScreenW - sx, sc.apex.y * pageScreenH - sy);
        if (dApex <= hitTol) {
          dragHandleRef.current = {
            target: { kind: 'DRAFT_ARC_APEX', segmentIndex: sc.segmentIndex },
            beforeSnapshot: cloneSnapshot(p.calibrations, p.measurements),
            moved: false,
            downScreen: { x: e.clientX, y: e.clientY },
          };
          p.setIsDraggingAnyHandle(true);
          return;
        }
      }

      let bestDraftIdx = -1;
      let bestDraftDist = hitTol;
      for (let i = 0; i < p.draftPoints.length; i++) {
        const d = Math.hypot(
          p.draftPoints[i].x * pageScreenW - sx,
          p.draftPoints[i].y * pageScreenH - sy
        );
        if (d <= bestDraftDist) {
          bestDraftDist = d;
          bestDraftIdx = i;
        }
      }
      if (bestDraftIdx >= 0) {
        p.setFocusedVertex({ scope: 'DRAFT', vertexIndex: bestDraftIdx });
        dragHandleRef.current = {
          target: { kind: 'DRAFT_VERTEX', pointIndex: bestDraftIdx },
          beforeSnapshot: cloneSnapshot(p.calibrations, p.measurements),
          moved: false,
          downScreen: { x: e.clientX, y: e.clientY },
          closeAreaOnClick:
            p.activeTool === 'AREA' && bestDraftIdx === 0 && p.draftPoints.length >= 3,
        };
        p.setIsDraggingAnyHandle(true);
        return;
      }

      if (p.draftPoints.length >= 2) {
        const midHit = findSegmentMidpointHandle(
          rawNorm,
          p.draftPoints,
          p.draftSegmentCurves,
          pageScreenW,
          pageScreenH,
          p.activeTool === 'AREA',
          midpointHitTol
        );
        if (midHit) {
          if (p.activeTool === 'DUCT') {
            dragHandleRef.current = {
              target: {
                kind: 'PENDING_MIDPOINT_SPLIT',
                scope: 'DRAFT',
                segmentIndex: midHit.segmentIndex,
                point: midHit.point,
                isDuct: true,
              },
              beforeSnapshot: cloneSnapshot(p.calibrations, p.measurements),
              moved: false,
              downScreen: { x: e.clientX, y: e.clientY },
            };
            p.setIsDraggingAnyHandle(true);
            return;
          }
          const manualEvs = Object.values(p.ductVertexOverrides).filter(
            (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined)
          );
          const insertedIndex = midHit.segmentIndex + 1;
          const ins = insertVertexInDuctRun(
            p.draftPoints,
            insertedIndex,
            midHit.point,
            manualEvs,
            p.draftSegmentCurves,
            p.ductDraftSegments
          );
          p.setDraftPoints(ins.points);
          p.setDraftSegmentCurves(ins.segmentCurves);
          p.setDuctDraftSegments(ins.segments);
          const nextOv: Record<number, Partial<DuctVertexEvent>> = {};
          for (const ev of ins.events) {
            nextOv[ev.vertexIndex] = ev;
          }
          p.setDuctVertexOverrides(nextOv);
          p.setFocusedVertex({ scope: 'DRAFT', vertexIndex: insertedIndex });
          dragHandleRef.current = {
            target: { kind: 'DRAFT_VERTEX', pointIndex: insertedIndex },
            beforeSnapshot: cloneSnapshot(p.calibrations, p.measurements),
            moved: true,
            downScreen: { x: e.clientX, y: e.clientY },
          };
          p.setIsDraggingAnyHandle(true);
          return;
        }
      }
    }

    if (canEditHandles && rawNorm) {
      if (p.currentCalibration) {
        const sx = rawNorm.x * pageScreenW;
        const sy = rawNorm.y * pageScreenH;
        const d1 = Math.hypot(
          sx - p.currentCalibration.p1.x * pageScreenW,
          sy - p.currentCalibration.p1.y * pageScreenH
        );
        const d2 = Math.hypot(
          sx - p.currentCalibration.p2.x * pageScreenW,
          sy - p.currentCalibration.p2.y * pageScreenH
        );
        if (Math.min(d1, d2) <= calTol) {
          p.setIsScaleSelected(true);
          p.setSelectedId(null);
          dragHandleRef.current = {
            target: {
              kind: 'CALIBRATION_HANDLE',
              itemId: p.currentCalibration.id,
              pointIndex: d1 <= d2 ? 0 : 1,
            },
            beforeSnapshot: cloneSnapshot(p.calibrations, p.measurements),
            moved: false,
            downScreen: { x: e.clientX, y: e.clientY },
          };
          p.setIsDraggingAnyHandle(true);
          return;
        }
      }

      const activeEditableMeas = p.selectedMeasurement ?? p.editingDuctMeasurement;
      if (activeEditableMeas?.ductMeta?.segmentCurves) {
        const sx = rawNorm.x * pageScreenW;
        const sy = rawNorm.y * pageScreenH;
        for (const sc of activeEditableMeas.ductMeta.segmentCurves) {
          if (sc.kind !== 'ELBOW_ARC' || !sc.apex) continue;
          const dApex = Math.hypot(sc.apex.x * pageScreenW - sx, sc.apex.y * pageScreenH - sy);
          if (dApex <= hitTol) {
            dragHandleRef.current = {
              target: {
                kind: 'MEASUREMENT_ARC_APEX',
                itemId: activeEditableMeas.id,
                segmentIndex: sc.segmentIndex,
              },
              beforeSnapshot: cloneSnapshot(p.calibrations, p.measurements),
              moved: false,
              downScreen: { x: e.clientX, y: e.clientY },
            };
            p.setIsDraggingAnyHandle(true);
            return;
          }
        }
      }

      const hit = findHitTarget(
        rawNorm,
        pageScreenW,
        pageScreenH,
        p.currentCalibration,
        p.currentPageMeasurements,
        hitTol
      );
      if (hit && (hit.kind === 'MEASUREMENT_HANDLE' || hit.kind === 'CALIBRATION_HANDLE')) {
        if (hit.kind === 'MEASUREMENT_HANDLE') {
          p.setSelectedId(hit.itemId);
          p.setIsScaleSelected(false);
          if (hit.pointIndex !== undefined) {
            p.setFocusedVertex({
              scope: 'MEASUREMENT',
              itemId: hit.itemId,
              vertexIndex: hit.pointIndex,
            });
          }
        } else {
          p.setIsScaleSelected(true);
          p.setSelectedId(null);
        }
        dragHandleRef.current = {
          target: hit,
          beforeSnapshot: cloneSnapshot(p.calibrations, p.measurements),
          moved: false,
          downScreen: { x: e.clientX, y: e.clientY },
        };
        p.setIsDraggingAnyHandle(true);
        return;
      }

      if (
        activeEditableMeas &&
        activeEditableMeas.points.length >= 2 &&
        activeEditableMeas.type !== 'NOTE'
      ) {
        const midHit = findSegmentMidpointHandle(
          rawNorm,
          activeEditableMeas.points,
          activeEditableMeas.ductMeta?.segmentCurves,
          pageScreenW,
          pageScreenH,
          activeEditableMeas.type === 'AREA',
          hitTol
        );
        if (midHit) {
          const beforeSnap = cloneSnapshot(p.calibrations, p.measurements);
          if (activeEditableMeas.ductMeta) {
            dragHandleRef.current = {
              target: {
                kind: 'PENDING_MIDPOINT_SPLIT',
                scope: 'MEASUREMENT',
                itemId: activeEditableMeas.id,
                segmentIndex: midHit.segmentIndex,
                point: midHit.point,
                isDuct: true,
              },
              beforeSnapshot: beforeSnap,
              moved: false,
              downScreen: { x: e.clientX, y: e.clientY },
            };
            p.setIsDraggingAnyHandle(true);
            return;
          }
          const insertedIndex = midHit.segmentIndex + 1;
          const ins = insertVertexInDuctRun(
            activeEditableMeas.points,
            insertedIndex,
            midHit.point,
            [],
            [],
            []
          );
          p.setMeasurements((prev) =>
            prev.map((m) =>
              m.id !== activeEditableMeas.id
                ? m
                : {
                    ...m,
                    points: ins.points,
                    ...(m.ductMeta
                      ? {
                          ductMeta: {
                            ...m.ductMeta,
                            events: ins.events,
                            segmentCurves: ins.segmentCurves,
                            ...(ins.segments.length > 0 ? { segments: ins.segments } : {}),
                          },
                        }
                      : {}),
                  }
            )
          );
          p.setFocusedVertex({
            scope: 'MEASUREMENT',
            itemId: activeEditableMeas.id,
            vertexIndex: insertedIndex,
          });
          dragHandleRef.current = {
            target: {
              kind: 'MEASUREMENT_HANDLE',
              itemId: activeEditableMeas.id,
              pointIndex: insertedIndex,
            },
            beforeSnapshot: beforeSnap,
            moved: true,
            downScreen: { x: e.clientX, y: e.clientY },
          };
          p.setIsDraggingAnyHandle(true);
          return;
        }
      }
    }

    const cur = p.liveTransformRef.current;
    pendingGestureRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: cur.panX,
      startPanY: cur.panY,
      moved: false,
    };

    if (
      isTouchOrPen &&
      p.activeTool !== 'PAN' &&
      !p.pendingQuickScale &&
      !p.isDuctBoxScanMode &&
      !p.isLayerPickerActive &&
      !p.isSymbolMatchMode &&
      !p.isAiTapMode &&
      !p.isAiTraceMode &&
      rawNorm
    ) {
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      p.touchHoldTimerRef.current = setTimeout(() => {
        p.touchHoldTimerRef.current = null;
        if (
          !pendingGestureRef.current ||
          pendingGestureRef.current.moved ||
          activePointersRef.current.size !== 1
        ) {
          return;
        }
        pendingGestureRef.current = null;
        const holdRaw = p.clientToNorm(startClientX, startClientY) ?? rawNorm;
        const probe = runHoverDetectionsAt(holdRaw, true, p.orthoEnabled || p.shiftHeld);
        p.setTouchAimState({
          norm: probe.point,
          snap: probe.snap,
          screenX: startClientX,
          screenY: startClientY,
        });
        p.setHoverScreen({ x: startClientX, y: startClientY });
      }, 220);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!p.renderedPage) return;

    const pKind: 'mouse' | 'touch' | 'pen' =
      e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse';
    if (pKind !== p.lastPointerType) {
      p.setLastPointerType(pKind);
    }

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      p.clearTouchHoldTimer();
      p.setTouchAimState(null);
      lastWheelOrPinchAtRef.current = performance.now();
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = p.viewportRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
      const start = pinchStartRef.current;
      const nextZoom = Math.max(
        p.minZoomScale,
        Math.min(p.maxZoomScale, start.zoom * (dist / Math.max(10, start.dist)))
      );
      const ratio = nextZoom / start.zoom;
      p.commitViewportTransform(
        nextZoom,
        midX - (start.midX - start.pan.x) * ratio,
        midY - (start.midY - start.pan.y) * ratio,
        true
      );
      return;
    }

    if (p.touchAimStateRef.current) {
      const aimRaw = p.clientToNorm(e.clientX, e.clientY);
      if (aimRaw) {
        const probe = runHoverDetectionsAt(
          aimRaw,
          true,
          p.orthoEnabled || p.shiftHeld || e.shiftKey
        );
        p.setTouchAimState({
          norm: probe.point,
          snap: probe.snap,
          screenX: e.clientX,
          screenY: e.clientY,
        });
        p.setHoverScreen({ x: e.clientX, y: e.clientY });
      }
      return;
    }

    if (pendingGestureRef.current) {
      const dx = e.clientX - pendingGestureRef.current.startClientX;
      const dy = e.clientY - pendingGestureRef.current.startClientY;
      const dragPanThresh = e.pointerType === 'touch' || e.pointerType === 'pen' ? 10 : 7;
      if (!pendingGestureRef.current.moved && Math.hypot(dx, dy) > dragPanThresh) {
        p.clearTouchHoldTimer();
        if (p.hoverRafRef.current !== null) {
          cancelAnimationFrame(p.hoverRafRef.current);
          p.hoverRafRef.current = null;
        }
        p.latestHoverProbeRef.current = null;
        pendingGestureRef.current.moved = true;
        p.isPanningGestureRef.current = true;
        p.setIsPanningGesture(true);
        p.setHoveredSegment(null);
        p.setHoveredShape(null);
        p.setHoveredGiantDuct(null);
        p.setHoveredCenterline(null);
        p.setHoveredDuctGuide(null);
        p.setHoveredCadArc(null);
        p.setHoveredCadElbow(null);
        p.setLiveClearanceProbe(null);
      }
      if (pendingGestureRef.current.moved) {
        p.commitViewportTransform(
          p.liveTransformRef.current.zoom,
          pendingGestureRef.current.startPanX + dx,
          pendingGestureRef.current.startPanY + dy,
          true
        );
      }
      return;
    }

    const rawNorm = p.clientToNorm(e.clientX, e.clientY);

    if (p.ductBoxMarqueeRef.current && rawNorm) {
      p.setHoverScreen({ x: e.clientX, y: e.clientY });
      const s = p.ductBoxMarqueeRef.current.startNorm;
      p.setDuctBoxMarqueeRect({
        x: Math.min(s.x, rawNorm.x),
        y: Math.min(s.y, rawNorm.y),
        w: Math.abs(rawNorm.x - s.x),
        h: Math.abs(rawNorm.y - s.y),
      });
      return;
    }

    if (p.tagReadMarqueeRef.current && rawNorm) {
      p.setHoverScreen({ x: e.clientX, y: e.clientY });
      const dragDistPx = Math.hypot(
        e.clientX - p.tagReadMarqueeRef.current.startClientX,
        e.clientY - p.tagReadMarqueeRef.current.startClientY
      );
      if (dragDistPx > 8) {
        const s = p.tagReadMarqueeRef.current.startNorm;
        p.setTagReadMarqueeRect({
          x: Math.min(s.x, rawNorm.x),
          y: Math.min(s.y, rawNorm.y),
          w: Math.abs(rawNorm.x - s.x),
          h: Math.abs(rawNorm.y - s.y),
        });
      } else {
        p.setTagReadMarqueeRect(null);
      }
      p.setHoverNorm(rawNorm);
      return;
    }

    if (p.ductLeaderPickTarget && rawNorm) {
      p.setHoverScreen((prev) =>
        prev && Math.hypot(prev.x - e.clientX, prev.y - e.clientY) < 0.5
          ? prev
          : { x: e.clientX, y: e.clientY }
      );
      p.setHoverNorm((prev) =>
        prev && Math.hypot(prev.x - rawNorm.x, prev.y - rawNorm.y) < 1e-5 ? prev : rawNorm
      );
      p.setSnapInfo(null);
      return;
    }

    const useOrtho = p.orthoEnabled || p.shiftHeld || e.shiftKey;

    if (dragPendingScaleRef.current && rawNorm && p.pendingQuickScale) {
      p.setHoverScreen({ x: e.clientX, y: e.clientY });
      const idx = dragPendingScaleRef.current.endpointIndex;
      const otherPt = idx === 0 ? p.pendingQuickScale.p2 : p.pendingQuickScale.p1;
      const { point: snappedPt, snap } = p.resolveSmartPoint(
        rawNorm,
        otherPt,
        p.snapEnabled,
        useOrtho
      );
      p.setHoverNorm(snappedPt);
      p.setSnapInfo(snap);
      p.setPendingQuickScale({
        p1: idx === 0 ? snappedPt : p.pendingQuickScale.p1,
        p2: idx === 1 ? snappedPt : p.pendingQuickScale.p2,
      });
      return;
    }

    if (dragHandleRef.current && rawNorm) {
      p.setHoverScreen({ x: e.clientX, y: e.clientY });
      if (!dragHandleRef.current.moved && dragHandleRef.current.downScreen) {
        const movePx = Math.hypot(
          e.clientX - dragHandleRef.current.downScreen.x,
          e.clientY - dragHandleRef.current.downScreen.y
        );
        if (movePx <= 4) {
          return;
        }
      }
      dragHandleRef.current.moved = true;
      let target = dragHandleRef.current.target;

      if (target.kind === 'PENDING_MIDPOINT_SPLIT') {
        const insertedIndex = target.segmentIndex + 1;
        if (target.scope === 'DRAFT') {
          const manualEvs = Object.values(p.ductVertexOverrides).filter(
            (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined)
          );
          const ins = insertVertexInDuctRun(
            p.draftPoints,
            insertedIndex,
            target.point,
            manualEvs,
            p.draftSegmentCurves,
            p.ductDraftSegments
          );
          p.setDraftPoints(ins.points);
          p.setDraftSegmentCurves(ins.segmentCurves);
          p.setDuctDraftSegments(ins.segments);
          p.setQuickEditSegPopover(null);
          const nextOv: Record<number, Partial<DuctVertexEvent>> = {};
          for (const ev of ins.events) {
            nextOv[ev.vertexIndex] = ev;
          }
          p.setDuctVertexOverrides(nextOv);
          p.setFocusedVertex({ scope: 'DRAFT', vertexIndex: insertedIndex });
          target = { kind: 'DRAFT_VERTEX', pointIndex: insertedIndex };
          dragHandleRef.current.target = target;
          return;
        }
        if (target.itemId) {
          const splitItemId = target.itemId;
          const targetMeas = p.measurements.find((item) => item.id === splitItemId);
          if (!targetMeas) {
            dragHandleRef.current = null;
            return;
          }
          const ins = insertVertexInDuctRun(
            targetMeas.points,
            insertedIndex,
            target.point,
            targetMeas.ductMeta?.events ?? [],
            targetMeas.ductMeta?.segmentCurves ?? [],
            targetMeas.ductMeta?.segments ?? []
          );
          p.setMeasurements((prev) =>
            prev.map((m) =>
              m.id !== splitItemId
                ? m
                : {
                    ...m,
                    points: ins.points,
                    ...(m.ductMeta
                      ? {
                          ductMeta: {
                            ...m.ductMeta,
                            events: ins.events,
                            segmentCurves: ins.segmentCurves,
                            ...(ins.segments.length > 0 ? { segments: ins.segments } : {}),
                          },
                        }
                      : {}),
                  }
            )
          );
          p.setQuickEditSegPopover(null);
          p.setFocusedVertex({
            scope: 'MEASUREMENT',
            itemId: splitItemId,
            vertexIndex: insertedIndex,
          });
          target = {
            kind: 'MEASUREMENT_HANDLE',
            itemId: splitItemId,
            pointIndex: insertedIndex,
          };
          dragHandleRef.current.target = target;
          return;
        }
      }

      let dragAnchor: NormalizedPoint | null = null;
      if (target.kind === 'CALIBRATION_HANDLE' && p.currentCalibration) {
        dragAnchor = target.pointIndex === 0 ? p.currentCalibration.p2 : p.currentCalibration.p1;
      } else if (target.kind === 'MEASUREMENT_HANDLE') {
        const m = p.measurements.find((item) => item.id === target.itemId);
        if (m && m.points.length >= 2) {
          const pIdx = target.pointIndex ?? 0;
          dragAnchor = pIdx > 0 ? m.points[pIdx - 1] : m.points[1];
        }
      } else if (target.kind === 'DRAFT_VERTEX' && p.draftPoints.length >= 2) {
        const pIdx = target.pointIndex;
        dragAnchor = pIdx > 0 ? p.draftPoints[pIdx - 1] : p.draftPoints[1];
      }

      const { point: snappedPt, snap } = p.resolveSmartPoint(
        rawNorm,
        dragAnchor,
        p.snapEnabled,
        useOrtho
      );
      p.setHoverNorm(snappedPt);
      p.setSnapInfo(snap);

      const aspect = p.renderedPage.width / Math.max(1, p.renderedPage.height);

      if (target.kind === 'DRAFT_VERTEX') {
        const pIdx = target.pointIndex;
        p.setDraftPoints((prev) => prev.map((pt, idx) => (idx === pIdx ? snappedPt : pt)));
      } else if (target.kind === 'DRAFT_ARC_APEX') {
        const sIdx = target.segmentIndex;
        const pStart = p.draftPoints[sIdx];
        const pEnd = p.draftPoints[sIdx + 1];
        const sol =
          pStart && pEnd
            ? solveCircularArcFromThreePoints(pStart, snappedPt, pEnd, aspect)
            : null;
        const mmPerH = p.currentCalibration
          ? getScaleFactorPerHeight(p.currentCalibration, 'mm')
          : null;
        const nextRadiusMm =
          sol && !sol.isCollinear && mmPerH && mmPerH > 0 && sol.radiusIso > 0
            ? Math.round(sol.radiusIso * mmPerH)
            : undefined;
        const nextDeg = sol && !sol.isCollinear ? Math.round(sol.sweepDeg) : undefined;
        const nextArcLenMm =
          sol && !sol.isCollinear && mmPerH && mmPerH > 0
            ? Math.round(sol.arcLengthIso * mmPerH)
            : computeElbowArcLengthMm(nextRadiusMm, nextDeg);
        p.setDraftSegmentCurves((prev) =>
          prev.map((sc) =>
            sc.segmentIndex === sIdx
              ? {
                  ...sc,
                  apex: snappedPt,
                  arcRadiusMm: nextRadiusMm ?? sc.arcRadiusMm,
                  angleDeg: nextDeg ?? sc.angleDeg,
                  arcLengthMm: nextArcLenMm ?? sc.arcLengthMm,
                }
              : sc
          )
        );
      } else if (target.kind === 'MEASUREMENT_ARC_APEX') {
        const sIdx = target.segmentIndex;
        const mmPerH = p.currentCalibration
          ? getScaleFactorPerHeight(p.currentCalibration, 'mm')
          : null;
        p.setMeasurements((prev) =>
          prev.map((m) => {
            if (m.id !== target.itemId || !m.ductMeta?.segmentCurves) return m;
            const pStart = m.points[sIdx];
            const pEnd = m.points[sIdx + 1];
            const sol =
              pStart && pEnd
                ? solveCircularArcFromThreePoints(pStart, snappedPt, pEnd, aspect)
                : null;
            const nextRadiusMm =
              sol && !sol.isCollinear && mmPerH && mmPerH > 0 && sol.radiusIso > 0
                ? Math.round(sol.radiusIso * mmPerH)
                : undefined;
            const nextDeg = sol && !sol.isCollinear ? Math.round(sol.sweepDeg) : undefined;
            const nextArcLenMm =
              sol && !sol.isCollinear && mmPerH && mmPerH > 0
                ? Math.round(sol.arcLengthIso * mmPerH)
                : computeElbowArcLengthMm(nextRadiusMm, nextDeg);
            return {
              ...m,
              ductMeta: {
                ...m.ductMeta,
                segmentCurves: m.ductMeta.segmentCurves.map((sc) =>
                  sc.segmentIndex === sIdx
                    ? {
                        ...sc,
                        apex: snappedPt,
                        arcRadiusMm: nextRadiusMm ?? sc.arcRadiusMm,
                        angleDeg: nextDeg ?? sc.angleDeg,
                        arcLengthMm: nextArcLenMm ?? sc.arcLengthMm,
                      }
                    : sc
                ),
              },
            };
          })
        );
      } else if (target.kind === 'MEASUREMENT_HANDLE' && target.pointIndex !== undefined) {
        const pIdx = target.pointIndex;
        p.setMeasurements((prev) =>
          prev.map((m) => {
            if (m.id !== target.itemId) return m;
            const nextPts = m.points.map((pt, idx) => (idx === pIdx ? snappedPt : pt));
            return { ...m, points: nextPts };
          })
        );
      } else if (target.kind === 'CALIBRATION_HANDLE' && target.pointIndex !== undefined) {
        const pIdx = target.pointIndex;
        p.setCalibrations((prev) => {
          const cal = prev[p.currentPageIndex];
          if (!cal) return prev;
          const updated: PageCalibration = {
            ...cal,
            p1: pIdx === 0 ? snappedPt : cal.p1,
            p2: pIdx === 1 ? snappedPt : cal.p2,
            updatedAt: Date.now(),
            cadAutoApplied: false,
          };
          if (p.applyScaleToAllPages && p.pageCount > 1) {
            const next = { ...prev };
            for (let i = 0; i < p.pageCount; i++) {
              next[i] = { ...updated, id: `${p.projectId}:${i}`, pageIndex: i };
            }
            return next;
          }
          return { ...prev, [p.currentPageIndex]: updated };
        });
      }
      return;
    }

    if (rawNorm) {
      p.latestHoverProbeRef.current = {
        rawNorm,
        clientX: e.clientX,
        clientY: e.clientY,
        isTouchOrPen:
          e.pointerType === 'touch' || e.pointerType === 'pen' || p.isCoarsePointer,
        useOrtho,
      };
      if (p.hoverRafRef.current === null) {
        p.hoverRafRef.current = requestAnimationFrame(() => {
          p.hoverRafRef.current = null;
          const probe = p.latestHoverProbeRef.current;
          p.latestHoverProbeRef.current = null;
          if (!probe || p.isPanningGestureRef.current || p.isGesturingFastRef.current) return;
          p.setHoverScreen((prev) =>
            prev && Math.hypot(prev.x - probe.clientX, prev.y - probe.clientY) < 0.4
              ? prev
              : { x: probe.clientX, y: probe.clientY }
          );
          p.runHoverDetectionsAtRef.current(probe.rawNorm, probe.isTouchOrPen, probe.useOrtho);
        });
      }
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    p.clearTouchHoldTimer();
    if (p.hoverRafRef.current !== null) {
      cancelAnimationFrame(p.hoverRafRef.current);
      p.hoverRafRef.current = null;
    }
    p.latestHoverProbeRef.current = null;
    p.setTouchAimState(null);
    activePointersRef.current.delete(e.pointerId);
    const shouldSyncTransform =
      p.wasPinchingRef.current || Boolean(pendingGestureRef.current?.moved);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      p.wasPinchingRef.current = false;
    }
    pendingGestureRef.current = null;
    dragHandleRef.current = null;
    dragPendingScaleRef.current = null;
    p.ductBoxMarqueeRef.current = null;
    p.setDuctBoxMarqueeRect(null);
    p.tagReadMarqueeRef.current = null;
    p.setTagReadMarqueeRect(null);
    p.setIsPointerDownOnCanvas(false);
    p.setIsDraggingAnyHandle(false);
    p.isPanningGestureRef.current = false;
    p.setIsPanningGesture(false);
    p.isGesturingFastRef.current = false;
    p.setIsGesturingFast(false);
    if (shouldSyncTransform) {
      const settled = p.liveTransformRef.current;
      p.commitViewportTransform(settled.zoom, settled.panX, settled.panY, false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    p.clearTouchHoldTimer();
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (p.wasPinchingRef.current) {
      lastWheelOrPinchAtRef.current = performance.now();
      if (activePointersRef.current.size === 1) {
        const remaining = Array.from(activePointersRef.current.values())[0];
        const cur = p.liveTransformRef.current;
        pendingGestureRef.current = {
          startClientX: remaining.x,
          startClientY: remaining.y,
          startPanX: cur.panX,
          startPanY: cur.panY,
          moved: true,
        };
        p.wasPinchingRef.current = false;
        p.isPanningGestureRef.current = true;
        p.setIsPanningGesture(true);
        p.isGesturingFastRef.current = false;
        p.setIsGesturingFast(false);
        return;
      }
      if (activePointersRef.current.size === 0) {
        p.wasPinchingRef.current = false;
      }
      pendingGestureRef.current = null;
      p.setIsPointerDownOnCanvas(false);
      p.setIsDraggingAnyHandle(false);
      p.isPanningGestureRef.current = false;
      p.setIsPanningGesture(false);
      p.isGesturingFastRef.current = false;
      p.setIsGesturingFast(false);
      const settled = p.liveTransformRef.current;
      p.commitViewportTransform(settled.zoom, settled.panX, settled.panY, false);
      return;
    }
    p.setIsPointerDownOnCanvas(false);
    p.setIsDraggingAnyHandle(false);
    p.isPanningGestureRef.current = false;
    p.setIsPanningGesture(false);
    p.isGesturingFastRef.current = false;
    p.setIsGesturingFast(false);

    if (p.ductBoxMarqueeRef.current) {
      const startNorm = p.ductBoxMarqueeRef.current.startNorm;
      p.ductBoxMarqueeRef.current = null;
      const rawNorm = p.clientToNorm(e.clientX, e.clientY);
      const boxRect: NormalizedRect | null = rawNorm
        ? {
            x: Math.min(startNorm.x, rawNorm.x),
            y: Math.min(startNorm.y, rawNorm.y),
            w: Math.abs(rawNorm.x - startNorm.x),
            h: Math.abs(rawNorm.y - startNorm.y),
          }
        : p.ductBoxMarqueeRect;
      p.setDuctBoxMarqueeRect(null);
      if (boxRect && p.renderedPage) {
        const spanW = boxRect.w * p.renderedPage.width * p.liveTransformRef.current.zoom;
        const spanH = boxRect.h * p.renderedPage.height * p.liveTransformRef.current.zoom;
        if (spanW > 10 || spanH > 10) {
          if (p.ductMarqueePurpose === 'ZONE_NETWORK') {
            p.handleTraceDuctZoneNetwork(boxRect);
          } else {
            p.handleRunBulkDuctScan({ boundsRect: boxRect });
          }
        }
      }
      return;
    }

    if (p.tagReadMarqueeRef.current) {
      const start = p.tagReadMarqueeRef.current;
      p.tagReadMarqueeRef.current = null;
      const rawNorm = p.clientToNorm(e.clientX, e.clientY);
      const dragDistPx = Math.hypot(
        e.clientX - start.startClientX,
        e.clientY - start.startClientY
      );
      const boxRect: NormalizedRect | null =
        rawNorm && dragDistPx > 10
          ? {
              x: Math.min(start.startNorm.x, rawNorm.x),
              y: Math.min(start.startNorm.y, rawNorm.y),
              w: Math.abs(rawNorm.x - start.startNorm.x),
              h: Math.abs(rawNorm.y - start.startNorm.y),
            }
          : p.tagReadMarqueeRect;
      p.setTagReadMarqueeRect(null);
      lastTapRef.current = null;
      if (boxRect && p.renderedPage) {
        const spanW = boxRect.w * p.renderedPage.width * p.liveTransformRef.current.zoom;
        const spanH = boxRect.h * p.renderedPage.height * p.liveTransformRef.current.zoom;
        if (spanW > 10 || spanH > 10) {
          void p.handlePickLeaderTagInBox(boxRect, p.shiftHeld || e.shiftKey);
          return;
        }
      }
      const clickPt = rawNorm ?? start.startNorm;
      void p.handlePickLeaderTagAtPoint(clickPt, p.shiftHeld || e.shiftKey);
      return;
    }

    if (dragPendingScaleRef.current) {
      dragPendingScaleRef.current = null;
      return;
    }

    if (dragHandleRef.current) {
      const dragInfo = dragHandleRef.current;
      dragHandleRef.current = null;
      if (!dragInfo.moved && dragInfo.target.kind === 'PENDING_MIDPOINT_SPLIT') {
        const splitTarget = dragInfo.target;
        if (splitTarget.scope === 'MEASUREMENT' && splitTarget.itemId) {
          const hitItem = p.currentPageMeasurements.find((m) => m.id === splitTarget.itemId);
          p.focusDuctSegmentForQuickEdit(
            splitTarget.segmentIndex,
            { x: e.clientX, y: e.clientY },
            p.editingDuctMeasurement?.id === splitTarget.itemId ? undefined : hitItem
          );
        } else {
          p.focusDuctSegmentForQuickEdit(splitTarget.segmentIndex, {
            x: e.clientX,
            y: e.clientY,
          });
        }
        return;
      }
      if (
        !dragInfo.moved &&
        dragInfo.closeAreaOnClick &&
        p.activeTool === 'AREA' &&
        p.draftPoints.length >= 3
      ) {
        p.commitArea(p.draftPoints);
        return;
      }
      const isDraftTarget =
        dragInfo.target.kind === 'DRAFT_VERTEX' ||
        dragInfo.target.kind === 'DRAFT_ARC_APEX' ||
        (dragInfo.target.kind === 'PENDING_MIDPOINT_SPLIT' && dragInfo.target.scope === 'DRAFT');
      if (dragInfo.moved && !isDraftTarget) {
        p.pushUndoSnapshot(dragInfo.beforeSnapshot);
      }
      return;
    }

    if (p.touchAimStateRef.current) {
      const aimed = p.touchAimStateRef.current;
      p.setTouchAimState(null);
      pendingGestureRef.current = null;
      if (p.activeTool === 'CLEARANCE') {
        p.handleClearanceActionAt(aimed.norm);
        return;
      }
      if (p.activeTool === 'DUCT' && p.ductDrawMode === 'AUTO' && p.draftPoints.length === 0) {
        if (p.hoveredGiantDuct) {
          p.commitTracedGiantDuct(p.hoveredGiantDuct);
          return;
        }
        if (p.hoveredCenterline) {
          const cl = p.hoveredCenterline;
          const layerLabel = p.getLayerLabel(cl.layerIndex);
          const widthText = p.formatWidthNormText(cl.widthNormIso);
          const itemLabel = layerLabel
            ? `${layerLabel} · ${t.snapCenterlineTag}`
            : `${t.snapCenterlineTag}${widthText ? ` (${widthText})` : ''}`;
          const lineInfo = p.liveDuctLineInfoRef.current;
          if (lineInfo) p.applyDuctLineInfoToDraft(lineInfo, { forceIfDetected: true });
          p.commitPolylineDistance(cl.centerline, itemLabel, TOOL_COLORS.DUCT);
          p.showToast(
            t.ductCenterlineCapturedNotice(layerLabel || t.toolDuct, widthText),
            cl.layerIndex !== undefined
              ? { label: t.toastAllOnLayerBtn, layerIndex: cl.layerIndex }
              : null
          );
          return;
        }
      }
      p.commitToolPointAt(aimed.snap?.point ?? aimed.norm, {
        arcHit: p.hoveredCadArc?.hit ?? null,
        centerlineWidthIso:
          p.hoveredCenterline?.widthNormIso ?? aimed.snap?.centerlineResult?.widthNormIso,
        stopBoundary:
          p.hoveredDuctGuide?.upcomingStop ?? aimed.snap?.stopBoundary ?? null,
      });
      return;
    }

    if (pendingGestureRef.current) {
      const gesture = pendingGestureRef.current;
      pendingGestureRef.current = null;

      if (gesture.moved) {
        lastTapRef.current = null;
        const settled = p.liveTransformRef.current;
        p.commitViewportTransform(settled.zoom, settled.panX, settled.panY, false);
        return;
      }

      const gestureNow = performance.now();
      if (gestureNow - lastWheelOrPinchAtRef.current < 160) {
        return;
      }
      if (pointerDownAtRef.current > 0 && gestureNow - pointerDownAtRef.current > 850) {
        return;
      }

      const rawNorm = p.clientToNorm(e.clientX, e.clientY);
      if (!rawNorm) return;
      const pageScreenW = p.renderedPage ? p.renderedPage.width * p.zoom : 1;
      const pageScreenH = p.renderedPage ? p.renderedPage.height * p.zoom : 1;
      const isTouchOrPen = e.pointerType === 'touch' || e.pointerType === 'pen';

      if (p.isLayerPickerActive && p.renderedPage) {
        const picked = findLayerAtCanvasPoint(rawNorm, pageScreenW, pageScreenH, {
          vectorSegments: p.renderedPage.vectorSegments,
          vectorShapes: p.renderedPage.vectorShapes,
          spatialIndex: p.renderedPage.spatialIndex,
          hiddenLayerIndices: p.hiddenLayerIndices,
          tolerancePx: isTouchOrPen ? 24 : 15,
          gpuLineCoords: p.doc?.dwgScene?.gpuLineCoords,
          gpuLineLayers: p.doc?.dwgScene?.gpuLineLayers,
          gpuLineVertexCount: p.doc?.dwgScene?.gpuLineVertexCount,
          gpuFillCoords: p.doc?.dwgScene?.gpuFillCoords,
          gpuFillLayers: p.doc?.dwgScene?.gpuFillLayers,
          gpuFillVertexCount: p.doc?.dwgScene?.gpuFillVertexCount,
        });
        if (picked) {
          p.setPickedLayerIndex(picked.layerIndex);
          p.setIsLayerPickerActive(false);
          p.setIsLayersOpen(true);
          const layerObj = p.dwgLayers.find((l) => l.index === picked.layerIndex);
          p.showToast(t.layerPickedNotice(layerObj?.name ?? String(picked.layerIndex)));
        } else {
          p.showToast(t.layerNotFoundAtTap);
        }
        return;
      }

      if (p.isSymbolMatchMode && p.renderedPage) {
        const pool = p.getFastRecognitionPool(rawNorm);
        const searchSegs =
          p.renderedPage.vectorSegments.length > 0 ? p.renderedPage.vectorSegments : pool;
        const matchRes = findMatchingSymbolsAcrossDrawing({
          seedPoint: rawNorm,
          aspectRatio: p.renderedPage.width / Math.max(1, p.renderedPage.height),
          vectorSegments: searchSegs,
          curvePrimitives: p.renderedPage.curvePrimitives,
          blockInstances: p.activeDwgScene?.blockInstances,
          layers: p.dwgLayers,
          hiddenLayerIndices: p.hiddenLayerIndices,
          seedRadiusIso: Math.max(0.014, 24 / Math.max(1, pageScreenH)),
          language: p.language,
        });
        p.setIsSymbolMatchMode(false);
        if (matchRes && matchRes.matches.length > 0) {
          p.setSymbolMatchResult(matchRes);
          p.setHighlightedFittingGroup({
            key: 'CUSTOM_SYMBOL::MATCH',
            kind: 'CUSTOM_SYMBOL',
            label: `${t.fittingKinds.CUSTOM_SYMBOL}: ${matchRes.signatureLabel}`,
            system: 'MAIN_DUCT',
            count: matchRes.matches.length,
            sizeBreakdown: matchRes.source,
            items: matchRes.matches.map((m, idx) => ({
              id: `sym-match-${idx}`,
              kind: 'CUSTOM_SYMBOL',
              label: matchRes.signatureLabel,
              system: 'MAIN_DUCT',
              layerIndex: m.layerIndex,
              center: m.center,
              radiusNorm: matchRes.radiusNorm,
              source: 'SYMBOL_MATCH',
              confidence: m.score,
              boundsNorm: m.boundsNorm,
            })),
          });
          p.setIsDuctOrderOpen(true);
          p.showToast(
            t.ductSymbolMatchFoundNotice(matchRes.matches.length, matchRes.signatureLabel)
          );
        } else {
          p.showToast(t.ductSymbolMatchNoneNotice);
        }
        return;
      }

      if (p.ductLeaderPickTarget && p.renderedPage) {
        lastTapRef.current = null;
        void p.handlePickLeaderTagAtPoint(rawNorm, p.shiftHeld || e.shiftKey);
        return;
      }

      if (p.isAiTraceMode && p.renderedPage) {
        void p.handleRunAiTracePath(rawNorm);
        return;
      }

      if (p.isAiTapMode && p.renderedPage) {
        void p.handleRunAiLineSelection(rawNorm);
        return;
      }

      if (
        p.editingDuctMeasurement &&
        p.editingDuctMeasurement.ductMeta &&
        p.activeTool !== 'PAN' &&
        !p.pendingQuickScale &&
        p.renderedPage
      ) {
        const hitSegIdx = findHitDuctSegmentIndex(
          rawNorm,
          p.editingDuctMeasurement.points,
          p.editingDuctMeasurement.ductMeta,
          p.currentCalibration,
          pageScreenW,
          pageScreenH,
          isTouchOrPen ? 24 : 16
        );
        if (hitSegIdx !== null) {
          lastTapRef.current = null;
          p.focusDuctSegmentForQuickEdit(hitSegIdx, { x: e.clientX, y: e.clientY });
          return;
        }
      }

      if (p.activeTool === 'CLEARANCE' && !p.pendingQuickScale && p.renderedPage) {
        lastTapRef.current = null;
        p.handleClearanceActionAt(rawNorm);
        return;
      }

      if (
        p.activeTool === 'DUCT' &&
        p.ductDrawMode === 'P2P' &&
        !p.pendingQuickScale &&
        p.renderedPage
      ) {
        p.setQuickEditSegPopover(null);
        const aspect = p.renderedPage.width / Math.max(1, p.renderedPage.height);
        const anchor = p.draftPoints.length > 0 ? p.draftPoints[p.draftPoints.length - 1] : null;
        const ductPolicy = resolveDuctSnapPolicy({
          ductSnapMode: p.ductSnapMode,
          ductPlacementMode: p.ductPlacementMode,
          shiftHeld: p.shiftHeld || e.shiftKey,
          globalOrthoEnabled: p.orthoEnabled,
          pageScreenH,
          isCoarsePointer: isTouchOrPen,
        });
        const { arcHit, miterElbowHit } = resolveDuctElbowSnapTarget({
          probe: rawNorm,
          aspect,
          pageScreenH,
          isCoarse: isTouchOrPen,
          coarsePx: 28,
          ductSnapMode: p.ductSnapMode,
          ductPlacementMode: p.ductPlacementMode,
          ductPolicy,
          viewportCadElbows: p.viewportCadElbows,
          curvePrimitives: p.renderedPage.curvePrimitives,
          vectorSegments: p.renderedPage.vectorSegments,
          currentCalibration: p.currentCalibration,
          hiddenLayerIndices: p.hiddenLayerIndices,
          ductShape: p.ductDraftMeta.shape,
          ductWidthMmStr: p.ductDraftMeta.widthMm,
          ductDiameterMmStr: p.ductDraftMeta.diameterMm,
          elbowRadiusMode: p.ductDraftMeta.elbowRadiusMode,
          allowNon90MiterFallback: true,
          directArcMaxDistIso: ductPolicy.arcMaxDistIso,
          includeStraightHoverHighlight: false,
        });
        const miterSnapPt = miterElbowHit ? miterElbowHit.snapPoint : null;
        const { point: snappedPt, snap } = p.resolveSmartPoint(
          rawNorm,
          anchor,
          ductPolicy.allowBackgroundCadSnap || ductPolicy.allowUserVertexSnap,
          ductPolicy.useOrtho
        );
        const finalPt = arcHit ? arcHit.snapPoint : (miterSnapPt ?? snappedPt);

        if (anchor && !(!p.pendingArcApex && arcHit)) {
          const distPx = Math.hypot(
            (finalPt.x - anchor.x) * pageScreenW,
            (finalPt.y - anchor.y) * pageScreenH
          );
          if (distPx < 8) return;
        }

        p.placeDuctPointWithMode(
          finalPt,
          arcHit,
          snap?.centerlineResult?.widthNormIso,
          snap?.stopBoundary ?? null
        );
        return;
      }

      if (
        p.activeTool === 'DUCT' &&
        p.ductDrawMode === 'AUTO' &&
        p.draftPoints.length === 0 &&
        !p.pendingQuickScale &&
        p.renderedPage
      ) {
        const ductPool = p.getFastRecognitionPool(rawNorm);
        const ductSpatial =
          ductPool === p.renderedPage.vectorSegments ? p.renderedPage.spatialIndex : undefined;
        if (ductPool.length > 0) {
          const giantHit = traceGiantDuctLine(ductPool, rawNorm, {
            aspectRatio: p.renderedPage.width / Math.max(1, p.renderedPage.height),
            hiddenLayerIndices: p.hiddenLayerIndices,
            spatialIndex: ductSpatial,
            maxPickDistIso: Math.max(
              0.012,
              (isTouchOrPen ? 26 : 18) / Math.max(1, pageScreenH)
            ),
            curvePrimitives: p.renderedPage.curvePrimitives,
            calibration: p.currentCalibration,
            preferCenterline: true,
            stopAtCrossLines: p.ductStopAtCrossLines,
          });
          if (giantHit) {
            lastTapRef.current = null;
            p.commitTracedGiantDuct(giantHit);
            return;
          }
        }
      }

      if (
        p.geometrySnapEnabled &&
        (p.activeTool === 'DISTANCE' || (p.activeTool === 'DUCT' && p.ductDrawMode === 'AUTO')) &&
        p.draftPoints.length === 0 &&
        !p.pendingQuickScale &&
        p.renderedPage
      ) {
        const clPool = p.getFastRecognitionPool(rawNorm);
        const clSpatial =
          clPool === p.renderedPage.vectorSegments ? p.renderedPage.spatialIndex : undefined;
        const clHit = resolveSnapToGeometryCenterline(clPool, rawNorm, {
          aspectRatio: p.renderedPage.width / Math.max(1, p.renderedPage.height),
          hiddenLayerIndices: p.hiddenLayerIndices,
          spatialIndex: clSpatial,
          sourceCanvas: p.renderedPage.canvas,
          maxSearchIso: Math.max(0.025, (isTouchOrPen ? 46 : 36) / Math.max(1, pageScreenH)),
          disableBoundaryTrim: !p.ductStopAtCrossLines,
        });
        if (clHit) {
          lastTapRef.current = null;
          const layerLabel = p.getLayerLabel(clHit.layerIndex);
          const widthText = p.formatWidthNormText(clHit.widthNormIso);
          const itemLabel = layerLabel
            ? `${layerLabel} · ${t.snapCenterlineTag}`
            : `${t.snapCenterlineTag}${widthText ? ` (${widthText})` : ''}`;
          if (p.activeTool === 'DUCT') {
            const lineInfo = p.liveDuctLineInfoRef.current;
            if (lineInfo) p.applyDuctLineInfoToDraft(lineInfo, { forceIfDetected: true });
            const clMeta: DuctRunMetadata | undefined = lineInfo
              ? {
                  system: lineInfo.system,
                  shape: lineInfo.shape,
                  widthMm: lineInfo.widthMm,
                  heightMm: lineInfo.heightMm,
                  diameterMm: lineInfo.diameterMm,
                  elevationMm: lineInfo.elevationMm,
                  cfm: lineInfo.cfm,
                  elbowRadiusMode: p.ductDraftMeta.elbowRadiusMode,
                  events: [],
                }
              : undefined;
            p.commitPolylineDistance(clHit.centerline, itemLabel, TOOL_COLORS.DUCT, clMeta);
          } else {
            p.commitDistance(clHit.centerline[0], clHit.centerline[1], itemLabel);
          }
          p.showToast(
            t.ductCenterlineCapturedNotice(layerLabel || t.toolDuct, widthText),
            clHit.layerIndex !== undefined
              ? { label: t.toastAllOnLayerBtn, layerIndex: clHit.layerIndex }
              : null
          );
          return;
        }
      }

      if (
        (p.activeTool === 'DISTANCE' || p.activeTool === 'AREA') &&
        p.draftPoints.length === 0 &&
        !p.pendingQuickScale &&
        p.renderedPage
      ) {
        if (p.renderedPage.vectorShapes && p.renderedPage.vectorShapes.length > 0) {
          const shapeTapTol = isTouchOrPen ? 22 : 13;
          const shapeHit = findHoveredVectorShape(
            rawNorm,
            p.renderedPage.vectorShapes,
            pageScreenW,
            pageScreenH,
            shapeTapTol,
            p.hiddenLayerIndices,
            p.activeTool === 'AREA'
          );
          if (shapeHit && (p.activeTool === 'DISTANCE' || shapeHit.shape.closed)) {
            lastTapRef.current = null;
            const lbl = p.getLayerLabel(shapeHit.shape.layerIndex);
            if (shapeHit.shape.closed) {
              p.commitArea(shapeHit.shape.points, lbl);
              p.showToast(
                t.polygonCapturedNotice,
                shapeHit.shape.layerIndex !== undefined
                  ? { label: t.toastAllOnLayerBtn, layerIndex: shapeHit.shape.layerIndex }
                  : null
              );
            } else {
              p.commitPolylineDistance(shapeHit.shape.points, lbl);
              p.showToast(
                t.polylineCapturedNotice,
                shapeHit.shape.layerIndex !== undefined
                  ? { label: t.toastAllOnLayerBtn, layerIndex: shapeHit.shape.layerIndex }
                  : null
              );
            }
            return;
          }
        }

        if (p.activeTool === 'DISTANCE') {
          const linePool = p.getFastRecognitionPool(rawNorm);
          const lineSpatial =
            linePool === p.renderedPage.vectorSegments ? p.renderedPage.spatialIndex : undefined;
          if (linePool.length > 0) {
            const chain = recognizeFastLineChain(linePool, rawNorm, {
              aspectRatio: p.renderedPage.width / Math.max(1, p.renderedPage.height),
              hiddenLayerIndices: p.hiddenLayerIndices,
              spatialIndex: lineSpatial,
              maxPickDistIso: Math.max(
                0.008,
                (isTouchOrPen ? 22 : 14) / Math.max(1, pageScreenH)
              ),
            });
            if (chain) {
              lastTapRef.current = null;
              const layerLbl = p.getLayerLabel(chain.layerIndex);
              const itemLbl = layerLbl || (chain.isCollinearChain ? t.recognizedLineTag : '');
              p.commitDistance(chain.p1, chain.p2, itemLbl);
              p.showToast(
                t.lineCapturedNotice(chain.segmentCount, itemLbl || t.distanceLabel),
                chain.layerIndex !== undefined
                  ? { label: t.toastAllOnLayerBtn, layerIndex: chain.layerIndex }
                  : null
              );
              return;
            }
          }
        }
      }

      if (
        p.activeTool === 'SCALE' &&
        p.draftPoints.length === 0 &&
        !p.pendingQuickScale &&
        p.renderedPage
      ) {
        const scalePool = p.getFastRecognitionPool(rawNorm);
        const scaleSpatial =
          scalePool === p.renderedPage.vectorSegments ? p.renderedPage.spatialIndex : undefined;
        if (scalePool.length > 0) {
          const chain = recognizeFastLineChain(scalePool, rawNorm, {
            aspectRatio: p.renderedPage.width / Math.max(1, p.renderedPage.height),
            hiddenLayerIndices: p.hiddenLayerIndices,
            spatialIndex: scaleSpatial,
            maxPickDistIso: Math.max(
              0.008,
              (isTouchOrPen ? 22 : 14) / Math.max(1, pageScreenH)
            ),
          });
          if (chain) {
            lastTapRef.current = null;
            p.setDraftPoints([]);
            p.setPendingQuickScale({ p1: chain.p1, p2: chain.p2 });
            const lbl = p.getLayerLabel(chain.layerIndex) || t.toolScale;
            p.showToast(t.scaleLineAppliedNotice(lbl));
            return;
          }
        }
      }

      if (p.activeTool === 'PAN') {
        const hit = findHitTarget(
          rawNorm,
          pageScreenW,
          pageScreenH,
          p.currentCalibration,
          p.currentPageMeasurements,
          isTouchOrPen ? 28 : 18
        );
        if (hit && hit.kind === 'MEASUREMENT_BODY') {
          p.setSelectedId(hit.itemId);
          p.setIsScaleSelected(false);
          lastTapRef.current = null;
          const hitItem = p.currentPageMeasurements.find((m) => m.id === hit.itemId);
          if (hitItem?.ductMeta) {
            p.focusDuctSegmentForQuickEdit(
              hit.segmentIndex ?? 0,
              { x: e.clientX, y: e.clientY },
              p.editingDuctMeasurement?.id === hitItem.id ? undefined : hitItem
            );
            return;
          }
          p.setQuickEditSegPopover(null);
        } else if (hit && hit.kind === 'CALIBRATION_BODY') {
          p.setIsScaleSelected(true);
          p.setSelectedId(null);
          p.setQuickEditSegPopover(null);
          lastTapRef.current = null;
        } else {
          const hadSelection = Boolean(
            p.selectedId || p.isScaleSelected || p.quickEditSegPopover
          );
          p.setSelectedId(null);
          p.setIsScaleSelected(false);
          p.setQuickEditSegPopover(null);

          if (!hadSelection && p.hoverMeasureEnabled && p.renderedPage) {
            if (p.renderedPage.vectorShapes && p.renderedPage.vectorShapes.length > 0) {
              const shapeHit = findHoveredVectorShape(
                rawNorm,
                p.renderedPage.vectorShapes,
                pageScreenW,
                pageScreenH,
                isTouchOrPen ? 22 : 12,
                p.hiddenLayerIndices,
                true
              );
              if (shapeHit) {
                lastTapRef.current = null;
                const lbl = p.getLayerLabel(shapeHit.shape.layerIndex);
                if (shapeHit.shape.closed) {
                  p.commitArea(shapeHit.shape.points, lbl);
                  p.showToast(
                    t.polygonCapturedNotice,
                    shapeHit.shape.layerIndex !== undefined
                      ? { label: t.toastAllOnLayerBtn, layerIndex: shapeHit.shape.layerIndex }
                      : null
                  );
                } else {
                  p.commitPolylineDistance(shapeHit.shape.points, lbl);
                  p.showToast(
                    t.polylineCapturedNotice,
                    shapeHit.shape.layerIndex !== undefined
                      ? { label: t.toastAllOnLayerBtn, layerIndex: shapeHit.shape.layerIndex }
                      : null
                  );
                }
                return;
              }
            }

            const panPool = p.getFastRecognitionPool(rawNorm);
            const panSpatial =
              panPool === p.renderedPage.vectorSegments ? p.renderedPage.spatialIndex : undefined;
            if (panPool.length > 0) {
              const chain = recognizeFastLineChain(panPool, rawNorm, {
                aspectRatio: p.renderedPage.width / Math.max(1, p.renderedPage.height),
                hiddenLayerIndices: p.hiddenLayerIndices,
                spatialIndex: panSpatial,
                maxPickDistIso: Math.max(
                  0.008,
                  (isTouchOrPen ? 22 : 13) / Math.max(1, pageScreenH)
                ),
              });
              if (chain) {
                lastTapRef.current = null;
                const layerLbl = p.getLayerLabel(chain.layerIndex);
                const itemLbl = layerLbl || (chain.isCollinearChain ? t.recognizedLineTag : '');
                p.commitDistance(chain.p1, chain.p2, itemLbl);
                p.showToast(
                  t.lineCapturedNotice(chain.segmentCount, itemLbl || t.distanceLabel),
                  chain.layerIndex !== undefined
                    ? { label: t.toastAllOnLayerBtn, layerIndex: chain.layerIndex }
                    : null
                );
                return;
              }
            }
          }

          const now = Date.now();
          const prevTap = lastTapRef.current;
          if (
            prevTap &&
            now - prevTap.time < 300 &&
            Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 28 &&
            p.viewportRef.current
          ) {
            lastTapRef.current = null;
            const cur = p.liveTransformRef.current;
            if (cur.zoom > p.fitScale * 1.85) {
              p.fitView();
            } else {
              const rect = p.viewportRef.current.getBoundingClientRect();
              const cx = e.clientX - rect.left;
              const cy = e.clientY - rect.top;
              const nextZoom = Math.min(p.maxZoomScale, cur.zoom * 2.35);
              const ratio = nextZoom / cur.zoom;
              p.commitViewportTransform(
                nextZoom,
                cx - (cx - cur.panX) * ratio,
                cy - (cy - cur.panY) * ratio,
                false
              );
            }
          } else {
            lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
          }
        }
        return;
      }

      if (!p.pendingQuickScale && p.renderedPage) {
        const anchor = p.draftPoints.length > 0 ? p.draftPoints[p.draftPoints.length - 1] : null;
        const useOrtho = p.orthoEnabled || p.shiftHeld || e.shiftKey;
        const { point: snappedPt, snap } = p.resolveSmartPoint(
          rawNorm,
          anchor,
          p.snapEnabled || p.geometrySnapEnabled,
          useOrtho
        );
        p.commitToolPointAt(snappedPt, {
          centerlineWidthIso: snap?.centerlineResult?.widthNormIso,
          stopBoundary: snap?.stopBoundary ?? null,
        });
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!p.renderedPage || !p.viewportRef.current) return;
    e.preventDefault();
    const rect = p.viewportRef.current.getBoundingClientRect();
    const menuX = Math.max(8, Math.min(rect.width - 220, e.clientX - rect.left));
    const menuY = Math.max(8, Math.min(rect.height - 140, e.clientY - rect.top));

    if (p.draftPoints.length > 0) {
      p.setContextMenu({ x: menuX, y: menuY, target: null, mode: 'DRAWING' });
      return;
    }

    if (p.pendingQuickScale) {
      p.setContextMenu({ x: menuX, y: menuY, target: null, mode: 'PENDING_SCALE' });
      return;
    }

    const rawNorm = p.clientToNorm(e.clientX, e.clientY);
    if (!rawNorm) {
      p.setContextMenu(null);
      return;
    }

    const hit = findHitTarget(
      rawNorm,
      p.renderedPage.width * p.zoom,
      p.renderedPage.height * p.zoom,
      p.currentCalibration,
      p.currentPageMeasurements,
      18
    );

    if (hit && (hit.kind === 'MEASUREMENT_HANDLE' || hit.kind === 'MEASUREMENT_BODY')) {
      p.setSelectedId(hit.itemId);
      p.setIsScaleSelected(false);
      p.setContextMenu({ x: menuX, y: menuY, target: hit, mode: 'MEASUREMENT' });
    } else if (hit && (hit.kind === 'CALIBRATION_HANDLE' || hit.kind === 'CALIBRATION_BODY')) {
      p.setIsScaleSelected(true);
      p.setSelectedId(null);
      p.setContextMenu({ x: menuX, y: menuY, target: hit, mode: 'SCALE' });
    } else {
      const pageScreenW = p.renderedPage.width * p.zoom;
      const pageScreenH = p.renderedPage.height * p.zoom;
      const shapeHit = findHoveredVectorShape(
        rawNorm,
        p.renderedPage.vectorShapes,
        pageScreenW,
        pageScreenH,
        14,
        p.hiddenLayerIndices,
        true
      );
      if (shapeHit) {
        p.setContextMenu({
          x: menuX,
          y: menuY,
          target: null,
          mode: 'VECTOR',
          vectorTarget: {
            id: shapeHit.shape.id,
            sourceKind:
              shapeHit.shape.sourceKind ?? (shapeHit.shape.closed ? 'POLYGON' : 'POLYLINE'),
            closed: shapeHit.shape.closed,
            points: shapeHit.shape.points,
            layerIndex: shapeHit.shape.layerIndex,
          },
        });
        return;
      }
      const segHit = findHoveredVectorSegment(
        rawNorm,
        p.renderedPage.vectorSegments,
        pageScreenW,
        pageScreenH,
        14,
        p.renderedPage.spatialIndex,
        p.hiddenLayerIndices
      );
      if (segHit) {
        p.setContextMenu({
          x: menuX,
          y: menuY,
          target: null,
          mode: 'VECTOR',
          vectorTarget: {
            id: `seg:${segHit.segment.p1.x.toFixed(4)},${segHit.segment.p1.y.toFixed(4)}`,
            sourceKind: 'SEGMENT',
            closed: false,
            points: [segHit.segment.p1, segHit.segment.p2],
            layerIndex: segHit.segment.layerIndex,
          },
        });
        return;
      }
      p.setContextMenu(null);
    }
  };

  return {
    zoomBy,
    setZoomPreset,
    handlePanToNormalized,
    runHoverDetectionsAt,
    handlePointerDown,
    handlePointerMove,
    handlePointerCancel,
    handlePointerUp,
    handleContextMenu,
  };
}
