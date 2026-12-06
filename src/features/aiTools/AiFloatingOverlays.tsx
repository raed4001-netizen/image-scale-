import React from 'react';
import {
  AiBlueprintAnalysis,
  AiDetectedDimension,
  AiRecognizedShapeItem,
  AiSelectLineResult,
  AiSuggestedScale,
  AppLanguage,
} from '../../types/scalemeter';
import { AiScanPanel } from '../../components/AiScanPanel';
import { AiSelectLineBar } from '../../components/AiSelectLineBar';

export interface AiFloatingOverlaysProps {
  language: AppLanguage;
  isAiSelectOpen: boolean;
  aiSelectPrompt: string;
  isAiTapMode: boolean;
  isAiTraceMode: boolean;
  isAiSelecting: boolean;
  isAiViewScanning: boolean;
  aiScannedShapes: AiRecognizedShapeItem[];
  aiScannedSummary: string | null;
  aiSelectError: string | null;
  aiSelectResult: AiSelectLineResult | null;
  onChangePrompt: (value: string) => void;
  onToggleTapMode: () => void;
  onToggleTraceMode: () => void;
  onRunPrompt: () => void;
  onScanView: () => void;
  onInspectScannedShape: (shape: AiRecognizedShapeItem) => void;
  onAddAllScannedShapes: () => void;
  onNextAlternative: () => void;
  onInspectResult: () => void;
  onCloseSelectBar: () => void;
  isAiPanelOpen: boolean;
  isAiScanning: boolean;
  aiError: string | null;
  localPdfMatches: AiSuggestedScale[];
  aiAnalysis: AiBlueprintAnalysis | null;
  onApplyScale: (scale: AiSuggestedScale) => void;
  onAddDimension: (dim: AiDetectedDimension) => void;
  onAddAllDimensions: (dims: AiDetectedDimension[]) => void;
  onCloseAiPanel: () => void;
}

export const AiFloatingOverlays: React.FC<AiFloatingOverlaysProps> = ({
  language,
  isAiSelectOpen,
  aiSelectPrompt,
  isAiTapMode,
  isAiTraceMode,
  isAiSelecting,
  isAiViewScanning,
  aiScannedShapes,
  aiScannedSummary,
  aiSelectError,
  aiSelectResult,
  onChangePrompt,
  onToggleTapMode,
  onToggleTraceMode,
  onRunPrompt,
  onScanView,
  onInspectScannedShape,
  onAddAllScannedShapes,
  onNextAlternative,
  onInspectResult,
  onCloseSelectBar,
  isAiPanelOpen,
  isAiScanning,
  aiError,
  localPdfMatches,
  aiAnalysis,
  onApplyScale,
  onAddDimension,
  onAddAllDimensions,
  onCloseAiPanel,
}) => {
  return (
    <>
      <AiSelectLineBar
        isOpen={isAiSelectOpen}
        language={language}
        prompt={aiSelectPrompt}
        isTapMode={isAiTapMode}
        isTraceMode={isAiTraceMode}
        isRunning={isAiSelecting}
        isScanningView={isAiViewScanning}
        scannedShapes={aiScannedShapes}
        scannedSummary={aiScannedSummary}
        error={aiSelectError}
        result={aiSelectResult}
        onChangePrompt={onChangePrompt}
        onToggleTapMode={onToggleTapMode}
        onToggleTraceMode={onToggleTraceMode}
        onRunPrompt={onRunPrompt}
        onScanView={onScanView}
        onInspectScannedShape={onInspectScannedShape}
        onAddAllScannedShapes={onAddAllScannedShapes}
        onNextAlternative={onNextAlternative}
        onInspectResult={onInspectResult}
        onClose={onCloseSelectBar}
      />

      <AiScanPanel
        isOpen={isAiPanelOpen}
        isScanning={isAiScanning}
        error={aiError}
        localMatches={localPdfMatches}
        analysis={aiAnalysis}
        language={language}
        onApplyScale={onApplyScale}
        onAddDimension={onAddDimension}
        onAddAllDimensions={onAddAllDimensions}
        onClose={onCloseAiPanel}
      />
    </>
  );
};
