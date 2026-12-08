import {
  CadLayerInfo,
  CadTextAnnotation,
  DuctElevationRef,
  DuctLeaderTagLink,
  HvacSystemCategory,
  NormalizedPoint,
  NormalizedRect,
  PdfVectorSegment,
  SpatialIndexLike,
} from '../types/scalemeter';
import { isotropicDistance } from './geometry';
import { classifyHvacLayerSystem } from './hvacDuctTakeoff';
import { parseDuctSizeTag } from './hvacFittingsAndSizesEngine';
import { parseAirflowFromCadText } from './hvacSectionSizingEngine';

export interface ParsedHvacCalloutInfo {
  found: boolean;
  shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  endShape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  endWidthMm?: number;
  endHeightMm?: number;
  endDiameterMm?: number;
  isReducer?: boolean;
  matchedEndSizeTag?: string;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  matchedElevationPrefix?: string;
  endElevationMm?: number;
  endElevationRef?: DuctElevationRef;
  cfm?: number;
  lps?: number;
  system?: HvacSystemCategory;
  name?: string;
  info?: string;
  matchedSizeTag?: string;
  matchedElevationTag?: string;
  matchedCfmTag?: string;
  rawTexts: string[];
}

export interface LeaderTagDetectionResult {
  found: boolean;
  parsed: ParsedHvacCalloutInfo;
  leaderLink?: DuctLeaderTagLink;
  /** Suggested center for raster AI OCR fallback if a vector leader had no CAD text. */
  suggestedCropCenter?: NormalizedPoint;
  /** Suggested ROI box for AI OCR fallback when reading inside a drawn square/rectangle. */
  suggestedBoxRect?: NormalizedRect;
  needsAiFallback?: boolean;
}

export function hasNumericDuctSpec(
  parsed: ParsedHvacCalloutInfo | null | undefined
): boolean {
  if (!parsed) return false;
  return Boolean(
    (parsed.widthMm !== undefined && parsed.widthMm > 0) ||
      (parsed.heightMm !== undefined && parsed.heightMm > 0) ||
      (parsed.diameterMm !== undefined && parsed.diameterMm > 0) ||
      parsed.elevationMm !== undefined ||
      (parsed.cfm !== undefined && parsed.cfm > 0)
  );
}

/**
 * Formats a concise, single-line measurement info label from either raw CAD/OCR callout lines
 * (e.g. "Duct 30830", "MEETING BAY", "AHU-1 · 600x400") or structured HVAC fields.
 */
