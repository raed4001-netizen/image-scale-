import assert from 'node:assert/strict';
import test from 'node:test';
import type {
  CadCurvePrimitive,
  CadLayerInfo,
  DuctCorridorBoundary,
  DuctLineInfoSnapshot,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSmartCursorGuide,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
} from '../../types/scalemeter';
import type { SmartDuctDraftMetaState } from '../../components/SmartDuctRunHud';
import {
  createActiveDuctZoneFromMeta,
  resolveDuctSnapPolicy,
} from '../../utils/ductSnapAndReducer';
import {
  type CadViewportElbowHighlight,
  findNearestCadArcElbow,
} from '../../utils/smartDuctPathEngine';
import { traceLeaderChainFromPoint, detectLeaderTagForDuctSegment } from '../../utils/hvacLeaderTagEngine';
import { resolveAssumedDuctHeightMm, resolveDuctLineInfo } from '../../utils/ductLineInfoEngine';
import {
  applyConfidentElbowOverrideToBaseSnap,
  buildCenterlineAutoDuctMeta,
  canForceFirstSegmentMainEdit,
  findElbowArcCurveForVertex,
  isConfidentCadArcElbowHit,
  isConfidentCadMiterElbowHit,
  resolveDuctElbowSnapTarget,
  resolveFirstClickDuctAutoFill,
  shouldSuppressStopBoundaryForArc,
  undoLastDuctDraftPointState,
} from './ductAimingHelpers';

