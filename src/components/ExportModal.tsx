import React, { useEffect, useState } from 'react';
import { Download, FileCode2, FileText, Image as ImageIcon, Share2, X } from 'lucide-react';
import { AppLanguage, MeasurementUnit, Project } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { ExportOptions } from '../utils/exportEngine';

interface ExportModalProps {
  isOpen: boolean;
  language: AppLanguage;
  project: Project;
  currentPageIndex: number;
  displayUnit: MeasurementUnit;
  hiddenLayerIndices?: ReadonlySet<number>;
  darkTheme?: boolean;
  isExporting: boolean;
  onExport: (options: ExportOptions, share: boolean) => void;
  onClose: () => void;
}

const ExportModalComponent: React.FC<ExportModalProps> = ({
  isOpen,
  language,
  project,
  currentPageIndex,
  displayUnit,
  hiddenLayerIndices,
  darkTheme,
  isExporting,
  onExport,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const [format, setFormat] = useState<'PDF' | 'PNG' | 'SVG' | 'HTML'>('PDF');
  const [scope, setScope] = useState<'CURRENT' | 'ALL'>(
    project.pageCount > 1 ? 'ALL' : 'CURRENT'
  );
  const [includeScaleBar, setIncludeScaleBar] = useState(true);
  const [includeNotes, setIncludeNotes] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setScope(project.pageCount > 1 ? 'ALL' : 'CURRENT');
    }
  }, [isOpen, project.id, project.pageCount]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isExporting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, isExporting, onClose]);

  if (!isOpen) return null;

  const canShareFiles =
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function';

  const buildOpts = (): ExportOptions => ({
    format,
    scope: format === 'PDF' || format === 'HTML' ? scope : 'CURRENT',
    currentPageIndex,
    includeScaleBar,
    includeNotes,
    displayUnit,
    language,
    hiddenLayerIndices: hiddenLayerIndices ? Array.from(hiddenLayerIndices) : undefined,
    darkTheme,
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-2 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-dialog-title"
      onClick={() => !isExporting && onClose()}
    >
      <div
        className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[#243040] bg-[#131A22] shadow-2xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#243040] px-5 py-3.5 sm:py-4">
          <h2 id="export-dialog-title" className="text-base font-semibold text-[#F1F5F9]">
            {t.exportTitle}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={isExporting}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] disabled:opacity-40 sm:min-h-0 sm:min-w-0"
            aria-label={t.cancel}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5 pb-safe">
          <p className="text-sm leading-relaxed text-[#94A3B8]">{t.exportSubtitle}</p>

          {/* Format selector */}
          <div>
            <span className="mb-2 block text-xs font-medium text-[#94A3B8]">
              {t.exportFormat}
            </span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <button
                type="button"
                onClick={() => setFormat('PDF')}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
                  format === 'PDF'
                    ? 'border-[#00E5FF] bg-[#00E5FF]/10 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.formatPdf}</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat('PNG')}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
                  format === 'PNG'
                    ? 'border-[#00E5FF] bg-[#00E5FF]/10 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                <ImageIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.formatPng}</span>
              </button>
              <button
                type="button"
                onClick={() => setFormat('SVG')}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
                  format === 'SVG'
                    ? 'border-[#00E5FF] bg-[#00E5FF]/10 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                <FileCode2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.formatSvg}</span>
              </button>
              <button
                type="button"
                data-testid="export-format-html"
                onClick={() => setFormat('HTML')}
                className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border px-2 py-2.5 text-xs font-medium transition-colors whitespace-nowrap sm:text-sm ${
                  format === 'HTML'
                    ? 'border-[#00E5FF] bg-[#00E5FF]/10 text-[#00E5FF]'
                    : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                <FileCode2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{t.formatHtml}</span>
              </button>
            </div>
            {format === 'SVG' && (
              <p className="mt-2 text-xs text-[#94A3B8]">{t.formatSvgDesc}</p>
            )}
            {format === 'HTML' && (
              <p className="mt-2 text-xs text-[#94A3B8]">{t.formatHtmlDesc}</p>
            )}
          </div>

          {/* Scope selector for multi-page PDF / HTML */}
          {(format === 'PDF' || format === 'HTML') && project.pageCount > 1 && (
            <div>
              <span className="mb-2 block text-xs font-medium text-[#94A3B8]">
                {t.exportScope}
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setScope('CURRENT')}
                  className={`min-h-[42px] rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    scope === 'CURRENT'
                      ? 'border-[#00E5FF] bg-[#00E5FF]/10 text-[#00E5FF]'
                      : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {t.scopeCurrentPage}
                </button>
                <button
                  type="button"
                  onClick={() => setScope('ALL')}
                  className={`min-h-[42px] rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    scope === 'ALL'
                      ? 'border-[#00E5FF] bg-[#00E5FF]/10 text-[#00E5FF]'
                      : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {t.scopeAllPages} ({project.pageCount})
                </button>
              </div>
            </div>
          )}

          {/* Layer visibility toggles (drawing exports only) */}
          {format !== 'HTML' && (
            <div className="space-y-2 border-t border-[#243040] pt-4">
              <label className="flex min-h-[40px] cursor-pointer items-center justify-between py-1">
                <span className="text-sm text-[#F1F5F9]">{t.includeScaleBar}</span>
                <input
                  type="checkbox"
                  checked={includeScaleBar}
                  onChange={(e) => setIncludeScaleBar(e.target.checked)}
                  className="h-4 w-4 accent-[#00E5FF]"
                />
              </label>
              <label className="flex min-h-[40px] cursor-pointer items-center justify-between py-1">
                <span className="text-sm text-[#F1F5F9]">{t.includeNotes}</span>
                <input
                  type="checkbox"
                  checked={includeNotes}
                  onChange={(e) => setIncludeNotes(e.target.checked)}
                  className="h-4 w-4 accent-[#00E5FF]"
                />
              </label>
            </div>
          )}

          {isExporting && (
            <p className="text-center text-xs font-medium text-[#00E5FF]">
              {t.exportingProgress}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[#243040] pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={isExporting}
              className="min-h-[44px] rounded-lg border border-[#243040] bg-[#1B2430] px-4 py-2 text-sm font-medium text-[#F1F5F9] transition-colors hover:bg-[#243040] disabled:opacity-40 whitespace-nowrap shrink-0 sm:min-h-0"
            >
              {t.cancel}
            </button>
            {canShareFiles && (
              <button
                type="button"
                disabled={isExporting}
                onClick={() => onExport(buildOpts(), true)}
                className="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#243040] bg-[#1B2430] px-4 py-2 text-sm font-medium text-[#F1F5F9] transition-colors hover:bg-[#243040] disabled:opacity-40 whitespace-nowrap shrink-0 sm:min-h-0"
              >
                <Share2 className="h-4 w-4" aria-hidden="true" />
                <span>{t.shareExport}</span>
              </button>
            )}
            <button
              type="button"
              disabled={isExporting}
              onClick={() => onExport(buildOpts(), false)}
              className="flex min-h-[44px] items-center gap-1.5 rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#0B0F14] transition-colors hover:bg-[#33ECFF] disabled:opacity-50 whitespace-nowrap shrink-0 sm:min-h-0"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t.downloadExport}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export const ExportModal = React.memo(ExportModalComponent);
