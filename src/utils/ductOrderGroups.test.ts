import test from 'node:test';
import assert from 'node:assert/strict';
import { MeasurementItem } from '../types/scalemeter';
import {
  buildDuctOptionGroups,
  filterRunsByExportStatus,
  generateSmartOptionGroupAssignments,
  getDuctLineCounterSummary,
  getNextDuctLineNumber,
  listUniqueOptionGroups,
  resolveDuctRunOptionGroupName,
  summarizeExportProgress,
} from './ductOrderGroups';
import { DrawnDuctRunOrderRow } from './hvacProcurementOrder';

function makeDuctMeasurement(
  id: string,
  opts: Partial<NonNullable<MeasurementItem['ductMeta']>> = {}
): MeasurementItem {
  return {
    id,
    projectId: 'test-proj',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.4, y: 0.2 },
    ],
    color: '#F59E0B',
    label: `Run ${id}`,
    createdAt: 1,
    ductMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 600,
      heightMm: 400,
      events: [],
      ...opts,
    },
  };
}

function makeOrderRow(
  id: string,
  overrides: Partial<DrawnDuctRunOrderRow> = {}
): DrawnDuctRunOrderRow {
  return {
    id,
    label: `Supply 600×400`,
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    sizeText: '600×400 mm',
    netLengthMeters: 5,
    buyLengthMeters: 5.5,
    stickCount: 5,
    netAreaSqM: 10,
    buyAreaSqM: 11,
    gaugeLabel: '24 Ga',
    eventsSummary: '',
    fittingsCount: 1,
    events: [],
    pointDetails: [],
    segments: [
      {
        segmentIndex: 0,
        shape: 'RECTANGULAR',
        sizeText: '600×400 mm',
        gaugeLabel: '24 Ga',
        netLengthMeters: 5,
        buyLengthMeters: 5.5,
        netAreaSqM: 10,
        buyAreaSqM: 11,
      },
    ],
    included: true,
    lineNumber: 1,
    optionGroup: 'Line 1',
    exportStatus: 'PENDING',
    ...overrides,
  };
}

test('getDuctLineCounterSummary increments immediately when starting a new line (P1 placed)', () => {
  const saved: MeasurementItem[] = [
    makeDuctMeasurement('r1', { lineNumber: 1 }),
    makeDuctMeasurement('r2', { lineNumber: 2 }),
  ];

  const idleSummary = getDuctLineCounterSummary(saved, 0, null);
  assert.equal(idleSummary.savedCount, 2);
  assert.equal(idleSummary.nextLineNumber, 3);
  assert.equal(idleSummary.activeLineNumber, 3);
  assert.equal(idleSummary.startedCount, 2);
  assert.equal(idleSummary.isDraftStarted, false);

  const startedSummary = getDuctLineCounterSummary(saved, 1, null);
  assert.equal(startedSummary.savedCount, 2);
  assert.equal(startedSummary.activeLineNumber, 3);
  assert.equal(startedSummary.startedCount, 3);
  assert.equal(startedSummary.isDraftStarted, true);

  const editSummary = getDuctLineCounterSummary(saved, 2, 'r1');
  assert.equal(editSummary.activeLineNumber, 1);
  assert.equal(editSummary.startedCount, 2);
  assert.equal(editSummary.isDraftStarted, false);
});

test('getNextDuctLineNumber handles legacy runs without explicit lineNumber and gaps', () => {
  const items = [
    makeDuctMeasurement('a'),
    makeDuctMeasurement('b', { lineNumber: 5 }),
  ];
  assert.equal(getNextDuctLineNumber(items), 6);
});

test('resolveDuctRunOptionGroupName places each unnamed line in its own default Option Group', () => {
  assert.equal(
    resolveDuctRunOptionGroupName({ lineNumber: 1, fallbackIndex: 0, language: 'en' }),
    'Line 1'
  );
  assert.equal(
    resolveDuctRunOptionGroupName({ lineNumber: 2, fallbackIndex: 1, language: 'ar' }),
    'خط 2'
  );
  assert.equal(
    resolveDuctRunOptionGroupName({
      optionGroup: '  Zone A  ',
      mainLineName: 'AHU-1',
      lineNumber: 1,
      fallbackIndex: 0,
      language: 'en',
    }),
    'Zone A'
  );
  assert.equal(
    resolveDuctRunOptionGroupName({
      mainLineName: 'AHU-2',
      lineNumber: 2,
      fallbackIndex: 1,
      language: 'en',
    }),
    'AHU-2'
  );
});

test('listUniqueOptionGroups deduplicates case-insensitively while preserving order', () => {
  const items = [
    makeDuctMeasurement('1', { lineNumber: 1, optionGroup: 'Zone A' }),
    makeDuctMeasurement('2', { lineNumber: 2, optionGroup: 'zone a' }),
    makeDuctMeasurement('3', { lineNumber: 3 }),
  ];
  assert.deepEqual(listUniqueOptionGroups(items, 'en'), ['Zone A', 'Line 3']);
});