const TEST_CAL: PageCalibration = {
  id: 'cal-duct-test',
  projectId: 'p-1',
  pageIndex: 0,
  p1: { x: 0, y: 0 },
  p2: { x: 0, y: 1 },
  realLength: 10000, // 10,000 mm = 10 m per page height
  unit: 'mm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

function makeBaseDraftMeta(overrides?: Partial<SmartDuctDraftMetaState>): SmartDuctDraftMetaState {
  return {
    mainLineName: '',
    optionGroup: '',
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    widthMm: '',
    heightMm: '',
    diameterMm: '',
    elevationMm: '',
    elevationRef: 'CL',
    cfm: '',
    notes: '',
    elbowRadiusMode: 'CENTERLINE',
    defaultElbowRadiusMm: '',
    ...overrides,
  };
}

test('resolveFirstClickDuctAutoFill synchronously resolves CAD tag size, system, elevation, and activeZone on click 1', () => {
  const prevMeta = makeBaseDraftMeta();
  const prevZone = createActiveDuctZoneFromMeta(prevMeta);
  const liveInfo: DuctLineInfoSnapshot = {
    sourceKind: 'CORRIDOR',
    system: 'EXHAUST',
    systemInferredFromCad: true,
    shape: 'RECTANGULAR',
    widthMm: 800,
    heightMm: 400,
    sizeLabel: '800×400 mm',
    sizeSource: 'CAD_TAG',
    elevationMm: 3400,
    elevationRef: 'BOP',
    cfm: 2200,
    gaugeLabel: '22 Ga',
    corridorLengthMeters: 3,
    corridorLengthDisplayText: '3.0 m',
    totalRunLengthMeters: 3,
    totalRunLengthDisplayText: '3.0 m',
    corridorGiAreaSqM: 7.2,
    giAreaSqM: 7.2,
    snappedPoint: { x: 0.3, y: 0.5 },
  };

  const res = resolveFirstClickDuctAutoFill({
    prevDraftMeta: prevMeta,
    prevZone,
    liveInfo,
    centerlineWidthIso: 0.08,
    arcHit: null,
    currentCalibration: TEST_CAL,
    ductSystemManuallySet: false,
    ductShapeManuallyLocked: false,
  });

  assert.equal(res.metaChanged, true);
  assert.equal(res.nextDraftMeta.system, 'EXHAUST');
  assert.equal(res.nextDraftMeta.widthMm, '800');
  assert.equal(res.nextDraftMeta.heightMm, '400');
  assert.equal(res.nextDraftMeta.elevationMm, '3400');
  assert.equal(res.nextDraftMeta.elevationRef, 'BOP');
  assert.equal(res.nextDraftMeta.cfm, '2200');
  assert.equal(res.nextZone.widthMm, '800');
  assert.equal(res.nextZone.heightMm, '400');
  assert.equal(res.nextZone.elevationMm, '3400');
});

test('resolveFirstClickDuctAutoFill infers double-wall width in mm when no CAD tag exists and respects MANUAL size lock', () => {
  const autoMeta = makeBaseDraftMeta();
  const autoRes = resolveFirstClickDuctAutoFill({
    prevDraftMeta: autoMeta,
    prevZone: createActiveDuctZoneFromMeta(autoMeta),
    liveInfo: null,
    centerlineWidthIso: 0.06, // 600 mm under TEST_CAL
    arcHit: null,
    currentCalibration: TEST_CAL,
    ductSystemManuallySet: false,
    ductShapeManuallyLocked: false,
  });
  assert.equal(autoRes.resolvedInferredWidthMm, 600);
  assert.equal(autoRes.nextDraftMeta.widthMm, '600');
  assert.equal(autoRes.nextDraftMeta.sizeTagSource, 'AUTO_WALL_WIDTH');

  const lockedMeta = makeBaseDraftMeta({
    widthMm: '900',
    heightMm: '500',
    sizeTagSource: 'MANUAL',
  });
  const lockedRes = resolveFirstClickDuctAutoFill({
    prevDraftMeta: lockedMeta,
    prevZone: createActiveDuctZoneFromMeta(lockedMeta),
    liveInfo: {
      sourceKind: 'CORRIDOR',
      system: 'RETURN',
      systemInferredFromCad: true,
      shape: 'RECTANGULAR',
      widthMm: 500,
      heightMm: 300,
      sizeLabel: '500×300 mm',
      sizeSource: 'CAD_TAG',
      gaugeLabel: '24 Ga',
      corridorLengthMeters: 2,
      corridorLengthDisplayText: '2.0 m',
      totalRunLengthMeters: 2,
      totalRunLengthDisplayText: '2.0 m',
      corridorGiAreaSqM: 3.2,
      giAreaSqM: 3.2,
      snappedPoint: { x: 0.3, y: 0.5 },
    },
    arcHit: null,
    currentCalibration: TEST_CAL,
    ductSystemManuallySet: true,
    ductShapeManuallyLocked: true,
  });
  assert.equal(lockedRes.nextDraftMeta.widthMm, '900');
  assert.equal(lockedRes.nextDraftMeta.system, 'SUPPLY');
});

test('findElbowArcCurveForVertex disambiguates adjacent curved segments using preferredSegmentIndex', () => {
  const curves: DuctSegmentCurve[] = [
    { segmentIndex: 0, kind: 'ELBOW_ARC', arcRadiusMm: 500, angleDeg: 90 },
    { segmentIndex: 1, kind: 'ELBOW_ARC', arcRadiusMm: 750, angleDeg: 90 },
  ];
  assert.equal(findElbowArcCurveForVertex(curves, 1, 0)?.segmentIndex, 0);
  assert.equal(findElbowArcCurveForVertex(curves, 1, 1)?.segmentIndex, 1);
  assert.equal(findElbowArcCurveForVertex(curves, 1)?.segmentIndex, 0);
  assert.equal(findElbowArcCurveForVertex(curves, 2)?.segmentIndex, 1);
});

test('findNearestCadArcElbow pairs tight cross-layer concentric inner/outer arcs while preferring same-layer mates', () => {
  const outerArc: CadCurvePrimitive = {
    kind: 'ARC',
    cx: 0.3,
    cy: 0.4,
    rx: 0.14,
    ry: 0.14,
    startAngle: 0,
    endAngle: Math.PI / 2,
    layerIndex: 1,
  };
  const innerCrossLayerArc: CadCurvePrimitive = {
    kind: 'ARC',
    cx: 0.3,
    cy: 0.4,
    rx: 0.08,
    ry: 0.08,
    startAngle: 0,
    endAngle: Math.PI / 2,
    layerIndex: 2,
  };

  const hit = findNearestCadArcElbow(
    { x: 0.3 + 0.11 * Math.cos(Math.PI / 4), y: 0.4 - 0.11 * Math.sin(Math.PI / 4) },
    [outerArc, innerCrossLayerArc],
    {
      aspectRatio: 1,
      calibration: TEST_CAL,
      maxDistIso: 0.04,
    }
  );

  assert.ok(hit);
  assert.equal(hit.heelRole, 'CONCENTRIC_PAIR');
  assert.equal(hit.inferredWidthMm, 600); // (0.14 - 0.08) * 10000
  assert.equal(hit.radiusMm, 1100); // midpoint radius 0.11 * 10000
  assert.equal(hit.heelRadiusMm, 1400);
});

test('traceLeaderChainFromPoint and detectLeaderTagForDuctSegment follow tight cross-layer leader shelves to tags', () => {
  const segments: PdfVectorSegment[] = [
    // Diagonal leader shaft from duct top wall on layer 1
    { p1: { x: 0.3, y: 0.5 }, p2: { x: 0.36, y: 0.44 }, lengthNorm: 0.08485, layerIndex: 1 },
    // Horizontal text landing shelf on layer 2 (text/callout layer)
    { p1: { x: 0.36, y: 0.44 }, p2: { x: 0.46, y: 0.44 }, lengthNorm: 0.1, layerIndex: 2 },
  ];

  const chain = traceLeaderChainFromPoint({ x: 0.33, y: 0.47 }, segments, {
    aspectRatio: 1,
    maxPickIso: 0.02,
  });
  assert.ok(chain);
  assert.equal(chain.polyline.length, 3);

  const detected = detectLeaderTagForDuctSegment({
    p1: { x: 0.2, y: 0.5 },
    p2: { x: 0.4, y: 0.5 },
    segments,
    textAnnotations: [{ text: '700x400 EL +3300', x: 0.45, y: 0.435, layerIndex: 2 }],
    layers: [{ index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 5 }],
    aspectRatio: 1,
  });
  assert.ok(detected?.found);
  assert.equal(detected.parsed?.widthMm, 700);
  assert.equal(detected.parsed?.heightMm, 400);
});

test('resolveAssumedDuctHeightMm unifies GI area between square-fallback run calculation and corridor estimate', () => {
  assert.equal(resolveAssumedDuctHeightMm(800, undefined), 800);
  assert.equal(resolveAssumedDuctHeightMm(800, 350), 350);

  const guide: DuctSmartCursorGuide = {
    snappedPoint: { x: 0.3, y: 0.5 },
    snapMode: 'CENTERLINE',
    corridorCenterline: [
      { x: 0.1, y: 0.5 },
      { x: 0.5, y: 0.5 }, // 4.0 m under TEST_CAL
    ],
    widthNormIso: 0.08, // 800 mm wall width, no height tag
    layerIndex: 1,
    startBoundary: null,
    upcomingStop: null,
  };
  const info = resolveDuctLineInfo({
    cursorNorm: { x: 0.3, y: 0.5 },
    draftPoints: [],
    corridorGuide: guide,
    layers: [{ index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 4 }],
    calibration: TEST_CAL,
    displayUnit: 'm',
    aspectRatio: 1,
    language: 'en',
  });
  assert.ok(info);
  // 4.0 m * 2*(0.8 + 0.8) = 12.8 m² consistently across corridor and run calculators
  assert.ok(Math.abs(info.giAreaSqM - 12.8) < 1e-6);
});

test('undoLastDuctDraftPointState clears pending apex cleanly and rolls back curves/segments/overrides/zone on vertex undo', () => {
  const baseMeta = makeBaseDraftMeta({ widthMm: '600', heightMm: '400' });
  const pendingRes = undoLastDuctDraftPointState({
    draftPoints: [
      { x: 0.1, y: 0.5 },
      { x: 0.3, y: 0.5 },
    ],
    draftSegmentCurves: [],
    ductDraftSegments: [],
    ductDraftMeta: baseMeta,
    ductVertexOverrides: {},
    pendingArcApex: { x: 0.35, y: 0.45 },
  });
  assert.equal(pendingRes.handledPendingArcApex, true);
  assert.equal(pendingRes.nextPoints.length, 2);

  const vertexRes = undoLastDuctDraftPointState({
    draftPoints: [
      { x: 0.1, y: 0.5 },
      { x: 0.3, y: 0.5 },
      { x: 0.3, y: 0.2 },
    ],
    draftSegmentCurves: [{ segmentIndex: 1, kind: 'ELBOW_ARC', arcRadiusMm: 500, angleDeg: 90 }],
    ductDraftSegments: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400 },
      { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 500, heightMm: 300 },
    ],
    ductDraftMeta: baseMeta,
    ductVertexOverrides: { 2: { vertexIndex: 2, fittingType: 'ELBOW_ARC' } },
    pendingArcApex: null,
  });
  assert.equal(vertexRes.handledPendingArcApex, false);
  assert.equal(vertexRes.nextPoints.length, 2);
  assert.equal(vertexRes.nextCurves.length, 0);
  assert.equal(vertexRes.nextSegs.length, 1);
  assert.equal(vertexRes.nextOverrides[2], undefined);
  assert.equal(vertexRes.nextZone.widthMm, '600');
});

