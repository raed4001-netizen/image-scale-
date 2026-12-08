import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CadCurvePrimitive, PageCalibration, ProjectLayerRolesMap } from '../types/scalemeter';
import {
  computeElbowArcLengthMm,
  centerlineToHeelRadiusMm,
  heelToCenterlineRadiusMm,
} from './smartDuctPathEngine';
import { resolveDuctVertexFittingDisplayNameAndInfo } from './hvacFittingAutoNameInfo';
import {
  confirmPickedArcWidthWithSecondArc,
  createElbowEntitiesFromPickedResolution,
  pickCadArcNearPoint,
  resolvePickedCadArcElbow,
} from './ductArcPickEngine';

// Calibration: 1.0 normalized page height = 10,000 mm (10 m) -> rIso = 0.06 == 600 mm
const CAL_10M: PageCalibration = {
  id: 'proj-1:0',
  projectId: 'proj-1',
  pageIndex: 0,
  p1: { x: 0.5, y: 0 },
  p2: { x: 0.5, y: 1 },
  realLength: 10,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 0,
};

function makeArc(params: {
  cx: number;
  cy: number;
  rMm: number;
  startDeg: number;
  endDeg: number;
  aspect?: number;
  layerIndex?: number;
}): CadCurvePrimitive {
  const aspect = params.aspect ?? 1;
  const rIso = params.rMm / 10000;
  return {
    kind: 'ARC',
    cx: params.cx,
    cy: params.cy,
    rx: rIso / aspect,
    ry: rIso,
    startAngle: (params.startDeg * Math.PI) / 180,
    endAngle: (params.endDeg * Math.PI) / 180,
    layerIndex: params.layerIndex ?? 0,
  };
}

function pointOnArc(arc: CadCurvePrimitive, deg: number, aspect = 1) {
  const rad = (deg * Math.PI) / 180;
  return {
    x: arc.cx + Math.cos(rad) * arc.rx,
    y: arc.cy - Math.sin(rad) * arc.ry,
  };
}

