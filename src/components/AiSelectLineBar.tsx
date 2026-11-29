import React, { useEffect } from 'react';
import {
  ChevronRight,
  Crosshair,
  GitBranch,
  Info,
  ListPlus,
  Loader2,
  ScanLine,
  Sparkles,
  X,
} from 'lucide-react';
import {
  AiRecognizedShapeItem,
  AiSelectLineResult,
  AppLanguage,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';

interface AiSelectLineBarProps {
  isOpen: boolean;
  language: AppLanguage;
  prompt: string;
  isTapMode: boolean;
  isTraceMode: boolean;
  isRunning: boolean;
  isScanningView?: boolean;
  scannedShapes?: AiRecognizedShapeItem[];
  scannedSummary?: string | null;
  error: string | null;
  result: AiSelectLineResult | null;
  onChangePrompt: (value: string) => void;
  onToggleTapMode: () => void;
  onToggleTraceMode: () => void;
  onRunPrompt: () => void;
  onScanView?: () => void;
  onInspectScannedShape?: (shape: AiRecognizedShapeItem) => void;
  onAddAllScannedShapes?: () => void;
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
  isScanningView = false,
  scannedShapes = [],
  scannedSummary = null,
  error,
  result,
  onChangePrompt,
  onToggleTapMode,
  onToggleTraceMode,
  onRunPrompt,
  onScanView,
  onInspectScannedShape,
  onAddAllScannedShapes,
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
  const showSpinner = isRunning || isVerifyingTrace || isScanningView;
  const gapCount = result?.bridgedGaps?.length ?? 0;

  return (
    <div
      data-testid="ai-select-line-bar"
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-2 left-1/2 z-30 w-[calc(100%-1rem)] max-w-2xl -translate-x-1/2 rounded-xl border border-[#A78BFA]/55 bg-[#131A22]/96 p-2.5 shadow-2xl backdrop-blur-sm sm:top-4 sm:w-[calc(100%-1.5rem)]"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!isRunning) onRunPrompt();
        }}
        className="flex flex-wrap items-center gap-1.5 sm:flex-nowrap"
      >
        <div className="flex min-w-0 flex-1 basis-[calc(100%-3rem)] items-center gap-1.5 sm:basis-auto">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#A78BFA]/15 text-[#A78BFA] sm:h-8 sm:w-8">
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
            className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#A78BFA] sm:min-h-[34px]"
          />
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label={t.cancel}
          className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:order-last sm:min-h-[34px] sm:min-w-[34px]"
        >
          <X className="h-4 w-4" />
        </button>

        <button
          type="button"
          data-testid="ai-trace-path-mode-btn"
          aria-pressed={isTraceMode}
          onClick={onToggleTraceMode}
          title={t.aiTracePathHint}
          className={`flex min-h-[40px] flex-1 shrink-0 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[34px] sm:flex-none ${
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
          className={`flex min-h-[40px] shrink-0 items-center justify-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[34px] sm:px-2 ${
            isTapMode
              ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
              : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#A78BFA]/60'
          }`}
        >
          <Crosshair className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="hidden md:inline">{t.aiSelectTapAreaBtn}</span>
        </button>

        {onScanView && (
          <button
            type="button"
            data-testid="ai-scan-view-btn"
            disabled={isScanningView || isRunning}
            onClick={onScanView}
            className="flex min-h-[40px] flex-1 shrink-0 items-center justify-center gap-1 rounded-lg border border-[#38BDF8]/55 bg-[#38BDF8]/15 px-2.5 text-xs font-semibold text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/25 disabled:opacity-45 whitespace-nowrap sm:min-h-[34px] sm:flex-none"
          >
            <ScanLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{isScanningView ? t.aiScanViewRunning : t.aiScanViewBtn}</span>
          </button>
        )}

        <button
          type="submit"
          data-testid="ai-select-run-btn"
          disabled={isRunning || isScanningView || !prompt.trim()}
          className="flex min-h-[40px] shrink-0 items-center justify-center rounded-lg bg-[#A78BFA] px-3.5 text-xs font-bold text-[#0B0F14] transition-colors hover:bg-[#C4B5FD] disabled:opacity-40 whitespace-nowrap sm:min-h-[34px] sm:px-3"
        >
          {t.aiSelectRunBtn}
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

      {scannedShapes.length > 0 && (
        <div
          data-testid="ai-scanned-shapes-strip"
          className="mt-2 space-y-1.5 border-t border-[#243040] pt-2 text-[11px]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#38BDF8]">
              {t.aiScanViewMatches(scannedShapes.length)}
              {scannedSummary ? ` · ${scannedSummary}` : ''}
            </span>
            {onAddAllScannedShapes && (
              <button
                type="button"
                data-testid="ai-add-all-shapes-btn"
                onClick={onAddAllScannedShapes}
                className="flex items-center gap-1 rounded-md bg-[#34D399] px-2 py-0.5 text-[11px] font-bold text-[#0B0F14] hover:bg-[#6EE7B7]"
              >
                <ListPlus className="h-3 w-3" aria-hidden="true" />
                <span>{t.aiAddAllShapesBtn}</span>
              </button>
            )}
          </div>
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {scannedShapes.map((shape) => (
              <button
                key={shape.id}
                type="button"
                data-testid={`ai-scanned-shape-${shape.id}`}
                onClick={() => onInspectScannedShape?.(shape)}
                className="flex shrink-0 items-center gap-1 rounded-md border border-[#243040] bg-[#0B0F14] px-2 py-1 text-[11px] text-[#E2E8F0] hover:border-[#38BDF8] hover:text-[#38BDF8]"
              >
                <span className="font-semibold">{shape.label}</span>
                {shape.snappedToCad && (
                  <span className="rounded bg-[#34D399]/15 px-1 text-[9px] font-bold text-[#34D399]">
                    CAD
                  </span>
                )}
              </button>
            ))}
          </div>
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

