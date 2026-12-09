import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDuctOuterCasingProfiles,
  classifyCadLayerSurfaceKind,
  evaluateClearanceStatus,
  findClearanceSourceAtPoint,
  normalizeMinClearanceMm,
  resolveClearanceProbe,
  resolveLiveClearanceGapMm,
} from './clearanceMeasureEngine';
import {
  CadLayerInfo,
  MeasurementItem,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';
import { SpatialGridIndex } from './spatialIndex';

// Calibrated 1000x1000 square blueprint: 0.1 normalized = 1000 mm (1.0 mm/px -> 0.001 norm/10mm)
// Specifically: p1=(0, 0.5) to p2=(1, 0.5) = 10,000 mm => 10,000 mm per page height!
const CALIBRATION_10M: PageCalibration = {
  id: 'cal-1',
  projectId: 'proj-1',
  pageIndex: 0,
  p1: { x: 0, y: 0.5 },
  p2: { x: 1, y: 0.5 },
  realLength: 10000,
  unit: 'mm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

function makeSavedDuct(
  id: string,
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  widthMm: number,
  name = 'Main Supply'
): MeasurementItem {
  return {
    id,
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [p1, p2],
    label: name,
    color: '#F59E0B',
    createdAt: 1,
    ductMeta: {
      mainLineName: name,
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm,
      heightMm: 400,
      events: [],
    },
  };
}

const LAYERS: CadLayerInfo[] = [
  { index: 0, name: 'A-WALL', color: '#FFFFFF', defaultVisible: true, entityCount: 1 },
  { index: 1, name: 'M-EQUIP', color: '#38BDF8', defaultVisible: true, entityCount: 1 },
];

test('AUTO_PAIR measures true gap from saved duct outer wall to CAD wall (subtracting W/2 automatically)', () => {
  // Wall at x = 0.20 (from y=0.1 to y=0.9)
  const wallSegs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.2, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
    // Opposite wall at x = 0.50
    { p1: { x: 0.5, y: 0.1 }, p2: { x: 0.5, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
  ];
  // Vertical duct centered at x = 0.30, width = 1000 mm (= 0.10 norm -> outer faces at x=0.25 and x=0.35!)
  const duct = makeSavedDuct('d-1', { x: 0.3, y: 0.2 }, { x: 0.3, y: 0.8 }, 1000);
  const spatialIndex = new SpatialGridIndex(wallSegs, []);

  // Cursor hovering in the left corridor gap at x = 0.225 (between Wall x=0.20 and Duct Left Outer Face x=0.25)
  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.225, y: 0.5 },
    mode: 'AUTO_PAIR',
    vectorSegments: wallSegs,
    spatialIndex,
    layers: LAYERS,
    savedDucts: [duct],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(res.primarySpan, 'Should resolve primary gap span');
  // Centerline was 1000 mm from wall (0.10), half width is 500 mm (0.05), so TRUE gap = 500 mm!
  assert.equal(res.primarySpan.trueGapMm, 500);
  assert.equal(res.primarySpan.sourceKind, 'DUCT_OUTER');
  assert.equal(res.primarySpan.targetKind, 'CAD_WALL');
  assert.equal(res.primarySpan.orientation, 'H');
});

test('Hovering inside a saved duct casts rays outward from outer walls to nearest exterior obstacle', () => {
  const wallSegs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.2, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.45, y: 0.1 }, p2: { x: 0.45, y: 0.9 }, lengthNorm: 0.8, layerIndex: 1 },
  ];
  // Duct at x = 0.30, width = 1000 mm => left face x=0.25 (gap to left wall = 500 mm), right face x=0.35 (gap to right equip = 1000 mm)
  const duct = makeSavedDuct('d-inside', { x: 0.3, y: 0.2 }, { x: 0.3, y: 0.8 }, 1000);
  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.3, y: 0.5 }, // Right on duct centerline!
    mode: 'AUTO_PAIR',
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [duct],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.equal(res.insideDuctId, 'd-inside');
  assert.ok(res.primarySpan);
  // Nearest exterior clearance from outer face is left wall = 500 mm (NOT internal width!)
  assert.equal(res.primarySpan.trueGapMm, 500);
  assert.equal(res.primarySpan.sourceKind, 'DUCT_OUTER');
  assert.equal(res.primarySpan.targetKind, 'CAD_WALL');
});

