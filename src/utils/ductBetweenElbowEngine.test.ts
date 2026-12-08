import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectDuctRunTerminals,
  extractPointContinuationDraft,
  extractTerminalContinuationDraft,
  findDuctRunPointSnap,
  findDuctRunTerminalSnap,
  findTwoPointDuctElbowBridge,
  mergeTwoDuctRunsWithElbowBridge,
  solveTangentElbowArcFromDirections,
} from './ductBetweenElbowEngine';
import { resolveDuctRunOptionGroupName } from './ductOrderGroups';
import { MeasurementItem, PageCalibration } from '../types/scalemeter';

const CAL_10M: PageCalibration = {
  id: 'cal-1',
  projectId: 'proj-1',
  pageIndex: 0,
  p1: { x: 0, y: 0 },
  p2: { x: 1, y: 0 },
  realLength: 10,
  unit: 'm',
  pageWidthPx: 1000,
  pageHeightPx: 1000,
  updatedAt: 1,
};

function makeDuctRun(
  id: string,
  pts: Array<{ x: number; y: number }>,
  overrides?: Partial<MeasurementItem['ductMeta']>
): MeasurementItem {
  return {
    id,
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: pts,
    label: `Supply · 600x400`,
    color: '#F59E0B',
    createdAt: 1,
    ductMeta: {
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 600,
      heightMm: 400,
      events: [],
      ...overrides,
    },
  };
}

test('solveTangentElbowArcFromDirections solves exact 90° and 45° elbows between two straight directions', () => {
  // 90° bend from East (0.2,0.2)->(0.4,0.2) to South (0.5,0.3)->(0.5,0.6)
  // Radius = 0.1 * 10000mm = 1000mm
  const sol90 = solveTangentElbowArcFromDirections({
    startPoint: { x: 0.4, y: 0.2 },
    endPoint: { x: 0.5, y: 0.3 },
    aspectRatio: 1,
    incomingDirIso: { x: 1, y: 0 },
    outgoingDirIso: { x: 0, y: 1 },
    calibration: CAL_10M,
    ductWidthMm: 600,
  });
  assert.ok(sol90, 'Expected valid 90° tangent solution');
  assert.equal(sol90.sweepDeg, 90);
  assert.ok(Math.abs((sol90.radiusMm ?? 0) - 1000) <= 5, `Expected R≈1000mm, got ${sol90.radiusMm}`);
  // Arc bows toward NE intersection (0.5, 0.2): apex ≈ (0.4707, 0.2293)
  assert.ok(Math.abs(sol90.apex.x - 0.4707) < 0.004, `apex.x=${sol90.apex.x}`);
  assert.ok(Math.abs(sol90.apex.y - 0.2293) < 0.004, `apex.y=${sol90.apex.y}`);
  assert.ok(sol90.arcSamples.length >= 10);

  // 45° bend from East (1, 0) to SE (cos 45, sin 45)
  const r = 0.1;
  const pEnd45 = {
    x: 0.4 + r * Math.sin(Math.PI / 4),
    y: 0.2 + r * (1 - Math.cos(Math.PI / 4)),
  };
  const sol45 = solveTangentElbowArcFromDirections({
    startPoint: { x: 0.4, y: 0.2 },
    endPoint: pEnd45,
    aspectRatio: 1,
    incomingDirIso: { x: 1, y: 0 },
    outgoingDirIso: { x: Math.SQRT1_2, y: Math.SQRT1_2 },
    calibration: CAL_10M,
    ductWidthMm: 400,
  });
  assert.ok(sol45, 'Expected valid 45° tangent solution');
  assert.equal(sol45.sweepDeg, 45);
  assert.ok(Math.abs((sol45.radiusMm ?? 0) - 1000) <= 10, `Expected R≈1000mm, got ${sol45.radiusMm}`);
});

