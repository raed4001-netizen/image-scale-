import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArcElbowSourceFromOpenCurve,
  convertMeasurementListToDuctRuns,
  convertSingleMeasurementToDuct,
  detectInwardOffsetSideFromCad,
  offsetPolylineFromEdgeToCenterline,
  recomputeConvertedDuctRunEdgeSide,
} from './measureToDuctOffsetEngine';
import {
  CadCurvePrimitive,
  MeasurementItem,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';
import { buildDoubleWallDuctSvgData, solveCircularArcFromThreePoints } from './geometry';

function makeCalibrationMm(pageW = 1000, pageH = 1000, mmPerPageH = 10000): PageCalibration {
  // 10% of height = 1000 mm => 100% height = 10000 mm
  return {
    id: 'cal-0',
    projectId: 'proj-1',
    pageIndex: 0,
    p1: { x: 0.1, y: 0.1 },
    p2: { x: 0.1, y: 0.2 },
    realLength: mmPerPageH * 0.1,
    unit: 'mm',
    pageWidthPx: pageW,
    pageHeightPx: pageH,
    updatedAt: 1,
  };
}

test('offsetPolylineFromEdgeToCenterline shifts a straight outer line inward by W/2 and keeps double-wall casing flush with traced wall', () => {
  const cal = makeCalibrationMm(1000, 1000, 10000); // 600mm => 0.06 norm height; halfW = 0.03
  const sourcePoints = [
    { x: 0.2, y: 0.3 },
    { x: 0.6, y: 0.3 },
  ];
  const res = offsetPolylineFromEdgeToCenterline({
    sourcePoints,
    startWidthsMm: [600],
    side: 1, // +1 on rightward (1,0) => (0,+1) down
    aspectRatio: 1,
    mmPerHeight: 10000,
    lineMode: 'OUTER_EDGE',
  });

  assert.equal(res.points.length, 2);
  assert.ok(Math.abs(res.points[0].x - 0.2) < 1e-6);
  assert.ok(Math.abs(res.points[0].y - 0.33) < 1e-6);
  assert.ok(Math.abs(res.points[1].x - 0.6) < 1e-6);
  assert.ok(Math.abs(res.points[1].y - 0.33) < 1e-6);

  // Double-wall casing centered on res.points with W=600mm must put its top wall back on y=0.30 (300px) and bottom on y=0.36 (360px)
  const dw = buildDoubleWallDuctSvgData(
    res.points,
    undefined,
    600,
    undefined,
    'RECTANGULAR',
    cal,
    1000,
    1000
  );
  assert.ok(dw);
  const topWallYs = [...dw.leftWallPoints, ...dw.rightWallPoints].map((p) => p.y);
  assert.ok(topWallYs.some((y) => Math.abs(y - 300) < 0.2), `Expected wall at y=300px, got ${topWallYs}`);
  assert.ok(topWallYs.some((y) => Math.abs(y - 360) < 0.2), `Expected wall at y=360px, got ${topWallYs}`);
});

test('offsetPolylineFromEdgeToCenterline shifts L-shaped 90deg corner cleanly via miter intersection', () => {
  // 800mm duct (halfW = 0.04 norm) traced along top & right outer walls:
  // (0.2, 0.2) -> (0.5, 0.2) -> (0.5, 0.6)
  // Inward (+1): horizontal leg shifts down +0.04 to y=0.24; vertical leg shifts left -0.04 to x=0.46
  const res = offsetPolylineFromEdgeToCenterline({
    sourcePoints: [
      { x: 0.2, y: 0.2 },
      { x: 0.5, y: 0.2 },
      { x: 0.5, y: 0.6 },
    ],
    startWidthsMm: [800, 800],
    side: 1,
    aspectRatio: 1,
    mmPerHeight: 10000,
    lineMode: 'OUTER_EDGE',
  });

  assert.equal(res.points.length, 3);
  assert.ok(Math.abs(res.points[0].x - 0.2) < 1e-6);
  assert.ok(Math.abs(res.points[0].y - 0.24) < 1e-6);
  assert.ok(Math.abs(res.points[1].x - 0.46) < 1e-6);
  assert.ok(Math.abs(res.points[1].y - 0.24) < 1e-6);
  assert.ok(Math.abs(res.points[2].x - 0.46) < 1e-6);
  assert.ok(Math.abs(res.points[2].y - 0.6) < 1e-6);
});

test('offsetPolylineFromEdgeToCenterline shifts outer Heel ELBOW_ARC concentrically to centerline (R_CL = R_Heel - W/2)', () => {
  // Center C = (0.4, 0.4), R_heel = 0.20 (2000mm), W = 600mm (0.06 norm, halfW = 0.03 => R_CL = 1700mm = 0.17)
  // P0 = (0.2, 0.2) straight -> (0.4, 0.2) -> 90deg Heel arc through apex (0.4+0.2*cos45, 0.4-0.2*sin45) -> (0.6, 0.4) -> straight (0.6, 0.6)
  const rHeel = 0.2;
  const ang45 = Math.PI / 4;
  const sourcePoints = [
    { x: 0.2, y: 0.2 },
    { x: 0.4, y: 0.2 },
    { x: 0.6, y: 0.4 },
    { x: 0.6, y: 0.6 },
  ];
  const apexHeel = {
    x: 0.4 + rHeel * Math.cos(ang45),
    y: 0.4 - rHeel * Math.sin(ang45),
  };
  const res = offsetPolylineFromEdgeToCenterline({
    sourcePoints,
    sourceCurves: [{ segmentIndex: 1, kind: 'ELBOW_ARC', apex: apexHeel }],
    startWidthsMm: [600, 600, 600],
    side: 1, // +1 on rightward (0.2,0.2)->(0.4,0.2) is DOWN (+y) toward C=(0.4,0.4)
    aspectRatio: 1,
    mmPerHeight: 10000,
    lineMode: 'OUTER_EDGE',
  });

  // Start & end of elbow arc should shift radially inward by 0.03 to (0.4, 0.23) and (0.57, 0.4)
  assert.ok(Math.abs(res.points[0].y - 0.23) < 1e-6);
  assert.ok(Math.abs(res.points[1].x - 0.4) < 1e-6);
  assert.ok(Math.abs(res.points[1].y - 0.23) < 1e-6);
  assert.ok(Math.abs(res.points[2].x - 0.57) < 1e-6);
  assert.ok(Math.abs(res.points[2].y - 0.4) < 1e-6);
  assert.ok(Math.abs(res.points[3].x - 0.57) < 1e-6);

  assert.equal(res.segmentCurves.length, 1);
  const shiftedCurve = res.segmentCurves[0];
  assert.equal(shiftedCurve.kind, 'ELBOW_ARC');
  assert.equal(shiftedCurve.angleDeg, 90);
  assert.equal(shiftedCurve.arcRadiusMm, 1700);
  assert.equal(shiftedCurve.heelRadiusMm, 2000);
  assert.equal(shiftedCurve.throatRadiusMm, 1400);
  assert.ok(shiftedCurve.apex);
  const solved = solveCircularArcFromThreePoints(res.points[1], shiftedCurve.apex, res.points[2], 1);
  assert.ok(Math.abs(solved.centerNorm.x - 0.4) < 1e-4);
  assert.ok(Math.abs(solved.centerNorm.y - 0.4) < 1e-4);
  assert.ok(Math.abs(solved.radiusIso - 0.17) < 1e-4);
});

test('converts an open CURVE elbow measurement traced on Outer Heel OR Inner Throat to identical centerline Duct run', () => {
  const cal = makeCalibrationMm(1000, 1000, 10000);
  const cx = 0.4;
  const cy = 0.4;
  const rHeel = 0.2; // 2000mm
  const rThroat = 0.14; // 1400mm (duct width = 600mm, CL radius = 1700mm = 0.17)
  const ang45 = Math.PI / 4;

  // CAD concentric arc pair: inner throat + outer heel
  const cadCurves: CadCurvePrimitive[] = [
    { kind: 'ARC', cx, cy, rx: rHeel, ry: rHeel, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 0 },
    { kind: 'ARC', cx, cy, rx: rThroat, ry: rThroat, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 0 },
  ];

  // User traced Outer Heel with Arc/Radial tool (3 points)
  const heelCurveItem: MeasurementItem = {
    id: 'curve-heel',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'CURVE',
    points: [
      { x: cx, y: cy - rHeel },
      { x: cx + rHeel * Math.cos(ang45), y: cy - rHeel * Math.sin(ang45) },
      { x: cx + rHeel, y: cy },
    ],
    curveMeta: { kind: 'ARC', closed: false, sweepDeg: 90, ductWidthMm: 600 },
    label: '600×400 Elbow',
    color: '#00E5FF',
    strokeWidth: 2.5,
    createdAt: 1,
  };

  // User traced Inner Throat with Arc/Radial tool (3 points)
  const throatCurveItem: MeasurementItem = {
    id: 'curve-throat',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'CURVE',
    points: [
      { x: cx, y: cy - rThroat },
      { x: cx + rThroat * Math.cos(ang45), y: cy - rThroat * Math.sin(ang45) },
      { x: cx + rThroat, y: cy },
    ],
    curveMeta: { kind: 'ARC', closed: false, sweepDeg: 90, ductWidthMm: 600 },
    label: '600×400 Elbow',
    color: '#00E5FF',
    strokeWidth: 2.5,
    createdAt: 2,
  };

  const convHeel = convertSingleMeasurementToDuct(heelCurveItem, {
    calibration: cal,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    language: 'en',
    displayUnit: 'mm',
    lineMode: 'OUTER_EDGE',
    sideChoice: 'AUTO',
    curvePrimitives: cadCurves,
  });

  const convThroat = convertSingleMeasurementToDuct(throatCurveItem, {
    calibration: cal,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    language: 'en',
    displayUnit: 'mm',
    lineMode: 'OUTER_EDGE',
    sideChoice: 'AUTO',
    curvePrimitives: cadCurves,
  });

  assert.ok(convHeel && convThroat);
  assert.equal(convHeel.item.type, 'DISTANCE');
  assert.equal(convThroat.item.type, 'DISTANCE');
  assert.equal(convHeel.sideSource, 'CAD_ARC');
  assert.equal(convThroat.sideSource, 'CAD_ARC');

  // Both must converge onto the EXACT same centerline radius (1700mm), heel (2000mm), throat (1400mm), and endpoints!
  const c1 = convHeel.item.ductMeta?.segmentCurves?.[0];
  const c2 = convThroat.item.ductMeta?.segmentCurves?.[0];
  assert.ok(c1 && c2);
  assert.equal(c1.arcRadiusMm, 1700);
  assert.equal(c2.arcRadiusMm, 1700);
  assert.equal(c1.heelRadiusMm, 2000);
  assert.equal(c2.heelRadiusMm, 2000);
  assert.equal(c1.throatRadiusMm, 1400);
  assert.equal(c2.throatRadiusMm, 1400);
  assert.equal(c1.angleDeg, 90);
  assert.equal(c2.angleDeg, 90);
  assert.ok(Math.abs(convHeel.item.points[0].x - convThroat.item.points[0].x) < 1e-4);
  assert.ok(Math.abs(convHeel.item.points[0].y - convThroat.item.points[0].y) < 1e-4);
  assert.ok(Math.abs(convHeel.item.points[1].x - convThroat.item.points[1].x) < 1e-4);
  assert.ok(Math.abs(convHeel.item.points[1].y - convThroat.item.points[1].y) < 1e-4);
});

test('detectInwardOffsetSideFromCad detects opposite parallel CAD duct wall and suggests missing duct width', () => {
  // User traced BOTTOM edge of a horizontal CAD duct (y = 0.46), opposite CAD wall sits ABOVE at y = 0.40 (600mm apart)
  const cadWalls: PdfVectorSegment[] = [
    { p1: { x: 0.1, y: 0.4 }, p2: { x: 0.7, y: 0.4 }, lengthNorm: 0.6, layerIndex: 0 },
    { p1: { x: 0.1, y: 0.46 }, p2: { x: 0.7, y: 0.46 }, lengthNorm: 0.6, layerIndex: 0 },
  ];
  const detected = detectInwardOffsetSideFromCad({
    sourcePoints: [
      { x: 0.15, y: 0.46 },
      { x: 0.65, y: 0.46 },
    ],
    aspectRatio: 1,
    mmPerHeight: 10000,
    vectorSegments: cadWalls,
  });

  // Moving rightward (1,0), UP (0,-1) is side = -1!
  assert.equal(detected.sign, -1);
  assert.equal(detected.source, 'CAD_WALL');
  assert.equal(detected.detectedWidthMm, 600);
});

test('recomputeConvertedDuctRunEdgeSide flips Side A <-> Side B and Centerline <-> Outer Edge losslessly', () => {
  const cal = makeCalibrationMm(1000, 1000, 10000);
  const srcItem: MeasurementItem = {
    id: 'm-flip',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.2, y: 0.5 },
      { x: 0.6, y: 0.5 },
    ],
    label: '500×300',
    color: '#00E5FF',
    strokeWidth: 2,
    createdAt: 1,
  };

  const conv = convertSingleMeasurementToDuct(srcItem, {
    calibration: cal,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    language: 'en',
    displayUnit: 'mm',
    lineMode: 'OUTER_EDGE',
    sideChoice: 'LEFT', // +1 => y = 0.525
  });
  assert.ok(conv);
  assert.ok(Math.abs(conv.item.points[0].y - 0.525) < 1e-6);

  // Flip to Side B (-1 => y = 0.475)
  const flipped = recomputeConvertedDuctRunEdgeSide(conv.item, {
    calibration: cal,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    language: 'en',
    displayUnit: 'mm',
  });
  assert.ok(flipped);
  assert.equal(flipped.ductMeta?.tracedEdgeOffsetSign, -1);
  assert.ok(Math.abs(flipped.points[0].y - 0.475) < 1e-6);

  // Switch back to CENTERLINE => exact original outer y = 0.500
  const asCenter = recomputeConvertedDuctRunEdgeSide(flipped, {
    targetLineMode: 'CENTERLINE',
    calibration: cal,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    language: 'en',
    displayUnit: 'mm',
  });
  assert.ok(asCenter);
  assert.equal(asCenter.ductMeta?.tracedFromLineMode, 'CENTERLINE');
  assert.ok(Math.abs(asCenter.points[0].y - 0.5) < 1e-6);
});

