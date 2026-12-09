import test from 'node:test';
import assert from 'node:assert/strict';
import {
  appendTouchReleaseSample,
  classifyAndroidCadTier,
  computeAndroidDwgExecutionPlan,
  computeAndroidTouchMetrics,
  computeAndroidViewportRenderBudget,
  computeDwgThumbnailSampleStride,
  stabilizeTouchReleasePoint,
  type TouchReleaseSample,
} from './androidCadEngine';

test('classifyAndroidCadTier distinguishes low-RAM Android, mid Android, high flagship Android, and Desktop', () => {
  assert.equal(
    classifyAndroidCadTier({
      viewportWidth: 360,
      viewportHeight: 780,
      devicePixelRatio: 2,
      deviceMemoryGb: 3,
      hardwareConcurrency: 4,
      isCoarsePointer: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 12; SM-A135F)',
    }),
    'ANDROID_LOW_RAM'
  );

  assert.equal(
    classifyAndroidCadTier({
      viewportWidth: 390,
      viewportHeight: 844,
      devicePixelRatio: 2.5,
      deviceMemoryGb: 6,
      hardwareConcurrency: 8,
      isCoarsePointer: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 13; Pixel 7)',
    }),
    'ANDROID_MID'
  );

  assert.equal(
    classifyAndroidCadTier({
      viewportWidth: 412,
      viewportHeight: 915,
      devicePixelRatio: 3,
      deviceMemoryGb: 12,
      hardwareConcurrency: 8,
      isCoarsePointer: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S928B)',
    }),
    'ANDROID_HIGH'
  );

  assert.equal(
    classifyAndroidCadTier({
      viewportWidth: 1440,
      viewportHeight: 900,
      devicePixelRatio: 2,
      deviceMemoryGb: 16,
      hardwareConcurrency: 12,
      isCoarsePointer: false,
      userAgent: 'Mozilla/5.0 (X11; Linux x86_64)',
    }),
    'DESKTOP'
  );
});

test('computeAndroidDwgExecutionPlan enforces safe progressive hydration & cache limits per Android tier', () => {
  const low = computeAndroidDwgExecutionPlan('ANDROID_LOW_RAM');
  const mid = computeAndroidDwgExecutionPlan('ANDROID_MID');
  const high = computeAndroidDwgExecutionPlan('ANDROID_HIGH');
  const desktop = computeAndroidDwgExecutionPlan('DESKTOP');

  assert.equal(low.isMobileProfile, true);
  assert.ok(low.hydrateDelayMs > mid.hydrateDelayMs);
  assert.ok(mid.hydrateDelayMs > desktop.hydrateDelayMs);
  assert.ok(low.maxSnapSegments < mid.maxSnapSegments);
  assert.ok(mid.maxSnapSegments < high.maxSnapSegments);
  assert.ok(high.maxSnapSegments < desktop.maxSnapSegments);
  assert.ok(low.maxSceneCacheVerts < mid.maxSceneCacheVerts);
  assert.ok(mid.maxSceneCacheVerts < high.maxSceneCacheVerts);
  assert.equal(low.eagerWasmPrewarm, true);
  assert.equal(low.spatialGridSize, 64);
  assert.equal(desktop.spatialGridSize, 96);
});

test('computeAndroidTouchMetrics provides ergonomic finger targets and fast press-hold loupe on Android', () => {
  const androidTouch = computeAndroidTouchMetrics({
    tier: 'ANDROID_MID',
    isTouchOrPen: true,
    zoom: 1,
    pointerType: 'touch',
  });
  const desktopMouse = computeAndroidTouchMetrics({
    tier: 'DESKTOP',
    isTouchOrPen: false,
    zoom: 1,
    pointerType: 'mouse',
  });

  assert.ok(androidTouch.vertexHitTolPx > desktopMouse.vertexHitTolPx);
  assert.ok(androidTouch.midpointHitTolPx > desktopMouse.midpointHitTolPx);
  assert.ok(androidTouch.measureSnapTolerancePx > desktopMouse.measureSnapTolerancePx);
  assert.ok(androidTouch.touchHoldAimDelayMs < desktopMouse.touchHoldAimDelayMs);
  assert.equal(androidTouch.fingerLiftMaxDriftPx, 15);
});

