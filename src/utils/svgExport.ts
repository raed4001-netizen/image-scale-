import {
  AppLanguage,
  CadGpuBlockInstances,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
} from '../types/scalemeter';
import type { LoadedDocument } from './pdfEngine';
import { TRANSLATIONS } from '../i18n/translations';
import {
  DwgScene,
  DwgTextPrimitive,
  getDwgLayoutScene,
} from './dwgEngine';
import {
  buildDoubleWallDuctSvgData,
  buildSvgPathWithCurves,
  computeArcFromThreePoints,
  computeCurveMeasurementMetrics,
  computePolygonMetrics,
  computePolylineMetrics,
  formatDistanceLabel,
  formatNumeric,
  getPixelsPerDisplayUnit,
} from './geometry';
import {
  resolveDoubleWallSegmentStartWidths,
  resolveDoubleWallSegmentStartWidthsFromMeta,
} from './ductSnapAndReducer';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import { buildGeneralMeasureGraphicSvgData } from './generalMeasureGraphicsEngine';
import { resolveAngleSectorGeometry } from './angleMeasureEngine';
import { buildShxTextVectorStrokes } from './shxFontRegistry';
import { transformCadHexForTheme } from './webglCadRenderer';

export interface SvgExportOptions {
  hiddenLayerIndices?: ReadonlySet<number>;
  includeScaleBar: boolean;
  includeNotes: boolean;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  darkTheme?: boolean;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmt(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return Number(n.toFixed(2)).toString();
}

function rgbaBytesToHex(r: number, g: number, b: number): string {
  return `#${((1 << 24) | ((r & 255) << 16) | ((g & 255) << 8) | (b & 255)).toString(16).slice(1)}`;
}

function resolveSvgDashArray(
  dashCycleNorm: number,
  dashRatio: number,
  maxDimPx: number
): string | null {
  if (!Number.isFinite(dashCycleNorm) || dashCycleNorm <= 1e-5) return null;
  const cyc = Math.max(5, Math.min(96, dashCycleNorm * maxDimPx));
  if (dashRatio < 0) {
    const d1 = cyc * Math.min(0.68, Math.max(0.35, -dashRatio));
    const g1 = cyc * 0.14;
    const dot = cyc * 0.12;
    const g2 = Math.max(2, cyc * 0.14);
    return `${fmt(d1)} ${fmt(g1)} ${fmt(dot)} ${fmt(g2)}`;
  }
  if (dashRatio > 0 && dashRatio < 0.995) {
    return `${fmt(cyc * dashRatio)} ${fmt(cyc * (1 - dashRatio))}`;
  }
  return null;
}

function resolveThemeColor(hex: string, darkTheme: boolean, cache: Map<string, string>): string {
  if (!darkTheme) return hex;
  let mapped = cache.get(hex);
  if (!mapped) {
    mapped = transformCadHexForTheme(hex, true);
    cache.set(hex, mapped);
  }
  return mapped;
}

function buildShxGlyphSvgPath(
  prim: DwgTextPrimitive,
  svgX: number,
  svgY: number,
  fontPx: number
): string | null {
  if (!prim.fontName || !prim.text) return null;
  const wf = prim.widthFactor && prim.widthFactor > 0.05 ? prim.widthFactor : 1;
  const strokes = buildShxTextVectorStrokes(prim.text, prim.fontName, fontPx, wf);
  if (!strokes) return null;

  let alignOffX = 0;
  if (prim.align === 'center') alignOffX = -strokes.totalWidth * 0.5;
  else if (prim.align === 'right') alignOffX = -strokes.totalWidth;

  let alignOffY = 0;
  if (prim.baseline === 'top') alignOffY = strokes.height;
  else if (prim.baseline === 'middle') alignOffY = strokes.height * 0.45;

  const rotDeg = Math.abs(prim.rotation) > 1e-4 ? (-prim.rotation * 180) / Math.PI : 0;
  const cos = rotDeg ? Math.cos(-prim.rotation) : 1;
  const sin = rotDeg ? Math.sin(-prim.rotation) : 0;

  let d = '';
  for (const poly of strokes.polylines) {
    if (poly.length < 2) continue;
    for (let k = 0; k < poly.length; k++) {
      const lx = alignOffX + poly[k].x;
      const ly = alignOffY - poly[k].y;
      const gx = svgX + (cos * lx - sin * ly);
      const gy = svgY + (sin * lx + cos * ly);
      d += `${k === 0 ? 'M' : 'L'}${fmt(gx)} ${fmt(gy)} `;
    }
  }
  return d.trim() || null;
}

function buildDwgLayerSvgGroups(
  scene: DwgScene,
  W: number,
  H: number,
  options: SvgExportOptions
): { defsXml: string; layersXml: string } {
  const darkTheme = Boolean(options.darkTheme);
  const hidden = options.hiddenLayerIndices;
  const colorCache = new Map<string, string>();
  const maxDimPx = Math.max(W, H);
  const baseStrokeW = Math.max(0.75, Math.min(1.6, Math.min(W, H) / 1300));

  const layerNames = new Map<number, string>();
  for (const l of scene.layers ?? []) {
    layerNames.set(l.index, l.name);
  }

  // Per-layer chunk accumulators
  const layerBuckets = new Map<number, string[]>();
  const pushToLayer = (layerIdx: number, fragment: string) => {
    let arr = layerBuckets.get(layerIdx);
    if (!arr) {
      arr = [];
      layerBuckets.set(layerIdx, arr);
    }
    arr.push(fragment);
  };

  // 1. GPU Fill Triangles batched by (layerIdx, color, alpha)
  const fillTriCount = Math.floor(scene.gpuFillVertexCount / 3);
  if (fillTriCount > 0) {
    const batches = new Map<string, { layerIdx: number; color: string; alpha: number; paths: string[] }>();
    for (let t = 0; t < fillTriCount; t++) {
      const layerIdx = scene.gpuFillLayers ? scene.gpuFillLayers[t] : 0;
      if (hidden?.has(layerIdx)) continue;
      const pOff = t * 6;
      const cOff = t * 12;
      const hex = resolveThemeColor(
        rgbaBytesToHex(scene.gpuFillColors[cOff], scene.gpuFillColors[cOff + 1], scene.gpuFillColors[cOff + 2]),
        darkTheme,
        colorCache
      );
      const alpha = Number((scene.gpuFillColors[cOff + 3] / 255).toFixed(2));
      const key = `${layerIdx}|${hex}|${alpha}`;
      let b = batches.get(key);
      if (!b) {
        b = { layerIdx, color: hex, alpha, paths: [] };
        batches.set(key, b);
      }
      b.paths.push(
        `M${fmt(scene.gpuFillCoords[pOff] * W)} ${fmt(scene.gpuFillCoords[pOff + 1] * H)}L${fmt(scene.gpuFillCoords[pOff + 2] * W)} ${fmt(scene.gpuFillCoords[pOff + 3] * H)}L${fmt(scene.gpuFillCoords[pOff + 4] * W)} ${fmt(scene.gpuFillCoords[pOff + 5] * H)}Z`
      );
    }
    for (const batch of batches.values()) {
      pushToLayer(
        batch.layerIdx,
        `<path d="${batch.paths.join('')}" fill="${batch.color}" fill-opacity="${batch.alpha}" stroke="none"/>`
      );
    }
  }

  // 2. GPU Line Segments batched by (layerIdx, color, dashKey) for compact, fast-loading SVG
  const lineSegCount = Math.floor(scene.gpuLineVertexCount / 2);
  if (lineSegCount > 0) {
    const lineBatches = new Map<
      string,
      { layerIdx: number; color: string; dashArray: string | null; parts: string[] }
    >();
    const dashes = scene.gpuLineDashes;
    const layers = scene.gpuLineLayers;
    for (let s = 0; s < lineSegCount; s++) {
      const layerIdx = layers ? layers[s] : 0;
      if (hidden?.has(layerIdx)) continue;
      const pOff = s * 4;
      const x1 = scene.gpuLineCoords[pOff] * W;
      const y1 = scene.gpuLineCoords[pOff + 1] * H;
      const x2 = scene.gpuLineCoords[pOff + 2] * W;
      const y2 = scene.gpuLineCoords[pOff + 3] * H;
      if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
        continue;
      }
      const cOff = s * 8;
      const hex = resolveThemeColor(
        rgbaBytesToHex(scene.gpuLineColors[cOff], scene.gpuLineColors[cOff + 1], scene.gpuLineColors[cOff + 2]),
        darkTheme,
        colorCache
      );
      const dashCycle = dashes && dashes.length > s * 2 + 1 ? dashes[s * 2] : 0;
      const dashRatio = dashes && dashes.length > s * 2 + 1 ? dashes[s * 2 + 1] : 1;
      const dashArray = resolveSvgDashArray(dashCycle, dashRatio, maxDimPx);
      const key = `${layerIdx}|${hex}|${dashArray ?? ''}`;
      let b = lineBatches.get(key);
      if (!b) {
        b = { layerIdx, color: hex, dashArray, parts: [] };
        lineBatches.set(key, b);
      }
      b.parts.push(`M${fmt(x1)} ${fmt(y1)}L${fmt(x2)} ${fmt(y2)}`);
    }
    for (const batch of lineBatches.values()) {
      const dashAttr = batch.dashArray ? ` stroke-dasharray="${batch.dashArray}"` : '';
      pushToLayer(
        batch.layerIdx,
        `<path d="${batch.parts.join('')}" fill="none" stroke="${batch.color}" stroke-width="${fmt(baseStrokeW)}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`
      );
    }
  }

