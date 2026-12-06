import type {
  CadCurvePrimitive,
  CadDetectedShape,
  CadLayerInfo,
  CadTextAnnotation,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';
import {
  classifyLayersByName,
  classifyLayersWithGeometry,
  type LayerCategory,
  type LayerClassificationResult,
  type LayerGeometryContext,
} from './layerClassifier';

export const ALL_LAYER_CATEGORIES: readonly LayerCategory[] = [
  'Duct',
  'Fittings',
  'Flex',
  'Diffuser/Equipment',
  'Ignore',
];

export interface CorridorGeometryFixture {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  widthMm?: number;
  widthIso?: number;
}

export interface ConcentricArcGeometryFixture {
  cx: number;
  cy: number;
  rInnerMm?: number;
  rInnerIso?: number;
  widthMm?: number;
  widthIso?: number;
  startDeg: number;
  endDeg: number;
}

export interface FlexChainGeometryFixture {
  startX: number;
  startY: number;
  steps?: number;
  stepDx?: number;
  amplitudeY?: number;
}

export interface DiffuserGeometryFixture {
  cx: number;
  cy: number;
  sizeIso?: number;
  sizeMm?: number;
  kind?: 'SQUARE_X' | 'ROUND';
}

export interface HatchStackGeometryFixture {
  x1: number;
  x2: number;
  startY: number;
  spacingIso: number;
  count: number;
}

export interface LayerFixtureGeometrySpec {
  corridors?: CorridorGeometryFixture[];
  concentricArcs?: ConcentricArcGeometryFixture[];
  flexChains?: FlexChainGeometryFixture[];
  diffusers?: DiffuserGeometryFixture[];
  hatchStacks?: HatchStackGeometryFixture[];
  texts?: Array<{ text: string; x?: number; y?: number }>;
}

export interface AnswerKeyLayerEntry {
  index?: number;
  name: string;
  expected: LayerCategory;
  notes?: string;
  geometry?: LayerFixtureGeometrySpec;
}

export interface LayerAnswerKeyDocument {
  drawingId: string;
  title?: string;
  /** Optional relative path to a DWG drawing for external CLI runs. */
  dwgPath?: string;
  aspectRatio?: number;
  calibration?: {
    pageHeightMm: number;
    aspectRatio?: number;
  };
  layers: AnswerKeyLayerEntry[];
  /** Optional raw geometry context (used directly or merged with per-layer shorthand fixtures). */
  geometry?: {
    segments?: PdfVectorSegment[];
    curves?: CadCurvePrimitive[];
    shapes?: CadDetectedShape[];
    textAnnotations?: CadTextAnnotation[];
  };
}

export interface CategoryMetrics {
  expectedCount: number;
  predictedCount: number;
  correctCount: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface LayerPredictionMismatch {
  layerName: string;
  layerIndex?: number;
  expected: LayerCategory;
  predicted: LayerCategory;
  confidence: number;
  source: LayerClassificationResult['source'];
  reason: string;
}

export interface DrawingBenchmarkResult {
  drawingId: string;
  title: string;
  sourceFile?: string;
  totalLayers: number;
  correctCount: number;
  accuracy: number;
  byCategory: Record<LayerCategory, CategoryMetrics>;
  mismatches: LayerPredictionMismatch[];
  predictions: LayerClassificationResult[];
}

export interface BenchmarkSuiteReport {
  drawingCount: number;
  totalLayers: number;
  totalCorrect: number;
  overallAccuracy: number;
  macroF1: number;
  byCategory: Record<LayerCategory, CategoryMetrics>;
  drawings: DrawingBenchmarkResult[];
}

function round4(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.round(val * 10000) / 10000;
}

function buildCalibrationFromSpec(
  doc: LayerAnswerKeyDocument
): { calibration: PageCalibration | null; aspect: number; mmPerHeight: number | null } {
  const aspect = Math.max(
    0.1,
    doc.calibration?.aspectRatio ?? doc.aspectRatio ?? 1.5
  );
  if (doc.calibration && doc.calibration.pageHeightMm > 0) {
    const pageHeightPx = 1000;
    const pageWidthPx = Math.round(pageHeightPx * aspect);
    return {
      calibration: {
        id: `benchmark:${doc.drawingId}`,
        projectId: 'benchmark',
        pageIndex: 0,
        p1: { x: 0.1, y: 0 },
        p2: { x: 0.1, y: 1 },
        realLength: doc.calibration.pageHeightMm,
        unit: 'mm',
        pageWidthPx,
        pageHeightPx,
        updatedAt: 0,
      },
      aspect,
      mmPerHeight: doc.calibration.pageHeightMm,
    };
  }
  return { calibration: null, aspect, mmPerHeight: null };
}

/**
 * Expands a drawing answer-key JSON document (both raw geometry & concise shorthand specs)
 * into a concrete `LayerGeometryContext` and `CadLayerInfo[]` ready for classification.
 */
export function buildGeometryContextFromAnswerKey(
  doc: LayerAnswerKeyDocument,
  externalSceneGeometry?: LayerGeometryContext
): {
  layers: Array<Pick<CadLayerInfo, 'index' | 'name'>>;
  context: LayerGeometryContext;
  hasAnyGeometry: boolean;
} {
  const { calibration, aspect, mmPerHeight } = buildCalibrationFromSpec(doc);

  const segments: PdfVectorSegment[] = [
    ...(externalSceneGeometry?.segments ?? []),
    ...(doc.geometry?.segments ?? []),
  ];
  const curves: CadCurvePrimitive[] = [
    ...(externalSceneGeometry?.curves ?? []),
    ...(doc.geometry?.curves ?? []),
  ];
  const shapes: CadDetectedShape[] = [
    ...(externalSceneGeometry?.shapes ?? []),
    ...(doc.geometry?.shapes ?? []),
  ];
  const textAnnotations: CadTextAnnotation[] = [
    ...(externalSceneGeometry?.textAnnotations ?? []),
    ...(doc.geometry?.textAnnotations ?? []),
  ];

  const layers: Array<Pick<CadLayerInfo, 'index' | 'name'>> = [];
  let hasShorthandGeometry = false;

  for (let idx = 0; idx < doc.layers.length; idx++) {
    const entry = doc.layers[idx];
    const layerIndex = entry.index ?? idx + 1;
    layers.push({ index: layerIndex, name: entry.name });

    const g = entry.geometry;
    if (!g) continue;
    hasShorthandGeometry = true;

    for (const c of g.corridors ?? []) {
      const widthIso =
        c.widthIso ??
        (c.widthMm && mmPerHeight && mmPerHeight > 0
          ? c.widthMm / mmPerHeight
          : 0.025);
      const dxIso = (c.x2 - c.x1) * aspect;
      const dyIso = c.y2 - c.y1;
      const len = Math.hypot(dxIso, dyIso);
      if (len <= 1e-6) continue;
      const nxIso = -dyIso / len;
      const nyIso = dxIso / len;
      const ox = (nxIso * widthIso * 0.5) / aspect;
      const oy = nyIso * widthIso * 0.5;
      const p1a = { x: c.x1 + ox, y: c.y1 + oy };
      const p2a = { x: c.x2 + ox, y: c.y2 + oy };
      const p1b = { x: c.x1 - ox, y: c.y1 - oy };
      const p2b = { x: c.x2 - ox, y: c.y2 - oy };
      segments.push(
        {
          p1: p1a,
          p2: p2a,
          lengthNorm: Math.hypot(p2a.x - p1a.x, p2a.y - p1a.y),
          layerIndex,
        },
        {
          p1: p1b,
          p2: p2b,
          lengthNorm: Math.hypot(p2b.x - p1b.x, p2b.y - p1b.y),
          layerIndex,
        }
      );
    }

    for (const arc of g.concentricArcs ?? []) {
      const rInnerIso =
        arc.rInnerIso ??
        (arc.rInnerMm && mmPerHeight && mmPerHeight > 0
          ? arc.rInnerMm / mmPerHeight
          : 0.025);
      const widthIso =
        arc.widthIso ??
        (arc.widthMm && mmPerHeight && mmPerHeight > 0
          ? arc.widthMm / mmPerHeight
          : 0.025);
      const rOuterIso = rInnerIso + widthIso;
      const startAngle = (arc.startDeg * Math.PI) / 180;
      const endAngle = (arc.endDeg * Math.PI) / 180;
      curves.push(
        {
          kind: 'ARC',
          cx: arc.cx,
          cy: arc.cy,
          rx: rInnerIso / aspect,
          ry: rInnerIso,
          startAngle,
          endAngle,
          layerIndex,
        },
        {
          kind: 'ARC',
          cx: arc.cx,
          cy: arc.cy,
          rx: rOuterIso / aspect,
          ry: rOuterIso,
          startAngle,
          endAngle,
          layerIndex,
        }
      );
    }

    for (const fl of g.flexChains ?? []) {
      const steps = fl.steps ?? 16;
      const stepDx = fl.stepDx ?? 0.002;
      const ampY = fl.amplitudeY ?? 0.002;
      for (let s = 0; s < steps; s++) {
        const p1 = {
          x: fl.startX + s * stepDx,
          y: fl.startY + (s % 2 === 0 ? -ampY : ampY),
        };
        const p2 = {
          x: fl.startX + (s + 1) * stepDx,
          y: fl.startY + (s % 2 === 0 ? ampY : -ampY),
        };
        segments.push({
          p1,
          p2,
          lengthNorm: Math.hypot(p2.x - p1.x, p2.y - p1.y),
          layerIndex,
        });
      }
    }

    for (let dIdx = 0; dIdx < (g.diffusers ?? []).length; dIdx++) {
      const d = g.diffusers![dIdx];
      const sizeIso =
        d.sizeIso ??
        (d.sizeMm && mmPerHeight && mmPerHeight > 0
          ? d.sizeMm / mmPerHeight
          : 0.04);
      if (d.kind === 'ROUND') {
        const r = sizeIso * 0.5;
        curves.push({
          kind: 'CIRCLE',
          cx: d.cx,
          cy: d.cy,
          rx: r / aspect,
          ry: r,
          startAngle: 0,
          endAngle: Math.PI * 2,
          layerIndex,
        });
      } else {
        const hx = (sizeIso * 0.5) / aspect;
        const hy = sizeIso * 0.5;
        const tl = { x: d.cx - hx, y: d.cy - hy };
        const tr = { x: d.cx + hx, y: d.cy - hy };
        const br = { x: d.cx + hx, y: d.cy + hy };
        const bl = { x: d.cx - hx, y: d.cy + hy };
        shapes.push({
          id: `bench-diff-${layerIndex}-${dIdx}`,
          kind: 'POLYGON',
          closed: true,
          points: [tl, tr, br, bl],
          totalLengthNorm: (hx * 2 + hy * 2) * 2,
          layerIndex,
          minX: tl.x,
          minY: tl.y,
          maxX: br.x,
          maxY: br.y,
        });
        segments.push(
          { p1: tl, p2: br, lengthNorm: sizeIso * 1.414, layerIndex },
          { p1: tr, p2: bl, lengthNorm: sizeIso * 1.414, layerIndex }
        );
      }
    }

    for (const hs of g.hatchStacks ?? []) {
      for (let n = 0; n < hs.count; n++) {
        const y = hs.startY + n * hs.spacingIso;
        segments.push({
          p1: { x: hs.x1, y },
          p2: { x: hs.x2, y },
          lengthNorm: Math.abs(hs.x2 - hs.x1),
          layerIndex,
        });
      }
    }

    for (let tIdx = 0; tIdx < (g.texts ?? []).length; tIdx++) {
      const tx = g.texts![tIdx];
      textAnnotations.push({
        text: tx.text,
        x: tx.x ?? 0.2 + tIdx * 0.05,
        y: tx.y ?? 0.2,
        layerIndex,
      });
    }
  }

  const hasAnyGeometry =
    hasShorthandGeometry ||
    Boolean(externalSceneGeometry) ||
    segments.length > 0 ||
    curves.length > 0 ||
    shapes.length > 0 ||
    textAnnotations.length > 0;

  return {
    layers,
    hasAnyGeometry,
    context: {
      segments,
      curves,
      shapes,
      textAnnotations,
      aspectRatio: externalSceneGeometry?.aspectRatio ?? aspect,
      calibration: externalSceneGeometry?.calibration ?? calibration,
    },
  };
}

function createEmptyCategoryStats(): Record<
  LayerCategory,
  { expectedCount: number; predictedCount: number; correctCount: number }
> {
  return {
    Duct: { expectedCount: 0, predictedCount: 0, correctCount: 0 },
    Fittings: { expectedCount: 0, predictedCount: 0, correctCount: 0 },
    Flex: { expectedCount: 0, predictedCount: 0, correctCount: 0 },
    'Diffuser/Equipment': { expectedCount: 0, predictedCount: 0, correctCount: 0 },
    Ignore: { expectedCount: 0, predictedCount: 0, correctCount: 0 },
  };
}

function finalizeCategoryMetrics(
  counts: Record<
    LayerCategory,
    { expectedCount: number; predictedCount: number; correctCount: number }
  >
): Record<LayerCategory, CategoryMetrics> {
  const out = {} as Record<LayerCategory, CategoryMetrics>;
  for (const cat of ALL_LAYER_CATEGORIES) {
    const c = counts[cat];
    const precision = c.predictedCount > 0 ? round4(c.correctCount / c.predictedCount) : 1;
    const recall = c.expectedCount > 0 ? round4(c.correctCount / c.expectedCount) : 1;
    const f1 =
      c.expectedCount === 0 && c.predictedCount === 0
        ? 1
        : precision + recall > 0
          ? round4((2 * precision * recall) / (precision + recall))
          : 0;
    out[cat] = {
      expectedCount: c.expectedCount,
      predictedCount: c.predictedCount,
      correctCount: c.correctCount,
      precision,
      recall,
      f1,
    };
  }
  return out;
}

/**
 * Evaluates a single drawing answer-key document using the Part 1 + Part 2 layer classifier.
 */
export function evaluateDrawingAnswerKey(
  doc: LayerAnswerKeyDocument,
  options?: {
    sourceFile?: string;
    nameOnly?: boolean;
    externalSceneGeometry?: LayerGeometryContext;
  }
): DrawingBenchmarkResult {
  const { layers, context, hasAnyGeometry } = buildGeometryContextFromAnswerKey(
    doc,
    options?.externalSceneGeometry
  );

  const predictions =
    options?.nameOnly || !hasAnyGeometry
      ? classifyLayersByName(layers)
      : classifyLayersWithGeometry(layers, context);

  const counts = createEmptyCategoryStats();
  const mismatches: LayerPredictionMismatch[] = [];
  let correctCount = 0;

  for (let i = 0; i < doc.layers.length; i++) {
    const entry = doc.layers[i];
    const pred = predictions[i];
    const expected = entry.expected;
    const predicted = pred.type;

    counts[expected].expectedCount++;
    counts[predicted].predictedCount++;

    if (expected === predicted) {
      counts[expected].correctCount++;
      correctCount++;
    } else {
      mismatches.push({
        layerName: entry.name,
        layerIndex: pred.layerIndex,
        expected,
        predicted,
        confidence: pred.confidence,
        source: pred.source,
        reason: pred.reason,
      });
    }
  }

  const totalLayers = doc.layers.length;
  const accuracy = totalLayers > 0 ? round4(correctCount / totalLayers) : 1;

  return {
    drawingId: doc.drawingId,
    title: doc.title ?? doc.drawingId,
    sourceFile: options?.sourceFile,
    totalLayers,
    correctCount,
    accuracy,
    byCategory: finalizeCategoryMetrics(counts),
    mismatches,
    predictions,
  };
}

/**
 * Aggregates evaluation results across multiple drawing answer-key JSON documents.
 */
export function evaluateAnswerKeySuite(
  docs: ReadonlyArray<{
    doc: LayerAnswerKeyDocument;
    sourceFile?: string;
    externalSceneGeometry?: LayerGeometryContext;
  }>,
  options?: { nameOnly?: boolean }
): BenchmarkSuiteReport {
  const drawings: DrawingBenchmarkResult[] = docs.map(({ doc, sourceFile, externalSceneGeometry }) =>
    evaluateDrawingAnswerKey(doc, {
      sourceFile,
      nameOnly: options?.nameOnly,
      externalSceneGeometry,
    })
  );

  const totalCounts = createEmptyCategoryStats();
  let totalLayers = 0;
  let totalCorrect = 0;

  for (const d of drawings) {
    totalLayers += d.totalLayers;
    totalCorrect += d.correctCount;
    for (const cat of ALL_LAYER_CATEGORIES) {
      totalCounts[cat].expectedCount += d.byCategory[cat].expectedCount;
      totalCounts[cat].predictedCount += d.byCategory[cat].predictedCount;
      totalCounts[cat].correctCount += d.byCategory[cat].correctCount;
    }
  }

  const byCategory = finalizeCategoryMetrics(totalCounts);
  const activeCategories = ALL_LAYER_CATEGORIES.filter(
    (c) => totalCounts[c].expectedCount > 0 || totalCounts[c].predictedCount > 0
  );
  const macroF1 =
    activeCategories.length > 0
      ? round4(
          activeCategories.reduce((acc, c) => acc + byCategory[c].f1, 0) /
            activeCategories.length
        )
      : 1;

  return {
    drawingCount: drawings.length,
    totalLayers,
    totalCorrect,
    overallAccuracy: totalLayers > 0 ? round4(totalCorrect / totalLayers) : 1,
    macroF1,
    byCategory,
    drawings,
  };
}

/**
 * Formats a clear, terminal-friendly accuracy report across all evaluated drawings and categories.
 */
export function formatLayerBenchmarkReport(report: BenchmarkSuiteReport): string {
  const lines: string[] = [];
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

  lines.push('=== CAD Layer Classifier Accuracy Report ===');
  lines.push(
    `Drawings: ${report.drawingCount} | Total Layers: ${report.totalLayers} | Correct: ${report.totalCorrect}/${report.totalLayers} (${pct(report.overallAccuracy)}) | Macro-F1: ${pct(report.macroF1)}`
  );
  lines.push('');
  lines.push('Per-Drawing Accuracy:');
  for (const d of report.drawings) {
    const fileLabel = d.sourceFile ? ` [${d.sourceFile}]` : '';
    lines.push(
      `  - ${d.drawingId}${fileLabel}: ${d.correctCount}/${d.totalLayers} (${pct(d.accuracy)})`
    );
    if (d.mismatches.length > 0) {
      for (const m of d.mismatches) {
        lines.push(
          `      MISMATCH "${m.layerName}": expected=${m.expected}, predicted=${m.predicted} (conf=${m.confidence})`
        );
      }
    }
  }

  lines.push('');
  lines.push('Per-Category Breakdown:');
  for (const cat of ALL_LAYER_CATEGORIES) {
    const m = report.byCategory[cat];
    if (m.expectedCount === 0 && m.predictedCount === 0) continue;
    lines.push(
      `  - ${cat.padEnd(18)} support=${String(m.expectedCount).padStart(3)}  correct=${String(m.correctCount).padStart(3)}  P=${pct(m.precision)}  R=${pct(m.recall)}  F1=${pct(m.f1)}`
    );
  }

  return lines.join('\n');
}
