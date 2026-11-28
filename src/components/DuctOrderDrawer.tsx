import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crosshair,
  Download,
  Eye,
  Focus,
  Layers,
  ListPlus,
  Loader2,
  Ruler,
  Sparkles,
  Wind,
  Wrench,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  CadAutoScaleInfo,
  CadCurvePrimitive,
  CadGpuBlockInstances,
  CadLayerInfo,
  CadTextAnnotation,
  DuctFittingGroupRow,
  DuctWallMode,
  HvacSystemCategory,
  MeasurementUnit,
  PageCalibration,
  PdfVectorSegment,
  SymbolMatchResult,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatNumeric } from '../utils/geometry';
import { computeDuctBuySummary } from '../utils/hvacDuctTakeoff';
import {
  buildFullHvacBomCsv,
  computeDuctSizeSchedule,
  detectDuctFittings,
} from '../utils/hvacFittingsAndSizesEngine';
import { triggerBlobDownload } from '../utils/exportEngine';

export type DuctDrawerTab = 'LAYERS' | 'SIZES' | 'FITTINGS';

interface DuctOrderDrawerProps {
  isOpen: boolean;
  language: AppLanguage;
  projectTitle: string;
  layers: CadLayerInfo[];
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  blockInstances?: CadGpuBlockInstances;
  textAnnotations?: CadTextAnnotation[];
  hiddenLayerIndices?: ReadonlySet<number>;
  shapeCountByLayer?: ReadonlyMap<number, number>;
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  cadAutoScale?: CadAutoScaleInfo | null;
  displayUnit: MeasurementUnit;
  isolatedLayerIndex: number | null;
  systemFilter: HvacSystemCategory | 'ALL';
  onChangeSystemFilter: (sys: HvacSystemCategory | 'ALL') => void;
  isSystemIsolated: boolean;
  onIsolateSystem: (sys: HvacSystemCategory) => void;
  onClearSystemIsolation: () => void;
  activeFittingGroupKey: string | null;
  onToggleFittingGroupHighlight: (group: DuctFittingGroupRow | null) => void;
  isSymbolMatchMode: boolean;
  onToggleSymbolMatchMode: () => void;
  symbolMatchResult: SymbolMatchResult | null;
  onClearSymbolMatch: () => void;
  onApplyCadAutoScale?: () => void;
  onIsolateLayer?: (layerIndex: number) => void;
  onHoverLayer?: (layerIndex: number | null) => void;
  onCaptureGiantRuns: (layerIndices: number[], wallMode: DuctWallMode) => void;
  onAiSnapDucts?: () => void;
  isAiDuctScanning?: boolean;
  aiDuctError?: string | null;
  aiDuctSummary?: string | null;
  onClose: () => void;
}

const WASTE_OPTIONS = [0, 5, 10, 15] as const;
const STICK_LENGTH_OPTIONS_M = [1.2, 1.5, 2.4, 3.0] as const;

const SYSTEM_ACCENTS: Record<HvacSystemCategory, string> = {
  SUPPLY: '#38BDF8',
  RETURN: '#34D399',
  EXHAUST: '#FB7185',
  FRESH: '#22D3EE',
  FLEX: '#A78BFA',
  MAIN_DUCT: '#F59E0B',
  OTHER: '#94A3B8',
};

const SYSTEM_ORDER: HvacSystemCategory[] = [
  'SUPPLY',
  'RETURN',
  'EXHAUST',
  'FRESH',
  'MAIN_DUCT',
  'FLEX',
  'OTHER',
];