  // 3. Hardware Block Instancing -> Semantic SVG <defs> templates + <use transform="matrix(...)"/>
  const defsParts: string[] = [];
  const blk: CadGpuBlockInstances | undefined = scene.blockInstances;
  if (blk && blk.instanceCount > 0 && blk.templates.length > 0) {
    // Track which templates are actually referenced with override vs native colors
    const usedNativeTemplates = new Set<number>();
    const usedOverrideTemplates = new Set<number>();
    for (let i = 0; i < blk.instanceCount; i++) {
      const layerIdx = blk.instanceLayerIdx[i] ?? 0;
      if (hidden?.has(layerIdx)) continue;
      const tmplIdx = blk.instanceTemplateIdx[i];
      if (tmplIdx >= blk.templates.length) continue;
      if (blk.instanceColors[i * 4 + 3] > 0) {
        usedOverrideTemplates.add(tmplIdx);
      } else {
        usedNativeTemplates.add(tmplIdx);
      }
    }

    const emitTemplateSymbol = (tmplIdx: number, inheritStroke: boolean) => {
      const tmpl = blk.templates[tmplIdx];
      if (!tmpl) return;
      const id = inheritStroke ? `blk_${tmplIdx}_ovr` : `blk_${tmplIdx}`;
      const inner: string[] = [];

      // Template fills
      if (tmpl.fillTriCount > 0) {
        const fillBatches = new Map<string, string[]>();
        const endTri = tmpl.fillStartTri + tmpl.fillTriCount;
        for (let t = tmpl.fillStartTri; t < endTri; t++) {
          const pOff = t * 6;
          const cOff = t * 12;
          const color = inheritStroke
            ? 'currentColor'
            : resolveThemeColor(
                rgbaBytesToHex(
                  blk.templateFillColors[cOff],
                  blk.templateFillColors[cOff + 1],
                  blk.templateFillColors[cOff + 2]
                ),
                darkTheme,
                colorCache
              );
          let arr = fillBatches.get(color);
          if (!arr) {
            arr = [];
            fillBatches.set(color, arr);
          }
          arr.push(
            `M${fmt(blk.templateFillCoords[pOff])} ${fmt(blk.templateFillCoords[pOff + 1])}L${fmt(blk.templateFillCoords[pOff + 2])} ${fmt(blk.templateFillCoords[pOff + 3])}L${fmt(blk.templateFillCoords[pOff + 4])} ${fmt(blk.templateFillCoords[pOff + 5])}Z`
          );
        }
        for (const [col, parts] of fillBatches.entries()) {
          inner.push(`<path d="${parts.join('')}" fill="${col}" fill-opacity="0.55" stroke="none"/>`);
        }
      }

      // Template lines
      if (tmpl.lineSegCount > 0) {
        const lineBatches = new Map<string, string[]>();
        const endSeg = tmpl.lineStartSeg + tmpl.lineSegCount;
        for (let s = tmpl.lineStartSeg; s < endSeg; s++) {
          const pOff = s * 4;
          const cOff = s * 8;
          const color = inheritStroke
            ? 'currentColor'
            : resolveThemeColor(
                rgbaBytesToHex(
                  blk.templateLineColors[cOff],
                  blk.templateLineColors[cOff + 1],
                  blk.templateLineColors[cOff + 2]
                ),
                darkTheme,
                colorCache
              );
          let arr = lineBatches.get(color);
          if (!arr) {
            arr = [];
            lineBatches.set(color, arr);
          }
          arr.push(
            `M${fmt(blk.templateLineCoords[pOff])} ${fmt(blk.templateLineCoords[pOff + 1])}L${fmt(blk.templateLineCoords[pOff + 2])} ${fmt(blk.templateLineCoords[pOff + 3])}`
          );
        }
        for (const [col, parts] of lineBatches.entries()) {
          inner.push(
            `<path d="${parts.join('')}" fill="none" stroke="${col}" stroke-width="${fmt(baseStrokeW)}" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>`
          );
        }
      }

      if (inner.length > 0) {
        defsParts.push(`<g id="${id}" data-block="${escapeXml(tmpl.name)}">${inner.join('')}</g>`);
      }
    };

    for (const tid of usedNativeTemplates) emitTemplateSymbol(tid, false);
    for (const tid of usedOverrideTemplates) emitTemplateSymbol(tid, true);

    for (let i = 0; i < blk.instanceCount; i++) {
      const layerIdx = blk.instanceLayerIdx[i] ?? 0;
      if (hidden?.has(layerIdx)) continue;
      const tmplIdx = blk.instanceTemplateIdx[i];
      const tmpl = blk.templates[tmplIdx];
      if (!tmpl) continue;

      const mOff = i * 6;
      const a = blk.instanceMatrices[mOff] * W;
      const b = blk.instanceMatrices[mOff + 1] * H;
      const c = blk.instanceMatrices[mOff + 2] * W;
      const d = blk.instanceMatrices[mOff + 3] * H;
      const tx = blk.instanceMatrices[mOff + 4] * W;
      const ty = blk.instanceMatrices[mOff + 5] * H;

      const icOff = i * 4;
      const hasOvr = blk.instanceColors[icOff + 3] > 0;
      const refId = hasOvr ? `#blk_${tmplIdx}_ovr` : `#blk_${tmplIdx}`;
      const colAttr = hasOvr
        ? ` color="${resolveThemeColor(
            rgbaBytesToHex(blk.instanceColors[icOff], blk.instanceColors[icOff + 1], blk.instanceColors[icOff + 2]),
            darkTheme,
            colorCache
          )}"`
        : '';
      pushToLayer(
        layerIdx,
        `<use href="${refId}" transform="matrix(${a.toFixed(4)} ${b.toFixed(4)} ${c.toFixed(4)} ${d.toFixed(4)} ${fmt(tx)} ${fmt(ty)})"${colAttr}/>`
      );
    }
  }

