import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Layers,
  Lock,
  Magnet,
  ScanLine,
  SlidersHorizontal,
  Unlock,
  XCircle,
} from 'lucide-react';
import {
  AppLanguage,
  ClearanceAxisLock,
  ClearanceLaserMode,
  ClearancePickAnchorMode,
  ClearanceRulePreset,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  CLEARANCE_PRESET_LIMITS_MM,
  CLEARANCE_RULE_PRESETS,
  ClearanceProbeResult,
  DEFAULT_MIN_CLEARANCE_MM,
  LockedClearanceSource,
  evaluateClearanceStatus,
  getClearanceStatusStyle,
  getPresetMinClearanceMm,
  normalizeMinClearanceMm,
} from '../utils/clearanceMeasureEngine';
import {
  CursorHoverStore,
  useCursorHoverSelector,
} from '../features/canvasViewport/cursorHoverStore';

interface ClearanceHudBarProps {
  language: AppLanguage;
  mode: ClearanceLaserMode;
  crossDir: 'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W';
  activeRulePreset?: ClearanceRulePreset;
  minClearanceMm?: number;
  slabElevationMm?: number;
  probe: ClearanceProbeResult | null;
  cursorHoverStore?: CursorHoverStore;
  lockedSource: LockedClearanceSource | null;
  hasAuditableDucts?: boolean;
  onChangeMode: (next: ClearanceLaserMode) => void;
  axisLock?: ClearanceAxisLock;
  pickAnchorMode?: ClearancePickAnchorMode;
  snapToEdges?: boolean;
  onChangeAxisLock?: (next: ClearanceAxisLock) => void;
  onChangePickAnchorMode?: (next: ClearancePickAnchorMode) => void;
  onToggleSnapToEdges?: () => void;
  onChangeCrossDir: (dir: 'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W') => void;
  onChangeRulePreset?: (preset: ClearanceRulePreset) => void;
  onChangeMinClearanceMm?: (nextMm: number) => void;
  onChangeSlabElevationMm?: (nextMm: number | undefined) => void;
  onSaveAllSides?: () => void;
  onRunAutoAudit?: () => void;
  onUnlockSource: () => void;
}

interface ClearanceLiveReadoutProps {
  language: AppLanguage;
  mode: ClearanceLaserMode;
  safeLimitMm: number;
  probe: ClearanceProbeResult | null;
  cursorHoverStore?: CursorHoverStore;
  lockedSource: LockedClearanceSource | null;
}

const RULE_PRESET_ORDER: ClearanceRulePreset[] = [
  'WALL_DUCT',
  'DUCT_DUCT',
  'ACCESS_SIDE',
  'VERTICAL_Z',
  'CUSTOM',
];

