import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCalloutToActiveDuctZone,
  buildReducerContinueTransition,
  buildSegmentSpecFromActiveZone,
  computeElevationTriad,
  createActiveDuctZoneFromMeta,
  findNearestUserVertex,
  formatMmForUnit,
  hasZoneSizeChanged,
  inferReducerAlignmentFromLevels,
  overlayLiveMainDraftMetaOnDuctMeta,
  parseDisplayDimToMm,
  propagateElevationAcrossReducer,
  propagateMainDuctSizeToSegments,
  reconcileDuctRunTransitions,
  resolveDoubleWallSegmentStartWidths,
  resolveDoubleWallSegmentStartWidthsFromMeta,
  resolveDuctCalloutTargetAction,
  resolveDuctSnapPolicy,
  resolveInLineReducerSegmentTransition,
  shouldPreferPreviousBridgeReducerOverCurrentSegment,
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

test('formatMmForUnit and parseDisplayDimToMm roundtrip cm/mm cleanly including decimals and negatives', () => {
  assert.equal(formatMmForUnit(400, 'cm'), '40');
  assert.equal(formatMmForUnit(25, 'cm'), '2.5');
  assert.equal(formatMmForUnit(-200, 'cm'), '-20');
  assert.equal(formatMmForUnit(400, 'mm'), '400');

  assert.equal(parseDisplayDimToMm('40', 'cm'), 400);
  assert.equal(parseDisplayDimToMm('2.5', 'cm'), 25);
  assert.equal(parseDisplayDimToMm('-20', 'cm', true), -200);
  assert.equal(parseDisplayDimToMm('0', 'cm', false), undefined);
  assert.equal(parseDisplayDimToMm('0', 'cm', true), 0);
  assert.equal(parseDisplayDimToMm('350', 'mm'), 350);
});

test('computeElevationTriad and propagateElevationAcrossReducer compute Middle, Flat Top, and Flat Bottom triads', () => {
  const upTriad = computeElevationTriad(3000, 'CL', 400);
  assert.deepEqual(upTriad, { bopMm: 2800, clMm: 3000, topMm: 3200 });

  const bopTriad = computeElevationTriad(2800, 'BOP', 400);
  assert.deepEqual(bopTriad, { bopMm: 2800, clMm: 3000, topMm: 3200 });

  const topTriad = computeElevationTriad(3200, 'TOP', 400);
  assert.deepEqual(topTriad, { bopMm: 2800, clMm: 3000, topMm: 3200 });

  // Reducing 400h -> 300h with FLAT_TOP preserves TOP = 3200 => CL = 3050, BOP = 2900
  const flatTopNext = propagateElevationAcrossReducer(upTriad, 300, 'FLAT_TOP');
  assert.deepEqual(flatTopNext, { topMm: 3200, clMm: 3050, bopMm: 2900 });

  // Reducing 400h -> 300h with FLAT_BOTTOM preserves BOP = 2800 => CL = 2950, TOP = 3100
  const flatBottomNext = propagateElevationAcrossReducer(upTriad, 300, 'FLAT_BOTTOM');
  assert.deepEqual(flatBottomNext, { bopMm: 2800, clMm: 2950, topMm: 3100 });

  // Concentric MIDDLE preserves CL = 3000 => BOP = 2850, TOP = 3150
  const middleNext = propagateElevationAcrossReducer(upTriad, 300, 'MIDDLE');
  assert.deepEqual(middleNext, { bopMm: 2850, clMm: 3000, topMm: 3150 });
});

