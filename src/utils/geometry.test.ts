import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDoubleWallDuctSvgData,
  convertArea,
  convertLength,
  computeAngleDegrees,
  computeMeasurementsTotals,
  computePolygonMetrics,
  computePolylineMetrics,
  computeViewportNormBounds,
  computeSegmentEndpointIndices,
  findHitDuctSegmentIndex,
  findHitTarget,
  formatDistanceLabel,
  getDuctSegmentAnchorNorm,
  getPixelsPerDisplayUnit,
  getScaleFactorPerHeight,
  normalizeSelectedVertexIndices,
  selectVisibleBulkMeasurementIds,
  toggleMultiVertexSelection,
  translateSelectedVertices,
} from './geometry';
import {
  buildShapeBreakdown,
  computeLayerDetectedSummary,
  filterLayersByCriteria,
} from './cadGeometry';
import { applyOrthoLock, findLayerAtCanvasPoint, HVAC_POLAR_ANGLES_DEG } from './snapEngine';
import { CadDetectedShape, CadLayerInfo, MeasurementItem, PageCalibration } from '../types/scalemeter';

test('convertLength and convertArea handle metric and imperial conversions accurately', () => {
  assert.ok(Math.abs(convertLength(2.5, 'm', 'cm') - 250) < 1e-9);
  assert.ok(Math.abs(convertLength(12, 'in', 'ft') - 1) < 1e-9);
  assert.ok(Math.abs(convertArea(1, 'm', 'cm') - 10000) < 1e-6);
});

