import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertArea,
  convertLength,
  computeAngleDegrees,
  computePolygonMetrics,
  formatDistanceLabel,
  getPixelsPerDisplayUnit,
  getScaleFactorPerHeight,
} from './geometry';
import { PageCalibration } from '../types/scalemeter';

test('convertLength and convertArea handle metric and imperial conversions accurately', () => {
  assert.ok(Math.abs(convertLength(2.5, 'm', 'cm') - 250) < 1e-9);
  assert.ok(Math.abs(convertLength(12, 'in', 'ft') - 1) < 1e-9);
  assert.ok(Math.abs(convertArea(1, 'm', 'cm') - 10000) < 1e-6);
});

test('calibration math stays invariant across re-rendered DPIs via isotropic height normalization', () => {
  const calibration: PageCalibration = {
    id: 'proj:0',
    projectId: 'proj',
    pageIndex: 0,
    p1: { x: 0.1, y: 0.2 },
    p2: { x: 0.6, y: 0.2 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 2000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  // aspect = 2.0 => horizontal span 0.5 => 1.0 isotropic height unit = 10 m
  const factorM = getScaleFactorPerHeight(calibration, 'm');
  assert.ok(factorM !== null && Math.abs(factorM - 10) < 1e-6);

  const pxPerMeterAt2000 = getPixelsPerDisplayUnit(calibration, 'm', 2000);
  assert.ok(pxPerMeterAt2000 !== null && Math.abs(pxPerMeterAt2000 - 200) < 1e-6);

  // Measure a vertical distance of 0.25 normalized height (= 2.5m regardless of canvas size)
  const dist = formatDistanceLabel(
    { x: 0.2, y: 0.1 },
    { x: 0.2, y: 0.35 },
    4000,
    2000,
    calibration,
    'm',
    'en'
  );
  assert.equal(dist.calibrated, true);
  assert.ok(Math.abs(dist.value - 2.5) < 1e-6);
});

test('computeAngleDegrees and computePolygonMetrics compute exact 90-degree corners and room area', () => {
  const angle = computeAngleDegrees(
    { x: 0.6, y: 0.5 },
    { x: 0.5, y: 0.5 },
    { x: 0.5, y: 0.3 },
    2.0
  );
  assert.ok(Math.abs(angle - 90) < 1e-6);

  const calibration: PageCalibration = {
    id: 'proj:0',
    projectId: 'proj',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 2000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  // Rectangle in isotropic space: dx = 0.2 * 2 = 0.4 (4m), dy = 0.5 (5m) => area 20 m², perimeter 18 m
  const poly = computePolygonMetrics(
    [
      { x: 0.1, y: 0.1 },
      { x: 0.3, y: 0.1 },
      { x: 0.3, y: 0.6 },
      { x: 0.1, y: 0.6 },
    ],
    2000,
    1000,
    calibration,
    'm',
    'en'
  );

  assert.equal(poly.calibrated, true);
  assert.ok(Math.abs(poly.areaValue - 20) < 1e-6);
  assert.ok(Math.abs(poly.perimeterValue - 18) < 1e-6);
});