test('reconcileDuctRunTransitions performs two-way Reducer sync and Flat Top level shift across P1->P2->P3->P4', () => {
  // Backward sync: P1->P2 = 400x400, P2->P3 = REDUCER, user sets P3->P4 = 400x300
  const backward = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      elevationMm: 3000,
      elevationRef: 'CL',
    },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400, elevationMm: 3000 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400 },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300 },
    ],
    segmentCurves: [{ segmentIndex: 1, kind: 'REDUCER', endWidthMm: 400, endHeightMm: 400 }],
    events: [{ vertexIndex: 2, segmentIndex: 1, fittingType: 'REDUCER' }],
    trigger: { kind: 'SEGMENT_SIZE', segmentIndex: 2 },
  });

  const redCurve = backward.segmentCurves.find((c) => c.segmentIndex === 1);
  const redSpec = backward.segments.find((s) => s.segmentIndex === 1);
  const redEv = backward.events.find((e) => e.vertexIndex === 2);
  assert.equal(redCurve?.endWidthMm, 400);
  assert.equal(redCurve?.endHeightMm, 300);
  assert.equal(redSpec?.widthMm, 400);
  assert.equal(redSpec?.heightMm, 300);
  assert.equal(redEv?.connectionSize, '400×300');

  // Forward sync: changing REDUCER segment 1 alignment to FLAT_TOP updates segment 2 CL to 3050 (TOP=3200 preserved)
  const forwardAlign = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      elevationMm: 3000,
      elevationRef: 'CL',
    },
    segments: backward.segments.map((s) =>
      s.segmentIndex === 1 ? { ...s, reducerAlignment: 'FLAT_TOP' as const } : s
    ),
    segmentCurves: backward.segmentCurves,
    events: backward.events,
    trigger: { kind: 'SEGMENT_ALIGNMENT', segmentIndex: 1 },
  });

  const seg2After = forwardAlign.segments.find((s) => s.segmentIndex === 2);
  const curveAfter = forwardAlign.segmentCurves.find((c) => c.segmentIndex === 1);
  assert.equal(curveAfter?.reducerAlignment, 'FLAT_TOP');
  assert.equal(seg2After?.widthMm, 400);
  assert.equal(seg2After?.heightMm, 300);
  assert.equal(seg2After?.elevationMm, 3050);
});

test('reconcileDuctRunTransitions derives and clears vertical OFFSET drop/rise between differing levels and supports forward depth edits', () => {
  // P1->P2 at EL 300mm (30cm), P2->P3 is OFFSET, P3->P4 at EL 200mm (20cm) => 100mm DROP
  const derivedDrop = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      elevationMm: 300,
      elevationRef: 'CL',
    },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400, elevationMm: 300 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400 },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400, elevationMm: 200 },
    ],
    segmentCurves: [],
    events: [],
    trigger: { kind: 'OFFSET_TOGGLE', segmentIndex: 1 },
  });

  const offCurve = derivedDrop.segmentCurves.find((c) => c.segmentIndex === 1);
  const offSpec = derivedDrop.segments.find((s) => s.segmentIndex === 1);
  const offEv = derivedDrop.events.find((e) => e.vertexIndex === 2);
  assert.equal(offCurve?.kind, 'OFFSET');
  assert.equal(offCurve?.offsetDepthMm, 100);
  assert.equal(offCurve?.offsetDirection, 'DROP');
  assert.equal(offCurve?.offsetElbowAngleDeg, 45);
  assert.equal(offSpec?.offsetDepthMm, 100);
  assert.equal(offSpec?.offsetDirection, 'DROP');
  assert.equal(offEv?.fittingType, 'OFFSET');
  assert.equal(offEv?.offsetDepthMm, 100);

  // Setting P3->P4 back to 300mm (matching P1->P2) clears derived depth and reverts to LATERAL
  const clearedEqual = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      elevationMm: 300,
      elevationRef: 'CL',
    },
    segments: derivedDrop.segments.map((s) =>
      s.segmentIndex === 2 ? { ...s, elevationMm: 300 } : s
    ),
    segmentCurves: derivedDrop.segmentCurves,
    events: derivedDrop.events,
    trigger: { kind: 'SEGMENT_EL', segmentIndex: 2 },
  });

  const clearedCurve = clearedEqual.segmentCurves.find((c) => c.segmentIndex === 1);
  const clearedSpec = clearedEqual.segments.find((s) => s.segmentIndex === 1);
  assert.equal(clearedCurve?.offsetDepthMm, undefined);
  assert.equal(clearedCurve?.offsetDirection, 'LATERAL');
  assert.equal(clearedSpec?.offsetDepthMm, undefined);
  assert.equal(clearedSpec?.offsetDirection, 'LATERAL');

  // Forward sync: editing offset depth = 150mm RISE on P2->P3 updates P3->P4 elevationMm from 300 -> 450
  const forwardOffset = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      elevationMm: 300,
      elevationRef: 'CL',
    },
    segments: clearedEqual.segments.map((s) =>
      s.segmentIndex === 1
        ? { ...s, offsetDepthMm: 150, offsetDirection: 'RISE' as const }
        : s
    ),
    segmentCurves: clearedEqual.segmentCurves,
    events: clearedEqual.events,
    trigger: { kind: 'OFFSET_DEPTH', segmentIndex: 1 },
  });

  const downAfterOffset = forwardOffset.segments.find((s) => s.segmentIndex === 2);
  assert.equal(downAfterOffset?.elevationMm, 450);
});

