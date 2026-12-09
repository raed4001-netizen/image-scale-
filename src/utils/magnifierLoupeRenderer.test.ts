import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOBILE_LOUPE_SIZE,
  assessLoupeRasterSharpness,
  computeClippedDrawImageRects,
  computeLoupePatchPlan,
  computeLoupeRenderMetrics,
  doesLoupePatchCover,
  renderCadVectorsToLoupeCtx,
  LoupeVectorCanvas2DLike,
} from './magnifierLoupeRenderer';
import { SpatialGridIndex } from './spatialIndex';
import { HdViewportTile, PdfVectorSegment } from '../types/scalemeter';

test('computeLoupeRenderMetrics preserves native Android 3x DPR and shrinks crop radius proportionally as viewport zoom increases', () => {
  const m1 = computeLoupeRenderMetrics({
    loupeSizeCss: MOBILE_LOUPE_SIZE,
    rawDpr: 3,
    zoom: 1,
    sourceWidth: 1440,
    sourceHeight: 1018,
    normPoint: { x: 0.5, y: 0.5 },
  });

  assert.equal(m1.dpr, 3);
  assert.equal(m1.backingSizePx, Math.round(MOBILE_LOUPE_SIZE * 3));

  const m4 = computeLoupeRenderMetrics({
    loupeSizeCss: MOBILE_LOUPE_SIZE,
    rawDpr: 3,
    zoom: 4,
    sourceWidth: 1440,
    sourceHeight: 1018,
    normPoint: { x: 0.5, y: 0.5 },
  });

  assert.equal(m4.backingSizePx, m1.backingSizePx);
  assert.ok(
    Math.abs(m4.cropRadiusBasePx - m1.cropRadiusBasePx / 4) < 0.05,
    `Expected 4x viewport zoom to narrow crop radius 4x (got ${m4.cropRadiusBasePx} vs ${m1.cropRadiusBasePx})`
  );
  assert.ok(m4.normW < m1.normW / 3.9);
});

test('computeClippedDrawImageRects clamps out-of-bounds page corners cleanly so drawImage stays in source bounds', () => {
  const rect = computeClippedDrawImageRects({
    sourceWidth: 1440,
    sourceHeight: 1018,
    srcNormX: 0,
    srcNormY: 0,
    srcNormW: 1,
    srcNormH: 1,
    reqNormX: -0.02,
    reqNormY: -0.02,
    reqNormW: 0.08,
    reqNormH: 0.08,
    dstSizePx: 372,
  });

  assert.ok(rect !== null);
  assert.equal(rect.sx, 0);
  assert.equal(rect.sy, 0);
  assert.ok(rect.sw <= 1440 && rect.sw > 0);
  assert.ok(rect.sh <= 1018 && rect.sh > 0);
  // First 25% (-0.02..0 out of 0.08) is off-page background, so drawing starts at 25% of dstSizePx
  assert.ok(Math.abs(rect.dx - 372 * 0.25) < 0.05);
  assert.ok(Math.abs(rect.dw - 372 * 0.75) < 0.05);
});

test('assessLoupeRasterSharpness flags blurry Android base-canvas upscaling and accepts Hi-DPI ROI tiles near edges', () => {
  const metrics = computeLoupeRenderMetrics({
    loupeSizeCss: MOBILE_LOUPE_SIZE,
    rawDpr: 3,
    zoom: 2.5,
    sourceWidth: 1440,
    sourceHeight: 1018,
    normPoint: { x: 0.01, y: 0.5 },
  });

  const baseOnly = assessLoupeRasterSharpness({
    sourceWidth: 1440,
    sourceHeight: 1018,
    hdTile: null,
    normX: metrics.normX,
    normY: metrics.normY,
    normW: metrics.normW,
    normH: metrics.normH,
    loupeBackingSize: metrics.backingSizePx,
  });
  assert.equal(baseOnly.sourceKind, 'BASE_CANVAS');
  assert.equal(baseOnly.isSharp, false, 'Zoomed 2.5x crop from 1440px canvas onto 372px loupe must be flagged blurry');

  const mediumHdTile: HdViewportTile = {
    pageIndex: 0,
    baseX: 0,
    baseY: 200,
    baseW: 200,
    baseH: 600,
    normX: 0,
    normY: 0.196,
    normW: 200 / 1440,
    normH: 600 / 1018,
    canvas: { width: 2048, height: 2048 } as HTMLCanvasElement,
    pdfScale: 10,
  };

  const withMediumHdTile = assessLoupeRasterSharpness({
    sourceWidth: 1440,
    sourceHeight: 1018,
    hdTile: mediumHdTile,
    normX: metrics.normX,
    normY: metrics.normY,
    normW: metrics.normW,
    normH: metrics.normH,
    loupeBackingSize: metrics.backingSizePx,
  });
  assert.equal(withMediumHdTile.sourceKind, 'HD_TILE');
  assert.equal(
    withMediumHdTile.isSharp,
    false,
    '10x HD tile still needs 3.5x loupe patch/vectors on a 3x DPR phone'
  );

  const deepHdTile: HdViewportTile = {
    pageIndex: 0,
    baseX: 0,
    baseY: 480,
    baseW: 60,
    baseH: 60,
    normX: 0,
    normY: 480 / 1018,
    normW: 60 / 1440,
    normH: 60 / 1018,
    canvas: { width: 2048, height: 2048 } as HTMLCanvasElement,
    pdfScale: 34,
  };

  const withDeepHdTile = assessLoupeRasterSharpness({
    sourceWidth: 1440,
    sourceHeight: 1018,
    hdTile: deepHdTile,
    normX: metrics.normX,
    normY: metrics.normY,
    normW: metrics.normW,
    normH: metrics.normH,
    loupeBackingSize: metrics.backingSizePx,
  });
  assert.equal(withDeepHdTile.sourceKind, 'HD_TILE');
  assert.equal(withDeepHdTile.isSharp, true, 'High-density HD tile covering edge should register sharp');
});

