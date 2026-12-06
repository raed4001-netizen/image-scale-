import test from 'node:test';
import assert from 'node:assert/strict';
import { findMagneticSnap } from '../../utils/snapEngine';
import { MeasurementItem, PageCalibration, PdfVectorSegment } from '../../types/scalemeter';
import {
  buildAngleMeasurement,
  buildAreaDraftMidpointSplit,
  buildAreaMeasurement,
  buildDistanceMeasurement,
  buildNoteMeasurement,
  buildPolylineMeasurement,
  insertPointAtSegmentSplit,
  resolveMeasureHitTargetPrioritized,
  resolveNextMidpointIndexForEditBar,
  shouldCloseAreaDraftOnClick,
  undoLastPlainDraftPoint,
} from './measureHelpers';

test('findMagneticSnap sorts dense 70+ segments by cursor proximity before pairwise crossing check', () => {
  // Place 60 far-away crossing pairs around (0.1, 0.1) and 2 crossing segments right near (0.75, 0.75)
  const segments: PdfVectorSegment[] = [];
  for (let i = 0; i < 60; i++) {
    const offset = (i % 12) * 0.004;
    segments.push({
      p1: { x: 0.05 + offset, y: 0.05 },
      p2: { x: 0.05 + offset, y: 0.2 },
      lengthNorm: 0.15,
    });
    segments.push({
      p1: { x: 0.04, y: 0.06 + (i % 10) * 0.005 },
      p2: { x: 0.2, y: 0.06 + (i % 10) * 0.005 },
      lengthNorm: 0.16,
    });
  }
  // Target crossing at (0.75, 0.75), well beyond index 48 if unsorted!
  segments.push({ p1: { x: 0.7, y: 0.75 }, p2: { x: 0.8, y: 0.75 }, lengthNorm: 0.1 });
  segments.push({ p1: { x: 0.75, y: 0.7 }, p2: { x: 0.75, y: 0.8 }, lengthNorm: 0.1 });

  const snap = findMagneticSnap(
    { x: 0.7505, y: 0.7505 },
    null,
    [],
    undefined,
    segments,
    [], // empty precomputed intersections forces local pairwise crossing
    null,
    1000,
    1000,
    14
  );

  assert.ok(snap, 'expected local crossing snap near cursor');
  assert.equal(snap.kind, 'INTERSECTION');
  assert.ok(Math.abs(snap.point.x - 0.75) < 1e-4);
  assert.ok(Math.abs(snap.point.y - 0.75) < 1e-4);
});

test('findMagneticSnap prioritizes saved measurement vertex over nearby centerline within 9px', () => {
  const meas: MeasurementItem = {
    id: 'm-1',
    projectId: 'p1',
    pageIndex: 0,
    type: 'AREA',
    points: [
      { x: 0.2, y: 0.2 },
      { x: 0.4, y: 0.2 },
      { x: 0.4, y: 0.4 },
    ],
    label: '',
    color: '#34D399',
    strokeWidth: 2,
    createdAt: 1,
  };
  const centerlinePool: PdfVectorSegment[] = [
    // Parallel pair centered at y=0.203 (3px away from vertex (0.2, 0.2) on 1000px page)
    { p1: { x: 0.1, y: 0.193 }, p2: { x: 0.5, y: 0.193 }, lengthNorm: 0.4 },
    { p1: { x: 0.1, y: 0.213 }, p2: { x: 0.5, y: 0.213 }, lengthNorm: 0.4 },
  ];

  const snap = findMagneticSnap(
    { x: 0.201, y: 0.201 }, // 1.4px from vertex
    null,
    [meas],
    undefined,
    centerlinePool,
    [],
    null,
    1000,
    1000,
    14,
    undefined,
    undefined,
    undefined,
    true,
    centerlinePool,
    false
  );

  assert.ok(snap);
  assert.equal(snap.kind, 'VERTEX');
  assert.equal(snap.point.x, 0.2);
  assert.equal(snap.point.y, 0.2);
});

test('findMagneticSnap makes short CAD segment midpoint reachable when cursor is directly on midpoint', () => {
  // Short 18px segment from x=0.500 to x=0.518 at y=0.500 (1000x1000 page)
  // Midpoint is at x=0.509 (9px from corners)
  const segments: PdfVectorSegment[] = [
    { p1: { x: 0.5, y: 0.5 }, p2: { x: 0.518, y: 0.5 }, lengthNorm: 0.018 },
  ];

  const snap = findMagneticSnap(
    { x: 0.509, y: 0.5 },
    null,
    [],
    undefined,
    segments,
    [],
    null,
    1000,
    1000,
    14
  );

  assert.ok(snap);
  assert.equal(snap.kind, 'MIDPOINT');
  assert.ok(Math.abs(snap.point.x - 0.509) < 1e-4);
});