test('reconcileDuctRunTransitions auto-promotes unmarked P2-P3 to REDUCER when P1-P2 and P3-P4 sizes differ, and auto-reverts when sizes match again', () => {
  // User drew P1-P2 (400x400), P2-P3 (left unmarked/inherited 400x400), P3-P4 (400x300)
  const promoted = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      elevationMm: 3000,
    },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400 },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300 },
    ],
    segmentCurves: [],
    events: [],
    segmentLengthsMeters: [3.0, 1.2, 3.0],
    trigger: { kind: 'SEGMENT_SPEC', segmentIndex: 2 },
  });

  assert.equal(promoted.autoPromotedTransitions.length, 1);
  assert.equal(promoted.autoPromotedTransitions[0].segmentIndex, 1);
  assert.equal(promoted.autoPromotedTransitions[0].kind, 'REDUCER');
  assert.equal(promoted.autoPromotedTransitions[0].fromSize, '400×400');
  assert.equal(promoted.autoPromotedTransitions[0].toSize, '400×300');

  const redCurve = promoted.segmentCurves.find((c) => c.segmentIndex === 1);
  const redSpec = promoted.segments.find((s) => s.segmentIndex === 1);
  const redEv = promoted.events.find((e) => e.vertexIndex === 2);
  assert.equal(redCurve?.kind, 'REDUCER');
  assert.equal(redCurve?.endWidthMm, 400);
  assert.equal(redCurve?.endHeightMm, 300);
  assert.equal(redSpec?.autoDetectedKind, 'REDUCER');
  assert.equal(redEv?.fittingType, 'REDUCER');
  assert.equal(redEv?.connectionSize, '400×300');

  // If user edits P3-P4 back to 400x400, auto-detected P2-P3 reducer cleanly reverts to Straight
  const reverted = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      elevationMm: 3000,
    },
    segments: promoted.segments.map((s) =>
      s.segmentIndex === 2 ? { ...s, widthMm: 400, heightMm: 400 } : s
    ),
    segmentCurves: promoted.segmentCurves,
    events: promoted.events,
    trigger: { kind: 'SEGMENT_SIZE', segmentIndex: 2 },
  });
  assert.equal(reverted.segmentCurves.some((c) => c.segmentIndex === 1 && c.kind === 'REDUCER'), false);
  assert.equal(reverted.segments.find((s) => s.segmentIndex === 1)?.autoDetectedKind, undefined);

  // Manual STRAIGHT_TOGGLE locks P2-P3 against re-promotion even if sizes differ
  const locked = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: { shape: 'RECTANGULAR', widthMm: 400, heightMm: 400 },
    segments: promoted.segments,
    segmentCurves: promoted.segmentCurves,
    events: promoted.events,
    trigger: { kind: 'STRAIGHT_TOGGLE', segmentIndex: 1 },
  });
  assert.equal(locked.segmentCurves.some((c) => c.segmentIndex === 1), false);
  assert.equal(locked.segments.find((s) => s.segmentIndex === 1)?.manualStraightLock, true);

  const staysStraight = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: { shape: 'RECTANGULAR', widthMm: 400, heightMm: 400 },
    segments: locked.segments.map((s) =>
      s.segmentIndex === 2 ? { ...s, widthMm: 350, heightMm: 250 } : s
    ),
    segmentCurves: locked.segmentCurves,
    events: locked.events,
    trigger: { kind: 'SEGMENT_SIZE', segmentIndex: 2 },
  });
  assert.equal(staysStraight.segmentCurves.some((c) => c.segmentIndex === 1 && c.kind === 'REDUCER'), false);
});

test('reconcileDuctRunTransitions auto-promotes short P2-P3 span to OFFSET on level change without misclassifying long spans', () => {
  // Short 0.8m bridge between EL 300mm and EL 200mm => auto-OFFSET 100mm DROP
  const shortAutoOffset = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      elevationMm: 300,
    },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400, elevationMm: 300 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400 },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400, elevationMm: 200 },
    ],
    segmentCurves: [],
    events: [],
    segmentLengthsMeters: [3.2, 0.8, 2.8],
    trigger: { kind: 'SEGMENT_EL', segmentIndex: 2 },
  });

  assert.equal(shortAutoOffset.autoPromotedTransitions.length, 1);
  assert.equal(shortAutoOffset.autoPromotedTransitions[0].kind, 'OFFSET');
  assert.equal(shortAutoOffset.autoPromotedTransitions[0].offsetDepthMm, 100);
  assert.equal(shortAutoOffset.autoPromotedTransitions[0].offsetDirection, 'DROP');
  assert.equal(shortAutoOffset.segmentCurves.find((c) => c.segmentIndex === 1)?.kind, 'OFFSET');
  assert.equal(shortAutoOffset.segments.find((s) => s.segmentIndex === 1)?.autoDetectedKind, 'OFFSET');

  // Long 4.0m middle span between EL 300mm and EL 200mm should NOT become a slanted offset
  const longSpanNoOffset = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 400,
      elevationMm: 300,
    },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400, elevationMm: 300 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400 },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400, elevationMm: 200 },
    ],
    segmentCurves: [],
    events: [],
    segmentLengthsMeters: [3.2, 4.0, 2.8],
    trigger: { kind: 'SEGMENT_EL', segmentIndex: 2 },
  });

  assert.equal(longSpanNoOffset.autoPromotedTransitions.length, 0);
  assert.equal(longSpanNoOffset.segmentCurves.some((c) => c.segmentIndex === 1 && c.kind === 'OFFSET'), false);
});

