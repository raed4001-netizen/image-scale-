import {
  AiRecognizedFittingItem,
  AiRecognizedShapeItem,
  AiSelectLineCandidate,
  AppLanguage,
  CadDetectedShape,
  CadLayerInfo,
  DetectedDuctFitting,
  DuctFittingGroupRow,
  DuctFittingKind,
  DuctFittingScheduleSummary,
  HvacSystemCategory,
  NormalizedPoint,
  NormalizedRect,
  PdfVectorSegment,
  SpatialIndexLike,
} from '../types/scalemeter';
import { isotropicDistance } from './geometry';
import { classifyHvacLayerSystem, recognizeFastLineChain } from './hvacDuctTakeoff';
import { detectVectorDuctCenterline } from './ductCenterlineEngine';
import { traceDisjointedPolyline } from './tracePathEngine';
import { collectAiSelectionCandidates } from './aiLineSelection';
import { TRANSLATIONS } from '../i18n/translations';

export interface SnapAiPolylineResult {
  points: NormalizedPoint[];
  snappedVertices: number;
  snappedToCad: boolean;
  dominantLayerIndex?: number;
}

/**
 * Deterministically snaps AI-predicted polyline/polygon coordinates onto the nearest
 * exact CAD vector endpoints or segment projections within tolerance.
 */
export function snapAiPolylineToGeometry(
  rawPoints: NormalizedPoint[],
  segments: PdfVectorSegment[],
  options: {
    aspectRatio: number;
    closed?: boolean;
    hiddenLayerIndices?: ReadonlySet<number>;
    spatialIndex?: SpatialIndexLike;
    vertexSnapIso?: number;
    edgeSnapIso?: number;
    preferCenterline?: boolean;
  }
): SnapAiPolylineResult {
  const aspect = Math.max(0.1, options.aspectRatio || 1);
  const vertexSnapIso = options.vertexSnapIso ?? 0.015;
  const edgeSnapIso = options.edgeSnapIso ?? 0.01;
  const hidden = options.hiddenLayerIndices;
  const hasHidden = Boolean(hidden && hidden.size > 0);

  const clamped = rawPoints.map((p) => ({
    x: Math.max(0, Math.min(1, Number(p.x) || 0)),
    y: Math.max(0, Math.min(1, Number(p.y) || 0)),
  }));

  if (clamped.length < 2 || segments.length === 0) {
    return {
      points: clamped,
      snappedVertices: 0,
      snappedToCad: false,
    };
  }

  const layerVotes = new Map<number, number>();
  let snappedVertices = 0;

  const queryRadius = options.preferCenterline
    ? Math.max(0.055, vertexSnapIso * 2.5)
    : vertexSnapIso * 1.6;

  const snappedPts = clamped.map((pt) => {
    const localPool = options.spatialIndex
      ? options.spatialIndex.querySegmentsNear(pt, queryRadius, queryRadius)
      : segments;

    if (options.preferCenterline && localPool.length >= 2) {
      const cl = detectVectorDuctCenterline(localPool, pt, {
        aspectRatio: aspect,
        hiddenLayerIndices: hidden,
        maxSearchIso: Math.max(0.045, vertexSnapIso * 2.5),
      });
      if (cl) {
        // Project pt onto the centerline segment
        const a = cl.centerline[0];
        const b = cl.centerline[1];
        const dx = (b.x - a.x) * aspect;
        const dy = b.y - a.y;
        const lenSq = dx * dx + dy * dy;
        const t =
          lenSq > 1e-12
            ? Math.max(0, Math.min(1, (((pt.x - a.x) * aspect) * dx + (pt.y - a.y) * dy) / lenSq))
            : 0.5;
        const proj: NormalizedPoint = {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
        };
        if (isotropicDistance(pt, proj, aspect) <= vertexSnapIso * 1.25) {
          snappedVertices++;
          if (cl.layerIndex !== undefined) {
            layerVotes.set(cl.layerIndex, (layerVotes.get(cl.layerIndex) ?? 0) + 2);
          }
          return proj;
        }
      }
    }

    let bestVertex: NormalizedPoint | null = null;
    let bestVertexDist = vertexSnapIso;
    let bestVertexLayer: number | undefined;

    let bestEdgePt: NormalizedPoint | null = null;
    let bestEdgeDist = edgeSnapIso;
    let bestEdgeLayer: number | undefined;

    for (let i = 0; i < localPool.length; i++) {
      const seg = localPool[i];
      if (hasHidden && seg.layerIndex !== undefined && hidden!.has(seg.layerIndex)) continue;

      const d1 = isotropicDistance(pt, seg.p1, aspect);
      if (d1 < bestVertexDist) {
        bestVertexDist = d1;
        bestVertex = seg.p1;
        bestVertexLayer = seg.layerIndex;
      }
      const d2 = isotropicDistance(pt, seg.p2, aspect);
      if (d2 < bestVertexDist) {
        bestVertexDist = d2;
        bestVertex = seg.p2;
        bestVertexLayer = seg.layerIndex;
      }

      const dx = (seg.p2.x - seg.p1.x) * aspect;
      const dy = seg.p2.y - seg.p1.y;
      const lenSq = dx * dx + dy * dy;
      if (lenSq > 1e-12) {
        const t = Math.max(
          0,
          Math.min(1, (((pt.x - seg.p1.x) * aspect) * dx + (pt.y - seg.p1.y) * dy) / lenSq)
        );
        const proj = {
          x: seg.p1.x + (seg.p2.x - seg.p1.x) * t,
          y: seg.p1.y + (seg.p2.y - seg.p1.y) * t,
        };
        const dEdge = isotropicDistance(pt, proj, aspect);
        if (dEdge < bestEdgeDist) {
          bestEdgeDist = dEdge;
          bestEdgePt = proj;
          bestEdgeLayer = seg.layerIndex;
        }
      }
    }

    if (bestVertex) {
      snappedVertices++;
      if (bestVertexLayer !== undefined) {
        layerVotes.set(bestVertexLayer, (layerVotes.get(bestVertexLayer) ?? 0) + 1);
      }
      return bestVertex;
    }
    if (bestEdgePt) {
      snappedVertices++;
      if (bestEdgeLayer !== undefined) {
        layerVotes.set(bestEdgeLayer, (layerVotes.get(bestEdgeLayer) ?? 0) + 1);
      }
      return bestEdgePt;
    }
    return pt;
  });

  let dominantLayerIndex: number | undefined;
  let maxVotes = 0;
  for (const [lIdx, votes] of layerVotes.entries()) {
    if (votes > maxVotes) {
      maxVotes = votes;
      dominantLayerIndex = lIdx;
    }
  }

  return {
    points: snappedPts,
    snappedVertices,
    snappedToCad: snappedVertices > 0,
    dominantLayerIndex,
  };
}