test('resolveMeasureHitTargetPrioritized prefers measurement handle over overlapping calibration endpoint unless SCALE or scale selected', () => {
  const cal: PageCalibration = {
    id: 'cal-1',
    projectId: 'p1',
    pageIndex: 0,
    p1: { x: 0.2, y: 0.2 },
    p2: { x: 0.6, y: 0.2 },
    realLength: 5,
    unit: 'm',
    pageWidthPx: 400,
    pageHeightPx: 400,
    updatedAt: 1,
  };
  const meas: MeasurementItem = {
    id: 'm-overlap',
    projectId: 'p1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.201, y: 0.2 },
      { x: 0.4, y: 0.35 },
    ],
    label: '',
    color: '#00E5FF',
    strokeWidth: 2,
    createdAt: 1,
  };

  // In DISTANCE tool with scale NOT selected, measurement vertex wins
  const hitMeas = resolveMeasureHitTargetPrioritized({
    rawNorm: { x: 0.2005, y: 0.2 },
    pageScreenW: 1000,
    pageScreenH: 1000,
    calibration: cal,
    measurements: [meas],
    activeTool: 'DISTANCE',
    isScaleSelected: false,
    hitTolPx: 14,
    calTolPx: 14,
  });
  assert.deepEqual(hitMeas, {
    kind: 'MEASUREMENT_HANDLE',
    itemId: 'm-overlap',
    pointIndex: 0,
  });

  // In SCALE tool, calibration handle wins
  const hitCal = resolveMeasureHitTargetPrioritized({
    rawNorm: { x: 0.2005, y: 0.2 },
    pageScreenW: 1000,
    pageScreenH: 1000,
    calibration: cal,
    measurements: [meas],
    activeTool: 'SCALE',
    isScaleSelected: false,
    hitTolPx: 14,
    calTolPx: 14,
  });
  assert.deepEqual(hitCal, {
    kind: 'CALIBRATION_HANDLE',
    itemId: 'cal-1',
    pointIndex: 0,
  });
});

test('resolveNextMidpointIndexForEditBar splits AREA closing edge (last -> 0) and clamps open DISTANCE edge', () => {
  const areaClosing = resolveNextMidpointIndexForEditBar('AREA', 3, 4);
  assert.deepEqual(areaClosing, {
    segmentIndex: 3,
    nextVertexIndex: 0,
    insertAtIndex: 4,
  });

  const openEnd = resolveNextMidpointIndexForEditBar('DISTANCE', 3, 4);
  assert.deepEqual(openEnd, {
    segmentIndex: 2,
    nextVertexIndex: 3,
    insertAtIndex: 3,
  });

  const splitPts = insertPointAtSegmentSplit(
    [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
    3,
    { x: 0, y: 0.5 }
  );
  assert.equal(splitPts.insertedIndex, 4);
  assert.equal(splitPts.points.length, 5);
  assert.deepEqual(splitPts.points[4], { x: 0, y: 0.5 });

  const shifted = buildAreaDraftMidpointSplit(
    [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 0.5, y: 0.5 },
    ],
    0,
    { x: 0.25, y: 0 },
    [{ segmentIndex: 1, kind: 'ELBOW_ARC', apex: { x: 0.6, y: 0.25 } }]
  );
  assert.equal(shifted.insertedIndex, 1);
  assert.equal(shifted.segmentCurves[0].segmentIndex, 2);
});

test('undoLastPlainDraftPoint, shouldCloseAreaDraftOnClick, and payload builders work accurately', () => {
  const undoOne = undoLastPlainDraftPoint([
    { x: 0.1, y: 0.1 },
    { x: 0.2, y: 0.2 },
  ]);
  assert.equal(undoOne.nextDraftPoints.length, 1);
  assert.deepEqual(undoOne.nextFocusedVertex, { scope: 'DRAFT', vertexIndex: 0 });

  assert.equal(
    shouldCloseAreaDraftOnClick(
      'AREA',
      [
        { x: 0.1, y: 0.1 },
        { x: 0.5, y: 0.1 },
        { x: 0.5, y: 0.5 },
      ],
      { x: 0.104, y: 0.104 },
      1000,
      1000,
      16
    ),
    true
  );
  assert.equal(
    shouldCloseAreaDraftOnClick(
      'DISTANCE',
      [
        { x: 0.1, y: 0.1 },
        { x: 0.5, y: 0.1 },
        { x: 0.5, y: 0.5 },
      ],
      { x: 0.1, y: 0.1 },
      1000,
      1000,
      16
    ),
    false
  );

  const d = buildDistanceMeasurement({
    projectId: 'p1',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 1, y: 0 },
    color: '#00E5FF',
    strokeWidth: 2,
  });
  assert.equal(d.type, 'DISTANCE');
  assert.equal(d.points.length, 2);

  const poly = buildPolylineMeasurement({
    projectId: 'p1',
    pageIndex: 0,
    points: [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 0.5, y: 0.5 },
    ],
    color: '#00E5FF',
    strokeWidth: 2,
  });
  assert.equal(poly.points.length, 3);

  const ang = buildAngleMeasurement({
    projectId: 'p1',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    vertex: { x: 0.5, y: 0 },
    p2: { x: 0.5, y: 0.5 },
    strokeWidth: 2,
  });
  assert.equal(ang.type, 'ANGLE');
  assert.equal(ang.color, '#FB7185');

  const area = buildAreaMeasurement({
    projectId: 'p1',
    pageIndex: 0,
    points: [
      { x: 0, y: 0 },
      { x: 0.5, y: 0 },
      { x: 0.5, y: 0.5 },
    ],
    strokeWidth: 2,
  });
  assert.equal(area.type, 'AREA');
  assert.equal(area.color, '#34D399');

  const note = buildNoteMeasurement({
    projectId: 'p1',
    pageIndex: 0,
    point: { x: 0.25, y: 0.25 },
    strokeWidth: 2,
  });
  assert.equal(note.type, 'NOTE');
  assert.equal(note.color, '#A78BFA');
});