test('solveTangentElbowArcFromDirections solves 2-point forward elbow with single incoming straight tangent', () => {
  // User drew straight segment (0.1,0.5) -> (0.3,0.5), switched to ELBOW_ARC, and clicked (0.4,0.4)
  // Expect 90° upward curve of radius 0.1 (1000mm) tangent at (0.3, 0.5)
  const sol = solveTangentElbowArcFromDirections({
    startPoint: { x: 0.3, y: 0.5 },
    endPoint: { x: 0.4, y: 0.4 },
    aspectRatio: 1,
    incomingDirIso: { x: 1, y: 0 },
    outgoingDirIso: null,
    calibration: CAL_10M,
    ductWidthMm: 500,
  });
  assert.ok(sol);
  assert.equal(sol.sweepDeg, 90);
  assert.ok(Math.abs((sol.radiusMm ?? 0) - 1000) <= 5);
  // Bow upward-right toward (0.4, 0.5): apex.y > 0.45, apex.x > 0.35
  assert.ok(sol.apex.x > 0.36 && sol.apex.y > 0.46, `Got apex=(${sol.apex.x}, ${sol.apex.y})`);
});

test('findTwoPointDuctElbowBridge finds bridge between two straight ducts regardless of point capture order and rejects outer away-ends', () => {
  // Run 1 captured Eastbound: (0.1, 0.2) -> (0.38, 0.2)
  const run1 = makeDuctRun('r1', [
    { x: 0.1, y: 0.2 },
    { x: 0.38, y: 0.2 },
  ]);
  // Run 2 captured in REVERSE order (Northbound ending at elbow bottom!): (0.48, 0.6) -> (0.48, 0.3)
  const run2 = makeDuctRun('r2', [
    { x: 0.48, y: 0.6 },
    { x: 0.48, y: 0.3 },
  ]);

  const terminals = collectDuctRunTerminals([run1, run2], 1);
  assert.equal(terminals.length, 4);

  // Hover near the gap between (0.38, 0.2) and (0.48, 0.3)
  const bridge = findTwoPointDuctElbowBridge({ x: 0.45, y: 0.24 }, [run1, run2], {
    aspectRatio: 1,
    calibration: CAL_10M,
    ductWidthMm: 600,
  });
  assert.ok(bridge, 'Expected 2-point elbow bridge between facing terminals');
  assert.equal(bridge.termA.end, 'END');
  assert.equal(bridge.termB.end, 'END');
  assert.equal(bridge.solution.sweepDeg, 90);

  // Hovering far outside at left end of Run 1 must NOT pair away-facing outer terminals
  const outerMiss = findTwoPointDuctElbowBridge({ x: 0.08, y: 0.2 }, [run1, run2], {
    aspectRatio: 1,
    calibration: CAL_10M,
  });
  assert.equal(outerMiss, null);
});

test('findDuctRunTerminalSnap snaps generously onto open straight duct endpoints', () => {
  const run1 = makeDuctRun('r1', [
    { x: 0.1, y: 0.2 },
    { x: 0.4, y: 0.2 },
  ]);
  const snap = findDuctRunTerminalSnap({ x: 0.415, y: 0.212 }, [run1], {
    pageWidthScreenPx: 1000,
    pageHeightScreenPx: 1000,
    tolerancePx: 26,
  });
  assert.ok(snap);
  assert.equal(snap.end, 'END');
  assert.deepEqual(snap.point, { x: 0.4, y: 0.2 });
});

