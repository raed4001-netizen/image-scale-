import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppLanguage,
  CadCurvePrimitive,
  CadTextAnnotation,
  HdViewportTile,
  NormalizedPoint,
  PdfVectorSegment,
  SnapResult,
  SpatialIndexLike,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatVisualPolarAngleDeg } from '../utils/snapEngine';
import {
  LoadedDocument,
  RenderedLoupePatch,
  renderDocumentLoupePatch,
} from '../utils/pdfEngine';
import {
  DESKTOP_LOUPE_SIZE,
  LOUPE_CSS_DARK_FILTER,
  MOBILE_LOUPE_SIZE,
  assessLoupeRasterSharpness,
  computeClippedDrawImageRects,
  computeLoupePatchPlan,
  computeLoupeRenderMetrics,
  doesLoupePatchCover,
  renderCadVectorsToLoupeCtx,
} from '../utils/magnifierLoupeRenderer';

interface MagnifierLoupeProps {
  visible: boolean;
  sourceCanvas: HTMLCanvasElement | null;
  hdTile?: HdViewportTile | null;
  normPoint: NormalizedPoint | null;
  snapInfo: SnapResult | null;
  language: AppLanguage;
  accentColor: string;
  screenX: number;
  screenY: number;
  viewportWidth: number;
  docked?: boolean;
  interacting?: boolean;
  isMobileProfile?: boolean;
  zoom?: number;
  baseScale?: number;
  cadDarkMode?: boolean;
  cadLineWeight?: number;
  isWebGLCadActive?: boolean;
  doc?: LoadedDocument | null;
  pageIndex?: number;
  spatialIndex?: SpatialIndexLike;
  vectorSegments?: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  cadTextAnnotations?: CadTextAnnotation[];
  hiddenLayerIndices?: ReadonlySet<number>;
  shxRevision?: number;
}

