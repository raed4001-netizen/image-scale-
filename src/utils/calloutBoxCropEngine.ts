import {
  CadTextAnnotation,
  NormalizedRect,
} from '../types/scalemeter';
import type { CadWorldBounds } from './cadGeometry';

export interface DwgTextBoundsInput {
  x: number;
  y: number;
  text: string;
  height: number;
  rotation: number;
  widthFactor?: number;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
}

export interface TextNormalizedBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  heightNorm: number;
  rotationRad: number;
  align?: 'left' | 'center' | 'right';
}

function normalizeTextAlign(align?: CanvasTextAlign): 'left' | 'center' | 'right' | undefined {
  if (align === 'center') return 'center';
  if (align === 'right' || align === 'end') return 'right';
  if (align === 'left' || align === 'start') return 'left';
  return undefined;
}

/**
 * Computes exact normalized [0..1] axis-aligned bounding box for a CAD TEXT / MTEXT primitive
 * matching drawTextPrim transform (horizontal align, vertical baseline, widthFactor, and rotation).
 */
export function computeDwgTextNormalizedBounds(
  prim: DwgTextBoundsInput,
  paddedBounds: CadWorldBounds
): TextNormalizedBounds | null {
  const trimmed = prim.text?.trim();
  if (!trimmed || !paddedBounds || paddedBounds.width <= 0 || paddedBounds.height <= 0) {
    return null;
  }

  const pbW = Math.max(1e-9, paddedBounds.width);
  const pbH = Math.max(1e-9, paddedBounds.height);
  const hWorld = Math.max(1e-6, prim.height || 0);
  const wf = prim.widthFactor && prim.widthFactor > 0.05 ? prim.widthFactor : 1;
  // Match dwgEngine spatial text heuristic (~0.62 em average glyph advance across monospace/SHX)
  const charUnits = Math.max(0.65, trimmed.length * 0.62);
  const wWorld = hWorld * wf * charUnits;

  let lxMin = 0;
  let lxMax = wWorld;
  const normAlign = normalizeTextAlign(prim.align);
  if (normAlign === 'center') {
    lxMin = -wWorld * 0.5;
    lxMax = wWorld * 0.5;
  } else if (normAlign === 'right') {
    lxMin = -wWorld;
    lxMax = 0;
  }

  // Screen-space vertical extent (+ly points downward on canvas)
  let lyMin = -hWorld * 0.95;
  let lyMax = hWorld * 0.15;
  if (prim.baseline === 'top') {
    lyMin = 0;
    lyMax = hWorld * 1.05;
  } else if (prim.baseline === 'middle') {
    lyMin = -hWorld * 0.52;
    lyMax = hWorld * 0.52;
  } else if (prim.baseline === 'bottom') {
    lyMin = -hWorld * 1.05;
    lyMax = 0;
  }

  const rot = Number.isFinite(prim.rotation) ? prim.rotation : 0;
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);

  const corners: Array<[number, number]> = [
    [lxMin, lyMin],
    [lxMax, lyMin],
    [lxMax, lyMax],
    [lxMin, lyMax],
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < corners.length; i++) {
    const [lx, ly] = corners[i];
    const dxWorld = lx * cosR + ly * sinR;
    const dyWorld = lx * sinR - ly * cosR;
    const wx = prim.x + dxWorld;
    const wy = prim.y + dyWorld;
    const nx = Math.max(0, Math.min(1, (wx - paddedBounds.minX) / pbW));
    const ny = Math.max(0, Math.min(1, (paddedBounds.maxY - wy) / pbH));
    if (nx < minX) minX = nx;
    if (ny < minY) minY = ny;
    if (nx > maxX) maxX = nx;
    if (ny > maxY) maxY = ny;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

  return {
    minX,
    minY,
    maxX,
    maxY,
    heightNorm: Math.max(0, hWorld / pbH),
    rotationRad: rot,
    align: normAlign,
  };
}

/**
 * Computes exact normalized [0..1] bounding box for a PDF.js TextItem using its PDF text-space
 * transform matrix `[a, b, c, d, e, f]` and reported PDF width/height.
 */
