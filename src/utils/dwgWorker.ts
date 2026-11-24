import { EngineLoadProgress } from '../types/scalemeter';
import { executeDwgPipelineWithProgress, getLibreDwgInstance } from './dwgEngine';

type WorkerRequest =
  | { type: 'prewarm'; wasmBasePath: string }
  | {
      type: 'parse';
      id: number;
      buffer: ArrayBuffer;
      filename?: string;
      wasmBasePath: string;
    };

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
    try {
      const postProgress = (progress: EngineLoadProgress) => {
        self.postMessage({ id, type: 'progress', progress });
      };

      const scene = await executeDwgPipelineWithProgress(buffer, filename, wasmBasePath, {
        skipSpatialIndex: true,
        onProgress: postProgress,
      });

      const payload = {
        primitives: scene.primitives,
        texts: scene.texts,
        bounds: scene.bounds,
        paddedBounds: scene.paddedBounds,
        aspectRatio: scene.aspectRatio,
        insUnitsCode: scene.insUnitsCode,
        cadAutoScale: scene.cadAutoScale,
        textHints: scene.textHints,
        vectorSegments: scene.vectorSegments,
        intersections: scene.intersections,
        gpuLineCoords: scene.gpuLineCoords,
        gpuLineColors: scene.gpuLineColors,
        gpuLineVertexCount: scene.gpuLineVertexCount,
        gpuFillCoords: scene.gpuFillCoords,
        gpuFillColors: scene.gpuFillColors,
        gpuFillVertexCount: scene.gpuFillVertexCount,
      };

      const transferables: Transferable[] = [];
      if (scene.gpuLineCoords.buffer.byteLength > 0) {
        transferables.push(scene.gpuLineCoords.buffer);
      }
      if (scene.gpuLineColors.buffer.byteLength > 0) {
        transferables.push(scene.gpuLineColors.buffer);
      }
      if (scene.gpuFillCoords.buffer.byteLength > 0) {
        transferables.push(scene.gpuFillCoords.buffer);
      }
      if (scene.gpuFillColors.buffer.byteLength > 0) {
        transferables.push(scene.gpuFillColors.buffer);
      }

      (self as unknown as { postMessage: (m: unknown, t: Transferable[]) => void }).postMessage(
        { id, type: 'result', ok: true, payload },
        transferables
      );
    } catch (err) {
      self.postMessage({
        id,
        type: 'result',
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Could not parse AutoCAD DWG/DXF file.',
      });
    }
  }
};
