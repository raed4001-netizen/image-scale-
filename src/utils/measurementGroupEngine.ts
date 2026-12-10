import {
  AppLanguage,
  CarriedHvacSpecSnapshot,
  DuctElevationRef,
  DuctReducerAlignment,
  DuctSegmentCurve,
  DuctSegmentSpec,
  HvacSystemCategory,
  MeasurementGroupMeta,
  MeasurementGroupSession,
  MeasurementItem,
  PendingGroupTransition,
} from '../types/scalemeter';
import { ParsedHvacCalloutInfo } from './hvacLeaderTagEngine';
import { DuctDimUnit, formatDuctSizeTupleForUnit } from './hvacFittingAutoNameInfo';
import { formatMmForUnit } from './ductSnapAndReducer';
import type { QuantitiesComputedRow } from './quantitiesDuctSummary';

export const SYSTEM_SHORT_TAG: Record<HvacSystemCategory, string> = {
  SUPPLY: 'SA',
  RETURN: 'RA',
  EXHAUST: 'EA',
  FRESH: 'FA',
  FLEX: 'FLEX',
  MAIN_DUCT: 'MD',
  OTHER: '',
};

/**
 * Extracts a concise equipment / part ID token (e.g. "EAD-01", "AHU-2", "VAV-04")
 * from parsed CAD callout metadata or raw tag text without repeating dimensions.
 */
export function extractTagIdFromCallout(parsed: ParsedHvacCalloutInfo): string | undefined {
  if (parsed.name && parsed.name.trim()) {
    const cleaned = parsed.name
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned && cleaned.length <= 28) return cleaned;
  }
  const sysPrefix = parsed.system ? SYSTEM_SHORT_TAG[parsed.system] : '';
  return sysPrefix || undefined;
}

/**
 * Checks whether a CarriedHvacSpecSnapshot has explicit duct dimensions.
 */
export function hasCarriedDuctDimensions(
  spec: CarriedHvacSpecSnapshot | null | undefined
): boolean {
  if (!spec) return false;
  return Boolean(
    (spec.widthMm !== undefined && spec.widthMm > 0) ||
      (spec.diameterMm !== undefined && spec.diameterMm > 0)
  );
}

/**
 * Checks if two HVAC duct specs differ in shape or dimensions (constituting a Reducer).
 */
export function doDuctSpecSizesDiffer(
  a: Pick<CarriedHvacSpecSnapshot, 'shape' | 'widthMm' | 'heightMm' | 'diameterMm'>,
  b: Pick<CarriedHvacSpecSnapshot, 'shape' | 'widthMm' | 'heightMm' | 'diameterMm'>
): boolean {
  if (!hasCarriedDuctDimensions(a as CarriedHvacSpecSnapshot) || !hasCarriedDuctDimensions(b as CarriedHvacSpecSnapshot)) {
    return false;
  }
  const shapeA = a.shape;
  const shapeB = b.shape;
  if (shapeA !== shapeB) return true;
  if (shapeA === 'ROUND' || shapeA === 'FLEX') {
    return Math.round(a.diameterMm ?? 0) !== Math.round(b.diameterMm ?? 0);
  }
  const hA = a.heightMm && a.heightMm > 0 ? a.heightMm : a.widthMm ?? 0;
  const hB = b.heightMm && b.heightMm > 0 ? b.heightMm : b.widthMm ?? 0;
  return (
    Math.round(a.widthMm ?? 0) !== Math.round(b.widthMm ?? 0) ||
    Math.round(hA) !== Math.round(hB)
  );
}

/**
 * Normalizes a duct section's elevation + height into physical Bottom, Centerline,
 * and Top elevations (mm), supporting BOP/BOD, TOP/TOD, and CL references.
 */
export function computeDuctVerticalBounds(
  spec: Pick<
    CarriedHvacSpecSnapshot,
    'shape' | 'widthMm' | 'heightMm' | 'diameterMm' | 'elevationMm' | 'elevationRef'
  >,
  fallbackRef: DuctElevationRef = 'BOP'
): { bottomMm: number; centerMm: number; topMm: number; ref: DuctElevationRef } | null {
  if (spec.elevationMm === undefined || !Number.isFinite(spec.elevationMm)) {
    return null;
  }
  const isRound = spec.shape === 'ROUND' || spec.shape === 'FLEX';
  const heightMm = isRound
    ? spec.diameterMm ?? spec.heightMm ?? 0
    : spec.heightMm ?? spec.diameterMm ?? 0;
  if (!heightMm || heightMm <= 0) return null;

  const ref: DuctElevationRef = spec.elevationRef ?? fallbackRef;
  const e = spec.elevationMm;
  if (ref === 'TOP') {
    return { bottomMm: e - heightMm, centerMm: e - heightMm * 0.5, topMm: e, ref };
  }
  if (ref === 'CL') {
    return {
      bottomMm: e - heightMm * 0.5,
      centerMm: e,
      topMm: e + heightMm * 0.5,
      ref,
    };
  }
  // BOP / BOD / INVERT / SOFFIT default: elevation measures bottom of duct
  return { bottomMm: e, centerMm: e + heightMm * 0.5, topMm: e + heightMm, ref };
}

