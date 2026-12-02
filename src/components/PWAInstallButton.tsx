import React, { useState } from 'react';
import { Smartphone } from 'lucide-react';
import { AppLanguage } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { AndroidInstallModal } from './AndroidInstallModal';

interface PWAInstallButtonProps {
  language: AppLanguage;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ language }) => {
  const t = TRANSLATIONS[language];
  const { canInstallNative, needsIOSGuide, isInstalled, isCapacitorNative, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || isCapacitorNative) {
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
        className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#00E5FF]/50 bg-[#00E5FF]/12 px-3 py-2 text-xs font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/22 whitespace-nowrap shrink-0 sm:w-auto sm:min-h-[38px]"
      >
        <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{t.pwaInstallBtn}</span>
      </button>

      <AndroidInstallModal
        isOpen={showGuide}
        language={language}
        canInstallNative={canInstallNative}
        needsIOSGuide={needsIOSGuide}
        onInstallNative={install}
        onClose={() => setShowGuide(false)}
      />
    </>
  );
};