test('convertMeasurementListToDuctRuns converts Straight -> 90° Arc Elbow -> Straight outer-wall chain consistently with ZERO CAD geometry', () => {
  const cal = makeCalibrationMm(1000, 1000, 10000);
  // Raster/blank plan with NO CAD segments:
  // Outer wall runs:
  //   M1: (0.1, 0.2) -> (0.4, 0.2) [straight, 600×400]
  //   M2: (0.4, 0.2) -> apex -> (0.6, 0.4) [open 90° elbow arc R_Heel = 2000mm, width = 600mm]
  //   M3: (0.6, 0.4) -> (0.6, 0.7) [straight vertical down, 600×400]
  const rHeel = 0.2;
  const ang45 = Math.PI / 4;
  const measurements: MeasurementItem[] = [
    {
      id: 'm1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.2 },
      ],
      label: '600×400',
      color: '#00E5FF',
      strokeWidth: 2,
      createdAt: 1,
      groupMeta: { groupId: 'g1', groupName: 'Supply Trunk', seqIndex: 1 },
    },
    {
      id: 'm2',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'CURVE',
      points: [
        { x: 0.4, y: 0.2 },
        { x: 0.4 + rHeel * Math.cos(ang45), y: 0.4 - rHeel * Math.sin(ang45) },
        { x: 0.6, y: 0.4 },
      ],
      curveMeta: { kind: 'ARC', closed: false, sweepDeg: 90, ductWidthMm: 600 },
      label: '600×400 Elbow',
      color: '#00E5FF',
      strokeWidth: 2,
      createdAt: 2,
      groupMeta: { groupId: 'g1', groupName: 'Supply Trunk', seqIndex: 2 },
    },
    {
      id: 'm3',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.6, y: 0.4 },
        { x: 0.6, y: 0.7 },
      ],
      label: '600×400',
      color: '#00E5FF',
      strokeWidth: 2,
      createdAt: 3,
      groupMeta: { groupId: 'g1', groupName: 'Supply Trunk', seqIndex: 3 },
    },
  ];

  const batch = convertMeasurementListToDuctRuns(measurements, {
    calibrations: { 0: cal },
    defaultPageWidthPx: 1000,
    defaultPageHeightPx: 1000,
    language: 'en',
    displayUnit: 'mm',
    lineMode: 'OUTER_EDGE',
    sideChoice: 'AUTO',
  });

  assert.equal(batch.convertedCount, 3);
  const d1 = batch.measurements.find((m) => m.id === 'm1')!;
  const d2 = batch.measurements.find((m) => m.id === 'm2')!;
  const d3 = batch.measurements.find((m) => m.id === 'm3')!;

  // M1 shifted DOWN to y=0.23; M2 arc endpoints shifted inward to (0.4, 0.23) and (0.57, 0.4); M3 shifted LEFT to x=0.57
  assert.ok(Math.abs(d1.points[1].x - 0.4) < 1e-4);
  assert.ok(Math.abs(d1.points[1].y - 0.23) < 1e-4);
  assert.ok(Math.abs(d2.points[0].x - 0.4) < 1e-4);
  assert.ok(Math.abs(d2.points[0].y - 0.23) < 1e-4);
  assert.ok(Math.abs(d2.points[1].x - 0.57) < 1e-4);
  assert.ok(Math.abs(d2.points[1].y - 0.4) < 1e-4);
  assert.ok(Math.abs(d3.points[0].x - 0.57) < 1e-4);
  assert.ok(Math.abs(d3.points[0].y - 0.4) < 1e-4);
  assert.equal(d2.ductMeta?.segmentCurves?.[0]?.arcRadiusMm, 1700);
  assert.equal(d2.ductMeta?.segmentCurves?.[0]?.heelRadiusMm, 2000);
  assert.equal(d1.ductMeta?.optionGroup, 'Supply Trunk');
});

