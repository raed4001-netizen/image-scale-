import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  FlipHorizontal2,
  Minus,
  Palette,
  Plus,
  ScanText,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  ClearanceRulePreset,
  DuctReducerAlignment,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  CLEARANCE_RULE_PRESETS,
  DEFAULT_MIN_CLEARANCE_MM,
  evaluateClearanceStatus,
  getClearanceStatusStyle,
  normalizeMinClearanceMm,
  resolveEffectiveMinClearanceMm,
  resolveLiveClearanceGapMm,
} from '../utils/clearanceMeasureEngine';
import {
  computeCurveMeasurementMetrics,
  computePolygonMetrics,
  computePolylineMetrics,
  computeSegmentEndpointIndices,
  normalizeSelectedVertexIndices,
  toggleMultiVertexSelection,
} from '../utils/geometry';
import { resolveAngleSectorGeometry } from '../utils/angleMeasureEngine';
import { classifyGeneralMeasurementFittings } from '../utils/generalMeasureFittingEngine';
import { formatSmartGroupMeasurementLabel } from '../utils/measurementGroupEngine';

interface FloatingMeasurementEditBarProps {
  item: MeasurementItem;
  language: AppLanguage;
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  displayUnit: MeasurementUnit;
  focusedVertexIndex: number | null;
  selectedVertexIndices?: number[];
  onSelectVertex: (vertexIndex: number) => void;
  onSelectVertexIndices?: (indices: number[]) => void;
  onInsertMidpointAfterVertex: (vertexIndex: number) => void;
  onDeleteVertex: (vertexIndex: number) => void;
  onNudgeVertex?: (vertexIndex: number, dxPx: number, dyPx: number) => void;
  onNudgeSelectedVertices?: (indices: number[], dxPx: number, dyPx: number) => void;
  onUpdateLabel: (id: string, label: string) => void;
  onPickTextForLabel?: (item: MeasurementItem, segIdx?: number) => void;
  onUpdateStyle: (id: string, patch: { color?: string; strokeWidth?: number }) => void;
  onUpdateMeasurementFields?: (
    id: string,
    patch: Partial<
      Pick<
        MeasurementItem,
        'curveMeta' | 'angleMeta' | 'segmentSpecs' | 'segmentCurves' | 'groupMeta' | 'clearanceMeta' | 'label'
      >
    >
  ) => void;
  onOpenEditDuctSpecs?: (item: MeasurementItem) => void;
  onFlipConvertedDuctEdge?: (item: MeasurementItem) => void;
  onTransformCurve?: (id: string, action: 'FLIP' | 'SET_90' | 'SET_180' | 'SET_360') => void;
  onDeleteItem: (id: string) => void;
  onClose: () => void;
  colorPalette: readonly string[];
  strokeWidths: readonly number[];
}

