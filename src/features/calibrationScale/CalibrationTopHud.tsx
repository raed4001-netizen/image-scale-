import React from 'react';
import { Check, Copy, Ruler, X } from 'lucide-react';
import {
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  RenderedPage,
} from '../../types/scalemeter';
import { formatNumeric } from '../../utils/geometry';
import { TranslationDict } from '../../i18n/translations';
import { PDF_SCALE_RATIOS } from './calibrationHelpers';

export interface CalibrationTopHudProps {
  currentCalibration: PageCalibration | undefined;
  pxPerDisplayUnit: number | null;
  displayUnit: MeasurementUnit;
  renderedPage: RenderedPage | null;
  pageCount: number;
  applyScaleToAllPages: boolean;
  onOpenEditModal: (p1: NormalizedPoint, p2: NormalizedPoint) => void;
  onApplyCadAutoScale: () => void;
  onApplyPdfRatio: (ratio: number) => void;
  onStartScaleTool: () => void;
  onCopyScaleToAllPages: () => void;
  onClearCalibration: (clearAllPages: boolean) => void;
  t: TranslationDict;
}

export const CalibrationTopHud: React.FC<CalibrationTopHudProps> = ({
  currentCalibration,
  pxPerDisplayUnit,
  displayUnit,
  renderedPage,
  pageCount,
  applyScaleToAllPages,
  onOpenEditModal,
  onApplyCadAutoScale,
  onApplyPdfRatio,
  onStartScaleTool,
  onCopyScaleToAllPages,
  onClearCalibration,
  t,
}) => {
  return (
    <>
      {/* Mobile Compact Scale Status Pill */}
      <div className="flex min-w-0 flex-1 items-center justify-center overflow-hidden sm:hidden">
        {currentCalibration && pxPerDisplayUnit ? (
          <button
            type="button"
            onClick={() => onOpenEditModal(currentCalibration.p1, currentCalibration.p2)}
            className={`flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border px-2 text-[10.5px] font-semibold ${
              currentCalibration.cadAutoApplied
                ? 'border-[#34D399]/60 bg-[#34D399]/15 text-[#34D399]'
                : 'border-[#FFB300]/50 bg-[#FFB300]/10 text-[#FFB300]'
            }`}
          >
            <Ruler className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="font-mono-tabular truncate" dir="ltr">
              1{t.units[displayUnit].short}={formatNumeric(pxPerDisplayUnit)}px
            </span>
          </button>
        ) : renderedPage?.cadAutoScale ? (
          <button
            type="button"
            onClick={onApplyCadAutoScale}
            className="flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2 text-[10.5px] font-semibold text-[#34D399]"
          >
            <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{renderedPage.cadAutoScale.label}</span>
          </button>
        ) : renderedPage?.detectedPdfScale ? (
          <button
            type="button"
            onClick={() => onApplyPdfRatio(renderedPage.detectedPdfScale!.ratio)}
            className="flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2 text-[10.5px] font-semibold text-[#34D399]"
          >
            <Check className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{renderedPage.detectedPdfScale.label}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartScaleTool}
            className="flex min-h-[42px] max-w-full items-center justify-center gap-1 overflow-hidden rounded-lg border border-[#FFB300]/50 bg-[#FFB300]/10 px-2 text-[10.5px] font-medium text-[#FFB300]"
          >
            <Ruler className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span className="truncate">{t.toolScale}</span>
          </button>
        )}
      </div>

      {/* Desktop Zone 2: Effortless 3-in-1 Scale Control Hub */}
      <div className="hidden flex-wrap items-center gap-1.5 sm:flex">
        {currentCalibration && pxPerDisplayUnit ? (
          <div
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
              currentCalibration.cadAutoApplied
                ? 'border-[#34D399]/55 bg-[#34D399]/10'
                : 'border-[#FFB300]/50 bg-[#FFB300]/10'
            }`}
          >
            <Ruler
              className={`h-3.5 w-3.5 shrink-0 ${
                currentCalibration.cadAutoApplied ? 'text-[#34D399]' : 'text-[#FFB300]'
              }`}
              aria-hidden="true"
            />
            {currentCalibration.cadAutoApplied && (
              <span
                data-testid="cad-autoscale-active-badge"
                className="rounded bg-[#34D399]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#34D399] whitespace-nowrap"
              >
                {t.cadAutoScaleBadge}
              </span>
            )}
            <span
              className={`font-mono-tabular font-semibold ${
                currentCalibration.cadAutoApplied ? 'text-[#34D399]' : 'text-[#FFB300]'
              }`}
              dir="ltr"
            >
              {t.scaleReadout(t.units[displayUnit].short, formatNumeric(pxPerDisplayUnit))}
            </span>
            <button
              type="button"
              data-testid="change-scale-btn"
              onClick={() => onOpenEditModal(currentCalibration.p1, currentCalibration.p2)}
              className="ms-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#F1F5F9] underline decoration-[#FFB300]/60 underline-offset-2 hover:text-[#FFB300] whitespace-nowrap"
            >
              {currentCalibration.cadAutoApplied ? t.cadChangeScaleBtn : t.editCalibration}
            </button>
            {pageCount > 1 && (
              <button
                type="button"
                onClick={onCopyScaleToAllPages}
                title={t.copyScaleToAll}
                aria-label={t.copyScaleToAll}
                className="rounded p-1 text-[#F1F5F9] transition-colors hover:bg-[#FFB300]/20 hover:text-[#FFB300]"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onClearCalibration(applyScaleToAllPages)}
              title={t.cancelScale}
              className="flex items-center gap-1 rounded border border-[#FB7185]/40 bg-[#FB7185]/15 px-1.5 py-0.5 text-[11px] font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/25 whitespace-nowrap"
            >
              <X className="h-3 w-3" aria-hidden="true" />
              <span>{t.cancelScale}</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {renderedPage?.cadAutoScale && (
              <button
                type="button"
                data-testid="cad-autoscale-btn"
                onClick={onApplyCadAutoScale}
                className="flex items-center gap-1.5 rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2.5 py-1.5 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.cadScaleDetected(renderedPage.cadAutoScale.label)}</span>
                <span className="rounded bg-[#34D399] px-1.5 py-0.5 text-[10px] font-bold text-[#0B0F14]">
                  {t.applyAutoScaleBtn}
                </span>
              </button>
            )}

            {renderedPage?.detectedPdfScale && (
              <button
                type="button"
                onClick={() => onApplyPdfRatio(renderedPage.detectedPdfScale!.ratio)}
                className="flex items-center gap-1.5 rounded-lg border border-[#34D399]/60 bg-[#34D399]/15 px-2.5 py-1.5 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.autoScaleDetected(renderedPage.detectedPdfScale.label)}</span>
                <span className="rounded bg-[#34D399] px-1.5 py-0.5 text-[10px] font-bold text-[#0B0F14]">
                  {t.applyAutoScaleBtn}
                </span>
              </button>
            )}

            {renderedPage?.pdfPointsWidth && (
              <select
                value=""
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  if (val > 0) onApplyPdfRatio(val);
                }}
                aria-label={t.pdfRatioPlaceholder}
                className="font-mono-tabular rounded-lg border border-[#243040] bg-[#0B0F14] px-2 py-1.5 text-xs font-medium text-[#CBD5E1] outline-none hover:border-[#FFB300]/60 focus:border-[#FFB300]"
              >
                <option value="" disabled>
                  {t.pdfRatioPlaceholder}
                </option>
                {PDF_SCALE_RATIOS.map((r) => (
                  <option key={r} value={r}>
                    1:{r}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={onStartScaleTool}
              className="flex items-center gap-1.5 rounded-lg border border-[#FFB300]/50 bg-[#FFB300]/10 px-2.5 py-1.5 text-xs font-medium text-[#FFB300] transition-colors hover:bg-[#FFB300]/20 whitespace-nowrap"
            >
              <Ruler className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.uncalibratedBanner}</span>
            </button>
          </div>
        )}
      </div>
    </>
  );
};
