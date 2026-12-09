import { openDB, DBSchema, IDBPDatabase } from 'idb';
import {
  CadDetectedShape,
  CadGpuBlockInstances,
  CadGpuBlockTemplate,
  CadLayerInfo,
  CadLayoutMeta,
  CadStyleFontInfo,
  EngineLoadProgress,
  MeasurementItem,
  NormalizedRect,
  PageCalibration,
  Project,
  ProjectLayerRolesMap,
  UserPreferences,
} from '../types/scalemeter';
import type { DwgScene } from './dwgEngine';
import {
  computeAndroidDwgExecutionPlan,
  detectBrowserAndroidCadCapabilities,
  yieldToMainFrame,
} from './androidCadEngine';
import { computeNormalizedFocusBounds } from './cadGeometry';
import { SpatialGridIndex } from './spatialIndex';
import {
  DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
  DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
  clampCommonAngleThresholdDeg,
} from './snapEngine';

const SCENE_CACHE_SCHEMA_VERSION = 6;

export interface CachedBlockInstancesPayload {
  templates: CadGpuBlockTemplate[];
  templateLineCoords: ArrayBuffer;
  templateLineColors: ArrayBuffer;
  templateLineDashes?: ArrayBuffer;
  templateFillCoords: ArrayBuffer;
  templateFillColors: ArrayBuffer;
  instanceMatrices: ArrayBuffer;
  instanceTemplateIdx: ArrayBuffer;
  instanceLayerIdx: ArrayBuffer;
  instanceColors: ArrayBuffer;
  instanceCount: number;
}

export interface CachedSceneDataPayload {
  bounds: DwgScene['bounds'];
  paddedBounds: DwgScene['paddedBounds'];
  focusNormBounds?: NormalizedRect | null;
  aspectRatio: number;
  insUnitsCode: number;
  cadAutoScale: DwgScene['cadAutoScale'];
  textHints: DwgScene['textHints'];
  texts: NonNullable<DwgScene['texts']>;
  layers?: CadLayerInfo[];
  layouts?: CadLayoutMeta[];
  activeLayoutIndex?: number;
  cadStyles?: CadStyleFontInfo[];
  vectorShapes?: CadDetectedShape[];
  vectorSegments: DwgScene['vectorSegments'];
  curvePrimitives?: DwgScene['curvePrimitives'];
  intersections: DwgScene['intersections'];
  gpuLineVertexCount: number;
  gpuFillVertexCount: number;
  gpuLineCoords: ArrayBuffer;
  gpuLineColors: ArrayBuffer;
  gpuLineLayers?: ArrayBuffer;
  gpuLineDashes?: ArrayBuffer;
  gpuFillCoords: ArrayBuffer;
  gpuFillColors: ArrayBuffer;
  gpuFillLayers?: ArrayBuffer;
  blockInstances?: CachedBlockInstancesPayload;
}

export interface CachedDwgSceneRecord extends CachedSceneDataPayload {
  projectId: string;
  schemaVersion: number;
  savedAt: number;
  secondaryLayouts?: Record<number, CachedSceneDataPayload>;
}

export interface StoredShxFontRecord {
  key: string;
  filename: string;
  buffer: ArrayBuffer;
  savedAt: number;
}

interface ScaleMeterDB extends DBSchema {
  projects: {
    key: string;
    value: Project;
    indexes: { 'by-updated': number };
  };
  files: {
    key: string;
    value: { projectId: string; blob: Blob };
  };
  calibrations: {
    key: string; // `${projectId}:${pageIndex}`
    value: PageCalibration;
    indexes: { 'by-project': string };
  };
  measurements: {
    key: string;
    value: MeasurementItem;
    indexes: { 'by-project': string };
  };
  preferences: {
    key: string;
    value: UserPreferences;
  };
  sceneCache: {
    key: string;
    value: CachedDwgSceneRecord;
  };
  shxFonts: {
    key: string;
    value: StoredShxFontRecord;
  };
}

const DB_NAME = 'scalemeter-local-db';
const DB_VERSION = 3;

let dbPromise: Promise<IDBPDatabase<ScaleMeterDB>> | null = null;

