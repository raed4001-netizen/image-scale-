import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeVertexNudgeNorm,
  parseElevationMmFromCadText,
  resolveDuctLineInfo,
} from './ductLineInfoEngine';
import type { DuctSmartCursorGuide, PageCalibration } from '../types/scalemeter';

const TEST_CAL: PageCalibration = {
  id: 'cal-1',
  projectId: 'p-1',
  pageIndex: 0,
  p1: { x: 0, y: 0 },
  p2: { x: 0, y: 1 },
  realLength: 10000, // 10,000 mm = 10 m per page height
  unit: 'mm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

test('parseElevationMmFromCadText parses mm and meter elevation tags', () => {
  assert.equal(parseElevationMmFromCadText('EL +3200'), 3200);
  assert.equal(parseElevationMmFromCadText('BOP +3.20m'), 3200);
  assert.equal(parseElevationMmFromCadText('FFL 2850 mm'), 2850);
  assert.equal(parseElevationMmFromCadText('CL -0.5m'), -500);
  assert.equal(parseElevationMmFromCadText('600x400'), undefined);
});

test('computeVertexNudgeNorm shifts accurately in screen pixel space and clamps', () => {
  const moved = computeVertexNudgeNorm({ x: 0.5, y: 0.5 }, 5, -2, 1000, 1000, 2);
  // 5 / (1000 * 2) = +0.0025; -2 / (1000 * 2) = -0.001
  assert.ok(Math.abs(moved.x - 0.5025) < 1e-9);
  assert.ok(Math.abs(moved.y - 0.499) < 1e-9);

  const clamped = computeVertexNudgeNorm({ x: 0.0001, y: 0.9999 }, -10, 10, 1000, 1000, 1);
  assert.equal(clamped.x, 0);
  assert.equal(clamped.y, 1);
});

test('resolveDuctLineInfo extracts layer system, CAD size tag, EL, CFM, SMACNA gauge, and GI area', () => {
  const guide: DuctSmartCursorGuide = {
    snappedPoint: { x: 0.3, y: 0.4 },
    snapMode: 'CENTERLINE',
    corridorCenterline: [
      { x: 0.1, y: 0.4 },
      { x: 0.5, y: 0.4 },
    ],
    widthNormIso: 0.06,
    layerIndex: 3,
    startBoundary: null,
    upcomingStop: {
      kind: 'END_CAP',
      stopPoint: { x: 0.5, y: 0.4 },
      lineSegment: [
        { x: 0.5, y: 0.37 },
        { x: 0.5, y: 0.43 },
      ],
      alongIso: 0.4,
      spanRatio: 1,
    },
  };

  const info = resolveDuctLineInfo({
    cursorNorm: { x: 0.3, y: 0.4 },
    draftPoints: [],
    corridorGuide: guide,
    layers: [{ index: 3, name: 'M-EXH-DUCT', color: '#F59E0B', defaultVisible: true, entityCount: 40 }],
    textAnnotations: [
      { text: '600x400', x: 0.28, y: 0.385, layerIndex: 3 },
      { text: 'EL +3200', x: 0.32, y: 0.385, layerIndex: 3 },
      { text: '1800 CFM', x: 0.31, y: 0.42, layerIndex: 3 },
    ],
    calibration: TEST_CAL,
    displayUnit: 'm',
    aspectRatio: 1,
    language: 'en',
  });

  assert.ok(info);
  assert.equal(info.system, 'EXHAUST');
  assert.equal(info.layerName, 'M-EXH-DUCT');
  assert.equal(info.sizeLabel, '600×400 mm');
  assert.equal(info.sizeSource, 'CAD_TAG');
  assert.equal(info.elevationMm, 3200);
  assert.equal(info.cfm, 1800);
  assert.ok((info.velocityMs ?? 0) > 3 && (info.velocityMs ?? 0) < 4);
  assert.equal(info.gaugeLabel, '24 Ga');
  assert.ok(Math.abs(info.corridorLengthMeters - 4.0) < 1e-6);
  // 4.0 m * 2*(0.6 + 0.4) = 8.0 m²
  assert.ok(Math.abs(info.giAreaSqM - 8.0) < 1e-6);
  assert.equal(info.stopKind, 'END_CAP');
});

test('resolveDuctLineInfo falls back to wall width when no size tag matches and respects manual lock', () => {
  const guide: DuctSmartCursorGuide = {
    snappedPoint: { x: 0.25, y: 0.5 },
    snapMode: 'CENTERLINE',
    corridorCenterline: [
      { x: 0.1, y: 0.5 },
      { x: 0.4, y: 0.5 },
    ],
    widthNormIso: 0.05, // 0.05 * 10000 = 500 mm
    layerIndex: 1,
    startBoundary: null,
    upcomingStop: null,
  };

  const autoInfo = resolveDuctLineInfo({
    cursorNorm: { x: 0.25, y: 0.5 },
    draftPoints: [],
    corridorGuide: guide,
    layers: [{ index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 20 }],
    textAnnotations: [],
    calibration: TEST_CAL,
    displayUnit: 'm',
    aspectRatio: 1,
    language: 'en',
  });

  assert.ok(autoInfo);
  assert.equal(autoInfo.system, 'SUPPLY');
  assert.equal(autoInfo.sizeSource, 'WALL_WIDTH');
  assert.equal(autoInfo.widthMm, 500);
  assert.equal(autoInfo.wallWidthMm, 500);

  const manualInfo = resolveDuctLineInfo({
    cursorNorm: { x: 0.25, y: 0.5 },
    draftPoints: [{ x: 0.1, y: 0.5 }],
    corridorGuide: guide,
    layers: [{ index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 20 }],
    textAnnotations: [{ text: '800x400', x: 0.25, y: 0.48, layerIndex: 1 }],
    calibration: TEST_CAL,
    displayUnit: 'm',
    aspectRatio: 1,
    language: 'en',
    manualMeta: {
      shape: 'RECTANGULAR',
      widthMm: 1000,
      heightMm: 500,
      sizeTagSource: 'MANUAL',
    },
  });

  assert.ok(manualInfo);
  assert.equal(manualInfo.sizeSource, 'MANUAL');
  assert.equal(manualInfo.sizeLabel, '1000×500 mm');
  assert.equal(manualInfo.gaugeLabel, '22 Ga');
});
