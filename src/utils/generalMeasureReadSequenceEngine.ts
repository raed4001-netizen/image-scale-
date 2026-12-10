import {
  AppLanguage,
  CarriedHvacSpecSnapshot,
  DuctReducerAlignment,
  DuctSegmentCurve,
  DuctSegmentSpec,
  HvacSystemCategory,
  MeasurementGroupSession,
  MeasurementItem,
  NormalizedPoint,
  PendingGroupTransition,
} from '../types/scalemeter';
import { ParsedHvacCalloutInfo, parseHvacCalloutTexts } from './hvacLeaderTagEngine';
import { DuctDimUnit, formatDuctSizeTupleForUnit } from './hvacFittingAutoNameInfo';
import { formatMmForUnit } from './ductSnapAndReducer';
import {
  applyReadSpecToGroupSession,
  extractSpecSnapshotFromItem,
  formatReducerAlignmentShortTag,
  hasCarriedDuctDimensions,
  inferReducerAndLevelTransition,
  parsedCalloutToCarriedSpec,
  SYSTEM_SHORT_TAG,
} from './measurementGroupEngine';

function isEligibleGeneralSeqItem(m: MeasurementItem): boolean {
  if (m.ductMeta || m.clearanceMeta) return false;
  if (m.type === 'DISTANCE' && m.points.length >= 2) return true;
  if (m.type === 'CURVE' && m.points.length >= 2 && !m.curveMeta?.closed) return true;
  return false;
}

