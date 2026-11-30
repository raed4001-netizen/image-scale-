import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDuctAirflowMetrics,
  parseCfmFromCadText,
  resolveRunSectionsWithElevations,
} from './hvacSectionSizingEngine';
import { PageCalibration } from '../types/scalemeter';

describe('hvacSectionSizingEngine', () => {
  const cal: PageCalibration = {
    id: 'p:0',
    projectId: 'p',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10, // 10m full height
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  it('parses CFM, L/s, and CMH annotations accurately', () => {
    assert.equal(parseCfmFromCadText('CD-1 450 CFM'), 450);
    assert.equal(parseCfmFromCadText('SA-2 1,200 cfm'), 1200);
    assert.equal(parseCfmFromCadText('500 L/s'), 1059);
    assert.equal(parseCfmFromCadText('1000 CMH'), 589);
    assert.equal(parseCfmFromCadText('600x400'), undefined);
  });

  it('carries mid-run Reducer size forward and adds ΔEL vertical riser length + elbows + GI area', () => {
    // Seg 0: (0.1,0.2)->(0.4,0.2) = 3.0m @ 800x400, EL 3200
    // Seg 1: (0.4,0.2)->(0.7,0.2) = 3.0m reducer 800x400 -> 500x300 (avg perim (2.4+1.6)/2 = 2.0m)
    //        + ΔEL at vertex 1: 3200 -> 2400 = +0.8m riser @ 2.4m perim, +2 elbows
    // Seg 2: (0.7,0.2)->(0.9,0.2) = 2.0m @ 500x300 (perim 1.6m) carried forward automatically!
    const summary = resolveRunSectionsWithElevations(
      [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.2 },
        { x: 0.7, y: 0.2 },
        { x: 0.9, y: 0.2 },
      ],
      {
        shape: 'RECTANGULAR',
        widthMm: 800,
        heightMm: 400,
        elevationMm: 3200,
        cfm: 2400,
        segmentCurves: [
          {
            segmentIndex: 1,
            kind: 'REDUCER',
            endWidthMm: 500,
            endHeightMm: 300,
          },
        ],
        events: [
          {
            vertexIndex: 1,
            fittingType: 'NONE',
            downstreamElevationMm: 2400,
          },
        ],
      },
      cal,
      1
    );

    assert.equal(summary.hasSizeChanges, true);
    assert.equal(summary.hasElevationChanges, true);
    assert.ok(Math.abs(summary.horizontalLengthMeters - 8.0) < 0.02);
    assert.ok(Math.abs(summary.riserLengthMeters - 0.8) < 0.01);
    assert.ok(Math.abs(summary.totalLengthMeters - 8.8) < 0.02);
    assert.equal(summary.riserElbowsCount, 2);

    // Carried forward downstream size on Seg 2 must be 500x300 (24 Ga vs Seg 0 22 Ga)
    assert.equal(summary.sections[0].sizeText, '800×400');
    assert.equal(summary.sections[0].gaugeLabel, '22 Ga');
    assert.equal(summary.sections[2].sizeText, '500×300');
    assert.equal(summary.sections[2].gaugeLabel, '24 Ga');

    // Seg 0 area = 3.0 * 2.4 = 7.20 m²
    // Seg 1 area = 3.0 * 2.0 + 0.8 * 2.4 = 6.0 + 1.92 = 7.92 m²
    // Seg 2 area = 2.0 * 1.6 = 3.20 m² -> total 18.32 m²
    assert.ok(Math.abs(summary.totalSurfaceAreaSqM - 18.32) < 0.05);
  });

  it('flags high velocity when CFM exceeds SMACNA recommended velocity for duct size', () => {
    // 300x200mm = 0.06 m², 1800 CFM = 0.8495 m³/s => ~14.16 m/s (HIGH_VEL!)
    const high = computeDuctAirflowMetrics('RECTANGULAR', 300, 200, undefined, 1800);
    assert.equal(high.velocityStatus, 'HIGH_VEL');
    assert.ok((high.velocityMs ?? 0) > 13);
    assert.ok((high.frictionPaPerM ?? 0) > 1);

    // 600x400mm = 0.24 m², 2400 CFM = 1.1327 m³/s => ~4.72 m/s (OK)
    const ok = computeDuctAirflowMetrics('RECTANGULAR', 600, 400, undefined, 2400);
    assert.equal(ok.velocityStatus, 'OK');
    assert.ok(Math.abs((ok.velocityMs ?? 0) - 4.72) < 0.1);
  });
});
