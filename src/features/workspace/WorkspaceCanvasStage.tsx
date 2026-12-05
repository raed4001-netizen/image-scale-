import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUp,
  Check,
  Eye,
  Focus,
  Info,
  ListPlus,
  Maximize2,
  Moon,
  Plus,
  Sparkles,
  Sun,
  TableProperties,
  Tag,
  Trash2,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  AppLanguage,
  CadLayerInfo,
  ClearanceLaserMode,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctSegmentCurve,
  EngineLoadProgress,
  GiantDuctTraceResult,
  HdViewportTile,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  Project,
  RenderedPage,
  SmartDetectedHvacSymbol,
  SnapResult,
  ToolMode,
  UserPreferences,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import { formatVisualPolarAngleDeg } from '../../utils/snapEngine';
import type { LoadedDocument } from '../../utils/pdfEngine';
import type { LayerDetectedSummary } from '../../utils/cadGeometry';
import type { WebGLCadViewportController } from '../../utils/webglCadRenderer';
import type { ClearanceProbeResult, LockedClearanceSource } from '../../utils/clearanceMeasureEngine';
import type { CrosshairResolvedResult } from '../ductTool/ductAimingHelpers';
import type { FocusedVertexTarget } from '../ductTool/useDuctToolState';
import type { DuctLeaderPickTargetState } from '../ductTool/useDuctAiAndLeaderActions';
import type {
  MergedSmartViewportState,
  SmartScanAiOverlayState,
} from '../ductTool/useDuctViewportScanners';
import { BlueprintMinimap } from '../../components/BlueprintMinimap';
import { DynamicScaleBar } from '../../components/DynamicScaleBar';
import { EngineProgressCard } from '../../components/EngineProgressCard';
import {
  DuctFloatingLineInfoReadout,
  DuctSmartDetectStrip,
} from '../ductTool/DuctFloatingOverlays';
import type { WorkspaceSettingsTabId } from '../../utils/settingsTabsConfig';
import { HdRoiTileLayer } from './HdRoiTileLayer';
import {
  WorkspaceCanvasSvgOverlay,
  WorkspaceCanvasSvgOverlayProps,
} from './WorkspaceCanvasSvgOverlay';
import { getHdTileUid, TOOL_COLORS } from './workspaceConstants';