function getDb(): Promise<IDBPDatabase<ScaleMeterDB>> {
  if (!dbPromise) {
    dbPromise = openDB<ScaleMeterDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          const store = db.createObjectStore('projects', { keyPath: 'id' });
          store.createIndex('by-updated', 'updatedAt');
        }
        if (!db.objectStoreNames.contains('files')) {
          db.createObjectStore('files', { keyPath: 'projectId' });
        }
        if (!db.objectStoreNames.contains('calibrations')) {
          const calStore = db.createObjectStore('calibrations', { keyPath: 'id' });
          calStore.createIndex('by-project', 'projectId');
        }
        if (!db.objectStoreNames.contains('measurements')) {
          const measStore = db.createObjectStore('measurements', { keyPath: 'id' });
          measStore.createIndex('by-project', 'projectId');
        }
        if (!db.objectStoreNames.contains('preferences')) {
          db.createObjectStore('preferences');
        }
        if (!db.objectStoreNames.contains('sceneCache')) {
          db.createObjectStore('sceneCache', { keyPath: 'projectId' });
        }
        if (!db.objectStoreNames.contains('shxFonts')) {
          db.createObjectStore('shxFonts', { keyPath: 'key' });
        }
      },
    });
  }
  return dbPromise;
}

export async function saveShxFontFile(
  key: string,
  filename: string,
  buffer: ArrayBuffer
): Promise<void> {
  const db = await getDb();
  await db.put('shxFonts', { key, filename, buffer, savedAt: Date.now() });
}

export async function listShxFontFiles(): Promise<StoredShxFontRecord[]> {
  try {
    const db = await getDb();
    return await db.getAll('shxFonts');
  } catch {
    return [];
  }
}

export async function deleteShxFontFile(key: string): Promise<void> {
  const db = await getDb();
  await db.delete('shxFonts', key);
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  language: 'ar',
  defaultUnit: 'cm',
  snapEnabled: true,
  orthoEnabled: false,
  commonAngleSnapEnabled: true,
  angleSnapThreshold45Deg: DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG,
  angleSnapThreshold90Deg: DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG,
  chainMode: false,
  showSegmentLengths: true,
  hoverMeasureEnabled: true,
  preferredStrokeColor: '#00E5FF',
  preferredStrokeWidth: 2.2,
  lastReferenceLength: 1,
  lastReferenceUnit: 'm',
  applyScaleToAllPages: true,
  showMeasurementLabels: true,
  measurementLabelSize: 'NORMAL',
  highlightLayerShapes: true,
};

export async function getPreferences(): Promise<UserPreferences> {
  const db = await getDb();
  const prefs = await db.get('preferences', 'user-prefs');
  const merged = { ...DEFAULT_PREFERENCES, ...(prefs ?? {}) };
  return {
    ...merged,
    angleSnapThreshold45Deg: clampCommonAngleThresholdDeg(
      merged.angleSnapThreshold45Deg,
      DEFAULT_COMMON_ANGLE_THRESHOLD_45_DEG
    ),
    angleSnapThreshold90Deg: clampCommonAngleThresholdDeg(
      merged.angleSnapThreshold90Deg,
      DEFAULT_COMMON_ANGLE_THRESHOLD_90_DEG
    ),
  };
}

export async function savePreferences(prefs: UserPreferences): Promise<void> {
  const db = await getDb();
  await db.put('preferences', prefs, 'user-prefs');
}

export interface ProjectSummary {
  project: Project;
  calibrationCount: number;
  measurementCount: number;
}

export async function listProjectsWithStats(): Promise<ProjectSummary[]> {
  const db = await getDb();
  const projects = await db.getAll('projects');
  projects.sort((a, b) => b.updatedAt - a.updatedAt);

  const allCalibrations = await db.getAll('calibrations');
  const allMeasurements = await db.getAll('measurements');

  const calMap = new Map<string, number>();
  for (const c of allCalibrations) {
    calMap.set(c.projectId, (calMap.get(c.projectId) ?? 0) + 1);
  }

  const measMap = new Map<string, number>();
  for (const m of allMeasurements) {
    measMap.set(m.projectId, (measMap.get(m.projectId) ?? 0) + 1);
  }

  return projects.map((project) => ({
    project,
    calibrationCount: calMap.get(project.id) ?? 0,
    measurementCount: measMap.get(project.id) ?? 0,
  }));
}

export async function saveNewProject(
  project: Project,
  fileBlob: Blob,
  initialCalibrations: PageCalibration[] = [],
  initialMeasurements: MeasurementItem[] = []
): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(
    ['projects', 'files', 'calibrations', 'measurements'],
    'readwrite'
  );
  await tx.objectStore('projects').put(project);
  await tx.objectStore('files').put({ projectId: project.id, blob: fileBlob });
  for (const cal of initialCalibrations) {
    await tx.objectStore('calibrations').put(cal);
  }
  for (const meas of initialMeasurements) {
    await tx.objectStore('measurements').put(meas);
  }
  await tx.done;
}