test('AUTO_PAIR adapts perpendicularly to 45-degree diagonal wall-to-duct corridors', () => {
  // Diagonal corridor along 45 deg: wall shifted by (+d, -d)
  const invSqrt2 = Math.SQRT1_2;
  const gapDistNorm = 0.04; // 400 mm perpendicular clear gap
  const shift = gapDistNorm * invSqrt2;
  const wallA: PdfVectorSegment = {
    p1: { x: 0.2, y: 0.2 },
    p2: { x: 0.6, y: 0.6 },
    lengthNorm: 0.565,
    layerIndex: 0,
  };
  const wallB: PdfVectorSegment = {
    p1: { x: 0.2 + shift, y: 0.2 - shift },
    p2: { x: 0.6 + shift, y: 0.6 - shift },
    lengthNorm: 0.565,
    layerIndex: 0,
  };
  // Midpoint cursor between the two 45-degree lines
  const cursor = { x: 0.4 + shift * 0.5, y: 0.4 - shift * 0.5 };
  const res = resolveClearanceProbe({
    cursorNorm: cursor,
    mode: 'AUTO_PAIR',
    vectorSegments: [wallA, wallB],
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(res.primarySpan);
  assert.equal(res.primarySpan.orientation, 'PERP');
  // True perp gap is 400 mm (whereas horizontal/vertical ray would be sqrt(2)*400 = 566 mm!)
  assert.ok(Math.abs((res.primarySpan.trueGapMm ?? 0) - 400) <= 5);
});

test('FOUR_WAY_CROSS reports N/S/E/W rays and respects hidden CAD layers', () => {
  const segs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.8, y: 0.2 }, lengthNorm: 0.6, layerIndex: 0 }, // N at y=0.2 (dist 0.3 = 3000)
    { p1: { x: 0.2, y: 0.65 }, p2: { x: 0.8, y: 0.65 }, lengthNorm: 0.6, layerIndex: 0 }, // S at y=0.65 (dist 0.15 = 1500)
    { p1: { x: 0.42, y: 0.1 }, p2: { x: 0.42, y: 0.9 }, lengthNorm: 0.8, layerIndex: 1 }, // W at x=0.42 (dist 0.08 = 800, hidden in test!)
    { p1: { x: 0.7, y: 0.1 }, p2: { x: 0.7, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 }, // E at x=0.7 (dist 0.2 = 2000)
  ];
  const hidden = new Set<number>([1]);

  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.5, y: 0.5 },
    mode: 'FOUR_WAY_CROSS',
    vectorSegments: segs,
    hiddenLayerIndices: hidden,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  // Hidden West wall on layer 1 must be ignored
  assert.equal(res.crossSpans.length, 3);
  assert.ok(!res.crossSpans.some((s) => s.directionTag === 'W'));
  // Shortest visible ray is South = 1500 mm
  assert.equal(res.primarySpan?.directionTag, 'S');
  assert.equal(res.primarySpan?.trueGapMm, 1500);
});

