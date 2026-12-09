import {
  AppLanguage,
  DuctEccentricSide,
  DuctElbowRadiusRef,
  DuctOffsetDirection,
  DuctReducerAlignment,
  DuctSectionSizingSegment,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
} from '../types/scalemeter';
import { formatMmForUnit } from './ductSnapAndReducer';

export type DuctDimUnit = 'mm' | 'cm';

export interface ResolvedFittingDisplayText {
  kind: 'STRAIGHT' | 'REDUCER' | 'OFFSET' | 'ELBOW' | 'OTHER';
  autoName: string;
  autoInfo: string;
  displayName: string;
  displayInfo: string;
  isAutoName: boolean;
  isAutoInfo: boolean;
}

function getUnitShort(dimUnit: DuctDimUnit, language: AppLanguage): string {
  if (language === 'ar') {
    return dimUnit === 'cm' ? 'سم' : 'مم';
  }
  return dimUnit;
}

function getEffectiveWidthMmForElbow(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' | undefined,
  widthMm?: number,
  diameterMm?: number
): number | undefined {
  const isRound = shape === 'ROUND' || shape === 'FLEX';
  const w = isRound
    ? diameterMm && diameterMm > 0
      ? diameterMm
      : widthMm
    : widthMm && widthMm > 0
      ? widthMm
      : diameterMm;
  return w && w > 0 ? w : undefined;
}

function calcElbowArcLenMm(radiusMm: number | undefined, angleDeg: number | undefined): number | undefined {
  if (!radiusMm || !Number.isFinite(radiusMm) || radiusMm <= 0) return undefined;
  const deg = angleDeg && Number.isFinite(angleDeg) && angleDeg > 0 ? angleDeg : 90;
  return Math.max(1, Math.round(radiusMm * ((deg * Math.PI) / 180)));
}

export function formatDuctSizeTupleForUnit(
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' | undefined,
  widthMm?: number,
  heightMm?: number,
  diameterMm?: number,
  dimUnit: DuctDimUnit = 'mm'
): string {
  const isRound = shape === 'ROUND' || shape === 'FLEX';
  if (isRound && diameterMm && diameterMm > 0) {
    return `Ø${formatMmForUnit(diameterMm, dimUnit)}`;
  }
  if (widthMm && widthMm > 0) {
    const h = heightMm && heightMm > 0 ? heightMm : widthMm;
    return `${formatMmForUnit(widthMm, dimUnit)}×${formatMmForUnit(h, dimUnit)}`;
  }
  if (diameterMm && diameterMm > 0) {
    return `Ø${formatMmForUnit(diameterMm, dimUnit)}`;
  }
  return '';
}

export function formatReducerAlignmentSpec(
  alignment: DuctReducerAlignment = 'MIDDLE',
  eccentricSide: DuctEccentricSide = 'CENTER',
  language: AppLanguage = 'en'
): string {
  const ar = language === 'ar';
  let alignText = '';
  if (alignment === 'FLAT_TOP') {
    alignText = ar ? 'سطح علوي (FOT)' : 'Flat Top (FOT)';
  } else if (alignment === 'FLAT_BOTTOM') {
    alignText = ar ? 'سطح سفلي (FOB)' : 'Flat Bottom (FOB)';
  } else {
    alignText = ar ? 'وسط (Middle)' : 'Middle';
  }
  if (eccentricSide === 'LEFT') {
    return `${alignText} · ${ar ? 'يسار' : 'Left'}`;
  }
  if (eccentricSide === 'RIGHT') {
    return `${alignText} · ${ar ? 'يمين' : 'Right'}`;
  }
  return alignText;
}

export function formatOffsetDisplayName(
  dir: DuctOffsetDirection | undefined,
  language: AppLanguage
): string {
  const ar = language === 'ar';
  if (dir === 'RISE') return ar ? 'أوفست صعود' : 'Offset Up';
  if (dir === 'DROP') return ar ? 'أوفست نزول' : 'Offset Down';
  if (dir === 'LATERAL') return ar ? 'أوفست جانبي' : 'Lateral Offset';
  return ar ? 'أوفست' : 'Offset';
}

