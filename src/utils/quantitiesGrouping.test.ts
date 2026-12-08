import test from 'node:test';
import assert from 'node:assert/strict';
import { computeQuantitiesRowsAndTotals } from './quantitiesDuctSummary';
import { groupQuantitiesRows } from './quantitiesGrouping';
import { MeasurementItem, PageCalibration } from '../types/scalemeter';

const CAL: PageCalibration = {
  id: 'p0',
  projectId: 'proj',
  pageIndex: 0,
  p1: { x: 0.1, y: 0.1 },
  p2: { x: 0.2, y: 0.1 },
  realLength: 1,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

function makeDuct(
  id: string,
  system: 'SUPPLY' | 'RETURN',
  exportStatus: 'PENDING' | 'EXPORTED'
): MeasurementItem {
  return {
    id,
    projectId: 'proj',
    pageIndex: 0,
    type: 'DISTANCE',
    label: id,
    color: '#00E5FF',
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.6, y: 0.2 },
    ],
    createdAt: 1,
    ductMeta: {
      system,
      shape: 'RECTANGULAR',
      widthMm: 600,
      heightMm: 400,
      mainLineName: id,
      exportStatus,
      events: [],
    },
  };
}

test('groupQuantitiesRows organizes by STATUS (Not Done vs Done) with accurate GI subtotals', () => {
  const items: MeasurementItem[] = [
    makeDuct('d1', 'SUPPLY', 'PENDING'),
    makeDuct('d2', 'RETURN', 'EXPORTED'),
    {
      id: 'len1',
      projectId: 'proj',
      pageIndex: 0,
      type: 'DISTANCE',
      label: 'Span 1',
      color: '#34D399',
      points: [
        { x: 0.1, y: 0.4 },
        { x: 0.4, y: 0.4 },
      ],
      createdAt: 2,
    },
  ];

  const summary = computeQuantitiesRowsAndTotals(
    items,
    { 0: CAL },
    1000,
    1000,
    'm',
    'en',
    'Note',
    'mm'
  );

  const byStatus = groupQuantitiesRows(summary.rows, 'STATUS', 'en');
  assert.equal(byStatus.length, 3);
  assert.equal(byStatus[0].key, 'status-pending');
  assert.equal(byStatus[0].rows.length, 1);
  assert.ok(byStatus[0].totalGiAreaSqM > 0);
  assert.ok(byStatus[0].totalWeightKg > 0);
  assert.equal(byStatus[1].key, 'status-exported');
  assert.equal(byStatus[1].rows.length, 1);
  assert.equal(byStatus[2].key, 'status-other');
  assert.equal(byStatus[2].rows.length, 1);

  const bySystem = groupQuantitiesRows(summary.rows, 'SYSTEM', 'en');
  assert.equal(bySystem.length, 3);
  assert.equal(bySystem[0].key, 'sys-supply');
  assert.equal(bySystem[1].key, 'sys-return');
  assert.equal(bySystem[2].key, 'type-general');

  const groupedItems: MeasurementItem[] = [
    {
      ...items[0],
      groupMeta: {
        groupId: 'g-isu',
        groupName: 'Duct ISU',
        seqIndex: 1,
        partCode: 'S1',
        isAutoNamed: true,
      },
    },
    items[2],
  ];
  const gSummary = computeQuantitiesRowsAndTotals(
    groupedItems,
    { 0: CAL },
    1000,
    1000,
    'm',
    'en',
    'Note',
    'mm'
  );
  const byGroup = groupQuantitiesRows(gSummary.rows, 'GROUP', 'en');
  assert.equal(byGroup.length, 2);
  assert.equal(byGroup[0].key, 'grp-g-isu');
  assert.equal(byGroup[0].label, 'Duct ISU');
  assert.equal(byGroup[0].rows.length, 1);
  assert.equal(byGroup[1].key, 'grp-ungrouped');
});
