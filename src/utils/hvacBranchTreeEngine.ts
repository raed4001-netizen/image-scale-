import {
  DuctBranchTreeNode,
  DuctRunMetadata,
  HvacSystemCategory,
  MeasurementItem,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import {
  computeDuctAirflowMetrics,
  resolveRunSectionsWithElevations,
} from './hvacSectionSizingEngine';

export interface BranchForkDraftPlan {
  branchStartPoint: NormalizedPoint;
  branchMeta: {
    mainLineName: string;
    system: HvacSystemCategory;
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm: string;
    heightMm: string;
    diameterMm: string;
    elevationMm: string;
    cfm: string;
    elbowRadiusMode: 'CENTERLINE' | 'HEEL';
    defaultElbowRadiusMm: string;
    notes: string;
    parentRunId: string;
    branchVertexIndex: number;
    branchLabel: string;
  };
  connectionSizeTag: string;
}

function roundTo25Mm(v: number): number {
  return Math.max(150, Math.round(v / 25) * 25);
}

/**
 * Generates initial branch draft settings when the engineer clicks "Branch From Here"
 * at a tee/tap vertex on a parent trunk run.
 */
export function buildBranchForkDraft(input: {
  parentRunId: string;
  parentBranchLabel?: string;
  existingBranchesCount: number;
  vertexIndex: number;
  vertexPoint: NormalizedPoint;
  parentMeta: {
    system: HvacSystemCategory;
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    elbowRadiusMode?: 'CENTERLINE' | 'HEEL';
  };
}): BranchForkDraftPlan {
  const {
    parentRunId,
    parentBranchLabel,
    existingBranchesCount,
    vertexIndex,
    vertexPoint,
    parentMeta,
  } = input;

  const parentPrefix = parentBranchLabel || 'T1';
  const branchCode = `${parentPrefix}.B${existingBranchesCount + 1}`;
  const isRound = parentMeta.shape === 'ROUND' || parentMeta.shape === 'FLEX';

  const nextDia =
    isRound && parentMeta.diameterMm && parentMeta.diameterMm > 0
      ? roundTo25Mm(parentMeta.diameterMm * 0.65)
      : 250;
  const nextW =
    !isRound && parentMeta.widthMm && parentMeta.widthMm > 0
      ? roundTo25Mm(parentMeta.widthMm * 0.6)
      : 300;
  const nextH =
    !isRound && parentMeta.heightMm && parentMeta.heightMm > 0
      ? roundTo25Mm(parentMeta.heightMm * 0.75)
      : 250;

  const connectionSizeTag = isRound ? `Ø${nextDia}` : `${nextW}×${nextH}`;

  return {
    branchStartPoint: { ...vertexPoint },
    branchMeta: {
      mainLineName: '',
      system: parentMeta.system,
      shape: parentMeta.shape,
      widthMm: isRound ? '' : String(nextW),
      heightMm: isRound ? '' : String(nextH),
      diameterMm: isRound ? String(nextDia) : '',
      elevationMm: parentMeta.elevationMm ? String(parentMeta.elevationMm) : '',
      cfm: '',
      elbowRadiusMode: parentMeta.elbowRadiusMode ?? 'CENTERLINE',
      defaultElbowRadiusMm: '',
      notes: '',
      parentRunId,
      branchVertexIndex: vertexIndex,
      branchLabel: branchCode,
    },
    connectionSizeTag,
  };
}

function getRunSizeText(meta: DuctRunMetadata): string {
  if ((meta.shape === 'ROUND' || meta.shape === 'FLEX') && meta.diameterMm) {
    return `Ø${meta.diameterMm}`;
  }
  if (meta.widthMm && meta.heightMm) return `${meta.widthMm}×${meta.heightMm}`;
  if (meta.widthMm) return `${meta.widthMm}mm`;
  if (meta.diameterMm) return `Ø${meta.diameterMm}`;
  return '—';
}

/**
 * Organizes saved duct measurements into a parent -> child branch tree,
 * rolling up downstream branch CFMs and computing elevation ΔEL risers at tee taps.
 */
export function buildDuctBranchTree(input: {
  measurements: MeasurementItem[];
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
}): DuctBranchTreeNode[] {
  const { measurements, pageWidthPx, pageHeightPx, calibration } = input;
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);

  const ductItems = measurements.filter((m) => Boolean(m.ductMeta));
  if (ductItems.length === 0) return [];

  const nodeMap = new Map<string, DuctBranchTreeNode>();
  const metaMap = new Map<string, DuctRunMetadata>();
  let trunkCounter = 1;

  for (const m of ductItems) {
    const dm = m.ductMeta!;
    metaMap.set(m.id, dm);
    const branchCode =
      dm.branchLabel || (!dm.parentRunId ? `T${trunkCounter++}` : `B${m.id.slice(-3)}`);
    const sec = resolveRunSectionsWithElevations(m.points, dm, calibration, aspect);
    const ownCfm = dm.cfm && dm.cfm > 0 ? Math.round(dm.cfm) : 0;

    nodeMap.set(m.id, {
      runId: m.id,
      label: m.label,
      branchCode,
      system: dm.system,
      sizeText: getRunSizeText(dm),
      elevationMm: dm.elevationMm,
      parentRunId: dm.parentRunId,
      branchVertexIndex: dm.branchVertexIndex,
      riserFromParentMm: 0,
      ownCfm,
      rolledUpCfm: ownCfm,
      netLengthMeters: sec.totalLengthMeters,
      surfaceAreaSqM: sec.totalSurfaceAreaSqM,
      velocityMs: undefined,
      velocityStatus: 'UNRATED',
      children: [],
    });
  }

  const roots: DuctBranchTreeNode[] = [];
  for (const node of nodeMap.values()) {
    if (node.parentRunId && nodeMap.has(node.parentRunId)) {
      const parent = nodeMap.get(node.parentRunId)!;
      if (parent.elevationMm !== undefined && node.elevationMm !== undefined) {
        node.riserFromParentMm = Math.abs(parent.elevationMm - node.elevationMm);
      }
      parent.children.push(node);
    } else {
      roots.push(node);
    }
  }

  // Post-order rollup of CFM + velocity evaluation at the trunk/root size
  const rollupNode = (node: DuctBranchTreeNode): number => {
    let totalCfm = node.ownCfm;
    for (const child of node.children) {
      totalCfm += rollupNode(child);
    }
    node.rolledUpCfm = totalCfm;
    const dm = metaMap.get(node.runId);
    if (dm && totalCfm > 0) {
      const airflow = computeDuctAirflowMetrics(
        dm.shape,
        dm.widthMm,
        dm.heightMm,
        dm.diameterMm,
        totalCfm
      );
      node.velocityMs = airflow.velocityMs;
      node.velocityStatus = airflow.velocityStatus;
    }
    return totalCfm;
  };

  for (const r of roots) rollupNode(r);
  return roots;
}