export function formatOffsetDirectionSpec(
  dir: DuctOffsetDirection | undefined,
  depthMm: number | undefined,
  angleDeg: number | undefined,
  dimUnit: DuctDimUnit,
  language: AppLanguage
): string {
  const ar = language === 'ar';
  const unit = getUnitShort(dimUnit, language);
  const arrow = dir === 'DROP' ? '↓' : dir === 'RISE' ? '↑' : '↔';
  const dirLabel =
    dir === 'DROP'
      ? ar
        ? 'نزول'
        : 'Down'
      : dir === 'RISE'
        ? ar
          ? 'صعود'
          : 'Up'
        : ar
          ? 'جانبي'
          : 'Lateral';
  const depthText =
    depthMm && depthMm > 0 ? ` ${formatMmForUnit(depthMm, dimUnit)}${unit}` : '';
  const ang = angleDeg && Number.isFinite(angleDeg) && angleDeg > 0 ? Math.round(angleDeg) : 45;
  return `${dirLabel} ${arrow}${depthText} (2×${ang}°)`;
}

export interface ResolveDuctSegmentDisplayInput {
  segmentIndex: number;
  spec?: DuctSegmentSpec;
  section?: DuctSectionSizingSegment;
  prevSection?: Pick<
    DuctSectionSizingSegment,
    'shape' | 'widthMm' | 'heightMm' | 'diameterMm'
  >;
  curve?: DuctSegmentCurve;
  language: AppLanguage;
  dimUnit?: DuctDimUnit;
  fallbackSegmentPrefix?: string;
}

export function resolveDuctSegmentDisplayNameAndInfo(
  input: ResolveDuctSegmentDisplayInput
): ResolvedFittingDisplayText {
  const {
    segmentIndex,
    spec,
    section,
    prevSection,
    curve,
    language,
    dimUnit = 'mm',
    fallbackSegmentPrefix,
  } = input;
  const ar = language === 'ar';
  const unit = getUnitShort(dimUnit, language);

  const isReducer = Boolean(section?.isReducer || curve?.kind === 'REDUCER');
  const hasSegmentOffset = Boolean(section?.isOffset || curve?.kind === 'OFFSET');
  const isOffset = !isReducer && hasSegmentOffset;
  const kind: ResolvedFittingDisplayText['kind'] = isReducer
    ? 'REDUCER'
    : isOffset
      ? 'OFFSET'
      : 'STRAIGHT';

  const manualName = spec?.name?.trim() || section?.name?.trim() || '';
  const manualInfo = spec?.info?.trim() || section?.info?.trim() || '';

  let autoName = `${fallbackSegmentPrefix ?? (ar ? 'قطعة' : 'Seg')} ${segmentIndex + 1}`;
  let autoInfo = '';

  if (isReducer) {
    const offDir = spec?.offsetDirection ?? curve?.offsetDirection ?? section?.offsetDirection;
    const offDepth = spec?.offsetDepthMm ?? curve?.offsetDepthMm ?? section?.offsetDepthMm;
    const offAngle =
      spec?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? section?.offsetElbowAngleDeg ?? 45;
    const hasCombinedOffset = Boolean(
      hasSegmentOffset && offDir && offDepth !== undefined && offDepth >= 25
    );
    autoName = hasCombinedOffset
      ? `${ar ? 'نقّاص' : 'Reducer'} + ${formatOffsetDisplayName(offDir, language)}`
      : ar
        ? 'نقّاص'
        : 'Reducer';
    const inShape = section?.startShape ?? prevSection?.shape ?? section?.shape ?? 'RECTANGULAR';
    const inW = section?.startWidthMm ?? prevSection?.widthMm;
    const inH = section?.startHeightMm ?? prevSection?.heightMm;
    const inD = section?.startDiameterMm ?? prevSection?.diameterMm;

    const outShape = spec?.shape ?? section?.shape ?? 'RECTANGULAR';
    const outW =
      curve?.endWidthMm ?? (section?.isReducer ? section.widthMm : undefined) ?? spec?.widthMm;
    const outH =
      curve?.endHeightMm ?? (section?.isReducer ? section.heightMm : undefined) ?? spec?.heightMm;
    const outD =
      curve?.endDiameterMm ??
      (section?.isReducer ? section.diameterMm : undefined) ??
      spec?.diameterMm;

    const fromTuple = formatDuctSizeTupleForUnit(inShape, inW, inH, inD, dimUnit);
    const toTuple = formatDuctSizeTupleForUnit(outShape, outW, outH, outD, dimUnit);
    const parts: string[] = [];

    if (fromTuple && toTuple) {
      parts.push(`${fromTuple} → ${toTuple} ${unit}`);
    } else if (toTuple) {
      parts.push(`→ ${toTuple} ${unit}`);
    } else if (fromTuple) {
      parts.push(`${fromTuple} ${unit}`);
    }

    const effLenM = hasCombinedOffset
      ? section?.offsetSlantLengthMeters ?? section?.totalLengthMeters ?? 0
      : section?.totalLengthMeters ?? 0;
    const lenMm = Math.round(effLenM * 1000);
    if (lenMm > 0) {
      parts.push(`L ${formatMmForUnit(lenMm, dimUnit)}${unit}`);
    }

    const align =
      spec?.reducerAlignment ?? curve?.reducerAlignment ?? section?.reducerAlignment ?? 'MIDDLE';
    const side = spec?.eccentricSide ?? curve?.eccentricSide ?? section?.eccentricSide ?? 'CENTER';
    parts.push(formatReducerAlignmentSpec(align, side, language));
    if (hasCombinedOffset) {
      parts.push(formatOffsetDirectionSpec(offDir, offDepth, offAngle, dimUnit, language));
    }

    autoInfo = parts.filter(Boolean).join(' · ');
  } else if (isOffset) {
    const offDir = spec?.offsetDirection ?? curve?.offsetDirection ?? section?.offsetDirection;
    autoName = formatOffsetDisplayName(offDir, language);
    const effShape = spec?.shape ?? section?.shape ?? 'RECTANGULAR';
    const effW = spec?.widthMm ?? section?.widthMm;
    const effH = spec?.heightMm ?? section?.heightMm;
    const effD = spec?.diameterMm ?? section?.diameterMm;

    const sizeTuple = formatDuctSizeTupleForUnit(effShape, effW, effH, effD, dimUnit);
    const parts: string[] = [];
    if (sizeTuple) {
      parts.push(`${sizeTuple} ${unit}`);
    }

    const lenMeters = section?.offsetSlantLengthMeters ?? section?.totalLengthMeters ?? 0;
    const lenMm = Math.round(lenMeters * 1000);
    if (lenMm > 0) {
      parts.push(`L ${formatMmForUnit(lenMm, dimUnit)}${unit}`);
    }

    const offDepth = spec?.offsetDepthMm ?? curve?.offsetDepthMm ?? section?.offsetDepthMm;
    const offAngle =
      spec?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? section?.offsetElbowAngleDeg ?? 45;

    parts.push(formatOffsetDirectionSpec(offDir, offDepth, offAngle, dimUnit, language));
    autoInfo = parts.filter(Boolean).join(' · ');
  }

  return {
    kind,
    autoName,
    autoInfo,
    displayName: manualName || autoName,
    displayInfo: manualInfo || autoInfo,
    isAutoName: !manualName && (isReducer || isOffset),
    isAutoInfo: !manualInfo && Boolean(autoInfo),
  };
}

