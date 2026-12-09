import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppLanguage,
  EngineLoadProgress,
  MeasurementUnit,
  Project,
  ProjectSourceType,
  UserPreferences,
} from './types/scalemeter';
import { TRANSLATIONS } from './i18n/translations';
import {
  DEFAULT_PREFERENCES,
  deleteProject,
  getPreferences,
  listProjectsWithStats,
  listShxFontFiles,
  ProjectSummary,
  renameProject,
  saveNewProject,
  savePreferences,
  saveProjectDwgSceneCache,
} from './utils/storage';
import { registerShxFontBuffer } from './utils/shxFontRegistry';
import { loadDocumentFromBlob, renderPageThumbnail } from './utils/pdfEngine';
import {
  hasRenderableDwgGeometry,
  prewarmDwgParser,
  subscribeDwgHydration,
} from './utils/dwgEngine';
import {
  computeAndroidDwgExecutionPlan,
  detectBrowserAndroidCadCapabilities,
} from './utils/androidCadEngine';
import { evictCachedLoadedDocument, setCachedLoadedDocument } from './utils/docMemoryCache';
import { detectBlueprintSourceType, isDxfBuffer } from './utils/fileDetection';
import { createSampleBlueprintProject } from './utils/sampleBlueprint';
import { ProjectsHub } from './components/ProjectsHub';
import { MeasurementCanvasWorkspace } from './components/MeasurementCanvasWorkspace';
import { useAndroidBackHandler } from './hooks/useAndroidBackButton';
import { subscribeIncomingBlueprintFiles } from './utils/incomingFileBridge';
import { getDwgSceneCacheMaxVerts } from './features/canvasViewport/viewportHelpers';

