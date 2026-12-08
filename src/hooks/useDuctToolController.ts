import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppLanguage,
  CadLayerInfo,
  CadTextAnnotation,
  DetectedDuctFitting,
  DuctAttachedSymbol,
  DuctCorridorBoundary,
  DuctElevationRef,
  DuctFittingGroupRow,
  DuctGaugeGuidelineConfig,
  DuctLayerSizeGroupRow,
  DuctLeaderTagLink,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSnapMode,
  DuctVertexEvent,
  DuctVertexFittingType,
  DuctWallMode,
  GiantDuctTraceResult,
  HvacSystemCategory,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  Project,
  RenderedPage,
  SmartDetectedDuctLine,
  SmartDetectedHvacSymbol,
  SmartDuctAiAssistResponse,
  SmartViewportDuctScan,
  SnapResult,
  SymbolMatchResult,
  ToolMode,
  UserPreferences,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  computePolylineMetrics,
  computeViewportNormBounds,
  convertLength,
  formatNumeric,
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from '../utils/geometry';
import {
  analyzeDuctDraftPath,
  buildSmartDuctMeasurementLabel,
  CadArcElbowHit,
  CadViewportElbowHighlight,
  centerlineToHeelRadiusMm,
  computeElbowArcLengthMm,
  getEffectiveElbowWidthMm,
  heelToCenterlineRadiusMm,
  refineDuctRunWithCadGeometry,
  scanCadElbowsInViewport,
  solveArcApexFromRadius,
} from '../utils/smartDuctPathEngine';
import {
  classifyHvacLayerSystem,
  extractVectorSegmentsFromGpuBuffers,
  isLikelyDuctLayer,
  traceGiantDuctLine,
} from '../utils/hvacDuctTakeoff';
import {
  findMatchingSymbolsAcrossDrawing,
  scanBulkDuctPolylinesAndCenterlines,
} from '../utils/hvacFittingsAndSizesEngine';
import { buildBranchForkDraft } from '../utils/hvacBranchTreeEngine';
import { traceDuctZoneNetwork } from '../utils/hvacZoneNetworkEngine';
import { resolveOneClickCorridorAdvance } from '../utils/hvacSmartSnapGuide';
import {
  ActiveDuctZoneState,
  applyCalloutToActiveDuctZone,
  AutoPromotedTransitionInfo,
  buildReducerContinueTransition,
  buildSegmentSpecFromActiveZone,
  createActiveDuctZoneFromMeta,
  formatMmForUnit,
  hasZoneSizeChanged,
  MainDuctSizeSnapshot,
  overlayLiveMainDraftMetaOnDuctMeta,
  propagateMainDuctSizeToSegments,
  reconcileDuctRunTransitions,
  ReconcileTriggerKind,
  resolveDuctCalloutTargetAction,
  resolveInLineReducerSegmentTransition,
  shouldPreferPreviousBridgeReducerOverCurrentSegment,
} from '../utils/ductSnapAndReducer';
import {
  detectLocalSegmentDuctInfo,
  remapDuctSegmentsOnDelete,
  sanitizeDuctSegmentsList,
} from '../utils/ductMainLineSegments';
import { cfmToLps, lpsToCfm } from '../utils/hvacSectionSizingEngine';
import {
  hasNumericDuctSpec,
  ParsedHvacCalloutInfo,
  parseHvacCalloutTexts,
  readDuctTagInBox,
  readDuctTagOrLeaderAtClick,
} from '../utils/hvacLeaderTagEngine';
import {
  findNearbySymbolsForDuctPath,
  mergeAiSmartScanIntoViewport,
  scanViewportSmartDuctsAndSymbols,
  traceLineWithConnectedBranches,
} from '../utils/smartDuctViewportEngine';
import {
  getDuctLineCounterSummary,
  getNextDuctLineNumber,
  listUniqueOptionGroups,
} from '../utils/ductOrderGroups';
import {
  updateDuctMeasurementMainLine,
  updateDuctMeasurementSegment,
} from '../utils/quantitiesDuctSummary';
import { computeEffectiveDuctHiddenLayers, getHiddenLayerSetKey } from '../utils/ductLayerFilter';
import { DwgScene, renderDwgSceneToCanvas } from '../utils/dwgEngine';
import type { LiveAimStore } from '../utils/liveAimStore';
import type { DuctDrawerTab } from '../components/DuctOrderDrawer';
import type { DuctMeasurementUpdatePayload, FocusPointsTarget } from '../components/QuantitiesDrawer';
import type { ReducerEndMetaState, SmartDuctDraftMetaState } from '../components/SmartDuctRunHud';

const DUCT_TOOL_COLOR = '#F59E0B';

export interface FocusedVertexState {
  scope: 'DRAFT' | 'MEASUREMENT';
  itemId?: string;
  vertexIndex: number;
}

export interface DuctLeaderPickTargetState {
  mode:
    | 'DRAFT_MAIN'
    | 'DRAFT_SEGMENT'
    | 'MEASUREMENT_SEGMENT'
    | 'MEASUREMENT_LABEL'
    | 'MEASUREMENT_DRAFT_LABEL';
  itemId?: string;
  segIdx?: number;
  returnToDrawer?: 'QUANTITIES' | 'DUCT_ORDER';
}

export interface UseDuctToolControllerParams {
  projectId: string;
  sourceType?: Project['sourceType'];
  currentPageIndex: number;
  setCurrentPageIndex: (pageIdx: number) => void;
  renderedPage: RenderedPage | null;
  activeDwgScene?: DwgScene;
  dwgLayers: CadLayerInfo[];
  hiddenLayerIndices: ReadonlySet<number>;
  cadTextAnnotationsList: CadTextAnnotation[];
  currentCalibration?: PageCalibration;
  calibrations: Record<number, PageCalibration>;
  displayUnit: MeasurementUnit;
  ductDimUnit: 'mm' | 'cm';
  language: AppLanguage;
  preferredStrokeWidth: number;
  activeTool: ToolMode;
  setActiveTool: (tool: ToolMode) => void;
  draftPoints: NormalizedPoint[];
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  measurements: MeasurementItem[];
  setMeasurements: React.Dispatch<React.SetStateAction<MeasurementItem[]>>;
  currentPageMeasurements: MeasurementItem[];
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsScaleSelected: React.Dispatch<React.SetStateAction<boolean>>;
  focusedVertex: FocusedVertexState | null;
  setFocusedVertex: React.Dispatch<React.SetStateAction<FocusedVertexState | null>>;
  handleDeleteVertex: (scope: 'DRAFT' | 'MEASUREMENT', vertexIndex: number, itemId?: string) => void;
  viewportSize: { width: number; height: number };
  pan: { x: number; y: number };
  zoom: number;
  cadHydrationRev: number;
  cadDarkMode: boolean;
  cadLineWeight: number;
  isCoarsePointer: boolean;
  isMobileProfile: boolean;
  pendingQuickScale: { p1: NormalizedPoint; p2: NormalizedPoint } | null;
  ductSnapMode: DuctSnapMode;
  ductGaugeGuideline: DuctGaugeGuidelineConfig | null;
  ductInsulationEnabled: boolean;
  ductInsulationThicknessMm: number;
  ductSheetWidthM?: number;
  ductSheetLengthM?: number;
  setIsQuantitiesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsDuctOrderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setHoveredLayerIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setRequestedDuctTab: React.Dispatch<React.SetStateAction<DuctDrawerTab | null>>;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  pushUndoSnapshot: () => void;
  commitPolylineDistance: (
    points: NormalizedPoint[],
    customLabel?: string,
    overrideColor?: string,
    ductMeta?: DuctRunMetadata
  ) => string | null | undefined;
  showToast: (msg: string, action?: { label: string; layerIndex: number } | null) => void;
  getLayerLabel: (layerIndex?: number) => string;
  getFastRecognitionPool: (
    seedNorm: NormalizedPoint,
    hiddenLayerIndicesOverride?: ReadonlySet<number>
  ) => PdfVectorSegment[];
  focusMeasurementOnCanvas: (item: MeasurementItem, focusTarget?: FocusPointsTarget) => void;
  handlePanToNormalized: (xNorm: number, yNorm: number) => void;
  handleAiSnapDucts: () => Promise<void>;
  handleAiScanViewShapes: (mode?: 'ALL' | 'SHAPES' | 'FITTINGS') => Promise<void>;
  liveAimStore: LiveAimStore;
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
}

