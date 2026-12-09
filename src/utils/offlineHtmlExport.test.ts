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

  it('populates Shape, W, H, Reducer Start->End, Run Breakdown, GI area & weight for general CURVE and DISTANCE measurements in Offline HTML', () => {
    const curveReducer: MeasurementItem = {
      id: 'gen-curve-html',
      projectId: 'proj-html',
      pageIndex: 0,
      type: 'CURVE',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.2 + 0.00938, y: 0.2 + 0.00938 },
      ],
      curveMeta: {
        kind: 'ARC',
        lengthIso: (Math.PI / 2) * 0.00938,
        radiusIso: 0.00938,
        sweepDeg: 90,
      },
      label: 'EAD 750x450 mm · BOD=3825 mm · EAD 500x350 mm · Flow= 1560.0 L/s',
      color: '#00E5FF',
      createdAt: 10,
    };
    const labeledDist: MeasurementItem = {
      id: 'gen-dist-html',
      projectId: 'proj-html',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.5 },
        { x: 0.15, y: 0.5 }, // 5m
      ],
      label: 'SAD 600x400 mm · BOD +3200',
      color: '#00E5FF',
      createdAt: 11,
    };
    const plainDist: MeasurementItem = {
      id: 'gen-plain-html',
      projectId: 'proj-html',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.7 },
        { x: 0.12, y: 0.7 },
      ],
      label: 'Wall Check',
      color: '#00E5FF',
      createdAt: 12,
    };

    const arRes = buildQuantitiesOfflineHtml({
      project: PROJECT,
      measurements: [curveReducer, labeledDist, plainDist],
      calibrations: { 0: CALIBRATION },
      pageDimensions: { 0: { width: 1000, height: 1000 } },
      displayUnit: 'm',
      language: 'ar',
      ductDimUnit: 'mm',
    });

    assert.ok(!/https?:\/\//i.test(arRes.htmlContent));
    assert.ok(arRes.htmlContent.includes('data-cat="CURVE"'));
    assert.ok(arRes.htmlContent.includes('750 → 500'));
    assert.ok(arRes.htmlContent.includes('450 → 350'));
    assert.ok(arRes.htmlContent.includes('مستطيل'));
    assert.ok(arRes.htmlContent.includes('نقّاص 1 · كوع 1'));
    assert.ok(arRes.htmlContent.includes('data-w-mm="750"'));
    assert.ok(arRes.htmlContent.includes('data-end-w-mm="500"'));
    assert.ok(arRes.htmlContent.includes('data-w-mm="600"'));
    assert.ok(arRes.htmlContent.includes('data-h-mm="400"'));

    const payload = extractOfflineHtmlCalculatorData(arRes.htmlContent);
    assert.ok(payload);
    assert.equal(payload.runs.length, 2);
    assert.equal(payload.reducers.length, 1);
    assert.equal(payload.reducers[0].fromWidthMm, 750);
    assert.equal(payload.reducers[0].fromHeightMm, 450);
    assert.equal(payload.reducers[0].toWidthMm, 500);
    assert.equal(payload.reducers[0].toHeightMm, 350);
    assert.equal(payload.elbowsAndFittings.length, 1);
    assert.equal(payload.straights.length, 1);
    assert.ok(payload.summary.totalGiAreaSqM > 12);
    assert.ok(payload.summary.totalWeightKg > 50);

    // Non-HVAC Wall Check row has no fabricated W/H data attributes
    const wallRowMatch = arRes.htmlContent.match(/<tr class="q-row"[^>]*data-id="gen-plain-html"[^>]*>/);
    assert.ok(wallRowMatch);
    assert.ok(!wallRowMatch[0].includes('data-w-mm='));

    const enRes = buildQuantitiesOfflineHtml({
      project: PROJECT,
      measurements: [curveReducer],
      calibrations: { 0: CALIBRATION },
      pageDimensions: { 0: { width: 1000, height: 1000 } },
      displayUnit: 'm',
      language: 'en',
      ductDimUnit: 'mm',
    });
    assert.ok(enRes.htmlContent.includes('Reducer 1 · Elbow 1'));
    assert.ok(enRes.htmlContent.includes('750 → 500'));
    assert.ok(enRes.htmlContent.includes('450 → 350'));
  });

  it('exports Clearance & 3D Elevation Clash Schedule with rule presets, Z-clashes, and fix notes in Offline HTML', () => {
    const clearanceItem: MeasurementItem = {
      id: 'clr-z-1',
      projectId: 'proj-html',
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.2, y: 0.2 },
        { x: 0.205, y: 0.2 },
      ],
      label: 'GAP · SA-1 ↔ RA-2',
      color: '#FB7185',
      createdAt: 20,
      clearanceMeta: {
        mode: 'AUTO_PAIR',
        sourceKind: 'DUCT_OUTER',
        targetKind: 'DUCT_OUTER',
        sourceLabel: 'SA-1',
        targetLabel: 'RA-2',
        orientation: 'PERP',
        trueGapMm: 0,
        rulePreset: 'VERTICAL_Z',
        minClearanceMm: 150,
        verticalGapMm: -180,
        isVerticalClash: true,
        fixNote: 'Route RA-2 below 2800 BOP',
        isAutoAudit: true,
      },
    };

    const res = buildQuantitiesOfflineHtml({
      project: PROJECT,
      measurements: [DUCT_ITEM, clearanceItem],
      calibrations: { 0: CALIBRATION },
      pageDimensions: { 0: { width: 1000, height: 1000 } },
      displayUnit: 'mm',
      language: 'en',
      ductDimUnit: 'mm',
    });

    assert.ok(res.htmlContent.includes('data-schedule="clearances"'));
    assert.ok(res.htmlContent.includes('Clearance &amp; 3D Elevation Clash Schedule'));
    assert.ok(res.htmlContent.includes('Z-CLASH'));
    assert.ok(res.htmlContent.includes('Route RA-2 below 2800 BOP'));

    const payload = extractOfflineHtmlCalculatorData(res.htmlContent);
    assert.ok(payload);
    assert.equal(payload.clearances.length, 1);
    assert.equal(payload.clearances[0].rulePreset, 'VERTICAL_Z');
    assert.equal(payload.clearances[0].isVerticalClash, true);
    assert.equal(payload.clearances[0].verticalGapMm, -180);
    assert.equal(payload.clearances[0].fixNote, 'Route RA-2 below 2800 BOP');
    assert.equal(payload.clearances[0].isAutoAudit, true);
  });

  it('embeds Size & Gauge Matrix tab, organize controls, and working zero-URL Free Offline AI JS engine', async () => {
    const vm = await import('node:vm');
    const enRes = buildQuantitiesOfflineHtml({
      project: PROJECT,
      measurements: [DUCT_ITEM],
      calibrations: { 0: CALIBRATION },
      pageDimensions: { 0: { width: 1000, height: 1000 } },
      displayUnit: 'm',
      language: 'en',
      ductDimUnit: 'mm',
      insulationEnabled: true,
    });

    assert.ok(!/https?:\/\//i.test(enRes.htmlContent));
    assert.ok(enRes.htmlContent.includes('data-tab-btn="matrix"'));
    assert.ok(enRes.htmlContent.includes('data-schedule="matrix"'));
    assert.ok(enRes.htmlContent.includes('id="f-system"'));
    assert.ok(enRes.htmlContent.includes('id="f-group"'));
    assert.ok(enRes.htmlContent.includes('id="f-sort"'));
    assert.ok(enRes.htmlContent.includes('id="offline-ai-panel"'));
    assert.ok(enRes.htmlContent.includes('data-zone-for="m-1"'));

    // Extract embedded JSON and embedded organizer/AI <script> and execute in node:vm
    const payload = extractOfflineHtmlCalculatorData(enRes.htmlContent);
    assert.ok(payload);
    const scriptMatches = Array.from(
      enRes.htmlContent.matchAll(/<script(?:[^>]*)>([\s\S]*?)<\/script>/gi)
    );
    const jsCode = scriptMatches[scriptMatches.length - 1]?.[1] ?? '';
    assert.ok(jsCode.includes('evaluateOfflineAiResponse'));

    const makeMockEl = (initialVal = '') => ({
      value: initialVal,
      textContent: '',
      innerHTML: '',
      className: '',
      options: [{ value: 'ALL', textContent: 'All' }],
      appendChild: () => {},
      classList: { toggle: () => false, add: () => {}, remove: () => {}, contains: () => false },
      getAttribute: () => '',
      setAttribute: () => {},
      querySelectorAll: () => [],
      querySelector: () => null,
    });
    const elements: Record<string, ReturnType<typeof makeMockEl>> = {
      'scalemeter-duct-data': { ...makeMockEl(), textContent: JSON.stringify(payload) },
      'f-system': makeMockEl('ALL'),
      'f-shape': makeMockEl('ALL'),
      'f-gauge': makeMockEl('ALL'),
      'f-group': makeMockEl('NONE'),
      'f-sort': makeMockEl('DEFAULT'),
      'q-search': makeMockEl(''),
      'mx-waste': makeMockEl('10'),
      'mx-sheet-area': makeMockEl('2.98'),
      'ai-output': makeMockEl(''),
    };
    const ctx = vm.createContext({
      document: {
        readyState: 'complete',
        getElementById: (id: string) => elements[id] || null,
        querySelectorAll: () => [],
        querySelector: () => null,
        createElement: () => makeMockEl(),
      },
      localStorage: {
        store: {} as Record<string, string>,
        getItem(k: string) { return this.store[k] ?? null; },
        setItem(k: string, v: string) { this.store[k] = v; },
      },
      setTimeout,
      Math,
      JSON,
      parseFloat,
      parseInt,
      isFinite,
      Number,
      String,
      Array,
      Object,
    });
    vm.runInContext(jsCode, ctx);

    // 1. Matrix with 20% waste increases gross GI area and sheet count cleanly
    const mxBase = vm.runInContext("computeSizeGaugeMatrix(0, 2.9768, 'ALL', 'ALL', 'ALL', '')", ctx);
    const mxWaste = vm.runInContext("computeSizeGaugeMatrix(20, 2.9768, 'ALL', 'ALL', 'ALL', '')", ctx);
    assert.ok(mxBase.rows.length >= 1);
    assert.ok(mxWaste.totals.grossSqM > mxBase.totals.grossSqM * 1.19);
    assert.ok(mxWaste.totals.sheets >= mxBase.totals.sheets);

    // 2. English AI commands: group by gauge, waste 15%, audit, cost estimator, auto zones
    const grpGauge = vm.runInContext("evaluateOfflineAiResponse('group by gauge')", ctx);
    assert.equal(elements['f-group'].value, 'GAUGE');
    assert.ok(grpGauge.bodyHtml.includes('Gauge'));

    const sheetPlan = vm.runInContext("evaluateOfflineAiResponse('sheet cut plan waste 15%')", ctx);
    assert.ok(sheetPlan.title.includes('15%'));
    assert.ok(sheetPlan.bodyHtml.includes('Total Sheets Required'));

    const auditEn = vm.runInContext("evaluateOfflineAiResponse('audit clashes and issues')", ctx);
    assert.ok(auditEn.bodyHtml.includes('clearance') || auditEn.bodyHtml.includes('Zero clearance clashes'));

    const costEn = vm.runInContext("evaluateOfflineAiResponse('price 12')", ctx);
    assert.ok(costEn.bodyHtml.includes('Estimated Material Total'));

    // 3. Arabic Offline HTML embedded AI commands
    const arRes = buildQuantitiesOfflineHtml({
      project: PROJECT,
      measurements: [DUCT_ITEM],
      calibrations: { 0: CALIBRATION },
      pageDimensions: { 0: { width: 1000, height: 1000 } },
      displayUnit: 'm',
      language: 'ar',
      ductDimUnit: 'mm',
    });
    assert.ok(!/https?:\/\//i.test(arRes.htmlContent));
    const arScripts = Array.from(arRes.htmlContent.matchAll(/<script(?:[^>]*)>([\s\S]*?)<\/script>/gi));
    const arJs = arScripts[arScripts.length - 1]?.[1] ?? '';
    const arPayload = extractOfflineHtmlCalculatorData(arRes.htmlContent);
    elements['scalemeter-duct-data'].textContent = JSON.stringify(arPayload);
    elements['f-group'].value = 'NONE';
    elements['f-system'].value = 'ALL';
    vm.runInContext(arJs, ctx);

    const arSup = vm.runInContext("evaluateOfflineAiResponse('تغذية فقط')", ctx);
    assert.equal(elements['f-system'].value, 'SUPPLY');
    assert.ok(arSup.title.includes('تنظيم'));

    const arGauge = vm.runInContext("evaluateOfflineAiResponse('اجمع حسب الجيج')", ctx);
    assert.equal(elements['f-group'].value, 'GAUGE');
    assert.ok(arGauge.bodyHtml.includes('جيج'));

    const arWaste = vm.runInContext("evaluateOfflineAiResponse('خطة الألواح هالك 18%')", ctx);
    assert.ok(arWaste.title.includes('18%'));

    const arAudit = vm.runInContext("evaluateOfflineAiResponse('فحص تعارضات')", ctx);
    assert.ok(arAudit.title.includes('الفحص الهندسي'));
  });
});