test('propagateMainDuctSizeToSegments updates uniform main segments & switches shapes while preserving reducer branches', () => {
  const prevSegs = [
    { segmentIndex: 0, shape: 'RECTANGULAR' as const, widthMm: 400, heightMm: 300, elevationMm: 3000 },
    {
      segmentIndex: 1,
      shape: 'RECTANGULAR' as const,
      widthMm: 300,
      heightMm: 250,
      autoDetectedKind: 'REDUCER' as const,
      reducerAlignment: 'MIDDLE' as const,
    },
    { segmentIndex: 2, shape: 'RECTANGULAR' as const, widthMm: 300, heightMm: 250, elevationMm: 3000 },
  ];

  // Expand Main Line 400x300 -> 1200x400: seg 0 updates, REDUCER seg 1 and 300x250 branch seg 2 stay intact
  const expanded = propagateMainDuctSizeToSegments(
    prevSegs,
    { shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3000 },
    { shape: 'RECTANGULAR', widthMm: 1200, heightMm: 400, elevationMm: 3200 },
    { forceFirstSegment: true }
  );
  assert.equal(expanded[0].widthMm, 1200);
  assert.equal(expanded[0].heightMm, 400);
  assert.equal(expanded[0].elevationMm, 3200);
  assert.equal(expanded[1].widthMm, 300);
  assert.equal(expanded[2].widthMm, 300);

  // Switch RECTANGULAR -> ROUND Ø600
  const roundSwitched = propagateMainDuctSizeToSegments(
    [{ segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 1200, heightMm: 400 }],
    { shape: 'RECTANGULAR', widthMm: 1200, heightMm: 400 },
    { shape: 'ROUND', diameterMm: 600 },
    { forceFirstSegment: true }
  );
  assert.equal(roundSwitched[0].shape, 'ROUND');
  assert.equal(roundSwitched[0].diameterMm, 600);
  assert.equal(roundSwitched[0].widthMm, undefined);
  assert.equal(roundSwitched[0].heightMm, undefined);

  // Live editing overlay keeps savedMeta immutable while updating live segments and shape
  const live = overlayLiveMainDraftMetaOnDuctMeta(
    {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 300,
      events: [],
      segments: [{ segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300 }],
    },
    { shape: 'RECTANGULAR', widthMm: 1000, heightMm: 500 }
  );
  assert.equal(live.widthMm, 1000);
  assert.equal(live.heightMm, 500);
  assert.equal(live.segments?.[0].widthMm, 1000);
  assert.equal(live.segments?.[0].heightMm, 500);
});

test('overlayLiveMainDraftMetaOnDuctMeta clears emptied optional fields while preserving omitted ones', () => {
  const saved = {
    system: 'SUPPLY' as const,
    shape: 'RECTANGULAR' as const,
    widthMm: 800,
    heightMm: 400,
    elevationMm: 3200,
    cfm: 2400,
    mainLineName: 'AHU-1 SA',
    notes: 'Old callout text',
    events: [],
    segments: [{ segmentIndex: 0, shape: 'RECTANGULAR' as const, widthMm: 800, heightMm: 400, elevationMm: 3200, cfm: 2400 }],
  };

  // Omitted cfm & notes remain intact
  const partialUpdate = overlayLiveMainDraftMetaOnDuctMeta(saved, {
    shape: 'ROUND',
    diameterMm: 500,
  });
  assert.equal(partialUpdate.shape, 'ROUND');
  assert.equal(partialUpdate.diameterMm, 500);
  assert.equal(partialUpdate.widthMm, undefined);
  assert.equal(partialUpdate.cfm, 2400);
  assert.equal(partialUpdate.notes, 'Old callout text');
  assert.equal(partialUpdate.mainLineName, 'AHU-1 SA');

  // Explicitly emptied fields clear cleanly
  const cleared = overlayLiveMainDraftMetaOnDuctMeta(saved, {
    shape: 'RECTANGULAR',
    widthMm: 800,
    heightMm: 400,
    elevationMm: undefined,
    cfm: undefined,
    mainLineName: '',
    notes: '',
  });
  assert.equal(cleared.elevationMm, undefined);
  assert.equal(cleared.cfm, undefined);
  assert.equal(cleared.mainLineName, undefined);
  assert.equal(cleared.notes, undefined);
  assert.equal(cleared.segments?.[0].cfm, undefined);
  assert.equal(cleared.segments?.[0].elevationMm, undefined);
});