  // 4. Text primitives (SHX vector glyph <path> when registered, else semantic <text>)
  const pb = scene.paddedBounds;
  const scaleX = W / Math.max(1e-9, pb.width);
  const scaleY = H / Math.max(1e-9, pb.height);
  const textList =
    scene.texts ??
    (scene.primitives.filter((p): p is DwgTextPrimitive => p.kind === 'TEXT'));

  for (let i = 0; i < textList.length; i++) {
    const prim = textList[i];
    const layerIdx = prim.layerIndex ?? 0;
    if (hidden?.has(layerIdx)) continue;
    if (!prim.text.trim()) continue;
    const svgX = (prim.x - pb.minX) * scaleX;
    const svgY = (pb.maxY - prim.y) * scaleY;
    const fontPx = Math.max(2, prim.height * scaleY);
    const col = resolveThemeColor(prim.color, darkTheme, colorCache);

    const shxPath = buildShxGlyphSvgPath(prim, svgX, svgY, fontPx);
    if (shxPath) {
      const strokeW = Math.max(0.55, Math.min(2.2, fontPx * 0.08));
      pushToLayer(
        layerIdx,
        `<path d="${shxPath}" fill="none" stroke="${col}" stroke-width="${fmt(strokeW)}" stroke-linecap="round" stroke-linejoin="round"/>`
      );
      continue;
    }

    const anchor = prim.align === 'center' ? 'middle' : prim.align === 'right' ? 'end' : 'start';
    const domBase =
      prim.baseline === 'top'
        ? 'hanging'
        : prim.baseline === 'middle'
          ? 'central'
          : prim.baseline === 'bottom'
            ? 'text-after-edge'
            : 'alphabetic';
    const rotDeg = Math.abs(prim.rotation) > 1e-4 ? (-prim.rotation * 180) / Math.PI : 0;
    const transformAttr =
      Math.abs(rotDeg) > 0.05 ? ` transform="rotate(${fmt(rotDeg)} ${fmt(svgX)} ${fmt(svgY)})"` : '';
    pushToLayer(
      layerIdx,
      `<text x="${fmt(svgX)}" y="${fmt(svgY)}" fill="${col}" font-family="JetBrains Mono, Cairo, Plus Jakarta Sans, sans-serif" font-size="${fmt(fontPx)}" text-anchor="${anchor}" dominant-baseline="${domBase}"${transformAttr}>${escapeXml(prim.text)}</text>`
    );
  }

