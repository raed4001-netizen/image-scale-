/**
 * Game-Engine Style WebGL2 / WebGL1 Custom GLSL Shader Renderer for CAD & Blueprints.
 * - Uses WebGL2 Hardware Instanced Anti-Aliased Screen-Space Thick-Line Quads (`drawArraysInstanced`)
 *   over the exact existing VBOs (zero extra CPU packing or VRAM), with automatic WebGL1 `gl.LINES` fallback.
 * - Supports instant 0ms GPU Reading Themes (Crisp Paper White vs Dark CAD Model-Space) and
 *   adjustable vector line thickness (`u_lineWidth`), plus Android `webglcontextlost`/`restored` recovery.
 */

const VERTEX_SHADER_SRC = `
attribute vec2 a_normPos;
attribute vec4 a_color;

uniform vec2 u_stageSize;
uniform vec2 u_pan;
uniform float u_zoom;
uniform vec2 u_viewportSize;
uniform float u_darkMode;
uniform float u_adjustTheme;

varying vec4 v_color;

vec4 adjustCadColor(vec4 col, float darkMode) {
  if (darkMode < 0.5) return col;
  float lum = dot(col.rgb, vec3(0.299, 0.587, 0.114));
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float chroma = maxC - minC;
  if (chroma < 0.14) {
    if (lum < 0.28) {
      return vec4(0.945, 0.961, 0.976, col.a);
    }
    float inv = clamp(1.05 - lum, 0.48, 0.95);
    return vec4(vec3(inv), col.a);
  }
  float boost = lum < 0.52 ? clamp(0.58 / max(lum, 0.12), 1.0, 2.35) : 1.05;
  vec3 vivid = clamp(col.rgb * boost + vec3(0.08), 0.0, 1.0);
  return vec4(vivid, col.a);
}

void main() {
  vec2 screenPx = a_normPos * u_stageSize * u_zoom + u_pan;
  vec2 safeVp = max(u_viewportSize, vec2(1.0, 1.0));
  vec2 clip = (screenPx / safeVp) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  v_color = u_adjustTheme > 0.5 ? adjustCadColor(a_color, u_darkMode) : a_color;
}
`;

const FRAGMENT_SHADER_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

varying vec4 v_color;

void main() {
  gl_FragColor = v_color;
}
`;

import type { CadGpuBlockInstances } from '../types/scalemeter';
import {
  computeInteractiveWebGlDpr,
  shouldUseFastOverviewLines,
} from './spatialIndex';

const INSTANCED_AA_LINE_VS = `#version 300 es
layout(location = 0) in vec2 a_quad;
layout(location = 1) in vec4 a_seg;
layout(location = 2) in vec4 a_color;
layout(location = 3) in vec2 a_dash;

uniform vec2 u_stageSize;
uniform vec2 u_pan;
uniform float u_zoom;
uniform vec2 u_viewportSize;
uniform float u_dpr;
uniform float u_lineWidth;
uniform float u_darkMode;

out float v_edgeDist;
out float v_halfW;
out float v_feather;
out float v_alongPx;
out float v_cyclePx;
out float v_dashRatio;
out vec4 v_color;

vec4 adjustCadColor(vec4 col, float darkMode) {
  if (darkMode < 0.5) return col;
  float lum = dot(col.rgb, vec3(0.299, 0.587, 0.114));
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float chroma = maxC - minC;
  if (chroma < 0.14) {
    if (lum < 0.28) {
      return vec4(0.945, 0.961, 0.976, col.a);
    }
    float inv = clamp(1.05 - lum, 0.48, 0.95);
    return vec4(vec3(inv), col.a);
  }
  float boost = lum < 0.52 ? clamp(0.58 / max(lum, 0.12), 1.0, 2.35) : 1.05;
  vec3 vivid = clamp(col.rgb * boost + vec3(0.08), 0.0, 1.0);
  return vec4(vivid, col.a);
}

void main() {
  vec2 p0 = a_seg.xy * u_stageSize * u_zoom + u_pan;
  vec2 p1 = a_seg.zw * u_stageSize * u_zoom + u_pan;

  // Hardware GPU viewport frustum culling: skip off-screen segments with zero fragment work
  vec2 minB = min(p0, p1);
  vec2 maxB = max(p0, p1);
  float cullPad = max(4.0, u_lineWidth * 2.0);
  if (maxB.x < -cullPad || minB.x > u_viewportSize.x + cullPad ||
      maxB.y < -cullPad || minB.y > u_viewportSize.y + cullPad) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    v_edgeDist = 0.0;
    v_halfW = 0.0;
    v_feather = 0.0;
    v_alongPx = 0.0;
    v_cyclePx = 0.0;
    v_dashRatio = 1.0;
    v_color = vec4(0.0);
    return;
  }

  vec2 delta = p1 - p0;
  float segLen = length(delta);
  vec2 dir = segLen > 0.0005 ? (delta / segLen) : vec2(1.0, 0.0);
  vec2 norm = vec2(-dir.y, dir.x);

  float halfW = max(0.45, u_lineWidth * 0.54);
  float feather = 0.72 / max(1.0, u_dpr);
  float ext = halfW + feather;
  float capExt = min(halfW * 0.45, 0.85);

  vec2 posAlong = mix(p0 - dir * capExt, p1 + dir * capExt, a_quad.x);
  vec2 screenPx = posAlong + norm * (a_quad.y * ext);

  vec2 safeVp = max(u_viewportSize, vec2(1.0, 1.0));
  vec2 clip = (screenPx / safeVp) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);

  v_edgeDist = a_quad.y * ext;
  v_halfW = halfW;
  v_feather = feather;
  v_alongPx = a_quad.x * segLen;
  float rawCyclePx = a_dash.x * max(u_stageSize.x, u_stageSize.y) * u_zoom;
  v_cyclePx = a_dash.x > 0.00001 ? clamp(rawCyclePx, 5.0, 96.0) : 0.0;
  v_dashRatio = a_dash.y;
  v_color = adjustCadColor(a_color, u_darkMode);
}
`;

const INSTANCED_AA_LINE_FS = `#version 300 es
precision highp float;

in float v_edgeDist;
in float v_halfW;
in float v_feather;
in float v_alongPx;
in float v_cyclePx;
in float v_dashRatio;
in vec4 v_color;

out vec4 fragColor;

void main() {
  if (v_cyclePx > 0.5) {
    float phase = fract(v_alongPx / v_cyclePx);
    if (v_dashRatio > 0.0 && v_dashRatio < 0.995) {
      if (phase > v_dashRatio) discard;
    } else if (v_dashRatio < 0.0) {
      // Negative dashRatio encodes dash-gap-dot-gap (e.g. CENTER / DASHDOT)
      float mainDash = clamp(-v_dashRatio, 0.35, 0.72);
      float dotStart = mix(mainDash, 1.0, 0.42);
      float dotEnd = min(0.92, dotStart + 0.12);
      if (phase > mainDash && (phase < dotStart || phase > dotEnd)) discard;
    }
  }
  float d = abs(v_edgeDist);
  float cov = 1.0 - smoothstep(max(0.0, v_halfW - v_feather), v_halfW + v_feather, d);
  float alpha = v_color.a * cov;
  if (alpha <= 0.004) discard;
  fragColor = vec4(v_color.rgb, alpha);
}
`;

const BLOCK_INSTANCED_LINE_VS = `#version 300 es
layout(location = 0) in vec4 a_seg;
layout(location = 1) in vec2 a_quad;
layout(location = 2) in vec4 a_tmplColor;
layout(location = 3) in vec2 a_dash;
layout(location = 4) in vec4 a_matABCD;
layout(location = 5) in vec2 a_matT;
layout(location = 6) in vec4 a_instColor;

uniform vec2 u_stageSize;
uniform vec2 u_pan;
uniform float u_zoom;
uniform vec2 u_viewportSize;
uniform float u_dpr;
uniform float u_lineWidth;
uniform float u_darkMode;

out float v_edgeDist;
out float v_halfW;
out float v_feather;
out float v_alongPx;
out float v_cyclePx;
out float v_dashRatio;
out vec4 v_color;

vec4 adjustCadColor(vec4 col, float darkMode) {
  if (darkMode < 0.5) return col;
  float lum = dot(col.rgb, vec3(0.299, 0.587, 0.114));
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float chroma = maxC - minC;
  if (chroma < 0.14) {
    if (lum < 0.28) return vec4(0.945, 0.961, 0.976, col.a);
    float inv = clamp(1.05 - lum, 0.48, 0.95);
    return vec4(vec3(inv), col.a);
  }
  float boost = lum < 0.52 ? clamp(0.58 / max(lum, 0.12), 1.0, 2.35) : 1.05;
  vec3 vivid = clamp(col.rgb * boost + vec3(0.08), 0.0, 1.0);
  return vec4(vivid, col.a);
}

void main() {
  vec2 n0 = vec2(
    a_matABCD.x * a_seg.x + a_matABCD.z * a_seg.y + a_matT.x,
    a_matABCD.y * a_seg.x + a_matABCD.w * a_seg.y + a_matT.y
  );
  vec2 n1 = vec2(
    a_matABCD.x * a_seg.z + a_matABCD.z * a_seg.w + a_matT.x,
    a_matABCD.y * a_seg.z + a_matABCD.w * a_seg.w + a_matT.y
  );
  vec2 p0 = n0 * u_stageSize * u_zoom + u_pan;
  vec2 p1 = n1 * u_stageSize * u_zoom + u_pan;

  vec2 minB = min(p0, p1);
  vec2 maxB = max(p0, p1);
  float cullPad = max(4.0, u_lineWidth * 2.0);
  if (maxB.x < -cullPad || minB.x > u_viewportSize.x + cullPad ||
      maxB.y < -cullPad || minB.y > u_viewportSize.y + cullPad) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    v_edgeDist = 0.0;
    v_halfW = 0.0;
    v_feather = 0.0;
    v_alongPx = 0.0;
    v_cyclePx = 0.0;
    v_dashRatio = 1.0;
    v_color = vec4(0.0);
    return;
  }

  vec2 delta = p1 - p0;
  float segLen = length(delta);
  vec2 dir = segLen > 0.0005 ? (delta / segLen) : vec2(1.0, 0.0);
  vec2 norm = vec2(-dir.y, dir.x);

  float halfW = max(0.45, u_lineWidth * 0.54);
  float feather = 0.72 / max(1.0, u_dpr);
  float ext = halfW + feather;
  float capExt = min(halfW * 0.45, 0.85);

  vec2 posAlong = mix(p0 - dir * capExt, p1 + dir * capExt, a_quad.x);
  vec2 screenPx = posAlong + norm * (a_quad.y * ext);

  vec2 safeVp = max(u_viewportSize, vec2(1.0, 1.0));
  vec2 clip = (screenPx / safeVp) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);

  v_edgeDist = a_quad.y * ext;
  v_halfW = halfW;
  v_feather = feather;
  v_alongPx = a_quad.x * segLen;
  float rawCyclePx = a_dash.x * max(u_stageSize.x, u_stageSize.y) * u_zoom;
  v_cyclePx = a_dash.x > 0.00001 ? clamp(rawCyclePx, 5.0, 96.0) : 0.0;
  v_dashRatio = a_dash.y;
  vec4 chosenCol = a_instColor.a > 0.01 ? vec4(a_instColor.rgb, a_tmplColor.a) : a_tmplColor;
  v_color = adjustCadColor(chosenCol, u_darkMode);
}
`;

const BLOCK_INSTANCED_FILL_VS = `#version 300 es
layout(location = 0) in vec2 a_pos;
layout(location = 1) in vec4 a_tmplColor;
layout(location = 2) in vec4 a_matABCD;
layout(location = 3) in vec2 a_matT;
layout(location = 4) in vec4 a_instColor;

