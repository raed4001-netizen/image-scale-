import type {
  CadGpuBlockInstances,
  CadLayerInfo,
  NormalizedPoint,
  SnapResult,
} from '../types/scalemeter';
import { transformCadHexForTheme } from './webglCadRenderer';

export type AndroidCadDeviceTier =
  | 'ANDROID_LOW_RAM'
  | 'ANDROID_MID'
  | 'ANDROID_HIGH'
  | 'DESKTOP';

export interface AndroidCadCapabilities {
  viewportWidth: number;
  viewportHeight?: number;
  devicePixelRatio?: number;
  deviceMemoryGb?: number;
  hardwareConcurrency?: number;
  isCoarsePointer?: boolean;
  maxTouchPoints?: number;
  userAgent?: string;
}

export interface AndroidDwgExecutionPlan {
  tier: AndroidCadDeviceTier;
  isMobileProfile: boolean;
  maxPrimitives: number;
  maxBlockPrimitives: number;
  maxSnapSegments: number;
  maxCurvePrimitives: number;
  maxShapes: number;
  maxScanSegments: number;
  maxIntersections: number;
  maxIntersectionCells: number;
  spatialGridSize: number;
  hydrateDelayMs: number;
  sceneCacheSaveDelayMs: number;
  maxSceneCacheVerts: number;
  skipBaseCanvasRasterWhenWebGlLikely: boolean;
  lightweightThumbnailMaxSegments: number;
  pageCacheSize: number;
  baseMaxDim: number;
  roiMaxDim: number;
  maxWebGlDpr: number;
  minLineWidthBoost: number;
  eagerWasmPrewarm: boolean;
}

export interface AndroidTouchMetrics {
  tier: AndroidCadDeviceTier;
  pendingScaleTolPx: number;
  calibrationHitTolPx: number;
  vertexHitTolPx: number;
  midpointHitTolPx: number;
  measureSnapTolerancePx: number;
  ductTerminalTolerancePx: number;
  touchHoldAimDelayMs: number;
  touchPanThresholdPx: number;
  postPinchTapLockoutMs: number;
  maxTapCommitDurationMs: number;
  fingerLiftStabilizeWindowMs: number;
  fingerLiftMaxDriftPx: number;
}

export interface TouchReleaseSample {
  clientX: number;
  clientY: number;
  rawNorm: NormalizedPoint;
  point: NormalizedPoint;
  snap: SnapResult | null;
  timestampMs: number;
}

export interface StabilizedTouchReleaseResult {
  point: NormalizedPoint;
  rawNorm: NormalizedPoint;
  snap: SnapResult | null;
  stabilized: boolean;
  driftPx: number;
}

export interface AndroidViewportRenderBudget {
  effectiveDpr: number;
  maxTextLabels: number;
  minTextFontPx: number;
  useFastOverviewLines: boolean;
}

/**
 * Reads runtime Android/mobile hardware signals safely in any environment (browser, worker, SSR, Node tests).
 */
export function detectBrowserAndroidCadCapabilities(): AndroidCadCapabilities {
  if (typeof window === 'undefined' && typeof navigator === 'undefined') {
    return {
      viewportWidth: 1280,
      viewportHeight: 800,
      devicePixelRatio: 1,
      isCoarsePointer: false,
      maxTouchPoints: 0,
      userAgent: '',
    };
  }

  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number })
      : undefined;
  const win = typeof window !== 'undefined' ? window : undefined;

  return {
    viewportWidth: win ? win.innerWidth : 390,
    viewportHeight: win ? win.innerHeight : 844,
    devicePixelRatio: win ? win.devicePixelRatio || 1 : 2,
    deviceMemoryGb:
      typeof nav?.deviceMemory === 'number' && Number.isFinite(nav.deviceMemory)
        ? nav.deviceMemory
        : undefined,
    hardwareConcurrency:
      typeof nav?.hardwareConcurrency === 'number' && Number.isFinite(nav.hardwareConcurrency)
        ? nav.hardwareConcurrency
        : undefined,
    isCoarsePointer: Boolean(win?.matchMedia?.('(pointer: coarse)')?.matches),
    maxTouchPoints: typeof nav?.maxTouchPoints === 'number' ? nav.maxTouchPoints : 0,
    userAgent: typeof nav?.userAgent === 'string' ? nav.userAgent : '',
  };
}

