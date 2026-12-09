import React, { useEffect, useMemo } from 'react';
import { Crosshair, RotateCcw, Wand2, X } from 'lucide-react';
import {
  AppLanguage,
  DuctEccentricSide,
  DuctElevationRef,
  DuctOffsetDirection,
  DuctReducerAlignment,
  DuctSectionSizingSegment,
  DuctSegmentCurve,
  DuctSegmentSpec,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatMmForUnit } from '../utils/ductSnapAndReducer';
import {
  formatDuctSizeTupleForUnit,
  resolveDuctSegmentDisplayNameAndInfo,
} from '../utils/hvacFittingAutoNameInfo';
import { useAndroidBackHandler } from '../hooks/useAndroidBackButton';
import { DimNumberInput, SmartDuctDraftMetaState } from './SmartDuctRunHud';

interface DuctSegmentQuickEditPopoverProps {
  language: AppLanguage;
  dimUnit: 'mm' | 'cm';
  segIdx: number;
  pointCount: number;
  spec?: DuctSegmentSpec;
  prevSpec?: DuctSegmentSpec;
  section?: DuctSectionSizingSegment;
  prevSection?: DuctSectionSizingSegment;
  curve?: DuctSegmentCurve;
  draftMeta: SmartDuctDraftMetaState;
  anchorClientPos: { x: number; y: number };
  viewportBounds: { width: number; height: number };
  isPickingLeader?: boolean;
  onUpdateSegmentSpec: (segIdx: number, patch: Partial<DuctSegmentSpec> | null) => void;
  onChangeSegmentKind: (segIdx: number, kind: 'STRAIGHT' | 'REDUCER' | 'OFFSET') => void;
  onPickLeaderTagForSegment: (segIdx: number) => void;
  onCadFillSegment?: (segIdx: number) => void;
  onClose: () => void;
}

