import type { MeasurementLabelSize } from '../types/scalemeter';

export const DEFAULT_MEASUREMENT_LABEL_SIZE: MeasurementLabelSize = 'NORMAL';

export const MEASUREMENT_LABEL_SIZE_ORDER: readonly MeasurementLabelSize[] = [
  'COMPACT',
  'NORMAL',
  'LARGE',
] as const;

export function getMeasurementLabelSizeScale(
  pref: MeasurementLabelSize = DEFAULT_MEASUREMENT_LABEL_SIZE
): number {
  if (pref === 'COMPACT') return 0.72;
  if (pref === 'LARGE') return 1.04;
  return 0.86;
}

export function getNextMeasurementLabelSize(
  current: MeasurementLabelSize = DEFAULT_MEASUREMENT_LABEL_SIZE
): MeasurementLabelSize {
  if (current === 'NORMAL') return 'COMPACT';
  if (current === 'COMPACT') return 'LARGE';
  return 'NORMAL';
}

/**
 * Estimates visual width in character units so narrow punctuation, digits, and Arabic stems
 * do not force oversized empty black padding boxes over blueprints.
 */
export function estimateCalloutVisualCharWidth(line: string): number {
  let units = 0;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === ' ' || ch === '.' || ch === '·' || ch === ':' || ch === ',' || ch === '°') {
      units += 0.48;
    } else if (
      ch === '1' ||
      ch === 'i' ||
      ch === 'l' ||
      ch === 'I' ||
      ch === '!' ||
      ch === '|' ||
      ch === 'ا' ||
      ch === 'أ' ||
      ch === 'إ' ||
      ch === 'آ' ||
      ch === 'ل' ||
      ch === 'ر' ||
      ch === 'ز' ||
      ch === 'د' ||
      ch === 'ذ' ||
      ch === 'و'
    ) {
      units += 0.68;
    } else if (/[\u0600-\u06FF]/.test(ch)) {
      units += 0.86;
    } else if (/[A-ZMW@#%&]/.test(ch)) {
      units += 1.04;
    } else {
      units += 0.9;
    }
  }
  return Math.max(2.6, units);
}

export function truncateCalloutLine(line: string, maxChars: number): string {
  const clean = line.trim();
  if (clean.length <= maxChars || maxChars < 4) return clean;
  return `${clean.slice(0, maxChars - 1).trimEnd()}…`;
}

export interface CalloutDisplayOptions {
  labelSize?: MeasurementLabelSize;
  selected?: boolean;
  scaleMul?: number;
  spanScreenPx?: number;
  maxChars?: number;
  maxLines?: number;
  compactMode?: boolean;
}

export interface ComputedCalloutLayout {
  lines: string[];
  fontSize: number;
  padX: number;
  padY: number;
  lineH: number;
  boxW: number;
  boxH: number;
  rx: number;
  fillOpacity: number;
  effectiveScale: number;
}

/**
 * Computes compact, legible SVG callout box geometry calibrated to the user's label-size
 * preference, zoom scale (`inv`), selection emphasis, and short-segment adaptive shrink.
 */
export function computeCalloutLayout(
  inv: number,
  rawLines: string[],
  options: CalloutDisplayOptions = {}
): ComputedCalloutLayout {
  const pref = options.labelSize ?? DEFAULT_MEASUREMENT_LABEL_SIZE;
  const selected = Boolean(options.selected);
  const scaleMul = options.scaleMul ?? 1;
  const basePrefScale = getMeasurementLabelSizeScale(pref);

  // Shrink slightly on unselected short on-screen spans so tiny features stay visible
  let spanShrink = 1;
  if (!selected && options.spanScreenPx !== undefined && Number.isFinite(options.spanScreenPx)) {
    if (options.spanScreenPx < 42) {
      spanShrink = 0.78;
    } else if (options.spanScreenPx < 84) {
      spanShrink = 0.88;
    }
  }

  // Slight emphasis bump when hovered/selected while keeping compact footprint
  const selBoost = selected ? 1.05 : 1;
  const effectiveScale = Math.max(0.58, Math.min(1.22, basePrefScale * scaleMul * spanShrink * selBoost));

  const maxLines =
    options.maxLines ??
    (pref === 'COMPACT' && !selected ? 1 : options.compactMode && !selected ? 1 : 3);
  const maxChars =
    options.maxChars ??
    (pref === 'COMPACT' && !selected ? 20 : selected ? 34 : 26);

  const nonEmpty = rawLines.map((l) => l.trim()).filter(Boolean);
  const sliced = (nonEmpty.length > 0 ? nonEmpty : ['—'])
    .slice(0, Math.max(1, maxLines))
    .map((l) => truncateCalloutLine(l, maxChars));

  const k = inv * effectiveScale;
  const fontSize = 11.4 * k;
  const padX = 6.5 * k;
  const padY = 3.2 * k;
  const lineH = 13.6 * k;

  const maxVisualUnits = Math.max(...sliced.map((l) => estimateCalloutVisualCharWidth(l)), 2.8);
  const boxW = maxVisualUnits * 7.1 * k + padX * 2;
  const boxH = sliced.length * lineH + padY * 2;
  const rx = 4.5 * k;
  const fillOpacity = selected ? 0.88 : pref === 'COMPACT' ? 0.78 : 0.82;

  return {
    lines: sliced,
    fontSize,
    padX,
    padY,
    lineH,
    boxW,
    boxH,
    rx,
    fillOpacity,
    effectiveScale,
  };
}
