import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  Project,
  RenderedPage,
  ToolMode,
  UserPreferences,
} from '../../types/scalemeter';
import { TranslationDict } from '../../i18n/translations';
import { createCalibrationFromPdfRatio, LoadedDocument } from '../../utils/pdfEngine';
import { LruPageCache } from '../../utils/pdfCache';
import { findClosestPdfHint } from '../../utils/snapEngine';
import { getPixelsPerDisplayUnit } from '../../utils/geometry';
import {
  buildAppliedCalibrationsForPages,
  buildCadAutoScaleCalibration,
  reconcileCadAutoScaleDismissedSet,
  reconcilePendingPageCalibration,
  scaleCalibrationForPage,
} from './calibrationHelpers';

export interface UseCalibrationScaleControllerOptions {
  project: Project;
  doc: LoadedDocument | null;
  renderedPage: RenderedPage | null;
  currentPageIndex: number;
  pageCacheRef: React.MutableRefObject<LruPageCache<RenderedPage>>;
  calibrations: Record<number, PageCalibration | undefined>;
  setCalibrations: React.Dispatch<
    React.SetStateAction<Record<number, PageCalibration | undefined>>
  >;
  displayUnit: MeasurementUnit;
  applyScaleToAllPages: boolean;
  onUpdatePreferences: (patch: Partial<UserPreferences>) => void;
  pushUndoSnapshot: () => void;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolMode>>;
  setDraftPoints: React.Dispatch<React.SetStateAction<NormalizedPoint[]>>;
  setIsScaleSelected: React.Dispatch<React.SetStateAction<boolean>>;
  showToast: (msg: string) => void;
  t: TranslationDict;
}

