import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clientPointToNorm,
  computeZoomAroundViewportPoint,
  getDwgSceneCacheMaxVerts,
  normPointToScreen,
  releaseUnusedHdTileCanvases,
  resolveLivePageScreenSize,
  shouldApplyCssDarkInvertFilter,
  shouldReRenderCpuDwgBase,
} from './viewportHelpers';
import {
  createCursorHoverStore,
  EMPTY_CURSOR_HOVER_SNAPSHOT,
  shallowEqualSlice,
} from './cursorHoverStore';
import {
  clampScreenPoint,
  normToViewportScreen,
} from './interactiveOverlayRenderer';
import type { HdViewportTile } from '../../types/scalemeter';

test('live transform coordinate conversion tracks liveTransformRef without React zoom lag', () => {
  const liveTransform = { zoom: 2.5, panX: -120, panY: 40 };
  const rect = { left: 10, top: 20 };
  const pageW = 1000;
  const pageH = 800;

  // Suppose client pointer corresponds to normalized (0.5, 0.25):
  // page px = (500, 200), transformed = (500 * 2.5 - 120, 200 * 2.5 + 40) = (1130, 540)
  const screenPt = normPointToScreen({ x: 0.5, y: 0.25 }, liveTransform, pageW, pageH);
  assert.equal(screenPt.x, 1130);
  assert.equal(screenPt.y, 540);

  const normPt = clientPointToNorm(
    screenPt.x + rect.left,
    screenPt.y + rect.top,
    rect,
    liveTransform,
    pageW,
    pageH
  );
  assert.ok(Math.abs(normPt.x - 0.5) < 1e-6);
  assert.ok(Math.abs(normPt.y - 0.25) < 1e-6);

  const liveSize = resolveLivePageScreenSize(pageW, pageH, liveTransform);
  assert.deepEqual(liveSize, { width: 2500, height: 2000 });
});

test('CSS dark-mode invert filter never double-inverts DWG layers or WebGL canvas', () => {
  assert.equal(shouldApplyCssDarkInvertFilter(false, 'PDF', false), false);
  assert.equal(shouldApplyCssDarkInvertFilter(true, 'PDF', false), true);
  assert.equal(shouldApplyCssDarkInvertFilter(true, 'IMAGE', false), true);
  // CPU-DWG & HD DWG tiles render darkTheme natively so CSS invert MUST be off
  assert.equal(shouldApplyCssDarkInvertFilter(true, 'DWG', false), false);
  assert.equal(shouldApplyCssDarkInvertFilter(true, 'DWG', true), false);
});

test('CPU-DWG base fallback re-renders when dark theme or lineWeight changes', () => {
  assert.equal(
    shouldReRenderCpuDwgBase({
      cadDarkMode: false,
      cadLineWeight: 1.0,
      hiddenLayerCount: 0,
      hasDefaultHiddenLayer: false,
      shxRevision: 0,
    }),
    false
  );
  assert.equal(
    shouldReRenderCpuDwgBase({
      cadDarkMode: true,
      cadLineWeight: 1.0,
      hiddenLayerCount: 0,
      hasDefaultHiddenLayer: false,
      shxRevision: 0,
    }),
    true
  );
  assert.equal(
    shouldReRenderCpuDwgBase({
      cadDarkMode: false,
      cadLineWeight: 1.4,
      hiddenLayerCount: 0,
      hasDefaultHiddenLayer: false,
      shxRevision: 0,
    }),
    true
  );
});

test('evicted HD ROI tiles release offscreen canvas backing memory cleanly', () => {
  const tileA = {
    pageIndex: 0,
    baseX: 0,
    baseY: 0,
    baseW: 200,
    baseH: 200,
    normX: 0,
    normY: 0,
    normW: 0.2,
    normH: 0.2,
    pdfScale: 3.0,
    canvas: { width: 1024, height: 1024 } as unknown as HTMLCanvasElement,
  } satisfies HdViewportTile;
  const tileB = {
    ...tileA,
    baseX: 200,
    canvas: { width: 1024, height: 1024 } as unknown as HTMLCanvasElement,
  } satisfies HdViewportTile;

  releaseUnusedHdTileCanvases([tileA, tileB], [tileB]);
  assert.equal(tileA.canvas.width, 0);
  assert.equal(tileA.canvas.height, 0);
  assert.equal(tileB.canvas.width, 1024);
  assert.equal(tileB.canvas.height, 1024);
});

