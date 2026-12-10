import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGeneralMeasureGraphicSvgData } from './generalMeasureGraphicsEngine';
import { MeasurementItem, PageCalibration } from '../types/scalemeter';

const CAL: PageCalibration = {
  id: 'cal-gfx-0',
  projectId: 'proj-gfx',
  pageIndex: 0,
  p1: { x: 0.1, y: 0.5 },
  p2: { x: 0.2, y: 0.5 },
  realLength: 1,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

test('buildGeneralMeasureGraphicSvgData generates double-wall casing and partitions combined Reducer + Offset visually', () => {
  const comboItem: MeasurementItem = {
    id: 'gfx-combo-1',
    projectId: 'proj-gfx',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.5 },
      { x: 0.5, y: 0.5 },
    ],
    label: 'SA · Reducer R1 + Offset O1 · 800×400 → 600×300 mm · Offset Up ↑ 600mm',
    color: '#00E5FF',
    createdAt: 1,
    segmentSpecs: [
      {
        segmentIndex: 0,
        shape: 'RECTANGULAR',
        widthMm: 800,
        heightMm: 400,
        elevationMm: 3700,
        elevationRef: 'BOP',
        reducerAlignment: 'MIDDLE',
        autoDetectedKind: 'REDUCER',
        offsetDirection: 'RISE',
        offsetDepthMm: 600,
        source: 'CAD',
      },
    ],
    segmentCurves: [
      {
        segmentIndex: 0,
        kind: 'REDUCER',
        endWidthMm: 600,
        endHeightMm: 300,
        reducerAlignment: 'MIDDLE',
      },
    ],
  };

  const gfx = buildGeneralMeasureGraphicSvgData({
    item: comboItem,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    calibration: CAL,
    displayUnit: 'm',
    language: 'en',
    dimUnit: 'mm',
  });

  assert.ok(gfx);
  assert.equal(gfx.hasSizeGraphics, true);
  assert.equal(gfx.isCombinedSplit, true);
  assert.ok(gfx.doubleWall);
  assert.ok(gfx.doubleWall.casingPolygonPath.length > 20);
  assert.ok(gfx.doubleWall.leftWallPath.length > 10);
  assert.ok(gfx.doubleWall.rightWallPath.length > 10);

  // Reducer spans upstream 0..0.5 (x: 100..300 px), Offset spans downstream 0.5..1.0 (mid ~400 px)
  assert.equal(gfx.reducerZones.length, 1);
  assert.equal(gfx.reducerZones[0].code, 'R1');
  assert.ok(Math.abs(gfx.reducerZones[0].startPtPx.x - 100) < 1);
  assert.ok(Math.abs(gfx.reducerZones[0].endPtPx.x - 300) < 1);
  // Collars shrink from 800mm (half=40px -> span ~80px) to 600mm (half=30px -> span ~60px)
  const startSpan = Math.hypot(
    gfx.reducerZones[0].collarStartB.x - gfx.reducerZones[0].collarStartA.x,
    gfx.reducerZones[0].collarStartB.y - gfx.reducerZones[0].collarStartA.y
  );
  const endSpan = Math.hypot(
    gfx.reducerZones[0].collarEndB.x - gfx.reducerZones[0].collarEndA.x,
    gfx.reducerZones[0].collarEndB.y - gfx.reducerZones[0].collarEndA.y
  );
  assert.ok(startSpan > endSpan + 15);

  assert.equal(gfx.offsetZones.length, 1);
  assert.equal(gfx.offsetZones[0].code, 'O1');
  assert.equal(gfx.offsetZones[0].direction, 'RISE');
  assert.ok(Math.abs(gfx.offsetZones[0].midPtPx.x - 400) < 1);
  assert.ok(gfx.offsetZones[0].jogPathD.startsWith('M '));
  assert.ok(gfx.offsetZones[0].arrowPathD.startsWith('M '));
});

test('buildGeneralMeasureGraphicSvgData generates curved double-wall casing for open CURVE elbow with Reducer & Offset', () => {
  const elbowCombo: MeasurementItem = {
    id: 'gfx-curve-1',
    projectId: 'proj-gfx',
    pageIndex: 0,
    type: 'CURVE',
    points: [
      { x: 0.2, y: 0.5 },
      { x: 0.35, y: 0.36 },
      { x: 0.5, y: 0.3 },
    ],
    curveMeta: { kind: 'ARC', closed: false, ductWidthMm: 800 },
    label: 'Elbow Reducer 800x400 BOD=3000 -> 500x300 BOD=3600',
    color: '#00E5FF',
    createdAt: 2,
    segmentSpecs: [
      {
        segmentIndex: 0,
        shape: 'RECTANGULAR',
        widthMm: 800,
        heightMm: 400,
        elevationMm: 3000,
        elevationRef: 'BOP',
        source: 'CAD',
      },
      {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        widthMm: 500,
        heightMm: 300,
        elevationMm: 3600,
        elevationRef: 'BOP',
        reducerAlignment: 'MIDDLE',
        autoDetectedKind: 'REDUCER',
        offsetDirection: 'RISE',
        offsetDepthMm: 550,
        source: 'CAD',
      },
    ],
  };

  const gfx = buildGeneralMeasureGraphicSvgData({
    item: elbowCombo,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    calibration: CAL,
    displayUnit: 'm',
    language: 'en',
    dimUnit: 'mm',
  });

  assert.ok(gfx);
  assert.ok(gfx.doubleWall);
  assert.equal(gfx.isCombinedSplit, true);
  assert.equal(gfx.reducerZones.length, 1);
  assert.equal(gfx.offsetZones.length, 1);
  assert.ok(gfx.doubleWall.leftWallPath.includes('L'));
});