export function useCalibrationScaleController({
  project,
  doc,
  renderedPage,
  currentPageIndex,
  pageCacheRef,
  calibrations,
  setCalibrations,
  displayUnit,
  applyScaleToAllPages,
  onUpdatePreferences,
  pushUndoSnapshot,
  setActiveTool,
  setDraftPoints,
  setIsScaleSelected,
  showToast,
  t,
}: UseCalibrationScaleControllerOptions) {
  const [pendingQuickScale, setPendingQuickScale] = useState<{
    p1: NormalizedPoint;
    p2: NormalizedPoint;
  } | null>(null);
  const [pendingCalModal, setPendingCalModal] = useState<{
    p1: NormalizedPoint;
    p2: NormalizedPoint;
    isEditExisting: boolean;
  } | null>(null);

  const dragPendingScaleRef = useRef<{ endpointIndex: 0 | 1 } | null>(null);
  const cadAutoScaleDismissedPagesRef = useRef<Set<number>>(new Set());

  const currentCalibration = calibrations[currentPageIndex];

  const getCachedPageDims = useCallback(
    (pageIndex: number) => {
      const p = pageCacheRef.current.get(pageIndex);
      return p ? { width: p.width, height: p.height } : undefined;
    },
    [pageCacheRef]
  );

  // Reconcile lazily rendered multi-page calibration once the target page finishes rendering
  const reconcileOnPageRendered = useCallback(
    (page: RenderedPage) => {
      setCalibrations((prev) => {
        const current = prev[page.pageIndex];
        const reconciled = reconcilePendingPageCalibration(current, page.width, page.height);
        if (!reconciled) return prev;
        return {
          ...prev,
          [page.pageIndex]: reconciled,
        };
      });
    },
    [setCalibrations]
  );

  useEffect(() => {
    if (renderedPage) {
      reconcileOnPageRendered(renderedPage);
    }
  }, [renderedPage, reconcileOnPageRendered]);

  const reconcileDismissedOnUndoRedo = useCallback(
    (
      prevCalibrations: Record<number, PageCalibration | undefined>,
      nextCalibrations: Record<number, PageCalibration | undefined>
    ) => {
      reconcileCadAutoScaleDismissedSet(
        prevCalibrations,
        nextCalibrations,
        cadAutoScaleDismissedPagesRef.current
      );
    },
    []
  );

  // Silently apply AutoCAD DWG/DXF built-in scale on open when no manual scale & not dismissed
  useEffect(() => {
    if (!doc || doc.sourceType !== 'DWG' || !renderedPage) return;
    const cad = renderedPage.cadAutoScale;
    if (!cad) return;
    const pageIdx = renderedPage.pageIndex;
    if (calibrations[pageIdx] || cadAutoScaleDismissedPagesRef.current.has(pageIdx)) return;

    const autoCal = buildCadAutoScaleCalibration({
      projectId: project.id,
      pageIndex: pageIdx,
      pageWidthPx: renderedPage.width,
      pageHeightPx: renderedPage.height,
      cadAutoScale: cad,
      focusBounds: renderedPage.cadFocusBounds,
    });

    setCalibrations((prev) => {
      if (prev[pageIdx]) return prev;
      return {
        ...prev,
        [pageIdx]: autoCal,
      };
    });
  }, [doc, renderedPage, calibrations, project.id, setCalibrations]);

  const applyScaleValues = useCallback(
    (
      p1: NormalizedPoint,
      p2: NormalizedPoint,
      realLength: number,
      unit: MeasurementUnit,
      applyAll = applyScaleToAllPages
    ) => {
      if (!renderedPage) return;
      pushUndoSnapshot();

      const { nextCalibrations, indices } = buildAppliedCalibrationsForPages({
        prevCalibrations: calibrations,
        projectId: project.id,
        sourcePageIndex: currentPageIndex,
        sourcePageWidthPx: renderedPage.width,
        sourcePageHeightPx: renderedPage.height,
        p1,
        p2,
        realLength,
        unit,
        pageCount: project.pageCount,
        applyAll,
        cadAutoApplied: false,
        getCachedPageDims,
      });

      for (const pIdx of indices) {
        cadAutoScaleDismissedPagesRef.current.delete(pIdx);
      }

      setCalibrations(nextCalibrations);
      onUpdatePreferences({
        lastReferenceLength: realLength,
        lastReferenceUnit: unit,
        applyScaleToAllPages: applyAll,
      });
      setPendingQuickScale(null);
      setPendingCalModal(null);
      setActiveTool('DISTANCE');
      if (applyAll && project.pageCount > 1) {
        showToast(t.copiedScaleNotice);
      }
    },
    [
      renderedPage,
      pushUndoSnapshot,
      calibrations,
      project.id,
      project.pageCount,
      currentPageIndex,
      applyScaleToAllPages,
      getCachedPageDims,
      setCalibrations,
      onUpdatePreferences,
      setActiveTool,
      showToast,
      t.copiedScaleNotice,
    ]
  );

  const handleCopyScaleToAllPages = useCallback(() => {
    if (!currentCalibration || project.pageCount <= 1) return;
    pushUndoSnapshot();
    const now = Date.now();
    setCalibrations((prev) => {
      const next = { ...prev };
      for (let i = 0; i < project.pageCount; i++) {
        cadAutoScaleDismissedPagesRef.current.delete(i);
        if (i === currentPageIndex) {
          next[i] = {
            ...currentCalibration,
            id: `${project.id}:${i}`,
            pageIndex: i,
            updatedAt: now,
            pendingReconcile: false,
          };
          continue;
        }
        const cachedDims = getCachedPageDims(i);
        if (cachedDims && cachedDims.width > 0 && cachedDims.height > 0) {
          next[i] = scaleCalibrationForPage(
            currentCalibration,
            i,
            cachedDims.width,
            cachedDims.height,
            project.id,
            now
          );
        } else {
          next[i] = {
            ...currentCalibration,
            id: `${project.id}:${i}`,
            pageIndex: i,
            updatedAt: now,
            pendingReconcile: true,
          };
        }
      }
      return next;
    });
    showToast(t.copiedScaleNotice);
  }, [
    currentCalibration,
    project.pageCount,
    project.id,
    currentPageIndex,
    pushUndoSnapshot,
    getCachedPageDims,
    setCalibrations,
    showToast,
    t.copiedScaleNotice,
  ]);

  const handleApplyPdfRatio = useCallback(
    (ratio: number) => {
      if (!renderedPage || !renderedPage.pdfPointsWidth || !Number.isFinite(ratio) || ratio <= 0) {
        return;
      }
      pushUndoSnapshot();
      const baseCal = createCalibrationFromPdfRatio(
        ratio,
        renderedPage.pdfPointsWidth,
        renderedPage.width,
        renderedPage.height,
        project.id,
        currentPageIndex
      );
      const { nextCalibrations, indices } = buildAppliedCalibrationsForPages({
        prevCalibrations: calibrations,
        projectId: project.id,
        sourcePageIndex: currentPageIndex,
        sourcePageWidthPx: renderedPage.width,
        sourcePageHeightPx: renderedPage.height,
        p1: baseCal.p1,
        p2: baseCal.p2,
        realLength: baseCal.realLength,
        unit: baseCal.unit,
        pageCount: project.pageCount,
        applyAll: applyScaleToAllPages,
        cadAutoApplied: false,
        getCachedPageDims,
      });
      for (const idx of indices) {
        cadAutoScaleDismissedPagesRef.current.delete(idx);
      }
      setCalibrations(nextCalibrations);
      setPendingQuickScale(null);
      setDraftPoints([]);
      setIsScaleSelected(false);
      showToast(t.appliedRatioNotice(`1:${ratio}`));
    },
    [
      renderedPage,
      pushUndoSnapshot,
      calibrations,
      project.id,
      project.pageCount,
      currentPageIndex,
      applyScaleToAllPages,
      getCachedPageDims,
      setCalibrations,
      setDraftPoints,
      setIsScaleSelected,
      showToast,
      t,
    ]
  );

  const handleApplyCadAutoScale = useCallback(() => {
    const cad = renderedPage?.cadAutoScale;
    if (!renderedPage || !cad) return;
    pushUndoSnapshot();
    cadAutoScaleDismissedPagesRef.current.delete(currentPageIndex);
    const autoCal = buildCadAutoScaleCalibration({
      projectId: project.id,
      pageIndex: currentPageIndex,
      pageWidthPx: renderedPage.width,
      pageHeightPx: renderedPage.height,
      cadAutoScale: cad,
      focusBounds: renderedPage.cadFocusBounds,
    });
    setCalibrations((prev) => ({
      ...prev,
      [currentPageIndex]: autoCal,
    }));
    onUpdatePreferences({
      lastReferenceLength: autoCal.realLength,
      lastReferenceUnit: cad.unit,
    });
    setPendingQuickScale(null);
    setDraftPoints([]);
    setIsScaleSelected(false);
    setActiveTool('DISTANCE');
    showToast(t.cadScaleAppliedNotice(cad.label));
  }, [
    renderedPage,
    pushUndoSnapshot,
    currentPageIndex,
    project.id,
    setCalibrations,
    onUpdatePreferences,
    setDraftPoints,
    setIsScaleSelected,
    setActiveTool,
    showToast,
    t,
  ]);

  const handleClearCalibration = useCallback(
    (clearAllPages = false) => {
      if (!currentCalibration && Object.keys(calibrations).length === 0) return;
      pushUndoSnapshot();
      if (clearAllPages && project.pageCount > 1) {
        for (let i = 0; i < project.pageCount; i++) {
          cadAutoScaleDismissedPagesRef.current.add(i);
        }
      } else {
        cadAutoScaleDismissedPagesRef.current.add(currentPageIndex);
      }
      setCalibrations((prev) => {
        if (clearAllPages && project.pageCount > 1) {
          return {};
        }
        const next = { ...prev };
        delete next[currentPageIndex];
        return next;
      });
      setIsScaleSelected(false);
      setPendingCalModal(null);
      setPendingQuickScale(null);
      showToast(t.clearedScaleNotice);
    },
    [
      currentCalibration,
      calibrations,
      pushUndoSnapshot,
      project.pageCount,
      currentPageIndex,
      setCalibrations,
      setIsScaleSelected,
      showToast,
      t.clearedScaleNotice,
    ]
  );

  const updateCalibrationEndpointsOnDrag = useCallback(
    (pointIndex: number, snappedPt: NormalizedPoint) => {
      setCalibrations((prev) => {
        const cal = prev[currentPageIndex];
        if (!cal || !renderedPage) return prev;
        const updated: PageCalibration = {
          ...cal,
          p1: pointIndex === 0 ? snappedPt : cal.p1,
          p2: pointIndex === 1 ? snappedPt : cal.p2,
          pageWidthPx: renderedPage.width,
          pageHeightPx: renderedPage.height,
          updatedAt: Date.now(),
          cadAutoApplied: false,
          pendingReconcile: false,
        };
        if (applyScaleToAllPages && project.pageCount > 1) {
          const next = { ...prev };
          for (let i = 0; i < project.pageCount; i++) {
            if (i === currentPageIndex) {
              next[i] = updated;
              continue;
            }
            const cachedDims = getCachedPageDims(i);
            if (cachedDims && cachedDims.width > 0 && cachedDims.height > 0) {
              next[i] = scaleCalibrationForPage(
                updated,
                i,
                cachedDims.width,
                cachedDims.height,
                project.id,
                updated.updatedAt
              );
            } else {
              next[i] = {
                ...updated,
                id: `${project.id}:${i}`,
                pageIndex: i,
                pendingReconcile: true,
              };
            }
          }
          return next;
        }
        return { ...prev, [currentPageIndex]: updated };
      });
    },
    [
      setCalibrations,
      currentPageIndex,
      renderedPage,
      applyScaleToAllPages,
      project.pageCount,
      project.id,
      getCachedPageDims,
    ]
  );

  const pxPerDisplayUnit = useMemo(() => {
    if (!currentCalibration || !renderedPage) return null;
    return getPixelsPerDisplayUnit(currentCalibration, displayUnit, renderedPage.height);
  }, [currentCalibration, displayUnit, renderedPage]);

  const closestPdfHint = useMemo(() => {
    if (!pendingQuickScale || !renderedPage) return null;
    return findClosestPdfHint(
      pendingQuickScale.p1,
      pendingQuickScale.p2,
      renderedPage.textHints
    );
  }, [pendingQuickScale, renderedPage]);

  return {
    pendingQuickScale,
    setPendingQuickScale,
    pendingCalModal,
    setPendingCalModal,
    dragPendingScaleRef,
    cadAutoScaleDismissedPagesRef,
    currentCalibration,
    pxPerDisplayUnit,
    closestPdfHint,
    reconcileOnPageRendered,
    reconcileDismissedOnUndoRedo,
    applyScaleValues,
    handleCopyScaleToAllPages,
    handleApplyPdfRatio,
    handleApplyCadAutoScale,
    handleClearCalibration,
    updateCalibrationEndpointsOnDrag,
  };
}
