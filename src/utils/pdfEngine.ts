import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  AiSuggestedScale,
  CadDetectedShape,
  CadTextAnnotation,
  DetectedPdfScale,
  EngineLoadProgress,
  HdViewportTile,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfDimensionTextHint,
  PdfOutlineItem,
  PdfVectorSegment,
  ProjectSourceType,
  RenderedPage,
} from '../types/scalemeter';
import { SpatialGridIndex, ViewportRoiPlan } from './spatialIndex';
import {
  buildDetectedShapeFromNormPoints,
  computeSegmentIntersectionsFast,
  extractConnectedVectorShapes,
} from './cadGeometry';
import {
  tessellateCubicBezierNorm,
  tessellateQuadraticBezierNorm,
} from './geometry';
import {
  buildRenderedDwgPage,
  computeDwgCanvasSize,
  DwgScene,
  getDwgLayoutScene,
  parseDwgBufferFast,
  renderDwgRegionRoi,
  renderDwgSceneToCanvas,
} from './dwgEngine';
import {
  AndroidCadDeviceTier,
  computeAndroidDwgExecutionPlan,
  detectBrowserAndroidCadCapabilities,
  isWebGLAvailableFast,
  renderDwgThumbnailFast2D,
} from './androidCadEngine';
import { computePdfTextNormalizedBounds } from './calloutBoxCropEngine';
import { getProjectDwgSceneCache } from './storage';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedDocument {
  sourceType: ProjectSourceType;
  pageCount: number;
  pdfDoc?: pdfjsLib.PDFDocumentProxy;
  imageBitmap?: HTMLImageElement;
  dwgScene?: DwgScene;
  outline?: PdfOutlineItem[];
  pageLabels?: string[] | null;
  cleanup: () => void;
}

const DIM_REGEX =
  /(\d+(?:[.,]\d+)?)\s*(mm|cm|m|in|ft|مم|سم|م|بوصة|قدم)\b/gi;

const SCALE_RATIO_REGEX =
  /\b1\s*[:/]\s*(1|2|5|10|15|20|25|30|40|50|75|100|125|150|200|250|300|400|500|750|1000|1250|1500|2000|2500|5000)\b/i;

const MAX_EXTRACTED_SEGMENTS = 24000;
const MAX_INTERSECTION_SOURCE_SEGMENTS = 10000;
const MAX_INTERSECTIONS = 6000;

export { tessellateCubicBezierNorm, tessellateQuadraticBezierNorm };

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

function computeSegmentIntersections(
  segments: PdfVectorSegment[],
  isMobileProfile = false
): NormalizedPoint[] {
  return computeSegmentIntersectionsFast(
    segments,
    isMobileProfile ? 4500 : MAX_INTERSECTION_SOURCE_SEGMENTS,
    isMobileProfile ? 2500 : MAX_INTERSECTIONS
  );
}