test('PICK_SOURCE locks a saved duct and measures true outer-wall clearance to any clicked/hovered wall', () => {
  const wallSegs: PdfVectorSegment[] = [
    { p1: { x: 0.65, y: 0.1 }, p2: { x: 0.65, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
  ];
  // Horizontal-ish / vertical duct centered at x=0.35, W=600mm (outer right wall at x=0.38!)
  const duct = makeSavedDuct('d-lock', { x: 0.35, y: 0.2 }, { x: 0.35, y: 0.8 }, 600, 'SA-01');
  const profiles = buildDuctOuterCasingProfiles([duct], CALIBRATION_10M, 1000, 1000);
  const locked = findClearanceSourceAtPoint({
    cursorNorm: { x: 0.35, y: 0.45 },
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [duct],
    precomputedDuctProfiles: profiles,
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
  });

  assert.ok(locked);
  assert.equal(locked.kind, 'DUCT_OUTER');
  assert.equal(locked.ductItemId, 'd-lock');

  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.648, y: 0.5 },
    mode: 'PICK_SOURCE',
    lockedSource: locked,
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [duct],
    precomputedDuctProfiles: profiles,
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(res.primarySpan);
  // x=0.65 - x=0.38 = 0.27 = 2700 mm
  assert.ok(Math.abs((res.primarySpan.trueGapMm ?? 0) - 2700) <= 5);
  assert.equal(res.primarySpan.sourceKind, 'DUCT_OUTER');
  assert.equal(res.primarySpan.targetKind, 'CAD_WALL');
});

test('classifyCadLayerSurfaceKind distinguishes walls from mechanical/CAD objects', () => {
  assert.equal(classifyCadLayerSurfaceKind('A-WALL-INTR'), 'CAD_WALL');
  assert.equal(classifyCadLayerSurfaceKind('S-COL'), 'CAD_WALL');
  assert.equal(classifyCadLayerSurfaceKind('M-EQUIP-VAV'), 'CAD_OBJECT');
  assert.equal(classifyCadLayerSurfaceKind('HVAC_SUPPLY'), 'CAD_OBJECT');
});

test('AUTO_PAIR measures true outer-wall-to-outer-wall clearance between two parallel saved ducts', () => {
  // Duct A at x=0.25 with width=1000mm (0.10 norm -> right face at x=0.30)
  // Duct B at x=0.50 with width=1000mm (0.10 norm -> left face at x=0.45)
  const ductA = makeSavedDuct('duct-a', { x: 0.25, y: 0.2 }, { x: 0.25, y: 0.8 }, 1000, 'SA-A');
  const ductB = makeSavedDuct('duct-b', { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.8 }, 1000, 'RA-B');

  // Cursor hovering in the gap between the two ducts (centerline dist = 2500mm, minus 500 + 500 = 1500mm clear gap)
  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.375, y: 0.5 },
    mode: 'AUTO_PAIR',
    vectorSegments: [],
    layers: LAYERS,
    savedDucts: [ductA, ductB],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(res.primarySpan);
  assert.equal(res.primarySpan.trueGapMm, 1500);
  assert.equal(res.primarySpan.sourceKind, 'DUCT_OUTER');
  assert.equal(res.primarySpan.targetKind, 'DUCT_OUTER');
  assert.equal(res.primarySpan.orientation, 'H');
});

test('AUTO_PAIR measures true gap between saved duct outer wall and circular CAD curve primitive', () => {
  // Duct at x=0.25 with width=1000mm (right face at x=0.30)
  // Circular column centered at (0.50, 0.50) with radius=0.05 (500mm -> left rim at x=0.45)
  const duct = makeSavedDuct('duct-curv', { x: 0.25, y: 0.2 }, { x: 0.25, y: 0.8 }, 1000, 'SA-1');
  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.375, y: 0.5 },
    mode: 'AUTO_PAIR',
    vectorSegments: [],
    curvePrimitives: [
      {
        kind: 'CIRCLE',
        cx: 0.5,
        cy: 0.5,
        rx: 0.05,
        ry: 0.05,
        startAngle: 0,
        endAngle: Math.PI * 2,
        layerIndex: 0,
      },
    ],
    layers: LAYERS,
    savedDucts: [duct],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(res.primarySpan);
  assert.ok(Math.abs((res.primarySpan.trueGapMm ?? 0) - 1500) <= 20);
  assert.equal(res.primarySpan.sourceKind, 'DUCT_OUTER');
  assert.equal(res.primarySpan.targetKind, 'CAD_WALL');
});

test('evaluateClearanceStatus classifies CLASH, WARN (20% buffer), PASS, and UNRATED accurately', () => {
  assert.equal(normalizeMinClearanceMm(undefined), 100);
  assert.equal(normalizeMinClearanceMm(-5), 100);
  assert.equal(normalizeMinClearanceMm(150), 150);

  const clash = evaluateClearanceStatus(75, 100);
  assert.equal(clash.status, 'CLASH');
  assert.equal(clash.deficitMm, 25);
  assert.equal(clash.warnLimitMm, 120);

  const warn = evaluateClearanceStatus(110, 100);
  assert.equal(warn.status, 'WARN');
  assert.equal(warn.marginMm, 10);

  const pass = evaluateClearanceStatus(150, 100);
  assert.equal(pass.status, 'PASS');
  assert.equal(pass.marginMm, 50);

  const unrated = evaluateClearanceStatus(undefined, 100);
  assert.equal(unrated.status, 'UNRATED');
});