export const DuctOrderDrawer: React.FC<DuctOrderDrawerProps> = ({
  isOpen,
  language,
  projectTitle,
  layers,
  vectorSegments,
  curvePrimitives = [],
  blockInstances,
  textAnnotations = [],
  hiddenLayerIndices,
  shapeCountByLayer,
  pageWidthPx,
  pageHeightPx,
  calibration,
  cadAutoScale,
  displayUnit,
  isolatedLayerIndex,
  systemFilter,
  onChangeSystemFilter,
  isSystemIsolated,
  onIsolateSystem,
  onClearSystemIsolation,
  activeFittingGroupKey,
  onToggleFittingGroupHighlight,
  isSymbolMatchMode,
  onToggleSymbolMatchMode,
  symbolMatchResult,
  onClearSymbolMatch,
  onApplyCadAutoScale,
  onIsolateLayer,
  onHoverLayer,
  onCaptureGiantRuns,
  onAiSnapDucts,
  isAiDuctScanning = false,
  aiDuctError = null,
  aiDuctSummary = null,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const [activeTab, setActiveTab] = useState<DuctDrawerTab>('LAYERS');
  const [wallMode, setWallMode] = useState<DuctWallMode>('AUTO');
  const [wastePercent, setWastePercent] = useState<number>(10);
  const [stickLengthMeters, setStickLengthMeters] = useState<number>(1.2);
  const [includeAllLayers, setIncludeAllLayers] = useState<boolean>(false);
  const [deselectedIndices, setDeselectedIndices] = useState<Set<number>>(new Set());

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      onHoverLayer?.(null);
    }
  }, [isOpen, onHoverLayer]);

  const baseRowsSummary = useMemo(() => {
    if (!isOpen) return null;
    return computeDuctBuySummary({
      layers,
      vectorSegments,
      shapeCountByLayer,
      pageWidthPx,
      pageHeightPx,
      calibration,
      displayUnit,
      language,
      wallMode,
      wastePercent,
      stickLengthMeters,
      includeAllLayers,
    });
  }, [
    isOpen,
    layers,
    vectorSegments,
    shapeCountByLayer,
    pageWidthPx,
    pageHeightPx,
    calibration,
    displayUnit,
    language,
    wallMode,
    wastePercent,
    stickLengthMeters,
    includeAllLayers,
  ]);

  const availableSystems = useMemo(() => {
    if (!baseRowsSummary) return [];
    const present = new Set<HvacSystemCategory>();
    for (const r of baseRowsSummary.rows) present.add(r.system);
    return SYSTEM_ORDER.filter((s) => present.has(s));
  }, [baseRowsSummary]);

  const filteredLayerRows = useMemo(() => {
    if (!baseRowsSummary) return [];
    if (systemFilter === 'ALL') return baseRowsSummary.rows;
    return baseRowsSummary.rows.filter((r) => r.system === systemFilter);
  }, [baseRowsSummary, systemFilter]);

  const selectedLayerSet = useMemo(() => {
    const set = new Set<number>();
    for (const r of filteredLayerRows) {
      if (!deselectedIndices.has(r.layerIndex)) {
        set.add(r.layerIndex);
      }
    }
    return set;
  }, [filteredLayerRows, deselectedIndices]);

  const summary = useMemo(() => {
    if (!baseRowsSummary) return null;
    let totalNetValue = 0;
    let totalBuyValue = 0;
    let totalStickCount = 0;
    let totalGiantRunCount = 0;
    for (const row of filteredLayerRows) {
      if (!selectedLayerSet.has(row.layerIndex)) continue;
      totalNetValue += row.netValue;
      totalBuyValue += row.buyValue;
      totalStickCount += row.stickCount;
      totalGiantRunCount += row.giantRunCount;
    }
    return {
      ...baseRowsSummary,
      rows: filteredLayerRows,
      totalNetValue,
      totalBuyValue,
      totalStickCount,
      totalGiantRunCount,
    };
  }, [baseRowsSummary, filteredLayerRows, selectedLayerSet]);

  const fittingSummary = useMemo(() => {
    if (!isOpen) return { fittings: [], groups: [], totalCount: 0 };
    return detectDuctFittings({
      layers,
      vectorSegments,
      curvePrimitives,
      blockInstances,
      textAnnotations,
      pageWidthPx,
      pageHeightPx,
      hiddenLayerIndices,
      systemFilter,
      language,
    });
  }, [
    isOpen,
    layers,
    vectorSegments,
    curvePrimitives,
    blockInstances,
    textAnnotations,
    pageWidthPx,
    pageHeightPx,
    hiddenLayerIndices,
    systemFilter,
    language,
  ]);

  const customSymbolGroup = useMemo<DuctFittingGroupRow | null>(() => {
    if (!symbolMatchResult || symbolMatchResult.matches.length === 0) return null;
    return {
      key: 'CUSTOM_SYMBOL::MATCH',
      kind: 'CUSTOM_SYMBOL',
      label: `${t.fittingKinds.CUSTOM_SYMBOL}: ${symbolMatchResult.signatureLabel}`,
      system: 'MAIN_DUCT',
      count: symbolMatchResult.matches.length,
      sizeBreakdown: `${symbolMatchResult.source === 'CAD_BLOCK' ? 'CAD Block' : 'Vector Match'}`,
      items: symbolMatchResult.matches.map((m, idx) => ({
        id: `sym-match-${idx}`,
        kind: 'CUSTOM_SYMBOL',
        label: symbolMatchResult.signatureLabel,
        system: 'MAIN_DUCT',
        layerIndex: m.layerIndex,
        center: m.center,
        radiusNorm: symbolMatchResult.radiusNorm,
        source: 'SYMBOL_MATCH',
        confidence: m.score,
        boundsNorm: m.boundsNorm,
      })),
    };
  }, [symbolMatchResult, t.fittingKinds.CUSTOM_SYMBOL]);

  const combinedFittingGroups = useMemo(() => {
    if (!customSymbolGroup) return fittingSummary.groups;
    return [customSymbolGroup, ...fittingSummary.groups];
  }, [customSymbolGroup, fittingSummary.groups]);

  const sizeSummary = useMemo(() => {
    if (!isOpen) return null;
    return computeDuctSizeSchedule({
      layers,
      vectorSegments,
      textAnnotations,
      fittings: fittingSummary.fittings,
      pageWidthPx,
      pageHeightPx,
      calibration,
      displayUnit,
      language,
      wallMode,
      wastePercent,
      stickLengthMeters,
      includeAllLayers,
      selectedLayerIndices: selectedLayerSet,
      systemFilter,
      hiddenLayerIndices,
    });
  }, [
    isOpen,
    layers,
    vectorSegments,
    textAnnotations,
    fittingSummary.fittings,
    pageWidthPx,
    pageHeightPx,
    calibration,
    displayUnit,
    language,
    wallMode,
    wastePercent,
    stickLengthMeters,
    includeAllLayers,
    selectedLayerSet,
    systemFilter,
    hiddenLayerIndices,
  ]);

  if (!isOpen || !summary || !sizeSummary) return null;

  const toggleLayerChecked = (layerIndex: number) => {
    setDeselectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(layerIndex)) next.delete(layerIndex);
      else next.add(layerIndex);
      return next;
    });
  };

  const handleSelectAll = () => setDeselectedIndices(new Set());
  const handleSelectNone = () =>
    setDeselectedIndices(new Set(filteredLayerRows.map((r) => r.layerIndex)));

  const handleExportBomCsv = () => {
    const { csvContent, filename } = buildFullHvacBomCsv({
      projectTitle,
      language,
      layerSummary: summary,
      sizeSummary,
      fittingSummary: {
        ...fittingSummary,
        groups: combinedFittingGroups,
        totalCount: fittingSummary.totalCount + (customSymbolGroup?.count ?? 0),
      },
      selectedLayerIndices: selectedLayerSet,
      systemFilter,
    });
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, filename);
  };

  const selectedIndicesArr = Array.from(selectedLayerSet).filter((idx) => idx >= -1);
  const totalFittingsDisplay =
    fittingSummary.totalCount + (customSymbolGroup?.count ?? 0);

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-black/55 backdrop-blur-[1px] sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        data-testid="duct-order-drawer"
        aria-label={t.ductOrderTitle}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[82dvh] w-full shrink-0 flex-col rounded-t-2xl border-t border-[#243040] bg-[#131A22] shadow-2xl sm:static sm:z-20 sm:h-full sm:max-h-none sm:w-[420px] sm:max-w-[440px] sm:rounded-none sm:border-t-0 sm:border-s sm:shadow-none"
      >
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-[#243040] px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Wind className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
              <h2 className="truncate text-sm font-semibold text-[#F1F5F9]">
                {t.ductOrderTitle}
              </h2>
            </div>
            <p className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
              {t.ductOrderSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0 sm:p-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Uncalibrated CAD 1:1 Auto-Scale Callout */}
        {!calibration && cadAutoScale && onApplyCadAutoScale && (
          <div className="flex items-center justify-between gap-2 border-b border-[#34D399]/30 bg-[#34D399]/10 px-4 py-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#34D399]">
                <Ruler className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{t.cadScaleDetected(cadAutoScale.label)}</span>
              </div>
              <p className="text-[11px] text-[#CBD5E1]">{t.ductScaleBannerBody}</p>
            </div>
            <button
              type="button"
              data-testid="duct-apply-cad-scale-btn"
              onClick={onApplyCadAutoScale}
              className="flex shrink-0 items-center gap-1 rounded-lg bg-[#34D399] px-2.5 py-1.5 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#6EE7B7]"
            >
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.applyAutoScaleBtn}</span>
            </button>
          </div>
        )}

        {/* Rapid AI Snap & Symbol Count Bar */}
        <div className="space-y-1.5 border-b border-[#243040] bg-[#0B0F14]/90 px-4 py-2.5">
          <div className="flex items-center gap-2">
            {onAiSnapDucts && (
              <button
                type="button"
                data-testid="duct-ai-snap-btn"
                disabled={isAiDuctScanning}
                onClick={onAiSnapDucts}
                className="flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#A78BFA]/50 bg-[#A78BFA]/15 px-2.5 py-1.5 text-xs font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/25 disabled:opacity-50 whitespace-nowrap"
              >
                {isAiDuctScanning ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isAiDuctScanning ? t.aiSnapDuctsScanning : t.aiSnapDuctsBtn}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="duct-count-similar-btn"
              aria-pressed={isSymbolMatchMode}
              onClick={onToggleSymbolMatchMode}
              className={`flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                isSymbolMatchMode
                  ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                  : 'border-[#34D399]/50 bg-[#34D399]/10 text-[#34D399] hover:bg-[#34D399]/20'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {isSymbolMatchMode ? t.ductCountSimilarActive : t.ductCountSimilarBtn}
              </span>
            </button>
          </div>

          {aiDuctError && (
            <p data-testid="duct-ai-error" className="text-[11px] leading-snug text-[#FB7185]">
              {t.aiErrorPrefix}: {aiDuctError}
            </p>
          )}
          {aiDuctSummary && !aiDuctError && (
            <p className="text-[11px] leading-snug text-[#34D399]">{aiDuctSummary}</p>
          )}
        </div>

        {/* HVAC System Quick-Filter + System Isolation Strip */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[#243040] bg-[#0B0F14]/60 px-4 py-2">
          <button
            type="button"
            data-testid="duct-sys-filter-all"
            aria-pressed={systemFilter === 'ALL'}
            onClick={() => onChangeSystemFilter('ALL')}
            className={`shrink-0 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
              systemFilter === 'ALL'
                ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#F59E0B]'
                : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {t.ductSystemAll}
          </button>
          {availableSystems.map((sys) => {
            const active = systemFilter === sys;
            const accent = SYSTEM_ACCENTS[sys];
            return (
              <button
                key={sys}
                type="button"
                data-testid={`duct-sys-filter-${sys.toLowerCase()}`}
                aria-pressed={active}
                onClick={() => onChangeSystemFilter(active ? 'ALL' : sys)}
                className={`flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1B2430] text-[#F1F5F9]'
                    : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
                style={active ? { borderColor: accent, color: accent } : undefined}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: accent }}
                  aria-hidden="true"
                />
                <span>{t.ductSystems[sys]}</span>
              </button>
            );
          })}

          {(systemFilter !== 'ALL' || isSystemIsolated) && (
            <button
              type="button"
              data-testid="duct-isolate-system-btn"
              onClick={() => {
                if (isSystemIsolated) onClearSystemIsolation();
                else if (systemFilter !== 'ALL') onIsolateSystem(systemFilter);
              }}
              className={`ms-auto flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                isSystemIsolated
                  ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]'
                  : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF] hover:text-[#00E5FF]'
              }`}
            >
              <Focus className="h-3 w-3" aria-hidden="true" />
              <span>{isSystemIsolated ? t.ductShowAllSystemsBtn : t.ductIsolateSystemBtn}</span>
            </button>
          )}
        </div>

        {/* 3 Clean View Tabs: By Layer | Sizes & m² | Fittings */}
        <div
          role="tablist"
          aria-label={t.ductOrderTitle}
          className="grid grid-cols-3 gap-1 border-b border-[#243040] bg-[#0B0F14] px-4 py-1.5 text-[11px]"
        >
          <button
            type="button"
            role="tab"
            data-testid="duct-tab-layers"
            aria-selected={activeTab === 'LAYERS'}
            onClick={() => setActiveTab('LAYERS')}
            className={`flex items-center justify-center gap-1 rounded-md py-1.5 font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'LAYERS'
                ? 'bg-[#1B2430] text-[#F59E0B]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.ductTabLayers}</span>
            <span className="font-mono-tabular text-[10px] opacity-80">
              ({filteredLayerRows.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="duct-tab-sizes"
            aria-selected={activeTab === 'SIZES'}
            onClick={() => setActiveTab('SIZES')}
            className={`flex items-center justify-center gap-1 rounded-md py-1.5 font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'SIZES'
                ? 'bg-[#1B2430] text-[#38BDF8]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Ruler className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.ductTabSizes}</span>
            <span className="font-mono-tabular text-[10px] opacity-80">
              ({sizeSummary.rows.length})
            </span>
          </button>

          <button
            type="button"
            role="tab"
            data-testid="duct-tab-fittings"
            aria-selected={activeTab === 'FITTINGS'}
            onClick={() => setActiveTab('FITTINGS')}
            className={`flex items-center justify-center gap-1 rounded-md py-1.5 font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'FITTINGS'
                ? 'bg-[#1B2430] text-[#34D399]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.ductTabFittings}</span>
            <span className="font-mono-tabular text-[10px] opacity-80">
              ({totalFittingsDisplay})
            </span>
          </button>
        </div>

        {/* TAB 1: BY LAYER (Estimator Controls + Duct Layers List) */}
        {activeTab === 'LAYERS' && (
          <>
            <div className="space-y-2.5 border-b border-[#243040] bg-[#0B0F14]/70 px-4 py-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#94A3B8]">
                  {t.ductWallModeLabel}
                </span>
                <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[11px]">
                  {(
                    [
                      { id: 'AUTO', label: t.ductWallModeAuto },
                      { id: 'CENTERLINE', label: t.ductWallModeCenterline },
                      { id: 'RAW', label: t.ductWallModeRaw },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`duct-wall-mode-${opt.id.toLowerCase()}`}
                      onClick={() => setWallMode(opt.id)}
                      className={`rounded px-2 py-1 font-medium transition-colors whitespace-nowrap ${
                        wallMode === opt.id
                          ? 'bg-[#1B2430] text-[#F59E0B]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    {t.ductWasteLabel}
                  </span>
                  <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[11px]">
                    {WASTE_OPTIONS.map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        data-testid={`duct-waste-${pct}`}
                        onClick={() => setWastePercent(pct)}
                        className={`font-mono-tabular flex-1 rounded py-1 text-center font-medium transition-colors ${
                          wastePercent === pct
                            ? 'bg-[#1B2430] text-[#F59E0B]'
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        +{pct}%
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="mb-1 block text-[11px] font-medium text-[#94A3B8]">
                    {t.ductStickLenLabel}
                  </span>
                  <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[11px]">
                    {STICK_LENGTH_OPTIONS_M.map((lenM) => (
                      <button
                        key={lenM}
                        type="button"
                        data-testid={`duct-stick-${lenM}`}
                        onClick={() => setStickLengthMeters(lenM)}
                        className={`font-mono-tabular flex-1 rounded py-1 text-center font-medium transition-colors ${
                          stickLengthMeters === lenM
                            ? 'bg-[#1B2430] text-[#38BDF8]'
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {lenM}m
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  data-testid="duct-all-layers-toggle"
                  onClick={() => setIncludeAllLayers((v) => !v)}
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                    includeAllLayers
                      ? 'border-[#00E5FF]/60 bg-[#00E5FF]/15 text-[#00E5FF]'
                      : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#334155]'
                  }`}
                >
                  {includeAllLayers ? t.ductIncludeAllLayers : t.ductDuctLayersOnly}
                  {' · '}
                  <span className="font-mono-tabular">{filteredLayerRows.length}</span>
                </button>

                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    type="button"
                    onClick={handleSelectAll}
                    className="font-medium text-[#38BDF8] hover:underline"
                  >
                    {t.ductSelectAllBtn}
                  </button>
                  <span className="text-[#334155]">·</span>
                  <button
                    type="button"
                    onClick={handleSelectNone}
                    className="font-medium text-[#94A3B8] hover:text-[#F1F5F9] hover:underline"
                  >
                    {t.ductSelectNoneBtn}
                  </button>
                </div>
              </div>
            </div>

            <div
              className="flex-1 divide-y divide-[#243040]/70 overflow-y-auto"
              onMouseLeave={() => onHoverLayer?.(null)}
            >
              {filteredLayerRows.length === 0 ? (
                <div className="space-y-3 p-6 text-center text-xs leading-relaxed text-[#94A3B8]">
                  <p>{t.ductEmptyLayers}</p>
                  {!includeAllLayers && (
                    <button
                      type="button"
                      onClick={() => setIncludeAllLayers(true)}
                      className="rounded-lg border border-[#243040] bg-[#1B2430] px-3 py-1.5 font-semibold text-[#00E5FF] hover:border-[#00E5FF]"
                    >
                      {t.ductIncludeAllLayers}
                    </button>
                  )}
                </div>
              ) : (
                filteredLayerRows.map((row) => {
                  const checked = selectedLayerSet.has(row.layerIndex);
                  const isIsolated = isolatedLayerIndex === row.layerIndex;
                  const sysColor = SYSTEM_ACCENTS[row.system];
                  return (
                    <div
                      key={row.layerIndex}
                      data-testid={`duct-layer-row-${row.layerIndex}`}
                      onMouseEnter={() => {
                        if (row.layerIndex >= 0) onHoverLayer?.(row.layerIndex);
                      }}
                      className={`flex items-center gap-2.5 px-3.5 py-2.5 transition-colors ${
                        checked
                          ? 'bg-transparent hover:bg-[#1B2430]/60'
                          : 'opacity-50 hover:opacity-80'
                      }`}
                    >
                      <input
                        type="checkbox"
                        data-testid={`duct-layer-check-${row.layerIndex}`}
                        checked={checked}
                        onChange={() => toggleLayerChecked(row.layerIndex)}
                        aria-label={row.layerName}
                        className="h-4 w-4 shrink-0 cursor-pointer accent-[#F59E0B]"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: sysColor }}
                            aria-hidden="true"
                          />
                          <span className="truncate text-xs font-semibold text-[#F1F5F9]">
                            {row.layerName}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#94A3B8]">
                          <span style={{ color: sysColor }} className="font-medium">
                            {t.ductSystems[row.system]}
                          </span>
                          <span className="font-mono-tabular">
                            {t.ductSegmentsLabel(row.segmentCount)}
                          </span>
                          <span className="font-mono-tabular text-[#64748B]">
                            {row.wallDivisor === 2 ? t.ductDoubleWallTag : t.ductSingleLineTag}
                          </span>
                        </div>
                      </div>

                      <div className="shrink-0 text-end">
                        <div className="font-mono-tabular text-xs font-bold text-[#F59E0B]">
                          {formatNumeric(row.buyValue)} {summary.unitShort}
                        </div>
                        <div className="font-mono-tabular text-[10px] text-[#94A3B8]">
                          {formatNumeric(row.netValue)} {summary.unitShort}
                          {summary.calibrated && row.stickCount > 0
                            ? ` · ${row.stickCount} pcs`
                            : ''}
                        </div>
                      </div>

                      {row.layerIndex >= 0 && onIsolateLayer && (
                        <button
                          type="button"
                          onClick={() => onIsolateLayer(row.layerIndex)}
                          title={t.layersIsolate}
                          aria-label={`${t.layersIsolate} ${row.layerName}`}
                          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors ${
                            isIsolated
                              ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]'
                              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#00E5FF] hover:text-[#00E5FF]'
                          }`}
                        >
                          <Focus className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* TAB 2: SIZES & GI SHEET AREA (m²) */}
        {activeTab === 'SIZES' && (
          <div
            data-testid="duct-sizes-panel"
            className="flex-1 divide-y divide-[#243040]/70 overflow-y-auto"
          >
            {!sizeSummary.calibrated && (
              <div className="border-b border-[#F59E0B]/30 bg-[#F59E0B]/10 px-4 py-2 text-[11px] text-[#FBBF24]">
                {t.ductSizeCalibrateHint}
              </div>
            )}
            {sizeSummary.rows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#94A3B8]">{t.ductNoSizesNotice}</div>
            ) : (
              sizeSummary.rows.map((s) => {
                const sysColor = SYSTEM_ACCENTS[s.system];
                return (
                  <div
                    key={s.sizeKey}
                    data-testid={`duct-size-row-${s.sizeKey}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-[#1B2430]/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: sysColor }}
                          aria-hidden="true"
                        />
                        <span className="font-mono-tabular truncate text-xs font-bold text-[#F1F5F9]">
                          {s.sizeKey}
                        </span>
                        {s.gaugeLabel !== '—' && (
                          <span className="font-mono-tabular rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[10px] font-semibold text-[#CBD5E1]">
                            {s.gaugeLabel}
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#94A3B8]">
                        <span style={{ color: sysColor }}>{t.ductSystems[s.system]}</span>
                        <span className="font-mono-tabular">
                          {t.ductSegmentsLabel(s.segmentCount)}
                        </span>
                        {s.fittingsCount > 0 && (
                          <span className="font-mono-tabular text-[#34D399]">
                            {s.fittingsCount} fit
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 text-end">
                      <div className="font-mono-tabular text-xs font-bold text-[#38BDF8]">
                        {s.surfaceAreaSqM > 0
                          ? `${s.surfaceAreaSqM.toFixed(1)} m²`
                          : `${formatNumeric(s.buyLengthInUnit)} ${sizeSummary.unitShort}`}
                      </div>
                      <div className="font-mono-tabular text-[10px] text-[#94A3B8]">
                        {formatNumeric(s.buyLengthInUnit)} {sizeSummary.unitShort}
                        {sizeSummary.calibrated && s.stickCount > 0 ? ` · ${s.stickCount} pcs` : ''}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* TAB 3: AUTOMATIC FITTINGS & SYMBOL MATCHES */}
        {activeTab === 'FITTINGS' && (
          <div
            data-testid="duct-fittings-panel"
            className="flex-1 divide-y divide-[#243040]/70 overflow-y-auto"
          >
            {symbolMatchResult && (
              <div className="flex items-center justify-between gap-2 bg-[#00E5FF]/10 px-4 py-2 text-[11px] text-[#00E5FF]">
                <span className="truncate font-semibold">
                  {t.ductSymbolMatchFoundNotice(
                    symbolMatchResult.matches.length,
                    symbolMatchResult.signatureLabel
                  )}
                </span>
                <button
                  type="button"
                  onClick={onClearSymbolMatch}
                  className="shrink-0 rounded border border-[#00E5FF]/40 px-1.5 py-0.5 text-[10px] hover:bg-[#00E5FF]/20"
                >
                  {t.cancel}
                </button>
              </div>
            )}

            {combinedFittingGroups.length === 0 ? (
              <div className="space-y-2 p-6 text-center text-xs text-[#94A3B8]">
                <p>{t.ductNoFittingsNotice}</p>
                <p className="text-[11px] text-[#64748B]">{t.ductSymbolMatchPrompt}</p>
              </div>
            ) : (
              combinedFittingGroups.map((grp, idx) => {
                const isActive = activeFittingGroupKey === grp.key;
                const sysColor = SYSTEM_ACCENTS[grp.system];
                return (
                  <div
                    key={grp.key}
                    data-testid={`duct-fitting-row-${grp.kind.toLowerCase()}`}
                    className={`flex items-center justify-between gap-2 px-4 py-2.5 transition-colors ${
                      isActive ? 'bg-[#1B2430]' : 'hover:bg-[#1B2430]/50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: sysColor }}
                          aria-hidden="true"
                        />
                        <span className="truncate text-xs font-semibold text-[#F1F5F9]">
                          {grp.label}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#94A3B8]">
                        <span style={{ color: sysColor }}>{t.ductSystems[grp.system]}</span>
                        {grp.sizeBreakdown && (
                          <span className="truncate font-mono-tabular text-[#64748B]">
                            {grp.sizeBreakdown}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="font-mono-tabular rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-xs font-bold text-[#34D399]">
                        ×{grp.count}
                      </span>
                      <button
                        type="button"
                        data-testid={`duct-highlight-fitting-${idx}`}
                        aria-pressed={isActive}
                        onClick={() => onToggleFittingGroupHighlight(isActive ? null : grp)}
                        title={t.ductHighlightOnCanvasBtn}
                        aria-label={`${t.ductHighlightOnCanvasBtn} ${grp.label}`}
                        className={`flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                          isActive
                            ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                            : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#00E5FF] hover:text-[#00E5FF]'
                        }`}
                      >
                        <Eye className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Buy Length / Sheet Area / Fittings Summary & Actions Footer */}
        <div className="space-y-3 border-t border-[#243040] bg-[#0B0F14] p-4 pb-safe">
          <div className="grid grid-cols-3 gap-2">
            <div>
              <span className="block text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
                {t.ductNetLengthLabel}
              </span>
              <span
                data-testid="duct-total-net-length"
                className="font-mono-tabular text-sm font-semibold text-[#F1F5F9]"
              >
                {formatNumeric(summary.totalNetValue)}{' '}
                <span className="text-[11px] font-normal text-[#94A3B8]">
                  {summary.unitShort}
                </span>
              </span>
            </div>

            <div>
              <span className="block text-[10px] font-medium uppercase tracking-wider text-[#F59E0B]">
                {activeTab === 'SIZES'
                  ? t.ductTotalSheetAreaLabel
                  : `${t.ductBuyLengthLabel} (+${summary.wastePercent}%)`}
              </span>
              <span
                data-testid="duct-total-buy-length"
                className="font-mono-tabular text-base font-bold text-[#F59E0B]"
              >
                {activeTab === 'SIZES' ? (
                  <>
                    {sizeSummary.totalSurfaceAreaSqM > 0
                      ? sizeSummary.totalSurfaceAreaSqM.toFixed(1)
                      : '—'}{' '}
                    <span className="text-[11px] font-normal text-[#F59E0B]/80">m²</span>
                  </>
                ) : (
                  <>
                    {formatNumeric(summary.totalBuyValue)}{' '}
                    <span className="text-[11px] font-normal text-[#F59E0B]/80">
                      {summary.unitShort}
                    </span>
                  </>
                )}
              </span>
            </div>

            <div className="text-end">
              <span className="block text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
                {activeTab === 'FITTINGS'
                  ? t.ductTotalFittingsLabel
                  : `${t.ductSticksCountLabel} (${stickLengthMeters}m)`}
              </span>
              <span
                data-testid="duct-total-pieces"
                className="font-mono-tabular text-sm font-bold text-[#38BDF8]"
              >
                {activeTab === 'FITTINGS'
                  ? totalFittingsDisplay
                  : summary.calibrated
                    ? summary.totalStickCount
                    : '—'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="duct-capture-runs-btn"
              disabled={selectedIndicesArr.length === 0}
              onClick={() => onCaptureGiantRuns(selectedIndicesArr, wallMode)}
              className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#F59E0B] px-3 py-2 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] disabled:opacity-40 whitespace-nowrap sm:min-h-0"
            >
              <ListPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.ductCaptureRunsBtn}</span>
            </button>

            <button
              type="button"
              data-testid="duct-export-csv-btn"
              disabled={selectedLayerSet.size === 0 && combinedFittingGroups.length === 0}
              onClick={handleExportBomCsv}
              className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#131A22] px-3 py-2 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B] disabled:opacity-40 whitespace-nowrap shrink-0 sm:min-h-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.ductExportBomCsvBtn}</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
