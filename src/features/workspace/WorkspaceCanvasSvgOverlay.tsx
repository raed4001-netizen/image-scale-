import React from 'react';
import type {
  AiBlueprintAnalysis,
  AiRecognizedShapeItem,
  AiSelectLineResult,
  AppLanguage,
  DuctCenterlineSnapResult,
  DuctFittingGroupRow,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctRunMetadata,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSmartCursorGuide,
  DuctSnapMode,
  DuctVertexEvent,
  FastRecognizedLineResult,
  GiantDuctTraceResult,
  InspectedVectorTarget,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  PdfVectorSegment,
  RenderedPage,
  SmartDetectedHvacSymbol,
  SnapResult,
  ToolMode,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import {
  buildDoubleWallDuctSvgData,
  buildSvgPathWithCurves,
  computeAngleDegrees,
  computePolygonMetrics,
  computePolylineMetrics,
  convertLength,
  formatDistanceLabel,
  formatNumeric,
  VisibleBulkLabelSelection,
} from '../../utils/geometry';
import { formatVisualPolarAngleDeg, HoveredVectorShapeHit } from '../../utils/snapEngine';
import type { LocalPdfMatch } from '../../utils/pdfEngine';
import type {
  CadArcElbowHit,
  CadViewportElbowHighlight,
  SmartDuctDraftAnalysis,
} from '../../utils/smartDuctPathEngine';
import type { ActiveDuctZoneState } from '../../utils/ductSnapAndReducer';
import { resolveRunSectionsWithElevations } from '../../utils/hvacSectionSizingEngine';
import {
  resolveDoubleWallSegmentStartWidths,
  resolveDoubleWallSegmentStartWidthsFromMeta,
} from '../../utils/ductSnapAndReducer';
import {
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from '../../utils/hvacFittingAutoNameInfo';
import {
  ClearanceProbeResult,
  evaluateClearanceStatus,
  getClearanceStatusStyle,
  LockedClearanceSource,
} from '../../utils/clearanceMeasureEngine';
import type { ReducerEndMetaState, SmartDuctDraftMetaState } from '../../components/SmartDuctRunHud';
import type { CrosshairResolvedResult } from '../ductTool/ductAimingHelpers';
import type { FocusedVertexTarget } from '../ductTool/useDuctToolState';
import type { MergedSmartViewportState } from '../ductTool/useDuctViewportScanners';
import {
  DuctDraftOverlayLayer,
  DuctFittingsOverlayLayer,
  DuctGiantTraceHoverLayer,
  DuctLeaderTetherAndMarqueeLayer,
  DuctSmartViewportLayer,
  DuctViewportCadElbowsLayer,
} from '../ductTool/DuctCanvasSvgOverlays';
import { TOOL_COLORS } from './workspaceConstants';

export interface JumpBeaconState {
  pageIndex: number;
  points: NormalizedPoint[];
  centerXNorm: number;
  centerYNorm: number;
  nonce: number;
}

export interface WorkspaceCanvasSvgOverlayProps {
  renderedPage: RenderedPage;
  inv: number;
  language: AppLanguage;
  currentPageIndex: number;
  displayUnit: MeasurementUnit;
  ductDimUnit: 'mm' | 'cm';
  currentCalibration: PageCalibration | undefined;
  viewportWidth: number;
  activeTool: ToolMode;
  ductDrawMode: 'P2P' | 'AUTO';
  ductPlacementMode: DuctPlacementMode;
  ductSnapMode: DuctSnapMode;
  geometrySnapEnabled: boolean;
  hoverMeasureEnabled: boolean;
  showSegmentLengths: boolean;
  preferredStrokeColor: string;
  minClearanceMm: number;
  isScaleSelected: boolean;
  selectedId: string | null;
  activeHoveredMeasurementId: string | null;
  isPanningGesture: boolean;
  isGesturingFast: boolean;
  isDraggingAnyHandle: boolean;
  isCrosshairActive: boolean;
  isTouchPressAiming: boolean;
  isMobileProfile: boolean;
  pendingQuickScale: { p1: NormalizedPoint; p2: NormalizedPoint } | null;
  pendingArcApex: NormalizedPoint | null;
  draftPoints: NormalizedPoint[];
  draftSegmentCurves: DuctSegmentCurve[];
  activeDuctSegments: DuctSegmentSpec[];
  ductDraftSegments: DuctSegmentSpec[];
  ductDraftMeta: SmartDuctDraftMetaState;
  reducerEndMeta: ReducerEndMetaState;
  activeDuctZone: ActiveDuctZoneState;
  smartDuctAnalysis: SmartDuctDraftAnalysis | null;
  mergedDuctEvents: DuctVertexEvent[];
  focusedVertex: FocusedVertexTarget | null;
  focusedDuctSegmentIndex: number | null;
  editingDuctMeasurement: MeasurementItem | null;
  editingDuctMeasurementId: string | null;
  editingLiveDuctMeta: DuctRunMetadata | null;
  currentPageMeasurements: MeasurementItem[];
  bulkLabelPlan: VisibleBulkLabelSelection;
  isAiPanelOpen: boolean;
  localPdfMatches: LocalPdfMatch[];
  aiAnalysis: AiBlueprintAnalysis | null;
  aiSelectResult: AiSelectLineResult | null;
  isAiSelectOpen: boolean;
  aiScannedShapes: AiRecognizedShapeItem[];
  inspectedTarget: InspectedVectorTarget | null;
  highlightedEdgeIndex: number | null;
  ductLeaderPickTargetActive: boolean;
  liveDuctLineInfo: DuctLineInfoSnapshot | null;
  activeLeaderTether: DuctRunMetadata['leaderTagLink'] | null;
  ductBoxMarqueeRect: NormalizedRect | null;
  tagReadMarqueeRect: NormalizedRect | null;
  activeTargetNorm: NormalizedPoint | null;
  activeRawAimNorm: NormalizedPoint | null;
  loupeSnapInfo: SnapResult | null;
  highlightedFittingGroup: DuctFittingGroupRow | null;
  focusedFittingTarget: {
    groupKey: string;
    itemId: string;
    center: NormalizedPoint;
  } | null;
  hoveredCenterline: DuctCenterlineSnapResult | null;
  hoveredShape: HoveredVectorShapeHit | null;
  hoveredSegment: {
    segment: PdfVectorSegment;
    distPx: number;
    t: number;
    recognizedChain?: FastRecognizedLineResult | null;
  } | null;
  hoveredGiantDuct: GiantDuctTraceResult | null;
  hoveredCadArc: { hit: CadArcElbowHit; label: string } | null;
  hoveredCadElbow: { hit: CadViewportElbowHighlight; label: string } | null;
  hoveredSmartSymbol: SmartDetectedHvacSymbol | null;
  activeDuctSmartGuide: DuctSmartCursorGuide | null;
  activeUpcomingStopLabel: string | null;
  viewportCadElbows: CadViewportElbowHighlight[];
  mergedSmartViewport: MergedSmartViewportState;
  smartOverlayFilters: { lines: boolean; symbols: boolean; tags: boolean };
  crosshairResolved: CrosshairResolvedResult;
  activeClearanceProbe: ClearanceProbeResult | null;
  lockedClearanceSource: LockedClearanceSource | null;
  jumpBeacon: JumpBeaconState | null;
  getLayerLabel: (layerIndex?: number) => string;
  formatWidthNormText: (widthNormIso: number) => string;
  focusDuctSegmentForQuickEdit: (
    segmentIndex: number,
    anchorScreen: { x: number; y: number },
    overrideItem?: MeasurementItem
  ) => void;
}

export const WorkspaceCanvasSvgOverlay: React.FC<WorkspaceCanvasSvgOverlayProps> = ({
  renderedPage,
  inv,
  language,
  currentPageIndex,
  displayUnit,
  ductDimUnit,
  currentCalibration,
  viewportWidth,
  activeTool,
  ductDrawMode,
  ductPlacementMode,
  ductSnapMode,
  geometrySnapEnabled,
  hoverMeasureEnabled,
  showSegmentLengths,
  preferredStrokeColor,
  minClearanceMm,
  isScaleSelected,
  selectedId,
  activeHoveredMeasurementId,
  isPanningGesture,
  isGesturingFast,
  isDraggingAnyHandle,
  isCrosshairActive,
  isTouchPressAiming,
  isMobileProfile,
  pendingQuickScale,
  pendingArcApex,
  draftPoints,
  draftSegmentCurves,
  activeDuctSegments,
  ductDraftSegments,
  ductDraftMeta,
  reducerEndMeta,
  activeDuctZone,
  smartDuctAnalysis,
  mergedDuctEvents,
  focusedVertex,
  focusedDuctSegmentIndex,
  editingDuctMeasurement,
  editingDuctMeasurementId,
  editingLiveDuctMeta,
  currentPageMeasurements,
  bulkLabelPlan,
  isAiPanelOpen,
  localPdfMatches,
  aiAnalysis,
  aiSelectResult,
  isAiSelectOpen,
  aiScannedShapes,
  inspectedTarget,
  highlightedEdgeIndex,
  ductLeaderPickTargetActive,
  liveDuctLineInfo,
  activeLeaderTether,
  ductBoxMarqueeRect,
  tagReadMarqueeRect,
  activeTargetNorm,
  activeRawAimNorm,
  loupeSnapInfo,
  highlightedFittingGroup,
  focusedFittingTarget,
  hoveredCenterline,
  hoveredShape,
  hoveredSegment,
  hoveredGiantDuct,
  hoveredCadArc,
  hoveredCadElbow,
  hoveredSmartSymbol,
  activeDuctSmartGuide,
  activeUpcomingStopLabel,
  viewportCadElbows,
  mergedSmartViewport,
  smartOverlayFilters,
  crosshairResolved,
  activeClearanceProbe,
  lockedClearanceSource,
  jumpBeacon,
  getLayerLabel,
  formatWidthNormText,
  focusDuctSegmentForQuickEdit,
}) => {
  const t = TRANSLATIONS[language];

  const renderCalloutSvg = (
    cx: number,
    cy: number,
    lines: string[],
    accent: string,
    selected: boolean,
    scaleMul = 1
  ) => {
    const k = inv * scaleMul;
    const fontSize = 12 * k;
    const padX = 8 * k;
    const padY = 4.5 * k;
    const lineH = 15 * k;
    const maxChars = Math.max(...lines.map((l) => l.length), 3);
    const boxW = maxChars * 7.2 * k + padX * 2;
    const boxH = lines.length * lineH + padY * 2;

    return (
      <g className="pointer-events-none">
        <rect
          x={cx - boxW / 2}
          y={cy - boxH / 2}
          width={boxW}
          height={boxH}
          rx={5 * k}
          fill="#0B0F14"
          fillOpacity={0.92}
          stroke={accent}
          strokeWidth={(selected ? 2 : 1.2) * inv}
        />
        {lines.map((line, i) => (
          <text
            key={i}
            x={cx}
            y={cy - boxH / 2 + padY + lineH * (i + 0.52)}
            fill="#F1F5F9"
            fontSize={fontSize}
            fontWeight={600}
            fontFamily='"JetBrains Mono", "Cairo", monospace'
            textAnchor="middle"
            dominantBaseline="central"
          >
            {line}
          </text>
        ))}
      </g>
    );
  };

  const renderEndTicksSvg = (x1: number, y1: number, x2: number, y2: number, color: string) => {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-3) return null;
    const nx = -dy / len;
    const ny = dx / len;
    const tick = 7 * inv;
    return (
      <g stroke={color} strokeWidth={1.8 * inv} strokeLinecap="round">
        <line x1={x1 - nx * tick} y1={y1 - ny * tick} x2={x1 + nx * tick} y2={y1 + ny * tick} />
        <line x1={x2 - nx * tick} y1={y2 - ny * tick} x2={x2 + nx * tick} y2={y2 + ny * tick} />
      </g>
    );
  };

  const renderSnapGlyphSvg = (snap: SnapResult, W: number, H: number) => {
    const x = snap.point.x * W;
    const y = snap.point.y * H;
    const r = 8 * inv;

    return (
      <g className="pointer-events-none" data-testid="snap-glyph" data-snap-kind={snap.kind}>
        {snap.snappedSegment && (
          <line
            x1={snap.snappedSegment.p1.x * W}
            y1={snap.snappedSegment.p1.y * H}
            x2={snap.snappedSegment.p2.x * W}
            y2={snap.snappedSegment.p2.y * H}
            stroke="#34D399"
            strokeWidth={3.2 * inv}
            strokeOpacity={0.75}
          />
        )}
        {snap.kind === 'CENTER' && (
          <g stroke="#34D399" strokeWidth={2 * inv}>
            <circle cx={x} cy={y} r={r * 0.85} fill="none" />
            <circle cx={x} cy={y} r={Math.max(1.5 * inv, r * 0.22)} fill="#34D399" stroke="none" />
          </g>
        )}
        {snap.kind === 'QUADRANT' && (
          <g stroke="#34D399" strokeWidth={2 * inv}>
            <polygon
              points={`${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`}
              fill="none"
            />
            <line x1={x} y1={y - r} x2={x} y2={y - r * 1.38} />
            <line x1={x + r} y1={y} x2={x + r * 1.38} y2={y} />
            <line x1={x} y1={y + r} x2={x} y2={y + r * 1.38} />
            <line x1={x - r} y1={y} x2={x - r * 1.38} y2={y} />
          </g>
        )}
        {snap.kind === 'TANGENT' && (
          <g stroke="#34D399" strokeWidth={2 * inv}>
            <circle cx={x} cy={y + r * 0.18} r={r * 0.68} fill="none" />
            <line x1={x - r} y1={y - r * 0.5} x2={x + r} y2={y - r * 0.5} />
          </g>
        )}
        {snap.kind === 'MIDPOINT' && (
          <polygon
            points={`${x},${y - r} ${x + r},${y + r * 0.8} ${x - r},${y + r * 0.8}`}
            fill="none"
            stroke="#34D399"
            strokeWidth={2 * inv}
          />
        )}
        {snap.kind === 'INTERSECTION' && (
          <g stroke="#34D399" strokeWidth={2.2 * inv}>
            <line x1={x - r} y1={y - r} x2={x + r} y2={y + r} />
            <line x1={x + r} y1={y - r} x2={x - r} y2={y + r} />
          </g>
        )}
        {snap.kind === 'PERPENDICULAR' && (
          <polyline
            points={`${x - r},${y - r} ${x - r},${y + r} ${x + r},${y + r}`}
            fill="none"
            stroke="#34D399"
            strokeWidth={2 * inv}
          />
        )}
        {snap.kind === 'EDGE' && (
          <polygon
            points={`${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`}
            fill="none"
            stroke="#34D399"
            strokeWidth={2 * inv}
          />
        )}
        {snap.kind === 'CENTERLINE' && (
          <g
            stroke={snap.stopBoundary ? '#38BDF8' : '#F59E0B'}
            strokeWidth={2.2 * inv}
            data-stop-kind={snap.stopBoundary?.kind}
          >
            <line x1={x - r} y1={y - r * 0.55} x2={x + r} y2={y - r * 0.55} />
            <line x1={x - r} y1={y + r * 0.55} x2={x + r} y2={y + r * 0.55} />
            {snap.stopBoundary && (
              <>
                <line x1={x} y1={y - r * 1.15} x2={x} y2={y + r * 1.15} stroke="#F59E0B" />
                <circle cx={x} cy={y} r={r * 1.25} fill="none" stroke="#38BDF8" strokeWidth={1.6 * inv} />
              </>
            )}
            <circle
              cx={x}
              cy={y}
              r={Math.max(2 * inv, r * 0.28)}
              fill={snap.stopBoundary ? '#38BDF8' : '#F59E0B'}
              stroke="none"
            />
          </g>
        )}
        {(snap.kind === 'CORNER' || snap.kind === 'VERTEX') && (
          <rect
            x={x - r}
            y={y - r}
            width={r * 2}
            height={r * 2}
            fill="none"
            stroke="#34D399"
            strokeWidth={2 * inv}
          />
        )}
        {snap.kind === 'COMMON_ANGLE' && (() => {
          const isDiag45 = snap.commonAngleIncrement === '45';
          const angleAccent = isDiag45 ? '#F59E0B' : '#38BDF8';
          const visDeg =
            snap.commonAngleDeg !== undefined
              ? formatVisualPolarAngleDeg(snap.commonAngleDeg)
              : null;
          const ax = snap.commonAngleAnchor ? snap.commonAngleAnchor.x * W : x;
          const ay = snap.commonAngleAnchor ? snap.commonAngleAnchor.y * H : y;
          const dx = x - ax;
          const dy = y - ay;
          const rayLen = Math.hypot(dx, dy);
          const extX = rayLen > 1e-3 ? x + (dx / rayLen) * (54 * inv) : x;
          const extY = rayLen > 1e-3 ? y + (dy / rayLen) * (54 * inv) : y;
          const badgeY = Math.max(24 * inv, Math.min(H - 24 * inv, y - 22 * inv));
          const badgeX = Math.max(36 * inv, Math.min(W - 36 * inv, x + 24 * inv));
          return (
            <g
              data-testid="common-angle-snap-guide"
              data-common-angle-deg={visDeg ?? ''}
              data-common-angle-increment={snap.commonAngleIncrement ?? ''}
            >
              {rayLen > 2 && (
                <line
                  x1={ax}
                  y1={ay}
                  x2={extX}
                  y2={extY}
                  stroke={angleAccent}
                  strokeOpacity={0.78}
                  strokeWidth={1.6 * inv}
                  strokeDasharray={`${5 * inv} ${3.5 * inv}`}
                />
              )}
              <polygon
                points={`${x},${y - r * 0.95} ${x + r * 0.95},${y} ${x},${y + r * 0.95} ${x - r * 0.95},${y}`}
                fill={angleAccent}
                fillOpacity={0.18}
                stroke={angleAccent}
                strokeWidth={2 * inv}
              />
              <circle cx={x} cy={y} r={2.8 * inv} fill={angleAccent} />
              {visDeg !== null &&
                renderCalloutSvg(badgeX, badgeY, [`${visDeg}°`], angleAccent, true, 0.88)}
            </g>
          );
        })()}
      </g>
    );
  };

  return (
    <svg
      width={renderedPage.width}
      height={renderedPage.height}
      viewBox={`0 0 ${renderedPage.width} ${renderedPage.height}`}
      className="pointer-events-none absolute inset-0 overflow-visible"
    >
      {/* Hybrid Local + AI Preview Overlay */}
      {isAiPanelOpen && (
        <g opacity={0.85}>
          {localPdfMatches.map((m, idx) => (
            <line
              key={`loc-pv-${idx}`}
              x1={m.p1.x * renderedPage.width}
              y1={m.p1.y * renderedPage.height}
              x2={m.p2.x * renderedPage.width}
              y2={m.p2.y * renderedPage.height}
              stroke="#00E5FF"
              strokeWidth={2.2 * inv}
              strokeDasharray={`${5 * inv} ${4 * inv}`}
            />
          ))}
          {aiAnalysis?.suggestedScales.map((s, idx) => (
            <line
              key={`ai-s-${idx}`}
              x1={s.p1.x * renderedPage.width}
              y1={s.p1.y * renderedPage.height}
              x2={s.p2.x * renderedPage.width}
              y2={s.p2.y * renderedPage.height}
              stroke="#A78BFA"
              strokeWidth={2.5 * inv}
              strokeDasharray={`${6 * inv} ${4 * inv}`}
            />
          ))}
        </g>
      )}

      {/* AI-Selected Line / Trace Path Preview & Inspected Target Overlay */}
      {aiSelectResult && aiSelectResult.points.length >= 2 && (() => {
        const W = renderedPage.width;
        const H = renderedPage.height;
        const ptsStr = aiSelectResult.points
          .map((p) => `${p.x * W},${p.y * H}`)
          .join(' ');
        const strokeCol = aiSelectResult.isTraceResult ? '#34D399' : '#A78BFA';
        return (
          <g data-testid="ai-selected-geometry-overlay" className="pointer-events-none">
            {aiSelectResult.closed ? (
              <polygon
                points={ptsStr}
                fill={strokeCol}
                fillOpacity={0.16}
                stroke={strokeCol}
                strokeWidth={4 * inv}
                strokeLinejoin="round"
              />
            ) : (
              <polyline
                points={ptsStr}
                fill="none"
                stroke={strokeCol}
                strokeWidth={4 * inv}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {aiSelectResult.bridgedGaps?.map((gap, gi) => (
              <g key={`ai-gap-${gi}`} data-testid={`traced-gap-${gi}`}>
                <line
                  x1={gap.p1.x * W}
                  y1={gap.p1.y * H}
                  x2={gap.p2.x * W}
                  y2={gap.p2.y * H}
                  stroke="#F59E0B"
                  strokeWidth={3.2 * inv}
                  strokeDasharray={`${5 * inv} ${4 * inv}`}
                  strokeLinecap="round"
                />
                <circle
                  cx={gap.p1.x * W}
                  cy={gap.p1.y * H}
                  r={3.5 * inv}
                  fill="#0B0F14"
                  stroke="#F59E0B"
                  strokeWidth={1.6 * inv}
                />
                <circle
                  cx={gap.p2.x * W}
                  cy={gap.p2.y * H}
                  r={3.5 * inv}
                  fill="#0B0F14"
                  stroke="#F59E0B"
                  strokeWidth={1.6 * inv}
                />
              </g>
            ))}
            {aiSelectResult.points.map((p, idx) => (
              <circle
                key={`ai-pt-${idx}`}
                cx={p.x * W}
                cy={p.y * H}
                r={4.2 * inv}
                fill={strokeCol}
                stroke="#0B0F14"
                strokeWidth={1.3 * inv}
              />
            ))}
          </g>
        );
      })()}

      {isAiSelectOpen && aiScannedShapes.length > 0 && (
        <g data-testid="ai-recognized-shapes-overlay" className="pointer-events-none">
          {aiScannedShapes.map((shape) => {
            if (shape.points.length < 2) return null;
            const W = renderedPage.width;
            const H = renderedPage.height;
            const ptsStr = shape.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
            const col =
              shape.category === 'DUCT'
                ? '#F59E0B'
                : shape.closed
                  ? '#34D399'
                  : '#38BDF8';
            return (
              <g key={shape.id}>
                {shape.closed ? (
                  <polygon
                    points={ptsStr}
                    fill={col}
                    fillOpacity={0.14}
                    stroke={col}
                    strokeWidth={2.8 * inv}
                    strokeLinejoin="round"
                  />
                ) : (
                  <polyline
                    points={ptsStr}
                    fill="none"
                    stroke={col}
                    strokeWidth={3.2 * inv}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
                {renderCalloutSvg(
                  shape.points[0].x * W,
                  shape.points[0].y * H - 14 * inv,
                  [shape.label],
                  col,
                  false,
                  0.85
                )}
              </g>
            );
          })}
        </g>
      )}

      {inspectedTarget && inspectedTarget.points.length >= 2 && (() => {
        const W = renderedPage.width;
        const H = renderedPage.height;
        const pts = inspectedTarget.points;
        const ptsStr = pts.map((p) => `${p.x * W},${p.y * H}`).join(' ');
        const edgeIdx = highlightedEdgeIndex;
        const edgeP1 = edgeIdx !== null ? pts[edgeIdx] : undefined;
        const edgeP2 =
          edgeIdx !== null ? pts[(edgeIdx + 1) % pts.length] : undefined;
        return (
          <g data-testid="inspected-shape-overlay" className="pointer-events-none">
            {inspectedTarget.closed ? (
              <polygon
                points={ptsStr}
                fill="#00E5FF"
                fillOpacity={0.1}
                stroke="#00E5FF"
                strokeWidth={2.8 * inv}
                strokeDasharray={`${6 * inv} ${4 * inv}`}
                strokeLinejoin="round"
              />
            ) : (
              <polyline
                points={ptsStr}
                fill="none"
                stroke="#00E5FF"
                strokeWidth={2.8 * inv}
                strokeDasharray={`${6 * inv} ${4 * inv}`}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            {inspectedTarget.bridgedGaps?.map((gap, gi) => (
              <line
                key={`insp-gap-${gi}`}
                x1={gap.p1.x * W}
                y1={gap.p1.y * H}
                x2={gap.p2.x * W}
                y2={gap.p2.y * H}
                stroke="#F59E0B"
                strokeWidth={3.2 * inv}
                strokeDasharray={`${4.5 * inv} ${3.5 * inv}`}
                strokeLinecap="round"
              />
            ))}
            {edgeP1 && edgeP2 && (
              <line
                data-testid="inspected-edge-highlight"
                x1={edgeP1.x * W}
                y1={edgeP1.y * H}
                x2={edgeP2.x * W}
                y2={edgeP2.y * H}
                stroke="#FFB300"
                strokeWidth={4.5 * inv}
                strokeLinecap="round"
              />
            )}
          </g>
        );
      })()}

      {/* Active Confirmed Scale Reference Line with Grab Handles */}
      {currentCalibration && (() => {
        const x1 = currentCalibration.p1.x * renderedPage.width;
        const y1 = currentCalibration.p1.y * renderedPage.height;
        const x2 = currentCalibration.p2.x * renderedPage.width;
        const y2 = currentCalibration.p2.y * renderedPage.height;
        const unitShort = t.units[currentCalibration.unit].short;
        return (
          <g>
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#FFB300"
              strokeWidth={(isScaleSelected ? 3.8 : 2.6) * inv}
              strokeDasharray={`${7 * inv} ${4 * inv}`}
            />
            {renderEndTicksSvg(x1, y1, x2, y2, '#FFB300')}
            <circle
              cx={x1}
              cy={y1}
              r={(isScaleSelected ? 12 : 10) * inv}
              fill="#FFB300"
              fillOpacity={isScaleSelected ? 0.34 : 0.2}
            />
            <circle cx={x1} cy={y1} r={6 * inv} fill="#FFB300" stroke="#0B0F14" strokeWidth={1.6 * inv} />
            <circle
              cx={x2}
              cy={y2}
              r={(isScaleSelected ? 12 : 10) * inv}
              fill="#FFB300"
              fillOpacity={isScaleSelected ? 0.34 : 0.2}
            />
            <circle cx={x2} cy={y2} r={6 * inv} fill="#FFB300" stroke="#0B0F14" strokeWidth={1.6 * inv} />
            {renderCalloutSvg(
              (x1 + x2) / 2,
              (y1 + y2) / 2 - 20 * inv,
              [`REF: ${formatNumeric(currentCalibration.realLength)} ${unitShort}`],
              '#FFB300',
              isScaleSelected
            )}
          </g>
        );
      })()}

      {/* Pending Quick Scale Line with Prominent Freely Draggable Endpoints */}
      {pendingQuickScale && (() => {
        const x1 = pendingQuickScale.p1.x * renderedPage.width;
        const y1 = pendingQuickScale.p1.y * renderedPage.height;
        const x2 = pendingQuickScale.p2.x * renderedPage.width;
        const y2 = pendingQuickScale.p2.y * renderedPage.height;
        return (
          <g>
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#FFB300"
              strokeWidth={3.2 * inv}
            />
            {renderEndTicksSvg(x1, y1, x2, y2, '#FFB300')}
            <circle cx={x1} cy={y1} r={12 * inv} fill="#FFB300" fillOpacity={0.28} stroke="#FFB300" strokeWidth={1.2 * inv} />
            <circle cx={x1} cy={y1} r={6.5 * inv} fill="#FFB300" stroke="#0B0F14" strokeWidth={1.8 * inv} />
            <circle cx={x2} cy={y2} r={12 * inv} fill="#FFB300" fillOpacity={0.28} stroke="#FFB300" strokeWidth={1.2 * inv} />
            <circle cx={x2} cy={y2} r={6.5 * inv} fill="#FFB300" stroke="#0B0F14" strokeWidth={1.8 * inv} />
          </g>
        );
      })()}

      {/* Committed Measurements with Viewport Culling, LOD Labels, Glow Highlight & Callouts */}
      {(() => {
        const W = renderedPage.width;
        const H = renderedPage.height;
        const aspect = W / Math.max(1, H);
        const visibleItems = currentPageMeasurements.filter((m) =>
          bulkLabelPlan.visibleItemIds.has(m.id)
        );
        visibleItems.sort((a, b) => {
          const pa =
            a.id === selectedId ? 2 : a.id === activeHoveredMeasurementId ? 1 : 0;
          const pb =
            b.id === selectedId ? 2 : b.id === activeHoveredMeasurementId ? 1 : 0;
          return pa - pb;
        });

        return visibleItems.map((item) => {
          const selected = item.id === selectedId;
          const hovered = item.id === activeHoveredMeasurementId;
          const isHighlighted = selected || hovered;
          const showDetail = bulkLabelPlan.detailIds.has(item.id);
          const showCompactLabel =
            !showDetail && bulkLabelPlan.compactLabelIds.has(item.id);
          const labelOffset = bulkLabelPlan.labelOffsets[item.id];
          const offDx = (labelOffset?.dx ?? 0) * inv;
          const offDy = (labelOffset?.dy ?? 0) * inv;
          const isOverviewZoom = bulkLabelPlan.zoomTier === 'OVERVIEW';
          const savedClearancePm =
            item.clearanceMeta &&
            item.clearanceMeta.trueGapMm === undefined &&
            currentCalibration &&
            item.points.length >= 2
              ? computePolylineMetrics(
                  [item.points[0], item.points[1]],
                  W,
                  H,
                  currentCalibration,
                  displayUnit,
                  language
                )
              : null;
          const savedClearanceGapMm =
            item.clearanceMeta?.trueGapMm !== undefined
              ? item.clearanceMeta.trueGapMm
              : savedClearancePm?.calibrated
                ? convertLength(savedClearancePm.totalValue, displayUnit, 'mm')
                : undefined;
          const savedClearanceEval =
            item.clearanceMeta && savedClearanceGapMm !== undefined
              ? evaluateClearanceStatus(savedClearanceGapMm, minClearanceMm)
              : null;
          const savedClearanceStyle = savedClearanceEval
            ? getClearanceStatusStyle(savedClearanceEval.status)
            : null;
          const strokeColor =
            savedClearanceStyle
              ? savedClearanceStyle.stroke
              : item.color ||
                (item.type === 'CURVE' ? '#34D399' : TOOL_COLORS[item.type]);
          const baseW = item.strokeWidth ?? 2.2;
          const strokeW = (isHighlighted ? baseW + 1.4 : baseW) * inv;
          const haloW = strokeW + 6 * inv;

          if (item.type === 'AREA' && item.points.length >= 3) {
            const ptsStr = item.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
            if (!showDetail && !showCompactLabel) {
              return (
                <g key={item.id}>
                  <polygon
                    points={ptsStr}
                    fill={strokeColor}
                    fillOpacity={0.16}
                    stroke={strokeColor}
                    strokeWidth={strokeW}
                  />
                </g>
              );
            }
            const metrics = computePolygonMetrics(
              item.points,
              W,
              H,
              currentCalibration,
              displayUnit,
              language
            );
            if (showCompactLabel) {
              return (
                <g key={item.id}>
                  <polygon
                    points={ptsStr}
                    fill={strokeColor}
                    fillOpacity={0.16}
                    stroke={strokeColor}
                    strokeWidth={strokeW}
                  />
                  {renderCalloutSvg(
                    metrics.centroid.x * W + offDx,
                    metrics.centroid.y * H + offDy,
                    [metrics.areaText],
                    strokeColor,
                    false,
                    0.84
                  )}
                </g>
              );
            }
            const lines = item.label.trim()
              ? [item.label.trim(), metrics.areaText, `P: ${metrics.perimeterText}`]
              : [metrics.areaText, `P: ${metrics.perimeterText}`];

            return (
              <g key={item.id}>
                {isHighlighted && (
                  <polygon
                    points={ptsStr}
                    fill="none"
                    stroke={strokeColor}
                    strokeOpacity={0.34}
                    strokeWidth={haloW}
                    strokeLinejoin="round"
                  />
                )}
                <polygon
                  points={ptsStr}
                  fill={strokeColor}
                  fillOpacity={isHighlighted ? 0.28 : 0.16}
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                />
                {showSegmentLengths && (!isOverviewZoom || isHighlighted) &&
                  item.points.map((p, idx) => {
                    const next = item.points[(idx + 1) % item.points.length];
                    const seg = formatDistanceLabel(
                      p,
                      next,
                      W,
                      H,
                      currentCalibration,
                      displayUnit,
                      language
                    );
                    const mx = ((p.x + next.x) / 2) * W;
                    const my = ((p.y + next.y) / 2) * H;
                    const dx = mx - metrics.centroid.x * W;
                    const dy = my - metrics.centroid.y * H;
                    const distToCenter = Math.hypot(dx, dy) || 1;
                    const outX = mx + (dx / distToCenter) * 12 * inv;
                    const outY = my + (dy / distToCenter) * 12 * inv;
                    return (
                      <React.Fragment key={`seg-${idx}`}>
                        {renderCalloutSvg(
                          outX,
                          outY,
                          [seg.text],
                          strokeColor,
                          false,
                          0.85
                        )}
                      </React.Fragment>
                    );
                  })}
                {item.points.map((p, idx) => {
                  const isPtFocused =
                    focusedVertex?.scope === 'MEASUREMENT' &&
                    focusedVertex.itemId === item.id &&
                    focusedVertex.vertexIndex === idx;
                  return (
                    <g key={idx}>
                      {isPtFocused && (
                        <circle
                          cx={p.x * W}
                          cy={p.y * H}
                          r={10.5 * inv}
                          fill="#00E5FF"
                          fillOpacity={0.28}
                          stroke="#00E5FF"
                          strokeWidth={1.5 * inv}
                        />
                      )}
                      <circle
                        cx={p.x * W}
                        cy={p.y * H}
                        r={(isPtFocused ? 6.8 : isHighlighted ? 6.5 : 4.5) * inv}
                        fill={isPtFocused ? '#00E5FF' : strokeColor}
                        stroke="#0B0F14"
                        strokeWidth={1.5 * inv}
                      />
                    </g>
                  );
                })}
                {renderCalloutSvg(
                  metrics.centroid.x * W + offDx,
                  metrics.centroid.y * H + offDy,
                  lines,
                  strokeColor,
                  isHighlighted
                )}
              </g>
            );
          }

          if (item.type === 'DISTANCE' && item.points.length >= 2) {
            const liveRenderDuctMeta =
              item.id === editingDuctMeasurementId && editingLiveDuctMeta
                ? editingLiveDuctMeta
                : item.ductMeta;
            const itemCurves = liveRenderDuctMeta?.segmentCurves;
            const hasItemArcCurves = Boolean(
              itemCurves?.some((c) => c.kind === 'ELBOW_ARC' && c.apex)
            );
            const curvedSvgPath = hasItemArcCurves
              ? buildSvgPathWithCurves(item.points, itemCurves, W, H)
              : null;
            const savedSectionsRes = liveRenderDuctMeta
              ? resolveRunSectionsWithElevations(
                  item.points,
                  liveRenderDuctMeta,
                  currentCalibration,
                  W / Math.max(1, H)
                )
              : null;
            const savedFallbackW =
              liveRenderDuctMeta?.shape === 'ROUND' ||
              liveRenderDuctMeta?.shape === 'FLEX'
                ? (liveRenderDuctMeta?.diameterMm ?? liveRenderDuctMeta?.widthMm)
                : (liveRenderDuctMeta?.widthMm ?? liveRenderDuctMeta?.diameterMm);
            const savedSegWidthsMm =
              savedSectionsRes?.sections && savedSectionsRes.sections.length > 0
                ? resolveDoubleWallSegmentStartWidths(
                    savedSectionsRes.sections,
                    itemCurves,
                    savedFallbackW
                  )
                : resolveDoubleWallSegmentStartWidthsFromMeta(
                    Math.max(0, item.points.length - 1),
                    liveRenderDuctMeta
                  );
            const doubleWallData = liveRenderDuctMeta
              ? buildDoubleWallDuctSvgData(
                  item.points,
                  itemCurves,
                  liveRenderDuctMeta.widthMm,
                  liveRenderDuctMeta.diameterMm,
                  liveRenderDuctMeta.shape,
                  currentCalibration,
                  W,
                  H,
                  savedSegWidthsMm
                )
              : null;
            const doubleWallNode = doubleWallData ? (
              <g data-testid="saved-double-wall-casing" pointerEvents="none">
                <path
                  d={doubleWallData.casingPolygonPath}
                  fill={strokeColor}
                  fillOpacity={isHighlighted ? 0.2 : 0.12}
                  stroke="none"
                />
                <path
                  d={doubleWallData.leftWallPath}
                  fill="none"
                  stroke={strokeColor}
                  strokeOpacity={isHighlighted ? 0.92 : 0.72}
                  strokeWidth={Math.max(1.1 * inv, strokeW * 0.72)}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                <path
                  d={doubleWallData.rightWallPath}
                  fill="none"
                  stroke={strokeColor}
                  strokeOpacity={isHighlighted ? 0.92 : 0.72}
                  strokeWidth={Math.max(1.1 * inv, strokeW * 0.72)}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </g>
            ) : null;

            const focusedSavedCurve =
              item.id === editingDuctMeasurementId &&
              focusedDuctSegmentIndex !== null &&
              focusedDuctSegmentIndex >= 0 &&
              focusedDuctSegmentIndex + 1 < item.points.length
                ? itemCurves?.find((c) => c.segmentIndex === focusedDuctSegmentIndex)
                : undefined;
            const focusedSavedSegmentNode =
              item.id === editingDuctMeasurementId &&
              focusedDuctSegmentIndex !== null &&
              focusedDuctSegmentIndex >= 0 &&
              focusedDuctSegmentIndex + 1 < item.points.length ? (
                focusedSavedCurve?.kind === 'ELBOW_ARC' && focusedSavedCurve.apex ? (
                  <path
                    data-testid="saved-focused-segment-highlight"
                    d={buildSvgPathWithCurves(
                      [
                        item.points[focusedDuctSegmentIndex],
                        item.points[focusedDuctSegmentIndex + 1],
                      ],
                      [{ ...focusedSavedCurve, segmentIndex: 0 }],
                      W,
                      H
                    )}
                    fill="none"
                    stroke="#00E5FF"
                    strokeOpacity={0.65}
                    strokeWidth={11 * inv}
                    strokeLinecap="round"
                  />
                ) : (
                  <line
                    data-testid="saved-focused-segment-highlight"
                    x1={item.points[focusedDuctSegmentIndex].x * W}
                    y1={item.points[focusedDuctSegmentIndex].y * H}
                    x2={item.points[focusedDuctSegmentIndex + 1].x * W}
                    y2={item.points[focusedDuctSegmentIndex + 1].y * H}
                    stroke="#00E5FF"
                    strokeOpacity={0.65}
                    strokeWidth={11 * inv}
                    strokeLinecap="round"
                  />
                )
              ) : null;

            if (!showDetail && !showCompactLabel) {
              if (curvedSvgPath) {
                return (
                  <g key={item.id}>
                    {doubleWallNode}
                    {focusedSavedSegmentNode}
                    <path
                      d={curvedSvgPath}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeW}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </g>
                );
              }
              if (item.points.length > 2) {
                const ptsStr = item.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                return (
                  <g key={item.id}>
                    {doubleWallNode}
                    {focusedSavedSegmentNode}
                    <polyline
                      points={ptsStr}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeW}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  </g>
                );
              }
              return (
                <g key={item.id}>
                  {doubleWallNode}
                  {focusedSavedSegmentNode}
                  <line
                    x1={item.points[0].x * W}
                    y1={item.points[0].y * H}
                    x2={item.points[1].x * W}
                    y2={item.points[1].y * H}
                    stroke={strokeColor}
                    strokeWidth={strokeW}
                  />
                </g>
              );
            }
            const polyMetrics = computePolylineMetrics(
              item.points,
              W,
              H,
              currentCalibration,
              displayUnit,
              language,
              itemCurves
            );
            if (showCompactLabel) {
              if (curvedSvgPath) {
                return (
                  <g key={item.id}>
                    {doubleWallNode}
                    {focusedSavedSegmentNode}
                    <path
                      d={curvedSvgPath}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeW}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    {renderCalloutSvg(
                      polyMetrics.labelAnchor.x * W + offDx,
                      polyMetrics.labelAnchor.y * H - 14 * inv + offDy,
                      [polyMetrics.text],
                      strokeColor,
                      false,
                      0.82
                    )}
                  </g>
                );
              }
              if (item.points.length > 2) {
                const ptsStr = item.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
                return (
                  <g key={item.id}>
                    {doubleWallNode}
                    {focusedSavedSegmentNode}
                    <polyline
                      points={ptsStr}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeW}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    {renderCalloutSvg(
                      polyMetrics.labelAnchor.x * W + offDx,
                      polyMetrics.labelAnchor.y * H - 14 * inv + offDy,
                      [polyMetrics.text],
                      strokeColor,
                      false,
                      0.82
                    )}
                  </g>
                );
              }
              const x1 = item.points[0].x * W;
              const y1 = item.points[0].y * H;
              const x2 = item.points[1].x * W;
              const y2 = item.points[1].y * H;
              const compactClearanceText = savedClearanceEval
                ? savedClearanceEval.status === 'CLASH'
                  ? `${polyMetrics.text} · ✕ ${t.clearanceClashLabel}`
                  : savedClearanceEval.status === 'WARN'
                    ? `${polyMetrics.text} · ⚠ ${t.clearanceWarnLabel}`
                    : `${polyMetrics.text} · ✓ ${t.clearancePassLabel}`
                : polyMetrics.text;
              return (
                <g key={item.id}>
                  {doubleWallNode}
                  {focusedSavedSegmentNode}
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={strokeColor}
                    strokeWidth={strokeW}
                    strokeDasharray={
                      item.clearanceMeta ? `${5.5 * inv} ${3 * inv}` : undefined
                    }
                  />
                  {renderCalloutSvg(
                    (x1 + x2) / 2 + offDx,
                    (y1 + y2) / 2 - 14 * inv + offDy,
                    [compactClearanceText],
                    strokeColor,
                    false,
                    0.82
                  )}
                </g>
              );
            }
            if (item.points.length > 2 || curvedSvgPath) {
              const ptsStr = item.points.map((p) => `${p.x * W},${p.y * H}`).join(' ');
              const firstP = item.points[0];
              const secondP = item.points[1];
              const prevLastP = item.points[item.points.length - 2];
              const lastP = item.points[item.points.length - 1];
              const segCountLabel = `${item.points.length - 1} ${
                language === 'ar' ? 'أضلاع' : 'segs'
              }`;
              const lines = item.label.trim()
                ? [item.label.trim(), `${polyMetrics.text} (${segCountLabel})`]
                : [`${polyMetrics.text} · ${segCountLabel}`];
              return (
                <g key={item.id}>
                  {doubleWallNode}
                  {focusedSavedSegmentNode}
                  {isHighlighted &&
                    (curvedSvgPath ? (
                      <path
                        d={curvedSvgPath}
                        fill="none"
                        stroke={strokeColor}
                        strokeOpacity={0.34}
                        strokeWidth={haloW}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ) : (
                      <polyline
                        points={ptsStr}
                        fill="none"
                        stroke={strokeColor}
                        strokeOpacity={0.34}
                        strokeWidth={haloW}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />
                    ))}
                  {curvedSvgPath ? (
                    <path
                      d={curvedSvgPath}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeW}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  ) : (
                    <polyline
                      points={ptsStr}
                      fill="none"
                      stroke={strokeColor}
                      strokeWidth={strokeW}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                  )}
                  {renderEndTicksSvg(
                    firstP.x * W,
                    firstP.y * H,
                    secondP.x * W,
                    secondP.y * H,
                    strokeColor
                  )}
                  {renderEndTicksSvg(
                    prevLastP.x * W,
                    prevLastP.y * H,
                    lastP.x * W,
                    lastP.y * H,
                    strokeColor
                  )}
                  {(!isOverviewZoom || isHighlighted) &&
                    (showSegmentLengths ||
                      Boolean(
                        item.ductMeta?.segments?.some(
                          (s) =>
                            s.name ||
                            s.info ||
                            s.widthMm ||
                            s.heightMm ||
                            s.diameterMm ||
                            s.shape
                        ) ||
                          savedSectionsRes?.sections.some((s) => s.isReducer || s.isOffset)
                      )) &&
                    polyMetrics.segmentDistances.map((segDist, idx) => {
                      const segSpec = item.ductMeta?.segments?.find(
                        (s) => s.segmentIndex === idx
                      );
                      const segRes = savedSectionsRes?.sections[idx];
                      const prevSegRes =
                        idx > 0 ? savedSectionsRes?.sections[idx - 1] : undefined;
                      const segCurve = itemCurves?.find((c) => c.segmentIndex === idx);
                      const segDisp = item.ductMeta
                        ? resolveDuctSegmentDisplayNameAndInfo({
                            segmentIndex: idx,
                            spec: segSpec,
                            section: segRes,
                            prevSection: prevSegRes,
                            curve: segCurve,
                            language,
                            dimUnit: ductDimUnit,
                          })
                        : null;
                      let segLines: string[] = [];
                      if (
                        segDisp &&
                        (segDisp.kind === 'REDUCER' ||
                          segDisp.kind === 'OFFSET' ||
                          segSpec?.name?.trim() ||
                          segSpec?.info?.trim())
                      ) {
                        segLines = [segDisp.displayName];
                        const infoLine =
                          segDisp.displayInfo ||
                          (showSegmentLengths ? segDist.text : '');
                        if (infoLine) segLines.push(infoLine);
                      } else if (segRes?.hasOverride && segRes.sizeText !== '—') {
                        const sizeLine = [
                          segRes.sizeText,
                          showSegmentLengths ? segDist.text : '',
                        ]
                          .filter(Boolean)
                          .join(' · ');
                        if (sizeLine) segLines = [sizeLine];
                      } else if (showSegmentLengths) {
                        segLines = [segDist.text];
                      }
                      if (segLines.length === 0) return null;
                      const a = item.points[idx];
                      const b = item.points[idx + 1];
                      const ax = a.x * W;
                      const ay = a.y * H;
                      const bx = b.x * W;
                      const by = b.y * H;
                      const sdx = bx - ax;
                      const sdy = by - ay;
                      const sLen = Math.hypot(sdx, sdy) || 1;
                      let nx = -sdy / sLen;
                      let ny = sdx / sLen;
                      if (ny > 0) {
                        nx = -nx;
                        ny = -ny;
                      }
                      return (
                        <React.Fragment key={`pl-seg-${idx}`}>
                          {renderCalloutSvg(
                            (ax + bx) / 2 + nx * 14 * inv,
                            (ay + by) / 2 + ny * 14 * inv,
                            segLines,
                            strokeColor,
                            false,
                            0.85
                          )}
                        </React.Fragment>
                      );
                    })}
                  {item.points.map((p, idx) => {
                    const isPtFocused =
                      focusedVertex?.scope === 'MEASUREMENT' &&
                      focusedVertex.itemId === item.id &&
                      focusedVertex.vertexIndex === idx;
                    const savedEv = item.ductMeta?.events?.find(
                      (ev) => ev.vertexIndex === idx
                    );
                    const isSavedElbow = Boolean(
                      savedEv &&
                        (savedEv.fittingType === 'ELBOW_30' ||
                          savedEv.fittingType === 'ELBOW_45' ||
                          savedEv.fittingType === 'ELBOW_60' ||
                          savedEv.fittingType === 'ELBOW_90' ||
                          savedEv.fittingType === 'ELBOW_ARC')
                    );
                    return (
                      <g key={idx}>
                        {(isPtFocused || isSavedElbow) && (
                          <circle
                            cx={p.x * W}
                            cy={p.y * H}
                            r={(isPtFocused ? 10.5 : 8.8) * inv}
                            fill={isPtFocused ? '#00E5FF' : '#34D399'}
                            fillOpacity={isPtFocused ? 0.28 : 0.2}
                            stroke={isPtFocused ? '#00E5FF' : '#34D399'}
                            strokeWidth={1.5 * inv}
                          />
                        )}
                        <circle
                          cx={p.x * W}
                          cy={p.y * H}
                          r={(isPtFocused ? 6.8 : isSavedElbow ? 5.6 : isHighlighted ? 6.2 : 4.2) * inv}
                          fill={isPtFocused ? '#00E5FF' : isSavedElbow ? '#34D399' : strokeColor}
                          stroke="#0B0F14"
                          strokeWidth={1.5 * inv}
                        />
                      </g>
                    );
                  })}
                  {selected &&
                    item.points.slice(0, -1).map((p, idx) => {
                      const next = item.points[idx + 1];
                      const curveMatch = itemCurves?.find((c) => c.segmentIndex === idx);
                      if (curveMatch?.kind === 'ELBOW_ARC' && curveMatch.apex) {
                        return (
                          <circle
                            key={`apex-${idx}`}
                            cx={curveMatch.apex.x * W}
                            cy={curveMatch.apex.y * H}
                            r={6 * inv}
                            fill="#34D399"
                            stroke="#0B0F14"
                            strokeWidth={1.5 * inv}
                          />
                        );
                      }
                      return (
                        <circle
                          key={`mid-${idx}`}
                          cx={((p.x + next.x) * 0.5) * W}
                          cy={((p.y + next.y) * 0.5) * H}
                          r={4.2 * inv}
                          fill="#0B0F14"
                          stroke={strokeColor}
                          strokeWidth={1.4 * inv}
                          strokeOpacity={0.85}
                        />
                      );
                    })}
                  {isHighlighted &&
                    item.ductMeta?.events?.map((ev) => {
                      if (ev.fittingType === 'NONE') return null;
                      const vp = item.points[ev.vertexIndex];
                      if (!vp) return null;
                      const adjSecIdx = Math.max(
                        0,
                        Math.min(Math.max(0, item.points.length - 2), ev.vertexIndex - 1)
                      );
                      const evDisp = resolveDuctVertexFittingDisplayNameAndInfo({
                        event: ev,
                        section: savedSectionsRes?.sections[adjSecIdx],
                        baseMeta: item.ductMeta,
                        language,
                        dimUnit: ductDimUnit,
                      });
                      const tagLines = evDisp.displayInfo
                        ? [evDisp.displayName, evDisp.displayInfo]
                        : evDisp.displayName
                          ? [evDisp.displayName]
                          : [];
                      if (tagLines.length === 0) return null;
                      return (
                        <React.Fragment key={`saved-ev-${ev.vertexIndex}`}>
                          {renderCalloutSvg(
                            vp.x * W,
                            vp.y * H + 18 * inv,
                            tagLines,
                            '#34D399',
                            false,
                            0.8
                          )}
                        </React.Fragment>
                      );
                    })}
                  {renderCalloutSvg(
                    polyMetrics.labelAnchor.x * W + offDx,
                    polyMetrics.labelAnchor.y * H - 20 * inv + offDy,
                    lines,
                    strokeColor,
                    isHighlighted
                  )}
                </g>
              );
            }

            const x1 = item.points[0].x * W;
            const y1 = item.points[0].y * H;
            const x2 = item.points[1].x * W;
            const y2 = item.points[1].y * H;
            const dx = x2 - x1;
            const dy = y2 - y1;
            const segLen = Math.hypot(dx, dy) || 1;
            let nx = -dy / segLen;
            let ny = dx / segLen;
            if (ny > 0) {
              nx = -nx;
              ny = -ny;
            }
            const offsetPx = 18 * inv;
            const lx = (x1 + x2) / 2 + nx * offsetPx + offDx;
            const ly = (y1 + y2) / 2 + ny * offsetPx + offDy;
            const clearanceStatusLine = savedClearanceEval
              ? savedClearanceEval.status === 'CLASH'
                ? `✕ ${t.clearanceClashLabel}${savedClearanceEval.deficitMm ? ` (-${savedClearanceEval.deficitMm}mm)` : ''}`
                : savedClearanceEval.status === 'WARN'
                  ? `⚠ ${t.clearanceWarnLabel}`
                  : savedClearanceEval.status === 'PASS'
                    ? `✓ ${t.clearancePassLabel}`
                    : null
              : null;
            const lines = item.label.trim()
              ? [
                  item.label.trim(),
                  clearanceStatusLine
                    ? `${polyMetrics.text} · ${clearanceStatusLine}`
                    : polyMetrics.text,
                ]
              : [
                  clearanceStatusLine
                    ? `${polyMetrics.text} · ${clearanceStatusLine}`
                    : polyMetrics.text,
                ];
            const isP0Focused =
              focusedVertex?.scope === 'MEASUREMENT' &&
              focusedVertex.itemId === item.id &&
              focusedVertex.vertexIndex === 0;
            const isP1Focused =
              focusedVertex?.scope === 'MEASUREMENT' &&
              focusedVertex.itemId === item.id &&
              focusedVertex.vertexIndex === 1;
            return (
              <g key={item.id}>
                {doubleWallNode}
                {focusedSavedSegmentNode}
                {isHighlighted && (
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={strokeColor}
                    strokeOpacity={0.34}
                    strokeWidth={haloW}
                    strokeLinecap="round"
                  />
                )}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  strokeDasharray={
                    item.clearanceMeta ? `${5.5 * inv} ${3 * inv}` : undefined
                  }
                />
                {renderEndTicksSvg(x1, y1, x2, y2, strokeColor)}
                {isP0Focused && (
                  <circle
                    cx={x1}
                    cy={y1}
                    r={10.5 * inv}
                    fill="#00E5FF"
                    fillOpacity={0.28}
                    stroke="#00E5FF"
                    strokeWidth={1.5 * inv}
                  />
                )}
                <circle
                  cx={x1}
                  cy={y1}
                  r={(isP0Focused ? 6.8 : isHighlighted ? 6.5 : 4.5) * inv}
                  fill={isP0Focused ? '#00E5FF' : strokeColor}
                  stroke="#0B0F14"
                  strokeWidth={1.5 * inv}
                />
                {isP1Focused && (
                  <circle
                    cx={x2}
                    cy={y2}
                    r={10.5 * inv}
                    fill="#00E5FF"
                    fillOpacity={0.28}
                    stroke="#00E5FF"
                    strokeWidth={1.5 * inv}
                  />
                )}
                <circle
                  cx={x2}
                  cy={y2}
                  r={(isP1Focused ? 6.8 : isHighlighted ? 6.5 : 4.5) * inv}
                  fill={isP1Focused ? '#00E5FF' : strokeColor}
                  stroke="#0B0F14"
                  strokeWidth={1.5 * inv}
                />
                {selected && (
                  <circle
                    cx={(x1 + x2) / 2}
                    cy={(y1 + y2) / 2}
                    r={4.2 * inv}
                    fill="#0B0F14"
                    stroke={strokeColor}
                    strokeWidth={1.4 * inv}
                  />
                )}
                {renderCalloutSvg(lx, ly, lines, strokeColor, isHighlighted)}
              </g>
            );
          }

          if (item.type === 'ANGLE' && item.points.length >= 3) {
            const [p1, vertex, p2] = item.points;
            const x1 = p1.x * W;
            const y1 = p1.y * H;
            const vx = vertex.x * W;
            const vy = vertex.y * H;
            const x2 = p2.x * W;
            const y2 = p2.y * H;

            const a1 = Math.atan2(y1 - vy, x1 - vx);
            const a2 = Math.atan2(y2 - vy, x2 - vx);
            let diff = a2 - a1;
            while (diff > Math.PI) diff -= 2 * Math.PI;
            while (diff < -Math.PI) diff += 2 * Math.PI;
            const r = Math.min(
              36 * inv,
              Math.hypot(x1 - vx, y1 - vy) * 0.45,
              Math.hypot(x2 - vx, y2 - vy) * 0.45
            );
            const endA = a1 + diff;
            const sx = vx + Math.cos(a1) * r;
            const sy = vy + Math.sin(a1) * r;
            const ex = vx + Math.cos(endA) * r;
            const ey = vy + Math.sin(endA) * r;
            const sweepFlag = diff >= 0 ? 1 : 0;
            const deg = computeAngleDegrees(p1, vertex, p2, aspect);
            const midA = a1 + diff / 2;
            const labelDist = Math.max(46 * inv, r + 24 * inv);
            const lines = item.label.trim()
              ? [item.label.trim(), `${deg.toFixed(1)}°`]
              : [`${deg.toFixed(1)}°`];

            return (
              <g key={item.id}>
                {isHighlighted && (
                  <polyline
                    points={`${x1},${y1} ${vx},${vy} ${x2},${y2}`}
                    fill="none"
                    stroke={strokeColor}
                    strokeOpacity={0.34}
                    strokeWidth={haloW}
                    strokeLinejoin="round"
                  />
                )}
                {r > 2 && (
                  <path
                    d={`M ${vx} ${vy} L ${sx} ${sy} A ${r} ${r} 0 0 ${sweepFlag} ${ex} ${ey} Z`}
                    fill={strokeColor}
                    fillOpacity={0.22}
                  />
                )}
                {r > 2 && (
                  <path
                    d={`M ${sx} ${sy} A ${r} ${r} 0 0 ${sweepFlag} ${ex} ${ey}`}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth={1.8 * inv}
                  />
                )}
                <polyline
                  points={`${x1},${y1} ${vx},${vy} ${x2},${y2}`}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={strokeW}
                  strokeLinejoin="round"
                />
                {[
                  [x1, y1],
                  [vx, vy],
                  [x2, y2],
                ].map(([px, py], i) => {
                  const isPtFocused =
                    focusedVertex?.scope === 'MEASUREMENT' &&
                    focusedVertex.itemId === item.id &&
                    focusedVertex.vertexIndex === i;
                  return (
                    <g key={i}>
                      {isPtFocused && (
                        <circle
                          cx={px}
                          cy={py}
                          r={10.5 * inv}
                          fill="#00E5FF"
                          fillOpacity={0.28}
                          stroke="#00E5FF"
                          strokeWidth={1.5 * inv}
                        />
                      )}
                      <circle
                        cx={px}
                        cy={py}
                        r={(isPtFocused ? 6.8 : isHighlighted ? 6.5 : 4.5) * inv}
                        fill={isPtFocused ? '#00E5FF' : strokeColor}
                        stroke="#0B0F14"
                        strokeWidth={1.5 * inv}
                      />
                    </g>
                  );
                })}
                {(showDetail || showCompactLabel) &&
                  renderCalloutSvg(
                    vx + Math.cos(midA) * labelDist + offDx,
                    vy + Math.sin(midA) * labelDist + offDy,
                    showCompactLabel ? [`${deg.toFixed(1)}°`] : lines,
                    strokeColor,
                    isHighlighted
                  )}
              </g>
            );
          }

          if (item.type === 'NOTE' && item.points.length >= 1) {
            const px = item.points[0].x * W;
            const py = item.points[0].y * H;
            const rawText = item.label.trim() || t.typeNames.NOTE;
            const maxNoteChars = viewportWidth < 640 ? 24 : 38;
            const text =
              rawText.length > maxNoteChars
                ? `${rawText.slice(0, maxNoteChars - 1)}…`
                : rawText;
            return (
              <g key={item.id}>
                <circle
                  cx={px}
                  cy={py}
                  r={(isHighlighted ? 7 : 5.5) * inv}
                  fill={strokeColor}
                  stroke="#0B0F14"
                  strokeWidth={1.8 * inv}
                />
                {(showDetail || showCompactLabel) &&
                  renderCalloutSvg(
                    px + offDx,
                    py - 24 * inv + offDy,
                    [text],
                    strokeColor,
                    isHighlighted
                  )}
              </g>
            );
          }

          return null;
        });
      })()}

      {/* Live Draft Preview & Smart Duct Corridor / CAD Arc Overlay */}
      {((draftPoints.length >= 2 && activeTool === 'DUCT') ||
        ((draftPoints.length > 0 || (activeTool === 'DUCT' && ductDrawMode === 'P2P')) &&
          Boolean(activeTargetNorm))) &&
        (() => {
          const W = renderedPage.width;
          const H = renderedPage.height;
          const fallbackPt = draftPoints[draftPoints.length - 1] ?? { x: 0.5, y: 0.5 };
          const safeTargetNorm = activeTargetNorm ?? fallbackPt;
          const hx = safeTargetNorm.x * W;
          const hy = safeTargetNorm.y * H;

          if ((activeTool === 'SCALE' || activeTool === 'DISTANCE') && draftPoints.length > 0 && activeTargetNorm) {
            const x1 = draftPoints[0].x * W;
            const y1 = draftPoints[0].y * H;
            const color = activeTool === 'SCALE' ? '#FFB300' : preferredStrokeColor;
            const previewLabel =
              activeTool === 'DISTANCE'
                ? formatDistanceLabel(
                    draftPoints[0],
                    activeTargetNorm,
                    W,
                    H,
                    currentCalibration,
                    displayUnit,
                    language
                  ).text
                : `${Math.round(Math.hypot(hx - x1, hy - y1))} px`;

            return (
              <g>
                <line
                  x1={x1}
                  y1={y1}
                  x2={hx}
                  y2={hy}
                  stroke={color}
                  strokeWidth={2.4 * inv}
                  strokeDasharray={`${5 * inv} ${4 * inv}`}
                />
                <circle cx={x1} cy={y1} r={5.5 * inv} fill={color} />
                <circle cx={hx} cy={hy} r={5.5 * inv} fill={color} />
                {renderCalloutSvg((x1 + hx) / 2, (y1 + hy) / 2 - 18 * inv, [previewLabel], color, true)}
              </g>
            );
          }

          if (activeTool === 'ANGLE' && draftPoints.length > 0 && activeTargetNorm) {
            const pts = [...draftPoints, activeTargetNorm];
            const ptsStr = pts.map((p) => `${p.x * W},${p.y * H}`).join(' ');
            return (
              <g>
                <polyline
                  points={ptsStr}
                  fill="none"
                  stroke="#FB7185"
                  strokeWidth={2.2 * inv}
                  strokeDasharray={`${5 * inv} ${4 * inv}`}
                />
                {pts.map((p, i) => (
                  <circle key={i} cx={p.x * W} cy={p.y * H} r={4.5 * inv} fill="#FB7185" />
                ))}
                {pts.length === 3 &&
                  renderCalloutSvg(
                    pts[1].x * W,
                    pts[1].y * H - 28 * inv,
                    [
                      `${computeAngleDegrees(
                        pts[0],
                        pts[1],
                        pts[2],
                        W / Math.max(1, H)
                      ).toFixed(1)}°`,
                    ],
                    '#FB7185',
                    true
                  )}
              </g>
            );
          }

          if (activeTool === 'AREA' && draftPoints.length > 0 && activeTargetNorm) {
            const pts = [...draftPoints, activeTargetNorm];
            const ptsStr = pts.map((p) => `${p.x * W},${p.y * H}`).join(' ');
            return (
              <g>
                {pts.length >= 3 && (
                  <polygon
                    points={ptsStr}
                    fill="#34D399"
                    fillOpacity={0.14}
                    stroke="#34D399"
                    strokeWidth={2 * inv}
                    strokeDasharray={`${5 * inv} ${4 * inv}`}
                  />
                )}
                {pts.length === 2 && (
                  <line
                    x1={pts[0].x * W}
                    y1={pts[0].y * H}
                    x2={pts[1].x * W}
                    y2={pts[1].y * H}
                    stroke="#34D399"
                    strokeWidth={2 * inv}
                    strokeDasharray={`${5 * inv} ${4 * inv}`}
                  />
                )}
                {pts.map((p, i) => (
                  <circle
                    key={i}
                    cx={p.x * W}
                    cy={p.y * H}
                    r={(i === 0 && draftPoints.length >= 3 ? 7 : 4.5) * inv}
                    fill="#34D399"
                    stroke="#0B0F14"
                    strokeWidth={1.5 * inv}
                  />
                ))}
              </g>
            );
          }

          if (activeTool === 'DUCT') {
            return (
              <DuctDraftOverlayLayer
                renderedPage={renderedPage}
                inv={inv}
                language={language}
                displayUnit={displayUnit}
                ductDimUnit={ductDimUnit}
                currentCalibration={currentCalibration}
                draftPoints={draftPoints}
                activeTargetNorm={activeTargetNorm}
                isCrosshairActive={isCrosshairActive}
                ductDrawMode={ductDrawMode}
                ductPlacementMode={ductPlacementMode}
                ductSnapMode={ductSnapMode}
                pendingArcApex={pendingArcApex}
                draftSegmentCurves={draftSegmentCurves}
                activeDuctSegments={activeDuctSegments}
                ductDraftSegments={ductDraftSegments}
                ductDraftMeta={ductDraftMeta}
                reducerEndMeta={reducerEndMeta}
                activeDuctZone={activeDuctZone}
                smartDuctAnalysis={smartDuctAnalysis}
                mergedDuctEvents={mergedDuctEvents}
                focusedVertex={focusedVertex}
                focusedDuctSegmentIndex={focusedDuctSegmentIndex}
                editingDuctMeasurement={editingDuctMeasurement}
                ductLeaderPickTargetActive={ductLeaderPickTargetActive}
                hoveredCadArc={hoveredCadArc}
                crosshairArcElbowHit={crosshairResolved.arcElbowHit}
                hoveredCadElbow={hoveredCadElbow}
                activeDuctSmartGuide={activeDuctSmartGuide}
                activeStopBadgeText={activeUpcomingStopLabel}
                focusDuctSegmentForQuickEdit={focusDuctSegmentForQuickEdit}
              />
            );
          }

          return null;
        })()}

      <DuctLeaderTetherAndMarqueeLayer
        renderedPage={renderedPage}
        inv={inv}
        language={language}
        tetherLink={liveDuctLineInfo?.leaderTagLink ?? activeLeaderTether ?? null}
        ductBoxMarqueeRect={ductBoxMarqueeRect}
        ductLeaderPickTargetActive={ductLeaderPickTargetActive}
        tagReadMarqueeRect={tagReadMarqueeRect}
        activeTargetNorm={activeTargetNorm}
      />

      {highlightedFittingGroup && highlightedFittingGroup.items.length > 0 && (
        <DuctFittingsOverlayLayer
          renderedPage={renderedPage}
          inv={inv}
          highlightedFittingGroup={highlightedFittingGroup}
          focusedFittingTarget={focusedFittingTarget}
          isMobileProfile={isMobileProfile}
          isFastPanOrZoom={isPanningGesture || isGesturingFast}
        />
      )}

      {/* Live Snap to Geometry HVAC Duct Centerline Overlay */}
      {geometrySnapEnabled &&
        draftPoints.length === 0 &&
        !isDraggingAnyHandle &&
        !pendingQuickScale &&
        !isPanningGesture &&
        (() => {
          const activeCl =
            hoveredCenterline ??
            (isCrosshairActive ? crosshairResolved.centerlineHit : null);
          if (!activeCl) return null;
          const W = renderedPage.width;
          const H = renderedPage.height;
          const [c1, c2] = activeCl.centerline;
          const x1 = c1.x * W;
          const y1 = c1.y * H;
          const x2 = c2.x * W;
          const y2 = c2.y * H;
          const clDist = formatDistanceLabel(
            c1,
            c2,
            W,
            H,
            currentCalibration,
            displayUnit,
            language
          );
          const widthText = formatWidthNormText(activeCl.widthNormIso);
          const layerName = getLayerLabel(activeCl.layerIndex);
          const sourceTag =
            activeCl.source === 'EDGE_CONTRAST'
              ? t.snapGeometryEdgeSource
              : t.snapGeometryVecSource;
          const headerLine = layerName
            ? `${t.snapCenterlineTag} · ${layerName}`
            : `${t.snapCenterlineTag} · ${sourceTag}`;
          const metricLine = widthText
            ? `${clDist.text} · ${t.ductWidthShort}: ${widthText}`
            : clDist.text;

          return (
            <g data-testid="geometry-centerline-overlay" className="pointer-events-none">
              {activeCl.wall1 && activeCl.wall2 && (
                <polygon
                  points={`${activeCl.wall1[0].x * W},${activeCl.wall1[0].y * H} ${activeCl.wall1[1].x * W},${activeCl.wall1[1].y * H} ${activeCl.wall2[1].x * W},${activeCl.wall2[1].y * H} ${activeCl.wall2[0].x * W},${activeCl.wall2[0].y * H}`}
                  fill="#F59E0B"
                  fillOpacity={0.14}
                  stroke="#F59E0B"
                  strokeOpacity={0.35}
                  strokeWidth={1.2 * inv}
                />
              )}
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#00E5FF"
                strokeOpacity={0.32}
                strokeWidth={9 * inv}
                strokeLinecap="round"
              />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke="#F59E0B"
                strokeWidth={3.4 * inv}
                strokeDasharray={`${8 * inv} ${4 * inv}`}
                strokeLinecap="round"
              />
              {renderEndTicksSvg(x1, y1, x2, y2, '#F59E0B')}
              <circle
                cx={x1}
                cy={y1}
                r={4.8 * inv}
                fill="#F59E0B"
                stroke="#0B0F14"
                strokeWidth={1.4 * inv}
              />
              <circle
                cx={x2}
                cy={y2}
                r={4.8 * inv}
                fill="#F59E0B"
                stroke="#0B0F14"
                strokeWidth={1.4 * inv}
              />
              <circle
                cx={activeCl.snappedPoint.x * W}
                cy={activeCl.snappedPoint.y * H}
                r={5.5 * inv}
                fill="#00E5FF"
                stroke="#0B0F14"
                strokeWidth={1.5 * inv}
              />
              {renderCalloutSvg(
                activeCl.snappedPoint.x * W,
                Math.max(82 * inv, Math.min(H - 64 * inv, activeCl.snappedPoint.y * H - 28 * inv)),
                [headerLine, metricLine, t.hoverTapToMeasureCenterline],
                '#F59E0B',
                true
              )}
            </g>
          );
        })()}

      {/* Prominent Viewport CAD Elbow Highlight Overlay */}
      {activeTool === 'DUCT' &&
        !isPanningGesture &&
        !isGesturingFast &&
        !pendingQuickScale &&
        viewportCadElbows.length > 0 && (
          <DuctViewportCadElbowsLayer
            renderedPage={renderedPage}
            inv={inv}
            viewportWidth={viewportWidth}
            viewportCadElbows={viewportCadElbows}
            hoveredCadElbow={hoveredCadElbow}
            hoveredCadArc={hoveredCadArc}
          />
        )}

      {/* Live Smart Viewport Duct Shape & HVAC Symbol Overlay */}
      {activeTool === 'DUCT' &&
        !isPanningGesture &&
        !isGesturingFast &&
        !pendingQuickScale &&
        (mergedSmartViewport.ductLines.length > 0 ||
          mergedSmartViewport.symbols.length > 0) && (
          <DuctSmartViewportLayer
            renderedPage={renderedPage}
            inv={inv}
            language={language}
            viewportWidth={viewportWidth}
            mergedSmartViewport={mergedSmartViewport}
            smartOverlayFilters={smartOverlayFilters}
            hoveredSmartSymbol={hoveredSmartSymbol}
          />
        )}

      {/* Live Giant Duct Line Trace Highlight */}
      {activeTool === 'DUCT' &&
        draftPoints.length === 0 &&
        !isDraggingAnyHandle &&
        !pendingQuickScale &&
        !isPanningGesture &&
        (hoveredGiantDuct ?? crosshairResolved.giantDuctHit) && (
          <DuctGiantTraceHoverLayer
            renderedPage={renderedPage}
            inv={inv}
            language={language}
            displayUnit={displayUnit}
            currentCalibration={currentCalibration}
            activeTrace={(hoveredGiantDuct ?? crosshairResolved.giantDuctHit)!}
            getLayerLabel={getLayerLabel}
          />
        )}

      {/* Live CAD/PDF Polyline & Closed Polygon Detection Highlight */}
      {(() => {
        const pointerHasTarget = Boolean(hoveredShape || hoveredSegment || hoveredCenterline);
        const activeShapeHit = !isPanningGesture && !hoveredCenterline
          ? (hoveredShape ??
            (!pointerHasTarget && isCrosshairActive ? crosshairResolved.shapeHit : null))
          : null;
        const shapeAllowed =
          activeShapeHit &&
          !isDraggingAnyHandle &&
          !pendingQuickScale &&
          draftPoints.length === 0 &&
          (isCrosshairActive ||
            hoverMeasureEnabled ||
            activeTool === 'DISTANCE' ||
            activeTool === 'AREA');

        if (shapeAllowed && activeShapeHit) {
          const W = renderedPage.width;
          const H = renderedPage.height;
          const pts = activeShapeHit.shape.points;
          const ptsStr = pts.map((p) => `${p.x * W},${p.y * H}`).join(' ');

          const shapeLayerName = getLayerLabel(activeShapeHit.shape.layerIndex);
          if (activeShapeHit.shape.closed) {
            const m = computePolygonMetrics(
              pts,
              W,
              H,
              currentCalibration,
              displayUnit,
              language
            );
            const accent = '#10B981';
            return (
              <g data-testid="detected-polygon-highlight" className="pointer-events-none">
                <polygon
                  points={ptsStr}
                  fill="none"
                  stroke={accent}
                  strokeOpacity={0.28}
                  strokeWidth={8.5 * inv}
                  strokeLinejoin="round"
                />
                <polygon
                  points={ptsStr}
                  fill={accent}
                  fillOpacity={0.2}
                  stroke={accent}
                  strokeWidth={3.2 * inv}
                  strokeLinejoin="round"
                />
                {pts.map((p, idx) => (
                  <circle
                    key={idx}
                    cx={p.x * W}
                    cy={p.y * H}
                    r={4.2 * inv}
                    fill={accent}
                    stroke="#0B0F14"
                    strokeWidth={1.4 * inv}
                  />
                ))}
                {renderCalloutSvg(
                  m.centroid.x * W,
                  m.centroid.y * H,
                  [
                    shapeLayerName ? `${t.polygonTag} · ${shapeLayerName}` : t.polygonTag,
                    `${m.areaText} · ${t.perimeterShort} ${m.perimeterText}`,
                    t.hoverTapToMeasurePolygon,
                  ],
                  accent,
                  true
                )}
              </g>
            );
          }

          const pm = computePolylineMetrics(
            pts,
            W,
            H,
            currentCalibration,
            displayUnit,
            language
          );
          const accent = '#38BDF8';
          return (
            <g data-testid="detected-polyline-highlight" className="pointer-events-none">
              <polyline
                points={ptsStr}
                fill="none"
                stroke={accent}
                strokeOpacity={0.28}
                strokeWidth={9 * inv}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <polyline
                points={ptsStr}
                fill="none"
                stroke={accent}
                strokeWidth={3.8 * inv}
                strokeOpacity={0.95}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {pts.map((p, idx) => (
                <circle
                  key={idx}
                  cx={p.x * W}
                  cy={p.y * H}
                  r={4.2 * inv}
                  fill={accent}
                  stroke="#0B0F14"
                  strokeWidth={1.4 * inv}
                />
              ))}
              {renderCalloutSvg(
                pm.labelAnchor.x * W,
                pm.labelAnchor.y * H - 24 * inv,
                [
                  shapeLayerName
                    ? `${t.polylineTag} (${pts.length - 1}) · ${shapeLayerName}`
                    : `${t.polylineTag} (${pts.length - 1})`,
                  pm.text,
                  t.hoverTapToMeasurePolyline,
                ],
                accent,
                true
              )}
            </g>
          );
        }

        const isLineHoverTool =
          activeTool === 'DISTANCE' || activeTool === 'SCALE' || activeTool === 'PAN';
        const activeSegHit =
          !isPanningGesture &&
          isLineHoverTool &&
          !hoveredCenterline &&
          !(geometrySnapEnabled && isCrosshairActive && crosshairResolved.centerlineHit)
            ? (hoveredSegment ??
              (!pointerHasTarget && isCrosshairActive ? crosshairResolved.segmentHit : null))
            : null;
        const segAllowed =
          activeSegHit &&
          !activeShapeHit &&
          !isDraggingAnyHandle &&
          !pendingQuickScale &&
          draftPoints.length === 0 &&
          (isCrosshairActive ||
            hoverMeasureEnabled ||
            activeTool === 'DISTANCE' ||
            activeTool === 'SCALE');
        if (!segAllowed || !activeSegHit) {
          return null;
        }
        const W = renderedPage.width;
        const H = renderedPage.height;
        const chain = activeSegHit.recognizedChain;
        const p1 = chain ? chain.p1 : activeSegHit.segment.p1;
        const p2 = chain ? chain.p2 : activeSegHit.segment.p2;
        const x1 = p1.x * W;
        const y1 = p1.y * H;
        const x2 = p2.x * W;
        const y2 = p2.y * H;
        const dx = x2 - x1;
        const dy = y2 - y1;
        const segLen = Math.hypot(dx, dy) || 1;
        let nx = -dy / segLen;
        let ny = dx / segLen;
        if (ny > 0) {
          nx = -nx;
          ny = -ny;
        }
        const dist = formatDistanceLabel(
          p1,
          p2,
          W,
          H,
          currentCalibration,
          displayUnit,
          language
        );
        const deg =
          Math.round(Math.abs((Math.atan2(dy, dx) * 180) / Math.PI) * 10) / 10;
        const hoverColor =
          activeTool === 'SCALE'
            ? '#FFB300'
            : activeTool === 'PAN'
              ? '#34D399'
              : preferredStrokeColor;
        const segLayerName = getLayerLabel(
          chain ? chain.layerIndex : activeSegHit.segment.layerIndex
        );
        const isChain = Boolean(chain && chain.segmentCount >= 2);
        const badgeTitle = isChain
          ? `${segLayerName ? `${segLayerName} · ` : ''}${t.recognizedLineTag} (${chain!.segmentCount})`
          : segLayerName || undefined;
        const actionHint =
          activeTool === 'SCALE'
            ? t.hoverTapToSetLineScale
            : isChain
              ? t.hoverTapToMeasureChain
              : t.hoverTapToMeasure;
        const calloutLines = badgeTitle
          ? [badgeTitle, `${dist.text} · ${deg}°`, actionHint]
          : [`${dist.text} · ${deg}°`, actionHint];

        return (
          <g
            data-testid={
              isChain ? 'recognized-line-chain-highlight' : 'recognized-line-highlight'
            }
            className="pointer-events-none"
          >
            {isChain && (
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={hoverColor}
                strokeWidth={10 * inv}
                strokeOpacity={0.25}
                strokeLinecap="round"
              />
            )}
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke={hoverColor}
              strokeWidth={(isChain ? 4.4 : 3.8) * inv}
              strokeOpacity={0.92}
              strokeLinecap="round"
            />
            <circle
              cx={x1}
              cy={y1}
              r={(isChain ? 5.5 : 4.5) * inv}
              fill={hoverColor}
              stroke="#0B0F14"
              strokeWidth={1.3 * inv}
            />
            <circle
              cx={x2}
              cy={y2}
              r={(isChain ? 5.5 : 4.5) * inv}
              fill={hoverColor}
              stroke="#0B0F14"
              strokeWidth={1.3 * inv}
            />
            {renderCalloutSvg(
              (x1 + x2) / 2 + nx * 26 * inv,
              (y1 + y2) / 2 + ny * 26 * inv,
              calloutLines,
              hoverColor,
              true
            )}
          </g>
        );
      })()}

      {/* Live Smart Clearance & Wall-to-Duct Laser Preview */}
      {activeTool === 'CLEARANCE' &&
        activeClearanceProbe &&
        !isPanningGesture &&
        !isDraggingAnyHandle &&
        !pendingQuickScale && (() => {
          const W = renderedPage.width;
          const H = renderedPage.height;
          const probe = activeClearanceProbe;
          const primary = probe.primarySpan;
          const highlightedEdges =
            probe.highlightedDuctOuterEdges && probe.highlightedDuctOuterEdges.length > 0
              ? probe.highlightedDuctOuterEdges
              : lockedClearanceSource?.edges;

          return (
            <g className="pointer-events-none" data-testid="clearance-laser-svg">
              {highlightedEdges?.map((ed, idx) => (
                <line
                  key={`clr-src-${idx}`}
                  x1={ed.p1.x * W}
                  y1={ed.p1.y * H}
                  x2={ed.p2.x * W}
                  y2={ed.p2.y * H}
                  stroke="#34D399"
                  strokeWidth={2.4 * inv}
                  strokeOpacity={0.85}
                  strokeLinecap="round"
                />
              ))}

              {probe.mode === 'FOUR_WAY_CROSS' &&
                probe.crossSpans
                  .filter((s) => s.id !== primary?.id)
                  .map((span) => {
                    const sx1 = span.p1.x * W;
                    const sy1 = span.p1.y * H;
                    const sx2 = span.p2.x * W;
                    const sy2 = span.p2.y * H;
                    const tickColor =
                      span.targetKind === 'CAD_WALL'
                        ? '#F59E0B'
                        : span.targetKind === 'DUCT_OUTER'
                          ? '#34D399'
                          : '#38BDF8';
                    return (
                      <g key={span.id} opacity={0.78}>
                        <line
                          x1={sx1}
                          y1={sy1}
                          x2={sx2}
                          y2={sy2}
                          stroke="#38BDF8"
                          strokeWidth={1.3 * inv}
                          strokeDasharray={`${4 * inv} ${3 * inv}`}
                        />
                        {renderEndTicksSvg(sx1, sy1, sx2, sy2, tickColor)}
                        {renderCalloutSvg(
                          (sx1 + sx2) / 2,
                          (sy1 + sy2) / 2,
                          [span.formattedText],
                          '#38BDF8',
                          false,
                          0.78
                        )}
                      </g>
                    );
                  })}

              {primary && (() => {
                const x1 = primary.p1.x * W;
                const y1 = primary.p1.y * H;
                const x2 = primary.p2.x * W;
                const y2 = primary.p2.y * H;
                const dx = x2 - x1;
                const dy = y2 - y1;
                const len = Math.hypot(dx, dy) || 1;
                let nx = -dy / len;
                let ny = dx / len;
                if (ny > 0) {
                  nx = -nx;
                  ny = -ny;
                }
                const p1TickColor =
                  primary.sourceKind === 'DUCT_OUTER'
                    ? '#34D399'
                    : primary.sourceKind === 'CAD_WALL'
                      ? '#F59E0B'
                      : '#00E5FF';
                const p2TickColor =
                  primary.targetKind === 'DUCT_OUTER'
                    ? '#34D399'
                    : primary.targetKind === 'CAD_WALL'
                      ? '#F59E0B'
                      : '#00E5FF';
                const liveClearanceEval = evaluateClearanceStatus(
                  primary.trueGapMm,
                  minClearanceMm
                );
                const liveBeamColor = getClearanceStatusStyle(liveClearanceEval.status).stroke;
                const liveVerdictText =
                  liveClearanceEval.status === 'CLASH'
                    ? `✕ ${t.clearanceClashLabel}${liveClearanceEval.deficitMm ? ` (-${liveClearanceEval.deficitMm}mm)` : ''}`
                    : liveClearanceEval.status === 'WARN'
                      ? `⚠ ${t.clearanceWarnLabel}`
                      : liveClearanceEval.status === 'PASS'
                        ? `✓ ${t.clearancePassLabel}`
                        : null;
                const surfaceSubtitle = `${t.clearanceSurfaceNames[primary.sourceKind]} · ${t.clearanceSurfaceNames[primary.targetKind]}`;

                return (
                  <g>
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={liveBeamColor}
                      strokeOpacity={0.26}
                      strokeWidth={5.5 * inv}
                      strokeLinecap="round"
                    />
                    <line
                      x1={x1}
                      y1={y1}
                      x2={x2}
                      y2={y2}
                      stroke={liveBeamColor}
                      strokeWidth={1.9 * inv}
                      strokeLinecap="round"
                    />
                    {renderEndTicksSvg(x1, y1, x2, y2, liveBeamColor)}
                    <circle
                      cx={x1}
                      cy={y1}
                      r={3.8 * inv}
                      fill={p1TickColor}
                      stroke="#0B0F14"
                      strokeWidth={1.2 * inv}
                    />
                    <circle
                      cx={x2}
                      cy={y2}
                      r={3.8 * inv}
                      fill={p2TickColor}
                      stroke="#0B0F14"
                      strokeWidth={1.2 * inv}
                    />
                    {renderCalloutSvg(
                      (x1 + x2) / 2 + nx * 20 * inv,
                      (y1 + y2) / 2 + ny * 20 * inv,
                      [
                        liveVerdictText
                          ? `${primary.formattedText} · ${liveVerdictText}`
                          : primary.formattedText,
                        surfaceSubtitle,
                      ],
                      liveBeamColor,
                      true,
                      0.94
                    )}
                  </g>
                );
              })()}

              <circle
                cx={probe.probePoint.x * W}
                cy={probe.probePoint.y * H}
                r={3.2 * inv}
                fill="#00E5FF"
                stroke="#0B0F14"
                strokeWidth={1.1 * inv}
              />
            </g>
          );
        })()}

      {/* Live Magnetic Snap Visual Highlight */}
      {loupeSnapInfo &&
        (isCrosshairActive || isDraggingAnyHandle || isTouchPressAiming) && (
          <>
            {(isCrosshairActive || isTouchPressAiming) &&
              activeRawAimNorm &&
              activeTargetNorm &&
              (activeRawAimNorm.x !== activeTargetNorm.x ||
                activeRawAimNorm.y !== activeTargetNorm.y) && (
                <line
                  x1={activeRawAimNorm.x * renderedPage.width}
                  y1={activeRawAimNorm.y * renderedPage.height}
                  x2={activeTargetNorm.x * renderedPage.width}
                  y2={activeTargetNorm.y * renderedPage.height}
                  stroke="#34D399"
                  strokeWidth={1.6 * inv}
                  strokeDasharray={`${3 * inv} ${2 * inv}`}
                />
              )}
            {renderSnapGlyphSvg(loupeSnapInfo, renderedPage.width, renderedPage.height)}
          </>
        )}

      {/* Animated Target Beacon when Jumping from Quantities Table */}
      {jumpBeacon && jumpBeacon.pageIndex === currentPageIndex && (
        <g
          key={`jb-${jumpBeacon.nonce}`}
          data-testid="canvas-jump-beacon"
          className="pointer-events-none"
        >
          {jumpBeacon.points.length >= 2 && (
            <polyline
              points={jumpBeacon.points
                .map((p) => `${p.x * renderedPage.width},${p.y * renderedPage.height}`)
                .join(' ')}
              fill="none"
              stroke="#00E5FF"
              strokeWidth={9 * inv}
              strokeOpacity={0.42}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          <circle
            cx={jumpBeacon.centerXNorm * renderedPage.width}
            cy={jumpBeacon.centerYNorm * renderedPage.height}
            r={18 * inv}
            fill="#00E5FF"
            fillOpacity={0.16}
            stroke="#00E5FF"
            strokeWidth={2 * inv}
            className="animate-ping"
            style={{
              transformOrigin: `${jumpBeacon.centerXNorm * renderedPage.width}px ${jumpBeacon.centerYNorm * renderedPage.height}px`,
            }}
          />
          <circle
            cx={jumpBeacon.centerXNorm * renderedPage.width}
            cy={jumpBeacon.centerYNorm * renderedPage.height}
            r={11 * inv}
            fill="none"
            stroke="#F59E0B"
            strokeWidth={2.2 * inv}
          />
        </g>
      )}
    </svg>
  );
};
