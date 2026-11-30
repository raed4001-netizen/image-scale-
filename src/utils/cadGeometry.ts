import {
  AppLanguage,
  CadDetectedShape,
  CadLayerFilterTab,
  CadLayerInfo,
  CadShapeSourceKind,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  ShapeBreakdownSummary,
  ShapeCurveMetrics,
  ShapeEdgeBreakdown,
} from '../types/scalemeter';
import {
  computePolygonMetrics,
  computePolylineMetrics,
  formatDistanceLabel,
  formatNumeric,
  getScaleFactorPerHeight,
  pixelDistance,
} from './geometry';
import { TRANSLATIONS } from '../i18n/translations';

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
  if (
    closed &&
    cleanPts.length >= 3 &&
    Math.hypot(
      cleanPts[cleanPts.length - 1].x - cleanPts[0].x,
      cleanPts[cleanPts.length - 1].y - cleanPts[0].y
    ) <= 1e-8
  ) {
    cleanPts.pop();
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

export interface CadDimensionScaleSample {
  worldSpan: number;
  measuredValue?: number;
  rawText?: string;
}

export interface CadInferredScaleResult {
  unit: MeasurementUnit;
  multiplierToUnit: number;
  scaleLabel: string;
}

const EXPLICIT_DIM_UNIT_RE =
  /(\d+(?:[.,]\d+)?)\s*(mm|cm|m|in|ft|مم|سم|م|بوصة|قدم)\b/i;

function normalizeExplicitUnitToken(token: string): MeasurementUnit | null {
  const low = token.trim().toLowerCase();
  if (low === 'mm' || low === 'مم') return 'mm';
  if (low === 'cm' || low === 'سم') return 'cm';
  if (low === 'm' || low === 'م') return 'm';
  if (low === 'in' || low === 'بوصة') return 'in';
  if (low === 'ft' || low === 'قدم') return 'ft';
  return null;
}

/**
 * Infers real-world CAD unit and scale ratio for DWG/DXF files, including Paper Space
 * viewport magnification (`dominantVpScale`) and unitless (`$INSUNITS === 0`) drawings.
 */
export function inferCadUnitAndScale(params: {
  insUnitsCode?: number;
  measurementFlag?: number;
  dimLfac?: number;
  boundsWidth: number;
  boundsHeight: number;
  isPaperSpace?: boolean;
  dominantVpScale?: number | null;
  dimensionSamples?: CadDimensionScaleSample[];
  explicitTextUnits?: MeasurementUnit[];
}): CadInferredScaleResult | null {
  const {
    insUnitsCode = 0,
    measurementFlag,
    dimLfac,
    boundsWidth,
    boundsHeight,
    isPaperSpace = false,
    dominantVpScale = null,
    dimensionSamples = [],
    explicitTextUnits = [],
  } = params;

  const formatRatioLabel = (vpScale: number | null, unit: MeasurementUnit): string => {
    if (!vpScale || !Number.isFinite(vpScale) || vpScale <= 0 || Math.abs(vpScale - 1) <= 1e-4) {
      return `CAD 1:1 (${unit})`;
    }
    if (vpScale < 1) {
      const inv = 1 / vpScale;
      const roundedInv = Math.round(inv);
      const ratioStr = Math.abs(inv - roundedInv) < 0.05 ? String(roundedInv) : inv.toFixed(2);
      return `CAD 1:${ratioStr} (${unit})`;
    }
    const rounded = Math.round(vpScale);
    const ratioStr = Math.abs(vpScale - rounded) < 0.05 ? String(rounded) : vpScale.toFixed(2);
    return `CAD ${ratioStr}:1 (${unit})`;
  };

  // 1. Authoritative $INSUNITS when explicitly defined (> 0)
  if (insUnitsCode > 0) {
    const direct = mapInsUnitsToUnit(insUnitsCode, measurementFlag);
    if (!direct) return null;
    const effVpScale =
      isPaperSpace && dominantVpScale && Number.isFinite(dominantVpScale) && dominantVpScale > 1e-6
        ? dominantVpScale
        : null;
    const multiplierToUnit = effVpScale
      ? direct.multiplierToUnit / effVpScale
      : direct.multiplierToUnit;
    return {
      unit: direct.unit,
      multiplierToUnit,
      scaleLabel: formatRatioLabel(effVpScale, direct.unit),
    };
  }

  // 2. Unitless ($INSUNITS === 0): infer from DIMENSION entities, text unit hints, $DIMLFAC, $MEASUREMENT & span
  const effVpScale =
    isPaperSpace && dominantVpScale && Number.isFinite(dominantVpScale) && dominantVpScale > 1e-6
      ? dominantVpScale
      : null;

  // 2a. Explicit unit tokens inside DIMENSION override texts give both unit and ratio directly
  const explicitVotes = new Map<MeasurementUnit, number[]>();
  const dimMagnitudes: number[] = [];
  const ratioVotes: number[] = [];

  for (const s of dimensionSamples) {
    if (s.worldSpan > 1e-6 && Number.isFinite(s.worldSpan)) {
      dimMagnitudes.push(s.worldSpan);
    }
    if (
      s.measuredValue &&
      Number.isFinite(s.measuredValue) &&
      s.measuredValue > 1e-6 &&
      s.worldSpan > 1e-6 &&
      Number.isFinite(s.worldSpan)
    ) {
      ratioVotes.push(s.measuredValue / s.worldSpan);
    }
    if (s.rawText) {
      const m = EXPLICIT_DIM_UNIT_RE.exec(s.rawText);
      if (m) {
        const u = normalizeExplicitUnitToken(m[2]);
        const val = Number.parseFloat(m[1].replace(',', '.'));
        if (u && Number.isFinite(val) && val > 0 && s.worldSpan > 1e-6) {
          const list = explicitVotes.get(u) ?? [];
          list.push(val / s.worldSpan);
          explicitVotes.set(u, list);
        }
      }
    }
  }

  let chosenUnit: MeasurementUnit | null = null;
  let extraFactor = 1;

  if (explicitVotes.size > 0) {
    let bestU: MeasurementUnit | null = null;
    let bestRatios: number[] = [];
    for (const [u, arr] of explicitVotes.entries()) {
      if (arr.length > bestRatios.length) {
        bestU = u;
        bestRatios = arr;
      }
    }
    if (bestU && bestRatios.length > 0) {
      chosenUnit = bestU;
      const sorted = [...bestRatios].sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      if (Number.isFinite(med) && med > 1e-4 && med < 1e4) {
        extraFactor = med;
      }
    }
  }

  // 2b. Check explicit unit tokens from annotation texts (MTEXT / TEXT)
  if (!chosenUnit && explicitTextUnits.length >= 2) {
    const counts = new Map<MeasurementUnit, number>();
    for (const u of explicitTextUnits) {
      counts.set(u, (counts.get(u) ?? 0) + 1);
    }
    let bestU: MeasurementUnit | null = null;
    let bestCount = 0;
    for (const [u, c] of counts.entries()) {
      if (c > bestCount) {
        bestU = u;
        bestCount = c;
      }
    }
    if (bestU && bestCount >= 2) {
      chosenUnit = bestU;
    }
  }

  // 2c. Infer unit from DIMENSION magnitudes & world drawing span + $MEASUREMENT
  const maxSpan = Math.max(boundsWidth, boundsHeight);
  const effectiveSpan = effVpScale ? maxSpan / effVpScale : maxSpan;
  const medianDim =
    dimMagnitudes.length > 0
      ? [...dimMagnitudes].sort((a, b) => a - b)[Math.floor(dimMagnitudes.length / 2)]
      : 0;

  if (!chosenUnit) {
    if (measurementFlag === 0) {
      // Imperial unitless drawing
      if (medianDim > 0) {
        chosenUnit = medianDim >= 36 ? 'in' : 'ft';
      } else {
        chosenUnit = effectiveSpan >= 500 ? 'in' : 'ft';
      }
    } else if (medianDim > 0) {
      if (medianDim >= 250) chosenUnit = 'mm';
      else if (medianDim >= 30) chosenUnit = 'cm';
      else chosenUnit = 'm';
    } else if (measurementFlag === 1) {
      if (effectiveSpan >= 2000) chosenUnit = 'mm';
      else if (effectiveSpan >= 350) chosenUnit = 'cm';
      else if (effectiveSpan > 1e-4) chosenUnit = 'm';
      else chosenUnit = 'mm';
    } else if (effectiveSpan > 1e-4) {
      if (effectiveSpan >= 2500) chosenUnit = 'mm';
      else if (effectiveSpan >= 350) chosenUnit = 'cm';
      else chosenUnit = 'm';
    }
  }

  if (!chosenUnit) return null;

  // Apply clean $DIMLFAC only if consistent with dimension ratio or unitless model drawing
  if (extraFactor === 1 && !effVpScale && ratioVotes.length > 0) {
    const sortedR = [...ratioVotes].sort((a, b) => a - b);
    const medR = sortedR[Math.floor(sortedR.length / 2)];
    if (
      Number.isFinite(medR) &&
      Math.abs(medR - 1) > 1e-3 &&
      dimLfac &&
      Number.isFinite(dimLfac) &&
      dimLfac > 0 &&
      Math.abs(medR - dimLfac) < 0.05
    ) {
      extraFactor = dimLfac;
    }
  } else if (extraFactor === 1 && !effVpScale && dimLfac && Number.isFinite(dimLfac) && dimLfac > 0 && Math.abs(dimLfac - 1) > 1e-3 && dimensionSamples.length === 0) {
    extraFactor = dimLfac;
  }

  const combinedVpRatio = effVpScale ? effVpScale / extraFactor : extraFactor !== 1 ? 1 / extraFactor : null;
  const multiplierToUnit = effVpScale ? extraFactor / effVpScale : extraFactor;

  return {
    unit: chosenUnit,
    multiplierToUnit,
    scaleLabel: formatRatioLabel(combinedVpRatio, chosenUnit),
  };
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
    .replace(/%%[uon]/gi, '')
    .replace(/%%%/g, '%')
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

/**
 * Analyzes normalized GPU line/fill geometry and CAD text locations in `[0..1]` space
 * to isolate the primary dense inner drawing whenever a huge outer border square or sparse
 * peripheral legends leave large empty margins around the actual blueprint.
 * Returns `null` when the drawing already fills >= 72% of the sheet or cannot be isolated.
 */
export function computeNormalizedFocusBounds(
  gpuLineCoords: Float32Array,
  gpuLineVertexCount: number,
  gpuFillCoords?: Float32Array,
  gpuFillVertexCount = 0,
  normTexts?: ReadonlyArray<{ x: number; y: number }>
): NormalizedRect | null {
  const totalSegs = Math.floor(Math.min(gpuLineVertexCount, gpuLineCoords.length / 2) / 2);
  const totalTris = gpuFillCoords
    ? Math.floor(Math.min(gpuFillVertexCount, gpuFillCoords.length / 2) / 3)
    : 0;
  const totalTexts = normTexts?.length ?? 0;

  if (totalSegs < 2 && totalTris < 2 && totalTexts < 4) {
    return null;
  }

  const G = 64;
  const grid = new Float64Array(G * G);
  const clampCell = (v: number) => Math.max(0, Math.min(G - 1, Math.floor(Math.max(0, Math.min(0.999999, v)) * G)));

  const lineStep = totalSegs > 60000 ? Math.ceil(totalSegs / 60000) : 1;
  const skipLongBorder = totalSegs >= 6;
  let keptGridSegs = 0;

  for (let s = 0; s < totalSegs; s += lineStep) {
    const o = s * 4;
    const x1 = gpuLineCoords[o];
    const y1 = gpuLineCoords[o + 1];
    const x2 = gpuLineCoords[o + 2];
    const y2 = gpuLineCoords[o + 3];
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
      continue;
    }
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (skipLongBorder && len > 0.6) {
      continue;
    }
    keptGridSegs++;
    const c1 = clampCell(y1) * G + clampCell(x1);
    const c2 = clampCell(y2) * G + clampCell(x2);
    grid[c1] += 1;
    grid[c2] += 1;
    if (len > 0.025) {
      const samples = Math.min(8, Math.ceil(len * G));
      for (let k = 1; k < samples; k++) {
        const t = k / samples;
        const sx = x1 + (x2 - x1) * t;
        const sy = y1 + (y2 - y1) * t;
        grid[clampCell(sy) * G + clampCell(sx)] += 0.5;
      }
    }
  }

  if (keptGridSegs === 0 && totalSegs > 0 && totalTris === 0) {
    // Only ultra-long perimeter segments exist (e.g. a single full-sheet rectangle)
    return null;
  }

  if (gpuFillCoords && totalTris > 0) {
    const triStep = totalTris > 20000 ? Math.ceil(totalTris / 20000) : 1;
    for (let t = 0; t < totalTris; t += triStep) {
      const o = t * 6;
      const cx = (gpuFillCoords[o] + gpuFillCoords[o + 2] + gpuFillCoords[o + 4]) / 3;
      const cy = (gpuFillCoords[o + 1] + gpuFillCoords[o + 3] + gpuFillCoords[o + 5]) / 3;
      if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue;
      grid[clampCell(cy) * G + clampCell(cx)] += 0.5;
    }
  }

  if (normTexts && totalTexts > 0) {
    const txtStep = totalTexts > 4000 ? Math.ceil(totalTexts / 4000) : 1;
    for (let i = 0; i < totalTexts; i += txtStep) {
      const pt = normTexts[i];
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
      grid[clampCell(pt.y) * G + clampCell(pt.x)] += 0.35;
    }
  }

  let totalMass = 0;
  const occupied = new Uint8Array(G * G);
  let occupiedCount = 0;
  for (let i = 0; i < grid.length; i++) {
    totalMass += grid[i];
    if (grid[i] >= 0.5) {
      occupied[i] = 1;
      occupiedCount++;
    }
  }

  if (totalMass <= 0 || occupiedCount === 0) {
    return null;
  }

  // Dilate occupied cells by 2 cells (~3.1% radius) to bridge interior corridors/courtyards
  // while keeping distant outer squares and detached legends separated.
  const dilated = new Uint8Array(G * G);
  for (let gy = 0; gy < G; gy++) {
    const rowOff = gy * G;
    for (let gx = 0; gx < G; gx++) {
      if (!occupied[rowOff + gx]) continue;
      const yMin = Math.max(0, gy - 2);
      const yMax = Math.min(G - 1, gy + 2);
      const xMin = Math.max(0, gx - 2);
      const xMax = Math.min(G - 1, gx + 2);
      for (let ny = yMin; ny <= yMax; ny++) {
        const nRow = ny * G;
        for (let nx = xMin; nx <= xMax; nx++) {
          dilated[nRow + nx] = 1;
        }
      }
    }
  }

  interface GridComponent {
    mass: number;
    minGx: number;
    maxGx: number;
    minGy: number;
    maxGy: number;
  }

  const visited = new Uint8Array(G * G);
  const queue = new Int32Array(G * G);
  const components: GridComponent[] = [];

  for (let start = 0; start < G * G; start++) {
    if (!dilated[start] || visited[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;

    let mass = 0;
    let minGx = G;
    let maxGx = -1;
    let minGy = G;
    let maxGy = -1;

    while (head < tail) {
      const idx = queue[head++];
      const gx = idx % G;
      const gy = Math.floor(idx / G);

      if (occupied[idx]) {
        mass += grid[idx];
        if (gx < minGx) minGx = gx;
        if (gx > maxGx) maxGx = gx;
        if (gy < minGy) minGy = gy;
        if (gy > maxGy) maxGy = gy;
      }

      for (let dy = -1; dy <= 1; dy++) {
        const ny = gy + dy;
        if (ny < 0 || ny >= G) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = gx + dx;
          if (nx < 0 || nx >= G) continue;
          const nIdx = ny * G + nx;
          if (dilated[nIdx] && !visited[nIdx]) {
            visited[nIdx] = 1;
            queue[tail++] = nIdx;
          }
        }
      }
    }

    if (mass > 0 && maxGx >= minGx && maxGy >= minGy) {
      components.push({ mass, minGx, maxGx, minGy, maxGy });
    }
  }

  if (components.length === 0) {
    return null;
  }

  components.sort((a, b) => b.mass - a.mass);
  const primary = components[0];
  const minKeepMass = Math.max(primary.mass * 0.25, totalMass * 0.15);

  let uMinGx = primary.minGx;
  let uMaxGx = primary.maxGx;
  let uMinGy = primary.minGy;
  let uMaxGy = primary.maxGy;
  for (let i = 1; i < components.length; i++) {
    const c = components[i];
    if (c.mass >= minKeepMass) {
      if (c.minGx < uMinGx) uMinGx = c.minGx;
      if (c.maxGx > uMaxGx) uMaxGx = c.maxGx;
      if (c.minGy < uMinGy) uMinGy = c.minGy;
      if (c.maxGy > uMaxGy) uMaxGy = c.maxGy;
    }
  }

  // Refine cell bounds to exact tight primitive extents inside the winning region
  const cellPad = 1 / G;
  const regionMinX = Math.max(0, uMinGx / G - cellPad);
  const regionMaxX = Math.min(1, (uMaxGx + 1) / G + cellPad);
  const regionMinY = Math.max(0, uMinGy / G - cellPad);
  const regionMaxY = Math.min(1, (uMaxGy + 1) / G + cellPad);

  let exMinX = Infinity;
  let exMaxX = -Infinity;
  let exMinY = Infinity;
  let exMaxY = -Infinity;

  const expandExact = (x: number, y: number) => {
    const cx = Math.max(0, Math.min(1, x));
    const cy = Math.max(0, Math.min(1, y));
    if (cx < exMinX) exMinX = cx;
    if (cx > exMaxX) exMaxX = cx;
    if (cy < exMinY) exMinY = cy;
    if (cy > exMaxY) exMaxY = cy;
  };

  for (let s = 0; s < totalSegs; s += lineStep) {
    const o = s * 4;
    const x1 = gpuLineCoords[o];
    const y1 = gpuLineCoords[o + 1];
    const x2 = gpuLineCoords[o + 2];
    const y2 = gpuLineCoords[o + 3];
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
      continue;
    }
    const len = Math.hypot(x2 - x1, y2 - y1);
    if (skipLongBorder && len > 0.6) {
      continue;
    }
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const inRegion =
      (mx >= regionMinX && mx <= regionMaxX && my >= regionMinY && my <= regionMaxY) ||
      (x1 >= regionMinX && x1 <= regionMaxX && y1 >= regionMinY && y1 <= regionMaxY &&
       x2 >= regionMinX && x2 <= regionMaxX && y2 >= regionMinY && y2 <= regionMaxY);
    if (inRegion) {
      expandExact(x1, y1);
      expandExact(x2, y2);
    }
  }

  if (gpuFillCoords && totalTris > 0) {
    const triStep = totalTris > 20000 ? Math.ceil(totalTris / 20000) : 1;
    for (let t = 0; t < totalTris; t += triStep) {
      const o = t * 6;
      const x0 = gpuFillCoords[o];
      const y0 = gpuFillCoords[o + 1];
      const x1 = gpuFillCoords[o + 2];
      const y1 = gpuFillCoords[o + 3];
      const x2 = gpuFillCoords[o + 4];
      const y2 = gpuFillCoords[o + 5];
      const cx = (x0 + x1 + x2) / 3;
      const cy = (y0 + y1 + y2) / 3;
      if (cx >= regionMinX && cx <= regionMaxX && cy >= regionMinY && cy <= regionMaxY) {
        expandExact(x0, y0);
        expandExact(x1, y1);
        expandExact(x2, y2);
      }
    }
  }

  if (normTexts && totalTexts > 0) {
    for (let i = 0; i < totalTexts; i++) {
      const pt = normTexts[i];
      if (pt.x >= regionMinX && pt.x <= regionMaxX && pt.y >= regionMinY && pt.y <= regionMaxY) {
        expandExact(pt.x, pt.y);
      }
    }
  }

  if (!Number.isFinite(exMinX) || exMaxX <= exMinX || exMaxY <= exMinY) {
    return null;
  }

  const rawW = exMaxX - exMinX;
  const rawH = exMaxY - exMinY;
  const padX = Math.max(0.008, rawW * 0.018);
  const padY = Math.max(0.008, rawH * 0.018);

  const fx0 = Math.max(0, exMinX - padX);
  const fy0 = Math.max(0, exMinY - padY);
  const fx1 = Math.min(1, exMaxX + padX);
  const fy1 = Math.min(1, exMaxY + padY);

  const fw = fx1 - fx0;
  const fh = fy1 - fy0;

  if (fw < 0.01 || fh < 0.01) {
    return null;
  }

  // Only focus when the inner drawing spans notably less than the full sheet
  if (fw * fh >= 0.72 || (fw >= 0.88 && fh >= 0.85)) {
    return null;
  }

  return { x: fx0, y: fy0, w: fw, h: fh };
}

function getCanonicalShapeSignature(points: NormalizedPoint[], closed: boolean): string {
  const q = (n: number) => Math.round(n * 2000);
  if (points.length === 0) return '';
  if (!closed) {
    const fwd = points.map((p) => `${q(p.x)},${q(p.y)}`).join(';');
    const rev = [...points].reverse().map((p) => `${q(p.x)},${q(p.y)}`).join(';');
    return `P:${fwd < rev ? fwd : rev}`;
  }
  const coords = points.map((p) => `${q(p.x)},${q(p.y)}`);
  // Rotate so lexicographically smallest vertex comes first, pick smaller direction
  let minIdx = 0;
  for (let i = 1; i < coords.length; i++) {
    if (coords[i] < coords[minIdx]) minIdx = i;
  }
  const n = coords.length;
  const fwdArr: string[] = [];
  const revArr: string[] = [];
  for (let k = 0; k < n; k++) {
    fwdArr.push(coords[(minIdx + k) % n]);
    revArr.push(coords[(minIdx - k + n) % n]);
  }
  const fwd = fwdArr.join(';');
  const rev = revArr.join(';');
  return `G:${fwd < rev ? fwd : rev}`;
}

/**
 * Merges consecutive nearly-collinear vertices on open or closed linear polylines
 * without distorting tight arcs or curves.
 */
export function simplifyCollinearNormPoints(
  points: NormalizedPoint[],
  closed: boolean,
  sinTolerance = 0.008,
  maxDeviateNorm = 2.5e-4
): NormalizedPoint[] {
  if (points.length <= 3) return points;
  const n = points.length;
  const kept: NormalizedPoint[] = [];

  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) {
      kept.push(points[i]);
      continue;
    }
    const prev = kept.length > 0 ? kept[kept.length - 1] : points[(i - 1 + n) % n];
    const curr = points[i];
    const next = points[(i + 1) % n];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 < 1e-8 || len2 < 1e-8) {
      continue;
    }

    const dot = v1x * v2x + v1y * v2y;
    if (dot <= 0) {
      // Direction reversal / sharp corner: keep vertex
      kept.push(curr);
      continue;
    }

    const cross = Math.abs(v1x * v2y - v1y * v2x);
    const sinTheta = cross / (len1 * len2);
    const totalChord = Math.hypot(next.x - prev.x, next.y - prev.y);
    const perpOffset = totalChord > 1e-9 ? Math.abs((next.x - prev.x) * (curr.y - prev.y) - (next.y - prev.y) * (curr.x - prev.x)) / totalChord : 0;

    if (sinTheta <= sinTolerance && perpOffset <= maxDeviateNorm) {
      continue;
    }
    kept.push(curr);
  }

  return kept.length >= (closed ? 3 : 2) ? kept : points;
}