export function computePdfTextNormalizedBounds(input: {
  transform: readonly number[];
  itemWidthPdf: number;
  itemHeightPdf: number;
  convertToViewportPoint: (x: number, y: number) => readonly number[];
  pageWidthPx: number;
  pageHeightPx: number;
}): TextNormalizedBounds | null {
  const { transform, itemWidthPdf, itemHeightPdf, convertToViewportPoint, pageWidthPx, pageHeightPx } = input;
  if (!transform || transform.length < 6 || pageWidthPx <= 0 || pageHeightPx <= 0) return null;

  const [a, b, c, d, e, f] = transform;
  const runScale = Math.hypot(a, b) || 1;
  const ascScale = Math.hypot(c, d) || runScale;
  const ux = a / runScale;
  const uy = b / runScale;
  const vx = c / ascScale;
  const vy = d / ascScale;

  const wPdf = Math.max(0, Number.isFinite(itemWidthPdf) ? itemWidthPdf : 0);
  const hPdf = Math.max(
    1e-3,
    Number.isFinite(itemHeightPdf) && itemHeightPdf > 0 ? itemHeightPdf : ascScale
  );

  const ptsPdf: Array<[number, number]> = [
    [e - vx * hPdf * 0.15, f - vy * hPdf * 0.15],
    [e + ux * wPdf - vx * hPdf * 0.15, f + uy * wPdf - vy * hPdf * 0.15],
    [e + ux * wPdf + vx * hPdf * 0.95, f + uy * wPdf + vy * hPdf * 0.95],
    [e + vx * hPdf * 0.95, f + vy * hPdf * 0.95],
  ];

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < ptsPdf.length; i++) {
    const [px, py] = convertToViewportPoint(ptsPdf[i][0], ptsPdf[i][1]);
    const nx = Math.max(0, Math.min(1, px / pageWidthPx));
    const ny = Math.max(0, Math.min(1, py / pageHeightPx));
    if (nx < minX) minX = nx;
    if (ny < minY) minY = ny;
    if (nx > maxX) maxX = nx;
    if (ny > maxY) maxY = ny;
  }

  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;

  return {
    minX,
    minY,
    maxX,
    maxY,
    heightNorm: Math.max(0, maxY - minY),
    rotationRad: Math.atan2(b, a),
    align: 'left',
  };
}

/**
 * Strictly tests whether a text annotation visually falls inside the user-drawn marquee box.
 * Uses exact bounds when available (rejecting outside neighbors that merely sit nearby) and
 * tight alignment-aware checks otherwise.
 */
export function doesTextAnnotationIntersectBox(
  ann: CadTextAnnotation,
  boxRect: NormalizedRect,
  aspectRatio: number
): boolean {
  const trimmed = ann.text?.trim();
  if (!trimmed) return false;

  const aspect = Math.max(0.1, aspectRatio || 1);
  const rawMinX = Math.min(boxRect.x, boxRect.x + boxRect.w);
  const rawMaxX = Math.max(boxRect.x, boxRect.x + boxRect.w);
  const rawMinY = Math.min(boxRect.y, boxRect.y + boxRect.h);
  const rawMaxY = Math.max(boxRect.y, boxRect.y + boxRect.h);
  const boxW = Math.max(1e-5, rawMaxX - rawMinX);
  const boxH = Math.max(1e-5, rawMaxY - rawMinY);

  if (ann.bounds) {
    const bMinX = Math.min(ann.bounds.minX, ann.bounds.maxX);
    const bMaxX = Math.max(ann.bounds.minX, ann.bounds.maxX);
    const bMinY = Math.min(ann.bounds.minY, ann.bounds.maxY);
    const bMaxY = Math.max(ann.bounds.minY, ann.bounds.maxY);
    const spanW = Math.max(1e-5, bMaxX - bMinX);
    const spanH = Math.max(1e-5, bMaxY - bMinY);

    const overlapX = Math.min(rawMaxX, bMaxX) - Math.max(rawMinX, bMinX);
    const overlapY = Math.min(rawMaxY, bMaxY) - Math.max(rawMinY, bMinY);
    if (overlapX <= 0 || overlapY <= 0) return false;

    const cx = (bMinX + bMaxX) * 0.5;
    const cy = (bMinY + bMaxY) * 0.5;
    const centerPad = 0.0003;
    if (
      cx >= rawMinX - centerPad &&
      cx <= rawMaxX + centerPad &&
      cy >= rawMinY - centerPad &&
      cy <= rawMaxY + centerPad
    ) {
      return true;
    }

    const coverTextX = overlapX / spanW;
    const coverTextY = overlapY / spanH;
    const coverBoxX = overlapX / boxW;
    const coverBoxY = overlapY / boxH;
    return (coverTextX >= 0.45 && coverTextY >= 0.45) || (coverBoxX >= 0.45 && coverBoxY >= 0.45);
  }

  // Fallback for annotations without bounds (synthetic tests / legacy cache):
  // keep Y margin tight so adjacent stacked lines outside the drawn box never bleed in.
  const xPad = Math.min(0.0012, boxW * 0.08);
  const yPad = Math.min(0.0018, Math.max(0.0004, boxH * 0.08));
  if (ann.y < rawMinY - yPad || ann.y > rawMaxY + yPad) return false;
  if (ann.x >= rawMinX - xPad && ann.x <= rawMaxX + xPad) return true;

  const estSpanX = Math.min(0.085, Math.max(0.006, (trimmed.length * 0.0034) / aspect));
  let sLeft = ann.x;
  let sRight = ann.x + estSpanX;
  if (ann.align === 'center') {
    sLeft = ann.x - estSpanX * 0.5;
    sRight = ann.x + estSpanX * 0.5;
  } else if (ann.align === 'right') {
    sLeft = ann.x - estSpanX;
    sRight = ann.x;
  }
  const overlapX = Math.min(rawMaxX, sRight) - Math.max(rawMinX, sLeft);
  return overlapX > 0 && (overlapX / estSpanX >= 0.5 || overlapX / boxW >= 0.5);
}

