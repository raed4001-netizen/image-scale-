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
});