/**
 * Classifies the active device into a deterministic hardware capability tier for DWG & touch CAD tuning.
 */
export function classifyAndroidCadTier(
  caps: AndroidCadCapabilities
): AndroidCadDeviceTier {
  const ua = caps.userAgent ?? '';
  const isAndroidUa = /android/i.test(ua);
  const isTouchDevice =
    Boolean(caps.isCoarsePointer) || (caps.maxTouchPoints ?? 0) > 0 || isAndroidUa;
  const minDim = Math.min(
    caps.viewportWidth > 0 ? caps.viewportWidth : 1280,
    caps.viewportHeight && caps.viewportHeight > 0 ? caps.viewportHeight : caps.viewportWidth || 800
  );
  const compactPhoneOrTablet =
    caps.viewportWidth > 0 && (caps.viewportWidth < 768 || (isTouchDevice && minDim < 900));

  const lowMem =
    typeof caps.deviceMemoryGb === 'number' &&
    caps.deviceMemoryGb > 0 &&
    caps.deviceMemoryGb <= 4;
  const veryLowCores =
    typeof caps.hardwareConcurrency === 'number' &&
    caps.hardwareConcurrency > 0 &&
    caps.hardwareConcurrency <= 4;

  const isMobile = isAndroidUa || lowMem || compactPhoneOrTablet;
  if (!isMobile) {
    return 'DESKTOP';
  }

  if (
    (typeof caps.deviceMemoryGb === 'number' && caps.deviceMemoryGb > 0 && caps.deviceMemoryGb <= 3) ||
    (lowMem && veryLowCores)
  ) {
    return 'ANDROID_LOW_RAM';
  }

  if (
    (typeof caps.deviceMemoryGb === 'number' && caps.deviceMemoryGb >= 8) ||
    ((caps.devicePixelRatio ?? 1) >= 2.75 &&
      (caps.hardwareConcurrency ?? 4) >= 8 &&
      !lowMem)
  ) {
    return 'ANDROID_HIGH';
  }

  return 'ANDROID_MID';
}

/**
 * Produces end-to-end parsing, GPU packing, spatial indexing, caching, and WebGL budgets
 * tuned specifically for Android phones vs Desktop workstations.
 */
