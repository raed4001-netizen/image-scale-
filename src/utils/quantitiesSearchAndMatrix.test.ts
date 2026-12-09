import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MeasurementItem, PageCalibration } from '../types/scalemeter';
import {
  computeQuantitiesRowsAndTotals,
  filterQuantitiesRows,
} from './quantitiesDuctSummary';
import { groupQuantitiesRows } from './quantitiesGrouping';
import { sortQuantitiesRows } from './quantitiesFocusAndSort';
import {
  buildQuantitiesSizeGaugeMatrix,
  normalizeQuantitiesSearchText,
} from './quantitiesSearchAndMatrix';

const CAL_P0: PageCalibration = {
  id: 'cal-0',
  projectId: 'p-test',
  pageIndex: 0,
  p1: { x: 0, y: 0 },
  p2: { x: 0.1, y: 0 },
  realLength: 10,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

const CAL_P1: PageCalibration = {
  ...CAL_P0,
  id: 'cal-1',
  pageIndex: 1,
};

const SAMPLE_ITEMS: MeasurementItem[] = [
  {
    id: 'run-su-big',
    projectId: 'p-test',
    pageIndex: 1,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.22, y: 0.2 }, // 12m
    ],
    label: 'AHU-01 Main Trunk',
    color: '#38BDF8',
    createdAt: 1,
    ductMeta: {
      mainLineName: 'AHU-01 Main Trunk',
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 800,
      heightMm: 400,
      exportStatus: 'EXPORTED',
      events: [{ vertexIndex: 1, fittingType: 'ELBOW_90', angleDeg: 90 }],
    },
  },
  {
    id: 'run-su-small',
    projectId: 'p-test',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.3 },
      { x: 0.14, y: 0.3 }, // 4m
    ],
    label: 'AHU-01 Branch',
    color: '#38BDF8',
    createdAt: 2,
    ductMeta: {
      mainLineName: 'AHU-01 Branch',
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 800,
      heightMm: 400,
      exportStatus: 'PENDING',
      events: [],
    },
  },
  {
    id: 'run-ra-round',
    projectId: 'p-test',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.5 },
      { x: 0.18, y: 0.5 }, // 8m
    ],
    label: 'RA-02 Spiral',
    color: '#34D399',
    createdAt: 3,
    ductMeta: {
      mainLineName: 'RA-02 Spiral',
      system: 'RETURN',
      shape: 'ROUND',
      diameterMm: 350,
      exportStatus: 'PENDING',
      events: [],
    },
  },
  {
    id: 'gen-ex-spec',
    projectId: 'p-test',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.7 },
      { x: 0.16, y: 0.7 }, // 6m
    ],
    label: 'EAD 300x200 mm · BOD +3100',
    color: '#FB7185',
    createdAt: 4,
  },
  {
    id: 'plain-span',
    projectId: 'p-test',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.85 },
      { x: 0.13, y: 0.85 }, // 3m
    ],
    label: 'Corridor Check',
    color: '#94A3B8',
    createdAt: 5,
  },
];