test('calibration math stays invariant across re-rendered DPIs via isotropic height normalization', () => {
  const calibration: PageCalibration = {
    id: 'proj:0',
    projectId: 'proj',
    pageIndex: 0,
    p1: { x: 0.1, y: 0.2 },
    p2: { x: 0.6, y: 0.2 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 2000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  // aspect = 2.0 => horizontal span 0.5 => 1.0 isotropic height unit = 10 m
  const factorM = getScaleFactorPerHeight(calibration, 'm');
  assert.ok(factorM !== null && Math.abs(factorM - 10) < 1e-6);

  const pxPerMeterAt2000 = getPixelsPerDisplayUnit(calibration, 'm', 2000);
  assert.ok(pxPerMeterAt2000 !== null && Math.abs(pxPerMeterAt2000 - 200) < 1e-6);

  // Measure a vertical distance of 0.25 normalized height (= 2.5m regardless of canvas size)
  const dist = formatDistanceLabel(
    { x: 0.2, y: 0.1 },
    { x: 0.2, y: 0.35 },
    4000,
    2000,
    calibration,
    'm',
    'en'
  );
  assert.equal(dist.calibrated, true);
  assert.ok(Math.abs(dist.value - 2.5) < 1e-6);
});

test('computeAngleDegrees and computePolygonMetrics compute exact 90-degree corners and room area', () => {
  const angle = computeAngleDegrees(
    { x: 0.6, y: 0.5 },
    { x: 0.5, y: 0.5 },
    { x: 0.5, y: 0.3 },
    2.0
  );
  assert.ok(Math.abs(angle - 90) < 1e-6);

  const calibration: PageCalibration = {
    id: 'proj:0',
    projectId: 'proj',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 2000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  // Rectangle in isotropic space: dx = 0.2 * 2 = 0.4 (4m), dy = 0.5 (5m) => area 20 m², perimeter 18 m
  const poly = computePolygonMetrics(
    [
      { x: 0.1, y: 0.1 },
      { x: 0.3, y: 0.1 },
      { x: 0.3, y: 0.6 },
      { x: 0.1, y: 0.6 },
    ],
    2000,
    1000,
    calibration,
    'm',
    'en'
  );

  assert.equal(poly.calibrated, true);
  assert.ok(Math.abs(poly.areaValue - 20) < 1e-6);
  assert.ok(Math.abs(poly.perimeterValue - 18) < 1e-6);
});

test('computePolylineMetrics and findHitTarget support multi-segment DISTANCE polylines', () => {
  const calibration: PageCalibration = {
    id: 'proj:0',
    projectId: 'proj',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  // L-shaped polyline: (0.1,0.1) -> (0.4,0.1) [3m] -> (0.4,0.5) [4m] => total 7m, midpoint at arc 3.5m
  const pts = [
    { x: 0.1, y: 0.1 },
    { x: 0.4, y: 0.1 },
    { x: 0.4, y: 0.5 },
  ];
  const calibratedPoly = computePolylineMetrics(pts, 1000, 1000, calibration, 'm', 'en');
  assert.equal(calibratedPoly.calibrated, true);
  assert.equal(calibratedPoly.segmentDistances.length, 2);
  assert.ok(Math.abs(calibratedPoly.totalValue - 7) < 1e-6);
  assert.ok(Math.abs(calibratedPoly.labelAnchor.x - 0.4) < 1e-6);
  assert.ok(Math.abs(calibratedPoly.labelAnchor.y - 0.15) < 1e-6);

  // Uncalibrated pixel mode: 300px + 400px = 700 px
  const pixelPoly = computePolylineMetrics(pts, 1000, 1000, undefined, 'm', 'en');
  assert.equal(pixelPoly.calibrated, false);
  assert.ok(Math.abs(pixelPoly.totalValue - 700) < 1e-6);

  const item: MeasurementItem = {
    id: 'poly-1',
    projectId: 'proj',
    pageIndex: 0,
    type: 'DISTANCE',
    points: pts,
    label: '',
    color: '#00E5FF',
    strokeWidth: 2,
    createdAt: 1,
  };

  // Hitting the 2nd leg body selects MEASUREMENT_BODY with segmentIndex 1
  const hitBody = findHitTarget({ x: 0.402, y: 0.35 }, 1000, 1000, calibration, [item], 12);
  assert.deepEqual(hitBody, { kind: 'MEASUREMENT_BODY', itemId: 'poly-1', segmentIndex: 1 });

  // Hitting the middle vertex selects MEASUREMENT_HANDLE index 1
  const hitHandle = findHitTarget({ x: 0.4, y: 0.1 }, 1000, 1000, calibration, [item], 12);
  assert.deepEqual(hitHandle, { kind: 'MEASUREMENT_HANDLE', itemId: 'poly-1', pointIndex: 1 });
});

test('buildShapeBreakdown computes calibrated edges, turn angles, longestEdgeIndex, BBox, and resolves layer', () => {
  const calibration: PageCalibration = {
    id: 'proj:0',
    projectId: 'proj',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };
  const layers: CadLayerInfo[] = [
    { index: 0, name: '0', color: '#111827', defaultVisible: true, entityCount: 0 },
    { index: 1, name: 'A-WALL', color: '#ef4444', defaultVisible: true, entityCount: 12 },
  ];

  // Open L-shape: 3m right, then 5m down (longest edge index = 1)
  const openBreakdown = buildShapeBreakdown(
    [
      { x: 0.1, y: 0.1 },
      { x: 0.4, y: 0.1 },
      { x: 0.4, y: 0.6 },
    ],
    false,
    'POLYLINE',
    1000,
    1000,
    calibration,
    'm',
    'en',
    1,
    layers
  );
  assert.equal(openBreakdown.segmentCount, 2);
  assert.equal(openBreakdown.vertexCount, 3);
  assert.equal(openBreakdown.longestEdgeIndex, 1);
  assert.equal(openBreakdown.layer?.name, 'A-WALL');
  assert.ok(openBreakdown.totalCalibratedLength !== null && Math.abs(openBreakdown.totalCalibratedLength - 8) < 1e-6);
  assert.equal(openBreakdown.areaText, null);
  assert.ok(Math.abs(openBreakdown.edges[0].bearingDeg - 0) < 1e-3);
  assert.ok(Math.abs(openBreakdown.edges[1].bearingDeg - 270) < 1e-3);
  assert.ok(openBreakdown.edges[1].turnAngleDeg !== undefined && Math.abs(openBreakdown.edges[1].turnAngleDeg - -90) < 1e-3);

  // Closed rectangle 4m x 3m => area 12 m², perimeter 14 m
  const closedBreakdown = buildShapeBreakdown(
    [
      { x: 0.1, y: 0.1 },
      { x: 0.5, y: 0.1 },
      { x: 0.5, y: 0.4 },
      { x: 0.1, y: 0.4 },
    ],
    true,
    'POLYGON',
    1000,
    1000,
    calibration,
    'm',
    'en',
    1,
    layers
  );
  assert.ok(closedBreakdown.areaText !== null && closedBreakdown.areaText.includes('12'));
  assert.ok(closedBreakdown.perimeterText !== null && closedBreakdown.perimeterText.includes('14'));
  assert.equal(closedBreakdown.edges.length, 4);
});

test('filterLayersByCriteria and findLayerAtCanvasPoint filter accurately and pick visible geometry on canvas', () => {
  const layers: CadLayerInfo[] = [
    { index: 0, name: '0', color: '#111827', defaultVisible: true, entityCount: 0 },
    { index: 1, name: 'WALLS', color: '#ef4444', defaultVisible: true, entityCount: 15 },
    { index: 2, name: 'DUCTS', color: '#06b6d4', defaultVisible: false, entityCount: 8 },
  ];
  const hidden = new Set<number>([2]);

  assert.equal(filterLayersByCriteria(layers, hidden, 'ALL', '').length, 3);
  assert.deepEqual(filterLayersByCriteria(layers, hidden, 'VISIBLE', '').map((l) => l.name), ['0', 'WALLS']);
  assert.deepEqual(filterLayersByCriteria(layers, hidden, 'HIDDEN', '').map((l) => l.name), ['DUCTS']);
  assert.deepEqual(filterLayersByCriteria(layers, hidden, 'NON_EMPTY', '').map((l) => l.name), ['WALLS', 'DUCTS']);
  assert.deepEqual(filterLayersByCriteria(layers, hidden, 'ALL', 'duc').map((l) => l.name), ['DUCTS']);

  const pickSeg = findLayerAtCanvasPoint({ x: 0.5, y: 0.2 }, 1000, 1000, {
    vectorSegments: [
      { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.8, y: 0.2 }, lengthNorm: 0.6, layerIndex: 2 },
      { p1: { x: 0.2, y: 0.205 }, p2: { x: 0.8, y: 0.205 }, lengthNorm: 0.6, layerIndex: 1 },
    ],
    hiddenLayerIndices: hidden,
    tolerancePx: 14,
  });
  assert.equal(pickSeg?.layerIndex, 1, 'hidden layer 2 skipped in favor of visible layer 1');

  const pickFill = findLayerAtCanvasPoint({ x: 0.75, y: 0.75 }, 1000, 1000, {
    gpuFillCoords: new Float32Array([0.7, 0.7, 0.9, 0.7, 0.8, 0.9]),
    gpuFillLayers: new Uint16Array([3]),
    gpuFillVertexCount: 3,
    hiddenLayerIndices: hidden,
  });
  assert.equal(pickFill?.layerIndex, 3);
  assert.equal(pickFill?.source, 'GPU_FILL');
});

test('selectVisibleBulkMeasurementIds culls offscreen items, prioritizes selected/hovered, and unlocks dense labels on zoom', () => {
  const items: MeasurementItem[] = [];
  for (let i = 0; i < 150; i++) {
    const row = Math.floor(i / 15);
    const col = i % 15;
    const x0 = 0.05 + col * 0.06;
    const y0 = 0.05 + row * 0.08;
    // Short 0.008 normalized ducts -> 8px at zoom=1 on 1000px page, 32px at zoom=4
    items.push({
      id: `duct-${i}`,
      projectId: 'p',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: x0, y: y0 },
        { x: x0 + 0.008, y: y0 },
      ],
      label: `Duct #${i + 1}`,
      color: '#00E5FF',
      createdAt: i,
    });
  }
  // One long duct that is readable even at zoom=1 (120px)
  items.push({
    id: 'duct-long',
    projectId: 'p',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.9 },
      { x: 0.22, y: 0.9 },
    ],
    label: 'Main Header',
    color: '#00E5FF',
    createdAt: 999,
  });

  const fullBounds = computeViewportNormBounds(0, 0, 1, 1000, 1000, 1000, 1000, 10);
  const overview = selectVisibleBulkMeasurementIds(items, fullBounds, 1000, 1000, 1, {
    selectedId: 'duct-0',
    hoveredId: 'duct-5',
    showLabels: true,
    minScreenSpanPx: 14,
  });
  assert.ok(overview.detailIds.has('duct-0'));
  assert.ok(overview.detailIds.has('duct-5'));
  assert.ok(overview.compactLabelIds.has('duct-long'), 'long duct visible at overview zoom');
  assert.ok(!overview.compactLabelIds.has('duct-1'), 'tiny 8px duct suppressed at overview zoom');

  // Zoom 4x onto top-left quadrant: offscreen ducts culled, local 32px ducts get readable labels
  const zoomedBounds = computeViewportNormBounds(0, 0, 4, 1000, 1000, 1000, 1000, 10);
  const zoomed = selectVisibleBulkMeasurementIds(items, zoomedBounds, 1000, 1000, 4, {
    selectedId: 'duct-0',
    hoveredId: 'duct-149', // offscreen priority item stays visible in detailIds
    showLabels: true,
    minScreenSpanPx: 14,
  });
  assert.ok(zoomed.detailIds.has('duct-149'));
  assert.ok(zoomed.visibleItemIds.has('duct-149'));
  assert.ok(!zoomed.visibleItemIds.has('duct-long'), 'offscreen non-priority item culled');
  assert.ok(zoomed.compactLabelIds.has('duct-1'), 'zooming reveals small duct measurement labels');

  // Disabling labels hides compactLabelIds while keeping selected/hovered details
  const labelsOff = selectVisibleBulkMeasurementIds(items, zoomedBounds, 1000, 1000, 4, {
    selectedId: 'duct-0',
    showLabels: false,
  });
  assert.equal(labelsOff.compactLabelIds.size, 0);
  assert.ok(labelsOff.detailIds.has('duct-0'));
});

