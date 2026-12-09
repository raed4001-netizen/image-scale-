import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
  Layers,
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
  CadLayerInfo,
  DuctEccentricSide,
  DuctElbowRadiusRef,
  DuctElevationRef,
  DuctLineInfoSnapshot,
  DuctOffsetDirection,
  DuctPlacementMode,
  DuctReducerAlignment,
  DuctSectionSizingSegment,
  DuctSegmentCurve,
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
import { cfmToLps, computeDuctAirflowMetrics, lpsToCfm } from '../utils/hvacSectionSizingEngine';
import {
  ActiveDuctZoneState,
  computeElevationTriad,
  formatMmForUnit,
  getDuctSectionVerticalHeightMm,
  hasZoneSizeChanged,
  parseDisplayDimToMm,
} from '../utils/ductSnapAndReducer';
import {
  formatDuctSizeTupleForUnit,
  formatPickedElbowSummaryLabel,
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from '../utils/hvacFittingAutoNameInfo';
import type { PickedArcElbowResolution } from '../utils/ductArcPickEngine';
import type { DuctPickedArcRole } from '../types/scalemeter';
import { DuctLineCounterSummary } from '../utils/ductOrderGroups';
import {
  pickAutoDuctTargetLayerIndices,
  toggleDuctTargetLayerIndex,
} from '../utils/ductLayerFilter';
import {
  computeSegmentEndpointIndices,
  normalizeSelectedVertexIndices,
  toggleMultiVertexSelection,
} from '../utils/geometry';
import { useAndroidBackHandler } from '../hooks/useAndroidBackButton';

export interface SmartDuctDraftMetaState {
  mainLineName: string;
  optionGroup?: string;
  system: HvacSystemCategory;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm: string;
  heightMm: string;
  diameterMm: string;
  elevationMm: string;
  elevationRef?: DuctElevationRef;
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
  reducerAlignment?: DuctReducerAlignment;
  hasExplicitAlignment?: boolean;
  eccentricSide?: DuctEccentricSide;
}

interface SmartDuctRunHudProps {
  language: AppLanguage;
  drawMode: 'P2P' | 'AUTO';
  onChangeDrawMode: (mode: 'P2P' | 'AUTO') => void;
  ductSnapMode?: DuctSnapMode;
  onChangeDuctSnapMode?: (mode: DuctSnapMode) => void;
  dimUnit?: 'mm' | 'cm';
  onChangeDimUnit?: (unit: 'mm' | 'cm') => void;
  placementMode: DuctPlacementMode;
  onChangePlacementMode: (mode: DuctPlacementMode) => void;
  pendingArcApex?: NormalizedPoint | null;
  reducerEndMeta?: ReducerEndMetaState;
  onChangeReducerEndMeta?: (patch: Partial<ReducerEndMetaState>) => void;
  onReducerContinueNewSize?: () => void;
  focusSizeInputSignal?: number;
  focusedVertexIndex?: number | null;
  selectedVertexIndices?: number[];
  onSelectVertex?: (vertexIndex: number | null) => void;
  onSelectVertexIndices?: (indices: number[]) => void;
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
  hoveredElbowKind?: 'ARC' | 'MITER' | null;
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
  onNudgeSelectedVertices?: (indices: number[], dxPx: number, dyPx: number) => void;
  shapeManuallyLocked?: boolean;
  onToggleShapeLock?: () => void;
  onTraceLineWithBranches?: () => void;
  onAttachNearbySymbols?: () => void;
  nearbySymbolsCount?: number;
  segments?: DuctSegmentSpec[];
  segmentCurves?: DuctSegmentCurve[];
  resolvedSections?: DuctSectionSizingSegment[];
  focusedSegmentIndex?: number | null;
  onSelectSegment?: (segIdx: number | null) => void;
  onUpdateSegmentSpec?: (segIdx: number, patch: Partial<DuctSegmentSpec> | null) => void;
  onChangeSegmentKind?: (segIdx: number, kind: 'STRAIGHT' | 'REDUCER' | 'OFFSET') => void;
  onAiReadSegment?: (segIdx: number) => void;
  aiReadingSegmentIndex?: number | null;
  onCadFillSegment?: (segIdx: number) => void;
  activeZone?: ActiveDuctZoneState;
  onChangeActiveZone?: (patch: Partial<ActiveDuctZoneState>) => void;
  autoReducerOnZoneChange?: boolean;
  onToggleAutoReducerOnZoneChange?: () => void;
  activeSegmentLengthText?: string | null;
  isPickingLeader?: boolean;
  isAiReadingLeader?: boolean;
  onTogglePickLeader?: () => void;
  onApplyLineInfo?: (info: DuctLineInfoSnapshot) => void;
  detectedFlowUnitSignal?: { unit: 'CFM' | 'LS'; lps?: number; seq: number } | null;
  focusSegmentScrollSignal?: number;
  lineCounter?: DuctLineCounterSummary;
  existingOptionGroups?: string[];
  dwgLayers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  ductTargetLayerIndices?: number[] | null;
  onChangeDuctTargetLayers?: (indices: number[] | null) => void;
  isPickingDuctLayer?: boolean;
  onStartPickDuctLayer?: () => void;
  onAutoDetectDuctLayers?: () => void;
  pickedArcElbow?: PickedArcElbowResolution | null;
  onSelectPickedArcRole?: (role: DuctPickedArcRole) => void;
  onApplyPickedArcElbow?: () => void;
  onClearPickedArcElbow?: () => void;
  elbowSubMode?: 'AUTO' | 'THREE_PT';
  onChangeElbowSubMode?: (mode: 'AUTO' | 'THREE_PT') => void;
  tracedLineMode?: 'OUTER_EDGE' | 'CENTERLINE';
  onChangeTracedLineMode?: (mode: 'OUTER_EDGE' | 'CENTERLINE') => void;
  tracedSideSourceLabel?: string | null;
  onFlipTracedSide?: () => void;
  isConvertingFromMeasurement?: boolean;
}

const VERTEX_TYPE_OPTIONS: DuctVertexFittingType[] = [
  'ELBOW_ARC',
  'ELBOW_90',
  'ELBOW_60',
  'ELBOW_45',
  'ELBOW_30',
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
    case 'ELBOW_60':
    case 'ELBOW_45':
    case 'ELBOW_30':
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

interface DimNumberInputProps {
  valueMm?: number | string;
  dimUnit: 'mm' | 'cm';
  onChangeMm: (mmStr: string, mmNum?: number) => void;
  placeholderMm?: string;
  allowNegative?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  testId?: string;
  className?: string;
}

export const DimNumberInput: React.FC<DimNumberInputProps> = ({
  valueMm,
  dimUnit,
  onChangeMm,
  placeholderMm,
  allowNegative = false,
  inputRef,
  testId,
  className = '',
}) => {
  const [focused, setFocused] = useState(false);
  const formattedCanonical = formatMmForUnit(valueMm, dimUnit);
  const [rawText, setRawText] = useState(formattedCanonical);

  useEffect(() => {
    if (!focused) {
      setRawText(formatMmForUnit(valueMm, dimUnit));
    }
  }, [valueMm, dimUnit, focused]);

  const formattedPlaceholder = placeholderMm
    ? formatMmForUnit(placeholderMm, dimUnit)
    : '';

  return (
    <input
      ref={inputRef}
      type="text"
      inputMode="decimal"
      data-testid={testId}
      value={focused ? rawText : formattedCanonical}
      placeholder={formattedPlaceholder}
      onFocus={() => {
        setFocused(true);
        setRawText(formatMmForUnit(valueMm, dimUnit));
      }}
      onBlur={() => {
        setFocused(false);
        setRawText(formatMmForUnit(valueMm, dimUnit));
      }}
      onChange={(e) => {
        const nextRaw = e.target.value;
        setRawText(nextRaw);
        if (nextRaw.trim() === '') {
          onChangeMm('', undefined);
          return;
        }
        const parsed = parseDisplayDimToMm(nextRaw, dimUnit, allowNegative);
        if (parsed !== undefined) {
          onChangeMm(String(parsed), parsed);
        }
      }}
      className={className}
    />
  );
};

export const SmartDuctRunHud: React.FC<SmartDuctRunHudProps> = React.memo(({
  language,
  drawMode,
  onChangeDrawMode,
  ductSnapMode = 'STRAIGHT',
  onChangeDuctSnapMode,
  dimUnit = 'mm',
  onChangeDimUnit,
  placementMode,
  onChangePlacementMode,
  pendingArcApex,
  reducerEndMeta,
  onChangeReducerEndMeta,
  onReducerContinueNewSize,
  focusSizeInputSignal = 0,
  focusedVertexIndex,
  selectedVertexIndices,
  onSelectVertex,
  onSelectVertexIndices,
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
  hoveredElbowKind = null,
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
  onNudgeSelectedVertices,
  shapeManuallyLocked = false,
  onToggleShapeLock,
  onTraceLineWithBranches,
  onAttachNearbySymbols,
  nearbySymbolsCount = 0,
  segments = [],
  segmentCurves = [],
  resolvedSections = [],
  focusedSegmentIndex,
  onSelectSegment,
  onUpdateSegmentSpec,
  onChangeSegmentKind,
  onAiReadSegment,
  aiReadingSegmentIndex = null,
  onCadFillSegment,
  activeZone,
  onChangeActiveZone,
  autoReducerOnZoneChange = true,
  onToggleAutoReducerOnZoneChange,
  activeSegmentLengthText = null,
  isPickingLeader = false,
  isAiReadingLeader = false,
  onTogglePickLeader,
  onApplyLineInfo,
  detectedFlowUnitSignal = null,
  focusSegmentScrollSignal = 0,
  lineCounter,
  existingOptionGroups = [],
  dwgLayers = [],
  hiddenLayerIndices,
  ductTargetLayerIndices = null,
  onChangeDuctTargetLayers,
  isPickingDuctLayer = false,
  onStartPickDuctLayer,
  onAutoDetectDuctLayers,
  pickedArcElbow = null,
  onSelectPickedArcRole,
  onApplyPickedArcElbow,
  onClearPickedArcElbow,
  elbowSubMode = 'AUTO',
  onChangeElbowSubMode,
  tracedLineMode,
  onChangeTracedLineMode,
  tracedSideSourceLabel,
  onFlipTracedSide,
  isConvertingFromMeasurement = false,
}) => {
  const t = TRANSLATIONS[language];
  const [collapsed, setCollapsed] = useState(false);
  const [isDuctInfoCollapsed, setIsDuctInfoCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('scalemeter:duct-info-collapsed') !== 'false';
    } catch {
      return true;
    }
  });

  const handleToggleDuctInfoCollapsed = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    setIsDuctInfoCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('scalemeter:duct-info-collapsed', String(next));
      } catch {}
      return next;
    });
  };

  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [showTargetLayerPicker, setShowTargetLayerPicker] = useState(false);
  const [showMoreControls, setShowMoreControls] = useState<boolean>(() => !isMobileViewport);
  const [nudgeStepPx, setNudgeStepPx] = useState<1 | 5>(1);
  const [flowUnit, setFlowUnit] = useState<'CFM' | 'LS'>('CFM');
  const [lpsInputStr, setLpsInputStr] = useState<string>('');
  const lpsInputFocusedRef = useRef(false);
  const lastExactLpsRef = useRef<{ lps: number; cfm: number } | null>(null);
  const [localSelectedVertexIdx, setLocalSelectedVertexIdx] = useState<number | null>(null);
  const [localSelectedSegIdx, setLocalSelectedSegIdx] = useState<number | null>(null);
  const [segmentModeByIndex, setSegmentModeByIndex] = useState<Record<number, 'NORMAL' | 'AI'>>({});
  const [dismissedReducerQuickKey, setDismissedReducerQuickKey] = useState<string | null>(null);
  const widthInputRef = useRef<HTMLInputElement | null>(null);
  const diameterInputRef = useRef<HTMLInputElement | null>(null);
  const segmentRowRefs = useRef<Record<number, HTMLDivElement | null>>({});

  const visibleDwgLayers = useMemo(
    () =>
      hiddenLayerIndices
        ? dwgLayers.filter((l) => !hiddenLayerIndices.has(l.index))
        : dwgLayers,
    [dwgLayers, hiddenLayerIndices]
  );
  const autoDuctLayerIndices = useMemo(
    () => pickAutoDuctTargetLayerIndices(dwgLayers, hiddenLayerIndices ?? new Set()),
    [dwgLayers, hiddenLayerIndices]
  );
  const activeTargetLayerSet = useMemo(
    () =>
      ductTargetLayerIndices && ductTargetLayerIndices.length > 0
        ? new Set(ductTargetLayerIndices)
        : null,
    [ductTargetLayerIndices]
  );

  useEffect(() => {
    if (!detectedFlowUnitSignal || detectedFlowUnitSignal.seq <= 0) return;
    setFlowUnit(detectedFlowUnitSignal.unit);
    if (detectedFlowUnitSignal.unit === 'LS' && detectedFlowUnitSignal.lps !== undefined) {
      const cfmNum = Number(draftMeta.cfm);
      lastExactLpsRef.current = {
        lps: detectedFlowUnitSignal.lps,
        cfm: Number.isFinite(cfmNum) && cfmNum > 0 ? Math.round(cfmNum) : lpsToCfm(detectedFlowUnitSignal.lps),
      };
      setLpsInputStr(String(detectedFlowUnitSignal.lps));
    }
  }, [detectedFlowUnitSignal]);

  useEffect(() => {
    if (lpsInputFocusedRef.current) return;
    const cfmNum = Number(draftMeta.cfm);
    if (draftMeta.cfm.trim() !== '' && Number.isFinite(cfmNum) && cfmNum > 0) {
      if (lastExactLpsRef.current && Math.round(cfmNum) === lastExactLpsRef.current.cfm) {
        setLpsInputStr(String(lastExactLpsRef.current.lps));
      } else {
        setLpsInputStr(String(cfmToLps(cfmNum)));
      }
    } else {
      lastExactLpsRef.current = null;
      setLpsInputStr('');
    }
  }, [draftMeta.cfm]);
  const selectedVertexIdx =
    focusedVertexIndex !== undefined ? focusedVertexIndex : localSelectedVertexIdx;
  const resolvedSelectedVertexIndices = useMemo(
    () =>
      normalizeSelectedVertexIndices(
        selectedVertexIndices,
        selectedVertexIdx,
        draftPoints.length
      ),
    [selectedVertexIndices, selectedVertexIdx, draftPoints.length]
  );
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

  useAndroidBackHandler(
    Boolean(isMobileViewport && mobileSheetOpen),
    () => setMobileSheetOpen(false),
    35
  );

  useEffect(() => {
    if (openSheetSignal > 0 && isMobileViewport) {
      setMobileSheetOpen(true);
    }
  }, [openSheetSignal, isMobileViewport]);

  useEffect(() => {
    if (!focusSegmentScrollSignal || focusSegmentScrollSignal <= 0) return;
    if (selectedSegmentIdx === null || selectedSegmentIdx === undefined) return;
    setShowMoreControls(true);
    if (!isMobileViewport) {
      setCollapsed(false);
    }
    const timer = window.setTimeout(() => {
      segmentRowRefs.current[selectedSegmentIdx]?.scrollIntoView({
        behavior: 'smooth',
        block: 'nearest',
      });
    }, 30);
    return () => window.clearTimeout(timer);
  }, [focusSegmentScrollSignal, selectedSegmentIdx, isMobileViewport]);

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

  const numericDraftBaseMeta = useMemo(
    () => ({
      shape: draftMeta.shape,
      widthMm: Number(draftMeta.widthMm) || undefined,
      heightMm: Number(draftMeta.heightMm) || undefined,
      diameterMm: Number(draftMeta.diameterMm) || undefined,
      elbowRadiusMode: draftMeta.elbowRadiusMode,
      defaultElbowRadiusMm: Number(draftMeta.defaultElbowRadiusMm) || undefined,
    }),
    [
      draftMeta.shape,
      draftMeta.widthMm,
      draftMeta.heightMm,
      draftMeta.diameterMm,
      draftMeta.elbowRadiusMode,
      draftMeta.defaultElbowRadiusMm,
    ]
  );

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

  const renderDuctFormBody = () => {
    const missingConvertWidth =
      isConvertingFromMeasurement &&
      tracedLineMode === 'OUTER_EDGE' &&
      !(Number(draftMeta.widthMm) > 0 || Number(draftMeta.diameterMm) > 0);
    return (
    <div className="space-y-2 p-2.5 sm:p-2.5">
      {/* Measurement -> Duct Traced Line Offset Mode Bar */}
      {(onChangeTracedLineMode || onFlipTracedSide) && tracedLineMode && (
        <div
          data-testid="smart-duct-traced-line-bar"
          className="space-y-1.5 rounded-lg border border-[#00E5FF]/40 bg-[#0B0F14]/95 px-2.5 py-2 text-[10.5px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="font-semibold text-[#00E5FF] whitespace-nowrap">
              {t.ductTracedLineModeLabel}
            </span>
            {tracedLineMode === 'OUTER_EDGE' && (
              <div className="flex items-center gap-1.5">
                {tracedSideSourceLabel && (
                  <span
                    data-testid="smart-duct-traced-side-badge"
                    className="rounded border border-[#34D399]/40 bg-[#34D399]/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#34D399] whitespace-nowrap"
                  >
                    {tracedSideSourceLabel}
                  </span>
                )}
                {onFlipTracedSide && (
                  <button
                    type="button"
                    data-testid="smart-duct-flip-edge-side-btn"
                    onClick={onFlipTracedSide}
                    className="flex min-h-[28px] items-center gap-1 rounded border border-[#00E5FF]/60 bg-[#00E5FF]/15 px-2 py-0.5 text-[10px] font-bold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/28 whitespace-nowrap"
                  >
                    <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
                    <span>{t.ductFlipSideBtn}</span>
                  </button>
                )}
              </div>
            )}
          </div>
          {onChangeTracedLineMode && (
            <div className="grid grid-cols-2 gap-1 rounded-md border border-[#243040] bg-[#131A22] p-0.5">
              <button
                type="button"
                data-testid="smart-duct-traced-outer-btn"
                aria-pressed={tracedLineMode === 'OUTER_EDGE'}
                onClick={() => onChangeTracedLineMode('OUTER_EDGE')}
                className={`min-h-[32px] rounded px-2 py-0.5 text-[10.5px] font-semibold transition-colors whitespace-nowrap sm:min-h-[26px] ${
                  tracedLineMode === 'OUTER_EDGE'
                    ? 'bg-[#00E5FF] text-[#0B0F14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {t.ductTracedLineOuterBtn}
              </button>
              <button
                type="button"
                data-testid="smart-duct-traced-center-btn"
                aria-pressed={tracedLineMode === 'CENTERLINE'}
                onClick={() => onChangeTracedLineMode('CENTERLINE')}
                className={`min-h-[32px] rounded px-2 py-0.5 text-[10.5px] font-semibold transition-colors whitespace-nowrap sm:min-h-[26px] ${
                  tracedLineMode === 'CENTERLINE'
                    ? 'bg-[#F59E0B] text-[#0B0F14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {t.ductTracedLineCenterBtn}
              </button>
            </div>
          )}
          {missingConvertWidth && (
            <div
              data-testid="smart-duct-need-width-hint"
              className="text-[10px] font-medium text-[#F59E0B]"
            >
              {t.ductNeedWidthOuterNotice}
            </div>
          )}
        </div>
      )}

      {/* Instant Duct Line Info Card */}
      {ductLineInfo && (() => {
        const triggerApplyLineInfo = () => {
          if (!onApplyLineInfo) return;
          if (
            ductLineInfo.matchedCfmTag &&
            /\b(?:L\s*[\/.\\]\s*S(?:EC)?|LPS|LS|M[³3]\s*\/\s*S|CMS)\b/i.test(
              ductLineInfo.matchedCfmTag
            )
          ) {
            setFlowUnit('LS');
            if (ductLineInfo.lps !== undefined) {
              setLpsInputStr(String(ductLineInfo.lps));
            }
          } else if (ductLineInfo.cfm) {
            setFlowUnit('CFM');
          }
          onApplyLineInfo(ductLineInfo);
        };
        if (isDuctInfoCollapsed) {
          return (
            <div
              data-testid="duct-line-info-card"
              className="group rounded-lg border border-[#38BDF8]/40 bg-[#0B0F14]/95 px-2.5 py-1.5 text-[11px] transition-colors hover:border-[#38BDF8]"
            >
              <div className="flex items-center justify-between gap-1.5">
                <div
                  onClick={onApplyLineInfo ? triggerApplyLineInfo : undefined}
                  role={onApplyLineInfo ? 'button' : undefined}
                  tabIndex={onApplyLineInfo ? 0 : undefined}
                  className="flex min-w-0 flex-1 items-center gap-1.5 cursor-pointer"
                  title={onApplyLineInfo ? t.ductLineApplyBtn : undefined}
                >
                  <Info className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" aria-hidden="true" />
                  <span className="font-bold text-[#F1F5F9] truncate">{ductLineInfo.sizeLabel}</span>
                  <span className="font-mono-tabular shrink-0 text-[10px] font-semibold text-[#F59E0B]">
                    · {t.ductSystems[ductLineInfo.system]}
                  </span>
                  {ductLineInfo.corridorLengthDisplayText && (
                    <span className="font-mono-tabular shrink-0 text-[10px] text-[#38BDF8] hidden xs:inline">
                      · {ductLineInfo.corridorLengthDisplayText}
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {ductLineInfo.layerIndex !== undefined && onChangeDuctTargetLayers && (
                    <button
                      type="button"
                      data-testid="duct-line-info-lock-layer"
                      onClick={(e) => {
                        e.stopPropagation();
                        onChangeDuctTargetLayers([ductLineInfo.layerIndex!]);
                      }}
                      title={t.ductTargetThisLayerBtn}
                      className="flex items-center gap-1 rounded border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-1.5 py-0.5 text-[9.5px] font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20"
                    >
                      <Layers className="h-2.5 w-2.5" />
                      <span className="max-w-[70px] truncate">{ductLineInfo.layerName ?? `L${ductLineInfo.layerIndex}`}</span>
                    </button>
                  )}

                  {onApplyLineInfo && (
                    <button
                      type="button"
                      data-testid="duct-line-info-apply-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        triggerApplyLineInfo();
                      }}
                      className="inline-flex items-center gap-0.5 rounded border border-[#38BDF8]/65 bg-[#38BDF8]/20 px-2 py-0.5 text-[10px] font-bold text-[#7DD3FC] hover:bg-[#38BDF8]/35 whitespace-nowrap"
                    >
                      <Check className="h-2.5 w-2.5" aria-hidden="true" />
                      <span>{t.ductLineApplyBtn}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    data-testid="duct-line-info-collapse-toggle"
                    aria-label={t.ductLineInfoExpandBtn}
                    title={t.ductLineInfoExpandBtn}
                    onClick={handleToggleDuctInfoCollapsed}
                    className="flex h-6 w-6 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        }

        return (
          <div
            data-testid="duct-line-info-card"
            onClick={onApplyLineInfo ? triggerApplyLineInfo : undefined}
            role={onApplyLineInfo ? 'button' : undefined}
            tabIndex={onApplyLineInfo ? 0 : undefined}
            onKeyDown={
              onApplyLineInfo
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      triggerApplyLineInfo();
                    }
                  }
                : undefined
            }
            className={`space-y-1.5 rounded-lg border border-[#38BDF8]/40 bg-[#0B0F14]/95 p-2 text-[11px] transition-colors ${
              onApplyLineInfo ? 'cursor-pointer hover:border-[#38BDF8] hover:bg-[#0F1722]' : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 border-b border-[#243040] pb-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <Info className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" aria-hidden="true" />
                <span className="font-semibold text-[#F1F5F9] truncate">{t.ductLineInfoTitle}</span>
                {ductLineInfo.leaderTagLink && (
                  <span
                    data-testid="duct-leader-tag-badge"
                    className="shrink-0 rounded border border-[#00E5FF]/45 bg-[#00E5FF]/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#00E5FF]"
                  >
                    {t.ductLeaderTagBadge}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="font-mono-tabular text-[10px] font-semibold text-[#F59E0B]">
                  {t.ductSystems[ductLineInfo.system]}
                  {ductLineInfo.layerName ? ` · ${ductLineInfo.layerName}` : ''}
                </span>

                {ductLineInfo.layerIndex !== undefined && onChangeDuctTargetLayers && (
                  <button
                    type="button"
                    data-testid="duct-line-info-lock-layer"
                    onClick={(e) => {
                      e.stopPropagation();
                      onChangeDuctTargetLayers([ductLineInfo.layerIndex!]);
                    }}
                    title={t.ductTargetThisLayerBtn}
                    className="flex items-center gap-1 rounded border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-1.5 py-0.5 text-[9.5px] font-medium text-[#00E5FF] hover:bg-[#00E5FF]/20"
                  >
                    <Layers className="h-2.5 w-2.5" />
                    <span>{t.ductTargetThisLayerBtn}</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="duct-line-info-collapse-toggle"
                  aria-label={t.ductLineInfoCollapseBtn}
                  title={t.ductLineInfoCollapseBtn}
                  onClick={handleToggleDuctInfoCollapsed}
                  className="flex h-6 w-6 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
                >
                  <ChevronUp className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-x-2.5 gap-y-1 text-[10.5px]">
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-[#94A3B8] shrink-0">{t.ductLineSizeLabel}</span>
                <span className="font-mono-tabular truncate font-bold text-[#F1F5F9]">
                  {ductLineInfo.sizeLabel}
                  {ductLineInfo.equivalentRoundMm
                    ? ` · ${t.ductEqDiaLabel}${ductLineInfo.equivalentRoundMm}`
                    : ''}
                  {sizeSourceLabel ? ` · ${sizeSourceLabel}` : ''}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-[#94A3B8] shrink-0">{t.ductGaugeShort}</span>
                <span className="font-mono-tabular truncate font-semibold text-[#38BDF8]">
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
                <span className="text-[#94A3B8] shrink-0">{t.ductFlowUnitLabel}</span>
                <span dir="ltr" className="font-mono-tabular truncate font-semibold text-[#A78BFA]">
                  {ductLineInfo.cfm
                    ? [
                        `${ductLineInfo.lps ?? cfmToLps(ductLineInfo.cfm)} L/s`,
                        `${ductLineInfo.cfm} CFM`,
                        ductLineInfo.velocityMs ? `${ductLineInfo.velocityMs.toFixed(1)} m/s` : null,
                        ductLineInfo.frictionPaPerM !== undefined
                          ? `${ductLineInfo.frictionPaPerM.toFixed(1)} ${t.ductFrictionLabel}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : '—'}
                </span>
              </div>

              {(ductLineInfo.estimatedWeightKg !== undefined ||
                ductLineInfo.estimatedSheetsCount !== undefined ||
                ductLineInfo.insulationAreaSqM !== undefined ||
                ductLineInfo.aspectRatio !== undefined) && (
                <div
                  data-testid="duct-line-info-engineering-row"
                  className="col-span-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-t border-[#243040]/70 pt-1 text-[10px]"
                >
                  <div dir="ltr" className="font-mono-tabular flex flex-wrap items-center gap-x-1.5 text-[#CBD5E1]">
                    {ductLineInfo.estimatedWeightKg !== undefined && ductLineInfo.estimatedWeightKg > 0 && (
                      <span>
                        <span className="text-[#94A3B8]">{t.ductWeightShort}</span>{' '}
                        <strong className="text-[#F1F5F9]">{ductLineInfo.estimatedWeightKg.toFixed(1)} kg</strong>
                      </span>
                    )}
                    {ductLineInfo.estimatedSheetsCount !== undefined && ductLineInfo.estimatedSheetsCount > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#475569]">·</span>
                        <span>
                          <span className="text-[#94A3B8]">{t.ductSheetsShort}</span>{' '}
                          <strong className="text-[#38BDF8]">{ductLineInfo.estimatedSheetsCount}</strong>
                        </span>
                      </>
                    )}
                    {ductLineInfo.insulationAreaSqM !== undefined && ductLineInfo.insulationAreaSqM > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#475569]">·</span>
                        <span className="text-[#34D399]">
                          {t.ductInsulLabel} {ductLineInfo.insulationAreaSqM.toFixed(2)} m²
                          {ductLineInfo.insulationThicknessMm !== undefined
                            ? ` (${ductLineInfo.insulationThicknessMm}mm)`
                            : ''}
                        </span>
                      </>
                    )}
                  </div>
                  {ductLineInfo.aspectRatio !== undefined && (
                    <span
                      dir="ltr"
                      data-testid="duct-line-info-aspect-ratio"
                      className={`font-mono-tabular inline-flex items-center gap-1 font-semibold ${
                        ductLineInfo.aspectRatioWarning ? 'text-[#F59E0B]' : 'text-[#94A3B8]'
                      }`}
                    >
                      {ductLineInfo.aspectRatioWarning && (
                        <AlertTriangle className="h-3 w-3 shrink-0 text-[#F59E0B]" aria-hidden="true" />
                      )}
                      <span>
                        AR {ductLineInfo.aspectRatio.toFixed(1)}:1
                        {ductLineInfo.aspectRatioWarning ? ` · ${t.ductAspectAlertLabel}` : ''}
                      </span>
                    </span>
                  )}
                </div>
              )}

              {(ductLineInfo.matchedSizeTag ||
                ductLineInfo.elevationMm !== undefined ||
                ductLineInfo.matchedCfmTag ||
                ductLineInfo.mainLineName) && (
                <div className="col-span-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#243040]/70 pt-1">
                  <span className="text-[#94A3B8] shrink-0">{t.ductLineTagsLabel}</span>
                  <span dir="ltr" className="font-mono-tabular truncate text-[#CBD5E1]">
                    {[
                      ductLineInfo.mainLineName,
                      ductLineInfo.matchedSizeTag,
                      ductLineInfo.elevationMm !== undefined
                        ? `${ductLineInfo.matchedElevationPrefix ?? ductLineInfo.elevationRef ?? 'EL'} ${ductLineInfo.elevationMm >= 0 ? '+' : ''}${ductLineInfo.elevationMm} mm`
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
                          ? [
                              `${ductLineInfo.arcElbow.sweepDeg}°`,
                              ductLineInfo.arcElbow.radiusMm
                                ? `R${ductLineInfo.arcElbow.radiusMm}`
                                : null,
                              ductLineInfo.arcElbow.heelRadiusMm
                                ? `RH${ductLineInfo.arcElbow.heelRadiusMm}`
                                : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')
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
              <div className="ms-auto flex flex-wrap items-center gap-1">
                {onApplyLineInfo && (
                  <button
                    type="button"
                    data-testid="duct-line-info-apply-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerApplyLineInfo();
                    }}
                    className="inline-flex items-center gap-1 rounded border border-[#38BDF8]/65 bg-[#38BDF8]/18 px-2 py-0.5 text-[10px] font-bold text-[#7DD3FC] transition-colors hover:bg-[#38BDF8]/30 whitespace-nowrap"
                  >
                    <Check className="h-3 w-3" aria-hidden="true" />
                    <span>{t.ductLineApplyBtn}</span>
                  </button>
                )}
                {onTraceLineWithBranches && draftPoints.length === 0 && (
                  <button
                    type="button"
                    data-testid="smart-duct-line-branches-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onTraceLineWithBranches();
                    }}
                    className="rounded border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-2 py-0.5 text-[10px] font-bold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 whitespace-nowrap"
                  >
                    {t.smartTraceLineBranchesBtn}
                  </button>
                )}
                {onAttachNearbySymbols && nearbySymbolsCount > 0 && draftPoints.length >= 2 && (
                  <button
                    type="button"
                    data-testid="smart-duct-attach-symbols-btn"
                    onClick={(e) => {
                      e.stopPropagation();
                      onAttachNearbySymbols();
                    }}
                    className="rounded border border-[#34D399]/55 bg-[#34D399]/15 px-2 py-0.5 text-[10px] font-bold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap"
                  >
                    {t.smartAttachSymbolsBtn(nearbySymbolsCount)}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Main Line Name */}
      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        <label className={showMoreControls ? 'block' : 'sm:col-span-2 block'}>
          <span className="mb-0.5 block text-[10px] font-semibold text-[#F59E0B]">
            {t.ductMainLineNameLabel}
          </span>
          <input
            type="text"
            data-testid="smart-duct-mainline-name-input"
            value={draftMeta.mainLineName}
            placeholder={t.ductMainLineNamePlaceholder}
            onChange={(e) => onChangeDraftMeta({ mainLineName: e.target.value })}
            className="min-h-[44px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm font-medium text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-2 sm:text-[11px]"
          />
        </label>

        {showMoreControls && (
          <div className="block">
            <span className="mb-0.5 block text-[10px] font-semibold text-[#38BDF8]">
              {t.ductOptionGroupLabel}
            </span>
            <input
              type="text"
              dir="auto"
              data-testid="smart-duct-option-group-input"
              value={draftMeta.optionGroup ?? ''}
              placeholder={
                lineCounter
                  ? `${language === 'ar' ? 'خط' : 'Line'} ${lineCounter.activeLineNumber}`
                  : t.ductOptionGroupPlaceholder
              }
              onChange={(e) => onChangeDraftMeta({ optionGroup: e.target.value })}
              className="min-h-[44px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm font-medium text-[#7DD3FC] placeholder-[#64748B] outline-none focus:border-[#38BDF8] sm:min-h-0 sm:px-2 sm:text-[11px]"
            />
          </div>
        )}
      </div>

      {showMoreControls && (existingOptionGroups.length > 0 || Boolean(draftMeta.optionGroup?.trim())) && (
        <div
          data-testid="smart-duct-option-group-chips"
          className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5"
        >
          <button
            type="button"
            data-testid="smart-duct-option-group-own"
            onClick={() => onChangeDraftMeta({ optionGroup: '' })}
            className={`shrink-0 rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
              !draftMeta.optionGroup?.trim()
                ? 'border-[#38BDF8] bg-[#38BDF8]/18 text-[#7DD3FC]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {t.ductOptionGroupOwnBtn}
          </button>
          {existingOptionGroups.slice(0, 8).map((grp) => {
            const active =
              (draftMeta.optionGroup ?? '').trim().toLowerCase() === grp.trim().toLowerCase();
            return (
              <button
                key={grp}
                type="button"
                onClick={() => onChangeDraftMeta({ optionGroup: grp })}
                className={`max-w-[140px] shrink-0 truncate rounded border px-2 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[#38BDF8] bg-[#38BDF8]/18 text-[#7DD3FC]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#38BDF8]/50'
                }`}
              >
                {grp}
              </button>
            );
          })}
        </div>
      )}

      {!isEditingExisting && (
        <div className="flex w-full items-center gap-1">
          <div className="flex flex-1 items-center gap-1 rounded-md border border-[#243040] bg-[#0B0F14] p-0.5 text-[10.5px] sm:text-[10px]">
            <button
              type="button"
              data-testid="duct-mode-p2p-btn"
              aria-pressed={drawMode === 'P2P'}
              onClick={() => onChangeDrawMode('P2P')}
              className={`min-h-[38px] flex-1 rounded px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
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
              className={`min-h-[38px] flex-1 rounded px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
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
              className={`min-h-[38px] shrink-0 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:text-[10px] ${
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
            className="grid flex-1 grid-cols-3 gap-1 rounded-md border border-[#243040] bg-[#0B0F14] p-0.5 text-[10.5px] sm:text-[10px]"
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
                className={`min-h-[38px] rounded px-1.5 py-0.5 font-semibold transition-colors whitespace-nowrap truncate sm:min-h-0 ${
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

      {/* CAD Target Layer Filter for DUCT Detection & Tracing */}
      {dwgLayers.length > 0 && onChangeDuctTargetLayers && (
        <div
          data-testid="duct-target-layer-bar"
          className="space-y-1.5 rounded-lg border border-[#243040] bg-[#0B0F14]/90 px-2 py-1.5 text-[10px]"
        >
          <div className="flex flex-wrap items-center justify-between gap-1">
            <button
              type="button"
              data-testid="duct-target-layers-expand-btn"
              onClick={() => setShowTargetLayerPicker((v) => !v)}
              title={t.ductTargetLayersHint}
              className="flex min-w-0 items-center gap-1 text-start font-semibold text-[#CBD5E1] hover:text-[#00E5FF]"
            >
              <Layers className="h-3 w-3 shrink-0 text-[#00E5FF]" aria-hidden="true" />
              <span className="truncate">{t.ductTargetLayersLabel}</span>
              <span
                data-testid="duct-target-layers-status"
                className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                  activeTargetLayerSet
                    ? 'bg-[#00E5FF]/18 text-[#00E5FF]'
                    : 'bg-[#1B2430] text-[#94A3B8]'
                }`}
              >
                {activeTargetLayerSet
                  ? t.ductTargetLayersActiveCount(activeTargetLayerSet.size)
                  : t.ductTargetLayersAllVisible}
              </span>
              {showTargetLayerPicker ? (
                <ChevronUp className="h-3 w-3 shrink-0 text-[#64748B]" />
              ) : (
                <ChevronDown className="h-3 w-3 shrink-0 text-[#64748B]" />
              )}
            </button>

            <div className="flex shrink-0 items-center gap-1">
              {onStartPickDuctLayer && (
                <button
                  type="button"
                  data-testid="duct-pick-layer-canvas-btn"
                  aria-pressed={isPickingDuctLayer}
                  onClick={onStartPickDuctLayer}
                  title={t.ductPickLayerPrompt}
                  className={`flex min-h-[28px] items-center gap-1 rounded border px-2 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                    isPickingDuctLayer
                      ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF] animate-pulse'
                      : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:border-[#00E5FF]/50 hover:text-[#00E5FF]'
                  }`}
                >
                  <CornerUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{t.ductPickLayerFromDrawingBtn}</span>
                </button>
              )}

              <button
                type="button"
                data-testid="duct-target-layers-all"
                aria-pressed={!activeTargetLayerSet}
                onClick={() => onChangeDuctTargetLayers(null)}
                className={`min-h-[28px] rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                  !activeTargetLayerSet
                    ? 'bg-[#38BDF8] text-[#0B0F14]'
                    : 'border border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {t.ductTargetLayersAllVisible}
              </button>
              {autoDuctLayerIndices.length > 0 && (
                <button
                  type="button"
                  data-testid="duct-target-layers-auto"
                  aria-pressed={
                    Boolean(activeTargetLayerSet) &&
                    activeTargetLayerSet?.size === autoDuctLayerIndices.length &&
                    autoDuctLayerIndices.every((idx) => activeTargetLayerSet?.has(idx))
                  }
                  onClick={() => {
                    if (onAutoDetectDuctLayers) {
                      onAutoDetectDuctLayers();
                    } else {
                      onChangeDuctTargetLayers(autoDuctLayerIndices);
                    }
                    setShowTargetLayerPicker(true);
                  }}
                  className={`flex min-h-[28px] items-center gap-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                    Boolean(activeTargetLayerSet) &&
                    activeTargetLayerSet?.size === autoDuctLayerIndices.length &&
                    autoDuctLayerIndices.every((idx) => activeTargetLayerSet?.has(idx))
                      ? 'bg-[#F59E0B] text-[#0B0F14]'
                      : 'border border-[#F59E0B]/40 bg-[#F59E0B]/12 text-[#F59E0B] hover:bg-[#F59E0B]/24'
                  }`}
                >
                  <Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span>{t.ductTargetLayersAutoDuct}</span>
                </button>
              )}
            </div>
          </div>

          {showTargetLayerPicker && (
            <div
              data-testid="duct-target-layers-list"
              className="max-h-[112px] flex flex-wrap gap-1 overflow-y-auto pt-0.5"
            >
              {(visibleDwgLayers.length > 0 ? visibleDwgLayers : dwgLayers).map((layer) => {
                const isSelected = activeTargetLayerSet?.has(layer.index) ?? false;
                return (
                  <button
                    key={layer.index}
                    type="button"
                    data-testid={`duct-target-layer-chip-${layer.index}`}
                    aria-pressed={isSelected}
                    onClick={() =>
                      onChangeDuctTargetLayers(
                        toggleDuctTargetLayerIndex(ductTargetLayerIndices, layer.index)
                      )
                    }
                    className={`flex max-w-[165px] items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                      isSelected
                        ? 'border-[#00E5FF] bg-[#00E5FF]/18 text-[#F1F5F9]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:border-[#38BDF8]/50 hover:text-[#F1F5F9]'
                    }`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full border border-white/25"
                      style={{ backgroundColor: layer.color || '#94A3B8' }}
                    />
                    <span className="truncate" dir="ltr">
                      {layer.name}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Segment Placement Mode Selector: Straight | Elbow Arc | Conical Reducer | Offset */}
      {(drawMode === 'P2P' || isEditingExisting) && (
        <div
          data-testid="duct-placement-mode-bar"
          className="grid grid-cols-4 gap-1 rounded-md border border-[#243040] bg-[#0B0F14] p-0.5 text-[10.5px] sm:text-[10px]"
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
              className={`min-h-[38px] rounded px-1 py-0.5 font-semibold transition-colors truncate sm:min-h-0 ${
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
                    className={`min-h-[36px] rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:px-1.5 sm:text-[9.5px] ${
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
              <div className="flex items-center rounded border border-[#243040] bg-[#131A22] p-0.5 text-[10.5px] sm:text-[10px]">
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
                    className={`min-h-[38px] rounded px-2 py-0.5 font-semibold transition-colors sm:min-h-0 sm:px-1.5 ${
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
                className="min-h-[40px] min-w-0 flex-1 rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[10.5px]"
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              {zoneRound ? (
                <label className="col-span-2 block">
                  <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                    {t.ductDiameterUnitLabel(dimUnit)}
                  </span>
                  <DimNumberInput
                    dimUnit={dimUnit}
                    testId="duct-active-zone-dia-input"
                    valueMm={activeZone.diameterMm}
                    placeholderMm={draftMeta.diameterMm || '250'}
                    onChangeMm={(mmStr) =>
                      onChangeActiveZone({ diameterMm: mmStr, isOverriddenFromMain: true })
                    }
                    className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                  />
                </label>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                      {t.ductWidthUnitLabel(dimUnit)}
                    </span>
                    <DimNumberInput
                      dimUnit={dimUnit}
                      testId="duct-active-zone-width-input"
                      valueMm={activeZone.widthMm}
                      placeholderMm={draftMeta.widthMm || '400'}
                      onChangeMm={(mmStr) =>
                        onChangeActiveZone({ widthMm: mmStr, isOverriddenFromMain: true })
                      }
                      className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                      {t.ductHeightUnitLabel(dimUnit)}
                    </span>
                    <DimNumberInput
                      dimUnit={dimUnit}
                      testId="duct-active-zone-height-input"
                      valueMm={activeZone.heightMm}
                      placeholderMm={draftMeta.heightMm || '400'}
                      onChangeMm={(mmStr) =>
                        onChangeActiveZone({ heightMm: mmStr, isOverriddenFromMain: true })
                      }
                      className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                    />
                  </label>
                </>
              )}
              <label className="block">
                <span className="mb-0.5 block text-[9.5px] text-[#38BDF8]">
                  {t.ductElevationUnitLabel(dimUnit)}
                </span>
                <DimNumberInput
                  dimUnit={dimUnit}
                  allowNegative
                  testId="duct-active-zone-el-input"
                  valueMm={activeZone.elevationMm}
                  placeholderMm={draftMeta.elevationMm || '3000'}
                  onChangeMm={(mmStr) =>
                    onChangeActiveZone({ elevationMm: mmStr, isOverriddenFromMain: true })
                  }
                  className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#38BDF8] placeholder-[#475569] outline-none focus:border-[#38BDF8] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                />
              </label>
            </div>
            {(() => {
              const prevZoneIdx = Math.max(0, draftPoints.length - 2);
              const prevZoneSpec = segments.find((s) => s.segmentIndex === prevZoneIdx);
              const zoneSizeChanged =
                draftPoints.length >= 2 &&
                autoReducerOnZoneChange &&
                hasZoneSizeChanged(prevZoneSpec, activeZone, {
                  shape: draftMeta.shape,
                  widthMm: Number(draftMeta.widthMm) > 0 ? Math.round(Number(draftMeta.widthMm)) : undefined,
                  heightMm: Number(draftMeta.heightMm) > 0 ? Math.round(Number(draftMeta.heightMm)) : undefined,
                  diameterMm:
                    Number(draftMeta.diameterMm) > 0 ? Math.round(Number(draftMeta.diameterMm)) : undefined,
                });
              if (!zoneSizeChanged && !activeZone.isOverriddenFromMain) return null;
              if (draftPoints.length < 2 || !autoReducerOnZoneChange) return null;
              const zAlign: DuctReducerAlignment = activeZone.reducerAlignment ?? 'MIDDLE';
              const zSide: DuctEccentricSide = activeZone.eccentricSide ?? 'CENTER';
              return (
                <div
                  data-testid="duct-active-zone-reducer-opts"
                  className="space-y-1 border-t border-[#243040]/70 pt-1.5 text-[9.5px]"
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="shrink-0 font-semibold text-[#7DD3FC]">
                      {t.ductReducerAlignLabel}
                    </span>
                    <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#131A22] p-0.5">
                      {(
                        [
                          { id: 'MIDDLE', label: t.ductAlignMiddle },
                          { id: 'FLAT_TOP', label: t.ductAlignFlatTop },
                          { id: 'FLAT_BOTTOM', label: t.ductAlignFlatBottom },
                        ] as const
                      ).map((al) => (
                        <button
                          key={al.id}
                          type="button"
                          data-testid={`duct-zone-align-${al.id.toLowerCase()}`}
                          aria-pressed={zAlign === al.id}
                          onClick={() =>
                            onChangeActiveZone({
                              reducerAlignment: al.id,
                              hasExplicitReducerAlignment: true,
                              isOverriddenFromMain: true,
                            })
                          }
                          className={`min-h-[34px] rounded px-1 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
                            zAlign === al.id
                              ? 'bg-[#38BDF8] text-[#0B0F14]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {al.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="shrink-0 font-semibold text-[#94A3B8]">
                      {t.ductEccentricSideLabel}
                    </span>
                    <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#131A22] p-0.5">
                      {(
                        [
                          { id: 'CENTER', label: t.ductSideCenter },
                          { id: 'LEFT', label: t.ductSideLeft },
                          { id: 'RIGHT', label: t.ductSideRight },
                        ] as const
                      ).map((sd) => (
                        <button
                          key={sd.id}
                          type="button"
                          data-testid={`duct-zone-side-${sd.id.toLowerCase()}`}
                          aria-pressed={zSide === sd.id}
                          onClick={() =>
                            onChangeActiveZone({
                              eccentricSide: sd.id,
                              isOverriddenFromMain: true,
                            })
                          }
                          className={`min-h-[34px] rounded px-1 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
                            zSide === sd.id
                              ? 'bg-[#1B2430] text-[#38BDF8]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {sd.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })()}
            {(activeZone.isOverriddenFromMain || Boolean(activeZone.info) || Boolean(activeZone.cfm)) && (
              <div
                data-testid="duct-active-zone-forward-meta"
                className="flex flex-wrap items-center justify-between gap-2 border-t border-[#243040]/70 pt-1 text-[10px] text-[#CBD5E1]"
              >
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-[#00E5FF]">
                    {t.ductActiveZoneForwardHint}
                  </span>
                  {activeZone.cfm && Number(activeZone.cfm) > 0 && (
                    <>
                      <span aria-hidden="true" className="text-[#475569]">·</span>
                      <span dir="ltr" className="font-mono-tabular font-semibold text-[#A78BFA]">
                        {cfmToLps(Number(activeZone.cfm))} L/s ({activeZone.cfm} CFM)
                      </span>
                    </>
                  )}
                  {activeZone.info && (
                    <>
                      <span aria-hidden="true" className="text-[#475569]">·</span>
                      <span dir="ltr" className="font-mono-tabular truncate text-[#94A3B8]">
                        {activeZone.info}
                      </span>
                    </>
                  )}
                </div>
                {(activeZone.info || activeZone.leaderLink) && (
                  <button
                    type="button"
                    data-testid="duct-active-zone-clear-info-btn"
                    onClick={() =>
                      onChangeActiveZone({ info: undefined, leaderLink: undefined })
                    }
                    className="shrink-0 text-[10px] font-semibold text-[#94A3B8] hover:text-[#F1F5F9]"
                  >
                    {t.cancel}
                  </button>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* Contextual Placement Guidance: Elbow Arc (Auto / Tap CAD Arc OR 3-Pt Manual + Radius lock) */}
      {placementMode === 'ELBOW_ARC' && (drawMode === 'P2P' || isEditingExisting) && (
        <div
          data-testid="duct-arc-mode-hint"
          className="space-y-1.5 rounded-md border border-[#34D399]/40 bg-[#34D399]/10 px-2 py-1.5 text-[10px] font-medium text-[#34D399]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate font-semibold">{t.ductPickedArcTitle}</span>
            <div className="flex items-center gap-1">
              {(pendingArcApex || elbowSubMode === 'THREE_PT') && (
                <span
                  data-testid="duct-elbow-step-badge"
                  className="font-mono-tabular shrink-0 rounded bg-[#34D399]/25 px-1.5 py-0.5 text-[10px] font-bold"
                >
                  {pendingArcApex
                    ? t.ductElbowManualStepHint(2)
                    : draftPoints.length === 0
                      ? t.ductElbowManualStepHint(0)
                      : t.ductElbowManualStepHint(1)}
                </span>
              )}
              {pickedArcElbow && onClearPickedArcElbow && (
                <button
                  type="button"
                  data-testid="duct-picked-arc-clear-btn"
                  onClick={onClearPickedArcElbow}
                  className="rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  {t.ductPickedArcClearBtn}
                </button>
              )}
            </div>
          </div>

          {onChangeElbowSubMode && (
            <div className="grid grid-cols-2 gap-1 rounded border border-[#243040] bg-[#0B0F14]/85 p-0.5">
              <button
                type="button"
                data-testid="duct-elbow-submode-auto"
                aria-pressed={elbowSubMode !== 'THREE_PT'}
                onClick={() => onChangeElbowSubMode('AUTO')}
                className={`rounded px-1.5 py-1 text-[10px] font-bold transition-colors ${
                  elbowSubMode !== 'THREE_PT'
                    ? 'bg-[#34D399] text-[#0B0F14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {t.ductElbowSubModeAuto}
              </button>
              <button
                type="button"
                data-testid="duct-elbow-submode-manual"
                aria-pressed={elbowSubMode === 'THREE_PT'}
                onClick={() => onChangeElbowSubMode('THREE_PT')}
                className={`rounded px-1.5 py-1 text-[10px] font-bold transition-colors ${
                  elbowSubMode === 'THREE_PT'
                    ? 'bg-[#34D399] text-[#0B0F14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {t.ductElbowSubModeManual}
              </button>
            </div>
          )}

          {!pickedArcElbow ? (
            <div className="text-[10px] text-[#A7F3D0]/85">
              {elbowSubMode === 'THREE_PT' ? t.ductElbowManualPrompt : t.ductPickedArcTapPrompt}
            </div>
          ) : (
            <div
              data-testid="duct-picked-arc-card"
              className="space-y-1.5 rounded border border-[#34D399]/50 bg-[#0B0F14]/85 p-1.5 text-[#E2E8F0]"
            >
              <div className="flex flex-wrap items-center justify-between gap-1 text-[10px]">
                <span className="font-mono-tabular font-bold text-[#34D399]">
                  {pickedArcElbow.primaryArc.pickedRadiusMm
                    ? `R ${pickedArcElbow.primaryArc.pickedRadiusMm} mm`
                    : `${pickedArcElbow.angleDeg}°`}
                  {' · '}
                  {pickedArcElbow.angleDeg}°
                </span>
                <span
                  data-testid="duct-picked-arc-source-badge"
                  className="rounded bg-[#34D399]/20 px-1.5 py-0.5 text-[9px] font-semibold text-[#A7F3D0]"
                >
                  {t.ductRadiusSourcePickedFromDrawing}
                </span>
              </div>

              {pickedArcElbow.confirmedWidthMm && (
                <div
                  data-testid="duct-picked-arc-width-confirmed"
                  className="text-[10px] font-semibold text-[#38BDF8]"
                >
                  {t.ductPickedArcConfirmedWidth(pickedArcElbow.confirmedWidthMm)}
                </div>
              )}

              <div className="space-y-1">
                <div
                  className={`text-[9.5px] font-semibold ${
                    pickedArcElbow.needsRoleChoice ? 'text-[#FBBF24]' : 'text-[#94A3B8]'
                  }`}
                >
                  {t.ductPickedArcRolePrompt}
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'THROAT', label: t.ductPickedArcRoleThroat },
                      { id: 'CENTER', label: t.ductPickedArcRoleCenter },
                      { id: 'HEEL', label: t.ductPickedArcRoleHeel },
                    ] as const
                  ).map((roleOpt) => {
                    const active = pickedArcElbow.role === roleOpt.id;
                    return (
                      <button
                        key={roleOpt.id}
                        type="button"
                        data-testid={`duct-picked-arc-role-${roleOpt.id.toLowerCase()}`}
                        aria-pressed={active}
                        onClick={() => onSelectPickedArcRole?.(roleOpt.id)}
                        className={`min-h-[34px] rounded px-1.5 py-1 text-[10px] font-bold transition-colors sm:min-h-0 ${
                          active
                            ? 'bg-[#34D399] text-[#0B0F14]'
                            : 'border border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#34D399]/60'
                        }`}
                      >
                        {roleOpt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                data-testid="duct-picked-arc-summary-label"
                className="font-mono-tabular rounded border border-[#243040] bg-[#131A22] px-1.5 py-1 text-[10px] font-semibold text-[#A7F3D0]"
              >
                {pickedArcElbow.label}
              </div>

              {pickedArcElbow.canConfirmWidthWithSecondArc && (
                <div className="text-[9.5px] text-[#7DD3FC]">
                  {Number(activeZone?.widthMm || draftMeta.widthMm || activeZone?.diameterMm || draftMeta.diameterMm) > 0
                    ? t.ductPickedArcSecondWallHint
                    : t.ductPickedArcNeedWidthHint}
                </div>
              )}

              {pickedArcElbow.needsRoleChoice && onApplyPickedArcElbow && (
                <button
                  type="button"
                  data-testid="duct-picked-arc-apply-btn"
                  onClick={onApplyPickedArcElbow}
                  className="min-h-[34px] w-full rounded bg-[#34D399] px-2 py-1 text-[10.5px] font-bold text-[#0B0F14] transition-colors hover:bg-[#6EE7B7] sm:min-h-0"
                >
                  {t.ductPickedArcApplyBtn}
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <span className="shrink-0 text-[10px] text-[#A7F3D0]">
              {draftMeta.elbowRadiusMode === 'HEEL'
                ? t.ductHeelRadiusMmLabel
                : t.ductRadiusMmLabel}
            </span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step={50}
              data-testid="duct-elbow-target-radius-input"
              value={draftMeta.defaultElbowRadiusMm}
              placeholder={t.ductTargetRadiusPlaceholder}
              onChange={(e) => onChangeDraftMeta({ defaultElbowRadiusMm: e.target.value })}
              className="font-mono-tabular min-h-[40px] flex-1 rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#34D399] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
            />
          </div>
        </div>
      )}

      {placementMode === 'REDUCER' && onChangeReducerEndMeta && reducerEndMeta && (() => {
        const reducerShape = reducerEndMeta.shape ?? draftMeta.shape;
        const reducerIsRound = reducerShape === 'ROUND' || reducerShape === 'FLEX';
        const activeAlign: DuctReducerAlignment = reducerEndMeta.reducerAlignment ?? 'MIDDLE';
        const activeSide: DuctEccentricSide = reducerEndMeta.eccentricSide ?? 'CENTER';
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
                    className={`min-h-[36px] rounded px-2 py-0.5 font-semibold transition-colors sm:min-h-0 sm:px-1.5 ${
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
                    {t.ductReducerEndDiaUnitLabel(dimUnit)}
                  </span>
                  <DimNumberInput
                    dimUnit={dimUnit}
                    testId="duct-reducer-end-dia-input"
                    valueMm={reducerEndMeta.diameterMm}
                    placeholderMm="250"
                    onChangeMm={(mmStr) => onChangeReducerEndMeta({ diameterMm: mmStr })}
                    className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0 sm:px-2 sm:py-0.5 sm:text-[11px]"
                  />
                </label>
              ) : (
                <>
                  <label className="block">
                    <span className="mb-0.5 block text-[10px] text-[#7DD3FC]">
                      {t.ductReducerEndWidthUnitLabel(dimUnit)}
                    </span>
                    <DimNumberInput
                      dimUnit={dimUnit}
                      testId="duct-reducer-end-width-input"
                      valueMm={reducerEndMeta.widthMm}
                      placeholderMm="400"
                      onChangeMm={(mmStr) => onChangeReducerEndMeta({ widthMm: mmStr })}
                      className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0 sm:px-2 sm:py-0.5 sm:text-[11px]"
                    />
                  </label>
                  <label className="block">
                    <span className="mb-0.5 block text-[10px] text-[#7DD3FC]">
                      {t.ductReducerEndHeightUnitLabel(dimUnit)}
                    </span>
                    <DimNumberInput
                      dimUnit={dimUnit}
                      testId="duct-reducer-end-height-input"
                      valueMm={reducerEndMeta.heightMm}
                      placeholderMm="300"
                      onChangeMm={(mmStr) => onChangeReducerEndMeta({ heightMm: mmStr })}
                      className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0 sm:px-2 sm:py-0.5 sm:text-[11px]"
                    />
                  </label>
                </>
              )}
            </div>

            {/* Reducer Vertical Alignment (Middle | Flat Top | Flat Bottom) + Plan Cheek */}
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-1.5">
                <span className="shrink-0 text-[9.5px] font-semibold text-[#7DD3FC]">
                  {t.ductReducerAlignLabel}
                </span>
                <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[9.5px]">
                  {(
                    [
                      { id: 'MIDDLE', label: t.ductAlignMiddle },
                      { id: 'FLAT_TOP', label: t.ductAlignFlatTop },
                      { id: 'FLAT_BOTTOM', label: t.ductAlignFlatBottom },
                    ] as const
                  ).map((al) => (
                    <button
                      key={al.id}
                      type="button"
                      data-testid={`duct-reducer-align-${al.id.toLowerCase()}`}
                      aria-pressed={activeAlign === al.id}
                      onClick={() => onChangeReducerEndMeta({ reducerAlignment: al.id })}
                      className={`min-h-[36px] rounded px-1 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
                        activeAlign === al.id
                          ? 'bg-[#38BDF8] text-[#0B0F14]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {al.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between gap-1.5">
                <span className="shrink-0 text-[9.5px] font-semibold text-[#94A3B8]">
                  {t.ductEccentricSideLabel}
                </span>
                <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[9.5px]">
                  {(
                    [
                      { id: 'CENTER', label: t.ductSideCenter },
                      { id: 'LEFT', label: t.ductSideLeft },
                      { id: 'RIGHT', label: t.ductSideRight },
                    ] as const
                  ).map((sd) => (
                    <button
                      key={sd.id}
                      type="button"
                      data-testid={`duct-reducer-side-${sd.id.toLowerCase()}`}
                      aria-pressed={activeSide === sd.id}
                      onClick={() => onChangeReducerEndMeta({ eccentricSide: sd.id })}
                      className={`min-h-[36px] rounded px-1 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
                        activeSide === sd.id
                          ? 'bg-[#1B2430] text-[#38BDF8]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {sd.label}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[9.5px] text-[#7DD3FC]/80">{t.ductReducerTwoWaySyncHint}</p>
            </div>

            {!isEditingExisting && draftPoints.length >= 2 && onReducerContinueNewSize && (
              <button
                type="button"
                data-testid="duct-reducer-box-continue-btn"
                onClick={() => {
                  onReducerContinueNewSize();
                }}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-md bg-[#38BDF8] px-2.5 py-1 text-[11px] font-bold text-[#0B0F14] transition-colors hover:bg-[#7DD3FC] whitespace-nowrap sm:min-h-0"
              >
                <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.ductReducerNextSizeBtn}</span>
              </button>
            )}
          </div>
        );
      })()}

      {/* Live CAD Arc Snap Indicator */}
      {hoveredArcLabel && !(placementMode === 'ELBOW_ARC' && pickedArcElbow) && (
        <div
          data-testid="smart-duct-arc-snap-badge"
          className="flex items-center gap-1.5 rounded-md border border-[#34D399]/50 bg-[#34D399]/12 px-2 py-1 text-[11px] font-semibold text-[#34D399]"
        >
          <CornerUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate">
            {hoveredElbowKind === 'MITER' ? t.ductMiterDetectedTag : t.ductArcDetectedTag}: {hoveredArcLabel}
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
          className="min-h-[40px] flex-1 rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm font-semibold text-[#F1F5F9] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:flex-none sm:text-[11px]"
        >
          {SYSTEM_CHOICES.map((sys) => (
            <option key={sys} value={sys}>
              {t.ductSystems[sys]}
            </option>
          ))}
        </select>

        <div className="flex items-center rounded-md border border-[#243040] bg-[#0B0F14] p-0.5 text-[10.5px] sm:text-[10px]">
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
              className={`min-h-[38px] rounded px-2 py-0.5 font-medium transition-colors sm:min-h-0 sm:px-1.5 ${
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
              className={`ms-0.5 min-h-[38px] rounded px-1.5 py-0.5 text-[9.5px] font-bold transition-colors sm:min-h-0 sm:text-[9px] ${
                shapeManuallyLocked
                  ? 'bg-[#F59E0B]/20 text-[#F59E0B]'
                  : 'bg-[#34D399]/15 text-[#34D399]'
              }`}
            >
              {shapeManuallyLocked ? t.smartLockedProfileLabel : t.smartAutoProfileLabel}
            </button>
          )}
        </div>

        <div className="flex w-full flex-wrap items-center gap-1.5 sm:w-auto">
          {onTogglePickLeader && (
            <button
              type="button"
              data-testid="duct-pick-leader-btn"
              aria-pressed={isPickingLeader}
              disabled={isAiReading || isAiReadingLeader}
              onClick={() => {
                onTogglePickLeader();
                if (isMobileViewport && !isPickingLeader) {
                  setMobileSheetOpen(false);
                }
              }}
              className={`flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors disabled:opacity-45 whitespace-nowrap sm:min-h-0 sm:flex-none ${
                isPickingLeader
                  ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF] shadow-[0_0_10px_rgba(0,229,255,0.22)]'
                  : 'border-[#00E5FF]/45 bg-[#00E5FF]/10 text-[#7DD3FC] hover:bg-[#00E5FF]/20'
              }`}
            >
              {isAiReadingLeader ? (
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
              ) : (
                <CornerUpRight className="h-3 w-3" aria-hidden="true" />
              )}
              <span>
                {isAiReadingLeader ? t.ductPickLeaderReadingAi : t.ductPickLeaderBtn}
              </span>
            </button>
          )}
          {onAutoAlignRun && (
            <button
              type="button"
              data-testid="duct-auto-align-btn"
              disabled={isAiReading || draftPoints.length < 2}
              onClick={onAutoAlignRun}
              className="flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-md border border-[#34D399]/55 bg-[#34D399]/12 px-2 py-1 text-[11px] font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/22 disabled:opacity-40 whitespace-nowrap sm:min-h-0 sm:flex-none"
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
            className="flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-md border border-[#A78BFA]/55 bg-[#A78BFA]/15 px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/25 disabled:opacity-40 whitespace-nowrap sm:min-h-0 sm:flex-none sm:px-2"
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

      {isPickingLeader && (
        <div
          data-testid="duct-pick-leader-hint"
          className="flex items-center gap-1.5 rounded-md border border-[#00E5FF]/55 bg-[#00E5FF]/12 px-2 py-1 text-[10.5px] font-medium text-[#7DD3FC]"
        >
          <CornerUpRight className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
          <span>{t.ductPickLeaderActiveHint}</span>
        </div>
      )}

      {/* Width / Height / Diameter / Elevation / CFM */}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
        {isRoundOrFlex ? (
          <label className="col-span-2 block">
            <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
              {t.ductDiameterUnitLabel(dimUnit)}
            </span>
            <DimNumberInput
              inputRef={diameterInputRef}
              dimUnit={dimUnit}
              testId="smart-duct-diameter-input"
              valueMm={draftMeta.diameterMm}
              placeholderMm="250"
              onChangeMm={(mmStr) =>
                onChangeDraftMeta({ diameterMm: mmStr, sizeTagSource: 'MANUAL' })
              }
              className="font-mono-tabular min-h-[40px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-2 sm:text-xs"
            />
          </label>
        ) : (
          <>
            <label className="block">
              <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
                {t.ductWidthUnitLabel(dimUnit)}
              </span>
              <DimNumberInput
                inputRef={widthInputRef}
                dimUnit={dimUnit}
                testId="smart-duct-width-input"
                valueMm={draftMeta.widthMm}
                placeholderMm="600"
                onChangeMm={(mmStr) =>
                  onChangeDraftMeta({ widthMm: mmStr, sizeTagSource: 'MANUAL' })
                }
                className="font-mono-tabular min-h-[40px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-2 sm:text-xs"
              />
            </label>

            <label className="block">
              <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
                {t.ductHeightUnitLabel(dimUnit)}
              </span>
              <DimNumberInput
                dimUnit={dimUnit}
                testId="smart-duct-height-input"
                valueMm={draftMeta.heightMm}
                placeholderMm="400"
                onChangeMm={(mmStr) =>
                  onChangeDraftMeta({ heightMm: mmStr, sizeTagSource: 'MANUAL' })
                }
                className="font-mono-tabular min-h-[40px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-2 sm:text-xs"
              />
            </label>
          </>
        )}

        <label className="block">
          <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
            {t.ductElevationUnitLabel(dimUnit)}
          </span>
          <DimNumberInput
            dimUnit={dimUnit}
            allowNegative
            testId="smart-duct-elevation-input"
            valueMm={draftMeta.elevationMm}
            placeholderMm="3200"
            onChangeMm={(mmStr) => onChangeDraftMeta({ elevationMm: mmStr })}
            className="font-mono-tabular min-h-[40px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-2 sm:text-xs"
          />
        </label>

        <div className="block">
          <div className="mb-0.5 flex items-center justify-between gap-1">
            <span className="text-[10px] text-[#A78BFA]">{t.ductFlowUnitLabel}</span>
            <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
              <button
                type="button"
                data-testid="duct-flow-unit-ls"
                aria-pressed={flowUnit === 'LS'}
                onClick={() => {
                  setFlowUnit('LS');
                  const cfmNum = Number(draftMeta.cfm);
                  setLpsInputStr(cfmNum > 0 ? String(cfmToLps(cfmNum)) : '');
                }}
                className={`min-h-[26px] rounded px-1.5 py-0 text-[9.5px] font-bold transition-colors sm:min-h-0 sm:px-1 sm:text-[9px] ${
                  flowUnit === 'LS'
                    ? 'bg-[#A78BFA] text-[#0B0F14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {t.ductFlowLpsShort}
              </button>
              <button
                type="button"
                data-testid="duct-flow-unit-cfm"
                aria-pressed={flowUnit === 'CFM'}
                onClick={() => setFlowUnit('CFM')}
                className={`min-h-[26px] rounded px-1.5 py-0 text-[9.5px] font-bold transition-colors sm:min-h-0 sm:px-1 sm:text-[9px] ${
                  flowUnit === 'CFM'
                    ? 'bg-[#A78BFA] text-[#0B0F14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {t.ductFlowCfmShort}
              </button>
            </div>
          </div>
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step={flowUnit === 'LS' ? 25 : 50}
            data-testid="smart-duct-cfm-input"
            data-flow-unit={flowUnit}
            value={flowUnit === 'LS' ? lpsInputStr : draftMeta.cfm}
            placeholder={flowUnit === 'LS' ? '550' : '1200'}
            onFocus={() => {
              if (flowUnit === 'LS') lpsInputFocusedRef.current = true;
            }}
            onBlur={() => {
              lpsInputFocusedRef.current = false;
              if (flowUnit === 'LS') {
                const cfmNum = Number(draftMeta.cfm);
                setLpsInputStr(cfmNum > 0 ? String(cfmToLps(cfmNum)) : '');
              }
            }}
            onChange={(e) => {
              const raw = e.target.value;
              if (flowUnit === 'LS') {
                setLpsInputStr(raw);
                if (raw.trim() === '') {
                  onChangeDraftMeta({ cfm: '' });
                } else {
                  const val = Number(raw);
                  if (Number.isFinite(val) && val >= 0) {
                    onChangeDraftMeta({ cfm: val > 0 ? String(lpsToCfm(val)) : '' });
                  }
                }
              } else {
                onChangeDraftMeta({ cfm: raw });
              }
            }}
            className="font-mono-tabular min-h-[40px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#475569] outline-none focus:border-[#A78BFA] sm:min-h-0 sm:px-2 sm:text-xs"
          />
        </div>
      </div>

      {/* Elevation Reference Selector (CL | BOP | TOP) + Live Triad Readout */}
      {(() => {
        const elRef: DuctElevationRef = draftMeta.elevationRef ?? 'CL';
        const elRaw = Number(draftMeta.elevationMm);
        const vertH = getDuctSectionVerticalHeightMm(
          draftMeta.shape,
          Number(draftMeta.heightMm) || undefined,
          Number(draftMeta.widthMm) || undefined,
          Number(draftMeta.diameterMm) || undefined
        );
        const triad =
          draftMeta.elevationMm.trim() !== '' && Number.isFinite(elRaw)
            ? computeElevationTriad(elRaw, elRef, vertH)
            : null;
        return (
          <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-[#243040] bg-[#0B0F14]/85 px-2 py-1 text-[10px]">
            <div className="flex items-center gap-1">
              <span className="shrink-0 font-semibold text-[#94A3B8]">{t.ductElRefLabel}</span>
              <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] p-0.5">
                {(
                  [
                    { id: 'CL', label: t.ductElRefCl },
                    { id: 'BOP', label: t.ductElRefBop },
                    { id: 'TOP', label: t.ductElRefTop },
                  ] as const
                ).map((rf) => (
                  <button
                    key={rf.id}
                    type="button"
                    data-testid={`smart-duct-el-ref-${rf.id.toLowerCase()}`}
                    aria-pressed={elRef === rf.id}
                    onClick={() => onChangeDraftMeta({ elevationRef: rf.id })}
                    className={`min-h-[34px] rounded px-2 py-0.5 text-[10px] font-bold transition-colors sm:min-h-0 sm:px-1.5 sm:text-[9.5px] ${
                      elRef === rf.id
                        ? 'bg-[#38BDF8] text-[#0B0F14]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {rf.label}
                  </button>
                ))}
              </div>
            </div>
            {triad && (
              <span
                dir="ltr"
                data-testid="smart-duct-el-triad"
                className="font-mono-tabular text-[9.5px] font-semibold text-[#7DD3FC]"
              >
                BOP {formatMmForUnit(triad.bopMm, dimUnit)} · CL {formatMmForUnit(triad.clMm, dimUnit)} · TOP {formatMmForUnit(triad.topMm, dimUnit)} {dimUnit}
              </span>
            )}
          </div>
        );
      })()}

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
            <div className="ms-auto flex flex-wrap items-center gap-1.5">
              <Gauge className="h-3 w-3 text-[#A78BFA]" aria-hidden="true" />
              <span dir="ltr" className="font-mono-tabular text-[#CBD5E1]">
                {Number(draftMeta.cfm) > 0
                  ? `${cfmToLps(Number(draftMeta.cfm))} L/s · ${Math.round(Number(draftMeta.cfm))} CFM`
                  : ''}
              </span>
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

      {/* Secondary Progressive Disclosure Toggle */}
      <button
        type="button"
        data-testid="smart-duct-more-details-toggle"
        aria-expanded={showMoreControls}
        onClick={() => setShowMoreControls((v) => !v)}
        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-[#243040] bg-[#0B0F14]/90 px-2.5 py-1.5 text-[11px] font-semibold text-[#CBD5E1] transition-colors hover:border-[#38BDF8]/60 hover:text-[#F1F5F9] sm:min-h-[34px] sm:py-1"
      >
        <span className="flex items-center gap-1.5">
          <SlidersHorizontal className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
          <span>{showMoreControls ? t.ductHudShowLessBtn : t.ductHudMoreDetailsBtn}</span>
        </span>
        <span className="font-mono-tabular flex items-center gap-1.5 text-[10px] text-[#94A3B8]">
          {draftPoints.length >= 2 && (
            <span>
              {draftPoints.length - 1} {language === 'ar' ? 'أضلاع' : 'segs'} · {fittingEvents.length}{' '}
              {language === 'ar' ? 'قطع' : 'ftg'}
            </span>
          )}
          {showMoreControls ? (
            <ChevronUp className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
          )}
        </span>
      </button>

      {showMoreControls && (
        <div data-testid="smart-duct-secondary-controls" className="space-y-2">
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
            className={`min-h-[36px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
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
            className={`min-h-[36px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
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
              className="flex min-h-[36px] items-center gap-1 rounded border border-[#A78BFA]/50 bg-[#A78BFA]/12 px-2 py-0.5 text-[10.5px] font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/22 disabled:opacity-40 whitespace-nowrap sm:min-h-0 sm:px-1.5 sm:text-[10px]"
            >
              {isAiReading && aiReadingSegmentIndex === null ? (
                <Loader2 className="h-2.5 w-2.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="h-2.5 w-2.5" aria-hidden="true" />
              )}
              <span>{t.ductAiReadAllSegmentsBtn}</span>
            </button>
          </div>

          {/* Quick Segment Chips Strip (P1-P2, P2-P3 RED, P3-P4 OFF) */}
          <div className="space-y-1">
            <span className="block text-[9.5px] font-semibold text-[#94A3B8]">
              {t.ductQuickChipsTitle}
            </span>
            <div className="flex flex-wrap gap-1">
              {Array.from({ length: draftPoints.length - 1 }, (_, segIdx) => {
                const sec = resolvedSections[segIdx];
                const prevSec = segIdx > 0 ? resolvedSections[segIdx - 1] : undefined;
                const spec = segments.find((s) => s.segmentIndex === segIdx);
                const curve = segmentCurves.find((c) => c.segmentIndex === segIdx);
                const segDisp = resolveDuctSegmentDisplayNameAndInfo({
                  segmentIndex: segIdx,
                  spec,
                  section: sec,
                  prevSection: prevSec,
                  curve,
                  language,
                  dimUnit,
                  fallbackSegmentPrefix: t.ductSegmentPrefix,
                });
                const isRed = Boolean(sec?.isReducer || curve?.kind === 'REDUCER');
                const isOff = Boolean(sec?.isOffset || curve?.kind === 'OFFSET');
                const isSelected = selectedSegmentIdx === segIdx;
                const redFromTuple = isRed
                  ? formatDuctSizeTupleForUnit(
                      sec?.startShape ?? prevSec?.shape ?? 'RECTANGULAR',
                      sec?.startWidthMm ?? prevSec?.widthMm,
                      sec?.startHeightMm ?? prevSec?.heightMm,
                      sec?.startDiameterMm ?? prevSec?.diameterMm,
                      dimUnit
                    )
                  : '';
                const redToTuple = isRed
                  ? formatDuctSizeTupleForUnit(
                      spec?.shape ?? sec?.shape ?? 'RECTANGULAR',
                      spec?.widthMm ?? curve?.endWidthMm ?? sec?.widthMm,
                      spec?.heightMm ?? curve?.endHeightMm ?? sec?.heightMm,
                      spec?.diameterMm ?? curve?.endDiameterMm ?? sec?.diameterMm,
                      dimUnit
                    )
                  : '';
                const redSizeTag =
                  redFromTuple && redToTuple
                    ? ` ${redFromTuple}→${redToTuple}`
                    : redToTuple
                      ? ` →${redToTuple}`
                      : '';
                const tag = isRed
                  ? `${segDisp.displayName}${redSizeTag}`
                  : isOff
                    ? sec?.offsetDepthMm
                      ? `${segDisp.displayName} ${sec.offsetDirection === 'DROP' ? '↓' : sec.offsetDirection === 'RISE' ? '↑' : ''}${formatMmForUnit(sec.offsetDepthMm, dimUnit)}${dimUnit}`
                      : segDisp.displayName
                    : spec?.name?.trim()
                      ? spec.name.trim()
                      : sec?.sizeText && sec.sizeText !== '—'
                        ? sec.sizeText
                        : '';
                return (
                  <button
                    key={segIdx}
                    type="button"
                    data-testid={`duct-quick-seg-chip-${segIdx}`}
                    onClick={() => setSelectedSegmentIdx(isSelected ? null : segIdx)}
                    className={`font-mono-tabular min-h-[36px] rounded border px-2 py-0.5 text-[10.5px] font-bold transition-colors sm:min-h-0 sm:px-1.5 sm:text-[10px] ${
                      isSelected
                        ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                        : isRed
                          ? 'border-[#38BDF8]/60 bg-[#38BDF8]/12 text-[#7DD3FC] hover:bg-[#38BDF8]/22'
                          : isOff
                            ? 'border-[#A78BFA]/60 bg-[#A78BFA]/12 text-[#C4B5FD] hover:bg-[#A78BFA]/22'
                            : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#F59E0B]'
                    }`}
                  >
                    P{segIdx + 1}–P{segIdx + 2}
                    {tag ? ` · ${tag}` : ''}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-1">
            {Array.from({ length: draftPoints.length - 1 }, (_, segIdx) => {
              const spec = segments.find((s) => s.segmentIndex === segIdx);
              const curve = segmentCurves.find((c) => c.segmentIndex === segIdx);
              const sec = resolvedSections[segIdx];
              const prevSec = segIdx > 0 ? resolvedSections[segIdx - 1] : undefined;
              const segDisplay = resolveDuctSegmentDisplayNameAndInfo({
                segmentIndex: segIdx,
                spec,
                section: sec,
                prevSection: prevSec,
                curve,
                language,
                dimUnit,
                fallbackSegmentPrefix: t.ductSegmentPrefix,
              });
              const isExpanded = selectedSegmentIdx === segIdx;
              const segMode =
                segmentModeByIndex[segIdx] ?? (spec?.source === 'AI' ? 'AI' : 'NORMAL');
              const effShape = spec?.shape ?? sec?.shape ?? draftMeta.shape;
              const segIsRound = effShape === 'ROUND' || effShape === 'FLEX';
              const isSegAiBusy = isAiReading && aiReadingSegmentIndex === segIdx;
              const segKind: 'STRAIGHT' | 'REDUCER' | 'OFFSET' =
                curve?.kind === 'REDUCER' || sec?.isReducer
                  ? 'REDUCER'
                  : curve?.kind === 'OFFSET' || sec?.isOffset
                    ? 'OFFSET'
                    : 'STRAIGHT';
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
              const displayTitle = segDisplay.displayName;
              const effElRef: DuctElevationRef =
                spec?.elevationRef ?? sec?.elevationRef ?? draftMeta.elevationRef ?? 'CL';

              return (
                <div
                  key={segIdx}
                  ref={(el) => {
                    segmentRowRefs.current[segIdx] = el;
                  }}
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
                    className="flex min-h-[42px] w-full items-center justify-between gap-2 px-2 py-1.5 text-start sm:min-h-0 sm:py-1"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-tabular shrink-0 text-[10px] font-bold text-[#F59E0B]">
                          P{segIdx + 1}–P{segIdx + 2}
                        </span>
                        <span className="truncate text-[10.5px] font-semibold text-[#F1F5F9]">
                          {displayTitle}
                        </span>
                        {segKind === 'REDUCER' && (
                          <span className="font-mono-tabular shrink-0 text-[9px] font-bold text-[#38BDF8]">
                            · RED{spec?.autoDetectedKind === 'REDUCER' ? ` · ${t.ductAutoTag}` : ''}
                          </span>
                        )}
                        {segKind === 'OFFSET' && (
                          <span className="font-mono-tabular shrink-0 text-[9px] font-bold text-[#A78BFA]">
                            · OFF{spec?.autoDetectedKind === 'OFFSET' ? ` · ${t.ductAutoTag}` : ''}
                          </span>
                        )}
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
                        {sec?.clMm !== undefined && (
                          <span className="text-[#7DD3FC]">
                            · CL {formatMmForUnit(sec.clMm, dimUnit)}
                          </span>
                        )}
                      </div>
                      {segDisplay.displayInfo && (
                        <div
                          dir="auto"
                          data-testid={`duct-segment-info-text-${segIdx}`}
                          className={`mt-0.5 truncate text-[9.5px] font-mono-tabular ${
                            segKind === 'REDUCER'
                              ? 'text-[#7DD3FC]'
                              : segKind === 'OFFSET'
                                ? 'text-[#C4B5FD]'
                                : 'text-[#94A3B8]'
                          }`}
                        >
                          {segDisplay.displayInfo}
                        </div>
                      )}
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
                      {/* Segment Type Switcher: Straight | Reducer | Offset */}
                      {onChangeSegmentKind && (
                        <div className="flex items-center gap-1.5">
                          <span className="shrink-0 text-[9.5px] font-semibold text-[#94A3B8]">
                            {t.ductSegKindLabel}
                          </span>
                          <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[9.5px]">
                            {(
                              [
                                { id: 'STRAIGHT', label: t.ductSegKindStraight, activeCls: 'bg-[#F59E0B] text-[#0B0F14]' },
                                { id: 'REDUCER', label: t.ductSegKindReducer, activeCls: 'bg-[#38BDF8] text-[#0B0F14]' },
                                { id: 'OFFSET', label: t.ductSegKindOffset, activeCls: 'bg-[#A78BFA] text-[#0B0F14]' },
                              ] as const
                            ).map((kd) => (
                              <button
                                key={kd.id}
                                type="button"
                                data-testid={`duct-seg-kind-${kd.id.toLowerCase()}-${segIdx}`}
                                aria-pressed={segKind === kd.id}
                                onClick={() => onChangeSegmentKind(segIdx, kd.id)}
                                className={`min-h-[36px] rounded px-1 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-0 ${
                                  segKind === kd.id
                                    ? kd.activeCls
                                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                }`}
                              >
                                {kd.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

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
                            className={`min-h-[36px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-0 ${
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
                            className={`min-h-[36px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-0 ${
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
                            className="min-h-[36px] shrink-0 rounded border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-[10.5px] font-medium text-[#94A3B8] hover:border-[#FB7185] hover:text-[#FB7185] sm:min-h-0 sm:px-1.5 sm:text-[10px]"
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
                              className="flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded bg-[#A78BFA] px-2 py-0.5 text-[10.5px] font-bold text-[#0B0F14] transition-colors hover:bg-[#C4B5FD] disabled:opacity-50 sm:min-h-0 sm:text-[10px]"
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
                              className="flex min-h-[38px] flex-1 items-center justify-center gap-1 rounded border border-[#34D399]/60 bg-[#34D399]/15 px-2 py-0.5 text-[10.5px] font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 disabled:opacity-50 sm:min-h-0 sm:text-[10px]"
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
                            placeholder={segDisplay.autoName || t.ductSegNamePlaceholder}
                            onChange={(e) =>
                              onUpdateSegmentSpec(segIdx, {
                                name: e.target.value || undefined,
                                source: 'MANUAL',
                              })
                            }
                            className="min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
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
                                className={`min-h-[38px] flex-1 rounded px-1 py-0.5 font-semibold transition-colors sm:min-h-0 ${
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

                      {/* Dimensions + Elevation + CFM (Unit-Aware mm/cm) */}
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {segIsRound ? (
                          <label className="col-span-2 block">
                            <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                              {t.ductDiameterUnitLabel(dimUnit)}
                            </span>
                            <DimNumberInput
                              dimUnit={dimUnit}
                              testId="duct-seg-dia-input"
                              valueMm={spec?.diameterMm ?? sec?.diameterMm}
                              placeholderMm={draftMeta.diameterMm || '250'}
                              onChangeMm={(_, mmNum) =>
                                onUpdateSegmentSpec(segIdx, {
                                  shape: effShape,
                                  diameterMm: mmNum,
                                  source: 'MANUAL',
                                })
                              }
                              className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                            />
                          </label>
                        ) : (
                          <>
                            <label className="block">
                              <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                                {t.ductWidthUnitLabel(dimUnit)}
                              </span>
                              <DimNumberInput
                                dimUnit={dimUnit}
                                testId="duct-seg-width-input"
                                valueMm={spec?.widthMm ?? sec?.widthMm}
                                placeholderMm={draftMeta.widthMm || '600'}
                                onChangeMm={(_, mmNum) =>
                                  onUpdateSegmentSpec(segIdx, {
                                    shape: 'RECTANGULAR',
                                    widthMm: mmNum,
                                    source: 'MANUAL',
                                  })
                                }
                                className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                              />
                            </label>
                            <label className="block">
                              <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                                {t.ductHeightUnitLabel(dimUnit)}
                              </span>
                              <DimNumberInput
                                dimUnit={dimUnit}
                                testId="duct-seg-height-input"
                                valueMm={spec?.heightMm ?? sec?.heightMm}
                                placeholderMm={draftMeta.heightMm || '400'}
                                onChangeMm={(_, mmNum) =>
                                  onUpdateSegmentSpec(segIdx, {
                                    shape: 'RECTANGULAR',
                                    heightMm: mmNum,
                                    source: 'MANUAL',
                                  })
                                }
                                className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                              />
                            </label>
                          </>
                        )}

                        <label className="block">
                          <span className="mb-0.5 block text-[9.5px] text-[#38BDF8]">
                            {t.ductElevationUnitLabel(dimUnit)}
                          </span>
                          <DimNumberInput
                            dimUnit={dimUnit}
                            allowNegative
                            testId="duct-seg-elevation-input"
                            valueMm={spec?.elevationMm ?? sec?.elevationMm}
                            placeholderMm={draftMeta.elevationMm || '3200'}
                            onChangeMm={(_, mmNum) =>
                              onUpdateSegmentSpec(segIdx, {
                                elevationMm: mmNum,
                                elevationRef: effElRef,
                                source: 'MANUAL',
                              })
                            }
                            className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#38BDF8] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                          />
                        </label>

                        <label className="block">
                          <span className="mb-0.5 block text-[9.5px] text-[#A78BFA]">
                            {t.ductCfmLabel}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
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
                            className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#A78BFA] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                          />
                        </label>
                      </div>

                      {/* Segment EL Ref (CL/BOP/TOP) & BOP/CL/TOP Triad */}
                      <div className="flex flex-wrap items-center justify-between gap-1 rounded border border-[#243040] bg-[#0B0F14]/85 px-1.5 py-1 text-[9.5px]">
                        <div className="flex items-center gap-1">
                          <span className="text-[#94A3B8]">{t.ductElRefLabel}</span>
                          {(['CL', 'BOP', 'TOP'] as const).map((rf) => (
                            <button
                              key={rf}
                              type="button"
                              data-testid={`duct-seg-el-ref-${rf.toLowerCase()}-${segIdx}`}
                              aria-pressed={effElRef === rf}
                              onClick={() =>
                                onUpdateSegmentSpec(segIdx, {
                                  elevationRef: rf,
                                  source: 'MANUAL',
                                })
                              }
                              className={`min-h-[34px] rounded px-2 py-0.5 font-bold transition-colors sm:min-h-0 sm:px-1.5 ${
                                effElRef === rf
                                  ? 'bg-[#38BDF8] text-[#0B0F14]'
                                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                              }`}
                            >
                              {rf === 'CL' ? t.ductElRefCl : rf === 'BOP' ? t.ductElRefBop : t.ductElRefTop}
                            </button>
                          ))}
                        </div>
                        {sec?.bopMm !== undefined && sec?.clMm !== undefined && sec?.topMm !== undefined && (
                          <span dir="ltr" className="font-mono-tabular font-semibold text-[#7DD3FC]">
                            BOP {formatMmForUnit(sec.bopMm, dimUnit)} · CL {formatMmForUnit(sec.clMm, dimUnit)} · TOP {formatMmForUnit(sec.topMm, dimUnit)}
                          </span>
                        )}
                      </div>

                      {/* Parametric Reducer Controls inside Segment Editor */}
                      {segKind === 'REDUCER' && (() => {
                        const segAlign: DuctReducerAlignment =
                          spec?.reducerAlignment ?? curve?.reducerAlignment ?? sec?.reducerAlignment ?? 'MIDDLE';
                        const segSide: DuctEccentricSide =
                          spec?.eccentricSide ?? curve?.eccentricSide ?? sec?.eccentricSide ?? 'CENTER';
                        const prevSec = segIdx > 0 ? resolvedSections?.[segIdx - 1] : undefined;
                        const prevSp = segIdx > 0 ? segments.find((s) => s.segmentIndex === segIdx - 1) : undefined;
                        const inTuple = formatDuctSizeTupleForUnit(
                          sec?.startShape ?? prevSec?.shape ?? prevSp?.shape ?? draftMeta.shape,
                          sec?.startWidthMm ?? prevSec?.widthMm ?? prevSp?.widthMm ?? (Number(draftMeta.widthMm) || undefined),
                          sec?.startHeightMm ?? prevSec?.heightMm ?? prevSp?.heightMm ?? (Number(draftMeta.heightMm) || undefined),
                          sec?.startDiameterMm ?? prevSec?.diameterMm ?? prevSp?.diameterMm ?? (Number(draftMeta.diameterMm) || undefined),
                          dimUnit
                        );
                        const outTuple = formatDuctSizeTupleForUnit(
                          effShape,
                          spec?.widthMm ?? curve?.endWidthMm ?? sec?.widthMm ?? (Number(draftMeta.widthMm) || undefined),
                          spec?.heightMm ?? curve?.endHeightMm ?? sec?.heightMm ?? (Number(draftMeta.heightMm) || undefined),
                          spec?.diameterMm ?? curve?.endDiameterMm ?? sec?.diameterMm ?? (Number(draftMeta.diameterMm) || undefined),
                          dimUnit
                        );
                        return (
                          <div
                            data-testid={`duct-seg-reducer-controls-${segIdx}`}
                            className="space-y-1 rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 p-1.5 text-[9.5px]"
                          >
                            {(inTuple || outTuple) && (
                              <div
                                dir="ltr"
                                className="font-mono-tabular flex flex-wrap items-center justify-between gap-1 rounded bg-[#0B0F14]/85 px-1.5 py-1 text-[10px] font-semibold"
                              >
                                <span className="text-[#94A3B8]">
                                  P{segIdx + 1} In: <b className="text-[#E2E8F0]">{inTuple || '—'}</b>
                                  {segIdx > 0 ? ` (P${segIdx}–P${segIdx + 1})` : ''}
                                </span>
                                <span className="text-[#38BDF8]">
                                  → P{segIdx + 2} Out: <b className="text-[#7DD3FC]">{outTuple || '—'}</b>
                                </span>
                              </div>
                            )}
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="shrink-0 font-semibold text-[#7DD3FC]">
                                {t.ductReducerAlignLabel}
                              </span>
                              <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                                {(
                                  [
                                    { id: 'MIDDLE', label: t.ductAlignMiddle },
                                    { id: 'FLAT_TOP', label: t.ductAlignFlatTop },
                                    { id: 'FLAT_BOTTOM', label: t.ductAlignFlatBottom },
                                  ] as const
                                ).map((al) => (
                                  <button
                                    key={al.id}
                                    type="button"
                                    data-testid={`duct-seg-align-${al.id.toLowerCase()}-${segIdx}`}
                                    aria-pressed={segAlign === al.id}
                                    onClick={() =>
                                      onUpdateSegmentSpec(segIdx, {
                                        reducerAlignment: al.id,
                                        source: 'MANUAL',
                                      })
                                    }
                                    className={`min-h-[36px] rounded px-1 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                                      segAlign === al.id
                                        ? 'bg-[#38BDF8] text-[#0B0F14]'
                                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                    }`}
                                  >
                                    {al.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="shrink-0 font-semibold text-[#94A3B8]">
                                {t.ductEccentricSideLabel}
                              </span>
                              <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                                {(
                                  [
                                    { id: 'CENTER', label: t.ductSideCenter },
                                    { id: 'LEFT', label: t.ductSideLeft },
                                    { id: 'RIGHT', label: t.ductSideRight },
                                  ] as const
                                ).map((sd) => (
                                  <button
                                    key={sd.id}
                                    type="button"
                                    data-testid={`duct-seg-side-${sd.id.toLowerCase()}-${segIdx}`}
                                    aria-pressed={segSide === sd.id}
                                    onClick={() =>
                                      onUpdateSegmentSpec(segIdx, {
                                        eccentricSide: sd.id,
                                        source: 'MANUAL',
                                      })
                                    }
                                    className={`min-h-[36px] rounded px-1 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                                      segSide === sd.id
                                        ? 'bg-[#1B2430] text-[#38BDF8]'
                                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                    }`}
                                  >
                                    {sd.label}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <p className="text-[#7DD3FC]/85">{t.ductReducerTwoWaySyncHint}</p>
                          </div>
                        );
                      })()}

                      {/* Parametric Elevation Offset Controls inside Segment Editor */}
                      {segKind === 'OFFSET' && (() => {
                        const offDir: DuctOffsetDirection =
                          spec?.offsetDirection ?? curve?.offsetDirection ?? sec?.offsetDirection ?? 'DROP';
                        const offDepth =
                          spec?.offsetDepthMm ?? curve?.offsetDepthMm ?? sec?.offsetDepthMm;
                        const offAngle =
                          spec?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? sec?.offsetElbowAngleDeg ?? 45;
                        const slantM = sec?.offsetSlantLengthMeters;
                        return (
                          <div
                            data-testid={`duct-seg-offset-controls-${segIdx}`}
                            className="space-y-1.5 rounded border border-[#A78BFA]/45 bg-[#A78BFA]/10 p-1.5 text-[9.5px]"
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                                {(
                                  [
                                    { id: 'DROP', label: t.ductOffsetDropLabel },
                                    { id: 'RISE', label: t.ductOffsetRiseLabel },
                                    { id: 'LATERAL', label: t.ductOffsetLateralLabel },
                                  ] as const
                                ).map((od) => (
                                  <button
                                    key={od.id}
                                    type="button"
                                    data-testid={`duct-seg-offset-dir-${od.id.toLowerCase()}-${segIdx}`}
                                    aria-pressed={offDir === od.id}
                                    onClick={() =>
                                      onUpdateSegmentSpec(segIdx, {
                                        offsetDirection: od.id,
                                        source: 'MANUAL',
                                      })
                                    }
                                    className={`min-h-[36px] rounded px-1 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                                      offDir === od.id
                                        ? 'bg-[#A78BFA] text-[#0B0F14]'
                                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                    }`}
                                  >
                                    {od.label}
                                  </button>
                                ))}
                              </div>
                              <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                                {([30, 45, 60, 90] as const).map((deg) => (
                                  <button
                                    key={deg}
                                    type="button"
                                    data-testid={`duct-seg-offset-angle-${deg}-${segIdx}`}
                                    aria-pressed={Math.round(offAngle) === deg}
                                    onClick={() =>
                                      onUpdateSegmentSpec(segIdx, {
                                        offsetElbowAngleDeg: deg,
                                        source: 'MANUAL',
                                      })
                                    }
                                    className={`font-mono-tabular min-h-[36px] rounded px-1.5 py-0.5 font-bold transition-colors sm:min-h-0 sm:px-1 ${
                                      Math.round(offAngle) === deg
                                        ? 'bg-[#A78BFA] text-[#0B0F14]'
                                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                    }`}
                                  >
                                    {deg}°
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <label className="flex-1">
                                <span className="mb-0.5 block text-[#C4B5FD]">
                                  {t.ductOffsetDepthUnitLabel(dimUnit)}
                                </span>
                                <DimNumberInput
                                  dimUnit={dimUnit}
                                  testId={`duct-seg-offset-depth-${segIdx}`}
                                  valueMm={offDepth}
                                  placeholderMm="100"
                                  onChangeMm={(_, mmNum) =>
                                    onUpdateSegmentSpec(segIdx, {
                                      offsetDepthMm: mmNum,
                                      offsetDirection: offDir,
                                      offsetElbowAngleDeg: offAngle,
                                      source: 'MANUAL',
                                    })
                                  }
                                  className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#A78BFA] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                                />
                              </label>
                              <div dir="ltr" className="font-mono-tabular space-y-0.5 text-end text-[#C4B5FD]">
                                {slantM !== undefined && slantM > 0 && (
                                  <div className="font-bold">
                                    {t.ductOffsetSlantLabel}: {slantM.toFixed(2)} m
                                  </div>
                                )}
                                <div className="text-[9px] text-[#A78BFA]">
                                  {t.ductOffsetElbowsLabel(offAngle)}
                                </div>
                              </div>
                            </div>

                            <p className="text-[#C4B5FD]/85">{t.ductOffsetAutoSyncedHint}</p>
                          </div>
                        );
                      })()}

                      <input
                        type="text"
                        data-testid="duct-seg-info-input"
                        value={spec?.info ?? ''}
                        placeholder={segDisplay.autoInfo || t.ductSegInfoPlaceholder}
                        onChange={(e) =>
                          onUpdateSegmentSpec(segIdx, {
                            info: e.target.value || undefined,
                            source: 'MANUAL',
                          })
                        }
                        className="min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F59E0B] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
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
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <span className="text-[10px] font-semibold text-[#94A3B8]">
              {t.ductVertexEventsTitle} ({fittingEvents.length})
            </span>
            <div className="flex items-center gap-1">
              {onSelectVertexIndices && draftPoints.length >= 2 && (
                <>
                  <button
                    type="button"
                    data-testid="duct-select-seg-btn"
                    onClick={() => {
                      const baseSeg =
                        selectedSegmentIdx !== null && selectedSegmentIdx !== undefined
                          ? selectedSegmentIdx
                          : Math.min(
                              draftPoints.length - 2,
                              Math.max(0, selectedVertexIdx ?? draftPoints.length - 2)
                            );
                      onSelectVertexIndices(
                        computeSegmentEndpointIndices(baseSeg, draftPoints.length, false)
                      );
                    }}
                    className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold whitespace-nowrap transition-colors ${
                      resolvedSelectedVertexIndices.length === 2 &&
                      draftPoints.length > 2
                        ? 'border-[#38BDF8]/60 bg-[#38BDF8]/20 text-[#38BDF8]'
                        : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#38BDF8]/50'
                    }`}
                  >
                    {t.editBarSegBtn}
                  </button>
                  <button
                    type="button"
                    data-testid="duct-select-all-btn"
                    onClick={() => {
                      if (resolvedSelectedVertexIndices.length >= draftPoints.length) {
                        onSelectVertexIndices([selectedVertexIdx ?? 0]);
                      } else {
                        onSelectVertexIndices(draftPoints.map((_, idx) => idx));
                      }
                    }}
                    className={`rounded border px-1.5 py-0.5 text-[9.5px] font-bold whitespace-nowrap transition-colors ${
                      resolvedSelectedVertexIndices.length >= draftPoints.length
                        ? 'border-[#00E5FF]/60 bg-[#00E5FF]/20 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/50'
                    }`}
                  >
                    {t.editBarAllPtsBtn}
                  </button>
                  {resolvedSelectedVertexIndices.length > 1 && (
                    <span
                      data-testid="duct-selected-pts-count"
                      className="font-mono-tabular text-[9.5px] font-bold text-[#00E5FF] whitespace-nowrap"
                    >
                      {t.editBarSelectedCount(resolvedSelectedVertexIndices.length)}
                    </span>
                  )}
                </>
              )}
              <span className="truncate text-[10px] text-[#64748B]">
                {t.vertexDragOrMidpointHint}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap gap-1">
            {events.map((ev) => {
              const accent = getEventAccentColor(ev.fittingType);
              const isSelected = selectedVertexIdx === ev.vertexIndex;
              const isInMulti = resolvedSelectedVertexIndices.includes(ev.vertexIndex);
              const adjSecIdx = Math.max(
                0,
                Math.min(Math.max(0, draftPoints.length - 2), ev.vertexIndex - 1)
              );
              const adjSec = resolvedSections[adjSecIdx];
              const evDisp =
                ev.fittingType !== 'NONE'
                  ? resolveDuctVertexFittingDisplayNameAndInfo({
                      event: ev,
                      section: adjSec,
                      baseMeta: numericDraftBaseMeta,
                      language,
                      dimUnit,
                    })
                  : null;
              const shortText = evDisp
                ? evDisp.displayInfo
                  ? `${evDisp.displayName} · ${evDisp.displayInfo}`
                  : evDisp.displayName
                : getDuctFittingEventShortLabel(
                    ev,
                    language,
                    draftMeta.elbowRadiusMode,
                    dimUnit,
                    numericDraftBaseMeta
                  );
              return (
                <button
                  key={ev.vertexIndex}
                  type="button"
                  data-testid={`duct-vertex-chip-${ev.vertexIndex}`}
                  onClick={(e) => {
                    if (e.shiftKey && onSelectVertexIndices) {
                      const nextSel =
                        resolvedSelectedVertexIndices.length > 0
                          ? toggleMultiVertexSelection(
                              resolvedSelectedVertexIndices,
                              ev.vertexIndex,
                              draftPoints.length
                            )
                          : [ev.vertexIndex];
                      onSelectVertexIndices(nextSel);
                    } else if (
                      isSelected &&
                      resolvedSelectedVertexIndices.length <= 1
                    ) {
                      setSelectedVertexIdx(null);
                    } else {
                      setSelectedVertexIdx(ev.vertexIndex);
                      onSelectVertexIndices?.([ev.vertexIndex]);
                    }
                  }}
                  className={`font-mono-tabular flex min-h-[38px] items-center gap-1 rounded border px-2 py-0.5 text-[10.5px] font-semibold transition-colors sm:min-h-0 sm:px-1.5 sm:text-[10px] ${
                    isInMulti && resolvedSelectedVertexIndices.length > 1
                      ? 'bg-[#1B2430] ring-1 ring-[#00E5FF]'
                      : isSelected
                        ? 'bg-[#1B2430] ring-1 ring-white/40'
                        : 'bg-[#131A22] hover:bg-[#1B2430]'
                  }`}
                  style={{
                    borderColor:
                      isInMulti && resolvedSelectedVertexIndices.length > 1
                        ? '#00E5FF'
                        : accent,
                    color:
                      isInMulti && resolvedSelectedVertexIndices.length > 1
                        ? '#00E5FF'
                        : accent,
                  }}
                >
                  <span>P{ev.vertexIndex + 1}</span>
                  {shortText && <span>· {shortText}</span>}
                </button>
              );
            })}
          </div>

          {!activeVertexEvent &&
            resolvedSelectedVertexIndices.length > 1 &&
            (onNudgeSelectedVertices || onNudgeVertex) && (
              <div
                data-testid="duct-vertex-nudge-pad"
                className="flex items-center justify-between gap-1 rounded border border-[#00E5FF]/40 bg-[#131A22] px-1.5 py-1"
                dir="ltr"
              >
                <span className="font-mono-tabular text-[10px] font-semibold text-[#00E5FF]">
                  {t.nudgeVertexTitle} · {t.editBarSelectedCount(resolvedSelectedVertexIndices.length)}
                </span>
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    data-testid="duct-nudge-left"
                    onClick={() =>
                      onNudgeSelectedVertices
                        ? onNudgeSelectedVertices(resolvedSelectedVertexIndices, -nudgeStepPx, 0)
                        : onNudgeVertex?.(resolvedSelectedVertexIndices[0], -nudgeStepPx, 0)
                    }
                    className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px] sm:min-w-[28px]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="duct-nudge-up"
                    onClick={() =>
                      onNudgeSelectedVertices
                        ? onNudgeSelectedVertices(resolvedSelectedVertexIndices, 0, -nudgeStepPx)
                        : onNudgeVertex?.(resolvedSelectedVertexIndices[0], 0, -nudgeStepPx)
                    }
                    className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px] sm:min-w-[28px]"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="duct-nudge-down"
                    onClick={() =>
                      onNudgeSelectedVertices
                        ? onNudgeSelectedVertices(resolvedSelectedVertexIndices, 0, nudgeStepPx)
                        : onNudgeVertex?.(resolvedSelectedVertexIndices[0], 0, nudgeStepPx)
                    }
                    className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px] sm:min-w-[28px]"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="duct-nudge-right"
                    onClick={() =>
                      onNudgeSelectedVertices
                        ? onNudgeSelectedVertices(resolvedSelectedVertexIndices, nudgeStepPx, 0)
                        : onNudgeVertex?.(resolvedSelectedVertexIndices[0], nudgeStepPx, 0)
                    }
                    className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px] sm:min-w-[28px]"
                  >
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    data-testid="duct-nudge-step-toggle"
                    onClick={() => setNudgeStepPx((s) => (s === 1 ? 5 : 1))}
                    className="font-mono-tabular min-h-[38px] rounded px-2 text-[10.5px] font-bold text-[#F59E0B] hover:bg-[#1B2430] sm:min-h-[24px] sm:px-1.5 sm:text-[10px]"
                  >
                    {nudgeStepPx === 1 ? t.nudgeStepFine : t.nudgeStepCoarse}
                  </button>
                </div>
              </div>
            )}

          {activeVertexEvent && (
            <div
              data-testid="duct-vertex-editor"
              className="space-y-1.5 border-t border-[#243040] pt-1.5"
            >
              <div className="flex flex-wrap items-center gap-1.5">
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
                  className="min-h-[40px] min-w-[96px] flex-1 rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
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
                    className="flex min-h-[38px] items-center gap-1 rounded border border-[#00E5FF]/50 bg-[#00E5FF]/15 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#00E5FF] hover:bg-[#00E5FF]/25 whitespace-nowrap sm:min-h-0 sm:px-1.5 sm:text-[10px]"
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
                    className="flex min-h-[38px] items-center gap-1 rounded border border-[#FB7185]/40 bg-[#FB7185]/10 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#FB7185] hover:bg-[#FB7185]/20 whitespace-nowrap sm:min-h-0 sm:px-1.5 sm:text-[10px]"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>{t.vertexDeletePointBtn}</span>
                  </button>
                )}
              </div>

              {(onNudgeVertex || onNudgeSelectedVertices) && (
                <div
                  data-testid="duct-vertex-nudge-pad"
                  className="flex items-center justify-between gap-1 rounded border border-[#243040] bg-[#131A22] px-1.5 py-1"
                  dir="ltr"
                >
                  <span className="text-[10px] font-medium text-[#94A3B8]">
                    {resolvedSelectedVertexIndices.length > 1
                      ? `${t.nudgeVertexTitle} (${t.editBarSelectedCount(resolvedSelectedVertexIndices.length)})`
                      : `${t.nudgeVertexTitle} P${activeVertexEvent.vertexIndex + 1}`}
                  </span>
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      data-testid="duct-nudge-left"
                      onClick={() =>
                        resolvedSelectedVertexIndices.length > 1 && onNudgeSelectedVertices
                          ? onNudgeSelectedVertices(resolvedSelectedVertexIndices, -nudgeStepPx, 0)
                          : onNudgeVertex?.(activeVertexEvent.vertexIndex, -nudgeStepPx, 0)
                      }
                      className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px] sm:min-w-[28px]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="duct-nudge-up"
                      onClick={() =>
                        resolvedSelectedVertexIndices.length > 1 && onNudgeSelectedVertices
                          ? onNudgeSelectedVertices(resolvedSelectedVertexIndices, 0, -nudgeStepPx)
                          : onNudgeVertex?.(activeVertexEvent.vertexIndex, 0, -nudgeStepPx)
                      }
                      className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px] sm:min-w-[28px]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="duct-nudge-down"
                      onClick={() =>
                        resolvedSelectedVertexIndices.length > 1 && onNudgeSelectedVertices
                          ? onNudgeSelectedVertices(resolvedSelectedVertexIndices, 0, nudgeStepPx)
                          : onNudgeVertex?.(activeVertexEvent.vertexIndex, 0, nudgeStepPx)
                      }
                      className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px] sm:min-w-[28px]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="duct-nudge-right"
                      onClick={() =>
                        resolvedSelectedVertexIndices.length > 1 && onNudgeSelectedVertices
                          ? onNudgeSelectedVertices(resolvedSelectedVertexIndices, nudgeStepPx, 0)
                          : onNudgeVertex?.(activeVertexEvent.vertexIndex, nudgeStepPx, 0)
                      }
                      className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[24px] sm:min-w-[28px]"
                    >
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="duct-nudge-step-toggle"
                      onClick={() => setNudgeStepPx((s) => (s === 1 ? 5 : 1))}
                      className="font-mono-tabular min-h-[38px] rounded px-2 text-[10.5px] font-bold text-[#F59E0B] hover:bg-[#1B2430] sm:min-h-[24px] sm:px-1.5 sm:text-[10px]"
                    >
                      {nudgeStepPx === 1 ? t.nudgeStepFine : t.nudgeStepCoarse}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5">
                {(activeVertexEvent.fittingType === 'ELBOW_ARC' ||
                  activeVertexEvent.fittingType === 'ELBOW_90' ||
                  activeVertexEvent.fittingType === 'ELBOW_60' ||
                  activeVertexEvent.fittingType === 'ELBOW_45' ||
                  activeVertexEvent.fittingType === 'ELBOW_30' ||
                  activeVertexEvent.fittingType === 'OFFSET') && (
                  <input
                    type="number"
                    inputMode="decimal"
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
                    className="font-mono-tabular min-h-[40px] rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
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
                  const resolvedThroat =
                    activeVertexEvent.throatRadiusMm ??
                    (activeVertexEvent.arcRadiusMm && effW
                      ? Math.max(10, Math.round(activeVertexEvent.arcRadiusMm - effW * 0.5))
                      : undefined);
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
                  const elbowFullLabel = formatPickedElbowSummaryLabel({
                    throatRadiusMm: resolvedThroat,
                    arcRadiusMm: activeVertexEvent.arcRadiusMm,
                    heelRadiusMm: displayedHeel,
                    angleDeg: activeVertexEvent.angleDeg,
                    arcLengthMm: displayedArcLenMm,
                    heelArcLengthMm: displayedHeelArcLenMm,
                    dimUnit,
                    language,
                    includeSource: activeVertexEvent.radiusSource === 'picked from drawing',
                  });
                  return (
                    <>
                      <label className="block">
                        <span className="mb-0.5 block text-[9px] text-[#94A3B8]">
                          {t.ductRadiusMmLabel}
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step={50}
                          data-testid="duct-vertex-radius-input"
                          value={activeVertexEvent.arcRadiusMm ?? ''}
                          placeholder={t.ductRadiusMmLabel}
                          onChange={(e) =>
                            onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                              arcRadiusMm: e.target.value ? Number(e.target.value) : undefined,
                              heelRadiusMm: undefined,
                              throatRadiusMm: undefined,
                              radiusSource: 'manual',
                              detectedFromCad: false,
                            })
                          }
                          className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#34D399] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-0.5 block text-[9px] text-[#34D399]">
                          {t.ductHeelRadiusMmLabel}
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step={50}
                          data-testid="duct-vertex-heel-radius-input"
                          value={displayedHeel ?? ''}
                          placeholder={t.ductHeelRadiusMmLabel}
                          onChange={(e) =>
                            onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                              heelRadiusMm: e.target.value ? Number(e.target.value) : undefined,
                              arcRadiusMm: undefined,
                              throatRadiusMm: undefined,
                              radiusSource: 'manual',
                              detectedFromCad: false,
                            })
                          }
                          className="font-mono-tabular min-h-[40px] w-full rounded border border-[#34D399]/40 bg-[#131A22] px-2 py-1 text-sm text-[#34D399] outline-none focus:border-[#34D399] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                        />
                      </label>
                      <label className="block">
                        <span className="mb-0.5 block text-[9px] text-[#7DD3FC]">
                          {t.ductThroatRadiusMmLabel}
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step={50}
                          data-testid="duct-vertex-throat-radius-input"
                          value={resolvedThroat ?? ''}
                          placeholder={t.ductThroatRadiusMmLabel}
                          onChange={(e) =>
                            onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                              throatRadiusMm: e.target.value ? Number(e.target.value) : undefined,
                              arcRadiusMm: undefined,
                              heelRadiusMm: undefined,
                              radiusSource: 'manual',
                              detectedFromCad: false,
                            })
                          }
                          className="font-mono-tabular min-h-[40px] w-full rounded border border-[#7DD3FC]/40 bg-[#131A22] px-2 py-1 text-sm text-[#7DD3FC] outline-none focus:border-[#7DD3FC] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                        />
                      </label>
                      {elbowFullLabel && (
                        <div
                          data-testid="duct-vertex-total-arc-readout"
                          className="col-span-2 flex flex-wrap items-center justify-between gap-1.5 rounded border border-[#34D399]/35 bg-[#34D399]/10 px-2 py-1 text-[10px]"
                        >
                          <span className="font-mono-tabular font-semibold text-[#A7F3D0]">
                            {elbowFullLabel}
                          </span>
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
                    inputMode="decimal"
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
                    className="font-mono-tabular min-h-[40px] rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#A78BFA] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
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
                    className="font-mono-tabular col-span-2 min-h-[40px] rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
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
                        inputMode="decimal"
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
                        className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                      />
                    ) : (
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="block">
                          <span className="mb-0.5 block text-[9px] text-[#7DD3FC]">
                            {t.ductReducerEndWidthLabel}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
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
                            className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                          />
                        </label>
                        <label className="block">
                          <span className="mb-0.5 block text-[9px] text-[#7DD3FC]">
                            {t.ductReducerEndHeightLabel}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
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
                            className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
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
                      inputMode="decimal"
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
                      className="font-mono-tabular min-h-[40px] w-28 rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#38BDF8] outline-none focus:border-[#38BDF8] sm:min-h-0 sm:w-24 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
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
                placeholder={
                  resolveDuctVertexFittingDisplayNameAndInfo({
                    event: activeVertexEvent,
                    section:
                      resolvedSections[
                        Math.max(
                          0,
                          Math.min(
                            Math.max(0, draftPoints.length - 2),
                            activeVertexEvent.vertexIndex - 1
                          )
                        )
                      ],
                    baseMeta: numericDraftBaseMeta,
                    language,
                    dimUnit,
                  }).autoInfo || t.ductVertexNotePlaceholder
                }
                onChange={(e) =>
                  onUpdateVertexEvent(activeVertexEvent.vertexIndex, {
                    note: e.target.value || undefined,
                    detectedFromCad: false,
                  })
                }
                className="min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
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
        className="min-h-[44px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#F59E0B] sm:min-h-0 sm:px-2 sm:text-[11px]"
      />
        </div>
      )}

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

      {/* Action Footer (sticky so primary Finish/Save action never scrolls out of reach) */}
      <div className="sticky bottom-0 z-10 -mx-2.5 flex flex-wrap items-center gap-1.5 border-t border-[#243040] bg-[#131A22] px-2.5 pt-2 pb-safe sm:pb-2">
        {!isEditingExisting && draftPoints.length > 0 && (
          <>
            <button
              type="button"
              onClick={onUndoLastPoint}
              title={t.quickUndoBtn}
              className="flex min-h-[40px] items-center gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 text-[11px] font-medium text-[#CBD5E1] hover:border-[#00E5FF] hover:text-[#00E5FF] sm:min-h-[34px] sm:px-2"
            >
              <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClearDraft}
              title={t.cancelDrawing}
              className="flex min-h-[40px] items-center gap-1 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-2.5 text-[11px] font-medium text-[#FB7185] hover:bg-[#FB7185]/20 sm:min-h-[34px] sm:px-2"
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
            className="flex min-h-[42px] items-center justify-center gap-1 rounded-lg border border-[#38BDF8]/65 bg-[#38BDF8]/15 px-2.5 text-[11px] font-bold text-[#7DD3FC] transition-colors hover:bg-[#38BDF8]/25 whitespace-nowrap sm:min-h-[34px] sm:px-2 sm:py-1"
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
          className="flex min-h-[44px] flex-1 items-center justify-center gap-1 rounded-lg bg-[#F59E0B] px-3 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] disabled:opacity-40 whitespace-nowrap sm:min-h-[34px] sm:py-1"
        >
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{isEditingExisting ? t.ductUpdateRunBtn : t.finishDuctRun}</span>
        </button>
      </div>
    </div>
    );
  };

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
        <div className="pointer-events-none absolute top-1.5 inset-x-1.5 z-25 flex flex-col gap-1">
          <section
            data-testid="smart-duct-run-hud"
            aria-label={t.toolDuct}
            onPointerDown={(e) => e.stopPropagation()}
            onPointerMove={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="pointer-events-auto flex flex-col gap-1 rounded-xl border border-[#F59E0B]/55 bg-[#131A22] p-1 text-xs shadow-xl"
          >
            {/* Row 1: Live Badge + Full-Label Placement Mode Bar + Finish/Close */}
            <div className="flex items-center justify-between gap-1">
              <span
                data-testid="smart-duct-live-length"
                className="font-mono-tabular shrink-0 rounded-md bg-[#F59E0B]/15 px-2 py-1 text-[10.5px] font-bold text-[#F59E0B] whitespace-nowrap"
              >
                {activeSegmentLengthText
                  ? activeSegmentLengthText
                  : draftPoints.length >= 2
                    ? lengthText
                    : `P${draftPoints.length}`}
              </span>

              <div
                data-testid="duct-placement-mode-bar"
                className="grid min-w-0 flex-1 grid-cols-4 gap-[2px] rounded-lg border border-[#243040] bg-[#0B0F14] p-[2px] text-[10.5px]"
              >
                {(
                  [
                    {
                      id: 'STRAIGHT',
                      label: language === 'ar' ? 'مستقيم' : 'Str',
                      activeCls: 'bg-[#F59E0B] text-[#0B0F14]',
                    },
                    {
                      id: 'ELBOW_ARC',
                      label: pendingArcApex
                        ? `${language === 'ar' ? 'كوع' : 'Arc'} 2/3`
                        : language === 'ar'
                          ? 'كوع'
                          : 'Arc',
                      activeCls: 'bg-[#34D399] text-[#0B0F14]',
                    },
                    {
                      id: 'REDUCER',
                      label: t.ductPlaceReducerShort,
                      activeCls: 'bg-[#38BDF8] text-[#0B0F14]',
                    },
                    {
                      id: 'OFFSET',
                      label: language === 'ar' ? 'أوفست' : 'Off',
                      activeCls: 'bg-[#A78BFA] text-[#0B0F14]',
                    },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`duct-place-${m.id.toLowerCase()}`}
                    aria-pressed={placementMode === m.id}
                    onClick={() => onChangePlacementMode(m.id)}
                    className={`min-h-[40px] rounded-md px-1 font-semibold transition-colors whitespace-nowrap ${
                      placementMode === m.id
                        ? m.activeCls
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {draftPoints.length >= 2 ? (
                <button
                  type="button"
                  data-testid="smart-duct-mobile-finish-btn"
                  aria-label={isEditingExisting ? t.ductUpdateRunBtn : t.finishDuctRun}
                  onClick={onFinishRun}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg bg-[#F59E0B] text-[#0B0F14] hover:bg-[#FBBF24]"
                >
                  <Check className="h-4 w-4 stroke-[2.5]" aria-hidden="true" />
                </button>
              ) : isEditingExisting && onCloseEditor ? (
                <button
                  type="button"
                  aria-label={t.cancel}
                  onClick={onCloseEditor}
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#243040] bg-[#0B0F14] text-[#94A3B8]"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            {/* Row 2: Line Counter + Leader Pick + Snap + Active Size Sheet Toggle + Next Reducer Action */}
            <div className="flex items-center gap-1">
              {lineCounter && (
                <span
                  data-testid="smart-duct-line-counter"
                  title={t.ductLineCounterBadge(
                    lineCounter.activeLineNumber,
                    lineCounter.startedCount,
                    lineCounter.isDraftStarted
                  )}
                  className={`font-mono-tabular flex min-h-[32px] shrink-0 items-center rounded-lg border px-1.5 text-[10px] font-bold whitespace-nowrap ${
                    lineCounter.isDraftStarted
                      ? 'border-[#34D399]/65 bg-[#34D399]/18 text-[#34D399]'
                      : 'border-[#38BDF8]/45 bg-[#38BDF8]/12 text-[#7DD3FC]'
                  }`}
                >
                  #{lineCounter.activeLineNumber} · {lineCounter.startedCount}
                </span>
              )}
              {onTogglePickLeader && (
                <button
                  type="button"
                  data-testid="smart-duct-mobile-pick-leader-btn"
                  aria-label={t.ductPickLeaderBtn}
                  aria-pressed={isPickingLeader}
                  title={t.ductPickLeaderBtn}
                  disabled={isAiReading || isAiReadingLeader}
                  onClick={onTogglePickLeader}
                  className={`flex min-h-[32px] shrink-0 items-center justify-center gap-1 rounded-lg border px-2 text-[10px] font-semibold transition-colors disabled:opacity-45 ${
                    isPickingLeader
                      ? 'border-[#00E5FF] bg-[#00E5FF]/22 text-[#00E5FF]'
                      : 'border-[#00E5FF]/45 bg-[#00E5FF]/10 text-[#7DD3FC]'
                  }`}
                >
                  {isAiReadingLeader ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <CornerUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{language === 'ar' ? 'سهم' : 'Tag'}</span>
                </button>
              )}

              {onChangeDuctSnapMode && (
                <button
                  type="button"
                  data-testid="smart-duct-mobile-snap-btn"
                  onClick={() => onChangeDuctSnapMode(nextMobileSnap)}
                  title={t.ductSnapModeLabel}
                  className={`min-h-[32px] shrink-0 rounded-lg border px-2 text-[10px] font-bold transition-colors whitespace-nowrap ${mobileSnapCls}`}
                >
                  {mobileSnapText}
                </button>
              )}

              <button
                type="button"
                data-testid="smart-duct-mobile-expand-btn"
                aria-expanded={mobileSheetOpen}
                onClick={() => setMobileSheetOpen((v) => !v)}
                className={`font-mono-tabular flex min-h-[40px] min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg border px-2 text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                  mobileSheetOpen
                    ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#F1F5F9]'
                }`}
              >
                <SlidersHorizontal className="h-3 w-3 shrink-0 text-[#F59E0B]" aria-hidden="true" />
                <span className="truncate">{compactSizeSummary}</span>
              </button>

              {!isEditingExisting && draftPoints.length >= 2 && onReducerContinueNewSize && (
                <button
                  type="button"
                  data-testid="smart-duct-mobile-reducer-btn"
                  aria-label={t.ductReducerNextSizeBtn}
                  title={t.ductReducerNextSizeBtn}
                  onClick={() => onReducerContinueNewSize()}
                  className="flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-lg border border-[#38BDF8]/65 bg-[#38BDF8]/18 px-2 text-[10px] font-bold text-[#7DD3FC] hover:bg-[#38BDF8]/30 whitespace-nowrap"
                >
                  <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
                  <span>{language === 'ar' ? 'نقّاص' : 'Red.'}</span>
                </button>
              )}
            </div>
          </section>

          {/* Row 3A: Mobile Inline Reducer Placement Strip */}
          {!mobileSheetOpen && placementMode === 'REDUCER' && onChangeReducerEndMeta && reducerEndMeta && (() => {
            const rShape = reducerEndMeta.shape ?? draftMeta.shape;
            const rIsRound = rShape === 'ROUND' || rShape === 'FLEX';
            const rAlign: DuctReducerAlignment = reducerEndMeta.reducerAlignment ?? 'MIDDLE';
            const rSide: DuctEccentricSide = reducerEndMeta.eccentricSide ?? 'CENTER';
            return (
              <section
                data-testid="smart-duct-mobile-reducer-strip"
                aria-label={t.ductPlaceReducer}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerMove={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto space-y-1 rounded-xl border border-[#38BDF8]/65 bg-[#131A22] p-1.5 text-[10px] shadow-xl"
              >
                <div className="flex items-center gap-1">
                  {rIsRound ? (
                    <label className="flex min-w-0 flex-1 items-center gap-1 rounded border border-[#243040] bg-[#0B0F14] px-2">
                      <span className="shrink-0 font-mono-tabular text-[10px] font-bold text-[#7DD3FC]">Ø2</span>
                      <DimNumberInput
                        dimUnit={dimUnit}
                        testId="duct-mobile-reducer-end-dia"
                        valueMm={reducerEndMeta.diameterMm}
                        placeholderMm="250"
                        onChangeMm={(mmStr) => onChangeReducerEndMeta({ diameterMm: mmStr })}
                        className="font-mono-tabular min-h-[32px] min-w-0 flex-1 bg-transparent py-0.5 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none"
                      />
                    </label>
                  ) : (
                    <>
                      <label className="flex min-w-0 flex-1 items-center gap-1 rounded border border-[#243040] bg-[#0B0F14] px-2">
                        <span className="shrink-0 font-mono-tabular text-[10px] font-bold text-[#7DD3FC]">W2</span>
                        <DimNumberInput
                          dimUnit={dimUnit}
                          testId="duct-mobile-reducer-end-width"
                          valueMm={reducerEndMeta.widthMm}
                          placeholderMm="400"
                          onChangeMm={(mmStr) => onChangeReducerEndMeta({ widthMm: mmStr })}
                          className="font-mono-tabular min-h-[32px] min-w-0 flex-1 bg-transparent py-0.5 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none"
                        />
                      </label>
                      <span className="font-bold text-[#64748B]">×</span>
                      <label className="flex min-w-0 flex-1 items-center gap-1 rounded border border-[#243040] bg-[#0B0F14] px-2">
                        <span className="shrink-0 font-mono-tabular text-[10px] font-bold text-[#7DD3FC]">H2</span>
                        <DimNumberInput
                          dimUnit={dimUnit}
                          testId="duct-mobile-reducer-end-height"
                          valueMm={reducerEndMeta.heightMm}
                          placeholderMm="200"
                          onChangeMm={(mmStr) => onChangeReducerEndMeta({ heightMm: mmStr })}
                          className="font-mono-tabular min-h-[32px] min-w-0 flex-1 bg-transparent py-0.5 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none"
                        />
                      </label>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onChangePlacementMode('STRAIGHT')}
                    aria-label={t.cancel}
                    className="flex min-h-[34px] min-w-[34px] shrink-0 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-[#94A3B8]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <div className="grid grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                    {(
                      [
                        { id: 'MIDDLE', label: t.ductAlignMiddle },
                        { id: 'FLAT_TOP', label: t.ductAlignFlatTop },
                        { id: 'FLAT_BOTTOM', label: t.ductAlignFlatBottom },
                      ] as const
                    ).map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        data-testid={`duct-mobile-reducer-align-${al.id.toLowerCase()}`}
                        aria-pressed={rAlign === al.id}
                        onClick={() => onChangeReducerEndMeta({ reducerAlignment: al.id })}
                        className={`min-h-[32px] truncate rounded px-0.5 font-semibold whitespace-nowrap ${
                          rAlign === al.id
                            ? 'bg-[#38BDF8] text-[#0B0F14]'
                            : 'text-[#94A3B8]'
                        }`}
                      >
                        {al.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                    {(
                      [
                        { id: 'CENTER', label: t.ductSideCenter },
                        { id: 'LEFT', label: t.ductSideLeft },
                        { id: 'RIGHT', label: t.ductSideRight },
                      ] as const
                    ).map((sd) => (
                      <button
                        key={sd.id}
                        type="button"
                        data-testid={`duct-mobile-reducer-side-${sd.id.toLowerCase()}`}
                        aria-pressed={rSide === sd.id}
                        onClick={() => onChangeReducerEndMeta({ eccentricSide: sd.id })}
                        className={`min-h-[32px] truncate rounded px-0.5 font-semibold whitespace-nowrap ${
                          rSide === sd.id
                            ? 'bg-[#1B2430] text-[#38BDF8]'
                            : 'text-[#94A3B8]'
                        }`}
                      >
                        {sd.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Row 3B: Mobile Active Reducer Quick-Adjust Bar (appears automatically once P2-P3 becomes REDUCER) */}
          {!mobileSheetOpen && placementMode !== 'REDUCER' && onUpdateSegmentSpec && draftPoints.length >= 3 && (() => {
            const reducerIndices = Array.from(
              { length: Math.max(0, draftPoints.length - 1) },
              (_, idx) => idx
            ).filter((idx) => {
              const c = segmentCurves.find((sc) => sc.segmentIndex === idx);
              const sec = resolvedSections[idx];
              return c?.kind === 'REDUCER' || sec?.isReducer;
            });
            if (reducerIndices.length === 0) return null;
            const targetIdx =
              selectedSegmentIdx !== null &&
              selectedSegmentIdx !== undefined &&
              reducerIndices.includes(selectedSegmentIdx)
                ? selectedSegmentIdx
                : reducerIndices[reducerIndices.length - 1];
            const spec = segments.find((s) => s.segmentIndex === targetIdx);
            const curve = segmentCurves.find((c) => c.segmentIndex === targetIdx);
            const sec = resolvedSections[targetIdx];
            const endTag =
              curve?.endDiameterMm ?? spec?.diameterMm
                ? `Ø${curve?.endDiameterMm ?? spec?.diameterMm}`
                : curve?.endWidthMm ?? spec?.widthMm
                  ? `${curve?.endWidthMm ?? spec?.widthMm}×${curve?.endHeightMm ?? spec?.heightMm ?? ''}`
                  : '';
            const quickKey = `${targetIdx}:${endTag}`;
            if (dismissedReducerQuickKey === quickKey) return null;
            const segAlign: DuctReducerAlignment =
              spec?.reducerAlignment ?? curve?.reducerAlignment ?? sec?.reducerAlignment ?? 'MIDDLE';
            const segSide: DuctEccentricSide =
              spec?.eccentricSide ?? curve?.eccentricSide ?? sec?.eccentricSide ?? 'CENTER';
            return (
              <section
                data-testid="smart-duct-mobile-active-reducer-bar"
                aria-label={`P${targetIdx + 1}–P${targetIdx + 2}`}
                onPointerDown={(e) => e.stopPropagation()}
                onPointerMove={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                className="pointer-events-auto space-y-1 rounded-xl border border-[#38BDF8]/65 bg-[#131A22] p-1.5 text-[10px] shadow-xl"
              >
                <div className="flex items-center justify-between gap-1.5 px-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSegmentIdx(targetIdx);
                      setMobileSheetOpen(true);
                    }}
                    className="flex min-w-0 items-center gap-1.5 text-start"
                  >
                    <span className="font-mono-tabular shrink-0 rounded bg-[#38BDF8]/18 px-1.5 py-0.5 text-[10px] font-bold text-[#7DD3FC]">
                      P{targetIdx + 1}–P{targetIdx + 2} · {t.ductSegKindReducer}
                    </span>
                    {sec?.sizeText && sec.sizeText !== '—' && (
                      <span dir="ltr" className="font-mono-tabular truncate text-[10px] font-semibold text-[#F1F5F9]">
                        {sec.sizeText}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={t.cancel}
                    onClick={() => setDismissedReducerQuickKey(quickKey)}
                    className="flex min-h-[28px] min-w-[28px] shrink-0 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-[#94A3B8]"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1">
                  <div className="grid grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                    {(
                      [
                        { id: 'MIDDLE', label: t.ductAlignMiddle },
                        { id: 'FLAT_TOP', label: t.ductAlignFlatTop },
                        { id: 'FLAT_BOTTOM', label: t.ductAlignFlatBottom },
                      ] as const
                    ).map((al) => (
                      <button
                        key={al.id}
                        type="button"
                        data-testid={`duct-mobile-quick-align-${al.id.toLowerCase()}`}
                        aria-pressed={segAlign === al.id}
                        onClick={() =>
                          onUpdateSegmentSpec(targetIdx, {
                            reducerAlignment: al.id,
                            source: 'MANUAL',
                          })
                        }
                        className={`min-h-[34px] truncate rounded px-0.5 font-semibold whitespace-nowrap ${
                          segAlign === al.id
                            ? 'bg-[#38BDF8] text-[#0B0F14]'
                            : 'text-[#94A3B8]'
                        }`}
                      >
                        {al.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                    {(
                      [
                        { id: 'CENTER', label: t.ductSideCenter },
                        { id: 'LEFT', label: t.ductSideLeft },
                        { id: 'RIGHT', label: t.ductSideRight },
                      ] as const
                    ).map((sd) => (
                      <button
                        key={sd.id}
                        type="button"
                        data-testid={`duct-mobile-quick-side-${sd.id.toLowerCase()}`}
                        aria-pressed={segSide === sd.id}
                        onClick={() =>
                          onUpdateSegmentSpec(targetIdx, {
                            eccentricSide: sd.id,
                            source: 'MANUAL',
                          })
                        }
                        className={`min-h-[34px] truncate rounded px-0.5 font-semibold whitespace-nowrap ${
                          segSide === sd.id
                            ? 'bg-[#1B2430] text-[#38BDF8]'
                            : 'text-[#94A3B8]'
                        }`}
                      >
                        {sd.label}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            );
          })()}
        </div>

        {mobileSheetOpen && (
          <>
            <div
              className="fixed inset-0 z-40 bg-black/65"
              onClick={() => setMobileSheetOpen(false)}
              aria-hidden="true"
            />
            <section
              data-testid="smart-duct-mobile-sheet"
              aria-label={t.toolDuct}
              onPointerDown={(e) => e.stopPropagation()}
              onPointerMove={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              className="fixed inset-x-0 bottom-0 z-50 max-h-[78dvh] overscroll-y-contain overflow-y-auto rounded-t-2xl border-t border-[#F59E0B]/50 bg-[#131A22] px-1.5 pt-2 text-xs shadow-2xl"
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
                  {lineCounter && (
                    <span
                      className={`font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        lineCounter.isDraftStarted
                          ? 'bg-[#34D399]/20 text-[#34D399]'
                          : 'bg-[#38BDF8]/15 text-[#7DD3FC]'
                      }`}
                    >
                      {t.ductLineCounterBadge(
                        lineCounter.activeLineNumber,
                        lineCounter.startedCount,
                        lineCounter.isDraftStarted
                      )}
                    </span>
                  )}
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
                <div className="flex items-center gap-1.5">
                  {onChangeDimUnit && (
                    <div className="flex items-center rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
                      {(['mm', 'cm'] as const).map((u) => (
                        <button
                          key={u}
                          type="button"
                          data-testid={`duct-mobile-dim-unit-${u}`}
                          aria-pressed={dimUnit === u}
                          onClick={() => onChangeDimUnit(u)}
                          className={`min-h-[36px] rounded px-2 py-0.5 font-mono-tabular font-bold uppercase ${
                            dimUnit === u
                              ? 'bg-[#38BDF8] text-[#0B0F14]'
                              : 'text-[#94A3B8]'
                          }`}
                        >
                          {u}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    aria-label={t.cancel}
                    onClick={() => setMobileSheetOpen(false)}
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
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
      onPointerMove={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-14 start-3 z-25 max-h-[calc(100dvh-13.5rem)] w-[376px] overflow-y-auto rounded-xl border border-[#F59E0B]/55 bg-[#131A22]/96 text-xs shadow-2xl backdrop-blur-sm"
    >
      {/* Header Row: Title + Live Length + GI m² + Quick Finish (when collapsed) + Collapse */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b border-[#243040] bg-[#131A22] px-3 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <Wind className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
          <span className="max-w-[145px] truncate font-semibold text-[#F1F5F9]">
            {draftMeta.mainLineName?.trim() || t.toolDuct}
          </span>
          {lineCounter && (
            <span
              data-testid="smart-duct-line-counter"
              className={`font-mono-tabular whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-bold ${
                lineCounter.isDraftStarted
                  ? 'border border-[#34D399]/50 bg-[#34D399]/18 text-[#34D399]'
                  : 'border border-[#38BDF8]/40 bg-[#38BDF8]/14 text-[#7DD3FC]'
              }`}
            >
              {t.ductLineCounterBadge(
                lineCounter.activeLineNumber,
                lineCounter.startedCount,
                lineCounter.isDraftStarted
              )}
            </span>
          )}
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
          {onChangeDimUnit && (
            <div
              title={t.ductDimUnitLabel}
              className="flex items-center rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[9.5px]"
            >
              {(['mm', 'cm'] as const).map((u) => (
                <button
                  key={u}
                  type="button"
                  data-testid={`duct-dim-unit-${u}`}
                  aria-pressed={dimUnit === u}
                  onClick={() => onChangeDimUnit(u)}
                  className={`font-mono-tabular rounded px-1.5 py-0.5 font-bold uppercase transition-colors ${
                    dimUnit === u
                      ? 'bg-[#38BDF8] text-[#0B0F14]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {u}
                </button>
              ))}
            </div>
          )}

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
});
SmartDuctRunHud.displayName = 'SmartDuctRunHud';
