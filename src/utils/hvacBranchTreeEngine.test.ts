import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildBranchForkDraft, buildDuctBranchTree } from './hvacBranchTreeEngine';
import { MeasurementItem, PageCalibration } from '../types/scalemeter';

describe('hvacBranchTreeEngine', () => {
  const cal: PageCalibration = {
    id: 'p:0',
    projectId: 'p',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10,
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  it('builds smaller sized branch fork drafts inheriting system & elevation', () => {
    const fork = buildBranchForkDraft({
      parentRunId: 'trunk-1',
      parentBranchLabel: 'T1',
      existingBranchesCount: 0,
      vertexIndex: 2,
      vertexPoint: { x: 0.4, y: 0.3 },
      parentMeta: {
        system: 'SUPPLY',
        shape: 'RECTANGULAR',
        widthMm: 800,
        heightMm: 400,
        elevationMm: 3400,
        elbowRadiusMode: 'HEEL',
      },
    });
    assert.equal(fork.branchMeta.parentRunId, 'trunk-1');
    assert.equal(fork.branchMeta.branchVertexIndex, 2);
    assert.equal(fork.branchMeta.branchLabel, 'T1.B1');
    assert.equal(fork.branchMeta.widthMm, '475'); // 800 * 0.6 = 480 -> rounded to 475
    assert.equal(fork.branchMeta.heightMm, '300'); // 400 * 0.75 = 300
    assert.equal(fork.branchMeta.elevationMm, '3400');
    assert.equal(fork.branchMeta.elbowRadiusMode, 'HEEL');
  });

  it('rolls up child branch CFMs into parent trunk and computes elevation ΔEL riser between parent & branch', () => {
    const measurements: MeasurementItem[] = [
      {
        id: 'trunk-1',
        projectId: 'p',
        pageIndex: 0,
        type: 'DISTANCE',
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.6, y: 0.2 }, // 5.0m
        ],
        label: 'Supply Main 800x400',
        color: '#F59E0B',
        createdAt: 1,
        ductMeta: {
          system: 'SUPPLY',
          shape: 'RECTANGULAR',
          widthMm: 800,
          heightMm: 400,
          elevationMm: 3500,
          branchLabel: 'T1',
          events: [{ vertexIndex: 1, fittingType: 'TEE_CONNECTION', connectionSize: '400x300' }],
        },
      },
      {
        id: 'branch-1',
        projectId: 'p',
        pageIndex: 0,
        type: 'DISTANCE',
        points: [
          { x: 0.4, y: 0.2 },
          { x: 0.4, y: 0.4 }, // 2.0m
        ],
        label: 'Branch 1',
        color: '#F59E0B',
        createdAt: 2,
        ductMeta: {
          system: 'SUPPLY',
          shape: 'RECTANGULAR',
          widthMm: 400,
          heightMm: 300,
          elevationMm: 3000,
          cfm: 1200,
          parentRunId: 'trunk-1',
          branchVertexIndex: 1,
          branchLabel: 'T1.B1',
          events: [],
        },
      },
      {
        id: 'branch-2',
        projectId: 'p',
        pageIndex: 0,
        type: 'DISTANCE',
        points: [
          { x: 0.5, y: 0.2 },
          { x: 0.5, y: 0.4 },
        ],
        label: 'Branch 2',
        color: '#F59E0B',
        createdAt: 3,
        ductMeta: {
          system: 'SUPPLY',
          shape: 'RECTANGULAR',
          widthMm: 400,
          heightMm: 300,
          elevationMm: 3500,
          cfm: 900,
          parentRunId: 'trunk-1',
          branchVertexIndex: 1,
          branchLabel: 'T1.B2',
          events: [],
        },
      },
    ];

    const tree = buildDuctBranchTree({
      measurements,
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration: cal,
    });

    assert.equal(tree.length, 1);
    const root = tree[0];
    assert.equal(root.children.length, 2);
    assert.equal(root.rolledUpCfm, 2100); // 1200 + 900 summed up to trunk!
    assert.equal(root.velocityStatus, 'OK');
    assert.equal(root.children[0].riserFromParentMm, 500); // |3500 - 3000|
    assert.equal(root.children[1].riserFromParentMm, 0);
  });
});
