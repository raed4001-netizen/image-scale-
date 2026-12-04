import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyFittingNavCategory,
  countFittingsByNavCategory,
  extractDrawnRunFittingNavItems,
  filterFittingOrderRows,
  stepCycleIndex,
} from './ductFittingsNavEngine';
import type { MergedFittingOrderRow } from './hvacProcurementOrder';
import type { MeasurementItem } from '../types/scalemeter';

const SAMPLE_ROWS: MergedFittingOrderRow[] = [
  {
    key: 'SUPPLY:ELBOW_90',
    kind: 'ELBOW_90',
    label: '90° Elbow',
    system: 'SUPPLY',
    autoCount: 6,
    drawnCount: 2,
    finalCount: 8,
    isOverridden: false,
    sizeBreakdown: '600×300 (5), 400×250 (3)',
  },
  {
    key: 'SUPPLY:ELBOW_ARC',
    kind: 'ELBOW_ARC',
    label: 'Radius Elbow',
    system: 'SUPPLY',
    autoCount: 0,
    drawnCount: 3,
    finalCount: 3,
    isOverridden: false,
    sizeBreakdown: '500×300 (3)',
  },
  {
    key: 'SUPPLY:REDUCER',
    kind: 'REDUCER',
    label: 'Reducer',
    system: 'SUPPLY',
    autoCount: 4,
    drawnCount: 0,
    finalCount: 4,
    isOverridden: false,
    sizeBreakdown: '600×300 -> 400×250',
  },
  {
    key: 'EXHAUST:TEE',
    kind: 'TEE',
    label: 'Tee Branch',
    system: 'EXHAUST',
    autoCount: 2,
    drawnCount: 1,
    finalCount: 3,
    isOverridden: false,
    sizeBreakdown: '300×200 (3)',
  },
  {
    key: 'SUPPLY:DAMPER',
    kind: 'DAMPER',
    label: 'Volume Damper',
    system: 'SUPPLY',
    autoCount: 5,
    drawnCount: 0,
    finalCount: 5,
    isOverridden: true,
    sizeBreakdown: '350×250 (5)',
  },
  {
    key: 'RETURN:END_CAP',
    kind: 'END_CAP',
    label: 'End Cap',
    system: 'RETURN',
    autoCount: 2,
    drawnCount: 0,
    finalCount: 2,
    isOverridden: false,
    sizeBreakdown: '400×250 (2)',
  },
];

test('classifyFittingNavCategory maps CAD and drawn fitting kinds into organized buckets', () => {
  assert.equal(classifyFittingNavCategory('ELBOW_90'), 'ELBOW');
  assert.equal(classifyFittingNavCategory('ELBOW_45'), 'ELBOW');
  assert.equal(classifyFittingNavCategory('ELBOW_ARC'), 'ELBOW');
  assert.equal(classifyFittingNavCategory('RISER_ELBOW'), 'ELBOW');
  assert.equal(classifyFittingNavCategory('OFFSET'), 'OFFSET_REDUCER');
  assert.equal(classifyFittingNavCategory('REDUCER'), 'OFFSET_REDUCER');
  assert.equal(classifyFittingNavCategory('TEE'), 'TEE_BRANCH');
  assert.equal(classifyFittingNavCategory('TEE_CONNECTION'), 'TEE_BRANCH');
  assert.equal(classifyFittingNavCategory('DAMPER'), 'DAMPER_TERM');
  assert.equal(classifyFittingNavCategory('DIFFUSER'), 'DAMPER_TERM');
  assert.equal(classifyFittingNavCategory('VAV_EQUIPMENT'), 'DAMPER_TERM');
  assert.equal(classifyFittingNavCategory('END_CAP'), 'CAP_SYMBOL');
  assert.equal(classifyFittingNavCategory('CUSTOM_SYMBOL'), 'CAP_SYMBOL');
});

