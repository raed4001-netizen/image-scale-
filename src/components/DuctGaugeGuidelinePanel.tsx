import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Layers,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  TableProperties,
  Trash2,
} from 'lucide-react';
import {
  AppLanguage,
  DuctGaugeGuidelineConfig,
  SmacnaGaugeCode,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  computeGuidelineRangeBrackets,
  computeSheetAreaSqM,
  DEFAULT_SHEET_LENGTH_M,
  DEFAULT_SHEET_WIDTH_M,
  DEFAULT_SMACNA_GUIDELINE,
  HEAVY_05_TO_125_GUIDELINE,
  METRIC_05_TO_125_GUIDELINE,
  QUICK_SIZE_BRACKETS_METERS,
  removeGuidelineRule,
  SMACNA_GAUGE_CODES,
  SMACNA_GAUGE_LIST,
  upsertGuidelineRule,
} from '../utils/smacnaGaugeGuideline';
import { SHOP_WIDTH_GUIDELINE_CONFIG } from '../utils/ductAreaWeightFormulas';
import {
  GUIDELINE_SUBTAB_ORDER,
  GuidelineSubTabId,
  getNextTabId,
} from '../utils/settingsTabsConfig';
import type { CustomOrderAccessoryItem } from '../utils/hvacProcurementOrder';
import { DuctFittingCalculatorSection } from './DuctFittingCalculatorSection';

interface DuctGaugeGuidelinePanelProps {
  language: AppLanguage;
  guideline: DuctGaugeGuidelineConfig;
  sheetWidthM: number;
  sheetLengthM: number;
  isWideView?: boolean;
  requestedSubTab?: GuidelineSubTabId | null;
  onConsumedRequestedSubTab?: () => void;
  onUpdateGuideline: (cfg: DuctGaugeGuidelineConfig) => void;
  onUpdateSheetSize: (widthM: number, lengthM: number) => void;
  onAddTakeoffItemsToProject?: (items: CustomOrderAccessoryItem[]) => void;
}