test('PICK_SOURCE scales snap tolerance by zoom and tracks cursor smoothly without teleporting to corners', () => {
  const lockedSourceEdge = {
    p1: { x: 0.2, y: 0.1 },
    p2: { x: 0.2, y: 0.9 },
    kind: 'CAD_WALL' as const,
  };
  const targetWall: PdfVectorSegment = {
    p1: { x: 0.6, y: 0.2 },
    p2: { x: 0.6, y: 0.8 },
    lengthNorm: 0.6,
    layerIndex: 0,
  };

  // At zoom=4, snap tolerance is ~10 / (1000 * 4) = 0.0025 norm.
  // Cursor at x=0.594 is 0.006 away from targetWall (x=0.6) -> should NOT magnet-snap at zoom=4!
  const resZoomedIn = resolveClearanceProbe({
    cursorNorm: { x: 0.594, y: 0.5 },
    mode: 'PICK_SOURCE',
    lockedSource: {
      kind: 'CAD_WALL',
      edges: [lockedSourceEdge],
    },
    vectorSegments: [targetWall],
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
    zoom: 4,
    snapToEdges: true,
  });

  assert.ok(resZoomedIn.primarySpan);
  assert.equal(resZoomedIn.probePoint.x, 0.594);
  assert.equal(resZoomedIn.primarySpan.p2.x, 0.594);
  assert.equal(resZoomedIn.primarySpan.targetKind, 'MANUAL');

  // When pointer moves directly to within zoom-scaled tolerance (0.0015 < 0.0025), it cleanly snaps to wall x=0.6
  const resNear = resolveClearanceProbe({
    cursorNorm: { x: 0.5985, y: 0.5 },
    mode: 'PICK_SOURCE',
    lockedSource: {
      kind: 'CAD_WALL',
      edges: [lockedSourceEdge],
    },
    vectorSegments: [targetWall],
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
    zoom: 4,
    snapToEdges: true,
  });

  assert.ok(resNear.primarySpan);
  assert.equal(resNear.primarySpan.p2.x, 0.6);
  assert.equal(resNear.primarySpan.targetKind, 'CAD_WALL');

  // With snapToEdges: false (Free Aim / Alt), even 0.0015 away stays unlocked at cursorNorm without jumping
  const resFree = resolveClearanceProbe({
    cursorNorm: { x: 0.5985, y: 0.5 },
    mode: 'PICK_SOURCE',
    lockedSource: {
      kind: 'CAD_WALL',
      edges: [lockedSourceEdge],
    },
    vectorSegments: [targetWall],
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
    zoom: 4,
    snapToEdges: false,
  });

  assert.ok(resFree.primarySpan);
  assert.equal(resFree.primarySpan.p2.x, 0.5985);
  assert.equal(resFree.primarySpan.targetKind, 'MANUAL');
});

