import {
  CadLayerInfo,
  DuctCenterlineSnapResult,
  DuctCorridorBoundary,
  DuctSmartCursorGuide,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  SpatialIndexLike,
} from '../types/scalemeter';
import { getScaleFactorPerHeight, isotropicDistance } from './geometry';
import { resolveSnapToGeometryCenterline } from './ductCenterlineEngine';

export interface ResolveDuctSmartGuideInput {
  cursorNorm: NormalizedPoint;
  anchor?: NormalizedPoint | null;
  allSegments: PdfVectorSegment[];
  aspectRatio: number;
  calibration?: PageCalibration;
  hiddenLayerIndices?: ReadonlySet<number>;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  spatialIndex?: SpatialIndexLike;
  sourceCanvas?: HTMLCanvasElement | null;
  maxSearchIso?: number;
  /** Magnetic capture radius onto a crossing stop-line intersection */
  stopSnapRadiusIso?: number;
  /** Whether horizontal/transverse crossing lines should clip & stop duct corridors (default true) */
  stopAtCrossLines?: boolean;
  /** Optional already-computed centerline hit at the same cursor position to avoid redundant segment scans */
  precomputedCenterline?: DuctCenterlineSnapResult | null;
}

/**
 * Resolves a magnetic cursor guide inside/near any double-wall CAD or raster duct:
 * - Keeps cursor locked on the true duct centerline
 * - Snaps crisply onto horizontal/transverse stop-line intersections when approached
 * - Identifies the upcoming Stop Line / End Cap / Offset Step ahead of `anchor`
 * - Previews lateral Z/S-offset jogs when a shifted continuation corridor sits past a stop line
 */