/**
 * Selects all annotations visually intersecting `boxRect`. For legacy/synthetic annotations
 * lacking explicit `bounds` and `align`, runs a strict pass first (anchor or left-run inside box)
 * and only falls back to right/center span inference if the box would otherwise be empty.
 */
export function selectTextAnnotationsInBox(
  annotations: readonly CadTextAnnotation[],
  boxRect: NormalizedRect,
  aspectRatio: number,
  hiddenLayerIndices?: ReadonlySet<number>
): CadTextAnnotation[] {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const rawMinX = Math.min(boxRect.x, boxRect.x + boxRect.w);
  const rawMaxX = Math.max(boxRect.x, boxRect.x + boxRect.w);
  const rawMinY = Math.min(boxRect.y, boxRect.y + boxRect.h);
  const rawMaxY = Math.max(boxRect.y, boxRect.y + boxRect.h);
  const boxW = Math.max(1e-5, rawMaxX - rawMinX);
  const boxH = Math.max(1e-5, rawMaxY - rawMinY);

  const visible = annotations.filter((ann) => {
    const trimmed = ann.text?.trim();
    if (!trimmed) return false;
    if (
      hiddenLayerIndices &&
      ann.layerIndex !== undefined &&
      hiddenLayerIndices.has(ann.layerIndex)
    ) {
      return false;
    }
    return true;
  });

  const strictMatches = visible.filter((ann) =>
    doesTextAnnotationIntersectBox(ann, boxRect, aspect)
  );
  if (strictMatches.length > 0) return strictMatches;

  // Empty after strict pass: only check un-bounded/un-aligned entries whose right/center span enters box
  const yPad = Math.min(0.0018, Math.max(0.0004, boxH * 0.08));
  return visible.filter((ann) => {
    if (ann.bounds || ann.align) return false;
    if (ann.y < rawMinY - yPad || ann.y > rawMaxY + yPad) return false;
    const trimmed = ann.text.trim();
    const estSpanX = Math.min(0.14, Math.max(0.012, (trimmed.length * 0.0042) / aspect));
    const altSpans: Array<[number, number]> = [
      [ann.x - estSpanX * 0.5, ann.x + estSpanX * 0.5],
      [ann.x - estSpanX, ann.x],
    ];
    return altSpans.some(([sLeft, sRight]) => {
      const overlapX = Math.min(rawMaxX, sRight) - Math.max(rawMinX, sLeft);
      return overlapX > 0 && (overlapX / estSpanX >= 0.45 || overlapX / boxW >= 0.45);
    });
  });
}

export interface BoxOcrCropPlan {
  roi: NormalizedRect;
  cropW: number;
  cropH: number;
}

/**
 * Computes an aspect-preserving crop plan for AI OCR around a user-drawn marquee box.
 * Preserves the pixel aspect ratio of the box so wide single-line tags are never stretched
 * vertically or tall rotated labels squished horizontally, and adds only a tiny margin for
 * the exterior cyan indicator frame (outside the solid-masked interior).
 */
