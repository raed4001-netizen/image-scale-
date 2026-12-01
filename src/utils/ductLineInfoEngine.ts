import {
  AppLanguage,
  CadLayerInfo,
  CadTextAnnotation,
  DuctCenterlineSnapResult,
  DuctCorridorBoundary,
  DuctLeaderTagLink,
  DuctLineInfoSnapshot,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSmartCursorGuide,
  DuctVertexEvent,
  GiantDuctTraceResult,
  HvacSystemCategory,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfVectorSegment,
  SmartDetectedHvacSymbol,
  SmartDuctShapeSource,
  SpatialIndexLike,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  convertLength,
  formatNumeric,
  getScaleFactorPerHeight,
  isotropicDistance,
  solveCircularArcFromThreePoints,
} from './geometry';
import { classifyHvacLayerSystem } from './hvacDuctTakeoff';
import { getSmacnaGaugeLabel, parseDuctSizeTag } from './hvacFittingsAndSizesEngine';
import { computeDuctAirflowMetrics, parseCfmFromCadText } from './hvacSectionSizingEngine';
import { detectLeaderTagForDuctSegment } from './hvacLeaderTagEngine';
import type { CadArcElbowHit, SmartDuctDraftAnalysis } from './smartDuctPathEngine';
import { computeDuctRunLengthAndGiArea, getDuctFittingEventShortLabel } from './smartDuctPathEngine';
import {
  classifyDuctGeometryShape,
  findNearbySymbolsForDuctPath,
} from './smartDuctViewportEngine';

function pointToSegmentDistIso(
  pt: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspect: number
): number {
  const ax = a.x * aspect;
  const ay = a.y;
  const bx = b.x * aspect;
  const by = b.y;
  const px = pt.x * aspect;
  const py = pt.y;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-10) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/**
 * Parses CAD duct elevation notations such as:
 * - "EL +3200", "EL.3200", "EL=2800 mm", "FFL+3100"
 * - "BOP +3.20m", "CL +2.85 m", "INV -0.45m"
 */
export function parseElevationMmFromCadText(rawText: string): number | undefined {
  if (!rawText) return undefined;
  const text = rawText.trim();
  if (text.length > 48) return undefined;
  const m = text.match(
    /(?:^|[^A-Za-z0-9])(?:EL|ELEV|BOP|TOP|TOS|BOC|CL|FFL)\.?\s*[:=]?\s*([+-]?\s*\d{1,5}(?:\.\d+)?)\s*(mm|cm|m)?(?=$|[^A-Za-z0-9])/i
  );
  if (!m) return undefined;
  const numeric = Number(m[1].replace(/\s+/g, ''));
  if (!Number.isFinite(numeric)) return undefined;
  const unit = (m[2] ?? '').toLowerCase();
  let mm: number;
  if (unit === 'm' || (unit === '' && m[1].includes('.') && Math.abs(numeric) < 40)) {
    mm = Math.round(numeric * 1000);
  } else if (unit === 'cm') {
    mm = Math.round(numeric * 10);
  } else {
    mm = Math.round(numeric);
  }
  if (mm < -5000 || mm > 30000) return undefined;
  return mm;
}

/**
 * Infers HVAC system category from nearby CAD tag abbreviations when layer metadata is absent/OTHER.
 */
function inferSystemFromCadText(text: string): HvacSystemCategory | null {
  if (!text) return null;
  const upper = text.toUpperCase();
  if (/\b(?:SUPPLY|SAD|SA)\b/.test(upper)) return 'SUPPLY';
  if (/\b(?:RETURN|RAD|RA)\b/.test(upper)) return 'RETURN';
  if (/\b(?:EXHAUST|EAD|EA|KITCHEN\s*EX|TOILET\s*EX)\b/.test(upper)) return 'EXHAUST';
  if (/\b(?:FRESH|FA|FAD|OSA|OA|MAKEUP|MUA)\b/.test(upper)) return 'FRESH';
  if (/\b(?:FLEX|FD)\b/.test(upper)) return 'FLEX';
  return null;
}