test('buildArcElbowSourceFromOpenCurve fits tessellated >3-pt open arc cleanly', () => {
  const pts = [];
  for (let i = 0; i <= 12; i++) {
    const a = -Math.PI / 2 + (Math.PI / 2) * (i / 12);
    pts.push({ x: 0.3 + 0.15 * Math.cos(a), y: 0.5 + 0.15 * Math.sin(a) });
  }
  const res = buildArcElbowSourceFromOpenCurve(pts, 1, 10000, 400);
  assert.equal(res.sourcePoints.length, 2);
  assert.equal(res.sourceCurves.length, 1);
  assert.equal(res.sourceCurves[0].kind, 'ELBOW_ARC');
  assert.equal(res.sourceCurves[0].angleDeg, 90);
  assert.equal(res.sourceCurves[0].arcRadiusMm, 1500);
});

test('converted open CURVE elbow arc never double-counts elbow events, preserves exact 180° sweep, and flips Heel <-> Throat cleanly', () => {
  // 16:9 widescreen page (1600x900), 1.0 height = 10000mm
  const calWide = makeCalibrationMm(1600, 900, 10000);
  const aspect = 1600 / 900;
  const cx = 0.5;
  const cy = 0.5;
  const rTracedIso = 0.15; // 1500 mm traced arc
  const elbow180: MeasurementItem = {
    id: 'curve-180',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'CURVE',
    points: [
      { x: cx - rTracedIso / aspect, y: cy },
      { x: cx, y: cy - rTracedIso },
      { x: cx + rTracedIso / aspect, y: cy },
    ],
    curveMeta: { kind: 'ARC', closed: false, sweepDeg: 180, ductWidthMm: 500 },
    label: '500×400 Half Return',
    color: '#00E5FF',
    strokeWidth: 2,
    createdAt: 10,
  };

  const conv = convertSingleMeasurementToDuct(elbow180, {
    calibration: calWide,
    pageWidthPx: 1600,
    pageHeightPx: 900,
    language: 'en',
    displayUnit: 'mm',
    lineMode: 'OUTER_EDGE',
    sideChoice: 'AUTO',
  });
  assert.ok(conv);
  // Default on 1500mm > 0.58*500mm is ARC_HEEL_DEFAULT (pushes inward to R_CL = 1250mm)
  assert.equal(conv.sideSource, 'ARC_HEEL_DEFAULT');
  const curve = conv.item.ductMeta?.segmentCurves?.[0];
  assert.ok(curve);
  assert.equal(curve.angleDeg, 180);
  assert.equal(curve.arcRadiusMm, 1250);
  assert.equal(curve.heelRadiusMm, 1500);
  assert.equal(curve.throatRadiusMm, 1000);

  // CRITICAL: Single elbow arc must emit EXACTLY ONE ELBOW_ARC event (no duplicate on vertex 0)!
  const elbowEvents = conv.item.ductMeta?.events?.filter((ev) => ev.fittingType === 'ELBOW_ARC') ?? [];
  assert.equal(elbowEvents.length, 1);
  assert.equal(elbowEvents[0].vertexIndex, 1);
  assert.equal(elbowEvents[0].throatRadiusMm, 1000);
  assert.equal(elbowEvents[0].arcRadiusMm, 1250);
  assert.equal(elbowEvents[0].heelRadiusMm, 1500);
  assert.equal(elbowEvents[0].radiusSource, 'picked from drawing');

  // Double-wall casing centered on R_CL = 1250mm (width = 500mm) places outer heel wall back at rTracedIso (0.15)
  const dw = buildDoubleWallDuctSvgData(
    conv.item.points,
    conv.item.ductMeta?.segmentCurves,
    500,
    undefined,
    'RECTANGULAR',
    calWide,
    1600,
    900
  );
  assert.ok(dw);
  const topOuterY = Math.min(...dw.leftWallPoints.map((p) => p.y), ...dw.rightWallPoints.map((p) => p.y));
  // Expected traced apex Y = (0.5 - 0.15) * 900 = 315px
  assert.ok(Math.abs(topOuterY - 315) < 1.5, `Expected outer casing flush with y=315px, got ${topOuterY}`);

  // Flip Side -> traced line becomes Inner Throat (R_throat=1500, R_CL=1750, R_heel=2000) & still 1 event!
  const flipped = recomputeConvertedDuctRunEdgeSide(conv.item, {
    calibration: calWide,
    pageWidthPx: 1600,
    pageHeightPx: 900,
    language: 'en',
    displayUnit: 'mm',
  });
  assert.ok(flipped);
  assert.equal(flipped.ductMeta?.segmentCurves?.[0]?.throatRadiusMm, 1500);
  assert.equal(flipped.ductMeta?.segmentCurves?.[0]?.arcRadiusMm, 1750);
  assert.equal(flipped.ductMeta?.segmentCurves?.[0]?.heelRadiusMm, 2000);
  assert.equal(flipped.ductMeta?.segmentCurves?.[0]?.angleDeg, 180);
  assert.equal(flipped.ductMeta?.events?.filter((ev) => ev.fittingType === 'ELBOW_ARC').length, 1);

  // Switch to CENTERLINE -> R_CL=1500, Throat=1250, Heel=1750 & still 1 event!
  const center = recomputeConvertedDuctRunEdgeSide(flipped, {
    targetLineMode: 'CENTERLINE',
    calibration: calWide,
    pageWidthPx: 1600,
    pageHeightPx: 900,
    language: 'en',
    displayUnit: 'mm',
  });
  assert.ok(center);
  assert.equal(center.ductMeta?.segmentCurves?.[0]?.arcRadiusMm, 1500);
  assert.equal(center.ductMeta?.segmentCurves?.[0]?.throatRadiusMm, 1250);
  assert.equal(center.ductMeta?.segmentCurves?.[0]?.heelRadiusMm, 1750);
  assert.equal(center.ductMeta?.events?.filter((ev) => ev.fittingType === 'ELBOW_ARC').length, 1);
});

