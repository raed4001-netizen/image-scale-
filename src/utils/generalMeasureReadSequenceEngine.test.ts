import test from 'node:test';
import assert from 'node:assert/strict';
import { applyReadSpecToOrderedMeasurement } from './generalMeasureReadSequenceEngine';
import { parseHvacCalloutTexts } from './hvacLeaderTagEngine';
import { resolveGeneralMeasurementHvacSummary } from './generalMeasureFittingEngine';
import { computeQuantitiesRowsAndTotals } from './quantitiesDuctSummary';
import { buildQuantitiesBreakdown } from './quantitiesBreakdown';
import { buildQuantitiesOfflineHtml, extractOfflineHtmlCalculatorData } from './offlineHtmlExport';
import { buildMeasurementsCsv } from './csvExport';
import {
  MeasurementGroupSession,
  MeasurementItem,
  PageCalibration,
  Project,
} from '../types/scalemeter';

const CAL: PageCalibration = {
  id: 'cal-seq-0',
  projectId: 'proj-seq',
  pageIndex: 0,
  p1: { x: 0.1, y: 0.5 },
  p2: { x: 0.2, y: 0.5 },
  realLength: 1,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

const PROJECT: Project = {
  id: 'proj-seq',
  title: 'Sequential Read Test',
  sourceType: 'DWG',
  mimeType: 'application/acad',
  pageCount: 1,
  thumbnailDataUrl: '',
  createdAt: 1,
  updatedAt: 1,
};

test('ungrouped General measure -> Read sequential chain detects Reducer + Offset split and chains downstream without phantom offset', () => {
  const p1: MeasurementItem = {
    id: 'm1',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.3 },
      { x: 0.3, y: 0.3 },
    ],
    label: '',
    color: '#00E5FF',
    createdAt: 1,
  };
  const p2: MeasurementItem = {
    id: 'm2',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.3, y: 0.3 },
      { x: 0.5, y: 0.3 },
    ],
    label: '',
    color: '#00E5FF',
    createdAt: 2,
  };
  const p3: MeasurementItem = {
    id: 'm3',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.5, y: 0.3 },
      { x: 0.7, y: 0.3 },
    ],
    label: '',
    color: '#00E5FF',
    createdAt: 3,
  };

  let items: MeasurementItem[] = [p1, p2, p3];

  // Read #1 on Piece 1: SAD 800x400 mm BOD=3000 mm
  const r1 = applyReadSpecToOrderedMeasurement({
    measurements: items,
    session: null,
    parsed: parseHvacCalloutTexts(['SAD 800x400 mm BOD=3000 mm']),
    pickedText: 'SAD 800x400 mm BOD=3000 mm',
    targetItem: items[0],
    language: 'en',
    dimUnit: 'mm',
  });
  assert.equal(r1.transitionDetected, undefined);
  assert.ok(r1.itemPatches['m1']);
  items = items.map((m) => (r1.itemPatches[m.id] ? { ...m, ...r1.itemPatches[m.id] } : m));
  assert.equal(items[0].segmentSpecs?.[0]?.widthMm, 800);
  assert.equal(items[0].segmentSpecs?.[0]?.heightMm, 400);

  // Read #2 on Piece 2: SAD 600x300 mm BOD=3700 mm
  // Compares vs Piece 1 (800x400 BOD=3000): size changed AND center rose +600mm -> Reducer + Offset Up!
  const r2 = applyReadSpecToOrderedMeasurement({
    measurements: items,
    session: null,
    parsed: parseHvacCalloutTexts(['SAD 600x300 mm BOD=3700 mm']),
    pickedText: 'SAD 600x300 mm BOD=3700 mm',
    targetItem: items[1],
    language: 'en',
    dimUnit: 'mm',
  });
  assert.equal(r2.transitionDetected?.isReducer, true);
  assert.equal(r2.transitionDetected?.isOffset, true);
  assert.equal(r2.transitionDetected?.offsetDirection, 'RISE');
  assert.ok((r2.transitionDetected?.offsetDepthMm ?? 0) >= 600);
  items = items.map((m) => (r2.itemPatches[m.id] ? { ...m, ...r2.itemPatches[m.id] } : m));

  assert.equal(items[1].segmentCurves?.[0]?.kind, 'REDUCER');
  assert.equal(items[1].segmentCurves?.[0]?.endWidthMm, 600);
  assert.equal(items[1].segmentCurves?.[0]?.endHeightMm, 300);
  assert.equal(items[1].segmentSpecs?.[0]?.widthMm, 800);
  assert.equal(items[1].segmentSpecs?.[0]?.offsetDirection, 'RISE');
  assert.ok(items[1].label.includes('Reducer'));
  assert.ok(items[1].label.includes('Offset'));

  // Read #3 on Piece 3: SAD 500x250 mm BOD=3700 mm
  // Compares vs Piece 2's trailing spec (600x300 BOD=3700) -> pure Bottom Straight Reducer, NO phantom Offset!
  const r3 = applyReadSpecToOrderedMeasurement({
    measurements: items,
    session: null,
    parsed: parseHvacCalloutTexts(['SAD 500x250 mm BOD=3700 mm']),
    pickedText: 'SAD 500x250 mm BOD=3700 mm',
    targetItem: items[2],
    language: 'en',
    dimUnit: 'mm',
  });
  assert.equal(r3.transitionDetected?.isReducer, true);
  assert.equal(r3.transitionDetected?.isOffset, false);
  assert.equal(r3.transitionDetected?.reducerAlignment, 'FLAT_BOTTOM');
  items = items.map((m) => (r3.itemPatches[m.id] ? { ...m, ...r3.itemPatches[m.id] } : m));

  // Verify Quantities + Breakdown splits m2 into R1 and O1 separately without GI double-counting
  const resolvedM2 = resolveGeneralMeasurementHvacSummary(items[1], 1000, 1000, CAL, 'm', 'en', 'mm');
  assert.ok(resolvedM2);
  assert.equal(resolvedM2.isReducer, true);
  assert.equal(resolvedM2.segments[0].isOffset, true);

  const qty = computeQuantitiesRowsAndTotals(items, { 0: CAL }, 1000, 1000, 'm', 'en', 'Note', 'mm');
  const bd = buildQuantitiesBreakdown(qty.rows, 'en', 'mm');
  assert.equal(bd.byRunId['m2'].reducers.length, 1);
  assert.equal(bd.byRunId['m2'].offsets.length, 1);
  assert.equal(bd.byRunId['m2'].reducers[0].code, 'R1');
  assert.equal(bd.byRunId['m2'].offsets[0].code, 'O1');
  assert.ok(
    Math.abs(
      bd.byRunId['m2'].reducers[0].giAreaSqM +
        bd.byRunId['m2'].offsets[0].giAreaSqM -
        bd.byRunId['m2'].totalGiAreaSqM
    ) < 1e-6
  );
  assert.equal(bd.byRunId['m3'].reducers.length, 1);
  assert.equal(bd.byRunId['m3'].offsets.length, 0);

  // Verify Offline HTML + CSV include separated Reducer and Offset pieces cleanly
  const html = buildQuantitiesOfflineHtml({
    project: PROJECT,
    measurements: items,
    calibrations: { 0: CAL },
    pageDimensions: { 0: { width: 1000, height: 1000 } },
    displayUnit: 'm',
    language: 'en',
    ductDimUnit: 'mm',
  });
  const payload = extractOfflineHtmlCalculatorData(html.htmlContent);
  assert.ok(payload);
  assert.equal(payload.summary.reducerCount, 2);
  assert.equal(payload.summary.offsetCount, 1);
  assert.equal(payload.reducers.length, 2);
  assert.equal(payload.offsets.length, 1);

  const csv = buildMeasurementsCsv(
    PROJECT,
    items,
    { 0: CAL },
    { 0: { width: 1000, height: 1000 } },
    'm',
    'en',
    undefined,
    'mm'
  );
  assert.ok(csv.csvContent.includes('=== REDUCERS PIECES ==='));
  assert.ok(csv.csvContent.includes('=== OFFSETS PIECES ==='));
});

