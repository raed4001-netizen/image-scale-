import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CadDetectedShape,
  CadDiffAlignment,
  CadDiffViewMode,
  EngineLoadProgress,
  HdViewportTile,
  HvacSystemCategory,
  MeasurementItem,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  Project,
  RenderedPage,
} from '../../types/scalemeter';
import { computeDwgDiff } from '../../utils/dwgDiffEngine';
import { classifyHvacLayerSystem } from '../../utils/hvacDuctTakeoff';
import { collectTraceSegments } from '../../utils/tracePathEngine';
import {
  DwgScene,
  filterDwgGpuBuffersByLayers,
  filterDwgGpuBuffersBySingleLayer,
  getDwgLayoutScene,
  hasRenderableDwgGeometry,
  renderDwgSceneToCanvas,
  renderDwgViewportTextOverlay,
  subscribeDwgHydration,
} from '../../utils/dwgEngine';
import { subscribeShxRegistry } from '../../utils/shxFontRegistry';
import { LruPageCache } from '../../utils/pdfCache';
import {
  getCachedLoadedDocument,
  isDocumentCached,
  setCachedLoadedDocument,
} from '../../utils/docMemoryCache';
import {
  extractPageCadIntelligence,
  LoadedDocument,
  loadDocumentFromBlob,
  renderDocumentPageFast,
  renderPdfRegionRoi,
} from '../../utils/pdfEngine';
import {
  computeViewportRoiPlan,
  findCoveringHdTileInCache,
  getAdaptiveCanvasProfile,
  mergeHdTileCache,
  pickVisibleHdTiles,
} from '../../utils/spatialIndex';
import {
  computeAndroidDwgExecutionPlan,
  detectBrowserAndroidCadCapabilities,
} from '../../utils/androidCadEngine';
import { getProjectData, getProjectFileBlob, saveProjectDwgSceneCache } from '../../utils/storage';
import {
  createWebGLCadViewport,
  WebGLCadViewportController,
} from '../../utils/webglCadRenderer';
import {
  clientPointToNorm,
  computeFitMetricsForPage,
  computeZoomAroundViewportPoint,
  DEFAULT_PDF_BASE_SCALE,
  getDwgSceneCacheMaxVerts,
  LiveViewportTransform,
  releaseUnusedHdTileCanvases,
  shouldReRenderCpuDwgBase,
} from './viewportHelpers';

export interface UseCanvasViewportControllerOptions {
  project: Project;
  currentPageIndex: number;
  cadDarkMode: boolean;
  cadLineWeight: number;
  isPanningGesture: boolean;
  highlightLayerShapes: boolean;
  isCoarsePointer: boolean;
  onDocumentDataLoaded: (data: {
    project?: Project;
    calibrations: Record<number, PageCalibration | undefined>;
    measurements: MeasurementItem[];
  }) => void;
  onPageSwitchReset: () => void;
  onResetHover?: () => void;
  onPageRendered?: (page: RenderedPage) => void;
  onWheelGesture?: () => void;
}