test('computeMeasurementsTotals and computeLayerDetectedSummary report calibrated layer & page totals', () => {
  const calibration: PageCalibration = {
    id: 'proj:0',
    projectId: 'proj',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  const measurements: MeasurementItem[] = [
    {
      id: 'm1',
      projectId: 'proj',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.4, y: 0.1 },
      ],
      label: 'Run 1',
      color: '#00E5FF',
      createdAt: 1,
    },
    {
      id: 'm2',
      projectId: 'proj',
      pageIndex: 0,
      type: 'AREA',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.4, y: 0.2 },
        { x: 0.4, y: 0.5 },
        { x: 0.2, y: 0.5 },
      ],
      label: 'Plenum',
      color: '#34D399',
      createdAt: 2,
    },
  ];

  const totals = computeMeasurementsTotals(measurements, 1000, 1000, calibration, 'm', 'en');
  assert.equal(totals.count, 2);
  assert.equal(totals.distanceCount, 1);
  assert.equal(totals.areaCount, 1);
  assert.ok(Math.abs(totals.totalLengthValue - 3) < 1e-6);
  assert.ok(Math.abs(totals.totalAreaValue - 6) < 1e-6);

  const uncalTotals = computeMeasurementsTotals(measurements, 1000, 1000, undefined, 'm', 'en');
  assert.equal(uncalTotals.calibrated, false);
  assert.equal(uncalTotals.totalLengthText, '300 px');
  assert.equal(uncalTotals.totalAreaText, '60,000 px²');

  const shapes: CadDetectedShape[] = [
    {
      id: 's1',
      kind: 'POLYLINE',
      sourceKind: 'POLYLINE',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.6, y: 0.1 },
      ],
      closed: false,
      totalLengthNorm: 0.5,
      layerIndex: 7,
      minX: 0.1,
      minY: 0.1,
      maxX: 0.6,
      maxY: 0.1,
    },
  ];
  const layerSummary = computeLayerDetectedSummary(
    shapes,
    undefined,
    7,
    1000,
    1000,
    calibration,
    'm',
    'en'
  );
  assert.equal(layerSummary.shapeCount, 1);
  assert.equal(layerSummary.openCount, 1);
  assert.equal(layerSummary.calibrated, true);
  assert.ok(layerSummary.totalLengthText.startsWith('5'));
});

