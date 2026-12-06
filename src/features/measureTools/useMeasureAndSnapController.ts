import { useCallback } from 'react';
import {
  AppLanguage,
  CadLayerInfo,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  MeasurementItem,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  Project,
  RenderedPage,
  SnapResult,
  ToolMode,
} from '../../types/scalemeter';
import { TranslationDict } from '../../i18n/translations';
import { computeVertexNudgeNorm } from '../../utils/ductLineInfoEngine';
import { collectLayerPolylinesForOrder } from '../../utils/cadGeometry';
import {
  applyOrthoLock,
  applyCommonAngleSnap,
  findMagneticSnap,
  HVAC_POLAR_ANGLES_DEG,
} from '../../utils/snapEngine';
import {
  findNearestUserVertex,
  resolveDuctSnapPolicy,
} from '../../utils/ductSnapAndReducer';
import {
  deleteVertexFromDuctRun,
  insertVertexInDuctRun,
} from '../../utils/smartDuctPathEngine';
import {
  buildAngleMeasurement,
  buildAreaMeasurement,
  buildDistanceMeasurement,
  buildNoteMeasurement,
  buildPolylineMeasurement,
  FocusedVertexState,
  insertPointAtSegmentSplit,
  resolveNextMidpointIndexForEditBar,
  resolveNonDuctSmartPoint,
  TOOL_COLORS,
} from './measureHelpers';

export interface UseMeasureAndSnapControllerOptions {
  project: Project;
  renderedPage: RenderedPage | null;
  currentPageIndex: number;
  currentCalibration: PageCalibration | undefined;
  currentPageMeasurements: MeasurementItem[];
  activeTool: ToolMode;
  language: AppLanguage;
  t: TranslationDict;
  zoom: number;
  isCoarsePointer: boolean;
  shiftHeld: boolean;
  orthoEnabled: boolean;
  commonAngleSnapEnabled: boolean;
  angleSnapThreshold90Deg: number;
  angleSnapThreshold45Deg: number;
  geometrySnapEnabled: boolean;
  chainMode: boolean;
  preferredStrokeColor: string;
  preferredStrokeWidth: number;
  hiddenLayerIndices: Set<number>;
  dwgLayers: CadLayerInfo[];
  ductSnapMode: 'STRAIGHT' | 'FREE' | 'CAD';
  ductPlacementMode: 'STRAIGHT' | 'ELBOW_ARC' | 'REDUCER' | 'OFFSET';
  ductStopAtCrossLines: boolean;
  draftPoints: NormalizedPoint[];
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  draftSegmentCurves: DuctSegmentCurve[];
  setDraftSegmentCurves: React.Dispatch<React.SetStateAction<DuctSegmentCurve[]>>;
  ductDraftSegments: DuctSegmentSpec[];
  setDuctDraftSegments: React.Dispatch<React.SetStateAction<DuctSegmentSpec[]>>;
  ductVertexOverrides: Record<number, Partial<DuctVertexEvent>>;
  setDuctVertexOverrides: React.Dispatch<
    React.SetStateAction<Record<number, Partial<DuctVertexEvent>>>
  >;
  selectedId: string | null;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  focusedVertex: FocusedVertexState;
  setFocusedVertex: React.Dispatch<React.SetStateAction<FocusedVertexState>>;
  editingDuctMeasurementId: string | null;
  measurements: MeasurementItem[];
  setMeasurements: React.Dispatch<React.SetStateAction<MeasurementItem[]>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolMode>>;
  setQuickEditSegPopover: React.Dispatch<React.SetStateAction<any>>;
  setIsLayersOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsQuantitiesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  pushUndoSnapshot: () => void;
  getFastRecognitionPool: (seedNorm: NormalizedPoint) => PdfVectorSegment[];
  showToast: (msg: string) => void;
}