  // Assemble semantic layer groups
  const sortedLayerIds = Array.from(layerBuckets.keys()).sort((a, b) => a - b);
  const layerXmlParts: string[] = [];
  for (const lid of sortedLayerIds) {
    const items = layerBuckets.get(lid);
    if (!items || items.length === 0) continue;
    const layerName = layerNames.get(lid) ?? (lid === 0 ? '0' : `Layer_${lid}`);
    layerXmlParts.push(
      `<g data-layer="${escapeXml(layerName)}" data-layer-index="${lid}">\n${items.join('\n')}\n</g>`
    );
  }

  return {
    defsXml: defsParts.length > 0 ? `<defs>\n${defsParts.join('\n')}\n</defs>` : '',
    layersXml: layerXmlParts.join('\n'),
  };
}

function svgCalloutLabel(
  cx: number,
  cy: number,
  lines: string[],
  accentColor: string,
  sf: number
): string {
  const fontSize = Math.round(12 * sf);
  const lineH = fontSize * 1.32;
  const maxLen = lines.reduce((m, l) => Math.max(m, l.length), 0);
  const boxW = Math.max(44 * sf, maxLen * fontSize * 0.62 + 16 * sf);
  const boxH = lines.length * lineH + 10 * sf;
  const rx = cx - boxW / 2;
  const ry = cy - boxH / 2;
  const texts = lines
    .map(
      (line, idx) =>
        `<text x="${fmt(cx)}" y="${fmt(ry + 5 * sf + lineH * (idx + 0.5))}" fill="#F1F5F9" font-family="JetBrains Mono, Cairo, sans-serif" font-size="${fontSize}" font-weight="600" text-anchor="middle" dominant-baseline="central">${escapeXml(line)}</text>`
    )
    .join('');
  return `<g><rect x="${fmt(rx)}" y="${fmt(ry)}" width="${fmt(boxW)}" height="${fmt(boxH)}" rx="${fmt(4 * sf)}" fill="rgba(11,15,20,0.9)" stroke="${accentColor}" stroke-width="${fmt(1.3 * sf)}"/>${texts}</g>`;
}