test('resolveDuctCalloutTargetAction routes start, mid-run forward zone, and saved-run editing cleanly', () => {
  // Start of run (< 2 points) -> INITIAL_MAIN_LINE
  assert.deepEqual(
    resolveDuctCalloutTargetAction({
      targetMode: 'DRAFT_MAIN',
      focusedSegmentIndex: null,
      isEditingExisting: false,
      activePointCount: 0,
    }),
    { kind: 'INITIAL_MAIN_LINE' }
  );
  assert.deepEqual(
    resolveDuctCalloutTargetAction({
      targetMode: 'DRAFT_MAIN',
      focusedSegmentIndex: null,
      isEditingExisting: false,
      activePointCount: 1,
    }),
    { kind: 'INITIAL_MAIN_LINE' }
  );

  // Mid-run (>= 2 points, no segment selected) -> FORWARD_ACTIVE_ZONE (never mutates earlier segments)
  assert.deepEqual(
    resolveDuctCalloutTargetAction({
      targetMode: 'DRAFT_MAIN',
      focusedSegmentIndex: null,
      isEditingExisting: false,
      activePointCount: 3,
    }),
    { kind: 'FORWARD_ACTIVE_ZONE' }
  );

  // Explicit focused segment -> DRAFT_SEGMENT
  assert.deepEqual(
    resolveDuctCalloutTargetAction({
      targetMode: 'DRAFT_MAIN',
      focusedSegmentIndex: 1,
      isEditingExisting: false,
      activePointCount: 4,
    }),
    { kind: 'DRAFT_SEGMENT', segIdx: 1 }
  );

  // Editing saved run with multiple segments and no anchor -> REQUIRE_SEGMENT_SELECTION
  assert.deepEqual(
    resolveDuctCalloutTargetAction({
      targetMode: 'DRAFT_MAIN',
      focusedSegmentIndex: null,
      isEditingExisting: true,
      activePointCount: 4,
    }),
    { kind: 'REQUIRE_SEGMENT_SELECTION' }
  );

  // Editing saved run with anchor near seg 1 -> targets ONLY seg 1
  assert.deepEqual(
    resolveDuctCalloutTargetAction({
      targetMode: 'DRAFT_MAIN',
      focusedSegmentIndex: null,
      isEditingExisting: true,
      activePointCount: 4,
      anchorPoint: { x: 0.45, y: 0.5 },
      activeDuctPoints: [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.2 },
        { x: 0.45, y: 0.6 },
        { x: 0.8, y: 0.6 },
      ],
      aspectRatio: 1,
    }),
    { kind: 'DRAFT_SEGMENT', segIdx: 1 }
  );
});

