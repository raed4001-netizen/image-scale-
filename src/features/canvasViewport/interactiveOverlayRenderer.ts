import type {
  AppLanguage,
  DuctPlacementMode,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSnapMode,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  RenderedPage,
  SnapResult,
  ToolMode,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import {
  LockedClearanceSource,
  normalizeMinClearanceMm,
} from '../../utils/clearanceMeasureEngine';
import type {
  ActiveDuctZoneState,
} from '../../utils/ductSnapAndReducer';
import {
  resolveDoubleWallSegmentStartWidths,
  resolveDoubleWallSegmentStartWidthsFromMeta,
} from '../../utils/ductSnapAndReducer';
import {
  buildDoubleWallDuctSvgData,
  buildSvgPathWithCurves,
  computePolygonMetrics,
  computePolylineMetrics,
  formatDistanceLabel,
} from '../../utils/geometry';
import { resolveAngleSectorGeometry } from '../../utils/angleMeasureEngine';
import type { SmartDuctDraftAnalysis } from '../../utils/smartDuctPathEngine';
import { formatVisualPolarAngleDeg } from '../../utils/snapEngine';
import type {
  ReducerEndMetaState,
  SmartDuctDraftMetaState,
} from '../../components/SmartDuctRunHud';
import {
  resolveClearanceBeamVisual,
  resolveClearanceTickColor,
} from '../clearanceTool/clearanceHelpers';
import type { CursorHoverSnapshot } from './cursorHoverStore';
import type { LiveViewportTransform } from './viewportHelpers';

export interface InteractiveOverlayStaticState {
  renderedPage: RenderedPage | null;
  viewportWidth: number;
  viewportHeight: number;
  activeTool: ToolMode;
  language: AppLanguage;
  displayUnit: MeasurementUnit;
  preferredStrokeColor: string;
  currentCalibration: PageCalibration | undefined;
  currentPageMeasurements: MeasurementItem[];
  draftPoints: NormalizedPoint[];
  draftSegmentCurves: DuctSegmentCurve[];
  activeDuctSegments: DuctSegmentSpec[];
  ductDraftSegments: DuctSegmentSpec[];
  ductDraftMeta: SmartDuctDraftMetaState;
  reducerEndMeta: ReducerEndMetaState;
  activeDuctZone: ActiveDuctZoneState;
  smartDuctAnalysis: SmartDuctDraftAnalysis | null;
  editingDuctMeasurement: MeasurementItem | null;
  ductDrawMode: 'P2P' | 'AUTO';
  ductPlacementMode: DuctPlacementMode;
  ductSnapMode: DuctSnapMode;
  pendingArcApex: NormalizedPoint | null;
  ductLeaderPickTargetActive: boolean;
  tagReadMarqueeRect: NormalizedRect | null;
  hasActiveLeaderTether: boolean;
  lockedClearanceSource: LockedClearanceSource | null;
  minClearanceMm: number;
  geometrySnapEnabled: boolean;
  hoverMeasureEnabled: boolean;
  isDesktopMouseAiming: boolean;
  isTouchPressAiming: boolean;
  isDraggingAnyHandle: boolean;
  isPanningGesture: boolean;
  isGesturingFast: boolean;
  pendingQuickScale: boolean;
  isAnyLayerPickActive: boolean;
  isAiTapMode: boolean;
  isAiTraceMode: boolean;
  getLayerLabel: (layerIndex?: number) => string;
  formatWidthNormText: (widthNormIso: number) => string;
}

export interface InteractiveOverlayRenderParams {
  canvas: HTMLCanvasElement;
  dpr: number;
  transform: LiveViewportTransform;
  staticState: InteractiveOverlayStaticState;
  hover: CursorHoverSnapshot;
}

export function normToViewportScreen(
  pt: NormalizedPoint,
  transform: LiveViewportTransform,
  pageWidthPx: number,
  pageHeightPx: number
): { x: number; y: number } {
  return {
    x: pt.x * pageWidthPx * transform.zoom + transform.panX,
    y: pt.y * pageHeightPx * transform.zoom + transform.panY,
  };
}

export function clampScreenPoint(
  x: number,
  y: number,
  padX: number,
  padY: number,
  viewportWidth: number,
  viewportHeight: number
): { x: number; y: number } {
  return {
    x: Math.max(padX, Math.min(Math.max(padX, viewportWidth - padX), x)),
    y: Math.max(padY, Math.min(Math.max(padY, viewportHeight - padY), y)),
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawCalloutCanvas(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  lines: string[],
  accent: string,
  highlighted = false,
  scaleMul = 1
) {
  if (lines.length === 0) return;
  const fontSize = Math.round(12 * scaleMul);
  const padX = 8 * scaleMul;
  const padY = 5 * scaleMul;
  const lineH = 15 * scaleMul;
  ctx.save();
  ctx.font = `600 ${fontSize}px "JetBrains Mono", "Cairo", monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let maxW = 24 * scaleMul;
  for (let i = 0; i < lines.length; i++) {
    const w = ctx.measureText(lines[i]).width;
    if (w > maxW) maxW = w;
  }
  const boxW = maxW + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  const left = cx - boxW / 2;
  const top = cy - boxH / 2;

  drawRoundedRectPath(ctx, left, top, boxW, boxH, 5 * scaleMul);
  ctx.fillStyle = 'rgba(11, 15, 20, 0.92)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = highlighted ? 2 : 1.2;
  ctx.stroke();

  ctx.fillStyle = '#F1F5F9';
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], cx, top + padY + lineH * (i + 0.52));
  }
  ctx.restore();
}

function drawEndTicksCanvas(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  tickHalfLen = 7
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = (-dy / len) * tickHalfLen;
  const ny = (dx / len) * tickHalfLen;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x1 - nx, y1 - ny);
  ctx.lineTo(x1 + nx, y1 + ny);
  ctx.moveTo(x2 - nx, y2 - ny);
  ctx.lineTo(x2 + nx, y2 + ny);
  ctx.stroke();
  ctx.restore();
}

function drawCircleDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  fill: string,
  stroke?: string,
  strokeWidth = 1.4
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = strokeWidth;
    ctx.stroke();
  }
  ctx.restore();
}

function drawRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  stroke: string,
  strokeWidth: number,
  fill?: string,
  dash?: number[]
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (dash) ctx.setLineDash(dash);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = strokeWidth;
  ctx.stroke();
  ctx.restore();
}

function drawPolygonPath(
  ctx: CanvasRenderingContext2D,
  pts: readonly { x: number; y: number }[],
  closed: boolean
) {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  if (closed) ctx.closePath();
}

function drawSnapGlyphCanvas(
  ctx: CanvasRenderingContext2D,
  snap: SnapResult,
  rawAimNorm: NormalizedPoint | null,
  targetNorm: NormalizedPoint | null,
  transform: LiveViewportTransform,
  pageW: number,
  pageH: number,
  viewportW: number,
  viewportH: number
) {
  if (
    rawAimNorm &&
    targetNorm &&
    (rawAimNorm.x !== targetNorm.x || rawAimNorm.y !== targetNorm.y)
  ) {
    const a = normToViewportScreen(rawAimNorm, transform, pageW, pageH);
    const b = normToViewportScreen(targetNorm, transform, pageW, pageH);
    ctx.save();
    ctx.strokeStyle = '#34D399';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([3, 2]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    ctx.restore();
  }

  if (snap.snappedSegment) {
    const s1 = normToViewportScreen(snap.snappedSegment.p1, transform, pageW, pageH);
    const s2 = normToViewportScreen(snap.snappedSegment.p2, transform, pageW, pageH);
    ctx.save();
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.75)';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s1.x, s1.y);
    ctx.lineTo(s2.x, s2.y);
    ctx.stroke();
    ctx.restore();
  }

  const p = normToViewportScreen(snap.point, transform, pageW, pageH);
  const x = p.x;
  const y = p.y;
  const r = 8;

  ctx.save();
  ctx.strokeStyle = '#34D399';
  ctx.lineWidth = 2;

  if (snap.kind === 'CENTER') {
    drawRing(ctx, x, y, r * 0.85, '#34D399', 2);
    drawCircleDot(ctx, x, y, Math.max(1.5, r * 0.22), '#34D399');
  } else if (snap.kind === 'QUADRANT') {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x, y - r * 1.38);
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + r * 1.38, y);
    ctx.moveTo(x, y + r);
    ctx.lineTo(x, y + r * 1.38);
    ctx.moveTo(x - r, y);
    ctx.lineTo(x - r * 1.38, y);
    ctx.stroke();
  } else if (snap.kind === 'TANGENT') {
    drawRing(ctx, x, y + r * 0.18, r * 0.68, '#34D399', 2);
    ctx.beginPath();
    ctx.moveTo(x - r, y - r * 0.5);
    ctx.lineTo(x + r, y - r * 0.5);
    ctx.stroke();
  } else if (snap.kind === 'MIDPOINT') {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y + r * 0.8);
    ctx.lineTo(x - r, y + r * 0.8);
    ctx.closePath();
    ctx.stroke();
  } else if (snap.kind === 'INTERSECTION') {
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.moveTo(x + r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.stroke();
  } else if (snap.kind === 'PERPENDICULAR') {
    ctx.beginPath();
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x - r, y + r);
    ctx.lineTo(x + r, y + r);
    ctx.stroke();
  } else if (snap.kind === 'EDGE') {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.stroke();
  } else if (snap.kind === 'CENTERLINE') {
    const col = snap.stopBoundary ? '#38BDF8' : '#F59E0B';
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x - r, y - r * 0.55);
    ctx.lineTo(x + r, y - r * 0.55);
    ctx.moveTo(x - r, y + r * 0.55);
    ctx.lineTo(x + r, y + r * 0.55);
    ctx.stroke();
    if (snap.stopBoundary) {
      ctx.strokeStyle = '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(x, y - r * 1.15);
      ctx.lineTo(x, y + r * 1.15);
      ctx.stroke();
      drawRing(ctx, x, y, r * 1.25, '#38BDF8', 1.6);
    }
    drawCircleDot(ctx, x, y, Math.max(2, r * 0.28), col);
  } else if (snap.kind === 'CORNER' || snap.kind === 'VERTEX') {
    ctx.strokeRect(x - r, y - r, r * 2, r * 2);
  } else if (snap.kind === 'COMMON_ANGLE') {
    const isDiag45 = snap.commonAngleIncrement === '45';
    const angleAccent = isDiag45 ? '#F59E0B' : '#38BDF8';
    const visDeg =
      snap.commonAngleDeg !== undefined
        ? formatVisualPolarAngleDeg(snap.commonAngleDeg)
        : null;
    const anchorScreen = snap.commonAngleAnchor
      ? normToViewportScreen(snap.commonAngleAnchor, transform, pageW, pageH)
      : { x, y };
    const dx = x - anchorScreen.x;
    const dy = y - anchorScreen.y;
    const rayLen = Math.hypot(dx, dy);
    if (rayLen > 2) {
      const extX = x + (dx / rayLen) * 54;
      const extY = y + (dy / rayLen) * 54;
      ctx.save();
      ctx.strokeStyle = angleAccent;
      ctx.globalAlpha = 0.78;
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 3.5]);
      ctx.beginPath();
      ctx.moveTo(anchorScreen.x, anchorScreen.y);
      ctx.lineTo(extX, extY);
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.95);
    ctx.lineTo(x + r * 0.95, y);
    ctx.lineTo(x, y + r * 0.95);
    ctx.lineTo(x - r * 0.95, y);
    ctx.closePath();
    ctx.fillStyle = isDiag45 ? 'rgba(245, 158, 11, 0.18)' : 'rgba(56, 189, 248, 0.18)';
    ctx.fill();
    ctx.strokeStyle = angleAccent;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
    drawCircleDot(ctx, x, y, 2.8, angleAccent);
    if (visDeg !== null) {
      const badgePos = clampScreenPoint(x + 24, y - 22, 36, 24, viewportW, viewportH);
      drawCalloutCanvas(ctx, badgePos.x, badgePos.y, [`${visDeg}°`], angleAccent, true, 0.88);
    }
  }
  ctx.restore();
}

export function renderInteractiveOverlayCanvas({
  canvas,
  dpr,
  transform,
  staticState,
  hover,
}: InteractiveOverlayRenderParams): void {
  const { viewportWidth: vw, viewportHeight: vh, renderedPage } = staticState;
  const targetW = Math.max(0, Math.round(vw * dpr));
  const targetH = Math.max(0, Math.round(vh * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);

  if (
    vw <= 0 ||
    vh <= 0 ||
    !renderedPage ||
    staticState.isPanningGesture ||
    staticState.isGesturingFast ||
    staticState.pendingQuickScale
  ) {
    return;
  }

  const pageW = renderedPage.width;
  const pageH = renderedPage.height;
  const t = TRANSLATIONS[staticState.language];
  const { activeTool, draftPoints } = staticState;

  const isPointerHover = staticState.isDesktopMouseAiming || staticState.isTouchPressAiming;

  // 1. PAN measurement hover highlight
  if (
    staticState.isDesktopMouseAiming &&
    !staticState.isTouchPressAiming &&
    activeTool === 'PAN' &&
    !staticState.isDraggingAnyHandle &&
    hover.canvasHoveredMeasurementId
  ) {
    const hoveredMeas = staticState.currentPageMeasurements.find(
      (m) => m.id === hover.canvasHoveredMeasurementId
    );
    if (hoveredMeas && hoveredMeas.points.length >= 2) {
      const pts = hoveredMeas.points.map((p) => normToViewportScreen(p, transform, pageW, pageH));
      ctx.save();
      drawPolygonPath(ctx, pts, hoveredMeas.type === 'AREA');
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.35)';
      ctx.lineWidth = 10;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2. Desktop / touch-drag hover overlays (centerline, shape, segment, draft preview, duct, clearance)
  if (isPointerHover) {
    const activeCl =
      !staticState.isDraggingAnyHandle &&
      !staticState.isAnyLayerPickActive &&
      !staticState.isAiTapMode &&
      !staticState.isAiTraceMode &&
      (staticState.geometrySnapEnabled || staticState.hoverMeasureEnabled) &&
      activeTool !== 'CLEARANCE' &&
      activeTool !== 'NOTE' &&
      (draftPoints.length === 0 || activeTool === 'DUCT')
        ? hover.hoveredCenterline
        : null;

    if (activeCl) {
      const c1 = normToViewportScreen(activeCl.centerline[0], transform, pageW, pageH);
      const c2 = normToViewportScreen(activeCl.centerline[1], transform, pageW, pageH);
      const snappedS = normToViewportScreen(activeCl.snappedPoint, transform, pageW, pageH);
      const clDist = formatDistanceLabel(
        activeCl.centerline[0],
        activeCl.centerline[1],
        pageW,
        pageH,
        staticState.currentCalibration,
        staticState.displayUnit,
        staticState.language
      );
      const widthText = staticState.formatWidthNormText(activeCl.widthNormIso);
      const layerName = staticState.getLayerLabel(activeCl.layerIndex);
      const sourceTag =
        activeCl.source === 'EDGE_CONTRAST' ? t.snapGeometryEdgeSource : t.snapGeometryVecSource;
      const headerLine = layerName
        ? `${t.snapCenterlineTag} · ${layerName}`
        : `${t.snapCenterlineTag} · ${sourceTag}`;
      const metricLine = widthText
        ? `${clDist.text} · ${t.ductWidthShort}: ${widthText}`
        : clDist.text;

      if (activeCl.wall1 && activeCl.wall2) {
        const w1a = normToViewportScreen(activeCl.wall1[0], transform, pageW, pageH);
        const w1b = normToViewportScreen(activeCl.wall1[1], transform, pageW, pageH);
        const w2b = normToViewportScreen(activeCl.wall2[1], transform, pageW, pageH);
        const w2a = normToViewportScreen(activeCl.wall2[0], transform, pageW, pageH);
        ctx.save();
        drawPolygonPath(ctx, [w1a, w1b, w2b, w2a], true);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }

      ctx.save();
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.32)';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.stroke();

      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 3.4;
      ctx.setLineDash([8, 4]);
      ctx.beginPath();
      ctx.moveTo(c1.x, c1.y);
      ctx.lineTo(c2.x, c2.y);
      ctx.stroke();
      ctx.restore();

      drawEndTicksCanvas(ctx, c1.x, c1.y, c2.x, c2.y, '#F59E0B');
      drawCircleDot(ctx, c1.x, c1.y, 4.8, '#F59E0B', '#0B0F14', 1.4);
      drawCircleDot(ctx, c2.x, c2.y, 4.8, '#F59E0B', '#0B0F14', 1.4);
      drawCircleDot(ctx, snappedS.x, snappedS.y, 5.5, '#00E5FF', '#0B0F14', 1.5);
      const calloutPt = clampScreenPoint(snappedS.x, snappedS.y - 28, 80, 56, vw, vh);
      drawCalloutCanvas(
        ctx,
        calloutPt.x,
        calloutPt.y,
        [headerLine, metricLine, t.hoverTapToMeasureCenterline],
        '#F59E0B',
        true
      );
    }

    const shapeAllowed =
      !staticState.isAnyLayerPickActive &&
      !staticState.isAiTapMode &&
      !staticState.isAiTraceMode &&
      !staticState.isDraggingAnyHandle &&
      draftPoints.length === 0 &&
      ((staticState.hoverMeasureEnabled && activeTool === 'PAN') ||
        activeTool === 'DISTANCE' ||
        activeTool === 'AREA');
    const activeShape = shapeAllowed ? hover.hoveredShape : null;
    if (activeShape) {
      const screenPts = activeShape.shape.points.map((p) =>
        normToViewportScreen(p, transform, pageW, pageH)
      );
      const shapeLayerName = staticState.getLayerLabel(activeShape.shape.layerIndex);
      if (activeShape.shape.closed) {
        const m = computePolygonMetrics(
          activeShape.shape.points,
          pageW,
          pageH,
          staticState.currentCalibration,
          staticState.displayUnit,
          staticState.language
        );
        const accent = '#10B981';
        ctx.save();
        drawPolygonPath(ctx, screenPts, true);
        ctx.strokeStyle = 'rgba(16, 185, 129, 0.28)';
        ctx.lineWidth = 8.5;
        ctx.lineJoin = 'round';
        ctx.stroke();

        ctx.fillStyle = 'rgba(16, 185, 129, 0.2)';
        ctx.fill();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.restore();
        for (let i = 0; i < screenPts.length; i++) {
          drawCircleDot(ctx, screenPts[i].x, screenPts[i].y, 4.2, accent, '#0B0F14', 1.4);
        }
        const cPt = normToViewportScreen(m.centroid, transform, pageW, pageH);
        drawCalloutCanvas(
          ctx,
          cPt.x,
          cPt.y,
          [
            shapeLayerName ? `${t.polygonTag} · ${shapeLayerName}` : t.polygonTag,
            `${m.areaText} · ${t.perimeterShort} ${m.perimeterText}`,
            t.hoverTapToMeasurePolygon,
          ],
          accent,
          true
        );
      } else {
        const pm = computePolylineMetrics(
          activeShape.shape.points,
          pageW,
          pageH,
          staticState.currentCalibration,
          staticState.displayUnit,
          staticState.language
        );
        const accent = '#38BDF8';
        ctx.save();
        drawPolygonPath(ctx, screenPts, false);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
        ctx.lineWidth = 9;
        ctx.stroke();
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.95)';
        ctx.lineWidth = 3.8;
        ctx.stroke();
        ctx.restore();
        for (let i = 0; i < screenPts.length; i++) {
          drawCircleDot(ctx, screenPts[i].x, screenPts[i].y, 4.2, accent, '#0B0F14', 1.4);
        }
        const lPt = normToViewportScreen(pm.labelAnchor, transform, pageW, pageH);
        drawCalloutCanvas(
          ctx,
          lPt.x,
          lPt.y - 24,
          [
            shapeLayerName
              ? `${t.polylineTag} (${screenPts.length - 1}) · ${shapeLayerName}`
              : `${t.polylineTag} (${screenPts.length - 1})`,
            pm.text,
            t.hoverTapToMeasurePolyline,
          ],
          accent,
          true
        );
      }
    }

    const segAllowed =
      !staticState.isAnyLayerPickActive &&
      !staticState.isAiTapMode &&
      !staticState.isAiTraceMode &&
      !staticState.isDraggingAnyHandle &&
      !activeCl &&
      !activeShape &&
      (staticState.hoverMeasureEnabled || activeTool === 'DISTANCE' || activeTool === 'SCALE');
    const activeSeg = segAllowed ? hover.hoveredSegment : null;
    if (activeSeg) {
      const chain = activeSeg.recognizedChain;
      const p1 = chain ? chain.p1 : activeSeg.segment.p1;
      const p2 = chain ? chain.p2 : activeSeg.segment.p2;
      const s1 = normToViewportScreen(p1, transform, pageW, pageH);
      const s2 = normToViewportScreen(p2, transform, pageW, pageH);
      const dx = s2.x - s1.x;
      const dy = s2.y - s1.y;
      const segLen = Math.hypot(dx, dy) || 1;
      let nx = -dy / segLen;
      let ny = dx / segLen;
      if (ny > 0) {
        nx = -nx;
        ny = -ny;
      }
      const dist = formatDistanceLabel(
        p1,
        p2,
        pageW,
        pageH,
        staticState.currentCalibration,
        staticState.displayUnit,
        staticState.language
      );
      const deg = Math.round(Math.abs((Math.atan2(dy, dx) * 180) / Math.PI) * 10) / 10;
      const hoverColor =
        activeTool === 'SCALE'
          ? '#FFB300'
          : activeTool === 'PAN'
            ? '#34D399'
            : staticState.preferredStrokeColor;
      const segLayerName = staticState.getLayerLabel(
        chain ? chain.layerIndex : activeSeg.segment.layerIndex
      );
      const isChain = Boolean(chain && chain.segmentCount >= 2);
      const badgeTitle = isChain
        ? `${segLayerName ? `${segLayerName} · ` : ''}${t.recognizedLineTag} (${chain!.segmentCount})`
        : segLayerName || undefined;
      const actionHint =
        activeTool === 'SCALE'
          ? t.hoverTapToSetLineScale
          : isChain
            ? t.hoverTapToMeasureChain
            : t.hoverTapToMeasure;
      const calloutLines = badgeTitle
        ? [badgeTitle, `${dist.text} · ${deg}°`, actionHint]
        : [`${dist.text} · ${deg}°`, actionHint];

      ctx.save();
      ctx.lineCap = 'round';
      if (isChain) {
        ctx.strokeStyle = hoverColor;
        ctx.globalAlpha = 0.25;
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.92;
      ctx.strokeStyle = hoverColor;
      ctx.lineWidth = isChain ? 4.4 : 3.8;
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();
      ctx.restore();

      const dotR = isChain ? 5.5 : 4.5;
      drawCircleDot(ctx, s1.x, s1.y, dotR, hoverColor, '#0B0F14', 1.3);
      drawCircleDot(ctx, s2.x, s2.y, dotR, hoverColor, '#0B0F14', 1.3);
      drawCalloutCanvas(
        ctx,
        (s1.x + s2.x) / 2 + nx * 26,
        (s1.y + s2.y) / 2 + ny * 26,
        calloutLines,
        hoverColor,
        true
      );
    }

    // 3. Non-duct live draft rubber-band preview
    if (
      draftPoints.length > 0 &&
      hover.activeTargetNorm &&
      (activeTool === 'SCALE' ||
        activeTool === 'DISTANCE' ||
        activeTool === 'ANGLE' ||
        activeTool === 'AREA')
    ) {
      const targetS = normToViewportScreen(hover.activeTargetNorm, transform, pageW, pageH);
      if (activeTool === 'SCALE' || activeTool === 'DISTANCE') {
        const s0 = normToViewportScreen(draftPoints[0], transform, pageW, pageH);
        const color = activeTool === 'SCALE' ? '#FFB300' : staticState.preferredStrokeColor;
        const previewLabel =
          activeTool === 'DISTANCE'
            ? formatDistanceLabel(
                draftPoints[0],
                hover.activeTargetNorm,
                pageW,
                pageH,
                staticState.currentCalibration,
                staticState.displayUnit,
                staticState.language
              ).text
            : `${Math.round(Math.hypot(targetS.x - s0.x, targetS.y - s0.y))} px`;

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(s0.x, s0.y);
        ctx.lineTo(targetS.x, targetS.y);
        ctx.stroke();
        ctx.restore();

        drawCircleDot(ctx, s0.x, s0.y, 5.5, color);
        drawCircleDot(ctx, targetS.x, targetS.y, 5.5, color);
        drawCalloutCanvas(
          ctx,
          (s0.x + targetS.x) / 2,
          (s0.y + targetS.y) / 2 - 18,
          [previewLabel],
          color,
          true
        );
      } else if (activeTool === 'ANGLE') {
        const ptsNorm = [...draftPoints, hover.activeTargetNorm];
        const ptsScr = ptsNorm.map((p) => normToViewportScreen(p, transform, pageW, pageH));
        ctx.save();
        drawPolygonPath(ctx, ptsScr, false);
        ctx.strokeStyle = '#FB7185';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.restore();
        for (let i = 0; i < ptsScr.length; i++) {
          drawCircleDot(ctx, ptsScr[i].x, ptsScr[i].y, 4.5, '#FB7185');
        }
        if (ptsNorm.length === 3) {
          const aspect = pageW / Math.max(1, pageH);
          const angGeo = resolveAngleSectorGeometry(ptsNorm[0], ptsNorm[1], ptsNorm[2], aspect);
          const vx = ptsScr[1].x;
          const vy = ptsScr[1].y;
          const r = Math.min(
            42,
            Math.hypot(ptsScr[0].x - vx, ptsScr[0].y - vy) * 0.48,
            Math.hypot(ptsScr[2].x - vx, ptsScr[2].y - vy) * 0.48
          );
          if (r > 6 && !angGeo.isFullCircle) {
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(vx, vy);
            ctx.arc(
              vx,
              vy,
              r,
              angGeo.startAngleRad,
              angGeo.startAngleRad + angGeo.sweepAngleRad,
              angGeo.canvasAnticlockwise
            );
            ctx.closePath();
            ctx.fillStyle = 'rgba(251, 113, 133, 0.22)';
            ctx.fill();
            ctx.beginPath();
            ctx.arc(
              vx,
              vy,
              r,
              angGeo.startAngleRad,
              angGeo.startAngleRad + angGeo.sweepAngleRad,
              angGeo.canvasAnticlockwise
            );
            ctx.strokeStyle = '#FB7185';
            ctx.lineWidth = 1.8;
            ctx.stroke();
            ctx.restore();
          }
          const labelDist = Math.max(48, r + 24);
          drawCalloutCanvas(
            ctx,
            vx + Math.cos(angGeo.midAngleRad) * labelDist,
            vy + Math.sin(angGeo.midAngleRad) * labelDist,
            [angGeo.formattedSummary],
            '#FB7185',
            true
          );
        }
      } else if (activeTool === 'AREA') {
        const ptsNorm = [...draftPoints, hover.activeTargetNorm];
        const ptsScr = ptsNorm.map((p) => normToViewportScreen(p, transform, pageW, pageH));
        ctx.save();
        drawPolygonPath(ctx, ptsScr, ptsScr.length >= 3);
        if (ptsScr.length >= 3) {
          ctx.fillStyle = 'rgba(52, 211, 153, 0.14)';
          ctx.fill();
        }
        ctx.strokeStyle = '#34D399';
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.restore();
        for (let i = 0; i < draftPoints.length; i++) {
          const pScr = ptsScr[i];
          drawCircleDot(
            ctx,
            pScr.x,
            pScr.y,
            i === 0 && draftPoints.length >= 3 ? 7 : 4.5,
            '#34D399',
            '#0B0F14',
            1.5
          );
        }
      }
    }

    // 4. Smart Duct desktop hover + rubber-band preview overlays
    if (activeTool === 'DUCT') {
      // 4a. Hovered Giant Duct trace
      if (draftPoints.length === 0 && !staticState.isDraggingAnyHandle && hover.hoveredGiantDuct) {
        const trace = hover.hoveredGiantDuct;
        if (trace.points.length >= 2) {
          const curvePathD = buildSvgPathWithCurves(
            trace.points,
            trace.segmentCurves,
            pageW,
            pageH
          );
          if (curvePathD && typeof Path2D !== 'undefined') {
            const pathObj = new Path2D(curvePathD);
            ctx.save();
            ctx.setTransform(
              dpr * transform.zoom,
              0,
              0,
              dpr * transform.zoom,
              transform.panX * dpr,
              transform.panY * dpr
            );
            const invZoom = 1 / Math.max(0.08, transform.zoom);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.strokeStyle = 'rgba(245, 158, 11, 0.32)';
            ctx.lineWidth = 11 * invZoom;
            ctx.stroke(pathObj);
            ctx.strokeStyle = '#F59E0B';
            ctx.lineWidth = 4 * invZoom;
            ctx.stroke(pathObj);
            ctx.restore();
          }
          const startS = normToViewportScreen(trace.points[0], transform, pageW, pageH);
          const endS = normToViewportScreen(
            trace.points[trace.points.length - 1],
            transform,
            pageW,
            pageH
          );
          drawCircleDot(ctx, startS.x, startS.y, 5, '#F59E0B', '#0B0F14', 1.5);
          drawCircleDot(ctx, endS.x, endS.y, 5, '#F59E0B', '#0B0F14', 1.5);

          const pm = computePolylineMetrics(
            trace.points,
            pageW,
            pageH,
            staticState.currentCalibration,
            staticState.displayUnit,
            staticState.language,
            trace.segmentCurves
          );
          const lAnchorS = normToViewportScreen(pm.labelAnchor, transform, pageW, pageH);
          const layerName = staticState.getLayerLabel(trace.layerIndex);
          const arcCount =
            trace.segmentCurves?.filter((c) => c.kind === 'ELBOW_ARC').length ?? 0;
          const headerLine = layerName
            ? `${layerName} · ${t.ductSegmentsLabel(trace.segmentCount)}`
            : `${t.toolDuct} · ${t.ductSegmentsLabel(trace.segmentCount)}`;
          const hintLine = trace.isDoubleWallHint
            ? `${t.hoverTapToMeasureDuct} (${t.ductDoubleWallTag}${arcCount > 0 ? ` · ${arcCount} Arc` : ''})`
            : arcCount > 0
              ? `${t.hoverTapToMeasureDuct} (${arcCount} Arc)`
              : t.hoverTapToMeasureDuct;
          drawCalloutCanvas(
            ctx,
            lAnchorS.x,
            lAnchorS.y - 24,
            [headerLine, pm.text, hintLine],
            '#F59E0B',
            true
          );
        }
      }

      // 4b. Hovered smart HVAC symbol halo
      if (hover.hoveredSmartSymbol) {
        const sym = hover.hoveredSmartSymbol;
        const symS = normToViewportScreen(sym.center, transform, pageW, pageH);
        const symColor =
          sym.category === 'DIFFUSER'
            ? '#22D3EE'
            : sym.category === 'DAMPER'
              ? '#FB7185'
              : sym.category === 'REDUCER'
                ? '#38BDF8'
                : sym.category === 'TEE'
                  ? '#00E5FF'
                  : '#34D399';
        const r = Math.max(9, Math.min(26, sym.radiusNorm * pageH * transform.zoom)) * 1.25;
        drawRing(ctx, symS.x, symS.y, r * 1.45, symColor, 1.6, `${symColor}24`, [3.5, 2.5]);
      }

      // 4c. Visual CAD Arc / Miter Elbow hover highlight
      const visualArcOverlay =
        hover.hoveredCadArc ??
        (hover.hoveredCadElbow && hover.hoveredCadElbow.hit.kind === 'ARC'
          ? {
              hit: hover.hoveredCadElbow.hit.arcHit ?? hover.hoveredCadElbow.hit,
              label: hover.hoveredCadElbow.label,
            }
          : null);

      const activeCorridorGuide =
        !visualArcOverlay &&
        hover.activeTargetNorm &&
        staticState.ductDrawMode === 'P2P'
          ? hover.hoveredDuctGuide
          : null;

      if (activeCorridorGuide) {
        ctx.save();
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.38)';
        ctx.lineWidth = 1.6;
        if (activeCorridorGuide.wall1) {
          const a = normToViewportScreen(activeCorridorGuide.wall1[0], transform, pageW, pageH);
          const b = normToViewportScreen(activeCorridorGuide.wall1[1], transform, pageW, pageH);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
        if (activeCorridorGuide.wall2) {
          const a = normToViewportScreen(activeCorridorGuide.wall2[0], transform, pageW, pageH);
          const b = normToViewportScreen(activeCorridorGuide.wall2[1], transform, pageW, pageH);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
        const clA = normToViewportScreen(
          activeCorridorGuide.corridorCenterline[0],
          transform,
          pageW,
          pageH
        );
        const clB = normToViewportScreen(
          activeCorridorGuide.corridorCenterline[1],
          transform,
          pageW,
          pageH
        );
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(clA.x, clA.y);
        ctx.lineTo(clB.x, clB.y);
        ctx.stroke();
        ctx.restore();

        if (activeCorridorGuide.upcomingStop) {
          const st = activeCorridorGuide.upcomingStop;
          const st1 = normToViewportScreen(st.lineSegment[0], transform, pageW, pageH);
          const st2 = normToViewportScreen(st.lineSegment[1], transform, pageW, pageH);
          const stopPt = normToViewportScreen(st.stopPoint, transform, pageW, pageH);
          const stopColor = st.kind === 'OFFSET_STEP' ? '#A78BFA' : '#38BDF8';
          ctx.save();
          ctx.strokeStyle = st.kind === 'OFFSET_STEP' ? '#A78BFA' : '#F59E0B';
          ctx.lineWidth = 3.4;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(st1.x, st1.y);
          ctx.lineTo(st2.x, st2.y);
          ctx.stroke();
          ctx.restore();
          drawCircleDot(ctx, stopPt.x, stopPt.y, 5.8, stopColor, '#0B0F14', 1.6);
          if (hover.activeUpcomingStopLabel) {
            drawCalloutCanvas(
              ctx,
              stopPt.x,
              stopPt.y - 16,
              [hover.activeUpcomingStopLabel],
              stopColor,
              false,
              0.78
            );
          }
        }
        if (activeCorridorGuide.offsetJogPreview) {
          const jp = activeCorridorGuide.offsetJogPreview;
          const j1 = normToViewportScreen(jp.stopPoint, transform, pageW, pageH);
          const j2 = normToViewportScreen(jp.jogPoint, transform, pageW, pageH);
          const j3 = normToViewportScreen(jp.nextPoint, transform, pageW, pageH);
          ctx.save();
          ctx.strokeStyle = '#A78BFA';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([5, 3.5]);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          drawPolygonPath(ctx, [j1, j2, j3], false);
          ctx.stroke();
          ctx.restore();
        }
      }

      if (visualArcOverlay && visualArcOverlay.hit.arcSamples.length >= 2) {
        const hit = visualArcOverlay.hit;
        if (hit.throatSamples && hit.throatSamples.length >= 2) {
          const tScr = hit.throatSamples.map((sp) =>
            normToViewportScreen(sp, transform, pageW, pageH)
          );
          ctx.save();
          drawPolygonPath(ctx, tScr, false);
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.7)';
          ctx.lineWidth = 2.2;
          ctx.setLineDash([4, 3]);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
        }
        const snapS = normToViewportScreen(hit.snapPoint, transform, pageW, pageH);
        if (hit.heelSamples && hit.heelSamples.length >= 2) {
          const hScr = hit.heelSamples.map((sp) =>
            normToViewportScreen(sp, transform, pageW, pageH)
          );
          const hMidS = hScr[Math.floor(hScr.length / 2)];
          ctx.save();
          ctx.strokeStyle = 'rgba(0, 229, 255, 0.65)';
          ctx.lineWidth = 1.6;
          ctx.setLineDash([3, 2.5]);
          ctx.beginPath();
          ctx.moveTo(snapS.x, snapS.y);
          ctx.lineTo(hMidS.x, hMidS.y);
          ctx.stroke();
          ctx.restore();

          ctx.save();
          drawPolygonPath(ctx, hScr, false);
          ctx.strokeStyle = 'rgba(0, 229, 255, 0.95)';
          ctx.lineWidth = 3.6;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
          drawCircleDot(ctx, hMidS.x, hMidS.y, 4.2, '#00E5FF', '#0B0F14', 1.2);
        }
        const aScr = hit.arcSamples.map((sp) => normToViewportScreen(sp, transform, pageW, pageH));
        ctx.save();
        drawPolygonPath(ctx, aScr, false);
        ctx.strokeStyle = '#34D399';
        ctx.lineWidth = 5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
        drawCircleDot(ctx, snapS.x, snapS.y, 6.5, '#34D399', '#0B0F14', 1.6);
        drawCalloutCanvas(
          ctx,
          snapS.x,
          snapS.y - 18,
          [`${t.ductArcDetectedTag} · ${visualArcOverlay.label}`],
          '#34D399',
          true,
          0.85
        );
      } else if (
        !visualArcOverlay &&
        hover.hoveredCadElbow &&
        hover.hoveredCadElbow.hit.kind === 'MITER' &&
        hover.hoveredCadElbow.hit.arcSamples.length >= 2
      ) {
        const mh = hover.hoveredCadElbow.hit;
        if (mh.throatSamples && mh.throatSamples.length >= 2) {
          const tScr = mh.throatSamples.map((sp) =>
            normToViewportScreen(sp, transform, pageW, pageH)
          );
          ctx.save();
          drawPolygonPath(ctx, tScr, false);
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.68)';
          ctx.lineWidth = 2.2;
          ctx.setLineDash([4, 3]);
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
        }
        if (mh.heelSamples && mh.heelSamples.length >= 2) {
          const hScr = mh.heelSamples.map((sp) =>
            normToViewportScreen(sp, transform, pageW, pageH)
          );
          ctx.save();
          drawPolygonPath(ctx, hScr, false);
          ctx.strokeStyle = 'rgba(0, 229, 255, 0.95)';
          ctx.lineWidth = 3.6;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
          ctx.restore();
          if (mh.heelCorner) {
            const hc = normToViewportScreen(mh.heelCorner, transform, pageW, pageH);
            drawCircleDot(ctx, hc.x, hc.y, 4.2, '#00E5FF', '#0B0F14', 1.2);
          }
        }
        const mScr = mh.arcSamples.map((sp) => normToViewportScreen(sp, transform, pageW, pageH));
        ctx.save();
        drawPolygonPath(ctx, mScr, false);
        ctx.strokeStyle = '#34D399';
        ctx.lineWidth = 4.8;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
        const snapS = normToViewportScreen(mh.snapPoint, transform, pageW, pageH);
        drawRing(ctx, snapS.x, snapS.y, 9.5, '#34D399', 1.5, 'rgba(52, 211, 153, 0.22)');
        drawCircleDot(ctx, snapS.x, snapS.y, 6.2, '#34D399', '#0B0F14', 1.6);
        drawCalloutCanvas(
          ctx,
          snapS.x,
          snapS.y - 18,
          [`${t.ductMiterDetectedTag} · ${hover.hoveredCadElbow.label}`],
          '#34D399',
          true,
          0.85
        );
      }

      // 4d. Live Duct Tail Rubber-Band Preview (last placed point -> cursor target or bridged CAD arc)
      const tailPoints: NormalizedPoint[] = [];
      const tailCurves: DuctSegmentCurve[] = [];
      const activeArcOverlay = hover.hoveredCadArc ?? visualArcOverlay;
      if (
        !staticState.ductLeaderPickTargetActive &&
        activeArcOverlay &&
        !staticState.pendingArcApex &&
        staticState.ductSnapMode !== 'FREE' &&
        (staticState.ductPlacementMode === 'ELBOW_ARC' ||
          (staticState.ductSnapMode === 'CAD' && staticState.ductPlacementMode === 'STRAIGHT')) &&
        activeArcOverlay.hit.arcSamples.length >= 2
      ) {
        const s0 = activeArcOverlay.hit.arcSamples[0];
        const sLast = activeArcOverlay.hit.arcSamples[activeArcOverlay.hit.arcSamples.length - 1];
        if (draftPoints.length === 0) {
          tailPoints.push(s0, sLast);
          tailCurves.push({
            segmentIndex: 0,
            kind: 'ELBOW_ARC',
            apex: activeArcOverlay.hit.snapPoint,
            arcRadiusMm: activeArcOverlay.hit.radiusMm,
            heelRadiusMm: activeArcOverlay.hit.heelRadiusMm,
            arcLengthMm: activeArcOverlay.hit.arcLengthMm,
            heelArcLengthMm: activeArcOverlay.hit.heelArcLengthMm,
            angleDeg: Math.round(activeArcOverlay.hit.sweepDeg),
          });
        } else {
          const prevPt = draftPoints[draftPoints.length - 1];
          const aspect = pageW / Math.max(1, pageH);
          const d0 = Math.hypot((s0.x - prevPt.x) * aspect, s0.y - prevPt.y);
          const dLast = Math.hypot((sLast.x - prevPt.x) * aspect, sLast.y - prevPt.y);
          const nearEnd = d0 <= dLast ? s0 : sLast;
          const farEnd = d0 <= dLast ? sLast : s0;
          const needBridge = Math.min(d0, dLast) > 0.015;
          if (needBridge) {
            tailPoints.push(prevPt, nearEnd, farEnd);
            tailCurves.push({
              segmentIndex: 1,
              kind: 'ELBOW_ARC',
              apex: activeArcOverlay.hit.snapPoint,
              arcRadiusMm: activeArcOverlay.hit.radiusMm,
              heelRadiusMm: activeArcOverlay.hit.heelRadiusMm,
              arcLengthMm: activeArcOverlay.hit.arcLengthMm,
              heelArcLengthMm: activeArcOverlay.hit.heelArcLengthMm,
              angleDeg: Math.round(activeArcOverlay.hit.sweepDeg),
            });
          } else {
            tailPoints.push(prevPt, farEnd);
            tailCurves.push({
              segmentIndex: 0,
              kind: 'ELBOW_ARC',
              apex: activeArcOverlay.hit.snapPoint,
              arcRadiusMm: activeArcOverlay.hit.radiusMm,
              heelRadiusMm: activeArcOverlay.hit.heelRadiusMm,
              arcLengthMm: activeArcOverlay.hit.arcLengthMm,
              heelArcLengthMm: activeArcOverlay.hit.heelArcLengthMm,
              angleDeg: Math.round(activeArcOverlay.hit.sweepDeg),
            });
          }
        }
      } else if (
        !staticState.ductLeaderPickTargetActive &&
        hover.activeTargetNorm &&
        draftPoints.length > 0
      ) {
        const lastPt = draftPoints[draftPoints.length - 1];
        tailPoints.push(lastPt, hover.activeTargetNorm);
        if (staticState.ductPlacementMode === 'ELBOW_ARC' && staticState.pendingArcApex) {
          tailCurves.push({
            segmentIndex: 0,
            kind: 'ELBOW_ARC',
            apex: staticState.pendingArcApex,
          });
        } else if (!staticState.editingDuctMeasurement && staticState.ductPlacementMode === 'REDUCER') {
          const rw =
            Number(staticState.reducerEndMeta.widthMm) > 0
              ? Math.round(Number(staticState.reducerEndMeta.widthMm))
              : Number(staticState.activeDuctZone.widthMm) > 0
                ? Math.round(Number(staticState.activeDuctZone.widthMm))
                : undefined;
          const rh =
            Number(staticState.reducerEndMeta.heightMm) > 0
              ? Math.round(Number(staticState.reducerEndMeta.heightMm))
              : Number(staticState.activeDuctZone.heightMm) > 0
                ? Math.round(Number(staticState.activeDuctZone.heightMm))
                : undefined;
          const rd =
            Number(staticState.reducerEndMeta.diameterMm) > 0
              ? Math.round(Number(staticState.reducerEndMeta.diameterMm))
              : Number(staticState.activeDuctZone.diameterMm) > 0
                ? Math.round(Number(staticState.activeDuctZone.diameterMm))
                : undefined;
          if (rw || rh || rd) {
            tailCurves.push({
              segmentIndex: 0,
              kind: 'REDUCER',
              ...(rw ? { endWidthMm: rw } : {}),
              ...(rh ? { endHeightMm: rh } : {}),
              ...(rd ? { endDiameterMm: rd } : {}),
            });
          }
        }
      }

      if (tailPoints.length >= 2 && typeof Path2D !== 'undefined') {
        const draftDuctW =
          Number(staticState.ductDraftMeta.widthMm) > 0
            ? Number(staticState.ductDraftMeta.widthMm)
            : staticState.smartDuctAnalysis?.suggestedSize.widthMm;
        const draftDuctDia =
          Number(staticState.ductDraftMeta.diameterMm) > 0
            ? Number(staticState.ductDraftMeta.diameterMm)
            : staticState.smartDuctAnalysis?.suggestedSize.diameterMm;
        const zoneW =
          staticState.activeDuctZone.shape === 'ROUND' || staticState.activeDuctZone.shape === 'FLEX'
            ? Number(staticState.activeDuctZone.diameterMm) > 0
              ? Number(staticState.activeDuctZone.diameterMm)
              : draftDuctDia
            : Number(staticState.activeDuctZone.widthMm) > 0
              ? Number(staticState.activeDuctZone.widthMm)
              : draftDuctW;
        const baseWidths =
          (staticState.smartDuctAnalysis?.sections && staticState.smartDuctAnalysis.sections.length > 0
            ? resolveDoubleWallSegmentStartWidths(
                staticState.smartDuctAnalysis.sections,
                staticState.draftSegmentCurves,
                staticState.ductDraftMeta.shape === 'ROUND' || staticState.ductDraftMeta.shape === 'FLEX'
                  ? draftDuctDia
                  : draftDuctW
              )
            : resolveDoubleWallSegmentStartWidthsFromMeta(Math.max(0, draftPoints.length - 1), {
                shape: staticState.ductDraftMeta.shape,
                widthMm: draftDuctW,
                diameterMm: draftDuctDia,
                segments: staticState.ductDraftSegments,
                segmentCurves: staticState.draftSegmentCurves,
              })) ?? [];
        const startW = baseWidths[baseWidths.length - 1] ?? zoneW;
        const tailSegWidths = new Array(Math.max(1, tailPoints.length - 1)).fill(zoneW ?? startW);

        const dwData = buildDoubleWallDuctSvgData(
          tailPoints,
          tailCurves,
          draftDuctW,
          draftDuctDia,
          staticState.ductDraftMeta.shape,
          staticState.currentCalibration,
          pageW,
          pageH,
          tailSegWidths
        );
        const curvePathD = buildSvgPathWithCurves(tailPoints, tailCurves, pageW, pageH);
        const invZoom = 1 / Math.max(0.08, transform.zoom);

        ctx.save();
        ctx.setTransform(
          dpr * transform.zoom,
          0,
          0,
          dpr * transform.zoom,
          transform.panX * dpr,
          transform.panY * dpr
        );
        if (dwData) {
          ctx.fillStyle = 'rgba(245, 158, 11, 0.2)';
          ctx.fill(new Path2D(dwData.casingPolygonPath));
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.92)';
          ctx.lineWidth = 2 * invZoom;
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.stroke(new Path2D(dwData.leftWallPath));
          ctx.stroke(new Path2D(dwData.rightWallPath));
        }
        const tailPathObj = new Path2D(curvePathD);
        const haloW = dwData
          ? Math.min(9 * invZoom, Math.max(2.6 * invZoom, dwData.effectiveWidthPx * 0.42))
          : 9 * invZoom;
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.24)';
        ctx.lineWidth = haloW;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke(tailPathObj);

        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 2.6 * invZoom;
        ctx.setLineDash([6 * invZoom, 4 * invZoom]);
        ctx.stroke(tailPathObj);
        ctx.restore();

        const tailEndS = normToViewportScreen(
          tailPoints[tailPoints.length - 1],
          transform,
          pageW,
          pageH
        );
        drawCircleDot(ctx, tailEndS.x, tailEndS.y, 4.8, '#F59E0B', '#0B0F14', 1.4);

        const allDraftPts =
          draftPoints.length === 0 ? tailPoints : [...draftPoints, ...tailPoints.slice(1)];
        const fullCurves = [
          ...staticState.draftSegmentCurves,
          ...tailCurves.map((c) => ({
            ...c,
            segmentIndex: Math.max(0, draftPoints.length - 1 + c.segmentIndex),
          })),
        ];
        const totalPm = computePolylineMetrics(
          allDraftPts,
          pageW,
          pageH,
          staticState.currentCalibration,
          staticState.displayUnit,
          staticState.language,
          fullCurves
        );
        const lAnchorS = normToViewportScreen(totalPm.labelAnchor, transform, pageW, pageH);
        drawCalloutCanvas(
          ctx,
          lAnchorS.x,
          lAnchorS.y - 20,
          [`${t.toolDuct} · ${totalPm.text}`],
          '#F59E0B',
          true
        );
      }

      // 4e. Hover leader tag tether (only when no static activeLeaderTether is already in SVG)
      const hoverTether =
        !staticState.hasActiveLeaderTether ? hover.liveDuctLineInfo?.leaderTagLink : null;
      if (hoverTether) {
        const tetherPtsNorm =
          hoverTether.leaderPolyline && hoverTether.leaderPolyline.length >= 2
            ? hoverTether.leaderPolyline
            : [hoverTether.ductAttachPoint, hoverTether.tagAnchor];
        const tetherScr = tetherPtsNorm.map((pt) =>
          normToViewportScreen(pt, transform, pageW, pageH)
        );
        ctx.save();
        drawPolygonPath(ctx, tetherScr, false);
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.9)';
        ctx.lineWidth = 2.3;
        ctx.setLineDash([5, 3.5]);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
        const attS = normToViewportScreen(hoverTether.ductAttachPoint, transform, pageW, pageH);
        const tagS = normToViewportScreen(hoverTether.tagAnchor, transform, pageW, pageH);
        drawCircleDot(ctx, attS.x, attS.y, 5.2, '#F59E0B', '#0B0F14', 1.5);
        drawRing(ctx, tagS.x, tagS.y, 10.5, '#00E5FF', 1.4, 'rgba(0, 229, 255, 0.2)');
        drawCircleDot(ctx, tagS.x, tagS.y, 5.2, '#00E5FF', '#0B0F14', 1.5);
      }

      // 4f. Leader pick reticle
      if (
        staticState.ductLeaderPickTargetActive &&
        !staticState.tagReadMarqueeRect &&
        hover.activeTargetNorm
      ) {
        const retS = normToViewportScreen(hover.activeTargetNorm, transform, pageW, pageH);
        drawRing(ctx, retS.x, retS.y, 14, '#00E5FF', 1.6, 'rgba(0, 229, 255, 0.1)');
        ctx.save();
        ctx.strokeStyle = '#00E5FF';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(retS.x - 22, retS.y);
        ctx.lineTo(retS.x + 22, retS.y);
        ctx.moveTo(retS.x, retS.y - 22);
        ctx.lineTo(retS.x, retS.y + 22);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Clearance Laser Preview (desktop mouse hover or locked source waiting for target)
    if (
      activeTool === 'CLEARANCE' &&
      !staticState.isDraggingAnyHandle &&
      (hover.clearanceProbe || staticState.lockedClearanceSource)
    ) {
      const probe = hover.clearanceProbe ?? null;
      const primary = probe?.primarySpan ?? null;
      const highlightedEdges =
        probe?.highlightedDuctOuterEdges && probe.highlightedDuctOuterEdges.length > 0
          ? probe.highlightedDuctOuterEdges
          : staticState.lockedClearanceSource?.edges;

      if (highlightedEdges && highlightedEdges.length > 0) {
        ctx.save();
        ctx.strokeStyle = 'rgba(52, 211, 153, 0.85)';
        ctx.lineWidth = 2.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (let i = 0; i < highlightedEdges.length; i++) {
          const e1 = normToViewportScreen(highlightedEdges[i].p1, transform, pageW, pageH);
          const e2 = normToViewportScreen(highlightedEdges[i].p2, transform, pageW, pageH);
          ctx.moveTo(e1.x, e1.y);
          ctx.lineTo(e2.x, e2.y);
        }
        ctx.stroke();
        ctx.restore();
      }

      if (staticState.lockedClearanceSource?.anchorHint) {
        const anchorS = normToViewportScreen(
          staticState.lockedClearanceSource.anchorHint,
          transform,
          pageW,
          pageH
        );
        drawRing(ctx, anchorS.x, anchorS.y, 7.5, '#34D399', 1.6, 'rgba(52, 211, 153, 0.2)');
        drawCircleDot(ctx, anchorS.x, anchorS.y, 3.2, '#34D399', '#0B0F14', 1.1);
      }

      if (probe?.mode === 'FOUR_WAY_CROSS') {
        for (let i = 0; i < probe.crossSpans.length; i++) {
          const span = probe.crossSpans[i];
          if (span.id === primary?.id) continue;
          const s1 = normToViewportScreen(span.p1, transform, pageW, pageH);
          const s2 = normToViewportScreen(span.p2, transform, pageW, pageH);
          const tickColor =
            span.targetKind === 'CAD_WALL'
              ? '#F59E0B'
              : span.targetKind === 'DUCT_OUTER'
                ? '#34D399'
                : '#38BDF8';
          ctx.save();
          ctx.globalAlpha = 0.78;
          ctx.strokeStyle = '#38BDF8';
          ctx.lineWidth = 1.3;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(s2.x, s2.y);
          ctx.stroke();
          ctx.restore();
          drawEndTicksCanvas(ctx, s1.x, s1.y, s2.x, s2.y, tickColor);
          drawCalloutCanvas(
            ctx,
            (s1.x + s2.x) / 2,
            (s1.y + s2.y) / 2,
            [span.formattedText],
            '#38BDF8',
            false,
            0.78
          );
        }
      }

      if (primary) {
        const s1 = normToViewportScreen(primary.p1, transform, pageW, pageH);
        const s2 = normToViewportScreen(primary.p2, transform, pageW, pageH);
        const dx = s2.x - s1.x;
        const dy = s2.y - s1.y;
        const len = Math.hypot(dx, dy) || 1;
        let nx = -dy / len;
        let ny = dx / len;
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }
        const p1TickColor = resolveClearanceTickColor(primary.sourceKind);
        const p2TickColor = resolveClearanceTickColor(primary.targetKind);
        const effLimitMm = primary.minClearanceMm
          ? normalizeMinClearanceMm(primary.minClearanceMm)
          : staticState.minClearanceMm;
        const isVertClash = Boolean(
          primary.isVerticalClash || probe?.crossingCheck?.isVerticalClash
        );
        const vertGapMm = primary.verticalGapMm ?? probe?.crossingCheck?.verticalGapMm;
        const { beamColor, verdictText } = resolveClearanceBeamVisual(
          primary.trueGapMm,
          effLimitMm,
          staticState.language,
          isVertClash,
          vertGapMm
        );
        const srcDisp = primary.sourceLabel || t.clearanceSurfaceNames[primary.sourceKind];
        const tgtDisp = primary.targetLabel || t.clearanceSurfaceNames[primary.targetKind];
        const surfaceSubtitle = `${srcDisp} · ${tgtDisp}${primary.orientation === 'PERP' ? ' · ⊥' : ''}`;

        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = beamColor;
        ctx.globalAlpha = 0.26;
        ctx.lineWidth = 5.5;
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();

        ctx.globalAlpha = 1;
        ctx.lineWidth = 1.9;
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
        ctx.restore();

        drawEndTicksCanvas(ctx, s1.x, s1.y, s2.x, s2.y, beamColor);
        if (primary.orientation === 'PERP' && len > 6) {
          const ux = dx / len;
          const uy = dy / len;
          const px = -uy;
          const py = ux;
          const sz = 7;
          ctx.save();
          ctx.strokeStyle = beamColor;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(s2.x - ux * sz, s2.y - uy * sz);
          ctx.lineTo(s2.x - ux * sz + px * sz, s2.y - uy * sz + py * sz);
          ctx.lineTo(s2.x + px * sz, s2.y + py * sz);
          ctx.stroke();
          ctx.restore();
        }
        drawCircleDot(ctx, s1.x, s1.y, 3.8, p1TickColor, '#0B0F14', 1.2);
        drawCircleDot(ctx, s2.x, s2.y, 3.8, p2TickColor, '#0B0F14', 1.2);
        drawCalloutCanvas(
          ctx,
          (s1.x + s2.x) / 2 + nx * 20,
          (s1.y + s2.y) / 2 + ny * 20,
          [
            verdictText ? `${primary.formattedText} · ${verdictText}` : primary.formattedText,
            surfaceSubtitle,
          ],
          beamColor,
          true,
          0.94
        );
      }

      if (probe?.crossingCheck && probe.crossingCheck.isVerticalClash) {
        const crossS = normToViewportScreen(probe.crossingCheck.p1, transform, pageW, pageH);
        drawRing(ctx, crossS.x, crossS.y, 11, '#FB7185', 1.8, 'rgba(251, 113, 133, 0.22)');
        drawCalloutCanvas(
          ctx,
          crossS.x,
          crossS.y - 22,
          [
            `✕ ${t.clearanceZClashLabel}${
              probe.crossingCheck.verticalGapMm !== undefined
                ? ` (${probe.crossingCheck.verticalGapMm}mm)`
                : ''
            }`,
            `${probe.crossingCheck.fromLabel} ↔ ${probe.crossingCheck.toLabel}`,
          ],
          '#FB7185',
          true,
          0.95
        );
      }

      if (probe) {
        const emitterS = normToViewportScreen(probe.probePoint, transform, pageW, pageH);
        drawCircleDot(ctx, emitterS.x, emitterS.y, 3.2, '#00E5FF', '#0B0F14', 1.1);
      }
    }
  }

  // 6. Magnetic Snap Glyph (active cursor on desktop, touch press-drag aiming, OR dragging any handle)
  if (
    hover.loupeSnapInfo &&
    (isPointerHover || staticState.isDraggingAnyHandle)
  ) {
    drawSnapGlyphCanvas(
      ctx,
      hover.loupeSnapInfo,
      isPointerHover ? hover.activeRawAimNorm : null,
      isPointerHover ? hover.activeTargetNorm : null,
      transform,
      pageW,
      pageH,
      vw,
      vh
    );
  }
}
