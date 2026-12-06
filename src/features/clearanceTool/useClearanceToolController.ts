import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  AppLanguage,
  CadLayerInfo,
  ClearanceLaserMode,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  RenderedPage,
  ToolMode,
  UserPreferences,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import {
  buildDuctOuterCasingProfiles,
  ClearanceProbeResult,
  ClearanceSpanCandidate,
  DuctOuterCasingProfile,
  findClearanceSourceAtPoint,
  LockedClearanceSource,
  resolveClearanceProbe,
} from '../../utils/clearanceMeasureEngine';
import { buildClearanceMeasurementPayload } from './clearanceHelpers';

export type ClearanceCrossDirection = 'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W';

export interface UseClearanceToolControllerParams {
  projectId: string;
  currentPageIndex: number;
  activeTool: ToolMode;
  renderedPage: RenderedPage | null;
  currentPageMeasurements: MeasurementItem[];
  currentCalibration: PageCalibration | undefined;
  dwgLayers: CadLayerInfo[];
  hiddenLayerIndices: ReadonlySet<number>;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  preferredStrokeWidth: number;
  clearanceColor: string;
  initialClearanceLaserMode: ClearanceLaserMode;
  zoom: number;
  isCoarsePointer: boolean;
  isPanningGesture: boolean;
  isDraggingAnyHandle: boolean;
  isLayerPickerActive: boolean;
  isAiTapMode: boolean;
  isAiTraceMode: boolean;
  pendingQuickScale: boolean;
  hoverNorm: NormalizedPoint | null;
  touchAimNorm: NormalizedPoint | null;
  isDesktopMouseAiming: boolean;
  isCrosshairActive: boolean;
  crosshairNorm: NormalizedPoint | null;
  getFastRecognitionPool: (probe: NormalizedPoint) => PdfVectorSegment[];
  pushUndoSnapshot: () => void;
  setMeasurements: React.Dispatch<React.SetStateAction<MeasurementItem[]>>;
  setSelectedId: React.Dispatch<React.SetStateAction<string | null>>;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  showToast: (
    msg: string,
    action?: { label: string; layerIndex: number } | null
  ) => void;
}