test('applyCalloutToActiveDuctZone applies new size, level, cfm, and info forward only until changed again', () => {
  const mainMeta = {
    shape: 'RECTANGULAR' as const,
    widthMm: 600,
    heightMm: 400,
    elevationMm: 3000,
    elevationRef: 'CL' as const,
    cfm: 1200,
  };

  // Initial zone for P1->P2
  const zone0 = createActiveDuctZoneFromMeta(mainMeta);
  const seg0 = buildSegmentSpecFromActiveZone(0, zone0, mainMeta);
  assert.ok(seg0);
  assert.equal(seg0.widthMm, 600);
  assert.equal(seg0.heightMm, 400);
  assert.equal(seg0.elevationMm, 3000);
  assert.equal(seg0.cfm, 1200);

  // Mid-run arrow pick #2 at P2: 400x300, EL +3400, 800 CFM, info
  const link2 = {
    tagAnchor: { x: 0.5, y: 0.25 },
    ductAttachPoint: { x: 0.45, y: 0.3 },
    rawTagText: '400x300 +3400 800CFM',
  };
  const zoneAfterPick2 = applyCalloutToActiveDuctZone(
    zone0,
    {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 300,
      elevationMm: 3400,
      cfm: 800,
      info: '400x300 · EL +3400 · 800 CFM',
    },
    { markOverridden: true, source: 'CAD', leaderLink: link2 }
  );
  assert.equal(zoneAfterPick2.isOverriddenFromMain, true);
  assert.equal(zoneAfterPick2.widthMm, '400');
  assert.equal(zoneAfterPick2.heightMm, '300');
  assert.equal(zoneAfterPick2.elevationMm, '3400');
  assert.equal(zoneAfterPick2.cfm, '800');
  assert.equal(zoneAfterPick2.info, '400x300 · EL +3400 · 800 CFM');
  assert.equal(hasZoneSizeChanged(seg0, zoneAfterPick2, mainMeta), true);

  // seg0 remains completely locked at 600x400 / +3000 / 1200 CFM
  assert.equal(seg0.widthMm, 600);
  assert.equal(seg0.elevationMm, 3000);
  assert.equal(seg0.cfm, 1200);

  // Placing P3 triggers in-line REDUCER P2->P3 and carries forward specs to P3->P4
  const transition1 = resolveInLineReducerSegmentTransition({
    segmentIndex: 1,
    endVertexIndex: 2,
    currentZone: zoneAfterPick2,
    prevSegmentSpec: seg0,
    fallbackMeta: mainMeta,
  });
  assert.equal(transition1.segmentCurve.kind, 'REDUCER');
  assert.equal(transition1.segmentSpec.widthMm, 400);
  assert.equal(transition1.segmentSpec.heightMm, 300);
  assert.equal(transition1.segmentSpec.elevationMm, 3400);
  assert.equal(transition1.segmentSpec.cfm, 800);
  assert.equal(transition1.segmentSpec.info, '400x300 · EL +3400 · 800 CFM');
  assert.equal(transition1.segmentSpec.source, 'CAD');

  // P3->P4 continues with pick #2 specs until changed again
  const seg2 = buildSegmentSpecFromActiveZone(2, transition1.nextActiveZone, mainMeta);
  assert.ok(seg2);
  assert.equal(seg2.widthMm, 400);
  assert.equal(seg2.heightMm, 300);
  assert.equal(seg2.elevationMm, 3400);
  assert.equal(seg2.cfm, 800);
  assert.equal(seg2.info, '400x300 · EL +3400 · 800 CFM');

  // Mid-run arrow pick #3 switches to ROUND Ø250 at EL +2900 -> clears old rect dims & info
  const zoneAfterPick3 = applyCalloutToActiveDuctZone(
    transition1.nextActiveZone,
    {
      shape: 'ROUND',
      diameterMm: 250,
      elevationMm: 2900,
      info: 'Ø250 · EL +2900',
    },
    { markOverridden: true, source: 'AI' }
  );
  assert.equal(zoneAfterPick3.shape, 'ROUND');
  assert.equal(zoneAfterPick3.diameterMm, '250');
  assert.equal(zoneAfterPick3.widthMm, '');
  assert.equal(zoneAfterPick3.heightMm, '');
  assert.equal(zoneAfterPick3.elevationMm, '2900');
  assert.equal(zoneAfterPick3.info, 'Ø250 · EL +2900');
  assert.equal(zoneAfterPick3.source, 'AI');

  const seg3 = buildSegmentSpecFromActiveZone(3, zoneAfterPick3, mainMeta);
  assert.ok(seg3);
  assert.equal(seg3.shape, 'ROUND');
  assert.equal(seg3.diameterMm, 250);
  assert.equal(seg3.widthMm, undefined);
  assert.equal(seg3.elevationMm, 2900);
  assert.equal(seg3.source, 'AI');
  // Earlier segments still completely intact
  assert.equal(seg0.widthMm, 600);
  assert.equal(seg2.widthMm, 400);
});

test('inferReducerAlignmentFromLevels infers FLAT_TOP, FLAT_BOTTOM, or MIDDLE from upstream vs downstream elevation difference', () => {
  // Upstream 600x400 at CL 3200 => BOP 3000, CL 3200, TOP 3400
  const upTriad = computeElevationTriad(3200, 'CL', 400);

  // Reducing 400h -> 200h with CL 3300 keeps TOP=3400 flat => FLAT_TOP
  assert.equal(
    inferReducerAlignmentFromLevels({
      upTriad,
      upVertH: 400,
      downElevationMm: 3300,
      downElevationRef: 'CL',
      downVertH: 200,
    }),
    'FLAT_TOP'
  );

  // Reducing 400h -> 200h with CL 3100 keeps BOP=3000 flat => FLAT_BOTTOM
  assert.equal(
    inferReducerAlignmentFromLevels({
      upTriad,
      upVertH: 400,
      downElevationMm: 3100,
      downElevationRef: 'CL',
      downVertH: 200,
    }),
    'FLAT_BOTTOM'
  );

  // Same CL 3200 => MIDDLE
  assert.equal(
    inferReducerAlignmentFromLevels({
      upTriad,
      upVertH: 400,
      downElevationMm: 3200,
      downElevationRef: 'CL',
      downVertH: 200,
    }),
    'MIDDLE'
  );

  // Using TOP ref anchored at 3400 => FLAT_TOP automatically
  assert.equal(
    inferReducerAlignmentFromLevels({
      upTriad,
      upVertH: 400,
      downElevationMm: 3400,
      downElevationRef: 'TOP',
      downVertH: 200,
    }),
    'FLAT_TOP'
  );

  // Horizontal-only size change (400h -> 400h) stays MIDDLE
  assert.equal(
    inferReducerAlignmentFromLevels({
      upTriad,
      upVertH: 400,
      downElevationMm: 3200,
      downElevationRef: 'TOP',
      downVertH: 400,
    }),
    'MIDDLE'
  );
});

