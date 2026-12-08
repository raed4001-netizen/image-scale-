import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MeasurementItem, PageCalibration } from '../types/scalemeter';
import { computeQuantitiesRowsAndTotals } from './quantitiesDuctSummary';
import { buildQuantitiesBreakdown } from './quantitiesBreakdown';

const CALIBRATION: PageCalibration = {
  id: 'proj-1:0',
  projectId: 'proj-1',
  pageIndex: 0,
  p1: { x: 0.1, y: 0.1 },
  p2: { x: 0.2, y: 0.1 },
  realLength: 10,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

function makeComprehensiveDuctRun(): MeasurementItem {
  return {
    id: 'duct-main-1',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.2 }, // P1
      { x: 0.2, y: 0.2 }, // P2 (10m Straight 600x400)
      { x: 0.25, y: 0.2 }, // P3 (5m Offset Drop 300mm @ 45deg)
      { x: 0.27, y: 0.2 }, // P4 (2m Reducer 600x400 -> 400x300 FOT)
      { x: 0.37, y: 0.2 }, // P5 (10m Straight 400x300) -> Elbow 90 at P5
      { x: 0.37, y: 0.3 }, // P6 (10m Straight 400x300)
    ],
    label: 'AHU-1 · Supply · 600×400',
    color: '#F59E0B',
    createdAt: 100,
    ductMeta: {
      mainLineName: 'AHU-1 Main Trunk',
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 600,
      heightMm: 400,
      elevationMm: 3200,
      segments: [
        { segmentIndex: 0, name: 'Trunk Out', source: 'MANUAL' },
        {
          segmentIndex: 1,
          offsetDirection: 'DROP',
          offsetDepthMm: 300,
          offsetElbowAngleDeg: 45,
          source: 'MANUAL',
        },
        {
          segmentIndex: 2,
          widthMm: 400,
          heightMm: 300,
          reducerAlignment: 'FLAT_TOP',
          eccentricSide: 'LEFT',
          source: 'MANUAL',
        },
      ],
      segmentCurves: [
        {
          segmentIndex: 1,
          kind: 'OFFSET',
          offsetDirection: 'DROP',
          offsetDepthMm: 300,
          offsetElbowAngleDeg: 45,
        },
        {
          segmentIndex: 2,
          kind: 'REDUCER',
          endWidthMm: 400,
          endHeightMm: 300,
          reducerAlignment: 'FLAT_TOP',
          eccentricSide: 'LEFT',
        },
      ],
      events: [
        { vertexIndex: 4, fittingType: 'ELBOW_90', angleDeg: 90, arcRadiusMm: 400 },
        { vertexIndex: 5, fittingType: 'END_CAP' },
      ],
    },
  };
}