/**
 * Compares previous duct specs against new specs inside a Measurement Group:
 * - Detects size transitions (Reducer).
 * - Automatically determines Top Straight (`FLAT_TOP`), Bottom Straight (`FLAT_BOTTOM`),
 *   or Middle (`MIDDLE`) from normalized Top/Center/Bottom elevation faces.
 * - Detects vertical Offsets (Rise / Drop) when centerline moves without keeping a face flush
 *   or when size stays identical across elevation changes.
 */
export function inferReducerAndLevelTransition(
  fromSpec: CarriedHvacSpecSnapshot,
  toSpec: CarriedHvacSpecSnapshot
): PendingGroupTransition {
  const isReducer = doDuctSpecSizesDiffer(fromSpec, toSpec);
  const b1 = computeDuctVerticalBounds(fromSpec, toSpec.elevationRef ?? 'BOP');
  const b2 = computeDuctVerticalBounds(toSpec, fromSpec.elevationRef ?? 'BOP');

  let reducerAlignment: DuctReducerAlignment = 'MIDDLE';
  let alignmentReason: PendingGroupTransition['alignmentReason'] = 'DEFAULT_MIDDLE';
  let isOffset = false;
  let offsetDirection: 'RISE' | 'DROP' | undefined;
  let offsetDepthMm: number | undefined;

  if (b1 && b2) {
    const dTop = Math.abs(b2.topMm - b1.topMm);
    const dBot = Math.abs(b2.bottomMm - b1.bottomMm);
    const dCenter = Math.abs(b2.centerMm - b1.centerMm);
    const h1 = Math.round(b1.topMm - b1.bottomMm);
    const h2 = Math.round(b2.topMm - b2.bottomMm);
    const flushTolMm = 35;

    if (isReducer) {
      if (h1 === h2) {
        // Height unchanged (width-only reducer): concentric / flush if elevation didn't move
        if (dCenter >= 25) {
          isOffset = true;
          offsetDirection = b2.centerMm > b1.centerMm ? 'RISE' : 'DROP';
          offsetDepthMm = Math.round(dCenter);
          alignmentReason = 'NEAREST_OFFSET';
        } else {
          reducerAlignment = 'MIDDLE';
          alignmentReason = 'CENTER_ALIGNED';
        }
      } else {
        // Height changed: compare whether Top face, Bottom face, or Centerline held flush
        const minDelta = Math.min(dTop, dBot, dCenter);
        if (minDelta <= flushTolMm) {
          if (dTop === minDelta && dTop < dBot) {
            reducerAlignment = 'FLAT_TOP';
            alignmentReason = 'TOP_FLUSH';
          } else if (dBot === minDelta && dBot < dTop) {
            reducerAlignment = 'FLAT_BOTTOM';
            alignmentReason = 'BOTTOM_FLUSH';
          } else {
            reducerAlignment = 'MIDDLE';
            alignmentReason = 'CENTER_ALIGNED';
          }
        } else {
          // Elevation shifted beyond simple flush reducer face -> nearest alignment + vertical offset
          if (dTop <= dBot && dTop <= dCenter) {
            reducerAlignment = 'FLAT_TOP';
          } else if (dBot <= dTop && dBot <= dCenter) {
            reducerAlignment = 'FLAT_BOTTOM';
          } else {
            reducerAlignment = 'MIDDLE';
          }
          alignmentReason = 'NEAREST_OFFSET';
          isOffset = true;
          offsetDirection = b2.centerMm > b1.centerMm ? 'RISE' : 'DROP';
          offsetDepthMm = Math.round(dCenter);
        }
      }
    } else {
      // Same size -> elevation jump is a pure Offset Up / Offset Down
      const centerShift = b2.centerMm - b1.centerMm;
      if (Math.abs(centerShift) >= 25) {
        isOffset = true;
        offsetDirection = centerShift > 0 ? 'RISE' : 'DROP';
        offsetDepthMm = Math.round(Math.abs(centerShift));
      }
    }
  } else if (
    fromSpec.elevationMm !== undefined &&
    toSpec.elevationMm !== undefined &&
    (!isReducer || (fromSpec.heightMm ?? 0) === (toSpec.heightMm ?? 0))
  ) {
    const diff = toSpec.elevationMm - fromSpec.elevationMm;
    if (Math.abs(diff) >= 25) {
      isOffset = true;
      offsetDirection = diff > 0 ? 'RISE' : 'DROP';
      offsetDepthMm = Math.round(Math.abs(diff));
    }
  }

  return {
    fromSpec,
    toSpec,
    isReducer,
    reducerAlignment,
    isOffset,
    ...(offsetDirection ? { offsetDirection, offsetDepthMm } : {}),
    alignmentReason,
  };
}

