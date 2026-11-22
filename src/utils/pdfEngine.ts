import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  AiSuggestedScale,
  DetectedPdfScale,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfDimensionTextHint,
  PdfVectorSegment,
  ProjectSourceType,
  RenderedPage,
} from '../types/scalemeter';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedDocument {
  sourceType: ProjectSourceType;
  pageCount: number;
  pdfDoc?: pdfjsLib.PDFDocumentProxy;
  imageBitmap?: HTMLImageElement;
  cleanup: () => void;
}

const DIM_REGEX =
  /(\d+(?:[.,]\d+)?)\s*(mm|cm|m|in|ft|مم|سم|م|بوصة|قدم)\b/gi;

const SCALE_RATIO_REGEX =
  /\b1\s*[:/]\s*(1|2|5|10|20|25|50|75|100|125|150|200|250|300|400|500|1000|1250|2000)\b/i;

export function createCalibrationFromPdfRatio(
  ratio: number,
  pdfPointsWidth: number,
  canvasWidth: number,
  canvasHeight: number,
  projectId: string,
  pageIndex: number
): PageCalibration {
  const p1 = { x: 0.12, y: 0.92 };
  const p2 = { x: 0.32, y: 0.92 };
  // PDF standard point = 1/72 inch = 0.0254 / 72 meters on paper
  const spanPaperMeters = (p2.x - p1.x) * pdfPointsWidth * (0.0254 / 72);
  const realMeters = Math.max(0.001, spanPaperMeters * ratio);
  return {
    id: `${projectId}:${pageIndex}`,
    projectId,
    pageIndex,
    p1,
    p2,
    realLength: realMeters,
    unit: 'm',
    pageWidthPx: canvasWidth,
    pageHeightPx: canvasHeight,
    updatedAt: Date.now(),
  };
}

function mapTokenToUnit(rawUnit: string): MeasurementUnit {
  const u = rawUnit.toLowerCase();
  if (u === 'mm' || u === 'مم') return 'mm';
  if (u === 'cm' || u === 'سم') return 'cm';
  if (u === 'in' || u === 'بوصة') return 'in';
  if (u === 'ft' || u === 'قدم') return 'ft';
  return 'm';
}

function multiplyMatrices(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyMatrix(m: number[], x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

function segmentIntersection(
  a1: NormalizedPoint,
  a2: NormalizedPoint,
  b1: NormalizedPoint,
  b2: NormalizedPoint
): NormalizedPoint | null {
  const dax = a2.x - a1.x;
  const day = a2.y - a1.y;
  const dbx = b2.x - b1.x;
  const dby = b2.y - b1.y;
  const denom = dax * dby - day * dbx;
  if (Math.abs(denom) < 1e-8) return null; // parallel

  const t = ((b1.x - a1.x) * dby - (b1.y - a1.y) * dbx) / denom;
  const u = ((b1.x - a1.x) * day - (b1.y - a1.y) * dax) / denom;
  if (t >= 0.01 && t <= 0.99 && u >= 0.01 && u <= 0.99) {
    return {
      x: a1.x + t * dax,
      y: a1.y + t * day,
    };
  }
  return null;
}

function computeSegmentIntersections(segments: PdfVectorSegment[]): NormalizedPoint[] {
  const results: NormalizedPoint[] = [];
  const cap = Math.min(segments.length, 900);
  const gridSize = 16;
  const buckets = new Map<number, number[]>();

  for (let i = 0; i < cap; i++) {
    const s = segments[i];
    const minBx = Math.max(0, Math.floor(Math.min(s.p1.x, s.p2.x) * gridSize));
    const maxBx = Math.min(gridSize - 1, Math.floor(Math.max(s.p1.x, s.p2.x) * gridSize));
    const minBy = Math.max(0, Math.floor(Math.min(s.p1.y, s.p2.y) * gridSize));
    const maxBy = Math.min(gridSize - 1, Math.floor(Math.max(s.p1.y, s.p2.y) * gridSize));
    for (let bx = minBx; bx <= maxBx; bx++) {
      for (let by = minBy; by <= maxBy; by++) {
        const key = by * gridSize + bx;
        const arr = buckets.get(key);
        if (arr) arr.push(i);
        else buckets.set(key, [i]);
      }
    }
  }

  const seenPairs = new Set<number>();
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const i1 = list[a];
        const i2 = list[b];
        const lo = i1 < i2 ? i1 : i2;
        const hi = i1 < i2 ? i2 : i1;
        const pairKey = lo * 10000 + hi;
        if (seenPairs.has(pairKey)) continue;
        seenPairs.add(pairKey);

        const inter = segmentIntersection(
          segments[lo].p1,
          segments[lo].p2,
          segments[hi].p1,
          segments[hi].p2
        );
        if (inter) {
          results.push(inter);
          if (results.length >= 1200) return results;
        }
      }
    }
  }

  return results;
}

