import React from 'react';
import type {
  AppLanguage,
  CadLayerInfo,
  CadTextAnnotation,
  ClearanceLaserMode,
  DetectedDuctFitting,
  DuctFittingGroupRow,
  DuctGaugeGuidelineConfig,
  DuctLayerSizeGroupRow,
  DuctWallMode,
  HvacSystemCategory,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  Project,
  RenderedPage,
  SymbolMatchResult,
  ToolMode,
  UserPreferences,
} from '../../types/scalemeter';
import type { LayerDetectedSummary } from '../../utils/cadGeometry';
import type { DwgScene } from '../../utils/dwgEngine';
import type { LoadedDocument } from '../../utils/pdfEngine';
import type { ExportOptions } from '../../utils/exportEngine';
import type { CustomOrderAccessoryItem } from '../../utils/hvacProcurementOrder';
import type { WorkspaceSettingsTabId } from '../../utils/settingsTabsConfig';
import { CalibrationModal } from '../../components/CalibrationModal';
import { DuctDrawerTab, DuctOrderDrawer } from '../../components/DuctOrderDrawer';
import { ExportModal } from '../../components/ExportModal';
import { LayersDrawer } from '../../components/LayersDrawer';
import { PageNavigatorModal } from '../../components/PageNavigatorModal';
import {
  DuctMeasurementUpdatePayload,
  FocusPointsTarget,
  QuantitiesDrawer,
} from '../../components/QuantitiesDrawer';
import { WorkspaceSettingsPanel } from '../../components/WorkspaceSettingsPanel';

