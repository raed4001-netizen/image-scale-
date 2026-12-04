import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDuctOuterCasingProfiles,
  classifyCadLayerSurfaceKind,
  evaluateClearanceStatus,
  findClearanceSourceAtPoint,
  normalizeMinClearanceMm,
  resolveClearanceProbe,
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

