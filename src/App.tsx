import { useCallback, useEffect, useState } from 'react';
import {
  AppLanguage,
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
  ProjectSummary,
  renameProject,
  saveNewProject,
  savePreferences,
} from './utils/storage';
import { generateThumbnailFromBlob } from './utils/pdfEngine';
import { detectBlueprintSourceType } from './utils/fileDetection';
import { createSampleBlueprintProject } from './utils/sampleBlueprint';
import { ProjectsHub } from './components/ProjectsHub';
import { MeasurementCanvasWorkspace } from './components/MeasurementCanvasWorkspace';

export default function App() {
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [activeProject, setActiveProject] = useState<Project | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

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
        const [prefs, list] = await Promise.all([
          getPreferences(),
          listProjectsWithStats(),
        ]);
        setPreferences(prefs);
        setProjects(list);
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

  const handleImportFiles = useCallback(
    async (files: FileList, forcedType?: ProjectSourceType) => {
      const file = files[0];
      if (!file) return;
      setIsImporting(true);
      setImportError(null);

      try {
        const headBuf = await file.slice(0, 512).arrayBuffer();
        const detectedType = detectBlueprintSourceType(
          file,
          new Uint8Array(headBuf),
          forcedType
        );

        if (!detectedType) {
          throw new Error(TRANSLATIONS[language].importErrorBody);
        }

        const sourceType: ProjectSourceType = detectedType;
        const { pageCount, thumbnailDataUrl } = await generateThumbnailFromBlob(
          file,
          sourceType,
          file.name
        );

        const cleanName = file.name.replace(/\.[^/.]+$/, '') || 'Blueprint';
        const lowerName = file.name.toLowerCase();
        const now = Date.now();
        const project: Project = {
          id: `proj-${now}-${Math.random().toString(36).slice(2, 6)}`,
          title: cleanName,
          sourceType,
          mimeType:
            file.type ||
            (sourceType === 'DWG'
              ? lowerName.endsWith('.dxf')
                ? 'application/dxf'
                : 'application/acad'
              : sourceType === 'PDF'
                ? 'application/pdf'
                : 'image/png'),
          pageCount,
          thumbnailDataUrl,
          createdAt: now,
          updatedAt: now,
        };

        await saveNewProject(project, file, [], []);
        await refreshProjects();
        setActiveProject(project);
      } catch (err) {
        setImportError(
          err instanceof Error ? err.message : TRANSLATIONS[language].importErrorBody
        );
      } finally {
        setIsImporting(false);
      }
    },
    [language, refreshProjects]
  );

  const handleLoadSample = useCallback(async () => {
    setIsImporting(true);
    setImportError(null);
    try {
      const { project, blob, calibrations, measurements } =
        await createSampleBlueprintProject(language);
      await saveNewProject(project, blob, calibrations, measurements);
      await refreshProjects();
      setActiveProject(project);
    } catch (err) {
      setImportError(
        err instanceof Error ? err.message : TRANSLATIONS[language].importErrorBody
      );
    } finally {
      setIsImporting(false);
    }
  }, [language, refreshProjects]);

  const handleRenameProject = useCallback(
    async (projectId: string, newTitle: string) => {
      await renameProject(projectId, newTitle);
      await refreshProjects();
    },
    [refreshProjects]
  );

  const handleDeleteProject = useCallback(
    async (projectId: string) => {
      await deleteProject(projectId);
      await refreshProjects();
    },
    [refreshProjects]
  );

  const handleBackFromWorkspace = useCallback(async () => {
    setActiveProject(null);
    await refreshProjects();
  }, [refreshProjects]);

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
      importError={importError}
      onDismissImportError={() => setImportError(null)}
      onToggleLanguage={handleToggleLanguage}
      onChangeDefaultUnit={handleChangeDefaultUnit}
      onImportFiles={handleImportFiles}
      onLoadSample={handleLoadSample}
      onOpenProject={setActiveProject}
      onRenameProject={handleRenameProject}
      onDeleteProject={handleDeleteProject}
    />
  );
}
