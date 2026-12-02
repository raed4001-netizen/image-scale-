import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ANDROID_INTENT_EVENT_NAME,
  consumePendingShareTargetFile,
  inferMimeFromFilename,
  parseNativeIntentPayload,
  SHARE_TARGET_CACHE_NAME,
  SHARE_TARGET_CACHE_URL,
  subscribeIncomingBlueprintFiles,
} from './incomingFileBridge.ts';

function createMockEventTargetWindow(initialSearch = '') {
  const listeners = new Map<string, Set<EventListener>>();
  let currentHref = `https://scalemeter.local/${initialSearch}`;
  const mockWin = {
    location: {
      pathname: '/',
      search: initialSearch,
      hash: '',
      get href() {
        return currentHref;
      },
    },
    history: {
      state: null,
      replaceState(_state: unknown, _title: string, url: string) {
        currentHref = `https://scalemeter.local${url}`;
        const qIndex = url.indexOf('?');
        mockWin.location.search = qIndex >= 0 ? url.slice(qIndex) : '';
      },
    },
    addEventListener(type: string, listener: EventListener) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener(type: string, listener: EventListener) {
      listeners.get(type)?.delete(listener);
    },
    dispatchEvent(event: Event) {
      for (const fn of listeners.get(event.type) ?? []) {
        fn(event);
      }
      return true;
    },
  };
  return mockWin as unknown as Window & {
    ScaleMeterIntentBridge?: { consumePendingIntentFile?: () => string | null };
    __scalemeterPendingIntentFile?: { path: string; name?: string; mimeType?: string } | null;
    launchQueue?: { setConsumer: (cb: (p: { files?: Array<{ getFile: () => Promise<File> }> }) => void) => void };
  };
}

