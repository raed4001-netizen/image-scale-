import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  CadCurvePrimitive,
  CadDetectedShape,
  CadTextAnnotation,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';
import {
  classifyLayerByName,
  classifyLayersByName,
  classifyLayersWithGeometry,
  classifyLayerWithGeometry,
  combineNameAndGeometryScores,
  extractLayerGeometryMetricsMap,
  layerCategoryToProjectRole,
  normalizeArabicLayerText,
  scoreLayerGeometry,
  tokenizeLayerName,
} from './layerClassifier';

test('normalizeArabicLayerText strips diacritics and normalizes alef/teh/yeh forms', () => {
  assert.equal(normalizeArabicLayerText('أَبْوَابٌ وَإِطَار'), 'ابواب واطار');
  assert.equal(normalizeArabicLayerText('دَكتُ التَغذِيَةُ'), 'دكت التغذيه');
  assert.equal(normalizeArabicLayerText('مَجْرَى مَرِنٌ'), 'مجري مرن');
});

test('tokenizeLayerName splits separators and CamelCase consistently', () => {
  const res = tokenizeLayerName('SupplyAirDuct_Main-01');
  assert.deepEqual(res.tokens, ['SUPPLY', 'AIR', 'DUCT', 'MAIN', '01']);

  const arRes = tokenizeLayerName('دكت_التغذية/الرئيسي');
  assert.deepEqual(arRes.tokens, ['دكت', 'التغذيه', 'الرييسي']);
});

test('classifies US National CAD Standard (NCS) HVAC and non-HVAC layers accurately', () => {
  const cases: Array<[string, ReturnType<typeof classifyLayerByName>['type'], number]> = [
    ['M-HVAC-DUCT', 'Duct', 0.85],
    ['M-SA-DUCT', 'Duct', 0.85],
    ['M-RA', 'Duct', 0.8],
    ['M-EA-DUCT', 'Duct', 0.85],
    ['M-DUCT-FITT', 'Fittings', 0.85],
    ['M-HVAC-DAMP', 'Fittings', 0.85],
    ['M-HVAC-DFLX', 'Flex', 0.85],
    ['M-SA-FLEX', 'Flex', 0.85],
    ['M-HVAC-CDFF', 'Diffuser/Equipment', 0.85],
    ['M-HVAC-EQPM', 'Diffuser/Equipment', 0.85],
    ['M-SA-TEXT', 'Ignore', 0.85],
    ['M-DUCT-DIM', 'Ignore', 0.85],
    ['M-DUCT-TAG', 'Ignore', 0.85],
    ['A-WALL', 'Ignore', 0.85],
    ['P-PIPE', 'Ignore', 0.85],
    ['E-POWR', 'Ignore', 0.85],
    ['M-CHW-PIPE', 'Ignore', 0.85],
    ['DEFPOINTS', 'Ignore', 0.85],
    ['0', 'Ignore', 0.85],
  ];

  for (const [layerName, expectedType, minConfidence] of cases) {
    const result = classifyLayerByName(layerName);
    assert.equal(
      result.type,
      expectedType,
      `Expected ${layerName} -> ${expectedType}, got ${result.type} (${result.reason})`
    );
    assert.ok(
      result.confidence >= minConfidence && result.confidence <= 1,
      `Expected ${layerName} confidence >= ${minConfidence}, got ${result.confidence}`
    );
  }
});

test('classifies common English CAD layer abbreviations and CamelCase names', () => {
  assert.equal(classifyLayerByName('SupplyAirDuct').type, 'Duct');
  assert.equal(classifyLayerByName('Return_Ductwork').type, 'Duct');
  assert.equal(classifyLayerByName('ExhaustAir_Main').type, 'Duct');
  assert.equal(classifyLayerByName('DuctElbows').type, 'Fittings');
  assert.equal(classifyLayerByName('VolumeDampers').type, 'Fittings');
  assert.equal(classifyLayerByName('Fire_Damper').type, 'Fittings');
  assert.equal(classifyLayerByName('FlexibleDuct').type, 'Flex');
  assert.equal(classifyLayerByName('DiffusersGrilles').type, 'Diffuser/Equipment');
  assert.equal(classifyLayerByName('AHU_Units').type, 'Diffuser/Equipment');
  assert.equal(classifyLayerByName('ChilledWaterPipe').type, 'Ignore');
  assert.equal(classifyLayerByName('Fire_Sprinkler').type, 'Ignore');
  assert.equal(classifyLayerByName('Arch_Doors').type, 'Ignore');
  assert.equal(classifyLayerByName('TitleBlock_Tag').type, 'Ignore');
});

