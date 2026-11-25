import test from 'node:test';
import assert from 'node:assert/strict';
import { collectTraceSegments, traceDisjointedPolyline } from './tracePathEngine';
import { PdfVectorSegment } from '../types/scalemeter';

test('traceDisjointedPolyline bridges broken collinear segments into continuous chain', () => {
  const segments: PdfVectorSegment[] = [
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.25, y: 0.2 }, lengthNorm: 0.15, layerIndex: 0 },
    // 0.014 gap (door / break)
    { p1: { x: 0.264, y: 0.2 }, p2: { x: 0.42, y: 0.2 }, lengthNorm: 0.156, layerIndex: 0 },
    // Another 0.012 gap then 90deg corner turn downward
    { p1: { x: 0.432, y: 0.2 }, p2: { x: 0.55, y: 0.2 }, lengthNorm: 0.118, layerIndex: 0 },
    { p1: { x: 0.55, y: 0.2 }, p2: { x: 0.55, y: 0.36 }, lengthNorm: 0.16, layerIndex: 0 },
  ];

  const res = traceDisjointedPolyline({ x: 0.3, y: 0.203 }, 1, segments);
  assert.ok(res, 'expected trace result');
  assert.equal(res.primaryHypothesis.closed, false, 'open wall chain should be preferred');
  assert.equal(res.primaryHypothesis.matchedSegmentsCount, 4);
  assert.equal(res.primaryHypothesis.bridgedGaps.length, 2);
  assert.ok(res.primaryHypothesis.points.length >= 4);
});

test('traceDisjointedPolyline auto-detects closed loop across door/corner gaps', () => {
  // Rectangular room with 2 small door/corner gaps
  const segments: PdfVectorSegment[] = [
    // Top wall (broken into 2 pieces by small gap)
    { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.34, y: 0.2 }, lengthNorm: 0.14, layerIndex: 1 },
    { p1: { x: 0.352, y: 0.2 }, p2: { x: 0.5, y: 0.2 }, lengthNorm: 0.148, layerIndex: 1 },
    // Right wall
    { p1: { x: 0.5, y: 0.2 }, p2: { x: 0.5, y: 0.45 }, lengthNorm: 0.25, layerIndex: 1 },
    // Bottom wall (door gap before corner)
    { p1: { x: 0.5, y: 0.45 }, p2: { x: 0.215, y: 0.45 }, lengthNorm: 0.285, layerIndex: 1 },
    // Left wall closing back to (0.2, 0.2)
    { p1: { x: 0.2, y: 0.45 }, p2: { x: 0.2, y: 0.2 }, lengthNorm: 0.25, layerIndex: 1 },
  ];

  const res = traceDisjointedPolyline({ x: 0.5, y: 0.31 }, 1, segments);
  assert.ok(res, 'expected trace result for gapped room');
  assert.equal(res.primaryHypothesis.closed, true, 'should infer closed room loop');
  assert.equal(res.primaryHypothesis.matchedSegmentsCount, 5);
  assert.equal(res.primaryHypothesis.bridgedGaps.length, 2);
  assert.ok(
    res.hypotheses.some((h) => !h.closed),
    'should also supply open-chain alternative hypothesis'
  );
});

test('traceDisjointedPolyline prioritizes same-layer crisp corner over adjacent parallel stub or wrong layer', () => {
  const segments: PdfVectorSegment[] = [
    // Main duct line on layer 2
    { p1: { x: 0.2, y: 0.5 }, p2: { x: 0.4, y: 0.5 }, lengthNorm: 0.2, layerIndex: 2 },
    // Parallel offset line nearby (0.01 away vertically) — should NOT jump sideways onto it
    { p1: { x: 0.4, y: 0.51 }, p2: { x: 0.55, y: 0.51 }, lengthNorm: 0.15, layerIndex: 2 },
    // Crisp 90deg corner continuation on same layer 2
    { p1: { x: 0.4, y: 0.5 }, p2: { x: 0.4, y: 0.32 }, lengthNorm: 0.18, layerIndex: 2 },
    // Collinear continuation on different layer 5
    { p1: { x: 0.402, y: 0.5 }, p2: { x: 0.52, y: 0.5 }, lengthNorm: 0.118, layerIndex: 5 },
  ];

  const res = traceDisjointedPolyline({ x: 0.25, y: 0.5 }, 1, segments);
  assert.ok(res);
  // Connected same-layer 90deg corner (cost 0.055) beats cross-layer jump (cost 0.24+) and lateral parallel jump
  const hasCornerEndpoint = res.primaryHypothesis.points.some(
    (p) => Math.abs(p.x - 0.4) < 0.01 && Math.abs(p.y - 0.32) < 0.01
  );
  assert.equal(hasCornerEndpoint, true, 'same-layer connected 90deg corner should win');
  assert.ok(res.hypotheses.length >= 2, 'alternative branch hypothesis should be captured');
});

test('collectTraceSegments extracts local visible lines from GPU buffers before post-paint hydration completes', () => {
  const gpuLineCoords = new Float32Array([
    0.1, 0.1, 0.3, 0.1, // visible near seed
    0.31, 0.1, 0.45, 0.1, // hidden layer 4
    0.312, 0.1, 0.5, 0.1, // visible near seed (broken gap)
    0.92, 0.92, 0.98, 0.92, // outside local radius around (0.2, 0.1)
  ]);
  const gpuLineLayers = new Uint16Array([0, 4, 0, 0]);

  const segs = collectTraceSegments({
    vectorSegments: [],
    hiddenLayerIndices: new Set([4]),
    gpuLineCoords,
    gpuLineLayers,
    gpuLineVertexCount: 8,
    seedNorm: { x: 0.2, y: 0.1 },
    localRadiusNorm: 0.35,
  });

  assert.equal(segs.length, 2, 'hidden layer and distant segments must be excluded');
  const traced = traceDisjointedPolyline({ x: 0.2, y: 0.1 }, 1, segs);
  assert.ok(traced);
  assert.equal(traced.primaryHypothesis.matchedSegmentsCount, 2);
  assert.equal(traced.primaryHypothesis.bridgedGaps.length, 1);
});

test('collectTraceSegments merges local GPU buffer segments with existing vectorSegments', () => {
  const gpuLineCoords = new Float32Array([
    0.2, 0.3, 0.35, 0.3, // already present in vectorSegments (should deduplicate)
    0.35, 0.3, 0.48, 0.3, // missing from sampled vectorSegments — must be pulled from GPU buffer
  ]);
  const gpuLineLayers = new Uint16Array([2, 2]);
  const vectorSegments: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.3 }, p2: { x: 0.35, y: 0.3 }, lengthNorm: 0.15, layerIndex: 2 },
    // Extra block instance segment near seed that might not exist in flat GPU line array
    { p1: { x: 0.48, y: 0.3 }, p2: { x: 0.48, y: 0.42 }, lengthNorm: 0.12, layerIndex: 2 },
  ];

  const merged = collectTraceSegments({
    vectorSegments,
    hiddenLayerIndices: new Set(),
    gpuLineCoords,
    gpuLineLayers,
    gpuLineVertexCount: 4,
    seedNorm: { x: 0.35, y: 0.3 },
    localRadiusNorm: 0.3,
  });

  assert.equal(merged.length, 3, 'should merge deduplicated GPU lines + vectorSegments');
  const traced = traceDisjointedPolyline({ x: 0.25, y: 0.3 }, 1, merged);
  assert.ok(traced);
  assert.equal(traced.primaryHypothesis.matchedSegmentsCount, 3);
});

