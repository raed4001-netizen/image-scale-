import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardCopy,
  Clock,
  Crosshair,
  Download,
  Eye,
  FileCode2,
  Focus,
  FolderKanban,
  GitBranch,
  Hammer,
  Layers,
  ListPlus,
  Loader2,
  MapPin,
  Maximize2,
  Minimize2,
  Minus,
  PackageCheck,
  Pencil,
  Plus,
  RotateCcw,
  Ruler,
  Scan,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  TableProperties,
  Trash2,
  Wand2,
  Wind,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import {
  AppLanguage,
  CadAutoScaleInfo,
  CadCurvePrimitive,
  CadGpuBlockInstances,
  CadLayerInfo,
  CadTextAnnotation,
  DetectedDuctFitting,
  DuctFittingGroupRow,
  DuctGaugeGuidelineConfig,
  DuctLayerSizeGroupRow,
  DuctRunMetadata,
  DuctWallMode,
  HvacSystemCategory,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  Project,
  ProjectLayerRolesMap,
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
import {
  computeDuctProcurementOrder,
  CustomOrderAccessoryItem,
  extractDrawnDuctRuns,
  formatSupplierOrderText,
} from '../utils/hvacProcurementOrder';
import { mergeTakeoffItemsBySpec } from '../utils/projectTakeoffStorage';
import {
  buildDuctOptionGroups,
  DuctExportStatus,
  DuctExportStatusFilter,
  DuctOptionGroupSummary,
  filterRunsByExportStatus,
  generateSmartOptionGroupAssignments,
  SmartOptionGroupStrategy,
  summarizeExportProgress,
} from '../utils/ductOrderGroups';
import { updateDuctMeasurementMainLine } from '../utils/quantitiesDuctSummary';
import { canUseWebShare, shareOrDownloadFile, triggerBlobDownload } from '../utils/exportEngine';
import { buildQuantitiesOfflineHtml } from '../utils/offlineHtmlExport';
import {
  computeGiWeightKg,
  computeSheetAreaSqM,
  DEFAULT_SHEET_LENGTH_M,
  DEFAULT_SHEET_WIDTH_M,
  DEFAULT_SMACNA_GUIDELINE,
  normalizeGuidelineConfig,
} from '../utils/smacnaGaugeGuideline';
import { DuctFabricationTab } from './DuctFabricationTab';
import { DuctGaugeGuidelinePanel } from './DuctGaugeGuidelinePanel';
import {
  DuctMainLineExpandedEditor,
  DuctMeasurementUpdatePayload,
} from './DuctMainLineExpandedEditor';
import { getNextTabId, GuidelineSubTabId } from '../utils/settingsTabsConfig';
import {
  countFittingsByNavCategory,
  DuctFittingNavCategory,
  extractDrawnRunFittingNavItems,
  filterFittingOrderRows,
  stepCycleIndex,
} from '../utils/ductFittingsNavEngine';

export type DuctDrawerTab = 'LAYERS' | 'SIZES' | 'FITTINGS' | 'ORDER' | 'CUT_LIST' | 'GUIDELINE';

const DUCT_DRAWER_TAB_ORDER: readonly DuctDrawerTab[] = [
  'LAYERS',
  'SIZES',
  'FITTINGS',
  'ORDER',
  'GUIDELINE',
  'CUT_LIST',
];

interface DuctOrderDrawerProps {
  isOpen: boolean;
  language: AppLanguage;
  projectTitle: string;
  layers: CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  blockInstances?: CadGpuBlockInstances;
  textAnnotations?: CadTextAnnotation[];
  hiddenLayerIndices?: ReadonlySet<number>;
  shapeCountByLayer?: ReadonlyMap<number, number>;
  drawnDuctMeasurements?: MeasurementItem[];
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  cadAutoScale?: CadAutoScaleInfo | null;
  displayUnit: MeasurementUnit;
  ductDimUnit?: 'mm' | 'cm';
  isolatedLayerIndex: number | null;
  systemFilter: HvacSystemCategory | 'ALL';
  onChangeSystemFilter: (sys: HvacSystemCategory | 'ALL') => void;
  isSystemIsolated: boolean;
  onIsolateSystem: (sys: HvacSystemCategory) => void;
  onClearSystemIsolation: () => void;
  activeFittingGroupKey: string | null;
  onToggleFittingGroupHighlight: (group: DuctFittingGroupRow | null) => void;
  focusedFittingItemId?: string | null;
  onFocusFittingOnCanvas?: (
    payload: { group: DuctFittingGroupRow; item: DetectedDuctFitting } | null
  ) => void;
  onFocusDrawnFittingOnCanvas?: (
    item: MeasurementItem,
    point: NormalizedPoint,
    vertexIndex?: number,
    segmentIndex?: number
  ) => void;
  isSymbolMatchMode: boolean;
  onToggleSymbolMatchMode: () => void;
  symbolMatchResult: SymbolMatchResult | null;
  onClearSymbolMatch: () => void;
  onApplyCadAutoScale?: () => void;
  onIsolateLayer?: (layerIndex: number) => void;
  onHoverLayer?: (layerIndex: number | null) => void;
  onSelectMeasurement?: (item: MeasurementItem) => void;
  onCaptureGiantRuns: (layerIndices: number[], wallMode: DuctWallMode) => void;
  onAiSnapDucts?: () => void;
  isAiDuctScanning?: boolean;
  aiDuctError?: string | null;
  aiDuctSummary?: string | null;
  aiRecognizedFittings?: DetectedDuctFitting[];
  onAiScanFittings?: () => void;
  isAiScanningFittings?: boolean;
  isBoxScanMode?: boolean;
  onToggleBoxScanMode?: () => void;
  isZoneNetworkMode?: boolean;
  onToggleZoneNetworkMode?: () => void;
  onFastScanLayerRuns?: (
    layerIndices: number[],
    wallMode: DuctWallMode,
    wastePercent: number,
    stickLengthMeters: number
  ) => void;
  latestScanLayerSizeGroups?: DuctLayerSizeGroupRow[];
  latestScanSummaryText?: string | null;
  onOpenQuantitiesForRun?: (item: MeasurementItem) => void;
  onUpdateDuctMeasurement?: (id: string, payload: DuctMeasurementUpdatePayload) => void;
  onAutoFillDuctSegmentFromCad?: (item: MeasurementItem, segmentIndex: number) => void;
  onStartPickLeaderForSegment?: (item: MeasurementItem, segmentIndex: number) => void;
  onOpenEditDuctSpecs?: (item: MeasurementItem) => void;
  onBatchUpdateDuctMeta?: (
    updates: Array<{ id: string; patch: Partial<DuctRunMetadata> }>,
    pushUndo?: boolean
  ) => void;
  onDeleteMeasurement?: (id: string) => void;
  currentPageIndex?: number;
  project?: Project;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  onUpdateGaugeGuideline?: (cfg: DuctGaugeGuidelineConfig) => void;
  sheetWidthM?: number;
  sheetLengthM?: number;
  onUpdateSheetSize?: (widthM: number, lengthM: number) => void;
  insulationThicknessMm?: number;
  customOrderItems?: CustomOrderAccessoryItem[];
  onChangeCustomOrderItems?: (items: CustomOrderAccessoryItem[]) => void;
  onAddTakeoffItemsToProject?: (items: CustomOrderAccessoryItem[]) => void;
  requestedTab?: DuctDrawerTab | null;
  onConsumedRequestedTab?: () => void;
  onClose: () => void;
}

const WASTE_OPTIONS = [0, 5, 10, 15] as const;
const STICK_LENGTH_OPTIONS_M = [1.2, 1.5, 2.4, 3.0] as const;
const HANGER_SPACING_OPTIONS_M = [1.5, 2.0, 2.5] as const;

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

export const DuctOrderDrawer = React.memo<DuctOrderDrawerProps>(({
  isOpen,
  language,
  projectTitle,
  layers,
  layerRoles,
  vectorSegments,
  curvePrimitives = [],
  blockInstances,
  textAnnotations = [],
  hiddenLayerIndices,
  shapeCountByLayer,
  drawnDuctMeasurements = [],
  pageWidthPx,
  pageHeightPx,
  calibration,
  cadAutoScale,
  displayUnit,
  ductDimUnit: propDuctDimUnit,
  isolatedLayerIndex,
  systemFilter,
  onChangeSystemFilter,
  isSystemIsolated,
  onIsolateSystem,
  onClearSystemIsolation,
  activeFittingGroupKey,
  onToggleFittingGroupHighlight,
  focusedFittingItemId = null,
  onFocusFittingOnCanvas,
  onFocusDrawnFittingOnCanvas,
  isSymbolMatchMode,
  onToggleSymbolMatchMode,
  symbolMatchResult,
  onClearSymbolMatch,
  onApplyCadAutoScale,
  onIsolateLayer,
  onHoverLayer,
  onSelectMeasurement,
  onCaptureGiantRuns,
  onAiSnapDucts,
  isAiDuctScanning = false,
  aiDuctError = null,
  aiDuctSummary = null,
  aiRecognizedFittings = [],
  onAiScanFittings,
  isAiScanningFittings = false,
  isBoxScanMode = false,
  onToggleBoxScanMode,
  isZoneNetworkMode = false,
  onToggleZoneNetworkMode,
  onFastScanLayerRuns,
  latestScanLayerSizeGroups = [],
  latestScanSummaryText = null,
  onOpenQuantitiesForRun,
  onUpdateDuctMeasurement,
  onAutoFillDuctSegmentFromCad,
  onStartPickLeaderForSegment,
  onOpenEditDuctSpecs,
  onBatchUpdateDuctMeta,
  onDeleteMeasurement,
  currentPageIndex = 0,
  project: propProject,
  gaugeGuideline: propGaugeGuideline,
  onUpdateGaugeGuideline,
  sheetWidthM: propSheetWidthM,
  sheetLengthM: propSheetLengthM,
  onUpdateSheetSize,
  insulationThicknessMm = 25,
  customOrderItems: propCustomOrderItems,
  onChangeCustomOrderItems,
  onAddTakeoffItemsToProject,
  requestedTab,
  onConsumedRequestedTab,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const isRtl = language === 'ar';
  const ductDimUnit: 'mm' | 'cm' = propDuctDimUnit ?? (displayUnit === 'cm' ? 'cm' : 'mm');
  const [activeTab, setActiveTab] = useState<DuctDrawerTab>('LAYERS');
  const drawerTabRefs = useRef<Partial<Record<DuctDrawerTab, HTMLButtonElement | null>>>({});
  const [wallMode, setWallMode] = useState<DuctWallMode>('AUTO');
  const [wastePercent, setWastePercent] = useState<number>(10);
  const [stickLengthMeters, setStickLengthMeters] = useState<number>(1.2);
  const [includeAllLayers, setIncludeAllLayers] = useState<boolean>(false);
  const [layerSearchQuery, setLayerSearchQuery] = useState<string>('');
  const [deselectedIndices, setDeselectedIndices] = useState<Set<number>>(new Set());
  const [expandedLayerIndex, setExpandedLayerIndex] = useState<number | null>(null);
  const [expandedLayerRunIds, setExpandedLayerRunIds] = useState<Record<string, boolean>>({});

  // Procurement Order state
  const [excludedDrawnRunIds, setExcludedDrawnRunIds] = useState<Set<string>>(new Set());
  const [expandedDrawnRunIds, setExpandedDrawnRunIds] = useState<Record<string, boolean>>({});
  const [exportStatusFilter, setExportStatusFilter] = useState<DuctExportStatusFilter>('ALL');
  const [onlyPendingInOrder, setOnlyPendingInOrder] = useState<boolean>(false);
  const [collapsedGroupKeys, setCollapsedGroupKeys] = useState<Record<string, boolean>>({});
  const [editingGroupKey, setEditingGroupKey] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState<string>('');
  const [smartNamingOpen, setSmartNamingOpen] = useState<boolean>(false);
  const [smartStrategy, setSmartStrategy] = useState<SmartOptionGroupStrategy>('AUTO_SMART');
  const [smartCustomPrefix, setSmartCustomPrefix] = useState<string>(
    language === 'ar' ? 'منطقة' : 'Zone'
  );
  const [orderActionNotice, setOrderActionNotice] = useState<string | null>(null);
  const [includeCadLayersInOrder, setIncludeCadLayersInOrder] = useState<boolean>(true);
  const [includeDrawnRunsInOrder, setIncludeDrawnRunsInOrder] = useState<boolean>(true);
  const [includeInsulation, setIncludeInsulation] = useState<boolean>(true);
  const [includeHangersAndFlanges, setIncludeHangersAndFlanges] = useState<boolean>(true);
  const [hangerSpacingMeters, setHangerSpacingMeters] = useState<number>(2.0);
  const [fittingQtyOverrides, setFittingQtyOverrides] = useState<Record<string, number>>({});
  const [localCustomItems, setLocalCustomItems] = useState<CustomOrderAccessoryItem[]>([]);
  const customItems = propCustomOrderItems ?? localCustomItems;
  const updateCustomItems = (
    updater:
      | CustomOrderAccessoryItem[]
      | ((prev: CustomOrderAccessoryItem[]) => CustomOrderAccessoryItem[])
  ) => {
    const next = typeof updater === 'function' ? updater(customItems) : updater;
    if (onChangeCustomOrderItems) {
      onChangeCustomOrderItems(next);
    } else {
      setLocalCustomItems(next);
    }
  };
  const [newCustomName, setNewCustomName] = useState<string>('');
  const [newCustomQty, setNewCustomQty] = useState<string>('2');
  const [newCustomUnit, setNewCustomUnit] = useState<string>('pcs');
  const [orderCopied, setOrderCopied] = useState<boolean>(false);

  // SMACNA Duct Gauge Guideline & GI Sheet Dimensions
  const [localGuideline, setLocalGuideline] = useState<DuctGaugeGuidelineConfig>(() =>
    normalizeGuidelineConfig(DEFAULT_SMACNA_GUIDELINE)
  );
  const [localSheetW, setLocalSheetW] = useState<number>(DEFAULT_SHEET_WIDTH_M);
  const [localSheetL, setLocalSheetL] = useState<number>(DEFAULT_SHEET_LENGTH_M);
  const [orderJointingKgStr, setOrderJointingKgStr] = useState<string>('0');
  const [isWideView, setIsWideView] = useState<boolean>(false);
  const [cadToolsCollapsed, setCadToolsCollapsed] = useState<boolean>(false);
  const [fittingCategory, setFittingCategory] = useState<DuctFittingNavCategory>('ALL');
  const [fittingSearchQuery, setFittingSearchQuery] = useState<string>('');
  const [expandedFittingRowKeys, setExpandedFittingRowKeys] = useState<Record<string, boolean>>({});
  const [focusedDrawnFittingId, setFocusedDrawnFittingId] = useState<string | null>(null);
  const [requestedGuidelineSubTab, setRequestedGuidelineSubTab] =
    useState<GuidelineSubTabId | null>(null);

  const orderJointingKg =
    Number.isFinite(Number(orderJointingKgStr)) && Number(orderJointingKgStr) > 0
      ? Number(orderJointingKgStr)
      : 0;

  const activeGuideline = useMemo(
    () => normalizeGuidelineConfig(propGaugeGuideline ?? localGuideline),
    [propGaugeGuideline, localGuideline]
  );
  const activeSheetW = propSheetWidthM ?? localSheetW;
  const activeSheetL = propSheetLengthM ?? localSheetL;
  const activeSheetAreaSqM = computeSheetAreaSqM(activeSheetW, activeSheetL);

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

  useEffect(() => {
    if (!isOpen || !requestedTab) return;
    setActiveTab(requestedTab);
    if (
      requestedTab === 'ORDER' ||
      requestedTab === 'GUIDELINE' ||
      requestedTab === 'SIZES' ||
      requestedTab === 'CUT_LIST'
    ) {
      setCadToolsCollapsed(true);
    }
    requestAnimationFrame(() => {
      drawerTabRefs.current[requestedTab]?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      });
    });
    onConsumedRequestedTab?.();
  }, [isOpen, requestedTab, onConsumedRequestedTab]);

  const baseRowsSummary = useMemo(() => {
    if (!isOpen) return null;
    return computeDuctBuySummary({
      layers,
      layerRoles,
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
    layerRoles,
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
    for (const m of drawnDuctMeasurements) {
      if (m.ductMeta) present.add(m.ductMeta.system);
    }
    return SYSTEM_ORDER.filter((s) => present.has(s));
  }, [baseRowsSummary, drawnDuctMeasurements]);

  const filteredLayerRows = useMemo(() => {
    if (!baseRowsSummary) return [];
    const q = layerSearchQuery.trim().toLowerCase();
    return baseRowsSummary.rows.filter((r) => {
      if (systemFilter !== 'ALL' && r.system !== systemFilter) return false;
      if (q && !r.layerName.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [baseRowsSummary, systemFilter, layerSearchQuery]);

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
      layerRoles,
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
    layerRoles,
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

  const aiFittingGroups = useMemo<DuctFittingGroupRow[]>(() => {
    if (!aiRecognizedFittings.length) return [];
    const filtered =
      systemFilter === 'ALL'
        ? aiRecognizedFittings
        : aiRecognizedFittings.filter((f) => f.system === systemFilter);
    if (!filtered.length) return [];
    const byKey = new Map<string, DetectedDuctFitting[]>();
    for (const f of filtered) {
      const k = `AI_VISION::${f.kind}::${f.system}`;
      const arr = byKey.get(k);
      if (arr) arr.push(f);
      else byKey.set(k, [f]);
    }
    const groups: DuctFittingGroupRow[] = [];
    for (const [key, items] of byKey.entries()) {
      const first = items[0];
      const sizes = Array.from(
        new Set(items.map((x) => x.sizeTag).filter((s): s is string => Boolean(s)))
      );
      groups.push({
        key,
        kind: first.kind,
        label: `AI · ${t.fittingKinds[first.kind]}`,
        system: first.system,
        count: items.length,
        sizeBreakdown: sizes.slice(0, 3).join(', ') || 'AI Vision',
        items,
      });
    }
    return groups;
  }, [aiRecognizedFittings, systemFilter, t.fittingKinds]);

  const combinedFittingGroups = useMemo(() => {
    const base = [...aiFittingGroups, ...fittingSummary.groups];
    if (!customSymbolGroup) return base;
    return [customSymbolGroup, ...base];
  }, [aiFittingGroups, customSymbolGroup, fittingSummary.groups]);

  const sizeSummary = useMemo(() => {
    if (!isOpen) return null;
    return computeDuctSizeSchedule({
      layers,
      layerRoles,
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
      gaugeGuideline: activeGuideline,
    });
  }, [
    isOpen,
    layers,
    layerRoles,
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
    activeGuideline,
  ]);

  const effectiveExcludedDrawnRunIds = useMemo(() => {
    const set = new Set(excludedDrawnRunIds);
    if (onlyPendingInOrder) {
      for (const m of drawnDuctMeasurements) {
        if (m.ductMeta?.exportStatus === 'EXPORTED') {
          set.add(m.id);
        }
      }
    }
    return set;
  }, [excludedDrawnRunIds, onlyPendingInOrder, drawnDuctMeasurements]);

  const drawnRunRows = useMemo(() => {
    if (!isOpen) return [];
    return extractDrawnDuctRuns({
      measurements: drawnDuctMeasurements,
      pageWidthPx,
      pageHeightPx,
      calibration,
      wastePercent,
      stickLengthMeters,
      systemFilter,
      excludedRunIds: effectiveExcludedDrawnRunIds,
      language,
      dimUnit: ductDimUnit,
      gaugeGuideline: activeGuideline,
    });
  }, [
    isOpen,
    drawnDuctMeasurements,
    pageWidthPx,
    pageHeightPx,
    calibration,
    wastePercent,
    stickLengthMeters,
    systemFilter,
    effectiveExcludedDrawnRunIds,
    language,
    ductDimUnit,
    activeGuideline,
  ]);

  const exportProgress = useMemo(() => summarizeExportProgress(drawnRunRows), [drawnRunRows]);
  const includedDrawnRunRows = useMemo(
    () => drawnRunRows.filter((r) => r.included),
    [drawnRunRows]
  );
  const filteredDrawnRunRows = useMemo(
    () => filterRunsByExportStatus(drawnRunRows, exportStatusFilter),
    [drawnRunRows, exportStatusFilter]
  );
  const optionGroups = useMemo(
    () => buildDuctOptionGroups(filteredDrawnRunRows, language),
    [filteredDrawnRunRows, language]
  );
  const allOptionGroupNames = useMemo(
    () => buildDuctOptionGroups(drawnRunRows, language).map((g) => g.groupName),
    [drawnRunRows, language]
  );

  const procurementOrder = useMemo(() => {
    if (!isOpen || !summary || !sizeSummary) return null;
    return computeDuctProcurementOrder({
      language,
      displayUnit,
      layerSummary: summary,
      sizeSummary,
      fittingGroups: combinedFittingGroups,
      drawnRunRows,
      wastePercent,
      stickLengthMeters,
      hangerSpacingMeters,
      includeCadLayersInOrder,
      includeDrawnRunsInOrder,
      includeInsulation,
      insulationThicknessMm,
      includeHangersAndFlanges,
      fittingQtyOverrides,
      customItems,
      sheetWidthM: activeSheetW,
      sheetLengthM: activeSheetL,
    });
  }, [
    isOpen,
    summary,
    sizeSummary,
    language,
    displayUnit,
    combinedFittingGroups,
    drawnRunRows,
    wastePercent,
    stickLengthMeters,
    hangerSpacingMeters,
    includeCadLayersInOrder,
    includeDrawnRunsInOrder,
    includeInsulation,
    insulationThicknessMm,
    includeHangersAndFlanges,
    fittingQtyOverrides,
    customItems,
    activeSheetW,
    activeSheetL,
  ]);

  if (!isOpen || !summary || !sizeSummary || !procurementOrder) return null;

  const drawnItemById = new Map<string, MeasurementItem>();
  for (const m of drawnDuctMeasurements) drawnItemById.set(m.id, m);

  const flashOrderNotice = (msg: string) => {
    setOrderActionNotice(msg);
    window.setTimeout(() => {
      setOrderActionNotice((prev) => (prev === msg ? null : prev));
    }, 2800);
  };

  const applyBatchDuctUpdates = (
    updates: Array<{ id: string; patch: Partial<DuctRunMetadata> }>,
    pushUndo = true
  ) => {
    if (updates.length === 0) return;
    if (onBatchUpdateDuctMeta) {
      onBatchUpdateDuctMeta(updates, pushUndo);
      return;
    }
    if (!onUpdateDuctMeasurement) return;
    const w = calibration?.pageWidthPx ?? pageWidthPx;
    const h = calibration?.pageHeightPx ?? pageHeightPx;
    const opts = {
      language,
      calibration,
      aspectRatio: w / Math.max(1, h),
    };
    updates.forEach((u, idx) => {
      const item = drawnItemById.get(u.id);
      if (!item) return;
      const next = updateDuctMeasurementMainLine(
        item,
        {
          ...(u.patch.mainLineName !== undefined ? { mainLineName: u.patch.mainLineName } : {}),
          ...(u.patch.optionGroup !== undefined ? { optionGroup: u.patch.optionGroup } : {}),
          ...(u.patch.exportStatus !== undefined ? { exportStatus: u.patch.exportStatus } : {}),
          ...('exportedAt' in u.patch ? { exportedAt: u.patch.exportedAt } : {}),
        },
        opts
      );
      onUpdateDuctMeasurement(u.id, { ...next, pushUndo: pushUndo && idx === 0 });
    });
  };

  const markRunsExportStatus = (runIds: string[], status: DuctExportStatus, silent = false) => {
    if (runIds.length === 0) return;
    const now = Date.now();
    const updates = runIds.map((id) => ({
      id,
      patch: {
        exportStatus: status,
        exportedAt: status === 'EXPORTED' ? now : undefined,
      } as Partial<DuctRunMetadata>,
    }));
    applyBatchDuctUpdates(updates, false);
    if (!silent && status === 'EXPORTED') {
      flashOrderNotice(t.ductMarkedExportedToast(runIds.length));
    }
  };

  const markIncludedRunsAsExportedIfNeeded = () => {
    if (!includeDrawnRunsInOrder) return;
    const targetIds = procurementOrder.drawnRunRows
      .filter((r) => r.included && r.exportStatus !== 'EXPORTED')
      .map((r) => r.id);
    if (targetIds.length > 0) {
      markRunsExportStatus(targetIds, 'EXPORTED', false);
    }
  };

  const toggleGroupIncluded = (grp: DuctOptionGroupSummary) => {
    const ids = grp.runs.map((r) => r.id);
    setExcludedDrawnRunIds((prev) => {
      const next = new Set(prev);
      if (grp.allIncluded) {
        ids.forEach((id) => next.add(id));
      } else {
        ids.forEach((id) => next.delete(id));
      }
      return next;
    });
  };

  const commitGroupRename = (grp: DuctOptionGroupSummary) => {
    const trimmed = editingGroupName.trim();
    if (trimmed && trimmed !== grp.groupName) {
      applyBatchDuctUpdates(
        grp.runs.map((r) => ({ id: r.id, patch: { optionGroup: trimmed } })),
        true
      );
    }
    setEditingGroupKey(null);
    setEditingGroupName('');
  };

  const handleApplySmartNaming = () => {
    const assignments = generateSmartOptionGroupAssignments({
      runs: drawnRunRows,
      strategy: smartStrategy,
      customPrefix: smartCustomPrefix,
      language,
    });
    if (assignments.length === 0) return;
    applyBatchDuctUpdates(
      assignments.map((a) => ({ id: a.id, patch: { optionGroup: a.optionGroup } })),
      true
    );
    const uniqueCount = new Set(assignments.map((a) => a.optionGroup.toLowerCase())).size;
    flashOrderNotice(t.ductSmartNamesAppliedToast(uniqueCount));
    setSmartNamingOpen(false);
  };

  const toggleLayerChecked = (layerIndex: number) => {
    setDeselectedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(layerIndex)) next.delete(layerIndex);
      else next.add(layerIndex);
      return next;
    });
  };

  const toggleDrawnRunIncluded = (id: string) => {
    setExcludedDrawnRunIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const adjustFittingQty = (key: string, currentVal: number, delta: number) => {
    const nextVal = Math.max(0, currentVal + delta);
    setFittingQtyOverrides((prev) => ({
      ...prev,
      [key]: nextVal,
    }));
  };

  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newCustomName.trim();
    const parsedQty = Number(newCustomQty);
    if (!trimmed || !Number.isFinite(parsedQty) || parsedQty <= 0) return;
    updateCustomItems((prev) => [
      ...prev,
      {
        id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: trimmed,
        unit: newCustomUnit,
        qty: parsedQty,
        source: 'MANUAL',
      },
    ]);
    setNewCustomName('');
    setNewCustomQty('2');
  };

  const handleAddFromCalculator = (items: CustomOrderAccessoryItem[]) => {
    if (items.length === 0) return;
    if (onAddTakeoffItemsToProject) {
      onAddTakeoffItemsToProject(items);
    } else {
      updateCustomItems((prev) => mergeTakeoffItemsBySpec(prev, items));
    }
    flashOrderNotice(t.ductCalcAddedNotice(items.length));
  };

  const updateGuideline = (next: DuctGaugeGuidelineConfig) => {
    const normalized = normalizeGuidelineConfig(next);
    setLocalGuideline(normalized);
    onUpdateGaugeGuideline?.(normalized);
  };

  const updateSheetSize = (w: number, l: number) => {
    const clampedW = Number.isFinite(w) && w >= 0.3 && w <= 3.0 ? Number(w.toFixed(2)) : DEFAULT_SHEET_WIDTH_M;
    const clampedL = Number.isFinite(l) && l >= 0.5 && l <= 6.0 ? Number(l.toFixed(2)) : DEFAULT_SHEET_LENGTH_M;
    setLocalSheetW(clampedW);
    setLocalSheetL(clampedL);
    onUpdateSheetSize?.(clampedW, clampedL);
  };

  const handleSelectExportDrawnAll = () => {
    setOnlyPendingInOrder(false);
    setExcludedDrawnRunIds(new Set());
  };

  const handleSelectExportDrawnNone = () => {
    setOnlyPendingInOrder(false);
    setExcludedDrawnRunIds(new Set(drawnRunRows.map((r) => r.id)));
  };

  const handleSelectExportDrawnNotDone = () => {
    setOnlyPendingInOrder(false);
    setExcludedDrawnRunIds(
      new Set(drawnRunRows.filter((r) => r.exportStatus === 'EXPORTED').map((r) => r.id))
    );
  };

  const handleSelectExportDrawnDone = () => {
    setOnlyPendingInOrder(false);
    setExcludedDrawnRunIds(
      new Set(drawnRunRows.filter((r) => r.exportStatus !== 'EXPORTED').map((r) => r.id))
    );
  };

  const handleCopySupplierOrder = async () => {
    const text = formatSupplierOrderText({
      projectTitle,
      language,
      order: procurementOrder,
      sizeSummary,
      layerSizeGroups: latestScanLayerSizeGroups,
      sheetWidthM: activeSheetW,
      sheetLengthM: activeSheetL,
      jointingKg: orderJointingKg,
    });
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback textarea copy
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } finally {
        document.body.removeChild(ta);
      }
    }
    markIncludedRunsAsExportedIfNeeded();
    setOrderCopied(true);
    window.setTimeout(() => setOrderCopied(false), 2200);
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
        totalCount: procurementOrder.totals.totalFittings,
      },
      selectedLayerIndices: selectedLayerSet,
      systemFilter,
      procurementOrder,
      layerSizeGroups: latestScanLayerSizeGroups,
      gaugeGuideline: activeGuideline,
      sheetWidthM: activeSheetW,
      sheetLengthM: activeSheetL,
    });
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, filename);
    if (activeTab === 'ORDER') {
      markIncludedRunsAsExportedIfNeeded();
    }
  };

  const handleExportOrderHtml = () => {
    const selectedIds = new Set(includedDrawnRunRows.map((r) => r.id));
    const fallbackProject: Project = propProject ?? {
      id: 'duct-order',
      title: projectTitle || 'ScaleMeter',
      sourceType: 'PDF',
      mimeType: 'application/pdf',
      pageCount: 1,
      thumbnailDataUrl: '',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    const { htmlContent, filename } = buildQuantitiesOfflineHtml({
      project: fallbackProject,
      measurements: drawnDuctMeasurements,
      calibrations: { [currentPageIndex]: calibration },
      pageDimensions: { [currentPageIndex]: { width: pageWidthPx, height: pageHeightPx } },
      displayUnit,
      language,
      scopePageIndex: currentPageIndex,
      ductDimUnit,
      selectedIds,
      gaugeGuideline: activeGuideline,
      insulationEnabled: includeInsulation,
      insulationThicknessMm,
      sheetWidthM: activeSheetW,
      sheetLengthM: activeSheetL,
      calculatorItems: customItems,
    });
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    triggerBlobDownload(blob, filename);
    markIncludedRunsAsExportedIfNeeded();
  };

  const handleShareBomCsv = async () => {
    const { csvContent, filename } = buildFullHvacBomCsv({
      projectTitle,
      language,
      layerSummary: summary,
      sizeSummary,
      fittingSummary: {
        ...fittingSummary,
        groups: combinedFittingGroups,
        totalCount: procurementOrder.totals.totalFittings,
      },
      selectedLayerIndices: selectedLayerSet,
      systemFilter,
      procurementOrder,
      layerSizeGroups: latestScanLayerSizeGroups,
      gaugeGuideline: activeGuideline,
      sheetWidthM: activeSheetW,
      sheetLengthM: activeSheetL,
    });
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
    await shareOrDownloadFile(blob, filename, `${projectTitle} — ${t.ductOrderTitle}`);
    if (activeTab === 'ORDER') {
      markIncludedRunsAsExportedIfNeeded();
    }
  };

  const selectedIndicesArr = Array.from(selectedLayerSet).filter((idx) => idx >= -1);
  const hasFittingOverrides = Object.keys(fittingQtyOverrides).length > 0;
  const fittingGroupMap = new Map<string, DuctFittingGroupRow>();
  for (const grp of combinedFittingGroups) fittingGroupMap.set(grp.key, grp);

  const totalFittingsDisplay = procurementOrder.totals.totalFittings;
  const orderItemsBadgeCount =
    procurementOrder.totals.totalSheets > 0
      ? procurementOrder.totals.totalSheets
      : procurementOrder.totals.includedDrawnRunsCount;

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-black/65 sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        data-testid="duct-order-drawer"
        aria-label={t.ductOrderTitle}
        className={`fixed inset-x-0 bottom-0 z-40 flex h-[92dvh] max-h-[92dvh] w-full shrink-0 flex-col overscroll-y-contain rounded-t-2xl border-t border-[#243040] bg-[#131A22] shadow-2xl transition-[width,max-width] duration-200 sm:static sm:z-20 sm:h-full sm:max-h-none sm:rounded-none sm:border-t-0 sm:border-s sm:shadow-none ${
          isWideView ? 'sm:w-[840px] sm:max-w-[840px]' : 'sm:w-[460px] sm:max-w-[460px]'
        }`}
      >
        <div className="flex justify-center pt-1.5 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#243040] px-3.5 py-2 sm:px-4 sm:py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Wind className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
              <h2 className="truncate text-sm font-semibold text-[#F1F5F9]">
                {t.ductOrderTitle}
              </h2>
            </div>
            <p className="mt-0.5 hidden truncate text-[11px] leading-snug text-[#94A3B8] sm:block">
              {t.ductOrderSubtitle}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {(activeTab === 'ORDER' || activeTab === 'GUIDELINE' || activeTab === 'SIZES' || activeTab === 'CUT_LIST') && (
              <button
                type="button"
                onClick={() => setCadToolsCollapsed((v) => !v)}
                aria-pressed={!cadToolsCollapsed}
                className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap sm:min-h-0 sm:text-[10.5px] ${
                  !cadToolsCollapsed
                    ? 'border-[#F59E0B]/50 bg-[#F59E0B]/12 text-[#F59E0B]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                <Zap className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t.ductCadToolsToggleBtn}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="duct-order-wide-toggle"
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
              className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0 sm:p-1"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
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

        {/* 6 Organized Navigable Tabs — Always Anchored Directly Under Drawer Header */}
        <div
          role="tablist"
          aria-label={t.ductOrderTitle}
          className={`grid shrink-0 grid-cols-3 gap-1 border-b border-[#243040] bg-[#0B0F14] px-2.5 py-1.5 ${
            isWideView ? 'sm:flex sm:items-center sm:gap-1 sm:px-3 sm:py-1.5' : ''
          }`}
        >
          {(
            [
              {
                id: 'LAYERS' as const,
                testId: 'duct-tab-layers',
                label: t.ductTabLayers,
                count: filteredLayerRows.length,
                icon: Layers,
                accent: '#F59E0B',
                collapseCad: false,
              },
              {
                id: 'SIZES' as const,
                testId: 'duct-tab-sizes',
                label: t.ductTabSizes,
                count: sizeSummary.rows.length,
                icon: Ruler,
                accent: '#38BDF8',
                collapseCad: false,
              },
              {
                id: 'FITTINGS' as const,
                testId: 'duct-tab-fittings',
                label: t.ductTabFittings,
                count: totalFittingsDisplay,
                icon: Wrench,
                accent: '#34D399',
                collapseCad: false,
              },
              {
                id: 'ORDER' as const,
                testId: 'duct-tab-order',
                label: t.ductTabOrder,
                count: orderItemsBadgeCount > 0 ? orderItemsBadgeCount : null,
                icon: PackageCheck,
                accent: '#00E5FF',
                collapseCad: true,
              },
              {
                id: 'GUIDELINE' as const,
                testId: 'duct-tab-guideline',
                label: t.ductTabGuideline,
                count: null,
                icon: SlidersHorizontal,
                accent: '#38BDF8',
                collapseCad: true,
              },
              {
                id: 'CUT_LIST' as const,
                testId: 'duct-tab-cutlist',
                label: t.ductTabCutList,
                count: null,
                icon: Hammer,
                accent: '#A78BFA',
                collapseCad: true,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  drawerTabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                data-testid={tab.testId}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) => {
                  const next = getNextTabId(DUCT_DRAWER_TAB_ORDER, tab.id, e.key, isRtl);
                  if (!next) return;
                  e.preventDefault();
                  setActiveTab(next);
                  if (
                    next === 'ORDER' ||
                    next === 'GUIDELINE' ||
                    next === 'SIZES' ||
                    next === 'CUT_LIST'
                  ) {
                    setCadToolsCollapsed(true);
                  }
                  const el = drawerTabRefs.current[next];
                  el?.focus();
                  el?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
                onClick={(e) => {
                  setActiveTab(tab.id);
                  if (tab.collapseCad) setCadToolsCollapsed(true);
                  e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
                className={`flex min-h-[38px] min-w-0 items-center justify-center gap-1 rounded-md border-b-2 px-1.5 py-1.5 text-[11px] font-semibold transition-colors sm:min-h-[34px] sm:px-2 sm:text-xs ${
                  isWideView ? 'sm:flex-1' : ''
                } ${
                  active
                    ? 'bg-[#131A22] text-[#F1F5F9] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]'
                    : 'border-transparent bg-[#131A22]/35 text-[#94A3B8] hover:bg-[#131A22]/70 hover:text-[#F1F5F9]'
                }`}
                style={active ? { borderColor: tab.accent, color: tab.accent } : undefined}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
                {tab.count !== null && (
                  <span className="font-mono-tabular shrink-0 text-[10px] opacity-80">
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Rapid Bulk Double-Wall Scan, Box Scan, AI Snap & Symbol Count Bar (shown in Layers/Fittings or when toggled) */}
        {(activeTab === 'LAYERS' || activeTab === 'FITTINGS' || !cadToolsCollapsed) && (
        <div className="space-y-1.5 border-b border-[#243040] bg-[#0B0F14]/90 px-3 py-2 sm:px-4 sm:py-2.5">
          {(onToggleBoxScanMode || onFastScanLayerRuns || onToggleZoneNetworkMode) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {onFastScanLayerRuns && (
                <button
                  type="button"
                  data-testid="duct-fast-scan-layers-btn"
                  disabled={selectedIndicesArr.length === 0}
                  onClick={() =>
                    onFastScanLayerRuns(
                      selectedIndicesArr,
                      wallMode,
                      wastePercent,
                      stickLengthMeters
                    )
                  }
                  className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#F59E0B] px-2.5 py-1 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] disabled:opacity-40 whitespace-nowrap sm:min-h-[36px] sm:py-1.5"
                >
                  <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t.ductFastScanAllLayersBtn}</span>
                </button>
              )}
              {onToggleBoxScanMode && (
                <button
                  type="button"
                  data-testid="duct-box-scan-btn"
                  aria-pressed={isBoxScanMode}
                  onClick={onToggleBoxScanMode}
                  className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[36px] sm:py-1.5 ${
                    isBoxScanMode
                      ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                      : 'border-[#38BDF8]/50 bg-[#38BDF8]/10 text-[#38BDF8] hover:bg-[#38BDF8]/20'
                  }`}
                >
                  <Scan className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isBoxScanMode ? t.ductBoxScanExitBtn : t.ductBoxScanBtn}</span>
                </button>
              )}
              {onToggleZoneNetworkMode && (
                <button
                  type="button"
                  data-testid="duct-zone-network-btn"
                  aria-pressed={isZoneNetworkMode}
                  onClick={onToggleZoneNetworkMode}
                  className={`flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[36px] sm:py-1.5 ${
                    isZoneNetworkMode
                      ? 'border-[#34D399] bg-[#34D399]/20 text-[#34D399]'
                      : 'border-[#A78BFA]/50 bg-[#A78BFA]/12 text-[#C4B5FD] hover:bg-[#A78BFA]/22'
                  }`}
                >
                  <GitBranch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isZoneNetworkMode ? t.ductBoxScanExitBtn : t.ductZoneNetworkBtn}</span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-2">
            {onAiSnapDucts && (
              <button
                type="button"
                data-testid="duct-ai-snap-btn"
                disabled={isAiDuctScanning}
                onClick={onAiSnapDucts}
                className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#A78BFA]/50 bg-[#A78BFA]/15 px-2.5 py-1 text-xs font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/25 disabled:opacity-50 whitespace-nowrap sm:min-h-[34px]"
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
              className={`flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[34px] ${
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

          {latestScanSummaryText && (
            <p data-testid="duct-scan-summary-text" className="text-[11px] leading-snug text-[#38BDF8]">
              {latestScanSummaryText}
            </p>
          )}
          {aiDuctError && (
            <p data-testid="duct-ai-error" className="text-[11px] leading-snug text-[#FB7185]">
              {t.aiErrorPrefix}: {aiDuctError}
            </p>
          )}
          {aiDuctSummary && !aiDuctError && (
            <p className="text-[11px] leading-snug text-[#34D399]">{aiDuctSummary}</p>
          )}
        </div>
        )}

        {/* HVAC System Quick-Filter + System Isolation Strip */}
        {activeTab !== 'GUIDELINE' && (
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto border-b border-[#243040] bg-[#0B0F14]/60 px-4 py-2 sm:flex-wrap">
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
        )}

        {/* TAB 1: BY LAYER (Estimator Controls + Search + Duct Layers List) */}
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
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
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

              {/* Layer search filter for huge DWG layer lists */}
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute start-2.5 h-3.5 w-3.5 text-[#64748B]"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  data-testid="duct-layer-search-input"
                  value={layerSearchQuery}
                  onChange={(e) => setLayerSearchQuery(e.target.value)}
                  placeholder={t.ductLayerSearchPlaceholder}
                  aria-label={t.ductLayerSearchPlaceholder}
                  className="min-h-[42px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] py-1.5 pe-7 ps-8 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#00E5FF] focus:outline-none sm:min-h-0 sm:text-xs"
                />
                {layerSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setLayerSearchQuery('')}
                    aria-label={t.cancel}
                    className="absolute end-1.5 rounded p-0.5 text-[#94A3B8] hover:text-[#F1F5F9]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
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
                  const isLayerExpanded = expandedLayerIndex === row.layerIndex;
                  const layerMatchedRuns = drawnDuctMeasurements.filter(
                    (m) =>
                      Boolean(m.ductMeta) &&
                      (m.cadLayerName === row.layerName ||
                        (row.layerName && m.label.endsWith(` · ${row.layerName}`)))
                  );
                  return (
                    <div
                      key={row.layerIndex}
                      data-testid={`duct-layer-row-${row.layerIndex}`}
                      onMouseEnter={() => {
                        if (row.layerIndex >= 0) onHoverLayer?.(row.layerIndex);
                      }}
                      className={`transition-colors ${
                        checked
                          ? 'bg-transparent hover:bg-[#1B2430]/60'
                          : 'opacity-50 hover:opacity-80'
                      }`}
                    >
                      <div className="flex items-center gap-2 px-3.5 py-2.5">
                        <input
                          type="checkbox"
                          data-testid={`duct-layer-check-${row.layerIndex}`}
                          checked={checked}
                          onChange={() => toggleLayerChecked(row.layerIndex)}
                          aria-label={row.layerName}
                          className="h-4 w-4 shrink-0 cursor-pointer accent-[#F59E0B]"
                        />

                        <button
                          type="button"
                          data-testid={`duct-layer-expand-${row.layerIndex}`}
                          aria-expanded={isLayerExpanded}
                          onClick={() =>
                            setExpandedLayerIndex((prev) =>
                              prev === row.layerIndex ? null : row.layerIndex
                            )
                          }
                          className="min-w-0 flex-1 text-start"
                        >
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: sysColor }}
                              aria-hidden="true"
                            />
                            <span className="truncate text-xs font-semibold text-[#F1F5F9]">
                              {row.layerName}
                            </span>
                            {layerMatchedRuns.length > 0 && (
                              <span className="font-mono-tabular shrink-0 rounded bg-[#00E5FF]/15 px-1.5 py-0.5 text-[9.5px] font-bold text-[#00E5FF]">
                                {layerMatchedRuns.length}
                              </span>
                            )}
                            {isLayerExpanded ? (
                              <ChevronUp className="ms-auto h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                            ) : (
                              <ChevronDown className="ms-auto h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
                            )}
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
                        </button>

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

                      {isLayerExpanded && (
                        <div
                          data-testid={`duct-layer-details-${row.layerIndex}`}
                          className="border-t border-[#243040]/70 bg-[#0B0F14]/70 px-3.5 py-2.5 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10.5px] font-bold text-[#CBD5E1]">
                              {t.ductLayerLinkedRunsLabel} ({layerMatchedRuns.length})
                            </span>
                            {row.layerIndex >= 0 && (
                              <button
                                type="button"
                                data-testid={`duct-layer-capture-btn-${row.layerIndex}`}
                                onClick={() => onCaptureGiantRuns([row.layerIndex], wallMode)}
                                className="inline-flex items-center gap-1 rounded-md border border-[#F59E0B]/45 bg-[#F59E0B]/15 px-2 py-1 text-[10px] font-semibold text-[#F59E0B] hover:bg-[#F59E0B]/25"
                              >
                                <Scan className="h-3 w-3" aria-hidden="true" />
                                <span>{t.ductLayerCaptureToEditBtn}</span>
                              </button>
                            )}
                          </div>

                          {layerMatchedRuns.length === 0 ? (
                            <p className="text-[10.5px] leading-relaxed text-[#94A3B8]">
                              {t.ductLayerNoCapturedRunsHint}
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {layerMatchedRuns.map((runItem) => {
                                const runMeta = runItem.ductMeta;
                                const runTitle =
                                  runMeta?.mainLineName?.trim() || runItem.label;
                                const isSubExpanded =
                                  expandedLayerRunIds[runItem.id] ?? layerMatchedRuns.length === 1;
                                const sizeSummaryTxt =
                                  runMeta?.shape === 'ROUND' && runMeta.diameterMm
                                    ? `Ø${runMeta.diameterMm}mm`
                                    : runMeta?.widthMm && runMeta.heightMm
                                      ? `${runMeta.widthMm}×${runMeta.heightMm}`
                                      : '—';
                                return (
                                  <div
                                    key={runItem.id}
                                    data-testid={`duct-layer-run-card-${runItem.id}`}
                                    className="rounded-lg border border-[#243040] bg-[#131A22]/85 p-2"
                                  >
                                    <div className="flex items-center justify-between gap-2">
                                      <button
                                        type="button"
                                        data-testid={`duct-layer-run-toggle-${runItem.id}`}
                                        onClick={() =>
                                          setExpandedLayerRunIds((prev) => ({
                                            ...prev,
                                            [runItem.id]: !isSubExpanded,
                                          }))
                                        }
                                        className="flex min-w-0 flex-1 items-center gap-1.5 text-start"
                                      >
                                        <Pencil className="h-3 w-3 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                                        <span dir="auto" className="truncate text-[11px] font-semibold text-[#F1F5F9]">
                                          {runTitle}
                                        </span>
                                        <span dir="ltr" className="font-mono-tabular shrink-0 text-[10px] text-[#38BDF8]">
                                          {sizeSummaryTxt}
                                        </span>
                                        {isSubExpanded ? (
                                          <ChevronUp className="ms-auto h-3 w-3 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                                        ) : (
                                          <ChevronDown className="ms-auto h-3 w-3 shrink-0 text-[#94A3B8]" aria-hidden="true" />
                                        )}
                                      </button>
                                      {onSelectMeasurement && (
                                        <button
                                          type="button"
                                          onClick={() => onSelectMeasurement(runItem)}
                                          title={t.ductJumpToRunBtn}
                                          aria-label={`${t.ductJumpToRunBtn} ${runTitle}`}
                                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#00E5FF] hover:text-[#00E5FF]"
                                        >
                                          <MapPin className="h-3 w-3" aria-hidden="true" />
                                        </button>
                                      )}
                                    </div>

                                    {isSubExpanded && onUpdateDuctMeasurement && (
                                      <div className="mt-2 border-t border-[#243040]/80 pt-2">
                                        <DuctMainLineExpandedEditor
                                          item={runItem}
                                          language={language}
                                          calibration={calibration}
                                          pageWidthPx={pageWidthPx}
                                          pageHeightPx={pageHeightPx}
                                          onUpdateDuctMeasurement={onUpdateDuctMeasurement}
                                          onAutoFillDuctSegmentFromCad={onAutoFillDuctSegmentFromCad}
                                          onStartPickLeaderForSegment={onStartPickLeaderForSegment}
                                          onOpenEditDuctSpecs={onOpenEditDuctSpecs}
                                          onDeleteRun={onDeleteMeasurement}
                                          testIdPrefix="duct-layer-edit"
                                        />
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </>
        )}

        {/* TAB 2: SIZES & GI SHEET AREA (m² & Sheets) */}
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

            <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0B0F14]/85 px-4 py-2 text-[11px]">
              <div className="flex items-center gap-2">
                <span className="font-medium text-[#CBD5E1]">{t.ductTotalSheetsLabel}:</span>
                {procurementOrder.giSheetRowsByGauge.length > 0 ? (
                  <div className="font-mono-tabular flex items-center gap-1.5 font-bold text-[#38BDF8]" dir="ltr">
                    <span>
                      {procurementOrder.totals.totalSheets} {t.ductSheetCountUnit}
                    </span>
                    <span className="text-[#64748B]">·</span>
                    <span className="text-[#F59E0B]">
                      ~{Math.round(procurementOrder.totals.totalWeightKg)} kg
                    </span>
                  </div>
                ) : (
                  <span className="text-[#64748B]" dir="ltr">
                    {activeSheetW.toFixed(2)}×{activeSheetL.toFixed(2)}m
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="duct-sizes-open-guideline-btn"
                onClick={() => {
                  setActiveTab('GUIDELINE');
                  setCadToolsCollapsed(true);
                }}
                className="inline-flex items-center gap-1 rounded-md border border-[#38BDF8]/45 bg-[#38BDF8]/12 px-2 py-1 text-[10.5px] font-semibold text-[#38BDF8] hover:bg-[#38BDF8]/22"
              >
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                <span>{t.ductGuidelineOpenBtn}</span>
              </button>
            </div>

            {latestScanLayerSizeGroups.length > 0 && (
              <div
                data-testid="duct-layer-size-group-section"
                className="border-b border-[#243040] bg-[#0B0F14]/70"
              >
                <div className="border-b border-[#243040]/70 px-4 py-2 text-[11px] font-semibold text-[#38BDF8]">
                  {t.ductLayerSizeGroupTitle} ({latestScanLayerSizeGroups.length})
                </div>
                <div className="divide-y divide-[#243040]/50">
                  {latestScanLayerSizeGroups.map((g) => (
                    <div
                      key={g.key}
                      className="flex items-center justify-between gap-2 px-4 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: SYSTEM_ACCENTS[g.system] }}
                            aria-hidden="true"
                          />
                          <span className="truncate font-semibold text-[#F1F5F9]">
                            {g.layerName}
                          </span>
                          <span className="font-mono-tabular rounded border border-[#243040] bg-[#131A22] px-1.5 py-0.5 text-[10px] font-bold text-[#F59E0B]">
                            {g.sizeTag}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-[#94A3B8]">
                          <span>{g.runCount} runs</span>
                          {g.gaugeLabel !== '—' && <span>{g.gaugeLabel}</span>}
                        </div>
                      </div>
                      <div className="shrink-0 text-end">
                        <div className="font-mono-tabular text-xs font-bold text-[#00E5FF]">
                          {formatNumeric(g.buyLengthInUnit)} {sizeSummary.unitShort}
                        </div>
                        <div className="font-mono-tabular text-[10px] text-[#94A3B8]">
                          {g.surfaceAreaSqM > 0 ? `${g.surfaceAreaSqM.toFixed(1)} m² · ` : ''}
                          {g.stickCount > 0 ? `${g.stickCount} pcs` : ''}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {sizeSummary.rows.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#94A3B8]">{t.ductNoSizesNotice}</div>
            ) : (
              sizeSummary.rows.map((s) => {
                const sysColor = SYSTEM_ACCENTS[s.system];
                const sheetCount =
                  s.surfaceAreaSqM > 0
                    ? Math.max(1, Math.ceil(s.surfaceAreaSqM / activeSheetAreaSqM))
                    : 0;
                const estKg =
                  s.surfaceAreaSqM > 0 ? computeGiWeightKg(s.surfaceAreaSqM, s.gaugeLabel) : 0;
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
                        {sheetCount > 0 && (
                          <span className="font-mono-tabular text-[#38BDF8]">
                            {sheetCount} {t.ductSheetCountUnit}
                          </span>
                        )}
                        {estKg > 0 && (
                          <span dir="ltr" className="font-mono-tabular text-[#F59E0B]">
                            ~{estKg.toFixed(1)} kg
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

        {/* TAB 3: AUTOMATIC & DRAWN FITTINGS + INTERACTIVE FITTING NAVIGATOR */}
        {activeTab === 'FITTINGS' && (() => {
          const fittingCatCounts = countFittingsByNavCategory(procurementOrder.mergedFittingRows);
          const filteredOrderRows = filterFittingOrderRows(
            procurementOrder.mergedFittingRows,
            fittingCategory,
            fittingSearchQuery,
            (sys) => t.ductSystems[sys]
          );
          const drawnNavItems = extractDrawnRunFittingNavItems({
            measurements: drawnDuctMeasurements,
            systemFilter,
            category: fittingCategory,
            query: fittingSearchQuery,
            language,
            dimUnit: ductDimUnit,
          });
          const catOptions: Array<{ id: DuctFittingNavCategory; label: string }> = [
            { id: 'ALL', label: t.fittingsCatAll },
            { id: 'ELBOW', label: t.fittingsCatElbow },
            { id: 'OFFSET_REDUCER', label: t.fittingsCatOffsetReducer },
            { id: 'TEE_BRANCH', label: t.fittingsCatTeeBranch },
            { id: 'DAMPER_TERM', label: t.fittingsCatDamperTerm },
            { id: 'CAP_SYMBOL', label: t.fittingsCatCapSymbol },
          ];
          const activeCadGrp = activeFittingGroupKey
            ? fittingGroupMap.get(activeFittingGroupKey) ?? null
            : null;
          const activeCadItems = activeCadGrp?.items ?? [];
          const activeCadIdx =
            activeCadGrp && focusedFittingItemId
              ? activeCadItems.findIndex((x) => x.id === focusedFittingItemId)
              : activeCadItems.length > 0
                ? 0
                : -1;
          const activeDrawnIdx = focusedDrawnFittingId
            ? drawnNavItems.findIndex((x) => x.id === focusedDrawnFittingId)
            : -1;

          const stepCadItem = (delta: 1 | -1) => {
            if (!activeCadGrp || activeCadItems.length === 0) return;
            const nextIdx = stepCycleIndex(activeCadIdx, activeCadItems.length, delta);
            const nextItem = activeCadItems[nextIdx];
            if (!nextItem) return;
            if (onFocusFittingOnCanvas) {
              onFocusFittingOnCanvas({ group: activeCadGrp, item: nextItem });
            } else {
              onToggleFittingGroupHighlight(activeCadGrp);
            }
          };

          const stepDrawnItem = (delta: 1 | -1) => {
            if (drawnNavItems.length === 0) return;
            const nextIdx = stepCycleIndex(activeDrawnIdx, drawnNavItems.length, delta);
            const nextItem = drawnNavItems[nextIdx];
            if (!nextItem) return;
            setFocusedDrawnFittingId(nextItem.id);
            onFocusDrawnFittingOnCanvas?.(
              nextItem.measurementItem,
              nextItem.point,
              nextItem.vertexIndex,
              nextItem.segmentIndex
            );
          };

          return (
            <div
              data-testid="duct-fittings-panel"
              className="flex min-h-0 flex-1 flex-col overflow-y-auto"
            >
              {/* Top Fittings Summary & Actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243040] bg-[#0B0F14]/80 px-4 py-2">
                <span className="text-[11px] text-[#94A3B8]">
                  {t.ductTotalFittingsLabel}:{' '}
                  <strong className="font-mono-tabular text-[#34D399]">
                    {totalFittingsDisplay}
                  </strong>
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    data-testid="duct-fittings-open-calc-btn"
                    onClick={() => {
                      setRequestedGuidelineSubTab('CALCULATOR');
                      setActiveTab('GUIDELINE');
                      setCadToolsCollapsed(true);
                    }}
                    className="flex items-center gap-1 rounded-md border border-[#38BDF8]/45 bg-[#38BDF8]/10 px-2 py-1 text-[11px] font-semibold text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/20 whitespace-nowrap"
                  >
                    <Calculator className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t.fittingsOpenCalcBtn}</span>
                  </button>
                  {hasFittingOverrides && (
                    <button
                      type="button"
                      data-testid="duct-reset-fittings-btn"
                      onClick={() => setFittingQtyOverrides({})}
                      className="flex items-center gap-1 rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-[11px] font-medium text-[#94A3B8] hover:text-[#F1F5F9]"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>{t.ductResetOverridesBtn}</span>
                    </button>
                  )}
                  {onAiScanFittings && (
                    <button
                      type="button"
                      data-testid="duct-ai-scan-fittings-btn"
                      disabled={isAiScanningFittings}
                      onClick={onAiScanFittings}
                      className="flex items-center gap-1 rounded-md border border-[#A78BFA]/55 bg-[#A78BFA]/15 px-2.5 py-1 text-[11px] font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/25 disabled:opacity-50 whitespace-nowrap"
                    >
                      {isAiScanningFittings ? (
                        <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                      ) : (
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span>
                        {isAiScanningFittings ? t.aiScanFittingsRunning : t.aiScanFittingsBtn}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Search + Category Filter Strip */}
              <div className="space-y-2 border-b border-[#243040] bg-[#0B0F14]/55 px-4 py-2.5">
                <div className="relative flex items-center">
                  <Search
                    className="pointer-events-none absolute start-2.5 h-3.5 w-3.5 text-[#64748B]"
                    aria-hidden="true"
                  />
                  <input
                    type="text"
                    data-testid="duct-fittings-search"
                    value={fittingSearchQuery}
                    onChange={(e) => setFittingSearchQuery(e.target.value)}
                    placeholder={t.fittingsNavSearchPlaceholder}
                    aria-label={t.fittingsNavSearchPlaceholder}
                    className="min-h-[34px] w-full rounded-md border border-[#243040] bg-[#131A22] ps-8 pe-8 py-1 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#34D399]"
                  />
                  {fittingSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setFittingSearchQuery('')}
                      aria-label={t.fittingsClearFocusBtn}
                      className="absolute end-1.5 flex h-6 w-6 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1 pb-0.5">
                  {catOptions.map((cat) => {
                    const active = fittingCategory === cat.id;
                    const cCount = fittingCatCounts[cat.id].qtyTotal;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        data-testid={`duct-fittings-cat-${cat.id.toLowerCase()}`}
                        aria-pressed={active}
                        onClick={() => setFittingCategory(cat.id)}
                        className={`flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                          active
                            ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]'
                            : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        <span>{cat.label}</span>
                        {cCount > 0 && (
                          <span className="font-mono-tabular text-[10px] opacity-80">
                            {cCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Active CAD Group Focus Stepper (Prev / Next Fitting on Canvas) */}
              {activeCadGrp && activeCadItems.length > 0 && (
                <div
                  data-testid="duct-fitting-focus-bar"
                  className="flex items-center justify-between gap-2 border-b border-[#00E5FF]/30 bg-[#00E5FF]/8 px-4 py-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[11px] font-semibold text-[#00E5FF]">
                      <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="truncate">{activeCadGrp.label}</span>
                    </div>
                    <div className="font-mono-tabular mt-0.5 flex items-center gap-1.5 text-[10.5px] text-[#CBD5E1]">
                      <span data-testid="duct-fitting-focus-counter">
                        #{activeCadIdx >= 0 ? activeCadIdx + 1 : 1} / {activeCadItems.length}
                      </span>
                      {activeCadIdx >= 0 && activeCadItems[activeCadIdx]?.sizeTag && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeCadItems[activeCadIdx].sizeTag}</span>
                        </>
                      )}
                      {activeCadIdx >= 0 && activeCadItems[activeCadIdx]?.angleDeg && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeCadItems[activeCadIdx].angleDeg}°</span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      data-testid="duct-fitting-focus-prev"
                      onClick={() => stepCadItem(-1)}
                      className="flex h-7 items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] px-2 text-[11px] font-semibold text-[#F1F5F9] hover:border-[#00E5FF] hover:text-[#00E5FF]"
                    >
                      <ChevronLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
                      <span>{t.fittingsPrevBtn}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="duct-fitting-focus-next"
                      onClick={() => stepCadItem(1)}
                      className="flex h-7 items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] px-2 text-[11px] font-semibold text-[#F1F5F9] hover:border-[#00E5FF] hover:text-[#00E5FF]"
                    >
                      <span>{t.fittingsNextBtn}</span>
                      <ChevronRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      data-testid="duct-fitting-focus-clear"
                      onClick={() => {
                        onToggleFittingGroupHighlight(null);
                        onFocusFittingOnCanvas?.(null);
                      }}
                      className="flex h-7 items-center rounded border border-[#243040] bg-[#131A22] px-2 text-[11px] text-[#94A3B8] hover:text-[#FB7185]"
                    >
                      {t.fittingsClearFocusBtn}
                    </button>
                  </div>
                </div>
              )}

              {symbolMatchResult && (
                <div className="flex items-center justify-between gap-2 border-b border-[#00E5FF]/25 bg-[#00E5FF]/10 px-4 py-2 text-[11px] text-[#00E5FF]">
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

              {/* Section 1: CAD & Order Fittings */}
              {filteredOrderRows.length > 0 && (
                <div className="divide-y divide-[#243040]/70">
                  <div className="flex items-center justify-between bg-[#0B0F14]/45 px-4 py-1.5 text-[11px] font-semibold text-[#94A3B8]">
                    <span>{t.fittingsCadGroupsHeading}</span>
                    <span className="font-mono-tabular">{filteredOrderRows.length}</span>
                  </div>
                  {filteredOrderRows.map((row, idx) => {
                    const sourceGrp = row.sourceGroupKey
                      ? fittingGroupMap.get(row.sourceGroupKey)
                      : undefined;
                    const isActive = sourceGrp ? activeFittingGroupKey === sourceGrp.key : false;
                    const isExpanded = Boolean(expandedFittingRowKeys[row.key]);
                    const sysColor = SYSTEM_ACCENTS[row.system];
                    return (
                      <div
                        key={row.key}
                        data-testid={`duct-fitting-row-${row.kind.toLowerCase()}`}
                        className={`transition-colors ${isActive ? 'bg-[#1B2430]/75' : 'hover:bg-[#1B2430]/35'}`}
                      >
                        <div className="flex items-center justify-between gap-2 px-4 py-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: sysColor }}
                                aria-hidden="true"
                              />
                              <span className="truncate text-xs font-semibold text-[#F1F5F9]">
                                {row.label}
                              </span>
                              {row.isOverridden && (
                                <span className="font-mono-tabular text-[10px] font-bold text-[#F59E0B]">
                                  *
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#94A3B8]">
                              <span style={{ color: sysColor }}>{t.ductSystems[row.system]}</span>
                              {row.drawnCount > 0 && (
                                <span className="font-mono-tabular text-[#00E5FF]">
                                  +{row.drawnCount} {t.ductIncludeDrawnLabel}
                                </span>
                              )}
                              {row.sizeBreakdown && (
                                <span className="truncate font-mono-tabular text-[#64748B]">
                                  {row.sizeBreakdown}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            <button
                              type="button"
                              data-testid={`duct-fitting-minus-${row.kind.toLowerCase()}`}
                              aria-label={`- ${row.label}`}
                              onClick={() => adjustFittingQty(row.key, row.finalCount, -1)}
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#F59E0B] hover:text-[#F59E0B]"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <span
                              data-testid={`duct-fitting-count-${row.kind.toLowerCase()}`}
                              className="font-mono-tabular min-w-[36px] rounded-md border border-[#243040] bg-[#0B0F14] px-1.5 py-1 text-center text-xs font-bold text-[#34D399]"
                            >
                              ×{row.finalCount}
                            </span>
                            <button
                              type="button"
                              data-testid={`duct-fitting-plus-${row.kind.toLowerCase()}`}
                              aria-label={`+ ${row.label}`}
                              onClick={() => adjustFittingQty(row.key, row.finalCount, 1)}
                              className="flex h-8 w-8 items-center justify-center rounded-md border border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#34D399] hover:text-[#34D399]"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                            {sourceGrp && (
                              <>
                                <button
                                  type="button"
                                  data-testid={`duct-highlight-fitting-${idx}`}
                                  aria-pressed={isActive}
                                  onClick={() => {
                                    if (isActive) {
                                      onToggleFittingGroupHighlight(null);
                                      onFocusFittingOnCanvas?.(null);
                                    } else {
                                      onToggleFittingGroupHighlight(sourceGrp);
                                      const firstItem = sourceGrp.items[0];
                                      if (firstItem && onFocusFittingOnCanvas) {
                                        onFocusFittingOnCanvas({ group: sourceGrp, item: firstItem });
                                      }
                                    }
                                  }}
                                  title={t.ductHighlightOnCanvasBtn}
                                  aria-label={`${t.ductHighlightOnCanvasBtn} ${row.label}`}
                                  className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors ${
                                    isActive
                                      ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                                      : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#00E5FF] hover:text-[#00E5FF]'
                                  }`}
                                >
                                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                {sourceGrp.items.length > 0 && (
                                  <button
                                    type="button"
                                    data-testid={`duct-expand-fitting-${idx}`}
                                    aria-expanded={isExpanded}
                                    onClick={() =>
                                      setExpandedFittingRowKeys((prev) => ({
                                        ...prev,
                                        [row.key]: !prev[row.key],
                                      }))
                                    }
                                    title={t.fittingsExpandInstances}
                                    aria-label={`${t.fittingsExpandInstances} ${row.label}`}
                                    className={`flex h-8 items-center gap-0.5 rounded-md border px-1.5 text-[10.5px] font-semibold transition-colors ${
                                      isExpanded
                                        ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]'
                                        : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                                    }`}
                                  >
                                    {isExpanded ? (
                                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                                    ) : (
                                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                    )}
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>

                        {/* Expandable per-fitting jump buttons */}
                        {isExpanded && sourceGrp && sourceGrp.items.length > 0 && (
                          <div className="flex flex-wrap gap-1 border-t border-[#243040]/50 bg-[#0B0F14]/70 px-4 py-2">
                            {sourceGrp.items.slice(0, 60).map((fitItem, fitIdx) => {
                              const isFocusedItem =
                                isActive && focusedFittingItemId === fitItem.id;
                              return (
                                <button
                                  key={fitItem.id}
                                  type="button"
                                  data-testid={`duct-fitting-instance-${idx}-${fitIdx}`}
                                  onClick={() => {
                                    onToggleFittingGroupHighlight(sourceGrp);
                                    onFocusFittingOnCanvas?.({ group: sourceGrp, item: fitItem });
                                  }}
                                  className={`font-mono-tabular flex items-center gap-1 rounded border px-2 py-1 text-[10.5px] font-semibold transition-colors ${
                                    isFocusedItem
                                      ? 'border-[#F59E0B] bg-[#F59E0B]/20 text-[#F59E0B]'
                                      : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF] hover:text-[#00E5FF]'
                                  }`}
                                >
                                  <span>#{fitIdx + 1}</span>
                                  {fitItem.sizeTag && (
                                    <span className="text-[9.5px] opacity-80">
                                      {fitItem.sizeTag}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Section 2: Drawn Run Fittings Jump List */}
              {drawnNavItems.length > 0 && (
                <div
                  data-testid="duct-drawn-fittings-section"
                  className="divide-y divide-[#243040]/70 border-t border-[#243040]"
                >
                  <div className="flex items-center justify-between bg-[#0B0F14]/55 px-4 py-2">
                    <span className="text-[11px] font-semibold text-[#CBD5E1]">
                      {t.fittingsDrawnHeading}{' '}
                      <span className="font-mono-tabular text-[#00E5FF]">
                        ({drawnNavItems.length})
                      </span>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        data-testid="duct-drawn-fitting-prev"
                        onClick={() => stepDrawnItem(-1)}
                        className="flex h-6 items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] px-1.5 text-[10.5px] font-semibold text-[#CBD5E1] hover:border-[#00E5FF] hover:text-[#00E5FF]"
                      >
                        <ChevronLeft className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
                        <span>{t.fittingsPrevBtn}</span>
                      </button>
                      <button
                        type="button"
                        data-testid="duct-drawn-fitting-next"
                        onClick={() => stepDrawnItem(1)}
                        className="flex h-6 items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] px-1.5 text-[10.5px] font-semibold text-[#CBD5E1] hover:border-[#00E5FF] hover:text-[#00E5FF]"
                      >
                        <span>{t.fittingsNextBtn}</span>
                        <ChevronRight className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  {drawnNavItems.map((dItem) => {
                    const isFocused = focusedDrawnFittingId === dItem.id;
                    const sysColor = SYSTEM_ACCENTS[dItem.system];
                    return (
                      <div
                        key={dItem.id}
                        data-testid={`duct-drawn-fitting-${dItem.id}`}
                        className={`flex items-center justify-between gap-2 px-4 py-2 transition-colors ${
                          isFocused ? 'bg-[#1B2430]' : 'hover:bg-[#1B2430]/40'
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
                              {dItem.title}
                            </span>
                            {dItem.sizeText && (
                              <span
                                dir="ltr"
                                className="font-mono-tabular shrink-0 text-[10.5px] text-[#38BDF8]"
                              >
                                {dItem.sizeText}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[#94A3B8]">
                            <span className="truncate text-[#CBD5E1]">{dItem.runLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular truncate">{dItem.detail}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedDrawnFittingId(dItem.id);
                            onFocusDrawnFittingOnCanvas?.(
                              dItem.measurementItem,
                              dItem.point,
                              dItem.vertexIndex,
                              dItem.segmentIndex
                            );
                          }}
                          className={`flex h-7 shrink-0 items-center gap-1 rounded border px-2 text-[10.5px] font-semibold transition-colors ${
                            isFocused
                              ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                              : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#00E5FF] hover:text-[#00E5FF]'
                          }`}
                        >
                          <Crosshair className="h-3 w-3" aria-hidden="true" />
                          <span>{t.fittingsJumpToBtn}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Empty state when neither CAD groups nor drawn fittings match */}
              {filteredOrderRows.length === 0 && drawnNavItems.length === 0 && (
                <div className="space-y-2 p-6 text-center text-xs text-[#94A3B8]">
                  <p>{t.ductNoFittingsNotice}</p>
                  {(fittingCategory !== 'ALL' || fittingSearchQuery) && (
                    <button
                      type="button"
                      onClick={() => {
                        setFittingCategory('ALL');
                        setFittingSearchQuery('');
                      }}
                      className="rounded-md border border-[#243040] bg-[#131A22] px-3 py-1.5 text-[11px] font-semibold text-[#34D399] hover:border-[#34D399]"
                    >
                      {t.fittingsCatAll}
                    </button>
                  )}
                  {!fittingSearchQuery && fittingCategory === 'ALL' && (
                    <p className="text-[11px] text-[#64748B]">{t.ductSymbolMatchPrompt}</p>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* TAB 4: UNIFIED PURCHASE ORDER (GI Sheets by Gauge + Drawn Runs + Consumables + Custom Items) */}
        {activeTab === 'ORDER' && (
          <div
            data-testid="duct-order-panel"
            className="flex-1 space-y-3.5 overflow-y-auto p-3.5 sm:p-4"
          >
            {/* Compact Sources & Active Guideline Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#243040] bg-[#0B0F14]/85 px-3 py-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-medium text-[#94A3B8] me-1">
                  {t.ductSourcesHeader}:
                </span>
                <button
                  type="button"
                  data-testid="duct-order-source-cad"
                  aria-pressed={includeCadLayersInOrder}
                  onClick={() => setIncludeCadLayersInOrder((v) => !v)}
                  className={`flex min-h-[28px] items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    includeCadLayersInOrder
                      ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#F59E0B]'
                      : 'border-[#243040] bg-[#131A22] text-[#94A3B8]'
                  }`}
                >
                  {includeCadLayersInOrder && <Check className="h-3 w-3" />}
                  <span>{t.ductIncludeCadLabel}</span>
                </button>
                <button
                  type="button"
                  data-testid="duct-order-source-drawn"
                  aria-pressed={includeDrawnRunsInOrder}
                  onClick={() => setIncludeDrawnRunsInOrder((v) => !v)}
                  className={`flex min-h-[28px] items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    includeDrawnRunsInOrder
                      ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                      : 'border-[#243040] bg-[#131A22] text-[#94A3B8]'
                  }`}
                >
                  {includeDrawnRunsInOrder && <Check className="h-3 w-3" />}
                  <span>
                    {t.ductIncludeDrawnLabel} ({procurementOrder.totals.drawnRunsCount})
                  </span>
                </button>
              </div>

              <button
                type="button"
                data-testid="duct-guideline-toggle"
                onClick={() => {
                  setActiveTab('GUIDELINE');
                  setCadToolsCollapsed(true);
                }}
                className="flex items-center gap-1.5 rounded-md border border-[#38BDF8]/40 bg-[#131A22] px-2.5 py-1 text-[10.5px] font-semibold text-[#38BDF8] transition-colors hover:border-[#38BDF8] hover:bg-[#38BDF8]/12 whitespace-nowrap"
              >
                <SlidersHorizontal className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{t.ductGuidelineOpenBtn}</span>
                <span dir="ltr" className="font-mono-tabular text-[#94A3B8]">
                  · {activeSheetW.toFixed(2)}×{activeSheetL.toFixed(2)}m
                </span>
              </button>
            </div>

            {/* Section 1: Galvanized Steel Sheets by SMACNA Gauge (Structured Table) */}
            <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/80">
              <div className="flex items-center justify-between border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
                <h3 className="text-xs font-bold text-[#F1F5F9]">{t.ductGiSheetsTitle}</h3>
                {procurementOrder.totals.totalSheets > 0 && (
                  <span className="font-mono-tabular text-[11px] font-bold text-[#38BDF8]" dir="ltr">
                    {procurementOrder.totals.totalSheets} {t.ductSheetCountUnit} ·{' '}
                    {(procurementOrder.totals.totalWeightKg + orderJointingKg).toFixed(1)} kg
                  </span>
                )}
              </div>

              {procurementOrder.giSheetRowsByGauge.length === 0 ? (
                <p className="p-3 text-[11px] leading-relaxed text-[#94A3B8]">
                  {!procurementOrder.calibrated
                    ? t.ductSizeCalibrateHint
                    : t.ductNoOrderItemsNotice}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead className="border-b border-[#243040]/80 bg-[#131A22]/60 text-[10.5px] text-[#94A3B8]">
                      <tr>
                        <th className="px-3 py-1.5 text-start font-medium">{t.ductGuidelineGaugeLabel}</th>
                        <th className="px-2 py-1.5 text-start font-medium">{t.ductTabSizes}</th>
                        <th className="px-2 py-1.5 text-end font-medium">{t.ductSheetCountUnit}</th>
                        <th className="px-3 py-1.5 text-end font-medium">m² · kg</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#243040]/60">
                      {procurementOrder.giSheetRowsByGauge.map((g) => (
                        <tr
                          key={g.gaugeLabel}
                          data-testid={`duct-order-gauge-${g.gaugeLabel.replace(/\s+/g, '-')}`}
                          className="hover:bg-[#1B2430]/40"
                        >
                          <td className="px-3 py-2 align-top whitespace-nowrap" dir="ltr">
                            <span className="font-mono-tabular font-bold text-[#38BDF8]">
                              {g.gaugeLabel}
                            </span>
                            <span className="ms-1 font-mono-tabular text-[10px] text-[#64748B]">
                              ({g.thicknessMm.toFixed(2)}mm)
                            </span>
                          </td>
                          <td className="max-w-[170px] px-2 py-2 align-top font-mono-tabular text-[10.5px] text-[#94A3B8]" dir="ltr">
                            <span className="block truncate">
                              {g.sizesIncluded.length > 0 ? g.sizesIncluded.join(' · ') : '—'}
                            </span>
                          </td>
                          <td className="px-2 py-2 text-end align-top font-mono-tabular font-bold text-[#F1F5F9] whitespace-nowrap">
                            {g.sheetCount}
                          </td>
                          <td className="px-3 py-2 text-end align-top font-mono-tabular text-[10.5px] text-[#94A3B8] whitespace-nowrap" dir="ltr">
                            {g.buyAreaSqM.toFixed(1)} m² ·{' '}
                            <span className="font-semibold text-[#F59E0B]">
                              ~{Math.round(g.weightKg)} kg
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#243040] bg-[#131A22]/80 px-3.5 py-2 text-[11px]">
                    <label className="flex items-center gap-1.5 text-[#94A3B8]">
                      <span>{t.ductJointingWeightLabel}:</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.5"
                        data-testid="duct-order-jointing-kg"
                        value={orderJointingKgStr}
                        onChange={(e) => setOrderJointingKgStr(e.target.value)}
                        className="font-mono-tabular w-16 rounded border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-end text-[11px] font-bold text-[#34D399] outline-none focus:border-[#34D399]"
                      />
                    </label>
                    <div className="font-mono-tabular flex items-center gap-2 text-[#CBD5E1]" dir="ltr">
                      <span>
                        {t.ductNetWeightLabel}:{' '}
                        <strong className="text-[#F59E0B]">
                          {procurementOrder.totals.totalWeightKg.toFixed(1)} kg
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {t.ductTotalWeightLabel}:{' '}
                        <strong className="text-[#34D399]" data-testid="duct-order-total-kg">
                          {(procurementOrder.totals.totalWeightKg + orderJointingKg).toFixed(1)} kg
                        </strong>
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </section>

            {/* Flex Duct summary card if applicable */}
            {procurementOrder.flexTotalMeters > 0 && (
              <div className="flex items-center justify-between rounded-xl border border-[#A78BFA]/40 bg-[#A78BFA]/10 px-3 py-2 text-xs">
                <span className="font-semibold text-[#C4B5FD]">{t.ductFlexBoxesLabel}</span>
                <span className="font-mono-tabular font-bold text-[#F1F5F9]">
                  {procurementOrder.flexTotalMeters.toFixed(1)} m · {procurementOrder.flexBoxes10mCount} box
                </span>
              </div>
            )}

            {/* Section 2: User Drawn Smart Duct Runs — Option Groups, Smart Naming & Export Status */}
            <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/80">
              {/* Header Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  <FolderKanban className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                  <h3 className="truncate text-xs font-bold text-[#F1F5F9]">
                    {t.ductDrawnRunsTitle}
                  </h3>
                  <span
                    data-testid="duct-order-drawn-progress-badge"
                    className="font-mono-tabular shrink-0 text-[10.5px] font-medium text-[#94A3B8]"
                  >
                    · {t.ductExportProgressLabel(exportProgress.exported, exportProgress.total)}
                  </span>
                </div>

                {drawnRunRows.length > 0 && (
                  <button
                    type="button"
                    data-testid="duct-order-smart-name-toggle"
                    aria-expanded={smartNamingOpen}
                    onClick={() => setSmartNamingOpen((v) => !v)}
                    className={`flex min-h-[36px] items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[28px] sm:px-2 sm:text-[10.5px] ${
                      smartNamingOpen
                        ? 'border-[#A78BFA] bg-[#A78BFA]/20 text-[#C4B5FD]'
                        : 'border-[#A78BFA]/45 bg-[#A78BFA]/12 text-[#C4B5FD] hover:bg-[#A78BFA]/20'
                    }`}
                  >
                    <Wand2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t.ductSmartNameGroupsBtn}</span>
                  </button>
                )}
              </div>

              {orderActionNotice && (
                <div
                  data-testid="duct-order-action-notice"
                  className="border-b border-[#34D399]/35 bg-[#34D399]/12 px-3 py-1.5 text-[11px] font-medium text-[#34D399]"
                >
                  {orderActionNotice}
                </div>
              )}

              {/* Smart Auto-Name All Groups Panel */}
              {smartNamingOpen && drawnRunRows.length > 0 && (
                <div
                  data-testid="duct-order-smart-name-panel"
                  className="space-y-2 border-b border-[#A78BFA]/35 bg-[#131A22]/95 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#C4B5FD]">
                      {t.ductSmartNameGroupsTitle}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSmartNamingOpen(false)}
                      aria-label={t.cancel}
                      className="text-[#94A3B8] hover:text-[#F1F5F9]"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'AUTO_SMART', label: t.ductSmartStrategyAuto },
                        { id: 'SYSTEM_SIZE', label: t.ductSmartStrategySysSize },
                        { id: 'SPLIT_OWN', label: t.ductSmartStrategySplitOwn },
                        { id: 'CUSTOM_PREFIX', label: t.ductSmartStrategyPrefix },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        data-testid={`duct-order-smart-strategy-${st.id.toLowerCase()}`}
                        aria-pressed={smartStrategy === st.id}
                        onClick={() => setSmartStrategy(st.id)}
                        className={`min-h-[38px] rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors sm:min-h-[30px] sm:text-[10.5px] ${
                          smartStrategy === st.id
                            ? 'border-[#A78BFA] bg-[#A78BFA] text-[#0B0F14]'
                            : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#A78BFA]/50'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  {smartStrategy === 'CUSTOM_PREFIX' && (
                    <input
                      type="text"
                      dir="auto"
                      data-testid="duct-order-smart-prefix-input"
                      value={smartCustomPrefix}
                      onChange={(e) => setSmartCustomPrefix(e.target.value)}
                      placeholder={t.ductSmartPrefixPlaceholder}
                      className="min-h-[40px] w-full rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#A78BFA] sm:min-h-[32px] sm:text-xs"
                    />
                  )}

                  {(() => {
                    const previewAssignments = generateSmartOptionGroupAssignments({
                      runs: drawnRunRows,
                      strategy: smartStrategy,
                      customPrefix: smartCustomPrefix,
                      language,
                    });
                    const uniqueNames = Array.from(
                      new Set(previewAssignments.map((a) => a.optionGroup))
                    );
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span className="min-w-0 flex-1 truncate text-[10.5px] text-[#94A3B8]">
                          {uniqueNames.slice(0, 3).join(' · ')}
                          {uniqueNames.length > 3 ? ` (+${uniqueNames.length - 3})` : ''}
                        </span>
                        <button
                          type="button"
                          data-testid="duct-order-smart-name-apply"
                          onClick={handleApplySmartNaming}
                          className="flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg bg-[#A78BFA] px-3 py-1 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#C4B5FD] sm:min-h-[32px]"
                        >
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{t.ductApplySmartNamesBtn}</span>
                        </button>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Streamlined Status Filter + Selection & Batch Strip */}
              {drawnRunRows.length > 0 && (
                <div className="space-y-2 border-b border-[#243040] bg-[#0B0F14]/90 px-3 py-2.5">
                  {/* Thin Progress Bar */}
                  <div className="h-1 w-full overflow-hidden rounded-full bg-[#1B2430]">
                    <div
                      className="h-full rounded-full bg-[#34D399] transition-all duration-300"
                      style={{ width: `${exportProgress.percentExported}%` }}
                    />
                  </div>

                  {/* Row 1: Segmented Status Filter + Remaining Switch */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-lg border border-[#243040] bg-[#131A22] p-0.5 text-[10.5px]">
                      <button
                        type="button"
                        data-testid="duct-order-status-filter-all"
                        aria-pressed={exportStatusFilter === 'ALL'}
                        onClick={() => setExportStatusFilter('ALL')}
                        className={`rounded-md px-2 py-1 font-semibold transition-colors whitespace-nowrap ${
                          exportStatusFilter === 'ALL'
                            ? 'bg-[#1B2430] text-[#00E5FF]'
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {t.ductExportStatusAll} ({exportProgress.total})
                      </button>
                      <button
                        type="button"
                        data-testid="duct-order-status-filter-pending"
                        aria-pressed={exportStatusFilter === 'PENDING'}
                        onClick={() => setExportStatusFilter('PENDING')}
                        className={`rounded-md px-2 py-1 font-semibold transition-colors whitespace-nowrap ${
                          exportStatusFilter === 'PENDING'
                            ? 'bg-[#F59E0B]/18 text-[#F59E0B]'
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {t.ductExportStatusPending} ({exportProgress.pending})
                      </button>
                      <button
                        type="button"
                        data-testid="duct-order-status-filter-exported"
                        aria-pressed={exportStatusFilter === 'EXPORTED'}
                        onClick={() => setExportStatusFilter('EXPORTED')}
                        className={`rounded-md px-2 py-1 font-semibold transition-colors whitespace-nowrap ${
                          exportStatusFilter === 'EXPORTED'
                            ? 'bg-[#34D399]/18 text-[#34D399]'
                            : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {t.ductExportStatusExported} ({exportProgress.exported})
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="duct-order-only-pending-toggle"
                        aria-pressed={onlyPendingInOrder}
                        onClick={() => setOnlyPendingInOrder((v) => !v)}
                        className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                          onlyPendingInOrder
                            ? 'border-[#F59E0B] bg-[#F59E0B] text-[#0B0F14]'
                            : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#F59E0B]/50'
                        }`}
                      >
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>{t.ductOrderRemainingOnlyBtn}</span>
                      </button>

                      {exportProgress.exported > 0 && (
                        <button
                          type="button"
                          data-testid="duct-order-reset-all-pending"
                          onClick={() => {
                            const exportedIds = drawnRunRows
                              .filter((r) => r.exportStatus === 'EXPORTED')
                              .map((r) => r.id);
                            markRunsExportStatus(exportedIds, 'PENDING', true);
                          }}
                          title={t.ductResetAllPendingBtn}
                          className="flex items-center gap-1 rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-[10.5px] font-medium text-[#94A3B8] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] whitespace-nowrap"
                        >
                          <RotateCcw className="h-3 w-3 shrink-0" aria-hidden="true" />
                          <span>{t.ductResetAllPendingBtn}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Row 2: Export Selection Links + Batch Done Actions */}
                  <div
                    data-testid="duct-order-selection-bar"
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-[#243040]/70 pt-2 text-[10.5px]"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        data-testid="duct-order-selected-count"
                        className="font-mono-tabular font-semibold text-[#00E5FF]"
                      >
                        {t.ductExportSelectedCountLabel(
                          includedDrawnRunRows.length,
                          drawnRunRows.length
                        )}
                      </span>
                      <span className="text-[#334155]" aria-hidden="true">·</span>
                      <button
                        type="button"
                        data-testid="duct-order-select-all"
                        onClick={handleSelectExportDrawnAll}
                        className="font-semibold text-[#CBD5E1] hover:text-[#00E5FF] hover:underline whitespace-nowrap"
                      >
                        {t.ductExportSelectAllBtn}
                      </button>
                      <span className="text-[#475569]" aria-hidden="true">·</span>
                      <button
                        type="button"
                        data-testid="duct-order-select-none"
                        onClick={handleSelectExportDrawnNone}
                        className="font-semibold text-[#94A3B8] hover:text-[#FB7185] hover:underline whitespace-nowrap"
                      >
                        {t.ductExportSelectNoneBtn}
                      </button>
                      <span className="text-[#475569]" aria-hidden="true">·</span>
                      <button
                        type="button"
                        data-testid="duct-order-select-not-done"
                        onClick={handleSelectExportDrawnNotDone}
                        className="font-semibold text-[#F59E0B] hover:underline whitespace-nowrap"
                      >
                        {t.ductExportSelectNotDoneBtn}
                      </button>
                      <span className="text-[#475569]" aria-hidden="true">·</span>
                      <button
                        type="button"
                        data-testid="duct-order-select-done"
                        onClick={handleSelectExportDrawnDone}
                        className="font-semibold text-[#34D399] hover:underline whitespace-nowrap"
                      >
                        {t.ductExportSelectDoneBtn}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="duct-order-mark-selected-done"
                        disabled={includedDrawnRunRows.length === 0}
                        onClick={() =>
                          markRunsExportStatus(
                            includedDrawnRunRows.map((r) => r.id),
                            'EXPORTED',
                            false
                          )
                        }
                        className="rounded-md border border-[#34D399]/45 bg-[#34D399]/12 px-2 py-0.5 text-[10px] font-semibold text-[#34D399] hover:bg-[#34D399]/22 disabled:opacity-40"
                      >
                        {t.ductMarkSelectedDoneBtn}
                      </button>
                      <button
                        type="button"
                        data-testid="duct-order-mark-selected-pending"
                        disabled={includedDrawnRunRows.length === 0}
                        onClick={() =>
                          markRunsExportStatus(
                            includedDrawnRunRows.map((r) => r.id),
                            'PENDING',
                            true
                          )
                        }
                        className="rounded-md border border-[#F59E0B]/45 bg-[#F59E0B]/12 px-2 py-0.5 text-[10px] font-semibold text-[#F59E0B] hover:bg-[#F59E0B]/22 disabled:opacity-40"
                      >
                        {t.ductMarkSelectedNotDoneBtn}
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {drawnRunRows.length === 0 ? (
                <p className="p-3 text-[11px] leading-relaxed text-[#94A3B8]">
                  {t.ductNoDrawnRunsNotice}
                </p>
              ) : optionGroups.length === 0 ? (
                <p className="p-3 text-[11px] leading-relaxed text-[#94A3B8]">
                  {t.ductExportedFilterEmptyNotice}
                </p>
              ) : (
                <div className="space-y-2 p-2.5">
                  {optionGroups.map((grp) => {
                    const isGroupCollapsed = Boolean(collapsedGroupKeys[grp.groupKey]);
                    const isRenaming = editingGroupKey === grp.groupKey;
                    const allGroupDone = grp.runsCount > 0 && grp.pendingCount === 0;

                    return (
                      <div
                        key={grp.groupKey}
                        data-testid={`duct-order-group-${grp.groupKey}`}
                        className="overflow-hidden rounded-lg border border-[#243040] bg-[#131A22]/70"
                      >
                        {/* Option Group Header (2-row responsive so full group name is readable on mobile & desktop) */}
                        <div className="border-b border-[#243040]/80 bg-[#1B2430]/70 px-2.5 py-2">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-1 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={grp.allIncluded}
                                ref={(el) => {
                                  if (el) el.indeterminate = grp.someIncluded;
                                }}
                                onChange={() => toggleGroupIncluded(grp)}
                                aria-label={grp.groupName}
                                className="h-4 w-4 shrink-0 cursor-pointer accent-[#00E5FF]"
                              />

                              {isRenaming ? (
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    commitGroupRename(grp);
                                  }}
                                  className="flex min-w-0 flex-1 items-center gap-1"
                                >
                                  <input
                                    type="text"
                                    dir="auto"
                                    autoFocus
                                    data-testid={`duct-order-group-rename-input-${grp.groupKey}`}
                                    value={editingGroupName}
                                    placeholder={t.ductRenameGroupPlaceholder}
                                    onChange={(e) => setEditingGroupName(e.target.value)}
                                    onBlur={() => commitGroupRename(grp)}
                                    className="min-h-[36px] min-w-0 flex-1 rounded border border-[#00E5FF] bg-[#0B0F14] px-2 py-0.5 text-xs font-semibold text-[#F1F5F9] outline-none sm:min-h-[26px]"
                                  />
                                </form>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingGroupKey(grp.groupKey);
                                    setEditingGroupName(grp.groupName);
                                  }}
                                  className="flex min-w-0 flex-1 items-center gap-1.5 text-start hover:text-[#00E5FF]"
                                  title={`${grp.groupName} (${t.renameAction})`}
                                >
                                  <span
                                    dir="auto"
                                    data-testid={`duct-order-group-name-${grp.groupKey}`}
                                    className="truncate text-xs font-bold text-[#F1F5F9]"
                                  >
                                    {grp.groupName}
                                  </span>
                                  <Pencil
                                    className="h-3 w-3 shrink-0 text-[#94A3B8]"
                                    aria-hidden="true"
                                  />
                                </button>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                data-testid={`duct-order-group-status-${grp.groupKey}`}
                                title={
                                  allGroupDone
                                    ? t.ductResetGroupPendingBtn
                                    : t.ductMarkGroupDoneBtn
                                }
                                aria-label={
                                  allGroupDone
                                    ? t.ductResetGroupPendingBtn
                                    : t.ductMarkGroupDoneBtn
                                }
                                onClick={() =>
                                  markRunsExportStatus(
                                    grp.runs.map((r) => r.id),
                                    allGroupDone ? 'PENDING' : 'EXPORTED',
                                    true
                                  )
                                }
                                className={`flex min-h-[34px] min-w-[34px] items-center justify-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors sm:min-h-[26px] sm:min-w-[26px] ${
                                  allGroupDone
                                    ? 'border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399] hover:bg-[#34D399]/25'
                                    : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#34D399] hover:text-[#34D399]'
                                }`}
                              >
                                {allGroupDone ? (
                                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>

                              <button
                                type="button"
                                aria-label={isGroupCollapsed ? 'Expand group' : 'Collapse group'}
                                onClick={() =>
                                  setCollapsedGroupKeys((prev) => ({
                                    ...prev,
                                    [grp.groupKey]: !prev[grp.groupKey],
                                  }))
                                }
                                className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded text-[#94A3B8] hover:text-[#F1F5F9] sm:min-h-[26px] sm:min-w-[26px]"
                              >
                                {isGroupCollapsed ? (
                                  <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                                ) : (
                                  <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="mt-1 flex flex-wrap items-center justify-between gap-1.5 ps-6 text-[10.5px]">
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono-tabular font-medium text-[#94A3B8]">
                                {grp.runsCount}{' '}
                                {language === 'ar' ? 'خط' : grp.runsCount === 1 ? 'line' : 'lines'}
                              </span>
                              <span className="text-[#334155]" aria-hidden="true">·</span>
                              <span
                                className={`font-semibold ${
                                  allGroupDone
                                    ? 'text-[#34D399]'
                                    : grp.exportedCount > 0
                                      ? 'text-[#7DD3FC]'
                                      : 'text-[#F59E0B]'
                                }`}
                              >
                                {allGroupDone
                                  ? t.ductExportStatusDoneBadge
                                  : `${grp.pendingCount} ${t.ductExportStatusPendingBadge}`}
                              </span>
                            </div>
                            <span
                              dir="ltr"
                              className="font-mono-tabular font-bold text-[#F59E0B]"
                            >
                              {grp.totalBuyMeters.toFixed(2)} m · {grp.totalBuyAreaSqM.toFixed(1)} m²
                              {grp.totalWeightKg > 0 ? ` · ~${Math.round(grp.totalWeightKg)} kg` : ''}
                              {grp.totalFittings > 0 ? ` · ${grp.totalFittings} fit` : ''}
                            </span>
                          </div>
                        </div>

                        {/* Lines inside Option Group */}
                        {!isGroupCollapsed && (
                          <div className="divide-y divide-[#243040]/70 bg-[#0B0F14]/55">
                            {grp.runs.map((run) => {
                              const sysColor = SYSTEM_ACCENTS[run.system];
                              const itemRef = drawnItemById.get(run.id);
                              const hasSegBreakdown =
                                run.segments &&
                                (run.segments.length > 1 ||
                                  run.segments.some((s) => s.name || s.info || s.hasOverride));
                              const hasPointDetails = run.pointDetails && run.pointDetails.length > 0;
                              const canInlineEdit = Boolean(itemRef && onUpdateDuctMeasurement);
                              const canExpandDetails = Boolean(
                                canInlineEdit || hasSegBreakdown || hasPointDetails
                              );
                              const isRunExpanded = Boolean(expandedDrawnRunIds[run.id]);
                              const ptsCount =
                                itemRef?.points.length ??
                                Math.max(2, (run.segments?.length ?? 0) + 1);
                              const segsCount = run.segments?.length ?? Math.max(1, ptsCount - 1);
                              const isExported = run.exportStatus === 'EXPORTED';

                              return (
                                <div
                                  key={run.id}
                                  data-testid={`duct-order-drawn-run-${run.id}`}
                                  className={`px-2.5 py-2 transition-opacity ${
                                    run.included ? 'opacity-100' : 'opacity-45'
                                  }`}
                                >
                                  <div className="flex items-start gap-2">
                                    <input
                                      type="checkbox"
                                      data-testid={`duct-order-run-check-${run.id}`}
                                      checked={run.included}
                                      onChange={() => toggleDrawnRunIncluded(run.id)}
                                      aria-label={run.label}
                                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#00E5FF]"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (!canExpandDetails) return;
                                          setExpandedDrawnRunIds((prev) => ({
                                            ...prev,
                                            [run.id]: !prev[run.id],
                                          }));
                                        }}
                                        className="w-full text-start"
                                      >
                                        <div className="flex flex-wrap items-center gap-1.5">
                                          <span
                                            className="h-2 w-2 shrink-0 rounded-full"
                                            style={{ backgroundColor: sysColor }}
                                          />
                                          <span className="font-mono-tabular shrink-0 rounded bg-[#1B2430] px-1 py-0 text-[10px] font-bold text-[#F59E0B]">
                                            #{run.lineNumber}
                                          </span>
                                          <span
                                            dir="auto"
                                            className="truncate text-xs font-semibold text-[#F1F5F9]"
                                          >
                                            {run.mainLineName || run.label}
                                          </span>
                                        </div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] text-[#94A3B8]">
                                          <span
                                            dir="ltr"
                                            className="font-mono-tabular text-[#CBD5E1]"
                                          >
                                            {run.sizeText}
                                          </span>
                                          {run.elevationMm !== undefined && (
                                            <span dir="ltr" className="font-mono-tabular">
                                              EL:{run.elevationMm}
                                            </span>
                                          )}
                                          {run.gaugeLabel !== '—' && (
                                            <span
                                              dir="ltr"
                                              className="font-mono-tabular text-[#38BDF8]"
                                            >
                                              {run.gaugeLabel}
                                            </span>
                                          )}
                                          {run.eventsSummary && (
                                            <span className="truncate text-[#34D399]">
                                              {run.eventsSummary}
                                            </span>
                                          )}
                                        </div>
                                      </button>

                                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                                        <button
                                          type="button"
                                          data-testid={`duct-order-run-status-${run.id}`}
                                          onClick={() =>
                                            markRunsExportStatus(
                                              [run.id],
                                              isExported ? 'PENDING' : 'EXPORTED',
                                              true
                                            )
                                          }
                                          title={
                                            isExported
                                              ? t.ductResetPendingBtn
                                              : t.ductMarkExportedBtn
                                          }
                                          className={`inline-flex min-h-[28px] items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold transition-colors sm:min-h-[22px] ${
                                            isExported
                                              ? 'border-[#34D399]/50 bg-[#34D399]/18 text-[#34D399]'
                                              : 'border-[#F59E0B]/45 bg-[#F59E0B]/15 text-[#F59E0B]'
                                          }`}
                                        >
                                          {isExported ? (
                                            <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                                          ) : (
                                            <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                                          )}
                                          <span>
                                            {isExported
                                              ? t.ductExportStatusDoneBadge
                                              : t.ductExportStatusPendingBadge}
                                          </span>
                                        </button>

                                        {allOptionGroupNames.length > 0 && (
                                          <select
                                            data-testid={`duct-order-run-group-select-${run.id}`}
                                            aria-label={`${t.ductMoveToGroupLabel} ${run.label}`}
                                            value={run.optionGroup}
                                            onChange={(e) =>
                                              applyBatchDuctUpdates(
                                                [
                                                  {
                                                    id: run.id,
                                                    patch: { optionGroup: e.target.value },
                                                  },
                                                ],
                                                true
                                              )
                                            }
                                            className="min-h-[28px] max-w-[165px] rounded border border-[#243040] bg-[#131A22] px-1.5 py-0 text-[10px] font-medium text-[#7DD3FC] outline-none focus:border-[#38BDF8] sm:min-h-[22px]"
                                          >
                                            {allOptionGroupNames.map((gName) => (
                                              <option key={gName} value={gName}>
                                                {gName}
                                              </option>
                                            ))}
                                          </select>
                                        )}

                                        {canExpandDetails && (
                                          <button
                                            type="button"
                                            data-testid={`duct-order-expand-${run.id}`}
                                            aria-expanded={isRunExpanded}
                                            onClick={() =>
                                              setExpandedDrawnRunIds((prev) => ({
                                                ...prev,
                                                [run.id]: !prev[run.id],
                                              }))
                                            }
                                            className="inline-flex min-h-[28px] items-center gap-1 whitespace-nowrap rounded border border-[#243040]/80 bg-[#131A22] px-1.5 py-0.5 text-[10px] font-semibold text-[#00E5FF] hover:border-[#00E5FF]/50 hover:text-[#7DD3FC] sm:min-h-[22px]"
                                          >
                                            {canInlineEdit && (
                                              <Pencil className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                                            )}
                                            <span>
                                              {canInlineEdit ? `${t.ductEditLineBtn} · ` : ''}
                                              {t.quantitiesExpandSummary(
                                                ptsCount,
                                                segsCount,
                                                run.fittingsCount
                                              )}
                                            </span>
                                            {isRunExpanded ? (
                                              <ChevronUp className="h-3 w-3 shrink-0" aria-hidden="true" />
                                            ) : (
                                              <ChevronDown className="h-3 w-3 shrink-0" aria-hidden="true" />
                                            )}
                                          </button>
                                        )}
                                      </div>
                                    </div>

                                    <div className="shrink-0 text-end" dir="ltr">
                                      <div className="font-mono-tabular text-xs font-bold text-[#F59E0B]">
                                        {run.buyLengthMeters > 0
                                          ? `${run.buyLengthMeters.toFixed(2)} m`
                                          : '—'}
                                      </div>
                                      <div className="font-mono-tabular text-[10px] text-[#94A3B8]">
                                        {run.buyAreaSqM > 0 ? `${run.buyAreaSqM.toFixed(1)} m²` : ''}
                                        {(run.buyWeightKg ?? 0) > 0
                                          ? ` · ~${(run.buyWeightKg ?? 0).toFixed(1)} kg`
                                          : ''}
                                        {run.stickCount > 0 ? ` · ${run.stickCount} pcs` : ''}
                                      </div>
                                    </div>

                                    <div className="flex shrink-0 items-center gap-1">
                                      {itemRef && onOpenQuantitiesForRun && (
                                        <button
                                          type="button"
                                          data-testid={`duct-order-open-quantities-${run.id}`}
                                          onClick={() => onOpenQuantitiesForRun(itemRef)}
                                          title={t.quantitiesTitle}
                                          aria-label={`${t.quantitiesTitle} ${run.label}`}
                                          className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md border border-[#243040] bg-[#131A22] text-[#94A3B8] hover:border-[#F59E0B] hover:text-[#F59E0B] sm:h-7 sm:min-h-0 sm:w-7 sm:min-w-0"
                                        >
                                          <TableProperties
                                            className="h-3.5 w-3.5"
                                            aria-hidden="true"
                                          />
                                        </button>
                                      )}
                                      {itemRef && onSelectMeasurement && (
                                        <button
                                          type="button"
                                          onClick={() => onSelectMeasurement(itemRef)}
                                          title={t.ductJumpToRunBtn}
                                          aria-label={`${t.ductJumpToRunBtn} ${run.label}`}
                                          className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-md border border-[#243040] bg-[#131A22] text-[#94A3B8] hover:border-[#00E5FF] hover:text-[#00E5FF] sm:h-7 sm:min-h-0 sm:w-7 sm:min-w-0"
                                        >
                                          <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  {canExpandDetails && isRunExpanded && (
                                    <div
                                      data-testid={`duct-order-details-${run.id}`}
                                      className="mt-2 space-y-2 border-t border-[#243040]/70 pt-2"
                                    >
                                      {canInlineEdit && itemRef ? (
                                        <DuctMainLineExpandedEditor
                                          item={itemRef}
                                          language={language}
                                          calibration={calibration}
                                          pageWidthPx={pageWidthPx}
                                          pageHeightPx={pageHeightPx}
                                          dimUnit={ductDimUnit}
                                          onUpdateDuctMeasurement={onUpdateDuctMeasurement}
                                          onAutoFillDuctSegmentFromCad={
                                            onAutoFillDuctSegmentFromCad
                                          }
                                          onStartPickLeaderForSegment={
                                            onStartPickLeaderForSegment
                                          }
                                          onOpenEditDuctSpecs={onOpenEditDuctSpecs}
                                          onDeleteRun={onDeleteMeasurement}
                                          testIdPrefix="duct-order-edit"
                                        />
                                      ) : (
                                        <>
                                          {hasSegBreakdown && (
                                            <div className="space-y-1">
                                              {run.segments.map((seg) => (
                                                <div
                                                  key={seg.segmentIndex}
                                                  data-testid={`duct-order-seg-row-${run.id}-${seg.segmentIndex}`}
                                                  className="flex items-center justify-between gap-2 text-[10px]"
                                                >
                                                  <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center gap-x-1.5">
                                                      <span className="font-mono-tabular font-bold text-[#F59E0B]">
                                                        S{seg.segmentIndex + 1}
                                                      </span>
                                                      {seg.name && (
                                                        <span className="truncate font-semibold text-[#F1F5F9]">
                                                          {seg.name}
                                                        </span>
                                                      )}
                                                      <span
                                                        dir="ltr"
                                                        className="font-mono-tabular text-[#CBD5E1]"
                                                      >
                                                        {seg.sizeText}
                                                      </span>
                                                      {seg.gaugeLabel !== '—' && (
                                                        <span
                                                          dir="ltr"
                                                          className="font-mono-tabular text-[#38BDF8]"
                                                        >
                                                          · {seg.gaugeLabel}
                                                        </span>
                                                      )}
                                                    </div>
                                                    {seg.info && (
                                                      <p className="truncate text-[9.5px] text-[#94A3B8]">
                                                        {seg.info}
                                                      </p>
                                                    )}
                                                  </div>
                                                  <div
                                                    dir="ltr"
                                                    className="shrink-0 text-end font-mono-tabular text-[#94A3B8]"
                                                  >
                                                    <span className="text-[#CBD5E1]">
                                                      {seg.buyLengthMeters.toFixed(2)}m
                                                    </span>
                                                    {seg.buyAreaSqM > 0 && (
                                                      <span>
                                                        {' '}
                                                        · {seg.buyAreaSqM.toFixed(2)}m²
                                                      </span>
                                                    )}
                                                  </div>
                                                </div>
                                              ))}
                                            </div>
                                          )}

                                          {hasPointDetails && (
                                            <div className="space-y-1 border-t border-[#243040]/70 pt-1.5">
                                              <div className="text-[9.5px] font-semibold text-[#6EE7B7]">
                                                {t.ductOrderPointsFittingsLabel} (
                                                {run.pointDetails.length})
                                              </div>
                                              {run.pointDetails.map((pt) => (
                                                <div
                                                  key={pt.vertexIndex}
                                                  data-testid={`duct-order-pt-row-${run.id}-${pt.vertexIndex}`}
                                                  className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[10px]"
                                                >
                                                  <span className="font-mono-tabular font-bold text-[#00E5FF]">
                                                    P{pt.vertexIndex + 1}
                                                  </span>
                                                  <span className="font-semibold text-[#F1F5F9]">
                                                    {pt.label}
                                                  </span>
                                                  {pt.detail && (
                                                    <span
                                                      dir="ltr"
                                                      className="font-mono-tabular text-[#34D399]"
                                                    >
                                                      · {pt.detail}
                                                    </span>
                                                  )}
                                                  {pt.downstreamElevationMm !== undefined && (
                                                    <span
                                                      dir="ltr"
                                                      className="font-mono-tabular text-[#38BDF8]"
                                                    >
                                                      · ΔEL:{pt.downstreamElevationMm}
                                                    </span>
                                                  )}
                                                  {pt.downstreamCfm !== undefined &&
                                                    pt.downstreamCfm > 0 && (
                                                      <span
                                                        dir="ltr"
                                                        className="font-mono-tabular text-[#A78BFA]"
                                                      >
                                                        · {pt.downstreamCfm} CFM
                                                      </span>
                                                    )}
                                                  {pt.note && (
                                                    <span dir="auto" className="text-[#94A3B8]">
                                                      · {pt.note}
                                                    </span>
                                                  )}
                                                </div>
                                              ))}
                                            </div>
                                          )}
                                        </>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Section 3: Insulation, Hangers & Mounting Consumables */}
            <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/75">
              <div className="border-b border-[#243040] bg-[#131A22] px-3 py-2">
                <h3 className="text-xs font-bold text-[#F1F5F9]">{t.ductConsumablesTitle}</h3>
              </div>

              <div className="space-y-2.5 p-3 text-xs">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    data-testid="duct-toggle-insulation"
                    aria-pressed={includeInsulation}
                    onClick={() => setIncludeInsulation((v) => !v)}
                    className={`flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      includeInsulation
                        ? 'border-[#34D399] bg-[#34D399]/15 text-[#34D399]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8]'
                    }`}
                  >
                    {includeInsulation && <Check className="h-3 w-3" />}
                    <span>{t.ductToggleInsulation}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="duct-toggle-hangers"
                    aria-pressed={includeHangersAndFlanges}
                    onClick={() => setIncludeHangersAndFlanges((v) => !v)}
                    className={`flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      includeHangersAndFlanges
                        ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#F59E0B]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8]'
                    }`}
                  >
                    {includeHangersAndFlanges && <Check className="h-3 w-3" />}
                    <span>{t.ductToggleHangers}</span>
                  </button>
                </div>

                {includeHangersAndFlanges && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[#243040] bg-[#131A22] px-2.5 py-1.5">
                    <span className="text-[11px] text-[#94A3B8]">{t.ductHangerSpacingLabel}</span>
                    <div className="flex items-center gap-1">
                      {HANGER_SPACING_OPTIONS_M.map((sp) => (
                        <button
                          key={sp}
                          type="button"
                          onClick={() => setHangerSpacingMeters(sp)}
                          className={`font-mono-tabular rounded px-2 py-0.5 text-[11px] font-semibold ${
                            hangerSpacingMeters === sp
                              ? 'bg-[#F59E0B] text-[#0B0F14]'
                              : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                          }`}
                        >
                          {sp}m
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {procurementOrder.accessories.insulationSqM > 0 && (
                    <div className="rounded-lg border border-[#243040] bg-[#131A22] p-2">
                      <span className="block text-[10px] text-[#94A3B8]">
                        {t.ductToggleInsulation}
                      </span>
                      <span className="font-mono-tabular text-xs font-bold text-[#34D399]">
                        {procurementOrder.accessories.insulationSqM.toFixed(1)} m²
                      </span>
                    </div>
                  )}
                  {procurementOrder.accessories.hangerSetsCount > 0 && (
                    <div className="rounded-lg border border-[#243040] bg-[#131A22] p-2">
                      <span className="block text-[10px] text-[#94A3B8]">
                        {t.ductHangerSetsLabel}
                      </span>
                      <span className="font-mono-tabular text-xs font-bold text-[#F1F5F9]">
                        {procurementOrder.accessories.hangerSetsCount} sets ·{' '}
                        {procurementOrder.accessories.threadedRodMeters}m rod
                      </span>
                    </div>
                  )}
                  {procurementOrder.accessories.flangeCornersCount > 0 && (
                    <div className="rounded-lg border border-[#243040] bg-[#131A22] p-2">
                      <span className="block text-[10px] text-[#94A3B8]">
                        {t.ductFlangeCornersLabel}
                      </span>
                      <span className="font-mono-tabular text-xs font-bold text-[#F1F5F9]">
                        {procurementOrder.accessories.flangeCornersCount} pcs
                      </span>
                    </div>
                  )}
                  {(procurementOrder.accessories.sealantTubesCount > 0 ||
                    procurementOrder.accessories.foilTapeRollsCount > 0) && (
                    <div className="rounded-lg border border-[#243040] bg-[#131A22] p-2">
                      <span className="block text-[10px] text-[#94A3B8]">
                        {t.ductSealantTubesLabel} / {t.ductFoilTapeLabel}
                      </span>
                      <span className="font-mono-tabular text-xs font-bold text-[#F1F5F9]">
                        {procurementOrder.accessories.sealantTubesCount} +{' '}
                        {procurementOrder.accessories.foilTapeRollsCount}
                      </span>
                    </div>
                  )}
                </div>

                {/* Custom items & Calculator Takeoff list + inline quick adder */}
                {customItems.length > 0 && (
                  <div className="divide-y divide-[#243040] rounded-lg border border-[#243040] bg-[#131A22]">
                    {procurementOrder.calculatorTakeoffTotals.itemsCount > 0 && (
                      <div
                        data-testid="duct-order-calc-rollup"
                        className="flex flex-wrap items-center justify-between gap-2 bg-[#0B0F14]/70 px-2.5 py-1.5 text-[10.5px]"
                      >
                        <span className="font-semibold text-[#00E5FF]">
                          {t.ductCalcTakeoffSourceTag} ({procurementOrder.calculatorTakeoffTotals.itemsCount})
                        </span>
                        <span dir="ltr" className="font-mono-tabular text-[#CBD5E1]">
                          {procurementOrder.calculatorTakeoffTotals.totalAreaSqM.toFixed(2)} m² ·{' '}
                          {procurementOrder.calculatorTakeoffTotals.totalWeightKg.toFixed(1)} kg ·{' '}
                          {procurementOrder.calculatorTakeoffTotals.totalSheets} {t.ductSheetCountUnit}
                        </span>
                      </div>
                    )}
                    {customItems.map((ci) => (
                      <div
                        key={ci.id}
                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-medium text-[#F1F5F9]">{ci.name}</span>
                            {ci.source === 'CALCULATOR' && (
                              <span className="shrink-0 font-mono-tabular text-[10px] font-semibold text-[#34D399]">
                                · {t.ductCalcTakeoffSourceTag}
                              </span>
                            )}
                          </div>
                          {(ci.gaugeLabel || ci.areaSqM || ci.totalWeightKg || ci.sheetCount) && (
                            <div dir="ltr" className="font-mono-tabular text-[10px] text-[#94A3B8]">
                              {[
                                ci.gaugeLabel,
                                ci.areaSqM ? `${ci.areaSqM.toFixed(2)} m²` : null,
                                ci.totalWeightKg ? `${ci.totalWeightKg.toFixed(1)} kg` : null,
                                ci.sheetCount ? `${ci.sheetCount} ${t.ductSheetCountUnit}` : null,
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <span className="font-mono-tabular font-bold text-[#00E5FF]">
                            {ci.qty} {ci.unit}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              updateCustomItems((prev) => prev.filter((x) => x.id !== ci.id))
                            }
                            aria-label={`${t.deleteAction} ${ci.name}`}
                            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded text-[#94A3B8] hover:text-[#FB7185] sm:min-h-0 sm:min-w-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <form onSubmit={handleAddCustomItem} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    data-testid="duct-custom-item-name"
                    value={newCustomName}
                    onChange={(e) => setNewCustomName(e.target.value)}
                    placeholder={t.ductAddCustomItemPlaceholder}
                    className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-[#243040] bg-[#131A22] px-2.5 py-1.5 text-sm text-[#F1F5F9] placeholder-[#64748B] focus:border-[#00E5FF] focus:outline-none sm:min-h-0 sm:text-xs"
                  />
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step="1"
                    data-testid="duct-custom-item-qty"
                    value={newCustomQty}
                    onChange={(e) => setNewCustomQty(e.target.value)}
                    aria-label="Qty"
                    className="font-mono-tabular min-h-[42px] w-16 rounded-lg border border-[#243040] bg-[#131A22] px-2 py-1.5 text-center text-sm text-[#F1F5F9] focus:border-[#00E5FF] focus:outline-none sm:min-h-0 sm:w-14 sm:text-xs"
                  />
                  <select
                    value={newCustomUnit}
                    onChange={(e) => setNewCustomUnit(e.target.value)}
                    aria-label="Unit"
                    className="min-h-[42px] rounded-lg border border-[#243040] bg-[#131A22] px-2 py-1.5 text-sm text-[#CBD5E1] focus:border-[#00E5FF] focus:outline-none sm:min-h-0 sm:px-1.5 sm:text-xs"
                  >
                    <option value="pcs">pcs</option>
                    <option value="m">m</option>
                    <option value="m²">m²</option>
                  </select>
                  <button
                    type="submit"
                    data-testid="duct-custom-item-add"
                    className="min-h-[42px] shrink-0 rounded-lg bg-[#1B2430] px-3 py-1.5 text-xs font-semibold text-[#00E5FF] hover:bg-[#243040] sm:min-h-0 sm:px-2.5"
                  >
                    {t.ductAddCustomBtn}
                  </button>
                </form>
              </div>
            </section>
          </div>
        )}

        {/* TAB 5: SMACNA GAUGE & SHEET WEIGHT GUIDELINE (0.50m - 1.25m) */}
        {activeTab === 'GUIDELINE' && (
          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4">
            <DuctGaugeGuidelinePanel
              language={language}
              guideline={activeGuideline}
              sheetWidthM={activeSheetW}
              sheetLengthM={activeSheetL}
              isWideView={isWideView}
              requestedSubTab={requestedGuidelineSubTab}
              onConsumedRequestedSubTab={() => setRequestedGuidelineSubTab(null)}
              onUpdateGuideline={updateGuideline}
              onUpdateSheetSize={updateSheetSize}
              onAddTakeoffItemsToProject={handleAddFromCalculator}
            />
          </div>
        )}

        {/* TAB 6: SHOP CUT LIST, TDC / SLIP-DRIVE, TURNING VANES & BRANCH TREE */}
        {activeTab === 'CUT_LIST' && (
          <div className="flex-1 overflow-y-auto p-3.5 sm:p-4">
            <DuctFabricationTab
              language={language}
              projectTitle={projectTitle}
              drawnDuctMeasurements={drawnDuctMeasurements}
              pageWidthPx={pageWidthPx}
              pageHeightPx={pageHeightPx}
              calibration={calibration}
              dimUnit={ductDimUnit}
              gaugeGuideline={activeGuideline}
              onSelectMeasurement={onSelectMeasurement}
              onUpdateDuctMeasurement={onUpdateDuctMeasurement}
              onAutoFillDuctSegmentFromCad={onAutoFillDuctSegmentFromCad}
              onOpenEditDuctSpecs={onOpenEditDuctSpecs}
              onDeleteMeasurement={onDeleteMeasurement}
            />
          </div>
        )}

        {/* Buy Length / Sheet Area / GI Sheets Summary & Actions Footer */}
        {activeTab !== 'GUIDELINE' && (
          <div className="space-y-2 border-t border-[#243040] bg-[#0B0F14] px-3 py-2.5 pb-safe sm:space-y-3 sm:p-4">
          <div className="grid grid-cols-3 gap-2">
            <div className="min-w-0">
              <span className="block truncate text-[10px] font-medium text-[#94A3B8]">
                {activeTab === 'ORDER' ? t.ductBuyLengthLabel : t.ductNetLengthLabel}
              </span>
              <span
                data-testid="duct-total-net-length"
                dir="ltr"
                className="font-mono-tabular inline-block text-sm font-semibold text-[#F1F5F9]"
              >
                {activeTab === 'ORDER'
                  ? `${formatNumeric(procurementOrder.totals.totalBuyMeters)} m`
                  : (
                    <>
                      {formatNumeric(summary.totalNetValue)}{' '}
                      <span className="text-[11px] font-normal text-[#94A3B8]">
                        {summary.unitShort}
                      </span>
                    </>
                  )}
              </span>
            </div>

            <div className="min-w-0">
              <span className="block truncate text-[10px] font-medium text-[#F59E0B]">
                {activeTab === 'ORDER' ? (
                  t.ductTotalSheetsLabel
                ) : activeTab === 'SIZES' ? (
                  t.ductTotalSheetAreaLabel
                ) : (
                  <>
                    <span className="sm:hidden">
                      {language === 'ar'
                        ? `شراء (+${summary.wastePercent}%)`
                        : `Buy (+${summary.wastePercent}%)`}
                    </span>
                    <span className="hidden sm:inline">
                      {`${t.ductBuyLengthLabel} (+${summary.wastePercent}%)`}
                    </span>
                  </>
                )}
              </span>
              <span
                data-testid="duct-total-buy-length"
                className="font-mono-tabular text-sm font-bold text-[#F59E0B] sm:text-base"
              >
                {activeTab === 'ORDER' ? (
                  <>
                    {procurementOrder.totals.totalSheets}{' '}
                    <span className="text-[11px] font-normal text-[#F59E0B]/85">
                      {t.ductSheetCountUnit}
                    </span>
                  </>
                ) : activeTab === 'SIZES' ? (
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

            <div className="min-w-0 text-end">
              <span className="block truncate text-[10px] font-medium text-[#94A3B8]">
                {activeTab === 'FITTINGS' || activeTab === 'ORDER'
                  ? t.ductTotalFittingsLabel
                  : `${t.ductSticksCountLabel} (${stickLengthMeters}m)`}
              </span>
              <span
                data-testid="duct-total-pieces"
                className="font-mono-tabular text-sm font-bold text-[#38BDF8]"
              >
                {activeTab === 'FITTINGS' || activeTab === 'ORDER'
                  ? totalFittingsDisplay
                  : summary.calibrated
                    ? summary.totalStickCount
                    : '—'}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'ORDER' ? (
              <button
                type="button"
                data-testid="duct-copy-order-btn"
                onClick={() => void handleCopySupplierOrder()}
                className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold transition-colors whitespace-nowrap sm:min-h-0 ${
                  orderCopied
                    ? 'bg-[#34D399] text-[#0B0F14]'
                    : 'bg-[#00E5FF] text-[#0B0F14] hover:bg-[#38BDF8]'
                }`}
              >
                {orderCopied ? (
                  <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <ClipboardCopy className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{orderCopied ? t.ductOrderCopiedBtn : t.ductCopyOrderBtn}</span>
              </button>
            ) : (
              <button
                type="button"
                data-testid="duct-capture-runs-btn"
                disabled={selectedIndicesArr.length === 0}
                onClick={() => onCaptureGiantRuns(selectedIndicesArr, wallMode)}
                className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#F59E0B] px-3 py-2 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#FBBF24] disabled:opacity-40 whitespace-nowrap sm:min-h-0"
              >
                <ListPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.ductCaptureRunsBtn}</span>
              </button>
            )}

            {activeTab === 'ORDER' && (
              <button
                type="button"
                data-testid="duct-order-export-html-btn"
                disabled={includedDrawnRunRows.length === 0}
                onClick={handleExportOrderHtml}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#00E5FF]/45 bg-[#00E5FF]/12 px-3 py-2 text-xs font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/22 disabled:opacity-40 whitespace-nowrap shrink-0 sm:min-h-0"
              >
                <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.ductExportHtmlBtn}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="duct-export-csv-btn"
              disabled={
                selectedLayerSet.size === 0 &&
                combinedFittingGroups.length === 0 &&
                drawnRunRows.length === 0
              }
              onClick={handleExportBomCsv}
              className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#131A22] px-3 py-2 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#F59E0B] hover:text-[#F59E0B] disabled:opacity-40 whitespace-nowrap shrink-0 sm:min-h-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.ductExportBomCsvBtn}</span>
            </button>

            {canUseWebShare() && (
              <button
                type="button"
                data-testid="duct-share-bom-btn"
                disabled={
                  selectedLayerSet.size === 0 &&
                  combinedFittingGroups.length === 0 &&
                  drawnRunRows.length === 0
                }
                onClick={handleShareBomCsv}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#34D399]/45 bg-[#34D399]/12 px-3 py-2 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/22 disabled:opacity-40 whitespace-nowrap shrink-0 sm:min-h-0"
              >
                <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.shareBtn}</span>
              </button>
            )}
          </div>
          </div>
        )}
      </aside>
    </>
  );
});
