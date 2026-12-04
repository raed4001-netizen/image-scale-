import React, { useMemo, useRef, useState } from 'react';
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
  WORKSPACE_SETTINGS_TAB_ORDER,
  WorkspaceSettingsTabId,
  buildWorkspaceSettingsResetPatch,
  countModifiedSettingsByTab,
  filterSettingsCatalog,
  getNextTabId,
} from '../utils/settingsTabsConfig';
import {
  DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
  DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
  MAX_COMMON_ANGLE_THRESHOLD_DEG,
  MIN_COMMON_ANGLE_THRESHOLD_DEG,
  clampCommonAngleThresholdDeg,
} from '../utils/snapEngine';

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
    className="flex min-h-[52px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-start transition-colors hover:bg-[#1B2430]/45"
  >
    <div className="min-w-0 flex-1">
      <div className="text-xs font-semibold text-[#F1F5F9]">{title}</div>
      <div className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">{description}</div>
    </div>
    <span
      aria-hidden="true"
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
        checked
          ? 'border-[#00E5FF] bg-[#00E5FF]/25'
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

export const WorkspaceSettingsPanel: React.FC<WorkspaceSettingsPanelProps> = ({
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
  const tabButtonRefs = useRef<Partial<Record<WorkspaceSettingsTabId, HTMLButtonElement | null>>>({});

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

  const searchMatches = useMemo(
    () => filterSettingsCatalog(searchQuery, language),
    [searchQuery, language]
  );
  const isSearching = searchQuery.trim().length > 0;
  const matchedIds = useMemo(() => new Set(searchMatches.map((m) => m.id)), [searchMatches]);

  if (!isOpen) return null;

  const tabs: {
    id: WorkspaceSettingsTabId;
    label: string;
    icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
    accent: string;
  }[] = [
    { id: 'DISPLAY', label: t.settingsTabDisplay, icon: Eye, accent: '#00E5FF' },
    { id: 'SNAP_DRAW', label: t.settingsTabSnapDraw, icon: Compass, accent: '#34D399' },
    { id: 'HVAC_STANDARDS', label: t.settingsTabHvac, icon: Wind, accent: '#F59E0B' },
    { id: 'GENERAL', label: t.settingsTabGeneral, icon: Globe, accent: '#A78BFA' },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent, tabId: WorkspaceSettingsTabId) => {
    const next = getNextTabId(WORKSPACE_SETTINGS_TAB_ORDER, tabId, e.key, isRtl);
    if (!next) return;
    e.preventDefault();
    onChangeTab(next);
    tabButtonRefs.current[next]?.focus();
  };

  const showBlock = (tabId: WorkspaceSettingsTabId, settingIds: string[]) => {
    if (!isSearching) return activeTab === tabId;
    return settingIds.some((id) => matchedIds.has(id));
  };

  const renderSheetAppearanceBlock = () => (
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupSheetAppearance}
        </h3>
      </div>

      <div className="divide-y divide-[#243040]/70">
        {(!isSearching || matchedIds.has('sheetTheme')) && (
          <div className="space-y-2 p-3.5">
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
                className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  !cadDarkMode
                    ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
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
                className={`flex min-h-[44px] items-center justify-center gap-2 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                  cadDarkMode
                    ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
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
          <div className="space-y-2 p-3.5">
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
                    className={`font-mono-tabular min-h-[42px] rounded-lg border px-2 text-xs font-bold transition-colors ${
                      active
                        ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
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
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupOverlays}
        </h3>
      </div>
      <div className="divide-y divide-[#243040]/70">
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
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="flex items-center justify-between border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupLineStyle}
        </h3>
        <Palette className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden="true" />
      </div>
      <div className="space-y-3 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-[#CBD5E1]">{t.lineColorLabel}</span>
          <div className="flex flex-wrap items-center gap-2">
            {LINE_COLOR_PALETTE.map((hex) => {
              const active = preferredStrokeColor === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdatePreferences({ preferredStrokeColor: hex })}
                  aria-label={t.colorNames[hex] ?? hex}
                  aria-pressed={active}
                  className={`h-8 w-8 rounded-full border transition-transform sm:h-7 sm:w-7 ${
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
                  className={`min-h-[42px] rounded-lg border px-2 text-xs font-semibold transition-colors ${
                    active
                      ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                      : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {wLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );

  const renderPrecisionSnapBlock = () => (
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="flex items-center justify-between border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupPrecisionSnap}
        </h3>
        <Magnet className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
      </div>
      <div className="divide-y divide-[#243040]/70">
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
          <div className="divide-y divide-[#243040]/50">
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
              className={`space-y-3 px-3.5 py-3 transition-opacity ${
                commonAngleSnapEnabled ? 'opacity-100' : 'opacity-45'
              }`}
            >
              <div className="space-y-1.5">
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
                    className="font-mono-tabular rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-1.5 py-0.5 text-[11px] font-bold text-[#38BDF8]"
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
                    className="h-1.5 flex-1 cursor-pointer accent-[#38BDF8] disabled:cursor-not-allowed"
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
                      className="flex h-7 w-7 items-center justify-center rounded border border-[#243040] bg-[#131A22] text-xs font-bold text-[#CBD5E1] hover:border-[#38BDF8]/60 hover:text-[#38BDF8] disabled:opacity-40"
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
                      className="flex h-7 w-7 items-center justify-center rounded border border-[#243040] bg-[#131A22] text-xs font-bold text-[#CBD5E1] hover:border-[#38BDF8]/60 hover:text-[#38BDF8] disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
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
                    className="font-mono-tabular rounded border border-[#F59E0B]/40 bg-[#F59E0B]/10 px-1.5 py-0.5 text-[11px] font-bold text-[#F59E0B]"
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
                    className="h-1.5 flex-1 cursor-pointer accent-[#F59E0B] disabled:cursor-not-allowed"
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
                      className="flex h-7 w-7 items-center justify-center rounded border border-[#243040] bg-[#131A22] text-xs font-bold text-[#CBD5E1] hover:border-[#F59E0B]/60 hover:text-[#F59E0B] disabled:opacity-40"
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
                      className="flex h-7 w-7 items-center justify-center rounded border border-[#243040] bg-[#131A22] text-xs font-bold text-[#CBD5E1] hover:border-[#F59E0B]/60 hover:text-[#F59E0B] disabled:opacity-40"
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
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupDrawingFlow}
        </h3>
      </div>
      <div className="divide-y divide-[#243040]/70">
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
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupToolDefaults}
        </h3>
      </div>
      <div className="divide-y divide-[#243040]/70">
        {(!isSearching || matchedIds.has('ductSnapMode')) && (
          <div className="space-y-2 p-3.5">
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">{t.ductSnapModeLabel}</div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.settingsDescDuctSnapMode}</div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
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
                        ? 'border-[#F59E0B] bg-[#F59E0B]/15 text-[#F59E0B]'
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
          <div className="space-y-2 p-3.5">
            <div>
              <div className="text-xs font-semibold text-[#F1F5F9]">
                {language === 'ar' ? 'وضع ليزر الخلوص' : 'Clearance Laser Mode'}
              </div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.settingsDescClearanceMode}</div>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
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
                        ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#22D3EE]'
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
      </div>
    </section>
  );

  const renderDuctSpecsBlock = () => (
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="flex items-center justify-between border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupDuctSpecs}
        </h3>
        <SlidersHorizontal className="h-3.5 w-3.5 text-[#F59E0B]" aria-hidden="true" />
      </div>
      <div className="divide-y divide-[#243040]/70">
        {(!isSearching || matchedIds.has('ductDimensionUnit')) && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#F1F5F9]">{t.ductDimUnitLabel}</div>
              <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.settingsDescDuctDimUnit}</div>
            </div>
            <div className="flex items-center rounded-lg border border-[#243040] bg-[#131A22] p-1" dir="ltr">
              {(['mm', 'cm'] as const).map((unitOpt) => {
                const active = ductDimUnit === unitOpt;
                return (
                  <button
                    key={unitOpt}
                    type="button"
                    data-testid={`settings-duct-unit-${unitOpt}`}
                    aria-pressed={active}
                    onClick={() => onUpdatePreferences({ ductDimensionUnit: unitOpt })}
                    className={`font-mono-tabular min-h-[36px] rounded-md px-3.5 text-xs font-bold transition-colors ${
                      active
                        ? 'bg-[#F59E0B] text-[#0B0F14]'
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
          <div className="space-y-2.5 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-[#F1F5F9]">{t.ductGuidelineTitle}</div>
                <div className="mt-0.5 text-[11px] text-[#94A3B8]">{t.ductGuidelineSubtitle}</div>
              </div>
              <span className="font-mono-tabular text-[11px] font-semibold text-[#38BDF8]">
                {activeGuideline.rules.length} {language === 'ar' ? 'نطاقات' : 'tiers'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              <button
                type="button"
                aria-pressed={activePreset === 'SMACNA'}
                onClick={() => onUpdatePreferences({ ductGaugeGuideline: DEFAULT_SMACNA_GUIDELINE })}
                className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activePreset === 'SMACNA'
                    ? 'border-[#38BDF8] bg-[#38BDF8]/18 text-[#38BDF8]'
                    : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#38BDF8]/60'
                }`}
              >
                {t.ductGuidelinePresetSmacna}
              </button>
              <button
                type="button"
                aria-pressed={activePreset === 'METRIC'}
                onClick={() => onUpdatePreferences({ ductGaugeGuideline: METRIC_05_TO_125_GUIDELINE })}
                className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activePreset === 'METRIC'
                    ? 'border-[#00E5FF] bg-[#00E5FF]/18 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/60'
                }`}
              >
                {t.ductGuidelinePresetMetric}
              </button>
              <button
                type="button"
                aria-pressed={activePreset === 'HEAVY'}
                onClick={() => onUpdatePreferences({ ductGaugeGuideline: HEAVY_05_TO_125_GUIDELINE })}
                className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activePreset === 'HEAVY'
                    ? 'border-[#F59E0B] bg-[#F59E0B]/18 text-[#F59E0B]'
                    : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#F59E0B]/60'
                }`}
              >
                {t.ductGuidelinePresetHeavy}
              </button>
              <button
                type="button"
                aria-pressed={activePreset === 'SHOP_WIDTH'}
                onClick={() => onUpdatePreferences({ ductGaugeGuideline: SHOP_WIDTH_GUIDELINE_CONFIG })}
                className={`min-h-[40px] rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                  activePreset === 'SHOP_WIDTH'
                    ? 'border-[#34D399] bg-[#34D399]/18 text-[#34D399]'
                    : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#34D399]/60'
                }`}
              >
                {t.ductGuidelinePresetShopWidth}
              </button>
            </div>

            {onOpenDuctGuideline && (
              <button
                type="button"
                data-testid="settings-open-full-guideline-btn"
                onClick={() => {
                  onClose();
                  onOpenDuctGuideline();
                }}
                className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg border border-[#38BDF8]/50 bg-[#38BDF8]/10 px-3 text-xs font-semibold text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/20"
              >
                <Ruler className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.settingsOpenFullGuidelineBtn}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );

  const renderSheetSizeBlock = () => (
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="flex items-center justify-between border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupSheetDimensions}
        </h3>
        <span dir="ltr" className="font-mono-tabular text-[11px] font-bold text-[#38BDF8]">
          {sheetAreaSqM.toFixed(2)} m² / {language === 'ar' ? 'لوح' : 'sheet'}
        </span>
      </div>
      <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2">
        <div className="space-y-1.5">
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
              className="font-mono-tabular min-h-[38px] w-20 rounded-md border border-[#243040] bg-[#131A22] px-2 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#38BDF8]"
            />
          </div>
          <div className="flex flex-wrap gap-1" dir="ltr">
            {[0.5, 0.75, 1.0, 1.22, 1.25].map((w) => (
              <button
                key={w}
                type="button"
                onClick={() => onUpdatePreferences({ ductSheetWidthM: w })}
                className={`font-mono-tabular min-h-[32px] rounded border px-2 text-[11px] font-semibold transition-colors ${
                  Math.abs(activeSheetW - w) < 0.005
                    ? 'border-[#38BDF8] bg-[#38BDF8] text-[#0B0F14]'
                    : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {w.toFixed(2)}m
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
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
              className="font-mono-tabular min-h-[38px] w-20 rounded-md border border-[#243040] bg-[#131A22] px-2 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#38BDF8]"
            />
          </div>
          <div className="flex flex-wrap gap-1" dir="ltr">
            {[2.0, 2.44, 2.5, 3.0].map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => onUpdatePreferences({ ductSheetLengthM: l })}
                className={`font-mono-tabular min-h-[32px] rounded border px-2 text-[11px] font-semibold transition-colors ${
                  Math.abs(activeSheetL - l) < 0.005
                    ? 'border-[#38BDF8] bg-[#38BDF8] text-[#0B0F14]'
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
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupLocaleUnits}
        </h3>
      </div>
      <div className="divide-y divide-[#243040]/70">
        {(!isSearching || matchedIds.has('language')) && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5">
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
                className={`min-h-[36px] rounded-md px-3 text-xs font-semibold transition-colors ${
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
                className={`min-h-[36px] rounded-md px-3 text-xs font-semibold transition-colors ${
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
          <div className="space-y-2 p-3.5">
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
                    className={`font-mono-tabular min-h-[40px] rounded-lg border px-2 text-xs font-bold transition-colors ${
                      active
                        ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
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
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="flex items-center justify-between border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupCalibrationScope}
        </h3>
        <Layers className="h-3.5 w-3.5 text-[#FFB300]" aria-hidden="true" />
      </div>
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
    <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
      <div className="border-b border-[#243040] bg-[#131A22] px-3.5 py-2">
        <h3 className="text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
          {t.settingsGroupActionsReset}
        </h3>
      </div>
      <div className="flex flex-col gap-2 p-3.5 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenShortcuts();
          }}
          className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#243040] bg-[#131A22] px-3 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF]"
        >
          <HelpCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t.settingsOpenShortcutsBtn}</span>
        </button>
        <button
          type="button"
          data-testid="settings-reset-defaults-btn"
          onClick={() => {
            onUpdatePreferences(
              buildWorkspaceSettingsResetPatch(DEFAULT_SHEET_WIDTH_M, DEFAULT_SHEET_LENGTH_M)
            );
            onChangeClearanceLaserMode('AUTO_PAIR');
            setResetFeedback(true);
            setTimeout(() => setResetFeedback(false), 2600);
          }}
          className="flex min-h-[42px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-3 text-xs font-semibold text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/20"
        >
          {resetFeedback ? (
            <Check className="h-4 w-4 shrink-0 text-[#34D399]" aria-hidden="true" />
          ) : (
            <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>{resetFeedback ? t.settingsResetDoneNotice : t.settingsResetDefaultsBtn}</span>
        </button>
      </div>
    </section>
  );

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.settingsPanelTitle}
        data-testid="display-settings-popover"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[88dvh] max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#243040] bg-[#131A22] shadow-2xl sm:h-[620px] sm:max-h-[86vh] sm:max-w-3xl sm:rounded-2xl"
      >
        {/* Mobile grab affordance */}
        <div className="flex justify-center pt-1.5 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        {/* Header + Quick Search */}
        <div className="space-y-2.5 border-b border-[#243040] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
              <h2 className="truncate text-sm font-bold text-[#F1F5F9]">{t.settingsPanelTitle}</h2>
            </div>
            <button
              type="button"
              data-testid="settings-close-btn"
              onClick={onClose}
              aria-label={t.cancel}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-[32px] sm:min-w-[32px]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute start-3 h-3.5 w-3.5 text-[#64748B]"
              aria-hidden="true"
            />
            <input
              type="text"
              data-testid="settings-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.settingsSearchPlaceholder}
              aria-label={t.settingsSearchPlaceholder}
              className="min-h-[40px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] ps-9 pe-9 py-1.5 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[34px] sm:text-xs"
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
        </div>

        {/* Body: Organized Tab Navigation Rail + Scrollable Content */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {/* Tab Rail (Horizontal single-line strip on mobile, vertical sidebar on desktop) */}
          {!isSearching && (
            <div
              role="tablist"
              aria-label={t.settingsPanelTitle}
              className="no-scrollbar flex shrink-0 items-center gap-1 overflow-x-auto border-b border-[#243040] bg-[#0B0F14]/80 px-2.5 py-2 sm:w-52 sm:flex-col sm:items-stretch sm:gap-1 sm:overflow-y-auto sm:border-b-0 sm:border-e sm:p-2.5"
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
                    onClick={() => onChangeTab(tab.id)}
                    className={`flex min-h-[42px] shrink-0 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[40px] ${
                      active
                        ? 'border-[#243040] bg-[#1B2430] text-[#F1F5F9]'
                        : 'border-transparent text-[#94A3B8] hover:bg-[#131A22] hover:text-[#F1F5F9]'
                    }`}
                    style={
                      active
                        ? {
                            borderColor: `${tab.accent}55`,
                          }
                        : undefined
                    }
                  >
                    <span className="flex items-center gap-2">
                      <Icon
                        className="h-4 w-4 shrink-0"
                        style={{ color: active ? tab.accent : '#64748B' }}
                        aria-hidden="true"
                      />
                      <span>{tab.label}</span>
                    </span>
                    {modCount > 0 && (
                      <span
                        className="font-mono-tabular text-[11px] font-bold"
                        style={{ color: tab.accent }}
                      >
                        {modCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Tab Panel Content / Filtered Search Results */}
          <div
            role="tabpanel"
            aria-label={tabs.find((x) => x.id === activeTab)?.label ?? t.settingsPanelTitle}
            className="min-h-0 flex-1 space-y-3.5 overflow-y-auto p-3.5 sm:p-4"
          >
            {isSearching && searchMatches.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#243040] bg-[#0B0F14]/50 p-8 text-center">
                <p className="text-xs font-medium text-[#94A3B8]">{t.settingsNoMatches}</p>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="rounded-lg border border-[#243040] bg-[#1B2430] px-3 py-1.5 text-xs font-semibold text-[#00E5FF] hover:border-[#00E5FF]"
                >
                  {t.settingsClearSearchBtn}
                </button>
              </div>
            ) : (
              <>
                {showBlock('DISPLAY', ['sheetTheme', 'cadLineWeight']) && renderSheetAppearanceBlock()}
                {showBlock('DISPLAY', [
                  'showMeasurementLabels',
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
                {showBlock('SNAP_DRAW', ['ductSnapMode', 'clearanceLaserMode']) &&
                  renderToolDefaultsBlock()}

                {showBlock('HVAC_STANDARDS', ['ductDimensionUnit', 'ductGaugeGuideline']) &&
                  renderDuctSpecsBlock()}
                {showBlock('HVAC_STANDARDS', ['ductSheetSize']) && renderSheetSizeBlock()}

                {showBlock('GENERAL', ['language', 'defaultUnit']) && renderLocaleUnitsBlock()}
                {showBlock('GENERAL', ['applyScaleToAllPages']) && renderCalibrationScopeBlock()}
                {showBlock('GENERAL', ['workspaceActions']) && renderActionsResetBlock()}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
