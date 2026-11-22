import React, { useEffect, useRef } from 'react';
import { AppLanguage } from '../types/scalemeter';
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
  onPanToNormalized,
}) => {
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const draggingRef = useRef(false);
  const t = TRANSLATIONS[language];

  const aspect = pageWidth / Math.max(1, pageHeight);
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
    ctx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);
  }, [visible, sourceCanvas, miniW, miniH]);

  if (!visible || !sourceCanvas || pageWidth <= 0 || pageHeight <= 0) return null;

  // Normalized visible rectangle
  const vx0 = Math.max(0, Math.min(1, -panX / (zoom * pageWidth)));
  const vy0 = Math.max(0, Math.min(1, -panY / (zoom * pageHeight)));
  const vx1 = Math.max(0, Math.min(1, (viewportWidth - panX) / (zoom * pageWidth)));
  const vy1 = Math.max(0, Math.min(1, (viewportHeight - panY) / (zoom * pageHeight)));

  const rectLeft = vx0 * miniW;
  const rectTop = vy0 * miniH;
  const rectW = Math.max(8, (vx1 - vx0) * miniW);
  const rectH = Math.max(8, (vy1 - vy0) * miniH);

  const handlePointer = (clientX: number, clientY: number, el: HTMLDivElement) => {
    const bounds = el.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - bounds.left) / bounds.width));
    const ny = Math.max(0, Math.min(1, (clientY - bounds.top) / bounds.height));
    onPanToNormalized(nx, ny);
  };

  return (
    <div
      role="region"
      aria-label={t.minimapLabel}
      onPointerDown={(e) => {
        e.stopPropagation();
        draggingRef.current = true;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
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
