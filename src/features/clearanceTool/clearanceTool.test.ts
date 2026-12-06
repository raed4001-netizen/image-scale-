import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDuctOuterCasingProfiles,
  resolveClearanceProbe,
} from '../../utils/clearanceMeasureEngine';
import type {
  CadLayerInfo,
  MeasurementItem,
  PageCalibration,
  PdfVectorSegment,
} from '../../types/scalemeter';
import {
  buildClearanceMeasurementPayload,
  formatClearanceVerdictText,
  resolveClearanceBeamVisual,
} from './clearanceHelpers';

const CALIBRATION_10M: PageCalibration = {
  id: 'cal-clr',
  projectId: 'p-1',
  pageIndex: 0,
  p1: { x: 0, y: 0.5 },
  p2: { x: 1, y: 0.5 },
  realLength: 10000,
  unit: 'mm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

const LAYERS: CadLayerInfo[] = [
  { index: 0, name: 'A-WALL', color: '#FFFFFF', defaultVisible: true, entityCount: 1 },
  { index: 1, name: 'M-SA-DUCT', color: '#00E5FF', defaultVisible: true, entityCount: 2 },
];

function makeSavedDuct(
  id: string,
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  widthMm: number
): MeasurementItem {
  return {
    id,
    projectId: 'p-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [p1, p2],
    label: `Duct ${id}`,
    color: '#F59E0B',
    createdAt: 1,
    ductMeta: {
      mainLineName: `Duct ${id}`,
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm,
      heightMm: 400,
      events: [],
    },
  };
}

test('AUTO_PAIR falls back to single shortest ray when only one wall or duct side is within range', () => {
  const singleWallOnly: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.2, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
  ];

  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.35, y: 0.5 },
    mode: 'AUTO_PAIR',
    vectorSegments: singleWallOnly,
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(res.primarySpan, 'Single-wall fallback should produce a primary span');
  assert.equal(res.primarySpan.trueGapMm, 1500);
  assert.equal(res.primarySpan.targetKind, 'CAD_WALL');
  assert.equal(res.primarySpan.orientation, 'H');
});

test('insideDuct outward raycast filters raw CAD double-wall lines owned by the duct itself', () => {
  // Duct centered at x=0.50, width=1000mm => outer casing at x=0.45 and x=0.55
  const duct = makeSavedDuct('d-self', { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.8 }, 1000);
  // Raw CAD double-wall lines sitting ~0.002 outside the calibrated casing + true exterior wall at x=0.25
  const segs: PdfVectorSegment[] = [
    { p1: { x: 0.448, y: 0.2 }, p2: { x: 0.448, y: 0.8 }, lengthNorm: 0.6, layerIndex: 1 },
    { p1: { x: 0.552, y: 0.2 }, p2: { x: 0.552, y: 0.8 }, lengthNorm: 0.6, layerIndex: 1 },
    { p1: { x: 0.5, y: 0.2 }, p2: { x: 0.5, y: 0.8 }, lengthNorm: 0.6, layerIndex: 1 },
    { p1: { x: 0.25, y: 0.1 }, p2: { x: 0.25, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
  ];

  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.5, y: 0.5 },
    mode: 'AUTO_PAIR',
    vectorSegments: segs,
    layers: LAYERS,
    savedDucts: [duct],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.equal(res.insideDuctId, 'd-self');
  assert.ok(res.primarySpan);
  // External wall at x=0.25 minus left face at x=0.45 = 0.20 = 2000mm (NOT 20mm against x=0.448)
  assert.equal(res.primarySpan.trueGapMm, 2000);
  assert.equal(res.primarySpan.targetKind, 'CAD_WALL');
});

test('buildDuctOuterCasingProfiles computes tight AABB bounds for spatial pre-filtering', () => {
  const duct = makeSavedDuct('d-bounds', { x: 0.2, y: 0.3 }, { x: 0.2, y: 0.7 }, 1000);
  const profiles = buildDuctOuterCasingProfiles([duct], CALIBRATION_10M, 1000, 1000);
  assert.equal(profiles.length, 1);
  const { bounds } = profiles[0];
  assert.ok(Math.abs(bounds.minX - 0.15) < 1e-4);
  assert.ok(Math.abs(bounds.maxX - 0.25) < 1e-4);
  assert.ok(Math.abs(bounds.minY - 0.3) < 1e-4);
  assert.ok(Math.abs(bounds.maxY - 0.7) < 1e-4);
});

test('raster fallback batches each directional ray into a single getImageData strip read', () => {
  let getImageDataCalls = 0;
  const W = 200;
  const H = 200;
  const mockCanvas = {
    width: W,
    height: H,
    getContext: () => ({
      getImageData: (x: number, y: number, w: number, h: number) => {
        getImageDataCalls++;
        const data = new Uint8ClampedArray(w * h * 4);
        for (let py = 0; py < h; py++) {
          for (let px = 0; px < w; px++) {
            const worldX = x + px;
            // Draw dark vertical raster wall at worldX === 80 on white paper
            const v = worldX === 80 ? 20 : 250;
            const i = (py * w + px) * 4;
            data[i] = v;
            data[i + 1] = v;
            data[i + 2] = v;
            data[i + 3] = 255;
          }
        }
        return { data };
      },
    }),
  } as unknown as HTMLCanvasElement;

  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.5, y: 0.5 }, // x = 100px -> west hit at 80px (0.10 norm = 1000mm)
    mode: 'FOUR_WAY_CROSS',
    vectorSegments: [],
    curvePrimitives: [],
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: W,
    pageHeightPx: H,
    displayUnit: 'mm',
    language: 'en',
    sourceCanvas: mockCanvas,
    crossSelectDirection: 'W',
  });

  // 4 cardinal rays -> strictly 4 single-strip getImageData calls (not hundreds of 1x1 calls!)
  assert.equal(getImageDataCalls, 4);
  assert.ok(res.primarySpan);
  assert.equal(res.primarySpan.targetKind, 'RASTER_EDGE');
  assert.ok(Math.abs((res.primarySpan.trueGapMm ?? 0) - 1000) <= 55);
});

test('clearanceHelpers build measurement payload and verdict badges cleanly', () => {
  const visualClash = resolveClearanceBeamVisual(75, 100, 'en');
  assert.equal(visualClash.evaluation.status, 'CLASH');
  assert.ok(visualClash.verdictText?.includes('-25mm'));
  assert.ok(formatClearanceVerdictText(visualClash.evaluation, 'en', true)?.includes('✕'));

  const item = buildClearanceMeasurementPayload({
    projectId: 'p-1',
    pageIndex: 0,
    span: {
      id: 'span-1',
      p1: { x: 0.2, y: 0.5 },
      p2: { x: 0.3, y: 0.5 },
      sourceKind: 'DUCT_OUTER',
      targetKind: 'CAD_WALL',
      orientation: 'H',
      gapIso: 0.1,
      trueGapMm: 500,
      formattedText: '500 mm',
    },
    clearanceLaserMode: 'AUTO_PAIR',
    language: 'en',
    preferredStrokeWidth: 2,
    strokeColor: '#22D3EE',
    now: 12345,
  });
  assert.equal(item.clearanceMeta?.trueGapMm, 500);
  assert.equal(item.clearanceMeta?.orientation, 'H');
  assert.equal(item.color, '#22D3EE');
});