test('buildShapeBreakdown computes exact Circle and Arc Radius, Diameter, Circumference, Area, and Sweep Angle', () => {
  // 1600x800 page => aspect = 2.0. Calibration: 1.0 isotropic height = 10 m
  const calibration: PageCalibration = {
    id: 'proj:0',
    projectId: 'proj',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 1600,
    pageHeightPx: 800,
    updatedAt: 1,
  };

  // Closed circle centered at (0.5, 0.5) with radius = 0.25 height (= 2.5 m) => rx = 0.125, ry = 0.25
  const circlePts = Array.from({ length: 24 }, (_, idx) => {
    const a = (idx / 24) * Math.PI * 2;
    return {
      x: 0.5 + Math.cos(a) * 0.125,
      y: 0.5 - Math.sin(a) * 0.25,
    };
  });

  const circleBreakdown = buildShapeBreakdown(
    circlePts,
    true,
    'CIRCLE',
    1600,
    800,
    calibration,
    'm',
    'en'
  );
  assert.ok(circleBreakdown.curveMetrics, 'expected curveMetrics on CIRCLE');
  assert.equal(circleBreakdown.curveMetrics.kind, 'CIRCLE');
  assert.equal(circleBreakdown.curveMetrics.radiusText, '2.50 m');
  assert.equal(circleBreakdown.curveMetrics.diameterText, '5.00 m');
  assert.equal(circleBreakdown.curveMetrics.sweepAngleDeg, undefined);
  // Circumference = 2 * pi * 2.5 = 15.71 m; Area = pi * 2.5^2 = 19.63 m²
  assert.equal(circleBreakdown.totalLengthText, '15.71 m');
  assert.equal(circleBreakdown.areaText, '19.63 m²');

  // Quarter arc (0° to 90°, R = 2.5 m => arc length = pi * 2.5 / 2 = 3.93 m)
  const arcPts = Array.from({ length: 13 }, (_, idx) => {
    const a = (idx / 12) * (Math.PI * 0.5);
    return {
      x: 0.5 + Math.cos(a) * 0.125,
      y: 0.5 - Math.sin(a) * 0.25,
    };
  });
  const arcBreakdown = buildShapeBreakdown(
    arcPts,
    false,
    'ARC',
    1600,
    800,
    calibration,
    'm',
    'en'
  );
  assert.ok(arcBreakdown.curveMetrics, 'expected curveMetrics on ARC');
  assert.equal(arcBreakdown.curveMetrics.kind, 'ARC');
  assert.equal(arcBreakdown.curveMetrics.radiusText, '2.50 m');
  assert.equal(arcBreakdown.curveMetrics.diameterText, '5.00 m');
  assert.ok(Math.abs((arcBreakdown.curveMetrics.sweepAngleDeg ?? 0) - 90) < 0.2);
  assert.equal(arcBreakdown.totalLengthText, '3.93 m');
});

