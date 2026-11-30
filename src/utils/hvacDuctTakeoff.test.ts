import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDuctOrderCsv,
  classifyHvacLayerSystem,
  computeDuctBuySummary,
  estimateDoubleWallFactor,
  isLikelyDuctLayer,
  mergeSegmentsIntoGiantRuns,
  recognizeFastLineChain,
  traceGiantDuctLine,
} from './hvacDuctTakeoff.ts';
import type { CadLayerInfo, PageCalibration, PdfVectorSegment } from '../types/scalemeter.ts';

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