/**
 * Converts a parsed Read-tool callout into a carried HVAC snapshot (plus optional
 * immediate reducer transition if the single Read callout contained two sizes).
 */
export function parsedCalloutToCarriedSpec(
  parsed: ParsedHvacCalloutInfo,
  rawLabel: string,
  fallbackSystem: HvacSystemCategory = 'OTHER'
): {
  spec?: CarriedHvacSpecSnapshot;
  inlineTransition?: PendingGroupTransition;
} {
  if (!parsed.found) return {};
  const system: HvacSystemCategory = parsed.system ?? fallbackSystem;
  const startShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    parsed.shape ??
    (parsed.diameterMm && !parsed.widthMm
      ? system === 'FLEX'
        ? 'FLEX'
        : 'ROUND'
      : 'RECTANGULAR');
  const tagId = extractTagIdFromCallout(parsed);

  const hasAny = Boolean(
    parsed.widthMm ||
      parsed.heightMm ||
      parsed.diameterMm ||
      parsed.elevationMm !== undefined ||
      parsed.cfm !== undefined ||
      parsed.lps !== undefined ||
      tagId
  );
  if (!hasAny) return {};

  const startSpec: CarriedHvacSpecSnapshot = {
    shape: startShape,
    ...(parsed.widthMm ? { widthMm: parsed.widthMm } : {}),
    ...(parsed.heightMm ? { heightMm: parsed.heightMm } : {}),
    ...(parsed.diameterMm ? { diameterMm: parsed.diameterMm } : {}),
    system,
    ...(parsed.elevationMm !== undefined ? { elevationMm: parsed.elevationMm } : {}),
    ...(parsed.elevationRef ? { elevationRef: parsed.elevationRef } : {}),
    ...(parsed.cfm !== undefined ? { cfm: parsed.cfm } : {}),
    ...(parsed.lps !== undefined ? { lps: parsed.lps } : {}),
    ...(tagId ? { tagId } : {}),
    rawLabel,
  };

  if (parsed.isReducer && (parsed.endWidthMm || parsed.endDiameterMm)) {
    const endShape = parsed.endShape ?? startShape;
    const endEl = parsed.endElevationMm !== undefined ? parsed.endElevationMm : parsed.elevationMm;
    const endElRef = parsed.endElevationRef ?? parsed.elevationRef;
    const endSpec: CarriedHvacSpecSnapshot = {
      shape: endShape,
      ...(parsed.endWidthMm ? { widthMm: parsed.endWidthMm } : {}),
      ...(parsed.endHeightMm ? { heightMm: parsed.endHeightMm } : {}),
      ...(parsed.endDiameterMm ? { diameterMm: parsed.endDiameterMm } : {}),
      system,
      ...(endEl !== undefined ? { elevationMm: endEl } : {}),
      ...(endElRef ? { elevationRef: endElRef } : {}),
      ...(parsed.cfm !== undefined ? { cfm: parsed.cfm } : {}),
      ...(parsed.lps !== undefined ? { lps: parsed.lps } : {}),
      ...(tagId ? { tagId } : {}),
      rawLabel,
    };
    const inlineTransition = inferReducerAndLevelTransition(startSpec, endSpec);
    return { spec: endSpec, inlineTransition };
  }

  return { spec: startSpec };
}

export function formatReducerAlignmentLabel(
  alignment: DuctReducerAlignment,
  language: AppLanguage
): string {
  const ar = language === 'ar';
  if (alignment === 'FLAT_TOP') {
    return ar ? 'نقّاص سطح علوي (FOT)' : 'Top Straight (Flat Top)';
  }
  if (alignment === 'FLAT_BOTTOM') {
    return ar ? 'نقّاص سطح سفلي (FOB)' : 'Bottom Straight (Flat Bottom)';
  }
  return ar ? 'نقّاص وسط (Middle)' : 'Middle';
}

export function formatReducerAlignmentShortTag(
  alignment: DuctReducerAlignment,
  language: AppLanguage
): string {
  const ar = language === 'ar';
  if (alignment === 'FLAT_TOP') {
    return ar ? 'سطح علوي' : 'Top Straight';
  }
  if (alignment === 'FLAT_BOTTOM') {
    return ar ? 'سطح سفلي' : 'Bottom Straight';
  }
  return ar ? 'وسط' : 'Middle';
}

