import type {
  CadCurvePrimitive,
  DuctCenterlineSnapResult,
  DuctElbowRadiusRef,
  DuctPlacementMode,
  DuctSmartCursorGuide,
  DuctSnapMode,
  GiantDuctTraceResult,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  SmartDetectedHvacSymbol,
  SnapResult,
  SpatialIndexLike,
} from '../../types/scalemeter';
import {
  CadArcElbowHit,
  CadViewportElbowHighlight,
  findNearestCadArcElbow,
  findNearestCadElbowFromHighlights,
  getEffectiveElbowWidthMm,
} from '../../utils/smartDuctPathEngine';
import { traceGiantDuctLine } from '../../utils/hvacDuctTakeoff';
import { resolveSnapToGeometryCenterline } from '../../utils/ductCenterlineEngine';
import { resolveDuctSmartGuide } from '../../utils/hvacSmartSnapGuide';
import type { DuctSnapPolicy } from '../../utils/ductSnapAndReducer';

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
    arcHit,
  };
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
  currentCalibration: PageCalibration | undefined;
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
  currentCalibration,
  hiddenLayerIndices,
  ductShape,
  ductWidthMmStr,
  ductDiameterMmStr,
  elbowRadiusMode,
  allowNon90MiterFallback,
  directArcMaxDistIso,
  includeStraightHoverHighlight = false,
}: ResolveDuctElbowSnapTargetParams): ResolveDuctElbowSnapTargetResult {
  if (ductSnapMode === 'FREE') {
    return {
      vpElbow: null,
      arcHit: null,
      miterElbowHit: null,
      nextCadArc: null,
      nextCadElbow: null,
    };
  }

  const elbowSearchIso = Math.max(
    ductPolicy?.arcMaxDistIso ?? 0.016,
    Math.min(0.028, (isCoarse ? coarsePx : 18) / Math.max(1, pageScreenH))
  );

  const canCheckVpElbow = includeStraightHoverHighlight
    ? viewportCadElbows.length > 0
    : (ductPlacementMode === 'ELBOW_ARC' || ductPlacementMode === 'STRAIGHT') &&
      viewportCadElbows.length > 0;

  const vpElbow = canCheckVpElbow
    ? findNearestCadElbowFromHighlights(probe, viewportCadElbows, aspect, elbowSearchIso)
    : null;

  const effW = getEffectiveElbowWidthMm({
    shape: ductShape,
    widthMm: Number(ductWidthMmStr) > 0 ? Number(ductWidthMmStr) : undefined,
    diameterMm: Number(ductDiameterMmStr) > 0 ? Number(ductDiameterMmStr) : undefined,
  });

  if (includeStraightHoverHighlight) {
    let arcHit: CadArcElbowHit | null = null;
    let miterElbowHit: CadViewportElbowHighlight | null = null;
    let nextCadArc: { hit: CadArcElbowHit; label: string } | null = null;
    let nextCadElbow: { hit: CadViewportElbowHighlight; label: string } | null = null;

    const canHighlightOrSnap =
      Boolean(ductPolicy?.allowArcElbowSnap) ||
      (ductPlacementMode === 'STRAIGHT' && Boolean(vpElbow));

    if (vpElbow && canHighlightOrSnap) {
      const elbowLabel = formatCadElbowBadgeLabel(vpElbow, elbowRadiusMode);
      nextCadElbow = { hit: vpElbow, label: elbowLabel };
      if (vpElbow.kind === 'ARC' && vpElbow.arcHit && Boolean(ductPolicy?.allowArcElbowSnap)) {
        arcHit = vpElbow.arcHit;
        nextCadArc = { hit: vpElbow.arcHit, label: elbowLabel };
      } else if (ductSnapMode === 'CAD' || ductPlacementMode === 'ELBOW_ARC') {
        miterElbowHit = vpElbow;
      }
    } else if (
      Boolean(ductPolicy?.allowArcElbowSnap) &&
      ((curvePrimitives?.length ?? 0) > 0 || vectorSegments.length >= 4)
    ) {
      arcHit = findNearestCadArcElbow(probe, curvePrimitives, {
        aspectRatio: aspect,
        calibration: currentCalibration,
        hiddenLayerIndices,
        maxDistIso:
          directArcMaxDistIso ??
          ductPolicy?.arcMaxDistIso ??
          Math.min(0.016, 14 / Math.max(1, pageScreenH)),
        ductWidthMm: effW,
        radiusRef: elbowRadiusMode,
        vectorSegments,
        fallbackElbows: viewportCadElbows,
      });
      if (arcHit) {
        const arcLabel = formatCadArcElbowBadgeLabel(arcHit, elbowRadiusMode);
        nextCadArc = { hit: arcHit, label: arcLabel };
        nextCadElbow = {
          hit: buildCadViewportElbowFromArcHit(arcHit),
          label: arcLabel,
        };
      }
    }

    return { vpElbow, arcHit, miterElbowHit, nextCadArc, nextCadElbow };
  }

  const arcHit = ductPolicy?.allowArcElbowSnap
    ? vpElbow?.kind === 'ARC' && vpElbow.arcHit
      ? vpElbow.arcHit
      : findNearestCadArcElbow(probe, curvePrimitives, {
          aspectRatio: aspect,
          calibration: currentCalibration,
          hiddenLayerIndices,
          maxDistIso:
            directArcMaxDistIso ??
            ductPolicy?.arcMaxDistIso ??
            Math.min(0.016, 14 / Math.max(1, pageScreenH)),
          ductWidthMm: effW,
          radiusRef: elbowRadiusMode,
          vectorSegments,
          fallbackElbows: viewportCadElbows,
        })
    : null;

  const miterElbowHit =
    !arcHit &&
    vpElbow?.kind === 'MITER' &&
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
  sourceCanvas: HTMLCanvasElement;
  currentCalibration: PageCalibration | undefined;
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
  sourceCanvas,
  currentCalibration,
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
          currentCalibration,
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
  sourceCanvas: HTMLCanvasElement;
  currentCalibration: PageCalibration | undefined;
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
  sourceCanvas,
  currentCalibration,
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
          currentCalibration,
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
