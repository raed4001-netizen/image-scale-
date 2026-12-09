import {
  AppLanguage,
  CadCurvePrimitive,
  CadGpuBlockInstances,
  CadLayerInfo,
  CadTextAnnotation,
  DetectedDuctFitting,
  DuctBoxScanResult,
  DuctBuySummary,
  DuctFittingGroupRow,
  DuctFittingKind,
  DuctFittingScheduleSummary,
  DuctGaugeGuidelineConfig,
  DuctLayerSizeGroupRow,
  DuctSizeBreakdownRow,
  DuctSizeScheduleSummary,
  DuctVertexEvent,
  DuctWallMode,
  HvacSystemCategory,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  ProjectLayerRolesMap,
  SymbolMatchCandidate,
  SymbolMatchResult,
} from '../types/scalemeter';
import {
  DEFAULT_SHEET_LENGTH_M,
  DEFAULT_SHEET_WIDTH_M,
  formatDimMmInMeters,
  getSmacnaGaugeSpec,
  normalizeGuidelineConfig,
  resolveGaugeFromGuideline,
} from './smacnaGaugeGuideline';
import { TRANSLATIONS } from '../i18n/translations';
import {
  convertLength,
  formatNumeric,
  getScaleFactorPerHeight,
  isotropicDistance,
  resolveMinorCadArcAngles,
} from './geometry';
import {
  classifyHvacLayerSystem,
  estimateDoubleWallFactor,
  extractVectorSegmentsFromGpuBuffers,
  isDuctLayer,
  isDuctOrFlexLayer,
} from './hvacDuctTakeoff';
import type { CadWorldBounds } from './cadGeometry';
import type { DwgTextPrimitive } from './dwgEngine';
import {
  buildArcVectorSpatialIndex,
  buildCurveCenterSpatialIndex,
  classifyElbowFittingTypeFromAngleDeg,
  hasRadialDoorLeafSegment,
  hasTangentDuctWallNearArc,
  resolveCanonicalOrExactElbowDeg,
} from './smartDuctPathEngine';
import { computeDwgTextNormalizedBounds } from './calloutBoxCropEngine';

export interface ParsedDuctSize {
  sizeKey: string;
  shape: 'RECTANGULAR' | 'ROUND';
  widthMm: number;
  heightMm?: number;
  perimeterMeters: number;
}

