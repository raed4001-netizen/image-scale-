import React from 'react';
import { Lock, Unlock } from 'lucide-react';
import {
  AppLanguage,
  ClearanceLaserMode,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  ClearanceProbeResult,
  LockedClearanceSource,
} from '../utils/clearanceMeasureEngine';

interface ClearanceHudBarProps {
  language: AppLanguage;
  mode: ClearanceLaserMode;
  crossDir: 'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W';
  probe: ClearanceProbeResult | null;
  lockedSource: LockedClearanceSource | null;
  onChangeMode: (next: ClearanceLaserMode) => void;
  onChangeCrossDir: (dir: 'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W') => void;
  onUnlockSource: () => void;
}

export const ClearanceHudBar: React.FC<ClearanceHudBarProps> = ({
  language,
  mode,
  crossDir,
  probe,
  lockedSource,
  onChangeMode,
  onChangeCrossDir,
  onUnlockSource,
}) => {
  const t = TRANSLATIONS[language];
  const primary = probe?.primarySpan ?? null;

  const formattedSplit = primary?.formattedText
    ? (() => {
        const idx = primary.formattedText.lastIndexOf(' ');
        if (idx > 0) {
          return {
            num: primary.formattedText.slice(0, idx),
            unit: primary.formattedText.slice(idx + 1),
          };
        }
        return { num: primary.formattedText, unit: '' };
      })()
    : null;

  const sourceSurfaceText = primary
    ? t.clearanceSurfaceNames[primary.sourceKind]
    : null;
  const targetSurfaceText = primary
    ? t.clearanceSurfaceNames[primary.targetKind]
    : null;

  return (
    <div
      data-testid="clearance-hud-bar"
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-2 inset-x-2 z-30 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[#243040] bg-[#131A22]/[0.98] px-2 py-1.5 text-xs shadow-2xl sm:top-3 sm:inset-x-auto sm:start-3 sm:max-w-[calc(100%-360px)] sm:flex-nowrap sm:gap-2 sm:bg-[#131A22]/96 sm:px-2.5 sm:backdrop-blur-sm"
    >
      {/* Mode Segmented Control */}
      <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
        {(
          [
            { id: 'AUTO_PAIR', label: t.clearanceModeAuto },
            { id: 'FOUR_WAY_CROSS', label: t.clearanceModeCross },
            { id: 'PICK_SOURCE', label: t.clearanceModePick },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            data-testid={`clearance-mode-${m.id.toLowerCase()}`}
            aria-pressed={mode === m.id}
            onClick={() => onChangeMode(m.id)}
            className={`min-h-[42px] rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 sm:min-h-[28px] sm:px-2.5 ${
              mode === m.id
                ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Optional 4-Way Axis Selector */}
      {mode === 'FOUR_WAY_CROSS' && (
        <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
          {(['AUTO_SHORTEST', 'N', 'S', 'E', 'W'] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              data-testid={`clearance-cross-dir-${dir.toLowerCase()}`}
              aria-pressed={crossDir === dir}
              onClick={() => onChangeCrossDir(dir)}
              className={`min-h-[40px] min-w-[36px] rounded px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums transition-colors whitespace-nowrap sm:min-h-[26px] sm:min-w-0 ${
                crossDir === dir
                  ? 'bg-[#1B2430] font-semibold text-[#34D399]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {t.clearanceAxisDirLabels[dir]}
            </button>
          ))}
        </div>
      )}

      {/* Locked Reference Context for PICK_SOURCE */}
      {mode === 'PICK_SOURCE' && (
        <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
          {lockedSource ? (
            <>
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#34D399]" aria-hidden="true" />
              <span className="max-w-[140px] truncate font-medium text-[#E2E8F0]">
                {lockedSource.label || t.clearanceSurfaceNames[lockedSource.kind]}
              </span>
              <button
                type="button"
                data-testid="clearance-unlock-btn"
                onClick={onUnlockSource}
                className="flex min-h-[38px] shrink-0 items-center gap-1 rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-0.5 text-[11px] font-medium text-[#94A3B8] transition-colors hover:border-[#00E5FF]/60 hover:text-[#F1F5F9] sm:min-h-[28px] sm:px-2 sm:text-[10.5px]"
              >
                <Unlock className="h-3 w-3" aria-hidden="true" />
                <span>{t.clearanceUnlockBtn}</span>
              </button>
            </>
          ) : (
            <span className="truncate text-[#94A3B8]">{t.clearancePickPrompt}</span>
          )}
        </div>
      )}

      {/* Live Calibrated Readout (Tabular Monospace, Unboxed Metadata) */}
      <div
        className={`min-w-0 items-center gap-2 whitespace-nowrap sm:flex sm:border-s sm:border-[#243040] sm:ps-2.5 ${
          formattedSplit ? 'flex border-s border-[#243040] ps-2' : 'hidden'
        }`}
      >
        {formattedSplit ? (
          <>
            <div className="flex items-baseline font-mono tabular-nums" dir="ltr">
              <span
                data-testid="clearance-live-value"
                className="text-sm font-semibold text-[#00E5FF]"
              >
                {formattedSplit.num}
              </span>
              {formattedSplit.unit && (
                <span className="ms-1 text-[10px] font-medium uppercase text-[#94A3B8]">
                  {formattedSplit.unit}
                </span>
              )}
            </div>
            {sourceSurfaceText && targetSurfaceText && (
              <div className="hidden items-center gap-1.5 text-[11px] text-[#94A3B8] md:flex">
                <span className={primary?.sourceKind === 'DUCT_OUTER' ? 'text-[#34D399]' : undefined}>
                  {sourceSurfaceText}
                </span>
                <span aria-hidden="true">·</span>
                <span className={primary?.targetKind === 'CAD_WALL' ? 'text-[#F59E0B]' : undefined}>
                  {targetSurfaceText}
                </span>
              </div>
            )}
          </>
        ) : (
          <span className="text-[11px] text-[#64748B]">
            {mode === 'PICK_SOURCE' && lockedSource
              ? t.clearancePickTargetHint
              : t.clearanceNoTargetHint}
          </span>
        )}
      </div>
    </div>
  );
};