test('classifies common Arabic HVAC and architectural layer names', () => {
  assert.equal(classifyLayerByName('دكت التغذية').type, 'Duct');
  assert.equal(classifyLayerByName('مجاري الهواء الراجع').type, 'Duct');
  assert.equal(classifyLayerByName('دكت_مرن').type, 'Flex');
  assert.equal(classifyLayerByName('فلكس').type, 'Flex');
  assert.equal(classifyLayerByName('كيعان وقطع').type, 'Fittings');
  assert.equal(classifyLayerByName('دمبر حريق').type, 'Fittings');
  assert.equal(classifyLayerByName('مخمد حريق').type, 'Fittings');
  assert.equal(classifyLayerByName('مخارج هواء دفيوزر').type, 'Diffuser/Equipment');
  assert.equal(classifyLayerByName('وحدات مناولة الهواء').type, 'Diffuser/Equipment');
  assert.equal(classifyLayerByName('حوائط معماري').type, 'Ignore');
  assert.equal(classifyLayerByName('مواسير صرف').type, 'Ignore');
  assert.equal(classifyLayerByName('رشاشات حريق').type, 'Ignore');
  assert.equal(classifyLayerByName('أبعاد وكتابات').type, 'Ignore');

  const arResult = classifyLayerByName('دكت التغذية');
  assert.equal(arResult.source, 'AR');
});

test('respects disambiguation precedence and low-confidence unknown fallback', () => {
  const textOnDuct = classifyLayerByName('M-SA-TEXT');
  assert.equal(textOnDuct.type, 'Ignore');
  assert.ok(textOnDuct.scores.Ignore >= 0.9);
  assert.ok(textOnDuct.scores.Duct <= 0.25);

  const flexOnDuct = classifyLayerByName('M-DUCT-FLEX');
  assert.equal(flexOnDuct.type, 'Flex');

  const fittingOnDuct = classifyLayerByName('M-SA-DUCT-ELBOW');
  assert.equal(fittingOnDuct.type, 'Fittings');

  const unknown = classifyLayerByName('USR-102');
  assert.equal(unknown.type, 'Ignore');
  assert.equal(unknown.source, 'UNKNOWN');
  assert.ok(unknown.confidence < 0.4, `Expected low confidence for unknown layer, got ${unknown.confidence}`);

  const empty = classifyLayerByName('   ');
  assert.equal(empty.type, 'Ignore');
  assert.equal(empty.source, 'UNKNOWN');
});

test('classifyLayersByName and layerCategoryToProjectRole map batch layers cleanly', () => {
  const results = classifyLayersByName([
    { index: 1, name: 'M-SA-DUCT' },
    { index: 2, name: 'M-DUCT-FITT' },
    { index: 3, name: 'M-DUCT-FLEX' },
    { index: 4, name: 'M-SA-DIFF' },
    { index: 5, name: 'A-WALL' },
  ]);

  assert.equal(results.length, 5);
  assert.equal(results[0].layerIndex, 1);
  assert.equal(layerCategoryToProjectRole(results[0].type), 'DUCT');
  assert.equal(layerCategoryToProjectRole(results[1].type), 'DUCT');
  assert.equal(layerCategoryToProjectRole(results[2].type), 'FLEX');
  assert.equal(layerCategoryToProjectRole(results[3].type), 'DIFFUSER');
  assert.equal(layerCategoryToProjectRole(results[4].type), 'IGNORE');
});

// =============================================================================
// PART 2 TESTS: Geometry scoring (concentric arcs, parallel duct lines, fusion)
// =============================================================================

function makeCalibration(pageHeightMm = 12000, aspect = 1.5): PageCalibration {
  return {
    id: 'test:0',
    projectId: 'test',
    pageIndex: 0,
    p1: { x: 0.1, y: 0 },
    p2: { x: 0.1, y: 1 },
    realLength: pageHeightMm,
    unit: 'mm',
    pageWidthPx: Math.round(1000 * aspect),
    pageHeightPx: 1000,
    updatedAt: 0,
  };
}

