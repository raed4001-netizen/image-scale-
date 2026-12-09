import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDuctOuterCasingProfiles,
  deduplicateClearanceSpans,
  evaluateClearanceStatus,
  evaluateVerticalClearance,
  findClearanceSourceAtPoint,
  getPresetMinClearanceMm,
  isNoisyCadLayerName,
  resolveClearanceProbe,
  resolveEffectiveMinClearanceMm,
  runClearanceAutoAudit,
  traceConnectedWallChain,
} from '../../utils/clearanceMeasureEngine';
import { buildMeasurementsCsv } from '../../utils/csvExport';
import type {
  CadLayerInfo,
  MeasurementItem,
  PageCalibration,
  PdfVectorSegment,
  Project,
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
  { index: 2, name: 'A-ANNO-TEXT', color: '#999999', defaultVisible: true, entityCount: 1 },
  { index: 3, name: 'A-GRID-AXIS', color: '#666666', defaultVisible: true, entityCount: 1 },
];

function makeSavedDuct(
  id: string,
  p1: { x: number; y: number },
  p2: { x: number; y: number },
  widthMm: number,
  elevationMm?: number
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
      ...(elevationMm !== undefined ? { elevationMm, elevationRef: 'BOP' } : {}),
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
  const duct = makeSavedDuct('d-self', { x: 0.5, y: 0.2 }, { x: 0.5, y: 0.8 }, 1000);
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
  assert.equal(res.primarySpan.trueGapMm, 2000);
  assert.equal(res.primarySpan.targetKind, 'CAD_WALL');
});

test('buildDuctOuterCasingProfiles computes tight AABB bounds and includes General HVAC runs & plain lines', () => {
  const duct = makeSavedDuct('d-bounds', { x: 0.2, y: 0.3 }, { x: 0.2, y: 0.7 }, 1000);
  const genHvac: MeasurementItem = {
    id: 'gen-hvac',
    projectId: 'p-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.4, y: 0.2 },
      { x: 0.4, y: 0.8 },
    ],
    label: 'SAD 600x400',
    color: '#00E5FF',
    createdAt: 2,
    segmentSpecs: [{ segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400 }],
  };
  const plainLine: MeasurementItem = {
    id: 'gen-plain',
    projectId: 'p-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.7, y: 0.2 },
      { x: 0.7, y: 0.8 },
    ],
    label: 'Glass Partition',
    color: '#00E5FF',
    createdAt: 3,
  };

  const profiles = buildDuctOuterCasingProfiles([duct, genHvac, plainLine], CALIBRATION_10M, 1000, 1000);
  assert.equal(profiles.length, 3);
  assert.equal(profiles[0].isDuctCasing, true);
  assert.equal(profiles[1].isDuctCasing, true);
  assert.equal(profiles[2].isDuctCasing, false);
  assert.equal(profiles[2].edges[0].kind, 'CAD_OBJECT');

  const { bounds } = profiles[0];
  assert.ok(Math.abs(bounds.minX - 0.15) < 1e-4);
  assert.ok(Math.abs(bounds.maxX - 0.25) < 1e-4);
  assert.ok(Math.abs(bounds.minY - 0.3) < 1e-4);
  assert.ok(Math.abs(bounds.maxY - 0.7) < 1e-4);
});

