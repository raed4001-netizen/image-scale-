import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileText, Layers, Search, X } from 'lucide-react';
import {
  AppLanguage,
  MeasurementItem,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { LoadedDocument, renderPageThumbnail } from '../utils/pdfEngine';

interface PageNavigatorModalProps {
  isOpen: boolean;
  doc: LoadedDocument | null;
  pageCount: number;
  currentPageIndex: number;
  language: AppLanguage;
  calibrations: Record<number, PageCalibration | undefined>;
  measurements: MeasurementItem[];
  pageTitles: Record<number, string>;
  onSelectPage: (pageIndex: number) => void;
  onClose: () => void;
}

const PageNavigatorModalComponent: React.FC<PageNavigatorModalProps> = ({
  isOpen,
  doc,
  pageCount,
  currentPageIndex,
  language,
  calibrations,
  measurements,
  pageTitles,
  onSelectPage,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const [jumpInput, setJumpInput] = useState('');
  const [filterText, setFilterText] = useState('');
  const [thumbnails, setThumbnails] = useState<Record<number, string>>({});
  const thumbsRef = useRef<Record<number, string>>({});

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const outlineByPage = useMemo(() => {
    const map = new Map<number, string>();
    if (doc?.outline) {
      for (const item of doc.outline) {
        if (!map.has(item.pageIndex)) {
          map.set(item.pageIndex, item.title);
        }
      }
    }
    return map;
  }, [doc]);

  const measurementCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const m of measurements) {
      counts.set(m.pageIndex, (counts.get(m.pageIndex) ?? 0) + 1);
    }
    return counts;
  }, [measurements]);

  const pages = useMemo(() => {
    const list: Array<{ index: number; label: string; subtitle: string }> = [];
    const q = filterText.trim().toLowerCase();

    for (let i = 0; i < pageCount; i++) {
      const pdfLabel = doc?.pageLabels?.[i];
      const outlineTitle = outlineByPage.get(i);
      const extractedTitle = pageTitles[i];
      const primaryTitle =
        outlineTitle ||
        extractedTitle ||
        (pdfLabel && (doc?.sourceType === 'DWG' || pdfLabel !== String(i + 1)) ? pdfLabel : '');
      const label = `${i + 1}`;
      const subtitle = primaryTitle;

      if (q) {
        const hay = `${i + 1} ${pdfLabel ?? ''} ${primaryTitle}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      list.push({ index: i, label, subtitle });
    }
    return list;
  }, [pageCount, doc, outlineByPage, pageTitles, filterText]);

  // Lazy-render thumbnails in small batches around current page & visible filtered list
  useEffect(() => {
    if (!isOpen || !doc) return;
    let cancelled = false;

    const prioritized = [...pages]
      .sort((a, b) => Math.abs(a.index - currentPageIndex) - Math.abs(b.index - currentPageIndex))
      .slice(0, 24);

    async function loadBatch() {
      for (const item of prioritized) {
        if (cancelled) return;
        if (thumbsRef.current[item.index]) continue;
        try {
          const dataUrl = await renderPageThumbnail(doc!, item.index, 160);
          if (cancelled) return;
          if (dataUrl) {
            thumbsRef.current[item.index] = dataUrl;
            setThumbnails((prev) => ({ ...prev, [item.index]: dataUrl }));
          }
        } catch {
          // ignore thumbnail failure
        }
      }
    }

    loadBatch();
    return () => {
      cancelled = true;
    };
  }, [isOpen, doc, pages, currentPageIndex]);

  if (!isOpen) return null;

  const handleJumpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number.parseInt(jumpInput.trim(), 10);
    if (Number.isFinite(num) && num >= 1 && num <= pageCount) {
      onSelectPage(num - 1);
      setJumpInput('');
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-2 backdrop-blur-[2px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={t.pagesNavigatorTitle}
      onClick={onClose}
    >
      <div
        className="flex max-h-[85dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#243040] bg-[#131A22] shadow-2xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#243040] px-4 py-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#00E5FF]" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#F1F5F9]">
              {t.pagesNavigatorTitle}
            </h2>
            <span className="font-mono-tabular text-xs text-[#94A3B8]">
              ({pageCount})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0 sm:p-1"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Jump to page + Search */}
        <div className="flex flex-col gap-2 border-b border-[#243040] bg-[#0B0F14]/70 p-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#64748B] start-3"
              aria-hidden="true"
            />
            <input
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder={t.searchFloorsPlaceholder}
              className="min-h-[42px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] ps-8 pe-3 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[34px] sm:text-xs"
            />
          </div>

          <form onSubmit={handleJumpSubmit} className="flex items-center gap-1.5 shrink-0">
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={pageCount}
              value={jumpInput}
              onChange={(e) => setJumpInput(e.target.value)}
              placeholder={`${t.jumpToPagePlaceholder} (1-${pageCount})`}
              aria-label={t.jumpToPagePlaceholder}
              dir="ltr"
              className="font-mono-tabular min-h-[42px] w-32 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[34px] sm:text-xs"
            />
            <button
              type="submit"
              className="min-h-[42px] rounded-lg bg-[#00E5FF] px-3 text-xs font-semibold text-[#0B0F14] hover:bg-[#33ECFF] sm:min-h-[34px]"
            >
              {t.goToPage}
            </button>
          </form>
        </div>

        {/* Grid of Floors / Pages */}
        <div className="grid flex-1 grid-cols-2 gap-2.5 overflow-y-auto p-3 pb-safe sm:grid-cols-3">
          {pages.map(({ index, subtitle }) => {
            const isCurrent = index === currentPageIndex;
            const isCalibrated = Boolean(calibrations[index]);
            const count = measurementCounts.get(index) ?? 0;
            const thumb = thumbnails[index];

            return (
              <button
                key={index}
                type="button"
                onClick={() => {
                  onSelectPage(index);
                  onClose();
                }}
                className={`group flex flex-col overflow-hidden rounded-xl border text-start transition-colors ${
                  isCurrent
                    ? 'border-[#00E5FF] bg-[#1B2430]'
                    : 'border-[#243040] bg-[#0B0F14] hover:border-[#00E5FF]/60'
                }`}
              >
                <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-[#243040] bg-[#131A22]">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={subtitle || `${index + 1}`}
                      className="h-full w-full object-contain bg-white"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[#64748B]">
                      <FileText className="h-6 w-6 opacity-40" />
                    </div>
                  )}
                  <span className="font-mono-tabular absolute top-1.5 start-1.5 rounded bg-[#0B0F14]/90 px-1.5 py-0.5 text-[10px] font-bold text-[#F1F5F9]">
                    #{index + 1}
                  </span>
                  {isCalibrated && (
                    <span
                      className="absolute top-1.5 end-1.5 flex items-center rounded bg-[#0B0F14]/90 p-0.5 text-[#34D399]"
                      title={t.calibratedStatus}
                    >
                      <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                    </span>
                  )}
                </div>

                <div className="flex w-full items-center justify-between gap-1 px-2.5 py-2">
                  <span className="truncate text-[11px] font-medium text-[#F1F5F9]">
                    {subtitle || t.pageCounter(index + 1, pageCount)}
                  </span>
                  {count > 0 && (
                    <span className="font-mono-tabular shrink-0 text-[10px] font-semibold text-[#00E5FF]">
                      {count}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const PageNavigatorModal = React.memo(PageNavigatorModalComponent);
