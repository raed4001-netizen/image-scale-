import React, { useEffect, useState } from 'react';
import { Check, FileText, History, Move, Ruler, SlidersHorizontal, X } from 'lucide-react';
import {
  AppLanguage,
  MeasurementUnit,
  NormalizedPoint,
  PdfDimensionTextHint,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatNumeric, pixelDistance } from '../utils/geometry';

interface QuickScaleBarProps {
  language: AppLanguage;
  pageCount: number;
  applyToAllPages: boolean;
  onToggleApplyToAll: (val: boolean) => void;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  pageWidthPx: number;
  pageHeightPx: number;
  anchorScreenX?: number;
  anchorScreenY?: number;
  viewportWidth: number;
  viewportHeight: number;
  pdfHint: PdfDimensionTextHint | null;
  lastLength?: number;
  lastUnit?: MeasurementUnit;
  defaultUnit: MeasurementUnit;
  onQuickApply: (length: number, unit: MeasurementUnit, applyAll: boolean) => void;
  onOpenCustom: () => void;
  onCancel: () => void;
}

const PRESETS: Array<{ length: number; unit: MeasurementUnit }> = [
  { length: 1, unit: 'm' },
  { length: 2, unit: 'm' },
  { length: 5, unit: 'm' },
  { length: 10, unit: 'm' },
  { length: 100, unit: 'cm' },
];

const UNITS: MeasurementUnit[] = ['mm', 'cm', 'm', 'in', 'ft'];

