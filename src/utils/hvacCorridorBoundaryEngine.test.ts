import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeCorridorTransverseBoundaries,
  hasSolidTransverseStopAtTip,
} from './hvacCorridorBoundaryEngine';
import { PdfVectorSegment } from '../types/scalemeter';

describe('hvacCorridorBoundaryEngine', () => {
  it('trims vertical duct centerline cleanly at horizontal crossing lines without overshooting', () => {
    const segs: PdfVectorSegment[] = [
      // Long continuous vertical duct walls from y=0.10 to y=0.80, width=0.04 around x=0.40
      { p1: { x: 0.38, y: 0.1 }, p2: { x: 0.38, y: 0.8 }, lengthNorm: 0.7, layerIndex: 2 },
      { p1: { x: 0.42, y: 0.1 }, p2: { x: 0.42, y: 0.8 }, lengthNorm: 0.7, layerIndex: 2 },
      // Top horizontal boundary at y=0.22
      { p1: { x: 0.38, y: 0.22 }, p2: { x: 0.42, y: 0.22 }, lengthNorm: 0.04, layerIndex: 2 },
      // Bottom horizontal boundary / bulkhead line at y=0.52 (spans wider cross-wall)
      { p1: { x: 0.32, y: 0.52 }, p2: { x: 0.48, y: 0.52 }, lengthNorm: 0.16, layerIndex: 2 },
    ];

    const res = analyzeCorridorTransverseBoundaries({
      allSegments: segs,
      centerline: [
        { x: 0.4, y: 0.1 },
        { x: 0.4, y: 0.8 },
      ],
      wall1: [
        { x: 0.38, y: 0.1 },
        { x: 0.38, y: 0.8 },
      ],
      wall2: [
        { x: 0.42, y: 0.1 },
        { x: 0.42, y: 0.8 },
      ],
      seedNorm: { x: 0.4, y: 0.35 },
      widthIso: 0.04,
      aspectRatio: 1,
      layerIndex: 2,
    });

    assert.equal(res.stopClipped, true);
    assert.ok(res.startBoundary);
    assert.ok(res.endBoundary);
    assert.ok(Math.abs(res.trimmedCenterline[0].y - 0.22) < 1e-5);
    assert.ok(Math.abs(res.trimmedCenterline[1].y - 0.52) < 1e-5);
    assert.equal(res.endBoundary.kind, 'DAMPER_OR_SEAM');
  });

  it('recognizes horizontal stop line leading into a lateral Offset corridor (OFFSET_STEP)', () => {
    const segs: PdfVectorSegment[] = [
      // Upper vertical duct at x=0.30..0.34, y=0.10..0.40
      { p1: { x: 0.3, y: 0.1 }, p2: { x: 0.3, y: 0.4 }, lengthNorm: 0.3, layerIndex: 1 },
      { p1: { x: 0.34, y: 0.1 }, p2: { x: 0.34, y: 0.4 }, lengthNorm: 0.3, layerIndex: 1 },
      // Horizontal stop/transition line at y=0.40
      { p1: { x: 0.3, y: 0.4 }, p2: { x: 0.34, y: 0.4 }, lengthNorm: 0.04, layerIndex: 1 },
      // Lateral shifted continuation duct (x=0.38..0.42 -> shifted +0.08 sideways) at y=0.44..0.75
      { p1: { x: 0.38, y: 0.44 }, p2: { x: 0.38, y: 0.75 }, lengthNorm: 0.31, layerIndex: 1 },
      { p1: { x: 0.42, y: 0.44 }, p2: { x: 0.42, y: 0.75 }, lengthNorm: 0.31, layerIndex: 1 },
    ];

    const res = analyzeCorridorTransverseBoundaries({
      allSegments: segs,
      centerline: [
        { x: 0.32, y: 0.1 },
        { x: 0.32, y: 0.4 },
      ],
      wall1: [
        { x: 0.3, y: 0.1 },
        { x: 0.3, y: 0.4 },
      ],
      wall2: [
        { x: 0.34, y: 0.1 },
        { x: 0.34, y: 0.4 },
      ],
      seedNorm: { x: 0.32, y: 0.25 },
      widthIso: 0.04,
      aspectRatio: 1,
      layerIndex: 1,
    });

    assert.ok(res.endBoundary);
    assert.equal(res.endBoundary.kind, 'OFFSET_STEP');
    assert.ok(Math.abs((res.endBoundary.offsetShiftIso ?? 0) - 0.08) < 1e-4);
    assert.ok(res.endBoundary.offsetNextCenterline);
    assert.ok(Math.abs(res.endBoundary.offsetNextCenterline[0].x - 0.4) < 1e-4);
  });

  it('detects solid transverse end-cap barrier at trace tips so auto-trace stops cleanly', () => {
    const segs: PdfVectorSegment[] = [
      { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.5, y: 0.2 }, lengthNorm: 0.3, layerIndex: 3 },
      { p1: { x: 0.2, y: 0.24 }, p2: { x: 0.5, y: 0.24 }, lengthNorm: 0.3, layerIndex: 3 },
      // Vertical end-cap closing the horizontal duct at x=0.50
      { p1: { x: 0.5, y: 0.2 }, p2: { x: 0.5, y: 0.24 }, lengthNorm: 0.04, layerIndex: 3 },
      // Unrelated neighbor duct beyond gap at x=0.505
      { p1: { x: 0.505, y: 0.2 }, p2: { x: 0.8, y: 0.2 }, lengthNorm: 0.295, layerIndex: 3 },
      { p1: { x: 0.505, y: 0.24 }, p2: { x: 0.8, y: 0.24 }, lengthNorm: 0.295, layerIndex: 3 },
    ];

    const hit = hasSolidTransverseStopAtTip({
      allSegments: segs,
      tipA: { x: 0.5, y: 0.2 },
      tipB: { x: 0.5, y: 0.24 },
      dir: { x: 1, y: 0 },
      widthIso: 0.04,
      aspectRatio: 1,
      layerIndex: 3,
    });

    assert.ok(hit);
    assert.equal(hit.kind, 'END_CAP');
    assert.ok(Math.abs(hit.stopMidPoint.x - 0.5) < 1e-4);
    assert.ok(Math.abs(hit.stopMidPoint.y - 0.22) < 1e-4);
  });
});