const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function extractPdfVectorSegments(
  page: pdfjsLib.PDFPageProxy,
  viewport: pdfjsLib.PageViewport,
  canvasWidth: number,
  canvasHeight: number,
  signal?: AbortSignal,
  onProgress?: (p: EngineLoadProgress) => void,
  isMobileProfile = false
): Promise<{
  vectorSegments: PdfVectorSegment[];
  vectorShapes: CadDetectedShape[];
  intersections: NormalizedPoint[];
}> {
  const maxExtractedSegments = isMobileProfile ? 12000 : MAX_EXTRACTED_SEGMENTS;
  const maxShapes = isMobileProfile ? 1500 : 3000;
  const yieldStride = isMobileProfile ? 1500 : 3000;
  const segments: PdfVectorSegment[] = [];
  const nativeShapes: CadDetectedShape[] = [];
  const OPS = pdfjsLib.OPS;
  const nonVisiblePathOps = new Set<number>([OPS.clip, OPS.eoClip, OPS.endPath]);
  let nativeShapeSeq = 0;

  const toNormPoint = (ctm: number[], x: number, y: number): NormalizedPoint => {
    const full = multiplyMatrices(viewport.transform, ctm);
    const [vx, vy] = applyMatrix(full, x, y);
    return { x: vx / canvasWidth, y: vy / canvasHeight };
  };

  let activePathPts: NormalizedPoint[] = [];
  const flushActivePath = (closed: boolean) => {
    if (activePathPts.length >= 3 && nativeShapes.length < 1800) {
      const inBounds = activePathPts.every(
        (p) => p.x >= -0.05 && p.x <= 1.05 && p.y >= -0.05 && p.y <= 1.05
      );
      if (inBounds) {
        const clamped = activePathPts.map((p) => ({
          x: Math.max(0, Math.min(1, p.x)),
          y: Math.max(0, Math.min(1, p.y)),
        }));
        const shape = buildDetectedShapeFromNormPoints(
          `pdf_native_${++nativeShapeSeq}`,
          clamped,
          closed
        );
        if (shape) nativeShapes.push(shape);
      }
    }
    activePathPts = [];
  };

  const pushRectShape = (ctm: number[], rx: number, ry: number, rw: number, rh: number) => {
    if (nativeShapes.length >= 1800) return;
    const pts = [
      toNormPoint(ctm, rx, ry),
      toNormPoint(ctm, rx + rw, ry),
      toNormPoint(ctm, rx + rw, ry + rh),
      toNormPoint(ctm, rx, ry + rh),
    ];
    if (pts.every((p) => p.x >= -0.05 && p.x <= 1.05 && p.y >= -0.05 && p.y <= 1.05)) {
      const clamped = pts.map((p) => ({
        x: Math.max(0, Math.min(1, p.x)),
        y: Math.max(0, Math.min(1, p.y)),
      }));
      const shape = buildDetectedShapeFromNormPoints(
        `pdf_native_${++nativeShapeSeq}`,
        clamped,
        true
      );
      if (shape) nativeShapes.push(shape);
    }
  };

  const pushNormSegment = (p1: NormalizedPoint, p2: NormalizedPoint, minLen = 0.0015) => {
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
    // Allow fine CAD linework down to 0.15% of page span (or finer on curve chords)
    if (len < minLen) return;
    segments.push({
      p1: { x: Math.max(0, Math.min(1, p1.x)), y: Math.max(0, Math.min(1, p1.y)) },
      p2: { x: Math.max(0, Math.min(1, p2.x)), y: Math.max(0, Math.min(1, p2.y)) },
      lengthNorm: len,
    });
  };

  const pushSegment = (ctm: number[], x1: number, y1: number, x2: number, y2: number) => {
    pushNormSegment(toNormPoint(ctm, x1, y1), toNormPoint(ctm, x2, y2), 0.0015);
  };

  const pushCubicBezier = (
    ctm: number[],
    x0: number,
    y0: number,
    cx1: number,
    cy1: number,
    cx2: number,
    cy2: number,
    x3: number,
    y3: number
  ) => {
    const pts = tessellateCubicBezierNorm(
      toNormPoint(ctm, x0, y0),
      toNormPoint(ctm, cx1, cy1),
      toNormPoint(ctm, cx2, cy2),
      toNormPoint(ctm, x3, y3)
    );
    let lastPushed = pts[0];
    for (let s = 1; s < pts.length; s++) {
      const nextPt = pts[s];
      const d = Math.hypot(nextPt.x - lastPushed.x, nextPt.y - lastPushed.y);
      if (d >= 0.0005 || s === pts.length - 1) {
        pushNormSegment(lastPushed, nextPt, 0.0005);
        activePathPts.push(nextPt);
        lastPushed = nextPt;
      }
    }
  };

  const pushQuadraticBezier = (
    ctm: number[],
    x0: number,
    y0: number,
    cx1: number,
    cy1: number,
    x2: number,
    y2: number
  ) => {
    const pts = tessellateQuadraticBezierNorm(
      toNormPoint(ctm, x0, y0),
      toNormPoint(ctm, cx1, cy1),
      toNormPoint(ctm, x2, y2)
    );
    let lastPushed = pts[0];
    for (let s = 1; s < pts.length; s++) {
      const nextPt = pts[s];
      const d = Math.hypot(nextPt.x - lastPushed.x, nextPt.y - lastPushed.y);
      if (d >= 0.0005 || s === pts.length - 1) {
        pushNormSegment(lastPushed, nextPt, 0.0005);
        activePathPts.push(nextPt);
        lastPushed = nextPt;
      }
    }
  };

  try {
    const opList = await page.getOperatorList();
    if (signal?.aborted) {
      return { vectorSegments: [], vectorShapes: [], intersections: [] };
    }

    const stack: number[][] = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    let curX = 0;
    let curY = 0;
    let startX = 0;
    let startY = 0;

    const totalOps = opList.fnArray.length;
    onProgress?.({
      percent: 18,
      stage: 'EXTRACTING_PDF_VECTORS',
      metrics: {
        entityCount: 0,
        totalEntities: totalOps > 0 ? totalOps : undefined,
      },
    });
    for (let i = 0; i < totalOps; i++) {
      if (i > 0 && i % yieldStride === 0) {
        if (signal?.aborted) return { vectorSegments: [], vectorShapes: [], intersections: [] };
        onProgress?.({
          percent: Math.min(82, 18 + Math.round((i / Math.max(1, totalOps)) * 64)),
          stage: 'EXTRACTING_PDF_VECTORS',
          metrics: {
            entityCount: i,
            totalEntities: totalOps,
            snapSegmentCount: segments.length,
          },
        });
        await yieldFrame();
      }

      const fn = opList.fnArray[i];
      const args = opList.argsArray[i];

      if (fn === OPS.save) {
        stack.push([...ctm]);
      } else if (fn === OPS.restore) {
        ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
      } else if (fn === OPS.paintFormXObjectBegin) {
        // AutoCAD / Revit PDFs nest blocks & floor xrefs in Form XObjects with local transform matrices
        stack.push([...ctm]);
        if (Array.isArray(args) && Array.isArray(args[0]) && args[0].length >= 6) {
          ctm = multiplyMatrices(ctm, args[0] as number[]);
        }
      } else if (fn === OPS.paintFormXObjectEnd) {
        ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
      } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
        ctm = multiplyMatrices(ctm, args as number[]);
      } else if (fn === OPS.moveTo && args?.length >= 2) {
        flushActivePath(false);
        curX = args[0];
        curY = args[1];
        startX = curX;
        startY = curY;
        activePathPts.push(toNormPoint(ctm, curX, curY));
      } else if (fn === OPS.lineTo && args?.length >= 2) {
        pushSegment(ctm, curX, curY, args[0], args[1]);
        curX = args[0];
        curY = args[1];
        activePathPts.push(toNormPoint(ctm, curX, curY));
      } else if (fn === OPS.curveTo && args?.length >= 6) {
        pushCubicBezier(ctm, curX, curY, args[0], args[1], args[2], args[3], args[4], args[5]);
        curX = args[4];
        curY = args[5];
      } else if (fn === OPS.curveTo2 && args?.length >= 4) {
        pushCubicBezier(ctm, curX, curY, curX, curY, args[0], args[1], args[2], args[3]);
        curX = args[2];
        curY = args[3];
      } else if (fn === OPS.curveTo3 && args?.length >= 4) {
        pushCubicBezier(ctm, curX, curY, args[0], args[1], args[2], args[3], args[2], args[3]);
        curX = args[2];
        curY = args[3];
      } else if (fn === OPS.closePath) {
        pushSegment(ctm, curX, curY, startX, startY);
        flushActivePath(true);
        curX = startX;
        curY = startY;
      } else if (fn === OPS.rectangle && args?.length >= 4) {
        flushActivePath(false);
        const [rx, ry, rw, rh] = args as number[];
        pushSegment(ctm, rx, ry, rx + rw, ry);
        pushSegment(ctm, rx + rw, ry, rx + rw, ry + rh);
        pushSegment(ctm, rx + rw, ry + rh, rx, ry + rh);
        pushSegment(ctm, rx, ry + rh, rx, ry);
        pushRectShape(ctm, rx, ry, rw, rh);
      } else if (fn === OPS.constructPath && Array.isArray(args) && args.length >= 2) {
        const subOps = args[0];
        const coords = args[1];
        // Skip invisible clipping rectangles/paths so they never pollute wall snapping
        if (typeof subOps === 'number' && nonVisiblePathOps.has(subOps)) {
          continue;
        }

        if (Array.isArray(subOps) && Array.isArray(coords)) {
          let cIdx = 0;
          for (const sop of subOps) {
            if (sop === OPS.moveTo || sop === 13) {
              flushActivePath(false);
              curX = coords[cIdx++];
              curY = coords[cIdx++];
              startX = curX;
              startY = curY;
              activePathPts.push(toNormPoint(ctm, curX, curY));
            } else if (sop === OPS.lineTo || sop === 14) {
              const nx = coords[cIdx++];
              const ny = coords[cIdx++];
              pushSegment(ctm, curX, curY, nx, ny);
              curX = nx;
              curY = ny;
              activePathPts.push(toNormPoint(ctm, curX, curY));
            } else if (sop === OPS.curveTo || sop === 15) {
              const cx1 = coords[cIdx++];
              const cy1 = coords[cIdx++];
              const cx2 = coords[cIdx++];
              const cy2 = coords[cIdx++];
              const nx = coords[cIdx++];
              const ny = coords[cIdx++];
              pushCubicBezier(ctm, curX, curY, cx1, cy1, cx2, cy2, nx, ny);
              curX = nx;
              curY = ny;
            } else if (sop === OPS.curveTo2 || sop === 16) {
              const cx2 = coords[cIdx++];
              const cy2 = coords[cIdx++];
              const nx = coords[cIdx++];
              const ny = coords[cIdx++];
              pushCubicBezier(ctm, curX, curY, curX, curY, cx2, cy2, nx, ny);
              curX = nx;
              curY = ny;
            } else if (sop === OPS.curveTo3 || sop === 17) {
              const cx1 = coords[cIdx++];
              const cy1 = coords[cIdx++];
              const nx = coords[cIdx++];
              const ny = coords[cIdx++];
              pushCubicBezier(ctm, curX, curY, cx1, cy1, nx, ny, nx, ny);
              curX = nx;
              curY = ny;
            } else if (sop === OPS.closePath || sop === 18) {
              pushSegment(ctm, curX, curY, startX, startY);
              flushActivePath(true);
              curX = startX;
              curY = startY;
            } else if (sop === OPS.rectangle || sop === 19) {
              flushActivePath(false);
              const rx = coords[cIdx++];
              const ry = coords[cIdx++];
              const rw = coords[cIdx++];
              const rh = coords[cIdx++];
              pushSegment(ctm, rx, ry, rx + rw, ry);
              pushSegment(ctm, rx + rw, ry, rx + rw, ry + rh);
              pushSegment(ctm, rx + rw, ry + rh, rx, ry + rh);
              pushSegment(ctm, rx, ry + rh, rx, ry);
              pushRectShape(ctm, rx, ry, rw, rh);
            }
          }
        } else if (coords && Array.isArray(coords) && coords[0] instanceof Float32Array) {
          // pdfjs-dist v5/v6 DrawOPS packed Float32Array format: coords[0] = [DrawOPS, x, y, ...]
          const buf = coords[0] as Float32Array;
          let k = 0;
          while (k < buf.length) {
            const drawOp = buf[k++];
            if (drawOp === 0) {
              flushActivePath(false);
              curX = buf[k++];
              curY = buf[k++];
              startX = curX;
              startY = curY;
              activePathPts.push(toNormPoint(ctm, curX, curY));
            } else if (drawOp === 1) {
              const nx = buf[k++];
              const ny = buf[k++];
              pushSegment(ctm, curX, curY, nx, ny);
              curX = nx;
              curY = ny;
              activePathPts.push(toNormPoint(ctm, curX, curY));
            } else if (drawOp === 2) {
              const cx1 = buf[k++];
              const cy1 = buf[k++];
              const cx2 = buf[k++];
              const cy2 = buf[k++];
              const nx = buf[k++];
              const ny = buf[k++];
              pushCubicBezier(ctm, curX, curY, cx1, cy1, cx2, cy2, nx, ny);
              curX = nx;
              curY = ny;
            } else if (drawOp === 3) {
              const cx1 = buf[k++];
              const cy1 = buf[k++];
              const nx = buf[k++];
              const ny = buf[k++];
              pushQuadraticBezier(ctm, curX, curY, cx1, cy1, nx, ny);
              curX = nx;
              curY = ny;
            } else if (drawOp === 4) {
              pushSegment(ctm, curX, curY, startX, startY);
              flushActivePath(true);
              curX = startX;
              curY = startY;
            } else {
              break;
            }
          }
        }
        flushActivePath(false);
      }

      if (segments.length >= maxExtractedSegments) break;
    }
    flushActivePath(false);
  } catch {
    // Non-fatal fallback to raster snapping
  }

  if (signal?.aborted) {
    return { vectorSegments: [], vectorShapes: [], intersections: [] };
  }

  // Deduplicate at 1/10000 sub-millimeter precision so double-wall CAD faces are preserved!
  const uniqueMap = new Map<string, PdfVectorSegment>();
  for (const s of segments) {
    const k1 = `${Math.round(s.p1.x * 10000)},${Math.round(s.p1.y * 10000)}`;
    const k2 = `${Math.round(s.p2.x * 10000)},${Math.round(s.p2.y * 10000)}`;
    if (k1 === k2) continue;
    const key = k1 < k2 ? `${k1}-${k2}` : `${k2}-${k1}`;
    if (!uniqueMap.has(key)) uniqueMap.set(key, s);
  }
  const deduped = Array.from(uniqueMap.values()).sort(
    (a, b) => b.lengthNorm - a.lengthNorm
  );
  const intersections = computeSegmentIntersections(deduped, isMobileProfile);
  const vectorShapes = extractConnectedVectorShapes(deduped, {
    existingShapes: nativeShapes,
    maxShapes,
  });

  return { vectorSegments: deduped, vectorShapes, intersections };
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

