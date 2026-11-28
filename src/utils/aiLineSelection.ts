import {
  AiSelectLineAlternative,
  AiSelectLineCandidate,
  AiSelectLineResult,
  CadDetectedShape,
  CadLayerInfo,
  NormalizedPoint,
  NormalizedRect,
  PdfVectorSegment,
  SpatialIndexLike,
} from '../types/scalemeter';
import { snapAiPolylineToGeometry } from './aiGeometrySnapper';

/**
 * Collects top visible CAD shapes and vector segments for AI disambiguation.
 * Prioritizes candidates closest to `tapNorm` (or spanning `cropRoi`) while skipping hidden layers.
 */
export function collectAiSelectionCandidates(options: {
  vectorShapes?: CadDetectedShape[];
  vectorSegments?: PdfVectorSegment[];
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  tapNorm?: NormalizedPoint | null;
  cropRoi?: NormalizedRect | null;
  maxCandidates?: number;
}): AiSelectLineCandidate[] {
  const maxCandidates = options.maxCandidates ?? 32;
  const hidden = options.hiddenLayerIndices;
  const hasHidden = Boolean(hidden && hidden.size > 0);
  const layerMap = new Map<number, string>();
  for (const l of options.layers ?? []) {
    layerMap.set(l.index, l.name);
  }

  const roi = options.cropRoi;
  const tap = options.tapNorm;

  const isInRoi = (minX: number, minY: number, maxX: number, maxY: number) => {
    if (!roi) return true;
    const rx1 = roi.x + roi.w;
    const ry1 = roi.y + roi.h;
    return maxX >= roi.x && minX <= rx1 && maxY >= roi.y && minY <= ry1;
  };

  interface ScoredCandidate {
    score: number;
    candidate: AiSelectLineCandidate;
  }
  const scored: ScoredCandidate[] = [];

  if (options.vectorShapes && options.vectorShapes.length > 0) {
    for (let i = 0; i < options.vectorShapes.length; i++) {
      const s = options.vectorShapes[i];
      if (hasHidden && s.layerIndex !== undefined && hidden!.has(s.layerIndex)) continue;
      if (!isInRoi(s.minX, s.minY, s.maxX, s.maxY)) continue;

      let distScore = 0;
      if (tap) {
        let minD = Infinity;
        for (let k = 0; k < s.points.length; k++) {
          const p1 = s.points[k];
          const p2 = s.points[(k + 1) % s.points.length];
          if (!s.closed && k === s.points.length - 1) break;
          const dx = p2.x - p1.x;
          const dy = p2.y - p1.y;
          const lenSq = dx * dx + dy * dy;
          const t =
            lenSq > 1e-12
              ? Math.max(0, Math.min(1, ((tap.x - p1.x) * dx + (tap.y - p1.y) * dy) / lenSq))
              : 0;
          const d = Math.hypot(tap.x - (p1.x + dx * t), tap.y - (p1.y + dy * t));
          if (d < minD) minD = d;
        }
        distScore = minD;
      } else {
        // Prompt-only scan prefers prominent shapes (larger span)
        distScore = -Math.min(1.5, s.totalLengthNorm);
      }

      // Limit serialized vertices per candidate so Gemini payload remains crisp
      const pts =
        s.points.length > 24
          ? s.points.filter((_, idx) => idx === 0 || idx === s.points.length - 1 || idx % Math.ceil(s.points.length / 20) === 0)
          : s.points;

      scored.push({
        score: distScore,
        candidate: {
          candidateId: `shape:${s.id || i}`,
          kind: 'SHAPE',
          sourceKind: s.sourceKind ?? (s.closed ? 'POLYGON' : 'POLYLINE'),
          points: pts,
          closed: s.closed,
          layerIndex: s.layerIndex,
          layerName: s.layerIndex !== undefined ? layerMap.get(s.layerIndex) : undefined,
          lengthNorm: Number(s.totalLengthNorm.toFixed(4)),
        },
      });
    }
  }

  const segSource =
    tap && options.spatialIndex && roi
      ? options.spatialIndex.querySegmentsNear(tap, Math.max(0.08, roi.w * 0.65), Math.max(0.08, roi.h * 0.65))
      : options.vectorSegments ?? [];

  for (let i = 0; i < segSource.length && scored.length < 400; i++) {
    const seg = segSource[i];
    if (hasHidden && seg.layerIndex !== undefined && hidden!.has(seg.layerIndex)) continue;
    const minX = Math.min(seg.p1.x, seg.p2.x);
    const minY = Math.min(seg.p1.y, seg.p2.y);
    const maxX = Math.max(seg.p1.x, seg.p2.x);
    const maxY = Math.max(seg.p1.y, seg.p2.y);
    if (!isInRoi(minX, minY, maxX, maxY)) continue;
    if (seg.lengthNorm < 0.005) continue;

    let distScore = 0;
    if (tap) {
      const dx = seg.p2.x - seg.p1.x;
      const dy = seg.p2.y - seg.p1.y;
      const lenSq = dx * dx + dy * dy;
      const t =
        lenSq > 1e-12
          ? Math.max(0, Math.min(1, ((tap.x - seg.p1.x) * dx + (tap.y - seg.p1.y) * dy) / lenSq))
          : 0;
      distScore = Math.hypot(tap.x - (seg.p1.x + dx * t), tap.y - (seg.p1.y + dy * t)) + 0.002;
    } else {
      distScore = -seg.lengthNorm + 0.05;
    }

    scored.push({
      score: distScore,
      candidate: {
        candidateId: `seg:${i}`,
        kind: 'SEGMENT',
        sourceKind: 'SEGMENT',
        points: [seg.p1, seg.p2],
        closed: false,
        layerIndex: seg.layerIndex,
        layerName: seg.layerIndex !== undefined ? layerMap.get(seg.layerIndex) : undefined,
        lengthNorm: Number(seg.lengthNorm.toFixed(4)),
      },
    });
  }

  scored.sort((a, b) => a.score - b.score);
  return scored.slice(0, maxCandidates).map((item) => item.candidate);
}