uniform vec2 u_stageSize;
uniform vec2 u_pan;
uniform float u_zoom;
uniform vec2 u_viewportSize;
uniform float u_darkMode;

out vec4 v_color;

vec4 adjustCadColor(vec4 col, float darkMode) {
  if (darkMode < 0.5) return col;
  float lum = dot(col.rgb, vec3(0.299, 0.587, 0.114));
  float maxC = max(col.r, max(col.g, col.b));
  float minC = min(col.r, min(col.g, col.b));
  float chroma = maxC - minC;
  if (chroma < 0.14) {
    if (lum < 0.28) return vec4(0.945, 0.961, 0.976, col.a);
    float inv = clamp(1.05 - lum, 0.48, 0.95);
    return vec4(vec3(inv), col.a);
  }
  float boost = lum < 0.52 ? clamp(0.58 / max(lum, 0.12), 1.0, 2.35) : 1.05;
  vec3 vivid = clamp(col.rgb * boost + vec3(0.08), 0.0, 1.0);
  return vec4(vivid, col.a);
}

void main() {
  vec2 np = vec2(
    a_matABCD.x * a_pos.x + a_matABCD.z * a_pos.y + a_matT.x,
    a_matABCD.y * a_pos.x + a_matABCD.w * a_pos.y + a_matT.y
  );
  vec2 screenPx = np * u_stageSize * u_zoom + u_pan;
  vec2 safeVp = max(u_viewportSize, vec2(1.0, 1.0));
  vec2 clip = (screenPx / safeVp) * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
  vec4 chosenCol = a_instColor.a > 0.01 ? vec4(a_instColor.rgb, a_tmplColor.a) : a_tmplColor;
  v_color = adjustCadColor(chosenCol, u_darkMode);
}
`;

const BLOCK_INSTANCED_FILL_FS = `#version 300 es
precision highp float;
in vec4 v_color;
out vec4 fragColor;
void main() {
  fragColor = v_color;
}
`;

// Unit quad for instanced screen-space AA line expansion: (t along segment, normal side)
const UNIT_LINE_QUAD = new Float32Array([
  0, -1,
  0,  1,
  1,  1,
  0, -1,
  1,  1,
  1, -1,
]);

// Architectural drafting sheet quad (2 triangles in normalized [0..1] coords)
const SHEET_QUAD_POS = new Float32Array([
  0, 0,
  1, 0,
  0, 1,
  0, 1,
  1, 0,
  1, 1,
]);

const SHEET_QUAD_LIGHT_COLORS = new Uint8Array([
  255, 255, 255, 255,
  255, 255, 255, 255,
  255, 255, 255, 255,
  255, 255, 255, 255,
  255, 255, 255, 255,
  255, 255, 255, 255,
]);

const SHEET_QUAD_DARK_COLORS = new Uint8Array([
  11, 15, 20, 255,
  11, 15, 20, 255,
  11, 15, 20, 255,
  11, 15, 20, 255,
  11, 15, 20, 255,
  11, 15, 20, 255,
]);

// Subtle border around drafting sheet (8 vertices = 4 lines)
const SHEET_BORDER_POS = new Float32Array([
  0, 0, 1, 0,
  1, 0, 1, 1,
  1, 1, 0, 1,
  0, 1, 0, 0,
]);

const SHEET_BORDER_LIGHT_COLORS = new Uint8Array([
  203, 213, 225, 255, 203, 213, 225, 255,
  203, 213, 225, 255, 203, 213, 225, 255,
  203, 213, 225, 255, 203, 213, 225, 255,
  203, 213, 225, 255, 203, 213, 225, 255,
]);

const SHEET_BORDER_DARK_COLORS = new Uint8Array([
  36, 48, 64, 96, 36, 48, 64, 96,
  36, 48, 64, 96, 36, 48, 64, 96,
  36, 48, 64, 96, 36, 48, 64, 96,
  36, 48, 64, 96, 36, 48, 64, 96,
]);

/**
 * Parses a `#RRGGBB` or `#RGB` CSS hex string into clamped `[r, g, b, a]` bytes.
 */
export function colorHexToRgbaBytes(hex: string): [number, number, number, number] {
  if (!hex || hex[0] !== '#') return [17, 24, 39, 255];
  if (hex.length === 7) {
    const r = Number.parseInt(hex.slice(1, 3), 16);
    const g = Number.parseInt(hex.slice(3, 5), 16);
    const b = Number.parseInt(hex.slice(5, 7), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b, 255];
    }
  } else if (hex.length === 4) {
    const r = Number.parseInt(hex[1] + hex[1], 16);
    const g = Number.parseInt(hex[2] + hex[2], 16);
    const b = Number.parseInt(hex[3] + hex[3], 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return [r, g, b, 255];
    }
  }
  return [17, 24, 39, 255];
}

/**
 * Pure theme color transform mirroring the GLSL shader's hue-preserving CAD Dark Mode mapping,
 * shared with Canvas2D text overlays and unit tests.
 */
export function transformCadHexForTheme(hex: string, darkMode: boolean): string {
  if (!darkMode) return hex;
  const [r, g, b] = colorHexToRgbaBytes(hex);
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const lum = 0.299 * rn + 0.587 * gn + 0.114 * bn;
  const maxC = Math.max(rn, gn, bn);
  const minC = Math.min(rn, gn, bn);
  const chroma = maxC - minC;

  let outR: number;
  let outG: number;
  let outB: number;
  if (chroma < 0.14) {
    if (lum < 0.28) {
      return '#F1F5F9';
    }
    const inv = Math.max(0.48, Math.min(0.95, 1.05 - lum));
    const v = Math.round(inv * 255);
    outR = v;
    outG = v;
    outB = v;
  } else {
    const boost = lum < 0.52 ? Math.max(1.0, Math.min(2.35, 0.58 / Math.max(lum, 0.12))) : 1.05;
    outR = Math.round(Math.max(0, Math.min(1, rn * boost + 0.08)) * 255);
    outG = Math.round(Math.max(0, Math.min(1, gn * boost + 0.08)) * 255);
    outB = Math.round(Math.max(0, Math.min(1, bn * boost + 0.08)) * 255);
  }
  return `#${((1 << 24) | (outR << 16) | (outG << 8) | outB).toString(16).slice(1)}`;
}

export const SPATIAL_GRID_N = 16;
export const SPATIAL_WIDE_BUCKET = SPATIAL_GRID_N * SPATIAL_GRID_N; // 256
export const SPATIAL_TOTAL_BUCKETS = SPATIAL_WIDE_BUCKET + 1;

export interface SpatialLineBuckets {
  segmentCount: number;
  bucketStarts: Int32Array;
  bucketCounts: Int32Array;
  packedCoords: Float32Array;
  packedColors: Uint8Array;
  packedDashes?: Float32Array;
}

export interface DrawSegmentSlice {
  startSeg: number;
  count: number;
}

/**
 * Partitions dense CAD segments into a 16x16 spatial grid (+1 wide/overflow bucket)
 * using a fast 2-pass counting sort so each row slice is contiguous in GPU VRAM.
 */
export function buildSpatialLineBuckets(
  lineCoords: Float32Array,
  lineColors: Uint8Array,
  segmentCount: number,
  lineDashes?: Float32Array
): SpatialLineBuckets {
  const bucketCounts = new Int32Array(SPATIAL_TOTAL_BUCKETS);
  const segBucket = new Uint16Array(segmentCount);

  for (let i = 0; i < segmentCount; i++) {
    const cBase = i * 4;
    const x0 = lineCoords[cBase];
    const y0 = lineCoords[cBase + 1];
    const x1 = lineCoords[cBase + 2];
    const y1 = lineCoords[cBase + 3];

    const minX = x0 < x1 ? x0 : x1;
    const maxX = x0 > x1 ? x0 : x1;
    const minY = y0 < y1 ? y0 : y1;
    const maxY = y0 > y1 ? y0 : y1;

    let bucket = SPATIAL_WIDE_BUCKET;
    if (minX >= 0 && maxX < 1 && minY >= 0 && maxY < 1) {
      const c0 = (minX * SPATIAL_GRID_N) | 0;
      const c1 = (maxX * SPATIAL_GRID_N) | 0;
      const r0 = (minY * SPATIAL_GRID_N) | 0;
      const r1 = (maxY * SPATIAL_GRID_N) | 0;
      if (c1 - c0 <= 1 && r1 - r0 <= 1) {
        bucket = r0 * SPATIAL_GRID_N + c0;
      }
    }
    segBucket[i] = bucket;
    bucketCounts[bucket]++;
  }

  const bucketStarts = new Int32Array(SPATIAL_TOTAL_BUCKETS);
  const writePos = new Int32Array(SPATIAL_TOTAL_BUCKETS);
  let cursor = 0;
  for (let b = 0; b < SPATIAL_TOTAL_BUCKETS; b++) {
    bucketStarts[b] = cursor;
    writePos[b] = cursor;
    cursor += bucketCounts[b];
  }

  const packedCoords = new Float32Array(segmentCount * 4);
  const packedColors = new Uint8Array(segmentCount * 8);
  const hasDashes = Boolean(lineDashes && lineDashes.length >= segmentCount * 2);
  const packedDashes = hasDashes ? new Float32Array(segmentCount * 2) : undefined;

  for (let i = 0; i < segmentCount; i++) {
    const b = segBucket[i];
    const dstSeg = writePos[b]++;
    const srcC = i * 4;
    const dstC = dstSeg * 4;
    packedCoords[dstC] = lineCoords[srcC];
    packedCoords[dstC + 1] = lineCoords[srcC + 1];
    packedCoords[dstC + 2] = lineCoords[srcC + 2];
    packedCoords[dstC + 3] = lineCoords[srcC + 3];

    const srcK = i * 8;
    const dstK = dstSeg * 8;
    packedColors[dstK] = lineColors[srcK];
    packedColors[dstK + 1] = lineColors[srcK + 1];
    packedColors[dstK + 2] = lineColors[srcK + 2];
    packedColors[dstK + 3] = lineColors[srcK + 3];
    packedColors[dstK + 4] = lineColors[srcK + 4];
    packedColors[dstK + 5] = lineColors[srcK + 5];
    packedColors[dstK + 6] = lineColors[srcK + 6];
    packedColors[dstK + 7] = lineColors[srcK + 7];

    if (packedDashes && lineDashes) {
      const srcD = i * 2;
      const dstD = dstSeg * 2;
      packedDashes[dstD] = lineDashes[srcD];
      packedDashes[dstD + 1] = lineDashes[srcD + 1];
    }
  }

  return {
    segmentCount,
    bucketStarts,
    bucketCounts,
    packedCoords,
    packedColors,
    packedDashes,
  };
}

/**
 * Returns minimal merged contiguous VBO slices intersecting the normalized viewport frustum.
 */
