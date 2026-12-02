import { isCapacitorNativeApp, saveAndShareFileOnCapacitor } from './capacitorNativeShare';

export interface ShareNavigatorLike {
  share?: (data?: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
}

export function triggerBlobDownload(blob: Blob, filename: string) {
  const safeName = sanitizeShareFilename(filename);
  if (isCapacitorNativeApp()) {
    void saveAndShareFileOnCapacitor(blob, safeName, safeName, false)
      .then((outcome) => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('scalemeter:capacitor-export', {
              detail: { filename: safeName, outcome },
            })
          );
        }
      })
      .catch((err) => {
        console.error('Native Capacitor file save failed:', err);
      });
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function sanitizeShareFilename(
  filename: string,
  fallback = 'ScaleMeter_export.bin'
): string {
  const trimmed = filename.trim();
  if (!trimmed) return fallback;
  const cleaned = trimmed
    .replace(/^\.+/, '')
    .replace(/[\u0000-\u001f<>:"/\\|?*\s]+/g, '_');
  return cleaned || fallback;
}

export function inferShareMimeType(filename: string, explicitMime?: string): string {
  const cleanExplicit = explicitMime?.split(';')[0]?.trim();
  if (cleanExplicit && cleanExplicit !== 'application/octet-stream') {
    return cleanExplicit;
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'text/html';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

export function canUseWebShare(
  nav: Partial<Navigator> | undefined = typeof navigator !== 'undefined' ? navigator : undefined
): boolean {
  if (isCapacitorNativeApp()) return true;
  return Boolean(nav && typeof nav.share === 'function');
}

export function buildSharePayload(
  blob: Blob,
  filename: string,
  title?: string
): { file: File; shareData: ShareData; filename: string; mimeType: string } {
  const safeName = sanitizeShareFilename(filename);
  const mimeType = inferShareMimeType(safeName, blob.type);
  const file = new File([blob], safeName, { type: mimeType });
  const shareData: ShareData = {
    files: [file],
    title: title || safeName,
  };
  return { file, shareData, filename: safeName, mimeType };
}

export async function shareOrDownloadFile(
  blob: Blob,
  filename: string,
  title?: string,
  options?: {
    navigatorObj?: ShareNavigatorLike;
    downloadFn?: (blob: Blob, filename: string) => void;
  }
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const { shareData, filename: safeName } = buildSharePayload(blob, filename, title);

  if (!options?.navigatorObj && !options?.downloadFn && isCapacitorNativeApp()) {
    const outcome = await saveAndShareFileOnCapacitor(blob, safeName, title, true);
    if (typeof window !== 'undefined' && outcome !== 'cancelled') {
      window.dispatchEvent(
        new CustomEvent('scalemeter:capacitor-export', {
          detail: { filename: safeName, outcome },
        })
      );
    }
    return outcome;
  }

  const nav: ShareNavigatorLike | undefined =
    options?.navigatorObj ?? (typeof navigator !== 'undefined' ? navigator : undefined);
  const download = options?.downloadFn ?? triggerBlobDownload;

  if (nav && typeof nav.share === 'function') {
    const canShareFiles =
      typeof nav.canShare === 'function' ? nav.canShare({ files: shareData.files }) : true;
    if (canShareFiles) {
      try {
        await nav.share(shareData);
        return 'shared';
      } catch (err) {
        if ((err as { name?: string } | null)?.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall through to standard file download if OS share fails or rejects MIME type
      }
    }
  }

  download(blob, safeName);
  return 'downloaded';
}
