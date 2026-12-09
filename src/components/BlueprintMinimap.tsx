import React, { useEffect, useRef } from 'react';
import { AppLanguage, NormalizedRect } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';

interface BlueprintMinimapProps {
  visible: boolean;
  sourceCanvas: HTMLCanvasElement | null;
  pageWidth: number;
  pageHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  panX: number;
  panY: number;
  zoom: number;
  language: AppLanguage;
  focusBounds?: NormalizedRect | null;
  onPanToNormalized: (normX: number, normY: number) => void;
}

const MAX_MINI_W = 136;
const MAX_MINI_H = 96;

export const BlueprintMinimap: React.FC<BlueprintMinimapProps> = ({
  visible,
  sourceCanvas,
  pageWidth,
  pageHeight,
  viewportWidth,
  viewportHeight,
  panX,
  panY,
  zoom,
  language,
  focusBounds,
  onPanToNormalized,
}) => {
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const t = TRANSLATIONS[language];

  const cropX = focusBounds ? Math.max(0, Math.min(0.99, focusBounds.x)) : 0;
  const cropY = focusBounds ? Math.max(0, Math.min(0.99, focusBounds.y)) : 0;
  const cropW = focusBounds ? Math.max(0.01, Math.min(1 - cropX, focusBounds.w)) : 1;
  const cropH = focusBounds ? Math.max(0.01, Math.min(1 - cropY, focusBounds.h)) : 1;

  const regionW = Math.max(1, pageWidth * cropW);
  const regionH = Math.max(1, pageHeight * cropH);
  const aspect = regionW / regionH;
  let miniW = MAX_MINI_W;
  let miniH = miniW / aspect;
  if (miniH > MAX_MINI_H) {
    miniH = MAX_MINI_H;
    miniW = miniH * aspect;
  }
  miniW = Math.max(48, Math.round(miniW));
  miniH = Math.max(40, Math.round(miniH));

  useEffect(() => {
    if (!visible || !sourceCanvas || !miniCanvasRef.current) return;
    const canvas = miniCanvasRef.current;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(miniW * dpr);
    canvas.height = Math.round(miniH * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const sx = cropX * sourceCanvas.width;
    const sy = cropY * sourceCanvas.height;
    const sw = Math.max(1, cropW * sourceCanvas.width);
    const sh = Math.max(1, cropH * sourceCanvas.height);
    ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }, [visible, sourceCanvas, miniW, miniH, cropX, cropY, cropW, cropH]);

  if (!visible || !sourceCanvas || pageWidth <= 0 || pageHeight <= 0) return null;

  // Normalized visible rectangle in full page [0..1]
  const rawVx0 = -panX / (zoom * pageWidth);
  const rawVy0 = -panY / (zoom * pageHeight);
  const rawVx1 = (viewportWidth - panX) / (zoom * pageWidth);
  const rawVy1 = (viewportHeight - panY) / (zoom * pageHeight);

  // Project onto active minimap region (full sheet or focused inner drawing)
  const vx0 = Math.max(0, Math.min(1, (rawVx0 - cropX) / cropW));
  const vy0 = Math.max(0, Math.min(1, (rawVy0 - cropY) / cropH));
  const vx1 = Math.max(0, Math.min(1, (rawVx1 - cropX) / cropW));
  const vy1 = Math.max(0, Math.min(1, (rawVy1 - cropY) / cropH));

  const rectLeft = vx0 * miniW;
  const rectTop = vy0 * miniH;
  const rectW = Math.max(8, Math.min(miniW - rectLeft, (vx1 - vx0) * miniW));
  const rectH = Math.max(8, Math.min(miniH - rectTop, (vy1 - vy0) * miniH));

  const handlePointer = (clientX: number, clientY: number, el: HTMLDivElement) => {
    const bounds = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width));
    const ny = Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height));
    onPanToNormalized(cropX + nx * cropW, cropY + ny * cropH);
  };

  return (
    <div
      role="region"
      aria-label={t.minimapLabel}
      data-testid="blueprint-minimap"
      data-minimap-focused={focusBounds ? 'true' : 'false'}
      onPointerDown={(e) => {
        e.stopPropagation();
        draggingRef.current = true;
        try {
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic/cancelled pointer ids
        }
        handlePointer(e.clientX, e.clientY, e.currentTarget);
      }}
      onPointerMove={(e) => {
        if (!draggingRef.current) return;
        e.stopPropagation();
        handlePointer(e.clientX, e.clientY, e.currentTarget);
      }}
      onPointerUp={(e) => {
        draggingRef.current = false;
        e.stopPropagation();
      }}
      className="no-select relative hidden cursor-crosshair overflow-hidden rounded-lg border border-[#243040] bg-[#0B0F14]/95 shadow-2xl sm:block"
      style={{ width: miniW, height: miniH }}
    >
      <canvas ref={miniCanvasRef} className="block h-full w-full opacity-90" />
      <div
        className="pointer-events-none absolute border-[1.5px] border-[#00E5FF] bg-[#00E5FF]/15"
        style={{
          left: rectLeft,
          top: rectTop,
          width: rectW,
          height: rectH,
        }}
      />
    </div>
  );
};
