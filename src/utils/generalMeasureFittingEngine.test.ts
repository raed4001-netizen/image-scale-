import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyGeneralMeasurementFittings,
  resolveGeneralMeasurementHvacSummary,
} from './generalMeasureFittingEngine';
import { MeasurementItem, PageCalibration } from '../types/scalemeter';

const CAL_10M: PageCalibration = {
  id: 'cal-1',
  projectId: 'proj-1',
  pageIndex: 0,
  p1: { x: 0, y: 0 },
  p2: { x: 0, y: 1 }, // 1.0 height = 10m -> 10000mm
  realLength: 10,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

describe('generalMeasureFittingEngine', () => {
  it('classifies Offset Up, Offset Down, Elbow with Heel R & Heel L, and Reducer on general DISTANCE polylines (EN + AR)', () => {
    // Polyline: S1 (EL 3000, 600x400) -> S2 (EL 3450 -> Offset Up) -> S3 (ELBOW_ARC 90°) -> S4 (EL 3200 -> Offset Down, 400x300 -> Reducer)
    const item: MeasurementItem = {
      id: 'dist-gen-1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.2 },
        { x: 0.5, y: 0.2 },
        { x: 0.6, y: 0.3 }, // 90 deg corner chord
        { x: 0.8, y: 0.3 },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: 1,
      segmentSpecs: [
        { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400, elevationMm: 3000 },
        { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400, elevationMm: 3450 },
        { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400, elevationMm: 3450 },
        { segmentIndex: 3, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3200 },
      ],
      segmentCurves: [
        {
          segmentIndex: 2,
          kind: 'ELBOW_ARC',
          apex: { x: 0.6, y: 0.2 },
        },
      ],
    };

    const en = classifyGeneralMeasurementFittings(item, 1000, 1000, CAL_10M, 'm', 'en', 'mm');
    assert.equal(en.hasAnyFitting, true);
    assert.equal(en.offsetUpCount, 1);
    assert.equal(en.offsetDownCount, 1);
    assert.equal(en.elbowCount, 1);
    assert.equal(en.reducerCount, 1);

    // S2: level jumped 3000 -> 3450 => Offset Up 450mm
    assert.equal(en.segments[1].fittingKind, 'OFFSET_UP');
    assert.equal(en.segments[1].fittingLabel, 'Offset Up');
    assert.ok(en.segments[1].fittingInfo.includes('Up ↑ 450mm'));

    // S3: ELBOW_ARC => Elbow with both Heel R and Heel L
    assert.equal(en.segments[2].fittingKind, 'ELBOW');
    assert.ok(en.segments[2].fittingLabel.startsWith('Elbow'));
    assert.ok(en.segments[2].fittingInfo.includes('Heel R'));
    assert.ok(en.segments[2].fittingInfo.includes('Heel L'));
    assert.ok((en.segments[2].elbowHeelRadiusMm ?? 0) > 0);
    assert.ok((en.segments[2].elbowHeelLengthMm ?? 0) > 0);

    // S4: size dropped 600x400 -> 400x300 AND EL dropped 3450 -> 3200 => Reducer + Offset Down
    assert.equal(en.segments[3].fittingKind, 'REDUCER');
    assert.equal(en.segments[3].fittingLabel, 'Reducer + Offset Down');
    assert.ok(en.segments[3].fittingInfo.includes('600×400 → 400×300 mm'));
    assert.ok(en.segments[3].fittingInfo.includes('Down ↓ 250mm'));

    // Arabic localization check
    const ar = classifyGeneralMeasurementFittings(item, 1000, 1000, CAL_10M, 'm', 'ar', 'mm');
    assert.equal(ar.segments[1].fittingLabel, 'أوفست صعود');
    assert.ok(ar.segments[2].fittingLabel.startsWith('كوع'));
    assert.equal(ar.segments[3].fittingLabel, 'نقّاص + أوفست نزول');
  });

  it('detects Offset Down cleanly on equal-size segments when elevation decreases >= 25mm and ignores < 25mm noise', () => {
    const dropItem: MeasurementItem = {
      id: 'dist-drop',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.2 },
        { x: 0.5, y: 0.2 },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: 1,
      segmentSpecs: [
        { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3000 },
        { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 2960 },
      ],
    };

    const resDrop = classifyGeneralMeasurementFittings(dropItem, 1000, 1000, CAL_10M, 'm', 'en', 'cm');
    assert.equal(resDrop.offsetDownCount, 1);
    assert.equal(resDrop.segments[1].fittingKind, 'OFFSET_DOWN');
    assert.equal(resDrop.segments[1].fittingLabel, 'Offset Down');
    assert.ok(resDrop.segments[1].fittingInfo.includes('Down ↓ 4cm'));

    // 15mm delta below 25mm threshold should remain STRAIGHT
    const tinyDeltaItem: MeasurementItem = {
      ...dropItem,
      segmentSpecs: [
        { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3000 },
        { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 2985 },
      ],
    };
    const resTiny = classifyGeneralMeasurementFittings(tinyDeltaItem, 1000, 1000, CAL_10M, 'm', 'en', 'mm');
    assert.equal(resTiny.hasAnyFitting, false);
    assert.equal(resTiny.segments[1].fittingKind, 'STRAIGHT');
  });

  it('resolves W, H, Reducer Start->End, Gauge, GI Area, and Weight from Read-tool labels on general CURVE and DISTANCE items', () => {
    // 90 deg arc with chord sqrt(2) * 0.0938 ~ 0.1326 norm => radius ~0.938m, arc ~1.473m at CAL_10M
    const curveReducer: MeasurementItem = {
      id: 'curve-red-1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'CURVE',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.2 + 0.0938, y: 0.2 + 0.0938 },
      ],
      curveMeta: {
        kind: 'ARC',
        lengthIso: (Math.PI / 2) * 0.0938,
        radiusIso: 0.0938,
        sweepDeg: 90,
      },
      label: 'EAD 750x450 mm · BOD=3825 mm · EAD 500x350 mm · Flow= 1560.0 L/s',
      color: '#00E5FF',
      createdAt: 1,
    };

    const resolvedCurve = resolveGeneralMeasurementHvacSummary(
      curveReducer,
      1000,
      1000,
      CAL_10M,
      'm',
      'ar',
      'mm'
    );
    assert.ok(resolvedCurve);
    assert.equal(resolvedCurve.hasDuctSpecs, true);
    assert.equal(resolvedCurve.system, 'EXHAUST');
    assert.equal(resolvedCurve.shape, 'RECTANGULAR');
    assert.equal(resolvedCurve.widthMm, 750);
    assert.equal(resolvedCurve.heightMm, 450);
    assert.equal(resolvedCurve.isReducer, true);
    assert.equal(resolvedCurve.endShape, 'RECTANGULAR');
    assert.equal(resolvedCurve.endWidthMm, 500);
    assert.equal(resolvedCurve.endHeightMm, 350);
    assert.equal(resolvedCurve.fromSizeText, '750×450');
    assert.equal(resolvedCurve.toSizeText, '500×350');
    assert.equal(resolvedCurve.elevationMm, 3825);
    assert.equal(resolvedCurve.lps, 1560);
    assert.equal(resolvedCurve.isCurveElbow, true);
    assert.ok(resolvedCurve.lengthMeters > 1.4 && resolvedCurve.lengthMeters < 1.55);
    assert.ok(resolvedCurve.giAreaSqM > 2.8);
    assert.ok(resolvedCurve.weightKg > 10);
    assert.notEqual(resolvedCurve.gaugeLabel, '—');
    assert.ok(resolvedCurve.estimatedSheets >= 1);

    // General DISTANCE line with Read-tool label and no segmentSpecs
    const labeledDist: MeasurementItem = {
      id: 'dist-label-1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.5 },
        { x: 0.6, y: 0.5 }, // 5m
      ],
      label: 'SAD 600x400 mm · BOD +3200',
      color: '#00E5FF',
      createdAt: 2,
    };
    const resolvedDist = resolveGeneralMeasurementHvacSummary(
      labeledDist,
      1000,
      1000,
      CAL_10M,
      'm',
      'en',
      'mm'
    );
    assert.ok(resolvedDist);
    assert.equal(resolvedDist.hasDuctSpecs, true);
    assert.equal(resolvedDist.system, 'SUPPLY');
    assert.equal(resolvedDist.shape, 'RECTANGULAR');
    assert.equal(resolvedDist.widthMm, 600);
    assert.equal(resolvedDist.heightMm, 400);
    assert.equal(resolvedDist.isReducer, false);
    assert.equal(resolvedDist.elevationMm, 3200);
    assert.ok(Math.abs(resolvedDist.giAreaSqM - 10) < 0.05); // 2*(0.6+0.4)*5m = 10 m²
    assert.ok(resolvedDist.weightKg > 40);

    // Non-HVAC plain measurement stays clean without fabricated specs
    const plainDist: MeasurementItem = {
      id: 'dist-plain-1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.7 },
        { x: 0.4, y: 0.7 },
      ],
      label: 'Wall Check',
      color: '#00E5FF',
      createdAt: 3,
    };
    const resolvedPlain = resolveGeneralMeasurementHvacSummary(
      plainDist,
      1000,
      1000,
      CAL_10M,
      'm',
      'en',
      'mm'
    );
    assert.ok(resolvedPlain);
    assert.equal(resolvedPlain.hasDuctSpecs, false);
    assert.equal(resolvedPlain.giAreaSqM, 0);
    assert.equal(resolvedPlain.weightKg, 0);
  });

  it('does not falsely flag flush FLAT_TOP or cross-ref BOP->TOP reducers as vertical offsets, and honors 30°/90° offset angles + CURVE offset slant', () => {
    // 600x400 @ EL 3200 TOP -> 400x300 @ EL 3200 TOP (FLAT_TOP flush, zero vertical offset)
    const flushTopItem: MeasurementItem = {
      id: 'dist-flush-top',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.2 },
        { x: 0.5, y: 0.2 },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: 1,
      segmentSpecs: [
        {
          segmentIndex: 0,
          shape: 'RECTANGULAR',
          widthMm: 600,
          heightMm: 400,
          elevationMm: 3200,
          elevationRef: 'TOP',
        },
        {
          segmentIndex: 1,
          shape: 'RECTANGULAR',
          widthMm: 400,
          heightMm: 300,
          elevationMm: 3200,
          elevationRef: 'TOP',
        },
      ],
    };
    const resFlush = classifyGeneralMeasurementFittings(flushTopItem, 1000, 1000, CAL_10M, 'm', 'en', 'mm');
    assert.equal(resFlush.reducerCount, 1);
    assert.equal(resFlush.offsetUpCount, 0);
    assert.equal(resFlush.offsetDownCount, 0);
    assert.equal(resFlush.segments[1].fittingLabel, 'Reducer');
    assert.equal(resFlush.segments[1].reducerAlignment, 'FLAT_TOP');

    // Cross-ref flush reducer: S1 600x400 @ BOP 3000 (top=3400) -> S2 400x200 @ TOP 3400 (bottom=3200, top=3400 => flush top!)
    const crossRefFlush: MeasurementItem = {
      ...flushTopItem,
      id: 'dist-cross-ref',
      segmentSpecs: [
        {
          segmentIndex: 0,
          shape: 'RECTANGULAR',
          widthMm: 600,
          heightMm: 400,
          elevationMm: 3000,
          elevationRef: 'BOP',
        },
        {
          segmentIndex: 1,
          shape: 'RECTANGULAR',
          widthMm: 400,
          heightMm: 200,
          elevationMm: 3400,
          elevationRef: 'TOP',
        },
      ],
    };
    const resCross = classifyGeneralMeasurementFittings(crossRefFlush, 1000, 1000, CAL_10M, 'm', 'en', 'mm');
    assert.equal(resCross.reducerCount, 1);
    assert.equal(resCross.offsetUpCount, 0);
    assert.equal(resCross.offsetDownCount, 0);
    assert.equal(resCross.segments[1].fittingLabel, 'Reducer');
    assert.equal(resCross.segments[1].reducerAlignment, 'FLAT_TOP');

    // Custom 90° offset angle on general DISTANCE item increases 3D length linearly (+ depth)
    const offset90Dist: MeasurementItem = {
      id: 'dist-off-90',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.5 }, // 1m + 1m = 2m horiz
        { x: 0.2, y: 0.5 },
        { x: 0.3, y: 0.5 },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: 1,
      segmentSpecs: [
        { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 500, heightMm: 400, elevationMm: 3000 },
        {
          segmentIndex: 1,
          shape: 'RECTANGULAR',
          widthMm: 500,
          heightMm: 400,
          elevationMm: 3500,
          offsetElbowAngleDeg: 90,
        },
      ],
    };
    const sum90 = resolveGeneralMeasurementHvacSummary(offset90Dist, 1000, 1000, CAL_10M, 'm', 'en', 'mm');
    assert.ok(sum90);
    assert.equal(sum90.fittings.segments[1].offsetElbowAngleDeg, 90);
    assert.ok(sum90.fittings.segments[1].fittingInfo.includes('(2×90°)'));
    // Expected length: 1m + (1m + 0.5m) = 2.5m, Perimeter = 1.8m => GI = 4.5 m²
    assert.ok(Math.abs(sum90.giAreaSqM - 4.5) < 0.05);

    // CURVE measurement carrying offset metadata computes 3D slant GI area & 2×angle°
    const curveOffset: MeasurementItem = {
      id: 'curve-off-30',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'CURVE',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.2 + 0.0938, y: 0.2 + 0.0938 },
      ],
      curveMeta: {
        kind: 'ARC',
        lengthIso: (Math.PI / 2) * 0.0938,
        radiusIso: 0.0938,
        sweepDeg: 90,
        ductWidthMm: 500,
      },
      segmentSpecs: [
        {
          segmentIndex: 0,
          shape: 'RECTANGULAR',
          widthMm: 500,
          heightMm: 400,
          offsetDirection: 'RISE',
          offsetDepthMm: 400,
          offsetElbowAngleDeg: 30,
        },
      ],
      label: 'SAD 500x400',
      color: '#00E5FF',
      createdAt: 1,
    };
    const sumCurveOff = resolveGeneralMeasurementHvacSummary(curveOffset, 1000, 1000, CAL_10M, 'm', 'en', 'mm');
    assert.ok(sumCurveOff);
    assert.equal(sumCurveOff.offsetElbowAngleDeg, 30);
    assert.ok((sumCurveOff.offsetSlantLengthMeters ?? 0) > sumCurveOff.lengthMeters);
    assert.ok(Math.abs(sumCurveOff.giAreaSqM - sumCurveOff.offsetSlantLengthMeters! * 1.8) < 0.05);
  });
});


