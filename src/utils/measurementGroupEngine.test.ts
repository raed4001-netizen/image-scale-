import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyGroupContextToNewMeasurement,
  applyReadSpecToGroupSession,
  buildMeasurementGroupRollups,
  inferReducerAndLevelTransition,
} from './measurementGroupEngine';
import { resolveGeneralMeasurementHvacSummary } from './generalMeasureFittingEngine';
import { computeQuantitiesRowsAndTotals } from './quantitiesDuctSummary';
import { buildQuantitiesBreakdown } from './quantitiesBreakdown';
import { buildQuantitiesOfflineHtml, extractOfflineHtmlCalculatorData } from './offlineHtmlExport';
import { buildMeasurementsCsv } from './csvExport';
import { parseHvacCalloutTexts, readDuctTagInBox } from './hvacLeaderTagEngine';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import {
  CarriedHvacSpecSnapshot,
  MeasurementGroupSession,
  MeasurementItem,
  PageCalibration,
  Project,
} from '../types/scalemeter';

const CAL: PageCalibration = {
  id: 'cal-0',
  projectId: 'proj-isu',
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
  id: 'proj-isu',
  title: 'ISU Duct Takeoff',
  sourceType: 'DWG',
  mimeType: 'application/acad',
  pageCount: 1,
  thumbnailDataUrl: '',
  createdAt: 1,
  updatedAt: 1,
};

function rectSpec(
  widthMm: number,
  heightMm: number,
  elevationMm?: number,
  elevationRef?: 'BOP' | 'TOP' | 'CL'
): CarriedHvacSpecSnapshot {
  return {
    shape: 'RECTANGULAR',
    widthMm,
    heightMm,
    system: 'EXHAUST',
    ...(elevationMm !== undefined ? { elevationMm } : {}),
    ...(elevationRef ? { elevationRef } : {}),
    rawLabel: `${widthMm}x${heightMm}`,
  };
}

test('inferReducerAndLevelTransition detects Top Straight (FLAT_TOP), Bottom Straight (FLAT_BOTTOM), Middle, and Offset', () => {
  // 500x400 BOD=3200 (Top=3600) -> 400x300 BOD=3300 (Top=3600): Top stays flush -> FLAT_TOP
  const flatTop = inferReducerAndLevelTransition(
    rectSpec(500, 400, 3200, 'BOP'),
    rectSpec(400, 300, 3300, 'BOP')
  );
  assert.equal(flatTop.isReducer, true);
  assert.equal(flatTop.reducerAlignment, 'FLAT_TOP');
  assert.equal(flatTop.isOffset, false);

  // 500x400 BOD=3200 -> 400x300 BOD=3200: Bottom stays flush -> FLAT_BOTTOM
  const flatBot = inferReducerAndLevelTransition(
    rectSpec(500, 400, 3200, 'BOP'),
    rectSpec(400, 300, 3200, 'BOP')
  );
  assert.equal(flatBot.isReducer, true);
  assert.equal(flatBot.reducerAlignment, 'FLAT_BOTTOM');
  assert.equal(flatBot.isOffset, false);

  // 500x400 BOD=3200 (CL=3400) -> 400x300 BOD=3250 (CL=3400): Center stays aligned -> MIDDLE
  const middle = inferReducerAndLevelTransition(
    rectSpec(500, 400, 3200, 'BOP'),
    rectSpec(400, 300, 3250, 'BOP')
  );
  assert.equal(middle.isReducer, true);
  assert.equal(middle.reducerAlignment, 'MIDDLE');
  assert.equal(middle.isOffset, false);

  // TOP ref explicitly flush at TOP=3600 -> FLAT_TOP
  const explicitTopFlush = inferReducerAndLevelTransition(
    rectSpec(600, 400, 3600, 'TOP'),
    rectSpec(500, 300, 3600, 'TOP')
  );
  assert.equal(explicitTopFlush.isReducer, true);
  assert.equal(explicitTopFlush.reducerAlignment, 'FLAT_TOP');

  // Large vertical shift + size change -> Reducer + Offset Up
  const reducerAndOffset = inferReducerAndLevelTransition(
    rectSpec(500, 400, 3200, 'BOP'),
    rectSpec(400, 300, 3900, 'BOP')
  );
  assert.equal(reducerAndOffset.isReducer, true);
  assert.equal(reducerAndOffset.isOffset, true);
  assert.equal(reducerAndOffset.offsetDirection, 'RISE');
  assert.ok((reducerAndOffset.offsetDepthMm ?? 0) > 600);

  // Same size + level change -> pure Offset Up
  const pureOffset = inferReducerAndLevelTransition(
    rectSpec(500, 400, 3200, 'BOP'),
    rectSpec(500, 400, 3550, 'BOP')
  );
  assert.equal(pureOffset.isReducer, false);
  assert.equal(pureOffset.isOffset, true);
  assert.equal(pureOffset.offsetDirection, 'RISE');
  assert.equal(pureOffset.offsetDepthMm, 350);
});

