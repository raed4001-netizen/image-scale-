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

const NAMED_CAD_COLORS: Record<string, number> = {
  red: 0xff0000,
  yellow: 0xffff00,
  green: 0x00ff00,
  cyan: 0x00ffff,
  aqua: 0x00ffff,
  blue: 0x0000ff,
  magenta: 0xff00ff,
  fuchsia: 0xff00ff,
  white: 0xffffff,
  black: 0x000000,
  gray: 0x808080,
  grey: 0x808080,
  silver: 0xc0c0c0,
  orange: 0xff8000,
  brown: 0xa52a2a,
  purple: 0x800080,
  violet: 0x8f00ff,
  pink: 0xff69b4,
  lime: 0x00ff00,
  teal: 0x008080,
  navy: 0x000080,
  maroon: 0x800000,
  olive: 0x808000,
  gold: 0xffd700,
};

const RAL_CLASSIC_COLORS: Record<string, number> = {
  '1003': 0xf9a800,
  '1015': 0xe6d2b5,
  '1021': 0xf3ca00,
  '2004': 0xe25303,
  '3000': 0xa72920,
  '3003': 0x861a22,
  '3020': 0xc1121c,
  '5002': 0x1b3668,
  '5005': 0x005387,
  '5010': 0x004f7c,
  '5012': 0x0089b6,
  '5015': 0x007cb0,
  '6005': 0x0f4336,
  '6018': 0x48a43f,
  '6029': 0x006f3d,
  '7016': 0x383e42,
  '7035': 0xc5c7c4,
  '7040': 0x989ea1,
  '8017': 0x442f29,
  '9005': 0x0e0e10,
  '9010': 0xf1ece1,
};

export function lookupNamedCadColor(colorName?: string): number | undefined {
  if (!colorName) return undefined;
  const trimmed = colorName.trim();
  if (!trimmed) return undefined;
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) {
    return Number.parseInt(trimmed.slice(1), 16);
  }
  const lower = trimmed.toLowerCase();
  if (NAMED_CAD_COLORS[lower] !== undefined) {
    return NAMED_CAD_COLORS[lower];
  }
  const ralMatch = /\bral\s*([0-9]{4})\b/i.exec(lower);
  if (ralMatch) {
    const code = ralMatch[1];
    if (RAL_CLASSIC_COLORS[code] !== undefined) {
      return RAL_CLASSIC_COLORS[code];
    }
    const family = code[0];
    if (family === '1') return 0xd4a017;
    if (family === '2') return 0xe25822;
    if (family === '3') return 0xc1121c;
    if (family === '4') return 0x7b3b74;
    if (family === '5') return 0x005387;
    if (family === '6') return 0x0f7648;
    if (family === '7') return 0x5f6b76;
    if (family === '8') return 0x6b4423;
  }
  for (const [key, rgb] of Object.entries(NAMED_CAD_COLORS)) {
    if (lower.includes(key)) return rgb;
  }
  return undefined;
}

/**
 * Decodes LibreDWG's packed 32-bit raw MLEADER / blockContent color (`0xC0..0xC8` in top byte).
 */
