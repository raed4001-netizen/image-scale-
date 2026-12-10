import React from 'react';
import {
  Focus,
  GitBranch,
  HelpCircle,
  Info,
  Ruler,
  SlidersHorizontal,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import {
  AppLanguage,
  CadLayerInfo,
  HdViewportTile,
  InspectedVectorTarget,
  MeasurementItem,
  MeasurementUnit,
  NormalizedPoint,
  PageCalibration,
  PdfDimensionTextHint,
  SnapResult,
  ToolMode,
} from '../../types/scalemeter';
import { TranslationDict } from '../../i18n/translations';
import { formatNumeric, HitTarget } from '../../utils/geometry';
import { ShapeInfoPanel } from '../../components/ShapeInfoPanel';
import { FloatingMeasurementEditBar } from '../../components/FloatingMeasurementEditBar';
import { QuickScaleBar } from '../../components/QuickScaleBar';
import { MagnifierLoupe } from '../../components/MagnifierLoupe';
import {
  CursorHoverStore,
  useCursorHoverSelector,
} from '../canvasViewport/cursorHoverStore';
import {
  FocusedVertexState,
  LINE_COLOR_PALETTE,
  STROKE_WIDTH_OPTIONS,
} from './measureHelpers';

export interface WorkspaceContextMenuState {
  x: number;
  y: number;
  target: HitTarget | null;
  mode: 'DRAWING' | 'PENDING_SCALE' | 'SCALE' | 'MEASUREMENT' | 'VECTOR';
  vectorTarget?: InspectedVectorTarget;
}

export interface FloatingEditBarsOverlayProps {
  language: AppLanguage;
  t: TranslationDict;
  renderedPageWidth: number | null;
  renderedPageHeight: number | null;
  renderedSourceCanvas: HTMLCanvasElement | null;
  primaryHdTile: HdViewportTile | null;
  pageCount: number;
  currentCalibration: PageCalibration | undefined;
  displayUnit: MeasurementUnit;
  pxPerDisplayUnit: number | null;
  applyScaleToAllPages: boolean;
  lastReferenceLength?: number;
  lastReferenceUnit?: MeasurementUnit;
  activeTool: ToolMode;
  draftPointsLength: number;
  // Shape Info Inspector
  inspectedTarget: InspectedVectorTarget | null;
  selectedMeasurement: MeasurementItem | null;
  isScaleSelected: boolean;
  pendingQuickScale: { p1: NormalizedPoint; p2: NormalizedPoint } | null;
  ductLeaderPickTargetActive: boolean;
  isEditingDuctMeasurement: boolean;
  dwgLayers: CadLayerInfo[];
  hiddenLayerIndices: ReadonlySet<number>;
  isolatedLayerIndex: number | null;
  onHighlightEdge: (edgeIndex: number | null) => void;
  onToggleInspectedClosed: () => void;
  onCommitDistance: (p1: NormalizedPoint, p2: NormalizedPoint, label?: string) => void;
  onCommitPolylineDistance: (pts: NormalizedPoint[], label?: string) => void;
  onCommitArea: (pts: NormalizedPoint[], label?: string) => void;
  onSetPendingQuickScale: (
    val: { p1: NormalizedPoint; p2: NormalizedPoint } | null
  ) => void;
  onIsolateLayer: (layerIndex: number) => void;
  onToggleLayerVisibility: (layerIndex: number) => void;
  onTakeoffLayer: (layerIndex: number) => void;
  onCloseInspectedTarget: () => void;
  // FloatingMeasurementEditBar
  focusedVertex: FocusedVertexState;
  onSelectMeasurementVertex: (itemId: string, vIdx: number) => void;
  onInsertMidpointAfterVertex: (item: MeasurementItem, vIdx: number) => void;
  onDeleteMeasurementVertex: (itemId: string, vIdx: number) => void;
  onNudgeMeasurementVertex: (
    itemId: string,
    vIdx: number,
    dxPx: number,
    dyPx: number
  ) => void;
  onUpdateLabel: (id: string, label: string) => void;
  onPickTextForLabel?: (item: MeasurementItem, segIdx?: number) => void;
  onUpdateStyle: (id: string, patch: { color?: string; strokeWidth?: number }) => void;
  onUpdateMeasurementFields?: (
    id: string,
    patch: Partial<
      Pick<
        MeasurementItem,
        'curveMeta' | 'angleMeta' | 'segmentSpecs' | 'segmentCurves' | 'groupMeta' | 'clearanceMeta' | 'label'
      >
    >
  ) => void;
  onOpenEditDuctSpecs: (item: MeasurementItem) => void;
  onDeleteById: (id: string) => void;
  onClearSelectedMeasurement: () => void;
  // Scale Reference Inspector & QuickScaleBar
  onCloseScaleSelected: () => void;
  onOpenCalModal: (payload: {
    p1: NormalizedPoint;
    p2: NormalizedPoint;
    isEditExisting: boolean;
  }) => void;
  onClearCalibration: (applyAll: boolean) => void;
  onToggleApplyScaleToAll: (val: boolean) => void;
  onApplyScaleValues: (
    p1: NormalizedPoint,
    p2: NormalizedPoint,
    len: number,
    unit: MeasurementUnit,
    applyAll: boolean
  ) => void;
  closestPdfHint: PdfDimensionTextHint | null;
  liveTransform: { zoom: number; panX: number; panY: number };
  viewportWidth: number;
  viewportHeight: number;
  // Commands Popover
  isCommandsOpen: boolean;
  onCloseCommands: () => void;
  // Context Menu
  contextMenu: WorkspaceContextMenuState | null;
  onCloseContextMenu: () => void;
  onUndoDraftPoint: () => void;
  onCancelDraft: () => void;
  onInspectVectorTarget: (vt: InspectedVectorTarget) => void;
  onRunAiTraceFromContext: (seed: NormalizedPoint) => void;
  // Magnifier Loupe
  cursorHoverStore?: CursorHoverStore;
  loupeVisible: boolean;
  loupeNormPoint: NormalizedPoint | null;
  loupeSnapInfo: SnapResult | null;
  loupeAccent: string;
  loupeScreenX: number;
  loupeScreenY: number;
  loupeDocked?: boolean;
  loupeInteracting: boolean;
  isMobileProfile: boolean;
  // Toast
  toastMessage: string | null;
  toastAction: { label: string; layerIndex: number } | null;
  onTriggerToastAction: (layerIndex: number) => void;
  tShowPolylineCaptured: () => void;
  tShowPolygonCaptured: () => void;
}

const FloatingEditBarsOverlayComponent: React.FC<FloatingEditBarsOverlayProps> = ({
  language,
  t,
  renderedPageWidth,
  renderedPageHeight,
  renderedSourceCanvas,
  primaryHdTile,
  pageCount,
  currentCalibration,
  displayUnit,
  pxPerDisplayUnit,
  applyScaleToAllPages,
  lastReferenceLength,
  lastReferenceUnit,
  activeTool,
  draftPointsLength,
  inspectedTarget,
  selectedMeasurement,
  isScaleSelected,
  pendingQuickScale,
  ductLeaderPickTargetActive,
  isEditingDuctMeasurement,
  dwgLayers,
  hiddenLayerIndices,
  isolatedLayerIndex,
  onHighlightEdge,
  onToggleInspectedClosed,
  onCommitDistance,
  onCommitPolylineDistance,
  onCommitArea,
  onSetPendingQuickScale,
  onIsolateLayer,
  onToggleLayerVisibility,
  onTakeoffLayer,
  onCloseInspectedTarget,
  focusedVertex,
  onSelectMeasurementVertex,
  onInsertMidpointAfterVertex,
  onDeleteMeasurementVertex,
  onNudgeMeasurementVertex,
  onUpdateLabel,
  onPickTextForLabel,
  onUpdateStyle,
  onUpdateMeasurementFields,
  onOpenEditDuctSpecs,
  onDeleteById,
  onClearSelectedMeasurement,
  onCloseScaleSelected,
  onOpenCalModal,
  onClearCalibration,
  onToggleApplyScaleToAll,
  onApplyScaleValues,
  closestPdfHint,
  liveTransform,
  viewportWidth,
  viewportHeight,
  isCommandsOpen,
  onCloseCommands,
  contextMenu,
  onCloseContextMenu,
  onUndoDraftPoint,
  onCancelDraft,
  onInspectVectorTarget,
  onRunAiTraceFromContext,
  cursorHoverStore,
  loupeVisible,
  loupeNormPoint,
  loupeSnapInfo,
  loupeAccent,
  loupeScreenX,
  loupeScreenY,
  loupeDocked = false,
  loupeInteracting,
  isMobileProfile,
  toastMessage,
  toastAction,
  onTriggerToastAction,
  tShowPolylineCaptured,
  tShowPolygonCaptured,
}) => {
  const hasPage = renderedPageWidth !== null && renderedPageHeight !== null;

  return (
    <>
      {/* Polyline / Shape / Layer Info Inspector */}
      {inspectedTarget &&
        hasPage &&
        !selectedMeasurement &&
        !isScaleSelected &&
        !pendingQuickScale && (
          <ShapeInfoPanel
            target={inspectedTarget}
            language={language}
            pageWidthPx={renderedPageWidth}
            pageHeightPx={renderedPageHeight}
            calibration={currentCalibration}
            displayUnit={displayUnit}
            layers={dwgLayers}
            hiddenLayerIndices={hiddenLayerIndices}
            isolatedLayerIndex={isolatedLayerIndex}
            onHighlightEdge={onHighlightEdge}
            onToggleClosed={onToggleInspectedClosed}
            onMeasureDistance={(pts, lbl) => {
              if (pts.length >= 2) {
                if (pts.length === 2) {
                  onCommitDistance(pts[0], pts[1], lbl ?? '');
                } else {
                  onCommitPolylineDistance(pts, lbl ?? '');
                }
                onCloseInspectedTarget();
                tShowPolylineCaptured();
              }
            }}
            onMeasureArea={(pts, lbl) => {
              if (pts.length >= 3) {
                onCommitArea(pts, lbl ?? '');
                onCloseInspectedTarget();
                tShowPolygonCaptured();
              }
            }}
            onSetAsScale={(p1, p2) => {
              onCloseInspectedTarget();
              onSetPendingQuickScale({ p1, p2 });
            }}
            onIsolateLayer={onIsolateLayer}
            onToggleLayer={onToggleLayerVisibility}
            onTakeoffLayer={onTakeoffLayer}
            onClose={onCloseInspectedTarget}
          />
        )}

      {/* Universal Floating Measurement Edit Bar (Active across ALL tools when a measurement is selected) */}
      {selectedMeasurement &&
        hasPage &&
        !pendingQuickScale &&
        !ductLeaderPickTargetActive &&
        !isEditingDuctMeasurement &&
        draftPointsLength === 0 && (
          <FloatingMeasurementEditBar
            item={selectedMeasurement}
            language={language}
            pageWidthPx={renderedPageWidth}
            pageHeightPx={renderedPageHeight}
            calibration={currentCalibration}
            displayUnit={displayUnit}
            focusedVertexIndex={
              focusedVertex?.scope === 'MEASUREMENT' &&
              focusedVertex.itemId === selectedMeasurement.id
                ? focusedVertex.vertexIndex
                : null
            }
            onSelectVertex={(vIdx) =>
              onSelectMeasurementVertex(selectedMeasurement.id, vIdx)
            }
            onInsertMidpointAfterVertex={(vIdx) =>
              onInsertMidpointAfterVertex(selectedMeasurement, vIdx)
            }
            onDeleteVertex={(vIdx) =>
              onDeleteMeasurementVertex(selectedMeasurement.id, vIdx)
            }
            onNudgeVertex={(vIdx, dxPx, dyPx) =>
              onNudgeMeasurementVertex(selectedMeasurement.id, vIdx, dxPx, dyPx)
            }
            onUpdateLabel={onUpdateLabel}
            onPickTextForLabel={onPickTextForLabel}
            onUpdateStyle={onUpdateStyle}
            onUpdateMeasurementFields={onUpdateMeasurementFields}
            onOpenEditDuctSpecs={onOpenEditDuctSpecs}
            onDeleteItem={onDeleteById}
            onClose={onClearSelectedMeasurement}
            colorPalette={LINE_COLOR_PALETTE}
            strokeWidths={STROKE_WIDTH_OPTIONS}
          />
        )}

      {/* Selected Scale Reference Inspector */}
      {isScaleSelected &&
        currentCalibration &&
        hasPage &&
        !pendingQuickScale &&
        !selectedMeasurement && (
          <>
            <div
              className={`fixed inset-0 z-30 bg-black/45 sm:hidden ${
                activeTool !== 'PAN' ? 'hidden' : ''
              }`}
              onClick={onCloseScaleSelected}
              aria-hidden="true"
            />
            <aside
              aria-label={t.scaleInspectorTitle}
              onPointerDown={(e) => e.stopPropagation()}
              className={`${
                activeTool !== 'PAN' ? 'hidden sm:block' : ''
              } fixed inset-x-0 bottom-0 z-40 max-h-[65dvh] overscroll-y-contain overflow-y-auto rounded-t-2xl border-t border-[#FFB300]/50 bg-[#131A22] p-4 pb-safe shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-4 sm:end-4 sm:z-20 sm:max-h-none sm:w-76 sm:rounded-xl sm:border sm:bg-[#131A22]/98 sm:backdrop-blur-sm sm:pb-4`}
            >
              <div className="mb-2 flex justify-center sm:hidden" aria-hidden="true">
                <div className="h-1 w-10 rounded-full bg-[#334155]" />
              </div>
              <div className="mb-3 flex items-center justify-between border-b border-[#243040] pb-2.5">
                <div className="flex items-center gap-2">
                  <Ruler className="h-4 w-4 text-[#FFB300]" aria-hidden="true" />
                  <span className="text-xs font-semibold text-[#F1F5F9]">
                    {t.scaleInspectorTitle}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label={t.cancel}
                  onClick={onCloseScaleSelected}
                  className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
                >
                  <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                </button>
              </div>

              <div className="mb-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[#94A3B8]">{t.realLengthLabel}</span>
                  <span className="font-mono-tabular font-semibold text-[#FFB300]">
                    {formatNumeric(currentCalibration.realLength)}{' '}
                    {t.units[currentCalibration.unit].short}
                  </span>
                </div>
                {pxPerDisplayUnit && (
                  <div className="flex items-center justify-between">
                    <span className="text-[#94A3B8]">{t.resultingRatioLabel}</span>
                    <span className="font-mono-tabular text-[#F1F5F9]" dir="ltr">
                      {t.scaleReadout(
                        t.units[displayUnit].short,
                        formatNumeric(pxPerDisplayUnit)
                      )}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-2 border-t border-[#243040] pt-3">
                <button
                  type="button"
                  onClick={() =>
                    onOpenCalModal({
                      p1: currentCalibration.p1,
                      p2: currentCalibration.p2,
                      isEditExisting: true,
                    })
                  }
                  className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#FFB300]/50 bg-[#FFB300]/15 px-3 py-1.5 text-xs font-semibold text-[#FFB300] transition-colors hover:bg-[#FFB300]/25 sm:min-h-0"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.editCalibration}</span>
                </button>

                {pageCount > 1 ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => onClearCalibration(false)}
                      className="flex min-h-[42px] items-center justify-center gap-1 rounded-lg bg-[#FB7185]/15 px-2 py-1.5 text-[11px] font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/25 sm:min-h-0"
                    >
                      <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{t.clearScaleCurrentPage}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onClearCalibration(true)}
                      className="flex min-h-[42px] items-center justify-center gap-1 rounded-lg bg-[#FB7185]/15 px-2 py-1.5 text-[11px] font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/25 sm:min-h-0"
                    >
                      <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                      <span>{t.clearScaleAllPages}</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onClearCalibration(false)}
                    className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-[#FB7185]/15 px-3 py-1.5 text-xs font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/25 sm:min-h-0"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.cancelScale} (Del)</span>
                  </button>
                )}
              </div>
            </aside>
          </>
        )}

      {/* Quick Commands & Shortcuts Popover */}
      {isCommandsOpen && (
        <>
          <div
            className="fixed inset-0 z-30 bg-black/45 sm:hidden"
            onClick={onCloseCommands}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label={t.commandsTitle}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed inset-x-0 bottom-0 z-40 max-h-[70dvh] overscroll-y-contain overflow-y-auto rounded-t-2xl border-t border-[#243040] bg-[#131A22] p-4 pb-safe shadow-2xl sm:absolute sm:inset-x-auto sm:bottom-auto sm:top-14 sm:end-3 sm:w-80 sm:rounded-xl sm:border sm:bg-[#131A22]/98 sm:backdrop-blur-sm sm:pb-4"
          >
            <div className="mb-2 flex justify-center sm:hidden" aria-hidden="true">
              <div className="h-1 w-10 rounded-full bg-[#334155]" />
            </div>
            <div className="mb-3 flex items-center justify-between border-b border-[#243040] pb-2">
              <div className="flex items-center gap-2">
                <HelpCircle className="h-4 w-4 text-[#00E5FF]" aria-hidden="true" />
                <h3 className="text-xs font-semibold text-[#F1F5F9]">{t.commandsTitle}</h3>
              </div>
              <button
                type="button"
                aria-label={t.cancel}
                onClick={onCloseCommands}
                className="flex min-h-[42px] min-w-[42px] items-center justify-center rounded p-1 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
              >
                <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <div className="font-semibold text-[#FFB300]">{t.cmdCancelScaleTitle}</div>
                <p className="mt-0.5 leading-relaxed text-[#94A3B8]">
                  {t.cmdCancelScaleDesc}
                </p>
              </div>
              <div>
                <div className="font-semibold text-[#00E5FF]">{t.cmdDeleteLineTitle}</div>
                <p className="mt-0.5 leading-relaxed text-[#94A3B8]">
                  {t.cmdDeleteLineDesc}
                </p>
              </div>
              <div>
                <div className="font-semibold text-[#FB7185]">{t.cmdCancelDrawTitle}</div>
                <p className="mt-0.5 leading-relaxed text-[#94A3B8]">
                  {t.cmdCancelDrawDesc}
                </p>
              </div>
              <div>
                <div className="font-semibold text-[#34D399]">{t.cmdUndoTitle}</div>
                <p className="mt-0.5 leading-relaxed text-[#94A3B8]">{t.cmdUndoDesc}</p>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Right-Click CAD Context Menu */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute z-40 min-w-[210px] rounded-xl border border-[#243040] bg-[#131A22]/98 p-1.5 shadow-2xl backdrop-blur-sm"
        >
          {contextMenu.mode === 'DRAWING' && (
            <>
              {draftPointsLength > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    onUndoDraftPoint();
                    onCloseContextMenu();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#F1F5F9] hover:bg-[#1B2430]"
                >
                  <Undo2 className="h-3.5 w-3.5 text-[#00E5FF]" />
                  <span>{t.contextUndoPoint}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onCancelDraft();
                  onCloseContextMenu();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#FB7185] hover:bg-[#FB7185]/15"
              >
                <X className="h-3.5 w-3.5" />
                <span>{t.contextCancelDraw}</span>
              </button>
            </>
          )}

          {contextMenu.mode === 'PENDING_SCALE' && (
            <button
              type="button"
              onClick={() => {
                onSetPendingQuickScale(null);
                onCloseContextMenu();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#FB7185] hover:bg-[#FB7185]/15"
            >
              <X className="h-3.5 w-3.5" />
              <span>{t.contextCancelScale}</span>
            </button>
          )}

          {contextMenu.mode === 'MEASUREMENT' && contextMenu.target && (
            <button
              type="button"
              onClick={() => {
                onDeleteById(contextMenu.target!.itemId);
                onCloseContextMenu();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#FB7185] hover:bg-[#FB7185]/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{t.contextDeleteLine}</span>
            </button>
          )}

          {contextMenu.mode === 'SCALE' && currentCalibration && (
            <>
              <button
                type="button"
                onClick={() => {
                  onOpenCalModal({
                    p1: currentCalibration.p1,
                    p2: currentCalibration.p2,
                    isEditExisting: true,
                  });
                  onCloseContextMenu();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#FFB300] hover:bg-[#1B2430]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{t.contextEditScale}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearCalibration(applyScaleToAllPages);
                  onCloseContextMenu();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#FB7185] hover:bg-[#FB7185]/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t.contextCancelScale}</span>
              </button>
            </>
          )}

          {contextMenu.mode === 'VECTOR' && contextMenu.vectorTarget && (
            <>
              <button
                type="button"
                data-testid="context-inspect-vector-btn"
                onClick={() => {
                  onInspectVectorTarget(contextMenu.vectorTarget!);
                  onCloseContextMenu();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#00E5FF] hover:bg-[#1B2430]"
              >
                <Info className="h-3.5 w-3.5" />
                <span>{t.shapeInfoTitle}</span>
              </button>
              {contextMenu.vectorTarget.points.length >= 1 && (
                <button
                  type="button"
                  data-testid="context-trace-path-btn"
                  onClick={() => {
                    const vt = contextMenu.vectorTarget!;
                    const mid =
                      vt.points.length >= 2
                        ? {
                            x: (vt.points[0].x + vt.points[1].x) * 0.5,
                            y: (vt.points[0].y + vt.points[1].y) * 0.5,
                          }
                        : vt.points[0];
                    onCloseContextMenu();
                    onRunAiTraceFromContext(mid);
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-semibold text-[#A78BFA] hover:bg-[#1B2430]"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  <span>{t.aiTracePathBtn}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const vt = contextMenu.vectorTarget!;
                  if (vt.points.length === 2) {
                    onCommitDistance(vt.points[0], vt.points[1]);
                  } else if (vt.closed && vt.points.length >= 3) {
                    onCommitArea(vt.points);
                  } else if (vt.points.length >= 2) {
                    onCommitPolylineDistance(vt.points);
                  }
                  onCloseContextMenu();
                }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#34D399] hover:bg-[#1B2430]"
              >
                <Ruler className="h-3.5 w-3.5" />
                <span>
                  {contextMenu.vectorTarget.closed
                    ? t.shapeActionArea
                    : t.shapeActionDistance}
                </span>
              </button>
              {contextMenu.vectorTarget.layerIndex !== undefined && (
                <button
                  type="button"
                  onClick={() => {
                    onIsolateLayer(contextMenu.vectorTarget!.layerIndex!);
                    onCloseContextMenu();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-xs font-medium text-[#FFB300] hover:bg-[#1B2430]"
                >
                  <Focus className="h-3.5 w-3.5" />
                  <span>{t.shapeIsolateLayer}</span>
                </button>
              )}
            </>
          )}
        </div>
      )}

      {/* Quick Inline Scale Bar anchored cleanly near gold line midpoint */}
      {pendingQuickScale && hasPage && (
        <QuickScaleBar
          language={language}
          pageCount={pageCount}
          applyToAllPages={applyScaleToAllPages}
          onToggleApplyToAll={onToggleApplyScaleToAll}
          p1={pendingQuickScale.p1}
          p2={pendingQuickScale.p2}
          pageWidthPx={renderedPageWidth}
          pageHeightPx={renderedPageHeight}
          anchorScreenX={
            ((pendingQuickScale.p1.x + pendingQuickScale.p2.x) / 2) *
              renderedPageWidth *
              liveTransform.zoom +
            liveTransform.panX
          }
          anchorScreenY={
            ((pendingQuickScale.p1.y + pendingQuickScale.p2.y) / 2) *
              renderedPageHeight *
              liveTransform.zoom +
            liveTransform.panY
          }
          viewportWidth={viewportWidth}
          viewportHeight={viewportHeight}
          pdfHint={closestPdfHint}
          lastLength={lastReferenceLength}
          lastUnit={lastReferenceUnit}
          defaultUnit={displayUnit}
          onQuickApply={(len, unit, applyAll) =>
            onApplyScaleValues(
              pendingQuickScale.p1,
              pendingQuickScale.p2,
              len,
              unit,
              applyAll
            )
          }
          onOpenCustom={() => {
            onOpenCalModal({
              p1: pendingQuickScale.p1,
              p2: pendingQuickScale.p2,
              isEditExisting: false,
            });
            onSetPendingQuickScale(null);
          }}
          onCancel={() => onSetPendingQuickScale(null)}
        />
      )}

      {/* Precision Magnifier Loupe */}
      <MagnifierLoupeHoverBridge
        cursorHoverStore={cursorHoverStore}
        visible={loupeVisible}
        sourceCanvas={renderedSourceCanvas}
        hdTile={primaryHdTile}
        normPoint={loupeNormPoint}
        snapInfo={loupeSnapInfo}
        language={language}
        accentColor={loupeAccent}
        screenX={loupeScreenX}
        screenY={loupeScreenY}
        viewportWidth={viewportWidth}
        docked={loupeDocked}
        interacting={loupeInteracting}
        isMobileProfile={isMobileProfile}
        zoom={liveTransform.zoom}
      />

      {/* Toast Feedback + Rapid Layer Action */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          data-testid="workspace-toast"
          onPointerDown={(e) => e.stopPropagation()}
          className="absolute top-16 left-1/2 z-30 flex max-w-[92vw] -translate-x-1/2 items-center gap-2 rounded-lg border border-[#34D399]/50 bg-[#131A22]/96 px-3.5 py-2 text-xs font-medium text-[#34D399] shadow-xl sm:top-14"
        >
          <span className="truncate">{toastMessage}</span>
          {toastAction && (
            <button
              type="button"
              data-testid="toast-all-on-layer-btn"
              onClick={() => onTriggerToastAction(toastAction.layerIndex)}
              className="shrink-0 rounded-md border border-[#00E5FF]/55 bg-[#00E5FF]/15 px-2 py-0.5 text-[11px] font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 whitespace-nowrap"
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}
    </>
  );
};

interface MagnifierLoupeHoverBridgeProps {
  cursorHoverStore?: CursorHoverStore;
  visible: boolean;
  sourceCanvas: HTMLCanvasElement | null;
  hdTile: HdViewportTile | null;
  normPoint: NormalizedPoint | null;
  snapInfo: SnapResult | null;
  language: AppLanguage;
  accentColor: string;
  screenX: number;
  screenY: number;
  viewportWidth: number;
  docked?: boolean;
  interacting: boolean;
  isMobileProfile: boolean;
  zoom?: number;
}

const MagnifierLoupeHoverBridge: React.FC<MagnifierLoupeHoverBridgeProps> = React.memo(
  ({
    cursorHoverStore,
    visible,
    sourceCanvas,
    hdTile,
    normPoint,
    snapInfo,
    language,
    accentColor,
    screenX,
    screenY,
    viewportWidth,
    docked,
    interacting,
    isMobileProfile,
    zoom,
  }) => {
    const storeLoupe = useCursorHoverSelector(cursorHoverStore, (s) =>
      visible
        ? {
            normPoint: s.loupeNormPoint,
            snapInfo: s.loupeSnapInfo,
            screenX: s.loupeScreenX,
            screenY: s.loupeScreenY,
          }
        : null
    );
    const activeNorm =
      cursorHoverStore && visible ? (storeLoupe?.normPoint ?? normPoint) : normPoint;
    const activeSnap =
      cursorHoverStore && visible ? (storeLoupe?.snapInfo ?? snapInfo) : snapInfo;
    const activeX =
      cursorHoverStore && visible && (storeLoupe?.screenX ?? 0) > 0
        ? storeLoupe!.screenX
        : screenX;
    const activeY =
      cursorHoverStore && visible && (storeLoupe?.screenY ?? 0) > 0
        ? storeLoupe!.screenY
        : screenY;

    return (
      <MagnifierLoupe
        visible={visible}
        sourceCanvas={sourceCanvas}
        hdTile={hdTile}
        normPoint={activeNorm}
        snapInfo={activeSnap}
        language={language}
        accentColor={accentColor}
        screenX={activeX}
        screenY={activeY}
        viewportWidth={viewportWidth}
        docked={docked}
        interacting={interacting}
        isMobileProfile={isMobileProfile}
        zoom={zoom}
      />
    );
  }
);

export const FloatingEditBarsOverlay = React.memo(FloatingEditBarsOverlayComponent);
