import React from 'react';
import type { MeasurementLabelSize } from '../../types/scalemeter';
import {
  CalloutDisplayOptions,
  computeCalloutLayout,
} from '../../utils/calloutLayoutEngine';

export function renderCalloutSvg(
  inv: number,
  cx: number,
  cy: number,
  lines: string[],
  accent: string,
  selected: boolean,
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
  inv: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string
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
