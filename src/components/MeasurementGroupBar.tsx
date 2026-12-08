import React, { useEffect, useRef, useState } from 'react';
import { FolderPlus, Layers, RotateCcw, ScanText, Wind, X } from 'lucide-react';
import { AppLanguage, MeasurementGroupSession } from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { DuctDimUnit, formatDuctSizeTupleForUnit } from '../utils/hvacFittingAutoNameInfo';
import {
  formatCarriedSpecSummary,
  formatReducerAlignmentShortTag,
} from '../utils/measurementGroupEngine';
import { formatMmForUnit } from '../utils/ductSnapAndReducer';

export interface ExistingGroupSummary {
  groupId: string;
  groupName: string;
  itemCount: number;
}

interface MeasurementGroupBarProps {
  language: AppLanguage;
  dimUnit: DuctDimUnit;
  activeGroup: MeasurementGroupSession | null;
  existingGroups: ExistingGroupSummary[];
  isDraftReadActive: boolean;
  onStartNewGroup: (groupName: string) => void;
  onResumeGroup: (groupId: string) => void;
  onEndGroup: () => void;
  onClearCarriedSpec: () => void;
  onToggleDraftReadInfo: () => void;
  eligibleConvertCount?: number;
  onConvertGroupToDuct?: () => void;
}