test('computeLoupePatchPlan and doesLoupePatchCover support smooth finger drag inside overscan margin at 3x DPR', () => {
  const metrics = computeLoupeRenderMetrics({
    loupeSizeCss: MOBILE_LOUPE_SIZE,
    rawDpr: 3,
    zoom: 3.0,
    sourceWidth: 1440,
    sourceHeight: 1018,
    normPoint: { x: 0.5, y: 0.5 },
  });

  const plan = computeLoupePatchPlan({
    normPoint: { x: 0.5, y: 0.5 },
    normRadX: metrics.normRadX,
    normRadY: metrics.normRadY,
    sourceWidth: 1440,
    sourceHeight: 1018,
    basePdfScale: 1.5,
    loupeBackingSize: metrics.backingSizePx,
  });

  assert.ok(plan !== null);
  assert.ok(plan.canvasWidth >= metrics.backingSizePx);

  const patch = {
    pageIndex: 0,
    sourceType: 'PDF' as const,
    styleKey: 'false:1:',
    normX: plan.normX,
    normY: plan.normY,
    normW: plan.normW,
    normH: plan.normH,
    canvasWidth: plan.canvasWidth,
    canvasHeight: plan.canvasHeight,
    pdfScale: plan.targetPdfScale,
  };

  // Same point and slightly shifted point inside overscan must stay covered
  assert.equal(
    doesLoupePatchCover(patch, {
      pageIndex: 0,
      sourceType: 'PDF',
      styleKey: 'false:1:',
      normX: metrics.normX + metrics.normRadX * 0.25,
      normY: metrics.normY,
      normW: metrics.normW,
      normH: metrics.normH,
      loupeBackingSize: metrics.backingSizePx,
    }),
    true
  );

  // Dark mode toggle changes styleKey and invalidates patch
  assert.equal(
    doesLoupePatchCover(patch, {
      pageIndex: 0,
      sourceType: 'PDF',
      styleKey: 'true:1:',
      normX: metrics.normX,
      normY: metrics.normY,
      normW: metrics.normW,
      normH: metrics.normH,
      loupeBackingSize: metrics.backingSizePx,
    }),
    false
  );
});

test('renderCadVectorsToLoupeCtx renders local spatial segments and arcs while skipping hidden layers', () => {
  const segVisible: PdfVectorSegment = {
    p1: { x: 0.49, y: 0.5 },
    p2: { x: 0.51, y: 0.5 },
    lengthNorm: 0.02,
    layerIndex: 1,
  };
  const segHidden: PdfVectorSegment = {
    p1: { x: 0.5, y: 0.49 },
    p2: { x: 0.5, y: 0.51 },
    lengthNorm: 0.02,
    layerIndex: 2,
  };
  const segFar: PdfVectorSegment = {
    p1: { x: 0.9, y: 0.9 },
    p2: { x: 0.95, y: 0.95 },
    lengthNorm: 0.07,
    layerIndex: 1,
  };

  const spatialIndex = new SpatialGridIndex([segVisible, segHidden, segFar], []);
  const moveTos: Array<[number, number]> = [];
  const lineTos: Array<[number, number]> = [];
  const ellipses: number[] = [];

  const mockCtx: LoupeVectorCanvas2DLike = {
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    globalAlpha: 1,
    save() {},
    restore() {},
    beginPath() {},
    moveTo(x, y) {
      moveTos.push([x, y]);
    },
    lineTo(x, y) {
      lineTos.push([x, y]);
    },
    ellipse(x, y, rx, ry) {
      ellipses.push(x, y, rx, ry);
    },
    stroke() {},
  };

  const drawn = renderCadVectorsToLoupeCtx({
    ctx: mockCtx,
    sizePx: 300,
    normX: 0.48,
    normY: 0.48,
    normW: 0.04,
    normH: 0.04,
    dpr: 3,
    cadDarkMode: true,
    spatialIndex,
    curvePrimitives: [
      {
        kind: 'ARC',
        cx: 0.5,
        cy: 0.5,
        rx: 0.01,
        ry: 0.01,
        startAngle: 0,
        endAngle: Math.PI / 2,
        layerIndex: 1,
      },
    ],
    hiddenLayerIndices: new Set([2]),
  });

  assert.equal(drawn, 2, 'Should draw 1 visible segment + 1 visible arc, excluding hidden layer & far segment');
  assert.equal(lineTos.length, 1);
  assert.ok(Math.abs(lineTos[0][0] - 225) < 0.01);
  assert.ok(Math.abs(lineTos[0][1] - 150) < 0.01);
  assert.equal(ellipses.length, 4);
  assert.equal(mockCtx.strokeStyle, '#F1F5F9');
});
