import React, { useCallback } from 'react';
import type {
  AiDuctTakeoffResponse,
  AppLanguage,
  CadLayerInfo,
  CadTextAnnotation,
  DuctElevationRef,
  DuctLeaderTagLink,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctVertexFittingType,
  HvacSystemCategory,
  MeasurementItem,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  RenderedPage,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import type { SmartDuctDraftMetaState } from '../../components/SmartDuctRunHud';
import type { DuctMeasurementUpdatePayload } from '../../components/QuantitiesDrawer';
import type { DwgScene } from '../../utils/dwgEngine';
import { renderDwgSceneToCanvas } from '../../utils/dwgEngine';
import { LoadedDocument, renderDocumentLoupePatch } from '../../utils/pdfEngine';
import { getScaleFactorPerHeight } from '../../utils/geometry';
import { snapAiPolylineToGeometry } from '../../utils/aiGeometrySnapper';
import {
  centerlineToHeelRadiusMm,
  computeElbowArcLengthMm,
  getEffectiveElbowWidthMm,
  heelToCenterlineRadiusMm,
  refineDuctRunWithCadGeometry,
  SmartDuctDraftAnalysis,
  solveArcApexFromRadius,
} from '../../utils/smartDuctPathEngine';
import { isDuctLayer } from '../../utils/hvacDuctTakeoff';
import { detectVectorDuctCenterline } from '../../utils/ductCenterlineEngine';
import {
  ActiveDuctZoneState,
  applyCalloutToActiveDuctZone,
  resolveDuctCalloutTargetAction,
} from '../../utils/ductSnapAndReducer';
import {
  detectLocalSegmentDuctInfo,
  sanitizeDuctSegmentsList,
} from '../../utils/ductMainLineSegments';
import { cfmToLps, lpsToCfm } from '../../utils/hvacSectionSizingEngine';
import {
  hasNumericDuctSpec,
  ParsedHvacCalloutInfo,
  parseHvacCalloutTexts,
  readDuctTagInBox,
  readDuctTagOrLeaderAtClick,
} from '../../utils/hvacLeaderTagEngine';
import { extractNormalizedAnnotationsInRectFromDwgTexts } from '../../utils/hvacFittingsAndSizesEngine';
import {
  computeBoxOcrCropPlan,
  maskOutsideBoxCropCanvas,
} from '../../utils/calloutBoxCropEngine';
import { updateDuctMeasurementSegment } from '../../utils/quantitiesDuctSummary';

export interface DuctLeaderPickTargetState {
  mode:
    | 'DRAFT_MAIN'
    | 'DRAFT_SEGMENT'
    | 'MEASUREMENT_SEGMENT'
    | 'MEASUREMENT_LABEL'
    | 'MEASUREMENT_DRAFT_LABEL';
  itemId?: string;
  segIdx?: number;
  returnToDrawer?: 'QUANTITIES' | 'DUCT_ORDER';
}

export interface UseDuctAiAndLeaderActionsParams {
  projectId: string;
  currentPageIndex: number;
  doc: LoadedDocument | null;
  renderedPage: RenderedPage | null;
  activeDwgScene: DwgScene | undefined;
  dwgLayers: CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  cadTextAnnotationsList: CadTextAnnotation[];
  hiddenLayerIndices: ReadonlySet<number>;
  calibrations: Record<number, PageCalibration | undefined>;
  currentCalibration: PageCalibration | undefined;
  language: AppLanguage;
  preferredStrokeWidth: number;
  ductColor: string;
  cadDarkMode: boolean;
  cadLineWeight: number;
  viewportSize: { width: number; height: number };
  liveTransformRef: React.MutableRefObject<{ panX: number; panY: number; zoom: number }>;
  measurements: MeasurementItem[];
  editingDuctMeasurement: MeasurementItem | null;
  activeDuctPoints: NormalizedPoint[];
  activeDuctCurves: DuctSegmentCurve[];
  activeDuctSegments: DuctSegmentSpec[];
  mergedDuctEvents: DuctVertexEvent[];
  ductDraftMeta: SmartDuctDraftMetaState;
  smartDuctAnalysis: SmartDuctDraftAnalysis | null;
  focusedDuctSegmentIndex: number | null;
  ductLeaderPickTarget: DuctLeaderPickTargetState | null;
  getLayerLabel: (layerIndex?: number) => string;
  getFastRecognitionPool: (probe: NormalizedPoint) => PdfVectorSegment[];
  pushUndoSnapshot: () => void;
  showToast: (
    msg: string,
    action?: { label: string; layerIndex: number } | null
  ) => void;
  handleUpdateDuctSegmentSpec: (segIdx: number, patch: Partial<DuctSegmentSpec> | null) => void;
  handleUpdateDuctMeasurement: (id: string, payload: DuctMeasurementUpdatePayload) => void;
  setMeasurements: React.Dispatch<React.SetStateAction<MeasurementItem[]>>;
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  setDraftSegmentCurves: React.Dispatch<React.SetStateAction<DuctSegmentCurve[]>>;
  setDuctDraftSegments: React.Dispatch<React.SetStateAction<DuctSegmentSpec[]>>;
  setDuctVertexOverrides: React.Dispatch<
    React.SetStateAction<Record<number, Partial<DuctVertexEvent>>>
  >;
  setDuctDraftMeta: React.Dispatch<React.SetStateAction<SmartDuctDraftMetaState>>;
  setActiveDuctZone: React.Dispatch<React.SetStateAction<ActiveDuctZoneState>>;
  setFocusedDuctSegmentIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setDuctShapeManuallyLocked: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctSystemManuallySet: React.Dispatch<React.SetStateAction<boolean>>;
  setIsAiDuctScanning: React.Dispatch<React.SetStateAction<boolean>>;
  setAiDuctError: React.Dispatch<React.SetStateAction<string | null>>;
  setAiDuctSummary: React.Dispatch<React.SetStateAction<string | null>>;
  setIsAiReadingDuctRun: React.Dispatch<React.SetStateAction<boolean>>;
  setAiReadingSegmentIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setAiReadDuctError: React.Dispatch<React.SetStateAction<string | null>>;
  setAiReadDuctSummary: React.Dispatch<React.SetStateAction<string | null>>;
  setIsAiReadingLeader: React.Dispatch<React.SetStateAction<boolean>>;
  setDuctLeaderPickTarget: React.Dispatch<
    React.SetStateAction<DuctLeaderPickTargetState | null>
  >;
  setActiveLeaderTether: React.Dispatch<React.SetStateAction<DuctLeaderTagLink | null>>;
  setDuctFlowUnitSignal: React.Dispatch<
    React.SetStateAction<{ unit: 'CFM' | 'LS'; lps?: number; seq: number } | null>
  >;
  setIsQuantitiesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  setIsDuctOrderOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

export function useDuctAiAndLeaderActions({
  projectId,
  currentPageIndex,
  doc,
  renderedPage,
  activeDwgScene,
  dwgLayers,
  layerRoles,
  cadTextAnnotationsList,
  hiddenLayerIndices,
  calibrations,
  currentCalibration,
  language,
  preferredStrokeWidth,
  ductColor,
  cadDarkMode,
  cadLineWeight,
  viewportSize,
  liveTransformRef,
  measurements,
  editingDuctMeasurement,
  activeDuctPoints,
  activeDuctCurves,
  activeDuctSegments,
  mergedDuctEvents,
  ductDraftMeta,
  smartDuctAnalysis,
  focusedDuctSegmentIndex,
  ductLeaderPickTarget,
  getLayerLabel,
  getFastRecognitionPool,
  pushUndoSnapshot,
  showToast,
  handleUpdateDuctSegmentSpec,
  handleUpdateDuctMeasurement,
  setMeasurements,
  setDraftPoints,
  setDraftSegmentCurves,
  setDuctDraftSegments,
  setDuctVertexOverrides,
  setDuctDraftMeta,
  setActiveDuctZone,
  setFocusedDuctSegmentIndex,
  setDuctShapeManuallyLocked,
  setDuctSystemManuallySet,
  setIsAiDuctScanning,
  setAiDuctError,
  setAiDuctSummary,
  setIsAiReadingDuctRun,
  setAiReadingSegmentIndex,
  setAiReadDuctError,
  setAiReadDuctSummary,
  setIsAiReadingLeader,
  setDuctLeaderPickTarget,
  setActiveLeaderTether,
  setDuctFlowUnitSignal,
  setIsQuantitiesOpen,
  setIsDuctOrderOpen,
}: UseDuctAiAndLeaderActionsParams) {
  const t = TRANSLATIONS[language];

  const handleAiSnapDucts = async () => {
    if (!renderedPage) return;
    setIsAiDuctScanning(true);
    setAiDuctError(null);
    setAiDuctSummary(null);

    try {
      const cur = liveTransformRef.current;
      const pageW = renderedPage.width * cur.zoom;
      const pageH = renderedPage.height * cur.zoom;
      const x0 = Math.max(0, Math.min(0.95, -cur.panX / Math.max(1, pageW)));
      const y0 = Math.max(0, Math.min(0.95, -cur.panY / Math.max(1, pageH)));
      const x1 = Math.max(
        x0 + 0.05,
        Math.min(1, (viewportSize.width - cur.panX) / Math.max(1, pageW))
      );
      const y1 = Math.max(
        y0 + 0.05,
        Math.min(1, (viewportSize.height - cur.panY) / Math.max(1, pageH))
      );
      const roi: NormalizedRect = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };

      const cropW = 1024;
      const cropH = Math.max(
        384,
        Math.min(
          1280,
          Math.round(
            (cropW * (roi.h * renderedPage.height)) / Math.max(1, roi.w * renderedPage.width)
          )
        )
      );

      let snapCanvas: HTMLCanvasElement;
      if (doc?.sourceType === 'DWG' && activeDwgScene) {
        snapCanvas = renderDwgSceneToCanvas(
          activeDwgScene,
          cropW,
          cropH,
          { normX: roi.x, normY: roi.y, normW: roi.w, normH: roi.h },
          1.25,
          {
            darkTheme: cadDarkMode,
            lineWeight: cadLineWeight,
            hiddenLayerIndices,
          }
        );
      } else {
        snapCanvas = document.createElement('canvas');
        snapCanvas.width = cropW;
        snapCanvas.height = cropH;
        const sctx = snapCanvas.getContext('2d');
        if (!sctx) throw new Error('Canvas encoding unavailable');
        sctx.drawImage(
          renderedPage.canvas,
          roi.x * renderedPage.width,
          roi.y * renderedPage.height,
          roi.w * renderedPage.width,
          roi.h * renderedPage.height,
          0,
          0,
          cropW,
          cropH
        );
      }

      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
      const imageBase64 = dataUrl.split(',')[1] || '';

      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const centerNorm: NormalizedPoint = { x: roi.x + roi.w * 0.5, y: roi.y + roi.h * 0.5 };
      const pool = getFastRecognitionPool(centerNorm);
      const vectorCenterlines: Array<{
        p1: NormalizedPoint;
        p2: NormalizedPoint;
        widthNormIso?: number;
        layerName?: string;
      }> = [];

      // Sample a coarse 4x3 grid across visible ROI to surface CAD centerline candidates for Gemini
      for (let gx = 0; gx < 4 && vectorCenterlines.length < 28; gx++) {
        for (let gy = 0; gy < 3 && vectorCenterlines.length < 28; gy++) {
          const probe = {
            x: roi.x + ((gx + 0.5) / 4) * roi.w,
            y: roi.y + ((gy + 0.5) / 3) * roi.h,
          };
          const hit = detectVectorDuctCenterline(pool, probe, {
            aspectRatio: aspect,
            layers: dwgLayers,
            layerRoles,
            ductLayersOnly: true,
            hiddenLayerIndices,
            spatialIndex:
              pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined,
            maxSearchIso: Math.max(0.04, roi.h * 0.32),
          });
          if (hit) {
            const dup = vectorCenterlines.some(
              (c) =>
                Math.hypot(c.p1.x - hit.centerline[0].x, c.p1.y - hit.centerline[0].y) < 0.015 &&
                Math.hypot(c.p2.x - hit.centerline[1].x, c.p2.y - hit.centerline[1].y) < 0.015
            );
            if (!dup) {
              vectorCenterlines.push({
                p1: hit.centerline[0],
                p2: hit.centerline[1],
                widthNormIso: hit.widthNormIso,
                layerName: getLayerLabel(hit.layerIndex),
              });
            }
          }
        }
      }

      const nearbyHints = renderedPage.textHints
        .filter(
          (h) =>
            h.x >= roi.x &&
            h.x <= roi.x + roi.w &&
            h.y >= roi.y &&
            h.y <= roi.y + roi.h
        )
        .slice(0, 60);

      const ductLayerNames = dwgLayers
        .filter((l) => isDuctLayer(l.index, dwgLayers, layerRoles))
        .map((l) => l.name)
        .slice(0, 30);

      const resp = await fetch('/api/ai/duct-takeoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          cropRoi: roi,
          textHints: nearbyHints,
          vectorCenterlines,
          layerNames: ductLayerNames,
          language,
        }),
      });

      const payload = (await resp.json()) as AiDuctTakeoffResponse & { error?: string };
      if (!resp.ok) {
        throw new Error(payload?.error || `HTTP ${resp.status}`);
      }

      const validRuns = Array.isArray(payload?.runs)
        ? payload.runs.filter((r) => Array.isArray(r.points) && r.points.length >= 2)
        : [];

      if (validRuns.length === 0) {
        setAiDuctSummary(payload?.summary || t.aiDuctNoResults);
        return;
      }

      pushUndoSnapshot();
      const baseTs = Date.now();
      const newItems: MeasurementItem[] = validRuns.map((run, idx) => {
        const snapped = snapAiPolylineToGeometry(run.points, renderedPage.vectorSegments, {
          aspectRatio: aspect,
          closed: false,
          hiddenLayerIndices,
          spatialIndex: renderedPage.spatialIndex,
          preferCenterline: true,
        });
        const sizeSuffix =
          run.sizeLabel && run.sizeLabel !== 'Unlabeled' ? ` (${run.sizeLabel})` : '';
        const fitSuffix = run.fittingsCount > 0 ? ` · ${run.fittingsCount} fit` : '';
        return {
          id: `m-ai-${baseTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
          projectId,
          pageIndex: currentPageIndex,
          type: 'DISTANCE',
          points: snapped.points.map((p) => ({
            x: Math.max(0, Math.min(1, p.x)),
            y: Math.max(0, Math.min(1, p.y)),
          })),
          label: `${run.label}${sizeSuffix}${fitSuffix}`,
          color: ductColor,
          strokeWidth: preferredStrokeWidth,
          createdAt: baseTs + idx,
        };
      });

      setMeasurements((prev) => [...prev, ...newItems]);
      setAiDuctSummary(payload.summary || t.aiDuctRunsAddedNotice(newItems.length));
      setIsQuantitiesOpen(true);
      showToast(t.aiDuctRunsAddedNotice(newItems.length));
    } catch (err) {
      setAiDuctError(err instanceof Error ? err.message : 'AI Duct Snap failed');
    } finally {
      setIsAiDuctScanning(false);
    }
  };

  const applyCadRefineToActiveDuctRun = useCallback(() => {
    if (!renderedPage || activeDuctPoints.length < 2) return null;
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const effW = getEffectiveElbowWidthMm({
      shape: ductDraftMeta.shape,
      widthMm:
        (Number(ductDraftMeta.widthMm) > 0 ? Number(ductDraftMeta.widthMm) : undefined) ??
        smartDuctAnalysis?.suggestedSize.widthMm,
      diameterMm:
        (Number(ductDraftMeta.diameterMm) > 0 ? Number(ductDraftMeta.diameterMm) : undefined) ??
        smartDuctAnalysis?.suggestedSize.diameterMm,
    });
    const refinePool =
      renderedPage.vectorSegments.length > 0
        ? renderedPage.vectorSegments
        : getFastRecognitionPool(activeDuctPoints[0]);
    const refineSpatial =
      refinePool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;

    const refined = refineDuctRunWithCadGeometry({
      points: activeDuctPoints,
      segmentCurves: activeDuctCurves,
      events: mergedDuctEvents,
      segments: refinePool,
      vectorShapes: renderedPage.vectorShapes,
      curvePrimitives: renderedPage.curvePrimitives,
      layers: dwgLayers,
      layerRoles,
      hiddenLayerIndices,
      spatialIndex: refineSpatial,
      calibration: currentCalibration,
      aspectRatio: aspect,
      ductWidthMm: effW,
      radiusRef: ductDraftMeta.elbowRadiusMode,
    });

    if (refined.inferredWidthMm && !ductDraftMeta.widthMm) {
      setDuctDraftMeta((prev) =>
        prev.widthMm
          ? prev
          : {
              ...prev,
              widthMm: String(refined.inferredWidthMm),
              sizeTagSource: 'AUTO_WALL_WIDTH',
            }
      );
    }

    if (editingDuctMeasurement) {
      pushUndoSnapshot();
      setMeasurements((prev) =>
        prev.map((m) =>
          m.id !== editingDuctMeasurement.id
            ? m
            : {
                ...m,
                points: refined.points,
                ductMeta: {
                  ...(m.ductMeta ?? {
                    system: ductDraftMeta.system,
                    shape: ductDraftMeta.shape,
                    events: [],
                  }),
                  segmentCurves: refined.segmentCurves,
                  events: refined.events,
                },
              }
        )
      );
    } else {
      setDraftPoints(refined.points);
      setDraftSegmentCurves(refined.segmentCurves);
    }

    const nextOv: Record<number, Partial<DuctVertexEvent>> = {};
    for (const ev of refined.events) {
      nextOv[ev.vertexIndex] = ev;
    }
    setDuctVertexOverrides(nextOv);
    return refined;
  }, [
    renderedPage,
    activeDuctPoints,
    activeDuctCurves,
    mergedDuctEvents,
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.system,
    ductDraftMeta.elbowRadiusMode,
    smartDuctAnalysis?.suggestedSize.widthMm,
    smartDuctAnalysis?.suggestedSize.diameterMm,
    getFastRecognitionPool,
    dwgLayers,
    layerRoles,
    hiddenLayerIndices,
    currentCalibration,
    editingDuctMeasurement,
    pushUndoSnapshot,
    setDuctDraftMeta,
    setMeasurements,
    setDraftPoints,
    setDraftSegmentCurves,
    setDuctVertexOverrides,
  ]);

  const handleAutoAlignDuctRun = useCallback(() => {
    const refined = applyCadRefineToActiveDuctRun();
    if (!refined) return;
    showToast(t.ductAutoAlignNotice(refined.snappedVerticesCount, refined.detectedArcsCount));
  }, [applyCadRefineToActiveDuctRun, showToast, t]);

  const handleAiReadFocusedDuctRun = async (targetSegIndex?: number) => {
    if (!renderedPage || activeDuctPoints.length < 2) return;
    const isSingleSegmentFocus =
      typeof targetSegIndex === 'number' &&
      Number.isInteger(targetSegIndex) &&
      targetSegIndex >= 0 &&
      targetSegIndex < activeDuctPoints.length - 1;
    setIsAiReadingDuctRun(true);
    setAiReadingSegmentIndex(isSingleSegmentFocus ? targetSegIndex : null);
    setAiReadDuctError(null);
    setAiReadDuctSummary(null);

    // 1. Align points onto local CAD centerlines & fit CAD ARC elbows before cropping for AI
    const refined = applyCadRefineToActiveDuctRun();
    const runPoints = refined?.points ?? activeDuctPoints;
    const runCurves = refined?.segmentCurves ?? activeDuctCurves;

    try {
      let minX = 1;
      let minY = 1;
      let maxX = 0;
      let maxY = 0;
      for (const p of runPoints) {
        if (p.x < minX) minX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.x > maxX) maxX = p.x;
        if (p.y > maxY) maxY = p.y;
      }
      const spanX = Math.max(0.08, maxX - minX);
      const spanY = Math.max(0.08, maxY - minY);
      const padX = Math.max(0.05, spanX * 0.35);
      const padY = Math.max(0.05, spanY * 0.35);
      const rx0 = Math.max(0, minX - padX);
      const ry0 = Math.max(0, minY - padY);
      const rx1 = Math.min(1, maxX + padX);
      const ry1 = Math.min(1, maxY + padY);
      const roi: NormalizedRect = {
        x: rx0,
        y: ry0,
        w: Math.max(0.12, rx1 - rx0),
        h: Math.max(0.12, ry1 - ry0),
      };

      const cropW = 1024;
      const cropH = Math.max(
        384,
        Math.min(
          1280,
          Math.round(
            (cropW * (roi.h * renderedPage.height)) / Math.max(1, roi.w * renderedPage.width)
          )
        )
      );

      let snapCanvas: HTMLCanvasElement;
      if (doc?.sourceType === 'DWG' && activeDwgScene) {
        snapCanvas = renderDwgSceneToCanvas(
          activeDwgScene,
          cropW,
          cropH,
          { normX: roi.x, normY: roi.y, normW: roi.w, normH: roi.h },
          1.25,
          {
            darkTheme: cadDarkMode,
            lineWeight: cadLineWeight,
            hiddenLayerIndices,
          }
        );
      } else {
        snapCanvas = document.createElement('canvas');
        snapCanvas.width = cropW;
        snapCanvas.height = cropH;
        const sctx = snapCanvas.getContext('2d');
        if (!sctx) throw new Error('Canvas encoding unavailable');
        sctx.drawImage(
          renderedPage.canvas,
          roi.x * renderedPage.width,
          roi.y * renderedPage.height,
          roi.w * renderedPage.width,
          roi.h * renderedPage.height,
          0,
          0,
          cropW,
          cropH
        );
      }

      const sctx = snapCanvas.getContext('2d');
      if (sctx) {
        const toCx = (nx: number) => ((nx - roi.x) / Math.max(1e-6, roi.w)) * cropW;
        const toCy = (ny: number) => ((ny - roi.y) / Math.max(1e-6, roi.h)) * cropH;
        sctx.save();
        sctx.strokeStyle = '#F59E0B';
        sctx.lineWidth = 4;
        sctx.setLineDash([8, 5]);
        sctx.beginPath();
        sctx.moveTo(toCx(runPoints[0].x), toCy(runPoints[0].y));
        for (let k = 1; k < runPoints.length; k++) {
          sctx.lineTo(toCx(runPoints[k].x), toCy(runPoints[k].y));
        }
        sctx.stroke();
        sctx.setLineDash([]);

        if (isSingleSegmentFocus && targetSegIndex + 1 < runPoints.length) {
          sctx.strokeStyle = '#00E5FF';
          sctx.lineWidth = 7;
          sctx.beginPath();
          sctx.moveTo(toCx(runPoints[targetSegIndex].x), toCy(runPoints[targetSegIndex].y));
          sctx.lineTo(
            toCx(runPoints[targetSegIndex + 1].x),
            toCy(runPoints[targetSegIndex + 1].y)
          );
          sctx.stroke();
        }

        for (let segIdx = 0; segIdx < runPoints.length - 1; segIdx++) {
          const mx = (toCx(runPoints[segIdx].x) + toCx(runPoints[segIdx + 1].x)) * 0.5;
          const my = (toCy(runPoints[segIdx].y) + toCy(runPoints[segIdx + 1].y)) * 0.5;
          sctx.fillStyle = isSingleSegmentFocus && segIdx === targetSegIndex ? '#00E5FF' : '#F59E0B';
          sctx.font = 'bold 12px monospace';
          sctx.fillText(`S${segIdx + 1}`, mx + 6, my - 6);
        }

        runPoints.forEach((p, idx) => {
          const px = toCx(p.x);
          const py = toCy(p.y);
          sctx.fillStyle = '#00E5FF';
          sctx.beginPath();
          sctx.arc(px, py, 7, 0, Math.PI * 2);
          sctx.fill();
          sctx.fillStyle = '#0B0F14';
          sctx.font = 'bold 11px monospace';
          sctx.fillText(`P${idx + 1}`, px + 10, py - 8);
        });
        sctx.restore();
      }

      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
      const imageBase64 = dataUrl.split(',')[1] || '';

      const nearbyHints = renderedPage.textHints
        .filter(
          (h) =>
            h.x >= roi.x &&
            h.x <= roi.x + roi.w &&
            h.y >= roi.y &&
            h.y <= roi.y + roi.h
        )
        .slice(0, 40);

      const resp = await fetch('/api/ai/read-duct-run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          cropRoi: roi,
          points: runPoints,
          textHints: nearbyHints,
          language,
          elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
          focusedSegmentIndex: isSingleSegmentFocus ? targetSegIndex : undefined,
          mainLineName: ductDraftMeta.mainLineName.trim() || undefined,
          segmentsMeta: activeDuctSegments.map((s) => ({
            segmentIndex: s.segmentIndex,
            name: s.name,
            info: s.info,
          })),
        }),
      });

      const payload = (await resp.json()) as {
        summary?: string;
        mainLineName?: string;
        system?: HvacSystemCategory;
        shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
        widthMm?: number;
        heightMm?: number;
        diameterMm?: number;
        elevationMm?: number;
        segments?: Array<{
          segmentIndex: number;
          name?: string;
          shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
          widthMm?: number;
          heightMm?: number;
          diameterMm?: number;
          elevationMm?: number;
          cfm?: number;
          info?: string;
        }>;
        detectedEvents?: Array<{
          vertexIndex: number;
          fittingType: DuctVertexFittingType;
          angleDeg?: number;
          arcRadiusMm?: number;
          heelRadiusMm?: number;
          arcLengthMm?: number;
          offsetDepthMm?: number;
          connectionSize?: string;
          note?: string;
        }>;
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(payload?.error || `HTTP ${resp.status}`);
      }

      const nextShape = payload.shape || ductDraftMeta.shape;
      const nextWidthMm =
        payload.widthMm && payload.widthMm > 0
          ? payload.widthMm
          : Number(ductDraftMeta.widthMm) > 0
            ? Number(ductDraftMeta.widthMm)
            : refined?.inferredWidthMm;
      const nextDiaMm =
        payload.diameterMm && payload.diameterMm > 0
          ? payload.diameterMm
          : Number(ductDraftMeta.diameterMm) > 0
            ? Number(ductDraftMeta.diameterMm)
            : undefined;
      const effW = getEffectiveElbowWidthMm({
        shape: nextShape,
        widthMm: nextWidthMm,
        diameterMm: nextDiaMm,
      });

      if (!isSingleSegmentFocus) {
        setDuctDraftMeta((prev) => ({
          ...prev,
          mainLineName:
            !prev.mainLineName.trim() && payload.mainLineName?.trim()
              ? payload.mainLineName.trim()
              : prev.mainLineName,
          system: payload.system || prev.system,
          shape: payload.shape || prev.shape,
          widthMm:
            payload.widthMm && payload.widthMm > 0 ? String(payload.widthMm) : prev.widthMm,
          heightMm:
            payload.heightMm && payload.heightMm > 0 ? String(payload.heightMm) : prev.heightMm,
          diameterMm:
            payload.diameterMm && payload.diameterMm > 0
              ? String(payload.diameterMm)
              : prev.diameterMm,
          elevationMm:
            payload.elevationMm && payload.elevationMm > 0
              ? String(payload.elevationMm)
              : prev.elevationMm,
          sizeTagSource: 'AI',
        }));
      } else if (!ductDraftMeta.mainLineName.trim() && payload.mainLineName?.trim()) {
        setDuctDraftMeta((prev) => ({
          ...prev,
          mainLineName: prev.mainLineName.trim() ? prev.mainLineName : payload.mainLineName!.trim(),
        }));
      }

      if (
        (Array.isArray(payload.segments) && payload.segments.length > 0) ||
        isSingleSegmentFocus
      ) {
        const aiSegments = Array.isArray(payload.segments) ? payload.segments : [];
        const maxSegCount = Math.max(0, runPoints.length - 1);
        const mergeAiSegments = (prevSegs: DuctSegmentSpec[]): DuctSegmentSpec[] => {
          const map = new Map<number, DuctSegmentSpec>();
          for (const s of prevSegs) map.set(s.segmentIndex, s);

          for (const aiSeg of aiSegments) {
            if (
              typeof aiSeg.segmentIndex !== 'number' ||
              !Number.isInteger(aiSeg.segmentIndex) ||
              aiSeg.segmentIndex < 0 ||
              aiSeg.segmentIndex >= maxSegCount
            ) {
              continue;
            }
            if (isSingleSegmentFocus && aiSeg.segmentIndex !== targetSegIndex) continue;
            const prev = map.get(aiSeg.segmentIndex) ?? { segmentIndex: aiSeg.segmentIndex };
            const resolvedShape =
              aiSeg.shape === 'ROUND' || aiSeg.shape === 'FLEX' || aiSeg.shape === 'RECTANGULAR'
                ? aiSeg.shape
                : prev.shape;
            map.set(aiSeg.segmentIndex, {
              ...prev,
              segmentIndex: aiSeg.segmentIndex,
              ...(aiSeg.name?.trim() ? { name: aiSeg.name.trim() } : {}),
              ...(resolvedShape ? { shape: resolvedShape } : {}),
              ...(aiSeg.widthMm && aiSeg.widthMm > 0 ? { widthMm: Math.round(aiSeg.widthMm) } : {}),
              ...(aiSeg.heightMm && aiSeg.heightMm > 0
                ? { heightMm: Math.round(aiSeg.heightMm) }
                : {}),
              ...(aiSeg.diameterMm && aiSeg.diameterMm > 0
                ? { diameterMm: Math.round(aiSeg.diameterMm) }
                : {}),
              ...(aiSeg.elevationMm && aiSeg.elevationMm !== 0
                ? { elevationMm: Math.round(aiSeg.elevationMm) }
                : {}),
              ...(aiSeg.cfm && aiSeg.cfm > 0 ? { cfm: Math.round(aiSeg.cfm) } : {}),
              ...(aiSeg.info?.trim() ? { info: aiSeg.info.trim() } : {}),
              source: 'AI',
            });
          }

          if (
            isSingleSegmentFocus &&
            !aiSegments.some((s) => s.segmentIndex === targetSegIndex) &&
            (payload.widthMm || payload.diameterMm || payload.elevationMm || payload.summary)
          ) {
            const prev = map.get(targetSegIndex) ?? { segmentIndex: targetSegIndex };
            map.set(targetSegIndex, {
              ...prev,
              segmentIndex: targetSegIndex,
              ...(payload.shape ? { shape: payload.shape } : {}),
              ...(payload.widthMm && payload.widthMm > 0
                ? { widthMm: Math.round(payload.widthMm) }
                : {}),
              ...(payload.heightMm && payload.heightMm > 0
                ? { heightMm: Math.round(payload.heightMm) }
                : {}),
              ...(payload.diameterMm && payload.diameterMm > 0
                ? { diameterMm: Math.round(payload.diameterMm) }
                : {}),
              ...(payload.elevationMm && payload.elevationMm !== 0
                ? { elevationMm: Math.round(payload.elevationMm) }
                : {}),
              ...(payload.summary?.trim() ? { info: payload.summary.trim() } : {}),
              source: 'AI',
            });
          }

          return sanitizeDuctSegmentsList(Array.from(map.values()), maxSegCount);
        };

        if (editingDuctMeasurement) {
          setMeasurements((prev) =>
            prev.map((m) =>
              m.id !== editingDuctMeasurement.id || !m.ductMeta
                ? m
                : {
                    ...m,
                    ductMeta: {
                      ...m.ductMeta,
                      segments: mergeAiSegments(m.ductMeta.segments ?? []),
                    },
                  }
            )
          );
        } else {
          setDuctDraftSegments((prev) => mergeAiSegments(prev));
        }
      }

      if (Array.isArray(payload.detectedEvents) && payload.detectedEvents.length > 0) {
        const aspect = renderedPage.width / Math.max(1, renderedPage.height);
        const mmPerH = currentCalibration
          ? getScaleFactorPerHeight(currentCalibration, 'mm')
          : null;
        const addedCurves: DuctSegmentCurve[] = [];

        setDuctVertexOverrides((prev) => {
          const next = { ...prev };
          for (const ev of payload.detectedEvents!) {
            if (
              typeof ev.vertexIndex === 'number' &&
              ev.vertexIndex >= 0 &&
              ev.vertexIndex < runPoints.length
            ) {
              const deg = ev.angleDeg && ev.angleDeg > 0 ? ev.angleDeg : 90;
              let rCl = ev.arcRadiusMm && ev.arcRadiusMm > 0 ? Math.round(ev.arcRadiusMm) : undefined;
              let rHeel =
                ev.heelRadiusMm && ev.heelRadiusMm > 0 ? Math.round(ev.heelRadiusMm) : undefined;
              if (rHeel && !rCl) {
                rCl = heelToCenterlineRadiusMm(rHeel, effW);
              } else if (rCl && !rHeel && effW) {
                rHeel = centerlineToHeelRadiusMm(rCl, effW);
              }
              const arcLenMm =
                ev.arcLengthMm && ev.arcLengthMm > 0
                  ? Math.round(ev.arcLengthMm)
                  : computeElbowArcLengthMm(rCl, deg);
              const heelArcLenMm = computeElbowArcLengthMm(rHeel, deg);

              const existingCadEv = prev[ev.vertexIndex];
              const finalRCl = existingCadEv?.detectedFromCad
                ? existingCadEv.arcRadiusMm ?? rCl
                : rCl ?? existingCadEv?.arcRadiusMm;
              const finalRHeel = existingCadEv?.detectedFromCad
                ? existingCadEv.heelRadiusMm ?? rHeel
                : rHeel ?? existingCadEv?.heelRadiusMm;
              const finalArcLen = existingCadEv?.detectedFromCad
                ? existingCadEv.arcLengthMm ?? arcLenMm
                : arcLenMm ?? existingCadEv?.arcLengthMm;

              next[ev.vertexIndex] = {
                vertexIndex: ev.vertexIndex,
                fittingType: ev.fittingType,
                angleDeg: deg,
                arcRadiusMm: finalRCl,
                heelRadiusMm: finalRHeel,
                arcLengthMm: finalArcLen,
                heelArcLengthMm:
                  computeElbowArcLengthMm(finalRHeel, deg) ?? heelArcLenMm,
                offsetDepthMm:
                  ev.offsetDepthMm && ev.offsetDepthMm > 0 ? ev.offsetDepthMm : undefined,
                connectionSize: ev.connectionSize || undefined,
                note: ev.note || undefined,
                detectedFromCad: existingCadEv?.detectedFromCad ?? false,
              };

              if (
                ev.fittingType === 'ELBOW_ARC' &&
                ev.vertexIndex > 0 &&
                finalRCl &&
                mmPerH &&
                mmPerH > 0 &&
                !runCurves.some(
                  (c) => c.kind === 'ELBOW_ARC' && c.segmentIndex === ev.vertexIndex - 1
                )
              ) {
                const segIdx = ev.vertexIndex - 1;
                const apex = solveArcApexFromRadius(
                  runPoints[segIdx],
                  runPoints[segIdx + 1],
                  finalRCl / mmPerH,
                  aspect,
                  null
                );
                addedCurves.push({
                  segmentIndex: segIdx,
                  kind: 'ELBOW_ARC',
                  apex,
                  angleDeg: deg,
                  arcRadiusMm: finalRCl,
                  heelRadiusMm: finalRHeel,
                  arcLengthMm: finalArcLen,
                  heelArcLengthMm:
                    computeElbowArcLengthMm(finalRHeel, deg) ?? heelArcLenMm,
                });
              }
            }
          }
          return next;
        });

        if (addedCurves.length > 0) {
          if (editingDuctMeasurement) {
            setMeasurements((prev) =>
              prev.map((m) =>
                m.id !== editingDuctMeasurement.id || !m.ductMeta
                  ? m
                  : {
                      ...m,
                      ductMeta: {
                        ...m.ductMeta,
                        segmentCurves: [
                          ...(m.ductMeta.segmentCurves ?? []).filter(
                            (c) => !addedCurves.some((ac) => ac.segmentIndex === c.segmentIndex)
                          ),
                          ...addedCurves,
                        ],
                      },
                    }
              )
            );
          } else {
            setDraftSegmentCurves((prev) => [
              ...prev.filter((c) => !addedCurves.some((ac) => ac.segmentIndex === c.segmentIndex)),
              ...addedCurves,
            ]);
          }
        }
      }

      setAiReadDuctSummary(payload.summary || null);
    } catch (err) {
      setAiReadDuctError(err instanceof Error ? err.message : 'AI duct read failed');
    } finally {
      setIsAiReadingDuctRun(false);
      setAiReadingSegmentIndex(null);
    }
  };

  const handleCadFillSegment = useCallback(
    (segIdx: number) => {
      if (!renderedPage || segIdx < 0 || segIdx + 1 >= activeDuctPoints.length) return;
      const p1 = activeDuctPoints[segIdx];
      const p2 = activeDuctPoints[segIdx + 1];
      const pool =
        renderedPage.vectorSegments.length > 0
          ? renderedPage.vectorSegments
          : getFastRecognitionPool({
              x: (p1.x + p2.x) * 0.5,
              y: (p1.y + p2.y) * 0.5,
            });
      const det = detectLocalSegmentDuctInfo({
        p1,
        p2,
        segments: pool,
        textAnnotations: cadTextAnnotationsList,
        layers: dwgLayers,
        hiddenLayerIndices,
        spatialIndex: pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined,
        calibration: currentCalibration,
        aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
      });
      if (!det.found) {
        showToast(t.ductSegCadNoTagNotice);
        return;
      }
      handleUpdateDuctSegmentSpec(segIdx, {
        ...(det.name ? { name: det.name } : {}),
        ...(det.shape ? { shape: det.shape } : {}),
        ...(det.widthMm ? { widthMm: det.widthMm } : {}),
        ...(det.heightMm ? { heightMm: det.heightMm } : {}),
        ...(det.diameterMm ? { diameterMm: det.diameterMm } : {}),
        ...(det.elevationMm !== undefined ? { elevationMm: det.elevationMm } : {}),
        ...(det.elevationRef ? { elevationRef: det.elevationRef } : {}),
        ...(det.cfm !== undefined ? { cfm: det.cfm } : {}),
        ...(det.info ? { info: det.info } : {}),
        ...(det.leaderLink ? { leaderLink: det.leaderLink } : {}),
        source: 'CAD',
      });
      if (det.leaderLink) {
        setActiveLeaderTether(det.leaderLink);
      }
    },
    [
      renderedPage,
      activeDuctPoints,
      getFastRecognitionPool,
      cadTextAnnotationsList,
      dwgLayers,
      hiddenLayerIndices,
      currentCalibration,
      showToast,
      t.ductSegCadNoTagNotice,
      handleUpdateDuctSegmentSpec,
      setActiveLeaderTether,
    ]
  );

  const getLeaderPickContext = (
    target: DuctLeaderPickTargetState,
    targetItem: MeasurementItem | undefined
  ): NormalizedPoint[] => {
    if (
      target.mode === 'MEASUREMENT_SEGMENT' &&
      targetItem &&
      target.segIdx !== undefined &&
      target.segIdx >= 0 &&
      target.segIdx + 1 < targetItem.points.length
    ) {
      return [targetItem.points[target.segIdx], targetItem.points[target.segIdx + 1]];
    }
    if (
      target.mode === 'DRAFT_SEGMENT' &&
      target.segIdx !== undefined &&
      target.segIdx >= 0 &&
      target.segIdx + 1 < activeDuctPoints.length
    ) {
      return [activeDuctPoints[target.segIdx], activeDuctPoints[target.segIdx + 1]];
    }
    return activeDuctPoints;
  };

  const runAiCalloutOcr = async (opts: {
    roi: NormalizedRect;
    highlightBoxNorm?: NormalizedRect;
    crosshairCenterNorm: NormalizedPoint;
    isBoxSelection: boolean;
    contextHint?: string;
  }): Promise<ParsedHvacCalloutInfo | null> => {
    if (!renderedPage) return null;
    const { roi, highlightBoxNorm, crosshairCenterNorm, isBoxSelection, contextHint } = opts;
    const { cropW, cropH } =
      isBoxSelection && highlightBoxNorm
        ? computeBoxOcrCropPlan(highlightBoxNorm, renderedPage.width, renderedPage.height, true)
        : computeBoxOcrCropPlan(roi, renderedPage.width, renderedPage.height, false);
    let cropCanvas: HTMLCanvasElement;
    if (doc?.sourceType === 'DWG' && activeDwgScene) {
      cropCanvas = renderDwgSceneToCanvas(
        activeDwgScene,
        cropW,
        cropH,
        { normX: roi.x, normY: roi.y, normW: roi.w, normH: roi.h },
        1.25,
        {
          darkTheme: cadDarkMode,
          lineWeight: cadLineWeight,
          hiddenLayerIndices,
        }
      );
    } else if (doc?.sourceType === 'PDF') {
      const pdfPointsW = renderedPage.pdfPointsWidth ?? renderedPage.width;
      const desiredScale = cropW / Math.max(1, roi.w * pdfPointsW);
      const targetPdfScale = Math.min(
        18,
        Math.max(renderedPage.baseScale ?? 1.65, desiredScale)
      );
      const patch = await renderDocumentLoupePatch(doc, currentPageIndex, {
        normX: roi.x,
        normY: roi.y,
        normW: roi.w,
        normH: roi.h,
        canvasWidth: cropW,
        canvasHeight: cropH,
        targetPdfScale,
      }).catch(() => null);
      if (patch?.canvas) {
        cropCanvas = patch.canvas;
      } else {
        cropCanvas = document.createElement('canvas');
        cropCanvas.width = cropW;
        cropCanvas.height = cropH;
        const pctx = cropCanvas.getContext('2d');
        if (!pctx) throw new Error('Canvas encoding unavailable');
        pctx.drawImage(
          renderedPage.canvas,
          roi.x * renderedPage.width,
          roi.y * renderedPage.height,
          roi.w * renderedPage.width,
          roi.h * renderedPage.height,
          0,
          0,
          cropW,
          cropH
        );
      }
    } else {
      cropCanvas = document.createElement('canvas');
      cropCanvas.width = cropW;
      cropCanvas.height = cropH;
      const cctx = cropCanvas.getContext('2d');
      if (!cctx) throw new Error('Canvas encoding unavailable');
      cctx.drawImage(
        renderedPage.canvas,
        roi.x * renderedPage.width,
        roi.y * renderedPage.height,
        roi.w * renderedPage.width,
        roi.h * renderedPage.height,
        0,
        0,
        cropW,
        cropH
      );
    }
    const cctx = cropCanvas.getContext('2d');
    if (cctx) {
      cctx.save();
      if (isBoxSelection && highlightBoxNorm) {
        maskOutsideBoxCropCanvas(
          cctx,
          cropW,
          cropH,
          roi,
          highlightBoxNorm,
          Boolean(cadDarkMode && doc?.sourceType === 'DWG')
        );
      } else {
        cctx.strokeStyle = '#00E5FF';
        const cx = ((crosshairCenterNorm.x - roi.x) / Math.max(1e-6, roi.w)) * cropW;
        const cy = ((crosshairCenterNorm.y - roi.y) / Math.max(1e-6, roi.h)) * cropH;
        cctx.lineWidth = 2;
        cctx.beginPath();
        cctx.arc(cx, cy, 12, 0, Math.PI * 2);
        cctx.moveTo(cx - 18, cy);
        cctx.lineTo(cx + 18, cy);
        cctx.moveTo(cx, cy - 18);
        cctx.lineTo(cx, cy + 18);
        cctx.stroke();
      }
      cctx.restore();
    }
    const dataUrl = cropCanvas.toDataURL('image/jpeg', 0.9);
    const imageBase64 = dataUrl.split(',')[1] || '';

    const resp = await fetch('/api/ai/read-callout-tag', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64,
        mimeType: 'image/jpeg',
        language,
        contextHint,
        isBoxSelection,
      }),
    });
    const aiJson = (await resp.json()) as {
      found?: boolean;
      shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
      widthMm?: number;
      heightMm?: number;
      diameterMm?: number;
      elevationMm?: number;
      elevationRef?: DuctElevationRef;
      cfm?: number;
      lps?: number;
      system?: HvacSystemCategory;
      name?: string;
      rawText?: string;
      error?: string;
    };
    if (!resp.ok) {
      throw new Error(aiJson.error || t.ductPickLeaderNoTagToast);
    }

    const rawParsed = aiJson.rawText ? parseHvacCalloutTexts([aiJson.rawText]) : null;
    const widthMm = aiJson.widthMm || rawParsed?.widthMm;
    const heightMm = aiJson.heightMm || rawParsed?.heightMm;
    const diameterMm = aiJson.diameterMm || rawParsed?.diameterMm;
    const elevationMm =
      aiJson.elevationMm !== undefined ? aiJson.elevationMm : rawParsed?.elevationMm;
    const elevationRef = aiJson.elevationRef ?? rawParsed?.elevationRef;
    const matchedElevationPrefix = rawParsed?.matchedElevationPrefix;
    const lps = aiJson.lps !== undefined ? aiJson.lps : rawParsed?.lps;
    const cfm =
      aiJson.cfm !== undefined
        ? aiJson.cfm
        : lps !== undefined && lps > 0
          ? lpsToCfm(lps)
          : rawParsed?.cfm;
    const system = aiJson.system ?? rawParsed?.system;
    const name = aiJson.name ?? rawParsed?.name;
    const shape =
      aiJson.shape ??
      rawParsed?.shape ??
      (diameterMm ? 'ROUND' : widthMm ? 'RECTANGULAR' : undefined);
    const anyDetected = Boolean(
      aiJson.found ||
        widthMm ||
        heightMm ||
        diameterMm ||
        elevationMm !== undefined ||
        cfm !== undefined ||
        lps !== undefined ||
        name
    );
    if (!anyDetected) return null;

    return {
      found: true,
      ...(shape ? { shape } : {}),
      ...(widthMm ? { widthMm } : {}),
      ...(heightMm ? { heightMm } : {}),
      ...(diameterMm ? { diameterMm } : {}),
      ...(elevationMm !== undefined ? { elevationMm } : {}),
      ...(elevationRef ? { elevationRef } : {}),
      ...(matchedElevationPrefix ? { matchedElevationPrefix } : {}),
      ...(cfm !== undefined ? { cfm } : {}),
      ...(lps !== undefined ? { lps } : {}),
      ...(system ? { system } : {}),
      ...(name ? { name } : {}),
      ...(aiJson.rawText ? { info: aiJson.rawText } : {}),
      rawTexts: aiJson.rawText ? [aiJson.rawText] : rawParsed?.rawTexts ?? [],
    };
  };

  const applyParsedCalloutToDuctTool = (opts: {
    parsed: ParsedHvacCalloutInfo;
    resolvedLink?: DuctLeaderTagLink;
    sourceUsed: 'CAD' | 'AI';
    target: DuctLeaderPickTargetState;
    targetItem?: MeasurementItem;
    anchorPoint?: NormalizedPoint;
    keepMode: boolean;
  }) => {
    const { parsed, resolvedLink, sourceUsed, target, targetItem, anchorPoint, keepMode } = opts;
    if (!renderedPage) return;
    if (target.mode === 'MEASUREMENT_LABEL' || target.mode === 'MEASUREMENT_DRAFT_LABEL') return;

    if (!parsed.found) {
      showToast(t.ductPickLeaderNoTagToast);
      if (target.mode === 'MEASUREMENT_SEGMENT') {
        if (target.returnToDrawer === 'QUANTITIES') setIsQuantitiesOpen(true);
        else if (target.returnToDrawer === 'DUCT_ORDER') setIsDuctOrderOpen(true);
      }
      if (!keepMode) {
        setDuctLeaderPickTarget(null);
      }
      return;
    }

    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const targetAction = resolveDuctCalloutTargetAction({
      targetMode: target.mode,
      targetSegIdx: target.segIdx,
      focusedSegmentIndex: focusedDuctSegmentIndex,
      isEditingExisting: Boolean(editingDuctMeasurement && editingDuctMeasurement.ductMeta),
      activePointCount: activeDuctPoints.length,
      anchorPoint: resolvedLink?.ductAttachPoint ?? anchorPoint,
      activeDuctPoints,
      aspectRatio: aspect,
    });

    if (targetAction.kind === 'REQUIRE_SEGMENT_SELECTION') {
      showToast(t.ductPickLeaderSelectSegmentFirstToast);
      if (!keepMode) {
        setDuctLeaderPickTarget(null);
      }
      return;
    }

    const sizeSummary =
      parsed.matchedSizeTag ||
      ((parsed.shape === 'ROUND' || parsed.shape === 'FLEX') && parsed.diameterMm
        ? `Ø${parsed.diameterMm}`
        : parsed.widthMm
          ? `${parsed.widthMm}×${parsed.heightMm ?? ''}`
          : '');
    const elSummary =
      parsed.elevationMm !== undefined
        ? `${parsed.matchedElevationPrefix ?? parsed.elevationRef ?? 'EL'} ${parsed.elevationMm >= 0 ? '+' : ''}${parsed.elevationMm}`
        : '';
    const flowSummary =
      parsed.cfm !== undefined
        ? `${parsed.lps ?? cfmToLps(parsed.cfm)} L/s (${parsed.cfm} CFM)`
        : parsed.lps !== undefined
          ? `${parsed.lps} L/s`
          : '';
    const summaryText =
      [sizeSummary, elSummary, flowSummary, parsed.name ?? ''].filter(Boolean).join(' · ') ||
      parsed.rawTexts[0] ||
      t.ductLeaderTagBadge;
    const calloutInfoText =
      parsed.info?.trim() ||
      (parsed.rawTexts.length > 0 ? parsed.rawTexts.join(' · ') : summaryText);

    const segPatch: Partial<DuctSegmentSpec> = {
      ...(parsed.name ? { name: parsed.name } : {}),
      ...(parsed.shape ? { shape: parsed.shape } : {}),
      ...(parsed.widthMm ? { widthMm: parsed.widthMm } : {}),
      ...(parsed.heightMm ? { heightMm: parsed.heightMm } : {}),
      ...(parsed.diameterMm ? { diameterMm: parsed.diameterMm } : {}),
      ...(parsed.elevationMm !== undefined ? { elevationMm: parsed.elevationMm } : {}),
      ...(parsed.elevationRef ? { elevationRef: parsed.elevationRef } : {}),
      ...(parsed.cfm !== undefined ? { cfm: parsed.cfm } : {}),
      ...(calloutInfoText ? { info: calloutInfoText } : {}),
      ...(resolvedLink ? { leaderLink: resolvedLink } : {}),
      source: sourceUsed,
    };

    if (targetAction.kind === 'MEASUREMENT_SEGMENT' && targetItem) {
      const cal = calibrations[targetItem.pageIndex];
      const itemAspect =
        (cal?.pageWidthPx ?? renderedPage.width) /
        Math.max(1, cal?.pageHeightPx ?? renderedPage.height);
      const next = updateDuctMeasurementSegment(targetItem, targetAction.segIdx, segPatch, {
        language,
        calibration: cal,
        aspectRatio: itemAspect,
      });
      if (parsed.system && (!targetItem.ductMeta?.system || targetItem.ductMeta.system === 'OTHER')) {
        next.ductMeta = { ...next.ductMeta, system: parsed.system };
      }
      handleUpdateDuctMeasurement(targetItem.id, { ...next, pushUndo: true });
      if (target.returnToDrawer === 'QUANTITIES') {
        setIsQuantitiesOpen(true);
      } else if (target.returnToDrawer === 'DUCT_ORDER') {
        setIsDuctOrderOpen(true);
      }
      showToast(t.ductPickLeaderAppliedToast(summaryText));
    } else if (targetAction.kind === 'DRAFT_SEGMENT') {
      const targetSegIdx = targetAction.segIdx;
      handleUpdateDuctSegmentSpec(targetSegIdx, segPatch);
      if (editingDuctMeasurement && focusedDuctSegmentIndex === null) {
        setFocusedDuctSegmentIndex(targetSegIdx);
      }
      if (targetSegIdx >= activeDuctPoints.length - 2 && !editingDuctMeasurement) {
        setActiveDuctZone((prev) =>
          applyCalloutToActiveDuctZone(
            prev,
            {
              shape: parsed.shape,
              widthMm: parsed.widthMm,
              heightMm: parsed.heightMm,
              diameterMm: parsed.diameterMm,
              elevationMm: parsed.elevationMm,
              elevationRef: parsed.elevationRef,
              cfm: parsed.cfm,
              name: parsed.name,
              info: calloutInfoText,
            },
            {
              markOverridden: true,
              source: sourceUsed,
              leaderLink: resolvedLink,
            }
          )
        );
      }
      showToast(t.ductPickLeaderAppliedToast(summaryText));
    } else if (targetAction.kind === 'FORWARD_ACTIVE_ZONE') {
      setActiveDuctZone((prev) =>
        applyCalloutToActiveDuctZone(
          prev,
          {
            shape: parsed.shape,
            widthMm: parsed.widthMm,
            heightMm: parsed.heightMm,
            diameterMm: parsed.diameterMm,
            elevationMm: parsed.elevationMm,
            elevationRef: parsed.elevationRef,
            cfm: parsed.cfm,
            name: parsed.name,
            info: calloutInfoText,
          },
          {
            markOverridden: true,
            source: sourceUsed,
            leaderLink: resolvedLink,
          }
        )
      );
      showToast(t.ductPickLeaderAppliedForwardToast(activeDuctPoints.length, summaryText));
    } else {
      if (parsed.shape) {
        setDuctShapeManuallyLocked(false);
      }
      if (parsed.system && parsed.system !== 'OTHER') {
        setDuctSystemManuallySet(true);
      }

      const nextShape = parsed.shape ?? ductDraftMeta.shape;
      const nextIsRound = nextShape === 'ROUND' || nextShape === 'FLEX';
      const hasStructuredSpec = Boolean(
        parsed.widthMm ||
          parsed.heightMm ||
          parsed.diameterMm ||
          parsed.elevationMm !== undefined ||
          parsed.cfm !== undefined ||
          parsed.name
      );
      const nextDraftState: SmartDuctDraftMetaState = {
        ...ductDraftMeta,
        shape: nextShape,
        ...(parsed.system && parsed.system !== 'OTHER' ? { system: parsed.system } : {}),
        ...(parsed.widthMm
          ? { widthMm: String(parsed.widthMm), diameterMm: '' }
          : nextIsRound
            ? { widthMm: '', heightMm: '' }
            : {}),
        ...(parsed.heightMm ? { heightMm: String(parsed.heightMm) } : {}),
        ...(parsed.diameterMm
          ? { diameterMm: String(parsed.diameterMm), widthMm: '', heightMm: '' }
          : !nextIsRound && parsed.widthMm
            ? { diameterMm: '' }
            : {}),
        ...(parsed.elevationMm !== undefined
          ? { elevationMm: String(parsed.elevationMm) }
          : {}),
        ...(parsed.elevationRef ? { elevationRef: parsed.elevationRef } : {}),
        ...(parsed.cfm !== undefined ? { cfm: String(parsed.cfm) } : {}),
        ...(parsed.name ? { mainLineName: parsed.name } : {}),
        ...(!hasStructuredSpec && parsed.info ? { notes: parsed.info } : {}),
        ...(parsed.widthMm || parsed.diameterMm
          ? { sizeTagSource: sourceUsed === 'AI' ? 'AI' : 'AUTO_TEXT' }
          : {}),
      };

      setDuctDraftMeta(nextDraftState);
      setActiveDuctZone((prev) =>
        applyCalloutToActiveDuctZone(
          prev,
          {
            shape: nextShape,
            widthMm: parsed.widthMm,
            heightMm: parsed.heightMm,
            diameterMm: parsed.diameterMm,
            elevationMm: parsed.elevationMm,
            elevationRef: parsed.elevationRef,
            cfm: parsed.cfm,
            name: parsed.name,
            info: calloutInfoText,
          },
          {
            markOverridden: false,
            source: sourceUsed,
            leaderLink: resolvedLink,
          }
        )
      );
      showToast(t.ductPickLeaderAppliedToast(summaryText));
    }

    if (parsed.cfm !== undefined || parsed.lps !== undefined) {
      const isLsSource =
        (parsed.matchedCfmTag &&
          /\b(?:L\s*[\/.\\]\s*S(?:EC)?|LPS|LS|M[³3]\s*\/\s*S|CMS)\b/i.test(
            parsed.matchedCfmTag
          )) ||
        (parsed.lps !== undefined && parsed.cfm === undefined);
      setDuctFlowUnitSignal((prev) => ({
        unit: isLsSource ? 'LS' : 'CFM',
        lps: parsed.lps,
        seq: (prev?.seq ?? 0) + 1,
      }));
    }

    setActiveLeaderTether(resolvedLink ?? null);
    if (!keepMode) {
      setDuctLeaderPickTarget(null);
    }
  };

  const handlePickLeaderTagAtPoint = async (clickPt: NormalizedPoint, keepMode = false) => {
    if (!renderedPage || !ductLeaderPickTarget) return;
    const target = ductLeaderPickTarget;
    const targetItem =
      target.mode === 'MEASUREMENT_SEGMENT' && target.itemId
        ? measurements.find((m) => m.id === target.itemId)
        : undefined;
    const ductPointsForLink = getLeaderPickContext(target, targetItem);
    const pool =
      renderedPage.vectorSegments.length > 0
        ? renderedPage.vectorSegments
        : getFastRecognitionPool(clickPt);
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);

    const res = readDuctTagOrLeaderAtClick({
      clickPoint: clickPt,
      ductPoints: ductPointsForLink,
      segments: pool,
      textAnnotations: cadTextAnnotationsList,
      layers: dwgLayers,
      hiddenLayerIndices,
      spatialIndex: pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined,
      aspectRatio: aspect,
    });

    let parsed: ParsedHvacCalloutInfo = res.parsed;
    let resolvedLink: DuctLeaderTagLink | undefined = res.leaderLink;
    let sourceUsed: 'CAD' | 'AI' = 'CAD';

    if (!hasNumericDuctSpec(parsed) && res.needsAiFallback) {
      setIsAiReadingLeader(true);
      try {
        const centerPt = res.suggestedCropCenter ?? clickPt;
        const halfSpan = 0.048;
        const roi: NormalizedRect = {
          x: Math.max(0, Math.min(1 - halfSpan * 2, centerPt.x - halfSpan)),
          y: Math.max(0, Math.min(1 - halfSpan * 2, centerPt.y - halfSpan)),
          w: Math.min(1, halfSpan * 2),
          h: Math.min(1, halfSpan * 2),
        };
        const aiParsed = await runAiCalloutOcr({
          roi,
          crosshairCenterNorm: centerPt,
          isBoxSelection: false,
          contextHint: res.leaderLink?.rawTagText,
        });
        if (aiParsed?.found) {
          sourceUsed = 'AI';
          parsed = {
            ...parsed,
            ...aiParsed,
            found: true,
          };
          if (resolvedLink) {
            resolvedLink = {
              ...resolvedLink,
              tagAnchor: centerPt,
              ...(aiParsed.info ? { rawTagText: aiParsed.info } : {}),
            };
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : t.ductPickLeaderNoTagToast;
        showToast(msg);
      } finally {
        setIsAiReadingLeader(false);
      }
    }

    applyParsedCalloutToDuctTool({
      parsed,
      resolvedLink,
      sourceUsed,
      target,
      targetItem,
      anchorPoint: resolvedLink?.ductAttachPoint ?? clickPt,
      keepMode,
    });
  };

  const handlePickLeaderTagInBox = async (boxRect: NormalizedRect, keepMode = false) => {
    if (!renderedPage || !ductLeaderPickTarget) return;
    const target = ductLeaderPickTarget;
    const targetItem =
      target.mode === 'MEASUREMENT_SEGMENT' && target.itemId
        ? measurements.find((m) => m.id === target.itemId)
        : undefined;
    const ductPointsForLink = getLeaderPickContext(target, targetItem);
    const boxCenter: NormalizedPoint = {
      x: boxRect.x + boxRect.w * 0.5,
      y: boxRect.y + boxRect.h * 0.5,
    };
    const pool =
      renderedPage.vectorSegments.length > 0
        ? renderedPage.vectorSegments
        : getFastRecognitionPool(boxCenter);
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);

    const boxAnnotations =
      activeDwgScene?.texts &&
      activeDwgScene.texts.length > cadTextAnnotationsList.length &&
      activeDwgScene.paddedBounds
        ? extractNormalizedAnnotationsInRectFromDwgTexts(
            activeDwgScene.texts,
            activeDwgScene.paddedBounds,
            boxRect
          )
        : cadTextAnnotationsList;

    const res = readDuctTagInBox({
      boxRect,
      ductPoints: ductPointsForLink,
      segments: pool,
      textAnnotations: boxAnnotations,
      layers: dwgLayers,
      hiddenLayerIndices,
      spatialIndex: pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined,
      aspectRatio: aspect,
    });

    let parsed: ParsedHvacCalloutInfo = res.parsed;
    let resolvedLink: DuctLeaderTagLink | undefined = res.leaderLink;
    let sourceUsed: 'CAD' | 'AI' = 'CAD';

    if (!hasNumericDuctSpec(parsed) && res.needsAiFallback) {
      setIsAiReadingLeader(true);
      try {
        const cropPlan = computeBoxOcrCropPlan(
          boxRect,
          renderedPage.width,
          renderedPage.height,
          true
        );
        const aiParsed = await runAiCalloutOcr({
          roi: cropPlan.roi,
          highlightBoxNorm: boxRect,
          crosshairCenterNorm: boxCenter,
          isBoxSelection: true,
        });
        if (aiParsed?.found) {
          sourceUsed = 'AI';
          parsed = {
            ...aiParsed,
            found: true,
          };
          if (resolvedLink) {
            resolvedLink = {
              ...resolvedLink,
              tagAnchor: boxCenter,
              ...(aiParsed.info ? { rawTagText: aiParsed.info } : {}),
            };
          }
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : t.ductPickLeaderNoTagToast;
        showToast(msg);
      } finally {
        setIsAiReadingLeader(false);
      }
    }

    applyParsedCalloutToDuctTool({
      parsed,
      resolvedLink,
      sourceUsed,
      target,
      targetItem,
      anchorPoint: resolvedLink?.ductAttachPoint ?? boxCenter,
      keepMode,
    });
  };

  return {
    handleAiSnapDucts,
    applyCadRefineToActiveDuctRun,
    handleAutoAlignDuctRun,
    handleAiReadFocusedDuctRun,
    handleCadFillSegment,
    applyParsedCalloutToDuctTool,
    handlePickLeaderTagAtPoint,
    handlePickLeaderTagInBox,
  };
}