export interface WorkspaceCanvasStageProps {
  project: Project;
  language: AppLanguage;
  doc: LoadedDocument | null;
  currentPageIndex: number;
  renderedPage: RenderedPage | null;
  visibleHdTiles: HdViewportTile[];
  isLoadingDoc: boolean;
  docLoadProgress: EngineLoadProgress | null;
  cadIndexProgress: { percent: number } | null;
  docError: string | null;
  displayUnit: MeasurementUnit;
  pxPerDisplayUnit: number | null;
  currentCalibration: PageCalibration | undefined;
  activeTool: ToolMode;
  ductDrawMode: 'P2P' | 'AUTO';
  ductPlacementMode: DuctPlacementMode;
  geometrySnapEnabled: boolean;
  chainMode: boolean;
  showMeasurementLabels: boolean;
  highlightLayerShapes: boolean;
  cadDarkMode: boolean;
  cadLineWeight: number;
  isWebGLCadActive: boolean;
  activeSpotlightLayerIndex: number | null;
  isolatedLayerObj: CadLayerInfo | null;
  isolatedLayerSummary: LayerDetectedSummary | null;
  pageMeasurementsTotals: {
    count: number;
    distanceCount: number;
    areaCount: number;
    totalLengthText: string;
    totalAreaText: string;
  } | null;
  currentPageMeasurementsCount: number;
  undoCount: number;
  selectedId: string | null;
  selectedMeasurement: MeasurementItem | null;
  draftPoints: NormalizedPoint[];
  activeDuctPointsLength: number;
  draftSegmentCurves: DuctSegmentCurve[];
  focusedVertex: FocusedVertexTarget | null;
  draftNudgeStepPx: 1 | 5;
  editingDuctMeasurement: MeasurementItem | null;
  isPanningGesture: boolean;
  isGesturingFast: boolean;
  isDraggingAnyHandle: boolean;
  isLayerPickerActive: boolean;
  isAiTapMode: boolean;
  isAiTraceMode: boolean;
  isAiPanelOpen: boolean;
  isAiSelectOpen: boolean;
  isDuctBoxScanMode: boolean;
  ductMarqueePurpose: 'SCAN' | 'ZONE_NETWORK';
  isSymbolMatchMode: boolean;
  ductLeaderPickTarget: DuctLeaderPickTargetState | null;
  pendingQuickScale: { p1: NormalizedPoint; p2: NormalizedPoint } | null;
  isCrosshairActive: boolean;
  isDesktopMouseAiming: boolean;
  isTouchPressAiming: boolean;
  isHintDismissed: boolean;
  loupeDocked: boolean;
  hoverScreen: { x: number; y: number };
  viewportSize: { width: number; height: number };
  pan: { x: number; y: number };
  zoom: number;
  zoomPercent: number;
  fullFitScale: number;
  focusFitScale: number;
  cadViewMode: 'FOCUS' | 'FULL';
  focusBounds: NormalizedRect | null;
  isDisplayMenuOpen: boolean;
  isZoomPresetsOpen: boolean;
  isQuantitiesOpen: boolean;
  canReturnToQuantities: boolean;
  snapInfo: SnapResult | null;
  liveDuctLineInfo: DuctLineInfoSnapshot | null;
  hoveredSmartSymbol: SmartDetectedHvacSymbol | null;
  hoveredGiantDuct: GiantDuctTraceResult | null;
  activeDuctSmartGuide: { upcomingStop?: unknown } | null;
  mergedSmartViewport: MergedSmartViewportState;
  smartOverlayFilters: { lines: boolean; symbols: boolean; tags: boolean };
  ductShapeManuallyLocked: boolean;
  isSmartAiScanning: boolean;
  smartScanAiOverlay: SmartScanAiOverlayState | null;
  clearanceLaserMode: ClearanceLaserMode;
  lockedClearanceSource: LockedClearanceSource | null;
  crosshairResolved: CrosshairResolvedResult;
  // Refs
  viewportRef: React.RefObject<HTMLDivElement | null>;
  baseTransformRef: React.RefObject<HTMLDivElement | null>;
  baseCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  webglCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  cadTextCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  webglCtrlRef: React.RefObject<WebGLCadViewportController | null>;
  layerSpotlightCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  stageTransformRef: React.RefObject<HTMLDivElement | null>;
  liveTransformRef: React.MutableRefObject<{ zoom: number; panX: number; panY: number }>;
  hdTileWrapperRefs: React.MutableRefObject<Map<HdViewportTile, HTMLDivElement>>;
  hoverRafRef: React.MutableRefObject<number | null>;
  latestHoverProbeRef: React.MutableRefObject<unknown>;
  isPanningGestureRef: React.MutableRefObject<boolean>;
  isGesturingFastRef: React.MutableRefObject<boolean>;
  ductBoxMarqueeRef: React.MutableRefObject<NormalizedRect | null>;
  // Pointer handlers
  handlePointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  handlePointerMove: (e: React.PointerEvent<HTMLDivElement>) => void;
  handlePointerUp: (e: React.PointerEvent<HTMLDivElement>) => void;
  handlePointerCancel: (e: React.PointerEvent<HTMLDivElement>) => void;
  handleContextMenu: (e: React.MouseEvent<HTMLDivElement>) => void;
  clearTouchHoldTimer: () => void;
  setTouchAimState: React.Dispatch<
    React.SetStateAction<{
      norm: NormalizedPoint;
      snap: SnapResult | null;
      screenX: number;
      screenY: number;
    } | null>
  >;
  setHoverNorm: React.Dispatch<React.SetStateAction<NormalizedPoint | null>>;
  setSnapInfo: React.Dispatch<React.SetStateAction<SnapResult | null>>;
  setHoveredSegment: React.Dispatch<React.SetStateAction<WorkspaceCanvasSvgOverlayProps['hoveredSegment']>>;
  setHoveredShape: React.Dispatch<React.SetStateAction<WorkspaceCanvasSvgOverlayProps['hoveredShape']>>;
  setHoveredGiantDuct: React.Dispatch<React.SetStateAction<GiantDuctTraceResult | null>>;
  setHoveredCenterline: React.Dispatch<
    React.SetStateAction<WorkspaceCanvasSvgOverlayProps['hoveredCenterline']>
  >;
  setHoveredDuctGuide: React.Dispatch<
    React.SetStateAction<WorkspaceCanvasSvgOverlayProps['activeDuctSmartGuide']>
  >;
  setHoveredCadArc: React.Dispatch<React.SetStateAction<WorkspaceCanvasSvgOverlayProps['hoveredCadArc']>>;
  setHoveredSmartSymbol: React.Dispatch<React.SetStateAction<SmartDetectedHvacSymbol | null>>;
  setLiveClearanceProbe: React.Dispatch<React.SetStateAction<ClearanceProbeResult | null>>;
  setCanvasHoveredMeasurementId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsPointerDownOnCanvas: React.Dispatch<React.SetStateAction<boolean>>;
  setIsPanningGesture: React.Dispatch<React.SetStateAction<boolean>>;
  setIsGesturingFast: React.Dispatch<React.SetStateAction<boolean>>;
  // Canvas stage actions
  handleCountMatchingSmartSymbol: (sym: SmartDetectedHvacSymbol) => void;
  handleAttachSymbolOrNearbyToRun: (sym?: SmartDetectedHvacSymbol) => void;
  commitTracedGiantDuct: (trace: GiantDuctTraceResult) => void;
  handleTraceFullLineWithBranches: (seedPoint?: NormalizedPoint) => void;
  handleCommitCrosshairPoint: () => void;
  handleNudgeVertex: (
    scope: 'DRAFT' | 'MEASUREMENT',
    vertexIndex: number,
    dxPx: number,
    dyPx: number,
    itemId?: string
  ) => void;
  setDraftNudgeStepPx: React.Dispatch<React.SetStateAction<1 | 5>>;
  handleSnapDuctToStopLine: () => void;
  handleReducerContinueNewSize: () => void;
  handleFinishSmartDuctRun: () => void;
  handleQuickCaptureCrosshairShape: () => void;
  handleQuickCaptureCrosshairLine: () => void;
  handleInspectShape: WorkspaceCanvasSvgOverlayProps['inspectedTarget'] extends infer _ ? (shape: NonNullable<WorkspaceCanvasSvgOverlayProps['hoveredShape']>['shape']) => void : never;
  handleInspectSegment: (seg: NonNullable<WorkspaceCanvasSvgOverlayProps['hoveredSegment']>['segment']) => void;
  commitArea: (points: NormalizedPoint[], label?: string) => void;
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  handleQuickDockUndo: () => void;
  handleQuickDockDeleteOrCancel: () => void;
  setIsHintDismissed: React.Dispatch<React.SetStateAction<boolean>>;
  setSmartOverlayFilters: React.Dispatch<
    React.SetStateAction<{ lines: boolean; symbols: boolean; tags: boolean }>
  >;
  setDuctShapeManuallyLocked: React.Dispatch<React.SetStateAction<boolean>>;
  setSmartScanAiOverlay: React.Dispatch<React.SetStateAction<SmartScanAiOverlayState | null>>;
  handleRunSmartAiViewportAssist: () => Promise<void>;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  handleTakeoffLayer: (layerIndex: number) => void;
  handleShowAllLayers: () => void;
  setIsQuantitiesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setSettingsActiveTab: React.Dispatch<React.SetStateAction<WorkspaceSettingsTabId>>;
  setIsDisplayMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsZoomPresetsOpen: React.Dispatch<React.SetStateAction<boolean>>;
  zoomBy: (factor: number) => void;
  fitFocusDrawing: () => void;
  fitFullView: () => void;
  fitView: () => void;
  setZoomPreset: (multiplier: number) => void;
  handlePanToNormalized: (nx: number, ny: number) => void;
  setCanReturnToQuantities: React.Dispatch<React.SetStateAction<boolean>>;
  setIsDuctBoxScanMode: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctMarqueePurpose: React.Dispatch<React.SetStateAction<'SCAN' | 'ZONE_NETWORK'>>;
  setDuctBoxMarqueeRect: React.Dispatch<React.SetStateAction<NormalizedRect | null>>;
  // SVG overlay props (minus renderedPage which is passed here when non-null)
  svgOverlayProps: Omit<WorkspaceCanvasSvgOverlayProps, 'renderedPage'>;
  children?: React.ReactNode;
}

