import {
  CadLayerInfo,
  CadTextAnnotation,
  DuctSectionSizingSegment,
  DuctSegmentSpec,
  HvacSystemCategory,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  SpatialIndexLike,
} from '../types/scalemeter';
import { getScaleFactorPerHeight, isotropicDistance } from './geometry';
import { detectVectorDuctCenterline } from './ductCenterlineEngine';
import { classifyHvacLayerSystem } from './hvacDuctTakeoff';
import { parseDuctSizeTag } from './hvacFittingsAndSizesEngine';
import { parseCfmFromCadText } from './hvacSectionSizingEngine';

export function hasSegmentSpecContent(seg: DuctSegmentSpec): boolean {
  return Boolean(
    seg.name?.trim() ||
      seg.shape ||
      (seg.widthMm !== undefined && seg.widthMm > 0) ||
      (seg.heightMm !== undefined && seg.heightMm > 0) ||
      (seg.diameterMm !== undefined && seg.diameterMm > 0) ||
      (seg.elevationMm !== undefined && Number.isFinite(seg.elevationMm)) ||
      seg.elevationRef ||
      seg.reducerAlignment ||
      seg.eccentricSide ||
      (seg.offsetDepthMm !== undefined && seg.offsetDepthMm > 0) ||
      seg.offsetDirection ||
      (seg.offsetElbowAngleDeg !== undefined && seg.offsetElbowAngleDeg > 0) ||
      (seg.cfm !== undefined && seg.cfm > 0) ||
      seg.info?.trim() ||
      seg.source ||
      seg.autoDetectedKind ||
      seg.manualStraightLock
  );
}

export function sanitizeDuctSegmentsList(
  segments: DuctSegmentSpec[] | undefined,
  maxSegments?: number
): DuctSegmentSpec[] {
  if (!segments || segments.length === 0) return [];
  const byIdx = new Map<number, DuctSegmentSpec>();
  for (const s of segments) {
    if (!Number.isInteger(s.segmentIndex) || s.segmentIndex < 0) continue;
    if (maxSegments !== undefined && s.segmentIndex >= maxSegments) continue;
    const cleaned: DuctSegmentSpec = {
      segmentIndex: s.segmentIndex,
      ...(s.name?.trim() ? { name: s.name.trim() } : {}),
      ...(s.shape ? { shape: s.shape } : {}),
      ...(s.widthMm && s.widthMm > 0 ? { widthMm: Math.round(s.widthMm) } : {}),
      ...(s.heightMm && s.heightMm > 0 ? { heightMm: Math.round(s.heightMm) } : {}),
      ...(s.diameterMm && s.diameterMm > 0 ? { diameterMm: Math.round(s.diameterMm) } : {}),
      ...(s.elevationMm !== undefined && Number.isFinite(s.elevationMm)
        ? { elevationMm: Math.round(s.elevationMm) }
        : {}),
      ...(s.elevationRef ? { elevationRef: s.elevationRef } : {}),
      ...(s.reducerAlignment ? { reducerAlignment: s.reducerAlignment } : {}),
      ...(s.eccentricSide ? { eccentricSide: s.eccentricSide } : {}),
      ...(s.offsetDepthMm !== undefined && s.offsetDepthMm > 0
        ? { offsetDepthMm: Math.round(s.offsetDepthMm) }
        : {}),
      ...(s.offsetDirection ? { offsetDirection: s.offsetDirection } : {}),
      ...(s.offsetElbowAngleDeg !== undefined && s.offsetElbowAngleDeg > 0
        ? { offsetElbowAngleDeg: Math.round(s.offsetElbowAngleDeg) }
        : {}),
      ...(s.cfm && s.cfm > 0 ? { cfm: Math.round(s.cfm) } : {}),
      ...(s.info?.trim() ? { info: s.info.trim() } : {}),
      ...(s.source ? { source: s.source } : {}),
      ...(s.autoDetectedKind ? { autoDetectedKind: s.autoDetectedKind } : {}),
      ...(s.manualStraightLock ? { manualStraightLock: true } : {}),
    };
    if (hasSegmentSpecContent(cleaned)) {
      byIdx.set(s.segmentIndex, cleaned);
    } else {
      byIdx.delete(s.segmentIndex);
    }
  }
  return Array.from(byIdx.values()).sort((a, b) => a.segmentIndex - b.segmentIndex);
}

/**
 * Remaps per-segment specs when a vertex is inserted at `insertAtIndex`
 * (splitting segment `insertAtIndex - 1` into `splitSeg` and `splitSeg + 1`).
 */
export function remapDuctSegmentsOnInsert(
  segments: DuctSegmentSpec[] | undefined,
  insertAtIndex: number
): DuctSegmentSpec[] {
  if (!segments || segments.length === 0) return [];
  const splitSeg = insertAtIndex - 1;
  return segments.map((s) => ({
    ...s,
    segmentIndex: s.segmentIndex > splitSeg ? s.segmentIndex + 1 : s.segmentIndex,
  }));
}