test('updating upstream piece via Read automatically reconciles immediately following downstream piece', () => {
  const m1: MeasurementItem = {
    id: 'up-1',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.4 },
      { x: 0.3, y: 0.4 },
    ],
    label: 'SA 700x400 mm · BOD=3000 mm',
    segmentSpecs: [
      {
        segmentIndex: 0,
        shape: 'RECTANGULAR',
        widthMm: 700,
        heightMm: 400,
        elevationMm: 3000,
        elevationRef: 'BOP',
        source: 'CAD',
      },
    ],
    color: '#00E5FF',
    createdAt: 1,
  };
  const m2: MeasurementItem = {
    id: 'dn-2',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.3, y: 0.4 },
      { x: 0.5, y: 0.4 },
    ],
    label: 'SA 500x300 mm · BOD=3000 mm',
    segmentSpecs: [
      {
        segmentIndex: 0,
        shape: 'RECTANGULAR',
        widthMm: 500,
        heightMm: 300,
        elevationMm: 3000,
        elevationRef: 'BOP',
        source: 'CAD',
      },
    ],
    color: '#00E5FF',
    createdAt: 2,
  };

  // Re-Read upstream piece m1 as 500x300 BOD=3400 (now matches size of m2, but shifted elevation!)
  const res = applyReadSpecToOrderedMeasurement({
    measurements: [m1, m2],
    session: null,
    parsed: parseHvacCalloutTexts(['SAD 500x300 mm BOD=3400 mm']),
    pickedText: 'SAD 500x300 mm BOD=3400 mm',
    targetItem: m1,
    language: 'en',
    dimUnit: 'mm',
  });

  assert.ok(res.itemPatches['up-1']);
  assert.ok(res.downstreamReconciledIds.includes('dn-2'));
  const dnPatch = res.itemPatches['dn-2'];
  assert.ok(dnPatch);
  // Downstream dn-2 becomes a pure Offset Down 400mm (no longer a Reducer!)
  assert.equal(dnPatch.segmentCurves, undefined);
  assert.equal(dnPatch.segmentSpecs?.[0]?.offsetDirection, 'DROP');
  assert.equal(dnPatch.segmentSpecs?.[0]?.offsetDepthMm, 400);
});