test('ignores noisy CAD text/dim/hatch/grid layers, text bounding boxes, and dense hatch stroke clusters', () => {
  assert.equal(isNoisyCadLayerName('A-ANNO-TEXT'), true);
  assert.equal(isNoisyCadLayerName('M-DIMS'), true);
  assert.equal(isNoisyCadLayerName('A-HATCH-WALL'), true);
  assert.equal(isNoisyCadLayerName('S-GRID-AXIS'), true);
  assert.equal(isNoisyCadLayerName('A-WALL'), false);

  const realWallX = 0.25;
  const noisySegments: PdfVectorSegment[] = [
    // Real exterior wall at x = 0.25 (distance 2000mm from cursor x=0.45)
    { p1: { x: realWallX, y: 0.1 }, p2: { x: realWallX, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
    // Noisy text & grid lines closer to cursor (at x=0.40 and x=0.38)
    { p1: { x: 0.4, y: 0.2 }, p2: { x: 0.4, y: 0.8 }, lengthNorm: 0.6, layerIndex: 2 },
    { p1: { x: 0.38, y: 0.2 }, p2: { x: 0.38, y: 0.8 }, lengthNorm: 0.6, layerIndex: 3 },
    // Short glyph vector stroke sitting inside a CAD text annotation box near x=0.42
    { p1: { x: 0.42, y: 0.495 }, p2: { x: 0.42, y: 0.505 }, lengthNorm: 0.01, layerIndex: 0 },
    // Dense parallel short hatch fill strokes on layer 0 around x=0.35
    { p1: { x: 0.35, y: 0.495 }, p2: { x: 0.36, y: 0.505 }, lengthNorm: 0.014, layerIndex: 0 },
    { p1: { x: 0.352, y: 0.495 }, p2: { x: 0.362, y: 0.505 }, lengthNorm: 0.014, layerIndex: 0 },
    { p1: { x: 0.354, y: 0.495 }, p2: { x: 0.364, y: 0.505 }, lengthNorm: 0.014, layerIndex: 0 },
    { p1: { x: 0.356, y: 0.495 }, p2: { x: 0.366, y: 0.505 }, lengthNorm: 0.014, layerIndex: 0 },
  ];

  const res = resolveClearanceProbe({
    cursorNorm: { x: 0.45, y: 0.5 },
    mode: 'AUTO_PAIR',
    vectorSegments: noisySegments,
    cadTextAnnotations: [{ text: '600x400', x: 0.42, y: 0.5 }],
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(res.primarySpan);
  // Ignores x=0.42 text box, x=0.40 anno, x=0.38 grid, and x=0.35 hatch -> locks onto true wall x=0.25 (2000mm)
  assert.equal(res.primarySpan.trueGapMm, 2000);
  assert.equal(res.primarySpan.targetKind, 'CAD_WALL');
});

test('continuous PICK_SOURCE chains connected CAD wall segments and measures true perp to angled wall', () => {
  const s1 = { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.2, y: 0.5 }, kind: 'CAD_WALL' as const, layerIndex: 0 };
  const s2 = { p1: { x: 0.2, y: 0.5 }, p2: { x: 0.4, y: 0.5 }, kind: 'CAD_WALL' as const, layerIndex: 0 };
  const disjoint = { p1: { x: 0.8, y: 0.1 }, p2: { x: 0.8, y: 0.9 }, kind: 'CAD_WALL' as const, layerIndex: 0 };

  const chain = traceConnectedWallChain(s1, [s1, s2, disjoint], 1);
  assert.equal(chain.length, 2);

  const locked = findClearanceSourceAtPoint({
    cursorNorm: { x: 0.2, y: 0.3 },
    vectorSegments: [
      { p1: s1.p1, p2: s1.p2, lengthNorm: 0.3, layerIndex: 0 },
      { p1: s2.p1, p2: s2.p2, lengthNorm: 0.2, layerIndex: 0 },
      { p1: disjoint.p1, p2: disjoint.p2, lengthNorm: 0.8, layerIndex: 0 },
    ],
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
  });

  assert.ok(locked);
  assert.equal(locked.isContinuousChain, true);
  assert.equal(locked.edges.length, 2);

  // Measure vertically against the second connected horizontal leg of the locked wall chain
  const pickRes = resolveClearanceProbe({
    cursorNorm: { x: 0.35, y: 0.7 },
    mode: 'PICK_SOURCE',
    lockedSource: locked,
    vectorSegments: [],
    layers: LAYERS,
    savedDucts: [],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(pickRes.primarySpan);
  // y=0.70 down/up to connected leg y=0.50 = 2000mm
  assert.equal(pickRes.primarySpan.trueGapMm, 2000);
});

test('3D vertical Z elevation checks detect crossing duct clash, slab headroom clash, and clear vertical passing', () => {
  // Overlapping vertical envelopes: [3000..3400] vs [3200..3600] -> -200mm overlap clash
  const overlap = evaluateVerticalClearance({
    sourceZ: { bopMm: 3000, topMm: 3400, midMm: 3200 },
    targetZ: { bopMm: 3200, topMm: 3600, midMm: 3400 },
    verticalMinMm: 150,
  });
  assert.equal(overlap.isVerticalClash, true);
  assert.equal(overlap.verticalGapMm, -200);
  assert.equal(overlap.reason, 'DUCT_CROSSING_OVERLAP');

  // Sufficient vertical clearance: [2500..2900] vs [3200..3600] -> +300mm pass
  const clearZ = evaluateVerticalClearance({
    sourceZ: { bopMm: 2500, topMm: 2900, midMm: 2700 },
    targetZ: { bopMm: 3200, topMm: 3600, midMm: 3400 },
    verticalMinMm: 150,
  });
  assert.equal(clearZ.isVerticalClash, false);
  assert.equal(clearZ.verticalGapMm, 300);

  // Slab headroom check: top=3900 vs slab=4000 -> +100mm < 150mm => SLAB_CLASH
  const slabClash = evaluateVerticalClearance({
    sourceZ: { bopMm: 3500, topMm: 3900, midMm: 3700 },
    slabElevationMm: 4000,
    verticalMinMm: 150,
  });
  assert.equal(slabClash.isVerticalClash, true);
  assert.equal(slabClash.verticalGapMm, 100);
  assert.equal(slabClash.reason, 'SLAB_CLASH');
});

test('runClearanceAutoAudit scans sides + crossing ducts, detects Z-clashes, and deduplicates saved checks', () => {
  const wallSegs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.1 }, p2: { x: 0.2, y: 0.9 }, lengthNorm: 0.8, layerIndex: 0 },
  ];
  // Horizontal duct crossing vertical duct at (0.4, 0.5) with overlapping BOP elevations!
  const vertDuct = makeSavedDuct('d-v', { x: 0.4, y: 0.2 }, { x: 0.4, y: 0.8 }, 600, 3000);
  const horizDuct = makeSavedDuct('d-h', { x: 0.25, y: 0.5 }, { x: 0.7, y: 0.5 }, 500, 3100);

  const audit1 = runClearanceAutoAudit({
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedMeasurements: [vertDuct, horizDuct],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  assert.ok(audit1.spans.length >= 2);
  assert.ok(audit1.verticalClashCount >= 1);
  assert.ok(audit1.spans.some((s) => s.directionTag === 'VERT' && s.isVerticalClash));

  // Build payloads for all discovered spans and re-run audit -> should yield 0 duplicates!
  const savedAfterAudit: MeasurementItem[] = [
    vertDuct,
    horizDuct,
    ...audit1.spans.map((sp, i) =>
      buildClearanceMeasurementPayload({
        projectId: 'p-1',
        pageIndex: 0,
        span: sp,
        clearanceLaserMode: 'AUTO_PAIR',
        language: 'en',
        preferredStrokeWidth: 2,
        strokeColor: '#22D3EE',
        now: 100 + i,
      })
    ),
  ];

  const audit2 = runClearanceAutoAudit({
    vectorSegments: wallSegs,
    layers: LAYERS,
    savedMeasurements: savedAfterAudit,
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });
  assert.equal(audit2.spans.length, 0);

  // Deduplication helper collapses reversed duplicate spans cleanly
  const deduped = deduplicateClearanceSpans(
    [
      {
        id: 's1',
        p1: { x: 0.2, y: 0.5 },
        p2: { x: 0.3, y: 0.5 },
        sourceKind: 'CAD_WALL',
        targetKind: 'DUCT_OUTER',
        orientation: 'H',
        gapIso: 0.1,
        trueGapMm: 1000,
        formattedText: '1000 mm',
      },
      {
        id: 's2-rev',
        p1: { x: 0.3, y: 0.5 },
        p2: { x: 0.2, y: 0.5 },
        sourceKind: 'DUCT_OUTER',
        targetKind: 'CAD_WALL',
        orientation: 'H',
        gapIso: 0.1,
        trueGapMm: 1000,
        formattedText: '1000 mm',
      },
    ],
    1
  );
  assert.equal(deduped.length, 1);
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
    cursorNorm: { x: 0.5, y: 0.5 },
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

  assert.equal(getImageDataCalls, 4);
  assert.ok(res.primarySpan);
  assert.equal(res.primarySpan.targetKind, 'RASTER_EDGE');
  assert.ok(Math.abs((res.primarySpan.trueGapMm ?? 0) - 1000) <= 55);
});

test('rule presets, Z-CLASH verdicts, and CSV export propagate fixNote & per-gap limits', () => {
  assert.equal(getPresetMinClearanceMm('ACCESS_SIDE', 100), 400);
  assert.equal(resolveEffectiveMinClearanceMm({ rulePreset: 'ACCESS_SIDE' }, 100), 400);
  assert.equal(resolveEffectiveMinClearanceMm({ rulePreset: 'CUSTOM', minClearanceMm: 275 }, 100), 275);

  const zEval = evaluateClearanceStatus(500, 100, 20, true);
  assert.equal(zEval.status, 'CLASH');
  assert.equal(zEval.isVerticalClash, true);

  const visualClash = resolveClearanceBeamVisual(75, 100, 'en');
  assert.equal(visualClash.evaluation.status, 'CLASH');
  assert.ok(visualClash.verdictText?.includes('-25mm'));
  assert.ok(formatClearanceVerdictText(visualClash.evaluation, 'en', true)?.includes('✕'));
  assert.ok(formatClearanceVerdictText(zEval, 'en', true)?.includes('Z-CLASH'));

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
      trueGapMm: 250,
      formattedText: '250 mm',
      rulePreset: 'ACCESS_SIDE',
      minClearanceMm: 400,
      verticalGapMm: -120,
      isVerticalClash: true,
    },
    clearanceLaserMode: 'AUTO_PAIR',
    language: 'en',
    preferredStrokeWidth: 2,
    strokeColor: '#22D3EE',
    fixNote: 'Drop return trunk by 250mm',
    now: 12345,
  });
  assert.equal(item.clearanceMeta?.rulePreset, 'ACCESS_SIDE');
  assert.equal(item.clearanceMeta?.minClearanceMm, 400);
  assert.equal(item.clearanceMeta?.fixNote, 'Drop return trunk by 250mm');

  const proj: Project = {
    id: 'p-1',
    title: 'Clearance Audit',
    sourceType: 'DWG',
    mimeType: 'application/acad',
    pageCount: 1,
    thumbnailDataUrl: '',
    createdAt: 1,
    updatedAt: 1,
  };
  const { csvContent } = buildMeasurementsCsv(
    proj,
    [item],
    { 0: CALIBRATION_10M },
    { 0: { width: 1000, height: 1000 } },
    'mm',
    'en'
  );
  assert.ok(csvContent.includes('Z-CLASH'));
  assert.ok(csvContent.includes('Z -120mm'));
  assert.ok(csvContent.includes('Drop return trunk by 250mm'));
});

test('runClearanceAutoAudit catches columns at 25% station along long ducts and probes ELBOW_ARC centerpoints', () => {
  // Horizontal duct spanning x=0.1..0.8 at y=0.5 (width 500mm => +/-0.025 around y=0.5)
  const longDuct: MeasurementItem = {
    id: 'duct-long-1',
    projectId: 'p-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.5 },
      { x: 0.8, y: 0.5 },
    ],
    label: 'Long Trunk',
    color: '#F59E0B',
    strokeWidth: 2,
    createdAt: 1,
    ductMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 500,
      heightMm: 400,
      mainLineName: 'SA-MAIN',
      events: [],
    },
  };

  // Structural column jutting close near x = 0.275 (25% station along 0.1..0.8), only 50mm away from duct edge y=0.475 -> y=0.470!
  const wallAndColSegs: PdfVectorSegment[] = [
    { p1: { x: 0.05, y: 0.35 }, p2: { x: 0.85, y: 0.35 }, lengthNorm: 0.8, layerIndex: 0 }, // far north wall (1250mm away)
    { p1: { x: 0.24, y: 0.47 }, p2: { x: 0.31, y: 0.47 }, lengthNorm: 0.07, layerIndex: 0 }, // column bottom face (50mm clash!)
  ];

  const audit = runClearanceAutoAudit({
    vectorSegments: wallAndColSegs,
    layers: LAYERS,
    savedMeasurements: [longDuct],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });

  // Should find the 50mm clash at the column near 25% station AND the far north wall gap
  assert.ok(audit.spans.some((s) => (s.trueGapMm ?? 999) <= 60));
  assert.ok(audit.clashCount >= 1);

  // Curved elbow arc duct adjacent to wall
  const elbowDuct: MeasurementItem = {
    id: 'duct-elbow-1',
    projectId: 'p-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.2, y: 0.2 },
      { x: 0.5, y: 0.5 },
    ],
    label: 'Elbow Run',
    color: '#F59E0B',
    strokeWidth: 2,
    createdAt: 2,
    ductMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 300,
      mainLineName: 'SA-ELBOW',
      segmentCurves: [
        {
          segmentIndex: 0,
          kind: 'ELBOW_ARC',
          apex: { x: 0.412, y: 0.288 },
        },
      ],
      events: [],
    },
  };
  const elbowAudit = runClearanceAutoAudit({
    vectorSegments: [
      { p1: { x: 0.1, y: 0.1 }, p2: { x: 0.8, y: 0.1 }, lengthNorm: 0.7, layerIndex: 0 },
      { p1: { x: 0.65, y: 0.1 }, p2: { x: 0.65, y: 0.8 }, lengthNorm: 0.7, layerIndex: 0 },
    ],
    layers: LAYERS,
    savedMeasurements: [elbowDuct],
    calibration: CALIBRATION_10M,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    displayUnit: 'mm',
    language: 'en',
  });
  assert.ok(elbowAudit.spans.length >= 1);

  // Beam visual passes vertical Z-clash & normalizes limits
  const zVisual = resolveClearanceBeamVisual(450, 100, 'en', true, -60);
  assert.equal(zVisual.evaluation.status, 'CLASH');
  assert.ok(zVisual.verdictText?.includes('Z-CLASH'));
  assert.ok(zVisual.verdictText?.includes('-60mm'));
});