export interface WorkspaceSideDrawersProps {
  project: Project;
  language: AppLanguage;
  renderedPage: RenderedPage | null;
  activeDwgScene: DwgScene | undefined;
  dwgLayers: CadLayerInfo[];
  cadTextAnnotationsList: CadTextAnnotation[];
  hiddenLayerIndices: ReadonlySet<number>;
  isolatedLayerIndex: number | null;
  isLayersOpen: boolean;
  isLayerPickerActive: boolean;
  pickedLayerIndex: number | null;
  hoveredLayerIndex: number | null;
  shapeCountByLayer: Map<number, number>;
  isolatedLayerSummary: LayerDetectedSummary | null;
  highlightLayerShapes: boolean;
  isDuctOrderOpen: boolean;
  isQuantitiesOpen: boolean;
  currentPageIndex: number;
  currentCalibration: PageCalibration | undefined;
  calibrations: Record<number, PageCalibration | undefined>;
  measurements: MeasurementItem[];
  currentPageDrawnDuctMeasurements: MeasurementItem[];
  displayUnit: MeasurementUnit;
  ductDimUnit: 'mm' | 'cm';
  ductSystemFilter: HvacSystemCategory | 'ALL';
  isolatedSystem: HvacSystemCategory | null;
  highlightedFittingGroup: DuctFittingGroupRow | null;
  focusedFittingTarget: {
    groupKey: string;
    itemId: string;
    center: NormalizedPoint;
  } | null;
  isSymbolMatchMode: boolean;
  symbolMatchResult: SymbolMatchResult | null;
  isDuctBoxScanMode: boolean;
  ductMarqueePurpose: 'SCAN' | 'ZONE_NETWORK';
  latestScanLayerSizeGroups: DuctLayerSizeGroupRow[];
  latestScanSummaryText: string | null;
  isAiDuctScanning: boolean;
  aiDuctError: string | null;
  aiDuctSummary: string | null;
  aiRecognizedFittings: DetectedDuctFitting[];
  isAiScanningFittings: boolean;
  ductGaugeGuideline: DuctGaugeGuidelineConfig;
  ductSheetWidthM: number;
  ductSheetLengthM: number;
  ductInsulationEnabled: boolean;
  ductInsulationThicknessMm: number;
  minClearanceMm: number;
  projectTakeoffItems: CustomOrderAccessoryItem[];
  requestedDuctTab: DuctDrawerTab | null;
  selectedId: string | null;
  drawerHoveredMeasurementId: string | null;
  viewportWidth: number;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onToggleLayerVisibility: (layerIndex: number) => void;
  onIsolateLayer: (layerIndex: number) => void;
  onTakeoffLayer: (layerIndex: number) => void;
  onShowAllLayers: () => void;
  onHideAllLayers: () => void;
  setIsLayerPickerActive: React.Dispatch<React.SetStateAction<boolean>>;
  setHoveredLayerIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setIsLayersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctSystemFilter: React.Dispatch<React.SetStateAction<HvacSystemCategory | 'ALL'>>;
  onIsolateSystem: (sys: HvacSystemCategory) => void;
  onClearSystemIsolation: () => void;
  handleDuctToggleFittingGroupHighlight: (group: DuctFittingGroupRow) => void;
  handleDuctFocusFittingOnCanvas: (itemId: string, center: NormalizedPoint) => void;
  handleDuctFocusDrawnFittingOnCanvas: (item: MeasurementItem, vertexIndex: number) => void;
  handleDuctToggleSymbolMatchMode: () => void;
  handleDuctClearSymbolMatch: () => void;
  handleApplyCadAutoScale: () => void;
  handleDuctSelectMeasurement: (item: MeasurementItem) => void;
  handleCaptureDuctLayerRuns: (layerIndices: number[], wallMode: DuctWallMode) => void;
  handleDuctToggleBoxScanMode: () => void;
  handleDuctToggleZoneNetworkMode: () => void;
  handleDuctFastScanLayerRuns: () => void;
  handleDuctOpenQuantitiesForRun: (item: MeasurementItem) => void;
  handleUpdateDuctMeasurement: (id: string, payload: DuctMeasurementUpdatePayload) => void;
  handleBatchUpdateDuctMeta: (
    updates: Array<{
      id: string;
      mainLineName?: string;
      optionGroup?: string;
      exportStatus?: 'DRAFT' | 'SENT';
      lastExportedAt?: string;
    }>
  ) => void;
  handleAutoFillQuantitiesSegmentFromCad: (
    itemId: string,
    segIdx: number
  ) => { filled: boolean; summary?: string };
  handleDuctStartPickLeaderForSegment: (item: MeasurementItem, segIdx: number) => void;
  handleDuctOpenEditDuctSpecs: (item: MeasurementItem) => void;
  handleDeleteById: (id: string) => void;
  handleDuctAiSnap: () => void;
  handleDuctAiScanFittings: () => void;
  handleDuctUpdateGaugeGuideline: (cfg: DuctGaugeGuidelineConfig) => void;
  handleDuctUpdateSheetSize: (widthM: number, lengthM: number) => void;
  handleChangeProjectTakeoffItems: (items: CustomOrderAccessoryItem[]) => void;
  handleAddTakeoffItemsToProject: (items: CustomOrderAccessoryItem[]) => void;
  handleDuctConsumedRequestedTab: () => void;
  handleDuctOrderClose: () => void;
  setDrawerHoveredMeasurementId: React.Dispatch<React.SetStateAction<string | null>>;
  setCurrentPageIndex: React.Dispatch<React.SetStateAction<number>>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolMode>>;
  focusMeasurementOnCanvas: (item: MeasurementItem, focusTarget?: FocusPointsTarget) => void;
  setIsQuantitiesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setCanReturnToQuantities: React.Dispatch<React.SetStateAction<boolean>>;
  handleUpdateLabel: (id: string, label: string) => void;
  handleUpdateStyle: (id: string, style: { color?: string; strokeWidth?: number }) => void;
  setDuctLeaderPickTarget: React.Dispatch<
    React.SetStateAction<{
      mode: 'DRAFT_MAIN' | 'DRAFT_SEGMENT' | 'MEASUREMENT_SEGMENT';
      itemId?: string;
      segIdx?: number;
      returnToDrawer?: 'QUANTITIES' | 'DUCT_ORDER';
    } | null>
  >;
  handleOpenEditDuctMeta: (item: MeasurementItem) => void;
  handleClearScopeMeasurements: (scope: 'CURRENT_PAGE' | 'ALL_PAGES') => void;
}

