import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCalloutLayout,
  estimateCalloutVisualCharWidth,
  getMeasurementLabelSizeScale,
  getNextMeasurementLabelSize,
} from './calloutLayoutEngine';

describe('calloutLayoutEngine', () => {
  it('cycles label size cleanly and scales COMPACT < NORMAL < LARGE', () => {
    assert.equal(getNextMeasurementLabelSize('NORMAL'), 'COMPACT');
    assert.equal(getNextMeasurementLabelSize('COMPACT'), 'LARGE');
    assert.equal(getNextMeasurementLabelSize('LARGE'), 'NORMAL');

    assert.ok(getMeasurementLabelSizeScale('COMPACT') < getMeasurementLabelSizeScale('NORMAL'));
    assert.ok(getMeasurementLabelSizeScale('NORMAL') < getMeasurementLabelSizeScale('LARGE'));
  });

  it('keeps COMPACT unselected callouts single-line, truncated, smaller, and more translucent', () => {
    const normal = computeCalloutLayout(1, ['245.0 cm · ✓ PASS', 'Wall ↔ Duct'], {
      labelSize: 'NORMAL',
      selected: false,
    });
    const compact = computeCalloutLayout(1, ['245.0 cm · ✓ PASS', 'Wall ↔ Duct'], {
      labelSize: 'COMPACT',
      selected: false,
    });

    assert.equal(compact.lines.length, 1);
    assert.ok(compact.fontSize < normal.fontSize);
    assert.ok(compact.boxW < normal.boxW);
    assert.ok(compact.boxH < normal.boxH);
    assert.ok(compact.fillOpacity < normal.fillOpacity);
  });

  it('shrinks unselected callouts over short on-screen spans to avoid occluding tight geometry', () => {
    const longSpan = computeCalloutLayout(1, ['12.5 cm'], {
      labelSize: 'NORMAL',
      selected: false,
      spanScreenPx: 220,
    });
    const tinySpan = computeCalloutLayout(1, ['12.5 cm'], {
      labelSize: 'NORMAL',
      selected: false,
      spanScreenPx: 28,
    });

    assert.ok(tinySpan.boxW < longSpan.boxW);
    assert.ok(tinySpan.fontSize < longSpan.fontSize);
  });

  it('estimates narrow characters tighter than wide uppercase glyphs', () => {
    assert.ok(
      estimateCalloutVisualCharWidth('11.1 cm') < estimateCalloutVisualCharWidth('WWWWWWW')
    );
  });
});
