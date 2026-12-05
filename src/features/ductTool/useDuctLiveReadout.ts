import React, { useMemo } from 'react';
import type {
  AppLanguage,
  CadLayerInfo,
  CadTextAnnotation,
  DuctCenterlineSnapResult,
  DuctGaugeGuidelineConfig,
  DuctLineInfoSnapshot,
  DuctSegmentCurve,
  DuctSmartCursorGuide,
  DuctVertexEvent,
  GiantDuctTraceResult,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  RenderedPage,
  SmartDetectedHvacSymbol,
  ToolMode,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import type { SmartDuctDraftMetaState } from '../../components/SmartDuctRunHud';
import {
  computePolylineMetrics,
  convertLength,
  formatNumeric,
} from '../../utils/geometry';
import { resolveDuctLineInfo } from '../../utils/ductLineInfoEngine';
import type {
  CadArcElbowHit,
  CadViewportElbowHighlight,
  SmartDuctDraftAnalysis,
} from '../../utils/smartDuctPathEngine';
import type { TouchAimSnapshot } from './useDuctToolState';

export interface UseDuctLiveReadoutParams {
  renderedPage: RenderedPage | null;
  activeTool: ToolMode;
  editingDuctMeasurement: MeasurementItem | null;
  isPanningGesture: boolean;
  pendingQuickScale: boolean;
  isDuctBoxScanMode: boolean;
  isTouchPressAiming: boolean;
  touchAimState: TouchAimSnapshot | null;
  isDesktopMouseAiming: boolean;
  hoverNorm: NormalizedPoint | null;
  crosshairNorm: NormalizedPoint | null;
  activeTargetNorm: NormalizedPoint | null;
  activeDuctPoints: NormalizedPoint[];
  activeDuctCurves: DuctSegmentCurve[];
  mergedDuctEvents: DuctVertexEvent[];
  activeDuctSmartGuide: DuctSmartCursorGuide | null;
  hoveredCenterline: DuctCenterlineSnapResult | null;
  crosshairCenterlineHit: DuctCenterlineSnapResult | null;
  hoveredGiantDuct: GiantDuctTraceResult | null;
  crosshairGiantDuctHit: GiantDuctTraceResult | null;
  hoveredCadArc: { hit: CadArcElbowHit; label: string } | null;
  hoveredCadElbow: { hit: CadViewportElbowHighlight; label: string } | null;
  crosshairArcElbowHit: CadArcElbowHit | null;
  dwgLayers: CadLayerInfo[];
  cadTextAnnotationsList: CadTextAnnotation[];
  currentCalibration: PageCalibration | undefined;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  ductDraftMeta: SmartDuctDraftMetaState;
  ductSystemManuallySet: boolean;
  ductShapeManuallyLocked: boolean;
  mergedSmartSymbols: SmartDetectedHvacSymbol[];
  smartDuctAnalysis: SmartDuctDraftAnalysis | null;
  getFastRecognitionPool: (probe: NormalizedPoint) => PdfVectorSegment[];
  hiddenLayerIndices: ReadonlySet<number>;
  ductGaugeGuideline: DuctGaugeGuidelineConfig | null | undefined;
  ductInsulationEnabled: boolean;
  ductInsulationThicknessMm: number;
  ductSheetWidthM: number | undefined;
  ductSheetLengthM: number | undefined;
  liveDuctLineInfoRef: React.MutableRefObject<DuctLineInfoSnapshot | null>;
}

export function useDuctLiveReadout({
  renderedPage,
  activeTool,
  editingDuctMeasurement,
  isPanningGesture,
  pendingQuickScale,
  isDuctBoxScanMode,
  isTouchPressAiming,
  touchAimState,
  isDesktopMouseAiming,
  hoverNorm,
  crosshairNorm,
  activeTargetNorm,
  activeDuctPoints,
  activeDuctCurves,
  mergedDuctEvents,
  activeDuctSmartGuide,
  hoveredCenterline,
  crosshairCenterlineHit,
  hoveredGiantDuct,
  crosshairGiantDuctHit,
  hoveredCadArc,
  hoveredCadElbow,
  crosshairArcElbowHit,
  dwgLayers,
  cadTextAnnotationsList,
  currentCalibration,
  displayUnit,
  language,
  ductDraftMeta,
  ductSystemManuallySet,
  ductShapeManuallyLocked,
  mergedSmartSymbols,
  smartDuctAnalysis,
  getFastRecognitionPool,
  hiddenLayerIndices,
  ductGaugeGuideline,
  ductInsulationEnabled,
  ductInsulationThicknessMm,
  ductSheetWidthM,
  ductSheetLengthM,
  liveDuctLineInfoRef,
}: UseDuctLiveReadoutParams) {
  const t = TRANSLATIONS[language];

  const liveDuctLineInfo = useMemo<DuctLineInfoSnapshot | null>(() => {
    if (!renderedPage) return null;
    if (activeTool !== 'DUCT' && editingDuctMeasurement === null) return null;
    if (isPanningGesture || pendingQuickScale || isDuctBoxScanMode) return null;

    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const probeNorm = isTouchPressAiming
      ? (touchAimState?.norm ?? null)
      : isDesktopMouseAiming
        ? hoverNorm
        : (hoverNorm ?? crosshairNorm);

    const widthNum = Number(ductDraftMeta.widthMm);
    const heightNum = Number(ductDraftMeta.heightMm);
    const diaNum = Number(ductDraftMeta.diameterMm);
    const elevNum = Number(ductDraftMeta.elevationMm);
    const cfmNum = Number(ductDraftMeta.cfm);

    const resolvedSegments =
      renderedPage.vectorSegments.length > 0
        ? renderedPage.vectorSegments
        : probeNorm
          ? getFastRecognitionPool(probeNorm)
          : [];
    const resolvedSpatialIndex =
      renderedPage.vectorSegments.length > 0 ? renderedPage.spatialIndex : undefined;

    return resolveDuctLineInfo({
      cursorNorm: probeNorm,
      draftPoints: activeDuctPoints,
      draftCurves: activeDuctCurves,
      draftEvents: mergedDuctEvents,
      corridorGuide: activeDuctSmartGuide,
      centerlineHit: hoveredCenterline ?? crosshairCenterlineHit ?? null,
      giantDuctHit: hoveredGiantDuct ?? crosshairGiantDuctHit ?? null,
      arcElbowHit:
        hoveredCadArc?.hit ??
        (hoveredCadElbow?.hit.kind === 'ARC' ? hoveredCadElbow.hit.arcHit : undefined) ??
        crosshairArcElbowHit ??
        null,
      layers: dwgLayers,
      textAnnotations: cadTextAnnotationsList,
      calibration: currentCalibration,
      displayUnit,
      aspectRatio: aspect,
      language,
      manualMeta: {
        system: ductDraftMeta.system,
        shape: ductDraftMeta.shape,
        widthMm: Number.isFinite(widthNum) && widthNum > 0 ? widthNum : undefined,
        heightMm: Number.isFinite(heightNum) && heightNum > 0 ? heightNum : undefined,
        diameterMm: Number.isFinite(diaNum) && diaNum > 0 ? diaNum : undefined,
        elevationMm:
          ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(elevNum)
            ? elevNum
            : undefined,
        elevationRef: ductDraftMeta.elevationRef,
        cfm: Number.isFinite(cfmNum) && cfmNum > 0 ? cfmNum : undefined,
        sizeTagSource: ductDraftMeta.sizeTagSource,
      },
      systemManuallySet: ductSystemManuallySet,
      shapeManuallyLocked: ductShapeManuallyLocked,
      nearbySymbols: mergedSmartSymbols,
      analysis: smartDuctAnalysis,
      segments: resolvedSegments,
      spatialIndex: resolvedSpatialIndex,
      hiddenLayerIndices,
      gaugeGuideline: ductGaugeGuideline,
      insulationEnabled: ductInsulationEnabled,
      insulationThicknessMm: ductInsulationThicknessMm,
      sheetWidthM: ductSheetWidthM,
      sheetLengthM: ductSheetLengthM,
    });
  }, [
    renderedPage,
    activeTool,
    editingDuctMeasurement,
    isPanningGesture,
    pendingQuickScale,
    isDuctBoxScanMode,
    isTouchPressAiming,
    touchAimState,
    isDesktopMouseAiming,
    hoverNorm,
    crosshairNorm,
    activeDuctPoints,
    activeDuctCurves,
    mergedDuctEvents,
    activeDuctSmartGuide,
    hoveredCenterline,
    crosshairCenterlineHit,
    hoveredGiantDuct,
    crosshairGiantDuctHit,
    hoveredCadArc,
    hoveredCadElbow,
    crosshairArcElbowHit,
    dwgLayers,
    cadTextAnnotationsList,
    currentCalibration,
    displayUnit,
    language,
    ductDraftMeta,
    ductSystemManuallySet,
    ductShapeManuallyLocked,
    mergedSmartSymbols,
    smartDuctAnalysis,
    getFastRecognitionPool,
    hiddenLayerIndices,
    ductGaugeGuideline,
    ductInsulationEnabled,
    ductInsulationThicknessMm,
    ductSheetWidthM,
    ductSheetLengthM,
  ]);
  liveDuctLineInfoRef.current = liveDuctLineInfo;

  const activeDuctSpanLengthText = useMemo(() => {
    if (!renderedPage || activeTool !== 'DUCT' || editingDuctMeasurement) return null;
    if (activeDuctPoints.length === 0) return null;
    const lastPt = activeDuctPoints[activeDuctPoints.length - 1];
    const aspect = renderedPage.width / Math.max(1, renderedPage.height);
    const aimingDist = activeTargetNorm
      ? Math.hypot((activeTargetNorm.x - lastPt.x) * aspect, activeTargetNorm.y - lastPt.y)
      : 0;
    if (activeTargetNorm && aimingDist > 0.002) {
      return computePolylineMetrics(
        [lastPt, activeTargetNorm],
        renderedPage.width,
        renderedPage.height,
        currentCalibration,
        displayUnit,
        language
      ).text;
    }
    if (activeDuctPoints.length >= 2) {
      const lastSec = smartDuctAnalysis?.sections?.[smartDuctAnalysis.sections.length - 1];
      if (lastSec && lastSec.totalLengthMeters > 0) {
        return `${formatNumeric(convertLength(lastSec.totalLengthMeters, 'm', displayUnit))} ${t.units[displayUnit].short}`;
      }
      return computePolylineMetrics(
        activeDuctPoints.slice(-2),
        renderedPage.width,
        renderedPage.height,
        currentCalibration,
        displayUnit,
        language,
        activeDuctCurves.filter((c) => c.segmentIndex === activeDuctPoints.length - 2)
      ).text;
    }
    return null;
  }, [
    renderedPage,
    activeTool,
    editingDuctMeasurement,
    activeDuctPoints,
    activeTargetNorm,
    currentCalibration,
    displayUnit,
    language,
    smartDuctAnalysis,
    activeDuctCurves,
    t.units,
  ]);

  return {
    liveDuctLineInfo,
    activeDuctSpanLengthText,
  };
}
