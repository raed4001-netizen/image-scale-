import {
  DuctGaugeGuidelineConfig,
  DuctGaugeGuidelineRule,
  SmacnaGaugeCode,
} from '../types/scalemeter';

export interface SmacnaGaugeSpec {
  gaugeLabel: SmacnaGaugeCode;
  gaugeNumber: 26 | 24 | 22 | 20 | 18 | 16;
  thicknessMm: number;
  thicknessIn: number;
  /** Coated galvanized steel weight (ASTM A653 G90, SMACNA standard) in kg/m². */
  kgPerSqM: number;
  /** Coated galvanized steel weight (ASTM A653 G90, SMACNA standard) in lb/ft². */
  lbPerSqFt: number;
  /** Standard SMACNA low/medium-pressure max side / diameter (mm) before stepping down gauge. */
  smacnaMaxDimMm: number;
  coatingStandard: string;
}

export const SMACNA_GAUGE_CODES: ReadonlyArray<SmacnaGaugeCode> = [
  '26 Ga',
  '24 Ga',
  '22 Ga',
  '20 Ga',
  '18 Ga',
  '16 Ga',
];

/**
 * Full SMACNA / ASTM A653 G90 Galvanized Sheet Metal weight & thickness table.
 * Exact SMACNA Table reference values (lb/ft² & kg/m² including zinc coating).
 */
export const SMACNA_GAUGE_CHART: Record<SmacnaGaugeCode, SmacnaGaugeSpec> = {
  '26 Ga': {
    gaugeLabel: '26 Ga',
    gaugeNumber: 26,
    thicknessMm: 0.55,
    thicknessIn: 0.0217,
    kgPerSqM: 4.42,
    lbPerSqFt: 0.906,
    smacnaMaxDimMm: 300,
    coatingStandard: 'ASTM A653 G90',
  },
  '24 Ga': {
    gaugeLabel: '24 Ga',
    gaugeNumber: 24,
    thicknessMm: 0.70,
    thicknessIn: 0.0276,
    kgPerSqM: 5.64,
    lbPerSqFt: 1.156,
    smacnaMaxDimMm: 750,
    coatingStandard: 'ASTM A653 G90',
  },
  '22 Ga': {
    gaugeLabel: '22 Ga',
    gaugeNumber: 22,
    thicknessMm: 0.85,
    thicknessIn: 0.0336,
    kgPerSqM: 6.86,
    lbPerSqFt: 1.406,
    smacnaMaxDimMm: 1350,
    coatingStandard: 'ASTM A653 G90',
  },
  '20 Ga': {
    gaugeLabel: '20 Ga',
    gaugeNumber: 20,
    thicknessMm: 1.00,
    thicknessIn: 0.0396,
    kgPerSqM: 8.09,
    lbPerSqFt: 1.656,
    smacnaMaxDimMm: 2100,
    coatingStandard: 'ASTM A653 G90',
  },
  '18 Ga': {
    gaugeLabel: '18 Ga',
    gaugeNumber: 18,
    thicknessMm: 1.31,
    thicknessIn: 0.0516,
    kgPerSqM: 10.53,
    lbPerSqFt: 2.156,
    smacnaMaxDimMm: 2400,
    coatingStandard: 'ASTM A653 G90',
  },
  '16 Ga': {
    gaugeLabel: '16 Ga',
    gaugeNumber: 16,
    thicknessMm: 1.61,
    thicknessIn: 0.0635,
    kgPerSqM: 12.97,
    lbPerSqFt: 2.656,
    smacnaMaxDimMm: 3000,
    coatingStandard: 'ASTM A653 G90',
  },
};

export const SMACNA_GAUGE_LIST: ReadonlyArray<SmacnaGaugeSpec> = SMACNA_GAUGE_CODES.map(
  (code) => SMACNA_GAUGE_CHART[code]
);

/** Default standard SMACNA schedule (preserved for backward-compatible default calculations). */
export const DEFAULT_SMACNA_GUIDELINE: DuctGaugeGuidelineConfig = {
  rules: [
    { id: 'smacna-300', maxDimMm: 300, gaugeLabel: '26 Ga' },
    { id: 'smacna-750', maxDimMm: 750, gaugeLabel: '24 Ga' },
    { id: 'smacna-1350', maxDimMm: 1350, gaugeLabel: '22 Ga' },
    { id: 'smacna-2100', maxDimMm: 2100, gaugeLabel: '20 Ga' },
  ],
  upperGaugeLabel: '18 Ga',
};

