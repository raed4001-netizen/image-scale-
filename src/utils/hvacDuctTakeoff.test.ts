import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoClassifyProjectLayerRole,
  autoFillProjectLayerRoles,
  buildDuctOrderCsv,
  classifyHvacLayerSystem,
  computeDuctBuySummary,
  estimateDoubleWallFactor,
  isDuctLayer,
  isLikelyDuctLayer,
  mergeSegmentsIntoGiantRuns,
  recognizeFastLineChain,
  setActiveDuctLayerContext,
  traceGiantDuctLine,
} from './hvacDuctTakeoff.ts';
import type {
  CadLayerInfo,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
} from '../types/scalemeter.ts';

test('classifyHvacLayerSystem & isLikelyDuctLayer categorize real AutoCAD HVAC layers accurately', () => {
  assert.equal(classifyHvacLayerSystem('M-HVAC-DUCT-12'), 'MAIN_DUCT');
  assert.equal(classifyHvacLayerSystem('M-HVAC-DFLX-4'), 'FLEX');
  assert.equal(classifyHvacLayerSystem('M-Supply Air'), 'SUPPLY');
  assert.equal(classifyHvacLayerSystem('M-Return Air-3'), 'RETURN');
  assert.equal(classifyHvacLayerSystem('M-Exhaust Air-3'), 'EXHAUST');
  assert.equal(classifyHvacLayerSystem('M-Fresh Air-3'), 'FRESH');
  assert.equal(classifyHvacLayerSystem('A-WALL'), 'OTHER');

  assert.equal(isLikelyDuctLayer('M-HVAC-DUCT-12'), true);
  assert.equal(isLikelyDuctLayer('M-HVAC-DFLX-4'), true);
  assert.equal(isLikelyDuctLayer('M-Supply Air'), true);
  assert.equal(isLikelyDuctLayer('M-Return Air-3'), true);
  assert.equal(isLikelyDuctLayer('M-Exhaust Air-3'), true);
  assert.equal(isLikelyDuctLayer('M-Fresh Air-3'), true);

  // Accessories/equipment/diffusers should be excluded from default duct list
  assert.equal(isLikelyDuctLayer('M-HVAC-CDFF'), false);
  assert.equal(isLikelyDuctLayer('M-EQPT'), false);
  assert.equal(isLikelyDuctLayer('A-WALL'), false);
});

test('estimateDoubleWallFactor distinguishes parallel 2-wall ducts from single-line ducts', () => {
  // 2 parallel horizontal walls at y=0.20 and y=0.21, plus another pair at x=0.60/0.61
  const doubleWallSegs: PdfVectorSegment[] = [
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.4, y: 0.2 }, lengthNorm: 0.3, layerIndex: 1 },
    { p1: { x: 0.1, y: 0.21 }, p2: { x: 0.4, y: 0.21 }, lengthNorm: 0.3, layerIndex: 1 },
    { p1: { x: 0.6, y: 0.3 }, p2: { x: 0.6, y: 0.7 }, lengthNorm: 0.4, layerIndex: 1 },
    { p1: { x: 0.612, y: 0.3 }, p2: { x: 0.612, y: 0.7 }, lengthNorm: 0.4, layerIndex: 1 },
  ];
  const dwRes = estimateDoubleWallFactor(doubleWallSegs, 1);
  assert.equal(dwRes.isDoubleWall, true);
  assert.ok(dwRes.pairedRatio > 0.8);

  // Single-line centerline L-shaped run
  const singleLineSegs: PdfVectorSegment[] = [
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.5, y: 0.2 }, lengthNorm: 0.4, layerIndex: 2 },
    { p1: { x: 0.5, y: 0.2 }, p2: { x: 0.5, y: 0.6 }, lengthNorm: 0.4, layerIndex: 2 },
  ];
  const singleRes = estimateDoubleWallFactor(singleLineSegs, 1);
  assert.equal(singleRes.isDoubleWall, false);
  assert.equal(singleRes.pairedRatio, 0);
});