test('shouldSuppressStopBoundaryForArc, buildCenterlineAutoDuctMeta, and canForceFirstSegmentMainEdit behave safely', () => {
  const dummyStop: DuctCorridorBoundary = {
    kind: 'END_CAP',
    stopPoint: { x: 0.4, y: 0.5 },
    lineSegment: [
      { x: 0.4, y: 0.48 },
      { x: 0.4, y: 0.52 },
    ],
    alongIso: 0.2,
    spanRatio: 1,
  };
  assert.equal(
    shouldSuppressStopBoundaryForArc(
      {
        curve: { kind: 'ARC', cx: 0, cy: 0, rx: 0.1, ry: 0.1, startAngle: 0, endAngle: 1 },
        sweepDeg: 90,
        radiusIso: 0.1,
        midPoint: { x: 0, y: 0 },
        startPoint: { x: 0, y: 0 },
        endPoint: { x: 0, y: 0 },
        arcSamples: [],
        snapPoint: { x: 0, y: 0 },
        distIso: 0,
      },
      dummyStop
    ),
    null
  );
  assert.equal(shouldSuppressStopBoundaryForArc(null, dummyStop), dummyStop);

  const clMeta = buildCenterlineAutoDuctMeta(
    {
      sourceKind: 'CORRIDOR',
      system: 'RETURN',
      systemInferredFromCad: true,
      shape: 'RECTANGULAR',
      widthMm: 500,
      heightMm: 300,
      sizeLabel: '500×300 mm',
      sizeSource: 'CAD_TAG',
      elevationMm: 2900,
      elevationRef: 'CL',
      cfm: 1400,
      gaugeLabel: '24 Ga',
      corridorLengthMeters: 2,
      corridorLengthDisplayText: '2.0 m',
      totalRunLengthMeters: 2,
      totalRunLengthDisplayText: '2.0 m',
      corridorGiAreaSqM: 3.2,
      giAreaSqM: 3.2,
      snappedPoint: { x: 0.3, y: 0.5 },
    },
    'HEEL'
  );
  assert.equal(clMeta?.system, 'RETURN');
  assert.equal(clMeta?.elbowRadiusMode, 'HEEL');
  assert.equal(buildCenterlineAutoDuctMeta(null, 'CENTERLINE'), undefined);

  const cadLockedSegs: DuctSegmentSpec[] = [
    { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 900, heightMm: 500, source: 'CAD' },
  ];
  assert.equal(
    canForceFirstSegmentMainEdit(cadLockedSegs, { shape: 'RECTANGULAR', widthMm: 600, heightMm: 400 }),
    false
  );
  assert.equal(
    canForceFirstSegmentMainEdit(cadLockedSegs, { shape: 'RECTANGULAR', widthMm: 900, heightMm: 500 }),
    true
  );
});