export const FloatingMeasurementEditBar: React.FC<FloatingMeasurementEditBarProps> = ({
  item,
  language,
  pageWidthPx,
  pageHeightPx,
  calibration,
  displayUnit,
  focusedVertexIndex,
  selectedVertexIndices,
  onSelectVertex,
  onSelectVertexIndices,
  onInsertMidpointAfterVertex,
  onDeleteVertex,
  onNudgeVertex,
  onNudgeSelectedVertices,
  onUpdateLabel,
  onPickTextForLabel,
  onUpdateStyle,
  onUpdateMeasurementFields,
  onOpenEditDuctSpecs,
  onFlipConvertedDuctEdge,
  onTransformCurve,
  onDeleteItem,
  onClose,
  colorPalette,
  strokeWidths,
}) => {
  const t = TRANSLATIONS[language];
  const [styleOpen, setStyleOpen] = useState(false);
  const [nudgeStepPx, setNudgeStepPx] = useState<1 | 5>(1);
  const [multiSelectMode, setMultiSelectMode] = useState(false);

  const minVertices = item.type === 'AREA' || item.type === 'ANGLE' ? 3 : 2;
  const hasVertices = item.type !== 'NOTE' && item.points.length >= 2;
  const activePtIdx =
    focusedVertexIndex !== null &&
    focusedVertexIndex >= 0 &&
    focusedVertexIndex < item.points.length
      ? focusedVertexIndex
      : 0;
  const resolvedSelectedIndices = useMemo(
    () =>
      normalizeSelectedVertexIndices(
        selectedVertexIndices,
        activePtIdx,
        item.points.length
      ),
    [selectedVertexIndices, activePtIdx, item.points.length]
  );
  const isMultiSelected = resolvedSelectedIndices.length > 1;
  const isAllSelected =
    item.points.length >= 2 && resolvedSelectedIndices.length >= item.points.length;

  const handleSelectStepVertex = (nextIdx: number) => {
    onSelectVertex(nextIdx);
    if (multiSelectMode && onSelectVertexIndices) {
      const nextSet = normalizeSelectedVertexIndices(
        [...resolvedSelectedIndices, nextIdx],
        nextIdx,
        item.points.length
      );
      onSelectVertexIndices(nextSet);
    } else {
      onSelectVertexIndices?.([nextIdx]);
    }
  };

  const handleSelectSegmentPts = () => {
    if (!onSelectVertexIndices || item.points.length < 2) return;
    const isClosed = item.type === 'AREA';
    const maxSeg = isClosed ? item.points.length - 1 : item.points.length - 2;
    const segIdx = Math.max(0, Math.min(maxSeg, activePtIdx));
    const segPts = computeSegmentEndpointIndices(segIdx, item.points.length, isClosed);
    onSelectVertexIndices(segPts);
  };

  const handleSelectAllPts = () => {
    if (!onSelectVertexIndices || item.points.length < 2) return;
    if (isAllSelected) {
      onSelectVertexIndices([activePtIdx]);
    } else {
      onSelectVertexIndices(item.points.map((_, idx) => idx));
    }
  };

  const handleDispatchNudge = (dxPx: number, dyPx: number) => {
    if (isMultiSelected && onNudgeSelectedVertices) {
      onNudgeSelectedVertices(resolvedSelectedIndices, dxPx, dyPx);
    } else {
      onNudgeVertex?.(activePtIdx, dxPx, dyPx);
    }
  };

  const valueText = useMemo(() => {
    if (item.type === 'DISTANCE' && item.points.length >= 2) {
      return computePolylineMetrics(
        item.points,
        pageWidthPx,
        pageHeightPx,
        calibration,
        displayUnit,
        language,
        item.ductMeta?.segmentCurves ?? item.segmentCurves
      ).text;
    }
    if (item.type === 'ANGLE' && item.points.length >= 3) {
      return resolveAngleSectorGeometry(
        item.points[0],
        item.points[1],
        item.points[2],
        pageWidthPx / Math.max(1, pageHeightPx),
        item.angleMeta
      ).formattedSummary;
    }
    if (item.type === 'AREA' && item.points.length >= 3) {
      return computePolygonMetrics(
        item.points,
        pageWidthPx,
        pageHeightPx,
        calibration,
        displayUnit,
        language,
        item.ductMeta?.segmentCurves ?? item.segmentCurves
      ).areaText;
    }
    if (item.type === 'CURVE' && item.points.length >= 2) {
      const cm = computeCurveMeasurementMetrics(
        item,
        pageWidthPx,
        pageHeightPx,
        calibration,
        displayUnit,
        language
      );
      if (!item.curveMeta?.closed) {
        const elbowWord = language === 'ar' ? 'كوع' : 'Elbow';
        const degPart =
          cm.sweepDeg !== undefined && Number.isFinite(cm.sweepDeg)
            ? `${elbowWord} ${cm.sweepDeg.toFixed(1)}°`
            : elbowWord;
        const heelR = cm.heelRadiusText ?? cm.radiusText;
        const heelL = cm.heelLengthText ?? cm.lengthText;
        return [
          degPart,
          heelR ? `Heel R ${heelR}` : '',
          `Heel L ${heelL}`,
          cm.radiusText && cm.heelRadiusText && cm.radiusText !== cm.heelRadiusText
            ? `CL R ${cm.radiusText}`
            : '',
        ]
          .filter(Boolean)
          .join(' · ');
      }
      const parts: string[] = [];
      if (cm.radiusText) parts.push(`R ${cm.radiusText}`);
      if (cm.diameterText) parts.push(`Ø ${cm.diameterText}`);
      parts.push(`L ${cm.lengthText}`);
      return parts.join(' · ');
    }
    return t.typeNames[item.type];
  }, [item, pageWidthPx, pageHeightPx, calibration, displayUnit, language, t.typeNames]);

  const generalFittings = useMemo(() => {
    if (item.type !== 'DISTANCE' || item.ductMeta || item.points.length < 2) return null;
    return classifyGeneralMeasurementFittings(
      item,
      pageWidthPx,
      pageHeightPx,
      calibration,
      displayUnit,
      language,
      displayUnit === 'cm' ? 'cm' : 'mm'
    );
  }, [item, pageWidthPx, pageHeightPx, calibration, displayUnit, language]);

  const dimUnit: 'mm' | 'cm' = displayUnit === 'cm' ? 'cm' : 'mm';
  const dimFactor = dimUnit === 'cm' ? 10 : 1;
  const generalSegCount = Math.max(0, item.points.length - 1);
  const focusedGeneralSegIdx =
    generalSegCount > 0 ? Math.max(0, Math.min(generalSegCount - 1, activePtIdx)) : 0;
  const focusedGeneralSpec = item.segmentSpecs?.find(
    (s) => s.segmentIndex === focusedGeneralSegIdx
  );
  const focusedGeneralClassification =
    generalFittings?.segments[focusedGeneralSegIdx];
  const focusedGeneralShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
    focusedGeneralSpec?.shape ??
    (focusedGeneralSpec?.diameterMm && !focusedGeneralSpec?.widthMm
      ? 'ROUND'
      : 'RECTANGULAR');
  const focusedGeneralIsRound =
    focusedGeneralShape === 'ROUND' || focusedGeneralShape === 'FLEX';
  const focusedGeneralElRef = focusedGeneralSpec?.elevationRef ?? 'BOP';
  const focusedGeneralHasOffset = Boolean(
    focusedGeneralSpec?.offsetDepthMm ||
      focusedGeneralClassification?.fittingKind === 'OFFSET_UP' ||
      focusedGeneralClassification?.fittingKind === 'OFFSET_DOWN' ||
      focusedGeneralClassification?.offsetDepthMm
  );
  const focusedGeneralOffsetAngle =
    focusedGeneralSpec?.offsetElbowAngleDeg ??
    focusedGeneralClassification?.offsetElbowAngleDeg ??
    45;

  const updateFocusedGeneralSpec = (
    patch: Partial<{
      shape: 'RECTANGULAR' | 'ROUND' | 'FLEX' | undefined;
      elevationMm: number | undefined;
      elevationRef: 'CL' | 'BOP' | 'TOP' | undefined;
      widthMm: number | undefined;
      heightMm: number | undefined;
      diameterMm: number | undefined;
      offsetElbowAngleDeg: number | undefined;
    }>
  ) => {
    if (!onUpdateMeasurementFields) return;
    const existing = item.segmentSpecs ?? [];
    const current = existing.find((s) => s.segmentIndex === focusedGeneralSegIdx) ?? {
      segmentIndex: focusedGeneralSegIdx,
    };
    const merged = { ...current, ...patch, segmentIndex: focusedGeneralSegIdx };
    const hasMeaningfulField =
      merged.elevationMm !== undefined ||
      merged.widthMm !== undefined ||
      merged.heightMm !== undefined ||
      merged.diameterMm !== undefined ||
      merged.offsetDepthMm !== undefined ||
      merged.offsetElbowAngleDeg !== undefined ||
      (merged.shape !== undefined && merged.shape !== 'RECTANGULAR') ||
      (merged.elevationRef !== undefined && merged.elevationRef !== 'BOP');
    const nextSpecs = [
      ...existing.filter((s) => s.segmentIndex !== focusedGeneralSegIdx),
      ...(hasMeaningfulField ? [merged] : []),
    ].sort((a, b) => a.segmentIndex - b.segmentIndex);
    onUpdateMeasurementFields(item.id, {
      segmentSpecs: nextSpecs.length > 0 ? nextSpecs : undefined,
    });
  };

  const ductSizeBadge = useMemo(() => {
    const dm = item.ductMeta;
    if (!dm) return null;
    if (dm.shape === 'ROUND' || dm.shape === 'FLEX') {
      return dm.diameterMm ? `Ø${dm.diameterMm}` : null;
    }
    if (dm.widthMm && dm.heightMm) return `${dm.widthMm}×${dm.heightMm}`;
    if (dm.widthMm) return `${dm.widthMm}mm`;
    return null;
  }, [item.ductMeta]);

  return (
    <aside
      data-testid="floating-measurement-edit-bar"
      aria-label={t.inspectorTitle}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="no-scrollbar pointer-events-auto absolute bottom-[max(0.5rem,env(safe-area-inset-bottom))] inset-x-2 z-35 max-w-[calc(100%-16px)] overflow-x-auto rounded-xl border border-[#243040] bg-[#131A22]/96 p-2 text-xs shadow-2xl backdrop-blur-md sm:inset-x-auto sm:bottom-4 sm:left-1/2 sm:w-auto sm:max-w-[calc(100%-24px)] sm:-translate-x-1/2 sm:px-3 sm:py-2"
    >
      {/* Optional Style Popover anchored directly above the bar */}
      {styleOpen && (
        <div
          data-testid="floating-edit-style-popover"
          className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#243040] bg-[#0B0F14] p-2"
        >
          <div className="flex items-center gap-1.5">
            {colorPalette.map((hex) => {
              const isActive = (item.color || '#00E5FF') === hex;
              return (
                <button
                  key={hex}
                  type="button"
                  aria-label={t.colorNames[hex] ?? hex}
                  onClick={() => onUpdateStyle(item.id, { color: hex })}
                  className={`h-6 w-6 rounded-full border transition-transform sm:h-5 sm:w-5 ${
                    isActive ? 'scale-110 border-white ring-1 ring-white/50' : 'border-[#243040]'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              );
            })}
          </div>
          {item.type !== 'NOTE' && (
            <div className="flex items-center gap-1">
              {strokeWidths.map((wVal, idx) => {
                const activeW = (item.strokeWidth ?? 2.2) === wVal;
                const wLabel =
                  idx === 0 ? t.widthThin : idx === 1 ? t.widthStandard : t.widthBold;
                return (
                  <button
                    key={wVal}
                    type="button"
                    onClick={() => onUpdateStyle(item.id, { strokeWidth: wVal })}
                    className={`min-h-[30px] rounded-md border px-2 text-[10px] font-semibold whitespace-nowrap sm:min-h-0 ${
                      activeW
                        ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                        : 'border-[#243040] bg-[#131A22] text-[#94A3B8]'
                    }`}
                  >
                    {wLabel}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Row 1: Color Accent + Metric Readout + Inline Label Input + Close */}
      <div className="flex items-center gap-1.5">
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/30"
          style={{ backgroundColor: item.color }}
          aria-hidden="true"
        />
        <span
          data-testid="floating-edit-value"
          className="font-mono-tabular shrink-0 text-xs font-bold whitespace-nowrap"
          style={{ color: item.color || '#00E5FF' }}
        >
          {valueText}
        </span>

        <input
          id="inspector-label-input"
          data-testid="floating-edit-label-input"
          type="text"
          value={item.label}
          placeholder={item.type === 'NOTE' ? t.notePlaceholder : t.labelPlaceholder}
          onChange={(e) => onUpdateLabel(item.id, e.target.value)}
          className="min-h-[40px] min-w-0 flex-1 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[30px] sm:text-xs"
        />

        {onPickTextForLabel && (
          <button
            type="button"
            data-testid="floating-edit-pick-text"
            aria-label={t.measurePickTextBtn}
            title={t.measurePickTextBtn}
            onClick={() =>
              onPickTextForLabel(
                item,
                generalSegCount > 1 ? focusedGeneralSegIdx : undefined
              )
            }
            className="flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border border-[#00E5FF]/50 bg-[#00E5FF]/12 px-2 text-[11px] font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/24 whitespace-nowrap sm:min-h-[30px] sm:px-2"
          >
            <ScanText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">{t.measurePickTextShort}</span>
          </button>
        )}

        <button
          type="button"
          aria-label={t.cancel}
          onClick={onClose}
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:h-7 sm:min-h-0 sm:w-7 sm:min-w-0"
        >
          <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        </button>
      </div>

      {/* Row 2: Vertex Point Controls + Duct Specs + Style + Delete */}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 sm:flex-nowrap sm:gap-1">
        {hasVertices && (
          <div className="flex flex-wrap items-center gap-1 sm:shrink-0 sm:flex-nowrap">
            <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
              <button
                type="button"
                data-testid="floating-edit-prev-pt"
                onClick={() =>
                  handleSelectStepVertex((activePtIdx - 1 + item.points.length) % item.points.length)
                }
                aria-label="Previous vertex"
                className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] sm:min-h-[26px] sm:min-w-[28px]"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                data-testid="floating-edit-active-pt"
                onClick={() => {
                  if (multiSelectMode && onSelectVertexIndices) {
                    onSelectVertexIndices(
                      toggleMultiVertexSelection(
                        resolvedSelectedIndices,
                        activePtIdx,
                        item.points.length
                      )
                    );
                  } else {
                    handleSelectStepVertex((activePtIdx + 1) % item.points.length);
                  }
                }}
                className="font-mono-tabular min-h-[38px] px-1.5 text-[11px] font-bold text-[#00E5FF] whitespace-nowrap sm:min-h-[26px]"
              >
                P{activePtIdx + 1}/{item.points.length}
              </button>
              <button
                type="button"
                data-testid="floating-edit-next-pt"
                onClick={() =>
                  handleSelectStepVertex((activePtIdx + 1) % item.points.length)
                }
                aria-label="Next vertex"
                className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] sm:min-h-[26px] sm:min-w-[28px]"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {onSelectVertexIndices && item.points.length >= 2 && (
              <div className="flex items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
                <button
                  type="button"
                  data-testid="floating-edit-multi-toggle"
                  aria-pressed={multiSelectMode}
                  title={t.editBarMultiPtHint}
                  onClick={() => setMultiSelectMode((v) => !v)}
                  className={`min-h-[38px] rounded px-1.5 text-[10.5px] font-bold whitespace-nowrap transition-colors sm:min-h-[26px] sm:text-[10px] ${
                    multiSelectMode
                      ? 'bg-[#00E5FF]/20 text-[#00E5FF] ring-1 ring-[#00E5FF]/50'
                      : 'text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]'
                  }`}
                >
                  +Pt
                </button>
                <button
                  type="button"
                  data-testid="floating-edit-select-seg"
                  onClick={handleSelectSegmentPts}
                  className={`min-h-[38px] rounded px-1.5 text-[10.5px] font-bold whitespace-nowrap transition-colors sm:min-h-[26px] sm:text-[10px] ${
                    resolvedSelectedIndices.length === 2 && !isAllSelected
                      ? 'bg-[#38BDF8]/20 text-[#38BDF8]'
                      : 'text-[#CBD5E1] hover:bg-[#1B2430]'
                  }`}
                >
                  {t.editBarSegBtn}
                </button>
                <button
                  type="button"
                  data-testid="floating-edit-select-all"
                  onClick={handleSelectAllPts}
                  className={`min-h-[38px] rounded px-1.5 text-[10.5px] font-bold whitespace-nowrap transition-colors sm:min-h-[26px] sm:text-[10px] ${
                    isAllSelected
                      ? 'bg-[#00E5FF]/20 text-[#00E5FF]'
                      : 'text-[#CBD5E1] hover:bg-[#1B2430]'
                  }`}
                >
                  {t.editBarAllPtsBtn}
                </button>
                {isMultiSelected && (
                  <span
                    data-testid="floating-edit-selected-count"
                    className="font-mono-tabular px-1 text-[10px] font-bold text-[#00E5FF] whitespace-nowrap"
                  >
                    {t.editBarSelectedCount(resolvedSelectedIndices.length)}
                  </span>
                )}
              </div>
            )}

            <button
              type="button"
              data-testid="floating-edit-add-mid"
              onClick={() => onInsertMidpointAfterVertex(activePtIdx)}
              className="flex min-h-[40px] items-center gap-0.5 rounded-lg border border-[#34D399]/50 bg-[#34D399]/12 px-2.5 text-[11px] font-semibold text-[#34D399] hover:bg-[#34D399]/22 whitespace-nowrap sm:min-h-[28px] sm:px-2"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              <span>{t.editBarAddMidBtn.replace(/^\+\s*/, '')}</span>
            </button>

            <button
              type="button"
              data-testid="floating-edit-del-pt"
              disabled={item.points.length <= minVertices}
              onClick={() => onDeleteVertex(activePtIdx)}
              className="flex min-h-[40px] items-center gap-0.5 rounded-lg border border-[#FB7185]/45 bg-[#FB7185]/10 px-2.5 text-[11px] font-semibold text-[#FB7185] hover:bg-[#FB7185]/20 disabled:opacity-35 whitespace-nowrap sm:min-h-[28px] sm:px-2"
            >
              <Minus className="h-3 w-3" aria-hidden="true" />
              <span>{t.editBarDelPtBtn.replace(/^-\s*/, '')}</span>
            </button>

            {(onNudgeVertex || onNudgeSelectedVertices) && (
              <div
                data-testid="floating-edit-nudge-pad"
                className="flex items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5"
                dir="ltr"
              >
                <button
                  type="button"
                  data-testid="nudge-left-btn"
                  aria-label={`${t.nudgeVertexTitle} Left`}
                  onClick={() => handleDispatchNudge(-nudgeStepPx, 0)}
                  className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[26px] sm:min-w-[28px]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="nudge-up-btn"
                  aria-label={`${t.nudgeVertexTitle} Up`}
                  onClick={() => handleDispatchNudge(0, -nudgeStepPx)}
                  className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[26px] sm:min-w-[28px]"
                >
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="nudge-down-btn"
                  aria-label={`${t.nudgeVertexTitle} Down`}
                  onClick={() => handleDispatchNudge(0, nudgeStepPx)}
                  className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[26px] sm:min-w-[28px]"
                >
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="nudge-right-btn"
                  aria-label={`${t.nudgeVertexTitle} Right`}
                  onClick={() => handleDispatchNudge(nudgeStepPx, 0)}
                  className="flex min-h-[38px] min-w-[34px] items-center justify-center rounded text-[#CBD5E1] hover:bg-[#1B2430] hover:text-[#00E5FF] sm:min-h-[26px] sm:min-w-[28px]"
                >
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  data-testid="nudge-step-toggle"
                  onClick={() => setNudgeStepPx((s) => (s === 1 ? 5 : 1))}
                  className="font-mono-tabular min-h-[38px] rounded px-2 text-[10px] font-bold text-[#F59E0B] hover:bg-[#1B2430] whitespace-nowrap sm:min-h-[26px] sm:px-1.5"
                >
                  {nudgeStepPx === 1 ? t.nudgeStepFine : t.nudgeStepCoarse}
                </button>
              </div>
            )}
          </div>
        )}

        <div className="ms-auto flex shrink-0 items-center gap-1">
          {item.type === 'CURVE' && item.points.length >= 2 && onTransformCurve && (
            <div className="flex items-center gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
              {!item.curveMeta?.closed && item.points.length === 3 && (
                <button
                  type="button"
                  data-testid="floating-edit-curve-flip"
                  onClick={() => onTransformCurve(item.id, 'FLIP')}
                  className="flex min-h-[36px] items-center gap-1 rounded px-2 text-[11px] font-semibold text-[#00E5FF] hover:bg-[#1B2430] whitespace-nowrap sm:min-h-[26px] sm:px-1.5"
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.measureArcFlipBtn}</span>
                </button>
              )}
              <button
                type="button"
                data-testid="floating-edit-curve-90"
                onClick={() => onTransformCurve(item.id, 'SET_90')}
                className="font-mono-tabular min-h-[36px] rounded px-2 text-[11px] font-bold text-[#34D399] hover:bg-[#1B2430] whitespace-nowrap sm:min-h-[26px] sm:px-1.5"
              >
                90°
              </button>
              <button
                type="button"
                data-testid="floating-edit-curve-180"
                onClick={() => onTransformCurve(item.id, 'SET_180')}
                className="font-mono-tabular min-h-[36px] rounded px-2 text-[11px] font-bold text-[#38BDF8] hover:bg-[#1B2430] whitespace-nowrap sm:min-h-[26px] sm:px-1.5"
              >
                180°
              </button>
              <button
                type="button"
                data-testid="floating-edit-curve-360"
                onClick={() => onTransformCurve(item.id, 'SET_360')}
                className="font-mono-tabular min-h-[36px] rounded px-2 text-[11px] font-bold text-[#A78BFA] hover:bg-[#1B2430] whitespace-nowrap sm:min-h-[26px] sm:px-1.5"
              >
                360°
              </button>
            </div>
          )}

          {item.type === 'CURVE' &&
            !item.curveMeta?.closed &&
            onUpdateMeasurementFields && (
              <label className="flex items-center gap-1 rounded-lg border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[10px] text-[#94A3B8]">
                <span className="whitespace-nowrap">{t.measureHeelWidthLabel}</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={50}
                  dir="ltr"
                  data-testid="floating-edit-curve-width-input"
                  value={item.curveMeta?.ductWidthMm ?? ''}
                  placeholder="mm"
                  onChange={(e) => {
                    const val = e.target.value ? Number(e.target.value) : undefined;
                    onUpdateMeasurementFields(item.id, {
                      curveMeta: {
                        ...(item.curveMeta ?? { kind: 'ARC', closed: false }),
                        ductWidthMm: val && val > 0 ? val : undefined,
                      },
                    });
                  }}
                  className="font-mono-tabular w-14 bg-transparent text-end text-[11px] font-semibold text-[#34D399] placeholder-[#475569] outline-none"
                />
              </label>
            )}

          {!item.clearanceMeta &&
            item.points.length >= 2 &&
            (item.type === 'DISTANCE' || (item.type === 'CURVE' && !item.curveMeta?.closed)) &&
            onOpenEditDuctSpecs && (
              <button
                type="button"
                data-testid="inspector-edit-duct-btn"
                onClick={() => onOpenEditDuctSpecs(item)}
                className="font-mono-tabular flex min-h-[40px] items-center gap-1 rounded-lg border border-[#F59E0B]/55 bg-[#F59E0B]/15 px-2.5 text-[11px] font-semibold text-[#F59E0B] hover:bg-[#F59E0B]/25 whitespace-nowrap sm:min-h-[28px] sm:px-2"
              >
                <Wind className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{ductSizeBadge ?? t.editBarDuctShortBtn}</span>
              </button>
            )}

          {item.ductMeta?.tracedFromLineMode === 'OUTER_EDGE' && onFlipConvertedDuctEdge && (
            <button
              type="button"
              data-testid="floating-edit-flip-duct-edge"
              onClick={() => onFlipConvertedDuctEdge(item)}
              className="flex min-h-[40px] items-center gap-1 rounded-lg border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-2.5 text-[11px] font-semibold text-[#00E5FF] hover:bg-[#00E5FF]/25 whitespace-nowrap sm:min-h-[28px] sm:px-2"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.ductFlipSideBtn}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="floating-edit-style-btn"
            aria-expanded={styleOpen}
            onClick={() => setStyleOpen((v) => !v)}
            className={`flex min-h-[40px] items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold whitespace-nowrap sm:min-h-[28px] sm:px-2 ${
              styleOpen
                ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:text-[#F1F5F9]'
            }`}
          >
            <Palette className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.editBarStyleBtn}</span>
          </button>

          <button
            type="button"
            data-testid="floating-edit-delete-item"
            aria-label={t.deleteMeasurement}
            onClick={() => onDeleteItem(item.id)}
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg bg-[#FB7185]/15 px-2 text-[#FB7185] hover:bg-[#FB7185]/25 sm:min-h-[28px] sm:min-w-[28px]"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Row 3 (General DISTANCE only): Segment Level / Size / Shape / EL Ref quick inputs + Auto Offset / Elbow / Reducer detection */}
      {item.type === 'DISTANCE' &&
        !item.ductMeta &&
        !item.clearanceMeta &&
        generalSegCount > 0 &&
        onUpdateMeasurementFields && (
          <div
            data-testid="floating-edit-general-seg-specs"
            className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-[#243040]/70 pt-1.5 text-[10.5px]"
          >
            <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] px-1 py-0.5">
              {generalSegCount > 1 && (
                <button
                  type="button"
                  data-testid="floating-edit-general-prev-seg"
                  aria-label="Previous segment"
                  onClick={() =>
                    handleSelectStepVertex(
                      (focusedGeneralSegIdx - 1 + generalSegCount) % generalSegCount
                    )
                  }
                  className="rounded px-0.5 text-[#CBD5E1] hover:bg-[#1B2430]"
                >
                  <ChevronLeft className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
              <span className="font-mono-tabular px-0.5 font-bold text-[#38BDF8]">
                S{focusedGeneralSegIdx + 1}/{generalSegCount}
              </span>
              {generalSegCount > 1 && (
                <button
                  type="button"
                  data-testid="floating-edit-general-next-seg"
                  aria-label="Next segment"
                  onClick={() =>
                    handleSelectStepVertex((focusedGeneralSegIdx + 1) % generalSegCount)
                  }
                  className="rounded px-0.5 text-[#CBD5E1] hover:bg-[#1B2430]"
                >
                  <ChevronRight className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="floating-edit-general-shape-btn"
              onClick={() => {
                const nextShape: 'RECTANGULAR' | 'ROUND' | 'FLEX' =
                  focusedGeneralShape === 'RECTANGULAR'
                    ? 'ROUND'
                    : focusedGeneralShape === 'ROUND'
                      ? 'FLEX'
                      : 'RECTANGULAR';
                const nextRound = nextShape === 'ROUND' || nextShape === 'FLEX';
                updateFocusedGeneralSpec({
                  shape: nextShape,
                  ...(nextRound
                    ? {
                        diameterMm:
                          focusedGeneralSpec?.diameterMm ?? focusedGeneralSpec?.widthMm,
                        widthMm: undefined,
                        heightMm: undefined,
                      }
                    : {
                        widthMm:
                          focusedGeneralSpec?.widthMm ?? focusedGeneralSpec?.diameterMm,
                        diameterMm: undefined,
                      }),
                });
              }}
              className="font-mono-tabular rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[10px] font-bold text-[#00E5FF] hover:border-[#00E5FF]/50"
            >
              {focusedGeneralShape === 'ROUND'
                ? 'RND'
                : focusedGeneralShape === 'FLEX'
                  ? 'FLX'
                  : 'RECT'}
            </button>

            {focusedGeneralIsRound ? (
              <label className="flex items-center gap-1 rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[#94A3B8]">
                <span className="whitespace-nowrap">Ø</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={dimUnit === 'cm' ? 5 : 50}
                  dir="ltr"
                  data-testid="floating-edit-general-dia-input"
                  value={
                    focusedGeneralSpec?.diameterMm !== undefined
                      ? Math.round(focusedGeneralSpec.diameterMm / dimFactor)
                      : ''
                  }
                  placeholder={`Ø ${dimUnit}`}
                  onChange={(e) => {
                    const val = e.target.value ? Number(e.target.value) : undefined;
                    updateFocusedGeneralSpec({
                      diameterMm:
                        val && val > 0 ? Math.round(val * dimFactor) : undefined,
                    });
                  }}
                  className="font-mono-tabular w-14 bg-transparent text-end text-[11px] font-semibold text-[#F1F5F9] placeholder-[#475569] outline-none"
                />
              </label>
            ) : (
              <label className="flex items-center gap-1 rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[#94A3B8]">
                <span className="whitespace-nowrap">W×H</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={dimUnit === 'cm' ? 5 : 50}
                  dir="ltr"
                  data-testid="floating-edit-general-width-input"
                  value={
                    focusedGeneralSpec?.widthMm !== undefined
                      ? Math.round(focusedGeneralSpec.widthMm / dimFactor)
                      : ''
                  }
                  placeholder="W"
                  onChange={(e) => {
                    const val = e.target.value ? Number(e.target.value) : undefined;
                    updateFocusedGeneralSpec({
                      widthMm: val && val > 0 ? Math.round(val * dimFactor) : undefined,
                    });
                  }}
                  className="font-mono-tabular w-12 bg-transparent text-end text-[11px] font-semibold text-[#F1F5F9] placeholder-[#475569] outline-none"
                />
                <span className="text-[#475569]">×</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step={dimUnit === 'cm' ? 5 : 50}
                  dir="ltr"
                  data-testid="floating-edit-general-height-input"
                  value={
                    focusedGeneralSpec?.heightMm !== undefined
                      ? Math.round(focusedGeneralSpec.heightMm / dimFactor)
                      : ''
                  }
                  placeholder="H"
                  onChange={(e) => {
                    const val = e.target.value ? Number(e.target.value) : undefined;
                    updateFocusedGeneralSpec({
                      heightMm: val && val > 0 ? Math.round(val * dimFactor) : undefined,
                    });
                  }}
                  className="font-mono-tabular w-12 bg-transparent text-end text-[11px] font-semibold text-[#F1F5F9] placeholder-[#475569] outline-none"
                />
              </label>
            )}

            <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] px-1 py-0.5 text-[#94A3B8]">
              <button
                type="button"
                data-testid="floating-edit-general-el-ref"
                onClick={() => {
                  const nextRef =
                    focusedGeneralElRef === 'BOP'
                      ? 'CL'
                      : focusedGeneralElRef === 'CL'
                        ? 'TOP'
                        : 'BOP';
                  updateFocusedGeneralSpec({ elevationRef: nextRef });
                }}
                className="font-mono-tabular rounded px-1 text-[9.5px] font-bold text-[#F59E0B] hover:bg-[#1B2430]"
              >
                {focusedGeneralElRef}
              </button>
              <input
                type="number"
                inputMode="decimal"
                step={dimUnit === 'cm' ? 5 : 50}
                dir="ltr"
                data-testid="floating-edit-general-el-input"
                value={
                  focusedGeneralSpec?.elevationMm !== undefined
                    ? Math.round(focusedGeneralSpec.elevationMm / dimFactor)
                    : ''
                }
                placeholder={`EL ${dimUnit}`}
                onChange={(e) => {
                  const val = e.target.value !== '' ? Number(e.target.value) : undefined;
                  updateFocusedGeneralSpec({
                    elevationMm:
                      val !== undefined && Number.isFinite(val)
                        ? Math.round(val * dimFactor)
                        : undefined,
                  });
                }}
                className="font-mono-tabular w-16 bg-transparent text-end text-[11px] font-semibold text-[#F1F5F9] placeholder-[#475569] outline-none"
              />
            </div>

            {focusedGeneralHasOffset && (
              <div className="flex items-center gap-0.5 rounded border border-[#A78BFA]/45 bg-[#0B0F14] p-0.5">
                {([30, 45, 60, 90] as const).map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    data-testid={`floating-edit-general-offset-angle-${deg}`}
                    aria-pressed={Math.round(focusedGeneralOffsetAngle) === deg}
                    onClick={() => updateFocusedGeneralSpec({ offsetElbowAngleDeg: deg })}
                    className={`font-mono-tabular rounded px-1.5 py-0.5 text-[10px] font-bold transition-colors ${
                      Math.round(focusedGeneralOffsetAngle) === deg
                        ? 'bg-[#A78BFA] text-[#0B0F14]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {deg}°
                  </button>
                ))}
              </div>
            )}

            {generalFittings?.hasAnyFitting && (
              <span
                data-testid="floating-edit-general-fitting-summary"
                className="font-mono-tabular ms-auto font-semibold text-[#34D399]"
              >
                {generalFittings.summaryText}
              </span>
            )}
          </div>
        )}

      {/* Row 4 (Grouped Measurements & Reducers): Group Identity + Reducer Level Toggle (Top Straight / Middle / Bottom Straight) */}
      {(item.groupMeta || generalFittings?.segments.some((s) => s.fittingKind === 'REDUCER')) &&
        !item.ductMeta &&
        !item.clearanceMeta &&
        onUpdateMeasurementFields && (
          <div
            data-testid="floating-edit-group-reducer-bar"
            className="mt-1.5 flex flex-wrap items-center gap-2 border-t border-[#243040]/70 pt-1.5 text-[10.5px]"
          >
            {item.groupMeta && (
              <span className="font-semibold text-[#38BDF8]" dir="auto">
                {item.groupMeta.groupName} · {item.groupMeta.partCode}
              </span>
            )}
            {(item.groupMeta?.reducerAlignment ||
              item.groupMeta?.transitionFromSpec ||
              item.segmentCurves?.some((c) => c.kind === 'REDUCER') ||
              generalFittings?.segments.some((s) => s.fittingKind === 'REDUCER')) && (
              <div className="ms-auto flex items-center gap-1">
                <span className="text-[#94A3B8] whitespace-nowrap">{t.reducerAlignLabel}:</span>
                {(
                  [
                    { id: 'FLAT_TOP', label: t.reducerAlignFlatTop },
                    { id: 'MIDDLE', label: t.reducerAlignMiddle },
                    { id: 'FLAT_BOTTOM', label: t.reducerAlignFlatBottom },
                  ] as const
                ).map((opt) => {
                  const curAlign: DuctReducerAlignment =
                    item.groupMeta?.reducerAlignment ??
                    item.segmentCurves?.find((c) => c.kind === 'REDUCER')?.reducerAlignment ??
                    item.segmentSpecs?.find((s) => s.reducerAlignment)?.reducerAlignment ??
                    'MIDDLE';
                  const active = curAlign === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`floating-edit-reducer-align-${opt.id.toLowerCase()}`}
                      onClick={() => {
                        const nextSpecs = item.segmentSpecs?.map((s) =>
                          s.autoDetectedKind === 'REDUCER' || s.reducerAlignment
                            ? { ...s, reducerAlignment: opt.id }
                            : s
                        );
                        const nextCurves = item.segmentCurves?.map((c) =>
                          c.kind === 'REDUCER' ? { ...c, reducerAlignment: opt.id } : c
                        );
                        const nextGroupMeta = item.groupMeta
                          ? { ...item.groupMeta, reducerAlignment: opt.id }
                          : undefined;
                        let nextLabel = item.label;
                        if (nextGroupMeta?.isAutoNamed && nextGroupMeta.carriedSpec) {
                          nextLabel = formatSmartGroupMeasurementLabel({
                            groupName: nextGroupMeta.groupName,
                            partCode: nextGroupMeta.partCode ?? `R${nextGroupMeta.seqIndex}`,
                            itemType: item.type,
                            isOpenElbow: item.type === 'CURVE' && !item.curveMeta?.closed,
                            spec: nextGroupMeta.carriedSpec,
                            transition: nextGroupMeta.transitionFromSpec
                              ? {
                                  fromSpec: nextGroupMeta.transitionFromSpec,
                                  toSpec: nextGroupMeta.carriedSpec,
                                  isReducer: true,
                                  reducerAlignment: opt.id,
                                  isOffset: Boolean(nextGroupMeta.offsetDirection),
                                  offsetDirection: nextGroupMeta.offsetDirection,
                                  offsetDepthMm: nextGroupMeta.offsetDepthMm,
                                  alignmentReason:
                                    opt.id === 'FLAT_TOP'
                                      ? 'TOP_FLUSH'
                                      : opt.id === 'FLAT_BOTTOM'
                                        ? 'BOTTOM_FLUSH'
                                        : 'CENTER_ALIGNED',
                                }
                              : undefined,
                            language,
                            dimUnit: displayUnit === 'cm' ? 'cm' : 'mm',
                          });
                        }
                        onUpdateMeasurementFields(item.id, {
                          ...(nextSpecs ? { segmentSpecs: nextSpecs } : {}),
                          ...(nextCurves ? { segmentCurves: nextCurves } : {}),
                          ...(nextGroupMeta ? { groupMeta: nextGroupMeta } : {}),
                          ...(nextLabel !== item.label ? { label: nextLabel } : {}),
                        });
                      }}
                      className={`rounded px-2 py-0.5 text-[10px] font-semibold whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#F59E0B] text-[#0B0F14]'
                          : 'bg-[#0B0F14] text-[#94A3B8] hover:bg-[#1C2632] hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

      {/* Row 3 (Clearance Measurements): Live Verdict, Rule Preset, Min Gap Override, 3D Z-Check & Fix Note */}
      {item.clearanceMeta && onUpdateMeasurementFields && (() => {
        const cm = item.clearanceMeta!;
        const liveGapMm = resolveLiveClearanceGapMm(item, calibration, pageWidthPx, pageHeightPx);
        const effMinMm = resolveEffectiveMinClearanceMm(cm, DEFAULT_MIN_CLEARANCE_MM);
        const evalRes =
          liveGapMm !== undefined || cm.isVerticalClash
            ? evaluateClearanceStatus(liveGapMm, effMinMm, undefined, Boolean(cm.isVerticalClash))
            : null;
        const statusStyle = evalRes ? getClearanceStatusStyle(evalRes.status) : null;
        const statusWord =
          evalRes?.status === 'PASS'
            ? `✓ ${t.clearancePassLabel}`
            : evalRes?.status === 'WARN'
              ? `⚠ ${t.clearanceWarnLabel}`
              : evalRes?.status === 'CLASH'
                ? evalRes.isVerticalClash
                  ? `✕ ${t.clearanceZClashLabel}`
                  : `✕ ${t.clearanceClashLabel}`
                : null;
        const deltaWord =
          evalRes?.status === 'CLASH' && evalRes.deficitMm !== undefined && !evalRes.isVerticalClash
            ? `-${Math.round(evalRes.deficitMm)}mm`
            : evalRes && (evalRes.status === 'PASS' || evalRes.status === 'WARN') && evalRes.marginMm !== undefined
              ? `+${Math.round(evalRes.marginMm)}mm`
              : null;
        const srcSurface = cm.sourceLabel || t.clearanceSurfaceNames[cm.sourceKind];
        const tgtSurface = cm.targetLabel || t.clearanceSurfaceNames[cm.targetKind];

        return (
          <div
            data-testid="floating-edit-clearance-bar"
            className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-[#243040]/70 pt-1.5 text-[10.5px]"
          >
            {statusWord && evalRes && statusStyle && evalRes.status !== 'UNRATED' && (
              <span
                data-testid="floating-edit-clearance-status"
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-bold whitespace-nowrap ${statusStyle.bg} ${statusStyle.border} ${statusStyle.text}`}
              >
                <span>{statusWord}</span>
                {deltaWord && (
                  <span dir="ltr" className="font-mono-tabular opacity-95">
                    {deltaWord}
                  </span>
                )}
              </span>
            )}

            <span className="max-w-[160px] truncate text-[#94A3B8]">
              {srcSurface} ↔ {tgtSurface}
            </span>

            <select
              data-testid="floating-edit-clearance-rule"
              aria-label={t.clearanceRulePresetLabel}
              value={cm.rulePreset ?? 'WALL_DUCT'}
              onChange={(e) => {
                const nextPreset = e.target.value as ClearanceRulePreset;
                const nextMin =
                  nextPreset !== 'CUSTOM'
                    ? CLEARANCE_RULE_PRESETS[nextPreset].defaultMinMm
                    : cm.minClearanceMm ?? DEFAULT_MIN_CLEARANCE_MM;
                onUpdateMeasurementFields(item.id, {
                  clearanceMeta: {
                    ...cm,
                    rulePreset: nextPreset,
                    minClearanceMm: nextMin,
                  },
                });
              }}
              className="min-h-[34px] rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#00E5FF] outline-none sm:min-h-[26px]"
            >
              {(
                ['WALL_DUCT', 'DUCT_DUCT', 'ACCESS_SIDE', 'VERTICAL_Z', 'CUSTOM'] as const
              ).map((rp) => (
                <option key={rp} value={rp}>
                  {t.clearanceRuleShortNames[rp]}
                </option>
              ))}
            </select>

            <label className="flex items-center gap-1 rounded border border-[#243040] bg-[#0B0F14] px-1.5 py-0.5 text-[#94A3B8]">
              <span className="whitespace-nowrap">{t.minClearanceLabel}</span>
              <input
                type="number"
                inputMode="numeric"
                min={5}
                max={5000}
                step={5}
                dir="ltr"
                data-testid="floating-edit-clearance-min-input"
                value={effMinMm}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (!Number.isFinite(val) || val <= 0) return;
                  onUpdateMeasurementFields(item.id, {
                    clearanceMeta: {
                      ...cm,
                      rulePreset: 'CUSTOM',
                      minClearanceMm: normalizeMinClearanceMm(val),
                    },
                  });
                }}
                className="font-mono-tabular min-h-[28px] w-14 bg-transparent text-end text-[11px] font-bold text-[#00E5FF] outline-none sm:min-h-0"
              />
              <span className="text-[10px]">mm</span>
            </label>

            {cm.verticalGapMm !== undefined && (
              <span
                dir="ltr"
                className={`font-mono-tabular font-semibold ${
                  cm.isVerticalClash ? 'text-[#FB7185]' : 'text-[#38BDF8]'
                }`}
              >
                Z {cm.verticalGapMm >= 0 ? `+${cm.verticalGapMm}` : cm.verticalGapMm}mm
              </span>
            )}

            <input
              type="text"
              dir="auto"
              data-testid="floating-edit-clearance-fixnote"
              value={cm.fixNote ?? ''}
              placeholder={t.clearanceFixNotePlaceholder}
              onChange={(e) => {
                onUpdateMeasurementFields(item.id, {
                  clearanceMeta: {
                    ...cm,
                    fixNote: e.target.value || undefined,
                  },
                });
              }}
              className="min-h-[34px] min-w-[140px] flex-1 rounded border border-[#243040] bg-[#0B0F14] px-2 py-0.5 text-[11px] text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-[26px]"
            />
          </div>
        );
      })()}

      {/* Row 3 (Angle Measurements): Span Mode (Interior / Supplement / Reflex >180°), Precision, Slope % */}
      {item.type === 'ANGLE' && item.points.length >= 3 && onUpdateMeasurementFields && (
        <div
          data-testid="floating-edit-angle-bar"
          className="mt-1.5 flex flex-wrap items-center gap-1.5 border-t border-[#243040]/70 pt-1.5 text-[10.5px]"
        >
          <div className="flex items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
            {(
              [
                { id: 'INTERIOR', label: t.angleSpanInterior, testId: 'floating-edit-angle-span-interior' },
                { id: 'SUPPLEMENT', label: t.angleSpanSupplement, testId: 'floating-edit-angle-span-supplement' },
                { id: 'REFLEX', label: t.angleSpanReflex, testId: 'floating-edit-angle-span-reflex' },
              ] as const
            ).map((opt) => {
              const curSpan = item.angleMeta?.spanMode ?? 'INTERIOR';
              const active = curSpan === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={opt.testId}
                  aria-pressed={active}
                  onClick={() =>
                    onUpdateMeasurementFields(item.id, {
                      angleMeta: {
                        ...(item.angleMeta ?? {}),
                        spanMode: opt.id,
                      },
                    })
                  }
                  className={`font-mono-tabular min-h-[34px] rounded px-2 py-0.5 font-semibold whitespace-nowrap transition-colors sm:min-h-[24px] ${
                    active
                      ? 'bg-[#FB7185] text-[#0B0F14]'
                      : 'text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="floating-edit-angle-precision"
            aria-pressed={(item.angleMeta?.precisionDecimals ?? 1) === 2}
            onClick={() =>
              onUpdateMeasurementFields(item.id, {
                angleMeta: {
                  ...(item.angleMeta ?? {}),
                  precisionDecimals: item.angleMeta?.precisionDecimals === 2 ? 1 : 2,
                },
              })
            }
            className={`font-mono-tabular min-h-[34px] rounded-lg border px-2 py-0.5 font-semibold whitespace-nowrap transition-colors sm:min-h-[26px] ${
              item.angleMeta?.precisionDecimals === 2
                ? 'border-[#38BDF8] bg-[#38BDF8]/18 text-[#38BDF8]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {item.angleMeta?.precisionDecimals === 2 ? '0.01°' : '0.1°'}
          </button>

          <button
            type="button"
            data-testid="floating-edit-angle-slope"
            aria-pressed={Boolean(item.angleMeta?.showSlopePct)}
            onClick={() =>
              onUpdateMeasurementFields(item.id, {
                angleMeta: {
                  ...(item.angleMeta ?? {}),
                  showSlopePct: !item.angleMeta?.showSlopePct,
                },
              })
            }
            className={`min-h-[34px] rounded-lg border px-2 py-0.5 font-semibold whitespace-nowrap transition-colors sm:min-h-[26px] ${
              item.angleMeta?.showSlopePct
                ? 'border-[#34D399] bg-[#34D399]/18 text-[#34D399]'
                : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {t.angleSlopeBtn}
          </button>
        </div>
      )}
    </aside>
  );
};