test('mergeTwoDuctRunsWithElbowBridge merges two straight runs into one continuous run preserving sizes, direction, and elbow event', () => {
  // Run A captured starting at elbow (reversed!): (0.38, 0.2) -> (0.1, 0.2)
  const runA = makeDuctRun(
    'runA',
    [
      { x: 0.38, y: 0.2 },
      { x: 0.1, y: 0.2 },
    ],
    {
      widthMm: 800,
      heightMm: 500,
      segments: [{ segmentIndex: 0, widthMm: 800, heightMm: 500 }],
    }
  );
  // Run B captured ending at elbow (reversed!): (0.48, 0.6) -> (0.48, 0.3)
  const runB = makeDuctRun(
    'runB',
    [
      { x: 0.48, y: 0.6 },
      { x: 0.48, y: 0.3 },
    ],
    {
      widthMm: 600,
      heightMm: 400,
      segments: [{ segmentIndex: 0, widthMm: 600, heightMm: 400 }],
    }
  );

  const bridge = findTwoPointDuctElbowBridge({ x: 0.43, y: 0.25 }, [runA, runB], {
    aspectRatio: 1,
    calibration: CAL_10M,
    ductWidthMm: 800,
  });
  assert.ok(bridge);

  const merged = mergeTwoDuctRunsWithElbowBridge({
    candidate: bridge,
    aspectRatio: 1,
    calibration: CAL_10M,
    displayUnit: 'm',
    language: 'en',
  });

  // Check point order flows continuously from far end (0.1,0.2) -> (0.38,0.2) -> (0.48,0.3) -> (0.48,0.6)
  assert.equal(merged.points.length, 4);
  assert.deepEqual(merged.points[0], { x: 0.1, y: 0.2 });
  assert.deepEqual(merged.points[1], { x: 0.38, y: 0.2 });
  assert.deepEqual(merged.points[2], { x: 0.48, y: 0.3 });
  assert.deepEqual(merged.points[3], { x: 0.48, y: 0.6 });

  const elbowCurves = merged.ductMeta?.segmentCurves?.filter((c) => c.kind === 'ELBOW_ARC') ?? [];
  assert.equal(elbowCurves.length, 1);
  assert.equal(elbowCurves[0].segmentIndex, 1);
  assert.equal(elbowCurves[0].angleDeg, 90);

  const elbowEvents = merged.ductMeta?.events?.filter((ev) => ev.fittingType === 'ELBOW_ARC') ?? [];
  assert.equal(elbowEvents.length, 1);
  assert.equal(elbowEvents[0].vertexIndex, 2);

  // Preserved per-segment widths across merged sections
  const seg0 = merged.ductMeta?.segments?.find((s) => s.segmentIndex === 0);
  const seg2 = merged.ductMeta?.segments?.find((s) => s.segmentIndex === 2);
  assert.equal(seg0?.widthMm, 800);
  assert.equal(seg2?.widthMm, 600);
});

test('findTwoPointDuctElbowBridge supports anchored 2-click flow and non-square aspect ratio', () => {
  // 16:9 canvas: 90° bend of isotropic radius 0.1 means dx = 0.1 / 2 = 0.05 (at aspect 2.0), dy = 0.1
  const aspect = 2;
  const run1 = makeDuctRun('r1', [
    { x: 0.2, y: 0.3 },
    { x: 0.35, y: 0.3 },
  ]);
  const run2 = makeDuctRun('r2', [
    { x: 0.4, y: 0.4 },
    { x: 0.4, y: 0.7 },
  ]);

  // Anchored on Run 1's end (0.35, 0.3), user clicks Point 2 near Run 2's start (0.402, 0.398)
  const anchored = findTwoPointDuctElbowBridge({ x: 0.402, y: 0.398 }, [run1, run2], {
    aspectRatio: aspect,
    calibration: CAL_10M,
    anchorStartPoint: { x: 0.35, y: 0.3 },
    lockedCenterlineRadiusMm: 1000,
    ductWidthMm: 500,
  });
  assert.ok(anchored, 'Expected anchored 2-point bridge to match Run 1 end and Run 2 start');
  assert.equal(anchored.solution.sweepDeg, 90);
  assert.equal(anchored.solution.radiusMm, 1000);

  // Wider gap (~0.354 iso) succeeds when anchored on Point 1
  const wideRun2 = makeDuctRun('r2-wide', [
    { x: 0.475, y: 0.55 },
    { x: 0.475, y: 0.8 },
  ]);
  const wideAnchored = findTwoPointDuctElbowBridge({ x: 0.476, y: 0.551 }, [run1, wideRun2], {
    aspectRatio: aspect,
    calibration: CAL_10M,
    anchorStartPoint: { x: 0.35, y: 0.3 },
    ductWidthMm: 500,
  });
  assert.ok(wideAnchored, 'Expected anchored bridge to connect across 0.354 iso gap');
  assert.equal(wideAnchored.solution.sweepDeg, 90);
});