export function resolveDuctSmartGuide(
  input: ResolveDuctSmartGuideInput
): DuctSmartCursorGuide | null {
  const {
    cursorNorm,
    anchor = null,
    allSegments,
    aspectRatio,
    calibration,
    hiddenLayerIndices,
    layers,
    layerRoles,
    spatialIndex,
    sourceCanvas,
    maxSearchIso = 0.038,
    stopSnapRadiusIso = 0.018,
    stopAtCrossLines = true,
    precomputedCenterline,
  } = input;

  const aspect = Math.max(0.05, aspectRatio || 1);
  const cl =
    precomputedCenterline !== undefined
      ? precomputedCenterline
      : resolveSnapToGeometryCenterline(allSegments, cursorNorm, {
          aspectRatio: aspect,
          hiddenLayerIndices,
          layers,
          layerRoles,
          ductLayersOnly: true,
          spatialIndex,
          sourceCanvas,
          maxSearchIso,
          disableBoundaryTrim: !stopAtCrossLines,
        });

  if (!cl) return null;

  const boundaries: DuctCorridorBoundary[] = [];
  if (cl.startBoundary) boundaries.push(cl.startBoundary);
  if (cl.endBoundary) boundaries.push(cl.endBoundary);

  // Check if cursor is directly near a horizontal/transverse stop-line intersection
  let nearestStopHit: { boundary: DuctCorridorBoundary; dist: number } | null = null;
  for (const b of boundaries) {
    const d = isotropicDistance(cursorNorm, b.stopPoint, aspect);
    if (d <= stopSnapRadiusIso && (!nearestStopHit || d < nearestStopHit.dist)) {
      nearestStopHit = { boundary: b, dist: d };
    }
  }

  // Pick the upcoming stop line relative to anchor -> cursor (or closest ahead if no anchor)
  let upcomingStop: DuctCorridorBoundary | null = null;
  if (nearestStopHit) {
    upcomingStop = nearestStopHit.boundary;
  } else if (anchor && boundaries.length > 0) {
    const dirX = (cursorNorm.x - anchor.x) * aspect;
    const dirY = cursorNorm.y - anchor.y;
    const dirLen = Math.hypot(dirX, dirY);
    if (dirLen > 1e-4) {
      const ux = dirX / dirLen;
      const uy = dirY / dirLen;
      let bestScore = -Infinity;
      for (const b of boundaries) {
        const bx = (b.stopPoint.x - anchor.x) * aspect;
        const by = b.stopPoint.y - anchor.y;
        const proj = bx * ux + by * uy;
        if (proj > 0.002) {
          // Prefer boundaries lying ahead of anchor along cursor direction, nearest to cursor
          const cursorDist = isotropicDistance(cursorNorm, b.stopPoint, aspect);
          const score = 1 - cursorDist * 4;
          if (score > bestScore) {
            bestScore = score;
            upcomingStop = b;
          }
        }
      }
    }
    if (!upcomingStop) {
      upcomingStop = cl.endBoundary ?? cl.startBoundary ?? null;
    }
  } else {
    // Pick boundary closer to cursor along centerline
    if (cl.startBoundary && cl.endBoundary) {
      const ds = isotropicDistance(cursorNorm, cl.startBoundary.stopPoint, aspect);
      const de = isotropicDistance(cursorNorm, cl.endBoundary.stopPoint, aspect);
      upcomingStop = de <= ds ? cl.endBoundary : cl.startBoundary;
    } else {
      upcomingStop = cl.endBoundary ?? cl.startBoundary ?? null;
    }
  }

  const snappedPoint = nearestStopHit ? nearestStopHit.boundary.stopPoint : cl.snappedPoint;
  const snapMode: DuctSmartCursorGuide['snapMode'] = nearestStopHit
    ? nearestStopHit.boundary.kind === 'OFFSET_STEP'
      ? 'OFFSET_TARGET'
      : 'STOP_LINE'
    : 'CENTERLINE';

  let offsetJogPreview: DuctSmartCursorGuide['offsetJogPreview'];
  if (
    upcomingStop &&
    upcomingStop.kind === 'OFFSET_STEP' &&
    upcomingStop.offsetNextCenterline &&
    upcomingStop.offsetShiftIso
  ) {
    const mmPerH = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
    offsetJogPreview = {
      stopPoint: upcomingStop.stopPoint,
      jogPoint: upcomingStop.offsetNextCenterline[0],
      nextPoint: upcomingStop.offsetNextCenterline[1],
      shiftIso: upcomingStop.offsetShiftIso,
      ...(mmPerH && mmPerH > 0
        ? { shiftMm: Math.round((upcomingStop.offsetShiftIso * mmPerH) / 5) * 5 }
        : {}),
    };
  }

  return {
    snappedPoint,
    snapMode,
    corridorCenterline: cl.centerline,
    wall1: cl.wall1,
    wall2: cl.wall2,
    widthNormIso: cl.widthNormIso,
    layerIndex: cl.layerIndex,
    upcomingStop,
    startBoundary: cl.startBoundary ?? null,
    ...(offsetJogPreview ? { offsetJogPreview } : {}),
  };
}

/**
 * Resolves the 1-click advance target from the current DuctSmartCursorGuide:
 * - If no draft anchor yet and a bounded segment exists, returns the full trimmed centerline `[start, end]`.
 * - If a draft anchor exists and an upcoming horizontal/transverse stop line exists, advances directly to `[upcomingStop.stopPoint]`.
 */
export function resolveOneClickCorridorAdvance(
  guide: DuctSmartCursorGuide | null,
  hasDraftAnchor: boolean
): { points: NormalizedPoint[]; kind: 'BOUNDED_SEGMENT' | 'STOP_POINT' } | null {
  if (!guide) return null;
  if (!hasDraftAnchor) {
    return {
      points: [guide.corridorCenterline[0], guide.corridorCenterline[1]],
      kind: 'BOUNDED_SEGMENT',
    };
  }
  if (guide.upcomingStop) {
    return {
      points: [guide.upcomingStop.stopPoint],
      kind: 'STOP_POINT',
    };
  }
  return null;
}
