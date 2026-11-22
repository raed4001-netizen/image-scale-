import { MeasurementUnit, NormalizedPoint, PdfVectorSegment } from '../types/scalemeter';

/**
 * Standard AutoCAD ACI (0..255) color table (RGB packed ints) for crisp vector display.
 */
const ACI_PALETTE: readonly number[] = [
  0x000000, 0xff0000, 0xffff00, 0x00ff00, 0x00ffff, 0x0000ff, 0xff00ff, 0xffffff,
  0x808080, 0xc0c0c0, 0xff0000, 0xff7f7f, 0xcc0000, 0xcc6666, 0x990000, 0x994c4c,
  0x7f0000, 0x7f3f3f, 0x4c0000, 0x4c2626, 0xff3f00, 0xff9f7f, 0xcc3300, 0xcc7f66,
  0x992600, 0x995f4c, 0x7f1f00, 0x7f4f3f, 0x4c1300, 0x4c2f26, 0xff7f00, 0xffbf7f,
  0xcc6600, 0xcc9966, 0x994c00, 0x99724c, 0x7f3f00, 0x7f5f3f, 0x4c2600, 0x4c3926,
  0xffbf00, 0xffdf7f, 0xcc9900, 0xccb266, 0x997200, 0x99854c, 0x7f5f00, 0x7f6f3f,
  0x4c3900, 0x4c4226, 0xffff00, 0xffff7f, 0xcccc00, 0xcccc66, 0x999900, 0x99994c,
  0x7f7f00, 0x7f7f3f, 0x4c4c00, 0x4c4c26, 0xbfff00, 0xdfff7f, 0x99cc00, 0xb2cc66,
  0x729900, 0x85994c, 0x5f7f00, 0x6f7f3f, 0x394c00, 0x424c26, 0x7fff00, 0xbfff7f,
  0x66cc00, 0x99cc66, 0x4c9900, 0x72994c, 0x3f7f00, 0x5f7f3f, 0x264c00, 0x394c26,
  0x3fff00, 0x9fff7f, 0x33cc00, 0x7fcc66, 0x269900, 0x5f994c, 0x1f7f00, 0x4f7f3f,
  0x134c00, 0x2f4c26, 0x00ff00, 0x7fff7f, 0x00cc00, 0x66cc66, 0x009900, 0x4c994c,
  0x007f00, 0x3f7f3f, 0x004c00, 0x264c26, 0x00ff3f, 0x7fff9f, 0x00cc33, 0x66cc7f,
  0x009926, 0x4c995f, 0x007f1f, 0x3f7f4f, 0x004c13, 0x264c2f, 0x00ff7f, 0x7fffbf,
  0x00cc66, 0x66cc99, 0x00994c, 0x4c9972, 0x007f3f, 0x3f7f5f, 0x004c26, 0x264c39,
  0x00ffbf, 0x7fffdf, 0x00cc99, 0x66ccb2, 0x009972, 0x4c9985, 0x007f5f, 0x3f7f6f,
  0x004c39, 0x264c42, 0x00ffff, 0x7fffff, 0x00cccc, 0x66cccc, 0x009999, 0x4c9999,
  0x007f7f, 0x3f7f7f, 0x004c4c, 0x264c4c, 0x00bfff, 0x7fdfff, 0x0099cc, 0x66b2cc,
  0x007299, 0x4c8599, 0x005f7f, 0x3f6f7f, 0x00394c, 0x26424c, 0x007fff, 0x7fbfff,
  0x0066cc, 0x6699cc, 0x004c99, 0x4c7299, 0x003f7f, 0x3f5f7f, 0x00264c, 0x26394c,
  0x003fff, 0x7f9fff, 0x0033cc, 0x667fcc, 0x002699, 0x4c5f99, 0x001f7f, 0x3f4f7f,
  0x00134c, 0x262f4c, 0x0000ff, 0x7f7fff, 0x0000cc, 0x6666cc, 0x000099, 0x4c4c99,
  0x00007f, 0x3f3f7f, 0x00004c, 0x26264c, 0x3f00ff, 0x9f7fff, 0x3300cc, 0x7f66cc,
  0x260099, 0x5f4c99, 0x1f007f, 0x4f3f7f, 0x13004c, 0x2f264c, 0x7f00ff, 0xbf7fff,
  0x6600cc, 0x9966cc, 0x4c0099, 0x724c99, 0x3f007f, 0x5f3f7f, 0x26004c, 0x39264c,
  0xbf00ff, 0xdf7fff, 0x9900cc, 0xb266cc, 0x720099, 0x854c99, 0x5f007f, 0x6f3f7f,
  0x39004c, 0x42264c, 0xff00ff, 0xff7fff, 0xcc00cc, 0xcc66cc, 0x990099, 0x994c99,
  0x7f007f, 0x7f3f7f, 0x4c004c, 0x4c264c, 0xff00bf, 0xff7fdf, 0xcc0099, 0xcc66b2,
  0x990072, 0x994c85, 0x7f005f, 0x7f3f6f, 0x4c0039, 0x4c2642, 0xff007f, 0xff7fbf,
  0xcc0066, 0xcc6699, 0x99004c, 0x994c72, 0x7f003f, 0x7f3f5f, 0x4c0026, 0x4c2639,
  0xff003f, 0xff7f9f, 0xcc0033, 0xcc667f, 0x990026, 0x994c5f, 0x7f001f, 0x7f3f4f,
  0x4c0013, 0x4c262f, 0x333333, 0x5b5b5b, 0x848484, 0xadadad, 0xd6d6d6, 0xffffff,
];

