import React from 'react';
import { Cpu } from 'lucide-react';
import { AppLanguage, EngineLoadProgress } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';

interface EngineProgressCardProps {
  language: AppLanguage;
  progress: EngineLoadProgress | null;
  fallbackText?: string;
  testId?: string;
  percentTestId?: string;
  compact?: boolean;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString('en-US');
}

export const EngineProgressCard: React.FC<EngineProgressCardProps> = ({
  language,
  progress,
  fallbackText,
  testId = 'engine-progress-card',
  percentTestId = 'engine-progress-percent',
  compact = false,
}) => {
  const t = TRANSLATIONS[language];
  const pct = Math.max(0, Math.min(100, Math.round(progress?.percent ?? 5)));
  const stageText = progress?.stage
    ? t.engineStages[progress.stage]
    : fallbackText || t.importingBlueprint;
  const m = progress?.metrics;

  const chips: string[] = [];
  if (m?.fileSizeBytes && m.fileSizeBytes > 0) {
    const mb = (m.fileSizeBytes / (1024 * 1024)).toFixed(m.fileSizeBytes >= 1024 * 1024 ? 1 : 2);
    chips.push(t.engineMetricFile(mb));
  }
  if (typeof m?.entityCount === 'number' && m.entityCount > 0) {
    chips.push(
      t.engineMetricEntities(
        formatCompactCount(m.entityCount),
        m.totalEntities ? formatCompactCount(m.totalEntities) : undefined
      )
    );
  }
  if (typeof m?.primitiveCount === 'number' && m.primitiveCount > 0) {
    chips.push(t.engineMetricVectors(formatCompactCount(m.primitiveCount)));
  }
  if (typeof m?.gpuVertexCount === 'number' && m.gpuVertexCount > 0) {
    chips.push(t.engineMetricGpuVerts(formatCompactCount(m.gpuVertexCount)));
  }
  if (typeof m?.snapSegmentCount === 'number' && m.snapSegmentCount > 0) {
    chips.push(t.engineMetricSnaps(formatCompactCount(m.snapSegmentCount)));
  }
  if (typeof m?.pageCount === 'number' && m.pageCount > 0) {
    chips.push(t.engineMetricPages(m.pageCount));
  }

  return (
    <div
      data-testid={testId}
      role="status"
      aria-live="polite"
      className={`w-full rounded-xl border border-[#00E5FF]/35 bg-[#131A22]/95 shadow-2xl backdrop-blur-sm ${
        compact ? 'p-4' : 'p-5'
      }`}
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#00E5FF]/30 bg-[#00E5FF]/12 text-[#00E5FF]">
            <Cpu className="h-4 w-4 animate-pulse" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#94A3B8]">
              {t.engineProgressTitle}
            </div>
            <div className="truncate text-sm font-semibold text-[#F1F5F9]">
              {stageText}
            </div>
          </div>
        </div>

        <span
          data-testid={percentTestId}
          dir="ltr"
          className="font-mono-tabular shrink-0 text-lg font-bold text-[#00E5FF]"
        >
          {pct}%
        </span>
      </div>

      {/* Deterministic smooth progress track */}
      <div className="h-2 w-full overflow-hidden rounded-full bg-[#0B0F14] ring-1 ring-[#243040]">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#00E5FF] to-[#34D399] transition-[width] duration-150 ease-out"
          style={{ width: `${pct}%` }}
        />
      </div>

      {/* Live CAD / Document Engine telemetry chips (shown only while loading) */}
      {chips.length > 0 && (
        <div className="font-mono-tabular mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-[#CBD5E1]">
          {chips.map((chip, idx) => (
            <React.Fragment key={chip}>
              {idx > 0 && (
                <span className="text-[#475569]" aria-hidden="true">
                  ·
                </span>
              )}
              <bdi dir="ltr">{chip}</bdi>
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
};
