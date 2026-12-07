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
  GitBranch,
  GitCompareArrows,
  Globe,
  Hand,
  HelpCircle,
  Info,
  Layers,
  Link2,
  ListPlus,
  Loader2,
  Lock,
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
  Unlock,
  Wind,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AiBlueprintAnalysis,
  AiDetectedDimension,
  AiDuctTakeoffResponse,
  AiRecognizedFittingItem,
  AiRecognizedShapeItem,
  AiRecognizedShapesResponse,
  AiSelectLineCandidate,
  AiSelectLineResult,
  AiSuggestedScale,
  AppLanguage,
  CadCurvePrimitive,
  CadDetectedShape,
  CadDiffAlignment,
  CadDiffViewMode,
  CadTraceHypothesis,
  ClearanceLaserMode,
  ClearanceMeasurementMeta,
  CurveMeasurementMeta,
  DetectedDuctFitting,
  DuctCenterlineSnapResult,
  DuctAttachedSymbol,
  DuctElevationRef,
  DuctFittingGroupRow,
  DuctGaugeGuidelineConfig,
  DuctCorridorBoundary,
  DuctLayerSizeGroupRow,
  DuctLeaderTagLink,
  DuctLineInfoSnapshot,
  DuctPickedArcRole,
  DuctPlacementMode,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSmartCursorGuide,
  DuctSnapMode,
  DuctVertexEvent,
  DuctVertexFittingType,
  DuctWallMode,
  EngineLoadProgress,
  FastRecognizedLineResult,
  GiantDuctTraceResult,
  HdViewportTile,
  HvacSystemCategory,
  InspectedVectorTarget,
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
  WorkspaceSnapshot,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  buildDoubleWallDuctSvgData,
  buildSvgPathWithCurves,
  computeAngleDegrees,
  computeArcFromThreePoints,
  computeCurveMeasurementMetrics,
  computeMeasurementsTotals,
  computePolygonMetrics,
  computePolylineMetrics,
  computeViewportNormBounds,
  convertLength,
  findHitDuctSegmentIndex,
  findHitTarget,
  findSegmentMidpointHandle,
  formatDistanceLabel,
  formatNumeric,
  getMeasurementNormBounds,
  getPixelsPerDisplayUnit,
  getScaleFactorPerHeight,
  HitTarget,
  isotropicDistance,
  sampleThreePointArcNorm,
  selectVisibleBulkMeasurementIds,
  solveCircularArcFromThreePoints,
} from '../utils/geometry';
import {
  buildCadRadialMeasurementPayload,
  buildSmartTwoPointArcPayload,
  buildThreePointArcMeasurementPayload,
  findNearestRadialPrimitive,
  formatRadialMeasurementBadgeLines,
  RadialCadPrimitiveHit,
  RadialCurveCommitPayload,
  solveSmartTwoPointArc,
  transformCurveMeasurementGeometry,
} from '../utils/radialArcMeasureEngine';
import {
  applyCommonAngleSnap,
  applyOrthoLock,
  clampCommonAngleThresholdDeg,
  DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
  DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
  findClosestPdfHint,
  findHoveredVectorSegment,
  findHoveredVectorShape,
  findLayerAtCanvasPoint,
  findMagneticSnap,
  formatVisualPolarAngleDeg,
  HoveredVectorShapeHit,
  HVAC_POLAR_ANGLES_DEG,
} from '../utils/snapEngine';
import {
  createCalibrationFromPdfRatio,
  extractLocalPdfDimensionMatches,
  extractPageCadIntelligence,
  LoadedDocument,
  loadDocumentFromBlob,
  renderDocumentPageFast,
  renderPdfRegionRoi,
} from '../utils/pdfEngine';
import { LruPageCache } from '../utils/pdfCache';
import {
  getCachedLoadedDocument,
  isDocumentCached,
  setCachedLoadedDocument,
} from '../utils/docMemoryCache';
import {
  DwgScene,
  filterDwgGpuBuffersByLayers,
  filterDwgGpuBuffersBySingleLayer,
  getDwgLayoutScene,
  hasRenderableDwgGeometry,
  parseDwgBufferFast,
  renderDwgSceneToCanvas,
  renderDwgViewportTextOverlay,
  subscribeDwgHydration,
} from '../utils/dwgEngine';
import { computeDwgDiff } from '../utils/dwgDiffEngine';
import { subscribeShxRegistry } from '../utils/shxFontRegistry';
import {
  createWebGLCadViewport,
  WebGLCadViewportController,
} from '../utils/webglCadRenderer';
import {
  computeViewportRoiPlan,
  findCoveringHdTileInCache,
  getAdaptiveCanvasProfile,
  mergeHdTileCache,
  pickVisibleHdTiles,
} from '../utils/spatialIndex';
import {
  collectAiSelectionCandidates,
  resolveAiSelectedCandidate,
} from '../utils/aiLineSelection';
import {
  buildEnhancedAiSelectionCandidates,
  mergeAiFittingsIntoSchedule,
  refineAiRecognizedShapes,
  snapAiPolylineToGeometry,
} from '../utils/aiGeometrySnapper';
import {
  analyzeDuctDraftPath,
  buildSmartDuctMeasurementLabel,
  CadArcElbowHit,
  CadViewportElbowHighlight,
  centerlineToHeelRadiusMm,
  computeElbowArcLengthMm,
  deleteVertexFromDuctRun,
  findNearestCadArcElbow,
  findNearestCadElbowFromHighlights,
  getDuctFittingEventShortLabel,
  getEffectiveElbowWidthMm,
  heelToCenterlineRadiusMm,
  insertVertexInDuctRun,
  refineDuctRunWithCadGeometry,
  scanCadElbowsInViewport,
  solveArcApexFromRadius,
} from '../utils/smartDuctPathEngine';
import {
  confirmPickedArcWidthWithSecondArc,
  createElbowEntitiesFromPickedResolution,
  pickCadArcNearPoint,
  PickedArcElbowResolution,
  resolvePickedCadArcElbow,
} from '../utils/ductArcPickEngine';
import {
  collectDuctRunTerminals,
  computeIncomingDirectionIso,
  DuctRunTerminal,
  DuctTwoPointElbowBridgeCandidate,
  extractTerminalContinuationDraft,
  findDuctRunTerminalSnap,
  findTwoPointDuctElbowBridge,
  mergeTwoDuctRunsWithElbowBridge,
  solveTangentElbowArcFromDirections,
} from '../utils/ductBetweenElbowEngine';
import {
  isConfidentCadArcElbowHit,
  isConfidentCadMiterElbowHit,
} from '../features/ductTool/ductAimingHelpers';
import {
  collectTraceSegments,
  traceDisjointedPolyline,
} from '../utils/tracePathEngine';
import {
  collectLayerPolylinesForOrder,
  computeLayerDetectedSummary,
} from '../utils/cadGeometry';
import {
  classifyHvacLayerSystem,
  extractVectorSegmentsFromGpuBuffers,
  isLikelyDuctLayer,
  mergeSegmentsIntoGiantRuns,
  recognizeFastLineChain,
  traceGiantDuctLine,
} from '../utils/hvacDuctTakeoff';
import {
  detectVectorDuctCenterline,
  resolveSnapToGeometryCenterline,
} from '../utils/ductCenterlineEngine';
import {
  extractNormalizedAnnotationsFromDwgTexts,
  findMatchingSymbolsAcrossDrawing,
  scanBulkDuctPolylinesAndCenterlines,
} from '../utils/hvacFittingsAndSizesEngine';
import { buildBranchForkDraft } from '../utils/hvacBranchTreeEngine';
import { traceDuctZoneNetwork } from '../utils/hvacZoneNetworkEngine';
import {
  resolveDuctSmartGuide,
  resolveOneClickCorridorAdvance,
} from '../utils/hvacSmartSnapGuide';
import {
  computeVertexNudgeNorm,
  resolveDuctLineInfo,
} from '../utils/ductLineInfoEngine';
import {
  ActiveDuctZoneState,
  applyCalloutToActiveDuctZone,
  AutoPromotedTransitionInfo,
  buildReducerContinueTransition,
  buildSegmentSpecFromActiveZone,
  createActiveDuctZoneFromMeta,
  findNearestUserVertex,
  formatMmForUnit,
  hasZoneSizeChanged,
  MainDuctSizeSnapshot,
  overlayLiveMainDraftMetaOnDuctMeta,
  propagateMainDuctSizeToSegments,
  reconcileDuctRunTransitions,
  ReconcileTriggerKind,
  resolveDoubleWallSegmentStartWidths,
  resolveDoubleWallSegmentStartWidthsFromMeta,
  resolveDuctCalloutTargetAction,
  resolveDuctSnapPolicy,
  resolveInLineReducerSegmentTransition,
  shouldPreferPreviousBridgeReducerOverCurrentSegment,
} from '../utils/ductSnapAndReducer';
import {
  detectLocalSegmentDuctInfo,
  remapDuctSegmentsOnDelete,
  sanitizeDuctSegmentsList,
} from '../utils/ductMainLineSegments';
import { cfmToLps, lpsToCfm, resolveRunSectionsWithElevations } from '../utils/hvacSectionSizingEngine';
import {
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from '../utils/hvacFittingAutoNameInfo';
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
  getProjectData,
  getProjectFileBlob,
  saveProjectDwgSceneCache,
  saveWorkspaceState,
} from '../utils/storage';
import { buildExportFile, ExportOptions, triggerBlobDownload } from '../utils/exportEngine';
import { CalibrationModal } from './CalibrationModal';
import { DuctDrawerTab, DuctOrderDrawer } from './DuctOrderDrawer';
import { ExportModal } from './ExportModal';
import { MagnifierLoupe } from './MagnifierLoupe';
import { QuickScaleBar } from './QuickScaleBar';
import { DuctMeasurementUpdatePayload, FocusPointsTarget, QuantitiesDrawer } from './QuantitiesDrawer';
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
import {
  getDuctLineCounterSummary,
  getNextDuctLineNumber,
  listUniqueOptionGroups,
} from '../utils/ductOrderGroups';
import { LayersDrawer } from './LayersDrawer';
import { ShapeInfoPanel } from './ShapeInfoPanel';
import { AiSelectLineBar } from './AiSelectLineBar';
import { AiScanPanel } from './AiScanPanel';
import { PageNavigatorModal } from './PageNavigatorModal';
import { BlueprintMinimap } from './BlueprintMinimap';
import { DynamicScaleBar } from './DynamicScaleBar';
import { EngineProgressCard } from './EngineProgressCard';
import { SmartDuctDraftMetaState, ReducerEndMetaState, SmartDuctRunHud } from './SmartDuctRunHud';
import { DuctSegmentQuickEditPopover } from './DuctSegmentQuickEditPopover';
import { FloatingMeasurementEditBar } from './FloatingMeasurementEditBar';
import { ClearanceHudBar } from './ClearanceHudBar';
import { useAndroidBackHandler } from '../hooks/useAndroidBackButton';
import { useDuctToolController } from '../hooks/useDuctToolController';
import { getHiddenLayerSetKey } from '../utils/ductLayerFilter';
import {
  buildDuctOuterCasingProfiles,
  ClearanceProbeResult,
  ClearanceSpanCandidate,
  DuctOuterCasingProfile,
  evaluateClearanceStatus,
  findClearanceSourceAtPoint,
  getClearanceStatusStyle,
  LockedClearanceSource,
  normalizeMinClearanceMm,
  resolveClearanceProbe,
} from '../utils/clearanceMeasureEngine';
import type { CustomOrderAccessoryItem } from '../utils/hvacProcurementOrder';
import {
  loadProjectTakeoffItems,
  mergeTakeoffItemsBySpec,
  saveProjectTakeoffItems,
} from '../utils/projectTakeoffStorage';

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

const TOOL_COLORS: Record<ToolMode, string> = {
  PAN: '#00E5FF',
  SCALE: '#FFB300',
  DISTANCE: '#00E5FF',
  CLEARANCE: '#22D3EE',
  DUCT: '#F59E0B',
  ANGLE: '#FB7185',
  AREA: '#34D399',
  NOTE: '#A78BFA',
};

const LINE_COLOR_PALETTE = [
  '#00E5FF',
  '#34D399',
  '#FFB300',
  '#FB7185',
  '#A78BFA',
  '#F8FAFC',
];

const STROKE_WIDTH_OPTIONS = [1.5, 2.2, 3.5] as const;

const PDF_SCALE_RATIOS = [10, 20, 25, 50, 75, 100, 150, 200, 250, 500];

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

let nextHdTileUid = 1;
const hdTileUidMap = new WeakMap<HdViewportTile, number>();
function getHdTileUid(tile: HdViewportTile): number {
  let id = hdTileUidMap.get(tile);
  if (!id) {
    id = nextHdTileUid++;
    hdTileUidMap.set(tile, id);
  }
  return id;
}

interface HdRoiTileLayerProps {
  tile: HdViewportTile;
  isPrimary: boolean;
  cadDarkMode: boolean;
  liveTransformRef: React.MutableRefObject<{ zoom: number; panX: number; panY: number }>;
  tileWrapperRefs: React.MutableRefObject<Map<HdViewportTile, HTMLDivElement>>;
}

const HdRoiTileLayer: React.FC<HdRoiTileLayerProps> = React.memo(
  ({ tile, isPrimary, cadDarkMode, liveTransformRef, tileWrapperRefs }) => {
    const wrapperRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      tileWrapperRefs.current.set(tile, wrapper);
      const cur = liveTransformRef.current;
      wrapper.style.transform = `translate3d(${cur.panX + tile.baseX * cur.zoom}px, ${cur.panY + tile.baseY * cur.zoom}px, 0)`;
      wrapper.style.width = `${tile.baseW * cur.zoom}px`;
      wrapper.style.height = `${tile.baseH * cur.zoom}px`;
      return () => {
        if (tileWrapperRefs.current.get(tile) === wrapper) {
          tileWrapperRefs.current.delete(tile);
        }
      };
    }, [tile, liveTransformRef, tileWrapperRefs]);

    useEffect(() => {
      const target = canvasRef.current;
      if (!target) return;
      if (target.width !== tile.canvas.width || target.height !== tile.canvas.height) {
        target.width = tile.canvas.width;
        target.height = tile.canvas.height;
      }
      const ctx = target.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, target.width, target.height);
      ctx.drawImage(tile.canvas, 0, 0);
    }, [tile]);

    const cur = liveTransformRef.current;
    return (
      <div
        ref={wrapperRef}
        className="pointer-events-none absolute left-0 top-0 z-[2] overflow-hidden"
        style={{
          transform: `translate3d(${cur.panX + tile.baseX * cur.zoom}px, ${cur.panY + tile.baseY * cur.zoom}px, 0)`,
          width: tile.baseW * cur.zoom,
          height: tile.baseH * cur.zoom,
        }}
      >
        <canvas
          ref={canvasRef}
          data-testid={isPrimary ? 'hd-roi-canvas' : 'hd-roi-tile-bg'}
          className="block h-full w-full"
          style={
            cadDarkMode
              ? { filter: 'invert(0.91) hue-rotate(180deg) contrast(1.06)' }
              : undefined
          }
        />
      </div>
    );
  }
);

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
  const ductSnapMode: DuctSnapMode = preferences.ductSnapMode ?? 'STRAIGHT';
  const ductDimUnit: 'mm' | 'cm' = preferences.ductDimensionUnit ?? 'mm';
  const orthoEnabled = preferences.orthoEnabled ?? false;
  const commonAngleSnapEnabled = preferences.commonAngleSnapEnabled ?? true;
  const angleSnapThreshold90Deg = clampCommonAngleThresholdDeg(
    preferences.angleSnapThreshold90Deg,
    DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG
  );
  const angleSnapThreshold45Deg = clampCommonAngleThresholdDeg(
    preferences.angleSnapThreshold45Deg,
    DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG
  );
  const chainMode = preferences.chainMode ?? false;
  const showSegmentLengths = preferences.showSegmentLengths ?? true;
  const showMeasurementLabels = preferences.showMeasurementLabels ?? true;
  const highlightLayerShapes = preferences.highlightLayerShapes ?? true;
  const applyScaleToAllPages = preferences.applyScaleToAllPages ?? true;
  const hoverMeasureEnabled = preferences.hoverMeasureEnabled ?? true;
  const preferredStrokeColor = preferences.preferredStrokeColor ?? '#00E5FF';
  const preferredStrokeWidth = preferences.preferredStrokeWidth ?? 2.2;
  const cadDarkMode = preferences.darkBlueprint ?? false;
  const cadLineWeight = preferences.cadLineWeight ?? 1.0;
  const ductGaugeGuideline = preferences.ductGaugeGuideline ?? null;
  const ductSheetWidthM = preferences.ductSheetWidthM;
  const ductSheetLengthM = preferences.ductSheetLengthM;
  const minClearanceMm = normalizeMinClearanceMm(preferences.minClearanceMm);
  const ductInsulationEnabled = preferences.ductInsulationEnabled ?? false;
  const ductInsulationThicknessMm =
    typeof preferences.ductInsulationThicknessMm === 'number' &&
    Number.isFinite(preferences.ductInsulationThicknessMm) &&
    preferences.ductInsulationThicknessMm >= 0
      ? preferences.ductInsulationThicknessMm
      : 25;

  // Document & Page state
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [currentPageIndex, setCurrentPageIndex] = useState(0);
  const [renderedPage, setRenderedPage] = useState<RenderedPage | null>(null);
  const [hdTiles, setHdTiles] = useState<HdViewportTile[]>([]);
  const [hdTileStyleKey, setHdTileStyleKey] = useState('');
  const [pageTitles, setPageTitles] = useState<Record<number, string>>({});
  const [isPageNavOpen, setIsPageNavOpen] = useState(false);
  const [isZoomPresetsOpen, setIsZoomPresetsOpen] = useState(false);
  const [isDisplayMenuOpen, setIsDisplayMenuOpen] = useState(false);
  const [settingsActiveTab, setSettingsActiveTab] = useState<WorkspaceSettingsTabId>('DISPLAY');
  const [isLoadingDoc, setIsLoadingDoc] = useState(true);
  const [docLoadProgress, setDocLoadProgress] = useState<EngineLoadProgress | null>(null);
  const [cadIndexProgress, setCadIndexProgress] = useState<EngineLoadProgress | null>(null);
  const [docError, setDocError] = useState<string | null>(null);

  const pageCacheRef = useRef<LruPageCache<RenderedPage>>(
    new LruPageCache<RenderedPage>(8, (_idx, evicted) => {
      evicted.canvas.width = 0;
      evicted.canvas.height = 0;
    })
  );
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hdTileWrapperRefs = useRef<Map<HdViewportTile, HTMLDivElement>>(new Map());
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cadTextCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const webglCtrlRef = useRef<WebGLCadViewportController | null>(null);
  const renderedSizeRef = useRef<{ width: number; height: number } | null>(null);
  const [isWebGLCadActive, setIsWebGLCadActive] = useState(false);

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
  const [hoveredShape, setHoveredShape] = useState<HoveredVectorShapeHit | null>(null);
  const [hoveredGiantDuct, setHoveredGiantDuct] = useState<GiantDuctTraceResult | null>(null);
  const [hoveredCenterline, setHoveredCenterline] = useState<DuctCenterlineSnapResult | null>(null);
  const [hoverScreen, setHoverScreen] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPointerDownOnCanvas, setIsPointerDownOnCanvas] = useState(false);
  const [isDraggingAnyHandle, setIsDraggingAnyHandle] = useState(false);
  const [isPanningGesture, setIsPanningGesture] = useState(false);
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
  const [ductSystemManuallySet, setDuctSystemManuallySet] = useState(false);
  const [draftNudgeStepPx, setDraftNudgeStepPx] = useState<1 | 5>(1);
  const [isStyleMenuOpen, setIsStyleMenuOpen] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isMobileAssistsOpen, setIsMobileAssistsOpen] = useState(false);
  const [isHintDismissed, setIsHintDismissed] = useState(false);
  const [shiftHeld, setShiftHeld] = useState(false);
  const [clearanceLaserMode, setClearanceLaserMode] = useState<ClearanceLaserMode>(
    () => preferences.clearanceLaserMode ?? 'AUTO_PAIR'
  );
  const [clearanceCrossDir, setClearanceCrossDir] = useState<
    'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W'
  >('AUTO_SHORTEST');
  const [lockedClearanceSource, setLockedClearanceSource] =
    useState<LockedClearanceSource | null>(null);
  const [liveClearanceProbe, setLiveClearanceProbe] = useState<ClearanceProbeResult | null>(
    null
  );
  const [isCommandsOpen, setIsCommandsOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    target: HitTarget | null;
    mode: 'DRAWING' | 'PENDING_SCALE' | 'SCALE' | 'MEASUREMENT' | 'VECTOR';
    vectorTarget?: InspectedVectorTarget;
  } | null>(null);

  // Quick Scale Bar vs Custom Calibration Modal
  const [pendingQuickScale, setPendingQuickScale] = useState<{
    p1: NormalizedPoint;
    p2: NormalizedPoint;
  } | null>(null);
  const [pendingCalModal, setPendingCalModal] = useState<{
    p1: NormalizedPoint;
    p2: NormalizedPoint;
    isEditExisting: boolean;
  } | null>(null);

  // Quantities Drawer, DWG Layers Drawer, HVAC Duct Order Drawer, Shape Info & AI Line Selector
  const [isQuantitiesOpen, setIsQuantitiesOpen] = useState(false);
  const [isLayersOpen, setIsLayersOpen] = useState(false);
  const [isDuctOrderOpen, setIsDuctOrderOpen] = useState(false);
  const [requestedDuctTab, setRequestedDuctTab] = useState<DuctDrawerTab | null>(null);
  const [hiddenLayerIndices, setHiddenLayerIndices] = useState<Set<number>>(() => new Set());
  const [isolatedLayerIndex, setIsolatedLayerIndex] = useState<number | null>(null);
  const isolatedSnapshotRef = useRef<number[] | null>(null);
  const [isLayerPickerActive, setIsLayerPickerActive] = useState(false);
  const [pickedLayerIndex, setPickedLayerIndex] = useState<number | null>(null);
  const [hoveredLayerIndex, setHoveredLayerIndex] = useState<number | null>(null);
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
  const layerSpotlightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const spotlightBuffersRef = useRef<{
    layerIndex: number;
    isHover: boolean;
    gpuLineCoords: Float32Array;
    gpuLineVertexCount: number;
    gpuFillCoords: Float32Array;
    gpuFillVertexCount: number;
    fallbackSegments?: PdfVectorSegment[];
    detectedShapes?: CadDetectedShape[];
  } | null>(null);
  const [inspectedTarget, setInspectedTarget] = useState<InspectedVectorTarget | null>(null);
  const [highlightedEdgeIndex, setHighlightedEdgeIndex] = useState<number | null>(null);

  const [isAiPanelOpen, setIsAiPanelOpen] = useState(false);
  const [isAiScanning, setIsAiScanning] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AiBlueprintAnalysis | null>(null);
  const [isAiDuctScanning, setIsAiDuctScanning] = useState(false);
  const [aiDuctError, setAiDuctError] = useState<string | null>(null);
  const [aiDuctSummary, setAiDuctSummary] = useState<string | null>(null);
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

  // AI View Shape & Fitting Recognition
  const [isAiViewScanning, setIsAiViewScanning] = useState(false);
  const [aiScannedShapes, setAiScannedShapes] = useState<AiRecognizedShapeItem[]>([]);
  const [aiScannedSummary, setAiScannedSummary] = useState<string | null>(null);
  const [aiRecognizedFittings, setAiRecognizedFittings] = useState<DetectedDuctFitting[]>([]);
  const [isAiScanningFittings, setIsAiScanningFittings] = useState(false);

  // Smart Point-to-Point Duct Run State
  const [ductDrawMode, setDuctDrawMode] = useState<'P2P' | 'AUTO'>('P2P');
  const [ductPlacementMode, setDuctPlacementMode] = useState<DuctPlacementMode>('STRAIGHT');
  const [elbowSubMode, setElbowSubMode] = useState<'AUTO' | 'THREE_PT'>('AUTO');
  const [pendingArcApex, setPendingArcApex] = useState<NormalizedPoint | null>(null);
  const [pickedArcElbowState, setPickedArcElbowState] = useState<{
    resolution: PickedArcElbowResolution;
    appliedSegmentIndex?: number;
    appliedVertexIndex?: number;
  } | null>(null);
  const [draftSegmentCurves, setDraftSegmentCurves] = useState<DuctSegmentCurve[]>([]);
  const [measureSubMode, setMeasureSubMode] = useState<'P2P' | 'ARC' | 'AUTO'>('P2P');
  const [arcBuildMethod, setArcBuildMethod] = useState<
    'AUTO_2PT' | 'ELBOW_90' | 'HALF_180' | 'THREE_PT'
  >('AUTO_2PT');
  const [arcBulgeSide, setArcBulgeSide] = useState<1 | -1>(1);
  const [hoveredRadialPrimitive, setHoveredRadialPrimitive] = useState<RadialCadPrimitiveHit | null>(null);
  const [measurementSegmentMode, setMeasurementSegmentMode] = useState<'STRAIGHT' | 'ARC'>('STRAIGHT');
  const [reducerEndMeta, setReducerEndMeta] = useState<ReducerEndMetaState>({
    widthMm: '',
    heightMm: '',
    diameterMm: '',
    reducerAlignment: 'MIDDLE',
    eccentricSide: 'CENTER',
  });
  const [focusedVertex, setFocusedVertex] = useState<{
    scope: 'DRAFT' | 'MEASUREMENT';
    itemId?: string;
    vertexIndex: number;
  } | null>(null);
  const [isDuctBoxScanMode, setIsDuctBoxScanMode] = useState(false);
  const [ductMarqueePurpose, setDuctMarqueePurpose] = useState<'SCAN' | 'ZONE_NETWORK'>('SCAN');
  const [ductBoxMarqueeRect, setDuctBoxMarqueeRect] = useState<NormalizedRect | null>(null);
  const [latestScanLayerSizeGroups, setLatestScanLayerSizeGroups] = useState<
    DuctLayerSizeGroupRow[]
  >([]);
  const [latestScanSummaryText, setLatestScanSummaryText] = useState<string | null>(null);
  const [hoveredCadArc, setHoveredCadArc] = useState<{
    hit: CadArcElbowHit;
    label: string;
  } | null>(null);
  const [hoveredCadElbow, setHoveredCadElbow] = useState<{
    hit: CadViewportElbowHighlight;
    label: string;
  } | null>(null);
  const [hoveredBridgeElbow, setHoveredBridgeElbow] =
    useState<DuctTwoPointElbowBridgeCandidate | null>(null);
  const [ductStopAtCrossLines, setDuctStopAtCrossLines] = useState(true);
  const [hoveredDuctGuide, setHoveredDuctGuide] = useState<DuctSmartCursorGuide | null>(null);
  const [editingDuctMeasurementId, setEditingDuctMeasurementId] = useState<string | null>(null);
  const [ductHudSheetSignal, setDuctHudSheetSignal] = useState(0);
  const [focusDuctSizeSignal, setFocusDuctSizeSignal] = useState(0);
  const handleChangeDuctSnapMode = useCallback(
    (mode: DuctSnapMode) => {
      onUpdatePreferences({ ductSnapMode: mode });
      if (mode !== 'CAD') {
        setHoveredCenterline(null);
        setHoveredDuctGuide(null);
      }
      if (mode === 'FREE') {
        setHoveredCadArc(null);
        setHoveredCadElbow(null);
        setHoveredBridgeElbow(null);
      }
    },
    [onUpdatePreferences]
  );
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
  const [smartViewportScan, setSmartViewportScan] = useState<SmartViewportDuctScan | null>(null);
  const [smartScanAiOverlay, setSmartScanAiOverlay] = useState<{
    ductLines: SmartDetectedDuctLine[];
    symbols: SmartDetectedHvacSymbol[];
    summary?: string;
  } | null>(null);
  const [isSmartAiScanning, setIsSmartAiScanning] = useState(false);
  const [hoveredSmartSymbol, setHoveredSmartSymbol] = useState<SmartDetectedHvacSymbol | null>(
    null
  );
  const [draftAttachedSymbols, setDraftAttachedSymbols] = useState<DuctAttachedSymbol[]>([]);
  const [ductLeaderPickTarget, setDuctLeaderPickTarget] = useState<{
    mode: 'DRAFT_MAIN' | 'DRAFT_SEGMENT' | 'MEASUREMENT_SEGMENT';
    itemId?: string;
    segIdx?: number;
    returnToDrawer?: 'QUANTITIES' | 'DUCT_ORDER';
  } | null>(null);
  const [tagReadMarqueeRect, setTagReadMarqueeRect] = useState<NormalizedRect | null>(null);
  const [isAiReadingLeader, setIsAiReadingLeader] = useState(false);
  const [activeLeaderTether, setActiveLeaderTether] = useState<DuctLeaderTagLink | null>(null);
  const [ductFlowUnitSignal, setDuctFlowUnitSignal] = useState<{
    unit: 'CFM' | 'LS';
    lps?: number;
    seq: number;
  } | null>(null);

  // Export modal, SHX updates, DWG revision diff & toast
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<{
    label: string;
    layerIndex: number;
  } | null>(null);
  const [cadHydrationRev, setCadHydrationRev] = useState(0);
  const [shxRevision, setShxRevision] = useState(0);
  const diffInputRef = useRef<HTMLInputElement | null>(null);
  const [diffRevisionDoc, setDiffRevisionDoc] = useState<{
    filename: string;
    rootScene: DwgScene;
  } | null>(null);
  const [diffViewMode, setDiffViewMode] = useState<CadDiffViewMode>('OVERLAY');
  const [diffAlignMode, setDiffAlignMode] = useState<CadDiffAlignment>('WORLD');
  const [isDiffLoading, setIsDiffLoading] = useState(false);

  useEffect(() => {
    return subscribeShxRegistry(() => {
      setShxRevision((v) => v + 1);
    });
  }, []);

  // Viewport Transform (pan & zoom)
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const baseTransformRef = useRef<HTMLDivElement | null>(null);
  const stageTransformRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1000, height: 680 });
  const [zoom, setZoom] = useState(1);
  const [fitScale, setFitScale] = useState(1);
  const [fullFitScale, setFullFitScale] = useState(1);
  const [focusFitScale, setFocusFitScale] = useState(1);
  const [cadViewMode, setCadViewMode] = useState<'FOCUS' | 'FULL'>('FULL');
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const focusBounds = renderedPage?.cadFocusBounds ?? null;
  const minZoomScale = Math.max(0.02, Math.min(fullFitScale, fitScale) * 0.4);
  const maxZoomScale = Math.max(fullFitScale, focusFitScale) * 48.0;
  const liveTransformRef = useRef({ zoom: 1, panX: 0, panY: 0 });
  const rafTransformRef = useRef<number | null>(null);
  const panZoomReactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastReactSyncTimeRef = useRef<number>(0);
  const gpuRedrawRafRef = useRef<number | null>(null);
  const wheelIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const fastPoolCacheRef = useRef<{
    gpuLineCoords: Float32Array | undefined;
    gpuLineVertexCount: number;
    hiddenKey: string;
    cellX: number;
    cellY: number;
    pool: PdfVectorSegment[];
  } | null>(null);
  const ductCtrlStateRef = useRef<ReturnType<typeof useDuctToolController> | null>(null);
  const ductPlacementModeRef = useRef<DuctPlacementMode>('STRAIGHT');
  const ductStopAtCrossLinesRef = useRef<boolean>(true);
  const effectiveDuctHiddenLayersRef = useRef<ReadonlySet<number>>(hiddenLayerIndices);
  const [isGesturingFast, setIsGesturingFast] = useState(false);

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
  const deviceMemoryGb =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined;
  const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  const adaptiveProfile = useMemo(
    () =>
      getAdaptiveCanvasProfile({
        viewportWidth: viewportSize.width,
        viewportHeight: viewportSize.height,
        devicePixelRatio: deviceDpr,
        deviceMemoryGb,
        isCoarsePointer,
      }),
    [viewportSize.width, viewportSize.height, deviceDpr, deviceMemoryGb, isCoarsePointer]
  );

  const adaptiveProfileRef = useRef(adaptiveProfile);
  adaptiveProfileRef.current = adaptiveProfile;
  const cadDarkModeRef = useRef(cadDarkMode);
  cadDarkModeRef.current = cadDarkMode;
  const cadLineWeightRef = useRef(cadLineWeight);
  cadLineWeightRef.current = cadLineWeight;
  const isWebGLCadActiveRef = useRef(isWebGLCadActive);
  isWebGLCadActiveRef.current = isWebGLCadActive;
  const isGesturingFastRef = useRef(isGesturingFast);
  isGesturingFastRef.current = isGesturingFast;
  const isPanningGestureRef = useRef(isPanningGesture);
  isPanningGestureRef.current = isPanningGesture;
  const hiddenLayerIndicesRef = useRef(hiddenLayerIndices);
  hiddenLayerIndicesRef.current = hiddenLayerIndices;
  const hdTilesRef = useRef<HdViewportTile[]>(hdTiles);
  hdTilesRef.current = hdTiles;
  const hdTileStyleKeyRef = useRef<string>(hdTileStyleKey);
  hdTileStyleKeyRef.current = hdTileStyleKey;
  const activeDwgSceneRef = useRef<DwgScene | undefined>(undefined);

  useEffect(() => {
    pageCacheRef.current.setMaxEntries(adaptiveProfile.pageCacheSize);
  }, [adaptiveProfile.pageCacheSize]);

  const drawLiveWebGLFrame = useCallback(() => {
    const ctrl = webglCtrlRef.current;
    const stageSize = renderedSizeRef.current;
    const vpEl = viewportRef.current;
    const glCanvas = webglCanvasRef.current;
    if (
      !isWebGLCadActiveRef.current ||
      !ctrl ||
      !ctrl.isReady() ||
      !stageSize ||
      !vpEl ||
      !glCanvas ||
      glCanvas.clientWidth <= 0 ||
      glCanvas.clientHeight <= 0
    ) {
      return;
    }
    const cur = liveTransformRef.current;
    const prof = adaptiveProfileRef.current;
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    ctrl.renderFrame({
      stageWidth: stageSize.width,
      stageHeight: stageSize.height,
      panX: cur.panX,
      panY: cur.panY,
      zoom: cur.zoom,
      viewportWidth: vpEl.clientWidth,
      viewportHeight: vpEl.clientHeight,
      dpr: Math.min(prof.maxWebGlDpr, rawDpr),
      darkMode: cadDarkModeRef.current,
      lineWidth: cadLineWeightRef.current * prof.minLineWidthBoost,
      interacting: isGesturingFastRef.current || isPanningGestureRef.current,
      mobileProfile: prof.isMobileProfile,
    });
  }, []);

  const drawCadTextFrame = useCallback(() => {
    const canvas = cadTextCanvasRef.current;
    const stageSize = renderedSizeRef.current;
    const vpEl = viewportRef.current;
    const scene = activeDwgSceneRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!isWebGLCadActiveRef.current || !scene || !stageSize || !vpEl) {
      if (canvas.width > 0 && canvas.height > 0) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const vw = vpEl.clientWidth;
    const vh = vpEl.clientHeight;
    if (vw <= 0 || vh <= 0) return;
    const prof = adaptiveProfileRef.current;
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const dpr = Math.min(prof.maxWebGlDpr, rawDpr);
    const targetW = Math.max(1, Math.round(vw * dpr));
    const targetH = Math.max(1, Math.round(vh * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const cur = liveTransformRef.current;
    renderDwgViewportTextOverlay(ctx, scene, {
      viewportWidth: vw,
      viewportHeight: vh,
      stageWidth: stageSize.width,
      stageHeight: stageSize.height,
      panX: cur.panX,
      panY: cur.panY,
      zoom: cur.zoom,
      dpr,
      darkTheme: cadDarkModeRef.current,
      lineWeight: cadLineWeightRef.current,
      hiddenLayerIndices: hiddenLayerIndicesRef.current,
      isGesturing: isGesturingFastRef.current || isPanningGestureRef.current,
    });
  }, []);

  const drawSpotlightFrame = useCallback(() => {
    const canvas = layerSpotlightCanvasRef.current;
    const stageSize = renderedSizeRef.current;
    const vpEl = viewportRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const spot = spotlightBuffersRef.current;
    if (!spot || !stageSize || !vpEl) {
      if (canvas.width > 0 && canvas.height > 0) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const targetW = Math.max(1, Math.round(vpEl.clientWidth * dpr));
    const targetH = Math.max(1, Math.round(vpEl.clientHeight * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vpEl.clientWidth, vpEl.clientHeight);

    const cur = liveTransformRef.current;
    const wPx = stageSize.width * cur.zoom;
    const hPx = stageSize.height * cur.zoom;
    if (wPx <= 0 || hPx <= 0) return;

    const visMinX = (-cur.panX - 16) / wPx;
    const visMaxX = (vpEl.clientWidth - cur.panX + 16) / wPx;
    const visMinY = (-cur.panY - 16) / hPx;
    const visMaxY = (vpEl.clientHeight - cur.panY + 16) / hPx;

    if (spot.gpuFillVertexCount >= 3) {
      ctx.fillStyle = spot.isHover ? 'rgba(0, 229, 255, 0.22)' : 'rgba(52, 211, 153, 0.12)';
      ctx.beginPath();
      const fc = spot.gpuFillCoords;
      for (let v = 0; v + 2 < spot.gpuFillVertexCount; v += 3) {
        const o = v * 2;
        ctx.moveTo(cur.panX + fc[o] * wPx, cur.panY + fc[o + 1] * hPx);
        ctx.lineTo(cur.panX + fc[o + 2] * wPx, cur.panY + fc[o + 3] * hPx);
        ctx.lineTo(cur.panX + fc[o + 4] * wPx, cur.panY + fc[o + 5] * hPx);
        ctx.closePath();
      }
      ctx.fill();
    }

    if (spot.isHover) {
      ctx.strokeStyle = '#00E5FF';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();

      if (spot.gpuLineVertexCount >= 2) {
        const lc = spot.gpuLineCoords;
        const segs = spot.gpuLineVertexCount >> 1;
        for (let s = 0; s < segs; s++) {
          const o = s * 4;
          const x1 = lc[o];
          const y1 = lc[o + 1];
          const x2 = lc[o + 2];
          const y2 = lc[o + 3];
          if (
            (x1 < visMinX && x2 < visMinX) ||
            (x1 > visMaxX && x2 > visMaxX) ||
            (y1 < visMinY && y2 < visMinY) ||
            (y1 > visMaxY && y2 > visMaxY)
          ) {
            continue;
          }
          ctx.moveTo(cur.panX + x1 * wPx, cur.panY + y1 * hPx);
          ctx.lineTo(cur.panX + x2 * wPx, cur.panY + y2 * hPx);
        }
      } else if (spot.fallbackSegments) {
        for (const seg of spot.fallbackSegments) {
          ctx.moveTo(cur.panX + seg.p1.x * wPx, cur.panY + seg.p1.y * hPx);
          ctx.lineTo(cur.panX + seg.p2.x * wPx, cur.panY + seg.p2.y * hPx);
        }
      }
      ctx.stroke();
    }

    // Highlight all detected open polylines (cyan glow) & closed shapes (emerald fill + contour)
    const shapes = spot.detectedShapes;
    if (shapes && shapes.length > 0) {
      const visibleOpen: CadDetectedShape[] = [];
      const visibleClosed: CadDetectedShape[] = [];
      for (let i = 0; i < shapes.length; i++) {
        const sh = shapes[i];
        if (
          sh.maxX < visMinX ||
          sh.minX > visMaxX ||
          sh.maxY < visMinY ||
          sh.minY > visMaxY
        ) {
          continue;
        }
        if (sh.closed && sh.points.length >= 3) visibleClosed.push(sh);
        else if (sh.points.length >= 2) visibleOpen.push(sh);
      }

      if (visibleClosed.length > 0) {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.92)';
        ctx.lineWidth = 2.0;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < visibleClosed.length; i++) {
          const pts = visibleClosed[i].points;
          ctx.moveTo(cur.panX + pts[0].x * wPx, cur.panY + pts[0].y * hPx);
          for (let j = 1; j < pts.length; j++) {
            ctx.lineTo(cur.panX + pts[j].x * wPx, cur.panY + pts[j].y * hPx);
          }
          ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();
      }

      if (visibleOpen.length > 0) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < visibleOpen.length; i++) {
          const pts = visibleOpen[i].points;
          ctx.moveTo(cur.panX + pts[0].x * wPx, cur.panY + pts[0].y * hPx);
          for (let j = 1; j < pts.length; j++) {
            ctx.lineTo(cur.panX + pts[j].x * wPx, cur.panY + pts[j].y * hPx);
          }
        }
        // Soft outer halo + crisp cyan core stroke
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.28)';
        ctx.lineWidth = 5.5;
        ctx.stroke();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2.1;
        ctx.stroke();

        // Crisp endpoint markers when zoomed to reasonable count
        if (visibleOpen.length <= 280) {
          ctx.fillStyle = '#F8FAFC';
          ctx.strokeStyle = '#00E5FF';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (let i = 0; i < visibleOpen.length; i++) {
            const pts = visibleOpen[i].points;
            const first = pts[0];
            const last = pts[pts.length - 1];
            const fx = cur.panX + first.x * wPx;
            const fy = cur.panY + first.y * hPx;
            ctx.moveTo(fx + 2.6, fy);
            ctx.arc(fx, fy, 2.6, 0, Math.PI * 2);
            const lx = cur.panX + last.x * wPx;
            const ly = cur.panY + last.y * hPx;
            ctx.moveTo(lx + 2.6, ly);
            ctx.arc(lx, ly, 2.6, 0, Math.PI * 2);
          }
          ctx.fill();
          ctx.stroke();
        }
      }
    }
  }, []);

  const scheduleGpuRedraw = useCallback(() => {
    if (gpuRedrawRafRef.current !== null) return;
    gpuRedrawRafRef.current = requestAnimationFrame(() => {
      gpuRedrawRafRef.current = null;
      drawLiveWebGLFrame();
      drawCadTextFrame();
      drawSpotlightFrame();
    });
  }, [drawLiveWebGLFrame, drawCadTextFrame, drawSpotlightFrame]);

  const commitViewportTransform = useCallback(
    (nextZoom: number, nextPanX: number, nextPanY: number, rafCoalesce = true) => {
      liveTransformRef.current = { zoom: nextZoom, panX: nextPanX, panY: nextPanY };
      const tf = `translate3d(${nextPanX}px, ${nextPanY}px, 0) scale(${nextZoom})`;
      if (baseTransformRef.current) {
        baseTransformRef.current.style.transform = tf;
      }
      if (stageTransformRef.current) {
        stageTransformRef.current.style.transform = tf;
      }
      hdTileWrapperRefs.current.forEach((el, tile) => {
        el.style.transform = `translate3d(${nextPanX + tile.baseX * nextZoom}px, ${nextPanY + tile.baseY * nextZoom}px, 0)`;
        el.style.width = `${tile.baseW * nextZoom}px`;
        el.style.height = `${tile.baseH * nextZoom}px`;
      });
      if (gpuRedrawRafRef.current !== null) {
        cancelAnimationFrame(gpuRedrawRafRef.current);
        gpuRedrawRafRef.current = null;
      }
      drawLiveWebGLFrame();
      drawCadTextFrame();
      drawSpotlightFrame();

      if (!rafCoalesce) {
        if (rafTransformRef.current !== null) {
          cancelAnimationFrame(rafTransformRef.current);
          rafTransformRef.current = null;
        }
        if (panZoomReactTimerRef.current !== null) {
          clearTimeout(panZoomReactTimerRef.current);
          panZoomReactTimerRef.current = null;
        }
        lastReactSyncTimeRef.current = performance.now();
        setZoom(nextZoom);
        setPan({ x: nextPanX, y: nextPanY });
        return;
      }

      // Skip React re-renders completely while an active pan, pinch, or wheel gesture is in flight;
      // GPU DOM transforms + WebGL frames already track liveTransformRef at 60fps and sync on settle.
      if (
        isPanningGestureRef.current ||
        wasPinchingRef.current ||
        wheelIdleTimerRef.current !== null
      ) {
        return;
      }

      const now = performance.now();
      const elapsed = now - lastReactSyncTimeRef.current;
      if (elapsed >= 90) {
        lastReactSyncTimeRef.current = now;
        if (panZoomReactTimerRef.current !== null) {
          clearTimeout(panZoomReactTimerRef.current);
          panZoomReactTimerRef.current = null;
        }
        setZoom(nextZoom);
        setPan({ x: nextPanX, y: nextPanY });
      } else if (panZoomReactTimerRef.current === null) {
        panZoomReactTimerRef.current = setTimeout(() => {
          panZoomReactTimerRef.current = null;
          lastReactSyncTimeRef.current = performance.now();
          const cur = liveTransformRef.current;
          setZoom(cur.zoom);
          setPan({ x: cur.panX, y: cur.panY });
        }, Math.max(16, 90 - elapsed));
      }
    },
    [drawLiveWebGLFrame, drawCadTextFrame, drawSpotlightFrame]
  );

  useEffect(() => {
    return () => {
      if (rafTransformRef.current !== null) {
        cancelAnimationFrame(rafTransformRef.current);
      }
      if (gpuRedrawRafRef.current !== null) {
        cancelAnimationFrame(gpuRedrawRafRef.current);
      }
      if (panZoomReactTimerRef.current !== null) {
        clearTimeout(panZoomReactTimerRef.current);
      }
      if (wheelIdleTimerRef.current !== null) {
        clearTimeout(wheelIdleTimerRef.current);
      }
      if (webglCtrlRef.current) {
        webglCtrlRef.current.dispose();
        webglCtrlRef.current = null;
      }
    };
  }, []);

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
  const dragPendingScaleRef = useRef<{
    endpointIndex: 0 | 1;
  } | null>(null);
  const ductBoxMarqueeRef = useRef<{ startNorm: NormalizedPoint } | null>(null);
  const tagReadMarqueeRef = useRef<{
    startNorm: NormalizedPoint;
    startClientX: number;
    startClientY: number;
  } | null>(null);
  const cadAutoScaleDismissedPagesRef = useRef<Set<number>>(new Set());
  const spacePressedRef = useRef(false);
  const wasPinchingRef = useRef(false);
  const lastWheelOrPinchAtRef = useRef(0);
  const pointerDownAtRef = useRef(0);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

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
    Boolean(isQuantitiesOpen || isDuctOrderOpen || isLayersOpen || isAiSelectOpen),
    () => {
      if (isQuantitiesOpen) setIsQuantitiesOpen(false);
      else if (isDuctOrderOpen) setIsDuctOrderOpen(false);
      else if (isLayersOpen) setIsLayersOpen(false);
      else if (isAiSelectOpen) {
        traceSeqRef.current++;
        setIsAiSelectOpen(false);
        setIsAiTapMode(false);
        setIsAiTraceMode(false);
      }
    },
    30
  );

  useAndroidBackHandler(
    Boolean(pendingQuickScale || draftPoints.length > 0),
    () => {
      if (pendingQuickScale) setPendingQuickScale(null);
      if (draftPoints.length > 0) ductCtrlStateRef.current?.resetDuctDraftState();
    },
    15
  );

  useAndroidBackHandler(
    Boolean(selectedId || isScaleSelected || lockedClearanceSource),
    () => {
      setSelectedId(null);
      setIsScaleSelected(false);
      setLockedClearanceSource(null);
    },
    10
  );

  // Load binary file (or instant hit from in-memory preloadedDocCache) & saved calibrations/measurements from IndexedDB
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: LoadedDocument | null = null;

    async function init() {
      setIsLoadingDoc(true);
      setDocLoadProgress({ percent: 5, stage: 'RESTORING_SCENE_CACHE' });
      setDocError(null);
      try {
        const cachedDoc = getCachedLoadedDocument(project.id);
        if (cachedDoc) {
          const data = await getProjectData(project.id);
          if (cancelled) return;
          loadedDoc = cachedDoc;
          setDoc(cachedDoc);
          setCalibrations(data.calibrations);
          setMeasurements(data.measurements);
          setUndoStack([]);
          setRedoStack([]);
          return;
        }

        const [blob, data] = await Promise.all([
          getProjectFileBlob(project.id),
          getProjectData(project.id),
        ]);
        if (!blob) throw new Error('File blob missing from local storage');
        const inferredName =
          project.sourceType === 'DWG'
            ? project.mimeType === 'application/dxf'
              ? `${project.title}.dxf`
              : `${project.title}.dwg`
            : project.title;
        loadedDoc = await loadDocumentFromBlob(blob, project.sourceType, inferredName, {
          projectId: project.id,
          isMobileProfile: adaptiveProfileRef.current.isMobileProfile,
          onProgress: (p) => {
            if (!cancelled) setDocLoadProgress(p);
          },
        });
        if (cancelled) {
          loadedDoc.cleanup();
          return;
        }
        if (
          project.sourceType === 'DWG' &&
          hasRenderableDwgGeometry(loadedDoc.dwgScene)
        ) {
          const maxCacheVerts = adaptiveProfileRef.current.isMobileProfile ? 1_250_000 : 4_000_000;
          subscribeDwgHydration(loadedDoc.dwgScene, undefined, (hydratedScene) => {
            const totalVerts =
              (hydratedScene.gpuLineVertexCount ?? 0) +
              (hydratedScene.gpuFillVertexCount ?? 0);
            if (totalVerts <= maxCacheVerts) {
              setTimeout(() => {
                void saveProjectDwgSceneCache(project.id, hydratedScene);
              }, 1600);
            }
          });
        }
        setCachedLoadedDocument(project.id, loadedDoc);
        setDoc(loadedDoc);
        setCalibrations(data.calibrations);
        setMeasurements(data.measurements);
        setUndoStack([]);
        setRedoStack([]);
      } catch (err) {
        if (!cancelled) {
          setDocError(err instanceof Error ? err.message : 'Failed to load document');
        }
      } finally {
        if (!cancelled) {
          setIsLoadingDoc(false);
          setDocLoadProgress(null);
        }
      }
    }

    init();

    return () => {
      cancelled = true;
      pageCacheRef.current.clear();
      if (loadedDoc && !isDocumentCached(loadedDoc)) {
        loadedDoc.cleanup();
      }
    };
  }, [project.id, project.sourceType, project.title, project.mimeType]);

  // Two-phase progressive page rendering + LRU page cache + background next-page prefetch
  useEffect(() => {
    if (!doc) return;
    const abortCtrl = new AbortController();
    const { signal } = abortCtrl;
    let prefetchTimer: ReturnType<typeof setTimeout> | null = null;
    let unsubDwgHydration: (() => void) | null = null;

    const resetSelectionForPage = () => {
      setDraftPoints([]);
      setSelectedId(null);
      setIsScaleSelected(false);
      setContextMenu(null);
      setPendingQuickScale(null);
      setAiAnalysis(null);
      setAiError(null);
      setHdTiles([]);
      setSmartScanAiOverlay(null);
      setHoveredSmartSymbol(null);
    };

    const attachDwgHydration = () => {
      if (doc.sourceType !== 'DWG' || !doc.dwgScene || doc.dwgScene.cadReady !== false) {
        return;
      }
      setCadIndexProgress({ percent: 15, stage: 'INDEXING_SPATIAL_GRID' });
      unsubDwgHydration = subscribeDwgHydration(
        doc.dwgScene,
        (p) => {
          if (!signal.aborted) setCadIndexProgress(p);
        },
        (hydratedScene) => {
          if (signal.aborted) return;
          setCadIndexProgress(null);
          setCadHydrationRev((v) => v + 1);
          const activeHydrated = getDwgLayoutScene(hydratedScene, currentPageIndex);
          const intel: Partial<RenderedPage> = {
            cadReady: true,
            vectorSegments: activeHydrated.vectorSegments,
            curvePrimitives: activeHydrated.curvePrimitives,
            vectorShapes: activeHydrated.vectorShapes,
            intersections: activeHydrated.intersections,
            spatialIndex: activeHydrated.spatialIndex,
            layers: activeHydrated.layers,
          };
          const cachedPage = pageCacheRef.current.get(currentPageIndex);
          if (cachedPage) {
            pageCacheRef.current.set(currentPageIndex, { ...cachedPage, ...intel });
          }
          setRenderedPage((curr) =>
            curr && curr.pageIndex === currentPageIndex ? { ...curr, ...intel } : curr
          );
        }
      );
    };

    const scheduleNextPagePrefetch = () => {
      if (doc.sourceType !== 'PDF' || doc.pageCount <= 1) return;
      const nextIdx = currentPageIndex + 1;
      if (nextIdx >= doc.pageCount || pageCacheRef.current.has(nextIdx)) return;
      prefetchTimer = setTimeout(() => {
        if (signal.aborted || pageCacheRef.current.has(nextIdx)) return;
        renderDocumentPageFast(doc, nextIdx, {
          targetScale: 1.65,
          maxDim: adaptiveProfileRef.current.baseMaxDim,
          signal,
        })
          .then((prefetched) => {
            if (!signal.aborted && !pageCacheRef.current.has(nextIdx)) {
              pageCacheRef.current.set(nextIdx, prefetched);
            }
          })
          .catch(() => {});
      }, 420);
    };

    const run = async () => {
      setCadIndexProgress(null);
      const cached = pageCacheRef.current.get(currentPageIndex);
      if (cached) {
        setRenderedPage(cached);
        resetSelectionForPage();
        if (!cached.cadReady && doc.sourceType === 'PDF') {
          const intel = await extractPageCadIntelligence(doc, cached, signal, (p) => {
            if (!signal.aborted) setCadIndexProgress(p);
          });
          if (signal.aborted) return;
          setCadIndexProgress(null);
          const updated: RenderedPage = { ...cached, ...intel };
          pageCacheRef.current.set(currentPageIndex, updated);
          setRenderedPage((curr) =>
            curr && curr.pageIndex === currentPageIndex ? { ...curr, ...intel } : curr
          );
          if (intel.pageTitle) {
            setPageTitles((prev) => ({ ...prev, [currentPageIndex]: intel.pageTitle! }));
          }
        } else {
          attachDwgHydration();
        }
        scheduleNextPagePrefetch();
        return;
      }

      const fastPage = await renderDocumentPageFast(doc, currentPageIndex, {
        targetScale: 1.65,
        maxDim: adaptiveProfileRef.current.baseMaxDim,
        signal,
      });
      if (signal.aborted) return;

      pageCacheRef.current.set(currentPageIndex, fastPage);
      setRenderedPage(fastPage);
      resetSelectionForPage();

      if (doc.sourceType === 'PDF') {
        const intel = await extractPageCadIntelligence(doc, fastPage, signal, (p) => {
          if (!signal.aborted) setCadIndexProgress(p);
        });
        if (signal.aborted) return;
        setCadIndexProgress(null);
        const enriched: RenderedPage = { ...fastPage, ...intel };
        pageCacheRef.current.set(currentPageIndex, enriched);
        setRenderedPage((curr) =>
          curr && curr.pageIndex === currentPageIndex ? { ...curr, ...intel } : curr
        );
        if (intel.pageTitle) {
          setPageTitles((prev) => ({ ...prev, [currentPageIndex]: intel.pageTitle! }));
        }
      } else {
        attachDwgHydration();
      }

      scheduleNextPagePrefetch();
    };

    run().catch((err) => {
      if (signal.aborted) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Page render failed';
      if (msg.toLowerCase().includes('cancel')) return;
      setDocError(msg);
    });

    return () => {
      abortCtrl.abort();
      unsubDwgHydration?.();
      setCadIndexProgress(null);
      if (prefetchTimer) clearTimeout(prefetchTimer);
    };
  }, [doc, currentPageIndex]);

  const effectivePageCount = doc?.pageCount ?? project.pageCount;

  const dwgLayouts = useMemo(
    () => (doc?.sourceType === 'DWG' ? doc.dwgScene?.layouts ?? [] : []),
    [doc, cadHydrationRev]
  );

  const activeDwgScene = useMemo(
    () =>
      doc?.sourceType === 'DWG' && doc.dwgScene
        ? getDwgLayoutScene(doc.dwgScene, currentPageIndex)
        : undefined,
    [doc, currentPageIndex, cadHydrationRev]
  );
  activeDwgSceneRef.current = activeDwgScene;

  const dwgLayers = useMemo(
    () => (doc?.sourceType === 'DWG' ? activeDwgScene?.layers ?? [] : []),
    [doc, activeDwgScene]
  );

  // Silently apply AutoCAD DWG/DXF built-in scale on open when no manual scale is present
  useEffect(() => {
    if (!doc || doc.sourceType !== 'DWG' || !renderedPage) return;
    const cad = renderedPage.cadAutoScale;
    if (!cad) return;
    const pageIdx = renderedPage.pageIndex;
    if (calibrations[pageIdx] || cadAutoScaleDismissedPagesRef.current.has(pageIdx)) return;

    const fb = renderedPage.cadFocusBounds;
    const p1: NormalizedPoint = fb
      ? { x: fb.x + fb.w * 0.12, y: Math.min(0.98, fb.y + fb.h * 0.9) }
      : { x: 0.1, y: 0.9 };
    const p2: NormalizedPoint = fb
      ? { x: fb.x + fb.w * 0.88, y: Math.min(0.98, fb.y + fb.h * 0.9) }
      : { x: 0.9, y: 0.9 };
    const normSpanX = Math.max(1e-4, p2.x - p1.x);
    const spanReal = Number((cad.realLength * normSpanX).toFixed(4));

    setCalibrations((prev) => {
      if (prev[pageIdx]) return prev;
      return {
        ...prev,
        [pageIdx]: {
          id: `${project.id}:${pageIdx}`,
          projectId: project.id,
          pageIndex: pageIdx,
          p1,
          p2,
          realLength: spanReal,
          unit: cad.unit,
          pageWidthPx: renderedPage.width,
          pageHeightPx: renderedPage.height,
          updatedAt: Date.now(),
          cadAutoApplied: true,
        },
      };
    });
  }, [doc, renderedPage, calibrations, project.id]);

  const shapeCountByLayer = useMemo(() => {
    const counts = new Map<number, number>();
    const shapes = renderedPage?.vectorShapes;
    if (!shapes || shapes.length === 0) return counts;
    for (let i = 0; i < shapes.length; i++) {
      const li = shapes[i].layerIndex;
      if (li !== undefined) {
        counts.set(li, (counts.get(li) ?? 0) + 1);
      }
    }
    return counts;
  }, [renderedPage?.vectorShapes]);

  const getLayerLabel = useCallback(
    (layerIndex?: number) => {
      if (layerIndex === undefined) return '';
      return dwgLayers.find((l) => l.index === layerIndex)?.name ?? '';
    },
    [dwgLayers]
  );

  const visibleLayersCount = useMemo(
    () => dwgLayers.reduce((acc, l) => acc + (hiddenLayerIndices.has(l.index) ? 0 : 1), 0),
    [dwgLayers, hiddenLayerIndices]
  );

  const hiddenLayerKey = useMemo(
    () =>
      hiddenLayerIndices.size === 0
        ? ''
        : Array.from(hiddenLayerIndices)
            .sort((a, b) => a - b)
            .join(','),
    [hiddenLayerIndices]
  );

  const diffResult = useMemo(() => {
    if (!activeDwgScene || !diffRevisionDoc) return null;
    const revRoot = diffRevisionDoc.rootScene;
    const targetLayoutName = dwgLayouts[currentPageIndex]?.name?.toLowerCase();
    const matchingLayout = targetLayoutName
      ? revRoot.layouts?.find((l) => l.name.toLowerCase() === targetLayoutName)
      : undefined;
    const revScene = getDwgLayoutScene(revRoot, matchingLayout?.index ?? 0);
    return computeDwgDiff(
      activeDwgScene,
      revScene,
      diffAlignMode,
      dwgLayouts[currentPageIndex]?.name ?? project.title,
      diffRevisionDoc.filename,
      hiddenLayerIndices
    );
  }, [activeDwgScene, diffRevisionDoc, diffAlignMode, dwgLayouts, currentPageIndex, project.title, hiddenLayerIndices]);

  // Initialize hidden layer state from DWG layer defaults whenever a document or layout switches
  useEffect(() => {
    const layers = activeDwgScene?.layers ?? [];
    const defHidden = new Set<number>();
    for (const l of layers) {
      if (!l.defaultVisible) defHidden.add(l.index);
    }
    setHiddenLayerIndices(defHidden);
    setIsolatedLayerIndex(null);
    isolatedSnapshotRef.current = null;
    setIsLayerPickerActive(false);
    setPickedLayerIndex(null);
    setHoveredLayerIndex(null);
    setHoveredShape(null);
  }, [doc, activeDwgScene]);

  useEffect(() => {
    setIsLayersOpen(false);
    setDiffRevisionDoc(null);
  }, [doc]);

  useEffect(() => {
    setInspectedTarget(null);
    setHighlightedEdgeIndex(null);
    setAiSelectResult(null);
    setAiSelectError(null);
    setIsAiTapMode(false);
  }, [doc, currentPageIndex]);

  const activeSpotlightLayerIndex =
    hoveredLayerIndex !== null
      ? hoveredLayerIndex
      : highlightLayerShapes && isolatedLayerIndex !== null
        ? isolatedLayerIndex
        : null;

  // Extract hovered or isolated layer GPU segments + detected shapes for live Canvas Layer Highlight
  useEffect(() => {
    if (activeSpotlightLayerIndex === null || !renderedPage) {
      spotlightBuffersRef.current = null;
      drawSpotlightFrame();
      return;
    }
    const isHover = hoveredLayerIndex !== null;
    const layerShapes = (renderedPage.vectorShapes ?? []).filter(
      (s) => s.layerIndex === activeSpotlightLayerIndex
    );
    if (doc?.sourceType === 'DWG' && activeDwgScene) {
      const single = isHover
        ? filterDwgGpuBuffersBySingleLayer(activeDwgScene, activeSpotlightLayerIndex)
        : {
            gpuLineCoords: new Float32Array(0),
            gpuLineVertexCount: 0,
            gpuFillCoords: new Float32Array(0),
            gpuFillVertexCount: 0,
          };
      spotlightBuffersRef.current = {
        layerIndex: activeSpotlightLayerIndex,
        isHover,
        ...single,
        detectedShapes: layerShapes,
      };
    } else {
      spotlightBuffersRef.current = {
        layerIndex: activeSpotlightLayerIndex,
        isHover,
        gpuLineCoords: new Float32Array(0),
        gpuLineVertexCount: 0,
        gpuFillCoords: new Float32Array(0),
        gpuFillVertexCount: 0,
        fallbackSegments: isHover
          ? renderedPage.vectorSegments.filter((s) => s.layerIndex === activeSpotlightLayerIndex)
          : [],
        detectedShapes: layerShapes,
      };
    }
    scheduleGpuRedraw();
  }, [activeSpotlightLayerIndex, hoveredLayerIndex, doc, activeDwgScene, renderedPage, drawSpotlightFrame, scheduleGpuRedraw]);

  useEffect(() => {
    if (activeSpotlightLayerIndex !== null) {
      scheduleGpuRedraw();
    }
  }, [activeSpotlightLayerIndex, viewportSize.width, viewportSize.height, pan.x, pan.y, zoom, scheduleGpuRedraw]);

  const handleToggleLayerVisibility = useCallback((layerIndex: number) => {
    setIsolatedLayerIndex(null);
    isolatedSnapshotRef.current = null;
    setHiddenLayerIndices((prev) => {
      const next = new Set(prev);
      if (next.has(layerIndex)) next.delete(layerIndex);
      else next.add(layerIndex);
      return next;
    });
  }, []);

  const handleIsolateLayer = useCallback(
    (layerIndex: number) => {
      if (isolatedLayerIndex === layerIndex) {
        setHiddenLayerIndices(new Set(isolatedSnapshotRef.current ?? []));
        setIsolatedLayerIndex(null);
        isolatedSnapshotRef.current = null;
        return;
      }
      if (isolatedLayerIndex === null) {
        isolatedSnapshotRef.current = Array.from(hiddenLayerIndices);
      }
      const next = new Set<number>();
      for (const l of dwgLayers) {
        if (l.index !== layerIndex) next.add(l.index);
      }
      setHiddenLayerIndices(next);
      setIsolatedLayerIndex(layerIndex);
    },
    [isolatedLayerIndex, hiddenLayerIndices, dwgLayers]
  );

  const handleHideAllLayers = useCallback(() => {
    const next = new Set<number>();
    for (const l of dwgLayers) {
      next.add(l.index);
    }
    setHiddenLayerIndices(next);
    setIsolatedLayerIndex(null);
    isolatedSnapshotRef.current = null;
  }, [dwgLayers]);

  const handleShowAllLayers = useCallback(() => {
    setHiddenLayerIndices(new Set());
    setIsolatedLayerIndex(null);
    setIsolatedSystem(null);
    isolatedSnapshotRef.current = null;
  }, []);

  const handleIsolateSystem = useCallback(
    (sys: HvacSystemCategory) => {
      if (isolatedSystem === sys) {
        setHiddenLayerIndices(new Set(isolatedSnapshotRef.current ?? []));
        setIsolatedSystem(null);
        isolatedSnapshotRef.current = null;
        return;
      }
      if (isolatedSystem === null && isolatedLayerIndex === null) {
        isolatedSnapshotRef.current = Array.from(hiddenLayerIndices);
      }
      const next = new Set<number>();
      for (const l of dwgLayers) {
        if (classifyHvacLayerSystem(l.name) !== sys) {
          next.add(l.index);
        }
      }
      setHiddenLayerIndices(next);
      setIsolatedSystem(sys);
      setDuctSystemFilter(sys);
    },
    [isolatedSystem, isolatedLayerIndex, hiddenLayerIndices, dwgLayers]
  );

  const handleClearSystemIsolation = useCallback(() => {
    setHiddenLayerIndices(new Set(isolatedSnapshotRef.current ?? []));
    setIsolatedSystem(null);
    isolatedSnapshotRef.current = null;
  }, []);

  // Track rendered page dimensions & activate live WebGL2 CAD GPU shader viewport when available
  useEffect(() => {
    renderedSizeRef.current = renderedPage
      ? { width: renderedPage.width, height: renderedPage.height }
      : null;

    if (
      !doc ||
      doc.sourceType !== 'DWG' ||
      !activeDwgScene ||
      (activeDwgScene.gpuLineVertexCount <= 0 &&
        activeDwgScene.gpuFillVertexCount <= 0 &&
        (activeDwgScene.blockInstances?.instanceCount ?? 0) <= 0) ||
      !renderedPage ||
      !webglCanvasRef.current
    ) {
      setIsWebGLCadActive(false);
      isWebGLCadActiveRef.current = false;
      scheduleGpuRedraw();
      return;
    }

    if (!webglCtrlRef.current || !webglCtrlRef.current.isReady()) {
      webglCtrlRef.current = createWebGLCadViewport(
        webglCanvasRef.current,
        true,
        () => {
          scheduleGpuRedraw();
        },
        true
      );
    }
    const ctrl = webglCtrlRef.current;
    if (!ctrl || !ctrl.isReady()) {
      setIsWebGLCadActive(false);
      isWebGLCadActiveRef.current = false;
      scheduleGpuRedraw();
      return;
    }

    if (diffResult) {
      const diffBuf = diffResult.buildBuffers(diffViewMode);
      ctrl.uploadGeometry(
        diffBuf.lineCoords,
        diffBuf.lineColors,
        diffBuf.lineVertexCount,
        diffBuf.fillCoords,
        diffBuf.fillColors,
        diffBuf.fillVertexCount,
        diffBuf.lineDashes,
        null,
        undefined
      );
    } else {
      const filteredGpu = filterDwgGpuBuffersByLayers(activeDwgScene, hiddenLayerIndices);
      ctrl.uploadGeometry(
        filteredGpu.gpuLineCoords,
        filteredGpu.gpuLineColors,
        filteredGpu.gpuLineVertexCount,
        filteredGpu.gpuFillCoords,
        filteredGpu.gpuFillColors,
        filteredGpu.gpuFillVertexCount,
        filteredGpu.gpuLineDashes,
        activeDwgScene.blockInstances,
        hiddenLayerIndices
      );
    }
    isWebGLCadActiveRef.current = true;
    setIsWebGLCadActive(true);
    scheduleGpuRedraw();
  }, [doc, activeDwgScene, renderedPage, hiddenLayerIndices, diffResult, diffViewMode, scheduleGpuRedraw]);

  useEffect(() => {
    if (isWebGLCadActive) {
      scheduleGpuRedraw();
    }
  }, [
    isWebGLCadActive,
    viewportSize.width,
    viewportSize.height,
    pan.x,
    pan.y,
    zoom,
    cadDarkMode,
    cadLineWeight,
    hiddenLayerKey,
    shxRevision,
    isGesturingFast,
    isPanningGesture,
    adaptiveProfile.maxWebGlDpr,
    adaptiveProfile.minLineWidthBoost,
    scheduleGpuRedraw,
  ]);

  // Blit base renderedPage canvas onto display <canvas> directly (skipped when WebGL2 + cadTextCanvas handle DWG)
  useEffect(() => {
    const target = baseCanvasRef.current;
    if (!target || !renderedPage) return;
    const ctx = target.getContext('2d');
    if (!ctx) return;

    if (doc?.sourceType === 'DWG' && activeDwgScene) {
      if (isWebGLCadActive) {
        if (target.width > 0 && target.height > 0) {
          ctx.clearRect(0, 0, target.width, target.height);
        }
        return;
      }
      if (target.width !== renderedPage.width || target.height !== renderedPage.height) {
        target.width = renderedPage.width;
        target.height = renderedPage.height;
      }
      ctx.clearRect(0, 0, target.width, target.height);
      if (hiddenLayerIndices.size > 0 || dwgLayers.some((l) => !l.defaultVisible) || shxRevision > 0) {
        const cpuDwgCanvas = renderDwgSceneToCanvas(
          activeDwgScene,
          renderedPage.width,
          renderedPage.height,
          undefined,
          1,
          {
            lineWeight: cadLineWeight,
            hiddenLayerIndices,
          }
        );
        ctx.drawImage(cpuDwgCanvas, 0, 0);
        return;
      }
    }

    if (target.width !== renderedPage.width || target.height !== renderedPage.height) {
      target.width = renderedPage.width;
      target.height = renderedPage.height;
    }
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(renderedPage.canvas, 0, 0);
  }, [
    renderedPage?.pageIndex,
    renderedPage?.width,
    renderedPage?.height,
    renderedPage?.canvas,
    isWebGLCadActive,
    doc,
    activeDwgScene,
    dwgLayers,
    cadDarkMode,
    cadLineWeight,
    hiddenLayerIndices,
    shxRevision,
  ]);

  // Debounced Multi-Tile LRU Overscan Clipped ROI Vector PDF / CPU-CAD Renderer for zero-flash panning & deep zooming
  useEffect(() => {
    const isWebGLDwg = isWebGLCadActive && doc?.sourceType === 'DWG';
    if (
      !doc ||
      (doc.sourceType !== 'PDF' && doc.sourceType !== 'DWG') ||
      !renderedPage ||
      renderedPage.pageIndex !== currentPageIndex ||
      isWebGLDwg
    ) {
      if (hdTilesRef.current.length > 0) setHdTiles([]);
      return;
    }

    const desiredStyleKey = `${cadDarkMode}:${cadLineWeight}:${hiddenLayerKey}`;
    if (hdTileStyleKeyRef.current !== desiredStyleKey && hdTilesRef.current.length > 0) {
      setHdTiles([]);
    }

    // Pause new PDF.js renders during rapid wheel zoom bursts while keeping cached overscan tiles visible underneath
    if (isGesturingFast) {
      return;
    }

    const plan = computeViewportRoiPlan({
      viewportWidth: viewportSize.width,
      viewportHeight: viewportSize.height,
      panX: pan.x,
      panY: pan.y,
      zoom,
      dpr: Math.min(adaptiveProfile.maxWebGlDpr, window.devicePixelRatio || 1),
      baseWidth: renderedPage.width,
      baseHeight: renderedPage.height,
      basePdfScale: renderedPage.baseScale ?? 1.5,
      maxCanvasDim: adaptiveProfile.roiMaxDim,
      marginRatio: 0.55,
      minZoomTrigger: 1.12,
    });

    if (!plan) {
      if (hdTilesRef.current.length > 0) setHdTiles([]);
      return;
    }

    const visLeft = Math.max(0, -pan.x / zoom);
    const visTop = Math.max(0, -pan.y / zoom);
    const visRight = Math.min(renderedPage.width, (viewportSize.width - pan.x) / zoom);
    const visBottom = Math.min(renderedPage.height, (viewportSize.height - pan.y) / zoom);

    const activeTiles = hdTileStyleKeyRef.current === desiredStyleKey ? hdTilesRef.current : [];
    const cachedCover = findCoveringHdTileInCache(
      activeTiles,
      currentPageIndex,
      visLeft,
      visTop,
      visRight,
      visBottom,
      plan.targetPdfScale
    );
    if (cachedCover) {
      if (activeTiles[activeTiles.length - 1] !== cachedCover) {
        setHdTiles((prev) => mergeHdTileCache(prev, cachedCover, 6));
      }
      return;
    }

    const abortCtrl = new AbortController();
    const timer = setTimeout(() => {
      renderPdfRegionRoi(
        doc,
        currentPageIndex,
        plan,
        abortCtrl.signal,
        {
          darkTheme: cadDarkMode,
          lineWeight: cadLineWeight,
          hiddenLayerIndices,
        }
      )
        .then((tile) => {
          if (!abortCtrl.signal.aborted && tile) {
            setHdTileStyleKey(desiredStyleKey);
            setHdTiles((prev) =>
              mergeHdTileCache(
                hdTileStyleKeyRef.current === desiredStyleKey ? prev : [],
                tile,
                6
              )
            );
          }
        })
        .catch(() => {});
    }, isPanningGesture ? 75 : 45);

    return () => {
      clearTimeout(timer);
      abortCtrl.abort();
    };
  }, [
    doc,
    renderedPage,
    currentPageIndex,
    isWebGLCadActive,
    viewportSize.width,
    viewportSize.height,
    pan.x,
    pan.y,
    zoom,
    isGesturingFast,
    isPanningGesture,
    cadDarkMode,
    cadLineWeight,
    hiddenLayerKey,
    hiddenLayerIndices,
    shxRevision,
    adaptiveProfile.maxWebGlDpr,
    adaptiveProfile.roiMaxDim,
  ]);

  const targetVisiblePdfScale = useMemo(() => {
    if (!renderedPage) return undefined;
    const dpr = Math.min(
      adaptiveProfile.maxWebGlDpr,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    );
    return (renderedPage.baseScale ?? 1.5) * zoom * dpr;
  }, [renderedPage, zoom, adaptiveProfile.maxWebGlDpr]);

  const visibleHdTiles = useMemo(() => {
    if (isWebGLCadActive && doc?.sourceType === 'DWG') return [];
    if (!renderedPage || hdTiles.length === 0) return [];
    const visLeft = Math.max(0, -pan.x / zoom);
    const visTop = Math.max(0, -pan.y / zoom);
    const visRight = Math.min(renderedPage.width, (viewportSize.width - pan.x) / zoom);
    const visBottom = Math.min(renderedPage.height, (viewportSize.height - pan.y) / zoom);
    return pickVisibleHdTiles(
      hdTiles,
      currentPageIndex,
      visLeft,
      visTop,
      visRight,
      visBottom,
      targetVisiblePdfScale
    );
  }, [
    isWebGLCadActive,
    doc?.sourceType,
    hdTiles,
    renderedPage,
    currentPageIndex,
    pan.x,
    pan.y,
    zoom,
    viewportSize.width,
    viewportSize.height,
    targetVisiblePdfScale,
  ]);

  const primaryHdTile = visibleHdTiles[visibleHdTiles.length - 1] ?? null;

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

  // Observe viewport size
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const computeFitMetrics = useCallback(() => {
    if (!renderedPage || !viewportRef.current) return null;
    const vw = viewportRef.current.clientWidth;
    const vh = viewportRef.current.clientHeight;
    const padX = vw < 640 ? 24 : 56;
    const padY = vw < 640 ? 72 : 88;
    const availW = Math.max(40, vw - padX);
    const availH = Math.max(40, vh - padY);
    const fullFit = Math.max(
      0.05,
      Math.min(availW / renderedPage.width, availH / renderedPage.height)
    );
    const fb = renderedPage.cadFocusBounds;
    const focusW = fb ? Math.max(1e-3, fb.w) * renderedPage.width : renderedPage.width;
    const focusH = fb ? Math.max(1e-3, fb.h) * renderedPage.height : renderedPage.height;
    const focusFit = fb
      ? Math.max(0.05, Math.min(availW / focusW, availH / focusH))
      : fullFit;
    return { vw, vh, fullFit, focusFit, fb: fb ?? null };
  }, [renderedPage]);

  const fitFocusDrawing = useCallback(() => {
    const metrics = computeFitMetrics();
    if (!metrics || !renderedPage) return;
    const { vw, vh, fullFit, focusFit, fb } = metrics;
    setFullFitScale(fullFit);
    setFocusFitScale(focusFit);
    if (fb) {
      const centerX = (fb.x + fb.w * 0.5) * renderedPage.width;
      const centerY = (fb.y + fb.h * 0.5) * renderedPage.height;
      const nextPanX = vw / 2 - centerX * focusFit;
      const nextPanY = vh / 2 - centerY * focusFit - (vw < 640 ? 6 : 12);
      setCadViewMode('FOCUS');
      setFitScale(focusFit);
      commitViewportTransform(focusFit, nextPanX, nextPanY, false);
    } else {
      const nextPanX = (vw - renderedPage.width * fullFit) / 2;
      const nextPanY = (vh - renderedPage.height * fullFit) / 2 - (vw < 640 ? 6 : 12);
      setCadViewMode('FULL');
      setFitScale(fullFit);
      commitViewportTransform(fullFit, nextPanX, nextPanY, false);
    }
  }, [computeFitMetrics, renderedPage, commitViewportTransform]);

  const fitFullView = useCallback(() => {
    const metrics = computeFitMetrics();
    if (!metrics || !renderedPage) return;
    const { vw, vh, fullFit, focusFit } = metrics;
    const nextPanX = (vw - renderedPage.width * fullFit) / 2;
    const nextPanY = (vh - renderedPage.height * fullFit) / 2 - (vw < 640 ? 6 : 12);
    setFullFitScale(fullFit);
    setFocusFitScale(focusFit);
    setCadViewMode('FULL');
    setFitScale(fullFit);
    commitViewportTransform(fullFit, nextPanX, nextPanY, false);
  }, [computeFitMetrics, renderedPage, commitViewportTransform]);

  const fitView = useCallback(() => {
    if (renderedPage?.cadFocusBounds && cadViewMode === 'FOCUS') {
      fitFocusDrawing();
    } else {
      fitFullView();
    }
  }, [renderedPage, cadViewMode, fitFocusDrawing, fitFullView]);

  useEffect(() => {
    if (!renderedPage) return;
    if (renderedPage.cadFocusBounds) {
      fitFocusDrawing();
    } else {
      fitFullView();
    }
  }, [renderedPage, fitFocusDrawing, fitFullView]);

  // Undo / Redo
  const pushUndoSnapshot = useCallback(
    (snap?: WorkspaceSnapshot) => {
      const s = snap ?? cloneSnapshot(calibrations, measurements);
      setUndoStack((prev) => [...prev.slice(-39), s]);
      setRedoStack([]);
    },
    [calibrations, measurements]
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    const current = cloneSnapshot(calibrations, measurements);
    setRedoStack((r) => [...r, current]);
    setUndoStack((u) => u.slice(0, -1));
    setCalibrations(prev.calibrations);
    setMeasurements(prev.measurements);
    setSelectedId(null);
  }, [undoStack, calibrations, measurements]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    const current = cloneSnapshot(calibrations, measurements);
    setUndoStack((u) => [...u, current]);
    setRedoStack((r) => r.slice(0, -1));
    setCalibrations(next.calibrations);
    setMeasurements(next.measurements);
    setSelectedId(null);
  }, [redoStack, calibrations, measurements]);

  const currentCalibration = calibrations[currentPageIndex];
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

  // Coordinate conversions + Magnetic Snap + Ortho Lock pipeline
  const clientToNorm = useCallback(
    (clientX: number, clientY: number): NormalizedPoint | null => {
      if (!viewportRef.current || !renderedPage) return null;
      const rect = viewportRef.current.getBoundingClientRect();
      const vx = clientX - rect.left;
      const vy = clientY - rect.top;
      const cur = liveTransformRef.current;
      const px = (vx - cur.panX) / cur.zoom;
      const py = (vy - cur.panY) / cur.zoom;
      return {
        x: Math.max(0, Math.min(1, px / renderedPage.width)),
        y: Math.max(0, Math.min(1, py / renderedPage.height)),
      };
    },
    [renderedPage]
  );

  const getFastRecognitionPool = useCallback(
    (
      seedNorm: NormalizedPoint,
      hiddenLayerIndicesOverride?: ReadonlySet<number>
    ): PdfVectorSegment[] => {
      if (!renderedPage) return [];
      if (renderedPage.vectorSegments.length > 0) {
        return renderedPage.vectorSegments;
      }
      if (
        activeDwgScene?.gpuLineCoords &&
        activeDwgScene.gpuLineVertexCount >= 2
      ) {
        const effHidden = hiddenLayerIndicesOverride ?? hiddenLayerIndices;
        const hiddenKey = getHiddenLayerSetKey(effHidden);
        const cellX = Math.round(seedNorm.x * 24);
        const cellY = Math.round(seedNorm.y * 24);
        const cached = fastPoolCacheRef.current;
        if (
          cached &&
          cached.gpuLineCoords === activeDwgScene.gpuLineCoords &&
          cached.gpuLineVertexCount === activeDwgScene.gpuLineVertexCount &&
          cached.hiddenKey === hiddenKey &&
          cached.cellX === cellX &&
          cached.cellY === cellY
        ) {
          return cached.pool;
        }
        const pool = collectTraceSegments({
          hiddenLayerIndices: effHidden,
          gpuLineCoords: activeDwgScene.gpuLineCoords,
          gpuLineLayers: activeDwgScene.gpuLineLayers,
          gpuLineVertexCount: activeDwgScene.gpuLineVertexCount,
          seedNorm,
          localRadiusNorm: 0.22,
          maxSegments: 5000,
        });
        fastPoolCacheRef.current = {
          gpuLineCoords: activeDwgScene.gpuLineCoords,
          gpuLineVertexCount: activeDwgScene.gpuLineVertexCount,
          hiddenKey,
          cellX,
          cellY,
          pool,
        };
        return pool;
      }
      return [];
    },
    [renderedPage, activeDwgScene, hiddenLayerIndices]
  );

  const resolveSmartPoint = useCallback(
    (
      rawNorm: NormalizedPoint,
      anchor: NormalizedPoint | null,
      allowSnap: boolean,
      allowOrtho: boolean
    ): { point: NormalizedPoint; snap: SnapResult | null } => {
      if (!renderedPage) return { point: rawNorm, snap: null };
      const pageW = renderedPage.width * zoom;
      const pageH = renderedPage.height * zoom;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);

      let working = rawNorm;
      let snap: SnapResult | null = null;

      if (activeTool === 'DUCT') {
        const effDuctHidden = effectiveDuctHiddenLayersRef.current;
        const policy = resolveDuctSnapPolicy({
          ductSnapMode,
          ductPlacementMode: ductPlacementModeRef.current,
          shiftHeld,
          globalOrthoEnabled: orthoEnabled,
          pageScreenH: pageH,
          isCoarsePointer,
        });

        if (ductSnapMode === 'FREE') {
          if (policy.useOrtho && anchor) {
            working = applyOrthoLock(anchor, working, aspect, HVAC_POLAR_ANGLES_DEG);
          }
          return { point: working, snap: null };
        }

        if (ductSnapMode === 'STRAIGHT') {
          const userVertex = findNearestUserVertex(
            working,
            currentPageMeasurements,
            pageW,
            pageH,
            policy.userVertexTolerancePx
          );
          if (userVertex && (!anchor || Math.hypot((userVertex.x - anchor.x) * pageW, (userVertex.y - anchor.y) * pageH) > 8)) {
            return { point: userVertex, snap: { point: userVertex, kind: 'VERTEX' } };
          }
          if (anchor && policy.useOrtho) {
            working = applyOrthoLock(anchor, working, aspect, HVAC_POLAR_ANGLES_DEG);
          }
          return { point: working, snap: null };
        }

        // 'CAD' tight snap mode
        const centerlinePool = getFastRecognitionPool(rawNorm, effDuctHidden);
        snap = findMagneticSnap(
          working,
          renderedPage.canvas,
          currentPageMeasurements,
          currentCalibration,
          renderedPage.vectorSegments,
          renderedPage.intersections,
          anchor,
          pageW,
          pageH,
          policy.cadSnapTolerancePx,
          renderedPage.spatialIndex,
          effDuctHidden,
          renderedPage.curvePrimitives,
          true,
          centerlinePool,
          ductStopAtCrossLinesRef.current,
          policy.centerlineMaxSearchIso
        );
        if (snap) {
          working = snap.point;
        }
        if ((allowOrtho || policy.useOrtho) && anchor) {
          const hasCadGeomSnap =
            snap &&
            (snap.kind === 'VERTEX' ||
              snap.kind === 'INTERSECTION' ||
              snap.kind === 'CORNER' ||
              snap.kind === 'CENTER' ||
              snap.kind === 'QUADRANT' ||
              snap.kind === 'TANGENT' ||
              snap.kind === 'CENTERLINE' ||
              (!shiftHeld &&
                (snap.kind === 'EDGE' ||
                  snap.kind === 'MIDPOINT' ||
                  snap.kind === 'PERPENDICULAR')));
          if (!hasCadGeomSnap) {
            working = applyOrthoLock(anchor, working, aspect, HVAC_POLAR_ANGLES_DEG);
          }
        } else if (
          commonAngleSnapEnabled &&
          anchor &&
          (!snap || snap.kind === 'EDGE')
        ) {
          const commonRes = applyCommonAngleSnap(anchor, rawNorm, aspect, {
            threshold90Deg: angleSnapThreshold90Deg,
            threshold45Deg: angleSnapThreshold45Deg,
            edgeSegment: snap?.snappedSegment,
            maxEdgeAlignIso: Math.max(0.022, 20 / Math.max(1, pageH)),
          });
          if (commonRes.snapped && commonRes.snappedAngleDeg !== null) {
            working = commonRes.point;
            snap = {
              point: commonRes.point,
              kind: 'COMMON_ANGLE',
              commonAngleDeg: commonRes.snappedAngleDeg,
              commonAngleIncrement: commonRes.incrementKind ?? undefined,
              commonAngleAnchor: anchor,
              ...(snap?.snappedSegment ? { snappedSegment: snap.snappedSegment } : {}),
            };
          }
        }
        return { point: working, snap };
      }

      if (allowSnap || geometrySnapEnabled) {
        const centerlinePool = geometrySnapEnabled
          ? getFastRecognitionPool(rawNorm)
          : undefined;
        snap = findMagneticSnap(
          working,
          renderedPage.canvas,
          currentPageMeasurements,
          currentCalibration,
          renderedPage.vectorSegments,
          renderedPage.intersections,
          anchor,
          pageW,
          pageH,
          isCoarsePointer ? 18 : 13,
          renderedPage.spatialIndex,
          hiddenLayerIndices,
          renderedPage.curvePrimitives,
          geometrySnapEnabled,
          centerlinePool,
          ductStopAtCrossLinesRef.current
        );
        if (snap) {
          working = snap.point;
        }
      }

      if (allowOrtho && anchor) {
        if (
          !snap ||
          (snap.kind !== 'VERTEX' &&
            snap.kind !== 'INTERSECTION' &&
            snap.kind !== 'CORNER' &&
            snap.kind !== 'CENTER' &&
            snap.kind !== 'QUADRANT' &&
            snap.kind !== 'TANGENT' &&
            snap.kind !== 'CENTERLINE')
        ) {
          working = applyOrthoLock(anchor, working, aspect);
        }
      } else if (
        commonAngleSnapEnabled &&
        anchor &&
        activeTool !== 'CLEARANCE' &&
        activeTool !== 'PAN' &&
        (!snap || snap.kind === 'EDGE')
      ) {
        const commonRes = applyCommonAngleSnap(anchor, rawNorm, aspect, {
          threshold90Deg: angleSnapThreshold90Deg,
          threshold45Deg: angleSnapThreshold45Deg,
          edgeSegment: snap?.snappedSegment,
          maxEdgeAlignIso: Math.max(0.022, 20 / Math.max(1, pageH)),
        });
        if (commonRes.snapped && commonRes.snappedAngleDeg !== null) {
          working = commonRes.point;
          snap = {
            point: commonRes.point,
            kind: 'COMMON_ANGLE',
            commonAngleDeg: commonRes.snappedAngleDeg,
            commonAngleIncrement: commonRes.incrementKind ?? undefined,
            commonAngleAnchor: anchor,
            ...(snap?.snappedSegment ? { snappedSegment: snap.snappedSegment } : {}),
          };
        }
      }

      return { point: working, snap };
    },
    [
      renderedPage,
      activeTool,
      ductSnapMode,
      shiftHeld,
      orthoEnabled,
      commonAngleSnapEnabled,
      angleSnapThreshold90Deg,
      angleSnapThreshold45Deg,
      currentPageMeasurements,
      currentCalibration,
      zoom,
      isCoarsePointer,
      hiddenLayerIndices,
      geometrySnapEnabled,
      getFastRecognitionPool,
    ]
  );

  const commitDistance = useCallback(
    (p1: NormalizedPoint, p2: NormalizedPoint, label = '') => {
      pushUndoSnapshot();
      const newItem: MeasurementItem = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: 'DISTANCE',
        points: [p1, p2],
        label,
        color: preferredStrokeColor,
        strokeWidth: preferredStrokeWidth,
        createdAt: Date.now(),
      };
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      if (chainMode && activeTool === 'DISTANCE') {
        setDraftPoints([p2]);
      } else {
        setDraftPoints([]);
      }
    },
    [
      pushUndoSnapshot,
      project.id,
      currentPageIndex,
      preferredStrokeColor,
      preferredStrokeWidth,
      chainMode,
      activeTool,
    ]
  );

  const commitPolylineDistance = useCallback(
    (
      pts: NormalizedPoint[],
      label = '',
      colorOverride?: string,
      ductMeta?: DuctRunMetadata,
      segmentCurves?: DuctSegmentCurve[]
    ): string | null => {
      if (pts.length < 2) return null;
      pushUndoSnapshot();
      const base: MeasurementItem = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: 'DISTANCE',
        points: pts.map((p) => ({ ...p })),
        label,
        color: colorOverride ?? preferredStrokeColor,
        strokeWidth: preferredStrokeWidth,
        createdAt: Date.now(),
        ...(ductMeta ? { ductMeta } : {}),
      };
      const newItem: MeasurementItem =
        segmentCurves && segmentCurves.length > 0 ? { ...base, segmentCurves } : base;
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setDraftPoints([]);
      return newItem.id;
    },
    [pushUndoSnapshot, project.id, currentPageIndex, preferredStrokeColor, preferredStrokeWidth]
  );

  const commitCurveMeasurement = useCallback(
    (payload: RadialCurveCommitPayload): string | null => {
      if (payload.points.length < 2) return null;
      pushUndoSnapshot();
      const newItem: MeasurementItem = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: 'CURVE',
        points: payload.points.map((p) => ({ ...p })),
        curveMeta: payload.curveMeta,
        label: payload.label,
        color: preferredStrokeColor,
        strokeWidth: preferredStrokeWidth,
        createdAt: Date.now(),
      };
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setDraftPoints([]);
      setDraftSegmentCurves([]);
      setPendingArcApex(null);
      setHoveredRadialPrimitive(null);
      setFocusedVertex(null);
      return newItem.id;
    },
    [pushUndoSnapshot, project.id, currentPageIndex, preferredStrokeColor, preferredStrokeWidth]
  );

  const handleTransformCurveMeasurement = useCallback(
    (id: string, action: 'FLIP' | 'SET_90' | 'SET_180' | 'SET_360') => {
      if (!renderedPage) return;
      const targetItem = measurements.find((m) => m.id === id);
      if (!targetItem || targetItem.type !== 'CURVE') return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const updated = transformCurveMeasurementGeometry(
        targetItem.points,
        targetItem.curveMeta,
        action,
        aspect
      );
      if (!updated) return;
      pushUndoSnapshot();
      setMeasurements((prev) =>
        prev.map((m) =>
          m.id === id
            ? {
                ...m,
                points: updated.points,
                curveMeta: updated.curveMeta,
              }
            : m
        )
      );
    },
    [renderedPage, measurements, pushUndoSnapshot]
  );

  const handleFinishDistancePolyline = useCallback(() => {
    if (activeTool !== 'DISTANCE' || draftPoints.length < 2) return;
    commitPolylineDistance(
      draftPoints,
      '',
      undefined,
      undefined,
      draftSegmentCurves.length > 0 ? draftSegmentCurves : undefined
    );
    setDraftSegmentCurves([]);
    setPendingArcApex(null);
    setFocusedVertex(null);
  }, [activeTool, draftPoints, draftSegmentCurves, commitPolylineDistance]);

  const savedDuctsOnPage = useMemo(
    () => currentPageMeasurements.filter((m) => Boolean(m.ductMeta) && m.points.length >= 2),
    [currentPageMeasurements]
  );

  const ductOuterCasingProfiles = useMemo<DuctOuterCasingProfile[]>(() => {
    if (!renderedPage || activeTool !== 'CLEARANCE' || savedDuctsOnPage.length === 0) return [];
    return buildDuctOuterCasingProfiles(
      savedDuctsOnPage,
      currentCalibration,
      renderedPage.width,
      renderedPage.height
    );
  }, [renderedPage, activeTool, savedDuctsOnPage, currentCalibration]);

  useEffect(() => {
    setLockedClearanceSource(null);
    setLiveClearanceProbe(null);
  }, [currentPageIndex]);

  const commitClearanceSpan = useCallback(
    (span: ClearanceSpanCandidate) => {
      if (!renderedPage) return;
      pushUndoSnapshot();
      const meta: ClearanceMeasurementMeta = {
        mode: clearanceLaserMode,
        sourceKind: span.sourceKind,
        targetKind: span.targetKind,
        ...(span.sourceLabel ? { sourceLabel: span.sourceLabel } : {}),
        ...(span.targetLabel ? { targetLabel: span.targetLabel } : {}),
        ...(span.fromDuctRunId ? { fromDuctRunId: span.fromDuctRunId } : {}),
        ...(span.toDuctRunId ? { toDuctRunId: span.toDuctRunId } : {}),
        orientation: span.orientation,
        ...(span.trueGapMm !== undefined ? { trueGapMm: span.trueGapMm } : {}),
      };
      const autoLabel = `${t.quantitiesClearanceGapTag} · ${t.clearanceSurfaceNames[span.sourceKind]} ↔ ${t.clearanceSurfaceNames[span.targetKind]}`;
      const newItem: MeasurementItem = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: 'DISTANCE',
        points: [{ ...span.p1 }, { ...span.p2 }],
        label: autoLabel,
        color: TOOL_COLORS.CLEARANCE,
        strokeWidth: Math.max(1.8, preferredStrokeWidth),
        createdAt: Date.now(),
        clearanceMeta: meta,
      };
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      showToast(t.clearanceSavedNotice(span.formattedText));
    },
    [
      renderedPage,
      pushUndoSnapshot,
      clearanceLaserMode,
      t,
      project.id,
      currentPageIndex,
      preferredStrokeWidth,
      showToast,
    ]
  );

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

  const runClearanceProbeAt = useCallback(
    (rawNorm: NormalizedPoint): ClearanceProbeResult | null => {
      if (!renderedPage) return null;
      const pool = getFastRecognitionPool(rawNorm);
      const spatial =
        pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
      return resolveClearanceProbe({
        cursorNorm: rawNorm,
        mode: clearanceLaserMode,
        lockedSource: lockedClearanceSource,
        vectorSegments: pool,
        curvePrimitives: renderedPage.curvePrimitives,
        spatialIndex: spatial,
        hiddenLayerIndices,
        layers: dwgLayers,
        savedDucts: savedDuctsOnPage,
        precomputedDuctProfiles: ductOuterCasingProfiles,
        calibration: currentCalibration,
        pageWidthPx: renderedPage.width,
        pageHeightPx: renderedPage.height,
        displayUnit,
        language,
        sourceCanvas: renderedPage.canvas,
        crossSelectDirection: clearanceCrossDir,
      });
    },
    [
      renderedPage,
      getFastRecognitionPool,
      clearanceLaserMode,
      lockedClearanceSource,
      hiddenLayerIndices,
      dwgLayers,
      savedDuctsOnPage,
      ductOuterCasingProfiles,
      currentCalibration,
      displayUnit,
      language,
      clearanceCrossDir,
    ]
  );

  const handleClearanceActionAt = useCallback(
    (rawNorm: NormalizedPoint) => {
      if (!renderedPage) return;
      if (clearanceLaserMode === 'PICK_SOURCE' && !lockedClearanceSource) {
        const pool = getFastRecognitionPool(rawNorm);
        const spatial =
          pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
        const picked = findClearanceSourceAtPoint({
          cursorNorm: rawNorm,
          vectorSegments: pool,
          curvePrimitives: renderedPage.curvePrimitives,
          spatialIndex: spatial,
          hiddenLayerIndices,
          layers: dwgLayers,
          savedDucts: savedDuctsOnPage,
          precomputedDuctProfiles: ductOuterCasingProfiles,
          calibration: currentCalibration,
          pageWidthPx: renderedPage.width,
          pageHeightPx: renderedPage.height,
          tolerancePx: Math.max(14, (isCoarsePointer ? 26 : 18) / Math.max(0.2, zoom)),
        });
        if (picked) {
          setLockedClearanceSource(picked);
          showToast(
            t.clearanceLockedNotice(picked.label || t.clearanceSurfaceNames[picked.kind])
          );
        } else {
          showToast(t.clearanceNoTargetHint);
        }
        return;
      }

      const probe = runClearanceProbeAt(rawNorm);
      setLiveClearanceProbe(probe);
      if (probe?.primarySpan) {
        commitClearanceSpan(probe.primarySpan);
      } else {
        showToast(t.clearanceNoTargetHint);
      }
    },
    [
      renderedPage,
      zoom,
      clearanceLaserMode,
      lockedClearanceSource,
      getFastRecognitionPool,
      hiddenLayerIndices,
      dwgLayers,
      savedDuctsOnPage,
      ductOuterCasingProfiles,
      currentCalibration,
      isCoarsePointer,
      showToast,
      t,
      runClearanceProbeAt,
      commitClearanceSpan,
    ]
  );

  useEffect(() => {
    if (activeTool !== 'CLEARANCE') {
      setLiveClearanceProbe(null);
      return;
    }
    if (hoverNorm && !isPanningGesture && !isDraggingAnyHandle) {
      setLiveClearanceProbe(runClearanceProbeAt(hoverNorm));
    }
  }, [activeTool, hoverNorm, isPanningGesture, isDraggingAnyHandle, runClearanceProbeAt]);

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

  const editingDuctMeasurement = useMemo(
    () =>
      editingDuctMeasurementId
        ? currentPageMeasurements.find((m) => m.id === editingDuctMeasurementId) ?? null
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
      hiddenLayerIndices,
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
    hiddenLayerIndices,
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
    [editingDuctMeasurement, ductDraftSegments, draftSegmentCurves, applyReconciledDuctState]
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
    setPickedArcElbowState(null);
    setDuctPlacementMode('STRAIGHT');
    setFocusedVertex(null);
    setHoveredCadArc(null);
    setHoveredCadElbow(null);
    setHoveredBridgeElbow(null);
    setHoveredDuctGuide(null);
    setHoveredRadialPrimitive(null);
    setAiReadDuctError(null);
    setAiReadDuctSummary(null);
    setEditingDuctMeasurementId(null);
    setDuctSystemManuallySet(false);
    setDuctShapeManuallyLocked(false);
    setDraftAttachedSymbols([]);
    setActiveLeaderTether(null);
    setDuctLeaderPickTarget((prev) => (prev?.mode === 'MEASUREMENT_SEGMENT' ? prev : null));
    setTouchAimState(null);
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
  }, []);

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

  const liveDuctLineInfoRef = useRef<DuctLineInfoSnapshot | null>(null);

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
                        throatRadiusMm: resolvedPatch.throatRadiusMm,
                        arcRadiusMm: resolvedPatch.arcRadiusMm,
                        heelRadiusMm: resolvedPatch.heelRadiusMm,
                        arcLengthMm: resolvedPatch.arcLengthMm,
                        heelArcLengthMm: resolvedPatch.heelArcLengthMm,
                        angleDeg: nextDeg,
                        ...(resolvedPatch.radiusSource !== undefined
                          ? { radiusSource: resolvedPatch.radiusSource }
                          : {}),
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
    []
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
    [handleOpenEditDuctMeta, viewportSize.width, viewportSize.height]
  );

  const handleNudgeVertex = useCallback(
    (
      scope: 'DRAFT' | 'MEASUREMENT',
      vertexIndex: number,
      dxScreenPx: number,
      dyScreenPx: number,
      itemId?: string
    ) => {
      if (!renderedPage) return;
      if (scope === 'DRAFT') {
        if (vertexIndex < 0 || vertexIndex >= draftPoints.length) return;
        setDraftPoints((prev) =>
          prev.map((pt, idx) =>
            idx === vertexIndex
              ? computeVertexNudgeNorm(
                  pt,
                  dxScreenPx,
                  dyScreenPx,
                  renderedPage.width,
                  renderedPage.height,
                  zoom
                )
              : pt
          )
        );
        setFocusedVertex({ scope: 'DRAFT', vertexIndex });
        return;
      }
      if (scope === 'MEASUREMENT' && itemId) {
        const target = measurements.find((m) => m.id === itemId);
        if (!target || vertexIndex < 0 || vertexIndex >= target.points.length) return;
        pushUndoSnapshot();
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id !== itemId
              ? m
              : {
                  ...m,
                  points: m.points.map((pt, idx) =>
                    idx === vertexIndex
                      ? computeVertexNudgeNorm(
                          pt,
                          dxScreenPx,
                          dyScreenPx,
                          renderedPage.width,
                          renderedPage.height,
                          zoom
                        )
                      : pt
                  ),
                }
          )
        );
        setFocusedVertex({ scope: 'MEASUREMENT', itemId, vertexIndex });
      }
    },
    [renderedPage, draftPoints.length, zoom, measurements, pushUndoSnapshot]
  );

  const handleDeleteVertex = useCallback(
    (scope: 'DRAFT' | 'MEASUREMENT', vertexIndex: number, itemId?: string) => {
      if (scope === 'DRAFT') {
        const minPts = activeTool === 'AREA' || activeTool === 'ANGLE' ? 3 : 2;
        if (draftPoints.length <= minPts) return;
        const manualEvs = Object.values(ductVertexOverrides).filter(
          (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined)
        );
        const del = deleteVertexFromDuctRun(
          draftPoints,
          vertexIndex,
          minPts,
          manualEvs,
          draftSegmentCurves,
          ductDraftSegments
        );
        if (!del.deleted) return;
        setDraftPoints(del.points);
        setDraftSegmentCurves(del.segmentCurves);
        setDuctDraftSegments(del.segments);
        setQuickEditSegPopover(null);
        const nextOv: Record<number, Partial<DuctVertexEvent>> = {};
        for (const ev of del.events) {
          nextOv[ev.vertexIndex] = ev;
        }
        setDuctVertexOverrides(nextOv);
        setFocusedVertex((prev) =>
          prev && prev.scope === 'DRAFT'
            ? del.points.length > 0
              ? { scope: 'DRAFT', vertexIndex: Math.min(del.points.length - 1, Math.max(0, vertexIndex - 1)) }
              : null
            : prev
        );
        return;
      }

      if (scope === 'MEASUREMENT' && itemId) {
        const target = measurements.find((m) => m.id === itemId);
        if (!target) return;
        const minPts = target.type === 'AREA' || target.type === 'ANGLE' ? 3 : 2;
        if (target.points.length <= minPts) return;
        const del = deleteVertexFromDuctRun(
          target.points,
          vertexIndex,
          minPts,
          target.ductMeta?.events ?? [],
          target.ductMeta?.segmentCurves ?? [],
          target.ductMeta?.segments ?? []
        );
        if (!del.deleted) return;
        if (itemId === editingDuctMeasurementId) {
          setQuickEditSegPopover(null);
        }
        pushUndoSnapshot();
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id !== itemId
              ? m
              : {
                  ...m,
                  points: del.points,
                  ...(m.ductMeta
                    ? {
                        ductMeta: {
                          ...m.ductMeta,
                          events: del.events,
                          segmentCurves: del.segmentCurves,
                          ...(del.segments.length > 0 ? { segments: del.segments } : { segments: undefined }),
                        },
                      }
                    : {}),
                }
          )
        );
        setFocusedVertex({
          scope: 'MEASUREMENT',
          itemId,
          vertexIndex: Math.min(del.points.length - 1, Math.max(0, vertexIndex - 1)),
        });
      }
    },
    [activeTool, draftPoints, ductVertexOverrides, draftSegmentCurves, ductDraftSegments, measurements, pushUndoSnapshot]
  );

  const commitTwoPointDuctElbowBridge = useCallback(
    (candidate: DuctTwoPointElbowBridgeCandidate) => {
      if (!renderedPage) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      pushUndoSnapshot();
      const mergedItem = mergeTwoDuctRunsWithElbowBridge({
        candidate,
        aspectRatio: aspect,
        calibration: currentCalibration,
        displayUnit,
        language,
        fallbackMeta: {
          system: ductDraftMeta.system,
          shape: ductDraftMeta.shape,
          widthMm: Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined,
          heightMm:
            Number(ductDraftMeta.heightMm) > 0 ? Number(ductDraftMeta.heightMm) : undefined,
          diameterMm:
            Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined,
          elevationMm:
            ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(Number(ductDraftMeta.elevationMm))
              ? Number(ductDraftMeta.elevationMm)
              : undefined,
          elevationRef: ductDraftMeta.elevationRef,
          cfm: Number(ductDraftMeta.cfm) > 0 ? Number(ductDraftMeta.cfm) : undefined,
          elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
          defaultElbowRadiusMm:
            Number(ductDraftMeta.defaultElbowRadiusMm) > 0
              ? Number(ductDraftMeta.defaultElbowRadiusMm)
              : undefined,
        },
        defaultColor: TOOL_COLORS.DUCT,
      });

      setMeasurements((prev) =>
        prev
          .filter((m) => m.id !== candidate.runB.id)
          .map((m) => (m.id === candidate.runA.id ? mergedItem : m))
      );
      setSelectedId(mergedItem.id);
      setDraftPoints([]);
      setDuctVertexOverrides({});
      setDraftSegmentCurves([]);
      setDuctDraftSegments([]);
      setFocusedDuctSegmentIndex(null);
      setPendingArcApex(null);
      setPickedArcElbowState(null);
      setHoveredCadArc(null);
      setHoveredCadElbow(null);
      setHoveredBridgeElbow(null);
      setFocusedVertex(null);
      showToast(
        t.ductBridgeConnectedNotice(
          candidate.solution.sweepDeg,
          candidate.solution.radiusMm
        )
      );
    },
    [
      renderedPage,
      pushUndoSnapshot,
      currentCalibration,
      displayUnit,
      language,
      ductDraftMeta,
      showToast,
      t,
    ]
  );

  const startContinuationFromDuctTerminal = useCallback(
    (terminal: DuctRunTerminal) => {
      if (!renderedPage) return;
      const continuation = extractTerminalContinuationDraft(
        terminal,
        currentPageMeasurements,
        language
      );
      setEditingDuctMeasurementId(null);
      setSelectedId(null);
      setIsScaleSelected(false);
      setDraftPoints([terminal.point]);
      setDuctVertexOverrides({});
      setDraftSegmentCurves([]);
      setDuctDraftSegments([]);
      setFocusedDuctSegmentIndex(null);
      setQuickEditSegPopover(null);
      setAiReadingSegmentIndex(null);
      setPendingArcApex(null);
      setPickedArcElbowState(null);
      setHoveredCadArc(null);
      setHoveredCadElbow(null);
      setHoveredBridgeElbow(null);
      setHoveredDuctGuide(null);
      setAiReadDuctError(null);
      setAiReadDuctSummary(null);
      setDraftAttachedSymbols([]);
      setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
      setDuctSystemManuallySet(true);
      setDuctShapeManuallyLocked(true);
      setDuctDraftMeta(continuation.draftMeta);
      setActiveDuctZone(createActiveDuctZoneFromMeta(continuation.draftMeta));
      showToast(
        t.ductContinueEndpointNotice(continuation.sizeSummary, continuation.optionGroup)
      );
    },
    [renderedPage, currentPageMeasurements, language, showToast, t]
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

      // Auto-fill duct specs from live Duct Line Info on first click (respects MANUAL locks)
      if (prevLen === 0 && liveDuctLineInfoRef.current) {
        applyDuctLineInfoToDraft(liveDuctLineInfoRef.current, { forceIfDetected: true });
      }

      // Auto-fill duct width (mm) from snapped double-wall pair or elbow heel-to-throat span if empty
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

      const isManualThreePtElbow =
        ductPlacementMode === 'ELBOW_ARC' && elbowSubMode === 'THREE_PT';

      // Capture full curved elbow arc on first click when clicking directly onto a CAD ARC elbow
      if (prevLen === 0) {
        if (
          !isManualThreePtElbow &&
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

      // Path A: 1-tap snap directly onto a CAD ARC elbow (captures full curved arc in BOTH Straight and Elbow Arc Auto modes!)
      if (
        !isManualThreePtElbow &&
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
        const pageW = renderedPage.width * zoom;
        const pageH = renderedPage.height * zoom;
        const endTerm = findDuctRunTerminalSnap(pt, currentPageMeasurements, {
          pageWidthScreenPx: pageW,
          pageHeightScreenPx: pageH,
          tolerancePx: isCoarsePointer ? 26 : 18,
        });
        const targetEndPt = endTerm ? endTerm.point : pt;

        // If Point 1 and Point 2 are on two separate captured straight runs, snap & merge cleanly between the 2 points
        if (!isManualThreePtElbow && !pendingArcApex && prevLen === 1) {
          const bridgeMatch = findTwoPointDuctElbowBridge(targetEndPt, currentPageMeasurements, {
            aspectRatio: aspect,
            calibration: currentCalibration,
            ductWidthMm: effWidthMm,
            lockedCenterlineRadiusMm: lockedClRadiusMm,
            maxCursorDistIso: 0.35,
            maxGapIso: 0.55,
            anchorStartPoint: prevPt,
          });
          if (bridgeMatch) {
            commitTwoPointDuctElbowBridge(bridgeMatch);
            return;
          }
        }

        // Fast 2-point tangent elbow whenever incoming (straight draft or terminal 1) or outgoing (terminal 2) direction is known
        if (!isManualThreePtElbow && !pendingArcApex) {
          const startTerm =
            prevLen === 1
              ? findDuctRunTerminalSnap(prevPt, currentPageMeasurements, {
                  pageWidthScreenPx: pageW,
                  pageHeightScreenPx: pageH,
                  tolerancePx: 14,
                })
              : null;
          const incomingDirIso =
            prevLen >= 2
              ? computeIncomingDirectionIso(draftPoints[prevLen - 2], prevPt, aspect)
              : startTerm?.intoElbowDirIso ?? null;
          const outgoingDirIso =
            endTerm && (!startTerm || endTerm.measurement.id !== startTerm.measurement.id)
              ? endTerm.alongRunDirIso
              : null;
          const tangentSol =
            incomingDirIso || outgoingDirIso
              ? solveTangentElbowArcFromDirections({
                  startPoint: prevPt,
                  endPoint: targetEndPt,
                  aspectRatio: aspect,
                  incomingDirIso,
                  outgoingDirIso,
                  calibration: currentCalibration,
                  ductWidthMm: effWidthMm,
                  lockedCenterlineRadiusMm: lockedClRadiusMm,
                })
              : null;
          if (tangentSol) {
            const segIdx = prevLen - 1;
            setDraftSegmentCurves((prev) => [
              ...prev.filter((c) => c.segmentIndex !== segIdx),
              {
                segmentIndex: segIdx,
                kind: 'ELBOW_ARC',
                apex: tangentSol.apex,
                arcRadiusMm: tangentSol.radiusMm,
                heelRadiusMm: tangentSol.heelRadiusMm,
                arcLengthMm: tangentSol.arcLengthMm,
                heelArcLengthMm: tangentSol.heelArcLengthMm,
                angleDeg: tangentSol.sweepDeg,
              },
            ]);
            const elbowZoneSpec = buildSegmentSpecFromActiveZone(
              segIdx,
              activeDuctZone,
              ductMainFallbackMeta
            );
            if (elbowZoneSpec) {
              setDuctDraftSegments((prev) =>
                sanitizeDuctSegmentsList([
                  ...prev.filter((s) => s.segmentIndex !== segIdx),
                  elbowZoneSpec,
                ])
              );
            }
            setActiveDuctZone((prev) => (prev.name ? { ...prev, name: '' } : prev));
            setDuctVertexOverrides((prev) => ({
              ...prev,
              [prevLen]: {
                vertexIndex: prevLen,
                segmentIndex: segIdx,
                fittingType: 'ELBOW_ARC',
                angleDeg: tangentSol.sweepDeg,
                arcRadiusMm: tangentSol.radiusMm,
                heelRadiusMm: tangentSol.heelRadiusMm,
                arcLengthMm: tangentSol.arcLengthMm,
                heelArcLengthMm: tangentSol.heelArcLengthMm,
                detectedFromCad: false,
              },
            }));
            setDraftPoints((prev) => [...prev, targetEndPt]);
            setFocusedVertex({ scope: 'DRAFT', vertexIndex: prevLen });
            setPendingArcApex(null);
            return;
          }
        }

        // Path B: Fallback 3-point curve capture when no straight tangent direction is known yet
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
      applyDuctLineInfoToDraft,
      computeDuctSegmentLengthsMeters,
      commitTwoPointDuctElbowBridge,
      currentPageMeasurements,
      isCoarsePointer,
      notifyAutoPromotedTransitions,
      showToast,
      t.ductArcSnappedNotice,
      t.ductReducerRecordedHint,
      zoom,
    ]
  );

  const applyPickedArcResolutionToRun = useCallback(
    (
      resolution: PickedArcElbowResolution,
      existingTarget?: { segmentIndex: number; vertexIndex: number }
    ): { segmentIndex: number; vertexIndex: number } | null => {
      if (!renderedPage) return null;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);

      // Sync confirmed width back to duct meta / active zone when discovered from 2nd-arc tap or concentric pair
      const widthToSync = resolution.confirmedWidthMm ?? resolution.ductWidthMm;
      if (widthToSync && widthToSync > 0 && resolution.confirmedWidthMm) {
        const wStr = String(widthToSync);
        const isRound = ductDraftMeta.shape === 'ROUND' || ductDraftMeta.shape === 'FLEX';
        setDuctDraftMeta((prev) =>
          isRound
            ? prev.diameterMm === wStr
              ? prev
              : { ...prev, diameterMm: wStr }
            : prev.widthMm === wStr
              ? prev
              : { ...prev, widthMm: wStr }
        );
        setActiveDuctZone((prev) =>
          isRound
            ? { ...prev, diameterMm: wStr }
            : { ...prev, widthMm: wStr }
        );
      }

      if (existingTarget) {
        const { segmentIndex, vertexIndex } = existingTarget;
        const { segmentCurve, vertexEvent } = createElbowEntitiesFromPickedResolution({
          resolution,
          segmentIndex,
          vertexIndex,
        });
        if (editingDuctMeasurement) {
          setMeasurements((prev) =>
            prev.map((m) => {
              if (m.id !== editingDuctMeasurement.id || !m.ductMeta) return m;
              const nextPts = m.points.map((p, idx) =>
                idx === segmentIndex
                  ? resolution.startPoint
                  : idx === segmentIndex + 1
                    ? resolution.endPoint
                    : p
              );
              const nextCurves = [
                ...(m.ductMeta.segmentCurves ?? []).filter(
                  (c) => c.segmentIndex !== segmentIndex
                ),
                segmentCurve,
              ];
              const nextEvents = [
                ...(m.ductMeta.events ?? []).filter((ev) => ev.vertexIndex !== vertexIndex),
                vertexEvent,
              ];
              return {
                ...m,
                points: nextPts,
                ductMeta: {
                  ...m.ductMeta,
                  segmentCurves: nextCurves,
                  events: nextEvents,
                },
              };
            })
          );
        } else {
          setDraftPoints((prev) => {
            if (prev.length === 2 && segmentIndex === 0) {
              return [resolution.startPoint, resolution.endPoint];
            }
            if (segmentIndex + 1 < prev.length) {
              const segStart = prev[segmentIndex];
              const dS = isotropicDistance(segStart, resolution.startPoint, aspect);
              const dE = isotropicDistance(segStart, resolution.endPoint, aspect);
              const farEnd = dS <= dE ? resolution.endPoint : resolution.startPoint;
              return prev.map((p, idx) => (idx === segmentIndex + 1 ? farEnd : p));
            }
            return prev;
          });
          setDraftSegmentCurves((prev) => [
            ...prev.filter((c) => c.segmentIndex !== segmentIndex),
            segmentCurve,
          ]);
        }
        setDuctVertexOverrides((prev) => ({
          ...prev,
          [vertexIndex]: vertexEvent,
        }));
        setFocusedVertex({
          scope: editingDuctMeasurement ? 'MEASUREMENT' : 'DRAFT',
          ...(editingDuctMeasurement ? { itemId: editingDuctMeasurement.id } : {}),
          vertexIndex,
        });
        return { segmentIndex, vertexIndex };
      }

      if (editingDuctMeasurement) {
        // When editing an existing run, update the focused ELBOW_ARC vertex or segment
        const targetSegIdx =
          focusedDuctSegmentIndex !== null &&
          focusedDuctSegmentIndex >= 0 &&
          focusedDuctSegmentIndex + 1 < editingDuctMeasurement.points.length
            ? focusedDuctSegmentIndex
            : Math.max(
                0,
                (focusedVertex?.scope === 'MEASUREMENT' ? focusedVertex.vertexIndex : 1) - 1
              );
        const targetVtxIdx = targetSegIdx + 1;
        return applyPickedArcResolutionToRun(resolution, {
          segmentIndex: targetSegIdx,
          vertexIndex: targetVtxIdx,
        });
      }

      const prevLen = draftPoints.length;
      if (prevLen === 0) {
        const { segmentCurve, vertexEvent } = createElbowEntitiesFromPickedResolution({
          resolution,
          segmentIndex: 0,
          vertexIndex: 1,
        });
        setDraftPoints([resolution.startPoint, resolution.endPoint]);
        setDraftSegmentCurves([segmentCurve]);
        const firstSegSpec = buildSegmentSpecFromActiveZone(
          0,
          activeDuctZone,
          ductMainFallbackMeta
        );
        if (firstSegSpec) {
          setDuctDraftSegments([firstSegSpec]);
        }
        setDuctVertexOverrides((prev) => ({
          ...prev,
          1: vertexEvent,
        }));
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: 1 });
        setPendingArcApex(null);
        return { segmentIndex: 0, vertexIndex: 1 };
      }

      const prevPt = draftPoints[prevLen - 1];
      const d0 = isotropicDistance(resolution.startPoint, prevPt, aspect);
      const dLast = isotropicDistance(resolution.endPoint, prevPt, aspect);
      const nearEnd = d0 <= dLast ? resolution.startPoint : resolution.endPoint;
      const farEnd = d0 <= dLast ? resolution.endPoint : resolution.startPoint;
      const needBridgeToArcStart = Math.min(d0, dLast) > 0.015;
      const nextCurveSegIdx = needBridgeToArcStart ? prevLen : prevLen - 1;
      const nextVertexEventIdx = needBridgeToArcStart ? prevLen + 1 : prevLen;

      const { segmentCurve, vertexEvent } = createElbowEntitiesFromPickedResolution({
        resolution,
        segmentIndex: nextCurveSegIdx,
        vertexIndex: nextVertexEventIdx,
      });

      setDraftSegmentCurves((prev) => [
        ...prev.filter((c) => c.segmentIndex !== nextCurveSegIdx),
        segmentCurve,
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
      setDuctVertexOverrides((prev) => ({
        ...prev,
        [nextVertexEventIdx]: vertexEvent,
      }));
      setDraftPoints((prev) =>
        needBridgeToArcStart ? [...prev, nearEnd, farEnd] : [...prev, farEnd]
      );
      setFocusedVertex({ scope: 'DRAFT', vertexIndex: nextVertexEventIdx });
      setPendingArcApex(null);
      return { segmentIndex: nextCurveSegIdx, vertexIndex: nextVertexEventIdx };
    },
    [
      renderedPage,
      ductDraftMeta.shape,
      editingDuctMeasurement,
      focusedDuctSegmentIndex,
      focusedVertex,
      draftPoints,
      activeDuctZone,
      ductMainFallbackMeta,
    ]
  );

  const tryPickCadArcAtPoint = useCallback(
    (
      tapPoint: NormalizedPoint,
      dims?: { pageScreenW?: number; pageScreenH?: number }
    ): boolean => {
      if (
        !renderedPage ||
        activeTool !== 'DUCT' ||
        ductPlacementMode !== 'ELBOW_ARC' ||
        elbowSubMode === 'THREE_PT' ||
        pendingArcApex
      ) {
        return false;
      }
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const effW = getEffectiveElbowWidthMm({
        shape: activeDuctZone.shape ?? ductDraftMeta.shape,
        widthMm:
          Number(activeDuctZone.widthMm) > 0
            ? Number(activeDuctZone.widthMm)
            : Number(ductDraftMeta.widthMm) > 0
              ? Number(ductDraftMeta.widthMm)
              : undefined,
        diameterMm:
          Number(activeDuctZone.diameterMm) > 0
            ? Number(activeDuctZone.diameterMm)
            : Number(ductDraftMeta.diameterMm) > 0
              ? Number(ductDraftMeta.diameterMm)
              : undefined,
      });

      const pickedMatch = pickCadArcNearPoint(tapPoint, renderedPage.curvePrimitives, {
        aspectRatio: aspect,
        calibration: currentCalibration,
        layers: dwgLayers,
        layerRoles: project.layerRoles,
        hiddenLayerIndices,
        pageWidthScreenPx: dims?.pageScreenW,
        pageHeightScreenPx: dims?.pageScreenH,
        snapTolerancePx: isCoarsePointer ? 26 : 18,
      });
      if (!pickedMatch) return false;

      // Check if user is tapping a second concentric wall arc to confirm duct width
      if (pickedArcElbowState) {
        const confirmed = confirmPickedArcWidthWithSecondArc({
          firstArc: pickedArcElbowState.resolution.primaryArc,
          secondArc: pickedMatch,
          aspectRatio: aspect,
          calibration: currentCalibration,
          dimUnit: ductDimUnit,
          language,
        });
        if (confirmed) {
          const existingTarget =
            pickedArcElbowState.appliedSegmentIndex !== undefined &&
            pickedArcElbowState.appliedVertexIndex !== undefined
              ? {
                  segmentIndex: pickedArcElbowState.appliedSegmentIndex,
                  vertexIndex: pickedArcElbowState.appliedVertexIndex,
                }
              : undefined;
          const applied = applyPickedArcResolutionToRun(confirmed, existingTarget);
          setPickedArcElbowState({
            resolution: confirmed,
            appliedSegmentIndex: applied?.segmentIndex,
            appliedVertexIndex: applied?.vertexIndex,
          });
          if (confirmed.confirmedWidthMm) {
            showToast(t.ductPickedArcConfirmedWidth(confirmed.confirmedWidthMm));
          }
          return true;
        }
      }

      const resolved = resolvePickedCadArcElbow({
        primaryArc: pickedMatch,
        curvePrimitives: renderedPage.curvePrimitives,
        ductWidthMm: effW,
        aspectRatio: aspect,
        calibration: currentCalibration,
        layers: dwgLayers,
        layerRoles: project.layerRoles,
        hiddenLayerIndices,
        dimUnit: ductDimUnit,
        language,
      });

      const applied = applyPickedArcResolutionToRun(resolved);
      setPickedArcElbowState({
        resolution: resolved,
        appliedSegmentIndex: applied?.segmentIndex,
        appliedVertexIndex: applied?.vertexIndex,
      });
      if (!resolved.needsRoleChoice) {
        showToast(`${t.ductArcSnappedNotice} · ${resolved.label}`);
      } else {
        showToast(t.ductPickedArcRolePrompt);
      }
      return true;
    },
    [
      renderedPage,
      activeTool,
      ductPlacementMode,
      elbowSubMode,
      pendingArcApex,
      activeDuctZone,
      ductDraftMeta.shape,
      ductDraftMeta.widthMm,
      ductDraftMeta.diameterMm,
      currentCalibration,
      dwgLayers,
      project.layerRoles,
      hiddenLayerIndices,
      isCoarsePointer,
      pickedArcElbowState,
      ductDimUnit,
      language,
      applyPickedArcResolutionToRun,
      showToast,
      t,
    ]
  );

  const handleSelectPickedArcRole = useCallback(
    (role: DuctPickedArcRole) => {
      if (!renderedPage || !pickedArcElbowState) return;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const effW =
        pickedArcElbowState.resolution.confirmedWidthMm ??
        getEffectiveElbowWidthMm({
          shape: activeDuctZone.shape ?? ductDraftMeta.shape,
          widthMm:
            Number(activeDuctZone.widthMm) > 0
              ? Number(activeDuctZone.widthMm)
              : Number(ductDraftMeta.widthMm) > 0
                ? Number(ductDraftMeta.widthMm)
                : undefined,
          diameterMm:
            Number(activeDuctZone.diameterMm) > 0
              ? Number(activeDuctZone.diameterMm)
              : Number(ductDraftMeta.diameterMm) > 0
                ? Number(ductDraftMeta.diameterMm)
                : undefined,
        });

      const updated = resolvePickedCadArcElbow({
        primaryArc: pickedArcElbowState.resolution.primaryArc,
        curvePrimitives: renderedPage.curvePrimitives,
        ductWidthMm: effW,
        aspectRatio: aspect,
        calibration: currentCalibration,
        layers: dwgLayers,
        layerRoles: project.layerRoles,
        hiddenLayerIndices,
        explicitRole: role,
        dimUnit: ductDimUnit,
        language,
      });

      const existingTarget =
        pickedArcElbowState.appliedSegmentIndex !== undefined &&
        pickedArcElbowState.appliedVertexIndex !== undefined
          ? {
              segmentIndex: pickedArcElbowState.appliedSegmentIndex,
              vertexIndex: pickedArcElbowState.appliedVertexIndex,
            }
          : undefined;
      const applied = applyPickedArcResolutionToRun(updated, existingTarget);
      setPickedArcElbowState({
        resolution: updated,
        appliedSegmentIndex: applied?.segmentIndex,
        appliedVertexIndex: applied?.vertexIndex,
      });
    },
    [
      renderedPage,
      pickedArcElbowState,
      activeDuctZone,
      ductDraftMeta.shape,
      ductDraftMeta.widthMm,
      ductDraftMeta.diameterMm,
      currentCalibration,
      dwgLayers,
      project.layerRoles,
      hiddenLayerIndices,
      ductDimUnit,
      language,
      applyPickedArcResolutionToRun,
    ]
  );

  const handleApplyPickedArcElbow = useCallback(() => {
    if (!pickedArcElbowState) return;
    const existingTarget =
      pickedArcElbowState.appliedSegmentIndex !== undefined &&
      pickedArcElbowState.appliedVertexIndex !== undefined
        ? {
            segmentIndex: pickedArcElbowState.appliedSegmentIndex,
            vertexIndex: pickedArcElbowState.appliedVertexIndex,
          }
        : undefined;
    const confirmedResolution: PickedArcElbowResolution = {
      ...pickedArcElbowState.resolution,
      needsRoleChoice: false,
    };
    const applied = applyPickedArcResolutionToRun(confirmedResolution, existingTarget);
    setPickedArcElbowState({
      resolution: confirmedResolution,
      appliedSegmentIndex: applied?.segmentIndex,
      appliedVertexIndex: applied?.vertexIndex,
    });
    showToast(`${t.ductArcSnappedNotice} · ${confirmedResolution.label}`);
  }, [pickedArcElbowState, applyPickedArcResolutionToRun, showToast, t]);

  useEffect(() => {
    if (!renderedPage || !pickedArcElbowState) return;
    if (pickedArcElbowState.resolution.confirmedWidthMm) return;
    const effW = getEffectiveElbowWidthMm({
      shape: activeDuctZone.shape ?? ductDraftMeta.shape,
      widthMm:
        Number(activeDuctZone.widthMm) > 0
          ? Number(activeDuctZone.widthMm)
          : Number(ductDraftMeta.widthMm) > 0
            ? Number(ductDraftMeta.widthMm)
            : undefined,
      diameterMm:
        Number(activeDuctZone.diameterMm) > 0
          ? Number(activeDuctZone.diameterMm)
          : Number(ductDraftMeta.diameterMm) > 0
            ? Number(ductDraftMeta.diameterMm)
            : undefined,
    });
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const recomputed = resolvePickedCadArcElbow({
      primaryArc: pickedArcElbowState.resolution.primaryArc,
      curvePrimitives: renderedPage.curvePrimitives,
      ductWidthMm: effW,
      aspectRatio: aspect,
      calibration: currentCalibration,
      layers: dwgLayers,
      layerRoles: project.layerRoles,
      hiddenLayerIndices,
      explicitRole: pickedArcElbowState.resolution.needsRoleChoice
        ? undefined
        : pickedArcElbowState.resolution.role,
      dimUnit: ductDimUnit,
      language,
    });
    if (
      recomputed.throatRadiusMm === pickedArcElbowState.resolution.throatRadiusMm &&
      recomputed.arcRadiusMm === pickedArcElbowState.resolution.arcRadiusMm &&
      recomputed.heelRadiusMm === pickedArcElbowState.resolution.heelRadiusMm &&
      recomputed.label === pickedArcElbowState.resolution.label
    ) {
      return;
    }
    const existingTarget =
      pickedArcElbowState.appliedSegmentIndex !== undefined &&
      pickedArcElbowState.appliedVertexIndex !== undefined
        ? {
            segmentIndex: pickedArcElbowState.appliedSegmentIndex,
            vertexIndex: pickedArcElbowState.appliedVertexIndex,
          }
        : undefined;
    const applied = existingTarget
      ? applyPickedArcResolutionToRun(recomputed, existingTarget)
      : null;
    setPickedArcElbowState({
      resolution: recomputed,
      appliedSegmentIndex: applied?.segmentIndex ?? pickedArcElbowState.appliedSegmentIndex,
      appliedVertexIndex: applied?.vertexIndex ?? pickedArcElbowState.appliedVertexIndex,
    });
  }, [
    renderedPage,
    pickedArcElbowState,
    activeDuctZone.shape,
    activeDuctZone.widthMm,
    activeDuctZone.diameterMm,
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.diameterMm,
    currentCalibration,
    dwgLayers,
    project.layerRoles,
    hiddenLayerIndices,
    ductDimUnit,
    language,
    applyPickedArcResolutionToRun,
  ]);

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
            ? { ...m, label, ductMeta: finalMeta, color: TOOL_COLORS.DUCT }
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

    commitPolylineDistance(activeDuctPoints, label, TOOL_COLORS.DUCT, finalMeta);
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
    setPickedArcElbowState(null);
    setFocusedVertex(null);
    setHoveredCadArc(null);
    setHoveredCadElbow(null);
    setHoveredBridgeElbow(null);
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
    commitPolylineDistance,
    showToast,
    t,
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
      TOOL_COLORS.DUCT,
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
    setHoveredCadArc(null);
    setHoveredCadElbow(null);
    setHoveredBridgeElbow(null);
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
    showToast,
    t,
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
              ? { ...m, label: parentLabel, ductMeta: parentMeta, color: TOOL_COLORS.DUCT }
              : m
          )
        );
      } else {
        committedParentId = commitPolylineDistance(
          activeDuctPoints,
          parentLabel,
          TOOL_COLORS.DUCT,
          parentMeta
        );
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
      ductDraftMeta,
      smartDuctAnalysis,
      editingDuctMeasurement,
      currentPageMeasurements,
      mergedDuctEvents,
      draftSegmentCurves,
      language,
      pushUndoSnapshot,
      commitPolylineDistance,
      showToast,
      t,
    ]
  );

  const commitAngle = useCallback(
    (p1: NormalizedPoint, vertex: NormalizedPoint, p2: NormalizedPoint) => {
      pushUndoSnapshot();
      const newItem: MeasurementItem = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: 'ANGLE',
        points: [p1, vertex, p2],
        label: '',
        color: TOOL_COLORS.ANGLE,
        strokeWidth: preferredStrokeWidth,
        createdAt: Date.now(),
      };
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setDraftPoints([]);
    },
    [pushUndoSnapshot, project.id, currentPageIndex, preferredStrokeWidth]
  );

  const commitArea = useCallback(
    (pts: NormalizedPoint[], label = '', ductMeta?: DuctRunMetadata) => {
      if (pts.length < 3) return;
      pushUndoSnapshot();
      const base: MeasurementItem = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: 'AREA',
        points: pts,
        label,
        color: TOOL_COLORS.AREA,
        strokeWidth: preferredStrokeWidth,
        createdAt: Date.now(),
      };
      const newItem: MeasurementItem = ductMeta ? { ...base, ductMeta } : base;
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setDraftPoints([]);
      setDraftSegmentCurves([]);
    },
    [pushUndoSnapshot, project.id, currentPageIndex, preferredStrokeWidth]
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
          : dwgLayers.filter((l) => !hiddenLayerIndices.has(l.index) && isLikelyDuctLayer(l.name)).map((l) => l.index);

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
        projectId: project.id,
        pageIndex: currentPageIndex,
        segments: candidateSegments,
        layers: dwgLayers,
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
      hiddenLayerIndices,
      activeDwgScene,
      cadTextAnnotationsList,
      currentCalibration,
      displayUnit,
      language,
      project.id,
      currentPageIndex,
      preferredStrokeWidth,
      pushUndoSnapshot,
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
          projectId: project.id,
          pageIndex: currentPageIndex,
          type: 'DISTANCE',
          points: run.points,
          label: buildSmartDuctMeasurementLabel(ductMeta, language),
          color: TOOL_COLORS.DUCT,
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
      cadTextAnnotationsList,
      currentCalibration,
      project.id,
      currentPageIndex,
      language,
      preferredStrokeWidth,
      pushUndoSnapshot,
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
      commitPolylineDistance(hit.points, label, TOOL_COLORS.DUCT, finalMeta);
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
      hiddenLayerIndices,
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

  // Merged live viewport smart detection (local vector/geometry scan + optional AI overlay)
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
    if (
      activeTool !== 'DUCT' ||
      !renderedPage ||
      isPanningGesture ||
      isGesturingFast ||
      pendingQuickScale
    ) {
      if (activeTool !== 'DUCT') {
        setSmartViewportScan(null);
        setHoveredSmartSymbol(null);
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
            hiddenLayerIndices,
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
        hiddenLayerIndices,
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
    isPanningGesture,
    isGesturingFast,
    pendingQuickScale,
    pan.x,
    pan.y,
    zoom,
    viewportSize.width,
    viewportSize.height,
    activeDwgScene,
    dwgLayers,
    cadTextAnnotationsList,
    hiddenLayerIndices,
    currentCalibration,
    language,
    cadHydrationRev,
  ]);

  const [viewportCadElbows, setViewportCadElbows] = useState<CadViewportElbowHighlight[]>([]);

  useEffect(() => {
    if (activeTool !== 'DUCT' || !renderedPage) {
      setViewportCadElbows((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    if (isPanningGesture || isGesturingFast || pendingQuickScale) {
      return;
    }

    const delayMs = isCoarsePointer || adaptiveProfile.isMobileProfile ? 110 : 45;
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
            hiddenLayerIndices,
            boundsRect: {
              x: visBounds.minX,
              y: visBounds.minY,
              w: Math.max(0.05, visBounds.maxX - visBounds.minX),
              h: Math.max(0.05, visBounds.maxY - visBounds.minY),
            },
            aspectRatio: aspect,
            maxSegments: adaptiveProfile.isMobileProfile ? 2600 : 4200,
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
        vectorShapes: renderedPage.vectorShapes,
        layers: dwgLayers,
        layerRoles: project.layerRoles,
        hiddenLayerIndices,
        aspectRatio: aspect,
        calibration: currentCalibration,
        ductWidthMm: effW,
        radiusRef: ductDraftMeta.elbowRadiusMode,
        boundsNorm: visBounds,
        maxCount: adaptiveProfile.isMobileProfile ? 65 : 120,
      });
      setViewportCadElbows(scanned);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    activeTool,
    renderedPage,
    isPanningGesture,
    isGesturingFast,
    pendingQuickScale,
    pan.x,
    pan.y,
    zoom,
    viewportSize.width,
    viewportSize.height,
    activeDwgScene,
    dwgLayers,
    project.layerRoles,
    hiddenLayerIndices,
    currentCalibration,
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.elbowRadiusMode,
    cadHydrationRev,
    isCoarsePointer,
    adaptiveProfile.isMobileProfile,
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
      hiddenLayerIndices,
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
          projectId: project.id,
          pageIndex: currentPageIndex,
          type: 'DISTANCE',
          points: br.trace.points,
          label: built.label,
          color: TOOL_COLORS.DUCT,
          strokeWidth: preferredStrokeWidth,
          createdAt: now,
          ductMeta: built.meta,
        };
      });

      mainBuilt.meta.events = Array.from(mainEventByV.values());
      mainBuilt.label = buildSmartDuctMeasurementLabel(mainBuilt.meta, language);

      const mainItem: MeasurementItem = {
        id: mainId,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: 'DISTANCE',
        points: net.mainRun.points,
        label: mainBuilt.label,
        color: TOOL_COLORS.DUCT,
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
      cadTextAnnotationsList,
      ductDraftMeta.system,
      ductDraftMeta.shape,
      ductDraftMeta.elbowRadiusMode,
      ductShapeManuallyLocked,
      mergedSmartViewport.symbols,
      language,
      project.id,
      currentPageIndex,
      preferredStrokeWidth,
      pushUndoSnapshot,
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
  ]);

  const handleTakeoffLayer = useCallback(
    (layerIndex: number) => {
      if (!renderedPage) return;
      const layerObj = dwgLayers.find((l) => l.index === layerIndex);
      const layerName = layerObj?.name ?? `Layer ${layerIndex}`;
      const batch = collectLayerPolylinesForOrder(
        renderedPage.vectorShapes,
        renderedPage.vectorSegments,
        layerIndex,
        {
          layerName,
          includeStandaloneSegments: true,
          maxItems: 2500,
        }
      );
      if (batch.items.length === 0) {
        showToast(t.layerTakeoffEmptyNotice);
        return;
      }
      pushUndoSnapshot();
      const baseTs = Date.now();
      const newItems: MeasurementItem[] = batch.items.map((item, idx) => ({
        id: `m-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: item.type,
        points: item.points,
        label: item.label,
        color: item.type === 'AREA' ? TOOL_COLORS.AREA : preferredStrokeColor,
        strokeWidth: preferredStrokeWidth,
        createdAt: baseTs + idx,
      }));
      setMeasurements((prev) => [...prev, ...newItems]);
      setSelectedId(null);
      setDraftPoints([]);
      setIsLayersOpen(false);
      setIsQuantitiesOpen(true);
      showToast(t.layerTakeoffNotice(newItems.length, layerName));
    },
    [
      renderedPage,
      dwgLayers,
      pushUndoSnapshot,
      project.id,
      currentPageIndex,
      preferredStrokeColor,
      preferredStrokeWidth,
      showToast,
      t,
    ]
  );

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

  const commitNote = useCallback(
    (pt: NormalizedPoint) => {
      pushUndoSnapshot();
      const newItem: MeasurementItem = {
        id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: 'NOTE',
        points: [pt],
        label: '',
        color: TOOL_COLORS.NOTE,
        strokeWidth: preferredStrokeWidth,
        createdAt: Date.now(),
      };
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setActiveTool('PAN');
    },
    [pushUndoSnapshot, project.id, currentPageIndex, preferredStrokeWidth]
  );

  const handleDeleteById = useCallback(
    (id: string) => {
      pushUndoSnapshot();
      setMeasurements((prev) => prev.filter((m) => m.id !== id));
      if (selectedId === id) setSelectedId(null);
    },
    [pushUndoSnapshot, selectedId]
  );

  const handleUpdateLabel = useCallback((id: string, label: string) => {
    setMeasurements((prev) =>
      prev.map((m) => (m.id === id ? { ...m, label } : m))
    );
  }, []);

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
    [editingDuctMeasurementId, pushUndoSnapshot]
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

  const handleUpdateStyle = useCallback(
    (id: string, patch: { color?: string; strokeWidth?: number }) => {
      pushUndoSnapshot();
      setMeasurements((prev) =>
        prev.map((m) => (m.id === id ? { ...m, ...patch } : m))
      );
    },
    [pushUndoSnapshot]
  );

  const handleClearCalibration = useCallback(
    (clearAllPages = false) => {
      if (!currentCalibration && Object.keys(calibrations).length === 0) return;
      pushUndoSnapshot();
      if (clearAllPages && project.pageCount > 1) {
        for (let i = 0; i < project.pageCount; i++) {
          cadAutoScaleDismissedPagesRef.current.add(i);
        }
      } else {
        cadAutoScaleDismissedPagesRef.current.add(currentPageIndex);
      }
      setCalibrations((prev) => {
        if (clearAllPages && project.pageCount > 1) {
          return {};
        }
        const next = { ...prev };
        delete next[currentPageIndex];
        return next;
      });
      setIsScaleSelected(false);
      setPendingCalModal(null);
      setPendingQuickScale(null);
      showToast(t.clearedScaleNotice);
    },
    [
      currentCalibration,
      calibrations,
      pushUndoSnapshot,
      project.pageCount,
      currentPageIndex,
      showToast,
      t.clearedScaleNotice,
    ]
  );

  const handleClearScopeMeasurements = useCallback(
    (scope: 'PAGE' | 'ALL') => {
      pushUndoSnapshot();
      if (scope === 'ALL' || project.pageCount <= 1) {
        setMeasurements([]);
      } else {
        setMeasurements((prev) => prev.filter((m) => m.pageIndex !== currentPageIndex));
      }
      setSelectedId(null);
      showToast(t.clearedMeasurementsNotice);
    },
    [pushUndoSnapshot, project.pageCount, currentPageIndex, showToast, t.clearedMeasurementsNotice]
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

    const activeEffW = getEffectiveElbowWidthMm({
      shape: ductDraftMeta.shape,
      widthMm: Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined,
      diameterMm:
        Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined,
    });

    const lockedClElbowRadiusMm = (() => {
      const rInput = Number(ductDraftMeta.defaultElbowRadiusMm);
      if (!Number.isFinite(rInput) || rInput <= 0) return undefined;
      return ductDraftMeta.elbowRadiusMode === 'HEEL'
        ? heelToCenterlineRadiusMm(rInput, activeEffW)
        : Math.round(rInput);
    })();

    const allowElbowAutoSnap = !(
      ductPlacementMode === 'ELBOW_ARC' && elbowSubMode === 'THREE_PT'
    );

    const bridgeElbow =
      !isLayerPickerActive &&
      !isAiTapMode &&
      !isAiTraceMode &&
      activeTool === 'DUCT' &&
      ductDrawMode === 'P2P' &&
      ductPlacementMode === 'ELBOW_ARC' &&
      allowElbowAutoSnap &&
      !pendingArcApex &&
      draftPoints.length <= 1
        ? findTwoPointDuctElbowBridge(crosshairNorm, currentPageMeasurements, {
            aspectRatio: aspect,
            calibration: currentCalibration,
            ductWidthMm: activeEffW,
            lockedCenterlineRadiusMm: lockedClElbowRadiusMm,
            maxCursorDistIso: Math.max(0.034, (isCoarsePointer ? 42 : 30) / Math.max(1, pageH)),
            anchorStartPoint: draftPoints.length === 1 ? draftPoints[0] : null,
          })
        : null;

    const terminalSnapHit =
      !isLayerPickerActive &&
      !isAiTapMode &&
      !isAiTraceMode &&
      activeTool === 'DUCT' &&
      ductDrawMode === 'P2P' &&
      allowElbowAutoSnap &&
      !pendingArcApex &&
      !bridgeElbow &&
      (draftPoints.length === 0 ||
        (ductPlacementMode === 'ELBOW_ARC' && draftPoints.length <= 1))
        ? findDuctRunTerminalSnap(crosshairNorm, currentPageMeasurements, {
            pageWidthScreenPx: pageW,
            pageHeightScreenPx: pageH,
            tolerancePx: isCoarsePointer ? 28 : 22,
            ...(draftPoints.length === 1
              ? { excludePointIso: { point: draftPoints[0], minDistIso: 0.005 } }
              : {}),
          })
        : null;

    const crosshairElbowSearchIso = Math.max(
      ductPolicy?.arcMaxDistIso ?? 0.016,
      Math.min(0.028, (isCoarsePointer ? 26 : 18) / Math.max(1, pageH))
    );
    const elbowConfCtx = {
      layers: dwgLayers,
      layerRoles: project.layerRoles,
      calibration: currentCalibration,
    };
    const rawCrosshairCadElbow =
      !bridgeElbow &&
      !terminalSnapHit &&
      !isLayerPickerActive &&
      !isAiTapMode &&
      !isAiTraceMode &&
      activeTool === 'DUCT' &&
      ductDrawMode === 'P2P' &&
      allowElbowAutoSnap &&
      (ductSnapMode !== 'FREE' || ductPlacementMode === 'ELBOW_ARC') &&
      (ductPlacementMode === 'ELBOW_ARC' || ductPlacementMode === 'STRAIGHT') &&
      viewportCadElbows.length > 0
        ? findNearestCadElbowFromHighlights(
            crosshairNorm,
            viewportCadElbows,
            aspect,
            crosshairElbowSearchIso
          )
        : null;
    const crosshairCadElbow =
      rawCrosshairCadElbow &&
      ((rawCrosshairCadElbow.kind === 'ARC' &&
        isConfidentCadArcElbowHit(rawCrosshairCadElbow.arcHit, elbowConfCtx)) ||
        (rawCrosshairCadElbow.kind === 'MITER' &&
          isConfidentCadMiterElbowHit(rawCrosshairCadElbow, elbowConfCtx)))
        ? rawCrosshairCadElbow
        : null;

    const rawArcElbowHit =
      !bridgeElbow &&
      !terminalSnapHit &&
      !isLayerPickerActive &&
      !isAiTapMode &&
      !isAiTraceMode &&
      activeTool === 'DUCT' &&
      ductDrawMode === 'P2P' &&
      allowElbowAutoSnap &&
      (Boolean(ductPolicy?.allowArcElbowSnap) || ductPlacementMode === 'ELBOW_ARC')
        ? (crosshairCadElbow?.kind === 'ARC' && crosshairCadElbow.arcHit
            ? crosshairCadElbow.arcHit
            : findNearestCadArcElbow(crosshairNorm, renderedPage.curvePrimitives, {
                aspectRatio: aspect,
                calibration: currentCalibration,
                layers: dwgLayers,
                layerRoles: project.layerRoles,
                hiddenLayerIndices,
                maxDistIso: ductPolicy?.arcMaxDistIso ?? Math.min(0.016, 14 / Math.max(1, pageH)),
                ductWidthMm: activeEffW,
                radiusRef: ductDraftMeta.elbowRadiusMode,
                vectorSegments: pool,
                vectorShapes: renderedPage.vectorShapes,
                fallbackElbows: viewportCadElbows,
                candidateFilter: (cand) => isConfidentCadArcElbowHit(cand, elbowConfCtx),
              }))
        : null;
    const arcElbowHit = isConfidentCadArcElbowHit(rawArcElbowHit, elbowConfCtx)
      ? rawArcElbowHit
      : null;

    const snappedMiterElbow =
      !bridgeElbow &&
      !terminalSnapHit &&
      !arcElbowHit &&
      allowElbowAutoSnap &&
      crosshairCadElbow?.kind === 'MITER' &&
      (ductSnapMode === 'CAD' ||
        ductPlacementMode === 'ELBOW_ARC' ||
        Math.abs(crosshairCadElbow.sweepDeg - 90) > 4)
        ? crosshairCadElbow
        : null;

    const giantDuctHit =
      !isLayerPickerActive &&
      !isAiTapMode &&
      !isAiTraceMode &&
      draftPoints.length === 0 &&
      activeTool === 'DUCT' &&
      ductDrawMode === 'AUTO' &&
      pool.length > 0
        ? traceGiantDuctLine(pool, crosshairNorm, {
            aspectRatio: aspect,
            hiddenLayerIndices,
            spatialIndex: poolSpatial,
            maxPickDistIso: Math.max(0.012, (isCoarsePointer ? 26 : 18) / Math.max(1, pageH)),
            curvePrimitives: renderedPage.curvePrimitives,
            calibration: currentCalibration,
            preferCenterline: true,
            stopAtCrossLines: ductStopAtCrossLines,
          })
        : null;

    const allowCrosshairCenterline =
      activeTool === 'DUCT' ? true : geometrySnapEnabled;

    const centerlineHit =
      allowCrosshairCenterline &&
      !isLayerPickerActive &&
      !isAiTapMode &&
      !isAiTraceMode &&
      !(activeTool === 'DUCT' && ductDrawMode === 'AUTO' && giantDuctHit) &&
      (draftPoints.length === 0 || activeTool === 'DUCT') &&
      ((activeTool === 'DISTANCE' && measureSubMode === 'AUTO') ||
        activeTool === 'DUCT' ||
        activeTool === 'SCALE')
        ? (snap?.centerlineResult ??
          resolveSnapToGeometryCenterline(pool, crosshairNorm, {
            aspectRatio: aspect,
            hiddenLayerIndices,
            spatialIndex: poolSpatial,
            sourceCanvas: renderedPage.canvas,
            maxSearchIso:
              ductPolicy?.centerlineMaxSearchIso ??
              Math.min(0.02, (isCoarsePointer ? 28 : 20) / Math.max(1, pageH)),
            disableBoundaryTrim: !ductStopAtCrossLines,
          }))
        : null;

    const ductSmartGuide =
      activeTool === 'DUCT' &&
      ductDrawMode === 'P2P' &&
      !isLayerPickerActive &&
      !isAiTapMode &&
      !isAiTraceMode &&
      pool.length > 0
        ? resolveDuctSmartGuide({
            cursorNorm: crosshairNorm,
            anchor: draftPoints.length > 0 ? draftPoints[draftPoints.length - 1] : null,
            allSegments: pool,
            aspectRatio: aspect,
            calibration: currentCalibration,
            hiddenLayerIndices,
            spatialIndex: poolSpatial,
            sourceCanvas: renderedPage.canvas,
            maxSearchIso: ductPolicy?.centerlineMaxSearchIso ?? 0.014,
            stopSnapRadiusIso: Math.min(0.014, (isCoarsePointer ? 18 : 12) / Math.max(1, pageH)),
            stopAtCrossLines: ductStopAtCrossLines,
          })
        : null;

    const allowCrosshairAutoLine =
      hoverMeasureEnabled ||
      (activeTool === 'DISTANCE' && measureSubMode === 'AUTO' && chainMode) ||
      activeTool === 'SCALE';
    const baseSegHit =
      allowCrosshairAutoLine && pool.length > 0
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
      baseSegHit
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
      measureSubMode === 'AUTO' &&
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

    const radialHit =
      !isLayerPickerActive &&
      !isAiTapMode &&
      !isAiTraceMode &&
      draftPoints.length === 0 &&
      activeTool === 'DISTANCE' &&
      measureSubMode === 'ARC' &&
      arcBuildMethod === 'AUTO_2PT' &&
      (renderedPage.curvePrimitives?.length ?? 0) > 0
        ? findNearestRadialPrimitive(crosshairNorm, renderedPage.curvePrimitives, {
            aspectRatio: aspect,
            hiddenLayerIndices,
            pageWidthScreenPx: pageW,
            pageHeightScreenPx: pageH,
            snapTolerancePx: isCoarsePointer ? 24 : 16,
          })
        : null;

    const resolvedCrosshairPt = bridgeElbow
      ? bridgeElbow.solution.apex
      : terminalSnapHit
        ? terminalSnapHit.point
        : arcElbowHit
          ? arcElbowHit.snapPoint
          : snappedMiterElbow
            ? snappedMiterElbow.snapPoint
            : radialHit
              ? radialHit.snapPoint
              : point;
    const enrichedSnap: SnapResult | null = bridgeElbow
      ? {
          point: bridgeElbow.solution.apex,
          kind: 'VERTEX',
          snappedArcSamples: bridgeElbow.solution.arcSamples,
          snappedArcSweepDeg: bridgeElbow.solution.sweepDeg,
        }
      : terminalSnapHit
        ? { point: terminalSnapHit.point, kind: 'VERTEX' }
        : arcElbowHit
          ? {
              point: arcElbowHit.snapPoint,
              kind: snap?.kind ?? 'EDGE',
              snappedSegment: snap?.snappedSegment,
              centerlineResult: snap?.centerlineResult,
              stopBoundary: snap?.stopBoundary,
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
            : radialHit
              ? {
                  point: radialHit.snapPoint,
                  kind: 'EDGE',
                }
              : snap;

    return {
      point: resolvedCrosshairPt,
      snap: enrichedSnap,
      segmentHit,
      shapeHit,
      radialHit,
      giantDuctHit,
      centerlineHit,
      arcElbowHit,
      bridgeElbow,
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
    elbowSubMode,
    measureSubMode,
    arcBuildMethod,
    ductStopAtCrossLines,
    zoom,
    isCoarsePointer,
    activeTool,
    ductDrawMode,
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.elbowRadiusMode,
    ductDraftMeta.defaultElbowRadiusMm,
    hoverMeasureEnabled,
    dwgLayers,
    project.layerRoles,
    hiddenLayerIndices,
    currentCalibration,
    currentPageMeasurements,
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
        const aspect = renderedPage.width / Math.max(1, renderedPage.height);
        if (measureSubMode === 'ARC') {
          if (arcBuildMethod === 'THREE_PT') {
            if (draftPoints.length === 0) {
              setDraftPoints([pt]);
              setPendingArcApex(null);
              setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
            } else if (draftPoints.length === 1) {
              setDraftPoints((prev) => [prev[0], pt]);
              setFocusedVertex({ scope: 'DRAFT', vertexIndex: 1 });
            } else {
              const payload = buildThreePointArcMeasurementPayload(
                draftPoints[0],
                draftPoints[1],
                pt,
                aspect
              );
              commitCurveMeasurement(payload);
            }
            return;
          }

          if (draftPoints.length === 0) {
            setDraftPoints([pt]);
            setPendingArcApex(null);
            setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
          } else {
            const dxIso = (pt.x - draftPoints[0].x) * aspect;
            const dyIso = pt.y - draftPoints[0].y;
            if (Math.hypot(dxIso, dyIso) < 2e-5) {
              return;
            }
            const payload = buildSmartTwoPointArcPayload(draftPoints[0], pt, {
              aspectRatio: aspect,
              mode: arcBuildMethod,
              side: arcBulgeSide,
              curvePrimitives: renderedPage.curvePrimitives,
              vectorSegments: renderedPage.vectorSegments,
              hiddenLayerIndices,
            });
            commitCurveMeasurement(payload);
          }
          return;
        }

        if (draftPoints.length === 0) {
          setDraftPoints([pt]);
          setPendingArcApex(null);
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
        } else if (measurementSegmentMode === 'ARC') {
          if (!pendingArcApex) {
            setPendingArcApex(pt);
            return;
          }
          const nextIdx = draftPoints.length;
          const resolvedApex = pendingArcApex;
          setDraftSegmentCurves((prev) => [
            ...prev.filter((c) => c.segmentIndex !== draftPoints.length - 1),
            { segmentIndex: draftPoints.length - 1, kind: 'ELBOW_ARC', apex: resolvedApex },
          ]);
          setDraftPoints((prev) => [...prev, pt]);
          setPendingArcApex(null);
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: nextIdx });
        } else if (draftPoints.length >= 2 || draftSegmentCurves.length > 0) {
          const nextIdx = draftPoints.length;
          setDraftPoints((prev) => [...prev, pt]);
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: nextIdx });
        } else {
          const allPts = [...draftPoints, pt];
          commitPolylineDistance(
            allPts,
            '',
            undefined,
            undefined,
            draftSegmentCurves.length > 0 ? draftSegmentCurves : undefined
          );
          setDraftSegmentCurves([]);
          setPendingArcApex(null);
          setDraftPoints([]);
          setFocusedVertex(null);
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
        if (draftPoints.length >= 3 && !pendingArcApex) {
          const first = draftPoints[0];
          const distPx = Math.hypot(
            (pt.x - first.x) * pageScreenW,
            (pt.y - first.y) * pageScreenH
          );
          if (distPx <= 16) {
            commitArea(
              draftPoints,
              '',
              draftSegmentCurves.length > 0
                ? {
                    system: 'SUPPLY',
                    shape: 'RECTANGULAR',
                    events: [],
                    segmentCurves: draftSegmentCurves,
                  }
                : undefined
            );
            setDraftSegmentCurves([]);
            setPendingArcApex(null);
            setFocusedVertex(null);
            return;
          }
        }
        if (measurementSegmentMode === 'ARC' && draftPoints.length > 0) {
          if (!pendingArcApex) {
            setPendingArcApex(pt);
            return;
          }
          const nextIdx = draftPoints.length;
          const resolvedApex = pendingArcApex;
          setDraftSegmentCurves((prev) => [
            ...prev.filter((c) => c.segmentIndex !== draftPoints.length - 1),
            { segmentIndex: draftPoints.length - 1, kind: 'ELBOW_ARC', apex: resolvedApex },
          ]);
          setDraftPoints((prev) => [...prev, pt]);
          setPendingArcApex(null);
          setFocusedVertex({ scope: 'DRAFT', vertexIndex: nextIdx });
          return;
        }
        const nextIdx = draftPoints.length;
        setDraftPoints((prev) => [...prev, pt]);
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: nextIdx });
        return;
      }

      if (activeTool === 'DUCT') {
        const allowElbowAutoSnap = !(
          ductPlacementMode === 'ELBOW_ARC' && elbowSubMode === 'THREE_PT'
        );
        if (ductDrawMode === 'P2P' && allowElbowAutoSnap && !pendingArcApex) {
          if (ductPlacementMode === 'ELBOW_ARC' && draftPoints.length <= 1) {
            const effW = getEffectiveElbowWidthMm({
              shape: ductDraftMeta.shape,
              widthMm: Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined,
              diameterMm:
                Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined,
            });
            const lockedClR = (() => {
              const rInput = Number(ductDraftMeta.defaultElbowRadiusMm);
              if (!Number.isFinite(rInput) || rInput <= 0) return undefined;
              return ductDraftMeta.elbowRadiusMode === 'HEEL'
                ? heelToCenterlineRadiusMm(rInput, effW)
                : Math.round(rInput);
            })();
            const bridgeHit = findTwoPointDuctElbowBridge(pt, currentPageMeasurements, {
              aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
              calibration: currentCalibration,
              ductWidthMm: effW,
              lockedCenterlineRadiusMm: lockedClR,
              maxCursorDistIso: Math.max(
                0.036,
                (isCoarsePointer ? 44 : 32) / Math.max(1, pageScreenH)
              ),
              anchorStartPoint: draftPoints.length === 1 ? draftPoints[0] : null,
            });
            if (bridgeHit) {
              commitTwoPointDuctElbowBridge(bridgeHit);
              return;
            }
          }
          if (
            draftPoints.length === 0 ||
            (ductPlacementMode === 'ELBOW_ARC' && draftPoints.length === 1)
          ) {
            const termHit = findDuctRunTerminalSnap(pt, currentPageMeasurements, {
              pageWidthScreenPx: pageScreenW,
              pageHeightScreenPx: pageScreenH,
              tolerancePx: isCoarsePointer ? 28 : 22,
              ...(draftPoints.length === 1
                ? { excludePointIso: { point: draftPoints[0], minDistIso: 0.005 } }
                : {}),
            });
            if (termHit) {
              if (draftPoints.length === 0) {
                startContinuationFromDuctTerminal(termHit);
              } else {
                placeDuctPointWithMode(termHit.point, null);
              }
              return;
            }
          }
        }
        if (
          ductPlacementMode === 'ELBOW_ARC' &&
          allowElbowAutoSnap &&
          !pendingArcApex &&
          (draftPoints.length === 0 || Boolean(hoveredCadArc)) &&
          tryPickCadArcAtPoint(pt, { pageScreenW, pageScreenH })
        ) {
          return;
        }
        placeDuctPointWithMode(
          pt,
          allowElbowAutoSnap ? (opts?.arcHit ?? null) : null,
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
      ductDrawMode,
      ductPlacementMode,
      elbowSubMode,
      measureSubMode,
      arcBuildMethod,
      arcBulgeSide,
      hiddenLayerIndices,
      measurementSegmentMode,
      pendingArcApex,
      draftSegmentCurves,
      hoveredCadArc,
      tryPickCadArcAtPoint,
      draftPoints,
      currentPageMeasurements,
      currentCalibration,
      ductDraftMeta.shape,
      ductDraftMeta.widthMm,
      ductDraftMeta.diameterMm,
      ductDraftMeta.elbowRadiusMode,
      ductDraftMeta.defaultElbowRadiusMm,
      isCoarsePointer,
      commitTwoPointDuctElbowBridge,
      startContinuationFromDuctTerminal,
      commitCurveMeasurement,
      commitPolylineDistance,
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

    if (
      activeTool === 'DISTANCE' &&
      measureSubMode === 'ARC' &&
      arcBuildMethod === 'AUTO_2PT' &&
      draftPoints.length === 0
    ) {
      const rHit = isDesktopMouseAiming
        ? hoveredRadialPrimitive
        : crosshairResolved.radialHit;
      if (rHit) {
        commitCurveMeasurement(
          buildCadRadialMeasurementPayload(rHit, getLayerLabel(rHit.layerIndex))
        );
        showToast(t.measureArcCapturedNotice);
        return;
      }
    }

    const cl = isDesktopMouseAiming ? hoveredCenterline : crosshairResolved.centerlineHit;
    if (
      geometrySnapEnabled &&
      draftPoints.length === 0 &&
      cl &&
      ((activeTool === 'DISTANCE' && measureSubMode === 'AUTO') ||
        (activeTool === 'DUCT' && ductDrawMode === 'AUTO'))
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

    commitToolPointAt(pt, {
      arcHit: isDesktopMouseAiming ? (hoveredCadArc?.hit ?? null) : (crosshairResolved.arcElbowHit ?? null),
      centerlineWidthIso: cl?.widthNormIso ?? snapInfo?.centerlineResult?.widthNormIso,
      stopBoundary: isDesktopMouseAiming
        ? (hoveredDuctGuide?.upcomingStop ?? snapInfo?.stopBoundary ?? null)
        : (crosshairResolved.snap?.stopBoundary ?? null),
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
    commitCurveMeasurement,
    commitPolylineDistance,
    commitTracedGiantDuct,
    commitToolPointAt,
    measureSubMode,
    arcBuildMethod,
    hoveredRadialPrimitive,
    ductLeaderPickTarget,
    shiftHeld,
    handleClearanceActionAt,
  ]);

  const activeClearanceProbe = useMemo<ClearanceProbeResult | null>(() => {
    if (activeTool !== 'CLEARANCE' || !renderedPage || isPanningGesture) return null;
    if (touchAimState?.norm) {
      return runClearanceProbeAt(touchAimState.norm);
    }
    if (!isDesktopMouseAiming && isCrosshairActive && crosshairNorm) {
      return runClearanceProbeAt(crosshairNorm);
    }
    return liveClearanceProbe;
  }, [
    activeTool,
    renderedPage,
    isPanningGesture,
    touchAimState,
    isDesktopMouseAiming,
    isCrosshairActive,
    crosshairNorm,
    liveClearanceProbe,
    runClearanceProbeAt,
  ]);

  const activeDuctSmartGuide = useMemo(
    () =>
      activeTool === 'DUCT' && ductDrawMode === 'P2P'
        ? (hoveredDuctGuide ?? crosshairResolved.ductSmartGuide ?? null)
        : null,
    [activeTool, ductDrawMode, hoveredDuctGuide, crosshairResolved.ductSmartGuide]
  );

  const getStopBoundaryBadgeLabel = useCallback(
    (guide: DuctSmartCursorGuide | null): string | null => {
      const stop = guide?.upcomingStop;
      if (!stop) return null;
      if (stop.kind === 'OFFSET_STEP') {
        const shiftMm = guide?.offsetJogPreview?.shiftMm;
        return shiftMm ? `${t.ductOffsetStopBadge} ${shiftMm}mm` : t.ductOffsetStopBadge;
      }
      if (stop.kind === 'END_CAP') return t.ductEndCapStopBadge;
      if (stop.kind === 'DAMPER_OR_SEAM') return t.ductDamperStopBadge;
      if (stop.kind === 'CROSS_WALL') return t.ductCrossWallStopBadge;
      return t.ductStopLineBadge;
    },
    [t]
  );

  const activeUpcomingStopLabel = useMemo(
    () => getStopBoundaryBadgeLabel(activeDuctSmartGuide),
    [activeDuctSmartGuide, getStopBoundaryBadgeLabel]
  );

  const handleSnapDuctToStopLine = useCallback(() => {
    if (!renderedPage || activeTool !== 'DUCT' || ductDrawMode !== 'P2P') return;
    const guide = activeDuctSmartGuide;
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
  }, [
    renderedPage,
    activeTool,
    ductDrawMode,
    activeDuctSmartGuide,
    draftPoints.length,
    ductDraftMeta.widthMm,
    ductDraftMeta.sizeTagSource,
    currentCalibration,
    applyDuctLineInfoToDraft,
    placeDuctPointWithMode,
  ]);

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
    if (pendingArcApex) {
      setPendingArcApex(null);
      return;
    }
    if (draftPoints.length > 0) {
      const nextLen = draftPoints.length - 1;
      setDraftPoints((prev) => prev.slice(0, -1));
      setDraftSegmentCurves((prev) =>
        prev.filter((c) => c.segmentIndex < Math.max(0, nextLen - 1))
      );
      return;
    }
    if (pendingQuickScale) {
      setPendingQuickScale(null);
      return;
    }
    handleUndo();
  }, [pendingArcApex, draftPoints.length, pendingQuickScale, handleUndo]);

  const handleQuickDockDeleteOrCancel = useCallback(() => {
    if (draftPoints.length > 0 || pendingArcApex) {
      setDraftPoints([]);
      setDraftSegmentCurves([]);
      setPendingArcApex(null);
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
    pendingArcApex,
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
        setLiveClearanceProbe(null);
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
          setHoveredRadialPrimitive(null);
          resetDuctDraftState();
        } else if (k === 's') {
          setActiveTool('SCALE');
          setPendingQuickScale(null);
          setHoveredRadialPrimitive(null);
          resetDuctDraftState();
        } else if (k === 'd') {
          setActiveTool('DISTANCE');
          setPendingQuickScale(null);
          setHoveredRadialPrimitive(null);
          resetDuctDraftState();
        } else if (k === 'k') {
          setActiveTool('CLEARANCE');
          setPendingQuickScale(null);
          setHoveredRadialPrimitive(null);
          resetDuctDraftState();
          setLockedClearanceSource(null);
          setLiveClearanceProbe(null);
        } else if (k === 'g') {
          setActiveTool('DUCT');
          setPendingQuickScale(null);
          setHoveredRadialPrimitive(null);
          resetDuctDraftState();
        } else if (k === 'a') {
          setActiveTool('ANGLE');
          setPendingQuickScale(null);
          setHoveredRadialPrimitive(null);
          resetDuctDraftState();
        } else if (k === 'r') {
          setActiveTool('AREA');
          setPendingQuickScale(null);
          setHoveredRadialPrimitive(null);
          resetDuctDraftState();
        } else if (k === 'n') {
          setActiveTool('NOTE');
          setPendingQuickScale(null);
          setHoveredRadialPrimitive(null);
          resetDuctDraftState();
        } else if (k === 'm') {
          onUpdatePreferences({ snapEnabled: !snapEnabled });
        } else if (k === 'o') {
          onUpdatePreferences({ orthoEnabled: !orthoEnabled });
        } else if (k === 'c') {
          onUpdatePreferences({ chainMode: !chainMode });
        } else if (k === 'j') {
          onUpdatePreferences({ geometrySnapEnabled: !geometrySnapEnabled });
        } else if (k === 'f') {
          if (
            activeTool === 'DISTANCE' &&
            measureSubMode === 'ARC' &&
            arcBuildMethod !== 'THREE_PT' &&
            draftPoints.length === 1
          ) {
            setArcBulgeSide((s) => (s === 1 ? -1 : 1));
          } else if (selectedMeasurement?.type === 'CURVE') {
            handleTransformCurveMeasurement(selectedMeasurement.id, 'FLIP');
          }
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
    measureSubMode,
    arcBuildMethod,
    handleTransformCurveMeasurement,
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

  // Wheel Zoom, Presets & Accessible Button Zoom (up to 48x sharp PDF/DWG ROI)
  const zoomBy = useCallback(
    (factor: number) => {
      if (!viewportRef.current) return;
      const cx = viewportRef.current.clientWidth / 2;
      const cy = viewportRef.current.clientHeight / 2;
      const cur = liveTransformRef.current;
      const nextZoom = Math.max(minZoomScale, Math.min(maxZoomScale, cur.zoom * factor));
      const ratio = nextZoom / cur.zoom;
      commitViewportTransform(
        nextZoom,
        cx - (cx - cur.panX) * ratio,
        cy - (cy - cur.panY) * ratio,
        false
      );
    },
    [minZoomScale, maxZoomScale, commitViewportTransform]
  );

  const setZoomPreset = useCallback(
    (fitMultiplier: number) => {
      if (!viewportRef.current) return;
      const cx = viewportRef.current.clientWidth / 2;
      const cy = viewportRef.current.clientHeight / 2;
      const cur = liveTransformRef.current;
      const nextZoom = Math.max(minZoomScale, Math.min(maxZoomScale, fitScale * fitMultiplier));
      const ratio = nextZoom / cur.zoom;
      commitViewportTransform(
        nextZoom,
        cx - (cx - cur.panX) * ratio,
        cy - (cy - cur.panY) * ratio,
        false
      );
      setIsZoomPresetsOpen(false);
    },
    [fitScale, minZoomScale, maxZoomScale, commitViewportTransform]
  );

  const handlePanToNormalized = useCallback(
    (nx: number, ny: number) => {
      if (!renderedPage || !viewportRef.current) return;
      const vw = viewportRef.current.clientWidth;
      const vh = viewportRef.current.clientHeight;
      const curZoom = liveTransformRef.current.zoom;
      commitViewportTransform(
        curZoom,
        vw / 2 - nx * renderedPage.width * curZoom,
        vh / 2 - ny * renderedPage.height * curZoom,
        false
      );
    },
    [renderedPage, commitViewportTransform]
  );

  const minZoomRef = useRef(minZoomScale);
  minZoomRef.current = minZoomScale;
  const maxZoomRef = useRef(maxZoomScale);
  maxZoomRef.current = maxZoomScale;

  useEffect(() => {
    const el = viewportRef.current;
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

      const cur = liveTransformRef.current;
      const factor = Math.max(0.75, Math.min(1.35, Math.exp(-e.deltaY * 0.0018)));
      const nextZoom = Math.max(minZoomRef.current, Math.min(maxZoomRef.current, cur.zoom * factor));
      const scaleRatio = nextZoom / cur.zoom;

      isGesturingFastRef.current = true;
      setIsGesturingFast(true);
      if (wheelIdleTimerRef.current !== null) {
        clearTimeout(wheelIdleTimerRef.current);
      }
      wheelIdleTimerRef.current = setTimeout(() => {
        wheelIdleTimerRef.current = null;
        isGesturingFastRef.current = false;
        setIsGesturingFast(false);
        lastWheelOrPinchAtRef.current = performance.now();
        const settled = liveTransformRef.current;
        commitViewportTransform(settled.zoom, settled.panX, settled.panY, false);
      }, 140);

      commitViewportTransform(
        nextZoom,
        cx - (cx - cur.panX) * scaleRatio,
        cy - (cy - cur.panY) * scaleRatio,
        true
      );
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => el.removeEventListener('wheel', onNativeWheel);
  }, [commitViewportTransform]);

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
          ((activeTool === 'DISTANCE' || activeTool === 'AREA') && measureSubMode === 'AUTO'));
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

      const giantHit =
        !isLayerPickerActive &&
        !isAiTapMode &&
        !isAiTraceMode &&
        activeTool === 'DUCT' &&
        ductDrawMode === 'AUTO' &&
        draftPoints.length === 0 &&
        !pendingQuickScale &&
        fastPool.length > 0
          ? traceGiantDuctLine(fastPool, rawNorm, {
              aspectRatio: aspect,
              hiddenLayerIndices,
              spatialIndex: fastSpatial,
              maxPickDistIso: Math.max(0.012, (isTouchOrPen ? 26 : 18) / Math.max(1, pageScreenH)),
              curvePrimitives: renderedPage.curvePrimitives,
              calibration: currentCalibration,
              preferCenterline: true,
              stopAtCrossLines: ductStopAtCrossLines,
            })
          : null;
      setHoveredGiantDuct(giantHit);

      // Live Smart Symbol hover match + auto-switching duct shape profile when unlocked
      if (activeTool === 'DUCT') {
        if (mergedSmartViewport.symbols.length > 0 && !isLayerPickerActive && !pendingQuickScale) {
          const symTol = Math.max(0.014, (isTouchOrPen ? 26 : 18) / Math.max(1, pageScreenH));
          let closestSym: SmartDetectedHvacSymbol | null = null;
          let closestSymDist = symTol;
          for (const sym of mergedSmartViewport.symbols) {
            const d = Math.hypot((sym.center.x - rawNorm.x) * aspect, sym.center.y - rawNorm.y);
            if (d <= closestSymDist) {
              closestSymDist = d;
              closestSym = sym;
            }
          }
          setHoveredSmartSymbol(closestSym);
        } else {
          setHoveredSmartSymbol(null);
        }

        if (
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
      } else {
        setHoveredSmartSymbol(null);
      }

      const centerlineAllowed =
        (activeTool === 'DUCT' ? true : geometrySnapEnabled) &&
        !isLayerPickerActive &&
        !isAiTapMode &&
        !isAiTraceMode &&
        !(activeTool === 'DUCT' && ductDrawMode === 'AUTO' && giantHit) &&
        (draftPoints.length === 0 || activeTool === 'DUCT') &&
        !pendingQuickScale &&
        ((activeTool === 'DISTANCE' && measureSubMode === 'AUTO') ||
          activeTool === 'DUCT' ||
          activeTool === 'SCALE' ||
          (hoverMeasureEnabled && activeTool === 'PAN'));

      const nextCenterline = centerlineAllowed
        ? (snap?.centerlineResult ??
          resolveSnapToGeometryCenterline(fastPool, rawNorm, {
            aspectRatio: aspect,
            hiddenLayerIndices,
            spatialIndex: fastSpatial,
            sourceCanvas: renderedPage.canvas,
            maxSearchIso:
              ductPolicy?.centerlineMaxSearchIso ??
              Math.min(0.02, (isTouchOrPen ? 28 : 20) / Math.max(1, pageScreenH)),
            disableBoundaryTrim: !ductStopAtCrossLines,
          }))
        : null;
      setHoveredCenterline(nextCenterline);

      const radialAllowed =
        !isLayerPickerActive &&
        !isAiTapMode &&
        !isAiTraceMode &&
        activeTool === 'DISTANCE' &&
        measureSubMode === 'ARC' &&
        arcBuildMethod === 'AUTO_2PT' &&
        draftPoints.length === 0 &&
        !pendingQuickScale &&
        (renderedPage.curvePrimitives?.length ?? 0) > 0;
      const nextRadialHit = radialAllowed
        ? findNearestRadialPrimitive(rawNorm, renderedPage.curvePrimitives, {
            aspectRatio: aspect,
            hiddenLayerIndices,
            pageWidthScreenPx: pageScreenW,
            pageHeightScreenPx: pageScreenH,
            snapTolerancePx: isTouchOrPen ? 24 : 16,
          })
        : null;
      setHoveredRadialPrimitive(nextRadialHit);

      if (
        !isLayerPickerActive &&
        !isAiTapMode &&
        !isAiTraceMode &&
        activeTool === 'DUCT' &&
        ductDrawMode === 'P2P' &&
        !pendingQuickScale &&
        fastPool.length > 0
      ) {
        const nextGuide = resolveDuctSmartGuide({
          cursorNorm: rawNorm,
          anchor,
          allSegments: fastPool,
          aspectRatio: aspect,
          calibration: currentCalibration,
          hiddenLayerIndices,
          spatialIndex: fastSpatial,
          sourceCanvas: renderedPage.canvas,
          maxSearchIso: ductPolicy?.centerlineMaxSearchIso ?? 0.014,
          stopSnapRadiusIso: Math.min(0.014, (isTouchOrPen ? 18 : 12) / Math.max(1, pageScreenH)),
          stopAtCrossLines: ductStopAtCrossLines,
          precomputedCenterline: nextCenterline,
        });
        setHoveredDuctGuide(nextGuide);
      } else {
        setHoveredDuctGuide(null);
      }

      let arcHit: CadArcElbowHit | null = null;
      let miterElbowHit: CadViewportElbowHighlight | null = null;
      let bridgeElbowHit: DuctTwoPointElbowBridgeCandidate | null = null;
      let terminalSnapPt: NormalizedPoint | null = null;
      const elbowEffW = getEffectiveElbowWidthMm({
        shape: ductDraftMeta.shape,
        widthMm: Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined,
        diameterMm:
          Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined,
      });
      const lockedClElbowRadiusMm = (() => {
        const rInput = Number(ductDraftMeta.defaultElbowRadiusMm);
        if (!Number.isFinite(rInput) || rInput <= 0) return undefined;
        return ductDraftMeta.elbowRadiusMode === 'HEEL'
          ? heelToCenterlineRadiusMm(rInput, elbowEffW)
          : Math.round(rInput);
      })();

      const allowElbowAutoSnapHover = !(
        ductPlacementMode === 'ELBOW_ARC' && elbowSubMode === 'THREE_PT'
      );

      if (
        !isLayerPickerActive &&
        !isAiTapMode &&
        !isAiTraceMode &&
        activeTool === 'DUCT' &&
        ductDrawMode === 'P2P' &&
        allowElbowAutoSnapHover &&
        !pendingArcApex &&
        (draftPoints.length === 0 ||
          (ductPlacementMode === 'ELBOW_ARC' && draftPoints.length <= 1))
      ) {
        if (ductPlacementMode === 'ELBOW_ARC' && draftPoints.length <= 1) {
          bridgeElbowHit = findTwoPointDuctElbowBridge(rawNorm, currentPageMeasurements, {
            aspectRatio: aspect,
            calibration: currentCalibration,
            ductWidthMm: elbowEffW,
            lockedCenterlineRadiusMm: lockedClElbowRadiusMm,
            maxCursorDistIso: Math.max(0.036, (isTouchOrPen ? 44 : 32) / Math.max(1, pageScreenH)),
            anchorStartPoint: draftPoints.length === 1 ? draftPoints[0] : null,
          });
        }
        if (!bridgeElbowHit) {
          const termHit = findDuctRunTerminalSnap(rawNorm, currentPageMeasurements, {
            pageWidthScreenPx: pageScreenW,
            pageHeightScreenPx: pageScreenH,
            tolerancePx: isTouchOrPen ? 28 : 22,
            ...(draftPoints.length === 1
              ? { excludePointIso: { point: draftPoints[0], minDistIso: 0.005 } }
              : {}),
          });
          if (termHit) {
            terminalSnapPt = termHit.point;
          }
        }
      }
      setHoveredBridgeElbow(bridgeElbowHit);

      if (bridgeElbowHit) {
        setHoverNorm(bridgeElbowHit.solution.apex);
        setSnapInfo({
          point: bridgeElbowHit.solution.apex,
          kind: 'VERTEX',
          snappedArcSamples: bridgeElbowHit.solution.arcSamples,
          snappedArcSweepDeg: bridgeElbowHit.solution.sweepDeg,
        });
        setHoveredCadArc(null);
        setHoveredCadElbow(null);
      } else if (terminalSnapPt) {
        setHoverNorm(terminalSnapPt);
        setSnapInfo({
          point: terminalSnapPt,
          kind: 'VERTEX',
        });
        setHoveredCadArc(null);
        setHoveredCadElbow(null);
      } else if (
        !isLayerPickerActive &&
        !isAiTapMode &&
        !isAiTraceMode &&
        activeTool === 'DUCT' &&
        ductDrawMode === 'P2P' &&
        allowElbowAutoSnapHover &&
        (ductSnapMode !== 'FREE' || ductPlacementMode === 'ELBOW_ARC')
      ) {
        const elbowConfCtx = {
          layers: dwgLayers,
          layerRoles: project.layerRoles,
          calibration: currentCalibration,
        };
        const elbowHoverSearchIso = Math.max(
          ductPolicy?.arcMaxDistIso ?? 0.016,
          Math.min(0.028, (isTouchOrPen ? 28 : 18) / Math.max(1, pageScreenH))
        );
        const rawVpElbow =
          viewportCadElbows.length > 0
            ? findNearestCadElbowFromHighlights(
                rawNorm,
                viewportCadElbows,
                aspect,
                elbowHoverSearchIso
              )
            : null;
        const vpElbow =
          rawVpElbow &&
          ((rawVpElbow.kind === 'ARC' &&
            isConfidentCadArcElbowHit(rawVpElbow.arcHit, elbowConfCtx)) ||
            (rawVpElbow.kind === 'MITER' &&
              isConfidentCadMiterElbowHit(rawVpElbow, elbowConfCtx)))
            ? rawVpElbow
            : null;
        const canHighlightOrSnap =
          Boolean(ductPolicy?.allowArcElbowSnap) ||
          ductPlacementMode === 'ELBOW_ARC' ||
          (ductPlacementMode === 'STRAIGHT' && Boolean(vpElbow));

        if (vpElbow && canHighlightOrSnap) {
          const elbowLabel =
            vpElbow.kind === 'ARC'
              ? (() => {
                  const rPrimary =
                    ductDraftMeta.elbowRadiusMode === 'HEEL' && vpElbow.heelRadiusMm
                      ? `RH${vpElbow.heelRadiusMm}`
                      : vpElbow.radiusMm && vpElbow.radiusMm > 0
                        ? `R${vpElbow.radiusMm}`
                        : '';
                  const rSecondary =
                    ductDraftMeta.elbowRadiusMode === 'HEEL'
                      ? vpElbow.radiusMm && vpElbow.radiusMm !== vpElbow.heelRadiusMm
                        ? `R${vpElbow.radiusMm}`
                        : ''
                      : vpElbow.heelRadiusMm && vpElbow.heelRadiusMm !== vpElbow.radiusMm
                        ? `RH${vpElbow.heelRadiusMm}`
                        : '';
                  const totalArcMm =
                    ductDraftMeta.elbowRadiusMode === 'HEEL' && vpElbow.heelArcLengthMm
                      ? vpElbow.heelArcLengthMm
                      : vpElbow.arcLengthMm;
                  const lenTag = totalArcMm ? `L=${totalArcMm}mm` : '';
                  return [
                    vpElbow.throatRadiusMm ? `T${vpElbow.throatRadiusMm}` : '',
                    `${Math.round(vpElbow.sweepDeg)}°`,
                    rPrimary,
                    rSecondary,
                    lenTag,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                })()
              : [
                  `${Math.round(vpElbow.sweepDeg)}°`,
                  vpElbow.inferredWidthMm ? `W${vpElbow.inferredWidthMm}` : '',
                  vpElbow.heelSamples ? 'HEEL' : '',
                ]
                  .filter(Boolean)
                  .join(' · ');
          setHoveredCadElbow({ hit: vpElbow, label: elbowLabel });
          if (
            vpElbow.kind === 'ARC' &&
            vpElbow.arcHit &&
            (Boolean(ductPolicy?.allowArcElbowSnap) || ductPlacementMode === 'ELBOW_ARC')
          ) {
            arcHit = vpElbow.arcHit;
            setHoveredCadArc({ hit: vpElbow.arcHit, label: elbowLabel });
          } else {
            setHoveredCadArc(null);
            if (ductSnapMode === 'CAD' || ductPlacementMode === 'ELBOW_ARC') {
              miterElbowHit = vpElbow;
            }
          }
        } else if (
          (Boolean(ductPolicy?.allowArcElbowSnap) || ductPlacementMode === 'ELBOW_ARC') &&
          ((renderedPage.curvePrimitives?.length ?? 0) > 0 || fastPool.length >= 4)
        ) {
          const rawArcHit = findNearestCadArcElbow(rawNorm, renderedPage.curvePrimitives, {
            aspectRatio: aspect,
            calibration: currentCalibration,
            layers: dwgLayers,
            layerRoles: project.layerRoles,
            hiddenLayerIndices,
            maxDistIso: ductPolicy?.arcMaxDistIso ?? Math.min(0.016, 14 / Math.max(1, pageScreenH)),
            ductWidthMm: elbowEffW,
            radiusRef: ductDraftMeta.elbowRadiusMode,
            vectorSegments: fastPool,
            vectorShapes: renderedPage.vectorShapes,
            fallbackElbows: viewportCadElbows,
            candidateFilter: (cand) => isConfidentCadArcElbowHit(cand, elbowConfCtx),
          });
          arcHit = isConfidentCadArcElbowHit(rawArcHit, elbowConfCtx) ? rawArcHit : null;
          if (arcHit) {
            const rPrimary =
              ductDraftMeta.elbowRadiusMode === 'HEEL' && arcHit.heelRadiusMm
                ? `RH${arcHit.heelRadiusMm}`
                : arcHit.radiusMm && arcHit.radiusMm > 0
                  ? `R${arcHit.radiusMm}`
                  : '';
            const rSecondary =
              ductDraftMeta.elbowRadiusMode === 'HEEL'
                ? arcHit.radiusMm && arcHit.radiusMm !== arcHit.heelRadiusMm
                  ? `R${arcHit.radiusMm}`
                  : ''
                : arcHit.heelRadiusMm && arcHit.heelRadiusMm !== arcHit.radiusMm
                  ? `RH${arcHit.heelRadiusMm}`
                  : '';
            const totalArcMm =
              ductDraftMeta.elbowRadiusMode === 'HEEL' && arcHit.heelArcLengthMm
                ? arcHit.heelArcLengthMm
                : arcHit.arcLengthMm;
            const lenTag = totalArcMm ? `L=${totalArcMm}mm` : '';
            const arcLabel = [
              arcHit.throatRadiusMm ? `T${arcHit.throatRadiusMm}` : '',
              `${Math.round(arcHit.sweepDeg)}°`,
              rPrimary,
              rSecondary,
              lenTag,
            ]
              .filter(Boolean)
              .join(' · ');
            setHoveredCadArc({ hit: arcHit, label: arcLabel });
            setHoveredCadElbow({
              hit: {
                id: 'cad-arc-live',
                kind: 'ARC',
                sweepDeg: arcHit.sweepDeg,
                snapPoint: arcHit.snapPoint,
                startPoint: arcHit.startPoint,
                endPoint: arcHit.endPoint,
                arcSamples: arcHit.arcSamples,
                heelSamples: arcHit.heelSamples,
                throatSamples: arcHit.throatSamples,
                centerPoint: arcHit.centerPoint,
                radiusIso: arcHit.radiusIso,
                radiusMm: arcHit.radiusMm,
                heelRadiusMm: arcHit.heelRadiusMm,
                throatRadiusMm: arcHit.throatRadiusMm,
                inferredWidthIso: arcHit.inferredWidthIso,
                inferredWidthMm: arcHit.inferredWidthMm,
                arcLengthMm: arcHit.arcLengthMm,
                heelArcLengthMm: arcHit.heelArcLengthMm,
                arcHit,
              },
              label: arcLabel,
            });
          } else {
            setHoveredCadArc(null);
            setHoveredCadElbow(null);
          }
        } else {
          setHoveredCadArc(null);
          setHoveredCadElbow(null);
        }
      } else {
        setHoveredCadArc(null);
        setHoveredCadElbow(null);
      }

      if (
        (hoverMeasureEnabled ||
          (activeTool === 'DISTANCE' && measureSubMode === 'AUTO' && chainMode) ||
          activeTool === 'SCALE') &&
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

      if (
        activeTool === 'CLEARANCE' &&
        !isLayerPickerActive &&
        !isAiTapMode &&
        !isAiTraceMode &&
        !pendingQuickScale
      ) {
        setLiveClearanceProbe(runClearanceProbeAt(rawNorm));
      } else if (activeTool !== 'CLEARANCE') {
        setLiveClearanceProbe(null);
      }

      const resolvedPoint = bridgeElbowHit
        ? bridgeElbowHit.solution.apex
        : terminalSnapPt
          ? terminalSnapPt
          : arcHit
            ? arcHit.snapPoint
            : miterElbowHit
              ? miterElbowHit.snapPoint
              : nextRadialHit
                ? nextRadialHit.snapPoint
                : smartPt;
      const resolvedSnap: SnapResult | null = bridgeElbowHit
        ? {
            point: bridgeElbowHit.solution.apex,
            kind: 'VERTEX',
            snappedArcSamples: bridgeElbowHit.solution.arcSamples,
            snappedArcSweepDeg: bridgeElbowHit.solution.sweepDeg,
          }
        : terminalSnapPt
          ? {
              point: terminalSnapPt,
              kind: 'VERTEX',
            }
          : arcHit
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
      pendingArcApex,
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
      elbowSubMode,
      measureSubMode,
      arcBuildMethod,
      chainMode,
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
      ductDraftMeta.defaultElbowRadiusMm,
      isDraggingAnyHandle,
      currentPageMeasurements,
      mergedSmartViewport.symbols,
      ductShapeManuallyLocked,
      editingDuctMeasurement,
      runClearanceProbeAt,
      dwgLayers,
      project.layerRoles,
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
    if (
      canEditHandles &&
      rawNorm &&
      !(activeTool === 'DUCT' && ductPlacementMode === 'ELBOW_ARC' && !editingDuctMeasurement)
    ) {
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
        setHoveredBridgeElbow(null);
        setLiveClearanceProbe(null);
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
        const pIdx = target.pointIndex;
        setCalibrations((prev) => {
          const cal = prev[currentPageIndex];
          if (!cal) return prev;
          const updated: PageCalibration = {
            ...cal,
            p1: pIdx === 0 ? snappedPt : cal.p1,
            p2: pIdx === 1 ? snappedPt : cal.p2,
            updatedAt: Date.now(),
            cadAutoApplied: false,
          };
          if (applyScaleToAllPages && project.pageCount > 1) {
            const next = { ...prev };
            for (let i = 0; i < project.pageCount; i++) {
              next[i] = { ...updated, id: `${project.id}:${i}`, pageIndex: i };
            }
            return next;
          }
          return { ...prev, [currentPageIndex]: updated };
        });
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
      if (
        !dragInfo.moved &&
        dragInfo.target.kind === 'MEASUREMENT_HANDLE' &&
        activeTool === 'DUCT' &&
        ductDrawMode === 'P2P' &&
        !pendingArcApex &&
        !editingDuctMeasurement &&
        !isLayerPickerActive &&
        !isAiTapMode &&
        !isAiTraceMode &&
        renderedPage &&
        dragInfo.target.itemId
      ) {
        const targetItemId = dragInfo.target.itemId;
        const pIdx = dragInfo.target.pointIndex;
        const clickedItem = currentPageMeasurements.find(
          (item) => item.id === targetItemId
        );
        const isTerminalVertex =
          Boolean(clickedItem) &&
          clickedItem!.points.length >= 2 &&
          (pIdx === 0 || pIdx === clickedItem!.points.length - 1);
        if (clickedItem && isTerminalVertex) {
          const aspect = renderedPage.width / Math.max(1, renderedPage.height);
          const pageScreenH = renderedPage.height * zoom;
          const isTouchOrPen = e.pointerType === 'touch' || e.pointerType === 'pen';
          const matchedEnd = pIdx === 0 ? 'START' : 'END';
          const terminals = collectDuctRunTerminals([clickedItem], aspect);
          const matchedTerm = terminals.find((tr) => tr.end === matchedEnd) ?? null;
          if (matchedTerm) {
            if (
              ductPlacementMode === 'ELBOW_ARC' &&
              elbowSubMode !== 'THREE_PT' &&
              draftPoints.length <= 1
            ) {
              const effW = getEffectiveElbowWidthMm({
                shape: ductDraftMeta.shape,
                widthMm:
                  Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined,
                diameterMm:
                  Number(ductDraftMeta.diameterMm) > 0
                    ? Number(ductDraftMeta.diameterMm)
                    : undefined,
              });
              const rInput = Number(ductDraftMeta.defaultElbowRadiusMm);
              const lockedClR =
                Number.isFinite(rInput) && rInput > 0
                  ? ductDraftMeta.elbowRadiusMode === 'HEEL'
                    ? heelToCenterlineRadiusMm(rInput, effW)
                    : Math.round(rInput)
                  : undefined;
              const bridgeHit = findTwoPointDuctElbowBridge(
                matchedTerm.point,
                currentPageMeasurements,
                {
                  aspectRatio: aspect,
                  calibration: currentCalibration,
                  ductWidthMm: effW,
                  lockedCenterlineRadiusMm: lockedClR,
                  maxCursorDistIso: Math.max(
                    0.036,
                    (isTouchOrPen ? 44 : 32) / Math.max(1, pageScreenH)
                  ),
                  anchorStartPoint: draftPoints.length === 1 ? draftPoints[0] : null,
                }
              );
              if (bridgeHit) {
                commitTwoPointDuctElbowBridge(bridgeHit);
                return;
              }
            }
            if (draftPoints.length === 0) {
              startContinuationFromDuctTerminal(matchedTerm);
              return;
            }
            if (draftPoints.length >= 1) {
              const prevPt = draftPoints[draftPoints.length - 1];
              const dIso = isotropicDistance(matchedTerm.point, prevPt, aspect);
              if (dIso >= 0.004) {
                placeDuctPointWithMode(matchedTerm.point, null);
                return;
              }
            }
          }
        }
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
          commitPolylineDistance(cl.centerline, itemLabel, TOOL_COLORS.DUCT);
          showToast(
            t.ductCenterlineCapturedNotice(layerLabel || t.toolDuct, widthText),
            cl.layerIndex !== undefined
              ? { label: t.toastAllOnLayerBtn, layerIndex: cl.layerIndex }
              : null
          );
          return;
        }
      }
      commitToolPointAt(aimed.snap?.point ?? aimed.norm, {
        arcHit: hoveredCadArc?.hit ?? null,
        centerlineWidthIso:
          hoveredCenterline?.widthNormIso ?? aimed.snap?.centerlineResult?.widthNormIso,
        stopBoundary:
          hoveredDuctGuide?.upcomingStop ?? aimed.snap?.stopBoundary ?? null,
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
        const effW = getEffectiveElbowWidthMm({
          shape: ductDraftMeta.shape,
          widthMm: Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined,
          diameterMm:
            Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined,
        });
        const lockedClR = (() => {
          const rInput = Number(ductDraftMeta.defaultElbowRadiusMm);
          if (!Number.isFinite(rInput) || rInput <= 0) return undefined;
          return ductDraftMeta.elbowRadiusMode === 'HEEL'
            ? heelToCenterlineRadiusMm(rInput, effW)
            : Math.round(rInput);
        })();
        const allowElbowAutoSnapTap = !(
          ductPlacementMode === 'ELBOW_ARC' && elbowSubMode === 'THREE_PT'
        );
        if (
          ductPlacementMode === 'ELBOW_ARC' &&
          allowElbowAutoSnapTap &&
          !pendingArcApex &&
          draftPoints.length <= 1
        ) {
          const bridgeHit = findTwoPointDuctElbowBridge(rawNorm, currentPageMeasurements, {
            aspectRatio: aspect,
            calibration: currentCalibration,
            ductWidthMm: effW,
            lockedCenterlineRadiusMm: lockedClR,
            maxCursorDistIso: Math.max(
              0.036,
              (isTouchOrPen ? 44 : 32) / Math.max(1, pageScreenH)
            ),
            anchorStartPoint: draftPoints.length === 1 ? draftPoints[0] : null,
          });
          if (bridgeHit) {
            commitTwoPointDuctElbowBridge(bridgeHit);
            return;
          }
        }
        if (
          allowElbowAutoSnapTap &&
          !pendingArcApex &&
          (draftPoints.length === 0 || ductPlacementMode === 'ELBOW_ARC')
        ) {
          const termHit = findDuctRunTerminalSnap(rawNorm, currentPageMeasurements, {
            pageWidthScreenPx: pageScreenW,
            pageHeightScreenPx: pageScreenH,
            tolerancePx: isTouchOrPen ? 28 : 22,
            ...(anchor ? { excludePointIso: { point: anchor, minDistIso: 0.005 } } : {}),
          });
          if (termHit) {
            if (draftPoints.length === 0) {
              startContinuationFromDuctTerminal(termHit);
            } else {
              placeDuctPointWithMode(termHit.point, null);
            }
            return;
          }
        }
        const elbowConfCtx = {
          layers: dwgLayers,
          layerRoles: project.layerRoles,
          calibration: currentCalibration,
        };
        const tapElbowSearchIso = Math.max(
          ductPolicy.arcMaxDistIso,
          Math.min(0.028, (isTouchOrPen ? 28 : 18) / Math.max(1, pageScreenH))
        );
        const rawVpElbowHit =
          allowElbowAutoSnapTap &&
          ductSnapMode !== 'FREE' &&
          (ductPlacementMode === 'ELBOW_ARC' || ductPlacementMode === 'STRAIGHT') &&
          viewportCadElbows.length > 0
            ? findNearestCadElbowFromHighlights(
                rawNorm,
                viewportCadElbows,
                aspect,
                tapElbowSearchIso
              )
            : null;
        const vpElbowHit =
          rawVpElbowHit &&
          ((rawVpElbowHit.kind === 'ARC' &&
            isConfidentCadArcElbowHit(rawVpElbowHit.arcHit, elbowConfCtx)) ||
            (rawVpElbowHit.kind === 'MITER' &&
              isConfidentCadMiterElbowHit(rawVpElbowHit, elbowConfCtx)))
            ? rawVpElbowHit
            : null;
        if (
          ductPlacementMode === 'ELBOW_ARC' &&
          allowElbowAutoSnapTap &&
          !pendingArcApex &&
          (draftPoints.length === 0 || Boolean(hoveredCadArc)) &&
          tryPickCadArcAtPoint(rawNorm, { pageScreenW, pageScreenH })
        ) {
          return;
        }
        const rawArcHit =
          allowElbowAutoSnapTap && ductPolicy.allowArcElbowSnap
            ? (vpElbowHit?.kind === 'ARC' && vpElbowHit.arcHit
                ? vpElbowHit.arcHit
                : findNearestCadArcElbow(rawNorm, renderedPage.curvePrimitives, {
                    aspectRatio: aspect,
                    calibration: currentCalibration,
                    layers: dwgLayers,
                    layerRoles: project.layerRoles,
                    hiddenLayerIndices,
                    maxDistIso: ductPolicy.arcMaxDistIso,
                    ductWidthMm: effW,
                    radiusRef: ductDraftMeta.elbowRadiusMode,
                    vectorSegments: renderedPage.vectorSegments,
                    vectorShapes: renderedPage.vectorShapes,
                    fallbackElbows: viewportCadElbows,
                    candidateFilter: (cand) => isConfidentCadArcElbowHit(cand, elbowConfCtx),
                  }))
            : null;
        const arcHit = isConfidentCadArcElbowHit(rawArcHit, elbowConfCtx) ? rawArcHit : null;
        const miterSnapPt =
          allowElbowAutoSnapTap &&
          !arcHit &&
          vpElbowHit?.kind === 'MITER' &&
          (ductSnapMode === 'CAD' ||
            ductPlacementMode === 'ELBOW_ARC' ||
            Math.abs(vpElbowHit.sweepDeg - 90) > 4)
            ? vpElbowHit.snapPoint
            : null;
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
          snap?.stopBoundary ?? null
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

      // 1-tap Radial Arc/Circle CAD primitive capture when DISTANCE Arc/Radial mode is active
      if (
        activeTool === 'DISTANCE' &&
        measureSubMode === 'ARC' &&
        arcBuildMethod === 'AUTO_2PT' &&
        draftPoints.length === 0 &&
        !pendingQuickScale &&
        renderedPage &&
        (renderedPage.curvePrimitives?.length ?? 0) > 0
      ) {
        const aspect = renderedPage.width / Math.max(1, renderedPage.height);
        const radHit =
          hoveredRadialPrimitive ??
          findNearestRadialPrimitive(rawNorm, renderedPage.curvePrimitives, {
            aspectRatio: aspect,
            hiddenLayerIndices,
            pageWidthScreenPx: pageScreenW,
            pageHeightScreenPx: pageScreenH,
            snapTolerancePx: isTouchOrPen ? 24 : 16,
          });
        if (radHit) {
          lastTapRef.current = null;
          commitCurveMeasurement(
            buildCadRadialMeasurementPayload(radHit, getLayerLabel(radHit.layerIndex))
          );
          showToast(t.measureArcCapturedNotice);
          return;
        }
      }

      // Snap to Geometry 1-click capture: measures HVAC duct centerline (DISTANCE Auto Pick or DUCT AUTO fallback)
      if (
        geometrySnapEnabled &&
        ((activeTool === 'DISTANCE' && measureSubMode === 'AUTO') ||
          (activeTool === 'DUCT' && ductDrawMode === 'AUTO')) &&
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

      // Direct tap/click capture on a highlighted CAD polyline, closed polygon, or collinear straight line chain (only in Auto Pick sub-mode)
      if (
        (activeTool === 'DISTANCE' || activeTool === 'AREA') &&
        measureSubMode === 'AUTO' &&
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

        if (activeTool === 'DISTANCE' && chainMode) {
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

  const applyScaleValues = useCallback(
    (
      p1: NormalizedPoint,
      p2: NormalizedPoint,
      realLength: number,
      unit: MeasurementUnit,
      applyAll = applyScaleToAllPages
    ) => {
      if (!renderedPage) return;
      pushUndoSnapshot();

      setCalibrations((prev) => {
        const next = { ...prev };
        const indices =
          applyAll && project.pageCount > 1
            ? Array.from({ length: project.pageCount }, (_, i) => i)
            : [currentPageIndex];

        for (const pIdx of indices) {
          cadAutoScaleDismissedPagesRef.current.delete(pIdx);
          next[pIdx] = {
            id: `${project.id}:${pIdx}`,
            projectId: project.id,
            pageIndex: pIdx,
            p1,
            p2,
            realLength,
            unit,
            pageWidthPx: renderedPage.width,
            pageHeightPx: renderedPage.height,
            updatedAt: Date.now(),
            cadAutoApplied: false,
          };
        }
        return next;
      });

      onUpdatePreferences({
        lastReferenceLength: realLength,
        lastReferenceUnit: unit,
        applyScaleToAllPages: applyAll,
      });
      setPendingQuickScale(null);
      setPendingCalModal(null);
      setActiveTool('DISTANCE');
      if (applyAll && project.pageCount > 1) {
        showToast(t.copiedScaleNotice);
      }
    },
    [
      renderedPage,
      pushUndoSnapshot,
      project.id,
      project.pageCount,
      currentPageIndex,
      applyScaleToAllPages,
      onUpdatePreferences,
      showToast,
      t.copiedScaleNotice,
    ]
  );

  const handleCopyScaleToAllPages = () => {
    if (!currentCalibration || project.pageCount <= 1) return;
    pushUndoSnapshot();
    setCalibrations((prev) => {
      const next = { ...prev };
      for (let i = 0; i < project.pageCount; i++) {
        next[i] = {
          ...currentCalibration,
          id: `${project.id}:${i}`,
          pageIndex: i,
          updatedAt: Date.now(),
        };
      }
      return next;
    });
    showToast(t.copiedScaleNotice);
  };

  const handleApplyPdfRatio = useCallback(
    (ratio: number) => {
      if (!renderedPage || !renderedPage.pdfPointsWidth || !Number.isFinite(ratio) || ratio <= 0) {
        return;
      }
      pushUndoSnapshot();
      const baseCal = createCalibrationFromPdfRatio(
        ratio,
        renderedPage.pdfPointsWidth,
        renderedPage.width,
        renderedPage.height,
        project.id,
        currentPageIndex
      );
      setCalibrations((prev) => {
        const next = { ...prev };
        const indices =
          applyScaleToAllPages && project.pageCount > 1
            ? Array.from({ length: project.pageCount }, (_, i) => i)
            : [currentPageIndex];
        for (const idx of indices) {
          next[idx] = {
            ...baseCal,
            id: `${project.id}:${idx}`,
            pageIndex: idx,
          };
        }
        return next;
      });
      setPendingQuickScale(null);
      setDraftPoints([]);
      setIsScaleSelected(false);
      showToast(t.appliedRatioNotice(`1:${ratio}`));
    },
    [
      renderedPage,
      pushUndoSnapshot,
      project.id,
      project.pageCount,
      currentPageIndex,
      applyScaleToAllPages,
      showToast,
      t,
    ]
  );

  const handleApplyCadAutoScale = useCallback(() => {
    const cad = renderedPage?.cadAutoScale;
    if (!renderedPage || !cad) return;
    pushUndoSnapshot();
    cadAutoScaleDismissedPagesRef.current.delete(currentPageIndex);
    const fb = renderedPage.cadFocusBounds;
    const p1: NormalizedPoint = fb
      ? { x: fb.x + fb.w * 0.12, y: Math.min(0.98, fb.y + fb.h * 0.9) }
      : { x: 0.1, y: 0.9 };
    const p2: NormalizedPoint = fb
      ? { x: fb.x + fb.w * 0.88, y: Math.min(0.98, fb.y + fb.h * 0.9) }
      : { x: 0.9, y: 0.9 };
    const normSpanX = Math.max(1e-4, p2.x - p1.x);
    const spanReal = Number((cad.realLength * normSpanX).toFixed(4));
    setCalibrations((prev) => ({
      ...prev,
      [currentPageIndex]: {
        id: `${project.id}:${currentPageIndex}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        p1,
        p2,
        realLength: spanReal,
        unit: cad.unit,
        pageWidthPx: renderedPage.width,
        pageHeightPx: renderedPage.height,
        updatedAt: Date.now(),
        cadAutoApplied: true,
      },
    }));
    onUpdatePreferences({
      lastReferenceLength: spanReal,
      lastReferenceUnit: cad.unit,
    });
    setPendingQuickScale(null);
    setDraftPoints([]);
    setIsScaleSelected(false);
    setActiveTool('DISTANCE');
    showToast(t.cadScaleAppliedNotice(cad.label));
  }, [
    renderedPage,
    pushUndoSnapshot,
    currentPageIndex,
    project.id,
    onUpdatePreferences,
    showToast,
    t,
  ]);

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

  const handleAiSnapDucts = async () => {
    if (!renderedPage) return;
    setIsAiDuctScanning(true);
    setAiDuctError(null);
    setAiDuctSummary(null);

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
      const centerNorm: NormalizedPoint = { x: roi.x + roi.w * 0.5, y: roi.y + roi.h * 0.5 };
      const pool = getFastRecognitionPool(centerNorm);
      const vectorCenterlines: Array<{
        p1: NormalizedPoint;
        p2: NormalizedPoint;
        widthNormIso?: number;
        layerName?: string;
      }> = [];

      // Sample a coarse 4x3 grid across visible ROI to surface CAD centerline candidates for Gemini
      for (let gx = 0; gx < 4 && vectorCenterlines.length < 28; gx++) {
        for (let gy = 0; gy < 3 && vectorCenterlines.length < 28; gy++) {
          const probe = {
            x: roi.x + ((gx + 0.5) / 4) * roi.w,
            y: roi.y + ((gy + 0.5) / 3) * roi.h,
          };
          const hit = detectVectorDuctCenterline(pool, probe, {
            aspectRatio: aspect,
            hiddenLayerIndices,
            spatialIndex:
              pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined,
            maxSearchIso: Math.max(0.04, (roi.h * 0.32)),
          });
          if (hit) {
            const dup = vectorCenterlines.some(
              (c) =>
                Math.hypot(c.p1.x - hit.centerline[0].x, c.p1.y - hit.centerline[0].y) < 0.015 &&
                Math.hypot(c.p2.x - hit.centerline[1].x, c.p2.y - hit.centerline[1].y) < 0.015
            );
            if (!dup) {
              vectorCenterlines.push({
                p1: hit.centerline[0],
                p2: hit.centerline[1],
                widthNormIso: hit.widthNormIso,
                layerName: getLayerLabel(hit.layerIndex),
              });
            }
          }
        }
      }

      const nearbyHints = renderedPage.textHints
        .filter(
          (h) =>
            h.x >= roi.x &&
            h.x <= roi.x + roi.w &&
            h.y >= roi.y &&
            h.y <= roi.y + roi.h
        )
        .slice(0, 60);

      const ductLayerNames = dwgLayers
        .filter((l) => isLikelyDuctLayer(l.name))
        .map((l) => l.name)
        .slice(0, 30);

      const resp = await fetch('/api/ai/duct-takeoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          cropRoi: roi,
          textHints: nearbyHints,
          vectorCenterlines,
          layerNames: ductLayerNames,
          language,
        }),
      });

      const payload = (await resp.json()) as AiDuctTakeoffResponse & { error?: string };
      if (!resp.ok) {
        throw new Error(payload?.error || `HTTP ${resp.status}`);
      }

      const validRuns = Array.isArray(payload?.runs)
        ? payload.runs.filter((r) => Array.isArray(r.points) && r.points.length >= 2)
        : [];

      if (validRuns.length === 0) {
        setAiDuctSummary(payload?.summary || t.aiDuctNoResults);
        return;
      }

      pushUndoSnapshot();
      const baseTs = Date.now();
      const newItems: MeasurementItem[] = validRuns.map((run, idx) => {
        const snapped = snapAiPolylineToGeometry(run.points, renderedPage.vectorSegments, {
          aspectRatio: aspect,
          closed: false,
          hiddenLayerIndices,
          spatialIndex: renderedPage.spatialIndex,
          preferCenterline: true,
        });
        const sizeSuffix =
          run.sizeLabel && run.sizeLabel !== 'Unlabeled' ? ` (${run.sizeLabel})` : '';
        const fitSuffix = run.fittingsCount > 0 ? ` · ${run.fittingsCount} fit` : '';
        return {
          id: `m-ai-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          projectId: project.id,
          pageIndex: currentPageIndex,
          type: 'DISTANCE',
          points: snapped.points.map((p) => ({
            x: Math.max(0, Math.min(1, p.x)),
            y: Math.max(0, Math.min(1, p.y)),
          })),
          label: `${run.label}${sizeSuffix}${fitSuffix}`,
          color: TOOL_COLORS.DUCT,
          strokeWidth: preferredStrokeWidth,
          createdAt: baseTs + idx,
        };
      });

      setMeasurements((prev) => [...prev, ...newItems]);
      setAiDuctSummary(payload.summary || t.aiDuctRunsAddedNotice(newItems.length));
      setIsQuantitiesOpen(true);
      showToast(t.aiDuctRunsAddedNotice(newItems.length));
    } catch (err) {
      setAiDuctError(err instanceof Error ? err.message : 'AI Duct Snap failed');
    } finally {
      setIsAiDuctScanning(false);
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
        : getFastRecognitionPool(activeDuctPoints[0]);
    const refineSpatial =
      refinePool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;

    const refined = refineDuctRunWithCadGeometry({
      points: activeDuctPoints,
      segmentCurves: activeDuctCurves,
      events: mergedDuctEvents,
      segments: refinePool,
      curvePrimitives: renderedPage.curvePrimitives,
      hiddenLayerIndices,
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
    hiddenLayerIndices,
    currentCalibration,
    editingDuctMeasurement,
    pushUndoSnapshot,
  ]);

  const handleAutoAlignDuctRun = useCallback(() => {
    const refined = applyCadRefineToActiveDuctRun();
    if (!refined) return;
    showToast(t.ductAutoAlignNotice(refined.snappedVerticesCount, refined.detectedArcsCount));
  }, [applyCadRefineToActiveDuctRun, showToast, t]);

  const handleAiReadFocusedDuctRun = async (targetSegIndex?: number) => {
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

    // 1. Align points onto local CAD centerlines & fit CAD ARC elbows before cropping for AI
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

      // Highlight user's traced duct run + numbered P1..Pn vertices & S1..Sn-1 segment markers so Gemini focuses ONLY on this run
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
              let rCl = ev.arcRadiusMm && ev.arcRadiusMm > 0 ? Math.round(ev.arcRadiusMm) : undefined;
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

              // Preserve CAD arc data if vertex already snapped from CAD curve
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
                heelArcLengthMm:
                  computeElbowArcLengthMm(finalRHeel, deg) ?? heelArcLenMm,
                offsetDepthMm:
                  ev.offsetDepthMm && ev.offsetDepthMm > 0 ? ev.offsetDepthMm : undefined,
                connectionSize: ev.connectionSize || undefined,
                note: ev.note || undefined,
                detectedFromCad: existingCadEv?.detectedFromCad ?? false,
              };

              // Convert AI-detected ELBOW_ARC segment without an existing curve into a curved segment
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
                  heelArcLengthMm:
                    computeElbowArcLengthMm(finalRHeel, deg) ?? heelArcLenMm,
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
  };

  const handleCadFillSegment = useCallback(
    (segIdx: number) => {
      if (!renderedPage || segIdx < 0 || segIdx + 1 >= activeDuctPoints.length) return;
      const p1 = activeDuctPoints[segIdx];
      const p2 = activeDuctPoints[segIdx + 1];
      const pool =
        renderedPage.vectorSegments.length > 0
          ? renderedPage.vectorSegments
          : getFastRecognitionPool({
              x: (p1.x + p2.x) * 0.5,
              y: (p1.y + p2.y) * 0.5,
            });
      const det = detectLocalSegmentDuctInfo({
        p1,
        p2,
        segments: pool,
        textAnnotations: cadTextAnnotationsList,
        layers: dwgLayers,
        hiddenLayerIndices,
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
      hiddenLayerIndices,
      currentCalibration,
      showToast,
      t.ductSegCadNoTagNotice,
      handleUpdateDuctSegmentSpec,
    ]
  );

  const getLeaderPickContext = (
    target: NonNullable<typeof ductLeaderPickTarget>,
    targetItem: MeasurementItem | undefined
  ): NormalizedPoint[] => {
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
  };

  const runAiCalloutOcr = async (opts: {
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
    if (doc?.sourceType === 'DWG' && activeDwgScene) {
      cropCanvas = renderDwgSceneToCanvas(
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
  };

  const applyParsedCalloutToDuctTool = (opts: {
    parsed: ParsedHvacCalloutInfo;
    resolvedLink?: DuctLeaderTagLink;
    sourceUsed: 'CAD' | 'AI';
    target: NonNullable<typeof ductLeaderPickTarget>;
    targetItem?: MeasurementItem;
    anchorPoint?: NormalizedPoint;
    keepMode: boolean;
  }) => {
    const { parsed, resolvedLink, sourceUsed, target, targetItem, anchorPoint, keepMode } = opts;
    if (!renderedPage) return;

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
      // Mid-run callout pick: freeze Main Line and ALL already-placed segments,
      // and apply the new size, elevation, airflow, and info strictly forward from Pn onward.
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
      // INITIAL_MAIN_LINE (< 2 points placed, new run): populate starting Main Line + Active Zone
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
  };

  const handlePickLeaderTagAtPoint = async (clickPt: NormalizedPoint, keepMode = false) => {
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
        : getFastRecognitionPool(clickPt);
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);

    const res = readDuctTagOrLeaderAtClick({
      clickPoint: clickPt,
      ductPoints: ductPointsForLink,
      segments: pool,
      textAnnotations: cadTextAnnotationsList,
      layers: dwgLayers,
      hiddenLayerIndices,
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
  };

  const handlePickLeaderTagInBox = async (boxRect: NormalizedRect, keepMode = false) => {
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
        : getFastRecognitionPool(boxCenter);
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);

    const res = readDuctTagInBox({
      boxRect,
      ductPoints: ductPointsForLink,
      segments: pool,
      textAnnotations: cadTextAnnotationsList,
      layers: dwgLayers,
      hiddenLayerIndices,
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
  };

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
    []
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

  const handleDuctSelectMeasurement = useCallback((item: MeasurementItem) => {
    const latest = ductDrawerLatestRefs.current;
    setSelectedId(item.id);
    setActiveTool('PAN');
    latest.focusMeasurementOnCanvas(item);
    if (latest.viewportWidth < 640) {
      setIsDuctOrderOpen(false);
    }
  }, []);

  const handleDuctToggleBoxScanMode = useCallback(() => {
    const latest = ductDrawerLatestRefs.current;
    const turningOff = latest.isDuctBoxScanMode && latest.ductMarqueePurpose === 'SCAN';
    setDuctMarqueePurpose('SCAN');
    setIsDuctBoxScanMode(!turningOff);
    if (!turningOff) {
      setIsDuctOrderOpen(false);
    }
  }, []);

  const handleDuctToggleZoneNetworkMode = useCallback(() => {
    const latest = ductDrawerLatestRefs.current;
    const turningOff = latest.isDuctBoxScanMode && latest.ductMarqueePurpose === 'ZONE_NETWORK';
    setDuctMarqueePurpose('ZONE_NETWORK');
    setIsDuctBoxScanMode(!turningOff);
    if (!turningOff) {
      setIsDuctOrderOpen(false);
    }
  }, []);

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

  const handleDuctOpenQuantitiesForRun = useCallback((item: MeasurementItem) => {
    setSelectedId(item.id);
    setIsDuctOrderOpen(false);
    setIsQuantitiesOpen(true);
  }, []);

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
    []
  );

  const handleDuctOpenEditDuctSpecs = useCallback((item: MeasurementItem) => {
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
  }, []);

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
  }, []);

  const handleDuctOrderClose = useCallback(() => {
    setHoveredLayerIndex(null);
    setIsDuctOrderOpen(false);
  }, []);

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
      ? (hoveredBridgeElbow
          ? hoveredBridgeElbow.solution.apex
          : activeTool === 'DUCT' &&
              ductDrawMode === 'P2P' &&
              !pendingArcApex &&
              ductSnapMode !== 'FREE' &&
              (ductPlacementMode === 'ELBOW_ARC' ||
                (ductSnapMode === 'CAD' && ductPlacementMode === 'STRAIGHT'))
            ? (hoveredCadArc?.hit.snapPoint ?? hoveredCadElbow?.hit.snapPoint ?? hoverNorm)
            : hoverNorm)
      : crosshairTargetNorm;

  const liveDuctLineInfo = useMemo<DuctLineInfoSnapshot | null>(() => {
    if (!renderedPage) return null;
    if (activeTool !== 'DUCT' && editingDuctMeasurement === null) return null;
    if (isPanningGesture || pendingQuickScale || isDuctBoxScanMode) return null;

    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const probeNorm = isTouchPressAiming
      ? (touchAimState?.norm ?? null)
      : isDesktopMouseAiming
        ? hoverNorm
        : (hoverNorm ?? crosshairNorm);

    const widthNum = Number(ductDraftMeta.widthMm);
    const heightNum = Number(ductDraftMeta.heightMm);
    const diaNum = Number(ductDraftMeta.diameterMm);
    const elevNum = Number(ductDraftMeta.elevationMm);
    const cfmNum = Number(ductDraftMeta.cfm);

    const resolvedSegments =
      renderedPage.vectorSegments.length > 0
        ? renderedPage.vectorSegments
        : probeNorm
          ? getFastRecognitionPool(probeNorm)
          : [];
    const resolvedSpatialIndex =
      renderedPage.vectorSegments.length > 0 ? renderedPage.spatialIndex : undefined;

    return resolveDuctLineInfo({
      cursorNorm: probeNorm,
      draftPoints: activeDuctPoints,
      draftCurves: activeDuctCurves,
      draftEvents: mergedDuctEvents,
      corridorGuide: activeDuctSmartGuide,
      centerlineHit: hoveredCenterline ?? crosshairResolved.centerlineHit ?? null,
      giantDuctHit: hoveredGiantDuct ?? crosshairResolved.giantDuctHit ?? null,
      arcElbowHit:
        hoveredCadArc?.hit ??
        (hoveredCadElbow?.hit.kind === 'ARC' ? hoveredCadElbow.hit.arcHit : undefined) ??
        crosshairResolved.arcElbowHit ??
        null,
      layers: dwgLayers,
      textAnnotations: cadTextAnnotationsList,
      calibration: currentCalibration,
      displayUnit,
      aspectRatio: aspect,
      language,
      manualMeta: {
        system: ductDraftMeta.system,
        shape: ductDraftMeta.shape,
        widthMm: Number.isFinite(widthNum) && widthNum > 0 ? widthNum : undefined,
        heightMm: Number.isFinite(heightNum) && heightNum > 0 ? heightNum : undefined,
        diameterMm: Number.isFinite(diaNum) && diaNum > 0 ? diaNum : undefined,
        elevationMm:
          ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(elevNum)
            ? elevNum
            : undefined,
        elevationRef: ductDraftMeta.elevationRef,
        cfm: Number.isFinite(cfmNum) && cfmNum > 0 ? cfmNum : undefined,
        sizeTagSource: ductDraftMeta.sizeTagSource,
      },
      systemManuallySet: ductSystemManuallySet,
      shapeManuallyLocked: ductShapeManuallyLocked,
      nearbySymbols: mergedSmartViewport.symbols,
      analysis: smartDuctAnalysis,
      segments: resolvedSegments,
      spatialIndex: resolvedSpatialIndex,
      hiddenLayerIndices,
      gaugeGuideline: ductGaugeGuideline,
      insulationEnabled: ductInsulationEnabled,
      insulationThicknessMm: ductInsulationThicknessMm,
      sheetWidthM: ductSheetWidthM,
      sheetLengthM: ductSheetLengthM,
    });
  }, [
    renderedPage,
    activeTool,
    editingDuctMeasurement,
    isPanningGesture,
    pendingQuickScale,
    isDuctBoxScanMode,
    isTouchPressAiming,
    touchAimState,
    isDesktopMouseAiming,
    hoverNorm,
    crosshairNorm,
    activeDuctPoints,
    activeDuctCurves,
    mergedDuctEvents,
    activeDuctSmartGuide,
    hoveredCenterline,
    crosshairResolved.centerlineHit,
    hoveredGiantDuct,
    crosshairResolved.giantDuctHit,
    hoveredCadArc,
    crosshairResolved.arcElbowHit,
    dwgLayers,
    cadTextAnnotationsList,
    currentCalibration,
    displayUnit,
    language,
    ductDraftMeta,
    ductSystemManuallySet,
    ductShapeManuallyLocked,
    mergedSmartViewport.symbols,
    smartDuctAnalysis,
    getFastRecognitionPool,
    hiddenLayerIndices,
    ductGaugeGuideline,
  ]);
  liveDuctLineInfoRef.current = liveDuctLineInfo;

  const activeDuctSpanLengthText = useMemo(() => {
    if (!renderedPage || activeTool !== 'DUCT' || editingDuctMeasurement) return null;
    if (activeDuctPoints.length === 0) return null;
    const lastPt = activeDuctPoints[activeDuctPoints.length - 1];
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const aimingDist = activeTargetNorm
      ? Math.hypot((activeTargetNorm.x - lastPt.x) * aspect, activeTargetNorm.y - lastPt.y)
      : 0;
    if (activeTargetNorm && aimingDist > 0.002) {
      return computePolylineMetrics(
        [lastPt, activeTargetNorm],
        renderedPage.width,
        renderedPage.height,
        currentCalibration,
        displayUnit,
        language
      ).text;
    }
    if (activeDuctPoints.length >= 2) {
      const lastSec = smartDuctAnalysis?.sections?.[smartDuctAnalysis.sections.length - 1];
      if (lastSec && lastSec.totalLengthMeters > 0) {
        return `${formatNumeric(convertLength(lastSec.totalLengthMeters, 'm', displayUnit))} ${t.units[displayUnit].short}`;
      }
      return computePolylineMetrics(
        activeDuctPoints.slice(-2),
        renderedPage.width,
        renderedPage.height,
        currentCalibration,
        displayUnit,
        language,
        activeDuctCurves.filter((c) => c.segmentIndex === activeDuctPoints.length - 2)
      ).text;
    }
    return null;
  }, [
    renderedPage,
    activeTool,
    editingDuctMeasurement,
    activeDuctPoints,
    activeTargetNorm,
    currentCalibration,
    displayUnit,
    language,
    smartDuctAnalysis,
    activeDuctCurves,
    t.units,
  ]);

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
    (isDraggingAnyHandle || isTouchPressAiming || isDesktopMouseAiming) && hoveredBridgeElbow
      ? {
          point: hoveredBridgeElbow.solution.apex,
          kind: 'VERTEX',
          snappedArcSamples: hoveredBridgeElbow.solution.arcSamples,
          snappedArcSweepDeg: hoveredBridgeElbow.solution.sweepDeg,
        }
      : (isDraggingAnyHandle || isTouchPressAiming || isDesktopMouseAiming) && hoveredCadArc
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

  const pxPerDisplayUnit =
    currentCalibration && renderedPage
      ? getPixelsPerDisplayUnit(currentCalibration, displayUnit, renderedPage.height)
      : null;

  const zoomPercent = Math.round((zoom / Math.max(0.01, fitScale)) * 100);

  const closestPdfHint = useMemo(() => {
    if (!pendingQuickScale || !renderedPage) return null;
    return findClosestPdfHint(
      pendingQuickScale.p1,
      pendingQuickScale.p2,
      renderedPage.textHints
    );
  }, [pendingQuickScale, renderedPage]);

  const renderCalloutSvg = (
    cx: number,
    cy: number,
    lines: string[],
    accent: string,
    selected: boolean,
    scaleMul = 1
  ) => {
    const k = inv * scaleMul;
    const fontSize = 12 * k;
    const padX = 9 * k;
    const padY = 4.5 * k;
    const lineH = 15 * k;
    const maxChars = Math.max(...lines.map((l) => l.length), 3);
    const boxW = maxChars * 7.85 * k + padX * 2;
    const boxH = lines.length * lineH + padY * 2;

    return (
      <g className="pointer-events-none">
        <rect
          x={cx - boxW / 2}
          y={cy - boxH / 2}
          width={boxW}
          height={boxH}
          rx={5 * k}
          fill="#0B0F14"
          fillOpacity={0.92}
          stroke={accent}
          strokeWidth={(selected ? 2 : 1.2) * inv}
        />
        {lines.map((line, i) => (
          <text
            key={i}
            x={cx}
            y={cy - boxH / 2 + padY + lineH * (i + 0.52)}
            fill="#F1F5F9"
            fontSize={fontSize}
            fontWeight={600}
            fontFamily='"JetBrains Mono", "Cairo", monospace'
            textAnchor="middle"
            dominantBaseline="central"
          >
            {line}
          </text>
        ))}
      </g>
    );
  };

  const renderEndTicksSvg = (x1: number, y1: number, x2: number, y2: number, color: string) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return null;
    const nx = -dy / len;
    const ny = dx / len;
    const tick = 7 * inv;
    return (
      <g stroke={color} strokeWidth={1.8 * inv} strokeLinecap="round">
        <line x1={x1 - nx * tick} y1={y1 - ny * tick} x2={x1 + nx * tick} y2={y1 + ny * tick} />
        <line x1={x2 - nx * tick} y1={y2 - ny * tick} x2={x2 + nx * tick} y2={y2 + ny * tick} />
      </g>
    );
  };

  const renderSnapGlyphSvg = (snap: SnapResult, W: number, H: number) => {
    const x = snap.point.x * W;
    const y = snap.point.y * H;
    const r = 8 * inv;

    return (
      <g className="pointer-events-none" data-testid="snap-glyph" data-snap-kind={snap.kind}>
        {snap.snappedSegment && (
          <line
            x1={snap.snappedSegment.p1.x * W}
            y1={snap.snappedSegment.p1.y * H}
            x2={snap.snappedSegment.p2.x * W}
            y2={snap.snappedSegment.p2.y * H}
            stroke="#34D399"
            strokeWidth={3.2 * inv}
            strokeOpacity={0.75}
          />
        )}
        {snap.kind === 'CENTER' && (
          <g stroke="#34D399" strokeWidth={2 * inv}>
            <circle cx={x} cy={y} r={r * 0.85} fill="none" />
            <circle cx={x} cy={y} r={Math.max(1.5 * inv, r * 0.22)} fill="#34D399" stroke="none" />
          </g>
        )}
        {snap.kind === 'QUADRANT' && (
          <g stroke="#34D399" strokeWidth={2 * inv}>
            <polygon
              points={`${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`}
              fill="none"
            />
            <line x1={x} y1={y - r} x2={x} y2={y - r * 1.38} />
            <line x1={x + r} y1={y} x2={x + r * 1.38} y2={y} />
            <line x1={x} y1={y + r} x2={x} y2={y + r * 1.38} />
            <line x1={x - r} y1={y} x2={x - r * 1.38} y2={y} />
          </g>
        )}
        {snap.kind === 'TANGENT' && (
          <g stroke="#34D399" strokeWidth={2 * inv}>
            <circle cx={x} cy={y + r * 0.18} r={r * 0.68} fill="none" />
            <line x1={x - r} y1={y - r * 0.5} x2={x + r} y2={y - r * 0.5} />
          </g>
        )}
        {snap.kind === 'MIDPOINT' && (
          <polygon
            points={`${x},${y - r} ${x + r},${y + r * 0.8} ${x - r},${y + r * 0.8}`}
            fill="none"
            stroke="#34D399"
            strokeWidth={2 * inv}
          />
        )}
        {snap.kind === 'INTERSECTION' && (
          <g stroke="#34D399" strokeWidth={2.2 * inv}>
            <line x1={x - r} y1={y - r} x2={x + r} y2={y + r} />
            <line x1={x + r} y1={y - r} x2={x - r} y2={y + r} />
          </g>
        )}
        {snap.kind === 'PERPENDICULAR' && (
          <polyline
            points={`${x - r},${y - r} ${x - r},${y + r} ${x + r},${y + r}`}
            fill="none"
            stroke="#34D399"
            strokeWidth={2 * inv}
          />
        )}
        {snap.kind === 'EDGE' && (
          <polygon
            points={`${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`}
            fill="none"
            stroke="#34D399"
            strokeWidth={2 * inv}
          />
        )}
        {snap.kind === 'CENTERLINE' && (
          <g
            stroke={snap.stopBoundary ? '#38BDF8' : '#F59E0B'}
            strokeWidth={2.2 * inv}
            data-stop-kind={snap.stopBoundary?.kind}
          >
            <line x1={x - r} y1={y - r * 0.55} x2={x + r} y2={y - r * 0.55} />
            <line x1={x - r} y1={y + r * 0.55} x2={x + r} y2={y + r * 0.55} />
            {snap.stopBoundary && (
              <>
                <line x1={x} y1={y - r * 1.15} x2={x} y2={y + r * 1.15} stroke="#F59E0B" />
                <circle cx={x} cy={y} r={r * 1.25} fill="none" stroke="#38BDF8" strokeWidth={1.6 * inv} />
              </>
            )}
            <circle
              cx={x}
              cy={y}
              r={Math.max(2 * inv, r * 0.28)}
              fill={snap.stopBoundary ? '#38BDF8' : '#F59E0B'}
              stroke="none"
            />
          </g>
        )}
        {(snap.kind === 'CORNER' || snap.kind === 'VERTEX') && (
          <rect
            x={x - r}
            y={y - r}
            width={r * 2}
            height={r * 2}
            fill="none"
            stroke="#34D399"
            strokeWidth={2 * inv}
          />
        )}
        {snap.kind === 'COMMON_ANGLE' && (() => {
          const isDiag45 = snap.commonAngleIncrement === '45';
          const angleAccent = isDiag45 ? '#F59E0B' : '#38BDF8';
          const visDeg =
            snap.commonAngleDeg !== undefined
              ? formatVisualPolarAngleDeg(snap.commonAngleDeg)
              : null;
          const ax = snap.commonAngleAnchor ? snap.commonAngleAnchor.x * W : x;
          const ay = snap.commonAngleAnchor ? snap.commonAngleAnchor.y * H : y;
          const dx = x - ax;
          const dy = y - ay;
          const rayLen = Math.hypot(dx, dy);
          const extX = rayLen > 1e-3 ? x + (dx / rayLen) * (54 * inv) : x;
          const extY = rayLen > 1e-3 ? y + (dy / rayLen) * (54 * inv) : y;
          const badgeY = Math.max(24 * inv, Math.min(H - 24 * inv, y - 22 * inv));
          const badgeX = Math.max(36 * inv, Math.min(W - 36 * inv, x + 24 * inv));
          return (
            <g
              data-testid="common-angle-snap-guide"
              data-common-angle-deg={visDeg ?? ''}
              data-common-angle-increment={snap.commonAngleIncrement ?? ''}
            >
              {rayLen > 2 && (
                <line
                  x1={ax}
                  y1={ay}
                  x2={extX}
                  y2={extY}
                  stroke={angleAccent}
                  strokeOpacity={0.78}
                  strokeWidth={1.6 * inv}
                  strokeDasharray={`${5 * inv} ${3.5 * inv}`}
                />
              )}
              <polygon
                points={`${x},${y - r * 0.95} ${x + r * 0.95},${y} ${x},${y + r * 0.95} ${x - r * 0.95},${y}`}
                fill={angleAccent}
                fillOpacity={0.18}
                stroke={angleAccent}
                strokeWidth={2 * inv}
              />
              <circle cx={x} cy={y} r={2.8 * inv} fill={angleAccent} />
              {visDeg !== null &&
                renderCalloutSvg(badgeX, badgeY, [`${visDeg}°`], angleAccent, true, 0.88)}
            </g>
          );
        })()}
      </g>
    );
  };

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

        {/* Mobile Compact Scale Pill (Visible only on < sm) */}
        <div className="flex min-w-0 flex-1 items-center justify-center overflow-hidden sm:hidden">
          {currentCalibration && pxPerDisplayUnit ? (
            <button
              type="button"
              onClick={() =>
                setPendingCalModal({
                  p1: currentCalibration.p1,
                  p2: currentCalibration.p2,
                  isEditExisting: true,
                })
              }
              className={`flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border px-2 text-[10.5px] font-semibold ${
                currentCalibration.cadAutoApplied
                  ? 'border-[#34D399]/60 bg-[#34D399]/15 text-[#34D399]'
                  : 'border-[#FFB300]/50 bg-[#FFB300]/10 text-[#FFB300]'
              }`}
            >
              <Ruler className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="font-mono-tabular truncate" dir="ltr">
                1{t.units[displayUnit].short}={formatNumeric(pxPerDisplayUnit)}px
              </span>
            </button>
          ) : renderedPage?.cadAutoScale ? (
            <button
              type="button"
              onClick={handleApplyCadAutoScale}
              className="flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2 text-[10.5px] font-semibold text-[#34D399]"
            >
              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{renderedPage.cadAutoScale.label}</span>
            </button>
          ) : renderedPage?.detectedPdfScale ? (
            <button
              type="button"
              onClick={() => handleApplyPdfRatio(renderedPage.detectedPdfScale!.ratio)}
              className="flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2 text-[10.5px] font-semibold text-[#34D399]"
            >
              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{renderedPage.detectedPdfScale.label}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setActiveTool('SCALE');
                setDraftPoints([]);
                setIsHintDismissed(false);
              }}
              className="flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-[#FFB300]/50 bg-[#FFB300]/10 px-2 text-[10.5px] font-medium text-[#FFB300]"
            >
              <Ruler className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{t.toolScale}</span>
            </button>
          )}
        </div>

        {/* Desktop Zone 2: Effortless 3-in-1 Scale Control Hub */}
        <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
          {currentCalibration && pxPerDisplayUnit ? (
            <div
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                currentCalibration.cadAutoApplied
                  ? 'border-[#34D399]/55 bg-[#34D399]/10'
                  : 'border-[#FFB300]/50 bg-[#FFB300]/10'
              }`}
            >
              <Ruler
                className={`h-3.5 w-3.5 shrink-0 ${
                  currentCalibration.cadAutoApplied ? 'text-[#34D399]' : 'text-[#FFB300]'
                }`}
                aria-hidden="true"
              />
              {currentCalibration.cadAutoApplied && (
                <span
                  data-testid="cad-autoscale-active-badge"
                  className="rounded bg-[#34D399]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#34D399] whitespace-nowrap"
                >
                  {t.cadAutoScaleBadge}
                </span>
              )}
              <span
                className={`font-mono-tabular font-semibold ${
                  currentCalibration.cadAutoApplied ? 'text-[#34D399]' : 'text-[#FFB300]'
                }`}
                dir="ltr"
              >
                {t.scaleReadout(t.units[displayUnit].short, formatNumeric(pxPerDisplayUnit))}
              </span>
              <button
                type="button"
                data-testid="change-scale-btn"
                onClick={() =>
                  setPendingCalModal({
                    p1: currentCalibration.p1,
                    p2: currentCalibration.p2,
                    isEditExisting: true,
                  })
                }
                className="ms-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#F1F5F9] underline decoration-[#FFB300]/60 underline-offset-2 hover:text-[#FFB300] whitespace-nowrap"
              >
                {currentCalibration.cadAutoApplied ? t.cadChangeScaleBtn : t.editCalibration}
              </button>
              {project.pageCount > 1 && (
                <button
                  type="button"
                  onClick={handleCopyScaleToAllPages}
                  title={t.copyScaleToAll}
                  aria-label={t.copyScaleToAll}
                  className="rounded p-1 text-[#F1F5F9] transition-colors hover:bg-[#FFB300]/20 hover:text-[#FFB300]"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => handleClearCalibration(applyScaleToAllPages)}
                title={t.cancelScale}
                className="flex items-center gap-1 rounded border border-[#FB7185]/40 bg-[#FB7185]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/25 whitespace-nowrap"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                <span>{t.cancelScale}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {renderedPage?.cadAutoScale && (
                <button
                  type="button"
                  data-testid="cad-autoscale-btn"
                  onClick={handleApplyCadAutoScale}
                  className="flex items-center gap-1.5 rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2.5 py-1.5 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.cadScaleDetected(renderedPage.cadAutoScale.label)}</span>
                  <span className="rounded bg-[#34D399] px-1.5 py-0.5 text-[10px] font-bold text-[#0B0F14]">
                    {t.applyAutoScaleBtn}
                  </span>
                </button>
              )}

              {renderedPage?.detectedPdfScale && (
                <button
                  type="button"
                  onClick={() => handleApplyPdfRatio(renderedPage.detectedPdfScale!.ratio)}
                  className="flex items-center gap-1.5 rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2.5 py-1.5 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.autoScaleDetected(renderedPage.detectedPdfScale.label)}</span>
                  <span className="rounded bg-[#34D399] px-1.5 py-0.5 text-[10px] font-bold text-[#0B0F14]">
                    {t.applyAutoScaleBtn}
                  </span>
                </button>
              )}

              {renderedPage?.pdfPointsWidth && (
                <select
                  value=""
                  onChange={(e) => {
                    const val = Number.parseInt(e.target.value, 10);
                    if (val > 0) handleApplyPdfRatio(val);
                  }}
                  aria-label={t.pdfRatioPlaceholder}
                  className="font-mono-tabular rounded-lg border border-[#243040] bg-[#0B0F14] px-2 py-1.5 text-xs font-medium text-[#CBD5E1] outline-none hover:border-[#FFB300]/60 focus:border-[#FFB300]"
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

              <button
                type="button"
                onClick={() => {
                  setActiveTool('SCALE');
                  setDraftPoints([]);
                  setIsHintDismissed(false);
                }}
                className="flex items-center gap-1.5 rounded-lg border border-[#FFB300]/50 bg-[#FFB300]/10 px-2.5 py-1.5 text-xs font-medium text-[#FFB300] transition-colors hover:bg-[#FFB300]/20 whitespace-nowrap"
              >
                <Ruler className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.uncalibratedBanner}</span>
              </button>
            </div>
          )}
        </div>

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
            setHoveredCadElbow(null);
            setHoveredBridgeElbow(null);
            setHoveredSmartSymbol(null);
            setLiveClearanceProbe(null);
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
            <>
              <div
                ref={baseTransformRef}
                className={`pointer-events-none absolute left-0 top-0 z-0 origin-top-left ${
                  isWebGLCadActive ? 'opacity-0' : ''
                }`}
                style={{
                  width: renderedPage.width,
                  height: renderedPage.height,
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                }}
              >
                <canvas
                  ref={baseCanvasRef}
                  aria-label={project.title}
                  className={`pointer-events-none block h-full w-full ${
                    isWebGLCadActive ? '' : 'shadow-2xl'
                  }`}
                  style={
                    !isWebGLCadActive && cadDarkMode
                      ? { filter: 'invert(0.91) hue-rotate(180deg) contrast(1.06)' }
                      : undefined
                  }
                />
              </div>

              {!isWebGLCadActive &&
                visibleHdTiles.map((tile, idx) => (
                  <HdRoiTileLayer
                    key={getHdTileUid(tile)}
                    tile={tile}
                    isPrimary={idx === visibleHdTiles.length - 1}
                    cadDarkMode={cadDarkMode}
                    liveTransformRef={liveTransformRef}
                    tileWrapperRefs={hdTileWrapperRefs}
                  />
                ))}

              {project.sourceType === 'DWG' && (
                <>
                  <canvas
                    ref={webglCanvasRef}
                    data-testid="webgl-cad-canvas"
                    data-webgl-active={isWebGLCadActive ? 'true' : 'false'}
                    data-webgl-aa={
                      isWebGLCadActive && webglCtrlRef.current?.isInstancedAAActive()
                        ? 'instanced'
                        : 'basic'
                    }
                    className={`pointer-events-none absolute inset-0 z-[3] h-full w-full ${
                      isWebGLCadActive ? 'block' : 'hidden'
                    }`}
                  />
                  <canvas
                    ref={cadTextCanvasRef}
                    data-testid="cad-text-canvas"
                    className={`pointer-events-none absolute inset-0 z-[4] h-full w-full ${
                      isWebGLCadActive ? 'block' : 'hidden'
                    }`}
                  />
                </>
              )}

              <canvas
                ref={layerSpotlightCanvasRef}
                data-testid="layer-spotlight-canvas"
                data-spotlight-layer={activeSpotlightLayerIndex ?? ''}
                className="pointer-events-none absolute inset-0 z-[6] h-full w-full"
              />

              <div
                ref={stageTransformRef}
                className="pointer-events-none absolute left-0 top-0 z-[8] origin-top-left"
                style={{
                  width: renderedPage.width,
                  height: renderedPage.height,
                  transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
                }}
              >
              <svg
                width={renderedPage.width}
                height={renderedPage.height}
                viewBox={`0 0 ${renderedPage.width} ${renderedPage.height}`}
                className="pointer-events-none absolute inset-0 overflow-visible"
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
                          {renderCalloutSvg(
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

                {inspectedTarget && inspectedTarget.points.length >= 2 && (() => {
                  const W = renderedPage.width;
                  const H = renderedPage.height;
                  const pts = inspectedTarget.points;
                  const ptsStr = pts.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                  const edgeIdx = highlightedEdgeIndex;
                  const edgeP1 = edgeIdx !== null ? pts[edgeIdx] : undefined;
                  const edgeP2 =
                    edgeIdx !== null ? pts[(edgeIdx + 1) % pts.length] : undefined;
                  return (
                    <g data-testid="inspected-shape-overlay" className="pointer-events-none">
                      {inspectedTarget.closed ? (
                        <polygon
                          points={ptsStr}
                          fill="#00E5FF"
                          fillOpacity={0.1}
                          stroke="#00E5FF"
                          strokeWidth={2.8 * inv}
                          strokeDasharray={`${6 * inv} ${4 * inv}`}
                          strokeLinejoin="round"
                        />
                      ) : (
                        <polyline
                          points={ptsStr}
                          fill="none"
                          stroke="#00E5FF"
                          strokeWidth={2.8 * inv}
                          strokeDasharray={`${6 * inv} ${4 * inv}`}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                      {inspectedTarget.bridgedGaps?.map((gap, gi) => (
                        <line
                          key={`insp-gap-${gi}`}
                          x1={gap.p1.x * W}
                          y1={gap.p1.y * H}
                          x2={gap.p2.x * W}
                          y2={gap.p2.y * H}
                          stroke="#F59E0B"
                          strokeWidth={3.2 * inv}
                          strokeDasharray={`${4.5 * inv} ${3.5 * inv}`}
                          strokeLinecap="round"
                        />
                      ))}
                      {edgeP1 && edgeP2 && (
                        <line
                          data-testid="inspected-edge-highlight"
                          x1={edgeP1.x * W}
                          y1={edgeP1.y * H}
                          x2={edgeP2.x * W}
                          y2={edgeP2.y * H}
                          stroke="#FFB300"
                          strokeWidth={4.5 * inv}
                          strokeLinecap="round"
                        />
                      )}
                    </g>
                  );
                })()}

                {/* Active Confirmed Scale Reference Line with Grab Handles */}
                {currentCalibration && (() => {
                  const x1 = currentCalibration.p1.x * renderedPage.width;
                  const y1 = currentCalibration.p1.y * renderedPage.height;
                  const x2 = currentCalibration.p2.x * renderedPage.width;
                  const y2 = currentCalibration.p2.y * renderedPage.height;
                  const unitShort = t.units[currentCalibration.unit].short;
                  return (
                    <g>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#FFB300"
                        strokeWidth={(isScaleSelected ? 3.8 : 2.6) * inv}
                        strokeDasharray={`${7 * inv} ${4 * inv}`}
                      />
                      {renderEndTicksSvg(x1, y1, x2, y2, '#FFB300')}
                      {/* Outer halo + crisp inner grab handle for easy adjustment */}
                      <circle
                        cx={x1}
                        cy={y1}
                        r={(isScaleSelected ? 12 : 10) * inv}
                        fill="#FFB300"
                        fillOpacity={isScaleSelected ? 0.34 : 0.2}
                      />
                      <circle cx={x1} cy={y1} r={6 * inv} fill="#FFB300" stroke="#0B0F14" strokeWidth={1.6 * inv} />
                      <circle
                        cx={x2}
                        cy={y2}
                        r={(isScaleSelected ? 12 : 10) * inv}
                        fill="#FFB300"
                        fillOpacity={isScaleSelected ? 0.34 : 0.2}
                      />
                      <circle cx={x2} cy={y2} r={6 * inv} fill="#FFB300" stroke="#0B0F14" strokeWidth={1.6 * inv} />
                      {renderCalloutSvg(
                        (x1 + x2) / 2,
                        (y1 + y2) / 2 - 20 * inv,
                        [`REF: ${formatNumeric(currentCalibration.realLength)} ${unitShort}`],
                        '#FFB300',
                        isScaleSelected
                      )}
                    </g>
                  );
                })()}

                {/* Pending Quick Scale Line with Prominent Freely Draggable Endpoints */}
                {pendingQuickScale && (() => {
                  const x1 = pendingQuickScale.p1.x * renderedPage.width;
                  const y1 = pendingQuickScale.p1.y * renderedPage.height;
                  const x2 = pendingQuickScale.p2.x * renderedPage.width;
                  const y2 = pendingQuickScale.p2.y * renderedPage.height;
                  return (
                    <g>
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke="#FFB300"
                        strokeWidth={3.2 * inv}
                      />
                      {renderEndTicksSvg(x1, y1, x2, y2, '#FFB300')}
                      <circle cx={x1} cy={y1} r={12 * inv} fill="#FFB300" fillOpacity={0.28} stroke="#FFB300" strokeWidth={1.2 * inv} />
                      <circle cx={x1} cy={y1} r={6.5 * inv} fill="#FFB300" stroke="#0B0F14" strokeWidth={1.8 * inv} />
                      <circle cx={x2} cy={y2} r={12 * inv} fill="#FFB300" fillOpacity={0.28} stroke="#FFB300" strokeWidth={1.2 * inv} />
                      <circle cx={x2} cy={y2} r={6.5 * inv} fill="#FFB300" stroke="#0B0F14" strokeWidth={1.8 * inv} />
                    </g>
                  );
                })()}

                {/* Committed Measurements with Viewport Culling, LOD Labels, Glow Highlight & Callouts */}
                {(() => {
                  const W = renderedPage.width;
                  const H = renderedPage.height;
                  const aspect = W / Math.max(1, H);
                  const visibleItems = currentPageMeasurements.filter((m) =>
                    bulkLabelPlan.visibleItemIds.has(m.id)
                  );
                  // Render priority (selected / hovered) measurements last so their glow & callout stay on top
                  visibleItems.sort((a, b) => {
                    const pa =
                      a.id === selectedId ? 2 : a.id === activeHoveredMeasurementId ? 1 : 0;
                    const pb =
                      b.id === selectedId ? 2 : b.id === activeHoveredMeasurementId ? 1 : 0;
                    return pa - pb;
                  });

                  return visibleItems.map((item) => {
                    const selected = item.id === selectedId;
                    const hovered = item.id === activeHoveredMeasurementId;
                    const isHighlighted = selected || hovered;
                    const showDetail = bulkLabelPlan.detailIds.has(item.id);
                    const showCompactLabel =
                      !showDetail && bulkLabelPlan.compactLabelIds.has(item.id);
                    const labelOffset = bulkLabelPlan.labelOffsets[item.id];
                    const offDx = (labelOffset?.dx ?? 0) * inv;
                    const offDy = (labelOffset?.dy ?? 0) * inv;
                    const isOverviewZoom = bulkLabelPlan.zoomTier === 'OVERVIEW';
                    const savedClearancePm =
                      item.clearanceMeta &&
                      item.clearanceMeta.trueGapMm === undefined &&
                      currentCalibration &&
                      item.points.length >= 2
                        ? computePolylineMetrics(
                            [item.points[0], item.points[1]],
                            W,
                            H,
                            currentCalibration,
                            displayUnit,
                            language
                          )
                        : null;
                    const savedClearanceGapMm =
                      item.clearanceMeta?.trueGapMm !== undefined
                        ? item.clearanceMeta.trueGapMm
                        : savedClearancePm?.calibrated
                          ? convertLength(savedClearancePm.totalValue, displayUnit, 'mm')
                          : undefined;
                    const savedClearanceEval =
                      item.clearanceMeta && savedClearanceGapMm !== undefined
                        ? evaluateClearanceStatus(savedClearanceGapMm, minClearanceMm)
                        : null;
                    const savedClearanceStyle = savedClearanceEval
                      ? getClearanceStatusStyle(savedClearanceEval.status)
                      : null;
                    const strokeColor =
                      savedClearanceStyle
                        ? savedClearanceStyle.stroke
                        : item.color ||
                          (item.type === 'CURVE' ? '#34D399' : TOOL_COLORS[item.type]);
                    const baseW = item.strokeWidth ?? 2.2;
                    const strokeW = (isHighlighted ? baseW + 1.4 : baseW) * inv;
                    const haloW = strokeW + 6 * inv;

                    if (item.type === 'AREA' && item.points.length >= 3) {
                      const ptsStr = item.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                      const areaCurves = item.ductMeta?.segmentCurves;
                      const hasAreaCurves = Boolean(
                        areaCurves?.some((c) => c.kind === 'ELBOW_ARC' && c.apex)
                      );
                      const areaCurvePath = hasAreaCurves
                        ? buildSvgPathWithCurves(
                            [...item.points, item.points[0]],
                            areaCurves,
                            W,
                            H
                          )
                        : null;
                      if (!showDetail && !showCompactLabel) {
                        return (
                          <g key={item.id}>
                            {areaCurvePath ? (
                              <path
                                d={`${areaCurvePath} Z`}
                                fill={strokeColor}
                                fillOpacity={0.16}
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                              />
                            ) : (
                              <polygon
                                points={ptsStr}
                                fill={strokeColor}
                                fillOpacity={0.16}
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                              />
                            )}
                          </g>
                        );
                      }
                      const metrics = computePolygonMetrics(
                        item.points,
                        W,
                        H,
                        currentCalibration,
                        displayUnit,
                        language,
                        areaCurves
                      );
                      if (showCompactLabel) {
                        return (
                          <g key={item.id}>
                            {areaCurvePath ? (
                              <path
                                d={`${areaCurvePath} Z`}
                                fill={strokeColor}
                                fillOpacity={0.16}
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                              />
                            ) : (
                              <polygon
                                points={ptsStr}
                                fill={strokeColor}
                                fillOpacity={0.16}
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                              />
                            )}
                            {renderCalloutSvg(
                              metrics.centroid.x * W + offDx,
                              metrics.centroid.y * H + offDy,
                              [metrics.areaText],
                              strokeColor,
                              false,
                              0.84
                            )}
                          </g>
                        );
                      }
                      const lines = item.label.trim()
                        ? [item.label.trim(), metrics.areaText, `P: ${metrics.perimeterText}`]
                        : [metrics.areaText, `P: ${metrics.perimeterText}`];

                      return (
                        <g key={item.id}>
                          {isHighlighted &&
                            (areaCurvePath ? (
                              <path
                                d={`${areaCurvePath} Z`}
                                fill="none"
                                stroke={strokeColor}
                                strokeOpacity={0.34}
                                strokeWidth={haloW}
                                strokeLinejoin="round"
                              />
                            ) : (
                              <polygon
                                points={ptsStr}
                                fill="none"
                                stroke={strokeColor}
                                strokeOpacity={0.34}
                                strokeWidth={haloW}
                                strokeLinejoin="round"
                              />
                            ))}
                          {areaCurvePath ? (
                            <path
                              d={`${areaCurvePath} Z`}
                              fill={strokeColor}
                              fillOpacity={isHighlighted ? 0.28 : 0.16}
                              stroke={strokeColor}
                              strokeWidth={strokeW}
                            />
                          ) : (
                            <polygon
                              points={ptsStr}
                              fill={strokeColor}
                              fillOpacity={isHighlighted ? 0.28 : 0.16}
                              stroke={strokeColor}
                              strokeWidth={strokeW}
                            />
                          )}
                          {showSegmentLengths && (!isOverviewZoom || isHighlighted) &&
                            item.points.map((p, idx) => {
                              const next = item.points[(idx + 1) % item.points.length];
                              const seg = formatDistanceLabel(
                                p,
                                next,
                                W,
                                H,
                                currentCalibration,
                                displayUnit,
                                language
                              );
                              const mx = ((p.x + next.x) / 2) * W;
                              const my = ((p.y + next.y) / 2) * H;
                              const dx = mx - metrics.centroid.x * W;
                              const dy = my - metrics.centroid.y * H;
                              const distToCenter = Math.hypot(dx, dy) || 1;
                              const outX = mx + (dx / distToCenter) * 12 * inv;
                              const outY = my + (dy / distToCenter) * 12 * inv;
                              return (
                                <React.Fragment key={`seg-${idx}`}>
                                  {renderCalloutSvg(
                                    outX,
                                    outY,
                                    [seg.text],
                                    strokeColor,
                                    false,
                                    0.85
                                  )}
                                </React.Fragment>
                              );
                            })}
                          {item.points.map((p, idx) => {
                            const isPtFocused =
                              focusedVertex?.scope === 'MEASUREMENT' &&
                              focusedVertex.itemId === item.id &&
                              focusedVertex.vertexIndex === idx;
                            return (
                              <g key={idx}>
                                {isPtFocused && (
                                  <circle
                                    cx={p.x * W}
                                    cy={p.y * H}
                                    r={10.5 * inv}
                                    fill="#00E5FF"
                                    fillOpacity={0.28}
                                    stroke="#00E5FF"
                                    strokeWidth={1.5 * inv}
                                  />
                                )}
                                <circle
                                  cx={p.x * W}
                                  cy={p.y * H}
                                  r={(isPtFocused ? 6.8 : isHighlighted ? 6.5 : 4.5) * inv}
                                  fill={isPtFocused ? '#00E5FF' : strokeColor}
                                  stroke="#0B0F14"
                                  strokeWidth={1.5 * inv}
                                />
                              </g>
                            );
                          })}
                          {renderCalloutSvg(
                            metrics.centroid.x * W + offDx,
                            metrics.centroid.y * H + offDy,
                            lines,
                            strokeColor,
                            isHighlighted
                          )}
                        </g>
                      );
                    }

                    if (item.type === 'DISTANCE' && item.points.length >= 2) {
                      const liveRenderDuctMeta =
                        item.id === editingDuctMeasurementId && editingLiveDuctMeta
                          ? editingLiveDuctMeta
                          : item.ductMeta;
                      const itemCurves = liveRenderDuctMeta?.segmentCurves ?? item.segmentCurves;
                      const hasItemArcCurves = Boolean(
                        itemCurves?.some((c) => c.kind === 'ELBOW_ARC' && c.apex)
                      );
                      const curvedSvgPath = hasItemArcCurves
                        ? buildSvgPathWithCurves(item.points, itemCurves, W, H)
                        : null;
                      const savedSectionsRes = liveRenderDuctMeta
                        ? resolveRunSectionsWithElevations(
                            item.points,
                            liveRenderDuctMeta,
                            currentCalibration,
                            W / Math.max(1, H)
                          )
                        : null;
                      const savedFallbackW =
                        liveRenderDuctMeta?.shape === 'ROUND' ||
                        liveRenderDuctMeta?.shape === 'FLEX'
                          ? (liveRenderDuctMeta?.diameterMm ?? liveRenderDuctMeta?.widthMm)
                          : (liveRenderDuctMeta?.widthMm ?? liveRenderDuctMeta?.diameterMm);
                      const savedSegWidthsMm =
                        savedSectionsRes?.sections && savedSectionsRes.sections.length > 0
                          ? resolveDoubleWallSegmentStartWidths(
                              savedSectionsRes.sections,
                              itemCurves,
                              savedFallbackW
                            )
                          : resolveDoubleWallSegmentStartWidthsFromMeta(
                              Math.max(0, item.points.length - 1),
                              liveRenderDuctMeta
                            );
                      const doubleWallData = liveRenderDuctMeta
                        ? buildDoubleWallDuctSvgData(
                            item.points,
                            itemCurves,
                            liveRenderDuctMeta.widthMm,
                            liveRenderDuctMeta.diameterMm,
                            liveRenderDuctMeta.shape,
                            currentCalibration,
                            W,
                            H,
                            savedSegWidthsMm
                          )
                        : null;
                      const doubleWallNode = doubleWallData ? (
                        <g data-testid="saved-double-wall-casing" pointerEvents="none">
                          <path
                            d={doubleWallData.casingPolygonPath}
                            fill={strokeColor}
                            fillOpacity={isHighlighted ? 0.2 : 0.12}
                            stroke="none"
                          />
                          <path
                            d={doubleWallData.leftWallPath}
                            fill="none"
                            stroke={strokeColor}
                            strokeOpacity={isHighlighted ? 0.92 : 0.72}
                            strokeWidth={Math.max(1.1 * inv, strokeW * 0.72)}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                          <path
                            d={doubleWallData.rightWallPath}
                            fill="none"
                            stroke={strokeColor}
                            strokeOpacity={isHighlighted ? 0.92 : 0.72}
                            strokeWidth={Math.max(1.1 * inv, strokeW * 0.72)}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                          />
                        </g>
                      ) : null;

                      const focusedSavedCurve =
                        item.id === editingDuctMeasurementId &&
                        focusedDuctSegmentIndex !== null &&
                        focusedDuctSegmentIndex >= 0 &&
                        focusedDuctSegmentIndex + 1 < item.points.length
                          ? itemCurves?.find((c) => c.segmentIndex === focusedDuctSegmentIndex)
                          : undefined;
                      const focusedSavedSegmentNode =
                        item.id === editingDuctMeasurementId &&
                        focusedDuctSegmentIndex !== null &&
                        focusedDuctSegmentIndex >= 0 &&
                        focusedDuctSegmentIndex + 1 < item.points.length ? (
                          focusedSavedCurve?.kind === 'ELBOW_ARC' && focusedSavedCurve.apex ? (
                            <path
                              data-testid="saved-focused-segment-highlight"
                              d={buildSvgPathWithCurves(
                                [
                                  item.points[focusedDuctSegmentIndex],
                                  item.points[focusedDuctSegmentIndex + 1],
                                ],
                                [{ ...focusedSavedCurve, segmentIndex: 0 }],
                                W,
                                H
                              )}
                              fill="none"
                              stroke="#00E5FF"
                              strokeOpacity={0.65}
                              strokeWidth={11 * inv}
                              strokeLinecap="round"
                            />
                          ) : (
                            <line
                              data-testid="saved-focused-segment-highlight"
                              x1={item.points[focusedDuctSegmentIndex].x * W}
                              y1={item.points[focusedDuctSegmentIndex].y * H}
                              x2={item.points[focusedDuctSegmentIndex + 1].x * W}
                              y2={item.points[focusedDuctSegmentIndex + 1].y * H}
                              stroke="#00E5FF"
                              strokeOpacity={0.65}
                              strokeWidth={11 * inv}
                              strokeLinecap="round"
                            />
                          )
                        ) : null;

                      if (!showDetail && !showCompactLabel) {
                        if (curvedSvgPath) {
                          return (
                            <g key={item.id}>
                              {doubleWallNode}
                              {focusedSavedSegmentNode}
                              <path
                                d={curvedSvgPath}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                            </g>
                          );
                        }
                        if (item.points.length > 2) {
                          const ptsStr = item.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                          return (
                            <g key={item.id}>
                              {doubleWallNode}
                              {focusedSavedSegmentNode}
                              <polyline
                                points={ptsStr}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                            </g>
                          );
                        }
                        return (
                          <g key={item.id}>
                            {doubleWallNode}
                            {focusedSavedSegmentNode}
                            <line
                              x1={item.points[0].x * W}
                              y1={item.points[0].y * H}
                              x2={item.points[1].x * W}
                              y2={item.points[1].y * H}
                              stroke={strokeColor}
                              strokeWidth={strokeW}
                            />
                          </g>
                        );
                      }
                      const polyMetrics = computePolylineMetrics(
                        item.points,
                        W,
                        H,
                        currentCalibration,
                        displayUnit,
                        language,
                        itemCurves
                      );
                      if (showCompactLabel) {
                        if (curvedSvgPath) {
                          return (
                            <g key={item.id}>
                              {doubleWallNode}
                              {focusedSavedSegmentNode}
                              <path
                                d={curvedSvgPath}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                              {renderCalloutSvg(
                                polyMetrics.labelAnchor.x * W + offDx,
                                polyMetrics.labelAnchor.y * H - 14 * inv + offDy,
                                [polyMetrics.text],
                                strokeColor,
                                false,
                                0.82
                              )}
                            </g>
                          );
                        }
                        if (item.points.length > 2) {
                          const ptsStr = item.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                          return (
                            <g key={item.id}>
                              {doubleWallNode}
                              {focusedSavedSegmentNode}
                              <polyline
                                points={ptsStr}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                              {renderCalloutSvg(
                                polyMetrics.labelAnchor.x * W + offDx,
                                polyMetrics.labelAnchor.y * H - 14 * inv + offDy,
                                [polyMetrics.text],
                                strokeColor,
                                false,
                                0.82
                              )}
                            </g>
                          );
                        }
                        const x1 = item.points[0].x * W;
                        const y1 = item.points[0].y * H;
                        const x2 = item.points[1].x * W;
                        const y2 = item.points[1].y * H;
                        const compactClearanceText = savedClearanceEval
                          ? savedClearanceEval.status === 'CLASH'
                            ? `${polyMetrics.text} · ✕ ${t.clearanceClashLabel}`
                            : savedClearanceEval.status === 'WARN'
                              ? `${polyMetrics.text} · ⚠ ${t.clearanceWarnLabel}`
                              : `${polyMetrics.text} · ✓ ${t.clearancePassLabel}`
                          : polyMetrics.text;
                        return (
                          <g key={item.id}>
                            {doubleWallNode}
                            {focusedSavedSegmentNode}
                            <line
                              x1={x1}
                              y1={y1}
                              x2={x2}
                              y2={y2}
                              stroke={strokeColor}
                              strokeWidth={strokeW}
                              strokeDasharray={
                                item.clearanceMeta ? `${5.5 * inv} ${3 * inv}` : undefined
                              }
                            />
                            {renderCalloutSvg(
                              (x1 + x2) / 2 + offDx,
                              (y1 + y2) / 2 - 14 * inv + offDy,
                              [compactClearanceText],
                              strokeColor,
                              false,
                              0.82
                            )}
                          </g>
                        );
                      }
                      if (item.points.length > 2 || curvedSvgPath) {
                        const ptsStr = item.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                        const firstP = item.points[0];
                        const secondP = item.points[1];
                        const prevLastP = item.points[item.points.length - 2];
                        const lastP = item.points[item.points.length - 1];
                        const segCountLabel = `${item.points.length - 1} ${
                          language === 'ar' ? 'أضلاع' : 'segs'
                        }`;
                        const lines = item.label.trim()
                          ? [item.label.trim(), `${polyMetrics.text} (${segCountLabel})`]
                          : [`${polyMetrics.text} · ${segCountLabel}`];
                        return (
                          <g key={item.id}>
                            {doubleWallNode}
                            {focusedSavedSegmentNode}
                            {isHighlighted &&
                              (curvedSvgPath ? (
                                <path
                                  d={curvedSvgPath}
                                  fill="none"
                                  stroke={strokeColor}
                                  strokeOpacity={0.34}
                                  strokeWidth={haloW}
                                  strokeLinejoin="round"
                                  strokeLinecap="round"
                                />
                              ) : (
                                <polyline
                                  points={ptsStr}
                                  fill="none"
                                  stroke={strokeColor}
                                  strokeOpacity={0.34}
                                  strokeWidth={haloW}
                                  strokeLinejoin="round"
                                  strokeLinecap="round"
                                />
                              ))}
                            {curvedSvgPath ? (
                              <path
                                d={curvedSvgPath}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                            ) : (
                              <polyline
                                points={ptsStr}
                                fill="none"
                                stroke={strokeColor}
                                strokeWidth={strokeW}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                            )}
                            {renderEndTicksSvg(
                              firstP.x * W,
                              firstP.y * H,
                              secondP.x * W,
                              secondP.y * H,
                              strokeColor
                            )}
                            {renderEndTicksSvg(
                              prevLastP.x * W,
                              prevLastP.y * H,
                              lastP.x * W,
                              lastP.y * H,
                              strokeColor
                            )}
                            {(!isOverviewZoom || isHighlighted) &&
                              (showSegmentLengths ||
                                Boolean(
                                  item.ductMeta?.segments?.some(
                                    (s) =>
                                      s.name ||
                                      s.info ||
                                      s.widthMm ||
                                      s.heightMm ||
                                      s.diameterMm ||
                                      s.shape
                                  ) ||
                                    savedSectionsRes?.sections.some((s) => s.isReducer || s.isOffset)
                                )) &&
                              polyMetrics.segmentDistances.map((segDist, idx) => {
                                const segSpec = item.ductMeta?.segments?.find(
                                  (s) => s.segmentIndex === idx
                                );
                                const segRes = savedSectionsRes?.sections[idx];
                                const prevSegRes =
                                  idx > 0 ? savedSectionsRes?.sections[idx - 1] : undefined;
                                const segCurve = itemCurves?.find((c) => c.segmentIndex === idx);
                                const segDisp = item.ductMeta
                                  ? resolveDuctSegmentDisplayNameAndInfo({
                                      segmentIndex: idx,
                                      spec: segSpec,
                                      section: segRes,
                                      prevSection: prevSegRes,
                                      curve: segCurve,
                                      language,
                                      dimUnit: ductDimUnit,
                                    })
                                  : null;
                                let segLines: string[] = [];
                                if (
                                  segDisp &&
                                  (segDisp.kind === 'REDUCER' ||
                                    segDisp.kind === 'OFFSET' ||
                                    segSpec?.name?.trim() ||
                                    segSpec?.info?.trim())
                                ) {
                                  segLines = [segDisp.displayName];
                                  const infoLine =
                                    segDisp.displayInfo ||
                                    (showSegmentLengths ? segDist.text : '');
                                  if (infoLine) segLines.push(infoLine);
                                } else if (segRes?.hasOverride && segRes.sizeText !== '—') {
                                  const sizeLine = [
                                    segRes.sizeText,
                                    showSegmentLengths ? segDist.text : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · ');
                                  if (sizeLine) segLines = [sizeLine];
                                } else if (showSegmentLengths) {
                                  segLines = [segDist.text];
                                }
                                if (segLines.length === 0) return null;
                                const a = item.points[idx];
                                const b = item.points[idx + 1];
                                const ax = a.x * W;
                                const ay = a.y * H;
                                const bx = b.x * W;
                                const by = b.y * H;
                                const sdx = bx - ax;
                                const sdy = by - ay;
                                const sLen = Math.hypot(sdx, sdy) || 1;
                                let nx = -sdy / sLen;
                                let ny = sdx / sLen;
                                if (ny > 0) {
                                  nx = -nx;
                                  ny = -ny;
                                }
                                return (
                                  <React.Fragment key={`pl-seg-${idx}`}>
                                    {renderCalloutSvg(
                                      (ax + bx) / 2 + nx * 14 * inv,
                                      (ay + by) / 2 + ny * 14 * inv,
                                      segLines,
                                      strokeColor,
                                      false,
                                      0.85
                                    )}
                                  </React.Fragment>
                                );
                              })}
                            {item.points.map((p, idx) => {
                              const isPtFocused =
                                focusedVertex?.scope === 'MEASUREMENT' &&
                                focusedVertex.itemId === item.id &&
                                focusedVertex.vertexIndex === idx;
                              const savedEv = item.ductMeta?.events?.find(
                                (ev) => ev.vertexIndex === idx
                              );
                              const isSavedElbow = Boolean(
                                savedEv &&
                                  (savedEv.fittingType === 'ELBOW_30' ||
                                    savedEv.fittingType === 'ELBOW_45' ||
                                    savedEv.fittingType === 'ELBOW_60' ||
                                    savedEv.fittingType === 'ELBOW_90' ||
                                    savedEv.fittingType === 'ELBOW_ARC')
                              );
                              return (
                                <g key={idx}>
                                  {(isPtFocused || isSavedElbow) && (
                                    <circle
                                      cx={p.x * W}
                                      cy={p.y * H}
                                      r={(isPtFocused ? 10.5 : 8.8) * inv}
                                      fill={isPtFocused ? '#00E5FF' : '#34D399'}
                                      fillOpacity={isPtFocused ? 0.28 : 0.2}
                                      stroke={isPtFocused ? '#00E5FF' : '#34D399'}
                                      strokeWidth={1.5 * inv}
                                    />
                                  )}
                                  <circle
                                    cx={p.x * W}
                                    cy={p.y * H}
                                    r={(isPtFocused ? 6.8 : isSavedElbow ? 5.6 : isHighlighted ? 6.2 : 4.2) * inv}
                                    fill={isPtFocused ? '#00E5FF' : isSavedElbow ? '#34D399' : strokeColor}
                                    stroke="#0B0F14"
                                    strokeWidth={1.5 * inv}
                                  />
                                </g>
                              );
                            })}
                            {selected &&
                              item.points.slice(0, -1).map((p, idx) => {
                                const next = item.points[idx + 1];
                                const curveMatch = itemCurves?.find((c) => c.segmentIndex === idx);
                                if (curveMatch?.kind === 'ELBOW_ARC' && curveMatch.apex) {
                                  return (
                                    <circle
                                      key={`apex-${idx}`}
                                      cx={curveMatch.apex.x * W}
                                      cy={curveMatch.apex.y * H}
                                      r={6 * inv}
                                      fill="#34D399"
                                      stroke="#0B0F14"
                                      strokeWidth={1.5 * inv}
                                    />
                                  );
                                }
                                return (
                                  <circle
                                    key={`mid-${idx}`}
                                    cx={((p.x + next.x) * 0.5) * W}
                                    cy={((p.y + next.y) * 0.5) * H}
                                    r={4.2 * inv}
                                    fill="#0B0F14"
                                    stroke={strokeColor}
                                    strokeWidth={1.4 * inv}
                                    strokeOpacity={0.85}
                                  />
                                );
                              })}
                            {isHighlighted &&
                              item.ductMeta?.events?.map((ev) => {
                                if (ev.fittingType === 'NONE') return null;
                                const vp = item.points[ev.vertexIndex];
                                if (!vp) return null;
                                const adjSecIdx = Math.max(
                                  0,
                                  Math.min(Math.max(0, item.points.length - 2), ev.vertexIndex - 1)
                                );
                                const evDisp = resolveDuctVertexFittingDisplayNameAndInfo({
                                  event: ev,
                                  section: savedSectionsRes?.sections[adjSecIdx],
                                  baseMeta: item.ductMeta,
                                  language,
                                  dimUnit: ductDimUnit,
                                });
                                const tagLines = evDisp.displayInfo
                                  ? [evDisp.displayName, evDisp.displayInfo]
                                  : evDisp.displayName
                                    ? [evDisp.displayName]
                                    : [];
                                if (tagLines.length === 0) return null;
                                return (
                                  <React.Fragment key={`saved-ev-${ev.vertexIndex}`}>
                                    {renderCalloutSvg(
                                      vp.x * W,
                                      vp.y * H + 18 * inv,
                                      tagLines,
                                      '#34D399',
                                      false,
                                      0.8
                                    )}
                                  </React.Fragment>
                                );
                              })}
                            {renderCalloutSvg(
                              polyMetrics.labelAnchor.x * W + offDx,
                              polyMetrics.labelAnchor.y * H - 20 * inv + offDy,
                              lines,
                              strokeColor,
                              isHighlighted
                            )}
                          </g>
                        );
                      }

                      const x1 = item.points[0].x * W;
                      const y1 = item.points[0].y * H;
                      const x2 = item.points[1].x * W;
                      const y2 = item.points[1].y * H;
                      const dx = x2 - x1;
                      const dy = y2 - y1;
                      const segLen = Math.hypot(dx, dy) || 1;
                      let nx = -dy / segLen;
                      let ny = dx / segLen;
                      if (ny > 0) {
                        nx = -nx;
                        ny = -ny;
                      }
                      const offsetPx = 18 * inv;
                      const lx = (x1 + x2) / 2 + nx * offsetPx + offDx;
                      const ly = (y1 + y2) / 2 + ny * offsetPx + offDy;
                      const clearanceStatusLine = savedClearanceEval
                        ? savedClearanceEval.status === 'CLASH'
                          ? `✕ ${t.clearanceClashLabel}${savedClearanceEval.deficitMm ? ` (-${savedClearanceEval.deficitMm}mm)` : ''}`
                          : savedClearanceEval.status === 'WARN'
                            ? `⚠ ${t.clearanceWarnLabel}`
                            : savedClearanceEval.status === 'PASS'
                              ? `✓ ${t.clearancePassLabel}`
                              : null
                        : null;
                      const lines = item.label.trim()
                        ? [
                            item.label.trim(),
                            clearanceStatusLine
                              ? `${polyMetrics.text} · ${clearanceStatusLine}`
                              : polyMetrics.text,
                          ]
                        : [
                            clearanceStatusLine
                              ? `${polyMetrics.text} · ${clearanceStatusLine}`
                              : polyMetrics.text,
                          ];
                      const isP0Focused =
                        focusedVertex?.scope === 'MEASUREMENT' &&
                        focusedVertex.itemId === item.id &&
                        focusedVertex.vertexIndex === 0;
                      const isP1Focused =
                        focusedVertex?.scope === 'MEASUREMENT' &&
                        focusedVertex.itemId === item.id &&
                        focusedVertex.vertexIndex === 1;
                      return (
                        <g key={item.id}>
                          {doubleWallNode}
                          {focusedSavedSegmentNode}
                          {isHighlighted && (
                            <line
                              x1={x1}
                              y1={y1}
                              x2={x2}
                              y2={y2}
                              stroke={strokeColor}
                              strokeOpacity={0.34}
                              strokeWidth={haloW}
                              strokeLinecap="round"
                            />
                          )}
                          <line
                            x1={x1}
                            y1={y1}
                            x2={x2}
                            y2={y2}
                            stroke={strokeColor}
                            strokeWidth={strokeW}
                            strokeDasharray={
                              item.clearanceMeta ? `${5.5 * inv} ${3 * inv}` : undefined
                            }
                          />
                          {renderEndTicksSvg(x1, y1, x2, y2, strokeColor)}
                          {isP0Focused && (
                            <circle
                              cx={x1}
                              cy={y1}
                              r={10.5 * inv}
                              fill="#00E5FF"
                              fillOpacity={0.28}
                              stroke="#00E5FF"
                              strokeWidth={1.5 * inv}
                            />
                          )}
                          <circle
                            cx={x1}
                            cy={y1}
                            r={(isP0Focused ? 6.8 : isHighlighted ? 6.5 : 4.5) * inv}
                            fill={isP0Focused ? '#00E5FF' : strokeColor}
                            stroke="#0B0F14"
                            strokeWidth={1.5 * inv}
                          />
                          {isP1Focused && (
                            <circle
                              cx={x2}
                              cy={y2}
                              r={10.5 * inv}
                              fill="#00E5FF"
                              fillOpacity={0.28}
                              stroke="#00E5FF"
                              strokeWidth={1.5 * inv}
                            />
                          )}
                          <circle
                            cx={x2}
                            cy={y2}
                            r={(isP1Focused ? 6.8 : isHighlighted ? 6.5 : 4.5) * inv}
                            fill={isP1Focused ? '#00E5FF' : strokeColor}
                            stroke="#0B0F14"
                            strokeWidth={1.5 * inv}
                          />
                          {selected && (
                            <circle
                              cx={(x1 + x2) / 2}
                              cy={(y1 + y2) / 2}
                              r={4.2 * inv}
                              fill="#0B0F14"
                              stroke={strokeColor}
                              strokeWidth={1.4 * inv}
                            />
                          )}
                          {renderCalloutSvg(lx, ly, lines, strokeColor, isHighlighted)}
                        </g>
                      );
                    }

                    if (item.type === 'ANGLE' && item.points.length >= 3) {
                      const [p1, vertex, p2] = item.points;
                      const x1 = p1.x * W;
                      const y1 = p1.y * H;
                      const vx = vertex.x * W;
                      const vy = vertex.y * H;
                      const x2 = p2.x * W;
                      const y2 = p2.y * H;

                      const a1 = Math.atan2(y1 - vy, x1 - vx);
                      const a2 = Math.atan2(y2 - vy, x2 - vx);
                      let diff = a2 - a1;
                      while (diff > Math.PI) diff -= 2 * Math.PI;
                      while (diff < -Math.PI) diff += 2 * Math.PI;
                      const r = Math.min(
                        36 * inv,
                        Math.hypot(x1 - vx, y1 - vy) * 0.45,
                        Math.hypot(x2 - vx, y2 - vy) * 0.45
                      );
                      const endA = a1 + diff;
                      const sx = vx + Math.cos(a1) * r;
                      const sy = vy + Math.sin(a1) * r;
                      const ex = vx + Math.cos(endA) * r;
                      const ey = vy + Math.sin(endA) * r;
                      const sweepFlag = diff >= 0 ? 1 : 0;
                      const deg = computeAngleDegrees(p1, vertex, p2, aspect);
                      const midA = a1 + diff / 2;
                      const labelDist = Math.max(46 * inv, r + 24 * inv);
                      const lines = item.label.trim()
                        ? [item.label.trim(), `${deg.toFixed(1)}°`]
                        : [`${deg.toFixed(1)}°`];

                      return (
                        <g key={item.id}>
                          {isHighlighted && (
                            <polyline
                              points={`${x1},${y1} ${vx},${vy} ${x2},${y2}`}
                              fill="none"
                              stroke={strokeColor}
                              strokeOpacity={0.34}
                              strokeWidth={haloW}
                              strokeLinejoin="round"
                            />
                          )}
                          {r > 2 && (
                            <path
                              d={`M ${vx} ${vy} L ${sx} ${sy} A ${r} ${r} 0 0 ${sweepFlag} ${ex} ${ey} Z`}
                              fill={strokeColor}
                              fillOpacity={0.22}
                            />
                          )}
                          {r > 2 && (
                            <path
                              d={`M ${sx} ${sy} A ${r} ${r} 0 0 ${sweepFlag} ${ex} ${ey}`}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={1.8 * inv}
                            />
                          )}
                          <polyline
                            points={`${x1},${y1} ${vx},${vy} ${x2},${y2}`}
                            fill="none"
                            stroke={strokeColor}
                            strokeWidth={strokeW}
                            strokeLinejoin="round"
                          />
                          {[
                            [x1, y1],
                            [vx, vy],
                            [x2, y2],
                          ].map(([px, py], i) => {
                            const isPtFocused =
                              focusedVertex?.scope === 'MEASUREMENT' &&
                              focusedVertex.itemId === item.id &&
                              focusedVertex.vertexIndex === i;
                            return (
                              <g key={i}>
                                {isPtFocused && (
                                  <circle
                                    cx={px}
                                    cy={py}
                                    r={10.5 * inv}
                                    fill="#00E5FF"
                                    fillOpacity={0.28}
                                    stroke="#00E5FF"
                                    strokeWidth={1.5 * inv}
                                  />
                                )}
                                <circle
                                  cx={px}
                                  cy={py}
                                  r={(isPtFocused ? 6.8 : isHighlighted ? 6.5 : 4.5) * inv}
                                  fill={isPtFocused ? '#00E5FF' : strokeColor}
                                  stroke="#0B0F14"
                                  strokeWidth={1.5 * inv}
                                />
                              </g>
                            );
                          })}
                          {(showDetail || showCompactLabel) &&
                            renderCalloutSvg(
                              vx + Math.cos(midA) * labelDist + offDx,
                              vy + Math.sin(midA) * labelDist + offDy,
                              showCompactLabel ? [`${deg.toFixed(1)}°`] : lines,
                              strokeColor,
                              isHighlighted
                            )}
                        </g>
                      );
                    }

                    if (item.type === 'NOTE' && item.points.length >= 1) {
                      const px = item.points[0].x * W;
                      const py = item.points[0].y * H;
                      const rawText = item.label.trim() || t.typeNames.NOTE;
                      const maxNoteChars = viewportSize.width < 640 ? 24 : 38;
                      const text =
                        rawText.length > maxNoteChars
                          ? `${rawText.slice(0, maxNoteChars - 1)}…`
                          : rawText;
                      return (
                        <g key={item.id}>
                          <circle
                            cx={px}
                            cy={py}
                            r={(isHighlighted ? 7 : 5.5) * inv}
                            fill={strokeColor}
                            stroke="#0B0F14"
                            strokeWidth={1.8 * inv}
                          />
                          {(showDetail || showCompactLabel) &&
                            renderCalloutSvg(
                              px + offDx,
                              py - 24 * inv + offDy,
                              [text],
                              strokeColor,
                              isHighlighted
                            )}
                        </g>
                      );
                    }

                    if (item.type === 'CURVE' && item.points.length >= 2) {
                      const aspect = W / Math.max(1, H);
                      const cm = computeCurveMeasurementMetrics(
                        item,
                        W,
                        H,
                        currentCalibration,
                        displayUnit,
                        language
                      );
                      const isClosedCircle = Boolean(item.curveMeta?.closed);
                      const isManualThreePt =
                        item.points.length === 3 &&
                        (!item.curveMeta ||
                          (item.curveMeta.kind === 'ARC' &&
                            item.curveMeta.lengthIso === undefined));
                      const manualArc = isManualThreePt
                        ? computeArcFromThreePoints(
                            item.points[0],
                            item.points[1],
                            item.points[2],
                            aspect
                          )
                        : null;
                      const curveSvgPath =
                        manualArc && manualArc.valid
                          ? `M ${item.points[0].x * W} ${item.points[0].y * H} A ${
                              (manualArc.radiusIso / aspect) * W
                            } ${manualArc.radiusIso * H} 0 ${manualArc.largeArcFlag} ${
                              manualArc.sweepFlag
                            } ${item.points[2].x * W} ${item.points[2].y * H}`
                          : null;
                      const ptsStr = item.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                      const centerX = cm.centerNorm.x * W;
                      const centerY = cm.centerNorm.y * H;
                      const spokeTarget =
                        item.points[isManualThreePt ? 1 : Math.floor(item.points.length / 2)] ??
                        item.points[0];
                      const badgeLines = formatRadialMeasurementBadgeLines(cm, {
                        title: item.label.trim() || undefined,
                        compact: showCompactLabel,
                        closed: isClosedCircle,
                        language,
                      });
                      const handlePoints = isManualThreePt
                        ? item.points
                        : [item.points[0], item.points[item.points.length - 1]];

                      return (
                        <g key={item.id} data-testid={`saved-curve-${item.id}`}>
                          {isHighlighted &&
                            (curveSvgPath ? (
                              <path
                                d={curveSvgPath}
                                fill="none"
                                stroke={strokeColor}
                                strokeOpacity={0.32}
                                strokeWidth={haloW}
                                strokeLinecap="round"
                              />
                            ) : isClosedCircle ? (
                              <polygon
                                points={ptsStr}
                                fill="none"
                                stroke={strokeColor}
                                strokeOpacity={0.32}
                                strokeWidth={haloW}
                                strokeLinejoin="round"
                              />
                            ) : (
                              <polyline
                                points={ptsStr}
                                fill="none"
                                stroke={strokeColor}
                                strokeOpacity={0.32}
                                strokeWidth={haloW}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            ))}
                          {curveSvgPath ? (
                            <path
                              d={curveSvgPath}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={strokeW}
                              strokeLinecap="round"
                            />
                          ) : isClosedCircle ? (
                            <polygon
                              points={ptsStr}
                              fill={strokeColor}
                              fillOpacity={isHighlighted ? 0.16 : 0.08}
                              stroke={strokeColor}
                              strokeWidth={strokeW}
                              strokeLinejoin="round"
                            />
                          ) : (
                            <polyline
                              points={ptsStr}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={strokeW}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                          {(showDetail || isHighlighted) && cm.radiusValue !== undefined && spokeTarget && (
                            <>
                              <line
                                x1={centerX}
                                y1={centerY}
                                x2={spokeTarget.x * W}
                                y2={spokeTarget.y * H}
                                stroke={strokeColor}
                                strokeOpacity={0.65}
                                strokeWidth={1.3 * inv}
                                strokeDasharray={`${4 * inv} ${3 * inv}`}
                              />
                              <line
                                x1={centerX - 4.5 * inv}
                                y1={centerY}
                                x2={centerX + 4.5 * inv}
                                y2={centerY}
                                stroke={strokeColor}
                                strokeWidth={1.4 * inv}
                              />
                              <line
                                x1={centerX}
                                y1={centerY - 4.5 * inv}
                                x2={centerX}
                                y2={centerY + 4.5 * inv}
                                stroke={strokeColor}
                                strokeWidth={1.4 * inv}
                              />
                            </>
                          )}
                          {(showDetail || isHighlighted) &&
                            handlePoints.map((p, idx) => {
                              const realIdx = isManualThreePt
                                ? idx
                                : idx === 0
                                  ? 0
                                  : item.points.length - 1;
                              const isPtFocused =
                                focusedVertex?.scope === 'MEASUREMENT' &&
                                focusedVertex.itemId === item.id &&
                                focusedVertex.vertexIndex === realIdx;
                              return (
                                <g key={realIdx}>
                                  {isPtFocused && (
                                    <circle
                                      cx={p.x * W}
                                      cy={p.y * H}
                                      r={10 * inv}
                                      fill="#00E5FF"
                                      fillOpacity={0.26}
                                      stroke="#00E5FF"
                                      strokeWidth={1.5 * inv}
                                    />
                                  )}
                                  <circle
                                    cx={p.x * W}
                                    cy={p.y * H}
                                    r={(isPtFocused ? 6.5 : isHighlighted ? 6 : 4.2) * inv}
                                    fill={isPtFocused ? '#00E5FF' : strokeColor}
                                    stroke="#0B0F14"
                                    strokeWidth={1.4 * inv}
                                  />
                                </g>
                              );
                            })}
                          {(showDetail || showCompactLabel) &&
                            renderCalloutSvg(
                              cm.labelAnchorNorm.x * W + offDx,
                              cm.labelAnchorNorm.y * H - 22 * inv + offDy,
                              badgeLines,
                              strokeColor,
                              isHighlighted,
                              showCompactLabel ? 0.85 : 1
                            )}
                        </g>
                      );
                    }

                    return null;
                  });
                })()}

                {/* Live Draft Preview & Smart Duct Corridor / CAD Arc Overlay anchored to active cursor/touch-aim (stays visible even when cursor leaves canvas once >=2 points exist) */}
                {((draftPoints.length >= 2 && activeTool === 'DUCT') ||
                  ((draftPoints.length > 0 || (activeTool === 'DUCT' && ductDrawMode === 'P2P')) &&
                    Boolean(activeTargetNorm))) &&
                  (() => {
                  const W = renderedPage.width;
                  const H = renderedPage.height;
                  const fallbackPt = draftPoints[draftPoints.length - 1] ?? { x: 0.5, y: 0.5 };
                  const safeTargetNorm = activeTargetNorm ?? fallbackPt;
                  const hx = safeTargetNorm.x * W;
                  const hy = safeTargetNorm.y * H;

                  if ((activeTool === 'SCALE' || activeTool === 'DISTANCE') && draftPoints.length > 0 && activeTargetNorm) {
                    const color = activeTool === 'SCALE' ? '#FFB300' : preferredStrokeColor;
                    const aspect = W / Math.max(1, H);
                    if (activeTool === 'DISTANCE' && measureSubMode === 'ARC') {
                      const smart2Pt =
                        draftPoints.length === 1 && arcBuildMethod !== 'THREE_PT'
                          ? solveSmartTwoPointArc(draftPoints[0], activeTargetNorm, {
                              aspectRatio: aspect,
                              mode:
                                arcBuildMethod === 'HALF_180'
                                  ? 'HALF_180'
                                  : arcBuildMethod === 'ELBOW_90'
                                    ? 'ELBOW_90'
                                    : 'AUTO_2PT',
                              side: arcBulgeSide,
                              curvePrimitives: renderedPage.curvePrimitives,
                              vectorSegments: renderedPage.vectorSegments,
                              hiddenLayerIndices,
                            })
                          : null;
                      if (draftPoints.length === 1 && (arcBuildMethod === 'THREE_PT' || !smart2Pt?.valid)) {
                        const x1 = draftPoints[0].x * W;
                        const y1 = draftPoints[0].y * H;
                        const hasChord = Math.hypot((activeTargetNorm.x - draftPoints[0].x) * aspect, activeTargetNorm.y - draftPoints[0].y) >= 2e-5;
                        const distRes = formatDistanceLabel(
                          draftPoints[0],
                          activeTargetNorm,
                          W,
                          H,
                          currentCalibration,
                          displayUnit,
                          language
                        );
                        return (
                          <g data-testid="live-arc-draft-step1">
                            {hasChord && (
                              <line
                                x1={x1}
                                y1={y1}
                                x2={hx}
                                y2={hy}
                                stroke={color}
                                strokeWidth={2 * inv}
                                strokeDasharray={`${5 * inv} ${4 * inv}`}
                              />
                            )}
                            <circle cx={x1} cy={y1} r={5.5 * inv} fill={color} stroke="#0B0F14" strokeWidth={1.4 * inv} />
                            {hasChord && (
                              <circle cx={hx} cy={hy} r={5 * inv} fill={color} stroke="#0B0F14" strokeWidth={1.4 * inv} />
                            )}
                            {renderCalloutSvg(
                              hasChord ? (x1 + hx) / 2 : x1,
                              (hasChord ? (y1 + hy) / 2 : y1) - 20 * inv,
                              hasChord ? [t.measureArcStepHint(1, arcBuildMethod), distRes.text] : [t.measureArcStepHint(1, arcBuildMethod)],
                              color,
                              true
                            )}
                          </g>
                        );
                      }
                      const p0 = smart2Pt?.valid ? smart2Pt.points[0] : draftPoints[0];
                      const p1 = smart2Pt?.valid ? smart2Pt.points[1] : draftPoints[1];
                      const pEnd = smart2Pt?.valid ? smart2Pt.points[2] : activeTargetNorm;
                      if (!p0 || !p1 || !pEnd) {
                        return null;
                      }
                      const endX = pEnd.x * W;
                      const endY = pEnd.y * H;
                      const previewItem: MeasurementItem = {
                        id: 'arc-preview',
                        projectId: project.id,
                        pageIndex: currentPageIndex,
                        type: 'CURVE',
                        points: [p0, p1, pEnd],
                        curveMeta: {
                          kind: 'ARC',
                          closed: false,
                          ...(smart2Pt?.centerNorm ? { center: smart2Pt.centerNorm } : {}),
                        },
                        label: '',
                        color,
                        strokeWidth: preferredStrokeWidth,
                        createdAt: 0,
                      };
                      const arc = computeArcFromThreePoints(p0, p1, pEnd, aspect);
                      const cm = computeCurveMeasurementMetrics(
                        previewItem,
                        W,
                        H,
                        currentCalibration,
                        displayUnit,
                        language
                      );
                      const arcPath = arc.valid
                        ? `M ${p0.x * W} ${p0.y * H} A ${(arc.radiusIso / aspect) * W} ${
                            arc.radiusIso * H
                          } 0 ${arc.largeArcFlag} ${arc.sweepFlag} ${endX} ${endY}`
                        : null;
                      const badgeLines = formatRadialMeasurementBadgeLines(cm, { language });
                      return (
                        <g data-testid="live-arc-draft-preview">
                          {smart2Pt?.valid && (
                            <line
                              x1={p0.x * W}
                              y1={p0.y * H}
                              x2={endX}
                              y2={endY}
                              stroke={color}
                              strokeOpacity={0.28}
                              strokeWidth={1.2 * inv}
                              strokeDasharray={`${3 * inv} ${4 * inv}`}
                            />
                          )}
                          {arcPath ? (
                            <path
                              d={arcPath}
                              fill="none"
                              stroke={color}
                              strokeWidth={2.6 * inv}
                              strokeDasharray={`${6 * inv} ${3 * inv}`}
                              strokeLinecap="round"
                            />
                          ) : (
                            <polyline
                              points={`${p0.x * W},${p0.y * H} ${p1.x * W},${p1.y * H} ${endX},${endY}`}
                              fill="none"
                              stroke={color}
                              strokeWidth={2.2 * inv}
                              strokeDasharray={`${5 * inv} ${4 * inv}`}
                            />
                          )}
                          {arc.valid && arc.centerNorm && (
                            <>
                              <line
                                x1={arc.centerNorm.x * W}
                                y1={arc.centerNorm.y * H}
                                x2={p1.x * W}
                                y2={p1.y * H}
                                stroke={color}
                                strokeOpacity={0.68}
                                strokeWidth={1.4 * inv}
                                strokeDasharray={`${4 * inv} ${3 * inv}`}
                              />
                              <circle
                                cx={arc.centerNorm.x * W}
                                cy={arc.centerNorm.y * H}
                                r={3.2 * inv}
                                fill={color}
                              />
                            </>
                          )}
                          <circle cx={p0.x * W} cy={p0.y * H} r={5.2 * inv} fill={color} stroke="#0B0F14" strokeWidth={1.4 * inv} />
                          <circle cx={p1.x * W} cy={p1.y * H} r={4.6 * inv} fill="#38BDF8" stroke="#0B0F14" strokeWidth={1.4 * inv} />
                          <circle cx={endX} cy={endY} r={5.2 * inv} fill={color} stroke="#0B0F14" strokeWidth={1.4 * inv} />
                          {renderCalloutSvg(
                            p1.x * W,
                            p1.y * H - 26 * inv,
                            badgeLines,
                            color,
                            true
                          )}
                        </g>
                      );
                    }

                    const livePts = [...draftPoints, activeTargetNorm];
                    const liveDistCurves: DuctSegmentCurve[] = [
                      ...draftSegmentCurves,
                      ...(activeTool === 'DISTANCE' &&
                      measurementSegmentMode === 'ARC' &&
                      pendingArcApex
                        ? [
                            {
                              segmentIndex: draftPoints.length - 1,
                              kind: 'ELBOW_ARC' as const,
                              apex: pendingArcApex,
                            },
                          ]
                        : []),
                    ];
                    const hasLiveDistCurve = liveDistCurves.length > 0 || livePts.length > 2;
                    const distPath = hasLiveDistCurve
                      ? buildSvgPathWithCurves(livePts, liveDistCurves, W, H)
                      : null;
                    const previewLabel =
                      activeTool === 'DISTANCE'
                        ? hasLiveDistCurve
                          ? computePolylineMetrics(
                              livePts,
                              W,
                              H,
                              currentCalibration,
                              displayUnit,
                              language,
                              liveDistCurves
                            ).text
                          : formatDistanceLabel(
                              draftPoints[0],
                              activeTargetNorm,
                              W,
                              H,
                              currentCalibration,
                              displayUnit,
                              language
                            ).text
                        : `${Math.round(Math.hypot(hx - draftPoints[0].x * W, hy - draftPoints[0].y * H))} px`;
                    const x1 = draftPoints[0].x * W;
                    const y1 = draftPoints[0].y * H;

                    return (
                      <g>
                        {distPath ? (
                          <path
                            d={distPath}
                            fill="none"
                            stroke={color}
                            strokeWidth={2.4 * inv}
                            strokeDasharray={`${5 * inv} ${4 * inv}`}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        ) : (
                          <line
                            x1={x1}
                            y1={y1}
                            x2={hx}
                            y2={hy}
                            stroke={color}
                            strokeWidth={2.4 * inv}
                            strokeDasharray={`${5 * inv} ${4 * inv}`}
                          />
                        )}
                        {draftPoints.map((dp, idx) => (
                          <circle
                            key={idx}
                            cx={dp.x * W}
                            cy={dp.y * H}
                            r={5 * inv}
                            fill={color}
                            stroke="#0B0F14"
                            strokeWidth={1.3 * inv}
                          />
                        ))}
                        {pendingArcApex && (
                          <circle
                            cx={pendingArcApex.x * W}
                            cy={pendingArcApex.y * H}
                            r={4.5 * inv}
                            fill="#34D399"
                            stroke="#0B0F14"
                            strokeWidth={1.3 * inv}
                          />
                        )}
                        <circle cx={hx} cy={hy} r={5.5 * inv} fill={color} />
                        {renderCalloutSvg(
                          (draftPoints[draftPoints.length - 1].x * W + hx) / 2,
                          (draftPoints[draftPoints.length - 1].y * H + hy) / 2 - 18 * inv,
                          [previewLabel],
                          color,
                          true
                        )}
                      </g>
                    );
                  }

                  if (activeTool === 'ANGLE' && draftPoints.length > 0 && activeTargetNorm) {
                    const pts = [...draftPoints, activeTargetNorm];
                    const ptsStr = pts.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                    return (
                      <g>
                        <polyline
                          points={ptsStr}
                          fill="none"
                          stroke="#FB7185"
                          strokeWidth={2.2 * inv}
                          strokeDasharray={`${5 * inv} ${4 * inv}`}
                        />
                        {pts.map((p, i) => (
                          <circle key={i} cx={p.x * W} cy={p.y * H} r={4.5 * inv} fill="#FB7185" />
                        ))}
                        {pts.length === 3 &&
                          renderCalloutSvg(
                            pts[1].x * W,
                            pts[1].y * H - 28 * inv,
                            [
                              `${computeAngleDegrees(
                                pts[0],
                                pts[1],
                                pts[2],
                                W / Math.max(1, H)
                              ).toFixed(1)}°`,
                            ],
                            '#FB7185',
                            true
                          )}
                      </g>
                    );
                  }

                  if (activeTool === 'AREA' && draftPoints.length > 0 && activeTargetNorm) {
                    const pts = [...draftPoints, activeTargetNorm];
                    const ptsStr = pts.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                    const liveAreaCurves: DuctSegmentCurve[] = [
                      ...draftSegmentCurves,
                      ...(measurementSegmentMode === 'ARC' && pendingArcApex
                        ? [
                            {
                              segmentIndex: draftPoints.length - 1,
                              kind: 'ELBOW_ARC' as const,
                              apex: pendingArcApex,
                            },
                          ]
                        : []),
                    ];
                    const areaPath =
                      liveAreaCurves.length > 0
                        ? buildSvgPathWithCurves(
                            pts.length >= 3 ? [...pts, pts[0]] : pts,
                            liveAreaCurves,
                            W,
                            H
                          )
                        : null;
                    return (
                      <g>
                        {areaPath ? (
                          <path
                            d={pts.length >= 3 ? `${areaPath} Z` : areaPath}
                            fill={pts.length >= 3 ? '#34D399' : 'none'}
                            fillOpacity={0.14}
                            stroke="#34D399"
                            strokeWidth={2 * inv}
                            strokeDasharray={`${5 * inv} ${4 * inv}`}
                          />
                        ) : (
                          <>
                            {pts.length >= 3 && (
                              <polygon
                                points={ptsStr}
                                fill="#34D399"
                                fillOpacity={0.14}
                                stroke="#34D399"
                                strokeWidth={2 * inv}
                                strokeDasharray={`${5 * inv} ${4 * inv}`}
                              />
                            )}
                            {pts.length === 2 && (
                              <line
                                x1={pts[0].x * W}
                                y1={pts[0].y * H}
                                x2={pts[1].x * W}
                                y2={pts[1].y * H}
                                stroke="#34D399"
                                strokeWidth={2 * inv}
                                strokeDasharray={`${5 * inv} ${4 * inv}`}
                              />
                            )}
                          </>
                        )}
                        {pendingArcApex && (
                          <circle
                            cx={pendingArcApex.x * W}
                            cy={pendingArcApex.y * H}
                            r={4.5 * inv}
                            fill="#38BDF8"
                            stroke="#0B0F14"
                            strokeWidth={1.3 * inv}
                          />
                        )}
                        {draftPoints.map((p, i) => (
                          <circle
                            key={i}
                            cx={p.x * W}
                            cy={p.y * H}
                            r={(i === 0 && draftPoints.length >= 3 ? 7 : 4.5) * inv}
                            fill="#34D399"
                            stroke="#0B0F14"
                            strokeWidth={1.5 * inv}
                          />
                        ))}
                      </g>
                    );
                  }

                  if (activeTool === 'DUCT') {
                    const hasPreviewTarget =
                      Boolean(activeTargetNorm) &&
                      !ductLeaderPickTarget &&
                      (isCrosshairActive || ductDrawMode === 'P2P');
                    const allowElbowAutoPreview = !(
                      ductPlacementMode === 'ELBOW_ARC' && elbowSubMode === 'THREE_PT'
                    );
                    const previewCurves: DuctSegmentCurve[] = [...draftSegmentCurves];
                    const activeBridgeOverlay =
                      ductDrawMode === 'P2P' &&
                      ductPlacementMode === 'ELBOW_ARC' &&
                      allowElbowAutoPreview &&
                      !pendingArcApex &&
                      draftPoints.length <= 1
                        ? (hoveredBridgeElbow ?? crosshairResolved.bridgeElbow ?? null)
                        : null;
                    const activeTerminalHoverSnap =
                      !activeBridgeOverlay &&
                      ductDrawMode === 'P2P' &&
                      allowElbowAutoPreview &&
                      !pendingArcApex &&
                      (draftPoints.length === 0 ||
                        (ductPlacementMode === 'ELBOW_ARC' && draftPoints.length <= 1)) &&
                      activeRawAimNorm
                        ? findDuctRunTerminalSnap(
                            activeRawAimNorm,
                            currentPageMeasurements,
                            {
                              pageWidthScreenPx: W * zoom,
                              pageHeightScreenPx: H * zoom,
                              tolerancePx: isCoarsePointer ? 28 : 22,
                              ...(draftPoints.length === 1
                                ? {
                                    excludePointIso: {
                                      point: draftPoints[0],
                                      minDistIso: 0.005,
                                    },
                                  }
                                : {}),
                            }
                          )
                        : null;
                    const activeArcOverlay =
                      !allowElbowAutoPreview || activeBridgeOverlay || activeTerminalHoverSnap
                        ? null
                        : (hoveredCadArc ??
                          (crosshairResolved.arcElbowHit
                            ? (() => {
                                const h = crosshairResolved.arcElbowHit;
                                const totalArcMm =
                                  ductDraftMeta.elbowRadiusMode === 'HEEL' && h.heelArcLengthMm
                                    ? h.heelArcLengthMm
                                    : h.arcLengthMm;
                                const rPrimary =
                                  ductDraftMeta.elbowRadiusMode === 'HEEL' && h.heelRadiusMm
                                    ? `RH${h.heelRadiusMm}`
                                    : h.radiusMm
                                      ? `R${h.radiusMm}`
                                      : '';
                                const rSecondary =
                                  ductDraftMeta.elbowRadiusMode === 'HEEL'
                                    ? h.radiusMm && h.radiusMm !== h.heelRadiusMm
                                      ? `R${h.radiusMm}`
                                      : ''
                                    : h.heelRadiusMm && h.heelRadiusMm !== h.radiusMm
                                      ? `RH${h.heelRadiusMm}`
                                      : '';
                                return {
                                  hit: h,
                                  label: [
                                    `${Math.round(h.sweepDeg)}°`,
                                    rPrimary,
                                    rSecondary,
                                    totalArcMm ? `L=${totalArcMm}mm` : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · '),
                                };
                              })()
                            : null));

                    const visualArcOverlay =
                      activeBridgeOverlay || activeTerminalHoverSnap
                        ? null
                        : activeArcOverlay ??
                          (pickedArcElbowState
                            ? {
                                hit: {
                                  curve: pickedArcElbowState.resolution.primaryArc.curve,
                                  sweepDeg: pickedArcElbowState.resolution.angleDeg,
                                  radiusIso: pickedArcElbowState.resolution.primaryArc.rIso,
                                  radiusMm: pickedArcElbowState.resolution.arcRadiusMm,
                                  heelRadiusMm: pickedArcElbowState.resolution.heelRadiusMm,
                                  throatRadiusMm: pickedArcElbowState.resolution.throatRadiusMm,
                                  arcLengthMm: pickedArcElbowState.resolution.arcLengthMm,
                                  heelArcLengthMm:
                                    pickedArcElbowState.resolution.heelArcLengthMm,
                                  centerPoint: pickedArcElbowState.resolution.centerPoint,
                                  throatSamples: pickedArcElbowState.resolution.throatSamples,
                                  heelSamples: pickedArcElbowState.resolution.heelSamples,
                                  midPoint: pickedArcElbowState.resolution.midPoint,
                                  startPoint: pickedArcElbowState.resolution.startPoint,
                                  endPoint: pickedArcElbowState.resolution.endPoint,
                                  arcSamples: pickedArcElbowState.resolution.arcSamples,
                                  snapPoint:
                                    pickedArcElbowState.resolution.primaryArc.snapPoint,
                                  distIso: 0,
                                },
                                label: pickedArcElbowState.resolution.label,
                              }
                            : null) ??
                          (hoveredCadElbow && hoveredCadElbow.hit.kind === 'ARC'
                            ? {
                                hit: hoveredCadElbow.hit.arcHit ?? hoveredCadElbow.hit,
                                label: hoveredCadElbow.label,
                              }
                            : null);

                    const aspect = W / Math.max(1, H);
                    let pts = draftPoints;
                    if (
                      activeArcOverlay &&
                      !pendingArcApex &&
                      ductSnapMode !== 'FREE' &&
                      (ductPlacementMode === 'ELBOW_ARC' ||
                        (ductSnapMode === 'CAD' && ductPlacementMode === 'STRAIGHT')) &&
                      activeArcOverlay.hit.arcSamples.length >= 2
                    ) {
                      const s0 = activeArcOverlay.hit.arcSamples[0];
                      const sLast =
                        activeArcOverlay.hit.arcSamples[activeArcOverlay.hit.arcSamples.length - 1];
                      if (draftPoints.length === 0) {
                        pts = [s0, sLast];
                        previewCurves.push({
                          segmentIndex: 0,
                          kind: 'ELBOW_ARC',
                          apex: activeArcOverlay.hit.snapPoint,
                          arcRadiusMm: activeArcOverlay.hit.radiusMm,
                          heelRadiusMm: activeArcOverlay.hit.heelRadiusMm,
                          arcLengthMm: activeArcOverlay.hit.arcLengthMm,
                          heelArcLengthMm: activeArcOverlay.hit.heelArcLengthMm,
                          angleDeg: Math.round(activeArcOverlay.hit.sweepDeg),
                        });
                      } else {
                        const prevPt = draftPoints[draftPoints.length - 1];
                        const d0 = Math.hypot((s0.x - prevPt.x) * aspect, s0.y - prevPt.y);
                        const dLast = Math.hypot((sLast.x - prevPt.x) * aspect, sLast.y - prevPt.y);
                        const nearEnd = d0 <= dLast ? s0 : sLast;
                        const farEnd = d0 <= dLast ? sLast : s0;
                        const needBridge = Math.min(d0, dLast) > 0.015;
                        const segIdx = needBridge ? draftPoints.length : draftPoints.length - 1;
                        pts = needBridge
                          ? [...draftPoints, nearEnd, farEnd]
                          : [...draftPoints, farEnd];
                        previewCurves.push({
                          segmentIndex: segIdx,
                          kind: 'ELBOW_ARC',
                          apex: activeArcOverlay.hit.snapPoint,
                          arcRadiusMm: activeArcOverlay.hit.radiusMm,
                          heelRadiusMm: activeArcOverlay.hit.heelRadiusMm,
                          arcLengthMm: activeArcOverlay.hit.arcLengthMm,
                          heelArcLengthMm: activeArcOverlay.hit.heelArcLengthMm,
                          angleDeg: Math.round(activeArcOverlay.hit.sweepDeg),
                        });
                      }
                    } else if (
                      hasPreviewTarget &&
                      activeTargetNorm &&
                      draftPoints.length > 0 &&
                      !activeBridgeOverlay
                    ) {
                      const prevPt = draftPoints[draftPoints.length - 1];
                      const endTermPreview =
                        ductPlacementMode === 'ELBOW_ARC' && !pendingArcApex
                          ? (activeTerminalHoverSnap ??
                            findDuctRunTerminalSnap(activeTargetNorm, currentPageMeasurements, {
                              pageWidthScreenPx: W,
                              pageHeightScreenPx: H,
                              tolerancePx: isCoarsePointer ? 26 : 18,
                              excludePointIso: { point: prevPt, minDistIso: 0.005 },
                            }))
                          : null;
                      const previewEndPt = endTermPreview ? endTermPreview.point : activeTargetNorm;
                      pts = [...draftPoints, previewEndPt];
                      if (ductPlacementMode === 'ELBOW_ARC' && pendingArcApex) {
                        const effPreviewW = getEffectiveElbowWidthMm({
                          shape: ductDraftMeta.shape,
                          widthMm:
                            Number(ductDraftMeta.widthMm) > 0
                              ? Number(ductDraftMeta.widthMm)
                              : undefined,
                          diameterMm:
                            Number(ductDraftMeta.diameterMm) > 0
                              ? Number(ductDraftMeta.diameterMm)
                              : undefined,
                        });
                        const mmPerH = currentCalibration
                          ? getScaleFactorPerHeight(currentCalibration, 'mm')
                          : null;
                        const rIn = Number(ductDraftMeta.defaultElbowRadiusMm);
                        const lockedPreviewClR =
                          Number.isFinite(rIn) && rIn > 0
                            ? ductDraftMeta.elbowRadiusMode === 'HEEL'
                              ? heelToCenterlineRadiusMm(rIn, effPreviewW)
                              : Math.round(rIn)
                            : undefined;
                        const resolvedPreviewApex =
                          lockedPreviewClR && mmPerH && mmPerH > 0
                            ? solveArcApexFromRadius(
                                prevPt,
                                previewEndPt,
                                lockedPreviewClR / mmPerH,
                                aspect,
                                pendingArcApex
                              )
                            : pendingArcApex;
                        const arcSol = solveCircularArcFromThreePoints(
                          prevPt,
                          resolvedPreviewApex,
                          previewEndPt,
                          aspect
                        );
                        const arcRadiusMm =
                          lockedPreviewClR ??
                          (!arcSol.isCollinear && mmPerH && mmPerH > 0 && arcSol.radiusIso > 0
                            ? Math.round(arcSol.radiusIso * mmPerH)
                            : undefined);
                        const heelRadiusMm =
                          arcRadiusMm && effPreviewW
                            ? centerlineToHeelRadiusMm(arcRadiusMm, effPreviewW)
                            : undefined;
                        const arcSweepDeg = !arcSol.isCollinear ? Math.round(arcSol.sweepDeg) : 90;
                        previewCurves.push({
                          segmentIndex: draftPoints.length - 1,
                          kind: 'ELBOW_ARC',
                          apex: resolvedPreviewApex,
                          ...(arcRadiusMm ? { arcRadiusMm } : {}),
                          ...(heelRadiusMm ? { heelRadiusMm } : {}),
                          arcLengthMm:
                            (!arcSol.isCollinear && mmPerH && mmPerH > 0
                              ? Math.round(arcSol.arcLengthIso * mmPerH)
                              : undefined) ?? computeElbowArcLengthMm(arcRadiusMm, arcSweepDeg),
                          heelArcLengthMm: computeElbowArcLengthMm(heelRadiusMm, arcSweepDeg),
                          angleDeg: arcSweepDeg,
                        });
                      } else if (
                        ductPlacementMode === 'ELBOW_ARC' &&
                        !pendingArcApex &&
                        allowElbowAutoPreview
                      ) {
                        const startTermPreview =
                          draftPoints.length === 1
                            ? findDuctRunTerminalSnap(prevPt, currentPageMeasurements, {
                                pageWidthScreenPx: W,
                                pageHeightScreenPx: H,
                                tolerancePx: 14,
                              })
                            : null;
                        const inDirIso =
                          draftPoints.length >= 2
                            ? computeIncomingDirectionIso(
                                draftPoints[draftPoints.length - 2],
                                prevPt,
                                aspect
                              )
                            : startTermPreview?.intoElbowDirIso ?? null;
                        const outDirIso =
                          endTermPreview &&
                          (!startTermPreview ||
                            endTermPreview.measurement.id !== startTermPreview.measurement.id)
                            ? endTermPreview.alongRunDirIso
                            : null;
                        if (inDirIso || outDirIso) {
                          const effPreviewW = getEffectiveElbowWidthMm({
                            shape: ductDraftMeta.shape,
                            widthMm:
                              Number(ductDraftMeta.widthMm) > 0
                                ? Number(ductDraftMeta.widthMm)
                                : undefined,
                            diameterMm:
                              Number(ductDraftMeta.diameterMm) > 0
                                ? Number(ductDraftMeta.diameterMm)
                                : undefined,
                          });
                          const lockedPreviewClR = (() => {
                            const rIn = Number(ductDraftMeta.defaultElbowRadiusMm);
                            if (!Number.isFinite(rIn) || rIn <= 0) return undefined;
                            return ductDraftMeta.elbowRadiusMode === 'HEEL'
                              ? heelToCenterlineRadiusMm(rIn, effPreviewW)
                              : Math.round(rIn);
                          })();
                          const tSol = solveTangentElbowArcFromDirections({
                            startPoint: prevPt,
                            endPoint: previewEndPt,
                            aspectRatio: aspect,
                            incomingDirIso: inDirIso,
                            outgoingDirIso: outDirIso,
                            calibration: currentCalibration,
                            ductWidthMm: effPreviewW,
                            lockedCenterlineRadiusMm: lockedPreviewClR,
                          });
                          if (tSol) {
                            previewCurves.push({
                              segmentIndex: draftPoints.length - 1,
                              kind: 'ELBOW_ARC',
                              apex: tSol.apex,
                              arcRadiusMm: tSol.radiusMm,
                              heelRadiusMm: tSol.heelRadiusMm,
                              arcLengthMm: tSol.arcLengthMm,
                              heelArcLengthMm: tSol.heelArcLengthMm,
                              angleDeg: tSol.sweepDeg,
                            });
                          }
                        }
                      } else if (!editingDuctMeasurement && ductPlacementMode === 'REDUCER') {
                        const rw = Number(reducerEndMeta.widthMm) > 0 ? Math.round(Number(reducerEndMeta.widthMm)) : (Number(activeDuctZone.widthMm) > 0 ? Math.round(Number(activeDuctZone.widthMm)) : undefined);
                        const rh = Number(reducerEndMeta.heightMm) > 0 ? Math.round(Number(reducerEndMeta.heightMm)) : (Number(activeDuctZone.heightMm) > 0 ? Math.round(Number(activeDuctZone.heightMm)) : undefined);
                        const rd = Number(reducerEndMeta.diameterMm) > 0 ? Math.round(Number(reducerEndMeta.diameterMm)) : (Number(activeDuctZone.diameterMm) > 0 ? Math.round(Number(activeDuctZone.diameterMm)) : undefined);
                        if (rw || rh || rd) {
                          previewCurves.push({
                            segmentIndex: draftPoints.length - 1,
                            kind: 'REDUCER',
                            ...(rw ? { endWidthMm: rw } : {}),
                            ...(rh ? { endHeightMm: rh } : {}),
                            ...(rd ? { endDiameterMm: rd } : {}),
                          });
                        }
                      }
                    }

                    const draftCurvePath =
                      pts.length >= 2
                        ? buildSvgPathWithCurves(pts, previewCurves, W, H)
                        : null;
                    const pm =
                      pts.length >= 2
                        ? computePolylineMetrics(
                            pts,
                            W,
                            H,
                            currentCalibration,
                            displayUnit,
                            language,
                            previewCurves
                          )
                        : null;
                    const draftDuctW =
                      Number(ductDraftMeta.widthMm) > 0
                        ? Number(ductDraftMeta.widthMm)
                        : smartDuctAnalysis?.suggestedSize.widthMm;
                    const draftDuctDia =
                      Number(ductDraftMeta.diameterMm) > 0
                        ? Number(ductDraftMeta.diameterMm)
                        : smartDuctAnalysis?.suggestedSize.diameterMm;
                    const draftIsRound =
                      ductDraftMeta.shape === 'ROUND' || ductDraftMeta.shape === 'FLEX';
                    const draftPrimaryDim = draftIsRound ? draftDuctDia : draftDuctW;
                    const baseDraftSegWidths =
                      (smartDuctAnalysis?.sections && smartDuctAnalysis.sections.length > 0
                        ? resolveDoubleWallSegmentStartWidths(
                            smartDuctAnalysis.sections,
                            previewCurves,
                            draftPrimaryDim
                          )
                        : resolveDoubleWallSegmentStartWidthsFromMeta(
                            Math.max(0, pts.length - 1),
                            {
                              shape: ductDraftMeta.shape,
                              widthMm: draftDuctW,
                              diameterMm: draftDuctDia,
                              segments: ductDraftSegments,
                              segmentCurves: previewCurves,
                            }
                          )) ?? [];
                    const zonePreviewW =
                      activeDuctZone.shape === 'ROUND' || activeDuctZone.shape === 'FLEX'
                        ? (Number(activeDuctZone.diameterMm) > 0
                            ? Number(activeDuctZone.diameterMm)
                            : draftDuctDia)
                        : (Number(activeDuctZone.widthMm) > 0
                            ? Number(activeDuctZone.widthMm)
                            : draftDuctW);
                    const draftSegWidthsMm =
                      pts.length - 1 > baseDraftSegWidths.length
                        ? [...baseDraftSegWidths, zonePreviewW]
                        : baseDraftSegWidths;
                    const draftDoubleWallData =
                      pts.length >= 2
                        ? buildDoubleWallDuctSvgData(
                            pts,
                            previewCurves,
                            draftDuctW,
                            draftDuctDia,
                            ductDraftMeta.shape,
                            currentCalibration,
                            W,
                            H,
                            draftSegWidthsMm
                          )
                        : null;
                    const activeCorridorGuide =
                      !visualArcOverlay && activeTargetNorm ? activeDuctSmartGuide : null;
                    const activeStopBadgeText = getStopBoundaryBadgeLabel(activeCorridorGuide);
                    return (
                      <g data-testid="smart-duct-draft-overlay">
                        {activeCorridorGuide && (
                          <g data-testid="duct-corridor-guide" className="pointer-events-none">
                            {activeCorridorGuide.wall1 && (
                              <line
                                x1={activeCorridorGuide.wall1[0].x * W}
                                y1={activeCorridorGuide.wall1[0].y * H}
                                x2={activeCorridorGuide.wall1[1].x * W}
                                y2={activeCorridorGuide.wall1[1].y * H}
                                stroke="#38BDF8"
                                strokeOpacity={0.38}
                                strokeWidth={1.6 * inv}
                                strokeDasharray={`${5 * inv} ${4 * inv}`}
                              />
                            )}
                            {activeCorridorGuide.wall2 && (
                              <line
                                x1={activeCorridorGuide.wall2[0].x * W}
                                y1={activeCorridorGuide.wall2[0].y * H}
                                x2={activeCorridorGuide.wall2[1].x * W}
                                y2={activeCorridorGuide.wall2[1].y * H}
                                stroke="#38BDF8"
                                strokeOpacity={0.38}
                                strokeWidth={1.6 * inv}
                                strokeDasharray={`${5 * inv} ${4 * inv}`}
                              />
                            )}
                            <line
                              x1={activeCorridorGuide.corridorCenterline[0].x * W}
                              y1={activeCorridorGuide.corridorCenterline[0].y * H}
                              x2={activeCorridorGuide.corridorCenterline[1].x * W}
                              y2={activeCorridorGuide.corridorCenterline[1].y * H}
                              stroke="#38BDF8"
                              strokeOpacity={0.78}
                              strokeWidth={2.2 * inv}
                              strokeDasharray={`${6 * inv} ${4 * inv}`}
                            />
                            {activeCorridorGuide.upcomingStop && (
                              <g data-testid="duct-stop-line-marker">
                                <line
                                  x1={activeCorridorGuide.upcomingStop.lineSegment[0].x * W}
                                  y1={activeCorridorGuide.upcomingStop.lineSegment[0].y * H}
                                  x2={activeCorridorGuide.upcomingStop.lineSegment[1].x * W}
                                  y2={activeCorridorGuide.upcomingStop.lineSegment[1].y * H}
                                  stroke={
                                    activeCorridorGuide.upcomingStop.kind === 'OFFSET_STEP'
                                      ? '#A78BFA'
                                      : '#F59E0B'
                                  }
                                  strokeWidth={3.4 * inv}
                                  strokeLinecap="round"
                                />
                                <circle
                                  cx={activeCorridorGuide.upcomingStop.stopPoint.x * W}
                                  cy={activeCorridorGuide.upcomingStop.stopPoint.y * H}
                                  r={5.8 * inv}
                                  fill={
                                    activeCorridorGuide.upcomingStop.kind === 'OFFSET_STEP'
                                      ? '#A78BFA'
                                      : '#38BDF8'
                                  }
                                  stroke="#0B0F14"
                                  strokeWidth={1.6 * inv}
                                />
                                {activeStopBadgeText &&
                                  renderCalloutSvg(
                                    activeCorridorGuide.upcomingStop.stopPoint.x * W,
                                    activeCorridorGuide.upcomingStop.stopPoint.y * H - 16 * inv,
                                    [activeStopBadgeText],
                                    activeCorridorGuide.upcomingStop.kind === 'OFFSET_STEP'
                                      ? '#A78BFA'
                                      : '#38BDF8',
                                    false,
                                    0.78
                                  )}
                              </g>
                            )}
                            {activeCorridorGuide.offsetJogPreview && (
                              <polyline
                                data-testid="duct-offset-jog-preview"
                                points={`${activeCorridorGuide.offsetJogPreview.stopPoint.x * W},${activeCorridorGuide.offsetJogPreview.stopPoint.y * H} ${activeCorridorGuide.offsetJogPreview.jogPoint.x * W},${activeCorridorGuide.offsetJogPreview.jogPoint.y * H} ${activeCorridorGuide.offsetJogPreview.nextPoint.x * W},${activeCorridorGuide.offsetJogPreview.nextPoint.y * H}`}
                                fill="none"
                                stroke="#A78BFA"
                                strokeWidth={2.4 * inv}
                                strokeDasharray={`${5 * inv} ${3.5 * inv}`}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            )}
                          </g>
                        )}
                        {activeBridgeOverlay && activeBridgeOverlay.solution.arcSamples.length >= 2 && (
                          <g data-testid="duct-bridge-elbow-overlay" className="pointer-events-none">
                            <polyline
                              points={activeBridgeOverlay.solution.arcSamples
                                .map((sp) => `${sp.x * W},${sp.y * H}`)
                                .join(' ')}
                              fill="none"
                              stroke="#00E5FF"
                              strokeOpacity={0.28}
                              strokeWidth={11 * inv}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <polyline
                              points={activeBridgeOverlay.solution.arcSamples
                                .map((sp) => `${sp.x * W},${sp.y * H}`)
                                .join(' ')}
                              fill="none"
                              stroke="#00E5FF"
                              strokeWidth={4.2 * inv}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <circle
                              cx={activeBridgeOverlay.termA.point.x * W}
                              cy={activeBridgeOverlay.termA.point.y * H}
                              r={9 * inv}
                              fill="#34D399"
                              fillOpacity={0.25}
                              stroke="#34D399"
                              strokeWidth={2 * inv}
                            />
                            <circle
                              cx={activeBridgeOverlay.termA.point.x * W}
                              cy={activeBridgeOverlay.termA.point.y * H}
                              r={4.8 * inv}
                              fill="#34D399"
                              stroke="#0B0F14"
                              strokeWidth={1.4 * inv}
                            />
                            <circle
                              cx={activeBridgeOverlay.termB.point.x * W}
                              cy={activeBridgeOverlay.termB.point.y * H}
                              r={9 * inv}
                              fill="#34D399"
                              fillOpacity={0.25}
                              stroke="#34D399"
                              strokeWidth={2 * inv}
                            />
                            <circle
                              cx={activeBridgeOverlay.termB.point.x * W}
                              cy={activeBridgeOverlay.termB.point.y * H}
                              r={4.8 * inv}
                              fill="#34D399"
                              stroke="#0B0F14"
                              strokeWidth={1.4 * inv}
                            />
                            <circle
                              cx={activeBridgeOverlay.solution.apex.x * W}
                              cy={activeBridgeOverlay.solution.apex.y * H}
                              r={5.5 * inv}
                              fill="#00E5FF"
                              stroke="#0B0F14"
                              strokeWidth={1.5 * inv}
                            />
                            {renderCalloutSvg(
                              activeBridgeOverlay.solution.apex.x * W,
                              activeBridgeOverlay.solution.apex.y * H - 18 * inv,
                              [
                                [
                                  t.ductBridgeDetectedTag,
                                  `${activeBridgeOverlay.solution.sweepDeg}°`,
                                  activeBridgeOverlay.solution.radiusMm
                                    ? `R${activeBridgeOverlay.solution.radiusMm}`
                                    : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · '),
                              ],
                              '#00E5FF',
                              true,
                              0.9
                            )}
                          </g>
                        )}
                        {!activeBridgeOverlay && activeTerminalHoverSnap && (() => {
                          const contPreview =
                            draftPoints.length === 0
                              ? extractTerminalContinuationDraft(
                                  activeTerminalHoverSnap,
                                  currentPageMeasurements,
                                  language
                                )
                              : null;
                          const badgeLabel = contPreview
                            ? [
                                t.ductContinueEndpointTag,
                                contPreview.sizeSummary,
                                contPreview.optionGroup,
                              ]
                                .filter(Boolean)
                                .join(' · ')
                            : null;
                          return (
                            <g data-testid="duct-terminal-snap-ring" className="pointer-events-none">
                              <circle
                                cx={activeTerminalHoverSnap.point.x * W}
                                cy={activeTerminalHoverSnap.point.y * H}
                                r={10 * inv}
                                fill="#34D399"
                                fillOpacity={0.22}
                                stroke="#34D399"
                                strokeWidth={2 * inv}
                              />
                              <circle
                                cx={activeTerminalHoverSnap.point.x * W}
                                cy={activeTerminalHoverSnap.point.y * H}
                                r={4.6 * inv}
                                fill="#34D399"
                                stroke="#0B0F14"
                                strokeWidth={1.4 * inv}
                              />
                              {badgeLabel &&
                                renderCalloutSvg(
                                  activeTerminalHoverSnap.point.x * W,
                                  activeTerminalHoverSnap.point.y * H - 18 * inv,
                                  [badgeLabel],
                                  '#34D399',
                                  true,
                                  0.85
                                )}
                            </g>
                          );
                        })()}
                        {!activeBridgeOverlay && visualArcOverlay && visualArcOverlay.hit.arcSamples.length >= 2 && (
                          <g data-testid="cad-arc-elbow-hover-overlay">
                            {visualArcOverlay.hit.throatSamples &&
                              visualArcOverlay.hit.throatSamples.length >= 2 && (
                                <polyline
                                  data-testid="cad-elbow-throat-line"
                                  points={visualArcOverlay.hit.throatSamples
                                    .map((sp) => `${sp.x * W},${sp.y * H}`)
                                    .join(' ')}
                                  fill="none"
                                  stroke="#34D399"
                                  strokeOpacity={0.7}
                                  strokeWidth={2.2 * inv}
                                  strokeDasharray={`${4 * inv} ${3 * inv}`}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              )}
                            {visualArcOverlay.hit.heelSamples &&
                              visualArcOverlay.hit.heelSamples.length >= 2 && (() => {
                                const hSamples = visualArcOverlay.hit.heelSamples;
                                const hMid = hSamples[Math.floor(hSamples.length / 2)];
                                return (
                                  <g data-testid="cad-elbow-heel-line">
                                    <line
                                      x1={visualArcOverlay.hit.snapPoint.x * W}
                                      y1={visualArcOverlay.hit.snapPoint.y * H}
                                      x2={hMid.x * W}
                                      y2={hMid.y * H}
                                      stroke="#00E5FF"
                                      strokeOpacity={0.65}
                                      strokeWidth={1.6 * inv}
                                      strokeDasharray={`${3 * inv} ${2.5 * inv}`}
                                    />
                                    <polyline
                                      points={hSamples.map((sp) => `${sp.x * W},${sp.y * H}`).join(' ')}
                                      fill="none"
                                      stroke="#00E5FF"
                                      strokeOpacity={0.95}
                                      strokeWidth={3.6 * inv}
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                    <circle
                                      cx={hMid.x * W}
                                      cy={hMid.y * H}
                                      r={4.2 * inv}
                                      fill="#00E5FF"
                                      stroke="#0B0F14"
                                      strokeWidth={1.2 * inv}
                                    />
                                  </g>
                                );
                              })()}
                            <polyline
                              points={visualArcOverlay.hit.arcSamples
                                .map((sp) => `${sp.x * W},${sp.y * H}`)
                                .join(' ')}
                              fill="none"
                              stroke="#34D399"
                              strokeWidth={5 * inv}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                            <circle
                              cx={visualArcOverlay.hit.snapPoint.x * W}
                              cy={visualArcOverlay.hit.snapPoint.y * H}
                              r={6.5 * inv}
                              fill="#34D399"
                              stroke="#0B0F14"
                              strokeWidth={1.6 * inv}
                            />
                            {renderCalloutSvg(
                              visualArcOverlay.hit.snapPoint.x * W,
                              visualArcOverlay.hit.snapPoint.y * H - 18 * inv,
                              [`${t.ductArcDetectedTag} · ${visualArcOverlay.label}`],
                              '#34D399',
                              true,
                              0.85
                            )}
                          </g>
                        )}
                        {!activeBridgeOverlay &&
                          !visualArcOverlay &&
                          hoveredCadElbow &&
                          hoveredCadElbow.hit.kind === 'MITER' &&
                          hoveredCadElbow.hit.arcSamples.length >= 2 && (
                            <g data-testid="cad-miter-elbow-hover-overlay">
                              {hoveredCadElbow.hit.throatSamples &&
                                hoveredCadElbow.hit.throatSamples.length >= 2 && (
                                  <polyline
                                    data-testid="cad-elbow-throat-line"
                                    points={hoveredCadElbow.hit.throatSamples
                                      .map((sp) => `${sp.x * W},${sp.y * H}`)
                                      .join(' ')}
                                    fill="none"
                                    stroke="#34D399"
                                    strokeOpacity={0.68}
                                    strokeWidth={2.2 * inv}
                                    strokeDasharray={`${4 * inv} ${3 * inv}`}
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                )}
                              {hoveredCadElbow.hit.heelSamples &&
                                hoveredCadElbow.hit.heelSamples.length >= 2 && (
                                  <g data-testid="cad-elbow-heel-line">
                                    <polyline
                                      points={hoveredCadElbow.hit.heelSamples
                                        .map((sp) => `${sp.x * W},${sp.y * H}`)
                                        .join(' ')}
                                      fill="none"
                                      stroke="#00E5FF"
                                      strokeOpacity={0.95}
                                      strokeWidth={3.6 * inv}
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                    />
                                    {hoveredCadElbow.hit.heelCorner && (
                                      <circle
                                        cx={hoveredCadElbow.hit.heelCorner.x * W}
                                        cy={hoveredCadElbow.hit.heelCorner.y * H}
                                        r={4.2 * inv}
                                        fill="#00E5FF"
                                        stroke="#0B0F14"
                                        strokeWidth={1.2 * inv}
                                      />
                                    )}
                                  </g>
                                )}
                              <polyline
                                points={hoveredCadElbow.hit.arcSamples
                                  .map((sp) => `${sp.x * W},${sp.y * H}`)
                                  .join(' ')}
                                fill="none"
                                stroke="#34D399"
                                strokeWidth={4.8 * inv}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              <circle
                                cx={hoveredCadElbow.hit.snapPoint.x * W}
                                cy={hoveredCadElbow.hit.snapPoint.y * H}
                                r={9.5 * inv}
                                fill="#34D399"
                                fillOpacity={0.22}
                                stroke="#34D399"
                                strokeWidth={1.5 * inv}
                              />
                              <circle
                                cx={hoveredCadElbow.hit.snapPoint.x * W}
                                cy={hoveredCadElbow.hit.snapPoint.y * H}
                                r={6.2 * inv}
                                fill="#34D399"
                                stroke="#0B0F14"
                                strokeWidth={1.6 * inv}
                              />
                              {renderCalloutSvg(
                                hoveredCadElbow.hit.snapPoint.x * W,
                                hoveredCadElbow.hit.snapPoint.y * H - 18 * inv,
                                [`${t.ductMiterDetectedTag} · ${hoveredCadElbow.label}`],
                                '#34D399',
                                true,
                                0.85
                              )}
                            </g>
                          )}
                        {pts.length >= 2 && draftDoubleWallData && (
                          <g data-testid="draft-double-wall-casing" pointerEvents="none">
                            <path
                              d={draftDoubleWallData.casingPolygonPath}
                              fill="#F59E0B"
                              fillOpacity={0.2}
                              stroke="none"
                            />
                            <path
                              d={draftDoubleWallData.leftWallPath}
                              fill="none"
                              stroke="#F59E0B"
                              strokeOpacity={0.92}
                              strokeWidth={2 * inv}
                              strokeLinejoin="round"
                              strokeLinecap="round"
                            />
                            <path
                              d={draftDoubleWallData.rightWallPath}
                              fill="none"
                              stroke="#F59E0B"
                              strokeOpacity={0.92}
                              strokeWidth={2 * inv}
                              strokeLinejoin="round"
                              strokeLinecap="round"
                            />
                          </g>
                        )}
                        {pts.length >= 2 && draftCurvePath && (() => {
                          const draftHaloW = draftDoubleWallData
                            ? Math.min(9 * inv, Math.max(2.6 * inv, draftDoubleWallData.effectiveWidthPx * 0.42))
                            : 9 * inv;
                          return (
                            <>
                              <path
                                d={draftCurvePath}
                                fill="none"
                                stroke="#F59E0B"
                                strokeOpacity={0.24}
                                strokeWidth={draftHaloW}
                                strokeLinejoin="round"
                                strokeLinecap="round"
                              />
                              <path
                                d={draftCurvePath}
                                fill="none"
                                stroke="#F59E0B"
                                strokeWidth={2.6 * inv}
                                strokeDasharray={`${6 * inv} ${4 * inv}`}
                                strokeLinejoin="round"
                              />
                            </>
                          );
                        })()}
                        {pendingArcApex && (
                          <circle
                            cx={pendingArcApex.x * W}
                            cy={pendingArcApex.y * H}
                            r={6.5 * inv}
                            fill="#34D399"
                            stroke="#0B0F14"
                            strokeWidth={1.6 * inv}
                          />
                        )}
                        {focusedDuctSegmentIndex !== null &&
                          focusedDuctSegmentIndex >= 0 &&
                          focusedDuctSegmentIndex + 1 < pts.length &&
                          (() => {
                            const fCurve = previewCurves.find(
                              (c) => c.segmentIndex === focusedDuctSegmentIndex
                            );
                            if (fCurve?.kind === 'ELBOW_ARC' && fCurve.apex) {
                              return (
                                <path
                                  data-testid="draft-focused-segment-highlight"
                                  d={buildSvgPathWithCurves(
                                    [pts[focusedDuctSegmentIndex], pts[focusedDuctSegmentIndex + 1]],
                                    [{ ...fCurve, segmentIndex: 0 }],
                                    W,
                                    H
                                  )}
                                  fill="none"
                                  stroke="#00E5FF"
                                  strokeOpacity={0.62}
                                  strokeWidth={11 * inv}
                                  strokeLinecap="round"
                                />
                              );
                            }
                            return (
                              <line
                                data-testid="draft-focused-segment-highlight"
                                x1={pts[focusedDuctSegmentIndex].x * W}
                                y1={pts[focusedDuctSegmentIndex].y * H}
                                x2={pts[focusedDuctSegmentIndex + 1].x * W}
                                y2={pts[focusedDuctSegmentIndex + 1].y * H}
                                stroke="#00E5FF"
                                strokeOpacity={0.62}
                                strokeWidth={11 * inv}
                                strokeLinecap="round"
                              />
                            );
                          })()}
                        {draftPoints.slice(0, -1).map((p, idx) => {
                          const next = draftPoints[idx + 1];
                          const curveMatch = draftSegmentCurves.find((c) => c.segmentIndex === idx);
                          const segSpec = activeDuctSegments.find((s) => s.segmentIndex === idx);
                          const segSec = smartDuctAnalysis?.sections?.[idx];
                          const prevSegSec =
                            idx > 0 ? smartDuctAnalysis?.sections?.[idx - 1] : undefined;
                          const segFocused = focusedDuctSegmentIndex === idx;
                          const segDisp = resolveDuctSegmentDisplayNameAndInfo({
                            segmentIndex: idx,
                            spec: segSpec,
                            section: segSec,
                            prevSection: prevSegSec,
                            curve: curveMatch,
                            language,
                            dimUnit: ductDimUnit,
                          });
                          const shouldShowSeg = Boolean(
                            segFocused || segSpec || segSec?.isReducer || segSec?.isOffset
                          );
                          const segLines: string[] = shouldShowSeg
                            ? segDisp.kind === 'REDUCER' ||
                              segDisp.kind === 'OFFSET' ||
                              segSpec?.name?.trim() ||
                              segSpec?.info?.trim()
                              ? [
                                  `P${idx + 1}–P${idx + 2} · ${segDisp.displayName}`,
                                  ...(segDisp.displayInfo ? [segDisp.displayInfo] : []),
                                ]
                              : [
                                  [
                                    `P${idx + 1}–P${idx + 2}`,
                                    segSec?.sizeText && segSec.sizeText !== '—' ? segSec.sizeText : '',
                                  ]
                                    .filter(Boolean)
                                    .join(' · '),
                                ]
                            : [];
                          const mx = ((p.x + next.x) * 0.5) * W;
                          const my = ((p.y + next.y) * 0.5) * H;
                          if (curveMatch?.kind === 'ELBOW_ARC' && curveMatch.apex) {
                            return (
                              <g
                                key={`draft-apex-${idx}`}
                                data-testid={`draft-apex-${idx}`}
                                className={ductLeaderPickTarget ? undefined : 'cursor-pointer'}
                                onPointerDown={(e) => {
                                  if (ductLeaderPickTarget) return;
                                  e.stopPropagation();
                                }}
                                onClick={(e) => {
                                  if (ductLeaderPickTarget) return;
                                  e.stopPropagation();
                                  focusDuctSegmentForQuickEdit(idx, { x: e.clientX, y: e.clientY });
                                }}
                              >
                                <circle
                                  cx={curveMatch.apex.x * W}
                                  cy={curveMatch.apex.y * H}
                                  r={12 * inv}
                                  fill="transparent"
                                />
                                <circle
                                  cx={curveMatch.apex.x * W}
                                  cy={curveMatch.apex.y * H}
                                  r={6 * inv}
                                  fill="#34D399"
                                  stroke="#0B0F14"
                                  strokeWidth={1.5 * inv}
                                />
                                {segLines.length > 0 &&
                                  renderCalloutSvg(
                                    curveMatch.apex.x * W,
                                    curveMatch.apex.y * H - 15 * inv,
                                    segLines,
                                    segFocused ? '#00E5FF' : '#F59E0B',
                                    false,
                                    0.76
                                  )}
                              </g>
                            );
                          }
                          return (
                            <g
                              key={`draft-mid-${idx}`}
                              data-testid={`draft-mid-${idx}`}
                              className={ductLeaderPickTarget ? undefined : 'cursor-pointer'}
                              onPointerDown={(e) => {
                                if (ductLeaderPickTarget) return;
                                e.stopPropagation();
                              }}
                              onClick={(e) => {
                                if (ductLeaderPickTarget) return;
                                e.stopPropagation();
                                focusDuctSegmentForQuickEdit(idx, { x: e.clientX, y: e.clientY });
                              }}
                            >
                              <circle cx={mx} cy={my} r={12 * inv} fill="transparent" />
                              <circle
                                cx={mx}
                                cy={my}
                                r={(segFocused ? 5.6 : 4.2) * inv}
                                fill={segFocused ? '#00E5FF' : '#0B0F14'}
                                stroke={segFocused ? '#00E5FF' : '#F59E0B'}
                                strokeWidth={1.4 * inv}
                              />
                              {segLines.length > 0 &&
                                renderCalloutSvg(
                                  mx,
                                  my - 14 * inv,
                                  segLines,
                                  segFocused ? '#00E5FF' : '#F59E0B',
                                  false,
                                  0.76
                                )}
                            </g>
                          );
                        })}
                        {pts.map((p, i) => {
                          const ev = mergedDuctEvents[i];
                          const isFitting = Boolean(ev && ev.fittingType !== 'NONE');
                          const isFocused =
                            focusedVertex?.scope === 'DRAFT' && focusedVertex.vertexIndex === i;
                          const draftBaseMetaNum = {
                            shape: ductDraftMeta.shape,
                            widthMm: Number(ductDraftMeta.widthMm) || undefined,
                            heightMm: Number(ductDraftMeta.heightMm) || undefined,
                            diameterMm: Number(ductDraftMeta.diameterMm) || undefined,
                            elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
                            defaultElbowRadiusMm:
                              Number(ductDraftMeta.defaultElbowRadiusMm) || undefined,
                          };
                          const adjSecIdx = Math.max(
                            0,
                            Math.min(Math.max(0, pts.length - 2), i - 1)
                          );
                          const evDisp =
                            ev && ev.fittingType !== 'NONE'
                              ? resolveDuctVertexFittingDisplayNameAndInfo({
                                  event: ev,
                                  section: smartDuctAnalysis?.sections?.[adjSecIdx],
                                  baseMeta: draftBaseMetaNum,
                                  language,
                                  dimUnit: ductDimUnit,
                                })
                              : null;
                          const badgeLines =
                            ev && ev.fittingType !== 'NONE' && evDisp
                              ? [
                                  `P${i + 1} · ${evDisp.displayName}`,
                                  ...(evDisp.displayInfo ? [evDisp.displayInfo] : []),
                                ]
                              : [`P${i + 1}`];
                          const isElbowFitting = Boolean(
                            ev &&
                              (ev.fittingType === 'ELBOW_30' ||
                                ev.fittingType === 'ELBOW_45' ||
                                ev.fittingType === 'ELBOW_60' ||
                                ev.fittingType === 'ELBOW_90' ||
                                ev.fittingType === 'ELBOW_ARC')
                          );
                          return (
                            <g key={i}>
                              {(isFocused || isElbowFitting) && (
                                <circle
                                  cx={p.x * W}
                                  cy={p.y * H}
                                  r={(isFocused ? 10 : 9.2) * inv}
                                  fill={isFocused ? '#00E5FF' : '#34D399'}
                                  fillOpacity={isFocused ? 0.28 : 0.22}
                                  stroke={isFocused ? '#00E5FF' : '#34D399'}
                                  strokeWidth={1.4 * inv}
                                />
                              )}
                              <circle
                                cx={p.x * W}
                                cy={p.y * H}
                                r={(isFitting || isFocused ? 6.2 : 4.8) * inv}
                                fill={isFocused ? '#00E5FF' : isFitting ? '#34D399' : '#F59E0B'}
                                stroke="#0B0F14"
                                strokeWidth={1.4 * inv}
                              />
                              {i < draftPoints.length &&
                                renderCalloutSvg(
                                  p.x * W,
                                  p.y * H + 16 * inv,
                                  badgeLines,
                                  isFitting ? '#34D399' : '#F59E0B',
                                  false,
                                  0.78
                                )}
                            </g>
                          );
                        })}
                        {pm &&
                          pts.length >= 2 &&
                          renderCalloutSvg(
                            pm.labelAnchor.x * W,
                            pm.labelAnchor.y * H - 20 * inv,
                            [`${t.toolDuct} · ${pm.text}`],
                            '#F59E0B',
                            true
                          )}
                      </g>
                    );
                  }

                  return null;
                })()}

                {/* Leader-Arrow Callout Tether Overlay */}
                {(() => {
                  const tetherLink = liveDuctLineInfo?.leaderTagLink ?? activeLeaderTether;
                  if (!tetherLink) return null;
                  const W = renderedPage.width;
                  const H = renderedPage.height;
                  const tetherPts =
                    tetherLink.leaderPolyline && tetherLink.leaderPolyline.length >= 2
                      ? tetherLink.leaderPolyline
                      : [tetherLink.ductAttachPoint, tetherLink.tagAnchor];
                  return (
                    <g data-testid="duct-leader-tether-overlay" className="pointer-events-none">
                      <polyline
                        points={tetherPts
                          .map((pt) => `${pt.x * W},${pt.y * H}`)
                          .join(' ')}
                        fill="none"
                        stroke="#00E5FF"
                        strokeOpacity={0.9}
                        strokeWidth={2.3 * inv}
                        strokeDasharray={`${5 * inv} ${3.5 * inv}`}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <circle
                        cx={tetherLink.ductAttachPoint.x * W}
                        cy={tetherLink.ductAttachPoint.y * H}
                        r={5.2 * inv}
                        fill="#F59E0B"
                        stroke="#0B0F14"
                        strokeWidth={1.5 * inv}
                      />
                      <circle
                        cx={tetherLink.tagAnchor.x * W}
                        cy={tetherLink.tagAnchor.y * H}
                        r={10.5 * inv}
                        fill="#00E5FF"
                        fillOpacity={0.2}
                        stroke="#00E5FF"
                        strokeWidth={1.4 * inv}
                      />
                      <circle
                        cx={tetherLink.tagAnchor.x * W}
                        cy={tetherLink.tagAnchor.y * H}
                        r={5.2 * inv}
                        fill="#00E5FF"
                        stroke="#0B0F14"
                        strokeWidth={1.5 * inv}
                      />
                    </g>
                  );
                })()}

                {/* Bulk Duct Box Scan Marquee Selection Box */}
                {ductBoxMarqueeRect && (
                  <rect
                    data-testid="duct-box-marquee-rect"
                    x={ductBoxMarqueeRect.x * renderedPage.width}
                    y={ductBoxMarqueeRect.y * renderedPage.height}
                    width={ductBoxMarqueeRect.w * renderedPage.width}
                    height={ductBoxMarqueeRect.h * renderedPage.height}
                    fill="#F59E0B"
                    fillOpacity={0.14}
                    stroke="#F59E0B"
                    strokeWidth={2.4 * inv}
                    strokeDasharray={`${6 * inv} ${4 * inv}`}
                  />
                )}

                {/* Tag / Arrow Pick Mode: Drawable ROI Square OR Precision Crosshair Reticle */}
                {ductLeaderPickTarget && tagReadMarqueeRect && (
                  <g data-testid="duct-tag-read-box" className="pointer-events-none">
                    <rect
                      x={tagReadMarqueeRect.x * renderedPage.width}
                      y={tagReadMarqueeRect.y * renderedPage.height}
                      width={tagReadMarqueeRect.w * renderedPage.width}
                      height={tagReadMarqueeRect.h * renderedPage.height}
                      fill="#00E5FF"
                      fillOpacity={0.16}
                      stroke="#00E5FF"
                      strokeWidth={2.4 * inv}
                      strokeDasharray={`${6 * inv} ${3.5 * inv}`}
                    />
                    {renderCalloutSvg(
                      (tagReadMarqueeRect.x + tagReadMarqueeRect.w * 0.5) * renderedPage.width,
                      tagReadMarqueeRect.y * renderedPage.height - 14 * inv,
                      [t.ductPickLeaderBoxBadge],
                      '#00E5FF',
                      true,
                      0.85
                    )}
                  </g>
                )}
                {ductLeaderPickTarget && !tagReadMarqueeRect && activeTargetNorm && (
                  <g data-testid="duct-tag-crosshair-reticle" className="pointer-events-none">
                    <circle
                      cx={activeTargetNorm.x * renderedPage.width}
                      cy={activeTargetNorm.y * renderedPage.height}
                      r={14 * inv}
                      fill="#00E5FF"
                      fillOpacity={0.1}
                      stroke="#00E5FF"
                      strokeWidth={1.6 * inv}
                    />
                    <line
                      x1={activeTargetNorm.x * renderedPage.width - 22 * inv}
                      y1={activeTargetNorm.y * renderedPage.height}
                      x2={activeTargetNorm.x * renderedPage.width + 22 * inv}
                      y2={activeTargetNorm.y * renderedPage.height}
                      stroke="#00E5FF"
                      strokeWidth={1.5 * inv}
                    />
                    <line
                      x1={activeTargetNorm.x * renderedPage.width}
                      y1={activeTargetNorm.y * renderedPage.height - 22 * inv}
                      x2={activeTargetNorm.x * renderedPage.width}
                      y2={activeTargetNorm.y * renderedPage.height + 22 * inv}
                      stroke="#00E5FF"
                      strokeWidth={1.5 * inv}
                    />
                  </g>
                )}

                {/* Highlighted Duct Fittings / Equipment / Symbol Matches Overlay */}
                {highlightedFittingGroup &&
                  highlightedFittingGroup.items.length > 0 && (
                    <g data-testid="duct-fittings-overlay" className="pointer-events-none">
                      {highlightedFittingGroup.items
                        .slice(0, adaptiveProfile.isMobileProfile ? 140 : 350)
                        .map((fit, idx) => {
                        const W = renderedPage.width;
                        const H = renderedPage.height;
                        const cx = fit.center.x * W;
                        const cy = fit.center.y * H;
                        const rPx = Math.max(8 * inv, Math.min(24 * inv, fit.radiusNorm * H));
                        const isFastPanOrZoom = isPanningGesture || isGesturingFast;
                        const isFocused =
                          focusedFittingTarget?.groupKey === highlightedFittingGroup.key &&
                          focusedFittingTarget?.itemId === fit.id;
                        const accent =
                          fit.source === 'SYMBOL_MATCH' ? '#00E5FF' : '#34D399';
                        return (
                          <g key={fit.id}>
                            {fit.boundsNorm ? (
                              <rect
                                x={fit.boundsNorm.x * W - 2 * inv}
                                y={fit.boundsNorm.y * H - 2 * inv}
                                width={Math.max(8 * inv, fit.boundsNorm.w * W + 4 * inv)}
                                height={Math.max(8 * inv, fit.boundsNorm.h * H + 4 * inv)}
                                rx={3 * inv}
                                fill={isFocused ? '#F59E0B' : accent}
                                fillOpacity={isFocused ? 0.24 : 0.16}
                                stroke={isFocused ? '#F59E0B' : accent}
                                strokeWidth={(isFocused ? 2.4 : 1.6) * inv}
                              />
                            ) : (
                              <circle
                                cx={cx}
                                cy={cy}
                                r={isFocused ? rPx * 1.2 : rPx}
                                fill={isFocused ? '#F59E0B' : accent}
                                fillOpacity={isFocused ? 0.26 : 0.18}
                                stroke={isFocused ? '#F59E0B' : accent}
                                strokeWidth={(isFocused ? 2.5 : 1.8) * inv}
                              />
                            )}
                            {isFocused && !isFastPanOrZoom && (
                              <g data-testid="duct-fitting-focus-reticle">
                                <circle
                                  cx={cx}
                                  cy={cy}
                                  r={Math.max(rPx * 1.65, 16 * inv)}
                                  fill="none"
                                  stroke="#F59E0B"
                                  strokeWidth={2 * inv}
                                  strokeDasharray={`${4 * inv} ${3 * inv}`}
                                />
                                <line
                                  x1={cx - Math.max(rPx * 2.1, 20 * inv)}
                                  y1={cy}
                                  x2={cx + Math.max(rPx * 2.1, 20 * inv)}
                                  y2={cy}
                                  stroke="#F59E0B"
                                  strokeWidth={1.2 * inv}
                                  strokeOpacity={0.85}
                                />
                                <line
                                  x1={cx}
                                  y1={cy - Math.max(rPx * 2.1, 20 * inv)}
                                  x2={cx}
                                  y2={cy + Math.max(rPx * 2.1, 20 * inv)}
                                  stroke="#F59E0B"
                                  strokeWidth={1.2 * inv}
                                  strokeOpacity={0.85}
                                />
                              </g>
                            )}
                            {!isFastPanOrZoom && (
                              <circle
                                cx={cx}
                                cy={cy}
                                r={2.8 * inv}
                                fill={isFocused ? '#F59E0B' : accent}
                                stroke="#0B0F14"
                                strokeWidth={1 * inv}
                              />
                            )}
                            {!isFastPanOrZoom && (idx < (adaptiveProfile.isMobileProfile ? 30 : 60) || isFocused) && (
                              <text
                                x={cx + rPx * 0.7}
                                y={cy - rPx * 0.6}
                                fill={isFocused ? '#F59E0B' : accent}
                                fontSize={(isFocused ? 11 : 9.5) * inv}
                                fontWeight="700"
                                stroke="#0B0F14"
                                strokeWidth={2.2 * inv}
                                paintOrder="stroke"
                              >
                                #{idx + 1}
                              </text>
                            )}
                          </g>
                        );
                      })}
                    </g>
                  )}

                {/* Live Snap to Geometry HVAC Duct Centerline Overlay (vector parallel-wall + Sobel high-contrast edges) */}
                {geometrySnapEnabled &&
                  draftPoints.length === 0 &&
                  !isDraggingAnyHandle &&
                  !pendingQuickScale &&
                  !isPanningGesture &&
                  (() => {
                    const activeCl =
                      hoveredCenterline ??
                      (isCrosshairActive ? crosshairResolved.centerlineHit : null);
                    if (!activeCl) return null;
                    const W = renderedPage.width;
                    const H = renderedPage.height;
                    const [c1, c2] = activeCl.centerline;
                    const x1 = c1.x * W;
                    const y1 = c1.y * H;
                    const x2 = c2.x * W;
                    const y2 = c2.y * H;
                    const clDist = formatDistanceLabel(
                      c1,
                      c2,
                      W,
                      H,
                      currentCalibration,
                      displayUnit,
                      language
                    );
                    const widthText = formatWidthNormText(activeCl.widthNormIso);
                    const layerName = getLayerLabel(activeCl.layerIndex);
                    const sourceTag =
                      activeCl.source === 'EDGE_CONTRAST'
                        ? t.snapGeometryEdgeSource
                        : t.snapGeometryVecSource;
                    const headerLine = layerName
                      ? `${t.snapCenterlineTag} · ${layerName}`
                      : `${t.snapCenterlineTag} · ${sourceTag}`;
                    const metricLine = widthText
                      ? `${clDist.text} · ${t.ductWidthShort}: ${widthText}`
                      : clDist.text;

                    return (
                      <g data-testid="geometry-centerline-overlay" className="pointer-events-none">
                        {activeCl.wall1 && activeCl.wall2 && (
                          <polygon
                            points={`${activeCl.wall1[0].x * W},${activeCl.wall1[0].y * H} ${activeCl.wall1[1].x * W},${activeCl.wall1[1].y * H} ${activeCl.wall2[1].x * W},${activeCl.wall2[1].y * H} ${activeCl.wall2[0].x * W},${activeCl.wall2[0].y * H}`}
                            fill="#F59E0B"
                            fillOpacity={0.14}
                            stroke="#F59E0B"
                            strokeOpacity={0.35}
                            strokeWidth={1.2 * inv}
                          />
                        )}
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="#00E5FF"
                          strokeOpacity={0.32}
                          strokeWidth={9 * inv}
                          strokeLinecap="round"
                        />
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="#F59E0B"
                          strokeWidth={3.4 * inv}
                          strokeDasharray={`${8 * inv} ${4 * inv}`}
                          strokeLinecap="round"
                        />
                        {renderEndTicksSvg(x1, y1, x2, y2, '#F59E0B')}
                        <circle
                          cx={x1}
                          cy={y1}
                          r={4.8 * inv}
                          fill="#F59E0B"
                          stroke="#0B0F14"
                          strokeWidth={1.4 * inv}
                        />
                        <circle
                          cx={x2}
                          cy={y2}
                          r={4.8 * inv}
                          fill="#F59E0B"
                          stroke="#0B0F14"
                          strokeWidth={1.4 * inv}
                        />
                        <circle
                          cx={activeCl.snappedPoint.x * W}
                          cy={activeCl.snappedPoint.y * H}
                          r={5.5 * inv}
                          fill="#00E5FF"
                          stroke="#0B0F14"
                          strokeWidth={1.5 * inv}
                        />
                        {renderCalloutSvg(
                          activeCl.snappedPoint.x * W,
                          Math.max(82 * inv, Math.min(H - 64 * inv, activeCl.snappedPoint.y * H - 28 * inv)),
                          [headerLine, metricLine, t.hoverTapToMeasureCenterline],
                          '#F59E0B',
                          true
                        )}
                      </g>
                    );
                  })()}

                {/* Prominent Viewport CAD Elbow Highlight Overlay (Arc + 30°/40°/45°/60°/90° Mitered Elbows) */}
                {activeTool === 'DUCT' &&
                  !isPanningGesture &&
                  !isGesturingFast &&
                  !pendingQuickScale &&
                  viewportCadElbows.length > 0 && (() => {
                    const W = renderedPage.width;
                    const H = renderedPage.height;
                    const maxLabels = viewportSize.width < 640 ? 10 : 26;
                    const prioritizedLabelIds = new Set(
                      [...viewportCadElbows]
                        .sort((a, b) => {
                          const aCustom = Math.abs(a.sweepDeg - 90) > 4 ? 1 : 0;
                          const bCustom = Math.abs(b.sweepDeg - 90) > 4 ? 1 : 0;
                          if (aCustom !== bCustom) return bCustom - aCustom;
                          if (a.kind !== b.kind) return a.kind === 'ARC' ? -1 : 1;
                          return 0;
                        })
                        .slice(0, maxLabels)
                        .map((e) => e.id)
                    );
                    return (
                      <g data-testid="cad-viewport-elbows-overlay" className="pointer-events-none">
                        {viewportCadElbows.map((elb) => {
                          const isHovered =
                            hoveredCadElbow?.hit.id === elb.id ||
                            (elb.kind === 'ARC' &&
                              hoveredCadArc &&
                              Math.hypot(
                                (hoveredCadArc.hit.snapPoint.x - elb.snapPoint.x) * W,
                                (hoveredCadArc.hit.snapPoint.y - elb.snapPoint.y) * H
                              ) < 12);
                          if (isHovered || elb.arcSamples.length < 2) return null;
                          const sx = elb.snapPoint.x * W;
                          const sy = elb.snapPoint.y * H;
                          const color = elb.kind === 'ARC' ? '#10B981' : '#FBBF24';
                          const angleText =
                            elb.kind === 'ARC' && (elb.radiusMm || elb.heelRadiusMm)
                              ? `${Math.round(elb.sweepDeg)}° ${
                                  elb.heelRadiusMm
                                    ? `RH${elb.heelRadiusMm}`
                                    : `R${elb.radiusMm}`
                                }`
                              : `${Math.round(elb.sweepDeg)}°`;
                          const badgeWidth = Math.max(28, angleText.length * 5.8 + 12) * inv;
                          return (
                            <g key={elb.id}>
                              {elb.heelSamples && elb.heelSamples.length >= 2 && (
                                <polyline
                                  points={elb.heelSamples
                                    .map((sp) => `${sp.x * W},${sp.y * H}`)
                                    .join(' ')}
                                  fill="none"
                                  stroke="#00E5FF"
                                  strokeOpacity={0.72}
                                  strokeWidth={2.0 * inv}
                                  strokeDasharray={
                                    elb.kind === 'MITER' ? `${3.5 * inv} ${2.5 * inv}` : undefined
                                  }
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              )}
                              <polyline
                                points={elb.arcSamples
                                  .map((sp) => `${sp.x * W},${sp.y * H}`)
                                  .join(' ')}
                                fill="none"
                                stroke={color}
                                strokeOpacity={0.28}
                                strokeWidth={7 * inv}
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              <polyline
                                points={elb.arcSamples
                                  .map((sp) => `${sp.x * W},${sp.y * H}`)
                                  .join(' ')}
                                fill="none"
                                stroke={color}
                                strokeOpacity={0.86}
                                strokeWidth={2.4 * inv}
                                strokeDasharray={
                                  elb.kind === 'MITER' ? `${4 * inv} ${2.5 * inv}` : undefined
                                }
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                              <circle
                                cx={sx}
                                cy={sy}
                                r={6.2 * inv}
                                fill={color}
                                fillOpacity={0.18}
                                stroke={color}
                                strokeOpacity={0.85}
                                strokeWidth={1.4 * inv}
                              />
                              {prioritizedLabelIds.has(elb.id) && (
                                <g transform={`translate(${sx}, ${sy - 12 * inv})`}>
                                  <rect
                                    x={-badgeWidth * 0.5}
                                    y={-7.5 * inv}
                                    width={badgeWidth}
                                    height={12 * inv}
                                    rx={2.5 * inv}
                                    fill="#0B0F14"
                                    fillOpacity={0.88}
                                    stroke={color}
                                    strokeOpacity={0.75}
                                    strokeWidth={0.9 * inv}
                                  />
                                  <text
                                    x={0}
                                    y={1 * inv}
                                    textAnchor="middle"
                                    fontSize={8 * inv}
                                    fontWeight={700}
                                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                                    fill={color}
                                  >
                                    {angleText}
                                  </text>
                                </g>
                              )}
                            </g>
                          );
                        })}
                      </g>
                    );
                  })()}

                {/* Live Smart Viewport Duct Shape & HVAC Symbol Overlay */}
                {activeTool === 'DUCT' &&
                  !isPanningGesture &&
                  !isGesturingFast &&
                  !pendingQuickScale &&
                  (mergedSmartViewport.ductLines.length > 0 ||
                    mergedSmartViewport.symbols.length > 0) && (() => {
                    const W = renderedPage.width;
                    const H = renderedPage.height;
                    const labelIndicesToShow = new Set<number>();
                    const maxOverlayTags = viewportSize.width < 640 ? 5 : 14;
                    if (smartOverlayFilters.tags) {
                      for (let i = 0; i < mergedSmartViewport.ductLines.length && labelIndicesToShow.size < maxOverlayTags; i++) {
                        const l = mergedSmartViewport.ductLines[i];
                        if (l.sizeLabel || l.cfm || l.source === 'AI_VISION') {
                          labelIndicesToShow.add(i);
                        }
                      }
                    }

                    return (
                      <g data-testid="smart-duct-viewport-overlay" className="pointer-events-none">
                        {smartOverlayFilters.lines &&
                          mergedSmartViewport.ductLines.map((line, lineIdx) => {
                            if (line.points.length < 2) return null;
                            const pathD = buildSvgPathWithCurves(
                              line.points,
                              line.segmentCurves,
                              W,
                              H
                            );
                            const shapeColor =
                              line.shape === 'RECTANGULAR'
                                ? '#00E5FF'
                                : line.shape === 'ROUND'
                                  ? '#38BDF8'
                                  : '#F59E0B';
                            const midPt = line.points[Math.floor(line.points.length / 2)];
                            const tagParts = [
                              t.smartShapeShort[line.shape],
                              line.sizeLabel,
                              line.cfm ? `${line.cfm} CFM` : undefined,
                            ].filter(Boolean);
                            const tagText = tagParts.join(' · ');

                            return (
                              <g key={line.id}>
                                <path
                                  d={pathD}
                                  fill="none"
                                  stroke={shapeColor}
                                  strokeOpacity={line.shape === 'RECTANGULAR' ? 0.2 : 0.16}
                                  strokeWidth={(line.shape === 'RECTANGULAR' ? 7.5 : 6) * inv}
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                                <path
                                  d={pathD}
                                  fill="none"
                                  stroke={shapeColor}
                                  strokeOpacity={0.82}
                                  strokeWidth={(line.shape === 'RECTANGULAR' ? 2.4 : 2.1) * inv}
                                  strokeDasharray={
                                    line.shape === 'FLEX'
                                      ? `${5.5 * inv} ${3.5 * inv}`
                                      : undefined
                                  }
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                                {line.shape === 'ROUND' && (
                                  <>
                                    <circle
                                      cx={line.points[0].x * W}
                                      cy={line.points[0].y * H}
                                      r={3.2 * inv}
                                      fill={shapeColor}
                                      fillOpacity={0.85}
                                    />
                                    <circle
                                      cx={line.points[line.points.length - 1].x * W}
                                      cy={line.points[line.points.length - 1].y * H}
                                      r={3.2 * inv}
                                      fill={shapeColor}
                                      fillOpacity={0.85}
                                    />
                                  </>
                                )}
                                {smartOverlayFilters.tags &&
                                  labelIndicesToShow.has(lineIdx) &&
                                  tagText && (
                                    <g
                                      transform={`translate(${midPt.x * W}, ${midPt.y * H - 10 * inv})`}
                                    >
                                      <rect
                                        x={-Math.min(72, Math.max(26, tagText.length * 3.1)) * inv}
                                        y={-9 * inv}
                                        width={Math.min(144, Math.max(52, tagText.length * 6.2)) * inv}
                                        height={14 * inv}
                                        rx={3 * inv}
                                        fill="#0B0F14"
                                        fillOpacity={0.88}
                                        stroke={shapeColor}
                                        strokeOpacity={0.65}
                                        strokeWidth={0.9 * inv}
                                      />
                                      <text
                                        x={0}
                                        y={1 * inv}
                                        textAnchor="middle"
                                        fontSize={8.5 * inv}
                                        fontWeight={700}
                                        fontFamily="JetBrains Mono, ui-monospace, monospace"
                                        fill={shapeColor}
                                      >
                                        {tagText}
                                      </text>
                                    </g>
                                  )}
                              </g>
                            );
                          })}

                        {smartOverlayFilters.symbols &&
                          mergedSmartViewport.symbols.map((sym) => {
                            const cx = sym.center.x * W;
                            const cy = sym.center.y * H;
                            const isHovered = hoveredSmartSymbol?.id === sym.id;
                            const symColor =
                              sym.category === 'DIFFUSER'
                                ? '#22D3EE'
                                : sym.category === 'DAMPER'
                                  ? '#FB7185'
                                  : sym.category === 'REDUCER'
                                    ? '#38BDF8'
                                    : sym.category === 'TEE'
                                      ? '#00E5FF'
                                      : '#34D399';
                            const r =
                              Math.max(9 * inv, Math.min(26 * inv, sym.radiusNorm * H)) *
                              (isHovered ? 1.25 : 1);

                            return (
                              <g key={sym.id}>
                                {isHovered && (
                                  <circle
                                    cx={cx}
                                    cy={cy}
                                    r={r * 1.45}
                                    fill={symColor}
                                    fillOpacity={0.14}
                                    stroke={symColor}
                                    strokeWidth={1.6 * inv}
                                    strokeDasharray={`${3.5 * inv} ${2.5 * inv}`}
                                  />
                                )}
                                {sym.category === 'DIFFUSER' ? (
                                  <g stroke={symColor} strokeWidth={(isHovered ? 2.2 : 1.5) * inv}>
                                    <rect
                                      x={cx - r * 0.72}
                                      y={cy - r * 0.72}
                                      width={r * 1.44}
                                      height={r * 1.44}
                                      fill={symColor}
                                      fillOpacity={isHovered ? 0.22 : 0.1}
                                      rx={2 * inv}
                                    />
                                    <line
                                      x1={cx - r * 0.62}
                                      y1={cy - r * 0.62}
                                      x2={cx + r * 0.62}
                                      y2={cy + r * 0.62}
                                    />
                                    <line
                                      x1={cx - r * 0.62}
                                      y1={cy + r * 0.62}
                                      x2={cx + r * 0.62}
                                      y2={cy - r * 0.62}
                                    />
                                  </g>
                                ) : sym.category === 'DAMPER' ? (
                                  <g stroke={symColor} strokeWidth={(isHovered ? 2.2 : 1.6) * inv}>
                                    <polygon
                                      points={`${cx},${cy - r * 0.85} ${cx + r * 0.85},${cy} ${cx},${cy + r * 0.85} ${cx - r * 0.85},${cy}`}
                                      fill={symColor}
                                      fillOpacity={isHovered ? 0.25 : 0.12}
                                    />
                                    <line
                                      x1={cx - r * 0.55}
                                      y1={cy + r * 0.55}
                                      x2={cx + r * 0.55}
                                      y2={cy - r * 0.55}
                                    />
                                  </g>
                                ) : sym.category === 'REDUCER' ? (
                                  <polygon
                                    points={`${cx - r * 0.8},${cy - r * 0.65} ${cx + r * 0.8},${cy - r * 0.35} ${cx + r * 0.8},${cy + r * 0.35} ${cx - r * 0.8},${cy + r * 0.65}`}
                                    fill={symColor}
                                    fillOpacity={isHovered ? 0.25 : 0.12}
                                    stroke={symColor}
                                    strokeWidth={(isHovered ? 2.2 : 1.5) * inv}
                                  />
                                ) : sym.category === 'TEE' ? (
                                  <g stroke={symColor} strokeWidth={(isHovered ? 2.4 : 1.8) * inv}>
                                    <circle
                                      cx={cx}
                                      cy={cy}
                                      r={r * 0.75}
                                      fill={symColor}
                                      fillOpacity={isHovered ? 0.24 : 0.1}
                                    />
                                    <line x1={cx - r * 0.45} y1={cy} x2={cx + r * 0.45} y2={cy} />
                                    <line x1={cx} y1={cy} x2={cx} y2={cy + r * 0.5} />
                                  </g>
                                ) : (
                                  <rect
                                    x={cx - r * 0.85}
                                    y={cy - r * 0.65}
                                    width={r * 1.7}
                                    height={r * 1.3}
                                    rx={3 * inv}
                                    fill={symColor}
                                    fillOpacity={isHovered ? 0.25 : 0.12}
                                    stroke={symColor}
                                    strokeWidth={(isHovered ? 2.2 : 1.6) * inv}
                                  />
                                )}
                                {smartOverlayFilters.tags && (
                                  <g transform={`translate(${cx}, ${cy - r - 6 * inv})`}>
                                    <rect
                                      x={-16 * inv}
                                      y={-8 * inv}
                                      width={32 * inv}
                                      height={12 * inv}
                                      rx={2.5 * inv}
                                      fill="#0B0F14"
                                      fillOpacity={0.9}
                                      stroke={symColor}
                                      strokeOpacity={isHovered ? 0.95 : 0.65}
                                      strokeWidth={0.9 * inv}
                                    />
                                    <text
                                      x={0}
                                      y={1 * inv}
                                      textAnchor="middle"
                                      fontSize={7.8 * inv}
                                      fontWeight={700}
                                      fontFamily="JetBrains Mono, ui-monospace, monospace"
                                      fill={symColor}
                                    >
                                      {sym.shortCode}
                                    </text>
                                  </g>
                                )}
                              </g>
                            );
                          })}
                      </g>
                    );
                  })()}

                {/* Live Giant Duct Line Trace Highlight (in DUCT mode on pointer hover or crosshair aim) */}
                {activeTool === 'DUCT' &&
                  draftPoints.length === 0 &&
                  !isDraggingAnyHandle &&
                  !pendingQuickScale &&
                  !isPanningGesture &&
                  (() => {
                    const activeTrace = hoveredGiantDuct ?? crosshairResolved.giantDuctHit;
                    if (!activeTrace || activeTrace.points.length < 2) return null;
                    const W = renderedPage.width;
                    const H = renderedPage.height;
                    const curvePathD = buildSvgPathWithCurves(
                      activeTrace.points,
                      activeTrace.segmentCurves,
                      W,
                      H
                    );
                    const pm = computePolylineMetrics(
                      activeTrace.points,
                      W,
                      H,
                      currentCalibration,
                      displayUnit,
                      language,
                      activeTrace.segmentCurves
                    );
                    const layerName = getLayerLabel(activeTrace.layerIndex);
                    const arcCount = activeTrace.segmentCurves?.filter((c) => c.kind === 'ELBOW_ARC').length ?? 0;
                    const headerLine = layerName
                      ? `${layerName} · ${t.ductSegmentsLabel(activeTrace.segmentCount)}`
                      : `${t.toolDuct} · ${t.ductSegmentsLabel(activeTrace.segmentCount)}`;
                    const hintLine = activeTrace.isDoubleWallHint
                      ? `${t.hoverTapToMeasureDuct} (${t.ductDoubleWallTag}${arcCount > 0 ? ` · ${arcCount} Arc` : ''})`
                      : arcCount > 0
                        ? `${t.hoverTapToMeasureDuct} (${arcCount} Arc)`
                        : t.hoverTapToMeasureDuct;
                    return (
                      <g data-testid="giant-duct-hover-overlay" className="pointer-events-none">
                        <path
                          d={curvePathD}
                          fill="none"
                          stroke="#F59E0B"
                          strokeOpacity={0.32}
                          strokeWidth={11 * inv}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                        <path
                          d={curvePathD}
                          fill="none"
                          stroke="#F59E0B"
                          strokeWidth={4 * inv}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                        <circle
                          cx={activeTrace.points[0].x * W}
                          cy={activeTrace.points[0].y * H}
                          r={5 * inv}
                          fill="#F59E0B"
                          stroke="#0B0F14"
                          strokeWidth={1.5 * inv}
                        />
                        <circle
                          cx={activeTrace.points[activeTrace.points.length - 1].x * W}
                          cy={activeTrace.points[activeTrace.points.length - 1].y * H}
                          r={5 * inv}
                          fill="#F59E0B"
                          stroke="#0B0F14"
                          strokeWidth={1.5 * inv}
                        />
                        {renderCalloutSvg(
                          pm.labelAnchor.x * W,
                          pm.labelAnchor.y * H - 24 * inv,
                          [headerLine, pm.text, hintLine],
                          '#F59E0B',
                          true
                        )}
                      </g>
                    );
                  })()}

                {/* Live CAD Radial Arc / Circle Highlight in DISTANCE Arc/Radial Mode */}
                {(() => {
                  if (
                    activeTool !== 'DISTANCE' ||
                    measureSubMode !== 'ARC' ||
                    draftPoints.length !== 0 ||
                    isDraggingAnyHandle ||
                    isPanningGesture ||
                    pendingQuickScale
                  ) {
                    return null;
                  }
                  const activeRadHit =
                    hoveredRadialPrimitive ??
                    (isCrosshairActive ? crosshairResolved.radialHit : null);
                  if (!activeRadHit) return null;
                  const W = renderedPage.width;
                  const H = renderedPage.height;
                  const accent = '#00E5FF';
                  const ptsStr = activeRadHit.points
                    .map((p) => `${p.x * W},${p.y * H}`)
                    .join(' ');
                  const hoverItem: MeasurementItem = {
                    id: 'radial-hover',
                    projectId: project.id,
                    pageIndex: currentPageIndex,
                    type: 'CURVE',
                    points: activeRadHit.points,
                    curveMeta: {
                      kind: activeRadHit.kind,
                      closed: activeRadHit.kind === 'CIRCLE',
                      lengthIso: activeRadHit.arcLengthIso,
                      radiusIso: activeRadHit.radiusIso,
                      ...(activeRadHit.areaIso !== undefined ? { areaIso: activeRadHit.areaIso } : {}),
                      sweepDeg: activeRadHit.sweepDeg,
                      chordIso: activeRadHit.chordIso,
                      center: activeRadHit.center,
                    },
                    label: '',
                    color: accent,
                    strokeWidth: 2.5,
                    createdAt: 0,
                  };
                  const cm = computeCurveMeasurementMetrics(
                    hoverItem,
                    W,
                    H,
                    currentCalibration,
                    displayUnit,
                    language
                  );
                  const radLayerName = getLayerLabel(activeRadHit.layerIndex);
                  const badgeLines = formatRadialMeasurementBadgeLines(cm, {
                    title: radLayerName || undefined,
                    closed: activeRadHit.kind === 'CIRCLE',
                    language,
                  });
                  return (
                    <g data-testid="detected-radial-arc-highlight" className="pointer-events-none">
                      {activeRadHit.kind === 'CIRCLE' ? (
                        <polygon
                          points={ptsStr}
                          fill={accent}
                          fillOpacity={0.14}
                          stroke={accent}
                          strokeWidth={3.4 * inv}
                          strokeLinejoin="round"
                        />
                      ) : (
                        <polyline
                          points={ptsStr}
                          fill="none"
                          stroke={accent}
                          strokeWidth={3.8 * inv}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                      <line
                        x1={activeRadHit.center.x * W}
                        y1={activeRadHit.center.y * H}
                        x2={activeRadHit.snapPoint.x * W}
                        y2={activeRadHit.snapPoint.y * H}
                        stroke={accent}
                        strokeWidth={1.6 * inv}
                        strokeDasharray={`${4.5 * inv} ${3 * inv}`}
                      />
                      <circle
                        cx={activeRadHit.center.x * W}
                        cy={activeRadHit.center.y * H}
                        r={3.5 * inv}
                        fill={accent}
                      />
                      <circle
                        cx={activeRadHit.snapPoint.x * W}
                        cy={activeRadHit.snapPoint.y * H}
                        r={5 * inv}
                        fill={accent}
                        stroke="#0B0F14"
                        strokeWidth={1.4 * inv}
                      />
                      {renderCalloutSvg(
                        cm.labelAnchorNorm.x * W,
                        cm.labelAnchorNorm.y * H - 24 * inv,
                        badgeLines,
                        accent,
                        true
                      )}
                    </g>
                  );
                })()}

                {/* Live CAD/PDF Polyline & Closed Polygon Detection Highlight (pointer hover takes priority over center crosshair) */}
                {(() => {
                  const pointerHasTarget = Boolean(hoveredShape || hoveredSegment || hoveredCenterline);
                  const activeShapeHit = !isPanningGesture && !hoveredCenterline
                    ? (hoveredShape ??
                      (!pointerHasTarget && isCrosshairActive ? crosshairResolved.shapeHit : null))
                    : null;
                  const shapeAllowed =
                    activeShapeHit &&
                    !isDraggingAnyHandle &&
                    !pendingQuickScale &&
                    draftPoints.length === 0 &&
                    ((hoverMeasureEnabled && activeTool === 'PAN') ||
                      ((activeTool === 'DISTANCE' || activeTool === 'AREA') &&
                        measureSubMode === 'AUTO'));

                  if (shapeAllowed && activeShapeHit) {
                    const W = renderedPage.width;
                    const H = renderedPage.height;
                    const pts = activeShapeHit.shape.points;
                    const ptsStr = pts.map((p) => `${p.x * W},${p.y * H}`).join(' ');

                    const shapeLayerName = getLayerLabel(activeShapeHit.shape.layerIndex);
                    if (activeShapeHit.shape.closed) {
                      const m = computePolygonMetrics(
                        pts,
                        W,
                        H,
                        currentCalibration,
                        displayUnit,
                        language
                      );
                      const accent = '#10B981';
                      return (
                        <g data-testid="detected-polygon-highlight" className="pointer-events-none">
                          <polygon
                            points={ptsStr}
                            fill="none"
                            stroke={accent}
                            strokeOpacity={0.28}
                            strokeWidth={8.5 * inv}
                            strokeLinejoin="round"
                          />
                          <polygon
                            points={ptsStr}
                            fill={accent}
                            fillOpacity={0.2}
                            stroke={accent}
                            strokeWidth={3.2 * inv}
                            strokeLinejoin="round"
                          />
                          {pts.map((p, idx) => (
                            <circle
                              key={idx}
                              cx={p.x * W}
                              cy={p.y * H}
                              r={4.2 * inv}
                              fill={accent}
                              stroke="#0B0F14"
                              strokeWidth={1.4 * inv}
                            />
                          ))}
                          {renderCalloutSvg(
                            m.centroid.x * W,
                            m.centroid.y * H,
                            [
                              shapeLayerName ? `${t.polygonTag} · ${shapeLayerName}` : t.polygonTag,
                              `${m.areaText} · ${t.perimeterShort} ${m.perimeterText}`,
                              t.hoverTapToMeasurePolygon,
                            ],
                            accent,
                            true
                          )}
                        </g>
                      );
                    }

                    const pm = computePolylineMetrics(
                      pts,
                      W,
                      H,
                      currentCalibration,
                      displayUnit,
                      language
                    );
                    const accent = '#38BDF8';
                    return (
                      <g data-testid="detected-polyline-highlight" className="pointer-events-none">
                        <polyline
                          points={ptsStr}
                          fill="none"
                          stroke={accent}
                          strokeOpacity={0.28}
                          strokeWidth={9 * inv}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                        <polyline
                          points={ptsStr}
                          fill="none"
                          stroke={accent}
                          strokeWidth={3.8 * inv}
                          strokeOpacity={0.95}
                          strokeLinejoin="round"
                          strokeLinecap="round"
                        />
                        {pts.map((p, idx) => (
                          <circle
                            key={idx}
                            cx={p.x * W}
                            cy={p.y * H}
                            r={4.2 * inv}
                            fill={accent}
                            stroke="#0B0F14"
                            strokeWidth={1.4 * inv}
                          />
                        ))}
                        {renderCalloutSvg(
                          pm.labelAnchor.x * W,
                          pm.labelAnchor.y * H - 24 * inv,
                          [
                            shapeLayerName
                              ? `${t.polylineTag} (${pts.length - 1}) · ${shapeLayerName}`
                              : `${t.polylineTag} (${pts.length - 1})`,
                            pm.text,
                            t.hoverTapToMeasurePolyline,
                          ],
                          accent,
                          true
                        )}
                      </g>
                    );
                  }

                  const isLineHoverTool =
                    activeTool === 'DISTANCE' || activeTool === 'SCALE' || activeTool === 'PAN';
                  const activeSegHit =
                    !isPanningGesture &&
                    isLineHoverTool &&
                    !hoveredCenterline &&
                    !(geometrySnapEnabled && isCrosshairActive && crosshairResolved.centerlineHit)
                      ? (hoveredSegment ??
                        (!pointerHasTarget && isCrosshairActive ? crosshairResolved.segmentHit : null))
                      : null;
                  const segAllowed =
                    activeSegHit &&
                    !activeShapeHit &&
                    !isDraggingAnyHandle &&
                    !pendingQuickScale &&
                    draftPoints.length === 0 &&
                    (hoverMeasureEnabled ||
                      (activeTool === 'DISTANCE' && measureSubMode === 'AUTO' && chainMode) ||
                      activeTool === 'SCALE');
                  if (!segAllowed || !activeSegHit) {
                    return null;
                  }
                  const W = renderedPage.width;
                  const H = renderedPage.height;
                  const chain = activeSegHit.recognizedChain;
                  const p1 = chain ? chain.p1 : activeSegHit.segment.p1;
                  const p2 = chain ? chain.p2 : activeSegHit.segment.p2;
                  const x1 = p1.x * W;
                  const y1 = p1.y * H;
                  const x2 = p2.x * W;
                  const y2 = p2.y * H;
                  const dx = x2 - x1;
                  const dy = y2 - y1;
                  const segLen = Math.hypot(dx, dy) || 1;
                  let nx = -dy / segLen;
                  let ny = dx / segLen;
                  if (ny > 0) {
                    nx = -nx;
                    ny = -ny;
                  }
                  const dist = formatDistanceLabel(
                    p1,
                    p2,
                    W,
                    H,
                    currentCalibration,
                    displayUnit,
                    language
                  );
                  const deg =
                    Math.round(Math.abs((Math.atan2(dy, dx) * 180) / Math.PI) * 10) / 10;
                  const hoverColor =
                    activeTool === 'SCALE'
                      ? '#FFB300'
                      : activeTool === 'PAN'
                        ? '#34D399'
                        : preferredStrokeColor;
                  const segLayerName = getLayerLabel(
                    chain ? chain.layerIndex : activeSegHit.segment.layerIndex
                  );
                  const isChain = Boolean(chain && chain.segmentCount >= 2);
                  const badgeTitle = isChain
                    ? `${segLayerName ? `${segLayerName} · ` : ''}${t.recognizedLineTag} (${chain!.segmentCount})`
                    : segLayerName || undefined;
                  const actionHint =
                    activeTool === 'SCALE'
                      ? t.hoverTapToSetLineScale
                      : isChain
                        ? t.hoverTapToMeasureChain
                        : t.hoverTapToMeasure;
                  const calloutLines = badgeTitle
                    ? [badgeTitle, `${dist.text} · ${deg}°`, actionHint]
                    : [`${dist.text} · ${deg}°`, actionHint];

                  return (
                    <g
                      data-testid={
                        isChain ? 'recognized-line-chain-highlight' : 'recognized-line-highlight'
                      }
                      className="pointer-events-none"
                    >
                      {isChain && (
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke={hoverColor}
                          strokeWidth={10 * inv}
                          strokeOpacity={0.25}
                          strokeLinecap="round"
                        />
                      )}
                      <line
                        x1={x1}
                        y1={y1}
                        x2={x2}
                        y2={y2}
                        stroke={hoverColor}
                        strokeWidth={(isChain ? 4.4 : 3.8) * inv}
                        strokeOpacity={0.92}
                        strokeLinecap="round"
                      />
                      <circle
                        cx={x1}
                        cy={y1}
                        r={(isChain ? 5.5 : 4.5) * inv}
                        fill={hoverColor}
                        stroke="#0B0F14"
                        strokeWidth={1.3 * inv}
                      />
                      <circle
                        cx={x2}
                        cy={y2}
                        r={(isChain ? 5.5 : 4.5) * inv}
                        fill={hoverColor}
                        stroke="#0B0F14"
                        strokeWidth={1.3 * inv}
                      />
                      {renderCalloutSvg(
                        (x1 + x2) / 2 + nx * 26 * inv,
                        (y1 + y2) / 2 + ny * 26 * inv,
                        calloutLines,
                        hoverColor,
                        true
                      )}
                    </g>
                  );
                })()}

                {/* Live Smart Clearance & Wall-to-Duct Laser Preview */}
                {activeTool === 'CLEARANCE' &&
                  activeClearanceProbe &&
                  !isPanningGesture &&
                  !isDraggingAnyHandle &&
                  !pendingQuickScale && (() => {
                    const W = renderedPage.width;
                    const H = renderedPage.height;
                    const probe = activeClearanceProbe;
                    const primary = probe.primarySpan;
                    const highlightedEdges =
                      probe.highlightedDuctOuterEdges && probe.highlightedDuctOuterEdges.length > 0
                        ? probe.highlightedDuctOuterEdges
                        : lockedClearanceSource?.edges;

                    return (
                      <g className="pointer-events-none" data-testid="clearance-laser-svg">
                        {/* Highlighted Duct Outer Casing or Locked Source Edges */}
                        {highlightedEdges?.map((ed, idx) => (
                          <line
                            key={`clr-src-${idx}`}
                            x1={ed.p1.x * W}
                            y1={ed.p1.y * H}
                            x2={ed.p2.x * W}
                            y2={ed.p2.y * H}
                            stroke="#34D399"
                            strokeWidth={2.4 * inv}
                            strokeOpacity={0.85}
                            strokeLinecap="round"
                          />
                        ))}

                        {/* Secondary 4-Way Cross Rays */}
                        {probe.mode === 'FOUR_WAY_CROSS' &&
                          probe.crossSpans
                            .filter((s) => s.id !== primary?.id)
                            .map((span) => {
                              const sx1 = span.p1.x * W;
                              const sy1 = span.p1.y * H;
                              const sx2 = span.p2.x * W;
                              const sy2 = span.p2.y * H;
                              const tickColor =
                                span.targetKind === 'CAD_WALL'
                                  ? '#F59E0B'
                                  : span.targetKind === 'DUCT_OUTER'
                                    ? '#34D399'
                                    : '#38BDF8';
                              return (
                                <g key={span.id} opacity={0.78}>
                                  <line
                                    x1={sx1}
                                    y1={sy1}
                                    x2={sx2}
                                    y2={sy2}
                                    stroke="#38BDF8"
                                    strokeWidth={1.3 * inv}
                                    strokeDasharray={`${4 * inv} ${3 * inv}`}
                                  />
                                  {renderEndTicksSvg(sx1, sy1, sx2, sy2, tickColor)}
                                  {renderCalloutSvg(
                                    (sx1 + sx2) / 2,
                                    (sy1 + sy2) / 2,
                                    [span.formattedText],
                                    '#38BDF8',
                                    false,
                                    0.78
                                  )}
                                </g>
                              );
                            })}

                        {/* Primary Shortest / Selected Laser Gap Beam */}
                        {primary && (() => {
                          const x1 = primary.p1.x * W;
                          const y1 = primary.p1.y * H;
                          const x2 = primary.p2.x * W;
                          const y2 = primary.p2.y * H;
                          const dx = x2 - x1;
                          const dy = y2 - y1;
                          const len = Math.hypot(dx, dy) || 1;
                          let nx = -dy / len;
                          let ny = dx / len;
                          if (ny > 0) {
                            nx = -nx;
                            ny = -ny;
                          }
                          const p1TickColor =
                            primary.sourceKind === 'DUCT_OUTER'
                              ? '#34D399'
                              : primary.sourceKind === 'CAD_WALL'
                                ? '#F59E0B'
                                : '#00E5FF';
                          const p2TickColor =
                            primary.targetKind === 'DUCT_OUTER'
                              ? '#34D399'
                              : primary.targetKind === 'CAD_WALL'
                                ? '#F59E0B'
                                : '#00E5FF';
                          const liveClearanceEval = evaluateClearanceStatus(
                            primary.trueGapMm,
                            minClearanceMm
                          );
                          const liveBeamColor = getClearanceStatusStyle(liveClearanceEval.status).stroke;
                          const liveVerdictText =
                            liveClearanceEval.status === 'CLASH'
                              ? `✕ ${t.clearanceClashLabel}${liveClearanceEval.deficitMm ? ` (-${liveClearanceEval.deficitMm}mm)` : ''}`
                              : liveClearanceEval.status === 'WARN'
                                ? `⚠ ${t.clearanceWarnLabel}`
                                : liveClearanceEval.status === 'PASS'
                                  ? `✓ ${t.clearancePassLabel}`
                                  : null;
                          const surfaceSubtitle = `${t.clearanceSurfaceNames[primary.sourceKind]} · ${t.clearanceSurfaceNames[primary.targetKind]}`;

                          return (
                            <g>
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke={liveBeamColor}
                                strokeOpacity={0.26}
                                strokeWidth={5.5 * inv}
                                strokeLinecap="round"
                              />
                              <line
                                x1={x1}
                                y1={y1}
                                x2={x2}
                                y2={y2}
                                stroke={liveBeamColor}
                                strokeWidth={1.9 * inv}
                                strokeLinecap="round"
                              />
                              {renderEndTicksSvg(x1, y1, x2, y2, liveBeamColor)}
                              <circle
                                cx={x1}
                                cy={y1}
                                r={3.8 * inv}
                                fill={p1TickColor}
                                stroke="#0B0F14"
                                strokeWidth={1.2 * inv}
                              />
                              <circle
                                cx={x2}
                                cy={y2}
                                r={3.8 * inv}
                                fill={p2TickColor}
                                stroke="#0B0F14"
                                strokeWidth={1.2 * inv}
                              />
                              {renderCalloutSvg(
                                (x1 + x2) / 2 + nx * 20 * inv,
                                (y1 + y2) / 2 + ny * 20 * inv,
                                [
                                  liveVerdictText
                                    ? `${primary.formattedText} · ${liveVerdictText}`
                                    : primary.formattedText,
                                  surfaceSubtitle,
                                ],
                                liveBeamColor,
                                true,
                                0.94
                              )}
                            </g>
                          );
                        })()}

                        {/* Active Laser Emitter Dot */}
                        <circle
                          cx={probe.probePoint.x * W}
                          cy={probe.probePoint.y * H}
                          r={3.2 * inv}
                          fill="#00E5FF"
                          stroke="#0B0F14"
                          strokeWidth={1.1 * inv}
                        />
                      </g>
                    );
                  })()}

                {/* Live Magnetic Snap Visual Highlight (on active cursor, touch press-drag aim, or dragged handle) */}
                {loupeSnapInfo &&
                  (isCrosshairActive || isDraggingAnyHandle || isTouchPressAiming) && (
                    <>
                      {(isCrosshairActive || isTouchPressAiming) &&
                        activeRawAimNorm &&
                        activeTargetNorm &&
                        (activeRawAimNorm.x !== activeTargetNorm.x ||
                          activeRawAimNorm.y !== activeTargetNorm.y) && (
                          <line
                            x1={activeRawAimNorm.x * renderedPage.width}
                            y1={activeRawAimNorm.y * renderedPage.height}
                            x2={activeTargetNorm.x * renderedPage.width}
                            y2={activeTargetNorm.y * renderedPage.height}
                            stroke="#34D399"
                            strokeWidth={1.6 * inv}
                            strokeDasharray={`${3 * inv} ${2 * inv}`}
                          />
                        )}
                      {renderSnapGlyphSvg(loupeSnapInfo, renderedPage.width, renderedPage.height)}
                    </>
                  )}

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
              </svg>
              </div>
            </>
          ) : null}

          {/* Live Floating Duct Line Info Readout + 1-Click Hover Actions */}
          {activeTool === 'DUCT' &&
            (liveDuctLineInfo || hoveredSmartSymbol) &&
            !isPanningGesture &&
            !isDraggingAnyHandle &&
            !pendingQuickScale && (
              <>
                {!isTouchPressAiming && hoverScreen.x > 0 && (
                  <div
                    data-testid="duct-line-info-floating"
                    onPointerDown={(e) => e.stopPropagation()}
                    style={{
                      transform: `translate3d(${Math.min(
                        Math.max(12, hoverScreen.x + 18),
                        Math.max(12, viewportSize.width - 348)
                      )}px, ${Math.min(
                        Math.max(56, hoverScreen.y + 18),
                        Math.max(56, viewportSize.height - 148)
                      )}px, 0)`,
                    }}
                    className={`absolute left-0 top-0 z-25 hidden max-w-[336px] flex-col gap-1 rounded-lg border border-[#38BDF8]/45 bg-[#0B0F14]/95 px-2.5 py-1.5 text-[11px] shadow-2xl sm:flex ${
                      hoveredSmartSymbol || (hoveredGiantDuct && draftPoints.length === 0)
                        ? 'pointer-events-auto'
                        : 'pointer-events-none'
                    }`}
                  >
                    {hoveredSmartSymbol && (
                      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#243040] pb-1">
                        <div className="flex items-center gap-1.5 whitespace-nowrap">
                          <span className="rounded bg-[#22D3EE]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#22D3EE]">
                            {hoveredSmartSymbol.shortCode}
                          </span>
                          <span className="font-semibold text-[#F1F5F9]">
                            {hoveredSmartSymbol.label}
                          </span>
                          {hoveredSmartSymbol.sizeTag && (
                            <span className="font-mono-tabular text-[#38BDF8]">
                              · {hoveredSmartSymbol.sizeTag}
                            </span>
                          )}
                          {hoveredSmartSymbol.cfm !== undefined && (
                            <span className="font-mono-tabular text-[#34D399]">
                              · {hoveredSmartSymbol.cfm} CFM
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            data-testid="hover-count-matching-symbol-btn"
                            onClick={() => handleCountMatchingSmartSymbol(hoveredSmartSymbol)}
                            className="rounded border border-[#22D3EE]/45 bg-[#22D3EE]/14 px-1.5 py-0.5 text-[10px] font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/25 whitespace-nowrap"
                          >
                            {t.smartCountMatchingBtn(
                              mergedSmartViewport.symbolCounts[hoveredSmartSymbol.category] || 1
                            )}
                          </button>
                          {activeDuctPoints.length >= 2 && (
                            <button
                              type="button"
                              data-testid="hover-attach-symbol-btn"
                              onClick={() => handleAttachSymbolOrNearbyToRun(hoveredSmartSymbol)}
                              className="rounded border border-[#34D399]/45 bg-[#34D399]/14 px-1.5 py-0.5 text-[10px] font-semibold text-[#34D399] hover:bg-[#34D399]/25 whitespace-nowrap"
                            >
                              {t.smartAttachRunBtn}
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {liveDuctLineInfo && (
                      <>
                        <div className="flex items-center gap-1.5 font-semibold text-[#F1F5F9] whitespace-nowrap">
                          <span className="rounded bg-[#F59E0B]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#F59E0B]">
                            {t.ductSystems[liveDuctLineInfo.system]}
                          </span>
                          <span className="rounded bg-[#00E5FF]/15 px-1 py-0.5 text-[9px] font-bold text-[#00E5FF]">
                            {t.smartShapeShort[liveDuctLineInfo.shape]}
                          </span>
                          {liveDuctLineInfo.layerName && (
                            <span className="max-w-[96px] truncate text-[#94A3B8]">
                              {liveDuctLineInfo.layerName}
                            </span>
                          )}
                          <span className="font-mono-tabular text-[#38BDF8]">
                            · {liveDuctLineInfo.sizeLabel}
                          </span>
                          <span className="text-[#CBD5E1]">· {liveDuctLineInfo.gaugeLabel}</span>
                        </div>
                        <div className="font-mono-tabular flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-[#CBD5E1]">
                          <span>
                            {t.ductLineSegTotalLabel}: {liveDuctLineInfo.corridorLengthDisplayText} /{' '}
                            {liveDuctLineInfo.totalRunLengthDisplayText}
                          </span>
                          <span>· GI {liveDuctLineInfo.giAreaSqM.toFixed(2)} m²</span>
                          {liveDuctLineInfo.elevationMm !== undefined && (
                            <span className="text-[#34D399]">
                              · EL{' '}
                              {liveDuctLineInfo.elevationMm >= 0
                                ? `+${liveDuctLineInfo.elevationMm}`
                                : liveDuctLineInfo.elevationMm}
                            </span>
                          )}
                          {liveDuctLineInfo.cfm !== undefined && (
                            <span className="text-[#38BDF8]">· {liveDuctLineInfo.cfm} CFM</span>
                          )}
                          {(liveDuctLineInfo.stopLabel || liveDuctLineInfo.arcElbow) && (
                            <span className="text-[#A78BFA]">
                              ·{' '}
                              {liveDuctLineInfo.arcElbow
                                ? `${liveDuctLineInfo.arcElbow.sweepDeg}°${liveDuctLineInfo.arcElbow.radiusMm ? ` R${liveDuctLineInfo.arcElbow.radiusMm}` : ''}`
                                : liveDuctLineInfo.stopLabel}
                            </span>
                          )}
                          {liveDuctLineInfo.nearbySymbolSummary && (
                            <span className="text-[#22D3EE]">
                              · {liveDuctLineInfo.nearbySymbolSummary}
                            </span>
                          )}
                        </div>
                        {hoveredGiantDuct && draftPoints.length === 0 && (
                          <div className="flex items-center gap-1.5 pt-0.5">
                            <button
                              type="button"
                              data-testid="hover-trace-full-line-btn"
                              onClick={() => commitTracedGiantDuct(hoveredGiantDuct)}
                              className="flex items-center gap-1 rounded border border-[#F59E0B]/55 bg-[#F59E0B]/18 px-2 py-0.5 text-[10px] font-bold text-[#F59E0B] hover:bg-[#F59E0B]/30 whitespace-nowrap"
                            >
                              <Wind className="h-3 w-3" aria-hidden="true" />
                              <span>{t.smartTraceLineBtn}</span>
                            </button>
                            <button
                              type="button"
                              data-testid="hover-trace-line-branches-btn"
                              onClick={() =>
                                handleTraceFullLineWithBranches(hoveredGiantDuct.points[0])
                              }
                              className="flex items-center gap-1 rounded border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-2 py-0.5 text-[10px] font-bold text-[#00E5FF] hover:bg-[#00E5FF]/28 whitespace-nowrap"
                            >
                              <GitBranch className="h-3 w-3" aria-hidden="true" />
                              <span>{t.smartTraceLineBranchesBtn}</span>
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {!isTouchPressAiming &&
                  liveDuctLineInfo &&
                  ductPlacementMode !== 'REDUCER' &&
                  !(
                    draftPoints.length >= 3 &&
                    draftSegmentCurves.some((c) => c.kind === 'REDUCER')
                  ) && (
                  <div
                    data-testid="duct-line-info-mobile-strip"
                    className="font-mono-tabular pointer-events-none absolute inset-x-2 top-[92px] z-20 flex items-center gap-1.5 overflow-hidden rounded-lg border border-[#38BDF8]/40 bg-[#0B0F14]/92 px-2.5 py-1 text-[10px] text-[#F1F5F9] shadow-lg sm:hidden"
                  >
                    <span className="shrink-0 font-bold text-[#F59E0B]">
                      {t.ductSystems[liveDuctLineInfo.system]}
                    </span>
                    <span className="shrink-0 text-[#00E5FF]">
                      · {t.smartShapeShort[liveDuctLineInfo.shape]}
                    </span>
                    <span className="shrink-0 text-[#38BDF8]">· {liveDuctLineInfo.sizeLabel}</span>
                    <span className="shrink-0 text-[#CBD5E1]">
                      · {liveDuctLineInfo.corridorLengthDisplayText}/{liveDuctLineInfo.totalRunLengthDisplayText}
                    </span>
                    <span className="shrink-0 text-[#34D399]">
                      · {liveDuctLineInfo.giAreaSqM.toFixed(2)}m²
                    </span>
                    {(liveDuctLineInfo.stopLabel || liveDuctLineInfo.arcElbow) && (
                      <span className="truncate text-[#A78BFA]">
                        ·{' '}
                        {liveDuctLineInfo.arcElbow
                          ? `${liveDuctLineInfo.arcElbow.sweepDeg}°`
                          : liveDuctLineInfo.stopLabel}
                      </span>
                    )}
                  </div>
                )}
              </>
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

              {(activeTool === 'DISTANCE' || activeTool === 'AREA') &&
                draftPoints.length > 0 &&
                !(activeTool === 'DISTANCE' && measureSubMode === 'ARC') && (
                <button
                  type="button"
                  data-testid="toggle-arc-segment-btn"
                  onClick={() => {
                    setPendingArcApex(null);
                    setMeasurementSegmentMode((m) => (m === 'STRAIGHT' ? 'ARC' : 'STRAIGHT'));
                  }}
                  className={`flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    measurementSegmentMode === 'ARC'
                      ? 'border-[#34D399] bg-[#34D399]/20 text-[#34D399]'
                      : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  <span>
                    {measurementSegmentMode === 'ARC'
                      ? t.measureSegmentArcShort
                      : t.measureSegmentStraightShort}
                  </span>
                </button>
              )}

              {activeTool === 'DISTANCE' &&
                measureSubMode !== 'ARC' &&
                draftPoints.length >= 2 && (
                  <button
                    type="button"
                    data-testid="finish-distance-btn"
                    onClick={handleFinishDistancePolyline}
                    className="flex min-h-[44px] items-center gap-1 rounded-xl bg-[#00E5FF] px-3 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#38BDF8] whitespace-nowrap shrink-0"
                  >
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.measureFinishBtn}</span>
                  </button>
                )}

              {activeTool === 'AREA' && draftPoints.length >= 3 && (
                <button
                  type="button"
                  onClick={() => {
                    commitArea(
                      draftPoints,
                      '',
                      draftSegmentCurves.length > 0
                        ? {
                            system: 'SUPPLY',
                            shape: 'RECTANGULAR',
                            events: [],
                            segmentCurves: draftSegmentCurves,
                          }
                        : undefined
                    );
                    setDraftSegmentCurves([]);
                    setPendingArcApex(null);
                  }}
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
                                ? measureSubMode === 'ARC'
                                  ? t.measureArcStepHint(draftPoints.length, arcBuildMethod)
                                  : measureSubMode === 'AUTO' && geometrySnapEnabled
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
                          : activeTool === 'DISTANCE' && measureSubMode === 'ARC'
                            ? t.measureArcStepHint(draftPoints.length, arcBuildMethod)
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

          {renderedPage &&
            (activeTool === 'DISTANCE' || activeTool === 'AREA') &&
            !pendingQuickScale &&
            !isAiSelectOpen && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                data-testid="measure-submode-bar"
                className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22]/96 p-1 text-[11px] shadow-xl sm:backdrop-blur-sm"
              >
                <button
                  type="button"
                  data-testid="measure-submode-p2p"
                  aria-pressed={
                    activeTool === 'AREA'
                      ? measureSubMode !== 'AUTO'
                      : measureSubMode === 'P2P'
                  }
                  onClick={() => {
                    setMeasureSubMode('P2P');
                    setDraftPoints([]);
                    setDraftSegmentCurves([]);
                    setPendingArcApex(null);
                    setHoveredRadialPrimitive(null);
                  }}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors whitespace-nowrap ${
                    (activeTool === 'AREA'
                      ? measureSubMode !== 'AUTO'
                      : measureSubMode === 'P2P')
                      ? 'bg-[#00E5FF] text-[#0B0F14]'
                      : 'text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]'
                  }`}
                >
                  {t.measureModeP2P}
                </button>
                {activeTool === 'DISTANCE' && (
                  <button
                    type="button"
                    data-testid="measure-submode-arc"
                    aria-pressed={measureSubMode === 'ARC'}
                    onClick={() => {
                      setMeasureSubMode('ARC');
                      setDraftPoints([]);
                      setDraftSegmentCurves([]);
                      setPendingArcApex(null);
                      setMeasurementSegmentMode('STRAIGHT');
                      setHoveredShape(null);
                      setHoveredSegment(null);
                      setHoveredCenterline(null);
                    }}
                    className={`rounded-md px-2.5 py-1 font-semibold transition-colors whitespace-nowrap ${
                      measureSubMode === 'ARC'
                        ? 'bg-[#00E5FF] text-[#0B0F14]'
                        : 'text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {t.measureModeArc}
                  </button>
                )}
                <button
                  type="button"
                  data-testid="measure-submode-auto"
                  aria-pressed={measureSubMode === 'AUTO'}
                  onClick={() => {
                    setMeasureSubMode('AUTO');
                    setDraftPoints([]);
                    setDraftSegmentCurves([]);
                    setPendingArcApex(null);
                    setHoveredRadialPrimitive(null);
                  }}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors whitespace-nowrap ${
                    measureSubMode === 'AUTO'
                      ? 'bg-[#34D399] text-[#0B0F14]'
                      : 'text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]'
                  }`}
                >
                  {t.measureModeAuto}
                </button>
                {activeTool === 'DISTANCE' && measureSubMode === 'ARC' && (
                  <div
                    data-testid="measure-arc-method-bar"
                    className="ms-1 flex items-center gap-0.5 border-s border-[#243040] ps-1.5"
                  >
                    {(
                      [
                        { id: 'AUTO_2PT', testId: 'measure-arc-method-auto2pt', label: t.measureArcMethodAuto2Pt },
                        { id: 'ELBOW_90', testId: 'measure-arc-method-90', label: t.measureArcMethod90 },
                        { id: 'HALF_180', testId: 'measure-arc-method-180', label: t.measureArcMethod180 },
                        { id: 'THREE_PT', testId: 'measure-arc-method-3pt', label: t.measureArcMethod3Pt },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={opt.testId}
                        aria-pressed={arcBuildMethod === opt.id}
                        onClick={() => {
                          setArcBuildMethod(opt.id);
                          setDraftPoints([]);
                          setPendingArcApex(null);
                          setHoveredRadialPrimitive(null);
                        }}
                        className={`rounded-md px-2 py-1 text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                          arcBuildMethod === opt.id
                            ? 'bg-[#38BDF8] text-[#0B0F14]'
                            : 'text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                    {arcBuildMethod !== 'THREE_PT' && (
                      <button
                        type="button"
                        data-testid="measure-arc-flip-btn"
                        onClick={() => setArcBulgeSide((s) => (s === 1 ? -1 : 1))}
                        className="rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-[10.5px] font-semibold text-[#00E5FF] hover:bg-[#1B2430] whitespace-nowrap"
                      >
                        ⇄ {t.measureArcFlipBtn}
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

          {renderedPage && activeTool === 'DUCT' && !pendingQuickScale && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              data-testid="smart-duct-detect-strip"
              className="pointer-events-auto no-scrollbar hidden max-w-full items-center gap-1.5 overflow-x-auto rounded-lg border border-[#243040] bg-[#131A22]/94 px-2 py-1 text-[10px] text-[#CBD5E1] shadow-lg sm:flex sm:ms-[388px] sm:max-w-[calc(100%-396px)] sm:backdrop-blur-sm whitespace-nowrap"
            >
              <span className="flex shrink-0 items-center gap-1 font-bold text-[#00E5FF]">
                <ScanLine className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t.smartDuctStripTitle}</span>
              </span>

              <span className="font-mono-tabular shrink-0 text-[#94A3B8]" dir="ltr">
                {t.smartShapeShort.RECTANGULAR} {mergedSmartViewport.shapeCounts.RECTANGULAR} ·{' '}
                {t.smartShapeShort.ROUND} {mergedSmartViewport.shapeCounts.ROUND} ·{' '}
                {t.smartShapeShort.FLEX} {mergedSmartViewport.shapeCounts.FLEX}
              </span>

              {(mergedSmartViewport.symbolCounts.DIFFUSER > 0 ||
                mergedSmartViewport.symbolCounts.DAMPER > 0 ||
                mergedSmartViewport.symbolCounts.VAV + mergedSmartViewport.symbolCounts.FCU > 0 ||
                mergedSmartViewport.symbolCounts.TEE > 0) && (
                <div className="font-mono-tabular flex shrink-0 items-center gap-1" dir="ltr">
                  {mergedSmartViewport.symbolCounts.DIFFUSER > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const first = mergedSmartViewport.symbols.find(
                          (s) => s.category === 'DIFFUSER'
                        );
                        if (first) handleCountMatchingSmartSymbol(first);
                      }}
                      className="rounded border border-[#22D3EE]/40 bg-[#22D3EE]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/24"
                    >
                      DIFF {mergedSmartViewport.symbolCounts.DIFFUSER}
                    </button>
                  )}
                  {mergedSmartViewport.symbolCounts.DAMPER > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const first = mergedSmartViewport.symbols.find(
                          (s) => s.category === 'DAMPER'
                        );
                        if (first) handleCountMatchingSmartSymbol(first);
                      }}
                      className="rounded border border-[#FB7185]/40 bg-[#FB7185]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#FB7185] hover:bg-[#FB7185]/24"
                    >
                      DMP {mergedSmartViewport.symbolCounts.DAMPER}
                    </button>
                  )}
                  {mergedSmartViewport.symbolCounts.VAV + mergedSmartViewport.symbolCounts.FCU > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const first = mergedSmartViewport.symbols.find(
                          (s) => s.category === 'VAV' || s.category === 'FCU'
                        );
                        if (first) handleCountMatchingSmartSymbol(first);
                      }}
                      className="rounded border border-[#34D399]/40 bg-[#34D399]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#34D399] hover:bg-[#34D399]/24"
                    >
                      VAV/FCU{' '}
                      {mergedSmartViewport.symbolCounts.VAV + mergedSmartViewport.symbolCounts.FCU}
                    </button>
                  )}
                  {mergedSmartViewport.symbolCounts.TEE > 0 && (
                    <span className="rounded border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#00E5FF]">
                      TEE {mergedSmartViewport.symbolCounts.TEE}
                    </span>
                  )}
                </div>
              )}

              <div className="h-3 w-px shrink-0 bg-[#243040]" />

              <button
                type="button"
                aria-pressed={smartOverlayFilters.lines}
                onClick={() =>
                  setSmartOverlayFilters((prev) => ({ ...prev, lines: !prev.lines }))
                }
                className={`shrink-0 rounded px-1.5 py-0.5 font-semibold transition-colors ${
                  smartOverlayFilters.lines
                    ? 'bg-[#00E5FF]/18 text-[#00E5FF]'
                    : 'bg-[#0B0F14] text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                {t.smartToggleLines}
              </button>
              <button
                type="button"
                aria-pressed={smartOverlayFilters.symbols}
                onClick={() =>
                  setSmartOverlayFilters((prev) => ({ ...prev, symbols: !prev.symbols }))
                }
                className={`shrink-0 rounded px-1.5 py-0.5 font-semibold transition-colors ${
                  smartOverlayFilters.symbols
                    ? 'bg-[#34D399]/18 text-[#34D399]'
                    : 'bg-[#0B0F14] text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                {t.smartToggleSymbols}
              </button>
              <button
                type="button"
                aria-pressed={smartOverlayFilters.tags}
                onClick={() =>
                  setSmartOverlayFilters((prev) => ({ ...prev, tags: !prev.tags }))
                }
                className={`shrink-0 rounded px-1.5 py-0.5 font-semibold transition-colors ${
                  smartOverlayFilters.tags
                    ? 'bg-[#38BDF8]/18 text-[#38BDF8]'
                    : 'bg-[#0B0F14] text-[#64748B] hover:text-[#CBD5E1]'
                }`}
              >
                {t.smartToggleTags}
              </button>

              <button
                type="button"
                data-testid="smart-auto-profile-toggle"
                aria-pressed={!ductShapeManuallyLocked}
                onClick={() => setDuctShapeManuallyLocked((v) => !v)}
                className={`flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-semibold transition-colors ${
                  !ductShapeManuallyLocked
                    ? 'bg-[#F59E0B]/18 text-[#F59E0B]'
                    : 'bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {ductShapeManuallyLocked ? (
                  <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                ) : (
                  <Unlock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {ductShapeManuallyLocked ? t.smartLockedProfileLabel : t.smartAutoProfileLabel}
                </span>
              </button>

              <button
                type="button"
                data-testid="smart-ai-assist-btn"
                disabled={isSmartAiScanning}
                onClick={() => {
                  void handleRunSmartAiViewportAssist();
                }}
                className="flex shrink-0 items-center gap-1 rounded border border-[#A78BFA]/50 bg-[#A78BFA]/15 px-2 py-0.5 font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/28 disabled:opacity-50"
              >
                {isSmartAiScanning ? (
                  <Loader2 className="h-2.5 w-2.5 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                )}
                <span>{isSmartAiScanning ? t.smartAiAssistRunning : t.smartAiAssistBtn}</span>
              </button>

              {smartScanAiOverlay && (
                <button
                  type="button"
                  aria-label={t.cancel}
                  onClick={() => setSmartScanAiOverlay(null)}
                  className="flex shrink-0 items-center justify-center rounded p-0.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>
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
                      onClick={() => setZoomPreset(mul)}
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
                elbowSubMode={elbowSubMode}
                onChangeElbowSubMode={(mode) => {
                  setElbowSubMode(mode);
                  setPendingArcApex(null);
                  if (mode === 'THREE_PT') {
                    setHoveredCadArc(null);
                    setHoveredBridgeElbow(null);
                  }
                }}
                onChangePlacementMode={(mode) => {
                  setDuctPlacementMode(mode);
                  if (mode !== 'ELBOW_ARC') {
                    setPendingArcApex(null);
                    setPickedArcElbowState(null);
                    setHoveredBridgeElbow(null);
                  }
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
                pickedArcElbow={pickedArcElbowState?.resolution ?? null}
                onSelectPickedArcRole={handleSelectPickedArcRole}
                onApplyPickedArcElbow={handleApplyPickedArcElbow}
                onClearPickedArcElbow={() => setPickedArcElbowState(null)}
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
                          forceFirstSegment: true,
                        })
                      );
                    }
                  }
                }}
                events={mergedDuctEvents}
                onUpdateVertexEvent={handleUpdateDuctVertexEvent}
                hoveredArcLabel={
                  hoveredBridgeElbow
                    ? `${t.ductBridgeDetectedTag} · ${hoveredBridgeElbow.solution.sweepDeg}°${
                        hoveredBridgeElbow.solution.radiusMm
                          ? ` · R${hoveredBridgeElbow.solution.radiusMm}`
                          : ''
                      }`
                    : (hoveredCadArc?.label ?? hoveredCadElbow?.label ?? null)
                }
                hoveredElbowKind={
                  hoveredBridgeElbow
                    ? 'ARC'
                    : hoveredCadArc
                      ? 'ARC'
                      : (hoveredCadElbow?.hit.kind ?? null)
                }
                isAiReading={isAiReadingDuctRun}
                aiReadError={aiReadDuctError}
                aiReadSummary={aiReadDuctSummary}
                onAiReadRun={() => {
                  void handleAiReadFocusedDuctRun();
                }}
                onAutoAlignRun={handleAutoAlignDuctRun}
                onUndoLastPoint={() => {
                  if (pendingArcApex) {
                    setPendingArcApex(null);
                    return;
                  }
                  if (draftPoints.length === 0) return;
                  const remIdx = draftPoints.length - 1;
                  const remainingCount = remIdx;
                  setDraftPoints((prev) => prev.slice(0, -1));
                  setDraftSegmentCurves((prev) =>
                    prev.filter((c) => c.segmentIndex < Math.max(0, remIdx - 1))
                  );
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
                        diameterMm: lastRemSeg.diameterMm ? String(lastRemSeg.diameterMm) : ductDraftMeta.diameterMm,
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
                }}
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
              onChangeMode={(next) => {
                setClearanceLaserMode(next);
                setLockedClearanceSource(null);
                onUpdatePreferences({ clearanceLaserMode: next });
              }}
              onChangeCrossDir={setClearanceCrossDir}
              onUnlockSource={() => setLockedClearanceSource(null)}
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

          {/* Polyline / Shape / Layer Info Inspector */}
          {inspectedTarget &&
            renderedPage &&
            !selectedMeasurement &&
            !isScaleSelected &&
            !pendingQuickScale && (
              <ShapeInfoPanel
                target={inspectedTarget}
                language={language}
                pageWidthPx={renderedPage.width}
                pageHeightPx={renderedPage.height}
                calibration={currentCalibration}
                displayUnit={displayUnit}
                layers={dwgLayers}
                hiddenLayerIndices={hiddenLayerIndices}
                isolatedLayerIndex={isolatedLayerIndex}
                onHighlightEdge={setHighlightedEdgeIndex}
                onToggleClosed={handleToggleInspectedClosed}
                onMeasureDistance={(pts, lbl) => {
                  if (pts.length >= 2) {
                    if (pts.length === 2) {
                      commitDistance(pts[0], pts[1], lbl ?? '');
                    } else {
                      commitPolylineDistance(pts, lbl ?? '');
                    }
                    setInspectedTarget(null);
                    showToast(t.polylineCapturedNotice);
                  }
                }}
                onMeasureArea={(pts, lbl) => {
                  if (pts.length >= 3) {
                    commitArea(pts, lbl ?? '');
                    setInspectedTarget(null);
                    showToast(t.polygonCapturedNotice);
                  }
                }}
                onSetAsScale={(p1, p2) => {
                  setInspectedTarget(null);
                  setPendingQuickScale({ p1, p2 });
                }}
                onIsolateLayer={handleIsolateLayer}
                onToggleLayer={handleToggleLayerVisibility}
                onTakeoffLayer={handleTakeoffLayer}
                onClose={() => {
                  setInspectedTarget(null);
                  setHighlightedEdgeIndex(null);
                }}
              />
            )}

          {/* Universal Floating Measurement Edit Bar (Active across ALL tools when a measurement is selected) */}
          {selectedMeasurement &&
            renderedPage &&
            !pendingQuickScale &&
            !ductLeaderPickTarget &&
            editingDuctMeasurement === null &&
            draftPoints.length === 0 && (
              <FloatingMeasurementEditBar
                item={selectedMeasurement}
                language={language}
                pageWidthPx={renderedPage.width}
                pageHeightPx={renderedPage.height}
                calibration={currentCalibration}
                displayUnit={displayUnit}
                focusedVertexIndex={
                  focusedVertex?.scope === 'MEASUREMENT' &&
                  focusedVertex.itemId === selectedMeasurement.id
                    ? focusedVertex.vertexIndex
                    : null
                }
                onSelectVertex={(vIdx) =>
                  setFocusedVertex({
                    scope: 'MEASUREMENT',
                    itemId: selectedMeasurement.id,
                    vertexIndex: vIdx,
                  })
                }
                onInsertMidpointAfterVertex={(vIdx) => {
                  if (selectedMeasurement.points.length < 2) return;
                  const segIdx = Math.min(vIdx, selectedMeasurement.points.length - 2);
                  const a = selectedMeasurement.points[segIdx];
                  const b = selectedMeasurement.points[segIdx + 1];
                  if (!a || !b) return;
                  const midPt: NormalizedPoint = {
                    x: (a.x + b.x) * 0.5,
                    y: (a.y + b.y) * 0.5,
                  };
                  const ins = insertVertexInDuctRun(
                    selectedMeasurement.points,
                    segIdx + 1,
                    midPt,
                    selectedMeasurement.ductMeta?.events ?? [],
                    selectedMeasurement.ductMeta?.segmentCurves ?? [],
                    selectedMeasurement.ductMeta?.segments ?? []
                  );
                  pushUndoSnapshot();
                  setMeasurements((prev) =>
                    prev.map((m) =>
                      m.id !== selectedMeasurement.id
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
                    itemId: selectedMeasurement.id,
                    vertexIndex: segIdx + 1,
                  });
                }}
                onDeleteVertex={(vIdx) =>
                  handleDeleteVertex('MEASUREMENT', vIdx, selectedMeasurement.id)
                }
                onNudgeVertex={(vIdx, dxPx, dyPx) =>
                  handleNudgeVertex('MEASUREMENT', vIdx, dxPx, dyPx, selectedMeasurement.id)
                }
                onUpdateLabel={handleUpdateLabel}
                onUpdateStyle={handleUpdateStyle}
                onOpenEditDuctSpecs={(item) => handleOpenEditDuctMeta(item)}
                onTransformCurve={handleTransformCurveMeasurement}
                onDeleteItem={handleDeleteById}
                onClose={() => {
                  setSelectedId(null);
                  setFocusedVertex(null);
                }}
                colorPalette={LINE_COLOR_PALETTE}
                strokeWidths={STROKE_WIDTH_OPTIONS}
              />
            )}

          {/* Selected Scale Reference Inspector (Bottom Sheet on Mobile, Corner Card on Desktop) */}
          {isScaleSelected &&
            currentCalibration &&
            renderedPage &&
            !pendingQuickScale &&
            !selectedMeasurement && (
              <>
                <div
                  className={`fixed inset-0 z-30 bg-black/45 sm:hidden ${
                    activeTool !== 'PAN' ? 'hidden' : ''
                  }`}
                  onClick={() => setIsScaleSelected(false)}
                  aria-hidden="true"
                />
                <aside
                  aria-label={t.scaleInspectorTitle}
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`${
                    activeTool !== 'PAN' ? 'hidden sm:block' : ''
                  } fixed inset-x-0 bottom-0 z-40 max-h-[65dvh] overscroll-y-contain overflow-y-auto rounded-t-2xl border-t border-[#FFB300]/50 bg-[#131A22] p-4 pb-safe shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-4 sm:end-4 sm:z-20 sm:max-h-none sm:w-76 sm:rounded-xl sm:border sm:bg-[#131A22]/98 sm:backdrop-blur-sm sm:pb-4`}
                >
                  <div className="mb-2 flex justify-center sm:hidden" aria-hidden="true">
                    <div className="h-1 w-10 rounded-full bg-[#334155]" />
                  </div>
                  <div className="mb-3 flex items-center justify-between border-b border-[#243040] pb-2.5">
                    <div className="flex items-center gap-2">
                      <Ruler className="h-4 w-4 text-[#FFB300]" aria-hidden="true" />
                      <span className="text-xs font-semibold text-[#F1F5F9]">
                        {t.scaleInspectorTitle}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label={t.cancel}
                      onClick={() => setIsScaleSelected(false)}
                      className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
                    >
                      <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                    </button>
                  </div>

                  <div className="mb-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[#94A3B8]">{t.realLengthLabel}</span>
                      <span className="font-mono-tabular font-semibold text-[#FFB300]">
                        {formatNumeric(currentCalibration.realLength)}{' '}
                        {t.units[currentCalibration.unit].short}
                      </span>
                    </div>
                    {pxPerDisplayUnit && (
                      <div className="flex items-center justify-between">
                        <span className="text-[#94A3B8]">{t.resultingRatioLabel}</span>
                        <span className="font-mono-tabular text-[#F1F5F9]" dir="ltr">
                          {t.scaleReadout(t.units[displayUnit].short, formatNumeric(pxPerDisplayUnit))}
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 border-t border-[#243040] pt-3">
                    <button
                      type="button"
                      onClick={() =>
                        setPendingCalModal({
                          p1: currentCalibration.p1,
                          p2: currentCalibration.p2,
                          isEditExisting: true,
                        })
                      }
                      className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#FFB300]/50 bg-[#FFB300]/15 px-3 py-1.5 text-xs font-semibold text-[#FFB300] transition-colors hover:bg-[#FFB300]/25 sm:min-h-0"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t.editCalibration}</span>
                    </button>

                    {project.pageCount > 1 ? (
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleClearCalibration(false)}
                          className="flex min-h-[42px] items-center justify-center gap-1 rounded-lg bg-[#FB7185]/15 px-2 py-1.5 text-[11px] font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/25 sm:min-h-0"
                        >
                          <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{t.clearScaleCurrentPage}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleClearCalibration(true)}
                          className="flex min-h-[42px] items-center justify-center gap-1 rounded-lg bg-[#FB7185]/15 px-2 py-1.5 text-[11px] font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/25 sm:min-h-0"
                        >
                          <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{t.clearScaleAllPages}</span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleClearCalibration(false)}
                        className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#FB7185]/15 px-3 py-1.5 text-xs font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/25 sm:min-h-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.cancelScale} (Del)</span>
                      </button>
                    )}
                  </div>
                </aside>
              </>
            )}

          {/* Quick Commands & Shortcuts Popover (Bottom Sheet on Mobile, Corner Card on Desktop) */}
          {isCommandsOpen && (
            <>
              <div
                className="fixed inset-0 z-30 bg-black/45 sm:hidden"
                onClick={() => setIsCommandsOpen(false)}
                aria-hidden="true"
              />
              <div
                role="dialog"
                aria-label={t.commandsTitle}
                onPointerDown={(e) => e.stopPropagation()}
                className="fixed inset-x-0 bottom-0 z-40 max-h-[70dvh] overscroll-y-contain overflow-y-auto rounded-t-2xl border-t border-[#243040] bg-[#131A22] p-4 pb-safe shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-14 sm:end-3 sm:w-80 sm:rounded-xl sm:border sm:bg-[#131A22]/98 sm:backdrop-blur-sm sm:pb-4"
              >
                <div className="mb-2 flex justify-center sm:hidden" aria-hidden="true">
                  <div className="h-1 w-10 rounded-full bg-[#334155]" />
                </div>
                <div className="mb-3 flex items-center justify-between border-b border-[#243040] pb-2">
                  <div className="flex items-center gap-2">
                    <HelpCircle className="h-4 w-4 text-[#00E5FF]" aria-hidden="true" />
                    <h3 className="text-xs font-semibold text-[#F1F5F9]">{t.commandsTitle}</h3>
                  </div>
                  <button
                    type="button"
                    aria-label={t.cancel}
                    onClick={() => setIsCommandsOpen(false)}
                    className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
                  >
                    <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                  </button>
                </div>
                <div className="space-y-3 text-xs">
                  <div>
                    <div className="font-semibold text-[#FFB300]">{t.cmdCancelScaleTitle}</div>
                    <p className="mt-0.5 leading-relaxed text-[#94A3B8]">{t.cmdCancelScaleDesc}</p>
                  </div>
                  <div>
                    <div className="font-semibold text-[#00E5FF]">{t.cmdDeleteLineTitle}</div>
                    <p className="mt-0.5 leading-relaxed text-[#94A3B8]">{t.cmdDeleteLineDesc}</p>
                  </div>
                  <div>
                    <div className="font-semibold text-[#FB7185]">{t.cmdCancelDrawTitle}</div>
                    <p className="mt-0.5 leading-relaxed text-[#94A3B8]">{t.cmdCancelDrawDesc}</p>
                  </div>
                  <div>
                    <div className="font-semibold text-[#34D399]">{t.cmdUndoTitle}</div>
                    <p className="mt-0.5 leading-relaxed text-[#94A3B8]">{t.cmdUndoDesc}</p>
                  </div>
                </div>
              </div>
            </>
          )}

          {/* Right-Click CAD Context Menu */}
          {contextMenu && (
            <div
              style={{ left: contextMenu.x, top: contextMenu.y }}
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute z-40 min-w-[210px] rounded-xl border border-[#243040] bg-[#131A22]/98 p-1.5 shadow-2xl backdrop-blur-sm"
            >
              {contextMenu.mode === 'DRAWING' && (
                <>
                  {draftPoints.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        setDraftPoints((pts) => pts.slice(0, -1));
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#F1F5F9] hover:bg-[#1B2430]"
                    >
                      <Undo2 className="h-3.5 w-3.5 text-[#00E5FF]" />
                      <span>{t.contextUndoPoint}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setDraftPoints([]);
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#FB7185] hover:bg-[#FB7185]/15"
                  >
                    <X className="h-3.5 w-3.5" />
                    <span>{t.contextCancelDraw}</span>
                  </button>
                </>
              )}

              {contextMenu.mode === 'PENDING_SCALE' && (
                <button
                  type="button"
                  onClick={() => {
                    setPendingQuickScale(null);
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#FB7185] hover:bg-[#FB7185]/15"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{t.contextCancelScale}</span>
                </button>
              )}

              {contextMenu.mode === 'MEASUREMENT' && contextMenu.target && (
                <button
                  type="button"
                  onClick={() => {
                    handleDeleteById(contextMenu.target!.itemId);
                    setContextMenu(null);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#FB7185] hover:bg-[#FB7185]/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t.contextDeleteLine}</span>
                </button>
              )}

              {contextMenu.mode === 'SCALE' && currentCalibration && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setPendingCalModal({
                        p1: currentCalibration.p1,
                        p2: currentCalibration.p2,
                        isEditExisting: true,
                      });
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#FFB300] hover:bg-[#1B2430]"
                  >
                    <SlidersHorizontal className="h-3.5 w-3.5" />
                    <span>{t.contextEditScale}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleClearCalibration(applyScaleToAllPages);
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#FB7185] hover:bg-[#FB7185]/15"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>{t.contextCancelScale}</span>
                  </button>
                </>
              )}

              {contextMenu.mode === 'VECTOR' && contextMenu.vectorTarget && (
                <>
                  <button
                    type="button"
                    data-testid="context-inspect-vector-btn"
                    onClick={() => {
                      setSelectedId(null);
                      setIsScaleSelected(false);
                      setInspectedTarget(contextMenu.vectorTarget!);
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#00E5FF] hover:bg-[#1B2430]"
                  >
                    <Info className="h-3.5 w-3.5" />
                    <span>{t.shapeInfoTitle}</span>
                  </button>
                  {contextMenu.vectorTarget.points.length >= 1 && (
                    <button
                      type="button"
                      data-testid="context-trace-path-btn"
                      onClick={() => {
                        const vt = contextMenu.vectorTarget!;
                        const mid =
                          vt.points.length >= 2
                            ? {
                                x: (vt.points[0].x + vt.points[1].x) * 0.5,
                                y: (vt.points[0].y + vt.points[1].y) * 0.5,
                              }
                            : vt.points[0];
                        setContextMenu(null);
                        setIsAiTraceMode(true);
                        void handleRunAiTracePath(mid);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#A78BFA] hover:bg-[#1B2430]"
                    >
                      <GitBranch className="h-3.5 w-3.5" />
                      <span>{t.aiTracePathBtn}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const vt = contextMenu.vectorTarget!;
                      if (vt.points.length === 2) {
                        commitDistance(vt.points[0], vt.points[1]);
                      } else if (vt.closed && vt.points.length >= 3) {
                        commitArea(vt.points);
                      } else if (vt.points.length >= 2) {
                        commitPolylineDistance(vt.points);
                      }
                      setContextMenu(null);
                    }}
                    className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#34D399] hover:bg-[#1B2430]"
                  >
                    <Ruler className="h-3.5 w-3.5" />
                    <span>
                      {contextMenu.vectorTarget.closed
                        ? t.shapeActionArea
                        : t.shapeActionDistance}
                    </span>
                  </button>
                  {contextMenu.vectorTarget.layerIndex !== undefined && (
                    <button
                      type="button"
                      onClick={() => {
                        handleIsolateLayer(contextMenu.vectorTarget!.layerIndex!);
                        setContextMenu(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#FFB300] hover:bg-[#1B2430]"
                    >
                      <Focus className="h-3.5 w-3.5" />
                      <span>{t.shapeIsolateLayer}</span>
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {/* Quick Inline Scale Bar anchored cleanly near gold line midpoint */}
          {pendingQuickScale && renderedPage && (
            <QuickScaleBar
              language={language}
              pageCount={project.pageCount}
              applyToAllPages={applyScaleToAllPages}
              onToggleApplyToAll={(val) =>
                onUpdatePreferences({ applyScaleToAllPages: val })
              }
              p1={pendingQuickScale.p1}
              p2={pendingQuickScale.p2}
              pageWidthPx={renderedPage.width}
              pageHeightPx={renderedPage.height}
              anchorScreenX={
                ((pendingQuickScale.p1.x + pendingQuickScale.p2.x) / 2) *
                  renderedPage.width *
                  zoom +
                pan.x
              }
              anchorScreenY={
                ((pendingQuickScale.p1.y + pendingQuickScale.p2.y) / 2) *
                  renderedPage.height *
                  zoom +
                pan.y
              }
              viewportWidth={viewportSize.width}
              viewportHeight={viewportSize.height}
              pdfHint={closestPdfHint}
              lastLength={preferences.lastReferenceLength}
              lastUnit={preferences.lastReferenceUnit}
              defaultUnit={displayUnit}
              onQuickApply={(len, unit, applyAll) =>
                applyScaleValues(pendingQuickScale.p1, pendingQuickScale.p2, len, unit, applyAll)
              }
              onOpenCustom={() => {
                setPendingCalModal({
                  p1: pendingQuickScale.p1,
                  p2: pendingQuickScale.p2,
                  isEditExisting: false,
                });
                setPendingQuickScale(null);
              }}
              onCancel={() => setPendingQuickScale(null)}
            />
          )}

          {/* Precision Magnifier Loupe (floats above finger on touch press-drag aim or beside dragged handles) */}
          <MagnifierLoupe
            visible={isActivelyPlacingOrDragging}
            sourceCanvas={renderedPage?.canvas ?? null}
            hdTile={primaryHdTile}
            normPoint={loupeNormPoint}
            snapInfo={loupeSnapInfo}
            language={language}
            accentColor={loupeAccent}
            screenX={loupeScreenX}
            screenY={loupeScreenY}
            viewportWidth={viewportSize.width}
            docked={loupeDocked}
            interacting={isGesturingFast || isPanningGesture}
            isMobileProfile={adaptiveProfile.isMobileProfile}
          />

          {/* Toast Feedback + Rapid Layer Action */}
          {toastMessage && (
            <div
              role="status"
              aria-live="polite"
              data-testid="workspace-toast"
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute top-16 left-1/2 z-30 flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-lg border border-[#34D399]/50 bg-[#131A22]/96 px-3.5 py-2 text-xs font-medium text-[#34D399] shadow-xl sm:top-14"
            >
              <span className="truncate">{toastMessage}</span>
              {toastAction && (
                <button
                  type="button"
                  data-testid="toast-all-on-layer-btn"
                  onClick={() => {
                    const idx = toastAction.layerIndex;
                    setToastMessage(null);
                    setToastAction(null);
                    handleTakeoffLayer(idx);
                  }}
                  className="shrink-0 rounded-md border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-2 py-0.5 text-[11px] font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 whitespace-nowrap"
                >
                  {toastAction.label}
                </button>
              )}
            </div>
          )}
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
                  setMeasurementSegmentMode('STRAIGHT');
                  setHoveredRadialPrimitive(null);
                  setLockedClearanceSource(null);
                  setLiveClearanceProbe(null);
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
        onChangeClearanceLaserMode={(nextMode) => {
          setClearanceLaserMode(nextMode);
          setLockedClearanceSource(null);
          onUpdatePreferences({ clearanceLaserMode: nextMode });
        }}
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