const ClearanceLiveReadout: React.FC<ClearanceLiveReadoutProps> = React.memo(
  ({ language, mode, safeLimitMm, probe, cursorHoverStore, lockedSource }) => {
    const t = TRANSLATIONS[language];
    const storeProbe = useCursorHoverSelector(
      cursorHoverStore,
      (s) => s.clearanceProbe,
      Object.is
    );
    const activeProbe = cursorHoverStore ? (storeProbe ?? probe) : probe;
    const primary = activeProbe?.primarySpan ?? null;
    const crossing = activeProbe?.crossingCheck ?? null;

    const formattedSplit = primary?.formattedText
      ? (() => {
          const idx = primary.formattedText.lastIndexOf(' ');
          if (idx > 0) {
            return {
              num: primary.formattedText.slice(0, idx),
              unit: primary.formattedText.slice(idx + 1),
            };
          }
          return { num: primary.formattedText, unit: '' };
        })()
      : null;

    const effLimitMm = primary?.minClearanceMm
      ? normalizeMinClearanceMm(primary.minClearanceMm)
      : safeLimitMm;
    const isVertClash = Boolean(primary?.isVerticalClash || crossing?.isVerticalClash);
    const evalResult = primary
      ? evaluateClearanceStatus(primary.trueGapMm, effLimitMm, undefined, isVertClash)
      : null;
    const statusStyle = evalResult ? getClearanceStatusStyle(evalResult.status) : null;

    const statusLabelText =
      evalResult?.status === 'PASS'
        ? t.clearancePassLabel
        : evalResult?.status === 'WARN'
          ? t.clearanceWarnLabel
          : evalResult?.status === 'CLASH'
            ? isVertClash
              ? t.clearanceZClashLabel
              : t.clearanceClashLabel
            : null;

    const deltaLabel =
      evalResult?.status === 'CLASH' && evalResult.deficitMm !== undefined
        ? t.clearanceDeficitText(`${Math.round(evalResult.deficitMm)} mm`)
        : evalResult &&
            (evalResult.status === 'PASS' || evalResult.status === 'WARN') &&
            evalResult.marginMm !== undefined
          ? t.clearanceMarginText(`${Math.round(evalResult.marginMm)} mm`)
          : null;

    const vertMm = primary?.verticalGapMm ?? crossing?.verticalGapMm;

    const sourceSurfaceText = primary
      ? primary.sourceLabel || t.clearanceSurfaceNames[primary.sourceKind]
      : null;
    const targetSurfaceText = primary
      ? primary.targetLabel || t.clearanceSurfaceNames[primary.targetKind]
      : null;

    return (
      <div
        data-testid="clearance-live-readout"
        className={`max-w-full shrink-0 flex-wrap items-center gap-x-2 gap-y-1 sm:flex sm:border-s sm:border-[#243040] sm:ps-2.5 ${
          formattedSplit ? 'flex border-s border-[#243040] ps-2' : 'hidden'
        }`}
      >
        {formattedSplit ? (
          <>
            <div className="flex items-baseline font-mono tabular-nums" dir="ltr">
              <span
                data-testid="clearance-live-value"
                className={`text-sm font-semibold ${statusStyle ? statusStyle.text : 'text-[#00E5FF]'}`}
              >
                {formattedSplit.num}
              </span>
              {formattedSplit.unit && (
                <span className="ms-1 text-[10px] font-medium uppercase text-[#94A3B8]">
                  {formattedSplit.unit}
                </span>
              )}
              {primary?.orientation === 'PERP' && (
                <span
                  data-testid="clearance-perp-tag"
                  className="ms-1 text-[10px] font-bold text-[#38BDF8]"
                >
                  ⊥
                </span>
              )}
            </div>

            {statusLabelText && evalResult && statusStyle && evalResult.status !== 'UNRATED' && (
              <span
                data-testid="clearance-live-status-badge"
                className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-bold ${statusStyle.bg} ${statusStyle.border} ${statusStyle.text}`}
              >
                {evalResult.status === 'PASS' && (
                  <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                {evalResult.status === 'WARN' && (
                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                {evalResult.status === 'CLASH' && (
                  <XCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                )}
                <span>{statusLabelText}</span>
                {deltaLabel && (
                  <>
                    <span aria-hidden="true" className="opacity-70">
                      ·
                    </span>
                    <span dir="auto" className="font-mono-tabular opacity-90">
                      {deltaLabel}
                    </span>
                  </>
                )}
              </span>
            )}

            {vertMm !== undefined && (
              <span
                data-testid="clearance-live-z-readout"
                dir="ltr"
                className={`font-mono-tabular text-[10.5px] font-semibold ${
                  isVertClash ? 'text-[#FB7185]' : 'text-[#38BDF8]'
                }`}
              >
                Z {vertMm >= 0 ? `+${vertMm}` : vertMm}mm
              </span>
            )}

            {sourceSurfaceText && targetSurfaceText && (
              <div className="hidden items-center gap-1.5 text-[11px] text-[#94A3B8] 2xl:flex">
                <span
                  className={`max-w-[95px] truncate ${
                    primary?.sourceKind === 'DUCT_OUTER' ? 'text-[#34D399]' : ''
                  }`}
                >
                  {sourceSurfaceText}
                </span>
                <span aria-hidden="true">↔</span>
                <span
                  className={`max-w-[95px] truncate ${
                    primary?.targetKind === 'CAD_WALL' ? 'text-[#F59E0B]' : ''
                  }`}
                >
                  {targetSurfaceText}
                </span>
              </div>
            )}
          </>
        ) : (
          <span className="text-[11px] text-[#64748B]">
            {mode === 'PICK_SOURCE' && lockedSource
              ? t.clearancePickTargetHint
              : t.clearanceNoTargetHint}
          </span>
        )}
      </div>
    );
  }
);

const ClearanceHudBarInner: React.FC<ClearanceHudBarProps> = ({
  language,
  mode,
  crossDir,
  activeRulePreset = 'WALL_DUCT',
  minClearanceMm = DEFAULT_MIN_CLEARANCE_MM,
  slabElevationMm,
  probe,
  cursorHoverStore,
  lockedSource,
  hasAuditableDucts = false,
  onChangeMode,
  axisLock = 'AUTO',
  pickAnchorMode = 'POINT',
  snapToEdges = true,
  onChangeAxisLock,
  onChangePickAnchorMode,
  onToggleSnapToEdges,
  onChangeCrossDir,
  onChangeRulePreset,
  onChangeMinClearanceMm,
  onChangeSlabElevationMm,
  onSaveAllSides,
  onRunAutoAudit,
  onUnlockSource,
}) => {
  const t = TRANSLATIONS[language];
  const [limitMenuOpen, setLimitMenuOpen] = useState(false);
  const limitMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!limitMenuOpen) return;
    const onPointerDownDoc = (e: PointerEvent) => {
      if (limitMenuRef.current && !limitMenuRef.current.contains(e.target as Node)) {
        setLimitMenuOpen(false);
      }
    };
    const onKeyDownDoc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLimitMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDownDoc);
    window.addEventListener('keydown', onKeyDownDoc);
    return () => {
      document.removeEventListener('pointerdown', onPointerDownDoc);
      window.removeEventListener('keydown', onKeyDownDoc);
    };
  }, [limitMenuOpen]);

  const safeLimitMm =
    activeRulePreset !== 'CUSTOM'
      ? getPresetMinClearanceMm(activeRulePreset, minClearanceMm)
      : normalizeMinClearanceMm(minClearanceMm);

  const storeProbe = useCursorHoverSelector(
    cursorHoverStore,
    (s) => s.clearanceProbe,
    Object.is
  );
  const liveProbe = cursorHoverStore ? (storeProbe ?? probe) : probe;
  const crossArmCount = liveProbe?.crossSpans?.length ?? 0;

  return (
    <div
      data-testid="clearance-hud-bar"
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute top-2 inset-x-2 z-30 flex flex-wrap items-center justify-start gap-1 rounded-xl border border-[#243040] bg-[#131A22]/[0.98] px-1.5 py-1.5 text-xs shadow-2xl sm:top-3 sm:inset-x-auto sm:start-3 sm:max-w-[calc(100%-240px)] sm:flex-wrap sm:justify-start sm:gap-1.5 sm:bg-[#131A22]/96 sm:px-2.5 sm:backdrop-blur-sm 2xl:flex-nowrap"
    >
      {/* Mode Segmented Control */}
      <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
        {(
          [
            { id: 'AUTO_PAIR', label: t.clearanceModeAuto },
            { id: 'FOUR_WAY_CROSS', label: t.clearanceModeCross },
            { id: 'PICK_SOURCE', label: t.clearanceModePick },
          ] as const
        ).map((m) => (
          <button
            key={m.id}
            type="button"
            data-testid={`clearance-mode-${m.id.toLowerCase()}`}
            aria-pressed={mode === m.id}
            onClick={() => onChangeMode(m.id)}
            className={`min-h-[40px] rounded-md px-1.5 py-1 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 sm:min-h-[30px] sm:px-2.5 sm:text-[11px] ${
              mode === m.id
                ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                : 'text-[#94A3B8] hover:text-[#F1F5F9]'
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {/* Pick Anchor Mode (Point | Slide Edge) in PICK_SOURCE */}
      {mode === 'PICK_SOURCE' && onChangePickAnchorMode && (
        <div
          className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5"
          data-testid="clearance-pick-anchor-group"
        >
          {(['POINT', 'EDGE'] as const).map((am) => (
            <button
              key={am}
              type="button"
              data-testid={`clearance-pick-anchor-${am.toLowerCase()}`}
              aria-pressed={pickAnchorMode === am}
              onClick={() => onChangePickAnchorMode(am)}
              className={`min-h-[40px] rounded-md px-1.5 py-1 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 sm:min-h-[30px] sm:px-2 sm:text-[10.5px] ${
                pickAnchorMode === am
                  ? 'bg-[#1B2430] font-semibold text-[#00E5FF]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {am === 'POINT' ? t.clearanceAnchorPointBtn : t.clearanceAnchorEdgeBtn}
            </button>
          ))}
        </div>
      )}

      {/* Axis Lock (Auto / H / V) in AUTO_PAIR & PICK_SOURCE */}
      {(mode === 'AUTO_PAIR' || mode === 'PICK_SOURCE') && onChangeAxisLock && (
        <div
          className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5"
          data-testid="clearance-axis-lock-group"
        >
          {(['AUTO', 'H', 'V'] as const).map((ax) => (
            <button
              key={ax}
              type="button"
              data-testid={`clearance-axis-${ax.toLowerCase()}`}
              aria-pressed={axisLock === ax}
              onClick={() => onChangeAxisLock(ax)}
              className={`min-h-[40px] rounded-md px-1.5 py-1 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 sm:min-h-[30px] sm:px-2 sm:text-[10.5px] ${
                axisLock === ax
                  ? 'bg-[#1B2430] font-semibold text-[#34D399]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              {t.clearanceAxisLockLabels[ax]}
            </button>
          ))}
        </div>
      )}

      {onToggleSnapToEdges && (
        <button
          type="button"
          data-testid="clearance-snap-toggle-btn"
          aria-pressed={snapToEdges}
          onClick={onToggleSnapToEdges}
          className={`flex min-h-[40px] shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-semibold transition-colors whitespace-nowrap sm:min-h-[30px] sm:px-2 sm:text-[11px] ${
            snapToEdges
              ? 'border-[#00E5FF]/55 bg-[#00E5FF]/14 text-[#00E5FF] hover:bg-[#00E5FF]/22'
              : 'border-[#243040] bg-[#0B0F14] text-[#94A3B8] hover:border-[#34D399]/50 hover:text-[#34D399]'
          }`}
        >
          <Magnet className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{snapToEdges ? t.clearanceSnapBtn : t.clearanceSnapOffBtn}</span>
        </button>
      )}

      {/* Rule Preset, Custom Min Limit & Optional Slab EL Popover */}
      {(onChangeMinClearanceMm || onChangeRulePreset) && (
        <div ref={limitMenuRef} className="relative shrink-0">
          <button
            type="button"
            data-testid="clearance-limit-toggle-btn"
            aria-expanded={limitMenuOpen}
            onClick={() => setLimitMenuOpen((v) => !v)}
            className="flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[#243040] bg-[#0B0F14] px-2.5 py-1 text-[11px] font-semibold text-[#CBD5E1] transition-colors hover:border-[#00E5FF]/60 hover:text-[#00E5FF] whitespace-nowrap sm:min-h-[30px] sm:px-2"
          >
            <SlidersHorizontal className="h-3 w-3 shrink-0 text-[#00E5FF]" aria-hidden="true" />
            <span>{t.clearanceRuleShortNames[activeRulePreset]}</span>
            <span className="text-[#64748B]" aria-hidden="true">·</span>
            <span dir="ltr" className="font-mono-tabular font-bold text-[#00E5FF]">
              {safeLimitMm}mm
            </span>
          </button>

          {limitMenuOpen && (
            <div
              data-testid="clearance-limit-popover"
              className="fixed inset-x-3 z-40 mt-1.5 rounded-xl border border-[#243040] bg-[#131A22] p-2.5 shadow-2xl sm:absolute sm:inset-x-auto sm:start-0 sm:top-full sm:w-72"
            >
              {/* Rule Presets */}
              <div className="mb-2">
                <div className="mb-1 text-[10.5px] font-semibold uppercase tracking-wide text-[#94A3B8]">
                  {t.clearanceRulePresetLabel}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {RULE_PRESET_ORDER.map((presetId) => {
                    const isAct = activeRulePreset === presetId;
                    return (
                      <button
                        key={presetId}
                        type="button"
                        data-testid={`clearance-rule-preset-${presetId.toLowerCase()}`}
                        onClick={() => {
                          onChangeRulePreset?.(presetId);
                          if (presetId !== 'CUSTOM') {
                            onChangeMinClearanceMm?.(CLEARANCE_RULE_PRESETS[presetId].defaultMinMm);
                          }
                        }}
                        className={`min-h-[36px] rounded border px-2 py-1 text-start text-[10.5px] font-semibold transition-colors ${
                          isAct
                            ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                            : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#00E5FF]/50'
                        }`}
                      >
                        {t.clearanceRulePresetNames[presetId]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Numeric Min Clearance Limit */}
              {onChangeMinClearanceMm && (
                <>
                  <div className="mb-1.5 flex items-center justify-between border-t border-[#243040] pt-2 text-[11px]">
                    <span className="font-semibold text-[#F1F5F9]">
                      {t.minClearanceLabel} (mm)
                    </span>
                    <input
                      type="number"
                      inputMode="numeric"
                      min="10"
                      max="2000"
                      step="5"
                      data-testid="clearance-limit-input"
                      value={safeLimitMm}
                      onChange={(e) => {
                        const nextVal = Number(e.target.value);
                        if (Number.isFinite(nextVal) && nextVal > 0) {
                          onChangeRulePreset?.('CUSTOM');
                          onChangeMinClearanceMm(normalizeMinClearanceMm(nextVal));
                        }
                      }}
                      className="font-mono-tabular min-h-[34px] w-20 rounded border border-[#243040] bg-[#0B0F14] px-2 text-end text-xs font-bold text-[#00E5FF] outline-none focus:border-[#00E5FF]"
                    />
                  </div>
                  <div className="mb-2 grid grid-cols-4 gap-1" dir="ltr">
                    {CLEARANCE_PRESET_LIMITS_MM.map((preset) => {
                      const active = Math.abs(safeLimitMm - preset) < 0.5;
                      return (
                        <button
                          key={preset}
                          type="button"
                          data-testid={`clearance-limit-preset-${preset}`}
                          onClick={() => {
                            onChangeRulePreset?.('CUSTOM');
                            onChangeMinClearanceMm(preset);
                          }}
                          className={`font-mono-tabular min-h-[34px] rounded border text-[11px] font-bold transition-colors ${
                            active
                              ? 'border-[#00E5FF] bg-[#00E5FF] text-[#0B0F14]'
                              : 'border-[#243040] bg-[#0B0F14] text-[#CBD5E1] hover:border-[#00E5FF]/60'
                          }`}
                        >
                          {preset}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}

              {/* Optional Reference Slab / Soffit Elevation for 3D Vertical Clash Check */}
              {onChangeSlabElevationMm && (
                <div className="flex items-center justify-between border-t border-[#243040] pt-2 text-[11px]">
                  <span className="flex items-center gap-1 font-semibold text-[#94A3B8]">
                    <Layers className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                    <span>{t.clearanceSlabElLabel} (mm)</span>
                  </span>
                  <input
                    type="number"
                    inputMode="numeric"
                    step="50"
                    dir="ltr"
                    data-testid="clearance-slab-el-input"
                    value={slabElevationMm ?? ''}
                    placeholder={t.clearanceSlabElPlaceholder}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (!raw) {
                        onChangeSlabElevationMm(undefined);
                        return;
                      }
                      const num = Number(raw);
                      if (Number.isFinite(num)) {
                        onChangeSlabElevationMm(Math.round(num));
                      }
                    }}
                    className="font-mono-tabular min-h-[34px] w-24 rounded border border-[#243040] bg-[#0B0F14] px-2 text-end text-xs font-semibold text-[#38BDF8] placeholder-[#475569] outline-none focus:border-[#00E5FF]"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Optional 4-Way Axis Selector + Save All Sides */}
      {mode === 'FOUR_WAY_CROSS' && (
        <div className="flex shrink-0 items-center gap-1">
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5">
            {(['AUTO_SHORTEST', 'N', 'S', 'E', 'W'] as const).map((dir) => (
              <button
                key={dir}
                type="button"
                data-testid={`clearance-cross-dir-${dir.toLowerCase()}`}
                aria-pressed={crossDir === dir}
                onClick={() => onChangeCrossDir(dir)}
                className={`min-h-[44px] min-w-[36px] rounded px-1.5 py-0.5 font-mono text-[10.5px] tabular-nums transition-colors whitespace-nowrap sm:min-h-[28px] sm:min-w-0 ${
                  crossDir === dir
                    ? 'bg-[#1B2430] font-semibold text-[#34D399]'
                    : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                }`}
              >
                {t.clearanceAxisDirLabels[dir]}
              </button>
            ))}
          </div>

          {onSaveAllSides && crossArmCount >= 2 && (
            <button
              type="button"
              data-testid="clearance-save-all-btn"
              onClick={onSaveAllSides}
              className="min-h-[44px] rounded-lg border border-[#34D399]/55 bg-[#34D399]/15 px-2.5 py-1 text-[11px] font-bold text-[#34D399] transition-colors hover:bg-[#34D399]/25 whitespace-nowrap sm:min-h-[30px]"
            >
              {t.clearanceSaveAllBtn} ({crossArmCount})
            </button>
          )}
        </div>
      )}

      {/* Locked Reference Context for PICK_SOURCE */}
      {mode === 'PICK_SOURCE' && (
        <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
          {lockedSource ? (
            <>
              <Lock className="h-3.5 w-3.5 shrink-0 text-[#34D399]" aria-hidden="true" />
              <span className="max-w-[140px] truncate font-medium text-[#E2E8F0]">
                {lockedSource.label || t.clearanceSurfaceNames[lockedSource.kind]}
              </span>
              <button
                type="button"
                data-testid="clearance-unlock-btn"
                onClick={onUnlockSource}
                className="flex min-h-[44px] shrink-0 items-center gap-1 rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-0.5 text-[11px] font-medium text-[#94A3B8] transition-colors hover:border-[#00E5FF]/60 hover:text-[#F1F5F9] sm:min-h-[30px] sm:px-2 sm:text-[10.5px]"
              >
                <Unlock className="h-3 w-3" aria-hidden="true" />
                <span>{t.clearanceUnlockBtn}</span>
              </button>
            </>
          ) : (
            <span className="truncate text-[#94A3B8]">{t.clearancePickPrompt}</span>
          )}
        </div>
      )}

      {/* One-Click Auto-Audit Action */}
      {onRunAutoAudit && (
        <button
          type="button"
          data-testid="clearance-auto-audit-btn"
          onClick={onRunAutoAudit}
          title={hasAuditableDucts ? t.clearanceAutoAuditBtn : t.clearanceAuditEmptyNotice}
          className={`flex min-h-[44px] shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap sm:min-h-[30px] sm:px-2 ${
            hasAuditableDucts
              ? 'border-[#00E5FF]/55 bg-[#00E5FF]/14 text-[#00E5FF] hover:bg-[#00E5FF]/24'
              : 'border-[#243040] bg-[#0B0F14] text-[#64748B] hover:text-[#CBD5E1]'
          }`}
        >
          <ScanLine className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.clearanceAutoAuditBtn}</span>
        </button>
      )}

      {/* Live Calibrated Readout + Pass/Warn/Clash Verdict */}
      <ClearanceLiveReadout
        language={language}
        mode={mode}
        safeLimitMm={safeLimitMm}
        probe={probe}
        cursorHoverStore={cursorHoverStore}
        lockedSource={lockedSource}
      />
    </div>
  );
};

export const ClearanceHudBar = React.memo(ClearanceHudBarInner);
