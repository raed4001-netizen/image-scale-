import {
  AppLanguage,
  CadCurvePrimitive,
  CadGpuBlockInstances,
  CadLayerInfo,
  CadTextAnnotation,
  DetectedDuctFitting,
  DuctBuySummary,
  DuctFittingGroupRow,
  DuctFittingKind,
  DuctFittingScheduleSummary,
  DuctSizeBreakdownRow,
  DuctSizeScheduleSummary,
  DuctWallMode,
  HvacSystemCategory,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  SymbolMatchCandidate,
  SymbolMatchResult,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { convertLength, formatNumeric, getScaleFactorPerHeight, isotropicDistance } from './geometry';
import {
  classifyHvacLayerSystem,
  estimateDoubleWallFactor,
  isLikelyDuctLayer,
} from './hvacDuctTakeoff';
import type { CadWorldBounds } from './cadGeometry';
import type { DwgTextPrimitive } from './dwgEngine';

export interface ParsedDuctSize {
  sizeKey: string;
  shape: 'RECTANGULAR' | 'ROUND';
  widthMm: number;
  heightMm?: number;
  perimeterMeters: number;
}

const RECT_DUCT_SIZE_RE =
  /(?:^|[^\d.])(\d{2,4}(?:\.\d+)?)\s*(?:"|in)?\s*[x×*\/]\s*(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?(?=$|[^\d])/i;
const ROUND_DUCT_SIZE_RE =
  /(?:[ØøΦ⌀]\s*(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?|(?:^|[^A-Za-z0-9])DIA(?:METER)?\.?\s*[:=]?\s*(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?|(?:^|[^A-Za-z0-9])D\s*[:=]\s*(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?|(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?\s*[ØøΦ⌀])/i;

function toMillimeters(raw: number, unitHint?: string): number {
  const u = (unitHint ?? '').toLowerCase();
  if (u === '"' || u === 'in') return Math.round(raw * 25.4);
  if (u === 'cm') return Math.round(raw * 10);
  return Math.round(raw);
}

/**
 * Parses standard HVAC rectangular (`600x400`, `24"x12"`) and round (`Ø250`, `DIA 315`) duct tags.
 * Ignores scale ratios (`1:100`) and non-duct tiny dimensions (`< 50 mm`).
 */
export function parseDuctSizeTag(rawText: string): ParsedDuctSize | null {
  const text = rawText.trim();
  if (!text || text.length > 42) return null;
  if (/^\s*1\s*:\s*\d+/i.test(text)) return null;

  const rect = RECT_DUCT_SIZE_RE.exec(text);
  if (rect) {
    const rawW = Number.parseFloat(rect[1]);
    const rawH = Number.parseFloat(rect[2]);
    const unitHint = rect[3];
    if (Number.isFinite(rawW) && Number.isFinite(rawH)) {
      const wMm = toMillimeters(rawW, unitHint);
      const hMm = toMillimeters(rawH, unitHint);
      if (wMm >= 75 && wMm <= 3600 && hMm >= 75 && hMm <= 3600) {
        const major = Math.max(wMm, hMm);
        const minor = Math.min(wMm, hMm);
        const perimeterMeters = (2 * (major + minor)) / 1000;
        return {
          sizeKey: `${major}×${minor} mm`,
          shape: 'RECTANGULAR',
          widthMm: major,
          heightMm: minor,
          perimeterMeters,
        };
      }
    }
  }

  const rnd = ROUND_DUCT_SIZE_RE.exec(text);
  if (rnd) {
    const numStr = rnd[1] ?? rnd[3] ?? rnd[5] ?? rnd[7];
    const unitHint = rnd[2] ?? rnd[4] ?? rnd[6] ?? rnd[8];
    const rawDia = Number.parseFloat(numStr);
    if (Number.isFinite(rawDia)) {
      const diaMm = toMillimeters(rawDia, unitHint);
      if (diaMm >= 75 && diaMm <= 2200) {
        return {
          sizeKey: `Ø${diaMm} mm`,
          shape: 'ROUND',
          widthMm: diaMm,
          perimeterMeters: (Math.PI * diaMm) / 1000,
        };
      }
    }
  }

  return null;
}

/**
 * SMACNA low/medium-pressure galvanized steel duct sheet gauge recommendation by longest side / diameter.
 */
export function getSmacnaGaugeLabel(maxDimMm: number): string {
  if (!Number.isFinite(maxDimMm) || maxDimMm <= 0) return '—';
  if (maxDimMm <= 300) return '26 Ga';
  if (maxDimMm <= 750) return '24 Ga';
  if (maxDimMm <= 1350) return '22 Ga';
  if (maxDimMm <= 2100) return '20 Ga';
  return '18 Ga';
}

export function extractNormalizedAnnotationsFromDwgTexts(
  texts: DwgTextPrimitive[] | undefined,
  paddedBounds: CadWorldBounds | undefined,
  maxCount = 8000
): CadTextAnnotation[] {
  if (!texts || texts.length === 0 || !paddedBounds) return [];
  const w = Math.max(1e-9, paddedBounds.width);
  const h = Math.max(1e-9, paddedBounds.height);
  const out: CadTextAnnotation[] = [];
  for (let i = 0; i < texts.length; i++) {
    const rt = texts[i];
    const trimmed = rt.text?.trim();
    if (!trimmed || trimmed.length > 64) continue;
    const nx = Math.max(0, Math.min(1, (rt.x - paddedBounds.minX) / w));
    const ny = Math.max(0, Math.min(1, (paddedBounds.maxY - rt.y) / h));
    out.push({
      text: trimmed,
      x: nx,
      y: ny,
      layerIndex: rt.layerIndex,
    });
    if (out.length >= maxCount) break;
  }
  return out;
}

interface ParsedSizeAnnotation {
  parsed: ParsedDuctSize;
  x: number;
  y: number;
  layerIndex?: number;
}

function buildSizeTagGrid(
  annotations: CadTextAnnotation[],
  hiddenLayerIndices?: ReadonlySet<number>
): {
  items: ParsedSizeAnnotation[];
  cells: Map<string, number[]>;
  cellSize: number;
} {
  const cellSize = 0.04;
  const items: ParsedSizeAnnotation[] = [];
  const cells = new Map<string, number[]>();

  for (let i = 0; i < annotations.length; i++) {
    const a = annotations[i];
    if (hiddenLayerIndices && a.layerIndex !== undefined && hiddenLayerIndices.has(a.layerIndex)) {
      continue;
    }
    const parsed = parseDuctSizeTag(a.text);
    if (!parsed) continue;
    const idx = items.length;
    items.push({ parsed, x: a.x, y: a.y, layerIndex: a.layerIndex });
    const cx = Math.floor(a.x / cellSize);
    const cy = Math.floor(a.y / cellSize);
    const key = `${cx},${cy}`;
    let bucket = cells.get(key);
    if (!bucket) {
      bucket = [];
      cells.set(key, bucket);
    }
    bucket.push(idx);
  }
  return { items, cells, cellSize };
}

function findNearestSizeTag(
  pt: NormalizedPoint,
  aspect: number,
  grid: ReturnType<typeof buildSizeTagGrid>,
  maxIsoDist = 0.065
): ParsedDuctSize | null {
  if (grid.items.length === 0) return null;
  const cx = Math.floor(pt.x / grid.cellSize);
  const cy = Math.floor(pt.y / grid.cellSize);
  const span = Math.ceil(maxIsoDist / grid.cellSize) + 1;
  let bestDist = maxIsoDist;
  let best: ParsedDuctSize | null = null;

  for (let dx = -span; dx <= span; dx++) {
    for (let dy = -span; dy <= span; dy++) {
      const bucket = grid.cells.get(`${cx + dx},${cy + dy}`);
      if (!bucket) continue;
      for (let i = 0; i < bucket.length; i++) {
        const item = grid.items[bucket[i]];
        const d = isotropicDistance(pt, { x: item.x, y: item.y }, aspect);
        if (d < bestDist) {
          bestDist = d;
          best = item.parsed;
        }
      }
    }
  }
  return best;
}

export interface ComputeDuctSizeScheduleInput {
  layers: CadLayerInfo[];
  vectorSegments: PdfVectorSegment[];
  textAnnotations: CadTextAnnotation[];
  fittings?: DetectedDuctFitting[];
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  wallMode: DuctWallMode;
  wastePercent: number;
  stickLengthMeters: number;
  includeAllLayers: boolean;
  selectedLayerIndices?: ReadonlySet<number>;
  systemFilter?: HvacSystemCategory | 'ALL';
  hiddenLayerIndices?: ReadonlySet<number>;
}

/**
 * Matches HVAC duct size labels (`600x400`, `Ø250`) to drawing duct segments and aggregates
 * calibrated lengths, sheet metal surface area (m²), SMACNA gauge, and section counts per size.
 */
export function computeDuctSizeSchedule(
  input: ComputeDuctSizeScheduleInput
): DuctSizeScheduleSummary {
  const {
    layers,
    vectorSegments,
    textAnnotations,
    fittings = [],
    pageWidthPx,
    pageHeightPx,
    calibration,
    displayUnit,
    language,
    wallMode,
    wastePercent,
    stickLengthMeters,
    includeAllLayers,
    selectedLayerIndices,
    systemFilter = 'ALL',
    hiddenLayerIndices,
  } = input;

  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const scalePerHeight = calibration ? getScaleFactorPerHeight(calibration, displayUnit) : null;
  const calibrated = scalePerHeight !== null && scalePerHeight > 0;
  const unitShort = calibrated ? TRANSLATIONS[language].units[displayUnit].short : 'px';
  const stickLengthInUnit = calibrated
    ? convertLength(Math.max(0.1, stickLengthMeters), 'm', displayUnit)
    : Math.max(0.1, stickLengthMeters) * 100;
  const wasteMultiplier = 1 + Math.max(0, wastePercent) / 100;

  const layerByIndex = new Map<number, CadLayerInfo>();
  for (const l of layers) layerByIndex.set(l.index, l);

  // Pre-compute wall divisor per layer
  const segsByLayer = new Map<number, PdfVectorSegment[]>();
  for (let i = 0; i < vectorSegments.length; i++) {
    const s = vectorSegments[i];
    const lIdx = s.layerIndex ?? -1;
    if (hiddenLayerIndices && lIdx >= 0 && hiddenLayerIndices.has(lIdx)) continue;
    if (selectedLayerIndices && !selectedLayerIndices.has(lIdx)) continue;
    const lName = layerByIndex.get(lIdx)?.name ?? (lIdx === -1 ? 'Drawing' : `Layer ${lIdx}`);
    if (!includeAllLayers && lIdx !== -1 && !isLikelyDuctLayer(lName)) continue;
    const sys = classifyHvacLayerSystem(lName);
    if (systemFilter !== 'ALL' && sys !== systemFilter) continue;

    let arr = segsByLayer.get(lIdx);
    if (!arr) {
      arr = [];
      segsByLayer.set(lIdx, arr);
    }
    arr.push(s);
  }

  const divisorByLayer = new Map<number, 1 | 2>();
  const systemByLayer = new Map<number, HvacSystemCategory>();
  for (const [lIdx, segs] of segsByLayer.entries()) {
    const lName = layerByIndex.get(lIdx)?.name ?? '';
    systemByLayer.set(lIdx, classifyHvacLayerSystem(lName));
    if (wallMode === 'CENTERLINE') {
      divisorByLayer.set(lIdx, 2);
    } else if (wallMode === 'RAW') {
      divisorByLayer.set(lIdx, 1);
    } else {
      divisorByLayer.set(lIdx, estimateDoubleWallFactor(segs, aspect).isDoubleWall ? 2 : 1);
    }
  }

  const sizeGrid = buildSizeTagGrid(textAnnotations);
  const unlabeledKey = language === 'ar' ? 'غير محدد المقاس' : 'Unlabeled Size';

  interface SizeBucket {
    sizeKey: string;
    shape: 'RECTANGULAR' | 'ROUND';
    widthMm: number;
    heightMm?: number;
    perimeterMeters: number;
    systemCounts: Map<HvacSystemCategory, number>;
    netIso: number;
    segmentCount: number;
    layerIndices: Set<number>;
    fittingsCount: number;
  }

  const buckets = new Map<string, SizeBucket>();
  const getOrCreateBucket = (parsed: ParsedDuctSize | null): SizeBucket => {
    const key = parsed ? parsed.sizeKey : unlabeledKey;
    let b = buckets.get(key);
    if (!b) {
      b = {
        sizeKey: key,
        shape: parsed?.shape ?? 'RECTANGULAR',
        widthMm: parsed?.widthMm ?? 0,
        heightMm: parsed?.heightMm,
        perimeterMeters: parsed?.perimeterMeters ?? 0,
        systemCounts: new Map(),
        netIso: 0,
        segmentCount: 0,
        layerIndices: new Set(),
        fittingsCount: 0,
      };
      buckets.set(key, b);
    }
    return b;
  };

  for (const [lIdx, segs] of segsByLayer.entries()) {
    const div = divisorByLayer.get(lIdx) ?? 1;
    const sys = systemByLayer.get(lIdx) ?? 'OTHER';
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      const lenIso = isotropicDistance(s.p1, s.p2, aspect);
      if (lenIso <= 1e-6) continue;
      const mid = { x: (s.p1.x + s.p2.x) * 0.5, y: (s.p1.y + s.p2.y) * 0.5 };
      const tag =
        findNearestSizeTag(mid, aspect, sizeGrid, 0.065) ??
        findNearestSizeTag(s.p1, aspect, sizeGrid, 0.05) ??
        findNearestSizeTag(s.p2, aspect, sizeGrid, 0.05);

      const bucket = getOrCreateBucket(tag);
      bucket.netIso += lenIso / div;
      bucket.segmentCount++;
      bucket.layerIndices.add(lIdx);
      bucket.systemCounts.set(sys, (bucket.systemCounts.get(sys) ?? 0) + lenIso / div);
    }
  }

  // Attribute detected fittings to matching size buckets
  for (let i = 0; i < fittings.length; i++) {
    const f = fittings[i];
    if (systemFilter !== 'ALL' && f.system !== systemFilter) continue;
    const parsed = f.sizeTag ? parseDuctSizeTag(f.sizeTag) : null;
    const key = parsed ? parsed.sizeKey : unlabeledKey;
    const existing = buckets.get(key);
    if (existing) {
      existing.fittingsCount++;
    }
  }

  const rows: DuctSizeBreakdownRow[] = [];
  let totalSurfaceAreaSqM = 0;
  let totalNetInUnit = 0;
  let totalBuyInUnit = 0;
  let totalStickCount = 0;

  for (const b of buckets.values()) {
    const netLengthInUnit = calibrated
      ? b.netIso * (scalePerHeight as number)
      : b.netIso * pageHeightPx;
    const buyLengthInUnit = netLengthInUnit * wasteMultiplier;
    const buyMeters = calibrated ? convertLength(buyLengthInUnit, displayUnit, 'm') : 0;
    const surfaceAreaSqM =
      calibrated && b.perimeterMeters > 0 ? b.perimeterMeters * buyMeters : 0;
    const stickCount = calibrated
      ? Math.max(1, Math.ceil(buyLengthInUnit / Math.max(1e-6, stickLengthInUnit)))
      : 0;

    let dominantSystem: HvacSystemCategory = 'OTHER';
    let maxSysWeight = -1;
    for (const [sys, w] of b.systemCounts.entries()) {
      if (w > maxSysWeight) {
        maxSysWeight = w;
        dominantSystem = sys;
      }
    }

    totalNetInUnit += netLengthInUnit;
    totalBuyInUnit += buyLengthInUnit;
    totalSurfaceAreaSqM += surfaceAreaSqM;
    totalStickCount += stickCount;

    rows.push({
      sizeKey: b.sizeKey,
      shape: b.shape,
      widthMm: b.widthMm,
      heightMm: b.heightMm,
      system: dominantSystem,
      netLengthInUnit,
      buyLengthInUnit,
      surfaceAreaSqM,
      gaugeLabel: b.widthMm > 0 ? getSmacnaGaugeLabel(b.widthMm) : '—',
      stickCount,
      fittingsCount: b.fittingsCount,
      segmentCount: b.segmentCount,
      layerIndices: Array.from(b.layerIndices),
    });
  }

  rows.sort((a, b) => {
    if (a.widthMm === 0 && b.widthMm > 0) return 1;
    if (b.widthMm === 0 && a.widthMm > 0) return -1;
    return b.buyLengthInUnit - a.buyLengthInUnit;
  });

  return {
    rows,
    totalSurfaceAreaSqM,
    totalNetInUnit,
    totalBuyInUnit,
    totalStickCount,
    unitShort,
    calibrated,
  };
}

function classifyBlockFittingKind(templateName: string, layerName: string): DuctFittingKind | null {
  const combined = `${templateName} ${layerName}`.toUpperCase();
  if (/(\b45\b|45DEG|ELBOW.?45|BEND.?45)/i.test(combined)) return 'ELBOW_45';
  if (/(ELBOW|BEND|90DEG|MITER)/i.test(combined)) return 'ELBOW_90';
  if (/(\bTEE\b|BRANCH|WYE|CROSS)/i.test(combined)) return 'TEE';
  if (/(REDUCER|TRANSITION|TRANS\b|TAPER)/i.test(combined)) return 'REDUCER';
  if (/(END.?CAP|\bCAP\b)/i.test(combined)) return 'END_CAP';
  if (/(VCD|FSD|\bFD\b|\bMD\b|\bNRD\b|\bBD\b|DAMPER|LOUVER|SHUTTER)/i.test(combined)) {
    return 'DAMPER';
  }
  if (/(FLEX)/i.test(combined)) return 'FLEX_CONN';
  if (/(DIFFUSER|GRILLE|REGISTER|\bSAD\b|\bRAD\b|\bFAD\b|\bEAD\b|SWIRL|SLOT)/i.test(combined)) {
    return 'DIFFUSER';
  }
  if (/(VAV|FCU|AHU|\bCAV\b|FAN|ATTENUATOR|SILENCER|PLENUM|BOX)/i.test(combined)) {
    return 'VAV_EQUIPMENT';
  }
  return null;
}

function classifyTextTagFitting(rawText: string): DuctFittingKind | null {
  const t = rawText.trim().toUpperCase();
  if (!t || t.length > 24) return null;
  if (/^(VCD|FD|FSD|MD|NRD|DAMPER)\b/.test(t)) return 'DAMPER';
  if (/^(SAD|RAD|FAD|EAD|DIFF|GRILLE)\b/.test(t)) return 'DIFFUSER';
  if (/^(VAV|CAV|FCU|AHU|EF|SF|RF|ATTENUATOR)\b/.test(t)) return 'VAV_EQUIPMENT';
  return null;
}

export function getFittingKindLabel(kind: DuctFittingKind, language: AppLanguage): string {
  return TRANSLATIONS[language].fittingKinds[kind];
}

export interface DetectDuctFittingsInput {
  layers: CadLayerInfo[];
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  blockInstances?: CadGpuBlockInstances;
  textAnnotations?: CadTextAnnotation[];
  pageWidthPx: number;
  pageHeightPx: number;
  hiddenLayerIndices?: ReadonlySet<number>;
  systemFilter?: HvacSystemCategory | 'ALL';
  language: AppLanguage;
}

function getTemplateLocalBounds(blk: CadGpuBlockInstances): Array<{
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
}> {
  return blk.templates.map((tpl) => {
    if (tpl.lineSegCount <= 0) {
      return { cx: 0, cy: 0, halfW: 0.006, halfH: 0.006 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    const start = tpl.lineStartSeg * 4;
    const end = start + tpl.lineSegCount * 4;
    for (let i = start; i + 1 < end && i + 1 < blk.templateLineCoords.length; i += 2) {
      const x = blk.templateLineCoords[i];
      const y = blk.templateLineCoords[i + 1];
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    if (!Number.isFinite(minX)) {
      return { cx: 0, cy: 0, halfW: 0.006, halfH: 0.006 };
    }
    return {
      cx: (minX + maxX) * 0.5,
      cy: (minY + maxY) * 0.5,
      halfW: Math.max(0.002, (maxX - minX) * 0.5),
      halfH: Math.max(0.002, (maxY - minY) * 0.5),
    };
  });
}

function transformBlockInstanceBounds(
  blk: CadGpuBlockInstances,
  instIdx: number,
  tplBounds: { cx: number; cy: number; halfW: number; halfH: number }
): { center: NormalizedPoint; boundsNorm: NormalizedRect; radiusNorm: number } {
  const mOff = instIdx * 6;
  const a = blk.instanceMatrices[mOff];
  const b = blk.instanceMatrices[mOff + 1];
  const c = blk.instanceMatrices[mOff + 2];
  const d = blk.instanceMatrices[mOff + 3];
  const tx = blk.instanceMatrices[mOff + 4];
  const ty = blk.instanceMatrices[mOff + 5];

  const corners = [
    [tplBounds.cx - tplBounds.halfW, tplBounds.cy - tplBounds.halfH],
    [tplBounds.cx + tplBounds.halfW, tplBounds.cy - tplBounds.halfH],
    [tplBounds.cx + tplBounds.halfW, tplBounds.cy + tplBounds.halfH],
    [tplBounds.cx - tplBounds.halfW, tplBounds.cy + tplBounds.halfH],
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [lx, ly] of corners) {
    const wx = a * lx + c * ly + tx;
    const wy = b * lx + d * ly + ty;
    if (wx < minX) minX = wx;
    if (wy < minY) minY = wy;
    if (wx > maxX) maxX = wx;
    if (wy > maxY) maxY = wy;
  }
  const cx = Math.max(0, Math.min(1, (minX + maxX) * 0.5));
  const cy = Math.max(0, Math.min(1, (minY + maxY) * 0.5));
  const bw = Math.max(0.005, maxX - minX);
  const bh = Math.max(0.005, maxY - minY);
  return {
    center: { x: cx, y: cy },
    boundsNorm: {
      x: Math.max(0, cx - bw * 0.5),
      y: Math.max(0, cy - bh * 0.5),
      w: Math.min(1, bw),
      h: Math.min(1, bh),
    },
    radiusNorm: Math.max(0.006, Math.min(0.03, Math.hypot(bw, bh) * 0.5)),
  };
}

/**
 * Automatically scans CAD blocks, curved elbows, duct junction topology (tees, elbows, end caps, reducers),
 * and HVAC equipment text tags to produce a deduplicated Fitting & Equipment Schedule.
 */
export function detectDuctFittings(
  input: DetectDuctFittingsInput
): DuctFittingScheduleSummary {
  const {
    layers,
    vectorSegments,
    curvePrimitives = [],
    blockInstances,
    textAnnotations = [],
    pageWidthPx,
    pageHeightPx,
    hiddenLayerIndices,
    systemFilter = 'ALL',
    language,
  } = input;

  const aspect = pageWidthPx / Math.max(1, pageHeightPx);
  const layerByIndex = new Map<number, CadLayerInfo>();
  for (const l of layers) layerByIndex.set(l.index, l);
  const sizeGrid = buildSizeTagGrid(textAnnotations);

  const rawCandidates: DetectedDuctFitting[] = [];
  let seq = 1;

  // 1. CAD Block Instances (VCD, FD, Diffusers, VAVs, Elbows, Tees, Reducers)
  if (blockInstances && blockInstances.instanceCount > 0) {
    const tplBoundsList = getTemplateLocalBounds(blockInstances);
    const maxCheck = Math.min(blockInstances.instanceCount, 6000);
    for (let i = 0; i < maxCheck; i++) {
      const lIdx = blockInstances.instanceLayerIdx[i];
      if (hiddenLayerIndices && hiddenLayerIndices.has(lIdx)) continue;
      const tIdx = blockInstances.instanceTemplateIdx[i];
      const tpl = blockInstances.templates[tIdx];
      if (!tpl) continue;
      const lName = layerByIndex.get(lIdx)?.name ?? '';
      const kind = classifyBlockFittingKind(tpl.name, lName);
      if (!kind) continue;
      const sys = classifyHvacLayerSystem(`${lName} ${tpl.name}`);
      if (systemFilter !== 'ALL' && sys !== systemFilter) continue;

      const tb = tplBoundsList[tIdx] ?? { cx: 0, cy: 0, halfW: 0.006, halfH: 0.006 };
      const { center, boundsNorm, radiusNorm } = transformBlockInstanceBounds(
        blockInstances,
        i,
        tb
      );
      if (center.x <= 0.001 || center.x >= 0.999 || center.y <= 0.001 || center.y >= 0.999) {
        continue;
      }
      const nearSize = findNearestSizeTag(center, aspect, sizeGrid, 0.045);
      rawCandidates.push({
        id: `fit-${seq++}`,
        kind,
        label: getFittingKindLabel(kind, language),
        system: sys,
        layerIndex: lIdx,
        layerName: lName || undefined,
        center,
        radiusNorm,
        sizeTag: nearSize?.sizeKey,
        source: 'CAD_BLOCK',
        confidence: 0.95,
        boundsNorm,
      });
    }
  }

  // 2. Curved Elbows from CadCurvePrimitive arcs on HVAC duct layers
  for (let i = 0; i < curvePrimitives.length && rawCandidates.length < 3000; i++) {
    const c = curvePrimitives[i];
    if (c.kind !== 'ARC') continue;
    if (hiddenLayerIndices && c.layerIndex !== undefined && hiddenLayerIndices.has(c.layerIndex)) {
      continue;
    }
    const lName = c.layerIndex !== undefined ? layerByIndex.get(c.layerIndex)?.name ?? '' : '';
    if (layers.length > 0 && c.layerIndex !== undefined && !isLikelyDuctLayer(lName)) continue;
    const sys = classifyHvacLayerSystem(lName);
    if (systemFilter !== 'ALL' && sys !== systemFilter) continue;

    const rIso = Math.max(c.rx * aspect, c.ry);
    if (rIso < 0.0012 || rIso > 0.055) continue;

    let sweep = Math.abs(c.endAngle - c.startAngle);
    if (sweep > Math.PI * 2) sweep %= Math.PI * 2;
    const deg = (sweep * 180) / Math.PI;
    let kind: DuctFittingKind | null = null;
    if (deg >= 32 && deg <= 62) kind = 'ELBOW_45';
    else if (deg >= 72 && deg <= 112) kind = 'ELBOW_90';
    if (!kind) continue;

    const midAng = (c.startAngle + c.endAngle) * 0.5;
    const center: NormalizedPoint = {
      x: Math.max(0, Math.min(1, c.cx + Math.cos(midAng) * c.rx * 0.6)),
      y: Math.max(0, Math.min(1, c.cy + Math.sin(midAng) * c.ry * 0.6)),
    };
    const nearSize = findNearestSizeTag(center, aspect, sizeGrid, 0.045);
    rawCandidates.push({
      id: `fit-${seq++}`,
      kind,
      label: getFittingKindLabel(kind, language),
      system: sys,
      layerIndex: c.layerIndex,
      layerName: lName || undefined,
      center,
      radiusNorm: Math.max(0.006, Math.min(0.025, rIso)),
      sizeTag: nearSize?.sizeKey,
      source: 'GEOMETRY_TOPOLOGY',
      confidence: 0.86,
    });
  }

  // 3. Vector Topology Junctions (Tees, Sharp Elbows, End Caps, Tapered Reducers) on HVAC layers
  const ductSegs: PdfVectorSegment[] = [];
  for (let i = 0; i < vectorSegments.length; i++) {
    const s = vectorSegments[i];
    if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
      continue;
    }
    const lName = s.layerIndex !== undefined ? layerByIndex.get(s.layerIndex)?.name ?? '' : '';
    if (layers.length > 0 && s.layerIndex !== undefined && !isLikelyDuctLayer(lName)) continue;
    const sys = classifyHvacLayerSystem(lName);
    if (systemFilter !== 'ALL' && sys !== systemFilter) continue;
    const len = isotropicDistance(s.p1, s.p2, aspect);
    if (len < 0.0012) continue;
    ductSegs.push(s);
    if (ductSegs.length >= 18000) break;
  }

  if (ductSegs.length >= 2) {
    // Vertex adjacency map quantized cleanly by layerIndex
    interface EndpointIncident {
      segIdx: number;
      ux: number;
      uy: number;
      len: number;
      pt: NormalizedPoint;
      layerIndex?: number;
    }
    const quantScale = 1800;
    const nodeMap = new Map<string, EndpointIncident[]>();
    const pushNode = (pt: NormalizedPoint, inc: EndpointIncident) => {
      const qx = Math.round(pt.x * aspect * quantScale);
      const qy = Math.round(pt.y * quantScale);
      const key = `${inc.layerIndex ?? -1}:${qx},${qy}`;
      let list = nodeMap.get(key);
      if (!list) {
        list = [];
        nodeMap.set(key, list);
      }
      if (list.length < 8) list.push(inc);
    };

    for (let i = 0; i < ductSegs.length; i++) {
      const s = ductSegs[i];
      const dx = (s.p2.x - s.p1.x) * aspect;
      const dy = s.p2.y - s.p1.y;
      const len = Math.hypot(dx, dy);
      if (len <= 1e-6) continue;
      pushNode(s.p1, {
        segIdx: i,
        ux: dx / len,
        uy: dy / len,
        len,
        pt: s.p1,
        layerIndex: s.layerIndex,
      });
      pushNode(s.p2, {
        segIdx: i,
        ux: -dx / len,
        uy: -dy / len,
        len,
        pt: s.p2,
        layerIndex: s.layerIndex,
      });
    }

    for (const list of nodeMap.values()) {
      if (rawCandidates.length >= 3000) break;
      if (list.length < 2) continue;
      const base = list[0];
      const lName =
        base.layerIndex !== undefined ? layerByIndex.get(base.layerIndex)?.name ?? '' : '';
      const sys = classifyHvacLayerSystem(lName);

      if (list.length === 3) {
        // 3-way branch/tee: check one collinear pair + one perpendicular branch
        let hasStraight = false;
        let hasBranch = false;
        for (let a = 0; a < 3; a++) {
          for (let b = a + 1; b < 3; b++) {
            const dot = Math.abs(list[a].ux * list[b].ux + list[a].uy * list[b].uy);
            if (dot >= 0.92 && list[a].ux * list[b].ux + list[a].uy * list[b].uy < 0) {
              hasStraight = true;
            } else if (dot <= 0.45) {
              hasBranch = true;
            }
          }
        }
        if (hasStraight && hasBranch) {
          const nearSize = findNearestSizeTag(base.pt, aspect, sizeGrid, 0.045);
          rawCandidates.push({
            id: `fit-${seq++}`,
            kind: 'TEE',
            label: getFittingKindLabel('TEE', language),
            system: sys,
            layerIndex: base.layerIndex,
            layerName: lName || undefined,
            center: base.pt,
            radiusNorm: 0.008,
            sizeTag: nearSize?.sizeKey,
            source: 'GEOMETRY_TOPOLOGY',
            confidence: 0.8,
          });
        }
      } else if (list.length === 2) {
        const d0 = list[0];
        const d1 = list[1];
        const dot = d0.ux * d1.ux + d0.uy * d1.uy;
        const absDot = Math.abs(dot);
        // Orthogonal 90° bend or end-cap corner
        if (absDot < 0.2 && Math.min(d0.len, d1.len) >= 0.0035) {
          // If one leg is short (<=0.025) and terminates at another right-angle wall -> End Cap check
          const shortLeg = d0.len < d1.len ? d0 : d1;
          const longLeg = d0.len < d1.len ? d1 : d0;
          if (shortLeg.len <= 0.025 && longLeg.len >= shortLeg.len * 2.1) {
            const segShort = ductSegs[shortLeg.segIdx];
            const otherEnd =
              Math.hypot(segShort.p1.x - base.pt.x, segShort.p1.y - base.pt.y) >
              Math.hypot(segShort.p2.x - base.pt.x, segShort.p2.y - base.pt.y)
                ? segShort.p1
                : segShort.p2;
            const otherKey = `${shortLeg.layerIndex ?? -1}:${Math.round(otherEnd.x * aspect * quantScale)},${Math.round(otherEnd.y * quantScale)}`;
            const otherInc = nodeMap.get(otherKey);
            if (otherInc && otherInc.length === 2) {
              const midCap: NormalizedPoint = {
                x: (base.pt.x + otherEnd.x) * 0.5,
                y: (base.pt.y + otherEnd.y) * 0.5,
              };
              const nearSize = findNearestSizeTag(midCap, aspect, sizeGrid, 0.045);
              rawCandidates.push({
                id: `fit-${seq++}`,
                kind: 'END_CAP',
                label: getFittingKindLabel('END_CAP', language),
                system: sys,
                layerIndex: base.layerIndex,
                layerName: lName || undefined,
                center: midCap,
                radiusNorm: Math.max(0.006, shortLeg.len * 0.6),
                sizeTag: nearSize?.sizeKey,
                source: 'GEOMETRY_TOPOLOGY',
                confidence: 0.78,
              });
              continue;
            }
          }
          // Sharp 90° elbow corner on long duct wall
          if (Math.min(d0.len, d1.len) >= 0.01) {
            const nearSize = findNearestSizeTag(base.pt, aspect, sizeGrid, 0.045);
            rawCandidates.push({
              id: `fit-${seq++}`,
              kind: 'ELBOW_90',
              label: getFittingKindLabel('ELBOW_90', language),
              system: sys,
              layerIndex: base.layerIndex,
              layerName: lName || undefined,
              center: base.pt,
              radiusNorm: 0.008,
              sizeTag: nearSize?.sizeKey,
              source: 'GEOMETRY_TOPOLOGY',
              confidence: 0.72,
            });
          }
        } else if (dot < -0.78 && dot > -0.96 && Math.min(d0.len, d1.len) >= 0.004) {
          // Tapered reducer / transition wall angle (~16°..38° deflection from straight)
          const nearSize = findNearestSizeTag(base.pt, aspect, sizeGrid, 0.045);
          rawCandidates.push({
            id: `fit-${seq++}`,
            kind: 'REDUCER',
            label: getFittingKindLabel('REDUCER', language),
            system: sys,
            layerIndex: base.layerIndex,
            layerName: lName || undefined,
            center: base.pt,
            radiusNorm: 0.008,
            sizeTag: nearSize?.sizeKey,
            source: 'GEOMETRY_TOPOLOGY',
            confidence: 0.74,
          });
        }
      }
    }
  }

  // 4. HVAC Equipment / Damper / Diffuser Text Annotations
  for (let i = 0; i < textAnnotations.length && rawCandidates.length < 3000; i++) {
    const a = textAnnotations[i];
    if (hiddenLayerIndices && a.layerIndex !== undefined && hiddenLayerIndices.has(a.layerIndex)) {
      continue;
    }
    const kind = classifyTextTagFitting(a.text);
    if (!kind) continue;
    const lName = a.layerIndex !== undefined ? layerByIndex.get(a.layerIndex)?.name ?? '' : '';
    const sys = classifyHvacLayerSystem(`${lName} ${a.text}`);
    if (systemFilter !== 'ALL' && sys !== systemFilter) continue;

    const pt = { x: a.x, y: a.y };
    const nearSize = findNearestSizeTag(pt, aspect, sizeGrid, 0.04);
    rawCandidates.push({
      id: `fit-${seq++}`,
      kind,
      label: getFittingKindLabel(kind, language),
      system: sys,
      layerIndex: a.layerIndex,
      layerName: lName || undefined,
      center: pt,
      radiusNorm: 0.008,
      sizeTag: nearSize?.sizeKey,
      source: 'TEXT_TAG',
      confidence: 0.76,
    });
  }

  // Spatial deduplication: keep highest confidence fitting per 0.011 iso neighborhood of the same kind
  rawCandidates.sort((a, b) => b.confidence - a.confidence);
  const deduped: DetectedDuctFitting[] = [];
  const cellSize = 0.011;
  const occupied = new Map<string, DetectedDuctFitting[]>();

  for (let i = 0; i < rawCandidates.length; i++) {
    const item = rawCandidates[i];
    const cx = Math.floor((item.center.x * aspect) / cellSize);
    const cy = Math.floor(item.center.y / cellSize);
    let duplicate = false;
    for (let dx = -1; dx <= 1 && !duplicate; dx++) {
      for (let dy = -1; dy <= 1 && !duplicate; dy++) {
        const bucket = occupied.get(`${item.kind}:${cx + dx},${cy + dy}`);
        if (!bucket) continue;
        for (let j = 0; j < bucket.length; j++) {
          if (isotropicDistance(item.center, bucket[j].center, aspect) < 0.011) {
            duplicate = true;
            break;
          }
        }
      }
    }
    if (duplicate) continue;

    const key = `${item.kind}:${cx},${cy}`;
    let bucket = occupied.get(key);
    if (!bucket) {
      bucket = [];
      occupied.set(key, bucket);
    }
    bucket.push(item);
    deduped.push(item);
  }

  // Group by (kind + system) for clean Schedule UI
  const groupsMap = new Map<
    string,
    {
      kind: DuctFittingKind;
      label: string;
      system: HvacSystemCategory;
      items: DetectedDuctFitting[];
      sizeCounts: Map<string, number>;
    }
  >();

  for (const f of deduped) {
    const key = `${f.kind}::${f.system}`;
    let grp = groupsMap.get(key);
    if (!grp) {
      grp = {
        kind: f.kind,
        label: f.label,
        system: f.system,
        items: [],
        sizeCounts: new Map(),
      };
      groupsMap.set(key, grp);
    }
    grp.items.push(f);
    if (f.sizeTag) {
      grp.sizeCounts.set(f.sizeTag, (grp.sizeCounts.get(f.sizeTag) ?? 0) + 1);
    }
  }

  const groups: DuctFittingGroupRow[] = Array.from(groupsMap.entries()).map(([key, g]) => {
    const sizeBreakdown = Array.from(g.sizeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([sz, cnt]) => `${sz} (${cnt})`)
      .join(', ');
    return {
      key,
      kind: g.kind,
      label: g.label,
      system: g.system,
      count: g.items.length,
      sizeBreakdown,
      items: g.items,
    };
  });

  groups.sort((a, b) => b.count - a.count);

  return {
    fittings: deduped,
    groups,
    totalCount: deduped.length,
  };
}

export interface FindMatchingSymbolsInput {
  seedPoint: NormalizedPoint;
  aspectRatio: number;
  vectorSegments: PdfVectorSegment[];
  curvePrimitives?: CadCurvePrimitive[];
  blockInstances?: CadGpuBlockInstances;
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  seedRadiusIso?: number;
  language?: AppLanguage;
}

interface ClusterSignature {
  segCount: number;
  arcCount: number;
  meanLen: number;
  maxLen: number;
  minLen: number;
  orthoPairs: number;
  diagPairs: number;
  aspectNorm: number;
  boundsNorm: NormalizedRect;
  center: NormalizedPoint;
  layerIndex?: number;
}

function buildClusterSignature(
  segs: PdfVectorSegment[],
  arcs: CadCurvePrimitive[],
  aspect: number,
  layerIndex?: number
): ClusterSignature | null {
  if (segs.length + arcs.length < 2) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let sumLen = 0;
  let minLen = Infinity;
  let maxLen = 0;
  const dirs: { ux: number; uy: number }[] = [];

  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (s.p1.x < minX) minX = s.p1.x;
    if (s.p1.y < minY) minY = s.p1.y;
    if (s.p1.x > maxX) maxX = s.p1.x;
    if (s.p1.y > maxY) maxY = s.p1.y;
    if (s.p2.x < minX) minX = s.p2.x;
    if (s.p2.y < minY) minY = s.p2.y;
    if (s.p2.x > maxX) maxX = s.p2.x;
    if (s.p2.y > maxY) maxY = s.p2.y;

    const dx = (s.p2.x - s.p1.x) * aspect;
    const dy = s.p2.y - s.p1.y;
    const len = Math.hypot(dx, dy);
    if (len > 1e-6) {
      sumLen += len;
      if (len < minLen) minLen = len;
      if (len > maxLen) maxLen = len;
      if (dirs.length < 18) dirs.push({ ux: dx / len, uy: dy / len });
    }
  }
  for (let i = 0; i < arcs.length; i++) {
    const a = arcs[i];
    if (a.cx - a.rx < minX) minX = a.cx - a.rx;
    if (a.cy - a.ry < minY) minY = a.cy - a.ry;
    if (a.cx + a.rx > maxX) maxX = a.cx + a.rx;
    if (a.cy + a.ry > maxY) maxY = a.cy + a.ry;
  }

  let orthoPairs = 0;
  let diagPairs = 0;
  for (let i = 0; i < dirs.length; i++) {
    for (let j = i + 1; j < dirs.length; j++) {
      const dot = Math.abs(dirs[i].ux * dirs[j].ux + dirs[i].uy * dirs[j].uy);
      if (dot < 0.15) orthoPairs++;
      else if (dot >= 0.6 && dot <= 0.82) diagPairs++;
    }
  }

  const bw = Math.max(0.003, maxX - minX);
  const bh = Math.max(0.003, maxY - minY);
  const shortS = Math.min(bw * aspect, bh);
  const longS = Math.max(bw * aspect, bh);

  return {
    segCount: segs.length,
    arcCount: arcs.length,
    meanLen: segs.length > 0 ? sumLen / segs.length : 0,
    maxLen: maxLen > 0 ? maxLen : 0,
    minLen: Number.isFinite(minLen) ? minLen : 0,
    orthoPairs,
    diagPairs,
    aspectNorm: longS > 1e-6 ? shortS / longS : 1,
    boundsNorm: { x: minX, y: minY, w: bw, h: bh },
    center: { x: (minX + maxX) * 0.5, y: (minY + maxY) * 0.5 },
    layerIndex,
  };
}

/**
 * "Select One, Count All" visual & CAD symbol matcher:
 * Matches either exact CAD block template instances across the entire drawing or
 * local geometric vector/arc symbol signatures (for exploded DWGs & PDFs).
 */
export function findMatchingSymbolsAcrossDrawing(
  input: FindMatchingSymbolsInput
): SymbolMatchResult | null {
  const {
    seedPoint,
    aspectRatio,
    vectorSegments,
    curvePrimitives = [],
    blockInstances,
    layers = [],
    hiddenLayerIndices,
    seedRadiusIso = 0.016,
    language = 'en',
  } = input;

  const aspect = Math.max(0.05, aspectRatio || 1);
  const layerByIndex = new Map<number, CadLayerInfo>();
  for (const l of layers) layerByIndex.set(l.index, l);

  // Fast Path 1: CAD Block Template Match
  if (blockInstances && blockInstances.instanceCount > 0) {
    const tplBoundsList = getTemplateLocalBounds(blockInstances);
    let bestInstIdx = -1;
    let bestDist = 0.028;

    for (let i = 0; i < blockInstances.instanceCount; i++) {
      const lIdx = blockInstances.instanceLayerIdx[i];
      if (hiddenLayerIndices && hiddenLayerIndices.has(lIdx)) continue;
      const tIdx = blockInstances.instanceTemplateIdx[i];
      const tb = tplBoundsList[tIdx] ?? { cx: 0, cy: 0, halfW: 0.006, halfH: 0.006 };
      const { center, radiusNorm } = transformBlockInstanceBounds(blockInstances, i, tb);
      const d = isotropicDistance(seedPoint, center, aspect);
      if (d <= Math.max(bestDist, radiusNorm * 1.4)) {
        if (d < bestDist) {
          bestDist = d;
          bestInstIdx = i;
        }
      }
    }

    if (bestInstIdx >= 0) {
      const targetTemplateIdx = blockInstances.instanceTemplateIdx[bestInstIdx];
      const tpl = blockInstances.templates[targetTemplateIdx];
      const tb = tplBoundsList[targetTemplateIdx] ?? { cx: 0, cy: 0, halfW: 0.006, halfH: 0.006 };
      const matches: SymbolMatchCandidate[] = [];

      for (let i = 0; i < blockInstances.instanceCount; i++) {
        if (blockInstances.instanceTemplateIdx[i] !== targetTemplateIdx) continue;
        const lIdx = blockInstances.instanceLayerIdx[i];
        if (hiddenLayerIndices && hiddenLayerIndices.has(lIdx)) continue;
        const { center, boundsNorm } = transformBlockInstanceBounds(blockInstances, i, tb);
        matches.push({
          center,
          layerIndex: lIdx,
          score: 1.0,
          boundsNorm,
        });
      }

      if (matches.length > 0) {
        const seedMeta = transformBlockInstanceBounds(blockInstances, bestInstIdx, tb);
        return {
          signatureLabel: tpl?.name || (language === 'ar' ? 'رمز مطابق' : 'CAD Symbol'),
          seedPoint: seedMeta.center,
          layerIndex: blockInstances.instanceLayerIdx[bestInstIdx],
          radiusNorm: seedMeta.radiusNorm,
          source: 'CAD_BLOCK',
          matches,
        };
      }
    }
  }

  // Fast Path 2: Exploded Vector & Curve Cluster Geometric Signature Match
  const seedSegs: PdfVectorSegment[] = [];
  for (let i = 0; i < vectorSegments.length; i++) {
    const s = vectorSegments[i];
    if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
      continue;
    }
    const mid = { x: (s.p1.x + s.p2.x) * 0.5, y: (s.p1.y + s.p2.y) * 0.5 };
    if (isotropicDistance(seedPoint, mid, aspect) <= seedRadiusIso) {
      const len = isotropicDistance(s.p1, s.p2, aspect);
      if (len <= seedRadiusIso * 2.5) {
        seedSegs.push(s);
        if (seedSegs.length >= 24) break;
      }
    }
  }

  const seedArcs: CadCurvePrimitive[] = [];
  for (let i = 0; i < curvePrimitives.length; i++) {
    const c = curvePrimitives[i];
    if (hiddenLayerIndices && c.layerIndex !== undefined && hiddenLayerIndices.has(c.layerIndex)) {
      continue;
    }
    if (isotropicDistance(seedPoint, { x: c.cx, y: c.cy }, aspect) <= seedRadiusIso) {
      seedArcs.push(c);
      if (seedArcs.length >= 8) break;
    }
  }

  const seedSig = buildClusterSignature(
    seedSegs,
    seedArcs,
    aspect,
    seedSegs[0]?.layerIndex ?? seedArcs[0]?.layerIndex
  );
  if (!seedSig) return null;

  // Spatial bucket index over all short candidate segments across the blueprint
  const cellSize = Math.max(0.012, seedRadiusIso * 1.15);
  const segCells = new Map<string, PdfVectorSegment[]>();
  const arcCells = new Map<string, CadCurvePrimitive[]>();
  const seedPointsList: NormalizedPoint[] = [];

  const maxSegLenAllowed = Math.max(seedRadiusIso * 2.6, seedSig.maxLen * 1.45);
  for (let i = 0; i < vectorSegments.length; i++) {
    const s = vectorSegments[i];
    if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
      continue;
    }
    if (seedSig.layerIndex !== undefined && s.layerIndex !== undefined && s.layerIndex !== seedSig.layerIndex) {
      continue;
    }
    const len = isotropicDistance(s.p1, s.p2, aspect);
    if (len > maxSegLenAllowed) continue;
    const mid = { x: (s.p1.x + s.p2.x) * 0.5, y: (s.p1.y + s.p2.y) * 0.5 };
    const key = `${Math.floor((mid.x * aspect) / cellSize)},${Math.floor(mid.y / cellSize)}`;
    let bucket = segCells.get(key);
    if (!bucket) {
      bucket = [];
      segCells.set(key, bucket);
      seedPointsList.push(mid);
    }
    bucket.push(s);
  }

  for (let i = 0; i < curvePrimitives.length; i++) {
    const a = curvePrimitives[i];
    if (hiddenLayerIndices && a.layerIndex !== undefined && hiddenLayerIndices.has(a.layerIndex)) {
      continue;
    }
    const key = `${Math.floor((a.cx * aspect) / cellSize)},${Math.floor(a.cy / cellSize)}`;
    let bucket = arcCells.get(key);
    if (!bucket) {
      bucket = [];
      arcCells.set(key, bucket);
      if (seedSegs.length === 0) seedPointsList.push({ x: a.cx, y: a.cy });
    }
    bucket.push(a);
  }

  const matches: SymbolMatchCandidate[] = [];
  const visitedCells = new Set<string>();
  const minMatchDist = Math.max(0.012, seedRadiusIso * 1.1);

  for (let i = 0; i < seedPointsList.length && matches.length < 400; i++) {
    const centerProbe = seedPointsList[i];
    const cx = Math.floor((centerProbe.x * aspect) / cellSize);
    const cy = Math.floor(centerProbe.y / cellSize);
    const cellKey = `${cx},${cy}`;
    if (visitedCells.has(cellKey)) continue;
    visitedCells.add(cellKey);

    const localSegs: PdfVectorSegment[] = [];
    const localArcs: CadCurvePrimitive[] = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const sb = segCells.get(`${cx + dx},${cy + dy}`);
        if (sb) {
          for (let k = 0; k < sb.length; k++) {
            const s = sb[k];
            const mid = { x: (s.p1.x + s.p2.x) * 0.5, y: (s.p1.y + s.p2.y) * 0.5 };
            if (isotropicDistance(centerProbe, mid, aspect) <= seedRadiusIso * 1.15) {
              localSegs.push(s);
            }
          }
        }
        const ab = arcCells.get(`${cx + dx},${cy + dy}`);
        if (ab) {
          for (let k = 0; k < ab.length; k++) {
            const a = ab[k];
            if (isotropicDistance(centerProbe, { x: a.cx, y: a.cy }, aspect) <= seedRadiusIso * 1.15) {
              localArcs.push(a);
            }
          }
        }
      }
    }

    const candSig = buildClusterSignature(localSegs, localArcs, aspect, seedSig.layerIndex);
    if (!candSig) continue;

    // Compare signatures
    const segDiff = Math.abs(candSig.segCount - seedSig.segCount) / Math.max(1, seedSig.segCount);
    if (segDiff > 0.35) continue;
    const arcDiff =
      seedSig.arcCount === 0 && candSig.arcCount === 0
        ? 0
        : Math.abs(candSig.arcCount - seedSig.arcCount) / Math.max(1, seedSig.arcCount);
    if (arcDiff > 0.5) continue;
    const lenRatio =
      seedSig.meanLen > 0
        ? Math.abs(candSig.meanLen - seedSig.meanLen) / seedSig.meanLen
        : 0;
    if (lenRatio > 0.35) continue;
    const aspectDiff = Math.abs(candSig.aspectNorm - seedSig.aspectNorm);
    if (aspectDiff > 0.28) continue;

    const orthoDiff =
      seedSig.orthoPairs + candSig.orthoPairs === 0
        ? 0
        : Math.abs(candSig.orthoPairs - seedSig.orthoPairs) /
          Math.max(1, Math.max(candSig.orthoPairs, seedSig.orthoPairs));

    const score = Math.max(
      0,
      1 - segDiff * 0.35 - arcDiff * 0.2 - lenRatio * 0.35 - aspectDiff * 0.3 - orthoDiff * 0.2
    );
    if (score < 0.78) continue;

    let tooClose = false;
    for (let m = 0; m < matches.length; m++) {
      if (isotropicDistance(candSig.center, matches[m].center, aspect) < minMatchDist) {
        tooClose = true;
        break;
      }
    }
    if (tooClose) continue;

    matches.push({
      center: candSig.center,
      layerIndex: candSig.layerIndex,
      score,
      boundsNorm: candSig.boundsNorm,
    });
  }

  // Always include seed cluster itself if not already collected
  const hasSeed = matches.some(
    (m) => isotropicDistance(m.center, seedSig.center, aspect) < minMatchDist
  );
  if (!hasSeed) {
    matches.unshift({
      center: seedSig.center,
      layerIndex: seedSig.layerIndex,
      score: 1.0,
      boundsNorm: seedSig.boundsNorm,
    });
  }

  const lName =
    seedSig.layerIndex !== undefined ? layerByIndex.get(seedSig.layerIndex)?.name : undefined;
  return {
    signatureLabel: lName
      ? `${lName} (${seedSig.segCount} segs)`
      : language === 'ar'
        ? `رمز (${seedSig.segCount} خطوط)`
        : `Symbol (${seedSig.segCount} segs)`,
    seedPoint: seedSig.center,
    layerIndex: seedSig.layerIndex,
    radiusNorm: seedRadiusIso,
    source: 'VECTOR_SIGNATURE',
    matches,
  };
}

function escapeCsvCell(val: string | number): string {
  const s = String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildFullHvacBomCsv(input: {
  projectTitle: string;
  language: AppLanguage;
  layerSummary: DuctBuySummary;
  sizeSummary: DuctSizeScheduleSummary;
  fittingSummary: DuctFittingScheduleSummary;
  selectedLayerIndices?: ReadonlySet<number>;
  systemFilter?: HvacSystemCategory | 'ALL';
  procurementOrder?: import('./hvacProcurementOrder').HvacProcurementOrderSummary;
}): { csvContent: string; filename: string } {
  const {
    projectTitle,
    language,
    layerSummary,
    sizeSummary,
    fittingSummary,
    selectedLayerIndices,
    systemFilter = 'ALL',
    procurementOrder,
  } = input;
  const t = TRANSLATIONS[language];
  const lines: string[] = [];

  lines.push(['=== DUCT LENGTHS BY LAYER ==='].map(escapeCsvCell).join(','));
  lines.push(
    [
      'Layer',
      'System',
      'Segments',
      'Wall Mode',
      `Net Length (${layerSummary.unitShort})`,
      `Buy Length (+${layerSummary.wastePercent}%) (${layerSummary.unitShort})`,
      `Sticks (${formatNumeric(layerSummary.stickLengthInUnit)} ${layerSummary.unitShort})`,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const chosenLayers = layerSummary.rows.filter((r) => {
    if (selectedLayerIndices && !selectedLayerIndices.has(r.layerIndex)) return false;
    if (systemFilter !== 'ALL' && r.system !== systemFilter) return false;
    return true;
  });

  for (const r of chosenLayers) {
    lines.push(
      [
        r.layerName,
        t.ductSystems[r.system],
        r.segmentCount,
        `÷${r.wallDivisor}`,
        formatNumeric(r.netValue),
        formatNumeric(r.buyValue),
        r.stickCount,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  lines.push('');
  lines.push(['=== DUCT SCHEDULE BY SIZE & GI SHEET AREA ==='].map(escapeCsvCell).join(','));
  lines.push(
    [
      'Duct Size',
      'Shape',
      'System',
      'SMACNA Gauge',
      `Net Length (${sizeSummary.unitShort})`,
      `Buy Length (${sizeSummary.unitShort})`,
      'GI Sheet Area (m2)',
      'Sticks',
      'Fittings',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  for (const s of sizeSummary.rows) {
    lines.push(
      [
        s.sizeKey,
        s.shape,
        t.ductSystems[s.system],
        s.gaugeLabel,
        formatNumeric(s.netLengthInUnit),
        formatNumeric(s.buyLengthInUnit),
        s.surfaceAreaSqM > 0 ? s.surfaceAreaSqM.toFixed(2) : '—',
        s.stickCount,
        s.fittingsCount,
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  lines.push('');
  lines.push(['=== DUCT FITTINGS & EQUIPMENT SCHEDULE ==='].map(escapeCsvCell).join(','));
  lines.push(['Fitting / Equipment', 'System', 'Count', 'Size Breakdown'].map(escapeCsvCell).join(','));
  if (procurementOrder && procurementOrder.mergedFittingRows.length > 0) {
    for (const f of procurementOrder.mergedFittingRows) {
      if (f.finalCount <= 0) continue;
      lines.push(
        [f.label, t.ductSystems[f.system], f.finalCount, f.sizeBreakdown || '—']
          .map(escapeCsvCell)
          .join(',')
      );
    }
  } else {
    for (const g of fittingSummary.groups) {
      lines.push(
        [g.label, t.ductSystems[g.system], g.count, g.sizeBreakdown || '—']
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  if (procurementOrder) {
    if (procurementOrder.giSheetRowsByGauge.length > 0) {
      lines.push('');
      lines.push(['=== GI SHEETS PURCHASE SCHEDULE BY SMACNA GAUGE (1.22x2.44m) ==='].map(escapeCsvCell).join(','));
      lines.push(
        ['Gauge', 'Thickness (mm)', 'Net Area (m2)', 'Buy Area (m2)', 'Standard Sheets', 'Est. Weight (kg)', 'Sizes']
          .map(escapeCsvCell)
          .join(',')
      );
      for (const g of procurementOrder.giSheetRowsByGauge) {
        lines.push(
          [
            g.gaugeLabel,
            g.thicknessMm.toFixed(2),
            g.netAreaSqM.toFixed(2),
            g.buyAreaSqM.toFixed(2),
            g.sheetCount,
            g.weightKg.toFixed(1),
            g.sizesIncluded.join(' | ') || '—',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
    }

    const includedRuns = procurementOrder.drawnRunRows.filter((r) => r.included);
    if (includedRuns.length > 0) {
      lines.push('');
      lines.push(['=== MEASURED SMART DUCT RUNS ==='].map(escapeCsvCell).join(','));
      lines.push(
        ['Run Label', 'System', 'Size', 'Elevation (mm)', 'Gauge', 'Net Length (m)', 'Buy Length (m)', 'Sticks', 'GI Area (m2)', 'Events / Fittings']
          .map(escapeCsvCell)
          .join(',')
      );
      for (const r of includedRuns) {
        lines.push(
          [
            r.label,
            t.ductSystems[r.system],
            r.sizeText,
            r.elevationMm ?? '—',
            r.gaugeLabel,
            r.netLengthMeters.toFixed(2),
            r.buyLengthMeters.toFixed(2),
            r.stickCount,
            r.buyAreaSqM > 0 ? r.buyAreaSqM.toFixed(2) : '—',
            r.eventsSummary || '—',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
    }

    if (
      procurementOrder.includeInsulation ||
      procurementOrder.includeHangersAndFlanges ||
      procurementOrder.customItems.length > 0 ||
      procurementOrder.flexTotalMeters > 0
    ) {
      lines.push('');
      lines.push(['=== CONSUMABLES, INSULATION & MOUNTING ==='].map(escapeCsvCell).join(','));
      lines.push(['Item', 'Quantity', 'Unit'].map(escapeCsvCell).join(','));
      if (procurementOrder.flexTotalMeters > 0) {
        lines.push(['Flexible Duct (Total)', procurementOrder.flexTotalMeters.toFixed(1), 'm'].map(escapeCsvCell).join(','));
        lines.push(['Flexible Duct Boxes (10m)', procurementOrder.flexBoxes10mCount, 'box'].map(escapeCsvCell).join(','));
      }
      if (procurementOrder.accessories.insulationSqM > 0) {
        lines.push(['External Duct Insulation (+5%)', procurementOrder.accessories.insulationSqM.toFixed(1), 'm2'].map(escapeCsvCell).join(','));
      }
      if (procurementOrder.accessories.hangerSetsCount > 0) {
        lines.push(
          [`Trapeze Hanger Sets (@ ${procurementOrder.hangerSpacingMeters}m)`, procurementOrder.accessories.hangerSetsCount, 'set']
            .map(escapeCsvCell)
            .join(',')
        );
        lines.push(['Threaded Rods (M8/M10)', procurementOrder.accessories.threadedRodMeters, 'm'].map(escapeCsvCell).join(','));
      }
      if (procurementOrder.accessories.flangeCornersCount > 0) {
        lines.push(['TDC Flange Corners', procurementOrder.accessories.flangeCornersCount, 'pcs'].map(escapeCsvCell).join(','));
      }
      if (procurementOrder.accessories.sealantTubesCount > 0) {
        lines.push(['Duct Sealant Tubes', procurementOrder.accessories.sealantTubesCount, 'tube'].map(escapeCsvCell).join(','));
      }
      if (procurementOrder.accessories.foilTapeRollsCount > 0) {
        lines.push(['Aluminum Foil Tape', procurementOrder.accessories.foilTapeRollsCount, 'roll'].map(escapeCsvCell).join(','));
      }
      for (const c of procurementOrder.customItems) {
        if (c.qty > 0 && c.name.trim()) {
          lines.push([c.name.trim(), c.qty, c.unit].map(escapeCsvCell).join(','));
        }
      }
    }
  }

  const safeTitle = (projectTitle || 'blueprint').replace(/[^\w\u0600-\u06FF-]+/g, '_').slice(0, 44);
  const sysSuffix = systemFilter !== 'ALL' ? `_${systemFilter}` : '';
  return {
    csvContent: '\uFEFF' + lines.join('\r\n'),
    filename: `${safeTitle}_HVAC_BOM${sysSuffix}.csv`,
  };
}