/**
 * Synthesizes high-level geometric candidates (traced shapes, closed loops, collinear chains,
 * and double-wall HVAC duct centerlines) around `tapNorm` so AI Pick sees complete features
 * rather than disconnected raw DWG line fragments.
 */
export function buildEnhancedAiSelectionCandidates(options: {
  vectorShapes?: CadDetectedShape[];
  vectorSegments?: PdfVectorSegment[];
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  tapNorm?: NormalizedPoint | null;
  cropRoi?: NormalizedRect | null;
  aspectRatio?: number;
  maxCandidates?: number;
}): AiSelectLineCandidate[] {
  const maxCandidates = options.maxCandidates ?? 32;
  const aspect = Math.max(0.1, options.aspectRatio || 1);
  const segs = options.vectorSegments ?? [];
  const hidden = options.hiddenLayerIndices;
  const layerMap = new Map<number, string>();
  for (const l of options.layers ?? []) {
    layerMap.set(l.index, l.name);
  }

  const synthesized: AiSelectLineCandidate[] = [];

  if (options.tapNorm && segs.length > 0) {
    const localSegs = options.spatialIndex
      ? options.spatialIndex.querySegmentsNear(options.tapNorm, 0.22, 0.22)
      : segs;
    const filteredLocal =
      hidden && hidden.size > 0
        ? localSegs.filter((s) => s.layerIndex === undefined || !hidden.has(s.layerIndex))
        : localSegs;

    // 1. Parallel-wall HVAC duct centerline candidate near tap
    const cl = detectVectorDuctCenterline(filteredLocal, options.tapNorm, {
      aspectRatio: aspect,
      hiddenLayerIndices: hidden,
      maxSearchIso: 0.045,
    });
    if (cl) {
      const len = isotropicDistance(cl.centerline[0], cl.centerline[1], aspect);
      synthesized.push({
        candidateId: 'synth:duct-centerline',
        kind: 'SHAPE',
        sourceKind: 'POLYLINE',
        points: cl.centerline,
        closed: false,
        layerIndex: cl.layerIndex,
        layerName:
          cl.layerIndex !== undefined
            ? `${layerMap.get(cl.layerIndex) ?? `Layer ${cl.layerIndex}`} [Duct Centerline]`
            : 'Duct Centerline',
        lengthNorm: Number(len.toFixed(4)),
      });
    }

    // 2. Continuous collinear line chain across gaps
    const chain = recognizeFastLineChain(filteredLocal, options.tapNorm, {
      aspectRatio: aspect,
      hiddenLayerIndices: hidden,
      maxPickDistIso: 0.025,
    });
    if (chain && chain.segmentCount >= 2) {
      const len = isotropicDistance(chain.points[0], chain.points[chain.points.length - 1], aspect);
      synthesized.push({
        candidateId: 'synth:line-chain',
        kind: 'SHAPE',
        sourceKind: 'POLYLINE',
        points: chain.points,
        closed: false,
        layerIndex: chain.layerIndex,
        layerName:
          chain.layerIndex !== undefined
            ? `${layerMap.get(chain.layerIndex) ?? `Layer ${chain.layerIndex}`} [${chain.segmentCount}-seg Chain]`
            : `${chain.segmentCount}-seg Chain`,
        lengthNorm: Number(len.toFixed(4)),
      });
    }

    // 3. Disjointed polyline / closed room or equipment loop tracer
    const traced = traceDisjointedPolyline(options.tapNorm, aspect, filteredLocal);
    if (traced) {
      traced.hypotheses.slice(0, 2).forEach((hyp, idx) => {
        if (hyp.points.length < 2) return;
        let totalLen = 0;
        for (let k = 0; k < hyp.points.length - 1; k++) {
          totalLen += isotropicDistance(hyp.points[k], hyp.points[k + 1], aspect);
        }
        if (hyp.closed && hyp.points.length >= 3) {
          totalLen += isotropicDistance(hyp.points[hyp.points.length - 1], hyp.points[0], aspect);
        }
        const pts =
          hyp.points.length > 24
            ? hyp.points.filter(
                (_, i) =>
                  i === 0 ||
                  i === hyp.points.length - 1 ||
                  i % Math.ceil(hyp.points.length / 20) === 0
              )
            : hyp.points;
        synthesized.push({
          candidateId: `synth:traced-${idx}`,
          kind: 'SHAPE',
          sourceKind: hyp.closed ? 'POLYGON' : 'POLYLINE',
          points: pts,
          closed: hyp.closed,
          layerIndex: hyp.layerIndex,
          layerName:
            hyp.layerIndex !== undefined
              ? `${layerMap.get(hyp.layerIndex) ?? `Layer ${hyp.layerIndex}`} [${hyp.label}]`
              : hyp.label,
          lengthNorm: Number(totalLen.toFixed(4)),
        });
      });
    }
  }

  const base = collectAiSelectionCandidates({
    ...options,
    maxCandidates: Math.max(8, maxCandidates - synthesized.length),
  });

  return [...synthesized, ...base].slice(0, maxCandidates);
}