export function buildMeasurementsSvgOverlay(
  W: number,
  H: number,
  pageIndex: number,
  calibration: PageCalibration | undefined,
  measurements: MeasurementItem[],
  options: SvgExportOptions
): string {
  const sf = Math.max(0.85, Math.min(W, H) / 950);
  const aspect = W / Math.max(1, H);
  const t = TRANSLATIONS[options.language];
  const parts: string[] = [];

  if (options.includeScaleBar && calibration) {
    const x1 = calibration.p1.x * W;
    const y1 = calibration.p1.y * H;
    const x2 = calibration.p2.x * W;
    const y2 = calibration.p2.y * H;
    const refUnitShort = t.units[calibration.unit].short;
    parts.push(
      `<line x1="${fmt(x1)}" y1="${fmt(y1)}" x2="${fmt(x2)}" y2="${fmt(y2)}" stroke="#FFB300" stroke-width="${fmt(2.2 * sf)}" stroke-dasharray="${fmt(7 * sf)} ${fmt(4 * sf)}"/>`
    );
    parts.push(
      svgCalloutLabel(
        (x1 + x2) / 2,
        (y1 + y2) / 2 - 16 * sf,
        [`REF: ${formatNumeric(calibration.realLength)} ${refUnitShort}`],
        '#FFB300',
        sf
      )
    );
    const pxPerUnit = getPixelsPerDisplayUnit(calibration, options.displayUnit, H);
    if (pxPerUnit) {
      const dispShort = t.units[options.displayUnit].short;
      const legendText = `ScaleMeter · 1 ${dispShort} = ${pxPerUnit.toFixed(1)} px`;
      const bw = legendText.length * 7.2 * sf + 20 * sf;
      parts.push(
        `<g><rect x="${fmt(16 * sf)}" y="${fmt(16 * sf)}" width="${fmt(bw)}" height="${fmt(26 * sf)}" rx="${fmt(5 * sf)}" fill="rgba(11,15,20,0.9)" stroke="#FFB300" stroke-width="${fmt(1.1 * sf)}"/><text x="${fmt(26 * sf)}" y="${fmt(29 * sf)}" fill="#FFB300" font-family="JetBrains Mono, Cairo, sans-serif" font-size="${fmt(11.5 * sf)}" font-weight="600" dominant-baseline="central">${escapeXml(legendText)}</text></g>`
      );
    }
  }

  for (const item of measurements) {
    if (item.pageIndex !== pageIndex) continue;
    const strokeW = (item.strokeWidth ?? 2.2) * sf;
    const color =
      item.color ||
      (item.type === 'AREA'
        ? '#34D399'
        : item.type === 'ANGLE'
          ? '#FB7185'
          : item.type === 'NOTE'
            ? '#A78BFA'
            : '#00E5FF');

    if (item.type === 'AREA' && item.points.length >= 3) {
      const ptsAttr = item.points.map((p) => `${fmt(p.x * W)},${fmt(p.y * H)}`).join(' ');
      parts.push(
        `<polygon points="${ptsAttr}" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-width="${fmt(strokeW)}" stroke-linejoin="round"/>`
      );
      const metrics = computePolygonMetrics(
        item.points,
        W,
        H,
        calibration,
        options.displayUnit,
        options.language
      );
      const lines = item.label.trim()
        ? [item.label.trim(), metrics.areaText, `P: ${metrics.perimeterText}`]
        : [metrics.areaText, `P: ${metrics.perimeterText}`];
      parts.push(svgCalloutLabel(metrics.centroid.x * W, metrics.centroid.y * H, lines, color, sf));
    } else if (item.type === 'DISTANCE' && item.points.length >= 2) {
      const itemCurves = item.ductMeta?.segmentCurves ?? item.segmentCurves;
      const hasCurve = Boolean(itemCurves?.some((c) => c.kind === 'ELBOW_ARC' && c.apex));
      const generalGraphics =
        !item.ductMeta && !item.clearanceMeta
          ? buildGeneralMeasureGraphicSvgData({
              item,
              pageWidthPx: W,
              pageHeightPx: H,
              calibration,
              displayUnit: options.displayUnit,
              language: options.language,
              dimUnit: options.displayUnit === 'cm' ? 'cm' : 'mm',
            })
          : null;
      const ductSectionsRes = item.ductMeta
        ? resolveRunSectionsWithElevations(item.points, item.ductMeta, calibration, aspect)
        : null;
      const ductFallbackW =
        item.ductMeta?.shape === 'ROUND' || item.ductMeta?.shape === 'FLEX'
          ? item.ductMeta?.diameterMm ?? item.ductMeta?.widthMm
          : item.ductMeta?.widthMm ?? item.ductMeta?.diameterMm;
      const ductSegWidths = item.ductMeta
        ? ductSectionsRes?.sections && ductSectionsRes.sections.length > 0
          ? resolveDoubleWallSegmentStartWidths(ductSectionsRes.sections, itemCurves, ductFallbackW)
          : resolveDoubleWallSegmentStartWidthsFromMeta(Math.max(0, item.points.length - 1), item.ductMeta)
        : undefined;
      const doubleWallData = item.ductMeta
        ? buildDoubleWallDuctSvgData(
            item.points,
            itemCurves,
            item.ductMeta.widthMm,
            item.ductMeta.diameterMm,
            item.ductMeta.shape,
            calibration,
            W,
            H,
            ductSegWidths
          )
        : generalGraphics?.doubleWall ?? null;

      if (doubleWallData) {
        parts.push(
          `<g data-testid="svg-export-double-wall">`,
          `<path d="${doubleWallData.casingPolygonPath}" fill="${color}" fill-opacity="0.14" stroke="none"/>`,
          `<path d="${doubleWallData.leftWallPath}" fill="none" stroke="${color}" stroke-opacity="0.82" stroke-width="${fmt(Math.max(1.1 * sf, strokeW * 0.72))}" stroke-linejoin="round" stroke-linecap="round"/>`,
          `<path d="${doubleWallData.rightWallPath}" fill="none" stroke="${color}" stroke-opacity="0.82" stroke-width="${fmt(Math.max(1.1 * sf, strokeW * 0.72))}" stroke-linejoin="round" stroke-linecap="round"/>`,
          `</g>`
        );
      }
      if (generalGraphics) {
        for (const rz of generalGraphics.reducerZones) {
          parts.push(
            `<line x1="${fmt(rz.collarStartA.x)}" y1="${fmt(rz.collarStartA.y)}" x2="${fmt(rz.collarStartB.x)}" y2="${fmt(rz.collarStartB.y)}" stroke="#F59E0B" stroke-width="${fmt(Math.max(1.5 * sf, strokeW * 0.85))}" stroke-linecap="round"/>`,
            `<line x1="${fmt(rz.collarEndA.x)}" y1="${fmt(rz.collarEndA.y)}" x2="${fmt(rz.collarEndB.x)}" y2="${fmt(rz.collarEndB.y)}" stroke="#F59E0B" stroke-width="${fmt(Math.max(1.5 * sf, strokeW * 0.85))}" stroke-linecap="round"/>`,
            svgCalloutLabel(rz.badgeAnchorPx.x, rz.badgeAnchorPx.y, [rz.label], '#F59E0B', sf * 0.8)
          );
        }
        for (const oz of generalGraphics.offsetZones) {
          parts.push(
            `<path d="${oz.jogPathD}" fill="none" stroke="#A78BFA" stroke-width="${fmt(Math.max(1.8 * sf, strokeW * 0.9))}" stroke-linecap="round" stroke-linejoin="round"/>`,
            `<path d="${oz.arrowPathD}" fill="none" stroke="#A78BFA" stroke-width="${fmt(Math.max(1.5 * sf, strokeW * 0.78))}" stroke-linecap="round" stroke-linejoin="round"/>`,
            svgCalloutLabel(oz.badgeAnchorPx.x, oz.badgeAnchorPx.y, [oz.label], '#A78BFA', sf * 0.8)
          );
        }
      }

      if (hasCurve) {
        const dPath = buildSvgPathWithCurves(item.points, itemCurves, W, H);
        parts.push(
          `<path d="${dPath}" fill="none" stroke="${color}" stroke-width="${fmt(strokeW)}" stroke-linecap="round" stroke-linejoin="round"/>`
        );
      } else {
        const ptsAttr = item.points.map((p) => `${fmt(p.x * W)},${fmt(p.y * H)}`).join(' ');
        const dashAttr = item.clearanceMeta
          ? ` stroke-dasharray="${fmt(5.5 * sf)} ${fmt(3 * sf)}"`
          : '';
        parts.push(
          `<polyline points="${ptsAttr}" fill="none" stroke="${color}" stroke-width="${fmt(strokeW)}" stroke-linecap="round" stroke-linejoin="round"${dashAttr}/>`
        );
      }
      const polyMetrics = computePolylineMetrics(
        item.points,
        W,
        H,
        calibration,
        options.displayUnit,
        options.language,
        itemCurves
      );
      if (item.points.length === 2) {
        const segText = hasCurve
          ? polyMetrics.text
          : formatDistanceLabel(
              item.points[0],
              item.points[1],
              W,
              H,
              calibration,
              options.displayUnit,
              options.language
            ).text;
        const lines = item.label.trim() ? [item.label.trim(), segText] : [segText];
        parts.push(
          svgCalloutLabel(
            polyMetrics.labelAnchor.x * W,
            polyMetrics.labelAnchor.y * H - 14 * sf,
            lines,
            color,
            sf
          )
        );
      } else {
        for (const seg of polyMetrics.segmentDistances) {
          parts.push(svgCalloutLabel(seg.mid.x * W, seg.mid.y * H, [seg.text], color, sf * 0.8));
        }
        const totalLines = item.label.trim()
          ? [item.label.trim(), `Σ ${polyMetrics.text}`]
          : [`Σ ${polyMetrics.text}`];
        parts.push(
          svgCalloutLabel(
            polyMetrics.labelAnchor.x * W,
            polyMetrics.labelAnchor.y * H - 16 * sf,
            totalLines,
            color,
            sf
          )
        );
      }
    } else if (item.type === 'CURVE' && item.points.length >= 2) {
      const isClosedCircle = Boolean(item.curveMeta?.closed);
      const curveGraphics =
        !isClosedCircle && !item.clearanceMeta
          ? buildGeneralMeasureGraphicSvgData({
              item,
              pageWidthPx: W,
              pageHeightPx: H,
              calibration,
              displayUnit: options.displayUnit,
              language: options.language,
              dimUnit: options.displayUnit === 'cm' ? 'cm' : 'mm',
            })
          : null;
      if (curveGraphics?.doubleWall) {
        parts.push(
          `<g data-testid="svg-export-curve-double-wall">`,
          `<path d="${curveGraphics.doubleWall.casingPolygonPath}" fill="${color}" fill-opacity="0.14" stroke="none"/>`,
          `<path d="${curveGraphics.doubleWall.leftWallPath}" fill="none" stroke="${color}" stroke-opacity="0.82" stroke-width="${fmt(Math.max(1.1 * sf, strokeW * 0.72))}" stroke-linejoin="round" stroke-linecap="round"/>`,
          `<path d="${curveGraphics.doubleWall.rightWallPath}" fill="none" stroke="${color}" stroke-opacity="0.82" stroke-width="${fmt(Math.max(1.1 * sf, strokeW * 0.72))}" stroke-linejoin="round" stroke-linecap="round"/>`,
          `</g>`
        );
      }
      if (curveGraphics) {
        for (const rz of curveGraphics.reducerZones) {
          parts.push(
            `<line x1="${fmt(rz.collarStartA.x)}" y1="${fmt(rz.collarStartA.y)}" x2="${fmt(rz.collarStartB.x)}" y2="${fmt(rz.collarStartB.y)}" stroke="#F59E0B" stroke-width="${fmt(Math.max(1.5 * sf, strokeW * 0.85))}" stroke-linecap="round"/>`,
            `<line x1="${fmt(rz.collarEndA.x)}" y1="${fmt(rz.collarEndA.y)}" x2="${fmt(rz.collarEndB.x)}" y2="${fmt(rz.collarEndB.y)}" stroke="#F59E0B" stroke-width="${fmt(Math.max(1.5 * sf, strokeW * 0.85))}" stroke-linecap="round"/>`,
            svgCalloutLabel(rz.badgeAnchorPx.x, rz.badgeAnchorPx.y, [rz.label], '#F59E0B', sf * 0.8)
          );
        }
        for (const oz of curveGraphics.offsetZones) {
          parts.push(
            `<path d="${oz.jogPathD}" fill="none" stroke="#A78BFA" stroke-width="${fmt(Math.max(1.8 * sf, strokeW * 0.9))}" stroke-linecap="round" stroke-linejoin="round"/>`,
            `<path d="${oz.arrowPathD}" fill="none" stroke="#A78BFA" stroke-width="${fmt(Math.max(1.5 * sf, strokeW * 0.78))}" stroke-linecap="round" stroke-linejoin="round"/>`,
            svgCalloutLabel(oz.badgeAnchorPx.x, oz.badgeAnchorPx.y, [oz.label], '#A78BFA', sf * 0.8)
          );
        }
      }
      const isManualThreePt =
        item.points.length === 3 &&
        (!item.curveMeta ||
          (item.curveMeta.kind === 'ARC' && item.curveMeta.lengthIso === undefined));
      const manualArc = isManualThreePt
        ? computeArcFromThreePoints(item.points[0], item.points[1], item.points[2], aspect)
        : null;
      const ptsAttr = item.points.map((p) => `${fmt(p.x * W)},${fmt(p.y * H)}`).join(' ');
      if (manualArc && manualArc.valid) {
        parts.push(
          `<path d="M ${fmt(item.points[0].x * W)} ${fmt(item.points[0].y * H)} A ${fmt((manualArc.radiusIso / aspect) * W)} ${fmt(manualArc.radiusIso * H)} 0 ${manualArc.largeArcFlag} ${manualArc.sweepFlag} ${fmt(item.points[2].x * W)} ${fmt(item.points[2].y * H)}" fill="none" stroke="${color}" stroke-width="${fmt(strokeW)}" stroke-linecap="round"/>`
        );
      } else if (isClosedCircle) {
        parts.push(
          `<polygon points="${ptsAttr}" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-width="${fmt(strokeW)}" stroke-linejoin="round"/>`
        );
      } else {
        parts.push(
          `<polyline points="${ptsAttr}" fill="none" stroke="${color}" stroke-width="${fmt(strokeW)}" stroke-linecap="round" stroke-linejoin="round"/>`
        );
      }
      const cm = computeCurveMeasurementMetrics(
        item,
        W,
        H,
        calibration,
        options.displayUnit,
        options.language
      );
      const curveLines = item.label.trim() ? [item.label.trim(), cm.lengthText] : [cm.lengthText];
      parts.push(
        svgCalloutLabel(
          cm.labelAnchorNorm.x * W,
          cm.labelAnchorNorm.y * H - 18 * sf,
          curveLines,
          color,
          sf
        )
      );
    } else if (item.type === 'ANGLE' && item.points.length >= 3) {
      const [p1, v, p2] = item.points;
      const angGeo = resolveAngleSectorGeometry(p1, v, p2, aspect, item.angleMeta);
      const r1 = angGeo.effectiveRay1;
      const r2 = angGeo.effectiveRay2;
      const rx1 = r1.x * W;
      const ry1 = r1.y * H;
      const vx = v.x * W;
      const vy = v.y * H;
      const rx2 = r2.x * W;
      const ry2 = r2.y * H;
      const ptsAttr = `${fmt(rx1)},${fmt(ry1)} ${fmt(vx)},${fmt(vy)} ${fmt(rx2)},${fmt(ry2)}`;
      if (angGeo.spanMode === 'SUPPLEMENT') {
        parts.push(
          `<line x1="${fmt(p1.x * W)}" y1="${fmt(p1.y * H)}" x2="${fmt(vx)}" y2="${fmt(vy)}" stroke="${color}" stroke-width="${fmt(Math.max(1, strokeW * 0.75))}" stroke-dasharray="${fmt(4 * sf)} ${fmt(4 * sf)}"/>`
        );
      }
      const r = Math.min(36 * sf, Math.hypot(rx1 - vx, ry1 - vy) * 0.45, Math.hypot(rx2 - vx, ry2 - vy) * 0.45);
      if (r > 3 && !angGeo.isFullCircle) {
        const endA = angGeo.startAngleRad + angGeo.sweepAngleRad;
        const sx = vx + Math.cos(angGeo.startAngleRad) * r;
        const sy = vy + Math.sin(angGeo.startAngleRad) * r;
        const ex = vx + Math.cos(endA) * r;
        const ey = vy + Math.sin(endA) * r;
        parts.push(
          `<path d="M ${fmt(vx)} ${fmt(vy)} L ${fmt(sx)} ${fmt(sy)} A ${fmt(r)} ${fmt(r)} 0 ${angGeo.svgLargeArc} ${angGeo.svgSweepFlag} ${fmt(ex)} ${fmt(ey)} Z" fill="${color}" fill-opacity="0.22"/>`,
          `<path d="M ${fmt(sx)} ${fmt(sy)} A ${fmt(r)} ${fmt(r)} 0 ${angGeo.svgLargeArc} ${angGeo.svgSweepFlag} ${fmt(ex)} ${fmt(ey)}" fill="none" stroke="${color}" stroke-width="${fmt(1.8 * sf)}"/>`
        );
      }
      parts.push(
        `<polyline points="${ptsAttr}" fill="none" stroke="${color}" stroke-width="${fmt(strokeW)}" stroke-linecap="round" stroke-linejoin="round"/>`
      );
      const labelDist = Math.max(46 * sf, r + 24 * sf);
      const calloutLines = item.label.trim()
        ? [item.label.trim(), angGeo.formattedSummary]
        : [angGeo.formattedSummary];
      parts.push(
        svgCalloutLabel(
          vx + Math.cos(angGeo.midAngleRad) * labelDist,
          vy + Math.sin(angGeo.midAngleRad) * labelDist,
          calloutLines,
          color,
          sf
        )
      );
    } else if (options.includeNotes && item.type === 'NOTE' && item.points.length >= 1) {
      const px = item.points[0].x * W;
      const py = item.points[0].y * H;
      parts.push(`<circle cx="${fmt(px)}" cy="${fmt(py)}" r="${fmt(5 * sf)}" fill="${color}"/>`);
      const text = item.label.trim() || t.typeNames.NOTE;
      parts.push(svgCalloutLabel(px, py - 20 * sf, [text], color, sf));
    }
  }

  return parts.length > 0 ? `<g data-layer="SCALEMETER_ANNOTATIONS">\n${parts.join('\n')}\n</g>` : '';
}