/**
 * Resolves the AI response (candidate ID match or fallback normalized points) deterministically
 * onto exact vector geometry when available.
 */
export function resolveAiSelectedCandidate(
  aiPayload: {
    matchedCandidateId?: string;
    reason?: string;
    confidence?: number;
    alternativeCandidateIds?: string[];
    fallbackP1?: NormalizedPoint;
    fallbackP2?: NormalizedPoint;
    fallbackPoints?: NormalizedPoint[];
    fallbackClosed?: boolean;
    detectedKind?: string;
  },
  candidates: AiSelectLineCandidate[],
  fullShapes?: CadDetectedShape[],
  snapSegments?: PdfVectorSegment[],
  aspectRatio = 1
): AiSelectLineResult | null {
  const byId = new Map<string, AiSelectLineCandidate>();
  for (const c of candidates) byId.set(c.candidateId, c);

  const shapeById = new Map<string, CadDetectedShape>();
  for (const s of fullShapes ?? []) shapeById.set(`shape:${s.id}`, s);

  const resolveExactPoints = (cand: AiSelectLineCandidate): NormalizedPoint[] => {
    const full = shapeById.get(cand.candidateId);
    return full ? full.points : cand.points;
  };

  const confidence = Math.max(0, Math.min(1, Number(aiPayload.confidence ?? 0.75) || 0.75));
  const reason = String(aiPayload.reason || '').trim();

  const primary = aiPayload.matchedCandidateId ? byId.get(aiPayload.matchedCandidateId) : undefined;
  const alts: AiSelectLineAlternative[] = [];
  if (Array.isArray(aiPayload.alternativeCandidateIds)) {
    for (const altId of aiPayload.alternativeCandidateIds) {
      if (altId && altId !== aiPayload.matchedCandidateId && byId.has(altId)) {
        alts.push({ candidateId: altId });
      }
    }
  }
  // Ensure quick alternative cycling even if AI returned few explicit alternatives
  if (alts.length === 0 && candidates.length > 1) {
    for (const c of candidates.slice(0, 4)) {
      if (!primary || c.candidateId !== primary.candidateId) {
        alts.push({ candidateId: c.candidateId });
      }
    }
  }

  if (primary) {
    return {
      matchedCandidateId: primary.candidateId,
      alternatives: alts,
      points: resolveExactPoints(primary),
      closed: primary.closed,
      sourceKind: primary.sourceKind,
      layerIndex: primary.layerIndex,
      confidence,
      reason,
    };
  }

  // Multi-point AI fallback shape (polygon, polyline, L-duct, or room) snapped to CAD geometry
  if (Array.isArray(aiPayload.fallbackPoints) && aiPayload.fallbackPoints.length >= 2) {
    const rawPts = aiPayload.fallbackPoints
      .filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y))
      .map((p) => ({
        x: Math.max(0, Math.min(1, p.x)),
        y: Math.max(0, Math.min(1, p.y)),
      }));
    if (rawPts.length >= 2) {
      const snapped =
        snapSegments && snapSegments.length > 0
          ? snapAiPolylineToGeometry(rawPts, snapSegments, {
              aspectRatio,
              closed: Boolean(aiPayload.fallbackClosed),
              preferCenterline: aiPayload.detectedKind === 'CENTERLINE',
            })
          : { points: rawPts, snappedToCad: false, dominantLayerIndex: undefined };
      const closed = Boolean(aiPayload.fallbackClosed) && snapped.points.length >= 3;
      const sourceKind =
        aiPayload.detectedKind === 'CIRCLE'
          ? 'CIRCLE'
          : closed
            ? 'POLYGON'
            : snapped.points.length > 2
              ? 'POLYLINE'
              : 'SEGMENT';
      return {
        matchedCandidateId: 'fallback:ai-shape',
        alternatives: alts,
        points: snapped.points,
        closed,
        sourceKind,
        layerIndex: snapped.dominantLayerIndex,
        confidence,
        reason,
      };
    }
  }

  // Fallback: snap AI's fallbackP1/fallbackP2 midpoint onto nearest candidate if close enough
  const fp1 = aiPayload.fallbackP1;
  const fp2 = aiPayload.fallbackP2;
  if (
    fp1 &&
    fp2 &&
    Number.isFinite(fp1.x) &&
    Number.isFinite(fp1.y) &&
    Number.isFinite(fp2.x) &&
    Number.isFinite(fp2.y)
  ) {
    const clampPt = (p: NormalizedPoint): NormalizedPoint => ({
      x: Math.max(0, Math.min(1, p.x)),
      y: Math.max(0, Math.min(1, p.y)),
    });
    const cp1 = clampPt(fp1);
    const cp2 = clampPt(fp2);
    const midX = (cp1.x + cp2.x) * 0.5;
    const midY = (cp1.y + cp2.y) * 0.5;

    let bestCand: AiSelectLineCandidate | null = null;
    let bestDist = 0.035;
    for (const c of candidates) {
      for (let i = 0; i < c.points.length; i++) {
        const p1 = c.points[i];
        const p2 = c.points[(i + 1) % c.points.length];
        if (!c.closed && i === c.points.length - 1) break;
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const lenSq = dx * dx + dy * dy;
        const t =
          lenSq > 1e-12
            ? Math.max(0, Math.min(1, ((midX - p1.x) * dx + (midY - p1.y) * dy) / lenSq))
            : 0;
        const d = Math.hypot(midX - (p1.x + dx * t), midY - (p1.y + dy * t));
        if (d < bestDist) {
          bestDist = d;
          bestCand = c;
        }
      }
    }

    if (bestCand) {
      return {
        matchedCandidateId: bestCand.candidateId,
        alternatives: alts.filter((a) => a.candidateId !== bestCand!.candidateId),
        points: resolveExactPoints(bestCand),
        closed: bestCand.closed,
        sourceKind: bestCand.sourceKind,
        layerIndex: bestCand.layerIndex,
        confidence,
        reason,
      };
    }

    if (Math.hypot(cp2.x - cp1.x, cp2.y - cp1.y) >= 0.002) {
      const snappedPair =
        snapSegments && snapSegments.length > 0
          ? snapAiPolylineToGeometry([cp1, cp2], snapSegments, { aspectRatio })
          : { points: [cp1, cp2], dominantLayerIndex: undefined };
      return {
        matchedCandidateId: 'fallback:ai-segment',
        alternatives: alts,
        points: snappedPair.points,
        closed: false,
        sourceKind: 'SEGMENT',
        layerIndex: snappedPair.dominantLayerIndex,
        confidence,
        reason,
      };
    }
  }

  return null;
}