test('traceGiantDuctLine stitches bends & small gaps on same layer and ignores other layers', () => {
  const segs: PdfVectorSegment[] = [
    // Continuous duct trunk on layer 5 with a 0.004 gap (e.g. damper/VAV break) and 90-deg bend
    { p1: { x: 0.1, y: 0.3 }, p2: { x: 0.3, y: 0.3 }, lengthNorm: 0.2, layerIndex: 5 },
    { p1: { x: 0.304, y: 0.3 }, p2: { x: 0.5, y: 0.3 }, lengthNorm: 0.196, layerIndex: 5 },
    { p1: { x: 0.5, y: 0.3 }, p2: { x: 0.5, y: 0.6 }, lengthNorm: 0.3, layerIndex: 5 },
    // Adjacent crossing wall on layer 9 at (0.3, 0.3) -> must be ignored
    { p1: { x: 0.3, y: 0.1 }, p2: { x: 0.3, y: 0.5 }, lengthNorm: 0.4, layerIndex: 9 },
  ];

  const trace = traceGiantDuctLine(segs, { x: 0.38, y: 0.302 }, { aspectRatio: 1 });
  assert.ok(trace);
  assert.equal(trace.layerIndex, 5);
  assert.equal(trace.segmentCount, 3);
  assert.equal(trace.bridgedGaps, 1);
  assert.ok(trace.normLengthIso > 0.69 && trace.normLengthIso < 0.72);
  // Start near (0.1, 0.3) or (0.5, 0.6)
  const xs = trace.points.map((p) => p.x);
  const ys = trace.points.map((p) => p.y);
  assert.ok(Math.min(...xs) <= 0.101 && Math.max(...xs) >= 0.499);
  assert.ok(Math.max(...ys) >= 0.599);
});

test('mergeSegmentsIntoGiantRuns merges fragmented segments into continuous branch polylines', () => {
  const segs: PdfVectorSegment[] = [
    { p1: { x: 0.1, y: 0.1 }, p2: { x: 0.2, y: 0.1 }, lengthNorm: 0.1, layerIndex: 3 },
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.3, y: 0.1 }, lengthNorm: 0.1, layerIndex: 3 },
    { p1: { x: 0.3, y: 0.1 }, p2: { x: 0.3, y: 0.25 }, lengthNorm: 0.15, layerIndex: 3 },
    // Separate branch
    { p1: { x: 0.7, y: 0.7 }, p2: { x: 0.85, y: 0.7 }, lengthNorm: 0.15, layerIndex: 3 },
  ];
  const runs = mergeSegmentsIntoGiantRuns(segs, 3, 1, 'M-Supply Air');
  assert.equal(runs.length, 2);
  assert.equal(runs[0].segmentCount, 3);
  assert.equal(runs[0].label, 'M-Supply Air · Run #1');
  assert.equal(runs[1].segmentCount, 1);
});