test('buildDoubleWallDuctSvgData scales double-wall casing proportionally even when page calibration is not set', () => {
  const pts = [
    { x: 0.2, y: 0.5 },
    { x: 0.7, y: 0.5 },
  ];

  // Uncalibrated sheet (calibration = undefined): still renders double-wall casing and scales cleanly
  const smallUncal = buildDoubleWallDuctSvgData(
    pts,
    undefined,
    400,
    undefined,
    'RECTANGULAR',
    undefined,
    1400,
    1000,
    [400]
  );
  const largeUncal = buildDoubleWallDuctSvgData(
    pts,
    undefined,
    1200,
    undefined,
    'RECTANGULAR',
    undefined,
    1400,
    1000,
    [1200]
  );
  const roundUncal = buildDoubleWallDuctSvgData(
    pts,
    undefined,
    undefined,
    800,
    'ROUND',
    undefined,
    1400,
    1000,
    [800]
  );

  assert.ok(smallUncal);
  assert.ok(largeUncal);
  assert.ok(roundUncal);
  assert.ok(largeUncal.effectiveWidthPx > smallUncal.effectiveWidthPx * 2.5);
  assert.ok(roundUncal.effectiveWidthPx > smallUncal.effectiveWidthPx * 1.8);
});

test('buildDoubleWallDuctSvgData supports mixed RECT->ROUND reducers and straight segment width steps', () => {
  const cal: PageCalibration = {
    id: 'cal-dw',
    projectId: 'p1',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };
  // Segment 0: 800mm rect -> Segment 1: reducer to 400mm round -> Segment 2: step jump to 200mm
  const data = buildDoubleWallDuctSvgData(
    [
      { x: 0.1, y: 0.5 },
      { x: 0.4, y: 0.5 },
      { x: 0.6, y: 0.5 },
      { x: 0.9, y: 0.5 },
    ],
    [{ segmentIndex: 1, kind: 'REDUCER', endDiameterMm: 400 }],
    800,
    undefined,
    'RECTANGULAR',
    cal,
    1000,
    1000,
    [800, 800, 200]
  );
  assert.ok(data);
  // Start width = 800mm on 10,000mm tall 1000px page = 80px (+/- 40px around y=500 -> 540 and 460)
  assert.equal(Math.round(data.effectiveWidthPx), 80);
  assert.ok(data.leftWallPath.includes('540.00'));
  // Reducer ends at 400mm (+/- 20px -> y=520) and segment 2 steps crisply to 200mm (+/- 10px -> y=510)
  assert.ok(data.leftWallPath.includes('520.00'));
  assert.ok(data.leftWallPath.includes('510.00'));
});

