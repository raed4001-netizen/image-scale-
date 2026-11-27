import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Focus,
  ListPlus,
  Ruler,
  Wind,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  CadAutoScaleInfo,
  CadLayerInfo,
  DuctWallMode,
  HvacSystemCategory,
  MeasurementUnit,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatNumeric } from '../utils/geometry';
import {
  buildDuctOrderCsv,
  computeDuctBuySummary,
} from '../utils/hvacDuctTakeoff';
import { triggerBlobDownload } from '../utils/exportEngine';

interface DuctOrderDrawerProps {
  isOpen: boolean;
  language: AppLanguage;
  projectTitle: string;
  layers: CadLayerInfo[];
  vectorSegments: PdfVectorSegment[];
  shapeCountByLayer?: ReadonlyMap<number, number>;
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  cadAutoScale?: CadAutoScaleInfo | null;
  displayUnit: MeasurementUnit;
  isolatedLayerIndex: number | null;
  onApplyCadAutoScale?: () => void;
  onIsolateLayer?: (layerIndex: number) => void;
  onHoverLayer?: (layerIndex: number | null) => void;
  onCaptureGiantRuns: (layerIndices: number[], wallMode: DuctWallMode) => void;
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

export const DuctOrderDrawer: React.FC<DuctOrderDrawerProps> = ({
  isOpen,
  language,
  projectTitle,
  layers,
  vectorSegments,
  shapeCountByLayer,
  pageWidthPx,
  pageHeightPx,
  calibration,
  cadAutoScale,
  displayUnit,
  isolatedLayerIndex,
  onApplyCadAutoScale,
  onIsolateLayer,
  onHoverLayer,
  onCaptureGiantRuns,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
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

  const selectedLayerSet = useMemo(() => {
    const set = new Set<number>();
    if (!baseRowsSummary) return set;
    for (const r of baseRowsSummary.rows) {
      if (!deselectedIndices.has(r.layerIndex)) {
        set.add(r.layerIndex);
      }
    }
    return set;
  }, [baseRowsSummary, deselectedIndices]);

  const summary = useMemo(() => {
    if (!baseRowsSummary) return null;
    let totalNetValue = 0;
    let totalBuyValue = 0;
    let totalStickCount = 0;
    let totalGiantRunCount = 0;
    for (const row of baseRowsSummary.rows) {
      if (!selectedLayerSet.has(row.layerIndex)) continue;
      totalNetValue += row.netValue;
      totalBuyValue += row.buyValue;
      totalStickCount += row.stickCount;
      totalGiantRunCount += row.giantRunCount;
    }
    return {
      ...baseRowsSummary,
      totalNetValue,
      totalBuyValue,
      totalStickCount,
      totalGiantRunCount,
    };
  }, [baseRowsSummary, selectedLayerSet]);

  if (!isOpen || !summary) return null;

  const toggleLayerChecked = (layerIndex: number) => {
    setDeselectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(layerIndex)) {
        next.delete(layerIndex);
      } else {
        next.add(layerIndex);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setDeselectedIndices(new Set());
  };

  const handleSelectNone = () => {
    setDeselectedIndices(new Set(summary.rows.map((r) => r.layerIndex)));
  };

  const handleExportCsv = () => {
    const { csvContent, filename } = buildDuctOrderCsv(
      projectTitle,
      summary,
      language,
      selectedLayerSet
    );
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, filename);
  };

  const selectedIndicesArr = Array.from(selectedLayerSet).filter((idx) => idx >= -1);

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
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[78dvh] w-full shrink-0 flex-col rounded-t-2xl border-t border-[#243040] bg-[#131A22] shadow-2xl sm:static sm:z-20 sm:h-full sm:max-h-none sm:w-[400px] sm:max-w-[420px] sm:rounded-none sm:border-t-0 sm:border-s sm:shadow-none"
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
          <div className="flex items-center justify-between gap-2 border-b border-[#34D399]/30 bg-[#34D399]/10 px-4 py-2.5">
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

        {/* Estimator Controls */}
        <div className="space-y-2.5 border-b border-[#243040] bg-[#0B0F14]/70 px-4 py-3 text-xs">
          {/* Wall Deduction Mode */}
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

          {/* Waste Allowance + Stick Section Length */}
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

          {/* Layer Scope & Selection Actions */}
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
              <span className="font-mono-tabular">{summary.rows.length}</span>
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

        {/* Duct Layers List */}
        <div
          className="flex-1 divide-y divide-[#243040]/70 overflow-y-auto"
          onMouseLeave={() => onHoverLayer?.(null)}
        >
          {summary.rows.length === 0 ? (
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
            summary.rows.map((row) => {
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
                    checked ? 'bg-transparent hover:bg-[#1B2430]/60' : 'opacity-50 hover:opacity-80'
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
                      {summary.calibrated && row.stickCount > 0 ? ` · ${row.stickCount} pcs` : ''}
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

        {/* Buy Length Summary & Actions Footer */}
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
                {t.ductBuyLengthLabel} (+{summary.wastePercent}%)
              </span>
              <span
                data-testid="duct-total-buy-length"
                className="font-mono-tabular text-base font-bold text-[#F59E0B]"
              >
                {formatNumeric(summary.totalBuyValue)}{' '}
                <span className="text-[11px] font-normal text-[#F59E0B]/80">
                  {summary.unitShort}
                </span>
              </span>
            </div>

            <div className="text-end">
              <span className="block text-[10px] font-medium uppercase tracking-wider text-[#94A3B8]">
                {t.ductSticksCountLabel} ({stickLengthMeters}m)
              </span>
              <span
                data-testid="duct-total-pieces"
                className="font-mono-tabular text-sm font-bold text-[#38BDF8]"
              >
                {summary.calibrated ? summary.totalStickCount : '—'}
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
              disabled={selectedLayerSet.size === 0}
              onClick={handleExportCsv}
              className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#131A22] px-3 py-2 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B] disabled:opacity-40 whitespace-nowrap shrink-0 sm:min-h-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.ductExportCsvBtn}</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};
