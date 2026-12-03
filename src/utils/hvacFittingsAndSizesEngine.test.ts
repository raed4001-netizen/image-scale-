import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFullHvacBomCsv,
  computeDuctSizeSchedule,
  detectDuctFittings,
  findMatchingSymbolsAcrossDrawing,
  getSmacnaGaugeLabel,
  parseDuctSizeTag,
} from './hvacFittingsAndSizesEngine';
import {
  CadCurvePrimitive,
  CadGpuBlockInstances,
  CadLayerInfo,
  CadTextAnnotation,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';
import { computeDuctBuySummary } from './hvacDuctTakeoff';

describe('hvacFittingsAndSizesEngine', () => {
  it('parses rectangular & round HVAC duct tags and SMACNA GI sheet gauges accurately', () => {
    const r1 = parseDuctSizeTag('600x400 mm');
    assert.ok(r1);
    assert.equal(r1.sizeKey, '600×400 mm');
    assert.equal(r1.shape, 'RECTANGULAR');
    assert.equal(r1.widthMm, 600);
    assert.equal(r1.heightMm, 400);
    assert.ok(Math.abs(r1.perimeterMeters - 2.0) < 1e-6);

    const r2 = parseDuctSizeTag('SAD 450/300');
    assert.ok(r2);
    assert.equal(r2.sizeKey, '450×300 mm');
    assert.ok(Math.abs(r2.perimeterMeters - 1.5) < 1e-6);

    const r3 = parseDuctSizeTag('24"x12"');
    assert.ok(r3);
    assert.equal(r3.widthMm, 610);
    assert.equal(r3.heightMm, 305);

    const rnd = parseDuctSizeTag('Ø250');
    assert.ok(rnd);
    assert.equal(rnd.sizeKey, 'Ø250 mm');
    assert.equal(rnd.shape, 'ROUND');
    assert.ok(Math.abs(rnd.perimeterMeters - Math.PI * 0.25) < 1e-5);

    assert.equal(parseDuctSizeTag('1:100'), null);
    assert.equal(parseDuctSizeTag('Room 101'), null);
    assert.equal(parseDuctSizeTag('FD3080'), null);
    assert.equal(parseDuctSizeTag('VCD300'), null);
    assert.equal(parseDuctSizeTag('SD3426'), null);
    assert.equal(parseDuctSizeTag('D=315')?.sizeKey, 'Ø315 mm');
    assert.equal(parseDuctSizeTag('DIA 400')?.sizeKey, 'Ø400 mm');

    assert.equal(getSmacnaGaugeLabel(250), '26 Ga');
    assert.equal(getSmacnaGaugeLabel(600), '24 Ga');
    assert.equal(getSmacnaGaugeLabel(1000), '22 Ga');
    assert.equal(getSmacnaGaugeLabel(1600), '20 Ga');
  });

  it('matches duct size tags to runs and computes calibrated m² GI sheet area & buy sticks', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply Air-1', color: '#38BDF8', defaultVisible: true, entityCount: 4 },
      { index: 2, name: 'M-Exhaust Air-1', color: '#FB7185', defaultVisible: true, entityCount: 2 },
    ];
    // Calibration: full height (1000px) = 10 meters (aspect = 1.0)
    const calibration: PageCalibration = {
      id: 'p1:0',
      projectId: 'p1',
      pageIndex: 0,
      p1: { x: 0.1, y: 0.0 },
      p2: { x: 0.1, y: 1.0 },
      realLength: 10,
      unit: 'm',
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      updatedAt: 1,
    };

    // Double-wall supply duct (two 0.5-norm = 5m walls => net 5m) near "600x400" tag
    // Plus single-line exhaust branch (0.3-norm = 3m) near "Ø250" tag
    const vectorSegments: PdfVectorSegment[] = [
      { p1: { x: 0.1, y: 0.3 }, p2: { x: 0.6, y: 0.3 }, lengthNorm: 0.5, layerIndex: 1 },
      { p1: { x: 0.1, y: 0.32 }, p2: { x: 0.6, y: 0.32 }, lengthNorm: 0.5, layerIndex: 1 },
      { p1: { x: 0.2, y: 0.7 }, p2: { x: 0.5, y: 0.7 }, lengthNorm: 0.3, layerIndex: 2 },
    ];
    const textAnnotations: CadTextAnnotation[] = [
      { text: '600x400', x: 0.35, y: 0.29, layerIndex: 1 },
      { text: 'Ø250', x: 0.35, y: 0.69, layerIndex: 2 },
    ];

    const summary = computeDuctSizeSchedule({
      layers,
      vectorSegments,
      textAnnotations,
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration,
      displayUnit: 'm',
      language: 'en',
      wallMode: 'AUTO',
      wastePercent: 10,
      stickLengthMeters: 1.5,
      includeAllLayers: false,
    });

    assert.equal(summary.rows.length, 2);
    const supRow = summary.rows.find((r) => r.sizeKey === '600×400 mm');
    assert.ok(supRow);
    assert.equal(supRow.system, 'SUPPLY');
    assert.equal(supRow.gaugeLabel, '24 Ga');
    assert.ok(Math.abs(supRow.netLengthInUnit - 5.0) < 0.05);
    assert.ok(Math.abs(supRow.buyLengthInUnit - 5.5) < 0.05);
    // Perimeter = 2 * (0.6 + 0.4) = 2.0m; GI Sheet Area = 2.0 * 5.5 = 11.0 m²
    assert.ok(Math.abs(supRow.surfaceAreaSqM - 11.0) < 0.1);

    // Filter to EXHAUST only
    const exhOnly = computeDuctSizeSchedule({
      layers,
      vectorSegments,
      textAnnotations,
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration,
      displayUnit: 'm',
      language: 'en',
      wallMode: 'AUTO',
      wastePercent: 0,
      stickLengthMeters: 1.5,
      includeAllLayers: false,
      systemFilter: 'EXHAUST',
    });
    assert.equal(exhOnly.rows.length, 1);
    assert.equal(exhOnly.rows[0].sizeKey, 'Ø250 mm');
    assert.equal(exhOnly.rows[0].gaugeLabel, '26 Ga');
  });

  it('detects CAD block fittings, arc elbows, tee junctions, end caps, and deduplicates cleanly', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-HVAC-SUPPLY', color: '#38BDF8', defaultVisible: true, entityCount: 20 },
    ];
    const blockInstances: CadGpuBlockInstances = {
      templates: [
        { name: 'VCD_DAMPER', lineStartSeg: 0, lineSegCount: 1, fillStartTri: 0, fillTriCount: 0 },
        { name: 'SAD_DIFFUSER_600', lineStartSeg: 1, lineSegCount: 1, fillStartTri: 0, fillTriCount: 0 },
      ],
      templateLineCoords: new Float32Array([0, 0, 0.01, 0, 0, 0, 0.01, 0.01]),
      templateLineColors: new Uint8Array(8),
      templateFillCoords: new Float32Array(0),
      templateFillColors: new Uint8Array(0),
      instanceMatrices: new Float32Array([
        1, 0, 0, 1, 0.25, 0.25, // Damper at (0.25, 0.25)
        1, 0, 0, 1, 0.75, 0.25, // Diffuser at (0.75, 0.25)
      ]),
      instanceTemplateIdx: new Uint16Array([0, 1]),
      instanceLayerIdx: new Uint16Array([1, 1]),
      instanceColors: new Uint8Array(8),
      instanceCount: 2,
    };

    const curvePrimitives: CadCurvePrimitive[] = [
      // 90° elbow arc
      { kind: 'ARC', cx: 0.4, cy: 0.4, rx: 0.015, ry: 0.015, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      // 45° elbow arc
      { kind: 'ARC', cx: 0.55, cy: 0.4, rx: 0.015, ry: 0.015, startAngle: 0, endAngle: Math.PI / 4, layerIndex: 1 },
    ];

    // 3-way Tee junction at (0.3, 0.6) + End cap bridging parallel walls at x=0.8
    const vectorSegments: PdfVectorSegment[] = [
      { p1: { x: 0.2, y: 0.6 }, p2: { x: 0.3, y: 0.6 }, lengthNorm: 0.1, layerIndex: 1 },
      { p1: { x: 0.3, y: 0.6 }, p2: { x: 0.4, y: 0.6 }, lengthNorm: 0.1, layerIndex: 1 },
      { p1: { x: 0.3, y: 0.6 }, p2: { x: 0.3, y: 0.7 }, lengthNorm: 0.1, layerIndex: 1 },
      // End Cap
      { p1: { x: 0.7, y: 0.65 }, p2: { x: 0.8, y: 0.65 }, lengthNorm: 0.1, layerIndex: 1 },
      { p1: { x: 0.7, y: 0.665 }, p2: { x: 0.8, y: 0.665 }, lengthNorm: 0.1, layerIndex: 1 },
      { p1: { x: 0.8, y: 0.65 }, p2: { x: 0.8, y: 0.665 }, lengthNorm: 0.015, layerIndex: 1 },
    ];

    const res = detectDuctFittings({
      layers,
      vectorSegments,
      curvePrimitives,
      blockInstances,
      textAnnotations: [{ text: '600x400', x: 0.26, y: 0.26, layerIndex: 1 }],
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      language: 'en',
    });

    const kinds = new Set(res.fittings.map((f) => f.kind));
    assert.ok(kinds.has('DAMPER'));
    assert.ok(kinds.has('DIFFUSER'));
    assert.ok(kinds.has('ELBOW_90'));
    assert.ok(kinds.has('ELBOW_45'));
    assert.ok(kinds.has('TEE'));
    assert.ok(kinds.has('END_CAP'));

    const damper = res.fittings.find((f) => f.kind === 'DAMPER');
    assert.equal(damper?.sizeTag, '600×400 mm');
  });

  it('finds all matching symbols across drawing for both CAD blocks and exploded vector clusters', () => {
    // Part 1: CAD block instances
    const blk: CadGpuBlockInstances = {
      templates: [
        { name: 'VAV_BOX_400', lineStartSeg: 0, lineSegCount: 1, fillStartTri: 0, fillTriCount: 0 },
        { name: 'DIFFUSER_SQ', lineStartSeg: 1, lineSegCount: 1, fillStartTri: 0, fillTriCount: 0 },
      ],
      templateLineCoords: new Float32Array([0, 0, 0.01, 0, 0, 0, 0.01, 0.01]),
      templateLineColors: new Uint8Array(8),
      templateFillCoords: new Float32Array(0),
      templateFillColors: new Uint8Array(0),
      instanceMatrices: new Float32Array([
        1, 0, 0, 1, 0.2, 0.2, // VAV 1
        1, 0, 0, 1, 0.5, 0.2, // VAV 2
        1, 0, 0, 1, 0.8, 0.2, // VAV 3
        1, 0, 0, 1, 0.3, 0.7, // Diffuser 1
      ]),
      instanceTemplateIdx: new Uint16Array([0, 0, 0, 1]),
      instanceLayerIdx: new Uint16Array([1, 1, 1, 1]),
      instanceColors: new Uint8Array(16),
      instanceCount: 4,
    };

    const blockMatch = findMatchingSymbolsAcrossDrawing({
      seedPoint: { x: 0.205, y: 0.2 },
      aspectRatio: 1.0,
      vectorSegments: [],
      blockInstances: blk,
    });
    assert.ok(blockMatch);
    assert.equal(blockMatch.source, 'CAD_BLOCK');
    assert.equal(blockMatch.signatureLabel, 'VAV_BOX_400');
    assert.equal(blockMatch.matches.length, 3);

    // Part 2: Exploded cross/square symbols in vector segments (no blocks)
    const makeSquare = (cx: number, cy: number): PdfVectorSegment[] => {
      const r = 0.008;
      return [
        { p1: { x: cx - r, y: cy - r }, p2: { x: cx + r, y: cy - r }, lengthNorm: r * 2, layerIndex: 2 },
        { p1: { x: cx + r, y: cy - r }, p2: { x: cx + r, y: cy + r }, lengthNorm: r * 2, layerIndex: 2 },
        { p1: { x: cx + r, y: cy + r }, p2: { x: cx - r, y: cy + r }, lengthNorm: r * 2, layerIndex: 2 },
        { p1: { x: cx - r, y: cy + r }, p2: { x: cx - r, y: cy - r }, lengthNorm: r * 2, layerIndex: 2 },
        { p1: { x: cx - r, y: cy - r }, p2: { x: cx + r, y: cy + r }, lengthNorm: r * 2.8, layerIndex: 2 },
      ];
    };
    const explodedSegs = [
      ...makeSquare(0.15, 0.5),
      ...makeSquare(0.45, 0.5),
      ...makeSquare(0.75, 0.5),
    ];

    const vecMatch = findMatchingSymbolsAcrossDrawing({
      seedPoint: { x: 0.15, y: 0.5 },
      aspectRatio: 1.0,
      vectorSegments: explodedSegs,
    });
    assert.ok(vecMatch);
    assert.equal(vecMatch.source, 'VECTOR_SIGNATURE');
    assert.equal(vecMatch.matches.length, 3);
  });

  it('builds combined HVAC BOM CSV containing layers, sizes m², and fittings schedule', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 2 },
    ];
    const vectorSegments: PdfVectorSegment[] = [
      { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.5, y: 0.2 }, lengthNorm: 0.4, layerIndex: 1 },
    ];
    const layerSummary = computeDuctBuySummary({
      layers,
      vectorSegments,
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration: undefined,
      displayUnit: 'm',
      language: 'en',
      wallMode: 'AUTO',
      wastePercent: 10,
      stickLengthMeters: 1.2,
      includeAllLayers: false,
    });
    const sizeSummary = computeDuctSizeSchedule({
      layers,
      vectorSegments,
      textAnnotations: [{ text: '500x300', x: 0.3, y: 0.2, layerIndex: 1 }],
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration: undefined,
      displayUnit: 'm',
      language: 'en',
      wallMode: 'AUTO',
      wastePercent: 10,
      stickLengthMeters: 1.2,
      includeAllLayers: false,
    });
    const fittingSummary = detectDuctFittings({
      layers,
      vectorSegments,
      textAnnotations: [{ text: 'VCD', x: 0.35, y: 0.2, layerIndex: 1 }],
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      language: 'en',
    });

    const csv = buildFullHvacBomCsv({
      projectTitle: 'Tower HVAC',
      language: 'en',
      layerSummary,
      sizeSummary,
      fittingSummary,
    });
    assert.ok(csv.csvContent.includes('DUCT LENGTHS BY LAYER'));
    assert.ok(csv.csvContent.includes('DUCT SCHEDULE BY SIZE'));
    assert.ok(csv.csvContent.includes('DUCT FITTINGS & EQUIPMENT SCHEDULE'));
    assert.ok(csv.csvContent.includes('500×300 mm'));
    assert.ok(csv.csvContent.includes('Damper (VCD/FD)'));
  });

  it('recognizes and separates 30°, 45°, and 60° elbows from CAD arcs and mitered bends', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 4 },
    ];
    const curves: CadCurvePrimitive[] = [
      // 30° arc
      { kind: 'ARC', cx: 0.2, cy: 0.2, rx: 0.02, ry: 0.02, startAngle: 0, endAngle: (30 * Math.PI) / 180, layerIndex: 1 },
      // 60° arc
      { kind: 'ARC', cx: 0.4, cy: 0.2, rx: 0.02, ry: 0.02, startAngle: 0, endAngle: (60 * Math.PI) / 180, layerIndex: 1 },
    ];
    // Mitered 60° vector elbow bend (leg length 0.12 > 0.014 threshold)
    const rad60 = (60 * Math.PI) / 180;
    const vectorSegments: PdfVectorSegment[] = [
      { p1: { x: 0.5, y: 0.5 }, p2: { x: 0.62, y: 0.5 }, lengthNorm: 0.12, layerIndex: 1 },
      {
        p1: { x: 0.62, y: 0.5 },
        p2: { x: 0.62 + Math.cos(rad60) * 0.12, y: 0.5 + Math.sin(rad60) * 0.12 },
        lengthNorm: 0.12,
        layerIndex: 1,
      },
    ];

    const summary = detectDuctFittings({
      layers,
      vectorSegments,
      curvePrimitives: curves,
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      language: 'en',
    });

    const el30 = summary.groups.find((r) => r.kind === 'ELBOW_30');
    const el60 = summary.groups.find((r) => r.kind === 'ELBOW_60');
    assert.ok(el30 && el30.count >= 1);
    assert.ok(el60 && el60.count >= 2); // 1 arc + 1 mitered vector bend
  });

  it('deduplicates concentric 30°/40°/60° double-wall arcs and paired mitered elbows to 1 each without REDUCER misidentification', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 16 },
    ];
    const rad30 = (30 * Math.PI) / 180;
    const rad40 = (40 * Math.PI) / 180;
    const rad60 = (60 * Math.PI) / 180;
    const curves: CadCurvePrimitive[] = [
      // Concentric double-wall 40° arc pair
      { kind: 'ARC', cx: 0.2, cy: 0.2, rx: 0.012, ry: 0.012, startAngle: 0, endAngle: rad40, layerIndex: 1 },
      { kind: 'ARC', cx: 0.2, cy: 0.2, rx: 0.024, ry: 0.024, startAngle: 0, endAngle: rad40, layerIndex: 1 },
      // Concentric double-wall 60° arc pair
      { kind: 'ARC', cx: 0.45, cy: 0.2, rx: 0.014, ry: 0.014, startAngle: 0, endAngle: rad60, layerIndex: 1 },
      { kind: 'ARC', cx: 0.45, cy: 0.2, rx: 0.026, ry: 0.026, startAngle: 0, endAngle: rad60, layerIndex: 1 },
    ];

    // Paired double-wall 30° mitered elbow (leg length 0.016, wall width 0.015) — previously risked REDUCER misclassification
    const vectorSegments: PdfVectorSegment[] = [
      { p1: { x: 0.15, y: 0.7 }, p2: { x: 0.3, y: 0.7 }, lengthNorm: 0.15, layerIndex: 1 },
      {
        p1: { x: 0.3, y: 0.7 },
        p2: { x: 0.3 + Math.cos(rad30) * 0.016, y: 0.7 + Math.sin(rad30) * 0.016 },
        lengthNorm: 0.016,
        layerIndex: 1,
      },
      { p1: { x: 0.15, y: 0.715 }, p2: { x: 0.3, y: 0.715 }, lengthNorm: 0.15, layerIndex: 1 },
      {
        p1: { x: 0.3, y: 0.715 },
        p2: { x: 0.3 + Math.cos(rad30) * 0.016, y: 0.715 + Math.sin(rad30) * 0.016 },
        lengthNorm: 0.016,
        layerIndex: 1,
      },
    ];

    const summary = detectDuctFittings({
      layers,
      vectorSegments,
      curvePrimitives: curves,
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      language: 'en',
    });

    const el30 = summary.groups.find((r) => r.kind === 'ELBOW_30');
    const el45 = summary.groups.find((r) => r.kind === 'ELBOW_45');
    const el60 = summary.groups.find((r) => r.kind === 'ELBOW_60');
    const reducers = summary.groups.find((r) => r.kind === 'REDUCER');
    assert.equal(el30?.count ?? 0, 1);
    assert.equal(el45?.count ?? 0, 1); // 40° buckets into 45° schedule group
    assert.equal(el60?.count ?? 0, 1);
    assert.equal(reducers?.count ?? 0, 0);
  });
});