test('findHitTarget and findHitDuctSegmentIndex detect P5-P6 spans, wide double-wall duct casings, and ELBOW_ARC segments', () => {
  const cal: PageCalibration = {
    id: 'cal-duct-hit',
    projectId: 'p1',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  // 6 points (P1..P6): 5 segments (0..4). Segment 4 is P5(0.5,0.5) -> P6(0.8,0.5)
  const pts = [
    { x: 0.1, y: 0.2 }, // P1
    { x: 0.3, y: 0.2 }, // P2
    { x: 0.3, y: 0.4 }, // P3
    { x: 0.5, y: 0.4 }, // P4
    { x: 0.5, y: 0.5 }, // P5
    { x: 0.8, y: 0.5 }, // P6
  ];

  const ductItem: MeasurementItem = {
    id: 'duct-p6',
    projectId: 'p1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: pts,
    label: 'Supply Main',
    color: '#00E5FF',
    createdAt: 1,
    ductMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 1200, // 1200mm on 10,000mm page = 120px wide => +/- 60px half-width
      heightMm: 600,
      events: [],
      segments: [
        {
          segmentIndex: 4,
          shape: 'RECTANGULAR',
          widthMm: 1200,
          heightMm: 600,
        },
      ],
      segmentCurves: [
        {
          segmentIndex: 1,
          kind: 'ELBOW_ARC',
          apex: { x: 0.36, y: 0.3 },
        },
      ],
    },
  };

  // Clicking 45px below P5-P6 centerline (outside 14px base tolerance, inside 60px half-width casing)
  const hitP5P6 = findHitTarget({ x: 0.65, y: 0.545 }, 1000, 1000, cal, [ductItem], 14);
  assert.deepEqual(hitP5P6, {
    kind: 'MEASUREMENT_BODY',
    itemId: 'duct-p6',
    segmentIndex: 4,
  });

  // Clicking on the curved ELBOW_ARC span at segment 1 apex returns segmentIndex 1
  const arcHitIdx = findHitDuctSegmentIndex(
    { x: 0.36, y: 0.3 },
    pts,
    ductItem.ductMeta,
    cal,
    1000,
    1000,
    14
  );
  assert.equal(arcHitIdx, 1);

  const arcAnchor = getDuctSegmentAnchorNorm(pts, 1, ductItem.ductMeta?.segmentCurves, 1);
  assert.ok(arcAnchor && arcAnchor.x > 0.32);

  // Clicking far away misses
  const miss = findHitDuctSegmentIndex(
    { x: 0.9, y: 0.9 },
    pts,
    ductItem.ductMeta,
    cal,
    1000,
    1000,
    14
  );
  assert.equal(miss, null);
});