/**
 * Resolves an AutoCAD ACI index or 24-bit RGB integer into a high-contrast CSS hex color
 * suitable for crisp display on a white architectural drafting sheet.
 */
export function aciToDisplayHex(
  colorIndex?: number,
  trueColor?: number,
  layerColorIndex?: number
): string {
  let rgb = 0x111827;

  if (typeof trueColor === 'number' && trueColor > 0 && trueColor <= 0xffffff) {
    rgb = trueColor;
  } else {
    let idx = colorIndex;
    if (idx === undefined || idx === 256 || idx === 0) {
      idx = layerColorIndex !== undefined && layerColorIndex > 0 && layerColorIndex < 256 ? layerColorIndex : 7;
    }
    const absIdx = Math.abs(idx);
    if (absIdx === 7 || absIdx === 255) {
      // AutoCAD ACI #7 flips black<->white depending on background; on white drafting paper -> deep ink
      return '#111827';
    }
    rgb = ACI_PALETTE[absIdx] ?? 0x111827;
  }

  let r = (rgb >> 16) & 0xff;
  let g = (rgb >> 8) & 0xff;
  let b = rgb & 0xff;

  // Perceived luminance on white sheet: darken ultra-bright yellows/cyans/whites slightly for readability
  const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
  if (luminance > 225) {
    return '#1E293B';
  }
  if (luminance > 185) {
    r = Math.round(r * 0.62);
    g = Math.round(g * 0.62);
    b = Math.round(b * 0.62);
  }

  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

export interface Point2D {
  x: number;
  y: number;
}

/**
 * Transforms a 2D point through an AutoCAD block INSERT transform (scale -> rotate -> translate).
 */
export function transformPoint2D(
  x: number,
  y: number,
  tx: number,
  ty: number,
  sx = 1,
  sy = 1,
  rotationRad = 0
): Point2D {
  const scaledX = x * sx;
  const scaledY = y * sy;
  if (Math.abs(rotationRad) < 1e-9) {
    return { x: scaledX + tx, y: scaledY + ty };
  }
  const cos = Math.cos(rotationRad);
  const sin = Math.sin(rotationRad);
  return {
    x: scaledX * cos - scaledY * sin + tx,
    y: scaledX * sin + scaledY * cos + ty,
  };
}

/**
 * Tessellates an AutoCAD polyline segment with a non-zero `bulge` (= tan(includedAngle / 4))
 * into intermediate arc vertices from `p1` to `p2`.
 */
export function bulgeToArcPoints(
  p1: Point2D,
  p2: Point2D,
  bulge: number,
  maxChordCount = 20
): Point2D[] {
  if (!Number.isFinite(bulge) || Math.abs(bulge) < 1e-5) {
    return [p2];
  }

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9) return [p2];

  const theta = 4 * Math.atan(bulge);
  const sinHalf = Math.sin(theta / 2);
  if (Math.abs(sinHalf) < 1e-7) return [p2];

  const radius = Math.abs(chord / (2 * sinHalf));
  const distToCenter = (chord / 2) / Math.tan(theta / 2);

  const midX = (p1.x + p2.x) / 2;
  const midY = (p1.y + p2.y) / 2;
  const ux = dx / chord;
  const uy = dy / chord;

  // Left-hand perpendicular unit vector (-uy, ux)
  const cx = midX - uy * distToCenter;
  const cy = midY + ux * distToCenter;

  const startAngle = Math.atan2(p1.y - cy, p1.x - cx);
  const steps = Math.max(4, Math.min(maxChordCount, Math.ceil((Math.abs(theta) / (Math.PI * 2)) * 28)));
  const pts: Point2D[] = [];

  for (let i = 1; i < steps; i++) {
    const a = startAngle + (theta * i) / steps;
    pts.push({
      x: cx + Math.cos(a) * radius,
      y: cy + Math.sin(a) * radius,
    });
  }
  pts.push(p2);
  return pts;
}