async function resolvePdfOutline(
  pdfDoc: pdfjsLib.PDFDocumentProxy
): Promise<PdfOutlineItem[]> {
  const results: PdfOutlineItem[] = [];
  try {
    const rawOutline = await pdfDoc.getOutline();
    if (!rawOutline || rawOutline.length === 0) return results;

    const walk = async (items: typeof rawOutline, depth = 0) => {
      for (const item of items) {
        if (results.length >= 120) return;
        let pageIndex: number | null = null;
        try {
          if (typeof item.dest === 'string') {
            const dest = await pdfDoc.getDestination(item.dest);
            if (Array.isArray(dest) && dest[0]) {
              pageIndex = await pdfDoc.getPageIndex(dest[0]);
            }
          } else if (Array.isArray(item.dest) && item.dest[0]) {
            pageIndex = await pdfDoc.getPageIndex(item.dest[0]);
          }
        } catch {
          // ignore unresolved bookmark
        }
        if (pageIndex !== null && item.title) {
          const prefix = depth > 0 ? `${'· '.repeat(Math.min(depth, 2))}` : '';
          results.push({ title: `${prefix}${item.title.trim()}`, pageIndex });
        }
        if (item.items && item.items.length > 0) {
          await walk(item.items, depth + 1);
        }
      }
    };

    await walk(rawOutline);
  } catch {
    // Outline optional
  }
  return results;
}

