import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppLanguage,
  CadLayerInfo,
  CadTextAnnotation,
  ClearanceAxisLock,
  ClearanceLaserMode,
  ClearancePickAnchorMode,
  ClearanceRulePreset,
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
  deduplicateClearanceSpans,
  DEFAULT_MIN_CLEARANCE_MM,
  DuctOuterCasingProfile,
  findClearanceSourceAtPoint,
  getPresetMinClearanceMm,
  LockedClearanceSource,
  resolveClearanceProbe,
  runClearanceAutoAudit,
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
  cadTextAnnotations?: CadTextAnnotation[];
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  preferredStrokeWidth: number;
  clearanceColor: string;
  initialClearanceLaserMode: ClearanceLaserMode;
  activeRulePreset?: ClearanceRulePreset;
  minClearanceMm?: number;
  slabElevationMm?: number;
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
  cadTextAnnotations,
  displayUnit,
  language,
  preferredStrokeWidth,
  clearanceColor,
  initialClearanceLaserMode,
  activeRulePreset,
  minClearanceMm = DEFAULT_MIN_CLEARANCE_MM,
  slabElevationMm,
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
  const [clearanceAxisLock, setClearanceAxisLock] = useState<ClearanceAxisLock>('AUTO');
  const [clearancePickAnchorMode, setClearancePickAnchorMode] =
    useState<ClearancePickAnchorMode>('POINT');
  const [clearanceEdgeSnap, setClearanceEdgeSnap] = useState<boolean>(true);
  const [clearanceCrossDir, setClearanceCrossDir] =
    useState<ClearanceCrossDirection>('AUTO_SHORTEST');
  const [lockedClearanceSource, setLockedClearanceSource] =
    useState<LockedClearanceSource | null>(null);
  const lastProbeRef = useRef<ClearanceProbeResult | null>(null);

  const solidObjectsOnPage = useMemo(
    () =>
      currentPageMeasurements.filter(
        (m) =>
          !m.clearanceMeta &&
          m.type !== 'NOTE' &&
          m.type !== 'ANGLE' &&
          m.points.length >= 2
      ),
    [currentPageMeasurements]
  );

  const ductOuterCasingProfiles = useMemo<DuctOuterCasingProfile[]>(() => {
    if (!renderedPage || activeTool !== 'CLEARANCE' || solidObjectsOnPage.length === 0) return [];
    return buildDuctOuterCasingProfiles(
      solidObjectsOnPage,
      currentCalibration,
      renderedPage.width,
      renderedPage.height
    );
  }, [renderedPage, activeTool, solidObjectsOnPage, currentCalibration]);

  useEffect(() => {
    setLockedClearanceSource(null);
  }, [currentPageIndex]);

  const effectiveRuleMinMm = useMemo(
    () =>
      activeRulePreset && activeRulePreset !== 'CUSTOM'
        ? getPresetMinClearanceMm(activeRulePreset, minClearanceMm)
        : minClearanceMm,
    [activeRulePreset, minClearanceMm]
  );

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
        activeRulePreset,
        minClearanceMm: effectiveRuleMinMm,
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
      activeRulePreset,
      effectiveRuleMinMm,
      setMeasurements,
      setSelectedId,
      showToast,
      t,
    ]
  );

  const commitAllCrossSpans = useCallback(
    (spans: ClearanceSpanCandidate[]) => {
      if (!renderedPage || spans.length === 0) return;
      const aspect = Math.max(0.05, renderedPage.width / Math.max(1, renderedPage.height));
      const uniqueSpans = deduplicateClearanceSpans(spans, aspect, 0.012);
      if (uniqueSpans.length === 0) return;
      pushUndoSnapshot();
      const nowBase = Date.now();
      const created = uniqueSpans.map((sp, idx) =>
        buildClearanceMeasurementPayload({
          projectId,
          pageIndex: currentPageIndex,
          span: sp,
          clearanceLaserMode,
          language,
          preferredStrokeWidth,
          strokeColor: clearanceColor,
          now: nowBase + idx,
          activeRulePreset,
          minClearanceMm: effectiveRuleMinMm,
        })
      );
      setMeasurements((prev) => [...prev, ...created]);
      setSelectedId(created[0].id);
      showToast(t.clearanceSavedAllNotice(created.length));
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
      activeRulePreset,
      effectiveRuleMinMm,
      setMeasurements,
      setSelectedId,
      showToast,
      t,
    ]
  );

  const runAutoAuditOnPage = useCallback(() => {
    if (!renderedPage) return;
    const audit = runClearanceAutoAudit({
      vectorSegments: renderedPage.vectorSegments,
      curvePrimitives: renderedPage.curvePrimitives,
      cadTextAnnotations: cadTextAnnotations ?? renderedPage.cadTextAnnotations,
      spatialIndex: renderedPage.spatialIndex,
      hiddenLayerIndices,
      layers: dwgLayers,
      savedMeasurements: currentPageMeasurements,
      calibration: currentCalibration,
      pageWidthPx: renderedPage.width,
      pageHeightPx: renderedPage.height,
      displayUnit,
      language,
      slabElevationMm,
      activeRulePreset,
      minClearanceMm: effectiveRuleMinMm,
    });
    if (audit.spans.length === 0) {
      showToast(t.clearanceAuditEmptyNotice);
      return;
    }
    pushUndoSnapshot();
    const nowBase = Date.now();
    const created = audit.spans.map((sp, idx) =>
      buildClearanceMeasurementPayload({
        projectId,
        pageIndex: currentPageIndex,
        span: sp,
        clearanceLaserMode: 'AUTO_PAIR',
        language,
        preferredStrokeWidth,
        strokeColor: clearanceColor,
        now: nowBase + idx,
        activeRulePreset: sp.rulePreset ?? activeRulePreset,
        minClearanceMm: sp.minClearanceMm ?? effectiveRuleMinMm,
        isAutoAudit: true,
      })
    );
    setMeasurements((prev) => [...prev, ...created]);
    const firstClash = created.find(
      (c) =>
        c.clearanceMeta?.isVerticalClash ||
        (c.clearanceMeta?.trueGapMm !== undefined &&
          c.clearanceMeta.trueGapMm < (c.clearanceMeta.minClearanceMm ?? effectiveRuleMinMm))
    );
    setSelectedId((firstClash ?? created[0]).id);
    showToast(t.clearanceAuditDoneNotice(created.length, audit.clashCount));
  }, [
    renderedPage,
    cadTextAnnotations,
    hiddenLayerIndices,
    dwgLayers,
    currentPageMeasurements,
    currentCalibration,
    displayUnit,
    language,
    slabElevationMm,
    activeRulePreset,
    effectiveRuleMinMm,
    pushUndoSnapshot,
    projectId,
    currentPageIndex,
    preferredStrokeWidth,
    clearanceColor,
    setMeasurements,
    setSelectedId,
    showToast,
    t,
  ]);

  const runClearanceProbeAt = useCallback(
    (rawNorm: NormalizedPoint): ClearanceProbeResult | null => {
      if (!renderedPage) return null;
      const pool = getFastRecognitionPool(rawNorm);
      const spatial =
        pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
      const res = resolveClearanceProbe({
        cursorNorm: rawNorm,
        mode: clearanceLaserMode,
        lockedSource: lockedClearanceSource,
        vectorSegments: pool,
        curvePrimitives: renderedPage.curvePrimitives,
        cadTextAnnotations: cadTextAnnotations ?? renderedPage.cadTextAnnotations,
        spatialIndex: spatial,
        hiddenLayerIndices,
        layers: dwgLayers,
        savedDucts: solidObjectsOnPage,
        precomputedDuctProfiles: ductOuterCasingProfiles,
        calibration: currentCalibration,
        pageWidthPx: renderedPage.width,
        pageHeightPx: renderedPage.height,
        displayUnit,
        language,
        sourceCanvas: renderedPage.canvas,
        crossSelectDirection: clearanceCrossDir,
        activeRulePreset,
        minClearanceMm: effectiveRuleMinMm,
        slabElevationMm,
        zoom,
        isCoarsePointer,
        snapToEdges: clearanceEdgeSnap,
        axisLock: clearanceAxisLock,
        previousPrimaryOrientation: lastProbeRef.current?.primarySpan?.orientation,
      });
      lastProbeRef.current = res;
      return res;
    },
    [
      renderedPage,
      getFastRecognitionPool,
      clearanceLaserMode,
      lockedClearanceSource,
      cadTextAnnotations,
      hiddenLayerIndices,
      dwgLayers,
      solidObjectsOnPage,
      ductOuterCasingProfiles,
      currentCalibration,
      displayUnit,
      language,
      clearanceCrossDir,
      activeRulePreset,
      effectiveRuleMinMm,
      slabElevationMm,
      zoom,
      isCoarsePointer,
      clearanceEdgeSnap,
      clearanceAxisLock,
    ]
  );

  const handleClearanceActionAt = useCallback(
    (rawNorm: NormalizedPoint, saveAllSides = false) => {
      if (!renderedPage) return;
      if (clearanceLaserMode === 'PICK_SOURCE' && !lockedClearanceSource) {
        const pool = getFastRecognitionPool(rawNorm);
        const spatial =
          pool === renderedPage.vectorSegments ? renderedPage.spatialIndex : undefined;
        const picked = findClearanceSourceAtPoint({
          cursorNorm: rawNorm,
          vectorSegments: pool,
          curvePrimitives: renderedPage.curvePrimitives,
          cadTextAnnotations: cadTextAnnotations ?? renderedPage.cadTextAnnotations,
          spatialIndex: spatial,
          hiddenLayerIndices,
          layers: dwgLayers,
          savedDucts: solidObjectsOnPage,
          precomputedDuctProfiles: ductOuterCasingProfiles,
          calibration: currentCalibration,
          pageWidthPx: renderedPage.width,
          pageHeightPx: renderedPage.height,
          tolerancePx: Math.max(6, (isCoarsePointer ? 18 : 10) / Math.max(0.25, zoom)),
          snapToEdges: clearanceEdgeSnap,
          preferredAnchorMode: clearancePickAnchorMode,
        });
        if (picked) {
          setLockedClearanceSource(picked);
          lastProbeRef.current = null;
          showToast(
            picked.kind === 'MANUAL' && !picked.label
              ? t.clearancePointLockedNotice
              : t.clearanceLockedNotice(picked.label || t.clearanceSurfaceNames[picked.kind])
          );
        } else {
          showToast(t.clearanceNoTargetHint);
        }
        return;
      }

      const probe = runClearanceProbeAt(rawNorm);
      if (saveAllSides && probe && probe.crossSpans.length >= 2) {
        commitAllCrossSpans(probe.crossSpans);
      } else if (probe?.primarySpan) {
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
      cadTextAnnotations,
      hiddenLayerIndices,
      dwgLayers,
      solidObjectsOnPage,
      ductOuterCasingProfiles,
      currentCalibration,
      isCoarsePointer,
      clearanceEdgeSnap,
      clearancePickAnchorMode,
      showToast,
      t,
      runClearanceProbeAt,
      commitAllCrossSpans,
      commitClearanceSpan,
    ]
  );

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
      lastProbeRef.current = null;
      onUpdatePreferences({ clearanceLaserMode: nextMode });
    },
    [onUpdatePreferences]
  );

  const handleToggleClearanceEdgeSnap = useCallback(() => {
    setClearanceEdgeSnap((prev) => !prev);
  }, []);

  const handleUnlockClearanceSource = useCallback(() => {
    setLockedClearanceSource(null);
    lastProbeRef.current = null;
  }, []);

  return {
    clearanceLaserMode,
    setClearanceLaserMode,
    clearanceAxisLock,
    setClearanceAxisLock,
    clearancePickAnchorMode,
    setClearancePickAnchorMode,
    clearanceEdgeSnap,
    setClearanceEdgeSnap,
    handleToggleClearanceEdgeSnap,
    clearanceCrossDir,
    setClearanceCrossDir,
    lockedClearanceSource,
    setLockedClearanceSource,
    savedDuctsOnPage: solidObjectsOnPage,
    ductOuterCasingProfiles,
    activeClearanceProbe,
    runClearanceProbeAt,
    handleClearanceActionAt,
    commitClearanceSpan,
    commitAllCrossSpans,
    runAutoAuditOnPage,
    handleChangeClearanceLaserMode,
    handleUnlockClearanceSource,
  };
}
