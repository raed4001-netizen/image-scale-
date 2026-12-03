import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Download,
  FileCode2,
  Maximize2,
  Minimize2,
  Palette,
  Search,
  Share2,
  TableProperties,
  Trash2,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  DuctGaugeGuidelineConfig,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
  Project,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatNumeric } from '../utils/geometry';
import { buildMeasurementsCsv } from '../utils/csvExport';
import { canUseWebShare, shareOrDownloadFile, triggerBlobDownload } from '../utils/exportEngine';
import { buildQuantitiesOfflineHtml } from '../utils/offlineHtmlExport';
import { buildQuantitiesBreakdown } from '../utils/quantitiesBreakdown';
import {
  computeQuantitiesRowsAndTotals,
  filterQuantitiesRows,
  QuantitiesComputedRow,
  QuantitiesTypeFilter,
  summarizeQuantitiesTotalsFromRows,
  updateDuctMeasurementMainLine,
} from '../utils/quantitiesDuctSummary';
import { DuctDimUnit } from '../utils/hvacFittingAutoNameInfo';
import {
  groupQuantitiesRows,
  QuantitiesGroupMode,
} from '../utils/quantitiesGrouping';
import {
  DuctMainLineExpandedEditor,
  DuctMeasurementUpdatePayload,
} from './DuctMainLineExpandedEditor';
import { DuctRunCategoryBreakdown } from './DuctRunCategoryBreakdown';

const QUICK_EDIT_COLORS = ['#00E5FF', '#34D399', '#F59E0B', '#FB7185', '#A78BFA', '#F1F5F9'] as const;

export type { DuctMeasurementUpdatePayload };

interface QuantitiesDrawerProps {
  isOpen: boolean;
  language: AppLanguage;
  project: Project;
  currentPageIndex: number;
  pageWidthPx: number;
  pageHeightPx: number;
  measurements: MeasurementItem[];
  calibrations: Record<number, PageCalibration | undefined>;
  displayUnit: MeasurementUnit;
  ductDimUnit?: DuctDimUnit;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  selectedId: string | null;
  hoveredMeasurementId?: string | null;
  onSelectMeasurement: (item: MeasurementItem) => void;
  onHoverMeasurement?: (id: string | null) => void;
  onUpdateLabel: (id: string, label: string) => void;
  onUpdateMeasurementStyle?: (id: string, patch: { color?: string; strokeWidth?: number }) => void;
  onUpdateDuctMeasurement?: (id: string, payload: DuctMeasurementUpdatePayload) => void;
  onAutoFillDuctSegmentFromCad?: (item: MeasurementItem, segIdx: number) => void;
  onStartPickLeaderForSegment?: (item: MeasurementItem, segIdx: number) => void;
  onOpenEditDuctSpecs?: (item: MeasurementItem) => void;
  onDeleteMeasurement: (id: string) => void;
  onClearScopeMeasurements?: (scope: 'PAGE' | 'ALL') => void;
  onClose: () => void;
}