export function useMeasureAndSnapController({
  project,
  renderedPage,
  currentPageIndex,
  currentCalibration,
  currentPageMeasurements,
  activeTool,
  t,
  zoom,
  isCoarsePointer,
  shiftHeld,
  orthoEnabled,
  commonAngleSnapEnabled,
  angleSnapThreshold90Deg,
  angleSnapThreshold45Deg,
  geometrySnapEnabled,
  chainMode,
  preferredStrokeColor,
  preferredStrokeWidth,
  hiddenLayerIndices,
  dwgLayers,
  ductSnapMode,
  ductPlacementMode,
  ductStopAtCrossLines,
  draftPoints,
  setDraftPoints,
  draftSegmentCurves,
  setDraftSegmentCurves,
  ductDraftSegments,
  setDuctDraftSegments,
  ductVertexOverrides,
  setDuctVertexOverrides,
  selectedId,
  setSelectedId,
  setFocusedVertex,
  editingDuctMeasurementId,
  measurements,
  setMeasurements,
  setActiveTool,
  setQuickEditSegPopover,
  setIsLayersOpen,
  setIsQuantitiesOpen,
  pushUndoSnapshot,
  getFastRecognitionPool,
  showToast,
}: UseMeasureAndSnapControllerOptions) {
  const resolveSmartPoint = useCallback(
    (
      rawNorm: NormalizedPoint,
      anchor: NormalizedPoint | null,
      allowSnap: boolean,
      allowOrtho: boolean
    ): { point: NormalizedPoint; snap: SnapResult | null } => {
      if (!renderedPage) return { point: rawNorm, snap: null };
      const pageW = renderedPage.width * zoom;
      const pageH = renderedPage.height * zoom;
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);

      if (activeTool === 'DUCT') {
        let working = rawNorm;
        let snap: SnapResult | null = null;
        const policy = resolveDuctSnapPolicy({
          ductSnapMode,
          ductPlacementMode,
          shiftHeld,
          globalOrthoEnabled: orthoEnabled,
          pageScreenH: pageH,
          isCoarsePointer,
        });

        if (ductSnapMode === 'FREE') {
          if (policy.useOrtho && anchor) {
            working = applyOrthoLock(anchor, working, aspect, HVAC_POLAR_ANGLES_DEG);
          }
          return { point: working, snap: null };
        }

        if (ductSnapMode === 'STRAIGHT') {
          const userVertex = findNearestUserVertex(
            working,
            currentPageMeasurements,
            pageW,
            pageH,
            policy.userVertexTolerancePx
          );
          if (
            userVertex &&
            (!anchor ||
              Math.hypot((userVertex.x - anchor.x) * pageW, (userVertex.y - anchor.y) * pageH) > 8)
          ) {
            return { point: userVertex, snap: { point: userVertex, kind: 'VERTEX' } };
          }
          if (anchor && policy.useOrtho) {
            working = applyOrthoLock(anchor, working, aspect, HVAC_POLAR_ANGLES_DEG);
          }
          return { point: working, snap: null };
        }

        const centerlinePool = getFastRecognitionPool(rawNorm);
        snap = findMagneticSnap(
          working,
          renderedPage.canvas,
          currentPageMeasurements,
          currentCalibration,
          renderedPage.vectorSegments,
          renderedPage.intersections,
          anchor,
          pageW,
          pageH,
          policy.cadSnapTolerancePx,
          renderedPage.spatialIndex,
          hiddenLayerIndices,
          renderedPage.curvePrimitives,
          true,
          centerlinePool,
          ductStopAtCrossLines,
          policy.centerlineMaxSearchIso
        );
        if (snap) {
          working = snap.point;
        }
        if ((allowOrtho || policy.useOrtho) && anchor) {
          const hasCadGeomSnap =
            snap &&
            (snap.kind === 'VERTEX' ||
              snap.kind === 'INTERSECTION' ||
              snap.kind === 'CORNER' ||
              snap.kind === 'CENTER' ||
              snap.kind === 'QUADRANT' ||
              snap.kind === 'TANGENT' ||
              snap.kind === 'CENTERLINE' ||
              (!shiftHeld &&
                (snap.kind === 'EDGE' ||
                  snap.kind === 'MIDPOINT' ||
                  snap.kind === 'PERPENDICULAR')));
          if (!hasCadGeomSnap) {
            working = applyOrthoLock(anchor, working, aspect, HVAC_POLAR_ANGLES_DEG);
          }
        } else if (commonAngleSnapEnabled && anchor && (!snap || snap.kind === 'EDGE')) {
          const commonRes = applyCommonAngleSnap(anchor, rawNorm, aspect, {
            threshold90Deg: angleSnapThreshold90Deg,
            threshold45Deg: angleSnapThreshold45Deg,
            edgeSegment: snap?.snappedSegment,
            maxEdgeAlignIso: Math.max(0.022, 20 / Math.max(1, pageH)),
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

      const centerlinePool = geometrySnapEnabled ? getFastRecognitionPool(rawNorm) : undefined;
      return resolveNonDuctSmartPoint({
        rawNorm,
        anchor,
        allowSnap,
        allowOrtho,
        activeTool,
        pageWidthScreenPx: pageW,
        pageHeightScreenPx: pageH,
        screenTolerancePx: isCoarsePointer ? 18 : 13,
        measurements: currentPageMeasurements,
        calibration: currentCalibration,
        vectorSegments: renderedPage.vectorSegments,
        intersections: renderedPage.intersections,
        sourceCanvas: renderedPage.canvas,
        spatialIndex: renderedPage.spatialIndex,
        hiddenLayerIndices,
        curvePrimitives: renderedPage.curvePrimitives,
        geometrySnapEnabled,
        centerlinePool,
        stopAtCrossLines: ductStopAtCrossLines,
        commonAngleSnapEnabled,
        angleSnapThreshold90Deg,
        angleSnapThreshold45Deg,
      });
    },
    [
      renderedPage,
      activeTool,
      ductSnapMode,
      ductPlacementMode,
      shiftHeld,
      orthoEnabled,
      commonAngleSnapEnabled,
      angleSnapThreshold90Deg,
      angleSnapThreshold45Deg,
      currentPageMeasurements,
      currentCalibration,
      zoom,
      isCoarsePointer,
      hiddenLayerIndices,
      geometrySnapEnabled,
      ductStopAtCrossLines,
      getFastRecognitionPool,
    ]
  );

  const commitDistance = useCallback(
    (p1: NormalizedPoint, p2: NormalizedPoint, label = '') => {
      pushUndoSnapshot();
      const newItem = buildDistanceMeasurement({
        projectId: project.id,
        pageIndex: currentPageIndex,
        p1,
        p2,
        label,
        color: preferredStrokeColor,
        strokeWidth: preferredStrokeWidth,
      });
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      if (chainMode && activeTool === 'DISTANCE') {
        setDraftPoints([p2]);
        setFocusedVertex({ scope: 'DRAFT', vertexIndex: 0 });
      } else {
        setDraftPoints([]);
        setFocusedVertex(null);
      }
    },
    [
      pushUndoSnapshot,
      project.id,
      currentPageIndex,
      preferredStrokeColor,
      preferredStrokeWidth,
      chainMode,
      activeTool,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      setFocusedVertex,
    ]
  );

  const commitPolylineDistance = useCallback(
    (
      pts: NormalizedPoint[],
      label = '',
      colorOverride?: string,
      ductMeta?: MeasurementItem['ductMeta']
    ): string | null => {
      if (pts.length < 2) return null;
      pushUndoSnapshot();
      const base = buildPolylineMeasurement({
        projectId: project.id,
        pageIndex: currentPageIndex,
        points: pts,
        label,
        color: colorOverride ?? preferredStrokeColor,
        strokeWidth: preferredStrokeWidth,
      });
      const newItem: MeasurementItem = ductMeta ? { ...base, ductMeta } : base;
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setDraftPoints([]);
      setFocusedVertex(null);
      return newItem.id;
    },
    [
      pushUndoSnapshot,
      project.id,
      currentPageIndex,
      preferredStrokeColor,
      preferredStrokeWidth,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      setFocusedVertex,
    ]
  );

  const commitAngle = useCallback(
    (p1: NormalizedPoint, vertex: NormalizedPoint, p2: NormalizedPoint) => {
      pushUndoSnapshot();
      const newItem = buildAngleMeasurement({
        projectId: project.id,
        pageIndex: currentPageIndex,
        p1,
        vertex,
        p2,
        strokeWidth: preferredStrokeWidth,
      });
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setDraftPoints([]);
      setFocusedVertex(null);
    },
    [
      pushUndoSnapshot,
      project.id,
      currentPageIndex,
      preferredStrokeWidth,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      setFocusedVertex,
    ]
  );

  const commitArea = useCallback(
    (pts: NormalizedPoint[], label = '') => {
      if (pts.length < 3) return;
      pushUndoSnapshot();
      const newItem = buildAreaMeasurement({
        projectId: project.id,
        pageIndex: currentPageIndex,
        points: pts,
        label,
        strokeWidth: preferredStrokeWidth,
      });
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setDraftPoints([]);
      setFocusedVertex(null);
    },
    [
      pushUndoSnapshot,
      project.id,
      currentPageIndex,
      preferredStrokeWidth,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      setFocusedVertex,
    ]
  );

  const commitNote = useCallback(
    (pt: NormalizedPoint) => {
      pushUndoSnapshot();
      const newItem = buildNoteMeasurement({
        projectId: project.id,
        pageIndex: currentPageIndex,
        point: pt,
        strokeWidth: preferredStrokeWidth,
      });
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      setFocusedVertex(null);
      setActiveTool('PAN');
    },
    [
      pushUndoSnapshot,
      project.id,
      currentPageIndex,
      preferredStrokeWidth,
      setMeasurements,
      setSelectedId,
      setFocusedVertex,
      setActiveTool,
    ]
  );

  const handleTakeoffLayer = useCallback(
    (layerIndex: number) => {
      if (!renderedPage) return;
      const layerObj = dwgLayers.find((l) => l.index === layerIndex);
      const layerName = layerObj?.name ?? `Layer ${layerIndex}`;
      const batch = collectLayerPolylinesForOrder(
        renderedPage.vectorShapes,
        renderedPage.vectorSegments,
        layerIndex,
        {
          layerName,
          includeStandaloneSegments: true,
          maxItems: 2500,
        }
      );
      if (batch.items.length === 0) {
        showToast(t.layerTakeoffEmptyNotice);
        return;
      }
      pushUndoSnapshot();
      const baseTs = Date.now();
      const newItems: MeasurementItem[] = batch.items.map((item, idx) => ({
        id: `m-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        projectId: project.id,
        pageIndex: currentPageIndex,
        type: item.type,
        points: item.points,
        label: item.label,
        color: item.type === 'AREA' ? TOOL_COLORS.AREA : preferredStrokeColor,
        strokeWidth: preferredStrokeWidth,
        createdAt: baseTs + idx,
      }));
      setMeasurements((prev) => [...prev, ...newItems]);
      setSelectedId(null);
      setDraftPoints([]);
      setIsLayersOpen(false);
      setIsQuantitiesOpen(true);
      showToast(t.layerTakeoffNotice(newItems.length, layerName));
    },
    [
      renderedPage,
      dwgLayers,
      pushUndoSnapshot,
      project.id,
      currentPageIndex,
      preferredStrokeColor,
      preferredStrokeWidth,
      setMeasurements,
      setSelectedId,
      setDraftPoints,
      setIsLayersOpen,
      setIsQuantitiesOpen,
      showToast,
      t,
    ]
  );

  const handleDeleteById = useCallback(
    (id: string) => {
      pushUndoSnapshot();
      setMeasurements((prev) => prev.filter((m) => m.id !== id));
      if (selectedId === id) setSelectedId(null);
    },
    [pushUndoSnapshot, selectedId, setMeasurements, setSelectedId]
  );

  const handleUpdateLabel = useCallback(
    (id: string, label: string) => {
      setMeasurements((prev) => prev.map((m) => (m.id === id ? { ...m, label } : m)));
    },
    [setMeasurements]
  );

  const handleUpdateStyle = useCallback(
    (id: string, patch: { color?: string; strokeWidth?: number }) => {
      pushUndoSnapshot();
      setMeasurements((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
    },
    [pushUndoSnapshot, setMeasurements]
  );

  const handleClearScopeMeasurements = useCallback(
    (scope: 'PAGE' | 'ALL') => {
      pushUndoSnapshot();
      if (scope === 'ALL' || project.pageCount <= 1) {
        setMeasurements([]);
      } else {
        setMeasurements((prev) => prev.filter((m) => m.pageIndex !== currentPageIndex));
      }
      setSelectedId(null);
      showToast(t.clearedMeasurementsNotice);
    },
    [
      pushUndoSnapshot,
      project.pageCount,
      currentPageIndex,
      setMeasurements,
      setSelectedId,
      showToast,
      t.clearedMeasurementsNotice,
    ]
  );

  const handleNudgeVertex = useCallback(
    (
      scope: 'DRAFT' | 'MEASUREMENT',
      vertexIndex: number,
      dxScreenPx: number,
      dyScreenPx: number,
      itemId?: string
    ) => {
      if (!renderedPage) return;
      if (scope === 'DRAFT') {
        if (vertexIndex < 0 || vertexIndex >= draftPoints.length) return;
        setDraftPoints((prev) =>
          prev.map((pt, idx) =>
            idx === vertexIndex
              ? computeVertexNudgeNorm(
                  pt,
                  dxScreenPx,
                  dyScreenPx,
                  renderedPage.width,
                  renderedPage.height,
                  zoom
                )
              : pt
          )
        );
        setFocusedVertex({ scope: 'DRAFT', vertexIndex });
        return;
      }
      if (scope === 'MEASUREMENT' && itemId) {
        const target = measurements.find((m) => m.id === itemId);
        if (!target || vertexIndex < 0 || vertexIndex >= target.points.length) return;
        pushUndoSnapshot();
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id !== itemId
              ? m
              : {
                  ...m,
                  points: m.points.map((pt, idx) =>
                    idx === vertexIndex
                      ? computeVertexNudgeNorm(
                          pt,
                          dxScreenPx,
                          dyScreenPx,
                          renderedPage.width,
                          renderedPage.height,
                          zoom
                        )
                      : pt
                  ),
                }
          )
        );
        setFocusedVertex({ scope: 'MEASUREMENT', itemId, vertexIndex });
      }
    },
    [
      renderedPage,
      draftPoints.length,
      zoom,
      measurements,
      pushUndoSnapshot,
      setDraftPoints,
      setFocusedVertex,
      setMeasurements,
    ]
  );

  const handleDeleteVertex = useCallback(
    (scope: 'DRAFT' | 'MEASUREMENT', vertexIndex: number, itemId?: string) => {
      if (scope === 'DRAFT') {
        const minPts = activeTool === 'AREA' || activeTool === 'ANGLE' ? 3 : 2;
        if (draftPoints.length <= minPts) return;
        const manualEvs = Object.values(ductVertexOverrides).filter(
          (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined)
        );
        const del = deleteVertexFromDuctRun(
          draftPoints,
          vertexIndex,
          minPts,
          manualEvs,
          draftSegmentCurves,
          ductDraftSegments
        );
        if (!del.deleted) return;
        setDraftPoints(del.points);
        setDraftSegmentCurves(del.segmentCurves);
        setDuctDraftSegments(del.segments);
        setQuickEditSegPopover(null);
        const nextOv: Record<number, Partial<DuctVertexEvent>> = {};
        for (const ev of del.events) {
          nextOv[ev.vertexIndex] = ev;
        }
        setDuctVertexOverrides(nextOv);
        setFocusedVertex((prev) =>
          prev && prev.scope === 'DRAFT'
            ? del.points.length > 0
              ? {
                  scope: 'DRAFT',
                  vertexIndex: Math.min(del.points.length - 1, Math.max(0, vertexIndex - 1)),
                }
              : null
            : prev
        );
        return;
      }

      if (scope === 'MEASUREMENT' && itemId) {
        const target = measurements.find((m) => m.id === itemId);
        if (!target) return;
        const minPts = target.type === 'AREA' || target.type === 'ANGLE' ? 3 : 2;
        if (target.points.length <= minPts) return;
        const del = deleteVertexFromDuctRun(
          target.points,
          vertexIndex,
          minPts,
          target.ductMeta?.events ?? [],
          target.ductMeta?.segmentCurves ?? [],
          target.ductMeta?.segments ?? []
        );
        if (!del.deleted) return;
        if (itemId === editingDuctMeasurementId) {
          setQuickEditSegPopover(null);
        }
        pushUndoSnapshot();
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id !== itemId
              ? m
              : {
                  ...m,
                  points: del.points,
                  ...(m.ductMeta
                    ? {
                        ductMeta: {
                          ...m.ductMeta,
                          events: del.events,
                          segmentCurves: del.segmentCurves,
                          ...(del.segments.length > 0
                            ? { segments: del.segments }
                            : { segments: undefined }),
                        },
                      }
                    : {}),
                }
          )
        );
        setFocusedVertex({
          scope: 'MEASUREMENT',
          itemId,
          vertexIndex: Math.min(del.points.length - 1, Math.max(0, vertexIndex - 1)),
        });
      }
    },
    [
      activeTool,
      draftPoints,
      ductVertexOverrides,
      draftSegmentCurves,
      ductDraftSegments,
      measurements,
      editingDuctMeasurementId,
      pushUndoSnapshot,
      setDraftPoints,
      setDraftSegmentCurves,
      setDuctDraftSegments,
      setQuickEditSegPopover,
      setDuctVertexOverrides,
      setFocusedVertex,
      setMeasurements,
    ]
  );

  const handleInsertMidpointAfterVertex = useCallback(
    (item: MeasurementItem, vIdx: number) => {
      const splitInfo = resolveNextMidpointIndexForEditBar(item.type, vIdx, item.points.length);
      if (!splitInfo) return;
      const a = item.points[splitInfo.segmentIndex];
      const b = item.points[splitInfo.nextVertexIndex];
      if (!a || !b) return;
      const midPt: NormalizedPoint = {
        x: (a.x + b.x) * 0.5,
        y: (a.y + b.y) * 0.5,
      };
      pushUndoSnapshot();
      if (item.ductMeta) {
        const ins = insertVertexInDuctRun(
          item.points,
          splitInfo.insertAtIndex,
          midPt,
          item.ductMeta.events ?? [],
          item.ductMeta.segmentCurves ?? [],
          item.ductMeta.segments ?? []
        );
        setMeasurements((prev) =>
          prev.map((m) =>
            m.id !== item.id
              ? m
              : {
                  ...m,
                  points: ins.points,
                  ductMeta: {
                    ...m.ductMeta!,
                    events: ins.events,
                    segmentCurves: ins.segmentCurves,
                    ...(ins.segments.length > 0 ? { segments: ins.segments } : {}),
                  },
                }
          )
        );
      } else {
        const res = insertPointAtSegmentSplit(item.points, splitInfo.segmentIndex, midPt);
        setMeasurements((prev) =>
          prev.map((m) => (m.id !== item.id ? m : { ...m, points: res.points }))
        );
      }
      setFocusedVertex({
        scope: 'MEASUREMENT',
        itemId: item.id,
        vertexIndex: splitInfo.insertAtIndex,
      });
    },
    [pushUndoSnapshot, setMeasurements, setFocusedVertex]
  );

  return {
    resolveSmartPoint,
    commitDistance,
    commitPolylineDistance,
    commitAngle,
    commitArea,
    commitNote,
    handleTakeoffLayer,
    handleDeleteById,
    handleUpdateLabel,
    handleUpdateStyle,
    handleClearScopeMeasurements,
    handleNudgeVertex,
    handleDeleteVertex,
    handleInsertMidpointAfterVertex,
  };
}
