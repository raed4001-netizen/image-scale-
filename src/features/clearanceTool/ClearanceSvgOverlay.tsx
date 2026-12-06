import React from 'react';
import type { AppLanguage } from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import type {
  ClearanceProbeResult,
  LockedClearanceSource,
} from '../../utils/clearanceMeasureEngine';
import {
  renderCalloutSvg,
  renderEndTicksSvg,
} from '../canvasViewport/SvgOverlayPrimitives';
import {
  resolveClearanceBeamVisual,
  resolveClearanceTickColor,
} from './clearanceHelpers';

export interface ClearanceSvgOverlayProps {
  probe: ClearanceProbeResult | null;
  lockedSource: LockedClearanceSource | null;
  pageWidthPx: number;
  pageHeightPx: number;
  inv: number;
  minClearanceMm: number;
  language: AppLanguage;
}

const ClearanceSvgOverlayComponent: React.FC<ClearanceSvgOverlayProps> = ({
  probe,
  lockedSource,
  pageWidthPx,
  pageHeightPx,
  inv,
  minClearanceMm,
  language,
}) => {
  if (!probe) return null;

  const t = TRANSLATIONS[language];
  const W = pageWidthPx;
  const H = pageHeightPx;
  const primary = probe.primarySpan;
  const highlightedEdges =
    probe.highlightedDuctOuterEdges && probe.highlightedDuctOuterEdges.length > 0
      ? probe.highlightedDuctOuterEdges
      : lockedSource?.edges;

  return (
    <g className="pointer-events-none" data-testid="clearance-laser-svg">
      {/* Highlighted Duct Outer Casing or Locked Source Edges */}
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

      {/* Secondary 4-Way Cross Rays */}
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
                {renderEndTicksSvg(inv, sx1, sy1, sx2, sy2, tickColor)}
                {renderCalloutSvg(
                  inv,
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

      {/* Primary Shortest / Selected Laser Gap Beam */}
      {primary &&
        (() => {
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
          const p1TickColor = resolveClearanceTickColor(primary.sourceKind);
          const p2TickColor = resolveClearanceTickColor(primary.targetKind);
          const { beamColor, verdictText } = resolveClearanceBeamVisual(
            primary.trueGapMm,
            minClearanceMm,
            language
          );
          const surfaceSubtitle = `${t.clearanceSurfaceNames[primary.sourceKind]} · ${t.clearanceSurfaceNames[primary.targetKind]}`;

          return (
            <g>
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={beamColor}
                strokeOpacity={0.26}
                strokeWidth={5.5 * inv}
                strokeLinecap="round"
              />
              <line
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={beamColor}
                strokeWidth={1.9 * inv}
                strokeLinecap="round"
              />
              {renderEndTicksSvg(inv, x1, y1, x2, y2, beamColor)}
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
                inv,
                (x1 + x2) / 2 + nx * 20 * inv,
                (y1 + y2) / 2 + ny * 20 * inv,
                [
                  verdictText ? `${primary.formattedText} · ${verdictText}` : primary.formattedText,
                  surfaceSubtitle,
                ],
                beamColor,
                true,
                0.94
              )}
            </g>
          );
        })()}

      {/* Active Laser Emitter Dot */}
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
};

export const ClearanceSvgOverlay = React.memo(ClearanceSvgOverlayComponent);