export const QuantitiesDrawer: React.FC<QuantitiesDrawerProps> = ({
  isOpen,
  language,
  project,
  currentPageIndex,
  pageWidthPx,
  pageHeightPx,
  measurements,
  calibrations,
  displayUnit,
  ductDimUnit: propDuctDimUnit,
  gaugeGuideline = null,
  selectedId,
  hoveredMeasurementId,
  onSelectMeasurement,
  onHoverMeasurement,
  onUpdateLabel,
  onUpdateMeasurementStyle,
  onUpdateDuctMeasurement,
  onAutoFillDuctSegmentFromCad,
  onStartPickLeaderForSegment,
  onOpenEditDuctSpecs,
  onDeleteMeasurement,
  onClearScopeMeasurements,
  onClose,
}) => {
  const ductDimUnit: DuctDimUnit = propDuctDimUnit ?? (displayUnit === 'cm' ? 'cm' : 'mm');
  const t = TRANSLATIONS[language];
  const [scope, setScope] = useState<'PAGE' | 'ALL'>('PAGE');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<QuantitiesTypeFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'EXPORTED'>('ALL');
  const [groupMode, setGroupMode] = useState<QuantitiesGroupMode>('NONE');
  const [deselectedExportIds, setDeselectedExportIds] = useState<Set<string>>(new Set());
  const [showAllRows, setShowAllRows] = useState(false);
  const [expandedDuctIds, setExpandedDuctIds] = useState<Record<string, boolean>>({});
  const [isWideView, setIsWideView] = useState(false);
  const [editingStyleId, setEditingStyleId] = useState<string | null>(null);
  const [editorFocusTarget, setEditorFocusTarget] = useState<{
    runId: string;
    segIdx?: number;
    vertexIndex?: number;
    nonce: number;
  } | null>(null);

  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const filteredByScope = useMemo(() => {
    if (scope === 'ALL' || project.pageCount <= 1) return measurements;
    return measurements.filter((m) => m.pageIndex === currentPageIndex);
  }, [measurements, scope, project.pageCount, currentPageIndex]);

  const computedSummary = useMemo(
    () =>
      computeQuantitiesRowsAndTotals(
        filteredByScope,
        calibrations,
        pageWidthPx,
        pageHeightPx,
        displayUnit,
        language,
        t.typeNames.NOTE,
        ductDimUnit,
        gaugeGuideline
      ),
    [
      filteredByScope,
      calibrations,
      pageWidthPx,
      pageHeightPx,
      displayUnit,
      language,
      t.typeNames.NOTE,
      ductDimUnit,
      gaugeGuideline,
    ]
  );

  const allScopeRows = computedSummary.rows;
  const hasAnyDuctRuns = computedSummary.ductRunCount > 0;
  const hasAnyClearances = useMemo(
    () => allScopeRows.some((r) => Boolean(r.item.clearanceMeta)),
    [allScopeRows]
  );

  const typeAndSearchRows = useMemo(
    () => filterQuantitiesRows(allScopeRows, searchQuery, typeFilter),
    [allScopeRows, searchQuery, typeFilter]
  );

  const filteredRows = useMemo(() => {
    if (statusFilter === 'ALL') return typeAndSearchRows;
    return typeAndSearchRows.filter((r) => {
      if (!r.item.ductMeta) return false;
      const isDone = r.item.ductMeta.exportStatus === 'EXPORTED';
      return statusFilter === 'EXPORTED' ? isDone : !isDone;
    });
  }, [typeAndSearchRows, statusFilter]);

  const {
    rows,
    totalLength,
    totalArea,
    totalDuctGiAreaSqM,
    totalDuctWeightKg,
    totalDuctFittingsCount,
    totalDuctOffsetsCount,
    totalDuctElbowsCount,
    ductRunCount,
  } = useMemo(() => summarizeQuantitiesTotalsFromRows(filteredRows), [filteredRows]);

  const selectedExportIdSet = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      if (!deselectedExportIds.has(r.item.id)) {
        set.add(r.item.id);
      }
    }
    return set;
  }, [rows, deselectedExportIds]);
  const selectedExportCount = selectedExportIdSet.size;
  const selectedDuctItems = useMemo(
    () => rows.filter((r) => r.item.ductMeta && selectedExportIdSet.has(r.item.id)).map((r) => r.item),
    [rows, selectedExportIdSet]
  );

  const breakdownSummary = useMemo(
    () => buildQuantitiesBreakdown(rows, language, ductDimUnit),
    [rows, language, ductDimUnit]
  );

  const visibleDuctRows = useMemo(
    () => rows.filter((r) => Boolean(r.ductDetails)),
    [rows]
  );
  const areAllDuctsExpanded =
    visibleDuctRows.length > 0 && visibleDuctRows.every((r) => Boolean(expandedDuctIds[r.item.id]));

  const MAX_INITIAL_ROWS = 120;
  const visibleRows =
    showAllRows || rows.length <= MAX_INITIAL_ROWS ? rows : rows.slice(0, MAX_INITIAL_ROWS);
  const hiddenRowCount = Math.max(0, rows.length - visibleRows.length);

  const groupedSections = useMemo(
    () => groupQuantitiesRows(visibleRows, groupMode, language),
    [visibleRows, groupMode, language]
  );

  if (!isOpen) return null;

  const toggleDuctExpanded = (id: string) => {
    setExpandedDuctIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleExpandAllDucts = () => {
    if (visibleDuctRows.length === 0) return;
    const nextVal = !areAllDuctsExpanded;
    setExpandedDuctIds((prev) => {
      const next = { ...prev };
      for (const r of visibleDuctRows) {
        next[r.item.id] = nextVal;
      }
      return next;
    });
  };

  const getMutationOpts = (item: MeasurementItem) => {
    const cal = calibrations[item.pageIndex];
    const w = cal?.pageWidthPx ?? pageWidthPx;
    const h = cal?.pageHeightPx ?? pageHeightPx;
    return {
      language,
      calibration: cal,
      aspectRatio: w / Math.max(1, h),
    };
  };

  const toggleRowExportChecked = (id: string) => {
    setDeselectedExportIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectExportAll = () => setDeselectedExportIds(new Set());
  const handleSelectExportNone = () =>
    setDeselectedExportIds(new Set(rows.map((r) => r.item.id)));
  const handleSelectExportNotDone = () =>
    setDeselectedExportIds(
      new Set(
        rows
          .filter((r) => !r.item.ductMeta || r.item.ductMeta.exportStatus === 'EXPORTED')
          .map((r) => r.item.id)
      )
    );
  const handleSelectExportDone = () =>
    setDeselectedExportIds(
      new Set(
        rows
          .filter((r) => !r.item.ductMeta || r.item.ductMeta.exportStatus !== 'EXPORTED')
          .map((r) => r.item.id)
      )
    );

  const toggleDuctDoneStatus = (item: MeasurementItem) => {
    if (!item.ductMeta || !onUpdateDuctMeasurement) return;
    const isDone = item.ductMeta.exportStatus === 'EXPORTED';
    const next = updateDuctMeasurementMainLine(
      item,
      {
        exportStatus: isDone ? 'PENDING' : 'EXPORTED',
        exportedAt: isDone ? undefined : Date.now(),
      },
      getMutationOpts(item)
    );
    onUpdateDuctMeasurement(item.id, next);
  };

  const bulkSetSelectedDuctsDone = (targetDone: boolean) => {
    if (!onUpdateDuctMeasurement || selectedDuctItems.length === 0) return;
    const now = Date.now();
    selectedDuctItems.forEach((item, idx) => {
      const next = updateDuctMeasurementMainLine(
        item,
        {
          exportStatus: targetDone ? 'EXPORTED' : 'PENDING',
          exportedAt: targetDone ? now : undefined,
        },
        getMutationOpts(item)
      );
      onUpdateDuctMeasurement(item.id, { ...next, pushUndo: idx === 0 });
    });
  };

  const handleExportCsv = () => {
    const dimsMap: Record<number, { width: number; height: number }> = {
      [currentPageIndex]: { width: pageWidthPx, height: pageHeightPx },
    };
    const { csvContent, filename } = buildMeasurementsCsv(
      project,
      measurements,
      calibrations,
      dimsMap,
      displayUnit,
      language,
      scope === 'PAGE' ? currentPageIndex : undefined,
      ductDimUnit,
      {
        selectedIds: selectedExportIdSet,
        gaugeGuideline,
      }
    );
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, filename);
  };

  const handleExportHtml = () => {
    const dimsMap: Record<number, { width: number; height: number }> = {
      [currentPageIndex]: { width: pageWidthPx, height: pageHeightPx },
    };
    const { htmlContent, filename } = buildQuantitiesOfflineHtml({
      project,
      measurements,
      calibrations,
      pageDimensions: dimsMap,
      displayUnit,
      language,
      scopePageIndex: scope === 'PAGE' ? currentPageIndex : undefined,
      ductDimUnit,
      selectedIds: selectedExportIdSet,
      gaugeGuideline,
    });
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    triggerBlobDownload(blob, filename);
  };

  const handleShareCsv = async () => {
    const dimsMap: Record<number, { width: number; height: number }> = {
      [currentPageIndex]: { width: pageWidthPx, height: pageHeightPx },
    };
    const { csvContent, filename } = buildMeasurementsCsv(
      project,
      measurements,
      calibrations,
      dimsMap,
      displayUnit,
      language,
      scope === 'PAGE' ? currentPageIndex : undefined,
      ductDimUnit,
      {
        selectedIds: selectedExportIdSet,
        gaugeGuideline,
      }
    );
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    await shareOrDownloadFile(blob, filename, `${project.title} — ${t.quantitiesTitle}`);
  };

  const jumpToDuctChildEditor = (runId: string, target: { segIdx?: number; vertexIndex?: number }) => {
    setExpandedDuctIds((prev) => ({ ...prev, [runId]: true }));
    setEditorFocusTarget({
      runId,
      segIdx: target.segIdx,
      vertexIndex: target.vertexIndex,
      nonce: Date.now(),
    });
  };

  const renderExpandedMainLinePanel = (row: QuantitiesComputedRow) => {
    const { item, ductDetails } = row;
    if (!item.ductMeta || !ductDetails) return null;
    const cal = calibrations[item.pageIndex];
    const focusMatch = editorFocusTarget?.runId === item.id ? editorFocusTarget : null;
    return (
      <DuctMainLineExpandedEditor
        item={item}
        language={language}
        calibration={cal}
        pageWidthPx={cal?.pageWidthPx ?? pageWidthPx}
        pageHeightPx={cal?.pageHeightPx ?? pageHeightPx}
        dimUnit={ductDimUnit}
        ductDetails={ductDetails}
        onUpdateDuctMeasurement={onUpdateDuctMeasurement}
        onAutoFillDuctSegmentFromCad={onAutoFillDuctSegmentFromCad}
        onStartPickLeaderForSegment={onStartPickLeaderForSegment}
        onOpenEditDuctSpecs={onOpenEditDuctSpecs}
        initialFocusSegIdx={focusMatch?.segIdx}
        initialFocusVertexIdx={focusMatch?.vertexIndex}
        focusNonce={focusMatch?.nonce}
        testIdPrefix="quantity"
      />
    );
  };

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        className="fixed inset-0 z-30 bg-black/65 sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label={t.quantitiesTitle}
        className={`fixed inset-x-0 bottom-0 z-40 flex h-[92dvh] max-h-[92dvh] w-full shrink-0 flex-col overflow-hidden overscroll-y-contain rounded-t-2xl border-t border-[#243040] bg-[#131A22] shadow-2xl transition-[width,max-width] duration-200 sm:static sm:z-20 sm:h-full sm:max-h-none sm:rounded-none sm:border-t-0 sm:border-s sm:shadow-none ${
          isWideView ? 'sm:w-[820px] sm:max-w-[820px]' : 'sm:w-[500px] sm:max-w-[500px]'
        }`}
      >
        {/* Mobile Grab Affordance */}
        <div className="flex justify-center pt-1.5 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#243040] px-3.5 py-2 sm:py-3">
          <div className="flex min-w-0 items-center gap-1.5">
            <TableProperties className="h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
            <h2 className="whitespace-nowrap text-[13px] font-semibold text-[#F1F5F9]">
              {t.quantitiesTitle}
            </h2>
            {rows.length > 0 && (
              <span className="font-mono-tabular shrink-0 text-[11px] text-[#94A3B8]">
                ({rows.length})
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {project.pageCount > 1 && (
              <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setScope('PAGE')}
                  className={`min-h-[36px] rounded px-2 py-1 font-medium transition-colors whitespace-nowrap sm:min-h-0 sm:px-2 ${
                    scope === 'PAGE' ? 'bg-[#1B2430] text-[#00E5FF]' : 'text-[#94A3B8]'
                  }`}
                >
                  <span className="sm:hidden">{language === 'ar' ? 'الصفحة' : 'Page'}</span>
                  <span className="hidden sm:inline">{t.quantitiesScopePage}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScope('ALL')}
                  className={`min-h-[36px] rounded px-2 py-1 font-medium transition-colors whitespace-nowrap sm:min-h-0 sm:px-2 ${
                    scope === 'ALL' ? 'bg-[#1B2430] text-[#00E5FF]' : 'text-[#94A3B8]'
                  }`}
                >
                  <span className="sm:hidden">{language === 'ar' ? 'الكل' : 'All'}</span>
                  <span className="hidden sm:inline">{t.quantitiesScopeAll}</span>
                </button>
              </div>
            )}

            <button
              type="button"
              data-testid="quantities-wide-toggle"
              onClick={() => setIsWideView((v) => !v)}
              title={isWideView ? t.quantitiesCompactViewBtn : t.quantitiesWideViewBtn}
              aria-label={isWideView ? t.quantitiesCompactViewBtn : t.quantitiesWideViewBtn}
              aria-pressed={isWideView}
              className="hidden min-h-0 shrink-0 items-center gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] px-2 py-1 text-[10.5px] font-medium text-[#CBD5E1] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] whitespace-nowrap sm:inline-flex"
            >
              {isWideView ? (
                <Minimize2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {isWideView
                  ? language === 'ar'
                    ? 'تصغير'
                    : 'Compact'
                  : language === 'ar'
                    ? 'توسيع'
                    : 'Wide'}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label={t.cancel}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Streamlined Search, Filter, Grouping & Selection Toolbar */}
        {allScopeRows.length > 0 && (
          <div className="space-y-1.5 border-b border-[#243040] bg-[#0B0F14]/75 px-3 py-2">
            {/* Bar 1: Search + Expand All */}
            <div className="flex items-center gap-1.5">
              <div className="relative min-w-0 flex-1">
                <Search
                  className="pointer-events-none absolute start-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  dir="auto"
                  data-testid="quantities-search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.quantitiesSearchPlaceholder}
                  className="min-h-[38px] w-full rounded-lg border border-[#243040] bg-[#131A22] pe-7 ps-8 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[30px] sm:text-xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={t.cancel}
                    className="absolute end-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded p-1 text-[#64748B] hover:text-[#F1F5F9] sm:h-auto sm:w-auto"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {visibleDuctRows.length > 0 && (
                <button
                  type="button"
                  data-testid="quantities-expand-all-btn"
                  onClick={handleToggleExpandAllDucts}
                  className="min-h-[38px] shrink-0 rounded-lg border border-[#243040] bg-[#131A22] px-2.5 py-1 text-[11px] font-medium text-[#00E5FF] transition-colors hover:border-[#00E5FF]/60 whitespace-nowrap sm:min-h-[30px] sm:px-2.5 sm:text-[10.5px]"
                >
                  {areAllDuctsExpanded
                    ? t.quantitiesCollapseAllBtn
                    : t.quantitiesExpandAllBtn}
                </button>
              )}
            </div>

            {/* Bar 2: Type Filter + Status Filter + Grouping */}
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(hasAnyDuctRuns || hasAnyClearances) && (
                  <div className="flex items-center rounded-md border border-[#243040] bg-[#131A22] p-0.5 text-[11px] sm:text-[10.5px]">
                    {(
                      [
                        { id: 'ALL', label: t.quantitiesFilterAll },
                        ...(hasAnyDuctRuns ? [{ id: 'DUCT' as const, label: t.quantitiesFilterDucts }] : []),
                        ...(hasAnyClearances
                          ? [{ id: 'CLEARANCE' as const, label: t.quantitiesFilterClearance }]
                          : []),
                        { id: 'OTHER', label: t.quantitiesFilterOther },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        data-testid={`quantities-filter-${f.id.toLowerCase()}`}
                        aria-pressed={typeFilter === f.id}
                        onClick={() => setTypeFilter(f.id)}
                        className={`min-h-[34px] rounded px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] sm:px-2 ${
                          typeFilter === f.id
                            ? 'bg-[#1B2430] text-[#00E5FF]'
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                )}

                {hasAnyDuctRuns && (
                  <div className="flex items-center rounded-md border border-[#243040] bg-[#131A22] p-0.5 text-[11px] sm:text-[10.5px]">
                    {(
                      [
                        { id: 'ALL', label: t.ductExportStatusAll },
                        { id: 'PENDING', label: t.ductExportStatusPending },
                        { id: 'EXPORTED', label: t.ductExportStatusExported },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        data-testid={`quantities-status-filter-${st.id.toLowerCase()}`}
                        aria-pressed={statusFilter === st.id}
                        onClick={() => setStatusFilter(st.id)}
                        className={`min-h-[34px] rounded px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] sm:px-2 ${
                          statusFilter === st.id
                            ? st.id === 'EXPORTED'
                              ? 'bg-[#34D399]/18 text-[#34D399]'
                              : st.id === 'PENDING'
                                ? 'bg-[#F59E0B]/18 text-[#F59E0B]'
                                : 'bg-[#1B2430] text-[#00E5FF]'
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Row Grouping Selector (Flat | System | Status) */}
              <div
                className="flex items-center rounded-md border border-[#243040] bg-[#131A22] p-0.5 text-[11px] sm:text-[10.5px]"
                role="group"
                aria-label={t.quantitiesGroupSystem}
              >
                {(
                  [
                    { id: 'NONE' as const, label: t.quantitiesGroupFlat },
                    { id: 'SYSTEM' as const, label: t.quantitiesGroupSystem },
                    ...(hasAnyDuctRuns
                      ? [{ id: 'STATUS' as const, label: t.quantitiesGroupStatus }]
                      : []),
                  ] as const
                ).map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    data-testid={`quantities-group-${g.id.toLowerCase()}`}
                    aria-pressed={groupMode === g.id}
                    onClick={() => setGroupMode(g.id)}
                    className={`min-h-[34px] rounded px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] sm:px-2 ${
                      groupMode === g.id
                        ? 'bg-[#1B2430] text-[#00E5FF]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Bar 3: Export Line Selection + Batch Done/Not Done + Clean Category Breakdown */}
            {rows.length > 0 && (
              <div
                data-testid="quantities-export-selection-bar"
                className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-[#243040]/70 pt-1.5 text-[10.5px]"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    data-testid="quantities-selected-count"
                    className="font-mono-tabular font-semibold text-[#00E5FF]"
                  >
                    {t.ductExportSelectedCountLabel(selectedExportCount, rows.length)}
                  </span>
                  <span className="text-[#334155]">|</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="quantities-select-all"
                      onClick={handleSelectExportAll}
                      className="font-medium text-[#CBD5E1] transition-colors hover:text-[#00E5FF] whitespace-nowrap"
                    >
                      {t.ductExportSelectAllBtn}
                    </button>
                    <span className="text-[#475569]">·</span>
                    <button
                      type="button"
                      data-testid="quantities-select-none"
                      onClick={handleSelectExportNone}
                      className="font-medium text-[#CBD5E1] transition-colors hover:text-[#FB7185] whitespace-nowrap"
                    >
                      {t.ductExportSelectNoneBtn}
                    </button>
                    {hasAnyDuctRuns && (
                      <>
                        <span className="text-[#475569]">·</span>
                        <button
                          type="button"
                          data-testid="quantities-select-not-done"
                          onClick={handleSelectExportNotDone}
                          className="font-medium text-[#F59E0B] transition-colors hover:underline whitespace-nowrap"
                        >
                          {t.ductExportSelectNotDoneBtn}
                        </button>
                        <span className="text-[#475569]">·</span>
                        <button
                          type="button"
                          data-testid="quantities-select-done"
                          onClick={handleSelectExportDone}
                          className="font-medium text-[#34D399] transition-colors hover:underline whitespace-nowrap"
                        >
                          {t.ductExportSelectDoneBtn}
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {onUpdateDuctMeasurement && selectedDuctItems.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="quantities-bulk-mark-done"
                      onClick={() => bulkSetSelectedDuctsDone(true)}
                      className="rounded border border-[#34D399]/40 bg-[#34D399]/12 px-2 py-0.5 text-[10px] font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/22 whitespace-nowrap"
                    >
                      {t.ductMarkSelectedDoneBtn}
                    </button>
                    <button
                      type="button"
                      data-testid="quantities-bulk-mark-pending"
                      onClick={() => bulkSetSelectedDuctsDone(false)}
                      className="rounded border border-[#F59E0B]/40 bg-[#F59E0B]/12 px-2 py-0.5 text-[10px] font-semibold text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/22 whitespace-nowrap"
                    >
                      {t.ductMarkSelectedNotDoneBtn}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Unboxed Categorized Straight / Reducer / Offset / Elbow Summary Line */}
            {ductRunCount > 0 && (
              <div
                data-testid="quantities-category-kpi-strip"
                className="font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-[#243040]/50 pt-1 text-[10.5px] text-[#94A3B8]"
              >
                <span className="font-medium text-[#6EE7B7]">
                  {t.quantitiesCatStraight}:{' '}
                  <b dir="ltr">{breakdownSummary.totals.totalStraightLengthMeters.toFixed(2)}</b>{' '}
                  {language === 'ar' ? 'م' : 'm'} ({breakdownSummary.totals.totalStraightCount})
                </span>
                <span className="text-[#475569]">·</span>
                <span className="font-medium text-[#7DD3FC]">
                  {t.quantitiesCatReducer}:{' '}
                  <b dir="ltr">{breakdownSummary.totals.totalReducerCount}</b>
                </span>
                <span className="text-[#475569]">·</span>
                <span className="font-medium text-[#C4B5FD]">
                  {t.quantitiesCatOffset}:{' '}
                  <b dir="ltr">{breakdownSummary.totals.totalOffsetCount}</b>
                </span>
                <span className="text-[#475569]">·</span>
                <span className="font-medium text-[#FCD34D]">
                  {t.quantitiesCatElbow}:{' '}
                  <b dir="ltr">{breakdownSummary.totals.totalElbowCount}</b>
                </span>
              </div>
            )}
          </div>
        )}

        {/* Table Body */}
        <div className="flex-1 overflow-y-auto">
          {allScopeRows.length === 0 ? (
            <div className="p-6 text-center text-xs leading-relaxed text-[#94A3B8]">
              {t.quantitiesEmpty}
            </div>
          ) : rows.length === 0 ? (
            <div className="p-6 text-center text-xs leading-relaxed text-[#94A3B8]">
              {t.quantitiesNoMatches}
            </div>
          ) : (
            <>
              {/* Mobile Card List (Zero horizontal clipping on narrow screens) */}
              <div className="divide-y divide-[#243040]/70 sm:hidden">
                {groupedSections.map((group) => (
                  <React.Fragment key={`m-grp-${group.key}`}>
                    {groupMode !== 'NONE' && group.label && (
                      <div
                        data-testid={`quantities-mobile-group-header-${group.key}`}
                        className="flex items-center justify-between gap-2 bg-[#0B0F14]/90 px-4 py-2 text-[11px]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: group.accentColor }}
                            aria-hidden="true"
                          />
                          <span className="truncate font-semibold text-[#F1F5F9]">
                            {group.label}
                          </span>
                          <span className="font-mono-tabular text-[10px] text-[#94A3B8]">
                            ({group.rows.length})
                          </span>
                        </div>
                        <div className="font-mono-tabular shrink-0 text-[10.5px] text-[#94A3B8]" dir="ltr">
                          {group.totalGiAreaSqM > 0 ? (
                            <>
                              <span className="font-semibold text-[#38BDF8]">
                                {group.totalGiAreaSqM.toFixed(1)} m²
                              </span>
                              {group.totalWeightKg > 0 && (
                                <span className="ms-1 text-[#F59E0B]">
                                  · ~{group.totalWeightKg.toFixed(1)} kg
                                </span>
                              )}
                            </>
                          ) : group.totalLength > 0 ? (
                            <span>
                              {formatNumeric(group.totalLength)} {t.units[displayUnit].short}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    )}
                    {group.rows.map((row) => {
                  const { item, primary, secondary, ductDetails } = row;
                  const isSelected = item.id === selectedId;
                  const isExpanded = Boolean(expandedDuctIds[item.id]);
                  const isCheckedForExport = !deselectedExportIds.has(item.id);
                  const isDuctDone = item.ductMeta?.exportStatus === 'EXPORTED';
                  const segCount = Math.max(0, item.points.length - 1);

                  return (
                    <div
                      key={`m-${item.id}`}
                      data-testid={`quantity-mobile-row-${item.id}`}
                      className={`transition-colors ${
                        isSelected
                          ? 'bg-[#1B2430] ring-1 ring-inset ring-[#00E5FF]/60'
                          : 'active:bg-[#1B2430]/60'
                      } ${isCheckedForExport ? '' : 'opacity-55'}`}
                    >
                      <div
                        onClick={() => onSelectMeasurement(item)}
                        className="space-y-1.5 px-4 py-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <input
                              type="checkbox"
                              data-testid={`quantities-select-mobile-${item.id}`}
                              checked={isCheckedForExport}
                              onClick={(e) => e.stopPropagation()}
                              onChange={() => toggleRowExportChecked(item.id)}
                              aria-label={item.label || t.toolDuct}
                              className="h-4 w-4 shrink-0 cursor-pointer accent-[#00E5FF]"
                            />
                            <span
                              className="text-xs font-semibold whitespace-nowrap shrink-0"
                              style={{ color: item.color }}
                            >
                              {item.ductMeta
                                ? t.toolDuct
                                : item.clearanceMeta
                                  ? t.typeNames.CLEARANCE
                                  : t.typeNames[item.type]}
                            </span>
                            {item.ductMeta && onUpdateDuctMeasurement && (
                              <button
                                type="button"
                                data-testid={`quantities-done-mobile-${item.id}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleDuctDoneStatus(item);
                                }}
                                className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${
                                  isDuctDone
                                    ? 'border-[#34D399]/50 bg-[#34D399]/18 text-[#34D399]'
                                    : 'border-[#F59E0B]/45 bg-[#F59E0B]/15 text-[#F59E0B]'
                                }`}
                              >
                                {isDuctDone ? (
                                  <CheckCircle2 className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                ) : (
                                  <Clock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                )}
                                <span>
                                  {isDuctDone
                                    ? t.ductExportStatusDoneBadge
                                    : t.ductExportStatusPendingBadge}
                                </span>
                              </button>
                            )}
                            {scope === 'ALL' && project.pageCount > 1 && (
                              <span className="font-mono-tabular shrink-0 text-[10px] text-[#64748B]">
                                P{item.pageIndex + 1}
                              </span>
                            )}
                          </div>

                          <div className="ms-auto flex shrink-0 items-center gap-1.5">
                            {item.type !== 'NOTE' && (
                              <div className="font-mono-tabular text-end leading-tight" dir="ltr">
                                <span className="text-xs font-bold text-[#F1F5F9] whitespace-nowrap">
                                  {primary}
                                </span>
                                {ductDetails?.ductAreaText && (
                                  <span className="ms-1.5 text-[11px] font-semibold text-[#38BDF8] whitespace-nowrap">
                                    · {ductDetails.ductAreaText}
                                  </span>
                                )}
                                {ductDetails && ductDetails.totalWeightKg > 0 && (
                                  <span className="ms-1 text-[10.5px] font-semibold text-[#F59E0B] whitespace-nowrap">
                                    · ~{ductDetails.totalWeightKg.toFixed(1)}kg
                                  </span>
                                )}
                                {secondary !== '—' && (
                                  <div className="text-[10px] text-[#94A3B8]">
                                    {item.type === 'AREA'
                                      ? `${language === 'ar' ? 'محيط:' : 'P:'} ${secondary}`
                                      : secondary}
                                  </div>
                                )}
                              </div>
                            )}

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteMeasurement(item.id);
                              }}
                              aria-label={t.deleteMeasurement}
                              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#64748B] transition-colors hover:bg-[#FB7185]/10 hover:text-[#FB7185]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        <div onClick={(e) => e.stopPropagation()} className="space-y-1.5">
                          {item.ductMeta && onUpdateDuctMeasurement ? (
                            <input
                              type="text"
                              dir="auto"
                              aria-label={t.ductMainLineNameLabel}
                              value={item.ductMeta.mainLineName ?? ''}
                              placeholder={item.label || t.ductMainLineNamePlaceholder}
                              onChange={(e) => {
                                const next = updateDuctMeasurementMainLine(
                                  item,
                                  { mainLineName: e.target.value },
                                  getMutationOpts(item)
                                );
                                onUpdateDuctMeasurement(item.id, next);
                              }}
                              className={`min-h-[42px] w-full rounded-lg border border-[#243040]/80 bg-[#0B0F14]/70 px-2.5 py-1 text-sm font-semibold text-[#F1F5F9] outline-none focus:border-[#F59E0B] focus:bg-[#0B0F14] ${
                                item.ductMeta.mainLineName ? 'placeholder-[#64748B]' : 'placeholder-[#CBD5E1]'
                              }`}
                            />
                          ) : (
                            <input
                              type="text"
                              dir="auto"
                              aria-label={t.labelInputTitle}
                              value={item.label}
                              placeholder={t.labelPlaceholder}
                              onChange={(e) => onUpdateLabel(item.id, e.target.value)}
                              className="min-h-[42px] w-full rounded-lg border border-[#243040]/80 bg-[#0B0F14]/70 px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] focus:bg-[#0B0F14]"
                            />
                          )}

                          {ductDetails && (
                            <div className="space-y-1.5">
                              {breakdownSummary.byRunId[item.id] && (
                                <DuctRunCategoryBreakdown
                                  breakdown={breakdownSummary.byRunId[item.id]}
                                  language={language}
                                  onJumpToSegment={(segIdx) =>
                                    jumpToDuctChildEditor(item.id, { segIdx })
                                  }
                                  onJumpToPoint={(vertexIndex) =>
                                    jumpToDuctChildEditor(item.id, { vertexIndex })
                                  }
                                />
                              )}
                              <div className="flex items-center justify-end">
                                <button
                                  type="button"
                                  data-testid={`quantity-expand-mobile-${item.id}`}
                                  aria-expanded={isExpanded}
                                  onClick={() => toggleDuctExpanded(item.id)}
                                  className="flex min-h-[42px] shrink-0 items-center gap-1 rounded-md border border-[#243040] bg-[#0B0F14] px-3 py-1 text-xs font-semibold text-[#00E5FF] transition-colors hover:border-[#00E5FF]/60 whitespace-nowrap"
                                >
                                  <span>
                                    {t.quantitiesExpandSummary(
                                      item.points.length,
                                      segCount,
                                      ductDetails.fittingCounts.totalFittings
                                    )}
                                  </span>
                                  {isExpanded ? (
                                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                                  ) : (
                                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {ductDetails && isExpanded && renderExpandedMainLinePanel(row)}
                    </div>
                  );
                })}
                  </React.Fragment>
                ))}
              </div>

              {/* Desktop / Tablet Structured Table */}
              <table className="hidden w-full table-fixed border-collapse text-xs sm:table">
                <colgroup>
                  <col className="w-[34px]" />
                  <col className="w-[74px]" />
                  <col />
                  {isWideView && <col className="w-[330px]" />}
                  <col className="w-[116px]" />
                  <col className="w-[68px]" />
                </colgroup>
                <thead className="sticky top-0 z-10 border-b border-[#243040] bg-[#0B0F14] text-[#94A3B8]">
                  <tr>
                    <th className="px-2 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={rows.length > 0 && selectedExportCount === rows.length}
                        ref={(el) => {
                          if (el) {
                            el.indeterminate =
                              selectedExportCount > 0 && selectedExportCount < rows.length;
                          }
                        }}
                        onChange={() =>
                          selectedExportCount === rows.length
                            ? handleSelectExportNone()
                            : handleSelectExportAll()
                        }
                        aria-label={t.ductExportSelectAllBtn}
                        className="h-3.5 w-3.5 cursor-pointer accent-[#00E5FF]"
                      />
                    </th>
                    <th className="px-2 py-2 text-start font-medium">{t.quantitiesColType}</th>
                    <th className="px-2 py-2 text-start font-medium">{t.quantitiesColLabel}</th>
                    {isWideView && (
                      <th className="px-2 py-2 text-start font-medium">
                        {t.quantitiesBreakdownTitle}
                      </th>
                    )}
                    <th className="px-2 py-2 text-end font-medium">{t.quantitiesColPrimary}</th>
                    <th className="w-[68px] px-1.5 py-2" />
                  </tr>
                </thead>
                <tbody
                  className="divide-y divide-[#243040]/70"
                  onMouseLeave={() => onHoverMeasurement?.(null)}
                >
                  {groupedSections.map((group) => (
                    <React.Fragment key={`grp-${group.key}`}>
                      {groupMode !== 'NONE' && group.label && (
                        <tr
                          data-testid={`quantities-group-header-${group.key}`}
                          className="border-y border-[#243040] bg-[#0B0F14]/90"
                        >
                          <td colSpan={isWideView ? 6 : 5} className="px-3 py-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className="h-2 w-2 shrink-0 rounded-full"
                                  style={{ backgroundColor: group.accentColor }}
                                  aria-hidden="true"
                                />
                                <span className="truncate font-semibold text-[#F1F5F9]">
                                  {group.label}
                                </span>
                                <span className="font-mono-tabular text-[10px] text-[#94A3B8]">
                                  ({group.rows.length})
                                </span>
                              </div>
                              <div
                                className="font-mono-tabular shrink-0 text-[10.5px] text-[#94A3B8]"
                                dir="ltr"
                              >
                                {group.totalGiAreaSqM > 0 ? (
                                  <>
                                    <span className="font-semibold text-[#38BDF8]">
                                      {group.totalGiAreaSqM.toFixed(1)} m²
                                    </span>
                                    {group.totalWeightKg > 0 && (
                                      <span className="ms-1.5 text-[#F59E0B]">
                                        · ~{group.totalWeightKg.toFixed(1)} kg
                                      </span>
                                    )}
                                  </>
                                ) : group.totalLength > 0 ? (
                                  <span>
                                    {formatNumeric(group.totalLength)} {t.units[displayUnit].short}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                      {group.rows.map((row) => {
                    const { item, primary, secondary, ductDetails } = row;
                    const isSelected = item.id === selectedId;
                    const isHovered = item.id === hoveredMeasurementId;
                    const isExpanded = Boolean(expandedDuctIds[item.id]);
                    const isStyleEditing = editingStyleId === item.id;
                    const isCheckedForExport = !deselectedExportIds.has(item.id);
                    const isDuctDone = item.ductMeta?.exportStatus === 'EXPORTED';
                    const segCount = Math.max(0, item.points.length - 1);
                    const runBd = breakdownSummary.byRunId[item.id];

                    return (
                      <React.Fragment key={item.id}>
                        <tr
                          data-testid={`quantity-row-${item.id}`}
                          onClick={() => onSelectMeasurement(item)}
                          onMouseEnter={() => onHoverMeasurement?.(item.id)}
                          className={`cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#1B2430] ring-1 ring-inset ring-[#00E5FF]/60'
                              : isHovered
                                ? 'bg-[#00E5FF]/12 ring-1 ring-inset ring-[#00E5FF]/35'
                                : 'hover:bg-[#1B2430]/50'
                          } ${isCheckedForExport ? '' : 'opacity-50'}`}
                        >
                          <td
                            className="px-2 py-2.5 text-center align-top"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              data-testid={`quantities-select-${item.id}`}
                              checked={isCheckedForExport}
                              onChange={() => toggleRowExportChecked(item.id)}
                              aria-label={item.label || t.toolDuct}
                              className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-[#00E5FF]"
                            />
                          </td>
                          <td className="px-2 py-2.5 align-top whitespace-nowrap">
                            <span className="font-semibold" style={{ color: item.color }}>
                              {item.ductMeta
                                ? t.toolDuct
                                : item.clearanceMeta
                                  ? t.typeNames.CLEARANCE
                                  : t.typeNames[item.type]}
                            </span>
                            {item.ductMeta && onUpdateDuctMeasurement && (
                              <div className="mt-1" onClick={(e) => e.stopPropagation()}>
                                <button
                                  type="button"
                                  data-testid={`quantities-done-toggle-${item.id}`}
                                  onClick={() => toggleDuctDoneStatus(item)}
                                  className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[9.5px] font-bold transition-colors ${
                                    isDuctDone
                                      ? 'border-[#34D399]/50 bg-[#34D399]/18 text-[#34D399]'
                                      : 'border-[#F59E0B]/45 bg-[#F59E0B]/15 text-[#F59E0B]'
                                  }`}
                                >
                                  {isDuctDone ? (
                                    <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                                  ) : (
                                    <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                                  )}
                                  <span>
                                    {isDuctDone
                                      ? t.ductExportStatusDoneBadge
                                      : t.ductExportStatusPendingBadge}
                                  </span>
                                </button>
                              </div>
                            )}
                            {scope === 'ALL' && project.pageCount > 1 && (
                              <div className="font-mono-tabular text-[10px] text-[#64748B]">
                                P{item.pageIndex + 1}
                              </div>
                            )}
                          </td>
                          <td className="px-2 py-2 align-top" onClick={(e) => e.stopPropagation()}>
                            {item.ductMeta && onUpdateDuctMeasurement ? (
                              <input
                                type="text"
                                dir="auto"
                                aria-label={t.ductMainLineNameLabel}
                                value={item.ductMeta.mainLineName ?? ''}
                                placeholder={item.label || t.ductMainLineNamePlaceholder}
                                onChange={(e) => {
                                  const next = updateDuctMeasurementMainLine(
                                    item,
                                    { mainLineName: e.target.value },
                                    getMutationOpts(item)
                                  );
                                  onUpdateDuctMeasurement(item.id, next);
                                }}
                                className={`min-h-[28px] w-full min-w-[110px] rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs font-semibold text-[#F1F5F9] outline-none focus:border-[#243040] focus:bg-[#0B0F14] ${
                                  item.ductMeta.mainLineName
                                    ? 'placeholder-[#64748B]'
                                    : 'placeholder-[#CBD5E1]'
                                }`}
                              />
                            ) : (
                              <div className="space-y-1">
                                <input
                                  type="text"
                                  dir="auto"
                                  aria-label={t.labelInputTitle}
                                  value={item.label}
                                  placeholder={t.labelPlaceholder}
                                  onChange={(e) => onUpdateLabel(item.id, e.target.value)}
                                  className="min-h-[28px] w-full min-w-[90px] rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#243040] focus:bg-[#0B0F14]"
                                />
                                {isStyleEditing && onUpdateMeasurementStyle && (
                                  <div className="flex flex-wrap items-center gap-1 px-1.5 pb-1">
                                    <span className="text-[10px] text-[#94A3B8]">
                                      {t.quantitiesColorLabel}:
                                    </span>
                                    {QUICK_EDIT_COLORS.map((clr) => (
                                      <button
                                        key={clr}
                                        type="button"
                                        aria-label={clr}
                                        onClick={() =>
                                          onUpdateMeasurementStyle(item.id, { color: clr })
                                        }
                                        className={`h-4 w-4 rounded-full border transition-transform ${
                                          item.color === clr
                                            ? 'scale-110 border-white'
                                            : 'border-[#243040]'
                                        }`}
                                        style={{ backgroundColor: clr }}
                                      />
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}

                            {ductDetails && !isWideView && (
                              <div className="mt-0.5 px-1.5">
                                <button
                                  type="button"
                                  data-testid={`quantity-expand-${item.id}`}
                                  aria-expanded={isExpanded}
                                  onClick={() => toggleDuctExpanded(item.id)}
                                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#00E5FF] transition-colors hover:text-[#7DD3FC]"
                                >
                                  <span>
                                    {t.quantitiesExpandSummary(
                                      item.points.length,
                                      segCount,
                                      ductDetails.fittingCounts.totalFittings
                                    )}
                                  </span>
                                  {isExpanded ? (
                                    <ChevronUp className="h-3 w-3" aria-hidden="true" />
                                  ) : (
                                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                            )}
                          </td>

                          {isWideView && (
                            <td className="px-2 py-2 align-top" onClick={(e) => e.stopPropagation()}>
                              {ductDetails && runBd ? (
                                <div className="space-y-1">
                                  <DuctRunCategoryBreakdown
                                    breakdown={runBd}
                                    language={language}
                                    onJumpToSegment={(segIdx) =>
                                      jumpToDuctChildEditor(item.id, { segIdx })
                                    }
                                    onJumpToPoint={(vertexIndex) =>
                                      jumpToDuctChildEditor(item.id, { vertexIndex })
                                    }
                                  />
                                  <button
                                    type="button"
                                    data-testid={`quantity-expand-${item.id}`}
                                    aria-expanded={isExpanded}
                                    onClick={() => toggleDuctExpanded(item.id)}
                                    className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#00E5FF] transition-colors hover:text-[#7DD3FC]"
                                  >
                                    <span>
                                      {t.quantitiesExpandSummary(
                                        item.points.length,
                                        segCount,
                                        ductDetails.fittingCounts.totalFittings
                                      )}
                                    </span>
                                    {isExpanded ? (
                                      <ChevronUp className="h-3 w-3" aria-hidden="true" />
                                    ) : (
                                      <ChevronDown className="h-3 w-3" aria-hidden="true" />
                                    )}
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[11px] text-[#64748B]">
                                  {item.cadLayerName || '—'}
                                </span>
                              )}
                            </td>
                          )}

                          <td
                            dir="auto"
                            className={`font-mono-tabular overflow-hidden px-2 py-2.5 text-end align-top ${
                              item.type === 'NOTE' ? '' : 'whitespace-nowrap'
                            }`}
                          >
                            <div
                              className={`font-semibold text-[#F1F5F9] ${
                                item.type === 'NOTE' ? 'truncate text-[11px] text-[#94A3B8]' : ''
                              }`}
                            >
                              {item.type === 'NOTE' ? '—' : primary}
                            </div>
                            {ductDetails?.ductAreaText && (
                              <div className="text-[10.5px] font-semibold text-[#38BDF8]">
                                {ductDetails.ductAreaText}
                              </div>
                            )}
                            {ductDetails && ductDetails.totalWeightKg > 0 && (
                              <div className="text-[10px] font-semibold text-[#F59E0B]">
                                ~{ductDetails.totalWeightKg.toFixed(1)} kg
                              </div>
                            )}
                            {secondary !== '—' && (
                              <div className="text-[10px] text-[#94A3B8]">
                                {item.type === 'AREA'
                                  ? `${language === 'ar' ? 'محيط:' : 'P:'} ${secondary}`
                                  : secondary}
                              </div>
                            )}
                          </td>
                          <td
                            className="px-1.5 py-2 align-top text-end"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="flex items-center justify-end gap-0.5">
                              {!item.ductMeta && onUpdateMeasurementStyle ? (
                                <button
                                  type="button"
                                  data-testid={`quantity-style-${item.id}`}
                                  title={t.quantitiesColorLabel}
                                  aria-label={t.quantitiesColorLabel}
                                  onClick={() =>
                                    setEditingStyleId(isStyleEditing ? null : item.id)
                                  }
                                  className={`flex min-h-[28px] min-w-[26px] items-center justify-center rounded p-1 transition-colors ${
                                    isStyleEditing
                                      ? 'text-[#00E5FF]'
                                      : 'text-[#64748B] hover:text-[#00E5FF]'
                                  }`}
                                >
                                  <Palette className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  title={t.quantitiesLocateBtn}
                                  aria-label={t.quantitiesLocateBtn}
                                  onClick={() => onSelectMeasurement(item)}
                                  className="flex min-h-[28px] min-w-[26px] items-center justify-center rounded p-1 text-[#64748B] transition-colors hover:text-[#00E5FF]"
                                >
                                  <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onDeleteMeasurement(item.id)}
                                aria-label={t.deleteMeasurement}
                                className="flex min-h-[28px] min-w-[26px] items-center justify-center rounded p-1 text-[#64748B] transition-colors hover:text-[#FB7185]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>

                        {ductDetails && !isWideView && (
                          <tr
                            className={
                              isSelected ? 'bg-[#1B2430]/75' : 'bg-[#0E141B]/45'
                            }
                            onMouseEnter={() => onHoverMeasurement?.(item.id)}
                          >
                            <td colSpan={5} className="px-3 pb-2.5 pt-0">
                              {runBd ? (
                                <DuctRunCategoryBreakdown
                                  breakdown={runBd}
                                  language={language}
                                  onJumpToSegment={(segIdx) =>
                                    jumpToDuctChildEditor(item.id, { segIdx })
                                  }
                                  onJumpToPoint={(vertexIndex) =>
                                    jumpToDuctChildEditor(item.id, { vertexIndex })
                                  }
                                />
                              ) : (
                                ductDetails.ductSummaryLine && (
                                  <div
                                    dir={language === 'ar' ? 'rtl' : 'ltr'}
                                    className="font-mono-tabular text-[10.5px] text-[#F59E0B]"
                                  >
                                    {ductDetails.ductSummaryLine}
                                  </div>
                                )
                              )}
                            </td>
                          </tr>
                        )}

                        {ductDetails && isExpanded && (
                          <tr>
                            <td colSpan={isWideView ? 6 : 5} className="p-0">
                              {renderExpandedMainLinePanel(row)}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>

              {hiddenRowCount > 0 && (
                <div className="border-t border-[#243040] p-2.5 text-center">
                  <button
                    type="button"
                    data-testid="quantities-show-all-btn"
                    onClick={() => setShowAllRows(true)}
                    className="w-full rounded-lg border border-[#243040] bg-[#0B0F14] px-3 py-1.5 text-xs font-medium text-[#00E5FF] transition-colors hover:border-[#00E5FF]/60"
                  >
                    {language === 'ar'
                      ? `عرض كل العناصر (+${hiddenRowCount} متبقية من ${rows.length})`
                      : `Show all ${rows.length} items (+${hiddenRowCount} more)`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Totals & CSV Footer */}
        <div className="space-y-2 border-t border-[#243040] bg-[#0B0F14] px-3 py-2.5 pb-safe sm:space-y-3 sm:p-4">
          <div className="grid grid-cols-2 gap-2.5 text-xs sm:gap-3">
            <div>
              <span className="block text-[10.5px] text-[#94A3B8] sm:text-[11px]">
                {t.quantitiesTotalLength}
              </span>
              <span dir="ltr" className="font-mono-tabular text-sm font-semibold text-[#00E5FF]">
                {formatNumeric(totalLength)}{' '}
                <span className="text-[11px] font-normal text-[#94A3B8]">
                  {t.units[displayUnit].short}
                </span>
              </span>
            </div>
            <div>
              <span className="block text-[10.5px] text-[#94A3B8] sm:text-[11px]">
                {t.quantitiesTotalArea}
              </span>
              <span dir="ltr" className="font-mono-tabular text-sm font-semibold text-[#34D399]">
                {formatNumeric(totalArea)}{' '}
                <span className="text-[11px] font-normal text-[#94A3B8]">
                  {t.areaUnits[displayUnit]}
                </span>
              </span>
            </div>
          </div>

          {ductRunCount > 0 && (
            <div className="grid grid-cols-3 gap-2 border-t border-[#243040] pt-2 text-xs sm:gap-3 sm:pt-2.5">
              <div>
                <span className="block truncate text-[10.5px] text-[#94A3B8] sm:text-[11px]">
                  {t.quantitiesTotalGiArea}
                </span>
                <span
                  dir="ltr"
                  data-testid="quantities-footer-gi-area"
                  className="font-mono-tabular text-sm font-semibold text-[#38BDF8]"
                >
                  {totalDuctGiAreaSqM.toFixed(1)}{' '}
                  <span className="text-[11px] font-normal text-[#94A3B8]">
                    {language === 'ar' ? 'م²' : 'm²'}
                  </span>
                </span>
              </div>
              <div>
                <span className="block truncate text-[10.5px] text-[#94A3B8] sm:text-[11px]">
                  {t.quantitiesTotalGiWeight}
                </span>
                <span
                  dir="ltr"
                  data-testid="quantities-footer-gi-weight"
                  className="font-mono-tabular text-sm font-semibold text-[#34D399]"
                >
                  ~{totalDuctWeightKg.toFixed(1)}{' '}
                  <span className="text-[11px] font-normal text-[#94A3B8]">kg</span>
                </span>
              </div>
              <div>
                <span className="block truncate text-[10.5px] text-[#94A3B8] sm:text-[11px]">
                  {t.quantitiesTotalFittings}
                </span>
                <span
                  data-testid="quantities-footer-fittings"
                  className="font-mono-tabular text-xs font-semibold text-[#F59E0B]"
                >
                  {totalDuctFittingsCount}{' '}
                  <span className="text-[10.5px] font-normal text-[#94A3B8]">
                    ({totalDuctElbowsCount} {language === 'ar' ? 'كوع' : 'elbow'} ·{' '}
                    {totalDuctOffsetsCount} {language === 'ar' ? 'أوفست' : 'offset'})
                  </span>
                </span>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              data-testid="quantities-export-csv-btn"
              disabled={selectedExportCount === 0}
              onClick={handleExportCsv}
              className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#131A22] px-2.5 py-1.5 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] disabled:opacity-40 whitespace-nowrap sm:min-h-0 sm:px-3 sm:py-2"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.quantitiesExportCsv}</span>
            </button>

            <button
              type="button"
              data-testid="quantities-export-html-btn"
              disabled={selectedExportCount === 0}
              onClick={handleExportHtml}
              className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#00E5FF]/45 bg-[#00E5FF]/12 px-2.5 py-1.5 text-xs font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/22 disabled:opacity-40 whitespace-nowrap sm:min-h-0 sm:px-3 sm:py-2"
            >
              <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.quantitiesExportHtml}</span>
            </button>

            {canUseWebShare() && (
              <button
                type="button"
                data-testid="quantities-share-csv-btn"
                disabled={selectedExportCount === 0}
                onClick={handleShareCsv}
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#34D399]/45 bg-[#34D399]/12 px-2.5 py-1.5 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/22 disabled:opacity-40 whitespace-nowrap shrink-0 sm:min-h-0 sm:px-3 sm:py-2"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.shareBtn}</span>
              </button>
            )}

            {onClearScopeMeasurements && rows.length > 0 && (
              <button
                type="button"
                onClick={() => onClearScopeMeasurements(scope)}
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-2.5 py-1.5 text-xs font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/20 whitespace-nowrap shrink-0 sm:min-h-0 sm:px-3 sm:py-2"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.clearPageMeasurements}</span>
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
};