/**
 * Refines raw AI-scanned shapes from `/api/ai/recognize-shapes` by snapping each shape's
 * vertices onto CAD geometry when available.
 */
export function refineAiRecognizedShapes(
  rawShapes: AiRecognizedShapeItem[],
  segments: PdfVectorSegment[],
  options: {
    aspectRatio: number;
    hiddenLayerIndices?: ReadonlySet<number>;
    spatialIndex?: SpatialIndexLike;
  }
): AiRecognizedShapeItem[] {
  return rawShapes
    .filter((s) => Array.isArray(s.points) && s.points.length >= 2)
    .map((s, idx) => {
      const isDuctLike = s.category === 'DUCT' || s.kind === 'CENTERLINE';
      const snapped = snapAiPolylineToGeometry(s.points, segments, {
        aspectRatio: options.aspectRatio,
        closed: s.closed,
        hiddenLayerIndices: options.hiddenLayerIndices,
        spatialIndex: options.spatialIndex,
        preferCenterline: isDuctLike,
      });
      return {
        ...s,
        id: s.id || `ai-shape-${idx + 1}`,
        points: snapped.points,
        snappedToCad: snapped.snappedToCad,
        layerIndex: snapped.dominantLayerIndex ?? s.layerIndex,
      };
    });
}

/**
 * Merges Gemini Vision fitting/equipment detections into an existing DuctFittingScheduleSummary,
 * deduplicating against already-detected CAD/text fittings within 0.012 iso distance.
 */
