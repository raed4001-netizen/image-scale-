import React, { useEffect, useMemo } from 'react';
import type {
  AppLanguage,
  CadLayerInfo,
  CadTextAnnotation,
  DuctElevationRef,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  DuctVertexFittingType,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  ProjectLayerRolesMap,
  RenderedPage,
  ToolMode,
} from '../../types/scalemeter';
import type { SmartDuctDraftMetaState } from '../../components/SmartDuctRunHud';
import {
  ActiveDuctZoneState,
  overlayLiveMainDraftMetaOnDuctMeta,
} from '../../utils/ductSnapAndReducer';
import {
  getDuctLineCounterSummary,
  listUniqueOptionGroups,
} from '../../utils/ductOrderGroups';
import { analyzeDuctDraftPath } from '../../utils/smartDuctPathEngine';

export interface UseDuctDerivedStateParams {
  editingDuctMeasurementId: string | null;
  currentPageMeasurements: MeasurementItem[];
  activeTool: ToolMode;
  draftPoints: NormalizedPoint[];
  draftSegmentCurves: DuctSegmentCurve[];
  ductDraftSegments: DuctSegmentSpec[];
  ductDraftMeta: SmartDuctDraftMetaState;
  ductVertexOverrides: Record<number, Partial<DuctVertexEvent>>;
  renderedPage: RenderedPage | null;
  currentCalibration: PageCalibration | undefined;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  dwgLayers: CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  cadTextAnnotationsList: CadTextAnnotation[];
  hiddenLayerIndices: ReadonlySet<number>;
  activeDuctZone: ActiveDuctZoneState;
  setActiveDuctZone: React.Dispatch<React.SetStateAction<ActiveDuctZoneState>>;
}

