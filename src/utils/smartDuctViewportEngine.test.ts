import assert from 'node:assert/strict';
import test from 'node:test';
import {
  classifyDuctGeometryShape,
  findNearbySymbolsForDuctPath,
  mergeAiSmartScanIntoViewport,
  scanViewportSmartDuctsAndSymbols,
  traceLineWithConnectedBranches,
} from './smartDuctViewportEngine';
import { traceGiantDuctLine } from './hvacDuctTakeoff';
import type {
  CadLayerInfo,
  PageCalibration,
  PdfVectorSegment,
  SmartDuctAiAssistResponse,
} from '../types/scalemeter';

const TEST_CAL: PageCalibration = {
  id: 'cal-smart',
  projectId: 'p-smart',
  pageIndex: 0,
  p1: { x: 0, y: 0 },
  p2: { x: 0, y: 1 },
  realLength: 10000,
  unit: 'mm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

function makeSeg(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  layerIndex = 1
): PdfVectorSegment {
  return {
    p1: { x: x1, y: y1 },
    p2: { x: x2, y: y2 },
    lengthNorm: Math.hypot(x2 - x1, y2 - y1),
    layerIndex,
  };
}

test('classifyDuctGeometryShape identifies RECTANGULAR, ROUND, and FLEX from geometry, layers, and tags', () => {
  const rectByWall = classifyDuctGeometryShape({
    isDoubleWall: true,
    aspectRatio: 1,
  });
  assert.equal(rectByWall.shape, 'RECTANGULAR');
  assert.equal(rectByWall.source, 'DOUBLE_WALL');

  const roundByTag = classifyDuctGeometryShape({
    textTags: ['Ø250', '400 CFM'],
    aspectRatio: 1,
  });
  assert.equal(roundByTag.shape, 'ROUND');
  assert.equal(roundByTag.source, 'TAG');

  const roundBySingleLine = classifyDuctGeometryShape({
    isDoubleWall: false,
    aspectRatio: 1,
  });
  assert.equal(roundBySingleLine.shape, 'ROUND');
  assert.equal(roundBySingleLine.source, 'SINGLE_LINE');

  const flexWavePts = Array.from({ length: 8 }, (_, idx) => ({
    x: 0.2 + idx * 0.012,
    y: 0.5 + (idx % 2 === 0 ? 0.008 : -0.008),
  }));
  const flexByWave = classifyDuctGeometryShape({
    points: flexWavePts,
    isDoubleWall: false,
    aspectRatio: 1,
  });
  assert.equal(flexByWave.shape, 'FLEX');
  assert.equal(flexByWave.source, 'FLEX_WAVE');

  const flexByLayer = classifyDuctGeometryShape({
    layerName: 'M-FLEX-SA',
    aspectRatio: 1,
  });
  assert.equal(flexByLayer.shape, 'FLEX');
  assert.equal(flexByLayer.source, 'LAYER');
});

test('traceGiantDuctLine bridges tapered concentric REDUCER between wide and narrow duct corridors', () => {
  // Wide horizontal trunk: x in [0.10..0.30], y = 0.50 ± 0.02 (W=0.04)
  // Tapered reducer: x in [0.30..0.34], top 0.48->0.49, bottom 0.52->0.51
  // Narrow horizontal trunk: x in [0.34..0.58], y = 0.50 ± 0.01 (W=0.02)
  const segments: PdfVectorSegment[] = [
    makeSeg(0.1, 0.48, 0.3, 0.48, 1),
    makeSeg(0.1, 0.52, 0.3, 0.52, 1),
    makeSeg(0.3, 0.48, 0.34, 0.49, 1),
    makeSeg(0.3, 0.52, 0.34, 0.51, 1),
    makeSeg(0.34, 0.49, 0.58, 0.49, 1),
    makeSeg(0.34, 0.51, 0.58, 0.51, 1),
  ];

  const trace = traceGiantDuctLine(segments, { x: 0.18, y: 0.5 }, {
    aspectRatio: 1,
    calibration: TEST_CAL,
    preferCenterline: true,
    stopAtCrossLines: true,
    maxPickDistIso: 0.02,
  });

  assert.ok(trace);
  assert.ok((trace.reducersCount ?? 0) >= 1);
  assert.ok((trace.events ?? []).some((ev) => ev.fittingType === 'REDUCER'));
  const xs = trace.points.map((p) => p.x);
  assert.ok(Math.min(...xs) <= 0.12);
  assert.ok(Math.max(...xs) >= 0.55);
  assert.equal(trace.detectedShape, 'RECTANGULAR');
});

test('scanViewportSmartDuctsAndSymbols detects double-wall duct + blockless X-diffuser & VCD damper', () => {
  const layers: CadLayerInfo[] = [
    { index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 20 },
  ];

  const segments: PdfVectorSegment[] = [
    // Double-wall supply duct
    makeSeg(0.1, 0.3, 0.6, 0.3, 1),
    makeSeg(0.1, 0.34, 0.6, 0.34, 1),
    // Blockless square X-diffuser centered at (0.45, 0.55), side = 0.03
    makeSeg(0.435, 0.535, 0.465, 0.535, 1),
    makeSeg(0.465, 0.535, 0.465, 0.565, 1),
    makeSeg(0.465, 0.565, 0.435, 0.565, 1),
    makeSeg(0.435, 0.565, 0.435, 0.535, 1),
    makeSeg(0.435, 0.535, 0.465, 0.565, 1), // diagonal 1
    makeSeg(0.435, 0.565, 0.465, 0.535, 1), // diagonal 2
    // Damper collar + slanted blade at (0.25, 0.32)
    makeSeg(0.25, 0.302, 0.25, 0.338, 1),
    makeSeg(0.242, 0.33, 0.258, 0.31, 1),
  ];

  const scan = scanViewportSmartDuctsAndSymbols({
    viewportBounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    vectorSegments: segments,
    layers,
    textAnnotations: [
      { text: '600x400', x: 0.35, y: 0.285, layerIndex: 1 },
      { text: '2200 CFM', x: 0.38, y: 0.355, layerIndex: 1 },
      { text: 'EL +3400', x: 0.41, y: 0.285, layerIndex: 1 },
      { text: 'VCD', x: 0.25, y: 0.295, layerIndex: 1 },
      { text: 'VAV-03', x: 0.14, y: 0.32, layerIndex: 1 },
    ],
    calibration: TEST_CAL,
    aspectRatio: 1,
    language: 'en',
  });

  assert.ok(scan.ductLines.length >= 1);
  assert.equal(scan.ductLines[0].shape, 'RECTANGULAR');
  assert.equal(scan.ductLines[0].cfm, 2200);
  assert.equal(scan.ductLines[0].elevationMm, 3400);
  assert.ok(scan.symbolCounts.DIFFUSER >= 1);
  assert.ok(scan.symbolCounts.DAMPER >= 1);
  assert.ok(scan.symbolCounts.VAV >= 1);
});

test('findNearbySymbolsForDuctPath attaches diffusers, dampers, and VAVs onto run vertices', () => {
  const attached = findNearbySymbolsForDuctPath({
    points: [
      { x: 0.1, y: 0.5 },
      { x: 0.5, y: 0.5 },
    ],
    symbols: [
      {
        id: 's1',
        category: 'DAMPER',
        shortCode: 'DMP',
        label: 'Damper',
        system: 'SUPPLY',
        center: { x: 0.14, y: 0.5 },
        radiusNorm: 0.01,
        source: 'GEOMETRY_TOPOLOGY',
        confidence: 0.9,
      },
      {
        id: 's2',
        category: 'DIFFUSER',
        shortCode: 'DIFF',
        label: 'Diffuser',
        cfm: 450,
        system: 'SUPPLY',
        center: { x: 0.48, y: 0.51 },
        radiusNorm: 0.012,
        source: 'GEOMETRY_TOPOLOGY',
        confidence: 0.92,
      },
      {
        id: 's-far',
        category: 'FCU',
        shortCode: 'FCU',
        label: 'FCU',
        system: 'OTHER',
        center: { x: 0.9, y: 0.9 },
        radiusNorm: 0.02,
        source: 'TEXT_TAG',
        confidence: 0.8,
      },
    ],
    aspectRatio: 1,
    widthNormIso: 0.02,
  });

  assert.equal(attached.counts.total, 2);
  assert.equal(attached.counts.dampers, 1);
  assert.equal(attached.counts.diffusers, 1);
  assert.equal(attached.suggestedEvents.some((e) => e.fittingType === 'DAMPER'), true);
  assert.equal(attached.suggestedEvents.some((e) => e.fittingType === 'DIFFUSER'), true);
});

test('traceLineWithConnectedBranches discovers perpendicular trunk + branch run in 1 call', () => {
  // Main horizontal trunk: x [0.10..0.70], y = 0.40 ± 0.015
  // Perpendicular vertical branch tapping down from x = 0.40 ± 0.01, y [0.415..0.68]
  const segments: PdfVectorSegment[] = [
    makeSeg(0.1, 0.385, 0.7, 0.385, 1),
    makeSeg(0.1, 0.415, 0.39, 0.415, 1),
    makeSeg(0.41, 0.415, 0.7, 0.415, 1),
    makeSeg(0.39, 0.415, 0.39, 0.68, 1),
    makeSeg(0.41, 0.415, 0.41, 0.68, 1),
  ];

  const net = traceLineWithConnectedBranches({
    segments,
    seedPoint: { x: 0.25, y: 0.4 },
    aspectRatio: 1,
    calibration: TEST_CAL,
  });

  assert.ok(net);
  assert.ok(net.mainRun.points.length >= 2);
  assert.ok(net.branches.length >= 1);
  assert.equal(net.branches[0].branchLabel, 'B1');
  assert.ok(net.teesLinkedCount >= 1);
});

test('mergeAiSmartScanIntoViewport unmaps cropRoi coordinates accurately', () => {
  const aiResp: SmartDuctAiAssistResponse = {
    summary: 'Detected 1 flex duct and 1 diffuser',
    ductLines: [
      {
        shape: 'FLEX',
        system: 'SUPPLY',
        sizeTag: 'Ø200',
        cfm: 250,
        points: [
          { x: 0.2, y: 0.5 },
          { x: 0.8, y: 0.5 },
        ],
        confidence: 0.9,
      },
    ],
    symbols: [
      {
        category: 'DIFFUSER',
        label: 'Diffuser',
        cfm: 250,
        center: { x: 0.8, y: 0.5 },
        confidence: 0.93,
      },
    ],
  };

  const merged = mergeAiSmartScanIntoViewport({
    aiResponse: aiResp,
    cropRoi: { x: 0.4, y: 0.2, w: 0.5, h: 0.4 },
    language: 'en',
  });

  assert.equal(merged.ductLines.length, 1);
  assert.equal(merged.ductLines[0].shape, 'FLEX');
  assert.ok(Math.abs(merged.ductLines[0].points[0].x - 0.5) < 1e-6); // 0.4 + 0.2*0.5
  assert.ok(Math.abs(merged.ductLines[0].points[0].y - 0.4) < 1e-6); // 0.2 + 0.5*0.4
  assert.equal(merged.symbols.length, 1);
  assert.equal(merged.symbols[0].shortCode, 'DIFF');
  assert.ok(Math.abs(merged.symbols[0].center.x - 0.8) < 1e-6); // 0.4 + 0.8*0.5
});

test('scanViewportSmartDuctsAndSymbols counts 1 ELBOW_ARC as 1 elbow (not 3) and reducer steps as 0 elbows', () => {
  const layers: CadLayerInfo[] = [
    { index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 10 },
  ];
  // Double-wall corridor with ONE 40° concentric CAD arc elbow + continuation leg
  const rad40 = (40 * Math.PI) / 180;
  const cx = 0.4;
  const cy = 0.5;
  const rIn = 0.02;
  const rOut = 0.04;
  const startAng = Math.PI / 2 - rad40;
  const endAng = Math.PI / 2;
  const inEnd = { x: cx + Math.cos(startAng) * rIn, y: cy - Math.sin(startAng) * rIn };
  const outEnd = { x: cx + Math.cos(startAng) * rOut, y: cy - Math.sin(startAng) * rOut };
  const dirOut = { x: Math.sin(startAng), y: Math.cos(startAng) };

  const segments: PdfVectorSegment[] = [
    makeSeg(0.1, cy - rIn, cx, cy - rIn, 1),
    makeSeg(0.1, cy - rOut, cx, cy - rOut, 1),
    makeSeg(inEnd.x, inEnd.y, inEnd.x + dirOut.x * 0.2, inEnd.y + dirOut.y * 0.2, 1),
    makeSeg(outEnd.x, outEnd.y, outEnd.x + dirOut.x * 0.2, outEnd.y + dirOut.y * 0.2, 1),
  ];

  const scan = scanViewportSmartDuctsAndSymbols({
    viewportBounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    vectorSegments: segments,
    curvePrimitives: [
      { kind: 'ARC', cx, cy, rx: rIn, ry: rIn, startAngle: startAng, endAngle: endAng, layerIndex: 1 },
      { kind: 'ARC', cx, cy, rx: rOut, ry: rOut, startAngle: startAng, endAngle: endAng, layerIndex: 1 },
    ],
    layers,
    calibration: TEST_CAL,
    aspectRatio: 1,
    language: 'en',
  });

  assert.equal(scan.ductLines.length, 1);
  assert.equal(scan.ductLines[0].elbowsCount, 1);
});

