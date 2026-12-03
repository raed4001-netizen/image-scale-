import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGiWeightKg,
  computeGuidelineRangeBrackets,
  computeSheetAreaSqM,
  DEFAULT_SMACNA_GUIDELINE,
  getSmacnaGaugeSpec,
  HEAVY_05_TO_125_GUIDELINE,
  METRIC_05_TO_125_GUIDELINE,
  removeGuidelineRule,
  resolveGaugeFromGuideline,
  SMACNA_GAUGE_CHART,
  SMACNA_GAUGE_LIST,
  upsertGuidelineRule,
} from './smacnaGaugeGuideline';

test('SMACNA gauge chart includes 26 Ga through 16 Ga with exact G90 kg/m2 & lb/ft2 weights', () => {
  assert.equal(SMACNA_GAUGE_LIST.length, 6);
  assert.equal(SMACNA_GAUGE_CHART['26 Ga'].thicknessMm, 0.55);
  assert.equal(SMACNA_GAUGE_CHART['26 Ga'].kgPerSqM, 4.42);
  assert.equal(SMACNA_GAUGE_CHART['26 Ga'].lbPerSqFt, 0.906);

  assert.equal(SMACNA_GAUGE_CHART['22 Ga'].kgPerSqM, 6.86);
  assert.equal(SMACNA_GAUGE_CHART['20 Ga'].kgPerSqM, 8.09);
  assert.equal(SMACNA_GAUGE_CHART['18 Ga'].kgPerSqM, 10.53);
  assert.equal(SMACNA_GAUGE_CHART['16 Ga'].thicknessMm, 1.61);
  assert.equal(SMACNA_GAUGE_CHART['16 Ga'].kgPerSqM, 12.97);
  assert.equal(SMACNA_GAUGE_CHART['16 Ga'].lbPerSqFt, 2.656);
  assert.ok(getSmacnaGaugeSpec('16 Ga'));
  assert.equal(getSmacnaGaugeSpec('FLEX'), null);
});

test('resolveGaugeFromGuideline matches SMACNA defaults and 0.50m–1.25m presets', () => {
  assert.equal(resolveGaugeFromGuideline(250, DEFAULT_SMACNA_GUIDELINE), '26 Ga');
  assert.equal(resolveGaugeFromGuideline(600, DEFAULT_SMACNA_GUIDELINE), '24 Ga');
  assert.equal(resolveGaugeFromGuideline(1000, DEFAULT_SMACNA_GUIDELINE), '22 Ga');
  assert.equal(resolveGaugeFromGuideline(1600, DEFAULT_SMACNA_GUIDELINE), '20 Ga');
  assert.equal(resolveGaugeFromGuideline(2300, DEFAULT_SMACNA_GUIDELINE), '18 Ga');

  // 0.50 m – 1.25 m Metric Preset
  assert.equal(resolveGaugeFromGuideline(500, METRIC_05_TO_125_GUIDELINE), '26 Ga');
  assert.equal(resolveGaugeFromGuideline(750, METRIC_05_TO_125_GUIDELINE), '24 Ga');
  assert.equal(resolveGaugeFromGuideline(1000, METRIC_05_TO_125_GUIDELINE), '22 Ga');
  assert.equal(resolveGaugeFromGuideline(1250, METRIC_05_TO_125_GUIDELINE), '20 Ga');
  assert.equal(resolveGaugeFromGuideline(1400, METRIC_05_TO_125_GUIDELINE), '18 Ga');

  // Heavy 0.50 m – 1.25 m Preset
  assert.equal(resolveGaugeFromGuideline(1250, HEAVY_05_TO_125_GUIDELINE), '18 Ga');
  assert.equal(resolveGaugeFromGuideline(1500, HEAVY_05_TO_125_GUIDELINE), '16 Ga');
});

test('upsertGuidelineRule and removeGuidelineRule manage custom meter thresholds and sort cleanly', () => {
  const withCustom = upsertGuidelineRule(METRIC_05_TO_125_GUIDELINE, 0.85, '20 Ga');
  assert.equal(resolveGaugeFromGuideline(850, withCustom), '20 Ga');
  assert.equal(resolveGaugeFromGuideline(950, withCustom), '22 Ga');

  // Updating existing 0.50m bracket overwrites in place
  const updated500 = upsertGuidelineRule(withCustom, 0.5, '24 Ga');
  assert.equal(resolveGaugeFromGuideline(450, updated500), '24 Ga');

  const removed = removeGuidelineRule(updated500, 'rule-850');
  assert.equal(resolveGaugeFromGuideline(850, removed), '22 Ga');
});

test('computeGiWeightKg & computeSheetAreaSqM calculate accurate sheet metal weights and areas', () => {
  const area = 10; // m²
  assert.ok(Math.abs(computeGiWeightKg(area, '24 Ga') - 56.4) < 1e-6);
  assert.ok(Math.abs(computeGiWeightKg(area, '16 Ga') - 129.7) < 1e-6);
  assert.equal(computeGiWeightKg(area, 'FLEX'), 0);

  assert.ok(Math.abs(computeSheetAreaSqM(1.22, 2.44) - 2.9768) < 1e-6);
  assert.ok(Math.abs(computeSheetAreaSqM(1.0, 2.0) - 2.0) < 1e-6);
});

test('computeGuidelineRangeBrackets produces continuous meter intervals plus upper bracket', () => {
  const brackets = computeGuidelineRangeBrackets(METRIC_05_TO_125_GUIDELINE);
  assert.equal(brackets.length, 5);
  assert.equal(brackets[0].rangeMetersLabel, '0.00 – 0.50 m');
  assert.equal(brackets[0].gaugeLabel, '26 Ga');
  assert.equal(brackets[1].rangeMetersLabel, '0.51 – 0.75 m');
  assert.equal(brackets[2].rangeMetersLabel, '0.76 – 1.00 m');
  assert.equal(brackets[3].rangeMetersLabel, '1.01 – 1.25 m');
  assert.equal(brackets[4].isUpper, true);
  assert.equal(brackets[4].rangeMetersLabel, '> 1.25 m');
  assert.equal(brackets[4].gaugeLabel, '18 Ga');
});

