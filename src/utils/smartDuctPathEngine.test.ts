import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeDuctDraftPath,
  buildQuantitiesDuctCsvSection,
  buildSmartDuctMeasurementLabel,
  computeTurnAngleSignedDeg,
  findNearestCadArcElbow,
  summarizeDuctVertexEvents,
} from './smartDuctPathEngine';
import {
  CadCurvePrimitive,
  CadLayerInfo,
  CadTextAnnotation,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';

describe('smartDuctPathEngine', () => {
  const cal: PageCalibration = {
    id: 'p:0',
    projectId: 'p',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10000, // 10m = 10,000mm height
    unit: 'mm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  it('detects CAD Arc Elbows with exact sweep angle and radius in mm', () => {
    const curves: CadCurvePrimitive[] = [
      {
        kind: 'ARC',
        cx: 0.4,
        cy: 0.4,
        rx: 0.04,
        ry: 0.04, // 0.04 * 10000mm = 400mm radius
        startAngle: -Math.PI / 2,
        endAngle: 0,
        layerIndex: 1,
      },
    ];

    const hit = findNearestCadArcElbow({ x: 0.428, y: 0.372 }, curves, {
      aspectRatio: 1,
      calibration: cal,
      maxDistIso: 0.03,
    });
    assert.ok(hit);
    assert.equal(hit.sweepDeg, 90);
    assert.equal(hit.radiusMm, 400);
  });

  it('automatically recognizes Arc Elbows, 90° Elbows, Z-Offsets, Branch Connections, and Size Tags', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply Air-1', color: '#38BDF8', defaultVisible: true, entityCount: 4 },
    ];
    const curves: CadCurvePrimitive[] = [
      {
        kind: 'ARC',
        cx: 0.4,
        cy: 0.2,
        rx: 0.035,
        ry: 0.035, // 350mm arc elbow at vertex 1
        startAngle: 0,
        endAngle: Math.PI / 2,
        layerIndex: 1,
      },
    ];
    // Perpendicular branch lines touching vertex 4 at (0.6, 0.5)
    const segs: PdfVectorSegment[] = [
      { p1: { x: 0.6, y: 0.5 }, p2: { x: 0.6, y: 0.6 }, lengthNorm: 0.1, layerIndex: 1 },
      { p1: { x: 0.602, y: 0.5 }, p2: { x: 0.602, y: 0.6 }, lengthNorm: 0.1, layerIndex: 1 },
    ];
    const texts: CadTextAnnotation[] = [
      { text: '600x400', x: 0.25, y: 0.19, layerIndex: 1 },
    ];

    // Path:
    // P0 (0.1, 0.2) -> P1 (0.4, 0.2) [Arc Elbow 90° R350]
    // -> P2 (0.4, 0.4) -> P3 (0.44, 0.44) [45° jog] -> P4 (0.44, 0.56) [Z-Offset]
    const pts = [
      { x: 0.1, y: 0.2 },
      { x: 0.4, y: 0.2 },
      { x: 0.4, y: 0.4 },
      { x: 0.44, y: 0.44 },
      { x: 0.44, y: 0.56 },
    ];

    const turnCheck = computeTurnAngleSignedDeg(pts[1], pts[2], pts[3], 1);
    assert.ok(Math.abs(Math.abs(turnCheck) - 45) < 2);

    const analysis = analyzeDuctDraftPath({
      points: pts,
      segments: segs,
      curvePrimitives: curves,
      textAnnotations: texts,
      layers,
      calibration: cal,
      displayUnit: 'm',
      aspectRatio: 1,
    });

    assert.equal(analysis.suggestedSize.widthMm, 600);
    assert.equal(analysis.suggestedSize.heightMm, 400);
    assert.equal(analysis.gaugeLabel, '24 Ga');
    assert.ok(analysis.surfaceAreaSqM > 0);

    const arcEv = analysis.autoEvents.find((e) => e.vertexIndex === 1);
    assert.ok(arcEv);
    assert.equal(arcEv.fittingType, 'ELBOW_ARC');
    assert.equal(arcEv.arcRadiusMm, 350);

    const offsetEv = analysis.autoEvents.find((e) => e.fittingType === 'OFFSET');
    assert.ok(offsetEv);
    assert.equal(offsetEv.angleDeg, 45);
    assert.ok((offsetEv.offsetDepthMm ?? 0) > 350 && (offsetEv.offsetDepthMm ?? 0) < 450);

    const summary = summarizeDuctVertexEvents(analysis.autoEvents);
    assert.equal(summary.elbowsArc, 1);
    assert.equal(summary.offsets, 1);
  });

  it('formats bilingual smart duct labels and CSV export section', () => {
    const labelAr = buildSmartDuctMeasurementLabel(
      {
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        widthMm: 600,
        heightMm: 400,
        elevationMm: 3200,
        notes: 'F03',
        events: [
          { vertexIndex: 1, fittingType: 'ELBOW_ARC', angleDeg: 90, arcRadiusMm: 400 },
          { vertexIndex: 2, fittingType: 'OFFSET', offsetDepthMm: 300 },
          { vertexIndex: 3, fittingType: 'TEE_CONNECTION', connectionSize: '300x200' },
        ],
      },
      'ar'
    );
    assert.ok(labelAr.includes('600×400'));
    assert.ok(labelAr.includes('كوع آرك'));
    assert.ok(labelAr.includes('أوفست'));
    assert.ok(labelAr.includes('كونيكشن'));

    const csv = buildQuantitiesDuctCsvSection(
      [
        {
          label: labelAr,
          ductMeta: {
            system: 'SUPPLY',
            shape: 'RECTANGULAR',
            widthMm: 600,
            heightMm: 400,
            elevationMm: 3200,
            events: [{ vertexIndex: 1, fittingType: 'ELBOW_ARC', angleDeg: 90 }],
          },
        },
      ],
      () => 12.5,
      'en'
    );
    assert.ok(csv.includes('SMART POINT-TO-POINT DUCT RUNS'));
    assert.ok(csv.includes('25.00')); // perimeter 2.0m * 12.5m = 25.00 m2
  });

  it('computes 3-point circular arc length, conical reducer GI frustum area, and insert/delete vertex remapping', async () => {
    const { solveCircularArcFromThreePoints, computePolylineMetrics } = await import('./geometry');
    const {
      computeDuctRunLengthAndGiArea,
      insertVertexInDuctRun,
      deleteVertexFromDuctRun,
    } = await import('./smartDuctPathEngine');

    // Quarter-circle from (0.2, 0.2) -> apex -> (0.4, 0.4) centered around (0.2, 0.4), R = 0.2 norm = 2000mm
    const pStart = { x: 0.2, y: 0.2 };
    const pEnd = { x: 0.4, y: 0.4 };
    const pApex = {
      x: 0.2 + 0.2 * Math.SQRT1_2,
      y: 0.4 - 0.2 * Math.SQRT1_2,
    };
    const arcSol = solveCircularArcFromThreePoints(pStart, pApex, pEnd, 1);
    assert.ok(!arcSol.isCollinear);
    assert.ok(Math.abs(arcSol.sweepDeg - 90) < 1);
    assert.ok(Math.abs(arcSol.radiusIso * 10000 - 2000) < 15);
    // Arc length = pi/2 * 0.2 = 0.31416 norm = 3.1416m (chord = 0.28284 = 2.8284m)
    const polyRes = computePolylineMetrics([pStart, pEnd], 1000, 1000, cal, 'm', 'en', [
      { segmentIndex: 0, kind: 'ELBOW_ARC', apex: pApex },
    ]);
    assert.ok(Math.abs(polyRes.totalValue - Math.PI) < 0.05);

    // Conical reducer: 800x400 (P1 = 2.4m) -> 400x300 (P2 = 1.4m) over 2.0m length => avg 1.9m * 2.0m = 3.8 m²
    const reducerTotals = computeDuctRunLengthAndGiArea(
      [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.2 }, // 0.2 * 10m = 2.0m
      ],
      {
        shape: 'RECTANGULAR',
        widthMm: 800,
        heightMm: 400,
        events: [],
        segmentCurves: [{ segmentIndex: 0, kind: 'REDUCER', endWidthMm: 400, endHeightMm: 300 }],
      },
      cal,
      1
    );
    assert.ok(Math.abs(reducerTotals.netLengthMeters - 2.0) < 0.01);
    assert.ok(Math.abs(reducerTotals.surfaceAreaSqM - 3.8) < 0.02);

    // Insert & Delete vertex remapping preserves downstream events & curves
    const basePts = [
      { x: 0.1, y: 0.1 },
      { x: 0.4, y: 0.1 },
      { x: 0.6, y: 0.3 },
    ];
    const ins = insertVertexInDuctRun(
      basePts,
      1,
      { x: 0.25, y: 0.1 },
      [{ vertexIndex: 2, fittingType: 'ELBOW_ARC', angleDeg: 90 }],
      [{ segmentIndex: 1, kind: 'ELBOW_ARC', apex: { x: 0.55, y: 0.15 } }]
    );
    assert.equal(ins.points.length, 4);
    assert.equal(ins.points[1].x, 0.25);
    assert.equal(ins.events[0].vertexIndex, 3);
    assert.equal(ins.segmentCurves[0].segmentIndex, 2);

    const del = deleteVertexFromDuctRun(ins.points, 1, 2, ins.events, ins.segmentCurves);
    assert.equal(del.deleted, true);
    assert.equal(del.points.length, 3);
    assert.equal(del.events[0].vertexIndex, 2);
    assert.equal(del.segmentCurves[0].segmentIndex, 1);
  });

  it('generates calibrated double-wall duct casing paths for straight, curved elbow, and conical reducer runs', async () => {
    const { buildDoubleWallDuctSvgData } = await import('./geometry');

    // 600mm width on a 10,000mm tall 1000px page => 60px total duct width (+/-30px)
    const straight = buildDoubleWallDuctSvgData(
      [
        { x: 0.1, y: 0.5 },
        { x: 0.5, y: 0.5 },
      ],
      [],
      600,
      undefined,
      'RECTANGULAR',
      cal,
      1000,
      1000
    );
    assert.ok(straight);
    assert.equal(Math.round(straight.effectiveWidthPx), 60);
    assert.ok(straight.leftWallPath.startsWith('M '));
    assert.ok(straight.rightWallPath.startsWith('M '));
    assert.ok(straight.casingPolygonPath.endsWith('Z'));
    assert.ok(straight.leftWallPath.includes('530.00'));
    assert.ok(straight.rightWallPath.includes('470.00'));

    // Curved ELBOW_ARC + REDUCER taper (800mm -> 400mm => 40px -> 20px half-width)
    const curvedAndTapered = buildDoubleWallDuctSvgData(
      [
        { x: 0.2, y: 0.2 },
        { x: 0.4, y: 0.4 },
        { x: 0.7, y: 0.4 },
      ],
      [
        {
          segmentIndex: 0,
          kind: 'ELBOW_ARC',
          apex: { x: 0.2 + 0.2 * Math.SQRT1_2, y: 0.4 - 0.2 * Math.SQRT1_2 },
        },
        {
          segmentIndex: 1,
          kind: 'REDUCER',
          endWidthMm: 400,
          endHeightMm: 300,
        },
      ],
      800,
      undefined,
      'RECTANGULAR',
      cal,
      1000,
      1000
    );
    assert.ok(curvedAndTapered);
    assert.equal(Math.round(curvedAndTapered.effectiveWidthPx), 80);
    // 13 sampled nodes on curved segment + endpoint => many L commands
    assert.ok(curvedAndTapered.leftWallPath.split('L ').length >= 13);
    // Tapered end should offset +/-20px around y=400 (380.00 and 420.00)
    assert.ok(
      curvedAndTapered.leftWallPath.includes('380.00') ||
        curvedAndTapered.rightWallPath.includes('380.00')
    );
    assert.ok(
      curvedAndTapered.leftWallPath.includes('420.00') ||
        curvedAndTapered.rightWallPath.includes('420.00')
    );
  });
});

