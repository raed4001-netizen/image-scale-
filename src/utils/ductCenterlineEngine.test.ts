import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectRasterEdgeCenterline,
  detectVectorDuctCenterline,
  resolveSnapToGeometryCenterline,
} from './ductCenterlineEngine';
import { CadLayerInfo, PdfVectorSegment, ProjectLayerRolesMap } from '../types/scalemeter';

describe('ductCenterlineEngine', () => {
  it('computes exact horizontal centerline and width between parallel double-wall CAD ducts', () => {
    const segments: PdfVectorSegment[] = [
      {
        p1: { x: 0.1, y: 0.4 },
        p2: { x: 0.8, y: 0.4 },
        lengthNorm: 0.7,
        layerIndex: 3,
      },
      {
        p1: { x: 0.1, y: 0.44 },
        p2: { x: 0.8, y: 0.44 },
        lengthNorm: 0.7,
        layerIndex: 3,
      },
    ];

    const res = detectVectorDuctCenterline(segments, { x: 0.45, y: 0.417 }, { aspectRatio: 1.5 });
    assert.ok(res, 'should detect centerline');
    assert.equal(res.source, 'VECTOR_CENTERLINE');
    assert.ok(Math.abs(res.centerline[0].y - 0.42) < 1e-6);
    assert.ok(Math.abs(res.centerline[1].y - 0.42) < 1e-6);
    assert.ok(Math.abs(res.snappedPoint.x - 0.45) < 1e-4);
    assert.ok(Math.abs(res.snappedPoint.y - 0.42) < 1e-6);
    assert.ok(Math.abs(res.widthNormIso - 0.04) < 1e-5);
  });

  it('respects layer separation and mitered elbow ends when computing centerline', () => {
    const segments: PdfVectorSegment[] = [
      // Mitered diagonal-cut horizontal duct on layer 2
      { p1: { x: 0.2, y: 0.3 }, p2: { x: 0.6, y: 0.3 }, lengthNorm: 0.4, layerIndex: 2 },
      { p1: { x: 0.24, y: 0.34 }, p2: { x: 0.56, y: 0.34 }, lengthNorm: 0.32, layerIndex: 2 },
      // Unrelated closer line on different layer should not falsely pair
      { p1: { x: 0.2, y: 0.31 }, p2: { x: 0.6, y: 0.31 }, lengthNorm: 0.4, layerIndex: 9 },
    ];

    const res = detectVectorDuctCenterline(segments, { x: 0.4, y: 0.318 }, { aspectRatio: 1.0 });
    assert.ok(res);
    assert.equal(res.layerIndex, 2);
    assert.ok(Math.abs(res.centerline[0].x - 0.22) < 1e-5);
    assert.ok(Math.abs(res.centerline[1].x - 0.58) < 1e-5);
    assert.ok(Math.abs(res.centerline[0].y - 0.32) < 1e-5);
  });

  it('detects centerline using Sobel high-contrast edge detection on a light-background horizontal duct raster', () => {
    const W = 96;
    const H = 96;
    const pixels = new Uint8ClampedArray(W * H * 4);
    // White blueprint paper background
    for (let i = 0; i < W * H; i++) {
      pixels[i * 4] = 248;
      pixels[i * 4 + 1] = 250;
      pixels[i * 4 + 2] = 252;
      pixels[i * 4 + 3] = 255;
    }
    // Draw dark parallel duct walls at y=36..37 and y=56..57 (centerline = y=46.5)
    for (let x = 8; x <= 88; x++) {
      for (const wallY of [36, 37, 56, 57]) {
        const o = (wallY * W + x) * 4;
        pixels[o] = 15;
        pixels[o + 1] = 23;
        pixels[o + 2] = 42;
      }
    }

    const res = detectRasterEdgeCenterline(
      pixels,
      W,
      H,
      48,
      45,
      { x: 0.2, y: 0.2, w: 0.2, h: 0.2 },
      1.0
    );
    assert.ok(res, 'should detect high-contrast parallel edge centerline');
    assert.equal(res.source, 'EDGE_CONTRAST');
    const expectedCenterNormY = 0.2 + (46.5 / H) * 0.2;
    assert.ok(
      Math.abs(res.snappedPoint.y - expectedCenterNormY) < 0.008,
      `expected snapped y ~ ${expectedCenterNormY}, got ${res.snappedPoint.y}`
    );
    assert.ok(res.edgeContrastScore > 0.3);
    assert.ok(res.widthNormIso > 0.03 && res.widthNormIso < 0.06);
  });

  it('detects centerline on dark CAD blueprint pixels (bright lines on dark background) & diagonal ducts', () => {
    const W = 96;
    const H = 96;
    const pixels = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      pixels[i * 4] = 11;
      pixels[i * 4 + 1] = 15;
      pixels[i * 4 + 2] = 20;
      pixels[i * 4 + 3] = 255;
    }
    // Draw bright cyan vertical parallel walls at x=38 and x=58 (centerline = x=48)
    for (let y = 10; y <= 86; y++) {
      for (const wallX of [38, 39, 57, 58]) {
        const o = (y * W + wallX) * 4;
        pixels[o] = 0;
        pixels[o + 1] = 229;
        pixels[o + 2] = 255;
      }
    }

    const res = resolveSnapToGeometryCenterline([], { x: 0.5, y: 0.5 }, {
      aspectRatio: 1.0,
      rgbaPatch: {
        pixels,
        width: W,
        height: H,
        seedLocalX: 46,
        seedLocalY: 48,
        boundsNorm: { x: 0.4, y: 0.4, w: 0.2, h: 0.2 },
      },
    });
    assert.ok(res, 'should resolve centerline via raster contrast fallback');
    assert.equal(res.source, 'EDGE_CONTRAST');
    const expectedCenterX = 0.4 + (48 / W) * 0.2;
    assert.ok(
      Math.abs(res.snappedPoint.x - expectedCenterX) < 0.008,
      `expected snapped x ~ ${expectedCenterX}, got ${res.snappedPoint.x}`
    );
  });

  it('clamps unequal opposite-directed duct walls to overlapping corridor without twisting polygon', () => {
    const segments: PdfVectorSegment[] = [
      // Long trunk wall left-to-right
      { p1: { x: 0.1, y: 0.5 }, p2: { x: 0.9, y: 0.5 }, lengthNorm: 0.8, layerIndex: 4 },
      // Shorter branch-facing opposing wall right-to-left
      { p1: { x: 0.65, y: 0.52 }, p2: { x: 0.35, y: 0.52 }, lengthNorm: 0.3, layerIndex: 4 },
    ];
    // Hovering outside overlap (x=0.15) should not match
    const miss = detectVectorDuctCenterline(segments, { x: 0.15, y: 0.51 }, { aspectRatio: 1.0 });
    assert.equal(miss, null);

    // Hovering inside overlap (x=0.5) should match tightly around [0.332..0.668]
    const hit = detectVectorDuctCenterline(segments, { x: 0.5, y: 0.51 }, { aspectRatio: 1.0 });
    assert.ok(hit, 'should detect centerline inside shared corridor');
    assert.ok(hit.centerline[0].x >= 0.33 && hit.centerline[0].x <= 0.36);
    assert.ok(hit.centerline[1].x >= 0.64 && hit.centerline[1].x <= 0.67);
    assert.ok(hit.wall1 && hit.wall2);
    // Both wall1 and wall2 must increase monotonically in x (same orientation, no bowtie polygon)
    assert.ok(hit.wall1[1].x > hit.wall1[0].x);
    assert.ok(hit.wall2[1].x > hit.wall2[0].x);
  });

  it('stops vertical duct centerline cleanly at horizontal crossing line & detects lateral offset', () => {
    const segments: PdfVectorSegment[] = [
      { p1: { x: 0.3, y: 0.1 }, p2: { x: 0.3, y: 0.8 }, lengthNorm: 0.7, layerIndex: 2 },
      { p1: { x: 0.34, y: 0.1 }, p2: { x: 0.34, y: 0.8 }, lengthNorm: 0.7, layerIndex: 2 },
      // Horizontal crossing line at y=0.45
      { p1: { x: 0.28, y: 0.45 }, p2: { x: 0.36, y: 0.45 }, lengthNorm: 0.08, layerIndex: 2 },
    ];

    const res = detectVectorDuctCenterline(segments, { x: 0.322, y: 0.28 }, { aspectRatio: 1.0 });
    assert.ok(res);
    assert.equal(res.stopClipped, true);
    assert.ok(res.endBoundary);
    assert.ok(Math.abs(res.centerline[1].y - 0.45) < 1e-4);
    assert.ok(Math.abs(res.endBoundary.stopPoint.y - 0.45) < 1e-4);
  });

  it('filters centerline snapping to Duct-only layers when ductLayersOnly is true', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 4 },
      { index: 2, name: 'A-WALL', color: '#FFFFFF', defaultVisible: true, entityCount: 4 },
      { index: 3, name: 'M-FLEX', color: '#A78BFA', defaultVisible: true, entityCount: 4 },
    ];
    const layerRoles: ProjectLayerRolesMap = {
      'M-Supply': 'DUCT',
      'A-WALL': 'IGNORE',
      'M-FLEX': 'FLEX',
    };
    const segments: PdfVectorSegment[] = [
      // Rigid duct double wall on layer 1 at y=0.20..0.24
      { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.6, y: 0.2 }, lengthNorm: 0.5, layerIndex: 1 },
      { p1: { x: 0.1, y: 0.24 }, p2: { x: 0.6, y: 0.24 }, lengthNorm: 0.5, layerIndex: 1 },
      // Architectural double wall on layer 2 at y=0.50..0.54
      { p1: { x: 0.1, y: 0.5 }, p2: { x: 0.6, y: 0.5 }, lengthNorm: 0.5, layerIndex: 2 },
      { p1: { x: 0.1, y: 0.54 }, p2: { x: 0.6, y: 0.54 }, lengthNorm: 0.5, layerIndex: 2 },
      // Flex pair on layer 3 at y=0.75..0.79
      { p1: { x: 0.1, y: 0.75 }, p2: { x: 0.6, y: 0.75 }, lengthNorm: 0.5, layerIndex: 3 },
      { p1: { x: 0.1, y: 0.79 }, p2: { x: 0.6, y: 0.79 }, lengthNorm: 0.5, layerIndex: 3 },
    ];

    // Duct tool mode skips A-WALL and M-FLEX, keeps M-Supply
    assert.equal(
      detectVectorDuctCenterline(segments, { x: 0.35, y: 0.52 }, {
        aspectRatio: 1,
        layers,
        layerRoles,
        ductLayersOnly: true,
      }),
      null
    );
    assert.equal(
      detectVectorDuctCenterline(segments, { x: 0.35, y: 0.77 }, {
        aspectRatio: 1,
        layers,
        layerRoles,
        ductLayersOnly: true,
      }),
      null
    );
    const ductHit = detectVectorDuctCenterline(segments, { x: 0.35, y: 0.22 }, {
      aspectRatio: 1,
      layers,
      layerRoles,
      ductLayersOnly: true,
    });
    assert.ok(ductHit);
    assert.equal(ductHit.layerIndex, 1);

    // Distance/general mode (ductLayersOnly false) still snaps to parallel walls on A-WALL
    const wallHit = detectVectorDuctCenterline(segments, { x: 0.35, y: 0.52 }, {
      aspectRatio: 1,
      layers,
      layerRoles,
      ductLayersOnly: false,
    });
    assert.ok(wallHit);
    assert.equal(wallHit.layerIndex, 2);
  });
});