/**
 * Validates and builds a CadDetectedShape from normalized vertices.
 * Rejects degenerate slivers, micro hatch marks, and full-sheet border frames.
 */
export function buildDetectedShapeFromNormPoints(
  id: string,
  rawPoints: NormalizedPoint[],
  closed: boolean,
  layerIndex?: number,
  sourceKind?: CadShapeSourceKind,
  allowFullBoundsBorder = false
): CadDetectedShape | null {
  if (rawPoints.length < 2) return null;

  let deduped: NormalizedPoint[] = [];
  for (const pt of rawPoints) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1e-4) {
      deduped.push({ x: pt.x, y: pt.y });
    }
  }

  let isClosed = closed;
  if (deduped.length >= 4) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= 6e-4) {
      deduped.pop();
      isClosed = true;
    }
  }

  const isCurvedEntity =
    sourceKind === 'CIRCLE' ||
    sourceKind === 'ARC' ||
    sourceKind === 'ELLIPSE' ||
    sourceKind === 'SPLINE';

  const hadPolylineOrigin =
    deduped.length >= 3 || sourceKind === 'POLYLINE' || isCurvedEntity;

  if (!isCurvedEntity && deduped.length >= 3) {
    deduped = simplifyCollinearNormPoints(deduped, isClosed);
  }

  // Closed polygons need >=3 vertices; open shapes from 3+ colinear segments or native LWPOLYLINE retain >=2
  if (isClosed && deduped.length < 3) return null;
  if (!isClosed && !hadPolylineOrigin && deduped.length < 3) return null;
  if (!isClosed && hadPolylineOrigin && deduped.length < 2) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let totalLengthNorm = 0;

  for (let i = 0; i < deduped.length; i++) {
    const a = deduped[i];
    if (a.x < minX) minX = a.x;
    if (a.y < minY) minY = a.y;
    if (a.x > maxX) maxX = a.x;
    if (a.y > maxY) maxY = a.y;

    if (i + 1 < deduped.length) {
      const b = deduped[i + 1];
      totalLengthNorm += Math.hypot(b.x - a.x, b.y - a.y);
    }
  }

  if (isClosed) {
    const first = deduped[0];
    const last = deduped[deduped.length - 1];
    totalLengthNorm += Math.hypot(first.x - last.x, first.y - last.y);

    // Reject degenerate zero-area polygons
    let doubleArea = 0;
    for (let i = 0; i < deduped.length; i++) {
      const a = deduped[i];
      const b = deduped[(i + 1) % deduped.length];
      doubleArea += a.x * b.y - b.x * a.y;
    }
    if (Math.abs(doubleArea) * 0.5 < 1e-7) return null;
  }

  const spanX = maxX - minX;
  const spanY = maxY - minY;
  if (totalLengthNorm < 0.0008 || (spanX < 0.0004 && spanY < 0.0004)) {
    return null;
  }

  // Ignore giant outer drawing border rectangles framing almost the entire viewport on dense multi-entity sheets
  if (!allowFullBoundsBorder && isClosed && spanX > 0.93 && spanY > 0.93 && deduped.length <= 6) {
    return null;
  }

  return {
    id,
    kind: isClosed ? 'POLYGON' : 'POLYLINE',
    sourceKind: sourceKind ?? (isClosed ? 'POLYGON' : 'POLYLINE'),
    points: deduped,
    closed: isClosed,
    totalLengthNorm,
    layerIndex,
    minX,
    minY,
    maxX,
    maxY,
  };
}

