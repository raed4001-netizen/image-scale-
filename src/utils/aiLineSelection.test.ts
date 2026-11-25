import test from 'node:test';
import assert from 'node:assert/strict';
import { collectAiSelectionCandidates, resolveAiSelectedCandidate } from './aiLineSelection';
import { CadDetectedShape, CadLayerInfo, PdfVectorSegment } from '../types/scalemeter';

test('collectAiSelectionCandidates skips hidden layers, respects ROI, and orders nearest to tapNorm', () => {
  const layers: CadLayerInfo[] = [
    { index: 0, name: 'WALLS', color: '#111827', defaultVisible: true, entityCount: 4 },
    { index: 1, name: 'HVAC-SUPPLY', color: '#06b6d4', defaultVisible: false, entityCount: 2 },
  ];
  const vectorShapes: CadDetectedShape[] = [
    {
      id: 'far_wall',
      kind: 'POLYGON',
      sourceKind: 'POLYGON',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.25, y: 0.1 },
        { x: 0.25, y: 0.2 },
        { x: 0.1, y: 0.2 },
      ],
      closed: true,
      totalLengthNorm: 0.5,
      layerIndex: 0,
      minX: 0.1,
      minY: 0.1,
      maxX: 0.25,
      maxY: 0.2,
    },
    {
      id: 'hidden_duct',
      kind: 'POLYLINE',
      sourceKind: 'POLYLINE',
      points: [
        { x: 0.48, y: 0.48 },
        { x: 0.55, y: 0.48 },
        { x: 0.55, y: 0.55 },
      ],
      closed: false,
      totalLengthNorm: 0.14,
      layerIndex: 1,
      minX: 0.48,
      minY: 0.48,
      maxX: 0.55,
      maxY: 0.55,
    },
    {
      id: 'tap_corridor',
      kind: 'POLYLINE',
      sourceKind: 'POLYLINE',
      points: [
        { x: 0.45, y: 0.5 },
        { x: 0.6, y: 0.5 },
        { x: 0.6, y: 0.62 },
      ],
      closed: false,
      totalLengthNorm: 0.27,
      layerIndex: 0,
      minX: 0.45,
      minY: 0.5,
      maxX: 0.6,
      maxY: 0.62,
    },
  ];
  const vectorSegments: PdfVectorSegment[] = [
    { p1: { x: 0.46, y: 0.52 }, p2: { x: 0.58, y: 0.52 }, lengthNorm: 0.12, layerIndex: 0 },
  ];

  const cands = collectAiSelectionCandidates({
    vectorShapes,
    vectorSegments,
    layers,
    hiddenLayerIndices: new Set([1]),
    tapNorm: { x: 0.5, y: 0.5 },
    cropRoi: { x: 0.35, y: 0.35, w: 0.35, h: 0.35 },
  });

  assert.equal(cands.some((c) => c.candidateId === 'shape:hidden_duct'), false, 'hidden layer must be filtered');
  assert.equal(cands.some((c) => c.candidateId === 'shape:far_wall'), false, 'outside ROI shape filtered');
  assert.equal(cands[0].candidateId, 'shape:tap_corridor', 'closest visible shape ranks first');
  assert.equal(cands[0].layerName, 'WALLS');
});

test('resolveAiSelectedCandidate resolves exact IDs, full vertices, alternatives, and coordinate snap fallbacks', () => {
  const fullShapes: CadDetectedShape[] = [
    {
      id: 'arc_door',
      kind: 'POLYLINE',
      sourceKind: 'ARC',
      points: Array.from({ length: 30 }, (_, i) => ({
        x: 0.4 + Math.cos((i / 29) * (Math.PI / 2)) * 0.05,
        y: 0.4 + Math.sin((i / 29) * (Math.PI / 2)) * 0.05,
      })),
      closed: false,
      totalLengthNorm: 0.078,
      layerIndex: 2,
      minX: 0.4,
      minY: 0.4,
      maxX: 0.45,
      maxY: 0.45,
    },
  ];

  const cands = collectAiSelectionCandidates({
    vectorShapes: fullShapes,
    vectorSegments: [
      { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.35, y: 0.2 }, lengthNorm: 0.15, layerIndex: 0 },
    ],
  });

  const exactRes = resolveAiSelectedCandidate(
    {
      matchedCandidateId: 'shape:arc_door',
      alternativeCandidateIds: ['seg:0'],
      confidence: 0.92,
      reason: 'Matched interior door swing arc',
    },
    cands,
    fullShapes
  );
  assert.ok(exactRes !== null);
  assert.equal(exactRes.matchedCandidateId, 'shape:arc_door');
  assert.equal(exactRes.points.length, 30, 'restores full un-decimated shape vertices');
  assert.equal(exactRes.sourceKind, 'ARC');
  assert.equal(exactRes.alternatives[0].candidateId, 'seg:0');

  // Fallback snapping when AI misses ID but returns fallbackP1/fallbackP2 near seg:0 midpoint
  const fallbackSnap = resolveAiSelectedCandidate(
    {
      matchedCandidateId: 'unknown:99',
      fallbackP1: { x: 0.21, y: 0.205 },
      fallbackP2: { x: 0.34, y: 0.205 },
      confidence: 0.78,
      reason: 'Near horizontal partition wall',
    },
    cands,
    fullShapes
  );
  assert.ok(fallbackSnap !== null);
  assert.equal(fallbackSnap.matchedCandidateId, 'seg:0', 'snaps onto exact vector segment candidate');
  assert.deepEqual(fallbackSnap.points, [
    { x: 0.2, y: 0.2 },
    { x: 0.35, y: 0.2 },
  ]);
});