/**
 * Remaps/merges per-segment specs when vertex `removeIndex` is removed.
 */
export function remapDuctSegmentsOnDelete(
  segments: DuctSegmentSpec[] | undefined,
  removeIndex: number,
  nextPointsLength: number
): DuctSegmentSpec[] {
  if (!segments || segments.length === 0) return [];
  const nextSegCount = Math.max(0, nextPointsLength - 1);
  if (nextSegCount === 0) return [];

  if (removeIndex === 0) {
    return sanitizeDuctSegmentsList(
      segments
        .filter((s) => s.segmentIndex > 0)
        .map((s) => ({ ...s, segmentIndex: s.segmentIndex - 1 })),
      nextSegCount
    );
  }

  const prevLastVertex = nextPointsLength; // original points.length - 1
  if (removeIndex >= prevLastVertex) {
    return sanitizeDuctSegmentsList(
      segments.filter((s) => s.segmentIndex < nextSegCount),
      nextSegCount
    );
  }

  // Interior vertex removed: merge segment (removeIndex - 1) and (removeIndex) into (removeIndex - 1)
  const mergedIdx = removeIndex - 1;
  const byIdx = new Map<number, DuctSegmentSpec>();
  for (const s of segments) byIdx.set(s.segmentIndex, s);

  const leftSpec = byIdx.get(mergedIdx);
  const rightSpec = byIdx.get(removeIndex);
  const out: DuctSegmentSpec[] = [];

  for (const s of segments) {
    if (s.segmentIndex < mergedIdx) {
      out.push({ ...s });
    } else if (s.segmentIndex > removeIndex) {
      out.push({ ...s, segmentIndex: s.segmentIndex - 1 });
    }
  }

  if (leftSpec || rightSpec) {
    const merged: DuctSegmentSpec = {
      ...(rightSpec ?? {}),
      ...(leftSpec ?? {}),
      segmentIndex: mergedIdx,
      ...(leftSpec?.info && rightSpec?.info && leftSpec.info !== rightSpec.info
        ? { info: `${leftSpec.info} · ${rightSpec.info}` }
        : {}),
    };
    out.push(merged);
  }

  return sanitizeDuctSegmentsList(out, nextSegCount);
}

const ELEVATION_TAG_REGEX =
  /(?:EL|BOP|TOC|INV|FFL|CL)\s*[=:+]?\s*(-?\d{1,5}(?:\.\d+)?)\s*(MM|M)?/i;

export function parseElevationMmFromCadText(text: string): number | undefined {
  if (!text) return undefined;
  const m = text.match(ELEVATION_TAG_REGEX);
  if (!m) return undefined;
  const raw = Number(m[1]);
  if (!Number.isFinite(raw)) return undefined;
  const unit = (m[2] ?? '').toLowerCase();
  if (unit === 'm' || (Math.abs(raw) < 25 && m[1].includes('.'))) {
    return Math.round(raw * 1000);
  }
  const rounded = Math.round(raw);
  return Math.abs(rounded) >= 100 && Math.abs(rounded) <= 50000 ? rounded : undefined;
}

export interface LocalSegmentCadDetection {
  found: boolean;
  name?: string;
  shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  cfm?: number;
  system?: HvacSystemCategory;
  info?: string;
  matchedTexts: string[];
}

function pointToSegmentDistIso(
  pt: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspectRatio: number
): number {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const px = pt.x * aspect;
  const py = pt.y;
  const ax = a.x * aspect;
  const ay = a.y;
  const bx = b.x * aspect;
  const by = b.y;
  const abx = bx - ax;
  const aby = by - ay;
  const len2 = abx * abx + aby * aby;
  if (len2 < 1e-10) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / len2));
  const qx = ax + abx * t;
  const qy = ay + aby * t;
  return Math.hypot(px - qx, py - qy);
}

/**
 * Reads CAD geometry width and nearby CAD text tags (`600x400`, `Ø315`, `EL+3200`, `1200 CFM`,
 * zone/equipment names) specifically around segment `p1 -> p2`.
 */
