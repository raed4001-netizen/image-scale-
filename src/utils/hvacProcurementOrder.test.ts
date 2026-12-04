import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDuctProcurementOrder,
  extractDrawnDuctRuns,
  formatSupplierOrderText,
  STANDARD_GI_SHEET_AREA_SQM,
} from './hvacProcurementOrder';
import { mergeTakeoffItemsBySpec } from './projectTakeoffStorage';
import { buildFullHvacBomCsv } from './hvacFittingsAndSizesEngine';
import {
  DuctBuySummary,
  DuctFittingGroupRow,
  DuctSizeScheduleSummary,
  MeasurementItem,
  PageCalibration,
} from '../types/scalemeter';

const CAL_10M: PageCalibration = {
  id: 'p1:0',
  projectId: 'p1',
  pageIndex: 0,
  p1: { x: 0, y: 0 },
  p2: { x: 1, y: 0 },
  realLength: 10,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

test('extractDrawnDuctRuns computes calibrated lengths, GI area, gauges, and vertex fittings', () => {
  const measurements: MeasurementItem[] = [
    {
      id: 'run-1',
      projectId: 'p1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.6, y: 0.2 }, // 5.0m
      ],
      label: 'Supply Main 600x400',
      color: '#38BDF8',
      createdAt: 1,
      ductMeta: {
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        widthMm: 600,
        heightMm: 400,
        elevationMm: 3200,
        events: [
          { vertexIndex: 0, fittingType: 'TEE_CONNECTION', connectionSize: '300x200' },
          { vertexIndex: 1, fittingType: 'ELBOW_ARC', angleDeg: 90, arcRadiusMm: 450 },
        ],
      },
    },
    {
      id: 'run-flex',
      projectId: 'p1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.5 },
        { x: 0.4, y: 0.5 }, // 3.0m
      ],
      label: 'Flex Branch Ø200',
      color: '#A78BFA',
      createdAt: 2,
      ductMeta: {
        system: 'FLEX',
        shape: 'FLEX',
        diameterMm: 200,
        events: [{ vertexIndex: 1, fittingType: 'END_CAP' }],
      },
    },
  ];

  const runs = extractDrawnDuctRuns({
    measurements,
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    calibration: CAL_10M,
    wastePercent: 10,
    stickLengthMeters: 1.2,
    language: 'en',
  });

  assert.equal(runs.length, 2);
  assert.ok(Math.abs(runs[0].netLengthMeters - 5.0) < 1e-4);
  assert.ok(Math.abs(runs[0].buyLengthMeters - 5.5) < 1e-4);
  assert.equal(runs[0].stickCount, 5); // ceil(5.5 / 1.2) = 5
  assert.equal(runs[0].gaugeLabel, '24 Ga');
  // Perimeter = 2*(0.6+0.4) = 2.0m => netArea = 10.0m², buyArea = 11.0m²
  assert.ok(Math.abs(runs[0].netAreaSqM - 10.0) < 1e-4);
  assert.ok(Math.abs(runs[0].buyAreaSqM - 11.0) < 1e-4);
  assert.equal(runs[0].fittingsCount, 2);

  assert.equal(runs[1].gaugeLabel, 'FLEX');
  assert.equal(runs[1].buyAreaSqM, 0);
});