export function computeAndroidDwgExecutionPlan(
  capsOrTier: AndroidCadCapabilities | AndroidCadDeviceTier | boolean
): AndroidDwgExecutionPlan {
  let tier: AndroidCadDeviceTier;
  let dpr = 1;
  if (typeof capsOrTier === 'boolean') {
    tier = capsOrTier ? 'ANDROID_MID' : 'DESKTOP';
    dpr = capsOrTier ? 2.5 : 1;
  } else if (typeof capsOrTier === 'string') {
    tier = capsOrTier;
    dpr = tier === 'DESKTOP' ? 1 : tier === 'ANDROID_HIGH' ? 3 : 2.5;
  } else {
    tier = classifyAndroidCadTier(capsOrTier);
    dpr = capsOrTier.devicePixelRatio ?? 1;
  }

  switch (tier) {
    case 'ANDROID_LOW_RAM':
      return {
        tier,
        isMobileProfile: true,
        maxPrimitives: 650_000,
        maxBlockPrimitives: 520_000,
        maxSnapSegments: 32_000,
        maxCurvePrimitives: 8_000,
        maxShapes: 4_800,
        maxScanSegments: 48_000,
        maxIntersections: 2_200,
        maxIntersectionCells: 1_400,
        spatialGridSize: 64,
        hydrateDelayMs: 150,
        sceneCacheSaveDelayMs: 2_600,
        maxSceneCacheVerts: 900_000,
        skipBaseCanvasRasterWhenWebGlLikely: true,
        lightweightThumbnailMaxSegments: 8_500,
        pageCacheSize: 2,
        baseMaxDim: 1280,
        roiMaxDim: 1920,
        maxWebGlDpr: Math.max(1, Math.min(1.75, dpr || 1.75)),
        minLineWidthBoost: dpr >= 2 ? 1.2 : 1.1,
        eagerWasmPrewarm: true,
      };
    case 'ANDROID_MID':
      return {
        tier,
        isMobileProfile: true,
        maxPrimitives: 920_000,
        maxBlockPrimitives: 760_000,
        maxSnapSegments: 46_000,
        maxCurvePrimitives: 11_000,
        maxShapes: 7_000,
        maxScanSegments: 70_000,
        maxIntersections: 3_200,
        maxIntersectionCells: 1_900,
        spatialGridSize: 64,
        hydrateDelayMs: 110,
        sceneCacheSaveDelayMs: 2_200,
        maxSceneCacheVerts: 1_450_000,
        skipBaseCanvasRasterWhenWebGlLikely: true,
        lightweightThumbnailMaxSegments: 13_000,
        pageCacheSize: 3,
        baseMaxDim: 1600,
        roiMaxDim: 2400,
        maxWebGlDpr: dpr >= 2.5 ? 2.0 : Math.max(1, Math.min(2.0, dpr || 2.0)),
        minLineWidthBoost: dpr >= 2 ? 1.18 : 1.08,
        eagerWasmPrewarm: true,
      };
    case 'ANDROID_HIGH':
      return {
        tier,
        isMobileProfile: true,
        maxPrimitives: 1_120_000,
        maxBlockPrimitives: 920_000,
        maxSnapSegments: 64_000,
        maxCurvePrimitives: 16_000,
        maxShapes: 10_000,
        maxScanSegments: 105_000,
        maxIntersections: 4_800,
        maxIntersectionCells: 2_600,
        spatialGridSize: 80,
        hydrateDelayMs: 85,
        sceneCacheSaveDelayMs: 1_800,
        maxSceneCacheVerts: 2_200_000,
        skipBaseCanvasRasterWhenWebGlLikely: true,
        lightweightThumbnailMaxSegments: 18_000,
        pageCacheSize: 4,
        baseMaxDim: 1850,
        roiMaxDim: 2720,
        maxWebGlDpr: Math.max(1, Math.min(2.35, dpr || 2.25)),
        minLineWidthBoost: dpr >= 2 ? 1.16 : 1.08,
        eagerWasmPrewarm: true,
      };
    case 'DESKTOP':
    default:
      return {
        tier: 'DESKTOP',
        isMobileProfile: false,
        maxPrimitives: 1_200_000,
        maxBlockPrimitives: 1_020_000,
        maxSnapSegments: 100_000,
        maxCurvePrimitives: 24_000,
        maxShapes: 16_000,
        maxScanSegments: 160_000,
        maxIntersections: 8_000,
        maxIntersectionCells: 4_000,
        spatialGridSize: 96,
        hydrateDelayMs: 16,
        sceneCacheSaveDelayMs: 1_600,
        maxSceneCacheVerts: 4_000_000,
        skipBaseCanvasRasterWhenWebGlLikely: true,
        lightweightThumbnailMaxSegments: 26_000,
        pageCacheSize: 8,
        baseMaxDim: 2400,
        roiMaxDim: 3072,
        maxWebGlDpr: Math.max(1, Math.min(2.5, dpr || 1)),
        minLineWidthBoost: 1.0,
        eagerWasmPrewarm: false,
      };
  }
}

/**
 * Computes Android-tuned touch hit tolerances, press-hold loupe latency, and snap magnetism radii.
 */
