import { openDB, DBSchema, IDBPDatabase } from 'idb';
import {
  EngineLoadProgress,
  MeasurementItem,
  PageCalibration,
  Project,
  UserPreferences,
} from '../types/scalemeter';
import type { DwgScene } from './dwgEngine';
import { SpatialGridIndex } from './spatialIndex';

const SCENE_CACHE_SCHEMA_VERSION = 2;

export interface CachedDwgSceneRecord {
  projectId: string;
  schemaVersion: number;
  savedAt: number;
  bounds: DwgScene['bounds'];
  paddedBounds: DwgScene['paddedBounds'];
  aspectRatio: number;
  insUnitsCode: number;
  cadAutoScale: DwgScene['cadAutoScale'];
  textHints: DwgScene['textHints'];
  texts: NonNullable<DwgScene['texts']>;
  vectorSegments: DwgScene['vectorSegments'];
  intersections: DwgScene['intersections'];
  gpuLineVertexCount: number;
  gpuFillVertexCount: number;
  gpuLineCoords: ArrayBuffer;
  gpuLineColors: ArrayBuffer;
  gpuFillCoords: ArrayBuffer;
  gpuFillColors: ArrayBuffer;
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
}

const DB_NAME = 'scalemeter-local-db';
const DB_VERSION = 2;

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
      },
    });
  }
  return dbPromise;
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  language: 'ar',
  defaultUnit: 'cm',
  snapEnabled: true,
  orthoEnabled: false,
  chainMode: false,
  showSegmentLengths: true,
  hoverMeasureEnabled: true,
  preferredStrokeColor: '#00E5FF',
  preferredStrokeWidth: 2.2,
  lastReferenceLength: 1,
  lastReferenceUnit: 'm',
  applyScaleToAllPages: true,
};

export async function getPreferences(): Promise<UserPreferences> {
  const db = await getDb();
  const prefs = await db.get('preferences', 'user-prefs');
  return { ...DEFAULT_PREFERENCES, ...(prefs ?? {}) };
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

export async function saveProjectDwgSceneCache(
  projectId: string,
  scene: DwgScene
): Promise<void> {
  try {
    const db = await getDb();
    const record: CachedDwgSceneRecord = {
      projectId,
      schemaVersion: SCENE_CACHE_SCHEMA_VERSION,
      savedAt: Date.now(),
      bounds: scene.bounds,
      paddedBounds: scene.paddedBounds,
      aspectRatio: scene.aspectRatio,
      insUnitsCode: scene.insUnitsCode,
      cadAutoScale: scene.cadAutoScale,
      textHints: scene.textHints,
      texts: scene.texts ?? [],
      vectorSegments: scene.vectorSegments,
      intersections: scene.intersections,
      gpuLineVertexCount: scene.gpuLineVertexCount,
      gpuFillVertexCount: scene.gpuFillVertexCount,
      gpuLineCoords: sliceTypedArrayBuffer(scene.gpuLineCoords),
      gpuLineColors: sliceTypedArrayBuffer(scene.gpuLineColors),
      gpuFillCoords: sliceTypedArrayBuffer(scene.gpuFillCoords),
      gpuFillColors: sliceTypedArrayBuffer(scene.gpuFillColors),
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

    const gpuLineCoords = new Float32Array(rec.gpuLineCoords);
    const gpuLineColors = new Uint8Array(rec.gpuLineColors);
    const gpuFillCoords = new Float32Array(rec.gpuFillCoords);
    const gpuFillColors = new Uint8Array(rec.gpuFillColors);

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

    const spatialIndex = new SpatialGridIndex(rec.vectorSegments, rec.intersections, {
      gridSize: 64,
    });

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

    return {
      primitives: [],
      texts: rec.texts,
      bounds: rec.bounds,
      paddedBounds: rec.paddedBounds,
      aspectRatio: rec.aspectRatio,
      insUnitsCode: rec.insUnitsCode,
      cadAutoScale: rec.cadAutoScale,
      textHints: rec.textHints,
      vectorSegments: rec.vectorSegments,
      intersections: rec.intersections,
      spatialIndex,
      gpuLineCoords,
      gpuLineColors,
      gpuLineVertexCount: rec.gpuLineVertexCount,
      gpuFillCoords,
      gpuFillColors,
      gpuFillVertexCount: rec.gpuFillVertexCount,
    };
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
