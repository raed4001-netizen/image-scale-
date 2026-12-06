import {
  AiBlueprintAnalysis,
  AiDetectedDimension,
  AiRecognizedShapeItem,
  AiSuggestedScale,
  CadTraceHypothesis,
  InspectedVectorTarget,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
} from '../../types/scalemeter';
import { TOOL_COLORS } from '../measureTools/measureHelpers';

export function normalizeAiUnit(u: string): MeasurementUnit {
  const lower = String(u || '').toLowerCase();
  if (lower === 'mm' || lower === 'cm' || lower === 'm' || lower === 'in' || lower === 'ft') {
    return lower;
  }
  return 'm';
}

export function clampNormalizedPoint(p: NormalizedPoint): NormalizedPoint {
  return {
    x: Math.max(0, Math.min(1, Number(p?.x) || 0)),
    y: Math.max(0, Math.min(1, Number(p?.y) || 0)),
  };
}

export function sanitizeAiBlueprintAnalysis(payload: {
  summary?: unknown;
  suggestedScales?: unknown;
  detectedDimensions?: unknown;
}): AiBlueprintAnalysis {
  return {
    summary: String(payload?.summary || ''),
    suggestedScales: Array.isArray(payload?.suggestedScales)
      ? payload.suggestedScales.map((s: AiSuggestedScale) => ({
          label: String(s.label || 'Reference'),
          p1: clampNormalizedPoint(s.p1),
          p2: clampNormalizedPoint(s.p2),
          length: Math.max(0.001, Number(s.length) || 1),
          unit: normalizeAiUnit(s.unit),
          confidence: Math.max(0, Math.min(1, Number(s.confidence) || 0.7)),
        }))
      : [],
    detectedDimensions: Array.isArray(payload?.detectedDimensions)
      ? payload.detectedDimensions.map((d: AiDetectedDimension) => ({
          label: String(d.label || ''),
          p1: clampNormalizedPoint(d.p1),
          p2: clampNormalizedPoint(d.p2),
          numericValue: Math.max(0.001, Number(d.numericValue) || 1),
          unit: normalizeAiUnit(d.unit),
        }))
      : [],
  };
}

export function computeAiTapOrViewportRoi(options: {
  tapNorm?: NormalizedPoint | null;
  renderedWidth: number;
  renderedHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  zoom: number;
  transform: { zoom: number; panX: number; panY: number };
}): NormalizedRect {
  const { tapNorm, renderedWidth, renderedHeight, viewportWidth, viewportHeight, zoom, transform } =
    options;
  if (tapNorm) {
    const w = Math.min(0.42, Math.max(0.16, viewportWidth / Math.max(1, renderedWidth * zoom)));
    const h = Math.min(0.42, Math.max(0.16, viewportHeight / Math.max(1, renderedHeight * zoom)));
    const x = Math.max(0, Math.min(1 - w, tapNorm.x - w * 0.5));
    const y = Math.max(0, Math.min(1 - h, tapNorm.y - h * 0.5));
    return { x, y, w, h };
  }
  const pageW = renderedWidth * transform.zoom;
  const pageH = renderedHeight * transform.zoom;
  const x0 = Math.max(0, Math.min(0.95, -transform.panX / Math.max(1, pageW)));
  const y0 = Math.max(0, Math.min(0.95, -transform.panY / Math.max(1, pageH)));
  const x1 = Math.max(x0 + 0.05, Math.min(1, (viewportWidth - transform.panX) / Math.max(1, pageW)));
  const y1 = Math.max(y0 + 0.05, Math.min(1, (viewportHeight - transform.panY) / Math.max(1, pageH)));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function computeAiTraceHypothesesBoundsRoi(
  tapNorm: NormalizedPoint,
  hypotheses: CadTraceHypothesis[]
): NormalizedRect {
  let minX = tapNorm.x;
  let maxX = tapNorm.x;
  let minY = tapNorm.y;
  let maxY = tapNorm.y;
  for (const h of hypotheses) {
    for (const p of h.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const padX = Math.max(0.06, (maxX - minX) * 0.28);
  const padY = Math.max(0.06, (maxY - minY) * 0.28);
  const rx0 = Math.max(0, minX - padX);
  const ry0 = Math.max(0, minY - padY);
  const rx1 = Math.min(1, maxX + padX);
  const ry1 = Math.min(1, maxY + padY);
  return {
    x: rx0,
    y: ry0,
    w: Math.max(0.12, rx1 - rx0),
    h: Math.max(0.12, ry1 - ry0),
  };
}

export function computeAiCropDimensions(
  roi: NormalizedRect,
  renderedWidth: number,
  renderedHeight: number,
  cropWidth = 1024
): { cropW: number; cropH: number } {
  const cropW = cropWidth;
  const cropH = Math.max(
    384,
    Math.min(
      1280,
      Math.round((cropW * (roi.h * renderedHeight)) / Math.max(1, roi.w * renderedWidth))
    )
  );
  return { cropW, cropH };
}

export function buildInspectedTargetFromAiTraceHypothesis(
  hyp: CadTraceHypothesis,
  title: string,
  traceVerified: boolean
): InspectedVectorTarget {
  const kind = hyp.closed ? 'POLYGON' : 'POLYLINE';
  return {
    id: hyp.id,
    title,
    sourceKind: kind,
    closed: hyp.closed,
    points: hyp.points,
    layerIndex: hyp.layerIndex,
    aiReason: hyp.label,
    aiConfidence: hyp.score,
    bridgedGaps: hyp.bridgedGaps,
    isTraceResult: true,
    matchedSegmentsCount: hyp.matchedSegmentsCount,
    traceVerifying: false,
    traceVerified,
  };
}

export function buildMeasurementsFromAiDimensions(
  dims: AiDetectedDimension[],
  projectId: string,
  pageIndex: number,
  preferredStrokeColor: string,
  preferredStrokeWidth: number,
  now = Date.now()
): MeasurementItem[] {
  return dims.map((d, idx) => ({
    id: `m-ai-${now}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    projectId,
    pageIndex,
    type: 'DISTANCE',
    points: [d.p1, d.p2],
    label: d.label,
    color: preferredStrokeColor,
    strokeWidth: preferredStrokeWidth,
    createdAt: now + idx,
  }));
}

export function buildMeasurementsFromAiScannedShapes(
  shapes: AiRecognizedShapeItem[],
  projectId: string,
  pageIndex: number,
  preferredStrokeWidth: number,
  now = Date.now()
): MeasurementItem[] {
  const added: MeasurementItem[] = [];
  shapes.forEach((shape, idx) => {
    if (shape.points.length < 2) return;
    const isArea = shape.closed && shape.points.length >= 3;
    const color =
      shape.category === 'DUCT'
        ? TOOL_COLORS.DUCT
        : isArea
          ? TOOL_COLORS.AREA
          : TOOL_COLORS.DISTANCE;
    added.push({
      id: `m-ai-shape-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
      projectId,
      pageIndex,
      type: isArea ? 'AREA' : 'DISTANCE',
      points: shape.points.map((p) => ({ ...p })),
      label: shape.label,
      color,
      strokeWidth: preferredStrokeWidth,
      createdAt: now + idx,
    });
  });
  return added;
}