export function detectLocalSegmentDuctInfo(input: {
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  segments: PdfVectorSegment[];
  textAnnotations?: CadTextAnnotation[];
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  calibration?: PageCalibration;
  aspectRatio: number;
  maxSearchIso?: number;
}): LocalSegmentCadDetection {
  const {
    p1,
    p2,
    segments,
    textAnnotations = [],
    layers = [],
    hiddenLayerIndices,
    spatialIndex,
    calibration,
    aspectRatio,
    maxSearchIso = 0.06,
  } = input;

  const aspect = Math.max(0.1, aspectRatio || 1);
  const mmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const mid: NormalizedPoint = {
    x: (p1.x + p2.x) * 0.5,
    y: (p1.y + p2.y) * 0.5,
  };

  let shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' | undefined;
  let widthMm: number | undefined;
  let heightMm: number | undefined;
  let diameterMm: number | undefined;
  let elevationMm: number | undefined;
  let cfm: number | undefined;
  let system: HvacSystemCategory | undefined;
  let inferredName: string | undefined;
  const matchedTexts: string[] = [];

  if (textAnnotations.length > 0) {
    const ranked = textAnnotations
      .map((a) => ({
        a,
        dist: Math.min(
          pointToSegmentDistIso({ x: a.x, y: a.y }, p1, p2, aspect),
          isotropicDistance(mid, { x: a.x, y: a.y }, aspect)
        ),
      }))
      .filter((item) => item.dist <= maxSearchIso)
      .sort((x, y) => x.dist - y.dist);

    for (const { a } of ranked) {
      const txt = a.text.trim();
      if (!txt) continue;

      const parsedSize = parseDuctSizeTag(txt);
      if (parsedSize && !widthMm && !diameterMm) {
        matchedTexts.push(txt);
        if (parsedSize.shape === 'ROUND') {
          shape = 'ROUND';
          diameterMm = parsedSize.widthMm;
        } else {
          shape = 'RECTANGULAR';
          widthMm = parsedSize.widthMm;
          heightMm = parsedSize.heightMm;
        }
      }

      const parsedEl = parseElevationMmFromCadText(txt);
      if (parsedEl !== undefined && elevationMm === undefined) {
        elevationMm = parsedEl;
        if (!matchedTexts.includes(txt)) matchedTexts.push(txt);
      }

      const parsedCfm = parseCfmFromCadText(txt);
      if (parsedCfm !== undefined && cfm === undefined) {
        cfm = parsedCfm;
        if (!matchedTexts.includes(txt)) matchedTexts.push(txt);
      }

      if (!inferredName && /\b(AHU|FCU|VAV|PAU|FAHU|MAU|EF|SF|RF|ZONE|RM|TRUNK)\b/i.test(txt)) {
        inferredName = txt.slice(0, 36);
        if (!matchedTexts.includes(txt)) matchedTexts.push(txt);
      }
    }
  }

  if (segments.length > 0) {
    const cl = detectVectorDuctCenterline(segments, mid, {
      aspectRatio: aspect,
      hiddenLayerIndices,
      spatialIndex,
      maxSearchIso: 0.04,
    });
    if (cl) {
      if (cl.layerIndex !== undefined) {
        const lName = layers.find((l) => l.index === cl.layerIndex)?.name ?? '';
        const sys = classifyHvacLayerSystem(lName);
        if (sys !== 'OTHER') system = sys;
      }
      if (!widthMm && !diameterMm && mmPerHeight && mmPerHeight > 0 && cl.widthNormIso > 0) {
        const rawW = Math.round((cl.widthNormIso * mmPerHeight) / 25) * 25;
        if (rawW >= 100 && rawW <= 3000) {
          widthMm = rawW;
          shape = shape ?? 'RECTANGULAR';
        }
      }
    }
  }

  const infoParts: string[] = [];
  if (matchedTexts.length > 0) {
    infoParts.push(matchedTexts.slice(0, 3).join(' · '));
  }

  const found = Boolean(
    widthMm ||
      heightMm ||
      diameterMm ||
      elevationMm !== undefined ||
      cfm !== undefined ||
      inferredName ||
      matchedTexts.length > 0
  );

  return {
    found,
    ...(inferredName ? { name: inferredName } : {}),
    ...(shape ? { shape } : {}),
    ...(widthMm ? { widthMm } : {}),
    ...(heightMm ? { heightMm } : {}),
    ...(diameterMm ? { diameterMm } : {}),
    ...(elevationMm !== undefined ? { elevationMm } : {}),
    ...(cfm !== undefined ? { cfm } : {}),
    ...(system ? { system } : {}),
    ...(infoParts.length > 0 ? { info: infoParts.join(' · ') } : {}),
    matchedTexts,
  };
}

/**
 * Summarizes consecutive distinct duct sizes across segments inside a Main Line,
 * e.g., `["1000×500", "1000×500", "600×400"]` -> `"1000×500 → 600×400"`.
 */
export function summarizeMixedDuctSizeLabel(
  sections: Pick<DuctSectionSizingSegment, 'sizeText'>[],
  fallbackSizeText = '—'
): string {
  const deduped: string[] = [];
  for (const sec of sections) {
    if (!sec.sizeText || sec.sizeText === '—') continue;
    if (deduped.length === 0 || deduped[deduped.length - 1] !== sec.sizeText) {
      deduped.push(sec.sizeText);
    }
  }
  if (deduped.length === 0) return fallbackSizeText;
  if (deduped.length <= 3) return deduped.join(' → ');
  return `${deduped[0]} … ${deduped[deduped.length - 1]}`;
}

export function summarizeMixedDuctGaugeLabel(
  sections: Pick<DuctSectionSizingSegment, 'gaugeLabel'>[],
  fallbackGauge = '—'
): string {
  const unique = Array.from(
    new Set(sections.map((s) => s.gaugeLabel).filter((g) => g && g !== '—'))
  );
  if (unique.length === 0) return fallbackGauge;
  if (unique.length === 1) return unique[0];
  return unique.join(' / ');
}