test('Duct ISU Group workflow: carries Read specs across lines & elbows, auto-detects Top Straight Reducer on new Read, and exports to Quantities/HTML/CSV', () => {
  let session: MeasurementGroupSession | null = {
    groupId: 'grp-isu',
    groupName: 'Duct ISU',
    seqCounter: 0,
  };

  // Step 1: User reads Info in draft mode: "EAD-01 500x400 mm BOD=3200 mm 1200 CFM"
  const read1Text = 'EAD-01 500x400 mm BOD=3200 mm 1200 CFM';
  const parsed1 = parseHvacCalloutTexts([read1Text]);
  const r1 = applyReadSpecToGroupSession({
    session,
    parsed: parsed1,
    pickedText: read1Text,
    language: 'en',
    dimUnit: 'mm',
  });
  session = r1.nextSession;
  assert.equal(session.carriedSpec?.widthMm, 500);
  assert.equal(session.carriedSpec?.heightMm, 400);
  assert.equal(session.carriedSpec?.elevationMm, 3200);

  // Step 2: Draw first straight line WITHOUT naming it manually -> inherits 500x400 + smart name
  const line1Res = applyGroupContextToNewMeasurement(
    {
      id: 'm1',
      projectId: PROJECT.id,
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.4, y: 0.2 },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: 1,
    },
    session,
    'en',
    'mm'
  );
  const item1 = line1Res.item;
  session = line1Res.nextSession!;
  assert.equal(item1.groupMeta?.groupName, 'Duct ISU');
  assert.equal(item1.groupMeta?.partCode, 'S1');
  assert.ok(item1.label.includes('Duct ISU'));
  assert.ok(item1.label.includes('500×400'));
  assert.equal(item1.segmentSpecs?.[0]?.widthMm, 500);
  assert.equal(item1.segmentSpecs?.[0]?.heightMm, 400);

  // Step 3: Draw an arc elbow -> inherits 500x400 + auto-names as Elbow
  const curveRes = applyGroupContextToNewMeasurement(
    {
      id: 'm2',
      projectId: PROJECT.id,
      pageIndex: 0,
      type: 'CURVE',
      points: [
        { x: 0.4, y: 0.2 },
        { x: 0.48, y: 0.23 },
        { x: 0.5, y: 0.3 },
      ],
      curveMeta: { kind: 'ARC', closed: false, sweepDeg: 90 },
      label: '',
      color: '#00E5FF',
      createdAt: 2,
    },
    session,
    'en',
    'mm'
  );
  const item2 = curveRes.item;
  session = curveRes.nextSession!;
  assert.equal(item2.groupMeta?.partCode, 'E2');
  assert.ok(item2.label.includes('Elbow E2'));
  assert.equal(item2.curveMeta?.ductWidthMm, 500);
  assert.equal(item2.segmentSpecs?.[0]?.widthMm, 500);

  // Step 4: Read new Info where size drops 500x400 -> 400x300 and BOD=3200 -> BOD=3300 (Top Straight!)
  const read2Text = 'EAD-01 400x300 mm BOD=3300 mm';
  const parsed2 = parseHvacCalloutTexts([read2Text]);
  const r2 = applyReadSpecToGroupSession({
    session,
    parsed: parsed2,
    pickedText: read2Text,
    language: 'en',
    dimUnit: 'mm',
  });
  session = r2.nextSession;
  assert.equal(r2.transitionDetected?.isReducer, true);
  assert.equal(r2.transitionDetected?.reducerAlignment, 'FLAT_TOP');
  assert.equal(session.pendingTransition?.isReducer, true);
  assert.equal(session.pendingTransition?.reducerAlignment, 'FLAT_TOP');

  // Step 5: Draw next line (Reducer piece) -> auto-tagged as Reducer R3, FLAT_TOP, 500x400 -> 400x300
  const line3Res = applyGroupContextToNewMeasurement(
    {
      id: 'm3',
      projectId: PROJECT.id,
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.5, y: 0.3 },
        { x: 0.6, y: 0.3 },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: 3,
    },
    session,
    'en',
    'mm'
  );
  const item3 = line3Res.item;
  session = line3Res.nextSession!;
  assert.equal(item3.groupMeta?.partCode, 'R3');
  assert.equal(item3.groupMeta?.reducerAlignment, 'FLAT_TOP');
  assert.ok(item3.label.includes('Reducer R3'));
  assert.ok(item3.label.includes('500×400 → 400×300'));
  assert.ok(item3.label.includes('Top Straight'));
  assert.equal(item3.segmentCurves?.[0]?.kind, 'REDUCER');
  assert.equal(item3.segmentCurves?.[0]?.endWidthMm, 400);
  assert.equal(item3.segmentCurves?.[0]?.endHeightMm, 300);
  assert.equal(item3.segmentCurves?.[0]?.reducerAlignment, 'FLAT_TOP');

  // Step 6: Next line after reducer carries forward 400x300 automatically
  assert.equal(session.carriedSpec?.widthMm, 400);
  assert.equal(session.carriedSpec?.heightMm, 300);
  assert.equal(session.pendingTransition, undefined);

  const line4Res = applyGroupContextToNewMeasurement(
    {
      id: 'm4',
      projectId: PROJECT.id,
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.6, y: 0.3 },
        { x: 0.8, y: 0.3 },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: 4,
    },
    session,
    'en',
    'mm'
  );
  const item4 = line4Res.item;
  assert.equal(item4.groupMeta?.partCode, 'S4');
  assert.equal(item4.segmentSpecs?.[0]?.widthMm, 400);
  assert.equal(item4.segmentSpecs?.[0]?.heightMm, 300);

  // Verify General HVAC Summary resolves item3 Reducer & alignment cleanly
  const genSummary3 = resolveGeneralMeasurementHvacSummary(
    item3,
    1000,
    1000,
    CAL,
    'm',
    'en',
    'mm'
  );
  assert.ok(genSummary3);
  assert.equal(genSummary3.isReducer, true);
  assert.equal(genSummary3.fromSizeText, '500×400');
  assert.equal(genSummary3.toSizeText, '400×300');
  assert.equal(genSummary3.reducerAlignment, 'FLAT_TOP');
  assert.ok(genSummary3.giAreaSqM > 0);
  assert.ok(genSummary3.weightKg > 0);

  // Verify Quantities, Breakdown, Rollups, Offline HTML, and CSV
  const allItems: MeasurementItem[] = [item1, item2, item3, item4];
  const quantities = computeQuantitiesRowsAndTotals(
    allItems,
    { 0: CAL },
    1000,
    1000,
    'm',
    'en',
    'Note',
    'mm'
  );
  const rollups = buildMeasurementGroupRollups(quantities.rows);
  assert.equal(rollups.length, 1);
  assert.equal(rollups[0].groupName, 'Duct ISU');
  assert.equal(rollups[0].itemCount, 4);
  assert.ok(rollups[0].totalGiAreaSqM > 5);
  assert.ok(rollups[0].totalWeightKg > 15);
  assert.equal(rollups[0].reducerCount, 1);

  const bd = buildQuantitiesBreakdown(quantities.rows, 'en', 'mm');
  assert.equal(bd.reducers.length, 1);
  assert.equal(bd.reducers[0].alignment, 'FLAT_TOP');
  assert.ok(bd.reducers[0].alignmentText.includes('Flat Top'));

  const htmlRes = buildQuantitiesOfflineHtml({
    project: PROJECT,
    measurements: allItems,
    calibrations: { 0: CAL },
    pageDimensions: { 0: { width: 1000, height: 1000 } },
    displayUnit: 'm',
    language: 'en',
    ductDimUnit: 'mm',
  });
  assert.equal(/https?:\/\//i.test(htmlRes.htmlContent), false);
  assert.ok(htmlRes.htmlContent.includes('data-group="Duct ISU"'));
  const jsonPayload = extractOfflineHtmlCalculatorData(htmlRes.htmlContent);
  assert.ok(jsonPayload);
  assert.equal(jsonPayload.reducers[0].alignment, 'FLAT_TOP');
  assert.equal(jsonPayload.runs[0].groupName, 'Duct ISU');

  const csvRes = buildMeasurementsCsv(
    PROJECT,
    allItems,
    { 0: CAL },
    { 0: { width: 1000, height: 1000 } },
    'm',
    'en',
    undefined,
    'mm'
  );
  assert.ok(csvRes.csvContent.includes('Duct ISU'));
  assert.ok(csvRes.csvContent.includes('500×400 → 400×300'));
  assert.ok(csvRes.csvContent.includes('Top Straight'));
});

