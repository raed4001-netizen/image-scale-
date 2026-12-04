import test from 'node:test';
import assert from 'node:assert/strict';
import type { MeasurementItem } from '../types/scalemeter';
import type { QuantitiesComputedRow } from './quantitiesDuctSummary';
import {
  computeCanvasFocusTransform,
  getMeasurementFocusPoints,
  sortQuantitiesRows,
} from './quantitiesFocusAndSort';

function makeDuctItem(id: string, name: string, pts: Array<{ x: number; y: number }>): MeasurementItem {
  return {
    id,
    projectId: 'p1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: pts,
    label: name,
    color: '#F59E0B',
    createdAt: 1,
    ductMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 600,
      heightMm: 400,
      mainLineName: name,
      events: [],
    },
  };
}

function makeRow(id: string, name: string, lengthInUnit: number, giArea: number, weightKg: number): QuantitiesComputedRow {
  return {
    item: makeDuctItem(id, name, [
      { x: 0.1, y: 0.1 },
      { x: 0.4, y: 0.1 },
    ]),
    primary: `${lengthInUnit} m`,
    secondary: '—',
    lengthInUnit,
    areaInUnitSq: 0,
    ductDetails: {
      mainLineDisplayName: name,
      sizeText: '600×400',
      gaugeLabel: '22G',
      ductSummaryLine: name,
      ductAreaText: `${giArea.toFixed(1)} m²`,
      totalGiAreaSqM: giArea,
      totalInsulationSqM: 0,
      totalWeightKg: weightKg,
      estimatedSheets: 0,
      netLengthMeters: lengthInUnit,
      riserLengthMeters: 0,
      sections: [],
      pointEvents: [],
      fittingCounts: {
        elbows90: 0,
        elbows60: 0,
        elbows45: 0,
        elbows30: 0,
        elbowsArc: 0,
        reducers: 0,
        offsets: 0,
        connections: 0,
        dampers: 0,
        diffusers: 0,
        vavUnits: 0,
        riserElbows: 0,
        endCaps: 0,
        riserCount: 0,
        totalFittings: 0,
      },
    },
  };
}

test('getMeasurementFocusPoints extracts full run, exact segment, or exact point safely', () => {
  const item = makeDuctItem('d1', 'Supply Trunk', [
    { x: 0.1, y: 0.2 },
    { x: 0.5, y: 0.2 },
    { x: 0.5, y: 0.6 },
  ]);

  assert.deepEqual(getMeasurementFocusPoints(item), item.points);
  assert.deepEqual(getMeasurementFocusPoints(item, { segIdx: 1 }), [
    { x: 0.5, y: 0.2 },
    { x: 0.5, y: 0.6 },
  ]);
  assert.deepEqual(getMeasurementFocusPoints(item, { vertexIndex: 1 }), [{ x: 0.5, y: 0.2 }]);
  assert.deepEqual(getMeasurementFocusPoints(item, { segIdx: 99 }), item.points);
});

test('computeCanvasFocusTransform zooms in on tiny segments/points and centers cleanly', () => {
  const singlePt = computeCanvasFocusTransform({
    points: [{ x: 0.25, y: 0.75 }],
    pageWidthPx: 2000,
    pageHeightPx: 1000,
    viewportWidth: 800,
    viewportHeight: 600,
    currentZoom: 0.4,
    minZoom: 0.2,
    maxZoom: 4,
  });

  assert.ok(singlePt);
  assert.ok(singlePt.zoom > 0.4);
  // Centered at (400, 300)
  assert.ok(Math.abs(2000 * 0.25 * singlePt.zoom + singlePt.panX - 400) < 0.01);
  assert.ok(Math.abs(1000 * 0.75 * singlePt.zoom + singlePt.panY - 300) < 0.01);

  const wideRun = computeCanvasFocusTransform({
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.9, y: 0.2 },
    ],
    pageWidthPx: 2000,
    pageHeightPx: 1000,
    viewportWidth: 800,
    viewportHeight: 600,
    currentZoom: 2.5,
    minZoom: 0.2,
    maxZoom: 4,
  });

  assert.ok(wideRun);
  assert.ok(wideRun.zoom < 2.5, 'Zooms out cleanly so an overly wide run fits in viewport');
});

test('sortQuantitiesRows sorts deterministically across all modes without mutating input', () => {
  const rows = [
    makeRow('1', 'Zone B', 4.5, 8.2, 60),
    makeRow('2', 'Zone A', 12.0, 24.0, 180),
    makeRow('3', 'Zone C', 8.0, 14.5, 95),
  ];

  const byLen = sortQuantitiesRows(rows, 'LENGTH_DESC', 'en');
  assert.deepEqual(
    byLen.map((r) => r.item.id),
    ['2', '3', '1']
  );

  const byArea = sortQuantitiesRows(rows, 'AREA_DESC', 'en');
  assert.deepEqual(
    byArea.map((r) => r.item.id),
    ['2', '3', '1']
  );

  const byWeight = sortQuantitiesRows(rows, 'WEIGHT_DESC', 'en');
  assert.deepEqual(
    byWeight.map((r) => r.item.id),
    ['2', '3', '1']
  );

  const byName = sortQuantitiesRows(rows, 'NAME_ASC', 'en');
  assert.deepEqual(
    byName.map((r) => r.item.id),
    ['2', '1', '3']
  );

  // Original order untouched
  assert.deepEqual(
    rows.map((r) => r.item.id),
    ['1', '2', '3']
  );
});