test('buildDoubleWallDuctSvgData aligns eccentric reducer flush RIGHT and LEFT walls accurately in screen coordinates', () => {
  const cal: PageCalibration = {
    id: 'cal-ecc',
    projectId: 'p1',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };
  // Vertical duct going UP (South -> North): P1(500,800) -> P2(500,600) -> P3(500,450) -> P4(500,200)
  // Upstream 800mm (half 40px: left x=460, right x=540) -> Reducer to 400mm (half 20px)
  const pts = [
    { x: 0.5, y: 0.8 },
    { x: 0.5, y: 0.6 },
    { x: 0.5, y: 0.45 },
    { x: 0.5, y: 0.2 },
  ];

  const flushLeft = buildDoubleWallDuctSvgData(
    pts,
    [{ segmentIndex: 1, kind: 'REDUCER', endWidthMm: 400, eccentricSide: 'LEFT' }],
    800,
    undefined,
    'RECTANGULAR',
    cal,
    1000,
    1000,
    [800, 800, 400]
  );
  assert.ok(flushLeft);
  // Screen-left wall (rightWallPoints in local Y-down normal) stays flush at x = 460 through P3 and P4
  assert.equal(Math.round(flushLeft.rightWallPoints[flushLeft.rightWallPoints.length - 1].x), 460);
  // Screen-right wall steps inward to x = 500
  assert.equal(Math.round(flushLeft.leftWallPoints[flushLeft.leftWallPoints.length - 1].x), 500);

  const flushRight = buildDoubleWallDuctSvgData(
    pts,
    [{ segmentIndex: 1, kind: 'REDUCER', endWidthMm: 400, eccentricSide: 'RIGHT' }],
    800,
    undefined,
    'RECTANGULAR',
    cal,
    1000,
    1000,
    [800, 800, 400]
  );
  assert.ok(flushRight);
  // Screen-right wall stays flush at x = 540 through P3 and P4
  assert.equal(Math.round(flushRight.leftWallPoints[flushRight.leftWallPoints.length - 1].x), 540);
  // Screen-left wall steps inward to x = 500
  assert.equal(Math.round(flushRight.rightWallPoints[flushRight.rightWallPoints.length - 1].x), 500);
});

test('applyOrthoLock with HVAC_POLAR_ANGLES_DEG snaps near 30, 45, 60, and 90 degree angles', () => {
  const anchor = { x: 0.5, y: 0.5 };
  const radius = 0.2;
  const targets = [30, 45, 60, 90];
  for (const deg of targets) {
    const jitteredRad = ((deg + 2.5) * Math.PI) / 180;
    const raw = {
      x: anchor.x + Math.cos(jitteredRad) * radius,
      y: anchor.y + Math.sin(jitteredRad) * radius,
    };
    const snapped = applyOrthoLock(anchor, raw, 1, HVAC_POLAR_ANGLES_DEG);
    const actualDeg = (Math.atan2(snapped.y - anchor.y, snapped.x - anchor.x) * 180) / Math.PI;
    assert.ok(Math.abs(actualDeg - deg) < 1e-6, `Expected ~${deg} deg, got ${actualDeg}`);
  }
});

test('buildDoubleWallDuctSvgData renders tapered P2->P3 reducer walls even without page calibration', () => {
  const pts = [
    { x: 0.1, y: 0.5 },
    { x: 0.3, y: 0.5 },
    { x: 0.5, y: 0.5 },
    { x: 0.8, y: 0.5 },
  ];
  const svg = buildDoubleWallDuctSvgData(
    pts,
    [{ segmentIndex: 1, kind: 'REDUCER', endWidthMm: 400 }],
    800,
    undefined,
    'RECTANGULAR',
    undefined,
    1000,
    1000,
    [800, 800, 400]
  );
  assert.ok(svg);
  // P1-P2 half-width (800mm) is ~2x P3-P4 half-width (400mm) even uncalibrated
  const startWidthPx = Math.abs(svg.leftWallPoints[0].y - svg.rightWallPoints[0].y);
  const endWidthPx = Math.abs(
    svg.leftWallPoints[svg.leftWallPoints.length - 1].y -
      svg.rightWallPoints[svg.rightWallPoints.length - 1].y
  );
  assert.ok(startWidthPx > 0 && endWidthPx > 0);
  assert.ok(Math.abs(startWidthPx / endWidthPx - 2.0) < 0.05);
});