export function computeAndroidTouchMetrics(params: {
  tier: AndroidCadDeviceTier;
  isTouchOrPen: boolean;
  zoom: number;
  pointerType?: 'mouse' | 'touch' | 'pen';
}): AndroidTouchMetrics {
  const { tier, isTouchOrPen, zoom, pointerType = isTouchOrPen ? 'touch' : 'mouse' } = params;

  if (!isTouchOrPen && tier === 'DESKTOP') {
    return {
      tier,
      pendingScaleTolPx: 24,
      calibrationHitTolPx: 22,
      vertexHitTolPx: 15,
      midpointHitTolPx: 11,
      measureSnapTolerancePx: 13,
      ductTerminalTolerancePx: 20,
      touchHoldAimDelayMs: 220,
      touchPanThresholdPx: 7,
      postPinchTapLockoutMs: 160,
      maxTapCommitDurationMs: 850,
      fingerLiftStabilizeWindowMs: 60,
      fingerLiftMaxDriftPx: 8,
    };
  }

  // Coarse finger touch benefits from generous hit targets without swallowing tight vertices at deep zoom.
  const isPureTouch = pointerType === 'touch';
  const zoomRelax = zoom < 0.85 ? 2 : zoom > 4.0 ? -1 : 0;
  const fingerBoost = isPureTouch ? 2 : 0;

  return {
    tier,
    pendingScaleTolPx: Math.max(28, 34 + fingerBoost),
    calibrationHitTolPx: Math.max(28, 32 + fingerBoost),
    vertexHitTolPx: Math.max(22, Math.min(32, 25 + fingerBoost + zoomRelax)),
    midpointHitTolPx: Math.max(17, Math.min(25, 19 + fingerBoost)),
    measureSnapTolerancePx: isPureTouch ? 20 : 17,
    ductTerminalTolerancePx: isPureTouch ? 28 : 24,
    touchHoldAimDelayMs: isPureTouch ? 185 : 210,
    touchPanThresholdPx: isPureTouch ? 10 : 8,
    postPinchTapLockoutMs: isPureTouch ? 190 : 160,
    maxTapCommitDurationMs: isPureTouch ? 920 : 850,
    fingerLiftStabilizeWindowMs: isPureTouch ? 95 : 65,
    fingerLiftMaxDriftPx: isPureTouch ? 15 : 9,
  };
}

/**
 * Appends a bounded ring sample during touch drag or press-and-hold loupe aiming.
 */
export function appendTouchReleaseSample(
  samples: TouchReleaseSample[],
  sample: TouchReleaseSample,
  maxSamples = 14
): void {
  samples.push(sample);
  if (samples.length > maxSamples) {
    samples.splice(0, samples.length - maxSamples);
  }
}

/**
 * Eliminates thumb-roll / finger-lift micro-jitter on Android glass screens:
 * if a touch point paused or locked a magnetic snap just prior to liftoff (`12..windowMs`),
 * and the final release event nudged only within `maxDriftPx`, restore the steady pre-lift aim.
 */
export function stabilizeTouchReleasePoint(params: {
  samples: readonly TouchReleaseSample[];
  releaseClientX: number;
  releaseClientY: number;
  releasePoint: NormalizedPoint;
  releaseRawNorm: NormalizedPoint;
  releaseSnap: SnapResult | null;
  nowMs: number;
  windowMs?: number;
  maxDriftPx?: number;
}): StabilizedTouchReleaseResult {
  const {
    samples,
    releaseClientX,
    releaseClientY,
    releasePoint,
    releaseRawNorm,
    releaseSnap,
    nowMs,
    windowMs = 95,
    maxDriftPx = 15,
  } = params;

  if (samples.length === 0) {
    return {
      point: releasePoint,
      rawNorm: releaseRawNorm,
      snap: releaseSnap,
      stabilized: false,
      driftPx: 0,
    };
  }

  const minTime = nowMs - Math.max(25, windowMs);
  const maxTime = nowMs - 10;

  let bestSnappedSample: TouchReleaseSample | null = null;
  let bestSnappedDist = Infinity;
  let steadyAnchorSample: TouchReleaseSample | null = null;

  for (let i = samples.length - 1; i >= 0; i--) {
    const s = samples[i];
    if (s.timestampMs < minTime) break;
    if (s.timestampMs > maxTime) continue;

    const dPx = Math.hypot(releaseClientX - s.clientX, releaseClientY - s.clientY);
    if (dPx > maxDriftPx) {
      // Deliberate fast swipe across >15px right before release — honor the latest finger position.
      return {
        point: releasePoint,
        rawNorm: releaseRawNorm,
        snap: releaseSnap,
        stabilized: false,
        driftPx: dPx,
      };
    }

    if (s.snap && dPx <= maxDriftPx && dPx < bestSnappedDist) {
      bestSnappedSample = s;
      bestSnappedDist = dPx;
    }

    if (!steadyAnchorSample && i > 0) {
      const prev = samples[i - 1];
      const stepPx = Math.hypot(s.clientX - prev.clientX, s.clientY - prev.clientY);
      if (stepPx <= 2.5 && dPx >= 1.5) {
        steadyAnchorSample = s;
      }
    }
  }

  // Case 1: Finger was locked on a crisp CAD snap right before lifting, then rolled off snap at liftoff
  if (bestSnappedSample && (!releaseSnap || bestSnappedDist >= 1.5)) {
    return {
      point: bestSnappedSample.point,
      rawNorm: bestSnappedSample.rawNorm,
      snap: bestSnappedSample.snap,
      stabilized: true,
      driftPx: bestSnappedDist,
    };
  }

  // Case 2: Finger held steady, then rolled 1.5..maxDriftPx during liftoff peel
  if (steadyAnchorSample) {
    const driftPx = Math.hypot(
      releaseClientX - steadyAnchorSample.clientX,
      releaseClientY - steadyAnchorSample.clientY
    );
    return {
      point: steadyAnchorSample.point,
      rawNorm: steadyAnchorSample.rawNorm,
      snap: releaseSnap ?? steadyAnchorSample.snap,
      stabilized: true,
      driftPx,
    };
  }

  return {
    point: releasePoint,
    rawNorm: releaseRawNorm,
    snap: releaseSnap,
    stabilized: false,
    driftPx: 0,
  };
}