/**
 * Reconstructs continuous open polylines (degree-2 chains) and closed polygons (minimal chordless cycles)
 * from flattened vector segments, partitioned cleanly per CAD layer so crossing architectural walls/grids
 * never split MEP duct polylines.
 */
export function extractConnectedVectorShapes(
  segments: PdfVectorSegment[],
  options?: {
    existingShapes?: CadDetectedShape[];
    maxShapes?: number;
    maxScanSegments?: number;
    bridgeToleranceNorm?: number;
  }
): CadDetectedShape[] {
  const maxShapes = options?.maxShapes ?? 16000;
  const maxScanCap = options?.maxScanSegments ?? 160000;
  const bridgeToleranceNorm = options?.bridgeToleranceNorm ?? 0.0009;
  const result: CadDetectedShape[] = [];
  const seenSignatures = new Set<string>();
  let shapeSeq = 0;

  if (options?.existingShapes) {
    const denseSheet = (segments?.length ?? 0) >= 24 || options.existingShapes.length >= 5;
    for (const s of options.existingShapes) {
      if (
        denseSheet &&
        s.closed &&
        s.points.length <= 6 &&
        s.maxX - s.minX > 0.93 &&
        s.maxY - s.minY > 0.93
      ) {
        continue;
      }
      const sig = getCanonicalShapeSignature(s.points, s.closed);
      if (sig && !seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        result.push(s);
        if (result.length >= maxShapes) return result;
      }
    }
  }

  if (!segments || segments.length < 2) {
    return result;
  }

  // Partition segments by CAD layerIndex so lines on crossing layers never create false degree>=3 forks
  const segmentsByLayer = new Map<number, PdfVectorSegment[]>();
  const maxScanSegments = Math.min(segments.length, maxScanCap);
  for (let i = 0; i < maxScanSegments; i++) {
    const seg = segments[i];
    if (seg.lengthNorm < 0.0002 || seg.lengthNorm > 0.96) continue;
    const layerKey = seg.layerIndex ?? -1;
    let bucket = segmentsByLayer.get(layerKey);
    if (!bucket) {
      bucket = [];
      segmentsByLayer.set(layerKey, bucket);
    }
    bucket.push(seg);
  }

  const QUANT = 10000;

  interface GraphEdge {
    u: number;
    v: number;
    visited: boolean;
  }

  for (const [layerKey, layerSegments] of segmentsByLayer.entries()) {
    if (result.length >= maxShapes) break;
    if (layerSegments.length < 2) continue;

    const commonLayer = layerKey >= 0 ? layerKey : undefined;
    const nodeKeyToId = new Map<string, number>();
    const nodeCoords: NormalizedPoint[] = [];

    const getOrCreateNode = (pt: NormalizedPoint): number => {
      const qx = Math.round(pt.x * QUANT);
      const qy = Math.round(pt.y * QUANT);
      const key = `${qx},${qy}`;
      let id = nodeKeyToId.get(key);
      if (id === undefined) {
        id = nodeCoords.length;
        nodeKeyToId.set(key, id);
        nodeCoords.push({ x: pt.x, y: pt.y });
      }
      return id;
    };

    const edges: GraphEdge[] = [];
    const adj: number[][] = [];
    const edgePairKeys = new Set<string>();

    for (let i = 0; i < layerSegments.length; i++) {
      const seg = layerSegments[i];
      const u = getOrCreateNode(seg.p1);
      const v = getOrCreateNode(seg.p2);
      if (u === v) continue;
      const a = Math.min(u, v);
      const b = Math.max(u, v);
      const pairKey = `${a}:${b}`;
      if (edgePairKeys.has(pairKey)) continue;
      edgePairKeys.add(pairKey);

      const eIdx = edges.length;
      edges.push({ u, v, visited: false });
      while (adj.length <= Math.max(u, v)) adj.push([]);
      adj[u].push(eIdx);
      adj[v].push(eIdx);
    }

    if (edges.length < 2) continue;

    // Bridge microscopic CAD floating-point/offset gaps between same-layer degree-1 endpoints
    if (bridgeToleranceNorm > 0 && adj.length <= 120000) {
      const cellScale = 1 / Math.max(1e-5, bridgeToleranceNorm);
      const d1Buckets = new Map<string, number[]>();
      const d1Nodes: number[] = [];
      for (let nId = 0; nId < adj.length; nId++) {
        if (adj[nId].length !== 1) continue;
        d1Nodes.push(nId);
        const cx = Math.floor(nodeCoords[nId].x * cellScale);
        const cy = Math.floor(nodeCoords[nId].y * cellScale);
        const bKey = `${cx},${cy}`;
        const list = d1Buckets.get(bKey);
        if (list) list.push(nId);
        else d1Buckets.set(bKey, [nId]);
      }

      const parentMerge = new Map<number, number>();
      const findRoot = (id: number): number => {
        let cur = id;
        while (parentMerge.has(cur)) cur = parentMerge.get(cur)!;
        return cur;
      };

      for (const u of d1Nodes) {
        if (findRoot(u) !== u || adj[u].length !== 1) continue;
        const ux = nodeCoords[u].x;
        const uy = nodeCoords[u].y;
        const cx = Math.floor(ux * cellScale);
        const cy = Math.floor(uy * cellScale);
        let bestMatch = -1;
        let bestDist = bridgeToleranceNorm;

        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const bucket = d1Buckets.get(`${cx + dx},${cy + dy}`);
            if (!bucket) continue;
            for (const v of bucket) {
              if (v === u || findRoot(v) !== v || adj[v].length !== 1) continue;
              if (adj[v][0] === adj[u][0]) continue;
              const eu = edges[adj[u][0]];
              const ev = edges[adj[v][0]];
              const uNbr = eu.u === u ? eu.v : eu.u;
              const vNbr = ev.u === v ? ev.v : ev.u;
              if (uNbr === vNbr) continue;
              const d = Math.hypot(nodeCoords[v].x - ux, nodeCoords[v].y - uy);
              if (d <= bestDist) {
                bestDist = d;
                bestMatch = v;
              }
            }
          }
        }

        if (bestMatch >= 0) {
          const mEdgeIdx = adj[bestMatch][0];
          const mEdge = edges[mEdgeIdx];
          if (mEdge.u === bestMatch) mEdge.u = u;
          if (mEdge.v === bestMatch) mEdge.v = u;
          if (mEdge.u !== mEdge.v) {
            adj[u].push(mEdgeIdx);
            adj[bestMatch] = [];
            parentMerge.set(bestMatch, u);
          }
        }
      }
    }

    const pushDetected = (nodeIds: number[], closed: boolean) => {
      if (result.length >= maxShapes) return;
      const pts = nodeIds.map((nid) => nodeCoords[nid]);
      const built = buildDetectedShapeFromNormPoints(
        `cad_shape_${++shapeSeq}`,
        pts,
        closed,
        commonLayer
      );
      if (!built) return;
      const sig = getCanonicalShapeSignature(built.points, built.closed);
      if (sig && !seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        result.push(built);
      }
    };

    const otherNode = (e: GraphEdge, node: number) => (e.u === node ? e.v : e.u);

    // 1. Walk open chains & pure degree-2 closed loops within this layer
    for (let startNode = 0; startNode < adj.length; startNode++) {
      if (adj[startNode].length === 0 || adj[startNode].length === 2) continue;
      for (const startEdgeIdx of adj[startNode]) {
        const startEdge = edges[startEdgeIdx];
        if (startEdge.visited) continue;
        startEdge.visited = true;

        const chainNodes: number[] = [startNode];
        let curr = otherNode(startEdge, startNode);
        chainNodes.push(curr);

        while (adj[curr].length === 2 && chainNodes.length < 1500) {
          const nextEdgeIdx = adj[curr].find((ei) => !edges[ei].visited);
          if (nextEdgeIdx === undefined) break;
          const nextEdge = edges[nextEdgeIdx];
          nextEdge.visited = true;
          curr = otherNode(nextEdge, curr);
          if (curr === startNode) {
            pushDetected(chainNodes, true);
            chainNodes.length = 0;
            break;
          }
          chainNodes.push(curr);
        }

        if (chainNodes.length >= 3) {
          pushDetected(chainNodes, false);
        }
        if (result.length >= maxShapes) return result;
      }
    }

    // Remaining unvisited edges belong to isolated degree-2 closed rings
    for (let eIdx = 0; eIdx < edges.length; eIdx++) {
      if (edges[eIdx].visited) continue;
      const e0 = edges[eIdx];
      e0.visited = true;
      const ringNodes: number[] = [e0.u, e0.v];
      let curr = e0.v;

      while (ringNodes.length < 1500) {
        const nextEdgeIdx = adj[curr].find((ei) => !edges[ei].visited);
        if (nextEdgeIdx === undefined) break;
        const nextEdge = edges[nextEdgeIdx];
        nextEdge.visited = true;
        curr = otherNode(nextEdge, curr);
        if (curr === e0.u) {
          pushDetected(ringNodes, true);
          ringNodes.length = 0;
          break;
        }
        ringNodes.push(curr);
      }

      if (ringNodes.length >= 3) {
        pushDetected(ringNodes, false);
      }
      if (result.length >= maxShapes) return result;
    }

    // 2. Detect minimal closed cycles (rooms/rects/fittings) around branching nodes (deg >= 3)
    const MAX_CYCLE_VERTICES = 14;
    const parentEdge = new Int32Array(adj.length);
    const visitedStamp = new Int32Array(adj.length);
    let stamp = 0;

    for (let eIdx = 0; eIdx < edges.length; eIdx++) {
      if (result.length >= maxShapes) break;
      const edge = edges[eIdx];
      if (adj[edge.u].length < 2 || adj[edge.v].length < 2) continue;
      if (adj[edge.u].length > 8 || adj[edge.v].length > 8) continue;
      if (adj[edge.u].length === 2 && adj[edge.v].length === 2) continue;

      stamp++;
      const queue: number[] = [edge.u];
      const depth = new Int16Array(adj.length);
      visitedStamp[edge.u] = stamp;
      parentEdge[edge.u] = -1;
      depth[edge.u] = 0;

      let found = false;
      let qHead = 0;
      while (qHead < queue.length && !found) {
        const u = queue[qHead++];
        if (depth[u] >= MAX_CYCLE_VERTICES - 1) continue;

        for (const adjEdgeIdx of adj[u]) {
          if (adjEdgeIdx === eIdx) continue;
          const w = otherNode(edges[adjEdgeIdx], u);
          if (visitedStamp[w] === stamp) continue;
          visitedStamp[w] = stamp;
          parentEdge[w] = adjEdgeIdx;
          depth[w] = depth[u] + 1;
          if (w === edge.v) {
            found = true;
            break;
          }
          queue.push(w);
        }
      }

      if (found) {
        const cycleNodes: number[] = [];
        let curr = edge.v;
        while (curr !== edge.u) {
          cycleNodes.push(curr);
          const pEdgeIdx = parentEdge[curr];
          if (pEdgeIdx < 0) break;
          curr = otherNode(edges[pEdgeIdx], curr);
        }
        cycleNodes.push(edge.u);
        if (cycleNodes.length >= 3) {
          pushDetected(cycleNodes, true);
        }
      }
    }
  }

  return result;
}

