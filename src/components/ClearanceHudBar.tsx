import React, { useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, SlidersHorizontal, Unlock, XCircle } from 'lucide-react';
import {
  AppLanguage,
  ClearanceLaserMode,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  CLEARANCE_PRESET_LIMITS_MM,
  ClearanceProbeResult,
  DEFAULT_MIN_CLEARANCE_MM,
  LockedClearanceSource,
  evaluateClearanceStatus,
  getClearanceStatusStyle,
  normalizeMinClearanceMm,
} from '../utils/clearanceMeasureEngine';
import {
  CursorHoverStore,
  useCursorHoverSelector,
} from '../features/canvasViewport/cursorHoverStore';

interface ClearanceHudBarProps {
  language: AppLanguage;
  mode: ClearanceLaserMode;
  crossDir: 'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W';
  minClearanceMm?: number;
  probe: ClearanceProbeResult | null;
  cursorHoverStore?: CursorHoverStore;
  lockedSource: LockedClearanceSource | null;
  onChangeMode: (next: ClearanceLaserMode) => void;
  onChangeCrossDir: (dir: 'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W') => void;
  onChangeMinClearanceMm?: (nextMm: number) => void;
  onUnlockSource: () => void;
}

interface ClearanceLiveReadoutProps {
  language: AppLanguage;
  mode: ClearanceLaserMode;
  safeLimitMm: number;
  probe: ClearanceProbeResult | null;
  cursorHoverStore?: CursorHoverStore;
  lockedSource: LockedClearanceSource | null;
}