export function queryVisibleLineRanges(
  buckets: SpatialLineBuckets,
  visMinX: number,
  visMinY: number,
  visMaxX: number,
  visMaxY: number
): { slices: DrawSegmentSlice[]; visibleSegments: number } {
  // Expand start by 1 cell because cell (c, r) may hold 2-cell segments reaching (c+2, r+2)/16
  const cStart = Math.max(0, Math.floor(visMinX * SPATIAL_GRID_N) - 1);
  const cEnd = Math.min(SPATIAL_GRID_N - 1, Math.floor(visMaxX * SPATIAL_GRID_N));
  const rStart = Math.max(0, Math.floor(visMinY * SPATIAL_GRID_N) - 1);
  const rEnd = Math.min(SPATIAL_GRID_N - 1, Math.floor(visMaxY * SPATIAL_GRID_N));

  const slices: DrawSegmentSlice[] = [];
  let visibleSegments = 0;

  if (cStart <= cEnd && rStart <= rEnd) {
    for (let r = rStart; r <= rEnd; r++) {
      const bFirst = r * SPATIAL_GRID_N + cStart;
      const bLast = r * SPATIAL_GRID_N + cEnd;
      const startSeg = buckets.bucketStarts[bFirst];
      const endSeg = buckets.bucketStarts[bLast] + buckets.bucketCounts[bLast];
      const count = endSeg - startSeg;
      if (count > 0) {
        const prev = slices[slices.length - 1];
        if (prev && prev.startSeg + prev.count === startSeg) {
          prev.count += count;
        } else {
          slices.push({ startSeg, count });
        }
        visibleSegments += count;
      }
    }
  }

  const wideCount = buckets.bucketCounts[SPATIAL_WIDE_BUCKET];
  if (wideCount > 0) {
    const wideStart = buckets.bucketStarts[SPATIAL_WIDE_BUCKET];
    const prev = slices[slices.length - 1];
    if (prev && prev.startSeg + prev.count === wideStart) {
      prev.count += wideCount;
    } else {
      slices.push({ startSeg: wideStart, count: wideCount });
    }
    visibleSegments += wideCount;
  }

  return { slices, visibleSegments };
}

interface CompiledBasicShader {
  program: WebGLProgram;
  aNormPos: number;
  aColor: number;
  uStageSize: WebGLUniformLocation | null;
  uPan: WebGLUniformLocation | null;
  uZoom: WebGLUniformLocation | null;
  uViewportSize: WebGLUniformLocation | null;
  uDarkMode: WebGLUniformLocation | null;
  uAdjustTheme: WebGLUniformLocation | null;
}

interface CompiledInstancedShader {
  program: WebGLProgram;
  uStageSize: WebGLUniformLocation | null;
  uPan: WebGLUniformLocation | null;
  uZoom: WebGLUniformLocation | null;
  uViewportSize: WebGLUniformLocation | null;
  uDpr: WebGLUniformLocation | null;
  uLineWidth: WebGLUniformLocation | null;
  uDarkMode: WebGLUniformLocation | null;
}

interface CompiledBlockFillShader {
  program: WebGLProgram;
  uStageSize: WebGLUniformLocation | null;
  uPan: WebGLUniformLocation | null;
  uZoom: WebGLUniformLocation | null;
  uViewportSize: WebGLUniformLocation | null;
  uDarkMode: WebGLUniformLocation | null;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function linkShaderProgram(
  gl: WebGLRenderingContext,
  vsSrc: string,
  fsSrc: string
): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  if (!vs || !fs) {
    if (vs) gl.deleteShader(vs);
    if (fs) gl.deleteShader(fs);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    return null;
  }
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function createBasicCadShader(gl: WebGLRenderingContext): CompiledBasicShader | null {
  const program = linkShaderProgram(gl, VERTEX_SHADER_SRC, FRAGMENT_SHADER_SRC);
  if (!program) return null;

  const aNormPos = gl.getAttribLocation(program, 'a_normPos');
  const aColor = gl.getAttribLocation(program, 'a_color');
  if (aNormPos < 0 || aColor < 0) {
    gl.deleteProgram(program);
    return null;
  }

  return {
    program,
    aNormPos,
    aColor,
    uStageSize: gl.getUniformLocation(program, 'u_stageSize'),
    uPan: gl.getUniformLocation(program, 'u_pan'),
    uZoom: gl.getUniformLocation(program, 'u_zoom'),
    uViewportSize: gl.getUniformLocation(program, 'u_viewportSize'),
    uDarkMode: gl.getUniformLocation(program, 'u_darkMode'),
    uAdjustTheme: gl.getUniformLocation(program, 'u_adjustTheme'),
  };
}

function createInstancedLineShader(gl: WebGL2RenderingContext): CompiledInstancedShader | null {
  const program = linkShaderProgram(gl, INSTANCED_AA_LINE_VS, INSTANCED_AA_LINE_FS);
  if (!program) return null;
  return {
    program,
    uStageSize: gl.getUniformLocation(program, 'u_stageSize'),
    uPan: gl.getUniformLocation(program, 'u_pan'),
    uZoom: gl.getUniformLocation(program, 'u_zoom'),
    uViewportSize: gl.getUniformLocation(program, 'u_viewportSize'),
    uDpr: gl.getUniformLocation(program, 'u_dpr'),
    uLineWidth: gl.getUniformLocation(program, 'u_lineWidth'),
    uDarkMode: gl.getUniformLocation(program, 'u_darkMode'),
  };
}

function createBlockInstancedLineShader(gl: WebGL2RenderingContext): CompiledInstancedShader | null {
  const program = linkShaderProgram(gl, BLOCK_INSTANCED_LINE_VS, INSTANCED_AA_LINE_FS);
  if (!program) return null;
  return {
    program,
    uStageSize: gl.getUniformLocation(program, 'u_stageSize'),
    uPan: gl.getUniformLocation(program, 'u_pan'),
    uZoom: gl.getUniformLocation(program, 'u_zoom'),
    uViewportSize: gl.getUniformLocation(program, 'u_viewportSize'),
    uDpr: gl.getUniformLocation(program, 'u_dpr'),
    uLineWidth: gl.getUniformLocation(program, 'u_lineWidth'),
    uDarkMode: gl.getUniformLocation(program, 'u_darkMode'),
  };
}

function createBlockInstancedFillShader(gl: WebGL2RenderingContext): CompiledBlockFillShader | null {
  const program = linkShaderProgram(gl, BLOCK_INSTANCED_FILL_VS, BLOCK_INSTANCED_FILL_FS);
  if (!program) return null;
  return {
    program,
    uStageSize: gl.getUniformLocation(program, 'u_stageSize'),
    uPan: gl.getUniformLocation(program, 'u_pan'),
    uZoom: gl.getUniformLocation(program, 'u_zoom'),
    uViewportSize: gl.getUniformLocation(program, 'u_viewportSize'),
    uDarkMode: gl.getUniformLocation(program, 'u_darkMode'),
  };
}

function isWebGL2Context(gl: WebGLRenderingContext | WebGL2RenderingContext): gl is WebGL2RenderingContext {
  return typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
}

function acquireWebGLContext(
  canvas: HTMLCanvasElement,
  preserveDrawingBuffer: boolean
): { gl: WebGLRenderingContext | WebGL2RenderingContext; isWebGL2: boolean } | null {
  try {
    // WebGL2 uses per-pixel analytic AA in GLSL quads, so hardware MSAA is redundant
    // and adds 4x fillrate cost on mobile & software GPUs.
    const gl2 = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer,
      powerPreference: 'high-performance',
    }) as WebGL2RenderingContext | null;
    if (gl2) return { gl: gl2, isWebGL2: true };
    const gl1 = canvas.getContext('webgl', {
      alpha: true,
      antialias: true,
      depth: false,
      stencil: false,
      preserveDrawingBuffer,
      powerPreference: 'high-performance',
    }) as WebGLRenderingContext | null;
    if (gl1) return { gl: gl1, isWebGL2: false };
    return null;
  } catch {
    return null;
  }
}

function detectSoftwareWebGLRenderer(
  gl: WebGLRenderingContext | WebGL2RenderingContext
): boolean {
  try {
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const raw = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    return /swiftshader|llvmpipe|software|softpipe|mesa offscreen/i.test(raw);
  } catch {
    return false;
  }
}

export interface WebGLCadViewportFrame {
  stageWidth: number;
  stageHeight: number;
  panX: number;
  panY: number;
  zoom: number;
  viewportWidth: number;
  viewportHeight: number;
  dpr: number;
  darkMode?: boolean;
  lineWidth?: number;
  interacting?: boolean;
  mobileProfile?: boolean;
  fastOverview?: boolean;
}

export interface WebGLCadViewportController {
  isReady: () => boolean;
  isInstancedAAActive: () => boolean;
  invalidateFrame: () => void;
  uploadGeometry: (
    lineCoords: Float32Array,
    lineColors: Uint8Array,
    vertexCount: number,
    fillCoords?: Float32Array,
    fillColors?: Uint8Array,
    fillVertexCount?: number,
    lineDashes?: Float32Array,
    blockInstances?: CadGpuBlockInstances | null,
    hiddenLayerIndices?: ReadonlySet<number>
  ) => void;
  renderFrame: (frame: WebGLCadViewportFrame) => void;
  dispose: () => void;
}

export function shouldDeferWebGlFrame(params: {
  canvasClientWidth: number;
  canvasClientHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  stageWidth: number;
  stageHeight: number;
}): boolean {
  return (
    params.canvasClientWidth <= 0 ||
    params.canvasClientHeight <= 0 ||
    params.viewportWidth <= 0 ||
    params.viewportHeight <= 0 ||
    params.stageWidth <= 0 ||
    params.stageHeight <= 0
  );
}