test('applyReadSpecToGroupSession onto existing item detects Bottom Straight reducer against previous group item', () => {
  const session: MeasurementGroupSession = {
    groupId: 'grp-isu-2',
    groupName: 'Duct ISU',
    seqCounter: 1,
    carriedSpec: rectSpec(600, 400, 3000, 'BOP'),
  };
  const prevItem: MeasurementItem = {
    id: 'p-1',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.3, y: 0.2 },
    ],
    label: 'Duct ISU · S1 · 600×400 mm',
    color: '#00E5FF',
    createdAt: 1,
    groupMeta: {
      groupId: 'grp-isu-2',
      groupName: 'Duct ISU',
      seqIndex: 1,
      partCode: 'S1',
      isAutoNamed: true,
      carriedSpec: rectSpec(600, 400, 3000, 'BOP'),
    },
  };
  const targetItem: MeasurementItem = {
    id: 'p-2',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.3, y: 0.2 },
      { x: 0.4, y: 0.2 },
    ],
    label: '',
    color: '#00E5FF',
    createdAt: 2,
  };

  const readText = 'SA 500x300 mm BOD=3000 mm';
  const outcome = applyReadSpecToGroupSession({
    session,
    parsed: parseHvacCalloutTexts([readText]),
    pickedText: readText,
    targetItem,
    previousItemInGroup: prevItem,
    language: 'en',
    dimUnit: 'mm',
  });

  assert.equal(outcome.transitionDetected?.isReducer, true);
  assert.equal(outcome.transitionDetected?.reducerAlignment, 'FLAT_BOTTOM');
  assert.equal(outcome.itemPatch?.groupMeta?.reducerAlignment, 'FLAT_BOTTOM');
  assert.ok(outcome.itemPatch?.label?.includes('Bottom Straight'));
  assert.equal(outcome.itemPatch?.segmentCurves?.[0]?.kind, 'REDUCER');
  assert.equal(outcome.nextSession.carriedSpec?.widthMm, 500);
});