describe('quantitiesSearchAndMatrix', () => {
  it('normalizes Arabic-Indic numerals, Arabic letter forms, and duct separators', () => {
    assert.equal(normalizeQuantitiesSearchText('٨٠٠ * ٤٠٠'), '800x400');
    assert.equal(normalizeQuantitiesSearchText('تَغْذِيَة أَكْوَاع'), 'تغذيه اكواع');
    assert.equal(normalizeQuantitiesSearchText('Φ450 × 1200'), 'ø450x1200');
  });

  it('filters rows with Arabic dimensions, bilingual keywords, numeric thresholds, page tokens, and system filter', () => {
    const summary = computeQuantitiesRowsAndTotals(
      SAMPLE_ITEMS,
      { 0: CAL_P0, 1: CAL_P1 },
      1000,
      1000,
      'm',
      'ar',
      'Note',
      'mm'
    );

    // Arabic digits + asterisk dimension search finds 800x400 ducts
    const byArDim = filterQuantitiesRows(summary.rows, '٨٠٠*٤٠٠', 'ALL', 'ALL', 'ALL', 'm');
    assert.deepEqual(
      byArDim.map((r) => r.item.id),
      ['run-su-big', 'run-su-small']
    );

    // Bilingual keyword + numeric threshold (>5m)
    const byArSysLen = filterQuantitiesRows(summary.rows, 'سبلاي >5m', 'ALL', 'ALL', 'ALL', 'm');
    assert.deepEqual(
      byArSysLen.map((r) => r.item.id),
      ['run-su-big']
    );

    // Fitting Arabic alias + dimension comparison >700mm
    const byElbow = filterQuantitiesRows(summary.rows, 'كوع >700', 'ALL', 'ALL', 'ALL', 'm');
    assert.deepEqual(
      byElbow.map((r) => r.item.id),
      ['run-su-big']
    );

    // Page filter token (p2 => pageIndex 1)
    const byPage = filterQuantitiesRows(summary.rows, 'p2', 'ALL', 'ALL', 'ALL', 'm');
    assert.deepEqual(
      byPage.map((r) => r.item.id),
      ['run-su-big']
    );

    // System filter includes general HVAC EAD item under EXHAUST and excludes plain Corridor Check
    const byExSys = filterQuantitiesRows(summary.rows, '', 'ALL', 'ALL', 'EXHAUST', 'm');
    assert.deepEqual(
      byExSys.map((r) => r.item.id),
      ['gen-ex-spec']
    );

    // DUCT filter includes labeled general HVAC duct specs, excludes plain distance
    const onlyDucts = filterQuantitiesRows(summary.rows, '', 'DUCT', 'ALL', 'ALL', 'm');
    assert.equal(onlyDucts.some((r) => r.item.id === 'gen-ex-spec'), true);
    assert.equal(onlyDucts.some((r) => r.item.id === 'plain-span'), false);
  });

  it('supports SHAPE, GAUGE, and PAGE grouping plus SIZE_DESC and PAGE_ASC sorting', () => {
    const summary = computeQuantitiesRowsAndTotals(
      SAMPLE_ITEMS,
      { 0: CAL_P0, 1: CAL_P1 },
      1000,
      1000,
      'm',
      'en',
      'Note',
      'mm'
    );

    const byShape = groupQuantitiesRows(summary.rows, 'SHAPE', 'en');
    assert.equal(byShape[0].key, 'shape-rectangular');
    assert.equal(byShape[0].rows.length, 3); // 2 rect ductMeta + 1 general rect EAD
    assert.equal(byShape[1].key, 'shape-round');
    assert.equal(byShape[1].rows.length, 1);

    const byGauge = groupQuantitiesRows(summary.rows, 'GAUGE', 'en');
    assert.ok(byGauge.some((g) => g.key.startsWith('gauge-22') || g.key.startsWith('gauge-24')));
    assert.ok(byGauge.some((g) => g.key === 'gauge-other'));

    const byPage = groupQuantitiesRows(summary.rows, 'PAGE', 'en');
    assert.deepEqual(
      byPage.map((g) => g.key),
      ['page-1', 'page-2']
    );

    const sizeSorted = sortQuantitiesRows(summary.rows, 'SIZE_DESC', 'en');
    assert.equal(sizeSorted[0].item.id, 'run-su-big'); // 800mm, longest first
    assert.equal(sizeSorted[sizeSorted.length - 1].item.id, 'plain-span'); // no size

    const pageSorted = sortQuantitiesRows(summary.rows, 'PAGE_ASC', 'en');
    assert.equal(pageSorted[pageSorted.length - 1].item.id, 'run-su-big'); // page 2 at end
  });

  it('consolidates identical sizes and computes gauge/system totals in buildQuantitiesSizeGaugeMatrix', () => {
    const summary = computeQuantitiesRowsAndTotals(
      SAMPLE_ITEMS,
      { 0: CAL_P0, 1: CAL_P1 },
      1000,
      1000,
      'm',
      'en',
      'Note',
      'mm'
    );

    const matrix = buildQuantitiesSizeGaugeMatrix(summary.rows, 'en', 'mm');
    // Both SUPPLY 800x400 runs (12m + 4m = 16m) must consolidate into one matrix row
    const rect800 = matrix.sizeRows.find(
      (r) => r.system === 'SUPPLY' && r.sizeText === '800×400'
    );
    assert.ok(rect800);
    assert.equal(rect800.runCount, 2);
    assert.ok(Math.abs(rect800.totalLengthMeters - 16) < 0.05);
    assert.ok(rect800.totalGiAreaSqM > 30);
    assert.ok(matrix.gaugeTotals.length >= 2);
    assert.ok(matrix.systemTotals.some((s) => s.system === 'SUPPLY'));
    assert.ok(matrix.systemTotals.some((s) => s.system === 'RETURN'));
    assert.ok(matrix.systemTotals.some((s) => s.system === 'EXHAUST'));
  });
});
