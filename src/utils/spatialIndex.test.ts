import test from 'node:test';
import assert from 'node:assert/strict';
import { SpatialGridIndex, computeViewportRoiPlan } from './spatialIndex';
import { LruPageCache } from './pdfCache';
import { PdfVectorSegment, NormalizedPoint } from '../types/scalemeter';

test('SpatialGridIndex indexes short and long diagonal segments and retrieves localized matches', () => {
  const shortSeg: PdfVectorSegment = {
    p1: { x: 0.12, y: 0.14 },
    p2: { x: 0.15, y: 0.14 },
    lengthNorm: 0.03,
  };
  const longDiagSeg: PdfVectorSegment = {
    p1: { x: 0.1, y: 0.8 },
    p2: { x: 0.9, y: 0.2 },
    lengthNorm: 1.0,
  };
  const farSeg: PdfVectorSegment = {
    p1: { x: 0.91, y: 0.91 },
    p2: { x: 0.95, y: 0.95 },
    lengthNorm: 0.056,
  };
  const intersections: NormalizedPoint[] = [
    { x: 0.5, y: 0.5 },
    { x: 0.92, y: 0.92 },
  ];

  const grid = new SpatialGridIndex([shortSeg, longDiagSeg, farSeg], intersections, {
    gridSize: 32,
  });

  const nearShort = grid.querySegmentsNear({ x: 0.135, y: 0.14 }, 0.03, 0.03);
  assert.ok(nearShort.includes(shortSeg), 'should find short segment inside radius');
  assert.ok(!nearShort.includes(farSeg), 'should exclude distant segment');

  // Midpoint of long diagonal (0.5, 0.5) should be indexed via supercover stepping
  const nearMidDiag = grid.querySegmentsNear({ x: 0.5, y: 0.5 }, 0.03, 0.03);
  assert.ok(nearMidDiag.includes(longDiagSeg), 'should find long diagonal along interior cells');

  const nearIntersections = grid.queryIntersectionsNear({ x: 0.51, y: 0.49 }, 0.04, 0.04);
  assert.equal(nearIntersections.length, 1);
  assert.deepEqual(nearIntersections[0], { x: 0.5, y: 0.5 });
});

test('computeViewportRoiPlan triggers only when zoomed past base resolution and clamps canvas size', () => {
  // Below minZoomTrigger (1.0x on dpr 1) -> returns null
  const atFit = computeViewportRoiPlan({
    viewportWidth: 1200,
    viewportHeight: 800,
    panX: 100,
    panY: 50,
    zoom: 1.0,
    dpr: 1,
    baseWidth: 1600,
    baseHeight: 1100,
    basePdfScale: 2.0,
  });
  assert.equal(atFit, null);

  // Zoomed deeply (zoom = 6.0) on large blueprint -> returns clipped ROI capped at maxCanvasDim
  const deepZoom = computeViewportRoiPlan({
    viewportWidth: 1200,
    viewportHeight: 800,
    panX: -2000,
    panY: -1500,
    zoom: 6.0,
    dpr: 2,
    baseWidth: 2400,
    baseHeight: 1800,
    basePdfScale: 1.8,
    maxCanvasDim: 2200,
  });
  assert.ok(deepZoom !== null, 'should produce ROI plan at deep zoom');
  assert.ok(deepZoom.canvasWidth <= 2200, 'canvasWidth must stay within maxCanvasDim');
  assert.ok(deepZoom.canvasHeight <= 2200, 'canvasHeight must stay within maxCanvasDim');
  assert.ok(deepZoom.targetPdfScale > 1.8, 'targetPdfScale must exceed basePdfScale');
  assert.ok(deepZoom.baseX >= 0 && deepZoom.baseY >= 0);
  assert.ok(deepZoom.baseX + deepZoom.baseW <= 2400);
  assert.ok(deepZoom.baseY + deepZoom.baseH <= 1800);
});

test('LruPageCache refreshes recency on get and invokes onEvict for oldest unused entry', () => {
  const evicted: Array<{ idx: number; val: string }> = [];
  const cache = new LruPageCache<string>(3, (idx, val) => {
    evicted.push({ idx, val });
  });

  cache.set(0, 'ground');
  cache.set(1, 'first');
  cache.set(2, 'second');

  // Touch page 0 so page 1 becomes least recently used
  assert.equal(cache.get(0), 'ground');

  cache.set(3, 'third');
  assert.equal(cache.size, 3);
  assert.equal(cache.has(1), false, 'page 1 should have been evicted');
  assert.equal(cache.has(0), true, 'recently accessed page 0 should remain');
  assert.deepEqual(evicted, [{ idx: 1, val: 'first' }]);

  cache.clear();
  assert.equal(cache.size, 0);
  assert.equal(evicted.length, 4);
});
