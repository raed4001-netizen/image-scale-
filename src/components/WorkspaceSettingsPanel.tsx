import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Compass,
  Eye,
  Globe,
  HelpCircle,
  Layers,
  Magnet,
  Moon,
  Palette,
  RotateCcw,
  Ruler,
  Search,
  SlidersHorizontal,
  Sun,
  Wind,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  ClearanceLaserMode,
  DuctGaugeGuidelineConfig,
  DuctSnapMode,
  MeasurementLabelSize,
  MeasurementUnit,
  UserPreferences,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  DEFAULT_SHEET_LENGTH_M,
  DEFAULT_SHEET_WIDTH_M,
  DEFAULT_SMACNA_GUIDELINE,
  HEAVY_05_TO_125_GUIDELINE,
  METRIC_05_TO_125_GUIDELINE,
  computeSheetAreaSqM,
} from '../utils/smacnaGaugeGuideline';
import { SHOP_WIDTH_GUIDELINE_CONFIG } from '../utils/ductAreaWeightFormulas';
import {
  WORKSPACE_SETTINGS_SECTIONS_BY_TAB,
  WORKSPACE_SETTINGS_TAB_ORDER,
  WorkspaceSettingsTabId,
  buildTabSettingsResetPatch,
  buildWorkspaceSettingsResetPatch,
  countModifiedSettingsByTab,
  filterSettingsCatalog,
  getNextTabId,
  resolveActiveSectionFromOffsets,
  sumModifiedSettings,
} from '../utils/settingsTabsConfig';
import {
  DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
  DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
  MAX_COMMON_ANGLE_THRESHOLD_DEG,
  MIN_COMMON_ANGLE_THRESHOLD_DEG,
  clampCommonAngleThresholdDeg,
} from '../utils/snapEngine';
import {
  CLEARANCE_PRESET_LIMITS_MM,
  DEFAULT_MIN_CLEARANCE_MM,
  normalizeMinClearanceMm,
} from '../utils/clearanceMeasureEngine';

const LINE_COLOR_PALETTE = [
  '#00E5FF',
  '#FFB300',
  '#34D399',
  '#FB7185',
  '#A78BFA',
  '#F8FAFC',
];

const STROKE_WIDTH_OPTIONS = [1.5, 2.2, 3.2] as const;
const UNITS: MeasurementUnit[] = ['mm', 'cm', 'm', 'in', 'ft'];

interface WorkspaceSettingsPanelProps {
  isOpen: boolean;
  initialTab?: WorkspaceSettingsTabId;
  activeTab: WorkspaceSettingsTabId;
  onChangeTab: (tab: WorkspaceSettingsTabId) => void;
  language: AppLanguage;
  displayUnit: MeasurementUnit;
  preferences: UserPreferences;
  clearanceLaserMode: ClearanceLaserMode;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  onChangeClearanceLaserMode: (mode: ClearanceLaserMode) => void;
  onChangeUnit: (unit: MeasurementUnit) => void;
  onToggleLanguage: () => void;
  onOpenShortcuts: () => void;
  onOpenDuctGuideline?: () => void;
  onClose: () => void;
}

interface SwitchRowProps {
  id: string;
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  testId?: string;
}

