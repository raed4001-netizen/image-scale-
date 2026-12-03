import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeDuctDraftPath,
  buildQuantitiesDuctCsvSection,
  buildSmartDuctMeasurementLabel,
  centerlineToHeelRadiusMm,
  classifyElbowFittingTypeFromAngleDeg,
  computeElbowArcLengthMm,
  computeTurnAngleSignedDeg,
  findNearestCadArcElbow,
  getDuctFittingEventShortLabel,
  heelToCenterlineRadiusMm,
  refineDuctRunWithCadGeometry,
  solveArcApexFromRadius,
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
        startAngle: 0,
        endAngle: Math.PI / 2,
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

  it('detects concentric throat/heel CAD arcs, converts Heel <-> Centerline radii, and solves apex from radius', async () => {
    const { solveCircularArcFromThreePoints } = await import('./geometry');

    // Duct width 600mm (0.06 norm), inner throat R = 300mm (0.03), outer heel R = 900mm (0.09) -> CL R = 600mm
    const concentricCurves: CadCurvePrimitive[] = [
      {
        kind: 'ARC',
        cx: 0.3,
        cy: 0.5,
        rx: 0.03,
        ry: 0.03,
        startAngle: 0,
        endAngle: Math.PI / 2,
        layerIndex: 2,
      },
      {
        kind: 'ARC',
        cx: 0.3,
        cy: 0.5,
        rx: 0.09,
        ry: 0.09,
        startAngle: 0,
        endAngle: Math.PI / 2,
        layerIndex: 2,
      },
    ];

    // Cursor right on outer heel arc at 45 deg top-right
    const hit = findNearestCadArcElbow(
      { x: 0.3 + 0.09 * Math.SQRT1_2, y: 0.5 - 0.09 * Math.SQRT1_2 },
      concentricCurves,
      {
        aspectRatio: 1,
        calibration: cal,
        maxDistIso: 0.03,
        ductWidthMm: 600,
        radiusRef: 'HEEL',
      }
    );
    assert.ok(hit);
    assert.ok(hit.concentricMate);
    assert.equal(hit.sweepDeg, 90);
    assert.equal(hit.radiusMm, 600);
    assert.equal(hit.heelRadiusMm, 900);

    // Pure conversion math
    assert.equal(centerlineToHeelRadiusMm(600, 600), 900);
    assert.equal(heelToCenterlineRadiusMm(900, 600), 600);

    // solveArcApexFromRadius round-trips accurately through solveCircularArcFromThreePoints
    const p1 = { x: 0.2, y: 0.4 };
    const p2 = { x: 0.3, y: 0.3 };
    const targetClIso = 0.085; // 850mm
    const apex = solveArcApexFromRadius(p1, p2, targetClIso, 1, { x: 0.21, y: 0.31 });
    const roundTrip = solveCircularArcFromThreePoints(p1, apex, p2, 1);
    assert.ok(!roundTrip.isCollinear);
    assert.ok(Math.abs(roundTrip.radiusIso - targetClIso) < 0.002);

    // Label renders RH in HEEL mode and R in CENTERLINE mode, plus Total Arc Length (L...mm)
    const ev = { vertexIndex: 1, fittingType: 'ELBOW_ARC' as const, angleDeg: 90, arcRadiusMm: 600, heelRadiusMm: 900 };
    assert.ok(getDuctFittingEventShortLabel(ev, 'en', 'HEEL').includes('RH900'));
    assert.ok(getDuctFittingEventShortLabel(ev, 'en', 'CENTERLINE').includes('R600'));
    assert.ok(getDuctFittingEventShortLabel(ev, 'en', 'CENTERLINE').includes(`L${computeElbowArcLengthMm(600, 90)}mm`));
    assert.ok(getDuctFittingEventShortLabel(ev, 'en', 'HEEL').includes(`L${computeElbowArcLengthMm(900, 90)}mm`));
  });

  it('computes total elbow arc lengths on explicit segmentCurves and aligns crooked runs via refineDuctRunWithCadGeometry', () => {
    const pStart = { x: 0.2, y: 0.2 };
    const pEnd = { x: 0.4, y: 0.4 };
    const pApex = {
      x: 0.2 + 0.2 * Math.SQRT1_2,
      y: 0.4 - 0.2 * Math.SQRT1_2,
    };
    const explicitAnalysis = analyzeDuctDraftPath({
      points: [pStart, pEnd],
      segments: [],
      calibration: cal,
      displayUnit: 'm',
      aspectRatio: 1,
      manualMeta: {
        shape: 'RECTANGULAR',
        widthMm: 600,
        heightMm: 400,
        elbowRadiusMode: 'CENTERLINE',
      },
      segmentCurves: [
        {
          segmentIndex: 0,
          kind: 'ELBOW_ARC',
          apex: pApex,
        },
      ],
    });
    assert.equal(explicitAnalysis.autoEvents.length, 1);
    const explicitArcEv = explicitAnalysis.autoEvents[0];
    assert.equal(explicitArcEv.fittingType, 'ELBOW_ARC');
    assert.ok(Math.abs((explicitArcEv.arcRadiusMm ?? 0) - 2000) <= 20);
    assert.ok(Math.abs((explicitArcEv.heelRadiusMm ?? 0) - 2300) <= 20);
    assert.ok(Math.abs((explicitArcEv.arcLengthMm ?? 0) - 3142) <= 30);
    assert.ok(Math.abs((explicitArcEv.heelArcLengthMm ?? 0) - 3613) <= 35);

    // refineDuctRunWithCadGeometry snaps slightly off-center vertices onto CAD double-wall centerline
    // and converts a sharp corner near concentric CAD ARCs into a curved ELBOW_ARC segment
    const doubleWallSegs: PdfVectorSegment[] = [
      // Horizontal duct centerline at y=0.20 (walls at 0.18 & 0.22 -> 400mm wide)
      { p1: { x: 0.1, y: 0.18 }, p2: { x: 0.36, y: 0.18 }, lengthNorm: 0.26, layerIndex: 1 },
      { p1: { x: 0.1, y: 0.22 }, p2: { x: 0.36, y: 0.22 }, lengthNorm: 0.26, layerIndex: 1 },
      // Vertical duct centerline at x=0.40 (walls at 0.38 & 0.42)
      { p1: { x: 0.38, y: 0.24 }, p2: { x: 0.38, y: 0.55 }, lengthNorm: 0.31, layerIndex: 1 },
      { p1: { x: 0.42, y: 0.24 }, p2: { x: 0.42, y: 0.55 }, lengthNorm: 0.31, layerIndex: 1 },
    ];
    const cornerCurves: CadCurvePrimitive[] = [
      {
        kind: 'ARC',
        cx: 0.36,
        cy: 0.24,
        rx: 0.02,
        ry: 0.02,
        startAngle: 0,
        endAngle: Math.PI / 2,
        layerIndex: 1,
      },
      {
        kind: 'ARC',
        cx: 0.36,
        cy: 0.24,
        rx: 0.06,
        ry: 0.06,
        startAngle: 0,
        endAngle: Math.PI / 2,
        layerIndex: 1,
      },
    ];

    const refined = refineDuctRunWithCadGeometry({
      points: [
        { x: 0.12, y: 0.208 }, // slightly crooked off centerline y=0.20
        { x: 0.388, y: 0.212 }, // near concentric CAD ARC elbow at (0.36, 0.24)
        { x: 0.407, y: 0.50 }, // slightly crooked off centerline x=0.40
      ],
      segments: doubleWallSegs,
      curvePrimitives: cornerCurves,
      calibration: cal,
      aspectRatio: 1,
    });

    assert.ok(refined.snappedVerticesCount >= 2);
    assert.equal(refined.detectedArcsCount, 1);
    assert.equal(refined.inferredWidthMm, 400);
    assert.ok(Math.abs(refined.points[0].y - 0.2) < 0.004);
    assert.ok(Math.abs(refined.points[refined.points.length - 1].x - 0.4) < 0.004);
    assert.equal(refined.segmentCurves.length, 1);
    assert.equal(refined.segmentCurves[0].kind, 'ELBOW_ARC');
    assert.equal(refined.segmentCurves[0].arcRadiusMm, 400);
    assert.equal(refined.segmentCurves[0].heelRadiusMm, 600);
    assert.ok(Math.abs((refined.segmentCurves[0].arcLengthMm ?? 0) - 628) <= 5);
    assert.ok(Math.abs((refined.segmentCurves[0].heelArcLengthMm ?? 0) - 942) <= 5);
  });

  it('includes vertical ΔEL riser length and riser GI area in live analyzeDuctDraftPath results', () => {
    const basePts = [
      { x: 0.1, y: 0.2 },
      { x: 0.4, y: 0.2 }, // 3.0m horizontal run
    ];

    const flat = analyzeDuctDraftPath({
      points: basePts,
      segments: [],
      calibration: cal,
      displayUnit: 'm',
      aspectRatio: 1,
      manualMeta: {
        shape: 'RECTANGULAR',
        widthMm: 600,
        heightMm: 400,
        elevationMm: 3200,
      },
    });

    const withRiser = analyzeDuctDraftPath({
      points: basePts,
      segments: [],
      calibration: cal,
      displayUnit: 'm',
      aspectRatio: 1,
      manualMeta: {
        shape: 'RECTANGULAR',
        widthMm: 600,
        heightMm: 400,
        elevationMm: 3200,
      },
      manualEvents: [
        {
          vertexIndex: 0,
          fittingType: 'NONE',
          downstreamElevationMm: 2400, // 800mm vertical drop -> +0.80m riser, +1.6 m² GI
        },
      ],
    });

    assert.ok(Math.abs(flat.netLengthMeters - 3.0) < 0.01);
    assert.ok(Math.abs(withRiser.netLengthMeters - 3.8) < 0.01);
    assert.ok(Math.abs(withRiser.surfaceAreaSqM - flat.surfaceAreaSqM - 1.6) < 0.02);
  });

  it('classifies 30°, 45°, 60°, and 90° elbows separately without false OFFSET triggers and outputs separate schedule/CSV counts', () => {
    assert.equal(classifyElbowFittingTypeFromAngleDeg(28), 'ELBOW_30');
    assert.equal(classifyElbowFittingTypeFromAngleDeg(45), 'ELBOW_45');
    assert.equal(classifyElbowFittingTypeFromAngleDeg(60), 'ELBOW_60');
    assert.equal(classifyElbowFittingTypeFromAngleDeg(90), 'ELBOW_90');

    // Full-length Z-path with 30° and 60° bends (middle leg 0.25 > 0.075 threshold) stays ELBOW_30 and ELBOW_60 (not OFFSET)
    const p0 = { x: 0.1, y: 0.5 };
    const p1 = { x: 0.35, y: 0.5 }; // horizontal 0.25
    const p2 = {
      x: p1.x + Math.cos((30 * Math.PI) / 180) * 0.25,
      y: p1.y + Math.sin((30 * Math.PI) / 180) * 0.25,
    }; // +30° turn
    const p3 = {
      x: p2.x + Math.cos(((30 - 60) * Math.PI) / 180) * 0.25,
      y: p2.y + Math.sin(((30 - 60) * Math.PI) / 180) * 0.25,
    }; // -60° turn

    const analysis = analyzeDuctDraftPath({
      points: [p0, p1, p2, p3],
      segments: [],
      calibration: cal,
      displayUnit: 'mm',
      aspectRatio: 1,
    });
    const ev1 = analysis.autoEvents.find((e) => e.vertexIndex === 1);
    const ev2 = analysis.autoEvents.find((e) => e.vertexIndex === 2);
    assert.equal(ev1?.fittingType, 'ELBOW_30');
    assert.equal(ev2?.fittingType, 'ELBOW_60');

    const counts = summarizeDuctVertexEvents(analysis.autoEvents);
    assert.equal(counts.elbows30, 1);
    assert.equal(counts.elbows60, 1);
    assert.equal(counts.elbows45, 0);
    assert.equal(counts.elbows90, 0);
    assert.equal(counts.offsets, 0);

    const label = buildSmartDuctMeasurementLabel(
      {
        mainLineName: 'SA-1',
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        widthMm: 600,
        heightMm: 400,
        events: analysis.autoEvents,
      },
      'en'
    );
    assert.ok(label.includes('1 Elbow 60°'));
    assert.ok(label.includes('1 Elbow 30°'));

    const csv = buildQuantitiesDuctCsvSection(
      [
        {
          label,
          ductMeta: {
            mainLineName: 'SA-1',
            system: 'SUPPLY',
            shape: 'RECTANGULAR',
            widthMm: 600,
            heightMm: 400,
            events: analysis.autoEvents,
          },
        },
      ],
      () => 7.5,
      'en'
    );
    assert.ok(csv.includes('Elbows 90°,Elbows 60°,Elbows 45°,Elbows 30°'));
  });
});




