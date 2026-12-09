import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SpatialGridIndex,
  computeViewportRoiPlan,
  getAdaptiveCanvasProfile,
  computeInteractiveWebGlDpr,
  shouldUseFastOverviewLines,
} from './spatialIndex';
import { LruPageCache } from './pdfCache';
import {
  buildSpatialLineBuckets,
  queryVisibleLineRanges,
  transformCadHexForTheme,
} from './webglCadRenderer';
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

test('LruPageCache refreshes recency on get, resizes dynamically, and invokes onEvict', () => {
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

  cache.setMaxEntries(2);
  assert.equal(cache.size, 2);
  assert.equal(cache.has(2), false, 'oldest remaining entry evicted after downsize');

  cache.clear();
  assert.equal(cache.size, 0);
  assert.equal(evicted.length, 4);
});

test('getAdaptiveCanvasProfile scales memory budgets for Android phones and desktop', () => {
  const desktop = getAdaptiveCanvasProfile({
    viewportWidth: 1440,
    devicePixelRatio: 2,
    deviceMemoryGb: 16,
    isCoarsePointer: false,
  });
  assert.equal(desktop.isMobileProfile, false);
  assert.equal(desktop.pageCacheSize, 8);
  assert.equal(desktop.roiMaxDim, 3072);
  assert.equal(desktop.minLineWidthBoost, 1.0);

  const androidLowRam = getAdaptiveCanvasProfile({
    viewportWidth: 390,
    devicePixelRatio: 3,
    deviceMemoryGb: 4,
    isCoarsePointer: true,
  });
  assert.equal(androidLowRam.isMobileProfile, true);
  assert.equal(androidLowRam.pageCacheSize, 2);
  assert.equal(androidLowRam.maxWebGlDpr, 2.0, 'should cap 3x DPR on Android to 2.0');
  assert.ok(androidLowRam.baseMaxDim <= 1480);
  assert.ok(androidLowRam.roiMaxDim >= 2048, 'Android ROI budget must support crisp Hi-DPI tiles');
  assert.ok(androidLowRam.minLineWidthBoost > 1.1);

  const androidRoiAt3x = computeViewportRoiPlan({
    viewportWidth: 390,
    viewportHeight: 844,
    panX: -400,
    panY: -300,
    zoom: 1.5,
    dpr: 2.5,
    baseWidth: 1440,
    baseHeight: 1018,
    basePdfScale: 1.5,
    maxCanvasDim: androidLowRam.roiMaxDim,
    marginRatio: 0.28,
    minZoomTrigger: 1.04,
  });
  assert.ok(androidRoiAt3x !== null, 'Android Hi-DPI ROI plan should activate cleanly');
  assert.ok(
    androidRoiAt3x.canvasWidth > androidRoiAt3x.baseW * 2,
    'Android Hi-DPI ROI should render >2x base pixels per CSS px'
  );
});

test('transformCadHexForTheme preserves chromatic CAD layers and converts dark ink to crisp light ink', () => {
  assert.equal(transformCadHexForTheme('#111827', false), '#111827');
  assert.equal(transformCadHexForTheme('#111827', true), '#F1F5F9');

  const darkBlueWall = transformCadHexForTheme('#003399', true);
  assert.notEqual(darkBlueWall, '#F1F5F9');
  const r = Number.parseInt(darkBlueWall.slice(1, 3), 16);
  const b = Number.parseInt(darkBlueWall.slice(5, 7), 16);
  assert.ok(b > r + 40, `expected blue hue dominance in ${darkBlueWall}`);
});

test('buildSpatialLineBuckets and queryVisibleLineRanges cull offscreen quadrants while keeping boundary & wide lines', () => {
  // Segments:
  // 0: top-left local (0.04,0.04 -> 0.05,0.05)
  // 1: boundary-crossing near cell (0->1) (0.06,0.06 -> 0.11,0.08)
  // 2: bottom-right far (0.91,0.91 -> 0.94,0.94)
  // 3: wide diagonal spanning whole sheet (0.05,0.05 -> 0.95,0.95)
  const coords = new Float32Array([
    0.04, 0.04, 0.05, 0.05,
    0.06, 0.06, 0.11, 0.08,
    0.91, 0.91, 0.94, 0.94,
    0.05, 0.05, 0.95, 0.95,
  ]);
  const colors = new Uint8Array(4 * 8).fill(255);
  const buckets = buildSpatialLineBuckets(coords, colors, 4);

  let totalInBuckets = 0;
  for (let i = 0; i < buckets.bucketCounts.length; i++) {
    totalInBuckets += buckets.bucketCounts[i];
  }
  assert.equal(totalInBuckets, 4, 'all segments must be preserved across buckets');

  // Query zoomed into [0.09..0.18, 0.02..0.15]: must include boundary segment #1 and wide segment #3,
  // and must exclude bottom-right far segment #2.
  const q = queryVisibleLineRanges(buckets, 0.09, 0.02, 0.18, 0.15);
  const collectedStarts: number[] = [];
  for (const slice of q.slices) {
    for (let s = slice.startSeg; s < slice.startSeg + slice.count; s++) {
      collectedStarts.push(buckets.packedCoords[s * 4]);
    }
  }
  assert.ok(collectedStarts.some((x) => Math.abs(x - 0.06) < 1e-5), 'should include boundary-crossing segment');
  assert.ok(collectedStarts.some((x) => Math.abs(x - 0.05) < 1e-5), 'should include wide diagonal segment');
  assert.ok(!collectedStarts.some((x) => Math.abs(x - 0.91) < 1e-5), 'should cull bottom-right far segment');
});

test('computeInteractiveWebGlDpr lowers backing resolution during mobile gestures and restores Hi-DPI at rest', () => {
  assert.equal(
    computeInteractiveWebGlDpr({
      deviceDpr: 3,
      maxDpr: 2.0,
      isMobileProfile: true,
      interacting: false,
      visibleSegCount: 40_000,
    }),
    2.0
  );
  assert.equal(
    computeInteractiveWebGlDpr({
      deviceDpr: 3,
      maxDpr: 2.0,
      isMobileProfile: true,
      interacting: true,
      visibleSegCount: 40_000,
    }),
    1.0
  );
  assert.equal(
    computeInteractiveWebGlDpr({
      deviceDpr: 2,
      maxDpr: 2.0,
      isMobileProfile: true,
      interacting: true,
      visibleSegCount: 10_000,
    }),
    1.25
  );
  assert.equal(
    computeInteractiveWebGlDpr({
      deviceDpr: 2,
      maxDpr: 2.0,
      isMobileProfile: false,
      interacting: true,
      visibleSegCount: 10_000,
    }),
    2.0
  );
});

test('shouldUseFastOverviewLines engages gl.LINES during dense mobile touch interaction and restores AA at rest', () => {
  assert.equal(
    shouldUseFastOverviewLines({
      segmentCount: 50_000,
      visibleSegCount: 25_000,
      zoom: 1.5,
      lineWidth: 1.2,
      isSoftwareRenderer: false,
      hasActiveDashes: false,
      interacting: true,
      isMobileProfile: true,
    }),
    true
  );
  assert.equal(
    shouldUseFastOverviewLines({
      segmentCount: 50_000,
      visibleSegCount: 25_000,
      zoom: 1.5,
      lineWidth: 1.2,
      isSoftwareRenderer: false,
      hasActiveDashes: false,
      interacting: false,
      isMobileProfile: true,
    }),
    false
  );
});


