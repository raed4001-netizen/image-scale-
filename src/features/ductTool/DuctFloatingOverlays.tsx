import React from 'react';
import { GitBranch, Loader2, Lock, ScanLine, Sparkles, Unlock, Wind, X } from 'lucide-react';
import type {
  AppLanguage,
  DuctLineInfoSnapshot,
  DuctPlacementMode,
  DuctSegmentCurve,
  GiantDuctTraceResult,
  NormalizedPoint,
  SmartDetectedHvacSymbol,
} from '../../types/scalemeter';
import { TRANSLATIONS } from '../../i18n/translations';
import type {
  CursorHoverStore,
} from '../canvasViewport/cursorHoverStore';
import { useCursorHoverSelector } from '../canvasViewport/cursorHoverStore';
import type {
  MergedSmartViewportState,
  SmartScanAiOverlayState,
} from './useDuctViewportScanners';

export interface DuctFloatingLineInfoReadoutProps {
  language: AppLanguage;
  cursorHoverStore?: CursorHoverStore;
  hoverScreen: { x: number; y: number };
  viewportSize: { width: number; height: number };
  isTouchPressAiming: boolean;
  liveDuctLineInfo: DuctLineInfoSnapshot | null;
  hoveredSmartSymbol: SmartDetectedHvacSymbol | null;
  hoveredGiantDuct: GiantDuctTraceResult | null;
  draftPointsLength: number;
  activeDuctPointsLength: number;
  ductPlacementMode: DuctPlacementMode;
  draftSegmentCurves: DuctSegmentCurve[];
  mergedSmartViewport: MergedSmartViewportState;
  onCountMatchingSmartSymbol: (sym: SmartDetectedHvacSymbol) => void;
  onAttachSymbolOrNearbyToRun: (sym?: SmartDetectedHvacSymbol) => void;
  onCommitTracedGiantDuct: (trace: GiantDuctTraceResult) => void;
  onTraceFullLineWithBranches: (seedPoint?: NormalizedPoint) => void;
}