export default function App() {
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const activeProjectRef = useRef<Project | null>(null);
  activeProjectRef.current = activeProject;
  const [isLoading, setIsLoading] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<EngineLoadProgress | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const shortcutHandledRef = useRef(false);

  const language = preferences.language;
  const defaultUnit = preferences.defaultUnit;

  // Sync RTL / LTR and lang attribute on <html>
  useEffect(() => {
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = language;
  }, [language]);

  const refreshProjects = useCallback(async () => {
    const list = await listProjectsWithStats();
    setProjects(list);
  }, []);

  useEffect(() => {
    async function bootstrap() {
      setIsLoading(true);
      try {
        const [prefs, list, shxFiles] = await Promise.all([
          getPreferences(),
          listProjectsWithStats(),
          listShxFontFiles(),
        ]);
        for (const sf of shxFiles) {
          try {
            registerShxFontBuffer(sf.filename, sf.buffer);
          } catch {
            // Skip malformed cached SHX buffer
          }
        }
        setPreferences(prefs);
        setProjects(list);
        const androidPlan = computeAndroidDwgExecutionPlan(
          detectBrowserAndroidCadCapabilities()
        );
        if (androidPlan.eagerWasmPrewarm || list.some((p) => p.project.sourceType === 'DWG')) {
          setTimeout(() => {
            prewarmDwgParser();
          }, 350);
        }
      } finally {
        setIsLoading(false);
      }
    }
    bootstrap();
  }, []);

  const updatePreferences = useCallback((patch: Partial<UserPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      savePreferences(next).catch(() => {});
      return next;
    });
  }, []);

  const handleToggleLanguage = useCallback(() => {
    setPreferences((prev) => {
      const nextLang: AppLanguage = prev.language === 'ar' ? 'en' : 'ar';
      const next = { ...prev, language: nextLang };
      savePreferences(next).catch(() => {});
      return next;
    });
  }, []);

  const handleChangeDefaultUnit = useCallback(
    (unit: MeasurementUnit) => {
      updatePreferences({ defaultUnit: unit });
    },
    [updatePreferences]
  );

  const openProjectWorkspace = useCallback((project: Project) => {
    setActiveProject(project);
    try {
      if (window.history.state?.scalemeterView !== 'workspace') {
        window.history.pushState(
          { scalemeterView: 'workspace', projectId: project.id },
          ''
        );
      }
    } catch {
      // Ignore sandboxed history errors
    }
  }, []);

  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      if (activeProjectRef.current && e.state?.scalemeterView !== 'workspace') {
        setActiveProject(null);
        void refreshProjects();
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [refreshProjects]);

  const importBlueprintFile = useCallback(
    async (file: File, forcedType?: ProjectSourceType) => {
      setIsImporting(true);
      setImportError(null);
      setImportProgress({
        percent: 3,
        stage: 'DETECTING_FILE',
        metrics: { fileSizeBytes: file.size },
      });

      try {
        const headBuf = await file.slice(0, 4096).arrayBuffer();
        const detectedType = detectBlueprintSourceType(
          file,
          new Uint8Array(headBuf),
          forcedType
        );

        if (!detectedType) {
          throw new Error(TRANSLATIONS[language].importErrorBody);
        }

        const sourceType: ProjectSourceType = detectedType;
        const androidPlan = computeAndroidDwgExecutionPlan(
          detectBrowserAndroidCadCapabilities()
        );
        const isMobileProfile = androidPlan.isMobileProfile;
        const loadedDoc = await loadDocumentFromBlob(file, sourceType, file.name, {
          isMobileProfile,
          androidTier: androidPlan.tier,
          onProgress: (p) => {
            const scaledPct = Math.max(5, Math.min(88, 5 + Math.round((p.percent / 100) * 83)));
            setImportProgress({
              percent: scaledPct,
              stage: p.stage,
              metrics: {
                fileSizeBytes: file.size,
                ...p.metrics,
              },
            });
          },
        });

        setImportProgress((prev) => ({
          percent: 91,
          stage: 'RENDERING_PREVIEW',
          metrics: {
            fileSizeBytes: file.size,
            pageCount: loadedDoc.pageCount,
            ...prev?.metrics,
          },
        }));

        let thumbnailDataUrl = '';
        try {
          thumbnailDataUrl = await renderPageThumbnail(loadedDoc, 0, 480, {
            maxDrawBudget: androidPlan.lightweightThumbnailMaxSegments,
          });
        } catch {
          thumbnailDataUrl = '';
        }

        const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Blueprint';
        const now = Date.now();
        const resolvedMime =
          sourceType === 'DWG'
            ? isDxfBuffer(headBuf, file.name)
              ? 'application/dxf'
              : file.type || 'application/acad'
            : file.type ||
              (sourceType === 'PDF' ? 'application/pdf' : 'image/png');
        const project: Project = {
          id: `proj-${now}-${Math.random().toString(36).slice(2, 6)}`,
          title: cleanName,
          sourceType,
          mimeType: resolvedMime,
          pageCount: loadedDoc.pageCount,
          thumbnailDataUrl,
          createdAt: now,
          updatedAt: now,
        };

        setImportProgress((prev) => ({
          percent: 96,
          stage: 'SAVING_PROJECT',
          metrics: {
            fileSizeBytes: file.size,
            pageCount: loadedDoc.pageCount,
            ...prev?.metrics,
          },
        }));

        try {
          await saveNewProject(project, file, [], []);
        } catch (saveErr) {
          loadedDoc.cleanup();
          throw saveErr;
        }

        if (sourceType === 'DWG' && hasRenderableDwgGeometry(loadedDoc.dwgScene)) {
          // Persist GPU buffers + spatial snap vectors once post-paint hydration completes,
          // deferred and size-capped so mega-DWGs never stall UI opening or mobile storage.
          const maxCacheVerts = Math.min(
            getDwgSceneCacheMaxVerts(isMobileProfile),
            androidPlan.maxSceneCacheVerts
          );
          subscribeDwgHydration(loadedDoc.dwgScene, undefined, (hydratedScene) => {
            const totalVerts =
              (hydratedScene.gpuLineVertexCount ?? 0) +
              (hydratedScene.gpuFillVertexCount ?? 0);
            if (totalVerts <= maxCacheVerts) {
              setTimeout(() => {
                void saveProjectDwgSceneCache(project.id, hydratedScene);
              }, androidPlan.sceneCacheSaveDelayMs);
            }
          });
        }

        setImportProgress((prev) => ({
          percent: 100,
          stage: 'READY',
          metrics: {
            fileSizeBytes: file.size,
            pageCount: loadedDoc.pageCount,
            ...prev?.metrics,
          },
        }));

        setCachedLoadedDocument(project.id, loadedDoc);
        await refreshProjects();
        openProjectWorkspace(project);
      } catch (err) {
        setImportError(
          err instanceof Error ? err.message : TRANSLATIONS[language].importErrorBody
        );
      } finally {
        setIsImporting(false);
        setImportProgress(null);
      }
    },
    [language, openProjectWorkspace, refreshProjects]
  );

  const importBlueprintFileRef = useRef(importBlueprintFile);
  importBlueprintFileRef.current = importBlueprintFile;

  useEffect(() => {
    return subscribeIncomingBlueprintFiles((file) => {
      return importBlueprintFileRef.current(file);
    });
  }, []);

  const handleImportFiles = useCallback(
    async (files: FileList, forcedType?: ProjectSourceType) => {
      const file = files[0];
      if (!file) return;
      await importBlueprintFile(file, forcedType);
    },
    [importBlueprintFile]
  );

  const handleLoadSample = useCallback(async () => {
    setIsImporting(true);
    setImportError(null);
    setImportProgress({ percent: 35, stage: 'SAVING_PROJECT' });
    try {
      const { project, blob, calibrations, measurements } =
        await createSampleBlueprintProject(language);
      await saveNewProject(project, blob, calibrations, measurements);
      setImportProgress({ percent: 100, stage: 'READY', metrics: { pageCount: project.pageCount } });
      await refreshProjects();
      openProjectWorkspace(project);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : TRANSLATIONS[language].importErrorBody
      );
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  }, [language, openProjectWorkspace, refreshProjects]);

  const handleRenameProject = useCallback(
    async (projectId: string, newTitle: string) => {
      await renameProject(projectId, newTitle);
      await refreshProjects();
    },
    [refreshProjects]
  );

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      evictCachedLoadedDocument(projectId);
      await deleteProject(projectId);
      await refreshProjects();
    },
    [refreshProjects]
  );

  const handleBackFromWorkspace = useCallback(async () => {
    try {
      if (window.history.state?.scalemeterView === 'workspace') {
        window.history.back();
        return;
      }
    } catch {
      // Fall through to direct state reset
    }
    setActiveProject(null);
    await refreshProjects();
  }, [refreshProjects]);

  useAndroidBackHandler(
    activeProject !== null,
    () => {
      void handleBackFromWorkspace();
    },
    0
  );

  useEffect(() => {
    if (isLoading || shortcutHandledRef.current || activeProjectRef.current) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('shortcut') === 'sample') {
      shortcutHandledRef.current = true;
      try {
        params.delete('shortcut');
        const nextUrl =
          window.location.pathname +
          (params.toString() ? `?${params.toString()}` : '') +
          window.location.hash;
        window.history.replaceState(window.history.state, '', nextUrl);
      } catch {
        // Ignore sandboxed history errors
      }
      void handleLoadSample();
    }
  }, [handleLoadSample, isLoading]);

  if (activeProject) {
    return (
      <MeasurementCanvasWorkspace
        project={activeProject}
        language={language}
        displayUnit={defaultUnit}
        preferences={preferences}
        onUpdatePreferences={updatePreferences}
        onChangeUnit={handleChangeDefaultUnit}
        onToggleLanguage={handleToggleLanguage}
        onBack={handleBackFromWorkspace}
      />
    );
  }

  return (
    <ProjectsHub
      language={language}
      defaultUnit={defaultUnit}
      projects={projects}
      isLoading={isLoading}
      isImporting={isImporting}
      importProgress={importProgress}
      importError={importError}
      onDismissImportError={() => setImportError(null)}
      onToggleLanguage={handleToggleLanguage}
      onChangeDefaultUnit={handleChangeDefaultUnit}
      onImportFiles={handleImportFiles}
      onLoadSample={handleLoadSample}
      onOpenProject={openProjectWorkspace}
      onRenameProject={handleRenameProject}
      onDeleteProject={handleDeleteProject}
    />
  );
}
