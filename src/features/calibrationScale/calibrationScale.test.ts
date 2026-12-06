import test from 'node:test';
import assert from 'node:assert/strict';
import { PageCalibration } from '../../types/scalemeter';
import { getPixelsPerDisplayUnit } from '../../utils/geometry';
import {
  buildAppliedCalibrationsForPages,
  buildCadAutoScaleCalibration,
  reconcileCadAutoScaleDismissedSet,
  reconcilePendingPageCalibration,
  scaleCalibrationForPage,
} from './calibrationHelpers';

test('scaleCalibrationForPage preserves true px/meter across landscape and portrait sheets', () => {
  const source: PageCalibration = {
    id: 'p1:0',
    projectId: 'p1',
    pageIndex: 0,
    p1: { x: 0.1, y: 0.5 },
    p2: { x: 0.6, y: 0.5 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 2000,
    pageHeightPx: 1000,
    updatedAt: 100,
  };
  const srcDensity = getPixelsPerDisplayUnit(source, 'm', 1000);
  assert.ok(srcDensity && Math.abs(srcDensity - 100) < 1e-6);

  // Portrait sheet with swapped dimensions (1000 x 2000): 1000 px wide can still fit a 1000 px span?
  // With 4% margins, availWidth = 920 px, so factor shrinks span slightly and scales realLength by same ratio!
  const portrait = scaleCalibrationForPage(source, 1, 1000, 2000, 'p1', 200);
  assert.equal(portrait.pageWidthPx, 1000);
  assert.equal(portrait.pageHeightPx, 2000);
  assert.equal(portrait.pendingReconcile, false);
  const portraitDensity = getPixelsPerDisplayUnit(portrait, 'm', 2000);
  assert.ok(portraitDensity !== null);
  assert.ok(Math.abs(portraitDensity - srcDensity!) < 0.05);
  assert.ok(portrait.p1.x >= 0.02 && portrait.p2.x <= 0.98);
});

test('buildAppliedCalibrationsForPages marks uncached sheets pendingReconcile and reconciles lazily on render', () => {
  const { nextCalibrations } = buildAppliedCalibrationsForPages({
    prevCalibrations: {},
    projectId: 'proj',
    sourcePageIndex: 0,
    sourcePageWidthPx: 2400,
    sourcePageHeightPx: 1600,
    p1: { x: 0.2, y: 0.8 },
    p2: { x: 0.7, y: 0.8 },
    realLength: 12,
    unit: 'm',
    pageCount: 3,
    applyAll: true,
    getCachedPageDims: (idx) => (idx === 1 ? { width: 1200, height: 1600 } : undefined),
    now: 500,
  });

  assert.ok(nextCalibrations[0] && nextCalibrations[1] && nextCalibrations[2]);
  assert.equal(nextCalibrations[0]!.pendingReconcile, false);
  assert.equal(nextCalibrations[1]!.pendingReconcile, false);
  assert.equal(nextCalibrations[1]!.pageWidthPx, 1200);
  // Page 2 wasn't rendered yet -> flagged pendingReconcile
  assert.equal(nextCalibrations[2]!.pendingReconcile, true);

  // Later page 2 renders at 3000 x 2000 -> reconcilePendingPageCalibration updates dims & clears flag
  const reconciled = reconcilePendingPageCalibration(nextCalibrations[2], 3000, 2000, 600);
  assert.ok(reconciled);
  assert.equal(reconciled!.pageWidthPx, 3000);
  assert.equal(reconciled!.pageHeightPx, 2000);
  assert.equal(reconciled!.pendingReconcile, false);

  const srcDensity = getPixelsPerDisplayUnit(nextCalibrations[0]!, 'm', 1600);
  const reconciledDensity = getPixelsPerDisplayUnit(reconciled!, 'm', 2000);
  assert.ok(srcDensity && reconciledDensity);
  assert.ok(Math.abs(reconciledDensity - srcDensity) < 0.05);
});

test('reconcileCadAutoScaleDismissedSet suppresses auto-reapply on Undo and restores on Redo', () => {
  const autoCal = buildCadAutoScaleCalibration({
    projectId: 'dwg1',
    pageIndex: 0,
    pageWidthPx: 1800,
    pageHeightPx: 1200,
    cadAutoScale: { realLength: 50, unit: 'm', label: '1:100', insUnitsCode: 6 },
  });
  const dismissed = new Set<number>();

  // Simulate user hitting Undo after CAD auto-scale was active (calibrated -> uncalibrated)
  reconcileCadAutoScaleDismissedSet({ 0: autoCal }, {}, dismissed);
  assert.equal(dismissed.has(0), true);

  // Simulate user hitting Redo (uncalibrated -> calibrated)
  reconcileCadAutoScaleDismissedSet({}, { 0: autoCal }, dismissed);
  assert.equal(dismissed.has(0), false);
});
