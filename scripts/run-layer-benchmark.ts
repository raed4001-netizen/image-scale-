import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  evaluateAnswerKeySuite,
  formatLayerBenchmarkReport,
  type LayerAnswerKeyDocument,
} from '../src/utils/layerAnswerKeyRunner';
import type { LayerGeometryContext } from '../src/utils/layerClassifier';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_BENCHMARK_DIR = path.join(ROOT, 'benchmarks', 'layer-answer-keys');

function collectJsonFiles(targetPath: string): string[] {
  const abs = path.isAbsolute(targetPath)
    ? targetPath
    : path.resolve(process.cwd(), targetPath);
  if (!fs.existsSync(abs)) {
    throw new Error(`Answer-key path not found: ${abs}`);
  }
  const stat = fs.statSync(abs);
  if (stat.isFile()) {
    return abs.endsWith('.json') ? [abs] : [];
  }
  return fs
    .readdirSync(abs)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((f) => path.join(abs, f));
}

async function maybeLoadExternalDwgGeometry(
  doc: LayerAnswerKeyDocument
): Promise<LayerGeometryContext | undefined> {
  if (!doc.dwgPath) return undefined;
  const resolvedDwg = path.isAbsolute(doc.dwgPath)
    ? doc.dwgPath
    : path.resolve(ROOT, doc.dwgPath);
  if (!fs.existsSync(resolvedDwg)) return undefined;

  const { parseDwgBufferToScene } = await import('../src/utils/dwgEngine');
  const buf = fs.readFileSync(resolvedDwg);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const scene = await parseDwgBufferToScene(
    ab,
    path.basename(resolvedDwg),
    path.join(ROOT, 'node_modules', '@mlightcad', 'libredwg-web', 'wasm')
  );
  const pb = scene.paddedBounds;
  const spanX = Math.max(1e-6, pb.maxX - pb.minX);
  const spanY = Math.max(1e-6, pb.maxY - pb.minY);
  const textAnnotations = (scene.texts ?? []).map((tx) => ({
    text: tx.text,
    x: (tx.x - pb.minX) / spanX,
    y: 1 - (tx.y - pb.minY) / spanY,
    layerIndex: tx.layerIndex,
  }));
  return {
    segments: scene.vectorSegments,
    curves: scene.curvePrimitives,
    shapes: scene.vectorShapes,
    textAnnotations,
    aspectRatio: scene.aspectRatio,
  };
}

async function main() {
  const args = process.argv.slice(2);
  let nameOnly = false;
  let jsonOutput = false;
  let minAccuracy = 0;
  const targets: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--name-only') {
      nameOnly = true;
    } else if (arg === '--json') {
      jsonOutput = true;
    } else if (arg === '--min-accuracy' && args[i + 1]) {
      minAccuracy = Number(args[++i]);
    } else {
      targets.push(arg);
    }
  }

  const inputPaths = targets.length > 0 ? targets : [DEFAULT_BENCHMARK_DIR];
  const files = Array.from(
    new Set(inputPaths.flatMap((p) => collectJsonFiles(p)))
  );

  if (files.length === 0) {
    console.error('No answer-key JSON files found.');
    process.exit(1);
  }

  const entries: Array<{
    doc: LayerAnswerKeyDocument;
    sourceFile: string;
    externalSceneGeometry?: LayerGeometryContext;
  }> = [];

  for (const filePath of files) {
    const raw = fs.readFileSync(filePath, 'utf8');
    const doc = JSON.parse(raw) as LayerAnswerKeyDocument;
    const externalSceneGeometry = nameOnly
      ? undefined
      : await maybeLoadExternalDwgGeometry(doc);
    entries.push({
      doc,
      sourceFile: path.relative(ROOT, filePath),
      externalSceneGeometry,
    });
  }

  const report = evaluateAnswerKeySuite(entries, { nameOnly });

  if (jsonOutput) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatLayerBenchmarkReport(report));
  }

  if (Number.isFinite(minAccuracy) && minAccuracy > 0 && report.overallAccuracy < minAccuracy) {
    console.error(
      `Accuracy ${(report.overallAccuracy * 100).toFixed(1)}% is below required minimum ${(minAccuracy * 100).toFixed(1)}%`
    );
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