export interface ResolveDuctVertexFittingDisplayInput {
  event: DuctVertexEvent;
  section?: Pick<
    DuctSectionSizingSegment,
    | 'shape'
    | 'widthMm'
    | 'heightMm'
    | 'diameterMm'
    | 'startShape'
    | 'startWidthMm'
    | 'startHeightMm'
    | 'startDiameterMm'
    | 'totalLengthMeters'
    | 'offsetSlantLengthMeters'
    | 'isReducer'
    | 'isOffset'
    | 'reducerAlignment'
    | 'eccentricSide'
    | 'offsetDepthMm'
    | 'offsetDirection'
    | 'offsetElbowAngleDeg'
  >;
  baseMeta?: {
    shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
    widthMm?: number;
    heightMm?: number;
    diameterMm?: number;
    elbowRadiusMode?: DuctElbowRadiusRef;
    defaultElbowRadiusMm?: number;
  };
  language: AppLanguage;
  dimUnit?: DuctDimUnit;
}

export function resolveDuctVertexFittingDisplayNameAndInfo(
  input: ResolveDuctVertexFittingDisplayInput
): ResolvedFittingDisplayText {
  const { event: ev, section, baseMeta, language, dimUnit = 'mm' } = input;
  const ar = language === 'ar';
  const unit = getUnitShort(dimUnit, language);
  const radiusMode: DuctElbowRadiusRef = baseMeta?.elbowRadiusMode ?? 'CENTERLINE';

  const effShape = section?.shape ?? baseMeta?.shape ?? 'RECTANGULAR';
  const effW = section?.widthMm ?? baseMeta?.widthMm;
  const effH = section?.heightMm ?? baseMeta?.heightMm;
  const effD = section?.diameterMm ?? baseMeta?.diameterMm;
  const sizeTuple = formatDuctSizeTupleForUnit(effShape, effW, effH, effD, dimUnit);
  const wForHeel = getEffectiveWidthMmForElbow(effShape, effW, effD);

  const manualNote = ev.note?.trim() || '';
  const elTag =
    ev.downstreamElevationMm !== undefined
      ? `ΔEL ${formatMmForUnit(ev.downstreamElevationMm, dimUnit)}${unit}`
      : '';

  if (
    ev.fittingType === 'ELBOW_90' ||
    ev.fittingType === 'ELBOW_60' ||
    ev.fittingType === 'ELBOW_45' ||
    ev.fittingType === 'ELBOW_30' ||
    ev.fittingType === 'ELBOW_ARC'
  ) {
    const defaultDeg =
      ev.fittingType === 'ELBOW_30'
        ? 30
        : ev.fittingType === 'ELBOW_45'
          ? 45
          : ev.fittingType === 'ELBOW_60'
            ? 60
            : 90;
    const deg = ev.angleDeg && Number.isFinite(ev.angleDeg) ? Math.round(ev.angleDeg) : defaultDeg;
    const autoName =
      ev.fittingType === 'ELBOW_ARC'
        ? ar
          ? 'كوع آرك'
          : 'Arc Elbow'
        : ar
          ? `كوع ${deg}°`
          : `Elbow ${deg}°`;

    let throatR = ev.throatRadiusMm;
    let clR = ev.arcRadiusMm;
    let heelR = ev.heelRadiusMm;
    if (!clR && !heelR && throatR && wForHeel) {
      clR = Math.round(throatR + wForHeel * 0.5);
      heelR = Math.round(clR + wForHeel * 0.5);
    }
    if (!clR && !heelR && baseMeta?.defaultElbowRadiusMm && baseMeta.defaultElbowRadiusMm > 0) {
      if (radiusMode === 'HEEL') {
        heelR = Math.round(baseMeta.defaultElbowRadiusMm);
      } else {
        clR = Math.round(baseMeta.defaultElbowRadiusMm);
      }
    }
    if (clR && !heelR && wForHeel) {
      heelR = Math.round(clR + wForHeel * 0.5);
    } else if (heelR && !clR && wForHeel) {
      clR = Math.max(10, Math.round(heelR - wForHeel * 0.5));
    }
    if (!throatR && clR && wForHeel) {
      throatR = Math.max(10, Math.round(clR - wForHeel * 0.5));
    } else if (!throatR && heelR && wForHeel) {
      throatR = Math.max(10, Math.round(heelR - wForHeel));
    }

    const effHeelR = heelR ?? clR;
    let radiusText = '';
    if (radiusMode === 'HEEL' && effHeelR) {
      const mate = clR && clR !== effHeelR ? ` (CL ${formatMmForUnit(clR, dimUnit)}${unit})` : '';
      radiusText = `Heel R ${formatMmForUnit(effHeelR, dimUnit)}${unit}${mate}`;
    } else if (clR && effHeelR && effHeelR !== clR) {
      radiusText = `R ${formatMmForUnit(clR, dimUnit)}${unit} · Heel R ${formatMmForUnit(effHeelR, dimUnit)}${unit}`;
    } else if (effHeelR) {
      radiusText = `Heel R ${formatMmForUnit(effHeelR, dimUnit)}${unit}`;
    }

    const clArcLenMm =
      ev.arcLengthMm ??
      (clR && (ev.fittingType === 'ELBOW_ARC' || ev.arcRadiusMm || ev.heelRadiusMm || baseMeta?.defaultElbowRadiusMm)
        ? calcElbowArcLenMm(clR, deg)
        : undefined);
    const heelArcLenMm =
      (heelR && ev.heelArcLengthMm ? ev.heelArcLengthMm : undefined) ??
      (effHeelR &&
      (ev.fittingType === 'ELBOW_ARC' ||
        ev.arcRadiusMm ||
        ev.heelRadiusMm ||
        baseMeta?.defaultElbowRadiusMm)
        ? calcElbowArcLenMm(effHeelR, deg)
        : undefined);

    const parts: string[] = [];
    if (sizeTuple) parts.push(`${sizeTuple} ${unit}`);
    parts.push(`${deg}°`);
    if (radiusText) parts.push(radiusText);
    if (
      throatR &&
      (ev.throatRadiusMm !== undefined ||
        ev.fittingType === 'ELBOW_ARC' ||
        ev.radiusSource === 'picked from drawing')
    ) {
      parts.push(`Throat ${formatMmForUnit(throatR, dimUnit)}${unit}`);
    }
    if (radiusMode !== 'HEEL' && clArcLenMm && heelArcLenMm && clArcLenMm !== heelArcLenMm) {
      parts.push(`L ${formatMmForUnit(clArcLenMm, dimUnit)}${unit}`);
      parts.push(`Heel L ${formatMmForUnit(heelArcLenMm, dimUnit)}${unit}`);
    } else if (heelArcLenMm) {
      parts.push(`Heel L ${formatMmForUnit(heelArcLenMm, dimUnit)}${unit}`);
      if (clArcLenMm && clArcLenMm !== heelArcLenMm) {
        parts.push(`CL L ${formatMmForUnit(clArcLenMm, dimUnit)}${unit}`);
      }
    } else if (clArcLenMm) {
      parts.push(`L ${formatMmForUnit(clArcLenMm, dimUnit)}${unit}`);
    }
    if (ev.radiusSource === 'picked from drawing') {
      parts.push(ar ? 'مختار من المخطط' : 'picked from drawing');
    }
    if (elTag) parts.push(elTag);

    const autoInfo = parts.join(' · ');
    return {
      kind: 'ELBOW',
      autoName,
      autoInfo,
      displayName: autoName,
      displayInfo: manualNote || autoInfo,
      isAutoName: true,
      isAutoInfo: !manualNote && Boolean(autoInfo),
    };
  }

  if (ev.fittingType === 'REDUCER') {
    const autoName = ar ? 'نقّاص' : 'Reducer';
    const isSecBackedRed = Boolean(ev.segmentIndex !== undefined && section?.isReducer);
    const inTuple =
      section?.startWidthMm || section?.startDiameterMm
        ? formatDuctSizeTupleForUnit(
            section.startShape ?? effShape,
            section.startWidthMm,
            section.startHeightMm,
            section.startDiameterMm,
            dimUnit
          )
        : sizeTuple;
    const outTuple = ev.endDiameterMm
      ? `Ø${formatMmForUnit(ev.endDiameterMm, dimUnit)}`
      : ev.endWidthMm
        ? `${formatMmForUnit(ev.endWidthMm, dimUnit)}×${formatMmForUnit(
            ev.endHeightMm ?? effH ?? ev.endWidthMm,
            dimUnit
          )}`
        : ev.connectionSize || '';
    const parts: string[] = [];
    if (inTuple && outTuple && inTuple !== outTuple) {
      parts.push(`${inTuple} → ${outTuple} ${unit}`);
    } else if (outTuple) {
      parts.push(`→ ${outTuple} ${unit}`);
    } else if (inTuple) {
      parts.push(`${inTuple} ${unit}`);
    }
    const lenMm = isSecBackedRed ? Math.round((section?.totalLengthMeters ?? 0) * 1000) : 0;
    if (lenMm > 0) parts.push(`L ${formatMmForUnit(lenMm, dimUnit)}${unit}`);
    const align = ev.reducerAlignment ?? section?.reducerAlignment ?? 'MIDDLE';
    const side = ev.eccentricSide ?? section?.eccentricSide ?? 'CENTER';
    parts.push(formatReducerAlignmentSpec(align, side, language));
    if (elTag) parts.push(elTag);

    const autoInfo = parts.join(' · ');
    return {
      kind: 'REDUCER',
      autoName,
      autoInfo,
      displayName: autoName,
      displayInfo: manualNote || autoInfo,
      isAutoName: true,
      isAutoInfo: !manualNote && Boolean(autoInfo),
    };
  }

  if (ev.fittingType === 'OFFSET') {
    const dir = ev.offsetDirection ?? section?.offsetDirection;
    const autoName = formatOffsetDisplayName(dir, language);
    const isSecBackedOffset = Boolean(ev.segmentIndex !== undefined && section?.isOffset);
    const depth = ev.offsetDepthMm ?? (isSecBackedOffset ? section?.offsetDepthMm : undefined);
    const ang = ev.angleDeg ?? (isSecBackedOffset ? section?.offsetElbowAngleDeg : undefined) ?? 45;
    const parts: string[] = [];
    if (sizeTuple) parts.push(`${sizeTuple} ${unit}`);
    const lenMm = isSecBackedOffset
      ? Math.round((section?.offsetSlantLengthMeters ?? section?.totalLengthMeters ?? 0) * 1000)
      : depth && depth > 0
        ? ang >= 89.5
          ? Math.round(depth)
          : Math.round(depth / Math.sin((Math.min(89, Math.max(5, ang)) * Math.PI) / 180))
        : 0;
    if (lenMm > 0) parts.push(`L ${formatMmForUnit(lenMm, dimUnit)}${unit}`);
    parts.push(formatOffsetDirectionSpec(dir, depth, ang, dimUnit, language));
    if (elTag) parts.push(elTag);

    const autoInfo = parts.join(' · ');
    return {
      kind: 'OFFSET',
      autoName,
      autoInfo,
      displayName: autoName,
      displayInfo: manualNote || autoInfo,
      isAutoName: true,
      isAutoInfo: !manualNote && Boolean(autoInfo),
    };
  }

  // Other vertex types
  const otherNames: Record<string, string> = ar
    ? {
        TEE_CONNECTION: 'كونيكشن',
        DAMPER: 'دنبر',
        DIFFUSER: 'ديفيوزر',
        VAV_EQUIPMENT: 'وحدة VAV/FCU',
        END_CAP: 'طبة نهاية',
        NONE: '',
      }
    : {
        TEE_CONNECTION: 'Conn',
        DAMPER: 'Damper',
        DIFFUSER: 'Diffuser',
        VAV_EQUIPMENT: 'VAV/FCU',
        END_CAP: 'End Cap',
        NONE: '',
      };
  const autoName = otherNames[ev.fittingType] ?? '';
  const autoParts: string[] = [];
  if (ev.connectionSize) autoParts.push(ev.connectionSize);
  else if (sizeTuple && ev.fittingType !== 'NONE') autoParts.push(`${sizeTuple} ${unit}`);
  if (elTag) autoParts.push(elTag);
  if (ev.downstreamCfm && ev.downstreamCfm > 0) autoParts.push(`${ev.downstreamCfm} CFM`);
  const autoInfo = autoParts.join(' · ');

  return {
    kind: 'OTHER',
    autoName,
    autoInfo,
    displayName: autoName,
    displayInfo: manualNote || autoInfo,
    isAutoName: Boolean(autoName),
    isAutoInfo: !manualNote && Boolean(autoInfo),
  };
}