test('AUTO_PAIR near H/V wall corners ignores clamped endpoint angles and respects axisLock + hysteresis', () => {
  // Rectangular room/corridor with walls at x=0.20..0.44 and y=0.30..0.70
  // Cursor at (0.31, 0.27) is just outside a short vertical stub wall corner at (0.32, 0.29)->(0.32, 0.40)
  // plus wide corridor walls at x=0.20 and x=0.46 (H gap = 0.26) and y=0.10 and y=0.50 (V gap = 0.40)
  const segs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.05 }, p2: { x: 0.2, y: 0.85 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.46, y: 0.05 }, p2: { x: 0.46, y: 0.85 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.1, y: 0.1 }, p2: { x: 0.8, y: 0.1 }, lengthNorm: 0.7, layerIndex: 0 },
    { p1: { x: 0.1, y: 0.5 }, p2: { x: 0.8, y: 0.5 }, lengthNorm: 0.7, layerIndex: 0 },
    // Orthogonal corner stub ending at (0.35, 0.30) whose clamped t=0 endpoint is close & oblique to cursor (0.32, 0.25)
    { p1: { x: 0.35, y: 0.3 }, p2: { x: 0.35, y: 0.45 }, lengthNorm: 0.15, layerIndex: 0 },
  ];

  // Cursor at (0.32, 0.25) is near the corner of orthogonal wall (0.35, 0.30)
  const noFakeDiag = resolveClearanceProbe({
    cursorNorm: { x: 0.32, y: 0.25 },
    mode: 'AUTO_PAIR',
    vectorSegments: segs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });
  assert.ok(noFakeDiag.primarySpan);
  assert.notEqual(noFakeDiag.primarySpan.orientation, 'PERP');
  assert.equal(noFakeDiag.primarySpan.orientation, 'H');

  // Axis lock 'V' forces vertical span even though H gap (0.26) is smaller than V gap (0.40)
  const lockedV = resolveClearanceProbe({
    cursorNorm: { x: 0.32, y: 0.25 },
    mode: 'AUTO_PAIR',
    axisLock: 'V',
    vectorSegments: segs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });
  assert.ok(lockedV.primarySpan);
  assert.equal(lockedV.primarySpan.orientation, 'V');
  assert.equal(lockedV.primarySpan.trueGapMm, 4000);

  // Hysteresis keeps 'V' when H is only slightly tighter (~10% tighter: H=0.20, V=0.22 -> 0.22 * 0.82 = 0.1804 < 0.20)
  const hystSegs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.2, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.4, y: 0.1 }, p2: { x: 0.4, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 }, // H = 0.20
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.9, y: 0.2 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.1, y: 0.42 }, p2: { x: 0.9, y: 0.42 }, lengthNorm: 0.8, layerIndex: 0 }, // V = 0.22
  ];
  const keepV = resolveClearanceProbe({
    cursorNorm: { x: 0.3, y: 0.3 },
    mode: 'AUTO_PAIR',
    previousPrimaryOrientation: 'V',
    vectorSegments: hystSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });
  assert.equal(keepV.primarySpan?.orientation, 'V');

  // When H is decisively tighter (H=0.14 vs V=0.22 -> 0.22*0.82 = 0.1804 > 0.14), it switches to 'H'
  const switchSegs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.2, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.34, y: 0.1 }, p2: { x: 0.34, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 }, // H = 0.14
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.9, y: 0.2 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.1, y: 0.42 }, p2: { x: 0.9, y: 0.42 }, lengthNorm: 0.8, layerIndex: 0 }, // V = 0.22
  ];
  const switchToH = resolveClearanceProbe({
    cursorNorm: { x: 0.27, y: 0.3 },
    mode: 'AUTO_PAIR',
    previousPrimaryOrientation: 'V',
    vectorSegments: switchSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });
  assert.equal(switchToH.primarySpan?.orientation, 'H');
});

test('filterSheetBackgroundGridEdges ignores full-sheet drafting grid lines while keeping structural walls intact', () => {
  const segs: PdfVectorSegment[] = [];
  // Generate 16 uniform full-sheet vertical & horizontal background grid lines (like sampleBlueprint.ts)
  for (let i = 1; i <= 16; i++) {
    const pos = i * 0.055;
    segs.push({ p1: { x: pos, y: 0.04 }, p2: { x: pos, y: 0.96 }, lengthNorm: 0.92, layerIndex: 0 });
    segs.push({ p1: { x: 0.04, y: pos }, p2: { x: 0.96, y: pos }, lengthNorm: 0.92, layerIndex: 0 });
  }
  // Real room walls forming a corridor x=0.30..0.55
  segs.push({ p1: { x: 0.3, y: 0.25 }, p2: { x: 0.3, y: 0.7 }, lengthNorm: 0.45, layerIndex: 0 });
  segs.push({ p1: { x: 0.55, y: 0.25 }, p2: { x: 0.55, y: 0.7 }, lengthNorm: 0.45, layerIndex: 0 });

  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.42, y: 0.47 },
    mode: 'AUTO_PAIR',
    vectorSegments: segs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(res.primarySpan);
  // Real walls are 0.25 apart = 2500 mm (must NOT snap to 0.055 = 550 mm drafting grid spacing!)
  assert.equal(res.primarySpan.trueGapMm, 2500);
});

