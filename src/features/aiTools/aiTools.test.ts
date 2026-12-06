import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInspectedTargetFromAiTraceHypothesis,
  buildMeasurementsFromAiDimensions,
  buildMeasurementsFromAiScannedShapes,
  computeAiCropDimensions,
  computeAiTapOrViewportRoi,
  computeAiTraceHypothesesBoundsRoi,
  normalizeAiUnit,
  sanitizeAiBlueprintAnalysis,
} from './aiHelpers';
import { TOOL_COLORS } from '../measureTools/measureHelpers';

describe('aiHelpers', () => {
  it('normalizeAiUnit recognizes supported units and falls back to meters', () => {
    assert.equal(normalizeAiUnit('MM'), 'mm');
    assert.equal(normalizeAiUnit('cm'), 'cm');
    assert.equal(normalizeAiUnit('FT'), 'ft');
    assert.equal(normalizeAiUnit('inches'), 'm');
  });

  it('sanitizeAiBlueprintAnalysis clamps points and normalizes suggested scales and dimensions', () => {
    const out = sanitizeAiBlueprintAnalysis({
      summary: 'HVAC Plan',
      suggestedScales: [
        {
          label: 'Grid A-B',
          p1: { x: -0.2, y: 0.5 },
          p2: { x: 1.4, y: 0.5 },
          length: 0,
          unit: 'MM',
          confidence: 2,
        },
      ],
      detectedDimensions: [
        {
          label: '600x400',
          p1: { x: 0.1, y: 0.2 },
          p2: { x: 0.9, y: 0.2 },
          numericValue: -5,
          unit: 'unknown',
        },
      ],
    });

    assert.equal(out.summary, 'HVAC Plan');
    assert.equal(out.suggestedScales.length, 1);
    assert.deepEqual(out.suggestedScales[0].p1, { x: 0, y: 0.5 });
    assert.deepEqual(out.suggestedScales[0].p2, { x: 1, y: 0.5 });
    assert.equal(out.suggestedScales[0].length, 1);
    assert.equal(out.suggestedScales[0].unit, 'mm');
    assert.equal(out.suggestedScales[0].confidence, 1);
    assert.equal(out.detectedDimensions[0].unit, 'm');
    assert.equal(out.detectedDimensions[0].numericValue, 0.001);
  });

  it('computeAiTapOrViewportRoi centers around tap point within [0, 1] bounds', () => {
    const roi = computeAiTapOrViewportRoi({
      tapNorm: { x: 0.05, y: 0.95 },
      renderedWidth: 2000,
      renderedHeight: 1500,
      viewportWidth: 800,
      viewportHeight: 600,
      zoom: 2,
      transform: { zoom: 2, panX: 0, panY: 0 },
    });

    assert.equal(roi.x, 0);
    assert.ok(roi.y + roi.h <= 1 + 1e-6);
    assert.ok(roi.w >= 0.16 && roi.w <= 0.42);
    assert.ok(roi.h >= 0.16 && roi.h <= 0.42);
  });

  it('computeAiTraceHypothesesBoundsRoi and computeAiCropDimensions preserve crop bounds', () => {
    const roi = computeAiTraceHypothesesBoundsRoi(
      { x: 0.4, y: 0.4 },
      [
        {
          id: 'h1',
          label: 'Main',
          points: [
            { x: 0.3, y: 0.35 },
            { x: 0.6, y: 0.55 },
          ],
          closed: false,
          score: 0.9,
          bridgedGaps: [],
          matchedSegmentsCount: 4,
        },
      ]
    );
    assert.ok(roi.x >= 0 && roi.y >= 0);
    assert.ok(roi.w >= 0.12 && roi.h >= 0.12);

    const dims = computeAiCropDimensions(roi, 2400, 1600);
    assert.equal(dims.cropW, 1024);
    assert.ok(dims.cropH >= 384 && dims.cropH <= 1280);
  });

  it('buildMeasurementsFromAiScannedShapes and buildMeasurementsFromAiDimensions assign expected types and colors', () => {
    const dims = buildMeasurementsFromAiDimensions(
      [
        {
          label: 'D1',
          p1: { x: 0.1, y: 0.1 },
          p2: { x: 0.4, y: 0.1 },
          numericValue: 3.5,
          unit: 'm',
        },
      ],
      'proj-1',
      0,
      '#00E5FF',
      2.2,
      1000
    );
    assert.equal(dims.length, 1);
    assert.equal(dims[0].type, 'DISTANCE');
    assert.equal(dims[0].color, '#00E5FF');

    const shapes = buildMeasurementsFromAiScannedShapes(
      [
        {
          id: 's-1',
          label: 'Room',
          kind: 'POLYGON',
          category: 'ROOM',
          points: [
            { x: 0.1, y: 0.1 },
            { x: 0.4, y: 0.1 },
            { x: 0.4, y: 0.4 },
          ],
          closed: true,
          confidence: 0.9,
          snappedToCad: true,
        },
        {
          id: 's-2',
          label: 'Supply Duct',
          kind: 'POLYLINE',
          category: 'DUCT',
          points: [
            { x: 0.2, y: 0.5 },
            { x: 0.7, y: 0.5 },
          ],
          closed: false,
          confidence: 0.85,
          snappedToCad: true,
        },
      ],
      'proj-1',
      2,
      2.5,
      2000
    );
    assert.equal(shapes.length, 2);
    assert.equal(shapes[0].type, 'AREA');
    assert.equal(shapes[0].color, TOOL_COLORS.AREA);
    assert.equal(shapes[1].type, 'DISTANCE');
    assert.equal(shapes[1].color, TOOL_COLORS.DUCT);
    assert.equal(shapes[1].pageIndex, 2);
  });

  it('buildInspectedTargetFromAiTraceHypothesis constructs trace target accurately', () => {
    const target = buildInspectedTargetFromAiTraceHypothesis(
      {
        id: 'hyp-2',
        label: 'Alt loop',
        points: [
          { x: 0.2, y: 0.2 },
          { x: 0.5, y: 0.2 },
          { x: 0.5, y: 0.5 },
        ],
        closed: true,
        score: 0.88,
        layerIndex: 3,
        bridgedGaps: [{ p1: { x: 0.49, y: 0.2 }, p2: { x: 0.5, y: 0.2 }, distanceNorm: 0.01 }],
        matchedSegmentsCount: 6,
      },
      'Trace Path',
      true
    );

    assert.equal(target.id, 'hyp-2');
    assert.equal(target.sourceKind, 'POLYGON');
    assert.equal(target.closed, true);
    assert.equal(target.isTraceResult, true);
    assert.equal(target.traceVerified, true);
    assert.equal(target.matchedSegmentsCount, 6);
  });
});
