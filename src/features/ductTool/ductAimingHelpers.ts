import type {
  CadCurvePrimitive,
  CadDetectedShape,
  CadLayerInfo,
  DuctCenterlineSnapResult,
  DuctCorridorBoundary,
  DuctElbowRadiusRef,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSmartCursorGuide,
  DuctSnapMode,
  DuctVertexEvent,
  GiantDuctTraceResult,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  SmartDetectedHvacSymbol,
  SnapResult,
  SpatialIndexLike,
} from '../../types/scalemeter';
import type { SmartDuctDraftMetaState } from '../../components/SmartDuctRunHud';
import { getScaleFactorPerHeight } from '../../utils/geometry';
import {
  CadArcElbowHit,
  CadViewportElbowHighlight,
  findNearestCadArcElbow,
  findNearestCadElbowFromHighlights,
  getEffectiveElbowWidthMm,
} from '../../utils/smartDuctPathEngine';
import {
  getActiveDuctLayersContext,
  getActiveProjectLayerRolesContext,
  isDuctLayer,
  traceGiantDuctLine,
} from '../../utils/hvacDuctTakeoff';
import { resolveSnapToGeometryCenterline } from '../../utils/ductCenterlineEngine';
import { resolveDuctSmartGuide } from '../../utils/hvacSmartSnapGuide';
import {
  ActiveDuctZoneState,
  createActiveDuctZoneFromMeta,
  DuctSnapPolicy,
  MainDuctSizeSnapshot,
} from '../../utils/ductSnapAndReducer';
import { remapDuctSegmentsOnDelete } from '../../utils/ductMainLineSegments';