function makeParallelDuctCorridor(
  layerIndex: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  widthIso: number,
  aspect: number
): PdfVectorSegment[] {
  const dxIso = (x2 - x1) * aspect;
  const dyIso = y2 - y1;
  const len = Math.hypot(dxIso, dyIso);
  const nxIso = -dyIso / len;
  const nyIso = dxIso / len;
  const halfW = widthIso * 0.5;
  const ox = (nxIso * halfW) / aspect;
  const oy = nyIso * halfW;

  const s1p1 = { x: x1 + ox, y: y1 + oy };
  const s1p2 = { x: x2 + ox, y: y2 + oy };
  const s2p1 = { x: x1 - ox, y: y1 - oy };
  const s2p2 = { x: x2 - ox, y: y2 - oy };

  return [
    {
      p1: s1p1,
      p2: s1p2,
      lengthNorm: Math.hypot(s1p2.x - s1p1.x, s1p2.y - s1p1.y),
      layerIndex,
    },
    {
      p1: s2p1,
      p2: s2p2,
      lengthNorm: Math.hypot(s2p2.x - s2p1.x, s2p2.y - s2p1.y),
      layerIndex,
    },
  ];
}

function makeConcentricElbowArcPair(
  layerIndex: number,
  cx: number,
  cy: number,
  rInnerIso: number,
  widthIso: number,
  startAngle: number,
  endAngle: number,
  aspect: number
): CadCurvePrimitive[] {
  const rOuterIso = rInnerIso + widthIso;
  return [
    {
      kind: 'ARC',
      cx,
      cy,
      rx: rInnerIso / aspect,
      ry: rInnerIso,
      startAngle,
      endAngle,
      layerIndex,
    },
    {
      kind: 'ARC',
      cx,
      cy,
      rx: rOuterIso / aspect,
      ry: rOuterIso,
      startAngle,
      endAngle,
      layerIndex,
    },
  ];
}

test('Part 2: rescues cryptic unknown layer with parallel duct walls and concentric elbow arcs as Duct', () => {
  const aspect = 1.5;
  const cal = makeCalibration(12000, aspect); // 1.0 iso = 12,000 mm -> 400mm = 0.03333 iso
  const widthIso = 400 / 12000;

  const segments: PdfVectorSegment[] = [
    ...makeParallelDuctCorridor(10, 0.1, 0.3, 0.5, 0.3, widthIso, aspect),
    ...makeParallelDuctCorridor(10, 0.55, 0.36, 0.55, 0.72, widthIso, aspect),
  ];
  const curves: CadCurvePrimitive[] = [
    ...makeConcentricElbowArcPair(10, 0.5, 0.36, 0.03, widthIso, 0, Math.PI / 2, aspect),
  ];

  const result = classifyLayerWithGeometry(
    { index: 10, name: 'USR-102' },
    { segments, curves, calibration: cal }
  );

  assert.equal(result.type, 'Duct');
  assert.ok(result.confidence >= 0.75, `Expected high fused confidence, got ${result.confidence}`);
  assert.equal(result.geometryMetrics?.parallelPairCount, 2);
  assert.equal(result.geometryMetrics?.concentricArcPairCount, 1);
  assert.ok(
    result.geometryMetrics?.medianParallelWidthMm !== undefined &&
      Math.abs(result.geometryMetrics.medianParallelWidthMm - 400) <= 15
  );
  assert.ok(
    result.geometryMetrics?.medianConcentricGapMm !== undefined &&
      Math.abs(result.geometryMetrics.medianConcentricGapMm - 400) <= 15
  );
});

test('Part 2: classifies dedicated concentric-arc elbow layer without straight trunks as Fittings', () => {
  const aspect = 1.4;
  const cal = makeCalibration(10000, aspect);
  const widthIso = 350 / 10000;

  const curves: CadCurvePrimitive[] = [
    ...makeConcentricElbowArcPair(20, 0.2, 0.25, 0.025, widthIso, 0, Math.PI / 2, aspect),
    ...makeConcentricElbowArcPair(20, 0.6, 0.45, 0.03, widthIso, Math.PI / 2, Math.PI, aspect),
  ];

  const result = classifyLayerWithGeometry(
    { index: 20, name: 'BLK-07' },
    { segments: [], curves, calibration: cal }
  );

  assert.equal(result.type, 'Fittings');
  assert.ok(result.confidence >= 0.65);
  assert.equal(result.geometryMetrics?.concentricArcPairCount, 2);
  assert.ok((result.geometryScores?.Fittings ?? 0) > (result.geometryScores?.Duct ?? 0));
});