export async function getProjectFileBlob(projectId: string): Promise<Blob | undefined> {
  const db = await getDb();
  const entry = await db.get('files', projectId);
  return entry?.blob;
}

export async function getProjectData(projectId: string): Promise<{
  project: Project | undefined;
  calibrations: Record<number, PageCalibration>;
  measurements: MeasurementItem[];
}> {
  const db = await getDb();
  const project = await db.get('projects', projectId);
  const calList = await db.getAllFromIndex('calibrations', 'by-project', projectId);
  const measList = await db.getAllFromIndex('measurements', 'by-project', projectId);

  const calibrations: Record<number, PageCalibration> = {};
  for (const c of calList) {
    calibrations[c.pageIndex] = c;
  }

  measList.sort((a, b) => a.createdAt - b.createdAt);
  return { project, calibrations, measurements: measList };
}

export async function renameProject(projectId: string, title: string): Promise<void> {
  const db = await getDb();
  const existing = await db.get('projects', projectId);
  if (!existing) return;
  existing.title = title;
  existing.updatedAt = Date.now();
  await db.put('projects', existing);
}

export async function updateProjectLayerRoles(
  projectId: string,
  layerRoles: ProjectLayerRolesMap
): Promise<void> {
  const db = await getDb();
  const existing = await db.get('projects', projectId);
  if (!existing) return;
  existing.layerRoles = { ...layerRoles };
  existing.updatedAt = Date.now();
  await db.put('projects', existing);
}

export async function deleteProject(projectId: string): Promise<void> {
  const db = await getDb();
  const calList = await db.getAllFromIndex('calibrations', 'by-project', projectId);
  const measList = await db.getAllFromIndex('measurements', 'by-project', projectId);

  const tx = db.transaction(
    ['projects', 'files', 'calibrations', 'measurements', 'sceneCache'],
    'readwrite'
  );
  await tx.objectStore('projects').delete(projectId);
  await tx.objectStore('files').delete(projectId);
  await tx.objectStore('sceneCache').delete(projectId);
  for (const c of calList) {
    await tx.objectStore('calibrations').delete(c.id);
  }
  for (const m of measList) {
    await tx.objectStore('measurements').delete(m.id);
  }
  await tx.done;
}

function sliceTypedArrayBuffer(view: ArrayBufferView): ArrayBuffer {
  const buf = view.buffer;
  if (buf instanceof ArrayBuffer) {
    return buf.slice(view.byteOffset, view.byteOffset + view.byteLength);
  }
  const copy = new Uint8Array(view.byteLength);
  copy.set(new Uint8Array(buf, view.byteOffset, view.byteLength));
  return copy.buffer;
}

function serializeScenePayload(scene: DwgScene): CachedSceneDataPayload {
  let blockInstances: CachedBlockInstancesPayload | undefined;
  if (scene.blockInstances && scene.blockInstances.instanceCount > 0) {
    const b = scene.blockInstances;
    blockInstances = {
      templates: b.templates,
      templateLineCoords: sliceTypedArrayBuffer(b.templateLineCoords),
      templateLineColors: sliceTypedArrayBuffer(b.templateLineColors),
      templateLineDashes: b.templateLineDashes
        ? sliceTypedArrayBuffer(b.templateLineDashes)
        : undefined,
      templateFillCoords: sliceTypedArrayBuffer(b.templateFillCoords),
      templateFillColors: sliceTypedArrayBuffer(b.templateFillColors),
      instanceMatrices: sliceTypedArrayBuffer(b.instanceMatrices),
      instanceTemplateIdx: sliceTypedArrayBuffer(b.instanceTemplateIdx),
      instanceLayerIdx: sliceTypedArrayBuffer(b.instanceLayerIdx),
      instanceColors: sliceTypedArrayBuffer(b.instanceColors),
      instanceCount: b.instanceCount,
    };
  }
  return {
    bounds: scene.bounds,
    paddedBounds: scene.paddedBounds,
    focusNormBounds: scene.focusNormBounds ?? null,
    aspectRatio: scene.aspectRatio,
    insUnitsCode: scene.insUnitsCode,
    cadAutoScale: scene.cadAutoScale,
    textHints: scene.textHints,
    texts: scene.texts ?? [],
    layers: scene.layers ?? [],
    layouts: scene.layouts,
    activeLayoutIndex: scene.activeLayoutIndex,
    cadStyles: scene.cadStyles,
    vectorShapes: scene.vectorShapes ?? [],
    vectorSegments: scene.vectorSegments,
    curvePrimitives: scene.curvePrimitives ?? [],
    intersections: scene.intersections,
    gpuLineVertexCount: scene.gpuLineVertexCount,
    gpuFillVertexCount: scene.gpuFillVertexCount,
    gpuLineCoords: sliceTypedArrayBuffer(scene.gpuLineCoords),
    gpuLineColors: sliceTypedArrayBuffer(scene.gpuLineColors),
    gpuLineLayers: scene.gpuLineLayers ? sliceTypedArrayBuffer(scene.gpuLineLayers) : undefined,
    gpuLineDashes: scene.gpuLineDashes ? sliceTypedArrayBuffer(scene.gpuLineDashes) : undefined,
    gpuFillCoords: sliceTypedArrayBuffer(scene.gpuFillCoords),
    gpuFillColors: sliceTypedArrayBuffer(scene.gpuFillColors),
    gpuFillLayers: scene.gpuFillLayers ? sliceTypedArrayBuffer(scene.gpuFillLayers) : undefined,
    blockInstances,
  };
}

