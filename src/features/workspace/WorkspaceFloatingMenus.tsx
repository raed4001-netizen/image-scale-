import React from 'react';
import {
  CornerUpRight,
  Focus,
  GitBranch,
  HelpCircle,
  Info,
  Loader2,
  Ruler,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import type {
  AiBlueprintAnalysis,
  AiRecognizedShapeItem,
  AiSelectLineResult,
  AppLanguage,
  CadDiffAlignment,
  CadDiffViewMode,
  CadLayerInfo,
  ClearanceLaserMode,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSnapMode,
  DuctVertexEvent,
  DuctVertexOverride,
  HdViewportTile,
  InspectedVectorTarget,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfDimensionTextHint,
  Project,
  RenderedPage,
  SnapResult,
  ToolMode,
  UserPreferences,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import { computePolylineMetrics, convertLength, formatNumeric } from '../../utils/geometry';
import type { LocalPdfMatch } from '../../utils/pdfEngine';
import type { DwgScene } from '../../utils/dwgEngine';
import type { CadDiffSceneResult } from '../../utils/dwgDiffEngine';
import type {
  CadArcElbowHit,
  CadViewportElbowHighlight,
  SmartDuctDraftAnalysis,
} from '../../utils/smartDuctPathEngine';
import { insertVertexInDuctRun } from '../../utils/smartDuctPathEngine';
import type {
  ActiveDuctZoneState,
  MainDuctSizeSnapshot,
} from '../../utils/ductSnapAndReducer';
import {
  createActiveDuctZoneFromMeta,
  propagateMainDuctSizeToSegments,
} from '../../utils/ductSnapAndReducer';
import { remapDuctSegmentsOnDelete } from '../../utils/ductMainLineSegments';
import type { DuctLineCounterSummary } from '../../utils/ductOrderGroups';
import type { ParsedHvacCalloutInfo } from '../../utils/hvacLeaderTagEngine';
import type {
  ClearanceProbeResult,
  LockedClearanceSource,
} from '../../utils/clearanceMeasureEngine';
import type { FocusedVertexTarget } from '../ductTool/useDuctToolState';
import type {
  ApplyParsedCalloutToDuctToolParams,
  DuctLeaderPickTargetState,
} from '../ductTool/useDuctAiAndLeaderActions';
import type { ContextMenuState } from './useCanvasPointerAndGestureController';
import type { NearbyRunSymbolsResult } from '../ductTool/useDuctRunActions';
import { AiScanPanel } from '../../components/AiScanPanel';
import { AiSelectLineBar } from '../../components/AiSelectLineBar';
import { ClearanceHudBar } from '../../components/ClearanceHudBar';
import { DuctSegmentQuickEditPopover } from '../../components/DuctSegmentQuickEditPopover';
import { FloatingMeasurementEditBar } from '../../components/FloatingMeasurementEditBar';
import { MagnifierLoupe } from '../../components/MagnifierLoupe';
import { QuickScaleBar } from '../../components/QuickScaleBar';
import { ShapeInfoPanel } from '../../components/ShapeInfoPanel';
import {
  ReducerEndMetaState,
  SmartDuctDraftMetaState,
  SmartDuctRunHud,
} from '../../components/SmartDuctRunHud';
import { LINE_COLOR_PALETTE, STROKE_WIDTH_OPTIONS } from './workspaceConstants';

export interface WorkspaceFloatingMenusProps {
  project: Project;
  language: AppLanguage;
  renderedPage: RenderedPage | null;
  preferences: UserPreferences;
  displayUnit: MeasurementUnit;
  ductDimUnit: 'mm' | 'cm';
  applyScaleToAllPages: boolean;
  viewportSize: { width: number; height: number };
  zoom: number;
  pan: { x: number; y: number };
  isMobileProfile: boolean;
  activeTool: ToolMode;
  currentCalibration: PageCalibration | undefined;
  pxPerDisplayUnit: number | null;
  dwgLayers: CadLayerInfo[];
  hiddenLayerIndices: ReadonlySet<number>;
  isolatedLayerIndex: number | null;
  // Transient canvas overlays
  pendingQuickScale: { p1: NormalizedPoint; p2: NormalizedPoint } | null;
  closestPdfHint: PdfDimensionTextHint | null;
  selectedMeasurement: MeasurementItem | null;
  isScaleSelected: boolean;
  focusedVertex: FocusedVertexTarget | null;
  draftPoints: NormalizedPoint[];
  isQuantitiesOpen: boolean;
  isDuctOrderOpen: boolean;
  isLayersOpen: boolean;
  isAiPanelOpen: boolean;
  isAiSelectOpen: boolean;
  // Duct HUD & segment popover
  editingDuctMeasurement: MeasurementItem | null;
  editingDuctMeasurementId: string | null;
  activeDuctPoints: NormalizedPoint[];
  activeDuctCurves: DuctSegmentCurve[];
  activeDuctSegments: DuctSegmentSpec[];
  ductDraftSegments: DuctSegmentSpec[];
  ductDraftMeta: SmartDuctDraftMetaState;
  reducerEndMeta: ReducerEndMetaState;
  activeDuctZone: ActiveDuctZoneState;
  autoReducerOnDuctZoneChange: boolean;
  ductDrawMode: 'P2P' | 'AUTO';
  ductSnapMode: DuctSnapMode;
  ductPlacementMode: DuctPlacementMode;
  pendingArcApex: NormalizedPoint | null;
  smartDuctAnalysis: SmartDuctDraftAnalysis | null;
  ductLineCounter: DuctLineCounterSummary;
  existingDuctOptionGroups: string[];
  mergedDuctEvents: DuctVertexEvent[];
  hoveredCadArc: { hit: CadArcElbowHit; label: string } | null;
  hoveredCadElbow: { hit: CadViewportElbowHighlight; label: string } | null;
  isAiReadingDuctRun: boolean;
  aiReadDuctError: string | null;
  aiReadDuctSummary: string | null;
  ductHudSheetSignal: number;
  focusDuctSizeSignal: number;
  segmentFocusScrollSignal: number;
  focusedDuctSegmentIndex: number | null;
  aiReadingSegmentIndex: number | null;
  ductStopAtCrossLines: boolean;
  activeDuctSmartGuide: { upcomingStop?: unknown } | null;
  activeUpcomingStopLabel: string | null;
  liveDuctLineInfo: DuctLineInfoSnapshot | null;
  ductShapeManuallyLocked: boolean;
  activeRunNearbySymbols: NearbyRunSymbolsResult | null;
  activeDuctSpanLengthText: string | null;
  ductLeaderPickTarget: DuctLeaderPickTargetState | null;
  isAiReadingLeader: boolean;
  ductFlowUnitSignal: { unit: 'CFM' | 'LPS'; value: number } | null;
  quickEditSegPopover: { segIdx: number; clientX: number; clientY: number } | null;
  // Clearance
  clearanceLaserMode: ClearanceLaserMode;
  clearanceCrossDir: 'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W';
  activeClearanceProbe: ClearanceProbeResult | null;
  lockedClearanceSource: LockedClearanceSource | null;
  minClearanceMm: number;
  // AI select & scan
  aiSelectPrompt: string;
  isAiTapMode: boolean;
  isAiTraceMode: boolean;
  isAiSelecting: boolean;
  isAiViewScanning: boolean;
  aiScannedShapes: AiRecognizedShapeItem[];
  aiScannedSummary: string | null;
  aiSelectError: string | null;
  aiSelectResult: AiSelectLineResult | null;
  isAiScanning: boolean;
  aiError: string | null;
  localPdfMatches: LocalPdfMatch[];
  aiAnalysis: AiBlueprintAnalysis | null;
  traceSeqRef: React.MutableRefObject<number>;
  // DWG diff bar
  diffResult: CadDiffSceneResult | null;
  diffViewMode: CadDiffViewMode;
  diffAlignMode: CadDiffAlignment;
  // Shape inspector
  inspectedTarget: InspectedVectorTarget | null;
  // Commands, context menu, loupe & toast
  isCommandsOpen: boolean;
  contextMenu: ContextMenuState | null;
  isActivelyPlacingOrDragging: boolean;
  primaryHdTile: HdViewportTile | null;
  loupeNormPoint: NormalizedPoint | null;
  loupeSnapInfo: SnapResult | null;
  loupeAccent: string;
  loupeScreenX: number;
  loupeScreenY: number;
  loupeDocked: boolean;
  isGesturingFast: boolean;
  isPanningGesture: boolean;
  toastMessage: string | null;
  toastAction: { label: string; layerIndex: number } | null;
  // Refs
  tagReadMarqueeRef: React.MutableRefObject<NormalizedRect | null>;
  // Actions & setters
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  setDuctDrawMode: React.Dispatch<React.SetStateAction<'P2P' | 'AUTO'>>;
  handleChangeDuctSnapMode: (mode: DuctSnapMode) => void;
  setDuctPlacementMode: React.Dispatch<React.SetStateAction<DuctPlacementMode>>;
  setPendingArcApex: React.Dispatch<React.SetStateAction<NormalizedPoint | null>>;
  setReducerEndMeta: React.Dispatch<React.SetStateAction<ReducerEndMetaState>>;
  setActiveDuctZone: React.Dispatch<React.SetStateAction<ActiveDuctZoneState>>;
  handleReducerContinueNewSize: () => void;
  setFocusedVertex: React.Dispatch<React.SetStateAction<FocusedVertexTarget | null>>;
  handleDeleteVertex: (
    scope: 'DRAFT' | 'MEASUREMENT',
    vertexIndex: number,
    itemId?: string
  ) => void;
  handleBranchFromVertex: (vertexIndex: number) => void;
  setDuctSystemManuallySet: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctShapeManuallyLocked: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctDraftMeta: React.Dispatch<React.SetStateAction<SmartDuctDraftMetaState>>;
  setDuctDraftSegments: React.Dispatch<React.SetStateAction<DuctSegmentSpec[]>>;
  handleUpdateDuctVertexEvent: (
    vertexIndex: number,
    patch: Partial<DuctVertexEvent> | null
  ) => void;
  handleAiReadFocusedDuctRun: (segIdx?: number) => Promise<void>;
  handleAutoAlignDuctRun: () => void;
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  setDraftSegmentCurves: React.Dispatch<React.SetStateAction<DuctSegmentCurve[]>>;
  setDuctVertexOverrides: React.Dispatch<React.SetStateAction<Record<number, DuctVertexOverride>>>;
  resetDuctDraftState: () => void;
  handleFinishSmartDuctRun: () => void;
  setEditingDuctMeasurementId: React.Dispatch<React.SetStateAction<string | null>>;
  setFocusedDuctSegmentIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setQuickEditSegPopover: React.Dispatch<
    React.SetStateAction<{ segIdx: number; clientX: number; clientY: number } | null>
  >;
  setAiReadingSegmentIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setDuctStopAtCrossLines: React.Dispatch<React.SetStateAction<boolean>>;
  handleSnapDuctToStopLine: () => void;
  handleTraceFullLineWithBranches: (seedPoint?: NormalizedPoint) => void;
  handleAttachSymbolOrNearbyToRun: () => void;
  setAutoReducerOnDuctZoneChange: React.Dispatch<React.SetStateAction<boolean>>;
  handleUpdateDuctSegmentSpec: (segIdx: number, patch: Partial<DuctSegmentSpec> | null) => void;
  handleChangeDuctSegmentKind: (segIdx: number, kind: 'STRAIGHT' | 'REDUCER' | 'OFFSET') => void;
  handleCadFillSegment: (segIdx: number) => void;
  handleNudgeVertex: (
    scope: 'DRAFT' | 'MEASUREMENT',
    vertexIndex: number,
    dxPx: number,
    dyPx: number,
    itemId?: string
  ) => void;
  setTagReadMarqueeRect: React.Dispatch<React.SetStateAction<NormalizedRect | null>>;
  setDuctLeaderPickTarget: React.Dispatch<
    React.SetStateAction<DuctLeaderPickTargetState | null>
  >;
  applyParsedCalloutToDuctTool: (params: ApplyParsedCalloutToDuctToolParams) => void;
  setClearanceLaserMode: React.Dispatch<React.SetStateAction<ClearanceLaserMode>>;
  setLockedClearanceSource: React.Dispatch<React.SetStateAction<LockedClearanceSource | null>>;
  setClearanceCrossDir: React.Dispatch<
    React.SetStateAction<'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W'>
  >;
  setIsQuantitiesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsDuctOrderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setAiSelectPrompt: React.Dispatch<React.SetStateAction<string>>;
  setIsAiTapMode: React.Dispatch<React.SetStateAction<boolean>>;
  setIsAiTraceMode: React.Dispatch<React.SetStateAction<boolean>>;
  handleRunAiLineSelection: (tapNorm: NormalizedPoint | null) => Promise<void>;
  handleAiScanViewShapes: (filter?: 'ALL' | 'OPEN' | 'CLOSED') => Promise<void>;
  handleInspectAiScannedShape: (item: AiRecognizedShapeItem) => void;
  handleAddAllAiScannedShapes: () => void;
  handleCycleAiAlternative: () => void;
  setInspectedTarget: React.Dispatch<React.SetStateAction<InspectedVectorTarget | null>>;
  setIsAiSelectOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setAiSelectResult: React.Dispatch<React.SetStateAction<AiSelectLineResult | null>>;
  setAiTraceHypotheses: React.Dispatch<React.SetStateAction<never[]>> | ((val: never[]) => void);
  setAiSelectError: React.Dispatch<React.SetStateAction<string | null>>;
  setAiScannedShapes: React.Dispatch<React.SetStateAction<AiRecognizedShapeItem[]>>;
  setAiScannedSummary: React.Dispatch<React.SetStateAction<string | null>>;
  setDiffViewMode: React.Dispatch<React.SetStateAction<CadDiffViewMode>>;
  setDiffAlignMode: React.Dispatch<React.SetStateAction<CadDiffAlignment>>;
  setDiffRevisionDoc: React.Dispatch<
    React.SetStateAction<{ filename: string; rootScene: DwgScene } | null>
  >;
  handleApplyAiScale: (s: { p1: NormalizedPoint; p2: NormalizedPoint; suggestedLength: number; suggestedUnit: MeasurementUnit }) => void;
  handleAddAiDimension: (d: { p1: NormalizedPoint; p2: NormalizedPoint; label: string }) => void;
  handleAddAllAiDimensions: () => void;
  setIsAiPanelOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setHighlightedEdgeIndex: React.Dispatch<React.SetStateAction<number | null>>;
  handleToggleInspectedClosed: () => void;
  commitDistance: (p1: NormalizedPoint, p2: NormalizedPoint, label?: string) => void;
  commitPolylineDistance: (points: NormalizedPoint[], label?: string) => void;
  commitArea: (points: NormalizedPoint[], label?: string) => void;
  setPendingQuickScale: React.Dispatch<
    React.SetStateAction<{ p1: NormalizedPoint; p2: NormalizedPoint } | null>
  >;
  handleIsolateLayer: (layerIndex: number) => void;
  handleToggleLayerVisibility: (layerIndex: number) => void;
  handleTakeoffLayer: (layerIndex: number) => void;
  pushUndoSnapshot: () => void;
  setMeasurements: React.Dispatch<React.SetStateAction<MeasurementItem[]>>;
  handleUpdateLabel: (id: string, label: string) => void;
  handleUpdateStyle: (id: string, patch: { color?: string; strokeWidth?: number }) => void;
  handleOpenEditDuctMeta: (item: MeasurementItem) => void;
  handleDeleteById: (id: string) => void;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsScaleSelected: React.Dispatch<React.SetStateAction<boolean>>;
  setPendingCalModal: React.Dispatch<
    React.SetStateAction<{
      p1: NormalizedPoint;
      p2: NormalizedPoint;
      isEditExisting: boolean;
    } | null>
  >;
  handleClearCalibration: (clearAllPages: boolean) => void;
  setIsCommandsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setContextMenu: React.Dispatch<React.SetStateAction<ContextMenuState | null>>;
  handleRunAiTracePath: (seedPoint: NormalizedPoint) => Promise<void>;
  applyScaleValues: (
    p1: NormalizedPoint,
    p2: NormalizedPoint,
    realLength: number,
    unit: MeasurementUnit,
    applyAll?: boolean
  ) => void;
  showToast: (
    msg: string,
    action?: { label: string; layerIndex: number } | null
  ) => void;
  setToastMessage: React.Dispatch<React.SetStateAction<string | null>>;
  setToastAction: React.Dispatch<
    React.SetStateAction<{ label: string; layerIndex: number } | null>
  >;
}

export const WorkspaceFloatingMenus: React.FC<WorkspaceFloatingMenusProps> = ({
  project,
  language,
  renderedPage,
  preferences,
  displayUnit,
  ductDimUnit,
  applyScaleToAllPages,
  viewportSize,
  zoom,
  pan,
  isMobileProfile,
  activeTool,
  currentCalibration,
  pxPerDisplayUnit,
  dwgLayers,
  hiddenLayerIndices,
  isolatedLayerIndex,
  pendingQuickScale,
  closestPdfHint,
  selectedMeasurement,
  isScaleSelected,
  focusedVertex,
  draftPoints,
  isQuantitiesOpen,
  isDuctOrderOpen,
  isLayersOpen,
  isAiPanelOpen,
  isAiSelectOpen,
  editingDuctMeasurement,
  editingDuctMeasurementId,
  activeDuctPoints,
  activeDuctCurves,
  activeDuctSegments,
  ductDraftSegments,
  ductDraftMeta,
  reducerEndMeta,
  activeDuctZone,
  autoReducerOnDuctZoneChange,
  ductDrawMode,
  ductSnapMode,
  ductPlacementMode,
  pendingArcApex,
  smartDuctAnalysis,
  ductLineCounter,
  existingDuctOptionGroups,
  mergedDuctEvents,
  hoveredCadArc,
  hoveredCadElbow,
  isAiReadingDuctRun,
  aiReadDuctError,
  aiReadDuctSummary,
  ductHudSheetSignal,
  focusDuctSizeSignal,
  segmentFocusScrollSignal,
  focusedDuctSegmentIndex,
  aiReadingSegmentIndex,
  ductStopAtCrossLines,
  activeDuctSmartGuide,
  activeUpcomingStopLabel,
  liveDuctLineInfo,
  ductShapeManuallyLocked,
  activeRunNearbySymbols,
  activeDuctSpanLengthText,
  ductLeaderPickTarget,
  isAiReadingLeader,
  ductFlowUnitSignal,
  quickEditSegPopover,
  clearanceLaserMode,
  clearanceCrossDir,
  activeClearanceProbe,
  lockedClearanceSource,
  minClearanceMm,
  aiSelectPrompt,
  isAiTapMode,
  isAiTraceMode,
  isAiSelecting,
  isAiViewScanning,
  aiScannedShapes,
  aiScannedSummary,
  aiSelectError,
  aiSelectResult,
  isAiScanning,
  aiError,
  localPdfMatches,
  aiAnalysis,
  traceSeqRef,
  diffResult,
  diffViewMode,
  diffAlignMode,
  inspectedTarget,
  isCommandsOpen,
  contextMenu,
  isActivelyPlacingOrDragging,
  primaryHdTile,
  loupeNormPoint,
  loupeSnapInfo,
  loupeAccent,
  loupeScreenX,
  loupeScreenY,
  loupeDocked,
  isGesturingFast,
  isPanningGesture,
  toastMessage,
  toastAction,
  tagReadMarqueeRef,
  onUpdatePreferences,
  setDuctDrawMode,
  handleChangeDuctSnapMode,
  setDuctPlacementMode,
  setPendingArcApex,
  setReducerEndMeta,
  setActiveDuctZone,
  handleReducerContinueNewSize,
  setFocusedVertex,
  handleDeleteVertex,
  handleBranchFromVertex,
  setDuctSystemManuallySet,
  setDuctShapeManuallyLocked,
  setDuctDraftMeta,
  setDuctDraftSegments,
  handleUpdateDuctVertexEvent,
  handleAiReadFocusedDuctRun,
  handleAutoAlignDuctRun,
  setDraftPoints,
  setDraftSegmentCurves,
  setDuctVertexOverrides,
  resetDuctDraftState,
  handleFinishSmartDuctRun,
  setEditingDuctMeasurementId,
  setFocusedDuctSegmentIndex,
  setQuickEditSegPopover,
  setAiReadingSegmentIndex,
  setDuctStopAtCrossLines,
  handleSnapDuctToStopLine,
  handleTraceFullLineWithBranches,
  handleAttachSymbolOrNearbyToRun,
  setAutoReducerOnDuctZoneChange,
  handleUpdateDuctSegmentSpec,
  handleChangeDuctSegmentKind,
  handleCadFillSegment,
  handleNudgeVertex,
  setTagReadMarqueeRect,
  setDuctLeaderPickTarget,
  applyParsedCalloutToDuctTool,
  setClearanceLaserMode,
  setLockedClearanceSource,
  setClearanceCrossDir,
  setIsQuantitiesOpen,
  setIsDuctOrderOpen,
  setAiSelectPrompt,
  setIsAiTapMode,
  setIsAiTraceMode,
  handleRunAiLineSelection,
  handleAiScanViewShapes,
  handleInspectAiScannedShape,
  handleAddAllAiScannedShapes,
  handleCycleAiAlternative,
  setInspectedTarget,
  setIsAiSelectOpen,
  setAiSelectResult,
  setAiTraceHypotheses,
  setAiSelectError,
  setAiScannedShapes,
  setAiScannedSummary,
  setDiffViewMode,
  setDiffAlignMode,
  setDiffRevisionDoc,
  handleApplyAiScale,
  handleAddAiDimension,
  handleAddAllAiDimensions,
  setIsAiPanelOpen,
  setHighlightedEdgeIndex,
  handleToggleInspectedClosed,
  commitDistance,
  commitPolylineDistance,
  commitArea,
  setPendingQuickScale,
  handleIsolateLayer,
  handleToggleLayerVisibility,
  handleTakeoffLayer,
  pushUndoSnapshot,
  setMeasurements,
  handleUpdateLabel,
  handleUpdateStyle,
  handleOpenEditDuctMeta,
  handleDeleteById,
  setSelectedId,
  setIsScaleSelected,
  setPendingCalModal,
  handleClearCalibration,
  setIsCommandsOpen,
  setContextMenu,
  handleRunAiTracePath,
  applyScaleValues,
  showToast,
  setToastMessage,
  setToastAction,
}) => {
  const t = TRANSLATIONS[language];

  return (
    <>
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
                ...(patch.reducerAlignment !== undefined ? { hasExplicitAlignment: true } : {}),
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
                  ...(patch.eccentricSide !== undefined ? { eccentricSide: patch.eccentricSide } : {}),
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
                cfm: Number(ductDraftMeta.cfm) > 0 ? Math.round(Number(ductDraftMeta.cfm)) : undefined,
              };
              const mergedDraft = { ...ductDraftMeta, ...patch };
              const nextMainSnap: MainDuctSizeSnapshot = {
                shape: mergedDraft.shape,
                widthMm:
                  Number(mergedDraft.widthMm) > 0 ? Math.round(Number(mergedDraft.widthMm)) : undefined,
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
                ...(patch.reducerAlignment !== undefined ? { hasExplicitReducerAlignment: true } : {}),
                isOverriddenFromMain: keepSynced
                  ? false
                  : (patch.isOverriddenFromMain ?? prev.isOverriddenFromMain),
              }));
              if (keepSynced) {
                setDuctDraftMeta((prev) => ({
                  ...prev,
                  ...(patch.shape !== undefined ? { shape: patch.shape } : {}),
                  ...(patch.widthMm !== undefined
                    ? { widthMm: patch.widthMm, sizeTagSource: 'MANUAL' }
                    : {}),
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
            spec={activeDuctSegments.find((s) => s.segmentIndex === quickEditSegPopover.segIdx)}
            prevSpec={
              quickEditSegPopover.segIdx > 0
                ? activeDuctSegments.find((s) => s.segmentIndex === quickEditSegPopover.segIdx - 1)
                : undefined
            }
            section={smartDuctAnalysis?.sections?.[quickEditSegPopover.segIdx]}
            prevSection={
              quickEditSegPopover.segIdx > 0
                ? smartDuctAnalysis?.sections?.[quickEditSegPopover.segIdx - 1]
                : undefined
            }
            curve={activeDuctCurves.find((c) => c.segmentIndex === quickEditSegPopover.segIdx)}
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
            draftPoints.length > 0 ? 'bottom-[74px] sm:bottom-[82px]' : 'bottom-3 sm:bottom-4'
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
            onClick={() => setDiffAlignMode((m) => (m === 'WORLD' ? 'BOUNDS' : 'WORLD'))}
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
                  {contextMenu.vectorTarget.closed ? t.shapeActionArea : t.shapeActionDistance}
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
          onToggleApplyToAll={(val) => onUpdatePreferences({ applyScaleToAllPages: val })}
          p1={pendingQuickScale.p1}
          p2={pendingQuickScale.p2}
          pageWidthPx={renderedPage.width}
          pageHeightPx={renderedPage.height}
          anchorScreenX={
            ((pendingQuickScale.p1.x + pendingQuickScale.p2.x) / 2) * renderedPage.width * zoom +
            pan.x
          }
          anchorScreenY={
            ((pendingQuickScale.p1.y + pendingQuickScale.p2.y) / 2) * renderedPage.height * zoom +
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
        isMobileProfile={isMobileProfile}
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
    </>
  );
};