test('stabilizeTouchReleasePoint recovers snapped CAD corner when thumb rolls <= 12px on liftoff', () => {
  const samples: TouchReleaseSample[] = [];
  const lockedCorner = { x: 0.4, y: 0.5 };
  appendTouchReleaseSample(samples, {
    clientX: 200,
    clientY: 300,
    rawNorm: { x: 0.401, y: 0.501 },
    point: lockedCorner,
    snap: { point: lockedCorner, kind: 'INTERSECTION' },
    timestampMs: 1000,
  });
  appendTouchReleaseSample(samples, {
    clientX: 200.5,
    clientY: 300.5,
    rawNorm: { x: 0.4015, y: 0.5015 },
    point: lockedCorner,
    snap: { point: lockedCorner, kind: 'INTERSECTION' },
    timestampMs: 1040,
  });

  // User lifts thumb at t=1075ms and contact rolls +8px right & +5px down off the intersection
  const stabilized = stabilizeTouchReleasePoint({
    samples,
    releaseClientX: 208.5,
    releaseClientY: 305.5,
    releasePoint: { x: 0.41, y: 0.506 },
    releaseRawNorm: { x: 0.41, y: 0.506 },
    releaseSnap: null,
    nowMs: 1075,
    windowMs: 95,
    maxDriftPx: 15,
  });

  assert.equal(stabilized.stabilized, true);
  assert.deepEqual(stabilized.point, lockedCorner);
  assert.equal(stabilized.snap?.kind, 'INTERSECTION');
  assert.ok(stabilized.driftPx > 5 && stabilized.driftPx <= 15);
});

test('stabilizeTouchReleasePoint preserves deliberate fast swipe > maxDriftPx instead of reverting', () => {
  const samples: TouchReleaseSample[] = [
    {
      clientX: 200,
      clientY: 300,
      rawNorm: { x: 0.4, y: 0.5 },
      point: { x: 0.4, y: 0.5 },
      snap: { point: { x: 0.4, y: 0.5 }, kind: 'VERTEX' },
      timestampMs: 1000,
    },
  ];
  const releasePt = { x: 0.46, y: 0.54 };
  const result = stabilizeTouchReleasePoint({
    samples,
    releaseClientX: 242,
    releaseClientY: 332,
    releasePoint: releasePt,
    releaseRawNorm: releasePt,
    releaseSnap: null,
    nowMs: 1045,
    windowMs: 95,
    maxDriftPx: 15,
  });

  assert.equal(result.stabilized, false);
  assert.deepEqual(result.point, releasePt);
});

test('computeAndroidViewportRenderBudget & computeDwgThumbnailSampleStride throttle dense Android frames cleanly', () => {
  const interactingLow = computeAndroidViewportRenderBudget({
    tier: 'ANDROID_LOW_RAM',
    deviceDpr: 3,
    maxWebGlDpr: 1.75,
    interacting: true,
    visibleSegCount: 28_000,
    zoom: 1,
    lineWidth: 1.2,
    hasActiveDashes: false,
    isSoftwareRenderer: false,
  });
  const idleMid = computeAndroidViewportRenderBudget({
    tier: 'ANDROID_MID',
    deviceDpr: 3,
    maxWebGlDpr: 2,
    interacting: false,
    visibleSegCount: 28_000,
    zoom: 2,
    lineWidth: 1.2,
    hasActiveDashes: false,
    isSoftwareRenderer: false,
  });

  assert.equal(interactingLow.effectiveDpr, 1);
  assert.equal(interactingLow.useFastOverviewLines, true);
  assert.equal(interactingLow.maxTextLabels, 650);
  assert.equal(idleMid.effectiveDpr, 2);
  assert.equal(idleMid.useFastOverviewLines, false);

  assert.equal(computeDwgThumbnailSampleStride(5000, 12000), 1);
  assert.equal(computeDwgThumbnailSampleStride(60000, 12000), 5);
});