export interface LayerOrderBatchItem {
  type: 'DISTANCE' | 'AREA';
  points: NormalizedPoint[];
  sourceKind: CadShapeSourceKind;
  label: string;
}

export interface LayerOrderBatchResult {
  layerIndex: number;
  items: LayerOrderBatchItem[];
  distanceCount: number;
  areaCount: number;
  standaloneSegmentCount: number;
}

/**
 * Collects all detected polylines, closed polygons, curved shapes, and uncovered standalone
 * segments belonging to a single CAD layer for one-click bulk quantity takeoff ("large order").
 */
export function collectLayerPolylinesForOrder(
  vectorShapes: CadDetectedShape[] | undefined,
  vectorSegments: PdfVectorSegment[] | undefined,
  layerIndex: number,
  options?: {
    layerName?: string;
    includeStandaloneSegments?: boolean;
    maxItems?: number;
  }
): LayerOrderBatchResult {
  const layerName = (options?.layerName ?? `Layer ${layerIndex}`).trim() || `Layer ${layerIndex}`;
  const includeStandalone = options?.includeStandaloneSegments ?? true;
  const maxItems = options?.maxItems ?? 2500;

  const items: LayerOrderBatchItem[] = [];
  const seenSigs = new Set<string>();
  const coveredEdgeKeys = new Set<string>();
  const EDGE_QUANT = 5000;

  const makeEdgeKey = (a: NormalizedPoint, b: NormalizedPoint): string => {
    const ax = Math.round(a.x * EDGE_QUANT);
    const ay = Math.round(a.y * EDGE_QUANT);
    const bx = Math.round(b.x * EDGE_QUANT);
    const by = Math.round(b.y * EDGE_QUANT);
    const ka = `${ax},${ay}`;
    const kb = `${bx},${by}`;
    return ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };

  let distanceCount = 0;
  let areaCount = 0;
  let standaloneSegmentCount = 0;
  let seq = 0;

  if (vectorShapes && vectorShapes.length > 0) {
    for (const shape of vectorShapes) {
      if (shape.layerIndex !== layerIndex) continue;
      if (shape.points.length < 2) continue;
      const sig = getCanonicalShapeSignature(shape.points, shape.closed);
      if (sig && seenSigs.has(sig)) continue;
      if (sig) seenSigs.add(sig);

      const isArea = shape.closed && shape.points.length >= 3;
      const edgeLimit = shape.closed ? shape.points.length : shape.points.length - 1;
      for (let i = 0; i < edgeLimit; i++) {
        coveredEdgeKeys.add(
          makeEdgeKey(shape.points[i], shape.points[(i + 1) % shape.points.length])
        );
      }

      if (items.length < maxItems) {
        items.push({
          type: isArea ? 'AREA' : 'DISTANCE',
          points: shape.points.map((p) => ({ x: p.x, y: p.y })),
          sourceKind: shape.sourceKind ?? (isArea ? 'POLYGON' : 'POLYLINE'),
          label: `${layerName} #${++seq}`,
        });
        if (isArea) areaCount++;
        else distanceCount++;
      }
    }
  }

  if (includeStandalone && vectorSegments && vectorSegments.length > 0 && items.length < maxItems) {
    for (const seg of vectorSegments) {
      if (items.length >= maxItems) break;
      if (seg.layerIndex !== layerIndex) continue;
      if (seg.lengthNorm < 0.001) continue;
      const ek = makeEdgeKey(seg.p1, seg.p2);
      if (coveredEdgeKeys.has(ek)) continue;
      coveredEdgeKeys.add(ek);
      items.push({
        type: 'DISTANCE',
        points: [
          { x: seg.p1.x, y: seg.p1.y },
          { x: seg.p2.x, y: seg.p2.y },
        ],
        sourceKind: 'SEGMENT',
        label: `${layerName} #${++seq}`,
      });
      distanceCount++;
      standaloneSegmentCount++;
    }
  }

  return {
    layerIndex,
    items,
    distanceCount,
    areaCount,
    standaloneSegmentCount,
  };
}