describe('ductArcPickEngine (Tap arc to set elbow)', () => {
  it('picks CAD arcs on any non-IGNORE layer and excludes IGNORE or hidden layers', () => {
    const arcFittings = makeArc({ cx: 0.3, cy: 0.4, rMm: 600, startDeg: 0, endDeg: 90, layerIndex: 2 });
    const arcIgnored = makeArc({ cx: 0.3, cy: 0.4, rMm: 600, startDeg: 0, endDeg: 90, layerIndex: 4 });
    const tapNearMid = pointOnArc(arcFittings, 45);

    const layerRoles: ProjectLayerRolesMap = {
      2: 'DIFFUSER', // any layer NOT set to IGNORE must still be selectable
      4: 'IGNORE',
    };

    const hitAllowed = pickCadArcNearPoint(tapNearMid, [arcIgnored, arcFittings], {
      aspectRatio: 1,
      calibration: CAL_10M,
      layerRoles,
      maxDistIso: 0.02,
    });
    assert.ok(hitAllowed, 'Arc on non-IGNORE layer should snap cleanly');
    assert.equal(hitAllowed.curveIndex, 1);
    assert.equal(hitAllowed.pickedRadiusMm, 600);
    assert.equal(hitAllowed.sweepDeg, 90);

    const hitHidden = pickCadArcNearPoint(tapNearMid, [arcFittings], {
      aspectRatio: 1,
      calibration: CAL_10M,
      layerRoles,
      hiddenLayerIndices: new Set([2]),
      maxDistIso: 0.02,
    });
    assert.equal(hitHidden, null, 'Hidden layer arc should be ignored');

    const namedRoles: ProjectLayerRolesMap = {
      'A-WALL': 'IGNORE',
    };
    const namedLayers = [
      { index: 2, name: 'M-MISC', color: '#38bdf8', defaultVisible: true, entityCount: 1 },
      { index: 4, name: 'A-WALL', color: '#94a3b8', defaultVisible: true, entityCount: 1 },
    ];
    const hitNamed = pickCadArcNearPoint(tapNearMid, [arcIgnored, arcFittings], {
      aspectRatio: 1,
      calibration: CAL_10M,
      layers: namedLayers,
      layerRoles: namedRoles,
      maxDistIso: 0.02,
    });
    assert.ok(hitNamed, 'Arc on non-IGNORE named layer should be picked');
    assert.equal(hitNamed.curveIndex, 1);
  });

  it('reads exact isotropic mm radius across non-square aspect ratios (rx, ry, calibration)', () => {
    const aspect = 1.6;
    const arc45 = makeArc({ cx: 0.5, cy: 0.5, rMm: 450, startDeg: 15, endDeg: 60, aspect, layerIndex: 7 });
    const tap = pointOnArc(arc45, 37, aspect);

    const hit = pickCadArcNearPoint(tap, [arc45], {
      aspectRatio: aspect,
      calibration: CAL_10M,
      maxDistIso: 0.015,
    });
    assert.ok(hit);
    assert.equal(hit.pickedRadiusMm, 450);
    assert.equal(hit.sweepDeg, 45);
  });

  for (const angleDeg of [90, 45] as const) {
    it(`tapping inner (Throat), center, and outer (Heel) ${angleDeg}° concentric arcs produces the EXACT same elbow`, () => {
      // Duct width W = 400mm: Throat = 400mm, Center = 600mm, Heel = 800mm
      const innerArc = makeArc({ cx: 0.25, cy: 0.65, rMm: 400, startDeg: 0, endDeg: angleDeg, layerIndex: 1 });
      const centerArc = makeArc({ cx: 0.25, cy: 0.65, rMm: 600, startDeg: 0, endDeg: angleDeg, layerIndex: 3 });
      const outerArc = makeArc({ cx: 0.25, cy: 0.65, rMm: 800, startDeg: 0, endDeg: angleDeg, layerIndex: 1 });
      const curves = [innerArc, centerArc, outerArc];

      const tapInner = pointOnArc(innerArc, angleDeg * 0.5);
      const tapCenter = pointOnArc(centerArc, angleDeg * 0.5);
      const tapOuter = pointOnArc(outerArc, angleDeg * 0.5);

      const mInner = pickCadArcNearPoint(tapInner, curves, {
        aspectRatio: 1,
        calibration: CAL_10M,
        maxDistIso: 0.015,
      });
      const mCenter = pickCadArcNearPoint(tapCenter, curves, {
        aspectRatio: 1,
        calibration: CAL_10M,
        maxDistIso: 0.015,
      });
      const mOuter = pickCadArcNearPoint(tapOuter, curves, {
        aspectRatio: 1,
        calibration: CAL_10M,
        maxDistIso: 0.015,
      });

      assert.ok(mInner && mCenter && mOuter);
      assert.equal(mInner.pickedRadiusMm, 400);
      assert.equal(mCenter.pickedRadiusMm, 600);
      assert.equal(mOuter.pickedRadiusMm, 800);

      const resInner = resolvePickedCadArcElbow({
        primaryArc: mInner,
        curvePrimitives: curves,
        ductWidthMm: 400,
        aspectRatio: 1,
        calibration: CAL_10M,
      });
      const resCenter = resolvePickedCadArcElbow({
        primaryArc: mCenter,
        curvePrimitives: curves,
        ductWidthMm: 400,
        aspectRatio: 1,
        calibration: CAL_10M,
      });
      const resOuter = resolvePickedCadArcElbow({
        primaryArc: mOuter,
        curvePrimitives: curves,
        ductWidthMm: 400,
        aspectRatio: 1,
        calibration: CAL_10M,
      });

      assert.equal(resInner.role, 'THROAT');
      assert.equal(resCenter.role, 'CENTER');
      assert.equal(resOuter.role, 'HEEL');
      assert.equal(resInner.needsRoleChoice, false);
      assert.equal(resCenter.needsRoleChoice, false);
      assert.equal(resOuter.needsRoleChoice, false);

      const eInner = createElbowEntitiesFromPickedResolution({
        resolution: resInner,
        segmentIndex: 0,
        vertexIndex: 1,
      });
      const eCenter = createElbowEntitiesFromPickedResolution({
        resolution: resCenter,
        segmentIndex: 0,
        vertexIndex: 1,
      });
      const eOuter = createElbowEntitiesFromPickedResolution({
        resolution: resOuter,
        segmentIndex: 0,
        vertexIndex: 1,
      });

      const expectedArcLen = computeElbowArcLengthMm(600, angleDeg);

      for (const e of [eInner, eCenter, eOuter]) {
        assert.equal(e.vertexEvent.throatRadiusMm, 400);
        assert.equal(e.vertexEvent.arcRadiusMm, 600);
        assert.equal(e.vertexEvent.heelRadiusMm, 800);
        assert.equal(e.vertexEvent.angleDeg, angleDeg);
        assert.equal(e.vertexEvent.arcLengthMm, expectedArcLen);
        assert.equal(e.vertexEvent.radiusSource, 'picked from drawing');

        assert.equal(e.segmentCurve.throatRadiusMm, 400);
        assert.equal(e.segmentCurve.arcRadiusMm, 600);
        assert.equal(e.segmentCurve.heelRadiusMm, 800);
        assert.equal(e.segmentCurve.angleDeg, angleDeg);
        assert.equal(e.segmentCurve.arcLengthMm, expectedArcLen);
        assert.equal(e.segmentCurve.radiusSource, 'picked from drawing');
      }

      // Geometry endpoints & apex must also match identically
      assert.ok(Math.abs((eInner.segmentCurve.apex?.x ?? 0) - (eOuter.segmentCurve.apex?.x ?? 0)) < 1e-6);
      assert.ok(Math.abs((eCenter.segmentCurve.apex?.y ?? 0) - (eOuter.segmentCurve.apex?.y ?? 0)) < 1e-6);
      assert.ok(Math.abs(resInner.startPoint.x - resOuter.startPoint.x) < 1e-6);
      assert.ok(Math.abs(resInner.endPoint.y - resCenter.endPoint.y) < 1e-6);

      // Verify label includes Elbow, angle, Heel R, Heel L, CL R, Throat, CL L, and 'picked from drawing'
      const expectedHeelArcLen = computeElbowArcLengthMm(800, angleDeg);
      assert.ok(resInner.label.includes('Elbow'));
      assert.ok(resInner.label.includes('Throat 400mm'));
      assert.ok(resInner.label.includes('CL R 600mm'));
      assert.ok(resInner.label.includes('Heel R 800mm'));
      assert.ok(resInner.label.includes(`Heel L ${expectedHeelArcLen}mm`));
      assert.ok(resInner.label.includes(`${angleDeg}°`));
      assert.ok(resInner.label.includes(`CL L ${expectedArcLen}mm`));
      assert.ok(resInner.label.includes('picked from drawing'));

      const fittingDisplay = resolveDuctVertexFittingDisplayNameAndInfo({
        event: eInner.vertexEvent,
        baseMeta: { shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, elbowRadiusMode: 'CENTERLINE' },
        language: 'en',
        dimUnit: 'mm',
      });
      assert.ok(fittingDisplay.displayInfo.includes('Throat 400mm'));
      assert.ok(fittingDisplay.displayInfo.includes('Heel R 800mm'));
      assert.ok(fittingDisplay.displayInfo.includes(`Heel L ${expectedHeelArcLen}mm`));
      assert.ok(fittingDisplay.displayInfo.includes('picked from drawing'));
    });

    it(`tapping isolated inner, center, or outer ${angleDeg}° single arcs with 3-button role choice produces the exact same elbow`, () => {
      const innerOnly = [makeArc({ cx: 0.3, cy: 0.5, rMm: 400, startDeg: 0, endDeg: angleDeg })];
      const centerOnly = [makeArc({ cx: 0.3, cy: 0.5, rMm: 600, startDeg: 0, endDeg: angleDeg })];
      const outerOnly = [makeArc({ cx: 0.3, cy: 0.5, rMm: 800, startDeg: 0, endDeg: angleDeg })];

      const mInner = pickCadArcNearPoint(pointOnArc(innerOnly[0], angleDeg * 0.5), innerOnly, {
        aspectRatio: 1,
        calibration: CAL_10M,
      })!;
      const mCenter = pickCadArcNearPoint(pointOnArc(centerOnly[0], angleDeg * 0.5), centerOnly, {
        aspectRatio: 1,
        calibration: CAL_10M,
      })!;
      const mOuter = pickCadArcNearPoint(pointOnArc(outerOnly[0], angleDeg * 0.5), outerOnly, {
        aspectRatio: 1,
        calibration: CAL_10M,
      })!;

      // With W = 400mm, R = 600 or 800 is >= 0.65 * W => asks user with 3 buttons
      const autoCenter = resolvePickedCadArcElbow({
        primaryArc: mCenter,
        curvePrimitives: centerOnly,
        ductWidthMm: 400,
        aspectRatio: 1,
        calibration: CAL_10M,
      });
      assert.equal(autoCenter.needsRoleChoice, true);

      // Compare explicit button selection for Inner (Throat), Center, and Outer (Heel)
      const rInner = resolvePickedCadArcElbow({
        primaryArc: mInner,
        curvePrimitives: innerOnly,
        ductWidthMm: 400,
        aspectRatio: 1,
        calibration: CAL_10M,
        explicitRole: 'THROAT',
      });
      const rCenter = resolvePickedCadArcElbow({
        primaryArc: mCenter,
        curvePrimitives: centerOnly,
        ductWidthMm: 400,
        aspectRatio: 1,
        calibration: CAL_10M,
        explicitRole: 'CENTER',
      });
      const rOuter = resolvePickedCadArcElbow({
        primaryArc: mOuter,
        curvePrimitives: outerOnly,
        ductWidthMm: 400,
        aspectRatio: 1,
        calibration: CAL_10M,
        explicitRole: 'HEEL',
      });

      // Verify radii strictly match centerlineToHeelRadiusMm & heelToCenterlineRadiusMm
      assert.equal(centerlineToHeelRadiusMm(400, 400), rInner.arcRadiusMm);
      assert.equal(centerlineToHeelRadiusMm(600, 400), rCenter.heelRadiusMm);
      assert.equal(heelToCenterlineRadiusMm(800, 400), rOuter.arcRadiusMm);

      assert.deepEqual(
        {
          throat: rInner.throatRadiusMm,
          center: rInner.arcRadiusMm,
          heel: rInner.heelRadiusMm,
          angle: rInner.angleDeg,
          len: rInner.arcLengthMm,
          src: rInner.radiusSource,
        },
        {
          throat: rCenter.throatRadiusMm,
          center: rCenter.arcRadiusMm,
          heel: rCenter.heelRadiusMm,
          angle: rCenter.angleDeg,
          len: rCenter.arcLengthMm,
          src: rCenter.radiusSource,
        }
      );
      assert.deepEqual(
        {
          throat: rOuter.throatRadiusMm,
          center: rOuter.arcRadiusMm,
          heel: rOuter.heelRadiusMm,
          angle: rOuter.angleDeg,
          len: rOuter.arcLengthMm,
          src: rOuter.radiusSource,
        },
        {
          throat: rCenter.throatRadiusMm,
          center: rCenter.arcRadiusMm,
          heel: rCenter.heelRadiusMm,
          angle: rCenter.angleDeg,
          len: rCenter.arcLengthMm,
          src: rCenter.radiusSource,
        }
      );
    });
  }

  it('auto-classifies a very tight single arc (R < 0.65 * W) as Throat against duct width', () => {
    // Duct width W = 600mm, tight inner radius R = 300mm (< 0.65 * 600 = 390mm)
    const tightArc = makeArc({ cx: 0.3, cy: 0.4, rMm: 300, startDeg: 0, endDeg: 90 });
    const picked = pickCadArcNearPoint(pointOnArc(tightArc, 45), [tightArc], {
      aspectRatio: 1,
      calibration: CAL_10M,
    })!;
    const res = resolvePickedCadArcElbow({
      primaryArc: picked,
      curvePrimitives: [tightArc],
      ductWidthMm: 600,
      aspectRatio: 1,
      calibration: CAL_10M,
    });
    assert.equal(res.role, 'THROAT');
    assert.equal(res.classificationSource, 'RADIUS_VS_WIDTH');
    assert.equal(res.needsRoleChoice, false);
    assert.equal(res.throatRadiusMm, 300);
    assert.equal(res.arcRadiusMm, 600);
    assert.equal(res.heelRadiusMm, 900);
  });

  it('confirms duct width when tapping a second concentric wall arc and rejects unrelated non-concentric arcs', () => {
    const inner = makeArc({ cx: 0.3, cy: 0.4, rMm: 400, startDeg: 0, endDeg: 90 });
    const outer = makeArc({ cx: 0.3, cy: 0.4, rMm: 850, startDeg: 0, endDeg: 90 });
    const unrelated = makeArc({ cx: 0.75, cy: 0.8, rMm: 500, startDeg: 0, endDeg: 90 });

    const allCurves = [inner, outer, unrelated];
    const mInner = pickCadArcNearPoint(pointOnArc(inner, 45), allCurves, {
      aspectRatio: 1,
      calibration: CAL_10M,
    })!;
    const mOuter = pickCadArcNearPoint(pointOnArc(outer, 45), allCurves, {
      aspectRatio: 1,
      calibration: CAL_10M,
    })!;
    const mUnrelated = pickCadArcNearPoint(pointOnArc(unrelated, 45), allCurves, {
      aspectRatio: 1,
      calibration: CAL_10M,
    })!;

    // Unknown width on first tap -> asks user
    const firstRes = resolvePickedCadArcElbow({
      primaryArc: mInner,
      curvePrimitives: [inner],
      aspectRatio: 1,
      calibration: CAL_10M,
    });
    assert.equal(firstRes.needsRoleChoice, true);

    // Tapping opposite wall confirms W = 850 - 400 = 450 mm
    const confirmed = confirmPickedArcWidthWithSecondArc({
      firstArc: mInner,
      secondArc: mOuter,
      aspectRatio: 1,
      calibration: CAL_10M,
    });
    assert.ok(confirmed);
    assert.equal(confirmed.confirmedWidthMm, 450);
    assert.equal(confirmed.throatRadiusMm, 400);
    assert.equal(confirmed.arcRadiusMm, 625);
    assert.equal(confirmed.heelRadiusMm, 850);
    assert.equal(confirmed.classificationSource, 'SECOND_ARC_TAP');
    assert.equal(confirmed.needsRoleChoice, false);
    assert.equal(confirmed.radiusSource, 'picked from drawing');

    // Non-concentric second tap returns null so workspace picks the new arc fresh
    const rejected = confirmPickedArcWidthWithSecondArc({
      firstArc: mInner,
      secondArc: mUnrelated,
      aspectRatio: 1,
      calibration: CAL_10M,
    });
    assert.equal(rejected, null);
  });
});