export const DuctGaugeGuidelinePanel: React.FC<DuctGaugeGuidelinePanelProps> = ({
  language,
  guideline,
  sheetWidthM,
  sheetLengthM,
  isWideView = false,
  requestedSubTab = null,
  onConsumedRequestedSubTab,
  onUpdateGuideline,
  onUpdateSheetSize,
  onAddTakeoffItemsToProject,
}) => {
  const t = TRANSLATIONS[language];
  const isRtl = language === 'ar';
  const [subTab, setSubTab] = useState<GuidelineSubTabId>(requestedSubTab ?? 'RULES');
  const [newRuleMaxM, setNewRuleMaxM] = useState<string>('0.85');
  const [newRuleGauge, setNewRuleGauge] = useState<SmacnaGaugeCode>('22 Ga');
  const subTabRefs = useRef<Partial<Record<GuidelineSubTabId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    if (!requestedSubTab) return;
    setSubTab(requestedSubTab);
    requestAnimationFrame(() => {
      subTabRefs.current[requestedSubTab]?.scrollIntoView({
        block: 'nearest',
        inline: 'nearest',
      });
    });
    onConsumedRequestedSubTab?.();
  }, [requestedSubTab, onConsumedRequestedSubTab]);

  const sheetAreaSqM = computeSheetAreaSqM(sheetWidthM, sheetLengthM);
  const brackets = useMemo(() => computeGuidelineRangeBrackets(guideline), [guideline]);

  const activePreset = useMemo(() => {
    const serialize = (g: DuctGaugeGuidelineConfig) =>
      `${g.rules.map((r) => `${r.maxDimMm}:${r.gaugeLabel}`).join(',')}|${g.upperGaugeLabel}`;
    const current = serialize(guideline);
    if (current === serialize(SHOP_WIDTH_GUIDELINE_CONFIG)) return 'SHOP_WIDTH';
    if (current === serialize(DEFAULT_SMACNA_GUIDELINE)) return 'SMACNA';
    if (current === serialize(METRIC_05_TO_125_GUIDELINE)) return 'METRIC';
    if (current === serialize(HEAVY_05_TO_125_GUIDELINE)) return 'HEAVY';
    return 'CUSTOM';
  }, [guideline]);

  const subTabs: {
    id: GuidelineSubTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    accent: string;
  }[] = [
    { id: 'RULES', label: t.guidelineSubTabRules, icon: SlidersHorizontal, accent: '#38BDF8' },
    { id: 'SHEET_WEIGHTS', label: t.guidelineSubTabWeights, icon: TableProperties, accent: '#34D399' },
    { id: 'CALCULATOR', label: t.guidelineSubTabCalculator, icon: Calculator, accent: '#00E5FF' },
  ];

  const handleSubTabKeyDown = (e: React.KeyboardEvent, id: GuidelineSubTabId) => {
    const next = getNextTabId(GUIDELINE_SUBTAB_ORDER, id, e.key, isRtl);
    if (!next) return;
    e.preventDefault();
    setSubTab(next);
    subTabRefs.current[next]?.focus();
  };

  return (
    <div data-testid="duct-guideline-panel" className="space-y-3 text-xs">
      {/* Crisp Sub-Navigation Tabs + Context Summary */}
      <div className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/90">
        <div
          role="tablist"
          aria-label={t.ductGuidelineTitle}
          className="no-scrollbar flex items-center gap-1 overflow-x-auto border-b border-[#243040] bg-[#131A22] px-2 pt-1.5"
        >
          {subTabs.map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                ref={(el) => {
                  subTabRefs.current[item.id] = el;
                }}
                type="button"
                role="tab"
                data-testid={`duct-guideline-subtab-${item.id.toLowerCase()}`}
                aria-selected={active}
                tabIndex={active ? 0 : -1}
                onKeyDown={(e) => handleSubTabKeyDown(e, item.id)}
                onClick={() => setSubTab(item.id)}
                className={`flex min-h-[40px] shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[36px] ${
                  active
                    ? 'text-[#F1F5F9]'
                    : 'border-transparent text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
                style={active ? { borderColor: item.accent, color: item.accent } : undefined}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px] text-[#94A3B8]">
          <div className="flex items-center gap-2 font-mono-tabular" dir="ltr">
            <Layers className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" aria-hidden="true" />
            <span className="font-semibold text-[#F1F5F9]">
              {sheetWidthM.toFixed(2)}×{sheetLengthM.toFixed(2)}m
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-[#34D399]">{sheetAreaSqM.toFixed(2)} m²</span>
            <span aria-hidden="true">·</span>
            <span>{brackets.length} tiers</span>
          </div>

          <button
            type="button"
            data-testid="duct-guideline-reset"
            onClick={() => {
              onUpdateGuideline(DEFAULT_SMACNA_GUIDELINE);
              onUpdateSheetSize(DEFAULT_SHEET_WIDTH_M, DEFAULT_SHEET_LENGTH_M);
            }}
            className="flex shrink-0 items-center gap-1 rounded-md border border-[#243040] bg-[#131A22] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#38BDF8] hover:text-[#38BDF8]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>{t.ductGuidelineResetBtn}</span>
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: Presets & Size-to-Gauge Rules */}
      {subTab === 'RULES' && (
        <div className="space-y-3">
          {/* Header & Presets Bar */}
          <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
            <div className="border-b border-[#243040] bg-[#131A22] px-3.5 py-2.5">
              <h3 className="truncate text-xs font-bold text-[#F1F5F9]">{t.ductGuidelineTitle}</h3>
              <p className="mt-0.5 text-[11px] text-[#94A3B8]">{t.ductGuidelineSubtitle}</p>
            </div>

            <div className="grid grid-cols-2 gap-1.5 px-3.5 py-2.5 sm:flex sm:flex-wrap sm:items-center">
              <button
                type="button"
                data-testid="duct-guideline-preset-smacna"
                aria-pressed={activePreset === 'SMACNA'}
                onClick={() => onUpdateGuideline(DEFAULT_SMACNA_GUIDELINE)}
                className={`min-h-[38px] rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[32px] ${
                  activePreset === 'SMACNA'
                    ? 'border-[#38BDF8] bg-[#38BDF8]/18 text-[#38BDF8]'
                    : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#38BDF8]/60'
                }`}
              >
                {t.ductGuidelinePresetSmacna}
              </button>
              <button
                type="button"
                data-testid="duct-guideline-preset-metric"
                aria-pressed={activePreset === 'METRIC'}
                onClick={() => onUpdateGuideline(METRIC_05_TO_125_GUIDELINE)}
                className={`min-h-[38px] rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[32px] ${
                  activePreset === 'METRIC'
                    ? 'border-[#00E5FF] bg-[#00E5FF]/18 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/60'
                }`}
              >
                {t.ductGuidelinePresetMetric}
              </button>
              <button
                type="button"
                data-testid="duct-guideline-preset-heavy"
                aria-pressed={activePreset === 'HEAVY'}
                onClick={() => onUpdateGuideline(HEAVY_05_TO_125_GUIDELINE)}
                className={`min-h-[38px] rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[32px] ${
                  activePreset === 'HEAVY'
                    ? 'border-[#F59E0B] bg-[#F59E0B]/18 text-[#F59E0B]'
                    : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#F59E0B]/60'
                }`}
              >
                {t.ductGuidelinePresetHeavy}
              </button>
              <button
                type="button"
                data-testid="duct-guideline-preset-shop"
                aria-pressed={activePreset === 'SHOP_WIDTH'}
                onClick={() => onUpdateGuideline(SHOP_WIDTH_GUIDELINE_CONFIG)}
                className={`min-h-[38px] rounded-md border px-2.5 py-1 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[32px] ${
                  activePreset === 'SHOP_WIDTH'
                    ? 'border-[#34D399] bg-[#34D399]/18 text-[#34D399]'
                    : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#34D399]/60'
                }`}
              >
                {t.ductGuidelinePresetShopWidth}
              </button>
            </div>
          </section>

        {/* Structured Range-to-Gauge Table */}
        <section className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead className="border-b border-[#243040] bg-[#131A22] text-[#94A3B8]">
                <tr>
                  <th className="px-3 py-2 text-start font-semibold">{t.ductGuidelineRangeCol}</th>
                  <th className="px-2 py-2 text-start font-semibold">{t.ductGuidelineGaugeLabel}</th>
                  <th className="px-2 py-2 text-end font-semibold">{t.ductGuidelineThickCol}</th>
                  <th className="px-2 py-2 text-end font-semibold">{t.ductGuidelineKgPerSqMCol}</th>
                  <th className="px-2 py-2 text-end font-semibold">{t.ductGuidelineKgPerSheetCol}</th>
                  <th className="w-8 px-2 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#243040]/70 font-mono-tabular">
                {brackets.map((b) => (
                  <tr
                    key={b.id}
                    data-testid={
                      b.isUpper
                        ? 'duct-guideline-rule-upper'
                        : `duct-guideline-rule-${b.maxDimMm}`
                    }
                    className={b.isUpper ? 'bg-[#131A22]/75' : 'hover:bg-[#1B2430]/40'}
                  >
                    <td className="px-2.5 py-2 align-middle whitespace-nowrap" dir="ltr">
                      <div className={`font-bold whitespace-nowrap ${b.isUpper ? 'text-[#F59E0B]' : 'text-[#F1F5F9]'}`}>
                        {b.rangeMetersLabel}
                      </div>
                      <div className="text-[10px] text-[#64748B] whitespace-nowrap">{b.rangeMmLabel}</div>
                    </td>
                    <td className="px-2 py-2 align-middle" dir="ltr">
                      <select
                        data-testid={
                          b.isUpper
                            ? 'duct-guideline-upper-gauge'
                            : `duct-guideline-rule-gauge-${b.maxDimMm}`
                        }
                        aria-label={
                          b.isUpper
                            ? t.ductGuidelineUpperGaugeLabel
                            : `${b.maxDimMm}mm ${t.ductGuidelineGaugeLabel}`
                        }
                        value={b.gaugeLabel}
                        onChange={(e) => {
                          const nextGauge = e.target.value as SmacnaGaugeCode;
                          if (b.isUpper) {
                            onUpdateGuideline({
                              ...guideline,
                              upperGaugeLabel: nextGauge,
                            });
                          } else {
                            onUpdateGuideline({
                              ...guideline,
                              rules: guideline.rules.map((r) =>
                                r.id === b.id ? { ...r, gaugeLabel: nextGauge } : r
                              ),
                            });
                          }
                        }}
                        className={`rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-[11px] font-bold outline-none ${
                          b.isUpper
                            ? 'text-[#F59E0B] focus:border-[#F59E0B]'
                            : 'text-[#38BDF8] focus:border-[#38BDF8]'
                        }`}
                      >
                        {SMACNA_GAUGE_CODES.map((code) => (
                          <option key={code} value={code}>
                            {code}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 text-end align-middle text-[#CBD5E1] whitespace-nowrap" dir="ltr">
                      {b.spec.thicknessMm.toFixed(2)} mm
                    </td>
                    <td className="px-2 py-2 text-end align-middle font-semibold text-[#F59E0B] whitespace-nowrap" dir="ltr">
                      {b.spec.kgPerSqM.toFixed(2)}
                    </td>
                    <td className="px-2 py-2 text-end align-middle font-semibold text-[#34D399] whitespace-nowrap" dir="ltr">
                      {(b.spec.kgPerSqM * sheetAreaSqM).toFixed(1)}
                    </td>
                    <td className="px-2 py-2 text-end align-middle">
                      {!b.isUpper && guideline.rules.length > 1 && (
                        <button
                          type="button"
                          aria-label={`${t.deleteAction} ${b.maxDimMm}mm`}
                          onClick={() => onUpdateGuideline(removeGuidelineRule(guideline, b.id))}
                          className="rounded p-1 text-[#64748B] transition-colors hover:text-[#FB7185]"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Add / Update Custom Bracket Row (0.50m - 1.25m+) */}
          <div className="space-y-2 border-t border-[#243040] bg-[#131A22]/80 px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-1" dir="ltr">
              {QUICK_SIZE_BRACKETS_METERS.map((mVal) => (
                <button
                  key={mVal}
                  type="button"
                  onClick={() => setNewRuleMaxM(mVal.toFixed(2))}
                  className={`font-mono-tabular rounded border px-2 py-0.5 text-[10.5px] font-semibold transition-colors ${
                    Number(newRuleMaxM) === mVal
                      ? 'border-[#00E5FF] bg-[#00E5FF]/18 text-[#00E5FF]'
                      : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {mVal.toFixed(2)}m
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-1.5 text-[11px] text-[#94A3B8]">
                <span>{t.ductGuidelineMaxSizeMLabel}</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0.1"
                  max="3"
                  step="0.05"
                  data-testid="duct-guideline-new-max-m"
                  value={newRuleMaxM}
                  onChange={(e) => setNewRuleMaxM(e.target.value)}
                  className="font-mono-tabular w-16 rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-center text-[11px] font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
                />
              </label>

              <select
                data-testid="duct-guideline-new-gauge"
                aria-label={t.ductGuidelineGaugeLabel}
                value={newRuleGauge}
                onChange={(e) => setNewRuleGauge(e.target.value as SmacnaGaugeCode)}
                className="rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-[11px] font-bold text-[#38BDF8] outline-none focus:border-[#00E5FF]"
              >
                {SMACNA_GAUGE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>

              <button
                type="button"
                data-testid="duct-guideline-add-btn"
                onClick={() => {
                  const parsedM = Number(newRuleMaxM);
                  if (!Number.isFinite(parsedM) || parsedM < 0.05 || parsedM > 5) return;
                  onUpdateGuideline(upsertGuidelineRule(guideline, parsedM, newRuleGauge));
                }}
                className="ms-auto flex items-center gap-1 rounded-md bg-[#00E5FF] px-3 py-1 text-[11px] font-bold text-[#0B0F14] transition-colors hover:bg-[#38BDF8]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.ductGuidelineAddRuleBtn}</span>
              </button>
            </div>
          </div>
        </section>
        </div>
      )}

      {/* SUB-TAB 2: GI Sheet Size & SMACNA Reference Weight Chart */}
      {subTab === 'SHEET_WEIGHTS' && (
        <div
          className={
            isWideView ? 'grid grid-cols-1 gap-4 lg:grid-cols-12' : 'space-y-3.5'
          }
        >
        {/* GI Sheet / Coil Width & Length */}
        <section
          className={`rounded-xl border border-[#243040] bg-[#0B0F14]/85 p-3.5 ${
            isWideView ? 'lg:col-span-5 lg:self-start' : ''
          }`}
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-[#F1F5F9]">
              {t.ductGuidelineSheetWidthLabel} × {t.ductGuidelineSheetLengthLabel}
            </span>
            <span dir="ltr" className="font-mono-tabular text-[11px] font-bold text-[#38BDF8]">
              {sheetAreaSqM.toFixed(2)} m² / {language === 'ar' ? 'لوح' : 'sheet'}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="duct-sheet-width-input"
                  className="text-[10.5px] font-medium text-[#94A3B8]"
                >
                  {t.ductGuidelineSheetWidthLabel}
                </label>
                <input
                  id="duct-sheet-width-input"
                  type="number"
                  inputMode="decimal"
                  min="0.3"
                  max="3"
                  step="0.01"
                  data-testid="duct-guideline-sheet-width"
                  value={sheetWidthM}
                  onChange={(e) => onUpdateSheetSize(Number(e.target.value), sheetLengthM)}
                  className="font-mono-tabular w-20 rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-[11px] font-bold text-[#F1F5F9] outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div className="flex flex-wrap gap-1" dir="ltr">
                {[0.5, 0.75, 1.0, 1.22, 1.25].map((w) => (
                  <button
                    key={w}
                    type="button"
                    onClick={() => onUpdateSheetSize(w, sheetLengthM)}
                    className={`font-mono-tabular rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                      Math.abs(sheetWidthM - w) < 0.005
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
                  htmlFor="duct-sheet-length-input"
                  className="text-[10.5px] font-medium text-[#94A3B8]"
                >
                  {t.ductGuidelineSheetLengthLabel}
                </label>
                <input
                  id="duct-sheet-length-input"
                  type="number"
                  inputMode="decimal"
                  min="0.5"
                  max="6"
                  step="0.01"
                  data-testid="duct-guideline-sheet-length"
                  value={sheetLengthM}
                  onChange={(e) => onUpdateSheetSize(sheetWidthM, Number(e.target.value))}
                  className="font-mono-tabular w-20 rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-[11px] font-bold text-[#F1F5F9] outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div className="flex flex-wrap gap-1" dir="ltr">
                {[2.0, 2.44, 2.5, 3.0].map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => onUpdateSheetSize(sheetWidthM, l)}
                    className={`font-mono-tabular rounded border px-1.5 py-0.5 text-[10px] font-semibold transition-colors ${
                      Math.abs(sheetLengthM - l) < 0.005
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

        {/* Right / Secondary Column: Full SMACNA ASTM A653 G90 Reference Weight Chart (26 Ga - 16 Ga) */}
        <section
          data-testid="duct-guideline-weight-chart"
          className={`overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85 ${
            isWideView ? 'lg:col-span-7 lg:self-start' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#243040] bg-[#131A22] px-3.5 py-2.5">
            <h3 className="text-xs font-bold text-[#F1F5F9]">{t.ductGuidelineWeightChartBtn}</h3>
            <span className="font-mono-tabular text-[10px] text-[#94A3B8]">ASTM A653 G90</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[10.5px]" dir="ltr">
              <thead className="border-b border-[#243040] bg-[#131A22]/70 text-[#94A3B8]">
                <tr>
                  <th className="px-2 py-2 text-start font-semibold whitespace-nowrap">Gauge</th>
                  <th className="px-1.5 py-2 text-end font-semibold whitespace-nowrap">mm</th>
                  <th className="px-1.5 py-2 text-end font-semibold whitespace-nowrap">in</th>
                  <th className="px-1.5 py-2 text-end font-semibold whitespace-nowrap">kg/m²</th>
                  <th className="px-1.5 py-2 text-end font-semibold whitespace-nowrap">lb/ft²</th>
                  <th className="px-2 py-2 text-end font-semibold whitespace-nowrap">kg/Sht</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#243040]/60 font-mono-tabular">
                {SMACNA_GAUGE_LIST.map((g) => (
                  <tr key={g.gaugeLabel} className="hover:bg-[#1B2430]/40">
                    <td className="px-2 py-2 font-bold text-[#38BDF8] whitespace-nowrap">{g.gaugeLabel}</td>
                    <td className="px-1.5 py-2 text-end text-[#CBD5E1] whitespace-nowrap">{g.thicknessMm.toFixed(2)}</td>
                    <td className="px-1.5 py-2 text-end text-[#94A3B8] whitespace-nowrap">{g.thicknessIn.toFixed(4)}</td>
                    <td className="px-1.5 py-2 text-end font-semibold text-[#F59E0B] whitespace-nowrap">
                      {g.kgPerSqM.toFixed(2)}
                    </td>
                    <td className="px-1.5 py-2 text-end text-[#94A3B8] whitespace-nowrap">{g.lbPerSqFt.toFixed(3)}</td>
                    <td className="px-2 py-2 text-end font-bold text-[#34D399] whitespace-nowrap">
                      {(g.kgPerSqM * sheetAreaSqM).toFixed(1)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        </div>
      )}

      {/* SUB-TAB 3: Fitting Area & Weight Calculator */}
      {subTab === 'CALCULATOR' && (
        <div>
          <DuctFittingCalculatorSection
            language={language}
            sheetWidthM={sheetWidthM}
            sheetLengthM={sheetLengthM}
            onAddItemsToProject={onAddTakeoffItemsToProject}
          />
        </div>
      )}
    </div>
  );
};
