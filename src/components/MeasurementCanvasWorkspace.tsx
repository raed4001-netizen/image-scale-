import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  CornerUpRight,
  Download,
  Eye,
  Focus,
  GitCompareArrows,
  Globe,
  Hand,
  HelpCircle,
  Info,
  Layers,
  Link2,
  ListPlus,
  Loader2,
  Magnet,
  Maximize2,
  MessageSquare,
  Moon,
  MoreHorizontal,
  Palette,
  Pentagon,
  Plus,
  Redo2,
  Ruler,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  Sun,
  TableProperties,
  Tag,
  Trash2,
  Triangle,
  Undo2,
  Wind,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AiBlueprintAnalysis,
  AiDetectedDimension,
  AiRecognizedFittingItem,
  AiRecognizedShapeItem,
  AiRecognizedShapesResponse,
  AiSelectLineCandidate,
  AiSelectLineResult,
  AiSuggestedScale,
  AppLanguage,
  CadDetectedShape,
  CadTraceHypothesis,
  DuctCenterlineSnapResult,
  DuctCorridorBoundary,
  DuctRunMetadata,
  DuctSmartCursorGuide,
  DuctVertexEvent,
  FastRecognizedLineResult,
  GiantDuctTraceResult,
  InspectedVectorTarget,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  Project,
  SnapResult,
  SymbolMatchResult,
  ToolMode,
  UserPreferences,
  WorkspaceSnapshot,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  computeMeasurementsTotals,
  computePolylineMetrics,
  computeViewportNormBounds,
  convertLength,
  findHitDuctSegmentIndex,
  findHitTarget,
  findSegmentMidpointHandle,
  formatNumeric,
  getPixelsPerDisplayUnit,
  getScaleFactorPerHeight,
  HitTarget,
  selectVisibleBulkMeasurementIds,
  solveCircularArcFromThreePoints,
} from '../utils/geometry';
import {
  clampCommonAngleThresholdDeg,
  DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
  DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
  findHoveredVectorSegment,
  findHoveredVectorShape,
  findLayerAtCanvasPoint,
  formatVisualPolarAngleDeg,
  HoveredVectorShapeHit,
} from '../utils/snapEngine';
import { extractLocalPdfDimensionMatches } from '../utils/pdfEngine';
import {
  parseDwgBufferFast,
  renderDwgSceneToCanvas,
  subscribeDwgHydration,
} from '../utils/dwgEngine';
import { resolveAiSelectedCandidate } from '../utils/aiLineSelection';
import {
  buildEnhancedAiSelectionCandidates,
  mergeAiFittingsIntoSchedule,
  refineAiRecognizedShapes,
} from '../utils/aiGeometrySnapper';
import {
  CadArcElbowHit,
  computeElbowArcLengthMm,
  insertVertexInDuctRun,
} from '../utils/smartDuctPathEngine';
import {
  collectTraceSegments,
  traceDisjointedPolyline,
} from '../utils/tracePathEngine';
import {
  computeLayerDetectedSummary,
} from '../utils/cadGeometry';
import {
  recognizeFastLineChain,
  traceGiantDuctLine,
} from '../utils/hvacDuctTakeoff';
import { resolveSnapToGeometryCenterline } from '../utils/ductCenterlineEngine';
import {
  extractNormalizedAnnotationsFromDwgTexts,
  findMatchingSymbolsAcrossDrawing,
} from '../utils/hvacFittingsAndSizesEngine';
import {
  createActiveDuctZoneFromMeta,
  MainDuctSizeSnapshot,
  propagateMainDuctSizeToSegments,
  resolveDuctSnapPolicy,
} from '../utils/ductSnapAndReducer';
import {
  detectLocalSegmentDuctInfo,
} from '../utils/ductMainLineSegments';
import type { ParsedHvacCalloutInfo } from '../utils/hvacLeaderTagEngine';
import { saveWorkspaceState } from '../utils/storage';
import { buildExportFile, ExportOptions, triggerBlobDownload } from '../utils/exportEngine';
import { CalibrationModal } from './CalibrationModal';
import { DuctOrderDrawer } from './DuctOrderDrawer';
import { ExportModal } from './ExportModal';
import { FocusPointsTarget, QuantitiesDrawer } from './QuantitiesDrawer';
import { WorkspaceSettingsPanel } from './WorkspaceSettingsPanel';
import { WorkspaceSettingsTabId } from '../utils/settingsTabsConfig';
import {
  computeCanvasFocusTransform,
  getMeasurementFocusPoints,
} from '../utils/quantitiesFocusAndSort';
import {
  updateDuctMeasurementMainLine,
  updateDuctMeasurementSegment,
} from '../utils/quantitiesDuctSummary';
import { LayersDrawer } from './LayersDrawer';
import { AiSelectLineBar } from './AiSelectLineBar';
import { AiScanPanel } from './AiScanPanel';
import { PageNavigatorModal } from './PageNavigatorModal';
import { BlueprintMinimap } from './BlueprintMinimap';
import { DynamicScaleBar } from './DynamicScaleBar';
import { EngineProgressCard } from './EngineProgressCard';
import { SmartDuctRunHud } from './SmartDuctRunHud';
import { DuctSegmentQuickEditPopover } from './DuctSegmentQuickEditPopover';
import { ClearanceHudBar } from './ClearanceHudBar';
import { useAndroidBackHandler } from '../hooks/useAndroidBackButton';
import {
  normalizeMinClearanceMm,
} from '../utils/clearanceMeasureEngine';
import type { CustomOrderAccessoryItem } from '../utils/hvacProcurementOrder';
import {
  loadProjectTakeoffItems,
  mergeTakeoffItemsBySpec,
  saveProjectTakeoffItems,
} from '../utils/projectTakeoffStorage';
import { FocusedVertexTarget, useDuctToolState } from '../features/ductTool/useDuctToolState';
import { useDuctViewportScanners } from '../features/ductTool/useDuctViewportScanners';
import {
  DuctDraftOverlayLayer,
  DuctFittingsOverlayLayer,
  DuctGiantTraceHoverLayer,
  DuctLeaderTetherAndMarqueeLayer,
  DuctSmartViewportLayer,
  DuctViewportCadElbowsLayer,
} from '../features/ductTool/DuctCanvasSvgOverlays';
import {
  DuctFloatingLineInfoReadout,
  DuctSmartDetectStrip,
} from '../features/ductTool/DuctFloatingOverlays';
import { useDuctDerivedState } from '../features/ductTool/useDuctDerivedState';
import { useDuctMutations } from '../features/ductTool/useDuctMutations';
import { useDuctLiveReadout } from '../features/ductTool/useDuctLiveReadout';
import { useDuctRunActions } from '../features/ductTool/useDuctRunActions';
import { useDuctStopGuide } from '../features/ductTool/useDuctStopGuide';
import { useDuctAiAndLeaderActions } from '../features/ductTool/useDuctAiAndLeaderActions';
import {
  buildCenterlineAutoDuctMeta,
  canForceFirstSegmentMainEdit,
  resolveDuctCrosshairAiming,
  resolveDuctElbowSnapTarget,
  resolveDuctHoverAiming,
  shouldSuppressStopBoundaryForArc,
} from '../features/ductTool/ductAimingHelpers';
import { useDuctDrawerAdapters } from '../features/ductTool/useDuctDrawerAdapters';
import { useClearanceToolController } from '../features/clearanceTool/useClearanceToolController';
import { ClearanceSvgOverlay } from '../features/clearanceTool/ClearanceSvgOverlay';
import { PDF_SCALE_RATIOS } from '../features/calibrationScale/calibrationHelpers';
import { CalibrationSvgOverlay } from '../features/calibrationScale/CalibrationSvgOverlay';
import { CalibrationTopHud } from '../features/calibrationScale/CalibrationTopHud';
import { useCalibrationScaleController } from '../features/calibrationScale/useCalibrationScaleController';
import { CanvasViewportStage } from '../features/canvasViewport/CanvasViewportStage';
import {
  renderCalloutSvg as renderCalloutSvgPrimitive,
} from '../features/canvasViewport/SvgOverlayPrimitives';
import { useCanvasViewportController } from '../features/canvasViewport/useCanvasViewportController';
import { FloatingEditBarsOverlay } from '../features/measureTools/FloatingEditBarsOverlay';
import {
  MeasureSavedAndHoverOverlay,
  SnapGlyphSvgOverlay,
} from '../features/measureTools/MeasureSvgOverlay';
import {
  LINE_COLOR_PALETTE,
  STROKE_WIDTH_OPTIONS,
  TOOL_COLORS,
} from '../features/measureTools/measureHelpers';
import { useMeasureAndSnapController } from '../features/measureTools/useMeasureAndSnapController';

interface MeasurementCanvasWorkspaceProps {
  project: Project;
  language: AppLanguage;
  displayUnit: MeasurementUnit;
  preferences: UserPreferences;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onChangeUnit: (unit: MeasurementUnit) => void;
  onToggleLanguage: () => void;
  onBack: () => void;
}

const UNITS: MeasurementUnit[] = ['mm', 'cm', 'm', 'in', 'ft'];

function cloneSnapshot(
  calibrations: Record<number, PageCalibration | undefined>,
  measurements: MeasurementItem[]
): WorkspaceSnapshot {
  const calsCopy: Record<number, PageCalibration | undefined> = {};
  for (const [k, v] of Object.entries(calibrations)) {
    if (v) {
      calsCopy[Number(k)] = { ...v, p1: { ...v.p1 }, p2: { ...v.p2 } };
    }
  }
  return {
    calibrations: calsCopy,
    measurements: measurements.map((m) => ({
      ...m,
      points: m.points.map((p) => ({ ...p })),
      ...(m.ductMeta
        ? {
            ductMeta: {
              ...m.ductMeta,
              events: m.ductMeta.events?.map((ev) => ({ ...ev })),
              segmentCurves: m.ductMeta.segmentCurves?.map((sc) => ({
                ...sc,
                ...(sc.apex ? { apex: { ...sc.apex } } : {}),
              })),
            },
          }
        : {}),
      ...(m.clearanceMeta ? { clearanceMeta: { ...m.clearanceMeta } } : {}),
    })),
  };
}

function normalizeUnit(u: string): MeasurementUnit {
  const lower = String(u || '').toLowerCase();
  if (lower === 'mm' || lower === 'cm' || lower === 'm' || lower === 'in' || lower === 'ft') {
    return lower;
  }
  return 'm';
}