test('countFittingsByNavCategory sums rows and total quantities accurately', () => {
  const counts = countFittingsByNavCategory(SAMPLE_ROWS);
  assert.deepEqual(counts.ALL, { rowCount: 6, qtyTotal: 25 });
  assert.deepEqual(counts.ELBOW, { rowCount: 2, qtyTotal: 11 });
  assert.deepEqual(counts.OFFSET_REDUCER, { rowCount: 1, qtyTotal: 4 });
  assert.deepEqual(counts.TEE_BRANCH, { rowCount: 1, qtyTotal: 3 });
  assert.deepEqual(counts.DAMPER_TERM, { rowCount: 1, qtyTotal: 5 });
  assert.deepEqual(counts.CAP_SYMBOL, { rowCount: 1, qtyTotal: 2 });
});

test('filterFittingOrderRows filters by category and tokenized query across label, system, and sizes', () => {
  const elbowsOnly = filterFittingOrderRows(SAMPLE_ROWS, 'ELBOW', '');
  assert.equal(elbowsOnly.length, 2);

  const sizeSearch = filterFittingOrderRows(SAMPLE_ROWS, 'ALL', '600 90');
  assert.equal(sizeSearch.length, 1);
  assert.equal(sizeSearch[0].kind, 'ELBOW_90');

  const combined = filterFittingOrderRows(SAMPLE_ROWS, 'DAMPER_TERM', 'supply');
  assert.equal(combined.length, 1);
  assert.equal(combined[0].kind, 'DAMPER');
});

test('stepCycleIndex cycles safely forward and backward across group items', () => {
  assert.equal(stepCycleIndex(-1, 0, 1), -1);
  assert.equal(stepCycleIndex(-1, 5, 1), 0);
  assert.equal(stepCycleIndex(-1, 5, -1), 4);
  assert.equal(stepCycleIndex(0, 5, -1), 4);
  assert.equal(stepCycleIndex(4, 5, 1), 0);
  assert.equal(stepCycleIndex(2, 5, 1), 3);
});

test('extractDrawnRunFittingNavItems extracts vertex fittings and segment reducers/offsets with canvas points', () => {
  const measurements: MeasurementItem[] = [
    {
      id: 'duct-1',
      projectId: 'proj-1',
      type: 'DISTANCE',
      color: '#38BDF8',
      label: 'Supply Trunk A',
      pageIndex: 0,
      createdAt: 1,
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.2 },
        { x: 0.4, y: 0.6 },
        { x: 0.7, y: 0.6 },
      ],
      ductMeta: {
        mainLineName: 'Supply Trunk A',
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        widthMm: 800,
        heightMm: 400,
        events: [
          {
            vertexIndex: 1,
            fittingType: 'ELBOW_ARC',
            angleDeg: 90,
            arcRadiusMm: 400,
            heelRadiusMm: 800,
          },
          {
            vertexIndex: 2,
            fittingType: 'DAMPER',
            note: 'VCD-1',
          },
          {
            vertexIndex: 3,
            fittingType: 'NONE',
          },
        ],
        segments: [
          {
            segmentIndex: 1,
            autoDetectedKind: 'REDUCER',
            widthMm: 600,
            heightMm: 300,
          },
        ],
      },
    },
  ];

  const allItems = extractDrawnRunFittingNavItems({
    measurements,
    systemFilter: 'ALL',
    category: 'ALL',
    query: '',
    language: 'en',
  });
  assert.equal(allItems.length, 3);
  assert.equal(allItems[0].navCategory, 'ELBOW');
  assert.deepEqual(allItems[0].point, { x: 0.4, y: 0.2 });
  assert.ok(allItems[0].detail.includes('R=400mm'));

  assert.equal(allItems[1].navCategory, 'DAMPER_TERM');
  assert.equal(allItems[2].navCategory, 'OFFSET_REDUCER');
  assert.equal(allItems[2].sourceKind, 'SEGMENT');
  // Midpoint of (0.4, 0.2) -> (0.4, 0.6) is (0.4, 0.4)
  assert.ok(Math.abs(allItems[2].point.x - 0.4) < 1e-6);
  assert.ok(Math.abs(allItems[2].point.y - 0.4) < 1e-6);

  const elbowsFiltered = extractDrawnRunFittingNavItems({
    measurements,
    systemFilter: 'SUPPLY',
    category: 'ELBOW',
    query: '400',
    language: 'en',
  });
  assert.equal(elbowsFiltered.length, 1);
  assert.equal(elbowsFiltered[0].vertexIndex, 1);
});