export function formatCarriedSpecSummary(
  spec: CarriedHvacSpecSnapshot | null | undefined,
  language: AppLanguage,
  dimUnit: DuctDimUnit = 'mm'
): string {
  if (!spec) return '';
  const unitTag = language === 'ar' ? (dimUnit === 'cm' ? 'سم' : 'مم') : dimUnit;
  const parts: string[] = [];
  const sysTag = SYSTEM_SHORT_TAG[spec.system];
  if (spec.tagId && spec.tagId !== sysTag) {
    parts.push(spec.tagId);
  } else if (sysTag) {
    parts.push(sysTag);
  }
  const sizeText = formatDuctSizeTupleForUnit(
    spec.shape,
    spec.widthMm,
    spec.heightMm,
    spec.diameterMm,
    dimUnit
  );
  if (sizeText) {
    parts.push(`${sizeText} ${unitTag}`);
  }
  if (spec.elevationMm !== undefined) {
    const refTag = spec.elevationRef === 'TOP' ? 'TOP' : spec.elevationRef === 'CL' ? 'CL' : 'BOD';
    parts.push(`${refTag} ${formatMmForUnit(spec.elevationMm, dimUnit)} ${unitTag}`);
  }
  if (spec.lps !== undefined) {
    parts.push(`${spec.lps} L/s`);
  } else if (spec.cfm !== undefined) {
    parts.push(`${spec.cfm} CFM`);
  }
  return parts.join(' · ') || spec.rawLabel;
}

/**
 * Formats smart Measurement Item name combining:
 * Main Group Name + Part Code / CAD Tag ID + Size (W×H or From→To Reducer + Alignment) + Elevation + Flow.
 */
export function formatSmartGroupMeasurementLabel(params: {
  groupName: string;
  partCode: string;
  itemType: MeasurementItem['type'];
  isOpenElbow?: boolean;
  spec?: CarriedHvacSpecSnapshot;
  transition?: PendingGroupTransition;
  language: AppLanguage;
  dimUnit?: DuctDimUnit;
}): string {
  const {
    groupName,
    partCode,
    itemType,
    isOpenElbow,
    spec,
    transition,
    language,
    dimUnit = 'mm',
  } = params;
  const ar = language === 'ar';
  const unitTag = ar ? (dimUnit === 'cm' ? 'سم' : 'مم') : dimUnit;
  const effSpec = transition?.toSpec ?? spec;
  const parts: string[] = [groupName.trim()];

  const sysShort = effSpec ? SYSTEM_SHORT_TAG[effSpec.system] : '';
  const tagId = effSpec?.tagId?.trim();
  let partTitle = partCode;
  if (transition?.isReducer && transition?.isOffset) {
    const offCode = partCode.startsWith('R') ? `O${partCode.slice(1)}` : `O${partCode}`;
    partTitle = ar
      ? `نقّاص ${partCode} + أوفست ${offCode}`
      : `Reducer ${partCode} + Offset ${offCode}`;
  } else if (transition?.isReducer) {
    partTitle = `${ar ? 'نقّاص' : 'Reducer'} ${partCode}`;
  } else if (transition?.isOffset) {
    const offCode = partCode.startsWith('S') ? `O${partCode.slice(1)}` : partCode;
    partTitle = `${ar ? 'أوفست' : 'Offset'} ${offCode}`;
  } else if (itemType === 'CURVE' && isOpenElbow) {
    partTitle = `${ar ? 'كوع' : 'Elbow'} ${partCode}`;
  } else if (tagId && tagId !== sysShort) {
    partTitle = `${tagId} (${partCode})`;
  } else if (sysShort) {
    partTitle = `${sysShort} · ${partCode}`;
  }
  parts.push(partTitle);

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
    if (fromSz && toSz) {
      parts.push(`${fromSz} → ${toSz} ${unitTag}`);
    }
    parts.push(formatReducerAlignmentShortTag(transition.reducerAlignment, language));
    if (transition.isOffset && transition.offsetDepthMm) {
      const dirTxt =
        transition.offsetDirection === 'RISE'
          ? ar
            ? 'أوفست صعود'
            : 'Offset Up'
          : ar
            ? 'أوفست نزول'
            : 'Offset Down';
      parts.push(`${dirTxt} ${formatMmForUnit(transition.offsetDepthMm, dimUnit)}${unitTag}`);
    }
  } else if (effSpec) {
    const sz = formatDuctSizeTupleForUnit(
      effSpec.shape,
      effSpec.widthMm,
      effSpec.heightMm,
      effSpec.diameterMm,
      dimUnit
    );
    if (sz) {
      parts.push(`${sz} ${unitTag}`);
    }
    if (transition?.isOffset && transition.offsetDepthMm) {
      const dirTxt =
        transition.offsetDirection === 'RISE'
          ? ar
            ? 'أوفست صعود'
            : 'Offset Up'
          : ar
            ? 'أوفست نزول'
            : 'Offset Down';
      parts.push(`${dirTxt} ${formatMmForUnit(transition.offsetDepthMm, dimUnit)}${unitTag}`);
    }
  }

  if (effSpec?.elevationMm !== undefined) {
    const refTag =
      effSpec.elevationRef === 'TOP' ? 'TOP' : effSpec.elevationRef === 'CL' ? 'CL' : 'BOD';
    parts.push(`${refTag}=${formatMmForUnit(effSpec.elevationMm, dimUnit)} ${unitTag}`);
  }
  if (effSpec?.lps !== undefined) {
    parts.push(`${effSpec.lps} L/s`);
  } else if (effSpec?.cfm !== undefined) {
    parts.push(`${effSpec.cfm} CFM`);
  }

  return parts.filter(Boolean).join(' · ');
}