test('computeDuctProcurementOrder aggregates GI sheets by gauge, merges fittings + overrides, and computes accessories', () => {
  const layerSummary: DuctBuySummary = {
    rows: [
      {
        layerIndex: 0,
        layerName: 'M-SA-DUCT',
        color: '#38BDF8',
        system: 'SUPPLY',
        segmentCount: 10,
        shapeCount: 2,
        isDoubleWallDetected: true,
        wallDivisor: 2,
        rawNormIso: 1,
        netValue: 10,
        buyValue: 11,
        stickCount: 10,
        giantRunCount: 2,
      },
    ],
    totalNetValue: 10,
    totalBuyValue: 11,
    totalStickCount: 10,
    totalGiantRunCount: 2,
    calibrated: true,
    unitShort: 'm',
    stickLengthInUnit: 1.2,
    wastePercent: 10,
  };

  const sizeSummary: DuctSizeScheduleSummary = {
    rows: [
      {
        sizeKey: '800×400 mm',
        shape: 'RECTANGULAR',
        widthMm: 800,
        heightMm: 400,
        system: 'SUPPLY',
        netLengthInUnit: 10,
        buyLengthInUnit: 11,
        surfaceAreaSqM: 26.4,
        gaugeLabel: '22 Ga',
        stickCount: 10,
        fittingsCount: 2,
        segmentCount: 10,
        layerIndices: [0],
      },
    ],
    totalSurfaceAreaSqM: 26.4,
    totalNetInUnit: 10,
    totalBuyInUnit: 11,
    totalStickCount: 10,
    unitShort: 'm',
    calibrated: true,
  };

  const fittingGroups: DuctFittingGroupRow[] = [
    {
      key: 'ELBOW_90::SUPPLY',
      kind: 'ELBOW_90',
      label: '90° Elbow',
      system: 'SUPPLY',
      count: 4,
      sizeBreakdown: '800×400 mm',
      items: [],
    },
  ];

  const drawnRuns = extractDrawnDuctRuns({
    measurements: [
      {
        id: 'r1',
        projectId: 'p1',
        pageIndex: 0,
        type: 'DISTANCE',
        points: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0 }, // 5.0m
        ],
        label: 'Run 1',
        color: '#38BDF8',
        createdAt: 1,
        ductMeta: {
          system: 'SUPPLY',
          shape: 'RECTANGULAR',
          widthMm: 600,
          heightMm: 400,
          events: [
            { vertexIndex: 0, fittingType: 'ELBOW_90', angleDeg: 90 },
            { vertexIndex: 1, fittingType: 'ELBOW_ARC', angleDeg: 90, arcRadiusMm: 400 },
          ],
        },
      },
    ],
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    calibration: CAL_10M,
    wastePercent: 10,
    stickLengthMeters: 1.2,
    language: 'en',
  });

  const order = computeDuctProcurementOrder({
    language: 'en',
    displayUnit: 'm',
    layerSummary,
    sizeSummary,
    fittingGroups,
    drawnRunRows: drawnRuns,
    wastePercent: 10,
    stickLengthMeters: 1.2,
    hangerSpacingMeters: 2.0,
    includeCadLayersInOrder: true,
    includeDrawnRunsInOrder: true,
    includeInsulation: true,
    includeHangersAndFlanges: true,
    fittingQtyOverrides: { 'ELBOW_90::SUPPLY': 8 }, // override 4+1=5 -> 8
    customItems: [{ id: 'c1', name: 'Canvas Connector', unit: 'pcs', qty: 4 }],
  });

  // Two gauges: 24 Ga (from drawn 600x400, 11.0 m²) & 22 Ga (from CAD 800x400, 26.4 m²)
  assert.equal(order.giSheetRowsByGauge.length, 2);
  const g24 = order.giSheetRowsByGauge.find((g) => g.gaugeLabel === '24 Ga')!;
  const g22 = order.giSheetRowsByGauge.find((g) => g.gaugeLabel === '22 Ga')!;
  assert.equal(g24.sheetCount, Math.ceil(11.0 / STANDARD_GI_SHEET_AREA_SQM));
  assert.equal(g22.sheetCount, Math.ceil(26.4 / STANDARD_GI_SHEET_AREA_SQM));
  assert.ok(order.totals.totalWeightKg > 200);

  // Merged fittings: ELBOW_90 overridden to 8 + ELBOW_ARC = 1 -> total 9
  const elbow90 = order.mergedFittingRows.find((f) => f.key === 'ELBOW_90::SUPPLY')!;
  assert.equal(elbow90.autoCount, 4);
  assert.equal(elbow90.drawnCount, 1);
  assert.equal(elbow90.finalCount, 8);
  assert.equal(elbow90.isOverridden, true);
  assert.equal(order.totals.totalFittings, 9);

  // Accessories
  assert.ok(order.accessories.insulationSqM > 38);
  assert.equal(order.accessories.hangerSetsCount, Math.ceil(16.5 / 2.0));
  assert.equal(order.accessories.flangeCornersCount, order.totals.totalSticks * 8);

  // Format text & CSV export
  const textAr = formatSupplierOrderText({
    projectTitle: 'Tower MEP',
    language: 'ar',
    order,
    sizeSummary,
  });
  assert.ok(textAr.includes('ألواح الصاج المجلفن'));
  assert.ok(textAr.includes('Canvas Connector: 4 pcs'));

  const csv = buildFullHvacBomCsv({
    projectTitle: 'Tower MEP',
    language: 'en',
    layerSummary,
    sizeSummary,
    fittingSummary: { fittings: [], groups: fittingGroups, totalCount: 4 },
    procurementOrder: order,
  });
  assert.ok(csv.csvContent.includes('GI SHEETS PURCHASE SCHEDULE BY SMACNA GAUGE'));
  assert.ok(csv.csvContent.includes('MEASURED SMART DUCT RUNS'));
  assert.ok(csv.csvContent.includes('Canvas Connector'));
});

