import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildEnhancedAiSelectionCandidates,
  mergeAiFittingsIntoSchedule,
  refineAiRecognizedShapes,
  snapAiPolylineToGeometry,
} from './aiGeometrySnapper';
import { resolveAiSelectedCandidate } from './aiLineSelection';
import {
  CadLayerInfo,
  DuctFittingScheduleSummary,
  PdfVectorSegment,
} from '../types/scalemeter';

describe('aiGeometrySnapper & enhanced AI selection', () => {
  it('snaps rough AI polygon and duct centerline vertices to exact CAD coordinates', () => {
    const segs: PdfVectorSegment[] = [
      // Closed room rectangle [0.2..0.6] x [0.2..0.5]
      { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.6, y: 0.2 }, lengthNorm: 0.4, layerIndex: 1 },
      { p1: { x: 0.6, y: 0.2 }, p2: { x: 0.6, y: 0.5 }, lengthNorm: 0.3, layerIndex: 1 },
      { p1: { x: 0.6, y: 0.5 }, p2: { x: 0.2, y: 0.5 }, lengthNorm: 0.4, layerIndex: 1 },
      { p1: { x: 0.2, y: 0.5 }, p2: { x: 0.2, y: 0.2 }, lengthNorm: 0.3, layerIndex: 1 },
      // Parallel double-wall duct at y=0.70 and y=0.74 -> centerline y=0.72
      { p1: { x: 0.1, y: 0.7 }, p2: { x: 0.8, y: 0.7 }, lengthNorm: 0.7, layerIndex: 2 },
      { p1: { x: 0.1, y: 0.74 }, p2: { x: 0.8, y: 0.74 }, lengthNorm: 0.7, layerIndex: 2 },
    ];

    const roomSnap = snapAiPolylineToGeometry(
      [
        { x: 0.204, y: 0.197 },
        { x: 0.596, y: 0.203 },
        { x: 0.602, y: 0.504 },
        { x: 0.198, y: 0.496 },
      ],
      segs,
      { aspectRatio: 1, closed: true }
    );
    assert.equal(roomSnap.snappedToCad, true);
    assert.equal(roomSnap.snappedVertices, 4);
    assert.equal(roomSnap.dominantLayerIndex, 1);
    assert.deepEqual(roomSnap.points[0], { x: 0.2, y: 0.2 });
    assert.deepEqual(roomSnap.points[2], { x: 0.6, y: 0.5 });

    const ductSnap = snapAiPolylineToGeometry(
      [
        { x: 0.15, y: 0.716 },
        { x: 0.75, y: 0.724 },
      ],
      segs,
      { aspectRatio: 1, preferCenterline: true }
    );
    assert.equal(ductSnap.snappedToCad, true);
    assert.ok(Math.abs(ductSnap.points[0].y - 0.72) < 1e-4);
    assert.ok(Math.abs(ductSnap.points[1].y - 0.72) < 1e-4);
    assert.equal(ductSnap.dominantLayerIndex, 2);
  });

  it('synthesizes traced loops, line chains, and duct centerlines for exploded CAD segments', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply Air-1', color: '#38BDF8', defaultVisible: true, entityCount: 4 },
      { index: 2, name: 'A-WALL', color: '#E2E8F0', defaultVisible: true, entityCount: 4 },
    ];
    const segs: PdfVectorSegment[] = [
      // Parallel duct walls
      { p1: { x: 0.1, y: 0.3 }, p2: { x: 0.5, y: 0.3 }, lengthNorm: 0.4, layerIndex: 1 },
      { p1: { x: 0.1, y: 0.33 }, p2: { x: 0.5, y: 0.33 }, lengthNorm: 0.4, layerIndex: 1 },
      // Closed exploded wall loop around (0.3, 0.3)
      { p1: { x: 0.2, y: 0.25 }, p2: { x: 0.4, y: 0.25 }, lengthNorm: 0.2, layerIndex: 2 },
      { p1: { x: 0.4, y: 0.25 }, p2: { x: 0.4, y: 0.45 }, lengthNorm: 0.2, layerIndex: 2 },
      { p1: { x: 0.4, y: 0.45 }, p2: { x: 0.2, y: 0.45 }, lengthNorm: 0.2, layerIndex: 2 },
      { p1: { x: 0.2, y: 0.45 }, p2: { x: 0.2, y: 0.25 }, lengthNorm: 0.2, layerIndex: 2 },
    ];

    const cands = buildEnhancedAiSelectionCandidates({
      vectorSegments: segs,
      layers,
      tapNorm: { x: 0.3, y: 0.315 },
      aspectRatio: 1,
    });
    const ids = new Set(cands.map((c) => c.candidateId));
    assert.ok(ids.has('synth:duct-centerline'), 'should synthesize duct centerline candidate');
    assert.ok(
      cands.some((c) => c.candidateId.startsWith('synth:traced-')),
      'should synthesize traced polyline/loop candidate'
    );
  });

  it('resolves multi-point AI fallback shapes and refines scanned shapes onto CAD vectors', () => {
    const segs: PdfVectorSegment[] = [
      { p1: { x: 0.25, y: 0.25 }, p2: { x: 0.55, y: 0.25 }, lengthNorm: 0.3, layerIndex: 4 },
      { p1: { x: 0.55, y: 0.25 }, p2: { x: 0.55, y: 0.55 }, lengthNorm: 0.3, layerIndex: 4 },
      { p1: { x: 0.55, y: 0.55 }, p2: { x: 0.25, y: 0.55 }, lengthNorm: 0.3, layerIndex: 4 },
      { p1: { x: 0.25, y: 0.55 }, p2: { x: 0.25, y: 0.25 }, lengthNorm: 0.3, layerIndex: 4 },
    ];

    const resolved = resolveAiSelectedCandidate(
      {
        matchedCandidateId: '',
        reason: 'Detected closed room perimeter',
        confidence: 0.91,
        fallbackPoints: [
          { x: 0.253, y: 0.248 },
          { x: 0.547, y: 0.252 },
          { x: 0.552, y: 0.548 },
          { x: 0.249, y: 0.551 },
        ],
        fallbackClosed: true,
        detectedKind: 'POLYGON',
      },
      [],
      undefined,
      segs,
      1
    );
    assert.ok(resolved);
    assert.equal(resolved.closed, true);
    assert.equal(resolved.sourceKind, 'POLYGON');
    assert.equal(resolved.layerIndex, 4);
    assert.deepEqual(resolved.points[0], { x: 0.25, y: 0.25 });

    const refined = refineAiRecognizedShapes(
      [
        {
          id: 's1',
          label: 'Room 101',
          category: 'ROOM',
          kind: 'POLYGON',
          points: [
            { x: 0.252, y: 0.251 },
            { x: 0.548, y: 0.251 },
            { x: 0.549, y: 0.549 },
            { x: 0.251, y: 0.548 },
          ],
          closed: true,
          snappedToCad: false,
          confidence: 0.9,
        },
      ],
      segs,
      { aspectRatio: 1 }
    );
    assert.equal(refined.length, 1);
    assert.equal(refined[0].snappedToCad, true);
    assert.deepEqual(refined[0].points[0], { x: 0.25, y: 0.25 });
  });

  it('merges AI-discovered HVAC fittings without duplicating existing CAD detections', () => {
    const base: DuctFittingScheduleSummary = {
      fittings: [
        {
          id: 'fit-1',
          kind: 'DIFFUSER',
          label: 'Diffuser / Grille',
          system: 'SUPPLY',
          center: { x: 0.2, y: 0.2 },
          radiusNorm: 0.008,
          source: 'CAD_BLOCK',
          confidence: 0.95,
        },
      ],
      groups: [],
      totalCount: 1,
    };

    const merged = mergeAiFittingsIntoSchedule(
      base,
      [
        // Duplicate near (0.2, 0.2) -> ignored
        {
          kind: 'DIFFUSER',
          label: 'Supply Diffuser',
          center: { x: 0.203, y: 0.202 },
          sizeTag: '600x600',
          confidence: 0.88,
        },
        // Distinct VCD damper -> added
        {
          kind: 'DAMPER',
          label: 'Supply VCD',
          center: { x: 0.65, y: 0.4 },
          sizeTag: '500x300',
          confidence: 0.9,
        },
      ],
      { layers: [], aspectRatio: 1, language: 'en' }
    );

    assert.equal(merged.totalCount, 2);
    assert.equal(merged.groups.length, 2);
    const damper = merged.fittings.find((f) => f.kind === 'DAMPER');
    assert.ok(damper);
    assert.equal(damper.source, 'AI_VISION');
  });
});
