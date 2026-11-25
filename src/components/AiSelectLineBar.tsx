import React, { useEffect } from 'react';
import {
  ChevronRight,
  Crosshair,
  GitBranch,
  Info,
  Loader2,
  Sparkles,
  X,
} from 'lucide-react';
import { AiSelectLineResult, AppLanguage } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';

interface AiSelectLineBarProps {
  isOpen: boolean;
  language: AppLanguage;
  prompt: string;
  isTapMode: boolean;
  isTraceMode: boolean;
  isRunning: boolean;
  error: string | null;
  result: AiSelectLineResult | null;
  onChangePrompt: (value: string) => void;
  onToggleTapMode: () => void;
  onToggleTraceMode: () => void;
  onRunPrompt: () => void;
  onNextAlternative: () => void;
  onInspectResult: () => void;
  onClose: () => void;
}

export const AiSelectLineBar: React.FC<AiSelectLineBarProps> = ({
  isOpen,
  language,
  prompt,
  isTapMode,
  isTraceMode,
  isRunning,
  error,
  result,
  onChangePrompt,
  onToggleTapMode,
  onToggleTraceMode,
  onRunPrompt,
  onNextAlternative,
  onInspectResult,
  onClose,
}) => {
  const t = TRANSLATIONS[language];

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isVerifyingTrace = Boolean(result?.traceVerifying);
  const showSpinner = isRunning || isVerifyingTrace;
  const gapCount = result?.bridgedGaps?.length ?? 0;

  return (
    <div
      data-testid="ai-select-line-bar"
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-3 left-1/2 z-30 w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 rounded-xl border border-[#A78BFA]/55 bg-[#131A22]/96 p-2.5 shadow-2xl backdrop-blur-sm sm:top-4"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!isRunning) onRunPrompt();
        }}
        className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap"
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#A78BFA]/15 text-[#A78BFA]">
          {showSpinner ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          )}
        </div>

        <input
          type="text"
          data-testid="ai-select-prompt-input"
          value={prompt}
          onChange={(e) => onChangePrompt(e.target.value)}
          placeholder={t.aiSelectPromptPlaceholder}
          aria-label={t.aiSelectPromptPlaceholder}
          className="min-h-[40px] min-w-[140px] flex-1 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#A78BFA] sm:min-h-[34px]"
        />

        <button
          type="button"
          data-testid="ai-trace-path-mode-btn"
          aria-pressed={isTraceMode}
          onClick={onToggleTraceMode}
          title={t.aiTracePathHint}
          className={`flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[34px] ${
            isTraceMode
              ? 'border-[#34D399] bg-[#34D399]/20 text-[#34D399]'
              : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#34D399]/60 hover:text-[#34D399]'
          }`}
        >
          <GitBranch className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.aiTracePathBtn}</span>
        </button>

        <button
          type="button"
          data-testid="ai-select-tap-mode-btn"
          aria-pressed={isTapMode}
          onClick={onToggleTapMode}
          title={t.aiSelectTapAreaHint}
          className={`flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[34px] ${
            isTapMode
              ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
              : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#A78BFA]/60'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">{t.aiSelectTapAreaBtn}</span>
        </button>

        <button
          type="submit"
          data-testid="ai-select-run-btn"
          disabled={isRunning || !prompt.trim()}
          className="flex min-h-[40px] shrink-0 items-center justify-center rounded-lg bg-[#A78BFA] px-3 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#C4B5FD] disabled:opacity-40 whitespace-nowrap sm:min-h-[34px]"
        >
          {t.aiSelectRunBtn}
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label={t.cancel}
          className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-[34px] sm:min-w-[34px]"
        >
          <X className="h-4 w-4" />
        </button>
      </form>

      {isTraceMode && !isRunning && (
        <div
          data-testid="ai-trace-mode-hint"
          className="mt-1.5 text-[11px] font-medium text-[#34D399]"
        >
          {t.aiTracePathHint}
        </div>
      )}

      {isTapMode && !isTraceMode && !isRunning && (
        <div className="mt-1.5 text-[11px] font-medium text-[#00E5FF]">
          {t.aiSelectTapAreaHint}
        </div>
      )}

      {error && (
        <div
          data-testid="ai-select-error"
          className="mt-1.5 rounded-lg border border-[#FB7185]/45 bg-[#FB7185]/10 px-2.5 py-1.5 text-[11px] text-[#FB7185]"
        >
          {error}
        </div>
      )}

      {result && (
        <div
          data-testid="ai-select-result-summary"
          className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#243040] pt-2 text-[11px]"
        >
          <div className="min-w-0 flex-1 text-[#E2E8F0]">
            <span className="font-semibold text-[#A78BFA]">
              {t.shapeKinds[result.sourceKind]}
            </span>
            <span className="font-mono-tabular mx-1.5 text-[#94A3B8]">
              · {t.aiSelectConfidence(Math.round(result.confidence * 100))}
            </span>
            {result.isTraceResult && (
              <span
                className={`mx-1 font-medium ${
                  result.traceVerifying
                    ? 'text-[#00E5FF]'
                    : result.traceVerified
                      ? 'text-[#34D399]'
                      : 'text-[#94A3B8]'
                }`}
              >
                ·{' '}
                {result.traceVerifying
                  ? t.aiTraceVerifying
                  : result.traceVerified
                    ? t.aiTraceVerified
                    : t.aiTraceLocalOnly}
              </span>
            )}
            {gapCount > 0 && (
              <span className="font-mono-tabular mx-1 text-[#F59E0B]">
                · {t.shapeBridgedGaps(gapCount)}
              </span>
            )}
            {result.reason && (
              <span className="text-[#CBD5E1]"> — {result.reason}</span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {result.alternatives.length > 0 && (
              <button
                type="button"
                data-testid="ai-select-next-alt-btn"
                onClick={onNextAlternative}
                className="flex min-h-[34px] items-center gap-0.5 rounded-md border border-[#243040] bg-[#0B0F14] px-2 text-[11px] font-semibold text-[#CBD5E1] hover:border-[#A78BFA]/60 hover:text-[#A78BFA] whitespace-nowrap sm:min-h-[26px]"
              >
                <span>{t.aiSelectNextAltBtn}</span>
                <ChevronRight className="h-3 w-3" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              data-testid="ai-select-inspect-btn"
              onClick={onInspectResult}
              className="flex min-h-[34px] items-center gap-1 rounded-md border border-[#00E5FF]/50 bg-[#00E5FF]/15 px-2 text-[11px] font-semibold text-[#00E5FF] hover:bg-[#00E5FF]/25 whitespace-nowrap sm:min-h-[26px]"
            >
              <Info className="h-3 w-3" aria-hidden="true" />
              <span>{t.shapeInfoBtn}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
