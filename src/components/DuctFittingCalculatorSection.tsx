import React, { useMemo, useState } from 'react';
import { Calculator, Check, Plus, Send, Trash2 } from 'lucide-react';
import { AppLanguage } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  calculateDuctFittingAreaAndWeight,
  computeTransitionEquivalentDiaMm,
  DuctAreaFittingType,
  SHOP_WIDTH_GAUGE_TABLE,
} from '../utils/ductAreaWeightFormulas';
import type { CustomOrderAccessoryItem } from '../utils/hvacProcurementOrder';
import {
  computeSheetAreaSqM,
  DEFAULT_SHEET_LENGTH_M,
  DEFAULT_SHEET_WIDTH_M,
} from '../utils/smacnaGaugeGuideline';

const FITTING_TYPES: ReadonlyArray<DuctAreaFittingType> = [
  'STRAIGHT',
  'ELBOW',
  'REDUCING_ELBOW',
  'REDUCER',
  'DROP_NECK',
  'END_CAP',
  'OFFSET',
  'TRANSITION',
  'TEE',
  'RADIUS_TEE',
];

interface BatchTakeoffItem {
  id: string;
  fittingType: DuctAreaFittingType;
  specText: string;
  quantity: number;
  areaSqM: number;
  gaugeNumber: number;
  netWeightKg: number;
  jointingKg: number;
  totalWeightKg: number;
}

interface DuctFittingCalculatorSectionProps {
  language: AppLanguage;
  sheetWidthM?: number;
  sheetLengthM?: number;
  onAddItemsToProject?: (items: CustomOrderAccessoryItem[]) => void;
}