test('separates combined Reducer + Offset into independent Reducer and Offset pieces for both General Groups and Smart Ducts without double-counting GI/weight', () => {
  // 1. General Measurement Group with combined Reducer + Offset on DISTANCE AND CURVE
  let session: MeasurementGroupSession = {
    groupId: 'grp-sep',
    groupName: 'Duct Sep',
    seqCounter: 0,
  };
  session = applyReadSpecToGroupSession({
    session,
    parsed: parseHvacCalloutTexts(['SAD 500x400 mm BOD=3200 mm']),
    pickedText: 'SAD 500x400 mm BOD=3200 mm',
    language: 'en',
    dimUnit: 'mm',
  }).nextSession;

  // Draft re-read at seqCounter === 0 must NOT trigger a phantom Reducer
  const draftReRead = applyReadSpecToGroupSession({
    session,
    parsed: parseHvacCalloutTexts(['SAD 450x350 mm BOD=3200 mm']),
    pickedText: 'SAD 450x350 mm BOD=3200 mm',
    language: 'en',
    dimUnit: 'mm',
  });
  assert.equal(draftReRead.transitionDetected, undefined);
  assert.equal(draftReRead.nextSession.pendingTransition, undefined);

  // Restore 500x400 BOD=3200 and draw item1
  session = applyReadSpecToGroupSession({
    session: draftReRead.nextSession,
    parsed: parseHvacCalloutTexts(['SAD 500x400 mm BOD=3200 mm']),
    pickedText: 'SAD 500x400 mm BOD=3200 mm',
    language: 'en',
    dimUnit: 'mm',
  }).nextSession;

  const r1 = applyGroupContextToNewMeasurement(
    {
      id: 'g-s1',
      projectId: PROJECT.id,
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.3, y: 0.2 },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: 1,
    },
    session,
    'en',
    'mm'
  );
  assert.ok(r1.nextSession);
  session = r1.nextSession;

  // Read 400x300 BOD=3900 => Size changed (500x400 -> 400x300) AND elevation shifted (+700mm -> Offset RISE 600mm!)
  const queued = applyReadSpecToGroupSession({
    session,
    parsed: parseHvacCalloutTexts(['SAD 400x300 mm BOD=3900 mm']),
    pickedText: 'SAD 400x300 mm BOD=3900 mm',
    language: 'en',
    dimUnit: 'mm',
  });
  session = queued.nextSession;
  assert.equal(queued.transitionDetected?.isReducer, true);
  assert.equal(queued.transitionDetected?.isOffset, true);
  assert.equal(queued.transitionDetected?.offsetDirection, 'RISE');
  assert.ok((queued.transitionDetected?.offsetDepthMm ?? 0) >= 500);

  const r2Dist = applyGroupContextToNewMeasurement(
    {
      id: 'g-d2',
      projectId: PROJECT.id,
      pageIndex: 0,
      type: 'DISTANCE',
      points: [
        { x: 0.3, y: 0.2 },
        { x: 0.5, y: 0.2 },
      ],
      label: '',
      color: '#00E5FF',
      createdAt: 2,
    },
    session,
    'en',
    'mm'
  );
  assert.ok(r2Dist.nextSession);
  session = r2Dist.nextSession;

  // Also test CURVE item receiving combined Reducer + Offset directly via single-label callout
  const curveCombo: MeasurementItem = {
    id: 'g-c3',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'CURVE',
    points: [
      { x: 0.5, y: 0.2 },
      { x: 0.6, y: 0.3 },
    ],
    curveMeta: { kind: 'ARC', lengthIso: 0.15, radiusIso: 0.1, sweepDeg: 90 },
    label: 'SAD 400x300 mm BOD=3900 → SAD 300x200 mm BOD=4500',
    color: '#00E5FF',
    createdAt: 3,
    groupMeta: {
      groupId: session.groupId,
      groupName: session.groupName,
      seqIndex: 3,
      partCode: 'C3',
      isAutoNamed: false,
    },
  };

  // 2. Smart Duct run with explicit REDUCER segment curve AND OFFSET vertex event + elevation jump
  const smartRun: MeasurementItem = {
    id: 'sd-combo-1',
    projectId: PROJECT.id,
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.1, y: 0.6 },
      { x: 0.3, y: 0.6 },
      { x: 0.5, y: 0.6 },
      { x: 0.7, y: 0.6 },
    ],
    label: 'Main Combo Duct',
    color: '#00E5FF',
    createdAt: 4,
    ductMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 700,
      heightMm: 500,
      elevationMm: 3000,
      elevationRef: 'BOP',
      elbowRadiusMode: 'HEEL',
      mainLineName: 'Main Supply Combo',
      segmentCurves: [
        {
          segmentIndex: 1,
          kind: 'REDUCER',
          endWidthMm: 500,
          endHeightMm: 350,
          reducerAlignment: 'FLAT_TOP',
          eccentricSide: 'CENTER',
        },
      ],
      events: [
        {
          vertexIndex: 1,
          segmentIndex: 1,
          fittingType: 'OFFSET',
          offsetDirection: 'RISE',
          offsetDepthMm: 500,
          angleDeg: 45,
        },
      ],
    },
  };

  const smartResolved = resolveRunSectionsWithElevations(
    smartRun.points,
    smartRun.ductMeta!,
    CAL,
    1
  );
  assert.equal(smartResolved.sections[1].isReducer, true);
  assert.equal(smartResolved.sections[1].isOffset, true);
  assert.equal(smartResolved.sections[1].offsetDirection, 'RISE');
  assert.equal(smartResolved.sections[1].offsetDepthMm, 500);

  const items: MeasurementItem[] = [r1.item, r2Dist.item, curveCombo, smartRun];
  const quantities = computeQuantitiesRowsAndTotals(
    items,
    { 0: CAL },
    1000,
    1000,
    'm',
    'en',
    'Note',
    'mm'
  );
  const bd = buildQuantitiesBreakdown(quantities.rows, 'en', 'mm');

  // Expect 3 separate Reducers AND 3 separate Offsets across Group DISTANCE, Group CURVE, Smart Duct
  assert.equal(bd.reducers.length, 3);
  assert.equal(bd.offsets.length, 3);
  assert.equal(bd.totals.totalReducerCount, 3);
  assert.equal(bd.totals.totalOffsetCount, 3);

  // Zero double-counting: GI area and weight of (Reducer + Offset) pieces must equal the run/segment total
  const d2Bd = bd.byRunId['g-d2'];
  assert.equal(d2Bd.reducers.length, 1);
  assert.equal(d2Bd.offsets.length, 1);
  assert.equal(d2Bd.reducers[0].code, 'R1');
  assert.equal(d2Bd.offsets[0].code, 'O1');
  assert.ok(Math.abs(d2Bd.reducers[0].giAreaSqM + d2Bd.offsets[0].giAreaSqM - d2Bd.totalGiAreaSqM) < 1e-6);
  assert.ok(Math.abs(d2Bd.reducers[0].weightKg + d2Bd.offsets[0].weightKg - d2Bd.totalWeightKg) < 1e-6);

  const c3Bd = bd.byRunId['g-c3'];
  assert.equal(c3Bd.reducers.length, 1);
  assert.equal(c3Bd.offsets.length, 1);
  assert.ok(Math.abs(c3Bd.reducers[0].giAreaSqM + c3Bd.offsets[0].giAreaSqM - c3Bd.totalGiAreaSqM) < 1e-6);

  const sdBd = bd.byRunId['sd-combo-1'];
  assert.equal(sdBd.reducers.length, 1);
  assert.equal(sdBd.offsets.length, 1);
  assert.equal(sdBd.reducers[0].code, 'R2');
  assert.equal(sdBd.offsets[0].code, 'O2');
  const sumSdPiecesGi =
    sdBd.straights.reduce((s, x) => s + x.giAreaSqM, 0) +
    sdBd.reducers.reduce((s, x) => s + x.giAreaSqM, 0) +
    sdBd.offsets.reduce((s, x) => s + x.giAreaSqM, 0);
  assert.ok(Math.abs(sumSdPiecesGi - sdBd.totalGiAreaSqM) < 1e-5);

  // Group rollups count both reducerCount and offsetCount accurately
  const rollups = buildMeasurementGroupRollups(quantities.rows);
  assert.equal(rollups.length, 1);
  assert.equal(rollups[0].reducerCount, 2);
  assert.equal(rollups[0].offsetCount, 2);

  // Offline HTML exports separate reducers & offsets cleanly with zero external URLs
  const htmlRes = buildQuantitiesOfflineHtml({
    project: PROJECT,
    measurements: items,
    calibrations: { 0: CAL },
    pageDimensions: { 0: { width: 1000, height: 1000 } },
    displayUnit: 'm',
    language: 'en',
    ductDimUnit: 'mm',
  });
  assert.equal(/https?:\/\//i.test(htmlRes.htmlContent), false);
  const payload = extractOfflineHtmlCalculatorData(htmlRes.htmlContent);
  assert.ok(payload);
  assert.equal(payload.summary.reducerCount, 3);
  assert.equal(payload.summary.offsetCount, 3);
  assert.equal(payload.reducers.length, 3);
  assert.equal(payload.offsets.length, 3);

  // CSV exports separate REDUCERS PIECES & OFFSETS PIECES tables
  const csvRes = buildMeasurementsCsv(
    PROJECT,
    items,
    { 0: CAL },
    { 0: { width: 1000, height: 1000 } },
    'm',
    'en',
    undefined,
    'mm'
  );
  assert.ok(csvRes.csvContent.includes('=== REDUCERS PIECES ==='));
  assert.ok(csvRes.csvContent.includes('=== OFFSETS PIECES ==='));
  assert.ok(csvRes.csvContent.includes('Main Supply Combo'));
});

