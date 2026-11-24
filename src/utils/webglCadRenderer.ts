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

const INSTANCED_AA_LINE_VS = `#version 300 es
layout(location = 0) in vec2 a_quad;
layout(location = 1) in vec4 a_seg;
layout(location = 2) in vec4 a_color;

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
  v_color = adjustCadColor(a_color, u_darkMode);
}
`;

const INSTANCED_AA_LINE_FS = `#version 300 es
precision highp float;

in float v_edgeDist;
in float v_halfW;
in float v_feather;
in vec4 v_color;

out vec4 fragColor;

void main() {
  float d = abs(v_edgeDist);
  float cov = 1.0 - smoothstep(max(0.0, v_halfW - v_feather), v_halfW + v_feather, d);
  float alpha = v_color.a * cov;
  if (alpha <= 0.004) discard;
  fragColor = vec4(v_color.rgb, alpha);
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
  14, 21, 32, 255,
  14, 21, 32, 255,
  14, 21, 32, 255,
  14, 21, 32, 255,
  14, 21, 32, 255,
  14, 21, 32, 255,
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
  51, 65, 85, 255, 51, 65, 85, 255,
  51, 65, 85, 255, 51, 65, 85, 255,
  51, 65, 85, 255, 51, 65, 85, 255,
  51, 65, 85, 255, 51, 65, 85, 255,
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
  segmentCount: number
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
  }

  return {
    segmentCount,
    bucketStarts,
    bucketCounts,
    packedCoords,
    packedColors,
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

function isWebGL2Context(gl: WebGLRenderingContext | WebGL2RenderingContext): gl is WebGL2RenderingContext {
  return typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
}

function acquireWebGLContext(
  canvas: HTMLCanvasElement,
  preserveDrawingBuffer: boolean
): { gl: WebGLRenderingContext | WebGL2RenderingContext; isWebGL2: boolean } | null {
  const attrs: WebGLContextAttributes = {
    alpha: true,
    antialias: true,
    depth: false,
    stencil: false,
    preserveDrawingBuffer,
    powerPreference: 'high-performance',
  };
  try {
    const gl2 = canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null;
    if (gl2) return { gl: gl2, isWebGL2: true };
    const gl1 = canvas.getContext('webgl', attrs) as WebGLRenderingContext | null;
    if (gl1) return { gl: gl1, isWebGL2: false };
    return null;
  } catch {
    return null;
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
}

export interface WebGLCadViewportController {
  isReady: () => boolean;
  isInstancedAAActive: () => boolean;
  uploadGeometry: (
    lineCoords: Float32Array,
    lineColors: Uint8Array,
    vertexCount: number,
    fillCoords?: Float32Array,
    fillColors?: Uint8Array,
    fillVertexCount?: number
  ) => void;
  renderFrame: (frame: WebGLCadViewportFrame) => void;
  dispose: () => void;
}

/**
 * Mounts an interactive GPU-accelerated WebGL2/WebGL1 shader viewport on an HTMLCanvasElement.
 * Uploads geometry once to GPU VRAM and renders pan/zoom/theme/thickness updates in O(1) via uniforms.
 */
export function createWebGLCadViewport(
  canvas: HTMLCanvasElement,
  preserveDrawingBuffer = false,
  onContextRestored?: () => void
): WebGLCadViewportController | null {
  const acquired = acquireWebGLContext(canvas, preserveDrawingBuffer);
  if (!acquired) return null;
  const { gl, isWebGL2 } = acquired;

  interface GlBundle {
    basic: CompiledBasicShader;
    instanced: CompiledInstancedShader | null;
    instancedVao: WebGLVertexArrayObject | null;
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
      !lineColorBuf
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
    let unitQuadBuf: WebGLBuffer | null = null;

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

          // Bind existing linePosBuf as instanced segment pairs [x0, y0, x1, y1] (16 bytes/segment)
          gl.bindBuffer(gl.ARRAY_BUFFER, linePosBuf);
          gl.enableVertexAttribArray(1);
          gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 16, 0);
          gl.vertexAttribDivisor(1, 1);

          // Bind existing lineColorBuf as instanced RGBA per segment (stride 8 bytes; vertices share color)
          gl.bindBuffer(gl.ARRAY_BUFFER, lineColorBuf);
          gl.enableVertexAttribArray(2);
          gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 8, 0);
          gl.vertexAttribDivisor(2, 1);

          gl.bindVertexArray(null);
        } else {
          instanced = null;
        }
      }
    }

    return {
      basic,
      instanced,
      instancedVao,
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
    };
  };

  let res: GlBundle | null = buildResources();
  if (!res) return null;

  let uploadedVertexCount = 0;
  let lastCoordsRef: Float32Array | null = null;
  let lastColorsRef: Uint8Array | null = null;
  let uploadedGpuCoords: Float32Array | null = null;
  let uploadedGpuColors: Uint8Array | null = null;
  let spatialBuckets: SpatialLineBuckets | null = null;
  let uploadedFillVertexCount = 0;
  let lastFillCoordsRef: Float32Array | null = null;
  let lastFillColorsRef: Uint8Array | null = null;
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
  };

  const handleContextLost = (e: Event) => {
    e.preventDefault();
  };

  const handleContextRestored = () => {
    if (disposed) return;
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

  return {
    isReady: () => !disposed && !gl.isContextLost() && res !== null,
    isInstancedAAActive: () => Boolean(res?.instanced && res?.instancedVao),

    uploadGeometry: (
      lineCoords,
      lineColors,
      vertexCount,
      fillCoords,
      fillColors,
      fillVertexCount = 0
    ) => {
      if (disposed || gl.isContextLost() || !res) return;
      const safeLineCount = Math.max(0, vertexCount);
      const safeFillCount = Math.max(0, fillVertexCount);

      if (
        lastCoordsRef !== lineCoords ||
        lastColorsRef !== lineColors ||
        uploadedVertexCount !== safeLineCount
      ) {
        lastCoordsRef = lineCoords;
        lastColorsRef = lineColors;
        uploadedVertexCount = safeLineCount;
        const segmentCount = uploadedVertexCount >> 1;

        if (segmentCount >= 16_000) {
          spatialBuckets = buildSpatialLineBuckets(lineCoords, lineColors, segmentCount);
          uploadedGpuCoords = spatialBuckets.packedCoords;
          uploadedGpuColors = spatialBuckets.packedColors;
        } else {
          spatialBuckets = null;
          uploadedGpuCoords = lineCoords;
          uploadedGpuColors = lineColors;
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
    }) => {
      if (disposed || gl.isContextLost() || !res) return;
      if (viewportWidth <= 0 || viewportHeight <= 0 || stageWidth <= 0 || stageHeight <= 0) return;

      const safeDpr = Math.max(1, Math.min(2.5, dpr || 1));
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

      // Pass 3: Crisp 1px CAD border
      gl.uniform1f(res.basic.uAdjustTheme, 0.0);
      gl.lineWidth(1);
      bindBasicAttributes(
        res,
        res.borderPosBuf,
        darkMode ? res.borderDarkColorBuf : res.borderLightColorBuf
      );
      gl.drawArrays(gl.LINES, 0, 8);

      // Pass 4: Spatially culled CAD vectors (WebGL2 Instanced AA quads + dense-overview LOD fallback)
      if (uploadedVertexCount >= 2) {
        const segmentCount = uploadedVertexCount >> 1;
        const clampedLineW = Math.max(0.75, Math.min(3.5, lineWidth));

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

        const megaOverviewFastPath =
          visibleSegCount > 150_000 ||
          (segmentCount > 120_000 && (zoom < 1.25 || (clampedLineW <= 1.15 && zoom < 1.6)));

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
              gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, slice.count);
            }
            gl.bindVertexArray(null);
          } else {
            // WebGL1 hardware fallback / ultra-dense >150k visible-segment overview LOD fast path
            gl.uniform1f(res.basic.uAdjustTheme, 1.0);
            bindBasicAttributes(res, res.linePosBuf, res.lineColorBuf);
            for (let s = 0; s < drawSlices.length; s++) {
              const slice = drawSlices[s];
              gl.drawArrays(gl.LINES, slice.startSeg * 2, slice.count * 2);
            }
          }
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
      if (res.unitQuadBuf) gl.deleteBuffer(res.unitQuadBuf);
      if (res.instancedVao && isWebGL2Context(gl)) gl.deleteVertexArray(res.instancedVao);
      gl.deleteProgram(res.basic.program);
      if (res.instanced) gl.deleteProgram(res.instanced.program);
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
  options?: { darkMode?: boolean; lineWidth?: number }
): boolean {
  const fillCount = fill?.vertexCount ?? 0;
  if (offscreenFailed || typeof document === 'undefined' || (vertexCount <= 0 && fillCount <= 0)) {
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
      fillCount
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
