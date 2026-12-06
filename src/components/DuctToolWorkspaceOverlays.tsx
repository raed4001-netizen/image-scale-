import React, { useMemo, useState, useSyncExternalStore } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CornerUpRight,
  Focus,
  Layers,
  Loader2,
  Lock,
  ScanLine,
  Sparkles,
  TableProperties,
  Unlock,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  CadLayerInfo,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSmartCursorGuide,
  DuctSnapMode,
  DuctVertexEvent,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  SmartDetectedDuctLine,
  SmartDetectedHvacSymbol,
  SmartViewportDuctScan,
  ToolMode,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import type { ActiveDuctZoneState } from '../utils/ductSnapAndReducer';
import type { DuctLineCounterSummary } from '../utils/ductOrderGroups';
import type { SmartDuctDraftMetaState, ReducerEndMetaState } from './SmartDuctRunHud';
import { SmartDuctRunHud } from './SmartDuctRunHud';
import { DuctSegmentQuickEditPopover } from './DuctSegmentQuickEditPopover';
import type { SmartDuctDraftAnalysis } from '../utils/smartDuctPathEngine';
import type { LiveAimStore } from '../utils/liveAimStore';
import {
  pickAutoDuctTargetLayerIndices,
  toggleDuctTargetLayerIndex,
} from '../utils/ductLayerFilter';

export interface DuctToolTopStripOverlayProps {
  visible: boolean;
  language: AppLanguage;
  mergedSmartViewport: SmartViewportDuctScan;
  smartOverlayFilters: { lines: boolean; symbols: boolean; tags: boolean };
  onToggleOverlayFilter: (key: 'lines' | 'symbols' | 'tags') => void;
  ductShapeManuallyLocked: boolean;
  onToggleShapeLock: () => void;
  isSmartAiScanning: boolean;
  onRunSmartAiViewportAssist: () => void;
  hasSmartScanAiOverlay: boolean;
  onClearSmartScanAiOverlay: () => void;
  onCountMatchingSmartSymbol: (sym: SmartDetectedHvacSymbol) => void;
  dwgLayers: CadLayerInfo[];
  hiddenLayerIndices: ReadonlySet<number>;
  ductTargetLayerIndices: number[] | null;
  onChangeDuctTargetLayers: (indices: number[] | null) => void;
  isPickingDuctLayer?: boolean;
  onStartPickDuctLayer?: () => void;
}