test('extractTerminalContinuationDraft inherits specs and resolves same Order Group from straight duct endpoints', () => {
  // Plain unnamed Line 1 (no explicit optionGroup, no mainLineName) -> resolves to "Line 1" / "خط 1"
  const unnamedRun = makeDuctRun(
    'r-unnamed',
    [
      { x: 0.1, y: 0.2 },
      { x: 0.4, y: 0.2 },
    ],
    {
      system: 'RETURN',
      shape: 'RECTANGULAR',
      widthMm: 450,
      heightMm: 250,
      elevationMm: 3200,
      elevationRef: 'BOP',
      cfm: 1800,
      lineNumber: 1,
      elbowRadiusMode: 'HEEL',
      defaultElbowRadiusMm: 500,
      notes: 'Acoustic lined',
    }
  );

  const enDraft = extractTerminalContinuationDraft(
    { measurement: unnamedRun, end: 'END' },
    [unnamedRun],
    'en'
  );
  assert.equal(enDraft.optionGroup, 'Line 1');
  assert.equal(enDraft.draftMeta.optionGroup, 'Line 1');
  assert.equal(enDraft.draftMeta.system, 'RETURN');
  assert.equal(enDraft.draftMeta.widthMm, '450');
  assert.equal(enDraft.draftMeta.heightMm, '250');
  assert.equal(enDraft.draftMeta.elevationMm, '3200');
  assert.equal(enDraft.draftMeta.elevationRef, 'BOP');
  assert.equal(enDraft.draftMeta.cfm, '1800');
  assert.equal(enDraft.draftMeta.elbowRadiusMode, 'HEEL');
  assert.equal(enDraft.draftMeta.defaultElbowRadiusMm, '500');
  assert.equal(enDraft.draftMeta.notes, 'Acoustic lined');
  assert.equal(enDraft.draftMeta.sizeTagSource, 'MANUAL');
  assert.equal(enDraft.sizeSummary, '450×250');

  // Verify the continued run resolves to the exact same Order Group name as the original run
  const parentOrderGroupEn = resolveDuctRunOptionGroupName({
    optionGroup: unnamedRun.ductMeta?.optionGroup,
    mainLineName: unnamedRun.ductMeta?.mainLineName,
    lineNumber: unnamedRun.ductMeta?.lineNumber,
    fallbackIndex: 0,
    language: 'en',
  });
  const childOrderGroupEn = resolveDuctRunOptionGroupName({
    optionGroup: enDraft.draftMeta.optionGroup,
    mainLineName: enDraft.draftMeta.mainLineName,
    lineNumber: 2,
    fallbackIndex: 1,
    language: 'en',
  });
  assert.equal(childOrderGroupEn, parentOrderGroupEn);

  const arDraft = extractTerminalContinuationDraft(
    { measurement: unnamedRun, end: 'END' },
    [unnamedRun],
    'ar'
  );
  assert.equal(arDraft.optionGroup, 'خط 1');
});

test('extractTerminalContinuationDraft inherits downstream reducer end size and vertex overrides at END vs START', () => {
  const reducerRun = makeDuctRun(
    'r-red',
    [
      { x: 0.1, y: 0.3 },
      { x: 0.3, y: 0.3 },
      { x: 0.5, y: 0.3 },
    ],
    {
      mainLineName: 'AHU-02',
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 800,
      heightMm: 400,
      elevationMm: 3500,
      cfm: 4000,
      segments: [
        { segmentIndex: 0, widthMm: 800, heightMm: 400, elevationMm: 3500, cfm: 4000 },
        { segmentIndex: 1, widthMm: 600, heightMm: 400, elevationMm: 3400, cfm: 2800 },
      ],
      segmentCurves: [
        {
          segmentIndex: 1,
          kind: 'REDUCER',
          endWidthMm: 450,
          endHeightMm: 300,
        },
      ],
      events: [
        {
          vertexIndex: 2,
          fittingType: 'REDUCER',
          endWidthMm: 450,
          endHeightMm: 300,
          downstreamElevationMm: 3150,
          downstreamCfm: 1950,
        },
      ],
    }
  );

  // Resuming from END inherits reducer end (450x300), downstream vertex elevation (3150), CFM (1950), and AHU-02 group
  const endDraft = extractTerminalContinuationDraft(
    { measurement: reducerRun, end: 'END' },
    [reducerRun],
    'en'
  );
  assert.equal(endDraft.draftMeta.widthMm, '450');
  assert.equal(endDraft.draftMeta.heightMm, '300');
  assert.equal(endDraft.draftMeta.elevationMm, '3150');
  assert.equal(endDraft.draftMeta.cfm, '1950');
  assert.equal(endDraft.draftMeta.mainLineName, 'AHU-02');
  assert.equal(endDraft.draftMeta.optionGroup, 'AHU-02');
  assert.equal(endDraft.sizeSummary, '450×300');

  // Resuming from START inherits segment 0 (800x400), 3500, 4000
  const startDraft = extractTerminalContinuationDraft(
    { measurement: reducerRun, end: 'START' },
    [reducerRun],
    'en'
  );
  assert.equal(startDraft.draftMeta.widthMm, '800');
  assert.equal(startDraft.draftMeta.heightMm, '400');
  assert.equal(startDraft.draftMeta.elevationMm, '3500');
  assert.equal(startDraft.draftMeta.cfm, '4000');
});