export const MeasurementCanvasWorkspace: React.FC<MeasurementCanvasWorkspaceProps> = ({
  project,
  language,
  displayUnit,
  preferences,
  onUpdatePreferences,
  onChangeUnit,
  onToggleLanguage,
  onBack,
}) => {
  const t = TRANSLATIONS[language];
  const isRtl = language === 'ar';

  const snapEnabled = preferences.snapEnabled ?? true;
  const geometrySnapEnabled = preferences.geometrySnapEnabled ?? false;
  const orthoEnabled = preferences.orthoEnabled ?? false;
  const commonAngleSnapEnabled = preferences.commonAngleSnapEnabled ?? true;
  const angleSnapThreshold45Deg = clampCommonAngleThresholdDeg(
    preferences.angleSnapThreshold45Deg,
    DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG
  );
  const angleSnapThreshold90Deg = clampCommonAngleThresholdDeg(
    preferences.angleSnapThreshold90Deg,
    DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG
  );
  const chainMode = preferences.chainMode ?? false;
  const showSegmentLengths = preferences.showSegmentLengths ?? true;
  const showMeasurementLabels = preferences.showMeasurementLabels ?? true;
  const highlightLayerShapes = preferences.highlightLayerShapes ?? true;
  const hoverMeasureEnabled = preferences.hoverMeasureEnabled ?? true;
  const preferredStrokeColor = preferences.preferredStrokeColor ?? '#00E5FF';
  const preferredStrokeWidth = preferences.preferredStrokeWidth ?? 2.2;
  const applyScaleToAllPages = preferences.applyScaleToAllPages ?? true;
  const cadDarkMode = preferences.darkBlueprint ?? project.sourceType === 'DWG';
  const cadLineWeight = preferences.cadLineWeight ?? 1.0;
  const ductDimUnit = preferences.ductDimensionUnit ?? 'mm';
  const ductSnapMode = preferences.ductSnapMode ?? 'STRAIGHT';
  const minClearanceMm = normalizeMinClearanceMm(preferences.minClearanceMm);
  const ductGaugeGuideline = preferences.ductGaugeGuideline;
  const ductInsulationEnabled = preferences.ductInsulationEnabled ?? false;
  const ductInsulationThicknessMm = preferences.ductInsulationThicknessMm ?? 25;
  const ductSheetWidthM = preferences.ductSheetWidthM;
  const ductSheetLengthM = preferences.ductSheetLengthM;

  // Page & Panel Navigation state
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [isPageNavOpen, setIsPageNavOpen] = useState(false);
  const [isZoomPresetsOpen, setIsZoomPresetsOpen] = useState(false);
  const [isDisplayMenuOpen, setIsDisplayMenuOpen] = useState(false);
  const [settingsActiveTab, setSettingsActiveTab] = useState<WorkspaceSettingsTabId>('DISPLAY');

  // Measurements & Calibrations + Undo/Redo
  const [calibrations, setCalibrations] = useState<Record<number, PageCalibration | undefined>>({});
  const [measurements, setMeasurements] = useState<MeasurementItem[]>([]);
  const [projectTakeoffItems, setProjectTakeoffItems] = useState<CustomOrderAccessoryItem[]>(() =>
    loadProjectTakeoffItems(project.id)
  );
  useEffect(() => {
    setProjectTakeoffItems(loadProjectTakeoffItems(project.id));
  }, [project.id]);
  const [undoStack, setUndoStack] = useState<WorkspaceSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<WorkspaceSnapshot[]>([]);

  // Tool & Selection
  const [activeTool, setActiveTool] = useState<ToolMode>('PAN');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [isScaleSelected, setIsScaleSelected] = useState(false);
  const [draftPoints, setDraftPoints] = useState<NormalizedPoint[]>([]);
  const [hoverNorm, setHoverNorm] = useState<NormalizedPoint | null>(null);
  const [snapInfo, setSnapInfo] = useState<SnapResult | null>(null);
  const [hoveredSegment, setHoveredSegment] = useState<{
    segment: PdfVectorSegment;
    distPx: number;
    t: number;
    recognizedChain?: FastRecognizedLineResult | null;
  } | null>(null);
  const [hoverScreen, setHoverScreen] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPointerDownOnCanvas, setIsPointerDownOnCanvas] = useState(false);
  const [isDraggingAnyHandle, setIsDraggingAnyHandle] = useState(false);
  const [isPanningGesture, setIsPanningGesture] = useState(false);
  const isPanningGestureRef = useRef(isPanningGesture);
  isPanningGestureRef.current = isPanningGesture;
  const [lastPointerType, setLastPointerType] = useState<'mouse' | 'touch' | 'pen'>(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)')?.matches
      ? 'touch'
      : 'mouse'
  );
  const [touchAimState, setTouchAimState] = useState<{
    norm: NormalizedPoint;
    snap: SnapResult | null;
    screenX: number;
    screenY: number;
  } | null>(null);
  const touchHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchAimStateRef = useRef<{
    norm: NormalizedPoint;
    snap: SnapResult | null;
    screenX: number;
    screenY: number;
  } | null>(null);
  touchAimStateRef.current = touchAimState;
  const clearTouchHoldTimer = useCallback(() => {
    if (touchHoldTimerRef.current !== null) {
      clearTimeout(touchHoldTimerRef.current);
      touchHoldTimerRef.current = null;
    }
  }, []);
  useEffect(() => () => clearTouchHoldTimer(), [clearTouchHoldTimer]);
  const [focusedVertex, setFocusedVertex] = useState<FocusedVertexTarget | null>(null);
  const [draftNudgeStepPx, setDraftNudgeStepPx] = useState<1 | 5>(1);
  const [isStyleMenuOpen, setIsStyleMenuOpen] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isMobileAssistsOpen, setIsMobileAssistsOpen] = useState(false);
  const [isHintDismissed, setIsHintDismissed] = useState(false);
  const [shiftHeld, setShiftHeld] = useState(false);
  const [isCommandsOpen, setIsCommandsOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    target: HitTarget | null;
    mode: 'DRAWING' | 'PENDING_SCALE' | 'SCALE' | 'MEASUREMENT' | 'VECTOR';
    vectorTarget?: InspectedVectorTarget;
  } | null>(null);

  // Quantities Drawer, DWG Layers Drawer & Shape Info
  const [isQuantitiesOpen, setIsQuantitiesOpen] = useState(false);
  const [isLayersOpen, setIsLayersOpen] = useState(false);
  const [drawerHoveredMeasurementId, setDrawerHoveredMeasurementId] = useState<string | null>(null);
  const [canvasHoveredMeasurementId, setCanvasHoveredMeasurementId] = useState<string | null>(null);
  const activeHoveredMeasurementId = drawerHoveredMeasurementId ?? canvasHoveredMeasurementId;
  const [canReturnToQuantities, setCanReturnToQuantities] = useState(false);
  const [jumpBeacon, setJumpBeacon] = useState<{
    pageIndex: number;
    points: NormalizedPoint[];
    centerXNorm: number;
    centerYNorm: number;
    nonce: number;
  } | null>(null);
  const pendingFocusRef = useRef<{
    item: MeasurementItem;
    focusTarget?: FocusPointsTarget;
  } | null>(null);

  useEffect(() => {
    if (!jumpBeacon) return;
    const timer = setTimeout(() => setJumpBeacon(null), 2400);
    return () => clearTimeout(timer);
  }, [jumpBeacon]);
  const [inspectedTarget, setInspectedTarget] = useState<InspectedVectorTarget | null>(null);
  const [highlightedEdgeIndex, setHighlightedEdgeIndex] = useState<number | null>(null);

  const [isAiPanelOpen, setIsAiPanelOpen] = useState(false);
  const [isAiScanning, setIsAiScanning] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AiBlueprintAnalysis | null>(null);
  const [isSymbolMatchMode, setIsSymbolMatchMode] = useState(false);
  const [symbolMatchResult, setSymbolMatchResult] = useState<SymbolMatchResult | null>(null);

  const [isAiSelectOpen, setIsAiSelectOpen] = useState(false);
  const [aiSelectPrompt, setAiSelectPrompt] = useState('');
  const [isAiTapMode, setIsAiTapMode] = useState(false);
  const [isAiTraceMode, setIsAiTraceMode] = useState(false);
  const [isAiSelecting, setIsAiSelecting] = useState(false);
  const [aiSelectError, setAiSelectError] = useState<string | null>(null);
  const [aiSelectResult, setAiSelectResult] = useState<AiSelectLineResult | null>(null);
  const [aiSelectCandidates, setAiSelectCandidates] = useState<AiSelectLineCandidate[]>([]);
  const [aiTraceHypotheses, setAiTraceHypotheses] = useState<CadTraceHypothesis[]>([]);
  const [aiAltCursor, setAiAltCursor] = useState(0);
  const traceSeqRef = useRef(0);

  // AI View Shape Recognition
  const [isAiViewScanning, setIsAiViewScanning] = useState(false);
  const [aiScannedShapes, setAiScannedShapes] = useState<AiRecognizedShapeItem[]>([]);
  const [aiScannedSummary, setAiScannedSummary] = useState<string | null>(null);

  const {
    hoveredGiantDuct,
    setHoveredGiantDuct,
    hoveredCenterline,
    setHoveredCenterline,
    ductSystemManuallySet,
    setDuctSystemManuallySet,
    isDuctOrderOpen,
    setIsDuctOrderOpen,
    requestedDuctTab,
    setRequestedDuctTab,
    isAiDuctScanning,
    setIsAiDuctScanning,
    aiDuctError,
    setAiDuctError,
    aiDuctSummary,
    setAiDuctSummary,
    ductSystemFilter,
    setDuctSystemFilter,
    highlightedFittingGroup,
    setHighlightedFittingGroup,
    focusedFittingTarget,
    setFocusedFittingTarget,
    aiRecognizedFittings,
    setAiRecognizedFittings,
    isAiScanningFittings,
    setIsAiScanningFittings,
    ductDrawMode,
    setDuctDrawMode,
    ductPlacementMode,
    setDuctPlacementMode,
    pendingArcApex,
    setPendingArcApex,
    draftSegmentCurves,
    setDraftSegmentCurves,
    reducerEndMeta,
    setReducerEndMeta,
    isDuctBoxScanMode,
    setIsDuctBoxScanMode,
    ductMarqueePurpose,
    setDuctMarqueePurpose,
    ductBoxMarqueeRect,
    setDuctBoxMarqueeRect,
    latestScanLayerSizeGroups,
    setLatestScanLayerSizeGroups,
    latestScanSummaryText,
    setLatestScanSummaryText,
    hoveredCadArc,
    setHoveredCadArc,
    hoveredCadElbow,
    setHoveredCadElbow,
    ductStopAtCrossLines,
    setDuctStopAtCrossLines,
    hoveredDuctGuide,
    setHoveredDuctGuide,
    editingDuctMeasurementId,
    setEditingDuctMeasurementId,
    ductHudSheetSignal,
    setDuctHudSheetSignal,
    focusDuctSizeSignal,
    setFocusDuctSizeSignal,
    handleChangeDuctSnapMode,
    ductDraftMeta,
    setDuctDraftMeta,
    ductDraftSegments,
    setDuctDraftSegments,
    activeDuctZone,
    setActiveDuctZone,
    autoReducerOnDuctZoneChange,
    setAutoReducerOnDuctZoneChange,
    focusedDuctSegmentIndex,
    setFocusedDuctSegmentIndex,
    segmentFocusScrollSignal,
    setSegmentFocusScrollSignal,
    quickEditSegPopover,
    setQuickEditSegPopover,
    aiReadingSegmentIndex,
    setAiReadingSegmentIndex,
    ductVertexOverrides,
    setDuctVertexOverrides,
    isAiReadingDuctRun,
    setIsAiReadingDuctRun,
    aiReadDuctError,
    setAiReadDuctError,
    aiReadDuctSummary,
    setAiReadDuctSummary,
    smartOverlayFilters,
    setSmartOverlayFilters,
    ductShapeManuallyLocked,
    setDuctShapeManuallyLocked,
    smartViewportScan,
    setSmartViewportScan,
    smartScanAiOverlay,
    setSmartScanAiOverlay,
    isSmartAiScanning,
    setIsSmartAiScanning,
    hoveredSmartSymbol,
    setHoveredSmartSymbol,
    draftAttachedSymbols,
    setDraftAttachedSymbols,
    ductLeaderPickTarget,
    setDuctLeaderPickTarget,
    tagReadMarqueeRect,
    setTagReadMarqueeRect,
    isAiReadingLeader,
    setIsAiReadingLeader,
    activeLeaderTether,
    setActiveLeaderTether,
    ductFlowUnitSignal,
    setDuctFlowUnitSignal,
    ductBoxMarqueeRef,
    tagReadMarqueeRef,
    liveDuctLineInfoRef,
    resetDuctDraftState,
    applyDuctLineInfoToDraft,
  } = useDuctToolState({
    onUpdatePreferences,
    draftPointsLength: draftPoints.length,
    setDraftPoints,
    setFocusedVertex,
    setTouchAimState,
  });

  // Export modal & toast
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<{
    label: string;
    layerIndex: number;
  } | null>(null);

  const hoverRafRef = useRef<number | null>(null);
  const latestHoverProbeRef = useRef<{
    rawNorm: NormalizedPoint;
    clientX: number;
    clientY: number;
    isTouchOrPen: boolean;
    useOrtho: boolean;
  } | null>(null);
  const runHoverDetectionsAtRef = useRef<
    (rawNorm: NormalizedPoint, isTouchOrPen: boolean, useOrtho: boolean) => unknown
  >(() => undefined);

  useEffect(() => {
    return () => {
      if (hoverRafRef.current !== null) {
        cancelAnimationFrame(hoverRafRef.current);
        hoverRafRef.current = null;
      }
    };
  }, []);

  const isCoarsePointer =
    typeof window !== 'undefined' &&
    Boolean(window.matchMedia?.('(pointer: coarse)')?.matches);

  // Pointer tracking refs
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
  const spacePressedRef = useRef(false);
  const pointerDownAtRef = useRef(0);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const resetPendingQuickScaleRef = useRef<() => void>(() => {});

  const handleDocumentDataLoaded = useCallback(
    (data: {
      calibrations: Record<number, PageCalibration | undefined>;
      measurements: MeasurementItem[];
    }) => {
      setCalibrations(data.calibrations);
      setMeasurements(data.measurements);
      setUndoStack([]);
      setRedoStack([]);
    },
    []
  );

  const handlePageSwitchReset = useCallback(() => {
    setDraftPoints([]);
    setSelectedId(null);
    setIsScaleSelected(false);
    setContextMenu(null);
    resetPendingQuickScaleRef.current();
    setAiAnalysis(null);
    setAiError(null);
    setSmartScanAiOverlay(null);
    setHoveredSmartSymbol(null);
  }, [setSmartScanAiOverlay, setHoveredSmartSymbol]);

  const handleWheelGesture = useCallback(() => {
    if (pendingGestureRef.current) {
      pendingGestureRef.current.moved = true;
    }
  }, []);

  const {
    doc,
    renderedPage,
    cadHydrationRev,
    isLoadingDoc,
    docLoadProgress,
    cadIndexProgress,
    docError,
    effectivePageCount,
    pageTitles,
    pageCacheRef,
    baseCanvasRef,
    webglCanvasRef,
    cadTextCanvasRef,
    layerSpotlightCanvasRef,
    webglCtrlRef,
    isWebGLCadActive,
    hdTileWrapperRefs,
    visibleHdTiles,
    primaryHdTile,
    dwgLayouts,
    activeDwgScene,
    dwgLayers,
    hiddenLayerIndices,
    isolatedLayerIndex,
    isolatedSystem,
    isLayerPickerActive,
    setIsLayerPickerActive,
    pickedLayerIndex,
    setPickedLayerIndex,
    hoveredLayerIndex,
    setHoveredLayerIndex,
    hoveredShape,
    setHoveredShape,
    visibleLayersCount,
    shapeCountByLayer,
    getLayerLabel,
    activeSpotlightLayerIndex,
    handleToggleLayerVisibility,
    handleIsolateLayer,
    handleShowAllLayers,
    handleIsolateSystem,
    handleClearSystemIsolation,
    handleHideAllLayers,
    diffInputRef,
    diffRevisionDoc,
    setDiffRevisionDoc,
    diffViewMode,
    setDiffViewMode,
    diffAlignMode,
    setDiffAlignMode,
    isDiffLoading,
    setIsDiffLoading,
    diffResult,
    viewportRef,
    baseTransformRef,
    stageTransformRef,
    viewportSize,
    zoom,
    fitScale,
    fullFitScale,
    focusFitScale,
    cadViewMode,
    pan,
    focusBounds,
    minZoomScale,
    maxZoomScale,
    liveTransformRef,
    rafTransformRef,
    wheelIdleTimerRef,
    wasPinchingRef,
    lastWheelOrPinchAtRef,
    isGesturingFast,
    setIsGesturingFast,
    isGesturingFastRef,
    adaptiveProfile,
    fitFocusDrawing,
    fitFullView,
    fitView,
    zoomBy,
    setZoomPreset,
    handlePanToNormalized,
    commitViewportTransform,
    clientToNorm,
    getFastRecognitionPool,
    zoomPercent,
  } = useCanvasViewportController({
    project,
    currentPageIndex,
    cadDarkMode,
    cadLineWeight,
    isPanningGesture,
    highlightLayerShapes,
    isCoarsePointer,
    onDocumentDataLoaded: handleDocumentDataLoaded,
    onPageSwitchReset: handlePageSwitchReset,
    onWheelGesture: handleWheelGesture,
  });

  const showToast = useCallback(
    (msg: string, action?: { label: string; layerIndex: number } | null) => {
      setToastMessage(msg);
      setToastAction(action ?? null);
      const duration = action ? 3800 : 2400;
      setTimeout(() => {
        setToastMessage((curr) => {
          if (curr === msg) {
            setToastAction(null);
            return null;
          }
          return curr;
        });
      }, duration);
    },
    []
  );

  // Undo snapshot + Calibration & Scale controller
  const pushUndoSnapshot = useCallback(
    (snap?: WorkspaceSnapshot) => {
      const s = snap ?? cloneSnapshot(calibrations, measurements);
      setUndoStack((prev) => [...prev.slice(-39), s]);
      setRedoStack([]);
    },
    [calibrations, measurements]
  );

  const {
    pendingQuickScale,
    setPendingQuickScale,
    pendingCalModal,
    setPendingCalModal,
    dragPendingScaleRef,
    currentCalibration,
    pxPerDisplayUnit,
    closestPdfHint,
    reconcileDismissedOnUndoRedo,
    applyScaleValues,
    handleCopyScaleToAllPages,
    handleApplyPdfRatio,
    handleApplyCadAutoScale,
    handleClearCalibration,
    updateCalibrationEndpointsOnDrag,
  } = useCalibrationScaleController({
    project,
    doc,
    renderedPage,
    currentPageIndex,
    pageCacheRef,
    calibrations,
    setCalibrations,
    displayUnit,
    applyScaleToAllPages,
    onUpdatePreferences,
    pushUndoSnapshot,
    setActiveTool,
    setDraftPoints,
    setIsScaleSelected,
    showToast,
    t,
  });

  resetPendingQuickScaleRef.current = () => setPendingQuickScale(null);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    const current = cloneSnapshot(calibrations, measurements);
    reconcileDismissedOnUndoRedo(calibrations, prev.calibrations);
    setRedoStack((r) => [...r, current]);
    setUndoStack((u) => u.slice(0, -1));
    setCalibrations(prev.calibrations);
    setMeasurements(prev.measurements);
    setSelectedId(null);
  }, [undoStack, calibrations, measurements, reconcileDismissedOnUndoRedo]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const current = cloneSnapshot(calibrations, measurements);
    reconcileDismissedOnUndoRedo(calibrations, next.calibrations);
    setUndoStack((u) => [...u, current]);
    setRedoStack((r) => r.slice(0, -1));
    setCalibrations(next.calibrations);
    setMeasurements(next.measurements);
    setSelectedId(null);
  }, [redoStack, calibrations, measurements, reconcileDismissedOnUndoRedo]);

  useEffect(() => {
    const onCapExport = (e: Event) => {
      const detail = (e as CustomEvent<{ filename?: string; outcome?: string }>).detail;
      if (!detail?.filename) return;
      showToast(
        detail.outcome === 'shared'
          ? t.androidSharedNotice(detail.filename)
          : t.androidSavedToDocumentsNotice(detail.filename)
      );
    };
    window.addEventListener('scalemeter:capacitor-export', onCapExport);
    return () => window.removeEventListener('scalemeter:capacitor-export', onCapExport);
  }, [showToast, t]);

  useAndroidBackHandler(
    Boolean(isExportOpen || isPageNavOpen || pendingCalModal || isAiPanelOpen || inspectedTarget),
    () => {
      if (isExportOpen) setIsExportOpen(false);
      else if (isPageNavOpen) setIsPageNavOpen(false);
      else if (pendingCalModal) setPendingCalModal(null);
      else if (isAiPanelOpen) setIsAiPanelOpen(false);
      else if (inspectedTarget) setInspectedTarget(null);
    },
    45
  );

  useAndroidBackHandler(
    Boolean(
      contextMenu ||
        isDisplayMenuOpen ||
        isZoomPresetsOpen ||
        isMobileMoreOpen ||
        isMobileAssistsOpen ||
        isStyleMenuOpen ||
        isCommandsOpen
    ),
    () => {
      setContextMenu(null);
      setIsDisplayMenuOpen(false);
      setIsZoomPresetsOpen(false);
      setIsMobileMoreOpen(false);
      setIsMobileAssistsOpen(false);
      setIsStyleMenuOpen(false);
      setIsCommandsOpen(false);
    },
    40
  );

  useAndroidBackHandler(
    Boolean(
      isQuantitiesOpen ||
        isDuctOrderOpen ||
        isLayersOpen ||
        isAiSelectOpen ||
        editingDuctMeasurementId
    ),
    () => {
      if (isQuantitiesOpen) setIsQuantitiesOpen(false);
      else if (isDuctOrderOpen) setIsDuctOrderOpen(false);
      else if (isLayersOpen) setIsLayersOpen(false);
      else if (isAiSelectOpen) {
        traceSeqRef.current++;
        setIsAiSelectOpen(false);
        setIsAiTapMode(false);
        setIsAiTraceMode(false);
      } else if (editingDuctMeasurementId) {
        resetDuctDraftState();
      }
    },
    30
  );

  useAndroidBackHandler(
    Boolean(ductLeaderPickTarget || isDuctBoxScanMode),
    () => {
      if (ductLeaderPickTarget) {
        tagReadMarqueeRef.current = null;
        setTagReadMarqueeRect(null);
        setDuctLeaderPickTarget(null);
      }
      if (isDuctBoxScanMode) {
        setIsDuctBoxScanMode(false);
        setDuctMarqueePurpose('SCAN');
        ductBoxMarqueeRef.current = null;
        setDuctBoxMarqueeRect(null);
      }
    },
    20
  );

  useAndroidBackHandler(
    Boolean(pendingQuickScale || draftPoints.length > 0),
    () => {
      if (pendingQuickScale) setPendingQuickScale(null);
      if (draftPoints.length > 0) resetDuctDraftState();
    },
    15
  );

  useAndroidBackHandler(
    Boolean(selectedId || isScaleSelected),
    () => {
      setSelectedId(null);
      setIsScaleSelected(false);
    },
    10
  );

  useEffect(() => {
    setIsLayersOpen(false);
  }, [doc]);

  useEffect(() => {
    setInspectedTarget(null);
    setHighlightedEdgeIndex(null);
    setAiSelectResult(null);
    setAiSelectError(null);
    setIsAiTapMode(false);
  }, [doc, currentPageIndex]);

  // Persist workspace changes to IndexedDB
  const isFirstLoadRef = useRef(true);
  useEffect(() => {
    if (isLoadingDoc) return;
    if (isFirstLoadRef.current) {
      isFirstLoadRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      saveWorkspaceState(project.id, calibrations, measurements).catch(() => {});
    }, 150);
    return () => clearTimeout(timer);
  }, [project.id, calibrations, measurements, isLoadingDoc]);

  const currentPageMeasurements = useMemo(
    () => measurements.filter((m) => m.pageIndex === currentPageIndex),
    [measurements, currentPageIndex]
  );
  const currentPageDrawnDuctMeasurements = useMemo(
    () => currentPageMeasurements.filter((m) => Boolean(m.ductMeta)),
    [currentPageMeasurements]
  );
  const selectedMeasurement = useMemo(
    () => currentPageMeasurements.find((m) => m.id === selectedId) ?? null,
    [currentPageMeasurements, selectedId]
  );

  const pageMeasurementsTotals = useMemo(() => {
    if (!renderedPage || currentPageMeasurements.length === 0) return null;
    return computeMeasurementsTotals(
      currentPageMeasurements,
      renderedPage.width,
      renderedPage.height,
      currentCalibration,
      displayUnit,
      language
    );
  }, [currentPageMeasurements, renderedPage, currentCalibration, displayUnit, language]);

  const isolatedLayerObj = useMemo(
    () =>
      isolatedLayerIndex !== null
        ? dwgLayers.find((l) => l.index === isolatedLayerIndex) ?? null
        : null,
    [dwgLayers, isolatedLayerIndex]
  );

  const isolatedLayerSummary = useMemo(() => {
    if (isolatedLayerIndex === null || !renderedPage) return null;
    return computeLayerDetectedSummary(
      renderedPage.vectorShapes,
      renderedPage.vectorSegments,
      isolatedLayerIndex,
      renderedPage.width,
      renderedPage.height,
      currentCalibration,
      displayUnit,
      language
    );
  }, [isolatedLayerIndex, renderedPage, currentCalibration, displayUnit, language]);

  const viewportNormBounds = useMemo(() => {
    if (!renderedPage) {
      return { minX: 0, minY: 0, maxX: 1, maxY: 1 };
    }
    return computeViewportNormBounds(
      pan.x,
      pan.y,
      zoom,
      viewportSize.width,
      viewportSize.height,
      renderedPage.width,
      renderedPage.height,
      64
    );
  }, [pan.x, pan.y, zoom, viewportSize.width, viewportSize.height, renderedPage]);

  const bulkLabelPlan = useMemo(() => {
    if (!renderedPage || currentPageMeasurements.length === 0) {
      return {
        visibleItemIds: new Set<string>(),
        detailIds: new Set<string>(),
        compactLabelIds: new Set<string>(),
        zoomTier: 'DETAIL' as const,
        labelOffsets: {} as Record<string, { dx: number; dy: number }>,
      };
    }
    return selectVisibleBulkMeasurementIds(
      currentPageMeasurements,
      viewportNormBounds,
      renderedPage.width,
      renderedPage.height,
      zoom,
      {
        selectedId,
        hoveredId: activeHoveredMeasurementId,
        showLabels: showMeasurementLabels,
        maxLabels: 180,
        minScreenSpanPx: 14,
        cellWidthPx: 68,
        cellHeightPx: 22,
      }
    );
  }, [
    renderedPage,
    currentPageMeasurements,
    viewportNormBounds,
    zoom,
    selectedId,
    activeHoveredMeasurementId,
    showMeasurementLabels,
  ]);

  // Instant local deterministic PDF dimension matches
  const localPdfMatches = useMemo(() => {
    if (!renderedPage) return [];
    return extractLocalPdfDimensionMatches(
      renderedPage.vectorSegments,
      renderedPage.textHints
    );
  }, [renderedPage]);

  const {
    resolveSmartPoint,
    commitDistance,
    commitPolylineDistance,
    commitAngle,
    commitArea,
    commitNote,
    handleTakeoffLayer,
    handleDeleteById,
    handleUpdateLabel,
    handleUpdateStyle,
    handleClearScopeMeasurements,
    handleNudgeVertex,
    handleDeleteVertex,
    handleInsertMidpointAfterVertex,
  } = useMeasureAndSnapController({
    project,
    renderedPage,
    currentPageIndex,
    currentCalibration,
    currentPageMeasurements,
    activeTool,
    language,
    t,
    zoom,
    isCoarsePointer,
    shiftHeld,
    orthoEnabled,
    commonAngleSnapEnabled,
    angleSnapThreshold90Deg,
    angleSnapThreshold45Deg,
    geometrySnapEnabled,
    chainMode,
    preferredStrokeColor,
    preferredStrokeWidth,
    hiddenLayerIndices,
    dwgLayers,
    ductSnapMode,
    ductPlacementMode,
    ductStopAtCrossLines,
    draftPoints,
    setDraftPoints,
    draftSegmentCurves,
    setDraftSegmentCurves,
    ductDraftSegments,
    setDuctDraftSegments,
    ductVertexOverrides,
    setDuctVertexOverrides,
    selectedId,
    setSelectedId,
    focusedVertex,
    setFocusedVertex,
    editingDuctMeasurementId,
    measurements,
    setMeasurements,
    setActiveTool,
    setQuickEditSegPopover,
    setIsLayersOpen,
    setIsQuantitiesOpen,
    pushUndoSnapshot,
    getFastRecognitionPool,
    showToast,
  });

  const handleChangeProjectTakeoffItems = useCallback(
    (next: CustomOrderAccessoryItem[]) => {
      setProjectTakeoffItems(next);
      saveProjectTakeoffItems(project.id, next);
    },
    [project.id]
  );

  const handleAddTakeoffItemsToProject = useCallback(
    (incoming: CustomOrderAccessoryItem[]) => {
      if (incoming.length === 0) return;
      setProjectTakeoffItems((prev) => {
        const merged = mergeTakeoffItemsBySpec(prev, incoming);
        saveProjectTakeoffItems(project.id, merged);
        return merged;
      });
      showToast(t.ductCalcAddedNotice(incoming.length));
    },
    [project.id, showToast, t]
  );

  const cadTextAnnotationsList = useMemo(() => {
    if (!renderedPage) return [];
    if (renderedPage.cadTextAnnotations && renderedPage.cadTextAnnotations.length > 0) {
      return renderedPage.cadTextAnnotations;
    }
    return extractNormalizedAnnotationsFromDwgTexts(
      activeDwgScene?.texts,
      activeDwgScene?.paddedBounds
    );
  }, [renderedPage, activeDwgScene?.texts, activeDwgScene?.paddedBounds]);

  const {
    editingDuctMeasurement,
    editingLiveDuctMeta,
    activeDuctPoints,
    ductLineCounter,
    existingDuctOptionGroups,
    activeDuctCurves,
    activeDuctSegments,
    smartDuctAnalysis,
    mergedDuctEvents,
    ductMainFallbackMeta,
  } = useDuctDerivedState({
    editingDuctMeasurementId,
    currentPageMeasurements,
    activeTool,
    draftPoints,
    draftSegmentCurves,
    ductDraftSegments,
    ductDraftMeta,
    ductVertexOverrides,
    renderedPage,
    currentCalibration,
    displayUnit,
    language,
    dwgLayers,
    cadTextAnnotationsList,
    hiddenLayerIndices,
    activeDuctZone,
    setActiveDuctZone,
  });

  const {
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
  } = useDuctMutations({
    renderedPage,
    currentCalibration,
    language,
    ductDimUnit,
    viewportSize,
    currentPageMeasurements,
    editingDuctMeasurement,
    activeDuctPoints,
    draftPoints,
    pendingArcApex,
    draftSegmentCurves,
    ductDraftSegments,
    ductDraftMeta,
    reducerEndMeta,
    ductVertexOverrides,
    smartDuctAnalysis,
    mergedDuctEvents,
    ductMainFallbackMeta,
    ductColor: TOOL_COLORS.DUCT,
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
  });


  const { mergedSmartViewport, viewportCadElbows } = useDuctViewportScanners({
    activeTool,
    renderedPage,
    isPanningGesture,
    isGesturingFast,
    pendingQuickScale: Boolean(pendingQuickScale),
    pan,
    zoom,
    viewportSize,
    activeDwgScene,
    dwgLayers,
    cadTextAnnotationsList,
    hiddenLayerIndices,
    currentCalibration,
    language,
    cadHydrationRev,
    isCoarsePointer,
    isMobileProfile: adaptiveProfile.isMobileProfile,
    ductShape: ductDraftMeta.shape,
    ductWidthMm: ductDraftMeta.widthMm,
    ductDiameterMm: ductDraftMeta.diameterMm,
    ductElbowRadiusMode: ductDraftMeta.elbowRadiusMode,
    smartViewportScan,
    setSmartViewportScan,
    smartScanAiOverlay,
    setHoveredSmartSymbol,
  });

  const {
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
  } = useDuctRunActions({
    projectId: project.id,
    currentPageIndex,
    doc,
    renderedPage,
    activeDwgScene,
    dwgLayers,
    cadTextAnnotationsList,
    hiddenLayerIndices,
    currentCalibration,
    displayUnit,
    language,
    preferredStrokeWidth,
    ductColor: TOOL_COLORS.DUCT,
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
    ductSystemManuallySet,
    ductStopAtCrossLines,
    isSmartAiScanning,
    mergedSmartSymbols: mergedSmartViewport.symbols,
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
  });

  const {
    handleAiSnapDucts,
    handleAutoAlignDuctRun,
    handleAiReadFocusedDuctRun,
    handleCadFillSegment,
    applyParsedCalloutToDuctTool,
    handlePickLeaderTagAtPoint,
    handlePickLeaderTagInBox,
  } = useDuctAiAndLeaderActions({
    projectId: project.id,
    currentPageIndex,
    doc,
    renderedPage,
    activeDwgScene,
    dwgLayers,
    cadTextAnnotationsList,
    hiddenLayerIndices,
    calibrations,
    currentCalibration,
    language,
    preferredStrokeWidth,
    ductColor: TOOL_COLORS.DUCT,
    cadDarkMode,
    cadLineWeight,
    viewportSize,
    liveTransformRef,
    measurements,
    editingDuctMeasurement,
    activeDuctPoints,
    activeDuctCurves,
    activeDuctSegments,
    mergedDuctEvents,
    ductDraftMeta,
    smartDuctAnalysis,
    focusedDuctSegmentIndex,
    ductLeaderPickTarget,
    getLayerLabel,
    getFastRecognitionPool,
    pushUndoSnapshot,
    showToast,
    handleUpdateDuctSegmentSpec,
    handleUpdateDuctMeasurement,
    setMeasurements,
    setDraftPoints,
    setDraftSegmentCurves,
    setDuctDraftSegments,
    setDuctVertexOverrides,
    setDuctDraftMeta,
    setActiveDuctZone,
    setFocusedDuctSegmentIndex,
    setDuctShapeManuallyLocked,
    setDuctSystemManuallySet,
    setIsAiDuctScanning,
    setAiDuctError,
    setAiDuctSummary,
    setIsAiReadingDuctRun,
    setAiReadingSegmentIndex,
    setAiReadDuctError,
    setAiReadDuctSummary,
    setIsAiReadingLeader,
    setDuctLeaderPickTarget,
    setActiveLeaderTether,
    setDuctFlowUnitSignal,
    setIsQuantitiesOpen,
    setIsDuctOrderOpen,
  });


  const focusMeasurementOnCanvas = useCallback(
    (item: MeasurementItem, focusTarget?: FocusPointsTarget) => {
      if (!renderedPage || item.pageIndex !== currentPageIndex) {
        pendingFocusRef.current = { item, focusTarget };
        return;
      }
      const focusPts = getMeasurementFocusPoints(item, focusTarget);
      const res = computeCanvasFocusTransform({
        points: focusPts,
        pageWidthPx: renderedPage.width,
        pageHeightPx: renderedPage.height,
        viewportWidth: viewportSize.width,
        viewportHeight: viewportSize.height,
        currentZoom: liveTransformRef.current.zoom,
        minZoom: minZoomScale,
        maxZoom: maxZoomScale,
      });
      if (!res) return;
      commitViewportTransform(res.zoom, res.panX, res.panY, false);
      setJumpBeacon({
        pageIndex: item.pageIndex,
        points: focusPts,
        centerXNorm: res.centerXNorm,
        centerYNorm: res.centerYNorm,
        nonce: Date.now(),
      });
    },
    [
      renderedPage,
      currentPageIndex,
      viewportSize.width,
      viewportSize.height,
      minZoomScale,
      maxZoomScale,
      commitViewportTransform,
    ]
  );

  useEffect(() => {
    const pending = pendingFocusRef.current;
    if (!pending || !renderedPage || pending.item.pageIndex !== currentPageIndex) return;
    pendingFocusRef.current = null;
    focusMeasurementOnCanvas(pending.item, pending.focusTarget);
  }, [renderedPage, currentPageIndex, focusMeasurementOnCanvas]);




  const handleBatchUpdateDuctMeta = useCallback(
    (
      updates: Array<{ id: string; patch: Partial<DuctRunMetadata> }>,
      pushUndo = true
    ) => {
      if (updates.length === 0) return;
      if (pushUndo) {
        pushUndoSnapshot();
      }
      const updateMap = new Map(updates.map((u) => [u.id, u.patch]));
      const cal = currentCalibration;
      const w = cal?.pageWidthPx ?? renderedPage?.width ?? 1000;
      const h = cal?.pageHeightPx ?? renderedPage?.height ?? 1000;
      const opts = {
        language,
        calibration: cal,
        aspectRatio: w / Math.max(1, h),
      };
      setMeasurements((prev) =>
        prev.map((m) => {
          const patch = updateMap.get(m.id);
          if (!patch || !m.ductMeta) return m;
          const next = updateDuctMeasurementMainLine(
            m,
            {
              ...(patch.mainLineName !== undefined
                ? { mainLineName: patch.mainLineName }
                : {}),
              ...(patch.optionGroup !== undefined
                ? { optionGroup: patch.optionGroup }
                : {}),
              ...(patch.exportStatus !== undefined
                ? { exportStatus: patch.exportStatus }
                : {}),
              ...('exportedAt' in patch ? { exportedAt: patch.exportedAt } : {}),
              ...(patch.lineNumber !== undefined
                ? { lineNumber: patch.lineNumber }
                : {}),
            },
            opts
          );
          return {
            ...m,
            ductMeta: next.ductMeta,
            label: next.label,
          };
        })
      );
      if (editingDuctMeasurementId) {
        const activePatch = updateMap.get(editingDuctMeasurementId);
        if (activePatch) {
          setDuctDraftMeta((prev) => ({
            ...prev,
            ...(activePatch.mainLineName !== undefined
              ? { mainLineName: activePatch.mainLineName }
              : {}),
            ...(activePatch.optionGroup !== undefined
              ? { optionGroup: activePatch.optionGroup }
              : {}),
          }));
        }
      }
    },
    [
      pushUndoSnapshot,
      currentCalibration,
      renderedPage?.width,
      renderedPage?.height,
      language,
      editingDuctMeasurementId,
    ]
  );

  const handleAutoFillQuantitiesSegmentFromCad = useCallback(
    (item: MeasurementItem, segIdx: number) => {
      if (!renderedPage || segIdx < 0 || segIdx + 1 >= item.points.length) return;
      const p1 = item.points[segIdx];
      const p2 = item.points[segIdx + 1];
      const pool =
        renderedPage.vectorSegments.length > 0
          ? renderedPage.vectorSegments
          : getFastRecognitionPool({
              x: (p1.x + p2.x) * 0.5,
              y: (p1.y + p2.y) * 0.5,
            });
      const cal = calibrations[item.pageIndex];
      const w = cal?.pageWidthPx ?? renderedPage.width;
      const h = cal?.pageHeightPx ?? renderedPage.height;
      const aspect = w / Math.max(1, h);
      const det = detectLocalSegmentDuctInfo({
        p1,
        p2,
        segments: pool,
        textAnnotations: cadTextAnnotationsList,
        layers: dwgLayers,
        hiddenLayerIndices,
        spatialIndex: pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined,
        calibration: cal,
        aspectRatio: aspect,
      });
      if (!det.found) {
        showToast(t.ductSegCadNoTagNotice);
        return;
      }
      const next = updateDuctMeasurementSegment(
        item,
        segIdx,
        {
          ...(det.name ? { name: det.name } : {}),
          ...(det.shape ? { shape: det.shape } : {}),
          ...(det.widthMm ? { widthMm: det.widthMm } : {}),
          ...(det.heightMm ? { heightMm: det.heightMm } : {}),
          ...(det.diameterMm ? { diameterMm: det.diameterMm } : {}),
          ...(det.elevationMm !== undefined ? { elevationMm: det.elevationMm } : {}),
          ...(det.elevationRef ? { elevationRef: det.elevationRef } : {}),
          ...(det.cfm !== undefined ? { cfm: det.cfm } : {}),
          ...(det.info ? { info: det.info } : {}),
          ...(det.leaderLink ? { leaderLink: det.leaderLink } : {}),
          source: 'CAD',
        },
        { language, calibration: cal, aspectRatio: aspect }
      );
      if (det.leaderLink) {
        setActiveLeaderTether(det.leaderLink);
      }
      handleUpdateDuctMeasurement(item.id, { ...next, pushUndo: true });
    },
    [
      renderedPage,
      getFastRecognitionPool,
      calibrations,
      cadTextAnnotationsList,
      dwgLayers,
      hiddenLayerIndices,
      showToast,
      t.ductSegCadNoTagNotice,
      language,
      handleUpdateDuctMeasurement,
    ]
  );


  const isCrosshairActive =
    renderedPage !== null &&
    activeTool !== 'PAN' &&
    !pendingQuickScale &&
    !pendingCalModal &&
    !isExportOpen;

  const isTouchPressAiming = touchAimState !== null;
  const isDesktopMouseAiming =
    isCrosshairActive && !isCoarsePointer && lastPointerType === 'mouse';

  const crosshairNorm = useMemo<NormalizedPoint | null>(() => {
    if (!renderedPage || !isCrosshairActive) return null;
    const cx = viewportSize.width / 2;
    const cy = viewportSize.height / 2;
    const px = (cx - pan.x) / zoom;
    const py = (cy - pan.y) / zoom;
    return {
      x: Math.max(0, Math.min(1, px / renderedPage.width)),
      y: Math.max(0, Math.min(1, py / renderedPage.height)),
    };
  }, [renderedPage, isCrosshairActive, viewportSize.width, viewportSize.height, pan.x, pan.y, zoom]);

  const {
    clearanceLaserMode,
    clearanceCrossDir,
    setClearanceCrossDir,
    lockedClearanceSource,
    setLockedClearanceSource,
    activeClearanceProbe,
    handleClearanceActionAt,
    handleChangeClearanceLaserMode,
    handleUnlockClearanceSource,
  } = useClearanceToolController({
    projectId: project.id,
    currentPageIndex,
    activeTool,
    renderedPage,
    currentPageMeasurements,
    currentCalibration,
    dwgLayers,
    hiddenLayerIndices,
    displayUnit,
    language,
    preferredStrokeWidth,
    clearanceColor: TOOL_COLORS.CLEARANCE,
    initialClearanceLaserMode: preferences.clearanceLaserMode ?? 'AUTO_PAIR',
    zoom,
    isCoarsePointer,
    isPanningGesture,
    isDraggingAnyHandle,
    isLayerPickerActive,
    isAiTapMode,
    isAiTraceMode,
    pendingQuickScale: Boolean(pendingQuickScale),
    hoverNorm,
    touchAimNorm: touchAimState?.norm ?? null,
    isDesktopMouseAiming,
    isCrosshairActive,
    crosshairNorm,
    getFastRecognitionPool,
    pushUndoSnapshot,
    setMeasurements,
    setSelectedId,
    onUpdatePreferences,
    showToast,
  });

  useAndroidBackHandler(
    Boolean(lockedClearanceSource),
    () => {
      setLockedClearanceSource(null);
    },
    11
  );

  const formatWidthNormText = useCallback(
    (widthNormIso: number): string => {
      if (!renderedPage) return '';
      const px = widthNormIso * renderedPage.height;
      const pxPerUnit = currentCalibration
        ? getPixelsPerDisplayUnit(
            currentCalibration,
            displayUnit,
            renderedPage.height
          )
        : null;
      if (pxPerUnit && pxPerUnit > 0) {
        return `${formatNumeric(px / pxPerUnit)} ${t.units[displayUnit].short}`;
      }
      return `${Math.round(px)} px`;
    },
    [renderedPage, currentCalibration, displayUnit, t.units]
  );

  const crosshairResolved = useMemo(() => {
    if (!crosshairNorm || !renderedPage || isDesktopMouseAiming) {
      return {
        point: null as NormalizedPoint | null,
        snap: null as SnapResult | null,
        segmentHit: null as {
          segment: PdfVectorSegment;
          distPx: number;
          t: number;
          recognizedChain?: FastRecognizedLineResult | null;
        } | null,
        shapeHit: null as HoveredVectorShapeHit | null,
        giantDuctHit: null as GiantDuctTraceResult | null,
        centerlineHit: null as DuctCenterlineSnapResult | null,
        arcElbowHit: null as CadArcElbowHit | null,
        ductSmartGuide: null as DuctSmartCursorGuide | null,
      };
    }
    if ((isGesturingFast || isPanningGesture) && adaptiveProfile.isMobileProfile) {
      return {
        point: crosshairNorm,
        snap: null as SnapResult | null,
        segmentHit: null,
        shapeHit: null,
        giantDuctHit: null,
        centerlineHit: null,
        arcElbowHit: null,
        ductSmartGuide: null,
      };
    }
    const anchor = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
    const pageW = renderedPage.width * zoom;
    const pageH = renderedPage.height * zoom;
    const ductPolicy =
      activeTool === 'DUCT'
        ? resolveDuctSnapPolicy({
            ductSnapMode,
            ductPlacementMode,
            shiftHeld,
            globalOrthoEnabled: orthoEnabled,
            pageScreenH: pageH,
            isCoarsePointer,
          })
        : null;
    const useOrtho = ductPolicy ? ductPolicy.useOrtho : orthoEnabled || shiftHeld;
    const { point, snap } = resolveSmartPoint(crosshairNorm, anchor, snapEnabled, useOrtho);
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const pool = getFastRecognitionPool(crosshairNorm);
    const poolSpatial = pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;

    const {
      crosshairCadElbow,
      arcElbowHit,
      snappedMiterElbow,
      giantDuctHit,
      centerlineHit,
      ductSmartGuide,
    } = resolveDuctCrosshairAiming({
      crosshairNorm,
      anchor,
      snap,
      aspect,
      pageH,
      isCoarsePointer,
      isLayerPickerActive,
      isAiTapMode,
      isAiTraceMode,
      activeTool,
      ductDrawMode,
      ductPlacementMode,
      ductSnapMode,
      ductStopAtCrossLines,
      geometrySnapEnabled,
      draftPointsLength: draftPoints.length,
      pool,
      poolSpatial,
      curvePrimitives: renderedPage.curvePrimitives,
      sourceCanvas: renderedPage.canvas,
      currentCalibration,
      hiddenLayerIndices,
      ductPolicy,
      viewportCadElbows,
      ductShape: ductDraftMeta.shape,
      ductWidthMmStr: ductDraftMeta.widthMm,
      ductDiameterMmStr: ductDraftMeta.diameterMm,
      elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
    });

    const baseSegHit =
      pool.length > 0
        ? findHoveredVectorSegment(
            crosshairNorm,
            pool,
            pageW,
            pageH,
            14,
            poolSpatial,
            hiddenLayerIndices
          )
        : null;
    const recognizedChain =
      baseSegHit && (hoverMeasureEnabled || activeTool === 'DISTANCE' || activeTool === 'SCALE')
        ? recognizeFastLineChain(pool, crosshairNorm, {
            aspectRatio: aspect,
            seedSegment: baseSegHit.segment,
            hiddenLayerIndices,
            spatialIndex: poolSpatial,
          })
        : null;
    const segmentHit = baseSegHit ? { ...baseSegHit, recognizedChain } : null;

    const preferInterior = activeTool === 'AREA';
    const shapeHit =
      !isLayerPickerActive &&
      !isAiTapMode &&
      !isAiTraceMode &&
      draftPoints.length === 0 &&
      (activeTool === 'DISTANCE' || activeTool === 'AREA') &&
      (renderedPage.vectorShapes?.length ?? 0) > 0
        ? findHoveredVectorShape(
            crosshairNorm,
            renderedPage.vectorShapes,
            pageW,
            pageH,
            15,
            hiddenLayerIndices,
            preferInterior
          )
        : null;

    const resolvedCrosshairPt = arcElbowHit
      ? arcElbowHit.snapPoint
      : snappedMiterElbow
        ? snappedMiterElbow.snapPoint
        : point;
    const enrichedSnap: SnapResult | null = arcElbowHit
      ? {
          point: arcElbowHit.snapPoint,
          kind: snap?.kind ?? 'EDGE',
          snappedSegment: snap?.snappedSegment,
          centerlineResult: snap?.centerlineResult,
          stopBoundary: undefined,
          snappedArcSamples: arcElbowHit.arcSamples,
          snappedArcSweepDeg: Math.round(arcElbowHit.sweepDeg),
        }
      : snappedMiterElbow
        ? {
            point: snappedMiterElbow.snapPoint,
            kind: 'INTERSECTION',
            snappedSegment: snap?.snappedSegment,
            centerlineResult: snap?.centerlineResult,
            stopBoundary: snap?.stopBoundary,
            snappedArcSamples: snappedMiterElbow.arcSamples,
            snappedArcSweepDeg: Math.round(snappedMiterElbow.sweepDeg),
          }
        : snap;

    return {
      point: resolvedCrosshairPt,
      snap: enrichedSnap,
      segmentHit,
      shapeHit,
      giantDuctHit,
      centerlineHit,
      arcElbowHit,
      cadElbowHit: crosshairCadElbow,
      ductSmartGuide,
    };
  }, [
    crosshairNorm,
    renderedPage,
    isDesktopMouseAiming,
    draftPoints,
    orthoEnabled,
    shiftHeld,
    snapEnabled,
    geometrySnapEnabled,
    ductSnapMode,
    ductPlacementMode,
    ductStopAtCrossLines,
    zoom,
    isCoarsePointer,
    activeTool,
    ductDrawMode,
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.elbowRadiusMode,
    hoverMeasureEnabled,
    hiddenLayerIndices,
    currentCalibration,
    isLayerPickerActive,
    isAiTapMode,
    isAiTraceMode,
    isGesturingFast,
    isPanningGesture,
    adaptiveProfile.isMobileProfile,
    resolveSmartPoint,
    getFastRecognitionPool,
    viewportCadElbows,
  ]);

  const commitToolPointAt = useCallback(
    (
      pt: NormalizedPoint,
      opts?: {
        arcHit?: CadArcElbowHit | null;
        centerlineWidthIso?: number;
        stopBoundary?: DuctCorridorBoundary | null;
      }
    ) => {
      if (!renderedPage) return;
      const pageScreenW = renderedPage.width * zoom;
      const pageScreenH = renderedPage.height * zoom;

      if (activeTool === 'SCALE') {
        setPendingQuickScale(null);
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
        } else {
          const p1 = draftPoints[0];
          setDraftPoints([]);
          setFocusedVertex(null);
          setPendingQuickScale({ p1, p2: pt });
        }
        return;
      }

      if (activeTool === 'DISTANCE') {
        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
        } else {
          commitDistance(draftPoints[0], pt);
        }
        return;
      }

      if (activeTool === 'ANGLE') {
        if (draftPoints.length < 2) {
          const nextIdx = draftPoints.length;
          setDraftPoints((prev) => [...prev, pt]);
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: nextIdx });
        } else {
          commitAngle(draftPoints[0], draftPoints[1], pt);
          setFocusedVertex(null);
        }
        return;
      }

      if (activeTool === 'AREA') {
        if (draftPoints.length >= 3) {
          const first = draftPoints[0];
          const distPx = Math.hypot(
            (pt.x - first.x) * pageScreenW,
            (pt.y - first.y) * pageScreenH
          );
          if (distPx <= 16) {
            commitArea(draftPoints);
            setFocusedVertex(null);
            return;
          }
        }
        const nextIdx = draftPoints.length;
        setDraftPoints((prev) => [...prev, pt]);
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: nextIdx });
        return;
      }

      if (activeTool === 'DUCT') {
        placeDuctPointWithMode(
          pt,
          opts?.arcHit ?? null,
          opts?.centerlineWidthIso,
          opts?.stopBoundary ?? null
        );
        return;
      }

      if (activeTool === 'NOTE') {
        commitNote(pt);
      }
    },
    [
      renderedPage,
      zoom,
      activeTool,
      draftPoints,
      commitDistance,
      commitAngle,
      commitArea,
      placeDuctPointWithMode,
      commitNote,
    ]
  );

  const handleCommitCrosshairPoint = useCallback(() => {
    if (!renderedPage || !isCrosshairActive) return;
    const pt = isDesktopMouseAiming
      ? hoverNorm
      : (crosshairResolved.point ?? crosshairNorm);
    if (!pt) return;

    if (ductLeaderPickTarget) {
      void handlePickLeaderTagAtPoint(pt, shiftHeld);
      return;
    }

    if (activeTool === 'CLEARANCE') {
      handleClearanceActionAt(pt);
      return;
    }

    if (
      activeTool === 'DUCT' &&
      ductDrawMode === 'AUTO' &&
      draftPoints.length === 0 &&
      (isDesktopMouseAiming ? hoveredGiantDuct : crosshairResolved.giantDuctHit)
    ) {
      const gHit = isDesktopMouseAiming ? hoveredGiantDuct : crosshairResolved.giantDuctHit;
      if (gHit) {
        commitTracedGiantDuct(gHit);
        return;
      }
    }

    const cl = isDesktopMouseAiming ? hoveredCenterline : crosshairResolved.centerlineHit;
    if (
      geometrySnapEnabled &&
      draftPoints.length === 0 &&
      cl &&
      (activeTool === 'DISTANCE' || (activeTool === 'DUCT' && ductDrawMode === 'AUTO'))
    ) {
      const layerLabel = getLayerLabel(cl.layerIndex);
      const widthText = formatWidthNormText(cl.widthNormIso);
      const itemLabel = layerLabel
        ? `${layerLabel} · ${t.snapCenterlineTag}`
        : `${t.snapCenterlineTag}${widthText ? ` (${widthText})` : ''}`;
      if (activeTool === 'DUCT') {
        const lineInfo = liveDuctLineInfoRef.current;
        if (lineInfo) applyDuctLineInfoToDraft(lineInfo, { forceIfDetected: true });
        const clMeta: DuctRunMetadata | undefined = lineInfo
          ? {
              system: lineInfo.system,
              shape: lineInfo.shape,
              widthMm: lineInfo.widthMm,
              heightMm: lineInfo.heightMm,
              diameterMm: lineInfo.diameterMm,
              elevationMm: lineInfo.elevationMm,
              cfm: lineInfo.cfm,
              elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
              events: [],
            }
          : undefined;
        commitPolylineDistance(cl.centerline, itemLabel, TOOL_COLORS.DUCT, clMeta);
      } else {
        commitDistance(cl.centerline[0], cl.centerline[1], itemLabel);
      }
      showToast(
        t.ductCenterlineCapturedNotice(layerLabel || t.toolDuct, widthText),
        cl.layerIndex !== undefined ? { label: t.toastAllOnLayerBtn, layerIndex: cl.layerIndex } : null
      );
      return;
    }

    const desktopArcHit = isDesktopMouseAiming ? (hoveredCadArc?.hit ?? null) : (crosshairResolved.arcElbowHit ?? null);
    const desktopMiterSnap =
      isDesktopMouseAiming && !desktopArcHit && hoveredCadElbow?.hit.kind === 'MITER'
        ? hoveredCadElbow.hit.snapPoint
        : null;
    const commitPt = desktopArcHit?.snapPoint ?? desktopMiterSnap ?? pt;

    commitToolPointAt(commitPt, {
      arcHit: desktopArcHit,
      centerlineWidthIso: cl?.widthNormIso ?? snapInfo?.centerlineResult?.widthNormIso,
      stopBoundary: shouldSuppressStopBoundaryForArc(
        desktopArcHit,
        isDesktopMouseAiming
          ? (hoveredDuctGuide?.upcomingStop ?? snapInfo?.stopBoundary ?? null)
          : (crosshairResolved.snap?.stopBoundary ?? null)
      ),
    });
  }, [
    renderedPage,
    isCrosshairActive,
    isDesktopMouseAiming,
    hoverNorm,
    crosshairResolved,
    crosshairNorm,
    hoveredGiantDuct,
    hoveredCenterline,
    hoveredCadArc,
    hoveredCadElbow,
    hoveredDuctGuide,
    snapInfo,
    geometrySnapEnabled,
    activeTool,
    ductDrawMode,
    draftPoints.length,
    ductDraftMeta.elbowRadiusMode,
    getLayerLabel,
    formatWidthNormText,
    applyDuctLineInfoToDraft,
    showToast,
    t,
    commitDistance,
    commitPolylineDistance,
    commitTracedGiantDuct,
    commitToolPointAt,
    ductLeaderPickTarget,
    shiftHeld,
    handleClearanceActionAt,
  ]);


  const {
    activeDuctSmartGuide,
    activeUpcomingStopLabel,
    handleSnapDuctToStopLine,
  } = useDuctStopGuide({
    renderedPage,
    activeTool,
    ductDrawMode,
    language,
    hoveredDuctGuide,
    crosshairSmartGuide: crosshairResolved.ductSmartGuide,
    draftPointsLength: draftPoints.length,
    ductDraftMeta,
    currentCalibration,
    activeDuctZone,
    ductMainFallbackMeta,
    liveDuctLineInfoRef,
    applyDuctLineInfoToDraft,
    placeDuctPointWithMode,
    setDuctDraftMeta,
    setDuctDraftSegments,
    setDraftPoints,
    setFocusedVertex,
    setDuctVertexOverrides,
  });

  const handleQuickCaptureCrosshairLine = useCallback(() => {
    const segHit = crosshairResolved.segmentHit;
    if (!segHit || draftPoints.length > 0) return;
    const chain = segHit.recognizedChain;
    const p1 = chain ? chain.p1 : segHit.segment.p1;
    const p2 = chain ? chain.p2 : segHit.segment.p2;
    const layerIdx = chain ? chain.layerIndex : segHit.segment.layerIndex;
    const segCount = chain ? chain.segmentCount : 1;
    const layerLabel = getLayerLabel(layerIdx);

    if (activeTool === 'SCALE') {
      setDraftPoints([]);
      setPendingQuickScale({ p1, p2 });
      showToast(t.scaleLineAppliedNotice(layerLabel || t.toolScale));
    } else if (activeTool === 'DISTANCE') {
      const itemLabel = layerLabel || (segCount > 1 ? t.recognizedLineTag : '');
      commitDistance(p1, p2, itemLabel);
      showToast(
        t.lineCapturedNotice(segCount, itemLabel || t.distanceLabel),
        layerIdx !== undefined ? { label: t.toastAllOnLayerBtn, layerIndex: layerIdx } : null
      );
    }
  }, [
    crosshairResolved.segmentHit,
    draftPoints.length,
    activeTool,
    getLayerLabel,
    commitDistance,
    showToast,
    t,
  ]);

  const handleQuickCaptureCrosshairShape = useCallback(() => {
    const shapeHit = crosshairResolved.shapeHit;
    if (!shapeHit || draftPoints.length > 0) return;
    const lbl = getLayerLabel(shapeHit.shape.layerIndex);
    if (shapeHit.shape.closed) {
      commitArea(shapeHit.shape.points, lbl);
      showToast(t.polygonCapturedNotice);
    } else {
      commitPolylineDistance(shapeHit.shape.points, lbl);
      showToast(t.polylineCapturedNotice);
    }
  }, [
    crosshairResolved.shapeHit,
    draftPoints.length,
    getLayerLabel,
    commitArea,
    commitPolylineDistance,
    showToast,
    t.polygonCapturedNotice,
    t.polylineCapturedNotice,
  ]);

  const handleQuickDockUndo = useCallback(() => {
    if (activeTool === 'DUCT' && (pendingArcApex || draftPoints.length > 0)) {
      handleUndoLastDuctPoint();
      return;
    }
    if (draftPoints.length > 0) {
      setDraftPoints((prev) => prev.slice(0, -1));
      return;
    }
    if (pendingQuickScale) {
      setPendingQuickScale(null);
      return;
    }
    handleUndo();
  }, [activeTool, pendingArcApex, draftPoints.length, handleUndoLastDuctPoint, pendingQuickScale, handleUndo]);

  const handleQuickDockDeleteOrCancel = useCallback(() => {
    if (draftPoints.length > 0 || (activeTool === 'DUCT' && pendingArcApex)) {
      if (activeTool === 'DUCT') {
        resetDuctDraftState();
      } else {
        setDraftPoints([]);
      }
      return;
    }
    if (pendingQuickScale) {
      setPendingQuickScale(null);
      return;
    }
    if (selectedId) {
      handleDeleteById(selectedId);
      return;
    }
    if ((isScaleSelected || activeTool === 'SCALE') && currentCalibration) {
      handleClearCalibration(applyScaleToAllPages);
      return;
    }
    if (currentPageMeasurements.length > 0) {
      const lastItem = currentPageMeasurements[currentPageMeasurements.length - 1];
      handleDeleteById(lastItem.id);
    }
  }, [
    draftPoints.length,
    activeTool,
    pendingArcApex,
    resetDuctDraftState,
    pendingQuickScale,
    selectedId,
    isScaleSelected,
    activeTool,
    currentCalibration,
    applyScaleToAllPages,
    currentPageMeasurements,
    handleDeleteById,
    handleClearCalibration,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(true);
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
          ((activeTool === 'DUCT' && draftPoints.length >= 2) ||
            (editingDuctMeasurement && editingDuctMeasurement.points.length >= 2))
        ) {
          e.preventDefault();
          target.blur();
          handleFinishSmartDuctRun();
        }
        return;
      }

      const k = e.key.toLowerCase();
      if (e.code === 'Space') {
        spacePressedRef.current = true;
      } else if ((e.metaKey || e.ctrlKey) && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key === 'Escape') {
        resetDuctDraftState();
        setPendingQuickScale(null);
        setSelectedId(null);
        setIsScaleSelected(false);
        setContextMenu(null);
        setIsCommandsOpen(false);
        setIsMobileMoreOpen(false);
        setIsMobileAssistsOpen(false);
        setIsStyleMenuOpen(false);
        setIsQuantitiesOpen(false);
        setIsLayersOpen(false);
        setIsDuctOrderOpen(false);
        setHoveredGiantDuct(null);
        setHoveredCenterline(null);
        setHoveredDuctGuide(null);
        setLockedClearanceSource(null);
        setIsAiPanelOpen(false);
        setIsAiSelectOpen(false);
        setIsAiTapMode(false);
        setIsAiTraceMode(false);
        setDuctLeaderPickTarget(null);
        setAiScannedShapes([]);
        setAiScannedSummary(null);
        setIsPageNavOpen(false);
        setIsZoomPresetsOpen(false);
        setIsDisplayMenuOpen(false);
      } else if (
        e.key === 'Tab' &&
        activeTool === 'DUCT' &&
        ductDrawMode === 'P2P' &&
        activeDuctSmartGuide
      ) {
        e.preventDefault();
        handleSnapDuctToStopLine();
      } else if (e.key === 'PageDown' && project.pageCount > 1) {
        e.preventDefault();
        setCurrentPageIndex((p) => Math.min(project.pageCount - 1, p + 1));
      } else if (e.key === 'PageUp' && project.pageCount > 1) {
        e.preventDefault();
        setCurrentPageIndex((p) => Math.max(0, p - 1));
      } else if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
        if (isCrosshairActive) {
          e.preventDefault();
          handleCommitCrosshairPoint();
        }
      } else if (e.key === 'Enter') {
        if (activeTool === 'AREA' && draftPoints.length >= 3) {
          e.preventDefault();
          commitArea(draftPoints);
        } else if (
          (activeTool === 'DUCT' && draftPoints.length >= 2) ||
          (editingDuctMeasurement && editingDuctMeasurement.points.length >= 2)
        ) {
          e.preventDefault();
          handleFinishSmartDuctRun();
        } else if (isCrosshairActive) {
          e.preventDefault();
          handleCommitCrosshairPoint();
        } else if (activeTool === 'DISTANCE' && draftPoints.length > 0) {
          e.preventDefault();
          setDraftPoints([]);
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
          focusedVertex ??
          (draftPoints.length > 0
            ? { scope: 'DRAFT', vertexIndex: draftPoints.length - 1 }
            : selectedMeasurement &&
                selectedMeasurement.type !== 'NOTE' &&
                selectedMeasurement.points.length > 0
              ? {
                  scope: 'MEASUREMENT',
                  itemId: selectedMeasurement.id,
                  vertexIndex: selectedMeasurement.points.length - 1,
                }
              : null);
        if (targetScope) {
          e.preventDefault();
          const step = e.shiftKey ? 5 : 1;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          handleNudgeVertex(targetScope.scope, targetScope.vertexIndex, dx, dy, targetScope.itemId);
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (focusedVertex) {
          if (focusedVertex.scope === 'DRAFT') {
            const minPts = activeTool === 'AREA' || activeTool === 'ANGLE' ? 3 : 2;
            if (draftPoints.length > minPts) {
              e.preventDefault();
              handleDeleteVertex('DRAFT', focusedVertex.vertexIndex);
              return;
            }
          } else if (focusedVertex.scope === 'MEASUREMENT' && focusedVertex.itemId) {
            const targetMeas = measurements.find((m) => m.id === focusedVertex.itemId);
            const minPts =
              targetMeas?.type === 'AREA' || targetMeas?.type === 'ANGLE' ? 3 : 2;
            if (targetMeas && targetMeas.points.length > minPts) {
              e.preventDefault();
              handleDeleteVertex('MEASUREMENT', focusedVertex.vertexIndex, focusedVertex.itemId);
              return;
            }
          }
        }
        if (selectedId) {
          e.preventDefault();
          handleDeleteById(selectedId);
        } else if (isScaleSelected && currentCalibration) {
          e.preventDefault();
          handleClearCalibration(applyScaleToAllPages);
        }
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (k === 'v') {
          setActiveTool('PAN');
          setPendingQuickScale(null);
          resetDuctDraftState();
        } else if (k === 's') {
          setActiveTool('SCALE');
          setPendingQuickScale(null);
          resetDuctDraftState();
        } else if (k === 'd') {
          setActiveTool('DISTANCE');
          setPendingQuickScale(null);
          resetDuctDraftState();
        } else if (k === 'k') {
          setActiveTool('CLEARANCE');
          setPendingQuickScale(null);
          resetDuctDraftState();
          setLockedClearanceSource(null);
        } else if (k === 'g') {
          setActiveTool('DUCT');
          setPendingQuickScale(null);
          resetDuctDraftState();
        } else if (k === 'a') {
          setActiveTool('ANGLE');
          setPendingQuickScale(null);
          resetDuctDraftState();
        } else if (k === 'r') {
          setActiveTool('AREA');
          setPendingQuickScale(null);
          resetDuctDraftState();
        } else if (k === 'n') {
          setActiveTool('NOTE');
          setPendingQuickScale(null);
          resetDuctDraftState();
        } else if (k === 'm') {
          onUpdatePreferences({ snapEnabled: !snapEnabled });
        } else if (k === 'o') {
          onUpdatePreferences({ orthoEnabled: !orthoEnabled });
        } else if (k === 'c') {
          onUpdatePreferences({ chainMode: !chainMode });
        } else if (k === 'j') {
          onUpdatePreferences({ geometrySnapEnabled: !geometrySnapEnabled });
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(false);
      if (e.code === 'Space') spacePressedRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [
    activeTool,
    ductDrawMode,
    activeDuctSmartGuide,
    handleSnapDuctToStopLine,
    draftPoints,
    focusedVertex,
    selectedMeasurement,
    measurements,
    selectedId,
    isScaleSelected,
    currentCalibration,
    applyScaleToAllPages,
    snapEnabled,
    geometrySnapEnabled,
    orthoEnabled,
    chainMode,
    isCrosshairActive,
    handleCommitCrosshairPoint,
    handleFinishSmartDuctRun,
    handleDeleteVertex,
    handleNudgeVertex,
    resetDuctDraftState,
    handleUndo,
    handleRedo,
    commitArea,
    commitPolylineDistance,
    t.toolDuct,
    handleDeleteById,
    handleClearCalibration,
    onUpdatePreferences,
    project.pageCount,
  ]);

  const runHoverDetectionsAt = useCallback(
    (rawNorm: NormalizedPoint, isTouchOrPen: boolean, useOrtho: boolean) => {
      if (!renderedPage) {
        return { point: rawNorm, snap: null as SnapResult | null, arcHit: null as CadArcElbowHit | null };
      }
      const anchor = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
      const pageScreenW = renderedPage.width * zoom;
      const pageScreenH = renderedPage.height * zoom;
      const ductPolicy =
        activeTool === 'DUCT'
          ? resolveDuctSnapPolicy({
              ductSnapMode,
              ductPlacementMode,
              shiftHeld,
              globalOrthoEnabled: useOrtho,
              pageScreenH,
              isCoarsePointer: isTouchOrPen,
            })
          : null;
      const shouldSnap =
        activeTool === 'DUCT'
          ? Boolean(ductPolicy?.allowBackgroundCadSnap || ductPolicy?.allowUserVertexSnap)
          : activeTool !== 'PAN' && activeTool !== 'CLEARANCE' && snapEnabled;
      const { point: smartPt, snap } = resolveSmartPoint(
        rawNorm,
        anchor,
        shouldSnap,
        activeTool !== 'PAN' && activeTool !== 'CLEARANCE' && (ductPolicy ? ductPolicy.useOrtho : useOrtho)
      );
      setHoverNorm(smartPt);
      setSnapInfo(snap);

      const hoverShapeAllowed =
        !isLayerPickerActive &&
        !isAiTapMode &&
        !isAiTraceMode &&
        draftPoints.length === 0 &&
        !pendingQuickScale &&
        (renderedPage.vectorShapes?.length ?? 0) > 0 &&
        ((hoverMeasureEnabled && activeTool === 'PAN') ||
          activeTool === 'DISTANCE' ||
          activeTool === 'AREA');
      if (hoverShapeAllowed) {
        const sHit = findHoveredVectorShape(
          rawNorm,
          renderedPage.vectorShapes,
          pageScreenW,
          pageScreenH,
          isTouchOrPen ? 18 : 12,
          hiddenLayerIndices,
          activeTool === 'AREA' || activeTool === 'PAN'
        );
        setHoveredShape(sHit);
      } else {
        setHoveredShape(null);
      }

      const needLinePool =
        hoverMeasureEnabled ||
        geometrySnapEnabled ||
        activeTool === 'DISTANCE' ||
        activeTool === 'SCALE' ||
        activeTool === 'DUCT' ||
        activeTool === 'CLEARANCE';
      const fastPool = needLinePool ? getFastRecognitionPool(rawNorm) : [];
      const fastSpatial =
        fastPool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);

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
        isLayerPickerActive,
        isAiTapMode,
        isAiTraceMode,
        pendingQuickScale: Boolean(pendingQuickScale),
        activeTool,
        ductDrawMode,
        ductPlacementMode,
        ductSnapMode,
        ductStopAtCrossLines,
        geometrySnapEnabled,
        hoverMeasureEnabled,
        draftPointsLength: draftPoints.length,
        fastPool,
        fastSpatial,
        curvePrimitives: renderedPage.curvePrimitives,
        sourceCanvas: renderedPage.canvas,
        currentCalibration,
        hiddenLayerIndices,
        ductPolicy,
        viewportCadElbows,
        mergedSymbols: mergedSmartViewport.symbols,
        ductShape: ductDraftMeta.shape,
        ductWidthMmStr: ductDraftMeta.widthMm,
        ductDiameterMmStr: ductDraftMeta.diameterMm,
        elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
      });

      setHoveredGiantDuct(giantHit);
      setHoveredSmartSymbol(activeTool === 'DUCT' ? closestSymbol : null);
      if (
        activeTool === 'DUCT' &&
        giantHit?.detectedShape &&
        !ductShapeManuallyLocked &&
        draftPoints.length === 0 &&
        !editingDuctMeasurement &&
        ductDraftMeta.shape !== giantHit.detectedShape
      ) {
        setDuctDraftMeta((prev) =>
          prev.shape === giantHit.detectedShape
            ? prev
            : { ...prev, shape: giantHit.detectedShape! }
        );
      }
      setHoveredCenterline(nextCenterline);
      setHoveredDuctGuide(nextGuide);
      setHoveredCadArc(nextCadArc);
      setHoveredCadElbow(nextCadElbow);

      if (
        (hoverMeasureEnabled || activeTool === 'DISTANCE' || activeTool === 'SCALE') &&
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
          hiddenLayerIndices
        );
        if (segHit) {
          const recognizedChain = recognizeFastLineChain(fastPool, rawNorm, {
            aspectRatio: aspect,
            seedSegment: segHit.segment,
            hiddenLayerIndices,
            spatialIndex: fastSpatial,
          });
          setHoveredSegment({ ...segHit, recognizedChain });
        } else {
          setHoveredSegment(null);
        }
      } else {
        setHoveredSegment(null);
      }

      if (
        activeTool === 'PAN' &&
        !isDraggingAnyHandle &&
        !pendingQuickScale &&
        currentPageMeasurements.length > 0 &&
        currentPageMeasurements.length <= 2000
      ) {
        const mHit = findHitTarget(
          rawNorm,
          pageScreenW,
          pageScreenH,
          undefined,
          currentPageMeasurements,
          isTouchOrPen ? 18 : 12
        );
        setCanvasHoveredMeasurementId(
          mHit && (mHit.kind === 'MEASUREMENT_BODY' || mHit.kind === 'MEASUREMENT_HANDLE')
            ? mHit.itemId
            : null
        );
      } else {
        setCanvasHoveredMeasurementId(null);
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
      renderedPage,
      draftPoints,
      activeTool,
      snapEnabled,
      resolveSmartPoint,
      zoom,
      isLayerPickerActive,
      isAiTapMode,
      isAiTraceMode,
      pendingQuickScale,
      hoverMeasureEnabled,
      hiddenLayerIndices,
      geometrySnapEnabled,
      ductSnapMode,
      ductPlacementMode,
      shiftHeld,
      getFastRecognitionPool,
      viewportCadElbows,
      ductDrawMode,
      currentCalibration,
      ductStopAtCrossLines,
      ductDraftMeta.shape,
      ductDraftMeta.widthMm,
      ductDraftMeta.diameterMm,
      ductDraftMeta.elbowRadiusMode,
      isDraggingAnyHandle,
      currentPageMeasurements,
      mergedSmartViewport.symbols,
      ductShapeManuallyLocked,
      editingDuctMeasurement,
    ]
  );
  runHoverDetectionsAtRef.current = runHoverDetectionsAt;

  // Touch-safe Pointer interactions: dragging pans safely in ANY tool mode; clean taps place points; hold-to-aim shows floating loupe
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    setContextMenu(null);
    setIsCommandsOpen(false);
    setIsStyleMenuOpen(false);
    setIsMobileMoreOpen(false);
    setIsMobileAssistsOpen(false);
    setIsZoomPresetsOpen(false);
    setIsDisplayMenuOpen(false);
    if (e.button === 2) return;
    if (!renderedPage || pendingCalModal || isExportOpen) return;
    clearTouchHoldTimer();
    setTouchAimState(null);
    const pKind: 'mouse' | 'touch' | 'pen' =
      e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse';
    setLastPointerType(pKind);
    pointerDownAtRef.current = performance.now();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    const isTouchOrPen = e.pointerType === 'touch' || e.pointerType === 'pen';
    const pendingTol = isTouchOrPen ? 34 : 24;
    const calTol = isTouchOrPen ? 32 : 22;
    const hitTol = isTouchOrPen ? 24 : 15;
    const midpointHitTol = isTouchOrPen ? 18 : 11;

    // Multi-touch Pinch-to-Zoom
    if (activePointersRef.current.size === 2) {
      clearTouchHoldTimer();
      setTouchAimState(null);
      lastWheelOrPinchAtRef.current = performance.now();
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = viewportRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
      const cur = liveTransformRef.current;
      pinchStartRef.current = {
        dist,
        zoom: cur.zoom,
        pan: { x: cur.panX, y: cur.panY },
        midX,
        midY,
      };
      wasPinchingRef.current = true;
      pendingGestureRef.current = null;
      dragHandleRef.current = null;
      dragPendingScaleRef.current = null;
      setIsDraggingAnyHandle(false);
      isPanningGestureRef.current = false;
      setIsPanningGesture(false);
      isGesturingFastRef.current = true;
      setIsGesturingFast(true);
      return;
    }

    const rawNorm = clientToNorm(e.clientX, e.clientY);
    const pageScreenW = renderedPage.width * liveTransformRef.current.zoom;
    const pageScreenH = renderedPage.height * liveTransformRef.current.zoom;

    if (rawNorm && (!isTouchOrPen || activeTool !== 'PAN')) {
      setHoverScreen({ x: e.clientX, y: e.clientY });
    }
    setIsPointerDownOnCanvas(true);

    if (e.button === 1 || spacePressedRef.current) {
      const cur = liveTransformRef.current;
      pendingGestureRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        startPanX: cur.panX,
        startPanY: cur.panY,
        moved: false,
      };
      return;
    }

    // PRIORITY 0: Box Scan marquee drag selection for fast double-line bulk duct takeoff
    if (isDuctBoxScanMode && rawNorm) {
      ductBoxMarqueeRef.current = { startNorm: rawNorm };
      setDuctBoxMarqueeRect({ x: rawNorm.x, y: rawNorm.y, w: 0, h: 0 });
      return;
    }

    // PRIORITY 0b: Pick Tag / Arrow mode — tap/click reads crosshair point; drag draws box ROI
    if (ductLeaderPickTarget && rawNorm) {
      tagReadMarqueeRef.current = {
        startNorm: rawNorm,
        startClientX: e.clientX,
        startClientY: e.clientY,
      };
      setTagReadMarqueeRect(null);
      return;
    }

    // PRIORITY 1: Grabbing either gold endpoint while QuickScaleBar is open
    if (pendingQuickScale && rawNorm) {
      const sx = rawNorm.x * pageScreenW;
      const sy = rawNorm.y * pageScreenH;
      const d1 = Math.hypot(
        sx - pendingQuickScale.p1.x * pageScreenW,
        sy - pendingQuickScale.p1.y * pageScreenH
      );
      const d2 = Math.hypot(
        sx - pendingQuickScale.p2.x * pageScreenW,
        sy - pendingQuickScale.p2.y * pageScreenH
      );
      if (Math.min(d1, d2) <= pendingTol) {
        dragPendingScaleRef.current = { endpointIndex: d1 <= d2 ? 0 : 1 };
        setIsDraggingAnyHandle(true);
        return;
      }
    }

    const canEditHandles =
      !isLayerPickerActive && !isSymbolMatchMode && !isAiTapMode && !isAiTraceMode;

    // PRIORITY 2: Active draftPoints vertex drag, ELBOW_ARC apex drag, or midpoint '+' insertion across ALL tools
    if (canEditHandles && rawNorm && draftPoints.length >= 1) {
      const sx = rawNorm.x * pageScreenW;
      const sy = rawNorm.y * pageScreenH;

      // 2a: Draft ELBOW_ARC apex handle
      for (const sc of draftSegmentCurves) {
        if (sc.kind !== 'ELBOW_ARC' || !sc.apex) continue;
        const dApex = Math.hypot(sc.apex.x * pageScreenW - sx, sc.apex.y * pageScreenH - sy);
        if (dApex <= hitTol) {
          dragHandleRef.current = {
            target: { kind: 'DRAFT_ARC_APEX', segmentIndex: sc.segmentIndex },
            beforeSnapshot: cloneSnapshot(calibrations, measurements),
            moved: false,
            downScreen: { x: e.clientX, y: e.clientY },
          };
          setIsDraggingAnyHandle(true);
          return;
        }
      }

      // 2b: Existing draftPoints vertex grab (drag >4px moves vertex; clean tap on AREA vertex 0 closes polygon)
      let bestDraftIdx = -1;
      let bestDraftDist = hitTol;
      for (let i = 0; i < draftPoints.length; i++) {
        const d = Math.hypot(
          draftPoints[i].x * pageScreenW - sx,
          draftPoints[i].y * pageScreenH - sy
        );
        if (d <= bestDraftDist) {
          bestDraftDist = d;
          bestDraftIdx = i;
        }
      }
      if (bestDraftIdx >= 0) {
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: bestDraftIdx });
        dragHandleRef.current = {
          target: { kind: 'DRAFT_VERTEX', pointIndex: bestDraftIdx },
          beforeSnapshot: cloneSnapshot(calibrations, measurements),
          moved: false,
          downScreen: { x: e.clientX, y: e.clientY },
          closeAreaOnClick: activeTool === 'AREA' && bestDraftIdx === 0 && draftPoints.length >= 3,
        };
        setIsDraggingAnyHandle(true);
        return;
      }

      // 2c: Draft midpoint '+' handle insertion + immediate drag
      if (draftPoints.length >= 2) {
        const midHit = findSegmentMidpointHandle(
          rawNorm,
          draftPoints,
          draftSegmentCurves,
          pageScreenW,
          pageScreenH,
          activeTool === 'AREA',
          midpointHitTol
        );
        if (midHit) {
          if (activeTool === 'DUCT') {
            dragHandleRef.current = {
              target: {
                kind: 'PENDING_MIDPOINT_SPLIT',
                scope: 'DRAFT',
                segmentIndex: midHit.segmentIndex,
                point: midHit.point,
                isDuct: true,
              },
              beforeSnapshot: cloneSnapshot(calibrations, measurements),
              moved: false,
              downScreen: { x: e.clientX, y: e.clientY },
            };
            setIsDraggingAnyHandle(true);
            return;
          }
          const manualEvs = Object.values(ductVertexOverrides).filter(
            (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined)
          );
          const insertedIndex = midHit.segmentIndex + 1;
          const ins = insertVertexInDuctRun(
            draftPoints,
            insertedIndex,
            midHit.point,
            manualEvs,
            draftSegmentCurves,
            ductDraftSegments
          );
          setDraftPoints(ins.points);
          setDraftSegmentCurves(ins.segmentCurves);
          setDuctDraftSegments(ins.segments);
          const nextOv: Record<number, Partial<DuctVertexEvent>> = {};
          for (const ev of ins.events) {
            nextOv[ev.vertexIndex] = ev;
          }
          setDuctVertexOverrides(nextOv);
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: insertedIndex });
          dragHandleRef.current = {
            target: { kind: 'DRAFT_VERTEX', pointIndex: insertedIndex },
            beforeSnapshot: cloneSnapshot(calibrations, measurements),
            moved: true,
            downScreen: { x: e.clientX, y: e.clientY },
          };
          setIsDraggingAnyHandle(true);
          return;
        }
      }
    }

    // PRIORITY 3: Calibration endpoints & committed measurement vertices / apexes / selected midpoints across ALL tools
    if (canEditHandles && rawNorm) {
      if (currentCalibration) {
        const sx = rawNorm.x * pageScreenW;
        const sy = rawNorm.y * pageScreenH;
        const d1 = Math.hypot(
          sx - currentCalibration.p1.x * pageScreenW,
          sy - currentCalibration.p1.y * pageScreenH
        );
        const d2 = Math.hypot(
          sx - currentCalibration.p2.x * pageScreenW,
          sy - currentCalibration.p2.y * pageScreenH
        );
        if (Math.min(d1, d2) <= calTol) {
          setIsScaleSelected(true);
          setSelectedId(null);
          dragHandleRef.current = {
            target: {
              kind: 'CALIBRATION_HANDLE',
              itemId: currentCalibration.id,
              pointIndex: d1 <= d2 ? 0 : 1,
            },
            beforeSnapshot: cloneSnapshot(calibrations, measurements),
            moved: false,
            downScreen: { x: e.clientX, y: e.clientY },
          };
          setIsDraggingAnyHandle(true);
          return;
        }
      }

      const activeEditableMeas = selectedMeasurement ?? editingDuctMeasurement;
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
              beforeSnapshot: cloneSnapshot(calibrations, measurements),
              moved: false,
              downScreen: { x: e.clientX, y: e.clientY },
            };
            setIsDraggingAnyHandle(true);
            return;
          }
        }
      }

      const hit = findHitTarget(
        rawNorm,
        pageScreenW,
        pageScreenH,
        currentCalibration,
        currentPageMeasurements,
        hitTol
      );
      if (hit && (hit.kind === 'MEASUREMENT_HANDLE' || hit.kind === 'CALIBRATION_HANDLE')) {
        if (hit.kind === 'MEASUREMENT_HANDLE') {
          setSelectedId(hit.itemId);
          setIsScaleSelected(false);
          if (hit.pointIndex !== undefined) {
            setFocusedVertex({
              scope: 'MEASUREMENT',
              itemId: hit.itemId,
              vertexIndex: hit.pointIndex,
            });
          }
        } else {
          setIsScaleSelected(true);
          setSelectedId(null);
        }
        dragHandleRef.current = {
          target: hit,
          beforeSnapshot: cloneSnapshot(calibrations, measurements),
          moved: false,
          downScreen: { x: e.clientX, y: e.clientY },
        };
        setIsDraggingAnyHandle(true);
        return;
      }

      // Edge midpoint '+' insertion + drag on selected / highlighted measurement
      if (activeEditableMeas && activeEditableMeas.points.length >= 2 && activeEditableMeas.type !== 'NOTE') {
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
          const beforeSnap = cloneSnapshot(calibrations, measurements);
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
            setIsDraggingAnyHandle(true);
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
          setMeasurements((prev) =>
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
          setFocusedVertex({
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
          setIsDraggingAnyHandle(true);
          return;
        }
      }
    }

    // Defer tap vs pan until pointerup (>7px drag pans safely in ALL tools without placing accidental points),
    // or press-and-hold (~220ms stationary on touch/pen) enters floating loupe aiming mode.
    const cur = liveTransformRef.current;
    pendingGestureRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPanX: cur.panX,
      startPanY: cur.panY,
      moved: false,
    };

    if (
      isTouchOrPen &&
      activeTool !== 'PAN' &&
      !pendingQuickScale &&
      !isDuctBoxScanMode &&
      !isLayerPickerActive &&
      !isSymbolMatchMode &&
      !isAiTapMode &&
      !isAiTraceMode &&
      rawNorm
    ) {
      const startClientX = e.clientX;
      const startClientY = e.clientY;
      touchHoldTimerRef.current = setTimeout(() => {
        touchHoldTimerRef.current = null;
        if (
          !pendingGestureRef.current ||
          pendingGestureRef.current.moved ||
          activePointersRef.current.size !== 1
        ) {
          return;
        }
        pendingGestureRef.current = null;
        const holdRaw = clientToNorm(startClientX, startClientY) ?? rawNorm;
        const probe = runHoverDetectionsAt(holdRaw, true, orthoEnabled || shiftHeld);
        setTouchAimState({
          norm: probe.point,
          snap: probe.snap,
          screenX: startClientX,
          screenY: startClientY,
        });
        setHoverScreen({ x: startClientX, y: startClientY });
      }, 220);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!renderedPage) return;

    const pKind: 'mouse' | 'touch' | 'pen' =
      e.pointerType === 'touch' ? 'touch' : e.pointerType === 'pen' ? 'pen' : 'mouse';
    if (pKind !== lastPointerType) {
      setLastPointerType(pKind);
    }

    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (activePointersRef.current.size === 2 && pinchStartRef.current) {
      clearTouchHoldTimer();
      setTouchAimState(null);
      lastWheelOrPinchAtRef.current = performance.now();
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const rect = viewportRef.current?.getBoundingClientRect();
      const midX = (pts[0].x + pts[1].x) / 2 - (rect?.left ?? 0);
      const midY = (pts[0].y + pts[1].y) / 2 - (rect?.top ?? 0);
      const start = pinchStartRef.current;
      const nextZoom = Math.max(
        minZoomScale,
        Math.min(maxZoomScale, start.zoom * (dist / Math.max(10, start.dist)))
      );
      const ratio = nextZoom / start.zoom;
      commitViewportTransform(
        nextZoom,
        midX - (start.midX - start.pan.x) * ratio,
        midY - (start.midY - start.pan.y) * ratio,
        true
      );
      return;
    }

    // Touch press-and-drag aiming with floating MagnifierLoupe
    if (touchAimStateRef.current) {
      const aimRaw = clientToNorm(e.clientX, e.clientY);
      if (aimRaw) {
        const probe = runHoverDetectionsAt(
          aimRaw,
          true,
          orthoEnabled || shiftHeld || e.shiftKey
        );
        setTouchAimState({
          norm: probe.point,
          snap: probe.snap,
          screenX: e.clientX,
          screenY: e.clientY,
        });
        setHoverScreen({ x: e.clientX, y: e.clientY });
      }
      return;
    }

    // Fast path for unified panning gesture: mutate GPU transform immediately via RAF without waiting for snap/hover math
    if (pendingGestureRef.current) {
      const dx = e.clientX - pendingGestureRef.current.startClientX;
      const dy = e.clientY - pendingGestureRef.current.startClientY;
      const dragPanThresh = e.pointerType === 'touch' || e.pointerType === 'pen' ? 10 : 7;
      if (!pendingGestureRef.current.moved && Math.hypot(dx, dy) > dragPanThresh) {
        clearTouchHoldTimer();
        if (hoverRafRef.current !== null) {
          cancelAnimationFrame(hoverRafRef.current);
          hoverRafRef.current = null;
        }
        latestHoverProbeRef.current = null;
        pendingGestureRef.current.moved = true;
        isPanningGestureRef.current = true;
        setIsPanningGesture(true);
        setHoveredSegment(null);
        setHoveredShape(null);
        setHoveredGiantDuct(null);
        setHoveredCenterline(null);
        setHoveredDuctGuide(null);
        setHoveredCadArc(null);
        setHoveredCadElbow(null);
      }
      if (pendingGestureRef.current.moved) {
        commitViewportTransform(
          liveTransformRef.current.zoom,
          pendingGestureRef.current.startPanX + dx,
          pendingGestureRef.current.startPanY + dy,
          true
        );
      }
      return;
    }

    const rawNorm = clientToNorm(e.clientX, e.clientY);

    // Dragging Box Scan marquee selection
    if (ductBoxMarqueeRef.current && rawNorm) {
      setHoverScreen({ x: e.clientX, y: e.clientY });
      const s = ductBoxMarqueeRef.current.startNorm;
      setDuctBoxMarqueeRect({
        x: Math.min(s.x, rawNorm.x),
        y: Math.min(s.y, rawNorm.y),
        w: Math.abs(rawNorm.x - s.x),
        h: Math.abs(rawNorm.y - s.y),
      });
      return;
    }

    // Dragging Tag/Arrow Read ROI box selection
    if (tagReadMarqueeRef.current && rawNorm) {
      setHoverScreen({ x: e.clientX, y: e.clientY });
      const dragDistPx = Math.hypot(
        e.clientX - tagReadMarqueeRef.current.startClientX,
        e.clientY - tagReadMarqueeRef.current.startClientY
      );
      if (dragDistPx > 8) {
        const s = tagReadMarqueeRef.current.startNorm;
        setTagReadMarqueeRect({
          x: Math.min(s.x, rawNorm.x),
          y: Math.min(s.y, rawNorm.y),
          w: Math.abs(rawNorm.x - s.x),
          h: Math.abs(rawNorm.y - s.y),
        });
      } else {
        setTagReadMarqueeRect(null);
      }
      setHoverNorm(rawNorm);
      return;
    }

    // Lightweight Tag/Arrow Pick crosshair aim — skip heavy CAD snap/trace detections
    if (ductLeaderPickTarget && rawNorm) {
      setHoverScreen((prev) =>
        prev && Math.hypot(prev.x - e.clientX, prev.y - e.clientY) < 0.5
          ? prev
          : { x: e.clientX, y: e.clientY }
      );
      setHoverNorm((prev) =>
        prev && Math.hypot(prev.x - rawNorm.x, prev.y - rawNorm.y) < 1e-5 ? prev : rawNorm
      );
      setSnapInfo(null);
      return;
    }

    const useOrtho = orthoEnabled || shiftHeld || e.shiftKey;

    // Dragging pending QuickScale endpoint before confirmation
    if (dragPendingScaleRef.current && rawNorm && pendingQuickScale) {
      setHoverScreen({ x: e.clientX, y: e.clientY });
      const idx = dragPendingScaleRef.current.endpointIndex;
      const otherPt = idx === 0 ? pendingQuickScale.p2 : pendingQuickScale.p1;
      const { point: snappedPt, snap } = resolveSmartPoint(
        rawNorm,
        otherPt,
        snapEnabled,
        useOrtho
      );
      setHoverNorm(snappedPt);
      setSnapInfo(snap);
      setPendingQuickScale({
        p1: idx === 0 ? snappedPt : pendingQuickScale.p1,
        p2: idx === 1 ? snappedPt : pendingQuickScale.p2,
      });
      return;
    }

    // Dragging draft vertex, draft arc apex, committed measurement vertex, arc apex, or calibration endpoint
    if (dragHandleRef.current && rawNorm) {
      setHoverScreen({ x: e.clientX, y: e.clientY });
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
          const manualEvs = Object.values(ductVertexOverrides).filter(
            (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined)
          );
          const ins = insertVertexInDuctRun(
            draftPoints,
            insertedIndex,
            target.point,
            manualEvs,
            draftSegmentCurves,
            ductDraftSegments
          );
          setDraftPoints(ins.points);
          setDraftSegmentCurves(ins.segmentCurves);
          setDuctDraftSegments(ins.segments);
          setQuickEditSegPopover(null);
          const nextOv: Record<number, Partial<DuctVertexEvent>> = {};
          for (const ev of ins.events) {
            nextOv[ev.vertexIndex] = ev;
          }
          setDuctVertexOverrides(nextOv);
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: insertedIndex });
          target = { kind: 'DRAFT_VERTEX', pointIndex: insertedIndex };
          dragHandleRef.current.target = target;
          return;
        }
        if (target.itemId) {
          const splitItemId = target.itemId;
          const targetMeas = measurements.find((item) => item.id === splitItemId);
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
          setMeasurements((prev) =>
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
          setQuickEditSegPopover(null);
          setFocusedVertex({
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
      if (target.kind === 'CALIBRATION_HANDLE' && currentCalibration) {
        dragAnchor = target.pointIndex === 0 ? currentCalibration.p2 : currentCalibration.p1;
      } else if (target.kind === 'MEASUREMENT_HANDLE') {
        const m = measurements.find((item) => item.id === target.itemId);
        if (m && m.points.length >= 2) {
          const pIdx = target.pointIndex ?? 0;
          dragAnchor = pIdx > 0 ? m.points[pIdx - 1] : m.points[1];
        }
      } else if (target.kind === 'DRAFT_VERTEX' && draftPoints.length >= 2) {
        const pIdx = target.pointIndex;
        dragAnchor = pIdx > 0 ? draftPoints[pIdx - 1] : draftPoints[1];
      }

      const { point: snappedPt, snap } = resolveSmartPoint(
        rawNorm,
        dragAnchor,
        snapEnabled,
        useOrtho
      );
      setHoverNorm(snappedPt);
      setSnapInfo(snap);

      const aspect = renderedPage.width / Math.max(1, renderedPage.height);

      if (target.kind === 'DRAFT_VERTEX') {
        const pIdx = target.pointIndex;
        setDraftPoints((prev) => prev.map((pt, idx) => (idx === pIdx ? snappedPt : pt)));
      } else if (target.kind === 'DRAFT_ARC_APEX') {
        const sIdx = target.segmentIndex;
        const pStart = draftPoints[sIdx];
        const pEnd = draftPoints[sIdx + 1];
        const sol = pStart && pEnd ? solveCircularArcFromThreePoints(pStart, snappedPt, pEnd, aspect) : null;
        const mmPerH = currentCalibration
          ? getScaleFactorPerHeight(currentCalibration, 'mm')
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
        setDraftSegmentCurves((prev) =>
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
        const mmPerH = currentCalibration
          ? getScaleFactorPerHeight(currentCalibration, 'mm')
          : null;
        setMeasurements((prev) =>
          prev.map((m) => {
            if (m.id !== target.itemId || !m.ductMeta?.segmentCurves) return m;
            const pStart = m.points[sIdx];
            const pEnd = m.points[sIdx + 1];
            const sol =
              pStart && pEnd ? solveCircularArcFromThreePoints(pStart, snappedPt, pEnd, aspect) : null;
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
        setMeasurements((prev) =>
          prev.map((m) => {
            if (m.id !== target.itemId) return m;
            const nextPts = m.points.map((pt, idx) => (idx === pIdx ? snappedPt : pt));
            return { ...m, points: nextPts };
          })
        );
      } else if (target.kind === 'CALIBRATION_HANDLE' && target.pointIndex !== undefined) {
        updateCalibrationEndpointsOnDrag(target.pointIndex, snappedPt);
      }
      return;
    }

    if (rawNorm) {
      latestHoverProbeRef.current = {
        rawNorm,
        clientX: e.clientX,
        clientY: e.clientY,
        isTouchOrPen: e.pointerType === 'touch' || e.pointerType === 'pen' || isCoarsePointer,
        useOrtho,
      };
      if (hoverRafRef.current === null) {
        hoverRafRef.current = requestAnimationFrame(() => {
          hoverRafRef.current = null;
          const probe = latestHoverProbeRef.current;
          latestHoverProbeRef.current = null;
          if (!probe || isPanningGestureRef.current || isGesturingFastRef.current) return;
          setHoverScreen((prev) =>
            prev && Math.hypot(prev.x - probe.clientX, prev.y - probe.clientY) < 0.4
              ? prev
              : { x: probe.clientX, y: probe.clientY }
          );
          runHoverDetectionsAtRef.current(probe.rawNorm, probe.isTouchOrPen, probe.useOrtho);
        });
      }
    }
  };

  const handlePointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    clearTouchHoldTimer();
    if (hoverRafRef.current !== null) {
      cancelAnimationFrame(hoverRafRef.current);
      hoverRafRef.current = null;
    }
    latestHoverProbeRef.current = null;
    setTouchAimState(null);
    activePointersRef.current.delete(e.pointerId);
    const shouldSyncTransform = wasPinchingRef.current || Boolean(pendingGestureRef.current?.moved);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      wasPinchingRef.current = false;
    }
    pendingGestureRef.current = null;
    dragHandleRef.current = null;
    dragPendingScaleRef.current = null;
    ductBoxMarqueeRef.current = null;
    setDuctBoxMarqueeRect(null);
    tagReadMarqueeRef.current = null;
    setTagReadMarqueeRect(null);
    setIsPointerDownOnCanvas(false);
    setIsDraggingAnyHandle(false);
    isPanningGestureRef.current = false;
    setIsPanningGesture(false);
    isGesturingFastRef.current = false;
    setIsGesturingFast(false);
    if (shouldSyncTransform) {
      const settled = liveTransformRef.current;
      commitViewportTransform(settled.zoom, settled.panX, settled.panY, false);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    clearTouchHoldTimer();
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (wasPinchingRef.current) {
      lastWheelOrPinchAtRef.current = performance.now();
      if (activePointersRef.current.size === 1) {
        // Seamless 2->1 finger handoff: keep panning smoothly with the remaining finger
        const remaining = Array.from(activePointersRef.current.values())[0];
        const cur = liveTransformRef.current;
        pendingGestureRef.current = {
          startClientX: remaining.x,
          startClientY: remaining.y,
          startPanX: cur.panX,
          startPanY: cur.panY,
          moved: true,
        };
        wasPinchingRef.current = false;
        isPanningGestureRef.current = true;
        setIsPanningGesture(true);
        isGesturingFastRef.current = false;
        setIsGesturingFast(false);
        return;
      }
      if (activePointersRef.current.size === 0) {
        wasPinchingRef.current = false;
      }
      pendingGestureRef.current = null;
      setIsPointerDownOnCanvas(false);
      setIsDraggingAnyHandle(false);
      isPanningGestureRef.current = false;
      setIsPanningGesture(false);
      isGesturingFastRef.current = false;
      setIsGesturingFast(false);
      const settled = liveTransformRef.current;
      commitViewportTransform(settled.zoom, settled.panX, settled.panY, false);
      return;
    }
    setIsPointerDownOnCanvas(false);
    setIsDraggingAnyHandle(false);
    isPanningGestureRef.current = false;
    setIsPanningGesture(false);
    isGesturingFastRef.current = false;
    setIsGesturingFast(false);

    if (ductBoxMarqueeRef.current) {
      const startNorm = ductBoxMarqueeRef.current.startNorm;
      ductBoxMarqueeRef.current = null;
      const rawNorm = clientToNorm(e.clientX, e.clientY);
      const boxRect: NormalizedRect | null = rawNorm
        ? {
            x: Math.min(startNorm.x, rawNorm.x),
            y: Math.min(startNorm.y, rawNorm.y),
            w: Math.abs(rawNorm.x - startNorm.x),
            h: Math.abs(rawNorm.y - startNorm.y),
          }
        : ductBoxMarqueeRect;
      setDuctBoxMarqueeRect(null);
      if (boxRect && renderedPage) {
        const spanW = boxRect.w * renderedPage.width * liveTransformRef.current.zoom;
        const spanH = boxRect.h * renderedPage.height * liveTransformRef.current.zoom;
        if (spanW > 10 || spanH > 10) {
          if (ductMarqueePurpose === 'ZONE_NETWORK') {
            handleTraceDuctZoneNetwork(boxRect);
          } else {
            handleRunBulkDuctScan({ boundsRect: boxRect });
          }
        }
      }
      return;
    }

    if (tagReadMarqueeRef.current) {
      const start = tagReadMarqueeRef.current;
      tagReadMarqueeRef.current = null;
      const rawNorm = clientToNorm(e.clientX, e.clientY);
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
          : tagReadMarqueeRect;
      setTagReadMarqueeRect(null);
      lastTapRef.current = null;
      if (boxRect && renderedPage) {
        const spanW = boxRect.w * renderedPage.width * liveTransformRef.current.zoom;
        const spanH = boxRect.h * renderedPage.height * liveTransformRef.current.zoom;
        if (spanW > 10 || spanH > 10) {
          void handlePickLeaderTagInBox(boxRect, shiftHeld || e.shiftKey);
          return;
        }
      }
      const clickPt = rawNorm ?? start.startNorm;
      void handlePickLeaderTagAtPoint(clickPt, shiftHeld || e.shiftKey);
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
          const hitItem = currentPageMeasurements.find((m) => m.id === splitTarget.itemId);
          focusDuctSegmentForQuickEdit(
            splitTarget.segmentIndex,
            { x: e.clientX, y: e.clientY },
            editingDuctMeasurement?.id === splitTarget.itemId ? undefined : hitItem
          );
        } else {
          focusDuctSegmentForQuickEdit(splitTarget.segmentIndex, {
            x: e.clientX,
            y: e.clientY,
          });
        }
        return;
      }
      if (!dragInfo.moved && dragInfo.closeAreaOnClick && activeTool === 'AREA' && draftPoints.length >= 3) {
        commitArea(draftPoints);
        return;
      }
      const isDraftTarget =
        dragInfo.target.kind === 'DRAFT_VERTEX' ||
        dragInfo.target.kind === 'DRAFT_ARC_APEX' ||
        (dragInfo.target.kind === 'PENDING_MIDPOINT_SPLIT' && dragInfo.target.scope === 'DRAFT');
      if (dragInfo.moved && !isDraftTarget) {
        pushUndoSnapshot(dragInfo.beforeSnapshot);
      }
      return;
    }

    // Touch Press-Drag Loupe commit on finger lift
    if (touchAimStateRef.current) {
      const aimed = touchAimStateRef.current;
      setTouchAimState(null);
      pendingGestureRef.current = null;
      if (activeTool === 'CLEARANCE') {
        handleClearanceActionAt(aimed.norm);
        return;
      }
      if (activeTool === 'DUCT' && ductDrawMode === 'AUTO' && draftPoints.length === 0) {
        if (hoveredGiantDuct) {
          commitTracedGiantDuct(hoveredGiantDuct);
          return;
        }
        if (hoveredCenterline) {
          const cl = hoveredCenterline;
          const layerLabel = getLayerLabel(cl.layerIndex);
          const widthText = formatWidthNormText(cl.widthNormIso);
          const itemLabel = layerLabel
            ? `${layerLabel} · ${t.snapCenterlineTag}`
            : `${t.snapCenterlineTag}${widthText ? ` (${widthText})` : ''}`;
          const lineInfo = liveDuctLineInfoRef.current;
          if (lineInfo) applyDuctLineInfoToDraft(lineInfo, { forceIfDetected: true });
          const clMeta = buildCenterlineAutoDuctMeta(lineInfo, ductDraftMeta.elbowRadiusMode);
          commitPolylineDistance(cl.centerline, itemLabel, TOOL_COLORS.DUCT, clMeta);
          showToast(
            t.ductCenterlineCapturedNotice(layerLabel || t.toolDuct, widthText),
            cl.layerIndex !== undefined
              ? { label: t.toastAllOnLayerBtn, layerIndex: cl.layerIndex }
              : null
          );
          return;
        }
      }
      const touchArcHit = hoveredCadArc?.hit ?? null;
      const touchMiterSnap =
        !touchArcHit && hoveredCadElbow?.hit.kind === 'MITER'
          ? hoveredCadElbow.hit.snapPoint
          : null;
      commitToolPointAt(touchArcHit?.snapPoint ?? touchMiterSnap ?? (aimed.snap?.point ?? aimed.norm), {
        arcHit: touchArcHit,
        centerlineWidthIso:
          hoveredCenterline?.widthNormIso ?? aimed.snap?.centerlineResult?.widthNormIso,
        stopBoundary: shouldSuppressStopBoundaryForArc(
          touchArcHit,
          hoveredDuctGuide?.upcomingStop ?? aimed.snap?.stopBoundary ?? null
        ),
      });
      return;
    }

    if (pendingGestureRef.current) {
      const gesture = pendingGestureRef.current;
      pendingGestureRef.current = null;

      // Dragging anywhere always pans cleanly
      if (gesture.moved) {
        lastTapRef.current = null;
        const settled = liveTransformRef.current;
        commitViewportTransform(settled.zoom, settled.panX, settled.panY, false);
        return;
      }

      // Suppress accidental tap placement immediately after wheel scroll, pinch zoom, or long hesitation hold
      const gestureNow = performance.now();
      if (gestureNow - lastWheelOrPinchAtRef.current < 160) {
        return;
      }
      if (pointerDownAtRef.current > 0 && gestureNow - pointerDownAtRef.current > 850) {
        return;
      }

      const rawNorm = clientToNorm(e.clientX, e.clientY);
      if (!rawNorm) return;
      const pageScreenW = renderedPage ? renderedPage.width * zoom : 1;
      const pageScreenH = renderedPage ? renderedPage.height * zoom : 1;
      const isTouchOrPen = e.pointerType === 'touch' || e.pointerType === 'pen';

      // Canvas Layer Picker Mode: resolve clicked layer and focus it in LayersDrawer
      if (isLayerPickerActive && renderedPage) {
        const picked = findLayerAtCanvasPoint(rawNorm, pageScreenW, pageScreenH, {
          vectorSegments: renderedPage.vectorSegments,
          vectorShapes: renderedPage.vectorShapes,
          spatialIndex: renderedPage.spatialIndex,
          hiddenLayerIndices,
          tolerancePx: isTouchOrPen ? 24 : 15,
          gpuLineCoords: doc?.dwgScene?.gpuLineCoords,
          gpuLineLayers: doc?.dwgScene?.gpuLineLayers,
          gpuLineVertexCount: doc?.dwgScene?.gpuLineVertexCount,
          gpuFillCoords: doc?.dwgScene?.gpuFillCoords,
          gpuFillLayers: doc?.dwgScene?.gpuFillLayers,
          gpuFillVertexCount: doc?.dwgScene?.gpuFillVertexCount,
        });
        if (picked) {
          setPickedLayerIndex(picked.layerIndex);
          setIsLayerPickerActive(false);
          setIsLayersOpen(true);
          const layerObj = dwgLayers.find((l) => l.index === picked.layerIndex);
          showToast(t.layerPickedNotice(layerObj?.name ?? String(picked.layerIndex)));
        } else {
          showToast(t.layerNotFoundAtTap);
        }
        return;
      }

      // Select One, Count All Symbol Matcher Mode
      if (isSymbolMatchMode && renderedPage) {
        const pool = getFastRecognitionPool(rawNorm);
        const searchSegs =
          renderedPage.vectorSegments.length > 0 ? renderedPage.vectorSegments : pool;
        const matchRes = findMatchingSymbolsAcrossDrawing({
          seedPoint: rawNorm,
          aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
          vectorSegments: searchSegs,
          curvePrimitives: renderedPage.curvePrimitives,
          blockInstances: activeDwgScene?.blockInstances,
          layers: dwgLayers,
          hiddenLayerIndices,
          seedRadiusIso: Math.max(0.014, 24 / Math.max(1, pageScreenH)),
          language,
        });
        setIsSymbolMatchMode(false);
        if (matchRes && matchRes.matches.length > 0) {
          setSymbolMatchResult(matchRes);
          setHighlightedFittingGroup({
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
          setIsDuctOrderOpen(true);
          showToast(
            t.ductSymbolMatchFoundNotice(matchRes.matches.length, matchRes.signatureLabel)
          );
        } else {
          showToast(t.ductSymbolMatchNoneNotice);
        }
        return;
      }

      if (ductLeaderPickTarget && renderedPage) {
        lastTapRef.current = null;
        void handlePickLeaderTagAtPoint(rawNorm, shiftHeld || e.shiftKey);
        return;
      }

      // AI Trace Path Mode: instant disjointed polyline pathfinder + async Gemini verification
      if (isAiTraceMode && renderedPage) {
        void handleRunAiTracePath(rawNorm);
        return;
      }

      // AI Tap Area Mode: send cropped area + nearest candidates to Gemini AI Line Selector
      if (isAiTapMode && renderedPage) {
        void handleRunAiLineSelection(rawNorm);
        return;
      }

      // Edit mode: clicking a duct span highlight on the active edited duct opens that segment's quick-edit popover
      if (
        editingDuctMeasurement &&
        editingDuctMeasurement.ductMeta &&
        activeTool !== 'PAN' &&
        !pendingQuickScale &&
        renderedPage
      ) {
        const hitSegIdx = findHitDuctSegmentIndex(
          rawNorm,
          editingDuctMeasurement.points,
          editingDuctMeasurement.ductMeta,
          currentCalibration,
          pageScreenW,
          pageScreenH,
          isTouchOrPen ? 24 : 16
        );
        if (hitSegIdx !== null) {
          lastTapRef.current = null;
          focusDuctSegmentForQuickEdit(hitSegIdx, { x: e.clientX, y: e.clientY });
          return;
        }
      }

      // Smart Clearance & Wall-to-Duct Gap Tool: lock source edge (in Pick Edge mode) or save measured gap line
      if (activeTool === 'CLEARANCE' && !pendingQuickScale && renderedPage) {
        lastTapRef.current = null;
        handleClearanceActionAt(rawNorm);
        return;
      }

      // Smart Point-to-Point Duct Mode (default for DUCT on crowded drawings):
      // Clicking directly places smart snapped vertices (CAD Arc elbows, 3-pt arcs, reducers, offsets, centerlines)
      if (
        activeTool === 'DUCT' &&
        ductDrawMode === 'P2P' &&
        !pendingQuickScale &&
        renderedPage
      ) {
        setQuickEditSegPopover(null);
        const aspect = renderedPage.width / Math.max(1, renderedPage.height);
        const anchor = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
        const ductPolicy = resolveDuctSnapPolicy({
          ductSnapMode,
          ductPlacementMode,
          shiftHeld: shiftHeld || e.shiftKey,
          globalOrthoEnabled: orthoEnabled,
          pageScreenH,
          isCoarsePointer: isTouchOrPen,
        });
        const { arcHit, miterElbowHit } = resolveDuctElbowSnapTarget({
          probe: rawNorm,
          aspect,
          pageScreenH,
          isCoarse: isTouchOrPen,
          coarsePx: 28,
          ductSnapMode,
          ductPlacementMode,
          ductPolicy,
          viewportCadElbows,
          curvePrimitives: renderedPage.curvePrimitives,
          vectorSegments: renderedPage.vectorSegments,
          currentCalibration,
          hiddenLayerIndices,
          ductShape: ductDraftMeta.shape,
          ductWidthMmStr: ductDraftMeta.widthMm,
          ductDiameterMmStr: ductDraftMeta.diameterMm,
          elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
          allowNon90MiterFallback: true,
          directArcMaxDistIso: ductPolicy.arcMaxDistIso,
          includeStraightHoverHighlight: false,
        });
        const miterSnapPt = miterElbowHit ? miterElbowHit.snapPoint : null;
        const { point: snappedPt, snap } = resolveSmartPoint(
          rawNorm,
          anchor,
          ductPolicy.allowBackgroundCadSnap || ductPolicy.allowUserVertexSnap,
          ductPolicy.useOrtho
        );
        const finalPt = arcHit ? arcHit.snapPoint : (miterSnapPt ?? snappedPt);

        // Avoid dropping duplicate point on accidental double-click (allow CAD arc 1-click completion)
        if (anchor && !(!pendingArcApex && arcHit)) {
          const distPx = Math.hypot(
            (finalPt.x - anchor.x) * pageScreenW,
            (finalPt.y - anchor.y) * pageScreenH
          );
          if (distPx < 8) return;
        }

        placeDuctPointWithMode(
          finalPt,
          arcHit,
          snap?.centerlineResult?.widthNormIso,
          shouldSuppressStopBoundaryForArc(arcHit, snap?.stopBoundary ?? null)
        );
        return;
      }

      // Direct tap/click capture on a continuous Giant Duct Run when DUCT AUTO mode is active (runs BEFORE single-segment centerline fallback)
      if (
        activeTool === 'DUCT' &&
        ductDrawMode === 'AUTO' &&
        draftPoints.length === 0 &&
        !pendingQuickScale &&
        renderedPage
      ) {
        const ductPool = getFastRecognitionPool(rawNorm);
        const ductSpatial =
          ductPool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
        if (ductPool.length > 0) {
          const giantHit = traceGiantDuctLine(ductPool, rawNorm, {
            aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
            hiddenLayerIndices,
            spatialIndex: ductSpatial,
            maxPickDistIso: Math.max(0.012, (isTouchOrPen ? 26 : 18) / Math.max(1, pageScreenH)),
            curvePrimitives: renderedPage.curvePrimitives,
            calibration: currentCalibration,
            preferCenterline: true,
            stopAtCrossLines: ductStopAtCrossLines,
          });
          if (giantHit) {
            lastTapRef.current = null;
            commitTracedGiantDuct(giantHit);
            return;
          }
        }
      }

      // Snap to Geometry 1-click capture: measures HVAC duct centerline (DISTANCE or DUCT AUTO fallback)
      if (
        geometrySnapEnabled &&
        (activeTool === 'DISTANCE' || (activeTool === 'DUCT' && ductDrawMode === 'AUTO')) &&
        draftPoints.length === 0 &&
        !pendingQuickScale &&
        renderedPage
      ) {
        const clPool = getFastRecognitionPool(rawNorm);
        const clSpatial =
          clPool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
        const clHit = resolveSnapToGeometryCenterline(clPool, rawNorm, {
          aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
          hiddenLayerIndices,
          spatialIndex: clSpatial,
          sourceCanvas: renderedPage.canvas,
          maxSearchIso: Math.max(0.025, (isTouchOrPen ? 46 : 36) / Math.max(1, pageScreenH)),
          disableBoundaryTrim: !ductStopAtCrossLines,
        });
        if (clHit) {
          lastTapRef.current = null;
          const layerLabel = getLayerLabel(clHit.layerIndex);
          const widthText = formatWidthNormText(clHit.widthNormIso);
          const itemLabel = layerLabel
            ? `${layerLabel} · ${t.snapCenterlineTag}`
            : `${t.snapCenterlineTag}${widthText ? ` (${widthText})` : ''}`;
          if (activeTool === 'DUCT') {
            const lineInfo = liveDuctLineInfoRef.current;
            if (lineInfo) applyDuctLineInfoToDraft(lineInfo, { forceIfDetected: true });
            const clMeta = buildCenterlineAutoDuctMeta(lineInfo, ductDraftMeta.elbowRadiusMode);
            commitPolylineDistance(clHit.centerline, itemLabel, TOOL_COLORS.DUCT, clMeta);
          } else {
            commitDistance(clHit.centerline[0], clHit.centerline[1], itemLabel);
          }
          showToast(
            t.ductCenterlineCapturedNotice(layerLabel || t.toolDuct, widthText),
            clHit.layerIndex !== undefined
              ? { label: t.toastAllOnLayerBtn, layerIndex: clHit.layerIndex }
              : null
          );
          return;
        }
      }

      // Direct tap/click capture on a highlighted CAD polyline, closed polygon, or collinear straight line chain
      if (
        (activeTool === 'DISTANCE' || activeTool === 'AREA') &&
        draftPoints.length === 0 &&
        !pendingQuickScale &&
        renderedPage
      ) {
        if (renderedPage.vectorShapes && renderedPage.vectorShapes.length > 0) {
          const shapeTapTol = isTouchOrPen ? 22 : 13;
          const shapeHit = findHoveredVectorShape(
            rawNorm,
            renderedPage.vectorShapes,
            pageScreenW,
            pageScreenH,
            shapeTapTol,
            hiddenLayerIndices,
            activeTool === 'AREA'
          );
          if (shapeHit && (activeTool === 'DISTANCE' || shapeHit.shape.closed)) {
            lastTapRef.current = null;
            const lbl = getLayerLabel(shapeHit.shape.layerIndex);
            if (shapeHit.shape.closed) {
              commitArea(shapeHit.shape.points, lbl);
              showToast(
                t.polygonCapturedNotice,
                shapeHit.shape.layerIndex !== undefined
                  ? { label: t.toastAllOnLayerBtn, layerIndex: shapeHit.shape.layerIndex }
                  : null
              );
            } else {
              commitPolylineDistance(shapeHit.shape.points, lbl);
              showToast(
                t.polylineCapturedNotice,
                shapeHit.shape.layerIndex !== undefined
                  ? { label: t.toastAllOnLayerBtn, layerIndex: shapeHit.shape.layerIndex }
                  : null
              );
            }
            return;
          }
        }

        if (activeTool === 'DISTANCE') {
          const linePool = getFastRecognitionPool(rawNorm);
          const lineSpatial =
            linePool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
          if (linePool.length > 0) {
            const chain = recognizeFastLineChain(linePool, rawNorm, {
              aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
              hiddenLayerIndices,
              spatialIndex: lineSpatial,
              maxPickDistIso: Math.max(
                0.008,
                (isTouchOrPen ? 22 : 14) / Math.max(1, pageScreenH)
              ),
            });
            if (chain) {
              lastTapRef.current = null;
              const layerLbl = getLayerLabel(chain.layerIndex);
              const itemLbl = layerLbl || (chain.isCollinearChain ? t.recognizedLineTag : '');
              commitDistance(chain.p1, chain.p2, itemLbl);
              showToast(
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

      // Direct 1-click capture in SCALE mode onto any recognized CAD line or collinear chain
      if (
        activeTool === 'SCALE' &&
        draftPoints.length === 0 &&
        !pendingQuickScale &&
        renderedPage
      ) {
        const scalePool = getFastRecognitionPool(rawNorm);
        const scaleSpatial =
          scalePool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
        if (scalePool.length > 0) {
          const chain = recognizeFastLineChain(scalePool, rawNorm, {
            aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
            hiddenLayerIndices,
            spatialIndex: scaleSpatial,
            maxPickDistIso: Math.max(
              0.008,
              (isTouchOrPen ? 22 : 14) / Math.max(1, pageScreenH)
            ),
          });
          if (chain) {
            lastTapRef.current = null;
            setDraftPoints([]);
            setPendingQuickScale({ p1: chain.p1, p2: chain.p2 });
            const lbl = getLayerLabel(chain.layerIndex) || t.toolScale;
            showToast(t.scaleLineAppliedNotice(lbl));
            return;
          }
        }
      }

      // PAN mode selects/deselects committed lines, captures highlighted shapes/lines on tap when idle, or double-taps to zoom
      if (activeTool === 'PAN') {
        const hit = findHitTarget(
          rawNorm,
          pageScreenW,
          pageScreenH,
          currentCalibration,
          currentPageMeasurements,
          isTouchOrPen ? 28 : 18
        );
        if (hit && hit.kind === 'MEASUREMENT_BODY') {
          setSelectedId(hit.itemId);
          setIsScaleSelected(false);
          lastTapRef.current = null;
          const hitItem = currentPageMeasurements.find((m) => m.id === hit.itemId);
          if (hitItem?.ductMeta) {
            focusDuctSegmentForQuickEdit(
              hit.segmentIndex ?? 0,
              { x: e.clientX, y: e.clientY },
              editingDuctMeasurement?.id === hitItem.id ? undefined : hitItem
            );
            return;
          }
          setQuickEditSegPopover(null);
        } else if (hit && hit.kind === 'CALIBRATION_BODY') {
          setIsScaleSelected(true);
          setSelectedId(null);
          setQuickEditSegPopover(null);
          lastTapRef.current = null;
        } else {
          const hadSelection = Boolean(selectedId || isScaleSelected || quickEditSegPopover);
          setSelectedId(null);
          setIsScaleSelected(false);
          setQuickEditSegPopover(null);

          if (!hadSelection && hoverMeasureEnabled && renderedPage) {
            if (renderedPage.vectorShapes && renderedPage.vectorShapes.length > 0) {
              const shapeHit = findHoveredVectorShape(
                rawNorm,
                renderedPage.vectorShapes,
                pageScreenW,
                pageScreenH,
                isTouchOrPen ? 22 : 12,
                hiddenLayerIndices,
                true
              );
              if (shapeHit) {
                lastTapRef.current = null;
                const lbl = getLayerLabel(shapeHit.shape.layerIndex);
                if (shapeHit.shape.closed) {
                  commitArea(shapeHit.shape.points, lbl);
                  showToast(
                    t.polygonCapturedNotice,
                    shapeHit.shape.layerIndex !== undefined
                      ? { label: t.toastAllOnLayerBtn, layerIndex: shapeHit.shape.layerIndex }
                      : null
                  );
                } else {
                  commitPolylineDistance(shapeHit.shape.points, lbl);
                  showToast(
                    t.polylineCapturedNotice,
                    shapeHit.shape.layerIndex !== undefined
                      ? { label: t.toastAllOnLayerBtn, layerIndex: shapeHit.shape.layerIndex }
                      : null
                  );
                }
                return;
              }
            }

            const panPool = getFastRecognitionPool(rawNorm);
            const panSpatial =
              panPool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
            if (panPool.length > 0) {
              const chain = recognizeFastLineChain(panPool, rawNorm, {
                aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
                hiddenLayerIndices,
                spatialIndex: panSpatial,
                maxPickDistIso: Math.max(
                  0.008,
                  (isTouchOrPen ? 22 : 13) / Math.max(1, pageScreenH)
                ),
              });
              if (chain) {
                lastTapRef.current = null;
                const layerLbl = getLayerLabel(chain.layerIndex);
                const itemLbl = layerLbl || (chain.isCollinearChain ? t.recognizedLineTag : '');
                commitDistance(chain.p1, chain.p2, itemLbl);
                showToast(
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
            viewportRef.current
          ) {
            lastTapRef.current = null;
            const cur = liveTransformRef.current;
            if (cur.zoom > fitScale * 1.85) {
              fitView();
            } else {
              const rect = viewportRef.current.getBoundingClientRect();
              const cx = e.clientX - rect.left;
              const cy = e.clientY - rect.top;
              const nextZoom = Math.min(maxZoomScale, cur.zoom * 2.35);
              const ratio = nextZoom / cur.zoom;
              commitViewportTransform(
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

      // Direct click / tap point placement for SCALE, DISTANCE, ANGLE, AREA, NOTE, and DUCT fallback
      if (!pendingQuickScale && renderedPage) {
        const anchor = draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null;
        const useOrtho = orthoEnabled || shiftHeld || e.shiftKey;
        const { point: snappedPt, snap } = resolveSmartPoint(
          rawNorm,
          anchor,
          snapEnabled || geometrySnapEnabled,
          useOrtho
        );
        commitToolPointAt(snappedPt, {
          centerlineWidthIso: snap?.centerlineResult?.widthNormIso,
          stopBoundary: snap?.stopBoundary ?? null,
        });
      }
    }
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!renderedPage || !viewportRef.current) return;
    e.preventDefault();
    const rect = viewportRef.current.getBoundingClientRect();
    const menuX = Math.max(8, Math.min(rect.width - 220, e.clientX - rect.left));
    const menuY = Math.max(8, Math.min(rect.height - 140, e.clientY - rect.top));

    if (draftPoints.length > 0) {
      setContextMenu({ x: menuX, y: menuY, target: null, mode: 'DRAWING' });
      return;
    }

    if (pendingQuickScale) {
      setContextMenu({ x: menuX, y: menuY, target: null, mode: 'PENDING_SCALE' });
      return;
    }

    const rawNorm = clientToNorm(e.clientX, e.clientY);
    if (!rawNorm) {
      setContextMenu(null);
      return;
    }

    const hit = findHitTarget(
      rawNorm,
      renderedPage.width * zoom,
      renderedPage.height * zoom,
      currentCalibration,
      currentPageMeasurements,
      18
    );

    if (hit && (hit.kind === 'MEASUREMENT_HANDLE' || hit.kind === 'MEASUREMENT_BODY')) {
      setSelectedId(hit.itemId);
      setIsScaleSelected(false);
      setContextMenu({ x: menuX, y: menuY, target: hit, mode: 'MEASUREMENT' });
    } else if (hit && (hit.kind === 'CALIBRATION_HANDLE' || hit.kind === 'CALIBRATION_BODY')) {
      setIsScaleSelected(true);
      setSelectedId(null);
      setContextMenu({ x: menuX, y: menuY, target: hit, mode: 'SCALE' });
    } else {
      const pageScreenW = renderedPage.width * zoom;
      const pageScreenH = renderedPage.height * zoom;
      const shapeHit = findHoveredVectorShape(
        rawNorm,
        renderedPage.vectorShapes,
        pageScreenW,
        pageScreenH,
        14,
        hiddenLayerIndices,
        true
      );
      if (shapeHit) {
        setContextMenu({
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
        renderedPage.vectorSegments,
        pageScreenW,
        pageScreenH,
        14,
        renderedPage.spatialIndex,
        hiddenLayerIndices
      );
      if (segHit) {
        setContextMenu({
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
      setContextMenu(null);
    }
  };

  // Hybrid Local PDF + Server-Side Gemini AI Blueprint Scan
  const handleRunAiScan = async () => {
    if (!renderedPage) return;
    setIsAiPanelOpen(true);
    setIsAiScanning(true);
    setAiError(null);

    try {
      const maxDim = 1600;
      const ratio = Math.min(1, maxDim / Math.max(renderedPage.width, renderedPage.height));
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = Math.max(1, Math.round(renderedPage.width * ratio));
      snapCanvas.height = Math.max(1, Math.round(renderedPage.height * ratio));
      const sctx = snapCanvas.getContext('2d');
      if (!sctx) throw new Error('Canvas encoding unavailable');
      sctx.drawImage(renderedPage.canvas, 0, 0, snapCanvas.width, snapCanvas.height);

      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
      const imageBase64 = dataUrl.split(',')[1] || '';

      const resp = await fetch('/api/ai/analyze-blueprint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          pdfTextHints: renderedPage.textHints.map((h) => ({
            text: h.text,
            x: h.x,
            y: h.y,
          })),
          vectorCandidates: renderedPage.vectorSegments.slice(0, 35),
          language,
        }),
      });

      const payload = await resp.json();
      if (!resp.ok) {
        throw new Error(payload?.error || `HTTP ${resp.status}`);
      }

      const clampPt = (p: NormalizedPoint): NormalizedPoint => ({
        x: Math.max(0, Math.min(1, Number(p?.x) || 0)),
        y: Math.max(0, Math.min(1, Number(p?.y) || 0)),
      });

      const sanitized: AiBlueprintAnalysis = {
        summary: String(payload.summary || ''),
        suggestedScales: Array.isArray(payload.suggestedScales)
          ? payload.suggestedScales.map((s: AiSuggestedScale) => ({
              label: String(s.label || 'Reference'),
              p1: clampPt(s.p1),
              p2: clampPt(s.p2),
              length: Math.max(0.001, Number(s.length) || 1),
              unit: normalizeUnit(s.unit),
              confidence: Math.max(0, Math.min(1, Number(s.confidence) || 0.7)),
            }))
          : [],
        detectedDimensions: Array.isArray(payload.detectedDimensions)
          ? payload.detectedDimensions.map((d: AiDetectedDimension) => ({
              label: String(d.label || ''),
              p1: clampPt(d.p1),
              p2: clampPt(d.p2),
              numericValue: Math.max(0.001, Number(d.numericValue) || 1),
              unit: normalizeUnit(d.unit),
            }))
          : [],
      };
      setAiAnalysis(sanitized);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI analysis failed');
    } finally {
      setIsAiScanning(false);
    }
  };

  const handleApplyAiScale = (scale: AiSuggestedScale) => {
    applyScaleValues(scale.p1, scale.p2, scale.length, scale.unit, applyScaleToAllPages);
    showToast(t.aiAppliedNotice);
  };

  const handleAddAiDimension = (dim: AiDetectedDimension) => {
    commitDistance(dim.p1, dim.p2, dim.label);
  };

  const handleAddAllAiDimensions = (dims: AiDetectedDimension[]) => {
    if (dims.length === 0) return;
    pushUndoSnapshot();
    const now = Date.now();
    const additions: MeasurementItem[] = dims.map((d, idx) => ({
      id: `m-ai-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
      projectId: project.id,
      pageIndex: currentPageIndex,
      type: 'DISTANCE',
      points: [d.p1, d.p2],
      label: d.label,
      color: preferredStrokeColor,
      strokeWidth: preferredStrokeWidth,
      createdAt: now + idx,
    }));
    setMeasurements((prev) => [...prev, ...additions]);
  };

  const handleInspectShape = useCallback((shape: CadDetectedShape) => {
    setSelectedId(null);
    setIsScaleSelected(false);
    setHighlightedEdgeIndex(null);
    setInspectedTarget({
      id: shape.id,
      sourceKind: shape.sourceKind ?? (shape.closed ? 'POLYGON' : 'POLYLINE'),
      closed: shape.closed,
      points: shape.points,
      layerIndex: shape.layerIndex,
    });
  }, []);

  const handleInspectSegment = useCallback((seg: PdfVectorSegment) => {
    setSelectedId(null);
    setIsScaleSelected(false);
    setHighlightedEdgeIndex(null);
    setInspectedTarget({
      id: `seg:${seg.p1.x.toFixed(4)},${seg.p1.y.toFixed(4)}`,
      sourceKind: 'SEGMENT',
      closed: false,
      points: [seg.p1, seg.p2],
      layerIndex: seg.layerIndex,
    });
  }, []);

  const handleRunAiLineSelection = async (tapNorm?: NormalizedPoint | null) => {
    if (!renderedPage) return;
    setIsAiSelectOpen(true);
    setIsAiSelecting(true);
    setAiSelectError(null);

    try {
      let roi: NormalizedRect;
      if (tapNorm) {
        const w = Math.min(
          0.42,
          Math.max(0.16, viewportSize.width / Math.max(1, renderedPage.width * zoom))
        );
        const h = Math.min(
          0.42,
          Math.max(0.16, viewportSize.height / Math.max(1, renderedPage.height * zoom))
        );
        const x = Math.max(0, Math.min(1 - w, tapNorm.x - w * 0.5));
        const y = Math.max(0, Math.min(1 - h, tapNorm.y - h * 0.5));
        roi = { x, y, w, h };
      } else {
        const cur = liveTransformRef.current;
        const pageW = renderedPage.width * cur.zoom;
        const pageH = renderedPage.height * cur.zoom;
        const x0 = Math.max(0, Math.min(0.95, -cur.panX / Math.max(1, pageW)));
        const y0 = Math.max(0, Math.min(0.95, -cur.panY / Math.max(1, pageH)));
        const x1 = Math.max(x0 + 0.05, Math.min(1, (viewportSize.width - cur.panX) / Math.max(1, pageW)));
        const y1 = Math.max(y0 + 0.05, Math.min(1, (viewportSize.height - cur.panY) / Math.max(1, pageH)));
        roi = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
      }

      const cropW = 1024;
      const cropH = Math.max(
        384,
        Math.min(1280, Math.round((cropW * (roi.h * renderedPage.height)) / Math.max(1, roi.w * renderedPage.width)))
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
        if (!sctx) throw new Error('Canvas encoding unavailable');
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

      if (tapNorm) {
        const sctx = snapCanvas.getContext('2d');
        if (sctx) {
          const tx = ((tapNorm.x - roi.x) / Math.max(1e-6, roi.w)) * cropW;
          const ty = ((tapNorm.y - roi.y) / Math.max(1e-6, roi.h)) * cropH;
          sctx.save();
          sctx.strokeStyle = '#00E5FF';
          sctx.lineWidth = 2.5;
          sctx.beginPath();
          sctx.arc(tx, ty, 16, 0, Math.PI * 2);
          sctx.moveTo(tx - 24, ty);
          sctx.lineTo(tx + 24, ty);
          sctx.moveTo(tx, ty - 24);
          sctx.lineTo(tx, ty + 24);
          sctx.stroke();
          sctx.restore();
        }
      }

      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
      const imageBase64 = dataUrl.split(',')[1] || '';

      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const candidates = buildEnhancedAiSelectionCandidates({
        vectorShapes: renderedPage.vectorShapes,
        vectorSegments: renderedPage.vectorSegments,
        layers: dwgLayers,
        hiddenLayerIndices,
        spatialIndex: renderedPage.spatialIndex,
        tapNorm,
        cropRoi: roi,
        aspectRatio: aspect,
        maxCandidates: 32,
      });

      const nearbyHints = renderedPage.textHints
        .filter(
          (h) =>
            h.x >= roi.x &&
            h.x <= roi.x + roi.w &&
            h.y >= roi.y &&
            h.y <= roi.y + roi.h
        )
        .slice(0, 24);

      const resp = await fetch('/api/ai/select-line', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          prompt: aiSelectPrompt,
          tapNorm: tapNorm ?? null,
          cropRoi: roi,
          candidates,
          textHints: nearbyHints,
          language,
        }),
      });

      const payload = await resp.json();
      if (!resp.ok) {
        throw new Error(payload?.error || `HTTP ${resp.status}`);
      }

      const resolved = resolveAiSelectedCandidate(
        payload,
        candidates,
        renderedPage.vectorShapes,
        renderedPage.vectorSegments,
        aspect
      );
      if (!resolved) {
        setAiSelectResult(null);
        setAiSelectError(t.aiSelectNoMatch);
        return;
      }

      setAiTraceHypotheses([]);
      setAiSelectCandidates(candidates);
      setAiAltCursor(0);
      setAiSelectResult(resolved);
      setIsAiTapMode(false);
      setSelectedId(null);
      setIsScaleSelected(false);
      setHighlightedEdgeIndex(null);
      setInspectedTarget({
        id: resolved.matchedCandidateId,
        sourceKind: resolved.sourceKind,
        closed: resolved.closed,
        points: resolved.points,
        layerIndex: resolved.layerIndex,
        aiReason: resolved.reason,
        aiConfidence: resolved.confidence,
      });
    } catch (err) {
      setAiSelectError(err instanceof Error ? err.message : 'AI selection failed');
    } finally {
      setIsAiSelecting(false);
    }
  };



  const handleAiScanViewShapes = async (mode: 'ALL' | 'SHAPES' | 'FITTINGS' = 'ALL') => {
    if (!renderedPage) return;
    if (mode === 'FITTINGS') {
      setIsAiScanningFittings(true);
      setAiDuctError(null);
    } else {
      setIsAiSelectOpen(true);
      setIsAiViewScanning(true);
      setAiSelectError(null);
    }

    try {
      const cur = liveTransformRef.current;
      const pageW = renderedPage.width * cur.zoom;
      const pageH = renderedPage.height * cur.zoom;
      const x0 = Math.max(0, Math.min(0.95, -cur.panX / Math.max(1, pageW)));
      const y0 = Math.max(0, Math.min(0.95, -cur.panY / Math.max(1, pageH)));
      const x1 = Math.max(
        x0 + 0.05,
        Math.min(1, (viewportSize.width - cur.panX) / Math.max(1, pageW))
      );
      const y1 = Math.max(
        y0 + 0.05,
        Math.min(1, (viewportSize.height - cur.panY) / Math.max(1, pageH))
      );
      const roi: NormalizedRect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };

      const cropW = 1024;
      const cropH = Math.max(
        384,
        Math.min(
          1280,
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
        if (!sctx) throw new Error('Canvas encoding unavailable');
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

      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
      const imageBase64 = dataUrl.split(',')[1] || '';
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);

      const nearbyHints = renderedPage.textHints
        .filter(
          (h) =>
            h.x >= roi.x &&
            h.x <= roi.x + roi.w &&
            h.y >= roi.y &&
            h.y <= roi.y + roi.h
        )
        .slice(0, 50);

      const visibleLayerNames = dwgLayers
        .filter((l) => !hiddenLayerIndices.has(l.index))
        .map((l) => l.name)
        .slice(0, 30);

      const resp = await fetch('/api/ai/recognize-shapes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          cropRoi: roi,
          textHints: nearbyHints,
          layerNames: visibleLayerNames,
          focusPrompt: aiSelectPrompt,
          mode,
          language,
        }),
      });

      const payload = (await resp.json()) as AiRecognizedShapesResponse & { error?: string };
      if (!resp.ok) {
        throw new Error(payload?.error || `HTTP ${resp.status}`);
      }

      if (mode !== 'FITTINGS') {
        const refined = refineAiRecognizedShapes(
          Array.isArray(payload.shapes) ? payload.shapes : [],
          renderedPage.vectorSegments,
          {
            aspectRatio: aspect,
            hiddenLayerIndices,
            spatialIndex: renderedPage.spatialIndex,
          }
        );
        setAiScannedShapes(refined);
        setAiScannedSummary(payload.summary || null);
      }

      if (mode !== 'SHAPES' && Array.isArray(payload.fittings) && payload.fittings.length > 0) {
        const mergedSchedule = mergeAiFittingsIntoSchedule(
          { fittings: aiRecognizedFittings, groups: [], totalCount: aiRecognizedFittings.length },
          payload.fittings as AiRecognizedFittingItem[],
          {
            layers: dwgLayers,
            aspectRatio: aspect,
            language,
            systemFilter: ductSystemFilter,
          }
        );
        setAiRecognizedFittings(mergedSchedule.fittings);
        if (mode === 'FITTINGS') {
          showToast(t.aiFittingsFoundNotice(payload.fittings.length));
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI view scan failed';
      if (mode === 'FITTINGS') {
        setAiDuctError(msg);
      } else {
        setAiSelectError(msg);
      }
    } finally {
      setIsAiViewScanning(false);
      setIsAiScanningFittings(false);
    }
  };

  const handleInspectAiScannedShape = useCallback((shape: AiRecognizedShapeItem) => {
    setSelectedId(null);
    setIsScaleSelected(false);
    setHighlightedEdgeIndex(null);
    setInspectedTarget({
      id: shape.id,
      title: shape.label,
      sourceKind: shape.closed ? 'POLYGON' : shape.points.length > 2 ? 'POLYLINE' : 'SEGMENT',
      closed: shape.closed,
      points: shape.points,
      layerIndex: shape.layerIndex,
      aiReason: shape.label,
      aiConfidence: shape.confidence,
    });
  }, []);

  const handleAddAllAiScannedShapes = useCallback(() => {
    if (aiScannedShapes.length === 0) return;
    pushUndoSnapshot();
    const baseTs = Date.now();
    const added: MeasurementItem[] = [];
    aiScannedShapes.forEach((shape, idx) => {
      if (shape.points.length < 2) return;
      const isArea = shape.closed && shape.points.length >= 3;
      const color =
        shape.category === 'DUCT'
          ? TOOL_COLORS.DUCT
          : isArea
            ? TOOL_COLORS.AREA
            : TOOL_COLORS.DISTANCE;
      added.push({
        id: `m-ai-shape-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: isArea ? 'AREA' : 'DISTANCE',
        points: shape.points.map((p) => ({ ...p })),
        label: shape.label,
        color,
        strokeWidth: preferredStrokeWidth,
        createdAt: baseTs + idx,
      });
    });
    if (added.length > 0) {
      setMeasurements((prev) => [...prev, ...added]);
      setSelectedId(added[added.length - 1].id);
      setIsQuantitiesOpen(true);
      showToast(t.aiScanViewMatches(added.length));
    }
  }, [
    aiScannedShapes,
    pushUndoSnapshot,
    project.id,
    currentPageIndex,
    preferredStrokeWidth,
    showToast,
    t,
  ]);



  const handleRunAiTracePath = async (tapNorm: NormalizedPoint) => {
    if (!renderedPage) return;
    setIsAiSelectOpen(true);
    setAiSelectError(null);

    const segs = collectTraceSegments({
      vectorSegments: renderedPage.vectorSegments,
      hiddenLayerIndices,
      gpuLineCoords: activeDwgScene?.gpuLineCoords,
      gpuLineLayers: activeDwgScene?.gpuLineLayers,
      gpuLineVertexCount: activeDwgScene?.gpuLineVertexCount,
      seedNorm: tapNorm,
      localRadiusNorm: 0.45,
    });

    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const traceRes = traceDisjointedPolyline(tapNorm, aspect, segs);
    if (!traceRes) {
      setAiSelectResult(null);
      setAiTraceHypotheses([]);
      setAiSelectError(t.aiSelectNoMatch);
      return;
    }

    const reqSeq = ++traceSeqRef.current;
    const primary = traceRes.primaryHypothesis;
    const others = traceRes.hypotheses.slice(1);
    const sourceKind = primary.closed ? 'POLYGON' : 'POLYLINE';

    setAiTraceHypotheses(traceRes.hypotheses);
    setAiAltCursor(0);
    setSelectedId(null);
    setIsScaleSelected(false);
    setHighlightedEdgeIndex(null);

    const instantResult: AiSelectLineResult = {
      matchedCandidateId: primary.id,
      alternatives: others.map((h) => ({
        candidateId: h.id,
        reason: h.label,
        confidence: h.score,
      })),
      points: primary.points,
      closed: primary.closed,
      sourceKind,
      layerIndex: primary.layerIndex,
      confidence: primary.score,
      reason: t.aiTraceVerifying,
      bridgedGaps: primary.bridgedGaps,
      isTraceResult: true,
      matchedSegmentsCount: primary.matchedSegmentsCount,
      traceVerifying: true,
      traceVerified: false,
    };
    setAiSelectResult(instantResult);
    setInspectedTarget({
      id: primary.id,
      title: t.aiTracePathBtn,
      sourceKind,
      closed: primary.closed,
      points: primary.points,
      layerIndex: primary.layerIndex,
      aiReason: t.aiTraceVerifying,
      aiConfidence: primary.score,
      bridgedGaps: primary.bridgedGaps,
      isTraceResult: true,
      matchedSegmentsCount: primary.matchedSegmentsCount,
      traceVerifying: true,
      traceVerified: false,
    });

    // Build bounding crop covering all hypotheses + tap point for async Gemini vision verification
    try {
      let minX = tapNorm.x;
      let maxX = tapNorm.x;
      let minY = tapNorm.y;
      let maxY = tapNorm.y;
      for (const h of traceRes.hypotheses) {
        for (const p of h.points) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
      }
      const padX = Math.max(0.06, (maxX - minX) * 0.28);
      const padY = Math.max(0.06, (maxY - minY) * 0.28);
      const rx0 = Math.max(0, minX - padX);
      const ry0 = Math.max(0, minY - padY);
      const rx1 = Math.min(1, maxX + padX);
      const ry1 = Math.min(1, maxY + padY);
      const roi: NormalizedRect = {
        x: rx0,
        y: ry0,
        w: Math.max(0.12, rx1 - rx0),
        h: Math.max(0.12, ry1 - ry0),
      };

      const cropW = 1024;
      const cropH = Math.max(
        384,
        Math.min(
          1280,
          Math.round((cropW * (roi.h * renderedPage.height)) / Math.max(1, roi.w * renderedPage.width))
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
        if (!sctx) throw new Error('Canvas encoding unavailable');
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

      // Draw color-coded pathfinder hypotheses & bridged gaps directly on crop so AI can visually verify
      const sctx = snapCanvas.getContext('2d');
      if (sctx) {
        const toCx = (nx: number) => ((nx - roi.x) / Math.max(1e-6, roi.w)) * cropW;
        const toCy = (ny: number) => ((ny - roi.y) / Math.max(1e-6, roi.h)) * cropH;
        const palette = ['#00E5FF', '#A78BFA', '#34D399'];

        traceRes.hypotheses.slice(0, 3).forEach((hyp, idx) => {
          if (hyp.points.length < 2) return;
          sctx.save();
          sctx.strokeStyle = palette[idx % palette.length];
          sctx.lineWidth = idx === 0 ? 3.2 : 2;
          if (idx > 0) sctx.setLineDash([7, 5]);
          sctx.beginPath();
          sctx.moveTo(toCx(hyp.points[0].x), toCy(hyp.points[0].y));
          for (let k = 1; k < hyp.points.length; k++) {
            sctx.lineTo(toCx(hyp.points[k].x), toCy(hyp.points[k].y));
          }
          if (hyp.closed) sctx.closePath();
          sctx.stroke();
          sctx.restore();
        });

        for (const gap of primary.bridgedGaps) {
          sctx.save();
          sctx.strokeStyle = '#F59E0B';
          sctx.lineWidth = 3;
          sctx.setLineDash([5, 4]);
          sctx.beginPath();
          sctx.moveTo(toCx(gap.p1.x), toCy(gap.p1.y));
          sctx.lineTo(toCx(gap.p2.x), toCy(gap.p2.y));
          sctx.stroke();
          sctx.restore();
        }

        const tx = toCx(tapNorm.x);
        const ty = toCy(tapNorm.y);
        sctx.save();
        sctx.strokeStyle = '#00E5FF';
        sctx.lineWidth = 2.5;
        sctx.beginPath();
        sctx.arc(tx, ty, 14, 0, Math.PI * 2);
        sctx.moveTo(tx - 20, ty);
        sctx.lineTo(tx + 20, ty);
        sctx.moveTo(tx, ty - 20);
        sctx.lineTo(tx, ty + 20);
        sctx.stroke();
        sctx.restore();
      }

      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
      const imageBase64 = dataUrl.split(',')[1] || '';

      const nearbyHints = renderedPage.textHints
        .filter(
          (h) =>
            h.x >= roi.x &&
            h.x <= roi.x + roi.w &&
            h.y >= roi.y &&
            h.y <= roi.y + roi.h
        )
        .slice(0, 18);

      const resp = await fetch('/api/ai/verify-trace-path', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          tapNorm,
          cropRoi: roi,
          seedSegment: traceRes.seedSegment,
          hypotheses: traceRes.hypotheses,
          textHints: nearbyHints,
          language,
        }),
      });
      const payload = await resp.json();
      if (traceSeqRef.current !== reqSeq) return;
      if (!resp.ok) {
        throw new Error(payload?.error || `HTTP ${resp.status}`);
      }

      const verifiedId =
        typeof payload?.verifiedHypothesisId === 'string'
          ? payload.verifiedHypothesisId
          : primary.id;
      const chosenHyp =
        traceRes.hypotheses.find((h) => h.id === verifiedId) ?? primary;
      const finalClosed =
        typeof payload?.preferClosed === 'boolean' && chosenHyp.points.length >= 3
          ? payload.preferClosed
          : chosenHyp.closed;
      const finalSourceKind = finalClosed ? 'POLYGON' : 'POLYLINE';
      const finalConf =
        typeof payload?.confidence === 'number'
          ? Math.max(0.05, Math.min(1, payload.confidence))
          : chosenHyp.score;
      const finalReason =
        typeof payload?.reason === 'string' && payload.reason.trim()
          ? payload.reason.trim()
          : t.aiTraceVerified;
      const remainingAlts = traceRes.hypotheses
        .filter((h) => h.id !== chosenHyp.id)
        .map((h) => ({ candidateId: h.id, reason: h.label, confidence: h.score }));

      setAiAltCursor(0);
      setAiSelectResult({
        matchedCandidateId: chosenHyp.id,
        alternatives: remainingAlts,
        points: chosenHyp.points,
        closed: finalClosed,
        sourceKind: finalSourceKind,
        layerIndex: chosenHyp.layerIndex,
        confidence: finalConf,
        reason: finalReason,
        bridgedGaps: chosenHyp.bridgedGaps,
        isTraceResult: true,
        matchedSegmentsCount: chosenHyp.matchedSegmentsCount,
        traceVerifying: false,
        traceVerified: true,
      });
      setInspectedTarget((prev) =>
        prev && prev.isTraceResult
          ? {
              ...prev,
              id: chosenHyp.id,
              sourceKind: finalSourceKind,
              closed: finalClosed,
              points: chosenHyp.points,
              layerIndex: chosenHyp.layerIndex,
              aiReason: finalReason,
              aiConfidence: finalConf,
              bridgedGaps: chosenHyp.bridgedGaps,
              matchedSegmentsCount: chosenHyp.matchedSegmentsCount,
              traceVerifying: false,
              traceVerified: true,
            }
          : prev
      );
    } catch (err) {
      if (traceSeqRef.current !== reqSeq) return;
      setAiSelectError(err instanceof Error ? err.message : 'AI verification unavailable');
      setAiSelectResult((prev) =>
        prev && prev.isTraceResult
          ? { ...prev, traceVerifying: false, traceVerified: false, reason: t.aiTraceLocalOnly }
          : prev
      );
      setInspectedTarget((prev) =>
        prev && prev.isTraceResult
          ? { ...prev, traceVerifying: false, traceVerified: false, aiReason: t.aiTraceLocalOnly }
          : prev
      );
    }
  };

  const handleCycleAiAlternative = useCallback(() => {
    if (!aiSelectResult || aiSelectResult.alternatives.length === 0 || !renderedPage) return;

    if (aiSelectResult.isTraceResult && aiTraceHypotheses.length > 1) {
      const nextIdx = (aiAltCursor + 1) % aiTraceHypotheses.length;
      const hyp = aiTraceHypotheses[nextIdx];
      if (!hyp) return;
      const kind = hyp.closed ? 'POLYGON' : 'POLYLINE';
      setAiAltCursor(nextIdx);
      setAiSelectResult((prev) =>
        prev
          ? {
              ...prev,
              matchedCandidateId: hyp.id,
              points: hyp.points,
              closed: hyp.closed,
              sourceKind: kind,
              layerIndex: hyp.layerIndex,
              bridgedGaps: hyp.bridgedGaps,
              matchedSegmentsCount: hyp.matchedSegmentsCount,
              confidence: hyp.score,
              reason: hyp.label,
            }
          : null
      );
      setInspectedTarget({
        id: hyp.id,
        title: t.aiTracePathBtn,
        sourceKind: kind,
        closed: hyp.closed,
        points: hyp.points,
        layerIndex: hyp.layerIndex,
        aiReason: hyp.label,
        aiConfidence: hyp.score,
        bridgedGaps: hyp.bridgedGaps,
        isTraceResult: true,
        matchedSegmentsCount: hyp.matchedSegmentsCount,
        traceVerifying: false,
        traceVerified: aiSelectResult.traceVerified,
      });
      return;
    }

    const allIds = [
      aiSelectResult.matchedCandidateId,
      ...aiSelectResult.alternatives.map((a) => a.candidateId),
    ];
    const nextIdx = (aiAltCursor + 1) % allIds.length;
    const nextId = allIds[nextIdx];
    const cand = aiSelectCandidates.find((c) => c.candidateId === nextId);
    if (!cand) return;
    const fullShape = renderedPage.vectorShapes?.find((s) => `shape:${s.id}` === cand.candidateId);
    const pts = fullShape ? fullShape.points : cand.points;
    setAiAltCursor(nextIdx);
    const updated: AiSelectLineResult = {
      ...aiSelectResult,
      points: pts,
      closed: cand.closed,
      sourceKind: cand.sourceKind,
      layerIndex: cand.layerIndex,
    };
    setAiSelectResult(updated);
    setInspectedTarget({
      id: cand.candidateId,
      sourceKind: cand.sourceKind,
      closed: cand.closed,
      points: pts,
      layerIndex: cand.layerIndex,
      aiReason: aiSelectResult.reason,
      aiConfidence: aiSelectResult.confidence,
    });
  }, [aiSelectResult, aiAltCursor, aiSelectCandidates, aiTraceHypotheses, renderedPage, t.aiTracePathBtn]);

  const handleToggleInspectedClosed = useCallback(() => {
    setInspectedTarget((prev) => {
      if (!prev || prev.points.length < 3) return prev;
      const nextClosed = !prev.closed;
      const nextKind = nextClosed ? 'POLYGON' : 'POLYLINE';
      setAiSelectResult((currRes) =>
        currRes && currRes.matchedCandidateId === prev.id
          ? { ...currRes, closed: nextClosed, sourceKind: nextKind }
          : currRes
      );
      return {
        ...prev,
        closed: nextClosed,
        sourceKind: nextKind,
      };
    });
  }, []);

  const {
    handleDuctToggleFittingGroupHighlight,
    handleDuctFocusFittingOnCanvas,
    handleDuctFocusDrawnFittingOnCanvas,
    handleDuctToggleSymbolMatchMode,
    handleDuctClearSymbolMatch,
    handleDuctSelectMeasurement,
    handleDuctToggleBoxScanMode,
    handleDuctToggleZoneNetworkMode,
    handleDuctFastScanLayerRuns,
    handleDuctOpenQuantitiesForRun,
    handleDuctStartPickLeaderForSegment,
    handleDuctOpenEditDuctSpecs,
    handleDuctAiSnap,
    handleDuctAiScanFittings,
    handleDuctUpdateGaugeGuideline,
    handleDuctUpdateSheetSize,
    handleDuctConsumedRequestedTab,
    handleDuctOrderClose,
  } = useDuctDrawerAdapters({
    currentPageIndex,
    viewportWidth: viewportSize.width,
    isDuctBoxScanMode,
    ductMarqueePurpose,
    highlightedFittingGroup,
    onUpdatePreferences,
    handleAiSnapDucts,
    handleAiScanViewShapes,
    handleRunBulkDuctScan,
    handlePanToNormalized,
    focusMeasurementOnCanvas,
    handleOpenEditDuctMeta,
    setHighlightedFittingGroup,
    setFocusedFittingTarget,
    setCurrentPageIndex,
    setSelectedId,
    setActiveTool,
    setIsDuctOrderOpen,
    setIsSymbolMatchMode,
    setSymbolMatchResult,
    setDuctMarqueePurpose,
    setIsDuctBoxScanMode,
    setIsQuantitiesOpen,
    setDuctLeaderPickTarget,
    setRequestedDuctTab,
    setHoveredLayerIndex,
  });

  const handleExport = async (options: ExportOptions, share: boolean) => {
    if (!doc) return;
    setIsExporting(true);
    try {
      const result = await buildExportFile(project, doc, calibrations, measurements, {
        ...options,
        gaugeGuideline: ductGaugeGuideline,
        minClearanceMm,
        insulationEnabled: ductInsulationEnabled,
        insulationThicknessMm: ductInsulationThicknessMm,
        sheetWidthM: ductSheetWidthM,
        sheetLengthM: ductSheetLengthM,
        calculatorItems: projectTakeoffItems,
      });
      if (share && navigator.share && navigator.canShare) {
        const file = new File([result.blob], result.filename, { type: result.mimeType });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: project.title,
            files: [file],
          });
          setIsExportOpen(false);
          return;
        }
      }
      triggerBlobDownload(result.blob, result.filename);
      setIsExportOpen(false);
    } finally {
      setIsExporting(false);
    }
  };

  // Unified active aiming target:
  // - Touch press-and-drag aiming: tracks touchAimState above finger
  // - Desktop mouse aiming: follows live cursor directly (hoverNorm)
  // - Fallback (mobile tap / keyboard): uses viewport center crosshair
  const crosshairTargetNorm = crosshairResolved.point ?? crosshairNorm;
  const activeRawAimNorm = isTouchPressAiming
    ? (touchAimState?.norm ?? null)
    : isDesktopMouseAiming
      ? hoverNorm
      : crosshairNorm;
  const activeTargetNorm: NormalizedPoint | null = isTouchPressAiming
    ? (touchAimState?.snap?.point ?? touchAimState?.norm ?? null)
    : isDesktopMouseAiming
      ? (activeTool === 'DUCT' &&
        ductDrawMode === 'P2P' &&
        !pendingArcApex &&
        ductSnapMode !== 'FREE' &&
        (ductPlacementMode === 'ELBOW_ARC' ||
          (ductSnapMode === 'CAD' && ductPlacementMode === 'STRAIGHT'))
          ? (hoveredCadArc?.hit.snapPoint ?? hoveredCadElbow?.hit.snapPoint ?? hoverNorm)
          : hoverNorm)
      : crosshairTargetNorm;

  const { liveDuctLineInfo, activeDuctSpanLengthText } = useDuctLiveReadout({
    renderedPage,
    activeTool,
    editingDuctMeasurement,
    isPanningGesture,
    pendingQuickScale: Boolean(pendingQuickScale),
    isDuctBoxScanMode,
    isTouchPressAiming,
    touchAimState,
    isDesktopMouseAiming,
    hoverNorm,
    crosshairNorm,
    activeTargetNorm,
    activeDuctPoints,
    activeDuctCurves,
    mergedDuctEvents,
    activeDuctSmartGuide,
    hoveredCenterline,
    crosshairCenterlineHit: crosshairResolved.centerlineHit,
    hoveredGiantDuct,
    crosshairGiantDuctHit: crosshairResolved.giantDuctHit,
    hoveredCadArc,
    hoveredCadElbow,
    crosshairArcElbowHit: crosshairResolved.arcElbowHit,
    dwgLayers,
    cadTextAnnotationsList,
    currentCalibration,
    displayUnit,
    language,
    ductDraftMeta,
    ductSystemManuallySet,
    ductShapeManuallyLocked,
    mergedSmartSymbols: mergedSmartViewport.symbols,
    smartDuctAnalysis,
    getFastRecognitionPool,
    hiddenLayerIndices,
    ductGaugeGuideline,
    ductInsulationEnabled,
    ductInsulationThicknessMm,
    ductSheetWidthM,
    ductSheetLengthM,
    liveDuctLineInfoRef,
  });

  // Floating Magnifier Loupe: visible during touch press-drag aiming or dragging any vertex/handle
  const isActivelyPlacingOrDragging =
    renderedPage !== null &&
    !pendingCalModal &&
    !isExportOpen &&
    (isDraggingAnyHandle || isTouchPressAiming);

  const loupeDocked = false;
  const loupeNormPoint = isTouchPressAiming
    ? (touchAimState?.norm ?? null)
    : (hoverNorm ?? crosshairTargetNorm);
  const baseLoupeSnap = isTouchPressAiming
    ? (touchAimState?.snap ?? null)
    : isDraggingAnyHandle || isDesktopMouseAiming
      ? snapInfo
      : crosshairResolved.snap;
  const loupeSnapInfo: SnapResult | null =
    (isDraggingAnyHandle || isTouchPressAiming || isDesktopMouseAiming) && hoveredCadArc
      ? {
          point: hoveredCadArc.hit.snapPoint,
          kind: baseLoupeSnap?.kind ?? 'EDGE',
          snappedSegment: baseLoupeSnap?.snappedSegment,
          centerlineResult: baseLoupeSnap?.centerlineResult,
          snappedArcSamples: hoveredCadArc.hit.arcSamples,
          snappedArcSweepDeg: Math.round(hoveredCadArc.hit.sweepDeg),
        }
      : (isDraggingAnyHandle || isTouchPressAiming || isDesktopMouseAiming) && hoveredCadElbow
        ? {
            point: hoveredCadElbow.hit.snapPoint,
            kind: 'INTERSECTION',
            snappedSegment: baseLoupeSnap?.snappedSegment,
            centerlineResult: baseLoupeSnap?.centerlineResult,
            snappedArcSamples: hoveredCadElbow.hit.arcSamples,
            snappedArcSweepDeg: Math.round(hoveredCadElbow.hit.sweepDeg),
          }
        : baseLoupeSnap;
  const loupeScreenX = isTouchPressAiming ? (touchAimState?.screenX ?? hoverScreen.x) : hoverScreen.x;
  const loupeScreenY = isTouchPressAiming ? (touchAimState?.screenY ?? hoverScreen.y) : hoverScreen.y;
  const loupeAccent = isDraggingAnyHandle && pendingQuickScale ? '#FFB300' : TOOL_COLORS[activeTool];
  const inv = 1 / Math.max(0.08, zoom);

  const BackIcon = isRtl ? ArrowRight : ArrowLeft;

  return (
    <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-[#0B0F14] text-[#F1F5F9]">
      {/* Reorganized Responsive Top Bar: Compact Single-Row on Mobile, Full 3-Zone Hub on Desktop */}
      <header className="relative z-30 flex items-center justify-between gap-1 border-b border-[#243040] bg-[#131A22] px-1.5 py-1.5 sm:flex-wrap sm:gap-2 sm:px-3 sm:py-2">
        {/* Zone 1: Back, Project Title & Desktop PDF Pager */}
        <div className="flex shrink-0 items-center gap-1.5 sm:min-w-0 sm:gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label={t.backToProjects}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#1B2430] px-1.5 py-1 text-xs font-medium text-[#F1F5F9] transition-colors hover:border-[#00E5FF]/60 whitespace-nowrap shrink-0 sm:min-h-0 sm:min-w-0 sm:px-2.5 sm:py-1.5"
          >
            <BackIcon className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t.backToProjects}</span>
          </button>

          <h1 className="hidden max-w-[130px] truncate text-sm font-semibold text-[#F1F5F9] md:block md:max-w-[190px]">
            {project.title}
          </h1>

          {effectivePageCount > 1 && (
            <div className="hidden items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 shrink-0 sm:flex">
              <button
                type="button"
                disabled={currentPageIndex === 0}
                onClick={() => setCurrentPageIndex((p) => Math.max(0, p - 1))}
                className="rounded-md p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] disabled:opacity-30"
                aria-label="Previous page"
              >
                {isRtl ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronLeft className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setIsPageNavOpen(true)}
                aria-label={t.pagesNavigatorTitle}
                title={t.pagesNavigatorTitle}
                className="font-mono-tabular flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#F1F5F9] transition-colors hover:bg-[#1B2430] hover:text-[#00E5FF] whitespace-nowrap"
              >
                <Layers className="h-3 w-3 text-[#00E5FF]" aria-hidden="true" />
                <span>{t.pageCounter(currentPageIndex + 1, effectivePageCount)}</span>
              </button>
              <button
                type="button"
                disabled={currentPageIndex >= effectivePageCount - 1}
                onClick={() =>
                  setCurrentPageIndex((p) => Math.min(effectivePageCount - 1, p + 1))
                }
                className="rounded-md p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] disabled:opacity-30"
                aria-label="Next page"
              >
                {isRtl ? (
                  <ChevronLeft className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          )}

          {/* Model Space & Paper Space Layout Tabs */}
          {project.sourceType === 'DWG' && dwgLayouts.length > 1 && (
            <div
              role="tablist"
              aria-label={t.layoutsTabHint}
              className="hidden max-w-[320px] items-center gap-1 overflow-x-auto rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 lg:flex"
            >
              {dwgLayouts.map((layout) => {
                const active = layout.index === currentPageIndex;
                return (
                  <button
                    key={layout.index}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setCurrentPageIndex(layout.index)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {layout.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Mobile Compact Scale Pill & Desktop Scale Control Hub */}
        <CalibrationTopHud
          currentCalibration={currentCalibration}
          pxPerDisplayUnit={pxPerDisplayUnit}
          displayUnit={displayUnit}
          renderedPage={renderedPage}
          pageCount={project.pageCount}
          applyScaleToAllPages={applyScaleToAllPages}
          onOpenEditModal={(p1, p2) =>
            setPendingCalModal({
              p1,
              p2,
              isEditExisting: true,
            })
          }
          onApplyCadAutoScale={handleApplyCadAutoScale}
          onApplyPdfRatio={handleApplyPdfRatio}
          onStartScaleTool={() => {
            setActiveTool('SCALE');
            setDraftPoints([]);
            setIsHintDismissed(false);
          }}
          onCopyScaleToAllPages={handleCopyScaleToAllPages}
          onClearCalibration={handleClearCalibration}
          t={t}
        />

        {/* Zone 3: Mobile Compact Actions + Desktop Full Toolbar */}
        <div className="flex items-center gap-1 shrink-0 sm:gap-1.5">
          {/* Desktop AI Line Selector */}
          <button
            type="button"
            data-testid="ai-select-line-btn"
            disabled={!renderedPage || isAiSelecting}
            onClick={() => {
              setIsAiSelectOpen((o) => {
                const next = !o;
                if (!next) {
                  setIsAiTapMode(false);
                  setIsAiTraceMode(false);
                }
                return next;
              });
            }}
            className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex ${
              isAiSelectOpen
                ? 'border-[#A78BFA] bg-[#A78BFA]/20 text-[#A78BFA]'
                : 'border-[#A78BFA]/50 bg-[#A78BFA]/10 text-[#A78BFA] hover:bg-[#A78BFA]/20'
            } disabled:opacity-40`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.aiSelectLineBtn}</span>
          </button>

          {/* Desktop AI Scan */}
          <button
            type="button"
            disabled={!renderedPage || isAiScanning}
            onClick={handleRunAiScan}
            className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex ${
              isAiPanelOpen
                ? 'border-[#A78BFA] bg-[#A78BFA]/15 text-[#A78BFA]'
                : 'border-[#A78BFA]/50 bg-[#A78BFA]/10 text-[#A78BFA] hover:bg-[#A78BFA]/20'
            } disabled:opacity-40`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isAiScanning ? t.aiScanning : t.aiScanBtn}</span>
          </button>

          {/* DWG Revision Comparison Trigger */}
          {project.sourceType === 'DWG' && activeDwgScene && (
            <>
              <button
                type="button"
                disabled={isDiffLoading}
                onClick={() => diffInputRef.current?.click()}
                title={t.compareRevisionBtn}
                className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex ${
                  diffRevisionDoc
                    ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]'
                    : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9] hover:border-[#00E5FF]/60'
                } disabled:opacity-50`}
              >
                <GitCompareArrows className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline">
                  {isDiffLoading ? t.diffLoading : t.compareRevisionBtn}
                </span>
              </button>
              <input
                ref={diffInputRef}
                type="file"
                accept=".dwg,.dxf"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setIsDiffLoading(true);
                  try {
                    const buf = await file.arrayBuffer();
                    const revScene = await parseDwgBufferFast(buf, file.name);
                    setDiffRevisionDoc({ filename: file.name, rootScene: revScene });
                    setDiffViewMode('OVERLAY');
                    subscribeDwgHydration(revScene, undefined, (hydrated) => {
                      setDiffRevisionDoc((curr) =>
                        curr && curr.filename === file.name
                          ? { filename: file.name, rootScene: hydrated }
                          : curr
                      );
                    });
                  } catch {
                    showToast(t.diffError);
                  } finally {
                    setIsDiffLoading(false);
                  }
                }}
                className="hidden"
              />
            </>
          )}

          {/* HVAC Duct Order & Buy-Lengths Toggle */}
          {renderedPage && (renderedPage.vectorSegments.length > 0 || dwgLayers.length > 0) && (
            <button
              type="button"
              data-testid="duct-order-btn"
              onClick={() => {
                setIsDuctOrderOpen((o) => {
                  const next = !o;
                  if (next) {
                    setIsLayersOpen(false);
                    setIsQuantitiesOpen(false);
                  }
                  return next;
                });
              }}
              aria-label={t.ductOrderBtn}
              aria-expanded={isDuctOrderOpen}
              className={`flex min-h-[42px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs ${
                isDuctOrderOpen
                  ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#F59E0B]'
                  : 'border-[#F59E0B]/45 bg-[#1B2430] text-[#F59E0B] hover:border-[#F59E0B] hover:bg-[#F59E0B]/10'
              }`}
            >
              <Wind className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sm:hidden">{language === 'ar' ? 'دكت' : 'Duct'}</span>
              <span className="hidden sm:inline">{t.ductOrderBtn}</span>
            </button>
          )}

          {/* DWG Layers Toggle (both Mobile & Desktop when DWG has layers) */}
          {dwgLayers.length > 0 && (
            <button
              type="button"
              data-testid="layers-toggle-btn"
              onClick={() => {
                setIsLayersOpen((o) => {
                  const next = !o;
                  if (next) {
                    setIsDuctOrderOpen(false);
                    if (viewportSize.width < 640) setIsQuantitiesOpen(false);
                  }
                  return next;
                });
              }}
              aria-label={t.layersBtn}
              aria-expanded={isLayersOpen}
              className={`flex min-h-[42px] items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:gap-1.5 sm:px-2.5 sm:py-1.5 ${
                isLayersOpen
                  ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                  : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9] hover:border-[#00E5FF]/60'
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">{t.layersBtn}</span>
              <span className="font-mono-tabular text-[10px] text-[#94A3B8] sm:hidden">
                {visibleLayersCount}
              </span>
              <span className="font-mono-tabular hidden text-[11px] text-[#94A3B8] sm:inline">
                ({visibleLayersCount}/{dwgLayers.length})
              </span>
            </button>
          )}

          {/* Quantities Toggle (both Mobile & Desktop) */}
          <button
            type="button"
            onClick={() => {
              setIsQuantitiesOpen((o) => {
                const next = !o;
                if (next) {
                  setIsDuctOrderOpen(false);
                  if (viewportSize.width < 640) setIsLayersOpen(false);
                }
                return next;
              });
            }}
            aria-label={t.quantitiesBtn}
            aria-expanded={isQuantitiesOpen}
            className={`flex min-h-[42px] items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:gap-1.5 sm:px-2.5 sm:py-1.5 ${
              isQuantitiesOpen
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9] hover:border-[#00E5FF]/60'
            }`}
          >
            <TableProperties className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{t.quantitiesBtn}</span>
            <span className="font-mono-tabular text-[10px] text-[#94A3B8] sm:hidden">
              {currentPageMeasurements.length}
            </span>
            <span className="font-mono-tabular hidden text-[11px] text-[#94A3B8] sm:inline">
              ({currentPageMeasurements.length})
            </span>
          </button>

          {/* Desktop-only Unit, Undo/Redo, Commands, Language */}
          <select
            value={displayUnit}
            onChange={(e) => onChangeUnit(e.target.value as MeasurementUnit)}
            aria-label={t.defaultUnitLabel}
            className="font-mono-tabular hidden rounded-lg border border-[#243040] bg-[#0B0F14] px-2 py-1.5 text-xs font-medium text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:block"
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {t.units[u].short}
              </option>
            ))}
          </select>

          <div className="hidden items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 sm:flex">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title={t.undo}
              aria-label={t.undo}
              className="rounded-md p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title={t.redo}
              aria-label={t.redo}
              className="rounded-md p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            data-testid="workspace-settings-btn"
            onClick={() => {
              setIsZoomPresetsOpen(false);
              setIsDisplayMenuOpen((o) => !o);
            }}
            title={t.settingsPanelTitle}
            aria-label={t.settingsPanelTitle}
            aria-expanded={isDisplayMenuOpen}
            className={`hidden items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:flex ${
              isDisplayMenuOpen
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                : 'border-[#243040] bg-[#1B2430] text-[#CBD5E1] hover:border-[#00E5FF]/60 hover:text-[#F1F5F9]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">{t.settingsOpenBtnLabel}</span>
          </button>

          <button
            type="button"
            onClick={() => setIsCommandsOpen((o) => !o)}
            title={t.commandsBtn}
            aria-label={t.commandsBtn}
            aria-expanded={isCommandsOpen}
            className={`hidden items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:flex ${
              isCommandsOpen
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                : 'border-[#243040] bg-[#1B2430] text-[#94A3B8] hover:border-[#00E5FF]/60 hover:text-[#F1F5F9]'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">{t.commandsBtn}</span>
          </button>

          <button
            type="button"
            onClick={onToggleLanguage}
            aria-label={t.languageToggleLabel}
            className="hidden items-center gap-1 rounded-lg border border-[#243040] bg-[#1B2430] px-2.5 py-1.5 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#00E5FF] whitespace-nowrap sm:flex"
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.languageToggleLabel}</span>
          </button>

          {/* Export CTA */}
          <button
            type="button"
            onClick={() => setIsExportOpen(true)}
            aria-label={t.exportBtn}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#00E5FF] px-2 py-1 text-xs font-semibold text-[#0B0F14] transition-colors hover:bg-[#33ECFF] whitespace-nowrap sm:min-h-0 sm:min-w-0 sm:px-3 sm:py-1.5"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t.exportBtn}</span>
          </button>

          {/* Mobile More Overflow Trigger */}
          <button
            type="button"
            onClick={() => setIsMobileMoreOpen((o) => !o)}
            aria-label={t.moreActions}
            aria-expanded={isMobileMoreOpen}
            className={`flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border transition-colors sm:hidden ${
              isMobileMoreOpen
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9]'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mobile Overflow More Menu Popover */}
        {isMobileMoreOpen && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-full inset-x-2 z-50 mt-1.5 mx-auto max-w-sm space-y-3 rounded-2xl border border-[#243040] bg-[#131A22] p-3.5 shadow-2xl sm:hidden"
          >
            <div className="flex items-center justify-between border-b border-[#243040] pb-2">
              <span className="truncate text-xs font-semibold text-[#F1F5F9]">{project.title}</span>
              <button
                type="button"
                onClick={() => setIsMobileMoreOpen(false)}
                aria-label={t.cancel}
                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {effectivePageCount > 1 && (
              <div className="space-y-1.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-1.5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={currentPageIndex === 0}
                    onClick={() => setCurrentPageIndex((p) => Math.max(0, p - 1))}
                    className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1B2430] disabled:opacity-30"
                    aria-label="Previous page"
                  >
                    {isRtl ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileMoreOpen(false);
                      setIsPageNavOpen(true);
                    }}
                    aria-label={t.pagesNavigatorTitle}
                    className="font-mono-tabular flex min-h-[38px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-[#F1F5F9] hover:bg-[#1B2430] hover:text-[#00E5FF]"
                  >
                    <Layers className="h-3.5 w-3.5 text-[#00E5FF]" aria-hidden="true" />
                    <span>
                      {dwgLayouts[currentPageIndex]?.name ||
                        t.pageCounter(currentPageIndex + 1, effectivePageCount)}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={currentPageIndex >= effectivePageCount - 1}
                    onClick={() =>
                      setCurrentPageIndex((p) => Math.min(effectivePageCount - 1, p + 1))
                    }
                    className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1B2430] disabled:opacity-30"
                    aria-label="Next page"
                  >
                    {isRtl ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                </div>
                {project.sourceType === 'DWG' && dwgLayouts.length > 1 && (
                  <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
                    {dwgLayouts.map((layout) => {
                      const active = layout.index === currentPageIndex;
                      return (
                        <button
                          key={layout.index}
                          type="button"
                          onClick={() => {
                            setCurrentPageIndex(layout.index);
                            setIsMobileMoreOpen(false);
                          }}
                          className={`min-h-[32px] rounded-md px-2 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {layout.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!renderedPage || isAiSelecting}
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  setIsAiSelectOpen(true);
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#A78BFA]/50 bg-[#A78BFA]/15 px-2.5 text-xs font-semibold text-[#A78BFA] disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.aiSelectLineBtn}</span>
              </button>

              <button
                type="button"
                disabled={!renderedPage || isAiScanning}
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  handleRunAiScan();
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#A78BFA]/50 bg-[#A78BFA]/10 px-2.5 text-xs font-semibold text-[#A78BFA] disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isAiScanning ? t.aiScanning : t.aiScanBtn}</span>
              </button>

              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 text-xs font-medium text-[#F1F5F9] disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.undo}</span>
              </button>

              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 text-xs font-medium text-[#F1F5F9] disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.redo}</span>
              </button>

              <button
                type="button"
                data-testid="mobile-workspace-settings-btn"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  setIsDisplayMenuOpen(true);
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-2.5 text-xs font-semibold text-[#00E5FF]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.settingsOpenBtnLabel}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  onToggleLanguage();
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#1B2430] px-2.5 text-xs font-semibold text-[#F1F5F9]"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.languageToggleLabel}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  setIsCommandsOpen(true);
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#1B2430] px-2.5 text-xs font-medium text-[#94A3B8]"
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.commandsBtn}</span>
              </button>

              {project.sourceType === 'DWG' && activeDwgScene && (
                <button
                  type="button"
                  disabled={isDiffLoading}
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    diffInputRef.current?.click();
                  }}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${
                    diffRevisionDoc
                      ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]'
                      : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9]'
                  } disabled:opacity-45`}
                >
                  <GitCompareArrows className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t.compareRevisionBtn}</span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="mobile-unit-select" className="text-xs text-[#94A3B8]">
                {t.defaultUnitLabel}
              </label>
              <select
                id="mobile-unit-select"
                value={displayUnit}
                onChange={(e) => onChangeUnit(e.target.value as MeasurementUnit)}
                className="font-mono-tabular min-h-[40px] rounded-lg border border-[#243040] bg-[#0B0F14] px-3 text-xs font-medium text-[#F1F5F9]"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {t.units[u].name}
                  </option>
                ))}
              </select>
            </div>

            {renderedPage?.pdfPointsWidth && !currentCalibration && (
              <select
                value=""
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  if (val > 0) {
                    handleApplyPdfRatio(val);
                    setIsMobileMoreOpen(false);
                  }
                }}
                aria-label={t.pdfRatioPlaceholder}
                className="font-mono-tabular min-h-[40px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] px-3 text-xs font-medium text-[#CBD5E1]"
              >
                <option value="" disabled>
                  {t.pdfRatioPlaceholder}
                </option>
                {PDF_SCALE_RATIOS.map((r) => (
                  <option key={r} value={r}>
                    1:{r}
                  </option>
                ))}
              </select>
            )}

            {currentCalibration && (
              <div className="flex flex-wrap items-center gap-2 border-t border-[#243040] pt-2">
                {project.pageCount > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      handleCopyScaleToAllPages();
                      setIsMobileMoreOpen(false);
                    }}
                    className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-lg border border-[#FFB300]/40 bg-[#FFB300]/10 px-2 text-xs font-medium text-[#FFB300] whitespace-nowrap"
                  >
                    <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t.copyScaleToAll}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    handleClearCalibration(applyScaleToAllPages);
                    setIsMobileMoreOpen(false);
                  }}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-2 text-xs font-semibold text-[#FB7185] whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.cancelScale}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Mobile / Tablet DWG Model & Layout Switcher Strip */}
      {project.sourceType === 'DWG' && dwgLayouts.length > 1 && (
        <div
          data-testid="mobile-dwg-layout-bar"
          role="tablist"
          aria-label={t.layoutsTabHint}
          className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#243040] bg-[#0B0F14] px-2.5 py-1 lg:hidden"
        >
          {dwgLayouts.map((layout) => {
            const active = layout.index === currentPageIndex;
            return (
              <button
                key={`m-${layout.index}`}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setCurrentPageIndex(layout.index)}
                className={`min-h-[30px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1B2430] font-semibold text-[#00E5FF] ring-1 ring-[#00E5FF]/40'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {layout.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={viewportRef}
          data-testid="blueprint-viewport"
          data-source-type={project.sourceType}
          data-page-index={currentPageIndex}
          data-zoom-percent={zoomPercent}
          data-cad-ready={renderedPage?.cadReady ? 'true' : 'false'}
          data-vector-count={renderedPage?.vectorSegments.length ?? 0}
          data-snap-kind={snapInfo?.kind ?? ''}
          data-common-angle-deg={
            snapInfo?.kind === 'COMMON_ANGLE' && snapInfo.commonAngleDeg !== undefined
              ? formatVisualPolarAngleDeg(snapInfo.commonAngleDeg)
              : ''
          }
          data-geometry-snap={geometrySnapEnabled ? 'true' : 'false'}
          data-hd-tile={visibleHdTiles.length > 0 ? 'active' : 'idle'}
          data-hd-tile-count={visibleHdTiles.length}
          data-dark-blueprint={cadDarkMode ? 'true' : 'false'}
          data-webgl-aa={
            isWebGLCadActive && webglCtrlRef.current?.isInstancedAAActive() ? 'instanced' : 'basic'
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerCancel}
          onContextMenu={handleContextMenu}
          onPointerLeave={() => {
            clearTouchHoldTimer();
            if (hoverRafRef.current !== null) {
              cancelAnimationFrame(hoverRafRef.current);
              hoverRafRef.current = null;
            }
            latestHoverProbeRef.current = null;
            setTouchAimState(null);
            setHoverNorm(null);
            setSnapInfo(null);
            setHoveredSegment(null);
            setHoveredShape(null);
            setHoveredGiantDuct(null);
            setHoveredCenterline(null);
            setHoveredDuctGuide(null);
            setHoveredCadArc(null);
            setHoveredSmartSymbol(null);
            setCanvasHoveredMeasurementId(null);
            setIsPointerDownOnCanvas(false);
            isPanningGestureRef.current = false;
            setIsPanningGesture(false);
            isGesturingFastRef.current = false;
            setIsGesturingFast(false);
          }}
          className={`cad-grid-bg no-select relative flex-1 touch-none overflow-hidden ${
            isPanningGesture
              ? 'cursor-grabbing'
              : isLayerPickerActive ||
                  isAiTapMode ||
                  isAiTraceMode ||
                  isDuctBoxScanMode ||
                  Boolean(ductLeaderPickTarget) ||
                  activeTool !== 'PAN'
                ? 'cursor-crosshair'
                : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          {isLoadingDoc ? (
            <div className="flex h-full items-center justify-center p-4 sm:p-6">
              <div className="w-full max-w-md">
                <EngineProgressCard
                  language={language}
                  progress={docLoadProgress}
                  fallbackText={project.sourceType === 'DWG' ? t.loadingCadFile : t.loadingFile}
                  testId="workspace-loading-card"
                  percentTestId="workspace-loading-percent"
                />
              </div>
            </div>
          ) : docError ? (
            <div className="flex h-full items-center justify-center p-6 text-center text-sm text-[#FB7185]">
              {docError}
            </div>
          ) : renderedPage ? (
            <CanvasViewportStage
              projectTitle={project.title}
              sourceType={project.sourceType}
              renderedPage={renderedPage}
              isWebGLCadActive={isWebGLCadActive}
              cadDarkMode={cadDarkMode}
              visibleHdTiles={visibleHdTiles}
              activeSpotlightLayerIndex={activeSpotlightLayerIndex}
              zoom={zoom}
              pan={pan}
              baseTransformRef={baseTransformRef}
              stageTransformRef={stageTransformRef}
              baseCanvasRef={baseCanvasRef}
              webglCanvasRef={webglCanvasRef}
              cadTextCanvasRef={cadTextCanvasRef}
              layerSpotlightCanvasRef={layerSpotlightCanvasRef}
              webglCtrlRef={webglCtrlRef}
              liveTransformRef={liveTransformRef}
              hdTileWrapperRefs={hdTileWrapperRefs}
            >
                {/* Hybrid Local + AI Preview Overlay */}
                {isAiPanelOpen && (
                  <g opacity={0.85}>
                    {localPdfMatches.map((m, idx) => (
                      <line
                        key={`loc-pv-${idx}`}
                        x1={m.p1.x * renderedPage.width}
                        y1={m.p1.y * renderedPage.height}
                        x2={m.p2.x * renderedPage.width}
                        y2={m.p2.y * renderedPage.height}
                        stroke="#00E5FF"
                        strokeWidth={2.2 * inv}
                        strokeDasharray={`${5 * inv} ${4 * inv}`}
                      />
                    ))}
                    {aiAnalysis?.suggestedScales.map((s, idx) => (
                      <line
                        key={`ai-s-${idx}`}
                        x1={s.p1.x * renderedPage.width}
                        y1={s.p1.y * renderedPage.height}
                        x2={s.p2.x * renderedPage.width}
                        y2={s.p2.y * renderedPage.height}
                        stroke="#A78BFA"
                        strokeWidth={2.5 * inv}
                        strokeDasharray={`${6 * inv} ${4 * inv}`}
                      />
                    ))}
                  </g>
                )}

                {/* AI-Selected Line / Trace Path Preview & Inspected Target Overlay */}
                {aiSelectResult && aiSelectResult.points.length >= 2 && (() => {
                  const W = renderedPage.width;
                  const H = renderedPage.height;
                  const ptsStr = aiSelectResult.points
                    .map((p) => `${p.x * W},${p.y * H}`)
                    .join(' ');
                  const strokeCol = aiSelectResult.isTraceResult ? '#34D399' : '#A78BFA';
                  return (
                    <g data-testid="ai-selected-geometry-overlay" className="pointer-events-none">
                      {aiSelectResult.closed ? (
                        <polygon
                          points={ptsStr}
                          fill={strokeCol}
                          fillOpacity={0.16}
                          stroke={strokeCol}
                          strokeWidth={4 * inv}
                          strokeLinejoin="round"
                        />
                      ) : (
                        <polyline
                          points={ptsStr}
                          fill="none"
                          stroke={strokeCol}
                          strokeWidth={4 * inv}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                      {aiSelectResult.bridgedGaps?.map((gap, gi) => (
                        <g key={`ai-gap-${gi}`} data-testid={`traced-gap-${gi}`}>
                          <line
                            x1={gap.p1.x * W}
                            y1={gap.p1.y * H}
                            x2={gap.p2.x * W}
                            y2={gap.p2.y * H}
                            stroke="#F59E0B"
                            strokeWidth={3.2 * inv}
                            strokeDasharray={`${5 * inv} ${4 * inv}`}
                            strokeLinecap="round"
                          />
                          <circle
                            cx={gap.p1.x * W}
                            cy={gap.p1.y * H}
                            r={3.5 * inv}
                            fill="#0B0F14"
                            stroke="#F59E0B"
                            strokeWidth={1.6 * inv}
                          />
                          <circle
                            cx={gap.p2.x * W}
                            cy={gap.p2.y * H}
                            r={3.5 * inv}
                            fill="#0B0F14"
                            stroke="#F59E0B"
                            strokeWidth={1.6 * inv}
                          />
                        </g>
                      ))}
                      {aiSelectResult.points.map((p, idx) => (
                        <circle
                          key={`ai-pt-${idx}`}
                          cx={p.x * W}
                          cy={p.y * H}
                          r={4.2 * inv}
                          fill={strokeCol}
                          stroke="#0B0F14"
                          strokeWidth={1.3 * inv}
                        />
                      ))}
                    </g>
                  );
                })()}

                {isAiSelectOpen && aiScannedShapes.length > 0 && (
                  <g data-testid="ai-recognized-shapes-overlay" className="pointer-events-none">
                    {aiScannedShapes.map((shape) => {
                      if (shape.points.length < 2) return null;
                      const W = renderedPage.width;
                      const H = renderedPage.height;
                      const ptsStr = shape.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                      const col =
                        shape.category === 'DUCT'
                          ? '#F59E0B'
                          : shape.closed
                            ? '#34D399'
                            : '#38BDF8';
                      return (
                        <g key={shape.id}>
                          {shape.closed ? (
                            <polygon
                              points={ptsStr}
                              fill={col}
                              fillOpacity={0.14}
                              stroke={col}
                              strokeWidth={2.8 * inv}
                              strokeLinejoin="round"
                            />
                          ) : (
                            <polyline
                              points={ptsStr}
                              fill="none"
                              stroke={col}
                              strokeWidth={3.2 * inv}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                          {renderCalloutSvgPrimitive(
                            inv,
                            shape.points[0].x * W,
                            shape.points[0].y * H - 14 * inv,
                            [shape.label],
                            col,
                            false,
                            0.85
                          )}
                        </g>
                      );
                    })}
                  </g>
                )}

                {/* Active Confirmed Scale Reference Line & Pending Quick Scale Line */}
                <CalibrationSvgOverlay
                  pageWidth={renderedPage.width}
                  pageHeight={renderedPage.height}
                  inv={inv}
                  currentCalibration={currentCalibration}
                  isScaleSelected={isScaleSelected}
                  pendingQuickScale={pendingQuickScale}
                  t={t}
                />

                {/* Committed Measurements, Non-Duct Live Drafts, Inspected Vector Shape, Centerline & Hover Highlights */}
                <MeasureSavedAndHoverOverlay
                  renderedPage={renderedPage}
                  inv={inv}
                  language={language}
                  displayUnit={displayUnit}
                  ductDimUnit={ductDimUnit}
                  activeTool={activeTool}
                  preferredStrokeColor={preferredStrokeColor}
                  viewportWidth={viewportSize.width}
                  currentCalibration={currentCalibration}
                  currentPageMeasurements={currentPageMeasurements}
                  bulkLabelPlan={bulkLabelPlan}
                  selectedId={selectedId}
                  activeHoveredMeasurementId={activeHoveredMeasurementId}
                  focusedVertex={focusedVertex}
                  editingDuctMeasurementId={editingDuctMeasurementId}
                  editingLiveDuctMeta={editingLiveDuctMeta}
                  focusedDuctSegmentIndex={focusedDuctSegmentIndex}
                  showSegmentLengths={showSegmentLengths}
                  minClearanceMm={minClearanceMm}
                  inspectedTarget={inspectedTarget}
                  highlightedEdgeIndex={highlightedEdgeIndex}
                  draftPoints={draftPoints}
                  activeTargetNorm={activeTargetNorm}
                  activeRawAimNorm={activeRawAimNorm}
                  isCrosshairActive={isCrosshairActive}
                  isDesktopMouseAiming={isDesktopMouseAiming}
                  isTouchPressAiming={isTouchPressAiming}
                  isDraggingAnyHandle={isDraggingAnyHandle}
                  isPanningGesture={isPanningGesture}
                  pendingQuickScale={Boolean(pendingQuickScale)}
                  geometrySnapEnabled={geometrySnapEnabled}
                  hoverMeasureEnabled={hoverMeasureEnabled}
                  hoveredCenterline={hoveredCenterline}
                  crosshairCenterlineHit={crosshairResolved.centerlineHit}
                  hoveredShape={hoveredShape}
                  crosshairShapeHit={crosshairResolved.shapeHit}
                  hoveredSegment={hoveredSegment}
                  crosshairSegmentHit={crosshairResolved.segmentHit}
                  loupeSnapInfo={loupeSnapInfo}
                  getLayerLabel={getLayerLabel}
                  formatWidthNormText={formatWidthNormText}
                />

                {/* Live Smart Duct Corridor & CAD Arc Draft Overlay */}
                {activeTool === 'DUCT' &&
                  (draftPoints.length >= 2 ||
                    ((draftPoints.length > 0 || ductDrawMode === 'P2P') &&
                      Boolean(activeTargetNorm))) && (
                    <DuctDraftOverlayLayer
                      renderedPage={renderedPage}
                      inv={inv}
                      language={language}
                      displayUnit={displayUnit}
                      ductDimUnit={ductDimUnit}
                      currentCalibration={currentCalibration}
                      draftPoints={draftPoints}
                      activeTargetNorm={activeTargetNorm}
                      isCrosshairActive={isCrosshairActive}
                      ductDrawMode={ductDrawMode}
                      ductPlacementMode={ductPlacementMode}
                      ductSnapMode={ductSnapMode}
                      pendingArcApex={pendingArcApex}
                      draftSegmentCurves={draftSegmentCurves}
                      activeDuctSegments={activeDuctSegments}
                      ductDraftSegments={ductDraftSegments}
                      ductDraftMeta={ductDraftMeta}
                      reducerEndMeta={reducerEndMeta}
                      activeDuctZone={activeDuctZone}
                      smartDuctAnalysis={smartDuctAnalysis}
                      mergedDuctEvents={mergedDuctEvents}
                      focusedVertex={focusedVertex}
                      focusedDuctSegmentIndex={focusedDuctSegmentIndex}
                      editingDuctMeasurement={editingDuctMeasurement}
                      ductLeaderPickTargetActive={Boolean(ductLeaderPickTarget)}
                      hoveredCadArc={hoveredCadArc}
                      crosshairArcElbowHit={crosshairResolved.arcElbowHit}
                      hoveredCadElbow={hoveredCadElbow}
                      activeDuctSmartGuide={activeDuctSmartGuide}
                      activeStopBadgeText={activeUpcomingStopLabel}
                      focusDuctSegmentForQuickEdit={focusDuctSegmentForQuickEdit}
                    />
                  )}

                <DuctLeaderTetherAndMarqueeLayer
                  renderedPage={renderedPage}
                  inv={inv}
                  language={language}
                  tetherLink={liveDuctLineInfo?.leaderTagLink ?? activeLeaderTether}
                  ductBoxMarqueeRect={ductBoxMarqueeRect}
                  ductLeaderPickTargetActive={Boolean(ductLeaderPickTarget)}
                  tagReadMarqueeRect={tagReadMarqueeRect}
                  activeTargetNorm={activeTargetNorm}
                />

                {highlightedFittingGroup && highlightedFittingGroup.items.length > 0 && (
                  <DuctFittingsOverlayLayer
                    renderedPage={renderedPage}
                    inv={inv}
                    highlightedFittingGroup={highlightedFittingGroup}
                    focusedFittingTarget={focusedFittingTarget}
                    isMobileProfile={adaptiveProfile.isMobileProfile}
                    isFastPanOrZoom={isPanningGesture || isGesturingFast}
                  />
                )}


                {/* Prominent Viewport CAD Elbow Highlight Overlay (Arc + 30°/40°/45°/60°/90° Mitered Elbows) */}
                {activeTool === 'DUCT' &&
                  !isPanningGesture &&
                  !isGesturingFast &&
                  !pendingQuickScale &&
                  viewportCadElbows.length > 0 && (
                    <DuctViewportCadElbowsLayer
                      renderedPage={renderedPage}
                      inv={inv}
                      viewportWidth={viewportSize.width}
                      viewportCadElbows={viewportCadElbows}
                      hoveredCadElbow={hoveredCadElbow}
                      hoveredCadArc={hoveredCadArc}
                    />
                  )}

                {/* Live Smart Viewport Duct Shape & HVAC Symbol Overlay */}
                {activeTool === 'DUCT' &&
                  !isPanningGesture &&
                  !isGesturingFast &&
                  !pendingQuickScale &&
                  (mergedSmartViewport.ductLines.length > 0 ||
                    mergedSmartViewport.symbols.length > 0) && (
                    <DuctSmartViewportLayer
                      renderedPage={renderedPage}
                      inv={inv}
                      language={language}
                      viewportWidth={viewportSize.width}
                      mergedSmartViewport={mergedSmartViewport}
                      smartOverlayFilters={smartOverlayFilters}
                      hoveredSmartSymbol={hoveredSmartSymbol}
                    />
                  )}

                {/* Live Giant Duct Line Trace Highlight (in DUCT mode on pointer hover or crosshair aim) */}
                {activeTool === 'DUCT' &&
                  draftPoints.length === 0 &&
                  !isDraggingAnyHandle &&
                  !pendingQuickScale &&
                  !isPanningGesture &&
                  (hoveredGiantDuct ?? crosshairResolved.giantDuctHit) && (
                    <DuctGiantTraceHoverLayer
                      renderedPage={renderedPage}
                      inv={inv}
                      language={language}
                      displayUnit={displayUnit}
                      currentCalibration={currentCalibration}
                      activeTrace={(hoveredGiantDuct ?? crosshairResolved.giantDuctHit)!}
                      getLayerLabel={getLayerLabel}
                    />
                  )}

                {/* Live Smart Clearance & Wall-to-Duct Laser Preview */}
                {activeTool === 'CLEARANCE' &&
                  !isPanningGesture &&
                  !isDraggingAnyHandle &&
                  !pendingQuickScale && (
                    <ClearanceSvgOverlay
                      probe={activeClearanceProbe}
                      lockedSource={lockedClearanceSource}
                      pageWidthPx={renderedPage.width}
                      pageHeightPx={renderedPage.height}
                      inv={inv}
                      minClearanceMm={minClearanceMm}
                      language={language}
                    />
                  )}

                {/* Live Magnetic Snap Visual Highlight (on active cursor, touch press-drag aim, or dragged handle) */}
                <SnapGlyphSvgOverlay
                  loupeSnapInfo={loupeSnapInfo}
                  isCrosshairActive={isCrosshairActive}
                  isDraggingAnyHandle={isDraggingAnyHandle}
                  isTouchPressAiming={isTouchPressAiming}
                  activeRawAimNorm={activeRawAimNorm}
                  activeTargetNorm={activeTargetNorm}
                  pageWidth={renderedPage.width}
                  pageHeight={renderedPage.height}
                  inv={inv}
                />

                {/* Animated Target Beacon when Jumping from Quantities Table */}
                {jumpBeacon && jumpBeacon.pageIndex === currentPageIndex && (
                  <g
                    key={`jb-${jumpBeacon.nonce}`}
                    data-testid="canvas-jump-beacon"
                    className="pointer-events-none"
                  >
                    {jumpBeacon.points.length >= 2 && (
                      <polyline
                        points={jumpBeacon.points
                          .map((p) => `${p.x * renderedPage.width},${p.y * renderedPage.height}`)
                          .join(' ')}
                        fill="none"
                        stroke="#00E5FF"
                        strokeWidth={9 * inv}
                        strokeOpacity={0.42}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}
                    <circle
                      cx={jumpBeacon.centerXNorm * renderedPage.width}
                      cy={jumpBeacon.centerYNorm * renderedPage.height}
                      r={18 * inv}
                      fill="#00E5FF"
                      fillOpacity={0.16}
                      stroke="#00E5FF"
                      strokeWidth={2 * inv}
                      className="animate-ping"
                      style={{
                        transformOrigin: `${jumpBeacon.centerXNorm * renderedPage.width}px ${jumpBeacon.centerYNorm * renderedPage.height}px`,
                      }}
                    />
                    <circle
                      cx={jumpBeacon.centerXNorm * renderedPage.width}
                      cy={jumpBeacon.centerYNorm * renderedPage.height}
                      r={11 * inv}
                      fill="none"
                      stroke="#F59E0B"
                      strokeWidth={2.2 * inv}
                    />
                  </g>
                )}
              </CanvasViewportStage>
          ) : null}

          {/* Live Floating Duct Line Info Readout + 1-Click Hover Actions */}
          {activeTool === 'DUCT' &&
            (liveDuctLineInfo || hoveredSmartSymbol) &&
            !isPanningGesture &&
            !isDraggingAnyHandle &&
            !pendingQuickScale && (
              <DuctFloatingLineInfoReadout
                language={language}
                hoverScreen={hoverScreen}
                viewportSize={viewportSize}
                isTouchPressAiming={isTouchPressAiming}
                liveDuctLineInfo={liveDuctLineInfo}
                hoveredSmartSymbol={hoveredSmartSymbol}
                hoveredGiantDuct={hoveredGiantDuct}
                draftPointsLength={draftPoints.length}
                activeDuctPointsLength={activeDuctPoints.length}
                ductPlacementMode={ductPlacementMode}
                draftSegmentCurves={draftSegmentCurves}
                mergedSmartViewport={mergedSmartViewport}
                onCountMatchingSmartSymbol={handleCountMatchingSmartSymbol}
                onAttachSymbolOrNearbyToRun={handleAttachSymbolOrNearbyToRun}
                onCommitTracedGiantDuct={commitTracedGiantDuct}
                onTraceFullLineWithBranches={handleTraceFullLineWithBranches}
              />
            )}

          {/* Fixed Center Precision Crosshair Reticle (hidden when desktop mouse directly aims cursor or touch press-drag loupe is active) */}
          {isCrosshairActive && !isDesktopMouseAiming && !isTouchPressAiming && (
            <div
              className="pointer-events-none absolute left-1/2 top-1/2 z-20 -translate-x-1/2 -translate-y-1/2"
              aria-hidden="true"
            >
              <svg width="56" height="56" viewBox="0 0 56 56" className="overflow-visible">
                {/* Dark backing shadow lines for contrast over white/dark drawings */}
                <g stroke="#0B0F14" strokeOpacity={0.75} strokeWidth="3.5" strokeLinecap="round">
                  <line x1="28" y1="2" x2="28" y2="19" />
                  <line x1="28" y1="37" x2="28" y2="54" />
                  <line x1="2" y1="28" x2="19" y2="28" />
                  <line x1="37" y1="28" x2="54" y2="28" />
                  <circle cx="28" cy="28" r="9" fill="none" />
                </g>
                {/* Crisp active reticle */}
                <g
                  stroke={crosshairResolved.snap ? '#34D399' : TOOL_COLORS[activeTool]}
                  strokeWidth="1.8"
                  strokeLinecap="round"
                >
                  <line x1="28" y1="2" x2="28" y2="19" />
                  <line x1="28" y1="37" x2="28" y2="54" />
                  <line x1="2" y1="28" x2="19" y2="28" />
                  <line x1="37" y1="28" x2="54" y2="28" />
                  <circle cx="28" cy="28" r="9" fill="none" />
                </g>
                <circle
                  cx="28"
                  cy="28"
                  r="2"
                  fill={crosshairResolved.snap ? '#34D399' : TOOL_COLORS[activeTool]}
                />
              </svg>
            </div>
          )}

          {/* Top HUD Row moved into shared flex container below so mobile hints and zoom controls never overlap */}

          {/* Floating Quick Action Dock (+ Add Point / Pick Line / Nudge / Finish / Undo / Delete) */}
          {isCrosshairActive &&
            (!selectedMeasurement || draftPoints.length > 0) &&
            (!isDesktopMouseAiming ||
              draftPoints.length > 0 ||
              (activeTool === 'DUCT' &&
                ductDrawMode === 'P2P' &&
                Boolean(activeDuctSmartGuide))) && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="no-scrollbar absolute bottom-3 left-1/2 z-30 flex max-w-[96vw] -translate-x-1/2 items-center gap-1.5 overflow-x-auto rounded-2xl border border-[#243040] bg-[#131A22]/96 px-2 py-1.5 shadow-2xl sm:backdrop-blur-sm sm:bottom-4 sm:px-2.5 sm:py-2"
            >
              {!isDesktopMouseAiming && (
                <button
                  type="button"
                  onClick={handleCommitCrosshairPoint}
                  style={{ backgroundColor: TOOL_COLORS[activeTool] }}
                  className="flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold text-[#0B0F14] transition-transform active:scale-95 whitespace-nowrap shrink-0 sm:px-4"
                >
                  <Plus className="h-4 w-4 stroke-[2.6]" aria-hidden="true" />
                  <span>
                    {activeTool === 'SCALE'
                      ? draftPoints.length === 0
                        ? t.plusSetScaleStart
                        : t.plusSetScaleEnd
                      : activeTool === 'DISTANCE'
                        ? draftPoints.length === 0
                          ? t.plusAddStart
                          : t.plusAddEnd
                        : activeTool === 'ANGLE'
                          ? draftPoints.length === 0
                            ? t.plusAddStart
                            : draftPoints.length === 1
                              ? t.plusAddVertex
                              : t.plusAddEnd
                          : activeTool === 'AREA'
                            ? `${t.plusAddVertex}${draftPoints.length > 0 ? ` (${draftPoints.length})` : ''}`
                                  : activeTool === 'CLEARANCE'
                                    ? clearanceLaserMode === 'PICK_SOURCE' && !lockedClearanceSource
                                      ? t.clearanceModePick
                                      : t.toolClearance
                                    : activeTool === 'DUCT'
                                      ? ductDrawMode === 'AUTO' &&
                                        draftPoints.length === 0 &&
                                        crosshairResolved.giantDuctHit
                                        ? t.plusCaptureDuct
                                        : `${t.plusAddVertex}${draftPoints.length > 0 ? ` (${draftPoints.length})` : ''}`
                                      : t.plusPlaceNote}
                  </span>
                </button>
              )}

              {draftPoints.length > 0 && activeTool !== 'DUCT' && (() => {
                const targetDraftIdx =
                  focusedVertex?.scope === 'DRAFT'
                    ? Math.min(draftPoints.length - 1, Math.max(0, focusedVertex.vertexIndex))
                    : draftPoints.length - 1;
                return (
                  <div
                    data-testid="draft-vertex-nudge-pad"
                    className="flex shrink-0 items-center gap-1 rounded-xl border border-[#243040] bg-[#0B0F14] px-1.5 py-1"
                  >
                    <span className="font-mono-tabular px-1 text-[10px] font-bold text-[#00E5FF]">
                      P{targetDraftIdx + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleNudgeVertex('DRAFT', targetDraftIdx, -draftNudgeStepPx, 0)}
                      aria-label={`${t.nudgeVertexTitle} left`}
                      className="flex min-h-[36px] min-w-[34px] items-center justify-center rounded-lg border border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNudgeVertex('DRAFT', targetDraftIdx, 0, -draftNudgeStepPx)}
                      aria-label={`${t.nudgeVertexTitle} up`}
                      className="flex min-h-[36px] min-w-[34px] items-center justify-center rounded-lg border border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNudgeVertex('DRAFT', targetDraftIdx, 0, draftNudgeStepPx)}
                      aria-label={`${t.nudgeVertexTitle} down`}
                      className="flex min-h-[36px] min-w-[34px] items-center justify-center rounded-lg border border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleNudgeVertex('DRAFT', targetDraftIdx, draftNudgeStepPx, 0)}
                      aria-label={`${t.nudgeVertexTitle} right`}
                      className="flex min-h-[36px] min-w-[34px] items-center justify-center rounded-lg border border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/50 hover:text-[#00E5FF]"
                    >
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDraftNudgeStepPx((s) => (s === 1 ? 5 : 1))}
                      className="font-mono-tabular min-h-[36px] rounded-lg border border-[#243040] bg-[#131A22] px-2 text-[10px] font-semibold text-[#94A3B8] hover:text-[#F1F5F9]"
                    >
                      {draftNudgeStepPx === 1 ? t.nudgeStepFine : t.nudgeStepCoarse}
                    </button>
                  </div>
                );
              })()}

              {activeTool === 'DUCT' &&
                ductDrawMode === 'P2P' &&
                activeDuctSmartGuide &&
                (draftPoints.length === 0 || Boolean(activeDuctSmartGuide.upcomingStop)) && (
                  <button
                    type="button"
                    data-testid="crosshair-snap-stop-btn"
                    onClick={handleSnapDuctToStopLine}
                    className="flex min-h-[44px] items-center gap-1 rounded-xl border border-[#38BDF8]/65 bg-[#38BDF8]/15 px-3 text-xs font-semibold text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/25 whitespace-nowrap shrink-0"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {draftPoints.length === 0
                        ? t.ductCaptureBoundedSegBtn
                        : t.ductSnapToStopBtn}
                    </span>
                  </button>
                )}

              {activeTool === 'DUCT' && draftPoints.length >= 2 && (
                <button
                  type="button"
                  data-testid="crosshair-reducer-continue-btn"
                  onClick={handleReducerContinueNewSize}
                  className="flex min-h-[44px] items-center gap-1 rounded-xl border border-[#38BDF8]/65 bg-[#38BDF8]/15 px-2.5 text-xs font-bold text-[#7DD3FC] transition-colors hover:bg-[#38BDF8]/25 whitespace-nowrap shrink-0"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.ductReducerNextSizeShort}</span>
                </button>
              )}

              {activeTool === 'DUCT' && draftPoints.length >= 2 && (
                <button
                  type="button"
                  data-testid="finish-duct-run-btn"
                  onClick={handleFinishSmartDuctRun}
                  className="flex min-h-[44px] items-center gap-1 rounded-xl bg-[#F59E0B] px-3 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] whitespace-nowrap shrink-0"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.finishDuctRun}</span>
                </button>
              )}

              {draftPoints.length === 0 &&
                crosshairResolved.shapeHit &&
                (activeTool === 'DISTANCE' ||
                  (activeTool === 'AREA' && crosshairResolved.shapeHit.shape.closed)) && (
                  <button
                    type="button"
                    data-testid="crosshair-capture-shape-btn"
                    onClick={handleQuickCaptureCrosshairShape}
                    className={`flex min-h-[44px] items-center gap-1 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      crosshairResolved.shapeHit.shape.closed
                        ? 'border-[#10B981]/60 bg-[#10B981]/15 text-[#10B981] hover:bg-[#10B981]/25'
                        : 'border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#38BDF8] hover:bg-[#38BDF8]/25'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {crosshairResolved.shapeHit.shape.closed
                        ? t.plusCapturePolygon
                        : t.plusCapturePolyline}
                    </span>
                  </button>
                )}

              {draftPoints.length === 0 &&
                !crosshairResolved.shapeHit &&
                crosshairResolved.segmentHit &&
                (activeTool === 'DISTANCE' || activeTool === 'SCALE') && (
                  <button
                    type="button"
                    onClick={handleQuickCaptureCrosshairLine}
                    className="flex min-h-[44px] items-center gap-1 rounded-xl border border-[#34D399]/60 bg-[#34D399]/15 px-3 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap shrink-0"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.plusCaptureLine}</span>
                  </button>
                )}

              {draftPoints.length === 0 &&
                (crosshairResolved.shapeHit || crosshairResolved.segmentHit) && (
                  <button
                    type="button"
                    data-testid="crosshair-inspect-shape-btn"
                    onClick={() => {
                      if (crosshairResolved.shapeHit) {
                        handleInspectShape(crosshairResolved.shapeHit.shape);
                      } else if (crosshairResolved.segmentHit) {
                        handleInspectSegment(crosshairResolved.segmentHit.segment);
                      }
                    }}
                    className="flex min-h-[44px] items-center gap-1 rounded-xl border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-3 text-xs font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 whitespace-nowrap shrink-0"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.shapeInfoBtn}</span>
                  </button>
                )}

              {activeTool === 'AREA' && draftPoints.length >= 3 && (
                <button
                  type="button"
                  onClick={() => commitArea(draftPoints)}
                  className="flex min-h-[44px] items-center gap-1 rounded-xl bg-[#34D399] px-3 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#6EE7B7] whitespace-nowrap shrink-0"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.finishArea}</span>
                </button>
              )}

              {activeTool === 'DISTANCE' && chainMode && draftPoints.length > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftPoints([])}
                  className="flex min-h-[44px] items-center gap-1 rounded-xl border border-[#00E5FF]/60 bg-[#00E5FF]/15 px-3 text-xs font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 whitespace-nowrap shrink-0"
                >
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.finishChain}</span>
                </button>
              )}

              <button
                type="button"
                disabled={draftPoints.length === 0 && undoStack.length === 0}
                onClick={handleQuickDockUndo}
                title={t.quickUndoBtn}
                aria-label={t.quickUndoBtn}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-[#243040] bg-[#1B2430] px-2.5 text-xs font-medium text-[#F1F5F9] transition-colors hover:border-[#00E5FF]/60 disabled:opacity-35 whitespace-nowrap shrink-0 sm:px-3"
              >
                <Undo2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">{t.quickUndoBtn}</span>
              </button>

              <button
                type="button"
                disabled={
                  draftPoints.length === 0 &&
                  !selectedId &&
                  !(activeTool === 'SCALE' && currentCalibration) &&
                  currentPageMeasurements.length === 0
                }
                onClick={handleQuickDockDeleteOrCancel}
                aria-label={draftPoints.length > 0 ? t.cancelDrawing : t.quickDeleteBtn}
                className="flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-xl border border-[#FB7185]/45 bg-[#FB7185]/12 px-2.5 text-xs font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/22 disabled:opacity-35 whitespace-nowrap shrink-0 sm:px-3"
              >
                {draftPoints.length > 0 ? (
                  <>
                    <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{t.cancelDrawing}</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{t.quickDeleteBtn}</span>
                  </>
                )}
              </button>
            </div>
          )}

          {/* Shared Top HUD Stack: Row 1 = Contextual Hint; Row 2 = Live Isolated Layer & Measurements HUD (Desktop Zoom sits at top-end, Mobile Zoom docks bottom-end) */}
          <div
            className={`pointer-events-none absolute inset-x-2 z-20 flex flex-col items-start gap-1.5 sm:inset-x-3 sm:top-3 sm:pe-[260px] ${
              activeTool === 'CLEARANCE'
                ? 'top-[64px] sm:top-3'
                : activeTool === 'DUCT' || editingDuctMeasurement !== null
                  ? 'top-[54px] sm:top-3'
                  : 'top-2'
            }`}
          >
            <div className="flex w-full flex-col-reverse items-stretch gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-2">
              {!isHintDismissed && activeTool !== 'CLEARANCE' && (
                <div
                  data-testid="top-contextual-hint"
                  className={`pointer-events-auto flex min-w-0 items-center justify-between gap-1.5 rounded-lg border border-[#243040] bg-[#131A22]/[0.96] px-2.5 py-1 text-[11px] text-[#94A3B8] sm:bg-[#131A22]/90 sm:backdrop-blur-sm sm:max-w-lg sm:px-3 sm:py-1.5 sm:text-xs ${
                    loupeDocked ? 'max-w-[calc(100%-114px)] sm:max-w-lg' : 'max-w-full sm:max-w-lg'
                  } ${
                    (activeTool === 'PAN' && !pendingQuickScale && !isSymbolMatchMode) ||
                    activeTool === 'DUCT' ||
                    isAiSelectOpen
                      ? 'hidden sm:flex'
                      : 'flex'
                  }`}
                >
                  <span className="hidden sm:inline">
                    {isSymbolMatchMode
                      ? t.ductSymbolMatchPrompt
                      : pendingQuickScale
                        ? t.hintScaleAdjust
                        : activeTool === 'PAN'
                          ? t.hintPan
                          : isDesktopMouseAiming
                            ? t.mouseDirectAimHint
                            : activeTool === 'SCALE'
                              ? t.hintScale
                              : activeTool === 'DISTANCE'
                                ? geometrySnapEnabled
                                  ? t.hintGeometrySnap
                                  : chainMode
                                    ? t.hintDistanceChain
                                    : t.hintDistance
                                : activeTool === 'ANGLE'
                                  ? t.hintAngle(draftPoints.length)
                                  : activeTool === 'AREA'
                                    ? t.hintArea(draftPoints.length)
                                    : activeTool === 'DUCT'
                                      ? ductDrawMode === 'P2P'
                                        ? `${t.ductSmartModeP2P} · ${t.ductVertexEventsTitle}`
                                        : geometrySnapEnabled
                                          ? t.hintGeometrySnap
                                          : t.hintDuctRun
                                      : t.hintNote}
                  </span>
                  <span className="truncate sm:hidden">
                    {isSymbolMatchMode
                      ? t.ductCountSimilarActive
                      : pendingQuickScale
                        ? t.hintMobileScale
                        : activeTool === 'PAN'
                          ? t.hintMobilePan
                          : activeTool === 'DUCT'
                            ? t.hintMobileDuctRun
                            : t.touchHoldAimHint}
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsHintDismissed(true)}
                    aria-label={t.cancel}
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#64748B] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:hidden"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>

          {renderedPage && activeTool === 'DUCT' && !pendingQuickScale && (
            <DuctSmartDetectStrip
              language={language}
              mergedSmartViewport={mergedSmartViewport}
              smartOverlayFilters={smartOverlayFilters}
              setSmartOverlayFilters={setSmartOverlayFilters}
              ductShapeManuallyLocked={ductShapeManuallyLocked}
              setDuctShapeManuallyLocked={setDuctShapeManuallyLocked}
              isSmartAiScanning={isSmartAiScanning}
              smartScanAiOverlay={smartScanAiOverlay}
              setSmartScanAiOverlay={setSmartScanAiOverlay}
              onCountMatchingSmartSymbol={handleCountMatchingSmartSymbol}
              onRunSmartAiViewportAssist={handleRunSmartAiViewportAssist}
            />
          )}

          {renderedPage && (isolatedLayerObj || pageMeasurementsTotals) && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className={`pointer-events-auto flex w-full flex-wrap items-center gap-1.5 ${
                activeTool === 'DUCT' || editingDuctMeasurement !== null
                  ? 'sm:ms-[388px] sm:w-auto sm:max-w-[calc(100%-396px)]'
                  : ''
              } ${
                loupeDocked ? 'max-w-[calc(100%-114px)] sm:max-w-full' : ''
              }`}
            >
              {isolatedLayerObj && (
                <div
                  data-testid="isolated-layer-hud"
                  className="flex max-w-full flex-wrap items-center gap-1.5 rounded-lg border border-[#00E5FF]/45 bg-[#131A22]/96 px-2.5 py-1 text-[11px] text-[#F1F5F9] shadow-lg sm:backdrop-blur-sm"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-sm border border-white/20"
                    style={{ backgroundColor: isolatedLayerObj.color }}
                  />
                  <span className="max-w-[140px] truncate font-semibold text-[#00E5FF] sm:max-w-[220px]">
                    {isolatedLayerObj.name}
                  </span>
                  {isolatedLayerSummary && isolatedLayerSummary.shapeCount > 0 && (
                    <span className="font-mono-tabular text-[#CBD5E1]" dir="ltr">
                      {t.layerShapesBadge(isolatedLayerSummary.shapeCount)}
                      {isolatedLayerSummary.totalLengthText ? ` · ${isolatedLayerSummary.totalLengthText}` : ''}
                    </span>
                  )}
                  <button
                    type="button"
                    data-testid="toggle-layer-highlight-btn"
                    aria-pressed={highlightLayerShapes}
                    onClick={() => onUpdatePreferences({ highlightLayerShapes: !highlightLayerShapes })}
                    className={`flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                      highlightLayerShapes
                        ? 'bg-[#00E5FF]/20 text-[#00E5FF]'
                        : 'bg-[#1B2430] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t.highlightLayerBtn}</span>
                  </button>
                  {isolatedLayerSummary && isolatedLayerSummary.shapeCount > 0 && (
                    <button
                      type="button"
                      data-testid="hud-takeoff-layer-btn"
                      onClick={() => handleTakeoffLayer(isolatedLayerObj.index)}
                      className="flex items-center gap-1 rounded bg-[#34D399]/18 px-1.5 py-0.5 text-[10px] font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/30"
                    >
                      <ListPlus className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{t.layerTakeoffAllBtn}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="hud-clear-isolate-btn"
                    onClick={handleShowAllLayers}
                    className="flex items-center gap-1 rounded bg-[#1B2430] px-1.5 py-0.5 text-[10px] font-medium text-[#CBD5E1] transition-colors hover:bg-[#243040] hover:text-[#F1F5F9]"
                  >
                    <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t.isolatedHudExit}</span>
                  </button>
                </div>
              )}

              {pageMeasurementsTotals && activeTool !== 'DUCT' && (
                <div
                  data-testid="canvas-measurements-hud"
                  className={`no-scrollbar max-w-full items-center gap-1.5 overflow-x-auto rounded-lg border border-[#243040] bg-[#131A22]/96 px-2.5 py-1 text-[11px] text-[#F1F5F9] shadow-lg sm:backdrop-blur-sm whitespace-nowrap ${
                    activeTool === 'CLEARANCE' ? 'hidden sm:flex' : 'flex'
                  }`}
                >
                  <button
                    type="button"
                    data-testid="hud-quantities-btn"
                    onClick={() => setIsQuantitiesOpen(true)}
                    className="flex items-center gap-1.5 rounded px-1 py-0.5 text-[#34D399] transition-colors hover:bg-[#1B2430] whitespace-nowrap shrink-0"
                  >
                    <TableProperties className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="font-semibold whitespace-nowrap">
                      {t.measurementsHudCount(pageMeasurementsTotals.count)}
                    </span>
                    {pageMeasurementsTotals.distanceCount > 0 && pageMeasurementsTotals.totalLengthText && (
                      <span
                        className="font-mono-tabular text-[#CBD5E1] whitespace-nowrap"
                        dir={language === 'ar' ? 'rtl' : 'ltr'}
                      >
                        · {pageMeasurementsTotals.totalLengthText}
                      </span>
                    )}
                    {pageMeasurementsTotals.areaCount > 0 && pageMeasurementsTotals.totalAreaText && (
                      <span
                        className="font-mono-tabular text-[#A78BFA] whitespace-nowrap"
                        dir={language === 'ar' ? 'rtl' : 'ltr'}
                      >
                        · {pageMeasurementsTotals.totalAreaText}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid="hud-labels-toggle-btn"
                    aria-pressed={showMeasurementLabels}
                    onClick={() => onUpdatePreferences({ showMeasurementLabels: !showMeasurementLabels })}
                    className={`flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                      showMeasurementLabels
                        ? 'bg-[#38BDF8]/18 text-[#38BDF8]'
                        : 'bg-[#1B2430] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Tag className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t.allLabelsBtn}</span>
                  </button>
                </div>
              )}
            </div>
          )}
          </div>

          {/* Accessible Zoom (- / % Presets / + / Fit View) + Reading/GPU Display Popover: Bottom-End on Mobile, Top-End on Desktop */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            data-testid="top-zoom-display-bar"
            className={`pointer-events-auto absolute end-2 z-25 flex max-w-[calc(100%-16px)] flex-col-reverse items-end gap-1.5 sm:top-3 sm:bottom-auto sm:end-3 sm:max-w-[calc(100%-396px)] sm:flex-col ${
              ductLeaderPickTarget && draftPoints.length > 0
                ? 'bottom-[126px]'
                : ductLeaderPickTarget ||
                    isCrosshairActive ||
                    pendingQuickScale ||
                    draftPoints.length > 0
                  ? 'bottom-[68px]'
                  : 'bottom-3'
            }`}
          >
            <div className="flex items-center gap-0.5 rounded-lg border border-[#243040] bg-[#131A22]/[0.96] p-0.5 shadow-xl sm:gap-1 sm:bg-[#131A22]/94 sm:p-1 sm:backdrop-blur-sm">
              <button
                type="button"
                data-testid="display-settings-btn"
                onClick={() => {
                  setSettingsActiveTab('DISPLAY');
                  setIsDisplayMenuOpen((o) => !o);
                  setIsZoomPresetsOpen(false);
                }}
                aria-expanded={isDisplayMenuOpen}
                aria-label={t.displaySettingsTitle}
                title={t.displaySettingsTitle}
                className={`flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md transition-colors sm:min-h-[28px] sm:min-w-[28px] ${
                  isDisplayMenuOpen || cadDarkMode || cadLineWeight > 1.05
                    ? 'bg-[#00E5FF]/15 text-[#00E5FF]'
                    : 'text-[#F1F5F9] hover:bg-[#1B2430]'
                }`}
              >
                {cadDarkMode ? (
                  <Sun className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                ) : (
                  <Moon className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                data-testid="zoom-out-btn"
                onClick={() => zoomBy(0.82)}
                aria-label={t.zoomOutLabel}
                title={t.zoomOutLabel}
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#F1F5F9] transition-colors hover:bg-[#1B2430] sm:min-h-[28px] sm:min-w-[28px]"
              >
                <ZoomOut className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="zoom-percent-btn"
                onClick={() => {
                  setIsZoomPresetsOpen((o) => !o);
                  setIsDisplayMenuOpen(false);
                }}
                aria-expanded={isZoomPresetsOpen}
                aria-label={`${t.zoomPresetsTitle}: ${zoomPercent}%`}
                title={t.zoomPresetsTitle}
                className="font-mono-tabular min-h-[38px] rounded-md px-1.5 text-[11px] font-semibold text-[#CBD5E1] transition-colors hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:text-xs"
                dir="ltr"
              >
                {zoomPercent}%
              </button>
              <button
                type="button"
                data-testid="zoom-in-btn"
                onClick={() => zoomBy(1.22)}
                aria-label={t.zoomInLabel}
                title={t.zoomInLabel}
                className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#F1F5F9] transition-colors hover:bg-[#1B2430] sm:min-h-[28px] sm:min-w-[28px]"
              >
                <ZoomIn className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
              </button>
              {focusBounds ? (
                <>
                  <button
                    type="button"
                    data-testid="focus-drawing-btn"
                    aria-pressed={cadViewMode === 'FOCUS'}
                    onClick={() => {
                      fitFocusDrawing();
                      setIsZoomPresetsOpen(false);
                      setIsDisplayMenuOpen(false);
                    }}
                    aria-label={t.focusDrawing}
                    title={t.focusDrawing}
                    className={`flex min-h-[38px] min-w-[38px] items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors sm:min-h-[28px] sm:min-w-0 ${
                      cadViewMode === 'FOCUS'
                        ? 'bg-[#00E5FF]/15 text-[#00E5FF]'
                        : 'text-[#F1F5F9] hover:bg-[#1B2430]'
                    }`}
                  >
                    <Focus className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                    <span className="hidden sm:inline">{t.focusDrawing}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="full-view-btn"
                    aria-pressed={cadViewMode === 'FULL'}
                    onClick={() => {
                      fitFullView();
                      setIsZoomPresetsOpen(false);
                      setIsDisplayMenuOpen(false);
                    }}
                    aria-label={t.fullView}
                    title={t.fullView}
                    className={`flex min-h-[38px] min-w-[38px] items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap transition-colors sm:min-h-[28px] sm:min-w-0 ${
                      cadViewMode === 'FULL'
                        ? 'bg-[#00E5FF]/15 text-[#00E5FF]'
                        : 'text-[#F1F5F9] hover:bg-[#1B2430]'
                    }`}
                  >
                    <Maximize2 className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
                    <span className="hidden sm:inline">{t.fullView}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-testid="fit-view-btn"
                  onClick={() => {
                    fitView();
                    setIsZoomPresetsOpen(false);
                    setIsDisplayMenuOpen(false);
                  }}
                  aria-label={t.fitView}
                  className="flex min-h-[38px] min-w-[38px] items-center justify-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#F1F5F9] transition-colors hover:bg-[#1B2430] whitespace-nowrap sm:min-h-[28px] sm:min-w-0"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-[#00E5FF]" aria-hidden="true" />
                  <span className="hidden sm:inline">{t.fitView}</span>
                </button>
              )}
            </div>

            {isZoomPresetsOpen && (
              <div
                role="menu"
                aria-label={t.zoomPresetsTitle}
                className="grid grid-cols-3 gap-1 rounded-xl border border-[#243040] bg-[#131A22] p-1.5 shadow-2xl sm:bg-[#131A22]/96 sm:backdrop-blur-sm"
                dir="ltr"
              >
                {[1, 2, 4, 8, 16, 32].map((mul) => {
                  const pct = mul * 100;
                  const active = Math.abs(zoomPercent - pct) < 8;
                  return (
                    <button
                      key={mul}
                      type="button"
                      onClick={() => {
                        setZoomPreset(mul);
                        setIsZoomPresetsOpen(false);
                      }}
                      className={`font-mono-tabular min-h-[36px] rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors sm:min-h-[32px] ${
                        active
                          ? 'bg-[#00E5FF] text-[#0B0F14]'
                          : 'bg-[#0B0F14] text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF]'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Bottom-Start Blueprint Minimap, Dynamic Scale Bar & Non-Blocking PDF Vector Indexing Pill */}
          {renderedPage && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className={`pointer-events-none absolute bottom-3 start-3 z-20 flex flex-col items-start gap-2 sm:bottom-4 sm:start-4 ${
                isCrosshairActive ? 'hidden sm:flex' : 'flex'
              }`}
            >
              <div className="pointer-events-auto">
                <BlueprintMinimap
                  visible={
                    focusBounds && cadViewMode === 'FOCUS'
                      ? zoom >= focusFitScale * 0.92
                      : zoom > fullFitScale * 1.35
                  }
                  sourceCanvas={renderedPage.canvas}
                  pageWidth={renderedPage.width}
                  pageHeight={renderedPage.height}
                  viewportWidth={viewportSize.width}
                  viewportHeight={viewportSize.height}
                  panX={pan.x}
                  panY={pan.y}
                  zoom={zoom}
                  language={language}
                  focusBounds={cadViewMode === 'FOCUS' ? focusBounds : null}
                  onPanToNormalized={handlePanToNormalized}
                />
              </div>
              {(doc?.sourceType === 'PDF' || doc?.sourceType === 'DWG') &&
                !renderedPage.cadReady &&
                cadIndexProgress && (
                  <div
                    data-testid={
                      doc.sourceType === 'DWG' ? 'dwg-indexing-pill' : 'pdf-indexing-pill'
                    }
                    role="status"
                    aria-live="polite"
                    className="pointer-events-auto flex w-60 flex-col gap-1.5 rounded-lg border border-[#00E5FF]/35 bg-[#131A22]/96 px-3 py-2 text-xs text-[#F1F5F9] shadow-xl sm:backdrop-blur-sm"
                  >
                    <div className="font-mono-tabular flex items-center justify-between gap-2 text-[11px] font-medium text-[#00E5FF]">
                      <span className="truncate">
                        {doc.sourceType === 'DWG'
                          ? t.engineCadIndexing(Math.round(cadIndexProgress.percent))
                          : t.enginePdfIndexing(Math.round(cadIndexProgress.percent))}
                      </span>
                    </div>
                    <div className="h-1 w-full overflow-hidden rounded-full bg-[#0B0F14]">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#00E5FF] to-[#34D399] transition-[width] duration-150"
                        style={{
                          width: `${Math.max(4, Math.min(100, Math.round(cadIndexProgress.percent)))}%`,
                        }}
                      />
                    </div>
                  </div>
                )}
              <DynamicScaleBar
                pxPerDisplayUnit={pxPerDisplayUnit}
                zoom={zoom}
                displayUnit={displayUnit}
                language={language}
              />
            </div>
          )}

          {/* One-Tap Return to Quantities Table after Mobile Jump */}
          {!isQuantitiesOpen && canReturnToQuantities && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute top-14 end-3 z-25 flex items-center gap-1 sm:hidden"
            >
              <button
                type="button"
                data-testid="return-to-quantities-btn"
                onClick={() => {
                  setIsQuantitiesOpen(true);
                  setCanReturnToQuantities(false);
                }}
                className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#00E5FF]/55 bg-[#131A22]/95 px-3 py-1.5 text-xs font-semibold text-[#00E5FF] shadow-xl backdrop-blur-sm"
              >
                <TableProperties className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.quantitiesReturnToTableBtn}</span>
              </button>
            </div>
          )}

          {/* Box Scan / Zone Network Mode Banner */}
          {isDuctBoxScanMode && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              data-testid="duct-box-scan-banner"
              className="absolute top-3 left-1/2 z-30 flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-xl border border-[#F59E0B]/60 bg-[#131A22]/98 px-3 py-1.5 text-xs text-[#F59E0B] shadow-2xl sm:backdrop-blur-sm"
            >
              <Focus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate font-semibold">
                {ductMarqueePurpose === 'ZONE_NETWORK'
                  ? t.ductZoneNetworkHint
                  : t.ductBoxScanHint}
              </span>
              <button
                type="button"
                onClick={() => {
                  setIsDuctBoxScanMode(false);
                  setDuctMarqueePurpose('SCAN');
                  ductBoxMarqueeRef.current = null;
                  setDuctBoxMarqueeRect(null);
                }}
                className="shrink-0 rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-[11px] font-medium text-[#CBD5E1] hover:text-[#F1F5F9] whitespace-nowrap"
              >
                {t.ductBoxScanExitBtn}
              </button>
            </div>
          )}

          {/* Floating Smart Point-to-Point Duct Run HUD */}
          {renderedPage &&
            !pendingQuickScale &&
            !(
              viewportSize.width < 640 &&
              (isQuantitiesOpen || isDuctOrderOpen || isLayersOpen || isAiPanelOpen || isAiSelectOpen)
            ) &&
            ((activeTool === 'DUCT' &&
              ((!isQuantitiesOpen && !isDuctOrderOpen && !isLayersOpen && !isAiPanelOpen && !isAiSelectOpen) ||
                activeDuctPoints.length > 0)) ||
              editingDuctMeasurement !== null) && (
              <SmartDuctRunHud
                language={language}
                drawMode={ductDrawMode}
                onChangeDrawMode={setDuctDrawMode}
                ductSnapMode={ductSnapMode}
                onChangeDuctSnapMode={handleChangeDuctSnapMode}
                dimUnit={ductDimUnit}
                onChangeDimUnit={(u) => onUpdatePreferences({ ductDimensionUnit: u })}
                placementMode={ductPlacementMode}
                onChangePlacementMode={(mode) => {
                  setDuctPlacementMode(mode);
                  if (mode !== 'ELBOW_ARC') setPendingArcApex(null);
                  if (mode === 'REDUCER' && !editingDuctMeasurement) {
                    setReducerEndMeta((prev) =>
                      prev.widthMm || prev.heightMm || prev.diameterMm
                        ? prev
                        : {
                            shape: activeDuctZone.shape,
                            widthMm: activeDuctZone.widthMm,
                            heightMm: activeDuctZone.heightMm,
                            diameterMm: activeDuctZone.diameterMm,
                            reducerAlignment: activeDuctZone.reducerAlignment ?? 'MIDDLE',
                            hasExplicitAlignment: Boolean(activeDuctZone.hasExplicitReducerAlignment),
                            eccentricSide: activeDuctZone.eccentricSide ?? 'CENTER',
                          }
                    );
                  }
                }}
                pendingArcApex={pendingArcApex}
                reducerEndMeta={reducerEndMeta}
                onChangeReducerEndMeta={(patch) => {
                  setReducerEndMeta((prev) => ({
                    ...prev,
                    ...patch,
                    ...(patch.reducerAlignment !== undefined
                      ? { hasExplicitAlignment: true }
                      : {}),
                  }));
                  if (!editingDuctMeasurement) {
                    setActiveDuctZone((prev) => ({
                      ...prev,
                      ...(patch.shape !== undefined ? { shape: patch.shape } : {}),
                      ...(patch.widthMm !== undefined ? { widthMm: patch.widthMm } : {}),
                      ...(patch.heightMm !== undefined ? { heightMm: patch.heightMm } : {}),
                      ...(patch.diameterMm !== undefined ? { diameterMm: patch.diameterMm } : {}),
                      ...(patch.reducerAlignment !== undefined
                        ? {
                            reducerAlignment: patch.reducerAlignment,
                            hasExplicitReducerAlignment: true,
                          }
                        : {}),
                      ...(patch.eccentricSide !== undefined
                        ? { eccentricSide: patch.eccentricSide }
                        : {}),
                      isOverriddenFromMain: true,
                    }));
                  }
                }}
                onReducerContinueNewSize={handleReducerContinueNewSize}
                focusSizeInputSignal={focusDuctSizeSignal}
                focusedVertexIndex={
                  focusedVertex &&
                  ((editingDuctMeasurement &&
                    focusedVertex.scope === 'MEASUREMENT' &&
                    focusedVertex.itemId === editingDuctMeasurement.id) ||
                    (!editingDuctMeasurement && focusedVertex.scope === 'DRAFT'))
                    ? focusedVertex.vertexIndex
                    : null
                }
                onSelectVertex={(vIdx) => {
                  if (vIdx === null) {
                    setFocusedVertex(null);
                    return;
                  }
                  if (editingDuctMeasurement) {
                    setFocusedVertex({
                      scope: 'MEASUREMENT',
                      itemId: editingDuctMeasurement.id,
                      vertexIndex: vIdx,
                    });
                  } else {
                    setFocusedVertex({ scope: 'DRAFT', vertexIndex: vIdx });
                  }
                }}
                onDeleteVertex={(vIdx) => {
                  if (editingDuctMeasurement) {
                    handleDeleteVertex('MEASUREMENT', vIdx, editingDuctMeasurement.id);
                  } else {
                    handleDeleteVertex('DRAFT', vIdx);
                  }
                }}
                onBranchFromVertex={handleBranchFromVertex}
                draftPoints={activeDuctPoints}
                lengthText={
                  activeDuctPoints.length >= 2
                    ? smartDuctAnalysis && smartDuctAnalysis.netLengthMeters > 0
                      ? `${formatNumeric(
                          convertLength(smartDuctAnalysis.netLengthMeters, 'm', displayUnit)
                        )} ${t.units[displayUnit].short}`
                      : computePolylineMetrics(
                          activeDuctPoints,
                          renderedPage.width,
                          renderedPage.height,
                          currentCalibration,
                          displayUnit,
                          language,
                          activeDuctCurves
                        ).text
                    : `P${activeDuctPoints.length}`
                }
                lengthMeters={smartDuctAnalysis?.netLengthMeters ?? 0}
                giAreaSqM={smartDuctAnalysis?.surfaceAreaSqM ?? 0}
                gaugeLabel={smartDuctAnalysis?.gaugeLabel ?? '—'}
                lineCounter={ductLineCounter}
                existingOptionGroups={existingDuctOptionGroups}
                draftMeta={ductDraftMeta}
                onChangeDraftMeta={(patch) => {
                  if (patch.system !== undefined) {
                    setDuctSystemManuallySet(true);
                  }
                  if (patch.shape !== undefined) {
                    setDuctShapeManuallyLocked(true);
                  }
                  const prevMainSnap: MainDuctSizeSnapshot = {
                    shape: ductDraftMeta.shape,
                    widthMm:
                      Number(ductDraftMeta.widthMm) > 0
                        ? Math.round(Number(ductDraftMeta.widthMm))
                        : smartDuctAnalysis?.suggestedSize.widthMm,
                    heightMm:
                      Number(ductDraftMeta.heightMm) > 0
                        ? Math.round(Number(ductDraftMeta.heightMm))
                        : smartDuctAnalysis?.suggestedSize.heightMm,
                    diameterMm:
                      Number(ductDraftMeta.diameterMm) > 0
                        ? Math.round(Number(ductDraftMeta.diameterMm))
                        : smartDuctAnalysis?.suggestedSize.diameterMm,
                    elevationMm:
                      ductDraftMeta.elevationMm.trim() !== '' &&
                      Number.isFinite(Number(ductDraftMeta.elevationMm))
                        ? Math.round(Number(ductDraftMeta.elevationMm))
                        : undefined,
                    elevationRef: ductDraftMeta.elevationRef ?? 'CL',
                    cfm:
                      Number(ductDraftMeta.cfm) > 0
                        ? Math.round(Number(ductDraftMeta.cfm))
                        : undefined,
                  };
                  const mergedDraft = { ...ductDraftMeta, ...patch };
                  const nextMainSnap: MainDuctSizeSnapshot = {
                    shape: mergedDraft.shape,
                    widthMm:
                      Number(mergedDraft.widthMm) > 0
                        ? Math.round(Number(mergedDraft.widthMm))
                        : undefined,
                    heightMm:
                      Number(mergedDraft.heightMm) > 0
                        ? Math.round(Number(mergedDraft.heightMm))
                        : undefined,
                    diameterMm:
                      Number(mergedDraft.diameterMm) > 0
                        ? Math.round(Number(mergedDraft.diameterMm))
                        : undefined,
                    elevationMm:
                      mergedDraft.elevationMm.trim() !== '' &&
                      Number.isFinite(Number(mergedDraft.elevationMm))
                        ? Math.round(Number(mergedDraft.elevationMm))
                        : undefined,
                    elevationRef: mergedDraft.elevationRef ?? 'CL',
                    cfm:
                      Number(mergedDraft.cfm) > 0
                        ? Math.round(Number(mergedDraft.cfm))
                        : undefined,
                  };
                  setDuctDraftMeta(mergedDraft);
                  const touchedSizeOrElev =
                    patch.shape !== undefined ||
                    patch.widthMm !== undefined ||
                    patch.heightMm !== undefined ||
                    patch.diameterMm !== undefined ||
                    patch.elevationMm !== undefined ||
                    patch.elevationRef !== undefined ||
                    patch.cfm !== undefined;
                  if (touchedSizeOrElev && !editingDuctMeasurement) {
                    setActiveDuctZone((prevZ) =>
                      prevZ.isOverriddenFromMain && draftPoints.length >= 2
                        ? prevZ
                        : {
                            ...prevZ,
                            ...(patch.shape !== undefined ? { shape: patch.shape } : {}),
                            ...(patch.widthMm !== undefined ? { widthMm: patch.widthMm } : {}),
                            ...(patch.heightMm !== undefined ? { heightMm: patch.heightMm } : {}),
                            ...(patch.diameterMm !== undefined ? { diameterMm: patch.diameterMm } : {}),
                            ...(patch.elevationMm !== undefined ? { elevationMm: patch.elevationMm } : {}),
                            ...(patch.elevationRef !== undefined ? { elevationRef: patch.elevationRef } : {}),
                            ...(patch.cfm !== undefined ? { cfm: patch.cfm } : {}),
                          }
                    );
                    if (draftPoints.length >= 2) {
                      setDuctDraftSegments((prevSegs) =>
                        propagateMainDuctSizeToSegments(prevSegs, prevMainSnap, nextMainSnap, {
                          syncShape: patch.shape !== undefined,
                          syncWidth: patch.widthMm !== undefined,
                          syncHeight: patch.heightMm !== undefined,
                          syncDiameter: patch.diameterMm !== undefined,
                          syncElevation:
                            patch.elevationMm !== undefined || patch.elevationRef !== undefined,
                          syncCfm: patch.cfm !== undefined,
                          forceFirstSegment: canForceFirstSegmentMainEdit(prevSegs, prevMainSnap),
                        })
                      );
                    }
                  }
                }}
                events={mergedDuctEvents}
                onUpdateVertexEvent={handleUpdateDuctVertexEvent}
                hoveredArcLabel={hoveredCadArc?.label ?? hoveredCadElbow?.label ?? null}
                hoveredElbowKind={hoveredCadArc ? 'ARC' : (hoveredCadElbow?.hit.kind ?? null)}
                isAiReading={isAiReadingDuctRun}
                aiReadError={aiReadDuctError}
                aiReadSummary={aiReadDuctSummary}
                onAiReadRun={() => {
                  void handleAiReadFocusedDuctRun();
                }}
                onAutoAlignRun={handleAutoAlignDuctRun}
                onUndoLastPoint={handleUndoLastDuctPoint}
                onClearDraft={resetDuctDraftState}
                onFinishRun={handleFinishSmartDuctRun}
                isEditingExisting={Boolean(editingDuctMeasurement)}
                onCloseEditor={() => {
                  setEditingDuctMeasurementId(null);
                  setDuctSystemManuallySet(false);
                  setDuctShapeManuallyLocked(false);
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
                  setFocusedVertex(null);
                  setFocusedDuctSegmentIndex(null);
                  setQuickEditSegPopover(null);
                  setAiReadingSegmentIndex(null);
                }}
                displayUnit={displayUnit}
                isMobileViewport={viewportSize.width < 640}
                openSheetSignal={ductHudSheetSignal}
                stopAtCrossLines={ductStopAtCrossLines}
                onToggleStopAtCrossLines={() => setDuctStopAtCrossLines((v) => !v)}
                upcomingStopLabel={activeUpcomingStopLabel}
                canSnapToStop={Boolean(
                  ductDrawMode === 'P2P' &&
                    activeDuctSmartGuide &&
                    (draftPoints.length === 0 || activeDuctSmartGuide.upcomingStop)
                )}
                onSnapToStopLine={handleSnapDuctToStopLine}
                ductLineInfo={liveDuctLineInfo}
                shapeManuallyLocked={ductShapeManuallyLocked}
                onToggleShapeLock={() => setDuctShapeManuallyLocked((v) => !v)}
                onTraceLineWithBranches={() => handleTraceFullLineWithBranches()}
                onAttachNearbySymbols={() => handleAttachSymbolOrNearbyToRun()}
                nearbySymbolsCount={activeRunNearbySymbols?.counts.total ?? 0}
                segments={activeDuctSegments}
                segmentCurves={activeDuctCurves}
                resolvedSections={smartDuctAnalysis?.sections ?? []}
                focusedSegmentIndex={focusedDuctSegmentIndex}
                onSelectSegment={setFocusedDuctSegmentIndex}
                onUpdateSegmentSpec={handleUpdateDuctSegmentSpec}
                onChangeSegmentKind={handleChangeDuctSegmentKind}
                onAiReadSegment={(segIdx) => {
                  void handleAiReadFocusedDuctRun(segIdx);
                }}
                aiReadingSegmentIndex={aiReadingSegmentIndex}
                onCadFillSegment={handleCadFillSegment}
                activeZone={activeDuctZone}
                onChangeActiveZone={(patch) => {
                  const keepSynced = draftPoints.length < 2 && !editingDuctMeasurementId;
                  setActiveDuctZone((prev) => ({
                    ...prev,
                    ...patch,
                    ...(patch.reducerAlignment !== undefined
                      ? { hasExplicitReducerAlignment: true }
                      : {}),
                    isOverriddenFromMain: keepSynced
                      ? false
                      : (patch.isOverriddenFromMain ?? prev.isOverriddenFromMain),
                  }));
                  if (keepSynced) {
                    setDuctDraftMeta((prev) => ({
                      ...prev,
                      ...(patch.shape !== undefined ? { shape: patch.shape } : {}),
                      ...(patch.widthMm !== undefined ? { widthMm: patch.widthMm, sizeTagSource: 'MANUAL' } : {}),
                      ...(patch.heightMm !== undefined ? { heightMm: patch.heightMm, sizeTagSource: 'MANUAL' } : {}),
                      ...(patch.diameterMm !== undefined ? { diameterMm: patch.diameterMm, sizeTagSource: 'MANUAL' } : {}),
                      ...(patch.elevationMm !== undefined ? { elevationMm: patch.elevationMm } : {}),
                      ...(patch.elevationRef !== undefined ? { elevationRef: patch.elevationRef } : {}),
                      ...(patch.cfm !== undefined ? { cfm: patch.cfm } : {}),
                    }));
                  } else if (ductPlacementMode === 'REDUCER') {
                    setReducerEndMeta((prev) => ({
                      ...prev,
                      ...(patch.shape !== undefined ? { shape: patch.shape } : {}),
                      ...(patch.widthMm !== undefined ? { widthMm: patch.widthMm } : {}),
                      ...(patch.heightMm !== undefined ? { heightMm: patch.heightMm } : {}),
                      ...(patch.diameterMm !== undefined ? { diameterMm: patch.diameterMm } : {}),
                      ...(patch.reducerAlignment !== undefined
                        ? {
                            reducerAlignment: patch.reducerAlignment,
                            hasExplicitAlignment: true,
                          }
                        : {}),
                      ...(patch.eccentricSide !== undefined ? { eccentricSide: patch.eccentricSide } : {}),
                    }));
                  }
                }}
                autoReducerOnZoneChange={autoReducerOnDuctZoneChange}
                onToggleAutoReducerOnZoneChange={() => setAutoReducerOnDuctZoneChange((v) => !v)}
                activeSegmentLengthText={activeDuctSpanLengthText}
                onNudgeVertex={(vIdx, dxPx, dyPx) =>
                  handleNudgeVertex(
                    editingDuctMeasurement ? 'MEASUREMENT' : 'DRAFT',
                    vIdx,
                    dxPx,
                    dyPx,
                    editingDuctMeasurement?.id
                  )
                }
                isPickingLeader={Boolean(ductLeaderPickTarget)}
                isAiReadingLeader={isAiReadingLeader}
                onTogglePickLeader={() => {
                  tagReadMarqueeRef.current = null;
                  setTagReadMarqueeRect(null);
                  setDuctLeaderPickTarget((prev) =>
                    prev
                      ? null
                      : focusedDuctSegmentIndex !== null
                        ? { mode: 'DRAFT_SEGMENT', segIdx: focusedDuctSegmentIndex }
                        : { mode: 'DRAFT_MAIN' }
                  );
                }}
                detectedFlowUnitSignal={ductFlowUnitSignal}
                onApplyLineInfo={(info) => {
                  const hasSpec = Boolean(
                    info.widthMm ||
                      info.heightMm ||
                      info.diameterMm ||
                      info.elevationMm !== undefined ||
                      info.cfm !== undefined ||
                      info.lps !== undefined ||
                      info.mainLineName ||
                      (info.systemInferredFromCad && info.system !== 'OTHER')
                  );
                  if (!hasSpec) return;
                  const rawTexts = [
                    info.mainLineName,
                    info.matchedSizeTag,
                    info.matchedElevationTag,
                    info.matchedCfmTag,
                  ].filter((v): v is string => Boolean(v));
                  const syntheticParsed: ParsedHvacCalloutInfo = {
                    found: true,
                    shape: info.shape,
                    ...(info.widthMm ? { widthMm: info.widthMm } : {}),
                    ...(info.heightMm ? { heightMm: info.heightMm } : {}),
                    ...(info.diameterMm ? { diameterMm: info.diameterMm } : {}),
                    ...(info.elevationMm !== undefined ? { elevationMm: info.elevationMm } : {}),
                    ...(info.elevationRef ? { elevationRef: info.elevationRef } : {}),
                    ...(info.matchedElevationPrefix
                      ? { matchedElevationPrefix: info.matchedElevationPrefix }
                      : {}),
                    ...(info.cfm !== undefined ? { cfm: info.cfm } : {}),
                    ...(info.lps !== undefined ? { lps: info.lps } : {}),
                    ...(info.mainLineName ? { name: info.mainLineName } : {}),
                    ...(info.systemInferredFromCad && info.system !== 'OTHER'
                      ? { system: info.system }
                      : {}),
                    ...(info.matchedSizeTag ? { matchedSizeTag: info.matchedSizeTag } : {}),
                    ...(info.matchedElevationTag
                      ? { matchedElevationTag: info.matchedElevationTag }
                      : {}),
                    ...(info.matchedCfmTag ? { matchedCfmTag: info.matchedCfmTag } : {}),
                    ...(rawTexts.length > 0 ? { info: rawTexts.join(' · ') } : {}),
                    rawTexts,
                  };
                  applyParsedCalloutToDuctTool({
                    parsed: syntheticParsed,
                    resolvedLink: info.leaderTagLink,
                    sourceUsed: 'CAD',
                    target:
                      focusedDuctSegmentIndex !== null
                        ? { mode: 'DRAFT_SEGMENT', segIdx: focusedDuctSegmentIndex }
                        : { mode: 'DRAFT_MAIN' },
                    anchorPoint: info.leaderTagLink?.ductAttachPoint,
                    keepMode: false,
                  });
                }}
                focusSegmentScrollSignal={segmentFocusScrollSignal}
              />
            )}

          {quickEditSegPopover &&
            (activeTool === 'DUCT' || editingDuctMeasurement !== null) &&
            activeDuctPoints.length >= 2 &&
            quickEditSegPopover.segIdx >= 0 &&
            quickEditSegPopover.segIdx + 1 < activeDuctPoints.length &&
            !ductLeaderPickTarget &&
            !pendingQuickScale && (
              <DuctSegmentQuickEditPopover
                language={language}
                dimUnit={ductDimUnit}
                segIdx={quickEditSegPopover.segIdx}
                pointCount={activeDuctPoints.length}
                spec={activeDuctSegments.find(
                  (s) => s.segmentIndex === quickEditSegPopover.segIdx
                )}
                prevSpec={
                  quickEditSegPopover.segIdx > 0
                    ? activeDuctSegments.find(
                        (s) => s.segmentIndex === quickEditSegPopover.segIdx - 1
                      )
                    : undefined
                }
                section={smartDuctAnalysis?.sections?.[quickEditSegPopover.segIdx]}
                prevSection={
                  quickEditSegPopover.segIdx > 0
                    ? smartDuctAnalysis?.sections?.[quickEditSegPopover.segIdx - 1]
                    : undefined
                }
                curve={activeDuctCurves.find(
                  (c) => c.segmentIndex === quickEditSegPopover.segIdx
                )}
                draftMeta={ductDraftMeta}
                anchorClientPos={{
                  x: quickEditSegPopover.clientX,
                  y: quickEditSegPopover.clientY,
                }}
                viewportBounds={viewportSize}
                isPickingLeader={Boolean(ductLeaderPickTarget)}
                onUpdateSegmentSpec={handleUpdateDuctSegmentSpec}
                onChangeSegmentKind={handleChangeDuctSegmentKind}
                onPickLeaderTagForSegment={(segIdx) => {
                  tagReadMarqueeRef.current = null;
                  setTagReadMarqueeRect(null);
                  setFocusedDuctSegmentIndex(segIdx);
                  setQuickEditSegPopover(null);
                  setDuctLeaderPickTarget({ mode: 'DRAFT_SEGMENT', segIdx });
                }}
                onCadFillSegment={handleCadFillSegment}
                onClose={() => setQuickEditSegPopover(null)}
              />
            )}

          {activeTool === 'CLEARANCE' && !pendingQuickScale && (
            <ClearanceHudBar
              language={language}
              mode={clearanceLaserMode}
              crossDir={clearanceCrossDir}
              probe={activeClearanceProbe}
              lockedSource={lockedClearanceSource}
              minClearanceMm={minClearanceMm}
              onChangeMinClearanceMm={(mm) => onUpdatePreferences({ minClearanceMm: mm })}
              onChangeMode={handleChangeClearanceLaserMode}
              onChangeCrossDir={setClearanceCrossDir}
              onUnlockSource={handleUnlockClearanceSource}
            />
          )}

          {/* Active Leader/Callout Pick Mode Canvas Banner */}
          {ductLeaderPickTarget && (
            <div
              data-testid="duct-pick-leader-canvas-banner"
              onPointerDown={(e) => e.stopPropagation()}
              className={`pointer-events-auto absolute left-1/2 z-40 flex w-[calc(100vw-24px)] max-w-md -translate-x-1/2 items-center gap-2 rounded-xl border border-[#00E5FF]/65 bg-[#0B0F14]/[0.97] px-3 py-1.5 text-[11px] text-[#E0F2FE] shadow-xl sm:w-auto sm:bg-[#0B0F14]/95 sm:backdrop-blur-md sm:text-xs ${
                draftPoints.length > 0
                  ? 'bottom-[74px] sm:bottom-[82px]'
                  : 'bottom-3 sm:bottom-4'
              }`}
            >
              {isAiReadingLeader ? (
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#00E5FF]" aria-hidden="true" />
              ) : (
                <CornerUpRight className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
              )}
              <span className="min-w-0 flex-1 font-medium leading-snug">
                {isAiReadingLeader ? t.ductPickLeaderReadingAi : t.ductPickLeaderActiveHint}
              </span>
              <button
                type="button"
                data-testid="duct-pick-leader-cancel-btn"
                aria-label={t.cancel}
                onClick={() => {
                  tagReadMarqueeRef.current = null;
                  setTagReadMarqueeRect(null);
                  const returnDrawer =
                    ductLeaderPickTarget.mode === 'MEASUREMENT_SEGMENT'
                      ? ductLeaderPickTarget.returnToDrawer
                      : undefined;
                  setDuctLeaderPickTarget(null);
                  if (returnDrawer === 'QUANTITIES') {
                    setIsQuantitiesOpen(true);
                  } else if (returnDrawer === 'DUCT_ORDER') {
                    setIsDuctOrderOpen(true);
                  }
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#243040] bg-[#131A22] text-[#94A3B8] hover:border-[#FB7185] hover:text-[#FB7185] sm:h-6 sm:w-6"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          {/* Floating AI Prompt, Tap-Area & Disjointed Trace Path Selector Bar */}
          <AiSelectLineBar
            isOpen={isAiSelectOpen}
            language={language}
            prompt={aiSelectPrompt}
            isTapMode={isAiTapMode}
            isTraceMode={isAiTraceMode}
            isRunning={isAiSelecting}
            isScanningView={isAiViewScanning}
            scannedShapes={aiScannedShapes}
            scannedSummary={aiScannedSummary}
            error={aiSelectError}
            result={aiSelectResult}
            onChangePrompt={setAiSelectPrompt}
            onToggleTapMode={() => {
              setIsAiTraceMode(false);
              setIsAiTapMode((v) => !v);
            }}
            onToggleTraceMode={() => {
              setIsAiTapMode(false);
              setIsAiTraceMode((v) => !v);
            }}
            onRunPrompt={() => {
              void handleRunAiLineSelection(null);
            }}
            onScanView={() => {
              void handleAiScanViewShapes('ALL');
            }}
            onInspectScannedShape={handleInspectAiScannedShape}
            onAddAllScannedShapes={handleAddAllAiScannedShapes}
            onNextAlternative={handleCycleAiAlternative}
            onInspectResult={() => {
              if (!aiSelectResult) return;
              setInspectedTarget({
                id: aiSelectResult.matchedCandidateId,
                title: aiSelectResult.isTraceResult ? t.aiTracePathBtn : undefined,
                sourceKind: aiSelectResult.sourceKind,
                closed: aiSelectResult.closed,
                points: aiSelectResult.points,
                layerIndex: aiSelectResult.layerIndex,
                aiReason: aiSelectResult.reason,
                aiConfidence: aiSelectResult.confidence,
                bridgedGaps: aiSelectResult.bridgedGaps,
                isTraceResult: aiSelectResult.isTraceResult,
                matchedSegmentsCount: aiSelectResult.matchedSegmentsCount,
                traceVerifying: aiSelectResult.traceVerifying,
                traceVerified: aiSelectResult.traceVerified,
              });
            }}
            onClose={() => {
              traceSeqRef.current++;
              setIsAiSelectOpen(false);
              setIsAiTapMode(false);
              setIsAiTraceMode(false);
              setAiSelectResult(null);
              setAiTraceHypotheses([]);
              setAiSelectError(null);
              setAiScannedShapes([]);
              setAiScannedSummary(null);
            }}
          />

          {/* Compact Single-Line DWG Revision Comparison Diff Bar */}
          {diffResult && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute top-3 left-1/2 z-30 flex max-w-[95vw] -translate-x-1/2 items-center gap-2 overflow-x-auto rounded-xl border border-[#243040] bg-[#131A22]/98 px-2.5 py-1.5 text-xs shadow-2xl sm:backdrop-blur-sm"
            >
              <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
                {(
                  [
                    { id: 'OVERLAY', label: t.diffOverlayMode },
                    { id: 'BASE', label: t.diffBaseMode },
                    { id: 'REVISION', label: t.diffRevMode },
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setDiffViewMode(mode.id)}
                    className={`min-h-[30px] rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      diffViewMode === mode.id
                        ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              <div className="font-mono-tabular flex shrink-0 items-center gap-2 text-[11px] font-semibold whitespace-nowrap">
                <span className="text-[#34D399]">{t.diffAddedLabel(diffResult.addedCount)}</span>
                <span className="text-[#64748B]">·</span>
                <span className="text-[#FB7185]">{t.diffRemovedLabel(diffResult.removedCount)}</span>
                <span className="hidden text-[#64748B] md:inline">·</span>
                <span className="hidden text-[#94A3B8] md:inline">
                  {t.diffUnchangedLabel(diffResult.unchangedCount)}
                </span>
              </div>

              <button
                type="button"
                onClick={() =>
                  setDiffAlignMode((m) => (m === 'WORLD' ? 'BOUNDS' : 'WORLD'))
                }
                className="min-h-[30px] shrink-0 rounded-lg border border-[#243040] bg-[#0B0F14] px-2 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#00E5FF]/60 hover:text-[#00E5FF] whitespace-nowrap"
              >
                {diffAlignMode === 'WORLD' ? t.diffAlignWorld : t.diffAlignBounds}
              </button>

              <button
                type="button"
                onClick={() => setDiffRevisionDoc(null)}
                aria-label={t.diffCloseBtn}
                title={t.diffCloseBtn}
                className="flex min-h-[30px] min-w-[30px] shrink-0 items-center justify-center rounded-lg border border-[#243040] bg-[#1B2430] text-[#94A3B8] hover:text-[#FB7185]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Hybrid AI + Local PDF Recognition Panel */}
          <AiScanPanel
            isOpen={isAiPanelOpen}
            isScanning={isAiScanning}
            error={aiError}
            localMatches={localPdfMatches}
            analysis={aiAnalysis}
            language={language}
            onApplyScale={handleApplyAiScale}
            onAddDimension={handleAddAiDimension}
            onAddAllDimensions={handleAddAllAiDimensions}
            onClose={() => setIsAiPanelOpen(false)}
          />

          <FloatingEditBarsOverlay
            language={language}
            t={t}
            renderedPageWidth={renderedPage?.width ?? null}
            renderedPageHeight={renderedPage?.height ?? null}
            renderedSourceCanvas={renderedPage?.canvas ?? null}
            primaryHdTile={primaryHdTile}
            pageCount={project.pageCount}
            currentCalibration={currentCalibration}
            displayUnit={displayUnit}
            pxPerDisplayUnit={pxPerDisplayUnit}
            applyScaleToAllPages={applyScaleToAllPages}
            lastReferenceLength={preferences.lastReferenceLength}
            lastReferenceUnit={preferences.lastReferenceUnit}
            activeTool={activeTool}
            draftPointsLength={draftPoints.length}
            inspectedTarget={inspectedTarget}
            selectedMeasurement={selectedMeasurement}
            isScaleSelected={isScaleSelected}
            pendingQuickScale={pendingQuickScale}
            ductLeaderPickTargetActive={Boolean(ductLeaderPickTarget)}
            isEditingDuctMeasurement={editingDuctMeasurement !== null}
            dwgLayers={dwgLayers}
            hiddenLayerIndices={hiddenLayerIndices}
            isolatedLayerIndex={isolatedLayerIndex}
            onHighlightEdge={setHighlightedEdgeIndex}
            onToggleInspectedClosed={handleToggleInspectedClosed}
            onCommitDistance={commitDistance}
            onCommitPolylineDistance={commitPolylineDistance}
            onCommitArea={commitArea}
            onSetPendingQuickScale={setPendingQuickScale}
            onIsolateLayer={handleIsolateLayer}
            onToggleLayerVisibility={handleToggleLayerVisibility}
            onTakeoffLayer={handleTakeoffLayer}
            onCloseInspectedTarget={() => {
              setInspectedTarget(null);
              setHighlightedEdgeIndex(null);
            }}
            focusedVertex={focusedVertex}
            onSelectMeasurementVertex={(itemId, vIdx) =>
              setFocusedVertex({
                scope: 'MEASUREMENT',
                itemId,
                vertexIndex: vIdx,
              })
            }
            onInsertMidpointAfterVertex={handleInsertMidpointAfterVertex}
            onDeleteMeasurementVertex={(itemId, vIdx) =>
              handleDeleteVertex('MEASUREMENT', vIdx, itemId)
            }
            onNudgeMeasurementVertex={(itemId, vIdx, dxPx, dyPx) =>
              handleNudgeVertex('MEASUREMENT', vIdx, dxPx, dyPx, itemId)
            }
            onUpdateLabel={handleUpdateLabel}
            onUpdateStyle={handleUpdateStyle}
            onOpenEditDuctSpecs={(item) => handleOpenEditDuctMeta(item)}
            onDeleteById={handleDeleteById}
            onClearSelectedMeasurement={() => {
              setSelectedId(null);
              setFocusedVertex(null);
            }}
            onCloseScaleSelected={() => setIsScaleSelected(false)}
            onOpenCalModal={(payload) => setPendingCalModal(payload)}
            onClearCalibration={handleClearCalibration}
            onToggleApplyScaleToAll={(val) => onUpdatePreferences({ applyScaleToAllPages: val })}
            onApplyScaleValues={applyScaleValues}
            closestPdfHint={closestPdfHint}
            liveTransform={{ zoom, panX: pan.x, panY: pan.y }}
            viewportWidth={viewportSize.width}
            viewportHeight={viewportSize.height}
            isCommandsOpen={isCommandsOpen}
            onCloseCommands={() => setIsCommandsOpen(false)}
            contextMenu={contextMenu}
            onCloseContextMenu={() => setContextMenu(null)}
            onUndoDraftPoint={() =>
              activeTool === 'DUCT'
                ? handleUndoLastDuctPoint()
                : setDraftPoints((pts) => pts.slice(0, -1))
            }
            onCancelDraft={resetDuctDraftState}
            onInspectVectorTarget={(vt) => {
              setSelectedId(null);
              setIsScaleSelected(false);
              setInspectedTarget(vt);
            }}
            onRunAiTraceFromContext={(mid) => {
              setIsAiTraceMode(true);
              void handleRunAiTracePath(mid);
            }}
            loupeVisible={isActivelyPlacingOrDragging}
            loupeNormPoint={loupeNormPoint}
            loupeSnapInfo={loupeSnapInfo}
            loupeAccent={loupeAccent}
            loupeScreenX={loupeScreenX}
            loupeScreenY={loupeScreenY}
            loupeDocked={loupeDocked}
            loupeInteracting={isGesturingFast || isPanningGesture}
            isMobileProfile={adaptiveProfile.isMobileProfile}
            toastMessage={toastMessage}
            toastAction={toastAction}
            onTriggerToastAction={(layerIndex) => {
              setToastMessage(null);
              setToastAction(null);
              handleTakeoffLayer(layerIndex);
            }}
            tShowPolylineCaptured={() => showToast(t.polylineCapturedNotice)}
            tShowPolygonCaptured={() => showToast(t.polygonCapturedNotice)}
          />
        </div>

        {/* DWG Layers Side Drawer */}
        {renderedPage && (dwgLayers.length > 0 || (activeDwgScene?.cadStyles?.length ?? 0) > 0) && (
          <LayersDrawer
            isOpen={isLayersOpen}
            language={language}
            layers={dwgLayers}
            cadStyles={activeDwgScene?.cadStyles}
            hiddenLayerIndices={hiddenLayerIndices}
            isolatedLayerIndex={isolatedLayerIndex}
            isLayerPickerActive={isLayerPickerActive}
            pickedLayerIndex={pickedLayerIndex}
            hoveredLayerIndex={hoveredLayerIndex}
            shapeCountByLayer={shapeCountByLayer}
            isolatedLayerSummary={isolatedLayerSummary}
            highlightLayerShapes={highlightLayerShapes}
            onToggleHighlightLayerShapes={() =>
              onUpdatePreferences({ highlightLayerShapes: !highlightLayerShapes })
            }
            onToggleLayer={handleToggleLayerVisibility}
            onIsolateLayer={handleIsolateLayer}
            onTakeoffLayer={handleTakeoffLayer}
            onShowAll={handleShowAllLayers}
            onHideAll={handleHideAllLayers}
            onToggleLayerPicker={() => setIsLayerPickerActive((v) => !v)}
            onHoverLayer={setHoveredLayerIndex}
            onClose={() => {
              setIsLayersOpen(false);
              setIsLayerPickerActive(false);
              setHoveredLayerIndex(null);
            }}
          />
        )}

        {/* HVAC Duct Order & Buy Lengths Drawer */}
        {renderedPage && (
          <DuctOrderDrawer
            isOpen={isDuctOrderOpen}
            language={language}
            projectTitle={project.title}
            layers={dwgLayers}
            vectorSegments={renderedPage.vectorSegments}
            curvePrimitives={renderedPage.curvePrimitives}
            blockInstances={activeDwgScene?.blockInstances}
            textAnnotations={cadTextAnnotationsList}
            hiddenLayerIndices={hiddenLayerIndices}
            shapeCountByLayer={shapeCountByLayer}
            drawnDuctMeasurements={currentPageDrawnDuctMeasurements}
            pageWidthPx={renderedPage.width}
            pageHeightPx={renderedPage.height}
            calibration={currentCalibration}
            cadAutoScale={renderedPage.cadAutoScale}
            displayUnit={displayUnit}
            ductDimUnit={ductDimUnit}
            isolatedLayerIndex={isolatedLayerIndex}
            systemFilter={ductSystemFilter}
            onChangeSystemFilter={setDuctSystemFilter}
            isSystemIsolated={isolatedSystem !== null}
            onIsolateSystem={handleIsolateSystem}
            onClearSystemIsolation={handleClearSystemIsolation}
            activeFittingGroupKey={highlightedFittingGroup?.key ?? null}
            onToggleFittingGroupHighlight={handleDuctToggleFittingGroupHighlight}
            focusedFittingItemId={
              focusedFittingTarget &&
              focusedFittingTarget.groupKey === highlightedFittingGroup?.key
                ? focusedFittingTarget.itemId
                : null
            }
            onFocusFittingOnCanvas={handleDuctFocusFittingOnCanvas}
            onFocusDrawnFittingOnCanvas={handleDuctFocusDrawnFittingOnCanvas}
            isSymbolMatchMode={isSymbolMatchMode}
            onToggleSymbolMatchMode={handleDuctToggleSymbolMatchMode}
            symbolMatchResult={symbolMatchResult}
            onClearSymbolMatch={handleDuctClearSymbolMatch}
            onApplyCadAutoScale={handleApplyCadAutoScale}
            onIsolateLayer={handleIsolateLayer}
            onHoverLayer={setHoveredLayerIndex}
            onSelectMeasurement={handleDuctSelectMeasurement}
            onCaptureGiantRuns={handleCaptureDuctLayerRuns}
            isBoxScanMode={isDuctBoxScanMode && ductMarqueePurpose === 'SCAN'}
            onToggleBoxScanMode={handleDuctToggleBoxScanMode}
            isZoneNetworkMode={isDuctBoxScanMode && ductMarqueePurpose === 'ZONE_NETWORK'}
            onToggleZoneNetworkMode={handleDuctToggleZoneNetworkMode}
            onFastScanLayerRuns={handleDuctFastScanLayerRuns}
            latestScanLayerSizeGroups={latestScanLayerSizeGroups}
            latestScanSummaryText={latestScanSummaryText}
            onOpenQuantitiesForRun={handleDuctOpenQuantitiesForRun}
            onUpdateDuctMeasurement={handleUpdateDuctMeasurement}
            onBatchUpdateDuctMeta={handleBatchUpdateDuctMeta}
            onAutoFillDuctSegmentFromCad={handleAutoFillQuantitiesSegmentFromCad}
            onStartPickLeaderForSegment={handleDuctStartPickLeaderForSegment}
            onOpenEditDuctSpecs={handleDuctOpenEditDuctSpecs}
            onDeleteMeasurement={handleDeleteById}
            onAiSnapDucts={handleDuctAiSnap}
            isAiDuctScanning={isAiDuctScanning}
            aiDuctError={aiDuctError}
            aiDuctSummary={aiDuctSummary}
            aiRecognizedFittings={aiRecognizedFittings}
            onAiScanFittings={handleDuctAiScanFittings}
            isAiScanningFittings={isAiScanningFittings}
            currentPageIndex={currentPageIndex}
            project={project}
            gaugeGuideline={ductGaugeGuideline}
            onUpdateGaugeGuideline={handleDuctUpdateGaugeGuideline}
            sheetWidthM={ductSheetWidthM}
            sheetLengthM={ductSheetLengthM}
            onUpdateSheetSize={handleDuctUpdateSheetSize}
            insulationThicknessMm={ductInsulationThicknessMm}
            customOrderItems={projectTakeoffItems}
            onChangeCustomOrderItems={handleChangeProjectTakeoffItems}
            onAddTakeoffItemsToProject={handleAddTakeoffItemsToProject}
            requestedTab={requestedDuctTab}
            onConsumedRequestedTab={handleDuctConsumedRequestedTab}
            onClose={handleDuctOrderClose}
          />
        )}

        {/* Quantities Summary Side Drawer */}
        {renderedPage && (
          <QuantitiesDrawer
            isOpen={isQuantitiesOpen}
            language={language}
            project={project}
            currentPageIndex={currentPageIndex}
            pageWidthPx={renderedPage.width}
            pageHeightPx={renderedPage.height}
            measurements={measurements}
            calibrations={calibrations}
            displayUnit={displayUnit}
            ductDimUnit={ductDimUnit}
            onChangeDuctDimUnit={(unit) => onUpdatePreferences({ ductDimensionUnit: unit })}
            gaugeGuideline={ductGaugeGuideline}
            minClearanceMm={minClearanceMm}
            insulationEnabled={ductInsulationEnabled}
            insulationThicknessMm={ductInsulationThicknessMm}
            sheetWidthM={ductSheetWidthM}
            sheetLengthM={ductSheetLengthM}
            calculatorItems={projectTakeoffItems}
            selectedId={selectedId}
            hoveredMeasurementId={drawerHoveredMeasurementId}
            onHoverMeasurement={setDrawerHoveredMeasurementId}
            onSelectMeasurement={(item, focusTarget) => {
              if (item.pageIndex !== currentPageIndex) {
                setCurrentPageIndex(item.pageIndex);
              }
              setSelectedId(item.id);
              setActiveTool('PAN');
              focusMeasurementOnCanvas(item, focusTarget);
              if (viewportSize.width < 640) {
                setIsQuantitiesOpen(false);
                setCanReturnToQuantities(true);
              }
            }}
            onUpdateLabel={handleUpdateLabel}
            onUpdateMeasurementStyle={handleUpdateStyle}
            onUpdateDuctMeasurement={handleUpdateDuctMeasurement}
            onAutoFillDuctSegmentFromCad={handleAutoFillQuantitiesSegmentFromCad}
            onStartPickLeaderForSegment={(item, segIdx) => {
              if (item.pageIndex !== currentPageIndex) {
                setCurrentPageIndex(item.pageIndex);
              }
              setSelectedId(item.id);
              focusMeasurementOnCanvas(item, { segIdx });
              setIsQuantitiesOpen(false);
              setDuctLeaderPickTarget({
                mode: 'MEASUREMENT_SEGMENT',
                itemId: item.id,
                segIdx,
                returnToDrawer: 'QUANTITIES',
              });
            }}
            onOpenEditDuctSpecs={(item) => {
              if (item.pageIndex !== currentPageIndex) {
                setCurrentPageIndex(item.pageIndex);
              }
              setSelectedId(item.id);
              focusMeasurementOnCanvas(item);
              handleOpenEditDuctMeta(item);
              if (viewportSize.width < 640) {
                setIsQuantitiesOpen(false);
              }
            }}
            onDeleteMeasurement={handleDeleteById}
            onClearScopeMeasurements={handleClearScopeMeasurements}
            onClose={() => {
              setDrawerHoveredMeasurementId(null);
              setIsQuantitiesOpen(false);
            }}
          />
        )}
      </div>

      {/* Bottom Precision Tool Rail (Single Row on Mobile + Assists Popover, Full 2-Group Rail on Desktop) */}
      <nav
        aria-label="Measurement Tools"
        className="relative z-30 flex items-center justify-between gap-1.5 border-t border-[#243040] bg-[#131A22] px-2 py-1.5 pb-safe sm:flex-wrap sm:gap-1.5 sm:px-2.5 sm:py-1.5"
      >
        <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto sm:flex-none sm:overflow-visible">
          {(
            [
              { mode: 'PAN', label: t.toolPan, icon: Hand, color: '#00E5FF', key: 'V' },
              { mode: 'SCALE', label: t.toolScale, icon: Ruler, color: '#FFB300', key: 'S' },
              { mode: 'DISTANCE', label: t.toolDistance, icon: Ruler, color: '#00E5FF', key: 'D' },
              { mode: 'CLEARANCE', label: t.toolClearance, icon: ArrowRightLeft, color: '#22D3EE', key: 'K' },
              { mode: 'DUCT', label: t.toolDuct, icon: Wind, color: '#F59E0B', key: 'G' },
              { mode: 'ANGLE', label: t.toolAngle, icon: Triangle, color: '#FB7185', key: 'A' },
              { mode: 'AREA', label: t.toolArea, icon: Pentagon, color: '#34D399', key: 'R' },
              { mode: 'NOTE', label: t.toolNote, icon: MessageSquare, color: '#A78BFA', key: 'N' },
            ] as const
          ).map(({ mode, label, icon: Icon, color, key }) => {
            const active = activeTool === mode;
            return (
              <button
                key={mode}
                type="button"
                data-testid={mode === 'DUCT' ? 'tool-duct-btn' : `tool-${mode.toLowerCase()}-btn`}
                aria-pressed={active}
                onClick={() => {
                  setActiveTool(mode);
                  resetDuctDraftState();
                  setLockedClearanceSource(null);
                  setDuctLeaderPickTarget(null);
                  setIsAiSelectOpen(false);
                  setIsAiTapMode(false);
                  setIsAiTraceMode(false);
                  setPendingQuickScale(null);
                  setSelectedId(null);
                  setIsScaleSelected(false);
                  setIsStyleMenuOpen(false);
                  setIsMobileAssistsOpen(false);
                  setIsHintDismissed(false);
                }}
                title={`${label} (${key})`}
                className={`flex min-h-[44px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 sm:min-h-0 sm:px-2 ${
                  active
                    ? 'bg-[#1B2430] text-[#F1F5F9]'
                    : 'border-transparent bg-transparent text-[#94A3B8] hover:bg-[#1B2430]/60 hover:text-[#F1F5F9]'
                }`}
                style={{
                  borderColor: active ? color : 'transparent',
                }}
              >
                <Icon
                  className="h-4 w-4 shrink-0"
                  style={{ color: active ? color : '#94A3B8' }}
                  aria-hidden="true"
                />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        {/* Mobile Assists & Line Style Compact Popover Trigger */}
        <button
          type="button"
          onClick={() => setIsMobileAssistsOpen((o) => !o)}
          aria-label={t.assistsLabel}
          aria-expanded={isMobileAssistsOpen}
          className={`flex min-h-[44px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 sm:hidden ${
            isMobileAssistsOpen
              ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
              : 'border-[#243040] bg-[#0B0F14] text-[#F1F5F9]'
          }`}
        >
          <SlidersHorizontal className="h-4 w-4 text-[#00E5FF]" aria-hidden="true" />
          <span
            className="h-2.5 w-2.5 rounded-full border border-white/40"
            style={{ backgroundColor: preferredStrokeColor }}
          />
        </button>

        {/* Desktop Inline Assists & Line Style */}
        <div className="hidden flex-wrap items-center gap-1 sm:flex">
          <button
            type="button"
            aria-pressed={snapEnabled}
            onClick={() => onUpdatePreferences({ snapEnabled: !snapEnabled })}
            title={`${t.snapLabel} (M)`}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              snapEnabled
                ? 'border-[#34D399]/60 bg-[#34D399]/10 text-[#34D399]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Magnet className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.snapLabel}</span>
          </button>

          <button
            type="button"
            data-testid="toggle-geometry-snap-btn"
            aria-pressed={geometrySnapEnabled}
            onClick={() => onUpdatePreferences({ geometrySnapEnabled: !geometrySnapEnabled })}
            title={`${t.snapGeometryLabel} (J)`}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              geometrySnapEnabled
                ? 'border-[#F59E0B]/70 bg-[#F59E0B]/15 text-[#F59E0B]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.snapGeometryLabel}</span>
          </button>

          <button
            type="button"
            aria-pressed={orthoEnabled || shiftHeld}
            onClick={() => onUpdatePreferences({ orthoEnabled: !orthoEnabled })}
            title={`${t.orthoLabel} (O / Shift)`}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              orthoEnabled || shiftHeld
                ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.orthoLabel}</span>
          </button>

          <button
            type="button"
            data-testid="toggle-common-angle-snap-btn"
            aria-pressed={commonAngleSnapEnabled}
            onClick={() =>
              onUpdatePreferences({ commonAngleSnapEnabled: !commonAngleSnapEnabled })
            }
            title={`${t.commonAngleSnapTitle} (±${angleSnapThreshold45Deg}° / ±${angleSnapThreshold90Deg}°)`}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              commonAngleSnapEnabled
                ? 'border-[#38BDF8]/60 bg-[#38BDF8]/12 text-[#38BDF8]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <CornerUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.commonAngleSnapLabel}</span>
          </button>

          <button
            type="button"
            aria-pressed={chainMode}
            onClick={() => onUpdatePreferences({ chainMode: !chainMode })}
            title={`${t.chainLabel} (C)`}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              chainMode
                ? 'border-[#FFB300]/60 bg-[#FFB300]/10 text-[#FFB300]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.chainLabel}</span>
          </button>

          <button
            type="button"
            aria-pressed={hoverMeasureEnabled}
            onClick={() => onUpdatePreferences({ hoverMeasureEnabled: !hoverMeasureEnabled })}
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              hoverMeasureEnabled
                ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Eye className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.hoverMeasureLabel}</span>
          </button>

          <button
            type="button"
            data-testid="toggle-labels-btn"
            aria-pressed={showMeasurementLabels}
            onClick={() =>
              onUpdatePreferences({ showMeasurementLabels: !showMeasurementLabels })
            }
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showMeasurementLabels
                ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Tag className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.allLabelsBtn}</span>
          </button>

          <button
            type="button"
            aria-pressed={showSegmentLengths}
            onClick={() =>
              onUpdatePreferences({ showSegmentLengths: !showSegmentLengths })
            }
            className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showSegmentLengths
                ? 'border-[#34D399]/50 bg-[#34D399]/10 text-[#34D399]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <span>{t.segmentEdgesLabel}</span>
          </button>

          <button
            type="button"
            aria-expanded={isStyleMenuOpen}
            onClick={() => setIsStyleMenuOpen((o) => !o)}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isStyleMenuOpen
                ? 'border-[#00E5FF] bg-[#1B2430] text-[#F1F5F9]'
                : 'border-[#243040] bg-[#0B0F14] text-[#F1F5F9] hover:border-[#00E5FF]/60'
            }`}
          >
            <Palette className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
            <span
              className="h-2.5 w-2.5 rounded-full border border-white/40"
              style={{ backgroundColor: preferredStrokeColor }}
            />
            <span>{t.lineStyleLabel}</span>
          </button>
        </div>

        {/* Mobile Assists & Style Popover */}
        {isMobileAssistsOpen && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-full inset-x-2 z-50 mb-2 mx-auto max-w-sm space-y-3 rounded-2xl border border-[#243040] bg-[#131A22] p-3.5 shadow-2xl sm:hidden"
          >
            <div className="flex items-center justify-between border-b border-[#243040] pb-2">
              <span className="text-xs font-semibold text-[#F1F5F9]">{t.assistsLabel}</span>
              <button
                type="button"
                aria-label={t.cancel}
                onClick={() => setIsMobileAssistsOpen(false)}
                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={snapEnabled}
                onClick={() => onUpdatePreferences({ snapEnabled: !snapEnabled })}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                  snapEnabled
                    ? 'border-[#34D399]/60 bg-[#34D399]/10 text-[#34D399]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
                }`}
              >
                <Magnet className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.snapLabel}</span>
              </button>
              <button
                type="button"
                aria-pressed={orthoEnabled || shiftHeld}
                onClick={() => onUpdatePreferences({ orthoEnabled: !orthoEnabled })}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                  orthoEnabled || shiftHeld
                    ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
                }`}
              >
                <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.orthoLabel}</span>
              </button>
              <button
                type="button"
                data-testid="mobile-toggle-common-angle-snap-btn"
                aria-pressed={commonAngleSnapEnabled}
                onClick={() =>
                  onUpdatePreferences({ commonAngleSnapEnabled: !commonAngleSnapEnabled })
                }
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                  commonAngleSnapEnabled
                    ? 'border-[#38BDF8]/60 bg-[#38BDF8]/12 text-[#38BDF8]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
                }`}
              >
                <CornerUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.commonAngleSnapLabel}</span>
              </button>
              <button
                type="button"
                aria-pressed={chainMode}
                onClick={() => onUpdatePreferences({ chainMode: !chainMode })}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                  chainMode
                    ? 'border-[#FFB300]/60 bg-[#FFB300]/10 text-[#FFB300]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
                }`}
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.chainLabel}</span>
              </button>
              <button
                type="button"
                aria-pressed={hoverMeasureEnabled}
                onClick={() => onUpdatePreferences({ hoverMeasureEnabled: !hoverMeasureEnabled })}
                className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                  hoverMeasureEnabled
                    ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.hoverMeasureLabel}</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={showMeasurementLabels}
                onClick={() =>
                  onUpdatePreferences({ showMeasurementLabels: !showMeasurementLabels })
                }
                className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                  showMeasurementLabels
                    ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
                }`}
              >
                <Tag className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.allLabelsBtn}</span>
              </button>
              <button
                type="button"
                aria-pressed={showSegmentLengths}
                onClick={() => onUpdatePreferences({ showSegmentLengths: !showSegmentLengths })}
                className={`flex min-h-[40px] items-center justify-center rounded-lg border px-2 text-xs font-medium ${
                  showSegmentLengths
                    ? 'border-[#34D399]/50 bg-[#34D399]/10 text-[#34D399]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
                }`}
              >
                {t.segmentEdgesLabel}
              </button>
            </div>

            <button
              type="button"
              data-testid="mobile-toggle-geometry-snap-btn"
              aria-pressed={geometrySnapEnabled}
              onClick={() => onUpdatePreferences({ geometrySnapEnabled: !geometrySnapEnabled })}
              className={`flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold ${
                geometrySnapEnabled
                  ? 'border-[#F59E0B]/70 bg-[#F59E0B]/15 text-[#F59E0B]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
              }`}
            >
              <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.snapGeometryLabel}</span>
            </button>

            <div className="space-y-2.5 border-t border-[#243040] pt-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[#94A3B8]">{t.lineColorLabel}</span>
                <div className="flex items-center gap-2">
                  {LINE_COLOR_PALETTE.map((hex) => {
                    const active = preferredStrokeColor === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onUpdatePreferences({ preferredStrokeColor: hex })}
                        aria-label={t.colorNames[hex] ?? hex}
                        className={`h-6 w-6 rounded-full border transition-transform ${
                          active
                            ? 'scale-110 border-white ring-2 ring-white/40'
                            : 'border-[#243040]'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {STROKE_WIDTH_OPTIONS.map((wVal, idx) => {
                  const active = preferredStrokeWidth === wVal;
                  const wLabel =
                    idx === 0 ? t.widthThin : idx === 1 ? t.widthStandard : t.widthBold;
                  return (
                    <button
                      key={wVal}
                      type="button"
                      onClick={() => onUpdatePreferences({ preferredStrokeWidth: wVal })}
                      className={`min-h-[38px] rounded-lg border px-2 py-1 text-xs font-medium ${
                        active
                          ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                          : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
                      }`}
                    >
                      {wLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Desktop Floating Default Line Style Popover */}
        {isStyleMenuOpen && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute bottom-14 end-3 z-40 hidden w-64 rounded-xl border border-[#243040] bg-[#131A22]/98 p-3.5 shadow-2xl backdrop-blur-sm sm:block"
          >
            <div className="mb-2.5 flex items-center justify-between border-b border-[#243040] pb-2">
              <span className="text-xs font-semibold text-[#F1F5F9]">{t.lineStyleLabel}</span>
              <button
                type="button"
                aria-label={t.cancel}
                onClick={() => setIsStyleMenuOpen(false)}
                className="rounded p-0.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <div className="mb-1.5 text-[11px] text-[#94A3B8]">{t.lineColorLabel}</div>
                <div className="flex items-center gap-2">
                  {LINE_COLOR_PALETTE.map((hex) => {
                    const active = preferredStrokeColor === hex;
                    return (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onUpdatePreferences({ preferredStrokeColor: hex })}
                        aria-label={t.colorNames[hex] ?? hex}
                        className={`h-5 w-5 rounded-full border transition-transform ${
                          active
                            ? 'scale-110 border-white ring-2 ring-white/40'
                            : 'border-[#243040] hover:scale-105'
                        }`}
                        style={{ backgroundColor: hex }}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] text-[#94A3B8]">{t.lineWidthLabel}</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {STROKE_WIDTH_OPTIONS.map((wVal, idx) => {
                    const active = preferredStrokeWidth === wVal;
                    const wLabel =
                      idx === 0 ? t.widthThin : idx === 1 ? t.widthStandard : t.widthBold;
                    return (
                      <button
                        key={wVal}
                        type="button"
                        onClick={() => onUpdatePreferences({ preferredStrokeWidth: wVal })}
                        className={`rounded-lg border px-2 py-1 text-xs font-medium transition-colors ${
                          active
                            ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                            : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {wLabel}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </nav>

      {/* Custom Calibration Modal */}
      {pendingCalModal && renderedPage && (
        <CalibrationModal
          isOpen={true}
          language={language}
          pageCount={project.pageCount}
          applyToAllPages={applyScaleToAllPages}
          p1={pendingCalModal.p1}
          p2={pendingCalModal.p2}
          pageWidthPx={renderedPage.width}
          pageHeightPx={renderedPage.height}
          initialLength={
            pendingCalModal.isEditExisting && currentCalibration
              ? currentCalibration.realLength
              : preferences.lastReferenceLength
          }
          initialUnit={
            pendingCalModal.isEditExisting && currentCalibration
              ? currentCalibration.unit
              : preferences.lastReferenceUnit ?? displayUnit
          }
          onConfirm={(len, unit, applyAll) =>
            applyScaleValues(pendingCalModal.p1, pendingCalModal.p2, len, unit, applyAll)
          }
          onClearScale={
            pendingCalModal.isEditExisting
              ? () => handleClearCalibration(applyScaleToAllPages)
              : undefined
          }
          onCancel={() => setPendingCalModal(null)}
        />
      )}

      {/* Export Modal */}
      <ExportModal
        isOpen={isExportOpen}
        language={language}
        project={{ ...project, pageCount: effectivePageCount }}
        currentPageIndex={currentPageIndex}
        displayUnit={displayUnit}
        hiddenLayerIndices={hiddenLayerIndices}
        darkTheme={cadDarkMode}
        isExporting={isExporting}
        onExport={handleExport}
        onClose={() => setIsExportOpen(false)}
      />

      {/* Multi-Floor / Multi-Page Blueprint Navigator Modal */}
      <PageNavigatorModal
        isOpen={isPageNavOpen}
        doc={doc}
        pageCount={effectivePageCount}
        currentPageIndex={currentPageIndex}
        language={language}
        calibrations={calibrations}
        measurements={measurements}
        pageTitles={pageTitles}
        onSelectPage={(idx) => setCurrentPageIndex(idx)}
        onClose={() => setIsPageNavOpen(false)}
      />

      {/* Organized Tabbed Workspace Settings Panel */}
      <WorkspaceSettingsPanel
        isOpen={isDisplayMenuOpen}
        activeTab={settingsActiveTab}
        onChangeTab={setSettingsActiveTab}
        language={language}
        displayUnit={displayUnit}
        preferences={preferences}
        clearanceLaserMode={clearanceLaserMode}
        onUpdatePreferences={onUpdatePreferences}
        onChangeClearanceLaserMode={handleChangeClearanceLaserMode}
        onChangeUnit={onChangeUnit}
        onToggleLanguage={onToggleLanguage}
        onOpenShortcuts={() => setIsCommandsOpen(true)}
        onOpenDuctGuideline={
          renderedPage && (renderedPage.vectorSegments.length > 0 || dwgLayers.length > 0)
            ? () => {
                setIsLayersOpen(false);
                setIsQuantitiesOpen(false);
                setRequestedDuctTab('GUIDELINE');
                setIsDuctOrderOpen(true);
              }
            : undefined
        }
        onClose={() => setIsDisplayMenuOpen(false)}
      />
    </div>
  );
};