function buildPartCode(type: MeasurementItem['type'], seqIndex: number, isOpenElbow: boolean): string {
  if (type === 'CURVE') return isOpenElbow ? `E${seqIndex}` : `C${seqIndex}`;
  if (type === 'AREA') return `A${seqIndex}`;
  if (type === 'ANGLE') return `ANG${seqIndex}`;
  if (type === 'NOTE') return `N${seqIndex}`;
  return `S${seqIndex}`;
}

function specToSegmentSpec(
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

/**
 * Stamps active group session identity, carried Read/Info specs, smart label, and any
 * queued Reducer + Level-Alignment transition onto a newly committed general measurement.
 */
export function applyGroupContextToNewMeasurement(
  baseItem: MeasurementItem,
  session: MeasurementGroupSession | null,
  language: AppLanguage,
  dimUnit: DuctDimUnit = 'mm'
): {
  item: MeasurementItem;
  nextSession: MeasurementGroupSession | null;
} {
  if (!session || baseItem.ductMeta || baseItem.clearanceMeta) {
    return { item: baseItem, nextSession: session };
  }

  const nextSeq = session.seqCounter + 1;
  const isOpenElbow = baseItem.type === 'CURVE' && !baseItem.curveMeta?.closed;
  const transition = session.pendingTransition;
  const activeSpec = transition?.toSpec ?? session.carriedSpec;
  const basePartCode = transition?.isReducer
    ? `R${nextSeq}`
    : buildPartCode(baseItem.type, nextSeq, isOpenElbow);

  const nextItem: MeasurementItem = { ...baseItem };
  const hasExplicitManualLabel = Boolean(baseItem.label && baseItem.label.trim().length > 0);

  const groupMeta: MeasurementGroupMeta = {
    groupId: session.groupId,
    groupName: session.groupName,
    seqIndex: nextSeq,
    partCode: basePartCode,
    ...(activeSpec?.tagId ? { tagId: activeSpec.tagId } : {}),
    isAutoNamed: !hasExplicitManualLabel,
    ...(activeSpec ? { carriedSpec: activeSpec } : {}),
    ...(transition?.isReducer
      ? {
          transitionFromSpec: transition.fromSpec,
          reducerAlignment: transition.reducerAlignment,
        }
      : {}),
    ...(transition?.isOffset && transition.offsetDirection
      ? {
          offsetDirection: transition.offsetDirection,
          offsetDepthMm: transition.offsetDepthMm,
        }
      : {}),
  };
  nextItem.groupMeta = groupMeta;

  if (!hasExplicitManualLabel) {
    nextItem.label = formatSmartGroupMeasurementLabel({
      groupName: session.groupName,
      partCode: basePartCode,
      itemType: baseItem.type,
      isOpenElbow,
      spec: activeSpec,
      transition,
      language,
      dimUnit,
    });
  }

  if (baseItem.type === 'CURVE' && (transition || activeSpec)) {
    const startW = transition?.isReducer
      ? transition.fromSpec.widthMm ?? transition.fromSpec.diameterMm
      : activeSpec?.widthMm ?? activeSpec?.diameterMm;
    if (startW && startW > 0 && !nextItem.curveMeta?.closed) {
      nextItem.curveMeta = {
        ...(nextItem.curveMeta ?? { kind: 'ARC', closed: false }),
        ductWidthMm: startW,
      };
    }
    const offsetExtras: Partial<DuctSegmentSpec> =
      transition?.isOffset && transition.offsetDirection
        ? {
            offsetDirection: transition.offsetDirection,
            offsetDepthMm: transition.offsetDepthMm,
            ...(!transition.isReducer ? { autoDetectedKind: 'OFFSET' as const } : {}),
          }
        : {};
    if (transition?.isReducer) {
      nextItem.segmentSpecs = [
        specToSegmentSpec(0, transition.fromSpec),
        specToSegmentSpec(1, transition.toSpec, {
          reducerAlignment: transition.reducerAlignment,
          autoDetectedKind: 'REDUCER',
          ...offsetExtras,
        }),
      ];
    } else if (activeSpec) {
      nextItem.segmentSpecs = [specToSegmentSpec(0, activeSpec, offsetExtras)];
    }
  } else if (baseItem.type === 'DISTANCE' && baseItem.points.length >= 2 && (transition || activeSpec)) {
    const segCount = baseItem.points.length - 1;
    const offsetExtras: Partial<DuctSegmentSpec> =
      transition?.isOffset && transition.offsetDirection
        ? {
            offsetDirection: transition.offsetDirection,
            offsetDepthMm: transition.offsetDepthMm,
          }
        : {};
    if (transition?.isReducer) {
      const specs: DuctSegmentSpec[] = [];
      for (let idx = 0; idx < segCount; idx++) {
        specs.push(
          specToSegmentSpec(
            idx,
            idx === 0 ? transition.fromSpec : transition.toSpec,
            idx === 0
              ? {
                  reducerAlignment: transition.reducerAlignment,
                  autoDetectedKind: 'REDUCER',
                  ...offsetExtras,
                }
              : undefined
          )
        );
      }
      nextItem.segmentSpecs = specs;
      const existingCurves = [...(nextItem.segmentCurves ?? [])];
      const existingC0 = existingCurves.findIndex((c) => c.segmentIndex === 0);
      const redCurve: DuctSegmentCurve = {
        segmentIndex: 0,
        kind: 'REDUCER',
        ...(transition.toSpec.widthMm ? { endWidthMm: transition.toSpec.widthMm } : {}),
        ...(transition.toSpec.heightMm ? { endHeightMm: transition.toSpec.heightMm } : {}),
        ...(transition.toSpec.diameterMm ? { endDiameterMm: transition.toSpec.diameterMm } : {}),
        reducerAlignment: transition.reducerAlignment,
      };
      if (existingC0 >= 0) existingCurves[existingC0] = redCurve;
      else existingCurves.push(redCurve);
      nextItem.segmentCurves = existingCurves;
    } else if (activeSpec) {
      nextItem.segmentSpecs = [
        specToSegmentSpec(0, activeSpec, {
          ...(transition?.isOffset && transition.offsetDirection
            ? {
                offsetDirection: transition.offsetDirection,
                offsetDepthMm: transition.offsetDepthMm,
                autoDetectedKind: 'OFFSET',
              }
            : {}),
        }),
      ];
    }
  }

  const nextSession: MeasurementGroupSession = {
    groupId: session.groupId,
    groupName: session.groupName,
    seqCounter: nextSeq,
    carriedSpec: activeSpec,
    // Transition is consumed onto this item; future items carry `toSpec` cleanly
    pendingTransition: undefined,
  };

  return { item: nextItem, nextSession };
}

/**
 * Extracts a baseline CarriedHvacSpecSnapshot from an existing group item or spec.
 */
export function extractSpecSnapshotFromItem(
  item: MeasurementItem | null | undefined
): CarriedHvacSpecSnapshot | undefined {
  if (!item) return undefined;
  if (item.groupMeta?.carriedSpec && hasCarriedDuctDimensions(item.groupMeta.carriedSpec)) {
    return item.groupMeta.carriedSpec;
  }
  const lastSpec =
    item.segmentSpecs && item.segmentSpecs.length > 0
      ? item.segmentSpecs[item.segmentSpecs.length - 1]
      : undefined;
  if (lastSpec && (lastSpec.widthMm || lastSpec.diameterMm)) {
    return {
      shape: lastSpec.shape ?? 'RECTANGULAR',
      ...(lastSpec.widthMm ? { widthMm: lastSpec.widthMm } : {}),
      ...(lastSpec.heightMm ? { heightMm: lastSpec.heightMm } : {}),
      ...(lastSpec.diameterMm ? { diameterMm: lastSpec.diameterMm } : {}),
      system: item.groupMeta?.carriedSpec?.system ?? 'OTHER',
      ...(lastSpec.elevationMm !== undefined ? { elevationMm: lastSpec.elevationMm } : {}),
      ...(lastSpec.elevationRef ? { elevationRef: lastSpec.elevationRef } : {}),
      ...(lastSpec.cfm !== undefined ? { cfm: lastSpec.cfm } : {}),
      ...(item.groupMeta?.tagId ? { tagId: item.groupMeta.tagId } : {}),
      rawLabel: item.label,
    };
  }
  return item.groupMeta?.carriedSpec;
}

export interface GroupReadCaptureOutcome {
  nextSession: MeasurementGroupSession;
  transitionDetected?: PendingGroupTransition;
  itemPatch?: Partial<
    Pick<
      MeasurementItem,
      'label' | 'curveMeta' | 'segmentSpecs' | 'segmentCurves' | 'groupMeta'
    >
  >;
}

/**
 * Processes a Read/Info tool capture inside an active Measurement Group:
 * - Compares newly captured specs against the prior carried spec in the group.
 * - Detects Reducer size changes and automatically infers Flat Top / Flat Bottom / Middle.
 * - If `targetItem` is provided (clicked an existing measurement to read info onto it), builds
 *   an immediate item patch tagging the Reducer/Offset & carried spec while updating the group.
 * - If draft mode (`targetItem === undefined`), queues `pendingTransition` when size changed
 *   so the very next measurement auto-tags the Reducer and then carries the new size forward.
 */
export function applyReadSpecToGroupSession(params: {
  session: MeasurementGroupSession;
  parsed: ParsedHvacCalloutInfo;
  pickedText: string;
  targetItem?: MeasurementItem;
  previousItemInGroup?: MeasurementItem;
  language: AppLanguage;
  dimUnit?: DuctDimUnit;
}): GroupReadCaptureOutcome {
  const {
    session,
    parsed,
    pickedText,
    targetItem,
    previousItemInGroup,
    language,
    dimUnit = 'mm',
  } = params;
  const fallbackSys = session.carriedSpec?.system ?? 'OTHER';
  const extracted = parsedCalloutToCarriedSpec(parsed, pickedText, fallbackSys);
  const nextSpec = extracted.spec;

  // Baseline previous spec to compare against.
  // In Draft mode with zero items drawn yet (`seqCounter === 0`), allow the user to
  // replace their initial Read freely without synthesizing a phantom reducer against an undrawn tag.
  const canDraftTransition = Boolean(targetItem || session.seqCounter > 0);
  const prevSpec = targetItem
    ? extractSpecSnapshotFromItem(previousItemInGroup) ??
      (targetItem.groupMeta?.carriedSpec &&
      targetItem.groupMeta.carriedSpec.rawLabel !== pickedText
        ? targetItem.groupMeta.carriedSpec
        : undefined) ??
      session.carriedSpec
    : canDraftTransition
      ? session.carriedSpec
      : undefined;

  let transition: PendingGroupTransition | undefined = extracted.inlineTransition;
  if (!transition && nextSpec && prevSpec) {
    const candidate = inferReducerAndLevelTransition(prevSpec, nextSpec);
    if (candidate.isReducer || candidate.isOffset) {
      transition = candidate;
    }
  }

  // Case 1: Draft Read before drawing the next measurement
  if (!targetItem) {
    if (!nextSpec) {
      return {
        nextSession: session,
      };
    }
    const nextSession: MeasurementGroupSession = {
      ...session,
      carriedSpec: transition?.isReducer ? session.carriedSpec ?? nextSpec : nextSpec,
      pendingTransition: transition?.isReducer || transition?.isOffset ? transition : undefined,
    };
    return {
      nextSession,
      transitionDetected: transition,
    };
  }

  // Case 2: Read applied directly onto an existing measurement inside or outside the group
  const seqIdx = targetItem.groupMeta?.seqIndex ?? session.seqCounter + 1;
  const isOpenElbow = targetItem.type === 'CURVE' && !targetItem.curveMeta?.closed;
  const partCode = transition?.isReducer
    ? `R${seqIdx}`
    : targetItem.groupMeta?.partCode ?? buildPartCode(targetItem.type, seqIdx, isOpenElbow);

  const effGroupId = targetItem.groupMeta?.groupId ?? session.groupId;
  const effGroupName = targetItem.groupMeta?.groupName ?? session.groupName;

  const updatedLabel = nextSpec
    ? formatSmartGroupMeasurementLabel({
        groupName: effGroupName,
        partCode,
        itemType: targetItem.type,
        isOpenElbow,
        spec: nextSpec,
        transition,
        language,
        dimUnit,
      })
    : `${effGroupName} · ${partCode} · ${pickedText}`;

  const itemPatch: GroupReadCaptureOutcome['itemPatch'] = {
    label: updatedLabel,
    groupMeta: {
      groupId: effGroupId,
      groupName: effGroupName,
      seqIndex: seqIdx,
      partCode,
      ...(nextSpec?.tagId ? { tagId: nextSpec.tagId } : {}),
      isAutoNamed: true,
      ...(nextSpec ? { carriedSpec: nextSpec } : {}),
      ...(transition?.isReducer
        ? {
            transitionFromSpec: transition.fromSpec,
            reducerAlignment: transition.reducerAlignment,
          }
        : {}),
      ...(transition?.isOffset && transition.offsetDirection
        ? {
            offsetDirection: transition.offsetDirection,
            offsetDepthMm: transition.offsetDepthMm,
          }
        : {}),
    },
  };

  if (targetItem.type === 'CURVE' && nextSpec) {
    const firstW = transition?.isReducer
      ? transition.fromSpec.widthMm ?? transition.fromSpec.diameterMm
      : nextSpec.widthMm ?? nextSpec.diameterMm;
    if (firstW && firstW > 0 && !targetItem.curveMeta?.closed) {
      itemPatch.curveMeta = {
        ...(targetItem.curveMeta ?? { kind: 'ARC', closed: false }),
        ductWidthMm: firstW,
      };
    }
    const patchOffsetExtras: Partial<DuctSegmentSpec> =
      transition?.isOffset && transition.offsetDirection
        ? {
            offsetDirection: transition.offsetDirection,
            offsetDepthMm: transition.offsetDepthMm,
            ...(!transition.isReducer ? { autoDetectedKind: 'OFFSET' as const } : {}),
          }
        : {};
    if (transition?.isReducer) {
      itemPatch.segmentSpecs = [
        specToSegmentSpec(0, transition.fromSpec),
        specToSegmentSpec(1, transition.toSpec, {
          reducerAlignment: transition.reducerAlignment,
          autoDetectedKind: 'REDUCER',
          ...patchOffsetExtras,
        }),
      ];
    } else {
      itemPatch.segmentSpecs = [specToSegmentSpec(0, nextSpec, patchOffsetExtras)];
    }
  } else if (targetItem.type === 'DISTANCE' && targetItem.points.length >= 2 && nextSpec) {
    const segCount = targetItem.points.length - 1;
    const patchOffsetExtras: Partial<DuctSegmentSpec> =
      transition?.isOffset && transition.offsetDirection
        ? {
            offsetDirection: transition.offsetDirection,
            offsetDepthMm: transition.offsetDepthMm,
          }
        : {};
    if (transition?.isReducer) {
      const specs: DuctSegmentSpec[] = [];
      for (let idx = 0; idx < segCount; idx++) {
        specs.push(
          specToSegmentSpec(
            idx,
            idx === 0 ? transition.fromSpec : transition.toSpec,
            idx === 0
              ? {
                  reducerAlignment: transition.reducerAlignment,
                  autoDetectedKind: 'REDUCER',
                  ...patchOffsetExtras,
                }
              : undefined
          )
        );
      }
      itemPatch.segmentSpecs = specs;
      const existingCurves = [...(targetItem.segmentCurves ?? [])];
      const c0 = existingCurves.findIndex((c) => c.segmentIndex === 0);
      const redCurve: DuctSegmentCurve = {
        segmentIndex: 0,
        kind: 'REDUCER',
        ...(transition.toSpec.widthMm ? { endWidthMm: transition.toSpec.widthMm } : {}),
        ...(transition.toSpec.heightMm ? { endHeightMm: transition.toSpec.heightMm } : {}),
        ...(transition.toSpec.diameterMm ? { endDiameterMm: transition.toSpec.diameterMm } : {}),
        reducerAlignment: transition.reducerAlignment,
      };
      if (c0 >= 0) existingCurves[c0] = redCurve;
      else existingCurves.push(redCurve);
      itemPatch.segmentCurves = existingCurves;
    } else {
      itemPatch.segmentSpecs = [
        specToSegmentSpec(0, nextSpec, {
          ...(transition?.isOffset && transition.offsetDirection
            ? {
                offsetDirection: transition.offsetDirection,
                offsetDepthMm: transition.offsetDepthMm,
                autoDetectedKind: 'OFFSET',
              }
            : {}),
        }),
      ];
    }
  }

  const nextSession: MeasurementGroupSession = {
    ...session,
    seqCounter: Math.max(session.seqCounter, seqIdx),
    carriedSpec: nextSpec ?? session.carriedSpec,
    pendingTransition: undefined,
  };

  return {
    nextSession,
    transitionDetected: transition,
    itemPatch,
  };
}

export interface MeasurementGroupRollup {
  groupId: string;
  groupName: string;
  itemCount: number;
  totalLengthMeters: number;
  totalGiAreaSqM: number;
  totalWeightKg: number;
  totalSheets: number;
  reducerCount: number;
  offsetCount: number;
  elbowCount: number;
}

/**
 * Aggregates Quantities rows that belong to named Measurement Groups (e.g. "Duct ISU").
 */
export function buildMeasurementGroupRollups(
  rows: QuantitiesComputedRow[]
): MeasurementGroupRollup[] {
  const byId = new Map<string, MeasurementGroupRollup>();

  for (const row of rows) {
    const gm = row.item.groupMeta;
    if (!gm) continue;
    let bucket = byId.get(gm.groupId);
    if (!bucket) {
      bucket = {
        groupId: gm.groupId,
        groupName: gm.groupName,
        itemCount: 0,
        totalLengthMeters: 0,
        totalGiAreaSqM: 0,
        totalWeightKg: 0,
        totalSheets: 0,
        reducerCount: 0,
        offsetCount: 0,
        elbowCount: 0,
      };
      byId.set(gm.groupId, bucket);
    }
    bucket.itemCount += 1;
    bucket.totalLengthMeters += row.ductDetails?.netLengthMeters ?? row.generalHvac?.lengthMeters ?? 0;
    bucket.totalGiAreaSqM += row.ductDetails?.totalGiAreaSqM ?? 0;
    bucket.totalWeightKg += row.ductDetails?.totalWeightKg ?? 0;
    bucket.totalSheets += row.ductDetails?.estimatedSheets ?? 0;
    bucket.reducerCount += Math.max(
      row.generalHvac?.isReducer ? 1 : 0,
      row.ductDetails?.fittingCounts.reducers ?? 0
    );
    const generalOffsetCount = row.generalHvac
      ? row.generalHvac.fittings.offsetUpCount + row.generalHvac.fittings.offsetDownCount
      : 0;
    bucket.offsetCount += Math.max(
      generalOffsetCount,
      row.ductDetails?.fittingCounts.offsets ?? 0
    );
    bucket.elbowCount +=
      (row.ductDetails?.fittingCounts.elbowsArc ?? 0) +
      (row.ductDetails?.fittingCounts.elbows90 ?? 0) +
      (row.ductDetails?.fittingCounts.elbows60 ?? 0) +
      (row.ductDetails?.fittingCounts.elbows45 ?? 0) +
      (row.ductDetails?.fittingCounts.elbows30 ?? 0);
  }

  return Array.from(byId.values());
}
