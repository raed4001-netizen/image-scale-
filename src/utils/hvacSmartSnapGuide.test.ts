import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveDuctSmartGuide,
  resolveOneClickCorridorAdvance,
} from './hvacSmartSnapGuide';
import { PageCalibration, PdfVectorSegment } from '../types/scalemeter';

describe('hvacSmartSnapGuide', () => {
  const cal: PageCalibration = {
    id: 'p:0',
    projectId: 'p',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10000,
    unit: 'mm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  it('locks onto horizontal stop-line intersection near cursor and surfaces offset jog preview', () => {
    const segs: PdfVectorSegment[] = [
      // Vertical duct segment x=0.30..0.34, y=0.10..0.40
      { p1: { x: 0.3, y: 0.1 }, p2: { x: 0.3, y: 0.4 }, lengthNorm: 0.3, layerIndex: 1 },
      { p1: { x: 0.34, y: 0.1 }, p2: { x: 0.34, y: 0.4 }, lengthNorm: 0.3, layerIndex: 1 },
      // Horizontal crossing stop line at y=0.40
      { p1: { x: 0.3, y: 0.4 }, p2: { x: 0.34, y: 0.4 }, lengthNorm: 0.04, layerIndex: 1 },
      // Shifted continuation corridor (offset 600mm = 0.06 norm laterally to x=0.36..0.40)
      { p1: { x: 0.36, y: 0.44 }, p2: { x: 0.36, y: 0.72 }, lengthNorm: 0.28, layerIndex: 1 },
      { p1: { x: 0.4, y: 0.44 }, p2: { x: 0.4, y: 0.72 }, lengthNorm: 0.28, layerIndex: 1 },
    ];

    // Cursor close to horizontal stop line at (0.324, 0.391)
    const guide = resolveDuctSmartGuide({
      cursorNorm: { x: 0.324, y: 0.391 },
      anchor: { x: 0.32, y: 0.12 },
      allSegments: segs,
      aspectRatio: 1,
      calibration: cal,
      stopSnapRadiusIso: 0.018,
    });

    assert.ok(guide);
    assert.equal(guide.snapMode, 'OFFSET_TARGET');
    assert.ok(Math.abs(guide.snappedPoint.x - 0.32) < 1e-4);
    assert.ok(Math.abs(guide.snappedPoint.y - 0.4) < 1e-4);
    assert.ok(guide.offsetJogPreview);
    assert.equal(guide.offsetJogPreview.shiftMm, 600);

    const stepAdvance = resolveOneClickCorridorAdvance(guide, true);
    assert.ok(stepAdvance);
    assert.equal(stepAdvance.kind, 'STOP_POINT');
    assert.ok(Math.abs(stepAdvance.points[0].y - 0.4) < 1e-4);

    const fullSegAdvance = resolveOneClickCorridorAdvance(guide, false);
    assert.ok(fullSegAdvance);
    assert.equal(fullSegAdvance.kind, 'BOUNDED_SEGMENT');
    assert.equal(fullSegAdvance.points.length, 2);
  });
});