test('custom 0.50m-1.25m gaugeGuideline and sheet dimensions recalculate gauges, kg weight, and sheet counts', () => {
  const customGuideline = {
    rules: [
      { id: 'r-500', maxDimMm: 500, gaugeLabel: '24 Ga' as const },
      { id: 'r-1000', maxDimMm: 1000, gaugeLabel: '20 Ga' as const },
      { id: 'r-1250', maxDimMm: 1250, gaugeLabel: '18 Ga' as const },
    ],
    upperGaugeLabel: '16 Ga' as const,
  };

  const runs = extractDrawnDuctRuns({
    measurements: [
      {
        id: 'r-heavy',
        projectId: 'p1',
        pageIndex: 0,
        type: 'DISTANCE',
        points: [
          { x: 0, y: 0 },
          { x: 0.5, y: 0 }, // 5.0 m
        ],
        label: 'Main 900x400',
        color: '#38BDF8',
        createdAt: 1,
        ductMeta: {
          system: 'SUPPLY',
          shape: 'RECTANGULAR',
          widthMm: 900,
          heightMm: 400,
          events: [],
        },
      },
    ],
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    calibration: CAL_10M,
    wastePercent: 0,
    stickLengthMeters: 1.2,
    language: 'en',
    gaugeGuideline: customGuideline,
  });

  // 900 mm <= 1.00 m -> 20 Ga (8.09 kg/m2)
  assert.equal(runs[0].gaugeLabel, '20 Ga');
  // Perimeter = 2*(0.9+0.4) = 2.6m * 5.0m = 13.0 m2 -> 13 * 8.09 = 105.17 kg
  assert.ok(Math.abs(runs[0].buyAreaSqM - 13.0) < 1e-4);
  assert.ok(Math.abs((runs[0].buyWeightKg ?? 0) - 13.0 * 8.09) < 0.05);

  const layerSummary: DuctBuySummary = {
    rows: [],
    totalNetValue: 0,
    totalBuyValue: 0,
    totalStickCount: 0,
    totalGiantRunCount: 0,
    calibrated: true,
    unitShort: 'm',
    stickLengthInUnit: 1.2,
    wastePercent: 0,
  };
  const sizeSummary: DuctSizeScheduleSummary = {
    rows: [],
    totalSurfaceAreaSqM: 0,
    totalNetInUnit: 0,
    totalBuyInUnit: 0,
    totalStickCount: 0,
    unitShort: 'm',
    calibrated: true,
  };

  const orderNarrowSheet = computeDuctProcurementOrder({
    language: 'en',
    displayUnit: 'm',
    layerSummary,
    sizeSummary,
    fittingGroups: [],
    drawnRunRows: runs,
    wastePercent: 0,
    stickLengthMeters: 1.2,
    includeCadLayersInOrder: false,
    includeDrawnRunsInOrder: true,
    sheetWidthM: 0.75,
    sheetLengthM: 2.0, // 1.50 m2 per sheet
  });

  const g20 = orderNarrowSheet.giSheetRowsByGauge.find((g) => g.gaugeLabel === '20 Ga')!;
  assert.equal(g20.sheetCount, Math.ceil(13.0 / 1.5)); // 9 sheets
  assert.ok(Math.abs(orderNarrowSheet.totals.totalWeightKg - 13.0 * 8.09) < 0.1);

  const text = formatSupplierOrderText({
    projectTitle: 'Plant A',
    language: 'en',
    order: orderNarrowSheet,
    sizeSummary,
    sheetWidthM: 0.75,
    sheetLengthM: 2.0,
  });
  assert.ok(text.includes('0.75'));
  assert.ok(text.includes('8.09 kg/m²'));
});

