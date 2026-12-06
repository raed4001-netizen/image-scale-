import React, { useEffect, useMemo, useState } from 'react';
import type {
  AppLanguage,
  CadLayerInfo,
  CadTextAnnotation,
  DuctElbowRadiusRef,
  PageCalibration,
  ProjectLayerRolesMap,
  RenderedPage,
  SmartDetectedDuctLine,
  SmartDetectedHvacSymbol,
  SmartViewportDuctScan,
  ToolMode,
} from '../../types/scalemeter';
import type { DwgScene } from '../../utils/dwgEngine';
import { computeViewportNormBounds } from '../../utils/geometry';
import { extractVectorSegmentsFromGpuBuffers } from '../../utils/hvacDuctTakeoff';
import {
  CadViewportElbowHighlight,
  getEffectiveElbowWidthMm,
  scanCadElbowsInViewport,
} from '../../utils/smartDuctPathEngine';
import { scanViewportSmartDuctsAndSymbols } from '../../utils/smartDuctViewportEngine';

export interface SmartScanAiOverlayState {
  ductLines: SmartDetectedDuctLine[];
  symbols: SmartDetectedHvacSymbol[];
  summary?: string;
}

export interface MergedSmartViewportState {
  ductLines: SmartDetectedDuctLine[];
  symbols: SmartDetectedHvacSymbol[];
  shapeCounts: { RECTANGULAR: number; ROUND: number; FLEX: number };
  symbolCounts: {
    DIFFUSER: number;
    VAV: number;
    FCU: number;
    DAMPER: number;
    REDUCER: number;
    TEE: number;
  };
}

export interface UseDuctViewportScannersParams {
  activeTool: ToolMode;
  renderedPage: RenderedPage | null;
  isPanningGesture: boolean;
  isGesturingFast: boolean;
  pendingQuickScale: boolean;
  pan: { x: number; y: number };
  zoom: number;
  viewportSize: { width: number; height: number };
  activeDwgScene: DwgScene | undefined;
  dwgLayers: CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  cadTextAnnotationsList: CadTextAnnotation[];
  hiddenLayerIndices: ReadonlySet<number>;
  currentCalibration: PageCalibration | undefined;
  language: AppLanguage;
  cadHydrationRev: number;
  isCoarsePointer: boolean;
  isMobileProfile: boolean;
  ductShape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  ductWidthMm: string;
  ductDiameterMm: string;
  ductElbowRadiusMode: DuctElbowRadiusRef;
  smartViewportScan: SmartViewportDuctScan | null;
  setSmartViewportScan: React.Dispatch<React.SetStateAction<SmartViewportDuctScan | null>>;
  smartScanAiOverlay: SmartScanAiOverlayState | null;
  onClearSmartSymbolHover?: () => void;
}

