import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSharePayload,
  canUseWebShare,
  inferShareMimeType,
  sanitizeShareFilename,
  shareOrDownloadFile,
} from './exportShare';

test('sanitizeShareFilename strips invalid path characters and whitespace', () => {
  assert.equal(sanitizeShareFilename('HVAC: BOM / Level 1?.csv'), 'HVAC_BOM_Level_1_.csv');
  assert.equal(sanitizeShareFilename('   ', 'fallback.csv'), 'fallback.csv');
  assert.equal(sanitizeShareFilename('...plan.pdf'), 'plan.pdf');
});

test('inferShareMimeType normalizes explicit MIME or infers from extension', () => {
  assert.equal(inferShareMimeType('bom.csv', 'text/csv;charset=utf-8'), 'text/csv');
  assert.equal(inferShareMimeType('report.html'), 'text/html');
  assert.equal(inferShareMimeType('drawing.pdf'), 'application/pdf');
  assert.equal(inferShareMimeType('unknown.xyz'), 'application/octet-stream');
});

test('buildSharePayload creates File with clean name and normalized MIME', () => {
  const blob = new Blob(['a,b\n1,2'], { type: 'text/csv;charset=utf-8' });
  const payload = buildSharePayload(blob, 'Project: BOM.csv', 'ScaleMeter BOM');
  assert.equal(payload.filename, 'Project_BOM.csv');
  assert.equal(payload.mimeType, 'text/csv');
  assert.equal(payload.file.name, 'Project_BOM.csv');
  assert.equal(payload.file.type, 'text/csv');
  assert.equal(payload.shareData.title, 'ScaleMeter BOM');
  assert.equal(payload.shareData.files?.length, 1);
});

test('canUseWebShare checks navigator.share availability', () => {
  assert.equal(canUseWebShare(undefined), false);
  assert.equal(canUseWebShare({}), false);
  assert.equal(canUseWebShare({ share: async () => undefined }), true);
});

test('shareOrDownloadFile invokes Web Share API when supported and canShare passes', async () => {
  const blob = new Blob(['cut list'], { type: 'text/csv' });
  let sharedCount = 0;
  let downloadedCount = 0;

  const outcome = await shareOrDownloadFile(blob, 'cutlist.csv', 'Cut List', {
    navigatorObj: {
      canShare: (data) => Boolean(data?.files?.length),
      share: async (data) => {
        sharedCount += 1;
        assert.equal(data?.files?.[0]?.name, 'cutlist.csv');
      },
    },
    downloadFn: () => {
      downloadedCount += 1;
    },
  });

  assert.equal(outcome, 'shared');
  assert.equal(sharedCount, 1);
  assert.equal(downloadedCount, 0);
});

test('shareOrDownloadFile returns cancelled on AbortError without downloading', async () => {
  const blob = new Blob(['cut list'], { type: 'text/csv' });
  let downloadedCount = 0;

  const outcome = await shareOrDownloadFile(blob, 'cutlist.csv', 'Cut List', {
    navigatorObj: {
      canShare: () => true,
      share: async () => {
        const err = new Error('User cancelled');
        err.name = 'AbortError';
        throw err;
      },
    },
    downloadFn: () => {
      downloadedCount += 1;
    },
  });

  assert.equal(outcome, 'cancelled');
  assert.equal(downloadedCount, 0);
});

test('shareOrDownloadFile falls back to download when Web Share is unavailable or throws non-abort error', async () => {
  const blob = new Blob(['cut list'], { type: 'text/csv' });
  const downloads: string[] = [];

  const outcomeNoNav = await shareOrDownloadFile(blob, 'bom report.csv', undefined, {
    navigatorObj: {},
    downloadFn: (_b, name) => downloads.push(name),
  });
  assert.equal(outcomeNoNav, 'downloaded');

  const outcomeErr = await shareOrDownloadFile(blob, 'bom2.csv', undefined, {
    navigatorObj: {
      canShare: () => true,
      share: async () => {
        throw new Error('NotAllowedError');
      },
    },
    downloadFn: (_b, name) => downloads.push(name),
  });
  assert.equal(outcomeErr, 'downloaded');
  assert.deepEqual(downloads, ['bom_report.csv', 'bom2.csv']);
});