export const DuctToolTopStripOverlay: React.FC<DuctToolTopStripOverlayProps> = React.memo(
  ({
    visible,
    language,
    mergedSmartViewport,
    smartOverlayFilters,
    onToggleOverlayFilter,
    ductShapeManuallyLocked,
    onToggleShapeLock,
    isSmartAiScanning,
    onRunSmartAiViewportAssist,
    hasSmartScanAiOverlay,
    onClearSmartScanAiOverlay,
    onCountMatchingSmartSymbol,
    dwgLayers,
    hiddenLayerIndices,
    ductTargetLayerIndices,
    onChangeDuctTargetLayers,
    isPickingDuctLayer = false,
    onStartPickDuctLayer,
  }) => {
    const t = TRANSLATIONS[language];
    const [layerDropdownOpen, setLayerDropdownOpen] = useState(false);

    const visibleDwgLayers = useMemo(
      () => dwgLayers.filter((l) => !hiddenLayerIndices.has(l.index)),
      [dwgLayers, hiddenLayerIndices]
    );

    const autoDuctLayerIndices = useMemo(
      () => pickAutoDuctTargetLayerIndices(dwgLayers, hiddenLayerIndices),
      [dwgLayers, hiddenLayerIndices]
    );

    const activeTargetLayerSet = useMemo(() => {
      if (!ductTargetLayerIndices || ductTargetLayerIndices.length === 0) return null;
      return new Set(ductTargetLayerIndices);
    }, [ductTargetLayerIndices]);

    if (!visible) return null;

    const isAutoDuctActive =
      autoDuctLayerIndices.length > 0 &&
      Boolean(activeTargetLayerSet) &&
      activeTargetLayerSet?.size === autoDuctLayerIndices.length &&
      autoDuctLayerIndices.every((idx) => activeTargetLayerSet?.has(idx));

    return (
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto hidden flex-col items-start gap-1 sm:flex sm:ms-[388px] sm:max-w-[calc(100%-396px)]"
      >
        <div
          data-testid="smart-duct-detect-strip"
          className="no-scrollbar flex max-w-full items-center gap-1.5 overflow-x-auto rounded-lg border border-[#243040] bg-[#131A22]/94 px-2 py-1 text-[10px] text-[#CBD5E1] shadow-lg backdrop-blur-sm whitespace-nowrap"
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
                    if (first) onCountMatchingSmartSymbol(first);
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
                    if (first) onCountMatchingSmartSymbol(first);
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
                    if (first) onCountMatchingSmartSymbol(first);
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
            onClick={() => onToggleOverlayFilter('lines')}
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
            onClick={() => onToggleOverlayFilter('symbols')}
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
            onClick={() => onToggleOverlayFilter('tags')}
            className={`shrink-0 rounded px-1.5 py-0.5 font-semibold transition-colors ${
              smartOverlayFilters.tags
                ? 'bg-[#38BDF8]/18 text-[#38BDF8]'
                : 'bg-[#0B0F14] text-[#64748B] hover:text-[#CBD5E1]'
            }`}
          >
            {t.smartToggleTags}
          </button>

          {dwgLayers.length > 0 && (
            <button
              type="button"
              data-testid="desktop-duct-target-layers-toggle"
              aria-expanded={layerDropdownOpen}
              title={t.ductTargetLayersHint}
              onClick={() => setLayerDropdownOpen((v) => !v)}
              className={`flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 font-semibold transition-colors ${
                activeTargetLayerSet
                  ? 'border-[#00E5FF]/60 bg-[#00E5FF]/18 text-[#00E5FF]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#38BDF8]/50 hover:text-[#00E5FF]'
              }`}
            >
              <Layers className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              <span>
                {activeTargetLayerSet
                  ? t.ductTargetLayersActiveCount(activeTargetLayerSet.size)
                  : t.ductTargetLayersLabel}
              </span>
              {layerDropdownOpen ? (
                <ChevronUp className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            data-testid="smart-auto-profile-toggle"
            aria-pressed={!ductShapeManuallyLocked}
            onClick={onToggleShapeLock}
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
            onClick={onRunSmartAiViewportAssist}
            className="flex shrink-0 items-center gap-1 rounded border border-[#A78BFA]/50 bg-[#A78BFA]/15 px-2 py-0.5 font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/28 disabled:opacity-50"
          >
            {isSmartAiScanning ? (
              <Loader2 className="h-2.5 w-2.5 animate-spin shrink-0" aria-hidden="true" />
            ) : (
              <Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            )}
            <span>{isSmartAiScanning ? t.smartAiAssistRunning : t.smartAiAssistBtn}</span>
          </button>

          {hasSmartScanAiOverlay && (
            <button
              type="button"
              aria-label={t.cancel}
              onClick={onClearSmartScanAiOverlay}
              className="flex shrink-0 items-center justify-center rounded p-0.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {layerDropdownOpen && dwgLayers.length > 0 && (
          <div
            data-testid="desktop-duct-target-layer-bar"
            className="flex max-w-full flex-col gap-1.5 rounded-lg border border-[#243040] bg-[#131A22]/96 px-2.5 py-2 text-[10px] shadow-xl backdrop-blur-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[10px] font-medium text-[#94A3B8]">
                {t.ductTargetLayersHint}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                {onStartPickDuctLayer && (
                  <button
                    type="button"
                    data-testid="desktop-duct-pick-layer-canvas-btn"
                    aria-pressed={isPickingDuctLayer}
                    onClick={onStartPickDuctLayer}
                    title={t.ductPickLayerPrompt}
                    className={`flex items-center gap-1 rounded px-2 py-0.5 font-semibold transition-colors ${
                      isPickingDuctLayer
                        ? 'bg-[#00E5FF] text-[#0B0F14] animate-pulse'
                        : 'border border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#00E5FF]'
                    }`}
                  >
                    <CornerUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t.ductPickLayerFromDrawingBtn}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="desktop-duct-target-layers-all"
                  aria-pressed={!activeTargetLayerSet}
                  onClick={() => onChangeDuctTargetLayers(null)}
                  className={`rounded px-2 py-0.5 font-semibold transition-colors ${
                    !activeTargetLayerSet
                      ? 'bg-[#38BDF8] text-[#0B0F14]'
                      : 'border border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {t.ductTargetLayersAllVisible}
                </button>
                {autoDuctLayerIndices.length > 0 && (
                  <button
                    type="button"
                    data-testid="desktop-duct-target-layers-auto"
                    aria-pressed={isAutoDuctActive}
                    onClick={() => onChangeDuctTargetLayers(autoDuctLayerIndices)}
                    className={`rounded px-2 py-0.5 font-semibold transition-colors ${
                      isAutoDuctActive
                        ? 'bg-[#F59E0B] text-[#0B0F14]'
                        : 'border border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B] hover:bg-[#F59E0B]/24'
                    }`}
                  >
                    {t.ductTargetLayersAutoDuct}
                  </button>
                )}
              </div>
            </div>
            <div
              data-testid="desktop-duct-target-layers-list"
              className="flex max-h-[120px] flex-wrap gap-1 overflow-y-auto"
            >
              {(visibleDwgLayers.length > 0 ? visibleDwgLayers : dwgLayers).map((layer) => {
                const isSelected = activeTargetLayerSet?.has(layer.index) ?? false;
                return (
                  <button
                    key={layer.index}
                    type="button"
                    data-testid={`desktop-duct-target-layer-chip-${layer.index}`}
                    aria-pressed={isSelected}
                    onClick={() =>
                      onChangeDuctTargetLayers(
                        toggleDuctTargetLayerIndex(ductTargetLayerIndices, layer.index)
                      )
                    }
                    className={`flex max-w-[180px] items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                      isSelected
                        ? 'border-[#00E5FF] bg-[#00E5FF]/18 text-[#F1F5F9]'
                        : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#38BDF8]/50 hover:text-[#F1F5F9]'
                    }`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full border border-white/25"
                      style={{ backgroundColor: layer.color || '#94A3B8' }}
                    />
                    <span className="truncate">{layer.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }
);
DuctToolTopStripOverlay.displayName = 'DuctToolTopStripOverlay';

export interface LiveDesktopDuctStopPillProps {
  liveAimStore: LiveAimStore;
  language: AppLanguage;
  activeTool: ToolMode;
  ductDrawMode: 'P2P' | 'AUTO';
  draftPointCount: number;
  committedGuide: DuctSmartCursorGuide | null;
  onSnapToStopLine: () => void;
}

export const LiveDesktopDuctStopPill: React.FC<LiveDesktopDuctStopPillProps> = React.memo(
  ({
    liveAimStore,
    language,
    activeTool,
    ductDrawMode,
    draftPointCount,
    committedGuide,
    onSnapToStopLine,
  }) => {
    const hoveredGuide = useSyncExternalStore(
      liveAimStore.subscribe,
      () => liveAimStore.getSnapshot().hoveredDuctGuide
    );
    const guide = hoveredGuide ?? committedGuide;
    if (activeTool !== 'DUCT' || ductDrawMode !== 'P2P' || !guide) return null;
    if (draftPointCount > 0 && !guide.upcomingStop) return null;
    const t = TRANSLATIONS[language];

    return (
      <button
        type="button"
        data-testid="crosshair-snap-stop-btn"
        onClick={onSnapToStopLine}
        className="flex min-h-[44px] items-center gap-1 rounded-xl border border-[#38BDF8]/65 bg-[#38BDF8]/15 px-3 text-xs font-semibold text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/25 whitespace-nowrap shrink-0"
      >
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
        <span>
          {draftPointCount === 0 ? t.ductCaptureBoundedSegBtn : t.ductSnapToStopBtn}
        </span>
      </button>
    );
  }
);
LiveDesktopDuctStopPill.displayName = 'LiveDesktopDuctStopPill';

export interface DuctToolWorkspaceOverlaysProps {
  language: AppLanguage;
  hasRenderedPage: boolean;
  viewportSize: { width: number; height: number };
  activeTool: ToolMode;
  pendingQuickScale: boolean;
  isAnyDrawerOpen: boolean;
  isDuctBoxScanMode: boolean;
  ductMarqueePurpose: 'SCAN' | 'ZONE_NETWORK';
  onExitDuctBoxScanMode: () => void;
  canReturnToQuantities: boolean;
  isQuantitiesOpen: boolean;
  onReturnToQuantities: () => void;
  editingDuctMeasurement: MeasurementItem | null;
  activeDuctPoints: NormalizedPoint[];
  draftPoints: NormalizedPoint[];
  ductDrawMode: 'P2P' | 'AUTO';
  onChangeDrawMode: (mode: 'P2P' | 'AUTO') => void;
  ductSnapMode: DuctSnapMode;
  onChangeDuctSnapMode: (mode: DuctSnapMode) => void;
  ductDimUnit: 'mm' | 'cm';
  onChangeDimUnit: (u: 'mm' | 'cm') => void;
  ductPlacementMode: DuctPlacementMode;
  onChangePlacementMode: (mode: DuctPlacementMode) => void;
  pendingArcApex: NormalizedPoint | null;
  reducerEndMeta: ReducerEndMetaState;
  onChangeReducerEndMeta: (patch: Partial<ReducerEndMetaState>) => void;
  onReducerContinueNewSize: () => void;
  focusDuctSizeSignal: number;
  focusedVertexIndex: number | null;
  onSelectVertex: (vIdx: number | null) => void;
  onDeleteVertex: (vIdx: number) => void;
  onBranchFromVertex: (vIdx: number) => void;
  activeDuctLengthText: string;
  smartDuctAnalysis: SmartDuctDraftAnalysis | null;
  ductLineCounter: DuctLineCounterSummary;
  existingDuctOptionGroups: string[];
  ductDraftMeta: SmartDuctDraftMetaState;
  onChangeDraftMeta: (patch: Partial<SmartDuctDraftMetaState>) => void;
  mergedDuctEvents: DuctVertexEvent[];
  onUpdateVertexEvent: (vIdx: number, patch: Partial<DuctVertexEvent>) => void;
  committedArcLabel: string | null;
  committedElbowKind: 'ARC' | 'MITER' | null;
  isAiReadingDuctRun: boolean;
  aiReadDuctError: string | null;
  aiReadDuctSummary: string | null;
  onAiReadRun: () => void;
  onAutoAlignRun: () => void;
  onUndoLastPoint: () => void;
  onClearDraft: () => void;
  onFinishRun: () => void;
  onCloseEditor: () => void;
  displayUnit: MeasurementUnit;
  ductHudSheetSignal: number;
  ductStopAtCrossLines: boolean;
  onToggleStopAtCrossLines: () => void;
  committedUpcomingStopLabel: string | null;
  committedCanSnapToStop: boolean;
  onSnapToStopLine: () => void;
  committedDuctLineInfo: DuctLineInfoSnapshot | null;
  ductShapeManuallyLocked: boolean;
  onToggleShapeLock: () => void;
  onTraceLineWithBranches: () => void;
  onAttachNearbySymbols: () => void;
  nearbySymbolsCount: number;
  activeDuctSegments: DuctSegmentSpec[];
  activeDuctCurves: DuctSegmentCurve[];
  focusedDuctSegmentIndex: number | null;
  onSelectSegment: (segIdx: number | null) => void;
  onUpdateSegmentSpec: (segIdx: number, patch: Partial<DuctSegmentSpec> | null) => void;
  onChangeSegmentKind: (segIdx: number, kind: 'STRAIGHT' | 'REDUCER' | 'OFFSET') => void;
  onAiReadSegment: (segIdx: number) => void;
  aiReadingSegmentIndex: number | null;
  onCadFillSegment: (segIdx: number) => void;
  activeDuctZone: ActiveDuctZoneState;
  onChangeActiveZone: (patch: Partial<ActiveDuctZoneState>) => void;
  autoReducerOnDuctZoneChange: boolean;
  onToggleAutoReducerOnZoneChange: () => void;
  activeDuctSpanLengthText: string | null;
  onNudgeVertex: (vIdx: number, dxPx: number, dyPx: number) => void;
  isPickingLeader: boolean;
  isAiReadingLeader: boolean;
  onTogglePickLeader: () => void;
  ductFlowUnitSignal: { unit: 'CFM' | 'LS'; lps?: number; seq: number } | null;
  onApplyLineInfo: (info: DuctLineInfoSnapshot) => void;
  segmentFocusScrollSignal: number;
  dwgLayers: CadLayerInfo[];
  hiddenLayerIndices: ReadonlySet<number>;
  ductTargetLayerIndices: number[] | null;
  onChangeDuctTargetLayers: (indices: number[] | null) => void;
  isPickingDuctLayer?: boolean;
  onStartPickDuctLayer?: () => void;
  quickEditSegPopover: { segIdx: number; clientX: number; clientY: number } | null;
  onPickLeaderForQuickEditSegment: (segIdx: number) => void;
  onCloseQuickEditPopover: () => void;
  onCancelLeaderPick: () => void;
}

export const DuctToolWorkspaceOverlays: React.FC<DuctToolWorkspaceOverlaysProps> = React.memo(
  ({
    language,
    hasRenderedPage,
    viewportSize,
    activeTool,
    pendingQuickScale,
    isAnyDrawerOpen,
    isDuctBoxScanMode,
    ductMarqueePurpose,
    onExitDuctBoxScanMode,
    canReturnToQuantities,
    isQuantitiesOpen,
    onReturnToQuantities,
    editingDuctMeasurement,
    activeDuctPoints,
    draftPoints,
    ductDrawMode,
    onChangeDrawMode,
    ductSnapMode,
    onChangeDuctSnapMode,
    ductDimUnit,
    onChangeDimUnit,
    ductPlacementMode,
    onChangePlacementMode,
    pendingArcApex,
    reducerEndMeta,
    onChangeReducerEndMeta,
    onReducerContinueNewSize,
    focusDuctSizeSignal,
    focusedVertexIndex,
    onSelectVertex,
    onDeleteVertex,
    onBranchFromVertex,
    activeDuctLengthText,
    smartDuctAnalysis,
    ductLineCounter,
    existingDuctOptionGroups,
    ductDraftMeta,
    onChangeDraftMeta,
    mergedDuctEvents,
    onUpdateVertexEvent,
    committedArcLabel,
    committedElbowKind,
    isAiReadingDuctRun,
    aiReadDuctError,
    aiReadDuctSummary,
    onAiReadRun,
    onAutoAlignRun,
    onUndoLastPoint,
    onClearDraft,
    onFinishRun,
    onCloseEditor,
    displayUnit,
    ductHudSheetSignal,
    ductStopAtCrossLines,
    onToggleStopAtCrossLines,
    committedUpcomingStopLabel,
    committedCanSnapToStop,
    onSnapToStopLine,
    committedDuctLineInfo,
    ductShapeManuallyLocked,
    onToggleShapeLock,
    onTraceLineWithBranches,
    onAttachNearbySymbols,
    nearbySymbolsCount,
    activeDuctSegments,
    activeDuctCurves,
    focusedDuctSegmentIndex,
    onSelectSegment,
    onUpdateSegmentSpec,
    onChangeSegmentKind,
    onAiReadSegment,
    aiReadingSegmentIndex,
    onCadFillSegment,
    activeDuctZone,
    onChangeActiveZone,
    autoReducerOnDuctZoneChange,
    onToggleAutoReducerOnZoneChange,
    activeDuctSpanLengthText,
    onNudgeVertex,
    isPickingLeader,
    isAiReadingLeader,
    onTogglePickLeader,
    ductFlowUnitSignal,
    onApplyLineInfo,
    segmentFocusScrollSignal,
    dwgLayers,
    hiddenLayerIndices,
    ductTargetLayerIndices,
    onChangeDuctTargetLayers,
    isPickingDuctLayer = false,
    onStartPickDuctLayer,
    quickEditSegPopover,
    onPickLeaderForQuickEditSegment,
    onCloseQuickEditPopover,
    onCancelLeaderPick,
  }) => {
    const t = TRANSLATIONS[language];

    const showSmartHud =
      hasRenderedPage &&
      !pendingQuickScale &&
      !(viewportSize.width < 640 && isAnyDrawerOpen) &&
      ((activeTool === 'DUCT' && (!isAnyDrawerOpen || activeDuctPoints.length > 0)) ||
        editingDuctMeasurement !== null);

    return (
      <>
        {!isQuantitiesOpen && canReturnToQuantities && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="pointer-events-auto absolute top-14 end-3 z-25 flex items-center gap-1 sm:hidden"
          >
            <button
              type="button"
              data-testid="return-to-quantities-btn"
              onClick={onReturnToQuantities}
              className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#00E5FF]/55 bg-[#131A22]/95 px-3 py-1.5 text-xs font-semibold text-[#00E5FF] shadow-xl backdrop-blur-sm"
            >
              <TableProperties className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.quantitiesReturnToTableBtn}</span>
            </button>
          </div>
        )}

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
              onClick={onExitDuctBoxScanMode}
              className="shrink-0 rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-[11px] font-medium text-[#CBD5E1] hover:text-[#F1F5F9] whitespace-nowrap"
            >
              {t.ductBoxScanExitBtn}
            </button>
          </div>
        )}

        {showSmartHud && (
          <SmartDuctRunHud
            language={language}
            drawMode={ductDrawMode}
            onChangeDrawMode={onChangeDrawMode}
            ductSnapMode={ductSnapMode}
            onChangeDuctSnapMode={onChangeDuctSnapMode}
            dimUnit={ductDimUnit}
            onChangeDimUnit={onChangeDimUnit}
            placementMode={ductPlacementMode}
            onChangePlacementMode={onChangePlacementMode}
            pendingArcApex={pendingArcApex}
            reducerEndMeta={reducerEndMeta}
            onChangeReducerEndMeta={onChangeReducerEndMeta}
            onReducerContinueNewSize={onReducerContinueNewSize}
            focusSizeInputSignal={focusDuctSizeSignal}
            focusedVertexIndex={focusedVertexIndex}
            onSelectVertex={onSelectVertex}
            onDeleteVertex={onDeleteVertex}
            onBranchFromVertex={onBranchFromVertex}
            draftPoints={activeDuctPoints}
            lengthText={activeDuctLengthText}
            lengthMeters={smartDuctAnalysis?.netLengthMeters ?? 0}
            giAreaSqM={smartDuctAnalysis?.surfaceAreaSqM ?? 0}
            gaugeLabel={smartDuctAnalysis?.gaugeLabel ?? '—'}
            lineCounter={ductLineCounter}
            existingOptionGroups={existingDuctOptionGroups}
            draftMeta={ductDraftMeta}
            onChangeDraftMeta={onChangeDraftMeta}
            events={mergedDuctEvents}
            onUpdateVertexEvent={onUpdateVertexEvent}
            hoveredArcLabel={committedArcLabel}
            hoveredElbowKind={committedElbowKind}
            isAiReading={isAiReadingDuctRun}
            aiReadError={aiReadDuctError}
            aiReadSummary={aiReadDuctSummary}
            onAiReadRun={onAiReadRun}
            onAutoAlignRun={onAutoAlignRun}
            onUndoLastPoint={onUndoLastPoint}
            onClearDraft={onClearDraft}
            onFinishRun={onFinishRun}
            isEditingExisting={Boolean(editingDuctMeasurement)}
            onCloseEditor={onCloseEditor}
            displayUnit={displayUnit}
            isMobileViewport={viewportSize.width < 640}
            openSheetSignal={ductHudSheetSignal}
            stopAtCrossLines={ductStopAtCrossLines}
            onToggleStopAtCrossLines={onToggleStopAtCrossLines}
            upcomingStopLabel={committedUpcomingStopLabel}
            canSnapToStop={committedCanSnapToStop}
            onSnapToStopLine={onSnapToStopLine}
            ductLineInfo={committedDuctLineInfo}
            shapeManuallyLocked={ductShapeManuallyLocked}
            onToggleShapeLock={onToggleShapeLock}
            onTraceLineWithBranches={onTraceLineWithBranches}
            onAttachNearbySymbols={onAttachNearbySymbols}
            nearbySymbolsCount={nearbySymbolsCount}
            segments={activeDuctSegments}
            segmentCurves={activeDuctCurves}
            resolvedSections={smartDuctAnalysis?.sections ?? []}
            focusedSegmentIndex={focusedDuctSegmentIndex}
            onSelectSegment={onSelectSegment}
            onUpdateSegmentSpec={onUpdateSegmentSpec}
            onChangeSegmentKind={onChangeSegmentKind}
            onAiReadSegment={onAiReadSegment}
            aiReadingSegmentIndex={aiReadingSegmentIndex}
            onCadFillSegment={onCadFillSegment}
            activeZone={activeDuctZone}
            onChangeActiveZone={onChangeActiveZone}
            autoReducerOnZoneChange={autoReducerOnDuctZoneChange}
            onToggleAutoReducerOnZoneChange={onToggleAutoReducerOnZoneChange}
            activeSegmentLengthText={activeDuctSpanLengthText}
            onNudgeVertex={onNudgeVertex}
            isPickingLeader={isPickingLeader}
            isAiReadingLeader={isAiReadingLeader}
            onTogglePickLeader={onTogglePickLeader}
            detectedFlowUnitSignal={ductFlowUnitSignal}
            onApplyLineInfo={onApplyLineInfo}
            focusSegmentScrollSignal={segmentFocusScrollSignal}
            dwgLayers={dwgLayers}
            hiddenLayerIndices={hiddenLayerIndices}
            ductTargetLayerIndices={ductTargetLayerIndices}
            onChangeDuctTargetLayers={onChangeDuctTargetLayers}
            isPickingDuctLayer={isPickingDuctLayer}
            onStartPickDuctLayer={onStartPickDuctLayer}
          />
        )}

        {quickEditSegPopover &&
          (activeTool === 'DUCT' || editingDuctMeasurement !== null) &&
          activeDuctPoints.length >= 2 &&
          quickEditSegPopover.segIdx >= 0 &&
          quickEditSegPopover.segIdx + 1 < activeDuctPoints.length &&
          !isPickingLeader &&
          !pendingQuickScale && (
            <DuctSegmentQuickEditPopover
              language={language}
              dimUnit={ductDimUnit}
              segIdx={quickEditSegPopover.segIdx}
              pointCount={activeDuctPoints.length}
              spec={activeDuctSegments.find((s) => s.segmentIndex === quickEditSegPopover.segIdx)}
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
              curve={activeDuctCurves.find((c) => c.segmentIndex === quickEditSegPopover.segIdx)}
              draftMeta={ductDraftMeta}
              anchorClientPos={{
                x: quickEditSegPopover.clientX,
                y: quickEditSegPopover.clientY,
              }}
              viewportBounds={viewportSize}
              isPickingLeader={isPickingLeader}
              onUpdateSegmentSpec={onUpdateSegmentSpec}
              onChangeSegmentKind={onChangeSegmentKind}
              onPickLeaderTagForSegment={onPickLeaderForQuickEditSegment}
              onCadFillSegment={onCadFillSegment}
              onClose={onCloseQuickEditPopover}
            />
          )}

        {isPickingLeader && (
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
              onClick={onCancelLeaderPick}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#243040] bg-[#131A22] text-[#94A3B8] hover:border-[#FB7185] hover:text-[#FB7185] sm:h-6 sm:w-6"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </>
    );
  }
);
DuctToolWorkspaceOverlays.displayName = 'DuctToolWorkspaceOverlays';