/**
 * Converts a screen-space pixel nudge `(dxScreenPx, dyScreenPx)` into clamped `[0, 1]`
 * normalized page coordinates at the current `zoom` level.
 */
export function computeVertexNudgeNorm(
  point: NormalizedPoint,
  dxScreenPx: number,
  dyScreenPx: number,
  pageWidthPx: number,
  pageHeightPx: number,
  zoom: number
): NormalizedPoint {
  const safeZoom = Math.max(0.05, zoom || 1);
  const safeW = Math.max(1, pageWidthPx || 1);
  const safeH = Math.max(1, pageHeightPx || 1);
  return {
    x: Math.max(0, Math.min(1, point.x + dxScreenPx / (safeW * safeZoom))),
    y: Math.max(0, Math.min(1, point.y + dyScreenPx / (safeH * safeZoom))),
  };
}

function formatStopBoundaryLabel(
  boundary: DuctCorridorBoundary | null | undefined,
  language: AppLanguage,
  shiftMm?: number
): { kind?: DuctCorridorBoundary['kind']; label?: string } {
  if (!boundary) return {};
  const t = TRANSLATIONS[language];
  switch (boundary.kind) {
    case 'OFFSET_STEP':
      return {
        kind: boundary.kind,
        label: shiftMm ? `${t.ductOffsetStopBadge} ${shiftMm} mm` : t.ductOffsetStopBadge,
      };
    case 'END_CAP':
      return { kind: boundary.kind, label: t.ductEndCapStopBadge };
    case 'DAMPER_OR_SEAM':
      return { kind: boundary.kind, label: t.ductDamperStopBadge };
    case 'CROSS_WALL':
      return { kind: boundary.kind, label: t.ductCrossWallStopBadge };
    default:
      return { kind: boundary.kind, label: t.ductStopLineBadge };
  }
}

export interface ResolveDuctLineInfoInput {
  cursorNorm: NormalizedPoint | null;
  draftPoints: NormalizedPoint[];
  draftCurves?: DuctSegmentCurve[];
  draftEvents?: DuctVertexEvent[];
  corridorGuide?: DuctSmartCursorGuide | null;
  centerlineHit?: DuctCenterlineSnapResult | null;
  giantDuctHit?: GiantDuctTraceResult | null;
  arcElbowHit?: CadArcElbowHit | null;
  layers?: CadLayerInfo[];
  textAnnotations?: CadTextAnnotation[];
  calibration?: PageCalibration;
  displayUnit: MeasurementUnit;
  aspectRatio: number;
  language: AppLanguage;
  manualMeta?: Partial<DuctRunMetadata> & {
    sizeTagSource?: 'AUTO_TEXT' | 'AUTO_WALL_WIDTH' | 'MANUAL' | 'AI';
  };
  systemManuallySet?: boolean;
  shapeManuallyLocked?: boolean;
  nearbySymbols?: SmartDetectedHvacSymbol[];
  analysis?: SmartDuctDraftAnalysis | null;
  segments?: PdfVectorSegment[];
  spatialIndex?: SpatialIndexLike;
  hiddenLayerIndices?: ReadonlySet<number>;
}

/**
 * Resolves a live, unified engineering "Duct Line Info" snapshot for the hovered corridor,
 * giant duct trunk, CAD elbow arc, or active P2P draft segment.
 */