test('computeDuctBuySummary applies double-wall ÷2, waste %, and stick count math accurately', () => {
  // Page 1000x1000, scale: 0..1 vertical == 10 meters
  const calibration: PageCalibration = {
    id: 'p:0',
    projectId: 'p',
    pageIndex: 0,
    p1: { x: 0.1, y: 0.0 },
    p2: { x: 0.1, y: 1.0 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  const layers: CadLayerInfo[] = [
    { index: 1, name: 'M-HVAC-DUCT-12', color: '#F59E0B', defaultVisible: true, entityCount: 2 },
    { index: 2, name: 'M-Supply Air', color: '#38BDF8', defaultVisible: true, entityCount: 1 },
    { index: 3, name: 'A-WALL', color: '#FFFFFF', defaultVisible: true, entityCount: 1 },
  ];

  const vectorSegments: PdfVectorSegment[] = [
    // Double-wall duct: two parallel 0.50 (5m) edges -> raw 10m -> ÷2 = 5.0m net
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.6, y: 0.2 }, lengthNorm: 0.5, layerIndex: 1 },
    { p1: { x: 0.1, y: 0.22 }, p2: { x: 0.6, y: 0.22 }, lengthNorm: 0.5, layerIndex: 1 },
    // Single-line supply flex/branch: 0.30 (3m) -> raw 3m -> ÷1 = 3.0m net
    { p1: { x: 0.1, y: 0.5 }, p2: { x: 0.4, y: 0.5 }, lengthNorm: 0.3, layerIndex: 2 },
    // Architectural wall excluded unless includeAllLayers = true
    { p1: { x: 0.0, y: 0.9 }, p2: { x: 0.9, y: 0.9 }, lengthNorm: 0.9, layerIndex: 3 },
  ];

  const autoSummary = computeDuctBuySummary({
    layers,
    vectorSegments,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    calibration,
    displayUnit: 'm',
    language: 'en',
    wallMode: 'AUTO',
    wastePercent: 10,
    stickLengthMeters: 1.2,
    includeAllLayers: false,
  });

  assert.equal(autoSummary.rows.length, 2);
  assert.equal(autoSummary.calibrated, true);
  // Net = 5.0 + 3.0 = 8.0m
  assert.ok(Math.abs(autoSummary.totalNetValue - 8.0) < 1e-6);
  // Buy (+10%) = 8.8m
  assert.ok(Math.abs(autoSummary.totalBuyValue - 8.8) < 1e-6);
  // Sticks: layer 1 buy=5.5m / 1.2m -> ceil(4.583) = 5; layer 2 buy=3.3m / 1.2m -> ceil(2.75) = 3 => 8 sticks
  assert.equal(autoSummary.totalStickCount, 8);

  // RAW mode should NOT divide the double-wall duct by 2
  const rawSummary = computeDuctBuySummary({
    layers,
    vectorSegments,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    calibration,
    displayUnit: 'm',
    language: 'en',
    wallMode: 'RAW',
    wastePercent: 0,
    stickLengthMeters: 2.4,
    includeAllLayers: true,
  });
  assert.equal(rawSummary.rows.length, 3);
  // Net = 10 + 3 + 9 = 22m
  assert.ok(Math.abs(rawSummary.totalNetValue - 22.0) < 1e-6);

  const csv = buildDuctOrderCsv('HVAC Plan', autoSummary, 'en');
  assert.match(csv.csvContent, /M-HVAC-DUCT-12/);
  assert.match(csv.csvContent, /M-Supply Air/);
  assert.match(csv.csvContent, /TOTAL/);
});

test('recognizeFastLineChain merges collinear split segments with small gaps and rejects cross/other layers', () => {
  const segs: PdfVectorSegment[] = [
    // 4 collinear segments along y=0.25 on layer 4, including a 0.005 damper/tick gap between seg 2 & 3
    { p1: { x: 0.1, y: 0.25 }, p2: { x: 0.22, y: 0.25 }, lengthNorm: 0.12, layerIndex: 4 },
    { p1: { x: 0.22, y: 0.25 }, p2: { x: 0.34, y: 0.25 }, lengthNorm: 0.12, layerIndex: 4 },
    { p1: { x: 0.345, y: 0.25 }, p2: { x: 0.5, y: 0.25 }, lengthNorm: 0.155, layerIndex: 4 },
    { p1: { x: 0.5, y: 0.25 }, p2: { x: 0.72, y: 0.25 }, lengthNorm: 0.22, layerIndex: 4 },
    // Perpendicular intersecting line on same layer at x=0.34 -> must NOT bend onto it
    { p1: { x: 0.34, y: 0.1 }, p2: { x: 0.34, y: 0.45 }, lengthNorm: 0.35, layerIndex: 4 },
    // Collinear continuation on DIFFERENT layer 8 -> must NOT merge across layers
    { p1: { x: 0.72, y: 0.25 }, p2: { x: 0.9, y: 0.25 }, lengthNorm: 0.18, layerIndex: 8 },
  ];

  const chain = recognizeFastLineChain(segs, { x: 0.28, y: 0.251 }, { aspectRatio: 1 });
  assert.ok(chain);
  assert.equal(chain.layerIndex, 4);
  assert.equal(chain.isCollinearChain, true);
  assert.equal(chain.segmentCount, 4);
  assert.equal(chain.bridgedGaps, 1);
  assert.ok(Math.abs(chain.p1.x - 0.1) < 1e-6);
  assert.ok(Math.abs(chain.p2.x - 0.72) < 1e-6);
  assert.ok(Math.abs(chain.normLengthIso - 0.62) < 1e-5);

  // Hidden layer filter must prevent matching hidden layer 4
  const hiddenRes = recognizeFastLineChain(segs, { x: 0.28, y: 0.251 }, {
    aspectRatio: 1,
    hiddenLayerIndices: new Set([4]),
  });
  assert.equal(hiddenRes, null);

  // Repeated queries on a 10,000-segment stable array must hit WeakMap cache cleanly
  const bigSegs: PdfVectorSegment[] = [...segs];
  for (let i = 0; i < 10000; i++) {
    const y = 0.4 + (i % 50) * 0.01;
    bigSegs.push({
      p1: { x: 0.05, y },
      p2: { x: 0.15, y },
      lengthNorm: 0.1,
      layerIndex: 10 + (i % 4),
    });
  }
  recognizeFastLineChain(bigSegs, { x: 0.28, y: 0.25 }, { aspectRatio: 1.4 });
  const t0 = performance.now();
  for (let k = 0; k < 50; k++) {
    const hit = recognizeFastLineChain(bigSegs, { x: 0.28, y: 0.25 }, { aspectRatio: 1.4 });
    assert.ok(hit && hit.segmentCount === 4);
  }
  const elapsedMs = performance.now() - t0;
  assert.ok(elapsedMs < 50, `Expected 50 cached hover calls < 50ms, got ${elapsedMs.toFixed(2)}ms`);
});