export async function loadDocumentFromBlob(
  blob: Blob,
  sourceType: ProjectSourceType,
  filename?: string,
  options?: {
    projectId?: string;
    onProgress?: (p: EngineLoadProgress) => void;
    isMobileProfile?: boolean;
    androidTier?: AndroidCadDeviceTier;
  }
): Promise<LoadedDocument> {
  const onProgress = options?.onProgress;

  if (sourceType === 'DWG') {
    if (options?.projectId) {
      const cachedScene = await getProjectDwgSceneCache(options.projectId, onProgress);
      if (cachedScene) {
        const pageLabels =
          cachedScene.layouts && cachedScene.layouts.length > 0
            ? cachedScene.layouts.map((l) => l.name)
            : null;
        return {
          sourceType: 'DWG',
          pageCount: Math.max(1, cachedScene.layouts?.length ?? 1),
          pageLabels,
          dwgScene: cachedScene,
          cleanup: () => {},
        };
      }
    }

    onProgress?.({
      percent: 2,
      stage: 'READING_DWG_BINARY',
      metrics: { fileSizeBytes: blob.size },
    });
    const buffer = await blob.arrayBuffer();
    const dwgScene = await parseDwgBufferFast(buffer, filename, '/wasm', onProgress, {
      isMobileProfile: options?.isMobileProfile,
      androidTier: options?.androidTier,
    });
    const pageLabels =
      dwgScene.layouts && dwgScene.layouts.length > 0
        ? dwgScene.layouts.map((l) => l.name)
        : null;
    return {
      sourceType: 'DWG',
      pageCount: Math.max(1, dwgScene.layouts?.length ?? 1),
      pageLabels,
      dwgScene,
      cleanup: () => {},
    };
  }

  if (sourceType === 'PDF') {
    let blobUrl: string | null = null;
    let loadingTask: pdfjsLib.PDFDocumentLoadingTask;
    let pdfDoc: pdfjsLib.PDFDocumentProxy;

    const attachPdfProgress = (task: pdfjsLib.PDFDocumentLoadingTask) => {
      task.onProgress = ({ loaded, total }: { loaded: number; total: number }) => {
        const denom = total > 0 ? total : Math.max(1, blob.size);
        const ratio = Math.min(1, Math.max(0, loaded / denom));
        onProgress?.({
          percent: 8 + Math.round(ratio * 64),
          stage: 'LOADING_PDF_STREAM',
          metrics: { fileSizeBytes: denom },
        });
      };
    };

    onProgress?.({
      percent: 8,
      stage: 'LOADING_PDF_STREAM',
      metrics: { fileSizeBytes: blob.size },
    });

    try {
      // Streaming via Blob URL avoids copying massive 100MB+ buffers across worker boundary
      // and enables page-on-demand byte fetching for huge multi-floor architectural PDFs.
      blobUrl = URL.createObjectURL(blob);
      loadingTask = pdfjsLib.getDocument({
        url: blobUrl,
        disableAutoFetch: true,
        disableStream: false,
        rangeChunkSize: 262144,
        enableXfa: false,
        verbosity: pdfjsLib.VerbosityLevel.ERRORS,
      });
      attachPdfProgress(loadingTask);
      pdfDoc = await loadingTask.promise;
    } catch {
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
        blobUrl = null;
      }
      const buffer = await blob.arrayBuffer();
      loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(buffer),
        enableXfa: false,
        verbosity: pdfjsLib.VerbosityLevel.ERRORS,
      });
      attachPdfProgress(loadingTask);
      pdfDoc = await loadingTask.promise;
    }

    onProgress?.({
      percent: 80,
      stage: 'READING_PDF_BOOKMARKS',
      metrics: { fileSizeBytes: blob.size, pageCount: pdfDoc.numPages },
    });

    const [outline, pageLabels] = await Promise.all([
      resolvePdfOutline(pdfDoc),
      pdfDoc.getPageLabels().catch(() => null),
    ]);

    onProgress?.({
      percent: 100,
      stage: 'READY',
      metrics: { fileSizeBytes: blob.size, pageCount: pdfDoc.numPages },
    });

    return {
      sourceType: 'PDF',
      pageCount: pdfDoc.numPages,
      pdfDoc,
      outline,
      pageLabels,
      cleanup: () => {
        loadingTask.destroy().catch(() => {});
        if (blobUrl) URL.revokeObjectURL(blobUrl);
      },
    };
  }

  onProgress?.({
    percent: 25,
    stage: 'DECODING_IMAGE',
    metrics: { fileSizeBytes: blob.size },
  });

  const url = URL.createObjectURL(blob);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to decode image'));
    image.src = url;
  });

  onProgress?.({
    percent: 100,
    stage: 'READY',
    metrics: { fileSizeBytes: blob.size, pageCount: 1 },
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

function computeBasePdfScale(
  baseViewportWidth: number,
  baseViewportHeight: number,
  targetScale: number,
  maxDim: number,
  minScale = 0.4
): number {
  const longestSide = Math.max(baseViewportWidth, baseViewportHeight, 1);
  const clamped = Math.min(targetScale, maxDim / longestSide);
  return Math.max(minScale, Math.min(clamped, maxDim / longestSide));
}

/**
 * Phase 1: Ultra-fast base page render (cancels cleanly, avoids expensive PNG base64 serialization)
 * so huge multi-floor architectural sheets appear immediately on screen.
 */
export async function renderDocumentPageFast(
  doc: LoadedDocument,
  pageIndex: number,
  options?: {
    targetScale?: number;
    maxDim?: number;
    signal?: AbortSignal;
    includeDataUrl?: boolean;
    fastCpuProxy?: boolean;
    maxProxyDrawBudget?: number;
  }
): Promise<RenderedPage> {
  const targetScale = options?.targetScale ?? 1.65;
  const maxDim = options?.maxDim ?? 1850;
  const signal = options?.signal;

  if (doc.sourceType === 'DWG' && doc.dwgScene) {
    const androidPlan = computeAndroidDwgExecutionPlan(detectBrowserAndroidCadCapabilities());
    const useFastProxy =
      options?.fastCpuProxy ??
      (androidPlan.isMobileProfile &&
        androidPlan.skipBaseCanvasRasterWhenWebGlLikely &&
        !options?.includeDataUrl &&
        isWebGLAvailableFast());
    const rendered = buildRenderedDwgPage(doc.dwgScene, Math.max(960, maxDim), pageIndex, {
      fastCpuProxy: useFastProxy,
      maxProxyDrawBudget: options?.maxProxyDrawBudget,
    });
    if (options?.includeDataUrl) {
      rendered.dataUrl = rendered.canvas.toDataURL('image/png');
    }
    return rendered;
  }

  if (doc.sourceType === 'PDF' && doc.pdfDoc) {
    const page = await doc.pdfDoc.getPage(pageIndex + 1);
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    const baseViewport = page.getViewport({ scale: 1 });
    const effectiveScale = computeBasePdfScale(
      baseViewport.width,
      baseViewport.height,
      targetScale,
      maxDim,
      0.38
    );
    const viewport = page.getViewport({ scale: effectiveScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create 2D canvas context');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const renderTask = page.render({
      canvasContext: ctx,
      viewport,
      canvas,
      intent: 'display',
    });

    const onAbort = () => {
      try {
        renderTask.cancel();
      } catch {
        // ignore
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      await renderTask.promise;
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }

    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');

    return {
      pageIndex,
      width: canvas.width,
      height: canvas.height,
      baseScale: effectiveScale,
      pdfPointsWidth: baseViewport.width,
      pdfPointsHeight: baseViewport.height,
      detectedPdfScale: null,
      canvas,
      dataUrl: options?.includeDataUrl ? canvas.toDataURL('image/png') : undefined,
      cadReady: false,
      textHints: [],
      vectorSegments: [],
      intersections: [],
    };
  }

  if (doc.sourceType === 'IMAGE' && doc.imageBitmap) {
    const img = doc.imageBitmap;
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not create 2D canvas context');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return {
      pageIndex: 0,
      width: canvas.width,
      height: canvas.height,
      baseScale: 1,
      canvas,
      dataUrl: options?.includeDataUrl ? canvas.toDataURL('image/png') : undefined,
      cadReady: true,
      textHints: [],
      vectorSegments: [],
      intersections: [],
    };
  }

  throw new Error('Invalid document state');
}

/**
 * Phase 2: Asynchronous non-blocking CAD intelligence extraction (text hints, scale ratios,
 * vector segments, intersections, and O(1) spatial hash index).
 */
export async function extractPageCadIntelligence(
  doc: LoadedDocument,
  rendered: RenderedPage,
  signal?: AbortSignal,
  onProgress?: (p: EngineLoadProgress) => void,
  isMobileProfile = false
): Promise<Partial<RenderedPage>> {
  if (doc.sourceType !== 'PDF' || !doc.pdfDoc) {
    return { cadReady: true };
  }

  onProgress?.({ percent: 8, stage: 'EXTRACTING_PDF_TEXT' });
  const page = await doc.pdfDoc.getPage(rendered.pageIndex + 1);
  if (signal?.aborted) return {};

  const scale = rendered.baseScale ?? 1.65;
  const viewport = page.getViewport({ scale });

  const textHints: PdfDimensionTextHint[] = [];
  const cadTextAnnotations: CadTextAnnotation[] = [];
  let detectedPdfScale: DetectedPdfScale | null = null;
  let pageTitle: string | undefined;

  try {
    const textContent = await page.getTextContent();
    if (signal?.aborted) return {};

    const joinedTokens: string[] = [];
    for (const item of textContent.items) {
      if (!('str' in item) || !item.str) continue;
      const str = item.str.trim();
      if (!str) continue;
      joinedTokens.push(str);
      if (
        (str.length >= 2 || /^[A-Za-z0-9\u0600-\u06FF]$/.test(str)) &&
        str.length <= 64 &&
        cadTextAnnotations.length < 6000
      ) {
        const tx = item.transform;
        const [vx, vy] = viewport.convertToViewportPoint(tx[4], tx[5]);
        const itemWidthPdf =
          'width' in item && typeof item.width === 'number' ? item.width : 0;
        const itemHeightPdf =
          'height' in item && typeof item.height === 'number' ? item.height : 0;
        const exactBounds = computePdfTextNormalizedBounds({
          transform: tx,
          itemWidthPdf,
          itemHeightPdf,
          convertToViewportPoint: (px, py) => viewport.convertToViewportPoint(px, py),
          pageWidthPx: rendered.width,
          pageHeightPx: rendered.height,
        });
        cadTextAnnotations.push({
          text: str,
          x: Math.max(0, Math.min(1, vx / Math.max(1, rendered.width))),
          y: Math.max(0, Math.min(1, vy / Math.max(1, rendered.height))),
          ...(exactBounds
            ? {
                bounds: {
                  minX: exactBounds.minX,
                  minY: exactBounds.minY,
                  maxX: exactBounds.maxX,
                  maxY: exactBounds.maxY,
                },
                align: exactBounds.align,
                heightNorm: exactBounds.heightNorm,
                rotationRad: exactBounds.rotationRad,
              }
            : {}),
        });
      }

      if (!pageTitle && str.length >= 4 && str.length <= 64 && /[a-zA-Z\u0600-\u06FF]/.test(str)) {
        if (/sheet|floor|plan|level|section|detail|elevation|طابق|مخطط|مسقط|قطاع/i.test(str)) {
          pageTitle = str;
        }
      }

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
        const nx = Math.max(0, Math.min(1, vx / Math.max(1, rendered.width)));
        const ny = Math.max(0, Math.min(1, vy / Math.max(1, rendered.height)));
        textHints.push({
          text: `${match[1]} ${match[2]}`,
          numericValue: val,
          unit: mapTokenToUnit(match[2]),
          x: nx,
          y: ny,
        });
      }
    }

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

  if (signal?.aborted) return {};

  const { vectorSegments, vectorShapes, intersections } = await extractPdfVectorSegments(
    page,
    viewport,
    rendered.width,
    rendered.height,
    signal,
    onProgress,
    isMobileProfile
  );

  if (signal?.aborted) return {};

  onProgress?.({
    percent: 94,
    stage: 'INDEXING_SPATIAL_GRID',
    metrics: {
      snapSegmentCount: vectorSegments.length,
      intersectionCount: intersections.length,
    },
  });

  const spatialIndex = new SpatialGridIndex(vectorSegments, intersections, { gridSize: 64 });

  onProgress?.({
    percent: 100,
    stage: 'READY',
    metrics: {
      snapSegmentCount: vectorSegments.length,
      intersectionCount: intersections.length,
    },
  });

  return {
    detectedPdfScale,
    pageTitle,
    textHints,
    cadTextAnnotations,
    vectorSegments,
    vectorShapes,
    intersections,
    spatialIndex,
    cadReady: true,
  };
}

/**
 * Full synchronous-style renderDocumentPage kept for high-res exports and callers that need
 * everything at once.
 */
export async function renderDocumentPage(
  doc: LoadedDocument,
  pageIndex: number,
  targetScale = 2.0
): Promise<RenderedPage> {
  const rendered = await renderDocumentPageFast(doc, pageIndex, {
    targetScale,
    maxDim: 3400,
    includeDataUrl: false,
  });
  const intel = await extractPageCadIntelligence(doc, rendered);
  return { ...rendered, ...intel };
}

/**
 * Renders ONLY the visible zoomed ROI of a PDF page at crisp Hi-DPI resolution
 * so deep zooming (up to 3200%) keeps every dimension number and hairline vector razor sharp
 * without allocating multi-hundred-megabyte full-page canvases.
 */
export async function renderPdfRegionRoi(
  doc: LoadedDocument,
  pageIndex: number,
  plan: ViewportRoiPlan,
  signal?: AbortSignal,
  dwgOptions?: {
    skipLines?: boolean;
    transparentBg?: boolean;
    darkTheme?: boolean;
    lineWeight?: number;
    hiddenLayerIndices?: ReadonlySet<number>;
  }
): Promise<HdViewportTile | null> {
  if (doc.sourceType === 'DWG' && doc.dwgScene) {
    if (signal?.aborted) return null;
    return renderDwgRegionRoi(getDwgLayoutScene(doc.dwgScene, pageIndex), pageIndex, plan, dwgOptions);
  }

  if (doc.sourceType !== 'PDF' || !doc.pdfDoc) return null;

  const page = await doc.pdfDoc.getPage(pageIndex + 1);
  if (signal?.aborted) return null;

  const viewport = page.getViewport({ scale: plan.targetPdfScale });
  const offsetX = plan.normX * viewport.width;
  const offsetY = plan.normY * viewport.height;

  const canvas = document.createElement('canvas');
  canvas.width = plan.canvasWidth;
  canvas.height = plan.canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvasContext: ctx,
    viewport,
    transform: [1, 0, 0, 1, -offsetX, -offsetY],
    canvas,
    intent: 'display',
  });

  const onAbort = () => {
    try {
      renderTask.cancel();
    } catch {
      // ignore
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await renderTask.promise;
  } catch (err) {
    if (signal?.aborted) return null;
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('cancel')) return null;
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  if (signal?.aborted) return null;

  return {
    pageIndex,
    baseX: plan.baseX,
    baseY: plan.baseY,
    baseW: plan.baseW,
    baseH: plan.baseH,
    normX: plan.normX,
    normY: plan.normY,
    normW: plan.normW,
    normH: plan.normH,
    canvas,
    pdfScale: plan.targetPdfScale,
  };
}

export interface RenderedLoupePatch {
  pageIndex: number;
  sourceType: ProjectSourceType;
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  canvas: HTMLCanvasElement;
  canvasWidth: number;
  canvasHeight: number;
  pdfScale: number;
}

/**
 * Renders a compact overscanned HD patch for the Precision Magnifier Loupe on PDF and DWG files
 * so zoomed touch aiming delivers native-DPR crisp linework, fills, and text labels.
 */
export async function renderDocumentLoupePatch(
  doc: LoadedDocument,
  pageIndex: number,
  plan: {
    normX: number;
    normY: number;
    normW: number;
    normH: number;
    canvasWidth: number;
    canvasHeight: number;
    targetPdfScale: number;
  },
  signal?: AbortSignal,
  dwgOptions?: {
    darkTheme?: boolean;
    lineWeight?: number;
    hiddenLayerIndices?: ReadonlySet<number>;
  }
): Promise<RenderedLoupePatch | null> {
  if (signal?.aborted) return null;

  if (doc.sourceType === 'DWG' && doc.dwgScene) {
    const layoutScene = getDwgLayoutScene(doc.dwgScene, pageIndex);
    const canvas = renderDwgSceneToCanvas(
      layoutScene,
      plan.canvasWidth,
      plan.canvasHeight,
      {
        normX: plan.normX,
        normY: plan.normY,
        normW: plan.normW,
        normH: plan.normH,
      },
      1.05,
      dwgOptions
    );
    return {
      pageIndex,
      sourceType: 'DWG',
      normX: plan.normX,
      normY: plan.normY,
      normW: plan.normW,
      normH: plan.normH,
      canvas,
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      pdfScale: plan.targetPdfScale,
    };
  }

  if (doc.sourceType !== 'PDF' || !doc.pdfDoc) return null;

  const page = await doc.pdfDoc.getPage(pageIndex + 1);
  if (signal?.aborted) return null;

  const viewport = page.getViewport({ scale: plan.targetPdfScale });
  const offsetX = plan.normX * viewport.width;
  const offsetY = plan.normY * viewport.height;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, plan.canvasWidth);
  canvas.height = Math.max(1, plan.canvasHeight);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvasContext: ctx,
    viewport,
    transform: [1, 0, 0, 1, -offsetX, -offsetY],
    canvas,
    intent: 'display',
  });

  const onAbort = () => {
    try {
      renderTask.cancel();
    } catch {
      // ignore
    }
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    await renderTask.promise;
  } catch (err) {
    if (signal?.aborted) return null;
    const msg = err instanceof Error ? err.message : '';
    if (msg.toLowerCase().includes('cancel')) return null;
    throw err;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }

  if (signal?.aborted) return null;

  return {
    pageIndex,
    sourceType: 'PDF',
    normX: plan.normX,
    normY: plan.normY,
    normW: plan.normW,
    normH: plan.normH,
    canvas,
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
    pdfScale: plan.targetPdfScale,
  };
}

