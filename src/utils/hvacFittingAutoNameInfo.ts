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
        : 'Drop'
      : dir === 'RISE'
        ? ar
          ? 'صعود'
          : 'Rise'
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
  const isOffset = !isReducer && Boolean(section?.isOffset || curve?.kind === 'OFFSET');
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
    autoName = ar ? 'نقّاص' : 'Reducer';
    const inShape = section?.startShape ?? prevSection?.shape ?? section?.shape ?? 'RECTANGULAR';
    const inW = section?.startWidthMm ?? prevSection?.widthMm;
    const inH = section?.startHeightMm ?? prevSection?.heightMm;
    const inD = section?.startDiameterMm ?? prevSection?.diameterMm;

    const outShape = spec?.shape ?? section?.shape ?? 'RECTANGULAR';
    const outW = spec?.widthMm ?? curve?.endWidthMm ?? section?.widthMm;
    const outH = spec?.heightMm ?? curve?.endHeightMm ?? section?.heightMm;
    const outD = spec?.diameterMm ?? curve?.endDiameterMm ?? section?.diameterMm;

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

    const lenMm = Math.round((section?.totalLengthMeters ?? 0) * 1000);
    if (lenMm > 0) {
      parts.push(`L ${formatMmForUnit(lenMm, dimUnit)}${unit}`);
    }

    const align =
      spec?.reducerAlignment ?? curve?.reducerAlignment ?? section?.reducerAlignment ?? 'MIDDLE';
    const side = spec?.eccentricSide ?? curve?.eccentricSide ?? section?.eccentricSide ?? 'CENTER';
    parts.push(formatReducerAlignmentSpec(align, side, language));

    autoInfo = parts.filter(Boolean).join(' · ');
  } else if (isOffset) {
    autoName = ar ? 'أوفست' : 'Offset';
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

    const offDir = spec?.offsetDirection ?? curve?.offsetDirection ?? section?.offsetDirection;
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

    let radiusText = '';
    if (radiusMode === 'HEEL' && heelR) {
      const mate = clR && clR !== heelR ? ` (CL ${formatMmForUnit(clR, dimUnit)}${unit})` : '';
      radiusText = `Heel R ${formatMmForUnit(heelR, dimUnit)}${unit}${mate}`;
    } else if (clR) {
      const mate = heelR && heelR !== clR ? ` (Heel ${formatMmForUnit(heelR, dimUnit)}${unit})` : '';
      radiusText = `R ${formatMmForUnit(clR, dimUnit)}${unit}${mate}`;
    } else if (heelR) {
      radiusText = `Heel R ${formatMmForUnit(heelR, dimUnit)}${unit}`;
    }

    const activeR = radiusMode === 'HEEL' ? heelR ?? clR : clR ?? heelR;
    const arcLenMm =
      (radiusMode === 'HEEL' && ev.heelArcLengthMm ? ev.heelArcLengthMm : ev.arcLengthMm) ??
      (ev.fittingType === 'ELBOW_ARC' || clR || heelR ? calcElbowArcLenMm(activeR, deg) : undefined);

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
    if (arcLenMm) parts.push(`L ${formatMmForUnit(arcLenMm, dimUnit)}${unit}`);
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
    const lenMm = Math.round((section?.totalLengthMeters ?? 0) * 1000);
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
    const autoName = ar ? 'أوفست' : 'Offset';
    const parts: string[] = [];
    if (sizeTuple) parts.push(`${sizeTuple} ${unit}`);
    const lenMm = Math.round(
      (section?.offsetSlantLengthMeters ?? section?.totalLengthMeters ?? 0) * 1000
    );
    if (lenMm > 0) parts.push(`L ${formatMmForUnit(lenMm, dimUnit)}${unit}`);
    const dir = ev.offsetDirection ?? section?.offsetDirection;
    const depth = ev.offsetDepthMm ?? section?.offsetDepthMm;
    const ang = ev.angleDeg ?? section?.offsetElbowAngleDeg ?? 45;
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
    dimUnit = 'mm',
    language = 'en',
    includeSource = false,
  } = params;
  const unit = getUnitShort(dimUnit, language);
  const parts: string[] = [];
  if (throatRadiusMm && throatRadiusMm > 0) {
    parts.push(`Throat ${formatMmForUnit(throatRadiusMm, dimUnit)}${unit}`);
  }
  if (arcRadiusMm && arcRadiusMm > 0) {
    parts.push(`Center ${formatMmForUnit(arcRadiusMm, dimUnit)}${unit}`);
  }
  if (heelRadiusMm && heelRadiusMm > 0) {
    parts.push(`Heel ${formatMmForUnit(heelRadiusMm, dimUnit)}${unit}`);
  }
  if (angleDeg && Number.isFinite(angleDeg) && angleDeg > 0) {
    parts.push(`${Math.round(angleDeg)}°`);
  }
  if (arcLengthMm && arcLengthMm > 0) {
    parts.push(`Arc ${formatMmForUnit(arcLengthMm, dimUnit)}${unit}`);
  }
  if (includeSource) {
    parts.push(language === 'ar' ? 'مختار من المخطط' : 'picked from drawing');
  }
  return parts.join(' · ');
}

