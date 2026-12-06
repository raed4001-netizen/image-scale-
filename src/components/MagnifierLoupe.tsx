import React, { useEffect, useRef } from 'react';
import {
  AppLanguage,
  HdViewportTile,
  NormalizedPoint,
  SnapResult,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatVisualPolarAngleDeg } from '../utils/snapEngine';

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
}

const DESKTOP_LOUPE_SIZE = 148;
const MOBILE_LOUPE_SIZE = 104;
const MAGNIFICATION = 3.5;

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
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const hasDrawnRef = useRef(false);
  const t = TRANSLATIONS[language];
  const isMobile = viewportWidth < 640 || isMobileProfile;
  const loupeSize = isMobile ? MOBILE_LOUPE_SIZE : DESKTOP_LOUPE_SIZE;

  useEffect(() => {
    if (!visible || !sourceCanvas || !normPoint || !canvasRef.current) {
      hasDrawnRef.current = false;
      return;
    }
    if (interacting && isMobileProfile && hasDrawnRef.current) {
      return;
    }
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;

    const rawDpr = window.devicePixelRatio || 1;
    const dpr = isMobileProfile ? Math.min(1.5, rawDpr) : Math.min(2, rawDpr);
    const size = Math.round(loupeSize * dpr);
    if (canvasRef.current.width !== size || canvasRef.current.height !== size) {
      canvasRef.current.width = size;
      canvasRef.current.height = size;
    }
    hasDrawnRef.current = true;

    ctx.save();
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0B0F14';
    ctx.fillRect(0, 0, size, size);

    // Base crop window in normalized coordinates
    const baseCropRadiusPx = Math.max(
      18,
      (loupeSize / MAGNIFICATION) * (sourceCanvas.width / 1000 + 0.48)
    );
    const normRadX = baseCropRadiusPx / Math.max(1, sourceCanvas.width);
    const normRadY = baseCropRadiusPx / Math.max(1, sourceCanvas.height);

    const useHdTile =
      hdTile &&
      hdTile.canvas.width > 0 &&
      normPoint.x - normRadX >= hdTile.normX &&
      normPoint.x + normRadX <= hdTile.normX + hdTile.normW &&
      normPoint.y - normRadY >= hdTile.normY &&
      normPoint.y + normRadY <= hdTile.normY + hdTile.normH;

    let sx: number;
    let sy: number;
    let sw: number;
    let sh: number;
    let drawSource: HTMLCanvasElement;

    if (useHdTile && hdTile) {
      drawSource = hdTile.canvas;
      const relX = (normPoint.x - hdTile.normX) / Math.max(1e-6, hdTile.normW);
      const relY = (normPoint.y - hdTile.normY) / Math.max(1e-6, hdTile.normH);
      const relRadX = normRadX / Math.max(1e-6, hdTile.normW);
      const relRadY = normRadY / Math.max(1e-6, hdTile.normH);
      sx = (relX - relRadX) * hdTile.canvas.width;
      sy = (relY - relRadY) * hdTile.canvas.height;
      sw = relRadX * 2 * hdTile.canvas.width;
      sh = relRadY * 2 * hdTile.canvas.height;
    } else {
      drawSource = sourceCanvas;
      const srcX = normPoint.x * sourceCanvas.width;
      const srcY = normPoint.y * sourceCanvas.height;
      sx = srcX - baseCropRadiusPx;
      sy = srcY - baseCropRadiusPx;
      sw = baseCropRadiusPx * 2;
      sh = baseCropRadiusPx * 2;
    }

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(drawSource, sx, sy, sw, sh, 0, 0, size, size);

    // Highlight snapped PDF vector line directly inside the loupe
    if (snapInfo?.snappedSegment) {
      const seg = snapInfo.snappedSegment;
      const toLoupe = (p: NormalizedPoint) => {
        if (useHdTile && hdTile) {
          const px = ((p.x - hdTile.normX) / Math.max(1e-6, hdTile.normW)) * hdTile.canvas.width;
          const py = ((p.y - hdTile.normY) / Math.max(1e-6, hdTile.normH)) * hdTile.canvas.height;
          return [((px - sx) / sw) * size, ((py - sy) / sh) * size];
        }
        const px = p.x * sourceCanvas.width;
        const py = p.y * sourceCanvas.height;
        return [((px - sx) / sw) * size, ((py - sy) / sh) * size];
      };
      const [lx1, ly1] = toLoupe(seg.p1);
      const [lx2, ly2] = toLoupe(seg.p2);
      ctx.save();
      ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
      ctx.lineWidth = 2.6 * dpr;
      ctx.beginPath();
      ctx.moveTo(lx1, ly1);
      ctx.lineTo(lx2, ly2);
      ctx.stroke();
      ctx.restore();
    }

    // Highlight detected HVAC duct centerline & corridor inside the loupe
    if (snapInfo?.centerlineResult) {
      const cl = snapInfo.centerlineResult;
      const toLoupe = (p: NormalizedPoint) => {
        if (useHdTile && hdTile) {
          const px = ((p.x - hdTile.normX) / Math.max(1e-6, hdTile.normW)) * hdTile.canvas.width;
          const py = ((p.y - hdTile.normY) / Math.max(1e-6, hdTile.normH)) * hdTile.canvas.height;
          return [((px - sx) / sw) * size, ((py - sy) / sh) * size];
        }
        const px = p.x * sourceCanvas.width;
        const py = p.y * sourceCanvas.height;
        return [((px - sx) / sw) * size, ((py - sy) / sh) * size];
      };
      const [cx1, cy1] = toLoupe(cl.centerline[0]);
      const [cx2, cy2] = toLoupe(cl.centerline[1]);
      ctx.save();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 2.4 * dpr;
      ctx.setLineDash([5 * dpr, 3 * dpr]);
      ctx.beginPath();
      ctx.moveTo(cx1, cy1);
      ctx.lineTo(cx2, cy2);
      ctx.stroke();
      ctx.restore();
    }

    // Highlight snapped CAD ARC curve directly inside the loupe
    if (snapInfo?.snappedArcSamples && snapInfo.snappedArcSamples.length >= 2) {
      const toLoupe = (p: NormalizedPoint) => {
        if (useHdTile && hdTile) {
          const px = ((p.x - hdTile.normX) / Math.max(1e-6, hdTile.normW)) * hdTile.canvas.width;
          const py = ((p.y - hdTile.normY) / Math.max(1e-6, hdTile.normH)) * hdTile.canvas.height;
          return [((px - sx) / sw) * size, ((py - sy) / sh) * size];
        }
        const px = p.x * sourceCanvas.width;
        const py = p.y * sourceCanvas.height;
        return [((px - sx) / sw) * size, ((py - sy) / sh) * size];
      };
      ctx.save();
      ctx.strokeStyle = '#34D399';
      ctx.lineWidth = 3 * dpr;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      snapInfo.snappedArcSamples.forEach((pt, idx) => {
        const [lx, ly] = toLoupe(pt);
        if (idx === 0) ctx.moveTo(lx, ly);
        else ctx.lineTo(lx, ly);
      });
      ctx.stroke();
      ctx.restore();
    }

    // Precision crosshair
    const mid = size / 2;
    ctx.strokeStyle = 'rgba(11, 15, 20, 0.8)';
    ctx.lineWidth = 3 * dpr;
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
    ctx.lineWidth = 1.4 * dpr;
    ctx.beginPath();
    ctx.moveTo(mid, 0);
    ctx.lineTo(mid, size);
    ctx.moveTo(0, mid);
    ctx.lineTo(size, mid);
    ctx.stroke();

    // CAD Geometric Snap Reticle matching snap type
    ctx.strokeStyle = reticleColor;
    ctx.lineWidth = 2 * dpr;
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
        // Cardinal quadrant ticks outside diamond vertices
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
  }, [visible, sourceCanvas, normPoint, snapInfo, accentColor, loupeSize, isMobile, interacting, isMobileProfile]);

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
      className={`pointer-events-none z-20 overflow-hidden rounded-full shadow-2xl ${
        docked ? 'absolute top-[56px] end-2.5 sm:top-16 sm:end-3' : 'fixed z-40'
      }`}
      style={positionStyle}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="h-full w-full" />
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
