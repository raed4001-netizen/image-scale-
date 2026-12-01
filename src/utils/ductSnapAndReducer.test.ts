import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildReducerContinueTransition,
  buildSegmentSpecFromActiveZone,
  createActiveDuctZoneFromMeta,
  findNearestUserVertex,
  hasZoneSizeChanged,
  resolveDoubleWallSegmentStartWidths,
  resolveDuctSnapPolicy,
  resolveInLineReducerSegmentTransition,
} from './ductSnapAndReducer';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import { MeasurementItem } from '../types/scalemeter';

test('resolveDuctSnapPolicy disables all CAD/arc/ortho snapping in FREE mode', () => {
  const policy = resolveDuctSnapPolicy({
    ductSnapMode: 'FREE',
    ductPlacementMode: 'ELBOW_ARC',
    shiftHeld: false,
    globalOrthoEnabled: true,
    pageScreenH: 1800,
    isCoarsePointer: false,
  });

  assert.equal(policy.allowBackgroundCadSnap, false);
  assert.equal(policy.allowUserVertexSnap, false);
  assert.equal(policy.allowCenterlineSnap, false);
  assert.equal(policy.allowCorridorGuide, false);
  assert.equal(policy.allowArcElbowSnap, false);
  assert.equal(policy.useOrtho, false);
});

test('resolveDuctSnapPolicy enables ortho and disables wild background CAD snap in STRAIGHT mode', () => {
  const straightPolicy = resolveDuctSnapPolicy({
    ductSnapMode: 'STRAIGHT',
    ductPlacementMode: 'STRAIGHT',
    shiftHeld: false,
    globalOrthoEnabled: false,
    pageScreenH: 2000,
    isCoarsePointer: false,
  });
  assert.equal(straightPolicy.useOrtho, true);
  assert.equal(straightPolicy.allowBackgroundCadSnap, false);
  assert.equal(straightPolicy.allowCenterlineSnap, false);
  assert.equal(straightPolicy.allowArcElbowSnap, false);
  assert.equal(straightPolicy.allowUserVertexSnap, true);

  const arcPolicy = resolveDuctSnapPolicy({
    ductSnapMode: 'STRAIGHT',
    ductPlacementMode: 'ELBOW_ARC',
    shiftHeld: false,
    globalOrthoEnabled: false,
    pageScreenH: 2000,
    isCoarsePointer: false,
  });
  assert.equal(arcPolicy.allowArcElbowSnap, true);
});

test('resolveDuctSnapPolicy keeps tight screen-pixel bounds in CAD mode and blocks arc hijack on REDUCER/OFFSET', () => {
  const reducerPolicy = resolveDuctSnapPolicy({
    ductSnapMode: 'CAD',
    ductPlacementMode: 'REDUCER',
    shiftHeld: false,
    globalOrthoEnabled: false,
    pageScreenH: 3600,
    isCoarsePointer: false,
  });
  assert.equal(reducerPolicy.allowBackgroundCadSnap, true);
  assert.equal(reducerPolicy.allowArcElbowSnap, false);
  assert.ok(reducerPolicy.centerlineMaxSearchIso < 0.005);
  assert.ok(reducerPolicy.arcMaxDistIso < 0.005);
});

test('findNearestUserVertex snaps only within tight tolerance to user measurements', () => {
  const measurements: MeasurementItem[] = [
    {
      id: 'm-1',
      projectId: 'p1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.5, y: 0.2 },
      ],
      label: 'Run 1',
      color: '#F59E0B',
      createdAt: 1,
    },
  ];
  // 5px away on 1000x1000 viewport -> should snap cleanly
  const hit = findNearestUserVertex({ x: 0.505, y: 0.2 }, measurements, 1000, 1000, 8);
  assert.deepEqual(hit, { x: 0.5, y: 0.2 });

  // 20px away -> should NOT snap
  const miss = findNearestUserVertex({ x: 0.52, y: 0.2 }, measurements, 1000, 1000, 8);
  assert.equal(miss, null);
});