interface PackedBlockTemplateRanges {
  lineVertStart: number;
  lineVertCount: number;
  fillVertStart: number;
  fillVertCount: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface PackedBlockDrawBatch {
  tmplIdx: number;
  instOffset: number;
  instCount: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * Mounts an interactive GPU-accelerated WebGL2/WebGL1 shader viewport on an HTMLCanvasElement.
 * Uploads geometry + dashed attributes + instanced CAD blocks once to GPU VRAM and renders
 * pan/zoom/theme/thickness updates in O(1) via uniforms.
 */
export function createWebGLCadViewport(
  canvas: HTMLCanvasElement,
  preserveDrawingBuffer = false,
  onContextRestored?: () => void,
  allowSpatialBuckets = !preserveDrawingBuffer
): WebGLCadViewportController | null {
  const acquired = acquireWebGLContext(canvas, preserveDrawingBuffer);
  if (!acquired) return null;
  const { gl, isWebGL2 } = acquired;
  const isSoftwareRenderer = detectSoftwareWebGLRenderer(gl);

  interface GlBundle {
    basic: CompiledBasicShader;
    instanced: CompiledInstancedShader | null;
    instancedVao: WebGLVertexArrayObject | null;
    blockLineShader: CompiledInstancedShader | null;
    blockLineVao: WebGLVertexArrayObject | null;
    blockFillShader: CompiledBlockFillShader | null;
    blockFillVao: WebGLVertexArrayObject | null;
    unitQuadBuf: WebGLBuffer | null;
    quadPosBuf: WebGLBuffer;
    quadLightColorBuf: WebGLBuffer;
    quadDarkColorBuf: WebGLBuffer;
    borderPosBuf: WebGLBuffer;
    borderLightColorBuf: WebGLBuffer;
    borderDarkColorBuf: WebGLBuffer;
    fillPosBuf: WebGLBuffer;
    fillColorBuf: WebGLBuffer;
    linePosBuf: WebGLBuffer;
    lineColorBuf: WebGLBuffer;
    lineDashBuf: WebGLBuffer;
    // Block instancing VBOs (WebGL2 hardware instanced)
    blkTmplSegBuf: WebGLBuffer | null;
    blkTmplQuadBuf: WebGLBuffer | null;
    blkTmplColBuf: WebGLBuffer | null;
    blkTmplDashBuf: WebGLBuffer | null;
    blkTmplFillPosBuf: WebGLBuffer | null;
    blkTmplFillColBuf: WebGLBuffer | null;
    blkTmplFastPosBuf: WebGLBuffer | null;
    blkTmplFastColBuf: WebGLBuffer | null;
    blkFastLineVao: WebGLVertexArrayObject | null;
    blkInstMatABCDBuf: WebGLBuffer | null;
    blkInstMatTBuf: WebGLBuffer | null;
    blkInstColBuf: WebGLBuffer | null;
  }

  const buildResources = (): GlBundle | null => {
    const basic = createBasicCadShader(gl);
    if (!basic) return null;

    const quadPosBuf = gl.createBuffer();
    const quadLightColorBuf = gl.createBuffer();
    const quadDarkColorBuf = gl.createBuffer();
    const borderPosBuf = gl.createBuffer();
    const borderLightColorBuf = gl.createBuffer();
    const borderDarkColorBuf = gl.createBuffer();
    const fillPosBuf = gl.createBuffer();
    const fillColorBuf = gl.createBuffer();
    const linePosBuf = gl.createBuffer();
    const lineColorBuf = gl.createBuffer();
    const lineDashBuf = gl.createBuffer();

    if (
      !quadPosBuf ||
      !quadLightColorBuf ||
      !quadDarkColorBuf ||
      !borderPosBuf ||
      !borderLightColorBuf ||
      !borderDarkColorBuf ||
      !fillPosBuf ||
      !fillColorBuf ||
      !linePosBuf ||
      !lineColorBuf ||
      !lineDashBuf
    ) {
      return null;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, quadPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, SHEET_QUAD_POS, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadLightColorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, SHEET_QUAD_LIGHT_COLORS, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadDarkColorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, SHEET_QUAD_DARK_COLORS, gl.STATIC_DRAW);

    gl.bindBuffer(gl.ARRAY_BUFFER, borderPosBuf);
    gl.bufferData(gl.ARRAY_BUFFER, SHEET_BORDER_POS, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, borderLightColorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, SHEET_BORDER_LIGHT_COLORS, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, borderDarkColorBuf);
    gl.bufferData(gl.ARRAY_BUFFER, SHEET_BORDER_DARK_COLORS, gl.STATIC_DRAW);

    let instanced: CompiledInstancedShader | null = null;
    let instancedVao: WebGLVertexArrayObject | null = null;
    let blockLineShader: CompiledInstancedShader | null = null;
    let blockLineVao: WebGLVertexArrayObject | null = null;
    let blockFillShader: CompiledBlockFillShader | null = null;
    let blockFillVao: WebGLVertexArrayObject | null = null;
    let unitQuadBuf: WebGLBuffer | null = null;
    let blkTmplSegBuf: WebGLBuffer | null = null;
    let blkTmplQuadBuf: WebGLBuffer | null = null;
    let blkTmplColBuf: WebGLBuffer | null = null;
    let blkTmplDashBuf: WebGLBuffer | null = null;
    let blkTmplFillPosBuf: WebGLBuffer | null = null;
    let blkTmplFillColBuf: WebGLBuffer | null = null;
    let blkTmplFastPosBuf: WebGLBuffer | null = null;
    let blkTmplFastColBuf: WebGLBuffer | null = null;
    let blkFastLineVao: WebGLVertexArrayObject | null = null;
    let blkInstMatABCDBuf: WebGLBuffer | null = null;
    let blkInstMatTBuf: WebGLBuffer | null = null;
    let blkInstColBuf: WebGLBuffer | null = null;

    if (isWebGL2 && isWebGL2Context(gl)) {
      instanced = createInstancedLineShader(gl);
      if (instanced) {
        instancedVao = gl.createVertexArray();
        unitQuadBuf = gl.createBuffer();
        if (instancedVao && unitQuadBuf) {
          gl.bindVertexArray(instancedVao);

          gl.bindBuffer(gl.ARRAY_BUFFER, unitQuadBuf);
          gl.bufferData(gl.ARRAY_BUFFER, UNIT_LINE_QUAD, gl.STATIC_DRAW);
          gl.enableVertexAttribArray(0);
          gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
          gl.vertexAttribDivisor(0, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, linePosBuf);
          gl.enableVertexAttribArray(1);
          gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
          gl.vertexAttribDivisor(1, 1);

          gl.bindBuffer(gl.ARRAY_BUFFER, lineColorBuf);
          gl.enableVertexAttribArray(2);
          gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 8, 0);
          gl.vertexAttribDivisor(2, 1);

          gl.bindBuffer(gl.ARRAY_BUFFER, lineDashBuf);
          gl.enableVertexAttribArray(3);
          gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 8, 0);
          gl.vertexAttribDivisor(3, 1);

          gl.bindVertexArray(null);
        } else {
          instanced = null;
        }
      }

      blockLineShader = createBlockInstancedLineShader(gl);
      blockFillShader = createBlockInstancedFillShader(gl);
      blkTmplSegBuf = gl.createBuffer();
      blkTmplQuadBuf = gl.createBuffer();
      blkTmplColBuf = gl.createBuffer();
      blkTmplDashBuf = gl.createBuffer();
      blkTmplFillPosBuf = gl.createBuffer();
      blkTmplFillColBuf = gl.createBuffer();
      blkInstMatABCDBuf = gl.createBuffer();
      blkInstMatTBuf = gl.createBuffer();
      blkInstColBuf = gl.createBuffer();

      if (
        blockLineShader &&
        blockFillShader &&
        blkTmplSegBuf &&
        blkTmplQuadBuf &&
        blkTmplColBuf &&
        blkTmplDashBuf &&
        blkTmplFillPosBuf &&
        blkTmplFillColBuf &&
        blkInstMatABCDBuf &&
        blkInstMatTBuf &&
        blkInstColBuf
      ) {
        blockLineVao = gl.createVertexArray();
        if (blockLineVao) {
          gl.bindVertexArray(blockLineVao);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkTmplSegBuf);
          gl.enableVertexAttribArray(0);
          gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
          gl.vertexAttribDivisor(0, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkTmplQuadBuf);
          gl.enableVertexAttribArray(1);
          gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0);
          gl.vertexAttribDivisor(1, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkTmplColBuf);
          gl.enableVertexAttribArray(2);
          gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 0, 0);
          gl.vertexAttribDivisor(2, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkTmplDashBuf);
          gl.enableVertexAttribArray(3);
          gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 0, 0);
          gl.vertexAttribDivisor(3, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkInstMatABCDBuf);
          gl.enableVertexAttribArray(4);
          gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 16, 0);
          gl.vertexAttribDivisor(4, 1);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkInstMatTBuf);
          gl.enableVertexAttribArray(5);
          gl.vertexAttribPointer(5, 2, gl.FLOAT, false, 8, 0);
          gl.vertexAttribDivisor(5, 1);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkInstColBuf);
          gl.enableVertexAttribArray(6);
          gl.vertexAttribPointer(6, 4, gl.UNSIGNED_BYTE, true, 4, 0);
          gl.vertexAttribDivisor(6, 1);

          gl.bindVertexArray(null);
        }

        blockFillVao = gl.createVertexArray();
        if (blockFillVao) {
          gl.bindVertexArray(blockFillVao);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkTmplFillPosBuf);
          gl.enableVertexAttribArray(0);
          gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
          gl.vertexAttribDivisor(0, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkTmplFillColBuf);
          gl.enableVertexAttribArray(1);
          gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
          gl.vertexAttribDivisor(1, 0);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkInstMatABCDBuf);
          gl.enableVertexAttribArray(2);
          gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, 0);
          gl.vertexAttribDivisor(2, 1);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkInstMatTBuf);
          gl.enableVertexAttribArray(3);
          gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 8, 0);
          gl.vertexAttribDivisor(3, 1);

          gl.bindBuffer(gl.ARRAY_BUFFER, blkInstColBuf);
          gl.enableVertexAttribArray(4);
          gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 4, 0);
          gl.vertexAttribDivisor(4, 1);

          gl.bindVertexArray(null);
        }

        if (isSoftwareRenderer) {
          blkTmplFastPosBuf = gl.createBuffer();
          blkTmplFastColBuf = gl.createBuffer();
          blkFastLineVao = gl.createVertexArray();
          if (blkFastLineVao && blkTmplFastPosBuf && blkTmplFastColBuf) {
            gl.bindVertexArray(blkFastLineVao);

            gl.bindBuffer(gl.ARRAY_BUFFER, blkTmplFastPosBuf);
            gl.enableVertexAttribArray(0);
            gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
            gl.vertexAttribDivisor(0, 0);

            gl.bindBuffer(gl.ARRAY_BUFFER, blkTmplFastColBuf);
            gl.enableVertexAttribArray(1);
            gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
            gl.vertexAttribDivisor(1, 0);

            gl.bindBuffer(gl.ARRAY_BUFFER, blkInstMatABCDBuf);
            gl.enableVertexAttribArray(2);
            gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, 0);
            gl.vertexAttribDivisor(2, 1);

            gl.bindBuffer(gl.ARRAY_BUFFER, blkInstMatTBuf);
            gl.enableVertexAttribArray(3);
            gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 8, 0);
            gl.vertexAttribDivisor(3, 1);

            gl.bindBuffer(gl.ARRAY_BUFFER, blkInstColBuf);
            gl.enableVertexAttribArray(4);
            gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 4, 0);
            gl.vertexAttribDivisor(4, 1);

            gl.bindVertexArray(null);
          }
        }
      } else {
        blockLineShader = null;
        blockFillShader = null;
      }
    }

    return {
      basic,
      instanced,
      instancedVao,
      blockLineShader,
      blockLineVao,
      blockFillShader,
      blockFillVao,
      unitQuadBuf,
      quadPosBuf,
      quadLightColorBuf,
      quadDarkColorBuf,
      borderPosBuf,
      borderLightColorBuf,
      borderDarkColorBuf,
      fillPosBuf,
      fillColorBuf,
      linePosBuf,
      lineColorBuf,
      lineDashBuf,
      blkTmplSegBuf,
      blkTmplQuadBuf,
      blkTmplColBuf,
      blkTmplDashBuf,
      blkTmplFillPosBuf,
      blkTmplFillColBuf,
      blkTmplFastPosBuf,
      blkTmplFastColBuf,
      blkFastLineVao,
      blkInstMatABCDBuf,
      blkInstMatTBuf,
      blkInstColBuf,
    };
  };

  let res: GlBundle | null = buildResources();
  if (!res) return null;

  let uploadedVertexCount = 0;
  let lastCoordsRef: Float32Array | null = null;
  let lastColorsRef: Uint8Array | null = null;
  let lastDashesRef: Float32Array | null = null;
  let uploadedGpuCoords: Float32Array | null = null;
  let uploadedGpuColors: Uint8Array | null = null;
  let uploadedGpuDashes: Float32Array | null = null;
  let hasActiveDashes = false;
  let spatialBuckets: SpatialLineBuckets | null = null;
  let uploadedFillVertexCount = 0;
  let lastFillCoordsRef: Float32Array | null = null;
  let lastFillColorsRef: Uint8Array | null = null;

  // Block instance state
  let lastBlockRef: CadGpuBlockInstances | null = null;
  let lastBlockHiddenKey = '';
  let tmplRanges: PackedBlockTemplateRanges[] = [];
  let blockBatches: PackedBlockDrawBatch[] = [];
  let packedTmplSegs: Float32Array | null = null;
  let packedTmplQuads: Float32Array | null = null;
  let packedTmplCols: Uint8Array | null = null;
  let packedTmplDashes: Float32Array | null = null;
  let packedTmplFillPos: Float32Array | null = null;
  let packedTmplFillCol: Uint8Array | null = null;
  let packedTmplFastPos: Float32Array | null = null;
  let packedTmplFastCol: Uint8Array | null = null;
  let packedInstABCD: Float32Array | null = null;
  let packedInstT: Float32Array | null = null;
  let packedInstCol: Uint8Array | null = null;

  let geometryRev = 0;
  let lastRenderSig = '';
  let disposed = false;

  const pushGeometryBuffers = (bundle: GlBundle) => {
    if (uploadedVertexCount > 0 && uploadedGpuCoords && uploadedGpuColors) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.linePosBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        uploadedGpuCoords.subarray(0, uploadedVertexCount * 2),
        gl.STATIC_DRAW
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.lineColorBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        uploadedGpuColors.subarray(0, uploadedVertexCount * 4),
        gl.STATIC_DRAW
      );
      const segs = uploadedVertexCount >> 1;
      const dashArr =
        uploadedGpuDashes && uploadedGpuDashes.length >= segs * 2
          ? uploadedGpuDashes.subarray(0, segs * 2)
          : new Float32Array(segs * 2);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.lineDashBuf);
      gl.bufferData(gl.ARRAY_BUFFER, dashArr, gl.STATIC_DRAW);
    }
    if (uploadedFillVertexCount > 0 && lastFillCoordsRef && lastFillColorsRef) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.fillPosBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        lastFillCoordsRef.subarray(0, uploadedFillVertexCount * 2),
        gl.STATIC_DRAW
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.fillColorBuf);
      gl.bufferData(
        gl.ARRAY_BUFFER,
        lastFillColorsRef.subarray(0, uploadedFillVertexCount * 4),
        gl.STATIC_DRAW
      );
    }
    if (
      bundle.blkTmplSegBuf &&
      bundle.blkTmplQuadBuf &&
      bundle.blkTmplColBuf &&
      bundle.blkTmplDashBuf &&
      packedTmplSegs &&
      packedTmplQuads &&
      packedTmplCols &&
      packedTmplDashes
    ) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplSegBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplSegs, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplQuadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplQuads, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplCols, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplDashBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplDashes, gl.STATIC_DRAW);
    }
    if (
      bundle.blkTmplFillPosBuf &&
      bundle.blkTmplFillColBuf &&
      packedTmplFillPos &&
      packedTmplFillCol
    ) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplFillPosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplFillPos, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplFillColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplFillCol, gl.STATIC_DRAW);
    }
    if (
      bundle.blkTmplFastPosBuf &&
      bundle.blkTmplFastColBuf &&
      packedTmplFastPos &&
      packedTmplFastCol
    ) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplFastPosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplFastPos, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplFastColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplFastCol, gl.STATIC_DRAW);
    }
    if (
      bundle.blkInstMatABCDBuf &&
      bundle.blkInstMatTBuf &&
      bundle.blkInstColBuf &&
      packedInstABCD &&
      packedInstT &&
      packedInstCol
    ) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkInstMatABCDBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedInstABCD, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkInstMatTBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedInstT, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkInstColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedInstCol, gl.STATIC_DRAW);
    }
  };

  const handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  const handleContextRestored = () => {
    if (disposed) return;
    lastRenderSig = '';
    res = buildResources();
    if (res) {
      pushGeometryBuffers(res);
      onContextRestored?.();
    }
  };

  canvas.addEventListener('webglcontextlost', handleContextLost);
  canvas.addEventListener('webglcontextrestored', handleContextRestored);

  const bindBasicAttributes = (bundle: GlBundle, posBuf: WebGLBuffer, colBuf: WebGLBuffer) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.enableVertexAttribArray(bundle.basic.aNormPos);
    gl.vertexAttribPointer(bundle.basic.aNormPos, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, colBuf);
    gl.enableVertexAttribArray(bundle.basic.aColor);
    gl.vertexAttribPointer(bundle.basic.aColor, 4, gl.UNSIGNED_BYTE, true, 0, 0);
  };

  const syncBlockTemplates = (bundle: GlBundle, blockData: CadGpuBlockInstances) => {
    const templates = blockData.templates;
    let totalLineSegs = 0;
    let totalFillTris = 0;
    for (const tmpl of templates) {
      totalLineSegs += tmpl.lineSegCount;
      totalFillTris += tmpl.fillTriCount;
    }

    const totalLineVerts = totalLineSegs * 6;
    packedTmplSegs = new Float32Array(totalLineVerts * 4);
    packedTmplQuads = new Float32Array(totalLineVerts * 2);
    packedTmplCols = new Uint8Array(totalLineVerts * 4);
    packedTmplDashes = new Float32Array(totalLineVerts * 2);

    const totalFillVerts = totalFillTris * 3;
    packedTmplFillPos = new Float32Array(totalFillVerts * 2);
    packedTmplFillCol = new Uint8Array(totalFillVerts * 4);

    const buildFastLines = Boolean(
      isSoftwareRenderer && bundle.blkTmplFastPosBuf && bundle.blkTmplFastColBuf
    );
    packedTmplFastPos = buildFastLines ? new Float32Array(totalLineSegs * 4) : null;
    packedTmplFastCol = buildFastLines ? new Uint8Array(totalLineSegs * 8) : null;

    tmplRanges = new Array(templates.length);
    let lwVert = 0;
    let fastVert = 0;
    let fwVert = 0;

    for (let tIdx = 0; tIdx < templates.length; tIdx++) {
      const tmpl = templates[tIdx];
      const lineStartVert = lwVert;
      const fillStartVert = fwVert;
      let tMinX = Infinity;
      let tMinY = Infinity;
      let tMaxX = -Infinity;
      let tMaxY = -Infinity;

      for (let s = 0; s < tmpl.lineSegCount; s++) {
        const srcSeg = tmpl.lineStartSeg + s;
        const pOff = srcSeg * 4;
        const x0 = blockData.templateLineCoords[pOff];
        const y0 = blockData.templateLineCoords[pOff + 1];
        const x1 = blockData.templateLineCoords[pOff + 2];
        const y1 = blockData.templateLineCoords[pOff + 3];
        if (x0 < tMinX) tMinX = x0;
        if (x1 < tMinX) tMinX = x1;
        if (x0 > tMaxX) tMaxX = x0;
        if (x1 > tMaxX) tMaxX = x1;
        if (y0 < tMinY) tMinY = y0;
        if (y1 < tMinY) tMinY = y1;
        if (y0 > tMaxY) tMaxY = y0;
        if (y1 > tMaxY) tMaxY = y1;

        const cOff = srcSeg * 8;
        const r = blockData.templateLineColors[cOff];
        const g = blockData.templateLineColors[cOff + 1];
        const b = blockData.templateLineColors[cOff + 2];
        const a = blockData.templateLineColors[cOff + 3];

        const dCycle = blockData.templateLineDashes ? blockData.templateLineDashes[srcSeg * 2] : 0;
        const dRatio = blockData.templateLineDashes ? blockData.templateLineDashes[srcSeg * 2 + 1] : 1;

        if (packedTmplFastPos && packedTmplFastCol) {
          const fp = fastVert * 2;
          packedTmplFastPos[fp] = x0;
          packedTmplFastPos[fp + 1] = y0;
          packedTmplFastPos[fp + 2] = x1;
          packedTmplFastPos[fp + 3] = y1;
          const fc = fastVert * 4;
          packedTmplFastCol[fc] = r;
          packedTmplFastCol[fc + 1] = g;
          packedTmplFastCol[fc + 2] = b;
          packedTmplFastCol[fc + 3] = a;
          packedTmplFastCol[fc + 4] = r;
          packedTmplFastCol[fc + 5] = g;
          packedTmplFastCol[fc + 6] = b;
          packedTmplFastCol[fc + 7] = a;
          fastVert += 2;
        }

        for (let q = 0; q < 6; q++) {
          const sBase = lwVert * 4;
          packedTmplSegs[sBase] = x0;
          packedTmplSegs[sBase + 1] = y0;
          packedTmplSegs[sBase + 2] = x1;
          packedTmplSegs[sBase + 3] = y1;

          const qBase = lwVert * 2;
          packedTmplQuads[qBase] = UNIT_LINE_QUAD[q * 2];
          packedTmplQuads[qBase + 1] = UNIT_LINE_QUAD[q * 2 + 1];

          packedTmplCols[sBase] = r;
          packedTmplCols[sBase + 1] = g;
          packedTmplCols[sBase + 2] = b;
          packedTmplCols[sBase + 3] = a;

          packedTmplDashes[qBase] = dCycle;
          packedTmplDashes[qBase + 1] = dRatio;

          lwVert++;
        }
      }

      for (let tr = 0; tr < tmpl.fillTriCount; tr++) {
        const srcTri = tmpl.fillStartTri + tr;
        const fp = srcTri * 6;
        const fc = srcTri * 12;
        for (let k = 0; k < 3; k++) {
          const px = blockData.templateFillCoords[fp + k * 2];
          const py = blockData.templateFillCoords[fp + k * 2 + 1];
          if (px < tMinX) tMinX = px;
          if (px > tMaxX) tMaxX = px;
          if (py < tMinY) tMinY = py;
          if (py > tMaxY) tMaxY = py;
          const dstP = fwVert * 2;
          packedTmplFillPos[dstP] = px;
          packedTmplFillPos[dstP + 1] = py;
          const dstC = fwVert * 4;
          packedTmplFillCol[dstC] = blockData.templateFillColors[fc + k * 4];
          packedTmplFillCol[dstC + 1] = blockData.templateFillColors[fc + k * 4 + 1];
          packedTmplFillCol[dstC + 2] = blockData.templateFillColors[fc + k * 4 + 2];
          packedTmplFillCol[dstC + 3] = blockData.templateFillColors[fc + k * 4 + 3];
          fwVert++;
        }
      }

      tmplRanges[tIdx] = {
        lineVertStart: lineStartVert,
        lineVertCount: lwVert - lineStartVert,
        fillVertStart: fillStartVert,
        fillVertCount: fwVert - fillStartVert,
        minX: Number.isFinite(tMinX) ? tMinX : 0,
        minY: Number.isFinite(tMinY) ? tMinY : 0,
        maxX: Number.isFinite(tMaxX) ? tMaxX : 0,
        maxY: Number.isFinite(tMaxY) ? tMaxY : 0,
      };
    }

    if (bundle.blkTmplSegBuf && bundle.blkTmplQuadBuf && bundle.blkTmplColBuf && bundle.blkTmplDashBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplSegBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplSegs, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplQuadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplQuads, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplCols, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplDashBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplDashes, gl.STATIC_DRAW);
    }
    if (bundle.blkTmplFillPosBuf && bundle.blkTmplFillColBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplFillPosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplFillPos, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplFillColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplFillCol, gl.STATIC_DRAW);
    }
    if (
      bundle.blkTmplFastPosBuf &&
      bundle.blkTmplFastColBuf &&
      packedTmplFastPos &&
      packedTmplFastCol
    ) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplFastPosBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplFastPos, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkTmplFastColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedTmplFastCol, gl.STATIC_DRAW);
    }
  };

  const syncBlockInstances = (
    bundle: GlBundle,
    blockData: CadGpuBlockInstances,
    hiddenLayers?: ReadonlySet<number>
  ) => {
    const tCount = blockData.templates.length;
    const countsByTemplate = new Int32Array(tCount);
    const total = blockData.instanceCount;
    let activeTotal = 0;

    for (let i = 0; i < total; i++) {
      if (hiddenLayers && hiddenLayers.has(blockData.instanceLayerIdx[i])) continue;
      const ti = blockData.instanceTemplateIdx[i];
      if (ti < tCount) {
        countsByTemplate[ti]++;
        activeTotal++;
      }
    }

    packedInstABCD = new Float32Array(activeTotal * 4);
    packedInstT = new Float32Array(activeTotal * 2);
    packedInstCol = new Uint8Array(activeTotal * 4);

    // Spatial 4x4 sub-bucketing for templates with > 16 instances so zoomed-in panning culls offscreen blocks
    const SUB_GRID = 4;
    const SUB_CELLS = SUB_GRID * SUB_GRID;
    const subBucketIdx = new Int16Array(total);
    const instMinXs = new Float32Array(total);
    const instMinYs = new Float32Array(total);
    const instMaxXs = new Float32Array(total);
    const instMaxYs = new Float32Array(total);
    const subCounts = new Int32Array(tCount * SUB_CELLS);

    for (let i = 0; i < total; i++) {
      if (hiddenLayers && hiddenLayers.has(blockData.instanceLayerIdx[i])) {
        subBucketIdx[i] = -1;
        continue;
      }
      const ti = blockData.instanceTemplateIdx[i];
      if (ti >= tCount) {
        subBucketIdx[i] = -1;
        continue;
      }
      const tr = tmplRanges[ti];
      const srcM = i * 6;
      const a = blockData.instanceMatrices[srcM];
      const b = blockData.instanceMatrices[srcM + 1];
      const c = blockData.instanceMatrices[srcM + 2];
      const d = blockData.instanceMatrices[srcM + 3];
      const tx = blockData.instanceMatrices[srcM + 4];
      const ty = blockData.instanceMatrices[srcM + 5];

      let iMinX = Infinity;
      let iMinY = Infinity;
      let iMaxX = -Infinity;
      let iMaxY = -Infinity;
      const lMinX = tr ? tr.minX : 0;
      const lMinY = tr ? tr.minY : 0;
      const lMaxX = tr ? tr.maxX : 0;
      const lMaxY = tr ? tr.maxY : 0;

      for (let corner = 0; corner < 4; corner++) {
        const lx = (corner & 1) === 0 ? lMinX : lMaxX;
        const ly = (corner & 2) === 0 ? lMinY : lMaxY;
        const wx = a * lx + c * ly + tx;
        const wy = b * lx + d * ly + ty;
        if (wx < iMinX) iMinX = wx;
        if (wx > iMaxX) iMaxX = wx;
        if (wy < iMinY) iMinY = wy;
        if (wy > iMaxY) iMaxY = wy;
      }
      instMinXs[i] = iMinX;
      instMinYs[i] = iMinY;
      instMaxXs[i] = iMaxX;
      instMaxYs[i] = iMaxY;

      let cell = 0;
      if (countsByTemplate[ti] > 16) {
        const cx = (iMinX + iMaxX) * 0.5;
        const cy = (iMinY + iMaxY) * 0.5;
        const gx = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(cx * SUB_GRID)));
        const gy = Math.max(0, Math.min(SUB_GRID - 1, Math.floor(cy * SUB_GRID)));
        cell = gy * SUB_GRID + gx;
      }
      subBucketIdx[i] = cell;
      subCounts[ti * SUB_CELLS + cell]++;
    }

    const writeIdxByBucket = new Int32Array(tCount * SUB_CELLS);
    const batchMinX = new Float32Array(tCount * SUB_CELLS);
    const batchMinY = new Float32Array(tCount * SUB_CELLS);
    const batchMaxX = new Float32Array(tCount * SUB_CELLS);
    const batchMaxY = new Float32Array(tCount * SUB_CELLS);
    batchMinX.fill(Infinity);
    batchMinY.fill(Infinity);
    batchMaxX.fill(-Infinity);
    batchMaxY.fill(-Infinity);

    let cursor = 0;
    const rawBatches: { tmplIdx: number; bucketKey: number; instOffset: number; instCount: number }[] = [];
    for (let ti = 0; ti < tCount; ti++) {
      const cellsToCheck = countsByTemplate[ti] > 16 ? SUB_CELLS : 1;
      for (let cell = 0; cell < cellsToCheck; cell++) {
        const bKey = ti * SUB_CELLS + cell;
        const cnt = subCounts[bKey];
        writeIdxByBucket[bKey] = cursor;
        if (cnt > 0) {
          rawBatches.push({ tmplIdx: ti, bucketKey: bKey, instOffset: cursor, instCount: cnt });
          cursor += cnt;
        }
      }
    }

    for (let i = 0; i < total; i++) {
      const cell = subBucketIdx[i];
      if (cell < 0) continue;
      const ti = blockData.instanceTemplateIdx[i];
      const bKey = ti * SUB_CELLS + cell;
      const dst = writeIdxByBucket[bKey]++;

      if (instMinXs[i] < batchMinX[bKey]) batchMinX[bKey] = instMinXs[i];
      if (instMinYs[i] < batchMinY[bKey]) batchMinY[bKey] = instMinYs[i];
      if (instMaxXs[i] > batchMaxX[bKey]) batchMaxX[bKey] = instMaxXs[i];
      if (instMaxYs[i] > batchMaxY[bKey]) batchMaxY[bKey] = instMaxYs[i];

      const srcM = i * 6;
      const dstM = dst * 4;
      packedInstABCD[dstM] = blockData.instanceMatrices[srcM];
      packedInstABCD[dstM + 1] = blockData.instanceMatrices[srcM + 1];
      packedInstABCD[dstM + 2] = blockData.instanceMatrices[srcM + 2];
      packedInstABCD[dstM + 3] = blockData.instanceMatrices[srcM + 3];

      const dstT = dst * 2;
      packedInstT[dstT] = blockData.instanceMatrices[srcM + 4];
      packedInstT[dstT + 1] = blockData.instanceMatrices[srcM + 5];

      const srcC = i * 4;
      packedInstCol[dstM] = blockData.instanceColors[srcC];
      packedInstCol[dstM + 1] = blockData.instanceColors[srcC + 1];
      packedInstCol[dstM + 2] = blockData.instanceColors[srcC + 2];
      packedInstCol[dstM + 3] = blockData.instanceColors[srcC + 3];
    }

    blockBatches = rawBatches.map((rb) => ({
      tmplIdx: rb.tmplIdx,
      instOffset: rb.instOffset,
      instCount: rb.instCount,
      minX: batchMinX[rb.bucketKey],
      minY: batchMinY[rb.bucketKey],
      maxX: batchMaxX[rb.bucketKey],
      maxY: batchMaxY[rb.bucketKey],
    }));

    if (bundle.blkInstMatABCDBuf && bundle.blkInstMatTBuf && bundle.blkInstColBuf) {
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkInstMatABCDBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedInstABCD, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkInstMatTBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedInstT, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, bundle.blkInstColBuf);
      gl.bufferData(gl.ARRAY_BUFFER, packedInstCol, gl.STATIC_DRAW);
    }
  };

  return {
    isReady: () => !disposed && !gl.isContextLost() && res !== null,
    isInstancedAAActive: () => Boolean(res?.instanced && res?.instancedVao),
    invalidateFrame: () => {
      lastRenderSig = '';
    },

    uploadGeometry: (
      lineCoords,
      lineColors,
      vertexCount,
      fillCoords,
      fillColors,
      fillVertexCount = 0,
      lineDashes,
      blockInstances,
      hiddenLayerIndices
    ) => {
      if (disposed || gl.isContextLost() || !res) return;
      const safeLineCount = Math.max(0, vertexCount);
      const safeFillCount = Math.max(0, fillVertexCount);
      let changed = false;

      if (
        lastCoordsRef !== lineCoords ||
        lastColorsRef !== lineColors ||
        lastDashesRef !== (lineDashes ?? null) ||
        uploadedVertexCount !== safeLineCount
      ) {
        changed = true;
        lastCoordsRef = lineCoords;
        lastColorsRef = lineColors;
        lastDashesRef = lineDashes ?? null;
        uploadedVertexCount = safeLineCount;
        const segmentCount = uploadedVertexCount >> 1;

        hasActiveDashes = false;
        if (lineDashes && lineDashes.length >= segmentCount * 2) {
          for (let s = 0; s < segmentCount; s++) {
            if (lineDashes[s * 2] > 0.00001) {
              hasActiveDashes = true;
              break;
            }
          }
        }

        if (segmentCount >= 16_000 && allowSpatialBuckets) {
          spatialBuckets = buildSpatialLineBuckets(lineCoords, lineColors, segmentCount, lineDashes);
          uploadedGpuCoords = spatialBuckets.packedCoords;
          uploadedGpuColors = spatialBuckets.packedColors;
          uploadedGpuDashes = spatialBuckets.packedDashes ?? null;
        } else {
          spatialBuckets = null;
          uploadedGpuCoords = lineCoords;
          uploadedGpuColors = lineColors;
          uploadedGpuDashes = lineDashes ?? null;
        }

        if (uploadedVertexCount > 0 && uploadedGpuCoords && uploadedGpuColors) {
          gl.bindBuffer(gl.ARRAY_BUFFER, res.linePosBuf);
          gl.bufferData(
            gl.ARRAY_BUFFER,
            uploadedGpuCoords.subarray(0, uploadedVertexCount * 2),
            gl.STATIC_DRAW
          );

          gl.bindBuffer(gl.ARRAY_BUFFER, res.lineColorBuf);
          gl.bufferData(
            gl.ARRAY_BUFFER,
            uploadedGpuColors.subarray(0, uploadedVertexCount * 4),
            gl.STATIC_DRAW
          );

          const dashArr =
            uploadedGpuDashes && uploadedGpuDashes.length >= segmentCount * 2
              ? uploadedGpuDashes.subarray(0, segmentCount * 2)
              : new Float32Array(segmentCount * 2);
          gl.bindBuffer(gl.ARRAY_BUFFER, res.lineDashBuf);
          gl.bufferData(gl.ARRAY_BUFFER, dashArr, gl.STATIC_DRAW);
        }
      }

      if (
        lastFillCoordsRef !== (fillCoords ?? null) ||
        lastFillColorsRef !== (fillColors ?? null) ||
        uploadedFillVertexCount !== safeFillCount
      ) {
        lastFillCoordsRef = fillCoords ?? null;
        lastFillColorsRef = fillColors ?? null;
        uploadedFillVertexCount = safeFillCount;
        if (uploadedFillVertexCount > 0 && fillCoords && fillColors) {
          gl.bindBuffer(gl.ARRAY_BUFFER, res.fillPosBuf);
          gl.bufferData(
            gl.ARRAY_BUFFER,
            fillCoords.subarray(0, uploadedFillVertexCount * 2),
            gl.STATIC_DRAW
          );

          gl.bindBuffer(gl.ARRAY_BUFFER, res.fillColorBuf);
          gl.bufferData(
            gl.ARRAY_BUFFER,
            fillColors.subarray(0, uploadedFillVertexCount * 4),
            gl.STATIC_DRAW
          );
        }
      }

      const nextBlock = blockInstances ?? null;
      const hiddenKey = hiddenLayerIndices && hiddenLayerIndices.size > 0
        ? Array.from(hiddenLayerIndices).sort((a, b) => a - b).join(',')
        : '';

      if (nextBlock !== lastBlockRef) {
        changed = true;
        lastBlockRef = nextBlock;
        lastBlockHiddenKey = hiddenKey;
        if (nextBlock && nextBlock.instanceCount > 0 && nextBlock.templates.length > 0) {
          syncBlockTemplates(res, nextBlock);
          syncBlockInstances(res, nextBlock, hiddenLayerIndices);
        } else {
          tmplRanges = [];
          blockBatches = [];
        }
      } else if (nextBlock && hiddenKey !== lastBlockHiddenKey) {
        changed = true;
        lastBlockHiddenKey = hiddenKey;
        syncBlockInstances(res, nextBlock, hiddenLayerIndices);
      }
      if (
        changed ||
        lastCoordsRef === lineCoords ||
        lastFillCoordsRef === (fillCoords ?? null)
      ) {
        geometryRev++;
        lastRenderSig = '';
      }
    },

    renderFrame: ({
      stageWidth,
      stageHeight,
      panX,
      panY,
      zoom,
      viewportWidth,
      viewportHeight,
      dpr,
      darkMode = false,
      lineWidth = 1.0,
      interacting = false,
      mobileProfile = false,
      fastOverview = false,
    }) => {
      if (disposed || gl.isContextLost() || !res) return;
      // Never draw or latch lastRenderSig while a live canvas is CSS-hidden (`display: none`).
      const clientW = !preserveDrawingBuffer || canvas.isConnected ? canvas.clientWidth : viewportWidth;
      const clientH = !preserveDrawingBuffer || canvas.isConnected ? canvas.clientHeight : viewportHeight;
      if (
        shouldDeferWebGlFrame({
          canvasClientWidth: clientW,
          canvasClientHeight: clientH,
          viewportWidth,
          viewportHeight,
          stageWidth,
          stageHeight,
        })
      ) {
        lastRenderSig = '';
        return;
      }

      const segmentCountTotal = uploadedVertexCount >> 1;
      const safeDpr = computeInteractiveWebGlDpr({
        deviceDpr: dpr || 1,
        maxDpr: mobileProfile ? 2.0 : 2.5,
        isMobileProfile: mobileProfile,
        interacting,
        visibleSegCount: segmentCountTotal,
      });
      const clampedLineW = Math.max(0.75, Math.min(3.5, lineWidth));
      const renderSig = `${geometryRev}|${stageWidth}|${stageHeight}|${panX.toFixed(2)}|${panY.toFixed(2)}|${zoom.toFixed(4)}|${viewportWidth}|${viewportHeight}|${safeDpr.toFixed(2)}|${darkMode ? 1 : 0}|${clampedLineW.toFixed(2)}|${interacting ? 1 : 0}|${mobileProfile ? 1 : 0}|${fastOverview ? 1 : 0}`;
      if (renderSig === lastRenderSig && canvas.width > 0 && canvas.height > 0) {
        return;
      }
      lastRenderSig = renderSig;
      const targetW = Math.max(1, Math.round(viewportWidth * safeDpr));
      const targetH = Math.max(1, Math.round(viewportHeight * safeDpr));

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      gl.viewport(0, 0, targetW, targetH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      const darkFloat = darkMode ? 1.0 : 0.0;

      if (isWebGL2Context(gl)) {
        gl.bindVertexArray(null);
      }

      gl.useProgram(res.basic.program);
      gl.uniform2f(res.basic.uStageSize, stageWidth, stageHeight);
      gl.uniform2f(res.basic.uPan, panX, panY);
      gl.uniform1f(res.basic.uZoom, zoom);
      gl.uniform2f(res.basic.uViewportSize, viewportWidth, viewportHeight);
      gl.uniform1f(res.basic.uDarkMode, darkFloat);

      // Pass 1: CAD drafting sheet background quad (white paper or deep slate CAD dark mode)
      gl.uniform1f(res.basic.uAdjustTheme, 0.0);
      bindBasicAttributes(
        res,
        res.quadPosBuf,
        darkMode ? res.quadDarkColorBuf : res.quadLightColorBuf
      );
      gl.drawArrays(gl.TRIANGLES, 0, 6);

      // Pass 2: Colored CAD fills (SOLID HATCH, SOLID, TRACE, wide polylines) beneath crisp vector lines
      if (uploadedFillVertexCount > 0) {
        gl.uniform1f(res.basic.uAdjustTheme, 1.0);
        bindBasicAttributes(res, res.fillPosBuf, res.fillColorBuf);
        gl.drawArrays(gl.TRIANGLES, 0, uploadedFillVertexCount);
      }

      const invScaleX = 1 / Math.max(1e-5, stageWidth * zoom);
      const invScaleY = 1 / Math.max(1e-5, stageHeight * zoom);
      const cullPadPx = Math.max(12, clampedLineW * 4);
      const vpVisMinX = (-panX - cullPadPx) * invScaleX;
      const vpVisMaxX = (viewportWidth - panX + cullPadPx) * invScaleX;
      const vpVisMinY = (-panY - cullPadPx) * invScaleY;
      const vpVisMaxY = (viewportHeight - panY + cullPadPx) * invScaleY;

      // Pass 2b: Hardware Instanced Block Fills (WebGL2, frustum culled)
      if (
        blockBatches.length > 0 &&
        res.blockFillShader &&
        res.blockFillVao &&
        res.blkInstMatABCDBuf &&
        res.blkInstMatTBuf &&
        res.blkInstColBuf &&
        isWebGL2Context(gl)
      ) {
        let hasAnyFill = false;
        for (const batch of blockBatches) {
          if (
            tmplRanges[batch.tmplIdx]?.fillVertCount > 0 &&
            batch.maxX >= vpVisMinX &&
            batch.minX <= vpVisMaxX &&
            batch.maxY >= vpVisMinY &&
            batch.minY <= vpVisMaxY
          ) {
            hasAnyFill = true;
            break;
          }
        }
        if (hasAnyFill) {
          gl.useProgram(res.blockFillShader.program);
          gl.uniform2f(res.blockFillShader.uStageSize, stageWidth, stageHeight);
          gl.uniform2f(res.blockFillShader.uPan, panX, panY);
          gl.uniform1f(res.blockFillShader.uZoom, zoom);
          gl.uniform2f(res.blockFillShader.uViewportSize, viewportWidth, viewportHeight);
          gl.uniform1f(res.blockFillShader.uDarkMode, darkFloat);
          gl.bindVertexArray(res.blockFillVao);
          for (let b = 0; b < blockBatches.length; b++) {
            const batch = blockBatches[b];
            if (
              batch.maxX < vpVisMinX ||
              batch.minX > vpVisMaxX ||
              batch.maxY < vpVisMinY ||
              batch.minY > vpVisMaxY
            ) {
              continue;
            }
            const range = tmplRanges[batch.tmplIdx];
            if (!range || range.fillVertCount <= 0) continue;
            gl.bindBuffer(gl.ARRAY_BUFFER, res.blkInstMatABCDBuf);
            gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, batch.instOffset * 16);
            gl.bindBuffer(gl.ARRAY_BUFFER, res.blkInstMatTBuf);
            gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 8, batch.instOffset * 8);
            gl.bindBuffer(gl.ARRAY_BUFFER, res.blkInstColBuf);
            gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 4, batch.instOffset * 4);
            gl.drawArraysInstanced(
              gl.TRIANGLES,
              range.fillVertStart,
              range.fillVertCount,
              batch.instCount
            );
          }
          gl.bindVertexArray(null);
          gl.useProgram(res.basic.program);
        }
      }

      // Pass 3: Crisp 1px CAD border
      gl.uniform1f(res.basic.uAdjustTheme, 0.0);
      gl.lineWidth(1);
      bindBasicAttributes(
        res,
        res.borderPosBuf,
        darkMode ? res.borderDarkColorBuf : res.borderLightColorBuf
      );
      gl.drawArrays(gl.LINES, 0, 8);

      // Pass 4: Spatially culled CAD vectors (WebGL2 Instanced AA quads + dashed linetypes)
      if (uploadedVertexCount >= 2) {
        const segmentCount = uploadedVertexCount >> 1;

        let drawSlices: DrawSegmentSlice[];
        let visibleSegCount: number;
        if (spatialBuckets) {
          const invScaleX = 1 / Math.max(1e-5, stageWidth * zoom);
          const invScaleY = 1 / Math.max(1e-5, stageHeight * zoom);
          const padPx = Math.max(12, clampedLineW * 4);
          const visMinX = (-panX - padPx) * invScaleX;
          const visMaxX = (viewportWidth - panX + padPx) * invScaleX;
          const visMinY = (-panY - padPx) * invScaleY;
          const visMaxY = (viewportHeight - panY + padPx) * invScaleY;
          const query = queryVisibleLineRanges(
            spatialBuckets,
            visMinX,
            visMinY,
            visMaxX,
            visMaxY
          );
          drawSlices = query.slices;
          visibleSegCount = query.visibleSegments;
        } else {
          drawSlices = [{ startSeg: 0, count: segmentCount }];
          visibleSegCount = segmentCount;
        }

        const megaOverviewFastPath = shouldUseFastOverviewLines({
          segmentCount,
          visibleSegCount,
          zoom,
          lineWidth: clampedLineW,
          isSoftwareRenderer,
          hasActiveDashes,
          interacting,
          isMobileProfile: mobileProfile,
          fastOverview,
        });

        if (drawSlices.length > 0) {
          if (
            res.instanced &&
            res.instancedVao &&
            isWebGL2Context(gl) &&
            !megaOverviewFastPath
          ) {
            gl.useProgram(res.instanced.program);
            gl.uniform2f(res.instanced.uStageSize, stageWidth, stageHeight);
            gl.uniform2f(res.instanced.uPan, panX, panY);
            gl.uniform1f(res.instanced.uZoom, zoom);
            gl.uniform2f(res.instanced.uViewportSize, viewportWidth, viewportHeight);
            gl.uniform1f(res.instanced.uDpr, safeDpr);
            gl.uniform1f(res.instanced.uLineWidth, clampedLineW);
            gl.uniform1f(res.instanced.uDarkMode, darkFloat);

            gl.bindVertexArray(res.instancedVao);
            for (let s = 0; s < drawSlices.length; s++) {
              const slice = drawSlices[s];
              gl.bindBuffer(gl.ARRAY_BUFFER, res.linePosBuf);
              gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, slice.startSeg * 16);
              gl.bindBuffer(gl.ARRAY_BUFFER, res.lineColorBuf);
              gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 8, slice.startSeg * 8);
              gl.bindBuffer(gl.ARRAY_BUFFER, res.lineDashBuf);
              gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 8, slice.startSeg * 8);
              gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, slice.count);
            }
            gl.bindVertexArray(null);
          } else {
            gl.useProgram(res.basic.program);
            gl.uniform1f(res.basic.uAdjustTheme, 1.0);
            bindBasicAttributes(res, res.linePosBuf, res.lineColorBuf);
            for (let s = 0; s < drawSlices.length; s++) {
              const slice = drawSlices[s];
              gl.drawArrays(gl.LINES, slice.startSeg * 2, slice.count * 2);
            }
          }
        }
      }

      // Pass 5: Hardware GPU Instanced Block Lines (1 drawArraysInstanced call per repeated CAD block template)
      if (
        blockBatches.length > 0 &&
        res.blockLineShader &&
        res.blockLineVao &&
        res.blkInstMatABCDBuf &&
        res.blkInstMatTBuf &&
        res.blkInstColBuf &&
        isWebGL2Context(gl)
      ) {
        const useFastBlockLines = Boolean(
          ((isSoftwareRenderer && zoom < 2.2) ||
            (mobileProfile && interacting) ||
            fastOverview) &&
          res.blockFillShader &&
          res.blkFastLineVao
        );
        if (useFastBlockLines && res.blockFillShader && res.blkFastLineVao) {
          gl.useProgram(res.blockFillShader.program);
          gl.uniform2f(res.blockFillShader.uStageSize, stageWidth, stageHeight);
          gl.uniform2f(res.blockFillShader.uPan, panX, panY);
          gl.uniform1f(res.blockFillShader.uZoom, zoom);
          gl.uniform2f(res.blockFillShader.uViewportSize, viewportWidth, viewportHeight);
          gl.uniform1f(res.blockFillShader.uDarkMode, darkFloat);
          gl.lineWidth(1);
          gl.bindVertexArray(res.blkFastLineVao);
          for (let b = 0; b < blockBatches.length; b++) {
            const batch = blockBatches[b];
            if (
              batch.maxX < vpVisMinX ||
              batch.minX > vpVisMaxX ||
              batch.maxY < vpVisMinY ||
              batch.minY > vpVisMaxY
            ) {
              continue;
            }
            const range = tmplRanges[batch.tmplIdx];
            if (!range || range.lineVertCount <= 0) continue;
            gl.bindBuffer(gl.ARRAY_BUFFER, res.blkInstMatABCDBuf);
            gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 16, batch.instOffset * 16);
            gl.bindBuffer(gl.ARRAY_BUFFER, res.blkInstMatTBuf);
            gl.vertexAttribPointer(3, 2, gl.FLOAT, false, 8, batch.instOffset * 8);
            gl.bindBuffer(gl.ARRAY_BUFFER, res.blkInstColBuf);
            gl.vertexAttribPointer(4, 4, gl.UNSIGNED_BYTE, true, 4, batch.instOffset * 4);
            gl.drawArraysInstanced(
              gl.LINES,
              Math.floor(range.lineVertStart / 3),
              Math.floor(range.lineVertCount / 3),
              batch.instCount
            );
          }
          gl.bindVertexArray(null);
        } else {
          gl.useProgram(res.blockLineShader.program);
          gl.uniform2f(res.blockLineShader.uStageSize, stageWidth, stageHeight);
          gl.uniform2f(res.blockLineShader.uPan, panX, panY);
          gl.uniform1f(res.blockLineShader.uZoom, zoom);
          gl.uniform2f(res.blockLineShader.uViewportSize, viewportWidth, viewportHeight);
          gl.uniform1f(res.blockLineShader.uDpr, safeDpr);
          gl.uniform1f(res.blockLineShader.uLineWidth, clampedLineW);
          gl.uniform1f(res.blockLineShader.uDarkMode, darkFloat);

          gl.bindVertexArray(res.blockLineVao);
          for (let b = 0; b < blockBatches.length; b++) {
            const batch = blockBatches[b];
            if (
              batch.maxX < vpVisMinX ||
              batch.minX > vpVisMaxX ||
              batch.maxY < vpVisMinY ||
              batch.minY > vpVisMaxY
            ) {
              continue;
            }
            const range = tmplRanges[batch.tmplIdx];
            if (!range || range.lineVertCount <= 0) continue;
            gl.bindBuffer(gl.ARRAY_BUFFER, res.blkInstMatABCDBuf);
            gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 16, batch.instOffset * 16);
            gl.bindBuffer(gl.ARRAY_BUFFER, res.blkInstMatTBuf);
            gl.vertexAttribPointer(5, 2, gl.FLOAT, false, 8, batch.instOffset * 8);
            gl.bindBuffer(gl.ARRAY_BUFFER, res.blkInstColBuf);
            gl.vertexAttribPointer(6, 4, gl.UNSIGNED_BYTE, true, 4, batch.instOffset * 4);
            gl.drawArraysInstanced(
              gl.TRIANGLES,
              range.lineVertStart,
              range.lineVertCount,
              batch.instCount
            );
          }
          gl.bindVertexArray(null);
        }
      }
    },

    dispose: () => {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      if (!res) return;
      gl.deleteBuffer(res.quadPosBuf);
      gl.deleteBuffer(res.quadLightColorBuf);
      gl.deleteBuffer(res.quadDarkColorBuf);
      gl.deleteBuffer(res.borderPosBuf);
      gl.deleteBuffer(res.borderLightColorBuf);
      gl.deleteBuffer(res.borderDarkColorBuf);
      gl.deleteBuffer(res.fillPosBuf);
      gl.deleteBuffer(res.fillColorBuf);
      gl.deleteBuffer(res.linePosBuf);
      gl.deleteBuffer(res.lineColorBuf);
      gl.deleteBuffer(res.lineDashBuf);
      if (res.blkTmplSegBuf) gl.deleteBuffer(res.blkTmplSegBuf);
      if (res.blkTmplQuadBuf) gl.deleteBuffer(res.blkTmplQuadBuf);
      if (res.blkTmplColBuf) gl.deleteBuffer(res.blkTmplColBuf);
      if (res.blkTmplDashBuf) gl.deleteBuffer(res.blkTmplDashBuf);
      if (res.blkTmplFillPosBuf) gl.deleteBuffer(res.blkTmplFillPosBuf);
      if (res.blkTmplFillColBuf) gl.deleteBuffer(res.blkTmplFillColBuf);
      if (res.blkTmplFastPosBuf) gl.deleteBuffer(res.blkTmplFastPosBuf);
      if (res.blkTmplFastColBuf) gl.deleteBuffer(res.blkTmplFastColBuf);
      if (res.blkInstMatABCDBuf) gl.deleteBuffer(res.blkInstMatABCDBuf);
      if (res.blkInstMatTBuf) gl.deleteBuffer(res.blkInstMatTBuf);
      if (res.blkInstColBuf) gl.deleteBuffer(res.blkInstColBuf);
      if (res.unitQuadBuf) gl.deleteBuffer(res.unitQuadBuf);
      if (res.instancedVao && isWebGL2Context(gl)) gl.deleteVertexArray(res.instancedVao);
      if (res.blockLineVao && isWebGL2Context(gl)) gl.deleteVertexArray(res.blockLineVao);
      if (res.blockFillVao && isWebGL2Context(gl)) gl.deleteVertexArray(res.blockFillVao);
      if (res.blkFastLineVao && isWebGL2Context(gl)) gl.deleteVertexArray(res.blkFastLineVao);
      gl.deleteProgram(res.basic.program);
      if (res.instanced) gl.deleteProgram(res.instanced.program);
      if (res.blockLineShader) gl.deleteProgram(res.blockLineShader.program);
      if (res.blockFillShader) gl.deleteProgram(res.blockFillShader.program);
      res = null;
    },
  };
}

