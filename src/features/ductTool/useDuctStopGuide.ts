import React, { useCallback, useMemo } from 'react';
import type {
  AppLanguage,
  DuctCorridorBoundary,
  DuctElevationRef,
  DuctLineInfoSnapshot,
  DuctSegmentSpec,
  DuctSmartCursorGuide,
  DuctVertexEvent,
  NormalizedPoint,
  PageCalibration,
  RenderedPage,
  ToolMode,
} from '../../types/scalemeter';
import { TRANSLATIONS, TranslationDict } from '../../i18n/translations';
import type { SmartDuctDraftMetaState } from '../../components/SmartDuctRunHud';
import { getScaleFactorPerHeight } from '../../utils/geometry';
import type { CadArcElbowHit } from '../../utils/smartDuctPathEngine';
import {
  ActiveDuctZoneState,
  buildSegmentSpecFromActiveZone,
} from '../../utils/ductSnapAndReducer';
import { resolveOneClickCorridorAdvance } from '../../utils/hvacSmartSnapGuide';
import type { FocusedVertexTarget } from './useDuctToolState';

export interface UseDuctStopGuideParams {
  renderedPage: RenderedPage | null;
  activeTool: ToolMode;
  ductDrawMode: 'P2P' | 'AUTO';
  language: AppLanguage;
  hoveredDuctGuide: DuctSmartCursorGuide | null;
  getHoveredDuctGuide?: () => DuctSmartCursorGuide | null;
  crosshairSmartGuide: DuctSmartCursorGuide | null | undefined;
  draftPointsLength: number;
  ductDraftMeta: SmartDuctDraftMetaState;
  currentCalibration: PageCalibration | undefined;
  activeDuctZone: ActiveDuctZoneState;
  ductMainFallbackMeta: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elevationMm?: number;
    elevationRef: DuctElevationRef;
    cfm?: number;
  };
  liveDuctLineInfoRef: React.MutableRefObject<DuctLineInfoSnapshot | null>;
  applyDuctLineInfoToDraft: (
    info: DuctLineInfoSnapshot,
    options?: { forceIfDetected?: boolean }
  ) => void;
  placeDuctPointWithMode: (
    pt: NormalizedPoint,
    arcHit: CadArcElbowHit | null,
    centerlineWidthIso?: number,
    stopBoundary?: DuctCorridorBoundary | null
  ) => void;
  setDuctDraftMeta: React.Dispatch<React.SetStateAction<SmartDuctDraftMetaState>>;
  setDuctDraftSegments: React.Dispatch<React.SetStateAction<DuctSegmentSpec[]>>;
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  setFocusedVertex: React.Dispatch<React.SetStateAction<FocusedVertexTarget | null>>;
  setDuctVertexOverrides: React.Dispatch<
    React.SetStateAction<Record<number, Partial<DuctVertexEvent>>>
  >;
}

export function resolveStopBoundaryBadgeLabel(
  guide: DuctSmartCursorGuide | null,
  t: TranslationDict
): string | null {
  const stop = guide?.upcomingStop;
  if (!stop) return null;
  if (stop.kind === 'OFFSET_STEP') {
    const shiftMm = guide?.offsetJogPreview?.shiftMm;
    return shiftMm ? `${t.ductOffsetStopBadge} ${shiftMm}mm` : t.ductOffsetStopBadge;
  }
  if (stop.kind === 'END_CAP') return t.ductEndCapStopBadge;
  if (stop.kind === 'DAMPER_OR_SEAM') return t.ductDamperStopBadge;
  if (stop.kind === 'CROSS_WALL') return t.ductCrossWallStopBadge;
  return t.ductStopLineBadge;
}

