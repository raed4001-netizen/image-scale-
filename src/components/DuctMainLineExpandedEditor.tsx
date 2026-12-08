import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CornerUpRight,
  Cpu,
  Crosshair,
  ExternalLink,
  Plus,
  RotateCcw,
  Split,
  Trash2,
} from 'lucide-react';
import {
  AppLanguage,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctVertexFittingType,
  HvacSystemCategory,
  MeasurementItem,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  addMidpointVertexToDuctMeasurement,
  computeDuctOffsetGeometry,
  computeQuantitiesDuctDetails,
  deleteVertexFromDuctMeasurement,
  DUCT_VERTEX_FITTING_OPTIONS,
  formatDuctPointEventShortDetail,
  QuantitiesDuctRunDetails,
  updateDuctMeasurementMainLine,
  updateDuctMeasurementSegment,
  upsertDuctMeasurementVertexEvent,
} from '../utils/quantitiesDuctSummary';
import {
  centerlineToHeelRadiusMm,
  computeElbowArcLengthMm,
  getEffectiveElbowWidthMm,
} from '../utils/smartDuctPathEngine';

import {
  DuctDimUnit,
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from '../utils/hvacFittingAutoNameInfo';
import { DuctSegmentFittingFields } from './DuctSegmentFittingFields';
import { stepCycleIndex } from '../utils/ductFittingsNavEngine';

const SYSTEM_OPTIONS: readonly HvacSystemCategory[] = [
  'SUPPLY',
  'RETURN',
  'EXHAUST',
  'FRESH',
  'MAIN_DUCT',
  'FLEX',
  'OTHER',
] as const;

export interface DuctMeasurementUpdatePayload {
  points?: NormalizedPoint[];
  ductMeta: MeasurementItem['ductMeta'];
  label: string;
  pushUndo?: boolean;
}

interface DuctMainLineExpandedEditorProps {
  item: MeasurementItem;
  language: AppLanguage;
  calibration: PageCalibration | undefined;
  pageWidthPx: number;
  pageHeightPx: number;
  dimUnit?: DuctDimUnit;
  ductDetails?: QuantitiesDuctRunDetails | null;
  onUpdateDuctMeasurement?: (id: string, payload: DuctMeasurementUpdatePayload) => void;
  onAutoFillDuctSegmentFromCad?: (item: MeasurementItem, segIdx: number) => void;
  onStartPickLeaderForSegment?: (item: MeasurementItem, segIdx: number) => void;
  onOpenEditDuctSpecs?: (item: MeasurementItem) => void;
  onLocateRun?: (item: MeasurementItem) => void;
  onLocateSegment?: (item: MeasurementItem, segIdx: number) => void;
  onLocatePoint?: (item: MeasurementItem, vertexIndex: number) => void;
  onDeleteRun?: (id: string) => void;
  testIdPrefix?: string;
  initialFocusSegIdx?: number | null;
  initialFocusVertexIdx?: number | null;
  focusNonce?: number;
}

type DuctEditorSubTab = 'MAIN' | 'SEGMENTS' | 'POINTS';

export const DuctMainLineExpandedEditor: React.FC<DuctMainLineExpandedEditorProps> = ({
  item,
  language,
  calibration,
  pageWidthPx,
  pageHeightPx,
  dimUnit = 'mm',
  ductDetails: precomputedDetails,
  onUpdateDuctMeasurement,
  onAutoFillDuctSegmentFromCad,
  onStartPickLeaderForSegment,
  onOpenEditDuctSpecs,
  onLocateRun,
  onLocateSegment,
  onLocatePoint,
  onDeleteRun,
  testIdPrefix = 'quantity',
  initialFocusSegIdx,
  initialFocusVertexIdx,
  focusNonce,
}) => {
  const t = TRANSLATIONS[language];
  const [editorTab, setEditorTab] = useState<DuctEditorSubTab>(() =>
    initialFocusVertexIdx !== null && initialFocusVertexIdx !== undefined
      ? 'POINTS'
      : initialFocusSegIdx !== null && initialFocusSegIdx !== undefined
        ? 'SEGMENTS'
        : 'MAIN'
  );
  const [expandedSegKey, setExpandedSegKey] = useState<string | null>(
    initialFocusSegIdx !== null && initialFocusSegIdx !== undefined
      ? `${item.id}:${initialFocusSegIdx}`
      : null
  );
  const [expandedPointKey, setExpandedPointKey] = useState<string | null>(
    initialFocusVertexIdx !== null && initialFocusVertexIdx !== undefined
      ? `${item.id}:${initialFocusVertexIdx}`
      : null
  );

  React.useEffect(() => {
    if (initialFocusSegIdx !== null && initialFocusSegIdx !== undefined) {
      setEditorTab('SEGMENTS');
      setExpandedSegKey(`${item.id}:${initialFocusSegIdx}`);
    }
  }, [item.id, initialFocusSegIdx, focusNonce]);

  React.useEffect(() => {
    if (initialFocusVertexIdx !== null && initialFocusVertexIdx !== undefined) {
      setEditorTab('POINTS');
      setExpandedPointKey(`${item.id}:${initialFocusVertexIdx}`);
    }
  }, [item.id, initialFocusVertexIdx, focusNonce]);

  const w = calibration?.pageWidthPx ?? pageWidthPx;
  const h = calibration?.pageHeightPx ?? pageHeightPx;
  const opts = useMemo(
    () => ({
      language,
      calibration,
      aspectRatio: w / Math.max(1, h),
    }),
    [language, calibration, w, h]
  );

  const ductDetails = useMemo(() => {
    if (precomputedDetails) return precomputedDetails;
    return computeQuantitiesDuctDetails(item, calibration, w, h, language, dimUnit);
  }, [precomputedDetails, item, calibration, w, h, language, dimUnit]);

  if (!item.ductMeta || !ductDetails) return null;

  const dm = item.ductMeta;
  const isMainRound = dm.shape === 'ROUND' || dm.shape === 'FLEX';
  const segCount = Math.max(0, item.points.length - 1);
  const segSpecs = dm.segments ?? [];
  const effMainElbowWidth = getEffectiveElbowWidthMm(dm);

  const fc = ductDetails.fittingCounts;
  const ar = language === 'ar';
  const tallyItems = [
    fc.elbows90 > 0 ? `${fc.elbows90} ${ar ? 'كوع 90°' : '90° Elbow'}` : null,
    fc.elbows60 > 0 ? `${fc.elbows60} ${ar ? 'كوع 60°' : '60° Elbow'}` : null,
    fc.elbows45 > 0 ? `${fc.elbows45} ${ar ? 'كوع 45°' : '45° Elbow'}` : null,
    fc.elbows30 > 0 ? `${fc.elbows30} ${ar ? 'كوع 30°' : '30° Elbow'}` : null,
    fc.elbowsArc > 0 ? `${fc.elbowsArc} ${ar ? 'آرك' : 'Arc'}` : null,
    fc.offsets > 0 ? `${fc.offsets} ${ar ? 'أوفست' : 'Offset'}` : null,
    fc.reducers > 0 ? `${fc.reducers} ${ar ? 'نقّاص' : 'Reducer'}` : null,
    fc.connections > 0 ? `${fc.connections} ${ar ? 'كونيكشن' : 'Conn'}` : null,
    fc.dampers > 0 ? `${fc.dampers} ${ar ? 'دنبر' : 'Damper'}` : null,
    fc.diffusers + fc.vavUnits > 0
      ? `${fc.diffusers + fc.vavUnits} ${ar ? 'مخرج/وحدة' : 'Term'}`
      : null,
    fc.riserElbows > 0 ? `${fc.riserElbows} ${ar ? 'رايزر' : 'Riser'}` : null,
  ].filter(Boolean) as string[];

  return (
    <div
      data-testid={`${testIdPrefix}-duct-details-${item.id}`}
      onClick={(e) => e.stopPropagation()}
      className="w-full min-w-0 max-w-full space-y-2.5 overflow-hidden border-t border-[#243040] bg-[#0B0F14]/95 px-3 py-3 text-xs"
    >
      {/* Top Action & Context Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="block truncate text-[11.5px] font-semibold text-[#F59E0B]">
            {ductDetails.mainLineDisplayName}
          </span>
          <span dir="ltr" className="font-mono-tabular block text-[10px] text-[#94A3B8]">
            {ductDetails.sizeText}
            {ductDetails.ductAreaText ? ` · ${ductDetails.ductAreaText}` : ''}
            {ductDetails.totalWeightKg > 0 ? ` · ~${ductDetails.totalWeightKg.toFixed(1)} kg` : ''}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {onLocateRun && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-locate-run-${item.id}`}
              onClick={() => onLocateRun(item)}
              title={t.quantitiesLocateBtn}
              className="flex min-h-[38px] items-center gap-1 rounded border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-2.5 py-1 text-[11px] font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/20 whitespace-nowrap sm:min-h-0 sm:px-2 sm:text-[10.5px]"
            >
              <Crosshair className="h-3 w-3" aria-hidden="true" />
              <span>{t.quantitiesLocateBtn}</span>
            </button>
          )}
          {onOpenEditDuctSpecs && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-open-plan-${item.id}`}
              onClick={() => onOpenEditDuctSpecs(item)}
              className="flex min-h-[38px] items-center gap-1 rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#00E5FF]/60 hover:text-[#00E5FF] whitespace-nowrap sm:min-h-0 sm:px-2 sm:text-[10.5px]"
            >
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
              <span>{t.quantitiesOpenOnCanvasBtn}</span>
            </button>
          )}
          {onDeleteRun && (
            <button
              type="button"
              data-testid={`${testIdPrefix}-delete-run-${item.id}`}
              onClick={() => onDeleteRun(item.id)}
              aria-label={`${t.deleteMeasurement} ${ductDetails.mainLineDisplayName}`}
              className="flex min-h-[38px] min-w-[38px] items-center justify-center gap-1 rounded border border-[#FB7185]/35 bg-[#FB7185]/10 px-2 py-1 text-[10.5px] font-medium text-[#FB7185] transition-colors hover:bg-[#FB7185]/20 sm:min-h-0 sm:min-w-0"
            >
              <Trash2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Organized 3-Tab Run Navigation */}
      <div
        role="tablist"
        aria-label={t.quantitiesMainLineBaseLabel}
        className="grid grid-cols-3 gap-1 rounded-lg border border-[#243040] bg-[#131A22] p-0.5 text-[11px]"
      >
        {(
          [
            {
              id: 'MAIN' as const,
              label: t.quantitiesTabMainLine,
              count: null,
            },
            {
              id: 'SEGMENTS' as const,
              label: t.quantitiesTabSegments,
              count: segCount,
            },
            {
              id: 'POINTS' as const,
              label: t.quantitiesTabPoints,
              count: ductDetails.pointEvents.length,
            },
          ] as const
        ).map((tab) => {
          const active = editorTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`${testIdPrefix}-editor-tab-${tab.id.toLowerCase()}-${item.id}`}
              onClick={() => setEditorTab(tab.id)}
              className={`flex min-h-[36px] min-w-0 items-center justify-center gap-1 rounded-md px-2 py-1 font-semibold transition-colors sm:min-h-[28px] ${
                active
                  ? 'bg-[#1B2430] text-[#00E5FF]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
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

      {/* Fittings Tally Readout */}
      {tallyItems.length > 0 && (
        <div
          data-testid={`${testIdPrefix}-fittings-tally-${item.id}`}
          className="font-mono-tabular flex flex-wrap items-center gap-x-2.5 gap-y-1 rounded border border-[#243040] bg-[#131A22]/70 px-2.5 py-1.5 text-[10.5px] text-[#6EE7B7]"
        >
          {tallyItems.map((entry, idx) => (
            <span key={idx} className="whitespace-nowrap">
              {entry}
            </span>
          ))}
        </div>
      )}

      {/* TAB 1: Main Line Name + System + Shape + Base Size + Elevation + CFM + Notes */}
      {editorTab === 'MAIN' && (
      <div className="min-w-0 space-y-2 rounded-lg border border-[#243040] bg-[#131A22]/85 p-2.5">
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-3">
          <label className="block min-w-0">
            <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
              {t.ductMainLineNameLabel}
            </span>
            <input
              type="text"
              dir="auto"
              data-testid={`${testIdPrefix}-mainline-name-${item.id}`}
              value={dm.mainLineName ?? ''}
              placeholder={t.ductMainLineNamePlaceholder}
              onChange={(e) => {
                if (!onUpdateDuctMeasurement) return;
                const next = updateDuctMeasurementMainLine(
                  item,
                  { mainLineName: e.target.value },
                  opts
                );
                onUpdateDuctMeasurement(item.id, next);
              }}
              className="min-h-[42px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm font-medium text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#F59E0B] sm:min-h-[30px] sm:text-xs"
            />
          </label>

          <label className="block min-w-0">
            <span className="mb-0.5 block text-[10px] text-[#38BDF8]">
              {t.ductOptionGroupLabel}
            </span>
            <input
              type="text"
              dir="auto"
              data-testid={`${testIdPrefix}-option-group-${item.id}`}
              value={dm.optionGroup ?? ''}
              placeholder={t.ductOptionGroupPlaceholder}
              onChange={(e) => {
                if (!onUpdateDuctMeasurement) return;
                const next = updateDuctMeasurementMainLine(
                  item,
                  { optionGroup: e.target.value },
                  opts
                );
                onUpdateDuctMeasurement(item.id, next);
              }}
              className="min-h-[42px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm font-medium text-[#7DD3FC] placeholder-[#64748B] outline-none focus:border-[#38BDF8] sm:min-h-[30px] sm:text-xs"
            />
          </label>

          <label className="block min-w-0">
            <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
              {t.quantitiesSystemLabel}
            </span>
            <select
              data-testid={`${testIdPrefix}-mainline-system-${item.id}`}
              value={dm.system}
              onChange={(e) => {
                if (!onUpdateDuctMeasurement) return;
                const next = updateDuctMeasurementMainLine(
                  item,
                  { system: e.target.value as HvacSystemCategory },
                  opts
                );
                onUpdateDuctMeasurement(item.id, next);
              }}
              className="min-h-[42px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[30px] sm:text-xs"
            >
              {SYSTEM_OPTIONS.map((sys) => (
                <option key={sys} value={sys}>
                  {t.ductSystems[sys]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex items-center gap-1 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10.5px]">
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
              data-testid={`${testIdPrefix}-mainline-shape-${item.id}-${sh.id.toLowerCase()}`}
              aria-pressed={dm.shape === sh.id}
              onClick={() => {
                if (!onUpdateDuctMeasurement) return;
                const next = updateDuctMeasurementMainLine(item, { shape: sh.id }, opts);
                onUpdateDuctMeasurement(item.id, next);
              }}
              className={`min-h-[40px] flex-1 rounded px-2 py-0.5 font-semibold transition-colors sm:min-h-[26px] ${
                dm.shape === sh.id
                  ? 'bg-[#1B2430] text-[#00E5FF]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {sh.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {isMainRound ? (
            <label className="col-span-2 block min-w-0">
              <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
                {t.ductDiameterMmLabel}
              </span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step={25}
                dir="ltr"
                data-testid={`${testIdPrefix}-mainline-dia-${item.id}`}
                value={dm.diameterMm ?? ''}
                placeholder="315"
                onChange={(e) => {
                  if (!onUpdateDuctMeasurement) return;
                  const val = e.target.value ? Number(e.target.value) : undefined;
                  const next = updateDuctMeasurementMainLine(
                    item,
                    { diameterMm: val && val > 0 ? val : undefined },
                    opts
                  );
                  onUpdateDuctMeasurement(item.id, next);
                }}
                className="font-mono-tabular min-h-[42px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[30px] sm:text-xs"
              />
            </label>
          ) : (
            <>
              <label className="block min-w-0">
                <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
                  {t.ductWidthMmLabel}
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={50}
                  dir="ltr"
                  data-testid={`${testIdPrefix}-mainline-width-${item.id}`}
                  value={dm.widthMm ?? ''}
                  placeholder="600"
                  onChange={(e) => {
                    if (!onUpdateDuctMeasurement) return;
                    const val = e.target.value ? Number(e.target.value) : undefined;
                    const next = updateDuctMeasurementMainLine(
                      item,
                      { widthMm: val && val > 0 ? val : undefined },
                      opts
                    );
                    onUpdateDuctMeasurement(item.id, next);
                  }}
                  className="font-mono-tabular min-h-[42px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[30px] sm:text-xs"
                />
              </label>
              <label className="block min-w-0">
                <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
                  {t.ductHeightMmLabel}
                </span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={50}
                  dir="ltr"
                  data-testid={`${testIdPrefix}-mainline-height-${item.id}`}
                  value={dm.heightMm ?? ''}
                  placeholder="400"
                  onChange={(e) => {
                    if (!onUpdateDuctMeasurement) return;
                    const val = e.target.value ? Number(e.target.value) : undefined;
                    const next = updateDuctMeasurementMainLine(
                      item,
                      { heightMm: val && val > 0 ? val : undefined },
                      opts
                    );
                    onUpdateDuctMeasurement(item.id, next);
                  }}
                  className="font-mono-tabular min-h-[42px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[30px] sm:text-xs"
                />
              </label>
            </>
          )}

          <label className="block min-w-0">
            <span className="mb-0.5 block text-[10px] text-[#94A3B8]">
              {t.ductElevationMmLabel}
            </span>
            <input
              type="number"
              inputMode="decimal"
              step={100}
              dir="ltr"
              data-testid={`${testIdPrefix}-mainline-elev-${item.id}`}
              value={dm.elevationMm ?? ''}
              placeholder="3200"
              onChange={(e) => {
                if (!onUpdateDuctMeasurement) return;
                const next = updateDuctMeasurementMainLine(
                  item,
                  {
                    elevationMm:
                      e.target.value !== '' && Number.isFinite(Number(e.target.value))
                        ? Number(e.target.value)
                        : undefined,
                  },
                  opts
                );
                onUpdateDuctMeasurement(item.id, next);
              }}
              className="font-mono-tabular min-h-[42px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[30px] sm:text-xs"
            />
          </label>

          <label className="block min-w-0">
            <span className="mb-0.5 block text-[10px] text-[#A78BFA]">
              {t.ductCfmLabel}
            </span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step={50}
              dir="ltr"
              data-testid={`${testIdPrefix}-mainline-cfm-${item.id}`}
              value={dm.cfm ?? ''}
              placeholder="1200"
              onChange={(e) => {
                if (!onUpdateDuctMeasurement) return;
                const val = e.target.value ? Number(e.target.value) : undefined;
                const next = updateDuctMeasurementMainLine(
                  item,
                  { cfm: val && val > 0 ? val : undefined },
                  opts
                );
                onUpdateDuctMeasurement(item.id, next);
              }}
              className="font-mono-tabular min-h-[42px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#A78BFA] sm:min-h-[30px] sm:text-xs"
            />
          </label>
        </div>

        <input
          type="text"
          dir="auto"
          data-testid={`${testIdPrefix}-mainline-notes-${item.id}`}
          value={dm.notes ?? ''}
          placeholder={t.ductNotesPlaceholder}
          onChange={(e) => {
            if (!onUpdateDuctMeasurement) return;
            const next = updateDuctMeasurementMainLine(item, { notes: e.target.value }, opts);
            onUpdateDuctMeasurement(item.id, next);
          }}
          className="min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:text-[11px]"
        />
      </div>
      )}

      {/* TAB 2: Linked Segments (S1..Sn) inside Main Line */}
      {editorTab === 'SEGMENTS' && (
        segCount > 0 ? (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[#CBD5E1]">
              {t.ductInsideSegmentsTitle} ({segCount})
            </span>
          </div>

          <div className="divide-y divide-[#243040]/70 overflow-hidden rounded-lg border border-[#243040] bg-[#131A22]/85">
            {Array.from({ length: segCount }, (_, segIdx) => {
              const segSpec: DuctSegmentSpec | undefined = segSpecs.find(
                (s) => s.segmentIndex === segIdx
              );
              const segCurve = dm.segmentCurves?.find((c) => c.segmentIndex === segIdx);
              const sec = ductDetails.sections[segIdx];
              const prevSec = segIdx > 0 ? ductDetails.sections[segIdx - 1] : undefined;
              const segDisp = resolveDuctSegmentDisplayNameAndInfo({
                segmentIndex: segIdx,
                spec: segSpec,
                section: sec,
                prevSection: prevSec,
                curve: segCurve,
                language,
                dimUnit,
                fallbackSegmentPrefix: t.ductSegmentPrefix,
              });
              const segKey = `${item.id}:${segIdx}`;
              const isSegOpen = expandedSegKey === segKey;
              const effShape = segSpec?.shape ?? sec?.shape ?? dm.shape;
              const segRound = effShape === 'ROUND' || effShape === 'FLEX';
              const segTitle = segDisp.displayName;
              const sourceText =
                segSpec?.source === 'AI'
                  ? t.ductSegSourceAi
                  : segSpec?.source === 'CAD'
                    ? t.ductSegSourceCad
                    : sec?.hasOverride
                      ? t.ductSegSourceManual
                      : t.ductSegInheritDefault;

              return (
                <div key={segIdx}>
                  <div className="flex items-center gap-1 px-2 py-1 transition-colors hover:bg-[#1B2430]/50">
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-seg-toggle-${item.id}-${segIdx}`}
                      aria-expanded={isSegOpen}
                      onClick={() => setExpandedSegKey(isSegOpen ? null : segKey)}
                      className="flex min-h-[42px] min-w-0 flex-1 items-center justify-between gap-2 py-0.5 text-start sm:min-h-[34px]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono-tabular shrink-0 text-[10.5px] font-bold text-[#F59E0B]">
                            S{segIdx + 1}
                          </span>
                          <span dir="auto" className="truncate text-[11px] font-medium text-[#F1F5F9]">
                            {segTitle}
                          </span>
                          {segDisp.isAutoName && (
                            <span className="font-mono-tabular shrink-0 text-[9px] font-semibold text-[#38BDF8]">
                              · {t.ductAutoTag}
                            </span>
                          )}
                          <span className="shrink-0 text-[10px] text-[#64748B]">
                            · {sourceText}
                          </span>
                        </div>
                        <div
                          dir="ltr"
                          className="font-mono-tabular mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[10px] text-[#94A3B8]"
                        >
                          <span className="text-[#CBD5E1]">{sec?.sizeText ?? ductDetails.sizeText}</span>
                          {sec && sec.totalLengthMeters > 0 && (
                            <span>· {sec.totalLengthMeters.toFixed(2)} m</span>
                          )}
                          {sec && sec.surfaceAreaSqM > 0 && (
                            <span className="text-[#38BDF8]">· {sec.surfaceAreaSqM.toFixed(2)} m²</span>
                          )}
                          {sec && sec.gaugeLabel !== '—' && (
                            <span className="text-[#34D399]">· {sec.gaugeLabel}</span>
                          )}
                        </div>
                        {segDisp.displayInfo && (
                          <div
                            dir="auto"
                            className={`font-mono-tabular mt-0.5 truncate text-[10px] ${
                              segDisp.kind === 'REDUCER'
                                ? 'text-[#7DD3FC]'
                                : segDisp.kind === 'OFFSET'
                                  ? 'text-[#C4B5FD]'
                                  : 'text-[#94A3B8]'
                            }`}
                          >
                            {segDisp.displayInfo}
                          </div>
                        )}
                      </div>
                      {isSegOpen ? (
                        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#64748B]" aria-hidden="true" />
                      )}
                    </button>

                    {onLocateSegment && (
                      <button
                        type="button"
                        data-testid={`${testIdPrefix}-seg-locate-${item.id}-${segIdx}`}
                        title={t.quantitiesJumpSegmentTitle}
                        aria-label={`${t.quantitiesJumpSegmentTitle} S${segIdx + 1}`}
                        onClick={() => onLocateSegment(item, segIdx)}
                        className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-[#94A3B8] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] sm:min-h-[28px] sm:min-w-[28px]"
                      >
                        <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {isSegOpen && onUpdateDuctMeasurement && (
                    <div
                      data-testid={`${testIdPrefix}-seg-editor-${item.id}-${segIdx}`}
                      className="space-y-1.5 border-t border-[#243040] bg-[#0B0F14]/75 px-2.5 py-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex min-w-0 flex-1 items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] p-0.5 text-[10px]">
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
                              aria-pressed={effShape === sh.id}
                              onClick={() => {
                                const next = updateDuctMeasurementSegment(
                                  item,
                                  segIdx,
                                  { shape: sh.id, source: 'MANUAL' },
                                  opts
                                );
                                onUpdateDuctMeasurement(item.id, next);
                              }}
                              className={`min-h-[38px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-[24px] ${
                                effShape === sh.id
                                  ? 'bg-[#1B2430] text-[#00E5FF]'
                                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                              }`}
                            >
                              {sh.label}
                            </button>
                          ))}
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-1">
                          {onAutoFillDuctSegmentFromCad && (
                            <button
                              type="button"
                              data-testid={`${testIdPrefix}-seg-cad-${item.id}-${segIdx}`}
                              onClick={() => onAutoFillDuctSegmentFromCad(item, segIdx)}
                              title={t.ductSegCadFillBtn}
                              className="flex min-h-[38px] items-center gap-1 rounded border border-[#243040] bg-[#131A22] px-2.5 py-0.5 text-[11px] font-medium text-[#38BDF8] hover:border-[#38BDF8]/60 sm:min-h-[24px] sm:px-2 sm:text-[10px]"
                            >
                              <Cpu className="h-3 w-3" aria-hidden="true" />
                              <span>{t.quantitiesSegCadBtn}</span>
                            </button>
                          )}

                          {onStartPickLeaderForSegment && (
                            <button
                              type="button"
                              data-testid={`${testIdPrefix}-seg-leader-${item.id}-${segIdx}`}
                              onClick={() => onStartPickLeaderForSegment(item, segIdx)}
                              title={t.ductPickLeaderBtn}
                              className="flex min-h-[38px] items-center gap-1 rounded border border-[#00E5FF]/45 bg-[#00E5FF]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#7DD3FC] hover:bg-[#00E5FF]/20 sm:min-h-[24px] sm:px-2 sm:text-[10px]"
                            >
                              <CornerUpRight className="h-3 w-3" aria-hidden="true" />
                              <span>{t.ductPickLeaderShortBtn}</span>
                            </button>
                          )}

                          <button
                            type="button"
                            data-testid={`${testIdPrefix}-seg-split-${item.id}-${segIdx}`}
                            onClick={() => {
                              const added = addMidpointVertexToDuctMeasurement(item, segIdx, opts);
                              onUpdateDuctMeasurement(item.id, {
                                points: added.points,
                                ductMeta: added.ductMeta,
                                label: added.label,
                                pushUndo: true,
                              });
                              setExpandedPointKey(`${item.id}:${added.newVertexIndex}`);
                            }}
                            className="flex min-h-[38px] items-center gap-1 rounded border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[#00E5FF] hover:bg-[#00E5FF]/20 sm:min-h-[24px] sm:px-2 sm:text-[10px]"
                          >
                            <Split className="h-3 w-3" aria-hidden="true" />
                            <span>{t.quantitiesSplitSegBtn}</span>
                          </button>

                          {sec?.hasOverride && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = updateDuctMeasurementSegment(item, segIdx, null, opts);
                                onUpdateDuctMeasurement(item.id, { ...next, pushUndo: true });
                              }}
                              className="flex min-h-[38px] items-center gap-1 rounded border border-[#243040] bg-[#131A22] px-2.5 py-0.5 text-[11px] text-[#94A3B8] hover:border-[#FB7185] hover:text-[#FB7185] sm:min-h-[24px] sm:px-2 sm:text-[10px]"
                            >
                              <RotateCcw className="h-3 w-3" aria-hidden="true" />
                              <span>{t.ductSegResetBtn}</span>
                            </button>
                          )}
                        </div>
                      </div>

                      <DuctSegmentFittingFields
                        item={item}
                        segIdx={segIdx}
                        spec={segSpec}
                        section={sec}
                        prevSection={prevSec}
                        curve={segCurve}
                        language={language}
                        dimUnit={dimUnit}
                        mutationOpts={opts}
                        testIdPrefix={testIdPrefix}
                        onUpdate={(payload) => onUpdateDuctMeasurement(item.id, payload)}
                      />

                      <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        <label className="block min-w-0">
                          <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                            {t.ductSegNameLabel}
                          </span>
                          <input
                            type="text"
                            dir="auto"
                            data-testid={`${testIdPrefix}-seg-name-${item.id}-${segIdx}`}
                            value={segSpec?.name ?? ''}
                            placeholder={segDisp.autoName || t.ductSegNamePlaceholder}
                            onChange={(e) => {
                              const next = updateDuctMeasurementSegment(
                                item,
                                segIdx,
                                { name: e.target.value || undefined, source: 'MANUAL' },
                                opts
                              );
                              onUpdateDuctMeasurement(item.id, next);
                            }}
                            className="min-h-[40px] w-full min-w-0 rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                          />
                        </label>

                        <label className="block min-w-0">
                          <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                            {t.ductSegInfoLabel}
                          </span>
                          <input
                            type="text"
                            dir="auto"
                            data-testid={`${testIdPrefix}-seg-info-${item.id}-${segIdx}`}
                            value={segSpec?.info ?? ''}
                            placeholder={segDisp.autoInfo || t.ductSegInfoPlaceholder}
                            onChange={(e) => {
                              const next = updateDuctMeasurementSegment(
                                item,
                                segIdx,
                                { info: e.target.value || undefined, source: 'MANUAL' },
                                opts
                              );
                              onUpdateDuctMeasurement(item.id, next);
                            }}
                            className="min-h-[40px] w-full min-w-0 rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        {segRound ? (
                          <label className="col-span-2 block min-w-0">
                            <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                              {t.ductDiameterMmLabel}
                            </span>
                            <input
                              type="number"
                              inputMode="decimal"
                              min={0}
                              step={25}
                              dir="ltr"
                              data-testid={`${testIdPrefix}-seg-dia-${item.id}-${segIdx}`}
                              value={segSpec?.diameterMm ?? ''}
                              placeholder={dm.diameterMm ? String(dm.diameterMm) : '250'}
                              onChange={(e) => {
                                const val = e.target.value ? Number(e.target.value) : undefined;
                                const next = updateDuctMeasurementSegment(
                                  item,
                                  segIdx,
                                  { shape: effShape, diameterMm: val, source: 'MANUAL' },
                                  opts
                                );
                                onUpdateDuctMeasurement(item.id, next);
                              }}
                              className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                            />
                          </label>
                        ) : (
                          <>
                            <label className="block min-w-0">
                              <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                                {t.ductWidthMmLabel}
                              </span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min={0}
                                step={50}
                                dir="ltr"
                                data-testid={`${testIdPrefix}-seg-width-${item.id}-${segIdx}`}
                                value={segSpec?.widthMm ?? ''}
                                placeholder={dm.widthMm ? String(dm.widthMm) : '600'}
                                onChange={(e) => {
                                  const val = e.target.value ? Number(e.target.value) : undefined;
                                  const next = updateDuctMeasurementSegment(
                                    item,
                                    segIdx,
                                    { shape: 'RECTANGULAR', widthMm: val, source: 'MANUAL' },
                                    opts
                                  );
                                  onUpdateDuctMeasurement(item.id, next);
                                }}
                                className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                              />
                            </label>
                            <label className="block min-w-0">
                              <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                                {t.ductHeightMmLabel}
                              </span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min={0}
                                step={50}
                                dir="ltr"
                                data-testid={`${testIdPrefix}-seg-height-${item.id}-${segIdx}`}
                                value={segSpec?.heightMm ?? ''}
                                placeholder={dm.heightMm ? String(dm.heightMm) : '400'}
                                onChange={(e) => {
                                  const val = e.target.value ? Number(e.target.value) : undefined;
                                  const next = updateDuctMeasurementSegment(
                                    item,
                                    segIdx,
                                    { shape: 'RECTANGULAR', heightMm: val, source: 'MANUAL' },
                                    opts
                                  );
                                  onUpdateDuctMeasurement(item.id, next);
                                }}
                                className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                              />
                            </label>
                          </>
                        )}

                        <label className="block min-w-0">
                          <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                            {t.ductElevationMmLabel}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step={100}
                            dir="ltr"
                            data-testid={`${testIdPrefix}-seg-elev-${item.id}-${segIdx}`}
                            value={segSpec?.elevationMm ?? ''}
                            placeholder={dm.elevationMm ? String(dm.elevationMm) : '3200'}
                            onChange={(e) => {
                              const next = updateDuctMeasurementSegment(
                                item,
                                segIdx,
                                {
                                  elevationMm:
                                    e.target.value !== '' ? Number(e.target.value) : undefined,
                                  source: 'MANUAL',
                                },
                                opts
                              );
                              onUpdateDuctMeasurement(item.id, next);
                            }}
                            className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                          />
                        </label>

                        <label className="block min-w-0">
                          <span className="mb-0.5 block text-[9.5px] text-[#A78BFA]">
                            {t.ductCfmLabel}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step={50}
                            dir="ltr"
                            data-testid={`${testIdPrefix}-seg-cfm-${item.id}-${segIdx}`}
                            value={segSpec?.cfm ?? ''}
                            placeholder={dm.cfm ? String(dm.cfm) : '1200'}
                            onChange={(e) => {
                              const next = updateDuctMeasurementSegment(
                                item,
                                segIdx,
                                {
                                  cfm: e.target.value ? Number(e.target.value) : undefined,
                                  source: 'MANUAL',
                                },
                                opts
                              );
                              onUpdateDuctMeasurement(item.id, next);
                            }}
                            className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#A78BFA] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
        ) : (
          <div className="rounded-lg border border-[#243040] bg-[#131A22]/70 p-3 text-center text-[11px] text-[#94A3B8]">
            {t.quantitiesEmpty}
          </div>
        )
      )}

      {/* TAB 3: Linked Points, Elbows, Offsets & Connections inside Main Line */}
      {editorTab === 'POINTS' && (() => {
        const jumpablePoints = ductDetails.pointEvents.filter((ev) => ev.fittingType !== 'NONE');
        const activePool = jumpablePoints.length > 0 ? jumpablePoints : ductDetails.pointEvents;
        const stepPointFitting = (delta: 1 | -1) => {
          if (activePool.length === 0) return;
          const curVertex =
            expandedPointKey && expandedPointKey.startsWith(`${item.id}:`)
              ? Number(expandedPointKey.slice(item.id.length + 1))
              : -1;
          const curIdx = activePool.findIndex((ev) => ev.vertexIndex === curVertex);
          const nextIdx = stepCycleIndex(curIdx, activePool.length, delta);
          const target = activePool[nextIdx];
          if (!target) return;
          setExpandedPointKey(`${item.id}:${target.vertexIndex}`);
          onLocatePoint?.(item, target.vertexIndex);
        };
        return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#CBD5E1]">
            {t.quantitiesPointsFittingsTitle} ({ductDetails.pointEvents.length})
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {activePool.length > 1 && (
              <>
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-point-prev-${item.id}`}
                  onClick={() => stepPointFitting(-1)}
                  className="flex min-h-[34px] items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] px-2 py-0.5 text-[10.5px] font-semibold text-[#CBD5E1] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] sm:min-h-0"
                >
                  <ChevronLeft className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
                  <span>{t.fittingsPrevBtn}</span>
                </button>
                <button
                  type="button"
                  data-testid={`${testIdPrefix}-point-next-${item.id}`}
                  onClick={() => stepPointFitting(1)}
                  className="flex min-h-[34px] items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] px-2 py-0.5 text-[10.5px] font-semibold text-[#CBD5E1] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] sm:min-h-0"
                >
                  <span>{t.fittingsNextBtn}</span>
                  <ChevronRight className="h-3 w-3 rtl:rotate-180" aria-hidden="true" />
                </button>
              </>
            )}
            {onUpdateDuctMeasurement && item.points.length >= 2 && (
              <button
                type="button"
                data-testid={`${testIdPrefix}-add-point-${item.id}`}
                onClick={() => {
                  const targetSegIdx = Math.max(0, item.points.length - 2);
                  const added = addMidpointVertexToDuctMeasurement(item, targetSegIdx, opts);
                  onUpdateDuctMeasurement(item.id, {
                    points: added.points,
                    ductMeta: added.ductMeta,
                    label: added.label,
                    pushUndo: true,
                  });
                  setExpandedPointKey(`${item.id}:${added.newVertexIndex}`);
                }}
                className="flex min-h-[38px] items-center gap-1 rounded border border-[#00E5FF]/45 bg-[#00E5FF]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/22 whitespace-nowrap sm:min-h-0 sm:px-2 sm:text-[10.5px]"
              >
                <Plus className="h-3 w-3" aria-hidden="true" />
                <span>{t.quantitiesAddPointBtn.replace(/^\+\s*/, '')}</span>
              </button>
            )}
          </div>
        </div>

        {/* Quick-Add Linked Point + Fitting Bar */}
        {onUpdateDuctMeasurement && item.points.length >= 2 && (
          <div
            data-testid={`${testIdPrefix}-quick-add-bar-${item.id}`}
            className="flex flex-wrap items-center gap-1"
          >
            {(
              [
                {
                  id: 'offset',
                  label: t.quantitiesQuickAddOffset,
                  cls: 'border-[#A78BFA]/45 text-[#C4B5FD] hover:bg-[#A78BFA]/15',
                  patch: {
                    fittingType: 'OFFSET',
                    angleDeg: 45,
                    offsetDepthMm: 250,
                  } as Partial<DuctVertexEvent>,
                },
                {
                  id: 'elbow90',
                  label: t.quantitiesQuickAddElbow90,
                  cls: 'border-[#34D399]/40 text-[#6EE7B7] hover:bg-[#34D399]/15',
                  patch: { fittingType: 'ELBOW_90', angleDeg: 90 } as Partial<DuctVertexEvent>,
                },
                {
                  id: 'arc',
                  label: t.quantitiesQuickAddElbowArc,
                  cls: 'border-[#34D399]/40 text-[#6EE7B7] hover:bg-[#34D399]/15',
                  patch: { fittingType: 'ELBOW_ARC', angleDeg: 90 } as Partial<DuctVertexEvent>,
                },
                {
                  id: 'reducer',
                  label: t.quantitiesQuickAddReducer,
                  cls: 'border-[#38BDF8]/40 text-[#7DD3FC] hover:bg-[#38BDF8]/15',
                  patch: { fittingType: 'REDUCER' } as Partial<DuctVertexEvent>,
                },
                {
                  id: 'damper',
                  label: t.quantitiesQuickAddDamper,
                  cls: 'border-[#F59E0B]/40 text-[#FCD34D] hover:bg-[#F59E0B]/15',
                  patch: { fittingType: 'DAMPER' } as Partial<DuctVertexEvent>,
                },
              ] as const
            ).map((qa) => (
              <button
                key={qa.id}
                type="button"
                data-testid={`${testIdPrefix}-quick-add-${qa.id}-${item.id}`}
                onClick={() => {
                  const targetSegIdx = Math.max(0, item.points.length - 2);
                  const added = addMidpointVertexToDuctMeasurement(
                    item,
                    targetSegIdx,
                    opts,
                    { ...qa.patch, detectedFromCad: false }
                  );
                  onUpdateDuctMeasurement(item.id, {
                    points: added.points,
                    ductMeta: added.ductMeta,
                    label: added.label,
                    pushUndo: true,
                  });
                  setExpandedPointKey(`${item.id}:${added.newVertexIndex}`);
                }}
                className={`min-h-[38px] rounded border bg-[#131A22] px-2.5 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] sm:px-2 sm:text-[10px] ${qa.cls}`}
              >
                {qa.label}
              </button>
            ))}
          </div>
        )}

        <div className="divide-y divide-[#243040]/70 overflow-hidden rounded-lg border border-[#243040] bg-[#131A22]/85">
          {ductDetails.pointEvents.map((ev: DuctVertexEvent) => {
            const ptKey = `${item.id}:${ev.vertexIndex}`;
            const isPtOpen = expandedPointKey === ptKey;
            const adjSecIdx = Math.max(
              0,
              Math.min(Math.max(0, item.points.length - 2), ev.vertexIndex - 1)
            );
            const adjSec = ductDetails.sections[adjSecIdx];
            const evDisp = resolveDuctVertexFittingDisplayNameAndInfo({
              event: ev,
              section: adjSec,
              baseMeta: dm,
              language,
              dimUnit,
            });
            const shortDetail =
              ev.fittingType !== 'NONE' && evDisp.displayInfo
                ? evDisp.displayName
                  ? `${evDisp.displayName} · ${evDisp.displayInfo}`
                  : evDisp.displayInfo
                : formatDuctPointEventShortDetail(ev, language, dimUnit, {
                    section: adjSec,
                    baseMeta: dm,
                  });
            const isFitting = ev.fittingType !== 'NONE';
            const resolvedHeelR =
              ev.heelRadiusMm &&
              (!effMainElbowWidth || !ev.arcRadiusMm || ev.heelRadiusMm !== ev.arcRadiusMm)
                ? ev.heelRadiusMm
                : ev.arcRadiusMm && effMainElbowWidth
                  ? centerlineToHeelRadiusMm(ev.arcRadiusMm, effMainElbowWidth)
                  : ev.heelRadiusMm;
            const arcLenMm =
              ev.arcLengthMm ?? computeElbowArcLengthMm(ev.arcRadiusMm, ev.angleDeg);
            const effHeelRForLen = resolvedHeelR ?? ev.arcRadiusMm;
            const heelArcLenMm =
              (resolvedHeelR && ev.heelArcLengthMm ? ev.heelArcLengthMm : undefined) ??
              computeElbowArcLengthMm(effHeelRForLen, ev.angleDeg);

            return (
              <div
                key={ev.vertexIndex}
                data-testid={`${testIdPrefix}-pt-row-${item.id}-${ev.vertexIndex}`}
                className="min-w-0"
              >
                <div className="flex min-w-0 items-center gap-1.5 px-2 py-1.5">
                  <span className="font-mono-tabular shrink-0 text-[10.5px] font-bold text-[#00E5FF]">
                    P{ev.vertexIndex + 1}
                  </span>

                  <select
                    aria-label={`P${ev.vertexIndex + 1}`}
                    data-testid={`${testIdPrefix}-pt-type-${item.id}-${ev.vertexIndex}`}
                    value={ev.fittingType}
                    disabled={!onUpdateDuctMeasurement}
                    onChange={(e) => {
                      if (!onUpdateDuctMeasurement) return;
                      const nextType = e.target.value as DuctVertexFittingType;
                      const next = upsertDuctMeasurementVertexEvent(
                        item,
                        ev.vertexIndex,
                        { fittingType: nextType, detectedFromCad: false },
                        opts
                      );
                      onUpdateDuctMeasurement(item.id, next);
                      if (nextType !== 'NONE') {
                        setExpandedPointKey(ptKey);
                      }
                    }}
                    className={`min-h-[40px] min-w-0 flex-1 rounded border px-2 py-1 text-sm outline-none sm:min-h-[28px] sm:px-1.5 sm:py-0.5 sm:text-[11px] ${
                      ev.fittingType === 'OFFSET'
                        ? 'border-[#A78BFA]/55 bg-[#0B0F14] font-semibold text-[#C4B5FD]'
                        : isFitting
                          ? 'border-[#34D399]/50 bg-[#0B0F14] font-semibold text-[#6EE7B7]'
                          : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1]'
                    } focus:border-[#00E5FF]`}
                  >
                    {DUCT_VERTEX_FITTING_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>
                        {t.ductVertexTypes[opt]}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    data-testid={`${testIdPrefix}-pt-expand-${item.id}-${ev.vertexIndex}`}
                    aria-expanded={isPtOpen}
                    aria-label={`P${ev.vertexIndex + 1} ${t.quantitiesMainLineExpandBtn}`}
                    onClick={() => setExpandedPointKey(isPtOpen ? null : ptKey)}
                    className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#00E5FF] hover:text-[#00E5FF] sm:min-h-[28px] sm:min-w-[28px]"
                  >
                    {isPtOpen ? (
                      <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>

                  {onLocatePoint && (
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-pt-locate-${item.id}-${ev.vertexIndex}`}
                      title={t.quantitiesJumpPointTitle}
                      aria-label={`${t.quantitiesJumpPointTitle} P${ev.vertexIndex + 1}`}
                      onClick={() => onLocatePoint(item, ev.vertexIndex)}
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#00E5FF] hover:text-[#00E5FF] sm:min-h-[28px] sm:min-w-[28px]"
                    >
                      <Crosshair className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}

                  {onUpdateDuctMeasurement && item.points.length > 2 && (
                    <button
                      type="button"
                      data-testid={`${testIdPrefix}-pt-del-${item.id}-${ev.vertexIndex}`}
                      title={t.vertexDeletePointBtn}
                      aria-label={`${t.vertexDeletePointBtn} P${ev.vertexIndex + 1}`}
                      onClick={() => {
                        const removed = deleteVertexFromDuctMeasurement(
                          item,
                          ev.vertexIndex,
                          opts
                        );
                        if (removed.deleted) {
                          onUpdateDuctMeasurement(item.id, {
                            points: removed.points,
                            ductMeta: removed.ductMeta,
                            label: removed.label,
                            pushUndo: true,
                          });
                          if (expandedPointKey === ptKey) setExpandedPointKey(null);
                        }
                      }}
                      className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded border border-[#243040] bg-[#0B0F14] text-[#64748B] hover:border-[#FB7185]/60 hover:text-[#FB7185] sm:min-h-[28px] sm:min-w-[28px]"
                    >
                      <Trash2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {shortDetail && !isPtOpen && (
                  <div
                    dir="ltr"
                    className="font-mono-tabular px-2 pb-1.5 text-[10px] text-[#94A3B8]"
                  >
                    {shortDetail}
                  </div>
                )}

                {isPtOpen && onUpdateDuctMeasurement && (
                  <div
                    data-testid={`${testIdPrefix}-pt-editor-${item.id}-${ev.vertexIndex}`}
                    className="space-y-1.5 border-t border-[#243040]/80 bg-[#0B0F14]/75 px-2.5 py-2"
                  >
                    <div className="grid grid-cols-2 gap-1.5">
                      {(ev.fittingType === 'OFFSET' ||
                        ev.fittingType === 'ELBOW_ARC' ||
                        ev.fittingType === 'ELBOW_90' ||
                        ev.fittingType === 'ELBOW_60' ||
                        ev.fittingType === 'ELBOW_45' ||
                        ev.fittingType === 'ELBOW_30') && (
                        <label className="block">
                          <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                            {t.ductAngleDegLabel}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step={5}
                            dir="ltr"
                            data-testid={`${testIdPrefix}-pt-angle-${item.id}-${ev.vertexIndex}`}
                            value={ev.angleDeg ?? ''}
                            placeholder={
                              ev.fittingType === 'ELBOW_30'
                                ? '30'
                                : ev.fittingType === 'ELBOW_60'
                                  ? '60'
                                  : ev.fittingType === 'ELBOW_45' || ev.fittingType === 'OFFSET'
                                    ? '45'
                                    : '90'
                            }
                            onChange={(e) => {
                              const next = upsertDuctMeasurementVertexEvent(
                                item,
                                ev.vertexIndex,
                                {
                                  angleDeg: e.target.value ? Number(e.target.value) : undefined,
                                  detectedFromCad: false,
                                },
                                opts
                              );
                              onUpdateDuctMeasurement(item.id, next);
                            }}
                            className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                          />
                        </label>
                      )}

                      {ev.fittingType === 'OFFSET' && (() => {
                        const offsetGeo = computeDuctOffsetGeometry(ev.offsetDepthMm, ev.angleDeg);
                        const offDir = ev.offsetDirection ?? 'LATERAL';
                        return (
                          <>
                            <div className="col-span-2 flex items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] p-0.5 text-[10px]">
                              {(
                                [
                                  { id: 'DROP', label: t.ductOffsetDropLabel },
                                  { id: 'RISE', label: t.ductOffsetRiseLabel },
                                  { id: 'LATERAL', label: t.ductOffsetLateralLabel },
                                ] as const
                              ).map((d) => (
                                <button
                                  key={d.id}
                                  type="button"
                                  aria-pressed={offDir === d.id}
                                  onClick={() => {
                                    const next = upsertDuctMeasurementVertexEvent(
                                      item,
                                      ev.vertexIndex,
                                      { offsetDirection: d.id, detectedFromCad: false },
                                      opts
                                    );
                                    onUpdateDuctMeasurement(item.id, next);
                                  }}
                                  className={`min-h-[38px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-[22px] ${
                                    offDir === d.id
                                      ? 'bg-[#A78BFA]/25 text-[#C4B5FD]'
                                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                  }`}
                                >
                                  {d.label}
                                </button>
                              ))}
                            </div>
                            <label className="block">
                              <span className="mb-0.5 block text-[9.5px] text-[#C4B5FD]">
                                {t.ductOffsetDepthMmLabel}
                              </span>
                              <input
                                type="number"
                                inputMode="decimal"
                                step={50}
                                dir="ltr"
                                data-testid={`${testIdPrefix}-pt-offset-${item.id}-${ev.vertexIndex}`}
                                value={ev.offsetDepthMm ?? ''}
                                placeholder="250"
                                onChange={(e) => {
                                  const next = upsertDuctMeasurementVertexEvent(
                                    item,
                                    ev.vertexIndex,
                                    {
                                      offsetDepthMm: e.target.value
                                        ? Number(e.target.value)
                                        : undefined,
                                      detectedFromCad: false,
                                    },
                                    opts
                                  );
                                  onUpdateDuctMeasurement(item.id, next);
                                }}
                                className="font-mono-tabular min-h-[40px] w-full rounded border border-[#A78BFA]/45 bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#A78BFA] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                              />
                            </label>
                            {offsetGeo && (
                              <div
                                dir="ltr"
                                data-testid={`${testIdPrefix}-pt-offset-geo-${item.id}-${ev.vertexIndex}`}
                                className="col-span-2 font-mono-tabular text-[10px] text-[#C4B5FD]"
                              >
                                {t.quantitiesOffsetTravelLabel}: {offsetGeo.travelMm} mm ·{' '}
                                {t.quantitiesOffsetRunLabel}: {offsetGeo.runMm} mm
                              </div>
                            )}
                          </>
                        );
                      })()}

                      {ev.fittingType === 'ELBOW_ARC' && (
                        <>
                          <label className="block">
                            <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                              {t.ductRadiusMmLabel}
                            </span>
                            <input
                              type="number"
                              inputMode="decimal"
                              step={50}
                              dir="ltr"
                              data-testid={`${testIdPrefix}-pt-radius-${item.id}-${ev.vertexIndex}`}
                              value={ev.arcRadiusMm ?? ''}
                              placeholder="400"
                              onChange={(e) => {
                                const next = upsertDuctMeasurementVertexEvent(
                                  item,
                                  ev.vertexIndex,
                                  {
                                    arcRadiusMm: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                    heelRadiusMm: undefined,
                                    detectedFromCad: false,
                                  },
                                  opts
                                );
                                onUpdateDuctMeasurement(item.id, next);
                              }}
                              className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#34D399] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                            />
                          </label>
                          <label className="block">
                            <span className="mb-0.5 block text-[9.5px] text-[#34D399]">
                              {t.ductHeelRadiusMmLabel}
                            </span>
                            <input
                              type="number"
                              inputMode="decimal"
                              step={50}
                              dir="ltr"
                              data-testid={`${testIdPrefix}-pt-heel-${item.id}-${ev.vertexIndex}`}
                              value={resolvedHeelR ?? ''}
                              placeholder="700"
                              onChange={(e) => {
                                const next = upsertDuctMeasurementVertexEvent(
                                  item,
                                  ev.vertexIndex,
                                  {
                                    heelRadiusMm: e.target.value
                                      ? Number(e.target.value)
                                      : undefined,
                                    arcRadiusMm: undefined,
                                    detectedFromCad: false,
                                  },
                                  opts
                                );
                                onUpdateDuctMeasurement(item.id, next);
                              }}
                              className="font-mono-tabular min-h-[40px] w-full rounded border border-[#34D399]/40 bg-[#131A22] px-2.5 py-1 text-sm text-[#34D399] outline-none focus:border-[#34D399] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                            />
                          </label>
                          {(arcLenMm || heelArcLenMm) && (
                            <div
                              dir="ltr"
                              className="col-span-2 font-mono-tabular text-[10px] text-[#A7F3D0]"
                            >
                              {[
                                resolvedHeelR ? `Heel R ${resolvedHeelR} mm` : '',
                                heelArcLenMm
                                  ? `Heel L ${heelArcLenMm} mm (${(heelArcLenMm / 1000).toFixed(2)} m)`
                                  : '',
                                arcLenMm && arcLenMm !== heelArcLenMm
                                  ? `CL L ${arcLenMm} mm (${(arcLenMm / 1000).toFixed(2)} m)`
                                  : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </div>
                          )}
                        </>
                      )}

                      {ev.fittingType === 'REDUCER' && (
                        <>
                          {isMainRound ? (
                            <label className="col-span-2 block">
                              <span className="mb-0.5 block text-[9.5px] text-[#7DD3FC]">
                                {t.ductReducerEndDiaLabel}
                              </span>
                              <input
                                type="number"
                                inputMode="decimal"
                                min={0}
                                step={25}
                                dir="ltr"
                                value={ev.endDiameterMm ?? ''}
                                placeholder="250"
                                onChange={(e) => {
                                  const val = e.target.value ? Number(e.target.value) : undefined;
                                  const next = upsertDuctMeasurementVertexEvent(
                                    item,
                                    ev.vertexIndex,
                                    {
                                      endDiameterMm: val,
                                      connectionSize: val ? `Ø${val}` : undefined,
                                      detectedFromCad: false,
                                    },
                                    opts
                                  );
                                  onUpdateDuctMeasurement(item.id, next);
                                }}
                                className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                              />
                            </label>
                          ) : (
                            <>
                              <label className="block">
                                <span className="mb-0.5 block text-[9.5px] text-[#7DD3FC]">
                                  {t.ductReducerEndWidthLabel}
                                </span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  step={50}
                                  dir="ltr"
                                  value={ev.endWidthMm ?? ''}
                                  placeholder="400"
                                  onChange={(e) => {
                                    const wVal = e.target.value ? Number(e.target.value) : undefined;
                                    const hVal = ev.endHeightMm;
                                    const next = upsertDuctMeasurementVertexEvent(
                                      item,
                                      ev.vertexIndex,
                                      {
                                        endWidthMm: wVal,
                                        connectionSize: wVal
                                          ? `${wVal}×${hVal ?? wVal}`
                                          : undefined,
                                        detectedFromCad: false,
                                      },
                                      opts
                                    );
                                    onUpdateDuctMeasurement(item.id, next);
                                  }}
                                  className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                                />
                              </label>
                              <label className="block">
                                <span className="mb-0.5 block text-[9.5px] text-[#7DD3FC]">
                                  {t.ductReducerEndHeightLabel}
                                </span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min={0}
                                  step={50}
                                  dir="ltr"
                                  value={ev.endHeightMm ?? ''}
                                  placeholder="300"
                                  onChange={(e) => {
                                    const hVal = e.target.value ? Number(e.target.value) : undefined;
                                    const wVal = ev.endWidthMm;
                                    const next = upsertDuctMeasurementVertexEvent(
                                      item,
                                      ev.vertexIndex,
                                      {
                                        endHeightMm: hVal,
                                        connectionSize: wVal
                                          ? `${wVal}×${hVal ?? wVal}`
                                          : undefined,
                                        detectedFromCad: false,
                                      },
                                      opts
                                    );
                                    onUpdateDuctMeasurement(item.id, next);
                                  }}
                                  className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                                />
                              </label>
                            </>
                          )}
                          <div className="col-span-2 grid grid-cols-2 gap-1.5">
                            <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] p-0.5 text-[10px]">
                              {(
                                [
                                  { id: 'MIDDLE', label: t.ductAlignMiddleShort },
                                  { id: 'FLAT_TOP', label: t.ductAlignFlatTopShort },
                                  { id: 'FLAT_BOTTOM', label: t.ductAlignFlatBottomShort },
                                ] as const
                              ).map((a) => (
                                <button
                                  key={a.id}
                                  type="button"
                                  aria-pressed={(ev.reducerAlignment ?? 'MIDDLE') === a.id}
                                  onClick={() => {
                                    const next = upsertDuctMeasurementVertexEvent(
                                      item,
                                      ev.vertexIndex,
                                      { reducerAlignment: a.id, detectedFromCad: false },
                                      opts
                                    );
                                    onUpdateDuctMeasurement(item.id, next);
                                  }}
                                  className={`min-h-[38px] flex-1 rounded px-1 py-0.5 font-semibold sm:min-h-[22px] ${
                                    (ev.reducerAlignment ?? 'MIDDLE') === a.id
                                      ? 'bg-[#38BDF8]/20 text-[#7DD3FC]'
                                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                  }`}
                                >
                                  {a.label}
                                </button>
                              ))}
                            </div>
                            <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] p-0.5 text-[10px]">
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
                                  aria-pressed={(ev.eccentricSide ?? 'CENTER') === sd.id}
                                  onClick={() => {
                                    const next = upsertDuctMeasurementVertexEvent(
                                      item,
                                      ev.vertexIndex,
                                      { eccentricSide: sd.id, detectedFromCad: false },
                                      opts
                                    );
                                    onUpdateDuctMeasurement(item.id, next);
                                  }}
                                  className={`min-h-[38px] flex-1 rounded px-1 py-0.5 font-semibold sm:min-h-[22px] ${
                                    (ev.eccentricSide ?? 'CENTER') === sd.id
                                      ? 'bg-[#38BDF8]/20 text-[#7DD3FC]'
                                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                                  }`}
                                >
                                  {sd.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </>
                      )}

                      {(ev.fittingType === 'TEE_CONNECTION' ||
                        ev.fittingType === 'DAMPER' ||
                        ev.fittingType === 'DIFFUSER' ||
                        ev.fittingType === 'VAV_EQUIPMENT') && (
                        <label className="col-span-2 block">
                          <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                            {t.ductBranchSizeLabel}
                          </span>
                          <input
                            type="text"
                            dir="ltr"
                            value={ev.connectionSize ?? ''}
                            placeholder="300x200 / Ø200"
                            onChange={(e) => {
                              const next = upsertDuctMeasurementVertexEvent(
                                item,
                                ev.vertexIndex,
                                {
                                  connectionSize: e.target.value || undefined,
                                  detectedFromCad: false,
                                },
                                opts
                              );
                              onUpdateDuctMeasurement(item.id, next);
                            }}
                            className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                          />
                        </label>
                      )}

                      <label className="block">
                        <span className="mb-0.5 block text-[9.5px] text-[#38BDF8]">
                          {t.ductVertexNextElLabel}
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          step={100}
                          dir="ltr"
                          value={ev.downstreamElevationMm ?? ''}
                          placeholder="2800"
                          onChange={(e) => {
                            const next = upsertDuctMeasurementVertexEvent(
                              item,
                              ev.vertexIndex,
                              {
                                downstreamElevationMm:
                                  e.target.value !== '' ? Number(e.target.value) : undefined,
                                detectedFromCad: false,
                              },
                              opts
                            );
                            onUpdateDuctMeasurement(item.id, next);
                          }}
                          className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#38BDF8] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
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
                          dir="ltr"
                          value={ev.downstreamCfm ?? ''}
                          placeholder="CFM"
                          onChange={(e) => {
                            const next = upsertDuctMeasurementVertexEvent(
                              item,
                              ev.vertexIndex,
                              {
                                downstreamCfm: e.target.value ? Number(e.target.value) : undefined,
                                detectedFromCad: false,
                              },
                              opts
                            );
                            onUpdateDuctMeasurement(item.id, next);
                          }}
                          className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#A78BFA] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                        />
                      </label>
                    </div>

                    <input
                      type="text"
                      dir="auto"
                      data-testid={`${testIdPrefix}-pt-note-${item.id}-${ev.vertexIndex}`}
                      value={ev.note ?? ''}
                      placeholder={evDisp.autoInfo || t.ductVertexNotePlaceholder}
                      onChange={(e) => {
                        const next = upsertDuctMeasurementVertexEvent(
                          item,
                          ev.vertexIndex,
                          {
                            note: e.target.value || undefined,
                            detectedFromCad: false,
                          },
                          opts
                        );
                        onUpdateDuctMeasurement(item.id, next);
                      }}
                      className="min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[28px] sm:px-2 sm:py-0.5 sm:text-[11px]"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
        );
      })()}
    </div>
  );
};
