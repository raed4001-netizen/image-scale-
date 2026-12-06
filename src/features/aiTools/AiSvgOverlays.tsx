import React from 'react';
import {
  AiBlueprintAnalysis,
  AiRecognizedShapeItem,
  AiSelectLineResult,
  AiSuggestedScale,
} from '../../types/scalemeter';
import { renderCalloutSvg } from '../canvasViewport/SvgOverlayPrimitives';

export interface AiSvgOverlaysProps {
  pageWidth: number;
  pageHeight: number;
  inv: number;
  isAiPanelOpen: boolean;
  localPdfMatches: AiSuggestedScale[];
  aiAnalysis: AiBlueprintAnalysis | null;
  aiSelectResult: AiSelectLineResult | null;
  isAiSelectOpen: boolean;
  aiScannedShapes: AiRecognizedShapeItem[];
}

const AiSvgOverlaysComponent: React.FC<AiSvgOverlaysProps> = ({
  pageWidth,
  pageHeight,
  inv,
  isAiPanelOpen,
  localPdfMatches,
  aiAnalysis,
  aiSelectResult,
  isAiSelectOpen,
  aiScannedShapes,
}) => {
  return (
    <>
      {/* Hybrid Local + AI Preview Overlay */}
      {isAiPanelOpen && (
        <g opacity={0.85}>
          {localPdfMatches.map((m, idx) => (
            <line
              key={`loc-pv-${idx}`}
              x1={m.p1.x * pageWidth}
              y1={m.p1.y * pageHeight}
              x2={m.p2.x * pageWidth}
              y2={m.p2.y * pageHeight}
              stroke="#00E5FF"
              strokeWidth={2.2 * inv}
              strokeDasharray={`${5 * inv} ${4 * inv}`}
            />
          ))}
          {aiAnalysis?.suggestedScales.map((s, idx) => (
            <line
              key={`ai-s-${idx}`}
              x1={s.p1.x * pageWidth}
              y1={s.p1.y * pageHeight}
              x2={s.p2.x * pageWidth}
              y2={s.p2.y * pageHeight}
              stroke="#A78BFA"
              strokeWidth={2.5 * inv}
              strokeDasharray={`${6 * inv} ${4 * inv}`}
            />
          ))}
        </g>
      )}

      {/* AI-Selected Line / Trace Path Preview & Inspected Target Overlay */}
      {aiSelectResult && aiSelectResult.points.length >= 2 && (() => {
        const ptsStr = aiSelectResult.points
          .map((p) => `${p.x * pageWidth},${p.y * pageHeight}`)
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
                  x1={gap.p1.x * pageWidth}
                  y1={gap.p1.y * pageHeight}
                  x2={gap.p2.x * pageWidth}
                  y2={gap.p2.y * pageHeight}
                  stroke="#F59E0B"
                  strokeWidth={3.2 * inv}
                  strokeDasharray={`${5 * inv} ${4 * inv}`}
                  strokeLinecap="round"
                />
                <circle
                  cx={gap.p1.x * pageWidth}
                  cy={gap.p1.y * pageHeight}
                  r={3.5 * inv}
                  fill="#0B0F14"
                  stroke="#F59E0B"
                  strokeWidth={1.6 * inv}
                />
                <circle
                  cx={gap.p2.x * pageWidth}
                  cy={gap.p2.y * pageHeight}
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
                cx={p.x * pageWidth}
                cy={p.y * pageHeight}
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
            const ptsStr = shape.points
              .map((p) => `${p.x * pageWidth},${p.y * pageHeight}`)
              .join(' ');
            const col =
              shape.category === 'DUCT' ? '#F59E0B' : shape.closed ? '#34D399' : '#38BDF8';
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
                  inv,
                  shape.points[0].x * pageWidth,
                  shape.points[0].y * pageHeight - 14 * inv,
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
    </>
  );
};

export const AiSvgOverlays = React.memo(AiSvgOverlaysComponent);