function restoreScenePayload(rec: CachedSceneDataPayload): DwgScene {
  const gpuLineCoords = new Float32Array(rec.gpuLineCoords);
  const gpuLineColors = new Uint8Array(rec.gpuLineColors);
  const gpuLineLayers = rec.gpuLineLayers ? new Uint16Array(rec.gpuLineLayers) : undefined;
  const gpuLineDashes = rec.gpuLineDashes ? new Float32Array(rec.gpuLineDashes) : undefined;
  const gpuFillCoords = new Float32Array(rec.gpuFillCoords);
  const gpuFillColors = new Uint8Array(rec.gpuFillColors);
  const gpuFillLayers = rec.gpuFillLayers ? new Uint16Array(rec.gpuFillLayers) : undefined;
  let blockInstances: CadGpuBlockInstances | undefined;
  if (rec.blockInstances && rec.blockInstances.instanceCount > 0) {
    const b = rec.blockInstances;
    blockInstances = {
      templates: b.templates,
      templateLineCoords: new Float32Array(b.templateLineCoords),
      templateLineColors: new Uint8Array(b.templateLineColors),
      templateLineDashes: b.templateLineDashes ? new Float32Array(b.templateLineDashes) : undefined,
      templateFillCoords: new Float32Array(b.templateFillCoords),
      templateFillColors: new Uint8Array(b.templateFillColors),
      instanceMatrices: new Float32Array(b.instanceMatrices),
      instanceTemplateIdx: new Uint16Array(b.instanceTemplateIdx),
      instanceLayerIdx: new Uint16Array(b.instanceLayerIdx),
      instanceColors: new Uint8Array(b.instanceColors),
      instanceCount: b.instanceCount,
    };
  }

  const androidPlan = computeAndroidDwgExecutionPlan(detectBrowserAndroidCadCapabilities());
  const spatialIndex = new SpatialGridIndex(rec.vectorSegments, rec.intersections, {
    gridSize: androidPlan.spatialGridSize,
  });

  let focusNormBounds = rec.focusNormBounds;
  if (focusNormBounds === undefined) {
    const pb = rec.paddedBounds;
    const invW = 1 / Math.max(1e-9, pb.width);
    const invH = 1 / Math.max(1e-9, pb.height);
    const normTexts = rec.texts.map((rt) => ({
      x: Math.max(0, Math.min(1, (rt.x - pb.minX) * invW)),
      y: Math.max(0, Math.min(1, (pb.maxY - rt.y) * invH)),
    }));
    focusNormBounds = computeNormalizedFocusBounds(
      gpuLineCoords,
      rec.gpuLineVertexCount,
      gpuFillCoords,
      rec.gpuFillVertexCount,
      normTexts
    );
  }

  return {
    primitives: [],
    texts: rec.texts,
    layers: rec.layers,
    layouts: rec.layouts,
    activeLayoutIndex: rec.activeLayoutIndex,
    cadStyles: rec.cadStyles,
    vectorShapes: rec.vectorShapes,
    bounds: rec.bounds,
    paddedBounds: rec.paddedBounds,
    focusNormBounds,
    aspectRatio: rec.aspectRatio,
    insUnitsCode: rec.insUnitsCode,
    cadAutoScale: rec.cadAutoScale,
    textHints: rec.textHints,
    vectorSegments: rec.vectorSegments,
    curvePrimitives: rec.curvePrimitives ?? [],
    intersections: rec.intersections,
    spatialIndex,
    gpuLineCoords,
    gpuLineColors,
    gpuLineLayers,
    gpuLineDashes,
    gpuLineVertexCount: rec.gpuLineVertexCount,
    gpuFillCoords,
    gpuFillColors,
    gpuFillLayers,
    gpuFillVertexCount: rec.gpuFillVertexCount,
    blockInstances,
    cadReady: true,
  };
}

