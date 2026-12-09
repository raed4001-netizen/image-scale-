import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Crosshair,
  Download,
  FileCode2,
  Maximize2,
  Minimize2,
  Pencil,
  Search,
  Share2,
  SlidersHorizontal,
  TableProperties,
  Trash2,
  Wind,
  X,
  XCircle,
} from 'lucide-react';
import {
  AppLanguage,
  DuctGaugeGuidelineConfig,
  HvacSystemCategory,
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
  QuantitiesClearanceStatusFilter,
  QuantitiesComputedRow,
  QuantitiesSystemFilter,
  QuantitiesTypeFilter,
  summarizeQuantitiesTotalsFromRows,
  updateDuctMeasurementMainLine,
} from '../utils/quantitiesDuctSummary';
import {
  DEFAULT_MIN_CLEARANCE_MM,
  getClearanceStatusStyle,
  resolveEffectiveMinClearanceMm,
} from '../utils/clearanceMeasureEngine';
import { CustomOrderAccessoryItem } from '../utils/hvacProcurementOrder';
import { DuctDimUnit } from '../utils/hvacFittingAutoNameInfo';
import { groupQuantitiesRows, QuantitiesGroupMode } from '../utils/quantitiesGrouping';
import { buildMeasurementGroupRollups } from '../utils/measurementGroupEngine';
import {
  FocusPointsTarget,
  QuantitiesSortMode,
  sortQuantitiesRows,
} from '../utils/quantitiesFocusAndSort';
import { buildQuantitiesSizeGaugeMatrix } from '../utils/quantitiesSearchAndMatrix';
import {
  isEligibleMeasurementForDuctConversion,
  MeasurementToDuctLineMode,
  OuterEdgeSideChoice,
} from '../utils/measureToDuctOffsetEngine';
import {
  DuctMainLineExpandedEditor,
  DuctMeasurementUpdatePayload,
} from './DuctMainLineExpandedEditor';
import { DuctRunCategoryBreakdown } from './DuctRunCategoryBreakdown';

const QUICK_EDIT_COLORS = ['#00E5FF', '#34D399', '#F59E0B', '#FB7185', '#A78BFA', '#F1F5F9'] as const;
const QUICK_EDIT_WIDTHS = [1.5, 2.5, 4] as const;

export type { DuctMeasurementUpdatePayload, FocusPointsTarget };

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
  onChangeDuctDimUnit?: (unit: DuctDimUnit) => void;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  minClearanceMm?: number;
  insulationEnabled?: boolean;
  insulationThicknessMm?: number;
  sheetWidthM?: number;
  sheetLengthM?: number;
  calculatorItems?: CustomOrderAccessoryItem[];
  selectedId: string | null;
  hoveredMeasurementId?: string | null;
  onSelectMeasurement: (item: MeasurementItem, focusTarget?: FocusPointsTarget) => void;
  onHoverMeasurement?: (id: string | null) => void;
  onUpdateLabel: (id: string, label: string) => void;
  onUpdateMeasurementStyle?: (id: string, patch: { color?: string; strokeWidth?: number }) => void;
  onUpdateMeasurementFields?: (
    id: string,
    patch: Partial<
      Pick<
        MeasurementItem,
        'curveMeta' | 'angleMeta' | 'segmentSpecs' | 'segmentCurves' | 'groupMeta' | 'clearanceMeta' | 'label'
      >
    >
  ) => void;
  onUpdateDuctMeasurement?: (id: string, payload: DuctMeasurementUpdatePayload) => void;
  onAutoFillDuctSegmentFromCad?: (item: MeasurementItem, segIdx: number) => void;
  onStartPickLeaderForSegment?: (item: MeasurementItem, segIdx: number) => void;
  onOpenEditDuctSpecs?: (item: MeasurementItem) => void;
  onDeleteMeasurement: (id: string) => void;
  onClearScopeMeasurements?: (scope: 'PAGE' | 'ALL') => void;
  onConvertMeasurementsToDuct?: (opts: BatchConvertMeasurementsToDuctOptions) => void;
  onClose: () => void;
}

export interface BatchConvertMeasurementsToDuctOptions {
  targetIds?: string[];
  pageIndexFilter?: number;
  lineMode: MeasurementToDuctLineMode;
  sideChoice: OuterEdgeSideChoice;
  defaultWidthMm?: number;
}