const MagnifierLoupeComponent: React.FC<MagnifierLoupeProps> = ({
  visible,
  sourceCanvas,
  hdTile,
  normPoint,
  snapInfo,
  language,
  accentColor,
  screenX,
  screenY,
  viewportWidth,
  docked = false,
  interacting = false,
  isMobileProfile = false,
  zoom = 1,
  baseScale = 1.5,
  cadDarkMode = false,
  cadLineWeight = 1.0,
  isWebGLCadActive = false,
  doc = null,
  pageIndex = 0,
  spatialIndex,
  vectorSegments,
  curvePrimitives,
  cadTextAnnotations,
  hiddenLayerIndices,
  shxRevision = 0,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cachedPatchRef = useRef<(RenderedLoupePatch & { styleKey: string }) | null>(null);
  const inFlightPatchRef = useRef<{
    styleKey: string;
    pageIndex: number;
    normX: number;
    normY: number;
    normW: number;
    normH: number;
    abortCtrl: AbortController;
  } | null>(null);
  const [patchTick, setPatchTick] = useState(0);

  const t = TRANSLATIONS[language];
  const isMobile = viewportWidth < 640 || isMobileProfile;
  const loupeSize = isMobile ? MOBILE_LOUPE_SIZE : DESKTOP_LOUPE_SIZE;

  const hiddenLayerKey = useMemo(() => {
    if (!hiddenLayerIndices || hiddenLayerIndices.size === 0) return '';
    return Array.from(hiddenLayerIndices)
      .sort((a, b) => a - b)
      .join(',');
  }, [hiddenLayerIndices]);

  const styleKey = `${cadDarkMode}:${cadLineWeight}:${hiddenLayerKey}:${shxRevision}`;

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (inFlightPatchRef.current) {
        inFlightPatchRef.current.abortCtrl.abort();
        inFlightPatchRef.current = null;
      }
    };
  }, []);

  // On-demand overscanned Hi-DPI patch renderer for zoomed PDF / DWG blueprints
  useEffect(() => {
    if (
      !visible ||
      !sourceCanvas ||
      !normPoint ||
      !doc ||
      (doc.sourceType !== 'PDF' && doc.sourceType !== 'DWG')
    ) {
      if (inFlightPatchRef.current) {
        inFlightPatchRef.current.abortCtrl.abort();
        inFlightPatchRef.current = null;
      }
      return;
    }

    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const metrics = computeLoupeRenderMetrics({
      loupeSizeCss: loupeSize,
      rawDpr,
      zoom,
      sourceWidth: sourceCanvas.width,
      sourceHeight: sourceCanvas.height,
      normPoint,
    });

    const cached = cachedPatchRef.current;
    if (
      doesLoupePatchCover(cached, {
        pageIndex,
        sourceType: doc.sourceType,
        styleKey,
        normX: metrics.normX,
        normY: metrics.normY,
        normW: metrics.normW,
        normH: metrics.normH,
        loupeBackingSize: metrics.backingSizePx,
      })
    ) {
      return;
    }

    // Skip separate patch render if active viewport HD ROI tile already matches native loupe DPR
    const isWebGLDwg = doc.sourceType === 'DWG' && isWebGLCadActive;
    if (!isWebGLDwg) {
      const sharpness = assessLoupeRasterSharpness({
        sourceWidth: sourceCanvas.width,
        sourceHeight: sourceCanvas.height,
        hdTile,
        normX: metrics.normX,
        normY: metrics.normY,
        normW: metrics.normW,
        normH: metrics.normH,
        loupeBackingSize: metrics.backingSizePx,
      });
      if (sharpness.sourceKind === 'HD_TILE' && sharpness.isSharp) {
        return;
      }
    }

    // Keep an existing in-flight render if it already covers the requested window at matching style
    const inflight = inFlightPatchRef.current;
    if (
      inflight &&
      inflight.pageIndex === pageIndex &&
      inflight.styleKey === styleKey &&
      Math.max(0, metrics.normX) >= inflight.normX - 1e-5 &&
      Math.min(1, metrics.normX + metrics.normW) <= inflight.normX + inflight.normW + 1e-5 &&
      Math.max(0, metrics.normY) >= inflight.normY - 1e-5 &&
      Math.min(1, metrics.normY + metrics.normH) <= inflight.normY + inflight.normH + 1e-5
    ) {
      return;
    }

    if (inflight) {
      inflight.abortCtrl.abort();
      inFlightPatchRef.current = null;
    }

    const plan = computeLoupePatchPlan({
      normPoint,
      normRadX: metrics.normRadX,
      normRadY: metrics.normRadY,
      sourceWidth: sourceCanvas.width,
      sourceHeight: sourceCanvas.height,
      basePdfScale: baseScale,
      loupeBackingSize: metrics.backingSizePx,
      overscanFactor: 1.75,
      maxPatchDim: Math.min(840, Math.max(540, Math.round(metrics.backingSizePx * 1.9))),
    });
    if (!plan) return;

    const abortCtrl = new AbortController();
    inFlightPatchRef.current = {
      styleKey,
      pageIndex,
      normX: plan.normX,
      normY: plan.normY,
      normW: plan.normW,
      normH: plan.normH,
      abortCtrl,
    };

    const delayMs = interacting ? 28 : 0;
    const timer = window.setTimeout(() => {
      renderDocumentLoupePatch(doc, pageIndex, plan, abortCtrl.signal, {
        darkTheme: cadDarkMode,
        lineWeight: cadLineWeight,
        hiddenLayerIndices,
      })
        .then((renderedPatch) => {
          if (abortCtrl.signal.aborted || !renderedPatch) return;
          if (inFlightPatchRef.current?.abortCtrl === abortCtrl) {
            inFlightPatchRef.current = null;
          }
          cachedPatchRef.current = {
            ...renderedPatch,
            styleKey,
          };
          setPatchTick((prev) => (prev + 1) % 100000);
        })
        .catch(() => {
          if (inFlightPatchRef.current?.abortCtrl === abortCtrl) {
            inFlightPatchRef.current = null;
          }
        });
    }, delayMs);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    visible,
    sourceCanvas,
    normPoint,
    doc,
    pageIndex,
    styleKey,
    loupeSize,
    zoom,
    baseScale,
    hdTile,
    isWebGLCadActive,
    interacting,
    cadDarkMode,
    cadLineWeight,
    hiddenLayerIndices,
  ]);

  // Synchronous crisp Canvas2D draw on every pointer move, zoom, snap, or patch completion
  useEffect(() => {
    if (!visible || !sourceCanvas || !normPoint || !canvasRef.current) {
      return;
    }
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;

    const rawDpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const metrics = computeLoupeRenderMetrics({
      loupeSizeCss: loupeSize,
      rawDpr,
      zoom,
      sourceWidth: sourceCanvas.width,
      sourceHeight: sourceCanvas.height,
      normPoint,
    });
    const { dpr, backingSizePx: size, normX, normY, normW, normH } = metrics;

    if (canvasRef.current.width !== size || canvasRef.current.height !== size) {
      canvasRef.current.width = size;
      canvasRef.current.height = size;
    }

    ctx.save();
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0B0F14';
    ctx.fillRect(0, 0, size, size);

    // Fill crisp blueprint paper inside normalized [0..1] page bounds
    const pageRect = computeClippedDrawImageRects({
      sourceWidth: 1,
      sourceHeight: 1,
      srcNormX: 0,
      srcNormY: 0,
      srcNormW: 1,
      srcNormH: 1,
      reqNormX: normX,
      reqNormY: normY,
      reqNormW: normW,
      reqNormH: normH,
      dstSizePx: size,
    });
    if (pageRect) {
      ctx.fillStyle = cadDarkMode ? '#0E1520' : '#FFFFFF';
      ctx.fillRect(pageRect.dx, pageRect.dy, pageRect.dw, pageRect.dh);
    }

    const cached = cachedPatchRef.current;
    const usingSharpPatch =
      doc !== null &&
      (doc.sourceType === 'PDF' || doc.sourceType === 'DWG') &&
      doesLoupePatchCover(cached, {
        pageIndex,
        sourceType: doc.sourceType,
        styleKey,
        normX,
        normY,
        normW,
        normH,
        loupeBackingSize: size,
      });

    let loupeSourceTag: 'PATCH' | 'HD_TILE' | 'VECTOR' | 'BASE_CANVAS' = 'BASE_CANVAS';

    if (usingSharpPatch && cached) {
      const drawRect = computeClippedDrawImageRects({
        sourceWidth: cached.canvas.width,
        sourceHeight: cached.canvas.height,
        srcNormX: cached.normX,
        srcNormY: cached.normY,
        srcNormW: cached.normW,
        srcNormH: cached.normH,
        reqNormX: normX,
        reqNormY: normY,
        reqNormW: normW,
        reqNormH: normH,
        dstSizePx: size,
      });
      if (drawRect) {
        const applyCssInvert = cached.sourceType !== 'DWG' && cadDarkMode;
        ctx.save();
        if (applyCssInvert && 'filter' in ctx) {
          ctx.filter = LOUPE_CSS_DARK_FILTER;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          cached.canvas,
          drawRect.sx,
          drawRect.sy,
          drawRect.sw,
          drawRect.sh,
          drawRect.dx,
          drawRect.dy,
          drawRect.dw,
          drawRect.dh
        );
        ctx.restore();
      }
      loupeSourceTag = 'PATCH';
    } else {
      const isWebGLDwg = doc?.sourceType === 'DWG' && isWebGLCadActive;
      const sharpness = assessLoupeRasterSharpness({
        sourceWidth: sourceCanvas.width,
        sourceHeight: sourceCanvas.height,
        hdTile: isWebGLDwg ? null : hdTile,
        normX,
        normY,
        normW,
        normH,
        loupeBackingSize: size,
      });

      const useHd = sharpness.sourceKind === 'HD_TILE' && Boolean(hdTile);
      const drawSource = useHd && hdTile ? hdTile.canvas : sourceCanvas;
      const drawRect = computeClippedDrawImageRects({
        sourceWidth: drawSource.width,
        sourceHeight: drawSource.height,
        srcNormX: useHd && hdTile ? hdTile.normX : 0,
        srcNormY: useHd && hdTile ? hdTile.normY : 0,
        srcNormW: useHd && hdTile ? hdTile.normW : 1,
        srcNormH: useHd && hdTile ? hdTile.normH : 1,
        reqNormX: normX,
        reqNormY: normY,
        reqNormW: normW,
        reqNormH: normH,
        dstSizePx: size,
      });

      const hasVectorGeometry = Boolean(
        spatialIndex ||
          (vectorSegments && vectorSegments.length > 0) ||
          (curvePrimitives && curvePrimitives.length > 0)
      );
      const willRenderVectors =
        hasVectorGeometry && (!sharpness.isSharp || isWebGLDwg);

      if (drawRect) {
        const applyCssInvert =
          cadDarkMode && (!useHd || doc?.sourceType !== 'DWG');
        ctx.save();
        if (willRenderVectors && !sharpness.isSharp) {
          // Softly dim upscaled backdrop when crisp CAD vectors render directly on top
          ctx.globalAlpha = sharpness.rasterDensityRatio < 0.3 ? 0.25 : 0.45;
        }
        if (applyCssInvert && 'filter' in ctx) {
          ctx.filter = LOUPE_CSS_DARK_FILTER;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          drawSource,
          drawRect.sx,
          drawRect.sy,
          drawRect.sw,
          drawRect.sh,
          drawRect.dx,
          drawRect.dy,
          drawRect.dw,
          drawRect.dh
        );
        ctx.restore();
      }
      loupeSourceTag = useHd ? 'HD_TILE' : 'BASE_CANVAS';

      if (willRenderVectors) {
        const drawnVectors = renderCadVectorsToLoupeCtx({
          ctx,
          sizePx: size,
          normX,
          normY,
          normW,
          normH,
          dpr,
          cadDarkMode,
          cadLineWeight,
          alpha: 0.94,
          spatialIndex,
          vectorSegments,
          curvePrimitives,
          cadTextAnnotations,
          hiddenLayerIndices,
        });
        if (drawnVectors > 0) {
          loupeSourceTag = 'VECTOR';
        }
      }
    }

    if (wrapperRef.current) {
      wrapperRef.current.setAttribute('data-loupe-source', loupeSourceTag);
      wrapperRef.current.setAttribute('data-loupe-dpr', dpr.toFixed(2));
    }

    const mapToLoupe = (p: NormalizedPoint): [number, number] => [
      ((p.x - normX) / Math.max(1e-8, normW)) * size,
      ((p.y - normY) / Math.max(1e-8, normH)) * size,
    ];

    // Highlight snapped CAD vector line directly inside the loupe
    if (snapInfo?.snappedSegment) {
      const seg = snapInfo.snappedSegment;
      const [lx1, ly1] = mapToLoupe(seg.p1);
      const [lx2, ly2] = mapToLoupe(seg.p2);
      ctx.save();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.88)';
      ctx.lineWidth = 2.4 * dpr;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(lx1, ly1);
      ctx.lineTo(lx2, ly2);
      ctx.stroke();
      ctx.restore();
    }

    // Highlight detected HVAC duct centerline inside the loupe
    if (snapInfo?.centerlineResult) {
      const cl = snapInfo.centerlineResult;
      const [cx1, cy1] = mapToLoupe(cl.centerline[0]);
      const [cx2, cy2] = mapToLoupe(cl.centerline[1]);
      ctx.save();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2.2 * dpr;
      ctx.setLineDash([5 * dpr, 3 * dpr]);
      ctx.beginPath();
      ctx.moveTo(cx1, cy1);
      ctx.lineTo(cx2, cy2);
      ctx.stroke();
      ctx.restore();
    }

    // Highlight snapped CAD ARC curve directly inside the loupe
    if (snapInfo?.snappedArcSamples && snapInfo.snappedArcSamples.length >= 2) {
      ctx.save();
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 2.8 * dpr;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      snapInfo.snappedArcSamples.forEach((pt, idx) => {
        const [lx, ly] = mapToLoupe(pt);
        if (idx === 0) ctx.moveTo(lx, ly);
        else ctx.lineTo(lx, ly);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Precision crosshair
    const mid = size / 2;
    ctx.strokeStyle = cadDarkMode ? 'rgba(11, 15, 20, 0.85)' : 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 2.8 * dpr;
    ctx.beginPath();
    ctx.moveTo(mid, 0);
    ctx.lineTo(mid, size);
    ctx.moveTo(0, mid);
    ctx.lineTo(size, mid);
    ctx.stroke();

    const reticleColor =
      snapInfo?.kind === 'COMMON_ANGLE'
        ? snapInfo.commonAngleIncrement === '45'
          ? '#F59E0B'
          : '#38BDF8'
        : snapInfo
          ? '#34D399'
          : accentColor;
    ctx.strokeStyle = reticleColor;
    ctx.lineWidth = 1.35 * dpr;
    ctx.beginPath();
    ctx.moveTo(mid, 0);
    ctx.lineTo(mid, size);
    ctx.moveTo(0, mid);
    ctx.lineTo(size, mid);
    ctx.stroke();

    // CAD Geometric Snap Reticle matching snap type
    ctx.strokeStyle = reticleColor;
    ctx.lineWidth = 1.9 * dpr;
    if (snapInfo) {
      const r = (isMobile ? 6.5 : 8) * dpr;
      if (snapInfo.kind === 'CENTER') {
        ctx.beginPath();
        ctx.arc(mid, mid, r * 0.85, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = reticleColor;
        ctx.beginPath();
        ctx.arc(mid, mid, Math.max(1.5, r * 0.22), 0, Math.PI * 2);
        ctx.fill();
      } else if (snapInfo.kind === 'QUADRANT') {
        ctx.beginPath();
        ctx.moveTo(mid, mid - r);
        ctx.lineTo(mid + r, mid);
        ctx.lineTo(mid, mid + r);
        ctx.lineTo(mid - r, mid);
        ctx.closePath();
        ctx.stroke();
        const tLen = r * 0.35;
        ctx.beginPath();
        ctx.moveTo(mid, mid - r);
        ctx.lineTo(mid, mid - r - tLen);
        ctx.moveTo(mid + r, mid);
        ctx.lineTo(mid + r + tLen, mid);
        ctx.moveTo(mid, mid + r);
        ctx.lineTo(mid, mid + r + tLen);
        ctx.moveTo(mid - r, mid);
        ctx.lineTo(mid - r - tLen, mid);
        ctx.stroke();
      } else if (snapInfo.kind === 'TANGENT') {
        const cr = r * 0.68;
        const cy = mid + r * 0.18;
        ctx.beginPath();
        ctx.arc(mid, cy, cr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(mid - r, cy - cr);
        ctx.lineTo(mid + r, cy - cr);
        ctx.stroke();
      } else if (snapInfo.kind === 'MIDPOINT') {
        ctx.beginPath();
        ctx.moveTo(mid, mid - r);
        ctx.lineTo(mid + r, mid + r * 0.8);
        ctx.lineTo(mid - r, mid + r * 0.8);
        ctx.closePath();
        ctx.stroke();
      } else if (snapInfo.kind === 'INTERSECTION') {
        ctx.beginPath();
        ctx.moveTo(mid - r, mid - r);
        ctx.lineTo(mid + r, mid + r);
        ctx.moveTo(mid + r, mid - r);
        ctx.lineTo(mid - r, mid + r);
        ctx.stroke();
      } else if (snapInfo.kind === 'PERPENDICULAR') {
        ctx.beginPath();
        ctx.moveTo(mid - r, mid - r);
        ctx.lineTo(mid - r, mid + r);
        ctx.lineTo(mid + r, mid + r);
        ctx.stroke();
      } else if (snapInfo.kind === 'EDGE') {
        ctx.beginPath();
        ctx.moveTo(mid, mid - r);
        ctx.lineTo(mid + r, mid);
        ctx.lineTo(mid, mid + r);
        ctx.lineTo(mid - r, mid);
        ctx.closePath();
        ctx.stroke();
      } else if (snapInfo.kind === 'CENTERLINE') {
        ctx.strokeStyle = '#F59E0B';
        ctx.beginPath();
        ctx.moveTo(mid - r, mid - r * 0.55);
        ctx.lineTo(mid + r, mid - r * 0.55);
        ctx.moveTo(mid - r, mid + r * 0.55);
        ctx.lineTo(mid + r, mid + r * 0.55);
        ctx.stroke();
        ctx.fillStyle = '#F59E0B';
        ctx.beginPath();
        ctx.arc(mid, mid, Math.max(2, r * 0.3), 0, Math.PI * 2);
        ctx.fill();
      } else if (snapInfo.kind === 'COMMON_ANGLE') {
        const angRad = ((snapInfo.commonAngleDeg ?? 0) * Math.PI) / 180;
        const dx = Math.cos(angRad) * r * 1.4;
        const dy = Math.sin(angRad) * r * 1.4;
        ctx.beginPath();
        ctx.moveTo(mid - dx, mid - dy);
        ctx.lineTo(mid + dx, mid + dy);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(mid, mid, r * 0.55, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        ctx.strokeRect(mid - r, mid - r, r * 2, r * 2);
      }
    } else {
      ctx.beginPath();
      ctx.arc(mid, mid, (isMobile ? 4 : 5) * dpr, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }, [
    visible,
    sourceCanvas,
    hdTile,
    normPoint,
    snapInfo,
    accentColor,
    loupeSize,
    isMobile,
    zoom,
    cadDarkMode,
    cadLineWeight,
    isWebGLCadActive,
    doc,
    pageIndex,
    styleKey,
    spatialIndex,
    vectorSegments,
    curvePrimitives,
    cadTextAnnotations,
    hiddenLayerIndices,
    patchTick,
  ]);

  if (!visible || !normPoint || !sourceCanvas) return null;

  const half = loupeSize / 2;
  const clampedLeft = Math.max(12, Math.min(viewportWidth - loupeSize - 12, screenX - half));
  const clearanceAbove = isMobile ? 74 : 42;
  const clearanceBelow = isMobile ? 54 : 46;
  const showBelow = screenY < loupeSize + clearanceAbove + 18;
  const topPos = showBelow ? screenY + clearanceBelow : screenY - loupeSize - clearanceAbove;

  const snapTag = snapInfo
    ? snapInfo.snappedArcSweepDeg !== undefined
      ? `${t.ductArcDetectedTag} ${snapInfo.snappedArcSweepDeg}°`
      : snapInfo.kind === 'COMMON_ANGLE'
        ? `${t.snapCommonAngleTag} ${
            snapInfo.commonAngleDeg !== undefined
              ? `${formatVisualPolarAngleDeg(snapInfo.commonAngleDeg)}°`
              : ''
          }`.trim()
        : snapInfo.kind === 'CORNER'
          ? t.snapCornerTag
          : snapInfo.kind === 'INTERSECTION'
            ? t.snapIntersectionTag
            : snapInfo.kind === 'CENTER'
              ? t.snapCenterTag
              : snapInfo.kind === 'QUADRANT'
                ? t.snapQuadrantTag
                : snapInfo.kind === 'TANGENT'
                  ? t.snapTangentTag
                  : snapInfo.kind === 'MIDPOINT'
                    ? t.snapMidpointTag
                    : snapInfo.kind === 'PERPENDICULAR'
                      ? t.snapPerpTag
                      : snapInfo.kind === 'EDGE'
                        ? t.snapEdgeTag
                        : snapInfo.kind === 'CENTERLINE'
                          ? t.snapCenterlineTag
                          : t.snapVertexTag
    : null;

  const borderColor =
    snapInfo?.kind === 'COMMON_ANGLE'
      ? snapInfo.commonAngleIncrement === '45'
        ? '#F59E0B'
        : '#38BDF8'
      : snapInfo
        ? '#34D399'
        : accentColor;

  const positionStyle: React.CSSProperties = docked
    ? {
        width: loupeSize,
        height: loupeSize,
        border: `2px solid ${borderColor}`,
        backgroundColor: '#0B0F14',
      }
    : {
        width: loupeSize,
        height: loupeSize,
        left: clampedLeft,
        top: topPos,
        border: `2px solid ${borderColor}`,
        backgroundColor: '#0B0F14',
      };

  return (
    <div
      ref={wrapperRef}
      data-testid="magnifier-loupe"
      className={`pointer-events-none z-20 overflow-hidden rounded-full shadow-2xl ${
        docked ? 'absolute top-[56px] end-2.5 sm:top-16 sm:end-3' : 'fixed z-40'
      }`}
      style={positionStyle}
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        data-testid="magnifier-loupe-canvas"
        className="h-full w-full"
      />
      <div
        className="font-mono-tabular absolute bottom-1 left-1/2 -translate-x-1/2 rounded bg-[#0B0F14]/92 px-1.5 py-0.5 text-[9px] font-semibold text-[#F1F5F9] whitespace-nowrap sm:bottom-1.5 sm:px-2 sm:text-[10px]"
        dir="ltr"
      >
        {snapTag ? (
          <span className="text-[#34D399]">{snapTag}</span>
        ) : (
          `${(normPoint.x * 100).toFixed(1)},${(normPoint.y * 100).toFixed(1)}%`
        )}
      </div>
    </div>
  );
};

export const MagnifierLoupe = React.memo(MagnifierLoupeComponent);
