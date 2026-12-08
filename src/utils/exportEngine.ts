import { jsPDF } from 'jspdf';
import {
  AppLanguage,
  DuctGaugeGuidelineConfig,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
  Project,
} from '../types/scalemeter';
import type { CustomOrderAccessoryItem } from './hvacProcurementOrder';
import { TRANSLATIONS } from '../i18n/translations';
import {
  computePolygonMetrics,
  computePolylineMetrics,
  formatDistanceLabel,
  formatNumeric,
  getPixelsPerDisplayUnit,
  solveCircularArcFromThreePoints,
} from './geometry';
import { resolveAngleSectorGeometry } from './angleMeasureEngine';
import { LoadedDocument, renderDocumentPage } from './pdfEngine';
import { buildQuantitiesOfflineHtml } from './offlineHtmlExport';
import { exportDocumentToSvg } from './svgExport';

export interface ExportOptions {
  format: 'PDF' | 'PNG' | 'SVG' | 'HTML';
  scope: 'CURRENT' | 'ALL';
  currentPageIndex: number;
  includeScaleBar: boolean;
  includeNotes: boolean;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  hiddenLayerIndices?: number[];
  darkTheme?: boolean;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  minClearanceMm?: number;
  insulationEnabled?: boolean;
  insulationThicknessMm?: number;
  sheetWidthM?: number;
  sheetLengthM?: number;
  calculatorItems?: CustomOrderAccessoryItem[];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawCalloutLabel(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  lines: string[],
  accentColor: string,
  scaleFactor: number
) {
  const fontSize = Math.round(13 * scaleFactor);
  const padX = 9 * scaleFactor;
  const padY = 5 * scaleFactor;
  const lineH = fontSize * 1.32;
  ctx.font = `600 ${fontSize}px "JetBrains Mono", "Cairo", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  let maxW = 0;
  for (const line of lines) {
    maxW = Math.max(maxW, ctx.measureText(line).width);
  }

  const boxW = maxW + padX * 2;
  const boxH = lines.length * lineH + padY * 2;
  const rx = cx - boxW / 2;
  const ry = cy - boxH / 2;

  ctx.save();
  ctx.fillStyle = 'rgba(11, 15, 20, 0.90)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.5 * scaleFactor;
  drawRoundedRect(ctx, rx, ry, boxW, boxH, 5 * scaleFactor);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#F1F5F9';
  lines.forEach((line, idx) => {
    const ly = ry + padY + lineH * (idx + 0.5);
    ctx.fillText(line, cx, ly);
  });
  ctx.restore();
}

function drawEndTicks(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  tickLen: number
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return;
  const nx = -dy / len;
  const ny = dx / len;
  ctx.beginPath();
  ctx.moveTo(x1 - nx * tickLen, y1 - ny * tickLen);
  ctx.lineTo(x1 + nx * tickLen, y1 + ny * tickLen);
  ctx.moveTo(x2 - nx * tickLen, y2 - ny * tickLen);
  ctx.lineTo(x2 + nx * tickLen, y2 + ny * tickLen);
  ctx.stroke();
}

export async function renderAnnotatedPageCanvas(
  doc: LoadedDocument,
  pageIndex: number,
  calibration: PageCalibration | undefined,
  measurements: MeasurementItem[],
  options: ExportOptions
): Promise<HTMLCanvasElement> {
  const rendered = await renderDocumentPage(doc, pageIndex, 2.5);
  const canvas = rendered.canvas;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const W = canvas.width;
  const H = canvas.height;
  const aspect = W / Math.max(1, H);
  const sf = Math.max(1, Math.min(W, H) / 900);
  const t = TRANSLATIONS[options.language];

  // 1. Scale calibration reference line & legend
  if (options.includeScaleBar && calibration) {
    const x1 = calibration.p1.x * W;
    const y1 = calibration.p1.y * H;
    const x2 = calibration.p2.x * W;
    const y2 = calibration.p2.y * H;

    ctx.save();
    ctx.strokeStyle = '#FFB300';
    ctx.lineWidth = 2.6 * sf;
    ctx.setLineDash([8 * sf, 5 * sf]);
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);
    drawEndTicks(ctx, x1, y1, x2, y2, 9 * sf);

    const refUnitShort = t.units[calibration.unit].short;
    drawCalloutLabel(
      ctx,
      (x1 + x2) / 2,
      (y1 + y2) / 2 - 18 * sf,
      [`REF: ${formatNumeric(calibration.realLength)} ${refUnitShort}`],
      '#FFB300',
      sf
    );

    // Top-left scale ratio legend
    const pxPerUnit = getPixelsPerDisplayUnit(calibration, options.displayUnit, H);
    if (pxPerUnit) {
      const dispShort = t.units[options.displayUnit].short;
      const legendText = `ScaleMeter · 1 ${dispShort} = ${pxPerUnit.toFixed(1)} px`;
      ctx.font = `600 ${Math.round(12 * sf)}px "JetBrains Mono", "Cairo", sans-serif`;
      const tw = ctx.measureText(legendText).width;
      const bw = tw + 20 * sf;
      const bh = 28 * sf;
      ctx.fillStyle = 'rgba(11, 15, 20, 0.88)';
      ctx.strokeStyle = '#FFB300';
      ctx.lineWidth = 1.2 * sf;
      drawRoundedRect(ctx, 18 * sf, 18 * sf, bw, bh, 5 * sf);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#FFB300';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(legendText, 28 * sf, 18 * sf + bh / 2);
    }
    ctx.restore();
  }

  // 2. Measurements
  for (const item of measurements) {
    if (item.pageIndex !== pageIndex) continue;

    const strokeW = (item.strokeWidth ?? 2.4) * sf;
    const itemColor = item.color || (item.type === 'AREA' ? '#34D399' : item.type === 'ANGLE' ? '#FB7185' : item.type === 'NOTE' ? '#A78BFA' : '#00E5FF');

    if (item.type === 'AREA' && item.points.length >= 3) {
      ctx.save();
      ctx.beginPath();
      item.points.forEach((p, idx) => {
        const px = p.x * W;
        const py = p.y * H;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = `${itemColor}2E`;
      ctx.fill();
      ctx.strokeStyle = itemColor;
      ctx.lineWidth = strokeW;
      ctx.stroke();

      for (const p of item.points) {
        ctx.beginPath();
        ctx.arc(p.x * W, p.y * H, 4.5 * sf, 0, Math.PI * 2);
        ctx.fillStyle = itemColor;
        ctx.fill();
        ctx.strokeStyle = '#0B0F14';
        ctx.lineWidth = 1.5 * sf;
        ctx.stroke();
      }

      for (let i = 0; i < item.points.length; i++) {
        const a = item.points[i];
        const b = item.points[(i + 1) % item.points.length];
        const seg = formatDistanceLabel(
          a,
          b,
          W,
          H,
          calibration,
          options.displayUnit,
          options.language
        );
        drawCalloutLabel(
          ctx,
          ((a.x + b.x) / 2) * W,
          ((a.y + b.y) / 2) * H,
          [seg.text],
          itemColor,
          sf * 0.85
        );
      }

      const metrics = computePolygonMetrics(
        item.points,
        W,
        H,
        calibration,
        options.displayUnit,
        options.language
      );
      const areaLines = item.label.trim()
        ? [item.label.trim(), metrics.areaText, `P: ${metrics.perimeterText}`]
        : [metrics.areaText, `P: ${metrics.perimeterText}`];
      drawCalloutLabel(
        ctx,
        metrics.centroid.x * W,
        metrics.centroid.y * H,
        areaLines,
        itemColor,
        sf
      );
      ctx.restore();
    } else if (item.type === 'DISTANCE' && item.points.length >= 2) {
      ctx.save();
      ctx.strokeStyle = itemColor;
      ctx.lineWidth = strokeW;
      if (item.clearanceMeta) {
        ctx.setLineDash([6 * sf, 3 * sf]);
      }
      ctx.beginPath();
      const segCurves = item.ductMeta?.segmentCurves;
      ctx.moveTo(item.points[0].x * W, item.points[0].y * H);
      for (let sIdx = 0; sIdx < item.points.length - 1; sIdx++) {
        const pA = item.points[sIdx];
        const pB = item.points[sIdx + 1];
        const curve = segCurves?.find((c) => c.segmentIndex === sIdx && c.kind === 'ELBOW_ARC' && c.apex);
        if (curve?.apex) {
          const samples = solveCircularArcFromThreePoints(pA, curve.apex, pB, aspect).samplePoints(18);
          for (let k = 1; k < samples.length; k++) {
            ctx.lineTo(samples[k].x * W, samples[k].y * H);
          }
        } else {
          ctx.lineTo(pB.x * W, pB.y * H);
        }
      }
      ctx.stroke();
      if (item.clearanceMeta) {
        ctx.setLineDash([]);
      }

      // End ticks at start and end legs
      const firstA = item.points[0];
      const firstB = item.points[1];
      drawEndTicks(ctx, firstA.x * W, firstA.y * H, firstB.x * W, firstB.y * H, 8 * sf);
      if (item.points.length > 2) {
        const lastA = item.points[item.points.length - 2];
        const lastB = item.points[item.points.length - 1];
        drawEndTicks(ctx, lastA.x * W, lastA.y * H, lastB.x * W, lastB.y * H, 8 * sf);
      }

      for (const pt of item.points) {
        ctx.beginPath();
        ctx.arc(pt.x * W, pt.y * H, 4.2 * sf, 0, Math.PI * 2);
        ctx.fillStyle = itemColor;
        ctx.fill();
      }

      const polyMetrics = computePolylineMetrics(
        item.points,
        W,
        H,
        calibration,
        options.displayUnit,
        options.language,
        segCurves
      );

      if (item.points.length === 2) {
        const hasCurve = Boolean(segCurves?.some((c) => c.kind === 'ELBOW_ARC' && c.apex));
        const x1 = item.points[0].x * W;
        const y1 = item.points[0].y * H;
        const x2 = item.points[1].x * W;
        const y2 = item.points[1].y * H;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const segLen = Math.hypot(dx, dy) || 1;
        let nx = -dy / segLen;
        let ny = dx / segLen;
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }
        const anchorX = hasCurve ? polyMetrics.labelAnchor.x * W : (x1 + x2) / 2;
        const anchorY = hasCurve ? polyMetrics.labelAnchor.y * H : (y1 + y2) / 2;
        const distLines = item.label.trim() ? [item.label.trim(), polyMetrics.text] : [polyMetrics.text];
        drawCalloutLabel(
          ctx,
          anchorX + nx * 18 * sf,
          anchorY + ny * 18 * sf,
          distLines,
          itemColor,
          sf
        );
      } else {
        for (const seg of polyMetrics.segmentDistances) {
          drawCalloutLabel(
            ctx,
            seg.mid.x * W,
            seg.mid.y * H,
            [seg.text],
            itemColor,
            sf * 0.82
          );
        }
        const totalLines = item.label.trim()
          ? [item.label.trim(), `Σ ${polyMetrics.text}`]
          : [`Σ ${polyMetrics.text}`];
        drawCalloutLabel(
          ctx,
          polyMetrics.labelAnchor.x * W,
          polyMetrics.labelAnchor.y * H - 18 * sf,
          totalLines,
          itemColor,
          sf
        );
      }
      ctx.restore();
    } else if (item.type === 'ANGLE' && item.points.length >= 3) {
      const [p1, vertex, p2] = item.points;
      const angGeo = resolveAngleSectorGeometry(p1, vertex, p2, aspect, item.angleMeta);
      const r1 = angGeo.effectiveRay1;
      const r2 = angGeo.effectiveRay2;
      const rx1 = r1.x * W;
      const ry1 = r1.y * H;
      const vx = vertex.x * W;
      const vy = vertex.y * H;
      const rx2 = r2.x * W;
      const ry2 = r2.y * H;

      ctx.save();
      if (angGeo.spanMode === 'SUPPLEMENT') {
        ctx.save();
        ctx.strokeStyle = itemColor;
        ctx.lineWidth = Math.max(1, strokeW * 0.75);
        ctx.setLineDash([4 * sf, 4 * sf]);
        ctx.beginPath();
        ctx.moveTo(p1.x * W, p1.y * H);
        ctx.lineTo(vx, vy);
        ctx.stroke();
        ctx.restore();
      }
      ctx.strokeStyle = itemColor;
      ctx.lineWidth = strokeW;
      ctx.beginPath();
      ctx.moveTo(rx1, ry1);
      ctx.lineTo(vx, vy);
      ctx.lineTo(rx2, ry2);
      ctx.stroke();

      const r = Math.min(
        38 * sf,
        Math.hypot(rx1 - vx, ry1 - vy) * 0.45,
        Math.hypot(rx2 - vx, ry2 - vy) * 0.45
      );
      if (r > 6) {
        const endA = angGeo.startAngleRad + angGeo.sweepAngleRad;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.arc(vx, vy, r, angGeo.startAngleRad, endA, angGeo.canvasAnticlockwise);
        ctx.closePath();
        ctx.fillStyle = `${itemColor}36`;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(vx, vy, r, angGeo.startAngleRad, endA, angGeo.canvasAnticlockwise);
        ctx.strokeStyle = itemColor;
        ctx.lineWidth = 2 * sf;
        ctx.stroke();
      }

      const labelDist = Math.max(48 * sf, r + 24 * sf);
      const calloutLines = item.label.trim()
        ? [item.label.trim(), angGeo.formattedSummary]
        : [angGeo.formattedSummary];
      drawCalloutLabel(
        ctx,
        vx + Math.cos(angGeo.midAngleRad) * labelDist,
        vy + Math.sin(angGeo.midAngleRad) * labelDist,
        calloutLines,
        itemColor,
        sf
      );
      ctx.restore();
    } else if (options.includeNotes && item.type === 'NOTE' && item.points.length >= 1) {
      const px = item.points[0].x * W;
      const py = item.points[0].y * H;
      ctx.save();
      ctx.beginPath();
      ctx.arc(px, py, 6 * sf, 0, Math.PI * 2);
      ctx.fillStyle = itemColor;
      ctx.fill();
      ctx.strokeStyle = '#0B0F14';
      ctx.lineWidth = 2 * sf;
      ctx.stroke();

      const noteText = item.label.trim() || t.typeNames.NOTE;
      drawCalloutLabel(ctx, px, py - 24 * sf, [noteText], itemColor, sf);
      ctx.restore();
    }
  }

  return canvas;
}

export async function buildExportFile(
  project: Project,
  doc: LoadedDocument,
  calibrations: Record<number, PageCalibration | undefined>,
  measurements: MeasurementItem[],
  options: ExportOptions
): Promise<{ blob: Blob; filename: string; mimeType: string }> {
  const safeBase = project.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'ScaleMeter';

  if (options.format === 'HTML') {
    const pageDimensions: Record<number, { width: number; height: number }> = {};
    for (let i = 0; i < doc.pageCount; i++) {
      const cal = calibrations[i];
      if (cal?.pageWidthPx && cal?.pageHeightPx) {
        pageDimensions[i] = { width: cal.pageWidthPx, height: cal.pageHeightPx };
      }
    }
    const { htmlContent, filename } = buildQuantitiesOfflineHtml({
      project,
      measurements,
      calibrations,
      pageDimensions,
      displayUnit: options.displayUnit,
      language: options.language,
      scopePageIndex: options.scope === 'CURRENT' ? options.currentPageIndex : undefined,
      gaugeGuideline: options.gaugeGuideline,
      minClearanceMm: options.minClearanceMm,
      insulationEnabled: options.insulationEnabled,
      insulationThicknessMm: options.insulationThicknessMm,
      sheetWidthM: options.sheetWidthM,
      sheetLengthM: options.sheetLengthM,
      calculatorItems: options.calculatorItems,
    });
    const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
    return {
      blob,
      filename,
      mimeType: 'text/html',
    };
  }

  if (options.format === 'SVG') {
    const hiddenSet =
      options.hiddenLayerIndices && options.hiddenLayerIndices.length > 0
        ? new Set<number>(options.hiddenLayerIndices)
        : undefined;
    const svgText = await exportDocumentToSvg(
      doc,
      options.currentPageIndex,
      calibrations[options.currentPageIndex],
      measurements,
      {
        hiddenLayerIndices: hiddenSet,
        includeScaleBar: options.includeScaleBar,
        includeNotes: options.includeNotes,
        displayUnit: options.displayUnit,
        language: options.language,
        darkTheme: options.darkTheme,
      }
    );
    const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const pageSuffix = doc.pageCount > 1 ? `_p${options.currentPageIndex + 1}` : '';
    return {
      blob,
      filename: `${safeBase}${pageSuffix}_cad.svg`,
      mimeType: 'image/svg+xml',
    };
  }

  if (options.format === 'PNG') {
    const canvas = await renderAnnotatedPageCanvas(
      doc,
      options.currentPageIndex,
      calibrations[options.currentPageIndex],
      measurements,
      options
    );
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encode failed'))), 'image/png');
    });
    const pageSuffix = doc.pageCount > 1 ? `_p${options.currentPageIndex + 1}` : '';
    return {
      blob,
      filename: `${safeBase}${pageSuffix}_annotated.png`,
      mimeType: 'image/png',
    };
  }

  // Annotated PDF export (current page or all pages)
  const pageIndices =
    options.scope === 'ALL'
      ? Array.from({ length: doc.pageCount }, (_, i) => i)
      : [options.currentPageIndex];

  let pdf: jsPDF | null = null;

  for (let idx = 0; idx < pageIndices.length; idx++) {
    const pIdx = pageIndices[idx];
    const canvas = await renderAnnotatedPageCanvas(
      doc,
      pIdx,
      calibrations[pIdx],
      measurements,
      options
    );
    const orientation = canvas.width >= canvas.height ? 'landscape' : 'portrait';
    if (!pdf) {
      pdf = new jsPDF({
        orientation,
        unit: 'px',
        format: [canvas.width, canvas.height],
        hotfixes: ['px_scaling'],
      });
    } else {
      pdf.addPage([canvas.width, canvas.height], orientation);
    }

    const imgData = canvas.toDataURL('image/jpeg', 0.92);
    pdf.addImage(imgData, 'JPEG', 0, 0, canvas.width, canvas.height);
  }

  if (!pdf) throw new Error('No pages rendered for PDF export');
  const blob = pdf.output('blob');
  return {
    blob,
    filename: `${safeBase}_annotated.pdf`,
    mimeType: 'application/pdf',
  };
}

export {
  triggerBlobDownload,
  sanitizeShareFilename,
  inferShareMimeType,
  canUseWebShare,
  buildSharePayload,
  shareOrDownloadFile,
} from './exportShare';
export type { ShareNavigatorLike } from './exportShare';