export function mergeAiFittingsIntoSchedule(
  baseSchedule: DuctFittingScheduleSummary,
  aiFittings: AiRecognizedFittingItem[],
  options: {
    layers: CadLayerInfo[];
    aspectRatio: number;
    language: AppLanguage;
    systemFilter?: HvacSystemCategory | 'ALL';
  }
): DuctFittingScheduleSummary {
  if (!aiFittings || aiFittings.length === 0) return baseSchedule;

  const t = TRANSLATIONS[options.language];
  const merged = [...baseSchedule.fittings];
  let seq = merged.length + 1;

  for (const aiItem of aiFittings) {
    if (!aiItem.center || !Number.isFinite(aiItem.center.x) || !Number.isFinite(aiItem.center.y)) {
      continue;
    }
    const cx = Math.max(0, Math.min(1, aiItem.center.x));
    const cy = Math.max(0, Math.min(1, aiItem.center.y));
    const pt = { x: cx, y: cy };

    const dup = merged.some(
      (existing) =>
        existing.kind === aiItem.kind &&
        isotropicDistance(existing.center, pt, options.aspectRatio) < 0.014
    );
    if (dup) continue;

    const sys = classifyHvacLayerSystem(`${aiItem.label} ${aiItem.sizeTag ?? ''}`);
    if (options.systemFilter && options.systemFilter !== 'ALL' && sys !== options.systemFilter) {
      continue;
    }

    const kindLabel = t.fittingKinds[aiItem.kind] ?? aiItem.label;
    merged.push({
      id: `fit-ai-${seq++}`,
      kind: aiItem.kind,
      label: kindLabel,
      system: sys,
      center: pt,
      radiusNorm: 0.009,
      sizeTag: aiItem.sizeTag || undefined,
      source: 'AI_VISION',
      confidence: Math.max(0.5, Math.min(0.99, aiItem.confidence || 0.85)),
    });
  }

  // Re-group cleanly by kind + system
  const groupMap = new Map<string, DetectedDuctFitting[]>();
  for (const f of merged) {
    const key = `${f.kind}::${f.system}`;
    let list = groupMap.get(key);
    if (!list) {
      list = [];
      groupMap.set(key, list);
    }
    list.push(f);
  }

  const groups: DuctFittingGroupRow[] = Array.from(groupMap.entries()).map(([key, items]) => {
    const sizeCounts = new Map<string, number>();
    for (const item of items) {
      if (!item.sizeTag) continue;
      sizeCounts.set(item.sizeTag, (sizeCounts.get(item.sizeTag) ?? 0) + 1);
    }
    const sizeBreakdown = Array.from(sizeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([sz, cnt]) => `${sz} (${cnt})`)
      .join(', ');

    return {
      key,
      kind: items[0].kind,
      label: items[0].label,
      system: items[0].system,
      count: items.length,
      sizeBreakdown,
      items,
    };
  });

  groups.sort((a, b) => b.count - a.count);

  return {
    fittings: merged,
    groups,
    totalCount: merged.length,
  };
}