export function formatPickedElbowSummaryLabel(params: {
  throatRadiusMm?: number;
  arcRadiusMm?: number;
  heelRadiusMm?: number;
  angleDeg?: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
  dimUnit?: DuctDimUnit;
  language?: AppLanguage;
  includeSource?: boolean;
}): string {
  const {
    throatRadiusMm,
    arcRadiusMm,
    heelRadiusMm,
    angleDeg,
    arcLengthMm,
    heelArcLengthMm,
    dimUnit = 'mm',
    language = 'en',
    includeSource = false,
  } = params;
  const unit = getUnitShort(dimUnit, language);
  const ar = language === 'ar';
  const parts: string[] = [ar ? 'كوع' : 'Elbow'];
  if (angleDeg && Number.isFinite(angleDeg) && angleDeg > 0) {
    parts.push(`${Math.round(angleDeg)}°`);
  }
  const effHeelR = heelRadiusMm && heelRadiusMm > 0 ? heelRadiusMm : arcRadiusMm;
  const effHeelLen =
    heelArcLengthMm && heelArcLengthMm > 0
      ? heelArcLengthMm
      : effHeelR && angleDeg
        ? calcElbowArcLenMm(effHeelR, angleDeg)
        : arcLengthMm;
  if (effHeelR && effHeelR > 0) {
    parts.push(`Heel R ${formatMmForUnit(effHeelR, dimUnit)}${unit}`);
  }
  if (effHeelLen && effHeelLen > 0) {
    parts.push(`Heel L ${formatMmForUnit(effHeelLen, dimUnit)}${unit}`);
  }
  if (arcRadiusMm && arcRadiusMm > 0 && effHeelR && arcRadiusMm !== effHeelR) {
    parts.push(`CL R ${formatMmForUnit(arcRadiusMm, dimUnit)}${unit}`);
  }
  if (throatRadiusMm && throatRadiusMm > 0) {
    parts.push(`Throat ${formatMmForUnit(throatRadiusMm, dimUnit)}${unit}`);
  }
  if (arcLengthMm && arcLengthMm > 0 && effHeelLen && arcLengthMm !== effHeelLen) {
    parts.push(`CL L ${formatMmForUnit(arcLengthMm, dimUnit)}${unit}`);
  }
  if (includeSource) {
    parts.push(ar ? 'مختار من المخطط' : 'picked from drawing');
  }
  return parts.join(' · ');
}

