import {
  CadCurvePrimitive,
  CadLayerInfo,
  DuctSegmentCurve,
  MeasurementItem,
  MeasurementType,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  SnapResult,
  SpatialIndexLike,
  ToolMode,
} from '../../types/scalemeter';
import {
  findHitTarget,
  HitTarget,
} from '../../utils/geometry';
import {
  applyCommonAngleSnap,
  applyOrthoLock,
  findMagneticSnap,
} from '../../utils/snapEngine';

export type FocusedVertexState = {
  scope: 'DRAFT' | 'MEASUREMENT';
  itemId?: string;
  vertexIndex: number;
} | null;

export type MeasureDragTarget =
  | HitTarget
  | { kind: 'DRAFT_VERTEX'; pointIndex: number }
  | { kind: 'DRAFT_ARC_APEX'; segmentIndex: number }
  | { kind: 'MEASUREMENT_ARC_APEX'; itemId: string; segmentIndex: number }
  | {
      kind: 'PENDING_MIDPOINT_SPLIT';
      scope: 'DRAFT' | 'MEASUREMENT';
      itemId?: string;
      segmentIndex: number;
      point: NormalizedPoint;
      isDuct: boolean;
    };

export const TOOL_COLORS: Record<ToolMode, string> = {
  PAN: '#00E5FF',
  SCALE: '#FFB300',
  DISTANCE: '#00E5FF',
  CLEARANCE: '#22D3EE',
  ANGLE: '#FB7185',
  AREA: '#34D399',
  NOTE: '#A78BFA',
  DUCT: '#F59E0B',
};

export const LINE_COLOR_PALETTE = [
  '#00E5FF',
  '#34D399',
  '#FFB300',
  '#FB7185',
  '#A78BFA',
  '#F8FAFC',
];

export const STROKE_WIDTH_OPTIONS = [1.5, 2.2, 3.5] as const;

export function createMeasurementId(prefix = 'm'): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export function buildDistanceMeasurement(params: {
  projectId: string;
  pageIndex: number;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  label?: string;
  color: string;
  strokeWidth: number;
}): MeasurementItem {
  return {
    id: createMeasurementId(),
    projectId: params.projectId,
    pageIndex: params.pageIndex,
    type: 'DISTANCE',
    points: [{ ...params.p1 }, { ...params.p2 }],
    label: params.label ?? '',
    color: params.color,
    strokeWidth: params.strokeWidth,
    createdAt: Date.now(),
  };
}

export function buildPolylineMeasurement(params: {
  projectId: string;
  pageIndex: number;
  points: NormalizedPoint[];
  label?: string;
  color: string;
  strokeWidth: number;
}): MeasurementItem {
  return {
    id: createMeasurementId(),
    projectId: params.projectId,
    pageIndex: params.pageIndex,
    type: 'DISTANCE',
    points: params.points.map((p) => ({ ...p })),
    label: params.label ?? '',
    color: params.color,
    strokeWidth: params.strokeWidth,
    createdAt: Date.now(),
  };
}

export function buildAngleMeasurement(params: {
  projectId: string;
  pageIndex: number;
  p1: NormalizedPoint;
  vertex: NormalizedPoint;
  p2: NormalizedPoint;
  strokeWidth: number;
}): MeasurementItem {
  return {
    id: createMeasurementId(),
    projectId: params.projectId,
    pageIndex: params.pageIndex,
    type: 'ANGLE',
    points: [{ ...params.p1 }, { ...params.vertex }, { ...params.p2 }],
    label: '',
    color: TOOL_COLORS.ANGLE,
    strokeWidth: params.strokeWidth,
    createdAt: Date.now(),
  };
}

export function buildAreaMeasurement(params: {
  projectId: string;
  pageIndex: number;
  points: NormalizedPoint[];
  label?: string;
  strokeWidth: number;
}): MeasurementItem {
  return {
    id: createMeasurementId(),
    projectId: params.projectId,
    pageIndex: params.pageIndex,
    type: 'AREA',
    points: params.points.map((p) => ({ ...p })),
    label: params.label ?? '',
    color: TOOL_COLORS.AREA,
    strokeWidth: params.strokeWidth,
    createdAt: Date.now(),
  };
}

export function buildNoteMeasurement(params: {
  projectId: string;
  pageIndex: number;
  point: NormalizedPoint;
  strokeWidth: number;
}): MeasurementItem {
  return {
    id: createMeasurementId(),
    projectId: params.projectId,
    pageIndex: params.pageIndex,
    type: 'NOTE',
    points: [{ ...params.point }],
    label: '',
    color: TOOL_COLORS.NOTE,
    strokeWidth: params.strokeWidth,
    createdAt: Date.now(),
  };
}

/**
 * Resolves vertex/arc handle hit priority consistently:
 * - In SCALE tool or when the scale line is explicitly selected, calibration endpoints win.
 * - Otherwise, active measurement apexes and vertex handles take priority over overlapping
 *   calibration endpoints so nearby measurements remain easy to edit without hijacking the scale line.
 */