/**
 * Computes WebGL & text-overlay density budgets per frame so Android GPUs stay at 60fps during pinch/pan.
 */
export function computeAndroidViewportRenderBudget(params: {
  tier: AndroidCadDeviceTier;
  deviceDpr: number;
  maxWebGlDpr: number;
  interacting: boolean;
  visibleSegCount: number;
  zoom: number;
  lineWidth: number;
  hasActiveDashes: boolean;
  isSoftwareRenderer: boolean;
}): AndroidViewportRenderBudget {
  const {
    tier,
    deviceDpr,
    maxWebGlDpr,
    interacting,
    visibleSegCount,
    zoom,
    lineWidth,
    hasActiveDashes,
    isSoftwareRenderer,
  } = params;

  const isMobile = tier !== 'DESKTOP';
  const clampedMaxDpr = Math.max(1, Math.min(maxWebGlDpr, deviceDpr || 1));

  let effectiveDpr = clampedMaxDpr;
  if (isMobile && interacting) {
    if (visibleSegCount >= 22_000 || tier === 'ANDROID_LOW_RAM') {
      effectiveDpr = Math.min(clampedMaxDpr, 1.0);
    } else if (visibleSegCount >= 6_000) {
      effectiveDpr = Math.min(clampedMaxDpr, 1.25);
    } else {
      effectiveDpr = Math.min(clampedMaxDpr, 1.5);
    }
  }

  const maxTextLabels = interacting
    ? tier === 'ANDROID_LOW_RAM'
      ? 650
      : isMobile
        ? 1000
        : 1400
    : tier === 'ANDROID_LOW_RAM'
      ? 1800
      : isMobile
        ? 2400
        : 3200;

  const minTextFontPx = interacting
    ? tier === 'ANDROID_LOW_RAM'
      ? 4.0
      : 3.2
    : 2.2;

  const useFastOverviewLines =
    (isMobile && interacting && visibleSegCount >= (tier === 'ANDROID_LOW_RAM' ? 12_000 : 18_000)) ||
    (isSoftwareRenderer && zoom < 1.35 && visibleSegCount >= 35_000) ||
    (!hasActiveDashes && lineWidth <= 1.6 && isMobile && zoom <= 1.25 && visibleSegCount >= 100_000);

  return {
    effectiveDpr,
    maxTextLabels,
    minTextFontPx,
    useFastOverviewLines,
  };
}

/**
 * Computes deterministic decimation stride for fast CPU-direct DWG thumbnails (avoiding a 2nd WebGL context on mobile import).
 */
export function computeDwgThumbnailSampleStride(
  totalDrawItems: number,
  maxDrawBudget: number
): number {
  if (totalDrawItems <= 0 || maxDrawBudget <= 0 || totalDrawItems <= maxDrawBudget) {
    return 1;
  }
  return Math.max(1, Math.ceil(totalDrawItems / maxDrawBudget));
}