export function useDuctToolController(params: UseDuctToolControllerParams) {
  const {
    projectId,
    sourceType,
    currentPageIndex,
    setCurrentPageIndex,
    renderedPage,
    activeDwgScene,
    dwgLayers,
    hiddenLayerIndices,
    cadTextAnnotationsList,
    currentCalibration,
    calibrations,
    displayUnit,
    ductDimUnit,
    language,
    preferredStrokeWidth,
    activeTool,
    setActiveTool,
    draftPoints,
    setDraftPoints,
    measurements,
    setMeasurements,
    currentPageMeasurements,
    setSelectedId,
    setIsScaleSelected,
    focusedVertex,
    setFocusedVertex,
    handleDeleteVertex,
    viewportSize,
    pan,
    zoom,
    cadHydrationRev,
    cadDarkMode,
    cadLineWeight,
    isCoarsePointer,
    isMobileProfile,
    pendingQuickScale,
    ductSnapMode,
    ductGaugeGuideline,
    ductInsulationEnabled,
    ductInsulationThicknessMm,
    ductSheetWidthM,
    ductSheetLengthM,
    setIsQuantitiesOpen,
    setIsDuctOrderOpen,
    setHoveredLayerIndex,
    setRequestedDuctTab,
    onUpdatePreferences,
    pushUndoSnapshot,
    commitPolylineDistance,
    showToast,
    getLayerLabel,
    getFastRecognitionPool,
    focusMeasurementOnCanvas,
    handlePanToNormalized,
    handleAiSnapDucts,
    handleAiScanViewShapes,
    liveAimStore,
    touchAimStateRef,
    ductBoxMarqueeRef,
    tagReadMarqueeRef,
  } = params;

  const t = TRANSLATIONS[language];

  // Smart Point-to-Point & CAD Layer Filter State
  const [ductDrawMode, setDuctDrawMode] = useState<'P2P' | 'AUTO'>('P2P');
  const [ductPlacementMode, setDuctPlacementMode] = useState<DuctPlacementMode>('STRAIGHT');
  const [pendingArcApex, setPendingArcApex] = useState<NormalizedPoint | null>(null);
  const [draftSegmentCurves, setDraftSegmentCurves] = useState<DuctSegmentCurve[]>([]);
  const [reducerEndMeta, setReducerEndMeta] = useState<ReducerEndMetaState>({
    widthMm: '',
    heightMm: '',
    diameterMm: '',
    reducerAlignment: 'MIDDLE',
    eccentricSide: 'CENTER',
  });
  const [ductTargetLayerIndices, setDuctTargetLayerIndices] = useState<number[] | null>(null);
  const [isPickingDuctLayer, setIsPickingDuctLayer] = useState(false);

  const [isDuctBoxScanMode, setIsDuctBoxScanMode] = useState(false);
  const [ductMarqueePurpose, setDuctMarqueePurpose] = useState<'SCAN' | 'ZONE_NETWORK'>('SCAN');
  const [ductBoxMarqueeRect, setDuctBoxMarqueeRect] = useState<NormalizedRect | null>(null);
  const [latestScanLayerSizeGroups, setLatestScanLayerSizeGroups] = useState<
    DuctLayerSizeGroupRow[]
  >([]);
  const [latestScanSummaryText, setLatestScanSummaryText] = useState<string | null>(null);
  const [ductStopAtCrossLines, setDuctStopAtCrossLines] = useState(true);
  const [editingDuctMeasurementId, setEditingDuctMeasurementId] = useState<string | null>(null);
  const [ductHudSheetSignal, setDuctHudSheetSignal] = useState(0);
  const [focusDuctSizeSignal, setFocusDuctSizeSignal] = useState(0);

  const [ductDraftMeta, setDuctDraftMeta] = useState<SmartDuctDraftMetaState>({
    mainLineName: '',
    optionGroup: '',
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    widthMm: '',
    heightMm: '',
    diameterMm: '',
    elevationMm: '',
    elevationRef: 'CL',
    cfm: '',
    notes: '',
    elbowRadiusMode: 'CENTERLINE',
    defaultElbowRadiusMm: '',
  });
  const [ductDraftSegments, setDuctDraftSegments] = useState<DuctSegmentSpec[]>([]);
  const [activeDuctZone, setActiveDuctZone] = useState<ActiveDuctZoneState>(() =>
    createActiveDuctZoneFromMeta({ shape: 'RECTANGULAR' })
  );
  const [autoReducerOnDuctZoneChange, setAutoReducerOnDuctZoneChange] = useState<boolean>(true);
  const [focusedDuctSegmentIndex, setFocusedDuctSegmentIndex] = useState<number | null>(null);
  const [segmentFocusScrollSignal, setSegmentFocusScrollSignal] = useState<number>(0);
  const [quickEditSegPopover, setQuickEditSegPopover] = useState<{
    segIdx: number;
    clientX: number;
    clientY: number;
  } | null>(null);
  const [aiReadingSegmentIndex, setAiReadingSegmentIndex] = useState<number | null>(null);
  const [ductVertexOverrides, setDuctVertexOverrides] = useState<
    Record<number, Partial<DuctVertexEvent>>
  >({});
  const [isAiReadingDuctRun, setIsAiReadingDuctRun] = useState(false);
  const [aiReadDuctError, setAiReadDuctError] = useState<string | null>(null);
  const [aiReadDuctSummary, setAiReadDuctSummary] = useState<string | null>(null);
  const [smartOverlayFilters, setSmartOverlayFilters] = useState<{
    lines: boolean;
    symbols: boolean;
    tags: boolean;
  }>({ lines: true, symbols: true, tags: true });
  const [ductShapeManuallyLocked, setDuctShapeManuallyLocked] = useState(false);
  const [ductSystemManuallySet, setDuctSystemManuallySet] = useState(false);
  const [smartViewportScan, setSmartViewportScan] = useState<SmartViewportDuctScan | null>(null);
  const [smartScanAiOverlay, setSmartScanAiOverlay] = useState<{
    ductLines: SmartDetectedDuctLine[];
    symbols: SmartDetectedHvacSymbol[];
    summary?: string;
  } | null>(null);
  const [isSmartAiScanning, setIsSmartAiScanning] = useState(false);
  const [draftAttachedSymbols, setDraftAttachedSymbols] = useState<DuctAttachedSymbol[]>([]);
  const [ductLeaderPickTarget, setDuctLeaderPickTarget] =
    useState<DuctLeaderPickTargetState | null>(null);
  const [tagReadMarqueeRect, setTagReadMarqueeRect] = useState<NormalizedRect | null>(null);
  const [isAiReadingLeader, setIsAiReadingLeader] = useState(false);
  const [activeLeaderTether, setActiveLeaderTether] = useState<DuctLeaderTagLink | null>(null);
  const [ductFlowUnitSignal, setDuctFlowUnitSignal] = useState<{
    unit: 'CFM' | 'LS';
    lps?: number;
    seq: number;
  } | null>(null);
  const [viewportCadElbows, setViewportCadElbows] = useState<CadViewportElbowHighlight[]>([]);

  // Duct Order & Takeoff Fitting Highlight State
  const [ductSystemFilter, setDuctSystemFilter] = useState<HvacSystemCategory | 'ALL'>('ALL');
  const [isolatedSystem, setIsolatedSystem] = useState<HvacSystemCategory | null>(null);
  const [highlightedFittingGroup, setHighlightedFittingGroup] =
    useState<DuctFittingGroupRow | null>(null);
  const [focusedFittingTarget, setFocusedFittingTarget] = useState<{
    groupKey: string;
    itemId: string;
    center: NormalizedPoint;
  } | null>(null);
  const [isSymbolMatchMode, setIsSymbolMatchMode] = useState(false);
  const [symbolMatchResult, setSymbolMatchResult] = useState<SymbolMatchResult | null>(null);

  const liveDuctLineInfoRef = useRef<DuctLineInfoSnapshot | null>(null);

  // Reset DUCT target layer selection when switching project or DWG scene
  useEffect(() => {
    setDuctTargetLayerIndices(null);
  }, [projectId, activeDwgScene]);

  const effectiveDuctHiddenLayerIndices = useMemo(
    () =>
      computeEffectiveDuctHiddenLayers(dwgLayers, hiddenLayerIndices, ductTargetLayerIndices),
    [dwgLayers, hiddenLayerIndices, ductTargetLayerIndices]
  );
  const effectiveDuctHiddenLayerKey = useMemo(
    () => getHiddenLayerSetKey(effectiveDuctHiddenLayerIndices),
    [effectiveDuctHiddenLayerIndices]
  );

  const handleChangeDuctSnapMode = useCallback(
    (mode: DuctSnapMode) => {
      onUpdatePreferences({ ductSnapMode: mode });
      if (mode !== 'CAD') {
        liveAimStore.setState({ hoveredCenterline: null, hoveredDuctGuide: null });
      }
      if (mode === 'FREE') {
        liveAimStore.setState({ hoveredCadArc: null, hoveredCadElbow: null });
      }
    },
    [onUpdatePreferences, liveAimStore]
  );

  const handleChangeDuctPlacementMode = useCallback(
    (mode: DuctPlacementMode) => {
      setDuctPlacementMode(mode);
      if (mode !== 'ELBOW_ARC') setPendingArcApex(null);
      if (mode === 'REDUCER' && !editingDuctMeasurementId) {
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
    },
    [editingDuctMeasurementId, activeDuctZone]
  );

  const handleChangeReducerEndMeta = useCallback(
    (patch: Partial<ReducerEndMetaState>) => {
      setReducerEndMeta((prev) => ({
        ...prev,
        ...patch,
        ...(patch.reducerAlignment !== undefined ? { hasExplicitAlignment: true } : {}),
      }));
      if (!editingDuctMeasurementId) {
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
          ...(patch.eccentricSide !== undefined ? { eccentricSide: patch.eccentricSide } : {}),
          isOverriddenFromMain: true,
        }));
      }
    },
    [editingDuctMeasurementId]
  );

  const editingDuctMeasurement = useMemo(
    () =>
      editingDuctMeasurementId
        ? (currentPageMeasurements.find((m) => m.id === editingDuctMeasurementId) ?? null)
        : null,
    [editingDuctMeasurementId, currentPageMeasurements]
  );

  const editingLiveDuctMeta = useMemo(() => {
    if (!editingDuctMeasurement?.ductMeta) return null;
    const saved = editingDuctMeasurement.ductMeta;
    const wNum = Number(ductDraftMeta.widthMm);
    const hNum = Number(ductDraftMeta.heightMm);
    const dNum = Number(ductDraftMeta.diameterMm);
    const elNum = Number(ductDraftMeta.elevationMm);
    const cfmNum = Number(ductDraftMeta.cfm);
    return overlayLiveMainDraftMetaOnDuctMeta(saved, {
      shape: ductDraftMeta.shape,
      widthMm: Number.isFinite(wNum) && wNum > 0 ? Math.round(wNum) : saved.widthMm,
      heightMm: Number.isFinite(hNum) && hNum > 0 ? Math.round(hNum) : saved.heightMm,
      diameterMm: Number.isFinite(dNum) && dNum > 0 ? Math.round(dNum) : saved.diameterMm,
      elevationMm:
        ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(elNum)
          ? Math.round(elNum)
          : undefined,
      elevationRef: ductDraftMeta.elevationRef ?? saved.elevationRef,
      cfm:
        ductDraftMeta.cfm.trim() !== '' && Number.isFinite(cfmNum) && cfmNum > 0
          ? Math.round(cfmNum)
          : undefined,
      mainLineName: ductDraftMeta.mainLineName.trim(),
      system: ductDraftMeta.system,
      notes: ductDraftMeta.notes.trim(),
    });
  }, [editingDuctMeasurement, ductDraftMeta]);

  const activeDuctPoints = useMemo(() => {
    if (editingDuctMeasurement) return editingDuctMeasurement.points;
    if (activeTool === 'DUCT') return draftPoints;
    return [];
  }, [editingDuctMeasurement, activeTool, draftPoints]);

  const ductLineCounter = useMemo(
    () =>
      getDuctLineCounterSummary(
        currentPageMeasurements,
        draftPoints.length,
        editingDuctMeasurementId
      ),
    [currentPageMeasurements, draftPoints.length, editingDuctMeasurementId]
  );

  const existingDuctOptionGroups = useMemo(
    () => listUniqueOptionGroups(currentPageMeasurements, language),
    [currentPageMeasurements, language]
  );

  const activeDuctCurves = useMemo<DuctSegmentCurve[]>(() => {
    if (editingDuctMeasurement) return editingDuctMeasurement.ductMeta?.segmentCurves ?? [];
    if (activeTool === 'DUCT') return draftSegmentCurves;
    return [];
  }, [editingDuctMeasurement, activeTool, draftSegmentCurves]);

  const activeDuctSegments = useMemo<DuctSegmentSpec[]>(() => {
    if (editingDuctMeasurement) {
      return editingLiveDuctMeta?.segments ?? editingDuctMeasurement.ductMeta?.segments ?? [];
    }
    if (activeTool === 'DUCT') return ductDraftSegments;
    return [];
  }, [editingDuctMeasurement, editingLiveDuctMeta, activeTool, ductDraftSegments]);

  const smartDuctAnalysis = useMemo(() => {
    if (!renderedPage || activeDuctPoints.length === 0) return null;
    if (activeTool !== 'DUCT' && !editingDuctMeasurement) return null;
    const widthNum = Number(ductDraftMeta.widthMm);
    const heightNum = Number(ductDraftMeta.heightMm);
    const diaNum = Number(ductDraftMeta.diameterMm);
    const elevNum = Number(ductDraftMeta.elevationMm);
    const cfmNum = Number(ductDraftMeta.cfm);
    const manualEventsList = Object.values(ductVertexOverrides).filter(
      (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined && ev.fittingType)
    );
    return analyzeDuctDraftPath({
      points: activeDuctPoints,
      aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
      calibration: currentCalibration,
      displayUnit,
      segments: renderedPage.vectorSegments,
      curvePrimitives: renderedPage.curvePrimitives,
      segmentCurves: activeDuctCurves,
      layers: dwgLayers,
      textAnnotations: cadTextAnnotationsList,
      spatialIndex: renderedPage.spatialIndex,
      hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
      manualEvents: manualEventsList,
      manualMeta: {
        mainLineName: ductDraftMeta.mainLineName.trim() || undefined,
        system: ductDraftMeta.system,
        shape: ductDraftMeta.shape,
        widthMm: Number.isFinite(widthNum) && widthNum > 0 ? widthNum : undefined,
        heightMm: Number.isFinite(heightNum) && heightNum > 0 ? heightNum : undefined,
        diameterMm: Number.isFinite(diaNum) && diaNum > 0 ? diaNum : undefined,
        elevationMm:
          ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(elevNum)
            ? elevNum
            : undefined,
        elevationRef: ductDraftMeta.elevationRef ?? 'CL',
        cfm: Number.isFinite(cfmNum) && cfmNum > 0 ? cfmNum : undefined,
        notes: ductDraftMeta.notes.trim() || undefined,
        elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
        segments: activeDuctSegments,
      },
    });
  }, [
    renderedPage,
    activeDuctPoints,
    activeTool,
    editingDuctMeasurement,
    ductDraftMeta,
    ductVertexOverrides,
    activeDuctCurves,
    activeDuctSegments,
    currentCalibration,
    displayUnit,
    dwgLayers,
    cadTextAnnotationsList,
    effectiveDuctHiddenLayerIndices,
  ]);

  const mergedDuctEvents = useMemo<DuctVertexEvent[]>(() => {
    if (activeDuctPoints.length === 0) return [];
    const autoByVertex = new Map<number, DuctVertexEvent>();
    for (const ev of smartDuctAnalysis?.autoEvents ?? []) {
      autoByVertex.set(ev.vertexIndex, ev);
    }
    return activeDuctPoints.map((_, idx) => {
      const ov = ductVertexOverrides[idx];
      const base = autoByVertex.get(idx) ?? {
        vertexIndex: idx,
        fittingType: 'NONE' as DuctVertexFittingType,
        detectedFromCad: false,
      };
      return ov ? { ...base, ...ov, vertexIndex: idx } : base;
    });
  }, [activeDuctPoints, smartDuctAnalysis, ductVertexOverrides]);

  const ductMainFallbackMeta = useMemo(() => {
    const w = Number(ductDraftMeta.widthMm);
    const h = Number(ductDraftMeta.heightMm);
    const d = Number(ductDraftMeta.diameterMm);
    const el = Number(ductDraftMeta.elevationMm);
    const cfm = Number(ductDraftMeta.cfm);
    return {
      shape: ductDraftMeta.shape,
      widthMm:
        (Number.isFinite(w) && w > 0 ? Math.round(w) : undefined) ??
        smartDuctAnalysis?.suggestedSize.widthMm,
      heightMm:
        (Number.isFinite(h) && h > 0 ? Math.round(h) : undefined) ??
        smartDuctAnalysis?.suggestedSize.heightMm,
      diameterMm:
        (Number.isFinite(d) && d > 0 ? Math.round(d) : undefined) ??
        smartDuctAnalysis?.suggestedSize.diameterMm,
      elevationMm:
        ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(el)
          ? Math.round(el)
          : undefined,
      elevationRef: ductDraftMeta.elevationRef ?? ('CL' as DuctElevationRef),
      cfm: Number.isFinite(cfm) && cfm > 0 ? Math.round(cfm) : undefined,
    };
  }, [
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.heightMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.elevationMm,
    ductDraftMeta.elevationRef,
    ductDraftMeta.cfm,
    smartDuctAnalysis?.suggestedSize.widthMm,
    smartDuctAnalysis?.suggestedSize.heightMm,
    smartDuctAnalysis?.suggestedSize.diameterMm,
  ]);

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
    ]
  );

  useEffect(() => {
    if (editingDuctMeasurementId || draftPoints.length >= 2 || activeDuctZone.isOverriddenFromMain) {
      return;
    }
    const nextRef = ductDraftMeta.elevationRef ?? 'CL';
    setActiveDuctZone((prev) => {
      if (
        prev.shape === ductDraftMeta.shape &&
        prev.widthMm === ductDraftMeta.widthMm &&
        prev.heightMm === ductDraftMeta.heightMm &&
        prev.diameterMm === ductDraftMeta.diameterMm &&
        prev.elevationMm === ductDraftMeta.elevationMm &&
        prev.elevationRef === nextRef &&
        prev.cfm === ductDraftMeta.cfm
      ) {
        return prev;
      }
      return {
        ...prev,
        shape: ductDraftMeta.shape,
        widthMm: ductDraftMeta.widthMm,
        heightMm: ductDraftMeta.heightMm,
        diameterMm: ductDraftMeta.diameterMm,
        elevationMm: ductDraftMeta.elevationMm,
        elevationRef: nextRef,
        cfm: ductDraftMeta.cfm,
      };
    });
  }, [
    editingDuctMeasurementId,
    draftPoints.length,
    activeDuctZone.isOverriddenFromMain,
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.heightMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.elevationMm,
    ductDraftMeta.elevationRef,
    ductDraftMeta.cfm,
  ]);

  const resetDuctDraftState = useCallback(() => {
    setDraftPoints([]);
    setDuctVertexOverrides({});
    setDraftSegmentCurves([]);
    setDuctDraftSegments([]);
    setFocusedDuctSegmentIndex(null);
    setQuickEditSegPopover(null);
    setAiReadingSegmentIndex(null);
    setPendingArcApex(null);
    setDuctPlacementMode('STRAIGHT');
    setFocusedVertex(null);
    setAiReadDuctError(null);
    setAiReadDuctSummary(null);
    setEditingDuctMeasurementId(null);
    setDuctSystemManuallySet(false);
    setDuctShapeManuallyLocked(false);
    setDraftAttachedSymbols([]);
    setActiveLeaderTether(null);
    setDuctLeaderPickTarget((prev) => (prev?.mode === 'MEASUREMENT_SEGMENT' ? prev : null));
    touchAimStateRef.current = null;
    liveAimStore.setState({
      hoveredCadArc: null,
      hoveredCadElbow: null,
      hoveredDuctGuide: null,
      touchAimState: null,
    });
    setDuctDraftMeta((prev) => {
      const next = {
        ...prev,
        mainLineName: '',
        optionGroup: '',
        parentRunId: undefined,
        branchVertexIndex: undefined,
        branchLabel: undefined,
      };
      setActiveDuctZone(createActiveDuctZoneFromMeta(next));
      return next;
    });
  }, [liveAimStore, setDraftPoints, setFocusedVertex, touchAimStateRef]);

  const applyDuctLineInfoToDraft = useCallback(
    (info: DuctLineInfoSnapshot | null | undefined, options?: { forceIfDetected?: boolean }) => {
      if (!info || draftPoints.length >= 2 || editingDuctMeasurementId) return;
      setDuctDraftMeta((prev) => {
        const next: SmartDuctDraftMetaState = { ...prev };
        let changed = false;

        if (!ductSystemManuallySet && info.systemInferredFromCad && info.system !== 'OTHER') {
          if (prev.system !== info.system) {
            next.system = info.system;
            changed = true;
          }
        }

        if (!ductShapeManuallyLocked && prev.shape !== info.shape && info.shapeSource !== 'MANUAL') {
          next.shape = info.shape;
          changed = true;
        }

        const manualLocked = prev.sizeTagSource === 'MANUAL';
        if (!manualLocked) {
          const hasExistingSize = Boolean(prev.widthMm || prev.diameterMm);
          const shouldApplySize =
            info.sizeSource !== 'NONE' &&
            (!hasExistingSize || (options?.forceIfDetected && info.sizeSource === 'CAD_TAG'));
          if (shouldApplySize) {
            if (!ductShapeManuallyLocked) {
              next.shape = info.shape;
            }
            if (info.shape === 'ROUND' || info.shape === 'FLEX') {
              if (info.diameterMm) next.diameterMm = String(info.diameterMm);
              next.widthMm = '';
              next.heightMm = '';
            } else {
              if (info.widthMm) next.widthMm = String(info.widthMm);
              if (info.heightMm) next.heightMm = String(info.heightMm);
              next.diameterMm = '';
            }
            next.sizeTagSource = info.sizeSource === 'CAD_TAG' ? 'AUTO_TEXT' : 'AUTO_WALL_WIDTH';
            changed = true;
          }
        }

        if (!prev.elevationMm && info.elevationMm !== undefined) {
          next.elevationMm = String(info.elevationMm);
          if (info.elevationRef) {
            next.elevationRef = info.elevationRef;
          }
          changed = true;
        } else if (
          (!prev.elevationRef || prev.elevationRef === 'CL') &&
          info.elevationRef &&
          info.elevationRef !== prev.elevationRef &&
          prev.elevationMm === String(info.elevationMm ?? '')
        ) {
          next.elevationRef = info.elevationRef;
          changed = true;
        }

        if (!prev.cfm && info.cfm !== undefined) {
          next.cfm = String(info.cfm);
          changed = true;
        }

        if (changed && draftPoints.length < 2 && !editingDuctMeasurementId) {
          setActiveDuctZone(createActiveDuctZoneFromMeta(next));
        }
        return changed ? next : prev;
      });
    },
    [ductSystemManuallySet, ductShapeManuallyLocked, draftPoints.length, editingDuctMeasurementId]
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
      if (patch.throatRadiusMm !== undefined && patch.arcRadiusMm === undefined && patch.heelRadiusMm === undefined) {
        if (Number.isFinite(patch.throatRadiusMm) && patch.throatRadiusMm > 0) {
          resolvedPatch.throatRadiusMm = Math.round(patch.throatRadiusMm);
          resolvedPatch.arcRadiusMm = centerlineToHeelRadiusMm(resolvedPatch.throatRadiusMm, effW);
          resolvedPatch.heelRadiusMm = centerlineToHeelRadiusMm(resolvedPatch.arcRadiusMm, effW);
        } else {
          resolvedPatch.throatRadiusMm = undefined;
          resolvedPatch.arcRadiusMm = undefined;
          resolvedPatch.heelRadiusMm = undefined;
        }
      } else if (patch.arcRadiusMm !== undefined && patch.heelRadiusMm === undefined) {
        if (Number.isFinite(patch.arcRadiusMm) && patch.arcRadiusMm > 0) {
          resolvedPatch.arcRadiusMm = Math.round(patch.arcRadiusMm);
          resolvedPatch.heelRadiusMm = centerlineToHeelRadiusMm(resolvedPatch.arcRadiusMm, effW);
          resolvedPatch.throatRadiusMm = heelToCenterlineRadiusMm(resolvedPatch.arcRadiusMm, effW);
        } else {
          resolvedPatch.arcRadiusMm = undefined;
          resolvedPatch.heelRadiusMm = undefined;
          resolvedPatch.throatRadiusMm = undefined;
        }
      } else if (patch.heelRadiusMm !== undefined && patch.arcRadiusMm === undefined) {
        if (Number.isFinite(patch.heelRadiusMm) && patch.heelRadiusMm > 0) {
          resolvedPatch.heelRadiusMm = Math.round(patch.heelRadiusMm);
          resolvedPatch.arcRadiusMm = heelToCenterlineRadiusMm(resolvedPatch.heelRadiusMm, effW);
          resolvedPatch.throatRadiusMm = heelToCenterlineRadiusMm(resolvedPatch.arcRadiusMm, effW);
        } else {
          resolvedPatch.heelRadiusMm = undefined;
          resolvedPatch.arcRadiusMm = undefined;
          resolvedPatch.throatRadiusMm = undefined;
        }
      }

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
            const existingCurve =
              prevCurves.find(
                (c) =>
                  c.kind === 'ELBOW_ARC' &&
                  (c.segmentIndex === vertexIndex - 1 || c.segmentIndex === vertexIndex)
              ) ?? null;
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
              resolvedPatch.heelArcLengthMm = computeElbowArcLengthMm(resolvedPatch.heelRadiusMm, nextDeg);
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
            const existingCurve =
              draftSegmentCurves.find(
                (c) =>
                  c.kind === 'ELBOW_ARC' &&
                  (c.segmentIndex === vertexIndex - 1 || c.segmentIndex === vertexIndex)
              ) ?? null;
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
              resolvedPatch.heelArcLengthMm = computeElbowArcLengthMm(resolvedPatch.heelRadiusMm, nextDeg);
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
        resolvedPatch.heelArcLengthMm = computeElbowArcLengthMm(resolvedPatch.heelRadiusMm, refDeg);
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
    [setFocusedVertex]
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
    [handleOpenEditDuctMeta, setIsScaleSelected, setSelectedId, viewportSize.width, viewportSize.height]
  );

  const placeDuctPointWithMode = useCallback(
    (
      pt: NormalizedPoint,
      arcHit: CadArcElbowHit | null,
      centerlineWidthIso?: number,
      stopBoundary?: DuctCorridorBoundary | null
    ) => {
      if (!renderedPage) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const prevLen = draftPoints.length;

      if (prevLen === 0 && liveDuctLineInfoRef.current) {
        applyDuctLineInfoToDraft(liveDuctLineInfoRef.current, { forceIfDetected: true });
      }

      const effectiveCenterlineWidthIso =
        centerlineWidthIso && centerlineWidthIso > 0
          ? centerlineWidthIso
          : arcHit?.inferredWidthIso;
      let resolvedInferredWidthMm: number | undefined = arcHit?.inferredWidthMm;
      if (
        effectiveCenterlineWidthIso &&
        effectiveCenterlineWidthIso > 0 &&
        !ductDraftMeta.widthMm &&
        ductDraftMeta.sizeTagSource !== 'MANUAL' &&
        currentCalibration
      ) {
        const mmPerH = getScaleFactorPerHeight(currentCalibration, 'mm');
        if (mmPerH && mmPerH > 0) {
          const estW =
            arcHit?.inferredWidthMm ??
            Math.round((effectiveCenterlineWidthIso * mmPerH) / 25) * 25;
          if (estW >= 100 && estW <= 3000) {
            resolvedInferredWidthMm = estW;
            setDuctDraftMeta((prev) =>
              prev.widthMm || prev.sizeTagSource === 'MANUAL'
                ? prev
                : { ...prev, widthMm: String(estW), sizeTagSource: 'AUTO_WALL_WIDTH' }
            );
          }
        }
      }

      const effWidthMm = getEffectiveElbowWidthMm({
        shape: ductDraftMeta.shape,
        widthMm:
          Number(ductDraftMeta.widthMm) > 0
            ? Number(ductDraftMeta.widthMm)
            : resolvedInferredWidthMm,
        diameterMm:
          Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined,
      });

      const defaultTargetInput = Number(ductDraftMeta.defaultElbowRadiusMm);
      const hasLockedRadius = Number.isFinite(defaultTargetInput) && defaultTargetInput > 0;
      const lockedClRadiusMm = hasLockedRadius
        ? ductDraftMeta.elbowRadiusMode === 'HEEL'
          ? heelToCenterlineRadiusMm(defaultTargetInput, effWidthMm)
          : Math.round(defaultTargetInput)
        : undefined;
      const lockedHeelRadiusMm = hasLockedRadius
        ? ductDraftMeta.elbowRadiusMode === 'HEEL'
          ? Math.round(defaultTargetInput)
          : centerlineToHeelRadiusMm(defaultTargetInput, effWidthMm)
        : undefined;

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
            activeDuctZone,
            ductMainFallbackMeta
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
      applyDuctLineInfoToDraft,
      computeDuctSegmentLengthsMeters,
      notifyAutoPromotedTransitions,
      showToast,
      t.ductArcSnappedNotice,
      t.ductReducerRecordedHint,
      setDraftPoints,
      setFocusedVertex,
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
            ? { ...m, label, ductMeta: finalMeta, color: DUCT_TOOL_COLOR }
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

    commitPolylineDistance(activeDuctPoints, label, DUCT_TOOL_COLOR, finalMeta);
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
    liveAimStore.setState({ hoveredCadArc: null, hoveredCadElbow: null });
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
    pushUndoSnapshot,
    setMeasurements,
    setFocusedVertex,
    commitPolylineDistance,
    showToast,
    t,
    liveAimStore,
  ]);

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

    commitPolylineDistance(
      activeDuctPoints,
      upstreamLabel,
      DUCT_TOOL_COLOR,
      upstreamMetaWithLine
    );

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
    liveAimStore.setState({ hoveredCadArc: null, hoveredCadElbow: null });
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
    commitPolylineDistance,
    setActiveTool,
    setDraftPoints,
    setFocusedVertex,
    showToast,
    t,
    liveAimStore,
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

      let committedParentId: string | null = editingDuctMeasurement?.id ?? null;
      if (editingDuctMeasurement) {
        pushUndoSnapshot();
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id === editingDuctMeasurement.id
              ? { ...m, label: parentLabel, ductMeta: parentMeta, color: DUCT_TOOL_COLOR }
              : m
          )
        );
      } else {
        committedParentId =
          commitPolylineDistance(
            activeDuctPoints,
            parentLabel,
            DUCT_TOOL_COLOR,
            parentMeta
          ) ?? null;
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
      pushUndoSnapshot,
      setMeasurements,
      commitPolylineDistance,
      setActiveTool,
      setDraftPoints,
      setFocusedVertex,
      showToast,
      t,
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
          : ductTargetLayerIndices && ductTargetLayerIndices.length > 0
            ? ductTargetLayerIndices
            : dwgLayers
                .filter((l) => !hiddenLayerIndices.has(l.index) && isLikelyDuctLayer(l.name))
                .map((l) => l.index);

      const targetLayerSet = targetLayers.length > 0 ? new Set(targetLayers) : undefined;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const { segments: candidateSegments } = extractVectorSegmentsFromGpuBuffers({
        gpuLineCoords: activeDwgScene?.gpuLineCoords,
        gpuLineLayers: activeDwgScene?.gpuLineLayers,
        gpuLineVertexCount: activeDwgScene?.gpuLineVertexCount,
        gpuBlockInstances: activeDwgScene?.blockInstances,
        fallbackSegments: renderedPage.vectorSegments,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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
        textAnnotations: cadTextAnnotationsList,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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
      ductTargetLayerIndices,
      dwgLayers,
      hiddenLayerIndices,
      effectiveDuctHiddenLayerIndices,
      activeDwgScene,
      cadTextAnnotationsList,
      currentCalibration,
      displayUnit,
      language,
      projectId,
      currentPageIndex,
      preferredStrokeWidth,
      pushUndoSnapshot,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      setIsDuctOrderOpen,
      showToast,
      t,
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
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
        boundsRect,
        aspectRatio: aspect,
        maxSegments: 45000,
      });

      const netRes = traceDuctZoneNetwork({
        boundsRect,
        segments: candidateSegments,
        curvePrimitives: renderedPage.curvePrimitives,
        layers: dwgLayers,
        textAnnotations: cadTextAnnotationsList,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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
          color: DUCT_TOOL_COLOR,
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
      effectiveDuctHiddenLayerIndices,
      dwgLayers,
      cadTextAnnotationsList,
      currentCalibration,
      projectId,
      currentPageIndex,
      language,
      preferredStrokeWidth,
      pushUndoSnapshot,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      setIsDuctOrderOpen,
      showToast,
      t,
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
        textAnnotations: cadTextAnnotationsList,
        spatialIndex: renderedPage.spatialIndex,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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
      commitPolylineDistance(hit.points, label, DUCT_TOOL_COLOR, finalMeta);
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
      cadTextAnnotationsList,
      effectiveDuctHiddenLayerIndices,
      ductDraftMeta.system,
      ductDraftMeta.shape,
      ductDraftMeta.widthMm,
      ductDraftMeta.heightMm,
      ductDraftMeta.diameterMm,
      ductDraftMeta.elbowRadiusMode,
      ductShapeManuallyLocked,
      language,
      commitPolylineDistance,
      showToast,
      t,
    ]
  );

  const mergedSmartViewport = useMemo(() => {
    const baseLines = smartViewportScan?.ductLines ?? [];
    const baseSymbols = smartViewportScan?.symbols ?? [];
    const aiLines = smartScanAiOverlay?.ductLines ?? [];
    const aiSymbols = smartScanAiOverlay?.symbols ?? [];
    const ductLines = aiLines.length > 0 ? [...baseLines, ...aiLines] : baseLines;
    const symbols = aiSymbols.length > 0 ? [...baseSymbols, ...aiSymbols] : baseSymbols;
    const shapeCounts = { RECTANGULAR: 0, ROUND: 0, FLEX: 0 };
    for (const l of ductLines) shapeCounts[l.shape]++;
    const symbolCounts = { DIFFUSER: 0, VAV: 0, FCU: 0, DAMPER: 0, REDUCER: 0, TEE: 0 };
    for (const s of symbols) symbolCounts[s.category]++;
    return { ductLines, symbols, shapeCounts, symbolCounts };
  }, [smartViewportScan, smartScanAiOverlay]);

  useEffect(() => {
    const aim = liveAimStore.getSnapshot();
    if (
      activeTool !== 'DUCT' ||
      !renderedPage ||
      aim.isPanningGesture ||
      aim.isGesturingFast ||
      pendingQuickScale
    ) {
      if (activeTool !== 'DUCT') {
        setSmartViewportScan(null);
        liveAimStore.setState({ hoveredSmartSymbol: null });
      }
      return;
    }

    const timer = window.setTimeout(() => {
      const visBounds = computeViewportNormBounds(
        pan.x,
        pan.y,
        zoom,
        viewportSize.width,
        viewportSize.height,
        renderedPage.width,
        renderedPage.height
      );
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const hasRawSegs = renderedPage.vectorSegments.length > 0;
      const scanSegs = hasRawSegs
        ? renderedPage.vectorSegments
        : extractVectorSegmentsFromGpuBuffers({
            gpuLineCoords: activeDwgScene?.gpuLineCoords,
            gpuLineLayers: activeDwgScene?.gpuLineLayers,
            gpuLineVertexCount: activeDwgScene?.gpuLineVertexCount,
            gpuBlockInstances: activeDwgScene?.blockInstances,
            fallbackSegments: [],
            hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
            boundsRect: {
              x: visBounds.minX,
              y: visBounds.minY,
              w: Math.max(0.05, visBounds.maxX - visBounds.minX),
              h: Math.max(0.05, visBounds.maxY - visBounds.minY),
            },
            aspectRatio: aspect,
            maxSegments: 4200,
          }).segments;

      const scanRes = scanViewportSmartDuctsAndSymbols({
        viewportBounds: visBounds,
        vectorSegments: scanSegs,
        spatialIndex: hasRawSegs ? renderedPage.spatialIndex : undefined,
        curvePrimitives: renderedPage.curvePrimitives,
        blockInstances: activeDwgScene?.blockInstances,
        layers: dwgLayers,
        textAnnotations: cadTextAnnotationsList,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
        calibration: currentCalibration,
        aspectRatio: aspect,
        language,
      });
      setSmartViewportScan(scanRes);
    }, 150);

    return () => window.clearTimeout(timer);
  }, [
    activeTool,
    renderedPage,
    pendingQuickScale,
    pan.x,
    pan.y,
    zoom,
    viewportSize.width,
    viewportSize.height,
    activeDwgScene,
    dwgLayers,
    cadTextAnnotationsList,
    effectiveDuctHiddenLayerIndices,
    effectiveDuctHiddenLayerKey,
    currentCalibration,
    language,
    cadHydrationRev,
    liveAimStore,
  ]);

  useEffect(() => {
    if (activeTool !== 'DUCT' || !renderedPage) {
      setViewportCadElbows((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    const aim = liveAimStore.getSnapshot();
    if (aim.isPanningGesture || aim.isGesturingFast || pendingQuickScale) {
      return;
    }

    const delayMs = isCoarsePointer || isMobileProfile ? 110 : 45;
    const timer = window.setTimeout(() => {
      const visBounds = computeViewportNormBounds(
        pan.x,
        pan.y,
        zoom,
        viewportSize.width,
        viewportSize.height,
        renderedPage.width,
        renderedPage.height
      );
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const hasRawSegs = renderedPage.vectorSegments.length > 0;
      const elbowSegs = hasRawSegs
        ? renderedPage.vectorSegments
        : extractVectorSegmentsFromGpuBuffers({
            gpuLineCoords: activeDwgScene?.gpuLineCoords,
            gpuLineLayers: activeDwgScene?.gpuLineLayers,
            gpuLineVertexCount: activeDwgScene?.gpuLineVertexCount,
            gpuBlockInstances: activeDwgScene?.blockInstances,
            fallbackSegments: [],
            hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
            boundsRect: {
              x: visBounds.minX,
              y: visBounds.minY,
              w: Math.max(0.05, visBounds.maxX - visBounds.minX),
              h: Math.max(0.05, visBounds.maxY - visBounds.minY),
            },
            aspectRatio: aspect,
            maxSegments: isMobileProfile ? 2600 : 4200,
          }).segments;
      const effW = getEffectiveElbowWidthMm({
        shape: ductDraftMeta.shape,
        widthMm: Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined,
        diameterMm:
          Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined,
      });
      const scanned = scanCadElbowsInViewport({
        curvePrimitives: renderedPage.curvePrimitives,
        vectorSegments: elbowSegs,
        layers: dwgLayers,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
        aspectRatio: aspect,
        calibration: currentCalibration,
        ductWidthMm: effW,
        radiusRef: ductDraftMeta.elbowRadiusMode,
        boundsNorm: visBounds,
        maxCount: isMobileProfile ? 65 : 120,
      });
      setViewportCadElbows(scanned);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    activeTool,
    renderedPage,
    pendingQuickScale,
    pan.x,
    pan.y,
    zoom,
    viewportSize.width,
    viewportSize.height,
    activeDwgScene,
    dwgLayers,
    effectiveDuctHiddenLayerIndices,
    effectiveDuctHiddenLayerKey,
    currentCalibration,
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.elbowRadiusMode,
    cadHydrationRev,
    isCoarsePointer,
    isMobileProfile,
    liveAimStore,
  ]);

  const activeRunNearbySymbols = useMemo(() => {
    if (!renderedPage || activeDuctPoints.length < 2 || mergedSmartViewport.symbols.length === 0) {
      return null;
    }
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const mmPerH = currentCalibration ? getScaleFactorPerHeight(currentCalibration, 'mm') : null;
    const wMm = Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : 400;
    const widthNormIso = mmPerH && mmPerH > 0 ? wMm / mmPerH : 0.012;
    return findNearbySymbolsForDuctPath({
      points: activeDuctPoints,
      symbols: mergedSmartViewport.symbols,
      aspectRatio: aspect,
      widthNormIso,
    });
  }, [
    renderedPage,
    activeDuctPoints,
    mergedSmartViewport.symbols,
    currentCalibration,
    ductDraftMeta.widthMm,
  ]);

  const handleCountMatchingSmartSymbol = useCallback(
    (sym: SmartDetectedHvacSymbol) => {
      if (!renderedPage) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const pageScreenH = Math.max(1, renderedPage.height * zoom);
      const pool = getFastRecognitionPool(sym.center, effectiveDuctHiddenLayerIndices);
      const searchSegs =
        renderedPage.vectorSegments.length > 0 ? renderedPage.vectorSegments : pool;
      const matchRes = findMatchingSymbolsAcrossDrawing({
        seedPoint: sym.center,
        aspectRatio: aspect,
        vectorSegments: searchSegs,
        curvePrimitives: renderedPage.curvePrimitives,
        blockInstances: activeDwgScene?.blockInstances,
        layers: dwgLayers,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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

      const sameCat = mergedSmartViewport.symbols.filter((s) => s.category === sym.category);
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
            system: s.system,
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
      effectiveDuctHiddenLayerIndices,
      language,
      mergedSmartViewport.symbols,
      showToast,
      t,
    ]
  );

  const handleAttachSymbolOrNearbyToRun = useCallback(
    (singleSym?: SmartDetectedHvacSymbol) => {
      if (!renderedPage || activeDuctPoints.length < 2) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const candidates = singleSym ? [singleSym] : mergedSmartViewport.symbols;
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
      mergedSmartViewport.symbols,
      editingDuctMeasurement,
      pushUndoSnapshot,
      setMeasurements,
      language,
      showToast,
      t,
    ]
  );

  const handleTraceFullLineWithBranches = useCallback(
    (seedPt?: NormalizedPoint) => {
      if (!renderedPage) return;
      const fallbackCenter: NormalizedPoint = {
        x: Math.max(0, Math.min(1, ((viewportSize.width / 2 - pan.x) / zoom) / renderedPage.width)),
        y: Math.max(0, Math.min(1, ((viewportSize.height / 2 - pan.y) / zoom) / renderedPage.height)),
      };
      const probe = seedPt ?? liveAimStore.getSnapshot().hoverNorm ?? fallbackCenter;
      if (!probe) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const pool = getFastRecognitionPool(probe, effectiveDuctHiddenLayerIndices);
      const spatial =
        pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
      const net = traceLineWithConnectedBranches({
        segments: pool,
        seedPoint: probe,
        aspectRatio: aspect,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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
          textAnnotations: cadTextAnnotationsList,
          spatialIndex: renderedPage.spatialIndex,
          hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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
          symbols: mergedSmartViewport.symbols,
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
          color: DUCT_TOOL_COLOR,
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
        color: DUCT_TOOL_COLOR,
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
      liveAimStore,
      viewportSize.width,
      viewportSize.height,
      pan.x,
      pan.y,
      zoom,
      getFastRecognitionPool,
      effectiveDuctHiddenLayerIndices,
      currentCalibration,
      ductStopAtCrossLines,
      getLayerLabel,
      displayUnit,
      dwgLayers,
      cadTextAnnotationsList,
      ductDraftMeta.system,
      ductDraftMeta.shape,
      ductDraftMeta.elbowRadiusMode,
      ductShapeManuallyLocked,
      mergedSmartViewport.symbols,
      language,
      projectId,
      currentPageIndex,
      preferredStrokeWidth,
      pushUndoSnapshot,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      showToast,
      t,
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
      if (sourceType === 'DWG' && activeDwgScene) {
        snapCanvas = renderDwgSceneToCanvas(
          activeDwgScene,
          cropW,
          cropH,
          { normX: roi.x, normY: roi.y, normW: roi.w, normH: roi.h },
          1.25,
          {
            darkTheme: cadDarkMode,
            lineWeight: cadLineWeight,
            hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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
          layerNames: dwgLayers
            .filter((l) => !effectiveDuctHiddenLayerIndices.has(l.index))
            .map((l) => l.name),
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
    sourceType,
    activeDwgScene,
    cadDarkMode,
    cadLineWeight,
    effectiveDuctHiddenLayerIndices,
    cadTextAnnotationsList,
    dwgLayers,
    language,
    showToast,
    t,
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
      if (editingDuctMeasurementId === id && payload.ductMeta) {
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
    [editingDuctMeasurementId, pushUndoSnapshot, setMeasurements]
  );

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
              ...(patch.mainLineName !== undefined ? { mainLineName: patch.mainLineName } : {}),
              ...(patch.optionGroup !== undefined ? { optionGroup: patch.optionGroup } : {}),
              ...(patch.exportStatus !== undefined ? { exportStatus: patch.exportStatus } : {}),
              ...('exportedAt' in patch ? { exportedAt: patch.exportedAt } : {}),
              ...(patch.lineNumber !== undefined ? { lineNumber: patch.lineNumber } : {}),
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
      setMeasurements,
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
          : getFastRecognitionPool(
              {
                x: (p1.x + p2.x) * 0.5,
                y: (p1.y + p2.y) * 0.5,
              },
              effectiveDuctHiddenLayerIndices
            );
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
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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
      effectiveDuctHiddenLayerIndices,
      showToast,
      t.ductSegCadNoTagNotice,
      language,
      handleUpdateDuctMeasurement,
    ]
  );

  const handleSnapDuctToStopLine = useCallback(
    (fallbackCrosshairGuide?: ReturnType<typeof liveAimStore.getSnapshot>['hoveredDuctGuide']) => {
      if (!renderedPage || activeTool !== 'DUCT' || ductDrawMode !== 'P2P') return;
      const guide = liveAimStore.getSnapshot().hoveredDuctGuide ?? fallbackCrosshairGuide ?? null;
      const advance = resolveOneClickCorridorAdvance(guide, draftPoints.length > 0);
      if (!guide || !advance) return;

      if (liveDuctLineInfoRef.current) {
        applyDuctLineInfoToDraft(liveDuctLineInfoRef.current, { forceIfDetected: true });
      }

      if (
        guide.widthNormIso > 0 &&
        !ductDraftMeta.widthMm &&
        ductDraftMeta.sizeTagSource !== 'MANUAL' &&
        currentCalibration
      ) {
        const mmPerH = getScaleFactorPerHeight(currentCalibration, 'mm');
        if (mmPerH && mmPerH > 0) {
          const estW = Math.round((guide.widthNormIso * mmPerH) / 25) * 25;
          if (estW >= 100 && estW <= 3000) {
            setDuctDraftMeta((prev) =>
              prev.widthMm || prev.sizeTagSource === 'MANUAL'
                ? prev
                : { ...prev, widthMm: String(estW), sizeTagSource: 'AUTO_WALL_WIDTH' }
            );
          }
        }
      }

      if (advance.kind === 'BOUNDED_SEGMENT') {
        const [p1, p2] = advance.points;
        const stop = guide.upcomingStop;
        const firstSegSpec = buildSegmentSpecFromActiveZone(
          0,
          activeDuctZone,
          ductMainFallbackMeta
        );
        if (firstSegSpec) {
          setDuctDraftSegments([firstSegSpec]);
        }
        setDraftPoints([p1, p2]);
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: 1 });
        if (stop && stop.kind === 'END_CAP') {
          setDuctVertexOverrides((prev) => ({
            ...prev,
            1: { vertexIndex: 1, segmentIndex: 0, fittingType: 'END_CAP', detectedFromCad: true },
          }));
        } else if (stop && stop.kind === 'OFFSET_STEP') {
          setDuctVertexOverrides((prev) => ({
            ...prev,
            1: {
              vertexIndex: 1,
              segmentIndex: 0,
              fittingType: 'OFFSET',
              angleDeg: 45,
              ...(guide.offsetJogPreview?.shiftMm && guide.offsetJogPreview.shiftMm >= 40
                ? { offsetDepthMm: guide.offsetJogPreview.shiftMm }
                : {}),
              detectedFromCad: true,
            },
          }));
        }
        return;
      }

      const [stopPt] = advance.points;
      placeDuctPointWithMode(stopPt, null, guide.widthNormIso, guide.upcomingStop);
    },
    [
      renderedPage,
      activeTool,
      ductDrawMode,
      liveAimStore,
      draftPoints.length,
      ductDraftMeta.widthMm,
      ductDraftMeta.sizeTagSource,
      currentCalibration,
      applyDuctLineInfoToDraft,
      activeDuctZone,
      ductMainFallbackMeta,
      setDraftPoints,
      setFocusedVertex,
      placeDuctPointWithMode,
    ]
  );

  const applyCadRefineToActiveDuctRun = useCallback(() => {
    if (!renderedPage || activeDuctPoints.length < 2) return null;
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const effW = getEffectiveElbowWidthMm({
      shape: ductDraftMeta.shape,
      widthMm:
        (Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined) ??
        smartDuctAnalysis?.suggestedSize.widthMm,
      diameterMm:
        (Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined) ??
        smartDuctAnalysis?.suggestedSize.diameterMm,
    });
    const refinePool =
      renderedPage.vectorSegments.length > 0
        ? renderedPage.vectorSegments
        : getFastRecognitionPool(activeDuctPoints[0], effectiveDuctHiddenLayerIndices);
    const refineSpatial =
      refinePool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;

    const refined = refineDuctRunWithCadGeometry({
      points: activeDuctPoints,
      segmentCurves: activeDuctCurves,
      events: mergedDuctEvents,
      segments: refinePool,
      curvePrimitives: renderedPage.curvePrimitives,
      hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
      spatialIndex: refineSpatial,
      calibration: currentCalibration,
      aspectRatio: aspect,
      ductWidthMm: effW,
      radiusRef: ductDraftMeta.elbowRadiusMode,
    });

    if (refined.inferredWidthMm && !ductDraftMeta.widthMm) {
      setDuctDraftMeta((prev) =>
        prev.widthMm
          ? prev
          : {
              ...prev,
              widthMm: String(refined.inferredWidthMm),
              sizeTagSource: 'AUTO_WALL_WIDTH',
            }
      );
    }

    if (editingDuctMeasurement) {
      pushUndoSnapshot();
      setMeasurements((prev) =>
        prev.map((m) =>
          m.id !== editingDuctMeasurement.id
            ? m
            : {
                ...m,
                points: refined.points,
                ductMeta: {
                  ...(m.ductMeta ?? {
                    system: ductDraftMeta.system,
                    shape: ductDraftMeta.shape,
                    events: [],
                  }),
                  segmentCurves: refined.segmentCurves,
                  events: refined.events,
                },
              }
        )
      );
    } else {
      setDraftPoints(refined.points);
      setDraftSegmentCurves(refined.segmentCurves);
    }

    const nextOv: Record<number, Partial<DuctVertexEvent>> = {};
    for (const ev of refined.events) {
      nextOv[ev.vertexIndex] = ev;
    }
    setDuctVertexOverrides(nextOv);
    return refined;
  }, [
    renderedPage,
    activeDuctPoints,
    activeDuctCurves,
    mergedDuctEvents,
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.system,
    ductDraftMeta.elbowRadiusMode,
    smartDuctAnalysis?.suggestedSize.widthMm,
    smartDuctAnalysis?.suggestedSize.diameterMm,
    getFastRecognitionPool,
    effectiveDuctHiddenLayerIndices,
    currentCalibration,
    editingDuctMeasurement,
    pushUndoSnapshot,
    setMeasurements,
    setDraftPoints,
  ]);

  const handleAutoAlignDuctRun = useCallback(() => {
    const refined = applyCadRefineToActiveDuctRun();
    if (!refined) return;
    showToast(t.ductAutoAlignNotice(refined.snappedVerticesCount, refined.detectedArcsCount));
  }, [applyCadRefineToActiveDuctRun, showToast, t]);

  const handleAiReadFocusedDuctRun = useCallback(
    async (targetSegIndex?: number) => {
      if (!renderedPage || activeDuctPoints.length < 2) return;
      const isSingleSegmentFocus =
        typeof targetSegIndex === 'number' &&
        Number.isInteger(targetSegIndex) &&
        targetSegIndex >= 0 &&
        targetSegIndex < activeDuctPoints.length - 1;
      setIsAiReadingDuctRun(true);
      setAiReadingSegmentIndex(isSingleSegmentFocus ? targetSegIndex : null);
      setAiReadDuctError(null);
      setAiReadDuctSummary(null);

      const refined = applyCadRefineToActiveDuctRun();
      const runPoints = refined?.points ?? activeDuctPoints;
      const runCurves = refined?.segmentCurves ?? activeDuctCurves;

      try {
        let minX = 1;
        let minY = 1;
        let maxX = 0;
        let maxY = 0;
        for (const p of runPoints) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
        const spanX = Math.max(0.08, maxX - minX);
        const spanY = Math.max(0.08, maxY - minY);
        const padX = Math.max(0.05, spanX * 0.35);
        const padY = Math.max(0.05, spanY * 0.35);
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
            Math.round(
              (cropW * (roi.h * renderedPage.height)) / Math.max(1, roi.w * renderedPage.width)
            )
          )
        );

        let snapCanvas: HTMLCanvasElement;
        if (sourceType === 'DWG' && activeDwgScene) {
          snapCanvas = renderDwgSceneToCanvas(
            activeDwgScene,
            cropW,
            cropH,
            { normX: roi.x, normY: roi.y, normW: roi.w, normH: roi.h },
            1.25,
            {
              darkTheme: cadDarkMode,
              lineWeight: cadLineWeight,
              hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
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

        const sctx = snapCanvas.getContext('2d');
        if (sctx) {
          const toCx = (nx: number) => ((nx - roi.x) / Math.max(1e-6, roi.w)) * cropW;
          const toCy = (ny: number) => ((ny - roi.y) / Math.max(1e-6, roi.h)) * cropH;
          sctx.save();
          sctx.strokeStyle = '#F59E0B';
          sctx.lineWidth = 4;
          sctx.setLineDash([8, 5]);
          sctx.beginPath();
          sctx.moveTo(toCx(runPoints[0].x), toCy(runPoints[0].y));
          for (let k = 1; k < runPoints.length; k++) {
            sctx.lineTo(toCx(runPoints[k].x), toCy(runPoints[k].y));
          }
          sctx.stroke();
          sctx.setLineDash([]);

          if (isSingleSegmentFocus && targetSegIndex + 1 < runPoints.length) {
            sctx.strokeStyle = '#00E5FF';
            sctx.lineWidth = 7;
            sctx.beginPath();
            sctx.moveTo(toCx(runPoints[targetSegIndex].x), toCy(runPoints[targetSegIndex].y));
            sctx.lineTo(
              toCx(runPoints[targetSegIndex + 1].x),
              toCy(runPoints[targetSegIndex + 1].y)
            );
            sctx.stroke();
          }

          for (let segIdx = 0; segIdx < runPoints.length - 1; segIdx++) {
            const mx = (toCx(runPoints[segIdx].x) + toCx(runPoints[segIdx + 1].x)) * 0.5;
            const my = (toCy(runPoints[segIdx].y) + toCy(runPoints[segIdx + 1].y)) * 0.5;
            sctx.fillStyle = isSingleSegmentFocus && segIdx === targetSegIndex ? '#00E5FF' : '#F59E0B';
            sctx.font = 'bold 12px monospace';
            sctx.fillText(`S${segIdx + 1}`, mx + 6, my - 6);
          }

          runPoints.forEach((p, idx) => {
            const px = toCx(p.x);
            const py = toCy(p.y);
            sctx.fillStyle = '#00E5FF';
            sctx.beginPath();
            sctx.arc(px, py, 7, 0, Math.PI * 2);
            sctx.fill();
            sctx.fillStyle = '#0B0F14';
            sctx.font = 'bold 11px monospace';
            sctx.fillText(`P${idx + 1}`, px + 10, py - 8);
          });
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
          .slice(0, 40);

        const resp = await fetch('/api/ai/read-duct-run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            mimeType: 'image/jpeg',
            cropRoi: roi,
            points: runPoints,
            textHints: nearbyHints,
            language,
            elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
            focusedSegmentIndex: isSingleSegmentFocus ? targetSegIndex : undefined,
            mainLineName: ductDraftMeta.mainLineName.trim() || undefined,
            segmentsMeta: activeDuctSegments.map((s) => ({
              segmentIndex: s.segmentIndex,
              name: s.name,
              info: s.info,
            })),
          }),
        });

        const payload = (await resp.json()) as {
          summary?: string;
          mainLineName?: string;
          system?: HvacSystemCategory;
          shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
          widthMm?: number;
          heightMm?: number;
          diameterMm?: number;
          elevationMm?: number;
          segments?: Array<{
            segmentIndex: number;
            name?: string;
            shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
            widthMm?: number;
            heightMm?: number;
            diameterMm?: number;
            elevationMm?: number;
            cfm?: number;
            info?: string;
          }>;
          detectedEvents?: Array<{
            vertexIndex: number;
            fittingType: DuctVertexFittingType;
            angleDeg?: number;
            arcRadiusMm?: number;
            heelRadiusMm?: number;
            arcLengthMm?: number;
            offsetDepthMm?: number;
            connectionSize?: string;
            note?: string;
          }>;
          error?: string;
        };
        if (!resp.ok) {
          throw new Error(payload?.error || `HTTP ${resp.status}`);
        }

        const nextShape = payload.shape || ductDraftMeta.shape;
        const nextWidthMm =
          payload.widthMm && payload.widthMm > 0
            ? payload.widthMm
            : Number(ductDraftMeta.widthMm) > 0
              ? Number(ductDraftMeta.widthMm)
              : refined?.inferredWidthMm;
        const nextDiaMm =
          payload.diameterMm && payload.diameterMm > 0
            ? payload.diameterMm
            : Number(ductDraftMeta.diameterMm) > 0
              ? Number(ductDraftMeta.diameterMm)
              : undefined;
        const effW = getEffectiveElbowWidthMm({
          shape: nextShape,
          widthMm: nextWidthMm,
          diameterMm: nextDiaMm,
        });

        if (!isSingleSegmentFocus) {
          setDuctDraftMeta((prev) => ({
            ...prev,
            mainLineName:
              !prev.mainLineName.trim() && payload.mainLineName?.trim()
                ? payload.mainLineName.trim()
                : prev.mainLineName,
            system: payload.system || prev.system,
            shape: payload.shape || prev.shape,
            widthMm:
              payload.widthMm && payload.widthMm > 0 ? String(payload.widthMm) : prev.widthMm,
            heightMm:
              payload.heightMm && payload.heightMm > 0 ? String(payload.heightMm) : prev.heightMm,
            diameterMm:
              payload.diameterMm && payload.diameterMm > 0
                ? String(payload.diameterMm)
                : prev.diameterMm,
            elevationMm:
              payload.elevationMm && payload.elevationMm > 0
                ? String(payload.elevationMm)
                : prev.elevationMm,
            sizeTagSource: 'AI',
          }));
        } else if (!ductDraftMeta.mainLineName.trim() && payload.mainLineName?.trim()) {
          setDuctDraftMeta((prev) => ({
            ...prev,
            mainLineName: prev.mainLineName.trim() ? prev.mainLineName : payload.mainLineName!.trim(),
          }));
        }

        if (
          (Array.isArray(payload.segments) && payload.segments.length > 0) ||
          isSingleSegmentFocus
        ) {
          const aiSegments = Array.isArray(payload.segments) ? payload.segments : [];
          const maxSegCount = Math.max(0, runPoints.length - 1);
          const mergeAiSegments = (prevSegs: DuctSegmentSpec[]): DuctSegmentSpec[] => {
            const map = new Map<number, DuctSegmentSpec>();
            for (const s of prevSegs) map.set(s.segmentIndex, s);

            for (const aiSeg of aiSegments) {
              if (
                typeof aiSeg.segmentIndex !== 'number' ||
                !Number.isInteger(aiSeg.segmentIndex) ||
                aiSeg.segmentIndex < 0 ||
                aiSeg.segmentIndex >= maxSegCount
              ) {
                continue;
              }
              if (isSingleSegmentFocus && aiSeg.segmentIndex !== targetSegIndex) continue;
              const prev = map.get(aiSeg.segmentIndex) ?? { segmentIndex: aiSeg.segmentIndex };
              const resolvedShape =
                aiSeg.shape === 'ROUND' || aiSeg.shape === 'FLEX' || aiSeg.shape === 'RECTANGULAR'
                  ? aiSeg.shape
                  : prev.shape;
              map.set(aiSeg.segmentIndex, {
                ...prev,
                segmentIndex: aiSeg.segmentIndex,
                ...(aiSeg.name?.trim() ? { name: aiSeg.name.trim() } : {}),
                ...(resolvedShape ? { shape: resolvedShape } : {}),
                ...(aiSeg.widthMm && aiSeg.widthMm > 0 ? { widthMm: Math.round(aiSeg.widthMm) } : {}),
                ...(aiSeg.heightMm && aiSeg.heightMm > 0
                  ? { heightMm: Math.round(aiSeg.heightMm) }
                  : {}),
                ...(aiSeg.diameterMm && aiSeg.diameterMm > 0
                  ? { diameterMm: Math.round(aiSeg.diameterMm) }
                  : {}),
                ...(aiSeg.elevationMm && aiSeg.elevationMm !== 0
                  ? { elevationMm: Math.round(aiSeg.elevationMm) }
                  : {}),
                ...(aiSeg.cfm && aiSeg.cfm > 0 ? { cfm: Math.round(aiSeg.cfm) } : {}),
                ...(aiSeg.info?.trim() ? { info: aiSeg.info.trim() } : {}),
                source: 'AI',
              });
            }

            if (
              isSingleSegmentFocus &&
              !aiSegments.some((s) => s.segmentIndex === targetSegIndex) &&
              (payload.widthMm || payload.diameterMm || payload.elevationMm || payload.summary)
            ) {
              const prev = map.get(targetSegIndex) ?? { segmentIndex: targetSegIndex };
              map.set(targetSegIndex, {
                ...prev,
                segmentIndex: targetSegIndex,
                ...(payload.shape ? { shape: payload.shape } : {}),
                ...(payload.widthMm && payload.widthMm > 0
                  ? { widthMm: Math.round(payload.widthMm) }
                  : {}),
                ...(payload.heightMm && payload.heightMm > 0
                  ? { heightMm: Math.round(payload.heightMm) }
                  : {}),
                ...(payload.diameterMm && payload.diameterMm > 0
                  ? { diameterMm: Math.round(payload.diameterMm) }
                  : {}),
                ...(payload.elevationMm && payload.elevationMm !== 0
                  ? { elevationMm: Math.round(payload.elevationMm) }
                  : {}),
                ...(payload.summary?.trim() ? { info: payload.summary.trim() } : {}),
                source: 'AI',
              });
            }

            return sanitizeDuctSegmentsList(Array.from(map.values()), maxSegCount);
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
                        segments: mergeAiSegments(m.ductMeta.segments ?? []),
                      },
                    }
              )
            );
          } else {
            setDuctDraftSegments((prev) => mergeAiSegments(prev));
          }
        }

        if (Array.isArray(payload.detectedEvents) && payload.detectedEvents.length > 0) {
          const aspect = renderedPage.width / Math.max(1, renderedPage.height);
          const mmPerH = currentCalibration
            ? getScaleFactorPerHeight(currentCalibration, 'mm')
            : null;
          const addedCurves: DuctSegmentCurve[] = [];

          setDuctVertexOverrides((prev) => {
            const next = { ...prev };
            for (const ev of payload.detectedEvents!) {
              if (
                typeof ev.vertexIndex === 'number' &&
                ev.vertexIndex >= 0 &&
                ev.vertexIndex < runPoints.length
              ) {
                const deg = ev.angleDeg && ev.angleDeg > 0 ? ev.angleDeg : 90;
                let rCl =
                  ev.arcRadiusMm && ev.arcRadiusMm > 0 ? Math.round(ev.arcRadiusMm) : undefined;
                let rHeel =
                  ev.heelRadiusMm && ev.heelRadiusMm > 0 ? Math.round(ev.heelRadiusMm) : undefined;
                if (rHeel && !rCl) {
                  rCl = heelToCenterlineRadiusMm(rHeel, effW);
                } else if (rCl && !rHeel && effW) {
                  rHeel = centerlineToHeelRadiusMm(rCl, effW);
                }
                const arcLenMm =
                  ev.arcLengthMm && ev.arcLengthMm > 0
                    ? Math.round(ev.arcLengthMm)
                    : computeElbowArcLengthMm(rCl, deg);
                const heelArcLenMm = computeElbowArcLengthMm(rHeel, deg);

                const existingCadEv = prev[ev.vertexIndex];
                const finalRCl = existingCadEv?.detectedFromCad
                  ? existingCadEv.arcRadiusMm ?? rCl
                  : rCl ?? existingCadEv?.arcRadiusMm;
                const finalRHeel = existingCadEv?.detectedFromCad
                  ? existingCadEv.heelRadiusMm ?? rHeel
                  : rHeel ?? existingCadEv?.heelRadiusMm;
                const finalArcLen = existingCadEv?.detectedFromCad
                  ? existingCadEv.arcLengthMm ?? arcLenMm
                  : arcLenMm ?? existingCadEv?.arcLengthMm;

                next[ev.vertexIndex] = {
                  vertexIndex: ev.vertexIndex,
                  fittingType: ev.fittingType,
                  angleDeg: deg,
                  arcRadiusMm: finalRCl,
                  heelRadiusMm: finalRHeel,
                  arcLengthMm: finalArcLen,
                  heelArcLengthMm: computeElbowArcLengthMm(finalRHeel, deg) ?? heelArcLenMm,
                  offsetDepthMm:
                    ev.offsetDepthMm && ev.offsetDepthMm > 0 ? ev.offsetDepthMm : undefined,
                  connectionSize: ev.connectionSize || undefined,
                  note: ev.note || undefined,
                  detectedFromCad: existingCadEv?.detectedFromCad ?? false,
                };

                if (
                  ev.fittingType === 'ELBOW_ARC' &&
                  ev.vertexIndex > 0 &&
                  finalRCl &&
                  mmPerH &&
                  mmPerH > 0 &&
                  !runCurves.some(
                    (c) => c.kind === 'ELBOW_ARC' && c.segmentIndex === ev.vertexIndex - 1
                  )
                ) {
                  const segIdx = ev.vertexIndex - 1;
                  const apex = solveArcApexFromRadius(
                    runPoints[segIdx],
                    runPoints[segIdx + 1],
                    finalRCl / mmPerH,
                    aspect,
                    null
                  );
                  addedCurves.push({
                    segmentIndex: segIdx,
                    kind: 'ELBOW_ARC',
                    apex,
                    angleDeg: deg,
                    arcRadiusMm: finalRCl,
                    heelRadiusMm: finalRHeel,
                    arcLengthMm: finalArcLen,
                    heelArcLengthMm: computeElbowArcLengthMm(finalRHeel, deg) ?? heelArcLenMm,
                  });
                }
              }
            }
            return next;
          });

          if (addedCurves.length > 0) {
            if (editingDuctMeasurement) {
              setMeasurements((prev) =>
                prev.map((m) =>
                  m.id !== editingDuctMeasurement.id || !m.ductMeta
                    ? m
                    : {
                        ...m,
                        ductMeta: {
                          ...m.ductMeta,
                          segmentCurves: [
                            ...(m.ductMeta.segmentCurves ?? []).filter(
                              (c) => !addedCurves.some((ac) => ac.segmentIndex === c.segmentIndex)
                            ),
                            ...addedCurves,
                          ],
                        },
                      }
                )
              );
            } else {
              setDraftSegmentCurves((prev) => [
                ...prev.filter((c) => !addedCurves.some((ac) => ac.segmentIndex === c.segmentIndex)),
                ...addedCurves,
              ]);
            }
          }
        }

        setAiReadDuctSummary(payload.summary || null);
      } catch (err) {
        setAiReadDuctError(err instanceof Error ? err.message : 'AI duct read failed');
      } finally {
        setIsAiReadingDuctRun(false);
        setAiReadingSegmentIndex(null);
      }
    },
    [
      renderedPage,
      activeDuctPoints,
      activeDuctCurves,
      activeDuctSegments,
      applyCadRefineToActiveDuctRun,
      sourceType,
      activeDwgScene,
      cadDarkMode,
      cadLineWeight,
      effectiveDuctHiddenLayerIndices,
      language,
      ductDraftMeta.elbowRadiusMode,
      ductDraftMeta.mainLineName,
      ductDraftMeta.shape,
      ductDraftMeta.widthMm,
      ductDraftMeta.diameterMm,
      editingDuctMeasurement,
      currentCalibration,
      setMeasurements,
    ]
  );

  const handleCadFillSegment = useCallback(
    (segIdx: number) => {
      if (!renderedPage || segIdx < 0 || segIdx + 1 >= activeDuctPoints.length) return;
      const p1 = activeDuctPoints[segIdx];
      const p2 = activeDuctPoints[segIdx + 1];
      const pool =
        renderedPage.vectorSegments.length > 0
          ? renderedPage.vectorSegments
          : getFastRecognitionPool(
              {
                x: (p1.x + p2.x) * 0.5,
                y: (p1.y + p2.y) * 0.5,
              },
              effectiveDuctHiddenLayerIndices
            );
      const det = detectLocalSegmentDuctInfo({
        p1,
        p2,
        segments: pool,
        textAnnotations: cadTextAnnotationsList,
        layers: dwgLayers,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
        spatialIndex: pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined,
        calibration: currentCalibration,
        aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
      });
      if (!det.found) {
        showToast(t.ductSegCadNoTagNotice);
        return;
      }
      handleUpdateDuctSegmentSpec(segIdx, {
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
      });
      if (det.leaderLink) {
        setActiveLeaderTether(det.leaderLink);
      }
    },
    [
      renderedPage,
      activeDuctPoints,
      getFastRecognitionPool,
      cadTextAnnotationsList,
      dwgLayers,
      effectiveDuctHiddenLayerIndices,
      currentCalibration,
      showToast,
      t.ductSegCadNoTagNotice,
      handleUpdateDuctSegmentSpec,
    ]
  );

  const getLeaderPickContext = useCallback(
    (target: DuctLeaderPickTargetState, targetItem: MeasurementItem | undefined): NormalizedPoint[] => {
      if (
        target.mode === 'MEASUREMENT_SEGMENT' &&
        targetItem &&
        target.segIdx !== undefined &&
        target.segIdx >= 0 &&
        target.segIdx + 1 < targetItem.points.length
      ) {
        return [targetItem.points[target.segIdx], targetItem.points[target.segIdx + 1]];
      }
      if (
        target.mode === 'DRAFT_SEGMENT' &&
        target.segIdx !== undefined &&
        target.segIdx >= 0 &&
        target.segIdx + 1 < activeDuctPoints.length
      ) {
        return [activeDuctPoints[target.segIdx], activeDuctPoints[target.segIdx + 1]];
      }
      return activeDuctPoints;
    },
    [activeDuctPoints]
  );

  const runAiCalloutOcr = useCallback(
    async (opts: {
      roi: NormalizedRect;
      highlightBoxNorm?: NormalizedRect;
      crosshairCenterNorm: NormalizedPoint;
      isBoxSelection: boolean;
      contextHint?: string;
    }): Promise<ParsedHvacCalloutInfo | null> => {
      if (!renderedPage) return null;
      const { roi, highlightBoxNorm, crosshairCenterNorm, isBoxSelection, contextHint } = opts;
      const cropW = 560;
      const cropH = Math.max(
        240,
        Math.min(
          760,
          Math.round(
            (cropW * (roi.h * renderedPage.height)) / Math.max(1, roi.w * renderedPage.width)
          )
        )
      );
      let cropCanvas: HTMLCanvasElement;
      if (sourceType === 'DWG' && activeDwgScene) {
        cropCanvas = renderDwgSceneToCanvas(
          activeDwgScene,
          cropW,
          cropH,
          { normX: roi.x, normY: roi.y, normW: roi.w, normH: roi.h },
          1.25,
          {
            darkTheme: cadDarkMode,
            lineWeight: cadLineWeight,
            hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
          }
        );
      } else {
        cropCanvas = document.createElement('canvas');
        cropCanvas.width = cropW;
        cropCanvas.height = cropH;
        const cctx = cropCanvas.getContext('2d');
        if (!cctx) throw new Error('Canvas encoding unavailable');
        cctx.drawImage(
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
      const cctx = cropCanvas.getContext('2d');
      if (cctx) {
        cctx.save();
        cctx.strokeStyle = '#00E5FF';
        if (isBoxSelection && highlightBoxNorm) {
          const bx = ((highlightBoxNorm.x - roi.x) / Math.max(1e-6, roi.w)) * cropW;
          const by = ((highlightBoxNorm.y - roi.y) / Math.max(1e-6, roi.h)) * cropH;
          const bw = (highlightBoxNorm.w / Math.max(1e-6, roi.w)) * cropW;
          const bh = (highlightBoxNorm.h / Math.max(1e-6, roi.h)) * cropH;
          cctx.lineWidth = 3;
          cctx.strokeRect(bx, by, bw, bh);
        } else {
          const cx = ((crosshairCenterNorm.x - roi.x) / Math.max(1e-6, roi.w)) * cropW;
          const cy = ((crosshairCenterNorm.y - roi.y) / Math.max(1e-6, roi.h)) * cropH;
          cctx.lineWidth = 2;
          cctx.beginPath();
          cctx.arc(cx, cy, 12, 0, Math.PI * 2);
          cctx.moveTo(cx - 18, cy);
          cctx.lineTo(cx + 18, cy);
          cctx.moveTo(cx, cy - 18);
          cctx.lineTo(cx, cy + 18);
          cctx.stroke();
        }
        cctx.restore();
      }
      const dataUrl = cropCanvas.toDataURL('image/jpeg', 0.9);
      const imageBase64 = dataUrl.split(',')[1] || '';

      const resp = await fetch('/api/ai/read-callout-tag', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          language,
          contextHint,
          isBoxSelection,
        }),
      });
      const aiJson = (await resp.json()) as {
        found?: boolean;
        shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
        widthMm?: number;
        heightMm?: number;
        diameterMm?: number;
        elevationMm?: number;
        elevationRef?: DuctElevationRef;
        cfm?: number;
        lps?: number;
        system?: HvacSystemCategory;
        name?: string;
        rawText?: string;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(aiJson.error || t.ductPickLeaderNoTagToast);
      }

      const rawParsed = aiJson.rawText ? parseHvacCalloutTexts([aiJson.rawText]) : null;
      const widthMm = aiJson.widthMm || rawParsed?.widthMm;
      const heightMm = aiJson.heightMm || rawParsed?.heightMm;
      const diameterMm = aiJson.diameterMm || rawParsed?.diameterMm;
      const elevationMm =
        aiJson.elevationMm !== undefined ? aiJson.elevationMm : rawParsed?.elevationMm;
      const elevationRef = aiJson.elevationRef ?? rawParsed?.elevationRef;
      const matchedElevationPrefix = rawParsed?.matchedElevationPrefix;
      const lps = aiJson.lps !== undefined ? aiJson.lps : rawParsed?.lps;
      const cfm =
        aiJson.cfm !== undefined
          ? aiJson.cfm
          : lps !== undefined && lps > 0
            ? lpsToCfm(lps)
            : rawParsed?.cfm;
      const system = aiJson.system ?? rawParsed?.system;
      const name = aiJson.name ?? rawParsed?.name;
      const shape =
        aiJson.shape ??
        rawParsed?.shape ??
        (diameterMm ? 'ROUND' : widthMm ? 'RECTANGULAR' : undefined);
      const anyDetected = Boolean(
        aiJson.found ||
          widthMm ||
          heightMm ||
          diameterMm ||
          elevationMm !== undefined ||
          cfm !== undefined ||
          lps !== undefined ||
          name
      );
      if (!anyDetected) return null;

      return {
        found: true,
        ...(shape ? { shape } : {}),
        ...(widthMm ? { widthMm } : {}),
        ...(heightMm ? { heightMm } : {}),
        ...(diameterMm ? { diameterMm } : {}),
        ...(elevationMm !== undefined ? { elevationMm } : {}),
        ...(elevationRef ? { elevationRef } : {}),
        ...(matchedElevationPrefix ? { matchedElevationPrefix } : {}),
        ...(cfm !== undefined ? { cfm } : {}),
        ...(lps !== undefined ? { lps } : {}),
        ...(system ? { system } : {}),
        ...(name ? { name } : {}),
        ...(aiJson.rawText ? { info: aiJson.rawText } : {}),
        rawTexts: aiJson.rawText ? [aiJson.rawText] : rawParsed?.rawTexts ?? [],
      };
    },
    [
      renderedPage,
      sourceType,
      activeDwgScene,
      cadDarkMode,
      cadLineWeight,
      effectiveDuctHiddenLayerIndices,
      language,
      t.ductPickLeaderNoTagToast,
    ]
  );

  const applyParsedCalloutToDuctTool = useCallback(
    (opts: {
      parsed: ParsedHvacCalloutInfo;
      resolvedLink?: DuctLeaderTagLink;
      sourceUsed: 'CAD' | 'AI';
      target: DuctLeaderPickTargetState;
      targetItem?: MeasurementItem;
      anchorPoint?: NormalizedPoint;
      keepMode: boolean;
    }) => {
      const { parsed, resolvedLink, sourceUsed, target, targetItem, anchorPoint, keepMode } = opts;
      if (!renderedPage) return;
      if (target.mode === 'MEASUREMENT_LABEL' || target.mode === 'MEASUREMENT_DRAFT_LABEL') return;

      if (!parsed.found) {
        showToast(t.ductPickLeaderNoTagToast);
        if (target.mode === 'MEASUREMENT_SEGMENT') {
          if (target.returnToDrawer === 'QUANTITIES') setIsQuantitiesOpen(true);
          else if (target.returnToDrawer === 'DUCT_ORDER') setIsDuctOrderOpen(true);
        }
        if (!keepMode) {
          setDuctLeaderPickTarget(null);
        }
        return;
      }

      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const targetAction = resolveDuctCalloutTargetAction({
        targetMode: target.mode,
        targetSegIdx: target.segIdx,
        focusedSegmentIndex: focusedDuctSegmentIndex,
        isEditingExisting: Boolean(editingDuctMeasurement && editingDuctMeasurement.ductMeta),
        activePointCount: activeDuctPoints.length,
        anchorPoint: resolvedLink?.ductAttachPoint ?? anchorPoint,
        activeDuctPoints,
        aspectRatio: aspect,
      });

      if (targetAction.kind === 'REQUIRE_SEGMENT_SELECTION') {
        showToast(t.ductPickLeaderSelectSegmentFirstToast);
        if (!keepMode) {
          setDuctLeaderPickTarget(null);
        }
        return;
      }

      const sizeSummary =
        parsed.matchedSizeTag ||
        ((parsed.shape === 'ROUND' || parsed.shape === 'FLEX') && parsed.diameterMm
          ? `Ø${parsed.diameterMm}`
          : parsed.widthMm
            ? `${parsed.widthMm}×${parsed.heightMm ?? ''}`
            : '');
      const elSummary =
        parsed.elevationMm !== undefined
          ? `${parsed.matchedElevationPrefix ?? parsed.elevationRef ?? 'EL'} ${parsed.elevationMm >= 0 ? '+' : ''}${parsed.elevationMm}`
          : '';
      const flowSummary =
        parsed.cfm !== undefined
          ? `${parsed.lps ?? cfmToLps(parsed.cfm)} L/s (${parsed.cfm} CFM)`
          : parsed.lps !== undefined
            ? `${parsed.lps} L/s`
            : '';
      const summaryText =
        [sizeSummary, elSummary, flowSummary, parsed.name ?? ''].filter(Boolean).join(' · ') ||
        parsed.rawTexts[0] ||
        t.ductLeaderTagBadge;
      const calloutInfoText =
        parsed.info?.trim() ||
        (parsed.rawTexts.length > 0 ? parsed.rawTexts.join(' · ') : summaryText);

      const segPatch: Partial<DuctSegmentSpec> = {
        ...(parsed.name ? { name: parsed.name } : {}),
        ...(parsed.shape ? { shape: parsed.shape } : {}),
        ...(parsed.widthMm ? { widthMm: parsed.widthMm } : {}),
        ...(parsed.heightMm ? { heightMm: parsed.heightMm } : {}),
        ...(parsed.diameterMm ? { diameterMm: parsed.diameterMm } : {}),
        ...(parsed.elevationMm !== undefined ? { elevationMm: parsed.elevationMm } : {}),
        ...(parsed.elevationRef ? { elevationRef: parsed.elevationRef } : {}),
        ...(parsed.cfm !== undefined ? { cfm: parsed.cfm } : {}),
        ...(calloutInfoText ? { info: calloutInfoText } : {}),
        ...(resolvedLink ? { leaderLink: resolvedLink } : {}),
        source: sourceUsed,
      };

      if (targetAction.kind === 'MEASUREMENT_SEGMENT' && targetItem) {
        const cal = calibrations[targetItem.pageIndex];
        const itemAspect =
          (cal?.pageWidthPx ?? renderedPage.width) /
          Math.max(1, cal?.pageHeightPx ?? renderedPage.height);
        const next = updateDuctMeasurementSegment(targetItem, targetAction.segIdx, segPatch, {
          language,
          calibration: cal,
          aspectRatio: itemAspect,
        });
        if (parsed.system && (!targetItem.ductMeta?.system || targetItem.ductMeta.system === 'OTHER')) {
          next.ductMeta = { ...next.ductMeta, system: parsed.system };
        }
        handleUpdateDuctMeasurement(targetItem.id, { ...next, pushUndo: true });
        if (target.returnToDrawer === 'QUANTITIES') {
          setIsQuantitiesOpen(true);
        } else if (target.returnToDrawer === 'DUCT_ORDER') {
          setIsDuctOrderOpen(true);
        }
        showToast(t.ductPickLeaderAppliedToast(summaryText));
      } else if (targetAction.kind === 'DRAFT_SEGMENT') {
        const targetSegIdx = targetAction.segIdx;
        handleUpdateDuctSegmentSpec(targetSegIdx, segPatch);
        if (editingDuctMeasurement && focusedDuctSegmentIndex === null) {
          setFocusedDuctSegmentIndex(targetSegIdx);
        }
        if (targetSegIdx >= activeDuctPoints.length - 2 && !editingDuctMeasurement) {
          setActiveDuctZone((prev) =>
            applyCalloutToActiveDuctZone(
              prev,
              {
                shape: parsed.shape,
                widthMm: parsed.widthMm,
                heightMm: parsed.heightMm,
                diameterMm: parsed.diameterMm,
                elevationMm: parsed.elevationMm,
                elevationRef: parsed.elevationRef,
                cfm: parsed.cfm,
                name: parsed.name,
                info: calloutInfoText,
              },
              {
                markOverridden: true,
                source: sourceUsed,
                leaderLink: resolvedLink,
              }
            )
          );
        }
        showToast(t.ductPickLeaderAppliedToast(summaryText));
      } else if (targetAction.kind === 'FORWARD_ACTIVE_ZONE') {
        setActiveDuctZone((prev) =>
          applyCalloutToActiveDuctZone(
            prev,
            {
              shape: parsed.shape,
              widthMm: parsed.widthMm,
              heightMm: parsed.heightMm,
              diameterMm: parsed.diameterMm,
              elevationMm: parsed.elevationMm,
              elevationRef: parsed.elevationRef,
              cfm: parsed.cfm,
              name: parsed.name,
              info: calloutInfoText,
            },
            {
              markOverridden: true,
              source: sourceUsed,
              leaderLink: resolvedLink,
            }
          )
        );
        showToast(t.ductPickLeaderAppliedForwardToast(activeDuctPoints.length, summaryText));
      } else {
        if (parsed.shape) {
          setDuctShapeManuallyLocked(false);
        }
        if (parsed.system && parsed.system !== 'OTHER') {
          setDuctSystemManuallySet(true);
        }

        const nextShape = parsed.shape ?? ductDraftMeta.shape;
        const nextIsRound = nextShape === 'ROUND' || nextShape === 'FLEX';
        const hasStructuredSpec = Boolean(
          parsed.widthMm ||
            parsed.heightMm ||
            parsed.diameterMm ||
            parsed.elevationMm !== undefined ||
            parsed.cfm !== undefined ||
            parsed.name
        );
        const nextDraftState: SmartDuctDraftMetaState = {
          ...ductDraftMeta,
          shape: nextShape,
          ...(parsed.system && parsed.system !== 'OTHER' ? { system: parsed.system } : {}),
          ...(parsed.widthMm
            ? { widthMm: String(parsed.widthMm), diameterMm: '' }
            : nextIsRound
              ? { widthMm: '', heightMm: '' }
              : {}),
          ...(parsed.heightMm ? { heightMm: String(parsed.heightMm) } : {}),
          ...(parsed.diameterMm
            ? { diameterMm: String(parsed.diameterMm), widthMm: '', heightMm: '' }
            : !nextIsRound && parsed.widthMm
              ? { diameterMm: '' }
              : {}),
          ...(parsed.elevationMm !== undefined
            ? { elevationMm: String(parsed.elevationMm) }
            : {}),
          ...(parsed.elevationRef ? { elevationRef: parsed.elevationRef } : {}),
          ...(parsed.cfm !== undefined ? { cfm: String(parsed.cfm) } : {}),
          ...(parsed.name ? { mainLineName: parsed.name } : {}),
          ...(!hasStructuredSpec && parsed.info ? { notes: parsed.info } : {}),
          ...(parsed.widthMm || parsed.diameterMm
            ? { sizeTagSource: sourceUsed === 'AI' ? 'AI' : 'AUTO_TEXT' }
            : {}),
        };

        setDuctDraftMeta(nextDraftState);
        setActiveDuctZone((prev) =>
          applyCalloutToActiveDuctZone(
            prev,
            {
              shape: nextShape,
              widthMm: parsed.widthMm,
              heightMm: parsed.heightMm,
              diameterMm: parsed.diameterMm,
              elevationMm: parsed.elevationMm,
              elevationRef: parsed.elevationRef,
              cfm: parsed.cfm,
              name: parsed.name,
              info: calloutInfoText,
            },
            {
              markOverridden: false,
              source: sourceUsed,
              leaderLink: resolvedLink,
            }
          )
        );
        showToast(t.ductPickLeaderAppliedToast(summaryText));
      }

      if (parsed.cfm !== undefined || parsed.lps !== undefined) {
        const isLsSource =
          (parsed.matchedCfmTag &&
            /\b(?:L\s*[\/.\\]\s*S(?:EC)?|LPS|LS|M[³3]\s*\/\s*S|CMS)\b/i.test(
              parsed.matchedCfmTag
            )) ||
          (parsed.lps !== undefined && parsed.cfm === undefined);
        setDuctFlowUnitSignal((prev) => ({
          unit: isLsSource ? 'LS' : 'CFM',
          lps: parsed.lps,
          seq: (prev?.seq ?? 0) + 1,
        }));
      }

      setActiveLeaderTether(resolvedLink ?? null);
      if (!keepMode) {
        setDuctLeaderPickTarget(null);
      }
    },
    [
      renderedPage,
      showToast,
      t,
      setIsQuantitiesOpen,
      setIsDuctOrderOpen,
      focusedDuctSegmentIndex,
      editingDuctMeasurement,
      activeDuctPoints,
      calibrations,
      language,
      handleUpdateDuctMeasurement,
      handleUpdateDuctSegmentSpec,
      ductDraftMeta,
    ]
  );

  const handlePickLeaderTagAtPoint = useCallback(
    async (clickPt: NormalizedPoint, keepMode = false) => {
      if (!renderedPage || !ductLeaderPickTarget) return;
      const target = ductLeaderPickTarget;
      const targetItem =
        target.mode === 'MEASUREMENT_SEGMENT' && target.itemId
          ? measurements.find((m) => m.id === target.itemId)
          : undefined;
      const ductPointsForLink = getLeaderPickContext(target, targetItem);
      const pool =
        renderedPage.vectorSegments.length > 0
          ? renderedPage.vectorSegments
          : getFastRecognitionPool(clickPt, effectiveDuctHiddenLayerIndices);
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);

      const res = readDuctTagOrLeaderAtClick({
        clickPoint: clickPt,
        ductPoints: ductPointsForLink,
        segments: pool,
        textAnnotations: cadTextAnnotationsList,
        layers: dwgLayers,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
        spatialIndex: pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined,
        aspectRatio: aspect,
      });

      let parsed: ParsedHvacCalloutInfo = res.parsed;
      let resolvedLink: DuctLeaderTagLink | undefined = res.leaderLink;
      let sourceUsed: 'CAD' | 'AI' = 'CAD';

      if (!hasNumericDuctSpec(parsed) && res.needsAiFallback) {
        setIsAiReadingLeader(true);
        try {
          const centerPt = res.suggestedCropCenter ?? clickPt;
          const halfSpan = 0.048;
          const roi: NormalizedRect = {
            x: Math.max(0, Math.min(1 - halfSpan * 2, centerPt.x - halfSpan)),
            y: Math.max(0, Math.min(1 - halfSpan * 2, centerPt.y - halfSpan)),
            w: Math.min(1, halfSpan * 2),
            h: Math.min(1, halfSpan * 2),
          };
          const aiParsed = await runAiCalloutOcr({
            roi,
            crosshairCenterNorm: centerPt,
            isBoxSelection: false,
            contextHint: res.leaderLink?.rawTagText,
          });
          if (aiParsed?.found) {
            sourceUsed = 'AI';
            parsed = {
              ...parsed,
              ...aiParsed,
              found: true,
            };
            if (resolvedLink) {
              resolvedLink = {
                ...resolvedLink,
                tagAnchor: centerPt,
                ...(aiParsed.info ? { rawTagText: aiParsed.info } : {}),
              };
            }
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : t.ductPickLeaderNoTagToast;
          showToast(msg);
        } finally {
          setIsAiReadingLeader(false);
        }
      }

      applyParsedCalloutToDuctTool({
        parsed,
        resolvedLink,
        sourceUsed,
        target,
        targetItem,
        anchorPoint: resolvedLink?.ductAttachPoint ?? clickPt,
        keepMode,
      });
    },
    [
      renderedPage,
      ductLeaderPickTarget,
      measurements,
      getLeaderPickContext,
      getFastRecognitionPool,
      effectiveDuctHiddenLayerIndices,
      cadTextAnnotationsList,
      dwgLayers,
      runAiCalloutOcr,
      t.ductPickLeaderNoTagToast,
      showToast,
      applyParsedCalloutToDuctTool,
    ]
  );

  const handlePickLeaderTagInBox = useCallback(
    async (boxRect: NormalizedRect, keepMode = false) => {
      if (!renderedPage || !ductLeaderPickTarget) return;
      const target = ductLeaderPickTarget;
      const targetItem =
        target.mode === 'MEASUREMENT_SEGMENT' && target.itemId
          ? measurements.find((m) => m.id === target.itemId)
          : undefined;
      const ductPointsForLink = getLeaderPickContext(target, targetItem);
      const boxCenter: NormalizedPoint = {
        x: boxRect.x + boxRect.w * 0.5,
        y: boxRect.y + boxRect.h * 0.5,
      };
      const pool =
        renderedPage.vectorSegments.length > 0
          ? renderedPage.vectorSegments
          : getFastRecognitionPool(boxCenter, effectiveDuctHiddenLayerIndices);
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);

      const res = readDuctTagInBox({
        boxRect,
        ductPoints: ductPointsForLink,
        segments: pool,
        textAnnotations: cadTextAnnotationsList,
        layers: dwgLayers,
        hiddenLayerIndices: effectiveDuctHiddenLayerIndices,
        spatialIndex: pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined,
        aspectRatio: aspect,
      });

      let parsed: ParsedHvacCalloutInfo = res.parsed;
      let resolvedLink: DuctLeaderTagLink | undefined = res.leaderLink;
      let sourceUsed: 'CAD' | 'AI' = 'CAD';

      if (!hasNumericDuctSpec(parsed) && res.needsAiFallback) {
        setIsAiReadingLeader(true);
        try {
          const padX = Math.max(0.014, boxRect.w * 0.18);
          const padY = Math.max(0.014, boxRect.h * 0.18);
          const rx1 = Math.max(0, boxRect.x - padX);
          const ry1 = Math.max(0, boxRect.y - padY);
          const rx2 = Math.min(1, boxRect.x + boxRect.w + padX);
          const ry2 = Math.min(1, boxRect.y + boxRect.h + padY);
          const roi: NormalizedRect = {
            x: rx1,
            y: ry1,
            w: Math.max(0.02, rx2 - rx1),
            h: Math.max(0.02, ry2 - ry1),
          };
          const aiParsed = await runAiCalloutOcr({
            roi,
            highlightBoxNorm: boxRect,
            crosshairCenterNorm: boxCenter,
            isBoxSelection: true,
            contextHint: res.leaderLink?.rawTagText,
          });
          if (aiParsed?.found) {
            sourceUsed = 'AI';
            parsed = {
              ...parsed,
              ...aiParsed,
              found: true,
            };
            if (resolvedLink) {
              resolvedLink = {
                ...resolvedLink,
                tagAnchor: boxCenter,
                ...(aiParsed.info ? { rawTagText: aiParsed.info } : {}),
              };
            }
          }
        } catch (err: unknown) {
          const msg = err instanceof Error ? err.message : t.ductPickLeaderNoTagToast;
          showToast(msg);
        } finally {
          setIsAiReadingLeader(false);
        }
      }

      applyParsedCalloutToDuctTool({
        parsed,
        resolvedLink,
        sourceUsed,
        target,
        targetItem,
        anchorPoint: resolvedLink?.ductAttachPoint ?? boxCenter,
        keepMode,
      });
    },
    [
      renderedPage,
      ductLeaderPickTarget,
      measurements,
      getLeaderPickContext,
      getFastRecognitionPool,
      effectiveDuctHiddenLayerIndices,
      cadTextAnnotationsList,
      dwgLayers,
      runAiCalloutOcr,
      t.ductPickLeaderNoTagToast,
      showToast,
      applyParsedCalloutToDuctTool,
    ]
  );

  // Drawer helper callbacks
  const ductDrawerLatestRefs = useRef({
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
  });
  ductDrawerLatestRefs.current = {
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
  };

  const handleDuctToggleFittingGroupHighlight = useCallback(
    (grp: DuctFittingGroupRow | null) => {
      setHighlightedFittingGroup(grp);
      if (!grp) {
        setFocusedFittingTarget(null);
      }
    },
    []
  );

  const handleDuctFocusFittingOnCanvas = useCallback(
    (payload: { group: DuctFittingGroupRow; item: DetectedDuctFitting } | null) => {
      if (!payload) {
        setFocusedFittingTarget(null);
        return;
      }
      setHighlightedFittingGroup(payload.group);
      setFocusedFittingTarget({
        groupKey: payload.group.key,
        itemId: payload.item.id,
        center: payload.item.center,
      });
      ductDrawerLatestRefs.current.handlePanToNormalized(payload.item.center.x, payload.item.center.y);
    },
    []
  );

  const handleDuctFocusDrawnFittingOnCanvas = useCallback(
    (item: MeasurementItem, point: NormalizedPoint) => {
      const latest = ductDrawerLatestRefs.current;
      if (item.pageIndex !== latest.currentPageIndex) {
        setCurrentPageIndex(item.pageIndex);
      }
      setSelectedId(item.id);
      setActiveTool('PAN');
      latest.handlePanToNormalized(point.x, point.y);
      if (latest.viewportWidth < 640) {
        setIsDuctOrderOpen(false);
      }
    },
    [setActiveTool, setCurrentPageIndex, setIsDuctOrderOpen, setSelectedId]
  );

  const handleDuctToggleSymbolMatchMode = useCallback(() => {
    setIsSymbolMatchMode((v) => !v);
  }, []);

  const handleDuctClearSymbolMatch = useCallback(() => {
    setSymbolMatchResult(null);
    if (ductDrawerLatestRefs.current.highlightedFittingGroup?.kind === 'CUSTOM_SYMBOL') {
      setHighlightedFittingGroup(null);
      setFocusedFittingTarget(null);
    }
  }, []);

  const handleDuctSelectMeasurement = useCallback(
    (item: MeasurementItem) => {
      const latest = ductDrawerLatestRefs.current;
      setSelectedId(item.id);
      setActiveTool('PAN');
      latest.focusMeasurementOnCanvas(item);
      if (latest.viewportWidth < 640) {
        setIsDuctOrderOpen(false);
      }
    },
    [setActiveTool, setIsDuctOrderOpen, setSelectedId]
  );

  const handleDuctToggleBoxScanMode = useCallback(() => {
    const latest = ductDrawerLatestRefs.current;
    const turningOff = latest.isDuctBoxScanMode && latest.ductMarqueePurpose === 'SCAN';
    setDuctMarqueePurpose('SCAN');
    setIsDuctBoxScanMode(!turningOff);
    if (!turningOff) {
      setIsDuctOrderOpen(false);
    }
  }, [setIsDuctOrderOpen]);

  const handleDuctToggleZoneNetworkMode = useCallback(() => {
    const latest = ductDrawerLatestRefs.current;
    const turningOff = latest.isDuctBoxScanMode && latest.ductMarqueePurpose === 'ZONE_NETWORK';
    setDuctMarqueePurpose('ZONE_NETWORK');
    setIsDuctBoxScanMode(!turningOff);
    if (!turningOff) {
      setIsDuctOrderOpen(false);
    }
  }, [setIsDuctOrderOpen]);

  const handleDuctFastScanLayerRuns = useCallback(
    (
      layerIndices: number[],
      wallMode: DuctWallMode,
      wastePercent: number,
      stickLengthMeters: number
    ) => {
      ductDrawerLatestRefs.current.handleRunBulkDuctScan({
        targetLayerIndices: layerIndices,
        wallMode,
        wastePercent,
        stickLengthMeters,
      });
    },
    []
  );

  const handleDuctOpenQuantitiesForRun = useCallback(
    (item: MeasurementItem) => {
      setSelectedId(item.id);
      setIsDuctOrderOpen(false);
      setIsQuantitiesOpen(true);
    },
    [setIsDuctOrderOpen, setIsQuantitiesOpen, setSelectedId]
  );

  const handleDuctStartPickLeaderForSegment = useCallback(
    (item: MeasurementItem, segIdx: number) => {
      const latest = ductDrawerLatestRefs.current;
      if (item.pageIndex !== latest.currentPageIndex) {
        setCurrentPageIndex(item.pageIndex);
      }
      setSelectedId(item.id);
      latest.focusMeasurementOnCanvas(item);
      setIsDuctOrderOpen(false);
      setDuctLeaderPickTarget({
        mode: 'MEASUREMENT_SEGMENT',
        itemId: item.id,
        segIdx,
        returnToDrawer: 'DUCT_ORDER',
      });
    },
    [setCurrentPageIndex, setIsDuctOrderOpen, setSelectedId]
  );

  const handleDuctOpenEditDuctSpecs = useCallback(
    (item: MeasurementItem) => {
      const latest = ductDrawerLatestRefs.current;
      if (item.pageIndex !== latest.currentPageIndex) {
        setCurrentPageIndex(item.pageIndex);
      }
      setSelectedId(item.id);
      latest.focusMeasurementOnCanvas(item);
      latest.handleOpenEditDuctMeta(item);
      if (latest.viewportWidth < 640) {
        setIsDuctOrderOpen(false);
      }
    },
    [setCurrentPageIndex, setIsDuctOrderOpen, setSelectedId]
  );

  const handleDuctAiSnap = useCallback(() => {
    return ductDrawerLatestRefs.current.handleAiSnapDucts();
  }, []);

  const handleDuctAiScanFittings = useCallback(() => {
    void ductDrawerLatestRefs.current.handleAiScanViewShapes('FITTINGS');
  }, []);

  const handleDuctUpdateGaugeGuideline = useCallback((cfg: DuctGaugeGuidelineConfig) => {
    ductDrawerLatestRefs.current.onUpdatePreferences({ ductGaugeGuideline: cfg });
  }, []);

  const handleDuctUpdateSheetSize = useCallback((w: number, l: number) => {
    ductDrawerLatestRefs.current.onUpdatePreferences({ ductSheetWidthM: w, ductSheetLengthM: l });
  }, []);

  const handleDuctConsumedRequestedTab = useCallback(() => {
    setRequestedDuctTab(null);
  }, [setRequestedDuctTab]);

  const handleDuctOrderClose = useCallback(() => {
    setHoveredLayerIndex(null);
    setIsDuctOrderOpen(false);
  }, [setHoveredLayerIndex, setIsDuctOrderOpen]);

  // HUD action wrappers
  const handleChangeDraftMeta = useCallback(
    (patch: Partial<SmartDuctDraftMetaState>) => {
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
        cfm: Number(ductDraftMeta.cfm) > 0 ? Math.round(Number(ductDraftMeta.cfm)) : undefined,
      };
      const mergedDraft = { ...ductDraftMeta, ...patch };
      const nextMainSnap: MainDuctSizeSnapshot = {
        shape: mergedDraft.shape,
        widthMm: Number(mergedDraft.widthMm) > 0 ? Math.round(Number(mergedDraft.widthMm)) : undefined,
        heightMm:
          Number(mergedDraft.heightMm) > 0 ? Math.round(Number(mergedDraft.heightMm)) : undefined,
        diameterMm:
          Number(mergedDraft.diameterMm) > 0 ? Math.round(Number(mergedDraft.diameterMm)) : undefined,
        elevationMm:
          mergedDraft.elevationMm.trim() !== '' && Number.isFinite(Number(mergedDraft.elevationMm))
            ? Math.round(Number(mergedDraft.elevationMm))
            : undefined,
        elevationRef: mergedDraft.elevationRef ?? 'CL',
        cfm: Number(mergedDraft.cfm) > 0 ? Math.round(Number(mergedDraft.cfm)) : undefined,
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
              forceFirstSegment: true,
            })
          );
        }
      }
    },
    [
      ductDraftMeta,
      smartDuctAnalysis?.suggestedSize.widthMm,
      smartDuctAnalysis?.suggestedSize.heightMm,
      smartDuctAnalysis?.suggestedSize.diameterMm,
      editingDuctMeasurement,
      draftPoints.length,
    ]
  );

  const handleUndoDuctLastPoint = useCallback(() => {
    if (pendingArcApex) {
      setPendingArcApex(null);
      return;
    }
    if (draftPoints.length === 0) return;
    const remIdx = draftPoints.length - 1;
    const remainingCount = remIdx;
    setDraftPoints((prev) => prev.slice(0, -1));
    setDraftSegmentCurves((prev) => prev.filter((c) => c.segmentIndex < Math.max(0, remIdx - 1)));
    const nextSegs = remapDuctSegmentsOnDelete(ductDraftSegments, remIdx, remIdx);
    setDuctDraftSegments(nextSegs);
    if (remainingCount <= 1) {
      setActiveDuctZone(createActiveDuctZoneFromMeta(ductDraftMeta));
    } else {
      const lastRemSeg = nextSegs.find((s) => s.segmentIndex === remainingCount - 2);
      if (lastRemSeg) {
        setActiveDuctZone({
          name: '',
          shape: lastRemSeg.shape ?? ductDraftMeta.shape,
          widthMm: lastRemSeg.widthMm ? String(lastRemSeg.widthMm) : ductDraftMeta.widthMm,
          heightMm: lastRemSeg.heightMm ? String(lastRemSeg.heightMm) : ductDraftMeta.heightMm,
          diameterMm: lastRemSeg.diameterMm
            ? String(lastRemSeg.diameterMm)
            : ductDraftMeta.diameterMm,
          elevationMm:
            lastRemSeg.elevationMm !== undefined
              ? String(lastRemSeg.elevationMm)
              : ductDraftMeta.elevationMm,
          cfm: lastRemSeg.cfm !== undefined ? String(lastRemSeg.cfm) : ductDraftMeta.cfm,
          isOverriddenFromMain: true,
        });
      }
    }
    setDuctVertexOverrides((prev) => {
      const next = { ...prev };
      delete next[remIdx];
      return next;
    });
  }, [pendingArcApex, draftPoints.length, ductDraftSegments, ductDraftMeta, setDraftPoints]);

  const handleCloseDuctEditor = useCallback(() => {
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
  }, [setFocusedVertex]);

  const handleChangeActiveDuctZone = useCallback(
    (patch: Partial<ActiveDuctZoneState>) => {
      const keepSynced = draftPoints.length < 2 && !editingDuctMeasurementId;
      setActiveDuctZone((prev) => ({
        ...prev,
        ...patch,
        ...(patch.reducerAlignment !== undefined ? { hasExplicitReducerAlignment: true } : {}),
        isOverriddenFromMain: keepSynced
          ? false
          : (patch.isOverriddenFromMain ?? prev.isOverriddenFromMain),
      }));
      if (keepSynced) {
        setDuctDraftMeta((prev) => ({
          ...prev,
          ...(patch.shape !== undefined ? { shape: patch.shape } : {}),
          ...(patch.widthMm !== undefined ? { widthMm: patch.widthMm, sizeTagSource: 'MANUAL' } : {}),
          ...(patch.heightMm !== undefined
            ? { heightMm: patch.heightMm, sizeTagSource: 'MANUAL' }
            : {}),
          ...(patch.diameterMm !== undefined
            ? { diameterMm: patch.diameterMm, sizeTagSource: 'MANUAL' }
            : {}),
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
            ? { reducerAlignment: patch.reducerAlignment, hasExplicitAlignment: true }
            : {}),
          ...(patch.eccentricSide !== undefined ? { eccentricSide: patch.eccentricSide } : {}),
        }));
      }
    },
    [draftPoints.length, editingDuctMeasurementId, ductPlacementMode]
  );

  const handleTogglePickLeader = useCallback(() => {
    tagReadMarqueeRef.current = null;
    setTagReadMarqueeRect(null);
    setDuctLeaderPickTarget((prev) =>
      prev
        ? null
        : focusedDuctSegmentIndex !== null
          ? { mode: 'DRAFT_SEGMENT', segIdx: focusedDuctSegmentIndex }
          : { mode: 'DRAFT_MAIN' }
    );
  }, [focusedDuctSegmentIndex, tagReadMarqueeRef]);

  const handleApplyLiveDuctLineInfo = useCallback(
    (info: DuctLineInfoSnapshot) => {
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
        ...(info.systemInferredFromCad && info.system !== 'OTHER' ? { system: info.system } : {}),
        ...(info.matchedSizeTag ? { matchedSizeTag: info.matchedSizeTag } : {}),
        ...(info.matchedElevationTag ? { matchedElevationTag: info.matchedElevationTag } : {}),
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
    },
    [applyParsedCalloutToDuctTool, focusedDuctSegmentIndex]
  );

  const handleToggleDuctBoxScanModeOff = useCallback(() => {
    setIsDuctBoxScanMode(false);
    setDuctMarqueePurpose('SCAN');
    ductBoxMarqueeRef.current = null;
    setDuctBoxMarqueeRect(null);
  }, [ductBoxMarqueeRef]);

  const handleCancelLeaderPick = useCallback(() => {
    tagReadMarqueeRef.current = null;
    setTagReadMarqueeRect(null);
    const returnDrawer =
      ductLeaderPickTarget?.mode === 'MEASUREMENT_SEGMENT'
        ? ductLeaderPickTarget.returnToDrawer
        : undefined;
    setDuctLeaderPickTarget(null);
    if (returnDrawer === 'QUANTITIES') {
      setIsQuantitiesOpen(true);
    } else if (returnDrawer === 'DUCT_ORDER') {
      setIsDuctOrderOpen(true);
    }
  }, [ductLeaderPickTarget, setIsDuctOrderOpen, setIsQuantitiesOpen, tagReadMarqueeRef]);

  const handlePickLeaderForQuickEditSegment = useCallback(
    (segIdx: number) => {
      tagReadMarqueeRef.current = null;
      setTagReadMarqueeRect(null);
      setFocusedDuctSegmentIndex(segIdx);
      setQuickEditSegPopover(null);
      setDuctLeaderPickTarget({ mode: 'DRAFT_SEGMENT', segIdx });
    },
    [tagReadMarqueeRef]
  );

  const handleSelectDuctHudVertex = useCallback(
    (vIdx: number | null) => {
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
    },
    [editingDuctMeasurement, setFocusedVertex]
  );

  const handleDeleteDuctHudVertex = useCallback(
    (vIdx: number) => {
      if (editingDuctMeasurement) {
        handleDeleteVertex('MEASUREMENT', vIdx, editingDuctMeasurement.id);
      } else {
        handleDeleteVertex('DRAFT', vIdx);
      }
    },
    [editingDuctMeasurement, handleDeleteVertex]
  );

  const activeDuctLengthText = useMemo(() => {
    if (!renderedPage) return `P${activeDuctPoints.length}`;
    if (activeDuctPoints.length < 2) return `P${activeDuctPoints.length}`;
    if (smartDuctAnalysis && smartDuctAnalysis.netLengthMeters > 0) {
      return `${formatNumeric(convertLength(smartDuctAnalysis.netLengthMeters, 'm', displayUnit))} ${t.units[displayUnit].short}`;
    }
    return computePolylineMetricsFallback(
      activeDuctPoints,
      renderedPage.width,
      renderedPage.height,
      currentCalibration,
      displayUnit,
      language,
      activeDuctCurves
    );
  }, [
    renderedPage,
    activeDuctPoints,
    smartDuctAnalysis,
    displayUnit,
    t.units,
    currentCalibration,
    language,
    activeDuctCurves,
  ]);

  const activeDuctSpanLengthText = useMemo(() => {
    if (!renderedPage || activeTool !== 'DUCT' || editingDuctMeasurement) return null;
    if (activeDuctPoints.length < 2) return null;
    const lastSec = smartDuctAnalysis?.sections?.[smartDuctAnalysis.sections.length - 1];
    if (lastSec && lastSec.totalLengthMeters > 0) {
      return `${formatNumeric(convertLength(lastSec.totalLengthMeters, 'm', displayUnit))} ${t.units[displayUnit].short}`;
    }
    return computePolylineMetricsFallback(
      activeDuctPoints.slice(-2),
      renderedPage.width,
      renderedPage.height,
      currentCalibration,
      displayUnit,
      language,
      activeDuctCurves.filter((c) => c.segmentIndex === activeDuctPoints.length - 2)
    );
  }, [
    renderedPage,
    activeTool,
    editingDuctMeasurement,
    activeDuctPoints,
    smartDuctAnalysis,
    displayUnit,
    t.units,
    currentCalibration,
    language,
    activeDuctCurves,
  ]);

  return {
    // State & Setters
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
    ductTargetLayerIndices,
    setDuctTargetLayerIndices,
    effectiveDuctHiddenLayerIndices,
    effectiveDuctHiddenLayerKey,
    isDuctBoxScanMode,
    setIsDuctBoxScanMode,
    ductMarqueePurpose,
    setDuctMarqueePurpose,
    ductBoxMarqueeRect,
    setDuctBoxMarqueeRect,
    latestScanLayerSizeGroups,
    latestScanSummaryText,
    ductStopAtCrossLines,
    setDuctStopAtCrossLines,
    editingDuctMeasurementId,
    setEditingDuctMeasurementId,
    ductHudSheetSignal,
    setDuctHudSheetSignal,
    focusDuctSizeSignal,
    setFocusDuctSizeSignal,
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
    aiReadDuctError,
    aiReadDuctSummary,
    smartOverlayFilters,
    setSmartOverlayFilters,
    ductShapeManuallyLocked,
    setDuctShapeManuallyLocked,
    ductSystemManuallySet,
    setDuctSystemManuallySet,
    smartViewportScan,
    smartScanAiOverlay,
    setSmartScanAiOverlay,
    isSmartAiScanning,
    draftAttachedSymbols,
    setDraftAttachedSymbols,
    ductLeaderPickTarget,
    setDuctLeaderPickTarget,
    tagReadMarqueeRect,
    setTagReadMarqueeRect,
    isAiReadingLeader,
    activeLeaderTether,
    setActiveLeaderTether,
    ductFlowUnitSignal,
    viewportCadElbows,
    ductSystemFilter,
    setDuctSystemFilter,
    isolatedSystem,
    setIsolatedSystem,
    highlightedFittingGroup,
    setHighlightedFittingGroup,
    focusedFittingTarget,
    setFocusedFittingTarget,
    isSymbolMatchMode,
    setIsSymbolMatchMode,
    symbolMatchResult,
    setSymbolMatchResult,
    liveDuctLineInfoRef,

    // Derived values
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
    mergedSmartViewport,
    activeRunNearbySymbols,
    activeDuctLengthText,
    activeDuctSpanLengthText,

    // Actions & Handlers
    handleChangeDuctSnapMode,
    handleChangeDuctPlacementMode,
    handleChangeReducerEndMeta,
    handleUpdateDuctSegmentSpec,
    handleChangeDuctSegmentKind,
    resetDuctDraftState,
    applyDuctLineInfoToDraft,
    handleUpdateDuctVertexEvent,
    handleOpenEditDuctMeta,
    focusDuctSegmentForQuickEdit,
    placeDuctPointWithMode,
    handleFinishSmartDuctRun,
    handleReducerContinueNewSize,
    handleBranchFromVertex,
    handleRunBulkDuctScan,
    handleCaptureDuctLayerRuns,
    handleTraceDuctZoneNetwork,
    commitTracedGiantDuct,
    handleCountMatchingSmartSymbol,
    handleAttachSymbolOrNearbyToRun,
    handleTraceFullLineWithBranches,
    handleRunSmartAiViewportAssist,
    handleUpdateDuctMeasurement,
    handleBatchUpdateDuctMeta,
    handleAutoFillQuantitiesSegmentFromCad,
    handleSnapDuctToStopLine,
    applyCadRefineToActiveDuctRun,
    handleAutoAlignDuctRun,
    handleAiReadFocusedDuctRun,
    handleCadFillSegment,
    handlePickLeaderTagAtPoint,
    handlePickLeaderTagInBox,
    handleChangeDraftMeta,
    handleUndoDuctLastPoint,
    handleCloseDuctEditor,
    handleChangeActiveDuctZone,
    handleTogglePickLeader,
    handleApplyLiveDuctLineInfo,
    handleToggleDuctBoxScanModeOff,
    handleCancelLeaderPick,
    handlePickLeaderForQuickEditSegment,
    handleSelectDuctHudVertex,
    handleDeleteDuctHudVertex,

    // Drawer callbacks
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
  };
}

// Small local wrapper to reuse computePolylineMetrics cleanly inside the controller
function computePolylineMetricsFallback(
  pts: NormalizedPoint[],
  width: number,
  height: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage,
  curves: DuctSegmentCurve[]
): string {
  return computePolylineMetrics(pts, width, height, calibration, displayUnit, language, curves).text;
}