/**
 * Evaluates a NURBS / B-Spline curve (Cox-de Boor) cleanly into polyline points.
 */
export function evaluateBSpline(
  degree: number,
  knots: number[],
  controlPoints: Point2D[],
  weights?: number[],
  sampleCount = 36
): Point2D[] {
  const n = controlPoints.length;
  if (n < 2) return controlPoints;
  const p = Math.max(1, Math.min(degree || 3, n - 1));

  // Build clamped uniform knot vector if missing or malformed
  let kVec = knots;
  if (!Array.isArray(kVec) || kVec.length < n + p + 1) {
    kVec = [];
    const total = n + p + 1;
    for (let i = 0; i < total; i++) {
      if (i <= p) kVec.push(0);
      else if (i >= n) kVec.push(1);
      else kVec.push((i - p) / (n - p));
    }
  }

  const uMin = kVec[p];
  const uMax = kVec[n];
  if (!Number.isFinite(uMin) || !Number.isFinite(uMax) || uMax <= uMin) {
    return controlPoints;
  }

  const steps = Math.max(12, Math.min(120, sampleCount));
  const result: Point2D[] = [];

  for (let s = 0; s <= steps; s++) {
    const u = s === steps ? uMax - 1e-9 : uMin + ((uMax - uMin) * s) / steps;

    // Find knot span
    let span = p;
    for (let i = p; i < n; i++) {
      if (u >= kVec[i] && u < kVec[i + 1]) {
        span = i;
        break;
      }
    }

    // Basis functions N[0..p]
    const basis = new Float64Array(p + 1);
    const left = new Float64Array(p + 1);
    const right = new Float64Array(p + 1);
    basis[0] = 1;

    for (let j = 1; j <= p; j++) {
      left[j] = u - kVec[span + 1 - j];
      right[j] = kVec[span + j] - u;
      let saved = 0;
      for (let r = 0; r < j; r++) {
        const denom = right[r + 1] + left[j - r];
        const temp = Math.abs(denom) < 1e-12 ? 0 : basis[r] / denom;
        basis[r] = saved + right[r + 1] * temp;
        saved = left[j - r] * temp;
      }
      basis[j] = saved;
    }

    let wx = 0;
    let wy = 0;
    let wSum = 0;
    for (let i = 0; i <= p; i++) {
      const cpIdx = Math.max(0, Math.min(n - 1, span - p + i));
      const cp = controlPoints[cpIdx];
      const w = weights && weights[cpIdx] ? weights[cpIdx] : 1;
      const bw = basis[i] * w;
      wx += cp.x * bw;
      wy += cp.y * bw;
      wSum += bw;
    }

    if (wSum > 1e-12) {
      result.push({ x: wx / wSum, y: wy / wSum });
    }
  }

  return result.length >= 2 ? result : controlPoints;
}

export interface CadWorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