const SwitchRow: React.FC<SwitchRowProps> = ({
  id,
  title,
  description,
  checked,
  onToggle,
  testId,
}) => (
  <button
    type="button"
    id={id}
    role="switch"
    aria-checked={checked}
    data-testid={testId}
    onClick={onToggle}
    className="flex min-h-[54px] w-full items-center justify-between gap-4 px-5 py-3 text-start transition-colors hover:bg-[#131A22]/85"
  >
    <div className="min-w-0 flex-1">
      <div className="text-xs font-semibold text-[#F1F5F9]">{title}</div>
      <div className="mt-0.5 text-[11px] leading-relaxed text-[#94A3B8]">{description}</div>
    </div>
    <span
      aria-hidden="true"
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
        checked
          ? 'border-[#00E5FF] bg-[#00E5FF]/22'
          : 'border-[#334155] bg-[#0B0F14]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full transition-transform ${
          checked
            ? 'translate-x-[22px] rtl:-translate-x-[22px] bg-[#00E5FF]'
            : 'translate-x-[3px] rtl:-translate-x-[3px] bg-[#64748B]'
        }`}
      />
    </span>
  </button>
);

const SectionHeader: React.FC<{
  title: string;
  contextKicker?: string | null;
  rightMeta?: React.ReactNode;
  icon?: React.ReactNode;
}> = ({ title, contextKicker, rightMeta, icon }) => (
  <div className="flex items-center justify-between gap-3 border-b border-[#1E293B] bg-[#111821] px-5 py-2.5">
    <div className="flex min-w-0 items-center gap-2">
      {icon}
      <h3 className="truncate text-xs font-semibold text-[#E2E8F0]">{title}</h3>
      {contextKicker && (
        <>
          <span className="text-[#475569]" aria-hidden="true">
            ·
          </span>
          <span className="truncate text-[11px] text-[#94A3B8]">{contextKicker}</span>
        </>
      )}
    </div>
    {rightMeta && <div className="shrink-0">{rightMeta}</div>}
  </div>
);

const WorkspaceSettingsPanelComponent: React.FC<WorkspaceSettingsPanelProps> = ({
  isOpen,
  activeTab,
  onChangeTab,
  language,
  displayUnit,
  preferences,
  clearanceLaserMode,
  onUpdatePreferences,
  onChangeClearanceLaserMode,
  onChangeUnit,
  onToggleLanguage,
  onOpenShortcuts,
  onOpenDuctGuideline,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const isRtl = language === 'ar';
  const [searchQuery, setSearchQuery] = useState('');
  const [resetFeedback, setResetFeedback] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const tabButtonRefs = useRef<Partial<Record<WorkspaceSettingsTabId, HTMLButtonElement | null>>>({});
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const programmaticScrollLockUntilRef = useRef<number>(0);

  const snapEnabled = preferences.snapEnabled ?? true;
  const geometrySnapEnabled = preferences.geometrySnapEnabled ?? false;
  const orthoEnabled = preferences.orthoEnabled ?? false;
  const commonAngleSnapEnabled = preferences.commonAngleSnapEnabled ?? true;
  const angleSnapThreshold90Deg = clampCommonAngleThresholdDeg(
    preferences.angleSnapThreshold90Deg,
    DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG
  );
  const angleSnapThreshold45Deg = clampCommonAngleThresholdDeg(
    preferences.angleSnapThreshold45Deg,
    DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG
  );
  const chainMode = preferences.chainMode ?? false;
  const hoverMeasureEnabled = preferences.hoverMeasureEnabled ?? true;
  const showMeasurementLabels = preferences.showMeasurementLabels ?? true;
  const measurementLabelSize: MeasurementLabelSize =
    preferences.measurementLabelSize ?? 'NORMAL';
  const showSegmentLengths = preferences.showSegmentLengths ?? true;
  const highlightLayerShapes = preferences.highlightLayerShapes ?? true;
  const applyScaleToAllPages = preferences.applyScaleToAllPages ?? true;
  const preferredStrokeColor = preferences.preferredStrokeColor ?? '#00E5FF';
  const preferredStrokeWidth = preferences.preferredStrokeWidth ?? 2.2;
  const cadDarkMode = preferences.darkBlueprint ?? false;
  const cadLineWeight = preferences.cadLineWeight ?? 1.0;
  const ductSnapMode: DuctSnapMode = preferences.ductSnapMode ?? 'STRAIGHT';
  const ductDimUnit: 'mm' | 'cm' = preferences.ductDimensionUnit ?? 'mm';
  const activeGuideline = preferences.ductGaugeGuideline ?? DEFAULT_SMACNA_GUIDELINE;
  const activeSheetW = preferences.ductSheetWidthM ?? DEFAULT_SHEET_WIDTH_M;
  const activeSheetL = preferences.ductSheetLengthM ?? DEFAULT_SHEET_LENGTH_M;
  const sheetAreaSqM = computeSheetAreaSqM(activeSheetW, activeSheetL);
  const minClearanceMm = normalizeMinClearanceMm(preferences.minClearanceMm ?? DEFAULT_MIN_CLEARANCE_MM);
  const ductInsulationEnabled = preferences.ductInsulationEnabled ?? false;
  const ductInsulationThicknessMm = preferences.ductInsulationThicknessMm ?? 25;

  const activePreset = useMemo(() => {
    const serialize = (g: DuctGaugeGuidelineConfig) =>
      `${g.rules.map((r) => `${r.maxDimMm}:${r.gaugeLabel}`).join(',')}|${g.upperGaugeLabel}`;
    const current = serialize(activeGuideline);
    if (current === serialize(SHOP_WIDTH_GUIDELINE_CONFIG)) return 'SHOP_WIDTH';
    if (current === serialize(DEFAULT_SMACNA_GUIDELINE)) return 'SMACNA';
    if (current === serialize(METRIC_05_TO_125_GUIDELINE)) return 'METRIC';
    if (current === serialize(HEAVY_05_TO_125_GUIDELINE)) return 'HEAVY';
    return 'CUSTOM';
  }, [activeGuideline]);

  const modifiedCounts = useMemo(
    () => countModifiedSettingsByTab(preferences, DEFAULT_SHEET_WIDTH_M, DEFAULT_SHEET_LENGTH_M),
    [preferences]
  );
  const totalModified = useMemo(() => sumModifiedSettings(modifiedCounts), [modifiedCounts]);

  const searchMatches = useMemo(
    () => filterSettingsCatalog(searchQuery, language),
    [searchQuery, language]
  );
  const isSearching = searchQuery.trim().length > 0;
  const matchedIds = useMemo(() => new Set(searchMatches.map((m) => m.id)), [searchMatches]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (searchQuery.trim().length > 0) {
          e.preventDefault();
          e.stopPropagation();
          setSearchQuery('');
          searchInputRef.current?.focus();
        } else {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, searchQuery, onClose]);

  if (!isOpen) return null;

  const tabs: {
    id: WorkspaceSettingsTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = [
    { id: 'DISPLAY', label: t.settingsTabDisplay, icon: Eye },
    { id: 'SNAP_DRAW', label: t.settingsTabSnapDraw, icon: Compass },
    { id: 'HVAC_STANDARDS', label: t.settingsTabHvac, icon: Wind },
    { id: 'GENERAL', label: t.settingsTabGeneral, icon: Globe },
  ];

  const getTabLabel = (id: WorkspaceSettingsTabId) =>
    tabs.find((item) => item.id === id)?.label ?? '';

  const selectTab = (next: WorkspaceSettingsTabId) => {
    setActiveSectionId(null);
    onChangeTab(next);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const handleTabKeyDown = (e: React.KeyboardEvent, tabId: WorkspaceSettingsTabId) => {
    const next = getNextTabId(WORKSPACE_SETTINGS_TAB_ORDER, tabId, e.key, isRtl);
    if (!next) return;
    e.preventDefault();
    selectTab(next);
    tabButtonRefs.current[next]?.focus();
  };

  const showBlock = (tabId: WorkspaceSettingsTabId, settingIds: string[]) => {
    if (!isSearching) return activeTab === tabId;
    return settingIds.some((id) => matchedIds.has(id));
  };

  const handleContentScroll = () => {
    if (isSearching || !scrollContainerRef.current) return;
    if (Date.now() < programmaticScrollLockUntilRef.current) return;
    const container = scrollContainerRef.current;
    const anchors = WORKSPACE_SETTINGS_SECTIONS_BY_TAB[activeTab];
    const offsets = anchors
      .map((sec) => {
        const el = sectionRefs.current[sec.id];
        if (!el) return null;
        return {
          id: sec.id,
          offsetTop: el.offsetTop - container.offsetTop,
        };
      })
      .filter((x): x is { id: string; offsetTop: number } => x !== null);
    const isAtBottom =
      container.scrollTop + container.clientHeight >= container.scrollHeight - 6;
    const resolved = resolveActiveSectionFromOffsets(
      offsets,
      container.scrollTop,
      32,
      isAtBottom
    );
    if (resolved && resolved !== activeSectionId) {
      setActiveSectionId(resolved);
    }
  };

  const handleJumpToSection = (secId: string) => {
    setActiveSectionId(secId);
    const container = scrollContainerRef.current;
    const target = sectionRefs.current[secId];
    if (!container || !target) return;
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    programmaticScrollLockUntilRef.current = Date.now() + (reduceMotion ? 50 : 600);
    container.scrollTo({
      top: Math.max(0, target.offsetTop - container.offsetTop),
      behavior: reduceMotion ? 'auto' : 'smooth',
    });
  };

  const handleResetAllDefaults = () => {
    onUpdatePreferences(
      buildWorkspaceSettingsResetPatch(DEFAULT_SHEET_WIDTH_M, DEFAULT_SHEET_LENGTH_M)
    );
    onChangeClearanceLaserMode('AUTO_PAIR');
    setResetFeedback(true);
    setTimeout(() => setResetFeedback(false), 2400);
  };

  const handleResetActiveTab = () => {
    const patch = buildTabSettingsResetPatch(
      activeTab,
      DEFAULT_SHEET_WIDTH_M,
      DEFAULT_SHEET_LENGTH_M
    );
    onUpdatePreferences(patch);
    if (activeTab === 'SNAP_DRAW') {
      onChangeClearanceLaserMode('AUTO_PAIR');
    }
    setResetFeedback(true);
    setTimeout(() => setResetFeedback(false), 2400);
  };

  const renderLiveStylePreview = () => {
    const bg = cadDarkMode ? '#090D12' : '#F8FAFC';
    const gridInk = cadDarkMode ? '#1E293B' : '#CBD5E1';
    const wallInk = cadDarkMode ? '#CBD5E1' : '#334155';
    const textInk = cadDarkMode ? '#E2E8F0' : '#0F172A';
    const visibleStroke =
      preferredStrokeColor === '#F8FAFC' && !cadDarkMode ? '#0284C7' : preferredStrokeColor;

    return (
      <div
        data-testid="settings-live-preview"
        className="overflow-hidden rounded-lg border border-[#243040]"
      >
        <div className="flex items-center justify-between border-b border-[#243040] bg-[#131A22] px-3 py-1.5 text-[11px] text-[#94A3B8]">
          <span>{t.settingsLivePreviewLabel}</span>
          <span dir="ltr" className="font-mono-tabular text-[#CBD5E1]">
            {cadDarkMode ? t.themeDarkBlueprint : t.themeLightPaper} · {cadLineWeight.toFixed(1)}x ·{' '}
            {preferredStrokeWidth.toFixed(1)}px
          </span>
        </div>
        <div
          className="relative h-12 w-full transition-colors"
          style={{ backgroundColor: bg }}
        >
          <svg
            viewBox="0 0 400 48"
            preserveAspectRatio="none"
            className="h-full w-full"
            aria-hidden="true"
          >
            {/* Reference architectural walls scaled by cadLineWeight */}
            <line x1="16" y1="36" x2="384" y2="36" stroke={gridInk} strokeWidth={1} />
            <line
              x1="28"
              y1="10"
              x2="132"
              y2="10"
              stroke={wallInk}
              strokeWidth={cadLineWeight * 1.1}
            />
            <line
              x1="28"
              y1="10"
              x2="28"
              y2="34"
              stroke={wallInk}
              strokeWidth={cadLineWeight * 1.1}
            />
            {/* User measurement line styled by preferredStrokeColor & preferredStrokeWidth */}
            <line
              x1="64"
              y1="24"
              x2="332"
              y2="24"
              stroke={visibleStroke}
              strokeWidth={preferredStrokeWidth}
              strokeLinecap="round"
            />
            <circle cx="64" cy="24" r="3" fill={visibleStroke} />
            <circle cx="332" cy="24" r="3" fill={visibleStroke} />
            <rect
              x="166"
              y="13"
              width="68"
              height="18"
              rx="4"
              fill={cadDarkMode ? '#0F172A' : '#FFFFFF'}
              stroke={visibleStroke}
              strokeWidth="1"
            />
            <text
              x="200"
              y="25"
              textAnchor="middle"
              fontSize="10"
              fontFamily="monospace"
              fontWeight="700"
              fill={textInk}
            >
              4.25 m
            </text>
          </svg>
        </div>
      </div>
    );
  };

  const renderSheetAppearanceBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['sheet-appearance'] = el;
      }}
      data-settings-section="sheet-appearance"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupSheetAppearance}
        contextKicker={isSearching ? getTabLabel('DISPLAY') : null}
        rightMeta={
          <span dir="ltr" className="font-mono-tabular text-[11px] text-[#94A3B8]">
            {cadDarkMode ? 'Dark CAD' : 'Paper'} · {cadLineWeight.toFixed(1)}x
          </span>
        }
      />

      <div className="divide-y divide-[#1E293B]">
        {!isSearching && <div className="px-5 py-3">{renderLiveStylePreview()}</div>}

        {(!isSearching || matchedIds.has('sheetTheme')) && (
          <div className="space-y-3 px-5 py-3.5">
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">{t.sheetThemeLabel}</div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.settingsDescSheetTheme}</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="theme-light-btn"
                aria-pressed={!cadDarkMode}
                onClick={() => onUpdatePreferences({ darkBlueprint: false })}
                className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  !cadDarkMode
                    ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                <Sun className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.themeLightPaper}</span>
              </button>
              <button
                type="button"
                data-testid="theme-dark-btn"
                aria-pressed={cadDarkMode}
                onClick={() => onUpdatePreferences({ darkBlueprint: true })}
                className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  cadDarkMode
                    ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                <Moon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.themeDarkBlueprint}</span>
              </button>
            </div>
          </div>
        )}

        {(!isSearching || matchedIds.has('cadLineWeight')) && (
          <div className="space-y-3 px-5 py-3.5">
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">{t.cadCrispnessLabel}</div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.settingsDescCadWeight}</div>
            </div>
            <div className="grid grid-cols-3 gap-2" dir="ltr">
              {(
                [
                  { val: 1.0, label: t.crispStandard },
                  { val: 1.5, label: t.crispMedium },
                  { val: 2.0, label: t.crispBold },
                ] as const
              ).map(({ val, label }) => {
                const active = Math.abs(cadLineWeight - val) < 0.1;
                return (
                  <button
                    key={val}
                    type="button"
                    data-testid={`line-weight-${val}`}
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ cadLineWeight: val })}
                    className={`font-mono-tabular min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );

  const renderOverlaysBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['overlays'] = el;
      }}
      data-settings-section="overlays"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupOverlays}
        contextKicker={isSearching ? getTabLabel('DISPLAY') : null}
      />
      <div className="divide-y divide-[#1E293B]">
        {(!isSearching || matchedIds.has('showMeasurementLabels')) && (
          <SwitchRow
            id="settings-switch-labels"
            testId="settings-toggle-labels"
            title={t.allLabelsBtn}
            description={t.settingsDescLabels}
            checked={showMeasurementLabels}
            onToggle={() => onUpdatePreferences({ showMeasurementLabels: !showMeasurementLabels })}
          />
        )}
        {(!isSearching || matchedIds.has('measurementLabelSize')) && (
          <div
            data-testid="settings-row-label-size"
            className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
          >
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[#F1F5F9]">
                {t.measurementLabelSizeLabel}
              </div>
              <div className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
                {t.settingsDescLabelSize}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
              {(['COMPACT', 'NORMAL', 'LARGE'] as const).map((sz) => {
                const active = measurementLabelSize === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    data-testid={`settings-label-size-${sz.toLowerCase()}`}
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ measurementLabelSize: sz })}
                    className={`min-h-[34px] rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[28px] ${
                      active
                        ? 'bg-[#00E5FF] text-[#0B0F14]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {t.labelSizeNames[sz]}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        {(!isSearching || matchedIds.has('showSegmentLengths')) && (
          <SwitchRow
            id="settings-switch-segments"
            testId="settings-toggle-segments"
            title={t.segmentEdgesLabel}
            description={t.settingsDescSegmentEdges}
            checked={showSegmentLengths}
            onToggle={() => onUpdatePreferences({ showSegmentLengths: !showSegmentLengths })}
          />
        )}
        {(!isSearching || matchedIds.has('highlightLayerShapes')) && (
          <SwitchRow
            id="settings-switch-highlight"
            testId="settings-toggle-highlight"
            title={t.highlightLayerBtn}
            description={t.settingsDescHighlightShapes}
            checked={highlightLayerShapes}
            onToggle={() => onUpdatePreferences({ highlightLayerShapes: !highlightLayerShapes })}
          />
        )}
      </div>
    </section>
  );

  const renderLineStyleBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['line-style'] = el;
      }}
      data-settings-section="line-style"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupLineStyle}
        contextKicker={isSearching ? getTabLabel('DISPLAY') : null}
        icon={<Palette className="h-3.5 w-3.5 text-[#00E5FF]" aria-hidden="true" />}
      />
      <div className="space-y-4 px-5 py-3.5">
        {isSearching && !matchedIds.has('sheetTheme') && !matchedIds.has('cadLineWeight') && renderLiveStylePreview()}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium text-[#CBD5E1]">{t.lineColorLabel}</span>
          <div className="flex flex-wrap items-center gap-2">
            {LINE_COLOR_PALETTE.map((hex) => {
              const active = preferredStrokeColor === hex;
              const isLightSwatch = hex === '#F8FAFC';
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdatePreferences({ preferredStrokeColor: hex })}
                  aria-label={t.colorNames[hex] ?? hex}
                  title={t.colorNames[hex] ?? hex}
                  aria-pressed={active}
                  className={`flex h-8 w-8 items-center justify-center rounded-lg border transition-transform ${
                    active
                      ? 'scale-105 border-white ring-2 ring-[#00E5FF]/50'
                      : 'border-[#243040] hover:scale-105'
                  }`}
                  style={{ backgroundColor: hex }}
                >
                  {active && (
                    <Check
                      className={`h-3.5 w-3.5 ${isLightSwatch ? 'text-[#0B0F14]' : 'text-[#0B0F14]'}`}
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-xs font-medium text-[#CBD5E1]">{t.lineWidthLabel}</div>
          <div className="grid grid-cols-3 gap-2">
            {STROKE_WIDTH_OPTIONS.map((wVal, idx) => {
              const active = Math.abs(preferredStrokeWidth - wVal) < 0.1;
              const wLabel = idx === 0 ? t.widthThin : idx === 1 ? t.widthStandard : t.widthBold;
              return (
                <button
                  key={wVal}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdatePreferences({ preferredStrokeWidth: wVal })}
                  className={`flex min-h-[40px] items-center justify-center gap-2 rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                      : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="inline-block w-4 rounded-full bg-current"
                    style={{ height: `${wVal}px` }}
                  />
                  <span>{wLabel}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );

  const renderPrecisionSnapBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['precision-snap'] = el;
      }}
      data-settings-section="precision-snap"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupPrecisionSnap}
        contextKicker={isSearching ? getTabLabel('SNAP_DRAW') : null}
        icon={<Magnet className="h-3.5 w-3.5 text-[#00E5FF]" aria-hidden="true" />}
      />
      <div className="divide-y divide-[#1E293B]">
        {(!isSearching || matchedIds.has('snapEnabled')) && (
          <SwitchRow
            id="settings-switch-snap"
            testId="settings-toggle-snap"
            title={`${t.snapLabel} (M)`}
            description={t.settingsDescSnapEnabled}
            checked={snapEnabled}
            onToggle={() => onUpdatePreferences({ snapEnabled: !snapEnabled })}
          />
        )}
        {(!isSearching || matchedIds.has('geometrySnapEnabled')) && (
          <SwitchRow
            id="settings-switch-geometry-snap"
            testId="settings-toggle-geometry-snap"
            title={`${t.snapGeometryLabel} (J)`}
            description={t.settingsDescGeometrySnap}
            checked={geometrySnapEnabled}
            onToggle={() => onUpdatePreferences({ geometrySnapEnabled: !geometrySnapEnabled })}
          />
        )}
        {(!isSearching || matchedIds.has('orthoEnabled')) && (
          <SwitchRow
            id="settings-switch-ortho"
            testId="settings-toggle-ortho"
            title={`${t.orthoLabel} (O / Shift)`}
            description={t.settingsDescOrtho}
            checked={orthoEnabled}
            onToggle={() => onUpdatePreferences({ orthoEnabled: !orthoEnabled })}
          />
        )}
        {(!isSearching || matchedIds.has('commonAngleSnap')) && (
          <div className="divide-y divide-[#1E293B]">
            <SwitchRow
              id="settings-switch-common-angle"
              testId="settings-toggle-common-angle-snap"
              title={t.commonAngleSnapTitle}
              description={t.settingsDescCommonAngleSnap}
              checked={commonAngleSnapEnabled}
              onToggle={() =>
                onUpdatePreferences({ commonAngleSnapEnabled: !commonAngleSnapEnabled })
              }
            />
            <div
              className={`grid grid-cols-1 gap-4 px-5 py-3.5 transition-opacity sm:grid-cols-2 ${
                commonAngleSnapEnabled ? 'opacity-100' : 'opacity-45'
              }`}
            >
              <div className="space-y-2 rounded-lg border border-[#1E293B] bg-[#131A22]/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="settings-angle-threshold-90"
                    className="text-xs font-medium text-[#CBD5E1]"
                  >
                    {t.angleSnapThreshold90Label}
                  </label>
                  <span
                    data-testid="angle-threshold-90-value"
                    dir="ltr"
                    className="font-mono-tabular text-xs font-bold text-[#00E5FF]"
                  >
                    {angleSnapThreshold90Deg > 0
                      ? `±${angleSnapThreshold90Deg}°`
                      : t.angleSnapOffLabel}
                  </span>
                </div>
                <div className="flex items-center gap-2" dir="ltr">
                  <input
                    id="settings-angle-threshold-90"
                    data-testid="angle-threshold-90-slider"
                    type="range"
                    min={MIN_COMMON_ANGLE_THRESHOLD_DEG}
                    max={MAX_COMMON_ANGLE_THRESHOLD_DEG}
                    step={0.5}
                    disabled={!commonAngleSnapEnabled}
                    value={angleSnapThreshold90Deg}
                    onChange={(e) =>
                      onUpdatePreferences({
                        angleSnapThreshold90Deg: clampCommonAngleThresholdDeg(
                          e.target.value,
                          DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG
                        ),
                      })
                    }
                    className="h-1.5 flex-1 cursor-pointer accent-[#00E5FF] disabled:cursor-not-allowed"
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="angle-threshold-90-dec"
                      aria-label={`${t.angleSnapThreshold90Label} -1°`}
                      disabled={
                        !commonAngleSnapEnabled ||
                        angleSnapThreshold90Deg <= MIN_COMMON_ANGLE_THRESHOLD_DEG
                      }
                      onClick={() =>
                        onUpdatePreferences({
                          angleSnapThreshold90Deg: clampCommonAngleThresholdDeg(
                            angleSnapThreshold90Deg - 1,
                            DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG
                          ),
                        })
                      }
                      className="flex h-7 w-7 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-xs font-bold text-[#CBD5E1] hover:border-[#00E5FF]/60 hover:text-[#00E5FF] disabled:opacity-40"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      data-testid="angle-threshold-90-inc"
                      aria-label={`${t.angleSnapThreshold90Label} +1°`}
                      disabled={
                        !commonAngleSnapEnabled ||
                        angleSnapThreshold90Deg >= MAX_COMMON_ANGLE_THRESHOLD_DEG
                      }
                      onClick={() =>
                        onUpdatePreferences({
                          angleSnapThreshold90Deg: clampCommonAngleThresholdDeg(
                            angleSnapThreshold90Deg + 1,
                            DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG
                          ),
                        })
                      }
                      className="flex h-7 w-7 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-xs font-bold text-[#CBD5E1] hover:border-[#00E5FF]/60 hover:text-[#00E5FF] disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2 rounded-lg border border-[#1E293B] bg-[#131A22]/70 p-3">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="settings-angle-threshold-45"
                    className="text-xs font-medium text-[#CBD5E1]"
                  >
                    {t.angleSnapThreshold45Label}
                  </label>
                  <span
                    data-testid="angle-threshold-45-value"
                    dir="ltr"
                    className="font-mono-tabular text-xs font-bold text-[#00E5FF]"
                  >
                    {angleSnapThreshold45Deg > 0
                      ? `±${angleSnapThreshold45Deg}°`
                      : t.angleSnapOffLabel}
                  </span>
                </div>
                <div className="flex items-center gap-2" dir="ltr">
                  <input
                    id="settings-angle-threshold-45"
                    data-testid="angle-threshold-45-slider"
                    type="range"
                    min={MIN_COMMON_ANGLE_THRESHOLD_DEG}
                    max={MAX_COMMON_ANGLE_THRESHOLD_DEG}
                    step={0.5}
                    disabled={!commonAngleSnapEnabled}
                    value={angleSnapThreshold45Deg}
                    onChange={(e) =>
                      onUpdatePreferences({
                        angleSnapThreshold45Deg: clampCommonAngleThresholdDeg(
                          e.target.value,
                          DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG
                        ),
                      })
                    }
                    className="h-1.5 flex-1 cursor-pointer accent-[#00E5FF] disabled:cursor-not-allowed"
                  />
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      data-testid="angle-threshold-45-dec"
                      aria-label={`${t.angleSnapThreshold45Label} -1°`}
                      disabled={
                        !commonAngleSnapEnabled ||
                        angleSnapThreshold45Deg <= MIN_COMMON_ANGLE_THRESHOLD_DEG
                      }
                      onClick={() =>
                        onUpdatePreferences({
                          angleSnapThreshold45Deg: clampCommonAngleThresholdDeg(
                            angleSnapThreshold45Deg - 1,
                            DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG
                          ),
                        })
                      }
                      className="flex h-7 w-7 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-xs font-bold text-[#CBD5E1] hover:border-[#00E5FF]/60 hover:text-[#00E5FF] disabled:opacity-40"
                    >
                      −
                    </button>
                    <button
                      type="button"
                      data-testid="angle-threshold-45-inc"
                      aria-label={`${t.angleSnapThreshold45Label} +1°`}
                      disabled={
                        !commonAngleSnapEnabled ||
                        angleSnapThreshold45Deg >= MAX_COMMON_ANGLE_THRESHOLD_DEG
                      }
                      onClick={() =>
                        onUpdatePreferences({
                          angleSnapThreshold45Deg: clampCommonAngleThresholdDeg(
                            angleSnapThreshold45Deg + 1,
                            DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG
                          ),
                        })
                      }
                      className="flex h-7 w-7 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-xs font-bold text-[#CBD5E1] hover:border-[#00E5FF]/60 hover:text-[#00E5FF] disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );

  const renderDrawingFlowBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['drawing-flow'] = el;
      }}
      data-settings-section="drawing-flow"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupDrawingFlow}
        contextKicker={isSearching ? getTabLabel('SNAP_DRAW') : null}
      />
      <div className="divide-y divide-[#1E293B]">
        {(!isSearching || matchedIds.has('chainMode')) && (
          <SwitchRow
            id="settings-switch-chain"
            testId="settings-toggle-chain"
            title={`${t.chainLabel} (C)`}
            description={t.settingsDescChainMode}
            checked={chainMode}
            onToggle={() => onUpdatePreferences({ chainMode: !chainMode })}
          />
        )}
        {(!isSearching || matchedIds.has('hoverMeasureEnabled')) && (
          <SwitchRow
            id="settings-switch-hover"
            testId="settings-toggle-hover"
            title={t.hoverMeasureLabel}
            description={t.settingsDescHoverMeasure}
            checked={hoverMeasureEnabled}
            onToggle={() => onUpdatePreferences({ hoverMeasureEnabled: !hoverMeasureEnabled })}
          />
        )}
      </div>
    </section>
  );

  const renderToolDefaultsBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['tool-defaults'] = el;
      }}
      data-settings-section="tool-defaults"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupToolDefaults}
        contextKicker={isSearching ? getTabLabel('SNAP_DRAW') : null}
      />
      <div className="divide-y divide-[#1E293B]">
        {(!isSearching || matchedIds.has('ductSnapMode')) && (
          <div className="space-y-2.5 px-5 py-3.5">
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">{t.ductSnapModeLabel}</div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.settingsDescDuctSnapMode}</div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'STRAIGHT', label: t.ductSnapStraight },
                  { id: 'FREE', label: t.ductSnapFree },
                  { id: 'CAD', label: t.ductSnapCad },
                ] as const
              ).map((opt) => {
                const active = ductSnapMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`settings-duct-snap-${opt.id.toLowerCase()}`}
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ ductSnapMode: opt.id })}
                    className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(!isSearching || matchedIds.has('clearanceLaserMode')) && (
          <div className="space-y-2.5 px-5 py-3.5">
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">
                {language === 'ar' ? 'وضع ليزر الخلوص' : 'Clearance Laser Mode'}
              </div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.settingsDescClearanceMode}</div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'AUTO_PAIR', label: t.clearanceModeAuto },
                  { id: 'FOUR_WAY_CROSS', label: t.clearanceModeCross },
                  { id: 'PICK_SOURCE', label: t.clearanceModePick },
                ] as const
              ).map((opt) => {
                const active = clearanceLaserMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeClearanceLaserMode(opt.id)}
                    className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(!isSearching || matchedIds.has('minClearanceMm')) && (
          <div className="space-y-2.5 px-5 py-3.5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#F1F5F9]">
                  {t.minClearanceLabel} (mm)
                </div>
                <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.settingsDescMinClearance}</div>
              </div>
              <input
                type="number"
                inputMode="numeric"
                min="10"
                max="2000"
                step="5"
                data-testid="settings-min-clearance-input"
                value={minClearanceMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (Number.isFinite(val) && val > 0) {
                    onUpdatePreferences({ minClearanceMm: normalizeMinClearanceMm(val) });
                  }
                }}
                className="font-mono-tabular min-h-[38px] w-20 rounded-md border border-[#243040] bg-[#131A22] px-2 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
              />
            </div>
            <div className="grid grid-cols-4 gap-2" dir="ltr">
              {CLEARANCE_PRESET_LIMITS_MM.map((presetMm) => {
                const active = Math.abs(minClearanceMm - presetMm) < 0.5;
                return (
                  <button
                    key={presetMm}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ minClearanceMm: presetMm })}
                    className={`font-mono-tabular min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {presetMm} mm
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );

  const renderDuctSpecsBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['duct-specs'] = el;
      }}
      data-settings-section="duct-specs"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupDuctSpecs}
        contextKicker={isSearching ? getTabLabel('HVAC_STANDARDS') : null}
        rightMeta={
          <span className="font-mono-tabular text-[11px] font-semibold text-[#00E5FF]">
            {activeGuideline.rules.length} {language === 'ar' ? 'نطاقات' : 'tiers'} · {ductDimUnit}
          </span>
        }
      />
      <div className="divide-y divide-[#1E293B]">
        {(!isSearching || matchedIds.has('ductDimensionUnit')) && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#F1F5F9]">{t.ductDimUnitLabel}</div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.settingsDescDuctDimUnit}</div>
            </div>
            <div
              className="flex items-center rounded-lg border border-[#243040] bg-[#131A22] p-1"
              dir="ltr"
            >
              {(['mm', 'cm'] as const).map((unitOpt) => {
                const active = ductDimUnit === unitOpt;
                return (
                  <button
                    key={unitOpt}
                    type="button"
                    data-testid={`settings-duct-unit-${unitOpt}`}
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ ductDimensionUnit: unitOpt })}
                    className={`font-mono-tabular min-h-[34px] rounded-md px-3.5 text-xs font-bold transition-colors ${
                      active
                        ? 'bg-[#00E5FF] text-[#0B0F14]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {unitOpt}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {(!isSearching || matchedIds.has('ductGaugeGuideline')) && (
          <div className="space-y-3 px-5 py-3.5">
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">{t.ductGuidelineTitle}</div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.ductGuidelineSubtitle}</div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(
                [
                  {
                    key: 'SMACNA',
                    label: t.ductGuidelinePresetSmacna,
                    cfg: DEFAULT_SMACNA_GUIDELINE,
                  },
                  {
                    key: 'METRIC',
                    label: t.ductGuidelinePresetMetric,
                    cfg: METRIC_05_TO_125_GUIDELINE,
                  },
                  {
                    key: 'HEAVY',
                    label: t.ductGuidelinePresetHeavy,
                    cfg: HEAVY_05_TO_125_GUIDELINE,
                  },
                  {
                    key: 'SHOP_WIDTH',
                    label: t.ductGuidelinePresetShopWidth,
                    cfg: SHOP_WIDTH_GUIDELINE_CONFIG,
                  },
                ] as const
              ).map((item) => {
                const active = activePreset === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ ductGaugeGuideline: item.cfg })}
                    className={`min-h-[40px] rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/50'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            {onOpenDuctGuideline && (
              <button
                type="button"
                data-testid="settings-open-full-guideline-btn"
                onClick={() => {
                  onClose();
                  onOpenDuctGuideline();
                }}
                className="flex min-h-[40px] w-full items-center justify-center gap-2 rounded-lg border border-[#243040] bg-[#131A22] px-3 text-xs font-semibold text-[#00E5FF] transition-colors hover:border-[#00E5FF]/70 hover:bg-[#00E5FF]/10"
              >
                <Ruler className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.settingsOpenFullGuidelineBtn}</span>
              </button>
            )}
          </div>
        )}

        {(!isSearching || matchedIds.has('ductInsulation')) && (
          <div className="divide-y divide-[#1E293B]">
            <SwitchRow
              id="settings-switch-duct-insulation"
              testId="settings-toggle-duct-insulation"
              title={t.ductInsulationLabel}
              description={t.settingsDescDuctInsulation}
              checked={ductInsulationEnabled}
              onToggle={() =>
                onUpdatePreferences({ ductInsulationEnabled: !ductInsulationEnabled })
              }
            />
            <div
              className={`space-y-2.5 px-5 py-3.5 transition-opacity ${
                ductInsulationEnabled ? 'opacity-100' : 'opacity-45'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#CBD5E1]">
                  {t.ductInsulationThicknessLabel}
                </span>
                <span dir="ltr" className="font-mono-tabular text-xs font-bold text-[#00E5FF]">
                  {ductInsulationThicknessMm} mm
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2" dir="ltr">
                {[0, 25, 38, 50].map((thickMm) => {
                  const active = Math.abs(ductInsulationThicknessMm - thickMm) < 0.5;
                  return (
                    <button
                      key={thickMm}
                      type="button"
                      disabled={!ductInsulationEnabled}
                      aria-pressed={active}
                      onClick={() =>
                        onUpdatePreferences({
                          ductInsulationEnabled: thickMm > 0 ? true : ductInsulationEnabled,
                          ductInsulationThicknessMm: thickMm,
                        })
                      }
                      className={`font-mono-tabular min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap disabled:cursor-not-allowed ${
                        active
                          ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                          : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {thickMm} mm
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );

  const renderSheetSizeBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['sheet-size'] = el;
      }}
      data-settings-section="sheet-size"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupSheetDimensions}
        contextKicker={isSearching ? getTabLabel('HVAC_STANDARDS') : null}
        rightMeta={
          <span dir="ltr" className="font-mono-tabular text-[11px] font-bold text-[#00E5FF]">
            {activeSheetW.toFixed(2)}×{activeSheetL.toFixed(2)}m · {sheetAreaSqM.toFixed(2)} m² /{' '}
            {language === 'ar' ? 'لوح' : 'sheet'}
          </span>
        }
      />
      <div className="grid grid-cols-1 gap-4 px-5 py-3.5 sm:grid-cols-2">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="settings-sheet-width-input"
              className="text-xs font-medium text-[#CBD5E1]"
            >
              {t.ductGuidelineSheetWidthLabel}
            </label>
            <input
              id="settings-sheet-width-input"
              type="number"
              inputMode="decimal"
              min="0.3"
              max="3"
              step="0.01"
              value={activeSheetW}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0.1) {
                  onUpdatePreferences({ ductSheetWidthM: v });
                }
              }}
              className="font-mono-tabular min-h-[36px] w-20 rounded-md border border-[#243040] bg-[#131A22] px-2 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
            />
          </div>
          <div
            data-testid="settings-sheet-width-presets"
            className="grid grid-cols-5 gap-1"
            dir="ltr"
          >
            {[0.5, 0.75, 1.0, 1.22, 1.25].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onUpdatePreferences({ ductSheetWidthM: w })}
                className={`font-mono-tabular min-h-[34px] rounded border px-1 text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                  Math.abs(activeSheetW - w) < 0.005
                    ? 'border-[#00E5FF] bg-[#00E5FF] text-[#0B0F14]'
                    : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {w.toFixed(2)}m
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="settings-sheet-length-input"
              className="text-xs font-medium text-[#CBD5E1]"
            >
              {t.ductGuidelineSheetLengthLabel}
            </label>
            <input
              id="settings-sheet-length-input"
              type="number"
              inputMode="decimal"
              min="0.5"
              max="6"
              step="0.01"
              value={activeSheetL}
              onChange={(e) => {
                const v = Number(e.target.value);
                if (Number.isFinite(v) && v > 0.1) {
                  onUpdatePreferences({ ductSheetLengthM: v });
                }
              }}
              className="font-mono-tabular min-h-[36px] w-20 rounded-md border border-[#243040] bg-[#131A22] px-2 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
            />
          </div>
          <div className="grid grid-cols-4 gap-1" dir="ltr">
            {[2.0, 2.44, 2.5, 3.0].map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => onUpdatePreferences({ ductSheetLengthM: l })}
                className={`font-mono-tabular min-h-[34px] rounded border px-1 text-[10.5px] font-semibold transition-colors whitespace-nowrap ${
                  Math.abs(activeSheetL - l) < 0.005
                    ? 'border-[#00E5FF] bg-[#00E5FF] text-[#0B0F14]'
                    : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {l.toFixed(2)}m
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );

  const renderLocaleUnitsBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['locale-units'] = el;
      }}
      data-settings-section="locale-units"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupLocaleUnits}
        contextKicker={isSearching ? getTabLabel('GENERAL') : null}
      />
      <div className="divide-y divide-[#1E293B]">
        {(!isSearching || matchedIds.has('language')) && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">
                {language === 'ar' ? 'لغة التطبيق' : 'Interface Language'}
              </div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">
                {language === 'ar'
                  ? 'العربية (RTL) أو الإنجليزية'
                  : 'Switch between English and Arabic (RTL)'}
              </div>
            </div>
            <div className="flex items-center rounded-lg border border-[#243040] bg-[#131A22] p-1">
              <button
                type="button"
                data-testid="settings-lang-en"
                aria-pressed={language === 'en'}
                onClick={() => {
                  if (language !== 'en') onToggleLanguage();
                }}
                className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  language === 'en'
                    ? 'bg-[#00E5FF] text-[#0B0F14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                English
              </button>
              <button
                type="button"
                data-testid="settings-lang-ar"
                aria-pressed={language === 'ar'}
                onClick={() => {
                  if (language !== 'ar') onToggleLanguage();
                }}
                className={`min-h-[34px] rounded-md px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                  language === 'ar'
                    ? 'bg-[#00E5FF] text-[#0B0F14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                العربية
              </button>
            </div>
          </div>
        )}

        {(!isSearching || matchedIds.has('defaultUnit')) && (
          <div className="space-y-2.5 px-5 py-3.5">
            <div className="text-xs font-semibold text-[#F1F5F9]">{t.defaultUnitLabel}</div>
            <div className="grid grid-cols-5 gap-1.5" dir="ltr">
              {UNITS.map((u) => {
                const active = displayUnit === u;
                return (
                  <button
                    key={u}
                    type="button"
                    data-testid={`settings-unit-${u}`}
                    aria-pressed={active}
                    onClick={() => onChangeUnit(u)}
                    className={`font-mono-tabular min-h-[40px] rounded-lg border px-2 text-xs font-bold transition-colors whitespace-nowrap ${
                      active
                        ? 'border-[#00E5FF] bg-[#00E5FF]/12 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {t.units[u].short}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );

  const renderCalibrationScopeBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['calibration-scope'] = el;
      }}
      data-settings-section="calibration-scope"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupCalibrationScope}
        contextKicker={isSearching ? getTabLabel('GENERAL') : null}
        icon={<Layers className="h-3.5 w-3.5 text-[#00E5FF]" aria-hidden="true" />}
      />
      <SwitchRow
        id="settings-switch-apply-all-pages"
        testId="settings-toggle-apply-all-pages"
        title={t.applyToAllPdfPages}
        description={t.settingsDescApplyAllPages}
        checked={applyScaleToAllPages}
        onToggle={() => onUpdatePreferences({ applyScaleToAllPages: !applyScaleToAllPages })}
      />
    </section>
  );

  const renderActionsResetBlock = () => (
    <section
      ref={(el) => {
        sectionRefs.current['actions-reset'] = el;
      }}
      data-settings-section="actions-reset"
      className="border-b border-[#243040] last:border-b-0"
    >
      <SectionHeader
        title={t.settingsGroupActionsReset}
        contextKicker={isSearching ? getTabLabel('GENERAL') : null}
      />
      <div className="flex flex-wrap gap-2.5 px-5 py-3.5">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenShortcuts();
          }}
          className="flex min-h-[42px] min-w-[200px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#243040] bg-[#131A22] px-3 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] whitespace-nowrap"
        >
          <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span className="truncate">{t.settingsOpenShortcutsBtn}</span>
        </button>
        <button
          type="button"
          data-testid="settings-reset-defaults-btn"
          onClick={handleResetAllDefaults}
          className="flex min-h-[42px] min-w-[200px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-3 text-xs font-semibold text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/20 whitespace-nowrap"
        >
          {resetFeedback ? (
            <Check className="h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />
          ) : (
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span className="truncate">
            {resetFeedback ? t.settingsResetDoneNotice : t.settingsResetDefaultsBtn}
          </span>
        </button>
      </div>
    </section>
  );

  const activeTabModCount = modifiedCounts[activeTab];

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.settingsPanelTitle}
        data-testid="display-settings-popover"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[90dvh] max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#243040] bg-[#131A22] shadow-2xl sm:h-[min(680px,86vh)] sm:max-w-4xl sm:rounded-2xl"
      >
        {/* Mobile grab affordance */}
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        {/* Modal Top Header + Global Search */}
        <div className="flex flex-col gap-3 border-b border-[#243040] px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
              <div className="min-w-0">
                <h2 className="truncate text-sm font-bold text-[#F1F5F9]">{t.settingsPanelTitle}</h2>
                <p className="text-[11px] text-[#94A3B8]">
                  {totalModified > 0
                    ? t.settingsCustomizedCount(totalModified)
                    : t.settingsAllDefaultLabel}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t.cancel}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex flex-1 items-center gap-2 sm:max-w-md">
            <div className="relative flex flex-1 items-center">
              <Search
                className="pointer-events-none absolute start-3 h-3.5 w-3.5 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="text"
                data-testid="settings-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.settingsSearchPlaceholder}
                aria-label={t.settingsSearchPlaceholder}
                className="min-h-[40px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] ps-9 pe-9 py-1.5 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[36px] sm:text-xs"
              />
              {isSearching && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label={t.settingsClearSearchBtn}
                  className="absolute end-1.5 flex h-7 w-7 items-center justify-center rounded text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="settings-close-btn"
              onClick={onClose}
              aria-label={t.cancel}
              className="hidden min-h-[36px] min-w-[36px] items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:flex"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Main Workspace Split: Left Navigation Rail + Right Scrollable Settings */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Sidebar Rail (desktop vertical + utility footer, mobile horizontal scrollable tabs) */}
          {!isSearching && (
            <div className="flex shrink-0 flex-col border-b border-[#243040] bg-[#0F141B] sm:w-60 sm:border-b-0 sm:border-e">
              <div
                role="tablist"
                aria-label={t.settingsPanelTitle}
                className="no-scrollbar flex items-center gap-1 overflow-x-auto px-3 py-2 sm:flex-1 sm:flex-col sm:items-stretch sm:gap-1 sm:overflow-y-auto sm:p-3"
              >
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const active = activeTab === tab.id;
                  const modCount = modifiedCounts[tab.id];
                  return (
                    <button
                      key={tab.id}
                      ref={(el) => {
                        tabButtonRefs.current[tab.id] = el;
                      }}
                      type="button"
                      role="tab"
                      data-testid={`settings-tab-${tab.id.toLowerCase()}`}
                      aria-selected={active}
                      tabIndex={active ? 0 : -1}
                      onKeyDown={(e) => handleTabKeyDown(e, tab.id)}
                      onClick={() => selectTab(tab.id)}
                      className={`flex min-h-[42px] shrink-0 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'border-[#00E5FF]/55 bg-[#1B2430] text-[#F1F5F9]'
                          : 'border-transparent text-[#94A3B8] hover:bg-[#131A22] hover:text-[#F1F5F9]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active ? 'text-[#00E5FF]' : 'text-[#64748B]'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{tab.label}</span>
                      </span>
                      {modCount > 0 && (
                        <span className="font-mono-tabular text-[11px] font-bold text-[#00E5FF]">
                          {modCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Persistent Desktop Rail Footer for Shortcuts & Reset */}
              <div className="hidden border-t border-[#243040] p-3 sm:flex sm:flex-col sm:gap-1.5">
                <button
                  type="button"
                  data-testid="settings-sidebar-shortcuts-btn"
                  onClick={() => {
                    onClose();
                    onOpenShortcuts();
                  }}
                  className="flex min-h-[36px] items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-[#CBD5E1] transition-colors hover:bg-[#1B2430] hover:text-[#00E5FF] whitespace-nowrap"
                >
                  <HelpCircle className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
                  <span className="truncate">{t.settingsOpenShortcutsBtn}</span>
                </button>
                {totalModified > 0 && (
                  <button
                    type="button"
                    data-testid="settings-sidebar-reset-btn"
                    onClick={handleResetAllDefaults}
                    className="flex min-h-[36px] items-center gap-2 rounded-lg px-2.5 text-xs font-medium text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/10 whitespace-nowrap"
                  >
                    {resetFeedback ? (
                      <Check className="h-3.5 w-3.5 shrink-0 text-[#34D399]" aria-hidden="true" />
                    ) : (
                      <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">
                      {resetFeedback ? t.settingsResetDoneNotice : t.settingsResetDefaultsBtn}
                    </span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Right Pane: Sticky Sub-Header (Section Anchors or Search Count) + Scrollable Content */}
          <div
            role="tabpanel"
            aria-label={tabs.find((x) => x.id === activeTab)?.label ?? t.settingsPanelTitle}
            className="flex min-h-0 flex-1 flex-col bg-[#0B0F14]"
          >
            {isSearching ? (
              <div
                data-testid="settings-search-count"
                className="flex items-center justify-between gap-2 border-b border-[#243040] bg-[#131A22]/85 px-5 py-2.5"
              >
                <span className="font-mono-tabular text-xs font-semibold text-[#00E5FF]">
                  {t.settingsSearchMatchCount(searchMatches.length)}
                </span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9]"
                >
                  {t.settingsClearSearchBtn}
                </button>
              </div>
            ) : (
              (() => {
                const anchors = WORKSPACE_SETTINGS_SECTIONS_BY_TAB[activeTab];
                return (
                  <div className="flex items-center justify-between gap-2 border-b border-[#243040] bg-[#131A22]/80 px-4 sm:px-5">
                    <nav
                      aria-label={language === 'ar' ? 'انتقال سريع للأقسام' : 'Quick section jump'}
                      className="no-scrollbar flex items-center gap-1 overflow-x-auto"
                    >
                      {anchors.map((sec, sIdx) => {
                        const isSecActive =
                          activeSectionId === sec.id ||
                          (activeSectionId === null && sIdx === 0);
                        return (
                          <button
                            key={sec.id}
                            type="button"
                            data-testid={`settings-anchor-${sec.id}`}
                            aria-current={isSecActive ? 'location' : undefined}
                            onClick={() => handleJumpToSection(sec.id)}
                            className={`shrink-0 border-b-2 px-2.5 py-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                              isSecActive
                                ? 'border-[#00E5FF] text-[#00E5FF]'
                                : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
                            }`}
                          >
                            {language === 'ar' ? sec.titleAr : sec.titleEn}
                          </button>
                        );
                      })}
                    </nav>

                    {activeTabModCount > 0 && (
                      <button
                        type="button"
                        data-testid="settings-reset-tab-btn"
                        onClick={handleResetActiveTab}
                        className="flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#00E5FF] whitespace-nowrap"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden="true" />
                        <span>{t.settingsResetTabBtn}</span>
                      </button>
                    )}
                  </div>
                );
              })()
            )}

            <div
              ref={scrollContainerRef}
              onScroll={handleContentScroll}
              className="relative min-h-0 flex-1 overflow-y-auto pb-6"
            >
              {isSearching && searchMatches.length === 0 ? (
                <div className="m-5 flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-[#243040] bg-[#131A22]/50 p-10 text-center">
                  <p className="text-xs font-medium text-[#94A3B8]">{t.settingsNoMatches}</p>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="rounded-lg border border-[#243040] bg-[#1B2430] px-3.5 py-1.5 text-xs font-semibold text-[#00E5FF] hover:border-[#00E5FF]"
                  >
                    {t.settingsClearSearchBtn}
                  </button>
                </div>
              ) : (
                <>
                  {showBlock('DISPLAY', ['sheetTheme', 'cadLineWeight']) &&
                    renderSheetAppearanceBlock()}
                  {showBlock('DISPLAY', [
                    'showMeasurementLabels',
                    'measurementLabelSize',
                    'showSegmentLengths',
                    'highlightLayerShapes',
                  ]) && renderOverlaysBlock()}
                  {showBlock('DISPLAY', ['preferredStrokeStyle']) && renderLineStyleBlock()}

                  {showBlock('SNAP_DRAW', [
                    'snapEnabled',
                    'geometrySnapEnabled',
                    'orthoEnabled',
                    'commonAngleSnap',
                  ]) && renderPrecisionSnapBlock()}
                  {showBlock('SNAP_DRAW', ['chainMode', 'hoverMeasureEnabled']) &&
                    renderDrawingFlowBlock()}
                  {showBlock('SNAP_DRAW', [
                    'ductSnapMode',
                    'clearanceLaserMode',
                    'minClearanceMm',
                  ]) && renderToolDefaultsBlock()}

                  {showBlock('HVAC_STANDARDS', [
                    'ductDimensionUnit',
                    'ductGaugeGuideline',
                    'ductInsulation',
                  ]) && renderDuctSpecsBlock()}
                  {showBlock('HVAC_STANDARDS', ['ductSheetSize']) && renderSheetSizeBlock()}

                  {showBlock('GENERAL', ['language', 'defaultUnit']) && renderLocaleUnitsBlock()}
                  {showBlock('GENERAL', ['applyScaleToAllPages']) &&
                    renderCalibrationScopeBlock()}
                  {showBlock('GENERAL', ['workspaceActions']) && renderActionsResetBlock()}
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export const WorkspaceSettingsPanel = React.memo(WorkspaceSettingsPanelComponent);