describe('incomingFileBridge', () => {
  it('parses native payloads and infers CAD/PDF MIME types cleanly', () => {
    assert.equal(parseNativeIntentPayload(null), null);
    assert.equal(parseNativeIntentPayload('{bad json'), null);
    assert.deepEqual(
      parseNativeIntentPayload(
        JSON.stringify({ path: '/cache/plan.dwg', name: 'plan.dwg', mimeType: 'application/octet-stream' })
      ),
      { path: '/cache/plan.dwg', name: 'plan.dwg', mimeType: 'application/octet-stream' }
    );
    assert.equal(inferMimeFromFilename('hvac.dwg', 'application/octet-stream'), 'application/acad');
    assert.equal(inferMimeFromFilename('duct.dxf', ''), 'application/dxf');
    assert.equal(inferMimeFromFilename('sheet.PDF', 'application/octet-stream'), 'application/pdf');
  });

  it('consumes cold-start Android native intent once and ignores duplicate events for same path', async () => {
    const win = createMockEventTargetWindow();
    const dwgBytes = new TextEncoder().encode('AC1032-DWG-TEST');
    win.ScaleMeterIntentBridge = {
      consumePendingIntentFile: () =>
        JSON.stringify({
          path: '/data/user/0/com.scalemeter.studio/cache/incoming_intent/1_hvac.dwg',
          name: 'hvac.dwg',
          mimeType: 'application/octet-stream',
        }),
    };

    const received: File[] = [];
    const fetchedUrls: string[] = [];
    const unsubscribe = subscribeIncomingBlueprintFiles(
      (file) => {
        received.push(file);
      },
      {
        windowRef: win,
        convertFileSrcFn: (p) => `https://localhost/_capacitor_file_${p}`,
        fetchFn: async (input) => {
          const url = String(input);
          fetchedUrls.push(url);
          if (url.endsWith('1_hvac.dwg')) {
            return new Response(dwgBytes, { status: 200 });
          }
          if (url.endsWith('2_floor.pdf')) {
            return new Response(new TextEncoder().encode('%PDF-1.4'), { status: 200 });
          }
          return new Response(null, { status: 404 });
        },
      }
    );

    // Emit duplicate event for the exact same cached path
    win.dispatchEvent(
      new CustomEvent(ANDROID_INTENT_EVENT_NAME, {
        detail: {
          path: '/data/user/0/com.scalemeter.studio/cache/incoming_intent/1_hvac.dwg',
          name: 'hvac.dwg',
        },
      })
    );

    // Emit a second distinct file on warm onNewIntent
    win.dispatchEvent(
      new CustomEvent(ANDROID_INTENT_EVENT_NAME, {
        detail: {
          path: '/data/user/0/com.scalemeter.studio/cache/incoming_intent/2_floor.pdf',
          name: 'floor.pdf',
          mimeType: 'application/pdf',
        },
      })
    );

    await new Promise((r) => setTimeout(r, 30));
    unsubscribe();

    assert.equal(fetchedUrls.length, 2);
    assert.equal(
      fetchedUrls[0],
      'https://localhost/_capacitor_file_/data/user/0/com.scalemeter.studio/cache/incoming_intent/1_hvac.dwg'
    );
    assert.equal(
      fetchedUrls[1],
      'https://localhost/_capacitor_file_/data/user/0/com.scalemeter.studio/cache/incoming_intent/2_floor.pdf'
    );
    assert.equal(received.length, 2);
    assert.equal(received[0].name, 'hvac.dwg');
    assert.equal(received[0].type, 'application/acad');
    assert.equal(received[1].name, 'floor.pdf');
    assert.equal(received[1].type, 'application/pdf');
  });

  it('registers PWA launchQueue consumer and opens file handles', async () => {
    const win = createMockEventTargetWindow();
    type ConsumerFn = (p: { files?: Array<{ getFile: () => Promise<File> }> }) => void | Promise<void>;
    let registeredConsumer: ConsumerFn | undefined;
    win.launchQueue = {
      setConsumer: (cb) => {
        registeredConsumer = cb;
      },
    };

    const received: File[] = [];
    const unsubscribe = subscribeIncomingBlueprintFiles(
      (file) => {
        received.push(file);
      },
      { windowRef: win }
    );

    if (!registeredConsumer) {
      assert.fail('Expected launchQueue.setConsumer to register a consumer');
    }
    const sampleFile = new File(['%PDF-1.7 test'], 'mech-level-2.pdf', { type: 'application/pdf' });
    await (registeredConsumer as ConsumerFn)({
      files: [{ getFile: async () => sampleFile }],
    });

    await new Promise((r) => setTimeout(r, 20));
    unsubscribe();

    assert.equal(received.length, 1);
    assert.equal(received[0].name, 'mech-level-2.pdf');
    assert.equal(received[0].type, 'application/pdf');
  });

  it('consumes PWA Share Target file from CacheStorage, deletes cache entry, and strips ?shared-file=1', async () => {
    const win = createMockEventTargetWindow('?shared-file=1');
    const store = new Map<string, Response>();
    store.set(
      SHARE_TARGET_CACHE_URL,
      new Response(new TextEncoder().encode('AC1027'), {
        status: 200,
        headers: {
          'x-file-name': encodeURIComponent('Level 1 Duct.dwg'),
          'content-type': 'application/octet-stream',
        },
      })
    );
    const mockCaches = {
      async open(name: string) {
        assert.equal(name, SHARE_TARGET_CACHE_NAME);
        return {
          async match(key: RequestInfo) {
            return store.get(String(key));
          },
          async keys() {
            return Array.from(store.keys()).map((k) => new Request(`https://scalemeter.local${k}`));
          },
          async delete(key: RequestInfo) {
            return store.delete(String(key));
          },
        } as unknown as Cache;
      },
    } as unknown as CacheStorage;

    const file = await consumePendingShareTargetFile({
      windowRef: win,
      cachesRef: mockCaches,
    });

    assert.ok(file);
    assert.equal(file.name, 'Level 1 Duct.dwg');
    assert.equal(file.type, 'application/acad');
    assert.equal(store.size, 0);
    assert.equal(win.location.search, '');
  });
});