export const DuctSegmentQuickEditPopover: React.FC<DuctSegmentQuickEditPopoverProps> = React.memo(({
  language,
  dimUnit,
  segIdx,
  pointCount,
  spec,
  prevSpec,
  section,
  prevSection,
  curve,
  draftMeta,
  anchorClientPos,
  viewportBounds,
  isPickingLeader = false,
  onUpdateSegmentSpec,
  onChangeSegmentKind,
  onPickLeaderTagForSegment,
  onCadFillSegment,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const isRtl = language === 'ar';

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const segDisplay = useMemo(
    () =>
      resolveDuctSegmentDisplayNameAndInfo({
        segmentIndex: segIdx,
        spec,
        section,
        prevSection,
        curve,
        language,
        dimUnit,
        fallbackSegmentPrefix: t.ductSegmentPrefix,
      }),
    [segIdx, spec, section, prevSection, curve, language, dimUnit, t.ductSegmentPrefix]
  );

  const segKind: 'STRAIGHT' | 'REDUCER' | 'OFFSET' =
    curve?.kind === 'REDUCER' || section?.isReducer
      ? 'REDUCER'
      : curve?.kind === 'OFFSET' || section?.isOffset
        ? 'OFFSET'
        : 'STRAIGHT';

  const effShape = spec?.shape ?? section?.shape ?? draftMeta.shape;
  const segIsRound = effShape === 'ROUND' || effShape === 'FLEX';
  const effElRef: DuctElevationRef =
    spec?.elevationRef ?? section?.elevationRef ?? draftMeta.elevationRef ?? 'CL';

  const reducerFromTuple = useMemo(() => {
    const upShape =
      section?.startShape ?? prevSection?.shape ?? prevSpec?.shape ?? draftMeta.shape;
    const upW =
      section?.startWidthMm ??
      prevSection?.widthMm ??
      prevSpec?.widthMm ??
      (Number(draftMeta.widthMm) > 0 ? Number(draftMeta.widthMm) : undefined);
    const upH =
      section?.startHeightMm ??
      prevSection?.heightMm ??
      prevSpec?.heightMm ??
      (Number(draftMeta.heightMm) > 0 ? Number(draftMeta.heightMm) : undefined);
    const upD =
      section?.startDiameterMm ??
      prevSection?.diameterMm ??
      prevSpec?.diameterMm ??
      (Number(draftMeta.diameterMm) > 0 ? Number(draftMeta.diameterMm) : undefined);
    return formatDuctSizeTupleForUnit(upShape, upW, upH, upD, dimUnit);
  }, [section, prevSection, prevSpec, draftMeta, dimUnit]);

  const reducerToTuple = useMemo(() => {
    const dnW =
      spec?.widthMm ??
      curve?.endWidthMm ??
      section?.widthMm ??
      (Number(draftMeta.widthMm) > 0 ? Number(draftMeta.widthMm) : undefined);
    const dnH =
      spec?.heightMm ??
      curve?.endHeightMm ??
      section?.heightMm ??
      (Number(draftMeta.heightMm) > 0 ? Number(draftMeta.heightMm) : undefined);
    const dnD =
      spec?.diameterMm ??
      curve?.endDiameterMm ??
      section?.diameterMm ??
      (Number(draftMeta.diameterMm) > 0 ? Number(draftMeta.diameterMm) : undefined);
    return formatDuctSizeTupleForUnit(effShape, dnW, dnH, dnD, dimUnit);
  }, [effShape, spec, curve, section, draftMeta, dimUnit]);

  const popPosition = useMemo(() => {
    const winW = viewportBounds.width > 0 ? viewportBounds.width : 1024;
    const winH = viewportBounds.height > 0 ? viewportBounds.height : 768;
    const popW = Math.min(324, Math.max(260, winW - 24));
    const estH = segKind === 'STRAIGHT' ? 305 : 410;
    const gap = 14;

    let left = anchorClientPos.x + gap;
    if (left + popW > winW - 12) {
      left = anchorClientPos.x - popW - gap;
    }
    left = Math.max(12, Math.min(winW - popW - 12, left));

    let top = anchorClientPos.y - Math.round(estH * 0.35);
    top = Math.max(12, Math.min(winH - estH - 12, top));

    return { left, top, width: popW };
  }, [anchorClientPos.x, anchorClientPos.y, viewportBounds.width, viewportBounds.height, segKind]);

  const isMobileSheet = viewportBounds.width > 0 && viewportBounds.width < 640;

  useAndroidBackHandler(isMobileSheet, onClose, 45);

  if (segIdx < 0 || segIdx + 1 >= pointCount) return null;

  return (
    <>
      {isMobileSheet && (
        <div
          className="fixed inset-0 z-35 bg-black/55"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <div
        role="dialog"
        aria-label={`P${segIdx + 1}–P${segIdx + 2} ${segDisplay.displayName}`}
        dir={isRtl ? 'rtl' : 'ltr'}
        data-testid={`duct-segment-quick-popover-${segIdx}`}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        style={
          isMobileSheet
            ? undefined
            : {
                left: `${Math.round(popPosition.left)}px`,
                top: `${Math.round(popPosition.top)}px`,
                width: `${Math.round(popPosition.width)}px`,
              }
        }
        className={
          isMobileSheet
            ? 'fixed inset-x-0 bottom-0 z-40 max-h-[82dvh] w-full overflow-y-auto overscroll-y-contain rounded-t-2xl border-t border-[#00E5FF]/55 bg-[#0B0F14] px-3.5 pt-2 pb-safe text-xs text-[#F1F5F9] shadow-2xl'
            : 'fixed z-40 max-h-[calc(100dvh-24px)] overflow-y-auto rounded-xl border border-[#00E5FF]/55 bg-[#0B0F14]/96 p-2.5 text-[11px] text-[#F1F5F9] shadow-2xl backdrop-blur-md'
        }
      >
        {isMobileSheet && (
          <div className="mb-2 flex justify-center" aria-hidden="true">
            <div className="h-1 w-10 rounded-full bg-[#334155]" />
          </div>
        )}
      {/* Header */}
      <div className="mb-2 flex items-start justify-between gap-2 border-b border-[#243040] pb-1.5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="font-mono-tabular shrink-0 text-[11px] font-bold text-[#F59E0B]">
              P{segIdx + 1}–P{segIdx + 2}
            </span>
            <span className="truncate text-[11.5px] font-semibold text-[#F1F5F9]">
              {segDisplay.displayName}
            </span>
            {segKind === 'REDUCER' && (
              <span className="font-mono-tabular shrink-0 text-[9.5px] font-bold text-[#38BDF8]">
                · RED
              </span>
            )}
            {segKind === 'OFFSET' && (
              <span className="font-mono-tabular shrink-0 text-[9.5px] font-bold text-[#A78BFA]">
                · OFF
              </span>
            )}
          </div>
          <div
            dir="ltr"
            className="font-mono-tabular mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[9.5px] text-[#94A3B8]"
          >
            <span className="text-[#CBD5E1]">
              {segKind === 'REDUCER'
                ? `${reducerFromTuple || '—'} → ${reducerToTuple || '—'}`
                : section?.sizeText ?? reducerToTuple ?? '—'}
            </span>
            {section && section.totalLengthMeters > 0 && (
              <span>· {section.totalLengthMeters.toFixed(2)}m</span>
            )}
            {section && section.surfaceAreaSqM > 0 && (
              <span className="text-[#38BDF8]">· {section.surfaceAreaSqM.toFixed(2)}m²</span>
            )}
            {section && section.gaugeLabel !== '—' && (
              <span className="text-[#34D399]">· {section.gaugeLabel}</span>
            )}
          </div>
        </div>
        <button
          type="button"
          data-testid="duct-quick-edit-close"
          aria-label={t.ductQuickEditCloseLabel}
          onClick={onClose}
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-[#243040] bg-[#131A22] text-[#94A3B8] hover:border-[#00E5FF] hover:text-[#F1F5F9] sm:h-7 sm:min-h-0 sm:w-7 sm:min-w-0 sm:rounded"
        >
          <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        </button>
      </div>

      <div className="space-y-2 sm:space-y-1.5">
        {/* Kind Switcher */}
        <div className="flex items-center gap-1.5">
          <span className="shrink-0 text-[10px] font-semibold text-[#94A3B8] sm:text-[9.5px]">
            {t.ductSegKindLabel}
          </span>
          <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#131A22] p-0.5 text-[11px] sm:text-[9.5px]">
            {(
              [
                { id: 'STRAIGHT', label: t.ductSegKindStraight, activeCls: 'bg-[#F59E0B] text-[#0B0F14]' },
                { id: 'REDUCER', label: t.ductSegKindReducer, activeCls: 'bg-[#38BDF8] text-[#0B0F14]' },
                { id: 'OFFSET', label: t.ductSegKindOffset, activeCls: 'bg-[#A78BFA] text-[#0B0F14]' },
              ] as const
            ).map((kd) => (
              <button
                key={kd.id}
                type="button"
                data-testid={`duct-quick-kind-${kd.id.toLowerCase()}`}
                aria-pressed={segKind === kd.id}
                onClick={() => onChangeSegmentKind(segIdx, kd.id)}
                className={`min-h-[40px] rounded px-1 py-0.5 font-semibold whitespace-nowrap transition-colors sm:min-h-0 ${
                  segKind === kd.id ? kd.activeCls : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {kd.label}
              </button>
            ))}
          </div>
        </div>

        {/* Segment Name + Shape */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 sm:gap-1.5">
          <label className="block">
            <span className="mb-0.5 block text-[10px] text-[#94A3B8] sm:text-[9.5px]">
              {t.ductSegNameLabel}
            </span>
            <input
              type="text"
              data-testid="duct-quick-name-input"
              value={spec?.name ?? ''}
              placeholder={segDisplay.autoName || t.ductSegNamePlaceholder}
              onChange={(e) =>
                onUpdateSegmentSpec(segIdx, {
                  name: e.target.value || undefined,
                  source: 'MANUAL',
                })
              }
              className="min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
            />
          </label>
          <div className="block">
            <span className="mb-0.5 block text-[10px] text-[#94A3B8] sm:text-[9.5px]">
              {t.ductLineSizeLabel}
            </span>
            <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#131A22] p-0.5 text-[11px] sm:text-[10px]">
              {(
                [
                  { id: 'RECTANGULAR', label: t.ductShapeRect },
                  { id: 'ROUND', label: t.ductShapeRound },
                  { id: 'FLEX', label: t.ductShapeFlex },
                ] as const
              ).map((sh) => (
                <button
                  key={sh.id}
                  type="button"
                  data-testid={`duct-quick-shape-${sh.id.toLowerCase()}`}
                  aria-pressed={effShape === sh.id}
                  onClick={() =>
                    onUpdateSegmentSpec(segIdx, {
                      shape: sh.id,
                      source: 'MANUAL',
                    })
                  }
                  className={`min-h-[40px] flex-1 rounded px-1 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                    effShape === sh.id
                      ? 'bg-[#1B2430] text-[#00E5FF]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {sh.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Dimensions + Elevation + CFM */}
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
          {segIsRound ? (
            <label className="col-span-2 block">
              <span className="mb-0.5 block text-[10px] text-[#94A3B8] sm:text-[9.5px]">
                {t.ductDiameterUnitLabel(dimUnit)}
              </span>
              <DimNumberInput
                dimUnit={dimUnit}
                testId="duct-quick-dia-input"
                valueMm={spec?.diameterMm ?? section?.diameterMm}
                placeholderMm={draftMeta.diameterMm || '250'}
                onChangeMm={(_, mmNum) =>
                  onUpdateSegmentSpec(segIdx, {
                    shape: effShape,
                    diameterMm: mmNum,
                    source: 'MANUAL',
                  })
                }
                className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
              />
            </label>
          ) : (
            <>
              <label className="block">
                <span className="mb-0.5 block text-[10px] text-[#94A3B8] sm:text-[9.5px]">
                  {t.ductWidthUnitLabel(dimUnit)}
                </span>
                <DimNumberInput
                  dimUnit={dimUnit}
                  testId="duct-quick-width-input"
                  valueMm={spec?.widthMm ?? section?.widthMm}
                  placeholderMm={draftMeta.widthMm || '600'}
                  onChangeMm={(_, mmNum) =>
                    onUpdateSegmentSpec(segIdx, {
                      shape: 'RECTANGULAR',
                      widthMm: mmNum,
                      source: 'MANUAL',
                    })
                  }
                  className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                />
              </label>
              <label className="block">
                <span className="mb-0.5 block text-[10px] text-[#94A3B8] sm:text-[9.5px]">
                  {t.ductHeightUnitLabel(dimUnit)}
                </span>
                <DimNumberInput
                  dimUnit={dimUnit}
                  testId="duct-quick-height-input"
                  valueMm={spec?.heightMm ?? section?.heightMm}
                  placeholderMm={draftMeta.heightMm || '400'}
                  onChangeMm={(_, mmNum) =>
                    onUpdateSegmentSpec(segIdx, {
                      shape: 'RECTANGULAR',
                      heightMm: mmNum,
                      source: 'MANUAL',
                    })
                  }
                  className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
                />
              </label>
            </>
          )}

          <label className="block">
            <span className="mb-0.5 block text-[10px] text-[#38BDF8] sm:text-[9.5px]">
              {t.ductElevationUnitLabel(dimUnit)}
            </span>
            <DimNumberInput
              dimUnit={dimUnit}
              allowNegative
              testId="duct-quick-elevation-input"
              valueMm={spec?.elevationMm ?? section?.elevationMm}
              placeholderMm={draftMeta.elevationMm || '3200'}
              onChangeMm={(_, mmNum) =>
                onUpdateSegmentSpec(segIdx, {
                  elevationMm: mmNum,
                  elevationRef: effElRef,
                  source: 'MANUAL',
                })
              }
              className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#38BDF8] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
            />
          </label>

          <label className="block">
            <span className="mb-0.5 block text-[10px] text-[#A78BFA] sm:text-[9.5px]">
              {t.ductCfmLabel}
            </span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step={50}
              data-testid="duct-quick-cfm-input"
              value={spec?.cfm ?? ''}
              placeholder={draftMeta.cfm || '1200'}
              onChange={(e) =>
                onUpdateSegmentSpec(segIdx, {
                  cfm: e.target.value ? Number(e.target.value) : undefined,
                  source: 'MANUAL',
                })
              }
              className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#A78BFA] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
            />
          </label>
        </div>

        {/* Elevation Ref + Triad */}
        <div className="flex flex-wrap items-center justify-between gap-1 rounded border border-[#243040] bg-[#131A22]/85 px-1.5 py-1 text-[10px] sm:text-[9.5px]">
          <div className="flex items-center gap-1">
            <span className="text-[#94A3B8]">{t.ductElRefLabel}</span>
            {(['CL', 'BOP', 'TOP'] as const).map((rf) => (
              <button
                key={rf}
                type="button"
                aria-pressed={effElRef === rf}
                onClick={() =>
                  onUpdateSegmentSpec(segIdx, {
                    elevationRef: rf,
                    source: 'MANUAL',
                  })
                }
                className={`min-h-[34px] rounded px-2 py-0.5 font-bold transition-colors sm:min-h-0 sm:px-1.5 ${
                  effElRef === rf
                    ? 'bg-[#38BDF8] text-[#0B0F14]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {rf === 'CL' ? t.ductElRefCl : rf === 'BOP' ? t.ductElRefBop : t.ductElRefTop}
              </button>
            ))}
          </div>
          {section?.bopMm !== undefined && section?.clMm !== undefined && section?.topMm !== undefined && (
            <span dir="ltr" className="font-mono-tabular font-semibold text-[#7DD3FC]">
              BOP {formatMmForUnit(section.bopMm, dimUnit)} · CL {formatMmForUnit(section.clMm, dimUnit)}
            </span>
          )}
        </div>

        {/* Quick Reducer Alignment */}
        {segKind === 'REDUCER' && (() => {
          const segAlign: DuctReducerAlignment =
            spec?.reducerAlignment ?? curve?.reducerAlignment ?? section?.reducerAlignment ?? 'MIDDLE';
          const segSide: DuctEccentricSide =
            spec?.eccentricSide ?? curve?.eccentricSide ?? section?.eccentricSide ?? 'CENTER';
          return (
            <div className="space-y-1 rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 p-1.5 text-[9.5px]">
              {(reducerFromTuple || reducerToTuple) && (
                <div
                  dir="ltr"
                  data-testid={`duct-quick-reducer-faces-${segIdx}`}
                  className="font-mono-tabular flex flex-wrap items-center justify-between gap-1 rounded bg-[#0B0F14]/85 px-1.5 py-1 text-[10px] font-semibold"
                >
                  <span className="text-[#94A3B8]">
                    P{segIdx + 1} In:{' '}
                    <b className="text-[#E2E8F0]">{reducerFromTuple || '—'}</b>
                    {segIdx > 0 ? ` (P${segIdx}–P${segIdx + 1})` : ''}
                  </span>
                  <span className="text-[#38BDF8]">
                    → P{segIdx + 2} Out:{' '}
                    <b className="text-[#7DD3FC]">{reducerToTuple || '—'}</b>
                  </span>
                </div>
              )}
              <div className="grid grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                {(
                  [
                    { id: 'MIDDLE', label: t.ductAlignMiddle },
                    { id: 'FLAT_TOP', label: t.ductAlignFlatTop },
                    { id: 'FLAT_BOTTOM', label: t.ductAlignFlatBottom },
                  ] as const
                ).map((al) => (
                  <button
                    key={al.id}
                    type="button"
                    data-testid={`duct-quick-align-${al.id.toLowerCase()}`}
                    aria-pressed={segAlign === al.id}
                    onClick={() =>
                      onUpdateSegmentSpec(segIdx, {
                        reducerAlignment: al.id,
                        source: 'MANUAL',
                      })
                    }
                    className={`min-h-[38px] rounded px-1 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                      segAlign === al.id
                        ? 'bg-[#38BDF8] text-[#0B0F14]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {al.label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                {(
                  [
                    { id: 'CENTER', label: t.ductSideCenter },
                    { id: 'LEFT', label: t.ductSideLeft },
                    { id: 'RIGHT', label: t.ductSideRight },
                  ] as const
                ).map((sd) => (
                  <button
                    key={sd.id}
                    type="button"
                    data-testid={`duct-quick-side-${sd.id.toLowerCase()}`}
                    aria-pressed={segSide === sd.id}
                    onClick={() =>
                      onUpdateSegmentSpec(segIdx, {
                        eccentricSide: sd.id,
                        source: 'MANUAL',
                      })
                    }
                    className={`min-h-[38px] rounded px-1 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                      segSide === sd.id
                        ? 'bg-[#1B2430] text-[#38BDF8]'
                        : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                    }`}
                  >
                    {sd.label}
                  </button>
                ))}
              </div>
            </div>
          );
        })()}

        {/* Quick Offset Controls */}
        {segKind === 'OFFSET' && (() => {
          const offDir: DuctOffsetDirection =
            spec?.offsetDirection ?? curve?.offsetDirection ?? section?.offsetDirection ?? 'DROP';
          const offDepth =
            spec?.offsetDepthMm ?? curve?.offsetDepthMm ?? section?.offsetDepthMm;
          const offAngle =
            spec?.offsetElbowAngleDeg ?? curve?.offsetElbowAngleDeg ?? section?.offsetElbowAngleDeg ?? 45;
          return (
            <div className="space-y-1 rounded border border-[#A78BFA]/45 bg-[#A78BFA]/10 p-1.5 text-[10px] sm:text-[9.5px]">
              <div className="flex items-center gap-1">
                <div className="grid flex-1 grid-cols-3 gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                  {(
                    [
                      { id: 'DROP', label: t.ductOffsetDropLabel },
                      { id: 'RISE', label: t.ductOffsetRiseLabel },
                      { id: 'LATERAL', label: t.ductOffsetLateralLabel },
                    ] as const
                  ).map((od) => (
                    <button
                      key={od.id}
                      type="button"
                      aria-pressed={offDir === od.id}
                      onClick={() =>
                        onUpdateSegmentSpec(segIdx, {
                          offsetDirection: od.id,
                          source: 'MANUAL',
                        })
                      }
                      className={`min-h-[36px] rounded px-1 py-0.5 font-semibold transition-colors sm:min-h-0 ${
                        offDir === od.id
                          ? 'bg-[#A78BFA] text-[#0B0F14]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {od.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-0.5 rounded border border-[#243040] bg-[#0B0F14] p-0.5">
                  {([30, 45, 60, 90] as const).map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      data-testid={`duct-quick-offset-angle-${deg}`}
                      aria-pressed={Math.round(offAngle) === deg}
                      onClick={() =>
                        onUpdateSegmentSpec(segIdx, {
                          offsetElbowAngleDeg: deg,
                          source: 'MANUAL',
                        })
                      }
                      className={`font-mono-tabular min-h-[36px] rounded px-1.5 py-0.5 font-bold transition-colors sm:min-h-0 sm:px-1 ${
                        Math.round(offAngle) === deg
                          ? 'bg-[#A78BFA] text-[#0B0F14]'
                          : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </div>
              <DimNumberInput
                dimUnit={dimUnit}
                testId="duct-quick-offset-depth"
                valueMm={offDepth}
                placeholderMm="100"
                onChangeMm={(_, mmNum) =>
                  onUpdateSegmentSpec(segIdx, {
                    offsetDepthMm: mmNum,
                    offsetDirection: offDir,
                    offsetElbowAngleDeg: offAngle,
                    source: 'MANUAL',
                  })
                }
                className="font-mono-tabular min-h-[40px] w-full rounded border border-[#243040] bg-[#0B0F14] px-2 py-1 text-sm text-[#F1F5F9] outline-none focus:border-[#A78BFA] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
              />
            </div>
          );
        })()}

        {/* Segment Info / Notes */}
        <input
          type="text"
          data-testid="duct-quick-info-input"
          value={spec?.info ?? ''}
          placeholder={segDisplay.autoInfo || t.ductSegInfoPlaceholder}
          onChange={(e) =>
            onUpdateSegmentSpec(segIdx, {
              info: e.target.value || undefined,
              source: 'MANUAL',
            })
          }
          className="min-h-[40px] w-full rounded border border-[#243040] bg-[#131A22] px-2 py-1 text-sm text-[#F59E0B] placeholder-[#64748B] outline-none focus:border-[#00E5FF] sm:min-h-0 sm:px-1.5 sm:py-0.5 sm:text-[11px]"
        />

        {/* Quick Actions Footer */}
        <div className="flex items-center gap-1.5 pt-1 sm:gap-1 sm:pt-0.5">
          <button
            type="button"
            data-testid="duct-quick-pick-leader-btn"
            onClick={() => onPickLeaderTagForSegment(segIdx)}
            className={`flex min-h-[40px] flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-xs font-semibold transition-colors sm:min-h-0 sm:rounded sm:px-1.5 sm:py-0.5 sm:text-[10px] ${
              isPickingLeader
                ? 'border-[#00E5FF] bg-[#00E5FF] text-[#0B0F14]'
                : 'border-[#00E5FF]/50 bg-[#00E5FF]/12 text-[#00E5FF] hover:bg-[#00E5FF]/22'
            }`}
          >
            <Crosshair className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
            <span>{t.ductPickLeaderShortBtn}</span>
          </button>

          {onCadFillSegment && (
            <button
              type="button"
              data-testid="duct-quick-cad-fill-btn"
              onClick={() => onCadFillSegment(segIdx)}
              className="flex min-h-[40px] items-center justify-center gap-1 rounded-lg border border-[#34D399]/55 bg-[#34D399]/12 px-2.5 py-1 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/22 sm:min-h-0 sm:rounded sm:px-2 sm:py-0.5 sm:text-[10px]"
            >
              <Wand2 className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
              <span>{t.ductSegCadFillBtn}</span>
            </button>
          )}

          {section?.hasOverride && (
            <button
              type="button"
              data-testid="duct-quick-reset-btn"
              title={t.ductSegResetBtn}
              aria-label={t.ductSegResetBtn}
              onClick={() => onUpdateSegmentSpec(segIdx, null)}
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-[#243040] bg-[#131A22] px-2 py-1 text-[#94A3B8] hover:border-[#FB7185] hover:text-[#FB7185] sm:min-h-0 sm:min-w-0 sm:rounded sm:px-1.5 sm:py-0.5"
            >
              <RotateCcw className="h-3.5 w-3.5 sm:h-3 sm:w-3" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            data-testid="duct-quick-done-btn"
            onClick={onClose}
            className="min-h-[40px] rounded-lg border border-[#243040] bg-[#1B2430] px-3 py-1 text-xs font-semibold text-[#F1F5F9] hover:border-[#00E5FF] sm:min-h-0 sm:rounded sm:px-2.5 sm:py-0.5 sm:text-[10px]"
          >
            {t.ductQuickEditDoneBtn}
          </button>
        </div>
      </div>
    </div>
    </>
  );
});
DuctSegmentQuickEditPopover.displayName = 'DuctSegmentQuickEditPopover';
