import { Capacitor } from '@capacitor/core';

export const SHARE_TARGET_CACHE_NAME = 'scalemeter-share-target';
export const SHARE_TARGET_CACHE_URL = '/shared-blueprint';
export const ANDROID_INTENT_EVENT_NAME = 'scalemeter:open-intent-file';

export interface NativeIntentFilePayload {
  path: string;
  name?: string;
  mimeType?: string;
}

export interface FileHandleLike {
  getFile: () => Promise<File>;
}

export interface LaunchParamsLike {
  files?: ReadonlyArray<FileHandleLike>;
}

export interface LaunchQueueLike {
  setConsumer: (consumer: (params: LaunchParamsLike) => void | Promise<void>) => void;
}

export interface ScaleMeterIntentBridgeLike {
  consumePendingIntentFile?: () => string | null | undefined;
}

export interface IncomingFileBridgeEnvironment {
  windowRef?: Window & {
    ScaleMeterIntentBridge?: ScaleMeterIntentBridgeLike;
    __scalemeterPendingIntentFile?: NativeIntentFilePayload | null;
    launchQueue?: LaunchQueueLike;
  };
  cachesRef?: CacheStorage;
  fetchFn?: typeof fetch;
  convertFileSrcFn?: (filePath: string) => string;
}

function defaultConvertFileSrc(filePath: string): string {
  if (typeof Capacitor?.convertFileSrc === 'function') {
    return Capacitor.convertFileSrc(filePath);
  }
  return filePath;
}

export function inferMimeFromFilename(name: string, providedMime?: string | null): string {
  const trimmed = (providedMime || '').trim();
  if (trimmed && trimmed !== 'application/octet-stream' && trimmed !== 'binary/octet-stream') {
    return trimmed;
  }
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.dxf')) return 'application/dxf';
  if (lower.endsWith('.dwg')) return 'application/acad';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return trimmed || 'application/octet-stream';
}

export function parseNativeIntentPayload(raw: unknown): NativeIntentFilePayload | null {
  if (!raw) return null;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const candidate = obj as Record<string, unknown>;
  if (typeof candidate.path !== 'string' || !candidate.path.trim()) {
    return null;
  }
  return {
    path: candidate.path.trim(),
    name: typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim() : undefined,
    mimeType:
      typeof candidate.mimeType === 'string' && candidate.mimeType.trim()
        ? candidate.mimeType.trim()
        : undefined,
  };
}

export async function nativePayloadToFile(
  payload: NativeIntentFilePayload,
  env?: Pick<IncomingFileBridgeEnvironment, 'fetchFn' | 'convertFileSrcFn'>
): Promise<File> {
  const fetchImpl = env?.fetchFn ?? fetch;
  const convertImpl = env?.convertFileSrcFn ?? defaultConvertFileSrc;
  const srcUrl =
    payload.path.startsWith('http://') ||
    payload.path.startsWith('https://') ||
    payload.path.startsWith('blob:')
      ? payload.path
      : convertImpl(payload.path);

  const response = await fetchImpl(srcUrl);
  if (!response.ok) {
    throw new Error(`Failed to read incoming file (${response.status})`);
  }
  const blob = await response.blob();
  const fallbackName = payload.path.split(/[\\/]/).pop() || 'blueprint';
  const fileName = payload.name || fallbackName;
  const mimeType = inferMimeFromFilename(fileName, payload.mimeType || blob.type);
  return new File([blob], fileName, { type: mimeType, lastModified: Date.now() });
}

