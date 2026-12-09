import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MeasurementItem, PageCalibration } from '../types/scalemeter';
import {
  addMidpointVertexToDuctMeasurement,
  computeDuctOffsetGeometry,
  computeQuantitiesRowsAndTotals,
  deleteVertexFromDuctMeasurement,
  filterQuantitiesRows,
  formatDuctPointEventShortDetail,
  setDuctMeasurementSegmentKind,
  summarizeQuantitiesTotalsFromRows,
  updateDuctMeasurementMainLine,
  updateDuctMeasurementSegment,
  upsertDuctMeasurementVertexEvent,
} from './quantitiesDuctSummary';
import { buildQuantitiesDuctCsvSection } from './smartDuctPathEngine';
import { extractDrawnDuctRuns } from './hvacProcurementOrder';

const CALIBRATION: PageCalibration = {
  id: 'proj-1:0',
  projectId: 'proj-1',
  pageIndex: 0,
  p1: { x: 0.1, y: 0.1 },
  p2: { x: 0.2, y: 0.1 },
  realLength: 10,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

function makeAhuRun(): MeasurementItem {
  return {
    id: 'm-ahu',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.5 }, // P1
      { x: 0.2, y: 0.5 }, // P2 (10m)
      { x: 0.3, y: 0.5 }, // P3 (10m)
    ],
    label: 'AHU · Supply · 600×400',
    color: '#F59E0B',
    createdAt: 100,
    ductMeta: {
      mainLineName: 'AHU',
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 600,
      heightMm: 400,
      elevationMm: 3200,
      events: [
        {
          vertexIndex: 1,
          fittingType: 'OFFSET',
          angleDeg: 45,
          offsetDepthMm: 250,
          note: 'Clear beam',
        },
        {
          vertexIndex: 2,
          fittingType: 'ELBOW_90',
          angleDeg: 90,
        },
      ],
    },
  };
}