export function resolveDuctLineInfo(
  input: ResolveDuctLineInfoInput
): DuctLineInfoSnapshot | null {
  const {
    cursorNorm,
    draftPoints,
    draftCurves = [],
    draftEvents = [],
    corridorGuide = null,
    centerlineHit = null,
    giantDuctHit = null,
    arcElbowHit = null,
    layers = [],
    textAnnotations = [],
    calibration,
    displayUnit,
    aspectRatio,
    language,
    manualMeta,
    systemManuallySet = false,
    shapeManuallyLocked = false,
    nearbySymbols = [],
    analysis = null,
    segments = [],
    spatialIndex,
    hiddenLayerIndices,
  } = input;

  const t = TRANSLATIONS[language];
  const aspect = Math.max(0.1, aspectRatio || 1);
  const mmPerHeight = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const unitShort = t.units[displayUnit].short;

  const hasHoveredEntity = Boolean(corridorGuide || centerlineHit || giantDuctHit || arcElbowHit);
  if (!hasHoveredEntity && draftPoints.length === 0) {
    return null;
  }

  const probePoint: NormalizedPoint =
    corridorGuide?.snappedPoint ??
    arcElbowHit?.snapPoint ??
    centerlineHit?.snappedPoint ??
    cursorNorm ??
    draftPoints[draftPoints.length - 1];

  if (!probePoint) return null;

  const sourceKind: DuctLineInfoSnapshot['sourceKind'] = arcElbowHit
    ? 'CAD_ARC'
    : giantDuctHit
      ? 'GIANT_RUN'
      : corridorGuide || centerlineHit
        ? 'CORRIDOR'
        : 'ACTIVE_RUN';

  let corridorSegment: [NormalizedPoint, NormalizedPoint] | undefined;
  if (corridorGuide) {
    corridorSegment = corridorGuide.corridorCenterline;
  } else if (centerlineHit) {
    corridorSegment = centerlineHit.centerline;
  } else if (giantDuctHit && giantDuctHit.points.length >= 2) {
    corridorSegment = [
      giantDuctHit.points[0],
      giantDuctHit.points[giantDuctHit.points.length - 1],
    ];
  } else if (arcElbowHit) {
    corridorSegment = [arcElbowHit.startPoint, arcElbowHit.endPoint];
  } else if (draftPoints.length > 0 && cursorNorm) {
    corridorSegment = [draftPoints[draftPoints.length - 1], cursorNorm];
  } else if (draftPoints.length >= 2) {
    corridorSegment = [
      draftPoints[draftPoints.length - 2],
      draftPoints[draftPoints.length - 1],
    ];
  }

  const layerIndex =
    corridorGuide?.layerIndex ??
    arcElbowHit?.curve.layerIndex ??
    centerlineHit?.layerIndex ??
    giantDuctHit?.layerIndex;

  const layerObj =
    layerIndex !== undefined ? layers.find((l) => l.index === layerIndex) : undefined;
  const layerName = layerObj?.name;

  // Bounded CAD text search around the hovered corridor / active segment
  let bestSizeTag: {
    parsed: NonNullable<ReturnType<typeof parseDuctSizeTag>>;
    rawText: string;
    dist: number;
  } | null = null;
  let bestCfmTag: { cfm: number; rawText: string; dist: number } | null = null;
  let bestElTag: { elMm: number; rawText: string; dist: number } | null = null;
  let inferredSystemFromText: HvacSystemCategory | null = null;
  let bestTextSysDist = 0.065;

  if (textAnnotations.length > 0) {
    const searchSeg = corridorSegment ?? [probePoint, probePoint];
    const maxTagSearchIso = 0.068;
    for (let i = 0; i < textAnnotations.length; i++) {
      const a = textAnnotations[i];
      if (layerIndex !== undefined && a.layerIndex !== undefined && a.layerIndex !== layerIndex) {
        // Still allow annotations slightly further only if very close spatially (< 0.028)
        const quickD = isotropicDistance(probePoint, { x: a.x, y: a.y }, aspect);
        if (quickD > 0.028) continue;
      }
      const d =
        corridorSegment
          ? pointToSegmentDistIso({ x: a.x, y: a.y }, searchSeg[0], searchSeg[1], aspect)
          : isotropicDistance(probePoint, { x: a.x, y: a.y }, aspect);
      if (d > maxTagSearchIso) continue;

      const parsedSize = parseDuctSizeTag(a.text);
      if (parsedSize && (!bestSizeTag || d < bestSizeTag.dist)) {
        bestSizeTag = { parsed: parsedSize, rawText: a.text.trim(), dist: d };
      }

      const parsedCfm = parseCfmFromCadText(a.text);
      if (parsedCfm !== undefined && (!bestCfmTag || d < bestCfmTag.dist)) {
        bestCfmTag = { cfm: parsedCfm, rawText: a.text.trim(), dist: d };
      }

      const parsedEl = parseElevationMmFromCadText(a.text);
      if (parsedEl !== undefined && (!bestElTag || d < bestElTag.dist)) {
        bestElTag = { elMm: parsedEl, rawText: a.text.trim(), dist: d };
      }

      if (d < bestTextSysDist) {
        const textSys = inferSystemFromCadText(a.text);
        if (textSys) {
          inferredSystemFromText = textSys;
          bestTextSysDist = d;
        }
      }
    }
  }

  let leaderTagLink: DuctLeaderTagLink | undefined;
  const corridorWidthIsoHint =
    corridorGuide?.widthNormIso ??
    centerlineHit?.widthNormIso ??
    giantDuctHit?.widthNormIso ??
    0;

  if (
    segments.length > 0 &&
    textAnnotations.length > 0 &&
    (!bestSizeTag || !bestElTag || !bestCfmTag)
  ) {
    const segPairs: Array<[NormalizedPoint, NormalizedPoint]> = [];
    if (corridorSegment) segPairs.push(corridorSegment);
    for (let i = draftPoints.length - 2; i >= 0; i--) {
      segPairs.push([draftPoints[i], draftPoints[i + 1]]);
    }

    for (const [sp1, sp2] of segPairs) {
      const leaderRes = detectLeaderTagForDuctSegment({
        p1: sp1,
        p2: sp2,
        segments,
        textAnnotations,
        layers,
        hiddenLayerIndices,
        spatialIndex,
        aspectRatio: aspect,
        ductHalfWidthIso: corridorWidthIsoHint > 0 ? corridorWidthIsoHint * 0.5 : 0.015,
      });
      if (leaderRes?.found) {
        const lp = leaderRes.parsed;
        if (!bestSizeTag && (lp.widthMm || lp.diameterMm)) {
          const parsedFromLeader =
            lp.shape === 'ROUND' || lp.shape === 'FLEX'
              ? lp.diameterMm
                ? {
                    sizeKey: `Ø${lp.diameterMm}`,
                    shape: 'ROUND' as const,
                    widthMm: lp.diameterMm,
                    perimeterMeters: (Math.PI * lp.diameterMm) / 1000,
                  }
                : null
              : lp.widthMm && lp.heightMm
                ? {
                    sizeKey: `${lp.widthMm}x${lp.heightMm}`,
                    shape: 'RECTANGULAR' as const,
                    widthMm: lp.widthMm,
                    heightMm: lp.heightMm,
                    perimeterMeters: (2 * (lp.widthMm + lp.heightMm)) / 1000,
                  }
                : null;
          if (parsedFromLeader) {
            bestSizeTag = {
              parsed: parsedFromLeader,
              rawText: lp.matchedSizeTag ?? lp.rawTexts[0] ?? '',
              dist: 0,
            };
          }
        }
        if (!bestElTag && lp.elevationMm !== undefined) {
          bestElTag = {
            elMm: lp.elevationMm,
            rawText: lp.matchedElevationTag ?? `EL ${lp.elevationMm}`,
            dist: 0,
          };
        }
        if (!bestCfmTag && lp.cfm !== undefined) {
          bestCfmTag = {
            cfm: lp.cfm,
            rawText: lp.matchedCfmTag ?? `${lp.cfm} CFM`,
            dist: 0,
          };
        }
        if (!inferredSystemFromText && lp.system) {
          inferredSystemFromText = lp.system;
        }
        if (leaderRes.leaderLink && !leaderTagLink) {
          leaderTagLink = leaderRes.leaderLink;
        }
        if (bestSizeTag && bestElTag && bestCfmTag) break;
      }
    }
  }

  // System classification: explicit manual -> layer name -> nearby text -> analysis -> SUPPLY
  const layerClassified = layerName ? classifyHvacLayerSystem(layerName) : 'OTHER';
  let system: HvacSystemCategory = manualMeta?.system ?? 'SUPPLY';
  let systemInferredFromCad = false;
  if (!systemManuallySet) {
    if (layerClassified !== 'OTHER') {
      system = layerClassified;
      systemInferredFromCad = true;
    } else if (inferredSystemFromText) {
      system = inferredSystemFromText;
      systemInferredFromCad = true;
    } else if (analysis?.suggestedSize.system && analysis.suggestedSize.system !== 'OTHER') {
      system = analysis.suggestedSize.system;
      systemInferredFromCad = true;
    }
  }

  // Wall span measurement in mm from CAD parallel walls
  const widthNormIso =
    corridorGuide?.widthNormIso ??
    centerlineHit?.widthNormIso ??
    giantDuctHit?.widthNormIso ??
    0;
  let wallWidthMm: number | undefined;
  if (mmPerHeight && mmPerHeight > 0 && widthNormIso > 0) {
    const estW = Math.round((widthNormIso * mmPerHeight) / 25) * 25;
    if (estW >= 75 && estW <= 3600) {
      wallWidthMm = estW;
    }
  }

  const manualLocked = manualMeta?.sizeTagSource === 'MANUAL';
  const collectedNearbyTextTags: string[] = [];
  if (bestSizeTag) collectedNearbyTextTags.push(bestSizeTag.rawText);
  if (bestCfmTag) collectedNearbyTextTags.push(bestCfmTag.rawText);

  const isDoubleWallGeom = Boolean(
    giantDuctHit?.isDoubleWallHint ||
      corridorGuide?.wall1 ||
      centerlineHit?.wall1 ||
      (widthNormIso && widthNormIso > 0)
  );
  const detectedShapeCls = giantDuctHit?.detectedShape
    ? {
        shape: giantDuctHit.detectedShape,
        source: (giantDuctHit.shapeSource ?? 'DOUBLE_WALL') as SmartDuctShapeSource,
        confidence: 0.88,
      }
    : classifyDuctGeometryShape({
        layerName,
        textTags: collectedNearbyTextTags,
        isDoubleWall: isDoubleWallGeom,
        points: giantDuctHit?.points ?? draftPoints,
        aspectRatio: aspect,
      });

  let shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' = manualMeta?.shape ?? detectedShapeCls.shape;
  let shapeSource: SmartDuctShapeSource = shapeManuallyLocked ? 'MANUAL' : detectedShapeCls.source;
  const shapeConfidence = shapeManuallyLocked ? 1 : detectedShapeCls.confidence;
  let widthMm = manualMeta?.widthMm;
  let heightMm = manualMeta?.heightMm;
  let diameterMm = manualMeta?.diameterMm;
  let sizeSource: DuctLineInfoSnapshot['sizeSource'] = 'NONE';

  if (manualLocked && (widthMm || diameterMm)) {
    sizeSource = 'MANUAL';
  } else if (bestSizeTag) {
    if (!shapeManuallyLocked) {
      shape =
        detectedShapeCls.shape === 'FLEX'
          ? 'FLEX'
          : bestSizeTag.parsed.shape;
      shapeSource = detectedShapeCls.shape === 'FLEX' ? detectedShapeCls.source : 'TAG';
    }
    if (bestSizeTag.parsed.shape === 'ROUND') {
      diameterMm = bestSizeTag.parsed.widthMm;
      widthMm = undefined;
      heightMm = undefined;
    } else {
      widthMm = bestSizeTag.parsed.widthMm;
      heightMm = bestSizeTag.parsed.heightMm;
      diameterMm = undefined;
    }
    sizeSource = 'CAD_TAG';
  } else if (widthMm || diameterMm) {
    sizeSource = manualMeta?.sizeTagSource === 'AUTO_TEXT' ? 'CAD_TAG' : 'WALL_WIDTH';
    if (!shapeManuallyLocked && hasHoveredEntity) {
      shape = detectedShapeCls.shape;
      shapeSource = detectedShapeCls.source;
    }
  } else if (wallWidthMm) {
    if (!shapeManuallyLocked) {
      shape = detectedShapeCls.shape;
      shapeSource = detectedShapeCls.source;
    }
    if (shape === 'ROUND' || shape === 'FLEX') {
      diameterMm = wallWidthMm;
    } else {
      widthMm = wallWidthMm;
    }
    sizeSource = 'WALL_WIDTH';
  } else if (analysis?.suggestedSize.widthMm || analysis?.suggestedSize.diameterMm) {
    if (!shapeManuallyLocked) {
      shape = analysis.suggestedSize.shape;
      shapeSource = analysis.suggestedSize.sourceTag ? 'TAG' : detectedShapeCls.source;
    }
    widthMm = analysis.suggestedSize.widthMm;
    heightMm = analysis.suggestedSize.heightMm;
    diameterMm = analysis.suggestedSize.diameterMm;
    sizeSource = analysis.suggestedSize.sourceTag ? 'CAD_TAG' : 'WALL_WIDTH';
  } else if (!shapeManuallyLocked && hasHoveredEntity) {
    shape = detectedShapeCls.shape;
    shapeSource = detectedShapeCls.source;
  }

  const sizeLabel =
    (shape === 'ROUND' || shape === 'FLEX') && diameterMm && diameterMm > 0
      ? `Ø${diameterMm} mm`
      : widthMm && widthMm > 0 && heightMm && heightMm > 0
        ? `${widthMm}×${heightMm} mm`
        : widthMm && widthMm > 0
          ? `${widthMm} mm`
          : '—';

  const elevationMm = manualMeta?.elevationMm ?? bestElTag?.elMm;
  const cfm = manualMeta?.cfm ?? bestCfmTag?.cfm;

  const airflow = computeDuctAirflowMetrics(shape, widthMm, heightMm, diameterMm, cfm);

  let maxSideMm = 0;
  if ((shape === 'ROUND' || shape === 'FLEX') && diameterMm && diameterMm > 0) {
    maxSideMm = diameterMm;
  } else if (widthMm && widthMm > 0) {
    maxSideMm = Math.max(widthMm, heightMm && heightMm > 0 ? heightMm : widthMm);
  }
  const gaugeLabel = getSmacnaGaugeLabel(maxSideMm);

  // Corridor / preview segment length
  let corridorIso = 0;
  if (giantDuctHit && giantDuctHit.normLengthIso > 0) {
    corridorIso = giantDuctHit.normLengthIso;
  } else if (arcElbowHit) {
    if (arcElbowHit.arcLengthMm && mmPerHeight && mmPerHeight > 0) {
      corridorIso = arcElbowHit.arcLengthMm / mmPerHeight;
    } else if (arcElbowHit.arcSamples.length >= 2) {
      for (let i = 0; i < arcElbowHit.arcSamples.length - 1; i++) {
        corridorIso += isotropicDistance(
          arcElbowHit.arcSamples[i],
          arcElbowHit.arcSamples[i + 1],
          aspect
        );
      }
    }
  } else if (corridorSegment) {
    corridorIso = isotropicDistance(corridorSegment[0], corridorSegment[1], aspect);
  }

  const corridorLengthMeters =
    mmPerHeight && mmPerHeight > 0 ? (corridorIso * mmPerHeight) / 1000 : 0;

  const formatMeterText = (meters: number, iso: number): string => {
    if (mmPerHeight && mmPerHeight > 0 && meters > 0) {
      return `${formatNumeric(convertLength(meters, 'm', displayUnit))} ${unitShort}`;
    }
    if (iso > 0) {
      return `${Math.round(iso * 1000)} px`;
    }
    return `0 ${unitShort}`;
  };

  // Cumulative run points including live cursor / corridor target
  const previewRunPoints: NormalizedPoint[] =
    giantDuctHit && giantDuctHit.points.length >= 2
      ? giantDuctHit.points
      : draftPoints.length > 0 && cursorNorm
        ? [...draftPoints, probePoint]
        : draftPoints.length >= 2
          ? draftPoints
          : corridorSegment
            ? [corridorSegment[0], corridorSegment[1]]
            : [];

  let totalRunLengthMeters = 0;
  let giAreaSqM = 0;
  if (previewRunPoints.length >= 2 && calibration) {
    const assumedH = heightMm ?? (widthMm ? Math.min(widthMm, 400) : undefined);
    const runCalc = computeDuctRunLengthAndGiArea(
      previewRunPoints,
      {
        shape,
        widthMm,
        heightMm: assumedH,
        diameterMm,
        elevationMm,
        cfm,
        segmentCurves: draftCurves,
        events: draftEvents,
      },
      calibration,
      aspect
    );
    totalRunLengthMeters = runCalc.netLengthMeters;
    giAreaSqM = runCalc.surfaceAreaSqM;
  } else if (analysis) {
    totalRunLengthMeters = analysis.netLengthMeters;
    giAreaSqM = analysis.surfaceAreaSqM;
  }

  // Corridor GI surface area estimate
  let corridorGiAreaSqM = 0;
  if (corridorLengthMeters > 0) {
    if ((shape === 'ROUND' || shape === 'FLEX') && diameterMm && diameterMm > 0) {
      corridorGiAreaSqM = corridorLengthMeters * ((Math.PI * diameterMm) / 1000);
    } else if (widthMm && widthMm > 0) {
      const h = heightMm && heightMm > 0 ? heightMm : widthMm;
      corridorGiAreaSqM = corridorLengthMeters * ((2 * (widthMm + h)) / 1000);
    }
  }

  // Fallback total ISO if uncalibrated
  let totalIso = 0;
  for (let i = 0; i < previewRunPoints.length - 1; i++) {
    const curve = draftCurves.find((c) => c.segmentIndex === i);
    if (curve?.kind === 'ELBOW_ARC' && curve.apex) {
      totalIso += solveCircularArcFromThreePoints(
        previewRunPoints[i],
        curve.apex,
        previewRunPoints[i + 1],
        aspect
      ).arcLengthIso;
    } else {
      totalIso += isotropicDistance(previewRunPoints[i], previewRunPoints[i + 1], aspect);
    }
  }

  const stopInfo = formatStopBoundaryLabel(
    corridorGuide?.upcomingStop,
    language,
    corridorGuide?.offsetJogPreview?.shiftMm
  );

  // Reducer next size preview if boundary indicates reducer
  let reducerNextSizeLabel: string | undefined;
  if (
    corridorGuide?.upcomingStop?.kind === 'REDUCER_NECK' &&
    corridorGuide.upcomingStop.nextWidthNormIso &&
    mmPerHeight &&
    mmPerHeight > 0
  ) {
    const nextW =
      Math.round((corridorGuide.upcomingStop.nextWidthNormIso * mmPerHeight) / 25) * 25;
    if (nextW >= 75) {
      reducerNextSizeLabel = heightMm ? `${nextW}×${heightMm} mm` : `${nextW} mm`;
    }
  }

  // Fittings summary across active run + upcoming CAD feature
  const fittingParts: string[] = [];
  if (arcElbowHit) {
    const rTag = arcElbowHit.radiusMm ? ` R${arcElbowHit.radiusMm}` : '';
    fittingParts.push(`${t.ductArcDetectedTag} ${Math.round(arcElbowHit.sweepDeg)}°${rTag}`);
  }
  if (stopInfo.label) {
    fittingParts.push(stopInfo.label);
  }
  if (analysis && analysis.autoEvents.length > 0) {
    const activeFittings = analysis.autoEvents
      .filter((ev) => ev.fittingType !== 'NONE')
      .slice(-3)
      .map((ev) => getDuctFittingEventShortLabel(ev, language));
    fittingParts.push(...activeFittings);
  }
  const detectedFittingsSummary =
    fittingParts.length > 0 ? Array.from(new Set(fittingParts)).join(' · ') : undefined;

  const symMatch =
    nearbySymbols.length > 0 && previewRunPoints.length >= 2
      ? findNearbySymbolsForDuctPath({
          points: previewRunPoints,
          symbols: nearbySymbols,
          aspectRatio: aspect,
          widthNormIso: widthNormIso > 0 ? widthNormIso : 0.012,
        })
      : null;

  const symSummaryParts: string[] = [];
  if (symMatch && symMatch.counts.total > 0) {
    if (symMatch.counts.diffusers > 0) symSummaryParts.push(`${symMatch.counts.diffusers} DIFF`);
    if (symMatch.counts.dampers > 0) symSummaryParts.push(`${symMatch.counts.dampers} DMP`);
    if (symMatch.counts.vavFcu > 0) symSummaryParts.push(`${symMatch.counts.vavFcu} VAV/FCU`);
    if (symMatch.counts.tees > 0) symSummaryParts.push(`${symMatch.counts.tees} TEE`);
    if (symMatch.counts.reducers > 0) symSummaryParts.push(`${symMatch.counts.reducers} RED`);
  }

  return {
    sourceKind,
    layerIndex,
    layerName,
    system,
    systemInferredFromCad,
    shape,
    widthMm,
    heightMm,
    diameterMm,
    sizeLabel,
    sizeSource,
    matchedSizeTag: bestSizeTag?.rawText ?? analysis?.suggestedSize.sourceTag,
    elevationMm,
    matchedElevationTag: bestElTag?.rawText,
    cfm,
    matchedCfmTag: bestCfmTag?.rawText,
    velocityMs: airflow.velocityMs,
    velocityFpm: airflow.velocityFpm,
    gaugeLabel,
    corridorLengthMeters,
    corridorLengthDisplayText: formatMeterText(corridorLengthMeters, corridorIso),
    totalRunLengthMeters,
    totalRunLengthDisplayText: formatMeterText(totalRunLengthMeters, totalIso),
    corridorGiAreaSqM,
    giAreaSqM: giAreaSqM > 0 ? giAreaSqM : corridorGiAreaSqM,
    wallWidthMm,
    stopKind: stopInfo.kind,
    stopLabel: stopInfo.label,
    offsetShiftMm: corridorGuide?.offsetJogPreview?.shiftMm,
    reducerNextSizeLabel,
    arcElbow: arcElbowHit
      ? {
          sweepDeg: Math.round(arcElbowHit.sweepDeg),
          radiusMm: arcElbowHit.radiusMm,
          heelRadiusMm: arcElbowHit.heelRadiusMm,
          arcLengthMm: arcElbowHit.arcLengthMm,
          heelArcLengthMm: arcElbowHit.heelArcLengthMm,
        }
      : undefined,
    detectedFittingsSummary,
    shapeSource,
    shapeConfidence,
    nearbySymbolSummary: symSummaryParts.length > 0 ? symSummaryParts.join(' · ') : undefined,
    nearbyDiffusersCount: symMatch?.counts.diffusers ?? 0,
    nearbyDampersCount: symMatch?.counts.dampers ?? 0,
    nearbyVavCount: symMatch?.counts.vavFcu ?? 0,
    nearbyTeesCount: symMatch?.counts.tees ?? 0,
    snappedPoint: probePoint,
    corridorSegment,
    ...(leaderTagLink ? { leaderTagLink } : {}),
  };
}