export function useDuctDerivedState({
  editingDuctMeasurementId,
  currentPageMeasurements,
  activeTool,
  draftPoints,
  draftSegmentCurves,
  ductDraftSegments,
  ductDraftMeta,
  ductVertexOverrides,
  renderedPage,
  currentCalibration,
  displayUnit,
  language,
  dwgLayers,
  layerRoles,
  cadTextAnnotationsList,
  hiddenLayerIndices,
  activeDuctZone,
  setActiveDuctZone,
}: UseDuctDerivedStateParams) {
  const editingDuctMeasurement = useMemo(
    () =>
      editingDuctMeasurementId
        ? currentPageMeasurements.find((m) => m.id === editingDuctMeasurementId) ?? null
        : null,
    [editingDuctMeasurementId, currentPageMeasurements]
  );

  const editingLiveDuctMeta = useMemo(() => {
    if (!editingDuctMeasurement?.ductMeta) return null;
    const saved = editingDuctMeasurement.ductMeta;
    const wNum = Number(ductDraftMeta.widthMm);
    const hNum = Number(ductDraftMeta.heightMm);
    const dNum = Number(ductDraftMeta.diameterMm);
    const elNum = Number(ductDraftMeta.elevationMm);
    const cfmNum = Number(ductDraftMeta.cfm);
    return overlayLiveMainDraftMetaOnDuctMeta(saved, {
      shape: ductDraftMeta.shape,
      widthMm: Number.isFinite(wNum) && wNum > 0 ? Math.round(wNum) : saved.widthMm,
      heightMm: Number.isFinite(hNum) && hNum > 0 ? Math.round(hNum) : saved.heightMm,
      diameterMm: Number.isFinite(dNum) && dNum > 0 ? Math.round(dNum) : saved.diameterMm,
      elevationMm:
        ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(elNum)
          ? Math.round(elNum)
          : undefined,
      elevationRef: ductDraftMeta.elevationRef ?? saved.elevationRef,
      cfm:
        ductDraftMeta.cfm.trim() !== '' && Number.isFinite(cfmNum) && cfmNum > 0
          ? Math.round(cfmNum)
          : undefined,
      mainLineName: ductDraftMeta.mainLineName.trim(),
      system: ductDraftMeta.system,
      notes: ductDraftMeta.notes.trim(),
    });
  }, [editingDuctMeasurement, ductDraftMeta]);

  const activeDuctPoints = useMemo(() => {
    if (editingDuctMeasurement) return editingDuctMeasurement.points;
    if (activeTool === 'DUCT') return draftPoints;
    return [];
  }, [editingDuctMeasurement, activeTool, draftPoints]);

  const ductLineCounter = useMemo(
    () =>
      getDuctLineCounterSummary(
        currentPageMeasurements,
        draftPoints.length,
        editingDuctMeasurementId
      ),
    [currentPageMeasurements, draftPoints.length, editingDuctMeasurementId]
  );

  const existingDuctOptionGroups = useMemo(
    () => listUniqueOptionGroups(currentPageMeasurements, language),
    [currentPageMeasurements, language]
  );

  const activeDuctCurves = useMemo<DuctSegmentCurve[]>(() => {
    if (editingDuctMeasurement) return editingDuctMeasurement.ductMeta?.segmentCurves ?? [];
    if (activeTool === 'DUCT') return draftSegmentCurves;
    return [];
  }, [editingDuctMeasurement, activeTool, draftSegmentCurves]);

  const activeDuctSegments = useMemo<DuctSegmentSpec[]>(() => {
    if (editingDuctMeasurement) {
      return editingLiveDuctMeta?.segments ?? editingDuctMeasurement.ductMeta?.segments ?? [];
    }
    if (activeTool === 'DUCT') return ductDraftSegments;
    return [];
  }, [editingDuctMeasurement, editingLiveDuctMeta, activeTool, ductDraftSegments]);

  const smartDuctAnalysis = useMemo(() => {
    if (!renderedPage || activeDuctPoints.length === 0) return null;
    if (activeTool !== 'DUCT' && !editingDuctMeasurement) return null;
    const widthNum = Number(ductDraftMeta.widthMm);
    const heightNum = Number(ductDraftMeta.heightMm);
    const diaNum = Number(ductDraftMeta.diameterMm);
    const elevNum = Number(ductDraftMeta.elevationMm);
    const cfmNum = Number(ductDraftMeta.cfm);
    const manualEventsList = Object.values(ductVertexOverrides).filter(
      (ev): ev is DuctVertexEvent => Boolean(ev && ev.vertexIndex !== undefined && ev.fittingType)
    );
    return analyzeDuctDraftPath({
      points: activeDuctPoints,
      aspectRatio: renderedPage.width / Math.max(1, renderedPage.height),
      calibration: currentCalibration,
      displayUnit,
      segments: renderedPage.vectorSegments,
      vectorShapes: renderedPage.vectorShapes,
      curvePrimitives: renderedPage.curvePrimitives,
      segmentCurves: activeDuctCurves,
      layers: dwgLayers,
      layerRoles,
      textAnnotations: cadTextAnnotationsList,
      spatialIndex: renderedPage.spatialIndex,
      hiddenLayerIndices,
      manualEvents: manualEventsList,
      manualMeta: {
        mainLineName: ductDraftMeta.mainLineName.trim() || undefined,
        system: ductDraftMeta.system,
        shape: ductDraftMeta.shape,
        widthMm: Number.isFinite(widthNum) && widthNum > 0 ? widthNum : undefined,
        heightMm: Number.isFinite(heightNum) && heightNum > 0 ? heightNum : undefined,
        diameterMm: Number.isFinite(diaNum) && diaNum > 0 ? diaNum : undefined,
        elevationMm:
          ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(elevNum)
            ? elevNum
            : undefined,
        elevationRef: ductDraftMeta.elevationRef ?? 'CL',
        cfm: Number.isFinite(cfmNum) && cfmNum > 0 ? cfmNum : undefined,
        notes: ductDraftMeta.notes.trim() || undefined,
        elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
        segments: activeDuctSegments,
      },
    });
  }, [
    renderedPage,
    activeDuctPoints,
    activeTool,
    editingDuctMeasurement,
    ductDraftMeta,
    ductVertexOverrides,
    activeDuctCurves,
    activeDuctSegments,
    currentCalibration,
    displayUnit,
    dwgLayers,
    layerRoles,
    cadTextAnnotationsList,
    hiddenLayerIndices,
  ]);

  const mergedDuctEvents = useMemo<DuctVertexEvent[]>(() => {
    if (activeDuctPoints.length === 0) return [];
    const autoByVertex = new Map<number, DuctVertexEvent>();
    for (const ev of smartDuctAnalysis?.autoEvents ?? []) {
      autoByVertex.set(ev.vertexIndex, ev);
    }
    return activeDuctPoints.map((_, idx) => {
      const ov = ductVertexOverrides[idx];
      const base = autoByVertex.get(idx) ?? {
        vertexIndex: idx,
        fittingType: 'NONE' as DuctVertexFittingType,
        detectedFromCad: false,
      };
      return ov ? { ...base, ...ov, vertexIndex: idx } : base;
    });
  }, [activeDuctPoints, smartDuctAnalysis, ductVertexOverrides]);

  const ductMainFallbackMeta = useMemo(() => {
    const w = Number(ductDraftMeta.widthMm);
    const h = Number(ductDraftMeta.heightMm);
    const d = Number(ductDraftMeta.diameterMm);
    const el = Number(ductDraftMeta.elevationMm);
    const cfm = Number(ductDraftMeta.cfm);
    return {
      shape: ductDraftMeta.shape,
      widthMm:
        (Number.isFinite(w) && w > 0 ? Math.round(w) : undefined) ??
        smartDuctAnalysis?.suggestedSize.widthMm,
      heightMm:
        (Number.isFinite(h) && h > 0 ? Math.round(h) : undefined) ??
        smartDuctAnalysis?.suggestedSize.heightMm,
      diameterMm:
        (Number.isFinite(d) && d > 0 ? Math.round(d) : undefined) ??
        smartDuctAnalysis?.suggestedSize.diameterMm,
      elevationMm:
        ductDraftMeta.elevationMm.trim() !== '' && Number.isFinite(el)
          ? Math.round(el)
          : undefined,
      elevationRef: ductDraftMeta.elevationRef ?? ('CL' as DuctElevationRef),
      cfm: Number.isFinite(cfm) && cfm > 0 ? Math.round(cfm) : undefined,
    };
  }, [
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.heightMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.elevationMm,
    ductDraftMeta.elevationRef,
    ductDraftMeta.cfm,
    smartDuctAnalysis?.suggestedSize.widthMm,
    smartDuctAnalysis?.suggestedSize.heightMm,
    smartDuctAnalysis?.suggestedSize.diameterMm,
  ]);

  // Keep active zone synced with main draft fields before the run has >= 2 vertices (unless overridden)
  useEffect(() => {
    if (
      editingDuctMeasurementId ||
      draftPoints.length >= 2 ||
      activeDuctZone.isOverriddenFromMain
    ) {
      return;
    }
    const nextRef = ductDraftMeta.elevationRef ?? 'CL';
    setActiveDuctZone((prev) => {
      if (
        prev.shape === ductDraftMeta.shape &&
        prev.widthMm === ductDraftMeta.widthMm &&
        prev.heightMm === ductDraftMeta.heightMm &&
        prev.diameterMm === ductDraftMeta.diameterMm &&
        prev.elevationMm === ductDraftMeta.elevationMm &&
        prev.elevationRef === nextRef &&
        prev.cfm === ductDraftMeta.cfm
      ) {
        return prev;
      }
      return {
        ...prev,
        shape: ductDraftMeta.shape,
        widthMm: ductDraftMeta.widthMm,
        heightMm: ductDraftMeta.heightMm,
        diameterMm: ductDraftMeta.diameterMm,
        elevationMm: ductDraftMeta.elevationMm,
        elevationRef: nextRef,
        cfm: ductDraftMeta.cfm,
      };
    });
  }, [
    editingDuctMeasurementId,
    draftPoints.length,
    activeDuctZone.isOverriddenFromMain,
    ductDraftMeta.shape,
    ductDraftMeta.widthMm,
    ductDraftMeta.heightMm,
    ductDraftMeta.diameterMm,
    ductDraftMeta.elevationMm,
    ductDraftMeta.elevationRef,
    ductDraftMeta.cfm,
    setActiveDuctZone,
  ]);

  return {
    editingDuctMeasurement,
    editingLiveDuctMeta,
    activeDuctPoints,
    ductLineCounter,
    existingDuctOptionGroups,
    activeDuctCurves,
    activeDuctSegments,
    smartDuctAnalysis,
    mergedDuctEvents,
    ductMainFallbackMeta,
  };
}