/** Shop / Project preset explicitly stepped from 0.50 m (500 mm) to 1.25 m (1250 mm). */
export const METRIC_05_TO_125_GUIDELINE: DuctGaugeGuidelineConfig = {
  rules: [
    { id: 'm-050', maxDimMm: 500, gaugeLabel: '26 Ga' },
    { id: 'm-075', maxDimMm: 750, gaugeLabel: '24 Ga' },
    { id: 'm-100', maxDimMm: 1000, gaugeLabel: '22 Ga' },
    { id: 'm-125', maxDimMm: 1250, gaugeLabel: '20 Ga' },
  ],
  upperGaugeLabel: '18 Ga',
};

/** Heavy-gauge preset for high-static ducts across 0.50 m to 1.25 m. */
export const HEAVY_05_TO_125_GUIDELINE: DuctGaugeGuidelineConfig = {
  rules: [
    { id: 'h-050', maxDimMm: 500, gaugeLabel: '24 Ga' },
    { id: 'h-075', maxDimMm: 750, gaugeLabel: '22 Ga' },
    { id: 'h-100', maxDimMm: 1000, gaugeLabel: '20 Ga' },
    { id: 'h-125', maxDimMm: 1250, gaugeLabel: '18 Ga' },
  ],
  upperGaugeLabel: '16 Ga',
};

export const QUICK_SIZE_BRACKETS_METERS: ReadonlyArray<number> = [
  0.5, 0.65, 0.75, 0.9, 1.0, 1.15, 1.25,
];

export const DEFAULT_SHEET_WIDTH_M = 1.22;
export const DEFAULT_SHEET_LENGTH_M = 2.44;

export function isValidSmacnaGaugeCode(val: string): val is SmacnaGaugeCode {
  return val in SMACNA_GAUGE_CHART;
}

export function getSmacnaGaugeSpec(gaugeLabel: string): SmacnaGaugeSpec | null {
  if (isValidSmacnaGaugeCode(gaugeLabel)) {
    return SMACNA_GAUGE_CHART[gaugeLabel];
  }
  return null;
}

export function normalizeGuidelineConfig(
  config?: DuctGaugeGuidelineConfig | null
): DuctGaugeGuidelineConfig {
  if (!config || !Array.isArray(config.rules) || config.rules.length === 0) {
    return {
      rules: DEFAULT_SMACNA_GUIDELINE.rules.map((r) => ({ ...r })),
      upperGaugeLabel: DEFAULT_SMACNA_GUIDELINE.upperGaugeLabel,
    };
  }

  const dedup = new Map<number, DuctGaugeGuidelineRule>();
  for (const r of config.rules) {
    if (!r || !Number.isFinite(r.maxDimMm)) continue;
    const clampedMm = Math.max(50, Math.min(5000, Math.round(r.maxDimMm)));
    const gauge = isValidSmacnaGaugeCode(r.gaugeLabel) ? r.gaugeLabel : '24 Ga';
    dedup.set(clampedMm, {
      id: r.id || `rule-${clampedMm}`,
      maxDimMm: clampedMm,
      gaugeLabel: gauge,
    });
  }

  const sortedRules = Array.from(dedup.values()).sort((a, b) => a.maxDimMm - b.maxDimMm);
  const upperGauge = isValidSmacnaGaugeCode(config.upperGaugeLabel)
    ? config.upperGaugeLabel
    : '18 Ga';

  return {
    rules:
      sortedRules.length > 0
        ? sortedRules
        : DEFAULT_SMACNA_GUIDELINE.rules.map((r) => ({ ...r })),
    upperGaugeLabel: upperGauge,
  };
}

/**
 * Resolves the recommended SMACNA gauge for a duct max dimension (mm) using either the user's
 * active guideline rules (e.g. 0.50 m – 1.25 m custom brackets) or the SMACNA default schedule.
 */
export function resolveGaugeFromGuideline(
  maxDimMm: number,
  guideline?: DuctGaugeGuidelineConfig | null
): string {
  if (!Number.isFinite(maxDimMm) || maxDimMm <= 0) return '—';
  const cfg = normalizeGuidelineConfig(guideline);
  for (const rule of cfg.rules) {
    if (maxDimMm <= rule.maxDimMm) {
      return rule.gaugeLabel;
    }
  }
  return cfg.upperGaugeLabel;
}

/** Computes sheet metal weight (kg) from surface area (m²) and SMACNA gauge label. */
export function computeGiWeightKg(areaSqM: number, gaugeLabel: string): number {
  if (!Number.isFinite(areaSqM) || areaSqM <= 0) return 0;
  const spec = getSmacnaGaugeSpec(gaugeLabel);
  if (!spec) return 0;
  return areaSqM * spec.kgPerSqM;
}