test('Part 2: rejects non-overlapping or invalid-ratio arc pairs from concentric elbow count', () => {
  const aspect = 1.0;
  const curves: CadCurvePrimitive[] = [
    // Same center & delta-r, but 180 degrees apart -> should NOT pair as one elbow
    {
      kind: 'ARC',
      cx: 0.5,
      cy: 0.5,
      rx: 0.03,
      ry: 0.03,
      startAngle: 0,
      endAngle: Math.PI / 2,
      layerIndex: 30,
    },
    {
      kind: 'ARC',
      cx: 0.5,
      cy: 0.5,
      rx: 0.05,
      ry: 0.05,
      startAngle: Math.PI,
      endAngle: (Math.PI * 3) / 2,
      layerIndex: 30,
    },
  ];

  const metricsMap = extractLayerGeometryMetricsMap({ curves, aspectRatio: aspect });
  const m = metricsMap.get(30);
  assert.equal(m?.concentricArcPairCount, 0);
});

test('Part 2: keeps A-WALL as Ignore even with parallel double-line walls, and rejects hatch stacks', () => {
  const aspect = 1.5;
  const cal = makeCalibration(12000, aspect);
  const wallWidthIso = 200 / 12000;

  // Double-line walls on A-WALL
  const archWallSegs: PdfVectorSegment[] = [
    ...makeParallelDuctCorridor(40, 0.1, 0.1, 0.9, 0.1, wallWidthIso, aspect),
    ...makeParallelDuctCorridor(40, 0.1, 0.9, 0.9, 0.9, wallWidthIso, aspect),
  ];

  const archResult = classifyLayerWithGeometry(
    { index: 40, name: 'A-WALL' },
    { segments: archWallSegs, calibration: cal }
  );
  assert.equal(archResult.type, 'Ignore');
  assert.ok(archResult.confidence >= 0.65);

  // Periodic hatch stack (7 evenly spaced parallel lines) on unknown layer PAT-01
  const hatchSegs: PdfVectorSegment[] = [];
  const spacing = 0.012;
  for (let i = 0; i < 7; i++) {
    const y = 0.2 + i * spacing;
    hatchSegs.push({
      p1: { x: 0.2, y },
      p2: { x: 0.45, y },
      lengthNorm: 0.25,
      layerIndex: 41,
    });
  }
  const hatchResult = classifyLayerWithGeometry(
    { index: 41, name: 'PAT-01' },
    { segments: hatchSegs, calibration: cal }
  );
  assert.equal(hatchResult.type, 'Ignore');
  assert.ok((hatchResult.geometryMetrics?.periodicHatchStackCount ?? 0) >= 2);
});

test('Part 2: works cleanly without calibration using aspectRatio + normalized coordinates', () => {
  const aspect = 1.6;
  const widthIso = 0.024;
  const segments = makeParallelDuctCorridor(50, 0.15, 0.4, 0.65, 0.4, widthIso, aspect);
  const curves = makeConcentricElbowArcPair(50, 0.65, 0.43, 0.02, widthIso, 0, Math.PI / 2, aspect);

  const result = classifyLayerWithGeometry(
    { index: 50, name: 'LYR-08' },
    { segments, curves, aspectRatio: aspect }
  );
  assert.equal(result.type, 'Duct');
  assert.ok(result.confidence >= 0.72);
});