export function formatCadElbowBadgeLabel(
  elbow: CadViewportElbowHighlight,
  elbowRadiusMode: DuctElbowRadiusRef
): string {
  if (elbow.kind === 'ARC') {
    const rPrimary =
      elbowRadiusMode === 'HEEL' && elbow.heelRadiusMm
        ? `RH${elbow.heelRadiusMm}`
        : elbow.radiusMm && elbow.radiusMm > 0
          ? `R${elbow.radiusMm}`
          : '';
    const rSecondary =
      elbowRadiusMode === 'HEEL'
        ? elbow.radiusMm && elbow.radiusMm !== elbow.heelRadiusMm
          ? `R${elbow.radiusMm}`
          : ''
        : elbow.heelRadiusMm && elbow.heelRadiusMm !== elbow.radiusMm
          ? `RH${elbow.heelRadiusMm}`
          : '';
    const totalArcMm =
      elbowRadiusMode === 'HEEL' && elbow.heelArcLengthMm
        ? elbow.heelArcLengthMm
        : elbow.arcLengthMm;
    const lenTag = totalArcMm ? `L=${totalArcMm}mm` : '';
    return [`${Math.round(elbow.sweepDeg)}°`, rPrimary, rSecondary, lenTag]
      .filter(Boolean)
      .join(' · ');
  }
  return [
    `${Math.round(elbow.sweepDeg)}°`,
    elbow.inferredWidthMm ? `W${elbow.inferredWidthMm}` : '',
    elbow.heelSamples ? 'HEEL' : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

export function formatCadArcElbowBadgeLabel(
  arcHit: CadArcElbowHit,
  elbowRadiusMode: DuctElbowRadiusRef
): string {
  const rPrimary =
    elbowRadiusMode === 'HEEL' && arcHit.heelRadiusMm
      ? `RH${arcHit.heelRadiusMm}`
      : arcHit.radiusMm && arcHit.radiusMm > 0
        ? `R${arcHit.radiusMm}`
        : '';
  const rSecondary =
    elbowRadiusMode === 'HEEL'
      ? arcHit.radiusMm && arcHit.radiusMm !== arcHit.heelRadiusMm
        ? `R${arcHit.radiusMm}`
        : ''
      : arcHit.heelRadiusMm && arcHit.heelRadiusMm !== arcHit.radiusMm
        ? `RH${arcHit.heelRadiusMm}`
        : '';
  const totalArcMm =
    elbowRadiusMode === 'HEEL' && arcHit.heelArcLengthMm
      ? arcHit.heelArcLengthMm
      : arcHit.arcLengthMm;
  const lenTag = totalArcMm ? `L=${totalArcMm}mm` : '';
  return [`${Math.round(arcHit.sweepDeg)}°`, rPrimary, rSecondary, lenTag]
    .filter(Boolean)
    .join(' · ');
}

export function buildCadViewportElbowFromArcHit(
  arcHit: CadArcElbowHit
): CadViewportElbowHighlight {
  return {
    id: 'cad-arc-live',
    kind: 'ARC',
    sweepDeg: arcHit.sweepDeg,
    snapPoint: arcHit.snapPoint,
    startPoint: arcHit.startPoint,
    endPoint: arcHit.endPoint,
    arcSamples: arcHit.arcSamples,
    heelSamples: arcHit.heelSamples,
    throatSamples: arcHit.throatSamples,
    centerPoint: arcHit.centerPoint,
    radiusIso: arcHit.radiusIso,
    radiusMm: arcHit.radiusMm,
    heelRadiusMm: arcHit.heelRadiusMm,
    throatRadiusMm: arcHit.throatRadiusMm,
    inferredWidthIso: arcHit.inferredWidthIso,
    inferredWidthMm: arcHit.inferredWidthMm,
    arcLengthMm: arcHit.arcLengthMm,
    heelArcLengthMm: arcHit.heelArcLengthMm,
    layerIndex: arcHit.curve.layerIndex,
    arcHit,
  };
}

export interface DuctElbowConfidenceContext {
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  calibration?: PageCalibration;
}

/**
 * Confident arc elbow gate for overriding `findMagneticSnap`:
 * 1. Both walls found (concentric arc pair or detected opposite straight wall with confirmed width/samples)
 * 2. On a designated Duct layer (`isDuctLayer`)
 * 3. Sensible elbow radius (normalized bounds, ratio to wall separation, and calibrated mm bounds)
 */
export function isConfidentCadArcElbowHit(
  arcHit: CadArcElbowHit | null | undefined,
  ctx?: DuctElbowConfidenceContext
): arcHit is CadArcElbowHit {
  if (!arcHit) return false;
  if (!Number.isFinite(arcHit.sweepDeg) || arcHit.sweepDeg < 10 || arcHit.sweepDeg > 165) {
    return false;
  }

  // 1. Both walls must be detected in geometry (reject SINGLE_ARC and HUD-width guesses without opposite wall)
  const hasPairedWallsRole =
    arcHit.heelRole === 'CONCENTRIC_PAIR' ||
    arcHit.heelRole === 'OUTER_HEEL_ARC' ||
    arcHit.heelRole === 'INNER_THROAT_ARC';
  const wIso = arcHit.inferredWidthIso;
  if (
    !hasPairedWallsRole ||
    wIso === undefined ||
    !Number.isFinite(wIso) ||
    wIso <= 0.0005 ||
    !arcHit.heelSamples ||
    arcHit.heelSamples.length < 2 ||
    !arcHit.throatSamples ||
    arcHit.throatSamples.length < 2
  ) {
    return false;
  }

  // 2. Must sit on a Duct layer
  const resolvedLayers = ctx?.layers ?? getActiveDuctLayersContext();
  const resolvedRoles = ctx?.layerRoles ?? getActiveProjectLayerRolesContext();
  if (!isDuctLayer(arcHit.curve.layerIndex, resolvedLayers, resolvedRoles)) {
    return false;
  }

  // 3. Sensible radius in isotropic space, relative to duct width, and in calibrated mm
  const rIso = arcHit.radiusIso;
  if (!Number.isFinite(rIso) || rIso < 0.0015 || rIso > 0.25) {
    return false;
  }
  if (rIso < wIso * 0.45 || rIso > wIso * 4) {
    return false;
  }

  const mmPerH = ctx?.calibration ? getScaleFactorPerHeight(ctx.calibration, 'mm') : null;
  const resolvedRadiusMm =
    arcHit.radiusMm ?? (mmPerH && mmPerH > 0 ? Math.round(rIso * mmPerH) : undefined);
  if (resolvedRadiusMm !== undefined && (resolvedRadiusMm < 50 || resolvedRadiusMm > 4500)) {
    return false;
  }
  const resolvedWidthMm =
    arcHit.inferredWidthMm ?? (mmPerH && mmPerH > 0 ? Math.round(wIso * mmPerH) : undefined);
  if (resolvedWidthMm !== undefined && (resolvedWidthMm < 50 || resolvedWidthMm > 3500)) {
    return false;
  }

  return true;
}

/**
 * Confident mitered elbow gate: both inner throat & outer heel corners found, on a Duct layer, sensible size/angle.
 */
export function isConfidentCadMiterElbowHit(
  elbow: CadViewportElbowHighlight | null | undefined,
  ctx?: DuctElbowConfidenceContext
): elbow is CadViewportElbowHighlight {
  if (!elbow || elbow.kind !== 'MITER') return false;
  if (!Number.isFinite(elbow.sweepDeg) || elbow.sweepDeg < 15 || elbow.sweepDeg > 135) {
    return false;
  }
  const wIso = elbow.inferredWidthIso;
  if (
    !elbow.heelCorner ||
    !elbow.throatCorner ||
    wIso === undefined ||
    !Number.isFinite(wIso) ||
    wIso <= 0.001 ||
    wIso > 0.2 ||
    !elbow.heelSamples ||
    elbow.heelSamples.length < 2 ||
    !elbow.throatSamples ||
    elbow.throatSamples.length < 2
  ) {
    return false;
  }

  const resolvedLayers = ctx?.layers ?? getActiveDuctLayersContext();
  const resolvedRoles = ctx?.layerRoles ?? getActiveProjectLayerRolesContext();
  if (!isDuctLayer(elbow.layerIndex, resolvedLayers, resolvedRoles)) {
    return false;
  }

  const mmPerH = ctx?.calibration ? getScaleFactorPerHeight(ctx.calibration, 'mm') : null;
  const resolvedWidthMm =
    elbow.inferredWidthMm ?? (mmPerH && mmPerH > 0 ? Math.round(wIso * mmPerH) : undefined);
  if (resolvedWidthMm !== undefined && (resolvedWidthMm < 50 || resolvedWidthMm > 3500)) {
    return false;
  }

  return true;
}

export function isConfidentCadViewportElbow(
  elbow: CadViewportElbowHighlight | null | undefined,
  ctx?: DuctElbowConfidenceContext
): elbow is CadViewportElbowHighlight {
  if (!elbow) return false;
  if (elbow.kind === 'ARC') {
    if (elbow.arcHit) {
      return isConfidentCadArcElbowHit(elbow.arcHit, ctx);
    }
    const rIso = elbow.radiusIso;
    const wIso = elbow.inferredWidthIso;
    if (
      rIso === undefined ||
      wIso === undefined ||
      !Number.isFinite(rIso) ||
      !Number.isFinite(wIso) ||
      rIso < 0.0015 ||
      rIso > 0.25 ||
      wIso <= 0.0005 ||
      rIso < wIso * 0.45 ||
      rIso > wIso * 4 ||
      !elbow.heelSamples ||
      elbow.heelSamples.length < 2 ||
      !elbow.throatSamples ||
      elbow.throatSamples.length < 2
    ) {
      return false;
    }
    const resolvedLayers = ctx?.layers ?? getActiveDuctLayersContext();
    const resolvedRoles = ctx?.layerRoles ?? getActiveProjectLayerRolesContext();
    if (!isDuctLayer(elbow.layerIndex, resolvedLayers, resolvedRoles)) {
      return false;
    }
    const mmPerH = ctx?.calibration ? getScaleFactorPerHeight(ctx.calibration, 'mm') : null;
    const resolvedRadiusMm =
      elbow.radiusMm ?? (mmPerH && mmPerH > 0 ? Math.round(rIso * mmPerH) : undefined);
    if (resolvedRadiusMm !== undefined && (resolvedRadiusMm < 50 || resolvedRadiusMm > 4500)) {
      return false;
    }
    return true;
  }
  return isConfidentCadMiterElbowHit(elbow, ctx);
}

export interface ResolveDuctElbowSnapTargetParams {
  probe: NormalizedPoint;
  aspect: number;
  pageScreenH: number;
  isCoarse: boolean;
  coarsePx: number;
  ductSnapMode: DuctSnapMode;
  ductPlacementMode: DuctPlacementMode;
  ductPolicy: DuctSnapPolicy | null;
  viewportCadElbows: CadViewportElbowHighlight[];
  curvePrimitives: CadCurvePrimitive[] | undefined;
  vectorSegments: PdfVectorSegment[];
  vectorShapes?: CadDetectedShape[];
  currentCalibration: PageCalibration | undefined;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  hiddenLayerIndices: ReadonlySet<number>;
  ductShape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  ductWidthMmStr: string;
  ductDiameterMmStr: string;
  elbowRadiusMode: DuctElbowRadiusRef;
  allowNon90MiterFallback: boolean;
  /** On click/tap, pass `ductPolicy.arcMaxDistIso` directly; on hover/crosshair uses `Math.min(0.016, 14 / pageH)` fallback */
  directArcMaxDistIso?: number;
  /** On hover, also allows highlight when `ductPlacementMode === 'STRAIGHT'` */
  includeStraightHoverHighlight?: boolean;
}

export interface ResolveDuctElbowSnapTargetResult {
  vpElbow: CadViewportElbowHighlight | null;
  arcHit: CadArcElbowHit | null;
  miterElbowHit: CadViewportElbowHighlight | null;
  nextCadArc: { hit: CadArcElbowHit; label: string } | null;
  nextCadElbow: { hit: CadViewportElbowHighlight; label: string } | null;
}

export function resolveDuctElbowSnapTarget({
  probe,
  aspect,
  pageScreenH,
  isCoarse,
  coarsePx,
  ductSnapMode,
  ductPlacementMode,
  ductPolicy,
  viewportCadElbows,
  curvePrimitives,
  vectorSegments,
  vectorShapes,
  currentCalibration,
  layers,
  layerRoles,
  hiddenLayerIndices,
  ductShape,
  ductWidthMmStr,
  ductDiameterMmStr,
  elbowRadiusMode,
  allowNon90MiterFallback,
  directArcMaxDistIso,
  includeStraightHoverHighlight = false,
}: ResolveDuctElbowSnapTargetParams): ResolveDuctElbowSnapTargetResult {
  const elbowDetectionAllowed =
    ductSnapMode !== 'FREE' &&
    (ductPlacementMode === 'ELBOW_ARC' || ductPlacementMode === 'STRAIGHT');

  if (!elbowDetectionAllowed) {
    return {
      vpElbow: null,
      arcHit: null,
      miterElbowHit: null,
      nextCadArc: null,
      nextCadElbow: null,
    };
  }

  const confidenceCtx: DuctElbowConfidenceContext = {
    layers,
    layerRoles,
    calibration: currentCalibration,
  };

  const elbowSearchIso = Math.max(
    ductPolicy?.arcMaxDistIso ?? 0.016,
    Math.min(0.028, (isCoarse ? coarsePx : 18) / Math.max(1, pageScreenH))
  );

  const confidentViewportElbows =
    viewportCadElbows.length > 0
      ? viewportCadElbows.filter((e) => isConfidentCadViewportElbow(e, confidenceCtx))
      : [];

  const vpElbow =
    confidentViewportElbows.length > 0
      ? findNearestCadElbowFromHighlights(probe, confidentViewportElbows, aspect, elbowSearchIso)
      : null;

  const effW = getEffectiveElbowWidthMm({
    shape: ductShape,
    widthMm: Number(ductWidthMmStr) > 0 ? Number(ductWidthMmStr) : undefined,
    diameterMm: Number(ductDiameterMmStr) > 0 ? Number(ductDiameterMmStr) : undefined,
  });

  const resolvedMaxDistIso =
    directArcMaxDistIso ??
    ductPolicy?.arcMaxDistIso ??
    Math.min(0.016, 14 / Math.max(1, pageScreenH));

  if (includeStraightHoverHighlight) {
    let arcHit: CadArcElbowHit | null = null;
    let miterElbowHit: CadViewportElbowHighlight | null = null;
    let nextCadArc: { hit: CadArcElbowHit; label: string } | null = null;
    let nextCadElbow: { hit: CadViewportElbowHighlight; label: string } | null = null;

    if (vpElbow) {
      const elbowLabel = formatCadElbowBadgeLabel(vpElbow, elbowRadiusMode);
      nextCadElbow = { hit: vpElbow, label: elbowLabel };
      if (vpElbow.kind === 'ARC' && vpElbow.arcHit && isConfidentCadArcElbowHit(vpElbow.arcHit, confidenceCtx)) {
        arcHit = vpElbow.arcHit;
        nextCadArc = { hit: vpElbow.arcHit, label: elbowLabel };
      } else if (isConfidentCadMiterElbowHit(vpElbow, confidenceCtx)) {
        miterElbowHit = vpElbow;
      }
    } else if ((curvePrimitives?.length ?? 0) > 0 || vectorSegments.length >= 4) {
      const rawArcHit = findNearestCadArcElbow(probe, curvePrimitives, {
        aspectRatio: aspect,
        calibration: currentCalibration,
        layers,
        layerRoles,
        hiddenLayerIndices,
        maxDistIso: resolvedMaxDistIso,
        ductWidthMm: effW,
        radiusRef: elbowRadiusMode,
        vectorSegments,
        vectorShapes,
        fallbackElbows: confidentViewportElbows,
        candidateFilter: (cand) => isConfidentCadArcElbowHit(cand, confidenceCtx),
      });
      if (isConfidentCadArcElbowHit(rawArcHit, confidenceCtx)) {
        arcHit = rawArcHit;
        const arcLabel = formatCadArcElbowBadgeLabel(rawArcHit, elbowRadiusMode);
        nextCadArc = { hit: rawArcHit, label: arcLabel };
        nextCadElbow = {
          hit: buildCadViewportElbowFromArcHit(rawArcHit),
          label: arcLabel,
        };
      }
    }

    return { vpElbow, arcHit, miterElbowHit, nextCadArc, nextCadElbow };
  }

  let arcHit: CadArcElbowHit | null = null;
  if (vpElbow?.kind === 'ARC' && vpElbow.arcHit && isConfidentCadArcElbowHit(vpElbow.arcHit, confidenceCtx)) {
    arcHit = vpElbow.arcHit;
  } else {
    const rawArcHit = findNearestCadArcElbow(probe, curvePrimitives, {
      aspectRatio: aspect,
      calibration: currentCalibration,
      layers,
      layerRoles,
      hiddenLayerIndices,
      maxDistIso: resolvedMaxDistIso,
      ductWidthMm: effW,
      radiusRef: elbowRadiusMode,
      vectorSegments,
      vectorShapes,
      fallbackElbows: confidentViewportElbows,
      candidateFilter: (cand) => isConfidentCadArcElbowHit(cand, confidenceCtx),
    });
    if (isConfidentCadArcElbowHit(rawArcHit, confidenceCtx)) {
      arcHit = rawArcHit;
    }
  }

  const miterElbowHit =
    !arcHit &&
    vpElbow?.kind === 'MITER' &&
    isConfidentCadMiterElbowHit(vpElbow, confidenceCtx) &&
    (ductSnapMode === 'CAD' ||
      ductPlacementMode === 'ELBOW_ARC' ||
      (allowNon90MiterFallback && Math.abs(vpElbow.sweepDeg - 90) > 4))
      ? vpElbow
      : null;

  return {
    vpElbow,
    arcHit,
    miterElbowHit,
    nextCadArc: null,
    nextCadElbow: null,
  };
}

export function applyConfidentElbowOverrideToBaseSnap(params: {
  basePoint: NormalizedPoint;
  baseSnap: SnapResult | null;
  arcHit: CadArcElbowHit | null;
  miterElbowHit: CadViewportElbowHighlight | null;
  confidenceCtx?: DuctElbowConfidenceContext;
  preserveStopBoundary?: boolean;
}): {
  point: NormalizedPoint;
  snap: SnapResult | null;
  confidentArcHit: CadArcElbowHit | null;
  confidentMiterElbowHit: CadViewportElbowHighlight | null;
} {
  const {
    basePoint,
    baseSnap,
    arcHit,
    miterElbowHit,
    confidenceCtx,
    preserveStopBoundary = true,
  } = params;

  const confidentArcHit = isConfidentCadArcElbowHit(arcHit, confidenceCtx) ? arcHit : null;
  if (confidentArcHit) {
    return {
      point: confidentArcHit.snapPoint,
      snap: {
        point: confidentArcHit.snapPoint,
        kind: baseSnap?.kind ?? 'EDGE',
        snappedSegment: baseSnap?.snappedSegment,
        centerlineResult: baseSnap?.centerlineResult,
        stopBoundary: preserveStopBoundary ? baseSnap?.stopBoundary : undefined,
        snappedArcSamples: confidentArcHit.arcSamples,
        snappedArcSweepDeg: Math.round(confidentArcHit.sweepDeg),
      },
      confidentArcHit,
      confidentMiterElbowHit: null,
    };
  }

  const confidentMiterElbowHit = isConfidentCadMiterElbowHit(miterElbowHit, confidenceCtx)
    ? miterElbowHit
    : null;
  if (confidentMiterElbowHit) {
    return {
      point: confidentMiterElbowHit.snapPoint,
      snap: {
        point: confidentMiterElbowHit.snapPoint,
        kind: 'INTERSECTION',
        snappedSegment: baseSnap?.snappedSegment,
        centerlineResult: baseSnap?.centerlineResult,
        stopBoundary: baseSnap?.stopBoundary,
        snappedArcSamples: confidentMiterElbowHit.arcSamples,
        snappedArcSweepDeg: Math.round(confidentMiterElbowHit.sweepDeg),
      },
      confidentArcHit: null,
      confidentMiterElbowHit,
    };
  }

  return {
    point: basePoint,
    snap: baseSnap,
    confidentArcHit: null,
    confidentMiterElbowHit: null,
  };
}

export interface ResolveDuctHoverAimingParams {
  rawNorm: NormalizedPoint;
  anchor: NormalizedPoint | null;
  snap: SnapResult | null;
  aspect: number;
  pageScreenH: number;
  isTouchOrPen: boolean;
  isLayerPickerActive: boolean;
  isAiTapMode: boolean;
  isAiTraceMode: boolean;
  pendingQuickScale: boolean;
  activeTool: string;
  ductDrawMode: 'P2P' | 'AUTO';
  ductPlacementMode: DuctPlacementMode;
  ductSnapMode: DuctSnapMode;
  ductStopAtCrossLines: boolean;
  geometrySnapEnabled: boolean;
  hoverMeasureEnabled: boolean;
  draftPointsLength: number;
  fastPool: PdfVectorSegment[];
  fastSpatial: SpatialIndexLike | undefined;
  curvePrimitives: CadCurvePrimitive[] | undefined;
  vectorShapes?: CadDetectedShape[];
  sourceCanvas: HTMLCanvasElement;
  currentCalibration: PageCalibration | undefined;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  hiddenLayerIndices: ReadonlySet<number>;
  ductPolicy: DuctSnapPolicy | null;
  viewportCadElbows: CadViewportElbowHighlight[];
  mergedSymbols: SmartDetectedHvacSymbol[];
  ductShape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  ductWidthMmStr: string;
  ductDiameterMmStr: string;
  elbowRadiusMode: DuctElbowRadiusRef;
}

export interface ResolveDuctHoverAimingResult {
  giantHit: GiantDuctTraceResult | null;
  closestSymbol: SmartDetectedHvacSymbol | null;
  nextCenterline: DuctCenterlineSnapResult | null;
  nextGuide: DuctSmartCursorGuide | null;
  arcHit: CadArcElbowHit | null;
  miterElbowHit: CadViewportElbowHighlight | null;
  nextCadArc: { hit: CadArcElbowHit; label: string } | null;
  nextCadElbow: { hit: CadViewportElbowHighlight; label: string } | null;
}

export function resolveDuctHoverAiming({
  rawNorm,
  anchor,
  snap,
  aspect,
  pageScreenH,
  isTouchOrPen,
  isLayerPickerActive,
  isAiTapMode,
  isAiTraceMode,
  pendingQuickScale,
  activeTool,
  ductDrawMode,
  ductPlacementMode,
  ductSnapMode,
  ductStopAtCrossLines,
  geometrySnapEnabled,
  hoverMeasureEnabled,
  draftPointsLength,
  fastPool,
  fastSpatial,
  curvePrimitives,
  vectorShapes,
  sourceCanvas,
  currentCalibration,
  layers,
  layerRoles,
  hiddenLayerIndices,
  ductPolicy,
  viewportCadElbows,
  mergedSymbols,
  ductShape,
  ductWidthMmStr,
  ductDiameterMmStr,
  elbowRadiusMode,
}: ResolveDuctHoverAimingParams): ResolveDuctHoverAimingResult {
  const giantHit =
    !isLayerPickerActive &&
    !isAiTapMode &&
    !isAiTraceMode &&
    activeTool === 'DUCT' &&
    ductDrawMode === 'AUTO' &&
    draftPointsLength === 0 &&
    !pendingQuickScale &&
    fastPool.length > 0
      ? traceGiantDuctLine(fastPool, rawNorm, {
          aspectRatio: aspect,
          layers,
          layerRoles,
          hiddenLayerIndices,
          spatialIndex: fastSpatial,
          maxPickDistIso: Math.max(0.012, (isTouchOrPen ? 26 : 18) / Math.max(1, pageScreenH)),
          curvePrimitives,
          calibration: currentCalibration,
          preferCenterline: true,
          stopAtCrossLines: ductStopAtCrossLines,
        })
      : null;

  let closestSymbol: SmartDetectedHvacSymbol | null = null;
  if (
    activeTool === 'DUCT' &&
    mergedSymbols.length > 0 &&
    !isLayerPickerActive &&
    !pendingQuickScale
  ) {
    const symTol = Math.max(0.014, (isTouchOrPen ? 26 : 18) / Math.max(1, pageScreenH));
    let closestSymDist = symTol;
    for (const sym of mergedSymbols) {
      const d = Math.hypot((sym.center.x - rawNorm.x) * aspect, sym.center.y - rawNorm.y);
      if (d <= closestSymDist) {
        closestSymDist = d;
        closestSymbol = sym;
      }
    }
  }

  const centerlineAllowed =
    (activeTool === 'DUCT' ? true : geometrySnapEnabled) &&
    !isLayerPickerActive &&
    !isAiTapMode &&
    !isAiTraceMode &&
    !(activeTool === 'DUCT' && ductDrawMode === 'AUTO' && giantHit) &&
    (draftPointsLength === 0 || activeTool === 'DUCT') &&
    !pendingQuickScale &&
    (activeTool === 'DISTANCE' ||
      activeTool === 'DUCT' ||
      activeTool === 'SCALE' ||
      (hoverMeasureEnabled && activeTool === 'PAN'));

  const nextCenterline = centerlineAllowed
    ? (snap?.centerlineResult ??
      resolveSnapToGeometryCenterline(fastPool, rawNorm, {
        aspectRatio: aspect,
        layers,
        layerRoles,
        ductLayersOnly: activeTool === 'DUCT',
        hiddenLayerIndices,
        spatialIndex: fastSpatial,
        sourceCanvas,
        maxSearchIso:
          ductPolicy?.centerlineMaxSearchIso ??
          Math.min(0.02, (isTouchOrPen ? 28 : 20) / Math.max(1, pageScreenH)),
        disableBoundaryTrim: !ductStopAtCrossLines,
      }))
    : null;

  const nextGuide =
    !isLayerPickerActive &&
    !isAiTapMode &&
    !isAiTraceMode &&
    activeTool === 'DUCT' &&
    ductDrawMode === 'P2P' &&
    !pendingQuickScale &&
    fastPool.length > 0
      ? resolveDuctSmartGuide({
          cursorNorm: rawNorm,
          anchor,
          allSegments: fastPool,
          aspectRatio: aspect,
          calibration: currentCalibration,
          layers,
          layerRoles,
          hiddenLayerIndices,
          spatialIndex: fastSpatial,
          sourceCanvas,
          maxSearchIso: ductPolicy?.centerlineMaxSearchIso ?? 0.014,
          stopSnapRadiusIso: Math.min(0.014, (isTouchOrPen ? 18 : 12) / Math.max(1, pageScreenH)),
          stopAtCrossLines: ductStopAtCrossLines,
          precomputedCenterline: nextCenterline,
        })
      : null;

  const elbowRes =
    !isLayerPickerActive &&
    !isAiTapMode &&
    !isAiTraceMode &&
    activeTool === 'DUCT' &&
    ductDrawMode === 'P2P' &&
    ductSnapMode !== 'FREE'
      ? resolveDuctElbowSnapTarget({
          probe: rawNorm,
          aspect,
          pageScreenH,
          isCoarse: isTouchOrPen,
          coarsePx: 28,
          ductSnapMode,
          ductPlacementMode,
          ductPolicy,
          viewportCadElbows,
          curvePrimitives,
          vectorSegments: fastPool,
          vectorShapes,
          currentCalibration,
          layers,
          layerRoles,
          hiddenLayerIndices,
          ductShape,
          ductWidthMmStr,
          ductDiameterMmStr,
          elbowRadiusMode,
          allowNon90MiterFallback: false,
          includeStraightHoverHighlight: true,
        })
      : {
          vpElbow: null,
          arcHit: null,
          miterElbowHit: null,
          nextCadArc: null,
          nextCadElbow: null,
        };

  return {
    giantHit,
    closestSymbol,
    nextCenterline,
    nextGuide,
    arcHit: elbowRes.arcHit,
    miterElbowHit: elbowRes.miterElbowHit,
    nextCadArc: elbowRes.nextCadArc,
    nextCadElbow: elbowRes.nextCadElbow,
  };
}

export interface ResolveDuctCrosshairAimingParams {
  crosshairNorm: NormalizedPoint;
  anchor: NormalizedPoint | null;
  snap: SnapResult | null;
  aspect: number;
  pageH: number;
  isCoarsePointer: boolean;
  isLayerPickerActive: boolean;
  isAiTapMode: boolean;
  isAiTraceMode: boolean;
  activeTool: string;
  ductDrawMode: 'P2P' | 'AUTO';
  ductPlacementMode: DuctPlacementMode;
  ductSnapMode: DuctSnapMode;
  ductStopAtCrossLines: boolean;
  geometrySnapEnabled: boolean;
  draftPointsLength: number;
  pool: PdfVectorSegment[];
  poolSpatial: SpatialIndexLike | undefined;
  curvePrimitives: CadCurvePrimitive[] | undefined;
  vectorShapes?: CadDetectedShape[];
  sourceCanvas: HTMLCanvasElement;
  currentCalibration: PageCalibration | undefined;
  layers?: readonly CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  hiddenLayerIndices: ReadonlySet<number>;
  ductPolicy: DuctSnapPolicy | null;
  viewportCadElbows: CadViewportElbowHighlight[];
  ductShape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  ductWidthMmStr: string;
  ductDiameterMmStr: string;
  elbowRadiusMode: DuctElbowRadiusRef;
}

export interface ResolveDuctCrosshairAimingResult {
  crosshairCadElbow: CadViewportElbowHighlight | null;
  arcElbowHit: CadArcElbowHit | null;
  snappedMiterElbow: CadViewportElbowHighlight | null;
  giantDuctHit: GiantDuctTraceResult | null;
  centerlineHit: DuctCenterlineSnapResult | null;
  ductSmartGuide: DuctSmartCursorGuide | null;
}

export function resolveDuctCrosshairAiming({
  crosshairNorm,
  anchor,
  snap,
  aspect,
  pageH,
  isCoarsePointer,
  isLayerPickerActive,
  isAiTapMode,
  isAiTraceMode,
  activeTool,
  ductDrawMode,
  ductPlacementMode,
  ductSnapMode,
  ductStopAtCrossLines,
  geometrySnapEnabled,
  draftPointsLength,
  pool,
  poolSpatial,
  curvePrimitives,
  vectorShapes,
  sourceCanvas,
  currentCalibration,
  layers,
  layerRoles,
  hiddenLayerIndices,
  ductPolicy,
  viewportCadElbows,
  ductShape,
  ductWidthMmStr,
  ductDiameterMmStr,
  elbowRadiusMode,
}: ResolveDuctCrosshairAimingParams): ResolveDuctCrosshairAimingResult {
  const elbowRes =
    !isLayerPickerActive &&
    !isAiTapMode &&
    !isAiTraceMode &&
    activeTool === 'DUCT' &&
    ductDrawMode === 'P2P'
      ? resolveDuctElbowSnapTarget({
          probe: crosshairNorm,
          aspect,
          pageScreenH: pageH,
          isCoarse: isCoarsePointer,
          coarsePx: 26,
          ductSnapMode,
          ductPlacementMode,
          ductPolicy,
          viewportCadElbows,
          curvePrimitives,
          vectorSegments: pool,
          vectorShapes,
          currentCalibration,
          layers,
          layerRoles,
          hiddenLayerIndices,
          ductShape,
          ductWidthMmStr,
          ductDiameterMmStr,
          elbowRadiusMode,
          allowNon90MiterFallback: true,
          includeStraightHoverHighlight: false,
        })
      : {
          vpElbow: null,
          arcHit: null,
          miterElbowHit: null,
          nextCadArc: null,
          nextCadElbow: null,
        };

  const giantDuctHit =
    !isLayerPickerActive &&
    !isAiTapMode &&
    !isAiTraceMode &&
    draftPointsLength === 0 &&
    activeTool === 'DUCT' &&
    ductDrawMode === 'AUTO' &&
    pool.length > 0
      ? traceGiantDuctLine(pool, crosshairNorm, {
          aspectRatio: aspect,
          layers,
          layerRoles,
          hiddenLayerIndices,
          spatialIndex: poolSpatial,
          maxPickDistIso: Math.max(0.012, (isCoarsePointer ? 26 : 18) / Math.max(1, pageH)),
          curvePrimitives,
          calibration: currentCalibration,
          preferCenterline: true,
          stopAtCrossLines: ductStopAtCrossLines,
        })
      : null;

  const allowCrosshairCenterline = activeTool === 'DUCT' ? true : geometrySnapEnabled;

  const centerlineHit =
    allowCrosshairCenterline &&
    !isLayerPickerActive &&
    !isAiTapMode &&
    !isAiTraceMode &&
    !(activeTool === 'DUCT' && ductDrawMode === 'AUTO' && giantDuctHit) &&
    (draftPointsLength === 0 || activeTool === 'DUCT') &&
    (activeTool === 'DISTANCE' || activeTool === 'DUCT' || activeTool === 'SCALE')
      ? (snap?.centerlineResult ??
        resolveSnapToGeometryCenterline(pool, crosshairNorm, {
          aspectRatio: aspect,
          layers,
          layerRoles,
          ductLayersOnly: activeTool === 'DUCT',
          hiddenLayerIndices,
          spatialIndex: poolSpatial,
          sourceCanvas,
          maxSearchIso:
            ductPolicy?.centerlineMaxSearchIso ??
            Math.min(0.02, (isCoarsePointer ? 28 : 20) / Math.max(1, pageH)),
          disableBoundaryTrim: !ductStopAtCrossLines,
        }))
      : null;

  const ductSmartGuide =
    activeTool === 'DUCT' &&
    ductDrawMode === 'P2P' &&
    !isLayerPickerActive &&
    !isAiTapMode &&
    !isAiTraceMode &&
    pool.length > 0
      ? resolveDuctSmartGuide({
          cursorNorm: crosshairNorm,
          anchor,
          allSegments: pool,
          aspectRatio: aspect,
          calibration: currentCalibration,
          layers,
          layerRoles,
          hiddenLayerIndices,
          spatialIndex: poolSpatial,
          sourceCanvas,
          maxSearchIso: ductPolicy?.centerlineMaxSearchIso ?? 0.014,
          stopSnapRadiusIso: Math.min(0.014, (isCoarsePointer ? 18 : 12) / Math.max(1, pageH)),
          stopAtCrossLines: ductStopAtCrossLines,
        })
      : null;

  return {
    crosshairCadElbow: elbowRes.vpElbow,
    arcElbowHit: elbowRes.arcHit,
    snappedMiterElbow: elbowRes.miterElbowHit,
    giantDuctHit,
    centerlineHit,
    ductSmartGuide,
  };
}

export interface ResolveFirstClickDuctAutoFillParams {
  prevDraftMeta: SmartDuctDraftMetaState;
  prevZone: ActiveDuctZoneState;
  liveInfo: DuctLineInfoSnapshot | null | undefined;
  centerlineWidthIso?: number;
  arcHit: CadArcElbowHit | null;
  currentCalibration: PageCalibration | undefined;
  ductSystemManuallySet: boolean;
  ductShapeManuallyLocked: boolean;
}

export interface ResolveFirstClickDuctAutoFillResult {
  nextDraftMeta: SmartDuctDraftMetaState;
  nextZone: ActiveDuctZoneState;
  resolvedInferredWidthMm: number | undefined;
  metaChanged: boolean;
}

export function resolveFirstClickDuctAutoFill({
  prevDraftMeta,
  prevZone,
  liveInfo,
  centerlineWidthIso,
  arcHit,
  currentCalibration,
  ductSystemManuallySet,
  ductShapeManuallyLocked,
}: ResolveFirstClickDuctAutoFillParams): ResolveFirstClickDuctAutoFillResult {
  let nextMeta: SmartDuctDraftMetaState = { ...prevDraftMeta };
  let metaChanged = false;

  if (liveInfo) {
    if (!ductSystemManuallySet && liveInfo.systemInferredFromCad && liveInfo.system !== 'OTHER') {
      if (nextMeta.system !== liveInfo.system) {
        nextMeta.system = liveInfo.system;
        metaChanged = true;
      }
    }

    if (
      !ductShapeManuallyLocked &&
      nextMeta.shape !== liveInfo.shape &&
      liveInfo.shapeSource !== 'MANUAL'
    ) {
      nextMeta.shape = liveInfo.shape;
      metaChanged = true;
    }

    const manualLocked = nextMeta.sizeTagSource === 'MANUAL';
    if (!manualLocked) {
      const hasExistingSize = Boolean(nextMeta.widthMm || nextMeta.diameterMm);
      const shouldApplySize =
        liveInfo.sizeSource !== 'NONE' && (!hasExistingSize || liveInfo.sizeSource === 'CAD_TAG');
      if (shouldApplySize) {
        if (!ductShapeManuallyLocked) {
          nextMeta.shape = liveInfo.shape;
        }
        if (liveInfo.shape === 'ROUND' || liveInfo.shape === 'FLEX') {
          if (liveInfo.diameterMm) nextMeta.diameterMm = String(liveInfo.diameterMm);
          nextMeta.widthMm = '';
          nextMeta.heightMm = '';
        } else {
          if (liveInfo.widthMm) nextMeta.widthMm = String(liveInfo.widthMm);
          if (liveInfo.heightMm) nextMeta.heightMm = String(liveInfo.heightMm);
          nextMeta.diameterMm = '';
        }
        nextMeta.sizeTagSource =
          liveInfo.sizeSource === 'CAD_TAG' ? 'AUTO_TEXT' : 'AUTO_WALL_WIDTH';
        metaChanged = true;
      }
    }

    if (!nextMeta.elevationMm && liveInfo.elevationMm !== undefined) {
      nextMeta.elevationMm = String(liveInfo.elevationMm);
      if (liveInfo.elevationRef) {
        nextMeta.elevationRef = liveInfo.elevationRef;
      }
      metaChanged = true;
    } else if (
      (!nextMeta.elevationRef || nextMeta.elevationRef === 'CL') &&
      liveInfo.elevationRef &&
      liveInfo.elevationRef !== nextMeta.elevationRef &&
      nextMeta.elevationMm === String(liveInfo.elevationMm ?? '')
    ) {
      nextMeta.elevationRef = liveInfo.elevationRef;
      metaChanged = true;
    }

    if (!nextMeta.cfm && liveInfo.cfm !== undefined) {
      nextMeta.cfm = String(liveInfo.cfm);
      metaChanged = true;
    }
  }

  const effectiveCenterlineWidthIso =
    centerlineWidthIso && centerlineWidthIso > 0 ? centerlineWidthIso : arcHit?.inferredWidthIso;
  let resolvedInferredWidthMm: number | undefined = arcHit?.inferredWidthMm;

  if (
    effectiveCenterlineWidthIso &&
    effectiveCenterlineWidthIso > 0 &&
    !nextMeta.widthMm &&
    nextMeta.sizeTagSource !== 'MANUAL' &&
    currentCalibration
  ) {
    const mmPerH = getScaleFactorPerHeight(currentCalibration, 'mm');
    if (mmPerH && mmPerH > 0) {
      const estW =
        arcHit?.inferredWidthMm ??
        Math.round((effectiveCenterlineWidthIso * mmPerH) / 25) * 25;
      if (estW >= 100 && estW <= 3000) {
        resolvedInferredWidthMm = estW;
        if (nextMeta.shape === 'RECTANGULAR') {
          nextMeta = {
            ...nextMeta,
            widthMm: String(estW),
            sizeTagSource: 'AUTO_WALL_WIDTH',
          };
          metaChanged = true;
        }
      }
    }
  }

  const nextZone = metaChanged ? createActiveDuctZoneFromMeta(nextMeta) : prevZone;
  return {
    nextDraftMeta: nextMeta,
    nextZone,
    resolvedInferredWidthMm,
    metaChanged,
  };
}

/**
 * Resolves the exact `ELBOW_ARC` segment curve owning `vertexIndex`.
 * Prefers `preferredSegmentIndex`, then the incoming segment (`vertexIndex - 1`), then outgoing (`vertexIndex`).
 */
export function findElbowArcCurveForVertex(
  curves: DuctSegmentCurve[] | undefined,
  vertexIndex: number,
  preferredSegmentIndex?: number
): DuctSegmentCurve | null {
  if (!curves || curves.length === 0) return null;
  if (preferredSegmentIndex !== undefined) {
    const preferred = curves.find(
      (c) => c.kind === 'ELBOW_ARC' && c.segmentIndex === preferredSegmentIndex
    );
    if (preferred) return preferred;
  }
  const incoming = curves.find(
    (c) => c.kind === 'ELBOW_ARC' && c.segmentIndex === vertexIndex - 1
  );
  if (incoming) return incoming;
  const outgoing = curves.find((c) => c.kind === 'ELBOW_ARC' && c.segmentIndex === vertexIndex);
  return outgoing ?? null;
}

export function buildCenterlineAutoDuctMeta(
  lineInfo: DuctLineInfoSnapshot | null | undefined,
  elbowRadiusMode: DuctElbowRadiusRef
): DuctRunMetadata | undefined {
  if (!lineInfo) return undefined;
  return {
    system: lineInfo.system,
    shape: lineInfo.shape,
    widthMm: lineInfo.widthMm,
    heightMm: lineInfo.heightMm,
    diameterMm: lineInfo.diameterMm,
    elevationMm: lineInfo.elevationMm,
    elevationRef: lineInfo.elevationRef,
    cfm: lineInfo.cfm,
    elbowRadiusMode,
    events: [],
  };
}

export function shouldSuppressStopBoundaryForArc(
  arcHit: CadArcElbowHit | null | undefined,
  stopBoundary: DuctCorridorBoundary | null | undefined
): DuctCorridorBoundary | null {
  if (arcHit) return null;
  return stopBoundary ?? null;
}

export interface UndoLastDuctDraftPointResult {
  handledPendingArcApex: boolean;
  changed: boolean;
  nextPoints: NormalizedPoint[];
  nextCurves: DuctSegmentCurve[];
  nextSegs: DuctSegmentSpec[];
  nextZone: ActiveDuctZoneState;
  nextOverrides: Record<number, Partial<DuctVertexEvent>>;
}

export function undoLastDuctDraftPointState(params: {
  draftPoints: NormalizedPoint[];
  draftSegmentCurves: DuctSegmentCurve[];
  ductDraftSegments: DuctSegmentSpec[];
  ductDraftMeta: SmartDuctDraftMetaState;
  ductVertexOverrides: Record<number, Partial<DuctVertexEvent>>;
  pendingArcApex: NormalizedPoint | null;
}): UndoLastDuctDraftPointResult {
  const {
    draftPoints,
    draftSegmentCurves,
    ductDraftSegments,
    ductDraftMeta,
    ductVertexOverrides,
    pendingArcApex,
  } = params;

  if (pendingArcApex) {
    return {
      handledPendingArcApex: true,
      changed: true,
      nextPoints: draftPoints,
      nextCurves: draftSegmentCurves,
      nextSegs: ductDraftSegments,
      nextZone: createActiveDuctZoneFromMeta(ductDraftMeta),
      nextOverrides: ductVertexOverrides,
    };
  }
  if (draftPoints.length === 0) {
    return {
      handledPendingArcApex: false,
      changed: false,
      nextPoints: draftPoints,
      nextCurves: draftSegmentCurves,
      nextSegs: ductDraftSegments,
      nextZone: createActiveDuctZoneFromMeta(ductDraftMeta),
      nextOverrides: ductVertexOverrides,
    };
  }

  const remIdx = draftPoints.length - 1;
  const remainingCount = remIdx;
  const nextPoints = draftPoints.slice(0, -1);
  const nextCurves = draftSegmentCurves.filter((c) => c.segmentIndex < Math.max(0, remIdx - 1));
  const nextSegs = remapDuctSegmentsOnDelete(ductDraftSegments, remIdx, remIdx);
  let nextZone = createActiveDuctZoneFromMeta(ductDraftMeta);

  if (remainingCount > 1) {
    const lastRemSeg = nextSegs.find((s) => s.segmentIndex === remainingCount - 2);
    if (lastRemSeg) {
      nextZone = {
        name: '',
        shape: lastRemSeg.shape ?? ductDraftMeta.shape,
        widthMm: lastRemSeg.widthMm ? String(lastRemSeg.widthMm) : ductDraftMeta.widthMm,
        heightMm: lastRemSeg.heightMm ? String(lastRemSeg.heightMm) : ductDraftMeta.heightMm,
        diameterMm: lastRemSeg.diameterMm
          ? String(lastRemSeg.diameterMm)
          : ductDraftMeta.diameterMm,
        elevationMm:
          lastRemSeg.elevationMm !== undefined
            ? String(lastRemSeg.elevationMm)
            : ductDraftMeta.elevationMm,
        elevationRef: lastRemSeg.elevationRef ?? ductDraftMeta.elevationRef,
        cfm: lastRemSeg.cfm !== undefined ? String(lastRemSeg.cfm) : ductDraftMeta.cfm,
        isOverriddenFromMain: true,
      };
    }
  }

  const nextOverrides = { ...ductVertexOverrides };
  delete nextOverrides[remIdx];

  return {
    handledPendingArcApex: false,
    changed: true,
    nextPoints,
    nextCurves,
    nextSegs,
    nextZone,
    nextOverrides,
  };
}

/**
 * Prevents top-bar main duct size edits from blindly overwriting segment 0 when segment 0
 * already carries an explicit CAD/AI/MANUAL spec that differs from `prevMain`.
 */
export function canForceFirstSegmentMainEdit(
  segments: DuctSegmentSpec[] | undefined,
  prevMain: MainDuctSizeSnapshot
): boolean {
  const seg0 = segments?.find((s) => s.segmentIndex === 0);
  if (!seg0) return true;
  if (seg0.source === 'MANUAL' || seg0.source === 'AI' || seg0.source === 'CAD') {
    const segRound = (seg0.shape ?? prevMain.shape) !== 'RECTANGULAR';
    if (segRound) {
      if (
        seg0.diameterMm !== undefined &&
        prevMain.diameterMm !== undefined &&
        Math.round(seg0.diameterMm) !== Math.round(prevMain.diameterMm)
      ) {
        return false;
      }
    } else {
      if (
        (seg0.widthMm !== undefined &&
          prevMain.widthMm !== undefined &&
          Math.round(seg0.widthMm) !== Math.round(prevMain.widthMm)) ||
        (seg0.heightMm !== undefined &&
          prevMain.heightMm !== undefined &&
          Math.round(seg0.heightMm) !== Math.round(prevMain.heightMm))
      ) {
        return false;
      }
    }
  }
  return true;
}