test('open CURVE elbow within Group gets smart Read sequential Reducer + Offset split', () => {
  const session: MeasurementGroupSession = {
    groupId: 'grp-curve-seq',
    groupName: 'Main Supply',
    seqCounter: 1,
    carriedSpec: {
      shape: 'RECTANGULAR',
      widthMm: 800,
      heightMm: 400,
      system: 'SUPPLY',
      elevationMm: 3000,
      elevationRef: 'BOP',
      rawLabel: 'SA 800x400 BOD=3000',
    },
  };
  const s1: MeasurementItem = {
    id: 'gc-1',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.5 },
      { x: 0.3, y: 0.5 },
    ],
    label: 'Main Supply · SA · S1 · 800×400 mm · BOD=3000 mm',
    color: '#00E5FF',
    createdAt: 1,
    groupMeta: {
      groupId: session.groupId,
      groupName: session.groupName,
      seqIndex: 1,
      partCode: 'S1',
      isAutoNamed: true,
      carriedSpec: session.carriedSpec,
    },
  };
  const curveTarget: MeasurementItem = {
    id: 'gc-2',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'CURVE',
    points: [
      { x: 0.3, y: 0.5 },
      { x: 0.38, y: 0.53 },
      { x: 0.42, y: 0.62 },
    ],
    curveMeta: { kind: 'ARC', closed: false, sweepDeg: 90 },
    label: '',
    color: '#00E5FF',
    createdAt: 2,
  };

  const out = applyReadSpecToOrderedMeasurement({
    measurements: [s1, curveTarget],
    session,
    parsed: parseHvacCalloutTexts(['SA 600x300 BOD=3700']),
    pickedText: 'SA 600x300 BOD=3700',
    targetItem: curveTarget,
    language: 'en',
    dimUnit: 'mm',
  });

  assert.equal(out.transitionDetected?.isReducer, true);
  assert.equal(out.transitionDetected?.isOffset, true);
  const cPatch = out.itemPatches['gc-2'];
  assert.ok(cPatch?.label?.includes('Reducer R2'));
  assert.ok(cPatch?.label?.includes('Offset O2'));
  assert.equal(cPatch?.curveMeta?.ductWidthMm, 800);
  assert.equal(cPatch?.segmentSpecs?.length, 2);
});