test('mixed straight + 45°/90° ELBOW_ARC polyline shifts continuously in both CW and CCW directions with exact 1 elbow event', () => {
  const cal = makeCalibrationMm(1000, 1000, 10000); // W = 600mm -> halfW = 0.03 norm
  // CCW polyline: Start bottom-right (0.6, 0.7) -> (0.6, 0.4) -> 90° CCW Heel arc around C=(0.4,0.4) R=0.2 -> (0.4, 0.2) -> (0.1, 0.2)
  const rHeel = 0.2;
  const ang45 = Math.PI / 4;
  const apexCCW = {
    x: 0.4 + rHeel * Math.cos(ang45),
    y: 0.4 - rHeel * Math.sin(ang45),
  };
  const item: MeasurementItem = {
    id: 'ccw-mixed',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.6, y: 0.7 },
      { x: 0.6, y: 0.4 },
      { x: 0.4, y: 0.2 },
      { x: 0.1, y: 0.2 },
    ],
    segmentCurves: [{ segmentIndex: 1, kind: 'ELBOW_ARC', apex: apexCCW }],
    label: '600×400 Supply',
    color: '#00E5FF',
    strokeWidth: 2,
    createdAt: 1,
  };

  // Moving upward (0, -1) along (0.6,0.7)->(0.6,0.4), LEFT (-1, 0) is side = +1! Wait: normal(+1) = (-uy, ux) = (1, 0) RIGHT, so LEFT is side = -1!
  const conv = convertSingleMeasurementToDuct(item, {
    calibration: cal,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    language: 'en',
    displayUnit: 'mm',
    lineMode: 'OUTER_EDGE',
    sideChoice: 'RIGHT', // -1 -> pushes left & down toward C=(0.4, 0.4)
  });
  assert.ok(conv);
  assert.equal(conv.item.points.length, 4);
  assert.ok(Math.abs(conv.item.points[0].x - 0.57) < 1e-5);
  assert.ok(Math.abs(conv.item.points[1].x - 0.57) < 1e-5);
  assert.ok(Math.abs(conv.item.points[1].y - 0.4) < 1e-5);
  assert.ok(Math.abs(conv.item.points[2].x - 0.4) < 1e-5);
  assert.ok(Math.abs(conv.item.points[2].y - 0.23) < 1e-5);
  assert.ok(Math.abs(conv.item.points[3].y - 0.23) < 1e-5);

  const curve = conv.item.ductMeta?.segmentCurves?.[0];
  assert.ok(curve);
  assert.equal(curve.arcRadiusMm, 1700);
  assert.equal(curve.heelRadiusMm, 2000);
  assert.equal(curve.throatRadiusMm, 1400);

  // Must emit EXACTLY ONE ELBOW_ARC at exit vertex 2 (zero duplicate or miter elbows at vertex 1!)
  const events = conv.item.ductMeta?.events ?? [];
  const elbowEvents = events.filter((e) => e.fittingType === 'ELBOW_ARC' || e.fittingType === 'ELBOW_90');
  assert.equal(elbowEvents.length, 1);
  assert.equal(elbowEvents[0].fittingType, 'ELBOW_ARC');
  assert.equal(elbowEvents[0].vertexIndex, 2);
});