async function extractPdfVectorSegments(
  page: pdfjsLib.PDFPageProxy,
  viewport: pdfjsLib.PageViewport,
  canvasWidth: number,
  canvasHeight: number
): Promise<{ vectorSegments: PdfVectorSegment[]; intersections: NormalizedPoint[] }> {
  const segments: PdfVectorSegment[] = [];
  const OPS = pdfjsLib.OPS;

  const pushSegment = (ctm: number[], x1: number, y1: number, x2: number, y2: number) => {
    const full = multiplyMatrices(viewport.transform, ctm);
    const [vx1, vy1] = applyMatrix(full, x1, y1);
    const [vx2, vy2] = applyMatrix(full, x2, y2);
    const p1 = { x: vx1 / canvasWidth, y: vy1 / canvasHeight };
    const p2 = { x: vx2 / canvasWidth, y: vy2 / canvasHeight };
    if (
      p1.x < -0.05 ||
      p1.x > 1.05 ||
      p2.x < -0.05 ||
      p2.x > 1.05 ||
      p1.y < -0.05 ||
      p1.y > 1.05 ||
      p2.y < -0.05 ||
      p2.y > 1.05
    ) {
      return;
    }
    const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    if (len < 0.004) return;
    segments.push({
      p1: { x: Math.max(0, Math.min(1, p1.x)), y: Math.max(0, Math.min(1, p1.y)) },
      p2: { x: Math.max(0, Math.min(1, p2.x)), y: Math.max(0, Math.min(1, p2.y)) },
      lengthNorm: len,
    });
  };

  try {
    const opList = await page.getOperatorList();
    const stack: number[][] = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    let curX = 0;
    let curY = 0;
    let startX = 0;
    let startY = 0;

    for (let i = 0; i < opList.fnArray.length; i++) {
      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        stack.push([...ctm]);
      } else if (fn === OPS.restore) {
        ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = multiplyMatrices(ctm, args as number[]);
      } else if (fn === OPS.moveTo && args?.length >= 2) {
        curX = args[0];
        curY = args[1];
        startX = curX;
        startY = curY;
      } else if (fn === OPS.lineTo && args?.length >= 2) {
        pushSegment(ctm, curX, curY, args[0], args[1]);
        curX = args[0];
        curY = args[1];
      } else if (fn === OPS.closePath) {
        pushSegment(ctm, curX, curY, startX, startY);
        curX = startX;
        curY = startY;
      } else if (fn === OPS.rectangle && args?.length >= 4) {
        const [rx, ry, rw, rh] = args as number[];
        pushSegment(ctm, rx, ry, rx + rw, ry);
        pushSegment(ctm, rx + rw, ry, rx + rw, ry + rh);
        pushSegment(ctm, rx + rw, ry + rh, rx, ry + rh);
        pushSegment(ctm, rx, ry + rh, rx, ry);
      } else if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 2) {
        // pdfjs-dist v6 constructPath: args[0] = op code OR array of DrawOPS, args[1] = coords array
        const subOps = args[0];
        const coords = args[1];
        // Handle both old (ops array) and new (single op or coords buffer) formats safely
        if (Array.isArray(subOps) && Array.isArray(coords)) {
          let cIdx = 0;
          for (const sop of subOps) {
            if (sop === OPS.moveTo || sop === 13) {
              curX = coords[cIdx++];
              curY = coords[cIdx++];
              startX = curX;
              startY = curY;
            } else if (sop === OPS.lineTo || sop === 14) {
              const nx = coords[cIdx++];
              const ny = coords[cIdx++];
              pushSegment(ctm, curX, curY, nx, ny);
              curX = nx;
              curY = ny;
            } else if (sop === OPS.curveTo || sop === 15) {
              cIdx += 4;
              curX = coords[cIdx++];
              curY = coords[cIdx++];
            } else if (sop === OPS.curveTo2 || sop === OPS.curveTo3 || sop === 16 || sop === 17) {
              cIdx += 2;
              curX = coords[cIdx++];
              curY = coords[cIdx++];
            } else if (sop === OPS.closePath || sop === 18) {
              pushSegment(ctm, curX, curY, startX, startY);
              curX = startX;
              curY = startY;
            } else if (sop === OPS.rectangle || sop === 19) {
              const rx = coords[cIdx++];
              const ry = coords[cIdx++];
              const rw = coords[cIdx++];
              const rh = coords[cIdx++];
              pushSegment(ctm, rx, ry, rx + rw, ry);
              pushSegment(ctm, rx + rw, ry, rx + rw, ry + rh);
              pushSegment(ctm, rx + rw, ry + rh, rx, ry + rh);
              pushSegment(ctm, rx, ry + rh, rx, ry);
            }
          }
        } else if (
          coords &&
          Array.isArray(coords) &&
          coords[0] instanceof Float32Array
        ) {
          // pdfjs-dist v5/v6 DrawOPS packed Float32Array format: coords[0] = [DrawOPS, x, y, ...]
          const buf = coords[0] as Float32Array;
          let k = 0;
          while (k < buf.length) {
            const drawOp = buf[k++];
            if (drawOp === 0) {
              // DrawOPS.moveTo
              curX = buf[k++];
              curY = buf[k++];
              startX = curX;
              startY = curY;
            } else if (drawOp === 1) {
              // DrawOPS.lineTo
              const nx = buf[k++];
              const ny = buf[k++];
              pushSegment(ctm, curX, curY, nx, ny);
              curX = nx;
              curY = ny;
            } else if (drawOp === 2) {
              // DrawOPS.curveTo (6 floats)
              k += 4;
              curX = buf[k++];
              curY = buf[k++];
            } else if (drawOp === 3) {
              // DrawOPS.quadraticCurveTo (4 floats)
              k += 2;
              curX = buf[k++];
              curY = buf[k++];
            } else if (drawOp === 4) {
              // DrawOPS.closePath
              pushSegment(ctm, curX, curY, startX, startY);
              curX = startX;
              curY = startY;
            } else {
              break;
            }
          }
        }
      }

      if (segments.length >= 2500) break;
    }
  } catch {
    // Non-fatal fallback to raster snapping
  }

  // Deduplicate identical segments & sort longest-first
  const uniqueMap = new Map<string, PdfVectorSegment>();
  for (const s of segments) {
    const k1 = `${Math.round(s.p1.x * 500)},${Math.round(s.p1.y * 500)}`;
    const k2 = `${Math.round(s.p2.x * 500)},${Math.round(s.p2.y * 500)}`;
    const key = k1 < k2 ? `${k1}-${k2}` : `${k2}-${k1}`;
    if (!uniqueMap.has(key)) uniqueMap.set(key, s);
  }
  const deduped = Array.from(uniqueMap.values()).sort(
    (a, b) => b.lengthNorm - a.lengthNorm
  );
  const intersections = computeSegmentIntersections(deduped);

  return { vectorSegments: deduped, intersections };
}

