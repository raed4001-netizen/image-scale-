import { openDB, DBSchema, IDBPDatabase } from 'idb';
import {
  MeasurementItem,
  PageCalibration,
  Project,
  UserPreferences,
} from '../types/scalemeter';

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
}

const DB_NAME = 'scalemeter-local-db';
const DB_VERSION = 1;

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
    ['projects', 'files', 'calibrations', 'measurements'],
    'readwrite'
  );
  await tx.objectStore('projects').delete(projectId);
  await tx.objectStore('files').delete(projectId);
  for (const c of calList) {
    await tx.objectStore('calibrations').delete(c.id);
  }
  for (const m of measList) {
    await tx.objectStore('measurements').delete(m.id);
  }
  await tx.done;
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
