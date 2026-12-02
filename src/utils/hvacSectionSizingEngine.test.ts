import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  cfmToLps,
  computeDuctAirflowMetrics,
  lpsToCfm,
  parseAirflowFromCadText,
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

  it('parses CFM, L/s, LPS, LS, CMH, and m3/s annotations accurately with round-trip conversions', () => {
    assert.equal(parseCfmFromCadText('CD-1 450 CFM'), 450);
    assert.equal(parseCfmFromCadText('SA-2 1,200 cfm'), 1200);
    assert.equal(parseCfmFromCadText('500 L/s'), 1059);
    assert.equal(parseCfmFromCadText('1000 CMH'), 589);
    assert.equal(parseCfmFromCadText('600x400'), undefined);

    const lpsTag = parseAirflowFromCadText('FLOW: 850 lps');
    assert.deepEqual(lpsTag, { cfm: 1801, lps: 850, unit: 'LS', rawMatch: '850 lps' });

    const lsPlain = parseAirflowFromCadText('1,200 LS');
    assert.equal(lsPlain?.lps, 1200);
    assert.equal(lsPlain?.cfm, 2543);
    assert.equal(lsPlain?.unit, 'LS');

    const m3s = parseAirflowFromCadText('0.85 m³/s');
    assert.equal(m3s?.lps, 850);
    assert.equal(m3s?.cfm, 1801);
    assert.equal(m3s?.unit, 'M3S');

    assert.equal(cfmToLps(1059), 500);
    assert.equal(lpsToCfm(500), 1059);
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

  it('computes 3D slant length, GI area, and 2x offset elbows for parametric vertical OFFSET between differing segment levels', () => {
    // P1->P2: 3.0m @ EL 300mm (30cm)
    // P2->P3: 2.0m horizontal plan, OFFSET, EL derived from P1->P2 (300) and P3->P4 (200) -> 100mm (10cm) DROP
    // P3->P4: 2.0m @ EL 200mm (20cm)
    const summary = resolveRunSectionsWithElevations(
      [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.2 }, // 3.0m
        { x: 0.6, y: 0.2 }, // 2.0m
        { x: 0.8, y: 0.2 }, // 2.0m
      ],
      {
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 400,
        elevationMm: 300,
        elevationRef: 'CL',
        segmentCurves: [{ segmentIndex: 1, kind: 'OFFSET' }],
        segments: [
          { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400, elevationMm: 300 },
          {
            segmentIndex: 1,
            shape: 'RECTANGULAR',
            widthMm: 400,
            heightMm: 400,
            offsetDepthMm: 100,
            offsetDirection: 'DROP',
            offsetElbowAngleDeg: 45,
          },
          { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 400, elevationMm: 200 },
        ],
      },
      cal,
      1
    );

    const expectedSlant = Math.hypot(2.0, 0.1);
    assert.equal(summary.sections[1].isOffset, true);
    assert.equal(summary.sections[1].offsetDepthMm, 100);
    assert.equal(summary.sections[1].offsetDirection, 'DROP');
    assert.ok(Math.abs((summary.sections[1].offsetSlantLengthMeters ?? 0) - expectedSlant) < 0.001);
    assert.equal(summary.riserElbowsCount, 2); // Not double-counted on P3->P4
    assert.ok(Math.abs(summary.riserLengthMeters) < 0.001);
    assert.ok(Math.abs(summary.totalLengthMeters - (3.0 + expectedSlant + 2.0)) < 0.005);
    assert.ok(Math.abs(summary.sections[1].surfaceAreaSqM - expectedSlant * 1.6) < 0.01);
  });

  it('tracks FLAT_TOP reducer elevation triad without emitting bogus vertical riser elbows', () => {
    const summary = resolveRunSectionsWithElevations(
      [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.2 },
        { x: 0.6, y: 0.2 },
        { x: 0.9, y: 0.2 },
      ],
      {
        shape: 'RECTANGULAR',
        widthMm: 800,
        heightMm: 400,
        elevationMm: 3000,
        elevationRef: 'CL',
        segmentCurves: [
          {
            segmentIndex: 1,
            kind: 'REDUCER',
            endWidthMm: 500,
            endHeightMm: 300,
            reducerAlignment: 'FLAT_TOP',
          },
        ],
        segments: [
          { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 800, heightMm: 400, elevationMm: 3000 },
          {
            segmentIndex: 1,
            shape: 'RECTANGULAR',
            widthMm: 500,
            heightMm: 300,
            reducerAlignment: 'FLAT_TOP',
            elevationMm: 3050,
          },
          { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 500, heightMm: 300, elevationMm: 3050 },
        ],
      },
      cal,
      1
    );

    // 800x400 @ CL 3000 => TOP = 3200, BOP = 2800. FLAT_TOP to 500x300 => TOP = 3200, CL = 3050, BOP = 2900
    assert.equal(summary.sections[0].topMm, 3200);
    assert.equal(summary.sections[0].clMm, 3000);
    assert.equal(summary.sections[0].bopMm, 2800);
    assert.equal(summary.sections[1].topMm, 3200);
    assert.equal(summary.sections[1].clMm, 3050);
    assert.equal(summary.sections[1].bopMm, 2900);
    assert.equal(summary.sections[2].topMm, 3200);
    assert.equal(summary.sections[2].clMm, 3050);
    assert.equal(summary.riserElbowsCount, 0);
  });
});

