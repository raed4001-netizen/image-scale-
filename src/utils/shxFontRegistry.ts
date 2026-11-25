import type { ShxFont } from '@mlightcad/shx-parser';
import { ShxFont as ShxFontRuntime } from '@mlightcad/shx-parser/dist/index.es.js';

/**
 * Browser-resident registry for AutoCAD `.shx` vector fonts powered by `@mlightcad/shx-parser`,
 * paired with AutoCAD special text code decoding (`%%c`, `%%d`, `%%p`, `\U+XXXX`, MTEXT formatting).
 */

export interface RegisteredShxFontMeta {
  key: string;
  filename: string;
  glyphCountLabel?: string;
  loadedAt: number;
}

const loadedShxFonts = new Map<string, ShxFont>();
const loadedShxMeta = new Map<string, RegisteredShxFontMeta>();
const shxListeners = new Set<() => void>();

export function normalizeShxFontKey(rawName: string | undefined): string {
  if (!rawName) return '';
  const base = rawName.split(/[\\/]/).pop() ?? rawName;
  return base.trim().toLowerCase().replace(/\.shx$/i, '');
}

/**
 * Decodes AutoCAD `%%` control codes, Unicode `\U+XXXX` escapes, and common MTEXT
 * inline formatting sequences (`\P`, `\f...|;`, `\H...;`, `\W...;`, `{}`) cleanly.
 */
export function decodeCadTextEscapes(raw: string): string {
  if (!raw) return '';
  let s = raw
    // MTEXT paragraph breaks & non-breaking spaces
    .replace(/\\P/gi, '\n')
    .replace(/\\~/g, ' ')
    // Unicode escapes: \U+XXXX or \M+XXXXX
    .replace(/\\U\+([0-9A-Fa-f]{4})/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    // Stacked fractions: \S1/2; -> 1/2
    .replace(/\\S([^;]*);/gi, (_, inner: string) => inner.replace(/\^|\#/g, '/'))
    // Strip MTEXT font/height/color/width/tracking/alignment control blocks
    .replace(/\\[fFhHwWcCqQtTaAp][^;]*;/g, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/[{}]/g, '')
    // AutoCAD control sequences
    .replace(/%%c/gi, 'Ø')
    .replace(/%%d/gi, '°')
    .replace(/%%p/gi, '±')
    .replace(/%%[uon%]/gi, (m) => (m === '%%%' ? '%' : ''));

  // Collapse multiple spaces while preserving newlines
  s = s.replace(/[ \t]{2,}/g, ' ').trim();
  return s;
}

/**
 * Registers a binary `.shx` font ArrayBuffer in memory using `@mlightcad/shx-parser`.
 */
export function registerShxFontBuffer(
  filename: string,
  buffer: ArrayBuffer
): RegisteredShxFontMeta {
  const key = normalizeShxFontKey(filename);
  if (!key) {
    throw new Error('Invalid SHX font filename');
  }
  const prev = loadedShxFonts.get(key);
  if (prev) {
    try {
      prev.release();
    } catch {
      // ignore release failure
    }
  }
  const font = new (ShxFontRuntime as unknown as new (buf: ArrayBuffer) => ShxFont)(buffer);
  loadedShxFonts.set(key, font);
  const meta: RegisteredShxFontMeta = {
    key,
    filename: filename.split(/[\\/]/).pop() || `${key}.shx`,
    loadedAt: Date.now(),
  };
  loadedShxMeta.set(key, meta);
  shxListeners.forEach((cb) => cb());
  return meta;
}

export function getRegisteredShxFont(fontName?: string): ShxFont | undefined {
  const key = normalizeShxFontKey(fontName);
  if (!key) return undefined;
  return loadedShxFonts.get(key);
}

export function listRegisteredShxFonts(): RegisteredShxFontMeta[] {
  return Array.from(loadedShxMeta.values()).sort((a, b) => a.filename.localeCompare(b.filename));
}

export function unregisterShxFont(keyOrFilename: string): boolean {
  const key = normalizeShxFontKey(keyOrFilename);
  if (!key) return false;
  const existing = loadedShxFonts.get(key);
  if (existing) {
    try {
      existing.release();
    } catch {
      // ignore release failure
    }
  }
  const removed = loadedShxFonts.delete(key) || loadedShxMeta.delete(key);
  if (removed) {
    shxListeners.forEach((cb) => cb());
  }
  return removed;
}

export function subscribeShxRegistry(listener: () => void): () => void {
  shxListeners.add(listener);
  return () => {
    shxListeners.delete(listener);
  };
}

export interface ShxTextStrokesResult {
  polylines: Array<Array<{ x: number; y: number }>>;
  totalWidth: number;
  height: number;
}

/**
 * Converts a text string into local-space vector stroke polylines using a loaded `ShxFont`
 * (origin at baseline left, +Y up in CAD units). Returns `null` if no matching SHX font is loaded
 * or if the string has no SHX glyphs.
 */
export function buildShxTextVectorStrokes(
  text: string,
  fontName: string | undefined,
  fontHeight: number,
  widthFactor = 1
): ShxTextStrokesResult | null {
  const font = getRegisteredShxFont(fontName);
  if (!font || !text) return null;

  const size = Math.max(1e-4, fontHeight);
  const wf = Number.isFinite(widthFactor) && widthFactor > 0.05 ? widthFactor : 1;
  const polylines: Array<Array<{ x: number; y: number }>> = [];
  let cursorX = 0;
  const spaceAdvance = size * 0.45 * wf;
  const lineStep = size * 1.35;
  let cursorY = 0;
  let maxRowWidth = 0;
  let renderedGlyphs = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') {
      maxRowWidth = Math.max(maxRowWidth, cursorX);
      cursorX = 0;
      cursorY -= lineStep;
      continue;
    }
    if (ch === ' ') {
      cursorX += spaceAdvance;
      continue;
    }
    const code = text.codePointAt(i);
    if (code === undefined) continue;
    if (code > 0xffff) i++; // skip surrogate tail

    if (!font.hasChar(code)) {
      cursorX += spaceAdvance;
      continue;
    }

    const shape = font.getLayoutCharShape(code, size) ?? font.getCharShape(code, size);
    if (!shape) {
      cursorX += spaceAdvance;
      continue;
    }

    renderedGlyphs++;
    for (const poly of shape.polylines) {
      if (poly.length < 2) continue;
      const pts: Array<{ x: number; y: number }> = [];
      for (let k = 0; k < poly.length; k++) {
        pts.push({
          x: cursorX + poly[k].x * wf,
          y: cursorY + poly[k].y,
        });
      }
      polylines.push(pts);
    }

    const bbox = shape.bbox;
    const advX =
      shape.hasExplicitAdvance && shape.lastPoint && Number.isFinite(shape.lastPoint.x)
        ? Math.max(shape.lastPoint.x, bbox.maxX - bbox.minX + size * 0.14)
        : Math.max(size * 0.52, (bbox.maxX - bbox.minX) + size * 0.18);
    cursorX += advX * wf;
  }

  if (renderedGlyphs === 0 || polylines.length === 0) {
    return null;
  }

  maxRowWidth = Math.max(maxRowWidth, cursorX);
  return {
    polylines,
    totalWidth: maxRowWidth,
    height: size,
  };
}
