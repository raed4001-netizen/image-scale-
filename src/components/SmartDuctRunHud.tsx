import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronUp,
  CornerUpRight,
  Gauge,
  GitBranch,
  Info,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Undo2,
  Wand2,
  Wind,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  DuctElbowRadiusRef,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctSectionSizingSegment,
  DuctSegmentSpec,
  DuctSnapMode,
  DuctVertexEvent,
  DuctVertexFittingType,
  HvacSystemCategory,
  MeasurementUnit,
  NormalizedPoint,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  centerlineToHeelRadiusMm,
  computeElbowArcLengthMm,
  getDuctFittingEventShortLabel,
  getEffectiveElbowWidthMm,
} from '../utils/smartDuctPathEngine';
import { computeDuctAirflowMetrics } from '../utils/hvacSectionSizingEngine';
import { ActiveDuctZoneState } from '../utils/ductSnapAndReducer';

export interface SmartDuctDraftMetaState {
  mainLineName: string;
  system: HvacSystemCategory;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm: string;
  heightMm: string;
  diameterMm: string;
  elevationMm: string;
  cfm: string;
  notes: string;
  sizeTagSource?: 'AUTO_TEXT' | 'AUTO_WALL_WIDTH' | 'MANUAL' | 'AI';
  elbowRadiusMode: DuctElbowRadiusRef;
  defaultElbowRadiusMm: string;
  parentRunId?: string;
  branchVertexIndex?: number;
  branchLabel?: string;
}

export interface ReducerEndMetaState {
  shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm: string;
  heightMm: string;
  diameterMm: string;
}

interface SmartDuctRunHudProps {
  language: AppLanguage;
  drawMode: 'P2P' | 'AUTO';
  onChangeDrawMode: (mode: 'P2P' | 'AUTO') => void;
  ductSnapMode?: DuctSnapMode;
  onChangeDuctSnapMode?: (mode: DuctSnapMode) => void;
  placementMode: DuctPlacementMode;
  onChangePlacementMode: (mode: DuctPlacementMode) => void;
  pendingArcApex?: NormalizedPoint | null;
  reducerEndMeta?: ReducerEndMetaState;
  onChangeReducerEndMeta?: (patch: Partial<ReducerEndMetaState>) => void;
  onReducerContinueNewSize?: () => void;
  focusSizeInputSignal?: number;
  focusedVertexIndex?: number | null;
  onSelectVertex?: (vertexIndex: number | null) => void;
  onDeleteVertex?: (vertexIndex: number) => void;
  onBranchFromVertex?: (vertexIndex: number) => void;
  draftPoints: NormalizedPoint[];
  lengthText: string;
  lengthMeters: number;
  giAreaSqM: number;
  gaugeLabel: string;
  draftMeta: SmartDuctDraftMetaState;
  onChangeDraftMeta: (patch: Partial<SmartDuctDraftMetaState>) => void;
  events: DuctVertexEvent[];
  onUpdateVertexEvent: (vertexIndex: number, patch: Partial<DuctVertexEvent>) => void;
  hoveredArcLabel: string | null;
  isAiReading: boolean;
  aiReadError: string | null;
  aiReadSummary: string | null;
  onAiReadRun: () => void;
  onAutoAlignRun?: () => void;
  onUndoLastPoint: () => void;
  onClearDraft: () => void;
  onFinishRun: () => void;
  isEditingExisting?: boolean;
  onCloseEditor?: () => void;
  displayUnit?: MeasurementUnit;
  isMobileViewport?: boolean;
  openSheetSignal?: number;
  stopAtCrossLines?: boolean;
  onToggleStopAtCrossLines?: () => void;
  upcomingStopLabel?: string | null;
  canSnapToStop?: boolean;
  onSnapToStopLine?: () => void;
  ductLineInfo?: DuctLineInfoSnapshot | null;
  onNudgeVertex?: (vertexIndex: number, dxPx: number, dyPx: number) => void;
  shapeManuallyLocked?: boolean;
  onToggleShapeLock?: () => void;
  onTraceLineWithBranches?: () => void;
  onAttachNearbySymbols?: () => void;
  nearbySymbolsCount?: number;
  segments?: DuctSegmentSpec[];
  resolvedSections?: DuctSectionSizingSegment[];
  focusedSegmentIndex?: number | null;
  onSelectSegment?: (segIdx: number | null) => void;
  onUpdateSegmentSpec?: (segIdx: number, patch: Partial<DuctSegmentSpec> | null) => void;
  onAiReadSegment?: (segIdx: number) => void;
  aiReadingSegmentIndex?: number | null;
  onCadFillSegment?: (segIdx: number) => void;
  activeZone?: ActiveDuctZoneState;
  onChangeActiveZone?: (patch: Partial<ActiveDuctZoneState>) => void;
  autoReducerOnZoneChange?: boolean;
  onToggleAutoReducerOnZoneChange?: () => void;
  activeSegmentLengthText?: string | null;
}

const VERTEX_TYPE_OPTIONS: DuctVertexFittingType[] = [
  'ELBOW_ARC',
  'ELBOW_90',
  'ELBOW_45',
  'OFFSET',
  'TEE_CONNECTION',
  'REDUCER',
  'DAMPER',
  'DIFFUSER',
  'VAV_EQUIPMENT',
  'END_CAP',
  'NONE',
];

const SYSTEM_CHOICES: HvacSystemCategory[] = [
  'SUPPLY',
  'RETURN',
  'EXHAUST',
  'FRESH',
  'MAIN_DUCT',
  'FLEX',
];

function getEventAccentColor(type: DuctVertexFittingType): string {
  switch (type) {
    case 'ELBOW_ARC':
      return '#34D399';
    case 'ELBOW_90':
    case 'ELBOW_45':
      return '#F59E0B';
    case 'OFFSET':
      return '#A78BFA';
    case 'TEE_CONNECTION':
      return '#00E5FF';
    case 'REDUCER':
      return '#38BDF8';
    case 'DAMPER':
      return '#FB7185';
    case 'DIFFUSER':
      return '#22D3EE';
    case 'VAV_EQUIPMENT':
      return '#34D399';
    default:
      return '#64748B';
  }
}