test('readDuctTagInBox captures right-aligned and center-aligned CAD text touching box edge and multi-elevation callout', () => {
  const det = readDuctTagInBox({
    boxRect: { x: 0.25, y: 0.4, w: 0.12, h: 0.05 },
    ductPoints: [
      { x: 0.1, y: 0.5 },
      { x: 0.5, y: 0.5 },
    ],
    segments: [],
    textAnnotations: [
      // Anchor at x=0.39 sits just past right edge 0.37, but right-aligned text extends left into box!
      { text: 'SAD 500x400 mm BOD=3200', x: 0.39, y: 0.425 },
    ],
    aspectRatio: 1,
    textMode: 'HVAC',
  });
  assert.equal(det.found, true);
  assert.equal(det.parsed.found, true);
  assert.equal(det.parsed.widthMm, 500);
  assert.equal(det.parsed.heightMm, 400);
  assert.equal(det.parsed.elevationMm, 3200);

  const dualEl = parseHvacCalloutTexts(['EAD 750x450 BOD=3825 → EAD 500x350 BOD=4425']);
  assert.equal(dualEl.isReducer, true);
  assert.equal(dualEl.elevationMm, 3825);
  assert.equal(dualEl.endElevationMm, 4425);
  assert.equal(dualEl.endWidthMm, 500);
  assert.equal(dualEl.endHeightMm, 350);
});

