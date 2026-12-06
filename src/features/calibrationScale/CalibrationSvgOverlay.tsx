import React from 'react';
import { NormalizedPoint, PageCalibration } from '../../types/scalemeter';
import { formatNumeric } from '../../utils/geometry';
import { TranslationDict } from '../../i18n/translations';
import {
  renderCalloutSvg,
  renderEndTicksSvg,
} from '../canvasViewport/SvgOverlayPrimitives';

export interface CalibrationSvgOverlayProps {
  pageWidth: number;
  pageHeight: number;
  inv: number;
  currentCalibration: PageCalibration | undefined;
  isScaleSelected: boolean;
  pendingQuickScale: { p1: NormalizedPoint; p2: NormalizedPoint } | null;
  t: TranslationDict;
}

const CalibrationSvgOverlayComponent: React.FC<CalibrationSvgOverlayProps> = ({
  pageWidth,
  pageHeight,
  inv,
  currentCalibration,
  isScaleSelected,
  pendingQuickScale,
  t,
}) => {
  return (
    <>
      {currentCalibration && (() => {
        const x1 = currentCalibration.p1.x * pageWidth;
        const y1 = currentCalibration.p1.y * pageHeight;
        const x2 = currentCalibration.p2.x * pageWidth;
        const y2 = currentCalibration.p2.y * pageHeight;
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
            {renderEndTicksSvg(inv, x1, y1, x2, y2, '#FFB300')}
            <circle
              cx={x1}
              cy={y1}
              r={(isScaleSelected ? 12 : 10) * inv}
              fill="#FFB300"
              fillOpacity={isScaleSelected ? 0.34 : 0.2}
            />
            <circle
              cx={x1}
              cy={y1}
              r={6 * inv}
              fill="#FFB300"
              stroke="#0B0F14"
              strokeWidth={1.6 * inv}
            />
            <circle
              cx={x2}
              cy={y2}
              r={(isScaleSelected ? 12 : 10) * inv}
              fill="#FFB300"
              fillOpacity={isScaleSelected ? 0.34 : 0.2}
            />
            <circle
              cx={x2}
              cy={y2}
              r={6 * inv}
              fill="#FFB300"
              stroke="#0B0F14"
              strokeWidth={1.6 * inv}
            />
            {renderCalloutSvg(
              inv,
              (x1 + x2) / 2,
              (y1 + y2) / 2 - 20 * inv,
              [`REF: ${formatNumeric(currentCalibration.realLength)} ${unitShort}`],
              '#FFB300',
              isScaleSelected
            )}
          </g>
        );
      })()}

      {pendingQuickScale && (() => {
        const x1 = pendingQuickScale.p1.x * pageWidth;
        const y1 = pendingQuickScale.p1.y * pageHeight;
        const x2 = pendingQuickScale.p2.x * pageWidth;
        const y2 = pendingQuickScale.p2.y * pageHeight;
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
            {renderEndTicksSvg(inv, x1, y1, x2, y2, '#FFB300')}
            <circle
              cx={x1}
              cy={y1}
              r={12 * inv}
              fill="#FFB300"
              fillOpacity={0.28}
              stroke="#FFB300"
              strokeWidth={1.2 * inv}
            />
            <circle
              cx={x1}
              cy={y1}
              r={6.5 * inv}
              fill="#FFB300"
              stroke="#0B0F14"
              strokeWidth={1.8 * inv}
            />
            <circle
              cx={x2}
              cy={y2}
              r={12 * inv}
              fill="#FFB300"
              fillOpacity={0.28}
              stroke="#FFB300"
              strokeWidth={1.2 * inv}
            />
            <circle
              cx={x2}
              cy={y2}
              r={6.5 * inv}
              fill="#FFB300"
              stroke="#0B0F14"
              strokeWidth={1.8 * inv}
            />
          </g>
        );
      })()}
    </>
  );
};

export const CalibrationSvgOverlay = React.memo(CalibrationSvgOverlayComponent);