test('PICK_SOURCE in POINT mode locks open-space clicks or exact corners cleanly and honors axisLock', () => {
  const wallSegs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.2, y: 0.8 }, lengthNorm: 0.6, layerIndex: 0 },
    { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.7, y: 0.2 }, lengthNorm: 0.5, layerIndex: 0 },
    { p1: { x: 0.65, y: 0.2 }, p2: { x: 0.65, y: 0.8 }, lengthNorm: 0.6, layerIndex: 0 },
  ];

  // 1) Open-space click far from any edge still creates a MANUAL POINT lock right where user clicked
  const openPick = findClearanceSourceAtPoint({
    cursorNorm: { x: 0.35, y: 0.52 },
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    preferredAnchorMode: 'POINT',
    snapToEdges: true,
    tolerancePx: 10,
  });
  assert.ok(openPick);
  assert.equal(openPick.kind, 'MANUAL');
  assert.equal(openPick.anchorMode, 'POINT');
  assert.deepEqual(openPick.anchorHint, { x: 0.35, y: 0.52 });

  // Moving target cursor away from locked open start keeps p1 pinned strictly at (0.35, 0.52)
  const openProbe = resolveClearanceProbe({
    cursorNorm: { x: 0.648, y: 0.6 },
    mode: 'PICK_SOURCE',
    lockedSource: openPick,
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
    zoom: 1,
    snapToEdges: true,
    axisLock: 'H',
  });
  assert.ok(openProbe.primarySpan);
  assert.deepEqual(openProbe.primarySpan.p1, { x: 0.35, y: 0.52 });
  assert.equal(openProbe.primarySpan.p2.y, 0.52);
  assert.equal(openProbe.primarySpan.p2.x, 0.65);
  assert.equal(openProbe.primarySpan.orientation, 'H');

  // 2) Clicking near corner (0.2, 0.2) within tolerance snaps anchorHint cleanly to the exact corner without sliding along edges
  const cornerPick = findClearanceSourceAtPoint({
    cursorNorm: { x: 0.204, y: 0.204 },
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    preferredAnchorMode: 'POINT',
    snapToEdges: true,
    tolerancePx: 12,
  });
  assert.ok(cornerPick);
  assert.equal(cornerPick.anchorMode, 'POINT');
  assert.deepEqual(cornerPick.anchorHint, { x: 0.2, y: 0.2 });

  // Moving pointer elsewhere does NOT slide p1 away from corner (0.2, 0.2)
  const cornerProbe = resolveClearanceProbe({
    cursorNorm: { x: 0.5, y: 0.6 },
    mode: 'PICK_SOURCE',
    lockedSource: cornerPick,
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
    snapToEdges: false,
  });
  assert.ok(cornerProbe.primarySpan);
  assert.deepEqual(cornerProbe.primarySpan.p1, { x: 0.2, y: 0.2 });
  assert.deepEqual(cornerProbe.primarySpan.p2, { x: 0.5, y: 0.6 });
});

test('Free Aim (snapToEdges: false) starts at exact cursor position in both PICK_SOURCE and AUTO_PAIR', () => {
  const wallSegs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.2, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.6, y: 0.1 }, p2: { x: 0.6, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
  ];

  // Even clicking very close (0.203, 0.5) to wall x=0.20 ignores edge snap when snapToEdges=false
  const freePick = findClearanceSourceAtPoint({
    cursorNorm: { x: 0.203, y: 0.5 },
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    preferredAnchorMode: 'EDGE',
    snapToEdges: false,
    tolerancePx: 20,
  });
  assert.ok(freePick);
  assert.equal(freePick.kind, 'MANUAL');
  assert.deepEqual(freePick.anchorHint, { x: 0.203, y: 0.5 });

  // AUTO_PAIR with snapToEdges=false measures directly from cursor position outward instead of wall-to-wall spanning
  const freeAuto = resolveClearanceProbe({
    cursorNorm: { x: 0.35, y: 0.5 },
    mode: 'AUTO_PAIR',
    snapToEdges: false,
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });
  assert.ok(freeAuto.primarySpan);
  assert.deepEqual(freeAuto.primarySpan.p1, { x: 0.35, y: 0.5 });
  assert.equal(freeAuto.primarySpan.p2.x, 0.2);
  assert.equal(freeAuto.primarySpan.trueGapMm, 1500);
});