export const WorkspaceSideDrawers: React.FC<WorkspaceSideDrawersProps> = ({
  project,
  language,
  renderedPage,
  activeDwgScene,
  dwgLayers,
  cadTextAnnotationsList,
  hiddenLayerIndices,
  isolatedLayerIndex,
  isLayersOpen,
  isLayerPickerActive,
  pickedLayerIndex,
  hoveredLayerIndex,
  shapeCountByLayer,
  isolatedLayerSummary,
  highlightLayerShapes,
  isDuctOrderOpen,
  isQuantitiesOpen,
  currentPageIndex,
  currentCalibration,
  calibrations,
  measurements,
  currentPageDrawnDuctMeasurements,
  displayUnit,
  ductDimUnit,
  ductSystemFilter,
  isolatedSystem,
  highlightedFittingGroup,
  focusedFittingTarget,
  isSymbolMatchMode,
  symbolMatchResult,
  isDuctBoxScanMode,
  ductMarqueePurpose,
  latestScanLayerSizeGroups,
  latestScanSummaryText,
  isAiDuctScanning,
  aiDuctError,
  aiDuctSummary,
  aiRecognizedFittings,
  isAiScanningFittings,
  ductGaugeGuideline,
  ductSheetWidthM,
  ductSheetLengthM,
  ductInsulationEnabled,
  ductInsulationThicknessMm,
  minClearanceMm,
  projectTakeoffItems,
  requestedDuctTab,
  selectedId,
  drawerHoveredMeasurementId,
  viewportWidth,
  onUpdatePreferences,
  onToggleLayerVisibility,
  onIsolateLayer,
  onTakeoffLayer,
  onShowAllLayers,
  onHideAllLayers,
  setIsLayerPickerActive,
  setHoveredLayerIndex,
  setIsLayersOpen,
  setDuctSystemFilter,
  onIsolateSystem,
  onClearSystemIsolation,
  handleDuctToggleFittingGroupHighlight,
  handleDuctFocusFittingOnCanvas,
  handleDuctFocusDrawnFittingOnCanvas,
  handleDuctToggleSymbolMatchMode,
  handleDuctClearSymbolMatch,
  handleApplyCadAutoScale,
  handleDuctSelectMeasurement,
  handleCaptureDuctLayerRuns,
  handleDuctToggleBoxScanMode,
  handleDuctToggleZoneNetworkMode,
  handleDuctFastScanLayerRuns,
  handleDuctOpenQuantitiesForRun,
  handleUpdateDuctMeasurement,
  handleBatchUpdateDuctMeta,
  handleAutoFillQuantitiesSegmentFromCad,
  handleDuctStartPickLeaderForSegment,
  handleDuctOpenEditDuctSpecs,
  handleDeleteById,
  handleDuctAiSnap,
  handleDuctAiScanFittings,
  handleDuctUpdateGaugeGuideline,
  handleDuctUpdateSheetSize,
  handleChangeProjectTakeoffItems,
  handleAddTakeoffItemsToProject,
  handleDuctConsumedRequestedTab,
  handleDuctOrderClose,
  setDrawerHoveredMeasurementId,
  setCurrentPageIndex,
  setSelectedId,
  setActiveTool,
  focusMeasurementOnCanvas,
  setIsQuantitiesOpen,
  setCanReturnToQuantities,
  handleUpdateLabel,
  handleUpdateStyle,
  setDuctLeaderPickTarget,
  handleOpenEditDuctMeta,
  handleClearScopeMeasurements,
}) => {
  if (!renderedPage) return null;

  return (
    <>
      {/* DWG Layers Side Drawer */}
      {(dwgLayers.length > 0 || (activeDwgScene?.cadStyles?.length ?? 0) > 0) && (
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
          onToggleLayer={onToggleLayerVisibility}
          onIsolateLayer={onIsolateLayer}
          onTakeoffLayer={onTakeoffLayer}
          onShowAll={onShowAllLayers}
          onHideAll={onHideAllLayers}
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
        onIsolateSystem={onIsolateSystem}
        onClearSystemIsolation={onClearSystemIsolation}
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
        onIsolateLayer={onIsolateLayer}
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

      {/* Quantities Summary Side Drawer */}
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
          if (viewportWidth < 640) {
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
          if (viewportWidth < 640) {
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
    </>
  );
};

export interface WorkspaceModalsProps {
  project: Project;
  language: AppLanguage;
  doc: LoadedDocument | null;
  renderedPage: RenderedPage | null;
  effectivePageCount: number;
  currentPageIndex: number;
  displayUnit: MeasurementUnit;
  preferences: UserPreferences;
  applyScaleToAllPages: boolean;
  currentCalibration: PageCalibration | undefined;
  calibrations: Record<number, PageCalibration | undefined>;
  measurements: MeasurementItem[];
  pageTitles: Record<number, string>;
  hiddenLayerIndices: ReadonlySet<number>;
  cadDarkMode: boolean;
  dwgLayersCount: number;
  pendingCalModal: {
    p1: NormalizedPoint;
    p2: NormalizedPoint;
    isEditExisting: boolean;
  } | null;
  isExportOpen: boolean;
  isExporting: boolean;
  isPageNavOpen: boolean;
  isDisplayMenuOpen: boolean;
  settingsActiveTab: WorkspaceSettingsTabId;
  clearanceLaserMode: ClearanceLaserMode;
  onApplyScaleValues: (
    p1: NormalizedPoint,
    p2: NormalizedPoint,
    realLength: number,
    unit: MeasurementUnit,
    applyAll?: boolean
  ) => void;
  onClearCalibration: (clearAllPages: boolean) => void;
  onCancelCalModal: () => void;
  onExport: (options: ExportOptions, share: boolean) => void;
  onCloseExport: () => void;
  onSelectPage: (idx: number) => void;
  onClosePageNav: () => void;
  onChangeSettingsTab: (tab: WorkspaceSettingsTabId) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onChangeClearanceLaserMode: (mode: ClearanceLaserMode) => void;
  onChangeUnit: (unit: MeasurementUnit) => void;
  onToggleLanguage: () => void;
  onOpenShortcuts: () => void;
  onOpenDuctGuideline: (() => void) | undefined;
  onCloseSettings: () => void;
}

export const WorkspaceModals: React.FC<WorkspaceModalsProps> = ({
  project,
  language,
  doc,
  renderedPage,
  effectivePageCount,
  currentPageIndex,
  displayUnit,
  preferences,
  applyScaleToAllPages,
  currentCalibration,
  calibrations,
  measurements,
  pageTitles,
  hiddenLayerIndices,
  cadDarkMode,
  dwgLayersCount,
  pendingCalModal,
  isExportOpen,
  isExporting,
  isPageNavOpen,
  isDisplayMenuOpen,
  settingsActiveTab,
  clearanceLaserMode,
  onApplyScaleValues,
  onClearCalibration,
  onCancelCalModal,
  onExport,
  onCloseExport,
  onSelectPage,
  onClosePageNav,
  onChangeSettingsTab,
  onUpdatePreferences,
  onChangeClearanceLaserMode,
  onChangeUnit,
  onToggleLanguage,
  onOpenShortcuts,
  onOpenDuctGuideline,
  onCloseSettings,
}) => {
  return (
    <>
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
            onApplyScaleValues(pendingCalModal.p1, pendingCalModal.p2, len, unit, applyAll)
          }
          onClearScale={
            pendingCalModal.isEditExisting
              ? () => onClearCalibration(applyScaleToAllPages)
              : undefined
          }
          onCancel={onCancelCalModal}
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
        onExport={onExport}
        onClose={onCloseExport}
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
        onSelectPage={onSelectPage}
        onClose={onClosePageNav}
      />

      {/* Organized Tabbed Workspace Settings Panel */}
      <WorkspaceSettingsPanel
        isOpen={isDisplayMenuOpen}
        activeTab={settingsActiveTab}
        onChangeTab={onChangeSettingsTab}
        language={language}
        displayUnit={displayUnit}
        preferences={preferences}
        clearanceLaserMode={clearanceLaserMode}
        onUpdatePreferences={onUpdatePreferences}
        onChangeClearanceLaserMode={onChangeClearanceLaserMode}
        onChangeUnit={onChangeUnit}
        onToggleLanguage={onToggleLanguage}
        onOpenShortcuts={onOpenShortcuts}
        onOpenDuctGuideline={
          renderedPage && (renderedPage.vectorSegments.length > 0 || dwgLayersCount > 0)
            ? onOpenDuctGuideline
            : undefined
        }
        onClose={onCloseSettings}
      />
    </>
  );
};
