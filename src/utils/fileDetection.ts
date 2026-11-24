import { ProjectSourceType } from '../types/scalemeter';

const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.avif', '.tif', '.tiff'];

/**
 * Inspects the first up-to-512 bytes of a file to identify PDF, AutoCAD DWG/DXF, or raster image
 * even when the filename lacks an extension (common with Android/iOS content URIs) or MIME is generic.
 */
export function sniffBlueprintSourceTypeFromHeader(headBytes?: Uint8Array): ProjectSourceType | null {
  if (!headBytes || headBytes.length < 4) return null;

  // PDF: "%PDF-"
  if (
    headBytes[0] === 0x25 &&
    headBytes[1] === 0x50 &&
    headBytes[2] === 0x44 &&
    headBytes[3] === 0x46
  ) {
    return 'PDF';
  }

  // Raster image signatures
  // PNG: 89 50 4E 47
  if (
    headBytes[0] === 0x89 &&
    headBytes[1] === 0x50 &&
    headBytes[2] === 0x4e &&
    headBytes[3] === 0x47
  ) {
    return 'IMAGE';
  }
  // JPEG: FF D8 FF
  if (headBytes[0] === 0xff && headBytes[1] === 0xd8 && headBytes[2] === 0xff) {
    return 'IMAGE';
  }
  // GIF: "GIF8"
  if (
    headBytes[0] === 0x47 &&
    headBytes[1] === 0x49 &&
    headBytes[2] === 0x46 &&
    headBytes[3] === 0x38
  ) {
    return 'IMAGE';
  }
  // BMP: "BM"
  if (headBytes[0] === 0x42 && headBytes[1] === 0x4d) {
    return 'IMAGE';
  }
  // WEBP: "RIFF....WEBP"
  if (
    headBytes.length >= 12 &&
    headBytes[0] === 0x52 &&
    headBytes[1] === 0x49 &&
    headBytes[2] === 0x46 &&
    headBytes[3] === 0x46 &&
    headBytes[8] === 0x57 &&
    headBytes[9] === 0x45 &&
    headBytes[10] === 0x42 &&
    headBytes[11] === 0x50
  ) {
    return 'IMAGE';
  }

  // Binary AutoCAD DWG: "AC10xx" (R13..R2024) or "AC1." (pre-R13) or "MC0.0" (R1.0)
  const asciiHead = new TextDecoder('utf-8', { fatal: false })
    .decode(headBytes.subarray(0, Math.min(4096, headBytes.length)))
    .replace(/^\uFEFF/, '');

  if (/^(AC10\d{2}|AC1\.|AC2\.|MC0\.0)/i.test(asciiHead)) {
    return 'DWG';
  }

  // Binary DXF: "AutoCAD Binary DXF"
  if (/^AutoCAD Binary DXF/i.test(asciiHead)) {
    return 'DWG';
  }

  // ASCII DXF: starts with 0\nSECTION or 999\n<comment>\n0\nSECTION (possibly whitespace-padded)
  if (
    /^(?:\s*999\r?\n[^\r\n]*\r?\n)*\s*0\r?\n\s*(?:SECTION|EOF|HEADER|TABLES|BLOCKS|ENTITIES)\b/i.test(
      asciiHead
    ) ||
    /\b0\r?\n\s*SECTION\b/i.test(asciiHead) ||
    asciiHead.includes('SECTION')
  ) {
    return 'DWG';
  }

  return null;
}

/**
 * Determines whether a CAD buffer should be parsed as ASCII/Binary DXF or binary DWG.
 */
export function isDxfBuffer(buffer: ArrayBuffer, filename?: string): boolean {
  const headLen = Math.min(4096, buffer.byteLength);
  if (headLen > 0) {
    const headBytes = new Uint8Array(buffer, 0, headLen);
    const headText = new TextDecoder('utf-8', { fatal: false })
      .decode(headBytes)
      .replace(/^\uFEFF/, '');

    // Explicit binary AutoCAD DWG signature always forces DWG binary parser
    if (/^(AC10\d{2}|AC1\.|AC2\.|MC0\.0)/i.test(headText)) {
      return false;
    }

    if (/^AutoCAD Binary DXF/i.test(headText)) {
      return true;
    }

    if (
      /^(?:\s*999\r?\n[^\r\n]*\r?\n)*\s*0\r?\n\s*(?:SECTION|EOF|LINE|LWPOLYLINE|CIRCLE)\b/i.test(
        headText
      ) ||
      /\b0\r?\n\s*SECTION\b/i.test(headText) ||
      headText.includes('SECTION')
    ) {
      return true;
    }
  }

  if (filename && filename.toLowerCase().endsWith('.dxf')) {
    return true;
  }

  return false;
}

/**
 * Classifies an imported file into PDF, DWG (AutoCAD DWG/DXF), or IMAGE.
 * Handles unfiltered mobile file pickers, drag-and-drop, generic `application/octet-stream`
 * MIME types, misleading `image/vnd.dwg` MIMEs, and extensionless Android/iOS content URIs.
 */
export function detectBlueprintSourceType(
  fileMeta: { name?: string; type?: string },
  headBytes?: Uint8Array,
  forcedType?: ProjectSourceType
): ProjectSourceType | null {
  const lowerName = (fileMeta.name || '').trim().toLowerCase();
  const lowerType = (fileMeta.type || '').trim().toLowerCase();

  // 1. Magic-byte sniffing wins for unambiguous file signatures (protects unfiltered picker)
  const sniffed = sniffBlueprintSourceTypeFromHeader(headBytes);
  if (sniffed) {
    return sniffed;
  }

  // 2. Explicit file extension
  if (lowerName.endsWith('.dwg') || lowerName.endsWith('.dxf') || lowerName.endsWith('.dwt')) {
    return 'DWG';
  }
  if (lowerName.endsWith('.pdf')) {
    return 'PDF';
  }
  if (IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext))) {
    return 'IMAGE';
  }

  // 3. MIME type (check CAD MIMEs BEFORE `image/*` because `image/vnd.dwg` starts with `image/`)
  if (/(dwg|dxf|dwt|acad|autocad)/i.test(lowerType)) {
    return 'DWG';
  }
  if (lowerType === 'application/pdf') {
    return 'PDF';
  }
  if (lowerType.startsWith('image/')) {
    return 'IMAGE';
  }

  // 4. Caller hint fallback (only when file name/bytes/MIME were inconclusive)
  return forcedType ?? null;
}