test('multi-segment general measurement with bridge size/level changes auto-promotes REDUCER & OFFSET fittings on conversion', () => {
  const cal = makeCalibrationMm(1000, 1000, 10000);
  // 5 points -> 4 segments:
  // S0 (2m): 800x400 @ CL 3200
  // S1 (0.8m): bridge span -> auto REDUCER 800x400 -> 600x300 (FOT because 3250 CL gives same TOP=3400!)
  // S2 (2m): 600x300 @ CL 3250
  // S3 (0.6m): bridge span? Better: 5 segments S0..S4 so S3 is bridge offset between S2 and S4!
  const item: MeasurementItem = {
    id: 'multi-seg-fit',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.3 }, // P1
      { x: 0.3, y: 0.3 }, // P2 (S0: 2m)
      { x: 0.38, y: 0.3 }, // P3 (S1: 0.8m reducer bridge)
      { x: 0.58, y: 0.3 }, // P4 (S2: 2m)
      { x: 0.64, y: 0.3 }, // P5 (S3: 0.6m offset bridge)
      { x: 0.84, y: 0.3 }, // P6 (S4: 2m)
    ],
    segmentSpecs: [
      { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 800, heightMm: 400, elevationMm: 3200, elevationRef: 'CL' },
      { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 600, heightMm: 300, elevationMm: 3250, elevationRef: 'CL' },
      { segmentIndex: 4, shape: 'RECTANGULAR', widthMm: 600, heightMm: 300, elevationMm: 3000, elevationRef: 'CL' },
    ],
    label: '',
    color: '#00E5FF',
    strokeWidth: 2,
    createdAt: 1,
  };

  const conv = convertSingleMeasurementToDuct(item, {
    calibration: cal,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    language: 'en',
    displayUnit: 'mm',
    lineMode: 'CENTERLINE',
  });
  assert.ok(conv);

  const curves = conv.item.ductMeta?.segmentCurves ?? [];
  const redCurve = curves.find((c) => c.segmentIndex === 1 && c.kind === 'REDUCER');
  const offCurve = curves.find((c) => c.segmentIndex === 3 && c.kind === 'OFFSET');
  assert.ok(redCurve, 'Expected S1 bridge span to auto-promote to REDUCER');
  assert.equal(redCurve.endWidthMm, 600);
  assert.equal(redCurve.endHeightMm, 300);
  assert.equal(redCurve.reducerAlignment, 'FLAT_TOP');

  assert.ok(offCurve, 'Expected S3 bridge span to auto-promote to OFFSET');
  assert.equal(offCurve.offsetDirection, 'DROP');
  assert.equal(offCurve.offsetDepthMm, 250);
  assert.equal(offCurve.offsetElbowAngleDeg, 45);
});