/**
 * Shared filter logic for DWG Layers Drawer (tabs: All / Visible / Hidden / Non-Empty + search query).
 */
export function filterLayersByCriteria(
  layers: CadLayerInfo[],
  hiddenLayerIndices: ReadonlySet<number>,
  filterTab: CadLayerFilterTab,
  query: string
): CadLayerInfo[] {
  const q = query.trim().toLowerCase();
  return layers.filter((layer) => {
    const isHidden = hiddenLayerIndices.has(layer.index);
    if (filterTab === 'VISIBLE' && isHidden) return false;
    if (filterTab === 'HIDDEN' && !isHidden) return false;
    if (filterTab === 'NON_EMPTY' && layer.entityCount <= 0) return false;
    if (q && !layer.name.toLowerCase().includes(q)) return false;
    return true;
  });
}

/**
 * Fits an exact circumcircle in isotropic page coordinates from sampled CIRCLE or ARC vertices
 * (like QCAD/MLightCAD entity inquiry) to compute exact Radius, Diameter, Arc Sweep Angle,
 * and π·R² circular area.
 */
export function computeShapeCurveMetrics(
  points: NormalizedPoint[],
  closed: boolean,
  sourceKind: CadShapeSourceKind,
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage
): ShapeCurveMetrics | undefined {
  if ((sourceKind !== 'CIRCLE' && sourceKind !== 'ARC') || points.length < 3) {
    return undefined;
  }

  const safeW = Math.max(1, pageWidthPx);
  const safeH = Math.max(1, pageHeightPx);
  const aspect = safeW / safeH;

  const pA = points[0];
  const pB = points[Math.floor(points.length / (closed ? 3 : 2))];
  const pC = points[closed ? Math.floor((points.length * 2) / 3) : points.length - 1];

  const ax = pA.x * aspect;
  const ay = pA.y;
  const bx = pB.x * aspect;
  const by = pB.y;
  const cx = pC.x * aspect;
  const cy = pC.y;

  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (!Number.isFinite(d) || Math.abs(d) < 1e-12) {
    return undefined;
  }

  const aSq = ax * ax + ay * ay;
  const bSq = bx * bx + by * by;
  const cSq = cx * cx + cy * cy;

  const ux = (aSq * (by - cy) + bSq * (cy - ay) + cSq * (ay - by)) / d;
  const uy = (aSq * (cx - bx) + bSq * (ax - cx) + cSq * (bx - ax)) / d;
  const radiusIso = Math.hypot(ax - ux, ay - uy);
  if (!Number.isFinite(radiusIso) || radiusIso <= 1e-7) {
    return undefined;
  }

  const center: NormalizedPoint = { x: ux / aspect, y: uy };
  const radiusNormX = radiusIso / aspect;
  const rimPoint: NormalizedPoint = { x: center.x + radiusNormX, y: center.y };
  const oppositeRimPoint: NormalizedPoint = { x: center.x - radiusNormX, y: center.y };

  const radLbl = formatDistanceLabel(
    center,
    rimPoint,
    safeW,
    safeH,
    calibration,
    displayUnit,
    language
  );
  const diaLbl = formatDistanceLabel(
    oppositeRimPoint,
    rimPoint,
    safeW,
    safeH,
    calibration,
    displayUnit,
    language
  );

  // Measure sweep angle along sampled arc vertices when open ARC
  let sweepAngleDeg: number | undefined;
  if (!closed && sourceKind === 'ARC') {
    let totalSweep = 0;
    let prevAng = Math.atan2(points[0].y - uy, points[0].x * aspect - ux);
    for (let i = 1; i < points.length; i++) {
      const ang = Math.atan2(points[i].y - uy, points[i].x * aspect - ux);
      let step = ang - prevAng;
      while (step > Math.PI) step -= Math.PI * 2;
      while (step < -Math.PI) step += Math.PI * 2;
      totalSweep += step;
      prevAng = ang;
    }
    sweepAngleDeg = Math.round(Math.min(360, Math.abs((totalSweep * 180) / Math.PI)) * 10) / 10;
  }

  const scalePerHeight = calibration
    ? getScaleFactorPerHeight(calibration, displayUnit)
    : null;
  const unitShort = TRANSLATIONS[language].units[displayUnit].short;
  const areaShort = TRANSLATIONS[language].areaUnits[displayUnit];

  let exactArcLengthText: string | undefined;
  let exactAreaText: string | undefined;
  const thetaRad = closed ? Math.PI * 2 : ((sweepAngleDeg ?? 0) * Math.PI) / 180;

  if (scalePerHeight !== null) {
    const rReal = radiusIso * scalePerHeight;
    if (thetaRad > 0) {
      exactArcLengthText = `${formatNumeric(rReal * thetaRad)} ${unitShort}`;
    }
    if (closed) {
      exactAreaText = `${formatNumeric(Math.PI * rReal * rReal)} ${areaShort}`;
    }
  } else {
    const rPx = radiusIso * safeH;
    if (thetaRad > 0) {
      exactArcLengthText = `${Math.round(rPx * thetaRad)} px`;
    }
    if (closed) {
      exactAreaText = `${Math.round(Math.PI * rPx * rPx).toLocaleString()} px²`;
    }
  }

  return {
    kind: closed ? 'CIRCLE' : 'ARC',
    center,
    rimPoint,
    oppositeRimPoint,
    radiusText: radLbl.text,
    diameterText: diaLbl.text,
    sweepAngleDeg,
    exactArcLengthText,
    exactAreaText,
  };
}