test('extractVectorSegmentsFromGpuBuffers & scanBulkDuctPolylinesAndCenterlines detect double-wall centerlines, bridge broken gaps, and group by Layer x Size', async () => {
  const { extractVectorSegmentsFromGpuBuffers } = await import('./hvacDuctTakeoff.ts');
  const { scanBulkDuctPolylinesAndCenterlines } = await import('./hvacFittingsAndSizesEngine.ts');

  const cal: PageCalibration = {
    id: 'p:0',
    projectId: 'p',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 20, // 20m = 20,000mm height
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  const layers: CadLayerInfo[] = [
    { index: 1, name: 'M-Supply-Air', color: '#38BDF8', defaultVisible: true, entityCount: 4 },
  ];

  // Double-wall duct walls at y=0.20 and y=0.23 (600mm apart at 20m height), broken at x=0.35 by a damper gap
  const gpuCoords = new Float32Array([
    0.1, 0.2, 0.35, 0.2,
    0.1, 0.23, 0.35, 0.23,
    0.358, 0.2, 0.6, 0.2,
    0.358, 0.23, 0.6, 0.23,
  ]);
  const gpuLayers = new Uint16Array([1, 1, 1, 1]);

  const { segments: extracted, totalScannedVectors } = extractVectorSegmentsFromGpuBuffers({
    gpuLineCoords: gpuCoords,
    gpuLineLayers: gpuLayers,
    gpuLineVertexCount: 8,
    boundsRect: { x: 0.05, y: 0.1, w: 0.65, h: 0.25 },
    aspectRatio: 1,
  });
  assert.equal(extracted.length, 4);
  assert.equal(totalScannedVectors, 4);

  const scanRes = scanBulkDuctPolylinesAndCenterlines({
    projectId: 'p',
    pageIndex: 0,
    segments: extracted,
    layers,
    textAnnotations: [{ text: '600x300', x: 0.25, y: 0.215, layerIndex: 1 }],
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    calibration: cal,
    displayUnit: 'm',
    language: 'en',
    wastePercent: 10,
    stickLengthMeters: 1.5,
  });

  assert.ok(scanRes.runs.length >= 1);
  // Centerline span 0.1..0.6 == 0.5 * 20m = 10m (should NOT be double counted as 20m)
  assert.ok(scanRes.totalNetLengthInUnit > 8.5 && scanRes.totalNetLengthInUnit < 11.5);
  assert.equal(scanRes.layerSizeGroups.length, 1);
  assert.equal(scanRes.layerSizeGroups[0].sizeTag, '600×300 mm');
  assert.ok(scanRes.totalSurfaceAreaSqM > 14);
});

test('traceGiantDuctLine does not jump laterally onto adjacent parallel duct and follows concentric CAD ARC elbows', () => {
  const cal: PageCalibration = {
    id: 'p:0',
    projectId: 'p',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10000, // 10,000mm height
    unit: 'mm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  // Double-wall main duct going right (x=0.10..0.35) along centerline y=0.22 (walls at y=0.20 and y=0.24 -> W=400mm),
  // turning 90° downward through concentric CAD ARC elbow centered at (0.35, 0.28):
  //   inner throat R = 0.04 (400mm), outer heel R = 0.08 (800mm), centerline R = 0.06 (600mm),
  //   angles 0..PI/2 in DWG world Y-up => top tangent (0.35, 0.20/0.24) to right tangent (0.39/0.43, 0.28)
  //   continuing downward (x=0.39 & x=0.43, y=0.28..0.55).
  // Plus a staggered/parallel neighbor duct on the SAME layer separated by a 0.006 horizontal gap at x=0.356..0.60
  // which older gap logic could accidentally jump onto!
  const segs: PdfVectorSegment[] = [
    // Horizontal double-wall trunk (y=0.20, y=0.24)
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.35, y: 0.2 }, lengthNorm: 0.25, layerIndex: 5 },
    { p1: { x: 0.1, y: 0.24 }, p2: { x: 0.35, y: 0.24 }, lengthNorm: 0.25, layerIndex: 5 },
    // Vertical continuation after 90-deg arc elbow (x=0.39 inner, x=0.43 outer)
    { p1: { x: 0.39, y: 0.28 }, p2: { x: 0.39, y: 0.55 }, lengthNorm: 0.27, layerIndex: 5 },
    { p1: { x: 0.43, y: 0.28 }, p2: { x: 0.43, y: 0.55 }, lengthNorm: 0.27, layerIndex: 5 },
    // Adjacent parallel/staggered neighbor duct on SAME layer (must NOT be jumped to)
    { p1: { x: 0.1, y: 0.247 }, p2: { x: 0.35, y: 0.247 }, lengthNorm: 0.25, layerIndex: 5 },
    { p1: { x: 0.356, y: 0.20 }, p2: { x: 0.70, y: 0.20 }, lengthNorm: 0.344, layerIndex: 5 },
    { p1: { x: 0.356, y: 0.24 }, p2: { x: 0.70, y: 0.24 }, lengthNorm: 0.344, layerIndex: 5 },
  ];

  const curves = [
    {
      kind: 'ARC' as const,
      cx: 0.35,
      cy: 0.28,
      rx: 0.04,
      ry: 0.04,
      startAngle: 0,
      endAngle: Math.PI / 2,
      layerIndex: 5,
    },
    {
      kind: 'ARC' as const,
      cx: 0.35,
      cy: 0.28,
      rx: 0.08,
      ry: 0.08,
      startAngle: 0,
      endAngle: Math.PI / 2,
      layerIndex: 5,
    },
  ];

  // Click near the upper trunk at x=0.22, y=0.201
  const trace = traceGiantDuctLine(segs, { x: 0.22, y: 0.201 }, {
    aspectRatio: 1,
    curvePrimitives: curves,
    calibration: cal,
    preferCenterline: true,
  });

  assert.ok(trace);
  assert.equal(trace.isDoubleWallHint, true);
  // Must stay on our trunk (max x <= 0.43, NEVER jump to neighbor x=0.70)
  const maxX = Math.max(...trace.points.map((p) => p.x));
  assert.ok(maxX <= 0.435, `Expected duct NOT to jump to neighbor x=0.70, got maxX=${maxX}`);
  // Must follow elbow downward to y ~ 0.55
  const maxY = Math.max(...trace.points.map((p) => p.y));
  assert.ok(maxY >= 0.54, `Expected duct to follow arc elbow to y=0.55, got maxY=${maxY}`);
  // Must emit ELBOW_ARC curve & event with CL=600mm, Heel=800mm, and total elbow arc lengths
  assert.ok(trace.segmentCurves && trace.segmentCurves.length >= 1);
  const arcCurve = trace.segmentCurves.find((c) => c.kind === 'ELBOW_ARC');
  assert.ok(arcCurve);
  assert.equal(arcCurve.arcRadiusMm, 600);
  assert.equal(arcCurve.heelRadiusMm, 800);
  const expectedClArc = Math.round(600 * (Math.PI / 2)); // ~942mm
  const expectedHeelArc = Math.round(800 * (Math.PI / 2)); // ~1257mm
  assert.ok(Math.abs((arcCurve.arcLengthMm ?? 0) - expectedClArc) <= 2);
  assert.ok(Math.abs((arcCurve.heelArcLengthMm ?? 0) - expectedHeelArc) <= 2);

  // Clicking directly on the concentric outer heel arc also seeds and traces the full duct run
  const arcSeedTrace = traceGiantDuctLine(
    segs,
    { x: 0.35 + 0.08 * Math.SQRT1_2, y: 0.28 - 0.08 * Math.SQRT1_2 },
    {
      aspectRatio: 1,
      curvePrimitives: curves,
      calibration: cal,
      preferCenterline: true,
    }
  );
  assert.ok(arcSeedTrace);
  assert.ok(arcSeedTrace.segmentCurves?.some((c) => c.kind === 'ELBOW_ARC'));
  assert.ok(Math.max(...arcSeedTrace.points.map((p) => p.y)) >= 0.54);
});