test('buildReducerContinueTransition saves upstream big run with REDUCER tag and continues from last point with new size', () => {
  const res = buildReducerContinueTransition({
    points: [
      { x: 0.1, y: 0.4 },
      { x: 0.4, y: 0.4 },
      { x: 0.45, y: 0.41 },
    ],
    currentMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 1000,
      heightMm: 500,
      elevationMm: 3200,
      elbowRadiusMode: 'CENTERLINE',
    },
    reducerEndMeta: {
      shape: 'RECTANGULAR',
      widthMm: '600',
      heightMm: '400',
    },
    existingEvents: [
      { vertexIndex: 0, fittingType: 'NONE' },
      { vertexIndex: 1, fittingType: 'NONE' },
      { vertexIndex: 2, fittingType: 'NONE' },
    ],
  });

  assert.ok(res);
  assert.deepEqual(res.nextStartPoint, { x: 0.45, y: 0.41 });
  assert.equal(res.upstreamMeta.widthMm, 1000);
  assert.equal(res.upstreamMeta.heightMm, 500);
  const reducerEv = res.upstreamMeta.events.find((ev) => ev.vertexIndex === 2);
  assert.ok(reducerEv);
  assert.equal(reducerEv.fittingType, 'REDUCER');
  assert.equal(reducerEv.endWidthMm, 600);
  assert.equal(reducerEv.endHeightMm, 400);
  assert.equal(reducerEv.connectionSize, '600×400');

  assert.equal(res.nextDraftMeta.widthMm, '600');
  assert.equal(res.nextDraftMeta.heightMm, '400');
  assert.equal(res.nextDraftMeta.elevationMm, '3200');
  assert.equal(res.nextDraftMeta.sizeTagSource, 'MANUAL');
  assert.equal(res.hasExplicitDownstreamSize, true);
  assert.equal(res.downstreamSizeLabel, '600×400');
});

test('buildReducerContinueTransition supports transitioning from rectangular duct to round duct after reducer', () => {
  const res = buildReducerContinueTransition({
    points: [
      { x: 0.2, y: 0.3 },
      { x: 0.5, y: 0.3 },
    ],
    currentMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 800,
      heightMm: 400,
      elevationMm: 3000,
    },
    reducerEndMeta: {
      shape: 'ROUND',
      diameterMm: '350',
    },
    existingEvents: [],
  });

  assert.ok(res);
  assert.equal(res.nextDraftMeta.shape, 'ROUND');
  assert.equal(res.nextDraftMeta.diameterMm, '350');
  assert.equal(res.nextDraftMeta.widthMm, '');
  assert.equal(res.downstreamSizeLabel, 'Ø350');
});

