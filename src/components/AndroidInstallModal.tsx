import React from 'react';
import { CheckCircle2, Download, HardDriveDownload, Smartphone, X } from 'lucide-react';
import { AppLanguage } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { useAndroidBackHandler } from '../hooks/useAndroidBackButton';

interface AndroidInstallModalProps {
  isOpen: boolean;
  language: AppLanguage;
  canInstallNative: boolean;
  needsIOSGuide: boolean;
  onInstallNative: () => Promise<boolean>;
  onClose: () => void;
}

export const AndroidInstallModal: React.FC<AndroidInstallModalProps> = ({
  isOpen,
  language,
  canInstallNative,
  needsIOSGuide,
  onInstallNative,
  onClose,
}) => {
  const t = TRANSLATIONS[language];

  useAndroidBackHandler(isOpen, onClose, 40);

  if (!isOpen) return null;

  return (
    <div
      data-testid="android-install-modal"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 sm:items-center sm:p-4 sm:backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={t.pwaInstallModalTitle}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-t-2xl border-t border-[#243040] bg-[#131A22] p-5 pb-safe shadow-2xl sm:rounded-xl sm:border"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex justify-center sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        <div className="mb-3 flex items-start justify-between gap-3 border-b border-[#243040] pb-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#00E5FF]/40 bg-[#00E5FF]/12 text-[#00E5FF]">
              <Smartphone className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-[#F1F5F9]">
                {t.pwaInstallModalTitle}
              </h2>
              <p className="mt-0.5 text-[11px] leading-snug text-[#94A3B8]">
                {t.pwaInstallSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="android-install-close-btn"
            aria-label={t.cancel}
            onClick={onClose}
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-[36px] sm:min-w-[36px]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3.5 text-xs">
          {canInstallNative ? (
            <button
              type="button"
              data-testid="android-native-install-trigger"
              onClick={() => {
                void onInstallNative().then((accepted) => {
                  if (accepted) onClose();
                });
              }}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#00E5FF] px-4 py-2.5 text-sm font-bold text-[#0B0F14] transition-colors hover:bg-[#33ECFF]"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>{t.pwaInstallNowBtn}</span>
            </button>
          ) : needsIOSGuide ? (
            <div className="rounded-xl border border-[#243040] bg-[#0B0F14] p-3 leading-relaxed text-[#CBD5E1]">
              {t.pwaIosInstallBody}
            </div>
          ) : (
            <div className="space-y-1.5 rounded-xl border border-[#00E5FF]/35 bg-[#0B0F14] p-3 text-[#E2E8F0]">
              <p className="leading-relaxed">{t.pwaInstallStep1Android}</p>
              <p className="leading-relaxed text-[#7DD3FC]">{t.pwaInstallStep2Android}</p>
            </div>
          )}

          <div className="space-y-2 rounded-xl border border-[#243040] bg-[#0B0F14]/90 p-3">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#34D399]">
              <HardDriveDownload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.pwaInstallOfflineTitle}</span>
            </div>
            <ul className="space-y-1.5">
              {t.pwaInstallOfflinePoints.map((pt, idx) => (
                <li key={idx} className="flex items-start gap-2 text-[11.5px] leading-snug text-[#CBD5E1]">
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#34D399]" aria-hidden="true" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="text-[11px] leading-relaxed text-[#64748B]">
            {t.pwaApkBuildNote}
          </p>
        </div>
      </div>
    </div>
  );
};