function endpointDist(a: NormalizedPoint, b: NormalizedPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function getEndpoints(item: MeasurementItem): NormalizedPoint[] {
  if (item.points.length === 0) return [];
  if (item.points.length === 1) return [item.points[0]];
  return [item.points[0], item.points[item.points.length - 1]];
}

function areEndpointConnected(a: MeasurementItem, b: MeasurementItem, tol = 0.045): boolean {
  const ea = getEndpoints(a);
  const eb = getEndpoints(b);
  for (const pa of ea) {
    for (const pb of eb) {
      if (endpointDist(pa, pb) <= tol) return true;
    }
  }
  return false;
}

/**
 * Extracts the trailing (downstream-facing) HVAC spec snapshot from a General or Group
 * measurement item, including reducer end dimensions (`segmentCurves`), `segmentSpecs`,
 * `curveMeta`, `groupMeta.carriedSpec`, or fallback parsed callout text in `item.label`.
 */
export function extractTrailingSpecFromGeneralItem(
  item: MeasurementItem | null | undefined,
  maxSegmentIndex?: number
): CarriedHvacSpecSnapshot | undefined {
  if (!item || item.ductMeta || item.clearanceMeta) return undefined;

  if (maxSegmentIndex === undefined && item.groupMeta?.carriedSpec && hasCarriedDuctDimensions(item.groupMeta.carriedSpec)) {
    return item.groupMeta.carriedSpec;
  }

  const parsedLabel = item.label ? parseHvacCalloutTexts([item.label]) : null;
  const fallbackSys: HvacSystemCategory =
    item.groupMeta?.carriedSpec?.system ?? parsedLabel?.system ?? 'OTHER';

  const specs = [...(item.segmentSpecs ?? [])]
    .filter((s) => maxSegmentIndex === undefined || s.segmentIndex <= maxSegmentIndex)
    .sort((a, b) => a.segmentIndex - b.segmentIndex);

  const lastSpec = specs.length > 0 ? specs[specs.length - 1] : undefined;
  const matchingCurve =
    lastSpec !== undefined
      ? item.segmentCurves?.find(
          (c) => c.segmentIndex === lastSpec.segmentIndex && c.kind === 'REDUCER'
        )
      : item.segmentCurves?.find((c) => c.kind === 'REDUCER');

  // If last segment itself is a REDUCER curve transitioning from `lastSpec` to `endWidthMm`,
  // the downstream-facing size is the Reducer's END size and trailing elevation.
  if (
    matchingCurve &&
    matchingCurve.kind === 'REDUCER' &&
    (matchingCurve.endWidthMm || matchingCurve.endDiameterMm)
  ) {
    const endShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
      matchingCurve.endDiameterMm && !matchingCurve.endWidthMm
        ? lastSpec?.shape === 'FLEX'
          ? 'FLEX'
          : 'ROUND'
        : 'RECTANGULAR';
    const trailingEl =
      parsedLabel?.endElevationMm ??
      parsedLabel?.elevationMm ??
      lastSpec?.elevationMm;
    const trailingElRef =
      parsedLabel?.endElevationRef ??
      parsedLabel?.elevationRef ??
      lastSpec?.elevationRef;
    return {
      shape: endShape,
      ...(matchingCurve.endWidthMm ? { widthMm: matchingCurve.endWidthMm } : {}),
      ...(matchingCurve.endHeightMm ? { heightMm: matchingCurve.endHeightMm } : {}),
      ...(matchingCurve.endDiameterMm ? { diameterMm: matchingCurve.endDiameterMm } : {}),
      system: fallbackSys,
      ...(trailingEl !== undefined ? { elevationMm: trailingEl } : {}),
      ...(trailingElRef ? { elevationRef: trailingElRef } : {}),
      ...(lastSpec?.cfm !== undefined ? { cfm: lastSpec.cfm } : {}),
      ...(item.groupMeta?.tagId ? { tagId: item.groupMeta.tagId } : {}),
      rawLabel: item.label,
    };
  }

  const baseExtracted = maxSegmentIndex === undefined ? extractSpecSnapshotFromItem(item) : undefined;
  if (baseExtracted && hasCarriedDuctDimensions(baseExtracted)) {
    return baseExtracted;
  }

  if (lastSpec && (lastSpec.widthMm || lastSpec.diameterMm || lastSpec.elevationMm !== undefined)) {
    return {
      shape:
        lastSpec.shape ??
        (lastSpec.diameterMm && !lastSpec.widthMm
          ? fallbackSys === 'FLEX'
            ? 'FLEX'
            : 'ROUND'
          : 'RECTANGULAR'),
      ...(lastSpec.widthMm ? { widthMm: lastSpec.widthMm } : {}),
      ...(lastSpec.heightMm ? { heightMm: lastSpec.heightMm } : {}),
      ...(lastSpec.diameterMm ? { diameterMm: lastSpec.diameterMm } : {}),
      system: fallbackSys,
      ...(lastSpec.elevationMm !== undefined ? { elevationMm: lastSpec.elevationMm } : {}),
      ...(lastSpec.elevationRef ? { elevationRef: lastSpec.elevationRef } : {}),
      ...(lastSpec.cfm !== undefined ? { cfm: lastSpec.cfm } : {}),
      ...(item.groupMeta?.tagId ? { tagId: item.groupMeta.tagId } : {}),
      rawLabel: item.label,
    };
  }

  if (item.type === 'CURVE' && item.curveMeta?.ductWidthMm && item.curveMeta.ductWidthMm > 0) {
    return {
      shape: parsedLabel?.shape ?? 'RECTANGULAR',
      widthMm: item.curveMeta.ductWidthMm,
      ...(parsedLabel?.heightMm ? { heightMm: parsedLabel.heightMm } : {}),
      system: fallbackSys,
      ...(parsedLabel?.elevationMm !== undefined ? { elevationMm: parsedLabel.elevationMm } : {}),
      ...(parsedLabel?.elevationRef ? { elevationRef: parsedLabel.elevationRef } : {}),
      rawLabel: item.label,
    };
  }

  if (parsedLabel?.found) {
    const conv = parsedCalloutToCarriedSpec(parsedLabel, item.label, fallbackSys);
    return conv.spec;
  }

  return undefined;
}

/**
 * Finds the immediate predecessor General or Group measurement piece in drawing/sequence order
 * for sequential Read comparisons.
 */
export function findPredecessorForGeneralMeasurement(
  targetItem: MeasurementItem,
  measurements: MeasurementItem[],
  session?: MeasurementGroupSession | null
): { previousItem?: MeasurementItem; previousSpec?: CarriedHvacSpecSnapshot } {
  const targetIdx = measurements.findIndex((m) => m.id === targetItem.id);
  const searchEnd = targetIdx >= 0 ? targetIdx : measurements.length;
  const effGroupId = targetItem.groupMeta?.groupId ?? session?.groupId;

  // 1. Inside a Group: prefer item in the same group with highest seqIndex < target.seqIndex, or prior index
  if (effGroupId) {
    const targetSeq = targetItem.groupMeta?.seqIndex;
    let bestGroupPrev: MeasurementItem | undefined;
    let bestSeq = -Infinity;
    for (let i = 0; i < measurements.length; i++) {
      const cand = measurements[i];
      if (cand.id === targetItem.id) continue;
      if (cand.groupMeta?.groupId !== effGroupId) continue;
      const candSeq = cand.groupMeta?.seqIndex;
      if (targetSeq !== undefined && candSeq !== undefined) {
        if (candSeq < targetSeq && candSeq > bestSeq) {
          bestSeq = candSeq;
          bestGroupPrev = cand;
        }
      } else if (i < searchEnd) {
        bestGroupPrev = cand;
      }
    }
    if (bestGroupPrev) {
      return {
        previousItem: bestGroupPrev,
        previousSpec: extractTrailingSpecFromGeneralItem(bestGroupPrev),
      };
    }
  }

  // 2. Un-grouped General measurements on the same page:
  //    First check prior endpoint-connected pieces with specs, else most recent prior piece with specs.
  const priorEligible: MeasurementItem[] = [];
  for (let i = searchEnd - 1; i >= 0; i--) {
    const cand = measurements[i];
    if (cand.id === targetItem.id) continue;
    if (cand.pageIndex !== targetItem.pageIndex) continue;
    if (!isEligibleGeneralSeqItem(cand)) continue;
    // Skip items belonging to an unrelated group when targetItem itself is ungrouped
    if (!targetItem.groupMeta?.groupId && cand.groupMeta?.groupId) continue;
    priorEligible.push(cand);
  }

  // Prefer nearest connected predecessor that already has specs
  for (const cand of priorEligible) {
    if (!areEndpointConnected(cand, targetItem)) continue;
    const spec = extractTrailingSpecFromGeneralItem(cand);
    if (spec && hasCarriedDuctDimensions(spec)) {
      return { previousItem: cand, previousSpec: spec };
    }
  }

  // Fallback: most recent preceding General measurement on the page with duct dimensions
  for (const cand of priorEligible) {
    const spec = extractTrailingSpecFromGeneralItem(cand);
    if (spec && hasCarriedDuctDimensions(spec)) {
      return { previousItem: cand, previousSpec: spec };
    }
  }

  return {};
}

/**
 * Finds the immediately following General or Group measurement piece in order so updating an
 * upstream piece's size/elevation via Read refreshes the downstream transition automatically.
 */
function findSuccessorForGeneralMeasurement(
  targetItem: MeasurementItem,
  measurements: MeasurementItem[],
  session?: MeasurementGroupSession | null
): MeasurementItem | undefined {
  const targetIdx = measurements.findIndex((m) => m.id === targetItem.id);
  const searchStart = targetIdx >= 0 ? targetIdx + 1 : measurements.length;
  const effGroupId = targetItem.groupMeta?.groupId ?? session?.groupId;

  if (effGroupId) {
    const targetSeq = targetItem.groupMeta?.seqIndex;
    let bestNext: MeasurementItem | undefined;
    let bestSeq = Infinity;
    for (let i = 0; i < measurements.length; i++) {
      const cand = measurements[i];
      if (cand.id === targetItem.id) continue;
      if (cand.groupMeta?.groupId !== effGroupId) continue;
      const candSeq = cand.groupMeta?.seqIndex;
      if (targetSeq !== undefined && candSeq !== undefined) {
        if (candSeq > targetSeq && candSeq < bestSeq) {
          bestSeq = candSeq;
          bestNext = cand;
        }
      } else if (i >= searchStart && !bestNext) {
        bestNext = cand;
      }
    }
    if (bestNext) return bestNext;
  }

  // Prefer connected ungrouped successor on the same page
  const samePageAfter: MeasurementItem[] = [];
  for (let i = searchStart; i < measurements.length; i++) {
    const cand = measurements[i];
    if (cand.pageIndex !== targetItem.pageIndex) continue;
    if (!isEligibleGeneralSeqItem(cand)) continue;
    if (!targetItem.groupMeta?.groupId && cand.groupMeta?.groupId) continue;
    samePageAfter.push(cand);
  }

  for (const cand of samePageAfter) {
    if (areEndpointConnected(targetItem, cand)) {
      const spec = extractTrailingSpecFromGeneralItem(cand);
      if (spec && hasCarriedDuctDimensions(spec)) return cand;
    }
  }

  for (const cand of samePageAfter) {
    const spec = extractTrailingSpecFromGeneralItem(cand);
    if (spec && hasCarriedDuctDimensions(spec)) return cand;
  }

  return undefined;
}

/**
 * Formats an expressive, CAD-grade General label when reading specs sequentially onto
 * an un-grouped measurement, explicitly separating Reducer and Offset pieces when combined.
 */
export function formatGeneralSequentialReadLabel(params: {
  itemType: MeasurementItem['type'];
  isOpenElbow?: boolean;
  spec: CarriedHvacSpecSnapshot;
  transition?: PendingGroupTransition;
  pickedText: string;
  language: AppLanguage;
  dimUnit?: DuctDimUnit;
}): string {
  const {
    itemType,
    isOpenElbow,
    spec,
    transition,
    pickedText,
    language,
    dimUnit = 'mm',
  } = params;
  const ar = language === 'ar';
  const unitTag = ar ? (dimUnit === 'cm' ? 'سم' : 'مم') : dimUnit;
  const effSpec = transition?.toSpec ?? spec;
  const parts: string[] = [];

  const sysShort = SYSTEM_SHORT_TAG[effSpec.system];
  const tagId = effSpec.tagId?.trim();
  const prefixTag =
    tagId && tagId !== sysShort ? tagId : sysShort || '';

  if (transition?.isReducer) {
    const fromSz = formatDuctSizeTupleForUnit(
      transition.fromSpec.shape,
      transition.fromSpec.widthMm,
      transition.fromSpec.heightMm,
      transition.fromSpec.diameterMm,
      dimUnit
    );
    const toSz = formatDuctSizeTupleForUnit(
      transition.toSpec.shape,
      transition.toSpec.widthMm,
      transition.toSpec.heightMm,
      transition.toSpec.diameterMm,
      dimUnit
    );
    const redLabel = `${ar ? 'نقّاص' : 'Reducer'} R1`;
    const alignTag = formatReducerAlignmentShortTag(transition.reducerAlignment, language);
    if (transition.isOffset && transition.offsetDepthMm) {
      const dirTxt =
        transition.offsetDirection === 'RISE'
          ? ar
            ? 'أوفست صعود ↑'
            : 'Offset Up ↑'
          : ar
            ? 'أوفست نزول ↓'
            : 'Offset Down ↓';
      parts.push(
        `${prefixTag ? `${prefixTag} · ` : ''}${redLabel} + ${ar ? 'أوفست' : 'Offset'} O1`
      );
      if (fromSz && toSz) {
        parts.push(`${fromSz} → ${toSz} ${unitTag}`);
      }
      parts.push(alignTag);
      parts.push(`${dirTxt} ${formatMmForUnit(transition.offsetDepthMm, dimUnit)}${unitTag}`);
    } else {
      parts.push(`${prefixTag ? `${prefixTag} · ` : ''}${redLabel}`);
      if (fromSz && toSz) {
        parts.push(`${fromSz} → ${toSz} ${unitTag}`);
      }
      parts.push(alignTag);
    }
  } else if (transition?.isOffset && transition.offsetDepthMm) {
    const sz = formatDuctSizeTupleForUnit(
      effSpec.shape,
      effSpec.widthMm,
      effSpec.heightMm,
      effSpec.diameterMm,
      dimUnit
    );
    const dirTxt =
      transition.offsetDirection === 'RISE'
        ? ar
          ? 'أوفست صعود ↑'
          : 'Offset Up ↑'
        : ar
          ? 'أوفست نزول ↓'
          : 'Offset Down ↓';
    parts.push(`${prefixTag ? `${prefixTag} · ` : ''}${ar ? 'أوفست' : 'Offset'} O1`);
    if (sz) parts.push(`${sz} ${unitTag}`);
    parts.push(`${dirTxt} ${formatMmForUnit(transition.offsetDepthMm, dimUnit)}${unitTag}`);
  } else {
    if (itemType === 'CURVE' && isOpenElbow) {
      parts.push(`${prefixTag ? `${prefixTag} · ` : ''}${ar ? 'كوع' : 'Elbow'}`);
    } else if (prefixTag) {
      parts.push(prefixTag);
    }
    const sz = formatDuctSizeTupleForUnit(
      effSpec.shape,
      effSpec.widthMm,
      effSpec.heightMm,
      effSpec.diameterMm,
      dimUnit
    );
    if (sz) parts.push(`${sz} ${unitTag}`);
  }

  if (effSpec.elevationMm !== undefined) {
    const refTag =
      effSpec.elevationRef === 'TOP' ? 'TOP' : effSpec.elevationRef === 'CL' ? 'CL' : 'BOD';
    parts.push(`${refTag}=${formatMmForUnit(effSpec.elevationMm, dimUnit)} ${unitTag}`);
  }
  if (effSpec.lps !== undefined) {
    parts.push(`${effSpec.lps} L/s`);
  } else if (effSpec.cfm !== undefined) {
    parts.push(`${effSpec.cfm} CFM`);
  }

  return parts.filter(Boolean).join(' · ') || pickedText;
}

function specToSeg(
  segmentIndex: number,
  spec: CarriedHvacSpecSnapshot,
  extra?: Partial<DuctSegmentSpec>
): DuctSegmentSpec {
  return {
    segmentIndex,
    shape: spec.shape,
    ...(spec.widthMm ? { widthMm: spec.widthMm } : {}),
    ...(spec.heightMm ? { heightMm: spec.heightMm } : {}),
    ...(spec.diameterMm ? { diameterMm: spec.diameterMm } : {}),
    ...(spec.elevationMm !== undefined ? { elevationMm: spec.elevationMm } : {}),
    ...(spec.elevationRef ? { elevationRef: spec.elevationRef } : {}),
    ...(spec.cfm !== undefined ? { cfm: spec.cfm } : {}),
    source: 'CAD',
    ...(extra ?? {}),
  };
}

function upsertReducerCurve(
  existing: DuctSegmentCurve[] | undefined,
  segmentIndex: number,
  toSpec: CarriedHvacSpecSnapshot,
  reducerAlignment: DuctReducerAlignment
): DuctSegmentCurve[] {
  const curves = [...(existing ?? [])];
  const redCurve: DuctSegmentCurve = {
    segmentIndex,
    kind: 'REDUCER',
    ...(toSpec.widthMm ? { endWidthMm: toSpec.widthMm } : {}),
    ...(toSpec.heightMm ? { endHeightMm: toSpec.heightMm } : {}),
    ...(toSpec.diameterMm ? { endDiameterMm: toSpec.diameterMm } : {}),
    reducerAlignment,
  };
  const idx = curves.findIndex((c) => c.segmentIndex === segmentIndex);
  if (idx >= 0) curves[idx] = redCurve;
  else curves.push(redCurve);
  return curves;
}

function removeReducerCurveAt(
  existing: DuctSegmentCurve[] | undefined,
  segmentIndex: number
): DuctSegmentCurve[] | undefined {
  if (!existing || existing.length === 0) return existing;
  const filtered = existing.filter(
    (c) => !(c.segmentIndex === segmentIndex && c.kind === 'REDUCER')
  );
  return filtered.length > 0 ? filtered : undefined;
}

function buildPatchForGeneralTransition(params: {
  item: MeasurementItem;
  nextSpec: CarriedHvacSpecSnapshot;
  transition?: PendingGroupTransition;
  pickedText: string;
  language: AppLanguage;
  dimUnit: DuctDimUnit;
  segIdx?: number;
}): Partial<Pick<MeasurementItem, 'label' | 'curveMeta' | 'segmentSpecs' | 'segmentCurves' | 'groupMeta'>> {
  const { item, nextSpec, transition, pickedText, language, dimUnit, segIdx } = params;
  const isOpenElbow = item.type === 'CURVE' && !item.curveMeta?.closed;

  const updatedLabel = formatGeneralSequentialReadLabel({
    itemType: item.type,
    isOpenElbow,
    spec: nextSpec,
    transition,
    pickedText,
    language,
    dimUnit,
  });

  const patch: Partial<
    Pick<MeasurementItem, 'label' | 'curveMeta' | 'segmentSpecs' | 'segmentCurves' | 'groupMeta'>
  > = {
    label: updatedLabel,
  };

  if (item.type === 'CURVE') {
    const startW = transition?.isReducer
      ? transition.fromSpec.widthMm ?? transition.fromSpec.diameterMm
      : nextSpec.widthMm ?? nextSpec.diameterMm;
    if (startW && startW > 0 && !item.curveMeta?.closed) {
      patch.curveMeta = {
        ...(item.curveMeta ?? { kind: 'ARC', closed: false }),
        ductWidthMm: startW,
      };
    }
    const offExtras: Partial<DuctSegmentSpec> =
      transition?.isOffset && transition.offsetDirection
        ? {
            offsetDirection: transition.offsetDirection,
            offsetDepthMm: transition.offsetDepthMm,
            ...(!transition.isReducer ? { autoDetectedKind: 'OFFSET' as const } : {}),
          }
        : {};
    if (transition?.isReducer) {
      patch.segmentSpecs = [
        specToSeg(0, transition.fromSpec),
        specToSeg(1, transition.toSpec, {
          reducerAlignment: transition.reducerAlignment,
          autoDetectedKind: 'REDUCER',
          ...offExtras,
        }),
      ];
    } else {
      patch.segmentSpecs = [specToSeg(0, nextSpec, offExtras)];
    }
    return patch;
  }

  if (item.type === 'DISTANCE' && item.points.length >= 2) {
    const segCount = item.points.length - 1;
    const startSegIdx =
      segIdx !== undefined ? Math.max(0, Math.min(segCount - 1, segIdx)) : 0;
    const existingSpecs = [...(item.segmentSpecs ?? [])];
    const upsertSeg = (idx: number, spec: DuctSegmentSpec) => {
      const f = existingSpecs.findIndex((s) => s.segmentIndex === idx);
      if (f >= 0) existingSpecs[f] = spec;
      else existingSpecs.push(spec);
    };
    const offExtras: Partial<DuctSegmentSpec> =
      transition?.isOffset && transition.offsetDirection
        ? {
            offsetDirection: transition.offsetDirection,
            offsetDepthMm: transition.offsetDepthMm,
          }
        : {};

    if (transition?.isReducer) {
      upsertSeg(
        startSegIdx,
        specToSeg(startSegIdx, transition.fromSpec, {
          reducerAlignment: transition.reducerAlignment,
          autoDetectedKind: 'REDUCER',
          ...(transition.toSpec.elevationMm !== undefined
            ? { elevationMm: transition.toSpec.elevationMm }
            : {}),
          ...(transition.toSpec.elevationRef
            ? { elevationRef: transition.toSpec.elevationRef }
            : {}),
          ...(transition.toSpec.cfm !== undefined ? { cfm: transition.toSpec.cfm } : {}),
          ...offExtras,
        })
      );
      for (let i = startSegIdx + 1; i < segCount; i++) {
        // Only fill downstream segments on the same polyline that don't have distinct manual specs
        const cur = existingSpecs.find((s) => s.segmentIndex === i);
        if (!cur || cur.source === 'CAD') {
          upsertSeg(i, specToSeg(i, transition.toSpec));
        }
      }
      patch.segmentSpecs = existingSpecs.sort((a, b) => a.segmentIndex - b.segmentIndex);
      patch.segmentCurves = upsertReducerCurve(
        item.segmentCurves,
        startSegIdx,
        transition.toSpec,
        transition.reducerAlignment
      );
    } else {
      upsertSeg(
        startSegIdx,
        specToSeg(startSegIdx, nextSpec, {
          ...(transition?.isOffset && transition.offsetDirection
            ? {
                offsetDirection: transition.offsetDirection,
                offsetDepthMm: transition.offsetDepthMm,
                autoDetectedKind: 'OFFSET',
              }
            : {}),
        })
      );
      patch.segmentSpecs = existingSpecs.sort((a, b) => a.segmentIndex - b.segmentIndex);
      patch.segmentCurves = removeReducerCurveAt(item.segmentCurves, startSegIdx);
    }
  }

  return patch;
}

export interface OrderedReadCaptureResult {
  nextSession: MeasurementGroupSession | null;
  transitionDetected?: PendingGroupTransition;
  previousItemUsed?: MeasurementItem;
  itemPatches: Record<
    string,
    Partial<Pick<MeasurementItem, 'label' | 'curveMeta' | 'segmentSpecs' | 'segmentCurves' | 'groupMeta'>>
  >;
  downstreamReconciledIds: string[];
}

/**
 * Applies a Read-tool capture onto an existing or drafted General/Group measurement in order:
 * 1. Compares new Read specs against the immediate predecessor piece (Group or Un-Grouped).
 * 2. Splits combined size + elevation changes into separate Reducer + Offset attributes/curves.
 * 3. Reconciles the immediately following downstream piece if this upstream piece was updated.
 */
export function applyReadSpecToOrderedMeasurement(params: {
  measurements: MeasurementItem[];
  session: MeasurementGroupSession | null;
  parsed: ParsedHvacCalloutInfo;
  pickedText: string;
  targetItem?: MeasurementItem;
  segIdx?: number;
  language: AppLanguage;
  dimUnit?: DuctDimUnit;
}): OrderedReadCaptureResult {
  const {
    measurements,
    session,
    parsed,
    pickedText,
    targetItem,
    segIdx,
    language,
    dimUnit = 'mm',
  } = params;

  const itemPatches: OrderedReadCaptureResult['itemPatches'] = {};
  const downstreamReconciledIds: string[] = [];

  // Path A: Active Group session (Draft OR targeting a non-duct item in or entering the group)
  if (
    session &&
    (!targetItem || (!targetItem.ductMeta && !targetItem.clearanceMeta)) &&
    (!targetItem || targetItem.groupMeta?.groupId === session.groupId || !targetItem.groupMeta)
  ) {
    const predInfo = targetItem
      ? findPredecessorForGeneralMeasurement(targetItem, measurements, session)
      : {};
    const outcome = applyReadSpecToGroupSession({
      session,
      parsed,
      pickedText,
      targetItem,
      previousItemInGroup: predInfo.previousItem,
      language,
      dimUnit,
    });
    if (targetItem && outcome.itemPatch) {
      itemPatches[targetItem.id] = outcome.itemPatch;
      // Reconcile immediately following piece in group if upstream trailing spec changed
      const updatedTarget: MeasurementItem = { ...targetItem, ...outcome.itemPatch };
      const succ = findSuccessorForGeneralMeasurement(updatedTarget, measurements, outcome.nextSession);
      if (succ) {
        const succTrailing = extractTrailingSpecFromGeneralItem(succ);
        const targetTrailing = extractTrailingSpecFromGeneralItem(updatedTarget);
        if (succTrailing && targetTrailing && hasCarriedDuctDimensions(succTrailing)) {
          const succTransition = inferReducerAndLevelTransition(targetTrailing, succTrailing);
          const succParsed = parseHvacCalloutTexts([succTrailing.rawLabel || succ.label]);
          const succOutcome = applyReadSpecToGroupSession({
            session: outcome.nextSession,
            parsed: succParsed.found
              ? succParsed
              : {
                  found: true,
                  shape: succTrailing.shape,
                  widthMm: succTrailing.widthMm,
                  heightMm: succTrailing.heightMm,
                  diameterMm: succTrailing.diameterMm,
                  system: succTrailing.system,
                  elevationMm: succTrailing.elevationMm,
                  elevationRef: succTrailing.elevationRef,
                  cfm: succTrailing.cfm,
                  rawTexts: [],
                },
            pickedText: succTrailing.rawLabel || succ.label,
            targetItem: succ,
            previousItemInGroup: updatedTarget,
            language,
            dimUnit,
          });
          if (succOutcome.itemPatch) {
            itemPatches[succ.id] = succOutcome.itemPatch;
            downstreamReconciledIds.push(succ.id);
          }
          // Preserve session carried spec as target's spec if succ didn't change order expectation
          void succTransition;
        }
      }
    }
    return {
      nextSession: outcome.nextSession,
      transitionDetected: outcome.transitionDetected,
      previousItemUsed: predInfo.previousItem,
      itemPatches,
      downstreamReconciledIds,
    };
  }

  // Path B: Un-grouped (or historical group) General measurement
  if (!targetItem || targetItem.ductMeta || targetItem.clearanceMeta) {
    return {
      nextSession: session,
      itemPatches,
      downstreamReconciledIds,
    };
  }

  const fallbackSys: HvacSystemCategory =
    targetItem.groupMeta?.carriedSpec?.system ?? 'OTHER';
  const extracted = parsedCalloutToCarriedSpec(parsed, pickedText, fallbackSys);
  const nextSpec = extracted.spec;

  if (!nextSpec) {
    itemPatches[targetItem.id] = { label: pickedText };
    return {
      nextSession: session,
      itemPatches,
      downstreamReconciledIds,
    };
  }

  // Determine predecessor spec:
  // If targeting segment index > 0 within a multi-segment polyline, compare vs prior segment first.
  let previousItemUsed: MeasurementItem | undefined;
  let prevSpec: CarriedHvacSpecSnapshot | undefined;
  if (
    targetItem.type === 'DISTANCE' &&
    segIdx !== undefined &&
    segIdx > 0
  ) {
    prevSpec = extractTrailingSpecFromGeneralItem(targetItem, segIdx - 1);
  }
  if (!prevSpec) {
    const predInfo = findPredecessorForGeneralMeasurement(targetItem, measurements, null);
    previousItemUsed = predInfo.previousItem;
    prevSpec = predInfo.previousSpec;
  }

  let transition: PendingGroupTransition | undefined = extracted.inlineTransition;
  if (!transition && prevSpec) {
    const candidate = inferReducerAndLevelTransition(prevSpec, nextSpec);
    if (candidate.isReducer || candidate.isOffset) {
      transition = candidate;
    }
  }

  const targetPatch = buildPatchForGeneralTransition({
    item: targetItem,
    nextSpec,
    transition,
    pickedText,
    language,
    dimUnit,
    segIdx,
  });
  itemPatches[targetItem.id] = targetPatch;

  // Reconcile immediately downstream General measurement if one already has duct specs
  const updatedTarget: MeasurementItem = { ...targetItem, ...targetPatch };
  const targetTrailing = extractTrailingSpecFromGeneralItem(updatedTarget);
  const successor = findSuccessorForGeneralMeasurement(updatedTarget, measurements, null);
  if (successor && targetTrailing && hasCarriedDuctDimensions(targetTrailing)) {
    const succTrailing = extractTrailingSpecFromGeneralItem(successor);
    if (succTrailing && hasCarriedDuctDimensions(succTrailing)) {
      const succTransition = inferReducerAndLevelTransition(targetTrailing, succTrailing);
      const activeSuccTrans =
        succTransition.isReducer || succTransition.isOffset ? succTransition : undefined;
      const succPatch = buildPatchForGeneralTransition({
        item: successor,
        nextSpec: succTrailing,
        transition: activeSuccTrans,
        pickedText: succTrailing.rawLabel || successor.label,
        language,
        dimUnit,
      });
      itemPatches[successor.id] = succPatch;
      downstreamReconciledIds.push(successor.id);
    }
  }

  return {
    nextSession: session,
    transitionDetected: transition,
    previousItemUsed,
    itemPatches,
    downstreamReconciledIds,
  };
}
