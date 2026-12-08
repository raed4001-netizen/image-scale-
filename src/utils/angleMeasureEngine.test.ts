import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBaselineAnglePoints,
  buildProtractorTickSegments,
  findAngleTargetLineAtPoint,
  intersectTwoLinesAsAngle,
  resolveAngleSectorGeometry,
} from './angleMeasureEngine';
import { MeasurementItem, PdfVectorSegment } from '../types/scalemeter';

test('resolveAngleSectorGeometry resolves INTERIOR, REFLEX, and SUPPLEMENT + slope % cleanly', () => {
  const p1 = { x: 0.6, y: 0.5 };
  const vertex = { x: 0.4, y: 0.5 };
  const p2 = { x: 0.4, y: 0.3 };

  const interior = resolveAngleSectorGeometry(p1, vertex, p2, 1, {
    spanMode: 'INTERIOR',
    precisionDecimals: 1,
    showSlopePct: true,
  });
  assert.ok(Math.abs(interior.displayDeg - 90) < 0.01);
  assert.equal(interior.svgLargeArc, 0);
  assert.equal(interior.formattedDeg, '90.0°');
  assert.equal(interior.nearCardinalDeg, 90);

  const reflex = resolveAngleSectorGeometry(p1, vertex, p2, 1, {
    spanMode: 'REFLEX',
    precisionDecimals: 2,
  });
  assert.ok(Math.abs(reflex.displayDeg - 270) < 0.01);
  assert.equal(reflex.svgLargeArc, 1);
  assert.equal(reflex.formattedDeg, '270.00°');
  assert.equal(reflex.nearCardinalDeg, 270);

  // Acute 45° slope test: check slope % = 100%, pitch = 12:12, supplement = 135°
  const pSlope = { x: 0.6, y: 0.3 };
  const slopeGeo = resolveAngleSectorGeometry(p1, vertex, pSlope, 1, {
    spanMode: 'INTERIOR',
    precisionDecimals: 2,
    showSlopePct: true,
  });
  assert.ok(Math.abs(slopeGeo.displayDeg - 45) < 0.01);
  assert.equal(slopeGeo.slopeText, '100%');
  assert.equal(slopeGeo.pitchRatioText, '12:12');

  const suppGeo = resolveAngleSectorGeometry(p1, vertex, pSlope, 1, {
    spanMode: 'SUPPLEMENT',
    precisionDecimals: 1,
  });
  assert.ok(Math.abs(suppGeo.displayDeg - 135) < 0.01);
  assert.equal(suppGeo.formattedDeg, '135.0°');
  assert.ok(Math.abs(suppGeo.effectiveRay1.x - 0.2) < 1e-6);
});

test('intersectTwoLinesAsAngle computes exact intersection corner in clicked quadrant and rejects parallel lines', () => {
  const lineA = { p1: { x: 0.2, y: 0.5 }, p2: { x: 0.6, y: 0.5 } };
  const lineB = { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.2, y: 0.5 } };

  // Non-square page aspect (1600x800 => aspect = 2)
  const hit = intersectTwoLinesAsAngle(
    lineA,
    lineB,
    { x: 0.4, y: 0.5 },
    { x: 0.2, y: 0.3 },
    2
  );
  assert.equal(hit.status, 'OK');
  assert.ok(hit.vertex && Math.abs(hit.vertex.x - 0.2) < 1e-5 && Math.abs(hit.vertex.y - 0.5) < 1e-5);
  assert.ok(Math.abs((hit.interiorDeg ?? 0) - 90) < 0.05);

  // Extended intersection outside both finite segments (gap at corner)
  const wall1 = { p1: { x: 0.3, y: 0.5 }, p2: { x: 0.5, y: 0.5 } };
  const wall2 = { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.2, y: 0.4 } };
  const extHit = intersectTwoLinesAsAngle(
    wall1,
    wall2,
    { x: 0.4, y: 0.5 },
    { x: 0.2, y: 0.3 },
    1
  );
  assert.equal(extHit.status, 'OK');
  assert.ok(
    extHit.vertex &&
      Math.abs(extHit.vertex.x - 0.2) < 1e-5 &&
      Math.abs(extHit.vertex.y - 0.5) < 1e-5
  );
  assert.ok(Math.abs((extHit.interiorDeg ?? 0) - 90) < 0.05);

  // Parallel lines rejected cleanly
  const parallel = intersectTwoLinesAsAngle(
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.5, y: 0.2 } },
    { p1: { x: 0.1, y: 0.4 }, p2: { x: 0.5, y: 0.4 } },
    { x: 0.3, y: 0.2 },
    { x: 0.3, y: 0.4 },
    1
  );
  assert.equal(parallel.status, 'PARALLEL');
});