describe('quantitiesBreakdown', () => {
  it('categorizes Straight, Reducer, Offset, and Elbows cleanly without double counting', () => {
    const run = makeComprehensiveDuctRun();
    const summary = computeQuantitiesRowsAndTotals(
      [run],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note',
      'mm'
    );

    const breakdown = buildQuantitiesBreakdown(summary.rows, 'en', 'mm');
    assert.equal(breakdown.runs.length, 1);

    const runBd = breakdown.byRunId['duct-main-1'];
    assert.ok(runBd);

    // S1, S4, S5 are straight segments
    assert.equal(runBd.straights.length, 3);
    assert.equal(runBd.straights[0].code, 'S1');
    assert.equal(runBd.straights[0].sizeText, '600×400');
    assert.equal(runBd.straights[1].code, 'S4');
    assert.equal(runBd.straights[1].sizeText, '400×300');
    assert.ok(Math.abs(runBd.straightLengthMeters - 30) < 0.05);

    // S2 is Offset (Drop 300mm @ 45deg)
    assert.equal(runBd.offsets.length, 1);
    assert.equal(runBd.offsets[0].code, 'S2');
    assert.equal(runBd.offsets[0].direction, 'DROP');
    assert.equal(runBd.offsets[0].depthMm, 300);
    assert.equal(runBd.offsets[0].angleDeg, 45);
    assert.ok(runBd.offsets[0].travelMeters > runBd.offsets[0].horizRunMeters);

    // S3 is Reducer (600x400 -> 400x300, FOT, Left)
    assert.equal(runBd.reducers.length, 1);
    assert.equal(runBd.reducers[0].code, 'S3');
    assert.equal(runBd.reducers[0].fromSizeText, '600×400');
    assert.equal(runBd.reducers[0].toSizeText, '400×300');
    assert.equal(runBd.reducers[0].alignment, 'FLAT_TOP');
    assert.equal(runBd.reducers[0].eccentricSide, 'LEFT');

    // P5 is Elbow 90 + vertical offset adds 2 riser elbows, P6 is End Cap
    assert.equal(runBd.elbows.length, 1);
    assert.equal(runBd.elbows[0].code, 'P5');
    assert.equal(runBd.elbows[0].radiusHeelMm, 600);
    assert.equal(runBd.otherFittings.length, 1);
    assert.equal(runBd.otherFittings[0].code, 'P6');

    assert.equal(breakdown.totals.totalStraightCount, 3);
    assert.equal(breakdown.totals.totalOffsetCount, 1);
    assert.equal(breakdown.totals.totalReducerCount, 1);
  });

  it('produces Arabic labels and handles vertex-only Offset/Reducer without duplicating section ones', () => {
    const run = makeComprehensiveDuctRun();
    // Duplicate P3 as OFFSET event tied to segment 1 -> must NOT double count S2 offset
    run.ductMeta!.events.push({
      vertexIndex: 2,
      segmentIndex: 1,
      fittingType: 'OFFSET',
      offsetDepthMm: 300,
      angleDeg: 45,
    });
    const summary = computeQuantitiesRowsAndTotals(
      [run],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'ar',
      'ملاحظة',
      'cm'
    );
    const breakdown = buildQuantitiesBreakdown(summary.rows, 'ar', 'cm');
    assert.equal(breakdown.offsets.length, 1);
    assert.equal(breakdown.reducers[0].fromSizeText, '60×40');
    assert.equal(breakdown.reducers[0].toSizeText, '40×30');
    assert.ok(breakdown.offsets[0].directionText.includes('نزول'));
  });

  it('includes general CURVE reducers/elbows and labeled DISTANCE runs in quantities totals & breakdown without affecting non-HVAC items', () => {
    // At CALIBRATION (0.1 norm = 10m -> 1.0 norm = 100m): 0.0147m norm = 1.47m
    const curveReducer: MeasurementItem = {
      id: 'gen-curve-1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'CURVE',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.2 + 0.00938, y: 0.2 + 0.00938 },
      ],
      curveMeta: {
        kind: 'ARC',
        lengthIso: (Math.PI / 2) * 0.00938,
        radiusIso: 0.00938,
        sweepDeg: 90,
      },
      label: 'EAD 750x450 mm · BOD=3825 mm · EAD 500x350 mm · Flow= 1560.0 L/s',
      color: '#00E5FF',
      createdAt: 200,
    };
    const labeledDist: MeasurementItem = {
      id: 'gen-dist-1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.4 },
        { x: 0.15, y: 0.4 }, // 5m
      ],
      label: 'SAD 600x400 mm · BOD +3200',
      color: '#00E5FF',
      createdAt: 201,
    };
    const plainDist: MeasurementItem = {
      id: 'gen-plain-1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.6 },
        { x: 0.13, y: 0.6 },
      ],
      label: 'Wall Check',
      color: '#00E5FF',
      createdAt: 202,
    };

    const summary = computeQuantitiesRowsAndTotals(
      [curveReducer, labeledDist, plainDist],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'ar',
      'ملاحظة',
      'mm'
    );
    assert.equal(summary.rows.length, 3);
    assert.ok(summary.rows[0].ductDetails);
    assert.equal(summary.rows[0].generalHvac?.isReducer, true);
    assert.ok(summary.rows[1].ductDetails);
    assert.equal(summary.rows[1].generalHvac?.widthMm, 600);
    assert.equal(summary.rows[2].ductDetails, null);

    assert.ok(summary.totalDuctGiAreaSqM > 12);
    assert.ok(summary.totalDuctWeightKg > 50);
    assert.equal(summary.totalDuctElbowsCount, 1);

    const breakdown = buildQuantitiesBreakdown(summary.rows, 'ar', 'mm');
    assert.equal(breakdown.runs.length, 2);
    assert.equal(breakdown.totals.totalReducerCount, 1);
    assert.equal(breakdown.totals.totalElbowCount, 1);
    assert.equal(breakdown.reducers.length, 1);
    assert.equal(breakdown.reducers[0].fromWidthMm, 750);
    assert.equal(breakdown.reducers[0].fromHeightMm, 450);
    assert.equal(breakdown.reducers[0].toWidthMm, 500);
    assert.equal(breakdown.reducers[0].toHeightMm, 350);
    assert.equal(breakdown.elbowsAndFittings.length, 1);
    assert.equal(breakdown.straights.length, 1);
    assert.equal(breakdown.straights[0].widthMm, 600);
    assert.equal(breakdown.straights[0].heightMm, 400);
  });
});