function parseOptionalPos(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseNumOrZero(raw: string): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export const DuctFittingCalculatorSection: React.FC<DuctFittingCalculatorSectionProps> = ({
  language,
  sheetWidthM = DEFAULT_SHEET_WIDTH_M,
  sheetLengthM = DEFAULT_SHEET_LENGTH_M,
  onAddItemsToProject,
}) => {
  const t = TRANSLATIONS[language];
  const [fittingType, setFittingType] = useState<DuctAreaFittingType>('ELBOW');
  const [widthMmStr, setWidthMmStr] = useState<string>('800');
  const [heightMmStr, setHeightMmStr] = useState<string>('400');
  const [smallWidthMmStr, setSmallWidthMmStr] = useState<string>('500');
  const [smallHeightMmStr, setSmallHeightMmStr] = useState<string>('300');
  const [w2MmStr, setW2MmStr] = useState<string>('800');
  const [h2MmStr, setH2MmStr] = useState<string>('400');
  const [w3MmStr, setW3MmStr] = useState<string>('500');
  const [h3MmStr, setH3MmStr] = useState<string>('300');
  const [radiusMmStr, setRadiusMmStr] = useState<string>('');
  const [angleDegStr, setAngleDegStr] = useState<string>('');
  const [diameterMmStr, setDiameterMmStr] = useState<string>('');
  const [lengthMStr, setLengthMStr] = useState<string>('1.2');
  const [length1MStr, setLength1MStr] = useState<string>('0.5');
  const [length2MStr, setLength2MStr] = useState<string>('0.6');
  const [length3MStr, setLength3MStr] = useState<string>('0.4');
  const [qtyStr, setQtyStr] = useState<string>('1');
  const [jointingKgStr, setJointingKgStr] = useState<string>('0');
  const [batchItems, setBatchItems] = useState<BatchTakeoffItem[]>([]);
  const [addedNotice, setAddedNotice] = useState<string | null>(null);
  const sheetAreaSqM = computeSheetAreaSqM(sheetWidthM, sheetLengthM);

  const W = parseNumOrZero(widthMmStr);
  const H = parseNumOrZero(heightMmStr);
  const eqDiaHint = useMemo(() => computeTransitionEquivalentDiaMm(W, H), [W, H]);

  const result = useMemo(
    () =>
      calculateDuctFittingAreaAndWeight({
        fittingType,
        widthMm: W,
        heightMm: H,
        smallWidthMm: parseNumOrZero(smallWidthMmStr),
        smallHeightMm: parseNumOrZero(smallHeightMmStr),
        w2Mm: parseNumOrZero(w2MmStr),
        h2Mm: parseNumOrZero(h2MmStr),
        w3Mm: parseNumOrZero(w3MmStr),
        h3Mm: parseNumOrZero(h3MmStr),
        radiusMm: parseOptionalPos(radiusMmStr),
        angleDeg: parseOptionalPos(angleDegStr),
        diameterMm: parseOptionalPos(diameterMmStr),
        lengthM: parseNumOrZero(lengthMStr),
        length1M: parseNumOrZero(length1MStr),
        length2M: parseNumOrZero(length2MStr),
        length3M: parseNumOrZero(length3MStr),
        quantity: Math.max(1, Math.round(parseNumOrZero(qtyStr) || 1)),
        jointingKg: parseNumOrZero(jointingKgStr),
      }),
    [
      fittingType,
      W,
      H,
      smallWidthMmStr,
      smallHeightMmStr,
      w2MmStr,
      h2MmStr,
      w3MmStr,
      h3MmStr,
      radiusMmStr,
      angleDegStr,
      diameterMmStr,
      lengthMStr,
      length1MStr,
      length2MStr,
      length3MStr,
      qtyStr,
      jointingKgStr,
    ]
  );

  const needsSmallEnd =
    fittingType === 'REDUCING_ELBOW' ||
    fittingType === 'REDUCER' ||
    fittingType === 'DROP_NECK' ||
    fittingType === 'RADIUS_TEE';
  const needsElbowArc =
    fittingType === 'ELBOW' || fittingType === 'REDUCING_ELBOW' || fittingType === 'RADIUS_TEE';
  const needsSingleL =
    fittingType === 'STRAIGHT' ||
    fittingType === 'REDUCER' ||
    fittingType === 'DROP_NECK' ||
    fittingType === 'TRANSITION';
  const needsL1L2 = fittingType === 'OFFSET' || fittingType === 'TEE';
  const needsL3 = fittingType === 'TEE' || fittingType === 'RADIUS_TEE';
  const isTee = fittingType === 'TEE';
  const isTransition = fittingType === 'TRANSITION';

  const buildCurrentSpecText = () => {
    const specParts: string[] = [`${W}×${H}`];
    if (needsSmallEnd) specParts.push(`→ ${smallWidthMmStr || W}×${smallHeightMmStr || H}`);
    if (isTransition && result.derived.resolvedDiameterMm) {
      specParts.push(`Ø${Math.round(result.derived.resolvedDiameterMm)}`);
    }
    if (needsElbowArc && result.derived.resolvedRadiusMm !== undefined) {
      specParts.push(`R${Math.round(result.derived.resolvedRadiusMm)}`);
    }
    return specParts.join(' ');
  };

  const toProjectTakeoffItem = (
    item: BatchTakeoffItem
  ): CustomOrderAccessoryItem => ({
    id: `calc-proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: `${t.ductCalcFittingNames[item.fittingType]} ${item.specText}`,
    unit: 'pcs',
    qty: item.quantity,
    source: 'CALCULATOR',
    fittingType: item.fittingType,
    specText: item.specText,
    gaugeLabel: `${item.gaugeNumber} Ga`,
    areaSqM: Number(item.areaSqM.toFixed(3)),
    netWeightKg: Number(item.netWeightKg.toFixed(2)),
    jointingKg: Number(item.jointingKg.toFixed(2)),
    totalWeightKg: Number(item.totalWeightKg.toFixed(2)),
    sheetCount: Math.max(1, Math.ceil((item.areaSqM * 1.1) / sheetAreaSqM)),
    createdAt: Date.now(),
  });

  const flashAddedNotice = (count: number) => {
    const msg = t.ductCalcAddedNotice(count);
    setAddedNotice(msg);
    window.setTimeout(() => {
      setAddedNotice((prev) => (prev === msg ? null : prev));
    }, 2200);
  };

  const handleAddToList = () => {
    if (result.totalAreaSqM <= 0) return;
    setBatchItems((prev) => [
      ...prev,
      {
        id: `calc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        fittingType,
        specText: buildCurrentSpecText(),
        quantity: result.quantity,
        areaSqM: result.totalAreaSqM,
        gaugeNumber: result.gauge.gaugeNumber,
        netWeightKg: result.netWeightKg,
        jointingKg: result.jointingKg,
        totalWeightKg: result.totalWeightKg,
      },
    ]);
  };

  const handlePushCurrentToProject = () => {
    if (!onAddItemsToProject || result.totalAreaSqM <= 0) return;
    const specText = buildCurrentSpecText();
    onAddItemsToProject([
      toProjectTakeoffItem({
        id: `calc-cur-${Date.now()}`,
        fittingType,
        specText,
        quantity: result.quantity,
        areaSqM: result.totalAreaSqM,
        gaugeNumber: result.gauge.gaugeNumber,
        netWeightKg: result.netWeightKg,
        jointingKg: result.jointingKg,
        totalWeightKg: result.totalWeightKg,
      }),
    ]);
    flashAddedNotice(1);
  };

  const handlePushBatchToProject = () => {
    if (!onAddItemsToProject || batchItems.length === 0) return;
    onAddItemsToProject(batchItems.map(toProjectTakeoffItem));
    flashAddedNotice(batchItems.length);
  };

  const batchTotals = useMemo(
    () =>
      batchItems.reduce(
        (acc, item) => ({
          areaSqM: acc.areaSqM + item.areaSqM,
          netWeightKg: acc.netWeightKg + item.netWeightKg,
          jointingKg: acc.jointingKg + item.jointingKg,
          totalWeightKg: acc.totalWeightKg + item.totalWeightKg,
        }),
        { areaSqM: 0, netWeightKg: 0, jointingKg: 0, totalWeightKg: 0 }
      ),
    [batchItems]
  );

  return (
    <section
      data-testid="duct-fitting-calculator"
      className="overflow-hidden rounded-xl border border-[#243040] bg-[#0B0F14]/85"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#243040] bg-[#131A22] px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Calculator className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
          <h3 className="truncate text-xs font-bold text-[#F1F5F9]">{t.ductCalcTitle}</h3>
        </div>
        <div
          dir="ltr"
          className="font-mono-tabular flex items-center gap-2 text-[10.5px] text-[#94A3B8]"
        >
          <span>{result.gauge.gaugeLabel}</span>
          <span aria-hidden="true">·</span>
          <span className="text-[#F59E0B]">{result.kgPerSqM.toFixed(2)} kg/m²</span>
        </div>
      </div>

      <div className="space-y-3 p-3.5">
        {/* Fitting Selector + Qty + Jointing */}
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <div className="sm:col-span-6">
            <label
              htmlFor="duct-calc-fitting-select"
              className="mb-1 block text-[10.5px] font-medium text-[#94A3B8]"
            >
              {t.ductCalcFittingLabel}
            </label>
            <select
              id="duct-calc-fitting-select"
              data-testid="duct-calc-fitting-select"
              value={fittingType}
              onChange={(e) => setFittingType(e.target.value as DuctAreaFittingType)}
              className="min-h-[38px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2.5 py-1.5 text-xs font-semibold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
            >
              {FITTING_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {t.ductCalcFittingNames[ft]}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:col-span-6">
            <div>
              <label
                htmlFor="duct-calc-qty"
                className="mb-1 block text-[10.5px] font-medium text-[#94A3B8]"
              >
                {language === 'ar' ? 'الكمية' : 'Qty'}
              </label>
              <input
                id="duct-calc-qty"
                type="number"
                inputMode="numeric"
                min="1"
                step="1"
                data-testid="duct-calc-qty"
                value={qtyStr}
                onChange={(e) => setQtyStr(e.target.value)}
                className="font-mono-tabular min-h-[38px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2.5 py-1.5 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
              />
            </div>

            <div>
              <label
                htmlFor="duct-calc-jointing"
                className="mb-1 block text-[10.5px] font-medium text-[#94A3B8]"
              >
                {t.ductJointingWeightLabel}
              </label>
              <input
                id="duct-calc-jointing"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.1"
                data-testid="duct-calc-jointing"
                value={jointingKgStr}
                onChange={(e) => setJointingKgStr(e.target.value)}
                className="font-mono-tabular min-h-[38px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2.5 py-1.5 text-end text-xs font-bold text-[#34D399] outline-none focus:border-[#34D399]"
              />
            </div>
          </div>
        </div>

        {/* Dimensions (mm) and Lengths (m) */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" dir="ltr">
          <div>
            <label htmlFor="duct-calc-w" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
              {isTee ? 'W1 (mm)' : 'W large (mm)'}
            </label>
            <input
              id="duct-calc-w"
              type="number"
              inputMode="decimal"
              min="0"
              step="50"
              data-testid="duct-calc-w"
              value={widthMmStr}
              onChange={(e) => setWidthMmStr(e.target.value)}
              className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
            />
          </div>

          <div>
            <label htmlFor="duct-calc-h" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
              {isTee ? 'H1 (mm)' : 'H large (mm)'}
            </label>
            <input
              id="duct-calc-h"
              type="number"
              inputMode="decimal"
              min="0"
              step="50"
              data-testid="duct-calc-h"
              value={heightMmStr}
              onChange={(e) => setHeightMmStr(e.target.value)}
              className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
            />
          </div>

          {needsSmallEnd && (
            <>
              <div>
                <label htmlFor="duct-calc-sw" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  w small (mm)
                </label>
                <input
                  id="duct-calc-sw"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="50"
                  data-testid="duct-calc-sw"
                  value={smallWidthMmStr}
                  onChange={(e) => setSmallWidthMmStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div>
                <label htmlFor="duct-calc-sh" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  h small (mm)
                </label>
                <input
                  id="duct-calc-sh"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="50"
                  data-testid="duct-calc-sh"
                  value={smallHeightMmStr}
                  onChange={(e) => setSmallHeightMmStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
                />
              </div>
            </>
          )}

          {isTee && (
            <>
              <div>
                <label htmlFor="duct-calc-w2" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  W2 (mm)
                </label>
                <input
                  id="duct-calc-w2"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="50"
                  value={w2MmStr}
                  onChange={(e) => setW2MmStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div>
                <label htmlFor="duct-calc-h2" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  H2 (mm)
                </label>
                <input
                  id="duct-calc-h2"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="50"
                  value={h2MmStr}
                  onChange={(e) => setH2MmStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div>
                <label htmlFor="duct-calc-w3" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  W3 (mm)
                </label>
                <input
                  id="duct-calc-w3"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="50"
                  value={w3MmStr}
                  onChange={(e) => setW3MmStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div>
                <label htmlFor="duct-calc-h3" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  H3 (mm)
                </label>
                <input
                  id="duct-calc-h3"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="50"
                  value={h3MmStr}
                  onChange={(e) => setH3MmStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
                />
              </div>
            </>
          )}

          {needsElbowArc && (
            <>
              <div>
                <label htmlFor="duct-calc-r" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  R throat (mm)
                </label>
                <input
                  id="duct-calc-r"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="25"
                  data-testid="duct-calc-r"
                  placeholder={W > 0 ? `${Math.round(W / 2)}` : 'W/2'}
                  value={radiusMmStr}
                  onChange={(e) => setRadiusMmStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div>
                <label htmlFor="duct-calc-angle" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  Angle (°)
                </label>
                <input
                  id="duct-calc-angle"
                  type="number"
                  inputMode="decimal"
                  min="1"
                  max="180"
                  step="15"
                  data-testid="duct-calc-angle"
                  placeholder="90"
                  value={angleDegStr}
                  onChange={(e) => setAngleDegStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF]"
                />
              </div>
            </>
          )}

          {isTransition && (
            <div>
              <label htmlFor="duct-calc-d" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                Dia D (mm)
              </label>
              <input
                id="duct-calc-d"
                type="number"
                inputMode="decimal"
                min="0"
                step="25"
                data-testid="duct-calc-d"
                placeholder={eqDiaHint > 0 ? `${eqDiaHint.toFixed(0)}` : 'Auto'}
                value={diameterMmStr}
                onChange={(e) => setDiameterMmStr(e.target.value)}
                className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF]"
              />
            </div>
          )}

          {needsSingleL && (
            <div>
              <label htmlFor="duct-calc-l" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                L (m)
              </label>
              <input
                id="duct-calc-l"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.1"
                data-testid="duct-calc-l"
                value={lengthMStr}
                onChange={(e) => setLengthMStr(e.target.value)}
                className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#38BDF8] outline-none focus:border-[#38BDF8]"
              />
            </div>
          )}

          {needsL1L2 && (
            <>
              <div>
                <label htmlFor="duct-calc-l1" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  L1 (m)
                </label>
                <input
                  id="duct-calc-l1"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.1"
                  data-testid="duct-calc-l1"
                  value={length1MStr}
                  onChange={(e) => setLength1MStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#38BDF8] outline-none focus:border-[#38BDF8]"
                />
              </div>
              <div>
                <label htmlFor="duct-calc-l2" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                  L2 (m)
                </label>
                <input
                  id="duct-calc-l2"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.1"
                  data-testid="duct-calc-l2"
                  value={length2MStr}
                  onChange={(e) => setLength2MStr(e.target.value)}
                  className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#38BDF8] outline-none focus:border-[#38BDF8]"
                />
              </div>
            </>
          )}

          {needsL3 && (
            <div>
              <label htmlFor="duct-calc-l3" className="mb-1 block text-[10px] font-medium text-[#94A3B8]">
                L3 branch (m)
              </label>
              <input
                id="duct-calc-l3"
                type="number"
                inputMode="decimal"
                min="0"
                step="0.1"
                data-testid="duct-calc-l3"
                value={length3MStr}
                onChange={(e) => setLength3MStr(e.target.value)}
                className="font-mono-tabular min-h-[36px] w-full rounded-md border border-[#243040] bg-[#131A22] px-2 py-1 text-end text-xs font-bold text-[#38BDF8] outline-none focus:border-[#38BDF8]"
              />
            </div>
          )}
        </div>

        {/* Formula & Derived Values Line (clean unboxed text with · separators) */}
        <div
          dir="ltr"
          data-testid="duct-calc-formula-line"
          className="font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-[#243040]/70 pt-2 text-[10.5px] text-[#94A3B8]"
        >
          <span>{result.formulaExpression}</span>
          {result.derived.resolvedRadiusMm !== undefined && (
            <>
              <span aria-hidden="true">·</span>
              <span>R={result.derived.resolvedRadiusMm.toFixed(0)}mm</span>
            </>
          )}
          {result.derived.heelArcM !== undefined && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#38BDF8]">Heel={result.derived.heelArcM.toFixed(3)}m</span>
            </>
          )}
          {fittingType === 'RADIUS_TEE' && result.derived.throatArcM !== undefined && (
            <>
              <span aria-hidden="true">·</span>
              <span>L1={result.derived.throatArcM.toFixed(3)}m</span>
            </>
          )}
          {result.derived.resolvedDiameterMm !== undefined && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#38BDF8]">D={result.derived.resolvedDiameterMm.toFixed(1)}mm</span>
            </>
          )}
        </div>

        {/* Result Summary Strip + Add to Batch */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#243040] pt-2.5">
          <div className="grid flex-1 grid-cols-3 gap-2 font-mono-tabular" dir="ltr">
            <div>
              <span className="block text-[10px] text-[#94A3B8]">Area</span>
              <span
                data-testid="duct-calc-area"
                className="text-sm font-bold text-[#38BDF8]"
              >
                {result.totalAreaSqM.toFixed(2)} m²
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-[#94A3B8]">{t.ductNetWeightLabel}</span>
              <span
                data-testid="duct-calc-net-kg"
                className="text-sm font-bold text-[#F59E0B]"
              >
                {result.netWeightKg.toFixed(2)} kg
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-[#94A3B8]">{t.ductTotalWeightLabel}</span>
              <span
                data-testid="duct-calc-total-kg"
                className="text-sm font-bold text-[#34D399]"
              >
                {result.totalWeightKg.toFixed(2)} kg
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="duct-calc-add-btn"
              onClick={handleAddToList}
              disabled={result.totalAreaSqM <= 0}
              className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-md bg-[#00E5FF] px-3 py-1.5 text-[11px] font-bold text-[#0B0F14] transition-colors hover:bg-[#38BDF8] disabled:opacity-40 whitespace-nowrap sm:min-h-[36px]"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.ductCalcAddToListBtn}</span>
            </button>
            {onAddItemsToProject && (
              <button
                type="button"
                data-testid="duct-calc-add-project-btn"
                onClick={handlePushCurrentToProject}
                disabled={result.totalAreaSqM <= 0}
                className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-md border border-[#34D399]/60 bg-[#34D399]/18 px-3 py-1.5 text-[11px] font-bold text-[#34D399] transition-colors hover:bg-[#34D399]/28 disabled:opacity-40 whitespace-nowrap sm:min-h-[36px]"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.ductCalcAddToProjectBtn}</span>
              </button>
            )}
          </div>
        </div>

        {addedNotice && (
          <div
            role="status"
            data-testid="duct-calc-added-notice"
            className="flex items-center gap-1.5 rounded-lg border border-[#34D399]/45 bg-[#34D399]/12 px-2.5 py-1.5 text-[11px] font-semibold text-[#34D399]"
          >
            <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{addedNotice}</span>
          </div>
        )}

        {/* Accumulated Takeoff List */}
        {batchItems.length > 0 && (
          <div className="border-t border-[#243040] pt-2.5">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#F1F5F9]">
                {t.ductCalcBatchListTitle} ({batchItems.length})
              </span>
              <div className="flex items-center gap-2">
                {onAddItemsToProject && (
                  <button
                    type="button"
                    data-testid="duct-calc-add-batch-project-btn"
                    onClick={handlePushBatchToProject}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded border border-[#34D399]/55 bg-[#34D399]/15 px-2.5 py-0.5 text-[10.5px] font-bold text-[#34D399] hover:bg-[#34D399]/25 sm:min-h-0"
                  >
                    <Send className="h-3 w-3" aria-hidden="true" />
                    <span>{t.ductCalcAddBatchToProjectBtn}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="duct-calc-clear-list"
                  onClick={() => setBatchItems([])}
                  className="text-[10.5px] font-medium text-[#94A3B8] hover:text-[#FB7185]"
                >
                  {t.ductCalcClearListBtn}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-[#243040]">
              <table className="w-full border-collapse text-[10.5px]" dir="ltr">
                <thead className="border-b border-[#243040] bg-[#131A22] text-[#94A3B8]">
                  <tr>
                    <th className="px-2 py-1.5 text-start font-semibold">Item</th>
                    <th className="px-1.5 py-1.5 text-end font-semibold">Ga</th>
                    <th className="px-1.5 py-1.5 text-end font-semibold">m²</th>
                    <th className="px-1.5 py-1.5 text-end font-semibold">Net</th>
                    <th className="px-1.5 py-1.5 text-end font-semibold">Total kg</th>
                    <th className="w-7 px-1 py-1.5" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#243040]/60 font-mono-tabular">
                  {batchItems.map((it) => (
                    <tr key={it.id} className="hover:bg-[#1B2430]/40">
                      <td className="px-2 py-1.5 text-[#F1F5F9]">
                        <span className="font-semibold">{t.ductCalcFittingNames[it.fittingType]}</span>{' '}
                        <span className="text-[#94A3B8]">{it.specText}</span>
                        {it.quantity > 1 && <span className="text-[#00E5FF]"> ×{it.quantity}</span>}
                      </td>
                      <td className="px-1.5 py-1.5 text-end text-[#CBD5E1]">{it.gaugeNumber}</td>
                      <td className="px-1.5 py-1.5 text-end text-[#38BDF8]">{it.areaSqM.toFixed(2)}</td>
                      <td className="px-1.5 py-1.5 text-end text-[#F59E0B]">{it.netWeightKg.toFixed(1)}</td>
                      <td className="px-1.5 py-1.5 text-end font-bold text-[#34D399]">
                        {it.totalWeightKg.toFixed(1)}
                      </td>
                      <td className="px-1 py-1.5 text-end">
                        <button
                          type="button"
                          aria-label={t.deleteAction}
                          onClick={() => setBatchItems((p) => p.filter((x) => x.id !== it.id))}
                          className="rounded p-0.5 text-[#64748B] hover:text-[#FB7185]"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-[#243040] bg-[#131A22] font-bold">
                    <td className="px-2 py-1.5 text-[#F1F5F9]" colSpan={2}>
                      SUM
                    </td>
                    <td className="px-1.5 py-1.5 text-end text-[#38BDF8]">
                      {batchTotals.areaSqM.toFixed(2)}
                    </td>
                    <td className="px-1.5 py-1.5 text-end text-[#F59E0B]">
                      {batchTotals.netWeightKg.toFixed(1)}
                    </td>
                    <td className="px-1.5 py-1.5 text-end text-[#34D399]">
                      {batchTotals.totalWeightKg.toFixed(1)}
                    </td>
                    <td />
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Compact Width-to-Gauge Rule Reference Footer */}
      <div className="border-t border-[#243040] bg-[#131A22]/70 px-3.5 py-2">
        <div className="mb-1 flex items-center justify-between text-[10.5px]">
          <span className="font-semibold text-[#CBD5E1]">{t.ductShopWidthTableTitle}</span>
          <span dir="ltr" className="font-mono-tabular text-[#64748B]">
            Total = Area × kg/m² + Jointing
          </span>
        </div>
        <div className="grid grid-cols-4 gap-1.5 font-mono-tabular text-[10px]" dir="ltr">
          {SHOP_WIDTH_GAUGE_TABLE.map((row) => (
            <div
              key={row.gaugeNumber}
              className={`rounded border px-2 py-1 ${
                result.gauge.gaugeNumber === row.gaugeNumber
                  ? 'border-[#38BDF8] bg-[#38BDF8]/12 text-[#F1F5F9]'
                  : 'border-[#243040] bg-[#0B0F14]/80 text-[#94A3B8]'
              }`}
            >
              <div className="font-semibold text-[#F1F5F9]">{row.widthRuleLabel}</div>
              <div>
                {row.gaugeNumber} Ga · <span className="text-[#F59E0B]">{row.kgPerSqM.toFixed(2)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
};