/**
 * Local deterministic PDF recognition: pairs extracted dimension text tokens ("5.00 m", "240 mm")
 * with nearby parallel PDF vector lines to produce zero-latency scale/dimension suggestions.
 */
export function extractLocalPdfDimensionMatches(
  segments: PdfVectorSegment[],
  textHints: PdfDimensionTextHint[]
): AiSuggestedScale[] {
  if (!segments.length || !textHints.length) return [];

  const matches: AiSuggestedScale[] = [];
  for (const hint of textHints) {
    let bestSeg: PdfVectorSegment | null = null;
    let bestScore = Infinity;

    for (const seg of segments) {
      if (seg.lengthNorm < 0.04) continue;
      const mx = (seg.p1.x + seg.p2.x) / 2;
      const my = (seg.p1.y + seg.p2.y) / 2;
      const distToMid = Math.hypot(mx - hint.x, my - hint.y);
      if (distToMid > 0.14) continue;
      const score = distToMid - seg.lengthNorm * 0.08;
      if (score < bestScore) {
        bestScore = score;
        bestSeg = seg;
      }
    }

    if (bestSeg) {
      matches.push({
        label: hint.text,
        p1: bestSeg.p1,
        p2: bestSeg.p2,
        length: hint.numericValue,
        unit: hint.unit,
        confidence: Math.max(0.65, Math.min(0.98, 1 - bestScore * 4)),
      });
    }
  }

  return matches.slice(0, 6);
}

export async function loadDocumentFromBlob(
  blob: Blob,
  sourceType: ProjectSourceType
): Promise<LoadedDocument> {
  if (sourceType === 'PDF') {
    const buffer = await blob.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
    const pdfDoc = await loadingTask.promise;
    return {
      sourceType: 'PDF',
      pageCount: pdfDoc.numPages,
      pdfDoc,
      cleanup: () => {
        loadingTask.destroy().catch(() => {});
      },
    };
  }

  const url = URL.createObjectURL(blob);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to decode image'));
    image.src = url;
  });

  return {
    sourceType: 'IMAGE',
    pageCount: 1,
    imageBitmap: img,
    cleanup: () => {
      URL.revokeObjectURL(url);
    },
  };
}

