// Precompress dist/ assets: emits file.gz (gzip level 9) and file.br (brotli q11)
// next to each original file so express-static-gzip can serve them with zero
// per-request CPU cost. Skips formats that are already compressed and tiny files.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(process.argv[2] || 'dist');
const MIN_BYTES = 1024;
const SKIP_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico']);

let originals = 0;
let gzTotal = 0;
let brTotal = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (/\.(gz|br)$/.test(entry.name)) continue;
    const stats = fs.statSync(full);
    if (stats.size < MIN_BYTES) continue;
    if (SKIP_EXT.has(path.extname(entry.name).toLowerCase())) continue;

    const buf = fs.readFileSync(full);
    fs.writeFileSync(full + '.gz', zlib.gzipSync(buf, { level: 9 }));
    fs.writeFileSync(
      full + '.br',
      zlib.brotliCompressSync(buf, {
        params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 },
      })
    );
    originals += 1;
    gzTotal += fs.statSync(full + '.gz').size;
    brTotal += fs.statSync(full + '.br').size;
  }
}

walk(ROOT);
const raw = fs.statSync(ROOT).isDirectory() ? dirSize(ROOT) : 0;
console.log(
  `precompress: ${originals} files -> gzip ${(gzTotal / 1048576).toFixed(1)} MB, brotli ${(brTotal / 1048576).toFixed(1)} MB (dist total ${(
    raw / 1048576
  ).toFixed(1)} MB)`
);

function dirSize(dir) {
  let total = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    total += entry.isDirectory() ? dirSize(full) : fs.statSync(full).size;
  }
  return total;
}