export function formatMeasurementInfoFromCallout(
  parsed: ParsedHvacCalloutInfo | null | undefined,
  options?: { maxLength?: number }
): string {
  if (!parsed) return '';
  const maxLen = options?.maxLength ?? 120;
  const seen = new Set<string>();
  const cleanLines: string[] = [];

  for (const raw of parsed.rawTexts ?? []) {
    const collapsed = raw.replace(/\s+/g, ' ').trim();
    if (!collapsed) continue;
    if (/^[-–—_./\\|,;:()[\]]+$/.test(collapsed)) continue;
    const key = collapsed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleanLines.push(collapsed);
  }

  let result = '';
  if (cleanLines.length > 0) {
    result = cleanLines.slice(0, 4).join(' · ');
  } else if (parsed.info && parsed.info.trim()) {
    result = parsed.info.replace(/\s+/g, ' ').trim();
  } else {
    const parts: string[] = [];
    if (parsed.name) parts.push(parsed.name.trim());
    if (parsed.matchedSizeTag) {
      parts.push(parsed.matchedSizeTag);
    } else if (parsed.diameterMm) {
      parts.push(`Ø${parsed.diameterMm}`);
    } else if (parsed.widthMm && parsed.heightMm) {
      parts.push(`${parsed.widthMm}×${parsed.heightMm}`);
    } else if (parsed.widthMm) {
      parts.push(`${parsed.widthMm}mm`);
    }
    if (parsed.elevationMm !== undefined) {
      parts.push(
        `${parsed.matchedElevationPrefix ?? parsed.elevationRef ?? 'EL'} ${parsed.elevationMm >= 0 ? '+' : ''}${parsed.elevationMm}`
      );
    }
    if (parsed.cfm !== undefined) {
      parts.push(`${parsed.cfm} CFM`);
    } else if (parsed.lps !== undefined) {
      parts.push(`${parsed.lps} L/s`);
    }
    result = parts.filter(Boolean).join(' · ');
  }

  if (result.length > maxLen) {
    return `${result.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
  }
  return result;
}

const ELEVATION_WITH_REF_RE =
  /(?:^|[^A-Za-z0-9])(B\.?\s*O\.?\s*D\.?|B\.?\s*O\.?\s*P\.?|B\.?\s*O\.?\s*E\.?|B\.?\s*O\.?\s*C\.?|B\.?\s*O\.?\s*T\.?|B\.?\s*O\.?\s*S\.?|B\.?\s*O\.?\s*F\.?|O\.?\s*B\.?\s*D\.?|B\.?\/?D\.?|BTM|BOTTOM(?:\s+OF\s+(?:DUCT|PIPE))?|UND(?:ERSIDE)?|U\/S|SOFFIT|SOF|T\.?\s*O\.?\s*D\.?|T\.?\s*O\.?\s*P\.?|T\.?\s*O\.?\s*S\.?|T\.?\s*O\.?\s*F\.?|T\.?\s*O\.?\s*C\.?|T\.?\s*O\.?\s*B\.?|T\.?\s*O\.?\s*I\.?|T\.?\/?D\.?|TOP(?:\s+OF\s+(?:DUCT|PIPE))?|I\.?\s*LVL\.?|I\/LVL|ILVL|ILV|INV(?:ERT)?(?:\s*\.?\s*(?:LEVEL|LVL|EL(?:EV)?))?|I\.?\s*L\.?|I\/L|F\.?\s*L\.?\s*L\.?|F\/LL|FLL|F\.?\s*F\.?\s*L\.?|F\/FL|FFL|S\.?\s*F\.?\s*L\.?|SFL|S\.?\s*S\.?\s*L\.?|SSL|C\.?\s*L\.?|C\/L|CLVL|C\.?LVL|ELEV(?:ATION)?|ELV|EL|LVL|LV|LEVEL|FL|RL|DATUM)(?:\s+(?:LEVEL|EL|ELEV|LVL))?\.?\s*(?:[:=@]|-\s+)?\s*([+-]?\s*(?:\d{1,2}(?:,\d{3})+|\d{1,5})(?:\.\d+)?)\s*(mm|cm|m)?(?![\d.]|\s*(?:[x×*\/]\s*\d|CFM|L\s*[\/.\\]\s*S|LPS|LS\b|CMH|M[³3]))(?=$|[^A-Za-z0-9])/i;

const BOP_ELEVATION_PREFIXES = new Set([
  'BOD',
  'BOP',
  'BOE',
  'BOC',
  'BOT',
  'BOS',
  'BOF',
  'OBD',
  'BD',
  'BTM',
  'BOTTOM',
  'BOTTOMOFDUCT',
  'BOTTOMOFPIPE',
  'UND',
  'UNDERSIDE',
  'US',
  'SOFFIT',
  'SOF',
  'INV',
  'INVERT',
  'INVLVL',
  'INVLEVEL',
  'INVEL',
  'INVELEV',
  'INVERTLVL',
  'INVERTLEVEL',
  'INVERTEL',
  'INVL',
  'ILVL',
  'ILV',
  'IL',
]);

const TOP_ELEVATION_PREFIXES = new Set([
  'TOD',
  'TOP',
  'TOPOFDUCT',
  'TOPOFPIPE',
  'TOS',
  'TOF',
  'TOC',
  'TOB',
  'TOI',
  'TD',
]);

export interface ParsedCadElevationDetail {
  elevationMm: number;
  elevationRef: DuctElevationRef;
  matchedPrefix: string;
  rawMatch: string;
}

export function parseElevationDetailedFromCadText(
  rawText: string
): ParsedCadElevationDetail | undefined {
  if (!rawText) return undefined;
  const text = rawText.trim();
  if (text.length > 240) return undefined;
  const m = text.match(ELEVATION_WITH_REF_RE);
  if (!m) return undefined;

  const rawPrefix = m[1].toUpperCase().replace(/[\s./]+/g, '');
  const cleanNumStr = m[2].replace(/[\s,]+/g, '');
  const numeric = Number(cleanNumStr);
  if (!Number.isFinite(numeric)) return undefined;

  const unit = (m[3] ?? '').toLowerCase();
  let mm: number;
  if (unit === 'm' || (unit === '' && cleanNumStr.includes('.') && Math.abs(numeric) < 40)) {
    mm = Math.round(numeric * 1000);
  } else if (unit === 'cm') {
    mm = Math.round(numeric * 10);
  } else {
    mm = Math.round(numeric);
  }
  if (mm < -5000 || mm > 30000) return undefined;

  let elevationRef: DuctElevationRef = 'CL';
  if (BOP_ELEVATION_PREFIXES.has(rawPrefix)) {
    elevationRef = 'BOP';
  } else if (TOP_ELEVATION_PREFIXES.has(rawPrefix)) {
    elevationRef = 'TOP';
  }

  return {
    elevationMm: mm,
    elevationRef,
    matchedPrefix: rawPrefix,
    rawMatch: m[0].replace(/^[^A-Za-z0-9]+/, '').trim(),
  };
}

export function parseElevationWithRefFromCadText(
  rawText: string
): { elevationMm: number; elevationRef: DuctElevationRef } | undefined {
  const detail = parseElevationDetailedFromCadText(rawText);
  if (!detail) return undefined;
  return { elevationMm: detail.elevationMm, elevationRef: detail.elevationRef };
}

function inferSystemFromTagText(text: string): HvacSystemCategory | undefined {
  if (!text) return undefined;
  const upper = text.toUpperCase();
  if (/\b(?:SUPPLY|SAD|SA)\b/.test(upper)) return 'SUPPLY';
  if (/\b(?:RETURN|RAD|RA)\b/.test(upper)) return 'RETURN';
  if (/\b(?:EXHAUST|EAD|EA|KITCHEN\s*EX|TOILET\s*EX)\b/.test(upper)) return 'EXHAUST';
  if (/\b(?:FRESH|FA|FAD|OSA|OA|MAKEUP|MUA)\b/.test(upper)) return 'FRESH';
  if (/\b(?:FLEX|FD)\b/.test(upper)) return 'FLEX';
  return undefined;
}

const EQUIP_OR_ZONE_RE =
  /\b(?:AHU|FCU|VAV|CAV|PAU|FAHU|MAU|ERV|HRV|EF|SF|RF|KAF|EAF|ZONE|RM|ROOM|TRUNK|RISER|BRANCH)[-\s]?\d*[A-Za-z0-9-]*\b/i;

const EXTRA_SPEC_RE =
  /\b(?:INSUL(?:ATED|ATION)?|LINED|ACOUSTIC|FIRE\s*DAMPER|VCD|FD|FSD|GALV|GI|ALUM|SS|DOUBLE\s*WALL|EXTERNAL|INTERNAL|UP|DN|DOWN|DROP|RISE)\b/i;

/**
 * Parses one or more CAD callout text lines (from an MTEXT block or stacked single-line annotations)
 * into structured HVAC duct parameters (`shape`, `widthMm`, `heightMm`, `diameterMm`, `elevationMm`,
 * `elevationRef`, `matchedElevationPrefix`, `cfm`, `lps`, `system`, `name`, `info`).
 */
export function parseHvacCalloutTexts(texts: string[]): ParsedHvacCalloutInfo {
  const lines: string[] = [];
  for (const raw of texts) {
    if (!raw) continue;
    const splitLines = raw
      .replace(/\\P/gi, '\n')
      .split(/\r?\n|(?:\s*[;|·•]\s*)|(?:\s*(?:→|->|=>)\s*)/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of splitLines) {
      if (!lines.includes(part)) lines.push(part);
    }
  }

  // Pair stacked label-only + value-only lines (e.g. ["BOD LVL", "+3.20m"] or ["FLOW", "1200"] or ["1200", "CFM"])
  const candidateLines: string[] = [...lines];
  for (let i = 0; i < lines.length - 1; i++) {
    const a = lines[i];
    const b = lines[i + 1];
    if (a.length <= 28 && b.length <= 28) {
      const joined = `${a} ${b}`;
      if (!candidateLines.includes(joined)) {
        candidateLines.push(joined);
      }
    }
  }

  let shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' | undefined;
  let widthMm: number | undefined;
  let heightMm: number | undefined;
  let diameterMm: number | undefined;
  let endShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' | undefined;
  let endWidthMm: number | undefined;
  let endHeightMm: number | undefined;
  let endDiameterMm: number | undefined;
  let isReducer = false;
  let elevationMm: number | undefined;
  let elevationRef: DuctElevationRef | undefined;
  let matchedElevationPrefix: string | undefined;
  let endElevationMm: number | undefined;
  let endElevationRef: DuctElevationRef | undefined;
  let cfm: number | undefined;
  let lps: number | undefined;
  let system: HvacSystemCategory | undefined;
  let name: string | undefined;
  let matchedSizeTag: string | undefined;
  let matchedEndSizeTag: string | undefined;
  let matchedElevationTag: string | undefined;
  let matchedCfmTag: string | undefined;
  const noteParts: string[] = [];

  for (const line of candidateLines) {
    const sizeMatch = parseDuctSizeTag(line);
    if (sizeMatch) {
      const curShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
        sizeMatch.shape === 'ROUND'
          ? /\bFLEX\b/i.test(line)
            ? 'FLEX'
            : 'ROUND'
          : 'RECTANGULAR';
      const curW = curShape === 'RECTANGULAR' ? sizeMatch.widthMm : undefined;
      const curH = curShape === 'RECTANGULAR' ? sizeMatch.heightMm : undefined;
      const curD = curShape !== 'RECTANGULAR' ? sizeMatch.widthMm : undefined;

      if (!widthMm && !diameterMm) {
        matchedSizeTag =
          line.length <= 28 ? line : sizeMatch.sizeKey.replace(/\s*mm$/i, '');
        shape = curShape;
        widthMm = curW;
        heightMm = curH;
        diameterMm = curD;
      } else if (!endWidthMm && !endDiameterMm) {
        const differs =
          curShape !== shape ||
          (curShape === 'RECTANGULAR'
            ? curW !== widthMm || curH !== heightMm
            : curD !== diameterMm);
        if (differs) {
          isReducer = true;
          endShape = curShape;
          endWidthMm = curW;
          endHeightMm = curH;
          endDiameterMm = curD;
          matchedEndSizeTag =
            line.length <= 28 ? line : sizeMatch.sizeKey.replace(/\s*mm$/i, '');
        }
      }
    }

    const elMatch = parseElevationDetailedFromCadText(line);
    if (elMatch) {
      if (elevationMm === undefined) {
        elevationMm = elMatch.elevationMm;
        elevationRef = elMatch.elevationRef;
        matchedElevationPrefix = elMatch.matchedPrefix;
        matchedElevationTag = elMatch.rawMatch || line;
      } else if (
        endElevationMm === undefined &&
        (elMatch.elevationMm !== elevationMm || elMatch.elevationRef !== elevationRef)
      ) {
        endElevationMm = elMatch.elevationMm;
        endElevationRef = elMatch.elevationRef;
      }
    }

    const airflowMatch = parseAirflowFromCadText(line);
    if (airflowMatch && cfm === undefined) {
      cfm = airflowMatch.cfm;
      lps = airflowMatch.lps;
      matchedCfmTag = airflowMatch.rawMatch || line;
    }

    const sysMatch = inferSystemFromTagText(line);
    if (sysMatch && !system) {
      system = sysMatch;
      if (sysMatch === 'FLEX' && !shape) shape = 'FLEX';
    }

    const eqMatch = EQUIP_OR_ZONE_RE.exec(line);
    if (!name && eqMatch) {
      const hasInlineSpecs = Boolean(sizeMatch || elMatch || airflowMatch);
      name = hasInlineSpecs ? eqMatch[0].trim().slice(0, 36) : line.slice(0, 36);
    }

    if (
      lines.includes(line) &&
      (EXTRA_SPEC_RE.test(line) ||
        Boolean(sizeMatch) ||
        Boolean(elMatch) ||
        Boolean(airflowMatch) ||
        line === name)
    ) {
      if (!noteParts.includes(line)) noteParts.push(line);
    }
  }

  const found = Boolean(
    widthMm ||
      heightMm ||
      diameterMm ||
      elevationMm !== undefined ||
      cfm !== undefined ||
      name ||
      system
  );

  return {
    found,
    ...(shape ? { shape } : {}),
    ...(widthMm ? { widthMm } : {}),
    ...(heightMm ? { heightMm } : {}),
    ...(diameterMm ? { diameterMm } : {}),
    ...(isReducer ? { isReducer: true } : {}),
    ...(endShape ? { endShape } : {}),
    ...(endWidthMm ? { endWidthMm } : {}),
    ...(endHeightMm ? { endHeightMm } : {}),
    ...(endDiameterMm ? { endDiameterMm } : {}),
    ...(matchedEndSizeTag ? { matchedEndSizeTag } : {}),
    ...(elevationMm !== undefined ? { elevationMm } : {}),
    ...(elevationRef ? { elevationRef } : {}),
    ...(matchedElevationPrefix ? { matchedElevationPrefix } : {}),
    ...(endElevationMm !== undefined ? { endElevationMm } : {}),
    ...(endElevationRef ? { endElevationRef } : {}),
    ...(cfm !== undefined ? { cfm } : {}),
    ...(lps !== undefined ? { lps } : {}),
    ...(system ? { system } : {}),
    ...(name ? { name } : {}),
    ...(lines.length > 0 ? { info: (noteParts.length > 0 ? noteParts : lines).slice(0, 6).join(' · ') } : {}),
    ...(matchedSizeTag ? { matchedSizeTag } : {}),
    ...(matchedElevationTag ? { matchedElevationTag } : {}),
    ...(matchedCfmTag ? { matchedCfmTag } : {}),
    rawTexts: lines,
  };
}

function pointToSegDistIso(
  pt: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspectRatio: number
): { dist: number; closest: NormalizedPoint; t: number } {
  const aspect = Math.max(0.1, aspectRatio || 1);
  const px = pt.x * aspect;
  const py = pt.y;
  const ax = a.x * aspect;
  const ay = a.y;
  const bx = b.x * aspect;
  const by = b.y;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) {
    return { dist: Math.hypot(px - ax, py - ay), closest: a, t: 0 };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
  const closest: NormalizedPoint = {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
  return {
    dist: Math.hypot(px - closest.x * aspect, py - closest.y),
    closest,
    t,
  };
}

function pointToPolylineClosest(
  pt: NormalizedPoint,
  polyline: NormalizedPoint[],
  aspectRatio: number
): { dist: number; closest: NormalizedPoint } {
  if (polyline.length === 0) return { dist: Infinity, closest: pt };
  if (polyline.length === 1) {
    return { dist: isotropicDistance(pt, polyline[0], aspectRatio), closest: polyline[0] };
  }
  let bestDist = Infinity;
  let bestPt = polyline[0];
  for (let i = 0; i < polyline.length - 1; i++) {
    const hit = pointToSegDistIso(pt, polyline[i], polyline[i + 1], aspectRatio);
    if (hit.dist < bestDist) {
      bestDist = hit.dist;
      bestPt = hit.closest;
    }
  }
  return { dist: bestDist, closest: bestPt };
}

/**
 * Gathers a stacked CAD text cluster (`600x400`, `BOP +3.20m`, `1400 CFM`, `AHU-1`)
 * starting near `anchor`. Expands across vertically/horizontally aligned companion lines
 * without pulling in distant unrelated room annotations.
 */
export function gatherStackedCalloutCluster(
  anchor: NormalizedPoint,
  textAnnotations: CadTextAnnotation[],
  aspectRatio: number,
  opts?: {
    seedRadiusIso?: number;
    companionDxIso?: number;
    companionDyIso?: number;
    maxClusterRadiusIso?: number;
    maxItems?: number;
    hiddenLayerIndices?: ReadonlySet<number>;
  }
): {
  anchor: NormalizedPoint;
  texts: string[];
  annotations: CadTextAnnotation[];
} {
  if (!textAnnotations || textAnnotations.length === 0) {
    return { anchor, texts: [], annotations: [] };
  }
  const aspect = Math.max(0.1, aspectRatio || 1);
  const seedRadius = opts?.seedRadiusIso ?? 0.042;
  const companionDx = opts?.companionDxIso ?? 0.068;
  const companionDy = opts?.companionDyIso ?? 0.026;
  const maxClusterR = opts?.maxClusterRadiusIso ?? 0.095;
  const maxItems = opts?.maxItems ?? 8;
  const hiddenLayers = opts?.hiddenLayerIndices;

  const scoredSeeds = textAnnotations
    .map((ann, idx) => ({
      ann,
      idx,
      dist: isotropicDistance(anchor, { x: ann.x, y: ann.y }, aspect),
    }))
    .filter((entry) => {
      if (hiddenLayers && entry.ann.layerIndex !== undefined && hiddenLayers.has(entry.ann.layerIndex)) {
        return false;
      }
      return entry.dist <= seedRadius && entry.ann.text.trim().length > 0;
    })
    .sort((a, b) => a.dist - b.dist);

  if (scoredSeeds.length === 0) {
    return { anchor, texts: [], annotations: [] };
  }

  const chosenIndices = new Set<number>([scoredSeeds[0].idx]);
  const chosen: CadTextAnnotation[] = [scoredSeeds[0].ann];
  const queue: CadTextAnnotation[] = [scoredSeeds[0].ann];

  while (queue.length > 0 && chosen.length < maxItems) {
    const cur = queue.shift()!;
    for (let i = 0; i < textAnnotations.length; i++) {
      if (chosenIndices.has(i)) continue;
      const cand = textAnnotations[i];
      if (!cand.text.trim()) continue;
      if (hiddenLayers && cand.layerIndex !== undefined && hiddenLayers.has(cand.layerIndex)) {
        continue;
      }
      const dx = Math.abs(cand.x - cur.x) * aspect;
      const dy = Math.abs(cand.y - cur.y);
      const sameLayer =
        cur.layerIndex === undefined ||
        cand.layerIndex === undefined ||
        cur.layerIndex === cand.layerIndex;
      const candHasHvacSpec = Boolean(
        parseDuctSizeTag(cand.text) ||
          parseElevationDetailedFromCadText(cand.text) ||
          parseAirflowFromCadText(cand.text)
      );
      const tightlyStackedCrossLayer =
        candHasHvacSpec && dx <= companionDx * 0.72 && dy <= companionDy * 0.9;
      if (!sameLayer && !tightlyStackedCrossLayer) {
        continue;
      }
      const distFromAnchor = isotropicDistance(anchor, { x: cand.x, y: cand.y }, aspect);
      if (dx <= companionDx && dy <= companionDy && distFromAnchor <= maxClusterR) {
        chosenIndices.add(i);
        chosen.push(cand);
        queue.push(cand);
      }
    }
  }

  chosen.sort((a, b) => (Math.abs(a.y - b.y) > 0.006 ? a.y - b.y : a.x - b.x));

  const avgX = chosen.reduce((sum, c) => sum + c.x, 0) / chosen.length;
  const avgY = chosen.reduce((sum, c) => sum + c.y, 0) / chosen.length;

  return {
    anchor: { x: avgX, y: avgY },
    texts: chosen.map((c) => c.text.trim()),
    annotations: chosen,
  };
}

function getLocalCandidateSegments(
  center: NormalizedPoint,
  radiusNorm: number,
  segments: PdfVectorSegment[],
  spatialIndex?: SpatialIndexLike,
  hiddenLayerIndices?: ReadonlySet<number>
): PdfVectorSegment[] {
  const minX = Math.max(0, center.x - radiusNorm);
  const minY = Math.max(0, center.y - radiusNorm);
  const maxX = Math.min(1, center.x + radiusNorm);
  const maxY = Math.min(1, center.y + radiusNorm);

  let raw: PdfVectorSegment[];
  if (spatialIndex) {
    raw = spatialIndex.querySegmentsNear(center, radiusNorm, radiusNorm);
  } else {
    raw = segments.filter(
      (s) =>
        Math.max(s.p1.x, s.p2.x) >= minX &&
        Math.min(s.p1.x, s.p2.x) <= maxX &&
        Math.max(s.p1.y, s.p2.y) >= minY &&
        Math.min(s.p1.y, s.p2.y) <= maxY
    );
  }

  return raw.filter((s) => {
    if (hiddenLayerIndices && s.layerIndex !== undefined && hiddenLayerIndices.has(s.layerIndex)) {
      return false;
    }
    return true;
  });
}

export interface TracedLeaderChain {
  polyline: NormalizedPoint[];
  startPoint: NormalizedPoint;
  endPoint: NormalizedPoint;
  layerIndex?: number;
  totalLengthIso: number;
}

/**
 * Traces a vector leader / pointer polyline from a clicked seed segment out to both ends,
 * following elbows / landing shelves while ignoring tiny arrowhead chevron barbs.
 */
export function traceLeaderChainFromPoint(
  seedPoint: NormalizedPoint,
  segments: PdfVectorSegment[],
  opts: {
    aspectRatio: number;
    spatialIndex?: SpatialIndexLike;
    hiddenLayerIndices?: ReadonlySet<number>;
    maxPickIso?: number;
    connectTolIso?: number;
    maxTotalIso?: number;
    maxSteps?: number;
  }
): TracedLeaderChain | null {
  const {
    aspectRatio,
    spatialIndex,
    hiddenLayerIndices,
    maxPickIso = 0.025,
    connectTolIso = 0.0085,
    maxTotalIso = 0.42,
    maxSteps = 8,
  } = opts;
  const aspect = Math.max(0.1, aspectRatio || 1);
  if (segments.length === 0) return null;

  const localSegs = getLocalCandidateSegments(
    seedPoint,
    Math.max(0.22, maxTotalIso * 0.75),
    segments,
    spatialIndex,
    hiddenLayerIndices
  );
  if (localSegs.length === 0) return null;

  // Pick nearest leader-plausible segment (prefer medium-length shafts over tiny barbs or huge borders)
  let seedIdx = -1;
  let bestScore = Infinity;
  for (let i = 0; i < localSegs.length; i++) {
    const seg = localSegs[i];
    const lenIso = isotropicDistance(seg.p1, seg.p2, aspect);
    if (lenIso < 0.004 || lenIso > 0.36) continue;
    const hit = pointToSegDistIso(seedPoint, seg.p1, seg.p2, aspect);
    if (hit.dist > maxPickIso) continue;
    // Slight preference against tiny < 0.012 chevron ticks if shaft passes close by
    const tinyPenalty = lenIso < 0.012 ? 0.009 : 0;
    const score = hit.dist + tinyPenalty;
    if (score < bestScore) {
      bestScore = score;
      seedIdx = i;
    }
  }

  if (seedIdx < 0) return null;
  const seed = localSegs[seedIdx];
  const visited = new Set<number>([seedIdx]);

  const extendFromTip = (
    initialTip: NormalizedPoint,
    initialPrev: NormalizedPoint,
    targetLayer?: number
  ): NormalizedPoint[] => {
    const pts: NormalizedPoint[] = [];
    let tip = initialTip;
    let prev = initialPrev;
    let accIso = 0;

    for (let step = 0; step < maxSteps && accIso < maxTotalIso; step++) {
      const inDx = (tip.x - prev.x) * aspect;
      const inDy = tip.y - prev.y;
      const inLen = Math.hypot(inDx, inDy);

      let bestCandIdx = -1;
      let bestNextPt: NormalizedPoint | null = null;
      let bestCandScore = -Infinity;

      for (let i = 0; i < localSegs.length; i++) {
        if (visited.has(i)) continue;
        const cand = localSegs[i];
        const isCrossLayer =
          targetLayer !== undefined &&
          cand.layerIndex !== undefined &&
          cand.layerIndex !== targetLayer;
        const cLen = isotropicDistance(cand.p1, cand.p2, aspect);
        // Skip huge sheet lines or very tiny arrowhead barbs when main shaft exists
        if (cLen < 0.01 || cLen > 0.34) continue;

        const d1 = isotropicDistance(tip, cand.p1, aspect);
        const d2 = isotropicDistance(tip, cand.p2, aspect);
        const nearDist = Math.min(d1, d2);
        if (nearDist > (isCrossLayer ? connectTolIso * 0.5 : connectTolIso)) continue;

        const nextPt = d1 <= d2 ? cand.p2 : cand.p1;
        const outDx = (nextPt.x - tip.x) * aspect;
        const outDy = nextPt.y - tip.y;
        const outLen = Math.hypot(outDx, outDy);
        if (outLen < 1e-6) continue;

        // Avoid folding straight back on itself (dot < -0.65), which is how arrowhead chevron barbs behave
        const cosAngle =
          inLen > 1e-6 ? (inDx * outDx + inDy * outDy) / (inLen * outLen) : 0;
        if (cosAngle < -0.55) continue;

        // Prefer same-layer, close joint, forward/landing-shelf continuation, reasonable length
        const isHorizontalShelf = Math.abs(outDy) < outLen * 0.15;
        const score =
          -nearDist * 120 +
          cosAngle * 2.0 +
          (isCrossLayer ? 0 : 0.9) +
          (isHorizontalShelf ? 0.8 : 0) +
          Math.min(0.12, cLen) * 5;

        if (score > bestCandScore) {
          bestCandScore = score;
          bestCandIdx = i;
          bestNextPt = nextPt;
        }
      }

      if (bestCandIdx < 0 || !bestNextPt) break;
      visited.add(bestCandIdx);
      accIso += isotropicDistance(tip, bestNextPt, aspect);
      pts.push(bestNextPt);
      prev = tip;
      tip = bestNextPt;
    }

    return pts;
  };

  const forwardPts = extendFromTip(seed.p2, seed.p1, seed.layerIndex);
  const backwardPts = extendFromTip(seed.p1, seed.p2, seed.layerIndex);

  const polyline: NormalizedPoint[] = [
    ...backwardPts.reverse(),
    seed.p1,
    seed.p2,
    ...forwardPts,
  ];

  let totalLengthIso = 0;
  for (let i = 0; i < polyline.length - 1; i++) {
    totalLengthIso += isotropicDistance(polyline[i], polyline[i + 1], aspect);
  }

  return {
    polyline,
    startPoint: polyline[0],
    endPoint: polyline[polyline.length - 1],
    layerIndex: seed.layerIndex,
    totalLengthIso,
  };
}

/**
 * Passively scans leader lines touching or pointing onto an active duct corridor / segment `[p1, p2]`
 * and follows the leader chain out to any distant stacked CAD text cluster.
 */
export function detectLeaderTagForDuctSegment(input: {
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  segments: PdfVectorSegment[];
  textAnnotations?: CadTextAnnotation[];
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  aspectRatio: number;
  ductHalfWidthIso?: number;
}): LeaderTagDetectionResult | null {
  const {
    p1,
    p2,
    segments,
    textAnnotations = [],
    layers = [],
    hiddenLayerIndices,
    spatialIndex,
    aspectRatio,
    ductHalfWidthIso = 0.015,
  } = input;

  if (segments.length === 0 || textAnnotations.length === 0) return null;
  const aspect = Math.max(0.1, aspectRatio || 1);
  const mid: NormalizedPoint = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
  const segLenIso = isotropicDistance(p1, p2, aspect);
  const queryRadius = Math.min(0.45, Math.max(0.14, segLenIso * 0.65 + 0.14));

  const localSegs = getLocalCandidateSegments(
    mid,
    queryRadius,
    segments,
    spatialIndex,
    hiddenLayerIndices
  );
  if (localSegs.length === 0) return null;

  const touchTolIso = Math.max(0.018, Math.min(0.045, ductHalfWidthIso + 0.014));

  // Find segments whose one end starts on/near the duct wall/centerline and heads outward
  const candidateSeeds: Array<{
    seedPt: NormalizedPoint;
    attachPt: NormalizedPoint;
    outwardPt: NormalizedPoint;
    distToAttach: number;
    layerIndex?: number;
  }> = [];

  for (const s of localSegs) {
    const lenIso = isotropicDistance(s.p1, s.p2, aspect);
    if (lenIso < 0.012 || lenIso > 0.3) continue;

    const d1Hit = pointToSegDistIso(s.p1, p1, p2, aspect);
    const d2Hit = pointToSegDistIso(s.p2, p1, p2, aspect);

    const nearEnd = d1Hit.dist <= d2Hit.dist ? s.p1 : s.p2;
    const farEnd = d1Hit.dist <= d2Hit.dist ? s.p2 : s.p1;
    const nearHit = d1Hit.dist <= d2Hit.dist ? d1Hit : d2Hit;
    const farDist = d1Hit.dist <= d2Hit.dist ? d2Hit.dist : d1Hit.dist;

    // Near end touches/starts near the duct, far end goes strictly outward away from the duct
    if (nearHit.dist <= touchTolIso && farDist > nearHit.dist + 0.006) {
      candidateSeeds.push({
        seedPt: { x: (nearEnd.x + farEnd.x) * 0.5, y: (nearEnd.y + farEnd.y) * 0.5 },
        attachPt: nearEnd,
        outwardPt: farEnd,
        distToAttach: nearHit.dist,
        layerIndex: s.layerIndex,
      });
    }
  }

  candidateSeeds.sort((a, b) => a.distToAttach - b.distToAttach);

  let bestResult: LeaderTagDetectionResult | null = null;
  let bestScore = -Infinity;

  const limit = Math.min(candidateSeeds.length, 10);
  for (let i = 0; i < limit; i++) {
    const seed = candidateSeeds[i];
    const chain = traceLeaderChainFromPoint(seed.seedPt, localSegs, {
      aspectRatio: aspect,
      hiddenLayerIndices,
      maxPickIso: 0.015,
    });

    const farTip = chain
      ? isotropicDistance(chain.startPoint, seed.attachPt, aspect) >
        isotropicDistance(chain.endPoint, seed.attachPt, aspect)
        ? chain.startPoint
        : chain.endPoint
      : seed.outwardPt;

    // Ensure traced tip actually sits away from the duct (not re-entering another wall)
    const tipDistToDuct = pointToSegDistIso(farTip, p1, p2, aspect).dist;
    if (tipDistToDuct < 0.015) continue;

    const cluster = gatherStackedCalloutCluster(farTip, textAnnotations, aspect, {
      seedRadiusIso: 0.045,
      hiddenLayerIndices,
    });
    if (cluster.texts.length === 0) continue;

    const parsed = parseHvacCalloutTexts(cluster.texts);
    if (!parsed.found) continue;

    let system = parsed.system;
    if (!system && seed.layerIndex !== undefined) {
      const lName = layers.find((l) => l.index === seed.layerIndex)?.name ?? '';
      const cls = classifyHvacLayerSystem(lName);
      if (cls !== 'OTHER') system = cls;
    }

    const finalParsed: ParsedHvacCalloutInfo = system ? { ...parsed, system } : parsed;
    const richness =
      (finalParsed.widthMm || finalParsed.diameterMm ? 3 : 0) +
      (finalParsed.elevationMm !== undefined ? 2 : 0) +
      (finalParsed.cfm !== undefined ? 2 : 0) +
      (finalParsed.name ? 1 : 0);
    const score = richness - seed.distToAttach * 25;

    if (score > bestScore) {
      bestScore = score;
      const orderedPolyline = chain
        ? isotropicDistance(chain.startPoint, seed.attachPt, aspect) <=
          isotropicDistance(chain.endPoint, seed.attachPt, aspect)
          ? chain.polyline
          : [...chain.polyline].reverse()
        : [seed.attachPt, farTip];

      bestResult = {
        found: true,
        parsed: finalParsed,
        leaderLink: {
          tagAnchor: cluster.anchor,
          ductAttachPoint: seed.attachPt,
          leaderPolyline: orderedPolyline,
          rawTagText: finalParsed.rawTexts.slice(0, 3).join(' · '),
        },
      };
    }
  }

  return bestResult;
}

/**
 * Interactive "Pick Tag / Arrow" click resolver:
 * 1) If user clicked directly on/near CAD text, gathers the stacked callout cluster AND traces any
 *    touching leader polyline toward the duct/measurement so a visual tether is built.
 * 2) If user clicked on a leader line or arrowhead, traces the leader chain to find the distant
 *    callout cluster at its landing shelf and connects back to the target.
 * 3) When `textMode === 'GENERAL'`, any readable CAD/PDF text cluster counts as `found: true`
 *    without requiring HVAC dimensions/elevation/CFM, avoiding unnecessary AI OCR fallback.
 * 4) If no local CAD text exists (raster PDF / image or unlabeled vector leader), signals
 *    `needsAiFallback: true` with `suggestedCropCenter` for `/api/ai/read-callout-tag`.
 */
export function readDuctTagOrLeaderAtClick(input: {
  clickPoint: NormalizedPoint;
  ductPoints: NormalizedPoint[];
  segments: PdfVectorSegment[];
  textAnnotations?: CadTextAnnotation[];
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  aspectRatio: number;
  textMode?: 'HVAC' | 'GENERAL';
}): LeaderTagDetectionResult {
  const {
    clickPoint,
    ductPoints,
    segments,
    textAnnotations = [],
    layers = [],
    hiddenLayerIndices,
    spatialIndex,
    aspectRatio,
    textMode = 'HVAC',
  } = input;

  const isGeneral = textMode === 'GENERAL';
  const aspect = Math.max(0.1, aspectRatio || 1);
  const attachFromDuct =
    ductPoints.length > 0
      ? pointToPolylineClosest(clickPoint, ductPoints, aspect).closest
      : clickPoint;

  // 1) Try text cluster directly at clicked location:
  //    Attempt a tight cluster first so crowded drawings don't pull adjacent callouts.
  const tightCluster = gatherStackedCalloutCluster(clickPoint, textAnnotations, aspect, {
    seedRadiusIso: 0.020,
    companionDxIso: 0.036,
    companionDyIso: 0.018,
    maxClusterRadiusIso: 0.044,
    hiddenLayerIndices,
  });
  const tightParsed =
    tightCluster.texts.length > 0 ? parseHvacCalloutTexts(tightCluster.texts) : null;

  const tightEnough = isGeneral
    ? Boolean(tightParsed && tightParsed.rawTexts.length > 0)
    : Boolean(tightParsed?.widthMm || tightParsed?.diameterMm);
  const mediumCluster = tightEnough
    ? tightCluster
    : gatherStackedCalloutCluster(clickPoint, textAnnotations, aspect, {
        seedRadiusIso: isGeneral ? 0.044 : 0.032,
        companionDxIso: 0.055,
        companionDyIso: 0.022,
        maxClusterRadiusIso: isGeneral ? 0.085 : 0.075,
        hiddenLayerIndices,
      });
  const directCluster = tightEnough ? tightCluster : mediumCluster;
  const rawDirectParsed = tightEnough
    ? tightParsed
    : directCluster.texts.length > 0
      ? parseHvacCalloutTexts(directCluster.texts)
      : null;
  const directParsed =
    isGeneral && rawDirectParsed && rawDirectParsed.rawTexts.length > 0
      ? { ...rawDirectParsed, found: true }
      : rawDirectParsed;

  // 2) Trace any vector leader passing near clickPoint
  const chainAtClick =
    segments.length > 0
      ? traceLeaderChainFromPoint(clickPoint, segments, {
          aspectRatio: aspect,
          spatialIndex,
          hiddenLayerIndices,
          maxPickIso: 0.028,
        })
      : null;

  const directSatisfied = isGeneral
    ? Boolean(directParsed && directParsed.rawTexts.length > 0)
    : Boolean(directParsed?.found && (hasNumericDuctSpec(directParsed) || !chainAtClick));

  if (directParsed && directSatisfied) {
    let ductAttach = attachFromDuct;
    let leaderPolyline: NormalizedPoint[] | undefined = [attachFromDuct, directCluster.anchor];

    if (chainAtClick) {
      const distStartToTag = isotropicDistance(chainAtClick.startPoint, directCluster.anchor, aspect);
      const distEndToTag = isotropicDistance(chainAtClick.endPoint, directCluster.anchor, aspect);
      const farPoint =
        distStartToTag <= distEndToTag ? chainAtClick.endPoint : chainAtClick.startPoint;
      ductAttach =
        ductPoints.length > 0
          ? pointToPolylineClosest(farPoint, ductPoints, aspect).closest
          : farPoint;
      leaderPolyline =
        distStartToTag <= distEndToTag
          ? [...chainAtClick.polyline].reverse()
          : chainAtClick.polyline;
    } else if (segments.length > 0) {
      // Also check if a leader terminates right near the text cluster anchor
      const nearTextChain = traceLeaderChainFromPoint(directCluster.anchor, segments, {
        aspectRatio: aspect,
        spatialIndex,
        hiddenLayerIndices,
        maxPickIso: 0.032,
      });
      if (nearTextChain) {
        const dStart = isotropicDistance(nearTextChain.startPoint, directCluster.anchor, aspect);
        const dEnd = isotropicDistance(nearTextChain.endPoint, directCluster.anchor, aspect);
        const farPoint = dStart <= dEnd ? nearTextChain.endPoint : nearTextChain.startPoint;
        ductAttach =
          ductPoints.length > 0
            ? pointToPolylineClosest(farPoint, ductPoints, aspect).closest
            : farPoint;
        leaderPolyline =
          dStart <= dEnd ? [...nearTextChain.polyline].reverse() : nearTextChain.polyline;
      }
    }

    return {
      found: true,
      parsed: directParsed,
      needsAiFallback: isGeneral ? false : !hasNumericDuctSpec(directParsed),
      suggestedCropCenter: directCluster.anchor,
      leaderLink: {
        tagAnchor: directCluster.anchor,
        ductAttachPoint: ductAttach,
        leaderPolyline,
        rawTagText: directParsed.rawTexts.slice(0, 3).join(' · '),
      },
    };
  }

  // 3) User clicked on a leader shaft / arrowhead — inspect BOTH tips of traced leader chain
  if (chainAtClick) {
    const startCluster = gatherStackedCalloutCluster(
      chainAtClick.startPoint,
      textAnnotations,
      aspect,
      {
        seedRadiusIso: 0.048,
        companionDxIso: 0.058,
        companionDyIso: 0.024,
        maxClusterRadiusIso: 0.082,
        hiddenLayerIndices,
      }
    );
    const endCluster = gatherStackedCalloutCluster(
      chainAtClick.endPoint,
      textAnnotations,
      aspect,
      {
        seedRadiusIso: 0.048,
        companionDxIso: 0.058,
        companionDyIso: 0.024,
        maxClusterRadiusIso: 0.082,
        hiddenLayerIndices,
      }
    );

    const rawStartParsed =
      startCluster.texts.length > 0 ? parseHvacCalloutTexts(startCluster.texts) : null;
    const rawEndParsed =
      endCluster.texts.length > 0 ? parseHvacCalloutTexts(endCluster.texts) : null;
    const startParsed =
      isGeneral && rawStartParsed && rawStartParsed.rawTexts.length > 0
        ? { ...rawStartParsed, found: true }
        : rawStartParsed;
    const endParsed =
      isGeneral && rawEndParsed && rawEndParsed.rawTexts.length > 0
        ? { ...rawEndParsed, found: true }
        : rawEndParsed;

    let chosenCluster = endCluster;
    let chosenParsed = endParsed;
    let otherTip = chainAtClick.startPoint;
    let orderedPolyline = chainAtClick.polyline;

    const startHasNum = isGeneral
      ? Boolean(startParsed && startParsed.rawTexts.length > 0)
      : hasNumericDuctSpec(startParsed);
    const endHasNum = isGeneral
      ? Boolean(endParsed && endParsed.rawTexts.length > 0)
      : hasNumericDuctSpec(endParsed);

    if ((startHasNum && !endHasNum) || (startParsed?.found && !endParsed?.found)) {
      chosenCluster = startCluster;
      chosenParsed = startParsed;
      otherTip = chainAtClick.endPoint;
      orderedPolyline = [...chainAtClick.polyline].reverse();
    } else if (startParsed?.found && endParsed?.found && startHasNum === endHasNum) {
      // Pick the tip farther from active duct as the tag anchor
      const dStartToDuct =
        ductPoints.length > 0
          ? pointToPolylineClosest(chainAtClick.startPoint, ductPoints, aspect).dist
          : 0;
      const dEndToDuct =
        ductPoints.length > 0
          ? pointToPolylineClosest(chainAtClick.endPoint, ductPoints, aspect).dist
          : 0;
      if (dStartToDuct > dEndToDuct) {
        chosenCluster = startCluster;
        chosenParsed = startParsed;
        otherTip = chainAtClick.endPoint;
        orderedPolyline = [...chainAtClick.polyline].reverse();
      }
    }

    if (chosenParsed?.found) {
      let system = chosenParsed.system;
      if (!system && chainAtClick.layerIndex !== undefined) {
        const lName = layers.find((l) => l.index === chainAtClick.layerIndex)?.name ?? '';
        const cls = classifyHvacLayerSystem(lName);
        if (cls !== 'OTHER') system = cls;
      }
      const finalParsed = system ? { ...chosenParsed, system } : chosenParsed;
      const ductAttach =
        ductPoints.length > 0
          ? pointToPolylineClosest(otherTip, ductPoints, aspect).closest
          : otherTip;

      return {
        found: true,
        parsed: finalParsed,
        needsAiFallback: isGeneral ? false : !hasNumericDuctSpec(finalParsed),
        suggestedCropCenter: chosenCluster.anchor,
        leaderLink: {
          tagAnchor: chosenCluster.anchor,
          ductAttachPoint: ductAttach,
          leaderPolyline: orderedPolyline,
          rawTagText: finalParsed.rawTexts.slice(0, 3).join(' · '),
        },
      };
    }

    // Leader vector found without CAD text (e.g. SHX exploded vector text or scanned PDF):
    // Point AI fallback to whichever tip is farthest from the duct (or farther from click if closer to tip 1)
    const dStartDuct =
      ductPoints.length > 0
        ? pointToPolylineClosest(chainAtClick.startPoint, ductPoints, aspect).dist
        : isotropicDistance(chainAtClick.startPoint, clickPoint, aspect);
    const dEndDuct =
      ductPoints.length > 0
        ? pointToPolylineClosest(chainAtClick.endPoint, ductPoints, aspect).dist
        : isotropicDistance(chainAtClick.endPoint, clickPoint, aspect);
    const tagSideTip = dEndDuct >= dStartDuct ? chainAtClick.endPoint : chainAtClick.startPoint;
    const ductSideTip = dEndDuct >= dStartDuct ? chainAtClick.startPoint : chainAtClick.endPoint;
    const orderedPoly =
      dEndDuct >= dStartDuct ? chainAtClick.polyline : [...chainAtClick.polyline].reverse();

    return {
      found: false,
      parsed: { found: false, rawTexts: [] },
      suggestedCropCenter: tagSideTip,
      needsAiFallback: true,
      leaderLink: {
        tagAnchor: tagSideTip,
        ductAttachPoint:
          ductPoints.length > 0
            ? pointToPolylineClosest(ductSideTip, ductPoints, aspect).closest
            : ductSideTip,
        leaderPolyline: orderedPoly,
      },
    };
  }

  return {
    found: false,
    parsed: { found: false, rawTexts: [] },
    suggestedCropCenter: clickPoint,
    needsAiFallback: true,
    leaderLink: {
      tagAnchor: clickPoint,
      ductAttachPoint: attachFromDuct,
      leaderPolyline: [attachFromDuct, clickPoint],
    },
  };
}

/**
 * Reads callout or general drawing text STRICTLY inside a user-drawn marquee box (`boxRect`),
 * ignoring neighboring clutter outside the box. Falls back to AI box OCR when inside-box CAD
 * text is absent (or in `'HVAC'` mode when it lacks readable dimensions / elevation / CFM).
 */
export function readDuctTagInBox(input: {
  boxRect: NormalizedRect;
  ductPoints: NormalizedPoint[];
  segments: PdfVectorSegment[];
  textAnnotations?: CadTextAnnotation[];
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  aspectRatio: number;
  textMode?: 'HVAC' | 'GENERAL';
}): LeaderTagDetectionResult {
  const {
    boxRect,
    ductPoints,
    segments,
    textAnnotations = [],
    layers = [],
    hiddenLayerIndices,
    spatialIndex,
    aspectRatio,
    textMode = 'HVAC',
  } = input;

  const isGeneral = textMode === 'GENERAL';
  const aspect = Math.max(0.1, aspectRatio || 1);
  const rawMinX = Math.min(boxRect.x, boxRect.x + boxRect.w);
  const rawMaxX = Math.max(boxRect.x, boxRect.x + boxRect.w);
  const rawMinY = Math.min(boxRect.y, boxRect.y + boxRect.h);
  const rawMaxY = Math.max(boxRect.y, boxRect.y + boxRect.h);
  const edgePad = 0.0012;
  const minX = rawMinX - edgePad;
  const maxX = rawMaxX + edgePad;
  const minY = rawMinY - edgePad;
  const maxY = rawMaxY + edgePad;

  const boxCenter: NormalizedPoint = {
    x: (rawMinX + rawMaxX) * 0.5,
    y: (rawMinY + rawMaxY) * 0.5,
  };

  const attachFromDuct =
    ductPoints.length > 0
      ? pointToPolylineClosest(boxCenter, ductPoints, aspect).closest
      : boxCenter;

  const inside = textAnnotations
    .filter((ann) => {
      const trimmed = ann.text?.trim();
      if (!trimmed) return false;
      if (
        hiddenLayerIndices &&
        ann.layerIndex !== undefined &&
        hiddenLayerIndices.has(ann.layerIndex)
      ) {
        return false;
      }
      if (ann.y < minY - 0.004 || ann.y > maxY + 0.004) return false;
      if (ann.x >= minX && ann.x <= maxX) return true;
      // Check left-, center-, and right-aligned text spans when anchor sits near box edge
      const estSpanX = Math.min(0.14, Math.max(0.012, (trimmed.length * 0.0042) / aspect));
      const spans: Array<[number, number]> = [
        [ann.x, ann.x + estSpanX],
        [ann.x - estSpanX * 0.5, ann.x + estSpanX * 0.5],
        [ann.x - estSpanX, ann.x],
      ];
      return spans.some(([sLeft, sRight]) => {
        const overlapX = Math.min(rawMaxX, sRight) - Math.max(rawMinX, sLeft);
        const boxW = Math.max(1e-4, rawMaxX - rawMinX);
        return overlapX > 0 && (overlapX / estSpanX >= 0.45 || overlapX / boxW >= 0.45);
      });
    })
    .sort((a, b) => (Math.abs(a.y - b.y) > 0.006 ? a.y - b.y : a.x - b.x));

  const texts = inside.map((a) => a.text.trim());
  const rawParsed: ParsedHvacCalloutInfo =
    texts.length > 0 ? parseHvacCalloutTexts(texts) : { found: false, rawTexts: [] };
  const parsed: ParsedHvacCalloutInfo =
    isGeneral && rawParsed.rawTexts.length > 0 ? { ...rawParsed, found: true } : rawParsed;

  const anchor: NormalizedPoint =
    inside.length > 0
      ? {
          x: inside.reduce((s, a) => s + a.x, 0) / inside.length,
          y: inside.reduce((s, a) => s + a.y, 0) / inside.length,
        }
      : boxCenter;

  let ductAttach = attachFromDuct;
  let leaderPolyline: NormalizedPoint[] | undefined = [attachFromDuct, anchor];

  if (segments.length > 0) {
    const chain = traceLeaderChainFromPoint(anchor, segments, {
      aspectRatio: aspect,
      spatialIndex,
      hiddenLayerIndices,
      maxPickIso: Math.max(0.032, Math.hypot(boxRect.w * aspect, boxRect.h) * 0.6),
    });
    if (chain) {
      const dStart = isotropicDistance(chain.startPoint, anchor, aspect);
      const dEnd = isotropicDistance(chain.endPoint, anchor, aspect);
      const farTip = dStart <= dEnd ? chain.endPoint : chain.startPoint;
      ductAttach =
        ductPoints.length > 0
          ? pointToPolylineClosest(farTip, ductPoints, aspect).closest
          : farTip;
      leaderPolyline =
        dStart <= dEnd ? [...chain.polyline].reverse() : chain.polyline;
      if (!parsed.system && chain.layerIndex !== undefined) {
        const lName = layers.find((l) => l.index === chain.layerIndex)?.name ?? '';
        const cls = classifyHvacLayerSystem(lName);
        if (cls !== 'OTHER') parsed.system = cls;
      }
    }
  }

  const boxComplete = isGeneral
    ? parsed.rawTexts.length > 0
    : parsed.found && hasNumericDuctSpec(parsed);

  if (boxComplete) {
    return {
      found: true,
      parsed,
      leaderLink: {
        tagAnchor: anchor,
        ductAttachPoint: ductAttach,
        leaderPolyline,
        rawTagText: parsed.rawTexts.slice(0, 3).join(' · '),
      },
    };
  }

  return {
    found: parsed.found,
    parsed,
    suggestedCropCenter: boxCenter,
    suggestedBoxRect: boxRect,
    needsAiFallback: true,
    leaderLink: {
      tagAnchor: anchor,
      ductAttachPoint: ductAttach,
      leaderPolyline,
      ...(parsed.rawTexts.length > 0
        ? { rawTagText: parsed.rawTexts.slice(0, 3).join(' · ') }
        : {}),
    },
  };
}

/**
 * Convenience reader for Measurement tools: extracts any CAD/PDF text or leader-linked info
 * (e.g. room labels, duct IDs like "duct 30830", or HVAC specs) without filtering out non-numeric notes.
 */
export function readMeasurementTextAtClick(input: {
  clickPoint: NormalizedPoint;
  targetPoints?: NormalizedPoint[];
  segments: PdfVectorSegment[];
  textAnnotations?: CadTextAnnotation[];
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  aspectRatio: number;
}): { detection: LeaderTagDetectionResult; formattedText: string } {
  const detection = readDuctTagOrLeaderAtClick({
    clickPoint: input.clickPoint,
    ductPoints: input.targetPoints ?? [],
    segments: input.segments,
    textAnnotations: input.textAnnotations,
    layers: input.layers,
    hiddenLayerIndices: input.hiddenLayerIndices,
    spatialIndex: input.spatialIndex,
    aspectRatio: input.aspectRatio,
    textMode: 'GENERAL',
  });
  return {
    detection,
    formattedText: formatMeasurementInfoFromCallout(detection.parsed),
  };
}

/**
 * Convenience box reader for Measurement tools: captures any CAD/PDF text strictly inside `boxRect`.
 */
export function readMeasurementTextInBox(input: {
  boxRect: NormalizedRect;
  targetPoints?: NormalizedPoint[];
  segments: PdfVectorSegment[];
  textAnnotations?: CadTextAnnotation[];
  layers?: CadLayerInfo[];
  hiddenLayerIndices?: ReadonlySet<number>;
  spatialIndex?: SpatialIndexLike;
  aspectRatio: number;
}): { detection: LeaderTagDetectionResult; formattedText: string } {
  const detection = readDuctTagInBox({
    boxRect: input.boxRect,
    ductPoints: input.targetPoints ?? [],
    segments: input.segments,
    textAnnotations: input.textAnnotations,
    layers: input.layers,
    hiddenLayerIndices: input.hiddenLayerIndices,
    spatialIndex: input.spatialIndex,
    aspectRatio: input.aspectRatio,
    textMode: 'GENERAL',
  });
  return {
    detection,
    formattedText: formatMeasurementInfoFromCallout(detection.parsed),
  };
}