export const MeasurementGroupBar: React.FC<MeasurementGroupBarProps> = ({
  language,
  dimUnit,
  activeGroup,
  existingGroups,
  isDraftReadActive,
  onStartNewGroup,
  onResumeGroup,
  onEndGroup,
  onClearCarriedSpec,
  onToggleDraftReadInfo,
  eligibleConvertCount = 0,
  onConvertGroupToDuct,
}) => {
  const t = TRANSLATIONS[language];
  const ar = language === 'ar';
  const [isCreating, setIsCreating] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [showResumeMenu, setShowResumeMenu] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isCreating) {
      inputRef.current?.focus();
    }
  }, [isCreating]);

  const handleSubmitNew = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = draftName.trim();
    if (!cleaned) return;
    onStartNewGroup(cleaned);
    setDraftName('');
    setIsCreating(false);
    setShowResumeMenu(false);
  };

  if (isCreating) {
    return (
      <form
        onSubmit={handleSubmitNew}
        className="pointer-events-auto flex max-w-[95vw] items-center gap-1.5 rounded-lg border border-[#38BDF8]/40 bg-[#131A22] px-2 py-1 shadow-lg"
        dir={ar ? 'rtl' : 'ltr'}
      >
        <FolderPlus className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
        <input
          ref={inputRef}
          type="text"
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setIsCreating(false);
              setDraftName('');
            }
          }}
          placeholder={t.groupBarPlaceholder}
          className="w-44 sm:w-56 bg-[#0B0F14] text-xs font-medium text-[#E6EDF5] placeholder:text-[#64748B] rounded border border-[#243040] px-2 py-1 focus:outline-none focus:border-[#38BDF8]"
        />
        <button
          type="submit"
          disabled={!draftName.trim()}
          className="shrink-0 whitespace-nowrap rounded bg-[#38BDF8] px-2.5 py-1 text-[11px] font-semibold text-[#0B0F14] transition-colors hover:bg-[#60CCF9] disabled:opacity-40"
        >
          {t.groupBarStartBtn}
        </button>
        <button
          type="button"
          onClick={() => {
            setIsCreating(false);
            setDraftName('');
          }}
          className="shrink-0 rounded p-1 text-[#94A3B8] hover:bg-[#1C2632] hover:text-white"
          title={t.cancel}
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </form>
    );
  }

  if (!activeGroup) {
    return (
      <div
        className="pointer-events-auto relative flex max-w-[95vw] items-center gap-1 rounded-lg border border-[#243040] bg-[#131A22] px-1.5 py-1 shadow-lg"
        dir={ar ? 'rtl' : 'ltr'}
      >
        <button
          type="button"
          onClick={() => {
            setShowResumeMenu(false);
            setIsCreating(true);
          }}
          className="flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium text-[#CBD5E1] transition-colors hover:bg-[#1C2632] hover:text-[#38BDF8]"
        >
          <FolderPlus className="h-3.5 w-3.5 text-[#38BDF8]" />
          <span>{t.groupBarNewGroupBtn}</span>
        </button>

        {existingGroups.length > 0 && (
          <>
            <div className="h-3.5 w-px bg-[#243040]" />
            <button
              type="button"
              onClick={() => setShowResumeMenu((v) => !v)}
              className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 py-1 text-[11px] font-medium text-[#94A3B8] transition-colors hover:bg-[#1C2632] hover:text-white"
            >
              <Layers className="h-3 w-3 text-[#00E5FF]" />
              <span>{t.groupBarResumeLabel}</span>
              <span className="font-mono text-[10px] tabular-nums text-[#64748B]">
                ({existingGroups.length})
              </span>
            </button>
          </>
        )}

        {showResumeMenu && existingGroups.length > 0 && (
          <div className="absolute top-full left-0 right-0 mt-1 min-w-[200px] rounded-lg border border-[#243040] bg-[#131A22] py-1 shadow-xl z-50">
            {existingGroups.map((g) => (
              <button
                key={g.groupId}
                type="button"
                onClick={() => {
                  setShowResumeMenu(false);
                  onResumeGroup(g.groupId);
                }}
                className="flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-xs text-[#E6EDF5] hover:bg-[#1C2632]"
              >
                <span className="truncate font-medium">{g.groupName}</span>
                <span className="font-mono text-[10px] tabular-nums text-[#94A3B8]">
                  {g.itemCount}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const carriedSummary = formatCarriedSpecSummary(activeGroup.carriedSpec, language, dimUnit);
  const pending = activeGroup.pendingTransition;
  const unitTag = ar ? (dimUnit === 'cm' ? 'سم' : 'مم') : dimUnit;

  let pendingText = '';
  if (pending?.isReducer) {
    const fromSz = formatDuctSizeTupleForUnit(
      pending.fromSpec.shape,
      pending.fromSpec.widthMm,
      pending.fromSpec.heightMm,
      pending.fromSpec.diameterMm,
      dimUnit
    );
    const toSz = formatDuctSizeTupleForUnit(
      pending.toSpec.shape,
      pending.toSpec.widthMm,
      pending.toSpec.heightMm,
      pending.toSpec.diameterMm,
      dimUnit
    );
    const alignTag = formatReducerAlignmentShortTag(pending.reducerAlignment, language);
    pendingText = `${ar ? 'نقّاص' : 'Reducer'} ${fromSz} → ${toSz} ${unitTag} · ${alignTag}`;
  } else if (pending?.isOffset && pending.offsetDepthMm) {
    const dirTxt =
      pending.offsetDirection === 'RISE'
        ? ar
          ? 'أوفست صعود'
          : 'Offset Up'
        : ar
          ? 'أوفست نزول'
          : 'Offset Down';
    pendingText = `${dirTxt} ${formatMmForUnit(pending.offsetDepthMm, dimUnit)}${unitTag}`;
  }

  return (
    <div
      className="pointer-events-auto flex max-w-[96vw] flex-wrap sm:flex-nowrap items-center gap-1.5 rounded-lg border border-[#38BDF8]/35 bg-[#131A22] px-2.5 py-1 shadow-lg"
      dir={ar ? 'rtl' : 'ltr'}
    >
      <div className="flex shrink-0 items-center gap-1.5">
        <Layers className="h-3.5 w-3.5 shrink-0 text-[#38BDF8]" />
        <span className="max-w-[140px] truncate text-xs font-semibold text-[#F8FAFC]">
          {activeGroup.groupName}
        </span>
        <span className="font-mono text-[10px] font-semibold tabular-nums text-[#38BDF8]" dir="ltr">
          #{activeGroup.seqCounter}
        </span>
      </div>

      <div className="hidden sm:block h-3.5 w-px bg-[#243040]" />

      <div className="flex min-w-0 items-center gap-1.5 text-[11px]">
        {pendingText ? (
          <span className="truncate font-medium text-[#FBBF24]" dir="ltr">
            {pendingText} · {t.groupBarNextLineTag}
          </span>
        ) : carriedSummary ? (
          <span className="truncate font-mono text-[11px] tabular-nums text-[#CBD5E1]" dir="ltr">
            {carriedSummary}
          </span>
        ) : (
          <span className="truncate text-[#64748B]">{t.groupBarNoSpecHint}</span>
        )}
      </div>

      <div className="hidden sm:block h-3.5 w-px bg-[#243040]" />

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onToggleDraftReadInfo}
          className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
            isDraftReadActive
              ? 'bg-[#22D3EE] text-[#0B0F14]'
              : 'text-[#67E8F9] hover:bg-[#1C2632]'
          }`}
          title={t.groupBarReadInfoBtn}
        >
          <ScanText className="h-3 w-3" />
          <span>{t.groupBarReadInfoBtn}</span>
        </button>

        {eligibleConvertCount > 0 && onConvertGroupToDuct && (
          <button
            type="button"
            data-testid="group-bar-convert-to-duct-btn"
            onClick={onConvertGroupToDuct}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-[#F59E0B]/55 bg-[#F59E0B]/15 px-2 py-0.5 text-[11px] font-semibold text-[#F59E0B] transition-colors hover:bg-[#F59E0B]/28"
          >
            <Wind className="h-3 w-3" aria-hidden="true" />
            <span>{`${t.convertGroupToDuctBtn} (${eligibleConvertCount})`}</span>
          </button>
        )}

        {(carriedSummary || pendingText) && (
          <button
            type="button"
            onClick={onClearCarriedSpec}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium text-[#94A3B8] hover:bg-[#1C2632] hover:text-white"
            title={t.groupBarClearSpecBtn}
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden md:inline">{t.groupBarClearSpecBtn}</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setIsCreating(true)}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium text-[#CBD5E1] hover:bg-[#1C2632] hover:text-[#38BDF8]"
          title={t.groupBarNewGroupBtn}
        >
          <FolderPlus className="h-3 w-3" />
          <span className="hidden lg:inline">{t.groupBarNewGroupBtn}</span>
        </button>

        <button
          type="button"
          onClick={onEndGroup}
          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium text-[#94A3B8] hover:bg-[#1C2632] hover:text-[#FB7185]"
          title={t.groupBarEndBtn}
        >
          <X className="h-3 w-3" />
          <span className="hidden sm:inline">{t.groupBarEndBtn}</span>
        </button>
      </div>
    </div>
  );
};