test('solveTangentElbowArcFromDirections handles obtuse 135° turns and tight terminal gaps cleanly', () => {
  // 135° elbow turning SW from East (1, 0): endPoint = startPoint + (r*sin(135°), r*(1 - cos(135°)))
  const r = 0.08;
  const rad135 = (135 * Math.PI) / 180;
  const pEnd135 = {
    x: 0.3 + r * Math.sin(rad135),
    y: 0.4 + r * (1 - Math.cos(rad135)),
  };
  const sol135 = solveTangentElbowArcFromDirections({
    startPoint: { x: 0.3, y: 0.4 },
    endPoint: pEnd135,
    aspectRatio: 1,
    incomingDirIso: { x: 1, y: 0 },
    outgoingDirIso: null,
    calibration: CAL_10M,
    ductWidthMm: 400,
  });
  assert.ok(sol135, 'Expected valid 135° single-tangent elbow');
  assert.equal(sol135.sweepDeg, 135);
  assert.ok(Math.abs((sol135.radiusMm ?? 0) - 800) <= 10);

  // Near-touching straight terminals (0.0008 gap) should still bridge
  const closeA = makeDuctRun('cA', [
    { x: 0.2, y: 0.5 },
    { x: 0.4, y: 0.5 },
  ]);
  const closeB = makeDuctRun('cB', [
    { x: 0.4006, y: 0.5006 },
    { x: 0.4006, y: 0.7 },
  ]);
  const tightBridge = findTwoPointDuctElbowBridge({ x: 0.4003, y: 0.5003 }, [closeA, closeB], {
    aspectRatio: 1,
    calibration: CAL_10M,
  });
  assert.ok(tightBridge, 'Expected near-touching 90° terminals to bridge');
  assert.equal(tightBridge.solution.sweepDeg, 90);
});

test('findDuctRunPointSnap detects START, END, intermediate VERTEX, mid-segment points (including ELBOW_ARC), and generic DISTANCE lines', () => {
  const arcDuct = makeDuctRun(
    'r-any',
    [
      { x: 0.1, y: 0.2 }, // P0 START
      { x: 0.4, y: 0.2 }, // P1 VERTEX
      { x: 0.6, y: 0.4 }, // P2 VERTEX (curved seg 1)
      { x: 0.6, y: 0.7 }, // P3 END
    ],
    {
      segmentCurves: [
        { segmentIndex: 1, kind: 'ELBOW_ARC', apex: { x: 0.56, y: 0.24 } },
      ],
    }
  );
  const genericLine: MeasurementItem = {
    id: 'dist-1',
    projectId: 'proj-1',
    pageIndex: 0,
    type: 'DISTANCE',
    points: [
      { x: 0.2, y: 0.85 },
      { x: 0.8, y: 0.85 },
    ],
    label: 'Line 1',
    color: '#00E5FF',
    createdAt: 2,
  };

  // Intermediate vertex P1
  const vSnap = findDuctRunPointSnap({ x: 0.402, y: 0.203 }, [arcDuct, genericLine], {
    pageWidthScreenPx: 1000,
    pageHeightScreenPx: 1000,
  });
  assert.ok(vSnap);
  assert.equal(vSnap.pointKind, 'VERTEX');
  assert.equal(vSnap.vertexIndex, 1);

  // Mid-segment point along straight segment 0
  const segSnap = findDuctRunPointSnap({ x: 0.25, y: 0.205 }, [arcDuct, genericLine], {
    pageWidthScreenPx: 1000,
    pageHeightScreenPx: 1000,
  });
  assert.ok(segSnap);
  assert.equal(segSnap.pointKind, 'SEGMENT_POINT');
  assert.equal(segSnap.segmentIndex, 0);
  assert.ok(Math.abs(segSnap.point.x - 0.25) < 0.01);
  assert.ok(Math.abs(segSnap.point.y - 0.2) < 0.01);

  // Mid-segment point along curved ELBOW_ARC segment 1 near apex
  const arcSnap = findDuctRunPointSnap({ x: 0.562, y: 0.244 }, [arcDuct], {
    pageWidthScreenPx: 1000,
    pageHeightScreenPx: 1000,
  });
  assert.ok(arcSnap);
  assert.equal(arcSnap.pointKind, 'SEGMENT_POINT');
  assert.equal(arcSnap.segmentIndex, 1);

  // Generic DISTANCE line skipped by default, matched when includeGenericDistance: true
  const skipGeneric = findDuctRunPointSnap({ x: 0.5, y: 0.852 }, [genericLine], {
    pageWidthScreenPx: 1000,
    pageHeightScreenPx: 1000,
  });
  assert.equal(skipGeneric, null);

  const hitGeneric = findDuctRunPointSnap({ x: 0.5, y: 0.852 }, [genericLine], {
    pageWidthScreenPx: 1000,
    pageHeightScreenPx: 1000,
    includeGenericDistance: true,
  });
  assert.ok(hitGeneric);
  assert.equal(hitGeneric.measurement.id, 'dist-1');
  assert.equal(hitGeneric.pointKind, 'SEGMENT_POINT');
});