test('selectVisibleBulkMeasurementIds assigns OVERVIEW/MID/DETAIL zoomTier and separates overlapping labelOffsets', () => {
  const stacked: MeasurementItem[] = [0, 1, 2].map((i) => ({
    id: `stack-${i}`,
    projectId: 'p',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.05, y: 0.1 },
      { x: 0.25, y: 0.1 },
    ],
    label: `Duct Stack ${i}`,
    color: '#00E5FF',
    createdAt: i + 1,
  }));

  const fullBounds = computeViewportNormBounds(0, 0, 0.5, 1000, 1000, 1000, 1000, 10);
  const overview = selectVisibleBulkMeasurementIds(stacked, fullBounds, 1000, 1000, 0.5, {
    showLabels: true,
    minScreenSpanPx: 14,
  });
  assert.equal(overview.zoomTier, 'OVERVIEW');

  const midBounds = computeViewportNormBounds(0, 0, 1.4, 1000, 1000, 1000, 1000, 10);
  const mid = selectVisibleBulkMeasurementIds(stacked, midBounds, 1000, 1000, 1.4, {
    showLabels: true,
    minScreenSpanPx: 14,
  });
  assert.equal(mid.zoomTier, 'MID');

  const detailBounds = computeViewportNormBounds(0, 0, 3.0, 1000, 1000, 1000, 1000, 10);
  const detail = selectVisibleBulkMeasurementIds(stacked, detailBounds, 1000, 1000, 3.0, {
    showLabels: true,
    minScreenSpanPx: 14,
  });
  assert.equal(detail.zoomTier, 'DETAIL');

  // Overlapping stacked items receive distinct vertical offsets so badges don't pile on y=0
  const ys = stacked
    .filter((m) => detail.detailIds.has(m.id) || detail.compactLabelIds.has(m.id))
    .map((m) => detail.labelOffsets[m.id]?.dy ?? 0);
  assert.ok(ys.length >= 2);
  assert.ok(new Set(ys).size >= 2, `Expected separated labelOffsets, got ${JSON.stringify(ys)}`);
});

test('multi-point vertex helpers normalize, toggle (keeping min 1), extract segment endpoints, and translate rigidly', () => {
  assert.deepEqual(normalizeSelectedVertexIndices([3, 1, 3, -1, 99], 0, 5), [1, 3]);
  assert.deepEqual(normalizeSelectedVertexIndices([], 2, 5), [2]);

  // Toggle adds a second vertex and prevents removing the last remaining vertex
  assert.deepEqual(toggleMultiVertexSelection([1], 3, 5), [1, 3]);
  assert.deepEqual(toggleMultiVertexSelection([1, 3], 1, 5), [3]);
  assert.deepEqual(toggleMultiVertexSelection([3], 3, 5), [3]);

  // Open polyline vs closed polygon segment endpoints
  assert.deepEqual(computeSegmentEndpointIndices(1, 4, false), [1, 2]);
  assert.deepEqual(computeSegmentEndpointIndices(3, 4, true), [0, 3]);

  // Rigid translation moves selected points + shared ELBOW_ARC apex only when both endpoints move
  const pts = [
    { x: 0.2, y: 0.2 },
    { x: 0.5, y: 0.2 },
    { x: 0.7, y: 0.4 },
    { x: 0.92, y: 0.4 },
  ];
  const curves = [
    { segmentIndex: 1, kind: 'ELBOW_ARC' as const, apex: { x: 0.65, y: 0.25 } },
  ];

  // Moving segment 1 ([1, 2]) translates both endpoints AND the ELBOW_ARC apex rigidly
  const movedSeg = translateSelectedVertices(pts, [1, 2], 0.05, -0.04, curves, false);
  assert.ok(Math.abs(movedSeg.points[1].x - 0.55) < 1e-9);
  assert.ok(Math.abs(movedSeg.points[2].x - 0.75) < 1e-9);
  assert.ok(Math.abs((movedSeg.segmentCurves?.[0].apex?.x ?? 0) - 0.70) < 1e-9);
  assert.ok(Math.abs((movedSeg.segmentCurves?.[0].apex?.y ?? 0) - 0.21) < 1e-9);
  assert.ok(Math.abs(movedSeg.points[0].x - 0.2) < 1e-9);

  // Moving only vertex 2 preserves the existing apex rather than stretching it asymmetrically
  const movedSingle = translateSelectedVertices(pts, [2], 0.05, 0.05, curves, false);
  assert.ok(Math.abs((movedSingle.segmentCurves?.[0].apex?.x ?? 0) - 0.65) < 1e-9);

  // Shared delta clamping near x=1 keeps spacing rigid between vertices [2, 3]
  const clamped = translateSelectedVertices(pts, [2, 3], 0.2, 0, undefined, false);
  assert.ok(Math.abs(clamped.clampedDx - 0.08) < 1e-9);
  assert.ok(Math.abs(clamped.points[3].x - 1.0) < 1e-9);
  assert.ok(Math.abs(clamped.points[2].x - 0.78) < 1e-9);
});




