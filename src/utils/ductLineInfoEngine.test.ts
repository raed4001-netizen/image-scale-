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

test('parseElevationMmFromCadText parses mm and meter elevation tags across BOD/ILVL/BOE/FLL prefixes', () => {
  assert.equal(parseElevationMmFromCadText('EL +3200'), 3200);
  assert.equal(parseElevationMmFromCadText('BOP +3.20m'), 3200);
  assert.equal(parseElevationMmFromCadText('BOD +3.45m'), 3450);
  assert.equal(parseElevationMmFromCadText('ILVL +2950'), 2950);
  assert.equal(parseElevationMmFromCadText('BOE +3100 mm'), 3100);
  assert.equal(parseElevationMmFromCadText('FLL +3.00m'), 3000);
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

test('resolveDuctLineInfo filters distant annotations quickly while accurately picking local tags on active multi-segment runs', () => {
  const distantNoise = Array.from({ length: 400 }, (_, i) => ({
    text: `2000x1000 EL+5000 9900 CFM`,
    x: i % 2 === 0 ? 0.05 : 0.95,
    y: 0.05 + (i % 20) * 0.04,
    layerIndex: 2,
  }));
  const localTag = {
    text: '500x300 1200 CFM EL +3100',
    x: 0.51,
    y: 0.48,
    layerIndex: 2,
  };

  const info = resolveDuctLineInfo({
    cursorNorm: { x: 0.65, y: 0.5 },
    draftPoints: [
      { x: 0.2, y: 0.5 },
      { x: 0.4, y: 0.5 },
      { x: 0.5, y: 0.5 },
    ],
    textAnnotations: [...distantNoise, localTag],
    layers: [{ index: 2, name: 'M-SA-DUCT', color: '#06B6D4', defaultVisible: true, entityCount: 5 }],
    displayUnit: 'm',
    aspectRatio: 1.4,
    language: 'en',
  });

  assert.ok(info);
  assert.equal(info.sizeLabel, '500×300 mm');
  assert.equal(info.cfm, 1200);
  assert.equal(info.elevationMm, 3100);
});

test('resolveDuctLineInfo keeps locked ROUND diameter instead of leaking rectangular CAD tag dimensions', () => {
  const info = resolveDuctLineInfo({
    cursorNorm: { x: 0.55, y: 0.5 },
    draftPoints: [{ x: 0.35, y: 0.5 }],
    textAnnotations: [{ text: 'SAD 850x550 EL +3825', x: 0.45, y: 0.49, layerIndex: 1 }],
    layers: [{ index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 10 }],
    calibration: TEST_CAL,
    displayUnit: 'm',
    aspectRatio: 1,
    language: 'en',
    shapeManuallyLocked: true,
    manualMeta: {
      shape: 'ROUND',
      diameterMm: 250,
    },
  });

  assert.ok(info);
  assert.equal(info.shape, 'ROUND');
  assert.equal(info.diameterMm, 250);
  assert.equal(info.widthMm, undefined);
  assert.equal(info.sizeLabel, 'Ø250 mm');
  assert.equal(info.elevationMm, 3825);
});

test('resolveDuctLineInfo exposes BOD/BOE elevationRef + L/s airflow on hovered ducts even when draft meta has prior values', () => {
  const guide: DuctSmartCursorGuide = {
    snappedPoint: { x: 0.4, y: 0.4 },
    snapMode: 'CENTERLINE',
    corridorCenterline: [
      { x: 0.2, y: 0.4 },
      { x: 0.6, y: 0.4 },
    ],
    widthNormIso: 0.08,
    layerIndex: 1,
    startBoundary: null,
    upcomingStop: null,
  };

  const info = resolveDuctLineInfo({
    cursorNorm: { x: 0.4, y: 0.4 },
    draftPoints: [],
    corridorGuide: guide,
    layers: [{ index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 10 }],
    textAnnotations: [
      { text: '800x400 BOD +3.20m 850 L/s', x: 0.4, y: 0.39, layerIndex: 1 },
    ],
    calibration: TEST_CAL,
    displayUnit: 'm',
    aspectRatio: 1,
    language: 'en',
    manualMeta: {
      shape: 'RECTANGULAR',
      widthMm: 500,
      heightMm: 300,
      elevationMm: 2500,
      elevationRef: 'CL',
      cfm: 600,
    },
  });

  assert.ok(info);
  assert.equal(info.widthMm, 800);
  assert.equal(info.heightMm, 400);
  assert.equal(info.elevationMm, 3200);
  assert.equal(info.elevationRef, 'BOP');
  assert.equal(info.matchedElevationPrefix, 'BOD');
  assert.equal(info.lps, 850);
  assert.equal(info.cfm, 1801);
});

test('resolveDuctLineInfo computes equivalentRoundMm, aspectRatio > 4:1 warning, frictionPaPerM, insulationAreaSqM, weightKg, and GI sheets', () => {
  const wideFlat = resolveDuctLineInfo({
    cursorNorm: { x: 0.6, y: 0.5 },
    draftPoints: [
      { x: 0.1, y: 0.5 },
      { x: 0.6, y: 0.5 }, // 5.0 m straight run
    ],
    calibration: TEST_CAL,
    displayUnit: 'm',
    aspectRatio: 1,
    language: 'en',
    manualMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 1000,
      heightMm: 200,
      cfm: 2400,
    },
    insulationEnabled: true,
    insulationThicknessMm: 25,
    sheetWidthM: 1.2,
    sheetLengthM: 2.4,
    wastePercent: 10,
  });

  assert.ok(wideFlat);
  assert.equal(wideFlat.aspectRatio, 5);
  assert.equal(wideFlat.aspectRatioWarning, true);
  assert.ok((wideFlat.equivalentRoundMm ?? 0) > 400);
  assert.ok((wideFlat.frictionPaPerM ?? 0) > 0);
  // Bare GI perimeter = 2*(1.0 + 0.2) = 2.4 m * 5 m = 12 m²
  assert.ok(Math.abs(wideFlat.giAreaSqM - 12.0) < 0.05);
  // Insulated outer perimeter with 25mm wall = 2*(1.05 + 0.25) = 2.6 m * 5 m = 13 m²
  assert.ok((wideFlat.insulationAreaSqM ?? 0) > wideFlat.giAreaSqM);
  assert.equal(wideFlat.insulationThicknessMm, 25);
  assert.ok((wideFlat.estimatedWeightKg ?? 0) > 0);
  assert.ok((wideFlat.estimatedSheetsCount ?? 0) > 0);
});