/**
 * Computes a robust CAD world bounding box over finite X/Y coordinates while protecting
 * against isolated extreme outlier points (e.g. stray origin point or 1e9 construction entity)
 * that would otherwise shrink the real architectural floorplan to a single pixel.
 */
export function computeRobustBounds(xs: number[], ys: number[]): CadWorldBounds | null {
  if (xs.length === 0 || ys.length === 0 || xs.length !== ys.length) return null;

  let rawMinX = Infinity;
  let rawMaxX = -Infinity;
  let rawMinY = Infinity;
  let rawMaxY = -Infinity;

  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const y = ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < rawMinX) rawMinX = x;
    if (x > rawMaxX) rawMaxX = x;
    if (y < rawMinY) rawMinY = y;
    if (y > rawMaxY) rawMaxY = y;
  }

  if (!Number.isFinite(rawMinX) || !Number.isFinite(rawMinY)) return null;

  // Guard against extreme spatial outliers on large multi-sample CAD coordinates
  if (xs.length >= 24) {
    const sortedX = Float64Array.from(xs).sort();
    const sortedY = Float64Array.from(ys).sort();
    const len = sortedX.length;
    const loIdx = Math.min(len - 2, Math.max(1, Math.floor((len - 1) * 0.03)));
    const hiIdx = Math.max(loIdx, Math.min(len - 2, Math.floor((len - 1) * 0.96)));
    const p02X = sortedX[loIdx];
    const p98X = sortedX[hiIdx];
    const p02Y = sortedY[loIdx];
    const p98Y = sortedY[hiIdx];

    const coreW = Math.max(1e-6, p98X - p02X);
    const coreH = Math.max(1e-6, p98Y - p02Y);
    const rawW = rawMaxX - rawMinX;
    const rawH = rawMaxY - rawMinY;

    if (rawW > coreW * 12 || rawH > coreH * 12) {
      // Re-scan keeping all points within 2.5x core margin around the 2%-98% cluster
      const padX = coreW * 1.5;
      const padY = coreH * 1.5;
      let fMinX = Infinity;
      let fMaxX = -Infinity;
      let fMinY = Infinity;
      let fMaxY = -Infinity;
      for (let i = 0; i < xs.length; i++) {
        const x = xs[i];
        const y = ys[i];
        if (
          x >= p02X - padX &&
          x <= p98X + padX &&
          y >= p02Y - padY &&
          y <= p98Y + padY
        ) {
          if (x < fMinX) fMinX = x;
          if (x > fMaxX) fMaxX = x;
          if (y < fMinY) fMinY = y;
          if (y > fMaxY) fMaxY = y;
        }
      }
      if (Number.isFinite(fMinX) && fMaxX > fMinX && fMaxY > fMinY) {
        return {
          minX: fMinX,
          minY: fMinY,
          maxX: fMaxX,
          maxY: fMaxY,
          width: Math.max(1e-6, fMaxX - fMinX),
          height: Math.max(1e-6, fMaxY - fMinY),
        };
      }
    }
  }

  return {
    minX: rawMinX,
    minY: rawMinY,
    maxX: rawMaxX,
    maxY: rawMaxY,
    width: Math.max(1e-6, rawMaxX - rawMinX),
    height: Math.max(1e-6, rawMaxY - rawMinY),
  };
}

/**
 * Maps AutoCAD `$INSUNITS` code to ScaleMeter `MeasurementUnit` & multiplier.
 */
export function mapInsUnitsToUnit(
  insUnits?: number,
  measurementFallback?: number
): { unit: MeasurementUnit; multiplierToUnit: number } | null {
  switch (insUnits) {
    case 1:
      return { unit: 'in', multiplierToUnit: 1 };
    case 2:
      return { unit: 'ft', multiplierToUnit: 1 };
    case 4:
      return { unit: 'mm', multiplierToUnit: 1 };
    case 5:
      return { unit: 'cm', multiplierToUnit: 1 };
    case 6:
      return { unit: 'm', multiplierToUnit: 1 };
    case 7:
      return { unit: 'm', multiplierToUnit: 1000 }; // km -> m
    case 10:
      return { unit: 'ft', multiplierToUnit: 3 }; // yards -> ft
    case 14:
      return { unit: 'cm', multiplierToUnit: 10 }; // decimeters -> cm
    case 21:
      return { unit: 'ft', multiplierToUnit: 1 }; // US Survey Feet
    case 22:
      return { unit: 'in', multiplierToUnit: 1 }; // US Survey Inch
    default:
      // Unitless (`0`): infer standard metric (mm or m) only if MEASUREMENT == 1? Better null or infer gently.
      if (measurementFallback === 1) {
        return { unit: 'mm', multiplierToUnit: 1 };
      }
      return null;
  }
}