export const SmartDuctRunHud: React.FC<SmartDuctRunHudProps> = ({
  language,
  drawMode,
  onChangeDrawMode,
  ductSnapMode = 'STRAIGHT',
  onChangeDuctSnapMode,
  placementMode,
  onChangePlacementMode,
  pendingArcApex,
  reducerEndMeta,
  onChangeReducerEndMeta,
  onReducerContinueNewSize,
  focusSizeInputSignal = 0,
  focusedVertexIndex,
  onSelectVertex,
  onDeleteVertex,
  onBranchFromVertex,
  draftPoints,
  lengthText,
  giAreaSqM,
  gaugeLabel,
  draftMeta,
  onChangeDraftMeta,
  events,
  onUpdateVertexEvent,
  hoveredArcLabel,
  isAiReading,
  aiReadError,
  aiReadSummary,
  onAiReadRun,
  onAutoAlignRun,
  onUndoLastPoint,
  onClearDraft,
  onFinishRun,
  isEditingExisting = false,
  onCloseEditor,
  isMobileViewport = false,
  openSheetSignal = 0,
  stopAtCrossLines = true,
  onToggleStopAtCrossLines,
  upcomingStopLabel = null,
  canSnapToStop = false,
  onSnapToStopLine,
  ductLineInfo = null,
  onNudgeVertex,
  shapeManuallyLocked = false,
  onToggleShapeLock,
  onTraceLineWithBranches,
  onAttachNearbySymbols,
  nearbySymbolsCount = 0,
  segments = [],
  resolvedSections = [],
  focusedSegmentIndex,
  onSelectSegment,
  onUpdateSegmentSpec,
  onAiReadSegment,
  aiReadingSegmentIndex = null,
  onCadFillSegment,
  activeZone,
  onChangeActiveZone,
  autoReducerOnZoneChange = true,
  onToggleAutoReducerOnZoneChange,
  activeSegmentLengthText = null,
}) => {
  const t = TRANSLATIONS[language];
  const [collapsed, setCollapsed] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [nudgeStepPx, setNudgeStepPx] = useState<1 | 5>(1);
  const [localSelectedVertexIdx, setLocalSelectedVertexIdx] = useState<number | null>(null);
  const [localSelectedSegIdx, setLocalSelectedSegIdx] = useState<number | null>(null);
  const [segmentModeByIndex, setSegmentModeByIndex] = useState<Record<number, 'NORMAL' | 'AI'>>({});
  const widthInputRef = useRef<HTMLInputElement | null>(null);
  const diameterInputRef = useRef<HTMLInputElement | null>(null);
  const selectedVertexIdx =
    focusedVertexIndex !== undefined ? focusedVertexIndex : localSelectedVertexIdx;
  const setSelectedVertexIdx = (idx: number | null) => {
    setLocalSelectedVertexIdx(idx);
    onSelectVertex?.(idx);
  };
  const selectedSegmentIdx =
    focusedSegmentIndex !== undefined ? focusedSegmentIndex : localSelectedSegIdx;
  const setSelectedSegmentIdx = (idx: number | null) => {
    setLocalSelectedSegIdx(idx);
    onSelectSegment?.(idx);
  };

  useEffect(() => {
    if (openSheetSignal > 0 && isMobileViewport) {
      setMobileSheetOpen(true);
    }
  }, [openSheetSignal, isMobileViewport]);

  useEffect(() => {
    if (focusSizeInputSignal <= 0) return;
    if (isMobileViewport) {
      setMobileSheetOpen(true);
    } else {
      setCollapsed(false);
    }
    const timer = window.setTimeout(() => {
      const target =
        draftMeta.shape === 'ROUND' || draftMeta.shape === 'FLEX'
          ? diameterInputRef.current
          : widthInputRef.current;
      target?.focus();
      target?.select();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [focusSizeInputSignal, isMobileViewport, draftMeta.shape]);

  const fittingEvents = useMemo(
    () => events.filter((ev) => ev.fittingType !== 'NONE'),
    [events]
  );

  const activeVertexEvent = useMemo(() => {
    if (selectedVertexIdx === null) return null;
    return events.find((ev) => ev.vertexIndex === selectedVertexIdx) ?? null;
  }, [events, selectedVertexIdx]);

  const isRoundOrFlex = draftMeta.shape === 'ROUND' || draftMeta.shape === 'FLEX';

  const airflowMetrics = useMemo(() => {
    const cfmNum = Number(draftMeta.cfm);
    if (!Number.isFinite(cfmNum) || cfmNum <= 0) return null;
    const wNum = Number(draftMeta.widthMm);
    const hNum = Number(draftMeta.heightMm);
    const dNum = Number(draftMeta.diameterMm);
    return computeDuctAirflowMetrics(
      draftMeta.shape,
      wNum > 0 ? wNum : undefined,
      hNum > 0 ? hNum : undefined,
      dNum > 0 ? dNum : undefined,
      cfmNum
    );
  }, [draftMeta.shape, draftMeta.widthMm, draftMeta.heightMm, draftMeta.diameterMm, draftMeta.cfm]);

  const compactSizeSummary = useMemo(() => {
    if (!isEditingExisting && activeZone) {
      const zRound = activeZone.shape === 'ROUND' || activeZone.shape === 'FLEX';
      if (zRound && activeZone.diameterMm) return `Ø${activeZone.diameterMm}`;
      if (!zRound && activeZone.widthMm && activeZone.heightMm) {
        return `${activeZone.widthMm}×${activeZone.heightMm}`;
      }
      if (!zRound && activeZone.widthMm) return `${activeZone.widthMm}`;
    }
    if (isRoundOrFlex && draftMeta.diameterMm) return `Ø${draftMeta.diameterMm}`;
    if (!isRoundOrFlex && draftMeta.widthMm && draftMeta.heightMm) {
      return `${draftMeta.widthMm}×${draftMeta.heightMm}`;
    }
    if (!isRoundOrFlex && draftMeta.widthMm) return `${draftMeta.widthMm}`;
    if (ductLineInfo && ductLineInfo.sizeLabel !== '—') {
      return ductLineInfo.sizeLabel.replace(/\s*mm$/i, '');
    }
    return t.ductSpecsShort;
  }, [
    isEditingExisting,
    activeZone,
    isRoundOrFlex,
    draftMeta.diameterMm,
    draftMeta.widthMm,
    draftMeta.heightMm,
    ductLineInfo,
    t.ductSpecsShort,
  ]);

  const sizeSourceLabel = useMemo(() => {
    if (!ductLineInfo) return null;
    if (ductLineInfo.sizeSource === 'CAD_TAG') return t.ductSizeSourceTag;
    if (ductLineInfo.sizeSource === 'WALL_WIDTH') return t.ductSizeSourceWall;
    if (ductLineInfo.sizeSource === 'MANUAL') return t.ductSizeSourceManual;
    return null;
  }, [ductLineInfo, t.ductSizeSourceTag, t.ductSizeSourceWall, t.ductSizeSourceManual]);

  const renderDuctFormBody = () => (
    <div className="space-y-2 p-2.5 sm:p-2.5">
      {/* Instant Duct Line Info Card */}
      {ductLineInfo && (
        <div
          data-testid="duct-line-info-card"
          className="space-y-1.5 rounded-lg border border-[#38BDF8]/40 bg-[#0B0F14]/95 p-2 text-[11px]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#243040] pb-1">
            <div className="flex min-w-0 items-center gap-1.5">
              <Info className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" aria-hidden="true" />
              <span className="font-semibold text-[#F1F5F9] truncate">{t.ductLineInfoTitle}</span>
            </div>
            <span className="font-mono-tabular shrink-0 text-[10px] font-semibold text-[#F59E0B]">
              {t.ductSystems[ductLineInfo.system]}
              {ductLineInfo.layerName ? ` · ${ductLineInfo.layerName}` : ''}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-x-2.5 gap-y-1 text-[10.5px]">
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-[#94A3B8] shrink-0">{t.ductLineSizeLabel}</span>
              <span className="font-mono-tabular truncate font-bold text-[#F1F5F9]">
                {ductLineInfo.sizeLabel}
                {sizeSourceLabel ? ` · ${sizeSourceLabel}` : ''}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-[#94A3B8] shrink-0">{t.ductGaugeShort}</span>
              <span className="font-mono-tabular font-semibold text-[#38BDF8]">
                {ductLineInfo.gaugeLabel} · {ductLineInfo.giAreaSqM.toFixed(2)} m²
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-1">
              <span className="text-[#94A3B8] shrink-0">{t.ductLineSegTotalLabel}</span>
              <span className="font-mono-tabular font-semibold text-[#F59E0B]">
                {ductLineInfo.corridorLengthDisplayText}
                {ductLineInfo.totalRunLengthMeters > 0 &&
                Math.abs(ductLineInfo.totalRunLengthMeters - ductLineInfo.corridorLengthMeters) > 0.02
                  ? ` · ${ductLineInfo.totalRunLengthDisplayText}`
                  : ''}
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-[#94A3B8] shrink-0">{t.ductCfmLabel}</span>
              <span className="font-mono-tabular truncate font-semibold text-[#A78BFA]">
                {ductLineInfo.cfm
                  ? `${ductLineInfo.cfm} CFM${ductLineInfo.velocityMs ? ` · ${ductLineInfo.velocityMs.toFixed(1)} m/s` : ''}`
                  : '—'}
              </span>
            </div>

            {(ductLineInfo.matchedSizeTag ||
              ductLineInfo.elevationMm !== undefined ||
              ductLineInfo.matchedCfmTag) && (
              <div className="col-span-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#243040]/70 pt-1">
                <span className="text-[#94A3B8] shrink-0">{t.ductLineTagsLabel}</span>
                <span className="font-mono-tabular truncate text-[#CBD5E1]">
                  {[
                    ductLineInfo.matchedSizeTag,
                    ductLineInfo.elevationMm !== undefined
                      ? `EL ${ductLineInfo.elevationMm >= 0 ? '+' : ''}${ductLineInfo.elevationMm} mm`
                      : null,
                    ductLineInfo.matchedCfmTag,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            )}

            {(ductLineInfo.detectedFittingsSummary ||
              ductLineInfo.arcElbow ||
              ductLineInfo.stopLabel ||
              ductLineInfo.nearbySymbolSummary) && (
              <div className="col-span-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#243040]/70 pt-1">
                <span className="text-[#94A3B8] shrink-0">{t.ductLineAheadLabel}</span>
                <span className="font-mono-tabular truncate font-semibold text-[#34D399]">
                  {[
                    ductLineInfo.detectedFittingsSummary ??
                      ductLineInfo.stopLabel ??
                      (ductLineInfo.arcElbow
                        ? `${ductLineInfo.arcElbow.sweepDeg}°${
                            ductLineInfo.arcElbow.radiusMm ? ` · R${ductLineInfo.arcElbow.radiusMm}` : ''
                          }`
                        : null),
                    ductLineInfo.nearbySymbolSummary,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            {draftPoints.length === 0 && (
              <span className="text-[10px] text-[#7DD3FC]">
                {t.smartShapeShort[ductLineInfo.shape]} · {t.ductLineAutoFillHint}
              </span>
            )}
            <div className="ms-auto flex items-center gap-1">
              {onTraceLineWithBranches && draftPoints.length === 0 && (
                <button
                  type="button"
                  data-testid="smart-duct-line-branches-btn"
                  onClick={onTraceLineWithBranches}
                  className="rounded border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-2 py-0.5 text-[10px] font-bold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 whitespace-nowrap"
                >
                  {t.smartTraceLineBranchesBtn}
                </button>
              )}
              {onAttachNearbySymbols && nearbySymbolsCount > 0 && draftPoints.length >= 2 && (
                <button
                  type="button"
                  data-testid="smart-duct-attach-symbols-btn"
                  onClick={onAttachNearbySymbols}
                  className="rounded border border-[#34D399]/55 bg-[#34D399]/15 px-2 py-0.5 text-[10px] font-bold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap"
                >
                  {t.smartAttachSymbolsBtn(nearbySymbolsCount)}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Line Name Input */}
      <label className="block">
        <span className="mb-0.5 block text-[10px] font-semibold text-[#F59E0B]">
          {t.ductMainLineNameLabel}
        </span>
        <input
          type="text"
          data-testid="smart-duct-mainline-name-input"
          value={draftMeta.mainLineName}
          placeholder={t.ductMainLineNamePlaceholder}
          onChange={(e) => onChangeDraftMeta({ mainLineName: e.target.value })}
          className="min-h-[34px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-[11px] font-medium text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#F59E0B] sm:min-h-0"
        />
      </label>

      {!isEditingExisting && (
        <div className="flex w-full items-center gap-1">
          <div className="flex flex-1 items-center gap-1 rounded-md border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
            <button
              type="button"
              data-testid="duct-mode-p2p-btn"
              aria-pressed={drawMode === 'P2P'}
              onClick={() => onChangeDrawMode('P2P')}
              className={`min-h-[32px] flex-1 rounded px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
                drawMode === 'P2P'
                  ? 'bg-[#F59E0B] text-[#0B0F14]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {t.ductSmartModeP2P}
            </button>
            <button
              type="button"
              data-testid="duct-mode-auto-btn"
              aria-pressed={drawMode === 'AUTO'}
              onClick={() => onChangeDrawMode('AUTO')}
              className={`min-h-[32px] flex-1 rounded px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
                drawMode === 'AUTO'
                  ? 'bg-[#00E5FF] text-[#0B0F14]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {t.ductSmartModeAuto}
            </button>
          </div>
          {ductSnapMode === 'CAD' && onToggleStopAtCrossLines && (
            <button
              type="button"
              data-testid="duct-stop-crosslines-toggle"
              aria-pressed={stopAtCrossLines}
              onClick={onToggleStopAtCrossLines}
              title={t.ductStopCrossLinesLabel}
              className={`min-h-[32px] shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
                stopAtCrossLines
                  ? 'border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#38BDF8]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#64748B] hover:text-[#F1F5F9]'
              }`}
            >
              ⊥ {t.ductStopLineBadge}
            </button>
          )}
        </div>
      )}

      {/* Explicit Duct Snap Mode Selector: Straight 90°/45° | No Snap | Tight CAD */}
      {!isEditingExisting && onChangeDuctSnapMode && (
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 text-[10px] font-semibold text-[#94A3B8]">
            {t.ductSnapModeLabel}
          </span>
          <div
            data-testid="duct-snap-mode-bar"
            className="grid flex-1 grid-cols-3 gap-1 rounded-md border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]"
          >
            {(
              [
                { id: 'STRAIGHT', label: t.ductSnapStraight, activeCls: 'bg-[#F59E0B] text-[#0B0F14]' },
                { id: 'FREE', label: t.ductSnapFree, activeCls: 'bg-[#22D3EE] text-[#0B0F14]' },
                { id: 'CAD', label: t.ductSnapCad, activeCls: 'bg-[#34D399] text-[#0B0F14]' },
              ] as const
            ).map((sm) => (
              <button
                key={sm.id}
                type="button"
                data-testid={`duct-snap-mode-${sm.id.toLowerCase()}`}
                aria-pressed={ductSnapMode === sm.id}
                onClick={() => onChangeDuctSnapMode(sm.id)}
                className={`min-h-[32px] rounded px-1.5 py-0.5 font-semibold transition-colors whitespace-nowrap truncate sm:min-h-0 ${
                  ductSnapMode === sm.id
                    ? sm.activeCls
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {sm.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Segment Placement Mode Selector: Straight | Elbow Arc | Conical Reducer | Offset */}
      {(drawMode === 'P2P' || isEditingExisting) && (
        <div
          data-testid="duct-placement-mode-bar"
          className="grid grid-cols-4 gap-1 rounded-md border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]"
        >
          {(
            [
              { id: 'STRAIGHT', label: t.ductPlaceStraight, activeCls: 'bg-[#F59E0B] text-[#0B0F14]' },
              { id: 'ELBOW_ARC', label: t.ductPlaceElbowArc, activeCls: 'bg-[#34D399] text-[#0B0F14]' },
              { id: 'REDUCER', label: t.ductPlaceReducer, activeCls: 'bg-[#38BDF8] text-[#0B0F14]' },
              { id: 'OFFSET', label: t.ductPlaceOffset, activeCls: 'bg-[#A78BFA] text-[#0B0F14]' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              data-testid={`duct-place-${m.id.toLowerCase()}`}
              aria-pressed={placementMode === m.id}
              onClick={() => onChangePlacementMode(m.id)}
              className={`min-h-[34px] rounded px-1 py-0.5 font-semibold transition-colors truncate sm:min-h-0 ${
                placementMode === m.id
                  ? m.activeCls
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      {/* Active Point-to-Point Zone Bar: locks each P(n)->P(n+1) span independently inside the Main Line */}
      {!isEditingExisting && drawMode === 'P2P' && activeZone && onChangeActiveZone && (() => {
        const fromPt = Math.max(1, draftPoints.length);
        const toPt = fromPt + 1;
        const zoneRound = activeZone.shape === 'ROUND' || activeZone.shape === 'FLEX';
        return (
          <div
            data-testid="duct-active-zone-bar"
            className="space-y-1.5 rounded-lg border border-[#F59E0B]/45 bg-[#0B0F14]/95 p-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-mono-tabular text-[10px] font-bold text-[#F59E0B]">
                {t.ductActiveZoneTitle(fromPt, toPt, fromPt)}
              </span>
              <div className="flex items-center gap-1">
                {activeSegmentLengthText && (
                  <span
                    dir="ltr"
                    data-testid="duct-active-zone-span-length"
                    className="font-mono-tabular rounded bg-[#38BDF8]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#7DD3FC]"
                  >
                    {t.ductActiveZoneSpanLabel}: {activeSegmentLengthText}
                  </span>
                )}
                {draftPoints.length >= 2 && onToggleAutoReducerOnZoneChange && (
                  <button
                    type="button"
                    data-testid="duct-auto-reducer-toggle"
                    aria-pressed={autoReducerOnZoneChange}
                    onClick={onToggleAutoReducerOnZoneChange}
                    className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold transition-colors whitespace-nowrap ${
                      autoReducerOnZoneChange
                        ? 'border-[#38BDF8]/65 bg-[#38BDF8]/18 text-[#7DD3FC]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {t.ductAutoReducerOnChangeLabel}
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <div className="flex items-center rounded border border-[#243040] bg-[#131A22] p-0.5 text-[10px]">
                {(
                  [
                    { id: 'RECTANGULAR', label: t.ductShapeRect },
                    { id: 'ROUND', label: t.ductShapeRound },
                    { id: 'FLEX', label: t.ductShapeFlex },
                  ] as const
                ).map((sh) => (
                  <button
                    key={sh.id}
                    type="button"
                    data-testid={`duct-active-zone-shape-${sh.id.toLowerCase()}`}
                    aria-pressed={activeZone.shape === sh.id}
                    onClick={() => onChangeActiveZone({ shape: sh.id, isOverriddenFromMain: true })}
                    className={`min-h-[28px] rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                      activeZone.shape === sh.id
                        ? 'bg-[#F59E0B] text-[#0B0F14]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {sh.label}
                  </button>
                ))}
              </div>
              <input
                type="text"
                data-testid="duct-active-zone-name-input"
                value={activeZone.name}
                placeholder={t.ductZoneNamePlaceholder}
                onChange={(e) => onChangeActiveZone({ name: e.target.value })}
                className="min-h-[30px] min-w-0 flex-1 rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[10.5px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#F59E0B] sm:min-h-0"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {zoneRound ? (
                <label className="col-span-2 block">
                  <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                    {t.ductDiameterMmLabel}
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={25}
                    data-testid="duct-active-zone-dia-input"
                    value={activeZone.diameterMm}
                    placeholder={draftMeta.diameterMm || '250'}
                    onChange={(e) =>
                      onChangeActiveZone({ diameterMm: e.target.value, isOverriddenFromMain: true })
                    }
                    className="font-mono-tabular min-h-[32px] w-full rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0"
                  />
                </label>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                      {t.ductWidthMmLabel}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      data-testid="duct-active-zone-width-input"
                      value={activeZone.widthMm}
                      placeholder={draftMeta.widthMm || '400'}
                      onChange={(e) =>
                        onChangeActiveZone({ widthMm: e.target.value, isOverriddenFromMain: true })
                      }
                      className="font-mono-tabular min-h-[32px] w-full rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                      {t.ductHeightMmLabel}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      data-testid="duct-active-zone-height-input"
                      value={activeZone.heightMm}
                      placeholder={draftMeta.heightMm || '400'}
                      onChange={(e) =>
                        onChangeActiveZone({ heightMm: e.target.value, isOverriddenFromMain: true })
                      }
                      className="font-mono-tabular min-h-[32px] w-full rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0"
                    />
                  </label>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* Contextual Placement Guidance: Elbow Arc (3-pt / CAD snap / Heel Radius lock) or Conical Reducer end dims */}
      {placementMode === 'ELBOW_ARC' && (drawMode === 'P2P' || isEditingExisting) && (
        <div
          data-testid="duct-arc-mode-hint"
          className="space-y-1.5 rounded-md border border-[#34D399]/40 bg-[#34D399]/10 px-2 py-1.5 text-[10px] font-medium text-[#34D399]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">{t.ductArcApexHint}</span>
            {pendingArcApex && (
              <span className="font-mono-tabular shrink-0 rounded bg-[#34D399]/25 px-1.5 py-0.5 text-[10px] font-bold">
                2/3
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <span className="shrink-0 text-[10px] text-[#A7F3D0]">
              {draftMeta.elbowRadiusMode === 'HEEL'
                ? t.ductHeelRadiusMmLabel
                : t.ductRadiusMmLabel}
            </span>
            <input
              type="number"
              min={0}
              step={50}
              data-testid="duct-elbow-target-radius-input"
              value={draftMeta.defaultElbowRadiusMm}
              placeholder={t.ductTargetRadiusPlaceholder}
              onChange={(e) => onChangeDraftMeta({ defaultElbowRadiusMm: e.target.value })}
              className="font-mono-tabular min-h-[30px] flex-1 rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#34D399] sm:min-h-0"
            />
          </div>
        </div>
      )}

      {placementMode === 'REDUCER' && onChangeReducerEndMeta && reducerEndMeta && (() => {
        const reducerShape = reducerEndMeta.shape ?? draftMeta.shape;
        const reducerIsRound = reducerShape === 'ROUND' || reducerShape === 'FLEX';
        return (
          <div
            data-testid="duct-reducer-end-inputs"
            className="space-y-1.5 rounded-md border border-[#38BDF8]/40 bg-[#38BDF8]/10 p-1.5"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[10px] font-semibold text-[#7DD3FC]">
                {t.ductReducerEndShapeLabel}
              </span>
              <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
                {(
                  [
                    { id: 'RECTANGULAR', label: t.ductShapeRect },
                    { id: 'ROUND', label: t.ductShapeRound },
                    { id: 'FLEX', label: t.ductShapeFlex },
                  ] as const
                ).map((sh) => (
                  <button
                    key={sh.id}
                    type="button"
                    data-testid={`duct-reducer-shape-${sh.id.toLowerCase()}`}
                    aria-pressed={reducerShape === sh.id}
                    onClick={() => onChangeReducerEndMeta({ shape: sh.id })}
                    className={`rounded px-1.5 py-0.5 font-semibold transition-colors ${
                      reducerShape === sh.id
                        ? 'bg-[#38BDF8] text-[#0B0F14]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {sh.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {reducerIsRound ? (
                <label className="col-span-2 block">
                  <span className="mb-0.5 block text-[10px] text-[#7DD3FC]">
                    {t.ductReducerEndDiaLabel}
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={25}
                    data-testid="duct-reducer-end-dia-input"
                    value={reducerEndMeta.diameterMm}
                    placeholder="250"
                    onChange={(e) => onChangeReducerEndMeta({ diameterMm: e.target.value })}
                    className="font-mono-tabular min-h-[36px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0"
                  />
                </label>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-0.5 block text-[10px] text-[#7DD3FC]">
                      {t.ductReducerEndWidthLabel}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      data-testid="duct-reducer-end-width-input"
                      value={reducerEndMeta.widthMm}
                      placeholder="400"
                      onChange={(e) => onChangeReducerEndMeta({ widthMm: e.target.value })}
                      className="font-mono-tabular min-h-[36px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-0.5 block text-[10px] text-[#7DD3FC]">
                      {t.ductReducerEndHeightLabel}
                    </span>
                    <input
                      type="number"
                      min={0}
                      step={50}
                      data-testid="duct-reducer-end-height-input"
                      value={reducerEndMeta.heightMm}
                      placeholder="300"
                      onChange={(e) => onChangeReducerEndMeta({ heightMm: e.target.value })}
                      className="font-mono-tabular min-h-[36px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0"
                    />
                  </label>
                </>
              )}
            </div>

            {!isEditingExisting && draftPoints.length >= 2 && onReducerContinueNewSize && (
              <button
                type="button"
                data-testid="duct-reducer-box-continue-btn"
                onClick={() => {
                  onReducerContinueNewSize();
                }}
                className="flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-md bg-[#38BDF8] px-2.5 py-1 text-[11px] font-bold text-[#0B0F14] transition-colors hover:bg-[#7DD3FC] whitespace-nowrap sm:min-h-0"
              >
                <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.ductReducerNextSizeBtn}</span>
              </button>
            )}
          </div>
        );
      })()}

      {/* Live CAD Arc Snap Indicator */}
      {hoveredArcLabel && (
        <div
          data-testid="smart-duct-arc-snap-badge"
          className="flex items-center gap-1.5 rounded-md border border-[#34D399]/50 bg-[#34D399]/12 px-2 py-1 text-[11px] font-semibold text-[#34D399]"
        >
          <CornerUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {t.ductArcDetectedTag}: {hoveredArcLabel}
          </span>
        </div>
      )}

      {/* Live Transverse Stop-Line / Offset Recognition Indicator + 1-Click Advance */}
      {upcomingStopLabel && (
        <div
          data-testid="smart-duct-stop-badge"
          className="flex items-center justify-between gap-2 rounded-md border border-[#38BDF8]/50 bg-[#38BDF8]/12 px-2 py-1 text-[11px] font-semibold text-[#38BDF8]"
        >
          <span className="truncate">⊥ {upcomingStopLabel}</span>
          {canSnapToStop && onSnapToStopLine && (
            <button
              type="button"
              data-testid="duct-snap-to-stop-btn"
              onClick={onSnapToStopLine}
              className="shrink-0 rounded bg-[#38BDF8] px-2 py-0.5 text-[10px] font-bold text-[#0B0F14] transition-colors hover:bg-[#7DD3FC]"
            >
              {draftPoints.length === 0 ? t.ductCaptureBoundedSegBtn : t.ductSnapToStopBtn}
            </button>
          )}
        </div>
      )}

      {/* System & Shape Quick Row + AI Read Run */}
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          data-testid="smart-duct-system-select"
          aria-label={t.ductSystems[draftMeta.system]}
          value={draftMeta.system}
          onChange={(e) =>
            onChangeDraftMeta({ system: e.target.value as HvacSystemCategory })
          }
          className="min-h-[38px] flex-1 rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-[11px] font-semibold text-[#F1F5F9] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:flex-none"
        >
          {SYSTEM_CHOICES.map((sys) => (
            <option key={sys} value={sys}>
              {t.ductSystems[sys]}
            </option>
          ))}
        </select>

        <div className="flex items-center rounded-md border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
          {(
            [
              { id: 'RECTANGULAR', label: t.ductShapeRect },
              { id: 'ROUND', label: t.ductShapeRound },
              { id: 'FLEX', label: t.ductShapeFlex },
            ] as const
          ).map((sh) => (
            <button
              key={sh.id}
              type="button"
              data-testid={`smart-duct-shape-${sh.id.toLowerCase()}`}
              onClick={() => onChangeDraftMeta({ shape: sh.id })}
              className={`min-h-[34px] rounded px-2 py-0.5 font-medium transition-colors sm:min-h-0 sm:px-1.5 ${
                draftMeta.shape === sh.id
                  ? 'bg-[#1B2430] text-[#00E5FF]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {sh.label}
            </button>
          ))}
          {onToggleShapeLock && (
            <button
              type="button"
              data-testid="smart-duct-shape-lock-btn"
              onClick={onToggleShapeLock}
              title={shapeManuallyLocked ? t.smartLockedProfileLabel : t.smartAutoProfileLabel}
              className={`ms-0.5 min-h-[34px] rounded px-1.5 py-0.5 text-[9px] font-bold transition-colors sm:min-h-0 ${
                shapeManuallyLocked
                  ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                  : 'bg-[#34D399]/15 text-[#34D399]'
              }`}
            >
              {shapeManuallyLocked ? t.smartLockedProfileLabel : t.smartAutoProfileLabel}
            </button>
          )}
        </div>

        <div className="flex w-full items-center gap-1.5 sm:w-auto">
          {onAutoAlignRun && (
            <button
              type="button"
              data-testid="duct-auto-align-btn"
              disabled={isAiReading || draftPoints.length < 2}
              onClick={onAutoAlignRun}
              className="flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-md border border-[#34D399]/55 bg-[#34D399]/12 px-2 py-1 text-[11px] font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/22 disabled:opacity-40 whitespace-nowrap sm:min-h-0 sm:flex-none"
            >
              <Wand2 className="h-3 w-3" aria-hidden="true" />
              <span>{t.ductAutoAlignBtn}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="duct-ai-read-run-btn"
            disabled={isAiReading || draftPoints.length < 2}
            onClick={onAiReadRun}
            className="flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded-md border border-[#A78BFA]/55 bg-[#A78BFA]/15 px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/25 disabled:opacity-40 whitespace-nowrap sm:min-h-0 sm:flex-none sm:px-2"
          >
            {isAiReading ? (
              <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
            ) : (
              <Sparkles className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{isAiReading ? t.ductAiReadingRun : t.ductAiReadRunBtn}</span>
          </button>
        </div>
      </div>

      {/* Width / Height / Diameter / Elevation / CFM */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {isRoundOrFlex ? (
          <label className="col-span-2 block">
            <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
              {t.ductDiameterMmLabel}
            </span>
            <input
              ref={diameterInputRef}
              type="number"
              min={0}
              step={25}
              data-testid="smart-duct-diameter-input"
              value={draftMeta.diameterMm}
              placeholder="250"
              onChange={(e) =>
                onChangeDraftMeta({ diameterMm: e.target.value, sizeTagSource: 'MANUAL' })
              }
              className="font-mono-tabular min-h-[38px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-xs text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0"
            />
          </label>
        ) : (
          <>
            <label className="block">
              <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
                {t.ductWidthMmLabel}
              </span>
              <input
                ref={widthInputRef}
                type="number"
                min={0}
                step={50}
                data-testid="smart-duct-width-input"
                value={draftMeta.widthMm}
                placeholder="600"
                onChange={(e) =>
                  onChangeDraftMeta({ widthMm: e.target.value, sizeTagSource: 'MANUAL' })
                }
                className="font-mono-tabular min-h-[38px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-xs text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0"
              />
            </label>

            <label className="block">
              <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
                {t.ductHeightMmLabel}
              </span>
              <input
                type="number"
                min={0}
                step={50}
                data-testid="smart-duct-height-input"
                value={draftMeta.heightMm}
                placeholder="400"
                onChange={(e) =>
                  onChangeDraftMeta({ heightMm: e.target.value, sizeTagSource: 'MANUAL' })
                }
                className="font-mono-tabular min-h-[38px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-xs text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0"
              />
            </label>
          </>
        )}

        <label className="block">
          <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
            {t.ductElevationMmLabel}
          </span>
          <input
            type="number"
            step={100}
            data-testid="smart-duct-elevation-input"
            value={draftMeta.elevationMm}
            placeholder="3200"
            onChange={(e) => onChangeDraftMeta({ elevationMm: e.target.value })}
            className="font-mono-tabular min-h-[38px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-xs text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0"
          />
        </label>

        <label className="block">
          <span className="mb-0.5 block text-[10px] text-[#A78BFA]">
            {t.ductCfmLabel}
          </span>
          <input
            type="number"
            min={0}
            step={50}
            data-testid="smart-duct-cfm-input"
            value={draftMeta.cfm}
            placeholder="1200"
            onChange={(e) => onChangeDraftMeta({ cfm: e.target.value })}
            className="font-mono-tabular min-h-[38px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-xs text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#A78BFA] sm:min-h-0"
          />
        </label>
      </div>

      {/* Live Airflow Velocity & Branch Hierarchy Pill */}
      {(airflowMetrics?.velocityMs !== undefined || draftMeta.branchLabel) && (
        <div
          data-testid="smart-duct-airflow-status"
          className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-[#243040] bg-[#0B0F14]/90 px-2 py-1 text-[10px]"
        >
          {draftMeta.branchLabel && (
            <span
              data-testid="smart-duct-branch-badge"
              className="font-mono-tabular inline-flex items-center gap-1 rounded bg-[#00E5FF]/15 px-1.5 py-0.5 font-bold text-[#00E5FF]"
            >
              <GitBranch className="h-3 w-3" aria-hidden="true" />
              {draftMeta.branchLabel}
            </span>
          )}
          {airflowMetrics?.velocityMs !== undefined && (
            <div className="ms-auto flex items-center gap-1.5">
              <Gauge className="h-3 w-3 text-[#A78BFA]" aria-hidden="true" />
              <span className="text-[#94A3B8]">{t.ductVelocityLabel}:</span>
              <span
                dir="ltr"
                data-testid="smart-duct-velocity-badge"
                className={`font-mono-tabular rounded px-1.5 py-0.5 font-bold ${
                  airflowMetrics.velocityStatus === 'HIGH_VEL'
                    ? 'bg-[#FB7185]/20 text-[#FB7185]'
                    : airflowMetrics.velocityStatus === 'LOW_VEL'
                      ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                      : 'bg-[#34D399]/18 text-[#34D399]'
                }`}
              >
                {airflowMetrics.velocityMs.toFixed(1)} m/s
                {airflowMetrics.frictionPaPerM !== undefined
                  ? ` · ${airflowMetrics.frictionPaPerM.toFixed(1)} Pa/m`
                  : ''}
                {airflowMetrics.velocityStatus === 'HIGH_VEL'
                  ? ` · ${t.ductVelocityHighBadge}`
                  : ''}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Elbow Radius Mode Selector: Centerline R vs Heel Radius (R_Heel = R_CL + W/2) */}
      <div className="flex items-center justify-between gap-2 rounded-md border border-[#243040] bg-[#0B0F14]/80 px-2 py-1 text-[10px]">
        <span className="shrink-0 font-semibold text-[#94A3B8]">
          {t.ductElbowRadiusModeLabel}
        </span>
        <div className="flex flex-1 items-center gap-1 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
          <button
            type="button"
            data-testid="duct-radius-mode-centerline"
            aria-pressed={draftMeta.elbowRadiusMode !== 'HEEL'}
            onClick={() => onChangeDraftMeta({ elbowRadiusMode: 'CENTERLINE' })}
            className={`min-h-[28px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
              draftMeta.elbowRadiusMode !== 'HEEL'
                ? 'bg-[#1B2430] text-[#34D399]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {t.ductRadiusModeCenterline}
          </button>
          <button
            type="button"
            data-testid="duct-radius-mode-heel"
            aria-pressed={draftMeta.elbowRadiusMode === 'HEEL'}
            onClick={() => onChangeDraftMeta({ elbowRadiusMode: 'HEEL' })}
            className={`min-h-[28px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
              draftMeta.elbowRadiusMode === 'HEEL'
                ? 'bg-[#34D399] text-[#0B0F14]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {t.ductRadiusModeHeel}
          </button>
        </div>
      </div>

      {/* Segments Inside Main Line — Per-Segment Normal / AI Editor */}
      {draftPoints.length >= 2 && (
        <div
          data-testid="duct-inside-segments-panel"
          className="space-y-1.5 rounded-lg border border-[#243040] bg-[#0B0F14]/85 p-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold text-[#CBD5E1]">
              {t.ductInsideSegmentsTitle} ({draftPoints.length - 1})
            </span>
            <button
              type="button"
              data-testid="duct-ai-read-all-segments-btn"
              disabled={isAiReading || draftPoints.length < 2}
              onClick={onAiReadRun}
              className="flex items-center gap-1 rounded border border-[#A78BFA]/50 bg-[#A78BFA]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/22 disabled:opacity-40 whitespace-nowrap"
            >
              {isAiReading && aiReadingSegmentIndex === null ? (
                <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
              )}
              <span>{t.ductAiReadAllSegmentsBtn}</span>
            </button>
          </div>

          <div className="space-y-1">
            {Array.from({ length: draftPoints.length - 1 }, (_, segIdx) => {
              const spec = segments.find((s) => s.segmentIndex === segIdx);
              const sec = resolvedSections[segIdx];
              const isExpanded = selectedSegmentIdx === segIdx;
              const segMode =
                segmentModeByIndex[segIdx] ?? (spec?.source === 'AI' ? 'AI' : 'NORMAL');
              const effShape = spec?.shape ?? sec?.shape ?? draftMeta.shape;
              const segIsRound = effShape === 'ROUND' || effShape === 'FLEX';
              const isSegAiBusy = isAiReading && aiReadingSegmentIndex === segIdx;
              const sourceText =
                spec?.source === 'AI'
                  ? t.ductSegSourceAi
                  : spec?.source === 'CAD'
                    ? t.ductSegSourceCad
                    : sec?.hasOverride
                      ? t.ductSegSourceManual
                      : t.ductSegInheritDefault;
              const sourceCls =
                spec?.source === 'AI'
                  ? 'text-[#C4B5FD]'
                  : spec?.source === 'CAD'
                    ? 'text-[#34D399]'
                    : sec?.hasOverride
                      ? 'text-[#38BDF8]'
                      : 'text-[#64748B]';
              const displayTitle =
                spec?.name?.trim() ||
                sec?.name ||
                `${t.ductSegmentPrefix} ${segIdx + 1}`;

              return (
                <div
                  key={segIdx}
                  className={`rounded-md border transition-colors ${
                    isExpanded
                      ? 'border-[#00E5FF]/60 bg-[#131A22]'
                      : 'border-[#243040] bg-[#0B0F14]/90'
                  }`}
                >
                  <button
                    type="button"
                    data-testid={`duct-segment-row-${segIdx}`}
                    aria-expanded={isExpanded}
                    onClick={() => setSelectedSegmentIdx(isExpanded ? null : segIdx)}
                    className="flex min-h-[34px] w-full items-center justify-between gap-2 px-2 py-1 text-start sm:min-h-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-tabular shrink-0 text-[10px] font-bold text-[#F59E0B]">
                          S{segIdx + 1}
                        </span>
                        <span className="truncate text-[10.5px] font-semibold text-[#F1F5F9]">
                          {displayTitle}
                        </span>
                        <span className={`font-mono-tabular shrink-0 text-[9px] font-semibold ${sourceCls}`}>
                          · {sourceText}
                        </span>
                      </div>
                      <div
                        dir="ltr"
                        className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[9.5px] font-mono-tabular text-[#94A3B8]"
                      >
                        <span className="text-[#CBD5E1]">{sec?.sizeText ?? '—'}</span>
                        {sec && sec.totalLengthMeters > 0 && (
                          <span>· {sec.totalLengthMeters.toFixed(2)}m</span>
                        )}
                        {sec && sec.surfaceAreaSqM > 0 && (
                          <span className="text-[#38BDF8]">· {sec.surfaceAreaSqM.toFixed(2)}m²</span>
                        )}
                        {sec && sec.gaugeLabel !== '—' && (
                          <span className="text-[#34D399]">· {sec.gaugeLabel}</span>
                        )}
                      </div>
                    </div>
                    {isExpanded ? (
                      <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
                    )}
                  </button>

                  {isExpanded && onUpdateSegmentSpec && (
                    <div
                      data-testid={`duct-segment-editor-${segIdx}`}
                      className="space-y-1.5 border-t border-[#243040] px-2 py-2"
                    >
                      {/* Normal / AI Switch + Use Main Reset */}
                      <div className="flex items-center gap-1.5">
                        <div className="flex flex-1 items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
                          <button
                            type="button"
                            data-testid="duct-seg-mode-normal"
                            aria-pressed={segMode === 'NORMAL'}
                            onClick={() =>
                              setSegmentModeByIndex((prev) => ({ ...prev, [segIdx]: 'NORMAL' }))
                            }
                            className={`min-h-[28px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                              segMode === 'NORMAL'
                                ? 'bg-[#38BDF8] text-[#0B0F14]'
                                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                            }`}
                          >
                            {t.ductSegModeNormal}
                          </button>
                          <button
                            type="button"
                            data-testid="duct-seg-mode-ai"
                            aria-pressed={segMode === 'AI'}
                            onClick={() =>
                              setSegmentModeByIndex((prev) => ({ ...prev, [segIdx]: 'AI' }))
                            }
                            className={`min-h-[28px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                              segMode === 'AI'
                                ? 'bg-[#A78BFA] text-[#0B0F14]'
                                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                            }`}
                          >
                            {t.ductSegModeAi}
                          </button>
                        </div>

                        {sec?.hasOverride && (
                          <button
                            type="button"
                            data-testid="duct-seg-reset-btn"
                            onClick={() => onUpdateSegmentSpec(segIdx, null)}
                            className="min-h-[28px] shrink-0 rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[10px] font-medium text-[#94A3B8] hover:border-[#FB7185] hover:text-[#FB7185] sm:min-h-0"
                          >
                            {t.ductSegResetBtn}
                          </button>
                        )}
                      </div>

                      {/* AI + Auto CAD Action Bar when AI mode selected */}
                      {segMode === 'AI' && (
                        <div className="flex items-center gap-1.5 rounded border border-[#A78BFA]/35 bg-[#A78BFA]/10 p-1.5">
                          {onAiReadSegment && (
                            <button
                              type="button"
                              data-testid="duct-seg-ai-read-btn"
                              disabled={isAiReading}
                              onClick={() => onAiReadSegment(segIdx)}
                              className="flex min-h-[30px] flex-1 items-center justify-center gap-1 rounded bg-[#A78BFA] px-2 py-0.5 text-[10px] font-bold text-[#0B0F14] transition-colors hover:bg-[#C4B5FD] disabled:opacity-50 sm:min-h-0"
                            >
                              {isSegAiBusy ? (
                                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                              ) : (
                                <Sparkles className="h-3 w-3" aria-hidden="true" />
                              )}
                              <span>{isSegAiBusy ? t.ductSegAiReadingBtn : t.ductSegAiReadBtn}</span>
                            </button>
                          )}
                          {onCadFillSegment && (
                            <button
                              type="button"
                              data-testid="duct-seg-cad-read-btn"
                              disabled={isAiReading}
                              onClick={() => onCadFillSegment(segIdx)}
                              className="flex min-h-[30px] flex-1 items-center justify-center gap-1 rounded border border-[#34D399]/60 bg-[#34D399]/15 px-2 py-0.5 text-[10px] font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 disabled:opacity-50 sm:min-h-0"
                            >
                              <Wand2 className="h-3 w-3" aria-hidden="true" />
                              <span>{t.ductSegCadFillBtn}</span>
                            </button>
                          )}
                        </div>
                      )}

                      {/* Editable Per-Segment Name & Shape */}
                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <label className="block">
                          <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                            {t.ductSegNameLabel}
                          </span>
                          <input
                            type="text"
                            data-testid="duct-seg-name-input"
                            value={spec?.name ?? ''}
                            placeholder={t.ductSegNamePlaceholder}
                            onChange={(e) =>
                              onUpdateSegmentSpec(segIdx, {
                                name: e.target.value,
                                source: 'MANUAL',
                              })
                            }
                            className="min-h-[32px] w-full rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0"
                          />
                        </label>

                        <div className="block">
                          <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                            {t.ductLineSizeLabel}
                          </span>
                          <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
                            {(
                              [
                                { id: 'RECTANGULAR', label: t.ductShapeRect },
                                { id: 'ROUND', label: t.ductShapeRound },
                                { id: 'FLEX', label: t.ductShapeFlex },
                              ] as const
                            ).map((sh) => (
                              <button
                                key={sh.id}
                                type="button"
                                data-testid={`duct-seg-shape-${sh.id.toLowerCase()}`}
                                aria-pressed={effShape === sh.id}
                                onClick={() =>
                                  onUpdateSegmentSpec(segIdx, {
                                    shape: sh.id,
                                    source: 'MANUAL',
                                  })
                                }
                                className={`min-h-[28px] flex-1 rounded px-1 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                                  effShape === sh.id
                                    ? 'bg-[#1B2430] text-[#00E5FF]'
                                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                }`}
                              >
                                {sh.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Dimensions + Elevation + CFM */}
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {segIsRound ? (
                          <label className="col-span-2 block">
                            <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                              {t.ductDiameterMmLabel}
                            </span>
                            <input
                              type="number"
                              min={0}
                              step={25}
                              data-testid="duct-seg-dia-input"
                              value={spec?.diameterMm ?? ''}
                              placeholder={draftMeta.diameterMm || '250'}
                              onChange={(e) =>
                                onUpdateSegmentSpec(segIdx, {
                                  shape: effShape,
                                  diameterMm: e.target.value ? Number(e.target.value) : undefined,
                                  source: 'MANUAL',
                                })
                              }
                              className="font-mono-tabular min-h-[32px] w-full rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0"
                            />
                          </label>
                        ) : (
                          <>
                            <label className="block">
                              <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                                {t.ductWidthMmLabel}
                              </span>
                              <input
                                type="number"
                                min={0}
                                step={50}
                                data-testid="duct-seg-width-input"
                                value={spec?.widthMm ?? ''}
                                placeholder={draftMeta.widthMm || '600'}
                                onChange={(e) =>
                                  onUpdateSegmentSpec(segIdx, {
                                    shape: 'RECTANGULAR',
                                    widthMm: e.target.value ? Number(e.target.value) : undefined,
                                    source: 'MANUAL',
                                  })
                                }
                                className="font-mono-tabular min-h-[32px] w-full rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0"
                              />
                            </label>
                            <label className="block">
                              <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                                {t.ductHeightMmLabel}
                              </span>
                              <input
                                type="number"
                                min={0}
                                step={50}
                                data-testid="duct-seg-height-input"
                                value={spec?.heightMm ?? ''}
                                placeholder={draftMeta.heightMm || '400'}
                                onChange={(e) =>
                                  onUpdateSegmentSpec(segIdx, {
                                    shape: 'RECTANGULAR',
                                    heightMm: e.target.value ? Number(e.target.value) : undefined,
                                    source: 'MANUAL',
                                  })
                                }
                                className="font-mono-tabular min-h-[32px] w-full rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0"
                              />
                            </label>
                          </>
                        )}

                        <label className="block">
                          <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                            {t.ductElevationMmLabel}
                          </span>
                          <input
                            type="number"
                            step={100}
                            data-testid="duct-seg-elevation-input"
                            value={spec?.elevationMm ?? ''}
                            placeholder={draftMeta.elevationMm || '3200'}
                            onChange={(e) =>
                              onUpdateSegmentSpec(segIdx, {
                                elevationMm:
                                  e.target.value !== '' ? Number(e.target.value) : undefined,
                                source: 'MANUAL',
                              })
                            }
                            className="font-mono-tabular min-h-[32px] w-full rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0"
                          />
                        </label>

                        <label className="block">
                          <span className="mb-0.5 block text-[9.5px] text-[#A78BFA]">
                            {t.ductCfmLabel}
                          </span>
                          <input
                            type="number"
                            min={0}
                            step={50}
                            data-testid="duct-seg-cfm-input"
                            value={spec?.cfm ?? ''}
                            placeholder={draftMeta.cfm || '1200'}
                            onChange={(e) =>
                              onUpdateSegmentSpec(segIdx, {
                                cfm: e.target.value ? Number(e.target.value) : undefined,
                                source: 'MANUAL',
                              })
                            }
                            className="font-mono-tabular min-h-[32px] w-full rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#A78BFA] sm:min-h-0"
                          />
                        </label>
                      </div>

                      <input
                        type="text"
                        data-testid="duct-seg-info-input"
                        value={spec?.info ?? ''}
                        placeholder={t.ductSegInfoPlaceholder}
                        onChange={(e) =>
                          onUpdateSegmentSpec(segIdx, {
                            info: e.target.value,
                            source: 'MANUAL',
                          })
                        }
                        className="min-h-[32px] w-full rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0"
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Vertex Fitting Chips */}
      {draftPoints.length >= 2 && (
        <div className="space-y-1.5 rounded-lg border border-[#243040] bg-[#0B0F14]/80 p-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold text-[#94A3B8]">
              {t.ductVertexEventsTitle} ({fittingEvents.length})
            </span>
            <span className="truncate text-[10px] text-[#64748B]">
              {t.vertexDragOrMidpointHint}
            </span>
          </div>

          <div className="flex flex-wrap gap-1">
            {events.map((ev) => {
              const accent = getEventAccentColor(ev.fittingType);
              const isSelected = selectedVertexIdx === ev.vertexIndex;
              const shortText = getDuctFittingEventShortLabel(
                ev,
                language,
                draftMeta.elbowRadiusMode
              );
              return (
                <button
                  key={ev.vertexIndex}
                  type="button"
                  data-testid={`duct-vertex-chip-${ev.vertexIndex}`}
                  onClick={() =>
                    setSelectedVertexIdx(isSelected ? null : ev.vertexIndex)
                  }
                  className={`font-mono-tabular flex min-h-[30px] items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors sm:min-h-0 ${
                    isSelected
                      ? 'bg-[#1B2430] ring-1 ring-white/40'
                      : 'bg-[#131A22] hover:bg-[#1B2430]'
                  }`}
                  style={{ borderColor: accent, color: accent }}
                >
                  <span>P{ev.vertexIndex + 1}</span>
                  {shortText && <span>· {shortText}</span>}
                </button>
              );
            })}
          </div>

          {activeVertexEvent && (
            <div
              data-testid="duct-vertex-editor"
              className="space-y-1.5 border-t border-[#243040] pt-1.5"
            >
              <div className="flex items-center gap-1.5">
                <span className="font-mono-tabular text-[10px] font-bold text-[#F59E0B]">
                  P{activeVertexEvent.vertexIndex + 1}
                </span>
                <select
                  data-testid="duct-vertex-type-select"
                  value={activeVertexEvent.fittingType}
                  onChange={(e) =>
                    onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                      fittingType: e.target.value as DuctVertexFittingType,
                      detectedFromCad: false,
                    })
                  }
                  className="min-h-[34px] flex-1 rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-0"
                >
                  {VERTEX_TYPE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {t.ductVertexTypes[opt]}
                    </option>
                  ))}
                </select>
                {onBranchFromVertex && draftPoints.length >= 2 && (
                  <button
                    type="button"
                    data-testid="duct-branch-here-btn"
                    onClick={() => {
                      onBranchFromVertex(activeVertexEvent.vertexIndex);
                      setMobileSheetOpen(false);
                    }}
                    className="flex min-h-[34px] items-center gap-1 rounded border border-[#00E5FF]/50 bg-[#00E5FF]/15 px-2 py-0.5 text-[10px] font-semibold text-[#00E5FF] hover:bg-[#00E5FF]/25 whitespace-nowrap sm:min-h-0 sm:px-1.5"
                  >
                    <GitBranch className="h-3 w-3" aria-hidden="true" />
                    <span>{t.ductBranchHereBtn}</span>
                  </button>
                )}
                {onDeleteVertex && draftPoints.length > 2 && (
                  <button
                    type="button"
                    data-testid="duct-vertex-delete-btn"
                    title={t.vertexDeletePointBtn}
                    onClick={() => {
                      onDeleteVertex(activeVertexEvent.vertexIndex);
                      setSelectedVertexIdx(null);
                    }}
                    className="flex min-h-[34px] items-center gap-1 rounded border border-[#FB7185]/40 bg-[#FB7185]/10 px-2 py-0.5 text-[10px] font-semibold text-[#FB7185] hover:bg-[#FB7185]/20 whitespace-nowrap sm:min-h-0 sm:px-1.5"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>{t.vertexDeletePointBtn}</span>
                  </button>
                )}
              </div>

              {onNudgeVertex && (
                <div
                  data-testid="duct-vertex-nudge-pad"
                  className="flex items-center justify-between gap-1 rounded border border-[#243040] bg-[#131A22] px-1.5 py-1"
                  dir="ltr"
                >
                  <span className="text-[10px] font-medium text-[#94A3B8]">
                    {t.nudgeVertexTitle} P{activeVertexEvent.vertexIndex + 1}
                  </span>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      data-testid="duct-nudge-left"
                      onClick={() => onNudgeVertex(activeVertexEvent.vertexIndex, -nudgeStepPx, 0)}
                      className="flex min-h-[30px] min-w-[28px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="duct-nudge-up"
                      onClick={() => onNudgeVertex(activeVertexEvent.vertexIndex, 0, -nudgeStepPx)}
                      className="flex min-h-[30px] min-w-[28px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="duct-nudge-down"
                      onClick={() => onNudgeVertex(activeVertexEvent.vertexIndex, 0, nudgeStepPx)}
                      className="flex min-h-[30px] min-w-[28px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="duct-nudge-right"
                      onClick={() => onNudgeVertex(activeVertexEvent.vertexIndex, nudgeStepPx, 0)}
                      className="flex min-h-[30px] min-w-[28px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px]"
                    >
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="duct-nudge-step-toggle"
                      onClick={() => setNudgeStepPx((s) => (s === 1 ? 5 : 1))}
                      className="font-mono-tabular min-h-[30px] rounded px-1.5 text-[10px] font-bold text-[#F59E0B] hover:bg-[#1B2430] sm:min-h-[24px]"
                    >
                      {nudgeStepPx === 1 ? t.nudgeStepFine : t.nudgeStepCoarse}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                {(activeVertexEvent.fittingType === 'ELBOW_ARC' ||
                  activeVertexEvent.fittingType === 'ELBOW_90' ||
                  activeVertexEvent.fittingType === 'ELBOW_45' ||
                  activeVertexEvent.fittingType === 'OFFSET') && (
                  <input
                    type="number"
                    step={5}
                    data-testid="duct-vertex-angle-input"
                    value={activeVertexEvent.angleDeg ?? ''}
                    placeholder={t.ductAngleDegLabel}
                    onChange={(e) =>
                      onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                        angleDeg: e.target.value ? Number(e.target.value) : undefined,
                        detectedFromCad: false,
                      })
                    }
                    className="font-mono-tabular min-h-[34px] rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-0"
                  />
                )}

                {activeVertexEvent.fittingType === 'ELBOW_ARC' && (() => {
                  const effW = getEffectiveElbowWidthMm({
                    shape: draftMeta.shape,
                    widthMm: Number(draftMeta.widthMm) || undefined,
                    diameterMm: Number(draftMeta.diameterMm) || undefined,
                  });
                  const resolvedHeel =
                    activeVertexEvent.heelRadiusMm &&
                    (!effW ||
                      !activeVertexEvent.arcRadiusMm ||
                      activeVertexEvent.heelRadiusMm !== activeVertexEvent.arcRadiusMm)
                      ? activeVertexEvent.heelRadiusMm
                      : activeVertexEvent.arcRadiusMm && effW
                        ? centerlineToHeelRadiusMm(activeVertexEvent.arcRadiusMm, effW)
                        : activeVertexEvent.heelRadiusMm;
                  const displayedHeel = resolvedHeel;
                  const displayedArcLenMm =
                    activeVertexEvent.arcLengthMm ??
                    computeElbowArcLengthMm(
                      activeVertexEvent.arcRadiusMm,
                      activeVertexEvent.angleDeg
                    );
                  const displayedHeelArcLenMm =
                    (resolvedHeel === activeVertexEvent.heelRadiusMm
                      ? activeVertexEvent.heelArcLengthMm
                      : undefined) ??
                    computeElbowArcLengthMm(displayedHeel, activeVertexEvent.angleDeg);
                  return (
                    <>
                      <label className="block">
                        <span className="mb-0.5 block text-[9px] text-[#94A3B8]">
                          {t.ductRadiusMmLabel}
                        </span>
                        <input
                          type="number"
                          step={50}
                          data-testid="duct-vertex-radius-input"
                          value={activeVertexEvent.arcRadiusMm ?? ''}
                          placeholder={t.ductRadiusMmLabel}
                          onChange={(e) =>
                            onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                              arcRadiusMm: e.target.value ? Number(e.target.value) : undefined,
                              heelRadiusMm: undefined,
                              detectedFromCad: false,
                            })
                          }
                          className="font-mono-tabular min-h-[34px] w-full rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#34D399] sm:min-h-0"
                        />
                      </label>
                      <label className="col-span-2 block">
                        <span className="mb-0.5 block text-[9px] text-[#34D399]">
                          {t.ductHeelRadiusMmLabel}
                        </span>
                        <input
                          type="number"
                          step={50}
                          data-testid="duct-vertex-heel-radius-input"
                          value={displayedHeel ?? ''}
                          placeholder={t.ductHeelRadiusMmLabel}
                          onChange={(e) =>
                            onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                              heelRadiusMm: e.target.value ? Number(e.target.value) : undefined,
                              arcRadiusMm: undefined,
                              detectedFromCad: false,
                            })
                          }
                          className="font-mono-tabular min-h-[34px] w-full rounded border border-[#34D399]/40 bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#34D399] outline-none focus:border-[#34D399] sm:min-h-0"
                        />
                      </label>
                      {(displayedArcLenMm || displayedHeelArcLenMm) && (
                        <div
                          data-testid="duct-vertex-total-arc-readout"
                          className="col-span-2 flex flex-wrap items-center justify-between gap-1.5 rounded border border-[#34D399]/35 bg-[#34D399]/10 px-2 py-1 text-[10px]"
                        >
                          {displayedArcLenMm && (
                            <span className="font-mono-tabular font-semibold text-[#A7F3D0]">
                              {t.ductTotalArcLengthLabel}: {displayedArcLenMm} mm ({(displayedArcLenMm / 1000).toFixed(2)} m)
                            </span>
                          )}
                          {displayedHeelArcLenMm && (
                            <span className="font-mono-tabular text-[#34D399]">
                              {t.ductHeelArcLengthLabel}: {displayedHeelArcLenMm} mm
                            </span>
                          )}
                        </div>
                      )}
                    </>
                  );
                })()}

                {activeVertexEvent.fittingType === 'OFFSET' && (
                  <input
                    type="number"
                    step={50}
                    data-testid="duct-vertex-offset-input"
                    value={activeVertexEvent.offsetDepthMm ?? ''}
                    placeholder={t.ductOffsetDepthMmLabel}
                    onChange={(e) =>
                      onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                        offsetDepthMm: e.target.value ? Number(e.target.value) : undefined,
                        detectedFromCad: false,
                      })
                    }
                    className="font-mono-tabular min-h-[34px] rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#A78BFA] sm:min-h-0"
                  />
                )}

                {activeVertexEvent.fittingType === 'TEE_CONNECTION' && (
                  <input
                    type="text"
                    data-testid="duct-vertex-branch-input"
                    value={activeVertexEvent.connectionSize ?? ''}
                    placeholder={`${t.ductBranchSizeLabel} (300x200)`}
                    onChange={(e) =>
                      onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                        connectionSize: e.target.value,
                        detectedFromCad: false,
                      })
                    }
                    className="font-mono-tabular col-span-2 min-h-[34px] rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-0"
                  />
                )}

                {activeVertexEvent.fittingType === 'REDUCER' && (
                  <div className="col-span-2 space-y-1.5 rounded border border-[#38BDF8]/35 bg-[#38BDF8]/10 p-1.5">
                    <div className="text-[10px] font-semibold text-[#7DD3FC]">
                      {t.ductDownstreamSizeHint}
                    </div>
                    {isRoundOrFlex ? (
                      <input
                        type="number"
                        min={0}
                        step={25}
                        data-testid="duct-vertex-reducer-dia-input"
                        value={activeVertexEvent.endDiameterMm ?? ''}
                        placeholder={t.ductReducerEndDiaLabel}
                        onChange={(e) => {
                          const val = e.target.value ? Number(e.target.value) : undefined;
                          onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                            endDiameterMm: val,
                            connectionSize: val ? `Ø${val}` : undefined,
                            detectedFromCad: false,
                          });
                        }}
                        className="font-mono-tabular min-h-[34px] w-full rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0"
                      />
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="block">
                          <span className="mb-0.5 block text-[9px] text-[#7DD3FC]">
                            {t.ductReducerEndWidthLabel}
                          </span>
                          <input
                            type="number"
                            min={0}
                            step={50}
                            data-testid="duct-vertex-reducer-width-input"
                            value={activeVertexEvent.endWidthMm ?? ''}
                            placeholder={t.ductReducerEndWidthLabel}
                            onChange={(e) => {
                              const wVal = e.target.value ? Number(e.target.value) : undefined;
                              const hVal = activeVertexEvent.endHeightMm;
                              onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                                endWidthMm: wVal,
                                connectionSize: wVal
                                  ? `${wVal}×${hVal ?? (Number(draftMeta.heightMm) || wVal)}`
                                  : undefined,
                                detectedFromCad: false,
                              });
                            }}
                            className="font-mono-tabular min-h-[34px] w-full rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-0.5 block text-[9px] text-[#7DD3FC]">
                            {t.ductReducerEndHeightLabel}
                          </span>
                          <input
                            type="number"
                            min={0}
                            step={50}
                            data-testid="duct-vertex-reducer-height-input"
                            value={activeVertexEvent.endHeightMm ?? ''}
                            placeholder={t.ductReducerEndHeightLabel}
                            onChange={(e) => {
                              const hVal = e.target.value ? Number(e.target.value) : undefined;
                              const wVal = activeVertexEvent.endWidthMm;
                              onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                                endHeightMm: hVal,
                                connectionSize:
                                  wVal || hVal
                                    ? `${wVal ?? (Number(draftMeta.widthMm) || 300)}×${hVal ?? 300}`
                                    : undefined,
                                detectedFromCad: false,
                              });
                            }}
                            className="font-mono-tabular min-h-[34px] w-full rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0"
                          />
                        </label>
                      </div>
                    )}
                  </div>
                )}

                {/* Downstream Elevation Drop / Riser ΔEL (mm) */}
                <div className="col-span-2 space-y-1">
                  <label className="flex items-center justify-between gap-2">
                    <span className="text-[9px] text-[#38BDF8]">{t.ductVertexNextElLabel}</span>
                    <input
                      type="number"
                      step={100}
                      data-testid="duct-vertex-next-el-input"
                      value={activeVertexEvent.downstreamElevationMm ?? ''}
                      placeholder="2400"
                      onChange={(e) =>
                        onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                          downstreamElevationMm: e.target.value !== '' ? Number(e.target.value) : undefined,
                          detectedFromCad: false,
                        })
                      }
                      className="font-mono-tabular min-h-[32px] w-24 rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#38BDF8] outline-none focus:border-[#38BDF8] sm:min-h-0"
                    />
                  </label>
                  {(() => {
                    const baseEl = Number(draftMeta.elevationMm);
                    const nextEl = activeVertexEvent.downstreamElevationMm;
                    if (
                      draftMeta.elevationMm.trim() !== '' &&
                      Number.isFinite(baseEl) &&
                      nextEl !== undefined &&
                      Number.isFinite(nextEl)
                    ) {
                      const deltaMm = Math.abs(Math.round(nextEl - baseEl));
                      if (deltaMm >= 50) {
                        return (
                          <div
                            data-testid="duct-vertex-riser-readout"
                            className="font-mono-tabular rounded border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-2 py-0.5 text-[10px] font-semibold text-[#7DD3FC]"
                          >
                            {t.ductRiserReadout((deltaMm / 1000).toFixed(2), 2)}
                          </div>
                        );
                      }
                    }
                    return null;
                  })()}
                </div>
              </div>

              <input
                type="text"
                data-testid="duct-vertex-note-input"
                value={activeVertexEvent.note ?? ''}
                placeholder={t.ductVertexNotePlaceholder}
                onChange={(e) =>
                  onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                    note: e.target.value,
                    detectedFromCad: false,
                  })
                }
                className="min-h-[34px] w-full rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0"
              />
            </div>
          )}
        </div>
      )}

      {/* General Duct Run Notes */}
      <input
        type="text"
        data-testid="smart-duct-notes-input"
        value={draftMeta.notes}
        placeholder={t.ductNotesPlaceholder}
        onChange={(e) => onChangeDraftMeta({ notes: e.target.value })}
        className="min-h-[36px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#F59E0B] sm:min-h-0"
      />

      {aiReadError && (
        <p data-testid="duct-ai-read-error" className="text-[11px] text-[#FB7185]">
          {aiReadError}
        </p>
      )}
      {aiReadSummary && !aiReadError && (
        <p data-testid="duct-ai-read-summary" className="text-[11px] text-[#34D399]">
          {aiReadSummary}
        </p>
      )}

      {/* Action Footer */}
      <div className="flex items-center gap-1.5 pt-0.5">
        {!isEditingExisting && draftPoints.length > 0 && (
          <>
            <button
              type="button"
              onClick={onUndoLastPoint}
              title={t.quickUndoBtn}
              className="flex min-h-[40px] items-center gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 text-[11px] font-medium text-[#CBD5E1] hover:border-[#00E5FF] hover:text-[#00E5FF] sm:h-8 sm:min-h-0 sm:px-2"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClearDraft}
              title={t.cancelDrawing}
              className="flex min-h-[40px] items-center gap-1 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-2.5 text-[11px] font-medium text-[#FB7185] hover:bg-[#FB7185]/20 sm:h-8 sm:min-h-0 sm:px-2"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </>
        )}

        {!isEditingExisting && draftPoints.length >= 2 && onReducerContinueNewSize && (
          <button
            type="button"
            data-testid="smart-duct-reducer-continue-btn"
            onClick={() => {
              onReducerContinueNewSize();
            }}
            className="flex min-h-[42px] items-center justify-center gap-1 rounded-lg border border-[#38BDF8]/65 bg-[#38BDF8]/15 px-2.5 text-[11px] font-bold text-[#7DD3FC] transition-colors hover:bg-[#38BDF8]/25 whitespace-nowrap sm:h-8 sm:min-h-0 sm:px-2"
          >
            <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.ductReducerNextSizeBtn}</span>
          </button>
        )}

        <button
          type="button"
          data-testid="smart-duct-finish-btn"
          disabled={draftPoints.length < 2}
          onClick={() => {
            onFinishRun();
            setMobileSheetOpen(false);
          }}
          className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#F59E0B] px-3 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] disabled:opacity-40 sm:h-8 sm:min-h-0"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{isEditingExisting ? t.ductUpdateRunBtn : t.finishDuctRun}</span>
        </button>
      </div>
    </div>
  );

  // Mobile Phone Ergonomic Layout: Single-Row Top Strip (44px) + On-Demand Bottom Sheet
  if (isMobileViewport) {
    const nextMobileSnap: DuctSnapMode =
      ductSnapMode === 'STRAIGHT' ? 'FREE' : ductSnapMode === 'FREE' ? 'CAD' : 'STRAIGHT';
    const mobileSnapText =
      ductSnapMode === 'FREE'
        ? t.ductSnapFreeShort
        : ductSnapMode === 'CAD'
          ? t.ductSnapCadShort
          : t.ductSnapStraightShort;
    const mobileSnapCls =
      ductSnapMode === 'FREE'
        ? 'border-[#22D3EE]/65 bg-[#22D3EE]/15 text-[#22D3EE]'
        : ductSnapMode === 'CAD'
          ? 'border-[#34D399]/65 bg-[#34D399]/15 text-[#34D399]'
          : 'border-[#F59E0B]/55 bg-[#F59E0B]/12 text-[#F59E0B]';

    return (
      <>
        <section
          data-testid="smart-duct-run-hud"
          aria-label={t.toolDuct}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute top-1.5 inset-x-1.5 z-25 flex h-11 items-center justify-between gap-1 rounded-xl border border-[#F59E0B]/55 bg-[#131A22]/96 px-1.5 text-xs shadow-xl backdrop-blur-md"
        >
          <div className="flex shrink-0 items-center gap-1">
            <Wind className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]" aria-hidden="true" />
            <span
              data-testid="smart-duct-live-length"
              className="font-mono-tabular text-[11px] font-bold text-[#F59E0B] whitespace-nowrap"
            >
              {activeSegmentLengthText
                ? activeSegmentLengthText
                : draftPoints.length >= 2
                  ? lengthText
                  : `P${draftPoints.length}`}
            </span>
          </div>

          <div
            data-testid="duct-placement-mode-bar"
            className="no-scrollbar flex min-w-0 flex-1 items-center justify-center gap-0.5 overflow-x-auto rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]"
          >
            {(
              [
                { id: 'STRAIGHT', label: t.ductPlaceStraight, activeCls: 'bg-[#F59E0B] text-[#0B0F14]' },
                {
                  id: 'ELBOW_ARC',
                  label: pendingArcApex ? `${t.ductPlaceArcShort} 2/3` : t.ductPlaceArcShort,
                  activeCls: 'bg-[#34D399] text-[#0B0F14]',
                },
                { id: 'REDUCER', label: t.ductPlaceReducerShort, activeCls: 'bg-[#38BDF8] text-[#0B0F14]' },
                { id: 'OFFSET', label: t.ductPlaceOffset, activeCls: 'bg-[#A78BFA] text-[#0B0F14]' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`duct-place-${m.id.toLowerCase()}`}
                aria-pressed={placementMode === m.id}
                onClick={() => onChangePlacementMode(m.id)}
                className={`min-h-[32px] shrink-0 rounded-md px-1.5 font-semibold transition-colors whitespace-nowrap ${
                  placementMode === m.id
                    ? m.activeCls
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {onChangeDuctSnapMode && (
              <button
                type="button"
                data-testid="smart-duct-mobile-snap-btn"
                onClick={() => onChangeDuctSnapMode(nextMobileSnap)}
                title={t.ductSnapModeLabel}
                className={`min-h-[34px] rounded-lg border px-1.5 text-[10px] font-bold transition-colors whitespace-nowrap ${mobileSnapCls}`}
              >
                {mobileSnapText}
              </button>
            )}

            <button
              type="button"
              data-testid="smart-duct-mobile-expand-btn"
              aria-expanded={mobileSheetOpen}
              onClick={() => setMobileSheetOpen((v) => !v)}
              className={`font-mono-tabular flex min-h-[34px] items-center gap-1 rounded-lg border px-2 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                mobileSheetOpen
                  ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#F1F5F9]'
              }`}
            >
              <SlidersHorizontal className="h-3 w-3 text-[#F59E0B]" aria-hidden="true" />
              <span>{compactSizeSummary}</span>
            </button>

            {!isEditingExisting && draftPoints.length >= 2 && onReducerContinueNewSize && (
              <button
                type="button"
                data-testid="smart-duct-mobile-reducer-btn"
                aria-label={t.ductReducerNextSizeBtn}
                title={t.ductReducerNextSizeBtn}
                onClick={() => onReducerContinueNewSize()}
                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-[#38BDF8]/65 bg-[#38BDF8]/18 text-[#7DD3FC] hover:bg-[#38BDF8]/30"
              >
                <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}

            {draftPoints.length >= 2 ? (
              <button
                type="button"
                data-testid="smart-duct-mobile-finish-btn"
                aria-label={isEditingExisting ? t.ductUpdateRunBtn : t.finishDuctRun}
                onClick={onFinishRun}
                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg bg-[#F59E0B] text-[#0B0F14] hover:bg-[#FBBF24]"
              >
                <Check className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
              </button>
            ) : isEditingExisting && onCloseEditor ? (
              <button
                type="button"
                aria-label={t.cancel}
                onClick={onCloseEditor}
                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-[#243040] bg-[#0B0F14] text-[#94A3B8]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </section>

        {mobileSheetOpen && (
          <>
            <div
              className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px]"
              onClick={() => setMobileSheetOpen(false)}
              aria-hidden="true"
            />
            <section
              data-testid="smart-duct-mobile-sheet"
              aria-label={t.toolDuct}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="fixed inset-x-0 bottom-0 z-50 max-h-[68dvh] overflow-y-auto rounded-t-2xl border-t border-[#F59E0B]/50 bg-[#131A22] px-1.5 pt-2 pb-safe text-xs shadow-2xl"
            >
              <div className="mb-1.5 flex justify-center" aria-hidden="true">
                <div className="h-1 w-10 rounded-full bg-[#334155]" />
              </div>
              <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-[#243040] bg-[#131A22] px-2.5 pb-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Wind className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
                  <span className="max-w-[140px] truncate font-semibold text-[#F1F5F9]">
                    {draftMeta.mainLineName?.trim() || t.toolDuct}
                  </span>
                  <span className="font-mono-tabular text-[11px] font-bold text-[#F59E0B]">
                    {draftPoints.length >= 2 ? lengthText : `P${draftPoints.length}`}
                  </span>
                  {giAreaSqM > 0 && (
                    <span dir="ltr" className="font-mono-tabular text-[10px] font-semibold text-[#38BDF8]">
                      {giAreaSqM.toFixed(1)} m²
                      {gaugeLabel !== '—' ? ` · ${gaugeLabel}` : ''}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  aria-label={t.cancel}
                  onClick={() => setMobileSheetOpen(false)}
                  className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {renderDuctFormBody()}
            </section>
          </>
        )}
      </>
    );
  }

  // Desktop Floating Side HUD
  return (
    <section
      data-testid="smart-duct-run-hud"
      aria-label={t.toolDuct}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-14 start-3 z-25 max-h-[calc(100dvh-13.5rem)] w-[376px] overflow-y-auto rounded-xl border border-[#F59E0B]/55 bg-[#131A22]/96 text-xs shadow-2xl backdrop-blur-sm"
    >
      {/* Header Row: Title + Live Length + GI m² + Quick Finish (when collapsed) + Collapse */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[#243040] bg-[#131A22] px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Wind className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
          <span className="max-w-[160px] truncate font-semibold text-[#F1F5F9]">
            {draftMeta.mainLineName?.trim() || t.toolDuct}
          </span>
          <span
            data-testid="smart-duct-live-length"
            className="font-mono-tabular whitespace-nowrap rounded bg-[#F59E0B]/15 px-1.5 py-0.5 text-[11px] font-bold text-[#F59E0B]"
          >
            {draftPoints.length >= 2 ? lengthText : `P${draftPoints.length}`}
          </span>
          {activeSegmentLengthText && (
            <span
              dir="ltr"
              data-testid="smart-duct-span-length"
              className="font-mono-tabular whitespace-nowrap rounded bg-[#38BDF8]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#7DD3FC]"
            >
              S{Math.max(1, draftPoints.length)}: {activeSegmentLengthText}
            </span>
          )}
          {giAreaSqM > 0 && (
            <span
              dir="ltr"
              data-testid="smart-duct-live-area"
              className="font-mono-tabular whitespace-nowrap rounded bg-[#38BDF8]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#38BDF8]"
            >
              {giAreaSqM.toFixed(1)} m²
              {gaugeLabel !== '—' ? ` · ${gaugeLabel}` : ''}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {collapsed && draftPoints.length >= 2 && (
            <button
              type="button"
              onClick={onFinishRun}
              className="flex min-h-[28px] items-center gap-1 rounded-lg bg-[#F59E0B] px-2.5 text-[11px] font-bold text-[#0B0F14] hover:bg-[#FBBF24] whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isEditingExisting ? t.ductUpdateRunBtn : t.finishDuctRun}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? 'Expand' : 'Collapse'}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
          >
            {collapsed ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
          </button>

          {isEditingExisting && onCloseEditor && (
            <button
              type="button"
              onClick={onCloseEditor}
              aria-label={t.cancel}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {!collapsed && renderDuctFormBody()}
    </section>
  );
};