/**
 * Lightweight page thumbnail renderer for the Multi-Floor Page Navigator drawer & Projects Hub.
 */
export async function renderPageThumbnail(
  doc: LoadedDocument,
  pageIndex: number,
  maxWidth = 180,
  options?: { maxDrawBudget?: number }
): Promise<string> {
  if (doc.sourceType === 'DWG' && doc.dwgScene) {
    const targetScene = getDwgLayoutScene(doc.dwgScene, pageIndex);
    const { width, height } = computeDwgCanvasSize(targetScene.aspectRatio, maxWidth);
    const defaultHidden = new Set<number>();
    for (const l of targetScene.layers ?? []) {
      if (!l.defaultVisible) defaultHidden.add(l.index);
    }
    const androidPlan = computeAndroidDwgExecutionPlan(detectBrowserAndroidCadCapabilities());
    const canvas = renderDwgThumbnailFast2D(targetScene, width, height, {
      hiddenLayerIndices: defaultHidden.size > 0 ? defaultHidden : undefined,
      maxDrawBudget: options?.maxDrawBudget ?? androidPlan.lightweightThumbnailMaxSegments,
    });
    return canvas.toDataURL('image/jpeg', 0.84);
  }

  if (doc.sourceType === 'PDF' && doc.pdfDoc) {
    const page = await doc.pdfDoc.getPage(pageIndex + 1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(1.0, maxWidth / Math.max(1, base.width));
    const vp = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp, canvas, intent: 'display' }).promise;
    return canvas.toDataURL('image/jpeg', 0.76);
  }

  if (doc.sourceType === 'IMAGE' && doc.imageBitmap) {
    const img = doc.imageBitmap;
    const ratio = Math.min(1, maxWidth / Math.max(1, img.naturalWidth || img.width));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((img.naturalWidth || img.width) * ratio));
    canvas.height = Math.max(1, Math.round((img.naturalHeight || img.height) * ratio));
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.78);
  }

  return '';
}

export async function generateThumbnailFromBlob(
  blob: Blob,
  sourceType: ProjectSourceType,
  filename?: string
): Promise<{ pageCount: number; thumbnailDataUrl: string }> {
  const doc = await loadDocumentFromBlob(blob, sourceType, filename);
  try {
    // Fast direct thumbnail render: skips full-res PNG serialization, text extraction, and vector parsing
    const thumbnailDataUrl = await renderPageThumbnail(doc, 0, 480);
    return {
      pageCount: doc.pageCount,
      thumbnailDataUrl,
    };
  } finally {
    doc.cleanup();
  }
}