test('buildDuctOptionGroups aggregates totals, export counts, and inclusion state per group', () => {
  const runs = [
    makeOrderRow('r1', {
      lineNumber: 1,
      optionGroup: 'AHU-1 Supply',
      buyLengthMeters: 6,
      buyAreaSqM: 12,
      stickCount: 5,
      fittingsCount: 2,
      exportStatus: 'EXPORTED',
      included: true,
    }),
    makeOrderRow('r2', {
      lineNumber: 2,
      optionGroup: 'AHU-1 Supply',
      buyLengthMeters: 4,
      buyAreaSqM: 8,
      stickCount: 4,
      fittingsCount: 1,
      exportStatus: 'PENDING',
      included: false,
    }),
    makeOrderRow('r3', {
      lineNumber: 3,
      optionGroup: 'Exhaust Toilet',
      system: 'EXHAUST',
      buyLengthMeters: 3,
      buyAreaSqM: 5,
      stickCount: 3,
      fittingsCount: 1,
      exportStatus: 'PENDING',
      included: true,
    }),
  ];

  const groups = buildDuctOptionGroups(runs, 'en');
  assert.equal(groups.length, 2);

  assert.equal(groups[0].groupName, 'AHU-1 Supply');
  assert.equal(groups[0].runsCount, 2);
  assert.equal(groups[0].includedCount, 1);
  assert.equal(groups[0].exportedCount, 1);
  assert.equal(groups[0].pendingCount, 1);
  assert.equal(groups[0].someIncluded, true);
  assert.equal(groups[0].allIncluded, false);
  assert.equal(groups[0].totalBuyMeters, 10);
  assert.equal(groups[0].totalBuyAreaSqM, 20);
  assert.equal(groups[0].totalFittings, 3);

  assert.equal(groups[1].groupName, 'Exhaust Toilet');
  assert.equal(groups[1].allIncluded, true);
});

test('summarizeExportProgress & filterRunsByExportStatus track exported vs not-done lines', () => {
  const runs = [
    makeOrderRow('r1', { exportStatus: 'EXPORTED' }),
    makeOrderRow('r2', { exportStatus: 'PENDING' }),
    makeOrderRow('r3', { exportStatus: 'PENDING' }),
  ];

  const progress = summarizeExportProgress(runs);
  assert.deepEqual(progress, { total: 3, pending: 2, exported: 1, percentExported: 33 });
  assert.equal(filterRunsByExportStatus(runs, 'ALL').length, 3);
  assert.deepEqual(
    filterRunsByExportStatus(runs, 'PENDING').map((r) => r.id),
    ['r2', 'r3']
  );
  assert.deepEqual(
    filterRunsByExportStatus(runs, 'EXPORTED').map((r) => r.id),
    ['r1']
  );
});

test('generateSmartOptionGroupAssignments supports AUTO_SMART, SYSTEM_SIZE, SPLIT_OWN, and CUSTOM_PREFIX', () => {
  const runs = [
    makeOrderRow('r1', {
      lineNumber: 1,
      optionGroup: 'Line 1',
      mainLineName: 'AHU-1',
      system: 'SUPPLY',
      sizeText: '600×400 mm',
    }),
    makeOrderRow('r2', {
      lineNumber: 2,
      optionGroup: 'Line 2',
      system: 'RETURN',
      sizeText: '500×300 mm',
      segments: [
        {
          segmentIndex: 0,
          shape: 'RECTANGULAR',
          sizeText: '500×300 mm',
          gaugeLabel: '24 Ga',
          netLengthMeters: 4,
          buyLengthMeters: 4.4,
          netAreaSqM: 6,
          buyAreaSqM: 6.6,
        },
      ],
    }),
  ];

  const autoSmart = generateSmartOptionGroupAssignments({
    runs,
    strategy: 'AUTO_SMART',
    language: 'en',
  });
  assert.equal(autoSmart[0].optionGroup, 'G1 · AHU-1 · 600×400');
  assert.equal(autoSmart[1].optionGroup, 'G2 · Return 500×300');

  // Idempotent if run twice with updated optionGroup
  const runsAfterAuto = runs.map((r, i) => ({ ...r, optionGroup: autoSmart[i].optionGroup }));
  const autoSmartTwice = generateSmartOptionGroupAssignments({
    runs: runsAfterAuto,
    strategy: 'AUTO_SMART',
    language: 'en',
  });
  assert.deepEqual(autoSmartTwice, autoSmart);

  const bySysSize = generateSmartOptionGroupAssignments({
    runs,
    strategy: 'SYSTEM_SIZE',
    language: 'en',
  });
  assert.equal(bySysSize[0].optionGroup, 'Supply · 600×400');
  assert.equal(bySysSize[1].optionGroup, 'Return · 500×300');

  const splitOwn = generateSmartOptionGroupAssignments({
    runs,
    strategy: 'SPLIT_OWN',
    language: 'ar',
  });
  assert.equal(splitOwn[0].optionGroup, 'خط 1 · AHU-1');
  assert.match(splitOwn[1].optionGroup, /^خط 2 · /);

  const customPref = generateSmartOptionGroupAssignments({
    runs,
    strategy: 'CUSTOM_PREFIX',
    customPrefix: 'Floor-1',
    language: 'en',
  });
  assert.deepEqual(
    customPref.map((a) => a.optionGroup),
    ['Floor-1 1', 'Floor-1 2']
  );
});
