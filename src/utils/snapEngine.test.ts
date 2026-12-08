import test from 'node:test';
import assert from 'node:assert/strict';
import { MeasurementItem, NormalizedPoint } from '../types/scalemeter';
import {
  applyCommonAngleSnap,
  clampCommonAngleThresholdDeg,
  DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
  DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
  findMagneticSnap,
  formatVisualPolarAngleDeg,
} from './snapEngine';

function pointAtAngle(
  anchor: NormalizedPoint,
  deg: number,
  radius = 0.2,
  aspectRatio = 1
): NormalizedPoint {
  const rad = (deg * Math.PI) / 180;
  return {
    x: anchor.x + (Math.cos(rad) * radius) / aspectRatio,
    y: anchor.y + Math.sin(rad) * radius,
  };
}

test('applyCommonAngleSnap snaps 90-degree cardinal increments within threshold and leaves intermediate angles free', () => {
  const anchor = { x: 0.5, y: 0.5 };
  const opts = { threshold90Deg: 5, threshold45Deg: 4 };

  for (const cardinal of [0, 90, 180, 270]) {
    // Inside threshold (+3.5 deg and -4.9 deg)
    for (const offset of [3.5, -4.9]) {
      const raw = pointAtAngle(anchor, cardinal + offset);
      const res = applyCommonAngleSnap(anchor, raw, 1, opts);
      assert.equal(res.snapped, true, `Expected ${cardinal + offset}° to snap`);
      assert.equal(res.snappedAngleDeg, cardinal);
      assert.equal(res.incrementKind, '90');
      const snappedDeg =
        (((Math.atan2(res.point.y - anchor.y, res.point.x - anchor.x) * 180) / Math.PI) % 360 +
          360) %
        360;
      assert.ok(
        Math.abs(snappedDeg - cardinal) < 1e-6 || Math.abs(snappedDeg - cardinal - 360) < 1e-6,
        `Expected angle ~${cardinal}, got ${snappedDeg}`
      );
    }

    // Outside threshold (+6.2 deg and -7 deg)
    for (const offset of [6.2, -7]) {
      const raw = pointAtAngle(anchor, cardinal + offset);
      const res = applyCommonAngleSnap(anchor, raw, 1, opts);
      assert.equal(res.snapped, false, `Expected ${cardinal + offset}° to remain free`);
      assert.equal(res.snappedAngleDeg, null);
      assert.equal(res.incrementKind, null);
      assert.deepEqual(res.point, raw);
    }
  }
});

test('applyCommonAngleSnap snaps 45-degree diagonal increments within threshold and preserves radial distance', () => {
  const anchor = { x: 0.5, y: 0.5 };
  const radius = 0.18;
  const opts = { threshold90Deg: 5, threshold45Deg: 4 };

  for (const diag of [45, 135, 225, 315]) {
    const rawInside = pointAtAngle(anchor, diag - 3.2, radius);
    const resInside = applyCommonAngleSnap(anchor, rawInside, 1, opts);
    assert.equal(resInside.snapped, true, `Expected ${diag - 3.2}° to snap to ${diag}°`);
    assert.equal(resInside.snappedAngleDeg, diag);
    assert.equal(resInside.incrementKind, '45');
    const actualDist = Math.hypot(resInside.point.x - anchor.x, resInside.point.y - anchor.y);
    assert.ok(Math.abs(actualDist - radius) < 1e-6);

    const rawOutside = pointAtAngle(anchor, diag + 5.5, radius);
    const resOutside = applyCommonAngleSnap(anchor, rawOutside, 1, opts);
    assert.equal(resOutside.snapped, false, `Expected ${diag + 5.5}° to stay free`);
    assert.equal(resOutside.incrementKind, null);
  }
});

test('applyCommonAngleSnap honors independent 45° vs 90° sensitivity thresholds and 0° disable', () => {
  const anchor = { x: 0.5, y: 0.5 };

  // Wide 90° threshold (9°), tight 45° threshold (2°)
  const resWide90 = applyCommonAngleSnap(anchor, pointAtAngle(anchor, 83), 1, {
    threshold90Deg: 9,
    threshold45Deg: 2,
  });
  assert.equal(resWide90.snapped, true);
  assert.equal(resWide90.snappedAngleDeg, 90);
  assert.equal(resWide90.incrementKind, '90');

  const resMissedTight45 = applyCommonAngleSnap(anchor, pointAtAngle(anchor, 42), 1, {
    threshold90Deg: 9,
    threshold45Deg: 2,
  });
  assert.equal(resMissedTight45.snapped, false);

  const resHitTight45 = applyCommonAngleSnap(anchor, pointAtAngle(anchor, 43.4), 1, {
    threshold90Deg: 9,
    threshold45Deg: 2,
  });
  assert.equal(resHitTight45.snapped, true);
  assert.equal(resHitTight45.snappedAngleDeg, 45);
  assert.equal(resHitTight45.incrementKind, '45');

  // Disabling 45° diagonals (threshold45Deg = 0) while keeping 90° active
  const resDisabled45 = applyCommonAngleSnap(anchor, pointAtAngle(anchor, 45), 1, {
    threshold90Deg: 6,
    threshold45Deg: 0,
  });
  assert.equal(resDisabled45.snapped, false);
  const resStill90 = applyCommonAngleSnap(anchor, pointAtAngle(anchor, 356), 1, {
    threshold90Deg: 6,
    threshold45Deg: 0,
  });
  assert.equal(resStill90.snapped, true);
  assert.equal(resStill90.snappedAngleDeg, 0);
  assert.equal(resStill90.incrementKind, '90');
});

