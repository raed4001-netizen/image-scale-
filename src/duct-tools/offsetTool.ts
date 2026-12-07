import { buildSegmentSpecFromActiveZone } from '../utils/ductSnapAndReducer';
import { sanitizeDuctSegmentsList } from '../utils/ductMainLineSegments';
import { NormalizedPoint } from '../types/scalemeter';
import { DuctToolCommitContext } from './types';

/**
 * OFFSET tool — places a 45° jog in the run: the segment gets an OFFSET curve
 * whose depth (mm) is measured from the smallest axis-aligned jog, rounded to
 * 10 mm, and the tool returns to STRAIGHT mode afterwards.
 */

/**
 * Pure: convert the isotropic jog distance into an offset depth in mm,
 * rounded to the nearest 10 mm. Returns undefined without a calibration or
 * for a degenerate jog.
 */
export function computeOffsetJogDepthMm(jogIso: number, mmPerH: number | null): number | undefined {
  return mmPerH && mmPerH > 0 && jogIso > 1e-4
    ? Math.round((jogIso * mmPerH) / 10) * 10
    : undefined;
}

/** Inputs for the offset jog commit. */
export interface OffsetJogContext extends DuctToolCommitContext {
  pt: NormalizedPoint;
  prevPt: NormalizedPoint;
  prevLen: number;
  setDuctPlacementMode: (mode: 'STRAIGHT') => void;
}

/** OFFSET-mode point commit (moved verbatim from the workspace). */
export function commitOffsetJog(ctx: OffsetJogContext): void {
  const {
    pt,
    prevPt,
    prevLen,
    aspect,
    mmPerH,
    activeDuctZone,
    ductMainFallbackMeta,
    setDraftPoints,
    setDraftSegmentCurves,
    setDuctDraftSegments,
    setDuctVertexOverrides,
    setFocusedVertex,
    setActiveDuctZone,
    setDuctPlacementMode,
  } = ctx;
  const segIdx = prevLen - 1;
  const jogIso = Math.min(Math.abs(pt.x - prevPt.x) * aspect, Math.abs(pt.y - prevPt.y));
  const depthMm = computeOffsetJogDepthMm(jogIso, mmPerH);
  setDraftSegmentCurves((prev) => [
    ...prev.filter((c) => c.segmentIndex !== segIdx),
    {
      segmentIndex: segIdx,
      kind: 'OFFSET',
      offsetElbowAngleDeg: 45,
      angleDeg: 45,
      ...(depthMm && depthMm >= 40 ? { offsetDepthMm: depthMm } : {}),
    },
  ]);
  const offsetZoneSpec = buildSegmentSpecFromActiveZone(segIdx, activeDuctZone, ductMainFallbackMeta);
  if (offsetZoneSpec) {
    setDuctDraftSegments((prev) =>
      sanitizeDuctSegmentsList([
        ...prev.filter((s) => s.segmentIndex !== segIdx),
        offsetZoneSpec,
      ])
    );
  }
  setActiveDuctZone((prev) => (prev.name ? { ...prev, name: '' } : prev));
  setDuctVertexOverrides((prev) => ({
    ...prev,
    [prevLen]: {
      vertexIndex: prevLen,
      segmentIndex: segIdx,
      fittingType: 'OFFSET',
      angleDeg: 45,
      offsetDepthMm: depthMm && depthMm >= 40 ? depthMm : undefined,
      detectedFromCad: false,
    },
  }));
  setDraftPoints((prev) => [...prev, pt]);
  setFocusedVertex({ scope: 'DRAFT', vertexIndex: prevLen });
  setDuctPlacementMode('STRAIGHT');
}