test('Step 3: smart elbow snap replaces base findMagneticSnap ONLY when both walls found, on a Duct layer, and sensible radius', () => {
  const layers: CadLayerInfo[] = [
    { index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 10 },
    { index: 2, name: 'M-DIFF', color: '#34D399', defaultVisible: true, entityCount: 10 },
    { index: 3, name: 'M-DFLX', color: '#A78BFA', defaultVisible: true, entityCount: 10 },
  ];
  const layerRoles: ProjectLayerRolesMap = {
    'M-SA-DUCT': 'DUCT',
    'M-DIFF': 'DIFFUSER',
    'M-DFLX': 'FLEX',
  };

  // Concentric pair on Duct layer (R_in = 0.04 -> 400mm, R_out = 0.08 -> 800mm => W = 400mm, R_cl = 600mm)
  const ductOuter: CadCurvePrimitive = {
    kind: 'ARC',
    cx: 0.3,
    cy: 0.4,
    rx: 0.08,
    ry: 0.08,
    startAngle: 0,
    endAngle: Math.PI / 2,
    layerIndex: 1,
  };
  const ductInner: CadCurvePrimitive = {
    kind: 'ARC',
    cx: 0.3,
    cy: 0.4,
    rx: 0.04,
    ry: 0.04,
    startAngle: 0,
    endAngle: Math.PI / 2,
    layerIndex: 1,
  };
  // Closer unconfident SINGLE_ARC on Duct layer (only 1 wall!)
  const closerSingleWallArc: CadCurvePrimitive = {
    kind: 'ARC',
    cx: 0.3,
    cy: 0.4,
    rx: 0.06,
    ry: 0.06,
    startAngle: 0,
    endAngle: Math.PI / 2,
    layerIndex: 1,
  };
  // Paired arc on Diffuser layer (non-Duct)
  const diffuserOuter: CadCurvePrimitive = {
    kind: 'ARC',
    cx: 0.7,
    cy: 0.4,
    rx: 0.08,
    ry: 0.08,
    startAngle: 0,
    endAngle: Math.PI / 2,
    layerIndex: 2,
  };
  const diffuserInner: CadCurvePrimitive = {
    kind: 'ARC',
    cx: 0.7,
    cy: 0.4,
    rx: 0.04,
    ry: 0.04,
    startAngle: 0,
    endAngle: Math.PI / 2,
    layerIndex: 2,
  };
  // Paired arc on Duct layer with absurd pinhole / ultra-thin radius relative to width (rIso = 0.025, wIso = 0.002 -> R/W = 12.5x!)
  const absurdRatioOuter: CadCurvePrimitive = {
    kind: 'ARC',
    cx: 0.3,
    cy: 0.75,
    rx: 0.026,
    ry: 0.026,
    startAngle: 0,
    endAngle: Math.PI / 2,
    layerIndex: 1,
  };
  const absurdRatioInner: CadCurvePrimitive = {
    kind: 'ARC',
    cx: 0.3,
    cy: 0.75,
    rx: 0.024,
    ry: 0.024,
    startAngle: 0,
    endAngle: Math.PI / 2,
    layerIndex: 1,
  };

  const baseSnapPt = { x: 0.341, y: 0.359 };
  const baseSnap = { point: baseSnapPt, kind: 'EDGE' as const };
  const ductPolicy = resolveDuctSnapPolicy({
    ductSnapMode: 'STRAIGHT',
    ductPlacementMode: 'STRAIGHT',
    shiftHeld: false,
    globalOrthoEnabled: false,
    pageScreenH: 1000,
    isCoarsePointer: false,
  });

  // 1. Confident concentric elbow on Duct layer succeeds even when an unconfident SINGLE_ARC is closer, and overrides in default STRAIGHT mode
  const probeConfident = {
    x: 0.3 + 0.06 * Math.cos(Math.PI / 4),
    y: 0.4 - 0.06 * Math.sin(Math.PI / 4),
  };
  // Deliberately pass only the concentric pair + single wall at different offset so single wall sits 1px closer if unchecked
  const singleWallOffset: CadCurvePrimitive = {
    ...closerSingleWallArc,
    cx: 0.301,
    cy: 0.399,
  };
  const resConfident = resolveDuctElbowSnapTarget({
    probe: probeConfident,
    aspect: 1,
    pageScreenH: 1000,
    isCoarse: false,
    coarsePx: 28,
    ductSnapMode: 'STRAIGHT',
    ductPlacementMode: 'STRAIGHT',
    ductPolicy,
    viewportCadElbows: [],
    curvePrimitives: [singleWallOffset, ductOuter, ductInner],
    vectorSegments: [],
    currentCalibration: TEST_CAL,
    layers,
    layerRoles,
    hiddenLayerIndices: new Set<number>(),
    ductShape: 'RECTANGULAR',
    ductWidthMmStr: '400',
    ductDiameterMmStr: '',
    elbowRadiusMode: 'CENTERLINE',
    allowNon90MiterFallback: true,
    directArcMaxDistIso: 0.025,
    includeStraightHoverHighlight: false,
  });

  assert.ok(resConfident.arcHit, 'expected confident concentric Duct elbow to be selected');
  assert.equal(resConfident.arcHit.heelRole, 'CONCENTRIC_PAIR');
  assert.equal(
    isConfidentCadArcElbowHit(resConfident.arcHit, { layers, layerRoles, calibration: TEST_CAL }),
    true
  );

  const appliedConfident = applyConfidentElbowOverrideToBaseSnap({
    basePoint: baseSnapPt,
    baseSnap,
    arcHit: resConfident.arcHit,
    miterElbowHit: resConfident.miterElbowHit,
    confidenceCtx: { layers, layerRoles, calibration: TEST_CAL },
  });
  assert.deepEqual(appliedConfident.point, resConfident.arcHit.snapPoint);
  assert.ok(appliedConfident.snap?.snappedArcSamples?.length);

  // 2. Single-wall arc alone (even on Duct layer) must NOT override base findMagneticSnap
  const resSingleOnly = resolveDuctElbowSnapTarget({
    probe: probeConfident,
    aspect: 1,
    pageScreenH: 1000,
    isCoarse: false,
    coarsePx: 28,
    ductSnapMode: 'CAD',
    ductPlacementMode: 'ELBOW_ARC',
    ductPolicy,
    viewportCadElbows: [],
    curvePrimitives: [closerSingleWallArc],
    vectorSegments: [],
    currentCalibration: TEST_CAL,
    layers,
    layerRoles,
    hiddenLayerIndices: new Set<number>(),
    ductShape: 'RECTANGULAR',
    ductWidthMmStr: '400',
    ductDiameterMmStr: '',
    elbowRadiusMode: 'CENTERLINE',
    allowNon90MiterFallback: true,
    directArcMaxDistIso: 0.025,
    includeStraightHoverHighlight: true,
  });
  assert.equal(resSingleOnly.arcHit, null);
  assert.equal(resSingleOnly.nextCadArc, null);

  const fallbackSingle = applyConfidentElbowOverrideToBaseSnap({
    basePoint: baseSnapPt,
    baseSnap,
    arcHit: findNearestCadArcElbow(probeConfident, [closerSingleWallArc], {
      aspectRatio: 1,
      calibration: TEST_CAL,
      layers,
      layerRoles,
      ductWidthMm: 400,
      radiusRef: 'HEEL',
      maxDistIso: 0.025,
    }),
    miterElbowHit: null,
    confidenceCtx: { layers, layerRoles, calibration: TEST_CAL },
  });
  assert.deepEqual(fallbackSingle.point, baseSnapPt);
  assert.equal(fallbackSingle.confidentArcHit, null);

  // 3. Concentric pair on DIFFUSER layer must NOT override base findMagneticSnap
  const probeDiffuser = {
    x: 0.7 + 0.06 * Math.cos(Math.PI / 4),
    y: 0.4 - 0.06 * Math.sin(Math.PI / 4),
  };
  const resDiffuser = resolveDuctElbowSnapTarget({
    probe: probeDiffuser,
    aspect: 1,
    pageScreenH: 1000,
    isCoarse: false,
    coarsePx: 28,
    ductSnapMode: 'CAD',
    ductPlacementMode: 'ELBOW_ARC',
    ductPolicy,
    viewportCadElbows: [],
    curvePrimitives: [diffuserOuter, diffuserInner],
    vectorSegments: [],
    currentCalibration: TEST_CAL,
    layers,
    layerRoles,
    hiddenLayerIndices: new Set<number>(),
    ductShape: 'RECTANGULAR',
    ductWidthMmStr: '400',
    ductDiameterMmStr: '',
    elbowRadiusMode: 'CENTERLINE',
    allowNon90MiterFallback: true,
    directArcMaxDistIso: 0.025,
  });
  assert.equal(resDiffuser.arcHit, null);

  // 4. Unsensible radius (e.g. 20mm wall gap vs 250mm radius => R/W > 4.5x, width < 50mm) must NOT override base snap
  const probeAbsurd = {
    x: 0.3 + 0.025 * Math.cos(Math.PI / 4),
    y: 0.75 - 0.025 * Math.sin(Math.PI / 4),
  };
  const resAbsurdRadius = resolveDuctElbowSnapTarget({
    probe: probeAbsurd,
    aspect: 1,
    pageScreenH: 1000,
    isCoarse: false,
    coarsePx: 28,
    ductSnapMode: 'CAD',
    ductPlacementMode: 'ELBOW_ARC',
    ductPolicy,
    viewportCadElbows: [],
    curvePrimitives: [absurdRatioOuter, absurdRatioInner],
    vectorSegments: [],
    currentCalibration: TEST_CAL,
    layers,
    layerRoles,
    hiddenLayerIndices: new Set<number>(),
    ductShape: 'RECTANGULAR',
    ductWidthMmStr: '400',
    ductDiameterMmStr: '',
    elbowRadiusMode: 'CENTERLINE',
    allowNon90MiterFallback: true,
    directArcMaxDistIso: 0.025,
  });
  assert.equal(resAbsurdRadius.arcHit, null);

  // 5. Miter elbow confidence: paired Duct miter succeeds, single-line miter is rejected
  const pairedMiter: CadViewportElbowHighlight = {
    id: 'cad-miter-0-1',
    kind: 'MITER',
    sweepDeg: 90,
    snapPoint: { x: 0.5, y: 0.5 },
    startPoint: { x: 0.45, y: 0.5 },
    endPoint: { x: 0.5, y: 0.45 },
    arcSamples: [{ x: 0.45, y: 0.5 }, { x: 0.5, y: 0.5 }, { x: 0.5, y: 0.45 }],
    heelSamples: [{ x: 0.44, y: 0.52 }, { x: 0.52, y: 0.52 }, { x: 0.52, y: 0.44 }],
    throatSamples: [{ x: 0.46, y: 0.48 }, { x: 0.48, y: 0.48 }, { x: 0.48, y: 0.46 }],
    heelCorner: { x: 0.52, y: 0.52 },
    throatCorner: { x: 0.48, y: 0.48 },
    inferredWidthIso: 0.04,
    inferredWidthMm: 400,
    layerIndex: 1,
  };
  const singleLineMiter: CadViewportElbowHighlight = {
    id: 'cad-miter-single-2',
    kind: 'MITER',
    sweepDeg: 90,
    snapPoint: { x: 0.501, y: 0.501 },
    startPoint: { x: 0.46, y: 0.5 },
    endPoint: { x: 0.5, y: 0.46 },
    arcSamples: [{ x: 0.46, y: 0.5 }, { x: 0.501, y: 0.501 }, { x: 0.5, y: 0.46 }],
    layerIndex: 1,
  };

  assert.equal(
    isConfidentCadMiterElbowHit(pairedMiter, { layers, layerRoles, calibration: TEST_CAL }),
    true
  );
  assert.equal(
    isConfidentCadMiterElbowHit(singleLineMiter, { layers, layerRoles, calibration: TEST_CAL }),
    false
  );

  const miterRes = resolveDuctElbowSnapTarget({
    probe: { x: 0.5, y: 0.5 },
    aspect: 1,
    pageScreenH: 1000,
    isCoarse: false,
    coarsePx: 28,
    ductSnapMode: 'CAD',
    ductPlacementMode: 'ELBOW_ARC',
    ductPolicy,
    viewportCadElbows: [singleLineMiter, pairedMiter],
    curvePrimitives: undefined,
    vectorSegments: [],
    currentCalibration: TEST_CAL,
    layers,
    layerRoles,
    hiddenLayerIndices: new Set<number>(),
    ductShape: 'RECTANGULAR',
    ductWidthMmStr: '400',
    ductDiameterMmStr: '',
    elbowRadiusMode: 'CENTERLINE',
    allowNon90MiterFallback: true,
    directArcMaxDistIso: 0.025,
  });
  assert.equal(miterRes.miterElbowHit?.id, 'cad-miter-0-1');
});