test('traceGiantDuctLine stops cleanly at horizontal cross-line barrier and recovers staggered miter corners', () => {
  // 1. Vertical duct capped/crossed by a horizontal line at y=0.50 with an adjacent duct 0.005 below
  const cappedSegs: PdfVectorSegment[] = [
    { p1: { x: 0.3, y: 0.15 }, p2: { x: 0.3, y: 0.5 }, lengthNorm: 0.35, layerIndex: 2 },
    { p1: { x: 0.34, y: 0.15 }, p2: { x: 0.34, y: 0.5 }, lengthNorm: 0.35, layerIndex: 2 },
    // Horizontal stop bar
    { p1: { x: 0.28, y: 0.5 }, p2: { x: 0.36, y: 0.5 }, lengthNorm: 0.08, layerIndex: 2 },
    // Separate duct below gap (must NOT jump past horizontal stop line)
    { p1: { x: 0.3, y: 0.505 }, p2: { x: 0.3, y: 0.8 }, lengthNorm: 0.295, layerIndex: 2 },
    { p1: { x: 0.34, y: 0.505 }, p2: { x: 0.34, y: 0.8 }, lengthNorm: 0.295, layerIndex: 2 },
  ];

  const stopped = traceGiantDuctLine(cappedSegs, { x: 0.32, y: 0.3 }, { aspectRatio: 1 });
  assert.ok(stopped);
  const maxY = Math.max(...stopped.points.map((p) => p.y));
  assert.ok(maxY <= 0.505, `Expected trace to stop at y=0.50 horizontal line, got maxY=${maxY}`);

  // 2. Staggered 90° elbow (inner wall ends at x=0.40, outer wall extends to x=0.44 -> stagger = W0 = 0.04)
  const staggeredSegs: PdfVectorSegment[] = [
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.44, y: 0.2 }, lengthNorm: 0.34, layerIndex: 4 },
    { p1: { x: 0.1, y: 0.24 }, p2: { x: 0.4, y: 0.24 }, lengthNorm: 0.3, layerIndex: 4 },
    // Vertical continuation (inner at x=0.40 from y=0.24..0.55, outer at x=0.44 from y=0.20..0.55)
    { p1: { x: 0.4, y: 0.24 }, p2: { x: 0.4, y: 0.55 }, lengthNorm: 0.31, layerIndex: 4 },
    { p1: { x: 0.44, y: 0.2 }, p2: { x: 0.44, y: 0.55 }, lengthNorm: 0.35, layerIndex: 4 },
  ];

  const turned = traceGiantDuctLine(staggeredSegs, { x: 0.25, y: 0.22 }, { aspectRatio: 1 });
  assert.ok(turned);
  assert.ok(Math.max(...turned.points.map((p) => p.y)) >= 0.54, 'Expected staggered elbow to continue downward to y=0.55');
});