export function useDuctViewportScanners({
  activeTool,
  renderedPage,
  isPanningGesture,
  isGesturingFast,
  pendingQuickScale,
  pan,
  zoom,
  viewportSize,
  activeDwgScene,
  dwgLayers,
  layerRoles,
  cadTextAnnotationsList,
  hiddenLayerIndices,
  currentCalibration,
  language,
  cadHydrationRev,
  isCoarsePointer,
  isMobileProfile,
  ductShape,
  ductWidthMm,
  ductDiameterMm,
  ductElbowRadiusMode,
  smartViewportScan,
  setSmartViewportScan,
  smartScanAiOverlay,
  onClearSmartSymbolHover,
}: UseDuctViewportScannersParams) {
  const onClearSmartSymbolHoverRef = React.useRef(onClearSmartSymbolHover);
  onClearSmartSymbolHoverRef.current = onClearSmartSymbolHover;
  // Merged live viewport smart detection (local vector/geometry scan + optional AI overlay)
  const mergedSmartViewport = useMemo<MergedSmartViewportState>(() => {
    const baseLines = smartViewportScan?.ductLines ?? [];
    const baseSymbols = smartViewportScan?.symbols ?? [];
    const aiLines = smartScanAiOverlay?.ductLines ?? [];
    const aiSymbols = smartScanAiOverlay?.symbols ?? [];
    const ductLines = aiLines.length > 0 ? [...baseLines, ...aiLines] : baseLines;
    const symbols = aiSymbols.length > 0 ? [...baseSymbols, ...aiSymbols] : baseSymbols;
    const shapeCounts = { RECTANGULAR: 0, ROUND: 0, FLEX: 0 };
    for (const l of ductLines) shapeCounts[l.shape]++;
    const symbolCounts = { DIFFUSER: 0, VAV: 0, FCU: 0, DAMPER: 0, REDUCER: 0, TEE: 0 };
    for (const s of symbols) symbolCounts[s.category]++;
    return { ductLines, symbols, shapeCounts, symbolCounts };
  }, [smartViewportScan, smartScanAiOverlay]);

  useEffect(() => {
    if (
      activeTool !== 'DUCT' ||
      !renderedPage ||
      isPanningGesture ||
      isGesturingFast ||
      pendingQuickScale
    ) {
      if (activeTool !== 'DUCT') {
        setSmartViewportScan(null);
        onClearSmartSymbolHoverRef.current?.();
      }
      return;
    }

    const timer = window.setTimeout(() => {
      const visBounds = computeViewportNormBounds(
        pan.x,
        pan.y,
        zoom,
        viewportSize.width,
        viewportSize.height,
        renderedPage.width,
        renderedPage.height
      );
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const hasRawSegs = renderedPage.vectorSegments.length > 0;
      const scanSegs = hasRawSegs
        ? renderedPage.vectorSegments
        : extractVectorSegmentsFromGpuBuffers({
            gpuLineCoords: activeDwgScene?.gpuLineCoords,
            gpuLineLayers: activeDwgScene?.gpuLineLayers,
            gpuLineVertexCount: activeDwgScene?.gpuLineVertexCount,
            gpuBlockInstances: activeDwgScene?.blockInstances,
            fallbackSegments: [],
            hiddenLayerIndices,
            boundsRect: {
              x: visBounds.minX,
              y: visBounds.minY,
              w: Math.max(0.05, visBounds.maxX - visBounds.minX),
              h: Math.max(0.05, visBounds.maxY - visBounds.minY),
            },
            aspectRatio: aspect,
            maxSegments: 4200,
          }).segments;

      const scanRes = scanViewportSmartDuctsAndSymbols({
        viewportBounds: visBounds,
        vectorSegments: scanSegs,
        spatialIndex: hasRawSegs ? renderedPage.spatialIndex : undefined,
        curvePrimitives: renderedPage.curvePrimitives,
        blockInstances: activeDwgScene?.blockInstances,
        layers: dwgLayers,
        layerRoles,
        textAnnotations: cadTextAnnotationsList,
        hiddenLayerIndices,
        calibration: currentCalibration,
        aspectRatio: aspect,
        language,
      });
      setSmartViewportScan(scanRes);
    }, 150);

    return () => window.clearTimeout(timer);
  }, [
    activeTool,
    renderedPage,
    isPanningGesture,
    isGesturingFast,
    pendingQuickScale,
    pan.x,
    pan.y,
    zoom,
    viewportSize.width,
    viewportSize.height,
    activeDwgScene,
    dwgLayers,
    layerRoles,
    cadTextAnnotationsList,
    hiddenLayerIndices,
    currentCalibration,
    language,
    cadHydrationRev,
    setSmartViewportScan,
  ]);

  const [viewportCadElbows, setViewportCadElbows] = useState<CadViewportElbowHighlight[]>([]);

  useEffect(() => {
    if (activeTool !== 'DUCT' || !renderedPage) {
      setViewportCadElbows((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    if (isPanningGesture || isGesturingFast || pendingQuickScale) {
      return;
    }

    const delayMs = isCoarsePointer || isMobileProfile ? 110 : 45;
    const timer = window.setTimeout(() => {
      const visBounds = computeViewportNormBounds(
        pan.x,
        pan.y,
        zoom,
        viewportSize.width,
        viewportSize.height,
        renderedPage.width,
        renderedPage.height
      );
      const aspect = renderedPage.width / Math.max(1, renderedPage.height);
      const hasRawSegs = renderedPage.vectorSegments.length > 0;
      const elbowSegs = hasRawSegs
        ? renderedPage.vectorSegments
        : extractVectorSegmentsFromGpuBuffers({
            gpuLineCoords: activeDwgScene?.gpuLineCoords,
            gpuLineLayers: activeDwgScene?.gpuLineLayers,
            gpuLineVertexCount: activeDwgScene?.gpuLineVertexCount,
            gpuBlockInstances: activeDwgScene?.blockInstances,
            fallbackSegments: [],
            hiddenLayerIndices,
            boundsRect: {
              x: visBounds.minX,
              y: visBounds.minY,
              w: Math.max(0.05, visBounds.maxX - visBounds.minX),
              h: Math.max(0.05, visBounds.maxY - visBounds.minY),
            },
            aspectRatio: aspect,
            maxSegments: isMobileProfile ? 2600 : 4200,
          }).segments;
      const effW = getEffectiveElbowWidthMm({
        shape: ductShape,
        widthMm: Number(ductWidthMm) > 0 ? Number(ductWidthMm) : undefined,
        diameterMm: Number(ductDiameterMm) > 0 ? Number(ductDiameterMm) : undefined,
      });
      const scanned = scanCadElbowsInViewport({
        curvePrimitives: renderedPage.curvePrimitives,
        vectorSegments: elbowSegs,
        vectorShapes: renderedPage.vectorShapes,
        layers: dwgLayers,
        layerRoles,
        hiddenLayerIndices,
        aspectRatio: aspect,
        calibration: currentCalibration,
        ductWidthMm: effW,
        radiusRef: ductElbowRadiusMode,
        boundsNorm: visBounds,
        maxCount: isMobileProfile ? 65 : 120,
      });
      setViewportCadElbows(scanned);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [
    activeTool,
    renderedPage,
    isPanningGesture,
    isGesturingFast,
    pendingQuickScale,
    pan.x,
    pan.y,
    zoom,
    viewportSize.width,
    viewportSize.height,
    activeDwgScene,
    dwgLayers,
    layerRoles,
    hiddenLayerIndices,
    currentCalibration,
    ductShape,
    ductWidthMm,
    ductDiameterMm,
    ductElbowRadiusMode,
    cadHydrationRev,
    isCoarsePointer,
    isMobileProfile,
  ]);

  return {
    mergedSmartViewport,
    viewportCadElbows,
  };
}