test('in-line Active Zone P2P sequence keeps S1 400x400, tapers S2 400x400->400x300 Reducer, and carries S3 400x300 back to Straight inside AHU', () => {
  const mainFallback = {
    shape: 'RECTANGULAR' as const,
    widthMm: 400,
    heightMm: 400,
    elevationMm: 3200,
  };

  // Step 1: P1 -> P2 uses Active Zone 400x400 and locks S1 (segmentIndex 0)
  const zoneStart = createActiveDuctZoneFromMeta({
    shape: 'RECTANGULAR',
    widthMm: '400',
    heightMm: '400',
    elevationMm: '3200',
  });
  const s1Spec = buildSegmentSpecFromActiveZone(0, zoneStart, mainFallback);
  assert.ok(s1Spec);
  assert.equal(s1Spec.segmentIndex, 0);
  assert.equal(s1Spec.widthMm, 400);
  assert.equal(s1Spec.heightMm, 400);

  // Step 2: P2 -> P3 switches to Reducer 400x300 inside the SAME Main Line "AHU"
  const redRes = resolveInLineReducerSegmentTransition({
    segmentIndex: 1,
    endVertexIndex: 2,
    currentZone: zoneStart,
    reducerEndMeta: {
      shape: 'RECTANGULAR',
      widthMm: '400',
      heightMm: '300',
      diameterMm: '',
    },
    fallbackMeta: mainFallback,
  });

  assert.equal(redRes.nextPlacementMode, 'STRAIGHT');
  assert.equal(redRes.segmentCurve.kind, 'REDUCER');
  assert.equal(redRes.segmentCurve.endWidthMm, 400);
  assert.equal(redRes.segmentCurve.endHeightMm, 300);
  assert.equal(redRes.vertexEvent.fittingType, 'REDUCER');
  assert.equal(redRes.segmentSpec.segmentIndex, 1);
  assert.equal(redRes.segmentSpec.widthMm, 400);
  assert.equal(redRes.segmentSpec.heightMm, 300);
  assert.equal(redRes.nextActiveZone.widthMm, '400');
  assert.equal(redRes.nextActiveZone.heightMm, '300');
  assert.equal(redRes.nextActiveZone.isOverriddenFromMain, true);

  // Step 3: P3 -> P4 places Straight using carried-forward 400x300
  const s3Spec = buildSegmentSpecFromActiveZone(2, redRes.nextActiveZone, mainFallback);
  assert.ok(s3Spec);
  assert.equal(s3Spec.segmentIndex, 2);
  assert.equal(s3Spec.widthMm, 400);
  assert.equal(s3Spec.heightMm, 300);

  // Verify section sizing & tapered GI area across all 3 spans in the single AHU run
  const cal = {
    id: 'cal-1',
    projectId: 'p1',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0.1, y: 0 }, // 0.1 unit on 1000x1000 => 1.0 m -> 1 unit height = 10 m
    realLength: 1,
    unit: 'm' as const,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };
  const points = [
    { x: 0.1, y: 0.5 },
    { x: 0.3, y: 0.5 }, // S1: 2.0 m
    { x: 0.4, y: 0.5 }, // S2: 1.0 m (Reducer)
    { x: 0.7, y: 0.5 }, // S3: 3.0 m (Straight 400x300)
  ];
  const summary = resolveRunSectionsWithElevations(
    points,
    {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      segmentCurves: [redRes.segmentCurve],
      events: [redRes.vertexEvent],
      segments: [s1Spec, redRes.segmentSpec, s3Spec],
    },
    cal,
    1
  );

  assert.equal(summary.sections.length, 3);
  assert.equal(summary.sections[0].sizeText, '400×400');
  assert.equal(summary.sections[1].sizeText, '400×300');
  assert.equal(summary.sections[2].sizeText, '400×300');
  assert.equal(summary.hasSizeChanges, true);

  // Tapered frustum perimeter average on S2: ((1.6 + 1.4) / 2) * 1.0 m = 1.50 m²
  assert.ok(Math.abs(summary.sections[1].surfaceAreaSqM - 1.5) < 0.02);
  // Straight S1: 1.6 * 2.0 = 3.20 m²; Straight S3: 1.4 * 3.0 = 4.20 m²
  assert.ok(Math.abs(summary.sections[0].surfaceAreaSqM - 3.2) < 0.02);
  assert.ok(Math.abs(summary.sections[2].surfaceAreaSqM - 4.2) < 0.02);
});

test('hasZoneSizeChanged detects Active Zone size edits and resolveDoubleWallSegmentStartWidths keeps upstream width before REDUCER taper', () => {
  const prevSpec = {
    segmentIndex: 0,
    shape: 'RECTANGULAR' as const,
    widthMm: 600,
    heightMm: 400,
  };
  const editedZone = {
    name: '',
    shape: 'RECTANGULAR' as const,
    widthMm: '400',
    heightMm: '300',
    diameterMm: '',
    elevationMm: '',
    cfm: '',
    isOverriddenFromMain: true,
  };

  assert.equal(hasZoneSizeChanged(prevSpec, editedZone, { shape: 'RECTANGULAR', widthMm: 600, heightMm: 400 }), true);
  assert.equal(
    hasZoneSizeChanged(prevSpec, { ...editedZone, widthMm: '600', heightMm: '400' }, { shape: 'RECTANGULAR', widthMm: 600, heightMm: 400 }),
    false
  );

  const startWidths = resolveDoubleWallSegmentStartWidths(
    [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 600 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400 },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400 },
    ],
    [{ segmentIndex: 1, kind: 'REDUCER', endWidthMm: 400, endHeightMm: 300 }],
    600
  );
  assert.deepEqual(startWidths, [600, 600, 400]);
});

