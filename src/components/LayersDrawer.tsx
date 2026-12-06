import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff, Focus, Layers, ListPlus, Pipette, Search, Sparkles, Trash2, Type, Upload, X } from 'lucide-react';
import {
  AppLanguage,
  CadLayerFilterTab,
  CadLayerInfo,
  CadStyleFontInfo,
  ProjectLayerRole,
  ProjectLayerRolesMap,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { filterLayersByCriteria, LayerDetectedSummary } from '../utils/cadGeometry';
import { autoClassifyProjectLayerRole } from '../utils/hvacDuctTakeoff';
import {
  listRegisteredShxFonts,
  normalizeShxFontKey,
  registerShxFontBuffer,
  RegisteredShxFontMeta,
  subscribeShxRegistry,
  unregisterShxFont,
} from '../utils/shxFontRegistry';
import { deleteShxFontFile, saveShxFontFile } from '../utils/storage';

const LAYER_ROLE_OPTIONS: readonly ProjectLayerRole[] = ['DUCT', 'FLEX', 'DIFFUSER', 'IGNORE'];

interface LayersDrawerProps {
  isOpen: boolean;
  language: AppLanguage;
  layers: CadLayerInfo[];
  layerRoles?: ProjectLayerRolesMap;
  cadStyles?: CadStyleFontInfo[];
  hiddenLayerIndices: ReadonlySet<number>;
  isolatedLayerIndex: number | null;
  isLayerPickerActive: boolean;
  isMarkDuctLayerActive?: boolean;
  pickedLayerIndex: number | null;
  hoveredLayerIndex: number | null;
  shapeCountByLayer?: ReadonlyMap<number, number>;
  isolatedLayerSummary?: LayerDetectedSummary | null;
  highlightLayerShapes?: boolean;
  onToggleHighlightLayerShapes?: () => void;
  onChangeLayerRole?: (layerIndex: number, role: ProjectLayerRole) => void;
  onToggleLayer: (layerIndex: number) => void;
  onIsolateLayer: (layerIndex: number) => void;
  onTakeoffLayer?: (layerIndex: number) => void;
  onShowAll: () => void;
  onHideAll: () => void;
  onToggleLayerPicker: () => void;
  onToggleMarkDuctLayer?: () => void;
  onHoverLayer: (layerIndex: number | null) => void;
  onClose: () => void;
}

const LayersDrawerComponent: React.FC<LayersDrawerProps> = ({
  isOpen,
  language,
  layers,
  layerRoles,
  cadStyles,
  hiddenLayerIndices,
  isolatedLayerIndex,
  isLayerPickerActive,
  isMarkDuctLayerActive = false,
  pickedLayerIndex,
  hoveredLayerIndex,
  shapeCountByLayer,
  isolatedLayerSummary,
  highlightLayerShapes = true,
  onToggleHighlightLayerShapes,
  onChangeLayerRole,
  onToggleLayer,
  onIsolateLayer,
  onTakeoffLayer,
  onShowAll,
  onHideAll,
  onToggleLayerPicker,
  onToggleMarkDuctLayer,
  onHoverLayer,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const [query, setQuery] = useState('');
  const [filterTab, setFilterTab] = useState<CadLayerFilterTab>('ALL');
  const [registeredFonts, setRegisteredFonts] = useState<RegisteredShxFontMeta[]>(() =>
    listRegisteredShxFonts()
  );
  const [shxNotice, setShxNotice] = useState<string | null>(null);
  const rowRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const shxInputRef = useRef<HTMLInputElement | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) {
      onHoverLayer(null);
    }
  }, [isOpen, onHoverLayer]);

  useEffect(() => {
    if (!isOpen || pickedLayerIndex === null) return;
    const el = rowRefs.current.get(pickedLayerIndex);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }
  }, [isOpen, pickedLayerIndex]);

  const visibleCount = useMemo(
    () => layers.reduce((acc, l) => acc + (hiddenLayerIndices.has(l.index) ? 0 : 1), 0),
    [layers, hiddenLayerIndices]
  );

  const filteredLayers = useMemo(
    () => filterLayersByCriteria(layers, hiddenLayerIndices, filterTab, query),
    [layers, hiddenLayerIndices, filterTab, query]
  );

  const isolatedLayerObj = useMemo(
    () =>
      isolatedLayerIndex !== null
        ? layers.find((l) => l.index === isolatedLayerIndex) ?? null
        : null,
    [layers, isolatedLayerIndex]
  );

  useEffect(() => {
    return subscribeShxRegistry(() => {
      setRegisteredFonts(listRegisteredShxFonts());
    });
  }, []);

  const uniqueStyleFonts = useMemo(() => {
    const seen = new Map<string, { key: string; fontName: string; styleNames: string[] }>();
    for (const st of cadStyles ?? []) {
      const raw = st.fontFile?.trim();
      if (!raw) continue;
      const key = normalizeShxFontKey(raw);
      if (!key) continue;
      const existing = seen.get(key);
      if (existing) {
        if (!existing.styleNames.includes(st.styleName)) existing.styleNames.push(st.styleName);
      } else {
        seen.set(key, { key, fontName: raw, styleNames: [st.styleName] });
      }
    }
    return Array.from(seen.values());
  }, [cadStyles]);

  const registeredKeyMap = useMemo(() => {
    const map = new Map<string, RegisteredShxFontMeta>();
    for (const f of registeredFonts) {
      map.set(f.key, f);
    }
    return map;
  }, [registeredFonts]);

  const handleShxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      for (const file of Array.from(files)) {
        const buffer = await file.arrayBuffer();
        const meta = registerShxFontBuffer(file.name, buffer);
        await saveShxFontFile(meta.key, meta.filename, buffer);
        setShxNotice(t.shxUploadSuccess(meta.filename));
      }
    } catch {
      setShxNotice(t.shxUploadError);
    } finally {
      e.target.value = '';
    }
  };

  const handleDeleteShx = async (key: string) => {
    unregisterShxFont(key);
    await deleteShxFontFile(key);
  };

  if (!isOpen) return null;

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        className="fixed inset-0 z-30 bg-black/65 sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        data-testid="layers-drawer"
        aria-label={t.layersTitle}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[82dvh] w-full shrink-0 flex-col overscroll-y-contain rounded-t-2xl border-t border-[#243040] bg-[#131A22] shadow-2xl sm:static sm:z-20 sm:h-full sm:max-h-none sm:w-[348px] sm:max-w-[368px] sm:rounded-none sm:border-t-0 sm:border-s sm:shadow-none"
      >
        {/* Mobile Grab Affordance */}
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#243040] px-4 py-2.5 sm:py-3">
          <div className="flex min-w-0 items-center gap-2">
            <Layers className="h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
            <h2 className="truncate text-sm font-semibold text-[#F1F5F9]">{t.layersTitle}</h2>
            <span className="font-mono-tabular text-xs font-medium text-[#94A3B8] whitespace-nowrap">
              {t.layersVisibleCount(visibleCount, layers.length)}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search, Filter Tabs, Canvas Picker & Bulk Actions */}
        <div className="space-y-2 border-b border-[#243040] bg-[#0B0F14]/70 px-3 py-2.5">
          <div className="flex items-center gap-1.5">
            <div className="relative flex flex-1 items-center">
              <Search
                className="pointer-events-none absolute start-2.5 h-3.5 w-3.5 text-[#64748B]"
                aria-hidden="true"
              />
              <input
                type="text"
                data-testid="layers-search-input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t.layersSearchPlaceholder}
                aria-label={t.layersSearchPlaceholder}
                className="min-h-[42px] w-full rounded-lg border border-[#243040] bg-[#0B0F14] ps-8 pe-8 py-1.5 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[34px] sm:text-xs"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={t.cancel}
                  className="absolute end-1.5 flex h-8 w-8 items-center justify-center rounded text-[#64748B] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:h-6 sm:w-6"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="layers-pick-canvas-btn"
              aria-pressed={isLayerPickerActive}
              onClick={onToggleLayerPicker}
              title={t.pickLayerFromCanvas}
              className={`flex min-h-[42px] min-w-[42px] shrink-0 items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap sm:min-h-[34px] sm:min-w-0 ${
                isLayerPickerActive
                  ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                  : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/60 hover:text-[#00E5FF]'
              }`}
            >
              <Pipette className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t.pickLayerFromCanvas}</span>
            </button>
          </div>

          {isLayerPickerActive && (
            <div className="rounded-lg border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#00E5FF]">
              {t.pickLayerActiveHint}
            </div>
          )}

          {onToggleMarkDuctLayer && (
            <button
              type="button"
              data-testid="layers-mark-duct-line-btn"
              aria-pressed={isMarkDuctLayerActive}
              onClick={onToggleMarkDuctLayer}
              className={`flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors sm:min-h-[32px] ${
                isMarkDuctLayerActive
                  ? 'border-[#38BDF8] bg-[#38BDF8]/20 text-[#38BDF8]'
                  : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#38BDF8]/60 hover:text-[#38BDF8]'
              }`}
            >
              <Pipette className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{t.markDuctLayerBtn}</span>
            </button>
          )}

          {isMarkDuctLayerActive && (
            <div className="rounded-lg border border-[#38BDF8]/35 bg-[#38BDF8]/10 px-2.5 py-1.5 text-[11px] font-medium text-[#38BDF8]">
              {t.markDuctLayerActiveHint}
            </div>
          )}

          {/* Segmented Filter Tabs */}
          <div
            role="tablist"
            aria-label={t.layersTitle}
            className="grid grid-cols-4 gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5"
          >
            {(
              [
                { id: 'ALL', label: t.layersFilterAll },
                { id: 'VISIBLE', label: t.layersFilterVisible },
                { id: 'HIDDEN', label: t.layersFilterHidden },
                { id: 'NON_EMPTY', label: t.layersFilterNonEmpty },
              ] as const
            ).map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`layers-tab-${tab.id.toLowerCase()}`}
                  onClick={() => setFilterTab(tab.id)}
                  className={`min-h-[40px] rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap sm:min-h-[26px] ${
                    active
                      ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              data-testid="layers-show-all-btn"
              onClick={onShowAll}
              disabled={visibleCount === layers.length && isolatedLayerIndex === null}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#131A22] px-2.5 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#00E5FF]/60 hover:text-[#00E5FF] disabled:opacity-40 whitespace-nowrap sm:min-h-[30px]"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.layersShowAll}</span>
            </button>
            <button
              type="button"
              data-testid="layers-hide-all-btn"
              onClick={onHideAll}
              disabled={visibleCount === 0}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#243040] bg-[#131A22] px-2.5 py-1 text-xs font-medium text-[#CBD5E1] transition-colors hover:border-[#FB7185]/60 hover:text-[#FB7185] disabled:opacity-40 whitespace-nowrap sm:min-h-[30px]"
            >
              <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.layersHideAll}</span>
            </button>
          </div>

          {isolatedLayerObj && onTakeoffLayer && (
            <div className="space-y-1.5 rounded-lg border border-[#34D399]/40 bg-[#34D399]/10 p-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="truncate font-semibold text-[#F1F5F9]">
                  {isolatedLayerObj.name}
                </span>
                <span className="font-mono-tabular shrink-0 text-[#A7F3D0]">
                  {t.layerShapesBadge(
                    isolatedLayerSummary?.shapeCount ??
                      shapeCountByLayer?.get(isolatedLayerObj.index) ??
                      isolatedLayerObj.entityCount
                  )}
                  {isolatedLayerSummary && isolatedLayerSummary.shapeCount > 0
                    ? ` · ${isolatedLayerSummary.totalLengthText}`
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="layers-takeoff-isolated-btn"
                  onClick={() => onTakeoffLayer(isolatedLayerObj.index)}
                  className="flex min-h-[34px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#34D399]/60 bg-[#34D399]/18 px-2.5 py-1 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/28 sm:min-h-[30px]"
                >
                  <ListPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t.layerTakeoffAllBtn}</span>
                </button>
                {onToggleHighlightLayerShapes && (
                  <button
                    type="button"
                    data-testid="layers-highlight-toggle-btn"
                    aria-pressed={highlightLayerShapes}
                    onClick={onToggleHighlightLayerShapes}
                    className={`flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors sm:min-h-[30px] ${
                      highlightLayerShapes
                        ? 'border-[#00E5FF] bg-[#00E5FF]/20 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t.highlightLayerBtn}</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Layer List */}
        <div
          className="flex-1 overflow-y-auto divide-y divide-[#243040]/60 pb-safe"
          onMouseLeave={() => onHoverLayer(null)}
        >
          {filteredLayers.length === 0 ? (
            <div className="p-6 text-center text-xs leading-relaxed text-[#94A3B8]">
              {t.layersEmpty}
            </div>
          ) : (
            filteredLayers.map((layer) => {
              const isVisible = !hiddenLayerIndices.has(layer.index);
              const isIsolated = isolatedLayerIndex === layer.index;
              const isPicked = pickedLayerIndex === layer.index;
              const isHovered = hoveredLayerIndex === layer.index;
              const detectedShapes = shapeCountByLayer?.get(layer.index) ?? 0;
              const swatchColor =
                layer.color.toLowerCase() === '#111827' ? '#F1F5F9' : layer.color;
              const currentRole: ProjectLayerRole =
                layerRoles?.[layer.name] ??
                layerRoles?.[String(layer.index)] ??
                autoClassifyProjectLayerRole(layer.name);
              const roleBadgeTone =
                currentRole === 'DUCT'
                  ? 'border-[#38BDF8]/55 bg-[#38BDF8]/12 text-[#38BDF8]'
                  : currentRole === 'FLEX'
                    ? 'border-[#A78BFA]/55 bg-[#A78BFA]/12 text-[#C4B5FD]'
                    : currentRole === 'DIFFUSER'
                      ? 'border-[#FFB300]/55 bg-[#FFB300]/12 text-[#FCD34D]'
                      : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8]';

              return (
                <div
                  key={layer.index}
                  ref={(node) => {
                    if (node) rowRefs.current.set(layer.index, node);
                    else rowRefs.current.delete(layer.index);
                  }}
                  data-testid={`layer-row-${layer.index}`}
                  onMouseEnter={() => onHoverLayer(layer.index)}
                  onFocus={() => onHoverLayer(layer.index)}
                  className={`flex flex-col gap-1.5 px-3 py-2 transition-colors ${
                    isPicked
                      ? 'bg-[#00E5FF]/15 ring-1 ring-inset ring-[#00E5FF]/60'
                      : isIsolated
                        ? 'bg-[#FFB300]/10'
                        : isHovered
                          ? 'bg-[#1B2430]/80'
                          : isVisible
                            ? 'hover:bg-[#1B2430]/50'
                            : 'bg-[#0B0F14]/45 opacity-65 hover:bg-[#1B2430]/40'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onToggleLayer(layer.index)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-start"
                      title={layer.name}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/25"
                        style={{ backgroundColor: swatchColor }}
                        aria-hidden="true"
                      />
                      <span
                        className={`truncate text-xs font-medium ${
                          isVisible ? 'text-[#F1F5F9]' : 'text-[#64748B] line-through'
                        }`}
                      >
                        {layer.name}
                      </span>
                      <span className="font-mono-tabular ms-auto shrink-0 text-[11px] text-[#64748B]">
                        {detectedShapes > 0 ? `${detectedShapes}/${layer.entityCount}` : layer.entityCount}
                      </span>
                    </button>

                    <div className="flex shrink-0 items-center gap-1">
                      {onTakeoffLayer && (layer.entityCount > 0 || detectedShapes > 0) && (
                        <button
                          type="button"
                          data-testid={`layer-takeoff-${layer.index}`}
                          aria-label={t.layerTakeoffLayerTitle(layer.name, detectedShapes || layer.entityCount)}
                          title={t.layerTakeoffLayerTitle(layer.name, detectedShapes || layer.entityCount)}
                          onClick={() => onTakeoffLayer(layer.index)}
                          className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-[#243040] bg-[#0B0F14] px-1.5 text-[#34D399] transition-colors hover:border-[#34D399]/60 hover:bg-[#34D399]/15 sm:min-h-[30px] sm:min-w-[30px]"
                        >
                          <ListPlus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        </button>
                      )}

                      <button
                        type="button"
                        data-testid={`layer-isolate-${layer.index}`}
                        aria-pressed={isIsolated}
                        aria-label={isIsolated ? t.layersIsolated : t.layersIsolate}
                        title={isIsolated ? t.layersIsolated : t.layersIsolate}
                        onClick={() => onIsolateLayer(layer.index)}
                        className={`flex min-h-[44px] min-w-[44px] items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[30px] sm:min-w-[30px] sm:px-1.5 ${
                          isIsolated
                            ? 'border-[#FFB300] bg-[#FFB300]/20 text-[#FFB300]'
                            : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#00E5FF]/60 hover:text-[#F1F5F9]'
                        }`}
                      >
                        <Focus className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {isIsolated && <span className="hidden sm:inline">{t.layersIsolated}</span>}
                      </button>

                      <button
                        type="button"
                        data-testid={`layer-toggle-${layer.index}`}
                        aria-pressed={isVisible}
                        aria-label={`${layer.name}: ${isVisible ? t.layersHideAll : t.layersShowAll}`}
                        onClick={() => onToggleLayer(layer.index)}
                        className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border transition-colors sm:min-h-[30px] sm:min-w-[30px] ${
                          isVisible
                            ? 'border-[#243040] bg-[#1B2430] text-[#00E5FF] hover:border-[#00E5FF]/60'
                            : 'border-[#243040] bg-[#0B0F14] text-[#64748B] hover:text-[#F1F5F9]'
                        }`}
                      >
                        {isVisible ? (
                          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {onChangeLayerRole && (
                    <div className="flex items-center justify-between gap-2 ps-6">
                      <span className="text-[10px] font-medium text-[#64748B]">
                        {t.layerRoleLabel}
                      </span>
                      <select
                        data-testid={`layer-role-select-${layer.index}`}
                        aria-label={`${layer.name} ${t.layerRoleLabel}`}
                        value={currentRole}
                        onChange={(e) =>
                          onChangeLayerRole(layer.index, e.target.value as ProjectLayerRole)
                        }
                        className={`min-h-[30px] rounded-md border px-2 py-0.5 text-[11px] font-semibold outline-none focus:border-[#00E5FF] sm:min-h-[24px] ${roleBadgeTone}`}
                      >
                        {LAYER_ROLE_OPTIONS.map((roleOpt) => (
                          <option
                            key={roleOpt}
                            value={roleOpt}
                            className="bg-[#131A22] text-[#F1F5F9]"
                          >
                            {t.layerRoles[roleOpt]}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* SHX CAD Fonts Manager */}
        <div className="border-t border-[#243040] bg-[#0B0F14]/85 px-3 py-2.5 pb-safe">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <Type className="h-3.5 w-3.5 shrink-0 text-[#00E5FF]" aria-hidden="true" />
              <span className="truncate text-xs font-semibold text-[#F1F5F9]">
                {t.shxFontsTitle}
              </span>
            </div>
            <button
              type="button"
              onClick={() => shxInputRef.current?.click()}
              className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22] px-2.5 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#00E5FF]/60 hover:text-[#00E5FF] whitespace-nowrap sm:min-h-[28px]"
            >
              <Upload className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span>{t.shxUploadBtn}</span>
            </button>
            <input
              ref={shxInputRef}
              type="file"
              accept=".shx"
              multiple
              onChange={handleShxUpload}
              className="hidden"
            />
          </div>

          {shxNotice && (
            <p className="mt-1 truncate text-[11px] text-[#00E5FF]">{shxNotice}</p>
          )}

          {(uniqueStyleFonts.length > 0 || registeredFonts.length > 0) && (
            <div className="mt-2 max-h-24 space-y-1 overflow-y-auto">
              {uniqueStyleFonts.map((item) => {
                const loaded = registeredKeyMap.get(item.key);
                return (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="truncate font-mono text-[#CBD5E1]">
                      {item.fontName}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={
                          loaded ? 'text-[#34D399]' : 'text-[#FFB300]'
                        }
                      >
                        {loaded ? t.shxLoadedLabel : t.shxMissingHint}
                      </span>
                      {loaded && (
                        <button
                          type="button"
                          onClick={() => handleDeleteShx(item.key)}
                          title={t.shxDeleteFont}
                          aria-label={t.shxDeleteFont}
                          className="rounded p-0.5 text-[#64748B] hover:bg-[#1B2430] hover:text-[#FB7185]"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              {registeredFonts
                .filter((rf) => !uniqueStyleFonts.some((sf) => sf.key === rf.key))
                .map((rf) => (
                  <div
                    key={rf.key}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="truncate font-mono text-[#CBD5E1]">
                      {rf.filename}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <span className="text-[#34D399]">{t.shxLoadedLabel}</span>
                      <button
                        type="button"
                        onClick={() => handleDeleteShx(rf.key)}
                        title={t.shxDeleteFont}
                        aria-label={t.shxDeleteFont}
                        className="rounded p-0.5 text-[#64748B] hover:bg-[#1B2430] hover:text-[#FB7185]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </div>
      </aside>
    </>
  );
};

export const LayersDrawer = React.memo(LayersDrawerComponent);
