import React, { useCallback, useRef, useState } from 'react';
import {
  AiBlueprintAnalysis,
  AiDetectedDimension,
  AiRecognizedFittingItem,
  AiRecognizedShapeItem,
  AiRecognizedShapesResponse,
  AiSelectLineCandidate,
  AiSelectLineResult,
  AiSuggestedScale,
  AppLanguage,
  CadDetectedShape,
  CadLayerInfo,
  CadTraceHypothesis,
  DetectedDuctFitting,
  HvacSystemCategory,
  InspectedVectorTarget,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PdfVectorSegment,
  RenderedPage,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import { resolveAiSelectedCandidate } from '../../utils/aiLineSelection';
import {
  buildEnhancedAiSelectionCandidates,
  mergeAiFittingsIntoSchedule,
  refineAiRecognizedShapes,
} from '../../utils/aiGeometrySnapper';
import { DwgScene, renderDwgSceneToCanvas } from '../../utils/dwgEngine';
import type { LoadedDocument } from '../../utils/pdfEngine';
import { collectTraceSegments, traceDisjointedPolyline } from '../../utils/tracePathEngine';
import {
  buildInspectedTargetFromAiTraceHypothesis,
  buildMeasurementsFromAiDimensions,
  buildMeasurementsFromAiScannedShapes,
  computeAiCropDimensions,
  computeAiTapOrViewportRoi,
  computeAiTraceHypothesesBoundsRoi,
  sanitizeAiBlueprintAnalysis,
} from './aiHelpers';

export interface UseAiToolsControllerOptions {
  projectId: string;
  currentPageIndex: number;
  language: AppLanguage;
  doc: LoadedDocument | null;
  renderedPage: RenderedPage | null;
  activeDwgScene: DwgScene | null | undefined;
  dwgLayers: CadLayerInfo[];
  hiddenLayerIndices: Set<number>;
  cadDarkMode: boolean;
  cadLineWeight: number;
  viewportSize: { width: number; height: number };
  zoom: number;
  liveTransformRef: React.MutableRefObject<{ zoom: number; panX: number; panY: number }>;
  applyScaleToAllPages: boolean;
  preferredStrokeColor: string;
  preferredStrokeWidth: number;
  ductSystemFilter: HvacSystemCategory | 'ALL';
  aiRecognizedFittings: DetectedDuctFitting[];
  setAiRecognizedFittings: React.Dispatch<React.SetStateAction<DetectedDuctFitting[]>>;
  setIsAiScanningFittings: React.Dispatch<React.SetStateAction<boolean>>;
  setAiDuctError: React.Dispatch<React.SetStateAction<string | null>>;
  setMeasurements: React.Dispatch<React.SetStateAction<MeasurementItem[]>>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  setIsScaleSelected: React.Dispatch<React.SetStateAction<boolean>>;
  setHighlightedEdgeIndex: React.Dispatch<React.SetStateAction<number | null>>;
  setInspectedTarget: React.Dispatch<React.SetStateAction<InspectedVectorTarget | null>>;
  setIsQuantitiesOpen: React.Dispatch<React.SetStateAction<boolean>>;
  applyScaleValues: (
    p1: NormalizedPoint,
    p2: NormalizedPoint,
    realLen: number,
    unit: MeasurementUnit,
    applyAll: boolean
  ) => void;
  commitDistance: (p1: NormalizedPoint, p2: NormalizedPoint, customLabel?: string) => void;
  pushUndoSnapshot: () => void;
  showToast: (msg: string) => void;
}

export function useAiToolsController({
  projectId,
  currentPageIndex,
  language,
  doc,
  renderedPage,
  activeDwgScene,
  dwgLayers,
  hiddenLayerIndices,
  cadDarkMode,
  cadLineWeight,
  viewportSize,
  zoom,
  liveTransformRef,
  applyScaleToAllPages,
  preferredStrokeColor,
  preferredStrokeWidth,
  ductSystemFilter,
  aiRecognizedFittings,
  setAiRecognizedFittings,
  setIsAiScanningFittings,
  setAiDuctError,
  setMeasurements,
  setSelectedId,
  setIsScaleSelected,
  setHighlightedEdgeIndex,
  setInspectedTarget,
  setIsQuantitiesOpen,
  applyScaleValues,
  commitDistance,
  pushUndoSnapshot,
  showToast,
}: UseAiToolsControllerOptions) {
  const t = TRANSLATIONS[language];

  const [isAiPanelOpen, setIsAiPanelOpen] = useState(false);
  const [isAiScanning, setIsAiScanning] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiAnalysis, setAiAnalysis] = useState<AiBlueprintAnalysis | null>(null);

  const [isAiSelectOpen, setIsAiSelectOpen] = useState(false);
  const [aiSelectPrompt, setAiSelectPrompt] = useState('');
  const [isAiTapMode, setIsAiTapMode] = useState(false);
  const [isAiTraceMode, setIsAiTraceMode] = useState(false);
  const [isAiSelecting, setIsAiSelecting] = useState(false);
  const [aiSelectError, setAiSelectError] = useState<string | null>(null);
  const [aiSelectResult, setAiSelectResult] = useState<AiSelectLineResult | null>(null);
  const [aiSelectCandidates, setAiSelectCandidates] = useState<AiSelectLineCandidate[]>([]);
  const [aiTraceHypotheses, setAiTraceHypotheses] = useState<CadTraceHypothesis[]>([]);
  const [aiAltCursor, setAiAltCursor] = useState(0);
  const traceSeqRef = useRef(0);

  const [isAiViewScanning, setIsAiViewScanning] = useState(false);
  const [aiScannedShapes, setAiScannedShapes] = useState<AiRecognizedShapeItem[]>([]);
  const [aiScannedSummary, setAiScannedSummary] = useState<string | null>(null);

  const resetAiPageState = useCallback(() => {
    setAiAnalysis(null);
    setAiError(null);
  }, []);

  const resetAiSelectionOnPageChange = useCallback(() => {
    setAiSelectResult(null);
    setAiSelectError(null);
    setIsAiTapMode(false);
  }, []);

  const cancelAiSelectBack = useCallback(() => {
    traceSeqRef.current++;
    setIsAiSelectOpen(false);
    setIsAiTapMode(false);
    setIsAiTraceMode(false);
  }, []);

  const dismissAllAiOverlays = useCallback(() => {
    setIsAiPanelOpen(false);
    setIsAiSelectOpen(false);
    setIsAiTapMode(false);
    setIsAiTraceMode(false);
    setAiScannedShapes([]);
    setAiScannedSummary(null);
  }, []);

  const renderRoiCropCanvas = useCallback(
    (roi: NormalizedRect, cropW: number, cropH: number): HTMLCanvasElement => {
      if (!renderedPage) {
        throw new Error('Rendered page unavailable');
      }
      if (doc?.sourceType === 'DWG' && activeDwgScene) {
        return renderDwgSceneToCanvas(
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
      }
      const snapCanvas = document.createElement('canvas');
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
      return snapCanvas;
    },
    [renderedPage, doc?.sourceType, activeDwgScene, cadDarkMode, cadLineWeight, hiddenLayerIndices]
  );

  // Hybrid Local PDF + Server-Side Gemini AI Blueprint Scan
  const handleRunAiScan = useCallback(async () => {
    if (!renderedPage) return;
    setIsAiPanelOpen(true);
    setIsAiScanning(true);
    setAiError(null);

    try {
      const maxDim = 1600;
      const ratio = Math.min(1, maxDim / Math.max(renderedPage.width, renderedPage.height));
      const snapCanvas = document.createElement('canvas');
      snapCanvas.width = Math.max(1, Math.round(renderedPage.width * ratio));
      snapCanvas.height = Math.max(1, Math.round(renderedPage.height * ratio));
      const sctx = snapCanvas.getContext('2d');
      if (!sctx) throw new Error('Canvas encoding unavailable');
      sctx.drawImage(renderedPage.canvas, 0, 0, snapCanvas.width, snapCanvas.height);

      const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
      const imageBase64 = dataUrl.split(',')[1] || '';

      const resp = await fetch('/api/ai/analyze-blueprint', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          pdfTextHints: renderedPage.textHints.map((h) => ({
            text: h.text,
            x: h.x,
            y: h.y,
          })),
          vectorCandidates: renderedPage.vectorSegments.slice(0, 35),
          language,
        }),
      });

      const payload = await resp.json();
      if (!resp.ok) {
        throw new Error(payload?.error || `HTTP ${resp.status}`);
      }

      setAiAnalysis(sanitizeAiBlueprintAnalysis(payload));
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI analysis failed');
    } finally {
      setIsAiScanning(false);
    }
  }, [renderedPage, language]);

  const handleApplyAiScale = useCallback(
    (scale: AiSuggestedScale) => {
      applyScaleValues(scale.p1, scale.p2, scale.length, scale.unit, applyScaleToAllPages);
      showToast(t.aiAppliedNotice);
    },
    [applyScaleValues, applyScaleToAllPages, showToast, t.aiAppliedNotice]
  );

  const handleAddAiDimension = useCallback(
    (dim: AiDetectedDimension) => {
      commitDistance(dim.p1, dim.p2, dim.label);
    },
    [commitDistance]
  );

  const handleAddAllAiDimensions = useCallback(
    (dims: AiDetectedDimension[]) => {
      if (dims.length === 0) return;
      pushUndoSnapshot();
      const additions = buildMeasurementsFromAiDimensions(
        dims,
        projectId,
        currentPageIndex,
        preferredStrokeColor,
        preferredStrokeWidth
      );
      setMeasurements((prev) => [...prev, ...additions]);
    },
    [
      pushUndoSnapshot,
      projectId,
      currentPageIndex,
      preferredStrokeColor,
      preferredStrokeWidth,
      setMeasurements,
    ]
  );

  const handleInspectShape = useCallback(
    (shape: CadDetectedShape) => {
      setSelectedId(null);
      setIsScaleSelected(false);
      setHighlightedEdgeIndex(null);
      setInspectedTarget({
        id: shape.id,
        sourceKind: shape.sourceKind ?? (shape.closed ? 'POLYGON' : 'POLYLINE'),
        closed: shape.closed,
        points: shape.points,
        layerIndex: shape.layerIndex,
      });
    },
    [setSelectedId, setIsScaleSelected, setHighlightedEdgeIndex, setInspectedTarget]
  );

  const handleInspectSegment = useCallback(
    (seg: PdfVectorSegment) => {
      setSelectedId(null);
      setIsScaleSelected(false);
      setHighlightedEdgeIndex(null);
      setInspectedTarget({
        id: `seg:${seg.p1.x.toFixed(4)},${seg.p1.y.toFixed(4)}`,
        sourceKind: 'SEGMENT',
        closed: false,
        points: [seg.p1, seg.p2],
        layerIndex: seg.layerIndex,
      });
    },
    [setSelectedId, setIsScaleSelected, setHighlightedEdgeIndex, setInspectedTarget]
  );

  const handleRunAiLineSelection = useCallback(
    async (tapNorm?: NormalizedPoint | null) => {
      if (!renderedPage) return;
      setIsAiSelectOpen(true);
      setIsAiSelecting(true);
      setAiSelectError(null);

      try {
        const roi = computeAiTapOrViewportRoi({
          tapNorm,
          renderedWidth: renderedPage.width,
          renderedHeight: renderedPage.height,
          viewportWidth: viewportSize.width,
          viewportHeight: viewportSize.height,
          zoom,
          transform: liveTransformRef.current,
        });
        const { cropW, cropH } = computeAiCropDimensions(
          roi,
          renderedPage.width,
          renderedPage.height
        );

        const snapCanvas = renderRoiCropCanvas(roi, cropW, cropH);

        if (tapNorm) {
          const sctx = snapCanvas.getContext('2d');
          if (sctx) {
            const tx = ((tapNorm.x - roi.x) / Math.max(1e-6, roi.w)) * cropW;
            const ty = ((tapNorm.y - roi.y) / Math.max(1e-6, roi.h)) * cropH;
            sctx.save();
            sctx.strokeStyle = '#00E5FF';
            sctx.lineWidth = 2.5;
            sctx.beginPath();
            sctx.arc(tx, ty, 16, 0, Math.PI * 2);
            sctx.moveTo(tx - 24, ty);
            sctx.lineTo(tx + 24, ty);
            sctx.moveTo(tx, ty - 24);
            sctx.lineTo(tx, ty + 24);
            sctx.stroke();
            sctx.restore();
          }
        }

        const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
        const imageBase64 = dataUrl.split(',')[1] || '';

        const aspect = renderedPage.width / Math.max(1, renderedPage.height);
        const candidates = buildEnhancedAiSelectionCandidates({
          vectorShapes: renderedPage.vectorShapes,
          vectorSegments: renderedPage.vectorSegments,
          layers: dwgLayers,
          hiddenLayerIndices,
          spatialIndex: renderedPage.spatialIndex,
          tapNorm,
          cropRoi: roi,
          aspectRatio: aspect,
          maxCandidates: 32,
        });

        const nearbyHints = renderedPage.textHints
          .filter(
            (h) =>
              h.x >= roi.x && h.x <= roi.x + roi.w && h.y >= roi.y && h.y <= roi.y + roi.h
          )
          .slice(0, 24);

        const resp = await fetch('/api/ai/select-line', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            mimeType: 'image/jpeg',
            prompt: aiSelectPrompt,
            tapNorm: tapNorm ?? null,
            cropRoi: roi,
            candidates,
            textHints: nearbyHints,
            language,
          }),
        });

        const payload = await resp.json();
        if (!resp.ok) {
          throw new Error(payload?.error || `HTTP ${resp.status}`);
        }

        const resolved = resolveAiSelectedCandidate(
          payload,
          candidates,
          renderedPage.vectorShapes,
          renderedPage.vectorSegments,
          aspect
        );
        if (!resolved) {
          setAiSelectResult(null);
          setAiSelectError(t.aiSelectNoMatch);
          return;
        }

        setAiTraceHypotheses([]);
        setAiSelectCandidates(candidates);
        setAiAltCursor(0);
        setAiSelectResult(resolved);
        setIsAiTapMode(false);
        setSelectedId(null);
        setIsScaleSelected(false);
        setHighlightedEdgeIndex(null);
        setInspectedTarget({
          id: resolved.matchedCandidateId,
          sourceKind: resolved.sourceKind,
          closed: resolved.closed,
          points: resolved.points,
          layerIndex: resolved.layerIndex,
          aiReason: resolved.reason,
          aiConfidence: resolved.confidence,
        });
      } catch (err) {
        setAiSelectError(err instanceof Error ? err.message : 'AI selection failed');
      } finally {
        setIsAiSelecting(false);
      }
    },
    [
      renderedPage,
      viewportSize.width,
      viewportSize.height,
      zoom,
      liveTransformRef,
      renderRoiCropCanvas,
      dwgLayers,
      hiddenLayerIndices,
      aiSelectPrompt,
      language,
      t.aiSelectNoMatch,
      setSelectedId,
      setIsScaleSelected,
      setHighlightedEdgeIndex,
      setInspectedTarget,
    ]
  );

  const handleAiScanViewShapes = useCallback(
    async (mode: 'ALL' | 'SHAPES' | 'FITTINGS' = 'ALL') => {
      if (!renderedPage) return;
      if (mode === 'FITTINGS') {
        setIsAiScanningFittings(true);
        setAiDuctError(null);
      } else {
        setIsAiSelectOpen(true);
        setIsAiViewScanning(true);
        setAiSelectError(null);
      }

      try {
        const roi = computeAiTapOrViewportRoi({
          tapNorm: null,
          renderedWidth: renderedPage.width,
          renderedHeight: renderedPage.height,
          viewportWidth: viewportSize.width,
          viewportHeight: viewportSize.height,
          zoom,
          transform: liveTransformRef.current,
        });
        const { cropW, cropH } = computeAiCropDimensions(
          roi,
          renderedPage.width,
          renderedPage.height
        );

        const snapCanvas = renderRoiCropCanvas(roi, cropW, cropH);
        const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
        const imageBase64 = dataUrl.split(',')[1] || '';
        const aspect = renderedPage.width / Math.max(1, renderedPage.height);

        const nearbyHints = renderedPage.textHints
          .filter(
            (h) =>
              h.x >= roi.x && h.x <= roi.x + roi.w && h.y >= roi.y && h.y <= roi.y + roi.h
          )
          .slice(0, 50);

        const visibleLayerNames = dwgLayers
          .filter((l) => !hiddenLayerIndices.has(l.index))
          .map((l) => l.name)
          .slice(0, 30);

        const resp = await fetch('/api/ai/recognize-shapes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            mimeType: 'image/jpeg',
            cropRoi: roi,
            textHints: nearbyHints,
            layerNames: visibleLayerNames,
            focusPrompt: aiSelectPrompt,
            mode,
            language,
          }),
        });

        const payload = (await resp.json()) as AiRecognizedShapesResponse & { error?: string };
        if (!resp.ok) {
          throw new Error(payload?.error || `HTTP ${resp.status}`);
        }

        if (mode !== 'FITTINGS') {
          const refined = refineAiRecognizedShapes(
            Array.isArray(payload.shapes) ? payload.shapes : [],
            renderedPage.vectorSegments,
            {
              aspectRatio: aspect,
              hiddenLayerIndices,
              spatialIndex: renderedPage.spatialIndex,
            }
          );
          setAiScannedShapes(refined);
          setAiScannedSummary(payload.summary || null);
        }

        if (mode !== 'SHAPES' && Array.isArray(payload.fittings) && payload.fittings.length > 0) {
          const mergedSchedule = mergeAiFittingsIntoSchedule(
            { fittings: aiRecognizedFittings, groups: [], totalCount: aiRecognizedFittings.length },
            payload.fittings as AiRecognizedFittingItem[],
            {
              layers: dwgLayers,
              aspectRatio: aspect,
              language,
              systemFilter: ductSystemFilter,
            }
          );
          setAiRecognizedFittings(mergedSchedule.fittings);
          if (mode === 'FITTINGS') {
            showToast(t.aiFittingsFoundNotice(payload.fittings.length));
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'AI view scan failed';
        if (mode === 'FITTINGS') {
          setAiDuctError(msg);
        } else {
          setAiSelectError(msg);
        }
      } finally {
        setIsAiViewScanning(false);
        setIsAiScanningFittings(false);
      }
    },
    [
      renderedPage,
      viewportSize.width,
      viewportSize.height,
      zoom,
      liveTransformRef,
      renderRoiCropCanvas,
      dwgLayers,
      hiddenLayerIndices,
      aiSelectPrompt,
      language,
      aiRecognizedFittings,
      ductSystemFilter,
      showToast,
      t,
      setIsAiScanningFittings,
      setAiDuctError,
      setAiRecognizedFittings,
    ]
  );

  const handleInspectAiScannedShape = useCallback(
    (shape: AiRecognizedShapeItem) => {
      setSelectedId(null);
      setIsScaleSelected(false);
      setHighlightedEdgeIndex(null);
      setInspectedTarget({
        id: shape.id,
        title: shape.label,
        sourceKind: shape.closed ? 'POLYGON' : shape.points.length > 2 ? 'POLYLINE' : 'SEGMENT',
        closed: shape.closed,
        points: shape.points,
        layerIndex: shape.layerIndex,
        aiReason: shape.label,
        aiConfidence: shape.confidence,
      });
    },
    [setSelectedId, setIsScaleSelected, setHighlightedEdgeIndex, setInspectedTarget]
  );

  const handleAddAllAiScannedShapes = useCallback(() => {
    if (aiScannedShapes.length === 0) return;
    pushUndoSnapshot();
    const added = buildMeasurementsFromAiScannedShapes(
      aiScannedShapes,
      projectId,
      currentPageIndex,
      preferredStrokeWidth
    );
    if (added.length > 0) {
      setMeasurements((prev) => [...prev, ...added]);
      setSelectedId(added[added.length - 1].id);
      setIsQuantitiesOpen(true);
      showToast(t.aiScanViewMatches(added.length));
    }
  }, [
    aiScannedShapes,
    pushUndoSnapshot,
    projectId,
    currentPageIndex,
    preferredStrokeWidth,
    setMeasurements,
    setSelectedId,
    setIsQuantitiesOpen,
    showToast,
    t,
  ]);

  const handleRunAiTracePath = useCallback(
    async (tapNorm: NormalizedPoint) => {
      if (!renderedPage) return;
      setIsAiSelectOpen(true);
      setAiSelectError(null);

      const segs = collectTraceSegments({
        vectorSegments: renderedPage.vectorSegments,
        hiddenLayerIndices,
        gpuLineCoords: activeDwgScene?.gpuLineCoords,
        gpuLineLayers: activeDwgScene?.gpuLineLayers,
        gpuLineVertexCount: activeDwgScene?.gpuLineVertexCount,
        seedNorm: tapNorm,
        localRadiusNorm: 0.45,
      });

      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const traceRes = traceDisjointedPolyline(tapNorm, aspect, segs);
      if (!traceRes) {
        setAiSelectResult(null);
        setAiTraceHypotheses([]);
        setAiSelectError(t.aiSelectNoMatch);
        return;
      }

      const reqSeq = ++traceSeqRef.current;
      const primary = traceRes.primaryHypothesis;
      const others = traceRes.hypotheses.slice(1);
      const sourceKind = primary.closed ? 'POLYGON' : 'POLYLINE';

      setAiTraceHypotheses(traceRes.hypotheses);
      setAiAltCursor(0);
      setSelectedId(null);
      setIsScaleSelected(false);
      setHighlightedEdgeIndex(null);

      const instantResult: AiSelectLineResult = {
        matchedCandidateId: primary.id,
        alternatives: others.map((h) => ({
          candidateId: h.id,
          reason: h.label,
          confidence: h.score,
        })),
        points: primary.points,
        closed: primary.closed,
        sourceKind,
        layerIndex: primary.layerIndex,
        confidence: primary.score,
        reason: t.aiTraceVerifying,
        bridgedGaps: primary.bridgedGaps,
        isTraceResult: true,
        matchedSegmentsCount: primary.matchedSegmentsCount,
        traceVerifying: true,
        traceVerified: false,
      };
      setAiSelectResult(instantResult);
      setInspectedTarget({
        id: primary.id,
        title: t.aiTracePathBtn,
        sourceKind,
        closed: primary.closed,
        points: primary.points,
        layerIndex: primary.layerIndex,
        aiReason: t.aiTraceVerifying,
        aiConfidence: primary.score,
        bridgedGaps: primary.bridgedGaps,
        isTraceResult: true,
        matchedSegmentsCount: primary.matchedSegmentsCount,
        traceVerifying: true,
        traceVerified: false,
      });

      // Build bounding crop covering all hypotheses + tap point for async Gemini vision verification
      try {
        const roi = computeAiTraceHypothesesBoundsRoi(tapNorm, traceRes.hypotheses);
        const { cropW, cropH } = computeAiCropDimensions(
          roi,
          renderedPage.width,
          renderedPage.height
        );

        const snapCanvas = renderRoiCropCanvas(roi, cropW, cropH);

        // Draw color-coded pathfinder hypotheses & bridged gaps directly on crop so AI can visually verify
        const sctx = snapCanvas.getContext('2d');
        if (sctx) {
          const toCx = (nx: number) => ((nx - roi.x) / Math.max(1e-6, roi.w)) * cropW;
          const toCy = (ny: number) => ((ny - roi.y) / Math.max(1e-6, roi.h)) * cropH;
          const palette = ['#00E5FF', '#A78BFA', '#34D399'];

          traceRes.hypotheses.slice(0, 3).forEach((hyp, idx) => {
            if (hyp.points.length < 2) return;
            sctx.save();
            sctx.strokeStyle = palette[idx % palette.length];
            sctx.lineWidth = idx === 0 ? 3.2 : 2;
            if (idx > 0) sctx.setLineDash([7, 5]);
            sctx.beginPath();
            sctx.moveTo(toCx(hyp.points[0].x), toCy(hyp.points[0].y));
            for (let k = 1; k < hyp.points.length; k++) {
              sctx.lineTo(toCx(hyp.points[k].x), toCy(hyp.points[k].y));
            }
            if (hyp.closed) sctx.closePath();
            sctx.stroke();
            sctx.restore();
          });

          for (const gap of primary.bridgedGaps) {
            sctx.save();
            sctx.strokeStyle = '#F59E0B';
            sctx.lineWidth = 3;
            sctx.setLineDash([5, 4]);
            sctx.beginPath();
            sctx.moveTo(toCx(gap.p1.x), toCy(gap.p1.y));
            sctx.lineTo(toCx(gap.p2.x), toCy(gap.p2.y));
            sctx.stroke();
            sctx.restore();
          }

          const tx = toCx(tapNorm.x);
          const ty = toCy(tapNorm.y);
          sctx.save();
          sctx.strokeStyle = '#00E5FF';
          sctx.lineWidth = 2.5;
          sctx.beginPath();
          sctx.arc(tx, ty, 14, 0, Math.PI * 2);
          sctx.moveTo(tx - 20, ty);
          sctx.lineTo(tx + 20, ty);
          sctx.moveTo(tx, ty - 20);
          sctx.lineTo(tx, ty + 20);
          sctx.stroke();
          sctx.restore();
        }

        const dataUrl = snapCanvas.toDataURL('image/jpeg', 0.88);
        const imageBase64 = dataUrl.split(',')[1] || '';

        const nearbyHints = renderedPage.textHints
          .filter(
            (h) =>
              h.x >= roi.x && h.x <= roi.x + roi.w && h.y >= roi.y && h.y <= roi.y + roi.h
          )
          .slice(0, 18);

        const resp = await fetch('/api/ai/verify-trace-path', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            imageBase64,
            mimeType: 'image/jpeg',
            tapNorm,
            cropRoi: roi,
            seedSegment: traceRes.seedSegment,
            hypotheses: traceRes.hypotheses,
            textHints: nearbyHints,
            language,
          }),
        });
        const payload = await resp.json();
        if (traceSeqRef.current !== reqSeq) return;
        if (!resp.ok) {
          throw new Error(payload?.error || `HTTP ${resp.status}`);
        }

        const verifiedId =
          typeof payload?.verifiedHypothesisId === 'string'
            ? payload.verifiedHypothesisId
            : primary.id;
        const chosenHyp = traceRes.hypotheses.find((h) => h.id === verifiedId) ?? primary;
        const finalClosed =
          typeof payload?.preferClosed === 'boolean' && chosenHyp.points.length >= 3
            ? payload.preferClosed
            : chosenHyp.closed;
        const finalSourceKind = finalClosed ? 'POLYGON' : 'POLYLINE';
        const finalConf =
          typeof payload?.confidence === 'number'
            ? Math.max(0.05, Math.min(1, payload.confidence))
            : chosenHyp.score;
        const finalReason =
          typeof payload?.reason === 'string' && payload.reason.trim()
            ? payload.reason.trim()
            : t.aiTraceVerified;
        const remainingAlts = traceRes.hypotheses
          .filter((h) => h.id !== chosenHyp.id)
          .map((h) => ({ candidateId: h.id, reason: h.label, confidence: h.score }));

        setAiAltCursor(0);
        setAiSelectResult({
          matchedCandidateId: chosenHyp.id,
          alternatives: remainingAlts,
          points: chosenHyp.points,
          closed: finalClosed,
          sourceKind: finalSourceKind,
          layerIndex: chosenHyp.layerIndex,
          confidence: finalConf,
          reason: finalReason,
          bridgedGaps: chosenHyp.bridgedGaps,
          isTraceResult: true,
          matchedSegmentsCount: chosenHyp.matchedSegmentsCount,
          traceVerifying: false,
          traceVerified: true,
        });
        setInspectedTarget((prev) =>
          prev && prev.isTraceResult
            ? {
                ...prev,
                id: chosenHyp.id,
                sourceKind: finalSourceKind,
                closed: finalClosed,
                points: chosenHyp.points,
                layerIndex: chosenHyp.layerIndex,
                aiReason: finalReason,
                aiConfidence: finalConf,
                bridgedGaps: chosenHyp.bridgedGaps,
                matchedSegmentsCount: chosenHyp.matchedSegmentsCount,
                traceVerifying: false,
                traceVerified: true,
              }
            : prev
        );
      } catch (err) {
        if (traceSeqRef.current !== reqSeq) return;
        setAiSelectError(err instanceof Error ? err.message : 'AI verification unavailable');
        setAiSelectResult((prev) =>
          prev && prev.isTraceResult
            ? { ...prev, traceVerifying: false, traceVerified: false, reason: t.aiTraceLocalOnly }
            : prev
        );
        setInspectedTarget((prev) =>
          prev && prev.isTraceResult
            ? { ...prev, traceVerifying: false, traceVerified: false, aiReason: t.aiTraceLocalOnly }
            : prev
        );
      }
    },
    [
      renderedPage,
      hiddenLayerIndices,
      activeDwgScene,
      renderRoiCropCanvas,
      language,
      t,
      setSelectedId,
      setIsScaleSelected,
      setHighlightedEdgeIndex,
      setInspectedTarget,
    ]
  );

  const handleCycleAiAlternative = useCallback(() => {
    if (!aiSelectResult || aiSelectResult.alternatives.length === 0 || !renderedPage) return;

    if (aiSelectResult.isTraceResult && aiTraceHypotheses.length > 1) {
      const nextIdx = (aiAltCursor + 1) % aiTraceHypotheses.length;
      const hyp = aiTraceHypotheses[nextIdx];
      if (!hyp) return;
      const kind = hyp.closed ? 'POLYGON' : 'POLYLINE';
      setAiAltCursor(nextIdx);
      setAiSelectResult((prev) =>
        prev
          ? {
              ...prev,
              matchedCandidateId: hyp.id,
              points: hyp.points,
              closed: hyp.closed,
              sourceKind: kind,
              layerIndex: hyp.layerIndex,
              bridgedGaps: hyp.bridgedGaps,
              matchedSegmentsCount: hyp.matchedSegmentsCount,
              confidence: hyp.score,
              reason: hyp.label,
            }
          : null
      );
      setInspectedTarget(
        buildInspectedTargetFromAiTraceHypothesis(
          hyp,
          t.aiTracePathBtn,
          Boolean(aiSelectResult.traceVerified)
        )
      );
      return;
    }

    const allIds = [
      aiSelectResult.matchedCandidateId,
      ...aiSelectResult.alternatives.map((a) => a.candidateId),
    ];
    const nextIdx = (aiAltCursor + 1) % allIds.length;
    const nextId = allIds[nextIdx];
    const cand = aiSelectCandidates.find((c) => c.candidateId === nextId);
    if (!cand) return;
    const fullShape = renderedPage.vectorShapes?.find((s) => `shape:${s.id}` === cand.candidateId);
    const pts = fullShape ? fullShape.points : cand.points;
    setAiAltCursor(nextIdx);
    const updated: AiSelectLineResult = {
      ...aiSelectResult,
      points: pts,
      closed: cand.closed,
      sourceKind: cand.sourceKind,
      layerIndex: cand.layerIndex,
    };
    setAiSelectResult(updated);
    setInspectedTarget({
      id: cand.candidateId,
      sourceKind: cand.sourceKind,
      closed: cand.closed,
      points: pts,
      layerIndex: cand.layerIndex,
      aiReason: aiSelectResult.reason,
      aiConfidence: aiSelectResult.confidence,
    });
  }, [
    aiSelectResult,
    aiAltCursor,
    aiSelectCandidates,
    aiTraceHypotheses,
    renderedPage,
    t.aiTracePathBtn,
    setInspectedTarget,
  ]);

  const handleToggleInspectedClosed = useCallback(() => {
    setInspectedTarget((prev) => {
      if (!prev || prev.points.length < 3) return prev;
      const nextClosed = !prev.closed;
      const nextKind = nextClosed ? 'POLYGON' : 'POLYLINE';
      setAiSelectResult((currRes) =>
        currRes && currRes.matchedCandidateId === prev.id
          ? { ...currRes, closed: nextClosed, sourceKind: nextKind }
          : currRes
      );
      return {
        ...prev,
        closed: nextClosed,
        sourceKind: nextKind,
      };
    });
  }, [setInspectedTarget]);

  const handleCloseAiSelectBar = useCallback(() => {
    traceSeqRef.current++;
    setIsAiSelectOpen(false);
    setIsAiTapMode(false);
    setIsAiTraceMode(false);
    setAiSelectResult(null);
    setAiTraceHypotheses([]);
    setAiSelectError(null);
    setAiScannedShapes([]);
    setAiScannedSummary(null);
  }, []);

  const handleInspectAiSelectResult = useCallback(() => {
    if (!aiSelectResult) return;
    setInspectedTarget({
      id: aiSelectResult.matchedCandidateId,
      title: aiSelectResult.isTraceResult ? t.aiTracePathBtn : undefined,
      sourceKind: aiSelectResult.sourceKind,
      closed: aiSelectResult.closed,
      points: aiSelectResult.points,
      layerIndex: aiSelectResult.layerIndex,
      aiReason: aiSelectResult.reason,
      aiConfidence: aiSelectResult.confidence,
      bridgedGaps: aiSelectResult.bridgedGaps,
      isTraceResult: aiSelectResult.isTraceResult,
      matchedSegmentsCount: aiSelectResult.matchedSegmentsCount,
      traceVerifying: aiSelectResult.traceVerifying,
      traceVerified: aiSelectResult.traceVerified,
    });
  }, [aiSelectResult, setInspectedTarget, t.aiTracePathBtn]);

  return {
    isAiPanelOpen,
    setIsAiPanelOpen,
    isAiScanning,
    aiError,
    aiAnalysis,
    isAiSelectOpen,
    setIsAiSelectOpen,
    aiSelectPrompt,
    setAiSelectPrompt,
    isAiTapMode,
    setIsAiTapMode,
    isAiTraceMode,
    setIsAiTraceMode,
    isAiSelecting,
    aiSelectResult,
    aiSelectError,
    isAiViewScanning,
    aiScannedShapes,
    aiScannedSummary,
    traceSeqRef,
    resetAiPageState,
    resetAiSelectionOnPageChange,
    cancelAiSelectBack,
    dismissAllAiOverlays,
    handleRunAiScan,
    handleApplyAiScale,
    handleAddAiDimension,
    handleAddAllAiDimensions,
    handleInspectShape,
    handleInspectSegment,
    handleRunAiLineSelection,
    handleAiScanViewShapes,
    handleInspectAiScannedShape,
    handleAddAllAiScannedShapes,
    handleRunAiTracePath,
    handleCycleAiAlternative,
    handleToggleInspectedClosed,
    handleCloseAiSelectBar,
    handleInspectAiSelectResult,
  };
}
