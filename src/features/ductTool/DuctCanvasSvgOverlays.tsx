import React from 'react';
import type {
  AppLanguage,
  DuctFittingGroupRow,
  DuctLeaderTagLink,
  DuctPlacementMode,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctSmartCursorGuide,
  DuctSnapMode,
  DuctVertexEvent,
  GiantDuctTraceResult,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  NormalizedRect,
  PageCalibration,
  RenderedPage,
  SmartDetectedHvacSymbol,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import {
  buildDoubleWallDuctSvgData,
  buildSvgPathWithCurves,
  computePolylineMetrics,
} from '../../utils/geometry';
import type {
  analyzeDuctDraftPath,
  CadArcElbowHit,
  CadViewportElbowHighlight,
} from '../../utils/smartDuctPathEngine';
import {
  ActiveDuctZoneState,
  resolveDoubleWallSegmentStartWidths,
  resolveDoubleWallSegmentStartWidthsFromMeta,
} from '../../utils/ductSnapAndReducer';
import {
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from '../../utils/hvacFittingAutoNameInfo';
import type {
  ReducerEndMetaState,
  SmartDuctDraftMetaState,
} from '../../components/SmartDuctRunHud';
import type { FocusedVertexTarget } from './useDuctToolState';
import type { MergedSmartViewportState } from './useDuctViewportScanners';

function renderDuctCalloutSvg(
  cx: number,
  cy: number,
  lines: string[],
  accent: string,
  selected: boolean,
  inv: number,
  scaleMul = 1
) {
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
}

export interface DuctDraftOverlayLayerProps {
  renderedPage: RenderedPage;
  inv: number;
  language: AppLanguage;
  displayUnit: MeasurementUnit;
  ductDimUnit: 'mm' | 'cm';
  currentCalibration: PageCalibration | undefined;
  draftPoints: NormalizedPoint[];
  activeTargetNorm: NormalizedPoint | null;
  isCrosshairActive: boolean;
  ductDrawMode: 'P2P' | 'AUTO';
  ductPlacementMode: DuctPlacementMode;
  ductSnapMode: DuctSnapMode;
  pendingArcApex: NormalizedPoint | null;
  draftSegmentCurves: DuctSegmentCurve[];
  activeDuctSegments: DuctSegmentSpec[];
  ductDraftSegments: DuctSegmentSpec[];
  ductDraftMeta: SmartDuctDraftMetaState;
  reducerEndMeta: ReducerEndMetaState;
  activeDuctZone: ActiveDuctZoneState;
  smartDuctAnalysis: ReturnType<typeof analyzeDuctDraftPath> | null;
  mergedDuctEvents: DuctVertexEvent[];
  focusedVertex: FocusedVertexTarget | null;
  focusedDuctSegmentIndex: number | null;
  editingDuctMeasurement: MeasurementItem | null;
  ductLeaderPickTargetActive: boolean;
  hoveredCadArc: { hit: CadArcElbowHit; label: string } | null;
  crosshairArcElbowHit: CadArcElbowHit | null | undefined;
  hoveredCadElbow: { hit: CadViewportElbowHighlight; label: string } | null;
  activeDuctSmartGuide: DuctSmartCursorGuide | null;
  activeStopBadgeText: string | null;
  focusDuctSegmentForQuickEdit: (segIdx: number, clientPos: { x: number; y: number }) => void;
}

const DuctDraftOverlayLayerComponent: React.FC<DuctDraftOverlayLayerProps> = ({
  renderedPage,
  inv,
  language,
  displayUnit,
  ductDimUnit,
  currentCalibration,
  draftPoints,
  activeTargetNorm,
  isCrosshairActive,
  ductDrawMode,
  ductPlacementMode,
  ductSnapMode,
  pendingArcApex,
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
  ductLeaderPickTargetActive,
  hoveredCadArc,
  crosshairArcElbowHit,
  hoveredCadElbow,
  activeDuctSmartGuide,
  activeStopBadgeText,
  focusDuctSegmentForQuickEdit,
}) => {
  const t = TRANSLATIONS[language];
  const W = renderedPage.width;
  const H = renderedPage.height;

  const hasPreviewTarget =
    Boolean(activeTargetNorm) &&
    !ductLeaderPickTargetActive &&
    (isCrosshairActive || ductDrawMode === 'P2P');
  const previewCurves: DuctSegmentCurve[] = [...draftSegmentCurves];
  if (
    ductPlacementMode === 'ELBOW_ARC' &&
    pendingArcApex &&
    hasPreviewTarget &&
    activeTargetNorm &&
    draftPoints.length >= 1
  ) {
    previewCurves.push({
      segmentIndex: draftPoints.length - 1,
      kind: 'ELBOW_ARC',
      apex: pendingArcApex,
    });
  }

  const activeArcOverlay =
    hoveredCadArc ??
    (crosshairArcElbowHit
      ? (() => {
          const h = crosshairArcElbowHit;
          const totalArcMm =
            ductDraftMeta.elbowRadiusMode === 'HEEL' && h.heelArcLengthMm
              ? h.heelArcLengthMm
              : h.arcLengthMm;
          const rPrimary =
            ductDraftMeta.elbowRadiusMode === 'HEEL' && h.heelRadiusMm
              ? `RH${h.heelRadiusMm}`
              : h.radiusMm
                ? `R${h.radiusMm}`
                : '';
          const rSecondary =
            ductDraftMeta.elbowRadiusMode === 'HEEL'
              ? h.radiusMm && h.radiusMm !== h.heelRadiusMm
                ? `R${h.radiusMm}`
                : ''
              : h.heelRadiusMm && h.heelRadiusMm !== h.radiusMm
                ? `RH${h.heelRadiusMm}`
                : '';
          return {
            hit: h,
            label: [
              `${Math.round(h.sweepDeg)}°`,
              rPrimary,
              rSecondary,
              totalArcMm ? `L=${totalArcMm}mm` : '',
            ]
              .filter(Boolean)
              .join(' · '),
          };
        })()
      : null);

  const visualArcOverlay =
    activeArcOverlay ??
    (hoveredCadElbow && hoveredCadElbow.hit.kind === 'ARC'
      ? {
          hit: hoveredCadElbow.hit.arcHit ?? hoveredCadElbow.hit,
          label: hoveredCadElbow.label,
        }
      : null);

  const aspect = W / Math.max(1, H);
  let pts = draftPoints;
  if (
    activeArcOverlay &&
    !pendingArcApex &&
    ductSnapMode !== 'FREE' &&
    (ductPlacementMode === 'ELBOW_ARC' ||
      (ductSnapMode === 'CAD' && ductPlacementMode === 'STRAIGHT')) &&
    activeArcOverlay.hit.arcSamples.length >= 2
  ) {
    const s0 = activeArcOverlay.hit.arcSamples[0];
    const sLast = activeArcOverlay.hit.arcSamples[activeArcOverlay.hit.arcSamples.length - 1];
    if (draftPoints.length === 0) {
      pts = [s0, sLast];
      previewCurves.push({
        segmentIndex: 0,
        kind: 'ELBOW_ARC',
        apex: activeArcOverlay.hit.snapPoint,
        arcRadiusMm: activeArcOverlay.hit.radiusMm,
        heelRadiusMm: activeArcOverlay.hit.heelRadiusMm,
        arcLengthMm: activeArcOverlay.hit.arcLengthMm,
        heelArcLengthMm: activeArcOverlay.hit.heelArcLengthMm,
        angleDeg: Math.round(activeArcOverlay.hit.sweepDeg),
      });
    } else {
      const prevPt = draftPoints[draftPoints.length - 1];
      const d0 = Math.hypot((s0.x - prevPt.x) * aspect, s0.y - prevPt.y);
      const dLast = Math.hypot((sLast.x - prevPt.x) * aspect, sLast.y - prevPt.y);
      const nearEnd = d0 <= dLast ? s0 : sLast;
      const farEnd = d0 <= dLast ? sLast : s0;
      const needBridge = Math.min(d0, dLast) > 0.015;
      const segIdx = needBridge ? draftPoints.length : draftPoints.length - 1;
      pts = needBridge ? [...draftPoints, nearEnd, farEnd] : [...draftPoints, farEnd];
      previewCurves.push({
        segmentIndex: segIdx,
        kind: 'ELBOW_ARC',
        apex: activeArcOverlay.hit.snapPoint,
        arcRadiusMm: activeArcOverlay.hit.radiusMm,
        heelRadiusMm: activeArcOverlay.hit.heelRadiusMm,
        arcLengthMm: activeArcOverlay.hit.arcLengthMm,
        heelArcLengthMm: activeArcOverlay.hit.heelArcLengthMm,
        angleDeg: Math.round(activeArcOverlay.hit.sweepDeg),
      });
    }
  } else if (hasPreviewTarget && activeTargetNorm && draftPoints.length > 0) {
    pts = [...draftPoints, activeTargetNorm];
    if (!editingDuctMeasurement && ductPlacementMode === 'REDUCER') {
      const rw =
        Number(reducerEndMeta.widthMm) > 0
          ? Math.round(Number(reducerEndMeta.widthMm))
          : Number(activeDuctZone.widthMm) > 0
            ? Math.round(Number(activeDuctZone.widthMm))
            : undefined;
      const rh =
        Number(reducerEndMeta.heightMm) > 0
          ? Math.round(Number(reducerEndMeta.heightMm))
          : Number(activeDuctZone.heightMm) > 0
            ? Math.round(Number(activeDuctZone.heightMm))
            : undefined;
      const rd =
        Number(reducerEndMeta.diameterMm) > 0
          ? Math.round(Number(reducerEndMeta.diameterMm))
          : Number(activeDuctZone.diameterMm) > 0
            ? Math.round(Number(activeDuctZone.diameterMm))
            : undefined;
      if (rw || rh || rd) {
        previewCurves.push({
          segmentIndex: draftPoints.length - 1,
          kind: 'REDUCER',
          ...(rw ? { endWidthMm: rw } : {}),
          ...(rh ? { endHeightMm: rh } : {}),
          ...(rd ? { endDiameterMm: rd } : {}),
        });
      }
    }
  }

  const draftCurvePath = pts.length >= 2 ? buildSvgPathWithCurves(pts, previewCurves, W, H) : null;
  const pm =
    pts.length >= 2
      ? computePolylineMetrics(
          pts,
          W,
          H,
          currentCalibration,
          displayUnit,
          language,
          previewCurves
        )
      : null;
  const draftDuctW =
    Number(ductDraftMeta.widthMm) > 0
      ? Number(ductDraftMeta.widthMm)
      : smartDuctAnalysis?.suggestedSize.widthMm;
  const draftDuctDia =
    Number(ductDraftMeta.diameterMm) > 0
      ? Number(ductDraftMeta.diameterMm)
      : smartDuctAnalysis?.suggestedSize.diameterMm;
  const draftIsRound = ductDraftMeta.shape === 'ROUND' || ductDraftMeta.shape === 'FLEX';
  const draftPrimaryDim = draftIsRound ? draftDuctDia : draftDuctW;
  const baseDraftSegWidths =
    (smartDuctAnalysis?.sections && smartDuctAnalysis.sections.length > 0
      ? resolveDoubleWallSegmentStartWidths(
          smartDuctAnalysis.sections,
          previewCurves,
          draftPrimaryDim
        )
      : resolveDoubleWallSegmentStartWidthsFromMeta(Math.max(0, pts.length - 1), {
          shape: ductDraftMeta.shape,
          widthMm: draftDuctW,
          diameterMm: draftDuctDia,
          segments: ductDraftSegments,
          segmentCurves: previewCurves,
        })) ?? [];
  const zonePreviewW =
    activeDuctZone.shape === 'ROUND' || activeDuctZone.shape === 'FLEX'
      ? Number(activeDuctZone.diameterMm) > 0
        ? Number(activeDuctZone.diameterMm)
        : draftDuctDia
      : Number(activeDuctZone.widthMm) > 0
        ? Number(activeDuctZone.widthMm)
        : draftDuctW;
  const draftSegWidthsMm =
    pts.length - 1 > baseDraftSegWidths.length
      ? [...baseDraftSegWidths, zonePreviewW]
      : baseDraftSegWidths;
  const draftDoubleWallData =
    pts.length >= 2
      ? buildDoubleWallDuctSvgData(
          pts,
          previewCurves,
          draftDuctW,
          draftDuctDia,
          ductDraftMeta.shape,
          currentCalibration,
          W,
          H,
          draftSegWidthsMm
        )
      : null;
  const activeCorridorGuide = !visualArcOverlay && activeTargetNorm ? activeDuctSmartGuide : null;

  return (
    <g data-testid="smart-duct-draft-overlay">
      {activeCorridorGuide && (
        <g data-testid="duct-corridor-guide" className="pointer-events-none">
          {activeCorridorGuide.wall1 && (
            <line
              x1={activeCorridorGuide.wall1[0].x * W}
              y1={activeCorridorGuide.wall1[0].y * H}
              x2={activeCorridorGuide.wall1[1].x * W}
              y2={activeCorridorGuide.wall1[1].y * H}
              stroke="#38BDF8"
              strokeOpacity={0.38}
              strokeWidth={1.6 * inv}
              strokeDasharray={`${5 * inv} ${4 * inv}`}
            />
          )}
          {activeCorridorGuide.wall2 && (
            <line
              x1={activeCorridorGuide.wall2[0].x * W}
              y1={activeCorridorGuide.wall2[0].y * H}
              x2={activeCorridorGuide.wall2[1].x * W}
              y2={activeCorridorGuide.wall2[1].y * H}
              stroke="#38BDF8"
              strokeOpacity={0.38}
              strokeWidth={1.6 * inv}
              strokeDasharray={`${5 * inv} ${4 * inv}`}
            />
          )}
          <line
            x1={activeCorridorGuide.corridorCenterline[0].x * W}
            y1={activeCorridorGuide.corridorCenterline[0].y * H}
            x2={activeCorridorGuide.corridorCenterline[1].x * W}
            y2={activeCorridorGuide.corridorCenterline[1].y * H}
            stroke="#38BDF8"
            strokeOpacity={0.78}
            strokeWidth={2.2 * inv}
            strokeDasharray={`${6 * inv} ${4 * inv}`}
          />
          {activeCorridorGuide.upcomingStop && (
            <g data-testid="duct-stop-line-marker">
              <line
                x1={activeCorridorGuide.upcomingStop.lineSegment[0].x * W}
                y1={activeCorridorGuide.upcomingStop.lineSegment[0].y * H}
                x2={activeCorridorGuide.upcomingStop.lineSegment[1].x * W}
                y2={activeCorridorGuide.upcomingStop.lineSegment[1].y * H}
                stroke={
                  activeCorridorGuide.upcomingStop.kind === 'OFFSET_STEP' ? '#A78BFA' : '#F59E0B'
                }
                strokeWidth={3.4 * inv}
                strokeLinecap="round"
              />
              <circle
                cx={activeCorridorGuide.upcomingStop.stopPoint.x * W}
                cy={activeCorridorGuide.upcomingStop.stopPoint.y * H}
                r={5.8 * inv}
                fill={
                  activeCorridorGuide.upcomingStop.kind === 'OFFSET_STEP' ? '#A78BFA' : '#38BDF8'
                }
                stroke="#0B0F14"
                strokeWidth={1.6 * inv}
              />
              {activeStopBadgeText &&
                renderDuctCalloutSvg(
                  activeCorridorGuide.upcomingStop.stopPoint.x * W,
                  activeCorridorGuide.upcomingStop.stopPoint.y * H - 16 * inv,
                  [activeStopBadgeText],
                  activeCorridorGuide.upcomingStop.kind === 'OFFSET_STEP' ? '#A78BFA' : '#38BDF8',
                  false,
                  inv,
                  0.78
                )}
            </g>
          )}
          {activeCorridorGuide.offsetJogPreview && (
            <polyline
              data-testid="duct-offset-jog-preview"
              points={`${activeCorridorGuide.offsetJogPreview.stopPoint.x * W},${activeCorridorGuide.offsetJogPreview.stopPoint.y * H} ${activeCorridorGuide.offsetJogPreview.jogPoint.x * W},${activeCorridorGuide.offsetJogPreview.jogPoint.y * H} ${activeCorridorGuide.offsetJogPreview.nextPoint.x * W},${activeCorridorGuide.offsetJogPreview.nextPoint.y * H}`}
              fill="none"
              stroke="#A78BFA"
              strokeWidth={2.4 * inv}
              strokeDasharray={`${5 * inv} ${3.5 * inv}`}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </g>
      )}

      {visualArcOverlay && visualArcOverlay.hit.arcSamples.length >= 2 && (
        <g data-testid="cad-arc-elbow-hover-overlay">
          {visualArcOverlay.hit.throatSamples &&
            visualArcOverlay.hit.throatSamples.length >= 2 && (
              <polyline
                data-testid="cad-elbow-throat-line"
                points={visualArcOverlay.hit.throatSamples
                  .map((sp) => `${sp.x * W},${sp.y * H}`)
                  .join(' ')}
                fill="none"
                stroke="#34D399"
                strokeOpacity={0.7}
                strokeWidth={2.2 * inv}
                strokeDasharray={`${4 * inv} ${3 * inv}`}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          {visualArcOverlay.hit.heelSamples &&
            visualArcOverlay.hit.heelSamples.length >= 2 &&
            (() => {
              const hSamples = visualArcOverlay.hit.heelSamples;
              const hMid = hSamples[Math.floor(hSamples.length / 2)];
              return (
                <g data-testid="cad-elbow-heel-line">
                  <line
                    x1={visualArcOverlay.hit.snapPoint.x * W}
                    y1={visualArcOverlay.hit.snapPoint.y * H}
                    x2={hMid.x * W}
                    y2={hMid.y * H}
                    stroke="#00E5FF"
                    strokeOpacity={0.65}
                    strokeWidth={1.6 * inv}
                    strokeDasharray={`${3 * inv} ${2.5 * inv}`}
                  />
                  <polyline
                    points={hSamples.map((sp) => `${sp.x * W},${sp.y * H}`).join(' ')}
                    fill="none"
                    stroke="#00E5FF"
                    strokeOpacity={0.95}
                    strokeWidth={3.6 * inv}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle
                    cx={hMid.x * W}
                    cy={hMid.y * H}
                    r={4.2 * inv}
                    fill="#00E5FF"
                    stroke="#0B0F14"
                    strokeWidth={1.2 * inv}
                  />
                </g>
              );
            })()}
          <polyline
            points={visualArcOverlay.hit.arcSamples
              .map((sp) => `${sp.x * W},${sp.y * H}`)
              .join(' ')}
            fill="none"
            stroke="#34D399"
            strokeWidth={5 * inv}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle
            cx={visualArcOverlay.hit.snapPoint.x * W}
            cy={visualArcOverlay.hit.snapPoint.y * H}
            r={6.5 * inv}
            fill="#34D399"
            stroke="#0B0F14"
            strokeWidth={1.6 * inv}
          />
          {renderDuctCalloutSvg(
            visualArcOverlay.hit.snapPoint.x * W,
            visualArcOverlay.hit.snapPoint.y * H - 18 * inv,
            [`${t.ductArcDetectedTag} · ${visualArcOverlay.label}`],
            '#34D399',
            true,
            inv,
            0.85
          )}
        </g>
      )}

      {!visualArcOverlay &&
        hoveredCadElbow &&
        hoveredCadElbow.hit.kind === 'MITER' &&
        hoveredCadElbow.hit.arcSamples.length >= 2 && (
          <g data-testid="cad-miter-elbow-hover-overlay">
            {hoveredCadElbow.hit.throatSamples &&
              hoveredCadElbow.hit.throatSamples.length >= 2 && (
                <polyline
                  data-testid="cad-elbow-throat-line"
                  points={hoveredCadElbow.hit.throatSamples
                    .map((sp) => `${sp.x * W},${sp.y * H}`)
                    .join(' ')}
                  fill="none"
                  stroke="#34D399"
                  strokeOpacity={0.68}
                  strokeWidth={2.2 * inv}
                  strokeDasharray={`${4 * inv} ${3 * inv}`}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            {hoveredCadElbow.hit.heelSamples && hoveredCadElbow.hit.heelSamples.length >= 2 && (
              <g data-testid="cad-elbow-heel-line">
                <polyline
                  points={hoveredCadElbow.hit.heelSamples
                    .map((sp) => `${sp.x * W},${sp.y * H}`)
                    .join(' ')}
                  fill="none"
                  stroke="#00E5FF"
                  strokeOpacity={0.95}
                  strokeWidth={3.6 * inv}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {hoveredCadElbow.hit.heelCorner && (
                  <circle
                    cx={hoveredCadElbow.hit.heelCorner.x * W}
                    cy={hoveredCadElbow.hit.heelCorner.y * H}
                    r={4.2 * inv}
                    fill="#00E5FF"
                    stroke="#0B0F14"
                    strokeWidth={1.2 * inv}
                  />
                )}
              </g>
            )}
            <polyline
              points={hoveredCadElbow.hit.arcSamples
                .map((sp) => `${sp.x * W},${sp.y * H}`)
                .join(' ')}
              fill="none"
              stroke="#34D399"
              strokeWidth={4.8 * inv}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              cx={hoveredCadElbow.hit.snapPoint.x * W}
              cy={hoveredCadElbow.hit.snapPoint.y * H}
              r={9.5 * inv}
              fill="#34D399"
              fillOpacity={0.22}
              stroke="#34D399"
              strokeWidth={1.5 * inv}
            />
            <circle
              cx={hoveredCadElbow.hit.snapPoint.x * W}
              cy={hoveredCadElbow.hit.snapPoint.y * H}
              r={6.2 * inv}
              fill="#34D399"
              stroke="#0B0F14"
              strokeWidth={1.6 * inv}
            />
            {renderDuctCalloutSvg(
              hoveredCadElbow.hit.snapPoint.x * W,
              hoveredCadElbow.hit.snapPoint.y * H - 18 * inv,
              [`${t.ductMiterDetectedTag} · ${hoveredCadElbow.label}`],
              '#34D399',
              true,
              inv,
              0.85
            )}
          </g>
        )}

      {pts.length >= 2 && draftDoubleWallData && (
        <g data-testid="draft-double-wall-casing" pointerEvents="none">
          <path
            d={draftDoubleWallData.casingPolygonPath}
            fill="#F59E0B"
            fillOpacity={0.2}
            stroke="none"
          />
          <path
            d={draftDoubleWallData.leftWallPath}
            fill="none"
            stroke="#F59E0B"
            strokeOpacity={0.92}
            strokeWidth={2 * inv}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <path
            d={draftDoubleWallData.rightWallPath}
            fill="none"
            stroke="#F59E0B"
            strokeOpacity={0.92}
            strokeWidth={2 * inv}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </g>
      )}

      {pts.length >= 2 &&
        draftCurvePath &&
        (() => {
          const draftHaloW = draftDoubleWallData
            ? Math.min(9 * inv, Math.max(2.6 * inv, draftDoubleWallData.effectiveWidthPx * 0.42))
            : 9 * inv;
          return (
            <>
              <path
                d={draftCurvePath}
                fill="none"
                stroke="#F59E0B"
                strokeOpacity={0.24}
                strokeWidth={draftHaloW}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={draftCurvePath}
                fill="none"
                stroke="#F59E0B"
                strokeWidth={2.6 * inv}
                strokeDasharray={`${6 * inv} ${4 * inv}`}
                strokeLinejoin="round"
              />
            </>
          );
        })()}

      {pendingArcApex && (
        <circle
          cx={pendingArcApex.x * W}
          cy={pendingArcApex.y * H}
          r={6.5 * inv}
          fill="#34D399"
          stroke="#0B0F14"
          strokeWidth={1.6 * inv}
        />
      )}

      {focusedDuctSegmentIndex !== null &&
        focusedDuctSegmentIndex >= 0 &&
        focusedDuctSegmentIndex + 1 < pts.length &&
        (() => {
          const fCurve = previewCurves.find((c) => c.segmentIndex === focusedDuctSegmentIndex);
          if (fCurve?.kind === 'ELBOW_ARC' && fCurve.apex) {
            return (
              <path
                data-testid="draft-focused-segment-highlight"
                d={buildSvgPathWithCurves(
                  [pts[focusedDuctSegmentIndex], pts[focusedDuctSegmentIndex + 1]],
                  [{ ...fCurve, segmentIndex: 0 }],
                  W,
                  H
                )}
                fill="none"
                stroke="#00E5FF"
                strokeOpacity={0.62}
                strokeWidth={11 * inv}
                strokeLinecap="round"
              />
            );
          }
          return (
            <line
              data-testid="draft-focused-segment-highlight"
              x1={pts[focusedDuctSegmentIndex].x * W}
              y1={pts[focusedDuctSegmentIndex].y * H}
              x2={pts[focusedDuctSegmentIndex + 1].x * W}
              y2={pts[focusedDuctSegmentIndex + 1].y * H}
              stroke="#00E5FF"
              strokeOpacity={0.62}
              strokeWidth={11 * inv}
              strokeLinecap="round"
            />
          );
        })()}

      {draftPoints.slice(0, -1).map((p, idx) => {
        const next = draftPoints[idx + 1];
        const curveMatch = draftSegmentCurves.find((c) => c.segmentIndex === idx);
        const segSpec = activeDuctSegments.find((s) => s.segmentIndex === idx);
        const segSec = smartDuctAnalysis?.sections?.[idx];
        const prevSegSec = idx > 0 ? smartDuctAnalysis?.sections?.[idx - 1] : undefined;
        const segFocused = focusedDuctSegmentIndex === idx;
        const segDisp = resolveDuctSegmentDisplayNameAndInfo({
          segmentIndex: idx,
          spec: segSpec,
          section: segSec,
          prevSection: prevSegSec,
          curve: curveMatch,
          language,
          dimUnit: ductDimUnit,
        });
        const shouldShowSeg = Boolean(
          segFocused || segSpec || segSec?.isReducer || segSec?.isOffset
        );
        const segLines: string[] = shouldShowSeg
          ? segDisp.kind === 'REDUCER' ||
            segDisp.kind === 'OFFSET' ||
            segSpec?.name?.trim() ||
            segSpec?.info?.trim()
            ? [
                `P${idx + 1}–P${idx + 2} · ${segDisp.displayName}`,
                ...(segDisp.displayInfo ? [segDisp.displayInfo] : []),
              ]
            : [
                [
                  `P${idx + 1}–P${idx + 2}`,
                  segSec?.sizeText && segSec.sizeText !== '—' ? segSec.sizeText : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
              ]
          : [];
        const mx = (p.x + next.x) * 0.5 * W;
        const my = (p.y + next.y) * 0.5 * H;
        if (curveMatch?.kind === 'ELBOW_ARC' && curveMatch.apex) {
          return (
            <g
              key={`draft-apex-${idx}`}
              data-testid={`draft-apex-${idx}`}
              className={ductLeaderPickTargetActive ? undefined : 'cursor-pointer'}
              onPointerDown={(e) => {
                if (ductLeaderPickTargetActive) return;
                e.stopPropagation();
              }}
              onClick={(e) => {
                if (ductLeaderPickTargetActive) return;
                e.stopPropagation();
                focusDuctSegmentForQuickEdit(idx, { x: e.clientX, y: e.clientY });
              }}
            >
              <circle cx={curveMatch.apex.x * W} cy={curveMatch.apex.y * H} r={12 * inv} fill="transparent" />
              <circle
                cx={curveMatch.apex.x * W}
                cy={curveMatch.apex.y * H}
                r={6 * inv}
                fill="#34D399"
                stroke="#0B0F14"
                strokeWidth={1.5 * inv}
              />
              {segLines.length > 0 &&
                renderDuctCalloutSvg(
                  curveMatch.apex.x * W,
                  curveMatch.apex.y * H - 15 * inv,
                  segLines,
                  segFocused ? '#00E5FF' : '#F59E0B',
                  false,
                  inv,
                  0.76
                )}
            </g>
          );
        }
        return (
          <g
            key={`draft-mid-${idx}`}
            data-testid={`draft-mid-${idx}`}
            className={ductLeaderPickTargetActive ? undefined : 'cursor-pointer'}
            onPointerDown={(e) => {
              if (ductLeaderPickTargetActive) return;
              e.stopPropagation();
            }}
            onClick={(e) => {
              if (ductLeaderPickTargetActive) return;
              e.stopPropagation();
              focusDuctSegmentForQuickEdit(idx, { x: e.clientX, y: e.clientY });
            }}
          >
            <circle cx={mx} cy={my} r={12 * inv} fill="transparent" />
            <circle
              cx={mx}
              cy={my}
              r={(segFocused ? 5.6 : 4.2) * inv}
              fill={segFocused ? '#00E5FF' : '#0B0F14'}
              stroke={segFocused ? '#00E5FF' : '#F59E0B'}
              strokeWidth={1.4 * inv}
            />
            {segLines.length > 0 &&
              renderDuctCalloutSvg(
                mx,
                my - 14 * inv,
                segLines,
                segFocused ? '#00E5FF' : '#F59E0B',
                false,
                inv,
                0.76
              )}
          </g>
        );
      })}

      {pts.map((p, i) => {
        const ev = mergedDuctEvents[i];
        const isFitting = Boolean(ev && ev.fittingType !== 'NONE');
        const isFocused = focusedVertex?.scope === 'DRAFT' && focusedVertex.vertexIndex === i;
        const draftBaseMetaNum = {
          shape: ductDraftMeta.shape,
          widthMm: Number(ductDraftMeta.widthMm) || undefined,
          heightMm: Number(ductDraftMeta.heightMm) || undefined,
          diameterMm: Number(ductDraftMeta.diameterMm) || undefined,
          elbowRadiusMode: ductDraftMeta.elbowRadiusMode,
          defaultElbowRadiusMm: Number(ductDraftMeta.defaultElbowRadiusMm) || undefined,
        };
        const adjSecIdx = Math.max(0, Math.min(Math.max(0, pts.length - 2), i - 1));
        const evDisp =
          ev && ev.fittingType !== 'NONE'
            ? resolveDuctVertexFittingDisplayNameAndInfo({
                event: ev,
                section: smartDuctAnalysis?.sections?.[adjSecIdx],
                baseMeta: draftBaseMetaNum,
                language,
                dimUnit: ductDimUnit,
              })
            : null;
        const badgeLines =
          ev && ev.fittingType !== 'NONE' && evDisp
            ? [`P${i + 1} · ${evDisp.displayName}`, ...(evDisp.displayInfo ? [evDisp.displayInfo] : [])]
            : [`P${i + 1}`];
        const isElbowFitting = Boolean(
          ev &&
            (ev.fittingType === 'ELBOW_30' ||
              ev.fittingType === 'ELBOW_45' ||
              ev.fittingType === 'ELBOW_60' ||
              ev.fittingType === 'ELBOW_90' ||
              ev.fittingType === 'ELBOW_ARC')
        );
        return (
          <g key={i}>
            {(isFocused || isElbowFitting) && (
              <circle
                cx={p.x * W}
                cy={p.y * H}
                r={(isFocused ? 10 : 9.2) * inv}
                fill={isFocused ? '#00E5FF' : '#34D399'}
                fillOpacity={isFocused ? 0.28 : 0.22}
                stroke={isFocused ? '#00E5FF' : '#34D399'}
                strokeWidth={1.4 * inv}
              />
            )}
            <circle
              cx={p.x * W}
              cy={p.y * H}
              r={(isFitting || isFocused ? 6.2 : 4.8) * inv}
              fill={isFocused ? '#00E5FF' : isFitting ? '#34D399' : '#F59E0B'}
              stroke="#0B0F14"
              strokeWidth={1.4 * inv}
            />
            {i < draftPoints.length &&
              renderDuctCalloutSvg(
                p.x * W,
                p.y * H + 16 * inv,
                badgeLines,
                isFitting ? '#34D399' : '#F59E0B',
                false,
                inv,
                0.78
              )}
          </g>
        );
      })}

      {pm &&
        pts.length >= 2 &&
        renderDuctCalloutSvg(
          pm.labelAnchor.x * W,
          pm.labelAnchor.y * H - 20 * inv,
          [`${t.toolDuct} · ${pm.text}`],
          '#F59E0B',
          true,
          inv
        )}
    </g>
  );
};

export const DuctDraftOverlayLayer = React.memo(DuctDraftOverlayLayerComponent);

export interface DuctLeaderTetherAndMarqueeLayerProps {
  renderedPage: RenderedPage;
  inv: number;
  language: AppLanguage;
  tetherLink: DuctLeaderTagLink | null | undefined;
  ductBoxMarqueeRect: NormalizedRect | null;
  ductLeaderPickTargetActive: boolean;
  tagReadMarqueeRect: NormalizedRect | null;
  activeTargetNorm: NormalizedPoint | null;
}

const DuctLeaderTetherAndMarqueeLayerComponent: React.FC<
  DuctLeaderTetherAndMarqueeLayerProps
> = ({
  renderedPage,
  inv,
  language,
  tetherLink,
  ductBoxMarqueeRect,
  ductLeaderPickTargetActive,
  tagReadMarqueeRect,
  activeTargetNorm,
}) => {
  const t = TRANSLATIONS[language];
  const W = renderedPage.width;
  const H = renderedPage.height;

  const tetherPts = tetherLink
    ? tetherLink.leaderPolyline && tetherLink.leaderPolyline.length >= 2
      ? tetherLink.leaderPolyline
      : [tetherLink.ductAttachPoint, tetherLink.tagAnchor]
    : null;

  return (
    <>
      {tetherLink && tetherPts && (
        <g data-testid="duct-leader-tether-overlay" className="pointer-events-none">
          <polyline
            points={tetherPts.map((pt) => `${pt.x * W},${pt.y * H}`).join(' ')}
            fill="none"
            stroke="#00E5FF"
            strokeOpacity={0.9}
            strokeWidth={2.3 * inv}
            strokeDasharray={`${5 * inv} ${3.5 * inv}`}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle
            cx={tetherLink.ductAttachPoint.x * W}
            cy={tetherLink.ductAttachPoint.y * H}
            r={5.2 * inv}
            fill="#F59E0B"
            stroke="#0B0F14"
            strokeWidth={1.5 * inv}
          />
          <circle
            cx={tetherLink.tagAnchor.x * W}
            cy={tetherLink.tagAnchor.y * H}
            r={10.5 * inv}
            fill="#00E5FF"
            fillOpacity={0.2}
            stroke="#00E5FF"
            strokeWidth={1.4 * inv}
          />
          <circle
            cx={tetherLink.tagAnchor.x * W}
            cy={tetherLink.tagAnchor.y * H}
            r={5.2 * inv}
            fill="#00E5FF"
            stroke="#0B0F14"
            strokeWidth={1.5 * inv}
          />
        </g>
      )}

      {ductBoxMarqueeRect && (
        <rect
          data-testid="duct-box-marquee-rect"
          x={ductBoxMarqueeRect.x * W}
          y={ductBoxMarqueeRect.y * H}
          width={ductBoxMarqueeRect.w * W}
          height={ductBoxMarqueeRect.h * H}
          fill="#F59E0B"
          fillOpacity={0.14}
          stroke="#F59E0B"
          strokeWidth={2.4 * inv}
          strokeDasharray={`${6 * inv} ${4 * inv}`}
        />
      )}

      {ductLeaderPickTargetActive && tagReadMarqueeRect && (
        <g data-testid="duct-tag-read-box" className="pointer-events-none">
          <rect
            x={tagReadMarqueeRect.x * W}
            y={tagReadMarqueeRect.y * H}
            width={tagReadMarqueeRect.w * W}
            height={tagReadMarqueeRect.h * H}
            fill="#00E5FF"
            fillOpacity={0.16}
            stroke="#00E5FF"
            strokeWidth={2.4 * inv}
            strokeDasharray={`${6 * inv} ${3.5 * inv}`}
          />
          {renderDuctCalloutSvg(
            (tagReadMarqueeRect.x + tagReadMarqueeRect.w * 0.5) * W,
            tagReadMarqueeRect.y * H - 14 * inv,
            [t.ductPickLeaderBoxBadge],
            '#00E5FF',
            true,
            inv,
            0.85
          )}
        </g>
      )}

      {ductLeaderPickTargetActive && !tagReadMarqueeRect && activeTargetNorm && (
        <g data-testid="duct-tag-crosshair-reticle" className="pointer-events-none">
          <circle
            cx={activeTargetNorm.x * W}
            cy={activeTargetNorm.y * H}
            r={14 * inv}
            fill="#00E5FF"
            fillOpacity={0.1}
            stroke="#00E5FF"
            strokeWidth={1.6 * inv}
          />
          <line
            x1={activeTargetNorm.x * W - 22 * inv}
            y1={activeTargetNorm.y * H}
            x2={activeTargetNorm.x * W + 22 * inv}
            y2={activeTargetNorm.y * H}
            stroke="#00E5FF"
            strokeWidth={1.5 * inv}
          />
          <line
            x1={activeTargetNorm.x * W}
            y1={activeTargetNorm.y * H - 22 * inv}
            x2={activeTargetNorm.x * W}
            y2={activeTargetNorm.y * H + 22 * inv}
            stroke="#00E5FF"
            strokeWidth={1.5 * inv}
          />
        </g>
      )}
    </>
  );
};

export const DuctLeaderTetherAndMarqueeLayer = React.memo(
  DuctLeaderTetherAndMarqueeLayerComponent
);

export interface DuctFittingsOverlayLayerProps {
  renderedPage: RenderedPage;
  inv: number;
  highlightedFittingGroup: DuctFittingGroupRow;
  focusedFittingTarget: {
    groupKey: string;
    itemId: string;
    center: NormalizedPoint;
  } | null;
  isMobileProfile: boolean;
  isFastPanOrZoom: boolean;
}

const DuctFittingsOverlayLayerComponent: React.FC<DuctFittingsOverlayLayerProps> = ({
  renderedPage,
  inv,
  highlightedFittingGroup,
  focusedFittingTarget,
  isMobileProfile,
  isFastPanOrZoom,
}) => {
  const W = renderedPage.width;
  const H = renderedPage.height;

  return (
    <g data-testid="duct-fittings-overlay" className="pointer-events-none">
      {highlightedFittingGroup.items.slice(0, isMobileProfile ? 140 : 350).map((fit, idx) => {
        const cx = fit.center.x * W;
        const cy = fit.center.y * H;
        const rPx = Math.max(8 * inv, Math.min(24 * inv, fit.radiusNorm * H));
        const isFocused =
          focusedFittingTarget?.groupKey === highlightedFittingGroup.key &&
          focusedFittingTarget?.itemId === fit.id;
        const accent = fit.source === 'SYMBOL_MATCH' ? '#00E5FF' : '#34D399';
        return (
          <g key={fit.id}>
            {fit.boundsNorm ? (
              <rect
                x={fit.boundsNorm.x * W - 2 * inv}
                y={fit.boundsNorm.y * H - 2 * inv}
                width={Math.max(8 * inv, fit.boundsNorm.w * W + 4 * inv)}
                height={Math.max(8 * inv, fit.boundsNorm.h * H + 4 * inv)}
                rx={3 * inv}
                fill={isFocused ? '#F59E0B' : accent}
                fillOpacity={isFocused ? 0.24 : 0.16}
                stroke={isFocused ? '#F59E0B' : accent}
                strokeWidth={(isFocused ? 2.4 : 1.6) * inv}
              />
            ) : (
              <circle
                cx={cx}
                cy={cy}
                r={isFocused ? rPx * 1.2 : rPx}
                fill={isFocused ? '#F59E0B' : accent}
                fillOpacity={isFocused ? 0.26 : 0.18}
                stroke={isFocused ? '#F59E0B' : accent}
                strokeWidth={(isFocused ? 2.5 : 1.8) * inv}
              />
            )}
            {isFocused && !isFastPanOrZoom && (
              <g data-testid="duct-fitting-focus-reticle">
                <circle
                  cx={cx}
                  cy={cy}
                  r={Math.max(rPx * 1.65, 16 * inv)}
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth={2 * inv}
                  strokeDasharray={`${4 * inv} ${3 * inv}`}
                />
                <line
                  x1={cx - Math.max(rPx * 2.1, 20 * inv)}
                  y1={cy}
                  x2={cx + Math.max(rPx * 2.1, 20 * inv)}
                  y2={cy}
                  stroke="#F59E0B"
                  strokeWidth={1.2 * inv}
                  strokeOpacity={0.85}
                />
                <line
                  x1={cx}
                  y1={cy - Math.max(rPx * 2.1, 20 * inv)}
                  x2={cx}
                  y2={cy + Math.max(rPx * 2.1, 20 * inv)}
                  stroke="#F59E0B"
                  strokeWidth={1.2 * inv}
                  strokeOpacity={0.85}
                />
              </g>
            )}
            {!isFastPanOrZoom && (
              <circle
                cx={cx}
                cy={cy}
                r={2.8 * inv}
                fill={isFocused ? '#F59E0B' : accent}
                stroke="#0B0F14"
                strokeWidth={1 * inv}
              />
            )}
            {!isFastPanOrZoom && (idx < (isMobileProfile ? 30 : 60) || isFocused) && (
              <text
                x={cx + rPx * 0.7}
                y={cy - rPx * 0.6}
                fill={isFocused ? '#F59E0B' : accent}
                fontSize={(isFocused ? 11 : 9.5) * inv}
                fontWeight="700"
                stroke="#0B0F14"
                strokeWidth={2.2 * inv}
                paintOrder="stroke"
              >
                #{idx + 1}
              </text>
            )}
          </g>
        );
      })}
    </g>
  );
};

export const DuctFittingsOverlayLayer = React.memo(DuctFittingsOverlayLayerComponent);

export interface DuctViewportCadElbowsLayerProps {
  renderedPage: RenderedPage;
  inv: number;
  viewportWidth: number;
  viewportCadElbows: CadViewportElbowHighlight[];
  hoveredCadElbow: { hit: CadViewportElbowHighlight; label: string } | null;
  hoveredCadArc: { hit: CadArcElbowHit; label: string } | null;
}

const DuctViewportCadElbowsLayerComponent: React.FC<DuctViewportCadElbowsLayerProps> = ({
  renderedPage,
  inv,
  viewportWidth,
  viewportCadElbows,
  hoveredCadElbow,
  hoveredCadArc,
}) => {
  const W = renderedPage.width;
  const H = renderedPage.height;
  const maxLabels = viewportWidth < 640 ? 10 : 26;
  const prioritizedLabelIds = new Set(
    [...viewportCadElbows]
      .sort((a, b) => {
        const aCustom = Math.abs(a.sweepDeg - 90) > 4 ? 1 : 0;
        const bCustom = Math.abs(b.sweepDeg - 90) > 4 ? 1 : 0;
        if (aCustom !== bCustom) return bCustom - aCustom;
        if (a.kind !== b.kind) return a.kind === 'ARC' ? -1 : 1;
        return 0;
      })
      .slice(0, maxLabels)
      .map((e) => e.id)
  );

  return (
    <g data-testid="cad-viewport-elbows-overlay" className="pointer-events-none">
      {viewportCadElbows.map((elb) => {
        const isHovered =
          hoveredCadElbow?.hit.id === elb.id ||
          (elb.kind === 'ARC' &&
            hoveredCadArc &&
            Math.hypot(
              (hoveredCadArc.hit.snapPoint.x - elb.snapPoint.x) * W,
              (hoveredCadArc.hit.snapPoint.y - elb.snapPoint.y) * H
            ) < 12);
        if (isHovered || elb.arcSamples.length < 2) return null;
        const sx = elb.snapPoint.x * W;
        const sy = elb.snapPoint.y * H;
        const color = elb.kind === 'ARC' ? '#10B981' : '#FBBF24';
        const angleText =
          elb.kind === 'ARC' && (elb.radiusMm || elb.heelRadiusMm)
            ? `${Math.round(elb.sweepDeg)}° ${
                elb.heelRadiusMm ? `RH${elb.heelRadiusMm}` : `R${elb.radiusMm}`
              }`
            : `${Math.round(elb.sweepDeg)}°`;
        const badgeWidth = Math.max(28, angleText.length * 5.8 + 12) * inv;
        return (
          <g key={elb.id}>
            {elb.heelSamples && elb.heelSamples.length >= 2 && (
              <polyline
                points={elb.heelSamples.map((sp) => `${sp.x * W},${sp.y * H}`).join(' ')}
                fill="none"
                stroke="#00E5FF"
                strokeOpacity={0.72}
                strokeWidth={2.0 * inv}
                strokeDasharray={elb.kind === 'MITER' ? `${3.5 * inv} ${2.5 * inv}` : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
            <polyline
              points={elb.arcSamples.map((sp) => `${sp.x * W},${sp.y * H}`).join(' ')}
              fill="none"
              stroke={color}
              strokeOpacity={0.28}
              strokeWidth={7 * inv}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <polyline
              points={elb.arcSamples.map((sp) => `${sp.x * W},${sp.y * H}`).join(' ')}
              fill="none"
              stroke={color}
              strokeOpacity={0.86}
              strokeWidth={2.4 * inv}
              strokeDasharray={elb.kind === 'MITER' ? `${4 * inv} ${2.5 * inv}` : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              cx={sx}
              cy={sy}
              r={6.2 * inv}
              fill={color}
              fillOpacity={0.18}
              stroke={color}
              strokeOpacity={0.85}
              strokeWidth={1.4 * inv}
            />
            {prioritizedLabelIds.has(elb.id) && (
              <g transform={`translate(${sx}, ${sy - 12 * inv})`}>
                <rect
                  x={-badgeWidth * 0.5}
                  y={-7.5 * inv}
                  width={badgeWidth}
                  height={12 * inv}
                  rx={2.5 * inv}
                  fill="#0B0F14"
                  fillOpacity={0.88}
                  stroke={color}
                  strokeOpacity={0.75}
                  strokeWidth={0.9 * inv}
                />
                <text
                  x={0}
                  y={1 * inv}
                  textAnchor="middle"
                  fontSize={8 * inv}
                  fontWeight={700}
                  fontFamily="JetBrains Mono, ui-monospace, monospace"
                  fill={color}
                >
                  {angleText}
                </text>
              </g>
            )}
          </g>
        );
      })}
    </g>
  );
};

export const DuctViewportCadElbowsLayer = React.memo(DuctViewportCadElbowsLayerComponent);

export interface DuctSmartViewportLayerProps {
  renderedPage: RenderedPage;
  inv: number;
  language: AppLanguage;
  viewportWidth: number;
  mergedSmartViewport: MergedSmartViewportState;
  smartOverlayFilters: { lines: boolean; symbols: boolean; tags: boolean };
  hoveredSmartSymbol: SmartDetectedHvacSymbol | null;
}

const DuctSmartViewportLayerComponent: React.FC<DuctSmartViewportLayerProps> = ({
  renderedPage,
  inv,
  language,
  viewportWidth,
  mergedSmartViewport,
  smartOverlayFilters,
  hoveredSmartSymbol,
}) => {
  const t = TRANSLATIONS[language];
  const W = renderedPage.width;
  const H = renderedPage.height;
  const labelIndicesToShow = new Set<number>();
  const maxOverlayTags = viewportWidth < 640 ? 5 : 14;
  if (smartOverlayFilters.tags) {
    for (
      let i = 0;
      i < mergedSmartViewport.ductLines.length && labelIndicesToShow.size < maxOverlayTags;
      i++
    ) {
      const l = mergedSmartViewport.ductLines[i];
      if (l.sizeLabel || l.cfm || l.source === 'AI_VISION') {
        labelIndicesToShow.add(i);
      }
    }
  }

  return (
    <g data-testid="smart-duct-viewport-overlay" className="pointer-events-none">
      {smartOverlayFilters.lines &&
        mergedSmartViewport.ductLines.map((line, lineIdx) => {
          if (line.points.length < 2) return null;
          const pathD = buildSvgPathWithCurves(line.points, line.segmentCurves, W, H);
          const shapeColor =
            line.shape === 'RECTANGULAR'
              ? '#00E5FF'
              : line.shape === 'ROUND'
                ? '#38BDF8'
                : '#F59E0B';
          const midPt = line.points[Math.floor(line.points.length / 2)];
          const tagParts = [
            t.smartShapeShort[line.shape],
            line.sizeLabel,
            line.cfm ? `${line.cfm} CFM` : undefined,
          ].filter(Boolean);
          const tagText = tagParts.join(' · ');

          return (
            <g key={line.id}>
              <path
                d={pathD}
                fill="none"
                stroke={shapeColor}
                strokeOpacity={line.shape === 'RECTANGULAR' ? 0.2 : 0.16}
                strokeWidth={(line.shape === 'RECTANGULAR' ? 7.5 : 6) * inv}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d={pathD}
                fill="none"
                stroke={shapeColor}
                strokeOpacity={0.82}
                strokeWidth={(line.shape === 'RECTANGULAR' ? 2.4 : 2.1) * inv}
                strokeDasharray={line.shape === 'FLEX' ? `${5.5 * inv} ${3.5 * inv}` : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {line.shape === 'ROUND' && (
                <>
                  <circle
                    cx={line.points[0].x * W}
                    cy={line.points[0].y * H}
                    r={3.2 * inv}
                    fill={shapeColor}
                    fillOpacity={0.85}
                  />
                  <circle
                    cx={line.points[line.points.length - 1].x * W}
                    cy={line.points[line.points.length - 1].y * H}
                    r={3.2 * inv}
                    fill={shapeColor}
                    fillOpacity={0.85}
                  />
                </>
              )}
              {smartOverlayFilters.tags && labelIndicesToShow.has(lineIdx) && tagText && (
                <g transform={`translate(${midPt.x * W}, ${midPt.y * H - 10 * inv})`}>
                  <rect
                    x={-Math.min(72, Math.max(26, tagText.length * 3.1)) * inv}
                    y={-9 * inv}
                    width={Math.min(144, Math.max(52, tagText.length * 6.2)) * inv}
                    height={14 * inv}
                    rx={3 * inv}
                    fill="#0B0F14"
                    fillOpacity={0.88}
                    stroke={shapeColor}
                    strokeOpacity={0.65}
                    strokeWidth={0.9 * inv}
                  />
                  <text
                    x={0}
                    y={1 * inv}
                    textAnchor="middle"
                    fontSize={8.5 * inv}
                    fontWeight={700}
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                    fill={shapeColor}
                  >
                    {tagText}
                  </text>
                </g>
              )}
            </g>
          );
        })}

      {smartOverlayFilters.symbols &&
        mergedSmartViewport.symbols.map((sym) => {
          const cx = sym.center.x * W;
          const cy = sym.center.y * H;
          const isHovered = hoveredSmartSymbol?.id === sym.id;
          const symColor =
            sym.category === 'DIFFUSER'
              ? '#22D3EE'
              : sym.category === 'DAMPER'
                ? '#FB7185'
                : sym.category === 'REDUCER'
                  ? '#38BDF8'
                  : sym.category === 'TEE'
                    ? '#00E5FF'
                    : '#34D399';
          const r =
            Math.max(9 * inv, Math.min(26 * inv, sym.radiusNorm * H)) * (isHovered ? 1.25 : 1);

          return (
            <g key={sym.id}>
              {isHovered && (
                <circle
                  cx={cx}
                  cy={cy}
                  r={r * 1.45}
                  fill={symColor}
                  fillOpacity={0.14}
                  stroke={symColor}
                  strokeWidth={1.6 * inv}
                  strokeDasharray={`${3.5 * inv} ${2.5 * inv}`}
                />
              )}
              {sym.category === 'DIFFUSER' ? (
                <g stroke={symColor} strokeWidth={(isHovered ? 2.2 : 1.5) * inv}>
                  <rect
                    x={cx - r * 0.72}
                    y={cy - r * 0.72}
                    width={r * 1.44}
                    height={r * 1.44}
                    fill={symColor}
                    fillOpacity={isHovered ? 0.22 : 0.1}
                    rx={2 * inv}
                  />
                  <line x1={cx - r * 0.62} y1={cy - r * 0.62} x2={cx + r * 0.62} y2={cy + r * 0.62} />
                  <line x1={cx - r * 0.62} y1={cy + r * 0.62} x2={cx + r * 0.62} y2={cy - r * 0.62} />
                </g>
              ) : sym.category === 'DAMPER' ? (
                <g stroke={symColor} strokeWidth={(isHovered ? 2.2 : 1.6) * inv}>
                  <polygon
                    points={`${cx},${cy - r * 0.85} ${cx + r * 0.85},${cy} ${cx},${cy + r * 0.85} ${cx - r * 0.85},${cy}`}
                    fill={symColor}
                    fillOpacity={isHovered ? 0.25 : 0.12}
                  />
                  <line x1={cx - r * 0.55} y1={cy + r * 0.55} x2={cx + r * 0.55} y2={cy - r * 0.55} />
                </g>
              ) : sym.category === 'REDUCER' ? (
                <polygon
                  points={`${cx - r * 0.8},${cy - r * 0.65} ${cx + r * 0.8},${cy - r * 0.35} ${cx + r * 0.8},${cy + r * 0.35} ${cx - r * 0.8},${cy + r * 0.65}`}
                  fill={symColor}
                  fillOpacity={isHovered ? 0.25 : 0.12}
                  stroke={symColor}
                  strokeWidth={(isHovered ? 2.2 : 1.5) * inv}
                />
              ) : sym.category === 'TEE' ? (
                <g stroke={symColor} strokeWidth={(isHovered ? 2.4 : 1.8) * inv}>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={r * 0.75}
                    fill={symColor}
                    fillOpacity={isHovered ? 0.24 : 0.1}
                  />
                  <line x1={cx - r * 0.45} y1={cy} x2={cx + r * 0.45} y2={cy} />
                  <line x1={cx} y1={cy} x2={cx} y2={cy + r * 0.5} />
                </g>
              ) : (
                <rect
                  x={cx - r * 0.85}
                  y={cy - r * 0.65}
                  width={r * 1.7}
                  height={r * 1.3}
                  rx={3 * inv}
                  fill={symColor}
                  fillOpacity={isHovered ? 0.25 : 0.12}
                  stroke={symColor}
                  strokeWidth={(isHovered ? 2.2 : 1.6) * inv}
                />
              )}
              {smartOverlayFilters.tags && (
                <g transform={`translate(${cx}, ${cy - r - 6 * inv})`}>
                  <rect
                    x={-16 * inv}
                    y={-8 * inv}
                    width={32 * inv}
                    height={12 * inv}
                    rx={2.5 * inv}
                    fill="#0B0F14"
                    fillOpacity={0.9}
                    stroke={symColor}
                    strokeOpacity={isHovered ? 0.95 : 0.65}
                    strokeWidth={0.9 * inv}
                  />
                  <text
                    x={0}
                    y={1 * inv}
                    textAnchor="middle"
                    fontSize={7.8 * inv}
                    fontWeight={700}
                    fontFamily="JetBrains Mono, ui-monospace, monospace"
                    fill={symColor}
                  >
                    {sym.shortCode}
                  </text>
                </g>
              )}
            </g>
          );
        })}
    </g>
  );
};

export const DuctSmartViewportLayer = React.memo(DuctSmartViewportLayerComponent);

export interface DuctGiantTraceHoverLayerProps {
  renderedPage: RenderedPage;
  inv: number;
  language: AppLanguage;
  displayUnit: MeasurementUnit;
  currentCalibration: PageCalibration | undefined;
  activeTrace: GiantDuctTraceResult;
  getLayerLabel: (layerIndex?: number) => string;
}

const DuctGiantTraceHoverLayerComponent: React.FC<DuctGiantTraceHoverLayerProps> = ({
  renderedPage,
  inv,
  language,
  displayUnit,
  currentCalibration,
  activeTrace,
  getLayerLabel,
}) => {
  if (activeTrace.points.length < 2) return null;
  const t = TRANSLATIONS[language];
  const W = renderedPage.width;
  const H = renderedPage.height;
  const curvePathD = buildSvgPathWithCurves(
    activeTrace.points,
    activeTrace.segmentCurves,
    W,
    H
  );
  const pm = computePolylineMetrics(
    activeTrace.points,
    W,
    H,
    currentCalibration,
    displayUnit,
    language,
    activeTrace.segmentCurves
  );
  const layerName = getLayerLabel(activeTrace.layerIndex);
  const arcCount =
    activeTrace.segmentCurves?.filter((c) => c.kind === 'ELBOW_ARC').length ?? 0;
  const headerLine = layerName
    ? `${layerName} · ${t.ductSegmentsLabel(activeTrace.segmentCount)}`
    : `${t.toolDuct} · ${t.ductSegmentsLabel(activeTrace.segmentCount)}`;
  const hintLine = activeTrace.isDoubleWallHint
    ? `${t.hoverTapToMeasureDuct} (${t.ductDoubleWallTag}${arcCount > 0 ? ` · ${arcCount} Arc` : ''})`
    : arcCount > 0
      ? `${t.hoverTapToMeasureDuct} (${arcCount} Arc)`
      : t.hoverTapToMeasureDuct;

  return (
    <g data-testid="giant-duct-hover-overlay" className="pointer-events-none">
      <path
        d={curvePathD}
        fill="none"
        stroke="#F59E0B"
        strokeOpacity={0.32}
        strokeWidth={11 * inv}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d={curvePathD}
        fill="none"
        stroke="#F59E0B"
        strokeWidth={4 * inv}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle
        cx={activeTrace.points[0].x * W}
        cy={activeTrace.points[0].y * H}
        r={5 * inv}
        fill="#F59E0B"
        stroke="#0B0F14"
        strokeWidth={1.5 * inv}
      />
      <circle
        cx={activeTrace.points[activeTrace.points.length - 1].x * W}
        cy={activeTrace.points[activeTrace.points.length - 1].y * H}
        r={5 * inv}
        fill="#F59E0B"
        stroke="#0B0F14"
        strokeWidth={1.5 * inv}
      />
      {renderDuctCalloutSvg(
        pm.labelAnchor.x * W,
        pm.labelAnchor.y * H - 24 * inv,
        [headerLine, pm.text, hintLine],
        '#F59E0B',
        true,
        inv
      )}
    </g>
  );
};

export const DuctGiantTraceHoverLayer = React.memo(DuctGiantTraceHoverLayerComponent);
