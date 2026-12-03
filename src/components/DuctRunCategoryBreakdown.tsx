import React from 'react';
import { AppLanguage } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { DuctRunBreakdown } from '../utils/quantitiesBreakdown';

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

  return (
    <div
      data-testid={`quantity-breakdown-${breakdown.measurementId}`}
      onClick={(e) => e.stopPropagation()}
      className="mt-1.5 space-y-1.5"
    >
      {/* Categorized Count & Length Pills */}
      <div className="font-mono-tabular flex flex-wrap items-center gap-1 text-[10px]">
        {breakdown.straights.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded border border-[#10B981]/35 bg-[#10B981]/10 px-1.5 py-0.5 font-semibold text-[#6EE7B7]">
            <span>{t.quantitiesCatStraight}:</span>
            <span>
              {breakdown.straightLengthMeters > 0 ? (
                <>
                  <span dir="ltr">{breakdown.straightLengthMeters.toFixed(2)}</span> {mUnit}
                </>
              ) : (
                <span dir="ltr">{breakdown.straights.length}</span>
              )}
            </span>
          </span>
        )}
        {breakdown.reducers.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-1.5 py-0.5 font-semibold text-[#7DD3FC]">
            <span>{t.quantitiesCatReducer}:</span>
            <span dir="ltr">{breakdown.reducers.length}</span>
          </span>
        )}
        {breakdown.offsets.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded border border-[#A78BFA]/40 bg-[#A78BFA]/12 px-1.5 py-0.5 font-semibold text-[#C4B5FD]">
            <span>{t.quantitiesCatOffset}:</span>
            <span dir="ltr">{breakdown.offsets.length}</span>
          </span>
        )}
        {breakdown.elbowCount > 0 && (() => {
          const degCounts = { d90: 0, d60: 0, d45: 0, d40: 0, d30: 0, arc: 0 };
          for (const el of breakdown.elbows) {
            const roundedDeg = el.angleDeg !== undefined ? Math.round(el.angleDeg) : undefined;
            if (roundedDeg !== undefined && roundedDeg >= 38 && roundedDeg <= 42) {
              degCounts.d40++;
            } else if (el.fittingType === 'ELBOW_30') degCounts.d30++;
            else if (el.fittingType === 'ELBOW_45') degCounts.d45++;
            else if (el.fittingType === 'ELBOW_60') degCounts.d60++;
            else if (el.fittingType === 'ELBOW_ARC') degCounts.arc++;
            else degCounts.d90++;
          }
          const angleParts: string[] = [];
          if (degCounts.d90 > 0) angleParts.push(`${degCounts.d90}×90°`);
          if (degCounts.d60 > 0) angleParts.push(`${degCounts.d60}×60°`);
          if (degCounts.d45 > 0) angleParts.push(`${degCounts.d45}×45°`);
          if (degCounts.d40 > 0) angleParts.push(`${degCounts.d40}×40°`);
          if (degCounts.d30 > 0) angleParts.push(`${degCounts.d30}×30°`);
          if (degCounts.arc > 0) angleParts.push(`${degCounts.arc}×Arc`);
          return (
            <span className="inline-flex items-center gap-1 rounded border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-1.5 py-0.5 font-semibold text-[#FCD34D]">
              <span>{t.quantitiesCatElbow}:</span>
              <span dir="ltr">
                {breakdown.elbowCount}
                {angleParts.length > 0 ? ` (${angleParts.join(' · ')})` : ''}
              </span>
            </span>
          );
        })()}
        {breakdown.otherCount > 0 && (
          <span className="inline-flex items-center gap-1 rounded border border-[#334155] bg-[#1E293B]/70 px-1.5 py-0.5 font-semibold text-[#CBD5E1]">
            <span>{t.quantitiesCatFittings}:</span>
            <span dir="ltr">{breakdown.otherCount}</span>
          </span>
        )}
      </div>

      {/* Structured Readable Sub-Lines (Click any row to edit that exact segment or point) */}
      {!compact && (
        <div className="space-y-0.5 rounded-md border border-[#243040]/80 bg-[#0B0F14]/65 px-2 py-1.5 text-[10.5px]">
          {breakdown.straights.map((s) => (
            <button
              key={`st-${s.segmentIndex}`}
              type="button"
              onClick={() => onJumpToSegment?.(s.segmentIndex)}
              className="flex w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded px-1.5 py-0.5 text-start transition-colors hover:bg-[#1B2430]/80"
            >
              <span className="text-[#CBD5E1]">
                <b className="font-mono-tabular text-[#6EE7B7]">{s.code}</b> ·{' '}
                {t.quantitiesCatStraight}{' '}
                <span dir="ltr" className="font-mono-tabular inline-block font-semibold text-[#F1F5F9]">
                  {s.sizeText}
                </span>
              </span>
              <span dir="ltr" className="font-mono-tabular ms-auto shrink-0 text-[#94A3B8]">
                {s.lengthMeters > 0 ? `${s.lengthMeters.toFixed(2)} m` : '—'}
                {s.giAreaSqM > 0 ? ` · ${s.giAreaSqM.toFixed(1)} m²` : ''}
              </span>
            </button>
          ))}

          {breakdown.reducers.map((r, idx) => (
            <button
              key={`rd-${r.code}-${idx}`}
              type="button"
              onClick={() => {
                if (r.segmentIndex !== undefined) onJumpToSegment?.(r.segmentIndex);
                else if (r.vertexIndex !== undefined) onJumpToPoint?.(r.vertexIndex);
              }}
              className="flex w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded px-1.5 py-0.5 text-start transition-colors hover:bg-[#1B2430]/80"
            >
              <span className="text-[#7DD3FC]">
                <b className="font-mono-tabular">{r.code}</b> · {t.quantitiesCatReducer}{' '}
                <span dir="ltr" className="font-mono-tabular inline-block font-semibold text-[#E0F2FE]">
                  {r.fromSizeText} → {r.toSizeText}
                </span>
              </span>
              <span className="font-mono-tabular ms-auto shrink-0 text-[10px] text-[#94A3B8]">
                {r.alignmentText}
              </span>
            </button>
          ))}

          {breakdown.offsets.map((o, idx) => (
            <button
              key={`of-${o.code}-${idx}`}
              type="button"
              onClick={() => {
                if (o.segmentIndex !== undefined) onJumpToSegment?.(o.segmentIndex);
                else if (o.vertexIndex !== undefined) onJumpToPoint?.(o.vertexIndex);
              }}
              className="flex w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded px-1.5 py-0.5 text-start transition-colors hover:bg-[#1B2430]/80"
            >
              <span className="text-[#C4B5FD]">
                <b className="font-mono-tabular">{o.code}</b> · {t.quantitiesCatOffset}{' '}
                <span className="font-semibold">{o.directionText}</span>{' '}
                <span dir="ltr" className="font-mono-tabular inline-block text-[#EDE9FE]">
                  {o.depthText} (2×{o.angleDeg}°)
                </span>
              </span>
              <span dir="ltr" className="font-mono-tabular ms-auto shrink-0 text-[10px] text-[#94A3B8]">
                {o.travelMeters > 0 ? `L ${o.travelMeters.toFixed(2)} m` : '—'}
              </span>
            </button>
          ))}

          {[...breakdown.elbows, ...breakdown.otherFittings].map((f) => (
            <button
              key={`ft-${f.code}`}
              type="button"
              onClick={() => onJumpToPoint?.(f.vertexIndex)}
              className="flex w-full flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 rounded px-1.5 py-0.5 text-start transition-colors hover:bg-[#1B2430]/80"
            >
              <span className="text-[#FCD34D]">
                <b className="font-mono-tabular">{f.code}</b> · {f.name}
              </span>
              <span className="font-mono-tabular ms-auto shrink-0 text-[10px] text-[#94A3B8]">
                {f.info || (f.angleDeg !== undefined ? `${f.angleDeg}°` : '')}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