const DuctFloatingLineInfoReadoutInner: React.FC<DuctFloatingLineInfoReadoutProps> = ({
  language,
  cursorHoverStore,
  hoverScreen: propHoverScreen,
  viewportSize,
  isTouchPressAiming,
  liveDuctLineInfo: propLiveDuctLineInfo,
  hoveredSmartSymbol: propHoveredSmartSymbol,
  hoveredGiantDuct: propHoveredGiantDuct,
  draftPointsLength,
  activeDuctPointsLength,
  ductPlacementMode,
  draftSegmentCurves,
  mergedSmartViewport,
  onCountMatchingSmartSymbol,
  onAttachSymbolOrNearbyToRun,
  onCommitTracedGiantDuct,
  onTraceFullLineWithBranches,
}) => {
  const t = TRANSLATIONS[language];
  const storeHover = useCursorHoverSelector(cursorHoverStore, (s) => ({
    hoverScreen: s.hoverScreen,
    liveDuctLineInfo: s.liveDuctLineInfo,
    hoveredSmartSymbol: s.hoveredSmartSymbol,
    hoveredGiantDuct: s.hoveredGiantDuct,
  }));

  const hoverScreen = cursorHoverStore ? storeHover.hoverScreen : propHoverScreen;
  const liveDuctLineInfo = cursorHoverStore
    ? (storeHover.liveDuctLineInfo ?? propLiveDuctLineInfo)
    : propLiveDuctLineInfo;
  const hoveredSmartSymbol = cursorHoverStore
    ? storeHover.hoveredSmartSymbol
    : propHoveredSmartSymbol;
  const hoveredGiantDuct = cursorHoverStore
    ? storeHover.hoveredGiantDuct
    : propHoveredGiantDuct;

  if (!liveDuctLineInfo && !hoveredSmartSymbol) {
    return null;
  }

  return (
    <>
      {!isTouchPressAiming && hoverScreen.x > 0 && (
        <div
          data-testid="duct-line-info-floating"
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            transform: `translate3d(${Math.min(
              Math.max(12, hoverScreen.x + 18),
              Math.max(12, viewportSize.width - 348)
            )}px, ${Math.min(
              Math.max(56, hoverScreen.y + 18),
              Math.max(56, viewportSize.height - 148)
            )}px, 0)`,
          }}
          className={`absolute left-0 top-0 z-25 hidden max-w-[336px] flex-col gap-1 rounded-lg border border-[#38BDF8]/45 bg-[#0B0F14]/95 px-2.5 py-1.5 text-[11px] shadow-2xl sm:flex ${
            hoveredSmartSymbol || (hoveredGiantDuct && draftPointsLength === 0)
              ? 'pointer-events-auto'
              : 'pointer-events-none'
          }`}
        >
          {hoveredSmartSymbol && (
            <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[#243040] pb-1">
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <span className="rounded bg-[#22D3EE]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#22D3EE]">
                  {hoveredSmartSymbol.shortCode}
                </span>
                <span className="font-semibold text-[#F1F5F9]">{hoveredSmartSymbol.label}</span>
                {hoveredSmartSymbol.sizeTag && (
                  <span className="font-mono-tabular text-[#38BDF8]">
                    · {hoveredSmartSymbol.sizeTag}
                  </span>
                )}
                {hoveredSmartSymbol.cfm !== undefined && (
                  <span className="font-mono-tabular text-[#34D399]">
                    · {hoveredSmartSymbol.cfm} CFM
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid="hover-count-matching-symbol-btn"
                  onClick={() => onCountMatchingSmartSymbol(hoveredSmartSymbol)}
                  className="rounded border border-[#22D3EE]/45 bg-[#22D3EE]/14 px-1.5 py-0.5 text-[10px] font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/25 whitespace-nowrap"
                >
                  {t.smartCountMatchingBtn(
                    mergedSmartViewport.symbolCounts[hoveredSmartSymbol.category] || 1
                  )}
                </button>
                {activeDuctPointsLength >= 2 && (
                  <button
                    type="button"
                    data-testid="hover-attach-symbol-btn"
                    onClick={() => onAttachSymbolOrNearbyToRun(hoveredSmartSymbol)}
                    className="rounded border border-[#34D399]/45 bg-[#34D399]/14 px-1.5 py-0.5 text-[10px] font-semibold text-[#34D399] hover:bg-[#34D399]/25 whitespace-nowrap"
                  >
                    {t.smartAttachRunBtn}
                  </button>
                )}
              </div>
            </div>
          )}

          {liveDuctLineInfo && (
            <>
              <div className="flex items-center gap-1.5 font-semibold text-[#F1F5F9] whitespace-nowrap">
                <span className="rounded bg-[#F59E0B]/20 px-1.5 py-0.5 text-[10px] font-bold text-[#F59E0B]">
                  {t.ductSystems[liveDuctLineInfo.system]}
                </span>
                <span className="rounded bg-[#00E5FF]/15 px-1 py-0.5 text-[9px] font-bold text-[#00E5FF]">
                  {t.smartShapeShort[liveDuctLineInfo.shape]}
                </span>
                {liveDuctLineInfo.layerName && (
                  <span className="max-w-[96px] truncate text-[#94A3B8]">
                    {liveDuctLineInfo.layerName}
                  </span>
                )}
                <span className="font-mono-tabular text-[#38BDF8]">
                  · {liveDuctLineInfo.sizeLabel}
                </span>
                <span className="text-[#CBD5E1]">· {liveDuctLineInfo.gaugeLabel}</span>
              </div>
              <div className="font-mono-tabular flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[10px] text-[#CBD5E1]">
                <span>
                  {t.ductLineSegTotalLabel}: {liveDuctLineInfo.corridorLengthDisplayText} /{' '}
                  {liveDuctLineInfo.totalRunLengthDisplayText}
                </span>
                <span>· GI {liveDuctLineInfo.giAreaSqM.toFixed(2)} m²</span>
                {liveDuctLineInfo.elevationMm !== undefined && (
                  <span className="text-[#34D399]">
                    · EL{' '}
                    {liveDuctLineInfo.elevationMm >= 0
                      ? `+${liveDuctLineInfo.elevationMm}`
                      : liveDuctLineInfo.elevationMm}
                  </span>
                )}
                {liveDuctLineInfo.cfm !== undefined && (
                  <span className="text-[#38BDF8]">· {liveDuctLineInfo.cfm} CFM</span>
                )}
                {(liveDuctLineInfo.stopLabel || liveDuctLineInfo.arcElbow) && (
                  <span className="text-[#A78BFA]">
                    ·{' '}
                    {liveDuctLineInfo.arcElbow
                      ? `${liveDuctLineInfo.arcElbow.sweepDeg}°${liveDuctLineInfo.arcElbow.radiusMm ? ` R${liveDuctLineInfo.arcElbow.radiusMm}` : ''}`
                      : liveDuctLineInfo.stopLabel}
                  </span>
                )}
                {liveDuctLineInfo.nearbySymbolSummary && (
                  <span className="text-[#22D3EE]">
                    · {liveDuctLineInfo.nearbySymbolSummary}
                  </span>
                )}
              </div>
              {hoveredGiantDuct && draftPointsLength === 0 && (
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    data-testid="hover-trace-full-line-btn"
                    onClick={() => onCommitTracedGiantDuct(hoveredGiantDuct)}
                    className="flex items-center gap-1 rounded border border-[#F59E0B]/55 bg-[#F59E0B]/18 px-2 py-0.5 text-[10px] font-bold text-[#F59E0B] hover:bg-[#F59E0B]/30 whitespace-nowrap"
                  >
                    <Wind className="h-3 w-3" aria-hidden="true" />
                    <span>{t.smartTraceLineBtn}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="hover-trace-line-branches-btn"
                    onClick={() => onTraceFullLineWithBranches(hoveredGiantDuct.points[0])}
                    className="flex items-center gap-1 rounded border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-2 py-0.5 text-[10px] font-bold text-[#00E5FF] hover:bg-[#00E5FF]/28 whitespace-nowrap"
                  >
                    <GitBranch className="h-3 w-3" aria-hidden="true" />
                    <span>{t.smartTraceLineBranchesBtn}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {!isTouchPressAiming &&
        liveDuctLineInfo &&
        ductPlacementMode !== 'REDUCER' &&
        !(draftPointsLength >= 3 && draftSegmentCurves.some((c) => c.kind === 'REDUCER')) && (
          <div
            data-testid="duct-line-info-mobile-strip"
            className="font-mono-tabular pointer-events-none absolute inset-x-2 top-[92px] z-20 flex items-center gap-1.5 overflow-hidden rounded-lg border border-[#38BDF8]/40 bg-[#0B0F14]/92 px-2.5 py-1 text-[10px] text-[#F1F5F9] shadow-lg sm:hidden"
          >
            <span className="shrink-0 font-bold text-[#F59E0B]">
              {t.ductSystems[liveDuctLineInfo.system]}
            </span>
            <span className="shrink-0 text-[#00E5FF]">
              · {t.smartShapeShort[liveDuctLineInfo.shape]}
            </span>
            <span className="shrink-0 text-[#38BDF8]">· {liveDuctLineInfo.sizeLabel}</span>
            <span className="shrink-0 text-[#CBD5E1]">
              · {liveDuctLineInfo.corridorLengthDisplayText}/
              {liveDuctLineInfo.totalRunLengthDisplayText}
            </span>
            <span className="shrink-0 text-[#34D399]">
              · {liveDuctLineInfo.giAreaSqM.toFixed(2)}m²
            </span>
            {(liveDuctLineInfo.stopLabel || liveDuctLineInfo.arcElbow) && (
              <span className="truncate text-[#A78BFA]">
                ·{' '}
                {liveDuctLineInfo.arcElbow
                  ? `${liveDuctLineInfo.arcElbow.sweepDeg}°`
                  : liveDuctLineInfo.stopLabel}
              </span>
            )}
          </div>
        )}
    </>
  );
};

export const DuctFloatingLineInfoReadout = React.memo(DuctFloatingLineInfoReadoutInner);

export interface DuctSmartDetectStripProps {
  language: AppLanguage;
  mergedSmartViewport: MergedSmartViewportState;
  smartOverlayFilters: { lines: boolean; symbols: boolean; tags: boolean };
  setSmartOverlayFilters: React.Dispatch<
    React.SetStateAction<{ lines: boolean; symbols: boolean; tags: boolean }>
  >;
  ductShapeManuallyLocked: boolean;
  setDuctShapeManuallyLocked: React.Dispatch<React.SetStateAction<boolean>>;
  isSmartAiScanning: boolean;
  smartScanAiOverlay: SmartScanAiOverlayState | null;
  setSmartScanAiOverlay: React.Dispatch<React.SetStateAction<SmartScanAiOverlayState | null>>;
  onCountMatchingSmartSymbol: (sym: SmartDetectedHvacSymbol) => void;
  onRunSmartAiViewportAssist: () => void | Promise<void>;
}

const DuctSmartDetectStripInner: React.FC<DuctSmartDetectStripProps> = ({
  language,
  mergedSmartViewport,
  smartOverlayFilters,
  setSmartOverlayFilters,
  ductShapeManuallyLocked,
  setDuctShapeManuallyLocked,
  isSmartAiScanning,
  smartScanAiOverlay,
  setSmartScanAiOverlay,
  onCountMatchingSmartSymbol,
  onRunSmartAiViewportAssist,
}) => {
  const t = TRANSLATIONS[language];

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      data-testid="smart-duct-detect-strip"
      className="pointer-events-auto no-scrollbar hidden max-w-full items-center gap-1.5 overflow-x-auto rounded-lg border border-[#243040] bg-[#131A22]/94 px-2 py-1 text-[10px] text-[#CBD5E1] shadow-lg sm:flex sm:ms-[388px] sm:max-w-[calc(100%-396px)] sm:backdrop-blur-sm whitespace-nowrap"
    >
      <span className="flex shrink-0 items-center gap-1 font-bold text-[#00E5FF]">
        <ScanLine className="h-3 w-3 shrink-0" aria-hidden="true" />
        <span>{t.smartDuctStripTitle}</span>
      </span>

      <span className="font-mono-tabular shrink-0 text-[#94A3B8]" dir="ltr">
        {t.smartShapeShort.RECTANGULAR} {mergedSmartViewport.shapeCounts.RECTANGULAR} ·{' '}
        {t.smartShapeShort.ROUND} {mergedSmartViewport.shapeCounts.ROUND} ·{' '}
        {t.smartShapeShort.FLEX} {mergedSmartViewport.shapeCounts.FLEX}
      </span>

      {(mergedSmartViewport.symbolCounts.DIFFUSER > 0 ||
        mergedSmartViewport.symbolCounts.DAMPER > 0 ||
        mergedSmartViewport.symbolCounts.VAV + mergedSmartViewport.symbolCounts.FCU > 0 ||
        mergedSmartViewport.symbolCounts.TEE > 0) && (
        <div className="font-mono-tabular flex shrink-0 items-center gap-1" dir="ltr">
          {mergedSmartViewport.symbolCounts.DIFFUSER > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = mergedSmartViewport.symbols.find((s) => s.category === 'DIFFUSER');
                if (first) onCountMatchingSmartSymbol(first);
              }}
              className="rounded border border-[#22D3EE]/40 bg-[#22D3EE]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/24"
            >
              DIFF {mergedSmartViewport.symbolCounts.DIFFUSER}
            </button>
          )}
          {mergedSmartViewport.symbolCounts.DAMPER > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = mergedSmartViewport.symbols.find((s) => s.category === 'DAMPER');
                if (first) onCountMatchingSmartSymbol(first);
              }}
              className="rounded border border-[#FB7185]/40 bg-[#FB7185]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#FB7185] hover:bg-[#FB7185]/24"
            >
              DMP {mergedSmartViewport.symbolCounts.DAMPER}
            </button>
          )}
          {mergedSmartViewport.symbolCounts.VAV + mergedSmartViewport.symbolCounts.FCU > 0 && (
            <button
              type="button"
              onClick={() => {
                const first = mergedSmartViewport.symbols.find(
                  (s) => s.category === 'VAV' || s.category === 'FCU'
                );
                if (first) onCountMatchingSmartSymbol(first);
              }}
              className="rounded border border-[#34D399]/40 bg-[#34D399]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#34D399] hover:bg-[#34D399]/24"
            >
              VAV/FCU {mergedSmartViewport.symbolCounts.VAV + mergedSmartViewport.symbolCounts.FCU}
            </button>
          )}
          {mergedSmartViewport.symbolCounts.TEE > 0 && (
            <span className="rounded border border-[#00E5FF]/35 bg-[#00E5FF]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#00E5FF]">
              TEE {mergedSmartViewport.symbolCounts.TEE}
            </span>
          )}
        </div>
      )}

      <div className="h-3 w-px shrink-0 bg-[#243040]" />

      <button
        type="button"
        aria-pressed={smartOverlayFilters.lines}
        onClick={() => setSmartOverlayFilters((prev) => ({ ...prev, lines: !prev.lines }))}
        className={`shrink-0 rounded px-1.5 py-0.5 font-semibold transition-colors ${
          smartOverlayFilters.lines
            ? 'bg-[#00E5FF]/18 text-[#00E5FF]'
            : 'bg-[#0B0F14] text-[#64748B] hover:text-[#CBD5E1]'
        }`}
      >
        {t.smartToggleLines}
      </button>
      <button
        type="button"
        aria-pressed={smartOverlayFilters.symbols}
        onClick={() => setSmartOverlayFilters((prev) => ({ ...prev, symbols: !prev.symbols }))}
        className={`shrink-0 rounded px-1.5 py-0.5 font-semibold transition-colors ${
          smartOverlayFilters.symbols
            ? 'bg-[#34D399]/18 text-[#34D399]'
            : 'bg-[#0B0F14] text-[#64748B] hover:text-[#CBD5E1]'
        }`}
      >
        {t.smartToggleSymbols}
      </button>
      <button
        type="button"
        aria-pressed={smartOverlayFilters.tags}
        onClick={() => setSmartOverlayFilters((prev) => ({ ...prev, tags: !prev.tags }))}
        className={`shrink-0 rounded px-1.5 py-0.5 font-semibold transition-colors ${
          smartOverlayFilters.tags
            ? 'bg-[#38BDF8]/18 text-[#38BDF8]'
            : 'bg-[#0B0F14] text-[#64748B] hover:text-[#CBD5E1]'
        }`}
      >
        {t.smartToggleTags}
      </button>

      <button
        type="button"
        data-testid="smart-auto-profile-toggle"
        aria-pressed={!ductShapeManuallyLocked}
        onClick={() => setDuctShapeManuallyLocked((v) => !v)}
        className={`flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-semibold transition-colors ${
          !ductShapeManuallyLocked
            ? 'bg-[#F59E0B]/18 text-[#F59E0B]'
            : 'bg-[#0B0F14] text-[#94A3B8] hover:text-[#F1F5F9]'
        }`}
      >
        {ductShapeManuallyLocked ? (
          <Lock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
        ) : (
          <Unlock className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
        )}
        <span>
          {ductShapeManuallyLocked ? t.smartLockedProfileLabel : t.smartAutoProfileLabel}
        </span>
      </button>

      <button
        type="button"
        data-testid="smart-ai-assist-btn"
        disabled={isSmartAiScanning}
        onClick={() => {
          void onRunSmartAiViewportAssist();
        }}
        className="flex shrink-0 items-center gap-1 rounded border border-[#A78BFA]/50 bg-[#A78BFA]/15 px-2 py-0.5 font-semibold text-[#C4B5FD] transition-colors hover:bg-[#A78BFA]/28 disabled:opacity-50"
      >
        {isSmartAiScanning ? (
          <Loader2 className="h-2.5 w-2.5 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          <Sparkles className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
        )}
        <span>{isSmartAiScanning ? t.smartAiAssistRunning : t.smartAiAssistBtn}</span>
      </button>

      {smartScanAiOverlay && (
        <button
          type="button"
          aria-label={t.cancel}
          onClick={() => setSmartScanAiOverlay(null)}
          className="flex shrink-0 items-center justify-center rounded p-0.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9]"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
};

export const DuctSmartDetectStrip = React.memo(DuctSmartDetectStripInner);