export function useCanvasViewportController({
  project,
  currentPageIndex,
  cadDarkMode,
  cadLineWeight,
  isPanningGesture,
  highlightLayerShapes,
  isCoarsePointer,
  onDocumentDataLoaded,
  onPageSwitchReset,
  onResetHover,
  onPageRendered,
  onWheelGesture,
}: UseCanvasViewportControllerOptions) {
  const [doc, setDoc] = useState<LoadedDocument | null>(null);
  const [renderedPage, setRenderedPage] = useState<RenderedPage | null>(null);
  const [isLoadingDoc, setIsLoadingDoc] = useState(true);
  const [docLoadProgress, setDocLoadProgress] = useState<EngineLoadProgress | null>(null);
  const [cadIndexProgress, setCadIndexProgress] = useState<EngineLoadProgress | null>(null);
  const [docError, setDocError] = useState<string | null>(null);
  const [pageTitles, setPageTitles] = useState<Record<number, string>>({});

  const pageCacheRef = useRef<LruPageCache<RenderedPage>>(
    new LruPageCache<RenderedPage>(8, (_idx, evicted) => {
      evicted.canvas.width = 0;
      evicted.canvas.height = 0;
    })
  );
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const cadTextCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const layerSpotlightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const interactiveOverlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const interactiveOverlayDrawFnRef = useRef<(() => void) | null>(null);
  const onResetHoverRef = useRef(onResetHover);
  onResetHoverRef.current = onResetHover;
  const webglCtrlRef = useRef<WebGLCadViewportController | null>(null);
  const [isWebGLCadActive, setIsWebGLCadActive] = useState(false);
  const renderedSizeRef = useRef<{ width: number; height: number } | null>(null);
  const hdTileWrapperRefs = useRef<Map<HdViewportTile, HTMLDivElement>>(new Map());
  const spotlightBuffersRef = useRef<{
    layerIndex: number;
    isHover: boolean;
    gpuLineCoords: Float32Array;
    gpuLineVertexCount: number;
    gpuFillCoords: Float32Array;
    gpuFillVertexCount: number;
    fallbackSegments?: PdfVectorSegment[];
    detectedShapes?: CadDetectedShape[];
  } | null>(null);

  const [hdTiles, setHdTiles] = useState<HdViewportTile[]>([]);
  const [hdTileStyleKey, setHdTileStyleKey] = useState('');

  // DWG Layer visibility, solo isolation & live spotlight inspection state
  const [hiddenLayerIndices, setHiddenLayerIndices] = useState<Set<number>>(new Set());
  const [isolatedLayerIndex, setIsolatedLayerIndex] = useState<number | null>(null);
  const [isolatedSystem, setIsolatedSystem] = useState<HvacSystemCategory | null>(null);
  const isolatedSnapshotRef = useRef<number[] | null>(null);
  const [isLayerPickerActive, setIsLayerPickerActive] = useState(false);
  const [pickedLayerIndex, setPickedLayerIndex] = useState<number | null>(null);
  const [hoveredLayerIndex, setHoveredLayerIndex] = useState<number | null>(null);

  // SHX updates & DWG revision diff
  const [cadHydrationRev, setCadHydrationRev] = useState(0);
  const [shxRevision, setShxRevision] = useState(0);
  const diffInputRef = useRef<HTMLInputElement | null>(null);
  const [diffRevisionDoc, setDiffRevisionDoc] = useState<{
    filename: string;
    rootScene: DwgScene;
  } | null>(null);
  const [diffViewMode, setDiffViewMode] = useState<CadDiffViewMode>('OVERLAY');
  const [diffAlignMode, setDiffAlignMode] = useState<CadDiffAlignment>('WORLD');
  const [isDiffLoading, setIsDiffLoading] = useState(false);

  // Viewport Transform (pan & zoom)
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const baseTransformRef = useRef<HTMLDivElement | null>(null);
  const stageTransformRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 1000, height: 680 });
  const [zoom, setZoom] = useState(1);
  const [fitScale, setFitScale] = useState(1);
  const [fullFitScale, setFullFitScale] = useState(1);
  const [focusFitScale, setFocusFitScale] = useState(1);
  const [cadViewMode, setCadViewMode] = useState<'FOCUS' | 'FULL'>('FULL');
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const focusBounds = renderedPage?.cadFocusBounds ?? null;
  const minZoomScale = Math.max(0.02, Math.min(fullFitScale, fitScale) * 0.4);
  const maxZoomScale = Math.max(fullFitScale, focusFitScale) * 48.0;

  const liveTransformRef = useRef<LiveViewportTransform>({ zoom: 1, panX: 0, panY: 0 });
  const rafTransformRef = useRef<number | null>(null);
  const panZoomReactTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastReactSyncTimeRef = useRef<number>(0);
  const gpuRedrawRafRef = useRef<number | null>(null);
  const wheelIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasPinchingRef = useRef(false);
  const lastWheelOrPinchAtRef = useRef(0);
  const [isGesturingFast, setIsGesturingFast] = useState(false);

  const fastPoolCacheRef = useRef<{
    gpuLineCoords: Float32Array | undefined;
    gpuLineVertexCount: number;
    hiddenLayerIndices: ReadonlySet<number>;
    cellX: number;
    cellY: number;
    pool: PdfVectorSegment[];
  } | null>(null);

  const onDocumentDataLoadedRef = useRef(onDocumentDataLoaded);
  onDocumentDataLoadedRef.current = onDocumentDataLoaded;
  const onPageSwitchResetRef = useRef(onPageSwitchReset);
  onPageSwitchResetRef.current = onPageSwitchReset;
  const onPageRenderedRef = useRef(onPageRendered);
  onPageRenderedRef.current = onPageRendered;
  const onWheelGestureRef = useRef(onWheelGesture);
  onWheelGestureRef.current = onWheelGesture;

  const updateHdTiles = useCallback(
    (
      updater:
        | HdViewportTile[]
        | ((prev: HdViewportTile[]) => HdViewportTile[])
    ) => {
      setHdTiles((prev) => {
        const next = typeof updater === 'function' ? updater(prev) : updater;
        releaseUnusedHdTileCanvases(prev, next);
        return next;
      });
    },
    []
  );

  useEffect(() => {
    return subscribeShxRegistry(() => {
      setShxRevision((v) => v + 1);
    });
  }, []);

  const deviceMemoryGb =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined;
  const deviceDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  const adaptiveProfile = useMemo(
    () =>
      getAdaptiveCanvasProfile({
        viewportWidth: viewportSize.width,
        viewportHeight: viewportSize.height,
        devicePixelRatio: deviceDpr,
        deviceMemoryGb,
        isCoarsePointer,
      }),
    [viewportSize.width, viewportSize.height, deviceDpr, deviceMemoryGb, isCoarsePointer]
  );

  const adaptiveProfileRef = useRef(adaptiveProfile);
  adaptiveProfileRef.current = adaptiveProfile;
  const cadDarkModeRef = useRef(cadDarkMode);
  cadDarkModeRef.current = cadDarkMode;
  const cadLineWeightRef = useRef(cadLineWeight);
  cadLineWeightRef.current = cadLineWeight;
  const isWebGLCadActiveRef = useRef(isWebGLCadActive);
  isWebGLCadActiveRef.current = isWebGLCadActive;
  const isGesturingFastRef = useRef(isGesturingFast);
  isGesturingFastRef.current = isGesturingFast;
  const isPanningGestureRef = useRef(isPanningGesture);
  isPanningGestureRef.current = isPanningGesture;
  const hiddenLayerIndicesRef = useRef(hiddenLayerIndices);
  hiddenLayerIndicesRef.current = hiddenLayerIndices;
  const hdTilesRef = useRef<HdViewportTile[]>(hdTiles);
  hdTilesRef.current = hdTiles;
  const hdTileStyleKeyRef = useRef<string>(hdTileStyleKey);
  hdTileStyleKeyRef.current = hdTileStyleKey;
  const activeDwgSceneRef = useRef<DwgScene | undefined>(undefined);

  useEffect(() => {
    pageCacheRef.current.setMaxEntries(adaptiveProfile.pageCacheSize);
  }, [adaptiveProfile.pageCacheSize]);

  const drawLiveWebGLFrame = useCallback(() => {
    const ctrl = webglCtrlRef.current;
    const stageSize = renderedSizeRef.current;
    const vpEl = viewportRef.current;
    if (!ctrl || !ctrl.isReady() || !stageSize || !vpEl) return;
    const cur = liveTransformRef.current;
    const prof = adaptiveProfileRef.current;
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    ctrl.renderFrame({
      stageWidth: stageSize.width,
      stageHeight: stageSize.height,
      panX: cur.panX,
      panY: cur.panY,
      zoom: cur.zoom,
      viewportWidth: vpEl.clientWidth,
      viewportHeight: vpEl.clientHeight,
      dpr: Math.min(prof.maxWebGlDpr, rawDpr),
      darkMode: cadDarkModeRef.current,
      lineWidth: cadLineWeightRef.current * prof.minLineWidthBoost,
      interacting: isGesturingFastRef.current || isPanningGestureRef.current,
      mobileProfile: prof.isMobileProfile,
    });
  }, []);

  const drawCadTextFrame = useCallback(() => {
    const canvas = cadTextCanvasRef.current;
    const stageSize = renderedSizeRef.current;
    const vpEl = viewportRef.current;
    const scene = activeDwgSceneRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (!isWebGLCadActiveRef.current || !scene || !stageSize || !vpEl) {
      if (canvas.width > 0 && canvas.height > 0) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const vw = vpEl.clientWidth;
    const vh = vpEl.clientHeight;
    if (vw <= 0 || vh <= 0) return;
    const prof = adaptiveProfileRef.current;
    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const dpr = Math.min(prof.maxWebGlDpr, rawDpr);
    const targetW = Math.max(1, Math.round(vw * dpr));
    const targetH = Math.max(1, Math.round(vh * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    const cur = liveTransformRef.current;
    renderDwgViewportTextOverlay(ctx, scene, {
      viewportWidth: vw,
      viewportHeight: vh,
      stageWidth: stageSize.width,
      stageHeight: stageSize.height,
      panX: cur.panX,
      panY: cur.panY,
      zoom: cur.zoom,
      dpr,
      darkTheme: cadDarkModeRef.current,
      lineWeight: cadLineWeightRef.current,
      hiddenLayerIndices: hiddenLayerIndicesRef.current,
      isGesturing: isGesturingFastRef.current || isPanningGestureRef.current,
    });
  }, []);

  const drawSpotlightFrame = useCallback(() => {
    const canvas = layerSpotlightCanvasRef.current;
    const stageSize = renderedSizeRef.current;
    const vpEl = viewportRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const spot = spotlightBuffersRef.current;
    if (!spot || !stageSize || !vpEl) {
      if (canvas.width > 0 && canvas.height > 0) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const targetW = Math.max(1, Math.round(vpEl.clientWidth * dpr));
    const targetH = Math.max(1, Math.round(vpEl.clientHeight * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vpEl.clientWidth, vpEl.clientHeight);

    const cur = liveTransformRef.current;
    const wPx = stageSize.width * cur.zoom;
    const hPx = stageSize.height * cur.zoom;
    if (wPx <= 0 || hPx <= 0) return;

    const visMinX = (-cur.panX - 16) / wPx;
    const visMaxX = (vpEl.clientWidth - cur.panX + 16) / wPx;
    const visMinY = (-cur.panY - 16) / hPx;
    const visMaxY = (vpEl.clientHeight - cur.panY + 16) / hPx;

    if (spot.gpuFillVertexCount >= 3) {
      ctx.fillStyle = spot.isHover ? 'rgba(0, 229, 255, 0.22)' : 'rgba(52, 211, 153, 0.12)';
      ctx.beginPath();
      const fc = spot.gpuFillCoords;
      for (let v = 0; v + 2 < spot.gpuFillVertexCount; v += 3) {
        const o = v * 2;
        ctx.moveTo(cur.panX + fc[o] * wPx, cur.panY + fc[o + 1] * hPx);
        ctx.lineTo(cur.panX + fc[o + 2] * wPx, cur.panY + fc[o + 3] * hPx);
        ctx.lineTo(cur.panX + fc[o + 4] * wPx, cur.panY + fc[o + 5] * hPx);
        ctx.closePath();
      }
      ctx.fill();
    }

    if (spot.isHover) {
      ctx.strokeStyle = '#00E5FF';
      ctx.lineWidth = 2.6;
      ctx.lineCap = 'round';
      ctx.beginPath();

      if (spot.gpuLineVertexCount >= 2) {
        const lc = spot.gpuLineCoords;
        const segs = spot.gpuLineVertexCount >> 1;
        for (let s = 0; s < segs; s++) {
          const o = s * 4;
          const x1 = lc[o];
          const y1 = lc[o + 1];
          const x2 = lc[o + 2];
          const y2 = lc[o + 3];
          if (
            (x1 < visMinX && x2 < visMinX) ||
            (x1 > visMaxX && x2 > visMaxX) ||
            (y1 < visMinY && y2 < visMinY) ||
            (y1 > visMaxY && y2 > visMaxY)
          ) {
            continue;
          }
          ctx.moveTo(cur.panX + x1 * wPx, cur.panY + y1 * hPx);
          ctx.lineTo(cur.panX + x2 * wPx, cur.panY + y2 * hPx);
        }
      } else if (spot.fallbackSegments) {
        for (const seg of spot.fallbackSegments) {
          ctx.moveTo(cur.panX + seg.p1.x * wPx, cur.panY + seg.p1.y * hPx);
          ctx.lineTo(cur.panX + seg.p2.x * wPx, cur.panY + seg.p2.y * hPx);
        }
      }
      ctx.stroke();
    }

    const shapes = spot.detectedShapes;
    if (shapes && shapes.length > 0) {
      const visibleOpen: CadDetectedShape[] = [];
      const visibleClosed: CadDetectedShape[] = [];
      for (let i = 0; i < shapes.length; i++) {
        const sh = shapes[i];
        if (sh.maxX < visMinX || sh.minX > visMaxX || sh.maxY < visMinY || sh.minY > visMaxY) {
          continue;
        }
        if (sh.closed && sh.points.length >= 3) visibleClosed.push(sh);
        else if (sh.points.length >= 2) visibleOpen.push(sh);
      }

      if (visibleClosed.length > 0) {
        ctx.fillStyle = 'rgba(52, 211, 153, 0.16)';
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.92)';
        ctx.lineWidth = 2.0;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < visibleClosed.length; i++) {
          const pts = visibleClosed[i].points;
          ctx.moveTo(cur.panX + pts[0].x * wPx, cur.panY + pts[0].y * hPx);
          for (let j = 1; j < pts.length; j++) {
            ctx.lineTo(cur.panX + pts[j].x * wPx, cur.panY + pts[j].y * hPx);
          }
          ctx.closePath();
        }
        ctx.fill();
        ctx.stroke();
      }

      if (visibleOpen.length > 0) {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < visibleOpen.length; i++) {
          const pts = visibleOpen[i].points;
          ctx.moveTo(cur.panX + pts[0].x * wPx, cur.panY + pts[0].y * hPx);
          for (let j = 1; j < pts.length; j++) {
            ctx.lineTo(cur.panX + pts[j].x * wPx, cur.panY + pts[j].y * hPx);
          }
        }
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.28)';
        ctx.lineWidth = 5.5;
        ctx.stroke();
        ctx.strokeStyle = '#38BDF8';
        ctx.lineWidth = 2.1;
        ctx.stroke();

        if (visibleOpen.length <= 280) {
          ctx.fillStyle = '#F8FAFC';
          ctx.strokeStyle = '#00E5FF';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          for (let i = 0; i < visibleOpen.length; i++) {
            const pts = visibleOpen[i].points;
            const first = pts[0];
            const last = pts[pts.length - 1];
            const fx = cur.panX + first.x * wPx;
            const fy = cur.panY + first.y * hPx;
            ctx.moveTo(fx + 2.6, fy);
            ctx.arc(fx, fy, 2.6, 0, Math.PI * 2);
            const lx = cur.panX + last.x * wPx;
            const ly = cur.panY + last.y * hPx;
            ctx.moveTo(lx + 2.6, ly);
            ctx.arc(lx, ly, 2.6, 0, Math.PI * 2);
          }
          ctx.fill();
          ctx.stroke();
        }
      }
    }
  }, []);

  const scheduleGpuRedraw = useCallback(() => {
    if (gpuRedrawRafRef.current !== null) return;
    gpuRedrawRafRef.current = requestAnimationFrame(() => {
      gpuRedrawRafRef.current = null;
      drawLiveWebGLFrame();
      drawCadTextFrame();
      drawSpotlightFrame();
      interactiveOverlayDrawFnRef.current?.();
    });
  }, [drawLiveWebGLFrame, drawCadTextFrame, drawSpotlightFrame]);

  const commitViewportTransform = useCallback(
    (nextZoom: number, nextPanX: number, nextPanY: number, rafCoalesce = true) => {
      liveTransformRef.current = { zoom: nextZoom, panX: nextPanX, panY: nextPanY };
      const tf = `translate3d(${nextPanX}px, ${nextPanY}px, 0) scale(${nextZoom})`;
      if (baseTransformRef.current) {
        baseTransformRef.current.style.transform = tf;
      }
      if (stageTransformRef.current) {
        stageTransformRef.current.style.transform = tf;
      }
      hdTileWrapperRefs.current.forEach((el, tile) => {
        el.style.transform = `translate3d(${nextPanX + tile.baseX * nextZoom}px, ${nextPanY + tile.baseY * nextZoom}px, 0)`;
        el.style.width = `${tile.baseW * nextZoom}px`;
        el.style.height = `${tile.baseH * nextZoom}px`;
      });
      if (gpuRedrawRafRef.current !== null) {
        cancelAnimationFrame(gpuRedrawRafRef.current);
        gpuRedrawRafRef.current = null;
      }
      drawLiveWebGLFrame();
      drawCadTextFrame();
      drawSpotlightFrame();
      interactiveOverlayDrawFnRef.current?.();

      if (!rafCoalesce) {
        if (rafTransformRef.current !== null) {
          cancelAnimationFrame(rafTransformRef.current);
          rafTransformRef.current = null;
        }
        if (panZoomReactTimerRef.current !== null) {
          clearTimeout(panZoomReactTimerRef.current);
          panZoomReactTimerRef.current = null;
        }
        lastReactSyncTimeRef.current = performance.now();
        setZoom(nextZoom);
        setPan({ x: nextPanX, y: nextPanY });
        return;
      }

      if (
        isPanningGestureRef.current ||
        wasPinchingRef.current ||
        wheelIdleTimerRef.current !== null
      ) {
        return;
      }

      const now = performance.now();
      const elapsed = now - lastReactSyncTimeRef.current;
      if (elapsed >= 90) {
        lastReactSyncTimeRef.current = now;
        if (panZoomReactTimerRef.current !== null) {
          clearTimeout(panZoomReactTimerRef.current);
          panZoomReactTimerRef.current = null;
        }
        setZoom(nextZoom);
        setPan({ x: nextPanX, y: nextPanY });
      } else if (panZoomReactTimerRef.current === null) {
        panZoomReactTimerRef.current = setTimeout(() => {
          panZoomReactTimerRef.current = null;
          lastReactSyncTimeRef.current = performance.now();
          const cur = liveTransformRef.current;
          setZoom(cur.zoom);
          setPan({ x: cur.panX, y: cur.panY });
        }, Math.max(16, 90 - elapsed));
      }
    },
    [drawLiveWebGLFrame, drawCadTextFrame, drawSpotlightFrame]
  );

  useEffect(() => {
    return () => {
      if (rafTransformRef.current !== null) {
        cancelAnimationFrame(rafTransformRef.current);
      }
      if (gpuRedrawRafRef.current !== null) {
        cancelAnimationFrame(gpuRedrawRafRef.current);
      }
      if (panZoomReactTimerRef.current !== null) {
        clearTimeout(panZoomReactTimerRef.current);
      }
      if (wheelIdleTimerRef.current !== null) {
        clearTimeout(wheelIdleTimerRef.current);
      }
      releaseUnusedHdTileCanvases(hdTilesRef.current, []);
      if (webglCtrlRef.current) {
        webglCtrlRef.current.dispose();
        webglCtrlRef.current = null;
      }
    };
  }, []);

  // Load binary file (or instant hit from in-memory preloadedDocCache) & saved calibrations/measurements
  useEffect(() => {
    let cancelled = false;
    let loadedDoc: LoadedDocument | null = null;

    async function init() {
      setIsLoadingDoc(true);
      setDocLoadProgress({ percent: 5, stage: 'RESTORING_SCENE_CACHE' });
      setDocError(null);
      try {
        const cachedDoc = getCachedLoadedDocument(project.id);
        if (cachedDoc) {
          const data = await getProjectData(project.id);
          if (cancelled) return;
          loadedDoc = cachedDoc;
          setDoc(cachedDoc);
          onDocumentDataLoadedRef.current(data);
          return;
        }

        const [blob, data] = await Promise.all([
          getProjectFileBlob(project.id),
          getProjectData(project.id),
        ]);
        if (!blob) throw new Error('File blob missing from local storage');
        const inferredName =
          project.sourceType === 'DWG'
            ? project.mimeType === 'application/dxf'
              ? `${project.title}.dxf`
              : `${project.title}.dwg`
            : project.title;
        const androidPlan = computeAndroidDwgExecutionPlan(
          detectBrowserAndroidCadCapabilities()
        );
        loadedDoc = await loadDocumentFromBlob(blob, project.sourceType, inferredName, {
          projectId: project.id,
          isMobileProfile: adaptiveProfileRef.current.isMobileProfile,
          androidTier: androidPlan.tier,
          onProgress: (p) => {
            if (!cancelled) setDocLoadProgress(p);
          },
        });
        if (cancelled) {
          loadedDoc.cleanup();
          return;
        }
        if (project.sourceType === 'DWG' && hasRenderableDwgGeometry(loadedDoc.dwgScene)) {
          const maxCacheVerts = Math.min(
            getDwgSceneCacheMaxVerts(adaptiveProfileRef.current.isMobileProfile),
            androidPlan.maxSceneCacheVerts
          );
          subscribeDwgHydration(loadedDoc.dwgScene, undefined, (hydratedScene) => {
            const totalVerts =
              (hydratedScene.gpuLineVertexCount ?? 0) + (hydratedScene.gpuFillVertexCount ?? 0);
            if (totalVerts <= maxCacheVerts) {
              setTimeout(() => {
                void saveProjectDwgSceneCache(project.id, hydratedScene);
              }, androidPlan.sceneCacheSaveDelayMs);
            }
          });
        }
        setCachedLoadedDocument(project.id, loadedDoc);
        setDoc(loadedDoc);
        onDocumentDataLoadedRef.current(data);
      } catch (err) {
        if (!cancelled) {
          setDocError(err instanceof Error ? err.message : 'Failed to load document');
        }
      } finally {
        if (!cancelled) {
          setIsLoadingDoc(false);
          setDocLoadProgress(null);
        }
      }
    }

    init();

    return () => {
      cancelled = true;
      pageCacheRef.current.clear();
      if (loadedDoc && !isDocumentCached(loadedDoc)) {
        loadedDoc.cleanup();
      }
    };
  }, [project.id, project.sourceType, project.title, project.mimeType]);

  // Two-phase progressive page rendering + LRU page cache + background next-page prefetch
  useEffect(() => {
    if (!doc) return;
    const abortCtrl = new AbortController();
    const { signal } = abortCtrl;
    let prefetchTimer: ReturnType<typeof setTimeout> | null = null;
    let unsubDwgHydration: (() => void) | null = null;

    const resetSelectionForPage = () => {
      updateHdTiles([]);
      onPageSwitchResetRef.current();
    };

    const attachDwgHydration = () => {
      if (doc.sourceType !== 'DWG' || !doc.dwgScene || doc.dwgScene.cadReady !== false) {
        return;
      }
      setCadIndexProgress({ percent: 15, stage: 'INDEXING_SPATIAL_GRID' });
      unsubDwgHydration = subscribeDwgHydration(
        doc.dwgScene,
        (p) => {
          if (!signal.aborted) setCadIndexProgress(p);
        },
        (hydratedScene) => {
          if (signal.aborted) return;
          setCadIndexProgress(null);
          setCadHydrationRev((v) => v + 1);
          const activeHydrated = getDwgLayoutScene(hydratedScene, currentPageIndex);
          const intel: Partial<RenderedPage> = {
            cadReady: true,
            vectorSegments: activeHydrated.vectorSegments,
            curvePrimitives: activeHydrated.curvePrimitives,
            vectorShapes: activeHydrated.vectorShapes,
            intersections: activeHydrated.intersections,
            spatialIndex: activeHydrated.spatialIndex,
            layers: activeHydrated.layers,
          };
          const cachedPage = pageCacheRef.current.get(currentPageIndex);
          if (cachedPage) {
            pageCacheRef.current.set(currentPageIndex, { ...cachedPage, ...intel });
          }
          setRenderedPage((curr) =>
            curr && curr.pageIndex === currentPageIndex ? { ...curr, ...intel } : curr
          );
        }
      );
    };

    const scheduleNextPagePrefetch = () => {
      if (doc.sourceType !== 'PDF' || doc.pageCount <= 1) return;
      const nextIdx = currentPageIndex + 1;
      if (nextIdx >= doc.pageCount || pageCacheRef.current.has(nextIdx)) return;
      prefetchTimer = setTimeout(() => {
        if (signal.aborted || pageCacheRef.current.has(nextIdx)) return;
        renderDocumentPageFast(doc, nextIdx, {
          targetScale: DEFAULT_PDF_BASE_SCALE,
          maxDim: adaptiveProfileRef.current.baseMaxDim,
          signal,
        })
          .then((prefetched) => {
            if (!signal.aborted && !pageCacheRef.current.has(nextIdx)) {
              pageCacheRef.current.set(nextIdx, prefetched);
            }
          })
          .catch(() => {});
      }, 420);
    };

    const run = async () => {
      setCadIndexProgress(null);
      const cached = pageCacheRef.current.get(currentPageIndex);
      if (cached) {
        setRenderedPage(cached);
        onPageRenderedRef.current?.(cached);
        resetSelectionForPage();
        if (!cached.cadReady && doc.sourceType === 'PDF') {
          const intel = await extractPageCadIntelligence(doc, cached, signal, (p) => {
            if (!signal.aborted) setCadIndexProgress(p);
          });
          if (signal.aborted) return;
          setCadIndexProgress(null);
          const updated: RenderedPage = { ...cached, ...intel };
          pageCacheRef.current.set(currentPageIndex, updated);
          setRenderedPage((curr) =>
            curr && curr.pageIndex === currentPageIndex ? { ...curr, ...intel } : curr
          );
          if (intel.pageTitle) {
            setPageTitles((prev) => ({ ...prev, [currentPageIndex]: intel.pageTitle! }));
          }
        } else {
          attachDwgHydration();
        }
        scheduleNextPagePrefetch();
        return;
      }

      const fastPage = await renderDocumentPageFast(doc, currentPageIndex, {
        targetScale: DEFAULT_PDF_BASE_SCALE,
        maxDim: adaptiveProfileRef.current.baseMaxDim,
        signal,
      });
      if (signal.aborted) return;

      pageCacheRef.current.set(currentPageIndex, fastPage);
      setRenderedPage(fastPage);
      onPageRenderedRef.current?.(fastPage);
      resetSelectionForPage();

      if (doc.sourceType === 'PDF') {
        const intel = await extractPageCadIntelligence(doc, fastPage, signal, (p) => {
          if (!signal.aborted) setCadIndexProgress(p);
        });
        if (signal.aborted) return;
        setCadIndexProgress(null);
        const enriched: RenderedPage = { ...fastPage, ...intel };
        pageCacheRef.current.set(currentPageIndex, enriched);
        setRenderedPage((curr) =>
          curr && curr.pageIndex === currentPageIndex ? { ...curr, ...intel } : curr
        );
        if (intel.pageTitle) {
          setPageTitles((prev) => ({ ...prev, [currentPageIndex]: intel.pageTitle! }));
        }
      } else {
        attachDwgHydration();
      }

      scheduleNextPagePrefetch();
    };

    run().catch((err) => {
      if (signal.aborted) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const msg = err instanceof Error ? err.message : 'Page render failed';
      if (msg.toLowerCase().includes('cancel')) return;
      setDocError(msg);
    });

    return () => {
      abortCtrl.abort();
      unsubDwgHydration?.();
      setCadIndexProgress(null);
      if (prefetchTimer) clearTimeout(prefetchTimer);
    };
  }, [doc, currentPageIndex, updateHdTiles]);

  const effectivePageCount = doc?.pageCount ?? project.pageCount;

  const dwgLayouts = useMemo(
    () => (doc?.sourceType === 'DWG' ? doc.dwgScene?.layouts ?? [] : []),
    [doc, cadHydrationRev]
  );

  const activeDwgScene = useMemo(
    () =>
      doc?.sourceType === 'DWG' && doc.dwgScene
        ? getDwgLayoutScene(doc.dwgScene, currentPageIndex)
        : undefined,
    [doc, currentPageIndex, cadHydrationRev]
  );
  activeDwgSceneRef.current = activeDwgScene;

  const dwgLayers = useMemo(
    () => (doc?.sourceType === 'DWG' ? activeDwgScene?.layers ?? [] : []),
    [doc, activeDwgScene]
  );

  const shapeCountByLayer = useMemo(() => {
    const counts = new Map<number, number>();
    const shapes = renderedPage?.vectorShapes;
    if (!shapes || shapes.length === 0) return counts;
    for (let i = 0; i < shapes.length; i++) {
      const li = shapes[i].layerIndex;
      if (li !== undefined) {
        counts.set(li, (counts.get(li) ?? 0) + 1);
      }
    }
    return counts;
  }, [renderedPage?.vectorShapes]);

  const getLayerLabel = useCallback(
    (layerIndex?: number) => {
      if (layerIndex === undefined) return '';
      return dwgLayers.find((l) => l.index === layerIndex)?.name ?? '';
    },
    [dwgLayers]
  );

  const visibleLayersCount = useMemo(
    () => dwgLayers.reduce((acc, l) => acc + (hiddenLayerIndices.has(l.index) ? 0 : 1), 0),
    [dwgLayers, hiddenLayerIndices]
  );

  const hiddenLayerKey = useMemo(
    () =>
      hiddenLayerIndices.size === 0
        ? ''
        : Array.from(hiddenLayerIndices)
            .sort((a, b) => a - b)
            .join(','),
    [hiddenLayerIndices]
  );

  const diffResult = useMemo(() => {
    if (!activeDwgScene || !diffRevisionDoc) return null;
    const revRoot = diffRevisionDoc.rootScene;
    const targetLayoutName = dwgLayouts[currentPageIndex]?.name?.toLowerCase();
    const matchingLayout = targetLayoutName
      ? revRoot.layouts?.find(
          (l: NonNullable<DwgScene['layouts']>[number]) =>
            l.name.toLowerCase() === targetLayoutName
        )
      : undefined;
    const revScene = getDwgLayoutScene(revRoot, matchingLayout?.index ?? 0);
    return computeDwgDiff(
      activeDwgScene,
      revScene,
      diffAlignMode,
      dwgLayouts[currentPageIndex]?.name ?? project.title,
      diffRevisionDoc.filename,
      hiddenLayerIndices
    );
  }, [
    activeDwgScene,
    diffRevisionDoc,
    diffAlignMode,
    dwgLayouts,
    currentPageIndex,
    project.title,
    hiddenLayerIndices,
  ]);

  // Initialize hidden layer state from DWG layer defaults whenever a document or layout switches
  useEffect(() => {
    const layers = activeDwgScene?.layers ?? [];
    const defHidden = new Set<number>();
    for (const l of layers) {
      if (!l.defaultVisible) defHidden.add(l.index);
    }
    setHiddenLayerIndices(defHidden);
    setIsolatedLayerIndex(null);
    isolatedSnapshotRef.current = null;
    setIsLayerPickerActive(false);
    setPickedLayerIndex(null);
    setHoveredLayerIndex(null);
    onResetHoverRef.current?.();
  }, [doc, activeDwgScene]);

  useEffect(() => {
    setDiffRevisionDoc(null);
  }, [doc]);

  const activeSpotlightLayerIndex =
    hoveredLayerIndex !== null
      ? hoveredLayerIndex
      : highlightLayerShapes && isolatedLayerIndex !== null
        ? isolatedLayerIndex
        : null;

  useEffect(() => {
    if (activeSpotlightLayerIndex === null || !renderedPage) {
      spotlightBuffersRef.current = null;
      drawSpotlightFrame();
      return;
    }
    const isHover = hoveredLayerIndex !== null;
    const layerShapes = (renderedPage.vectorShapes ?? []).filter(
      (s) => s.layerIndex === activeSpotlightLayerIndex
    );
    if (doc?.sourceType === 'DWG' && activeDwgScene) {
      const single = isHover
        ? filterDwgGpuBuffersBySingleLayer(activeDwgScene, activeSpotlightLayerIndex)
        : {
            gpuLineCoords: new Float32Array(0),
            gpuLineVertexCount: 0,
            gpuFillCoords: new Float32Array(0),
            gpuFillVertexCount: 0,
          };
      spotlightBuffersRef.current = {
        layerIndex: activeSpotlightLayerIndex,
        isHover,
        ...single,
        detectedShapes: layerShapes,
      };
    } else {
      spotlightBuffersRef.current = {
        layerIndex: activeSpotlightLayerIndex,
        isHover,
        gpuLineCoords: new Float32Array(0),
        gpuLineVertexCount: 0,
        gpuFillCoords: new Float32Array(0),
        gpuFillVertexCount: 0,
        fallbackSegments: isHover
          ? renderedPage.vectorSegments.filter((s) => s.layerIndex === activeSpotlightLayerIndex)
          : [],
        detectedShapes: layerShapes,
      };
    }
    scheduleGpuRedraw();
  }, [
    activeSpotlightLayerIndex,
    hoveredLayerIndex,
    doc,
    activeDwgScene,
    renderedPage,
    drawSpotlightFrame,
    scheduleGpuRedraw,
  ]);

  useEffect(() => {
    if (activeSpotlightLayerIndex !== null) {
      scheduleGpuRedraw();
    }
  }, [activeSpotlightLayerIndex, viewportSize.width, viewportSize.height, pan.x, pan.y, zoom, scheduleGpuRedraw]);

  const handleToggleLayerVisibility = useCallback((layerIndex: number) => {
    setIsolatedLayerIndex(null);
    isolatedSnapshotRef.current = null;
    setHiddenLayerIndices((prev) => {
      const next = new Set(prev);
      if (next.has(layerIndex)) next.delete(layerIndex);
      else next.add(layerIndex);
      return next;
    });
  }, []);

  const handleIsolateLayer = useCallback(
    (layerIndex: number) => {
      if (isolatedLayerIndex === layerIndex) {
        setHiddenLayerIndices(new Set(isolatedSnapshotRef.current ?? []));
        setIsolatedLayerIndex(null);
        isolatedSnapshotRef.current = null;
        return;
      }
      if (isolatedLayerIndex === null) {
        isolatedSnapshotRef.current = Array.from(hiddenLayerIndices);
      }
      const next = new Set<number>();
      for (const l of dwgLayers) {
        if (l.index !== layerIndex) next.add(l.index);
      }
      setHiddenLayerIndices(next);
      setIsolatedLayerIndex(layerIndex);
    },
    [isolatedLayerIndex, hiddenLayerIndices, dwgLayers]
  );

  const handleShowAllLayers = useCallback(() => {
    setHiddenLayerIndices(new Set());
    setIsolatedLayerIndex(null);
    setIsolatedSystem(null);
    isolatedSnapshotRef.current = null;
  }, []);

  const handleIsolateSystem = useCallback(
    (sys: HvacSystemCategory) => {
      if (isolatedSystem === sys) {
        setHiddenLayerIndices(new Set(isolatedSnapshotRef.current ?? []));
        setIsolatedSystem(null);
        setIsolatedLayerIndex(null);
        isolatedSnapshotRef.current = null;
        return;
      }
      if (isolatedLayerIndex === null && isolatedSystem === null) {
        isolatedSnapshotRef.current = Array.from(hiddenLayerIndices);
      }
      const next = new Set<number>();
      for (const l of dwgLayers) {
        if (classifyHvacLayerSystem(l.name) !== sys) {
          next.add(l.index);
        }
      }
      setHiddenLayerIndices(next);
      setIsolatedLayerIndex(null);
      setIsolatedSystem(sys);
    },
    [isolatedSystem, isolatedLayerIndex, hiddenLayerIndices, dwgLayers]
  );

  const handleClearSystemIsolation = useCallback(() => {
    setHiddenLayerIndices(new Set(isolatedSnapshotRef.current ?? []));
    setIsolatedSystem(null);
    setIsolatedLayerIndex(null);
    isolatedSnapshotRef.current = null;
  }, []);

  const handleHideAllLayers = useCallback(() => {
    const next = new Set<number>();
    for (const l of dwgLayers) {
      next.add(l.index);
    }
    setHiddenLayerIndices(next);
    setIsolatedLayerIndex(null);
    isolatedSnapshotRef.current = null;
  }, [dwgLayers]);

  // Track rendered page dimensions & activate live WebGL2 CAD GPU shader viewport when available
  useEffect(() => {
    renderedSizeRef.current = renderedPage
      ? { width: renderedPage.width, height: renderedPage.height }
      : null;

    if (
      !doc ||
      doc.sourceType !== 'DWG' ||
      !activeDwgScene ||
      (activeDwgScene.gpuLineVertexCount <= 0 &&
        activeDwgScene.gpuFillVertexCount <= 0 &&
        (activeDwgScene.blockInstances?.instanceCount ?? 0) <= 0) ||
      !renderedPage ||
      !webglCanvasRef.current
    ) {
      setIsWebGLCadActive(false);
      isWebGLCadActiveRef.current = false;
      scheduleGpuRedraw();
      return;
    }

    if (!webglCtrlRef.current || !webglCtrlRef.current.isReady()) {
      webglCtrlRef.current = createWebGLCadViewport(webglCanvasRef.current, false, () => {
        scheduleGpuRedraw();
      });
    }
    const ctrl = webglCtrlRef.current;
    if (!ctrl || !ctrl.isReady()) {
      setIsWebGLCadActive(false);
      isWebGLCadActiveRef.current = false;
      scheduleGpuRedraw();
      return;
    }

    if (diffResult) {
      const diffBuf = diffResult.buildBuffers(diffViewMode);
      ctrl.uploadGeometry(
        diffBuf.lineCoords,
        diffBuf.lineColors,
        diffBuf.lineVertexCount,
        diffBuf.fillCoords,
        diffBuf.fillColors,
        diffBuf.fillVertexCount,
        diffBuf.lineDashes,
        null,
        undefined
      );
    } else {
      const filteredGpu = filterDwgGpuBuffersByLayers(activeDwgScene, hiddenLayerIndices);
      ctrl.uploadGeometry(
        filteredGpu.gpuLineCoords,
        filteredGpu.gpuLineColors,
        filteredGpu.gpuLineVertexCount,
        filteredGpu.gpuFillCoords,
        filteredGpu.gpuFillColors,
        filteredGpu.gpuFillVertexCount,
        filteredGpu.gpuLineDashes,
        activeDwgScene.blockInstances,
        hiddenLayerIndices
      );
    }
    isWebGLCadActiveRef.current = true;
    setIsWebGLCadActive(true);
    scheduleGpuRedraw();
  }, [doc, activeDwgScene, renderedPage, hiddenLayerIndices, diffResult, diffViewMode, scheduleGpuRedraw]);

  useEffect(() => {
    if (isWebGLCadActive) {
      scheduleGpuRedraw();
    }
  }, [
    isWebGLCadActive,
    viewportSize.width,
    viewportSize.height,
    pan.x,
    pan.y,
    zoom,
    cadDarkMode,
    cadLineWeight,
    hiddenLayerKey,
    shxRevision,
    isGesturingFast,
    isPanningGesture,
    adaptiveProfile.maxWebGlDpr,
    adaptiveProfile.minLineWidthBoost,
    scheduleGpuRedraw,
  ]);

  // Blit base renderedPage canvas onto display <canvas> directly (handles CPU DWG fallback with darkTheme natively)
  useEffect(() => {
    const target = baseCanvasRef.current;
    if (!target || !renderedPage) return;
    const ctx = target.getContext('2d');
    if (!ctx) return;

    if (doc?.sourceType === 'DWG' && activeDwgScene) {
      if (isWebGLCadActive) {
        if (target.width > 0 && target.height > 0) {
          ctx.clearRect(0, 0, target.width, target.height);
        }
        return;
      }
      if (target.width !== renderedPage.width || target.height !== renderedPage.height) {
        target.width = renderedPage.width;
        target.height = renderedPage.height;
      }
      ctx.clearRect(0, 0, target.width, target.height);
      if (
        renderedPage.isLightweightProxyCanvas ||
        shouldReRenderCpuDwgBase({
          cadDarkMode,
          cadLineWeight,
          hiddenLayerCount: hiddenLayerIndices.size,
          hasDefaultHiddenLayer: dwgLayers.some((l) => !l.defaultVisible),
          shxRevision,
        })
      ) {
        const cpuDwgCanvas = renderDwgSceneToCanvas(
          activeDwgScene,
          renderedPage.width,
          renderedPage.height,
          undefined,
          1,
          {
            darkTheme: cadDarkMode,
            lineWeight: cadLineWeight,
            hiddenLayerIndices,
          }
        );
        ctx.drawImage(cpuDwgCanvas, 0, 0);
        return;
      }
    }

    if (target.width !== renderedPage.width || target.height !== renderedPage.height) {
      target.width = renderedPage.width;
      target.height = renderedPage.height;
    }
    ctx.clearRect(0, 0, target.width, target.height);
    ctx.drawImage(renderedPage.canvas, 0, 0);
  }, [
    renderedPage?.pageIndex,
    renderedPage?.width,
    renderedPage?.height,
    renderedPage?.canvas,
    isWebGLCadActive,
    doc,
    activeDwgScene,
    dwgLayers,
    cadDarkMode,
    cadLineWeight,
    hiddenLayerIndices,
    shxRevision,
  ]);

  // Debounced Multi-Tile LRU Overscan Clipped ROI Vector PDF / CPU-CAD Renderer
  useEffect(() => {
    const isWebGLDwg = isWebGLCadActive && doc?.sourceType === 'DWG';
    if (
      !doc ||
      (doc.sourceType !== 'PDF' && doc.sourceType !== 'DWG') ||
      !renderedPage ||
      renderedPage.pageIndex !== currentPageIndex ||
      isWebGLDwg
    ) {
      if (hdTilesRef.current.length > 0) updateHdTiles([]);
      return;
    }

    const desiredStyleKey = `${cadDarkMode}:${cadLineWeight}:${hiddenLayerKey}`;
    if (hdTileStyleKeyRef.current !== desiredStyleKey && hdTilesRef.current.length > 0) {
      updateHdTiles([]);
    }

    if (isGesturingFast) {
      return;
    }

    const roiDprCap = adaptiveProfile.isMobileProfile ? 2.5 : adaptiveProfile.maxWebGlDpr;
    const plan = computeViewportRoiPlan({
      viewportWidth: viewportSize.width,
      viewportHeight: viewportSize.height,
      panX: pan.x,
      panY: pan.y,
      zoom,
      dpr: Math.min(roiDprCap, window.devicePixelRatio || 1),
      baseWidth: renderedPage.width,
      baseHeight: renderedPage.height,
      basePdfScale: renderedPage.baseScale ?? DEFAULT_PDF_BASE_SCALE,
      maxCanvasDim: adaptiveProfile.roiMaxDim,
      marginRatio: adaptiveProfile.isMobileProfile ? 0.28 : 0.55,
      minZoomTrigger: adaptiveProfile.isMobileProfile ? 1.04 : 1.12,
    });

    if (!plan) {
      if (hdTilesRef.current.length > 0) updateHdTiles([]);
      return;
    }

    const visLeft = Math.max(0, -pan.x / zoom);
    const visTop = Math.max(0, -pan.y / zoom);
    const visRight = Math.min(renderedPage.width, (viewportSize.width - pan.x) / zoom);
    const visBottom = Math.min(renderedPage.height, (viewportSize.height - pan.y) / zoom);

    const activeTiles = hdTileStyleKeyRef.current === desiredStyleKey ? hdTilesRef.current : [];
    const cachedCover = findCoveringHdTileInCache(
      activeTiles,
      currentPageIndex,
      visLeft,
      visTop,
      visRight,
      visBottom,
      plan.targetPdfScale
    );
    if (cachedCover) {
      if (activeTiles[activeTiles.length - 1] !== cachedCover) {
        updateHdTiles((prev) => mergeHdTileCache(prev, cachedCover, 6));
      }
      return;
    }

    const abortCtrl = new AbortController();
    const timer = setTimeout(() => {
      renderPdfRegionRoi(doc, currentPageIndex, plan, abortCtrl.signal, {
        darkTheme: cadDarkMode,
        lineWeight: cadLineWeight,
        hiddenLayerIndices,
      })
        .then((tile) => {
          if (!abortCtrl.signal.aborted && tile) {
            setHdTileStyleKey(desiredStyleKey);
            updateHdTiles((prev) =>
              mergeHdTileCache(hdTileStyleKeyRef.current === desiredStyleKey ? prev : [], tile, 6)
            );
          }
        })
        .catch(() => {});
    }, isPanningGesture ? 75 : 45);

    return () => {
      clearTimeout(timer);
      abortCtrl.abort();
    };
  }, [
    doc,
    renderedPage,
    currentPageIndex,
    isWebGLCadActive,
    viewportSize.width,
    viewportSize.height,
    pan.x,
    pan.y,
    zoom,
    isGesturingFast,
    isPanningGesture,
    cadDarkMode,
    cadLineWeight,
    hiddenLayerKey,
    hiddenLayerIndices,
    shxRevision,
    adaptiveProfile.isMobileProfile,
    adaptiveProfile.maxWebGlDpr,
    adaptiveProfile.roiMaxDim,
    updateHdTiles,
  ]);

  const targetVisiblePdfScale = useMemo(() => {
    if (!renderedPage) return undefined;
    const roiDprCap = adaptiveProfile.isMobileProfile ? 2.5 : adaptiveProfile.maxWebGlDpr;
    const dpr = Math.min(
      roiDprCap,
      typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1
    );
    return (renderedPage.baseScale ?? DEFAULT_PDF_BASE_SCALE) * zoom * dpr;
  }, [renderedPage, zoom, adaptiveProfile.isMobileProfile, adaptiveProfile.maxWebGlDpr]);

  const visibleHdTiles = useMemo(() => {
    if (isWebGLCadActive && doc?.sourceType === 'DWG') return [];
    if (!renderedPage || hdTiles.length === 0) return [];
    const visLeft = Math.max(0, -pan.x / zoom);
    const visTop = Math.max(0, -pan.y / zoom);
    const visRight = Math.min(renderedPage.width, (viewportSize.width - pan.x) / zoom);
    const visBottom = Math.min(renderedPage.height, (viewportSize.height - pan.y) / zoom);
    return pickVisibleHdTiles(
      hdTiles,
      currentPageIndex,
      visLeft,
      visTop,
      visRight,
      visBottom,
      targetVisiblePdfScale
    );
  }, [
    isWebGLCadActive,
    doc?.sourceType,
    hdTiles,
    renderedPage,
    currentPageIndex,
    pan.x,
    pan.y,
    zoom,
    viewportSize.width,
    viewportSize.height,
    targetVisiblePdfScale,
  ]);

  const primaryHdTile = visibleHdTiles[visibleHdTiles.length - 1] ?? null;

  // Observe viewport size
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setViewportSize({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
        });
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const computeFitMetrics = useCallback(() => {
    if (!renderedPage || !viewportRef.current) return null;
    return computeFitMetricsForPage({
      viewportWidth: viewportRef.current.clientWidth,
      viewportHeight: viewportRef.current.clientHeight,
      pageWidth: renderedPage.width,
      pageHeight: renderedPage.height,
      focusBounds: renderedPage.cadFocusBounds,
    });
  }, [renderedPage]);

  const fitFocusDrawing = useCallback(() => {
    const metrics = computeFitMetrics();
    if (!metrics || !renderedPage) return;
    const { vw, vh, fullFit, focusFit, fb } = metrics;
    setFullFitScale(fullFit);
    setFocusFitScale(focusFit);
    if (fb) {
      const centerX = (fb.x + fb.w * 0.5) * renderedPage.width;
      const centerY = (fb.y + fb.h * 0.5) * renderedPage.height;
      const nextPanX = vw / 2 - centerX * focusFit;
      const nextPanY = vh / 2 - centerY * focusFit - (vw < 640 ? 6 : 12);
      setCadViewMode('FOCUS');
      setFitScale(focusFit);
      commitViewportTransform(focusFit, nextPanX, nextPanY, false);
    } else {
      const nextPanX = (vw - renderedPage.width * fullFit) / 2;
      const nextPanY = (vh - renderedPage.height * fullFit) / 2 - (vw < 640 ? 6 : 12);
      setCadViewMode('FULL');
      setFitScale(fullFit);
      commitViewportTransform(fullFit, nextPanX, nextPanY, false);
    }
  }, [computeFitMetrics, renderedPage, commitViewportTransform]);

  const fitFullView = useCallback(() => {
    const metrics = computeFitMetrics();
    if (!metrics || !renderedPage) return;
    const { vw, vh, fullFit, focusFit } = metrics;
    const nextPanX = (vw - renderedPage.width * fullFit) / 2;
    const nextPanY = (vh - renderedPage.height * fullFit) / 2 - (vw < 640 ? 6 : 12);
    setFullFitScale(fullFit);
    setFocusFitScale(focusFit);
    setCadViewMode('FULL');
    setFitScale(fullFit);
    commitViewportTransform(fullFit, nextPanX, nextPanY, false);
  }, [computeFitMetrics, renderedPage, commitViewportTransform]);

  const fitView = useCallback(() => {
    if (renderedPage?.cadFocusBounds && cadViewMode === 'FOCUS') {
      fitFocusDrawing();
    } else {
      fitFullView();
    }
  }, [renderedPage, cadViewMode, fitFocusDrawing, fitFullView]);

  useEffect(() => {
    if (!renderedPage) return;
    if (renderedPage.cadFocusBounds) {
      fitFocusDrawing();
    } else {
      fitFullView();
    }
  }, [renderedPage, fitFocusDrawing, fitFullView]);

  const zoomBy = useCallback(
    (factor: number) => {
      if (!viewportRef.current) return;
      const cx = viewportRef.current.clientWidth / 2;
      const cy = viewportRef.current.clientHeight / 2;
      const next = computeZoomAroundViewportPoint({
        currentTransform: liveTransformRef.current,
        anchorX: cx,
        anchorY: cy,
        factor,
        minZoom: minZoomScale,
        maxZoom: maxZoomScale,
      });
      commitViewportTransform(next.zoom, next.panX, next.panY, false);
    },
    [minZoomScale, maxZoomScale, commitViewportTransform]
  );

  const setZoomPreset = useCallback(
    (fitMultiplier: number) => {
      if (!viewportRef.current) return;
      const cx = viewportRef.current.clientWidth / 2;
      const cy = viewportRef.current.clientHeight / 2;
      const cur = liveTransformRef.current;
      const nextZoom = Math.max(minZoomScale, Math.min(maxZoomScale, fitScale * fitMultiplier));
      const ratio = nextZoom / Math.max(1e-6, cur.zoom);
      commitViewportTransform(
        nextZoom,
        cx - (cx - cur.panX) * ratio,
        cy - (cy - cur.panY) * ratio,
        false
      );
    },
    [fitScale, minZoomScale, maxZoomScale, commitViewportTransform]
  );

  const handlePanToNormalized = useCallback(
    (nx: number, ny: number) => {
      if (!renderedPage || !viewportRef.current) return;
      const vw = viewportRef.current.clientWidth;
      const vh = viewportRef.current.clientHeight;
      const curZoom = liveTransformRef.current.zoom;
      commitViewportTransform(
        curZoom,
        vw / 2 - nx * renderedPage.width * curZoom,
        vh / 2 - ny * renderedPage.height * curZoom,
        false
      );
    },
    [renderedPage, commitViewportTransform]
  );

  const minZoomRef = useRef(minZoomScale);
  minZoomRef.current = minZoomScale;
  const maxZoomRef = useRef(maxZoomScale);
  maxZoomRef.current = maxZoomScale;

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      lastWheelOrPinchAtRef.current = performance.now();
      onWheelGestureRef.current?.();
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const cur = liveTransformRef.current;
      const factor = Math.max(0.75, Math.min(1.35, Math.exp(-e.deltaY * 0.0018)));
      const next = computeZoomAroundViewportPoint({
        currentTransform: cur,
        anchorX: cx,
        anchorY: cy,
        factor,
        minZoom: minZoomRef.current,
        maxZoom: maxZoomRef.current,
      });

      isGesturingFastRef.current = true;
      setIsGesturingFast(true);
      if (wheelIdleTimerRef.current !== null) {
        clearTimeout(wheelIdleTimerRef.current);
      }
      wheelIdleTimerRef.current = setTimeout(() => {
        wheelIdleTimerRef.current = null;
        isGesturingFastRef.current = false;
        setIsGesturingFast(false);
        lastWheelOrPinchAtRef.current = performance.now();
        const settled = liveTransformRef.current;
        commitViewportTransform(settled.zoom, settled.panX, settled.panY, false);
      }, 140);

      commitViewportTransform(next.zoom, next.panX, next.panY, true);
    };
    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onNativeWheel);
    };
  }, [commitViewportTransform]);

  const clientToNorm = useCallback(
    (clientX: number, clientY: number): NormalizedPoint | null => {
      if (!viewportRef.current || !renderedPage) return null;
      const rect = viewportRef.current.getBoundingClientRect();
      return clientPointToNorm(
        clientX,
        clientY,
        rect,
        liveTransformRef.current,
        renderedPage.width,
        renderedPage.height
      );
    },
    [renderedPage]
  );

  const getFastRecognitionPool = useCallback(
    (seedNorm: NormalizedPoint): PdfVectorSegment[] => {
      if (!renderedPage) return [];
      if (renderedPage.vectorSegments.length > 0) {
        return renderedPage.vectorSegments;
      }
      if (activeDwgScene?.gpuLineCoords && activeDwgScene.gpuLineVertexCount >= 2) {
        const cellX = Math.round(seedNorm.x * 24);
        const cellY = Math.round(seedNorm.y * 24);
        const cached = fastPoolCacheRef.current;
        if (
          cached &&
          cached.gpuLineCoords === activeDwgScene.gpuLineCoords &&
          cached.gpuLineVertexCount === activeDwgScene.gpuLineVertexCount &&
          cached.hiddenLayerIndices === hiddenLayerIndices &&
          cached.cellX === cellX &&
          cached.cellY === cellY
        ) {
          return cached.pool;
        }
        const pool = collectTraceSegments({
          hiddenLayerIndices,
          gpuLineCoords: activeDwgScene.gpuLineCoords,
          gpuLineLayers: activeDwgScene.gpuLineLayers,
          gpuLineVertexCount: activeDwgScene.gpuLineVertexCount,
          seedNorm,
          localRadiusNorm: 0.22,
          maxSegments: 5000,
        });
        fastPoolCacheRef.current = {
          gpuLineCoords: activeDwgScene.gpuLineCoords,
          gpuLineVertexCount: activeDwgScene.gpuLineVertexCount,
          hiddenLayerIndices,
          cellX,
          cellY,
          pool,
        };
        return pool;
      }
      return [];
    },
    [renderedPage, activeDwgScene, hiddenLayerIndices]
  );

  const zoomPercent = Math.round((zoom / Math.max(0.01, fitScale)) * 100);

  return {
    doc,
    renderedPage,
    isLoadingDoc,
    docLoadProgress,
    cadIndexProgress,
    docError,
    effectivePageCount,
    pageTitles,
    pageCacheRef,
    baseCanvasRef,
    webglCanvasRef,
    cadTextCanvasRef,
    layerSpotlightCanvasRef,
    interactiveOverlayCanvasRef,
    interactiveOverlayDrawFnRef,
    webglCtrlRef,
    isWebGLCadActive,
    hdTileWrapperRefs,
    hdTiles,
    visibleHdTiles,
    primaryHdTile,
    dwgLayouts,
    activeDwgScene,
    dwgLayers,
    hiddenLayerIndices,
    setHiddenLayerIndices,
    isolatedLayerIndex,
    isolatedSystem,
    isLayerPickerActive,
    setIsLayerPickerActive,
    pickedLayerIndex,
    setPickedLayerIndex,
    hoveredLayerIndex,
    setHoveredLayerIndex,
    visibleLayersCount,
    shapeCountByLayer,
    getLayerLabel,
    activeSpotlightLayerIndex,
    handleToggleLayerVisibility,
    handleIsolateLayer,
    handleShowAllLayers,
    handleIsolateSystem,
    handleClearSystemIsolation,
    handleHideAllLayers,
    cadHydrationRev,
    shxRevision,
    diffInputRef,
    diffRevisionDoc,
    setDiffRevisionDoc,
    diffViewMode,
    setDiffViewMode,
    diffAlignMode,
    setDiffAlignMode,
    isDiffLoading,
    setIsDiffLoading,
    diffResult,
    viewportRef,
    baseTransformRef,
    stageTransformRef,
    viewportSize,
    zoom,
    fitScale,
    fullFitScale,
    focusFitScale,
    cadViewMode,
    pan,
    focusBounds,
    minZoomScale,
    maxZoomScale,
    liveTransformRef,
    rafTransformRef,
    wheelIdleTimerRef,
    wasPinchingRef,
    lastWheelOrPinchAtRef,
    isGesturingFast,
    setIsGesturingFast,
    isGesturingFastRef,
    adaptiveProfile,
    adaptiveProfileRef,
    fitFocusDrawing,
    fitFullView,
    fitView,
    zoomBy,
    setZoomPreset,
    handlePanToNormalized,
    commitViewportTransform,
    clientToNorm,
    getFastRecognitionPool,
    zoomPercent,
  };
}
