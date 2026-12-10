import {
  AppLanguage,
  DuctReducerAlignment,
  DuctSegmentCurve,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import {
  buildDoubleWallDuctSvgData,
  DoubleWallDuctSvgData,
  getScaleFactorPerHeight,
  solveCircularArcFromThreePoints,
} from './geometry';
import {
  DuctDimUnit,
  formatDuctSizeTupleForUnit,
} from './hvacFittingAutoNameInfo';
import { resolveGeneralMeasurementHvacSummary } from './generalMeasureFittingEngine';
import { formatReducerAlignmentShortTag } from './measurementGroupEngine';
import { formatMmForUnit } from './ductSnapAndReducer';

export interface GeneralReducerVisualZone {
  segmentIndex: number;
  code: string;
  label: string;
  fromToText: string;
  alignment: DuctReducerAlignment;
  alignmentTag: string;
  startPtPx: { x: number; y: number };
  endPtPx: { x: number; y: number };
  collarStartA: { x: number; y: number };
  collarStartB: { x: number; y: number };
  collarEndA: { x: number; y: number };
  collarEndB: { x: number; y: number };
  badgeAnchorPx: { x: number; y: number };
}

export interface GeneralOffsetVisualZone {
  segmentIndex: number;
  code: string;
  label: string;
  direction: 'RISE' | 'DROP' | 'LATERAL';
  depthMm: number;
  angleDeg: number;
  midPtPx: { x: number; y: number };
  /** SVG S-jog Z-step break symbol centered at offset midpoint */
  jogPathD: string;
  /** Directional arrowhead path on the offset jog */
  arrowPathD: string;
  badgeAnchorPx: { x: number; y: number };
}

export interface GeneralMeasureGraphicSvgData {
  doubleWall: DoubleWallDuctSvgData | null;
  reducerZones: GeneralReducerVisualZone[];
  offsetZones: GeneralOffsetVisualZone[];
  hasSizeGraphics: boolean;
  isCombinedSplit: boolean;
}

function lerpPt(a: NormalizedPoint, b: NormalizedPoint, t: number): NormalizedPoint {
  return {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
  };
}

function getPxPerMm(calibration: PageCalibration | undefined, pageHeightPx: number): number {
  const rawMmPerH = calibration ? getScaleFactorPerHeight(calibration, 'mm') : null;
  const mmPerH = rawMmPerH && rawMmPerH > 0 ? rawMmPerH : 14000;
  return pageHeightPx / mmPerH;
}

function clampHalfPx(widthMm: number | undefined, pxPerMm: number): number {
  const w = widthMm && widthMm > 0 ? widthMm : 200;
  return Math.max(2, Math.min(360, w * 0.5 * pxPerMm));
}

function buildCollarEnds(
  pt: { x: number; y: number },
  nx: number,
  ny: number,
  halfPx: number
): { a: { x: number; y: number }; b: { x: number; y: number } } {
  const pad = Math.max(2.5, halfPx * 0.14);
  const r = halfPx + pad;
  return {
    a: { x: pt.x + nx * r, y: pt.y + ny * r },
    b: { x: pt.x - nx * r, y: pt.y - ny * r },
  };
}

function buildOffsetJogSymbol(
  midPx: { x: number; y: number },
  tx: number,
  ty: number,
  nx: number,
  ny: number,
  direction: 'RISE' | 'DROP' | 'LATERAL',
  halfPx: number
): { jogPathD: string; arrowPathD: string } {
  const spanHalf = Math.max(7, Math.min(22, halfPx * 0.85));
  const jogAmp = Math.max(6, Math.min(18, halfPx * 0.65));
  const dirSign = direction === 'DROP' ? 1 : -1;

  // 4-point S/Z offset break across the duct segment axis
  const p1 = {
    x: midPx.x - tx * spanHalf,
    y: midPx.y - ty * spanHalf,
  };
  const p2 = {
    x: midPx.x - tx * (spanHalf * 0.28) + nx * (jogAmp * dirSign),
    y: midPx.y - ty * (spanHalf * 0.28) + ny * (jogAmp * dirSign),
  };
  const p3 = {
    x: midPx.x + tx * (spanHalf * 0.28) - nx * (jogAmp * dirSign),
    y: midPx.y + ty * (spanHalf * 0.28) - ny * (jogAmp * dirSign),
  };
  const p4 = {
    x: midPx.x + tx * spanHalf,
    y: midPx.y + ty * spanHalf,
  };

  const f = (v: number) => v.toFixed(1);
  const jogPathD = `M ${f(p1.x)} ${f(p1.y)} L ${f(p2.x)} ${f(p2.y)} L ${f(p3.x)} ${f(p3.y)} L ${f(p4.x)} ${f(p4.y)}`;

  // Small directional vertical arrow beside the jog indicating Up / Down / Lateral
  const arrowCenter = {
    x: midPx.x + nx * (halfPx + 10) * dirSign,
    y: midPx.y + ny * (halfPx + 10) * dirSign,
  };
  const arrowPathD =
    direction === 'LATERAL'
      ? `M ${f(arrowCenter.x - tx * 5)} ${f(arrowCenter.y - ty * 5)} L ${f(arrowCenter.x + tx * 5)} ${f(arrowCenter.y + ty * 5)}`
      : `M ${f(arrowCenter.x)} ${f(arrowCenter.y - dirSign * 6)} L ${f(arrowCenter.x)} ${f(arrowCenter.y + dirSign * 6)} M ${f(arrowCenter.x - 3.5)} ${f(arrowCenter.y + dirSign * 2)} L ${f(arrowCenter.x)} ${f(arrowCenter.y + dirSign * 6)} L ${f(arrowCenter.x + 3.5)} ${f(arrowCenter.y + dirSign * 2)}`;

  return { jogPathD, arrowPathD };
}

function getArcSamplePointsForCurveItem(
  item: Pick<MeasurementItem, 'points' | 'curveMeta'>,
  aspect: number
): NormalizedPoint[] {
  if (item.points.length < 2) return item.points;
  const isManualThreePt =
    item.points.length === 3 &&
    (!item.curveMeta ||
      (item.curveMeta.kind === 'ARC' && item.curveMeta.lengthIso === undefined));
  if (isManualThreePt) {
    const arc = solveCircularArcFromThreePoints(
      item.points[0],
      item.points[1],
      item.points[2],
      aspect
    );
    if (!arc.isCollinear && arc.radiusIso > 1e-6) {
      return arc.samplePoints(18);
    }
  }
  return item.points;
}

/**
 * Synthesizes live double-wall duct casings, conical Reducer tapers + collars,
 * curved Elbow double-walls, and Offset S-jog visual overlays for any General
 * or Measurement-Group `DISTANCE` or open `CURVE` item with CAD/Read dimensions.
 */
export function buildGeneralMeasureGraphicSvgData(params: {
  item: MeasurementItem;
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  dimUnit?: DuctDimUnit;
}): GeneralMeasureGraphicSvgData | null {
  const {
    item,
    pageWidthPx,
    pageHeightPx,
    calibration,
    displayUnit,
    language,
    dimUnit = displayUnit === 'cm' ? 'cm' : 'mm',
  } = params;

  if (item.ductMeta || item.clearanceMeta) return null;
  if (item.type !== 'DISTANCE' && item.type !== 'CURVE') return null;
  if (item.type === 'CURVE' && item.curveMeta?.closed) return null;
  if (item.points.length < 2) return null;

  const resolved = resolveGeneralMeasurementHvacSummary(
    item,
    pageWidthPx,
    pageHeightPx,
    calibration,
    displayUnit,
    language,
    dimUnit
  );

  const fallbackCurveW =
    item.type === 'CURVE' ? item.curveMeta?.ductWidthMm : undefined;
  if ((!resolved || !resolved.hasDuctSpecs) && (!fallbackCurveW || fallbackCurveW <= 0)) {
    return null;
  }

  const W = pageWidthPx;
  const H = pageHeightPx;
  const aspect = W / Math.max(1, H);
  const pxPerMm = getPxPerMm(calibration, H);
  const ar = language === 'ar';
  const unitTag = ar ? (dimUnit === 'cm' ? 'سم' : 'مم') : dimUnit;

  const reducerZones: GeneralReducerVisualZone[] = [];
  const offsetZones: GeneralOffsetVisualZone[] = [];

  // Case A: Open CURVE (Elbow, optionally tapered Reducer and/or Offset)
  if (item.type === 'CURVE') {
    const seg = resolved?.segments[0];
    const startShape = seg?.startShape ?? resolved?.shape ?? 'RECTANGULAR';
    const startW =
      seg?.isReducer
        ? startShape === 'ROUND' || startShape === 'FLEX'
          ? seg.startDiameterMm ?? seg.startWidthMm
          : seg.startWidthMm ?? seg.startDiameterMm
        : seg?.shape === 'ROUND' || seg?.shape === 'FLEX'
          ? seg?.diameterMm ?? seg?.widthMm
          : seg?.widthMm ?? seg?.diameterMm ?? fallbackCurveW;

    const endShape = seg?.shape ?? startShape;
    const endW =
      seg?.shape === 'ROUND' || seg?.shape === 'FLEX'
        ? seg.diameterMm ?? seg.widthMm
        : seg?.widthMm ?? seg?.diameterMm ?? startW;

    if (!startW || startW <= 0) return null;

    const sampled = getArcSamplePointsForCurveItem(item, aspect);
    if (sampled.length < 2) return null;

    const isRed = Boolean(seg?.isReducer && endW && endW > 0);
    const isOff = Boolean(seg?.isOffset && seg?.offsetDirection && seg?.offsetDepthMm);
    const segCount = sampled.length - 1;
    const redEndIdx = isRed && isOff ? Math.max(1, Math.floor(segCount * 0.5)) : segCount;

    const subWidths: number[] = [];
    const subCurves: DuctSegmentCurve[] = [];
    for (let s = 0; s < segCount; s++) {
      if (isRed && endW && s < redEndIdx) {
        const wA = startW + ((endW - startW) * s) / redEndIdx;
        const wB = startW + ((endW - startW) * (s + 1)) / redEndIdx;
        subWidths.push(wA);
        subCurves.push({
          segmentIndex: s,
          kind: 'REDUCER',
          endWidthMm: wB,
          reducerAlignment: seg?.reducerAlignment ?? 'MIDDLE',
        });
      } else {
        subWidths.push(isRed && endW ? endW : startW);
      }
    }

    const doubleWall = buildDoubleWallDuctSvgData(
      sampled,
      subCurves,
      startW,
      startW,
      startShape,
      calibration,
      W,
      H,
      subWidths
    );

    if (isRed && seg) {
      const pStart = { x: sampled[0].x * W, y: sampled[0].y * H };
      const splitNode = sampled[Math.min(redEndIdx, sampled.length - 1)];
      const pEnd = { x: splitNode.x * W, y: splitNode.y * H };
      const tEndNext = sampled[Math.min(1, sampled.length - 1)];
      const sdx = tEndNext.x * W - pStart.x;
      const sdy = tEndNext.y * H - pStart.y;
      const sLen = Math.hypot(sdx, sdy) || 1;
      const snx = -sdy / sLen;
      const sny = sdx / sLen;

      const prevSplit = sampled[Math.max(0, Math.min(redEndIdx, sampled.length - 1) - 1)];
      const edx = pEnd.x - prevSplit.x * W;
      const edy = pEnd.y - prevSplit.y * H;
      const eLen = Math.hypot(edx, edy) || 1;
      const enx = -edy / eLen;
      const eny = edx / eLen;

      const hw1 = clampHalfPx(startW, pxPerMm);
      const hw2 = clampHalfPx(endW ?? startW, pxPerMm);
      const c1 = buildCollarEnds(pStart, snx, sny, hw1);
      const c2 = buildCollarEnds(pEnd, enx, eny, hw2);

      const midNode = sampled[Math.max(0, Math.floor(redEndIdx * 0.5))];
      const fromText =
        resolved?.fromSizeText ??
        formatDuctSizeTupleForUnit(startShape, seg.startWidthMm, seg.startHeightMm, seg.startDiameterMm, dimUnit);
      const toText =
        resolved?.toSizeText ??
        formatDuctSizeTupleForUnit(endShape, seg.widthMm, seg.heightMm, seg.diameterMm, dimUnit);
      const align = seg.reducerAlignment ?? 'MIDDLE';
      const alignTag = formatReducerAlignmentShortTag(align, language);

      reducerZones.push({
        segmentIndex: 0,
        code: isOff ? 'R1' : item.groupMeta?.partCode || 'R1',
        label: ar ? `نقّاص ${fromText} → ${toText}` : `R1 ${fromText} → ${toText}`,
        fromToText: `${fromText} → ${toText} ${unitTag}`,
        alignment: align,
        alignmentTag: alignTag,
        startPtPx: pStart,
        endPtPx: pEnd,
        collarStartA: c1.a,
        collarStartB: c1.b,
        collarEndA: c2.a,
        collarEndB: c2.b,
        badgeAnchorPx: {
          x: midNode.x * W - 12 * snx,
          y: midNode.y * H - 12 * sny,
        },
      });
    }

    if (isOff && seg?.offsetDirection && seg?.offsetDepthMm) {
      const offIdx = isRed
        ? Math.min(sampled.length - 2, Math.max(redEndIdx, Math.floor(segCount * 0.75)))
        : Math.max(0, Math.floor(segCount * 0.5));
      const a = sampled[offIdx];
      const b = sampled[Math.min(sampled.length - 1, offIdx + 1)];
      const ax = a.x * W;
      const ay = a.y * H;
      const bx = b.x * W;
      const by = b.y * H;
      const dx = bx - ax;
      const dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const tx = dx / len;
      const ty = dy / len;
      const nx = -ty;
      const ny = tx;
      const midPx = { x: (ax + bx) * 0.5, y: (ay + by) * 0.5 };
      const hw = clampHalfPx(endW ?? startW, pxPerMm);
      const { jogPathD, arrowPathD } = buildOffsetJogSymbol(
        midPx,
        tx,
        ty,
        nx,
        ny,
        seg.offsetDirection,
        hw
      );
      const dirSym = seg.offsetDirection === 'DROP' ? '↓' : seg.offsetDirection === 'RISE' ? '↑' : '↔';
      const depthStr = `${formatMmForUnit(seg.offsetDepthMm, dimUnit)}${unitTag}`;
      offsetZones.push({
        segmentIndex: 0,
        code: 'O1',
        label: ar ? `أوفست O1 ${dirSym} ${depthStr}` : `O1 Offset ${dirSym} ${depthStr}`,
        direction: seg.offsetDirection,
        depthMm: seg.offsetDepthMm,
        angleDeg: seg.offsetElbowAngleDeg ?? 45,
        midPtPx: midPx,
        jogPathD,
        arrowPathD,
        badgeAnchorPx: {
          x: midPx.x + nx * (hw + 18),
          y: midPx.y + ny * (hw + 18),
        },
      });
    }

    return {
      doubleWall,
      reducerZones,
      offsetZones,
      hasSizeGraphics: Boolean(doubleWall),
      isCombinedSplit: Boolean(isRed && isOff),
    };
  }

  // Case B: Straight / Polyline DISTANCE measurement
  if (!resolved || !resolved.hasDuctSpecs) return null;

  const pts = item.points;
  const origCurvesByIdx = new Map<number, DuctSegmentCurve>();
  for (const c of item.segmentCurves ?? []) {
    origCurvesByIdx.set(c.segmentIndex, c);
  }

  // Build possibly partitioned geometry points when a segment combines Reducer + Offset:
  // Upstream 0..0.5 tapers as Reducer, Downstream 0.5..1.0 stays constant end-size for Offset S-jog!
  const drawPts: NormalizedPoint[] = [pts[0]];
  const drawWidthsMm: Array<number | undefined> = [];
  const drawCurves: DuctSegmentCurve[] = [];

  let anyCombinedSplit = false;

  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const seg = resolved.segments[i];
    const origCurve = origCurvesByIdx.get(i);

    const endShape = seg?.shape ?? resolved.shape;
    const startShape = seg?.startShape ?? endShape;
    const endW =
      endShape === 'ROUND' || endShape === 'FLEX'
        ? seg?.diameterMm ?? seg?.widthMm
        : seg?.widthMm ?? seg?.diameterMm;
    const startW = seg?.isReducer
      ? startShape === 'ROUND' || startShape === 'FLEX'
        ? seg.startDiameterMm ?? seg.startWidthMm ?? endW
        : seg.startWidthMm ?? seg.startDiameterMm ?? endW
      : endW;

    const p1Px = { x: p1.x * W, y: p1.y * H };
    const p2Px = { x: p2.x * W, y: p2.y * H };
    const dx = p2Px.x - p1Px.x;
    const dy = p2Px.y - p1Px.y;
    const len = Math.hypot(dx, dy) || 1;
    const tx = dx / len;
    const ty = dy / len;
    let nx = -ty;
    let ny = tx;
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }

    const isSegRed = Boolean(seg?.isReducer && startW && endW);
    const isSegOff = Boolean(seg?.isOffset && seg?.offsetDirection && seg?.offsetDepthMm);
    const isArcSeg = origCurve?.kind === 'ELBOW_ARC' && Boolean(origCurve.apex);

    if (isSegRed && isSegOff && !isArcSeg && startW && endW && seg) {
      anyCombinedSplit = true;
      const midNorm = lerpPt(p1, p2, 0.5);
      const midPx = { x: midNorm.x * W, y: midNorm.y * H };

      // Part 1 (0..0.5): Tapered Reducer
      const drawIdx1 = drawPts.length - 1;
      drawPts.push(midNorm);
      drawWidthsMm.push(startW);
      drawCurves.push({
        segmentIndex: drawIdx1,
        kind: 'REDUCER',
        endWidthMm: endW,
        reducerAlignment: seg.reducerAlignment ?? 'MIDDLE',
        eccentricSide: origCurve?.eccentricSide ?? 'CENTER',
      });

      // Part 2 (0.5..1.0): Constant-width Offset run
      drawPts.push(p2);
      drawWidthsMm.push(endW);

      const hw1 = clampHalfPx(startW, pxPerMm);
      const hw2 = clampHalfPx(endW, pxPerMm);
      const c1 = buildCollarEnds(p1Px, nx, ny, hw1);
      const c2 = buildCollarEnds(midPx, nx, ny, hw2);

      const fromText =
        formatDuctSizeTupleForUnit(
          startShape,
          seg.startWidthMm,
          seg.startHeightMm,
          seg.startDiameterMm,
          dimUnit
        ) || `${Math.round(startW)}`;
      const toText =
        formatDuctSizeTupleForUnit(
          endShape,
          seg.widthMm,
          seg.heightMm,
          seg.diameterMm,
          dimUnit
        ) || `${Math.round(endW)}`;
      const align = seg.reducerAlignment ?? 'MIDDLE';
      const alignTag = formatReducerAlignmentShortTag(align, language);
      const redMidPx = { x: (p1Px.x + midPx.x) * 0.5, y: (p1Px.y + midPx.y) * 0.5 };

      reducerZones.push({
        segmentIndex: i,
        code: `R${i + 1}`,
        label: ar ? `نقّاص R${i + 1} (${alignTag})` : `R${i + 1} ${fromText}→${toText} (${alignTag})`,
        fromToText: `${fromText} → ${toText} ${unitTag}`,
        alignment: align,
        alignmentTag: alignTag,
        startPtPx: p1Px,
        endPtPx: midPx,
        collarStartA: c1.a,
        collarStartB: c1.b,
        collarEndA: c2.a,
        collarEndB: c2.b,
        badgeAnchorPx: {
          x: redMidPx.x + nx * (Math.max(hw1, hw2) + 18),
          y: redMidPx.y + ny * (Math.max(hw1, hw2) + 18),
        },
      });

      const offMidPx = { x: (midPx.x + p2Px.x) * 0.5, y: (midPx.y + p2Px.y) * 0.5 };
      const { jogPathD, arrowPathD } = buildOffsetJogSymbol(
        offMidPx,
        tx,
        ty,
        nx,
        ny,
        seg.offsetDirection!,
        hw2
      );
      const dirSym =
        seg.offsetDirection === 'DROP' ? '↓' : seg.offsetDirection === 'RISE' ? '↑' : '↔';
      const depthStr = `${formatMmForUnit(seg.offsetDepthMm!, dimUnit)}${unitTag}`;
      offsetZones.push({
        segmentIndex: i,
        code: `O${i + 1}`,
        label: ar
          ? `أوفست O${i + 1} ${dirSym} ${depthStr}`
          : `O${i + 1} Offset ${dirSym} ${depthStr}`,
        direction: seg.offsetDirection!,
        depthMm: seg.offsetDepthMm!,
        angleDeg: seg.offsetElbowAngleDeg ?? 45,
        midPtPx: offMidPx,
        jogPathD,
        arrowPathD,
        badgeAnchorPx: {
          x: offMidPx.x - nx * (hw2 + 18),
          y: offMidPx.y - ny * (hw2 + 18),
        },
      });
    } else {
      const drawIdx = drawPts.length - 1;
      drawPts.push(p2);
      drawWidthsMm.push(startW ?? endW);

      if (origCurve) {
        drawCurves.push({ ...origCurve, segmentIndex: drawIdx });
      } else if (isSegRed && startW && endW && seg) {
        drawCurves.push({
          segmentIndex: drawIdx,
          kind: 'REDUCER',
          endWidthMm: endW,
          reducerAlignment: seg.reducerAlignment ?? 'MIDDLE',
          eccentricSide: 'CENTER',
        });
      }

      if (isSegRed && startW && endW && seg) {
        const hw1 = clampHalfPx(startW, pxPerMm);
        const hw2 = clampHalfPx(endW, pxPerMm);
        const c1 = buildCollarEnds(p1Px, nx, ny, hw1);
        const c2 = buildCollarEnds(p2Px, nx, ny, hw2);
        const fromText =
          formatDuctSizeTupleForUnit(
            startShape,
            seg.startWidthMm,
            seg.startHeightMm,
            seg.startDiameterMm,
            dimUnit
          ) || `${Math.round(startW)}`;
        const toText =
          formatDuctSizeTupleForUnit(
            endShape,
            seg.widthMm,
            seg.heightMm,
            seg.diameterMm,
            dimUnit
          ) || `${Math.round(endW)}`;
        const align = seg.reducerAlignment ?? 'MIDDLE';
        const alignTag = formatReducerAlignmentShortTag(align, language);
        const midPx = { x: (p1Px.x + p2Px.x) * 0.5, y: (p1Px.y + p2Px.y) * 0.5 };
        reducerZones.push({
          segmentIndex: i,
          code: `R${i + 1}`,
          label: ar ? `نقّاص R${i + 1} (${alignTag})` : `R${i + 1} ${fromText}→${toText} (${alignTag})`,
          fromToText: `${fromText} → ${toText} ${unitTag}`,
          alignment: align,
          alignmentTag: alignTag,
          startPtPx: p1Px,
          endPtPx: p2Px,
          collarStartA: c1.a,
          collarStartB: c1.b,
          collarEndA: c2.a,
          collarEndB: c2.b,
          badgeAnchorPx: {
            x: midPx.x + nx * (Math.max(hw1, hw2) + 18),
            y: midPx.y + ny * (Math.max(hw1, hw2) + 18),
          },
        });
      }

      if (isSegOff && seg?.offsetDirection && seg?.offsetDepthMm) {
        const hw = clampHalfPx(endW ?? startW, pxPerMm);
        const midPx = { x: (p1Px.x + p2Px.x) * 0.5, y: (p1Px.y + p2Px.y) * 0.5 };
        const { jogPathD, arrowPathD } = buildOffsetJogSymbol(
          midPx,
          tx,
          ty,
          nx,
          ny,
          seg.offsetDirection,
          hw
        );
        const dirSym =
          seg.offsetDirection === 'DROP' ? '↓' : seg.offsetDirection === 'RISE' ? '↑' : '↔';
        const depthStr = `${formatMmForUnit(seg.offsetDepthMm, dimUnit)}${unitTag}`;
        offsetZones.push({
          segmentIndex: i,
          code: `O${i + 1}`,
          label: ar
            ? `أوفست O${i + 1} ${dirSym} ${depthStr}`
            : `O${i + 1} Offset ${dirSym} ${depthStr}`,
          direction: seg.offsetDirection,
          depthMm: seg.offsetDepthMm,
          angleDeg: seg.offsetElbowAngleDeg ?? 45,
          midPtPx: midPx,
          jogPathD,
          arrowPathD,
          badgeAnchorPx: {
            x: midPx.x - nx * (hw + 18),
            y: midPx.y - ny * (hw + 18),
          },
        });
      }
    }
  }

  const firstW = drawWidthsMm.find((w) => w && w > 0);
  const doubleWall = firstW
    ? buildDoubleWallDuctSvgData(
        drawPts,
        drawCurves,
        resolved.widthMm ?? firstW,
        resolved.diameterMm,
        resolved.shape,
        calibration,
        W,
        H,
        drawWidthsMm
      )
    : null;

  return {
    doubleWall,
    reducerZones,
    offsetZones,
    hasSizeGraphics: Boolean(doubleWall),
    isCombinedSplit: anyCombinedSplit,
  };
}
