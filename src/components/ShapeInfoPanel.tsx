import React, { useEffect, useMemo, useState } from 'react';
import { Circle, Eye, EyeOff, Focus, GitBranch, Info, ListPlus, Pentagon, Ruler, Scale, X } from 'lucide-react';
import {
  AppLanguage,
  CadLayerInfo,
  InspectedVectorTarget,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { buildShapeBreakdown } from '../utils/cadGeometry';

interface ShapeInfoPanelProps {
  target: InspectedVectorTarget | null;
  language: AppLanguage;
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  displayUnit: MeasurementUnit;
  layers?: CadLayerInfo[];
  hiddenLayerIndices: ReadonlySet<number>;
  isolatedLayerIndex: number | null;
  onHighlightEdge: (edgeIndex: number | null) => void;
  onToggleClosed?: () => void;
  onMeasureDistance: (points: NormalizedPoint[], label?: string) => void;
  onMeasureArea: (points: NormalizedPoint[], label?: string) => void;
  onSetAsScale: (p1: NormalizedPoint, p2: NormalizedPoint) => void;
  onIsolateLayer: (layerIndex: number) => void;
  onToggleLayer: (layerIndex: number) => void;
  onTakeoffLayer?: (layerIndex: number) => void;
  onClose: () => void;
}

export const ShapeInfoPanel: React.FC<ShapeInfoPanelProps> = ({
  target,
  language,
  pageWidthPx,
  pageHeightPx,
  calibration,
  displayUnit,
  layers,
  hiddenLayerIndices,
  isolatedLayerIndex,
  onHighlightEdge,
  onToggleClosed,
  onMeasureDistance,
  onMeasureArea,
  onSetAsScale,
  onIsolateLayer,
  onToggleLayer,
  onTakeoffLayer,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const [selectedEdgeIdx, setSelectedEdgeIdx] = useState<number | null>(null);

  useEffect(() => {
    setSelectedEdgeIdx(null);
    onHighlightEdge(null);
  }, [target?.id, onHighlightEdge]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, onClose]);

  const breakdown = useMemo(() => {
    if (!target) return null;
    return buildShapeBreakdown(
      target.points,
      target.closed,
      target.sourceKind,
      pageWidthPx,
      pageHeightPx,
      calibration,
      displayUnit,
      language,
      target.layerIndex,
      layers
    );
  }, [
    target,
    pageWidthPx,
    pageHeightPx,
    calibration,
    displayUnit,
    language,
    layers,
  ]);

  if (!target || !breakdown) return null;

  const scaleEdgeIndex =
    selectedEdgeIdx !== null && breakdown.edges[selectedEdgeIdx]
      ? selectedEdgeIdx
      : breakdown.longestEdgeIndex;
  const scaleEdge = breakdown.edges[scaleEdgeIndex];

  const layer = breakdown.layer;
  const isLayerHidden = layer ? hiddenLayerIndices.has(layer.index) : false;
  const isLayerIsolated = layer ? isolatedLayerIndex === layer.index : false;
  const layerSwatch =
    layer && layer.color.toLowerCase() === '#111827' ? '#F1F5F9' : layer?.color;

  return (
    <>
      <div
        className="fixed inset-0 z-30 bg-black/45 sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        data-testid="shape-info-panel"
        aria-label={t.shapeInfoTitle}
        onPointerDown={(e) => e.stopPropagation()}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[75dvh] flex-col overflow-hidden rounded-t-2xl border-t border-[#00E5FF]/50 bg-[#131A22]/98 shadow-2xl backdrop-blur-sm sm:absolute sm:inset-x-auto sm:bottom-4 sm:end-4 sm:z-30 sm:max-h-[76vh] sm:w-[356px] sm:rounded-xl sm:border"
      >
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        {/* Header */}
        <div className="flex items-start justify-between gap-2 border-b border-[#243040] px-4 py-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <Info className="h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
              <h3 className="truncate text-xs font-semibold text-[#F1F5F9]">
                {target.title || t.shapeKinds[breakdown.sourceKind]}
              </h3>
            </div>
            <p className="font-mono-tabular truncate text-[11px] text-[#94A3B8]">
              {t.shapeKinds[breakdown.sourceKind]} · {breakdown.vertexCount} {t.shapeVerticesLabel} ·{' '}
              {breakdown.segmentCount} {t.shapeSegmentsLabel} · {breakdown.bboxWidthText} ×{' '}
              {breakdown.bboxHeightText}
              {target.bridgedGaps && target.bridgedGaps.length > 0 && (
                <span className="text-[#F59E0B]">
                  {' '}
                  · {t.shapeBridgedGaps(target.bridgedGaps.length)}
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.cancel}
            className="flex min-h-[38px] min-w-[38px] shrink-0 items-center justify-center rounded-lg p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
          >
            <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3 text-xs">
          {/* Primary Readout */}
          <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#243040] bg-[#0B0F14]/90 p-2.5">
            <div>
              <div className="text-[11px] text-[#94A3B8]">
                {breakdown.closed ? t.perimeterLabel : t.distanceLabel}
              </div>
              <div
                data-testid="shape-info-total-length"
                className="font-mono-tabular mt-0.5 text-sm font-bold text-[#00E5FF]"
              >
                {breakdown.totalLengthText}
              </div>
            </div>
            {breakdown.areaText ? (
              <div>
                <div className="text-[11px] text-[#94A3B8]">{t.areaLabel}</div>
                <div
                  data-testid="shape-info-area"
                  className="font-mono-tabular mt-0.5 text-sm font-bold text-[#34D399]"
                >
                  {breakdown.areaText}
                </div>
              </div>
            ) : (
              <div>
                <div className="text-[11px] text-[#94A3B8]">{t.shapeBoundsLabel}</div>
                <div className="font-mono-tabular mt-0.5 text-xs font-semibold text-[#CBD5E1]">
                  {breakdown.bboxWidthText} × {breakdown.bboxHeightText}
                </div>
              </div>
            )}
          </div>

          {/* Analytical Curve Metrics (Circle / Arc Radius, Diameter & Sweep Angle) */}
          {breakdown.curveMetrics && (
            <div
              data-testid="shape-info-curve-metrics"
              className="grid grid-cols-2 gap-2 rounded-lg border border-[#34D399]/35 bg-[#0B0F14]/90 p-2.5 sm:grid-cols-3"
            >
              <div>
                <div className="text-[11px] text-[#94A3B8]">{t.shapeRadiusLabel}</div>
                <div
                  data-testid="shape-info-radius"
                  className="font-mono-tabular mt-0.5 text-xs font-bold text-[#34D399]"
                >
                  {breakdown.curveMetrics.radiusText}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[#94A3B8]">{t.shapeDiameterLabel}</div>
                <div
                  data-testid="shape-info-diameter"
                  className="font-mono-tabular mt-0.5 text-xs font-bold text-[#00E5FF]"
                >
                  {breakdown.curveMetrics.diameterText}
                </div>
              </div>
              {breakdown.curveMetrics.sweepAngleDeg !== undefined && (
                <div className="col-span-2 sm:col-span-1">
                  <div className="text-[11px] text-[#94A3B8]">{t.shapeSweepAngleLabel}</div>
                  <div
                    data-testid="shape-info-sweep-angle"
                    className="font-mono-tabular mt-0.5 text-xs font-bold text-[#F59E0B]"
                  >
                    {breakdown.curveMetrics.sweepAngleDeg.toFixed(1)}°
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Close Loop / Open Path toggle when tracing or multi-vertex path */}
          {onToggleClosed && target.points.length >= 3 && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#243040] bg-[#0B0F14]/75 px-3 py-2">
              <div className="min-w-0 text-[11px]">
                <span className="font-medium text-[#CBD5E1]">
                  {target.traceVerifying
                    ? t.aiTraceVerifying
                    : target.traceVerified
                      ? t.aiTraceVerified
                      : target.isTraceResult
                        ? t.aiTraceLocalOnly
                        : t.shapeKinds[breakdown.sourceKind]}
                </span>
                {target.bridgedGaps && target.bridgedGaps.length > 0 && (
                  <span className="font-mono-tabular ms-1.5 text-[#F59E0B]">
                    · {t.shapeBridgedGaps(target.bridgedGaps.length)}
                  </span>
                )}
              </div>
              <button
                type="button"
                data-testid="shape-info-toggle-closed-btn"
                onClick={onToggleClosed}
                className="flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-[#A78BFA]/50 bg-[#A78BFA]/15 px-2.5 text-[11px] font-semibold text-[#A78BFA] transition-colors hover:bg-[#A78BFA]/25 whitespace-nowrap sm:min-h-[28px]"
              >
                <GitBranch className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>
                  {target.closed ? t.shapeToggleOpenPath : t.shapeToggleCloseLoop}
                </span>
              </button>
            </div>
          )}

          {/* Optional AI Reasoning */}
          {target.aiReason && (
            <div className="rounded-lg border border-[#A78BFA]/35 bg-[#A78BFA]/10 px-3 py-2 text-[11px] leading-relaxed text-[#E2E8F0]">
              <span className="font-semibold text-[#A78BFA]">
                {target.isTraceResult ? t.aiTracePathBtn : t.aiSelectLineBtn}:{' '}
              </span>
              <span>{target.aiReason}</span>
              {target.aiConfidence !== undefined && (
                <span className="font-mono-tabular ms-1.5 text-[#94A3B8]">
                  ({t.aiSelectConfidence(Math.round(target.aiConfidence * 100))})
                </span>
              )}
            </div>
          )}

          {/* CAD Layer Row & Quick Actions */}
          {layer && (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#243040] bg-[#0B0F14]/75 px-3 py-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  className="h-3.5 w-3.5 shrink-0 rounded-sm border border-white/25"
                  style={{ backgroundColor: layerSwatch }}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-[#F1F5F9]">{layer.name}</div>
                  <div className="font-mono-tabular text-[11px] text-[#64748B]">
                    {t.shapeLayerLabel} · {layer.entityCount}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {onTakeoffLayer && (
                  <button
                    type="button"
                    data-testid="shape-info-takeoff-layer-btn"
                    title={t.layerTakeoffAllBtn}
                    onClick={() => onTakeoffLayer(layer.index)}
                    className="flex min-h-[36px] items-center gap-1 rounded-lg border border-[#34D399]/50 bg-[#34D399]/15 px-2 text-[11px] font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap sm:min-h-[28px]"
                  >
                    <ListPlus className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{t.layerTakeoffAllBtn}</span>
                  </button>
                )}
                <button
                  type="button"
                  data-testid="shape-info-isolate-layer-btn"
                  onClick={() => onIsolateLayer(layer.index)}
                  className={`flex min-h-[36px] items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors whitespace-nowrap sm:min-h-[28px] ${
                    isLayerIsolated
                      ? 'border-[#FFB300] bg-[#FFB300]/20 text-[#FFB300]'
                      : 'border-[#243040] bg-[#131A22] text-[#CBD5E1] hover:border-[#00E5FF]/60 hover:text-[#00E5FF]'
                  }`}
                >
                  <Focus className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{isLayerIsolated ? t.layersIsolated : t.shapeIsolateLayer}</span>
                </button>
                <button
                  type="button"
                  data-testid="shape-info-toggle-layer-btn"
                  onClick={() => onToggleLayer(layer.index)}
                  className="flex min-h-[36px] items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22] px-2 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:border-[#FB7185]/60 hover:text-[#FB7185] whitespace-nowrap sm:min-h-[28px]"
                >
                  {isLayerHidden ? (
                    <>
                      <Eye className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{t.shapeShowLayer}</span>
                    </>
                  ) : (
                    <>
                      <EyeOff className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{t.shapeHideLayer}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* Per-Segment Edge & Angle Breakdown */}
          {breakdown.edges.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-[#94A3B8]">
                {t.shapeEdgesTitle} ({breakdown.edges.length})
              </div>
              <div
                className="max-h-44 overflow-y-auto rounded-lg border border-[#243040] bg-[#0B0F14]"
                onMouseLeave={() => {
                  if (selectedEdgeIdx === null) onHighlightEdge(null);
                }}
              >
                <table className="w-full text-start text-[11px]">
                  <thead className="sticky top-0 border-b border-[#243040] bg-[#131A22] text-[#94A3B8]">
                    <tr>
                      <th className="px-2.5 py-1.5 text-start font-medium">{t.shapeEdgeCol}</th>
                      <th className="px-2.5 py-1.5 text-start font-medium">{t.shapeLengthCol}</th>
                      <th className="px-2.5 py-1.5 text-end font-medium">{t.shapeAngleCol}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#243040]/50">
                    {breakdown.edges.map((edge) => {
                      const active = selectedEdgeIdx === edge.index;
                      return (
                        <tr
                          key={edge.index}
                          data-testid={`shape-edge-row-${edge.index}`}
                          onMouseEnter={() => onHighlightEdge(edge.index)}
                          onClick={() => {
                            const next = active ? null : edge.index;
                            setSelectedEdgeIdx(next);
                            onHighlightEdge(next);
                          }}
                          className={`cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#00E5FF]/15 text-[#F1F5F9]'
                              : 'text-[#CBD5E1] hover:bg-[#1B2430]/70'
                          }`}
                        >
                          <td className="font-mono-tabular px-2.5 py-1.5 text-[#94A3B8]">
                            #{edge.index + 1}
                          </td>
                          <td className="font-mono-tabular px-2.5 py-1.5 font-semibold">
                            {edge.lengthText}
                          </td>
                          <td className="font-mono-tabular px-2.5 py-1.5 text-end text-[#94A3B8]">
                            {edge.bearingDeg.toFixed(1)}°
                            {edge.turnAngleDeg !== undefined && (
                              <span className="ms-1 text-[#64748B]">
                                ({edge.turnAngleDeg > 0 ? `+${edge.turnAngleDeg}` : edge.turnAngleDeg}°)
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer Quick Measure & Scale Actions */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[#243040] bg-[#0B0F14]/70 px-3 py-2.5 pb-safe sm:pb-2.5">
          <button
            type="button"
            data-testid="shape-info-measure-distance-btn"
            onClick={() =>
              onMeasureDistance(target.points, layer ? layer.name : undefined)
            }
            className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#00E5FF]/15 border border-[#00E5FF]/50 px-2.5 text-xs font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 whitespace-nowrap sm:min-h-[34px]"
          >
            <Ruler className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{t.shapeActionDistance}</span>
          </button>

          {breakdown.closed && target.points.length >= 3 && (
            <button
              type="button"
              data-testid="shape-info-measure-area-btn"
              onClick={() =>
                onMeasureArea(target.points, layer ? layer.name : undefined)
              }
              className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#34D399]/15 border border-[#34D399]/50 px-2.5 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap sm:min-h-[34px]"
            >
              <Pentagon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.shapeActionArea}</span>
            </button>
          )}

          {breakdown.curveMetrics && (
            <>
              <button
                type="button"
                data-testid="shape-info-measure-radius-btn"
                onClick={() =>
                  onMeasureDistance(
                    [breakdown.curveMetrics!.center, breakdown.curveMetrics!.rimPoint],
                    layer ? `${layer.name} (R)` : 'R'
                  )
                }
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#A78BFA]/15 border border-[#A78BFA]/50 px-2.5 text-xs font-semibold text-[#A78BFA] transition-colors hover:bg-[#A78BFA]/25 whitespace-nowrap sm:min-h-[34px]"
              >
                <Circle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.shapeActionRadius}</span>
              </button>
              <button
                type="button"
                data-testid="shape-info-measure-diameter-btn"
                onClick={() =>
                  onMeasureDistance(
                    [breakdown.curveMetrics!.oppositeRimPoint, breakdown.curveMetrics!.rimPoint],
                    layer ? `${layer.name} (Ø)` : 'Ø'
                  )
                }
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#38BDF8]/15 border border-[#38BDF8]/50 px-2.5 text-xs font-semibold text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/25 whitespace-nowrap sm:min-h-[34px]"
              >
                <Ruler className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t.shapeActionDiameter}</span>
              </button>
            </>
          )}

          {scaleEdge && (
            <button
              type="button"
              data-testid="shape-info-set-scale-btn"
              onClick={() => onSetAsScale(scaleEdge.p1, scaleEdge.p2)}
              className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg bg-[#FFB300]/15 border border-[#FFB300]/50 px-2.5 text-xs font-semibold text-[#FFB300] transition-colors hover:bg-[#FFB300]/25 whitespace-nowrap sm:min-h-[34px]"
            >
              <Scale className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{t.shapeActionScale}</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
};
