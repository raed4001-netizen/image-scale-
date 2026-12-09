import React from 'react';
import {
  DuctSmartCursorGuide,
  MeasurementLabelSize,
  SnapResult,
} from '../types/scalemeter';
import { TranslationDict } from '../i18n/translations';
import { formatVisualPolarAngleDeg } from './snapEngine';
import {
  CalloutDisplayOptions,
  computeCalloutLayout,
} from './calloutLayoutEngine';

export function renderCalloutSvg(
  cx: number,
  cy: number,
  lines: string[],
  accent: string,
  selected: boolean,
  inv: number,
  scaleMul = 1,
  options?: Omit<CalloutDisplayOptions, 'selected' | 'scaleMul'> & {
    labelSize?: MeasurementLabelSize;
  }
): React.ReactElement {
  const layout = computeCalloutLayout(inv, lines, {
    ...options,
    selected,
    scaleMul,
  });

  return (
    <g className="pointer-events-none">
      <rect
        x={cx - layout.boxW / 2}
        y={cy - layout.boxH / 2}
        width={layout.boxW}
        height={layout.boxH}
        rx={layout.rx}
        fill="#0B0F14"
        fillOpacity={layout.fillOpacity}
        stroke={accent}
        strokeWidth={(selected ? 1.8 : 1.1) * inv}
      />
      {layout.lines.map((line, i) => (
        <text
          key={i}
          x={cx}
          y={cy - layout.boxH / 2 + layout.padY + layout.lineH * (i + 0.52)}
          fill="#F1F5F9"
          fontSize={layout.fontSize}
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

export function renderEndTicksSvg(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  inv: number
): React.ReactElement | null {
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
}

export function renderSnapGlyphSvg(
  snap: SnapResult,
  W: number,
  H: number,
  inv: number
): React.ReactElement {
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
              <circle
                cx={x}
                cy={y}
                r={r * 1.25}
                fill="none"
                stroke="#38BDF8"
                strokeWidth={1.6 * inv}
              />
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
      {snap.kind === 'COMMON_ANGLE' &&
        (() => {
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
                renderCalloutSvg(badgeX, badgeY, [`${visDeg}°`], angleAccent, true, inv, 0.88)}
            </g>
          );
        })()}
    </g>
  );
}

export function getStopBoundaryBadgeLabel(
  guide: DuctSmartCursorGuide | null,
  t: Pick<
    TranslationDict,
    | 'ductOffsetStopBadge'
    | 'ductEndCapStopBadge'
    | 'ductDamperStopBadge'
    | 'ductCrossWallStopBadge'
    | 'ductStopLineBadge'
  >
): string | null {
  const stop = guide?.upcomingStop;
  if (!stop) return null;
  if (stop.kind === 'OFFSET_STEP') {
    const shiftMm = guide?.offsetJogPreview?.shiftMm;
    return shiftMm ? `${t.ductOffsetStopBadge} ${shiftMm}mm` : t.ductOffsetStopBadge;
  }
  if (stop.kind === 'END_CAP') return t.ductEndCapStopBadge;
  if (stop.kind === 'DAMPER_OR_SEAM') return t.ductDamperStopBadge;
  if (stop.kind === 'CROSS_WALL') return t.ductCrossWallStopBadge;
  return t.ductStopLineBadge;
}
