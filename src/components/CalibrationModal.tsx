import React, { useEffect, useState } from 'react';
import { Ruler, Trash2, X } from 'lucide-react';
import { AppLanguage, MeasurementUnit, NormalizedPoint } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatNumeric, pixelDistance } from '../utils/geometry';

interface CalibrationModalProps {
  isOpen: boolean;
  language: AppLanguage;
  pageCount: number;
  applyToAllPages: boolean;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  pageWidthPx: number;
  pageHeightPx: number;
  initialLength?: number;
  initialUnit: MeasurementUnit;
  onConfirm: (realLength: number, unit: MeasurementUnit, applyToAll: boolean) => void;
  onClearScale?: () => void;
  onCancel: () => void;
}

const UNITS: MeasurementUnit[] = ['mm', 'cm', 'm', 'in', 'ft'];

const CalibrationModalComponent: React.FC<CalibrationModalProps> = ({
  isOpen,
  language,
  pageCount,
  applyToAllPages,
  p1,
  p2,
  pageWidthPx,
  pageHeightPx,
  initialLength,
  initialUnit,
  onConfirm,
  onClearScale,
  onCancel,
}) => {
  const t = TRANSLATIONS[language];
  const [lengthInput, setLengthInput] = useState<string>(
    initialLength && initialLength > 0 ? String(initialLength) : '1'
  );
  const [unit, setUnit] = useState<MeasurementUnit>(initialUnit);
  const [applyAll, setApplyAll] = useState<boolean>(applyToAllPages);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setLengthInput(initialLength && initialLength > 0 ? String(initialLength) : '1');
      setUnit(initialUnit);
      setApplyAll(applyToAllPages);
      setError(null);
    }
  }, [isOpen, initialLength, initialUnit, applyToAllPages]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  const spanPx = pixelDistance(p1, p2, pageWidthPx, pageHeightPx);
  const parsed = Number.parseFloat(lengthInput.replace(',', '.'));
  const isValid = Number.isFinite(parsed) && parsed > 0;
  const pxPerUnit = isValid ? spanPx / parsed : 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) {
      setError(t.invalidLengthError);
      return;
    }
    onConfirm(parsed, unit, applyAll);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-2 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cal-dialog-title"
      onClick={onCancel}
    >
      <div
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[#243040] bg-[#131A22] shadow-2xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#243040] px-5 py-3.5 sm:py-4">
          <div className="flex items-center gap-2.5">
            <Ruler className="h-5 w-5 text-[#FFB300]" aria-hidden="true" />
            <h2 id="cal-dialog-title" className="text-base font-semibold text-[#F1F5F9]">
              {t.calibrationTitle}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
            aria-label={t.cancel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 p-5 pb-safe">
          <p className="text-sm leading-relaxed text-[#94A3B8]">{t.calibrationSubtitle}</p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="cal-length-input"
                className="mb-1.5 block text-xs font-medium text-[#94A3B8]"
              >
                {t.realLengthLabel}
              </label>
              <input
                id="cal-length-input"
                type="number"
                inputMode="decimal"
                step="any"
                min="0.0001"
                autoFocus
                value={lengthInput}
                onChange={(e) => {
                  setLengthInput(e.target.value);
                  setError(null);
                }}
                className="font-mono-tabular min-h-[44px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] px-3 py-2.5 text-sm text-[#F1F5F9] outline-none transition-colors focus:border-[#FFB300]"
                dir="ltr"
              />
            </div>

            <div>
              <label
                htmlFor="cal-unit-select"
                className="mb-1.5 block text-xs font-medium text-[#94A3B8]"
              >
                {t.referenceUnitLabel}
              </label>
              <select
                id="cal-unit-select"
                value={unit}
                onChange={(e) => setUnit(e.target.value as MeasurementUnit)}
                className="min-h-[44px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] px-3 py-2.5 text-sm text-[#F1F5F9] outline-none transition-colors focus:border-[#FFB300]"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {t.units[u].name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {pageCount > 1 && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-[#243040] bg-[#0B0F14] px-3 py-2.5 text-xs font-medium text-[#F1F5F9]">
              <input
                type="checkbox"
                checked={applyAll}
                onChange={(e) => setApplyAll(e.target.checked)}
                className="h-4 w-4 accent-[#FFB300]"
              />
              <span>{t.applyToAllPdfPages}</span>
            </label>
          )}

          {error && <p role="alert" className="text-xs font-medium text-[#FB7185]">{error}</p>}

          <div className="flex items-center justify-between border-t border-[#243040] pt-3 text-xs">
            <span className="text-[#94A3B8]">{t.pixelSpanLabel}</span>
            <span className="font-mono-tabular text-[#F1F5F9]">{Math.round(spanPx)} px</span>
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className="text-[#94A3B8]">{t.resultingRatioLabel}</span>
            <span className="font-mono-tabular font-medium text-[#FFB300]" dir="ltr">
              {isValid ? `1 ${t.units[unit].short} = ${formatNumeric(pxPerUnit)} px` : '—'}
            </span>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2">
            {onClearScale ? (
              <button
                type="button"
                onClick={onClearScale}
                className="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-3 py-2 text-xs font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/20 whitespace-nowrap shrink-0 sm:min-h-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.cancelScale}</span>
              </button>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onCancel}
                className="min-h-[44px] rounded-lg border border-[#243040] bg-[#1B2430] px-4 py-2 text-sm font-medium text-[#F1F5F9] transition-colors hover:bg-[#243040] whitespace-nowrap shrink-0 sm:min-h-0"
              >
                {t.cancel}
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-[#FFB300] px-4 py-2 text-sm font-semibold text-[#0B0F14] transition-colors hover:bg-[#FFC107] whitespace-nowrap shrink-0 sm:min-h-0"
              >
                {t.applyCalibration}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

export const CalibrationModal = React.memo(CalibrationModalComponent);