export function resolveMeasureHitTargetPrioritized(params: {
  rawNorm: NormalizedPoint;
  pageScreenW: number;
  pageScreenH: number;
  calibration: PageCalibration | undefined;
  measurements: MeasurementItem[];
  activeEditableMeasurement?: MeasurementItem | null;
  activeTool: ToolMode;
  isScaleSelected: boolean;
  hitTolPx: number;
  calTolPx: number;
}): MeasureDragTarget | null {
  const {
    rawNorm,
    pageScreenW,
    pageScreenH,
    calibration,
    measurements,
    activeEditableMeasurement,
    activeTool,
    isScaleSelected,
    hitTolPx,
    calTolPx,
  } = params;

  const sx = rawNorm.x * pageScreenW;
  const sy = rawNorm.y * pageScreenH;
  const preferCalibrationHandles = activeTool === 'SCALE' || isScaleSelected;

  const findCalHandle = (): MeasureDragTarget | null => {
    if (!calibration) return null;
    const d1 = Math.hypot(
      sx - calibration.p1.x * pageScreenW,
      sy - calibration.p1.y * pageScreenH
    );
    const d2 = Math.hypot(
      sx - calibration.p2.x * pageScreenW,
      sy - calibration.p2.y * pageScreenH
    );
    if (Math.min(d1, d2) <= calTolPx) {
      return {
        kind: 'CALIBRATION_HANDLE',
        itemId: calibration.id,
        pointIndex: d1 <= d2 ? 0 : 1,
      };
    }
    return null;
  };

  if (preferCalibrationHandles) {
    const calHit = findCalHandle();
    if (calHit) return calHit;
  }

  if (activeEditableMeasurement?.ductMeta?.segmentCurves) {
    for (const sc of activeEditableMeasurement.ductMeta.segmentCurves) {
      if (sc.kind !== 'ELBOW_ARC' || !sc.apex) continue;
      const dApex = Math.hypot(
        sc.apex.x * pageScreenW - sx,
        sc.apex.y * pageScreenH - sy
      );
      if (dApex <= hitTolPx) {
        return {
          kind: 'MEASUREMENT_ARC_APEX',
          itemId: activeEditableMeasurement.id,
          segmentIndex: sc.segmentIndex,
        };
      }
    }
  }

  const measOnlyHit = findHitTarget(
    rawNorm,
    pageScreenW,
    pageScreenH,
    undefined,
    measurements,
    hitTolPx
  );
  if (measOnlyHit && measOnlyHit.kind === 'MEASUREMENT_HANDLE') {
    return measOnlyHit;
  }

  const calFallback = findCalHandle();
  if (calFallback) return calFallback;

  return null;
}

/**
 * Inserts a new vertex along any open polyline or closed polygon edge (`segmentIndex -> (segmentIndex + 1) % N`).
 */
export function resolveNextMidpointIndexForEditBar(
  itemType: MeasurementType,
  vertexIndex: number,
  pointsLength: number
): { segmentIndex: number; nextVertexIndex: number; insertAtIndex: number } | null {
  if (pointsLength < 2) return null;
  const clampedIdx = Math.max(0, Math.min(pointsLength - 1, vertexIndex));
  if (itemType === 'AREA') {
    const segIdx = clampedIdx;
    const nextIdx = (segIdx + 1) % pointsLength;
    return {
      segmentIndex: segIdx,
      nextVertexIndex: nextIdx,
      insertAtIndex: segIdx + 1,
    };
  }
  const segIdx = Math.min(clampedIdx, pointsLength - 2);
  return {
    segmentIndex: segIdx,
    nextVertexIndex: segIdx + 1,
    insertAtIndex: segIdx + 1,
  };
}

export function insertPointAtSegmentSplit(
  points: NormalizedPoint[],
  segmentIndex: number,
  point: NormalizedPoint
): { points: NormalizedPoint[]; insertedIndex: number } {
  const insertedIndex = Math.max(0, Math.min(points.length, segmentIndex + 1));
  const next = [...points];
  next.splice(insertedIndex, 0, { ...point });
  return { points: next, insertedIndex };
}

export function undoLastPlainDraftPoint(
  draftPoints: NormalizedPoint[]
): { nextDraftPoints: NormalizedPoint[]; nextFocusedVertex: FocusedVertexState } {
  if (draftPoints.length === 0) {
    return { nextDraftPoints: [], nextFocusedVertex: null };
  }
  const next = draftPoints.slice(0, -1);
  return {
    nextDraftPoints: next,
    nextFocusedVertex:
      next.length > 0 ? { scope: 'DRAFT', vertexIndex: next.length - 1 } : null,
  };
}