const ClearanceLiveReadout: React.FC<ClearanceLiveReadoutProps> = React.memo(
  ({ language, mode, safeLimitMm, probe, cursorHoverStore, lockedSource }) => {
    const t = TRANSLATIONS[language];
    const storeProbe = useCursorHoverSelector(
      cursorHoverStore,
      (s) => s.clearanceProbe,
      Object.is
    );
    const activeProbe = cursorHoverStore ? (storeProbe ?? probe) : probe;
    const primary = activeProbe?.primarySpan ?? null;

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

    const evalResult = primary
      ? evaluateClearanceStatus(primary.trueGapMm, safeLimitMm)
      : null;
    const statusStyle = evalResult ? getClearanceStatusStyle(evalResult.status) : null;

    const statusLabelText =
      evalResult?.status === 'PASS'
        ? t.clearancePassLabel
        : evalResult?.status === 'WARN'
          ? t.clearanceWarnLabel
          : evalResult?.status === 'CLASH'
            ? t.clearanceClashLabel
            : null;

    const deltaLabel =
      evalResult?.status === 'CLASH' && evalResult.deficitMm !== undefined
        ? t.clearanceDeficitText(`${Math.round(evalResult.deficitMm)} mm`)
        : evalResult &&
            (evalResult.status === 'PASS' || evalResult.status === 'WARN') &&
            evalResult.marginMm !== undefined
          ? t.clearanceMarginText(`${Math.round(evalResult.marginMm)} mm`)
          : null;

    const sourceSurfaceText = primary
      ? t.clearanceSurfaceNames[primary.sourceKind]
      : null;
    const targetSurfaceText = primary
      ? t.clearanceSurfaceNames[primary.targetKind]
      : null;

    return (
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
                className={`text-sm font-semibold ${statusStyle ? statusStyle.text : 'text-[#00E5FF]'}`}
              >
                {formattedSplit.num}
              </span>
              {formattedSplit.unit && (
                <span className="ms-1 text-[10px] font-medium uppercase text-[#94A3B8]">
                  {formattedSplit.unit}
                </span>
              )}
            </div>

            {statusLabelText && evalResult && statusStyle && evalResult.status !== 'UNRATED' && (
              <span
                data-testid="clearance-live-status-badge"
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-bold ${statusStyle.bg} ${statusStyle.border} ${statusStyle.text}`}
              >
                {evalResult.status === 'PASS' && (
                  <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                {evalResult.status === 'WARN' && (
                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                {evalResult.status === 'CLASH' && (
                  <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                <span>{statusLabelText}</span>
                {deltaLabel && (
                  <span dir="ltr" className="font-mono-tabular opacity-90">
                    · {deltaLabel}
                  </span>
                )}
              </span>
            )}

            {sourceSurfaceText && targetSurfaceText && (
              <div className="hidden items-center gap-1.5 text-[11px] text-[#94A3B8] lg:flex">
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
    );
  }
);

const ClearanceHudBarInner: React.FC<ClearanceHudBarProps> = ({
  language,
  mode,
  crossDir,
  minClearanceMm = DEFAULT_MIN_CLEARANCE_MM,
  probe,
  cursorHoverStore,
  lockedSource,
  onChangeMode,
  onChangeCrossDir,
  onChangeMinClearanceMm,
  onUnlockSource,
}) => {
  const t = TRANSLATIONS[language];
  const [limitMenuOpen, setLimitMenuOpen] = useState(false);
  const safeLimitMm = normalizeMinClearanceMm(minClearanceMm);

  return (
    <div
      data-testid="clearance-hud-bar"
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-2 inset-x-2 z-30 flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[#243040] bg-[#131A22]/[0.98] px-2 py-1.5 text-xs shadow-2xl sm:top-3 sm:inset-x-auto sm:start-3 sm:max-w-[calc(100%-260px)] sm:flex-nowrap sm:gap-2 sm:bg-[#131A22]/96 sm:px-2.5 sm:backdrop-blur-sm"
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
            className={`min-h-[44px] rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 sm:min-h-[30px] sm:px-2.5 ${
              mode === m.id
                ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Min Clearance Limit Control */}
      {onChangeMinClearanceMm && (
        <div className="relative shrink-0">
          <button
            type="button"
            data-testid="clearance-limit-toggle-btn"
            aria-expanded={limitMenuOpen}
            onClick={() => setLimitMenuOpen((v) => !v)}
            className="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-[11px] font-semibold text-[#CBD5E1] transition-colors hover:border-[#00E5FF]/60 hover:text-[#00E5FF] whitespace-nowrap sm:min-h-[30px] sm:px-2"
          >
            <SlidersHorizontal className="h-3 w-3 shrink-0 text-[#00E5FF]" aria-hidden="true" />
            <span>{t.minClearanceLabel}:</span>
            <span dir="ltr" className="font-mono-tabular font-bold text-[#00E5FF]">
              {safeLimitMm} mm
            </span>
          </button>

          {limitMenuOpen && (
            <div
              data-testid="clearance-limit-popover"
              className="absolute start-0 top-full z-40 mt-1.5 w-60 rounded-xl border border-[#243040] bg-[#131A22] p-2.5 shadow-2xl"
            >
              <div className="mb-2 flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#F1F5F9]">
                  {t.minClearanceLabel} (mm)
                </span>
                <input
                  type="number"
                  inputMode="numeric"
                  min="10"
                  max="2000"
                  step="5"
                  data-testid="clearance-limit-input"
                  value={safeLimitMm}
                  onChange={(e) => {
                    const nextVal = Number(e.target.value);
                    if (Number.isFinite(nextVal) && nextVal > 0) {
                      onChangeMinClearanceMm(normalizeMinClearanceMm(nextVal));
                    }
                  }}
                  className="font-mono-tabular min-h-[36px] w-20 rounded border border-[#243040] bg-[#0B0F14] px-2 text-end text-xs font-bold text-[#00E5FF] outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div className="grid grid-cols-4 gap-1" dir="ltr">
                {CLEARANCE_PRESET_LIMITS_MM.map((preset) => {
                  const active = Math.abs(safeLimitMm - preset) < 0.5;
                  return (
                    <button
                      key={preset}
                      type="button"
                      data-testid={`clearance-limit-preset-${preset}`}
                      onClick={() => {
                        onChangeMinClearanceMm(preset);
                        setLimitMenuOpen(false);
                      }}
                      className={`font-mono-tabular min-h-[38px] rounded border text-[11px] font-bold transition-colors ${
                        active
                          ? 'border-[#00E5FF] bg-[#00E5FF] text-[#0B0F14]'
                          : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#00E5FF]/60'
                      }`}
                    >
                      {preset}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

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
              className={`min-h-[44px] min-w-[38px] rounded px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums transition-colors whitespace-nowrap sm:min-h-[28px] sm:min-w-0 ${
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
                className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-0.5 text-[11px] font-medium text-[#94A3B8] transition-colors hover:border-[#00E5FF]/60 hover:text-[#F1F5F9] sm:min-h-[30px] sm:px-2 sm:text-[10.5px]"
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

      {/* Live Calibrated Readout + Pass/Warn/Clash Verdict */}
      <ClearanceLiveReadout
        language={language}
        mode={mode}
        safeLimitMm={safeLimitMm}
        probe={probe}
        cursorHoverStore={cursorHoverStore}
        lockedSource={lockedSource}
      />
    </div>
  );
};

export const ClearanceHudBar = React.memo(ClearanceHudBarInner);