const QuantitiesDrawerComponent: React.FC<QuantitiesDrawerProps> = ({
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
  onChangeDuctDimUnit,
  gaugeGuideline = null,
  minClearanceMm = DEFAULT_MIN_CLEARANCE_MM,
  insulationEnabled = false,
  insulationThicknessMm = 25,
  sheetWidthM,
  sheetLengthM,
  calculatorItems = [],
  selectedId,
  hoveredMeasurementId,
  onSelectMeasurement,
  onHoverMeasurement,
  onUpdateLabel,
  onUpdateMeasurementStyle,
  onUpdateMeasurementFields,
  onUpdateDuctMeasurement,
  onAutoFillDuctSegmentFromCad,
  onStartPickLeaderForSegment,
  onOpenEditDuctSpecs,
  onDeleteMeasurement,
  onClearScopeMeasurements,
  onConvertMeasurementsToDuct,
  onClose,
}) => {
  const ductDimUnit: DuctDimUnit = propDuctDimUnit ?? (displayUnit === 'cm' ? 'cm' : 'mm');
  const t = TRANSLATIONS[language];
  const [scope, setScope] = useState<'PAGE' | 'ALL'>('PAGE');
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<QuantitiesTypeFilter>('ALL');
  const [systemFilter, setSystemFilter] = useState<QuantitiesSystemFilter>('ALL');
  const [clearanceStatusFilter, setClearanceStatusFilter] =
    useState<QuantitiesClearanceStatusFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'EXPORTED'>('ALL');
  const [groupMode, setGroupMode] = useState<QuantitiesGroupMode>('NONE');
  const [sortMode, setSortMode] = useState<QuantitiesSortMode>('DEFAULT');
  const [viewMode, setViewMode] = useState<'ROWS' | 'MATRIX'>('ROWS');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [showDetailedBreakdown, setShowDetailedBreakdown] = useState<boolean>(true);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [deselectedExportIds, setDeselectedExportIds] = useState<Set<string>>(new Set());
  const [showAllRows, setShowAllRows] = useState(false);
  const [expandedDuctIds, setExpandedDuctIds] = useState<Record<string, boolean>>({});
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [isWideView, setIsWideView] = useState(false);
  const [isConvertPanelOpen, setIsConvertPanelOpen] = useState(false);
  const [convertLineMode, setConvertLineMode] = useState<MeasurementToDuctLineMode>('OUTER_EDGE');
  const [convertSideChoice, setConvertSideChoice] = useState<OuterEdgeSideChoice>('AUTO');
  const [convertScopeChoice, setConvertScopeChoice] = useState<'SELECTED' | 'ALL_VISIBLE'>('SELECTED');
  const [convertFallbackWidthStr, setConvertFallbackWidthStr] = useState('');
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
        gaugeGuideline,
        {
          minClearanceMm,
          insulationEnabled,
          insulationThicknessMm,
          sheetWidthM,
          sheetLengthM,
        }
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
      minClearanceMm,
      insulationEnabled,
      insulationThicknessMm,
      sheetWidthM,
      sheetLengthM,
    ]
  );

  const allScopeRows = computedSummary.rows;
  const allScopeClearanceCounts = computedSummary.clearanceCounts;
  const hasAnyDuctRuns = computedSummary.ductRunCount > 0;
  const hasAnyClearances = useMemo(
    () => allScopeRows.some((r) => Boolean(r.item.clearanceMeta)),
    [allScopeRows]
  );

  const availableSystems = useMemo(() => {
    const counts = new Map<HvacSystemCategory, number>();
    for (const r of allScopeRows) {
      const sys = r.item.ductMeta?.system ?? r.generalHvac?.system;
      if (sys) counts.set(sys, (counts.get(sys) ?? 0) + 1);
    }
    const order: HvacSystemCategory[] = ['SUPPLY', 'RETURN', 'EXHAUST', 'FRESH', 'MAIN_DUCT', 'FLEX', 'OTHER'];
    return order
      .filter((s) => (counts.get(s) ?? 0) > 0)
      .map((s) => ({ system: s, count: counts.get(s)! }));
  }, [allScopeRows]);

  const typeAndSearchRows = useMemo(
    () =>
      filterQuantitiesRows(
        allScopeRows,
        searchQuery,
        typeFilter,
        clearanceStatusFilter,
        systemFilter,
        displayUnit
      ),
    [allScopeRows, searchQuery, typeFilter, clearanceStatusFilter, systemFilter, displayUnit]
  );

  const filteredRows = useMemo(() => {
    if (statusFilter === 'ALL') return typeAndSearchRows;
    return typeAndSearchRows.filter((r) => {
      if (!r.item.ductMeta) return false;
      const isDone = r.item.ductMeta.exportStatus === 'EXPORTED';
      return statusFilter === 'EXPORTED' ? isDone : !isDone;
    });
  }, [typeAndSearchRows, statusFilter]);

  const sortedFilteredRows = useMemo(
    () => sortQuantitiesRows(filteredRows, sortMode, language),
    [filteredRows, sortMode, language]
  );

  const {
    rows,
    totalLength,
    totalArea,
    totalDuctGiAreaSqM,
    totalDuctInsulationSqM,
    totalDuctWeightKg,
    totalDuctSheets,
    totalDuctFittingsCount,
    totalDuctOffsetsCount,
    totalDuctElbowsCount,
    ductRunCount,
  } = useMemo(() => summarizeQuantitiesTotalsFromRows(sortedFilteredRows), [sortedFilteredRows]);

  const calcTakeoffRollup = useMemo(() => {
    const activeCalc = calculatorItems.filter(
      (c) => c.source === 'CALCULATOR' || (c.areaSqM ?? 0) > 0
    );
    let areaSqM = 0;
    let weightKg = 0;
    let sheets = 0;
    for (const c of activeCalc) {
      areaSqM += c.areaSqM ?? 0;
      weightKg += c.totalWeightKg ?? 0;
      sheets += c.sheetCount ?? 0;
    }
    return { count: activeCalc.length, areaSqM, weightKg, sheets };
  }, [calculatorItems]);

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
  const allEligibleConvertItems = useMemo(
    () => rows.filter((r) => isEligibleMeasurementForDuctConversion(r.item)).map((r) => r.item),
    [rows]
  );
  const selectedEligibleConvertItems = useMemo(
    () => allEligibleConvertItems.filter((item) => selectedExportIdSet.has(item.id)),
    [allEligibleConvertItems, selectedExportIdSet]
  );

  const breakdownSummary = useMemo(
    () => buildQuantitiesBreakdown(rows, language, ductDimUnit),
    [rows, language, ductDimUnit]
  );

  const groupRollups = useMemo(
    () => buildMeasurementGroupRollups(rows),
    [rows]
  );

  const visibleDuctRows = useMemo(
    () => rows.filter((r) => Boolean(r.item.ductMeta && r.ductDetails)),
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

  const sizeGaugeMatrix = useMemo(
    () => buildQuantitiesSizeGaugeMatrix(rows, language, ductDimUnit),
    [rows, language, ductDimUnit]
  );

  const hasActiveSearchOrFilters =
    Boolean(searchQuery.trim()) ||
    typeFilter !== 'ALL' ||
    systemFilter !== 'ALL' ||
    clearanceStatusFilter !== 'ALL' ||
    statusFilter !== 'ALL';

  const nonDefaultSettingsCount =
    (groupMode !== 'NONE' ? 1 : 0) +
    (sortMode !== 'DEFAULT' ? 1 : 0) +
    (statusFilter !== 'ALL' ? 1 : 0) +
    (!showDetailedBreakdown ? 1 : 0) +
    (scope === 'ALL' && project.pageCount > 1 ? 1 : 0);

  if (!isOpen) return null;

  const toggleGroupCollapsed = (groupKey: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const handleResetAllFilters = () => {
    setSearchQuery('');
    setTypeFilter('ALL');
    setSystemFilter('ALL');
    setClearanceStatusFilter('ALL');
    setStatusFilter('ALL');
    setGroupMode('NONE');
    setSortMode('DEFAULT');
  };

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
        minClearanceMm,
        insulationEnabled,
        insulationThicknessMm,
        sheetWidthM,
        sheetLengthM,
        calculatorItems,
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
      minClearanceMm,
      insulationEnabled,
      insulationThicknessMm,
      sheetWidthM,
      sheetLengthM,
      calculatorItems,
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
        minClearanceMm,
        insulationEnabled,
        insulationThicknessMm,
        sheetWidthM,
        sheetLengthM,
        calculatorItems,
      }
    );
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    await shareOrDownloadFile(blob, filename, `${project.title} — ${t.quantitiesTitle}`);
  };

  const jumpToDuctChildAndPlan = (
    item: MeasurementItem,
    target: { segIdx?: number; vertexIndex?: number }
  ) => {
    setExpandedDuctIds((prev) => ({ ...prev, [item.id]: true }));
    setEditorFocusTarget({
      runId: item.id,
      segIdx: target.segIdx,
      vertexIndex: target.vertexIndex,
      nonce: Date.now(),
    });
    onSelectMeasurement(item, target);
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
        onLocateRun={(m) => onSelectMeasurement(m)}
        onLocateSegment={(m, segIdx) => onSelectMeasurement(m, { segIdx })}
        onLocatePoint={(m, vertexIndex) => onSelectMeasurement(m, { vertexIndex })}
        onDeleteRun={(id) => onDeleteMeasurement(id)}
        initialFocusSegIdx={focusMatch?.segIdx}
        initialFocusVertexIdx={focusMatch?.vertexIndex}
        focusNonce={focusMatch?.nonce}
        testIdPrefix="quantity"
      />
    );
  };

  const renderStandardInlineEditor = (item: MeasurementItem) => {
    const curWidth = item.strokeWidth ?? 2.2;
    return (
      <div
        data-testid={`quantity-inline-edit-${item.id}`}
        onClick={(e) => e.stopPropagation()}
        className="space-y-2.5 border-t border-[#243040] bg-[#0B0F14]/95 px-3.5 py-3 text-xs"
      >
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="block min-w-0 sm:col-span-2">
            <span className="mb-1 block text-[10.5px] font-medium text-[#94A3B8]">
              {t.labelInputTitle}
            </span>
            <input
              type="text"
              dir="auto"
              autoFocus
              data-testid={`quantity-inline-label-${item.id}`}
              value={item.label}
              placeholder={t.labelPlaceholder}
              onChange={(e) => onUpdateLabel(item.id, e.target.value)}
              className="min-h-[42px] w-full rounded-lg border border-[#243040] bg-[#131A22] px-3 py-1.5 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[34px] sm:text-xs"
            />
          </label>

          {onUpdateMeasurementStyle && (
            <>
              <div>
                <span className="mb-1 block text-[10.5px] font-medium text-[#94A3B8]">
                  {t.quantitiesColorLabel}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {QUICK_EDIT_COLORS.map((clr) => (
                    <button
                      key={clr}
                      type="button"
                      aria-label={clr}
                      onClick={() => onUpdateMeasurementStyle(item.id, { color: clr })}
                      className={`h-7 w-7 rounded-full border-2 transition-transform sm:h-6 sm:w-6 ${
                        item.color === clr
                          ? 'scale-110 border-white ring-2 ring-[#00E5FF]/50'
                          : 'border-[#243040] hover:scale-105'
                      }`}
                      style={{ backgroundColor: clr }}
                    />
                  ))}
                </div>
              </div>

              <div>
                <span className="mb-1 block text-[10.5px] font-medium text-[#94A3B8]">
                  {t.quantitiesStrokeWidthLabel}
                </span>
                <div className="flex items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22] p-0.5 text-[11px]">
                  {QUICK_EDIT_WIDTHS.map((wVal) => {
                    const active = Math.abs(curWidth - wVal) < 0.45;
                    return (
                      <button
                        key={wVal}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onUpdateMeasurementStyle(item.id, { strokeWidth: wVal })}
                        className={`font-mono-tabular min-h-[34px] flex-1 rounded-md px-2 py-0.5 font-semibold transition-colors sm:min-h-[26px] ${
                          active
                            ? 'bg-[#1B2430] text-[#00E5FF]'
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {wVal}px
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => onSelectMeasurement(item)}
            className="flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#243040] bg-[#131A22] px-3 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] sm:min-h-[30px]"
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.quantitiesLocateBtn}</span>
          </button>
          <button
            type="button"
            data-testid={`quantity-inline-done-${item.id}`}
            onClick={() => setEditingItemId(null)}
            className="flex min-h-[38px] items-center gap-1 rounded-lg bg-[#00E5FF] px-3.5 py-1 text-xs font-semibold text-[#0B0F14] transition-colors hover:bg-[#33ECFF] sm:min-h-[30px]"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.quantitiesDoneEditingBtn}</span>
          </button>
        </div>
      </div>
    );
  };

  const getDisplayTitle = (row: QuantitiesComputedRow) => {
    const { item, ductDetails, secondary } = row;
    if (item.ductMeta) {
      return (
        item.ductMeta.mainLineName?.trim() ||
        ductDetails?.mainLineDisplayName ||
        item.label.trim() ||
        t.toolDuct
      );
    }
    if (item.label.trim()) return item.label.trim();
    if (item.clearanceMeta) return t.typeNames.CLEARANCE;
    if (item.type === 'CURVE' && !item.curveMeta?.closed) {
      return t.ductElbowName;
    }
    if (
      item.type === 'DISTANCE' &&
      secondary &&
      secondary !== '—' &&
      (item.segmentSpecs?.length || item.segmentCurves?.length)
    ) {
      return `${t.typeNames.DISTANCE} · ${secondary.split(' · ')[0]}`;
    }
    return t.typeNames[item.type];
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
        data-testid="quantities-drawer"
        className={`fixed inset-x-0 bottom-0 z-40 flex h-[92dvh] max-h-[92dvh] w-full shrink-0 flex-col overflow-hidden overscroll-y-contain rounded-t-2xl border-t border-[#243040] bg-[#131A22] shadow-2xl transition-[width,max-width] duration-200 sm:static sm:z-20 sm:h-full sm:max-h-none sm:rounded-none sm:border-t-0 sm:border-s sm:shadow-none ${
          isWideView ? 'sm:w-[820px] sm:max-w-[820px]' : 'sm:w-[520px] sm:max-w-[520px]'
        }`}
      >
        {/* Mobile Grab Affordance */}
        <div className="flex justify-center pt-1.5 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        {/* Clean Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#243040] px-3.5 py-2 sm:py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <TableProperties className="h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-[13px] font-semibold text-[#F1F5F9]">
                  {t.quantitiesTitle}
                </h2>
                {rows.length > 0 && (
                  <span className="font-mono-tabular shrink-0 text-[11px] text-[#94A3B8]">
                    ({rows.length})
                  </span>
                )}
              </div>
              {rows.length > 0 && (
                <p className="hidden truncate text-[10px] text-[#64748B] sm:block">
                  {t.quantitiesJumpHintText}
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onConvertMeasurementsToDuct && allEligibleConvertItems.length > 0 && (
              <button
                type="button"
                data-testid="quantities-open-convert-duct-btn"
                aria-expanded={isConvertPanelOpen}
                onClick={() => setIsConvertPanelOpen((o) => !o)}
                className={`flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[30px] ${
                  isConvertPanelOpen
                    ? 'border-[#F59E0B] bg-[#F59E0B] text-[#0B0F14]'
                    : 'border-[#F59E0B]/55 bg-[#F59E0B]/15 text-[#F59E0B] hover:bg-[#F59E0B]/28'
                }`}
              >
                <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{`${t.convertAllToDuctBtn} (${allEligibleConvertItems.length})`}</span>
              </button>
            )}

            {allScopeRows.length > 0 && (
              <button
                type="button"
                data-testid="quantities-settings-btn"
                aria-expanded={isSettingsOpen}
                onClick={() => setIsSettingsOpen((o) => !o)}
                className={`flex min-h-[38px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[30px] ${
                  isSettingsOpen || nonDefaultSettingsCount > 0
                    ? 'border-[#00E5FF]/60 bg-[#00E5FF]/12 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#00E5FF] hover:text-[#00E5FF]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.quantitiesSettingsBtn}</span>
                {nonDefaultSettingsCount > 0 && (
                  <span className="font-mono-tabular text-[10px] opacity-90">
                    ({nonDefaultSettingsCount})
                  </span>
                )}
              </button>
            )}

            <button
              type="button"
              data-testid="quantities-wide-toggle"
              onClick={() => setIsWideView((v) => !v)}
              title={isWideView ? t.quantitiesCompactViewBtn : t.quantitiesWideViewBtn}
              aria-label={isWideView ? t.quantitiesCompactViewBtn : t.quantitiesWideViewBtn}
              aria-pressed={isWideView}
              className="hidden min-h-[30px] shrink-0 items-center gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] px-2 py-1 text-[10.5px] font-medium text-[#CBD5E1] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] whitespace-nowrap sm:inline-flex"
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
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Streamlined Primary Bar + Collapsible Organized Table Settings Panel */}
        {allScopeRows.length > 0 && (
          <div className="space-y-2 border-b border-[#243040] bg-[#0B0F14]/80 px-3 py-2">
            {/* Search + Type Filter + Expand All */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="relative min-w-[160px] flex-1">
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
                  className="min-h-[38px] w-full rounded-lg border border-[#243040] bg-[#131A22] pe-7 ps-8 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[32px] sm:text-xs"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={t.cancel}
                    className="absolute end-1.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded text-[#64748B] hover:text-[#F1F5F9]"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {(hasAnyDuctRuns || hasAnyClearances) && (
                <div className="flex items-center rounded-lg border border-[#243040] bg-[#131A22] p-0.5 text-[11px] sm:text-[10.5px]">
                  {(
                    [
                      { id: 'ALL', label: t.quantitiesFilterAll },
                      ...(hasAnyDuctRuns
                        ? [{ id: 'DUCT' as const, label: t.quantitiesFilterDucts }]
                        : []),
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
                      onClick={() => {
                        setTypeFilter(f.id);
                        if (f.id !== 'CLEARANCE' && f.id !== 'ALL') {
                          setClearanceStatusFilter('ALL');
                        }
                      }}
                      className={`min-h-[34px] rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[26px] ${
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

              {hasAnyClearances &&
                (typeFilter === 'CLEARANCE' ||
                  allScopeClearanceCounts.clash > 0 ||
                  allScopeClearanceCounts.warn > 0) && (
                  <div
                    data-testid="quantities-clearance-status-bar"
                    className="flex flex-wrap items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22] p-0.5 text-[10.5px]"
                  >
                    {(
                      [
                        {
                          id: 'ALL' as const,
                          label: t.clearanceFilterAll,
                          count:
                            allScopeClearanceCounts.clash +
                            allScopeClearanceCounts.warn +
                            allScopeClearanceCounts.pass +
                            allScopeClearanceCounts.unrated,
                          cls: 'text-[#CBD5E1]',
                        },
                        {
                          id: 'CLASH' as const,
                          label: t.clearanceFilterClash,
                          count: allScopeClearanceCounts.clash,
                          cls: 'text-[#FB7185]',
                        },
                        {
                          id: 'WARN' as const,
                          label: t.clearanceFilterWarn,
                          count: allScopeClearanceCounts.warn,
                          cls: 'text-[#F59E0B]',
                        },
                        {
                          id: 'PASS' as const,
                          label: t.clearanceFilterPass,
                          count: allScopeClearanceCounts.pass,
                          cls: 'text-[#34D399]',
                        },
                      ] as const
                    ).map((cf) => (
                      <button
                        key={cf.id}
                        type="button"
                        data-testid={`quantities-clearance-filter-${cf.id.toLowerCase()}`}
                        aria-pressed={clearanceStatusFilter === cf.id}
                        onClick={() => {
                          setClearanceStatusFilter(cf.id);
                          if (cf.id !== 'ALL' && typeFilter !== 'CLEARANCE') {
                            setTypeFilter('CLEARANCE');
                          }
                        }}
                        className={`flex min-h-[34px] items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[26px] ${
                          clearanceStatusFilter === cf.id
                            ? 'bg-[#1B2430] ring-1 ring-[#00E5FF]/50 ' + cf.cls
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        <span>{cf.label}</span>
                        <span className="font-mono-tabular opacity-85">{cf.count}</span>
                      </button>
                    ))}
                  </div>
                )}

              {visibleDuctRows.length > 0 && viewMode === 'ROWS' && (
                <button
                  type="button"
                  data-testid="quantities-expand-all-btn"
                  onClick={handleToggleExpandAllDucts}
                  className="min-h-[38px] shrink-0 rounded-lg border border-[#243040] bg-[#131A22] px-2.5 py-1 text-[11px] font-medium text-[#00E5FF] transition-colors hover:border-[#00E5FF]/60 whitespace-nowrap sm:min-h-[32px] sm:text-[10.5px]"
                >
                  {areAllDuctsExpanded ? t.quantitiesCollapseAllBtn : t.quantitiesExpandAllBtn}
                </button>
              )}
            </div>

            {/* Quick Organize Strip: View Switch, Group By, Sort By & System Quick Filters */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {hasAnyDuctRuns && (
                <div
                  role="tablist"
                  aria-label={t.quantitiesViewRunsBtn}
                  className="flex items-center rounded-lg border border-[#243040] bg-[#131A22] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'ROWS'}
                    data-testid="quantities-view-rows"
                    onClick={() => setViewMode('ROWS')}
                    className={`min-h-[30px] rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] ${
                      viewMode === 'ROWS'
                        ? 'bg-[#1B2430] text-[#00E5FF]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {t.quantitiesViewRunsBtn}
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={viewMode === 'MATRIX'}
                    data-testid="quantities-view-matrix"
                    onClick={() => setViewMode('MATRIX')}
                    className={`min-h-[30px] rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] ${
                      viewMode === 'MATRIX'
                        ? 'bg-[#1B2430] text-[#00E5FF]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {t.quantitiesViewMatrixBtn}
                  </button>
                </div>
              )}

              {viewMode === 'ROWS' && (
                <>
                  <label className="flex min-h-[30px] items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22] px-2 py-0.5 text-[#94A3B8] sm:min-h-[26px]">
                    <span className="text-[10px] whitespace-nowrap">
                      {language === 'ar' ? 'تجميع:' : 'Group:'}
                    </span>
                    <select
                      aria-label={language === 'ar' ? 'تجميع الصفوف' : 'Group Rows'}
                      data-testid="quantities-quick-group-select"
                      value={groupMode}
                      onChange={(e) => setGroupMode(e.target.value as QuantitiesGroupMode)}
                      className="bg-transparent text-[11px] font-semibold text-[#F1F5F9] outline-none"
                    >
                      <option value="NONE" className="bg-[#131A22]">
                        {t.quantitiesGroupFlat}
                      </option>
                      <option value="SYSTEM" className="bg-[#131A22]">
                        {t.quantitiesGroupSystem}
                      </option>
                      {hasAnyDuctRuns && (
                        <>
                          <option value="SHAPE" className="bg-[#131A22]">
                            {t.quantitiesGroupShape}
                          </option>
                          <option value="GAUGE" className="bg-[#131A22]">
                            {t.quantitiesGroupGauge}
                          </option>
                          <option value="STATUS" className="bg-[#131A22]">
                            {t.quantitiesGroupStatus}
                          </option>
                        </>
                      )}
                      {groupRollups.length > 0 && (
                        <option value="GROUP" className="bg-[#131A22]">
                          {t.quantitiesGroupSession}
                        </option>
                      )}
                      {scope === 'ALL' && project.pageCount > 1 && (
                        <option value="PAGE" className="bg-[#131A22]">
                          {t.quantitiesGroupPage}
                        </option>
                      )}
                    </select>
                  </label>

                  <label className="flex min-h-[30px] items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22] px-2 py-0.5 text-[#94A3B8] sm:min-h-[26px]">
                    <ArrowUpDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <select
                      aria-label={t.quantitiesSettingsSortLabel}
                      data-testid="quantities-quick-sort-select"
                      value={sortMode}
                      onChange={(e) => setSortMode(e.target.value as QuantitiesSortMode)}
                      className="bg-transparent text-[11px] font-semibold text-[#F1F5F9] outline-none"
                    >
                      <option value="DEFAULT" className="bg-[#131A22]">
                        {t.quantitiesSortDefault}
                      </option>
                      <option value="WEIGHT_DESC" className="bg-[#131A22]">
                        {t.quantitiesSortWeight}
                      </option>
                      <option value="AREA_DESC" className="bg-[#131A22]">
                        {t.quantitiesSortGiArea}
                      </option>
                      <option value="LENGTH_DESC" className="bg-[#131A22]">
                        {t.quantitiesSortLength}
                      </option>
                      <option value="SIZE_DESC" className="bg-[#131A22]">
                        {t.quantitiesSortSize}
                      </option>
                      <option value="NAME_ASC" className="bg-[#131A22]">
                        {t.quantitiesSortName}
                      </option>
                      {scope === 'ALL' && project.pageCount > 1 && (
                        <option value="PAGE_ASC" className="bg-[#131A22]">
                          {t.quantitiesSortPage}
                        </option>
                      )}
                    </select>
                  </label>
                </>
              )}

              {hasActiveSearchOrFilters && (
                <div className="ms-auto flex items-center gap-1.5 text-[10.5px]">
                  <span className="font-mono-tabular text-[#00E5FF]">
                    {t.quantitiesSearchMatchCount(rows.length, allScopeRows.length)}
                  </span>
                  <button
                    type="button"
                    data-testid="quantities-reset-filters-btn"
                    onClick={handleResetAllFilters}
                    className="font-semibold text-[#F59E0B] hover:underline whitespace-nowrap"
                  >
                    {t.quantitiesResetFiltersBtn}
                  </button>
                </div>
              )}
            </div>

            {/* Quick System Filter Tabs when multiple HVAC systems are present */}
            {availableSystems.length > 1 && (
              <div
                data-testid="quantities-system-filter-bar"
                className="flex flex-wrap items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22] p-0.5 text-[10.5px]"
              >
                <button
                  type="button"
                  data-testid="quantities-system-filter-all"
                  aria-pressed={systemFilter === 'ALL'}
                  onClick={() => setSystemFilter('ALL')}
                  className={`min-h-[28px] rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[22px] ${
                    systemFilter === 'ALL'
                      ? 'bg-[#1B2430] text-[#00E5FF]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {t.quantitiesFilterAll}
                </button>
                {availableSystems.map((entry) => (
                  <button
                    key={entry.system}
                    type="button"
                    data-testid={`quantities-system-filter-${entry.system.toLowerCase()}`}
                    aria-pressed={systemFilter === entry.system}
                    onClick={() => {
                      setSystemFilter(entry.system);
                      if (typeFilter === 'CLEARANCE' || typeFilter === 'OTHER') {
                        setTypeFilter('DUCT');
                      }
                    }}
                    className={`flex min-h-[28px] items-center gap-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[22px] ${
                      systemFilter === entry.system
                        ? 'bg-[#1B2430] text-[#00E5FF]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <span>{t.ductSystems[entry.system]}</span>
                    <span className="font-mono-tabular opacity-75">{entry.count}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Organized Collapsible Table Settings Drawer */}
            {isSettingsOpen && (
              <div
                data-testid="quantities-settings-panel"
                className="max-h-[42dvh] space-y-2.5 overflow-y-auto rounded-xl border border-[#243040] bg-[#131A22] p-3 text-xs shadow-lg sm:max-h-none sm:overflow-visible"
              >
                <div className="flex items-center justify-between border-b border-[#243040] pb-1.5">
                  <span className="font-semibold text-[#F1F5F9]">
                    {t.quantitiesSettingsTitle}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setGroupMode('NONE');
                      setSortMode('DEFAULT');
                      setStatusFilter('ALL');
                      setShowDetailedBreakdown(true);
                      setScope('PAGE');
                    }}
                    className="text-[10.5px] font-medium text-[#94A3B8] transition-colors hover:text-[#00E5FF]"
                  >
                    {t.ductSegResetBtn}
                  </button>
                </div>

                {/* Group 1: Scope, Grouping & Sorting */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {project.pageCount > 1 && (
                    <div>
                      <span className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                        {language === 'ar' ? 'نطاق الصفحات' : 'Page Scope'}
                      </span>
                      <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => setScope('PAGE')}
                          className={`min-h-[34px] flex-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[26px] ${
                            scope === 'PAGE'
                              ? 'bg-[#1B2430] text-[#00E5FF]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {t.quantitiesScopePage}
                        </button>
                        <button
                          type="button"
                          onClick={() => setScope('ALL')}
                          className={`min-h-[34px] flex-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[26px] ${
                            scope === 'ALL'
                              ? 'bg-[#1B2430] text-[#00E5FF]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {t.quantitiesScopeAll}
                        </button>
                      </div>
                    </div>
                  )}

                  <div>
                    <span className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                      {language === 'ar' ? 'تجميع الصفوف' : 'Group Rows'}
                    </span>
                    <div
                      className="flex flex-wrap items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[11px]"
                      role="group"
                      aria-label={t.quantitiesGroupSystem}
                    >
                      {(
                        [
                          { id: 'NONE' as const, label: t.quantitiesGroupFlat },
                          { id: 'SYSTEM' as const, label: t.quantitiesGroupSystem },
                          ...(hasAnyDuctRuns
                            ? [
                                { id: 'SHAPE' as const, label: t.quantitiesGroupShape },
                                { id: 'GAUGE' as const, label: t.quantitiesGroupGauge },
                                { id: 'STATUS' as const, label: t.quantitiesGroupStatus },
                              ]
                            : []),
                          ...(groupRollups.length > 0
                            ? [{ id: 'GROUP' as const, label: t.quantitiesGroupSession }]
                            : []),
                          ...(scope === 'ALL' && project.pageCount > 1
                            ? [{ id: 'PAGE' as const, label: t.quantitiesGroupPage }]
                            : []),
                        ] as const
                      ).map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          data-testid={`quantities-group-${g.id.toLowerCase()}`}
                          aria-pressed={groupMode === g.id}
                          onClick={() => setGroupMode(g.id)}
                          className={`min-h-[34px] flex-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[26px] ${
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

                  <div className={project.pageCount > 1 ? 'sm:col-span-2' : ''}>
                    <span className="mb-1 flex items-center gap-1 text-[10px] font-medium text-[#94A3B8]">
                      <ArrowUpDown className="h-3 w-3" aria-hidden="true" />
                      <span>{t.quantitiesSettingsSortLabel}</span>
                    </span>
                    <div className="flex flex-wrap items-center gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[10.5px]">
                      {(
                        [
                          { id: 'DEFAULT' as const, label: t.quantitiesSortDefault },
                          { id: 'LENGTH_DESC' as const, label: t.quantitiesSortLength },
                          ...(hasAnyDuctRuns
                            ? [
                                { id: 'AREA_DESC' as const, label: t.quantitiesSortGiArea },
                                { id: 'WEIGHT_DESC' as const, label: t.quantitiesSortWeight },
                                { id: 'SIZE_DESC' as const, label: t.quantitiesSortSize },
                              ]
                            : []),
                          { id: 'NAME_ASC' as const, label: t.quantitiesSortName },
                          ...(scope === 'ALL' && project.pageCount > 1
                            ? [{ id: 'PAGE_ASC' as const, label: t.quantitiesSortPage }]
                            : []),
                        ] as const
                      ).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          data-testid={`quantities-sort-${s.id.toLowerCase()}`}
                          aria-pressed={sortMode === s.id}
                          onClick={() => setSortMode(s.id)}
                          className={`min-h-[32px] flex-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] ${
                            sortMode === s.id
                              ? 'bg-[#1B2430] text-[#00E5FF]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Group 2: Duct Status Filter + Detail Density + Dim Unit */}
                <div className="grid grid-cols-1 gap-2 border-t border-[#243040]/70 pt-2 sm:grid-cols-3">
                  {hasAnyDuctRuns && (
                    <div>
                      <span className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                        {language === 'ar' ? 'حالة الإنجاز' : 'Status Filter'}
                      </span>
                      <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[10.5px]">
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
                            className={`min-h-[32px] flex-1 rounded-md px-1.5 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] ${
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
                    </div>
                  )}

                  {hasAnyDuctRuns && (
                    <div>
                      <span className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                        {t.quantitiesShowBreakdownLabel}
                      </span>
                      <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[10.5px]">
                        <button
                          type="button"
                          data-testid="quantities-detail-on"
                          aria-pressed={showDetailedBreakdown}
                          onClick={() => setShowDetailedBreakdown(true)}
                          className={`min-h-[32px] flex-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] ${
                            showDetailedBreakdown
                              ? 'bg-[#1B2430] text-[#00E5FF]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {t.quantitiesShowBreakdownOn}
                        </button>
                        <button
                          type="button"
                          data-testid="quantities-detail-off"
                          aria-pressed={!showDetailedBreakdown}
                          onClick={() => setShowDetailedBreakdown(false)}
                          className={`min-h-[32px] flex-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] ${
                            !showDetailedBreakdown
                              ? 'bg-[#1B2430] text-[#00E5FF]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {t.quantitiesShowBreakdownOff}
                        </button>
                      </div>
                    </div>
                  )}

                  {onChangeDuctDimUnit && hasAnyDuctRuns && (
                    <div>
                      <span className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                        {t.ductDimUnitLabel}
                      </span>
                      <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[10.5px]">
                        {(['mm', 'cm'] as const).map((u) => (
                          <button
                            key={u}
                            type="button"
                            aria-pressed={ductDimUnit === u}
                            onClick={() => onChangeDuctDimUnit(u)}
                            className={`font-mono-tabular min-h-[32px] flex-1 rounded-md px-2 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] ${
                              ductDimUnit === u
                                ? 'bg-[#1B2430] text-[#F59E0B]'
                                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                            }`}
                          >
                            {u}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Group 3: Export Line Selection & Batch Done/Pending */}
                {rows.length > 0 && (
                  <div
                    data-testid="quantities-export-selection-bar"
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-[#243040]/70 pt-2 text-[10.5px]"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        data-testid="quantities-selected-count"
                        className="font-mono-tabular font-semibold text-[#00E5FF]"
                      >
                        {t.ductExportSelectedCountLabel(selectedExportCount, rows.length)}
                      </span>
                      <span className="text-[#334155]">|</span>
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
              </div>
            )}

            {/* Inline Batch Measurement -> Duct Tool Panel */}
            {isConvertPanelOpen &&
              onConvertMeasurementsToDuct &&
              allEligibleConvertItems.length > 0 && (() => {
                const hasPartialChecked =
                  selectedEligibleConvertItems.length > 0 &&
                  selectedEligibleConvertItems.length < allEligibleConvertItems.length;
                const effScope = hasPartialChecked ? convertScopeChoice : 'ALL_VISIBLE';
                const targetItems =
                  effScope === 'SELECTED'
                    ? selectedEligibleConvertItems
                    : allEligibleConvertItems;
                const fbWidthNum = Number(convertFallbackWidthStr);
                const resolvedFbWidth =
                  Number.isFinite(fbWidthNum) && fbWidthNum > 0 ? Math.round(fbWidthNum) : undefined;
                return (
                  <div
                    data-testid="quantities-convert-duct-panel"
                    className="space-y-2 rounded-xl border border-[#F59E0B]/45 bg-[#131A22] p-2.5 text-[11px] shadow-lg"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-[#F59E0B]">{t.convertBatchHeader(targetItems.length)}</span>
                      <button
                        type="button"
                        aria-label={t.cancel}
                        onClick={() => setIsConvertPanelOpen(false)}
                        className="rounded p-0.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-white"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="text-[10.5px] leading-snug text-[#94A3B8]">
                      {t.convertBatchOuterHint}
                    </p>

                    <div className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
                        <button
                          type="button"
                          data-testid="quantities-convert-mode-outer"
                          aria-pressed={convertLineMode === 'OUTER_EDGE'}
                          onClick={() => setConvertLineMode('OUTER_EDGE')}
                          className={`min-h-[30px] rounded px-2 py-0.5 text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                            convertLineMode === 'OUTER_EDGE'
                              ? 'bg-[#00E5FF] text-[#0B0F14]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {t.ductTracedLineOuterBtn}
                        </button>
                        <button
                          type="button"
                          data-testid="quantities-convert-mode-center"
                          aria-pressed={convertLineMode === 'CENTERLINE'}
                          onClick={() => setConvertLineMode('CENTERLINE')}
                          className={`min-h-[30px] rounded px-2 py-0.5 text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                            convertLineMode === 'CENTERLINE'
                              ? 'bg-[#F59E0B] text-[#0B0F14]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {t.ductTracedLineCenterBtn}
                        </button>
                      </div>

                      {convertLineMode === 'OUTER_EDGE' && (
                        <div className="grid grid-cols-3 gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
                          {(
                            [
                              { id: 'AUTO' as const, label: t.ductSideSourceAutoCad },
                              { id: 'LEFT' as const, label: t.ductSideSourceSideA },
                              { id: 'RIGHT' as const, label: t.ductSideSourceSideB },
                            ] as const
                          ).map((sideOpt) => (
                            <button
                              key={sideOpt.id}
                              type="button"
                              data-testid={`quantities-convert-side-${sideOpt.id.toLowerCase()}`}
                              aria-pressed={convertSideChoice === sideOpt.id}
                              onClick={() => setConvertSideChoice(sideOpt.id)}
                              className={`min-h-[30px] truncate rounded px-1.5 py-0.5 text-[10px] font-semibold transition-colors whitespace-nowrap ${
                                convertSideChoice === sideOpt.id
                                  ? 'bg-[#34D399]/25 text-[#34D399] ring-1 ring-[#34D399]/50'
                                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                              }`}
                            >
                              {sideOpt.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5 rounded-lg border border-[#243040] bg-[#0B0F14] px-2 py-1 text-[10.5px] text-[#94A3B8]">
                          <span className="whitespace-nowrap">{t.convertBatchFallbackWidthLabel}</span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step={50}
                            dir="ltr"
                            data-testid="quantities-convert-fallback-width"
                            value={convertFallbackWidthStr}
                            placeholder="400"
                            onChange={(e) => setConvertFallbackWidthStr(e.target.value)}
                            className="font-mono-tabular w-16 bg-transparent text-end text-xs font-semibold text-[#F1F5F9] placeholder-[#475569] outline-none"
                          />
                        </label>

                        {hasPartialChecked && (
                          <div className="flex items-center gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
                            <button
                              type="button"
                              onClick={() => setConvertScopeChoice('SELECTED')}
                              className={`rounded px-2 py-0.5 font-semibold whitespace-nowrap ${
                                effScope === 'SELECTED'
                                  ? 'bg-[#1B2430] text-[#00E5FF]'
                                  : 'text-[#94A3B8]'
                              }`}
                            >
                              {`${t.convertBatchScopeSelectedBtn} (${selectedEligibleConvertItems.length})`}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConvertScopeChoice('ALL_VISIBLE')}
                              className={`rounded px-2 py-0.5 font-semibold whitespace-nowrap ${
                                effScope === 'ALL_VISIBLE'
                                  ? 'bg-[#1B2430] text-[#00E5FF]'
                                  : 'text-[#94A3B8]'
                              }`}
                            >
                              {`${t.convertBatchScopePageBtn} (${allEligibleConvertItems.length})`}
                            </button>
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        data-testid="quantities-confirm-convert-duct-btn"
                        disabled={targetItems.length === 0}
                        onClick={() => {
                          onConvertMeasurementsToDuct({
                            targetIds: targetItems.map((it) => it.id),
                            pageIndexFilter:
                              scope === 'ALL' && project.pageCount > 1
                                ? undefined
                                : currentPageIndex,
                            lineMode: convertLineMode,
                            sideChoice: convertSideChoice,
                            defaultWidthMm: resolvedFbWidth,
                          });
                          setIsConvertPanelOpen(false);
                        }}
                        className="ms-auto flex min-h-[32px] items-center gap-1.5 rounded-lg bg-[#F59E0B] px-3 py-1 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] disabled:opacity-40 whitespace-nowrap"
                      >
                        <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{t.convertBatchConfirmBtn(targetItems.length)}</span>
                      </button>
                    </div>
                  </div>
                );
              })()}

            {/* Slim Unboxed Category & Selection Strip */}
            {(ductRunCount > 0 || deselectedExportIds.size > 0) && (
              <div
                data-testid="quantities-category-kpi-strip"
                className="font-mono-tabular flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10.5px] text-[#94A3B8]"
              >
                {ductRunCount > 0 ? (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="font-medium text-[#6EE7B7]">
                      {t.quantitiesCatStraight}:{' '}
                      <b dir="ltr">{breakdownSummary.totals.totalStraightLengthMeters.toFixed(2)}</b>{' '}
                      {language === 'ar' ? 'م' : 'm'} ({breakdownSummary.totals.totalStraightCount})
                    </span>
                    <span className="text-[#334155]">·</span>
                    <span className="font-medium text-[#7DD3FC]">
                      {t.quantitiesCatReducer}:{' '}
                      <b dir="ltr">{breakdownSummary.totals.totalReducerCount}</b>
                    </span>
                    <span className="text-[#334155]">·</span>
                    <span className="font-medium text-[#C4B5FD]">
                      {t.quantitiesCatOffset}:{' '}
                      <b dir="ltr">{breakdownSummary.totals.totalOffsetCount}</b>
                    </span>
                    <span className="text-[#334155]">·</span>
                    <span className="font-medium text-[#FCD34D]">
                      {t.quantitiesCatElbow}:{' '}
                      <b dir="ltr">{breakdownSummary.totals.totalElbowCount}</b>
                    </span>
                  </div>
                ) : (
                  <span />
                )}

                {deselectedExportIds.size > 0 && (
                  <span className="text-[#00E5FF]">
                    {t.ductExportSelectedCountLabel(selectedExportCount, rows.length)}
                  </span>
                )}
              </div>
            )}

            {/* Measurement Groups Rollup Strip */}
            {groupRollups.length > 0 && (
              <div
                data-testid="quantities-group-rollups"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#243040]/60 pt-1.5 text-[10.5px] text-[#94A3B8]"
              >
                <span className="font-semibold text-[#38BDF8] whitespace-nowrap">
                  {t.quantitiesGroupRollupsHeading}:
                </span>
                {groupRollups.map((gr) => (
                  <button
                    key={gr.groupId}
                    type="button"
                    onClick={() => setGroupMode((m) => (m === 'GROUP' ? 'NONE' : 'GROUP'))}
                    className="font-mono-tabular flex items-center gap-1 rounded px-1.5 py-0.5 text-start transition-colors hover:bg-[#1B2430]"
                  >
                    <span className="font-sans font-semibold text-[#E6EDF5]">{gr.groupName}</span>
                    <span className="text-[#475569]">·</span>
                    <span dir="ltr">{gr.itemCount}</span>
                    {gr.totalLengthMeters > 0 && (
                      <>
                        <span className="text-[#475569]">·</span>
                        <span dir="ltr" className="text-[#CBD5E1]">
                          {gr.totalLengthMeters.toFixed(2)} {language === 'ar' ? 'م' : 'm'}
                        </span>
                      </>
                    )}
                    {gr.totalGiAreaSqM > 0 && (
                      <>
                        <span className="text-[#475569]">·</span>
                        <span dir="ltr" className="text-[#38BDF8]">
                          {gr.totalGiAreaSqM.toFixed(1)} {language === 'ar' ? 'م²' : 'm²'}
                        </span>
                      </>
                    )}
                    {gr.totalWeightKg > 0 && (
                      <>
                        <span className="text-[#475569]">·</span>
                        <span dir="ltr" className="text-[#F59E0B]">
                          {gr.totalWeightKg.toFixed(1)} kg
                        </span>
                      </>
                    )}
                    {gr.reducerCount > 0 && (
                      <>
                        <span className="text-[#475569]">·</span>
                        <span dir="ltr" className="text-[#7DD3FC]">
                          {gr.reducerCount} {language === 'ar' ? 'نقّاص' : 'Red'}
                        </span>
                      </>
                    )}
                    {gr.offsetCount > 0 && (
                      <>
                        <span className="text-[#475569]">·</span>
                        <span dir="ltr" className="text-[#C4B5FD]">
                          {gr.offsetCount} {language === 'ar' ? 'أوفست' : 'Off'}
                        </span>
                      </>
                    )}
                  </button>
                ))}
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
            <div className="space-y-3 p-6 text-center text-xs leading-relaxed text-[#94A3B8]">
              <p>{t.quantitiesNoMatches}</p>
              {hasActiveSearchOrFilters && (
                <button
                  type="button"
                  onClick={handleResetAllFilters}
                  className="rounded-lg border border-[#243040] bg-[#0B0F14] px-3 py-1.5 text-xs font-semibold text-[#00E5FF] transition-colors hover:border-[#00E5FF]"
                >
                  {t.quantitiesResetFiltersBtn}
                </button>
              )}
            </div>
          ) : viewMode === 'MATRIX' && hasAnyDuctRuns ? (
            <div data-testid="quantities-size-gauge-matrix" className="space-y-4 p-3 text-xs">
              {/* Gauge Summary Rollup Table */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#CBD5E1]">
                  <span>{language === 'ar' ? 'ملخص الصاج حسب الجيج' : 'GI Sheet Summary by Gauge'}</span>
                  <span className="font-mono-tabular text-[#94A3B8]" dir="ltr">
                    {sizeGaugeMatrix.totals.totalGiAreaSqM.toFixed(1)} m² · ~{sizeGaugeMatrix.totals.totalWeightKg.toFixed(1)} kg · {sizeGaugeMatrix.totals.estimatedSheets} sh
                  </span>
                </div>
                <div className="overflow-x-auto rounded-lg border border-[#243040] bg-[#0B0F14]/70">
                  <table className="w-full border-collapse text-[11px]">
                    <thead className="border-b border-[#243040] bg-[#0B0F14] text-[#94A3B8]">
                      <tr>
                        <th className="px-2.5 py-1.5 text-start font-medium">{language === 'ar' ? 'الجيج' : 'Gauge'}</th>
                        <th className="px-2 py-1.5 text-end font-medium">{language === 'ar' ? 'القطع' : 'Pcs'}</th>
                        <th className="px-2 py-1.5 text-end font-medium">{language === 'ar' ? 'الطول' : 'L (m)'}</th>
                        <th className="px-2 py-1.5 text-end font-medium">GI (m²)</th>
                        <th className="px-2 py-1.5 text-end font-medium">{language === 'ar' ? 'الوزن (kg)' : 'Wt (kg)'}</th>
                        <th className="px-2.5 py-1.5 text-end font-medium">{language === 'ar' ? 'الألواح' : 'Sheets'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#243040]/60">
                      {sizeGaugeMatrix.gaugeTotals.map((gt) => (
                        <tr
                          key={gt.gaugeLabel}
                          onClick={() => {
                            setSearchQuery(gt.gaugeLabel);
                            setViewMode('ROWS');
                          }}
                          className="cursor-pointer transition-colors hover:bg-[#1B2430]/75"
                        >
                          <td className="px-2.5 py-1.5 font-mono-tabular font-semibold text-[#F59E0B]" dir="ltr">
                            {gt.gaugeLabel}
                          </td>
                          <td className="px-2 py-1.5 text-end font-mono-tabular text-[#CBD5E1]" dir="ltr">
                            {gt.pieceCount}
                          </td>
                          <td className="px-2 py-1.5 text-end font-mono-tabular text-[#F1F5F9]" dir="ltr">
                            {gt.totalLengthMeters.toFixed(2)}
                          </td>
                          <td className="px-2 py-1.5 text-end font-mono-tabular font-semibold text-[#38BDF8]" dir="ltr">
                            {gt.totalGiAreaSqM.toFixed(1)}
                          </td>
                          <td className="px-2 py-1.5 text-end font-mono-tabular font-semibold text-[#34D399]" dir="ltr">
                            {gt.totalWeightKg.toFixed(1)}
                          </td>
                          <td className="px-2.5 py-1.5 text-end font-mono-tabular text-[#CBD5E1]" dir="ltr">
                            {gt.estimatedSheets}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Consolidated Size Table */}
              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-[#CBD5E1]">
                  <span>
                    {language === 'ar'
                      ? 'تجميع المقاسات المتشابهة (اضغط على المقاس لتصفيته)'
                      : 'Consolidated Sizes (click a size to filter runs)'}
                  </span>
                  <span className="font-mono-tabular text-[#94A3B8]">
                    {sizeGaugeMatrix.sizeRows.length}
                  </span>
                </div>
                <div className="overflow-x-auto rounded-lg border border-[#243040] bg-[#0B0F14]/70">
                  <table className="w-full border-collapse text-[10.5px] sm:text-[11px]">
                    <thead className="border-b border-[#243040] bg-[#0B0F14] text-[#94A3B8]">
                      <tr>
                        <th className="px-1.5 py-1.5 text-start font-medium whitespace-nowrap sm:px-2">{t.quantitiesSystemLabel}</th>
                        <th className="px-1.5 py-1.5 text-start font-medium whitespace-nowrap sm:px-2">{language === 'ar' ? 'المقاس' : 'Size'}</th>
                        <th className="px-1.5 py-1.5 text-end font-medium whitespace-nowrap sm:px-2">{language === 'ar' ? 'الجيج' : 'Gauge'}</th>
                        <th className="px-1.5 py-1.5 text-end font-medium whitespace-nowrap sm:px-2">{language === 'ar' ? 'العدد' : 'Qty'}</th>
                        <th className="px-1.5 py-1.5 text-end font-medium whitespace-nowrap sm:px-2">L (m)</th>
                        <th className="px-1.5 py-1.5 text-end font-medium whitespace-nowrap sm:px-2">GI (m²)</th>
                        <th className="px-1.5 py-1.5 text-end font-medium whitespace-nowrap sm:px-2">{language === 'ar' ? 'وزن' : 'Wt'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#243040]/60">
                      {sizeGaugeMatrix.sizeRows.map((sr) => (
                        <tr
                          key={sr.key}
                          data-testid={`quantities-matrix-row-${sr.sizeText}`}
                          onClick={() => {
                            setSearchQuery(sr.sizeText.replace(/^Ø/, '').split(' → ')[0]);
                            setViewMode('ROWS');
                          }}
                          className="cursor-pointer transition-colors hover:bg-[#1B2430]/75"
                        >
                          <td className="max-w-[74px] truncate px-1.5 py-1.5 font-medium text-[#CBD5E1] whitespace-nowrap sm:max-w-none sm:px-2">
                            {sr.systemLabel}
                          </td>
                          <td className="px-1.5 py-1.5 font-mono-tabular font-semibold text-[#F1F5F9] whitespace-nowrap sm:px-2" dir="ltr">
                            {sr.sizeText}
                          </td>
                          <td className="px-1.5 py-1.5 text-end font-mono-tabular text-[#F59E0B] whitespace-nowrap sm:px-2" dir="ltr">
                            {sr.gaugeLabel}
                          </td>
                          <td className="px-1.5 py-1.5 text-end font-mono-tabular text-[#94A3B8] whitespace-nowrap sm:px-2" dir="ltr">
                            {sr.pieceCount}
                          </td>
                          <td className="px-1.5 py-1.5 text-end font-mono-tabular font-semibold text-[#F1F5F9] whitespace-nowrap sm:px-2" dir="ltr">
                            {sr.totalLengthMeters.toFixed(2)}
                          </td>
                          <td className="px-1.5 py-1.5 text-end font-mono-tabular font-semibold text-[#38BDF8] whitespace-nowrap sm:px-2" dir="ltr">
                            {sr.totalGiAreaSqM.toFixed(1)}
                          </td>
                          <td className="px-1.5 py-1.5 text-end font-mono-tabular text-[#34D399] whitespace-nowrap sm:px-2" dir="ltr">
                            {sr.totalWeightKg.toFixed(1)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <>
              {/* Mobile Card List (Click card/line to jump straight to drawing; Pencil toggles clean editor) */}
              <div className="divide-y divide-[#243040]/70 sm:hidden">
                {groupedSections.map((group) => {
                  const isGrpCollapsed = groupMode !== 'NONE' && Boolean(collapsedGroups[group.key]);
                  return (
                  <React.Fragment key={`m-grp-${group.key}`}>
                    {groupMode !== 'NONE' && group.label && (
                      <button
                        type="button"
                        aria-expanded={!isGrpCollapsed}
                        data-testid={`quantities-mobile-group-header-${group.key}`}
                        onClick={() => toggleGroupCollapsed(group.key)}
                        className="flex w-full items-center justify-between gap-2 bg-[#0B0F14]/90 px-4 py-2 text-start text-[11px] transition-colors hover:bg-[#1B2430]/75"
                      >
                        <div className="flex min-w-0 items-center gap-1.5">
                          {isGrpCollapsed ? (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
                          ) : (
                            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                          )}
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
                      </button>
                    )}
                    {!isGrpCollapsed && group.rows.map((row) => {
                      const { item, primary, secondary, ductDetails } = row;
                      const isSelected = item.id === selectedId;
                      const isExpanded = Boolean(expandedDuctIds[item.id]);
                      const isEditingStandard = editingItemId === item.id;
                      const isCheckedForExport = !deselectedExportIds.has(item.id);
                      const isDuctDone = item.ductMeta?.exportStatus === 'EXPORTED';
                      const segCount = Math.max(0, item.points.length - 1);
                      const displayTitle = getDisplayTitle(row);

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
                            className="cursor-pointer space-y-2 px-3.5 py-3"
                          >
                            {/* Top Row: Checkbox + Type + Status + Primary Value */}
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                <input
                                  type="checkbox"
                                  data-testid={`quantities-select-mobile-${item.id}`}
                                  checked={isCheckedForExport}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={() => toggleRowExportChecked(item.id)}
                                  aria-label={displayTitle}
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
                                {row.clearanceStatus &&
                                  row.clearanceStatus.status !== 'UNRATED' &&
                                  (() => {
                                    const st = getClearanceStatusStyle(row.clearanceStatus!.status);
                                    const label =
                                      row.clearanceStatus!.status === 'PASS'
                                        ? t.clearancePassLabel
                                        : row.clearanceStatus!.status === 'WARN'
                                          ? t.clearanceWarnLabel
                                          : row.clearanceStatus!.isVerticalClash
                                            ? t.clearanceZClashLabel
                                            : t.clearanceClashLabel;
                                    const deltaTxt =
                                      row.clearanceStatus!.status === 'CLASH' &&
                                      row.clearanceStatus!.deficitMm !== undefined
                                        ? `-${Math.round(row.clearanceStatus!.deficitMm)}mm`
                                        : row.clearanceStatus!.marginMm !== undefined
                                          ? `+${Math.round(row.clearanceStatus!.marginMm)}mm`
                                          : null;
                                    return (
                                      <span
                                        data-testid={`quantity-clearance-badge-mobile-${item.id}`}
                                        className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap ${st.bg} ${st.border} ${st.text}`}
                                      >
                                        {row.clearanceStatus!.status === 'PASS' && (
                                          <CheckCircle2 className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        )}
                                        {row.clearanceStatus!.status === 'WARN' && (
                                          <AlertTriangle className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        )}
                                        {row.clearanceStatus!.status === 'CLASH' && (
                                          <XCircle className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                        )}
                                        <span>{label}</span>
                                        {deltaTxt && (
                                          <span dir="ltr" className="font-mono-tabular">
                                            {deltaTxt}
                                          </span>
                                        )}
                                      </span>
                                    );
                                  })()}
                                {scope === 'ALL' && project.pageCount > 1 && (
                                  <span className="font-mono-tabular shrink-0 text-[10px] text-[#64748B]">
                                    P{item.pageIndex + 1}
                                  </span>
                                )}
                              </div>

                              {item.type !== 'NOTE' && (
                                <div className="font-mono-tabular shrink-0 text-end leading-tight" dir="ltr">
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
                                      {ductDetails.estimatedSheets > 0
                                        ? ` · ${ductDetails.estimatedSheets} sh`
                                        : ''}
                                    </span>
                                  )}
                                  {ductDetails && ductDetails.totalInsulationSqM > 0 && (
                                    <span className="ms-1 text-[10px] font-semibold text-[#2DD4BF] whitespace-nowrap">
                                      · Ins {ductDetails.totalInsulationSqM.toFixed(1)}m²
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
                            </div>

                            {/* Line Title + Action Buttons (Title click jumps straight to drawing!) */}
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <span
                                  dir="auto"
                                  className="block truncate text-sm font-semibold text-[#F1F5F9]"
                                >
                                  {displayTitle}
                                </span>
                                {(item.groupMeta || (item.cadLayerName && !ductDetails)) && (
                                  <span className="block truncate text-[10.5px] text-[#64748B]">
                                    {[
                                      item.groupMeta?.groupName,
                                      !ductDetails ? item.cadLayerName : undefined,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </span>
                                )}
                                {item.clearanceMeta && (
                                  <div
                                    className="mt-1 space-y-1 text-[10.5px]"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <div className="flex flex-wrap items-center gap-1.5 text-[#94A3B8]">
                                      <span>
                                        {t.clearanceRuleShortNames[item.clearanceMeta.rulePreset ?? 'WALL_DUCT']}
                                      </span>
                                      <span className="font-mono-tabular text-[#00E5FF]" dir="ltr">
                                        {resolveEffectiveMinClearanceMm(item.clearanceMeta, minClearanceMm)}mm
                                      </span>
                                      {item.clearanceMeta.verticalGapMm !== undefined && (
                                        <span
                                          dir="ltr"
                                          className={`font-mono-tabular font-semibold ${
                                            item.clearanceMeta.isVerticalClash
                                              ? 'text-[#FB7185]'
                                              : 'text-[#38BDF8]'
                                          }`}
                                        >
                                          · Z {item.clearanceMeta.verticalGapMm >= 0 ? `+${item.clearanceMeta.verticalGapMm}` : item.clearanceMeta.verticalGapMm}mm
                                        </span>
                                      )}
                                    </div>
                                    {onUpdateMeasurementFields ? (
                                      <input
                                        type="text"
                                        dir="auto"
                                        data-testid={`quantity-clearance-fixnote-mobile-${item.id}`}
                                        value={item.clearanceMeta.fixNote ?? ''}
                                        placeholder={t.clearanceFixNotePlaceholder}
                                        onChange={(e) => {
                                          onUpdateMeasurementFields(item.id, {
                                            clearanceMeta: {
                                              ...item.clearanceMeta!,
                                              fixNote: e.target.value || undefined,
                                            },
                                          });
                                        }}
                                        className="min-h-[34px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF]"
                                      />
                                    ) : (
                                      item.clearanceMeta.fixNote && (
                                        <div className="text-[#CBD5E1]">{item.clearanceMeta.fixNote}</div>
                                      )
                                    )}
                                  </div>
                                )}
                              </div>

                              <div
                                className="flex shrink-0 items-center gap-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  title={t.quantitiesLocateBtn}
                                  aria-label={t.quantitiesLocateBtn}
                                  onClick={() => onSelectMeasurement(item)}
                                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#243040] bg-[#0B0F14] text-[#00E5FF]"
                                >
                                  <Crosshair className="h-4 w-4" aria-hidden="true" />
                                </button>

                                {item.ductMeta && ductDetails ? (
                                  <button
                                    type="button"
                                    data-testid={`quantity-expand-mobile-${item.id}`}
                                    aria-expanded={isExpanded}
                                    aria-label={t.quantitiesEditItemBtn}
                                    onClick={() => toggleDuctExpanded(item.id)}
                                    className={`flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                                      isExpanded
                                        ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                                        : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1]'
                                    }`}
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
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
                                ) : (
                                  <button
                                    type="button"
                                    data-testid={`quantity-edit-mobile-${item.id}`}
                                    aria-expanded={isEditingStandard}
                                    aria-label={t.quantitiesEditItemBtn}
                                    onClick={() =>
                                      setEditingItemId(isEditingStandard ? null : item.id)
                                    }
                                    className={`flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border transition-colors ${
                                      isEditingStandard
                                        ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                                        : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1]'
                                    }`}
                                  >
                                    <Pencil className="h-4 w-4" aria-hidden="true" />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => onDeleteMeasurement(item.id)}
                                  aria-label={t.deleteMeasurement}
                                  className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#64748B] transition-colors hover:bg-[#FB7185]/10 hover:text-[#FB7185]"
                                >
                                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                                </button>
                              </div>
                            </div>

                            {ductDetails && breakdownSummary.byRunId[item.id] && (
                              <DuctRunCategoryBreakdown
                                breakdown={breakdownSummary.byRunId[item.id]}
                                language={language}
                                compact={!showDetailedBreakdown}
                                onJumpToSegment={(segIdx) =>
                                  jumpToDuctChildAndPlan(item, { segIdx })
                                }
                                onJumpToPoint={(vertexIndex) =>
                                  jumpToDuctChildAndPlan(item, { vertexIndex })
                                }
                              />
                            )}
                          </div>

                          {item.ductMeta && ductDetails && isExpanded && renderExpandedMainLinePanel(row)}
                          {(!item.ductMeta || !ductDetails) && isEditingStandard && renderStandardInlineEditor(item)}
                        </div>
                      );
                    })}
                  </React.Fragment>
                  );
                })}
              </div>

              {/* Desktop / Tablet Structured Table */}
              <table className="hidden w-full table-fixed border-collapse text-xs sm:table">
                <colgroup>
                  <col className="w-[34px]" />
                  <col className="w-[82px]" />
                  <col />
                  {isWideView && <col className="w-[310px]" />}
                  <col className="w-[116px]" />
                  <col className="w-[92px]" />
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
                    <th className="w-[92px] px-1.5 py-2" />
                  </tr>
                </thead>
                <tbody
                  className="divide-y divide-[#243040]/70"
                  onMouseLeave={() => onHoverMeasurement?.(null)}
                >
                  {groupedSections.map((group) => {
                    const isGrpCollapsed = groupMode !== 'NONE' && Boolean(collapsedGroups[group.key]);
                    return (
                    <React.Fragment key={`grp-${group.key}`}>
                      {groupMode !== 'NONE' && group.label && (
                        <tr
                          data-testid={`quantities-group-header-${group.key}`}
                          onClick={() => toggleGroupCollapsed(group.key)}
                          className="cursor-pointer border-y border-[#243040] bg-[#0B0F14]/90 transition-colors hover:bg-[#1B2430]/75"
                        >
                          <td colSpan={isWideView ? 6 : 5} className="px-3 py-1.5">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <div className="flex min-w-0 items-center gap-1.5">
                                {isGrpCollapsed ? (
                                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#94A3B8]" aria-hidden="true" />
                                ) : (
                                  <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                                )}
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
                      {!isGrpCollapsed && group.rows.map((row) => {
                        const { item, primary, secondary, ductDetails } = row;
                        const isSelected = item.id === selectedId;
                        const isHovered = item.id === hoveredMeasurementId;
                        const isExpanded = Boolean(expandedDuctIds[item.id]);
                        const isEditingStandard = editingItemId === item.id;
                        const isCheckedForExport = !deselectedExportIds.has(item.id);
                        const isDuctDone = item.ductMeta?.exportStatus === 'EXPORTED';
                        const segCount = Math.max(0, item.points.length - 1);
                        const runBd = breakdownSummary.byRunId[item.id];
                        const displayTitle = getDisplayTitle(row);

                        return (
                          <React.Fragment key={item.id}>
                            <tr
                              data-testid={`quantity-row-${item.id}`}
                              onClick={() => onSelectMeasurement(item)}
                              onMouseEnter={() => onHoverMeasurement?.(item.id)}
                              className={`group cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#1B2430] ring-1 ring-inset ring-[#00E5FF]/60'
                                  : isHovered
                                    ? 'bg-[#00E5FF]/10 ring-1 ring-inset ring-[#00E5FF]/35'
                                    : 'hover:bg-[#1B2430]/60'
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
                                  aria-label={displayTitle}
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
                                {row.clearanceStatus &&
                                  row.clearanceStatus.status !== 'UNRATED' &&
                                  (() => {
                                    const st = getClearanceStatusStyle(row.clearanceStatus!.status);
                                    const label =
                                      row.clearanceStatus!.status === 'PASS'
                                        ? t.clearancePassLabel
                                        : row.clearanceStatus!.status === 'WARN'
                                          ? t.clearanceWarnLabel
                                          : row.clearanceStatus!.isVerticalClash
                                            ? t.clearanceZClashLabel
                                            : t.clearanceClashLabel;
                                    const deltaTxt =
                                      row.clearanceStatus!.status === 'CLASH' &&
                                      row.clearanceStatus!.deficitMm !== undefined
                                        ? `-${Math.round(row.clearanceStatus!.deficitMm)}mm`
                                        : row.clearanceStatus!.marginMm !== undefined
                                          ? `+${Math.round(row.clearanceStatus!.marginMm)}mm`
                                          : null;
                                    return (
                                      <div className="mt-1">
                                        <span
                                          data-testid={`quantity-clearance-badge-${item.id}`}
                                          className={`inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[9.5px] font-bold whitespace-nowrap ${st.bg} ${st.border} ${st.text}`}
                                        >
                                          {row.clearanceStatus!.status === 'PASS' && (
                                            <CheckCircle2 className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                          )}
                                          {row.clearanceStatus!.status === 'WARN' && (
                                            <AlertTriangle className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                          )}
                                          {row.clearanceStatus!.status === 'CLASH' && (
                                            <XCircle className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                          )}
                                          <span>{label}</span>
                                          {deltaTxt && (
                                            <span dir="ltr" className="font-mono-tabular">
                                              {deltaTxt}
                                            </span>
                                          )}
                                        </span>
                                      </div>
                                    );
                                  })()}
                                {scope === 'ALL' && project.pageCount > 1 && (
                                  <div className="font-mono-tabular text-[10px] text-[#64748B]">
                                    P{item.pageIndex + 1}
                                  </div>
                                )}
                              </td>

                              {/* Clickable Label & Expand Summary (No stopPropagation on label!) */}
                              <td className="px-2 py-2.5 align-top">
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      dir="auto"
                                      className="truncate font-semibold text-[#F1F5F9] transition-colors group-hover:text-[#00E5FF]"
                                    >
                                      {displayTitle}
                                    </span>
                                  </div>
                                  {(item.groupMeta || (item.cadLayerName && !ductDetails)) && (
                                    <div className="truncate text-[10px] text-[#64748B]">
                                      {[
                                        item.groupMeta?.groupName,
                                        !ductDetails ? item.cadLayerName : undefined,
                                      ]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </div>
                                  )}
                                  {item.clearanceMeta && (
                                    <div
                                      className="mt-1 space-y-1 text-[10px]"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="flex flex-wrap items-center gap-1.5 text-[#94A3B8]">
                                        <span>
                                          {t.clearanceRuleShortNames[item.clearanceMeta.rulePreset ?? 'WALL_DUCT']}
                                        </span>
                                        <span className="font-mono-tabular text-[#00E5FF]" dir="ltr">
                                          {resolveEffectiveMinClearanceMm(item.clearanceMeta, minClearanceMm)}mm
                                        </span>
                                        {item.clearanceMeta.verticalGapMm !== undefined && (
                                          <span
                                            dir="ltr"
                                            className={`font-mono-tabular font-semibold ${
                                              item.clearanceMeta.isVerticalClash
                                                ? 'text-[#FB7185]'
                                                : 'text-[#38BDF8]'
                                            }`}
                                          >
                                            · Z {item.clearanceMeta.verticalGapMm >= 0 ? `+${item.clearanceMeta.verticalGapMm}` : item.clearanceMeta.verticalGapMm}mm
                                          </span>
                                        )}
                                      </div>
                                      {onUpdateMeasurementFields ? (
                                        <input
                                          type="text"
                                          dir="auto"
                                          data-testid={`quantity-clearance-fixnote-${item.id}`}
                                          value={item.clearanceMeta.fixNote ?? ''}
                                          placeholder={t.clearanceFixNotePlaceholder}
                                          onChange={(e) => {
                                            onUpdateMeasurementFields(item.id, {
                                              clearanceMeta: {
                                                ...item.clearanceMeta!,
                                                fixNote: e.target.value || undefined,
                                              },
                                            });
                                          }}
                                          className="min-h-[26px] w-full max-w-[260px] rounded border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-[10.5px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF]"
                                        />
                                      ) : (
                                        item.clearanceMeta.fixNote && (
                                          <div className="text-[#CBD5E1]">{item.clearanceMeta.fixNote}</div>
                                        )
                                      )}
                                    </div>
                                  )}
                                  {item.ductMeta && ductDetails && !isWideView && (
                                    <div
                                      className="pt-0.5"
                                      onClick={(e) => e.stopPropagation()}
                                    >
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
                                </div>
                              </td>

                              {isWideView && (
                                <td className="px-2 py-2 align-top">
                                  {ductDetails && runBd ? (
                                    <div className="space-y-1">
                                      <DuctRunCategoryBreakdown
                                        breakdown={runBd}
                                        language={language}
                                        compact={!showDetailedBreakdown}
                                        onJumpToSegment={(segIdx) =>
                                          jumpToDuctChildAndPlan(item, { segIdx })
                                        }
                                        onJumpToPoint={(vertexIndex) =>
                                          jumpToDuctChildAndPlan(item, { vertexIndex })
                                        }
                                      />
                                      {item.ductMeta && (
                                        <button
                                          type="button"
                                          data-testid={`quantity-expand-${item.id}`}
                                          aria-expanded={isExpanded}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleDuctExpanded(item.id);
                                          }}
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
                                      )}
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
                                className={`font-mono-tabular px-2 py-2.5 text-end align-top ${
                                  item.type === 'NOTE' ? '' : ''
                                }`}
                              >
                                <div
                                  className={`font-semibold text-[#F1F5F9] ${
                                    item.type === 'NOTE'
                                      ? 'truncate text-[11px] text-[#94A3B8]'
                                      : 'whitespace-nowrap'
                                  }`}
                                >
                                  {item.type === 'NOTE' ? '—' : primary}
                                </div>
                                {ductDetails?.ductAreaText && (
                                  <div className="whitespace-nowrap text-[10.5px] font-semibold text-[#38BDF8]">
                                    {ductDetails.ductAreaText}
                                  </div>
                                )}
                                {ductDetails && ductDetails.totalWeightKg > 0 && (
                                  <div className="whitespace-nowrap text-[10px] font-semibold text-[#F59E0B]">
                                    ~{ductDetails.totalWeightKg.toFixed(1)} kg
                                    {ductDetails.estimatedSheets > 0
                                      ? ` · ${ductDetails.estimatedSheets} sh`
                                      : ''}
                                  </div>
                                )}
                                {ductDetails && ductDetails.totalInsulationSqM > 0 && (
                                  <div className="whitespace-nowrap text-[10px] font-semibold text-[#2DD4BF]">
                                    {t.ductInsulLabel}: {ductDetails.totalInsulationSqM.toFixed(1)}{' '}
                                    {language === 'ar' ? 'م²' : 'm²'}
                                  </div>
                                )}
                                {ductDetails?.frictionPaPerM !== undefined && (
                                  <div className="whitespace-nowrap text-[9.5px] text-[#94A3B8]">
                                    {ductDetails.frictionPaPerM.toFixed(2)} Pa/m
                                    {ductDetails.aspectRatioWarning ? ` · ⚠ ${t.ductAspectAlertLabel}` : ''}
                                  </div>
                                )}
                                {secondary !== '—' && (
                                  <div className="whitespace-normal break-words text-[10px] text-[#94A3B8]">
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
                                  <button
                                    type="button"
                                    data-testid={`quantity-locate-${item.id}`}
                                    title={t.quantitiesLocateBtn}
                                    aria-label={t.quantitiesLocateBtn}
                                    onClick={() => onSelectMeasurement(item)}
                                    className="flex min-h-[28px] min-w-[26px] items-center justify-center rounded p-1 text-[#64748B] transition-colors hover:bg-[#0B0F14] hover:text-[#00E5FF]"
                                  >
                                    <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>

                                  <button
                                    type="button"
                                    data-testid={
                                      item.ductMeta && ductDetails
                                        ? `quantity-edit-${item.id}`
                                        : `quantity-style-${item.id}`
                                    }
                                    title={t.quantitiesEditItemBtn}
                                    aria-label={t.quantitiesEditItemBtn}
                                    aria-expanded={
                                      item.ductMeta && ductDetails ? isExpanded : isEditingStandard
                                    }
                                    onClick={() => {
                                      if (item.ductMeta && ductDetails) toggleDuctExpanded(item.id);
                                      else
                                        setEditingItemId(isEditingStandard ? null : item.id);
                                    }}
                                    className={`flex min-h-[28px] min-w-[26px] items-center justify-center rounded p-1 transition-colors ${
                                      (item.ductMeta && ductDetails ? isExpanded : isEditingStandard)
                                        ? 'bg-[#00E5FF]/15 text-[#00E5FF]'
                                        : 'text-[#64748B] hover:bg-[#0B0F14] hover:text-[#00E5FF]'
                                    }`}
                                  >
                                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>

                                  <button
                                    type="button"
                                    onClick={() => onDeleteMeasurement(item.id)}
                                    aria-label={t.deleteMeasurement}
                                    className="flex min-h-[28px] min-w-[26px] items-center justify-center rounded p-1 text-[#64748B] transition-colors hover:bg-[#FB7185]/10 hover:text-[#FB7185]"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </button>
                                </div>
                              </td>
                            </tr>

                            {ductDetails && !isWideView && (
                              <tr
                                onClick={() => onSelectMeasurement(item)}
                                onMouseEnter={() => onHoverMeasurement?.(item.id)}
                                className={`cursor-pointer ${
                                  isSelected ? 'bg-[#1B2430]/75' : 'bg-[#0E141B]/45'
                                }`}
                              >
                                <td colSpan={5} className="px-3 pb-2.5 pt-0">
                                  {runBd ? (
                                    <DuctRunCategoryBreakdown
                                      breakdown={runBd}
                                      language={language}
                                      compact={!showDetailedBreakdown}
                                      onJumpToSegment={(segIdx) =>
                                        jumpToDuctChildAndPlan(item, { segIdx })
                                      }
                                      onJumpToPoint={(vertexIndex) =>
                                        jumpToDuctChildAndPlan(item, { vertexIndex })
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

                            {item.ductMeta && ductDetails && isExpanded && (
                              <tr>
                                <td colSpan={isWideView ? 6 : 5} className="p-0">
                                  {renderExpandedMainLinePanel(row)}
                                </td>
                              </tr>
                            )}

                            {(!item.ductMeta || !ductDetails) && isEditingStandard && (
                              <tr>
                                <td colSpan={isWideView ? 6 : 5} className="p-0">
                                  {renderStandardInlineEditor(item)}
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </React.Fragment>
                    );
                  })}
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

        {/* Totals & Export Footer */}
        <div className="space-y-2 border-t border-[#243040] bg-[#0B0F14] px-3 py-2.5 pb-safe sm:space-y-2.5 sm:p-3.5">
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

          {(ductRunCount > 0 || calcTakeoffRollup.count > 0) && (
            <div className="grid grid-cols-3 gap-2 border-t border-[#243040] pt-2 text-xs sm:gap-3">
              <div>
                <span className="block truncate text-[10.5px] text-[#94A3B8] sm:text-[11px]">
                  {t.quantitiesTotalGiArea}
                </span>
                <span
                  dir="ltr"
                  data-testid="quantities-footer-gi-area"
                  className="font-mono-tabular text-sm font-semibold text-[#38BDF8]"
                >
                  {(totalDuctGiAreaSqM + calcTakeoffRollup.areaSqM).toFixed(1)}{' '}
                  <span className="text-[11px] font-normal text-[#94A3B8]">
                    {language === 'ar' ? 'م²' : 'm²'}
                  </span>
                </span>
                {totalDuctInsulationSqM > 0 && (
                  <span className="block font-mono-tabular text-[10px] text-[#2DD4BF]" dir="ltr">
                    {t.ductInsulLabel}: {totalDuctInsulationSqM.toFixed(1)}{' '}
                    {language === 'ar' ? 'م²' : 'm²'}
                  </span>
                )}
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
                  ~{(totalDuctWeightKg + calcTakeoffRollup.weightKg).toFixed(1)}{' '}
                  <span className="text-[11px] font-normal text-[#94A3B8]">kg</span>
                </span>
                {totalDuctSheets + calcTakeoffRollup.sheets > 0 && (
                  <span className="block font-mono-tabular text-[10px] text-[#94A3B8]" dir="ltr">
                    {Number((totalDuctSheets + calcTakeoffRollup.sheets).toFixed(1))} {t.ductSheetsShort}
                  </span>
                )}
              </div>
              <div>
                <span className="block truncate text-[10.5px] text-[#94A3B8] sm:text-[11px]">
                  {t.quantitiesTotalFittings}
                </span>
                <span
                  data-testid="quantities-footer-fittings"
                  className="font-mono-tabular text-xs font-semibold text-[#F59E0B]"
                >
                  {totalDuctFittingsCount + calcTakeoffRollup.count}{' '}
                  <span className="text-[10px] font-normal text-[#94A3B8]">
                    ({totalDuctElbowsCount} {language === 'ar' ? 'كوع' : 'elbow'} ·{' '}
                    {totalDuctOffsetsCount} {language === 'ar' ? 'أوفست' : 'offset'}
                    {calcTakeoffRollup.count > 0 ? ` · +${calcTakeoffRollup.count} ${t.ductCalcTakeoffSourceTag}` : ''})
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

export const QuantitiesDrawer = React.memo(QuantitiesDrawerComponent);
