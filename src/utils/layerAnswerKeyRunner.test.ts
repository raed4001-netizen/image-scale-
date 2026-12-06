import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateAnswerKeySuite,
  evaluateDrawingAnswerKey,
  formatLayerBenchmarkReport,
  type LayerAnswerKeyDocument,
} from './layerAnswerKeyRunner';

const ANSWER_KEY_DIR = path.resolve(process.cwd(), 'benchmarks', 'layer-answer-keys');

function loadAllAnswerKeyDocs(): Array<{ doc: LayerAnswerKeyDocument; sourceFile: string }> {
  const files = fs
    .readdirSync(ANSWER_KEY_DIR)
    .filter((f) => f.endsWith('.json'))
    .sort();
  return files.map((fileName) => {
    const fullPath = path.join(ANSWER_KEY_DIR, fileName);
    const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8')) as LayerAnswerKeyDocument;
    return { doc: parsed, sourceFile: fileName };
  });
}

test('Part 3: answer-key runner evaluates all per-drawing JSON fixtures with high accuracy', () => {
  const entries = loadAllAnswerKeyDocs();
  assert.ok(entries.length >= 3, `Expected >= 3 answer-key JSON files, got ${entries.length}`);

  const report = evaluateAnswerKeySuite(entries);
  assert.equal(report.drawingCount, entries.length);
  assert.ok(report.totalLayers >= 35);

  for (const drawing of report.drawings) {
    assert.ok(
      drawing.accuracy >= 0.95,
      `Expected >= 95% accuracy for ${drawing.drawingId}, got ${(drawing.accuracy * 100).toFixed(1)}% (mismatches: ${JSON.stringify(drawing.mismatches)})`
    );
  }

  assert.ok(
    report.overallAccuracy >= 0.95,
    `Expected overall benchmark accuracy >= 95%, got ${(report.overallAccuracy * 100).toFixed(1)}%`
  );
  assert.ok(report.macroF1 >= 0.95);

  const formatted = formatLayerBenchmarkReport(report);
  assert.ok(formatted.includes('CAD Layer Classifier Accuracy Report'));
  assert.ok(formatted.includes('Per-Drawing Accuracy:'));
  assert.ok(formatted.includes('Per-Category Breakdown:'));
  assert.ok(formatted.includes('01-ncs-hospital-hvac'));
  assert.ok(formatted.includes('02-arabic-gulf-mep'));
  assert.ok(formatted.includes('03-cryptic-geometry-only'));
});

test('Part 3: demonstrates Part 2 geometry boost over name-only on cryptic layers and reports mismatches cleanly', () => {
  const entries = loadAllAnswerKeyDocs();
  const crypticEntry = entries.find((e) => e.doc.drawingId === '03-cryptic-geometry-only');
  assert.ok(crypticEntry);

  const nameOnlyResult = evaluateDrawingAnswerKey(crypticEntry.doc, {
    sourceFile: crypticEntry.sourceFile,
    nameOnly: true,
  });
  const combinedResult = evaluateDrawingAnswerKey(crypticEntry.doc, {
    sourceFile: crypticEntry.sourceFile,
  });

  // Name-only only gets the 2 Ignore layers right; combined gets all 6 right
  assert.ok(combinedResult.accuracy > nameOnlyResult.accuracy);
  assert.equal(combinedResult.accuracy, 1);
  assert.ok(nameOnlyResult.mismatches.length >= 4);

  const report = formatLayerBenchmarkReport(
    evaluateAnswerKeySuite([{ doc: crypticEntry.doc, sourceFile: crypticEntry.sourceFile }], {
      nameOnly: true,
    })
  );
  assert.ok(report.includes('MISMATCH "LYR-01": expected=Duct, predicted=Ignore'));
});
