import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  detectLocalSegmentDuctInfo,
  parseElevationMmFromCadText,
  remapDuctSegmentsOnDelete,
  remapDuctSegmentsOnInsert,
  sanitizeDuctSegmentsList,
  summarizeMixedDuctGaugeLabel,
  summarizeMixedDuctSizeLabel,
} from './ductMainLineSegments';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import {
  computeDuctProcurementOrder,
  extractDrawnDuctRuns,
  formatSupplierOrderText,
} from './hvacProcurementOrder';
import { buildSmartDuctMeasurementLabel } from './smartDuctPathEngine';
import type {
  DuctBuySummary,
  DuctSegmentSpec,
  DuctSizeScheduleSummary,
  MeasurementItem,
  PageCalibration,
} from '../types/scalemeter';

const CAL_100PX_PER_M: PageCalibration = {
  id: 'proj-1:0',
  projectId: 'proj-1',
  pageIndex: 0,
  p1: { x: 0.1, y: 0.1 },
  p2: { x: 0.2, y: 0.1 },
  realLength: 1,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

describe('ductMainLineSegments', () => {
  it('sanitizes, deduplicates, sorts, and drops empty or out-of-range segments', () => {
    const dirty: DuctSegmentSpec[] = [
      { segmentIndex: 2, name: '  Zone 3  ', widthMm: 400.4, heightMm: 299.6, source: 'MANUAL' },
      { segmentIndex: 0, name: '   ' }, // empty, should drop
      { segmentIndex: 1, diameterMm: 315.2, shape: 'ROUND', cfm: 950.4, source: 'AI' },
      { segmentIndex: 4, widthMm: 500 }, // exceeds maxSegments=3
      { segmentIndex: -1, widthMm: 500 }, // invalid index
    ];

    const cleaned = sanitizeDuctSegmentsList(dirty, 3);
    assert.equal(cleaned.length, 2);
    assert.deepEqual(cleaned[0], {
      segmentIndex: 1,
      shape: 'ROUND',
      diameterMm: 315,
      cfm: 950,
      source: 'AI',
    });
    assert.deepEqual(cleaned[1], {
      segmentIndex: 2,
      name: 'Zone 3',
      widthMm: 400,
      heightMm: 300,
      source: 'MANUAL',
    });
  });

  it('remaps segment overrides cleanly on vertex insert and start/middle/end delete', () => {
    const initial: DuctSegmentSpec[] = [
      { segmentIndex: 0, name: 'Trunk', widthMm: 1000, heightMm: 500, info: '25mm Insul', source: 'MANUAL' },
      { segmentIndex: 1, name: 'Mid', widthMm: 800, heightMm: 400, source: 'AI' },
      { segmentIndex: 2, name: 'End', widthMm: 600, heightMm: 300, info: 'VCD', source: 'CAD' },
    ];

    // Insert vertex at index 2 (splitting segment 1): segment 2 shifts to 3
    const afterInsert = remapDuctSegmentsOnInsert(initial, 2);
    assert.deepEqual(
      afterInsert.map((s) => [s.segmentIndex, s.name]),
      [
        [0, 'Trunk'],
        [1, 'Mid'],
        [3, 'End'],
      ]
    );

    // Delete first vertex (points length 4 -> 3 -> 2 segments)
    const afterDeleteStart = remapDuctSegmentsOnDelete(initial, 0, 3);
    assert.deepEqual(
      afterDeleteStart.map((s) => [s.segmentIndex, s.name]),
      [
        [0, 'Mid'],
        [1, 'End'],
      ]
    );

    // Delete last vertex (index 3 -> points length 4 -> 3 -> 2 segments)
    const afterDeleteEnd = remapDuctSegmentsOnDelete(initial, 3, 3);
    assert.deepEqual(
      afterDeleteEnd.map((s) => [s.segmentIndex, s.name]),
      [
        [0, 'Trunk'],
        [1, 'Mid'],
      ]
    );

    // Delete interior vertex 2 (points length 4 -> 3 -> merges seg 1 and seg 2)
    const afterDeleteMid = remapDuctSegmentsOnDelete(initial, 2, 3);
    assert.equal(afterDeleteMid.length, 2);
    assert.equal(afterDeleteMid[0].name, 'Trunk');
    assert.equal(afterDeleteMid[1].segmentIndex, 1);
    assert.equal(afterDeleteMid[1].name, 'Mid');
    assert.equal(afterDeleteMid[1].info, 'VCD');
  });

  it('parses CAD elevations and detects local segment CAD size, elevation, CFM, and zone name', () => {
    assert.equal(parseElevationMmFromCadText('EL+3400'), 3400);
    assert.equal(parseElevationMmFromCadText('BOP 3.25 m'), 3250);
    assert.equal(parseElevationMmFromCadText('no elevation'), undefined);

    const rectMatch = detectLocalSegmentDuctInfo({
      p1: { x: 0.1, y: 0.2 },
      p2: { x: 0.4, y: 0.2 },
      segments: [],
      textAnnotations: [
        { text: 'AHU-1 ZONE A', x: 0.25, y: 0.185 },
        { text: '800x400', x: 0.24, y: 0.21 },
        { text: 'EL+3400', x: 0.27, y: 0.215 },
        { text: '2,200 CFM', x: 0.26, y: 0.19 },
        { text: '300x200', x: 0.85, y: 0.85 }, // far away, ignored
      ],
      calibration: CAL_100PX_PER_M,
      aspectRatio: 1,
    });

    assert.equal(rectMatch.found, true);
    assert.equal(rectMatch.shape, 'RECTANGULAR');
    assert.equal(rectMatch.widthMm, 800);
    assert.equal(rectMatch.heightMm, 400);
    assert.equal(rectMatch.elevationMm, 3400);
    assert.equal(rectMatch.cfm, 2200);
    assert.equal(rectMatch.name, 'AHU-1 ZONE A');

    const roundMatch = detectLocalSegmentDuctInfo({
      p1: { x: 0.1, y: 0.5 },
      p2: { x: 0.3, y: 0.5 },
      segments: [],
      textAnnotations: [
        { text: 'Ø315', x: 0.2, y: 0.51 },
        { text: 'VAV-04', x: 0.21, y: 0.49 },
      ],
      calibration: CAL_100PX_PER_M,
      aspectRatio: 1,
    });

    assert.equal(roundMatch.found, true);
    assert.equal(roundMatch.shape, 'ROUND');
    assert.equal(roundMatch.diameterMm, 315);
    assert.equal(roundMatch.name, 'VAV-04');
  });

  it('resolves mixed per-segment sizes, shapes, elevations, and splits procurement GI gauges & flex accurately', () => {
    // 3 straight segments along X: 0.1->0.3 (2m), 0.3->0.5 (2m), 0.5->0.7 (2m) at 1000mm height = 10m full sheet
    const measurement: MeasurementItem = {
      id: 'run-main-1',
      projectId: 'proj-1',
      pageIndex: 0,
      label: 'AHU-1 Main Trunk',
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.2 },
        { x: 0.5, y: 0.2 },
        { x: 0.7, y: 0.2 },
      ],
      color: '#F59E0B',
      createdAt: 1,
      ductMeta: {
        mainLineName: 'AHU-1 Main Trunk',
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        widthMm: 1000,
        heightMm: 500,
        elevationMm: 3400,
        cfm: 2500,
        events: [{ vertexIndex: 1, fittingType: 'REDUCER' }],
        segments: [
          {
            segmentIndex: 0,
            name: 'Zone 1 Header',
            info: '25mm External Insulation',
            source: 'MANUAL',
          },
          {
            segmentIndex: 1,
            name: 'Zone 2 Branch',
            shape: 'RECTANGULAR',
            widthMm: 600,
            heightMm: 400,
            elevationMm: 2900, // 500mm vertical drop -> +0.5m riser
            cfm: 1100,
            info: 'Fire Damper Upstream',
            source: 'AI',
          },
          {
            segmentIndex: 2,
            name: 'Diffuser Drop',
            shape: 'FLEX',
            diameterMm: 250,
            source: 'CAD',
          },
        ],
      },
    };

    const resolved = resolveRunSectionsWithElevations(
      measurement.points,
      measurement.ductMeta!,
      CAL_100PX_PER_M,
      1
    );

    assert.equal(resolved.sections.length, 3);
    assert.equal(resolved.hasSizeChanges, true);
    assert.equal(resolved.hasElevationChanges, true);

    // S1: 1000x500 -> perim 3.0m, len 2.0m -> area 6.0 m², 22 Ga
    assert.equal(resolved.sections[0].sizeText, '1000×500');
    assert.equal(resolved.sections[0].gaugeLabel, '22 Ga');
    assert.ok(Math.abs(resolved.sections[0].surfaceAreaSqM - 6.0) < 0.01);

    // S2: 600x400 -> perim 2.0m, horiz 2.0m + 0.5m riser = 2.5m -> area 5.0 m², 24 Ga
    assert.equal(resolved.sections[1].sizeText, '600×400');
    assert.equal(resolved.sections[1].gaugeLabel, '24 Ga');
    assert.ok(Math.abs(resolved.sections[1].riserLengthMeters - 0.5) < 0.001);
    assert.ok(Math.abs(resolved.sections[1].surfaceAreaSqM - 5.0) < 0.01);

    // S3: FLEX Ø250 -> no rectangular leakage, 0 GI area, 2.0m
    assert.equal(resolved.sections[2].shape, 'FLEX');
    assert.equal(resolved.sections[2].sizeText, 'Ø250');
    assert.equal(resolved.sections[2].widthMm, undefined);
    assert.equal(resolved.sections[2].surfaceAreaSqM, 0);

    // Summarize mixed labels
    assert.equal(
      summarizeMixedDuctSizeLabel(resolved.sections),
      '1000×500 → 600×400 → Ø250'
    );
    assert.equal(summarizeMixedDuctGaugeLabel(resolved.sections), '22 Ga / 24 Ga / FLEX');

    const runLabel = buildSmartDuctMeasurementLabel(measurement.ductMeta!, 'en', resolved.totalLengthMeters);
    assert.ok(runLabel.startsWith('AHU-1 Main Trunk · 1000×500 → 600×400 → Ø250'));

    // Procurement order aggregation splits 22 Ga, 24 Ga, and FLEX
    const drawnRows = extractDrawnDuctRuns({
      measurements: [measurement],
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration: CAL_100PX_PER_M,
      wastePercent: 10,
      stickLengthMeters: 1.2,
      language: 'en',
    });

    assert.equal(drawnRows.length, 1);
    assert.equal(drawnRows[0].mainLineName, 'AHU-1 Main Trunk');
    assert.equal(drawnRows[0].segments.length, 3);

    const emptyLayerSummary: DuctBuySummary = {
      rows: [],
      totalNetValue: 0,
      totalBuyValue: 0,
      totalStickCount: 0,
      totalGiantRunCount: 0,
      calibrated: true,
      unitShort: 'm',
      stickLengthInUnit: 1.2,
      wastePercent: 10,
    };
    const emptySizeSummary: DuctSizeScheduleSummary = {
      rows: [],
      totalSurfaceAreaSqM: 0,
      totalNetInUnit: 0,
      totalBuyInUnit: 0,
      totalStickCount: 0,
      calibrated: true,
      unitShort: 'm',
    };

    const order = computeDuctProcurementOrder({
      language: 'en',
      displayUnit: 'm',
      layerSummary: emptyLayerSummary,
      sizeSummary: emptySizeSummary,
      fittingGroups: [],
      drawnRunRows: drawnRows,
      wastePercent: 10,
      stickLengthMeters: 1.2,
      includeCadLayersInOrder: false,
      includeDrawnRunsInOrder: true,
    });

    const g24 = order.giSheetRowsByGauge.find((g) => g.gaugeLabel === '24 Ga');
    const g22 = order.giSheetRowsByGauge.find((g) => g.gaugeLabel === '22 Ga');
    assert.ok(g24, 'expected 24 Ga bucket for 600x400 segment');
    assert.ok(g22, 'expected 22 Ga bucket for 1000x500 segment');
    assert.ok(Math.abs(g22.netAreaSqM - 6.0) < 0.01);
    assert.ok(Math.abs(g24.netAreaSqM - 5.0) < 0.01);
    assert.ok(Math.abs(order.flexTotalMeters - 2.2) < 0.01); // 2.0m + 10% waste

    const supplierText = formatSupplierOrderText({
      projectTitle: 'Tower HVAC',
      language: 'en',
      order,
      sizeSummary: emptySizeSummary,
    });
    assert.ok(supplierText.includes('AHU-1 Main Trunk'));
    assert.ok(supplierText.includes('S1 (Zone 1 Header)'));
    assert.ok(supplierText.includes('S2 (Zone 2 Branch)'));
    assert.ok(supplierText.includes('Fire Damper Upstream'));
  });
});