test('shouldPreferPreviousBridgeReducerOverCurrentSegment handles mobile calibrated and uncalibrated P1->P2->P3->P4 spans', () => {
  // Uncalibrated mobile drawing: P1-P2 (0.30), P2-P3 bridge (0.12), P3-P4 (0.30) => prefer promoting P2-P3
  assert.equal(
    shouldPreferPreviousBridgeReducerOverCurrentSegment({
      pointCount: 3,
      prevSegLengthMeters: undefined,
      prevSegLengthIso: 0.12,
      prevPrevSegLengthIso: 0.30,
      currentSegLengthIso: 0.30,
      prevWasReducer: false,
    }),
    true
  );

  // Calibrated coarse mobile span of 2.1m between 5m runs => prefer P2-P3 bridge reducer
  assert.equal(
    shouldPreferPreviousBridgeReducerOverCurrentSegment({
      pointCount: 3,
      prevSegLengthMeters: 2.1,
      prevSegLengthIso: 0.15,
      prevPrevSegLengthIso: 0.35,
      currentSegLengthIso: 0.35,
      prevWasReducer: false,
    }),
    true
  );

  // Already a reducer or manually locked straight => do NOT hijack
  assert.equal(
    shouldPreferPreviousBridgeReducerOverCurrentSegment({
      pointCount: 3,
      prevSegLengthMeters: 1.0,
      prevSegLengthIso: 0.08,
      prevPrevSegLengthIso: 0.3,
      currentSegLengthIso: 0.3,
      prevWasReducer: false,
      prevSegManualStraightLock: true,
    }),
    false
  );
});

test('reconcileDuctRunTransitions auto-infers FLAT_TOP / FLAT_BOTTOM on P2-P3 reducer when P3-P4 elevation matches TOP or BOP', () => {
  const promotedFlatBottom = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 600,
      heightMm: 400,
      elevationMm: 3200,
      elevationRef: 'CL',
    },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400, elevationMm: 3200 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400 },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 200, elevationMm: 3100 },
    ],
    segmentCurves: [],
    events: [],
    trigger: { kind: 'SEGMENT_SPEC', segmentIndex: 2 },
  });

  const redCurve = promotedFlatBottom.segmentCurves.find((c) => c.segmentIndex === 1);
  assert.equal(redCurve?.kind, 'REDUCER');
  assert.equal(redCurve?.reducerAlignment, 'FLAT_BOTTOM');

  // Changing P3-P4 elevation to CL 3300 (same TOP 3400) updates P2-P3 reducer to FLAT_TOP
  const updatedToFlatTop = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 600,
      heightMm: 400,
      elevationMm: 3200,
      elevationRef: 'CL',
    },
    segments: promotedFlatBottom.segments.map((s) =>
      s.segmentIndex === 2 ? { ...s, elevationMm: 3300 } : s
    ),
    segmentCurves: promotedFlatBottom.segmentCurves,
    events: promotedFlatBottom.events,
    trigger: { kind: 'SEGMENT_EL', segmentIndex: 2 },
  });
  assert.equal(
    updatedToFlatTop.segmentCurves.find((c) => c.segmentIndex === 1)?.reducerAlignment,
    'FLAT_TOP'
  );
});

