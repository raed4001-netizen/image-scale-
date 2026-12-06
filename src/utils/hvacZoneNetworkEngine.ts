import {
  CadCurvePrimitive,
  CadLayerInfo,
  CadTextAnnotation,
  DuctZoneNetworkResult,
  DuctZoneNetworkRun,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
} from '../types/scalemeter';
import { isotropicDistance } from './geometry';
import {
  classifyHvacLayerSystem,
  isDuctOrFlexLayer,
  mergeSegmentsIntoGiantRuns,
} from './hvacDuctTakeoff';
import { parseDuctSizeTag } from './hvacFittingsAndSizesEngine';
import { parseCfmFromCadText } from './hvacSectionSizingEngine';
import { refineDuctRunWithCadGeometry } from './smartDuctPathEngine';

function pointToSegmentDistIso(
  p: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspect: number
): number {
  const px = p.x * aspect;
  const py = p.y;
  const ax = a.x * aspect;
  const ay = a.y;
  const bx = b.x * aspect;
  const by = b.y;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function closestVertexOnPath(
  pt: NormalizedPoint,
  path: NormalizedPoint[],
  aspect: number
): { vertexIndex: number; distIso: number } {
  let bestIdx = 0;
  let bestD = Infinity;
  for (let i = 0; i < path.length; i++) {
    const d = isotropicDistance(pt, path[i], aspect);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  for (let i = 0; i < path.length - 1; i++) {
    const dSeg = pointToSegmentDistIso(pt, path[i], path[i + 1], aspect);
    if (dSeg < bestD) {
      bestD = dSeg;
      const dA = isotropicDistance(pt, path[i], aspect);
      const dB = isotropicDistance(pt, path[i + 1], aspect);
      bestIdx = dA <= dB ? i : i + 1;
    }
  }
  return { vertexIndex: bestIdx, distIso: bestD };
}

/**
 * Extracts a connected multi-branch HVAC duct network inside a box marquee zone:
 * - Groups vector segments by HVAC duct layers into continuous trunk/branch polylines
 * - Snaps vertices onto double-wall centerlines & converts corners near concentric CAD ARCs into ELBOW_ARC
 * - Auto-links child branches to intersecting parent trunks at Tee junctions
 * - Attaches nearby CAD Size (`600x400`, `Ø300`) and Airflow (`450 CFM`, `300 L/s`) annotations
 */
export function traceDuctZoneNetwork(input: {
  boundsRect: NormalizedRect;
  segments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  layers?: CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  textAnnotations?: CadTextAnnotation[];
  hiddenLayerIndices?: ReadonlySet<number>;
  calibration?: PageCalibration;
  aspectRatio: number;
  maxTeeJoinIso?: number;
}): DuctZoneNetworkResult {
  const {
    boundsRect,
    segments,
    curvePrimitives = [],
    layers = [],
    layerRoles,
    textAnnotations = [],
    hiddenLayerIndices,
    calibration,
    aspectRatio,
    maxTeeJoinIso = 0.025,
  } = input;

  const empty: DuctZoneNetworkResult = {
    runs: [],
    trunksCount: 0,
    branchesCount: 0,
    teesLinkedCount: 0,
    arcsDetectedCount: 0,
    sizeTagsMatchedCount: 0,
    cfmTagsMatchedCount: 0,
    totalNormLengthIso: 0,
  };

  if (!segments || segments.length === 0) return empty;
  const aspect = Math.max(0.1, aspectRatio || 1);

  const rx0 = boundsRect.x;
  const ry0 = boundsRect.y;
  const rx1 = boundsRect.x + boundsRect.w;
  const ry1 = boundsRect.y + boundsRect.h;

  const layerByIdx = new Map<number, CadLayerInfo>();
  const hvacLayerIndices = new Set<number>();
  for (const l of layers) {
    layerByIdx.set(l.index, l);
    if (isDuctOrFlexLayer(l.index, layers, layerRoles)) hvacLayerIndices.add(l.index);
  }
  const hasHvacLayers = hvacLayerIndices.size > 0;

  // Filter segments overlapping the target zone
  const zoneSegsByLayer = new Map<number, PdfVectorSegment[]>();
  const zoneSegmentsAll: PdfVectorSegment[] = [];

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const lIdx = s.layerIndex ?? -1;
    if (hiddenLayerIndices && lIdx >= 0 && hiddenLayerIndices.has(lIdx)) continue;
    if (hasHvacLayers && lIdx >= 0 && !hvacLayerIndices.has(lIdx)) continue;

    const minX = Math.min(s.p1.x, s.p2.x);
    const maxX = Math.max(s.p1.x, s.p2.x);
    const minY = Math.min(s.p1.y, s.p2.y);
    const maxY = Math.max(s.p1.y, s.p2.y);
    if (maxX < rx0 || minX > rx1 || maxY < ry0 || minY > ry1) continue;

    zoneSegmentsAll.push(s);
    let arr = zoneSegsByLayer.get(lIdx);
    if (!arr) {
      arr = [];
      zoneSegsByLayer.set(lIdx, arr);
    }
    arr.push(s);
  }

  if (zoneSegmentsAll.length === 0) return empty;

  // Collect zone size tags and airflow CFM tags
  const zoneSizeTags: Array<{
    x: number;
    y: number;
    shape: 'RECTANGULAR' | 'ROUND';
    widthMm: number;
    heightMm?: number;
  }> = [];
  const zoneCfmTags: Array<{ x: number; y: number; cfm: number }> = [];

  const tagPad = 0.04;
  for (const a of textAnnotations) {
    if (
      a.x < rx0 - tagPad ||
      a.x > rx1 + tagPad ||
      a.y < ry0 - tagPad ||
      a.y > ry1 + tagPad
    ) {
      continue;
    }
    const sz = parseDuctSizeTag(a.text);
    if (sz) {
      zoneSizeTags.push({
        x: a.x,
        y: a.y,
        shape: sz.shape,
        widthMm: sz.widthMm,
        heightMm: sz.heightMm,
      });
    }
    const cfm = parseCfmFromCadText(a.text);
    if (cfm) {
      zoneCfmTags.push({ x: a.x, y: a.y, cfm });
    }
  }

  // Merge segments per layer into continuous polylines and refine with CAD centerlines & arcs
  const draftRuns: Array<DuctZoneNetworkRun & { normLengthIso: number }> = [];
  let arcsDetectedCount = 0;
  let sizeTagsMatchedCount = 0;
  let cfmTagsMatchedCount = 0;

  for (const [lIdx, layerSegs] of zoneSegsByLayer.entries()) {
    const lName = lIdx >= 0 ? layerByIdx.get(lIdx)?.name ?? `Layer ${lIdx}` : 'Duct';
    const sys = lIdx >= 0 ? classifyHvacLayerSystem(lName) : 'SUPPLY';
    const merged = mergeSegmentsIntoGiantRuns(layerSegs, lIdx, aspect, lName, 150);

    for (let rIdx = 0; rIdx < merged.length; rIdx++) {
      const m = merged[rIdx];
      if (m.points.length < 2) continue;
      let pathNormIso = 0;
      for (let pi = 0; pi < m.points.length - 1; pi++) {
        pathNormIso += isotropicDistance(m.points[pi], m.points[pi + 1], aspect);
      }
      if (pathNormIso < 0.008) continue;

      // Refine against CAD centerlines & nearby concentric arc elbows
      const refined = refineDuctRunWithCadGeometry({
        points: m.points,
        segments: layerSegs,
        curvePrimitives,
        layers,
        layerRoles,
        hiddenLayerIndices,
        calibration,
        aspectRatio: aspect,
      });

      arcsDetectedCount += refined.detectedArcsCount;

      // Match nearest size tag & CFM tag along this run
      let bestSizeDist = 0.055;
      let matchedSize: (typeof zoneSizeTags)[number] | null = null;
      for (const st of zoneSizeTags) {
        const res = closestVertexOnPath({ x: st.x, y: st.y }, refined.points, aspect);
        if (res.distIso < bestSizeDist) {
          bestSizeDist = res.distIso;
          matchedSize = st;
        }
      }

      let bestCfmDist = 0.055;
      let matchedCfm: number | undefined;
      for (const ct of zoneCfmTags) {
        const res = closestVertexOnPath({ x: ct.x, y: ct.y }, refined.points, aspect);
        if (res.distIso < bestCfmDist) {
          bestCfmDist = res.distIso;
          matchedCfm = ct.cfm;
        }
      }

      const shape: 'RECTANGULAR' | 'ROUND' = matchedSize?.shape ?? 'RECTANGULAR';
      const widthMm =
        shape === 'RECTANGULAR'
          ? matchedSize?.widthMm ?? refined.inferredWidthMm
          : undefined;
      const heightMm =
        shape === 'RECTANGULAR' ? matchedSize?.heightMm : undefined;
      const diameterMm = shape === 'ROUND' ? matchedSize?.widthMm : undefined;

      if (matchedSize) sizeTagsMatchedCount++;
      if (matchedCfm) cfmTagsMatchedCount++;

      draftRuns.push({
        localId: `zn-${lIdx}-${rIdx}`,
        system: sys === 'OTHER' ? 'SUPPLY' : sys,
        shape,
        widthMm,
        heightMm,
        diameterMm,
        cfm: matchedCfm,
        points: refined.points,
        segmentCurves: refined.segmentCurves,
        events: refined.events,
        segmentCount: m.segmentCount,
        layerIndex: lIdx >= 0 ? lIdx : undefined,
        normLengthIso: pathNormIso,
      });
    }
  }

  // Sort longest runs first (trunks) so shorter runs attach cleanly as branches
  draftRuns.sort((a, b) => b.normLengthIso - a.normLengthIso);

  let teesLinkedCount = 0;
  let totalNormLengthIso = 0;

  for (let i = 0; i < draftRuns.length; i++) {
    const child = draftRuns[i];
    totalNormLengthIso += child.normLengthIso;
    if (i === 0) continue;

    const startPt = child.points[0];
    const endPt = child.points[child.points.length - 1];
    let bestParentIdx = -1;
    let bestJoinVertex = 0;
    let bestDist = maxTeeJoinIso;

    for (let pIdx = 0; pIdx < i; pIdx++) {
      const parent = draftRuns[pIdx];
      if (parent.system !== child.system && parent.layerIndex !== child.layerIndex) continue;

      const sHit = closestVertexOnPath(startPt, parent.points, aspect);
      if (sHit.distIso < bestDist) {
        bestDist = sHit.distIso;
        bestParentIdx = pIdx;
        bestJoinVertex = sHit.vertexIndex;
      }
      const eHit = closestVertexOnPath(endPt, parent.points, aspect);
      if (eHit.distIso < bestDist) {
        bestDist = eHit.distIso;
        bestParentIdx = pIdx;
        bestJoinVertex = eHit.vertexIndex;
      }
    }

    if (bestParentIdx >= 0) {
      const parent = draftRuns[bestParentIdx];
      child.parentLocalId = parent.localId;
      child.branchVertexIndex = bestJoinVertex;
      teesLinkedCount++;
      const childSizeTxt =
        child.shape === 'ROUND' && child.diameterMm
          ? `Ø${child.diameterMm}`
          : child.widthMm
            ? `${child.widthMm}×${child.heightMm ?? child.widthMm}`
            : undefined;
      if (!parent.events.some((e) => e.vertexIndex === bestJoinVertex && e.fittingType === 'TEE_CONNECTION')) {
        parent.events.push({
          vertexIndex: bestJoinVertex,
          fittingType: 'TEE_CONNECTION',
          connectionSize: childSizeTxt,
          detectedFromCad: true,
        });
      }
    }
  }

  const trunksCount = draftRuns.filter((r) => !r.parentLocalId).length;
  const branchesCount = draftRuns.length - trunksCount;

  return {
    runs: draftRuns.map(({ normLengthIso: _drop, ...rest }) => rest),
    trunksCount,
    branchesCount,
    teesLinkedCount,
    arcsDetectedCount,
    sizeTagsMatchedCount,
    cfmTagsMatchedCount,
    totalNormLengthIso,
  };
}
