import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCadRadialMeasurementPayload,
  buildThreePointArcMeasurementPayload,
  buildTwoPointArcBySweep,
  findNearestRadialPrimitive,
  formatRadialMeasurementBadgeLines,
  solveSmartTwoPointArc,
  transformCurveMeasurementGeometry,
} from './radialArcMeasureEngine';
import { computeCurveMeasurementMetrics } from './geometry';
import {
  CadCurvePrimitive,
  MeasurementItem,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';

const ASPECT_WIDE = 1600 / 1000; // 1.6

const CAL_MM: PageCalibration = {
  id: 'proj:0',
  projectId: 'proj',
  pageIndex: 0,
  p1: { x: 0.1, y: 0.5 },
  p2: { x: 0.1, y: 0.9 }, // 0.4 height = 4000 mm => 10000 mm per normalized height
  realLength: 4000,
  unit: 'mm',
  pageWidthPx: 1600,
  pageHeightPx: 1000,
  updatedAt: 1,
};

describe('radialArcMeasureEngine', () => {
  it('snaps to a CAD CIRCLE rim and center and computes exact calibrated R, Ø, L, Area', () => {
    // True isotropic circle in 1600x1000: rIso = 0.05 (500 mm) => rx = 0.05 / 1.6 = 0.03125, ry = 0.05
    const circle: CadCurvePrimitive = {
      kind: 'CIRCLE',
      cx: 0.5,
      cy: 0.5,
      rx: 0.05 / ASPECT_WIDE,
      ry: 0.05,
      startAngle: 0,
      endAngle: Math.PI * 2,
      layerIndex: 2,
    };

    const rimCursor = { x: 0.5 + 0.05 / ASPECT_WIDE + 0.002, y: 0.5 };
    const hitRim = findNearestRadialPrimitive(rimCursor, [circle], {
      aspectRatio: ASPECT_WIDE,
      maxDistIso: 0.02,
    });
    assert.ok(hitRim, 'Expected CAD circle hit near rim');
    assert.equal(hitRim.kind, 'CIRCLE');
    assert.equal(hitRim.sweepDeg, 360);
    assert.ok(Math.abs(hitRim.radiusIso - 0.05) < 1e-6);

    // Also snaps when cursor clicks near circle center
    const centerHit = findNearestRadialPrimitive({ x: 0.501, y: 0.501 }, [circle], {
      aspectRatio: ASPECT_WIDE,
      maxDistIso: 0.02,
    });
    assert.ok(centerHit, 'Expected CAD circle hit near center');
    assert.equal(centerHit.kind, 'CIRCLE');

    const payload = buildCadRadialMeasurementPayload(hitRim, 'DIFF');
    const item: MeasurementItem = {
      id: 'm1',
      projectId: 'proj',
      pageIndex: 0,
      type: 'CURVE',
      points: payload.points,
      label: payload.label,
      color: '#00E5FF',
      strokeWidth: 2,
      createdAt: 1,
      curveMeta: payload.curveMeta,
    };
    const metrics = computeCurveMeasurementMetrics(item, 1600, 1000, CAL_MM, 'mm', 'en');
    assert.ok(metrics.calibrated);
    assert.ok(Math.abs((metrics.radiusValue ?? 0) - 500) < 0.5);
    assert.equal(metrics.radiusText, '500.0 mm');
    assert.equal(metrics.diameterText, '1000.0 mm');
    assert.ok(Math.abs(metrics.lengthValue - 2 * Math.PI * 500) < 1);

    const lines = formatRadialMeasurementBadgeLines(metrics, {
      title: 'DIFF',
      closed: true,
      language: 'en',
    });
    assert.equal(lines[0], 'DIFF');
    assert.match(lines[1], /^R 500\.0 mm · Ø 1000\.0 mm$/);
  });

  it('respects hiddenLayerIndices and preserves >180° CAD ARC sweep', () => {
    const hiddenCircle: CadCurvePrimitive = {
      kind: 'CIRCLE',
      cx: 0.3,
      cy: 0.3,
      rx: 0.04 / ASPECT_WIDE,
      ry: 0.04,
      startAngle: 0,
      endAngle: Math.PI * 2,
      layerIndex: 5,
    };
    const majorArc: CadCurvePrimitive = {
      kind: 'ARC',
      cx: 0.6,
      cy: 0.5,
      rx: 0.08 / ASPECT_WIDE,
      ry: 0.08,
      startAngle: 0,
      endAngle: Math.PI * 1.5, // 270 deg CCW
      layerIndex: 1,
    };

    const hiddenHit = findNearestRadialPrimitive(
      { x: 0.3 + 0.04 / ASPECT_WIDE, y: 0.3 },
      [hiddenCircle],
      {
        aspectRatio: ASPECT_WIDE,
        hiddenLayerIndices: new Set([5]),
      }
    );
    assert.equal(hiddenHit, null);

    // Query near top-left rim of the 270° arc (angle = 135°)
    const rad135 = (135 * Math.PI) / 180;
    const probe = {
      x: 0.6 + (Math.cos(rad135) * 0.08) / ASPECT_WIDE,
      y: 0.5 - Math.sin(rad135) * 0.08,
    };
    const arcHit = findNearestRadialPrimitive(probe, [majorArc], {
      aspectRatio: ASPECT_WIDE,
      maxDistIso: 0.02,
    });
    assert.ok(arcHit, 'Expected hit on 270° CAD arc');
    assert.equal(arcHit.kind, 'ARC');
    assert.equal(arcHit.sweepDeg, 270);
    assert.ok(Math.abs(arcHit.arcLengthIso - 0.08 * Math.PI * 1.5) < 1e-4);
  });

  it('builds 3-point radial arc payload that dynamically tracks radius, diameter, sweep, and arc length', () => {
    // 90 deg quarter-circle of radius 0.06 iso centered at (0.5, 0.5)
    const r = 0.06;
    const p1 = { x: 0.5 + r / ASPECT_WIDE, y: 0.5 };
    const mid = {
      x: 0.5 + (Math.cos(Math.PI / 4) * r) / ASPECT_WIDE,
      y: 0.5 - Math.sin(Math.PI / 4) * r,
    };
    const p2 = { x: 0.5, y: 0.5 - r };

    const payload = buildThreePointArcMeasurementPayload(p1, mid, p2, ASPECT_WIDE);
    assert.equal(payload.points.length, 3);
    assert.equal(payload.curveMeta.kind, 'ARC');
    assert.equal(payload.curveMeta.lengthIso, undefined);

    const item: MeasurementItem = {
      id: 'arc-3pt',
      projectId: 'proj',
      pageIndex: 0,
      type: 'CURVE',
      points: payload.points,
      label: '',
      color: '#34D399',
      strokeWidth: 2,
      createdAt: 1,
      curveMeta: payload.curveMeta,
    };

    const metrics = computeCurveMeasurementMetrics(item, 1600, 1000, CAL_MM, 'mm', 'en');
    assert.ok(metrics.calibrated);
    assert.ok(Math.abs((metrics.radiusValue ?? 0) - 600) < 1);
    assert.ok(Math.abs((metrics.sweepDeg ?? 0) - 90) < 0.2);
    assert.ok(Math.abs(metrics.lengthValue - 600 * (Math.PI / 2)) < 2);

    const lines = formatRadialMeasurementBadgeLines(metrics, { language: 'en' });
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^Elbow 90\.0°$/);
    assert.match(lines[1], /Heel R 600\.0 mm · Heel L 942\.\d mm/);

    // When optional ductWidthMm is set on an open centerline arc, Heel R & Heel L offset outward by W/2
    const clMetrics = computeCurveMeasurementMetrics(
      { ...item, curveMeta: { ...item.curveMeta!, ductWidthMm: 400 } },
      1600,
      1000,
      CAL_MM,
      'mm',
      'en'
    );
    const clLines = formatRadialMeasurementBadgeLines(clMetrics, { language: 'en' });
    assert.match(clLines[0], /^Elbow 90\.0°$/);
    assert.match(clLines[1], /Heel R 800\.0 mm · Heel L 1256\.\d mm · CL R 600\.0 mm/);
  });

  it('builds exact 90° elbow quarter-circle and 180° half-circle from 2 endpoint clicks', () => {
    const p1 = { x: 0.4, y: 0.5 };
    const p2 = { x: 0.4 + 0.1 / ASPECT_WIDE, y: 0.5 }; // chord = 0.1 iso (1000 mm)

    const elbow90 = buildTwoPointArcBySweep(p1, p2, 90, 1, ASPECT_WIDE);
    assert.ok(elbow90.valid);
    assert.ok(Math.abs(elbow90.sweepDeg - 90) < 0.2);
    assert.ok(Math.abs((elbow90.radiusIso ?? 0) - 0.1 / Math.SQRT2) < 1e-4);

    const half180 = buildTwoPointArcBySweep(p1, p2, 180, -1, ASPECT_WIDE);
    assert.ok(half180.valid);
    assert.ok(Math.abs(half180.sweepDeg - 180) < 0.2);
    assert.ok(Math.abs((half180.radiusIso ?? 0) - 0.05) < 1e-4);
    assert.ok(Math.abs((half180.centerNorm?.x ?? 0) - (p1.x + p2.x) * 0.5) < 1e-4);
    assert.ok(Math.abs((half180.centerNorm?.y ?? 0) - 0.5) < 1e-4);
  });

  it('AUTO_2PT snaps between Tip 1 and Tip 2 of a CAD ARC elbow', () => {
    const r = 0.09;
    const elbowArc: CadCurvePrimitive = {
      kind: 'ARC',
      cx: 0.5,
      cy: 0.6,
      rx: r / ASPECT_WIDE,
      ry: r,
      startAngle: 0,
      endAngle: Math.PI / 2,
      layerIndex: 1,
    };
    const tip1 = { x: 0.5 + r / ASPECT_WIDE + 0.002, y: 0.6 };
    const tip2 = { x: 0.5, y: 0.6 - r - 0.002 };
    const res = solveSmartTwoPointArc(tip1, tip2, {
      aspectRatio: ASPECT_WIDE,
      mode: 'AUTO_2PT',
      curvePrimitives: [elbowArc],
    });
    assert.ok(res.valid);
    assert.equal(res.source, 'CAD_ARC');
    assert.ok(Math.abs(res.sweepDeg - 90) < 1);
    assert.ok(Math.abs((res.radiusIso ?? 0) - r) < 1e-3);
  });

  it('AUTO_2PT fits a PDF tessellated 16-segment curved elbow heel between Tip 1 and Tip 2', () => {
    const cx = 0.35;
    const cy = 0.7;
    const r = 0.12;
    const segs: PdfVectorSegment[] = [];
    for (let i = 0; i < 16; i++) {
      const a1 = (Math.PI / 2) * (i / 16);
      const a2 = (Math.PI / 2) * ((i + 1) / 16);
      const p1 = { x: cx + (Math.cos(a1) * r) / ASPECT_WIDE, y: cy - Math.sin(a1) * r };
      const p2 = { x: cx + (Math.cos(a2) * r) / ASPECT_WIDE, y: cy - Math.sin(a2) * r };
      segs.push({
        p1,
        p2,
        lengthNorm: Math.hypot(p2.x - p1.x, p2.y - p1.y),
        layerIndex: 0,
      });
    }
    const tip1 = segs[0].p1;
    const tip2 = segs[segs.length - 1].p2;

    const res = solveSmartTwoPointArc(tip1, tip2, {
      aspectRatio: ASPECT_WIDE,
      mode: 'AUTO_2PT',
      vectorSegments: segs,
    });
    assert.ok(res.valid);
    assert.equal(res.source, 'VECTOR_CHAIN');
    assert.ok(Math.abs(res.sweepDeg - 90) < 1.5);
    assert.ok(Math.abs((res.radiusIso ?? 0) - r) < 1e-3);
    // Midpoint must sit outward toward the heel, never flipped inward
    assert.ok(res.points[1].x > cx && res.points[1].y < cy);
  });

  it('AUTO_2PT infers outward heel side from two straight tangent duct legs at Tip 1 and Tip 2', () => {
    // Corner at (0.6, 0.2), Tip 1 at (0.6 - 0.1/aspect, 0.2) horizontal leg, Tip 2 at (0.6, 0.2 + 0.1) vertical leg
    const dx = 0.1 / ASPECT_WIDE;
    const tip1 = { x: 0.6 - dx, y: 0.2 };
    const tip2 = { x: 0.6, y: 0.3 };
    const segs: PdfVectorSegment[] = [
      { p1: { x: 0.6 - 2.5 * dx, y: 0.2 }, p2: tip1, lengthNorm: 1.5 * dx },
      { p1: { x: 0.6, y: 0.45 }, p2: tip2, lengthNorm: 0.15 },
    ];
    const res = solveSmartTwoPointArc(tip1, tip2, {
      aspectRatio: ASPECT_WIDE,
      mode: 'AUTO_2PT',
      side: -1, // even if fallback side is opposite, tangent corner must force outward toward (0.6, 0.2)
      vectorSegments: segs,
    });
    assert.ok(res.valid);
    assert.equal(res.source, 'TANGENT_CORNER');
    assert.ok(Math.abs(res.sweepDeg - 90) < 1);
    // Arc midpoint must bow up-right toward corner (0.6, 0.2), i.e., above chord midpoint (x > midX, y < midY)
    const midChordX = (tip1.x + tip2.x) * 0.5;
    const midChordY = (tip1.y + tip2.y) * 0.5;
    assert.ok(res.points[1].x > midChordX && res.points[1].y < midChordY);
  });

  it('transformCurveMeasurementGeometry flips bulge side and converts cleanly between 90°, 180°, and 360°', () => {
    const p1 = { x: 0.3, y: 0.5 };
    const p2 = { x: 0.3 + 0.1 / ASPECT_WIDE, y: 0.5 };
    const init = buildTwoPointArcBySweep(p1, p2, 90, 1, ASPECT_WIDE);
    const flipped = transformCurveMeasurementGeometry(init.points, { kind: 'ARC', closed: false }, 'FLIP', ASPECT_WIDE);
    assert.ok(flipped);
    assert.ok((flipped.points[1].y - 0.5) * (init.points[1].y - 0.5) < 0, 'Expected opposite bulge side');

    const to180 = transformCurveMeasurementGeometry(flipped.points, flipped.curveMeta, 'SET_180', ASPECT_WIDE);
    assert.ok(to180);
    assert.equal(to180.points.length, 3);
    assert.equal(to180.curveMeta.closed, false);

    const to360 = transformCurveMeasurementGeometry(to180.points, to180.curveMeta, 'SET_360', ASPECT_WIDE);
    assert.ok(to360);
    assert.equal(to360.curveMeta.closed, true);
    assert.equal(to360.curveMeta.sweepDeg, 360);
    assert.ok(Math.abs((to360.curveMeta.radiusIso ?? 0) - 0.05) < 1e-4);
  });
});