test('reconcileDuctRunTransitions auto-promotes P2-P3 to REDUCER between differing P1-P2 and P3-P4 sizes regardless of span length or calibration', () => {
  // Even a long 4.5m middle span P2-P3 between P1-P2 (800x500) and P3-P4 (400x300) auto-promotes to REDUCER
  const longSpanAuto = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: { shape: 'RECTANGULAR', widthMm: 800, heightMm: 500 },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 800, heightMm: 500 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 800, heightMm: 500 },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300 },
    ],
    segmentCurves: [],
    events: [],
    segmentLengthsMeters: [5.0, 4.5, 5.0],
    trigger: { kind: 'SEGMENT_SPEC', segmentIndex: 2 },
  });
  const longCurve = longSpanAuto.segmentCurves.find((c) => c.segmentIndex === 1);
  assert.equal(longCurve?.kind, 'REDUCER');
  assert.equal(longCurve?.endWidthMm, 400);
  assert.equal(longCurve?.endHeightMm, 300);

  // Changing P1-P2 (seg 0) while P3-P4 inherits baseMeta (400x300) also promotes P2-P3 (seg 1)
  const editUpAuto = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: { shape: 'RECTANGULAR', widthMm: 400, heightMm: 300 },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 800, heightMm: 500 },
    ],
    segmentCurves: [],
    events: [],
    trigger: { kind: 'SEGMENT_SPEC', segmentIndex: 0 },
  });
  const editUpCurve = editUpAuto.segmentCurves.find((c) => c.segmentIndex === 1);
  assert.equal(editUpCurve?.kind, 'REDUCER');
  assert.equal(editUpCurve?.endWidthMm, 400);
  assert.equal(editUpCurve?.endHeightMm, 300);

  // Manual REDUCER_TOGGLE on P2-P3 pulls P3-P4 (400x300) as P3 output face when P1-P2 is 800x500
  const manualToggle = reconcileDuctRunTransitions({
    segmentCount: 3,
    baseMeta: { shape: 'RECTANGULAR', widthMm: 800, heightMm: 500 },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 800, heightMm: 500 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 800, heightMm: 500, manualStraightLock: true },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300 },
    ],
    segmentCurves: [],
    events: [],
    trigger: { kind: 'REDUCER_TOGGLE', segmentIndex: 1 },
  });
  const toggleCurve = manualToggle.segmentCurves.find((c) => c.segmentIndex === 1);
  assert.equal(toggleCurve?.kind, 'REDUCER');
  assert.equal(toggleCurve?.endWidthMm, 400);
  assert.equal(toggleCurve?.endHeightMm, 300);

  // Uncalibrated double-wall start widths resolve [800, 800, 400] for P1-P2, P2-P3 reducer, P3-P4
  const widths = resolveDoubleWallSegmentStartWidthsFromMeta(3, {
    shape: 'RECTANGULAR',
    widthMm: 800,
    segments: longSpanAuto.segments,
    segmentCurves: longSpanAuto.segmentCurves,
  });
  assert.deepEqual(widths, [800, 800, 400]);
});

test('reconcileDuctRunTransitions records boundary vertex OFFSET Up/Down on direct level steps (>=25mm) and cleans up when leveled', () => {
  const stepUp = reconcileDuctRunTransitions({
    segmentCount: 2,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 300,
      elevationMm: 3000,
    },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3000 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3040 }, // +40mm rise (>= 25mm)
    ],
    segmentCurves: [],
    events: [],
    segmentLengthsMeters: [3.0, 3.0],
    trigger: { kind: 'SEGMENT_EL', segmentIndex: 1 },
  });

  const vtxOffset = stepUp.events.find((e) => e.vertexIndex === 1 && e.fittingType === 'OFFSET');
  assert.ok(vtxOffset, 'Expected auto boundary vertex OFFSET event at P2');
  assert.equal(vtxOffset.offsetDirection, 'RISE');
  assert.equal(vtxOffset.offsetDepthMm, 40);

  // Returning seg 1 to 3000mm cleans up the auto-generated boundary OFFSET event
  const leveled = reconcileDuctRunTransitions({
    segmentCount: 2,
    baseMeta: {
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 300,
      elevationMm: 3000,
    },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3000 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3000 },
    ],
    segmentCurves: [],
    events: stepUp.events,
    segmentLengthsMeters: [3.0, 3.0],
    trigger: { kind: 'SEGMENT_EL', segmentIndex: 1 },
  });
  assert.equal(
    leveled.events.some((e) => e.vertexIndex === 1 && e.fittingType === 'OFFSET'),
    false
  );

  // Sub-25mm delta (15mm) must NOT emit boundary OFFSET
  const subThreshold = reconcileDuctRunTransitions({
    segmentCount: 2,
    baseMeta: { shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3000 },
    segments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3000 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elevationMm: 3015 },
    ],
    segmentCurves: [],
    events: [],
    segmentLengthsMeters: [3.0, 3.0],
    trigger: { kind: 'SEGMENT_EL', segmentIndex: 1 },
  });
  assert.equal(
    subThreshold.events.some((e) => e.fittingType === 'OFFSET'),
    false
  );
});