test('buildBaselineAnglePoints measures acute angle from H or V accurately across aspect ratios', () => {
  // Horizontal delta 0.2 in norm with aspect 2 => 0.4 isoX; Vertical delta -0.4 isoY => exact 45° slope
  const hPts = buildBaselineAnglePoints({ x: 0.3, y: 0.6 }, { x: 0.5, y: 0.2 }, 'H', 2);
  const hDeg = resolveAngleSectorGeometry(hPts.p1, hPts.vertex, hPts.p2, 2).interiorDeg;
  assert.ok(Math.abs(hDeg - 45) < 0.05);

  const vPts = buildBaselineAnglePoints({ x: 0.3, y: 0.6 }, { x: 0.5, y: 0.2 }, 'V', 2);
  const vDeg = resolveAngleSectorGeometry(vPts.p1, vPts.vertex, vPts.p2, 2).interiorDeg;
  assert.ok(Math.abs(vDeg - 45) < 0.05);
});

test('findAngleTargetLineAtPoint ignores border grids & noisy layers and picks real CAD / measurement edges', () => {
  const vectorSegments: PdfVectorSegment[] = [
    // Background border grid line spanning 90% width
    { p1: { x: 0.05, y: 0.5 }, p2: { x: 0.95, y: 0.5 }, lengthNorm: 0.9, layerIndex: 0 },
    // Noisy grid/anno layer line
    { p1: { x: 0.2, y: 0.49 }, p2: { x: 0.5, y: 0.49 }, lengthNorm: 0.3, layerIndex: 1 },
    // Valid duct/wall CAD edge
    { p1: { x: 0.25, y: 0.48 }, p2: { x: 0.55, y: 0.48 }, lengthNorm: 0.3, layerIndex: 2 },
  ];
  const saved: MeasurementItem[] = [
    {
      id: 'm1',
      projectId: 'p1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.6, y: 0.2 },
        { x: 0.7, y: 0.4 },
      ],
      label: 'Branch',
      color: '#00E5FF',
      strokeWidth: 2,
      createdAt: 1,
    },
  ];

  const pickedCad = findAngleTargetLineAtPoint({
    cursorNorm: { x: 0.4, y: 0.482 },
    vectorSegments,
    layers: [
      { index: 0, name: 'M-HVAC-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 1 },
      { index: 1, name: 'A-GRID-AXIS', color: '#64748B', defaultVisible: true, entityCount: 1 },
      { index: 2, name: 'M-SUPPLY', color: '#00E5FF', defaultVisible: true, entityCount: 1 },
    ],
    savedMeasurements: saved,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
  });
  assert.ok(pickedCad);
  assert.equal(pickedCad.sourceKind, 'CAD_SEGMENT');
  assert.equal(pickedCad.layerIndex, 2);

  const pickedSaved = findAngleTargetLineAtPoint({
    cursorNorm: { x: 0.65, y: 0.3 },
    vectorSegments,
    savedMeasurements: saved,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
  });
  assert.ok(pickedSaved);
  assert.equal(pickedSaved.sourceKind, 'MEASUREMENT_EDGE');
  assert.equal(pickedSaved.label, 'Branch');

  const ticks = buildProtractorTickSegments({
    vx: 200,
    vy: 200,
    radiusPx: 42,
    startAngleRad: 0,
    sweepAngleRad: Math.PI / 2,
  });
  assert.ok(ticks.length > 10);
});