test('applyCommonAngleSnap compensates for non-square aspect ratio and clamps out-of-bounds points', () => {
  const anchor = { x: 0.5, y: 0.5 };
  const aspect = 16 / 9;

  const raw45 = pointAtAngle(anchor, 42.5, 0.2, aspect);
  const res45 = applyCommonAngleSnap(anchor, raw45, aspect, {
    threshold90Deg: 5,
    threshold45Deg: 4,
  });
  assert.equal(res45.snapped, true);
  assert.equal(res45.snappedAngleDeg, 45);
  const dxScreen = (res45.point.x - anchor.x) * aspect;
  const dyScreen = res45.point.y - anchor.y;
  assert.ok(Math.abs(dxScreen - dyScreen) < 1e-6);

  // Near top edge clamping to [0, 1]
  const nearTop = { x: 0.5, y: 0.05 };
  const rawExceeding = { x: 0.502, y: -0.05 };
  const clamped = applyCommonAngleSnap(nearTop, rawExceeding, aspect);
  assert.equal(clamped.snapped, true);
  assert.equal(clamped.snappedAngleDeg, 270);
  assert.ok(clamped.point.y >= 0 && clamped.point.y <= 1);
  assert.ok(clamped.point.x >= 0 && clamped.point.x <= 1);
});

test('applyCommonAngleSnap handles degenerate zero-length points and threshold sanitization helpers', () => {
  const anchor = { x: 0.4, y: 0.6 };
  const zeroRes = applyCommonAngleSnap(anchor, { x: 0.4, y: 0.6 }, 1.4);
  assert.equal(zeroRes.snapped, false);
  assert.equal(zeroRes.rawAngleDeg, null);
  assert.equal(zeroRes.snappedAngleDeg, null);

  assert.equal(clampCommonAngleThresholdDeg(undefined, DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG), 5);
  assert.equal(clampCommonAngleThresholdDeg(-3, DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG), 0);
  assert.equal(clampCommonAngleThresholdDeg(24, DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG), 15);
  assert.equal(clampCommonAngleThresholdDeg(3.6, DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG), 3.5);

  assert.equal(formatVisualPolarAngleDeg(0), 0);
  assert.equal(formatVisualPolarAngleDeg(315), 45);
  assert.equal(formatVisualPolarAngleDeg(270), 90);
  assert.equal(formatVisualPolarAngleDeg(180), 180);
});

test('applyCommonAngleSnap intersects snapped polar ray with sliding CAD edge segment when close', () => {
  const anchor = { x: 0.2, y: 0.5 };
  const wallSeg = {
    p1: { x: 0.65, y: 0.2 },
    p2: { x: 0.65, y: 0.8 },
  };
  const raw = { x: 0.642, y: 0.485 };
  const res = applyCommonAngleSnap(anchor, raw, 1, {
    threshold90Deg: 5,
    threshold45Deg: 4,
    edgeSegment: wallSeg,
    maxEdgeAlignIso: 0.025,
  });
  assert.equal(res.snapped, true);
  assert.equal(res.snappedAngleDeg, 0);
  assert.ok(Math.abs(res.point.x - 0.65) < 1e-6);
  assert.ok(Math.abs(res.point.y - 0.5) < 1e-6);
});

test('findMagneticSnap snaps to existing measurement midpoints and segment edges (including ELBOW_ARC)', () => {
  const existingRun: MeasurementItem = {
    id: 'm-snap',
    projectId: 'p1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.5, y: 0.2 },
      { x: 0.7, y: 0.4 },
    ],
    label: 'Run',
    color: '#00E5FF',
    createdAt: 1,
    ductMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 400,
      heightMm: 300,
      events: [],
      segmentCurves: [
        { segmentIndex: 1, kind: 'ELBOW_ARC', apex: { x: 0.64, y: 0.26 } },
      ],
    },
  };

  // Near midpoint of straight segment 0 -> MIDPOINT at (0.3, 0.2)
  const midSnap = findMagneticSnap(
    { x: 0.303, y: 0.204 },
    null,
    [existingRun],
    undefined,
    [],
    [],
    null,
    1000,
    1000,
    15
  );
  assert.ok(midSnap);
  assert.equal(midSnap.kind, 'MIDPOINT');
  assert.ok(Math.abs(midSnap.point.x - 0.3) < 1e-6);
  assert.ok(Math.abs(midSnap.point.y - 0.2) < 1e-6);

  // Near quarter point of straight segment 0 -> EDGE at (0.2, 0.2)
  const edgeSnap = findMagneticSnap(
    { x: 0.2, y: 0.205 },
    null,
    [existingRun],
    undefined,
    [],
    [],
    null,
    1000,
    1000,
    15
  );
  assert.ok(edgeSnap);
  assert.equal(edgeSnap.kind, 'EDGE');
  assert.ok(Math.abs(edgeSnap.point.x - 0.2) < 1e-6);
  assert.ok(Math.abs(edgeSnap.point.y - 0.2) < 1e-6);

  // Near apex of curved ELBOW_ARC segment 1 -> snaps onto curved arc EDGE
  const arcSnap = findMagneticSnap(
    { x: 0.643, y: 0.263 },
    null,
    [existingRun],
    undefined,
    [],
    [],
    null,
    1000,
    1000,
    15
  );
  assert.ok(arcSnap);
  assert.equal(arcSnap.kind, 'EDGE');
  assert.ok(Math.hypot(arcSnap.point.x - 0.64, arcSnap.point.y - 0.26) < 0.01);
});

