import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  DraftingCompass,
  FileText,
  FolderOpen,
  Globe,
  Image as ImageIcon,
  Layers,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import { AppLanguage, EngineLoadProgress, MeasurementUnit, Project, ProjectSourceType } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { ProjectSummary } from '../utils/storage';
import { prewarmDwgParser } from '../utils/dwgEngine';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { EngineProgressCard } from './EngineProgressCard';
import { PWAInstallButton } from './PWAInstallButton';

interface ProjectsHubProps {
  language: AppLanguage;
  defaultUnit: MeasurementUnit;
  projects: ProjectSummary[];
  isLoading: boolean;
  isImporting: boolean;
  importProgress?: EngineLoadProgress | null;
  importError: string | null;
  onDismissImportError: () => void;
  onToggleLanguage: () => void;
  onChangeDefaultUnit: (unit: MeasurementUnit) => void;
  onImportFiles: (files: FileList, forcedType?: ProjectSourceType) => void;
  onLoadSample: () => void;
  onOpenProject: (project: Project) => void;
  onRenameProject: (projectId: string, newTitle: string) => void;
  onDeleteProject: (projectId: string) => void;
}

const UNITS: MeasurementUnit[] = ['mm', 'cm', 'm', 'in', 'ft'];

export const ProjectsHub: React.FC<ProjectsHubProps> = ({
  language,
  defaultUnit,
  projects,
  isLoading,
  isImporting,
  importProgress = null,
  importError,
  onDismissImportError,
  onToggleLanguage,
  onChangeDefaultUnit,
  onImportFiles,
  onLoadSample,
  onOpenProject,
  onRenameProject,
  onDeleteProject,
}) => {
  const t = TRANSLATIONS[language];
  const isOnline = useOnlineStatus();
  const unifiedInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const dwgInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);

  const [isDragActive, setIsDragActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<'ALL' | 'PDF' | 'DWG' | 'IMAGE'>('ALL');
  const [renameTarget, setRenameTarget] = useState<Project | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);

  const filtered = projects.filter(({ project }) => {
    if (filterType !== 'ALL' && project.sourceType !== filterType) return false;
    if (searchQuery.trim()) {
      return project.title.toLowerCase().includes(searchQuery.trim().toLowerCase());
    }
    return true;
  });

  useEffect(() => {
    const timer = setTimeout(() => {
      prewarmDwgParser();
    }, 350);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!renameTarget && !deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setRenameTarget(null);
        setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [renameTarget, deleteTarget]);

  const handleRenameSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (renameTarget && renameValue.trim()) {
      onRenameProject(renameTarget.id, renameValue.trim());
      setRenameTarget(null);
    }
  };

  const handleDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current += 1;
    setIsDragActive(true);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    dragDepthRef.current = 0;
    setIsDragActive(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0 && !isImporting) {
      onImportFiles(e.dataTransfer.files);
    }
  };

  return (
    <div
      className="relative min-h-[100dvh] overflow-x-hidden bg-[#0B0F14] text-[#F1F5F9]"
      onDragEnter={handleDragEnter}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Drag & Drop Overlay */}
      {isDragActive && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-[#0B0F14]/85 p-6 backdrop-blur-sm"
        >
          <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-[#00E5FF] bg-[#131A22] px-8 py-10 text-center shadow-2xl">
            <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-[#00E5FF]/15 text-[#00E5FF]">
              <Upload className="h-7 w-7" />
            </div>
            <p className="text-lg font-bold text-[#F1F5F9]">{t.dropOverlayTitle}</p>
            <p className="text-sm text-[#94A3B8]">{t.dropOverlaySubtitle}</p>
          </div>
        </div>
      )}

      {/* Screen-reader-accessible native file inputs (sr-only avoids mobile WebView display:none click blocks) */}
      {/* Unfiltered unified blueprint input so .dwg / .dxf are never hidden by OS MIME filters */}
      <input
        ref={unifiedInputRef}
        data-testid="unified-file-input"
        type="file"
        aria-label={t.importPlan}
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files);
            e.target.value = '';
          }
        }}
      />
      <input
        ref={pdfInputRef}
        type="file"
        accept="application/pdf,.pdf"
        aria-label={t.importPdf}
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files, 'PDF');
            e.target.value = '';
          }
        }}
      />
      {/* Intentionally omit `accept` on DWG input: Android/iOS/macOS pickers hide or gray out .dwg when non-standard CAD MIMEs/extensions are listed */}
      <input
        ref={dwgInputRef}
        data-testid="dwg-file-input"
        type="file"
        aria-label={t.importDwg}
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files, 'DWG');
            e.target.value = '';
          }
        }}
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp,image/gif"
        aria-label={t.importImage}
        className="sr-only"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            onImportFiles(e.target.files, 'IMAGE');
            e.target.value = '';
          }
        }}
      />

      {/* Top Bar: clean 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-[#243040] bg-[#0B0F14]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-1.5 px-3 py-2.5 sm:gap-6 sm:px-6 sm:py-4">
          {/* Zone 1: Single-line Brand Wordmark */}
          <div className="flex items-center gap-1.5 whitespace-nowrap shrink-0 sm:gap-2.5">
            <Compass className="h-4 w-4 text-[#00E5FF] sm:h-5 sm:w-5" aria-hidden="true" />
            <span className="text-sm font-bold tracking-tight text-[#F1F5F9] sm:text-lg">
              {t.appName}
            </span>
          </div>

          {/* Zone 2: Language & Default Unit Controls */}
          <div className="flex items-center gap-1.5 sm:gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="default-unit-select" className="hidden text-xs text-[#94A3B8] sm:inline whitespace-nowrap">
                {t.defaultUnitLabel}
              </label>
              <select
                id="default-unit-select"
                aria-label={t.defaultUnitLabel}
                value={defaultUnit}
                onChange={(e) => onChangeDefaultUnit(e.target.value as MeasurementUnit)}
                className="font-mono-tabular min-h-[42px] rounded-lg border border-[#243040] bg-[#131A22] px-2 py-1.5 text-xs font-medium text-[#F1F5F9] outline-none transition-colors hover:border-[#334155] focus:border-[#00E5FF] sm:min-h-0 sm:px-2.5"
              >
                {UNITS.map((u) => (
                  <option key={u} value={u}>
                    {t.units[u].short}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={onToggleLanguage}
              className="flex min-h-[42px] items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22] px-2.5 py-1.5 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] whitespace-nowrap shrink-0 sm:min-h-0 sm:gap-1.5 sm:px-3"
            >
              <Globe className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.languageToggleLabel}</span>
            </button>
          </div>

          {/* Zone 3: 1 Primary CTA (unfiltered picker supporting PDF + DWG + DXF + Images) */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              disabled={isImporting}
              onClick={() => unifiedInputRef.current?.click()}
              aria-label={t.importPlan}
              className="flex min-h-[42px] items-center gap-1.5 rounded-lg bg-[#00E5FF] px-3 py-1.5 text-xs font-semibold text-[#0B0F14] transition-colors hover:bg-[#33ECFF] disabled:opacity-50 whitespace-nowrap shrink-0 sm:min-h-0 sm:gap-2 sm:px-4 sm:py-2"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span className="sm:hidden">{language === 'ar' ? 'استيراد' : 'Import'}</span>
              <span className="hidden sm:inline">{t.importPlan}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1360px] px-4 py-6 sm:px-6 sm:py-8">
        {/* Hero / Workspace Intro + Explicit Format Import Actions */}
        <section className="mb-8 space-y-4 border-b border-[#243040] pb-8">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl space-y-2">
              <h1 className="text-2xl font-bold tracking-tight text-[#F1F5F9] sm:text-3xl [text-wrap:balance]">
                {t.projectsTitle}
              </h1>
              <p className="text-sm leading-relaxed text-[#94A3B8] sm:text-base">
                {t.projectsSubtitle}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3 lg:justify-end">
              <button
                type="button"
                disabled={isImporting}
                onClick={() => dwgInputRef.current?.click()}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#34D399]/50 bg-[#34D399]/10 px-2 py-2.5 text-[11px] font-medium text-[#34D399] transition-colors hover:bg-[#34D399]/20 disabled:opacity-50 whitespace-nowrap shrink-0 sm:min-h-0 sm:gap-2 sm:px-4 sm:text-sm"
              >
                <DraftingCompass className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t.importDwg}</span>
              </button>

              <button
                type="button"
                disabled={isImporting}
                onClick={() => pdfInputRef.current?.click()}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#131A22] px-2 py-2.5 text-[11px] font-medium text-[#F1F5F9] transition-colors hover:border-[#00E5FF]/60 hover:bg-[#1B2430] disabled:opacity-50 whitespace-nowrap shrink-0 sm:min-h-0 sm:gap-2 sm:px-4 sm:text-sm"
              >
                <FileText className="h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                <span className="truncate">{t.importPdf}</span>
              </button>

              <button
                type="button"
                disabled={isImporting}
                onClick={() => imageInputRef.current?.click()}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#131A22] px-2 py-2.5 text-[11px] font-medium text-[#F1F5F9] transition-colors hover:border-[#00E5FF]/60 hover:bg-[#1B2430] disabled:opacity-50 whitespace-nowrap shrink-0 sm:min-h-0 sm:gap-2 sm:px-4 sm:text-sm"
              >
                <ImageIcon className="h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
                <span className="truncate">{t.importImage}</span>
              </button>

              <button
                type="button"
                disabled={isImporting}
                onClick={onLoadSample}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#FFB300]/40 bg-[#FFB300]/10 px-2 py-2.5 text-[11px] font-medium text-[#FFB300] transition-colors hover:bg-[#FFB300]/20 disabled:opacity-50 whitespace-nowrap shrink-0 sm:min-h-0 sm:gap-2 sm:px-4 sm:text-sm"
              >
                <Layers className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">{t.trySample}</span>
              </button>

              <div className="col-span-2 flex sm:col-span-1">
                <PWAInstallButton language={language} />
              </div>
            </div>
          </div>

          <p className="text-xs leading-relaxed text-[#94A3B8]">
            {t.mobilePickerTip}
          </p>
        </section>

        {/* Offline Readiness Banner */}
        {!isOnline && (
          <div
            role="status"
            data-testid="offline-status-banner"
            className="mb-5 flex items-center gap-2.5 rounded-xl border border-[#F59E0B]/45 bg-[#F59E0B]/10 px-4 py-2.5 text-xs text-[#FDE68A]"
          >
            <WifiOff className="h-4 w-4 shrink-0 text-[#F59E0B]" aria-hidden="true" />
            <span>{t.offlineBannerText}</span>
          </div>
        )}

        {/* Importing Progress Card */}
        {isImporting && (
          <div className="mb-6">
            <EngineProgressCard
              language={language}
              progress={importProgress}
              fallbackText={t.importingBlueprint}
              testId="import-progress-card"
              percentTestId="import-progress-percent"
              compact
            />
          </div>
        )}

        {/* Import Error Banner */}
        {importError && (
          <div
            role="alert"
            className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-[#FB7185]/40 bg-[#FB7185]/10 px-4 py-3 text-sm text-[#F1F5F9]"
          >
            <div>
              <span className="font-semibold text-[#FB7185]">{t.importErrorTitle}: </span>
              <span>{importError}</span>
            </div>
            <button
              type="button"
              onClick={onDismissImportError}
              className="min-h-[40px] rounded-md px-2 text-xs font-medium text-[#94A3B8] hover:text-[#F1F5F9] whitespace-nowrap sm:min-h-0"
            >
              {t.cancel}
            </button>
          </div>
        )}

        {/* Search & Filter Bar */}
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search
              className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8] start-3.5"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="min-h-[44px] w-full rounded-lg border border-[#243040] bg-[#131A22] py-2.5 ps-10 pe-4 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none transition-colors focus:border-[#00E5FF]"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 self-start rounded-lg border border-[#243040] bg-[#131A22] p-1">
            {(['ALL', 'PDF', 'DWG', 'IMAGE'] as const).map((tab) => {
              const active = filterType === tab;
              const label =
                tab === 'ALL'
                  ? t.filterAll
                  : tab === 'PDF'
                    ? t.filterPdf
                    : tab === 'DWG'
                      ? t.filterDwg
                      : t.filterImages;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilterType(tab)}
                  className={`min-h-[40px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 sm:min-h-0 ${
                    active
                      ? 'bg-[#1B2430] text-[#00E5FF]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Loading State */}
        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((skeleton) => (
              <div
                key={skeleton}
                className="overflow-hidden rounded-xl border border-[#243040] bg-[#131A22]"
              >
                <div className="aspect-[16/10] animate-pulse bg-[#1B2430]" />
                <div className="space-y-3 p-4">
                  <div className="h-4 w-2/3 animate-pulse rounded bg-[#1B2430]" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-[#1B2430]" />
                </div>
              </div>
            ))}
          </div>
        ) : projects.length === 0 ? (
          /* Guided Empty State */
          <div className="rounded-xl border border-[#243040] bg-[#131A22] px-6 py-12 text-center">
            <div className="mx-auto max-w-lg space-y-5">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#243040] bg-[#1B2430] text-[#00E5FF]">
                <Upload className="h-6 w-6" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-semibold text-[#F1F5F9]">{t.emptyTitle}</h2>
              <div className="space-y-2 text-sm text-[#94A3B8]">
                <p>{t.emptyStep1}</p>
                <p>{t.emptyStep2}</p>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 sm:flex sm:flex-wrap sm:items-center sm:justify-center sm:gap-3">
                <button
                  type="button"
                  onClick={() => pdfInputRef.current?.click()}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg bg-[#00E5FF] px-2 py-2.5 text-[11px] font-semibold text-[#0B0F14] transition-colors hover:bg-[#33ECFF] whitespace-nowrap sm:min-h-0 sm:gap-2 sm:px-4 sm:text-sm"
                >
                  <FileText className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t.importPdf}</span>
                </button>
                <button
                  type="button"
                  onClick={() => dwgInputRef.current?.click()}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#34D399]/50 bg-[#34D399]/10 px-2 py-2.5 text-[11px] font-medium text-[#34D399] transition-colors hover:bg-[#34D399]/20 whitespace-nowrap sm:min-h-0 sm:gap-2 sm:px-4 sm:text-sm"
                >
                  <DraftingCompass className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t.importDwg}</span>
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#1B2430] px-2 py-2.5 text-[11px] font-medium text-[#F1F5F9] transition-colors hover:border-[#00E5FF]/50 whitespace-nowrap sm:min-h-0 sm:gap-2 sm:px-4 sm:text-sm"
                >
                  <ImageIcon className="h-4 w-4 shrink-0 text-[#00E5FF]" />
                  <span className="truncate">{t.importImage}</span>
                </button>
                <button
                  type="button"
                  onClick={onLoadSample}
                  className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#FFB300]/40 bg-[#FFB300]/10 px-2 py-2.5 text-[11px] font-medium text-[#FFB300] transition-colors hover:bg-[#FFB300]/20 whitespace-nowrap sm:min-h-0 sm:gap-2 sm:px-4 sm:text-sm"
                >
                  <Layers className="h-4 w-4 shrink-0" />
                  <span className="truncate">{t.trySample}</span>
                </button>
              </div>
            </div>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-[#243040] bg-[#131A22] px-6 py-12 text-center text-sm text-[#94A3B8]">
            {t.noSearchResults}
          </div>
        ) : (
          /* Projects Grid */
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map(({ project, calibrationCount, measurementCount }) => {
              const isCalibrated = calibrationCount > 0;
              return (
                <article
                  key={project.id}
                  className="group flex flex-col overflow-hidden rounded-xl border border-[#243040] bg-[#131A22] transition-colors hover:border-[#00E5FF]/60"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProject(project)}
                    className="relative aspect-[16/10] w-full overflow-hidden border-b border-[#243040] bg-[#0B0F14] text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00E5FF]"
                  >
                    {project.thumbnailDataUrl ? (
                      <img
                        src={project.thumbnailDataUrl}
                        alt={project.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-[#64748B]">
                        <FolderOpen className="h-10 w-10" />
                      </div>
                    )}
                  </button>

                  <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenProject(project)}
                        className="block w-full truncate text-start text-base font-semibold text-[#F1F5F9] transition-colors hover:text-[#00E5FF]"
                      >
                        {project.title}
                      </button>

                      {/* Zero-pill unboxed inline metadata */}
                      <div className="font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#94A3B8]">
                        <span>{project.sourceType}</span>
                        <span aria-hidden="true">·</span>
                        <span>{t.pagesLabel(project.pageCount)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{t.measurementsCountLabel(measurementCount)}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#243040] pt-3">
                      <span
                        className={`flex items-center gap-1.5 text-xs font-medium ${
                          isCalibrated ? 'text-[#34D399]' : 'text-[#FFB300]'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isCalibrated ? t.calibratedStatus : t.uncalibratedStatus}</span>
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setRenameTarget(project);
                            setRenameValue(project.title);
                          }}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
                          title={t.renameAction}
                          aria-label={t.renameAction}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(project)}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-[#94A3B8] transition-colors hover:bg-[#1B2430] hover:text-[#FB7185] sm:min-h-0 sm:min-w-0"
                          title={t.deleteAction}
                          aria-label={t.deleteAction}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Rename Modal */}
      {renameTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-2 backdrop-blur-[2px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setRenameTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-t-2xl border border-[#243040] bg-[#131A22] p-5 pb-safe shadow-2xl sm:rounded-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="mb-4 text-base font-semibold text-[#F1F5F9]">
              {t.renameModalTitle}
            </h2>
            <form onSubmit={handleRenameSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="rename-input"
                  className="mb-1.5 block text-xs font-medium text-[#94A3B8]"
                >
                  {t.projectNameLabel}
                </label>
                <input
                  id="rename-input"
                  type="text"
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] px-3 py-2 text-sm text-[#F1F5F9] outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div className="flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setRenameTarget(null)}
                  className="min-h-[44px] rounded-lg border border-[#243040] bg-[#1B2430] px-4 py-2 text-sm font-medium text-[#F1F5F9] hover:bg-[#243040] sm:min-h-0"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] rounded-lg bg-[#00E5FF] px-4 py-2 text-sm font-semibold text-[#0B0F14] hover:bg-[#33ECFF] sm:min-h-0"
                >
                  {t.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-2 backdrop-blur-[2px] sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-sm rounded-t-2xl border border-[#243040] bg-[#131A22] p-5 pb-safe shadow-2xl sm:rounded-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="mb-2 text-base font-semibold text-[#F1F5F9]">
              {t.confirmDeleteTitle}
            </h2>
            <p className="mb-5 text-sm leading-relaxed text-[#94A3B8]">
              {t.confirmDeleteBody(deleteTarget.title)}
            </p>
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="min-h-[44px] rounded-lg border border-[#243040] bg-[#1B2430] px-4 py-2 text-sm font-medium text-[#F1F5F9] hover:bg-[#243040] sm:min-h-0"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteProject(deleteTarget.id);
                  setDeleteTarget(null);
                }}
                className="min-h-[44px] rounded-lg bg-[#FB7185] px-4 py-2 text-sm font-semibold text-[#0B0F14] hover:bg-[#FDA4AF] sm:min-h-0"
              >
                {t.deleteAction}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
