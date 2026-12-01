import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MeasurementItem, PageCalibration, Project } from '../types/scalemeter';
import { buildQuantitiesOfflineHtml } from './offlineHtmlExport';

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
});