/**
 * Generates a pure semantic CAD SVG string (or embedded-sheet SVG for non-DWG files)
 * grouped by DWG layer `<g data-layer="...">` with `<defs>/<use>` block instancing,
 * `stroke-dasharray` linetypes, SHX vector glyph paths, and optional measurements overlay.
 */
export async function exportDocumentToSvg(
  doc: LoadedDocument,
  pageIndex: number,
  calibration: PageCalibration | undefined,
  measurements: MeasurementItem[],
  options: SvgExportOptions
): Promise<string> {
  const darkTheme = Boolean(options.darkTheme);
  const bgFill = darkTheme ? '#0E1520' : '#FFFFFF';

  if (doc.sourceType === 'DWG' && doc.dwgScene) {
    const layoutScene = getDwgLayoutScene(doc.dwgScene, pageIndex);
    const W = 1600;
    const H = Math.max(120, Math.round(W / Math.max(0.1, layoutScene.aspectRatio)));
    const { defsXml, layersXml } = buildDwgLayerSvgGroups(layoutScene, W, H, options);
    const overlayXml = buildMeasurementsSvgOverlay(
      W,
      H,
      pageIndex,
      calibration,
      measurements,
      options
    );
    const layoutTitle = doc.pageLabels?.[pageIndex] || `Sheet_${pageIndex + 1}`;
    return [
      `<?xml version="1.0" encoding="UTF-8"?>`,
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" data-sheet="${escapeXml(layoutTitle)}">`,
      defsXml,
      `<rect x="0" y="0" width="${W}" height="${H}" fill="${bgFill}"/>`,
      layersXml,
      overlayXml,
      `</svg>`,
    ]
      .filter(Boolean)
      .join('\n');
  }

  // Raster fallback wrapper for PDF / Image documents
  const { renderDocumentPage } = await import('./pdfEngine');
  const rendered = await renderDocumentPage(doc, pageIndex, 2.0);
  const W = rendered.canvas.width;
  const H = rendered.canvas.height;
  const dataUrl = rendered.canvas.toDataURL('image/png');
  const overlayXml = buildMeasurementsSvgOverlay(
    W,
    H,
    pageIndex,
    calibration,
    measurements,
    options
  );
  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`,
    `<rect x="0" y="0" width="${W}" height="${H}" fill="${bgFill}"/>`,
    `<image href="${dataUrl}" x="0" y="0" width="${W}" height="${H}"/>`,
    overlayXml,
    `</svg>`,
  ]
    .filter(Boolean)
    .join('\n');
}
