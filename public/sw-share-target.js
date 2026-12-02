/* ScaleMeter PWA Web Share Target handler */
const SCALEMETER_SHARE_CACHE = 'scalemeter-share-target';
const SCALEMETER_SHARE_CACHE_KEY = '/shared-blueprint';

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (!req || req.method !== 'POST') return;

  let reqUrl;
  try {
    reqUrl = new URL(req.url);
  } catch {
    return;
  }

  if (reqUrl.origin !== self.location.origin) return;
  if (reqUrl.searchParams.get('share-target') !== '1') return;

  event.respondWith(
    (async () => {
      try {
        const formData = await req.formData();
        const sharedEntry =
          formData.get('blueprint') ||
          formData.get('file') ||
          formData.get('files');

        if (sharedEntry && typeof sharedEntry !== 'string') {
          const cache = await caches.open(SCALEMETER_SHARE_CACHE);
          const headers = new Headers();
          const fileName = sharedEntry.name || 'shared-blueprint';
          headers.set('x-file-name', encodeURIComponent(fileName));
          headers.set('content-type', sharedEntry.type || 'application/octet-stream');
          const buffer = await sharedEntry.arrayBuffer();
          await cache.put(
            SCALEMETER_SHARE_CACHE_KEY,
            new Response(buffer, { status: 200, headers })
          );
          return Response.redirect('/?shared-file=1', 303);
        }
      } catch {
        // Fall through to root launch if formData could not be parsed
      }
      return Response.redirect('/', 303);
    })()
  );
});