export async function renderDocumentPage(
  doc: LoadedDocument,
  pageIndex: number,
  targetScale = 2.0
): Promise<RenderedPage> {
  if (doc.sourceType === 'PDF' && doc.pdfDoc) {
    const page = await doc.pdfDoc.getPage(pageIndex + 1);
    const baseViewport = page.getViewport({ scale: 1 });
    const maxDim = 2800;
    const clampedScale = Math.min(
      targetScale,
      maxDim / Math.max(baseViewport.width, baseViewport.height, 1)
    );
    const effectiveScale = Math.max(1.2, clampedScale);
    const viewport = page.getViewport({ scale: effectiveScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not create 2D canvas context');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    const textHints: PdfDimensionTextHint[] = [];
    let detectedPdfScale: DetectedPdfScale | null = null;
    try {
      const textContent = await page.getTextContent();
      const joinedTokens: string[] = [];
      for (const item of textContent.items) {
        if (!('str' in item) || !item.str) continue;
        const str = item.str.trim();
        if (!str) continue;
        joinedTokens.push(str);

        if (!detectedPdfScale) {
          const rm = SCALE_RATIO_REGEX.exec(str);
          if (rm) {
            const ratioVal = Number.parseInt(rm[1], 10);
            if (Number.isFinite(ratioVal) && ratioVal > 0) {
              detectedPdfScale = {
                ratio: ratioVal,
                label: `1:${ratioVal}`,
                sourceText: str,
              };
            }
          }
        }

        DIM_REGEX.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = DIM_REGEX.exec(str)) !== null) {
          const val = Number.parseFloat(match[1].replace(',', '.'));
          if (!Number.isFinite(val) || val <= 0) continue;
          const tx = item.transform;
          const [vx, vy] = viewport.convertToViewportPoint(tx[4], tx[5]);
          const nx = Math.max(0, Math.min(1, vx / Math.max(1, canvas.width)));
          const ny = Math.max(0, Math.min(1, vy / Math.max(1, canvas.height)));
          textHints.push({
            text: `${match[1]} ${match[2]}`,
            numericValue: val,
            unit: mapTokenToUnit(match[2]),
            x: nx,
            y: ny,
          });
        }
      }

      // Also check adjacent joined text (e.g. "Scale" "1" ":" "100")
      if (!detectedPdfScale && joinedTokens.length > 0) {
        const joined = joinedTokens.join(' ');
        const rm = SCALE_RATIO_REGEX.exec(joined);
        if (rm) {
          const ratioVal = Number.parseInt(rm[1], 10);
          if (Number.isFinite(ratioVal) && ratioVal > 0) {
            detectedPdfScale = {
              ratio: ratioVal,
              label: `1:${ratioVal}`,
              sourceText: rm[0],
            };
          }
        }
      }
    } catch {
      // Non-fatal
    }

    const { vectorSegments, intersections } = await extractPdfVectorSegments(
      page,
      viewport,
      canvas.width,
      canvas.height
    );

    return {
      pageIndex,
      width: canvas.width,
      height: canvas.height,
      pdfPointsWidth: baseViewport.width,
      pdfPointsHeight: baseViewport.height,
      detectedPdfScale,
      canvas,
      dataUrl: canvas.toDataURL('image/png'),
      textHints,
      vectorSegments,
      intersections,
    };
  }

  if (doc.sourceType === 'IMAGE' && doc.imageBitmap) {
    const img = doc.imageBitmap;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Could not create 2D canvas context');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return {
      pageIndex: 0,
      width: canvas.width,
      height: canvas.height,
      canvas,
      dataUrl: canvas.toDataURL('image/png'),
      textHints: [],
      vectorSegments: [],
      intersections: [],
    };
  }

  throw new Error('Invalid document state');
}

export async function generateThumbnailFromBlob(
  blob: Blob,
  sourceType: ProjectSourceType
): Promise<{ pageCount: number; thumbnailDataUrl: string }> {
  const doc = await loadDocumentFromBlob(blob, sourceType);
  try {
    const firstPage = await renderDocumentPage(doc, 0, 1.0);
    const maxThumbW = 480;
    const ratio = Math.min(1, maxThumbW / firstPage.width);
    const thumbCanvas = document.createElement('canvas');
    thumbCanvas.width = Math.round(firstPage.width * ratio);
    thumbCanvas.height = Math.round(firstPage.height * ratio);
    const ctx = thumbCanvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(firstPage.canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
    }
    return {
      pageCount: doc.pageCount,
      thumbnailDataUrl: thumbCanvas.toDataURL('image/jpeg', 0.84),
    };
  } finally {
    doc.cleanup();
  }
}