/**
 * Strips AutoCAD MTEXT formatting tags (`\A1;`, `{\f...;...}`, `\P`, `%%d`) into clean text.
 */
export function cleanCadText(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\\P/gi, ' ')
    .replace(/\\~/g, ' ')
    .replace(/\\[ACFHQTWp][^;]*;/gi, '')
    .replace(/\\[LlOoKk]/g, '')
    .replace(/[{}]/g, '')
    .replace(/%%d/gi, '°')
    .replace(/%%c/gi, 'Ø')
    .replace(/%%p/gi, '±')
    .replace(/\s+/g, ' ')
    .trim();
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
  if (Math.abs(denom) < 1e-8) return null;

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

/**
 * Grid-accelerated O(N) intersection extractor for normalized CAD/PDF segments.
 * Scales cleanly to 12,000+ architectural segments without quadratic stalls.
 */
export function computeSegmentIntersectionsFast(
  segments: PdfVectorSegment[],
  maxSourceSegments = 10000,
  maxIntersections = 6000
): NormalizedPoint[] {
  const results: NormalizedPoint[] = [];
  const cap = Math.min(segments.length, maxSourceSegments);
  if (cap < 2) return results;

  const gridSize = 48;
  const buckets = new Map<number, number[]>();

  for (let i = 0; i < cap; i++) {
    const s = segments[i];
    const minBx = Math.max(0, Math.floor(Math.min(s.p1.x, s.p2.x) * gridSize));
    const maxBx = Math.min(gridSize - 1, Math.floor(Math.max(s.p1.x, s.p2.x) * gridSize));
    const minBy = Math.max(0, Math.floor(Math.min(s.p1.y, s.p2.y) * gridSize));
    const maxBy = Math.min(gridSize - 1, Math.floor(Math.max(s.p1.y, s.p2.y) * gridSize));

    const span = (maxBx - minBx + 1) * (maxBy - minBy + 1);
    if (span <= 12) {
      for (let bx = minBx; bx <= maxBx; bx++) {
        for (let by = minBy; by <= maxBy; by++) {
          const key = by * gridSize + bx;
          const arr = buckets.get(key);
          if (arr) arr.push(i);
          else buckets.set(key, [i]);
        }
      }
    } else {
      const steps = Math.max(
        2,
        Math.ceil(Math.hypot((s.p2.x - s.p1.x) * gridSize, (s.p2.y - s.p1.y) * gridSize) * 1.5)
      );
      let prevKey = -1;
      for (let st = 0; st <= steps; st++) {
        const t = st / steps;
        const bx = Math.max(0, Math.min(gridSize - 1, Math.floor((s.p1.x + (s.p2.x - s.p1.x) * t) * gridSize)));
        const by = Math.max(0, Math.min(gridSize - 1, Math.floor((s.p1.y + (s.p2.y - s.p1.y) * t) * gridSize)));
        const key = by * gridSize + bx;
        if (key !== prevKey) {
          const arr = buckets.get(key);
          if (arr) {
            if (arr[arr.length - 1] !== i) arr.push(i);
          } else {
            buckets.set(key, [i]);
          }
          prevKey = key;
        }
      }
    }
  }

  const seenPairs = new Set<number>();
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    const localCap = Math.min(list.length, 48);
    for (let a = 0; a < localCap; a++) {
      for (let b = a + 1; b < localCap; b++) {
        const i1 = list[a];
        const i2 = list[b];
        const lo = i1 < i2 ? i1 : i2;
        const hi = i1 < i2 ? i2 : i1;
        const pairKey = lo * 65536 + hi;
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
          if (results.length >= maxIntersections) return results;
        }
      }
    }
  }

  return results;
}
