import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MeasurementItem, PageCalibration, Project } from '../types/scalemeter';
import {
  buildQuantitiesOfflineHtml,
  extractOfflineHtmlCalculatorData,
} from './offlineHtmlExport';

const CALIBRATION: PageCalibration = {
  id: 'proj-html:0',
  projectId: 'proj-html',
  pageIndex: 0,
  p1: { x: 0.1, y: 0.1 },
  p2: { x: 0.2, y: 0.1 },
  realLength: 10,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

const PROJECT: Project = {
  id: 'proj-html',
  title: 'Hospital HVAC <Wing A>',
  sourceType: 'DWG',
  mimeType: 'application/acad',
  pageCount: 1,
  thumbnailDataUrl: '',
  createdAt: 1,
  updatedAt: 1,
};

const DUCT_ITEM: MeasurementItem = {
  id: 'm-1',
  projectId: 'proj-html',
  pageIndex: 0,
  type: 'DISTANCE',
  points: [
    { x: 0.1, y: 0.2 },
    { x: 0.2, y: 0.2 },
    { x: 0.25, y: 0.2 },
    { x: 0.28, y: 0.2 },
  ],
  label: 'AHU-01 Supply',
  color: '#F59E0B',
  createdAt: 1,
  ductMeta: {
    mainLineName: 'AHU-01 Trunk',
    system: 'SUPPLY',
    shape: 'RECTANGULAR',
    widthMm: 800,
    heightMm: 400,
    segments: [
      {
        segmentIndex: 1,
        offsetDirection: 'RISE',
        offsetDepthMm: 350,
        offsetElbowAngleDeg: 45,
        source: 'MANUAL',
      },
      {
        segmentIndex: 2,
        widthMm: 500,
        heightMm: 350,
        reducerAlignment: 'FLAT_BOTTOM',
        eccentricSide: 'RIGHT',
        source: 'MANUAL',
      },
    ],
    segmentCurves: [
      {
        segmentIndex: 1,
        kind: 'OFFSET',
        offsetDirection: 'RISE',
        offsetDepthMm: 350,
        offsetElbowAngleDeg: 45,
      },
      {
        segmentIndex: 2,
        kind: 'REDUCER',
        endWidthMm: 500,
        endHeightMm: 350,
        reducerAlignment: 'FLAT_BOTTOM',
        eccentricSide: 'RIGHT',
      },
    ],
    events: [{ vertexIndex: 3, fittingType: 'ELBOW_90', angleDeg: 90, arcRadiusMm: 450 }],
  },
};

describe('offlineHtmlExport', () => {
  it('generates zero-external-CDN offline HTML with escaped title and all HVAC schedules', () => {
    const res = buildQuantitiesOfflineHtml({
      project: PROJECT,
      measurements: [DUCT_ITEM],
      calibrations: { 0: CALIBRATION },
      pageDimensions: { 0: { width: 1000, height: 1000 } },
      displayUnit: 'm',
      language: 'en',
      ductDimUnit: 'mm',
    });

    assert.equal(res.filename, 'Hospital_HVAC_Wing_A_quantities.html');
    assert.ok(res.htmlContent.startsWith('<!DOCTYPE html>'));
    assert.ok(res.htmlContent.includes('dir="ltr"'));
    // Escapes < and > in project title
    assert.ok(res.htmlContent.includes('Hospital HVAC &lt;Wing A&gt;'));
    assert.ok(!res.htmlContent.includes('<Wing A>'));
    // Strictly zero external URLs
    assert.ok(!/https?:\/\//i.test(res.htmlContent));
    // Contains Straight, Reducer, Offset, and Elbow schedules & details
    assert.ok(res.htmlContent.includes('Straight Ducts Schedule'));
    assert.ok(res.htmlContent.includes('Reducers &amp; Transitions Schedule'));
    assert.ok(res.htmlContent.includes('Offsets Schedule'));
    assert.ok(res.htmlContent.includes('Elbows &amp; Fittings Schedule'));
    assert.ok(res.htmlContent.includes('800×400'));
    assert.ok(res.htmlContent.includes('500×350'));
    assert.ok(res.htmlContent.includes('350 mm'));
    assert.ok(res.htmlContent.includes('window.print()'));
  });

  it('supports Arabic RTL offline HTML export cleanly', () => {
    const res = buildQuantitiesOfflineHtml({
      project: PROJECT,
      measurements: [DUCT_ITEM],
      calibrations: { 0: CALIBRATION },
      pageDimensions: { 0: { width: 1000, height: 1000 } },
      displayUnit: 'm',
      language: 'ar',
      ductDimUnit: 'cm',
    });

    assert.ok(res.htmlContent.includes('lang="ar" dir="rtl"'));
    assert.ok(res.htmlContent.includes('جدول ملخص الكميات'));
    assert.ok(res.htmlContent.includes('جدول النقّاصات والانتقالات'));
    assert.ok(res.htmlContent.includes('جدول الأوفستات'));
    assert.ok(res.htmlContent.includes('80×40'));
    assert.ok(res.htmlContent.includes('50×35'));
  });

  it('filters exported lines by selectedIds and renders active SMACNA gauge guideline weight table', () => {
    const secondRun: MeasurementItem = {
      ...DUCT_ITEM,
      id: 'm-2',
      label: 'EXCLUDED-RETURN-99',
      ductMeta: {
        ...DUCT_ITEM.ductMeta!,
        mainLineName: 'EXCLUDED-RETURN-99',
        exportStatus: 'EXPORTED',
      },
    };
    const res = buildQuantitiesOfflineHtml({
      project: PROJECT,
      measurements: [DUCT_ITEM, secondRun],
      calibrations: { 0: CALIBRATION },
      pageDimensions: { 0: { width: 1000, height: 1000 } },
      displayUnit: 'm',
      language: 'en',
      ductDimUnit: 'mm',
      selectedIds: new Set(['m-1']),
      gaugeGuideline: {
        rules: [
          { id: 'r1', maxDimMm: 500, gaugeLabel: '24 Ga' },
          { id: 'r2', maxDimMm: 1250, gaugeLabel: '20 Ga' },
        ],
        upperGaugeLabel: '16 Ga',
      },
    });

    assert.ok(res.htmlContent.includes('AHU-01 Trunk'));
    assert.ok(!res.htmlContent.includes('EXCLUDED-RETURN-99'));
    assert.ok(res.htmlContent.includes('SMACNA Duct Gauge Guideline'));
    assert.ok(res.htmlContent.includes('8.09'));
    assert.ok(res.htmlContent.includes('12.97'));
  });

  it('embeds machine-readable scalemeter-duct-data JSON, typed W/H/D/L data attributes, section tabs, and offline CSV/JSON exporters', () => {
    const roundRun: MeasurementItem = {
      id: 'm-round',
      projectId: 'proj-html',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.4 },
        { x: 0.4, y: 0.4 }, // 30m at 10m/0.1 => 3.0? wait: p1=(0.1,0.1) to p2=(0.2,0.1)=10m => 0.1 norm = 10m => 0.3 norm = 30m
      ],
      label: 'RA-01 Round',
      color: '#10B981',
      createdAt: 2,
      ductMeta: {
        mainLineName: 'RA-01 Round',
        system: 'RETURN',
        shape: 'ROUND',
        diameterMm: 450,
        cfm: 1600,
        events: [],
      },
    };
    const res = buildQuantitiesOfflineHtml({
      project: { ...PROJECT, title: 'Plant </script> Test' },
      measurements: [DUCT_ITEM, roundRun],
      calibrations: { 0: CALIBRATION },
      pageDimensions: { 0: { width: 1000, height: 1000 } },
      displayUnit: 'm',
      language: 'en',
      ductDimUnit: 'mm',
      insulationEnabled: true,
      insulationThicknessMm: 25,
      calculatorItems: [
        {
          id: 'calc-1',
          name: '90° Elbow',
          unit: 'pcs',
          qty: 2,
          source: 'CALCULATOR',
          fittingType: 'ELBOW',
          specText: '800×400 mm',
          gaugeLabel: '22 Ga',
          areaSqM: 3.4,
          totalWeightKg: 24.5,
          sheetCount: 2,
        },
      ],
    });

    // Built-in section tabs and offline CSV / JSON actions
    assert.ok(res.htmlContent.includes('data-tab-btn="straights"'));
    assert.ok(res.htmlContent.includes('exportOfflineCsv()'));
    assert.ok(res.htmlContent.includes('downloadEmbeddedJson()'));
    assert.ok(res.htmlContent.includes('copyEmbeddedJson(this)'));
    assert.ok(res.htmlContent.includes('<th class="num">W (mm)</th>'));
    assert.ok(res.htmlContent.includes('<th class="num">H (mm)</th>'));
    assert.ok(res.htmlContent.includes('<th class="num">D (mm)</th>'));
    assert.ok(res.htmlContent.includes('<th class="num">L (m)</th>'));
    assert.ok(res.htmlContent.includes('<th class="num">L (mm)</th>'));

    // HTML data-* attributes on rows for DOM parsers
    assert.ok(res.htmlContent.includes('data-row-kind="straight"'));
    assert.ok(res.htmlContent.includes('data-w-mm="800"'));
    assert.ok(res.htmlContent.includes('data-h-mm="400"'));
    assert.ok(res.htmlContent.includes('data-d-mm="450"'));

    // Embedded JSON safely handles </script> in title and preserves exact W/H/D/L numbers
    const payload = extractOfflineHtmlCalculatorData(res.htmlContent);
    assert.ok(payload, 'Expected parseable scalemeter-duct-data JSON script tag');
    assert.equal(payload.schemaVersion, '1.0');
    assert.equal(payload.project.title, 'Plant </script> Test');
    assert.equal(payload.runs.length, 2);
    assert.ok(payload.straights.length >= 2);
    const firstRect = payload.straights.find((s) => s.shape === 'RECTANGULAR');
    assert.ok(firstRect);
    assert.equal(firstRect.widthMm, 800);
    assert.equal(firstRect.heightMm, 400);
    assert.ok(firstRect.lengthM > 0);
    assert.equal(firstRect.lengthMm, Math.round(firstRect.lengthM * 1000));
    const roundStraight = payload.straights.find((s) => s.shape === 'ROUND');
    assert.ok(roundStraight);
    assert.equal(roundStraight.diameterMm, 450);
    assert.equal(payload.reducers.length, 1);
    assert.equal(payload.reducers[0].fromWidthMm, 800);
    assert.equal(payload.reducers[0].toWidthMm, 500);
    assert.equal(payload.reducers[0].toHeightMm, 350);
    assert.equal(payload.offsets.length, 1);
    assert.equal(payload.offsets[0].depthMm, 350);
    assert.equal(payload.calculatorItems.length, 1);
    assert.equal(payload.calculatorItems[0].sheetCount, 2);
  });
});