const RECT_DUCT_SIZE_X_RE =
  /(?:^|[^\d.])(\d{2,4}(?:\.\d+)?)\s*(?:"|in)?\s*[x×*]\s*(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?(?=$|[^\d])/i;
const RECT_DUCT_SIZE_SLASH_RE =
  /(?:^|[^\d.])(\d{2,4}(?:\.\d+)?)\s*(?:"|in)?\s*\/\s*(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?(?=$|[^\d])/i;
const ROUND_DUCT_SIZE_RE =
  /(?:(?:%%c|[ØøΦ⌀])\s*(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?|(?:^|[^A-Za-z0-9])DIA(?:METER)?\.?\s*[:=]?\s*(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?|(?:^|[^A-Za-z0-9])D\s*[:=]\s*(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?|(\d{2,4}(?:\.\d+)?)\s*("|in|mm|cm)?\s*(?:%%c|[ØøΦ⌀]))/i;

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
  if (!text || text.length > 240) return null;
  if (/^\s*1\s*:\s*\d+/i.test(text)) return null;
  const sanitized = text.replace(/\b1\s*:\s*\d+\b/gi, ' ');

  const rect = RECT_DUCT_SIZE_X_RE.exec(sanitized) ?? RECT_DUCT_SIZE_SLASH_RE.exec(sanitized);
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

  const rnd = ROUND_DUCT_SIZE_RE.exec(sanitized);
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
 * Honors custom DuctGaugeGuidelineConfig (e.g. 0.50m–1.25m rules) when provided.
 */
export function getSmacnaGaugeLabel(
  maxDimMm: number,
  guideline?: DuctGaugeGuidelineConfig | null
): string {
  return resolveGaugeFromGuideline(maxDimMm, guideline);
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
    if (!trimmed || trimmed.length > 220) continue;
    const nx = Math.max(0, Math.min(1, (rt.x - paddedBounds.minX) / w));
    const ny = Math.max(0, Math.min(1, (paddedBounds.maxY - rt.y) / h));
    const exactBounds = computeDwgTextNormalizedBounds(rt, paddedBounds);
    out.push({
      text: trimmed,
      x: nx,
      y: ny,
      layerIndex: rt.layerIndex,
      ...(exactBounds
        ? {
            bounds: {
              minX: exactBounds.minX,
              minY: exactBounds.minY,
              maxX: exactBounds.maxX,
              maxY: exactBounds.maxY,
            },
            align: exactBounds.align,
            heightNorm: exactBounds.heightNorm,
            rotationRad: exactBounds.rotationRad,
          }
        : {}),
    });
    if (out.length >= maxCount) break;
  }
  return out;
}

/**
 * Un-capped DWG text extractor restricted to a local marquee box (+ margin) so drawings with
 * >8,000 TEXT/MTEXT entities never silently drop annotations inside the user's drawn box.
 */
export function extractNormalizedAnnotationsInRectFromDwgTexts(
  texts: DwgTextPrimitive[] | undefined,
  paddedBounds: CadWorldBounds | undefined,
  rect: NormalizedRect,
  padNorm = 0.04
): CadTextAnnotation[] {
  if (!texts || texts.length === 0 || !paddedBounds) return [];
  const w = Math.max(1e-9, paddedBounds.width);
  const h = Math.max(1e-9, paddedBounds.height);
  const minX = Math.min(rect.x, rect.x + rect.w) - padNorm;
  const maxX = Math.max(rect.x, rect.x + rect.w) + padNorm;
  const minY = Math.min(rect.y, rect.y + rect.h) - padNorm;
  const maxY = Math.max(rect.y, rect.y + rect.h) + padNorm;
  const out: CadTextAnnotation[] = [];
  for (let i = 0; i < texts.length; i++) {
    const rt = texts[i];
    const trimmed = rt.text?.trim();
    if (!trimmed || trimmed.length > 220) continue;
    const nx = Math.max(0, Math.min(1, (rt.x - paddedBounds.minX) / w));
    const ny = Math.max(0, Math.min(1, (paddedBounds.maxY - rt.y) / h));
    if (nx < minX || nx > maxX || ny < minY || ny > maxY) {
      const exactBounds = computeDwgTextNormalizedBounds(rt, paddedBounds);
      if (
        !exactBounds ||
        exactBounds.maxX < minX ||
        exactBounds.minX > maxX ||
        exactBounds.maxY < minY ||
        exactBounds.minY > maxY
      ) {
        continue;
      }
      out.push({
        text: trimmed,
        x: nx,
        y: ny,
        layerIndex: rt.layerIndex,
        bounds: {
          minX: exactBounds.minX,
          minY: exactBounds.minY,
          maxX: exactBounds.maxX,
          maxY: exactBounds.maxY,
        },
        align: exactBounds.align,
        heightNorm: exactBounds.heightNorm,
        rotationRad: exactBounds.rotationRad,
      });
      continue;
    }
    const exactBounds = computeDwgTextNormalizedBounds(rt, paddedBounds);
    out.push({
      text: trimmed,
      x: nx,
      y: ny,
      layerIndex: rt.layerIndex,
      ...(exactBounds
        ? {
            bounds: {
              minX: exactBounds.minX,
              minY: exactBounds.minY,
              maxX: exactBounds.maxX,
              maxY: exactBounds.maxY,
            },
            align: exactBounds.align,
            heightNorm: exactBounds.heightNorm,
            rotationRad: exactBounds.rotationRad,
          }
        : {}),
    });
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
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  layerRoles?: ProjectLayerRolesMap;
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
    gaugeGuideline,
    layerRoles,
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
    if (!includeAllLayers && lIdx !== -1 && !isDuctOrFlexLayer(lIdx, layers, layerRoles)) continue;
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
      gaugeLabel: b.widthMm > 0 ? getSmacnaGaugeLabel(b.widthMm, gaugeGuideline) : '—',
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

function classifyBlockFittingKindAndAngle(
  templateName: string,
  layerName: string
): { kind: DuctFittingKind; angleDeg?: number } | null {
  const combined = `${templateName} ${layerName}`.toUpperCase();
  const hasElbowKeyword = /(ELBOW|ELB\d|ELB[_-]|EL\d|BEND|MITER|DEG|°)/.test(combined);
  // Extract numeric elbow angle without failing on underscores/letters (e.g. ELB45, E45, 45_ELBOW, ELBOW_22.5)
  const angleMatch = combined.match(
    /(?:ELBOW|ELB|EL|BEND|MITER)?[_-\s]*(22[._]5|15|30|40|45|60|75|90|105|120|135)(?:\s*DEG|°)?(?![0-9])/
  );
  if (hasElbowKeyword || /(?:^|[^A-Z0-9])(?:ELB|EL|E|B)(22[._]5|15|30|40|45|60|75|90|105|120|135)(?![0-9])/.test(combined)) {
    const rawNumStr = angleMatch?.[1] ?? combined.match(/(?:ELB|EL|E|B)(22[._]5|15|30|40|45|60|75|90|105|120|135)(?![0-9])/)?.[1];
    if (rawNumStr) {
      const parsedDeg = parseFloat(rawNumStr.replace('_', '.'));
      const bucketKind = classifyElbowFittingTypeFromAngleDeg(parsedDeg);
      if (bucketKind) {
        return {
          kind: bucketKind,
          angleDeg: Math.round(parsedDeg + 1e-4),
        };
      }
    }
    if (/(ELBOW|BEND|MITER)/i.test(combined)) {
      return { kind: 'ELBOW_90', angleDeg: 90 };
    }
  }
  if (/(\bTEE\b|BRANCH|WYE|CROSS)/i.test(combined)) return { kind: 'TEE' };
  if (/(REDUCER|TRANSITION|TRANS\b|TAPER)/i.test(combined)) return { kind: 'REDUCER' };
  if (/(END.?CAP|\bCAP\b)/i.test(combined)) return { kind: 'END_CAP' };
  if (/(VCD|FSD|\bFD\b|\bMD\b|\bNRD\b|\bBD\b|DAMPER|LOUVER|SHUTTER)/i.test(combined)) {
    return { kind: 'DAMPER' };
  }
  if (/(FLEX)/i.test(combined)) return { kind: 'FLEX_CONN' };
  if (/(DIFFUSER|GRILLE|REGISTER|\bSAD\b|\bRAD\b|\bFAD\b|\bEAD\b|SWIRL|SLOT)/i.test(combined)) {
    return { kind: 'DIFFUSER' };
  }
  if (/(VAV|FCU|AHU|\bCAV\b|FAN|ATTENUATOR|SILENCER|PLENUM|BOX)/i.test(combined)) {
    return { kind: 'VAV_EQUIPMENT' };
  }
  return null;
}

function classifyBlockFittingKind(templateName: string, layerName: string): DuctFittingKind | null {
  return classifyBlockFittingKindAndAngle(templateName, layerName)?.kind ?? null;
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
  layerRoles?: ProjectLayerRolesMap;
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
    layerRoles,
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
      const cls = classifyBlockFittingKindAndAngle(tpl.name, lName);
      if (!cls) continue;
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
        kind: cls.kind,
        label: getFittingKindLabel(cls.kind, language),
        system: sys,
        layerIndex: lIdx,
        layerName: lName || undefined,
        center,
        radiusNorm,
        sizeTag: nearSize?.sizeKey,
        angleDeg: cls.angleDeg,
        source: 'CAD_BLOCK',
        confidence: 0.95,
        boundsNorm,
      });
    }
  }

  // 2. Curved Elbows from CadCurvePrimitive arcs on HVAC duct layers (pairing concentric inner/outer arcs!)
  interface CandMeta {
    fitting: DetectedDuctFitting;
    angleDeg?: number;
    bisX?: number;
    bisY?: number;
  }
  const candEntries: CandMeta[] = [];
  const pairedArcIndices = new Set<number>();
  const vecSpatialArc =
    curvePrimitives.length > 0 && vectorSegments.length > 0
      ? buildArcVectorSpatialIndex(vectorSegments, aspect, hiddenLayerIndices, 0.032)
      : null;
  const curveCenterSpatial =
    curvePrimitives.length > 16
      ? buildCurveCenterSpatialIndex(curvePrimitives, aspect, 0.04)
      : undefined;
  const curveCellSize = 0.04;

  for (let i = 0; i < curvePrimitives.length && candEntries.length < 3000; i++) {
    if (pairedArcIndices.has(i)) continue;
    const c = curvePrimitives[i];
    if (c.kind !== 'ARC') continue;
    if (hiddenLayerIndices && c.layerIndex !== undefined && hiddenLayerIndices.has(c.layerIndex)) {
      continue;
    }
    const lName = c.layerIndex !== undefined ? layerByIndex.get(c.layerIndex)?.name ?? '' : '';
    if (
      layers.length > 0 &&
      c.layerIndex !== undefined &&
      layerByIndex.has(c.layerIndex) &&
      !isDuctLayer(c.layerIndex, layers, layerRoles)
    ) {
      continue;
    }
    const sys = classifyHvacLayerSystem(lName);
    if (systemFilter !== 'ALL' && sys !== systemFilter) continue;

    const rIso = (c.rx * aspect + c.ry) * 0.5;
    if (rIso < 0.00045 || rIso > 0.08) continue;

    const resolvedArc = resolveMinorCadArcAngles(c.startAngle, c.endAngle);
    const sweep = resolvedArc.sweepRad;
    const deg = (sweep * 180) / Math.PI;
    const kind = classifyElbowFittingTypeFromAngleDeg(deg);
    if (!kind) continue;

    if (
      hasRadialDoorLeafSegment(
        c,
        resolvedArc.startAngle,
        resolvedArc.endAngle,
        rIso,
        vectorSegments,
        vecSpatialArc,
        aspect,
        hiddenLayerIndices
      )
    ) {
      continue;
    }

    // Pair concentric inner/outer double-wall arc mate into a single centerline elbow (O(1) spatial lookup)
    let mateIdx = -1;
    let mateR = rIso;
    let bestMateDiff = Infinity;
    const centerTol = Math.max(0.0024, rIso * 0.16);

    let mateCandidates: number[] | null = null;
    if (curveCenterSpatial) {
      const span = Math.max(1, Math.ceil(centerTol / curveCellSize));
      const cgx = Math.floor((c.cx * aspect) / curveCellSize);
      const cgy = Math.floor(c.cy / curveCellSize);
      mateCandidates = [];
      for (let gx = cgx - span; gx <= cgx + span; gx++) {
        for (let gy = cgy - span; gy <= cgy + span; gy++) {
          const list = curveCenterSpatial.get(`${gx},${gy}`);
          if (list) {
            for (let k = 0; k < list.length; k++) {
              if (list[k] > i) mateCandidates.push(list[k]);
            }
          }
        }
      }
    }

    const mateCount = mateCandidates ? mateCandidates.length : curvePrimitives.length;
    for (let k = 0; k < mateCount; k++) {
      const j = mateCandidates ? mateCandidates[k] : k;
      if (j <= i || pairedArcIndices.has(j)) continue;
      const m = curvePrimitives[j];
      if (m.kind !== 'ARC') continue;
      if (c.layerIndex !== undefined && m.layerIndex !== undefined && c.layerIndex !== m.layerIndex) {
        continue;
      }
      const mDist = Math.hypot((m.cx - c.cx) * aspect, m.cy - c.cy);
      if (mDist > centerTol) continue;
      const mRIso = (m.rx * aspect + m.ry) * 0.5;
      const dr = Math.abs(mRIso - rIso);
      if (dr < 0.00018 || dr > 0.068) continue;
      const mSweep = resolveMinorCadArcAngles(m.startAngle, m.endAngle).sweepRad;
      const mDeg = (mSweep * 180) / Math.PI;
      if (Math.abs(mDeg - deg) > 18) continue;
      if (dr < bestMateDiff) {
        bestMateDiff = dr;
        mateIdx = j;
        mateR = mRIso;
      }
    }

    if (mateIdx < 0) {
      const isVerifiedDuctLayer = isDuctLayer(c.layerIndex, layers, layerRoles);
      if (!isVerifiedDuctLayer && vectorSegments.length >= 24) {
        const hasTangentLeg = hasTangentDuctWallNearArc(
          c,
          resolvedArc.startAngle,
          resolvedArc.endAngle,
          rIso,
          vectorSegments,
          vecSpatialArc,
          aspect,
          hiddenLayerIndices
        );
        if (!hasTangentLeg) continue;
      }
    }

    const rMid = mateIdx >= 0 ? (rIso + mateR) * 0.5 : rIso;
    const cxUse = mateIdx >= 0 ? (c.cx + curvePrimitives[mateIdx].cx) * 0.5 : c.cx;
    const cyUse = mateIdx >= 0 ? (c.cy + curvePrimitives[mateIdx].cy) * 0.5 : c.cy;
    if (mateIdx >= 0) pairedArcIndices.add(mateIdx);

    const midAng = resolvedArc.startAngle + sweep * 0.5;
    const center: NormalizedPoint = {
      x: Math.max(0, Math.min(1, cxUse + Math.cos(midAng) * (rMid / aspect))),
      y: Math.max(0, Math.min(1, cyUse - Math.sin(midAng) * rMid)),
    };
    const nearSize = findNearestSizeTag(center, aspect, sizeGrid, 0.045);
    const bisX = -Math.cos(midAng);
    const bisY = Math.sin(midAng);
    const roundedDeg = Math.round(deg);
    candEntries.push({
      fitting: {
        id: `fit-${seq++}`,
        kind,
        label: getFittingKindLabel(kind, language),
        system: sys,
        layerIndex: c.layerIndex,
        layerName: lName || undefined,
        center,
        radiusNorm: Math.max(0.006, Math.min(0.028, mateIdx >= 0 ? Math.max(rIso, mateR) : rIso)),
        sizeTag: nearSize?.sizeKey,
        angleDeg: roundedDeg,
        source: 'GEOMETRY_TOPOLOGY',
        confidence: 0.88,
      },
      angleDeg: roundedDeg,
      bisX,
      bisY,
    });
  }

  for (const rc of rawCandidates) {
    candEntries.push({ fitting: rc, angleDeg: rc.angleDeg });
  }

  // 3. Vector Topology Junctions (Tees, Sharp Elbows, End Caps, Tapered Reducers) on HVAC layers
  const ductSegs: PdfVectorSegment[] = [];
  for (let i = 0; i < vectorSegments.length; i++) {
    const s = vectorSegments[i];
    if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
      continue;
    }
    const lName = s.layerIndex !== undefined ? layerByIndex.get(s.layerIndex)?.name ?? '' : '';
    if (
      layers.length > 0 &&
      s.layerIndex !== undefined &&
      layerByIndex.has(s.layerIndex) &&
      !isDuctLayer(s.layerIndex, layers, layerRoles)
    ) {
      continue;
    }
    const sys = classifyHvacLayerSystem(lName);
    if (systemFilter !== 'ALL' && sys !== systemFilter) continue;
    const len = isotropicDistance(s.p1, s.p2, aspect);
    if (len < 0.0012) continue;
    ductSegs.push(s);
    if (ductSegs.length >= 18000) break;
  }

  if (ductSegs.length >= 2) {
    interface EndpointIncident {
      segIdx: number;
      ux: number;
      uy: number;
      len: number;
      pt: NormalizedPoint;
      layerIndex?: number;
    }
    const quantScale = 1800;
    interface EndpointNodeBucket {
      key: string;
      layerKey: number;
      qx: number;
      qy: number;
      pt: NormalizedPoint;
      list: EndpointIncident[];
    }
    const nodeMap = new Map<string, EndpointNodeBucket>();
    const pushNode = (pt: NormalizedPoint, inc: EndpointIncident) => {
      const qx = Math.round(pt.x * aspect * quantScale);
      const qy = Math.round(pt.y * quantScale);
      const layerKey = inc.layerIndex ?? -1;
      const key = `${layerKey}:${qx},${qy}`;
      let bucket = nodeMap.get(key);
      if (!bucket) {
        bucket = { key, layerKey, qx, qy, pt, list: [] };
        nodeMap.set(key, bucket);
      }
      if (bucket.list.length < 8) bucket.list.push(inc);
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

    // Stitch dangling 1-incident endpoints within micro rounding gaps (<= 0.0024 iso) across nearby grid cells
    const stitchedKeys = new Set<string>();
    const stitchedGroups: Array<{ pt: NormalizedPoint; list: EndpointIncident[] }> = [];
    const stitchCellTol = 5; // 5 / 1800 = 0.00278 iso
    for (const bucketA of nodeMap.values()) {
      if (stitchedKeys.has(bucketA.key)) continue;
      if (bucketA.list.length === 1) {
        const incA = bucketA.list[0];
        let bestPartner: EndpointNodeBucket | null = null;
        let bestDist = 0.0024;
        for (let dx = -stitchCellTol; dx <= stitchCellTol; dx++) {
          for (let dy = -stitchCellTol; dy <= stitchCellTol; dy++) {
            const partner = nodeMap.get(`${bucketA.layerKey}:${bucketA.qx + dx},${bucketA.qy + dy}`);
            if (!partner || partner.key === bucketA.key || stitchedKeys.has(partner.key)) continue;
            if (partner.list.length !== 1) continue;
            const incB = partner.list[0];
            if (incB.segIdx === incA.segIdx) continue;
            const d = isotropicDistance(incA.pt, incB.pt, aspect);
            if (d <= bestDist && d <= Math.min(incA.len, incB.len) * 0.48) {
              bestDist = d;
              bestPartner = partner;
            }
          }
        }
        if (bestPartner) {
          stitchedKeys.add(bucketA.key);
          stitchedKeys.add(bestPartner.key);
          const incB = bestPartner.list[0];
          const midPt: NormalizedPoint = {
            x: (incA.pt.x + incB.pt.x) * 0.5,
            y: (incA.pt.y + incB.pt.y) * 0.5,
          };
          stitchedGroups.push({
            pt: midPt,
            list: [
              { ...incA, pt: midPt },
              { ...incB, pt: midPt },
            ],
          });
          continue;
        }
      }
      stitchedGroups.push({ pt: bucketA.pt, list: bucketA.list });
    }

    // Precompute all 2-way (and flange-touched 3/4-way non-TEE) angled corners so we can distinguish opposing tapered reducer walls vs paired parallel/tessellated elbow walls
    interface CornerInfo {
      pt: NormalizedPoint;
      layerIndex?: number;
      sys: HvacSystemCategory;
      lName: string;
      defDeg: number;
      dot: number;
      absDot: number;
      minLegLen: number;
      shortLen: number;
      longLen: number;
      bisX: number;
      bisY: number;
      d0: EndpointIncident;
      d1: EndpointIncident;
    }
    const angledCorners: CornerInfo[] = [];

    for (const grp of stitchedGroups) {
      if (candEntries.length >= 3000) break;
      const list = grp.list;
      if (list.length < 2) continue;
      const base = list[0];
      const lName =
        base.layerIndex !== undefined ? layerByIndex.get(base.layerIndex)?.name ?? '' : '';
      const sys = classifyHvacLayerSystem(lName);

      if (list.length === 3) {
        let hasStraight = false;
        let hasBranch = false;
        for (let a = 0; a < 3; a++) {
          for (let b = a + 1; b < 3; b++) {
            const pairDot = list[a].ux * list[b].ux + list[a].uy * list[b].uy;
            const dot = Math.abs(pairDot);
            if (dot >= 0.92 && pairDot < 0) {
              hasStraight = true;
            } else if (dot <= 0.45) {
              hasBranch = true;
            }
          }
        }
        if (hasStraight && hasBranch) {
          const nearSize = findNearestSizeTag(grp.pt, aspect, sizeGrid, 0.045);
          candEntries.push({
            fitting: {
              id: `fit-${seq++}`,
              kind: 'TEE',
              label: getFittingKindLabel('TEE', language),
              system: sys,
              layerIndex: base.layerIndex,
              layerName: lName || undefined,
              center: grp.pt,
              radiusNorm: 0.008,
              sizeTag: nearSize?.sizeKey,
              source: 'GEOMETRY_TOPOLOGY',
              confidence: 0.8,
            },
          });
          continue;
        }
      }

      if (list.length === 3 || list.length === 4) {
        // Non-TEE corner touched by short transverse flange / collar / miter-seam line
        let hasThroughTrunk = false;
        for (let a = 0; a < list.length && !hasThroughTrunk; a++) {
          for (let b = a + 1; b < list.length; b++) {
            const pairDot = list[a].ux * list[b].ux + list[a].uy * list[b].uy;
            if (pairDot <= -0.94 && Math.min(list[a].len, list[b].len) >= 0.005) {
              hasThroughTrunk = true;
              break;
            }
          }
        }
        if (hasThroughTrunk) continue;
        let bestPair: [EndpointIncident, EndpointIncident] | null = null;
        let bestMinLen = 0;
        for (let a = 0; a < list.length; a++) {
          for (let b = a + 1; b < list.length; b++) {
            const ml = Math.min(list[a].len, list[b].len);
            if (ml > bestMinLen) {
              bestMinLen = ml;
              bestPair = [list[a], list[b]];
            }
          }
        }
        if (!bestPair) continue;
        const [d0, d1] = bestPair;
        if (Math.min(d0.len, d1.len) < 0.0038 || Math.max(d0.len, d1.len) < 0.008) continue;
        const maxExtraLimit = Math.max(0.06, Math.min(d0.len, d1.len) * 0.95);
        const extraArmsValid = list.every(
          (item) => item === d0 || item === d1 || item.len <= maxExtraLimit
        );
        if (!extraArmsValid) continue;
        const dot = Math.max(-1, Math.min(1, d0.ux * d1.ux + d0.uy * d1.uy));
        const defDeg = (Math.acos(-dot) * 180) / Math.PI;
        if (defDeg >= 1.2 && defDeg <= 150) {
          const bx = d0.ux + d1.ux;
          const by = d0.uy + d1.uy;
          const bl = Math.hypot(bx, by) || 1;
          angledCorners.push({
            pt: grp.pt,
            layerIndex: base.layerIndex,
            sys,
            lName,
            defDeg,
            dot,
            absDot: Math.abs(dot),
            minLegLen: Math.min(d0.len, d1.len),
            shortLen: Math.min(d0.len, d1.len),
            longLen: Math.max(d0.len, d1.len),
            bisX: bx / bl,
            bisY: by / bl,
            d0,
            d1,
          });
        }
      } else if (list.length === 2) {
        const d0 = list[0];
        const d1 = list[1];
        const dot = d0.ux * d1.ux + d0.uy * d1.uy;
        const absDot = Math.abs(dot);
        if (absDot < 0.2 && Math.min(d0.len, d1.len) >= 0.0035) {
          const shortLeg = d0.len < d1.len ? d0 : d1;
          const longLeg = d0.len < d1.len ? d1 : d0;
          if (shortLeg.len <= 0.025 && longLeg.len >= shortLeg.len * 2.1) {
            const segShort = ductSegs[shortLeg.segIdx];
            const otherEnd =
              Math.hypot(segShort.p1.x - grp.pt.x, segShort.p1.y - grp.pt.y) >
              Math.hypot(segShort.p2.x - grp.pt.x, segShort.p2.y - grp.pt.y)
                ? segShort.p1
                : segShort.p2;
            const otherKey = `${shortLeg.layerIndex ?? -1}:${Math.round(otherEnd.x * aspect * quantScale)},${Math.round(otherEnd.y * quantScale)}`;
            const otherInc = nodeMap.get(otherKey);
            if (otherInc && otherInc.list.length === 2) {
              const midCap: NormalizedPoint = {
                x: (grp.pt.x + otherEnd.x) * 0.5,
                y: (grp.pt.y + otherEnd.y) * 0.5,
              };
              const nearSize = findNearestSizeTag(midCap, aspect, sizeGrid, 0.045);
              candEntries.push({
                fitting: {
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
                },
              });
              continue;
            }
          }
          if (absDot < 0.09 && Math.min(d0.len, d1.len) >= 0.008) {
            const bx = d0.ux + d1.ux;
            const by = d0.uy + d1.uy;
            const bl = Math.hypot(bx, by) || 1;
            const exactDeg90 = Math.round(
              (Math.acos(Math.max(-1, Math.min(1, -dot))) * 180) / Math.PI
            );
            const nearSize = findNearestSizeTag(grp.pt, aspect, sizeGrid, 0.045);
            candEntries.push({
              fitting: {
                id: `fit-${seq++}`,
                kind: 'ELBOW_90',
                label: getFittingKindLabel('ELBOW_90', language),
                system: sys,
                layerIndex: base.layerIndex,
                layerName: lName || undefined,
                center: grp.pt,
                radiusNorm: 0.008,
                sizeTag: nearSize?.sizeKey,
                angleDeg: exactDeg90,
                source: 'GEOMETRY_TOPOLOGY',
                confidence: 0.72,
              },
              angleDeg: exactDeg90,
              bisX: bx / bl,
              bisY: by / bl,
            });
            continue;
          }
        }
        if (Math.min(d0.len, d1.len) >= 0.0012) {
          const defDeg = (Math.acos(Math.max(-1, Math.min(1, -dot))) * 180) / Math.PI;
          if (defDeg >= 1.2 && defDeg <= 150) {
            const bx = d0.ux + d1.ux;
            const by = d0.uy + d1.uy;
            const bl = Math.hypot(bx, by) || 1;
            angledCorners.push({
              pt: grp.pt,
              layerIndex: base.layerIndex,
              sys,
              lName,
              defDeg,
              dot,
              absDot,
              minLegLen: Math.min(d0.len, d1.len),
              shortLen: Math.min(d0.len, d1.len),
              longLen: Math.max(d0.len, d1.len),
              bisX: bx / bl,
              bisY: by / bl,
              d0,
              d1,
            });
          }
        }
      }
    }

    // Pre-collapse adjacent same-direction beveled/chamfered heel facets OR multi-chord tessellated arc curves
    // (2..32 short chords, e.g. mirrored DWG arcs or PDF Bezier bends) into one logical elbow corner.
    const angledBySegIdx = new Map<number, number[]>();
    for (let i = 0; i < angledCorners.length; i++) {
      const c = angledCorners[i];
      for (const sId of [c.d0.segIdx, c.d1.segIdx]) {
        let arr = angledBySegIdx.get(sId);
        if (!arr) {
          arr = [];
          angledBySegIdx.set(sId, arr);
        }
        arr.push(i);
      }
    }
    const mergedAngledCorners: CornerInfo[] = [];
    const consumedBevelIdx = new Set<number>();

    const findAngledChainStep = (
      fromIdx: number,
      viaArm: EndpointIncident,
      visitedSet: Set<number>,
      maxSharedLen: number
    ): number => {
      if (viaArm.len > maxSharedLen) return -1;
      const n1 = angledCorners[fromIdx];
      const other1 = n1.d0.segIdx === viaArm.segIdx ? n1.d1 : n1.d0;
      const cands = angledBySegIdx.get(viaArm.segIdx) ?? [];
      for (const j of cands) {
        if (j === fromIdx || visitedSet.has(j)) continue;
        const n2 = angledCorners[j];
        if (n1.layerIndex !== undefined && n2.layerIndex !== undefined && n1.layerIndex !== n2.layerIndex) {
          continue;
        }
        const sharedAt2 = n2.d0.segIdx === viaArm.segIdx ? n2.d0 : n2.d1;
        const other2 = n2.d0.segIdx === viaArm.segIdx ? n2.d1 : n2.d0;
        const cross1 = (-other1.ux) * viaArm.uy - (-other1.uy) * viaArm.ux;
        const cross2 = (-sharedAt2.ux) * other2.uy - (-sharedAt2.uy) * other2.ux;
        if (cross1 * cross2 > 1e-6) return j;
      }
      return -1;
    };

    const resolveOuterLegLen = (arm: EndpointIncident): number => {
      if (arm.len >= 0.0045) return arm.len;
      let total = arm.len;
      let curArm = arm;
      const seenSegs = new Set<number>([arm.segIdx]);
      for (let step = 0; step < 3 && total < 0.008; step++) {
        const seg = ductSegs[curArm.segIdx];
        const farPt =
          Math.hypot(seg.p1.x - curArm.pt.x, seg.p1.y - curArm.pt.y) >
          Math.hypot(seg.p2.x - curArm.pt.x, seg.p2.y - curArm.pt.y)
            ? seg.p1
            : seg.p2;
        const qx = Math.round(farPt.x * aspect * quantScale);
        const qy = Math.round(farPt.y * quantScale);
        const nb = nodeMap.get(`${curArm.layerIndex ?? -1}:${qx},${qy}`);
        if (!nb || nb.list.length !== 2) break;
        const nextInc = nb.list[0].segIdx === curArm.segIdx ? nb.list[1] : nb.list[0];
        if (seenSegs.has(nextInc.segIdx)) break;
        const alignDot = curArm.ux * nextInc.ux + curArm.uy * nextInc.uy;
        if (alignDot < 0.992) break;
        seenSegs.add(nextInc.segIdx);
        total += nextInc.len;
        curArm = nextInc;
      }
      return total;
    };

    for (let i = 0; i < angledCorners.length; i++) {
      if (consumedBevelIdx.has(i)) continue;
      const nStart = angledCorners[i];

      const chainVisited = new Set<number>([i]);
      const backNodes: number[] = [];
      let curIdx = i;
      let backSeg = nStart.d0.segIdx;
      while (backNodes.length < 30) {
        const curN = angledCorners[curIdx];
        const arm = curN.d0.segIdx === backSeg ? curN.d0 : curN.d1;
        const nextJ = findAngledChainStep(curIdx, arm, chainVisited, 0.055);
        if (nextJ < 0 || angledCorners[nextJ].defDeg > 78) break;
        backNodes.push(nextJ);
        chainVisited.add(nextJ);
        curIdx = nextJ;
        backSeg = arm.segIdx;
      }

      const chainNodes: number[] = [...backNodes.reverse(), i];
      let fwdCurIdx = i;
      let fwdEnterSeg = nStart.d0.segIdx;
      if (backNodes.length > 0) {
        const prevB = angledCorners[chainNodes[chainNodes.length - 2]];
        if (prevB.d0.segIdx === nStart.d0.segIdx || prevB.d1.segIdx === nStart.d0.segIdx) {
          fwdEnterSeg = nStart.d0.segIdx;
        } else {
          fwdEnterSeg = nStart.d1.segIdx;
        }
      }
      while (chainNodes.length < 32) {
        const curN = angledCorners[fwdCurIdx];
        const outArm = curN.d0.segIdx === fwdEnterSeg ? curN.d1 : curN.d0;
        const stepMax = chainNodes.length === 1 ? 0.095 : 0.055;
        const nextJ = findAngledChainStep(fwdCurIdx, outArm, chainVisited, stepMax);
        if (nextJ < 0 || angledCorners[nextJ].defDeg > 78) break;
        if (chainNodes.length >= 2 && outArm.len > 0.055) break;
        chainNodes.push(nextJ);
        chainVisited.add(nextJ);
        fwdCurIdx = nextJ;
        fwdEnterSeg = outArm.segIdx;
      }

      if (chainNodes.length >= 2) {
        const nFirst = angledCorners[chainNodes[0]];
        const nSecond = angledCorners[chainNodes[1]];
        const nPrevLast = angledCorners[chainNodes[chainNodes.length - 2]];
        const nLast = angledCorners[chainNodes[chainNodes.length - 1]];

        const firstSharedSeg =
          nFirst.d0.segIdx === nSecond.d0.segIdx || nFirst.d0.segIdx === nSecond.d1.segIdx
            ? nFirst.d0.segIdx
            : nFirst.d1.segIdx;
        const lastSharedSeg =
          nLast.d0.segIdx === nPrevLast.d0.segIdx || nLast.d0.segIdx === nPrevLast.d1.segIdx
            ? nLast.d0.segIdx
            : nLast.d1.segIdx;

        const outer1 = nFirst.d0.segIdx === firstSharedSeg ? nFirst.d1 : nFirst.d0;
        const outer2 = nLast.d0.segIdx === lastSharedSeg ? nLast.d1 : nLast.d0;
        const firstSharedArm = nFirst.d0.segIdx === firstSharedSeg ? nFirst.d0 : nFirst.d1;
        const sumTurn = chainNodes.reduce((acc, idx) => acc + angledCorners[idx].defDeg, 0);
        const effLen1 = resolveOuterLegLen(outer1);
        const effLen2 = resolveOuterLegLen(outer2);
        const minOuter = Math.min(effLen1, effLen2);
        const isTwoNodeValid =
          chainNodes.length > 2 ||
          (Math.max(nFirst.defDeg, nLast.defDeg) <= 78 &&
            firstSharedArm.len <= Math.max(effLen1, effLen2) * 1.15);

        if (minOuter >= 0.0045 && sumTurn >= 12 && sumTurn <= 155 && isTwoNodeValid) {
          for (const idx of chainNodes) consumedBevelIdx.add(idx);
          const dotComb = Math.max(-1, Math.min(1, outer1.ux * outer2.ux + outer1.uy * outer2.uy));
          const combDeg = (Math.acos(-dotComb) * 180) / Math.PI;
          if (combDeg >= 12 && combDeg <= 150 && Math.abs(combDeg - sumTurn) <= 24) {
            const midNode = angledCorners[chainNodes[Math.floor(chainNodes.length / 2)]];
            const denom = outer1.ux * outer2.uy - outer1.uy * outer2.ux;
            let apexPt: NormalizedPoint =
              chainNodes.length === 2
                ? { x: (nFirst.pt.x + nLast.pt.x) * 0.5, y: (nFirst.pt.y + nLast.pt.y) * 0.5 }
                : midNode.pt;
            if (Math.abs(denom) > 0.15) {
              const dxIso = (nLast.pt.x - nFirst.pt.x) * aspect;
              const dyIso = nLast.pt.y - nFirst.pt.y;
              const t1 = (dxIso * outer2.uy - dyIso * outer2.ux) / denom;
              if (Math.abs(t1) <= 0.14) {
                apexPt = {
                  x: Math.max(0, Math.min(1, nFirst.pt.x + (outer1.ux * t1) / aspect)),
                  y: Math.max(0, Math.min(1, nFirst.pt.y + outer1.uy * t1)),
                };
              }
            }
            const bx = outer1.ux + outer2.ux;
            const by = outer1.uy + outer2.uy;
            const bl = Math.hypot(bx, by) || 1;
            mergedAngledCorners.push({
              pt: chainNodes.length >= 3 ? midNode.pt : apexPt,
              layerIndex: nFirst.layerIndex,
              sys: nFirst.sys,
              lName: nFirst.lName,
              defDeg: combDeg,
              dot: dotComb,
              absDot: Math.abs(dotComb),
              minLegLen: minOuter,
              shortLen: minOuter,
              longLen: Math.max(outer1.len, outer2.len),
              bisX: bx / bl,
              bisY: by / bl,
              d0: outer1,
              d1: outer2,
            });
            continue;
          }
        }
      }

      consumedBevelIdx.add(i);
      if (nStart.minLegLen >= 0.004 && nStart.defDeg >= 12 && nStart.defDeg <= 150) {
        mergedAngledCorners.push(nStart);
      }
    }

    // Classify angled corners cleanly into REDUCER (opposing converging/diverging taper cheeks) vs 12°..150° ELBOW
    const usedAngled = new Set<number>();
    for (let i = 0; i < mergedAngledCorners.length && candEntries.length < 3000; i++) {
      if (usedAngled.has(i)) continue;
      const a = mergedAngledCorners[i];
      if (a.defDeg < 12 || a.defDeg > 150) continue;

      let pairedElbowIdx = -1;
      let pairedElbowDist = Infinity;
      let isOpposingReducer = false;
      for (let j = i + 1; j < mergedAngledCorners.length; j++) {
        if (usedAngled.has(j)) continue;
        const b = mergedAngledCorners[j];
        if (a.layerIndex !== undefined && b.layerIndex !== undefined && a.layerIndex !== b.layerIndex) {
          continue;
        }
        const dist = isotropicDistance(a.pt, b.pt, aspect);
        if (dist > 0.085) continue;
        const degDiff = Math.abs(a.defDeg - b.defDeg);
        const bisDot = a.bisX * b.bisX + a.bisY * b.bisY;
        if (
          dist <= 0.05 &&
          degDiff <= 16 &&
          bisDot < -0.25 &&
          a.defDeg < 38 &&
          Math.min(a.minLegLen, b.minLegLen) < 0.022
        ) {
          isOpposingReducer = true;
          usedAngled.add(j);
          break;
        }
        const canPair =
          (dist <= 0.05 && degDiff <= 16 && bisDot >= 0.45) ||
          (dist <= 0.085 && degDiff <= 14 && bisDot >= 0.72);
        if (canPair && dist < pairedElbowDist) {
          pairedElbowDist = dist;
          pairedElbowIdx = j;
        }
      }

      if (isOpposingReducer) {
        usedAngled.add(i);
        const nearSize = findNearestSizeTag(a.pt, aspect, sizeGrid, 0.045);
        candEntries.push({
          fitting: {
            id: `fit-${seq++}`,
            kind: 'REDUCER',
            label: getFittingKindLabel('REDUCER', language),
            system: a.sys,
            layerIndex: a.layerIndex,
            layerName: a.lName || undefined,
            center: a.pt,
            radiusNorm: 0.008,
            sizeTag: nearSize?.sizeKey,
            source: 'GEOMETRY_TOPOLOGY',
            confidence: 0.74,
          },
        });
        continue;
      }

      if (pairedElbowIdx >= 0) {
        const b = mergedAngledCorners[pairedElbowIdx];
        usedAngled.add(i);
        usedAngled.add(pairedElbowIdx);
        const avgDeg = (a.defDeg + b.defDeg) * 0.5;
        const roundedAvgDeg = Math.round(avgDeg);
        const elbowKind = classifyElbowFittingTypeFromAngleDeg(avgDeg);
        if (elbowKind) {
          const midPt: NormalizedPoint = {
            x: (a.pt.x + b.pt.x) * 0.5,
            y: (a.pt.y + b.pt.y) * 0.5,
          };
          const nearSize = findNearestSizeTag(midPt, aspect, sizeGrid, 0.045);
          candEntries.push({
            fitting: {
              id: `fit-${seq++}`,
              kind: elbowKind,
              label: getFittingKindLabel(elbowKind, language),
              system: a.sys,
              layerIndex: a.layerIndex,
              layerName: a.lName || undefined,
              center: midPt,
              radiusNorm: Math.max(0.008, Math.min(0.025, isotropicDistance(a.pt, b.pt, aspect) * 0.65)),
              sizeTag: nearSize?.sizeKey,
              angleDeg: roundedAvgDeg,
              source: 'GEOMETRY_TOPOLOGY',
              confidence: 0.76,
            },
            angleDeg: roundedAvgDeg,
            bisX: a.bisX,
            bisY: a.bisY,
          });
        }
      } else if (a.dot < -0.82 && a.dot > -0.96 && a.minLegLen < 0.014 && a.defDeg < 26) {
        // Shallow unpaired taper cheek (< 26°, very short cheek)
        const nearSize = findNearestSizeTag(a.pt, aspect, sizeGrid, 0.045);
        candEntries.push({
          fitting: {
            id: `fit-${seq++}`,
            kind: 'REDUCER',
            label: getFittingKindLabel('REDUCER', language),
            system: a.sys,
            layerIndex: a.layerIndex,
            layerName: a.lName || undefined,
            center: a.pt,
            radiusNorm: 0.008,
            sizeTag: nearSize?.sizeKey,
            source: 'GEOMETRY_TOPOLOGY',
            confidence: 0.7,
          },
        });
      } else if (a.minLegLen >= 0.0045 && a.defDeg >= 12 && a.defDeg <= 150) {
        const elbowKind = classifyElbowFittingTypeFromAngleDeg(a.defDeg);
        const roundedDeg = Math.round(a.defDeg);
        if (elbowKind) {
          const nearSize = findNearestSizeTag(a.pt, aspect, sizeGrid, 0.045);
          candEntries.push({
            fitting: {
              id: `fit-${seq++}`,
              kind: elbowKind,
              label: getFittingKindLabel(elbowKind, language),
              system: a.sys,
              layerIndex: a.layerIndex,
              layerName: a.lName || undefined,
              center: a.pt,
              radiusNorm: 0.008,
              sizeTag: nearSize?.sizeKey,
              angleDeg: roundedDeg,
              source: 'GEOMETRY_TOPOLOGY',
              confidence: 0.72,
            },
            angleDeg: roundedDeg,
            bisX: a.bisX,
            bisY: a.bisY,
          });
        }
      }
    }
  }

  // 4. HVAC Equipment / Damper / Diffuser Text Annotations
  for (let i = 0; i < textAnnotations.length && candEntries.length < 3000; i++) {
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
    candEntries.push({
      fitting: {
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
      },
    });
  }

  // 5. Spatial deduplication: group ALL elbow kinds together and merge double-wall mates (up to 0.085 iso when bisectors match)
  candEntries.sort((a, b) => b.fitting.confidence - a.fitting.confidence);
  const isElbowKind = (k: DuctFittingKind) =>
    k === 'ELBOW_90' || k === 'ELBOW_60' || k === 'ELBOW_45' || k === 'ELBOW_30';

  const deduped: DetectedDuctFitting[] = [];
  const cellSize = 0.015;
  const occupied = new Map<string, CandMeta[]>();

  for (let i = 0; i < candEntries.length; i++) {
    const entry = candEntries[i];
    const item = entry.fitting;
    const bucketKind = isElbowKind(item.kind) ? 'ELBOW_ANY' : item.kind;
    const cx = Math.floor((item.center.x * aspect) / cellSize);
    const cy = Math.floor(item.center.y / cellSize);
    const searchCells = isElbowKind(item.kind) ? 6 : 1;
    let duplicate = false;

    for (let dx = -searchCells; dx <= searchCells && !duplicate; dx++) {
      for (let dy = -searchCells; dy <= searchCells && !duplicate; dy++) {
        const bucket = occupied.get(`${bucketKind}:${cx + dx},${cy + dy}`);
        if (!bucket) continue;
        for (let j = 0; j < bucket.length; j++) {
          const prevEntry = bucket[j];
          const prev = prevEntry.fitting;
          const d = isotropicDistance(item.center, prev.center, aspect);
          if (bucketKind !== 'ELBOW_ANY') {
            if (d < 0.011) {
              duplicate = true;
              break;
            }
          } else {
            if (d < 0.015) {
              duplicate = true;
              break;
            }
            if (d < 0.085) {
              const angDiff =
                entry.angleDeg !== undefined && prevEntry.angleDeg !== undefined
                  ? Math.abs(entry.angleDeg - prevEntry.angleDeg)
                  : 0;
              const bisDot =
                entry.bisX !== undefined &&
                prevEntry.bisX !== undefined &&
                entry.bisY !== undefined &&
                prevEntry.bisY !== undefined
                  ? entry.bisX * prevEntry.bisX + entry.bisY * prevEntry.bisY
                  : 1;
              if ((d < 0.044 && angDiff <= 22 && bisDot >= 0.35) || (angDiff <= 14 && bisDot >= 0.72)) {
                duplicate = true;
                break;
              }
            }
          }
        }
      }
    }
    if (duplicate) continue;

    const key = `${bucketKind}:${cx},${cy}`;
    let bucket = occupied.get(key);
    if (!bucket) {
      bucket = [];
      occupied.set(key, bucket);
    }
    bucket.push(entry);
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
      angleCounts: Map<number, number>;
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
        angleCounts: new Map(),
      };
      groupsMap.set(key, grp);
    }
    grp.items.push(f);
    if (f.sizeTag) {
      grp.sizeCounts.set(f.sizeTag, (grp.sizeCounts.get(f.sizeTag) ?? 0) + 1);
    }
    if (isElbowKind(f.kind) && f.angleDeg !== undefined) {
      const dispDeg = resolveCanonicalOrExactElbowDeg(f.kind as any, f.angleDeg);
      grp.angleCounts.set(dispDeg, (grp.angleCounts.get(dispDeg) ?? 0) + 1);
    }
  }

  const nominalDegForKind = (k: DuctFittingKind): number | null => {
    switch (k) {
      case 'ELBOW_30':
        return 30;
      case 'ELBOW_45':
        return 45;
      case 'ELBOW_60':
        return 60;
      case 'ELBOW_90':
        return 90;
      default:
        return null;
    }
  };

  const groups: DuctFittingGroupRow[] = Array.from(groupsMap.entries()).map(([key, g]) => {
    const sizeBreakdownParts = Array.from(g.sizeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([sz, cnt]) => `${sz} (${cnt})`);
    const nom = nominalDegForKind(g.kind);
    const hasCustomAngle =
      nom !== null && Array.from(g.angleCounts.keys()).some((d) => d !== nom);
    if (hasCustomAngle) {
      const angleSummary = Array.from(g.angleCounts.entries())
        .sort((a, b) => b[0] - a[0])
        .map(([d, cnt]) => `${d}° (${cnt})`)
        .join(', ');
      if (angleSummary) sizeBreakdownParts.push(angleSummary);
    }
    return {
      key,
      kind: g.kind,
      label: g.label,
      system: g.system,
      count: g.items.length,
      sizeBreakdown: sizeBreakdownParts.join(', '),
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
  layerSizeGroups?: DuctLayerSizeGroupRow[];
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  sheetWidthM?: number;
  sheetLengthM?: number;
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
    layerSizeGroups = [],
    gaugeGuideline,
    sheetWidthM = DEFAULT_SHEET_WIDTH_M,
    sheetLengthM = DEFAULT_SHEET_LENGTH_M,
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
      lines.push(
        [
          `=== GI SHEETS PURCHASE SCHEDULE BY SMACNA GAUGE (${sheetWidthM.toFixed(2)}x${sheetLengthM.toFixed(2)}m) ===`,
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      lines.push(
        [
          'Gauge',
          'Thickness (mm)',
          'SMACNA Weight (kg/m2)',
          'SMACNA Weight (lb/ft2)',
          'Net Area (m2)',
          'Buy Area (m2)',
          'Standard Sheets',
          'Est. Weight (kg)',
          'Sizes',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      for (const g of procurementOrder.giSheetRowsByGauge) {
        const spec = getSmacnaGaugeSpec(g.gaugeLabel);
        lines.push(
          [
            g.gaugeLabel,
            g.thicknessMm.toFixed(2),
            spec ? spec.kgPerSqM.toFixed(2) : '—',
            spec ? spec.lbPerSqFt.toFixed(3) : '—',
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

    if (gaugeGuideline) {
      const normGuide = normalizeGuidelineConfig(gaugeGuideline);
      lines.push('');
      lines.push(['=== DUCT GAUGE GUIDELINE (SMACNA) ==='].map(escapeCsvCell).join(','));
      lines.push(
        ['Max Duct Size (m)', 'Max Duct Size (mm)', 'Gauge', 'Thickness (mm)', 'Weight (kg/m2)', 'Weight (lb/ft2)']
          .map(escapeCsvCell)
          .join(',')
      );
      for (const rule of normGuide.rules) {
        const spec = getSmacnaGaugeSpec(rule.gaugeLabel);
        lines.push(
          [
            `<= ${formatDimMmInMeters(rule.maxDimMm)} m`,
            `<= ${rule.maxDimMm}`,
            rule.gaugeLabel,
            spec ? spec.thicknessMm.toFixed(2) : '—',
            spec ? spec.kgPerSqM.toFixed(2) : '—',
            spec ? spec.lbPerSqFt.toFixed(3) : '—',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      }
      const upperSpec = getSmacnaGaugeSpec(normGuide.upperGaugeLabel);
      const maxRuleMm = normGuide.rules[normGuide.rules.length - 1]?.maxDimMm ?? 1250;
      lines.push(
        [
          `> ${formatDimMmInMeters(maxRuleMm)} m`,
          `> ${maxRuleMm}`,
          normGuide.upperGaugeLabel,
          upperSpec ? upperSpec.thicknessMm.toFixed(2) : '—',
          upperSpec ? upperSpec.kgPerSqM.toFixed(2) : '—',
          upperSpec ? upperSpec.lbPerSqFt.toFixed(3) : '—',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    const includedRuns = procurementOrder.drawnRunRows.filter((r) => r.included);
    if (includedRuns.length > 0) {
      lines.push('');
      lines.push(['=== MEASURED SMART DUCT RUNS ==='].map(escapeCsvCell).join(','));
      lines.push(
        [
          'Line #',
          'Option Group',
          'Status',
          'Run Label',
          'System',
          'Size',
          'Elevation (mm)',
          'Gauge',
          'Net Length (m)',
          'Buy Length (m)',
          'Sticks',
          'GI Area (m2)',
          'Est. Weight (kg)',
          'Events / Fittings',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
      for (const r of includedRuns) {
        lines.push(
          [
            `#${r.lineNumber}`,
            r.optionGroup,
            r.exportStatus === 'EXPORTED' ? 'Done' : 'Not Done',
            r.label,
            t.ductSystems[r.system],
            r.sizeText,
            r.elevationMm ?? '—',
            r.gaugeLabel,
            r.netLengthMeters.toFixed(2),
            r.buyLengthMeters.toFixed(2),
            r.stickCount,
            r.buyAreaSqM > 0 ? r.buyAreaSqM.toFixed(2) : '—',
            r.buyWeightKg && r.buyWeightKg > 0 ? r.buyWeightKg.toFixed(1) : '—',
            r.eventsSummary || '—',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
        const showSegBreakdown =
          r.segments &&
          (r.segments.length > 1 || r.segments.some((s) => s.name || s.info || s.hasOverride));
        if (showSegBreakdown) {
          for (const seg of r.segments) {
            const segLabel = `  -> S${seg.segmentIndex + 1}${seg.name ? ` · ${seg.name}` : ''}`;
            lines.push(
              [
                '',
                r.optionGroup,
                '',
                segLabel,
                t.ductSystems[r.system],
                seg.sizeText,
                seg.elevationMm ?? '—',
                seg.gaugeLabel,
                seg.netLengthMeters.toFixed(2),
                seg.buyLengthMeters.toFixed(2),
                '',
                seg.buyAreaSqM > 0 ? seg.buyAreaSqM.toFixed(2) : '—',
                seg.buyWeightKg && seg.buyWeightKg > 0 ? seg.buyWeightKg.toFixed(1) : '—',
                seg.info || (seg.cfm ? `${seg.cfm} CFM` : '—'),
              ]
                .map(escapeCsvCell)
                .join(',')
            );
          }
        }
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

  if (layerSizeGroups.length > 0) {
    lines.push('');
    lines.push(['=== LAYER x DUCT SIZE BULK SCAN SUMMARY ==='].map(escapeCsvCell).join(','));
    lines.push(
      [
        'Layer',
        'System',
        'Duct Size',
        'Shape',
        'SMACNA Gauge',
        'Runs',
        `Net Length (${sizeSummary.unitShort})`,
        `Buy Length (${sizeSummary.unitShort})`,
        'Sticks',
        'GI Area (m2)',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
    for (const g of layerSizeGroups) {
      lines.push(
        [
          g.layerName,
          t.ductSystems[g.system],
          g.sizeTag,
          g.shape,
          g.gaugeLabel,
          g.runCount,
          formatNumeric(g.netLengthInUnit),
          formatNumeric(g.buyLengthInUnit),
          g.stickCount,
          g.surfaceAreaSqM > 0 ? g.surfaceAreaSqM.toFixed(2) : '—',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }
  }

  const safeTitle = (projectTitle || 'blueprint').replace(/[^\w\u0600-\u06FF-]+/g, '_').slice(0, 44);
  const sysSuffix = systemFilter !== 'ALL' ? `_${systemFilter}` : '';
  return {
    csvContent: '\uFEFF' + lines.join('\r\n'),
    filename: `${safeTitle}_HVAC_BOM${sysSuffix}.csv`,
  };
}

interface CenterlinePiece {
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  layerIndex?: number;
  widthIso: number;
  isDoubleWall: boolean;
  angleRad: number;
  lenIso: number;
}

const SYSTEM_COLORS: Record<HvacSystemCategory, string> = {
  SUPPLY: '#00E5FF',
  RETURN: '#A78BFA',
  EXHAUST: '#F59E0B',
  FRESH: '#34D399',
  FLEX: '#F472B6',
  MAIN_DUCT: '#38BDF8',
  OTHER: '#38BDF8',
};

/**
 * Scans full-resolution CAD vectors (bypassing snap limits) within a marquee box and/or
 * chosen layers, pairs opposing double-wall duct lines into centerlines, bridges broken runs
 * across dampers/fittings, reads nearby duct sizes (`600x300`, `Ø250`), estimates GI area,
 * and returns ready-to-commit duct runs grouped by Layer × Duct Size.
 */
export function scanBulkDuctPolylinesAndCenterlines(input: {
  projectId: string;
  pageIndex: number;
  segments?: PdfVectorSegment[];
  gpuLineCoords?: Float32Array;
  gpuLineLayers?: Uint16Array;
  gpuLineVertexCount?: number;
  gpuBlockInstances?: CadGpuBlockInstances;
  layers?: CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  textAnnotations?: CadTextAnnotation[];
  hiddenLayerIndices?: ReadonlySet<number>;
  targetLayerIndices?: ReadonlySet<number>;
  boundsRect?: NormalizedRect;
  includeAllLayers?: boolean;
  calibration?: PageCalibration;
  pageWidthPx: number;
  pageHeightPx: number;
  displayUnit: MeasurementUnit;
  wastePercent: number;
  stickLengthMeters: number;
  language: AppLanguage;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
}): DuctBoxScanResult {
  const {
    projectId,
    pageIndex,
    segments: fallbackSegments = [],
    gpuLineCoords,
    gpuLineLayers,
    gpuLineVertexCount,
    gpuBlockInstances,
    layers = [],
    layerRoles,
    textAnnotations = [],
    hiddenLayerIndices,
    targetLayerIndices,
    boundsRect,
    includeAllLayers = false,
    calibration,
    pageWidthPx,
    pageHeightPx,
    displayUnit,
    wastePercent,
    stickLengthMeters,
    language,
    gaugeGuideline,
  } = input;

  const t = TRANSLATIONS[language];
  const aspect = Math.max(0.1, pageWidthPx / Math.max(1, pageHeightPx));
  const scalePerHeight = calibration ? getScaleFactorPerHeight(calibration, displayUnit) : null;
  const mmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const calibrated = Boolean(scalePerHeight && scalePerHeight > 0);
  const unitShort = calibrated ? t.units[displayUnit].short : 'px';
  const wasteMul = 1 + Math.max(0, wastePercent) / 100;
  const stickInUnit = calibrated
    ? convertLength(Math.max(0.1, stickLengthMeters), 'm', displayUnit)
    : 0;

  const layerByIdx = new Map<number, CadLayerInfo>();
  for (const l of layers) layerByIdx.set(l.index, l);

  const { segments: rawVectors, totalScannedVectors } = extractVectorSegmentsFromGpuBuffers({
    gpuLineCoords,
    gpuLineLayers,
    gpuLineVertexCount,
    gpuBlockInstances,
    hiddenLayerIndices,
    targetLayerIndices,
    boundsRect,
    aspectRatio: aspect,
    fallbackSegments,
    maxSegments: 45000,
  });

  // Group vectors by layer
  const byLayer = new Map<number, PdfVectorSegment[]>();
  for (let i = 0; i < rawVectors.length; i++) {
    const s = rawVectors[i];
    const lIdx = s.layerIndex ?? -1;
    if (!includeAllLayers && !targetLayerIndices && lIdx !== -1) {
      if (!isDuctOrFlexLayer(lIdx, layers, layerRoles)) continue;
    }
    let arr = byLayer.get(lIdx);
    if (!arr) {
      arr = [];
      byLayer.set(lIdx, arr);
    }
    arr.push(s);
  }

  // Index parsed size annotations once
  const parsedTags: Array<{
    pt: NormalizedPoint;
    parsed: NonNullable<ReturnType<typeof parseDuctSizeTag>>;
    rawText: string;
    layerIndex?: number;
  }> = [];
  for (let i = 0; i < textAnnotations.length; i++) {
    const ann = textAnnotations[i];
    const parsed = parseDuctSizeTag(ann.text);
    if (!parsed) continue;
    parsedTags.push({
      pt: { x: ann.x, y: ann.y },
      parsed,
      rawText: ann.text,
      layerIndex: ann.layerIndex,
    });
  }

  const runs: MeasurementItem[] = [];
  let pairedDoubleWallCount = 0;
  let bridgedGapCount = 0;
  let matchedSizeCount = 0;

  const minWallGapIso = mmPerHeight && mmPerHeight > 0 ? 75 / mmPerHeight : 0.0018;
  const maxWallGapIso = mmPerHeight && mmPerHeight > 0 ? 3000 / mmPerHeight : 0.065;
  const baseSnapTolIso = 0.0065;
  const maxGapBridgeIso = 0.024;

  const nowTs = Date.now();
  let runSeq = 0;

  // Group aggregation by Layer x Size
  const groupAcc = new Map<
    string,
    {
      layerIndex?: number;
      layerName: string;
      system: HvacSystemCategory;
      sizeTag: string;
      shape: 'RECTANGULAR' | 'ROUND';
      widthMm: number;
      heightMm?: number;
      perimeterM: number;
      runCount: number;
      netLengthInUnit: number;
      netLengthMeters: number;
    }
  >();

  for (const [lIdx, segs] of byLayer.entries()) {
    if (segs.length === 0) continue;
    const layerName =
      lIdx >= 0
        ? layerByIdx.get(lIdx)?.name ?? `Layer ${lIdx}`
        : language === 'ar'
          ? 'غير مصنف'
          : 'Unassigned';
    const system = classifyHvacLayerSystem(layerName);

    // Filter meaningful duct segments (skip tiny ticks < 0.0012 unless lots of small arc steps)
    const cleanSegs = segs.filter((s) => s.lengthNorm >= 0.0012);
    if (cleanSegs.length === 0) continue;

    // 1. Pair opposing double-wall duct walls into centerline segments
    const n = cleanSegs.length;
    const consumed = new Uint8Array(n);
    const pieces: CenterlinePiece[] = [];

    // Precompute segment orientation [0..PI) & unit vector in iso coords
    const segGeom = cleanSegs.map((s) => {
      const dx = (s.p2.x - s.p1.x) * aspect;
      const dy = s.p2.y - s.p1.y;
      const len = Math.hypot(dx, dy) || 1e-9;
      let ang = Math.atan2(dy, dx);
      if (ang < 0) ang += Math.PI;
      if (ang >= Math.PI) ang -= Math.PI;
      return {
        ax: s.p1.x * aspect,
        ay: s.p1.y,
        bx: s.p2.x * aspect,
        by: s.p2.y,
        ux: dx / len,
        uy: dy / len,
        len,
        ang,
        bucket: Math.floor((ang / Math.PI) * 12) % 12,
      };
    });

    const buckets: number[][] = Array.from({ length: 12 }, () => []);
    for (let i = 0; i < n; i++) {
      buckets[segGeom[i].bucket].push(i);
    }

    for (let i = 0; i < n; i++) {
      if (consumed[i]) continue;
      const gi = segGeom[i];
      if (gi.len < 0.0025) continue;

      let bestJ = -1;
      let bestScore = Infinity;
      let bestOverlapLo = 0;
      let bestOverlapHi = 0;
      let bestPerp = 0;

      // Search same & adjacent orientation buckets
      for (let db = -1; db <= 1; db++) {
        const bIdx = (gi.bucket + db + 12) % 12;
        const candList = buckets[bIdx];
        for (let ci = 0; ci < candList.length; ci++) {
          const j = candList[ci];
          if (j <= i || consumed[j]) continue;
          const gj = segGeom[j];

          const dot = Math.abs(gi.ux * gj.ux + gi.uy * gj.uy);
          if (dot < 0.965) continue; // within ~15°

          // Signed perpendicular distance from gj midpoint to gi line
          const mx = (gj.ax + gj.bx) * 0.5 - gi.ax;
          const my = (gj.ay + gj.by) * 0.5 - gi.ay;
          const perpSigned = gi.ux * my - gi.uy * mx;
          const perp = Math.abs(perpSigned);
          if (perp < minWallGapIso || perp > maxWallGapIso) continue;

          // Project gj endpoints onto gi axis
          const tA = (gj.ax - gi.ax) * gi.ux + (gj.ay - gi.ay) * gi.uy;
          const tB = (gj.bx - gi.ax) * gi.ux + (gj.by - gi.ay) * gi.uy;
          const jLo = Math.min(tA, tB);
          const jHi = Math.max(tA, tB);
          const overlapLo = Math.max(0, jLo);
          const overlapHi = Math.min(gi.len, jHi);
          const overlap = overlapHi - overlapLo;
          const minLen = Math.min(gi.len, gj.len);
          if (overlap < Math.max(0.002, minLen * 0.3)) continue;

          const lenRatioPenalty = Math.abs(gi.len - gj.len) * 0.35;
          const score = perp + lenRatioPenalty - overlap * 0.1;
          if (score < bestScore) {
            bestScore = score;
            bestJ = j;
            bestOverlapLo = overlapLo;
            bestOverlapHi = overlapHi;
            bestPerp = perpSigned;
          }
        }
      }

      if (bestJ >= 0) {
        consumed[i] = 1;
        consumed[bestJ] = 1;
        pairedDoubleWallCount++;
        // Offset along perpendicular vector (-uy, ux) by half perpSigned
        const nx = -gi.uy * bestPerp * 0.5;
        const ny = gi.ux * bestPerp * 0.5;
        const c1x = (gi.ax + gi.ux * bestOverlapLo + nx) / aspect;
        const c1y = gi.ay + gi.uy * bestOverlapLo + ny;
        const c2x = (gi.ax + gi.ux * bestOverlapHi + nx) / aspect;
        const c2y = gi.ay + gi.uy * bestOverlapHi + ny;
        const clen = Math.hypot((c2x - c1x) * aspect, c2y - c1y);
        if (clen >= 0.0015) {
          pieces.push({
            p1: { x: c1x, y: c1y },
            p2: { x: c2x, y: c2y },
            layerIndex: lIdx >= 0 ? lIdx : undefined,
            widthIso: Math.abs(bestPerp),
            isDoubleWall: true,
            angleRad: gi.ang,
            lenIso: clen,
          });
        }
      }
    }

    // Add unpaired non-endcap segments as single-line duct runs (filtering tiny cap lines across paired width)
    for (let i = 0; i < n; i++) {
      if (consumed[i]) continue;
      const gi = segGeom[i];
      if (gi.len < 0.003) continue;
      pieces.push({
        p1: cleanSegs[i].p1,
        p2: cleanSegs[i].p2,
        layerIndex: lIdx >= 0 ? lIdx : undefined,
        widthIso: 0,
        isDoubleWall: false,
        angleRad: gi.ang,
        lenIso: gi.len,
      });
    }

    // 2. Chain centerlines into polylines and bridge fitting/damper breaks
    const usedPiece = new Uint8Array(pieces.length);
    // Sort longer pieces first as strong chain seeds
    const order = pieces.map((_, idx) => idx).sort((a, b) => pieces[b].lenIso - pieces[a].lenIso);

    for (const seedIdx of order) {
      if (usedPiece[seedIdx]) continue;
      usedPiece[seedIdx] = 1;

      const seed = pieces[seedIdx];
      const chainPts: NormalizedPoint[] = [seed.p1, seed.p2];
      const widthSamples: number[] = seed.widthIso > 0 ? [seed.widthIso] : [];

      const extendEnd = (atTail: boolean) => {
        for (let iter = 0; iter < 80; iter++) {
          const tip = atTail ? chainPts[chainPts.length - 1] : chainPts[0];
          const prev = atTail ? chainPts[chainPts.length - 2] : chainPts[1];
          const dirX = (tip.x - prev.x) * aspect;
          const dirY = tip.y - prev.y;
          const dirLen = Math.hypot(dirX, dirY) || 1e-9;
          const ux = dirX / dirLen;
          const uy = dirY / dirLen;

          let bestIdx = -1;
          let bestFlip = false;
          let bestMetric = Infinity;
          let bestWasGap = false;

          for (let k = 0; k < pieces.length; k++) {
            if (usedPiece[k]) continue;
            const pc = pieces[k];

            for (const flip of [false, true]) {
              const candStart = flip ? pc.p2 : pc.p1;
              const candEnd = flip ? pc.p1 : pc.p2;
              const gapIso = isotropicDistance(tip, candStart, aspect);
              if (gapIso > maxGapBridgeIso) continue;

              const cdx = (candEnd.x - candStart.x) * aspect;
              const cdy = candEnd.y - candStart.y;
              const cLen = Math.hypot(cdx, cdy) || 1e-9;
              const dot = (ux * cdx + uy * cdy) / cLen;
              // Allow collinear continuation (dot >= 0.9) OR clean elbow turn (dot >= -0.25 if very close)
              if (gapIso > baseSnapTolIso) {
                // Across a gap bridge, require forward alignment along tip ray too
                const gx = (candStart.x - tip.x) * aspect;
                const gy = candStart.y - tip.y;
                const gDot = (gx * ux + gy * uy) / Math.max(1e-9, gapIso);
                if (dot < 0.88 || gDot < 0.85) continue;
              } else if (dot < -0.2) {
                continue;
              }

              const turnPenalty = (1 - Math.max(0, dot)) * 0.008;
              const metric = gapIso + turnPenalty;
              if (metric < bestMetric) {
                bestMetric = metric;
                bestIdx = k;
                bestFlip = flip;
                bestWasGap = gapIso > baseSnapTolIso;
              }
            }
          }

          if (bestIdx < 0) break;
          usedPiece[bestIdx] = 1;
          if (bestWasGap) bridgedGapCount++;
          const chosen = pieces[bestIdx];
          if (chosen.widthIso > 0) widthSamples.push(chosen.widthIso);

          const candStart = bestFlip ? chosen.p2 : chosen.p1;
          const candEnd = bestFlip ? chosen.p1 : chosen.p2;
          const gapIso = isotropicDistance(tip, candStart, aspect);

          if (atTail) {
            if (gapIso > 0.0015 && gapIso <= baseSnapTolIso) {
              // Snap intermediate corner subtly
              chainPts[chainPts.length - 1] = {
                x: (tip.x + candStart.x) * 0.5,
                y: (tip.y + candStart.y) * 0.5,
              };
            }
            chainPts.push(candEnd);
          } else {
            if (gapIso > 0.0015 && gapIso <= baseSnapTolIso) {
              chainPts[0] = {
                x: (tip.x + candStart.x) * 0.5,
                y: (tip.y + candStart.y) * 0.5,
              };
            }
            chainPts.unshift(candEnd);
          }
        }
      };

      extendEnd(true);
      extendEnd(false);

      // Simplify collinear redundant vertices (< 4° turn)
      const simplified: NormalizedPoint[] = [chainPts[0]];
      for (let p = 1; p < chainPts.length - 1; p++) {
        const a = simplified[simplified.length - 1];
        const b = chainPts[p];
        const c = chainPts[p + 1];
        const v1x = (b.x - a.x) * aspect;
        const v1y = b.y - a.y;
        const v2x = (c.x - b.x) * aspect;
        const v2y = c.y - b.y;
        const l1 = Math.hypot(v1x, v1y);
        const l2 = Math.hypot(v2x, v2y);
        if (l1 > 1e-6 && l2 > 1e-6) {
          const dot = (v1x * v2x + v1y * v2y) / (l1 * l2);
          if (dot > 0.9975) continue; // ~4° collinear
        }
        simplified.push(b);
      }
      simplified.push(chainPts[chainPts.length - 1]);

      // Compute polyline total length
      let totalIso = 0;
      for (let p = 0; p < simplified.length - 1; p++) {
        totalIso += isotropicDistance(simplified[p], simplified[p + 1], aspect);
      }
      if (totalIso < 0.004) continue; // ignore noise fragments

      // 3. Match nearest CAD Duct Size annotation (e.g. 600x300, Ø250)
      let bestTag: (typeof parsedTags)[number] | null = null;
      let bestTagDist = 0.065;
      for (let tIdx = 0; tIdx < parsedTags.length; tIdx++) {
        const tag = parsedTags[tIdx];
        for (let p = 0; p < simplified.length - 1; p++) {
          const d = pointToSegmentDistSqNorm(
            tag.pt,
            simplified[p],
            simplified[p + 1],
            aspect
          );
          if (d < bestTagDist) {
            bestTagDist = d;
            bestTag = tag;
          }
        }
      }

      let widthMm = 0;
      let heightMm: number | undefined;
      let shape: 'RECTANGULAR' | 'ROUND' = 'RECTANGULAR';
      let sizeTag = language === 'ar' ? 'غير محدد' : 'Unspecified';

      if (bestTag) {
        matchedSizeCount++;
        shape = bestTag.parsed.shape;
        widthMm = bestTag.parsed.widthMm;
        heightMm = bestTag.parsed.heightMm;
        sizeTag = bestTag.parsed.sizeKey;
      } else if (widthSamples.length > 0 && mmPerHeight && mmPerHeight > 0) {
        widthSamples.sort((a, b) => a - b);
        const medWidthIso = widthSamples[Math.floor(widthSamples.length / 2)];
        const estMm = Math.round((medWidthIso * mmPerHeight) / 50) * 50;
        if (estMm >= 100 && estMm <= 2600) {
          widthMm = estMm;
          heightMm = Math.max(150, Math.round((estMm * 0.5) / 50) * 50);
          sizeTag = `${widthMm}×${heightMm}`;
        }
      }

      // Auto-detect corners for elbows on generated polyline
      const events: DuctVertexEvent[] = [];
      for (let p = 1; p < simplified.length - 1; p++) {
        const a = simplified[p - 1];
        const b = simplified[p];
        const c = simplified[p + 1];
        const v1x = (b.x - a.x) * aspect;
        const v1y = b.y - a.y;
        const v2x = (c.x - b.x) * aspect;
        const v2y = c.y - b.y;
        const l1 = Math.hypot(v1x, v1y);
        const l2 = Math.hypot(v2x, v2y);
        if (l1 > 1e-6 && l2 > 1e-6) {
          const dot = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (l1 * l2)));
          const deg = Math.round((Math.acos(dot) * 180) / Math.PI);
          const elbowType = classifyElbowFittingTypeFromAngleDeg(deg);
          if (elbowType) {
            events.push({ vertexIndex: p, fittingType: elbowType, angleDeg: deg, detectedFromCad: true });
          }
        }
      }

      const netLengthInUnit = calibrated
        ? totalIso * (scalePerHeight as number)
        : totalIso * pageHeightPx;
      const netLengthMeters = calibrated ? convertLength(netLengthInUnit, displayUnit, 'm') : 0;

      let perimeterM = 0;
      if (shape === 'ROUND' && widthMm > 0) {
        perimeterM = (Math.PI * widthMm) / 1000;
      } else if (widthMm > 0) {
        perimeterM = (2 * (widthMm + (heightMm ?? widthMm))) / 1000;
      }

      runSeq++;
      const label = `${t.ductSystems[system]} ${sizeTag} · ${layerName}`;
      runs.push({
        id: `scan_${nowTs}_${runSeq}_${Math.random().toString(36).slice(2, 6)}`,
        projectId,
        pageIndex,
        type: 'DISTANCE',
        points: simplified,
        label,
        color: SYSTEM_COLORS[system] || '#00E5FF',
        strokeWidth: 2.6,
        createdAt: nowTs + runSeq,
        cadLayerName: layerName,
        ductMeta: {
          system,
          shape,
          widthMm: widthMm > 0 ? widthMm : undefined,
          heightMm: shape === 'RECTANGULAR' ? heightMm : undefined,
          diameterMm: shape === 'ROUND' && widthMm > 0 ? widthMm : undefined,
          events,
        },
      });

      const grpKey = `${lIdx}:${layerName}::${sizeTag}`;
      const existing = groupAcc.get(grpKey);
      if (existing) {
        existing.runCount++;
        existing.netLengthInUnit += netLengthInUnit;
        existing.netLengthMeters += netLengthMeters;
      } else {
        groupAcc.set(grpKey, {
          layerIndex: lIdx >= 0 ? lIdx : undefined,
          layerName,
          system,
          sizeTag,
          shape,
          widthMm,
          heightMm,
          perimeterM,
          runCount: 1,
          netLengthInUnit,
          netLengthMeters,
        });
      }
    }
  }

  const layerSizeGroups: DuctLayerSizeGroupRow[] = [];
  let totalNetLengthInUnit = 0;
  let totalBuyLengthInUnit = 0;
  let totalSurfaceAreaSqM = 0;

  for (const [key, g] of groupAcc.entries()) {
    const buyLengthInUnit = g.netLengthInUnit * wasteMul;
    const buyMeters = g.netLengthMeters * wasteMul;
    const surfaceAreaSqM = buyMeters * g.perimeterM;
    const stickCount =
      calibrated && stickInUnit > 0
        ? Math.max(1, Math.ceil(buyLengthInUnit / stickInUnit))
        : 0;
    const maxDim = Math.max(g.widthMm, g.heightMm ?? 0);
    const gaugeLabel = maxDim > 0 ? getSmacnaGaugeLabel(maxDim, gaugeGuideline) : '—';

    totalNetLengthInUnit += g.netLengthInUnit;
    totalBuyLengthInUnit += buyLengthInUnit;
    totalSurfaceAreaSqM += surfaceAreaSqM;

    layerSizeGroups.push({
      key,
      layerIndex: g.layerIndex,
      layerName: g.layerName,
      system: g.system,
      sizeTag: g.sizeTag,
      shape: g.shape,
      widthMm: g.widthMm,
      heightMm: g.heightMm,
      runCount: g.runCount,
      netLengthInUnit: g.netLengthInUnit,
      buyLengthInUnit,
      surfaceAreaSqM,
      gaugeLabel,
      stickCount,
    });
  }

  layerSizeGroups.sort((a, b) => b.buyLengthInUnit - a.buyLengthInUnit);

  return {
    runs,
    layerSizeGroups,
    rawVectorCount: totalScannedVectors,
    pairedDoubleWallCount,
    bridgedGapCount,
    matchedSizeCount,
    totalNetLengthInUnit,
    totalBuyLengthInUnit,
    totalSurfaceAreaSqM,
    unitShort,
  };
}

function pointToSegmentDistSqNorm(
  pt: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspect: number
): number {
  const px = pt.x * aspect;
  const py = pt.y;
  const ax = a.x * aspect;
  const ay = a.y;
  const bx = b.x * aspect;
  const by = b.y;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