export function useClearanceToolController({
  projectId,
  currentPageIndex,
  activeTool,
  renderedPage,
  currentPageMeasurements,
  currentCalibration,
  dwgLayers,
  hiddenLayerIndices,
  displayUnit,
  language,
  preferredStrokeWidth,
  clearanceColor,
  initialClearanceLaserMode,
  zoom,
  isCoarsePointer,
  isPanningGesture,
  isDraggingAnyHandle,
  isLayerPickerActive,
  isAiTapMode,
  isAiTraceMode,
  pendingQuickScale,
  hoverNorm,
  touchAimNorm,
  isDesktopMouseAiming,
  isCrosshairActive,
  crosshairNorm,
  getFastRecognitionPool,
  pushUndoSnapshot,
  setMeasurements,
  setSelectedId,
  onUpdatePreferences,
  showToast,
}: UseClearanceToolControllerParams) {
  const t = TRANSLATIONS[language];
  const [clearanceLaserMode, setClearanceLaserMode] = useState<ClearanceLaserMode>(
    initialClearanceLaserMode
  );
  const [clearanceCrossDir, setClearanceCrossDir] =
    useState<ClearanceCrossDirection>('AUTO_SHORTEST');
  const [lockedClearanceSource, setLockedClearanceSource] =
    useState<LockedClearanceSource | null>(null);

  const savedDuctsOnPage = useMemo(
    () => currentPageMeasurements.filter((m) => Boolean(m.ductMeta) && m.points.length >= 2),
    [currentPageMeasurements]
  );

  const ductOuterCasingProfiles = useMemo<DuctOuterCasingProfile[]>(() => {
    if (!renderedPage || activeTool !== 'CLEARANCE' || savedDuctsOnPage.length === 0) return [];
    return buildDuctOuterCasingProfiles(
      savedDuctsOnPage,
      currentCalibration,
      renderedPage.width,
      renderedPage.height
    );
  }, [renderedPage, activeTool, savedDuctsOnPage, currentCalibration]);

  useEffect(() => {
    setLockedClearanceSource(null);
  }, [currentPageIndex]);

  const commitClearanceSpan = useCallback(
    (span: ClearanceSpanCandidate) => {
      if (!renderedPage) return;
      pushUndoSnapshot();
      const newItem = buildClearanceMeasurementPayload({
        projectId,
        pageIndex: currentPageIndex,
        span,
        clearanceLaserMode,
        language,
        preferredStrokeWidth,
        strokeColor: clearanceColor,
      });
      setMeasurements((prev) => [...prev, newItem]);
      setSelectedId(newItem.id);
      showToast(t.clearanceSavedNotice(span.formattedText));
    },
    [
      renderedPage,
      pushUndoSnapshot,
      projectId,
      currentPageIndex,
      clearanceLaserMode,
      language,
      preferredStrokeWidth,
      clearanceColor,
      setMeasurements,
      setSelectedId,
      showToast,
      t,
    ]
  );

  const runClearanceProbeAt = useCallback(
    (rawNorm: NormalizedPoint): ClearanceProbeResult | null => {
      if (!renderedPage) return null;
      const pool = getFastRecognitionPool(rawNorm);
      const spatial =
        pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
      return resolveClearanceProbe({
        cursorNorm: rawNorm,
        mode: clearanceLaserMode,
        lockedSource: lockedClearanceSource,
        vectorSegments: pool,
        curvePrimitives: renderedPage.curvePrimitives,
        spatialIndex: spatial,
        hiddenLayerIndices,
        layers: dwgLayers,
        savedDucts: savedDuctsOnPage,
        precomputedDuctProfiles: ductOuterCasingProfiles,
        calibration: currentCalibration,
        pageWidthPx: renderedPage.width,
        pageHeightPx: renderedPage.height,
        displayUnit,
        language,
        sourceCanvas: renderedPage.canvas,
        crossSelectDirection: clearanceCrossDir,
      });
    },
    [
      renderedPage,
      getFastRecognitionPool,
      clearanceLaserMode,
      lockedClearanceSource,
      hiddenLayerIndices,
      dwgLayers,
      savedDuctsOnPage,
      ductOuterCasingProfiles,
      currentCalibration,
      displayUnit,
      language,
      clearanceCrossDir,
    ]
  );

  const handleClearanceActionAt = useCallback(
    (rawNorm: NormalizedPoint) => {
      if (!renderedPage) return;
      if (clearanceLaserMode === 'PICK_SOURCE' && !lockedClearanceSource) {
        const pool = getFastRecognitionPool(rawNorm);
        const spatial =
          pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
        const picked = findClearanceSourceAtPoint({
          cursorNorm: rawNorm,
          vectorSegments: pool,
          curvePrimitives: renderedPage.curvePrimitives,
          spatialIndex: spatial,
          hiddenLayerIndices,
          layers: dwgLayers,
          savedDucts: savedDuctsOnPage,
          precomputedDuctProfiles: ductOuterCasingProfiles,
          calibration: currentCalibration,
          pageWidthPx: renderedPage.width,
          pageHeightPx: renderedPage.height,
          tolerancePx: Math.max(14, (isCoarsePointer ? 26 : 18) / Math.max(0.2, zoom)),
        });
        if (picked) {
          setLockedClearanceSource(picked);
          showToast(
            t.clearanceLockedNotice(picked.label || t.clearanceSurfaceNames[picked.kind])
          );
        } else {
          showToast(t.clearanceNoTargetHint);
        }
        return;
      }

      const probe = runClearanceProbeAt(rawNorm);
      if (probe?.primarySpan) {
        commitClearanceSpan(probe.primarySpan);
      } else {
        showToast(t.clearanceNoTargetHint);
      }
    },
    [
      renderedPage,
      zoom,
      clearanceLaserMode,
      lockedClearanceSource,
      getFastRecognitionPool,
      hiddenLayerIndices,
      dwgLayers,
      savedDuctsOnPage,
      ductOuterCasingProfiles,
      currentCalibration,
      isCoarsePointer,
      showToast,
      t,
      runClearanceProbeAt,
      commitClearanceSpan,
    ]
  );

  // Single derived probe without duplicate liveClearanceProbe state or duplicate hoverNorm effect
  const activeClearanceProbe = useMemo<ClearanceProbeResult | null>(() => {
    if (
      activeTool !== 'CLEARANCE' ||
      !renderedPage ||
      isPanningGesture ||
      isDraggingAnyHandle ||
      isLayerPickerActive ||
      isAiTapMode ||
      isAiTraceMode ||
      pendingQuickScale
    ) {
      return null;
    }
    const aimPoint =
      touchAimNorm ??
      (!isDesktopMouseAiming && isCrosshairActive && crosshairNorm ? crosshairNorm : null) ??
      hoverNorm;
    if (!aimPoint) return null;
    return runClearanceProbeAt(aimPoint);
  }, [
    activeTool,
    renderedPage,
    isPanningGesture,
    isDraggingAnyHandle,
    isLayerPickerActive,
    isAiTapMode,
    isAiTraceMode,
    pendingQuickScale,
    touchAimNorm,
    isDesktopMouseAiming,
    isCrosshairActive,
    crosshairNorm,
    hoverNorm,
    runClearanceProbeAt,
  ]);

  const handleChangeClearanceLaserMode = useCallback(
    (nextMode: ClearanceLaserMode) => {
      setClearanceLaserMode(nextMode);
      setLockedClearanceSource(null);
      onUpdatePreferences({ clearanceLaserMode: nextMode });
    },
    [onUpdatePreferences]
  );

  const handleUnlockClearanceSource = useCallback(() => {
    setLockedClearanceSource(null);
  }, []);

  return {
    clearanceLaserMode,
    setClearanceLaserMode,
    clearanceCrossDir,
    setClearanceCrossDir,
    lockedClearanceSource,
    setLockedClearanceSource,
    savedDuctsOnPage,
    ductOuterCasingProfiles,
    activeClearanceProbe,
    runClearanceProbeAt,
    handleClearanceActionAt,
    commitClearanceSpan,
    handleChangeClearanceLaserMode,
    handleUnlockClearanceSource,
  };
}