export function useDuctStopGuide({
  renderedPage,
  activeTool,
  ductDrawMode,
  language,
  hoveredDuctGuide,
  getHoveredDuctGuide,
  crosshairSmartGuide,
  draftPointsLength,
  ductDraftMeta,
  currentCalibration,
  activeDuctZone,
  ductMainFallbackMeta,
  liveDuctLineInfoRef,
  applyDuctLineInfoToDraft,
  placeDuctPointWithMode,
  setDuctDraftMeta,
  setDuctDraftSegments,
  setDraftPoints,
  setFocusedVertex,
  setDuctVertexOverrides,
}: UseDuctStopGuideParams) {
  const t = TRANSLATIONS[language];

  const activeDuctSmartGuide = useMemo(
    () =>
      activeTool === 'DUCT' && ductDrawMode === 'P2P'
        ? (hoveredDuctGuide ?? crosshairSmartGuide ?? null)
        : null,
    [activeTool, ductDrawMode, hoveredDuctGuide, crosshairSmartGuide]
  );

  const getStopBoundaryBadgeLabel = useCallback(
    (guide: DuctSmartCursorGuide | null): string | null =>
      resolveStopBoundaryBadgeLabel(guide, t),
    [t]
  );

  const activeUpcomingStopLabel = useMemo(
    () => resolveStopBoundaryBadgeLabel(activeDuctSmartGuide, t),
    [activeDuctSmartGuide, t]
  );

  const handleSnapDuctToStopLine = useCallback(() => {
    if (!renderedPage || activeTool !== 'DUCT' || ductDrawMode !== 'P2P') return;
    const guide =
      hoveredDuctGuide ?? getHoveredDuctGuide?.() ?? crosshairSmartGuide ?? null;
    const advance = resolveOneClickCorridorAdvance(guide, draftPointsLength > 0);
    if (!guide || !advance) return;

    if (liveDuctLineInfoRef.current) {
      applyDuctLineInfoToDraft(liveDuctLineInfoRef.current, { forceIfDetected: true });
    }

    if (
      guide.widthNormIso > 0 &&
      !ductDraftMeta.widthMm &&
      ductDraftMeta.sizeTagSource !== 'MANUAL' &&
      currentCalibration
    ) {
      const mmPerH = getScaleFactorPerHeight(currentCalibration, 'mm');
      if (mmPerH && mmPerH > 0) {
        const estW = Math.round((guide.widthNormIso * mmPerH) / 25) * 25;
        if (estW >= 100 && estW <= 3000) {
          setDuctDraftMeta((prev) =>
            prev.widthMm || prev.sizeTagSource === 'MANUAL'
              ? prev
              : { ...prev, widthMm: String(estW), sizeTagSource: 'AUTO_WALL_WIDTH' }
          );
        }
      }
    }

    if (advance.kind === 'BOUNDED_SEGMENT') {
      const [p1, p2] = advance.points;
      const stop = guide.upcomingStop;
      const firstSegSpec = buildSegmentSpecFromActiveZone(
        0,
        activeDuctZone,
        ductMainFallbackMeta
      );
      if (firstSegSpec) {
        setDuctDraftSegments([firstSegSpec]);
      }
      setDraftPoints([p1, p2]);
      setFocusedVertex({ scope: 'DRAFT', vertexIndex: 1 });
      if (stop && stop.kind === 'END_CAP') {
        setDuctVertexOverrides((prev) => ({
          ...prev,
          1: { vertexIndex: 1, segmentIndex: 0, fittingType: 'END_CAP', detectedFromCad: true },
        }));
      } else if (stop && stop.kind === 'OFFSET_STEP') {
        setDuctVertexOverrides((prev) => ({
          ...prev,
          1: {
            vertexIndex: 1,
            segmentIndex: 0,
            fittingType: 'OFFSET',
            angleDeg: 45,
            ...(guide.offsetJogPreview?.shiftMm && guide.offsetJogPreview.shiftMm >= 40
              ? { offsetDepthMm: guide.offsetJogPreview.shiftMm }
              : {}),
            detectedFromCad: true,
          },
        }));
      }
      return;
    }

    const [stopPt] = advance.points;
    placeDuctPointWithMode(stopPt, null, guide.widthNormIso, guide.upcomingStop);
  }, [
    renderedPage,
    activeTool,
    ductDrawMode,
    hoveredDuctGuide,
    getHoveredDuctGuide,
    crosshairSmartGuide,
    draftPointsLength,
    ductDraftMeta.widthMm,
    ductDraftMeta.sizeTagSource,
    currentCalibration,
    activeDuctZone,
    ductMainFallbackMeta,
    liveDuctLineInfoRef,
    applyDuctLineInfoToDraft,
    placeDuctPointWithMode,
    setDuctDraftMeta,
    setDuctDraftSegments,
    setDraftPoints,
    setFocusedVertex,
    setDuctVertexOverrides,
  ]);

  return {
    activeDuctSmartGuide,
    getStopBoundaryBadgeLabel,
    activeUpcomingStopLabel,
    handleSnapDuctToStopLine,
  };
}