export interface DwgThumbnailRenderSceneLike {
  gpuLineCoords: Float32Array;
  gpuLineColors: Uint8Array;
  gpuLineLayers?: Uint16Array;
  gpuLineVertexCount: number;
  gpuFillCoords: Float32Array;
  gpuFillColors: Uint8Array;
  gpuFillLayers?: Uint16Array;
  gpuFillVertexCount: number;
  layers?: CadLayerInfo[];
  blockInstances?: CadGpuBlockInstances;
}

/**
 * Renders a crisp lightweight DWG preview directly onto a 2D `<canvas>` using packed normalized GPU arrays
 * with adaptive decimation and zero WebGL context creation — eliminating the import-time GPU/RAM spike on Android.
 */
export function renderDwgThumbnailFast2D(
  scene: DwgThumbnailRenderSceneLike,
  canvasWidth: number,
  canvasHeight: number,
  options?: {
    darkTheme?: boolean;
    hiddenLayerIndices?: ReadonlySet<number>;
    maxDrawBudget?: number;
  }
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(canvasWidth));
  canvas.height = Math.max(1, Math.round(canvasHeight));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const darkTheme = Boolean(options?.darkTheme);
  ctx.fillStyle = darkTheme ? '#0E1520' : '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const hidden = options?.hiddenLayerIndices;
  const maxDrawBudget = Math.max(2000, options?.maxDrawBudget ?? 14_000);
  const w = canvas.width;
  const h = canvas.height;

  // 1. Sampled opaque/hatch fills first
  const fillTriCount = Math.floor(scene.gpuFillVertexCount / 3);
  if (fillTriCount > 0) {
    const fillBudget = Math.max(800, Math.floor(maxDrawBudget * 0.2));
    const fillStride = computeDwgThumbnailSampleStride(fillTriCount, fillBudget);
    const fc = scene.gpuFillCoords;
    const fcol = scene.gpuFillColors;
    const fl = scene.gpuFillLayers;
    let lastRgba = -1;
    for (let t = 0; t < fillTriCount; t += fillStride) {
      const v = t * 3;
      if (hidden && fl && fl.length > v && hidden.has(fl[v])) continue;
      const c = v * 4;
      const key = (fcol[c] << 24) | (fcol[c + 1] << 16) | (fcol[c + 2] << 8) | fcol[c + 3];
      if (key !== lastRgba) {
        lastRgba = key;
        const hex = `#${((1 << 24) | (fcol[c] << 16) | (fcol[c + 1] << 8) | fcol[c + 2]).toString(16).slice(1)}`;
        const resolved = darkTheme ? transformCadHexForTheme(hex, true) : hex;
        const alpha = Math.max(0.15, fcol[c + 3] / 255);
        ctx.fillStyle = resolved;
        ctx.globalAlpha = alpha;
      }
      const o = v * 2;
      ctx.beginPath();
      ctx.moveTo(fc[o] * w, fc[o + 1] * h);
      ctx.lineTo(fc[o + 2] * w, fc[o + 3] * h);
      ctx.lineTo(fc[o + 4] * w, fc[o + 5] * h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // 2. Sampled vector segments (grouped cleanly by color)
  const lineSegCount = scene.gpuLineVertexCount >> 1;
  const lineBudget = Math.max(2000, Math.floor(maxDrawBudget * 0.65));
  const lineStride = computeDwgThumbnailSampleStride(lineSegCount, lineBudget);

  ctx.lineWidth = Math.max(0.85, Math.min(1.5, w / 360));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const lc = scene.gpuLineCoords;
  const lcol = scene.gpuLineColors;
  const ll = scene.gpuLineLayers;
  let lastColorKey = -1;
  let pathOpen = false;
  let batchOps = 0;

  for (let s = 0; s < lineSegCount; s += lineStride) {
    const v = s * 2;
    if (hidden && ll && ll.length > v && hidden.has(ll[v])) continue;
    const c = v * 4;
    const key = (lcol[c] << 16) | (lcol[c + 1] << 8) | lcol[c + 2];
    if (key !== lastColorKey || batchOps >= 256) {
      if (pathOpen) {
        ctx.stroke();
        pathOpen = false;
      }
      batchOps = 0;
      if (key !== lastColorKey) {
        lastColorKey = key;
        const hex = `#${((1 << 24) | key).toString(16).slice(1)}`;
        ctx.strokeStyle = darkTheme ? transformCadHexForTheme(hex, true) : hex;
      }
      ctx.beginPath();
      pathOpen = true;
    }
    const o = v * 2;
    ctx.moveTo(lc[o] * w, lc[o + 1] * h);
    ctx.lineTo(lc[o + 2] * w, lc[o + 3] * h);
    batchOps++;
  }
  if (pathOpen) {
    ctx.stroke();
  }

  // 3. Sampled instanced block segments
  const blk = scene.blockInstances;
  if (blk && blk.instanceCount > 0) {
    const blkBudget = Math.max(600, Math.floor(maxDrawBudget * 0.15));
    const instStride = computeDwgThumbnailSampleStride(blk.instanceCount, Math.max(120, Math.floor(blkBudget / 4)));
    let drawnBlkSegs = 0;
    let lastHex = '';
    let blkPathOpen = false;
    let blkBatchOps = 0;

    for (let i = 0; i < blk.instanceCount; i += instStride) {
      if (drawnBlkSegs >= blkBudget) break;
      const instLayer = blk.instanceLayerIdx[i];
      if (hidden && hidden.has(instLayer)) continue;
      const ti = blk.instanceTemplateIdx[i];
      const tmpl = blk.templates[ti];
      if (!tmpl || tmpl.lineSegCount <= 0) continue;

      const mOff = i * 6;
      const a = blk.instanceMatrices[mOff];
      const b = blk.instanceMatrices[mOff + 1];
      const c = blk.instanceMatrices[mOff + 2];
      const d = blk.instanceMatrices[mOff + 3];
      const tx = blk.instanceMatrices[mOff + 4];
      const ty = blk.instanceMatrices[mOff + 5];

      const icOff = i * 4;
      const hasOverride = blk.instanceColors[icOff + 3] > 0;
      const segStep = tmpl.lineSegCount > 16 ? Math.ceil(tmpl.lineSegCount / 16) : 1;

      for (let s = 0; s < tmpl.lineSegCount; s += segStep) {
        const srcSeg = tmpl.lineStartSeg + s;
        const pOff = srcSeg * 4;
        const lx0 = blk.templateLineCoords[pOff];
        const ly0 = blk.templateLineCoords[pOff + 1];
        const lx1 = blk.templateLineCoords[pOff + 2];
        const ly1 = blk.templateLineCoords[pOff + 3];

        const x1 = (a * lx0 + c * ly0 + tx) * w;
        const y1 = (b * lx0 + d * ly0 + ty) * h;
        const x2 = (a * lx1 + c * ly1 + tx) * w;
        const y2 = (b * lx1 + d * ly1 + ty) * h;

        const cOff = srcSeg * 8;
        const r = hasOverride ? blk.instanceColors[icOff] : blk.templateLineColors[cOff];
        const g = hasOverride ? blk.instanceColors[icOff + 1] : blk.templateLineColors[cOff + 1];
        const bl = hasOverride ? blk.instanceColors[icOff + 2] : blk.templateLineColors[cOff + 2];
        const hex = `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
        const finalHex = darkTheme ? transformCadHexForTheme(hex, true) : hex;
        if (finalHex !== lastHex || blkBatchOps >= 256) {
          if (blkPathOpen) {
            ctx.stroke();
            blkPathOpen = false;
          }
          blkBatchOps = 0;
          lastHex = finalHex;
          ctx.strokeStyle = finalHex;
          ctx.beginPath();
          blkPathOpen = true;
        }
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        blkBatchOps++;
        drawnBlkSegs++;
        if (drawnBlkSegs >= blkBudget) break;
      }
    }
    if (blkPathOpen) {
      ctx.stroke();
    }
  }

  return canvas;
}

/**
 * Checks quickly whether WebGL rendering is available in the current browser without retaining a context.
 */
export function isWebGLAvailableFast(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2') || c.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

/**
 * Yields back to the browser event loop / compositor frame on Android so cache restoration or UI transitions never freeze.
 */
export function yieldToMainFrame(): Promise<void> {
  if (typeof requestAnimationFrame === 'function') {
    return new Promise((resolve) => {
      requestAnimationFrame(() => resolve());
    });
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}