test('resolveLiveClearanceGapMm recomputes dynamically on handle drag & calibration change while keeping 0mm Z-clash markers', () => {
  const savedItem: MeasurementItem = {
    id: 'clr-dyn-1',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.2, y: 0.5 },
      { x: 0.25, y: 0.5 },
    ],
    label: 'Clearance',
    color: '#22D3EE',
    strokeWidth: 2,
    createdAt: 1,
    clearanceMeta: {
      mode: 'AUTO_PAIR',
      sourceKind: 'DUCT_OUTER',
      targetKind: 'CAD_WALL',
      orientation: 'H',
      trueGapMm: 500, // Stale snapshot value
      minClearanceMm: 200,
    },
  };

  // Dragged shorter to 0.215 (150mm clash under 200mm limit!) despite stale trueGapMm=500
  const draggedItem: MeasurementItem = {
    ...savedItem,
    points: [
      { x: 0.2, y: 0.5 },
      { x: 0.215, y: 0.5 },
    ],
  };
  assert.equal(resolveLiveClearanceGapMm(draggedItem, CALIBRATION_10M, 1000, 1000), 150);

  // Recalibrating page doubles scale -> 300mm pass!
  const cal20m: PageCalibration = { ...CALIBRATION_10M, realLength: 20000 };
  assert.equal(resolveLiveClearanceGapMm(draggedItem, cal20m, 1000, 1000), 300);

  // Zero-length 3D crossing clash keeps 0mm
  const zClashItem: MeasurementItem = {
    ...savedItem,
    points: [
      { x: 0.4, y: 0.4 },
      { x: 0.402, y: 0.402 },
    ],
    clearanceMeta: {
      mode: 'AUTO_PAIR',
      sourceKind: 'DUCT_OUTER',
      targetKind: 'DUCT_OUTER',
      orientation: 'PERP',
      trueGapMm: 0,
      isVerticalClash: true,
      verticalGapMm: -50,
    },
  };
  assert.equal(resolveLiveClearanceGapMm(zClashItem, CALIBRATION_10M, 1000, 1000), 0);
});

test('filterDenseHatchNoise removes >1,100 dense hatch segments instead of hitting a 900-edge bypass cliff', () => {
  const segs: PdfVectorSegment[] = [
    // Real target wall at x = 0.20 and x = 0.70
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.2, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.7, y: 0.1 }, p2: { x: 0.7, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
  ];
  // Add 1,150 dense short parallel diagonal hatch strokes spanning x=[0.35..0.55], y=[0.35..0.65]
  for (let r = 0; r < 23; r++) {
    for (let c = 0; c < 50; c++) {
      const hx = 0.36 + c * 0.0035;
      const hy = 0.38 + r * 0.01;
      segs.push({
        p1: { x: hx, y: hy },
        p2: { x: hx + 0.004, y: hy + 0.004 },
        lengthNorm: 0.0056,
        layerIndex: 0,
      });
    }
  }
  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.45, y: 0.5 },
    mode: 'AUTO_PAIR',
    vectorSegments: segs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });
  assert.ok(res.primarySpan);
  // Hatch fill was stripped cleanly, so span locks across true structural walls x=0.20 <-> x=0.70 (5000mm)
  assert.equal(res.primarySpan.trueGapMm, 5000);
});

test('PICK_SOURCE EDGE mode never self-snaps onto locked CAD wall chain edges', () => {
  const wallSegs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.2, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
    { p1: { x: 0.6, y: 0.1 }, p2: { x: 0.6, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
  ];
  const lockedLeftWall = findClearanceSourceAtPoint({
    cursorNorm: { x: 0.201, y: 0.5 },
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    preferredAnchorMode: 'EDGE',
    tolerancePx: 18,
  });
  assert.ok(lockedLeftWall);
  assert.equal(lockedLeftWall.edges.length, 1);

  // Hover very close to the locked wall x=0.201 while snapping is ON: must not self-snap onto x=0.2 and zero out!
  const probeNearLocked = resolveClearanceProbe({
    cursorNorm: { x: 0.204, y: 0.5 },
    mode: 'PICK_SOURCE',
    lockedSource: lockedLeftWall,
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
    snapToEdges: true,
    zoom: 1,
  });
  assert.ok(probeNearLocked.primarySpan);
  assert.equal(probeNearLocked.primarySpan.p1.x, 0.2);
  assert.ok(probeNearLocked.primarySpan.p2.x > 0.202);
  assert.equal(probeNearLocked.primarySpan.trueGapMm, 40);
});


