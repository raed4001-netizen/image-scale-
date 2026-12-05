import React, { useCallback, useRef } from 'react';
import type {
  DetectedDuctFitting,
  DuctFittingGroupRow,
  DuctGaugeGuidelineConfig,
  DuctWallMode,
  MeasurementItem,
  NormalizedPoint,
  NormalizedRect,
  SymbolMatchResult,
  ToolMode,
  UserPreferences,
} from '../../types/scalemeter';
import type { DuctDrawerTab } from '../../components/DuctOrderDrawer';
import type { DuctLeaderPickTargetState } from './useDuctAiAndLeaderActions';

export interface UseDuctDrawerAdaptersParams {
  currentPageIndex: number;
  viewportWidth: number;
  isDuctBoxScanMode: boolean;
  ductMarqueePurpose: 'SCAN' | 'ZONE_NETWORK';
  highlightedFittingGroup: DuctFittingGroupRow | null;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  handleAiSnapDucts: () => Promise<void>;
  handleAiScanViewShapes: (mode?: 'ALL' | 'SHAPES' | 'FITTINGS') => Promise<void>;
  handleRunBulkDuctScan: (opts: {
    boundsRect?: NormalizedRect;
    targetLayerIndices?: number[];
    wallMode?: DuctWallMode;
    wastePercent?: number;
    stickLengthMeters?: number;
  }) => void;
  handlePanToNormalized: (normX: number, normY: number) => void;
  focusMeasurementOnCanvas: (item: MeasurementItem) => void;
  handleOpenEditDuctMeta: (item: MeasurementItem) => void;
  setHighlightedFittingGroup: React.Dispatch<React.SetStateAction<DuctFittingGroupRow | null>>;
  setFocusedFittingTarget: React.Dispatch<
    React.SetStateAction<{
      groupKey: string;
      itemId: string;
      center: NormalizedPoint;
    } | null>
  >;
  setCurrentPageIndex: React.Dispatch<React.SetStateAction<number>>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolMode>>;
  setIsDuctOrderOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsSymbolMatchMode: React.Dispatch<React.SetStateAction<boolean>>;
  setSymbolMatchResult: React.Dispatch<React.SetStateAction<SymbolMatchResult | null>>;
  setDuctMarqueePurpose: React.Dispatch<React.SetStateAction<'SCAN' | 'ZONE_NETWORK'>>;
  setIsDuctBoxScanMode: React.Dispatch<React.SetStateAction<boolean>>;
  setIsQuantitiesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctLeaderPickTarget: React.Dispatch<React.SetStateAction<DuctLeaderPickTargetState | null>>;
  setRequestedDuctTab: React.Dispatch<React.SetStateAction<DuctDrawerTab | null>>;
  setHoveredLayerIndex: React.Dispatch<React.SetStateAction<number | null>>;
}

export function useDuctDrawerAdapters({
  currentPageIndex,
  viewportWidth,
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
}: UseDuctDrawerAdaptersParams) {
  const ductDrawerLatestRefs = useRef({
    currentPageIndex,
    viewportWidth,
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
    viewportWidth,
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
    [setFocusedFittingTarget, setHighlightedFittingGroup]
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
    [setFocusedFittingTarget, setHighlightedFittingGroup]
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
  }, [setIsSymbolMatchMode]);

  const handleDuctClearSymbolMatch = useCallback(() => {
    setSymbolMatchResult(null);
    if (ductDrawerLatestRefs.current.highlightedFittingGroup?.kind === 'CUSTOM_SYMBOL') {
      setHighlightedFittingGroup(null);
      setFocusedFittingTarget(null);
    }
  }, [setFocusedFittingTarget, setHighlightedFittingGroup, setSymbolMatchResult]);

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
  }, [setDuctMarqueePurpose, setIsDuctBoxScanMode, setIsDuctOrderOpen]);

  const handleDuctToggleZoneNetworkMode = useCallback(() => {
    const latest = ductDrawerLatestRefs.current;
    const turningOff = latest.isDuctBoxScanMode && latest.ductMarqueePurpose === 'ZONE_NETWORK';
    setDuctMarqueePurpose('ZONE_NETWORK');
    setIsDuctBoxScanMode(!turningOff);
    if (!turningOff) {
      setIsDuctOrderOpen(false);
    }
  }, [setDuctMarqueePurpose, setIsDuctBoxScanMode, setIsDuctOrderOpen]);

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
    [setCurrentPageIndex, setDuctLeaderPickTarget, setIsDuctOrderOpen, setSelectedId]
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

  return {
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
