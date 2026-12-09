import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBoxOcrCropPlan,
  computeDwgTextNormalizedBounds,
  computePdfTextNormalizedBounds,
  doesTextAnnotationIntersectBox,
} from './calloutBoxCropEngine';
import { CadTextAnnotation } from '../types/scalemeter';
import type { CadWorldBounds } from './cadGeometry';

const WORLD_BOUNDS: CadWorldBounds = {
  minX: 0,
  minY: 0,
  maxX: 1000,
  maxY: 1000,
  width: 1000,
  height: 1000,
};

describe('calloutBoxCropEngine', () => {
  it('computes accurate DWG text bounds for left, right, and 90-degree rotated annotations', () => {
    const rightBounds = computeDwgTextNormalizedBounds(
      {
        x: 500,
        y: 500,
        text: '500x300',
        height: 20,
        rotation: 0,
        align: 'right',
        baseline: 'alphabetic',
      },
      WORLD_BOUNDS
    );
    assert.ok(rightBounds);
    // Right-aligned text ends at x=0.500 and extends leftward
    assert.ok(rightBounds.maxX <= 0.501, `expected maxX <= 0.501, got ${rightBounds.maxX}`);
    assert.ok(rightBounds.minX < 0.46, `expected minX < 0.46, got ${rightBounds.minX}`);

    // Rotated 90 deg CCW vertical text reads upward from y=500 -> ny decreases upward
    const rotBounds = computeDwgTextNormalizedBounds(
      {
        x: 300,
        y: 500,
        text: 'AHU-01 SUPPLY',
        height: 18,
        rotation: Math.PI / 2,
        align: 'left',
        baseline: 'alphabetic',
      },
      WORLD_BOUNDS
    );
    assert.ok(rotBounds);
    assert.ok(rotBounds.minY < 0.42, `expected rotated label to extend upward, minY=${rotBounds.minY}`);
    assert.ok(rotBounds.maxX - rotBounds.minX < 0.03, 'vertical text should stay narrow in X');
  });

  it('computes accurate PDF text bounds from PDF.js transform and width/height', () => {
    const bounds = computePdfTextNormalizedBounds({
      transform: [12, 0, 0, 12, 200, 400],
      itemWidthPdf: 72,
      itemHeightPdf: 12,
      convertToViewportPoint: (px, py) => [px, 1000 - py],
      pageWidthPx: 1000,
      pageHeightPx: 1000,
    });
    assert.ok(bounds);
    assert.ok(Math.abs(bounds.minX - 0.2) < 1e-4);
    assert.ok(Math.abs(bounds.maxX - 0.272) < 1e-4);
    assert.ok(bounds.minY < 0.6 && bounds.maxY > 0.598);
  });

  it('strictly includes target text inside marquee box and rejects close adjacent neighbors', () => {
    const targetBounds = computeDwgTextNormalizedBounds(
      {
        x: 300,
        y: 500,
        text: '500x300',
        height: 14,
        rotation: 0,
        align: 'left',
        baseline: 'alphabetic',
      },
      WORLD_BOUNDS
    )!;
    const rightNeighborBounds = computeDwgTextNormalizedBounds(
      {
        x: 375,
        y: 500,
        text: '800x400 EXHAUST',
        height: 14,
        rotation: 0,
        align: 'left',
        baseline: 'alphabetic',
      },
      WORLD_BOUNDS
    )!;
    const aboveNeighborBounds = computeDwgTextNormalizedBounds(
      {
        x: 300,
        y: 525,
        text: 'EXISTING 900x500',
        height: 14,
        rotation: 0,
        align: 'left',
        baseline: 'alphabetic',
      },
      WORLD_BOUNDS
    )!;

    const anns: CadTextAnnotation[] = [
      { text: '500x300', x: 0.3, y: 0.5, bounds: targetBounds, align: 'left' },
      { text: '800x400 EXHAUST', x: 0.375, y: 0.5, bounds: rightNeighborBounds, align: 'left' },
      { text: 'EXISTING 900x500', x: 0.3, y: 0.475, bounds: aboveNeighborBounds, align: 'left' },
    ];

    const box = { x: 0.295, y: 0.483, w: 0.072, h: 0.022 };
    const matched = anns.filter((a) => doesTextAnnotationIntersectBox(a, box, 1)).map((a) => a.text);
    assert.deepEqual(matched, ['500x300']);
  });

  it('prevents right-side or stacked neighbors from leaking in even without bounds', () => {
    const anns: CadTextAnnotation[] = [
      { text: 'DESIGN LAB', x: 0.41, y: 0.5 },
      // Close neighbor 0.0032 above the box and another to the right
      { text: 'ROOM 204', x: 0.41, y: 0.486 },
      { text: 'CORRIDOR LONG LABEL', x: 0.505, y: 0.5 },
    ];
    const box = { x: 0.405, y: 0.49, w: 0.085, h: 0.018 };
    const matched = anns.filter((a) => doesTextAnnotationIntersectBox(a, box, 1)).map((a) => a.text);
    assert.deepEqual(matched, ['DESIGN LAB']);
  });

  it('preserves exact aspect ratio for wide single-line marquee boxes in crop plans', () => {
    const wideBox = { x: 0.2, y: 0.4, w: 0.1, h: 0.015 };
    const plan = computeBoxOcrCropPlan(wideBox, 2000, 1000, true);
    // Page aspect is 2:1 -> roi pixels approx 200 x 15 (~13:1 -> clamped cleanly >= 120 without squishing 240px on 5:1)
    const wideStandard = computeBoxOcrCropPlan({ x: 0.2, y: 0.4, w: 0.1, h: 0.04 }, 1000, 1000, true);
    assert.equal(wideStandard.cropW, 720);
    assert.ok(
      Math.abs(wideStandard.cropW / wideStandard.cropH - (wideStandard.roi.w / wideStandard.roi.h)) < 0.08,
      `expected proportional cropH, got ${wideStandard.cropW}x${wideStandard.cropH}`
    );
    assert.ok(plan.roi.w < 0.11 && plan.roi.h < 0.025, 'ROI should tightly hug drawn box');
  });
});