export function resolveNonDuctSmartPoint(params: {
  rawNorm: NormalizedPoint;
  anchor: NormalizedPoint | null;
  allowSnap: boolean;
  allowOrtho: boolean;
  activeTool: ToolMode;
  pageWidthScreenPx: number;
  pageHeightScreenPx: number;
  screenTolerancePx: number;
  measurements: MeasurementItem[];
  calibration: PageCalibration | undefined;
  vectorSegments: PdfVectorSegment[];
  intersections: NormalizedPoint[];
  sourceCanvas: HTMLCanvasElement | null;
  spatialIndex?: SpatialIndexLike;
  hiddenLayerIndices?: ReadonlySet<number>;
  curvePrimitives?: CadCurvePrimitive[];
  geometrySnapEnabled: boolean;
  centerlinePool?: PdfVectorSegment[];
  stopAtCrossLines: boolean;
  ductLayerOptions?: {
    ductLayersOnly?: boolean;
    layers?: readonly CadLayerInfo[];
    layerRoles?: ProjectLayerRolesMap;
  };
  orthoAnglesDeg?: readonly number[];
  commonAngleSnapEnabled: boolean;
  angleSnapThreshold90Deg: number;
  angleSnapThreshold45Deg: number;
}): { point: NormalizedPoint; snap: SnapResult | null } {
  const {
    rawNorm,
    anchor,
    allowSnap,
    allowOrtho,
    activeTool,
    pageWidthScreenPx,
    pageHeightScreenPx,
    screenTolerancePx,
    measurements,
    calibration,
    vectorSegments,
    intersections,
    sourceCanvas,
    spatialIndex,
    hiddenLayerIndices,
    curvePrimitives,
    geometrySnapEnabled,
    centerlinePool,
    stopAtCrossLines,
    ductLayerOptions,
    orthoAnglesDeg,
    commonAngleSnapEnabled,
    angleSnapThreshold90Deg,
    angleSnapThreshold45Deg,
  } = params;

  const aspect = pageWidthScreenPx / Math.max(1, pageHeightScreenPx);
  let working = rawNorm;
  let snap: SnapResult | null = null;

  if (allowSnap || geometrySnapEnabled) {
    snap = findMagneticSnap(
      working,
      sourceCanvas,
      measurements,
      calibration,
      vectorSegments,
      intersections,
      anchor,
      pageWidthScreenPx,
      pageHeightScreenPx,
      screenTolerancePx,
      spatialIndex,
      hiddenLayerIndices,
      curvePrimitives,
      geometrySnapEnabled,
      geometrySnapEnabled ? centerlinePool : undefined,
      stopAtCrossLines,
      undefined,
      ductLayerOptions
    );
    if (snap) {
      working = snap.point;
    }
  }

  if (allowOrtho && anchor) {
    if (
      !snap ||
      (snap.kind !== 'VERTEX' &&
        snap.kind !== 'INTERSECTION' &&
        snap.kind !== 'CORNER' &&
        snap.kind !== 'CENTER' &&
        snap.kind !== 'QUADRANT' &&
        snap.kind !== 'TANGENT' &&
        snap.kind !== 'CENTERLINE')
    ) {
      working = applyOrthoLock(anchor, working, aspect, orthoAnglesDeg);
    }
  } else if (
    commonAngleSnapEnabled &&
    anchor &&
    activeTool !== 'CLEARANCE' &&
    activeTool !== 'PAN' &&
    (!snap || snap.kind === 'EDGE')
  ) {
    const commonRes = applyCommonAngleSnap(anchor, rawNorm, aspect, {
      threshold90Deg: angleSnapThreshold90Deg,
      threshold45Deg: angleSnapThreshold45Deg,
      edgeSegment: snap?.snappedSegment,
      maxEdgeAlignIso: Math.max(0.022, 20 / Math.max(1, pageHeightScreenPx)),
    });
    if (commonRes.snapped && commonRes.snappedAngleDeg !== null) {
      working = commonRes.point;
      snap = {
        point: commonRes.point,
        kind: 'COMMON_ANGLE',
        commonAngleDeg: commonRes.snappedAngleDeg,
        commonAngleIncrement: commonRes.incrementKind ?? undefined,
        commonAngleAnchor: anchor,
        ...(snap?.snappedSegment ? { snappedSegment: snap.snappedSegment } : {}),
      };
    }
  }

  return { point: working, snap };
}

export function shouldCloseAreaDraftOnClick(
  activeTool: ToolMode,
  draftPoints: NormalizedPoint[],
  targetPt: NormalizedPoint,
  pageScreenW: number,
  pageScreenH: number,
  closeTolerancePx = 16
): boolean {
  if (activeTool !== 'AREA' || draftPoints.length < 3) return false;
  const first = draftPoints[0];
  return (
    Math.hypot(
      (targetPt.x - first.x) * pageScreenW,
      (targetPt.y - first.y) * pageScreenH
    ) <= closeTolerancePx
  );
}

export function buildAreaDraftMidpointSplit(
  points: NormalizedPoint[],
  segmentIndex: number,
  point: NormalizedPoint,
  segmentCurves: DuctSegmentCurve[]
): { points: NormalizedPoint[]; insertedIndex: number; segmentCurves: DuctSegmentCurve[] } {
  const { points: nextPts, insertedIndex } = insertPointAtSegmentSplit(
    points,
    segmentIndex,
    point
  );
  const shiftedCurves = segmentCurves.map((c) =>
    c.segmentIndex >= insertedIndex ? { ...c, segmentIndex: c.segmentIndex + 1 } : c
  );
  return { points: nextPts, insertedIndex, segmentCurves: shiftedCurves };
}