export const QuickScaleBar: React.FC<QuickScaleBarProps> = ({
  language,
  pageCount,
  applyToAllPages,
  onToggleApplyToAll,
  p1,
  p2,
  pageWidthPx,
  pageHeightPx,
  anchorScreenX,
  anchorScreenY,
  viewportWidth,
  viewportHeight,
  pdfHint,
  lastLength,
  lastUnit,
  defaultUnit,
  onQuickApply,
  onOpenCustom,
  onCancel,
}) => {
  const t = TRANSLATIONS[language];
  const spanPx = Math.round(pixelDistance(p1, p2, pageWidthPx, pageHeightPx));

  const [inlineLength, setInlineLength] = useState<string>(() => {
    if (pdfHint) return String(pdfHint.numericValue);
    if (lastLength && lastLength > 0) return String(lastLength);
    return '';
  });
  const [inlineUnit, setInlineUnit] = useState<MeasurementUnit>(() => {
    if (pdfHint) return pdfHint.unit;
    return lastUnit ?? defaultUnit;
  });

  useEffect(() => {
    if (pdfHint) {
      setInlineLength(String(pdfHint.numericValue));
      setInlineUnit(pdfHint.unit);
    } else if (lastLength && lastLength > 0) {
      setInlineLength(String(lastLength));
      setInlineUnit(lastUnit ?? defaultUnit);
    } else {
      setInlineUnit(defaultUnit);
    }
  }, [pdfHint, lastLength, lastUnit, defaultUnit]);

  const showLastUsed =
    lastLength &&
    lastLength > 0 &&
    lastUnit &&
    !PRESETS.some((p) => p.length === lastLength && p.unit === lastUnit);

  const handleSubmitInline = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseFloat(inlineLength.replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    onQuickApply(parsed, inlineUnit, applyToAllPages);
  };

  // Anchor near the gold line's midpoint on desktop; clean bottom sheet card on mobile
  const isMobile = viewportWidth < 640;
  const boxWidth = isMobile
    ? Math.max(280, viewportWidth - 16)
    : Math.min(460, Math.max(300, viewportWidth - 24));
  const useAnchored =
    !isMobile &&
    typeof anchorScreenX === 'number' &&
    typeof anchorScreenY === 'number';

  let stylePos: React.CSSProperties = {
    bottom: '8px',
    left: '50%',
    transform: 'translateX(-50%)',
    width: `${boxWidth}px`,
  };

  if (useAnchored && anchorScreenX !== undefined && anchorScreenY !== undefined) {
    const clampedLeft = Math.max(
      12,
      Math.min(viewportWidth - boxWidth - 12, anchorScreenX - boxWidth / 2)
    );
    const placeAbove = anchorScreenY > viewportHeight * 0.45;
    const targetTop = placeAbove
      ? Math.max(56, anchorScreenY - 195)
      : Math.min(viewportHeight - 195, anchorScreenY + 46);
    stylePos = {
      left: `${clampedLeft}px`,
      top: `${targetTop}px`,
      width: `${boxWidth}px`,
    };
  }

  return (
    <div
      role="region"
      aria-label={t.quickScaleTitle}
      style={stylePos}
      onPointerDown={(e) => e.stopPropagation()}
      className="absolute z-30 flex max-w-[96vw] flex-col gap-2.5 rounded-2xl border border-[#FFB300]/75 bg-[#131A22]/96 px-3.5 py-3 shadow-2xl backdrop-blur-sm sm:rounded-xl sm:px-4"
    >
      {/* Top row: Drag tip + Cancel */}
      <div className="flex items-center justify-between gap-2 border-b border-[#243040] pb-2 text-xs">
        <div className="flex min-w-0 items-center gap-1.5 text-[#FFB300]">
          <Move className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="truncate font-medium">
            {isMobile ? t.hintMobileScale : t.quickScaleDragTip}
          </span>
          <span className="font-mono-tabular shrink-0 text-[#94A3B8]" dir="ltr">
            ({spanPx} px)
          </span>
        </div>

        <button
          type="button"
          onClick={onCancel}
          aria-label={t.cancelScale}
          className="flex min-h-[38px] shrink-0 items-center gap-1 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-2.5 py-1 text-[11px] font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/20 whitespace-nowrap sm:min-h-0"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.cancelScale}</span>
        </button>
      </div>

      {/* Inline direct numeric length entry right over the line */}
      <form onSubmit={handleSubmitInline} className="flex items-center gap-1.5">
        <Ruler className="h-4 w-4 shrink-0 text-[#FFB300]" aria-hidden="true" />
        <input
          type="number"
          inputMode="decimal"
          step="any"
          min="0.0001"
          autoFocus={!isMobile}
          aria-label={t.realLengthLabel}
          value={inlineLength}
          onChange={(e) => setInlineLength(e.target.value)}
          placeholder={t.inlineScalePlaceholder}
          dir="ltr"
          className="font-mono-tabular min-h-[44px] w-20 flex-1 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 py-1.5 text-sm font-semibold text-[#F1F5F9] outline-none focus:border-[#FFB300] sm:min-h-0"
        />
        <select
          aria-label={t.referenceUnitLabel}
          value={inlineUnit}
          onChange={(e) => setInlineUnit(e.target.value as MeasurementUnit)}
          className="font-mono-tabular min-h-[44px] rounded-lg border border-[#243040] bg-[#0B0F14] px-2 py-1.5 text-xs font-medium text-[#F1F5F9] outline-none focus:border-[#FFB300] sm:min-h-0"
        >
          {UNITS.map((u) => (
            <option key={u} value={u}>
              {t.units[u].short}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg bg-[#FFB300] px-3.5 py-1.5 text-xs font-semibold text-[#0B0F14] transition-colors hover:bg-[#FFC107] whitespace-nowrap sm:min-h-0 sm:px-3"
        >
          <Check className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.inlineScaleApply}</span>
        </button>
        <button
          type="button"
          onClick={onOpenCustom}
          title={t.quickScaleCustom}
          aria-label={t.quickScaleCustom}
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#243040] bg-[#1B2430] p-1.5 text-[#94A3B8] transition-colors hover:border-[#FFB300] hover:text-[#FFB300] sm:min-h-0 sm:min-w-0"
        >
          <SlidersHorizontal className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        </button>
      </form>

      {/* Quick Presets + Apply to All PDF */}
      <div className="flex flex-wrap items-center gap-1.5">
        {pdfHint && (
          <button
            type="button"
            onClick={() =>
              onQuickApply(pdfHint.numericValue, pdfHint.unit, applyToAllPages)
            }
            className="flex min-h-[36px] items-center gap-1 rounded-md border border-[#00E5FF] bg-[#00E5FF]/15 px-2.5 py-1 text-[11px] font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 whitespace-nowrap sm:min-h-0 sm:px-2"
          >
            <FileText className="h-3 w-3" aria-hidden="true" />
            <span>
              {formatNumeric(pdfHint.numericValue)} {t.units[pdfHint.unit].short}
            </span>
          </button>
        )}

        {showLastUsed && lastLength && lastUnit && (
          <button
            type="button"
            onClick={() => onQuickApply(lastLength, lastUnit, applyToAllPages)}
            className="flex min-h-[36px] items-center gap-1 rounded-md border border-[#A78BFA]/60 bg-[#A78BFA]/15 px-2.5 py-1 text-[11px] font-semibold text-[#A78BFA] transition-colors hover:bg-[#A78BFA]/25 whitespace-nowrap sm:min-h-0 sm:px-2"
          >
            <History className="h-3 w-3" aria-hidden="true" />
            <span>
              {formatNumeric(lastLength)} {t.units[lastUnit].short}
            </span>
          </button>
        )}

        {PRESETS.map((preset) => (
          <button
            key={`${preset.length}-${preset.unit}`}
            type="button"
            onClick={() => onQuickApply(preset.length, preset.unit, applyToAllPages)}
            className="font-mono-tabular min-h-[36px] rounded-md border border-[#243040] bg-[#1B2430] px-2.5 py-1 text-[11px] font-semibold text-[#F1F5F9] transition-colors hover:border-[#FFB300] hover:text-[#FFB300] whitespace-nowrap sm:min-h-0 sm:px-2"
          >
            {preset.length} {t.units[preset.unit].short}
          </button>
        ))}

        {pageCount > 1 && (
          <label className="ms-auto flex min-h-[36px] cursor-pointer items-center gap-1.5 text-[11px] font-medium text-[#CBD5E1] sm:min-h-0">
            <input
              type="checkbox"
              checked={applyToAllPages}
              onChange={(e) => onToggleApplyToAll(e.target.checked)}
              className="h-4 w-4 accent-[#FFB300] sm:h-3.5 sm:w-3.5"
            />
            <span>{t.applyToAllPdfPages}</span>
          </label>
        )}
      </div>
    </div>
  );
};
