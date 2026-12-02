import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { AppLanguage } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  language: AppLanguage;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ language }) => {
  const t = TRANSLATIONS[language];
  const { canInstallNative, needsIOSGuide, isInstalled, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || (!canInstallNative && !needsIOSGuide)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        data-testid="pwa-install-btn"
        onClick={() => {
          if (canInstallNative) {
            void install();
          } else {
            setShowGuide(true);
          }
        }}
        className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#00E5FF]/50 bg-[#00E5FF]/12 px-3 py-2 text-xs font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/22 whitespace-nowrap shrink-0 sm:min-h-[38px]"
      >
        <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{t.pwaInstallBtn}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-2 backdrop-blur-[2px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t.pwaInstallModalTitle}
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-t-2xl border border-[#243040] bg-[#131A22] p-5 pb-safe shadow-2xl sm:rounded-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-[#243040] pb-2.5">
              <div className="flex items-center gap-2">
                <Download className="h-4 w-4 text-[#00E5FF]" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-[#F1F5F9]">
                  {t.pwaInstallModalTitle}
                </h2>
              </div>
              <button
                type="button"
                aria-label={t.cancel}
                onClick={() => setShowGuide(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs leading-relaxed text-[#CBD5E1]">
              {needsIOSGuide ? t.pwaIosInstallBody : t.pwaAndroidChromeHint}
            </p>
          </div>
        </div>
      )}
    </>
  );
};