describe('quantitiesDuctSummary', () => {
  it('computes accurate mixed-segment GI area, risers, offsets, and footer totals', () => {
    const run = makeAhuRun();
    // Give S2 an override size 400x300 and a riser elevation drop at P3
    run.ductMeta!.segments = [
      { segmentIndex: 1, name: 'Branch Head', shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, source: 'MANUAL' },
    ];
    run.ductMeta!.events.push({
      vertexIndex: 1,
      fittingType: 'OFFSET',
      angleDeg: 45,
      offsetDepthMm: 250,
    });

    // Clean duplicate P2 event and test summary
    run.ductMeta!.events = [
      { vertexIndex: 1, fittingType: 'OFFSET', angleDeg: 45, offsetDepthMm: 250 },
      { vertexIndex: 2, fittingType: 'ELBOW_90', angleDeg: 90 },
    ];

    const res = computeQuantitiesRowsAndTotals(
      [run],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note'
    );

    assert.equal(res.ductRunCount, 1);
    assert.equal(res.totalDuctOffsetsCount, 1);
    assert.equal(res.totalDuctElbowsCount, 1);
    assert.equal(res.totalDuctFittingsCount, 2);

    const row = res.rows[0];
    assert.ok(row.ductDetails);
    assert.equal(row.ductDetails.mainLineDisplayName, 'AHU');
    assert.equal(row.ductDetails.sizeText, '600×400 → 400×300');
    // S1: 10m * 2.0m = 20 m², S2: 10m * 1.4m = 14 m² => 34 m² total
    assert.ok(Math.abs(row.ductDetails.totalGiAreaSqM - 34) < 0.05);
    assert.ok(Math.abs(res.totalDuctGiAreaSqM - 34) < 0.05);
    assert.ok(row.ductDetails.ductSummaryLine?.includes('1 Offset'));
    assert.ok(row.ductDetails.ductSummaryLine?.includes('1 Elbow'));
    assert.equal(row.ductDetails.pointEvents.length, 3);
    assert.equal(row.ductDetails.pointEvents[1].fittingType, 'OFFSET');
  });

  it('upserts vertex fitting events (Offset, Reducer, Arc) and rebuilds label + curves', () => {
    const base = makeAhuRun();
    base.ductMeta!.events = [];

    const withOffset = upsertDuctMeasurementVertexEvent(
      base,
      1,
      { fittingType: 'OFFSET', offsetDepthMm: 300, angleDeg: 45 },
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    assert.equal(withOffset.ductMeta.events.length, 1);
    assert.equal(withOffset.ductMeta.events[0].fittingType, 'OFFSET');
    assert.equal(withOffset.ductMeta.events[0].offsetDepthMm, 300);
    assert.ok(withOffset.label.includes('AHU'));
    assert.ok(withOffset.label.includes('1 Offset'));

    const withReducer = upsertDuctMeasurementVertexEvent(
      { ...base, ductMeta: withOffset.ductMeta, label: withOffset.label },
      2,
      { fittingType: 'REDUCER', endWidthMm: 400, endHeightMm: 300 },
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    assert.equal(withReducer.ductMeta.segmentCurves?.length, 1);
    assert.equal(withReducer.ductMeta.segmentCurves?.[0].kind, 'REDUCER');
    assert.equal(withReducer.ductMeta.segmentCurves?.[0].endWidthMm, 400);
    assert.ok(withReducer.label.includes('1 Red'));
  });

  it('adds midpoint vertex inside Main Line and deletes vertex cleanly', () => {
    const run = makeAhuRun();
    const added = addMidpointVertexToDuctMeasurement(
      run,
      0,
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 },
      { fittingType: 'DAMPER', connectionSize: '600x400' }
    );

    assert.equal(added.points.length, 4);
    assert.equal(added.newVertexIndex, 1);
    assert.ok(Math.abs(added.points[1].x - 0.15) < 1e-6);
    // Original P2 (OFFSET) shifted from index 1 -> index 2; original P3 (ELBOW_90) shifted 2 -> 3
    const p2 = added.ductMeta.events.find((e) => e.vertexIndex === 1);
    const p3 = added.ductMeta.events.find((e) => e.vertexIndex === 2);
    const p4 = added.ductMeta.events.find((e) => e.vertexIndex === 3);
    assert.equal(p2?.fittingType, 'DAMPER');
    assert.equal(p3?.fittingType, 'OFFSET');
    assert.equal(p4?.fittingType, 'ELBOW_90');

    const removed = deleteVertexFromDuctMeasurement(
      { ...run, points: added.points, ductMeta: added.ductMeta, label: added.label },
      1,
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    assert.equal(removed.deleted, true);
    assert.equal(removed.points.length, 3);
    assert.equal(removed.ductMeta.events.find((e) => e.vertexIndex === 1)?.fittingType, 'OFFSET');
  });

  it('updates Main Line metadata and per-segment specs cleanly', () => {
    const run = makeAhuRun();
    const updatedMain = updateDuctMeasurementMainLine(
      run,
      { mainLineName: 'AHU-02', widthMm: 800, heightMm: 500 },
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    assert.equal(updatedMain.ductMeta.mainLineName, 'AHU-02');
    assert.equal(updatedMain.ductMeta.widthMm, 800);
    assert.ok(updatedMain.label.startsWith('AHU-02'));

    const updatedSeg = updateDuctMeasurementSegment(
      { ...run, ductMeta: updatedMain.ductMeta, label: updatedMain.label },
      0,
      { name: 'Trunk North', shape: 'ROUND', diameterMm: 450, info: 'Acoustic lined' },
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    assert.equal(updatedSeg.ductMeta.segments?.[0].name, 'Trunk North');
    assert.equal(updatedSeg.ductMeta.segments?.[0].diameterMm, 450);

    const detail = formatDuctPointEventShortDetail(
      { vertexIndex: 1, fittingType: 'OFFSET', angleDeg: 45, offsetDepthMm: 250 },
      'en'
    );
    assert.equal(detail, '45° · 250mm (L354)');

    const geo30 = computeDuctOffsetGeometry(300, 30);
    assert.deepEqual(geo30, { travelMm: 600, runMm: 520 });
  });

  it('filters quantities rows by search query and type and recomputes totals cleanly', () => {
    const ahu = makeAhuRun();
    ahu.ductMeta!.segments = [
      { segmentIndex: 1, name: 'South Diffuser Header', widthMm: 400, heightMm: 300, source: 'MANUAL' },
    ];
    const regularNote: MeasurementItem = {
      id: 'm-note',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'NOTE',
      points: [{ x: 0.5, y: 0.5 }],
      label: 'Chiller Room',
      color: '#00E5FF',
      createdAt: 101,
    };

    const all = computeQuantitiesRowsAndTotals(
      [ahu, regularNote],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note'
    );

    const onlyDucts = filterQuantitiesRows(all.rows, '', 'DUCT');
    assert.equal(onlyDucts.length, 1);
    assert.equal(onlyDucts[0].item.id, 'm-ahu');

    const onlyOther = filterQuantitiesRows(all.rows, '', 'OTHER');
    assert.equal(onlyOther.length, 1);
    assert.equal(onlyOther[0].item.id, 'm-note');

    // Bilingual search across fitting/segment/mainline
    assert.equal(filterQuantitiesRows(all.rows, 'offset clear', 'ALL').length, 1);
    assert.equal(filterQuantitiesRows(all.rows, 'أوفست', 'ALL').length, 1);
    assert.equal(filterQuantitiesRows(all.rows, 'south header', 'ALL').length, 1);
    assert.equal(filterQuantitiesRows(all.rows, 'chiller', 'ALL').length, 1);

    const filteredTotals = summarizeQuantitiesTotalsFromRows(onlyOther);
    assert.equal(filteredTotals.ductRunCount, 0);
    assert.equal(filteredTotals.totalDuctFittingsCount, 0);
  });

  it('exports hierarchical Main Line -> Segments -> Points CSV and extracts pointDetails for Order', () => {
    const ahu = makeAhuRun();
    ahu.ductMeta!.segments = [
      { segmentIndex: 0, name: 'Main Trunk', shape: 'RECTANGULAR', widthMm: 600, heightMm: 400, source: 'MANUAL' },
      { segmentIndex: 1, name: 'Reduced Run', shape: 'RECTANGULAR', widthMm: 400, heightMm: 300, source: 'CAD', info: 'After beam' },
    ];

    const csv = buildQuantitiesDuctCsvSection(
      [ahu],
      () => 20,
      'en',
      () => 34,
      () => [
        {
          segmentIndex: 0,
          name: 'Main Trunk',
          shape: 'RECTANGULAR',
          widthMm: 600,
          heightMm: 400,
          lengthMeters: 10,
          giAreaSqM: 20,
          gaugeLabel: '24 Ga',
          source: 'MANUAL',
        },
        {
          segmentIndex: 1,
          name: 'Reduced Run',
          shape: 'RECTANGULAR',
          widthMm: 400,
          heightMm: 300,
          lengthMeters: 10,
          giAreaSqM: 14,
          gaugeLabel: '26 Ga',
          source: 'CAD',
          info: 'After beam',
        },
      ]
    );

    assert.ok(csv.includes('AHU (AHU · Supply · 600×400)'));
    assert.ok(csv.includes('  -> S1: Main Trunk'));
    assert.ok(csv.includes('  -> S2: Reduced Run'));
    assert.ok(csv.includes('  -> P2: OFFSET'));
    assert.ok(csv.includes('Clear beam'));
    assert.ok(csv.includes('  -> P3: ELBOW_90'));

    const drawnOrderRows = extractDrawnDuctRuns({
      measurements: [ahu],
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration: CALIBRATION,
      wastePercent: 10,
      stickLengthMeters: 1.2,
      language: 'en',
    });

    assert.equal(drawnOrderRows.length, 1);
    assert.equal(drawnOrderRows[0].pointDetails.length, 2);
    assert.equal(drawnOrderRows[0].pointDetails[0].vertexIndex, 1);
    assert.equal(drawnOrderRows[0].pointDetails[0].fittingType, 'OFFSET');
    assert.equal(drawnOrderRows[0].pointDetails[0].note, 'Clear beam');
    assert.equal(drawnOrderRows[0].pointDetails[1].vertexIndex, 2);
    assert.equal(drawnOrderRows[0].pointDetails[1].fittingType, 'ELBOW_90');
  });

  it('switches segment kind cleanly between Straight, Reducer, and Offset and recalculates GI/counts', () => {
    const run = makeAhuRun();
    run.ductMeta!.events = [{ vertexIndex: 2, fittingType: 'ELBOW_90', angleDeg: 90 }];

    // Switch S1 to Offset (Drop 300mm @ 45deg)
    const asOffset = setDuctMeasurementSegmentKind(run, 0, 'OFFSET', {
      language: 'en',
      calibration: CALIBRATION,
      aspectRatio: 1,
    });
    assert.equal(asOffset.ductMeta.segmentCurves?.[0]?.kind, 'OFFSET');
    assert.equal(asOffset.ductMeta.segments?.[0]?.offsetDirection, 'DROP');
    assert.equal(asOffset.ductMeta.segments?.[0]?.offsetDepthMm, 250);

    // Switch S2 to Reducer (400x300)
    const runWithS1Off: MeasurementItem = {
      ...run,
      ductMeta: asOffset.ductMeta,
      label: asOffset.label,
    };
    const withS2Size = updateDuctMeasurementSegment(
      runWithS1Off,
      1,
      { widthMm: 400, heightMm: 300, source: 'MANUAL' },
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    const asReducer = setDuctMeasurementSegmentKind(
      { ...runWithS1Off, ductMeta: withS2Size.ductMeta, label: withS2Size.label },
      1,
      'REDUCER',
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    const reducerDetails = computeQuantitiesRowsAndTotals(
      [{ ...runWithS1Off, ductMeta: asReducer.ductMeta, label: asReducer.label }],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note'
    );
    assert.equal(reducerDetails.rows[0].ductDetails?.fittingCounts.offsets, 1);
    assert.equal(reducerDetails.rows[0].ductDetails?.fittingCounts.reducers, 1);
    // P3 ELBOW_90 was preserved
    assert.equal(reducerDetails.rows[0].ductDetails?.fittingCounts.elbows90, 1);

    // Switch S1 back to Straight -> manualStraightLock set, offset curve cleared
    const backToStraight = setDuctMeasurementSegmentKind(
      { ...runWithS1Off, ductMeta: asReducer.ductMeta, label: asReducer.label },
      0,
      'STRAIGHT',
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    assert.equal(backToStraight.ductMeta.segments?.find((s) => s.segmentIndex === 0)?.manualStraightLock, true);
    assert.equal(
      backToStraight.ductMeta.segmentCurves?.some((c) => c.segmentIndex === 0 && c.kind === 'OFFSET'),
      false
    );
  });

  it('tracks clearanceMeta gap rows separately, filters CLEARANCE, and excludes them from linear takeoff totals', () => {
    const ahu = makeAhuRun();
    const clearanceItem: MeasurementItem = {
      id: 'm-clr-1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.25, y: 0.5 },
        { x: 0.3, y: 0.5 },
      ],
      label: 'GAP · Duct Outer ↔ Wall',
      color: '#22D3EE',
      createdAt: 200,
      clearanceMeta: {
        mode: 'AUTO_PAIR',
        sourceKind: 'DUCT_OUTER',
        targetKind: 'CAD_WALL',
        sourceLabel: 'AHU-01',
        targetLabel: 'A-WALL',
        fromDuctRunId: 'm-ahu',
        orientation: 'H',
        trueGapMm: 500,
      },
    };

    const ahuOnly = computeQuantitiesRowsAndTotals(
      [ahu],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note'
    );
    const withClearance = computeQuantitiesRowsAndTotals(
      [ahu, clearanceItem],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note'
    );

    // Total linear material takeoff stays identical when a clearance check line is added
    assert.ok(Math.abs(withClearance.totalLength - ahuOnly.totalLength) < 1e-6);

    const clrRow = withClearance.rows.find((r) => r.item.id === 'm-clr-1');
    assert.ok(clrRow);
    assert.equal(clrRow.secondary, 'AHU-01 ↔ A-WALL');

    const onlyClearances = filterQuantitiesRows(withClearance.rows, '', 'CLEARANCE');
    assert.equal(onlyClearances.length, 1);
    assert.equal(onlyClearances[0].item.id, 'm-clr-1');

    const onlyOther = filterQuantitiesRows(withClearance.rows, '', 'OTHER');
    assert.equal(onlyOther.length, 0);

    // Searchable by surface label & summarized without adding to totalLength
    assert.equal(filterQuantitiesRows(withClearance.rows, 'duct outer a-wall', 'ALL').length, 1);
    const clrTotals = summarizeQuantitiesTotalsFromRows(onlyClearances);
    assert.equal(clrTotals.totalLength, 0);
  });

  it('auto-promotes P2-P3 to REDUCER with inferred FLAT_TOP alignment when S3 size and level change post-save', () => {
    const run: MeasurementItem = {
      id: 'm-red-4pt',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.5 },
        { x: 0.3, y: 0.5 },
        { x: 0.4, y: 0.5 },
        { x: 0.7, y: 0.5 },
      ],
      label: 'AHU · 600×400',
      color: '#F59E0B',
      createdAt: 120,
      ductMeta: {
        mainLineName: 'AHU',
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        widthMm: 600,
        heightMm: 400,
        elevationMm: 3200,
        elevationRef: 'CL',
        events: [],
        segments: [
          { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400, elevationMm: 3200 },
          { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400 },
          { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 600, heightMm: 400, elevationMm: 3200 },
        ],
      },
    };

    const edited = updateDuctMeasurementSegment(
      run,
      2,
      { widthMm: 400, heightMm: 200, elevationMm: 3300, source: 'MANUAL' },
      { language: 'ar', calibration: CALIBRATION, aspectRatio: 1 }
    );
    const midCurve = edited.ductMeta.segmentCurves?.find((c) => c.segmentIndex === 1);
    assert.equal(midCurve?.kind, 'REDUCER');
    assert.equal(midCurve?.endWidthMm, 400);
    assert.equal(midCurve?.endHeightMm, 200);
    assert.equal(midCurve?.reducerAlignment, 'FLAT_TOP');
  });

  it('preserves ELBOW_60 / ELBOW_30 at P3 on REDUCER toggle and separates 30°/45°/60°/90° counts in summary', () => {
    const run: MeasurementItem = {
      id: 'm-ang-red',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.5 },
        { x: 0.3, y: 0.5 },
        { x: 0.45, y: 0.5 },
        { x: 0.65, y: 0.65 },
      ],
      label: 'SA-2',
      color: '#F59E0B',
      createdAt: 130,
      ductMeta: {
        mainLineName: 'SA-2',
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        widthMm: 800,
        heightMm: 500,
        events: [
          { vertexIndex: 1, fittingType: 'ELBOW_30', angleDeg: 30 },
          { vertexIndex: 2, fittingType: 'ELBOW_60', angleDeg: 60 },
        ],
        segments: [
          { segmentIndex: 0, shape: 'RECTANGULAR', widthMm: 800, heightMm: 500 },
          { segmentIndex: 1, shape: 'RECTANGULAR', widthMm: 800, heightMm: 500 },
          { segmentIndex: 2, shape: 'RECTANGULAR', widthMm: 400, heightMm: 300 },
        ],
      },
    };

    const toggled = setDuctMeasurementSegmentKind(run, 1, 'REDUCER', {
      language: 'en',
      calibration: CALIBRATION,
      aspectRatio: 1,
    });
    const curve1 = toggled.ductMeta.segmentCurves?.find((c) => c.segmentIndex === 1);
    assert.equal(curve1?.kind, 'REDUCER');
    assert.equal(curve1?.endWidthMm, 400);
    assert.equal(curve1?.endHeightMm, 300);
    assert.equal(toggled.ductMeta.events?.find((e) => e.vertexIndex === 2)?.fittingType, 'ELBOW_60');

    const updatedRun: MeasurementItem = { ...run, ...toggled };
    const { rows } = computeQuantitiesRowsAndTotals(
      [updatedRun],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note'
    );
    assert.ok(rows[0].ductDetails?.ductSummaryLine?.includes('1 Elbow 30°'));
    assert.ok(rows[0].ductDetails?.ductSummaryLine?.includes('1 Elbow 60°'));
    assert.equal(rows[0].ductDetails?.fittingCounts.elbows30, 1);
    assert.equal(rows[0].ductDetails?.fittingCounts.elbows60, 1);
  });

  it('computes SMACNA GI weight from active gaugeGuideline and toggles Done / Not Done exportStatus', () => {
    const run = makeAhuRun();
    const heavyGuideline = {
      rules: [{ id: 'r-1250', maxDimMm: 1250, gaugeLabel: '18 Ga' as const }],
      upperGaugeLabel: '16 Ga' as const,
    };

    const resHeavy = computeQuantitiesRowsAndTotals(
      [run],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note',
      'mm',
      heavyGuideline
    );
    // 600x400 <= 1250 -> 18 Ga (10.53 kg/m2)
    assert.equal(resHeavy.rows[0].ductDetails?.gaugeLabel, '18 Ga');
    assert.ok(
      Math.abs(
        resHeavy.totalDuctWeightKg - resHeavy.totalDuctGiAreaSqM * 10.53
      ) < 0.2
    );

    const markedDone = updateDuctMeasurementMainLine(
      run,
      { exportStatus: 'EXPORTED', exportedAt: 123456 },
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    assert.equal(markedDone.ductMeta.exportStatus, 'EXPORTED');
    assert.equal(markedDone.ductMeta.exportedAt, 123456);

    const markedPending = updateDuctMeasurementMainLine(
      { ...run, ...markedDone },
      { exportStatus: 'PENDING', exportedAt: undefined },
      { language: 'en', calibration: CALIBRATION, aspectRatio: 1 }
    );
    assert.equal(markedPending.ductMeta.exportStatus, 'PENDING');
  });

  it('tracks clearance PASS/WARN/CLASH counts, filters by clearance status, and summarizes insulation & GI sheets', () => {
    const run = makeAhuRun();
    const clrPass: MeasurementItem = {
      id: 'clr-pass',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.5 },
        { x: 0.1016, y: 0.5 },
      ],
      label: 'Pass Gap',
      color: '#10B981',
      createdAt: 201,
      clearanceMeta: {
        mode: 'AUTO_PAIR',
        sourceKind: 'DUCT_OUTER',
        targetKind: 'CAD_WALL',
        orientation: 'H',
        trueGapMm: 160,
      },
    };
    const clrWarn: MeasurementItem = {
      id: 'clr-warn',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.2, y: 0.5 },
        { x: 0.2011, y: 0.5 },
      ],
      label: 'Tight Gap',
      color: '#F59E0B',
      createdAt: 202,
      clearanceMeta: {
        mode: 'AUTO_PAIR',
        sourceKind: 'DUCT_OUTER',
        targetKind: 'CAD_WALL',
        orientation: 'H',
        trueGapMm: 110,
      },
    };
    const clrClash: MeasurementItem = {
      id: 'clr-clash',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.3, y: 0.5 },
        { x: 0.3005, y: 0.5 },
      ],
      label: 'Clash Gap',
      color: '#EF4444',
      createdAt: 203,
      clearanceMeta: {
        mode: 'AUTO_PAIR',
        sourceKind: 'DUCT_OUTER',
        targetKind: 'CAD_WALL',
        orientation: 'H',
        trueGapMm: 50,
      },
    };

    const res = computeQuantitiesRowsAndTotals(
      [run, clrPass, clrWarn, clrClash],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note',
      'mm',
      undefined,
      {
        minClearanceMm: 100,
        insulationEnabled: true,
        insulationThicknessMm: 25,
        sheetWidthM: 1.2,
        sheetLengthM: 2.4,
      }
    );

    assert.equal(res.clearanceCounts.pass, 1);
    assert.equal(res.clearanceCounts.warn, 1);
    assert.equal(res.clearanceCounts.clash, 1);
    assert.equal(res.clearanceCounts.unrated, 0);
    assert.ok(res.totalDuctInsulationSqM > res.totalDuctGiAreaSqM);
    assert.ok(res.totalDuctSheets >= 1);

    const onlyClashes = filterQuantitiesRows(res.rows, '', 'CLEARANCE', 'CLASH');
    assert.equal(onlyClashes.length, 1);
    assert.equal(onlyClashes[0].item.id, 'clr-clash');

    const onlyWarnings = filterQuantitiesRows(res.rows, '', 'CLEARANCE', 'WARN');
    assert.equal(onlyWarnings.length, 1);
    assert.equal(onlyWarnings[0].item.id, 'clr-warn');

    const onlyPass = filterQuantitiesRows(res.rows, '', 'CLEARANCE', 'PASS');
    assert.equal(onlyPass.length, 1);
    assert.equal(onlyPass[0].item.id, 'clr-pass');
  });

  it('applies per-item clearance rulePreset limits and isVerticalClash in summary rows', () => {
    const accessTight: MeasurementItem = {
      id: 'clr-access',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.5 },
        { x: 0.103, y: 0.5 },
      ],
      label: 'Access Check',
      color: '#F59E0B',
      createdAt: 204,
      clearanceMeta: {
        mode: 'AUTO_PAIR',
        sourceKind: 'DUCT_OUTER',
        targetKind: 'CAD_WALL',
        orientation: 'H',
        trueGapMm: 300,
        rulePreset: 'ACCESS_SIDE', // 400mm minimum -> 300mm is a CLASH even when global minClearanceMm=100!
        verticalGapMm: -90,
        isVerticalClash: true,
        fixNote: 'Shift duct 150mm east',
      },
    };

    const res = computeQuantitiesRowsAndTotals(
      [accessTight],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note',
      'mm',
      undefined,
      { minClearanceMm: 100 }
    );
    assert.equal(res.clearanceCounts.clash, 1);
    assert.equal(res.rows[0].clearanceStatus?.minClearanceMm, 400);
    assert.equal(res.rows[0].clearanceStatus?.isVerticalClash, true);
    assert.ok(res.rows[0].secondary?.includes('Z -90mm'));
  });

  it('computes 90° drop/rise offset geometry as pure vertical leg and formats general CURVE offset in active cm/mm unit', () => {
    const geo90 = computeDuctOffsetGeometry(250, 90);
    assert.deepEqual(geo90, { travelMm: 250, runMm: 0 });

    const curveWithOffset: MeasurementItem = {
      id: 'gen-curve-off',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'CURVE',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.2 + 0.01, y: 0.2 + 0.01 },
      ],
      curveMeta: {
        kind: 'ARC',
        lengthIso: (Math.PI / 2) * 0.01,
        radiusIso: 0.01,
        sweepDeg: 90,
        ductWidthMm: 500,
      },
      segmentSpecs: [
        {
          segmentIndex: 0,
          shape: 'RECTANGULAR',
          widthMm: 500,
          heightMm: 400,
          offsetDirection: 'DROP',
          offsetDepthMm: 300,
          offsetElbowAngleDeg: 30,
        },
      ],
      label: 'SAD 500x400',
      color: '#00E5FF',
      createdAt: 205,
    };
    const resCm = computeQuantitiesRowsAndTotals(
      [curveWithOffset],
      { 0: CALIBRATION },
      1000,
      1000,
      'm',
      'en',
      'Note',
      'cm'
    );
    assert.ok(resCm.rows[0].secondary.includes('30cm (2×30°)'));
    assert.ok(resCm.rows[0].ductDetails);
    assert.equal(resCm.rows[0].ductDetails.sections[0].offsetElbowAngleDeg, 30);
  });
});


