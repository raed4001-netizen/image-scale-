import React from 'react';
import { AppLanguage, MeasurementUnit } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';

interface DynamicScaleBarProps {
  pxPerDisplayUnit: number | null;
  zoom: number;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
}

const NICE_STEPS = [
  0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 2000, 5000,
];

/**
 * Dynamic engineering scale bar that adapts its physical step and screen width
 * smoothly in real time as the user zooms in/out on huge blueprints.
 */
export const DynamicScaleBar: React.FC<DynamicScaleBarProps> = ({
  pxPerDisplayUnit,
  zoom,
  displayUnit,
  language,
}) => {
  if (!pxPerDisplayUnit || pxPerDisplayUnit <= 0 || zoom <= 0) return null;

  const t = TRANSLATIONS[language];
  const screenPxPerUnit = pxPerDisplayUnit * zoom;
  const targetWidthPx = 96;
  const rawUnits = targetWidthPx / screenPxPerUnit;

  let chosenStep = NICE_STEPS[NICE_STEPS.length - 1];
  for (const step of NICE_STEPS) {
    if (step >= rawUnits * 0.72) {
      chosenStep = step;
      break;
    }
  }

  const barWidthPx = Math.round(chosenStep * screenPxPerUnit);
  if (!Number.isFinite(barWidthPx) || barWidthPx < 36 || barWidthPx > 220) {
    return null;
  }

  const stepLabel = Number.isInteger(chosenStep)
    ? String(chosenStep)
    : String(chosenStep);

  return (
    <div
      className="pointer-events-none flex flex-col items-start gap-1 rounded-lg border border-[#243040] bg-[#131A22]/90 px-2.5 py-1.5 backdrop-blur-sm"
      dir="ltr"
      aria-hidden="true"
    >
      <div className="font-mono-tabular flex w-full min-w-[76px] items-center justify-between gap-3 text-[10px] font-semibold text-[#F1F5F9]">
        <span>0</span>
        <span className="text-[#00E5FF]">
          {stepLabel} {t.units[displayUnit].short}
        </span>
      </div>
      <div
        className="flex h-2 overflow-hidden rounded-[2px] border border-[#00E5FF]/80"
        style={{ width: barWidthPx }}
      >
        <div className="h-full flex-1 bg-[#00E5FF]" />
        <div className="h-full flex-1 bg-[#1E293B]" />
        <div className="h-full flex-1 bg-[#00E5FF]" />
        <div className="h-full flex-1 bg-[#1E293B]" />
      </div>
    </div>
  );
};