let offscreenCanvas: HTMLCanvasElement | null = null;
let offscreenController: WebGLCadViewportController | null = null;
let offscreenFailed = false;

/**
 * Renders the white/dark sheet + all packed CAD line geometry onto a target 2D canvas
 * using a cached singleton offscreen WebGL2 AA shader context. Returns false cleanly
 * when WebGL is unavailable so Canvas2D runs seamlessly.
 */
export function renderDwgLinesWithWebGLOffscreen(
  targetCtx: CanvasRenderingContext2D,
  lineCoords: Float32Array,
  lineColors: Uint8Array,
  vertexCount: number,
  canvasWidth: number,
  canvasHeight: number,
  roi?: { normX: number; normY: number; normW: number; normH: number },
  fill?: { coords: Float32Array; colors: Uint8Array; vertexCount: number },
  options?: {
    darkMode?: boolean;
    lineWidth?: number;
    lineDashes?: Float32Array;
    blockInstances?: CadGpuBlockInstances | null;
    hiddenLayerIndices?: ReadonlySet<number>;
  }
): boolean {
  const fillCount = fill?.vertexCount ?? 0;
  const hasBlocks = Boolean(options?.blockInstances && options.blockInstances.instanceCount > 0);
  if (
    offscreenFailed ||
    typeof document === 'undefined' ||
    (vertexCount <= 0 && fillCount <= 0 && !hasBlocks)
  ) {
    return false;
  }

  try {
    if (!offscreenController || !offscreenController.isReady()) {
      offscreenCanvas = document.createElement('canvas');
      offscreenController = createWebGLCadViewport(offscreenCanvas, true);
      if (!offscreenController) {
        offscreenFailed = true;
        return false;
      }
    }

    const normX = roi ? roi.normX : 0;
    const normY = roi ? roi.normY : 0;
    const normW = roi ? Math.max(1e-6, roi.normW) : 1;
    const normH = roi ? Math.max(1e-6, roi.normH) : 1;

    const fullStageW = canvasWidth / normW;
    const fullStageH = canvasHeight / normH;
    const panX = -normX * fullStageW;
    const panY = -normY * fullStageH;

    offscreenController.uploadGeometry(
      lineCoords,
      lineColors,
      vertexCount,
      fill?.coords,
      fill?.colors,
      fillCount,
      options?.lineDashes,
      options?.blockInstances,
      options?.hiddenLayerIndices
    );
    offscreenController.renderFrame({
      stageWidth: fullStageW,
      stageHeight: fullStageH,
      panX,
      panY,
      zoom: 1,
      viewportWidth: canvasWidth,
      viewportHeight: canvasHeight,
      dpr: 1,
      darkMode: Boolean(options?.darkMode),
      lineWidth: options?.lineWidth ?? 1.0,
      fastOverview: !roi && (vertexCount >> 1) >= 40_000,
    });

    if (offscreenCanvas) {
      targetCtx.drawImage(offscreenCanvas, 0, 0, canvasWidth, canvasHeight);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
