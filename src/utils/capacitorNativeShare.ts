import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to encode file for Android.'));
    reader.readAsDataURL(blob);
  });
}

export function isCapacitorNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function saveAndShareFileOnCapacitor(
  blob: Blob,
  safeFilename: string,
  title?: string,
  openShareSheet = true
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const base64Data = await blobToBase64(blob);

  if (openShareSheet) {
    const written = await Filesystem.writeFile({
      path: safeFilename,
      data: base64Data,
      directory: Directory.Cache,
      recursive: true,
    });
    try {
      await Share.share({
        title: title || safeFilename,
        url: written.uri,
        dialogTitle: title || safeFilename,
      });
      return 'shared';
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      if (msg.toLowerCase().includes('cancel')) {
        return 'cancelled';
      }
      throw err;
    }
  }

  await Filesystem.writeFile({
    path: `ScaleMeter/${safeFilename}`,
    data: base64Data,
    directory: Directory.Documents,
    recursive: true,
  });

  // Also trigger native share chooser from cache so user can immediately open/save anywhere
  const cacheCopy = await Filesystem.writeFile({
    path: safeFilename,
    data: base64Data,
    directory: Directory.Cache,
    recursive: true,
  });
  try {
    await Share.share({
      title: title || safeFilename,
      url: cacheCopy.uri,
      dialogTitle: title || safeFilename,
    });
  } catch {
    // Already saved to Documents/ScaleMeter even if user dismisses quick share sheet
  }
  return 'downloaded';
}