export function computeBoxOcrCropPlan(
  boxRect: NormalizedRect,
  pageWidthPx: number,
  pageHeightPx: number,
  isBoxSelection: boolean
): BoxOcrCropPlan {
  const safePageW = Math.max(1, pageWidthPx);
  const safePageH = Math.max(1, pageHeightPx);

  const bx = Math.max(0, Math.min(1, Math.min(boxRect.x, boxRect.x + boxRect.w)));
  const by = Math.max(0, Math.min(1, Math.min(boxRect.y, boxRect.y + boxRect.h)));
  const bw = Math.max(0.001, Math.min(1 - bx, Math.abs(boxRect.w)));
  const bh = Math.max(0.001, Math.min(1 - by, Math.abs(boxRect.h)));

  const padX = isBoxSelection ? Math.min(0.004, Math.max(0.0008, bw * 0.04)) : 0;
  const padY = isBoxSelection ? Math.min(0.004, Math.max(0.0008, bh * 0.04)) : 0;

  const rx1 = Math.max(0, bx - padX);
  const ry1 = Math.max(0, by - padY);
  const rx2 = Math.min(1, bx + bw + padX);
  const ry2 = Math.min(1, by + bh + padY);

  const roi: NormalizedRect = {
    x: rx1,
    y: ry1,
    w: Math.max(0.0015, rx2 - rx1),
    h: Math.max(0.0015, ry2 - ry1),
  };

  const roiPixelW = Math.max(1, roi.w * safePageW);
  const roiPixelH = Math.max(1, roi.h * safePageH);
  const roiAspect = roiPixelW / roiPixelH;

  const targetLongSide = 720;
  let cropW: number;
  let cropH: number;
  if (roiAspect >= 1) {
    cropW = targetLongSide;
    cropH = Math.max(120, Math.round(targetLongSide / roiAspect));
  } else {
    cropH = targetLongSide;
    cropW = Math.max(120, Math.round(targetLongSide * roiAspect));
  }

  return {
    roi,
    cropW: Math.min(1024, Math.max(120, cropW)),
    cropH: Math.min(1024, Math.max(120, cropH)),
  };
}

/**
 * Masks everything strictly outside `highlightBoxNorm` with 100% opaque canvas fill so
 * neighboring blueprint tags never bleed into Gemini Vision OCR, and draws the cyan outline
 * 2px OUTSIDE the selected box so inner characters remain completely unobstructed.
 */
export function maskOutsideBoxCropCanvas(
  ctx: CanvasRenderingContext2D,
  cropW: number,
  cropH: number,
  roi: NormalizedRect,
  highlightBoxNorm: NormalizedRect,
  darkTheme: boolean
): void {
  const bx = ((highlightBoxNorm.x - roi.x) / Math.max(1e-6, roi.w)) * cropW;
  const by = ((highlightBoxNorm.y - roi.y) / Math.max(1e-6, roi.h)) * cropH;
  const bw = (highlightBoxNorm.w / Math.max(1e-6, roi.w)) * cropW;
  const bh = (highlightBoxNorm.h / Math.max(1e-6, roi.h)) * cropH;

  const ix1 = Math.max(0, Math.min(cropW, bx));
  const iy1 = Math.max(0, Math.min(cropH, by));
  const ix2 = Math.max(ix1, Math.min(cropW, bx + bw));
  const iy2 = Math.max(iy1, Math.min(cropH, by + bh));

  ctx.save();
  ctx.fillStyle = darkTheme ? '#0E1520' : '#FFFFFF';
  if (iy1 > 0) ctx.fillRect(0, 0, cropW, iy1);
  if (iy2 < cropH) ctx.fillRect(0, iy2, cropW, cropH - iy2);
  if (ix1 > 0 && iy2 > iy1) ctx.fillRect(0, iy1, ix1, iy2 - iy1);
  if (ix2 < cropW && iy2 > iy1) ctx.fillRect(ix2, iy1, cropW - ix2, iy2 - iy1);

  // Draw crisp framing outline just OUTSIDE the selected region so no edge glyphs are cut
  const outX = Math.max(1, ix1 - 2);
  const outY = Math.max(1, iy1 - 2);
  const outW = Math.min(cropW - outX - 1, ix2 - ix1 + 4);
  const outH = Math.min(cropH - outY - 1, iy2 - iy1 + 4);
  if (outW > 2 && outH > 2) {
    ctx.strokeStyle = '#00E5FF';
    ctx.lineWidth = 2;
    ctx.strokeRect(outX, outY, outW, outH);
  }
  ctx.restore();
}
