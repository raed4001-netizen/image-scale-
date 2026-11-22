import React, { useEffect } from 'react';
import { Check, FileText, Plus, Ruler, Sparkles, X } from 'lucide-react';
import {
  AiBlueprintAnalysis,
  AiDetectedDimension,
  AiSuggestedScale,
  AppLanguage,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatNumeric } from '../utils/geometry';

interface AiScanPanelProps {
  isOpen: boolean;
  isScanning: boolean;
  error: string | null;
  localMatches: AiSuggestedScale[];
  analysis: AiBlueprintAnalysis | null;
  language: AppLanguage;
  onApplyScale: (scale: AiSuggestedScale) => void;
  onAddDimension: (dim: AiDetectedDimension) => void;
  onAddAllDimensions: (dims: AiDetectedDimension[]) => void;
  onClose: () => void;
}

export const AiScanPanel: React.FC<AiScanPanelProps> = ({
  isOpen,
  isScanning,
  error,
  localMatches,
  analysis,
  language,
  onApplyScale,
  onAddDimension,
  onAddAllDimensions,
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

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        className="fixed inset-0 z-30 bg-black/55 backdrop-blur-[1px] sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label={t.aiPanelTitle}
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[74dvh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-[#A78BFA]/50 bg-[#131A22]/98 shadow-2xl backdrop-blur-sm sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-14 sm:end-4 sm:z-30 sm:max-h-[72vh] sm:w-96 sm:rounded-xl sm:border"
      >
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        <div className="flex items-center justify-between border-b border-[#243040] px-4 py-2.5 sm:py-3">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#A78BFA]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">{t.aiPanelTitle}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4 pb-safe text-xs">
          {/* Section 1: Instant Deterministic Local PDF Vector & Text Matches */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-[#00E5FF]">
              <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.localPdfRecognitionTitle}</span>
            </div>

            {localMatches.length === 0 ? (
              <p className="text-[#94A3B8]">{t.localPdfNoResults}</p>
            ) : (
              <div className="space-y-2">
                {localMatches.map((m, idx) => (
                  <div
                    key={`local-${idx}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#243040] bg-[#0B0F14] p-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[#F1F5F9]">{m.label}</div>
                      <div className="font-mono-tabular mt-0.5 text-[11px] text-[#00E5FF]">
                        {formatNumeric(m.length)} {t.units[m.unit]?.short ?? m.unit}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onApplyScale(m)}
                        className="flex min-h-[38px] items-center gap-1 rounded-lg bg-[#FFB300] px-2.5 py-1.5 text-[11px] font-semibold text-[#0B0F14] hover:bg-[#FFC107] whitespace-nowrap sm:min-h-0 sm:px-2"
                      >
                        <Ruler className="h-3 w-3" aria-hidden="true" />
                        <span>{t.aiApplyScale}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={t.aiAddMeasurement}
                        onClick={() =>
                          onAddDimension({
                            label: m.label,
                            p1: m.p1,
                            p2: m.p2,
                            numericValue: m.length,
                            unit: m.unit,
                          })
                        }
                        className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-[#243040] bg-[#1B2430] px-2 py-1.5 text-[11px] font-medium text-[#F1F5F9] hover:border-[#00E5FF] whitespace-nowrap sm:min-h-0 sm:min-w-0"
                      >
                        <Plus className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 2: Gemini AI Vision Analysis */}
          <div className="space-y-3 border-t border-[#243040] pt-3">
            <div className="flex items-center gap-1.5 font-semibold text-[#A78BFA]">
              <Sparkles className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.aiVisionSectionTitle}</span>
            </div>

            {isScanning ? (
              <div className="space-y-2.5 py-2">
                <div className="h-3 w-3/4 animate-pulse rounded bg-[#1B2430]" />
                <div className="h-12 w-full animate-pulse rounded-lg bg-[#1B2430]" />
                <p className="text-center text-xs text-[#A78BFA]">{t.aiScanning}</p>
              </div>
            ) : error ? (
              <div className="rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 p-3 text-[#F1F5F9]">
                <div className="font-semibold text-[#FB7185]">{t.aiErrorPrefix}</div>
                <p className="mt-1 leading-relaxed text-[#94A3B8]">{error}</p>
              </div>
            ) : analysis ? (
              <>
                {analysis.summary && (
                  <p className="leading-relaxed text-[#94A3B8]">{analysis.summary}</p>
                )}

                <div className="space-y-2">
                  <h3 className="font-semibold text-[#FFB300]">{t.aiSuggestedScales}</h3>
                  {analysis.suggestedScales.length === 0 ? (
                    <p className="text-[#94A3B8]">{t.aiNoResults}</p>
                  ) : (
                    <div className="space-y-2">
                      {analysis.suggestedScales.map((s, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#243040] bg-[#0B0F14] p-2.5"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[#F1F5F9]">{s.label}</div>
                            <div className="font-mono-tabular mt-0.5 text-[11px] text-[#FFB300]">
                              {formatNumeric(s.length)} {t.units[s.unit]?.short ?? s.unit} ·{' '}
                              {Math.round(s.confidence * 100)}%
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onApplyScale(s)}
                            className="flex min-h-[38px] items-center gap-1 rounded-lg bg-[#FFB300] px-2.5 py-1.5 text-[11px] font-semibold text-[#0B0F14] transition-colors hover:bg-[#FFC107] whitespace-nowrap shrink-0 sm:min-h-0"
                          >
                            <Ruler className="h-3 w-3" aria-hidden="true" />
                            <span>{t.aiApplyScale}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {analysis.detectedDimensions.length > 0 && (
                  <div className="space-y-2 border-t border-[#243040] pt-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-semibold text-[#00E5FF]">{t.aiDetectedDimensions}</h3>
                      <button
                        type="button"
                        onClick={() => onAddAllDimensions(analysis.detectedDimensions)}
                        className="flex min-h-[36px] items-center gap-1 text-[11px] font-semibold text-[#00E5FF] hover:underline whitespace-nowrap sm:min-h-0"
                      >
                        <Check className="h-3 w-3" />
                        <span>{t.aiAddAllDimensions}</span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      {analysis.detectedDimensions.map((d, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between gap-2 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 py-2"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[#F1F5F9]">{d.label}</div>
                            <div className="font-mono-tabular text-[11px] text-[#00E5FF]">
                              {formatNumeric(d.numericValue)} {t.units[d.unit]?.short ?? d.unit}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => onAddDimension(d)}
                            className="flex min-h-[36px] items-center gap-1 rounded-md border border-[#243040] bg-[#1B2430] px-2.5 py-1 text-[11px] font-medium text-[#F1F5F9] hover:border-[#00E5FF] hover:text-[#00E5FF] whitespace-nowrap shrink-0 sm:min-h-0 sm:px-2"
                          >
                            <Plus className="h-3 w-3" />
                            <span>{t.aiAddMeasurement}</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </div>
      </aside>
    </>
  );
};
