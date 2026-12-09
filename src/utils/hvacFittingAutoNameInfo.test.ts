import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from './hvacFittingAutoNameInfo';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import { computeQuantitiesDuctDetails } from './quantitiesDuctSummary';
import { buildHvacFabricationCutList } from './hvacCutListEngine';
import { extractDrawnDuctRuns } from './hvacProcurementOrder';
import { buildMeasurementsCsv } from './csvExport';
import { MeasurementItem, PageCalibration, Project } from '../types/scalemeter';

const CAL: PageCalibration = {
  id: 'cal-1',
  projectId: 'proj-1',
  pageIndex: 0,
  p1: { x: 0, y: 0 },
  p2: { x: 1, y: 0 },
  realLength: 10, // 10m full width -> 1.0 norm = 10000mm
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

describe('hvacFittingAutoNameInfo', () => {
  it('auto-generates bilingual Reducer Name and Info with W1×H1 → W2×H2, Length, and Alignment in cm and mm', () => {
    const mmRes = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: 1,
      spec: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 300,
        reducerAlignment: 'FLAT_TOP',
        eccentricSide: 'LEFT',
      },
      section: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        startShape: 'RECTANGULAR',
        startWidthMm: 400,
        startHeightMm: 400,
        widthMm: 400,
        heightMm: 300,
        sizeText: '400×400 → 400×300',
        gaugeLabel: '24 Ga',
        horizontalLengthMeters: 1.2,
        riserDeltaMm: 0,
        riserLengthMeters: 0,
        riserElbowsAdded: 0,
        totalLengthMeters: 1.2,
        surfaceAreaSqM: 1.8,
        velocityStatus: 'UNRATED',
        hasOverride: true,
        isReducer: true,
        reducerAlignment: 'FLAT_TOP',
        eccentricSide: 'LEFT',
      },
      language: 'en',
      dimUnit: 'mm',
    });

    assert.equal(mmRes.kind, 'REDUCER');
    assert.equal(mmRes.autoName, 'Reducer');
    assert.equal(mmRes.displayName, 'Reducer');
    assert.equal(mmRes.isAutoName, true);
    assert.equal(
      mmRes.displayInfo,
      '400×400 → 400×300 mm · L 1200mm · Flat Top (FOT) · Left'
    );

    const cmRes = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: 1,
      spec: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 300,
        reducerAlignment: 'FLAT_BOTTOM',
      },
      section: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        startShape: 'RECTANGULAR',
        startWidthMm: 400,
        startHeightMm: 400,
        widthMm: 400,
        heightMm: 300,
        sizeText: '400×400 → 400×300',
        gaugeLabel: '24 Ga',
        horizontalLengthMeters: 1.2,
        riserDeltaMm: 0,
        riserLengthMeters: 0,
        riserElbowsAdded: 0,
        totalLengthMeters: 1.2,
        surfaceAreaSqM: 1.8,
        velocityStatus: 'UNRATED',
        hasOverride: true,
        isReducer: true,
        reducerAlignment: 'FLAT_BOTTOM',
        eccentricSide: 'CENTER',
      },
      language: 'en',
      dimUnit: 'cm',
    });

    assert.equal(cmRes.displayName, 'Reducer');
    assert.equal(cmRes.displayInfo, '40×40 → 40×30 cm · L 120cm · Flat Bottom (FOB)');

    const arRound = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: 1,
      section: {
        segmentIndex: 1,
        shape: 'ROUND',
        startShape: 'ROUND',
        startDiameterMm: 500,
        diameterMm: 350,
        sizeText: 'Ø500 → Ø350',
        gaugeLabel: '24 Ga',
        horizontalLengthMeters: 0.8,
        riserDeltaMm: 0,
        riserLengthMeters: 0,
        riserElbowsAdded: 0,
        totalLengthMeters: 0.8,
        surfaceAreaSqM: 1.0,
        velocityStatus: 'UNRATED',
        hasOverride: true,
        isReducer: true,
        reducerAlignment: 'MIDDLE',
      },
      language: 'ar',
      dimUnit: 'cm',
    });
    assert.equal(arRound.displayName, 'نقّاص');
    assert.ok(arRound.displayInfo.includes('Ø50 → Ø35 سم'));
    assert.ok(arRound.displayInfo.includes('L 80سم'));
    assert.ok(arRound.displayInfo.includes('وسط (Middle)'));
  });

  it('auto-generates Offset Name and Info with W×H, 3D Slant Length, Drop/Rise depth & 2×45°', () => {
    const offCm = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: 1,
      spec: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 400,
        offsetDirection: 'DROP',
        offsetDepthMm: 100,
        offsetElbowAngleDeg: 45,
      },
      section: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 400,
        sizeText: '400×400',
        gaugeLabel: '24 Ga',
        horizontalLengthMeters: 0.3,
        riserDeltaMm: 100,
        riserLengthMeters: 0.141,
        totalLengthMeters: 0.316,
        riserElbowsAdded: 2,
        offsetSlantLengthMeters: 0.316,
        offsetDepthMm: 100,
        offsetDirection: 'DROP',
        offsetElbowAngleDeg: 45,
        surfaceAreaSqM: 0.5,
        velocityStatus: 'UNRATED',
        hasOverride: true,
        isOffset: true,
      },
      language: 'en',
      dimUnit: 'cm',
    });

    assert.equal(offCm.kind, 'OFFSET');
    assert.equal(offCm.autoName, 'Offset Down');
    assert.equal(offCm.displayName, 'Offset Down');
    assert.equal(offCm.displayInfo, '40×40 cm · L 31.6cm · Down ↓ 10cm (2×45°)');

    const offAr = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: 1,
      section: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 400,
        sizeText: '400×400',
        gaugeLabel: '24 Ga',
        horizontalLengthMeters: 0.5,
        riserDeltaMm: 200,
        riserLengthMeters: 0.283,
        totalLengthMeters: 0.539,
        riserElbowsAdded: 2,
        offsetSlantLengthMeters: 0.539,
        offsetDepthMm: 200,
        offsetDirection: 'RISE',
        offsetElbowAngleDeg: 45,
        surfaceAreaSqM: 0.8,
        velocityStatus: 'UNRATED',
        hasOverride: true,
        isOffset: true,
      },
      language: 'ar',
      dimUnit: 'mm',
    });

    assert.equal(offAr.displayName, 'أوفست صعود');
    assert.ok(offAr.displayInfo.includes('400×400 مم'));
    assert.ok(offAr.displayInfo.includes('L 539مم'));
    assert.ok(offAr.displayInfo.includes('صعود ↑ 200مم (2×45°)'));
  });

  it('auto-generates Elbow Name and Info respecting Centerline vs Heel radius mode and cm/mm units', () => {
    const clElbow = resolveDuctVertexFittingDisplayNameAndInfo({
      event: {
        vertexIndex: 1,
        fittingType: 'ELBOW_ARC',
        angleDeg: 90,
        arcRadiusMm: 600,
        heelRadiusMm: 800,
      },
      baseMeta: {
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 300,
        elbowRadiusMode: 'CENTERLINE',
      },
      language: 'en',
      dimUnit: 'cm',
    });
    assert.equal(clElbow.kind, 'ELBOW');
    assert.equal(clElbow.displayName, 'Arc Elbow');
    assert.ok(clElbow.displayInfo.includes('40×30 cm'));
    assert.ok(clElbow.displayInfo.includes('90°'));
    assert.ok(clElbow.displayInfo.includes('R 60cm · Heel R 80cm'));
    assert.ok(clElbow.displayInfo.includes('L 94.2cm · Heel L 125.7cm'));

    const heelElbow = resolveDuctVertexFittingDisplayNameAndInfo({
      event: {
        vertexIndex: 2,
        fittingType: 'ELBOW_90',
        angleDeg: 90,
      },
      baseMeta: {
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 300,
        elbowRadiusMode: 'HEEL',
        defaultElbowRadiusMm: 700,
      },
      language: 'en',
      dimUnit: 'mm',
    });
    assert.equal(heelElbow.displayName, 'Elbow 90°');
    assert.ok(heelElbow.displayInfo.includes('400×300 mm · 90°'));
    assert.ok(heelElbow.displayInfo.includes('Heel R 700mm (CL 500mm)'));
    assert.ok(heelElbow.displayInfo.includes('Heel L 1100mm'));

    const arElbow = resolveDuctVertexFittingDisplayNameAndInfo({
      event: {
        vertexIndex: 1,
        fittingType: 'ELBOW_45',
        angleDeg: 45,
      },
      baseMeta: {
        shape: 'ROUND',
        diameterMm: 300,
        elbowRadiusMode: 'CENTERLINE',
        defaultElbowRadiusMm: 450,
      },
      language: 'ar',
      dimUnit: 'cm',
    });
    assert.equal(arElbow.displayName, 'كوع 45°');
    assert.ok(arElbow.displayInfo.includes('Ø30 سم'));
    assert.ok(arElbow.displayInfo.includes('45°'));
    assert.ok(arElbow.displayInfo.includes('R 45سم · Heel R 60سم'));
    assert.ok(arElbow.displayInfo.includes('Heel L'));
  });

  it('respects manual segment Name/Info and vertex note overrides, and reverts cleanly when cleared', () => {
    const manualSeg = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: 1,
      spec: {
        segmentIndex: 1,
        name: 'Custom Zone Red',
        info: 'Shop built transition',
        widthMm: 400,
        heightMm: 300,
      },
      section: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        startShape: 'RECTANGULAR',
        startWidthMm: 400,
        startHeightMm: 400,
        widthMm: 400,
        heightMm: 300,
        sizeText: '400×400 → 400×300',
        gaugeLabel: '24 Ga',
        horizontalLengthMeters: 1.0,
        riserDeltaMm: 0,
        riserLengthMeters: 0,
        riserElbowsAdded: 0,
        totalLengthMeters: 1.0,
        surfaceAreaSqM: 1.5,
        velocityStatus: 'UNRATED',
        hasOverride: true,
        isReducer: true,
      },
      language: 'en',
      dimUnit: 'cm',
    });
    assert.equal(manualSeg.displayName, 'Custom Zone Red');
    assert.equal(manualSeg.displayInfo, 'Shop built transition');
    assert.equal(manualSeg.autoName, 'Reducer');
    assert.ok(manualSeg.autoInfo.includes('40×40 → 40×30 cm'));
    assert.equal(manualSeg.isAutoName, false);
    assert.equal(manualSeg.isAutoInfo, false);

    const clearedSeg = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: 1,
      spec: {
        segmentIndex: 1,
        widthMm: 400,
        heightMm: 300,
      },
      section: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        startShape: 'RECTANGULAR',
        startWidthMm: 400,
        startHeightMm: 400,
        widthMm: 400,
        heightMm: 300,
        sizeText: '400×400 → 400×300',
        gaugeLabel: '24 Ga',
        horizontalLengthMeters: 1.0,
        riserDeltaMm: 0,
        riserLengthMeters: 0,
        riserElbowsAdded: 0,
        totalLengthMeters: 1.0,
        surfaceAreaSqM: 1.5,
        velocityStatus: 'UNRATED',
        hasOverride: true,
        isReducer: true,
      },
      language: 'en',
      dimUnit: 'cm',
    });
    assert.equal(clearedSeg.displayName, 'Reducer');
    assert.ok(clearedSeg.displayInfo.includes('40×40 → 40×30 cm'));

    const manualVertex = resolveDuctVertexFittingDisplayNameAndInfo({
      event: {
        vertexIndex: 1,
        fittingType: 'ELBOW_90',
        note: 'Custom welded elbow',
      },
      baseMeta: {
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 400,
      },
      language: 'en',
      dimUnit: 'cm',
    });
    assert.equal(manualVertex.displayName, 'Elbow 90°');
    assert.equal(manualVertex.displayInfo, 'Custom welded elbow');
    assert.equal(manualVertex.autoInfo, '40×40 cm · 90°');
  });

  it('propagates auto Name & Info through section sizing, quantities, cut list, procurement order, and CSV in active unit', () => {
    const project: Project = {
      id: 'proj-1',
      title: 'MEP Floor 1',
      sourceType: 'PDF',
      mimeType: 'application/pdf',
      pageCount: 1,
      thumbnailDataUrl: '',
      createdAt: 1,
      updatedAt: 1,
    };

    const run: MeasurementItem = {
      id: 'run-1',
      projectId: 'proj-1',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.2 }, // P1
        { x: 0.3, y: 0.2 }, // P2 (2m straight)
        { x: 0.4, y: 0.2 }, // P3 (1m auto reducer)
        { x: 0.4, y: 0.4 }, // P4 (2m reduced duct, elbow 90 at P3)
        { x: 0.5, y: 0.4 }, // P5 (1m offset)
        { x: 0.7, y: 0.4 }, // P6 (2m at lower EL)
      ],
      label: 'Supply Main',
      color: '#F59E0B',
      createdAt: 1,
      ductMeta: {
        mainLineName: 'SA-01',
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 400,
        elevationMm: 3000,
        elbowRadiusMode: 'HEEL',
        defaultElbowRadiusMm: 700,
        segments: [
          { segmentIndex: 0, widthMm: 400, heightMm: 400, elevationMm: 3000, source: 'MANUAL' },
          {
            segmentIndex: 1,
            widthMm: 400,
            heightMm: 300,
            reducerAlignment: 'FLAT_TOP',
            autoDetectedKind: 'REDUCER',
            source: 'MANUAL',
          },
          { segmentIndex: 2, widthMm: 400, heightMm: 300, elevationMm: 3000, source: 'MANUAL' },
          {
            segmentIndex: 3,
            widthMm: 400,
            heightMm: 300,
            offsetDirection: 'DROP',
            offsetDepthMm: 100,
            offsetElbowAngleDeg: 45,
            autoDetectedKind: 'OFFSET',
            source: 'MANUAL',
          },
          { segmentIndex: 4, widthMm: 400, heightMm: 300, elevationMm: 2900, source: 'MANUAL' },
        ],
        segmentCurves: [
          { segmentIndex: 1, kind: 'REDUCER', reducerAlignment: 'FLAT_TOP', endWidthMm: 400, endHeightMm: 300 },
          { segmentIndex: 3, kind: 'OFFSET', offsetDirection: 'DROP', offsetDepthMm: 100, offsetElbowAngleDeg: 45 },
        ],
        events: [
          { vertexIndex: 2, fittingType: 'ELBOW_90', angleDeg: 90 },
        ],
      },
    };

    const resolved = resolveRunSectionsWithElevations(run.points, run.ductMeta!, CAL, 1);
    assert.equal(resolved.sections[1].startWidthMm, 400);
    assert.equal(resolved.sections[1].startHeightMm, 400);
    assert.equal(resolved.sections[1].widthMm, 400);
    assert.equal(resolved.sections[1].heightMm, 300);

    const qtyDetails = computeQuantitiesDuctDetails(run, CAL, 1000, 1000, 'en', 'cm');
    assert.ok(qtyDetails);
    assert.equal(qtyDetails.sections[1].name, 'Reducer');
    assert.ok(qtyDetails.sections[1].info?.includes('40×40 → 40×30 cm'));
    assert.ok(qtyDetails.sections[1].info?.includes('Flat Top (FOT)'));
    assert.equal(qtyDetails.sections[3].name, 'Offset Down');
    assert.ok(qtyDetails.sections[3].info?.includes('40×30 cm'));
    assert.ok(qtyDetails.sections[3].info?.includes('Down ↓ 10cm (2×45°)'));

    const cutList = buildHvacFabricationCutList({
      measurements: [run],
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration: CAL,
      language: 'en',
      dimUnit: 'cm',
    });
    const redFitting = cutList.fittingSpecs.find((f) => f.kind === 'REDUCER');
    const offFitting = cutList.fittingSpecs.find((f) => f.kind === 'OFFSET');
    const elbFitting = cutList.fittingSpecs.find((f) => f.kind === 'ELBOW_90');
    assert.ok(redFitting);
    assert.equal(redFitting.label, 'Reducer');
    assert.ok(redFitting.sizeDetail.includes('40×40 → 40×30 cm'));
    assert.ok(offFitting);
    assert.equal(offFitting.label, 'Offset Down');
    assert.ok(offFitting.sizeDetail.includes('Down ↓ 10cm (2×45°)'));
    assert.ok(elbFitting);
    assert.equal(elbFitting.label, 'Elbow 90°');
    assert.ok(elbFitting.sizeDetail.includes('Heel R 70cm'));
    assert.ok(elbFitting.sizeDetail.includes('Heel L'));

    const orderRows = extractDrawnDuctRuns({
      measurements: [run],
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration: CAL,
      wastePercent: 10,
      stickLengthMeters: 1.2,
      language: 'en',
      dimUnit: 'cm',
    });
    assert.equal(orderRows.length, 1);
    assert.equal(orderRows[0].segments[1].name, 'Reducer');
    assert.ok(orderRows[0].segments[1].info?.includes('40×40 → 40×30 cm'));
    assert.equal(orderRows[0].segments[3].name, 'Offset Down');
    assert.ok(orderRows[0].segments[3].info?.includes('Down ↓ 10cm (2×45°)'));
    assert.equal(orderRows[0].pointDetails[0].label, 'Elbow 90°');
    assert.ok(orderRows[0].pointDetails[0].detail.includes('Heel R 70cm'));
    assert.ok(orderRows[0].pointDetails[0].detail.includes('Heel L'));

    const { csvContent } = buildMeasurementsCsv(
      project,
      [run],
      { 0: CAL },
      { 0: { width: 1000, height: 1000 } },
      'm',
      'en',
      undefined,
      'cm'
    );
    assert.ok(csvContent.includes('-> S2: Reducer'));
    assert.ok(csvContent.includes('40×40 → 40×30 cm'));
    assert.ok(csvContent.includes('-> S4: Offset Down'));
    assert.ok(csvContent.includes('Down ↓ 10cm (2×45°)'));
    assert.ok(csvContent.includes('Heel R 70cm'));
    assert.ok(csvContent.includes('Heel L'));
  });

  it('handles combined REDUCER + OFFSET, Lateral Offset, 90° offset L=depth, and vertex-only Offset/Reducer without neighbor straight length leakage', () => {
    const combined = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: 1,
      spec: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 300,
        reducerAlignment: 'FLAT_TOP',
        offsetDirection: 'DROP',
        offsetDepthMm: 250,
        offsetElbowAngleDeg: 45,
      },
      section: {
        segmentIndex: 1,
        shape: 'RECTANGULAR',
        startShape: 'RECTANGULAR',
        startWidthMm: 600,
        startHeightMm: 400,
        widthMm: 400,
        heightMm: 300,
        sizeText: '600×400 → 400×300',
        gaugeLabel: '24 Ga',
        horizontalLengthMeters: 1.0,
        riserDeltaMm: 250,
        riserLengthMeters: 0,
        riserElbowsAdded: 2,
        offsetSlantLengthMeters: 1.031,
        totalLengthMeters: 1.031,
        surfaceAreaSqM: 1.7,
        velocityStatus: 'UNRATED',
        hasOverride: true,
        isReducer: true,
        isOffset: true,
        reducerAlignment: 'FLAT_TOP',
        offsetDirection: 'DROP',
        offsetDepthMm: 250,
        offsetElbowAngleDeg: 45,
      },
      language: 'en',
      dimUnit: 'mm',
    });
    assert.equal(combined.kind, 'REDUCER');
    assert.equal(combined.displayName, 'Reducer + Offset Down');
    assert.ok(combined.displayInfo.includes('600×400 → 400×300 mm'));
    assert.ok(combined.displayInfo.includes('Flat Top (FOT)'));
    assert.ok(combined.displayInfo.includes('Down ↓ 250mm (2×45°)'));

    const lateralAr = resolveDuctSegmentDisplayNameAndInfo({
      segmentIndex: 2,
      section: {
        segmentIndex: 2,
        shape: 'RECTANGULAR',
        widthMm: 500,
        heightMm: 400,
        sizeText: '500×400',
        gaugeLabel: '24 Ga',
        horizontalLengthMeters: 0.8,
        riserDeltaMm: 0,
        riserLengthMeters: 0,
        riserElbowsAdded: 0,
        totalLengthMeters: 0.8,
        surfaceAreaSqM: 1.4,
        velocityStatus: 'UNRATED',
        hasOverride: true,
        isOffset: true,
        offsetDirection: 'LATERAL',
        offsetDepthMm: 200,
        offsetElbowAngleDeg: 30,
      },
      language: 'ar',
      dimUnit: 'mm',
    });
    assert.equal(lateralAr.displayName, 'أوفست جانبي');
    assert.ok(lateralAr.displayInfo.includes('جانبي ↔ 200مم (2×30°)'));

    // Vertex-only 90° OFFSET must compute L = depth (250mm), NOT neighbor straight 5000mm
    const vertexOffset90 = resolveDuctVertexFittingDisplayNameAndInfo({
      event: {
        vertexIndex: 1,
        fittingType: 'OFFSET',
        offsetDirection: 'RISE',
        offsetDepthMm: 250,
        angleDeg: 90,
      },
      section: {
        shape: 'RECTANGULAR',
        widthMm: 500,
        heightMm: 400,
        totalLengthMeters: 5.0,
        isOffset: false,
      },
      language: 'en',
      dimUnit: 'mm',
    });
    assert.equal(vertexOffset90.displayName, 'Offset Up');
    assert.ok(vertexOffset90.displayInfo.includes('L 250mm'));
    assert.ok(!vertexOffset90.displayInfo.includes('5000'));
    assert.ok(vertexOffset90.displayInfo.includes('Up ↑ 250mm (2×90°)'));

    // Vertex-only REDUCER must NOT leak neighbor straight 5000mm length
    const vertexReducer = resolveDuctVertexFittingDisplayNameAndInfo({
      event: {
        vertexIndex: 1,
        fittingType: 'REDUCER',
        endWidthMm: 400,
        endHeightMm: 300,
        reducerAlignment: 'FLAT_BOTTOM',
      },
      section: {
        shape: 'RECTANGULAR',
        widthMm: 400,
        heightMm: 300,
        totalLengthMeters: 5.0,
        isReducer: false,
      },
      baseMeta: {
        shape: 'RECTANGULAR',
        widthMm: 600,
        heightMm: 400,
      },
      language: 'en',
      dimUnit: 'mm',
    });
    assert.equal(vertexReducer.displayName, 'Reducer');
    assert.ok(!vertexReducer.displayInfo.includes('5000'));
    assert.ok(vertexReducer.displayInfo.includes('Flat Bottom (FOB)'));
  });
});

