import React from 'react';
import {
  AppLanguage,
  DuctEccentricSide,
  DuctOffsetDirection,
  DuctReducerAlignment,
  DuctSectionSizingSegment,
  DuctSegmentCurve,
  DuctSegmentSpec,
  MeasurementItem,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { DuctDimUnit, formatDuctSizeTupleForUnit } from '../utils/hvacFittingAutoNameInfo';
import {
  computeDuctOffsetGeometry,
  DuctMutationOptions,
  setDuctMeasurementSegmentKind,
  updateDuctMeasurementSegment,
} from '../utils/quantitiesDuctSummary';
import { formatMmForUnit } from '../utils/ductSnapAndReducer';

interface DuctSegmentFittingFieldsProps {
  item: MeasurementItem;
  segIdx: number;
  spec?: DuctSegmentSpec;
  section?: DuctSectionSizingSegment;
  prevSection?: DuctSectionSizingSegment;
  curve?: DuctSegmentCurve;
  language: AppLanguage;
  dimUnit: DuctDimUnit;
  mutationOpts: DuctMutationOptions;
  testIdPrefix: string;
  onUpdate: (payload: {
    ductMeta: MeasurementItem['ductMeta'];
    label: string;
    pushUndo?: boolean;
  }) => void;
}

export const DuctSegmentFittingFields: React.FC<DuctSegmentFittingFieldsProps> = ({
  item,
  segIdx,
  spec,
  section,
  prevSection,
  curve,
  language,
  dimUnit,
  mutationOpts,
  testIdPrefix,
  onUpdate,
}) => {
  const t = TRANSLATIONS[language];
  const dm = item.ductMeta;
  if (!dm) return null;

  const currentKind: 'STRAIGHT' | 'REDUCER' | 'OFFSET' =
    section?.isReducer || curve?.kind === 'REDUCER'
      ? 'REDUCER'
      : section?.isOffset || curve?.kind === 'OFFSET'
        ? 'OFFSET'
        : 'STRAIGHT';

  const align: DuctReducerAlignment =
    spec?.reducerAlignment ?? curve?.reducerAlignment ?? section?.reducerAlignment ?? 'MIDDLE';
  const side: DuctEccentricSide =
    spec?.eccentricSide ?? curve?.eccentricSide ?? section?.eccentricSide ?? 'CENTER';

  const offDir: DuctOffsetDirection =
    spec?.offsetDirection ?? curve?.offsetDirection ?? section?.offsetDirection ?? 'DROP';
  const offDepthMm = spec?.offsetDepthMm ?? curve?.offsetDepthMm ?? section?.offsetDepthMm;
  const offAngleDeg =
    spec?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? section?.offsetElbowAngleDeg ?? 45;

  const offsetGeo = computeDuctOffsetGeometry(offDepthMm, offAngleDeg);
  const unitTag = language === 'ar' ? (dimUnit === 'cm' ? 'سم' : 'مم') : dimUnit;

  const fromTuple = formatDuctSizeTupleForUnit(
    section?.startShape ?? prevSection?.shape ?? dm.shape,
    section?.startWidthMm ?? prevSection?.widthMm ?? dm.widthMm,
    section?.startHeightMm ?? prevSection?.heightMm ?? dm.heightMm,
    section?.startDiameterMm ?? prevSection?.diameterMm ?? dm.diameterMm,
    dimUnit
  );
  const toTuple = formatDuctSizeTupleForUnit(
    spec?.shape ?? section?.shape ?? dm.shape,
    spec?.widthMm ?? curve?.endWidthMm ?? section?.widthMm ?? dm.widthMm,
    spec?.heightMm ?? curve?.endHeightMm ?? section?.heightMm ?? dm.heightMm,
    spec?.diameterMm ?? curve?.endDiameterMm ?? section?.diameterMm ?? dm.diameterMm,
    dimUnit
  );

  return (
    <div className="space-y-1.5 rounded-md border border-[#243040]/90 bg-[#131A22]/75 p-2">
      {/* Segment Kind Switcher: Straight | Reducer | Offset */}
      <div className="flex items-center justify-between gap-2">
        <span className="shrink-0 text-[10px] font-medium text-[#94A3B8]">
          {t.ductSegKindLabel}
        </span>
        <div className="flex min-w-0 flex-1 items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
          {(
            [
              {
                id: 'STRAIGHT',
                label: t.ductSegKindStraight,
                activeCls: 'bg-[#10B981]/20 text-[#6EE7B7]',
              },
              {
                id: 'REDUCER',
                label: t.ductSegKindReducer,
                activeCls: 'bg-[#38BDF8]/20 text-[#7DD3FC]',
              },
              {
                id: 'OFFSET',
                label: t.ductSegKindOffset,
                activeCls: 'bg-[#A78BFA]/20 text-[#C4B5FD]',
              },
            ] as const
          ).map((k) => (
            <button
              key={k.id}
              type="button"
              data-testid={`${testIdPrefix}-seg-kind-${item.id}-${segIdx}-${k.id.toLowerCase()}`}
              aria-pressed={currentKind === k.id}
              onClick={() => {
                const next = setDuctMeasurementSegmentKind(item, segIdx, k.id, mutationOpts);
                onUpdate({ ...next, pushUndo: true });
              }}
              className={`min-h-[40px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors whitespace-nowrap sm:min-h-[24px] ${
                currentKind === k.id ? k.activeCls : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>

      {/* Reducer Controls */}
      {currentKind === 'REDUCER' && (
        <div
          data-testid={`${testIdPrefix}-seg-reducer-fields-${item.id}-${segIdx}`}
          className="space-y-1.5 border-t border-[#243040]/70 pt-1.5"
        >
          {(fromTuple || toTuple) && (
            <div
              dir="ltr"
              className="font-mono-tabular flex flex-wrap items-center justify-between gap-1 text-[10.5px] font-semibold text-[#7DD3FC]"
            >
              <span>
                P{segIdx + 1} In: <b className="text-[#E2E8F0]">{fromTuple || '—'}</b>
                {segIdx > 0 ? ` (P${segIdx}–P${segIdx + 1})` : ''} → P{segIdx + 2} Out:{' '}
                <b>{toTuple || '—'}</b> {unitTag}
              </span>
              {section && section.totalLengthMeters > 0 && (
                <span>L {section.totalLengthMeters.toFixed(2)} m</span>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            <div>
              <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                {t.ductReducerAlignLabel}
              </span>
              <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
                {(
                  [
                    { id: 'MIDDLE', label: t.ductAlignMiddleShort },
                    { id: 'FLAT_TOP', label: t.ductAlignFlatTopShort },
                    { id: 'FLAT_BOTTOM', label: t.ductAlignFlatBottomShort },
                  ] as const
                ).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={align === a.id}
                    onClick={() => {
                      const next = updateDuctMeasurementSegment(
                        item,
                        segIdx,
                        { reducerAlignment: a.id, source: 'MANUAL' },
                        mutationOpts
                      );
                      onUpdate(next);
                    }}
                    className={`min-h-[38px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-[22px] ${
                      align === a.id
                        ? 'bg-[#38BDF8]/20 text-[#7DD3FC]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                {t.ductEccentricSideLabel}
              </span>
              <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
                {(
                  [
                    { id: 'CENTER', label: t.ductSideCenter },
                    { id: 'LEFT', label: t.ductSideLeft },
                    { id: 'RIGHT', label: t.ductSideRight },
                  ] as const
                ).map((sd) => (
                  <button
                    key={sd.id}
                    type="button"
                    aria-pressed={side === sd.id}
                    onClick={() => {
                      const next = updateDuctMeasurementSegment(
                        item,
                        segIdx,
                        { eccentricSide: sd.id, source: 'MANUAL' },
                        mutationOpts
                      );
                      onUpdate(next);
                    }}
                    className={`min-h-[38px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-[22px] ${
                      side === sd.id
                        ? 'bg-[#38BDF8]/20 text-[#7DD3FC]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {sd.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Offset Controls */}
      {currentKind === 'OFFSET' && (
        <div
          data-testid={`${testIdPrefix}-seg-offset-fields-${item.id}-${segIdx}`}
          className="space-y-1.5 border-t border-[#243040]/70 pt-1.5"
        >
          <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
            {(
              [
                { id: 'DROP', label: t.ductOffsetDropLabel },
                { id: 'RISE', label: t.ductOffsetRiseLabel },
                { id: 'LATERAL', label: t.ductOffsetLateralLabel },
              ] as const
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                aria-pressed={offDir === d.id}
                onClick={() => {
                  const next = updateDuctMeasurementSegment(
                    item,
                    segIdx,
                    { offsetDirection: d.id, source: 'MANUAL' },
                    mutationOpts
                  );
                  onUpdate(next);
                }}
                className={`min-h-[40px] flex-1 rounded px-1.5 py-0.5 font-semibold transition-colors sm:min-h-[24px] ${
                  offDir === d.id
                    ? 'bg-[#A78BFA]/25 text-[#C4B5FD]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="block min-w-0">
              <span className="mb-0.5 block text-[9.5px] text-[#C4B5FD]">
                {t.ductOffsetDepthUnitLabel(dimUnit)}
              </span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step={dimUnit === 'cm' ? 5 : 50}
                dir="ltr"
                data-testid={`${testIdPrefix}-seg-offset-depth-${item.id}-${segIdx}`}
                value={
                  offDepthMm !== undefined
                    ? dimUnit === 'cm'
                      ? Math.round(offDepthMm / 10)
                      : offDepthMm
                    : ''
                }
                placeholder={dimUnit === 'cm' ? '25' : '250'}
                onChange={(e) => {
                  const raw = e.target.value ? Number(e.target.value) : undefined;
                  const nextMm =
                    raw && raw > 0 ? Math.round(dimUnit === 'cm' ? raw * 10 : raw) : undefined;
                  const next = updateDuctMeasurementSegment(
                    item,
                    segIdx,
                    { offsetDepthMm: nextMm, source: 'MANUAL' },
                    mutationOpts
                  );
                  onUpdate(next);
                }}
                className="font-mono-tabular min-h-[40px] w-full rounded border border-[#A78BFA]/45 bg-[#0B0F14] px-2 py-0.5 text-sm text-[#F1F5F9] outline-none focus:border-[#A78BFA] sm:min-h-[26px] sm:text-[11px]"
              />
            </label>

            <div>
              <span className="mb-0.5 block text-[9.5px] text-[#94A3B8]">
                {t.quantitiesOffsetAngleLabel}
              </span>
              <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5 text-[10px]">
                {[30, 45, 60, 90].map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    aria-pressed={Math.round(offAngleDeg) === deg}
                    onClick={() => {
                      const next = updateDuctMeasurementSegment(
                        item,
                        segIdx,
                        { offsetElbowAngleDeg: deg, source: 'MANUAL' },
                        mutationOpts
                      );
                      onUpdate(next);
                    }}
                    className={`min-h-[40px] flex-1 rounded px-1.5 py-0.5 font-mono-tabular font-semibold transition-colors sm:min-h-[24px] ${
                      Math.round(offAngleDeg) === deg
                        ? 'bg-[#A78BFA]/25 text-[#C4B5FD]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {deg}°
                  </button>
                ))}
              </div>
            </div>
          </div>

          {offsetGeo && (
            <div
              dir="ltr"
              className="font-mono-tabular flex flex-wrap items-center gap-x-2 text-[10px] text-[#C4B5FD]"
            >
              <span>
                {t.quantitiesOffsetTravelLabel}: {formatMmForUnit(offsetGeo.travelMm, dimUnit)}{' '}
                {unitTag}
              </span>
              <span>
                · {t.quantitiesOffsetRunLabel}: {formatMmForUnit(offsetGeo.runMm, dimUnit)} {unitTag}
              </span>
              {section && section.offsetSlantLengthMeters !== undefined && (
                <span>· {t.ductOffsetSlantLabel}: {section.offsetSlantLengthMeters.toFixed(2)} m</span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