export const WorkspaceCanvasStage: React.FC<WorkspaceCanvasStageProps> = ({
  project,
  language,
  doc,
  currentPageIndex,
  renderedPage,
  visibleHdTiles,
  isLoadingDoc,
  docLoadProgress,
  cadIndexProgress,
  docError,
  displayUnit,
  pxPerDisplayUnit,
  currentCalibration,
  activeTool,
  ductDrawMode,
  ductPlacementMode,
  geometrySnapEnabled,
  chainMode,
  showMeasurementLabels,
  highlightLayerShapes,
  cadDarkMode,
  cadLineWeight,
  isWebGLCadActive,
  activeSpotlightLayerIndex,
  isolatedLayerObj,
  isolatedLayerSummary,
  pageMeasurementsTotals,
  currentPageMeasurementsCount,
  undoCount,
  selectedId,
  selectedMeasurement,
  draftPoints,
  activeDuctPointsLength,
  draftSegmentCurves,
  focusedVertex,
  draftNudgeStepPx,
  editingDuctMeasurement,
  isPanningGesture,
  isGesturingFast,
  isDraggingAnyHandle,
  isLayerPickerActive,
  isAiTapMode,
  isAiTraceMode,
  isAiPanelOpen,
  isAiSelectOpen,
  isDuctBoxScanMode,
  ductMarqueePurpose,
  isSymbolMatchMode,
  ductLeaderPickTarget,
  pendingQuickScale,
  isCrosshairActive,
  isDesktopMouseAiming,
  isTouchPressAiming,
  isHintDismissed,
  loupeDocked,
  hoverScreen,
  viewportSize,
  pan,
  zoom,
  zoomPercent,
  fullFitScale,
  focusFitScale,
  cadViewMode,
  focusBounds,
  isDisplayMenuOpen,
  isZoomPresetsOpen,
  isQuantitiesOpen,
  canReturnToQuantities,
  snapInfo,
  liveDuctLineInfo,
  hoveredSmartSymbol,
  hoveredGiantDuct,
  activeDuctSmartGuide,
  mergedSmartViewport,
  smartOverlayFilters,
  ductShapeManuallyLocked,
  isSmartAiScanning,
  smartScanAiOverlay,
  clearanceLaserMode,
  lockedClearanceSource,
  crosshairResolved,
  viewportRef,
  baseTransformRef,
  baseCanvasRef,
  webglCanvasRef,
  cadTextCanvasRef,
  webglCtrlRef,
  layerSpotlightCanvasRef,
  stageTransformRef,
  liveTransformRef,
  hdTileWrapperRefs,
  hoverRafRef,
  latestHoverProbeRef,
  isPanningGestureRef,
  isGesturingFastRef,
  ductBoxMarqueeRef,
  handlePointerDown,
  handlePointerMove,
  handlePointerUp,
  handlePointerCancel,
  handleContextMenu,
  clearTouchHoldTimer,
  setTouchAimState,
  setHoverNorm,
  setSnapInfo,
  setHoveredSegment,
  setHoveredShape,
  setHoveredGiantDuct,
  setHoveredCenterline,
  setHoveredDuctGuide,
  setHoveredCadArc,
  setHoveredSmartSymbol,
  setLiveClearanceProbe,
  setCanvasHoveredMeasurementId,
  setIsPointerDownOnCanvas,
  setIsPanningGesture,
  setIsGesturingFast,
  handleCountMatchingSmartSymbol,
  handleAttachSymbolOrNearbyToRun,
  commitTracedGiantDuct,
  handleTraceFullLineWithBranches,
  handleCommitCrosshairPoint,
  handleNudgeVertex,
  setDraftNudgeStepPx,
  handleSnapDuctToStopLine,
  handleReducerContinueNewSize,
  handleFinishSmartDuctRun,
  handleQuickCaptureCrosshairShape,
  handleQuickCaptureCrosshairLine,
  handleInspectShape,
  handleInspectSegment,
  commitArea,
  setDraftPoints,
  handleQuickDockUndo,
  handleQuickDockDeleteOrCancel,
  setIsHintDismissed,
  setSmartOverlayFilters,
  setDuctShapeManuallyLocked,
  setSmartScanAiOverlay,
  handleRunSmartAiViewportAssist,
  onUpdatePreferences,
  handleTakeoffLayer,
  handleShowAllLayers,
  setIsQuantitiesOpen,
  setSettingsActiveTab,
  setIsDisplayMenuOpen,
  setIsZoomPresetsOpen,
  zoomBy,
  fitFocusDrawing,
  fitFullView,
  fitView,
  setZoomPreset,
  handlePanToNormalized,
  setCanReturnToQuantities,
  setIsDuctBoxScanMode,
  setDuctMarqueePurpose,
  setDuctBoxMarqueeRect,
  svgOverlayProps,
  children,
}) => {
  const t = TRANSLATIONS[language];

  return (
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
            <WorkspaceCanvasSvgOverlay {...svgOverlayProps} renderedPage={renderedPage} />
          </div>
        </>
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
            activeDuctPointsLength={activeDuctPointsLength}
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
            <g stroke="#0B0F14" strokeOpacity={0.75} strokeWidth="3.5" strokeLinecap="round">
              <line x1="28" y1="2" x2="28" y2="19" />
              <line x1="28" y1="37" x2="28" y2="54" />
              <line x1="2" y1="28" x2="19" y2="28" />
              <line x1="37" y1="28" x2="54" y2="28" />
              <circle cx="28" cy="28" r="9" fill="none" />
            </g>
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

      {/* Floating Quick Action Dock (+ Add Point / Pick Line / Nudge / Finish / Undo / Delete) */}
      {isCrosshairActive &&
        (!selectedMeasurement || draftPoints.length > 0) &&
        (!isDesktopMouseAiming ||
          draftPoints.length > 0 ||
          (activeTool === 'DUCT' && ductDrawMode === 'P2P' && Boolean(activeDuctSmartGuide))) && (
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

            {draftPoints.length > 0 &&
              activeTool !== 'DUCT' &&
              (() => {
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
                    {draftPoints.length === 0 ? t.ductCaptureBoundedSegBtn : t.ductSnapToStopBtn}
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
              disabled={draftPoints.length === 0 && undoCount === 0}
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
                currentPageMeasurementsCount === 0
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

      {/* Shared Top HUD Stack */}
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
            } ${loupeDocked ? 'max-w-[calc(100%-114px)] sm:max-w-full' : ''}`}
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

      {/* Accessible Zoom (- / % Presets / + / Fit View) + Reading/GPU Display Popover */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        data-testid="top-zoom-display-bar"
        className={`pointer-events-auto absolute end-2 z-25 flex max-w-[calc(100%-16px)] flex-col-reverse items-end gap-1.5 sm:top-3 sm:bottom-auto sm:end-3 sm:max-w-[calc(100%-396px)] sm:flex-col ${
          ductLeaderPickTarget && draftPoints.length > 0
            ? 'bottom-[126px]'
            : ductLeaderPickTarget || isCrosshairActive || pendingQuickScale || draftPoints.length > 0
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
                data-testid={doc.sourceType === 'DWG' ? 'dwg-indexing-pill' : 'pdf-indexing-pill'}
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
            {ductMarqueePurpose === 'ZONE_NETWORK' ? t.ductZoneNetworkHint : t.ductBoxScanHint}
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

      {children}
    </div>
  );
};