/**
 * Computes full geometric breakdown for any inspected polyline, closed polygon, curve, or segment:
 * calibrated/pixel length, enclosed area/perimeter, bounding box W x H, per-edge lengths & angles,
 * longest straight edge index, analytical curve metrics, and matched CAD layer metadata.
 */
export function buildShapeBreakdown(
  points: NormalizedPoint[],
  closed: boolean,
  sourceKind: CadShapeSourceKind,
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage,
  layerIndex?: number,
  layers?: CadLayerInfo[]
): ShapeBreakdownSummary {
  const unitShort = TRANSLATIONS[language].units[displayUnit].short;
  const safeW = Math.max(1, pageWidthPx);
  const safeH = Math.max(1, pageHeightPx);

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = 0;
    maxY = 0;
  }

  const bboxWLabel = formatDistanceLabel(
    { x: minX, y: minY },
    { x: maxX, y: minY },
    safeW,
    safeH,
    calibration,
    displayUnit,
    language
  );
  const bboxHLabel = formatDistanceLabel(
    { x: minX, y: minY },
    { x: minX, y: maxY },
    safeW,
    safeH,
    calibration,
    displayUnit,
    language
  );

  const segCount = points.length < 2 ? 0 : closed ? points.length : points.length - 1;
  const edges: ShapeEdgeBreakdown[] = [];
  let totalLengthPx = 0;
  let totalCalibrated = 0;
  let allCalibrated = Boolean(calibration);
  let longestEdgeIndex = 0;
  let maxEdgeLenPx = -1;

  for (let i = 0; i < segCount; i++) {
    const p1 = points[i];
    const p2 = points[(i + 1) % points.length];
    const lenPx = pixelDistance(p1, p2, safeW, safeH);
    const lbl = formatDistanceLabel(p1, p2, safeW, safeH, calibration, displayUnit, language);
    if (!lbl.calibrated) allCalibrated = false;
    else totalCalibrated += lbl.value;
    totalLengthPx += lenPx;

    if (lenPx > maxEdgeLenPx) {
      maxEdgeLenPx = lenPx;
      longestEdgeIndex = i;
    }

    const dxPx = (p2.x - p1.x) * safeW;
    const dyPx = (p2.y - p1.y) * safeH;
    // Standard compass/CAD angle in screen plane: 0° right (+X), 90° up (-Y) normalized into (-180..180] -> [0..360)
    const rawDeg = (Math.atan2(-dyPx, dxPx) * 180) / Math.PI;
    const bearingDeg = ((rawDeg % 360) + 360) % 360;

    edges.push({
      index: i,
      p1,
      p2,
      lengthPx: lenPx,
      calibratedValue: lbl.calibrated ? lbl.value : null,
      lengthText: lbl.text,
      bearingDeg: Math.round(bearingDeg * 10) / 10,
    });
  }

  for (let i = 0; i < edges.length; i++) {
    if (i === 0 && !closed) continue;
    if (edges.length < 2) continue;
    const prev = edges[(i - 1 + edges.length) % edges.length];
    const curr = edges[i];
    let delta = curr.bearingDeg - prev.bearingDeg;
    while (delta > 180) delta -= 360;
    while (delta <= -180) delta += 360;
    curr.turnAngleDeg = Math.round(delta * 10) / 10;
  }

  let totalLengthText: string;
  let areaText: string | null = null;
  let perimeterText: string | null = null;

  if (closed && points.length >= 3) {
    const polyM = computePolygonMetrics(points, safeW, safeH, calibration, displayUnit, language);
    areaText = polyM.areaText;
    perimeterText = polyM.perimeterText;
    totalLengthText = polyM.perimeterText;
  } else if (points.length >= 2) {
    const lineM = computePolylineMetrics(points, safeW, safeH, calibration, displayUnit, language);
    totalLengthText = lineM.text;
  } else {
    totalLengthText = calibration ? `0 ${unitShort}` : '0 px';
  }

  const curveMetrics = computeShapeCurveMetrics(
    points,
    closed,
    sourceKind,
    safeW,
    safeH,
    calibration,
    displayUnit,
    language
  );
  if (curveMetrics?.exactArcLengthText) {
    totalLengthText = curveMetrics.exactArcLengthText;
    if (closed) perimeterText = curveMetrics.exactArcLengthText;
  }
  if (curveMetrics?.exactAreaText && closed) {
    areaText = curveMetrics.exactAreaText;
  }

  const resolvedLayer =
    layerIndex !== undefined && layers
      ? layers.find((l) => l.index === layerIndex)
      : undefined;

  return {
    sourceKind,
    closed,
    vertexCount: points.length,
    segmentCount: segCount,
    totalLengthPx,
    totalCalibratedLength: allCalibrated && segCount > 0 ? totalCalibrated : null,
    totalLengthText,
    areaText,
    perimeterText,
    bboxWidthText: bboxWLabel.text,
    bboxHeightText: bboxHLabel.text,
    layer: resolvedLayer,
    edges,
    longestEdgeIndex,
    curveMetrics,
  };
}

