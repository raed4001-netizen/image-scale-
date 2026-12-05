import React from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  CornerUpRight,
  Download,
  Eye,
  GitCompareArrows,
  Globe,
  Hand,
  HelpCircle,
  Layers,
  Link2,
  Magnet,
  MessageSquare,
  MoreHorizontal,
  Palette,
  Pentagon,
  Redo2,
  Ruler,
  ScanLine,
  SlidersHorizontal,
  Sparkles,
  TableProperties,
  Tag,
  Trash2,
  Triangle,
  Undo2,
  Wind,
  X,
} from 'lucide-react';
import type {
  AppLanguage,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  Project,
  RenderedPage,
  ToolMode,
  UserPreferences,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import { formatNumeric } from '../../utils/geometry';
import { DwgScene, parseDwgBufferFast, subscribeDwgHydration } from '../../utils/dwgEngine';
import type { CadDiffViewMode } from '../../types/scalemeter';
import {
  LINE_COLOR_PALETTE,
  PDF_SCALE_RATIOS,
  STROKE_WIDTH_OPTIONS,
  UNITS,
} from './workspaceConstants';

export interface WorkspaceTopHeaderBarProps {
  project: Project;
  language: AppLanguage;
  isRtl: boolean;
  displayUnit: MeasurementUnit;
  currentPageIndex: number;
  effectivePageCount: number;
  dwgLayouts: Array<{ index: number; name: string }>;
  renderedPage: RenderedPage | null;
  activeDwgScene: DwgScene | undefined;
  dwgLayersCount: number;
  visibleLayersCount: number;
  currentCalibration: PageCalibration | undefined;
  pxPerDisplayUnit: number | null;
  applyScaleToAllPages: boolean;
  currentPageMeasurementsCount: number;
  undoCount: number;
  redoCount: number;
  viewportWidth: number;
  isAiSelectOpen: boolean;
  isAiSelecting: boolean;
  isAiPanelOpen: boolean;
  isAiScanning: boolean;
  isDiffLoading: boolean;
  diffRevisionDoc: { filename: string; rootScene: DwgScene } | null;
  diffInputRef: React.RefObject<HTMLInputElement | null>;
  isDuctOrderOpen: boolean;
  isLayersOpen: boolean;
  isQuantitiesOpen: boolean;
  isDisplayMenuOpen: boolean;
  isCommandsOpen: boolean;
  isMobileMoreOpen: boolean;
  onBack: () => void;
  onChangePageIndex: React.Dispatch<React.SetStateAction<number>>;
  onOpenPageNav: () => void;
  onOpenCalModal: (opts: {
    p1: NormalizedPoint;
    p2: NormalizedPoint;
    isEditExisting: boolean;
  }) => void;
  onApplyCadAutoScale: () => void;
  onApplyPdfRatio: (ratio: number) => void;
  onStartScaleTool: () => void;
  onCopyScaleToAllPages: () => void;
  onClearCalibration: (clearAllPages: boolean) => void;
  onToggleAiSelectOpen: () => void;
  onOpenAiSelectMobile: () => void;
  onRunAiScan: () => void;
  onToggleDuctOrder: () => void;
  onToggleLayers: () => void;
  onToggleQuantities: () => void;
  onChangeUnit: (unit: MeasurementUnit) => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleDisplayMenu: () => void;
  onOpenDisplayMenuMobile: () => void;
  onToggleCommands: () => void;
  onOpenCommandsMobile: () => void;
  onToggleLanguage: () => void;
  onOpenExport: () => void;
  onToggleMobileMore: () => void;
  onCloseMobileMore: () => void;
  setIsDiffLoading: React.Dispatch<React.SetStateAction<boolean>>;
  setDiffRevisionDoc: React.Dispatch<
    React.SetStateAction<{ filename: string; rootScene: DwgScene } | null>
  >;
  setDiffViewMode: React.Dispatch<React.SetStateAction<CadDiffViewMode>>;
  showToast: (
    msg: string,
    action?: { label: string; layerIndex: number } | null
  ) => void;
}

export const WorkspaceTopHeaderBar: React.FC<WorkspaceTopHeaderBarProps> = ({
  project,
  language,
  isRtl,
  displayUnit,
  currentPageIndex,
  effectivePageCount,
  dwgLayouts,
  renderedPage,
  activeDwgScene,
  dwgLayersCount,
  visibleLayersCount,
  currentCalibration,
  pxPerDisplayUnit,
  applyScaleToAllPages,
  currentPageMeasurementsCount,
  undoCount,
  redoCount,
  viewportWidth,
  isAiSelectOpen,
  isAiSelecting,
  isAiPanelOpen,
  isAiScanning,
  isDiffLoading,
  diffRevisionDoc,
  diffInputRef,
  isDuctOrderOpen,
  isLayersOpen,
  isQuantitiesOpen,
  isDisplayMenuOpen,
  isCommandsOpen,
  isMobileMoreOpen,
  onBack,
  onChangePageIndex,
  onOpenPageNav,
  onOpenCalModal,
  onApplyCadAutoScale,
  onApplyPdfRatio,
  onStartScaleTool,
  onCopyScaleToAllPages,
  onClearCalibration,
  onToggleAiSelectOpen,
  onOpenAiSelectMobile,
  onRunAiScan,
  onToggleDuctOrder,
  onToggleLayers,
  onToggleQuantities,
  onChangeUnit,
  onUndo,
  onRedo,
  onToggleDisplayMenu,
  onOpenDisplayMenuMobile,
  onToggleCommands,
  onOpenCommandsMobile,
  onToggleLanguage,
  onOpenExport,
  onToggleMobileMore,
  onCloseMobileMore,
  setIsDiffLoading,
  setDiffRevisionDoc,
  setDiffViewMode,
  showToast,
}) => {
  const t = TRANSLATIONS[language];
  const BackIcon = isRtl ? ArrowRight : ArrowLeft;
  void viewportWidth;

  return (
    <>
      <header className="relative z-30 flex items-center justify-between gap-1 border-b border-[#243040] bg-[#131A22] px-1.5 py-1.5 sm:flex-wrap sm:gap-2 sm:px-3 sm:py-2">
        {/* Zone 1: Back, Project Title & Desktop PDF Pager */}
        <div className="flex shrink-0 items-center gap-1.5 sm:min-w-0 sm:gap-2">
          <button
            type="button"
            onClick={onBack}
            aria-label={t.backToProjects}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#1B2430] px-1.5 py-1 text-xs font-medium text-[#F1F5F9] transition-colors hover:border-[#00E5FF]/60 whitespace-nowrap shrink-0 sm:min-h-0 sm:min-w-0 sm:px-2.5 sm:py-1.5"
          >
            <BackIcon className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t.backToProjects}</span>
          </button>

          <h1 className="hidden max-w-[130px] truncate text-sm font-semibold text-[#F1F5F9] md:block md:max-w-[190px]">
            {project.title}
          </h1>

          {effectivePageCount > 1 && (
            <div className="hidden items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 shrink-0 sm:flex">
              <button
                type="button"
                disabled={currentPageIndex === 0}
                onClick={() => onChangePageIndex((p) => Math.max(0, p - 1))}
                className="rounded-md p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] disabled:opacity-30"
                aria-label="Previous page"
              >
                {isRtl ? (
                  <ChevronRight className="h-3.5 w-3.5" />
                ) : (
                  <ChevronLeft className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={onOpenPageNav}
                aria-label={t.pagesNavigatorTitle}
                title={t.pagesNavigatorTitle}
                className="font-mono-tabular flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium text-[#F1F5F9] transition-colors hover:bg-[#1B2430] hover:text-[#00E5FF] whitespace-nowrap"
              >
                <Layers className="h-3 w-3 text-[#00E5FF]" aria-hidden="true" />
                <span>{t.pageCounter(currentPageIndex + 1, effectivePageCount)}</span>
              </button>
              <button
                type="button"
                disabled={currentPageIndex >= effectivePageCount - 1}
                onClick={() =>
                  onChangePageIndex((p) => Math.min(effectivePageCount - 1, p + 1))
                }
                className="rounded-md p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] disabled:opacity-30"
                aria-label="Next page"
              >
                {isRtl ? (
                  <ChevronLeft className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          )}

          {/* Model Space & Paper Space Layout Tabs */}
          {project.sourceType === 'DWG' && dwgLayouts.length > 1 && (
            <div
              role="tablist"
              aria-label={t.layoutsTabHint}
              className="hidden max-w-[320px] items-center gap-1 overflow-x-auto rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 lg:flex"
            >
              {dwgLayouts.map((layout) => {
                const active = layout.index === currentPageIndex;
                return (
                  <button
                    key={layout.index}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => onChangePageIndex(layout.index)}
                    className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {layout.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Mobile Compact Scale Pill (Visible only on < sm) */}
        <div className="flex min-w-0 flex-1 items-center justify-center overflow-hidden sm:hidden">
          {currentCalibration && pxPerDisplayUnit ? (
            <button
              type="button"
              onClick={() =>
                onOpenCalModal({
                  p1: currentCalibration.p1,
                  p2: currentCalibration.p2,
                  isEditExisting: true,
                })
              }
              className={`flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border px-2 text-[10.5px] font-semibold ${
                currentCalibration.cadAutoApplied
                  ? 'border-[#34D399]/60 bg-[#34D399]/15 text-[#34D399]'
                  : 'border-[#FFB300]/50 bg-[#FFB300]/10 text-[#FFB300]'
              }`}
            >
              <Ruler className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="font-mono-tabular truncate" dir="ltr">
                1{t.units[displayUnit].short}={formatNumeric(pxPerDisplayUnit)}px
              </span>
            </button>
          ) : renderedPage?.cadAutoScale ? (
            <button
              type="button"
              onClick={onApplyCadAutoScale}
              className="flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2 text-[10.5px] font-semibold text-[#34D399]"
            >
              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{renderedPage.cadAutoScale.label}</span>
            </button>
          ) : renderedPage?.detectedPdfScale ? (
            <button
              type="button"
              onClick={() => onApplyPdfRatio(renderedPage.detectedPdfScale!.ratio)}
              className="flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2 text-[10.5px] font-semibold text-[#34D399]"
            >
              <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{renderedPage.detectedPdfScale.label}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onStartScaleTool}
              className="flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-[#FFB300]/50 bg-[#FFB300]/10 px-2 text-[10.5px] font-medium text-[#FFB300]"
            >
              <Ruler className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{t.toolScale}</span>
            </button>
          )}
        </div>

        {/* Desktop Zone 2: Effortless 3-in-1 Scale Control Hub */}
        <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
          {currentCalibration && pxPerDisplayUnit ? (
            <div
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                currentCalibration.cadAutoApplied
                  ? 'border-[#34D399]/55 bg-[#34D399]/10'
                  : 'border-[#FFB300]/50 bg-[#FFB300]/10'
              }`}
            >
              <Ruler
                className={`h-3.5 w-3.5 shrink-0 ${
                  currentCalibration.cadAutoApplied ? 'text-[#34D399]' : 'text-[#FFB300]'
                }`}
                aria-hidden="true"
              />
              {currentCalibration.cadAutoApplied && (
                <span
                  data-testid="cad-autoscale-active-badge"
                  className="rounded bg-[#34D399]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#34D399] whitespace-nowrap"
                >
                  {t.cadAutoScaleBadge}
                </span>
              )}
              <span
                className={`font-mono-tabular font-semibold ${
                  currentCalibration.cadAutoApplied ? 'text-[#34D399]' : 'text-[#FFB300]'
                }`}
                dir="ltr"
              >
                {t.scaleReadout(t.units[displayUnit].short, formatNumeric(pxPerDisplayUnit))}
              </span>
              <button
                type="button"
                data-testid="change-scale-btn"
                onClick={() =>
                  onOpenCalModal({
                    p1: currentCalibration.p1,
                    p2: currentCalibration.p2,
                    isEditExisting: true,
                  })
                }
                className="ms-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#F1F5F9] underline decoration-[#FFB300]/60 underline-offset-2 hover:text-[#FFB300] whitespace-nowrap"
              >
                {currentCalibration.cadAutoApplied ? t.cadChangeScaleBtn : t.editCalibration}
              </button>
              {project.pageCount > 1 && (
                <button
                  type="button"
                  onClick={onCopyScaleToAllPages}
                  title={t.copyScaleToAll}
                  aria-label={t.copyScaleToAll}
                  className="rounded p-1 text-[#F1F5F9] transition-colors hover:bg-[#FFB300]/20 hover:text-[#FFB300]"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                onClick={() => onClearCalibration(applyScaleToAllPages)}
                title={t.cancelScale}
                className="flex items-center gap-1 rounded border border-[#FB7185]/40 bg-[#FB7185]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/25 whitespace-nowrap"
              >
                <X className="h-3 w-3" aria-hidden="true" />
                <span>{t.cancelScale}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {renderedPage?.cadAutoScale && (
                <button
                  type="button"
                  data-testid="cad-autoscale-btn"
                  onClick={onApplyCadAutoScale}
                  className="flex items-center gap-1.5 rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2.5 py-1.5 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.cadScaleDetected(renderedPage.cadAutoScale.label)}</span>
                  <span className="rounded bg-[#34D399] px-1.5 py-0.5 text-[10px] font-bold text-[#0B0F14]">
                    {t.applyAutoScaleBtn}
                  </span>
                </button>
              )}

              {renderedPage?.detectedPdfScale && (
                <button
                  type="button"
                  onClick={() => onApplyPdfRatio(renderedPage.detectedPdfScale!.ratio)}
                  className="flex items-center gap-1.5 rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2.5 py-1.5 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap"
                >
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.autoScaleDetected(renderedPage.detectedPdfScale.label)}</span>
                  <span className="rounded bg-[#34D399] px-1.5 py-0.5 text-[10px] font-bold text-[#0B0F14]">
                    {t.applyAutoScaleBtn}
                  </span>
                </button>
              )}

              {renderedPage?.pdfPointsWidth && (
                <select
                  value=""
                  onChange={(e) => {
                    const val = Number.parseInt(e.target.value, 10);
                    if (val > 0) onApplyPdfRatio(val);
                  }}
                  aria-label={t.pdfRatioPlaceholder}
                  className="font-mono-tabular rounded-lg border border-[#243040] bg-[#0B0F14] px-2 py-1.5 text-xs font-medium text-[#CBD5E1] outline-none hover:border-[#FFB300]/60 focus:border-[#FFB300]"
                >
                  <option value="" disabled>
                    {t.pdfRatioPlaceholder}
                  </option>
                  {PDF_SCALE_RATIOS.map((r) => (
                    <option key={r} value={r}>
                      1:{r}
                    </option>
                  ))}
                </select>
              )}

              <button
                type="button"
                onClick={onStartScaleTool}
                className="flex items-center gap-1.5 rounded-lg border border-[#FFB300]/50 bg-[#FFB300]/10 px-2.5 py-1.5 text-xs font-medium text-[#FFB300] transition-colors hover:bg-[#FFB300]/20 whitespace-nowrap"
              >
                <Ruler className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.uncalibratedBanner}</span>
              </button>
            </div>
          )}
        </div>

        {/* Zone 3: Mobile Compact Actions + Desktop Full Toolbar */}
        <div className="flex items-center gap-1 shrink-0 sm:gap-1.5">
          {/* Desktop AI Line Selector */}
          <button
            type="button"
            data-testid="ai-select-line-btn"
            disabled={!renderedPage || isAiSelecting}
            onClick={onToggleAiSelectOpen}
            className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex ${
              isAiSelectOpen
                ? 'border-[#A78BFA] bg-[#A78BFA]/20 text-[#A78BFA]'
                : 'border-[#A78BFA]/50 bg-[#A78BFA]/10 text-[#A78BFA] hover:bg-[#A78BFA]/20'
            } disabled:opacity-40`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.aiSelectLineBtn}</span>
          </button>

          {/* Desktop AI Scan */}
          <button
            type="button"
            disabled={!renderedPage || isAiScanning}
            onClick={onRunAiScan}
            className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex ${
              isAiPanelOpen
                ? 'border-[#A78BFA] bg-[#A78BFA]/15 text-[#A78BFA]'
                : 'border-[#A78BFA]/50 bg-[#A78BFA]/10 text-[#A78BFA] hover:bg-[#A78BFA]/20'
            } disabled:opacity-40`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isAiScanning ? t.aiScanning : t.aiScanBtn}</span>
          </button>

          {/* DWG Revision Comparison Trigger */}
          {project.sourceType === 'DWG' && activeDwgScene && (
            <>
              <button
                type="button"
                disabled={isDiffLoading}
                onClick={() => diffInputRef.current?.click()}
                title={t.compareRevisionBtn}
                className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap sm:flex ${
                  diffRevisionDoc
                    ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]'
                    : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9] hover:border-[#00E5FF]/60'
                } disabled:opacity-50`}
              >
                <GitCompareArrows className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline">
                  {isDiffLoading ? t.diffLoading : t.compareRevisionBtn}
                </span>
              </button>
              <input
                ref={diffInputRef}
                type="file"
                accept=".dwg,.dxf"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  setIsDiffLoading(true);
                  try {
                    const buf = await file.arrayBuffer();
                    const revScene = await parseDwgBufferFast(buf, file.name);
                    setDiffRevisionDoc({ filename: file.name, rootScene: revScene });
                    setDiffViewMode('OVERLAY');
                    subscribeDwgHydration(revScene, undefined, (hydrated) => {
                      setDiffRevisionDoc((curr) =>
                        curr && curr.filename === file.name
                          ? { filename: file.name, rootScene: hydrated }
                          : curr
                      );
                    });
                  } catch {
                    showToast(t.diffError);
                  } finally {
                    setIsDiffLoading(false);
                  }
                }}
                className="hidden"
              />
            </>
          )}

          {/* HVAC Duct Order & Buy-Lengths Toggle */}
          {renderedPage && (renderedPage.vectorSegments.length > 0 || dwgLayersCount > 0) && (
            <button
              type="button"
              data-testid="duct-order-btn"
              onClick={onToggleDuctOrder}
              aria-label={t.ductOrderBtn}
              aria-expanded={isDuctOrderOpen}
              className={`flex min-h-[42px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:gap-1.5 sm:px-2.5 sm:py-1.5 sm:text-xs ${
                isDuctOrderOpen
                  ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#F59E0B]'
                  : 'border-[#F59E0B]/45 bg-[#1B2430] text-[#F59E0B] hover:border-[#F59E0B] hover:bg-[#F59E0B]/10'
              }`}
            >
              <Wind className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sm:hidden">{language === 'ar' ? 'دكت' : 'Duct'}</span>
              <span className="hidden sm:inline">{t.ductOrderBtn}</span>
            </button>
          )}

          {/* DWG Layers Toggle (both Mobile & Desktop when DWG has layers) */}
          {dwgLayersCount > 0 && (
            <button
              type="button"
              data-testid="layers-toggle-btn"
              onClick={onToggleLayers}
              aria-label={t.layersBtn}
              aria-expanded={isLayersOpen}
              className={`flex min-h-[42px] items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:gap-1.5 sm:px-2.5 sm:py-1.5 ${
                isLayersOpen
                  ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                  : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9] hover:border-[#00E5FF]/60'
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden md:inline">{t.layersBtn}</span>
              <span className="font-mono-tabular text-[10px] text-[#94A3B8] sm:hidden">
                {visibleLayersCount}
              </span>
              <span className="font-mono-tabular hidden text-[11px] text-[#94A3B8] sm:inline">
                ({visibleLayersCount}/{dwgLayersCount})
              </span>
            </button>
          )}

          {/* Quantities Toggle (both Mobile & Desktop) */}
          <button
            type="button"
            onClick={onToggleQuantities}
            aria-label={t.quantitiesBtn}
            aria-expanded={isQuantitiesOpen}
            className={`flex min-h-[42px] items-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-0 sm:gap-1.5 sm:px-2.5 sm:py-1.5 ${
              isQuantitiesOpen
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9] hover:border-[#00E5FF]/60'
            }`}
          >
            <TableProperties className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden md:inline">{t.quantitiesBtn}</span>
            <span className="font-mono-tabular text-[10px] text-[#94A3B8] sm:hidden">
              {currentPageMeasurementsCount}
            </span>
            <span className="font-mono-tabular hidden text-[11px] text-[#94A3B8] sm:inline">
              ({currentPageMeasurementsCount})
            </span>
          </button>

          {/* Desktop-only Unit, Undo/Redo, Commands, Language */}
          <select
            value={displayUnit}
            onChange={(e) => onChangeUnit(e.target.value as MeasurementUnit)}
            aria-label={t.defaultUnitLabel}
            className="font-mono-tabular hidden rounded-lg border border-[#243040] bg-[#0B0F14] px-2 py-1.5 text-xs font-medium text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:block"
          >
            {UNITS.map((u) => (
              <option key={u} value={u}>
                {t.units[u].short}
              </option>
            ))}
          </select>

          <div className="hidden items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 sm:flex">
            <button
              type="button"
              disabled={undoCount === 0}
              onClick={onUndo}
              title={t.undo}
              aria-label={t.undo}
              className="rounded-md p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={redoCount === 0}
              onClick={onRedo}
              title={t.redo}
              aria-label={t.redo}
              className="rounded-md p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            data-testid="workspace-settings-btn"
            onClick={onToggleDisplayMenu}
            title={t.settingsPanelTitle}
            aria-label={t.settingsPanelTitle}
            aria-expanded={isDisplayMenuOpen}
            className={`hidden items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:flex ${
              isDisplayMenuOpen
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                : 'border-[#243040] bg-[#1B2430] text-[#CBD5E1] hover:border-[#00E5FF]/60 hover:text-[#F1F5F9]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">{t.settingsOpenBtnLabel}</span>
          </button>

          <button
            type="button"
            onClick={onToggleCommands}
            title={t.commandsBtn}
            aria-label={t.commandsBtn}
            aria-expanded={isCommandsOpen}
            className={`hidden items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap sm:flex ${
              isCommandsOpen
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                : 'border-[#243040] bg-[#1B2430] text-[#94A3B8] hover:border-[#00E5FF]/60 hover:text-[#F1F5F9]'
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">{t.commandsBtn}</span>
          </button>

          <button
            type="button"
            onClick={onToggleLanguage}
            aria-label={t.languageToggleLabel}
            className="hidden items-center gap-1 rounded-lg border border-[#243040] bg-[#1B2430] px-2.5 py-1.5 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#00E5FF] whitespace-nowrap sm:flex"
          >
            <Globe className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.languageToggleLabel}</span>
          </button>

          {/* Export CTA */}
          <button
            type="button"
            onClick={onOpenExport}
            aria-label={t.exportBtn}
            className="flex min-h-[42px] min-w-[42px] items-center justify-center gap-1.5 rounded-lg bg-[#00E5FF] px-2 py-1 text-xs font-semibold text-[#0B0F14] transition-colors hover:bg-[#33ECFF] whitespace-nowrap sm:min-h-0 sm:min-w-0 sm:px-3 sm:py-1.5"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">{t.exportBtn}</span>
          </button>

          {/* Mobile More Overflow Trigger */}
          <button
            type="button"
            onClick={onToggleMobileMore}
            aria-label={t.moreActions}
            aria-expanded={isMobileMoreOpen}
            className={`flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border transition-colors sm:hidden ${
              isMobileMoreOpen
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9]'
            }`}
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Mobile Overflow More Menu Popover */}
        {isMobileMoreOpen && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute top-full inset-x-2 z-50 mt-1.5 mx-auto max-w-sm space-y-3 rounded-2xl border border-[#243040] bg-[#131A22] p-3.5 shadow-2xl sm:hidden"
          >
            <div className="flex items-center justify-between border-b border-[#243040] pb-2">
              <span className="truncate text-xs font-semibold text-[#F1F5F9]">{project.title}</span>
              <button
                type="button"
                onClick={onCloseMobileMore}
                aria-label={t.cancel}
                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {effectivePageCount > 1 && (
              <div className="space-y-1.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-1.5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    disabled={currentPageIndex === 0}
                    onClick={() => onChangePageIndex((p) => Math.max(0, p - 1))}
                    className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1B2430] disabled:opacity-30"
                    aria-label="Previous page"
                  >
                    {isRtl ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCloseMobileMore();
                      onOpenPageNav();
                    }}
                    aria-label={t.pagesNavigatorTitle}
                    className="font-mono-tabular flex min-h-[38px] items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-[#F1F5F9] hover:bg-[#1B2430] hover:text-[#00E5FF]"
                  >
                    <Layers className="h-3.5 w-3.5 text-[#00E5FF]" aria-hidden="true" />
                    <span>
                      {dwgLayouts[currentPageIndex]?.name ||
                        t.pageCounter(currentPageIndex + 1, effectivePageCount)}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={currentPageIndex >= effectivePageCount - 1}
                    onClick={() =>
                      onChangePageIndex((p) => Math.min(effectivePageCount - 1, p + 1))
                    }
                    className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-md text-[#94A3B8] hover:bg-[#1B2430] disabled:opacity-30"
                    aria-label="Next page"
                  >
                    {isRtl ? <ChevronLeft className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                  </button>
                </div>
                {project.sourceType === 'DWG' && dwgLayouts.length > 1 && (
                  <div className="flex items-center gap-1 overflow-x-auto pt-0.5">
                    {dwgLayouts.map((layout) => {
                      const active = layout.index === currentPageIndex;
                      return (
                        <button
                          key={layout.index}
                          type="button"
                          onClick={() => {
                            onChangePageIndex(layout.index);
                            onCloseMobileMore();
                          }}
                          className={`min-h-[32px] rounded-md px-2 text-[11px] font-medium whitespace-nowrap shrink-0 ${
                            active
                              ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {layout.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!renderedPage || isAiSelecting}
                onClick={() => {
                  onCloseMobileMore();
                  onOpenAiSelectMobile();
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#A78BFA]/50 bg-[#A78BFA]/15 px-2.5 text-xs font-semibold text-[#A78BFA] disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.aiSelectLineBtn}</span>
              </button>

              <button
                type="button"
                disabled={!renderedPage || isAiScanning}
                onClick={() => {
                  onCloseMobileMore();
                  onRunAiScan();
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#A78BFA]/50 bg-[#A78BFA]/10 px-2.5 text-xs font-semibold text-[#A78BFA] disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isAiScanning ? t.aiScanning : t.aiScanBtn}</span>
              </button>

              <button
                type="button"
                disabled={undoCount === 0}
                onClick={onUndo}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 text-xs font-medium text-[#F1F5F9] disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.undo}</span>
              </button>

              <button
                type="button"
                disabled={redoCount === 0}
                onClick={onRedo}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 text-xs font-medium text-[#F1F5F9] disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.redo}</span>
              </button>

              <button
                type="button"
                data-testid="mobile-workspace-settings-btn"
                onClick={() => {
                  onCloseMobileMore();
                  onOpenDisplayMenuMobile();
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-2.5 text-xs font-semibold text-[#00E5FF]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.settingsOpenBtnLabel}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onCloseMobileMore();
                  onToggleLanguage();
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#1B2430] px-2.5 text-xs font-semibold text-[#F1F5F9]"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.languageToggleLabel}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  onCloseMobileMore();
                  onOpenCommandsMobile();
                }}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#1B2430] px-2.5 text-xs font-medium text-[#94A3B8]"
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.commandsBtn}</span>
              </button>

              {project.sourceType === 'DWG' && activeDwgScene && (
                <button
                  type="button"
                  disabled={isDiffLoading}
                  onClick={() => {
                    onCloseMobileMore();
                    diffInputRef.current?.click();
                  }}
                  className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${
                    diffRevisionDoc
                      ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]'
                      : 'border-[#243040] bg-[#1B2430] text-[#F1F5F9]'
                  } disabled:opacity-45`}
                >
                  <GitCompareArrows className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t.compareRevisionBtn}</span>
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <label htmlFor="mobile-unit-select" className="text-xs text-[#94A3B8]">
                {t.defaultUnitLabel}
              </label>
              <select
                id="mobile-unit-select"
                value={displayUnit}
                onChange={(e) => onChangeUnit(e.target.value as MeasurementUnit)}
                className="font-mono-tabular min-h-[40px] rounded-lg border border-[#243040] bg-[#0B0F14] px-3 text-xs font-medium text-[#F1F5F9]"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {t.units[u].name}
                  </option>
                ))}
              </select>
            </div>

            {renderedPage?.pdfPointsWidth && !currentCalibration && (
              <select
                value=""
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  if (val > 0) {
                    onApplyPdfRatio(val);
                    onCloseMobileMore();
                  }
                }}
                aria-label={t.pdfRatioPlaceholder}
                className="font-mono-tabular min-h-[40px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] px-3 text-xs font-medium text-[#CBD5E1]"
              >
                <option value="" disabled>
                  {t.pdfRatioPlaceholder}
                </option>
                {PDF_SCALE_RATIOS.map((r) => (
                  <option key={r} value={r}>
                    1:{r}
                  </option>
                ))}
              </select>
            )}

            {currentCalibration && (
              <div className="flex flex-wrap items-center gap-2 border-t border-[#243040] pt-2">
                {project.pageCount > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      onCopyScaleToAllPages();
                      onCloseMobileMore();
                    }}
                    className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-lg border border-[#FFB300]/40 bg-[#FFB300]/10 px-2 text-xs font-medium text-[#FFB300] whitespace-nowrap"
                  >
                    <Copy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{t.copyScaleToAll}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onClearCalibration(applyScaleToAllPages);
                    onCloseMobileMore();
                  }}
                  className="flex min-h-[42px] flex-1 items-center justify-center gap-1 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-2 text-xs font-semibold text-[#FB7185] whitespace-nowrap"
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.cancelScale}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Mobile / Tablet DWG Model & Layout Switcher Strip */}
      {project.sourceType === 'DWG' && dwgLayouts.length > 1 && (
        <div
          data-testid="mobile-dwg-layout-bar"
          role="tablist"
          aria-label={t.layoutsTabHint}
          className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#243040] bg-[#0B0F14] px-2.5 py-1 lg:hidden"
        >
          {dwgLayouts.map((layout) => {
            const active = layout.index === currentPageIndex;
            return (
              <button
                key={`m-${layout.index}`}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onChangePageIndex(layout.index)}
                className={`min-h-[30px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#1B2430] font-semibold text-[#00E5FF] ring-1 ring-[#00E5FF]/40'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {layout.name}
              </button>
            );
          })}
        </div>
      )}
    </>
  );
};

export interface WorkspaceBottomToolRailProps {
  language: AppLanguage;
  activeTool: ToolMode;
  snapEnabled: boolean;
  geometrySnapEnabled: boolean;
  orthoEnabled: boolean;
  shiftHeld: boolean;
  commonAngleSnapEnabled: boolean;
  angleSnapThreshold45Deg: number;
  angleSnapThreshold90Deg: number;
  chainMode: boolean;
  hoverMeasureEnabled: boolean;
  showMeasurementLabels: boolean;
  showSegmentLengths: boolean;
  preferredStrokeColor: string;
  preferredStrokeWidth: number;
  isStyleMenuOpen: boolean;
  isMobileAssistsOpen: boolean;
  onSelectTool: (mode: ToolMode) => void;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onToggleStyleMenu: () => void;
  onCloseStyleMenu: () => void;
  onToggleMobileAssists: () => void;
  onCloseMobileAssists: () => void;
}

export const WorkspaceBottomToolRail: React.FC<WorkspaceBottomToolRailProps> = ({
  language,
  activeTool,
  snapEnabled,
  geometrySnapEnabled,
  orthoEnabled,
  shiftHeld,
  commonAngleSnapEnabled,
  angleSnapThreshold45Deg,
  angleSnapThreshold90Deg,
  chainMode,
  hoverMeasureEnabled,
  showMeasurementLabels,
  showSegmentLengths,
  preferredStrokeColor,
  preferredStrokeWidth,
  isStyleMenuOpen,
  isMobileAssistsOpen,
  onSelectTool,
  onUpdatePreferences,
  onToggleStyleMenu,
  onCloseStyleMenu,
  onToggleMobileAssists,
  onCloseMobileAssists,
}) => {
  const t = TRANSLATIONS[language];

  return (
    <nav
      aria-label="Measurement Tools"
      className="relative z-30 flex items-center justify-between gap-1.5 border-t border-[#243040] bg-[#131A22] px-2 py-1.5 pb-safe sm:flex-wrap sm:gap-1.5 sm:px-2.5 sm:py-1.5"
    >
      <div className="no-scrollbar flex min-w-0 flex-1 items-center gap-1 overflow-x-auto sm:flex-none sm:overflow-visible">
        {(
          [
            { mode: 'PAN', label: t.toolPan, icon: Hand, color: '#00E5FF', key: 'V' },
            { mode: 'SCALE', label: t.toolScale, icon: Ruler, color: '#FFB300', key: 'S' },
            { mode: 'DISTANCE', label: t.toolDistance, icon: Ruler, color: '#00E5FF', key: 'D' },
            { mode: 'CLEARANCE', label: t.toolClearance, icon: ArrowRightLeft, color: '#22D3EE', key: 'K' },
            { mode: 'DUCT', label: t.toolDuct, icon: Wind, color: '#F59E0B', key: 'G' },
            { mode: 'ANGLE', label: t.toolAngle, icon: Triangle, color: '#FB7185', key: 'A' },
            { mode: 'AREA', label: t.toolArea, icon: Pentagon, color: '#34D399', key: 'R' },
            { mode: 'NOTE', label: t.toolNote, icon: MessageSquare, color: '#A78BFA', key: 'N' },
          ] as const
        ).map(({ mode, label, icon: Icon, color, key }) => {
          const active = activeTool === mode;
          return (
            <button
              key={mode}
              type="button"
              data-testid={mode === 'DUCT' ? 'tool-duct-btn' : `tool-${mode.toLowerCase()}-btn`}
              aria-pressed={active}
              onClick={() => onSelectTool(mode)}
              title={`${label} (${key})`}
              className={`flex min-h-[44px] items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 sm:min-h-0 sm:px-2 ${
                active
                  ? 'bg-[#1B2430] text-[#F1F5F9]'
                  : 'border-transparent bg-transparent text-[#94A3B8] hover:bg-[#1B2430]/60 hover:text-[#F1F5F9]'
              }`}
              style={{
                borderColor: active ? color : 'transparent',
              }}
            >
              <Icon
                className="h-4 w-4 shrink-0"
                style={{ color: active ? color : '#94A3B8' }}
                aria-hidden="true"
              />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* Mobile Assists & Line Style Compact Popover Trigger */}
      <button
        type="button"
        onClick={onToggleMobileAssists}
        aria-label={t.assistsLabel}
        aria-expanded={isMobileAssistsOpen}
        className={`flex min-h-[44px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 sm:hidden ${
          isMobileAssistsOpen
            ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
            : 'border-[#243040] bg-[#0B0F14] text-[#F1F5F9]'
        }`}
      >
        <SlidersHorizontal className="h-4 w-4 text-[#00E5FF]" aria-hidden="true" />
        <span
          className="h-2.5 w-2.5 rounded-full border border-white/40"
          style={{ backgroundColor: preferredStrokeColor }}
        />
      </button>

      {/* Desktop Inline Assists & Line Style */}
      <div className="hidden flex-wrap items-center gap-1 sm:flex">
        <button
          type="button"
          aria-pressed={snapEnabled}
          onClick={() => onUpdatePreferences({ snapEnabled: !snapEnabled })}
          title={`${t.snapLabel} (M)`}
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            snapEnabled
              ? 'border-[#34D399]/60 bg-[#34D399]/10 text-[#34D399]'
              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          <Magnet className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.snapLabel}</span>
        </button>

        <button
          type="button"
          data-testid="toggle-geometry-snap-btn"
          aria-pressed={geometrySnapEnabled}
          onClick={() => onUpdatePreferences({ geometrySnapEnabled: !geometrySnapEnabled })}
          title={`${t.snapGeometryLabel} (J)`}
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            geometrySnapEnabled
              ? 'border-[#F59E0B]/70 bg-[#F59E0B]/15 text-[#F59E0B]'
              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.snapGeometryLabel}</span>
        </button>

        <button
          type="button"
          aria-pressed={orthoEnabled || shiftHeld}
          onClick={() => onUpdatePreferences({ orthoEnabled: !orthoEnabled })}
          title={`${t.orthoLabel} (O / Shift)`}
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            orthoEnabled || shiftHeld
              ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          <Compass className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.orthoLabel}</span>
        </button>

        <button
          type="button"
          data-testid="toggle-common-angle-snap-btn"
          aria-pressed={commonAngleSnapEnabled}
          onClick={() =>
            onUpdatePreferences({ commonAngleSnapEnabled: !commonAngleSnapEnabled })
          }
          title={`${t.commonAngleSnapTitle} (±${angleSnapThreshold45Deg}° / ±${angleSnapThreshold90Deg}°)`}
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            commonAngleSnapEnabled
              ? 'border-[#38BDF8]/60 bg-[#38BDF8]/12 text-[#38BDF8]'
              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          <CornerUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.commonAngleSnapLabel}</span>
        </button>

        <button
          type="button"
          aria-pressed={chainMode}
          onClick={() => onUpdatePreferences({ chainMode: !chainMode })}
          title={`${t.chainLabel} (C)`}
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            chainMode
              ? 'border-[#FFB300]/60 bg-[#FFB300]/10 text-[#FFB300]'
              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.chainLabel}</span>
        </button>

        <button
          type="button"
          aria-pressed={hoverMeasureEnabled}
          onClick={() => onUpdatePreferences({ hoverMeasureEnabled: !hoverMeasureEnabled })}
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            hoverMeasureEnabled
              ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.hoverMeasureLabel}</span>
        </button>

        <button
          type="button"
          data-testid="toggle-labels-btn"
          aria-pressed={showMeasurementLabels}
          onClick={() =>
            onUpdatePreferences({ showMeasurementLabels: !showMeasurementLabels })
          }
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            showMeasurementLabels
              ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          <Tag className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.allLabelsBtn}</span>
        </button>

        <button
          type="button"
          aria-pressed={showSegmentLengths}
          onClick={() =>
            onUpdatePreferences({ showSegmentLengths: !showSegmentLengths })
          }
          className={`flex items-center gap-1 rounded-lg border px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            showSegmentLengths
              ? 'border-[#34D399]/50 bg-[#34D399]/10 text-[#34D399]'
              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
          }`}
        >
          <span>{t.segmentEdgesLabel}</span>
        </button>

        <button
          type="button"
          aria-expanded={isStyleMenuOpen}
          onClick={onToggleStyleMenu}
          className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            isStyleMenuOpen
              ? 'border-[#00E5FF] bg-[#1B2430] text-[#F1F5F9]'
              : 'border-[#243040] bg-[#0B0F14] text-[#F1F5F9] hover:border-[#00E5FF]/60'
          }`}
        >
          <Palette className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
          <span
            className="h-2.5 w-2.5 rounded-full border border-white/40"
            style={{ backgroundColor: preferredStrokeColor }}
          />
          <span>{t.lineStyleLabel}</span>
        </button>
      </div>

      {/* Mobile Assists & Style Popover */}
      {isMobileAssistsOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-full inset-x-2 z-50 mb-2 mx-auto max-w-sm space-y-3 rounded-2xl border border-[#243040] bg-[#131A22] p-3.5 shadow-2xl sm:hidden"
        >
          <div className="flex items-center justify-between border-b border-[#243040] pb-2">
            <span className="text-xs font-semibold text-[#F1F5F9]">{t.assistsLabel}</span>
            <button
              type="button"
              aria-label={t.cancel}
              onClick={onCloseMobileAssists}
              className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={snapEnabled}
              onClick={() => onUpdatePreferences({ snapEnabled: !snapEnabled })}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                snapEnabled
                  ? 'border-[#34D399]/60 bg-[#34D399]/10 text-[#34D399]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
              }`}
            >
              <Magnet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.snapLabel}</span>
            </button>
            <button
              type="button"
              aria-pressed={orthoEnabled || shiftHeld}
              onClick={() => onUpdatePreferences({ orthoEnabled: !orthoEnabled })}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                orthoEnabled || shiftHeld
                  ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
              }`}
            >
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.orthoLabel}</span>
            </button>
            <button
              type="button"
              data-testid="mobile-toggle-common-angle-snap-btn"
              aria-pressed={commonAngleSnapEnabled}
              onClick={() =>
                onUpdatePreferences({ commonAngleSnapEnabled: !commonAngleSnapEnabled })
              }
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                commonAngleSnapEnabled
                  ? 'border-[#38BDF8]/60 bg-[#38BDF8]/12 text-[#38BDF8]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
              }`}
            >
              <CornerUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.commonAngleSnapLabel}</span>
            </button>
            <button
              type="button"
              aria-pressed={chainMode}
              onClick={() => onUpdatePreferences({ chainMode: !chainMode })}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                chainMode
                  ? 'border-[#FFB300]/60 bg-[#FFB300]/10 text-[#FFB300]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
              }`}
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.chainLabel}</span>
            </button>
            <button
              type="button"
              aria-pressed={hoverMeasureEnabled}
              onClick={() => onUpdatePreferences({ hoverMeasureEnabled: !hoverMeasureEnabled })}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                hoverMeasureEnabled
                  ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
              }`}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.hoverMeasureLabel}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              aria-pressed={showMeasurementLabels}
              onClick={() =>
                onUpdatePreferences({ showMeasurementLabels: !showMeasurementLabels })
              }
              className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-medium ${
                showMeasurementLabels
                  ? 'border-[#00E5FF]/60 bg-[#00E5FF]/10 text-[#00E5FF]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
              }`}
            >
              <Tag className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.allLabelsBtn}</span>
            </button>
            <button
              type="button"
              aria-pressed={showSegmentLengths}
              onClick={() => onUpdatePreferences({ showSegmentLengths: !showSegmentLengths })}
              className={`flex min-h-[40px] items-center justify-center rounded-lg border px-2 text-xs font-medium ${
                showSegmentLengths
                  ? 'border-[#34D399]/50 bg-[#34D399]/10 text-[#34D399]'
                  : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
              }`}
            >
              {t.segmentEdgesLabel}
            </button>
          </div>

          <button
            type="button"
            data-testid="mobile-toggle-geometry-snap-btn"
            aria-pressed={geometrySnapEnabled}
            onClick={() => onUpdatePreferences({ geometrySnapEnabled: !geometrySnapEnabled })}
            className={`flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-lg border px-2 text-xs font-semibold ${
              geometrySnapEnabled
                ? 'border-[#F59E0B]/70 bg-[#F59E0B]/15 text-[#F59E0B]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
            }`}
          >
            <ScanLine className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.snapGeometryLabel}</span>
          </button>

          <div className="space-y-2.5 border-t border-[#243040] pt-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#94A3B8]">{t.lineColorLabel}</span>
              <div className="flex items-center gap-2">
                {LINE_COLOR_PALETTE.map((hex) => {
                  const active = preferredStrokeColor === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onUpdatePreferences({ preferredStrokeColor: hex })}
                      aria-label={t.colorNames[hex] ?? hex}
                      className={`h-6 w-6 rounded-full border transition-transform ${
                        active
                          ? 'scale-110 border-white ring-2 ring-white/40'
                          : 'border-[#243040]'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {STROKE_WIDTH_OPTIONS.map((wVal, idx) => {
                const active = preferredStrokeWidth === wVal;
                const wLabel =
                  idx === 0 ? t.widthThin : idx === 1 ? t.widthStandard : t.widthBold;
                return (
                  <button
                    key={wVal}
                    type="button"
                    onClick={() => onUpdatePreferences({ preferredStrokeWidth: wVal })}
                    className={`min-h-[38px] rounded-lg border px-2 py-1 text-xs font-medium ${
                      active
                        ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]'
                    }`}
                  >
                    {wLabel}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Desktop Floating Default Line Style Popover */}
      {isStyleMenuOpen && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute bottom-14 end-3 z-40 hidden w-64 rounded-xl border border-[#243040] bg-[#131A22]/98 p-3.5 shadow-2xl backdrop-blur-sm sm:block"
        >
          <div className="mb-2.5 flex items-center justify-between border-b border-[#243040] pb-2">
            <span className="text-xs font-semibold text-[#F1F5F9]">{t.lineStyleLabel}</span>
            <button
              type="button"
              aria-label={t.cancel}
              onClick={onCloseStyleMenu}
              className="rounded p-0.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="space-y-3">
            <div>
              <div className="mb-1.5 text-[11px] text-[#94A3B8]">{t.lineColorLabel}</div>
              <div className="flex items-center gap-2">
                {LINE_COLOR_PALETTE.map((hex) => {
                  const active = preferredStrokeColor === hex;
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => onUpdatePreferences({ preferredStrokeColor: hex })}
                      aria-label={t.colorNames[hex] ?? hex}
                      className={`h-5 w-5 rounded-full border transition-transform ${
                        active
                          ? 'scale-110 border-white ring-2 ring-white/40'
                          : 'border-[#243040] hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] text-[#94A3B8]">{t.lineWidthLabel}</div>
              <div className="grid grid-cols-3 gap-1.5">
                {STROKE_WIDTH_OPTIONS.map((wVal, idx) => {
                  const active = preferredStrokeWidth === wVal;
                  const wLabel =
                    idx === 0 ? t.widthThin : idx === 1 ? t.widthStandard : t.widthBold;
                  return (
                    <button
                      key={wVal}
                      type="button"
                      onClick={() => onUpdatePreferences({ preferredStrokeWidth: wVal })}
                      className={`rounded-lg border px-2 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                          : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {wLabel}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </nav>
  );
};