test('extractPointContinuationDraft inherits upstream reducer sizes and segment/vertex specs for mid-run branches', () => {
  const trunk = makeDuctRun(
    'trunk-1',
    [
      { x: 0.1, y: 0.3 }, // V0
      { x: 0.3, y: 0.3 }, // V1 (seg 0 = 800x400)
      { x: 0.5, y: 0.3 }, // V2 (seg 1 = reducer -> 500x300)
      { x: 0.8, y: 0.3 }, // V3 (seg 2 = 500x300, EL 3100, CFM 1800)
    ],
    {
      mainLineName: 'AHU-MAIN',
      optionGroup: 'AHU-MAIN',
      system: 'SUPPLY',
      shape: 'RECTANGULAR',
      widthMm: 800,
      heightMm: 400,
      elevationMm: 3500,
      cfm: 4000,
      segments: [
        { segmentIndex: 0, widthMm: 800, heightMm: 400, elevationMm: 3500, cfm: 4000 },
        { segmentIndex: 2, widthMm: 500, heightMm: 300, elevationMm: 3100, cfm: 1800 },
      ],
      segmentCurves: [
        { segmentIndex: 1, kind: 'REDUCER', endWidthMm: 500, endHeightMm: 300 },
      ],
      events: [
        {
          vertexIndex: 2,
          fittingType: 'REDUCER',
          endWidthMm: 500,
          endHeightMm: 300,
          downstreamElevationMm: 3100,
          downstreamCfm: 1800,
        },
      ],
    }
  );

  // Branch from V2 (right after reducer) inherits 500x300, EL 3100, CFM 1800, parentRunId
  const branchAtV2 = extractPointContinuationDraft(
    { measurement: trunk, end: 'END', pointKind: 'VERTEX', vertexIndex: 2, segmentIndex: 1 },
    [trunk],
    'en'
  );
  assert.equal(branchAtV2.isMidRunBranch, true);
  assert.equal(branchAtV2.draftMeta.widthMm, '500');
  assert.equal(branchAtV2.draftMeta.heightMm, '300');
  assert.equal(branchAtV2.draftMeta.elevationMm, '3100');
  assert.equal(branchAtV2.draftMeta.cfm, '1800');
  assert.equal(branchAtV2.draftMeta.parentRunId, 'trunk-1');
  assert.equal(branchAtV2.draftMeta.optionGroup, 'AHU-MAIN');

  // Branch from mid-segment of segment 2 inherits downstream reduced spec 500x300
  const branchAtSeg2 = extractPointContinuationDraft(
    { measurement: trunk, end: 'END', pointKind: 'SEGMENT_POINT', segmentIndex: 2 },
    [trunk],
    'en'
  );
  assert.equal(branchAtSeg2.isMidRunBranch, true);
  assert.equal(branchAtSeg2.draftMeta.widthMm, '500');
  assert.equal(branchAtSeg2.draftMeta.heightMm, '300');
  assert.equal(branchAtSeg2.draftMeta.parentRunId, 'trunk-1');
});