export function formatAngleDisplay(deg: number): string {
  return `${formatNumeric(deg)}°`;
}

export interface LayerDetectedSummary {
  layerIndex: number;
  shapeCount: number;
  openCount: number;
  closedCount: number;
  standaloneSegmentCount: number;
  totalLengthText: string;
  totalAreaText: string;
  calibrated: boolean;
}

/**
 * Summarizes detected polylines, closed polygons, and standalone segments on a CAD layer
 * in calibrated display units (or pixels when uncalibrated) for live layer highlight HUDs.
 */
export function computeLayerDetectedSummary(
  vectorShapes: CadDetectedShape[] | undefined,
  vectorSegments: PdfVectorSegment[] | undefined,
  layerIndex: number,
  pageWidthPx: number,
  pageHeightPx: number,
  calibration: PageCalibration | undefined,
  displayUnit: MeasurementUnit,
  language: AppLanguage
): LayerDetectedSummary {
  const safeW = Math.max(1, pageWidthPx);
  const safeH = Math.max(1, pageHeightPx);
  const seenSigs = new Set<string>();
  const coveredEdgeKeys = new Set<string>();
  const EDGE_QUANT = 5000;

  const makeEdgeKey = (a: NormalizedPoint, b: NormalizedPoint): string => {
    const ax = Math.round(a.x * EDGE_QUANT);
    const ay = Math.round(a.y * EDGE_QUANT);
    const bx = Math.round(b.x * EDGE_QUANT);
    const by = Math.round(b.y * EDGE_QUANT);
    const ka = `${ax},${ay}`;
    const kb = `${bx},${by}`;
    return ka <= kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };

  let shapeCount = 0;
  let openCount = 0;
  let closedCount = 0;
  let standaloneSegmentCount = 0;
  let totalLengthVal = 0;
  let totalAreaVal = 0;
  let allCalibrated = Boolean(calibration);

  if (vectorShapes && vectorShapes.length > 0) {
    for (let i = 0; i < vectorShapes.length; i++) {
      const shape = vectorShapes[i];
      if (shape.layerIndex !== layerIndex || shape.points.length < 2) continue;
      const sig = getCanonicalShapeSignature(shape.points, shape.closed);
      if (sig && seenSigs.has(sig)) continue;
      if (sig) seenSigs.add(sig);

      shapeCount++;
      const edgeLimit = shape.closed ? shape.points.length : shape.points.length - 1;
      for (let e = 0; e < edgeLimit; e++) {
        coveredEdgeKeys.add(
          makeEdgeKey(shape.points[e], shape.points[(e + 1) % shape.points.length])
        );
      }

      if (shape.closed && shape.points.length >= 3) {
        closedCount++;
        const pm = computePolygonMetrics(
          shape.points,
          safeW,
          safeH,
          calibration,
          displayUnit,
          language
        );
        if (pm.calibrated) {
          totalAreaVal += pm.areaValue;
          totalLengthVal += pm.perimeterValue;
        } else {
          allCalibrated = false;
          totalAreaVal += pm.areaValue;
          totalLengthVal += pm.perimeterValue;
        }
      } else {
        openCount++;
        const lm = computePolylineMetrics(
          shape.points,
          safeW,
          safeH,
          calibration,
          displayUnit,
          language
        );
        if (!lm.calibrated) allCalibrated = false;
        totalLengthVal += lm.totalValue;
      }
    }
  }

  if (vectorSegments && vectorSegments.length > 0) {
    for (let i = 0; i < vectorSegments.length; i++) {
      const seg = vectorSegments[i];
      if (seg.layerIndex !== layerIndex || seg.lengthNorm < 0.001) continue;
      const ek = makeEdgeKey(seg.p1, seg.p2);
      if (coveredEdgeKeys.has(ek)) continue;
      coveredEdgeKeys.add(ek);
      standaloneSegmentCount++;
      const d = formatDistanceLabel(
        seg.p1,
        seg.p2,
        safeW,
        safeH,
        calibration,
        displayUnit,
        language
      );
      if (!d.calibrated) allCalibrated = false;
      totalLengthVal += d.value;
    }
  }

  const unitShort = TRANSLATIONS[language].units[displayUnit].short;
  const areaShort = TRANSLATIONS[language].areaUnits[displayUnit];

  return {
    layerIndex,
    shapeCount,
    openCount,
    closedCount,
    standaloneSegmentCount,
    totalLengthText: `${formatNumeric(totalLengthVal)} ${allCalibrated ? unitShort : 'px'}`,
    totalAreaText: `${formatNumeric(totalAreaVal)} ${allCalibrated ? areaShort : 'px²'}`,
    calibrated: allCalibrated,
  };
}



