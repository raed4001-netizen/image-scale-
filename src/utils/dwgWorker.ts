import type { CadGpuBlockInstances, EngineLoadProgress } from '../types/scalemeter';
import {
  AndroidCadDeviceTier,
  computeAndroidDwgExecutionPlan,
} from './androidCadEngine';
import {
  buildDwgSecondaryLayouts,
  executeDwgPipelineProgressive,
  extractDwgSnapAndShapesPhase,
  getLibreDwgInstance,
} from './dwgEngine';

type WorkerRequest =
  | { type: 'prewarm'; wasmBasePath: string }
  | {
      type: 'parse';
      id: number;
      buffer: ArrayBuffer;
      filename?: string;
      wasmBasePath: string;
      isMobileProfile?: boolean;
      androidTier?: AndroidCadDeviceTier;
    };

function cloneBlockInstances(src: CadGpuBlockInstances | undefined): CadGpuBlockInstances | undefined {
  if (!src) return undefined;
  return {
    templates: src.templates,
    templateLineCoords: new Float32Array(src.templateLineCoords),
    templateLineColors: new Uint8Array(src.templateLineColors),
    templateLineDashes: src.templateLineDashes ? new Float32Array(src.templateLineDashes) : undefined,
    templateFillCoords: new Float32Array(src.templateFillCoords),
    templateFillColors: new Uint8Array(src.templateFillColors),
    instanceMatrices: new Float32Array(src.instanceMatrices),
    instanceTemplateIdx: new Uint16Array(src.instanceTemplateIdx),
    instanceLayerIdx: new Uint16Array(src.instanceLayerIdx),
    instanceColors: new Uint8Array(src.instanceColors),
    instanceCount: src.instanceCount,
  };
}

