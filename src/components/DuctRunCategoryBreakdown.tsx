import React from 'react';
import { Crosshair } from 'lucide-react';
import { AppLanguage } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { DuctRunBreakdown } from '../utils/quantitiesBreakdown';
import { groupElbowEventsByDisplayDegree } from '../utils/smartDuctPathEngine';

interface DuctRunCategoryBreakdownProps {
  breakdown: DuctRunBreakdown;
  language: AppLanguage;
  onJumpToSegment?: (segIdx: number) => void;
  onJumpToPoint?: (vertexIndex: number) => void;
  compact?: boolean;
}

export const DuctRunCategoryBreakdown: React.FC<DuctRunCategoryBreakdownProps> = ({
  breakdown,
  language,
  onJumpToSegment,
  onJumpToPoint,
  compact = false,
}) => {
  const t = TRANSLATIONS[language];
  const mUnit = language === 'ar' ? 'م' : 'm';

  const hasAny =
    breakdown.straights.length > 0 ||
    breakdown.reducers.length > 0 ||
    breakdown.offsets.length > 0 ||
    breakdown.elbows.length > 0 ||
    breakdown.otherFittings.length > 0;

  if (!hasAny) return null;

  const elbowSummary = (() => {
    if (breakdown.elbowCount <= 0) return '';
    const grouped = groupElbowEventsByDisplayDegree(breakdown.elbows);
    const angleParts: string[] = [];
    for (const { deg, count } of grouped.byDegree) {
      angleParts.push(`${count}×${deg}°`);
    }
    if (grouped.arcCount > 0) {
      const arcTag =
        grouped.arcDegrees.length === 1 && grouped.arcDegrees[0] !== 90
          ? ` ${grouped.arcDegrees[0]}°`
          : '';
      angleParts.push(`${grouped.arcCount}×Arc${arcTag}`);
    }
    return angleParts.length > 0
      ? `${breakdown.elbowCount} (${angleParts.join(' · ')})`
      : `${breakdown.elbowCount}`;
  })();

  return (
    <div
      data-testid={`quantity-breakdown-${breakdown.measurementId}`}
      className="mt-1 space-y-1.5"
    >
      {/* Unboxed Tabular Summary Strip */}
      <div className="font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px]">
        {breakdown.straights.length > 0 && (
          <span className="font-semibold text-[#6EE7B7]">
            {t.quantitiesCatStraight}:{' '}
            <span dir="ltr">
              {breakdown.straightLengthMeters > 0
                ? `${breakdown.straightLengthMeters.toFixed(2)} ${mUnit}`
                : breakdown.straights.length}
            </span>
          </span>
        )}
        {breakdown.reducers.length > 0 && (
          <>
            {breakdown.straights.length > 0 && (
              <span className="text-[#334155]" aria-hidden="true">
                ·
              </span>
            )}
            <span className="font-semibold text-[#7DD3FC]">
              {t.quantitiesCatReducer}: <span dir="ltr">{breakdown.reducers.length}</span>
            </span>
          </>
        )}
        {breakdown.offsets.length > 0 && (
          <>
            <span className="text-[#334155]" aria-hidden="true">
              ·
            </span>
            <span className="font-semibold text-[#C4B5FD]">
              {t.quantitiesCatOffset}: <span dir="ltr">{breakdown.offsets.length}</span>
            </span>
          </>
        )}
        {breakdown.elbowCount > 0 && (
          <>
            <span className="text-[#334155]" aria-hidden="true">
              ·
            </span>
            <span className="font-semibold text-[#FCD34D]">
              {t.quantitiesCatElbow}: <span dir="ltr">{elbowSummary}</span>
            </span>
          </>
        )}
        {breakdown.otherCount > 0 && (
          <>
            <span className="text-[#334155]" aria-hidden="true">
              ·
            </span>
            <span className="font-semibold text-[#CBD5E1]">
              {t.quantitiesCatFittings}: <span dir="ltr">{breakdown.otherCount}</span>
            </span>
          </>
        )}
      </div>

      {/* Interactive Sub-Lines (Click to Jump on Drawing & Open Exact Editor Row) */}
      {!compact && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="divide-y divide-[#243040]/50 overflow-hidden rounded-md border border-[#243040]/80 bg-[#0B0F14]/70 text-[10.5px]"
        >
          {breakdown.straights.map((s) => (
            <button
              key={`st-${s.segmentIndex}`}
              type="button"
              title={t.quantitiesJumpSegmentTitle}
              onClick={() => onJumpToSegment?.(s.segmentIndex)}
              className="group flex min-h-[34px] w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-2.5 py-1 text-start transition-colors hover:bg-[#1B2430]/85 sm:min-h-[28px]"
            >
              <span className="text-[#CBD5E1]">
                <b className="font-mono-tabular text-[#6EE7B7]">{s.code}</b>{' '}
                <span className="text-[#475569]">·</span> {t.quantitiesCatStraight}{' '}
                <span dir="ltr" className="font-mono-tabular inline-block font-semibold text-[#F1F5F9]">
                  {s.sizeText}
                </span>
              </span>
              <span className="ms-auto flex shrink-0 items-center gap-1.5">
                <span dir="ltr" className="font-mono-tabular text-[#94A3B8]">
                  {s.lengthMeters > 0 ? `${s.lengthMeters.toFixed(2)} m` : '—'}
                  {s.giAreaSqM > 0 ? ` · ${s.giAreaSqM.toFixed(1)} m²` : ''}
                </span>
                <Crosshair
                  className="h-3 w-3 text-[#475569] transition-colors group-hover:text-[#00E5FF]"
                  aria-hidden="true"
                />
              </span>
            </button>
          ))}

          {breakdown.reducers.map((r, idx) => (
            <button
              key={`rd-${r.code}-${idx}`}
              type="button"
              title={t.quantitiesJumpPointTitle}
              onClick={() => {
                if (r.segmentIndex !== undefined) onJumpToSegment?.(r.segmentIndex);
                else if (r.vertexIndex !== undefined) onJumpToPoint?.(r.vertexIndex);
              }}
              className="group flex min-h-[34px] w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-2.5 py-1 text-start transition-colors hover:bg-[#1B2430]/85 sm:min-h-[28px]"
            >
              <span className="text-[#7DD3FC]">
                <b className="font-mono-tabular">{r.code}</b>{' '}
                <span className="text-[#475569]">·</span> {t.quantitiesCatReducer}{' '}
                <span dir="ltr" className="font-mono-tabular inline-block font-semibold text-[#E0F2FE]">
                  {r.fromSizeText} → {r.toSizeText}
                </span>
              </span>
              <span className="ms-auto flex shrink-0 items-center gap-1.5">
                <span className="font-mono-tabular text-[10px] text-[#94A3B8]">
                  {r.alignmentText}
                </span>
                <Crosshair
                  className="h-3 w-3 text-[#475569] transition-colors group-hover:text-[#00E5FF]"
                  aria-hidden="true"
                />
              </span>
            </button>
          ))}

          {breakdown.offsets.map((o, idx) => (
            <button
              key={`of-${o.code}-${idx}`}
              type="button"
              title={t.quantitiesJumpPointTitle}
              onClick={() => {
                if (o.segmentIndex !== undefined) onJumpToSegment?.(o.segmentIndex);
                else if (o.vertexIndex !== undefined) onJumpToPoint?.(o.vertexIndex);
              }}
              className="group flex min-h-[34px] w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-2.5 py-1 text-start transition-colors hover:bg-[#1B2430]/85 sm:min-h-[28px]"
            >
              <span className="text-[#C4B5FD]">
                <b className="font-mono-tabular">{o.code}</b>{' '}
                <span className="text-[#475569]">·</span> {t.quantitiesCatOffset}{' '}
                <span className="font-semibold">{o.directionText}</span>{' '}
                <span dir="ltr" className="font-mono-tabular inline-block text-[#EDE9FE]">
                  {o.depthText} (2×{o.angleDeg}°)
                </span>
              </span>
              <span className="ms-auto flex shrink-0 items-center gap-1.5">
                <span dir="ltr" className="font-mono-tabular text-[10px] text-[#94A3B8]">
                  {o.travelMeters > 0 ? `L ${o.travelMeters.toFixed(2)} m` : '—'}
                </span>
                <Crosshair
                  className="h-3 w-3 text-[#475569] transition-colors group-hover:text-[#00E5FF]"
                  aria-hidden="true"
                />
              </span>
            </button>
          ))}

          {[...breakdown.elbows, ...breakdown.otherFittings].map((f) => (
            <button
              key={`ft-${f.code}`}
              type="button"
              title={t.quantitiesJumpPointTitle}
              onClick={() => onJumpToPoint?.(f.vertexIndex)}
              className="group flex min-h-[34px] w-full flex-wrap items-center justify-between gap-x-2 gap-y-0.5 px-2.5 py-1 text-start transition-colors hover:bg-[#1B2430]/85 sm:min-h-[28px]"
            >
              <span className="text-[#FCD34D]">
                <b className="font-mono-tabular">{f.code}</b>{' '}
                <span className="text-[#475569]">·</span> {f.name}
              </span>
              <span className="ms-auto flex shrink-0 items-center gap-1.5">
                <span className="font-mono-tabular text-[10px] text-[#94A3B8]">
                  {f.info || (f.angleDeg !== undefined ? `${f.angleDeg}°` : '')}
                </span>
                <Crosshair
                  className="h-3 w-3 text-[#475569] transition-colors group-hover:text-[#00E5FF]"
                  aria-hidden="true"
                />
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