test('autoClassifyProjectLayerRole, autoFillProjectLayerRoles, and canonical isDuctLayer(layerIndex) manage project layer types consistently', () => {
  assert.equal(autoClassifyProjectLayerRole('M-Supply Air'), 'DUCT');
  assert.equal(autoClassifyProjectLayerRole('M-HVAC-DFLX-4'), 'FLEX');
  assert.equal(autoClassifyProjectLayerRole('M-HVAC-CDFF'), 'DIFFUSER');
  assert.equal(autoClassifyProjectLayerRole('A-WALL'), 'IGNORE');

  const layers: CadLayerInfo[] = [
    { index: 1, name: 'M-Supply Air', color: '#38BDF8', defaultVisible: true, entityCount: 10 },
    { index: 2, name: 'M-HVAC-DFLX', color: '#A78BFA', defaultVisible: true, entityCount: 8 },
    { index: 3, name: 'M-DIFF-GRILLE', color: '#FFB300', defaultVisible: true, entityCount: 6 },
    { index: 4, name: 'CUSTOM-MAIN', color: '#FFFFFF', defaultVisible: true, entityCount: 12 },
  ];

  // Existing override on CUSTOM-MAIN should be preserved while missing layers auto-fill
  const initialOverrides: ProjectLayerRolesMap = { 'CUSTOM-MAIN': 'DUCT' };
  const filled = autoFillProjectLayerRoles(layers, initialOverrides);
  assert.equal(filled.changed, true);
  const expectedRoles: ProjectLayerRolesMap = {
    'CUSTOM-MAIN': 'DUCT',
    'M-Supply Air': 'DUCT',
    'M-HVAC-DFLX': 'FLEX',
    'M-DIFF-GRILLE': 'DIFFUSER',
  };
  assert.deepEqual(filled.layerRoles, expectedRoles);

  // Second pass with all layers populated must report changed=false
  const secondPass = autoFillProjectLayerRoles(layers, filled.layerRoles);
  assert.equal(secondPass.changed, false);

  try {
    setActiveDuctLayerContext(layers, expectedRoles);
    assert.equal(isDuctLayer(1), true);
    assert.equal(isDuctLayer(2), false); // Flex is not rigid Duct
    assert.equal(isDuctLayer(3), false); // Diffuser/Grille is not Duct
    assert.equal(isDuctLayer(4), true); // User marked custom layer as Duct
    assert.equal(isDuctLayer(undefined), false);

    // Ignoring M-Supply Air excludes it from traceGiantDuctLine when project layers are configured
    const updatedRoles: ProjectLayerRolesMap = { ...expectedRoles, 'M-Supply Air': 'IGNORE' };
    setActiveDuctLayerContext(layers, updatedRoles);
    assert.equal(isDuctLayer(1), false);

    const segs: PdfVectorSegment[] = [
      { p1: { x: 0.1, y: 0.3 }, p2: { x: 0.5, y: 0.3 }, lengthNorm: 0.4, layerIndex: 1 },
      { p1: { x: 0.1, y: 0.6 }, p2: { x: 0.5, y: 0.6 }, lengthNorm: 0.4, layerIndex: 4 },
    ];
    const ignoredHit = traceGiantDuctLine(segs, { x: 0.3, y: 0.3 }, {
      aspectRatio: 1,
      layers,
      layerRoles: updatedRoles,
    });
    assert.equal(ignoredHit, null);

    const customHit = traceGiantDuctLine(segs, { x: 0.3, y: 0.6 }, {
      aspectRatio: 1,
      layers,
      layerRoles: updatedRoles,
    });
    assert.ok(customHit);
    assert.equal(customHit.layerIndex, 4);
  } finally {
    setActiveDuctLayerContext([], {});
  }
});