test('mergeTakeoffItemsBySpec combines matching fitting specs and rolls calculator m², kg, and sheets into computeDuctProcurementOrder', () => {
  const first = mergeTakeoffItemsBySpec([], [
    {
      id: 'calc-1',
      name: '90° Elbow',
      unit: 'pcs',
      qty: 2,
      source: 'CALCULATOR',
      fittingType: 'ELBOW',
      specText: '600×400 mm',
      gaugeLabel: '24 Ga',
      areaSqM: 3.2,
      netWeightKg: 19.2,
      jointingKg: 2.8,
      totalWeightKg: 22.0,
      sheetCount: 2,
    },
  ]);
  const merged = mergeTakeoffItemsBySpec(first, [
    {
      id: 'calc-2',
      name: '90° Elbow',
      unit: 'pcs',
      qty: 3,
      source: 'CALCULATOR',
      fittingType: 'ELBOW',
      specText: '600×400 mm',
      gaugeLabel: '24 Ga',
      areaSqM: 4.8,
      netWeightKg: 28.8,
      jointingKg: 4.2,
      totalWeightKg: 33.0,
      sheetCount: 2,
    },
  ]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].qty, 5);
  assert.ok(Math.abs((merged[0].areaSqM ?? 0) - 8.0) < 1e-6);
  assert.ok(Math.abs((merged[0].totalWeightKg ?? 0) - 55.0) < 1e-6);
  assert.equal(merged[0].sheetCount, 4);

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
    unitShort: 'm',
    calibrated: true,
  };

  const orderWithCalc = computeDuctProcurementOrder({
    language: 'en',
    displayUnit: 'm',
    layerSummary: emptyLayerSummary,
    sizeSummary: emptySizeSummary,
    fittingGroups: [],
    drawnRunRows: [],
    wastePercent: 10,
    stickLengthMeters: 1.2,
    includeCadLayersInOrder: false,
    includeDrawnRunsInOrder: false,
    customItems: merged,
  });

  assert.equal(orderWithCalc.calculatorTakeoffTotals.itemsCount, 5);
  assert.ok(Math.abs(orderWithCalc.calculatorTakeoffTotals.totalAreaSqM - 8.0) < 1e-6);
  assert.ok(Math.abs(orderWithCalc.calculatorTakeoffTotals.totalWeightKg - 55.0) < 1e-6);
  assert.equal(orderWithCalc.calculatorTakeoffTotals.totalSheets, 4);
  assert.ok(orderWithCalc.totals.totalGiAreaSqM >= 8.0);
  assert.ok(orderWithCalc.totals.totalWeightKg >= 45.0);
  assert.ok(orderWithCalc.totals.totalSheets >= 3);
});