export function computeSheetAreaSqM(
  sheetWidthM = DEFAULT_SHEET_WIDTH_M,
  sheetLengthM = DEFAULT_SHEET_LENGTH_M
): number {
  const w = Number.isFinite(sheetWidthM) && sheetWidthM >= 0.3 && sheetWidthM <= 3.0
    ? sheetWidthM
    : DEFAULT_SHEET_WIDTH_M;
  const l = Number.isFinite(sheetLengthM) && sheetLengthM >= 0.5 && sheetLengthM <= 6.0
    ? sheetLengthM
    : DEFAULT_SHEET_LENGTH_M;
  return w * l;
}

export function upsertGuidelineRule(
  config: DuctGaugeGuidelineConfig | null | undefined,
  maxDimMeters: number,
  gaugeLabel: SmacnaGaugeCode
): DuctGaugeGuidelineConfig {
  const base = normalizeGuidelineConfig(config);
  const mm = Math.max(50, Math.min(5000, Math.round(maxDimMeters * 1000)));
  const existingIdx = base.rules.findIndex((r) => r.maxDimMm === mm);
  const nextRules = base.rules.map((r) => ({ ...r }));
  if (existingIdx >= 0) {
    nextRules[existingIdx] = { ...nextRules[existingIdx], gaugeLabel };
  } else {
    nextRules.push({ id: `rule-${mm}`, maxDimMm: mm, gaugeLabel });
  }
  return normalizeGuidelineConfig({
    rules: nextRules,
    upperGaugeLabel: base.upperGaugeLabel,
  });
}

export function removeGuidelineRule(
  config: DuctGaugeGuidelineConfig | null | undefined,
  ruleId: string
): DuctGaugeGuidelineConfig {
  const base = normalizeGuidelineConfig(config);
  if (base.rules.length <= 1) return base;
  return normalizeGuidelineConfig({
    rules: base.rules.filter((r) => r.id !== ruleId),
    upperGaugeLabel: base.upperGaugeLabel,
  });
}

export function formatDimMmInMeters(mm: number): string {
  const meters = mm / 1000;
  return Number.isInteger(meters * 100) ? meters.toFixed(2) : meters.toFixed(3).replace(/0$/, '');
}

export interface GuidelineRangeBracket {
  id: string;
  minDimMm: number;
  maxDimMm: number | null;
  rangeMetersLabel: string;
  rangeMmLabel: string;
  gaugeLabel: SmacnaGaugeCode;
  spec: SmacnaGaugeSpec;
  isUpper: boolean;
}

/**
 * Returns contiguous non-overlapping size brackets in meters and millimeters
 * (e.g. "0.00 – 0.50 m", "0.51 – 0.75 m", ..., "> 1.25 m") along with resolved SMACNA specs.
 */
export function computeGuidelineRangeBrackets(
  config?: DuctGaugeGuidelineConfig | null
): GuidelineRangeBracket[] {
  const cfg = normalizeGuidelineConfig(config);
  const brackets: GuidelineRangeBracket[] = [];
  let prevMaxMm = 0;

  for (const rule of cfg.rules) {
    const startMm = prevMaxMm === 0 ? 0 : prevMaxMm + 1;
    const displayMinMm = prevMaxMm === 0 ? 0 : startMm % 10 === 0 ? startMm : prevMaxMm + 10;
    const minStr = formatDimMmInMeters(displayMinMm);
    const maxStr = formatDimMmInMeters(rule.maxDimMm);
    const rangeMetersLabel =
      prevMaxMm === 0 ? `0.00 – ${maxStr} m` : `${minStr} – ${maxStr} m`;
    const rangeMmLabel = `${startMm} – ${rule.maxDimMm} mm`;
    brackets.push({
      id: rule.id,
      minDimMm: startMm,
      maxDimMm: rule.maxDimMm,
      rangeMetersLabel,
      rangeMmLabel,
      gaugeLabel: rule.gaugeLabel,
      spec: SMACNA_GAUGE_CHART[rule.gaugeLabel],
      isUpper: false,
    });
    prevMaxMm = rule.maxDimMm;
  }

  const lastMaxMm = cfg.rules[cfg.rules.length - 1]?.maxDimMm ?? 1250;
  brackets.push({
    id: 'upper-bracket',
    minDimMm: lastMaxMm + 1,
    maxDimMm: null,
    rangeMetersLabel: `> ${formatDimMmInMeters(lastMaxMm)} m`,
    rangeMmLabel: `> ${lastMaxMm} mm`,
    gaugeLabel: cfg.upperGaugeLabel,
    spec: SMACNA_GAUGE_CHART[cfg.upperGaugeLabel],
    isUpper: true,
  });

  return brackets;
}

