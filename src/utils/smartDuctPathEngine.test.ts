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
  findNearestCadElbowFromHighlights,
  fitCircularArcFromSamples,
  getDuctFittingEventShortLabel,
  heelToCenterlineRadiusMm,
  refineDuctRunWithCadGeometry,
  scanCadElbowsInViewport,
  solveArcApexFromRadius,
  summarizeDuctVertexEvents,
} from './smartDuctPathEngine';
import { tessellateCubicBezierNorm } from './geometry';
import {
  CadCurvePrimitive,
  CadDetectedShape,
  CadLayerInfo,
  CadTextAnnotation,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';
import { traceGiantDuctLine } from './hvacDuctTakeoff';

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

  it('recognizes 30°, 40°, and 60° concentric arc and mitered elbows in viewport without >1 over-counting', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 12 },
    ];
    // Concentric double-wall 40° arc centered at (0.2, 0.2), r_in=0.012, r_out=0.022
    const rad40 = (40 * Math.PI) / 180;
    const rad30 = (30 * Math.PI) / 180;
    const rad60 = (60 * Math.PI) / 180;
    const curves: CadCurvePrimitive[] = [
      { kind: 'ARC', cx: 0.2, cy: 0.2, rx: 0.012, ry: 0.012, startAngle: 0, endAngle: rad40, layerIndex: 1 },
      { kind: 'ARC', cx: 0.2, cy: 0.2, rx: 0.022, ry: 0.022, startAngle: 0, endAngle: rad40, layerIndex: 1 },
      // Compact 30° arc at (0.4, 0.2), r=0.0008 (tight CAD sheet)
      { kind: 'ARC', cx: 0.4, cy: 0.2, rx: 0.0008, ry: 0.0008, startAngle: 0, endAngle: rad30, layerIndex: 1 },
      // 60° arc at (0.6, 0.2)
      { kind: 'ARC', cx: 0.6, cy: 0.2, rx: 0.018, ry: 0.018, startAngle: 0, endAngle: rad60, layerIndex: 1 },
    ];

    // Paired double-wall 40° miter elbow around (0.3, 0.6)
    const vectorSegments: PdfVectorSegment[] = [
      { p1: { x: 0.2, y: 0.59 }, p2: { x: 0.3, y: 0.59 }, lengthNorm: 0.1, layerIndex: 1 },
      {
        p1: { x: 0.3, y: 0.59 },
        p2: { x: 0.3 + Math.cos(rad40) * 0.08, y: 0.59 + Math.sin(rad40) * 0.08 },
        lengthNorm: 0.08,
        layerIndex: 1,
      },
      { p1: { x: 0.2, y: 0.61 }, p2: { x: 0.3, y: 0.61 }, lengthNorm: 0.1, layerIndex: 1 },
      {
        p1: { x: 0.3, y: 0.61 },
        p2: { x: 0.3 + Math.cos(rad40) * 0.08, y: 0.61 + Math.sin(rad40) * 0.08 },
        lengthNorm: 0.08,
        layerIndex: 1,
      },
    ];

    const highlights = scanCadElbowsInViewport({
      curvePrimitives: curves,
      vectorSegments,
      layers,
      aspectRatio: 1,
      calibration: cal,
      ductWidthMm: 400,
    });

    // Concentric 40° pair = 1, 30° compact arc = 1, 60° arc = 1, paired 40° miter = 1 => 4 unique elbows total
    assert.equal(highlights.length, 4);
    assert.equal(highlights.filter((h) => h.kind === 'ARC' && h.sweepDeg === 40).length, 1);
    assert.equal(highlights.filter((h) => h.kind === 'ARC' && h.sweepDeg === 30).length, 1);
    assert.equal(highlights.filter((h) => h.kind === 'ARC' && h.sweepDeg === 60).length, 1);
    assert.equal(highlights.filter((h) => h.kind === 'MITER' && h.sweepDeg === 40).length, 1);

    // Near cursor probe on miter elbow finds it cleanly
    const miterNearest = findNearestCadElbowFromHighlights({ x: 0.305, y: 0.602 }, highlights, 1, 0.02);
    assert.ok(miterNearest);
    assert.equal(miterNearest.kind, 'MITER');
    assert.equal(miterNearest.sweepDeg, 40);

    // Tangent-apex hit for compact 30° arc works even slightly off-arc at tangent corner
    const hit40 = findNearestCadArcElbow({ x: 0.215, y: 0.194 }, curves, {
      aspectRatio: 1,
      calibration: cal,
      maxDistIso: 0.025,
    });
    assert.ok(hit40);
    assert.equal(hit40.sweepDeg, 40);
  });

  it('registers exactly 1 elbow (never >1) for 1-click ELBOW_ARC, manual CAD arc trace, and multi-chord tessellated bend', () => {
    const rad40 = (40 * Math.PI) / 180;
    const curves: CadCurvePrimitive[] = [
      {
        kind: 'ARC',
        cx: 0.4,
        cy: 0.5,
        rx: 0.03,
        ry: 0.03,
        startAngle: Math.PI / 2 - rad40,
        endAngle: Math.PI / 2,
        layerIndex: 1,
      },
    ];
    // Arc runs from top (0.4, 0.47) going right-down to exit (0.4 + sin40*0.03, 0.5 - cos40*0.03)
    const entry = { x: 0.4, y: 0.47 };
    const exit = {
      x: 0.4 + Math.sin(rad40) * 0.03,
      y: 0.5 - Math.cos(rad40) * 0.03,
    };
    const apex = {
      x: 0.4 + Math.sin(rad40 * 0.5) * 0.03,
      y: 0.5 - Math.cos(rad40 * 0.5) * 0.03,
    };
    const pStart = { x: 0.1, y: 0.47 };
    const pEnd = {
      x: exit.x + Math.cos(rad40) * 0.2,
      y: exit.y + Math.sin(rad40) * 0.2,
    };

    // Case 1: 1-click ELBOW_ARC segment curve between entry (idx 1) and exit (idx 2)
    const oneClickAnalysis = analyzeDuctDraftPath({
      points: [pStart, entry, exit, pEnd],
      segments: [],
      curvePrimitives: curves,
      segmentCurves: [
        {
          segmentIndex: 1,
          kind: 'ELBOW_ARC',
          apex,
          angleDeg: 40,
          arcRadiusMm: 300,
        },
      ],
      manualEvents: [
        {
          vertexIndex: 2,
          segmentIndex: 1,
          fittingType: 'ELBOW_ARC',
          angleDeg: 40,
          arcRadiusMm: 300,
        },
      ],
      calibration: cal,
      displayUnit: 'm',
      aspectRatio: 1,
    });
    const countTotalElbows = (s: ReturnType<typeof summarizeDuctVertexEvents>) =>
      s.elbows90 + s.elbows60 + s.elbows45 + s.elbows30 + s.elbowsArc;

    const oneClickSummary = summarizeDuctVertexEvents(oneClickAnalysis.autoEvents);
    assert.equal(countTotalElbows(oneClickSummary), 1);
    assert.equal(oneClickSummary.elbowsArc, 1);
    assert.equal(oneClickSummary.elbows30, 0);
    assert.equal(oneClickSummary.elbows45, 0);

    // Case 2: Manual trace touching BOTH entry & exit of the same CAD arc without explicit segmentCurves
    const manualArcAnalysis = analyzeDuctDraftPath({
      points: [pStart, entry, exit, pEnd],
      segments: [],
      curvePrimitives: curves,
      calibration: cal,
      displayUnit: 'm',
      aspectRatio: 1,
    });
    const manualArcSummary = summarizeDuctVertexEvents(manualArcAnalysis.autoEvents);
    assert.equal(countTotalElbows(manualArcSummary), 1);

    // Case 3: Short multi-chord manual tessellation (3×13.3° = 40° turn along short 0.015 chords) -> 1 elbow, NOT 3
    const degStep = 13.333;
    const ptsMulti = [{ x: 0.1, y: 0.7 }, { x: 0.3, y: 0.7 }];
    let curAng = 0;
    for (let k = 1; k <= 3; k++) {
      curAng += (degStep * Math.PI) / 180;
      const last = ptsMulti[ptsMulti.length - 1];
      ptsMulti.push({
        x: last.x + Math.cos(curAng) * (k === 3 ? 0.18 : 0.015),
        y: last.y + Math.sin(curAng) * (k === 3 ? 0.18 : 0.015),
      });
    }
    const multiAnalysis = analyzeDuctDraftPath({
      points: ptsMulti,
      segments: [],
      calibration: cal,
      displayUnit: 'm',
      aspectRatio: 1,
    });
    const multiSummary = summarizeDuctVertexEvents(multiAnalysis.autoEvents);
    assert.equal(countTotalElbows(multiSummary), 1);

    const lbl40 = buildSmartDuctMeasurementLabel(
      {
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        events: [
          { vertexIndex: 1, fittingType: 'ELBOW_45', angleDeg: 40 },
          { vertexIndex: 2, fittingType: 'ELBOW_30', angleDeg: 30 },
          { vertexIndex: 3, fittingType: 'ELBOW_60', angleDeg: 60 },
        ],
      },
      'en'
    );
    assert.ok(lbl40.includes('1 Elbow 40°'));
    assert.ok(lbl40.includes('1 Elbow 30°'));
    assert.ok(lbl40.includes('1 Elbow 60°'));
    assert.equal(lbl40.includes('45°'), false);
  });

  it('detects custom other-degree elbows (15°, 22.5°, 75°, 105°, 135°) with exact angleDeg and labels', () => {
    const buildPathWithTurn = (deg: number) => {
      const rad = (deg * Math.PI) / 180;
      const p0 = { x: 0.1, y: 0.5 };
      const p1 = { x: 0.4, y: 0.5 };
      const p2 = { x: 0.4 + Math.cos(rad) * 0.25, y: 0.5 + Math.sin(rad) * 0.25 };
      return [p0, p1, p2];
    };

    const degrees: Array<{ input: number; expectedLabelDeg: number }> = [
      { input: 15, expectedLabelDeg: 15 },
      { input: 22.5, expectedLabelDeg: 23 },
      { input: 40, expectedLabelDeg: 40 },
      { input: 75, expectedLabelDeg: 75 },
      { input: 105, expectedLabelDeg: 105 },
      { input: 135, expectedLabelDeg: 135 },
    ];

    for (const { input, expectedLabelDeg } of degrees) {
      const analysis = analyzeDuctDraftPath({
        points: buildPathWithTurn(input),
        segments: [],
        calibration: cal,
        displayUnit: 'm',
        aspectRatio: 1,
      });
      assert.equal(analysis.autoEvents.length, 1, `Expected 1 elbow for ${input}°`);
      assert.ok(
        Math.abs((analysis.autoEvents[0].angleDeg ?? 0) - input) < 0.6,
        `Expected ~${input}°, got ${analysis.autoEvents[0].angleDeg}`
      );
      const lbl = buildSmartDuctMeasurementLabel(
        {
          system: 'SUPPLY',
          shape: 'RECTANGULAR',
          events: analysis.autoEvents,
        },
        'en'
      );
      assert.ok(
        lbl.includes(`1 Elbow ${expectedLabelDeg}°`),
        `Expected label to include "1 Elbow ${expectedLabelDeg}°", got: ${lbl}`
      );
    }
  });

  it('normalizes clockwise/reversed CAD minor arcs (e.g. 40° sweep with endAngle < startAngle)', () => {
    const rad40 = (40 * Math.PI) / 180;
    const curves: CadCurvePrimitive[] = [
      {
        kind: 'ARC',
        cx: 0.5,
        cy: 0.5,
        rx: 0.03,
        ry: 0.03,
        startAngle: Math.PI / 2,
        endAngle: Math.PI / 2 - rad40, // clockwise minor arc (would be 320° if only CCW normalized)
        layerIndex: 1,
      },
    ];
    // Midpoint at 70° in world Y-up / screen Y-down (cy - sin * r)
    const midAng = Math.PI / 2 - rad40 / 2;
    const probe = {
      x: 0.5 + Math.cos(midAng) * 0.03,
      y: 0.5 - Math.sin(midAng) * 0.03,
    };
    const nearest = findNearestCadArcElbow(probe, curves, {
      aspectRatio: 1,
      calibration: cal,
      maxDistIso: 0.02,
    });
    assert.ok(nearest, 'Expected reversed CW 40° CAD arc to be detected');
    assert.equal(nearest.sweepDeg, 40);

    const highlights = scanCadElbowsInViewport({
      curvePrimitives: curves,
      aspectRatio: 1,
      calibration: cal,
    });
    assert.equal(highlights.length, 1);
    assert.equal(highlights[0].sweepDeg, 40);
  });

  it('collapses beveled outer-heel 90° double-wall elbows to 1×90° and deduplicates wide 40° double-wall miters', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 10 },
    ];
    // Inner wall 90° sharp corner at (0.3, 0.3) going right -> down
    // Outer wall chamfered/beveled at (0.3, 0.25) -> (0.35, 0.3) -> down (two 45° turns over a short chamfer)
    const bevelSegments: PdfVectorSegment[] = [
      { p1: { x: 0.1, y: 0.3 }, p2: { x: 0.3, y: 0.3 }, lengthNorm: 0.2, layerIndex: 1 },
      { p1: { x: 0.3, y: 0.3 }, p2: { x: 0.3, y: 0.5 }, lengthNorm: 0.2, layerIndex: 1 },
      { p1: { x: 0.1, y: 0.25 }, p2: { x: 0.3, y: 0.25 }, lengthNorm: 0.2, layerIndex: 1 },
      { p1: { x: 0.3, y: 0.25 }, p2: { x: 0.35, y: 0.3 }, lengthNorm: Math.hypot(0.05, 0.05), layerIndex: 1 },
      { p1: { x: 0.35, y: 0.3 }, p2: { x: 0.35, y: 0.5 }, lengthNorm: 0.2, layerIndex: 1 },
    ];

    const bevelScan = scanCadElbowsInViewport({
      vectorSegments: bevelSegments,
      layers,
      aspectRatio: 1,
      calibration: cal,
    });
    assert.equal(bevelScan.length, 1, `Expected 1 collapsed 90° elbow, got ${bevelScan.length}`);
    assert.equal(bevelScan[0].sweepDeg, 90);

    // Also verify traceGiantDuctLine continues cleanly past the beveled heel to the downstream leg
    const tracedBevel = traceGiantDuctLine(bevelSegments, { x: 0.18, y: 0.275 }, { aspectRatio: 1, calibration: cal });
    assert.ok(tracedBevel);
    const maxY = Math.max(...tracedBevel.points.map((p) => p.y));
    assert.ok(maxY > 0.45, `Expected traceGiantDuctLine to traverse downstream leg past beveled heel, maxY=${maxY}`);

    // Wide double-wall 40° miter (0.068 iso wall width > old 0.048 threshold) -> must deduplicate to 1 elbow
    const rad40 = (40 * Math.PI) / 180;
    const dx = Math.cos(rad40) * 0.15;
    const dy = Math.sin(rad40) * 0.15;
    const wallW = 0.068;
    const outerApexY = 0.7 - wallW;
    const outerApexX = 0.55 + wallW * Math.tan(rad40 / 2);
    const wideMiterSegments: PdfVectorSegment[] = [
      { p1: { x: 0.35, y: 0.7 }, p2: { x: 0.55, y: 0.7 }, lengthNorm: 0.2, layerIndex: 1 },
      { p1: { x: 0.55, y: 0.7 }, p2: { x: 0.55 + dx, y: 0.7 + dy }, lengthNorm: 0.15, layerIndex: 1 },
      { p1: { x: 0.35, y: outerApexY }, p2: { x: outerApexX, y: outerApexY }, lengthNorm: outerApexX - 0.35, layerIndex: 1 },
      { p1: { x: outerApexX, y: outerApexY }, p2: { x: outerApexX + dx, y: outerApexY + dy }, lengthNorm: 0.15, layerIndex: 1 },
    ];
    const wideScan = scanCadElbowsInViewport({
      vectorSegments: wideMiterSegments,
      layers,
      aspectRatio: 1,
      calibration: cal,
    });
    assert.equal(wideScan.length, 1, `Expected wide double-wall 40° miter to pair into 1 elbow, got ${wideScan.length}`);
    assert.equal(wideScan[0].sweepDeg, 40);
  });

  it('keeps sharp 45° double-wall mitered corners sharp in traceGiantDuctLine instead of absorbing as ELBOW_ARC', () => {
    const rad45 = (45 * Math.PI) / 180;
    const dx = Math.cos(rad45) * 0.16;
    const dy = Math.sin(rad45) * 0.16;
    const wallW = 0.025;
    const outerApexY = 0.5 - wallW;
    // Outer diagonal offset upward-right along miter bisector (22.5°)
    const outerApexX = 0.4 + wallW * Math.tan(rad45 / 2);
    const miterSegs: PdfVectorSegment[] = [
      { p1: { x: 0.15, y: 0.5 }, p2: { x: 0.4, y: 0.5 }, lengthNorm: 0.25, layerIndex: 1 },
      { p1: { x: 0.4, y: 0.5 }, p2: { x: 0.4 + dx, y: 0.5 + dy }, lengthNorm: 0.16, layerIndex: 1 },
      { p1: { x: 0.15, y: outerApexY }, p2: { x: outerApexX, y: outerApexY }, lengthNorm: outerApexX - 0.15, layerIndex: 1 },
      { p1: { x: outerApexX, y: outerApexY }, p2: { x: outerApexX + dx, y: outerApexY + dy }, lengthNorm: 0.16, layerIndex: 1 },
    ];
    const traced = traceGiantDuctLine(miterSegs, { x: 0.25, y: 0.5 - wallW / 2 }, { aspectRatio: 1, calibration: cal });
    assert.ok(traced);
    assert.ok(traced.points.length >= 3, 'Expected traced path to include sharp miter corner and downstream leg');
    assert.equal(traced.segmentCurves?.length ?? 0, 0, 'Sharp 45° mitered legs must not emit a bogus ELBOW_ARC curve');
  });

  it('preserves 2×45° elbows on diagonal Z-runs, detects flanged/micro-gapped/tessellated 45° elbows, and traces unequal-leg 45° double walls', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 20 },
    ];

    // 1. Real diagonal 45° duct run (diagonal leg 0.085 iso > 0.058 iso): must emit 2×ELBOW_45, NOT OFFSET
    const diagRunAnalysis = analyzeDuctDraftPath({
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.2 },
        { x: 0.36, y: 0.26 },
        { x: 0.56, y: 0.26 },
      ],
      segments: [],
      calibration: cal,
      displayUnit: 'm',
      aspectRatio: 1,
      manualMeta: { shape: 'RECTANGULAR', widthMm: 300 },
    });
    const diagElbows45 = diagRunAnalysis.autoEvents.filter((e) => e.fittingType === 'ELBOW_45');
    assert.equal(diagElbows45.length, 2, 'Expected diagonal 45° run to emit 2×45° elbows (not swallowed by OFFSET)');
    assert.equal(diagRunAnalysis.autoEvents.some((e) => e.fittingType === 'OFFSET'), false);

    // 2. Flange-touched 45° corner (list.length === 3) + 0.0012 iso micro-gap 45° corner + 12-chord mirrored-style 45° arc
    const rad45 = (45 * Math.PI) / 180;
    const flangeSegments: PdfVectorSegment[] = [
      // Corner A: 45° bend at (0.2, 0.2) touched by transverse 0.025 iso flange line
      { p1: { x: 0.08, y: 0.2 }, p2: { x: 0.2, y: 0.2 }, lengthNorm: 0.12, layerIndex: 1 },
      { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.2 + Math.cos(rad45) * 0.1, y: 0.2 + Math.sin(rad45) * 0.1 }, lengthNorm: 0.1, layerIndex: 1 },
      { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.2, y: 0.225 }, lengthNorm: 0.025, layerIndex: 1 },
      // Corner B: 0.0012 iso micro-gap 45° bend near (0.45, 0.2)
      { p1: { x: 0.33, y: 0.2 }, p2: { x: 0.45, y: 0.2 }, lengthNorm: 0.12, layerIndex: 1 },
      { p1: { x: 0.4509, y: 0.2008 }, p2: { x: 0.4509 + Math.cos(rad45) * 0.1, y: 0.2008 + Math.sin(rad45) * 0.1 }, lengthNorm: 0.1, layerIndex: 1 },
    ];
    // Corner C: 12-chord tessellated 45° curve (3.75° per chord) near (0.7, 0.5)
    let cx = 0.6;
    let cy = 0.5;
    flangeSegments.push({ p1: { x: 0.48, y: 0.5 }, p2: { x: cx, y: cy }, lengthNorm: 0.12, layerIndex: 1 });
    for (let s = 1; s <= 12; s++) {
      const ang = (s * (45 / 12) * Math.PI) / 180;
      const nx = cx + Math.cos(ang) * 0.004;
      const ny = cy + Math.sin(ang) * 0.004;
      flangeSegments.push({ p1: { x: cx, y: cy }, p2: { x: nx, y: ny }, lengthNorm: 0.004, layerIndex: 1 });
      cx = nx;
      cy = ny;
    }
    flangeSegments.push({ p1: { x: cx, y: cy }, p2: { x: cx + Math.cos(rad45) * 0.12, y: cy + Math.sin(rad45) * 0.12 }, lengthNorm: 0.12, layerIndex: 1 });

    const vpScan = scanCadElbowsInViewport({
      vectorSegments: flangeSegments,
      layers,
      aspectRatio: 1,
      calibration: cal,
    });
    const scan45s = vpScan.filter((e) => Math.abs(e.sweepDeg - 45) <= 2);
    assert.equal(scan45s.length, 3, `Expected 3×45° elbows (flanged, micro-gapped, 12-chord curve), got ${vpScan.length}: ${JSON.stringify(vpScan.map((v) => v.sweepDeg))}`);

    // 3. Double-wall 45° elbow starting flush at transverse flange collar with unequal inner/outer leg lengths
    const u45x = Math.cos(rad45);
    const u45y = Math.sin(rad45);
    const w = 0.024;
    // Both walls flush at x = 0.3 with transverse flange line; upper outer wall takes 0.08 leg, lower inner wall splits at 0.02 + 0.06
    const unequalSegs: PdfVectorSegment[] = [
      { p1: { x: 0.1, y: 0.6 }, p2: { x: 0.3, y: 0.6 }, lengthNorm: 0.2, layerIndex: 1 },
      { p1: { x: 0.1, y: 0.6 + w }, p2: { x: 0.3, y: 0.6 + w }, lengthNorm: 0.2, layerIndex: 1 },
      { p1: { x: 0.3, y: 0.6 }, p2: { x: 0.3, y: 0.6 + w }, lengthNorm: w, layerIndex: 1 }, // flush flange collar
      { p1: { x: 0.3, y: 0.6 }, p2: { x: 0.3 + u45x * 0.09, y: 0.6 + u45y * 0.09 }, lengthNorm: 0.09, layerIndex: 1 },
      { p1: { x: 0.3, y: 0.6 + w }, p2: { x: 0.3 + u45x * 0.022, y: 0.6 + w + u45y * 0.022 }, lengthNorm: 0.022, layerIndex: 1 },
      { p1: { x: 0.3 + u45x * 0.022, y: 0.6 + w + u45y * 0.022 }, p2: { x: 0.3 + u45x * 0.09, y: 0.6 + w + u45y * 0.09 }, lengthNorm: 0.068, layerIndex: 1 },
    ];
    const unequalTrace = traceGiantDuctLine(unequalSegs, { x: 0.2, y: 0.6 + w / 2 }, { aspectRatio: 1, calibration: cal });
    assert.ok(unequalTrace, 'Expected double-wall 45° unequal-leg elbow to trace');
    const maxEndX = Math.max(...unequalTrace.points.map((p) => p.x));
    assert.ok(maxEndX > 0.35, `Expected traceGiantDuctLine to continue down 45° leg beyond x=0.35, got maxEndX=${maxEndX}`);
  });

  it('detects wide-duct concentric heel hover, heelSamples, throatSamples, and inferred width', () => {
    // 1000mm wide duct (cal 10m full height -> 0.1 iso = 1000mm): inner throat r=0.02 (200mm), outer heel r=0.12 (1200mm), centerline r=0.07 (700mm)
    const wideCurves: CadCurvePrimitive[] = [
      { kind: 'ARC', cx: 0.2, cy: 0.3, rx: 0.02, ry: 0.02, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      { kind: 'ARC', cx: 0.2, cy: 0.3, rx: 0.12, ry: 0.12, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
    ];
    // Hover directly on the OUTER HEEL ARC at 45° (centerdist = 0.12 -> 0.05 away from centerline r=0.07 > maxDist 0.016!)
    const heelProbe = {
      x: 0.2 + Math.cos(Math.PI / 4) * 0.12,
      y: 0.3 - Math.sin(Math.PI / 4) * 0.12,
    };
    const hit = findNearestCadArcElbow(heelProbe, wideCurves, {
      aspectRatio: 1,
      calibration: cal,
      maxDistIso: 0.016,
    });
    assert.ok(hit, 'Expected hovering directly on wide outer heel arc to detect the elbow');
    assert.equal(hit.sweepDeg, 90);
    assert.equal(hit.radiusMm, 700);
    assert.equal(hit.heelRadiusMm, 1200);
    assert.equal(hit.throatRadiusMm, 200);
    assert.equal(hit.inferredWidthMm, 1000);
    assert.ok(hit.heelSamples && hit.heelSamples.length >= 10);
    assert.ok(hit.throatSamples && hit.throatSamples.length >= 10);

    // Viewport highlights must also match when hovering right on the heel line
    const highlights = scanCadElbowsInViewport({
      curvePrimitives: wideCurves,
      aspectRatio: 1,
      calibration: cal,
    });
    assert.equal(highlights.length, 1);
    const vpHeelHit = findNearestCadElbowFromHighlights(heelProbe, highlights, 1, 0.016);
    assert.ok(vpHeelHit);
    assert.equal(vpHeelHit.heelRadiusMm, 1200);
  });

  it('fits PDF Bezier / tessellated circular curved elbows with radius and heel line detection without curvePrimitives', () => {
    // Construct double-wall 90° curved elbow purely from tessellated Bezier/polyline chords (no curvePrimitives)
    // Center at (0.3, 0.4), inner r=0.03 (300mm), outer heel r=0.07 (700mm) -> CL r=0.05 (500mm), W=400mm
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 40 },
    ];
    const segs: PdfVectorSegment[] = [];
    // Straight incoming tangent legs along x < 0.3 and outgoing legs downward y > 0.4
    segs.push({ p1: { x: 0.12, y: 0.33 }, p2: { x: 0.3, y: 0.33 }, lengthNorm: 0.18, layerIndex: 1 });
    segs.push({ p1: { x: 0.12, y: 0.37 }, p2: { x: 0.3, y: 0.37 }, lengthNorm: 0.18, layerIndex: 1 });
    segs.push({ p1: { x: 0.33, y: 0.4 }, p2: { x: 0.33, y: 0.56 }, lengthNorm: 0.16, layerIndex: 1 });
    segs.push({ p1: { x: 0.37, y: 0.4 }, p2: { x: 0.37, y: 0.56 }, lengthNorm: 0.16, layerIndex: 1 });

    // Approximate quarter-circle Bezier curves on PDF from top (90° = pi/2 world) to right (0° world)
    const k = 0.5522847498;
    const makeQuarterArcChords = (r: number) => {
      const p0 = { x: 0.3, y: 0.4 - r };
      const p1 = { x: 0.3 + r * k, y: 0.4 - r };
      const p2 = { x: 0.3 + r, y: 0.4 - r * k };
      const p3 = { x: 0.3 + r, y: 0.4 };
      const pts = tessellateCubicBezierNorm(p0, p1, p2, p3);
      assert.ok(pts.length >= 6, 'Expected cubic Bezier quarter-arc to tessellate into >= 6 vertices');
      for (let s = 1; s < pts.length; s++) {
        segs.push({
          p1: pts[s - 1],
          p2: pts[s],
          lengthNorm: Math.hypot(pts[s].x - pts[s - 1].x, pts[s].y - pts[s - 1].y),
          layerIndex: 1,
        });
      }
      const fit = fitCircularArcFromSamples(pts, 1, 1);
      assert.ok(fit, `Expected Bezier tessellation at r=${r} to fit a circular arc cleanly`);
      return pts;
    };

    const innerPts = makeQuarterArcChords(0.03);
    const outerPts = makeQuarterArcChords(0.07);

    const highlights = scanCadElbowsInViewport({
      curvePrimitives: [],
      vectorSegments: segs,
      layers,
      aspectRatio: 1,
      calibration: cal,
    });
    const arcHighlight = highlights.find((h) => h.kind === 'ARC');
    assert.ok(arcHighlight, 'Expected scanCadElbowsInViewport to promote tessellated PDF Bezier elbow to kind=ARC');
    assert.ok(Math.abs(arcHighlight.sweepDeg - 90) <= 3);
    assert.ok(Math.abs((arcHighlight.radiusMm ?? 0) - 500) <= 25, `Expected CL radius ~500mm, got ${arcHighlight.radiusMm}`);
    assert.ok(Math.abs((arcHighlight.heelRadiusMm ?? 0) - 700) <= 25, `Expected Heel radius ~700mm, got ${arcHighlight.heelRadiusMm}`);
    assert.ok(Math.abs((arcHighlight.inferredWidthMm ?? 0) - 400) <= 25, `Expected inferred W ~400mm, got ${arcHighlight.inferredWidthMm}`);
    assert.ok(arcHighlight.heelSamples && arcHighlight.heelSamples.length >= 6);
    assert.ok(arcHighlight.throatSamples && arcHighlight.throatSamples.length >= 6);

    // Direct findNearestCadArcElbow with empty curvePrimitives hovering near the outer heel chord
    const heelMid = outerPts[Math.floor(outerPts.length / 2)];
    const innerMid = innerPts[Math.floor(innerPts.length / 2)];
    assert.ok(heelMid && innerMid);
    const directHit = findNearestCadArcElbow(heelMid, [], {
      aspectRatio: 1,
      calibration: cal,
      maxDistIso: 0.018,
      vectorSegments: segs,
    });
    assert.ok(directHit, 'Expected findNearestCadArcElbow to detect PDF/tessellated elbow when hovering outer heel arc');
    assert.ok(Math.abs((directHit.heelRadiusMm ?? 0) - 700) <= 25);
  });

  it('infers outer heel role vs centerline for an unpaired outer heel arc paired with straight inner walls and identifies miter heel corners', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 10 },
    ];
    // Single curved outer HEEL arc at center (0.4, 0.5), r=0.07 (700mm), from 0 to pi/2 (right to top)
    // Inner duct wall sits 0.04 (400mm) INSIDE the arc along both tangent exits -> CL R = 500mm, RH = 700mm
    const heelOnlyCurve: CadCurvePrimitive[] = [
      { kind: 'ARC', cx: 0.4, cy: 0.5, rx: 0.07, ry: 0.07, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
    ];
    const throatWalls: PdfVectorSegment[] = [
      // Outer tangent extensions
      { p1: { x: 0.25, y: 0.43 }, p2: { x: 0.4, y: 0.43 }, lengthNorm: 0.15, layerIndex: 1 },
      { p1: { x: 0.47, y: 0.5 }, p2: { x: 0.47, y: 0.65 }, lengthNorm: 0.15, layerIndex: 1 },
      // Inner sharp throat walls inset by W=0.04
      { p1: { x: 0.25, y: 0.47 }, p2: { x: 0.43, y: 0.47 }, lengthNorm: 0.18, layerIndex: 1 },
      { p1: { x: 0.43, y: 0.47 }, p2: { x: 0.43, y: 0.65 }, lengthNorm: 0.18, layerIndex: 1 },
    ];

    const heelMid = {
      x: 0.4 + Math.cos(Math.PI / 4) * 0.07,
      y: 0.5 - Math.sin(Math.PI / 4) * 0.07,
    };
    const hit = findNearestCadArcElbow(heelMid, heelOnlyCurve, {
      aspectRatio: 1,
      calibration: cal,
      maxDistIso: 0.018,
      vectorSegments: throatWalls,
    });
    assert.ok(hit);
    assert.equal(hit.heelRole, 'OUTER_HEEL_ARC');
    assert.equal(hit.heelRadiusMm, 700);
    assert.equal(hit.radiusMm, 500);
    assert.equal(hit.inferredWidthMm, 400);
    assert.ok(hit.heelSamples && hit.throatSamples);

    // Paired 90° mitered elbow: outer heel corner (0.65, 0.2) vs inner throat corner (0.60, 0.25), W=500mm
    const miterSegs: PdfVectorSegment[] = [
      { p1: { x: 0.45, y: 0.2 }, p2: { x: 0.65, y: 0.2 }, lengthNorm: 0.2, layerIndex: 1 },
      { p1: { x: 0.65, y: 0.2 }, p2: { x: 0.65, y: 0.4 }, lengthNorm: 0.2, layerIndex: 1 },
      { p1: { x: 0.45, y: 0.25 }, p2: { x: 0.60, y: 0.25 }, lengthNorm: 0.15, layerIndex: 1 },
      { p1: { x: 0.60, y: 0.25 }, p2: { x: 0.60, y: 0.4 }, lengthNorm: 0.15, layerIndex: 1 },
    ];
    const miterScan = scanCadElbowsInViewport({
      vectorSegments: miterSegs,
      layers,
      aspectRatio: 1,
      calibration: cal,
    });
    assert.equal(miterScan.length, 1);
    const m = miterScan[0];
    assert.equal(m.kind, 'MITER');
    assert.equal(m.sweepDeg, 90);
    assert.ok(m.heelCorner && Math.hypot(m.heelCorner.x - 0.65, m.heelCorner.y - 0.2) < 1e-4, 'Expected outer corner (0.65,0.2) as heelCorner');
    assert.ok(m.throatCorner && Math.hypot(m.throatCorner.x - 0.60, m.throatCorner.y - 0.25) < 1e-4, 'Expected inner corner (0.60,0.25) as throatCorner');
    assert.equal(m.inferredWidthMm, 500);

    // Hovering right on the mitered heel corner must select this elbow
    const hoveredMiterHeel = findNearestCadElbowFromHighlights({ x: 0.651, y: 0.201 }, miterScan, 1, 0.015);
    assert.ok(hoveredMiterHeel);
    assert.equal(hoveredMiterHeel.id, m.id);
  });

  it('ignores non-duct layer arcs, door-swing arcs with radial door leaves, and floating decorative arcs while keeping real duct elbows', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 20 },
      { index: 2, name: 'A-DOOR', color: '#94A3B8', defaultVisible: true, entityCount: 15 },
    ];
    // Pad >= 24 filler segments so dense-PDF unlayered arc heuristics also activate
    const vectorSegments: PdfVectorSegment[] = [];
    for (let i = 0; i < 24; i++) {
      const y = 0.90 + i * 0.002;
      vectorSegments.push({ p1: { x: 0.05, y }, p2: { x: 0.09, y }, lengthNorm: 0.04, layerIndex: 0 });
    }
    // Unlayered radial door-leaf segment from door hinge (0.25, 0.30) to arc endpoint (0.29, 0.30)
    vectorSegments.push({ p1: { x: 0.25, y: 0.30 }, p2: { x: 0.29, y: 0.30 }, lengthNorm: 0.04, layerIndex: 0 });
    // Tangent straight duct walls connected to real unlayered 90° duct arc at (0.70, 0.55), r=0.05
    vectorSegments.push({ p1: { x: 0.60, y: 0.50 }, p2: { x: 0.70, y: 0.50 }, lengthNorm: 0.10, layerIndex: 0 });
    vectorSegments.push({ p1: { x: 0.75, y: 0.55 }, p2: { x: 0.75, y: 0.68 }, lengthNorm: 0.13, layerIndex: 0 });

    const curvePrimitives: CadCurvePrimitive[] = [
      // 1) Explicit A-DOOR arc (must be skipped)
      { kind: 'ARC', cx: 0.12, cy: 0.30, rx: 0.04, ry: 0.04, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 2 },
      // 2) Unlayered door swing arc with radial door leaf segment (must be skipped)
      { kind: 'ARC', cx: 0.25, cy: 0.30, rx: 0.04, ry: 0.04, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 0 },
      // 3) Floating decorative 90° arc on unlayered drawing with no concentric mate or tangent wall (must be skipped)
      { kind: 'ARC', cx: 0.48, cy: 0.30, rx: 0.04, ry: 0.04, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 0 },
      // 4) Real 45° elbow on M-Supply layer (must be preserved)
      { kind: 'ARC', cx: 0.20, cy: 0.65, rx: 0.05, ry: 0.05, startAngle: 0, endAngle: Math.PI / 4, layerIndex: 1 },
      // 5) Real unlayered 90° elbow with tangent straight duct walls (must be preserved)
      { kind: 'ARC', cx: 0.70, cy: 0.55, rx: 0.05, ry: 0.05, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 0 },
    ];

    const hits = scanCadElbowsInViewport({
      curvePrimitives,
      vectorSegments,
      layers,
      aspectRatio: 1,
      calibration: cal,
      boundsNorm: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    });

    assert.equal(hits.length, 2, `Expected only the 2 real duct elbows, got ${JSON.stringify(hits.map((h) => ({ cx: h.centerPoint?.x, sweep: h.sweepDeg })))}`);
    assert.ok(hits.some((h) => Math.abs(h.sweepDeg - 45) <= 2 && Math.abs((h.centerPoint?.x ?? -1) - 0.20) < 0.01));
    assert.ok(hits.some((h) => Math.abs(h.sweepDeg - 90) <= 2 && Math.abs((h.centerPoint?.x ?? -1) - 0.70) < 0.01));
  });

  it('uses cached spatial lookups and >4000-segment endpoint box prefiltering accurately even with extreme out-of-bounds segments', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 4600 },
    ];
    const vectorSegments: PdfVectorSegment[] = [];
    // Populate 4500 background segments outside the ROI + 2 extreme out-of-bounds entities
    vectorSegments.push({ p1: { x: -1e7, y: 1e7 }, p2: { x: -1e7 + 1, y: 1e7 }, lengthNorm: 1, layerIndex: 1 });
    vectorSegments.push({ p1: { x: 1e7, y: -1e7 }, p2: { x: 1e7, y: -1e7 + 1 }, lengthNorm: 1, layerIndex: 1 });
    for (let i = 0; i < 4500; i++) {
      const y = 0.02 + (i % 40) * 0.002;
      vectorSegments.push({ p1: { x: 0.02, y }, p2: { x: 0.05, y }, lengthNorm: 0.03, layerIndex: 1 });
    }
    // Paired 90° miter elbow inside ROI around (0.65, 0.55)
    vectorSegments.push(
      { p1: { x: 0.50, y: 0.55 }, p2: { x: 0.65, y: 0.55 }, lengthNorm: 0.15, layerIndex: 1 },
      { p1: { x: 0.65, y: 0.55 }, p2: { x: 0.65, y: 0.70 }, lengthNorm: 0.15, layerIndex: 1 },
      { p1: { x: 0.50, y: 0.59 }, p2: { x: 0.61, y: 0.59 }, lengthNorm: 0.11, layerIndex: 1 },
      { p1: { x: 0.61, y: 0.59 }, p2: { x: 0.61, y: 0.70 }, lengthNorm: 0.11, layerIndex: 1 }
    );

    const curves: CadCurvePrimitive[] = [];
    for (let i = 0; i < 20; i++) {
      const cx = 0.1 + (i % 5) * 0.05;
      curves.push({
        kind: 'ARC',
        cx,
        cy: 0.15,
        rx: 0.015,
        ry: 0.015,
        startAngle: 0,
        endAngle: Math.PI / 2,
        layerIndex: 1,
      });
    }
    // Concentric pair inside ROI at (0.30, 0.60)
    curves.push(
      { kind: 'ARC', cx: 0.30, cy: 0.60, rx: 0.02, ry: 0.02, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      { kind: 'ARC', cx: 0.30, cy: 0.60, rx: 0.04, ry: 0.04, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 }
    );

    const scan1 = scanCadElbowsInViewport({
      curvePrimitives: curves,
      vectorSegments,
      layers,
      aspectRatio: 1,
      calibration: cal,
      boundsNorm: { minX: 0.22, maxX: 0.75, minY: 0.48, maxY: 0.75 },
    });
    const scan2 = scanCadElbowsInViewport({
      curvePrimitives: curves,
      vectorSegments,
      layers,
      aspectRatio: 1,
      calibration: cal,
      boundsNorm: { minX: 0.22, maxX: 0.75, minY: 0.48, maxY: 0.75 },
    });

    assert.equal(scan1.length, 2);
    assert.deepEqual(scan1.map((s) => s.id), scan2.map((s) => s.id));
    assert.ok(scan1.some((s) => s.kind === 'ARC' && s.sweepDeg === 90));
    assert.ok(scan1.some((s) => s.kind === 'MITER' && s.sweepDeg === 90));

    // Repeated hover probes reuse curveCenterSpatial + arcMateMemo + cached vecSpatial
    const probePt = {
      x: 0.30 + Math.cos(Math.PI / 4) * 0.03,
      y: 0.60 - Math.sin(Math.PI / 4) * 0.03,
    };
    const hitA = findNearestCadArcElbow(probePt, curves, {
      aspectRatio: 1,
      calibration: cal,
      vectorSegments,
      maxDistIso: 0.025,
    });
    const hitB = findNearestCadArcElbow(probePt, curves, {
      aspectRatio: 1,
      calibration: cal,
      vectorSegments,
      maxDistIso: 0.025,
    });
    assert.ok(hitA && hitB);
    assert.equal(hitA.sweepDeg, 90);
    assert.equal(hitA.inferredWidthMm, 200);
    assert.equal(hitB.inferredWidthMm, hitA.inferredWidthMm);
  });

  it('restricts CAD elbow detection exclusively to layers marked as Duct (rejects Flex, Diffuser/Grille, and Ignore)', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 10 },
      { index: 2, name: 'M-FLEX', color: '#A78BFA', defaultVisible: true, entityCount: 10 },
      { index: 3, name: 'M-CDFF', color: '#FFB300', defaultVisible: true, entityCount: 10 },
      { index: 4, name: 'CUSTOM-ARCH', color: '#94A3B8', defaultVisible: true, entityCount: 10 },
    ];
    const layerRoles = {
      'M-Supply': 'DUCT' as const,
      'M-FLEX': 'FLEX' as const,
      'M-CDFF': 'DIFFUSER' as const,
      'CUSTOM-ARCH': 'IGNORE' as const,
    };

    const arcs: CadCurvePrimitive[] = [
      // Rigid Duct arc on M-Supply (layer 1)
      { kind: 'ARC', cx: 0.20, cy: 0.25, rx: 0.04, ry: 0.04, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      { kind: 'ARC', cx: 0.20, cy: 0.25, rx: 0.07, ry: 0.07, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      // Flex arc on M-FLEX (layer 2) -> must NOT detect as elbow
      { kind: 'ARC', cx: 0.45, cy: 0.25, rx: 0.04, ry: 0.04, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 2 },
      { kind: 'ARC', cx: 0.45, cy: 0.25, rx: 0.07, ry: 0.07, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 2 },
      // Diffuser arc on M-CDFF (layer 3) -> must NOT detect as elbow
      { kind: 'ARC', cx: 0.70, cy: 0.25, rx: 0.04, ry: 0.04, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 3 },
      { kind: 'ARC', cx: 0.70, cy: 0.25, rx: 0.07, ry: 0.07, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 3 },
      // Arc on CUSTOM-ARCH (layer 4)
      { kind: 'ARC', cx: 0.45, cy: 0.65, rx: 0.04, ry: 0.04, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 4 },
      { kind: 'ARC', cx: 0.45, cy: 0.65, rx: 0.07, ry: 0.07, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 4 },
    ];

    const miterOnCustom: PdfVectorSegment[] = [
      { p1: { x: 0.65, y: 0.60 }, p2: { x: 0.80, y: 0.60 }, lengthNorm: 0.15, layerIndex: 4 },
      { p1: { x: 0.80, y: 0.60 }, p2: { x: 0.80, y: 0.75 }, lengthNorm: 0.15, layerIndex: 4 },
      { p1: { x: 0.65, y: 0.64 }, p2: { x: 0.76, y: 0.64 }, lengthNorm: 0.11, layerIndex: 4 },
      { p1: { x: 0.76, y: 0.64 }, p2: { x: 0.76, y: 0.75 }, lengthNorm: 0.11, layerIndex: 4 },
    ];

    const initialElbows = scanCadElbowsInViewport({
      curvePrimitives: arcs,
      vectorSegments: miterOnCustom,
      layers,
      layerRoles,
      aspectRatio: 1,
      calibration: cal,
    });
    assert.equal(initialElbows.length, 1);
    assert.ok(Math.abs((initialElbows[0].centerPoint?.x ?? 0) - 0.20) < 0.01);

    // Direct hover probe over M-FLEX arc must return null
    const flexProbe = {
      x: 0.45 + Math.cos(Math.PI / 4) * 0.055,
      y: 0.25 - Math.sin(Math.PI / 4) * 0.055,
    };
    const flexHit = findNearestCadArcElbow(flexProbe, arcs, {
      aspectRatio: 1,
      calibration: cal,
      layers,
      layerRoles,
      maxDistIso: 0.025,
    });
    assert.equal(flexHit, null);

    // Marking CUSTOM-ARCH as 'DUCT' enables both the arc elbow and miter elbow on layer 4
    const updatedRoles = { ...layerRoles, 'CUSTOM-ARCH': 'DUCT' as const, 'M-Supply': 'IGNORE' as const };
    const updatedElbows = scanCadElbowsInViewport({
      curvePrimitives: arcs,
      vectorSegments: miterOnCustom,
      layers,
      layerRoles: updatedRoles,
      aspectRatio: 1,
      calibration: cal,
    });
    assert.equal(updatedElbows.length, 2);
    assert.ok(updatedElbows.some((e) => e.kind === 'ARC' && Math.abs((e.centerPoint?.x ?? 0) - 0.45) < 0.01));
    assert.ok(updatedElbows.some((e) => e.kind === 'MITER'));
  });

  it('ignores elbows whose center is inside a Diffuser/Grille shape and rejects paired arcs with radius > 4x gap', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply', color: '#38BDF8', defaultVisible: true, entityCount: 20 },
      { index: 2, name: 'M-DIFF-GRILLE', color: '#FFB300', defaultVisible: true, entityCount: 10 },
    ];
    const layerRoles = {
      'M-Supply': 'DUCT' as const,
      'M-DIFF-GRILLE': 'DIFFUSER' as const,
    };

    const vectorShapes: CadDetectedShape[] = [
      {
        id: 'diff-box-1',
        kind: 'POLYGON',
        closed: true,
        layerIndex: 2,
        points: [
          { x: 0.14, y: 0.14 },
          { x: 0.26, y: 0.14 },
          { x: 0.26, y: 0.26 },
          { x: 0.14, y: 0.26 },
        ],
        totalLengthNorm: 0.48,
        minX: 0.14,
        minY: 0.14,
        maxX: 0.26,
        maxY: 0.26,
      },
    ];

    const curves: CadCurvePrimitive[] = [
      // 1) Paired arc on M-Supply whose center & arc sit INSIDE the Diffuser/Grille box (must be ignored)
      { kind: 'ARC', cx: 0.20, cy: 0.20, rx: 0.02, ry: 0.02, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      { kind: 'ARC', cx: 0.20, cy: 0.20, rx: 0.035, ry: 0.035, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      // 2) Paired arc with radius > 4x gap (rIn=0.045, rOut=0.055 -> gap=0.010, R_CL=0.050 -> 5x gap, must be rejected)
      { kind: 'ARC', cx: 0.50, cy: 0.20, rx: 0.045, ry: 0.045, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      { kind: 'ARC', cx: 0.50, cy: 0.20, rx: 0.055, ry: 0.055, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      // 3) Valid paired duct elbow outside Diffuser/Grille shape with radius <= 4x gap (rIn=0.03, rOut=0.06 -> gap=0.03, R_CL=0.045 -> 1.5x)
      { kind: 'ARC', cx: 0.72, cy: 0.20, rx: 0.03, ry: 0.03, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
      { kind: 'ARC', cx: 0.72, cy: 0.20, rx: 0.06, ry: 0.06, startAngle: 0, endAngle: Math.PI / 2, layerIndex: 1 },
    ];

    // Miter elbow on M-Supply whose center sits INSIDE the Diffuser/Grille box (must be ignored)
    const vectorSegments: PdfVectorSegment[] = [
      { p1: { x: 0.16, y: 0.18 }, p2: { x: 0.21, y: 0.18 }, lengthNorm: 0.05, layerIndex: 1 },
      { p1: { x: 0.21, y: 0.18 }, p2: { x: 0.21, y: 0.23 }, lengthNorm: 0.05, layerIndex: 1 },
      { p1: { x: 0.16, y: 0.22 }, p2: { x: 0.19, y: 0.22 }, lengthNorm: 0.03, layerIndex: 1 },
      { p1: { x: 0.19, y: 0.22 }, p2: { x: 0.19, y: 0.25 }, lengthNorm: 0.03, layerIndex: 1 },
    ];

    const scanned = scanCadElbowsInViewport({
      curvePrimitives: curves,
      vectorSegments,
      vectorShapes,
      layers,
      layerRoles,
      aspectRatio: 1,
      calibration: cal,
      boundsNorm: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
    });
    assert.equal(scanned.length, 1, `Expected only valid elbow, got ${JSON.stringify(scanned.map((s) => s.id))}`);
    assert.equal(scanned[0].kind, 'ARC');
    assert.ok(Math.abs((scanned[0].centerPoint?.x ?? 0) - 0.72) < 0.01);

    // Direct findNearestCadArcElbow inside Diffuser/Grille box -> null
    const insideDiffHit = findNearestCadArcElbow(
      { x: 0.20 + Math.cos(Math.PI / 4) * 0.0275, y: 0.20 - Math.sin(Math.PI / 4) * 0.0275 },
      curves,
      {
        aspectRatio: 1,
        calibration: cal,
        vectorSegments,
        vectorShapes,
        layers,
        layerRoles,
        maxDistIso: 0.025,
      }
    );
    assert.equal(insideDiffHit, null);

    // Direct findNearestCadArcElbow on >4x radius/gap paired arc -> null
    const slimPairHit = findNearestCadArcElbow(
      { x: 0.50 + Math.cos(Math.PI / 4) * 0.05, y: 0.20 - Math.sin(Math.PI / 4) * 0.05 },
      curves,
      {
        aspectRatio: 1,
        calibration: cal,
        vectorSegments,
        vectorShapes,
        layers,
        layerRoles,
        maxDistIso: 0.025,
      }
    );
    assert.equal(slimPairHit, null);

    // Direct findNearestCadArcElbow on valid paired elbow -> succeeds
    const validHit = findNearestCadArcElbow(
      { x: 0.72 + Math.cos(Math.PI / 4) * 0.045, y: 0.20 - Math.sin(Math.PI / 4) * 0.045 },
      curves,
      {
        aspectRatio: 1,
        calibration: cal,
        vectorSegments,
        vectorShapes,
        layers,
        layerRoles,
        maxDistIso: 0.025,
      }
    );
    assert.ok(validHit);
    assert.ok(Math.abs((validHit.centerPoint?.x ?? 0) - 0.72) < 0.01);
  });
});


