import React from 'react';

export function renderCalloutSvg(
  inv: number,
  cx: number,
  cy: number,
  lines: string[],
  accent: string,
  selected: boolean,
  scaleMul = 1
): React.ReactElement {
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