export async function saveProjectDwgSceneCache(
  projectId: string,
  scene: DwgScene
): Promise<void> {
  try {
    const db = await getDb();
    let secondaryLayouts: Record<number, CachedSceneDataPayload> | undefined;
    if (scene.secondaryLayouts) {
      secondaryLayouts = {};
      for (const [k, sec] of Object.entries(scene.secondaryLayouts)) {
        secondaryLayouts[Number(k)] = serializeScenePayload(sec);
      }
    }
    const record: CachedDwgSceneRecord = {
      projectId,
      schemaVersion: SCENE_CACHE_SCHEMA_VERSION,
      savedAt: Date.now(),
      ...serializeScenePayload(scene),
      secondaryLayouts,
    };
    await db.put('sceneCache', record);
  } catch {
    // Cache persistence is strictly best-effort (never fail import on storage quota issues)
  }
}

export async function getProjectDwgSceneCache(
  projectId: string,
  onProgress?: (p: EngineLoadProgress) => void
): Promise<DwgScene | null> {
  try {
    const db = await getDb();
    const rec = await db.get('sceneCache', projectId);
    if (!rec || rec.schemaVersion !== SCENE_CACHE_SCHEMA_VERSION) {
      return null;
    }

    onProgress?.({
      percent: 48,
      stage: 'RESTORING_SCENE_CACHE',
      metrics: {
        textCount: rec.texts.length,
        gpuVertexCount: rec.gpuLineVertexCount + rec.gpuFillVertexCount,
        snapSegmentCount: rec.vectorSegments.length,
      },
    });

    onProgress?.({
      percent: 82,
      stage: 'INDEXING_SPATIAL_GRID',
      metrics: {
        textCount: rec.texts.length,
        gpuVertexCount: rec.gpuLineVertexCount + rec.gpuFillVertexCount,
        snapSegmentCount: rec.vectorSegments.length,
        intersectionCount: rec.intersections.length,
      },
    });

    const androidPlan = computeAndroidDwgExecutionPlan(detectBrowserAndroidCadCapabilities());
    if (androidPlan.isMobileProfile && rec.vectorSegments.length >= 10_000) {
      await yieldToMainFrame();
    }

    const rootScene = restoreScenePayload(rec);
    if (rec.secondaryLayouts) {
      const restoredSec: Record<number, DwgScene> = {};
      for (const [k, subRec] of Object.entries(rec.secondaryLayouts)) {
        if (androidPlan.isMobileProfile) {
          await yieldToMainFrame();
        }
        restoredSec[Number(k)] = restoreScenePayload(subRec);
      }
      rootScene.secondaryLayouts = restoredSec;
    }

    onProgress?.({
      percent: 100,
      stage: 'READY',
      metrics: {
        textCount: rec.texts.length,
        gpuVertexCount: rec.gpuLineVertexCount + rec.gpuFillVertexCount,
        snapSegmentCount: rec.vectorSegments.length,
        intersectionCount: rec.intersections.length,
      },
    });

    return rootScene;
  } catch {
    return null;
  }
}

export async function saveWorkspaceState(
  projectId: string,
  calibrations: Record<number, PageCalibration | undefined>,
  measurements: MeasurementItem[]
): Promise<void> {
  const db = await getDb();
  const existingCals = await db.getAllFromIndex('calibrations', 'by-project', projectId);
  const existingMeas = await db.getAllFromIndex('measurements', 'by-project', projectId);

  const tx = db.transaction(['projects', 'calibrations', 'measurements'], 'readwrite');
  const calStore = tx.objectStore('calibrations');
  const measStore = tx.objectStore('measurements');

  for (const old of existingCals) {
    await calStore.delete(old.id);
  }
  for (const cal of Object.values(calibrations)) {
    if (cal) {
      await calStore.put(cal);
    }
  }

  for (const old of existingMeas) {
    await measStore.delete(old.id);
  }
  for (const m of measurements) {
    await measStore.put(m);
  }

  const project = await tx.objectStore('projects').get(projectId);
  if (project) {
    project.updatedAt = Date.now();
    await tx.objectStore('projects').put(project);
  }

  await tx.done;
}