export async function consumePendingShareTargetFile(
  env?: Pick<IncomingFileBridgeEnvironment, 'windowRef' | 'cachesRef'>
): Promise<File | null> {
  const win = env?.windowRef ?? (typeof window !== 'undefined' ? window : undefined);
  const cacheStorage = env?.cachesRef ?? (typeof caches !== 'undefined' ? caches : undefined);
  if (!win || !cacheStorage) return null;

  const params = new URLSearchParams(win.location?.search || '');
  const hasSharedQuery = params.get('shared-file') === '1';

  let cache: Cache;
  try {
    cache = await cacheStorage.open(SHARE_TARGET_CACHE_NAME);
  } catch {
    return null;
  }

  let matchedResponse = await cache.match(SHARE_TARGET_CACHE_URL);
  let matchedKey: RequestInfo = SHARE_TARGET_CACHE_URL;

  if (!matchedResponse) {
    if (!hasSharedQuery) return null;
    const keys = await cache.keys();
    if (keys.length === 0) {
      cleanSharedFileQueryParam(win);
      return null;
    }
    matchedKey = keys[0];
    matchedResponse = await cache.match(matchedKey);
  }

  if (!matchedResponse) {
    if (hasSharedQuery) cleanSharedFileQueryParam(win);
    return null;
  }

  try {
    const blob = await matchedResponse.blob();
    const rawHeaderName = matchedResponse.headers.get('x-file-name');
    let decodedName = 'shared-blueprint';
    if (rawHeaderName) {
      try {
        decodedName = decodeURIComponent(rawHeaderName);
      } catch {
        decodedName = rawHeaderName;
      }
    }
    const headerMime = matchedResponse.headers.get('content-type') || blob.type;
    const resolvedMime = inferMimeFromFilename(decodedName, headerMime);
    return new File([blob], decodedName, { type: resolvedMime, lastModified: Date.now() });
  } finally {
    try {
      await cache.delete(matchedKey);
    } catch {
      // Ignore cache cleanup failure
    }
    if (hasSharedQuery) {
      cleanSharedFileQueryParam(win);
    }
  }
}

function cleanSharedFileQueryParam(win: Window): void {
  try {
    const params = new URLSearchParams(win.location.search);
    if (!params.has('shared-file')) return;
    params.delete('shared-file');
    const nextUrl =
      win.location.pathname +
      (params.toString() ? `?${params.toString()}` : '') +
      win.location.hash;
    win.history.replaceState(win.history.state, '', nextUrl);
  } catch {
    // Ignore sandboxed history errors
  }
}

export function subscribeIncomingBlueprintFiles(
  onFile: (file: File) => void | Promise<void>,
  env?: IncomingFileBridgeEnvironment
): () => void {
  const win = (env?.windowRef ??
    (typeof window !== 'undefined' ? window : undefined)) as
    | IncomingFileBridgeEnvironment['windowRef']
    | undefined;
  if (!win) return () => {};

  let disposed = false;
  const processedNativePaths = new Set<string>();
  let queue: Promise<void> = Promise.resolve();

  const enqueueFile = (task: () => Promise<File | null>) => {
    queue = queue
      .then(async () => {
        if (disposed) return;
        const file = await task();
        if (file && !disposed) {
          await onFile(file);
        }
      })
      .catch(() => {
        // Ignore transient intake failures so subsequent files still process
      });
  };

  const handleNativePayload = (raw: unknown) => {
    const parsed = parseNativeIntentPayload(raw);
    if (!parsed || processedNativePaths.has(parsed.path)) return;
    processedNativePaths.add(parsed.path);
    enqueueFile(() =>
      nativePayloadToFile(parsed, {
        fetchFn: env?.fetchFn,
        convertFileSrcFn: env?.convertFileSrcFn,
      })
    );
  };

  // 1. Drain any buffered Android native intent from cold launch
  try {
    const bridgeRaw = win.ScaleMeterIntentBridge?.consumePendingIntentFile?.();
    if (bridgeRaw) {
      handleNativePayload(bridgeRaw);
    }
  } catch {
    // Ignore bridge read failures outside Android WebView
  }

  if (win.__scalemeterPendingIntentFile) {
    const pending = win.__scalemeterPendingIntentFile;
    win.__scalemeterPendingIntentFile = null;
    handleNativePayload(pending);
  }

  // 2. Listen for warm Android native intents (onNewIntent -> CustomEvent)
  const onNativeEvent = (event: Event) => {
    const customEvent = event as CustomEvent<unknown>;
    handleNativePayload(customEvent.detail);
  };
  win.addEventListener(ANDROID_INTENT_EVENT_NAME, onNativeEvent);

  // 3. Register PWA File Handling API consumer (launchQueue)
  if (win.launchQueue && typeof win.launchQueue.setConsumer === 'function') {
    try {
      win.launchQueue.setConsumer((launchParams) => {
        const handles = launchParams?.files;
        if (!handles || handles.length === 0) return;
        const firstHandle = handles[0];
        if (!firstHandle || typeof firstHandle.getFile !== 'function') return;
        enqueueFile(() => firstHandle.getFile());
      });
    } catch {
      // Ignore unsupported launchQueue errors
    }
  }

  // 4. Check PWA Share Target CacheStorage payload (/?shared-file=1)
  enqueueFile(() =>
    consumePendingShareTargetFile({
      windowRef: win,
      cachesRef: env?.cachesRef,
    })
  );

  return () => {
    disposed = true;
    win.removeEventListener(ANDROID_INTENT_EVENT_NAME, onNativeEvent);
  };
}