test('Part 2: batch classifyLayersWithGeometry classifies full multi-layer MEP drawing accurately', () => {
  const aspect = 1.5;
  const cal = makeCalibration(12000, aspect);
  const ductW = 450 / 12000;

  const layers = [
    { index: 1, name: 'A-WALL' },
    { index: 2, name: 'M-SA-DUCT' },
    { index: 3, name: 'UNKNOWN-03' }, // unlabelled supply/return duct with elbow
    { index: 4, name: 'UNKNOWN-04' }, // unlabelled fittings-only concentric arcs
    { index: 5, name: 'UNKNOWN-05' }, // unlabelled flex corrugated chain
    { index: 6, name: 'UNKNOWN-06' }, // unlabelled diffusers (squares + X-crosses)
    { index: 7, name: 'UNKNOWN-07' }, // unlabelled annotation text layer
  ];

  // Layer 1: double-line arch walls
  const segs1 = makeParallelDuctCorridor(1, 0.05, 0.05, 0.95, 0.05, 200 / 12000, aspect);
  // Layer 2: named duct layer + corridors
  const segs2 = makeParallelDuctCorridor(2, 0.1, 0.25, 0.6, 0.25, ductW, aspect);
  // Layer 3: unnamed duct + elbow arcs
  const segs3 = makeParallelDuctCorridor(3, 0.1, 0.5, 0.5, 0.5, ductW, aspect);
  const curves3 = makeConcentricElbowArcPair(3, 0.5, 0.535, 0.03, ductW, 0, Math.PI / 2, aspect);
  // Layer 4: unnamed fittings-only concentric arcs
  const curves4 = makeConcentricElbowArcPair(4, 0.7, 0.5, 0.025, ductW, 0, Math.PI / 2, aspect);
  // Layer 5: unnamed flex tiny zigzag segments
  const segs5: PdfVectorSegment[] = [];
  for (let i = 0; i < 16; i++) {
    const x1 = 0.2 + i * 0.0022;
    const y1 = 0.75 + (i % 2 === 0 ? -0.002 : 0.002);
    const x2 = 0.2 + (i + 1) * 0.0022;
    const y2 = 0.75 + (i % 2 === 0 ? 0.002 : -0.002);
    segs5.push({ p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 }, lengthNorm: 0.004, layerIndex: 5 });
  }
  // Layer 6: unnamed square X-diffusers
  const shapes6: CadDetectedShape[] = [
    {
      id: 'd1',
      kind: 'POLYGON',
      closed: true,
      points: [
        { x: 0.3, y: 0.8 },
        { x: 0.33, y: 0.8 },
        { x: 0.33, y: 0.845 },
        { x: 0.3, y: 0.845 },
      ],
      totalLengthNorm: 0.15,
      layerIndex: 6,
      minX: 0.3,
      minY: 0.8,
      maxX: 0.33,
      maxY: 0.845,
    },
  ];
  const segs6: PdfVectorSegment[] = [
    { p1: { x: 0.3, y: 0.8 }, p2: { x: 0.33, y: 0.845 }, lengthNorm: 0.054, layerIndex: 6 },
    { p1: { x: 0.33, y: 0.8 }, p2: { x: 0.3, y: 0.845 }, lengthNorm: 0.054, layerIndex: 6 },
  ];
  // Layer 7: unnamed text annotations only
  const texts7: CadTextAnnotation[] = [
    { text: '400x300', x: 0.2, y: 0.2, layerIndex: 7 },
    { text: '600 CFM', x: 0.3, y: 0.2, layerIndex: 7 },
    { text: 'BOP +3200', x: 0.4, y: 0.2, layerIndex: 7 },
  ];

  const results = classifyLayersWithGeometry(layers, {
    segments: [...segs1, ...segs2, ...segs3, ...segs5, ...segs6],
    curves: [...curves3, ...curves4],
    shapes: shapes6,
    textAnnotations: texts7,
    calibration: cal,
  });

  const byName = new Map(results.map((r) => [r.layerName, r]));
  assert.equal(byName.get('A-WALL')?.type, 'Ignore');
  assert.equal(byName.get('M-SA-DUCT')?.type, 'Duct');
  assert.equal(byName.get('UNKNOWN-03')?.type, 'Duct');
  assert.equal(byName.get('UNKNOWN-04')?.type, 'Fittings');
  assert.equal(byName.get('UNKNOWN-05')?.type, 'Flex');
  assert.equal(byName.get('UNKNOWN-06')?.type, 'Diffuser/Equipment');
  assert.equal(byName.get('UNKNOWN-07')?.type, 'Ignore');
});

test('Part 2: combineNameAndGeometryScores preserves name classification when geometryConfidence is 0', () => {
  const nameOnly = classifyLayerByName('M-SA-DUCT', 1);
  const emptyGeom = scoreLayerGeometry(undefined);
  const combined = combineNameAndGeometryScores(nameOnly, emptyGeom);
  assert.equal(combined.type, 'Duct');
  assert.equal(combined.confidence, nameOnly.confidence);
  assert.equal(combined.geometryConfidence, 0);
});

