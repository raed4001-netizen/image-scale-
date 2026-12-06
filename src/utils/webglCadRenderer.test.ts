import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldDeferWebGlFrame } from './webglCadRenderer';

test('shouldDeferWebGlFrame defers when live canvas is CSS hidden or zero-sized', () => {
  assert.equal(
    shouldDeferWebGlFrame({
      canvasClientWidth: 0,
      canvasClientHeight: 0,
      viewportWidth: 1200,
      viewportHeight: 800,
      stageWidth: 1600,
      stageHeight: 1200,
    }),
    true
  );

  assert.equal(
    shouldDeferWebGlFrame({
      canvasClientWidth: 1200,
      canvasClientHeight: 800,
      viewportWidth: 0,
      viewportHeight: 800,
      stageWidth: 1600,
      stageHeight: 1200,
    }),
    true
  );

  assert.equal(
    shouldDeferWebGlFrame({
      canvasClientWidth: 1200,
      canvasClientHeight: 800,
      viewportWidth: 1200,
      viewportHeight: 800,
      stageWidth: 1600,
      stageHeight: 1200,
    }),
    false
  );
});
