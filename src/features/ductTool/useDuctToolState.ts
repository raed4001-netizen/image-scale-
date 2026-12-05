import React, { useCallback, useRef, useState } from 'react';
import type {
  DetectedDuctFitting,
  DuctAttachedSymbol,
  DuctCenterlineSnapResult,
  DuctFittingGroupRow,
  DuctLayerSizeGroupRow,
  DuctLeaderTagLink,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSmartCursorGuide,
  DuctSnapMode,
  DuctVertexEvent,
  GiantDuctTraceResult,
  HvacSystemCategory,
  NormalizedPoint,
  NormalizedRect,
  SmartDetectedDuctLine,
  SmartDetectedHvacSymbol,
  SmartViewportDuctScan,
  SnapResult,
  UserPreferences,
} from '../../types/scalemeter';
import type { DuctDrawerTab } from '../../components/DuctOrderDrawer';
import type {
  ReducerEndMetaState,
  SmartDuctDraftMetaState,
} from '../../components/SmartDuctRunHud';
import type {
  CadArcElbowHit,
  CadViewportElbowHighlight,
} from '../../utils/smartDuctPathEngine';
import {
  ActiveDuctZoneState,
  createActiveDuctZoneFromMeta,
} from '../../utils/ductSnapAndReducer';

export interface TouchAimSnapshot {
  norm: NormalizedPoint;
  snap: SnapResult | null;
  screenX: number;
  screenY: number;
}

export interface FocusedVertexTarget {
  scope: 'DRAFT' | 'MEASUREMENT';
  itemId?: string;
  vertexIndex: number;
}

export interface UseDuctToolStateParams {
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  draftPointsLength: number;
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  setFocusedVertex: React.Dispatch<React.SetStateAction<FocusedVertexTarget | null>>;
  setTouchAimState: React.Dispatch<React.SetStateAction<TouchAimSnapshot | null>>;
}

export function useDuctToolState({
  onUpdatePreferences,
  draftPointsLength,
  setDraftPoints,
  setFocusedVertex,
  setTouchAimState,
}: UseDuctToolStateParams) {
  const [hoveredGiantDuct, setHoveredGiantDuct] = useState<GiantDuctTraceResult | null>(null);
  const [hoveredCenterline, setHoveredCenterline] =
    useState<DuctCenterlineSnapResult | null>(null);
  const [ductSystemManuallySet, setDuctSystemManuallySet] = useState(false);

  const [isDuctOrderOpen, setIsDuctOrderOpen] = useState(false);
  const [requestedDuctTab, setRequestedDuctTab] = useState<DuctDrawerTab | null>(null);
  const [isAiDuctScanning, setIsAiDuctScanning] = useState(false);
  const [aiDuctError, setAiDuctError] = useState<string | null>(null);
  const [aiDuctSummary, setAiDuctSummary] = useState<string | null>(null);
  const [ductSystemFilter, setDuctSystemFilter] = useState<HvacSystemCategory | 'ALL'>('ALL');
  const [isolatedSystem, setIsolatedSystem] = useState<HvacSystemCategory | null>(null);
  const [highlightedFittingGroup, setHighlightedFittingGroup] =
    useState<DuctFittingGroupRow | null>(null);
  const [focusedFittingTarget, setFocusedFittingTarget] = useState<{
    groupKey: string;
    itemId: string;
    center: NormalizedPoint;
  } | null>(null);
  const [aiRecognizedFittings, setAiRecognizedFittings] = useState<DetectedDuctFitting[]>([]);
  const [isAiScanningFittings, setIsAiScanningFittings] = useState(false);

  // Smart Point-to-Point Duct Run State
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

  const ductBoxMarqueeRef = useRef<{ startNorm: NormalizedPoint } | null>(null);
  const tagReadMarqueeRef = useRef<{
    startNorm: NormalizedPoint;
    startClientX: number;
    startClientY: number;
  } | null>(null);
  const liveDuctLineInfoRef = useRef<DuctLineInfoSnapshot | null>(null);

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
    setHoveredCadArc(null);
    setHoveredDuctGuide(null);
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
  }, [setDraftPoints, setFocusedVertex, setTouchAimState]);

  const applyDuctLineInfoToDraft = useCallback(
    (info: DuctLineInfoSnapshot | null | undefined, options?: { forceIfDetected?: boolean }) => {
      if (!info || draftPointsLength >= 2 || editingDuctMeasurementId) return;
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

        if (changed && draftPointsLength < 2 && !editingDuctMeasurementId) {
          setActiveDuctZone(createActiveDuctZoneFromMeta(next));
        }
        return changed ? next : prev;
      });
    },
    [ductSystemManuallySet, ductShapeManuallyLocked, draftPointsLength, editingDuctMeasurementId]
  );

  return {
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
    isolatedSystem,
    setIsolatedSystem,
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
  };
}