function pushBlockTransfers(blk: CadGpuBlockInstances | undefined, out: Transferable[]): void {
  if (!blk) return;
  if (blk.templateLineCoords.buffer.byteLength > 0) out.push(blk.templateLineCoords.buffer);
  if (blk.templateLineColors.buffer.byteLength > 0) out.push(blk.templateLineColors.buffer);
  if (blk.templateLineDashes && blk.templateLineDashes.buffer.byteLength > 0) {
    out.push(blk.templateLineDashes.buffer);
  }
  if (blk.templateFillCoords.buffer.byteLength > 0) out.push(blk.templateFillCoords.buffer);
  if (blk.templateFillColors.buffer.byteLength > 0) out.push(blk.templateFillColors.buffer);
  if (blk.instanceMatrices.buffer.byteLength > 0) out.push(blk.instanceMatrices.buffer);
  if (blk.instanceTemplateIdx.buffer.byteLength > 0) out.push(blk.instanceTemplateIdx.buffer);
  if (blk.instanceLayerIdx.buffer.byteLength > 0) out.push(blk.instanceLayerIdx.buffer);
  if (blk.instanceColors.buffer.byteLength > 0) out.push(blk.instanceColors.buffer);
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  if (msg.type === 'prewarm') {
    try {
      await getLibreDwgInstance(msg.wasmBasePath);
    } catch {
      // Ignore background prewarm failures; actual open handles errors cleanly
    }
    return;
  }

  if (msg.type === 'parse') {
    const { id, buffer, filename, wasmBasePath } = msg;
    const workerPlan = computeAndroidDwgExecutionPlan(
      msg.androidTier ?? Boolean(msg.isMobileProfile)
    );
    try {
      const postProgress = (progress: EngineLoadProgress) => {
        self.postMessage({ id, type: 'progress', progress });
      };

      const { scene, deferredSnapInputs } = await executeDwgPipelineProgressive(
        buffer,
        filename,
        wasmBasePath,
        {
          skipSpatialIndex: true,
          deferSnapAndShapes: true,
          isMobileProfile: workerPlan.isMobileProfile,
          androidTier: workerPlan.tier,
          onProgress: postProgress,
        }
      );

      // Snapshot blockInstances before zero-copy transfer neuters the GPU buffers for Stage 2 snap extraction
      const clonedDeferredBlocks = deferredSnapInputs?.blockInstances
        ? cloneBlockInstances(deferredSnapInputs.blockInstances)
        : undefined;

      // Zero-copy GPU-first payload: omit cloning 300k+ JS primitive objects across worker boundary
      const payload = {
        primitives: [],
        texts: scene.texts,
        layers: scene.layers,
        layouts: scene.layouts,
        activeLayoutIndex: scene.activeLayoutIndex,
        cadStyles: scene.cadStyles,
        vectorShapes: [],
        bounds: scene.bounds,
        paddedBounds: scene.paddedBounds,
        focusNormBounds: scene.focusNormBounds ?? null,
        aspectRatio: scene.aspectRatio,
        insUnitsCode: scene.insUnitsCode,
        cadAutoScale: scene.cadAutoScale,
        textHints: scene.textHints,
        vectorSegments: [],
        curvePrimitives: [],
        intersections: [],
        gpuLineCoords: scene.gpuLineCoords,
        gpuLineColors: scene.gpuLineColors,
        gpuLineLayers: scene.gpuLineLayers,
        gpuLineDashes: scene.gpuLineDashes,
        gpuLineVertexCount: scene.gpuLineVertexCount,
        gpuFillCoords: scene.gpuFillCoords,
        gpuFillColors: scene.gpuFillColors,
        gpuFillLayers: scene.gpuFillLayers,
        gpuFillVertexCount: scene.gpuFillVertexCount,
        blockInstances: scene.blockInstances,
        cadReady: false,
      };

      const transferables: Transferable[] = [];
      if (scene.gpuLineCoords.buffer.byteLength > 0) {
        transferables.push(scene.gpuLineCoords.buffer);
      }
      if (scene.gpuLineColors.buffer.byteLength > 0) {
        transferables.push(scene.gpuLineColors.buffer);
      }
      if (scene.gpuLineLayers && scene.gpuLineLayers.buffer.byteLength > 0) {
        transferables.push(scene.gpuLineLayers.buffer);
      }
      if (scene.gpuLineDashes && scene.gpuLineDashes.buffer.byteLength > 0) {
        transferables.push(scene.gpuLineDashes.buffer);
      }
      if (scene.gpuFillCoords.buffer.byteLength > 0) {
        transferables.push(scene.gpuFillCoords.buffer);
      }
      if (scene.gpuFillColors.buffer.byteLength > 0) {
        transferables.push(scene.gpuFillColors.buffer);
      }
      if (scene.gpuFillLayers && scene.gpuFillLayers.buffer.byteLength > 0) {
        transferables.push(scene.gpuFillLayers.buffer);
      }
      pushBlockTransfers(scene.blockInstances, transferables);

      (self as unknown as { postMessage: (m: unknown, t: Transferable[]) => void }).postMessage(
        { id, type: 'paint', ok: true, payload },
        transferables
      );

      // Yield briefly so main thread paints GPU frame immediately before building snap segments & secondary layouts
      setTimeout(() => {
        try {
          if (!deferredSnapInputs) {
            self.postMessage({
              id,
              type: 'hydrate',
              ok: true,
              vectorSegments: [],
              vectorShapes: [],
              intersections: [],
              curvePrimitives: [],
            });
            return;
          }
          const snapResult = extractDwgSnapAndShapesPhase(
            deferredSnapInputs.primitives,
            deferredSnapInputs.rawNativeShapes,
            deferredSnapInputs.paddedBounds,
            (pct, snapCount, intCount) => {
              self.postMessage({
                id,
                type: 'hydrate-progress',
                progress: {
                  percent: pct,
                  stage: 'INDEXING_SPATIAL_GRID',
                  metrics: {
                    snapSegmentCount: snapCount,
                    intersectionCount: intCount,
                  },
                },
              });
            },
            clonedDeferredBlocks,
            { isMobileProfile: workerPlan.isMobileProfile, androidTier: workerPlan.tier }
          );
          // Release heavy intermediate arrays for GC
          deferredSnapInputs.primitives.length = 0;
          deferredSnapInputs.rawNativeShapes.length = 0;

          const hydTransfers: Transferable[] = [];
          let serializedSecondary: Record<number, Record<string, unknown>> | undefined;
          if (
            deferredSnapInputs.db &&
            deferredSnapInputs.layouts &&
            deferredSnapInputs.layouts.length > 1
          ) {
            const rawSecondary = buildDwgSecondaryLayouts(
              deferredSnapInputs.db,
              deferredSnapInputs.layouts,
              deferredSnapInputs.activeLayoutIndex ?? 0,
              { isMobileProfile: workerPlan.isMobileProfile, androidTier: workerPlan.tier }
            );
            serializedSecondary = {};
            for (const [k, sec] of Object.entries(rawSecondary)) {
              const idx = Number(k);
              serializedSecondary[idx] = {
                primitives: [],
                texts: sec.texts,
                layers: sec.layers,
                layouts: sec.layouts,
                activeLayoutIndex: sec.activeLayoutIndex,
                cadStyles: sec.cadStyles,
                vectorShapes: sec.vectorShapes,
                bounds: sec.bounds,
                paddedBounds: sec.paddedBounds,
                focusNormBounds: sec.focusNormBounds ?? null,
                aspectRatio: sec.aspectRatio,
                insUnitsCode: sec.insUnitsCode,
                cadAutoScale: sec.cadAutoScale,
                textHints: sec.textHints,
                vectorSegments: sec.vectorSegments,
                curvePrimitives: sec.curvePrimitives,
                intersections: sec.intersections,
                gpuLineCoords: sec.gpuLineCoords,
                gpuLineColors: sec.gpuLineColors,
                gpuLineLayers: sec.gpuLineLayers,
                gpuLineDashes: sec.gpuLineDashes,
                gpuLineVertexCount: sec.gpuLineVertexCount,
                gpuFillCoords: sec.gpuFillCoords,
                gpuFillColors: sec.gpuFillColors,
                gpuFillLayers: sec.gpuFillLayers,
                gpuFillVertexCount: sec.gpuFillVertexCount,
                blockInstances: sec.blockInstances,
                cadReady: true,
              };
              if (sec.gpuLineCoords.buffer.byteLength > 0) hydTransfers.push(sec.gpuLineCoords.buffer);
              if (sec.gpuLineColors.buffer.byteLength > 0) hydTransfers.push(sec.gpuLineColors.buffer);
              if (sec.gpuLineLayers && sec.gpuLineLayers.buffer.byteLength > 0) {
                hydTransfers.push(sec.gpuLineLayers.buffer);
              }
              if (sec.gpuLineDashes && sec.gpuLineDashes.buffer.byteLength > 0) {
                hydTransfers.push(sec.gpuLineDashes.buffer);
              }
              if (sec.gpuFillCoords.buffer.byteLength > 0) hydTransfers.push(sec.gpuFillCoords.buffer);
              if (sec.gpuFillColors.buffer.byteLength > 0) hydTransfers.push(sec.gpuFillColors.buffer);
              if (sec.gpuFillLayers && sec.gpuFillLayers.buffer.byteLength > 0) {
                hydTransfers.push(sec.gpuFillLayers.buffer);
              }
              pushBlockTransfers(sec.blockInstances, hydTransfers);
            }
          }
          deferredSnapInputs.db = undefined;

          (self as unknown as { postMessage: (m: unknown, t: Transferable[]) => void }).postMessage(
            {
              id,
              type: 'hydrate',
              ok: true,
              vectorSegments: snapResult.vectorSegments,
              vectorShapes: snapResult.vectorShapes,
              intersections: snapResult.intersections,
              curvePrimitives: snapResult.curvePrimitives,
              secondaryLayouts: serializedSecondary,
            },
            hydTransfers
          );
        } catch (hydErr) {
          self.postMessage({
            id,
            type: 'hydrate',
            ok: false,
            error:
              hydErr instanceof Error
                ? hydErr.message
                : 'Failed to build CAD snap index.',
          });
        }
      }, workerPlan.hydrateDelayMs);
    } catch (err) {
      self.postMessage({
        id,
        type: 'paint',
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not parse AutoCAD DWG/DXF file.',
      });
    }
  }
};