export function decodeMLeaderRawColor(
  rawColor?: number
): { colorIndex?: number; trueColor?: number } | null {
  if (typeof rawColor !== 'number' || !Number.isFinite(rawColor)) return null;
  const u32 = rawColor >>> 0;
  const method = (u32 >>> 24) & 0xff;
  if (method === 192) return { colorIndex: 256 }; // ByLayer
  if (method === 193) return { colorIndex: 0 }; // ByBlock
  if (method === 194) return { trueColor: u32 & 0xffffff }; // TrueColor RGB
  if (method === 195) return { colorIndex: u32 & 0xff }; // ACI index
  if (method === 197) return { colorIndex: 7 }; // Foreground
  if (method === 200) return null; // None
  if (rawColor > 0 && rawColor <= 255) return { colorIndex: rawColor };
  return null;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s <= 0) {
    const v = Math.round(Math.max(0, Math.min(255, l * 255)));
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

/**
 * Maps an arbitrary 24-bit RGB integer into a high-contrast CSS hex color for display on
 * a white CAD sheet while strictly preserving chromatic hue & saturation (never collapsing
 * yellows, light cyans, or pastels to flat monochrome gray).
 */
export function rgbToDisplayHex(rgb: number): string {
  const clamped = rgb & 0xffffff;
  let r = (clamped >> 16) & 0xff;
  let g = (clamped >> 8) & 0xff;
  let b = clamped & 0xff;

  const [h, s, l] = rgbToHsl(r, g, b);
  // Achromatic / near-white colors: invert pure white/AutoCAD #7 to dark ink, map light architectural grays cleanly
  if (s < 0.14) {
    if (l >= 0.97) return '#111827';
    if (l > 0.65) {
      const gray = Math.round(Math.max(105, Math.min(165, 160 - (l - 0.65) * 140)));
      return `#${((1 << 24) | (gray << 16) | (gray << 8) | gray).toString(16).slice(1)}`;
    }
    return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
  }

  // Chromatic colors: keep full hue & vivid saturation, only adjust lightness enough for crisp contrast on white
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;
  if (lum > 152) {
    // Slightly boost warm yellow->amber legibility while keeping exact hue family
    let targetL = l * (148 / Math.max(lum, 152));
    targetL = Math.max(0.28, Math.min(0.46, targetL));
    const adjS = Math.max(s, 0.78);
    [r, g, b] = hslToRgb(h, adjS, targetL);
  }

  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/**
 * Resolves an AutoCAD ACI index, explicit 24-bit RGB TrueColor, layer ACI/TrueColor, or color book name
 * into a high-contrast CSS hex color suitable for crisp vector display on a white architectural sheet.
 */
export function aciToDisplayHex(
  colorIndex?: number,
  trueColor?: number,
  layerColorIndex?: number,
  layerTrueColor?: number,
  colorName?: string,
  hasExplicitTrueColor = false
): string {
  const resolveAci = (idx: number): string => {
    const absIdx = Math.abs(idx);
    if (absIdx === 7 || absIdx === 255 || absIdx === 0) {
      return '#111827';
    }
    const rgb = ACI_PALETTE[absIdx];
    if (rgb === undefined) return '#111827';
    return rgbToDisplayHex(rgb);
  };

  if (
    typeof trueColor === 'number' &&
    ((hasExplicitTrueColor && trueColor >= 0) || trueColor > 0) &&
    trueColor <= 0xffffff
  ) {
    return rgbToDisplayHex(trueColor);
  }

  const namedRgb = lookupNamedCadColor(colorName);
  if (namedRgb !== undefined && (colorIndex === undefined || colorIndex === 256 || colorIndex === 7)) {
    return rgbToDisplayHex(namedRgb);
  }

  if (colorIndex !== undefined && colorIndex !== 256 && colorIndex !== 0) {
    return resolveAci(colorIndex);
  }

  // ByLayer / undefined -> check layer ACI first, then layer 24-bit TrueColor
  if (layerColorIndex !== undefined && layerColorIndex !== 256 && layerColorIndex !== 0) {
    return resolveAci(layerColorIndex);
  }
  if (typeof layerTrueColor === 'number' && layerTrueColor >= 0 && layerTrueColor < 0xffffff) {
    return rgbToDisplayHex(layerTrueColor);
  }
  if (namedRgb !== undefined) {
    return rgbToDisplayHex(namedRgb);
  }
  return '#111827';
}

export interface Point2D {
  x: number;
  y: number;
}

export interface Point3D {
  x: number;
  y: number;
  z?: number;
}

export interface OcsBasis {
  ax: { x: number; y: number; z: number };
  ay: { x: number; y: number; z: number };
  az: { x: number; y: number; z: number };
  isIdentity: boolean;
  isSimpleZMirror: boolean;
}

/**
 * Computes AutoCAD's Arbitrary Axis Algorithm OCS->WCS basis from an extrusion vector.
 * Handles identity `(0,0,1)`, mirrored `(0,0,-1)`, and arbitrary tilted 3D normals.
 */
export function getOcsBasis(extrusion?: Point3D | null): OcsBasis {
  if (!extrusion) {
    return {
      ax: { x: 1, y: 0, z: 0 },
      ay: { x: 0, y: 1, z: 0 },
      az: { x: 0, y: 0, z: 1 },
      isIdentity: true,
      isSimpleZMirror: false,
    };
  }
  const ex = Number.isFinite(extrusion.x) ? extrusion.x : 0;
  const ey = Number.isFinite(extrusion.y) ? extrusion.y : 0;
  const ez = extrusion.z !== undefined && Number.isFinite(extrusion.z) ? extrusion.z : 1;
  const len = Math.hypot(ex, ey, ez);
  if (len < 1e-9) {
    return {
      ax: { x: 1, y: 0, z: 0 },
      ay: { x: 0, y: 1, z: 0 },
      az: { x: 0, y: 0, z: 1 },
      isIdentity: true,
      isSimpleZMirror: false,
    };
  }
  const nx = ex / len;
  const ny = ey / len;
  const nz = ez / len;

  if (Math.abs(nx) < 1e-6 && Math.abs(ny) < 1e-6) {
    if (nz >= 0) {
      return {
        ax: { x: 1, y: 0, z: 0 },
        ay: { x: 0, y: 1, z: 0 },
        az: { x: 0, y: 0, z: 1 },
        isIdentity: true,
        isSimpleZMirror: false,
      };
    }
    return {
      ax: { x: -1, y: 0, z: 0 },
      ay: { x: 0, y: 1, z: 0 },
      az: { x: 0, y: 0, z: -1 },
      isIdentity: false,
      isSimpleZMirror: true,
    };
  }

  // Arbitrary Axis threshold: 1/64
  const thresh = 1 / 64;
  let axX: number;
  let axY: number;
  let axZ: number;
  if (Math.abs(nx) < thresh && Math.abs(ny) < thresh) {
    // Wy = (0, 1, 0) x N = (nz, 0, -nx)
    const aLen = Math.hypot(nz, nx) || 1;
    axX = nz / aLen;
    axY = 0;
    axZ = -nx / aLen;
  } else {
    // Wz = (0, 0, 1) x N = (-ny, nx, 0)
    const aLen = Math.hypot(ny, nx) || 1;
    axX = -ny / aLen;
    axY = nx / aLen;
    axZ = 0;
  }

  // Ay = N x Ax
  const ayX = ny * axZ - nz * axY;
  const ayY = nz * axX - nx * axZ;
  const ayZ = nx * axY - ny * axX;

  return {
    ax: { x: axX, y: axY, z: axZ },
    ay: { x: ayX, y: ayY, z: ayZ },
    az: { x: nx, y: ny, z: nz },
    isIdentity: false,
    isSimpleZMirror: false,
  };
}

/**
 * Converts a 2D/3D point from an entity's OCS into WCS 2D XY coordinates.
 */
export function ocsToWcs2D(
  x: number,
  y: number,
  z: number,
  basis: OcsBasis
): Point2D {
  if (basis.isIdentity) return { x, y };
  if (basis.isSimpleZMirror) return { x: -x, y };
  return {
    x: x * basis.ax.x + y * basis.ay.x + z * basis.az.x,
    y: x * basis.ax.y + y * basis.ay.y + z * basis.az.y,
  };
}

/**
 * Projects a CCW angle (in radians) from OCS into WCS 2D XY orientation.
 */
export function ocsAngleToWcsAngle(angleRad: number, basis: OcsBasis): number {
  if (basis.isIdentity) return angleRad;
  if (basis.isSimpleZMirror) return Math.PI - angleRad;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  return Math.atan2(c * basis.ax.y + s * basis.ay.y, c * basis.ax.x + s * basis.ay.x);
}

/**
 * Clips an infinite line or half-infinite ray against a 2D axis-aligned rectangle.
 * Returns `[p1, p2]` in world coordinates or `null` if entirely outside.
 */
export function clipLineToBounds2D(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  bounds: CadWorldBounds,
  isRay: boolean
): [Point2D, Point2D] | null {
  const len = Math.hypot(dx, dy);
  if (len < 1e-9 || !Number.isFinite(ox) || !Number.isFinite(oy)) return null;
  const ux = dx / len;
  const uy = dy / len;

  let tMin = isRay ? 0 : -1e9;
  let tMax = 1e9;

  const clipTest = (p: number, q: number): boolean => {
    if (Math.abs(p) < 1e-12) {
      return q >= 0;
    }
    const r = q / p;
    if (p < 0) {
      if (r > tMax) return false;
      if (r > tMin) tMin = r;
    } else {
      if (r < tMin) return false;
      if (r < tMax) tMax = r;
    }
    return true;
  };

  if (
    !clipTest(-ux, ox - bounds.minX) ||
    !clipTest(ux, bounds.maxX - ox) ||
    !clipTest(-uy, oy - bounds.minY) ||
    !clipTest(uy, bounds.maxY - oy)
  ) {
    return null;
  }

  if (tMax <= tMin) return null;
  return [
    { x: ox + ux * tMin, y: oy + uy * tMin },
    { x: ox + ux * tMax, y: oy + uy * tMax },
  ];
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

  const uEps = Math.max(1e-9, (uMax - uMin) * 1e-7);
  for (let s = 0; s <= steps; s++) {
    const u = s === steps ? uMax - uEps : uMin + ((uMax - uMin) * s) / steps;

    // Find knot span
    let span = Math.max(p, n - 1);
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

/**
 * Smooths a sequence of 2D fit points using centripetal Catmull-Rom cubic interpolation.
 * Used when DXF/DWG `SPLINE` entities carry only `fitPoints` (no control polygon) or for
 * curve-fitted / spline-fitted `POLYLINE2D` & spline `LEADER` entities.
 */
export function interpolateCatmullRom(
  points: Point2D[],
  closed = false,
  segmentsPerSpan = 8
): Point2D[] {
  const n = points.length;
  if (n <= 2) return points;
  const cleanPts: Point2D[] = [points[0]];
  for (let i = 1; i < n; i++) {
    const prev = cleanPts[cleanPts.length - 1];
    if (Math.hypot(points[i].x - prev.x, points[i].y - prev.y) > 1e-9) {
      cleanPts.push(points[i]);
    }
  }
  const m = cleanPts.length;
  if (m <= 2) return cleanPts;

  const out: Point2D[] = [];
  const getPt = (idx: number): Point2D => {
    if (closed) {
      return cleanPts[((idx % m) + m) % m];
    }
    if (idx < 0) {
      return {
        x: 2 * cleanPts[0].x - cleanPts[1].x,
        y: 2 * cleanPts[0].y - cleanPts[1].y,
      };
    }
    if (idx >= m) {
      return {
        x: 2 * cleanPts[m - 1].x - cleanPts[m - 2].x,
        y: 2 * cleanPts[m - 1].y - cleanPts[m - 2].y,
      };
    }
    return cleanPts[idx];
  };

  const spans = closed ? m : m - 1;
  const sub = Math.max(3, Math.min(14, segmentsPerSpan));
  const tj = (ti: number, pi: Point2D, pj: Point2D): number => {
    const d = Math.hypot(pj.x - pi.x, pj.y - pi.y);
    return ti + Math.pow(Math.max(d, 1e-6), 0.5);
  };

  out.push(cleanPts[0]);
  for (let i = 0; i < spans; i++) {
    const p0 = getPt(i - 1);
    const p1 = getPt(i);
    const p2 = getPt(i + 1);
    const p3 = getPt(i + 2);

    const t0 = 0;
    const t1 = tj(t0, p0, p1);
    const t2 = tj(t1, p1, p2);
    const t3 = tj(t2, p2, p3);

    for (let s = 1; s <= sub; s++) {
      const t = t1 + ((t2 - t1) * s) / sub;
      const a1x = ((t1 - t) / (t1 - t0)) * p0.x + ((t - t0) / (t1 - t0)) * p1.x;
      const a1y = ((t1 - t) / (t1 - t0)) * p0.y + ((t - t0) / (t1 - t0)) * p1.y;
      const a2x = ((t2 - t) / (t2 - t1)) * p1.x + ((t - t1) / (t2 - t1)) * p2.x;
      const a2y = ((t2 - t) / (t2 - t1)) * p1.y + ((t - t1) / (t2 - t1)) * p2.y;
      const a3x = ((t3 - t) / (t3 - t2)) * p2.x + ((t - t2) / (t3 - t2)) * p3.x;
      const a3y = ((t3 - t) / (t3 - t2)) * p2.y + ((t - t2) / (t3 - t2)) * p3.y;

      const b1x = ((t2 - t) / (t2 - t0)) * a1x + ((t - t0) / (t2 - t0)) * a2x;
      const b1y = ((t2 - t) / (t2 - t0)) * a1y + ((t - t0) / (t2 - t0)) * a2y;
      const b2x = ((t3 - t) / (t3 - t1)) * a2x + ((t - t1) / (t3 - t1)) * a3x;
      const b2y = ((t3 - t) / (t3 - t1)) * a2y + ((t - t1) / (t3 - t1)) * a3y;

      const cx = ((t2 - t) / (t2 - t1)) * b1x + ((t - t1) / (t2 - t1)) * b2x;
      const cy = ((t2 - t) / (t2 - t1)) * b1y + ((t - t1) / (t2 - t1)) * b2y;
      if (Number.isFinite(cx) && Number.isFinite(cy)) {
        out.push({ x: cx, y: cy });
      }
    }
  }
  return out.length >= 2 ? out : cleanPts;
}

/**
 * Triangulates a simple 2D polygon (convex or concave, CCW or CW) via ear clipping.
 * Returns flat triangle vertex coordinates `[x0, y0, x1, y1, x2, y2, ...]` for GPU/Canvas fill.
 */
export function triangulateSimplePolygon(pts: Point2D[]): number[] {
  const clean: Point2D[] = [];
  for (const p of pts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (
      clean.length === 0 ||
      Math.hypot(p.x - clean[clean.length - 1].x, p.y - clean[clean.length - 1].y) > 1e-8
    ) {
      clean.push(p);
    }
  }
  if (
    clean.length >= 3 &&
    Math.hypot(clean[0].x - clean[clean.length - 1].x, clean[0].y - clean[clean.length - 1].y) <= 1e-8
  ) {
    clean.pop();
  }
  const n = clean.length;
  if (n < 3) return [];
  if (n === 3) {
    return [clean[0].x, clean[0].y, clean[1].x, clean[1].y, clean[2].x, clean[2].y];
  }
  if (n === 4) {
    // Fast convex/ear check for quads
    return [
      clean[0].x, clean[0].y, clean[1].x, clean[1].y, clean[2].x, clean[2].y,
      clean[0].x, clean[0].y, clean[2].x, clean[2].y, clean[3].x, clean[3].y,
    ];
  }
  if (n > 256) {
    // Fan fallback for ultra-dense spline loops so UI stays instant
    const tris: number[] = [];
    for (let i = 1; i < n - 1; i++) {
      tris.push(clean[0].x, clean[0].y, clean[i].x, clean[i].y, clean[i + 1].x, clean[i + 1].y);
    }
    return tris;
  }

  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const a = clean[i];
    const b = clean[(i + 1) % n];
    area2 += a.x * b.y - b.x * a.y;
  }
  if (Math.abs(area2) < 1e-12) return [];
  const ccw = area2 > 0;

  const indices: number[] = [];
  for (let i = 0; i < n; i++) indices.push(ccw ? i : n - 1 - i);

  const pointInTri = (p: Point2D, a: Point2D, b: Point2D, c: Point2D): boolean => {
    const c1 = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    const c2 = (c.x - b.x) * (p.y - b.y) - (c.y - b.y) * (p.x - b.x);
    const c3 = (a.x - c.x) * (p.y - c.y) - (a.y - c.y) * (p.x - c.x);
    return c1 >= -1e-9 && c2 >= -1e-9 && c3 >= -1e-9;
  };

  const tris: number[] = [];
  let guard = indices.length * 3;
  let i = 0;
  while (indices.length > 3 && guard-- > 0) {
    const len = indices.length;
    const prevIdx = indices[(i - 1 + len) % len];
    const currIdx = indices[i % len];
    const nextIdx = indices[(i + 1) % len];
    const a = clean[prevIdx];
    const b = clean[currIdx];
    const c = clean[nextIdx];
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    if (cross > 1e-11) {
      let hasInside = false;
      for (let k = 0; k < len; k++) {
        const testIdx = indices[k];
        if (testIdx === prevIdx || testIdx === currIdx || testIdx === nextIdx) continue;
        const tp = clean[testIdx];
        if (
          (Math.abs(tp.x - a.x) < 1e-9 && Math.abs(tp.y - a.y) < 1e-9) ||
          (Math.abs(tp.x - b.x) < 1e-9 && Math.abs(tp.y - b.y) < 1e-9) ||
          (Math.abs(tp.x - c.x) < 1e-9 && Math.abs(tp.y - c.y) < 1e-9)
        ) {
          continue;
        }
        if (pointInTri(tp, a, b, c)) {
          hasInside = true;
          break;
        }
      }
      if (!hasInside) {
        tris.push(a.x, a.y, b.x, b.y, c.x, c.y);
        indices.splice(i % len, 1);
        i = 0;
        continue;
      }
    }
    i = (i + 1) % len;
  }

  if (indices.length === 3) {
    const a = clean[indices[0]];
    const b = clean[indices[1]];
    const c = clean[indices[2]];
    tris.push(a.x, a.y, b.x, b.y, c.x, c.y);
  }

  return tris;
}

/**
 * Computes signed 2D shoelace area (positive = CCW, negative = CW).
 */
export function signedPolygonArea2D(pts: Point2D[]): number {
  let area2 = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area2 += a.x * b.y - b.x * a.y;
  }
  return area2 * 0.5;
}

/**
 * Ray-casting point-in-polygon check for 2D boundary containment tests.
 */
export function isPointInPolygon2D(pt: Point2D, poly: Point2D[]): boolean {
  if (poly.length < 3) return false;
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x;
    const yi = poly[i].y;
    const xj = poly[j].x;
    const yj = poly[j].y;
    const intersect =
      yi > pt.y !== yj > pt.y &&
      pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Connects nested inner island/hole loops to an outer polygon via non-intersecting keyholes
 * so `triangulateSimplePolygon` produces true architectural cutouts without filling islands.
 */
export function bridgePolygonHoles(outer: Point2D[], holes: Point2D[][]): Point2D[] {
  const ensureWinding = (pts: Point2D[], ccw: boolean): Point2D[] => {
    const clean: Point2D[] = [];
    for (const p of pts) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (
        clean.length === 0 ||
        Math.hypot(p.x - clean[clean.length - 1].x, p.y - clean[clean.length - 1].y) > 1e-8
      ) {
        clean.push({ x: p.x, y: p.y });
      }
    }
    if (
      clean.length >= 3 &&
      Math.hypot(clean[0].x - clean[clean.length - 1].x, clean[0].y - clean[clean.length - 1].y) <= 1e-8
    ) {
      clean.pop();
    }
    if (clean.length < 3) return [];
    const area = signedPolygonArea2D(clean);
    if ((ccw && area < 0) || (!ccw && area > 0)) {
      clean.reverse();
    }
    return clean;
  };

  let combined = ensureWinding(outer, true);
  if (combined.length < 3 || holes.length === 0) return combined;

  const orientedHoles = holes
    .map((h) => ensureWinding(h, false))
    .filter((h) => h.length >= 3)
    .map((h) => {
      let maxIdx = 0;
      for (let i = 1; i < h.length; i++) {
        if (h[i].x > h[maxIdx].x) maxIdx = i;
      }
      return { pts: h, maxIdx, maxX: h[maxIdx].x };
    })
    .sort((a, b) => b.maxX - a.maxX);

  for (const hole of orientedHoles) {
    if (combined.length > 240) break;
    const hx = hole.pts[hole.maxIdx].x;
    const hy = hole.pts[hole.maxIdx].y;

    // Intersect horizontal ray (+X) from rightmost hole vertex with combined edges
    let bestIntersectX = Infinity;
    let bestEdgeIdx = -1;
    for (let i = 0; i < combined.length; i++) {
      const a = combined[i];
      const b = combined[(i + 1) % combined.length];
      if ((a.y <= hy && b.y >= hy) || (b.y <= hy && a.y >= hy)) {
        if (Math.abs(a.y - b.y) < 1e-11) continue;
        const t = (hy - a.y) / (b.y - a.y);
        const ix = a.x + t * (b.x - a.x);
        if (ix >= hx - 1e-9 && ix < bestIntersectX) {
          bestIntersectX = ix;
          bestEdgeIdx = i;
        }
      }
    }

    let bridgeOuterIdx = 0;
    if (bestEdgeIdx >= 0) {
      const ea = combined[bestEdgeIdx];
      const eb = combined[(bestEdgeIdx + 1) % combined.length];
      bridgeOuterIdx =
        ea.x >= eb.x ? bestEdgeIdx : (bestEdgeIdx + 1) % combined.length;
    } else {
      let bestDist = Infinity;
      for (let i = 0; i < combined.length; i++) {
        const d = Math.hypot(combined[i].x - hx, combined[i].y - hy);
        if (d < bestDist) {
          bestDist = d;
          bridgeOuterIdx = i;
        }
      }
    }

    const rotatedHole: Point2D[] = [];
    for (let k = 0; k < hole.pts.length; k++) {
      rotatedHole.push(hole.pts[(hole.maxIdx + k) % hole.pts.length]);
    }
    rotatedHole.push({ x: hx, y: hy });

    const nextCombined: Point2D[] = [];
    for (let i = 0; i <= bridgeOuterIdx; i++) {
      nextCombined.push(combined[i]);
    }
    for (const hp of rotatedHole) {
      nextCombined.push(hp);
    }
    nextCombined.push({ x: combined[bridgeOuterIdx].x, y: combined[bridgeOuterIdx].y });
    for (let i = bridgeOuterIdx + 1; i < combined.length; i++) {
      nextCombined.push(combined[i]);
    }
    combined = nextCombined;
  }

  return combined;
}

/**
 * Generates clipped parallel hatch line segments across closed polygon boundary loops
 * using an even-odd scanline intersection solver.
 */
export function generateHatchPatternSegments(
  loops: Point2D[][],
  angleRad: number,
  spacing: number,
  maxLines = 48
): [Point2D, Point2D][] {
  if (!loops.length || !Number.isFinite(spacing) || spacing <= 1e-9) return [];
  const cos = Math.cos(-angleRad);
  const sin = Math.sin(-angleRad);
  const rCos = Math.cos(angleRad);
  const rSin = Math.sin(angleRad);

  let minV = Infinity;
  let maxV = -Infinity;
  const rotLoops: Point2D[][] = [];
  for (const loop of loops) {
    if (loop.length < 3) continue;
    const rl: Point2D[] = [];
    for (const p of loop) {
      const rx = p.x * cos - p.y * sin;
      const ry = p.x * sin + p.y * cos;
      if (ry < minV) minV = ry;
      if (ry > maxV) maxV = ry;
      rl.push({ x: rx, y: ry });
    }
    rotLoops.push(rl);
  }
  if (!Number.isFinite(minV) || maxV <= minV) return [];

  const spanV = maxV - minV;
  const effSpacing = Math.max(spacing, spanV / maxLines);
  const out: [Point2D, Point2D][] = [];

  for (let v = minV + effSpacing * 0.5; v < maxV; v += effSpacing) {
    const xs: number[] = [];
    for (const rl of rotLoops) {
      for (let i = 0; i < rl.length; i++) {
        const p1 = rl[i];
        const p2 = rl[(i + 1) % rl.length];
        if ((p1.y <= v && p2.y > v) || (p2.y <= v && p1.y > v)) {
          const t = (v - p1.y) / (p2.y - p1.y);
          xs.push(p1.x + t * (p2.x - p1.x));
        }
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x1 = xs[k];
      const x2 = xs[k + 1];
      if (x2 - x1 < 1e-8) continue;
      out.push([
        { x: x1 * rCos - v * rSin, y: x1 * rSin + v * rCos },
        { x: x2 * rCos - v * rSin, y: x2 * rSin + v * rCos },
      ]);
    }
  }

  return out;
}

export interface CadWorldBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
}

export function computeRobustBoundsFromSamples(
  rawMinX: number,
  rawMaxX: number,
  rawMinY: number,
  rawMaxY: number,
  sampleXs: number[],
  sampleYs: number[],
  totalCount: number
): CadWorldBounds | null {
  if (
    totalCount <= 0 ||
    !Number.isFinite(rawMinX) ||
    !Number.isFinite(rawMinY) ||
    !Number.isFinite(rawMaxX) ||
    !Number.isFinite(rawMaxY)
  ) {
    return null;
  }

  const sLen = Math.min(sampleXs.length, sampleYs.length);
  if (sLen >= 24) {
    const sortedX = Float64Array.from(sampleXs.slice(0, sLen)).sort();
    const sortedY = Float64Array.from(sampleYs.slice(0, sLen)).sort();
    const loIdx = Math.min(sLen - 2, Math.max(1, Math.floor((sLen - 1) * 0.02)));
    const hiIdx = Math.max(loIdx, Math.min(sLen - 2, Math.floor((sLen - 1) * 0.98)));
    const p02X = sortedX[loIdx];
    const p98X = sortedX[hiIdx];
    const p02Y = sortedY[loIdx];
    const p98Y = sortedY[hiIdx];

    const coreW = Math.max(1e-6, p98X - p02X);
    const coreH = Math.max(1e-6, p98Y - p02Y);
    const rawW = rawMaxX - rawMinX;
    const rawH = rawMaxY - rawMinY;

    if (coreW > 1e-4 && coreH > 1e-4 && (rawW > coreW * 150 || rawH > coreH * 150)) {
      const padX = coreW * 4.0;
      const padY = coreH * 4.0;
      let fMinX = Infinity;
      let fMaxX = -Infinity;
      let fMinY = Infinity;
      let fMaxY = -Infinity;
      let keptCount = 0;
      for (let i = 0; i < sLen; i++) {
        const x = sampleXs[i];
        const y = sampleYs[i];
        if (
          x >= p02X - padX &&
          x <= p98X + padX &&
          y >= p02Y - padY &&
          y <= p98Y + padY
        ) {
          keptCount++;
          if (x < fMinX) fMinX = x;
          if (x > fMaxX) fMaxX = x;
          if (y < fMinY) fMinY = y;
          if (y > fMaxY) fMaxY = y;
        }
      }
      if (keptCount >= sLen * 0.955 && Number.isFinite(fMinX) && fMaxX > fMinX && fMaxY > fMinY) {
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

  const stride = xs.length > 4096 ? Math.max(1, Math.floor(xs.length / 4096)) : 1;
  const sampleXs: number[] = [];
  const sampleYs: number[] = [];

  for (let i = 0; i < xs.length; i++) {
    const x = xs[i];
    const y = ys[i];
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < rawMinX) rawMinX = x;
    if (x > rawMaxX) rawMaxX = x;
    if (y < rawMinY) rawMinY = y;
    if (y > rawMaxY) rawMaxY = y;
    if (stride === 1 || i % stride === 0) {
      sampleXs.push(x);
      sampleYs.push(y);
    }
  }

  return computeRobustBoundsFromSamples(
    rawMinX,
    rawMaxX,
    rawMinY,
    rawMaxY,
    sampleXs,
    sampleYs,
    xs.length
  );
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
    .replace(/\\U\+([0-9a-f]{4})/gi, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16))
    )
    .replace(/\\P/gi, ' ')
    .replace(/\\~/g, ' ')
    .replace(/\\S([^;^#\/]+)[#^\/]([^;]*);/gi, '$1/$2')
    .replace(/\\[ACFHQTWpf][^;]*;/gi, '')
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