test('zoom around cursor keeps anchor point stationary on screen', () => {
  const next = computeZoomAroundViewportPoint({
    currentTransform: { zoom: 1.0, panX: 50, panY: 30 },
    anchorX: 250,
    anchorY: 130,
    factor: 2.0,
    minZoom: 0.1,
    maxZoom: 20,
  });
  assert.equal(next.zoom, 2.0);
  // Page point under anchor before zoom was ((250 - 50) / 1, (130 - 30) / 1) = (200, 100)
  // After zoom=2, panX + 200 * 2 should still equal 250
  assert.equal(next.panX + 200 * next.zoom, 250);
  assert.equal(next.panY + 100 * next.zoom, 130);
});

test('getDwgSceneCacheMaxVerts enforces 4M mobile and 6M desktop cache limits', () => {
  assert.equal(getDwgSceneCacheMaxVerts(true), 4_000_000);
  assert.equal(getDwgSceneCacheMaxVerts(false), 6_000_000);
});

test('createCursorHoverStore deduplicates identical updates and notifies overlay & hud subscribers', () => {
  const store = createCursorHoverStore();
  let overlayCalls = 0;
  let hudCalls = 0;
  const unsubOverlay = store.subscribeOverlay(() => {
    overlayCalls++;
  });
  const unsubHud = store.subscribeHud(() => {
    hudCalls++;
  });

  assert.equal(store.getSnapshot(), EMPTY_CURSOR_HOVER_SNAPSHOT);

  // Setting same field value produces zero notifications
  store.setSnapshot({ canSnapToStop: false });
  assert.equal(overlayCalls, 0);
  assert.equal(hudCalls, 0);

  // Updating fields notifies both overlay and hud once
  const nextScreen = { x: 120, y: 240 };
  const nextNorm = { x: 0.4, y: 0.6 };
  store.setSnapshot({ hoverScreen: nextScreen, hoverNorm: nextNorm, canSnapToStop: true });
  assert.equal(overlayCalls, 1);
  assert.equal(hudCalls, 1);
  assert.deepEqual(store.getSnapshot().hoverScreen, { x: 120, y: 240 });
  assert.equal(store.getSnapshot().canSnapToStop, true);

  // Setting exact same reference triggers no extra notification
  store.setSnapshot({ hoverScreen: nextScreen, hoverNorm: nextNorm });
  assert.equal(overlayCalls, 1);
  assert.equal(hudCalls, 1);

  // Clearing hover resets snapshot to EMPTY_CURSOR_HOVER_SNAPSHOT and subsequent clear is a no-op
  store.clearHover();
  assert.equal(overlayCalls, 2);
  assert.equal(hudCalls, 2);
  assert.equal(store.getSnapshot(), EMPTY_CURSOR_HOVER_SNAPSHOT);
  store.clearHover();
  assert.equal(overlayCalls, 2);
  assert.equal(hudCalls, 2);

  unsubOverlay();
  unsubHud();
  store.setSnapshot({ loupeScreenX: 50 });
  assert.equal(overlayCalls, 2);
  assert.equal(hudCalls, 2);
});

test('shallowEqualSlice compares primitives and plain slice objects accurately', () => {
  assert.equal(shallowEqualSlice({ a: 1, b: 'x' }, { a: 1, b: 'x' }), true);
  assert.equal(shallowEqualSlice({ a: 1, b: 'x' }, { a: 2, b: 'x' }), false);
  assert.equal(shallowEqualSlice({ a: 1 }, { a: 1, b: 2 } as unknown as { a: number }), false);
  assert.equal(shallowEqualSlice(null, { a: 1 }), false);
  assert.equal(shallowEqualSlice(NaN, NaN), true);
});

test('normToViewportScreen and clampScreenPoint project and clamp overlay callout coordinates', () => {
  const screen = normToViewportScreen(
    { x: 0.25, y: 0.5 },
    { zoom: 2, panX: 30, panY: -20 },
    1000,
    600
  );
  assert.deepEqual(screen, { x: 530, y: 580 });

  assert.deepEqual(clampScreenPoint(-10, 900, 40, 24, 800, 600), { x: 40, y: 576 });
  assert.deepEqual(clampScreenPoint(400, 300, 40, 24, 800, 600), { x: 400, y: 300 });
});
