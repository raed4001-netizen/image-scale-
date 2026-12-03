import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Download,
  GitBranch,
  Hammer,
  Pencil,
  Share2,
  Wind,
} from 'lucide-react';
import {
  AppLanguage,
  DuctBranchTreeNode,
  DuctConnectorStyle,
  DuctGaugeGuidelineConfig,
  MeasurementItem,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { buildDuctBranchTree } from '../utils/hvacBranchTreeEngine';
import {
  buildFabricationCutListCsv,
  buildHvacFabricationCutList,
  formatFabricationCutListText,
} from '../utils/hvacCutListEngine';
import { canUseWebShare, shareOrDownloadFile, triggerBlobDownload } from '../utils/exportEngine';
import { DuctDimUnit } from '../utils/hvacFittingAutoNameInfo';
import {
  DuctMainLineExpandedEditor,
  DuctMeasurementUpdatePayload,
} from './DuctMainLineExpandedEditor';

interface DuctFabricationTabProps {
  language: AppLanguage;
  projectTitle: string;
  drawnDuctMeasurements: MeasurementItem[];
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  dimUnit?: DuctDimUnit;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
  onSelectMeasurement?: (item: MeasurementItem) => void;
  onUpdateDuctMeasurement?: (id: string, payload: DuctMeasurementUpdatePayload) => void;
  onAutoFillDuctSegmentFromCad?: (item: MeasurementItem, segmentIndex: number) => void;
  onOpenEditDuctSpecs?: (item: MeasurementItem) => void;
  onDeleteMeasurement?: (id: string) => void;
}

export const DuctFabricationTab: React.FC<DuctFabricationTabProps> = ({
  language,
  projectTitle,
  drawnDuctMeasurements,
  pageWidthPx,
  pageHeightPx,
  calibration,
  dimUnit = 'mm',
  gaugeGuideline = null,
  onSelectMeasurement,
  onUpdateDuctMeasurement,
  onAutoFillDuctSegmentFromCad,
  onOpenEditDuctSpecs,
  onDeleteMeasurement,
}) => {
  const t = TRANSLATIONS[language];
  const [standardJointMm, setStandardJointMm] = useState<number>(1200);
  const [connectorStyle, setConnectorStyle] = useState<DuctConnectorStyle>('TDC');
  const [copied, setCopied] = useState<boolean>(false);
  const [expandedEditIds, setExpandedEditIds] = useState<Record<string, boolean>>({});

  const branchTree = useMemo(
    () =>
      buildDuctBranchTree({
        measurements: drawnDuctMeasurements,
        pageWidthPx,
        pageHeightPx,
        calibration,
      }),
    [drawnDuctMeasurements, pageWidthPx, pageHeightPx, calibration]
  );

  const cutList = useMemo(
    () =>
      buildHvacFabricationCutList({
        measurements: drawnDuctMeasurements,
        pageWidthPx,
        pageHeightPx,
        calibration,
        language,
        standardJointMm,
        connectorStyle,
        dimUnit,
        gaugeGuideline,
      }),
    [
      drawnDuctMeasurements,
      pageWidthPx,
      pageHeightPx,
      calibration,
      language,
      standardJointMm,
      connectorStyle,
      dimUnit,
      gaugeGuideline,
    ]
  );

  const measById = useMemo(() => {
    const map = new Map<string, MeasurementItem>();
    for (const m of drawnDuctMeasurements) map.set(m.id, m);
    return map;
  }, [drawnDuctMeasurements]);

  const handleCopyCutList = async () => {
    const text = formatFabricationCutListText({
      projectTitle,
      language,
      cutList,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked fallback handled cleanly
    }
  };

  const handleExportCutCsv = () => {
    const csv = buildFabricationCutListCsv(cutList);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const safeName = (projectTitle || 'hvac-cutlist')
      .replace(/[^\w\u0600-\u06FF-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    triggerBlobDownload(blob, `${safeName || 'hvac'}_shop_cutlist.csv`);
  };

  const handleShareCutCsv = async () => {
    const csv = buildFabricationCutListCsv(cutList);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const safeName = (projectTitle || 'hvac-cutlist')
      .replace(/[^\w\u0600-\u06FF-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    await shareOrDownloadFile(
      blob,
      `${safeName || 'hvac'}_shop_cutlist.csv`,
      `${projectTitle || 'ScaleMeter'} — ${t.ductTabCutList}`
    );
  };

  const renderTreeNode = (node: DuctBranchTreeNode, depth = 0) => {
    const item = measById.get(node.runId);
    const isHighVel = node.velocityStatus === 'HIGH_VEL';
    const isEditExpanded = Boolean(expandedEditIds[node.runId]);
    const indentPx = Math.min(3, depth) * 14;
    return (
      <div key={node.runId} className="space-y-1">
        <div
          style={{ marginInlineStart: `${indentPx}px` }}
          className="flex items-stretch gap-1"
        >
          <button
            type="button"
            data-testid={`duct-tree-node-${node.runId}`}
            onClick={() => {
              if (item && onSelectMeasurement) onSelectMeasurement(item);
            }}
            className="flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border border-[#243040] bg-[#0B0F14]/90 px-2.5 py-1.5 text-start transition-colors hover:border-[#F59E0B]/60"
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  dir="ltr"
                  className="font-mono-tabular rounded bg-[#1B2430] px-1.5 py-0.5 text-[10px] font-bold text-[#F59E0B]"
                >
                  {node.branchCode}
                </span>
                <span dir="ltr" className="truncate text-[11px] font-semibold text-[#F1F5F9]">
                  {node.sizeText}
                </span>
                {node.riserFromParentMm >= 50 && (
                  <span
                    dir="ltr"
                    className="font-mono-tabular rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-1 py-0.5 text-[9px] text-[#38BDF8]"
                  >
                    ΔEL {node.riserFromParentMm}mm
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-[#94A3B8]">
                <span dir="ltr" className="font-mono-tabular">
                  {node.netLengthMeters.toFixed(2)} m
                </span>
                {node.surfaceAreaSqM > 0 && (
                  <span dir="ltr" className="font-mono-tabular text-[#38BDF8]">
                    {node.surfaceAreaSqM.toFixed(1)} m²
                  </span>
                )}
                {node.rolledUpCfm > 0 && (
                  <span dir="ltr" className="font-mono-tabular font-semibold text-[#A78BFA]">
                    {node.rolledUpCfm} CFM
                  </span>
                )}
                {node.velocityMs !== undefined && (
                  <span
                    dir="ltr"
                    className={`font-mono-tabular inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[9px] font-bold ${
                      isHighVel
                        ? 'bg-[#FB7185]/20 text-[#FB7185]'
                        : 'bg-[#34D399]/15 text-[#34D399]'
                    }`}
                  >
                    {isHighVel && <AlertTriangle className="h-2.5 w-2.5" aria-hidden="true" />}
                    {node.velocityMs.toFixed(1)} m/s
                  </span>
                )}
              </div>
            </div>
          </button>

          {item && onUpdateDuctMeasurement && (
            <button
              type="button"
              data-testid={`duct-cutlist-edit-toggle-${node.runId}`}
              aria-expanded={isEditExpanded}
              title={t.ductEditLineBtn}
              aria-label={`${t.ductEditLineBtn} ${node.branchCode}`}
              onClick={() =>
                setExpandedEditIds((prev) => ({
                  ...prev,
                  [node.runId]: !prev[node.runId],
                }))
              }
              className={`flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center gap-1 rounded-md border px-2 text-[10px] font-semibold transition-colors sm:min-h-0 sm:min-w-0 ${
                isEditExpanded
                  ? 'border-[#00E5FF] bg-[#00E5FF]/15 text-[#00E5FF]'
                  : 'border-[#243040] bg-[#0B0F14]/90 text-[#94A3B8] hover:border-[#00E5FF]/60 hover:text-[#00E5FF]'
              }`}
            >
              <Pencil className="h-3 w-3" aria-hidden="true" />
              {isEditExpanded ? (
                <ChevronUp className="h-3 w-3" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3 w-3" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {item && onUpdateDuctMeasurement && isEditExpanded && (
          <div
            style={{ marginInlineStart: `${indentPx}px` }}
            data-testid={`duct-cutlist-editor-${node.runId}`}
            className="rounded-lg border border-[#00E5FF]/35 bg-[#0B0F14]/85 p-2.5"
          >
            <DuctMainLineExpandedEditor
              item={item}
              language={language}
              calibration={calibration}
              pageWidthPx={pageWidthPx}
              pageHeightPx={pageHeightPx}
              dimUnit={dimUnit}
              onUpdateDuctMeasurement={onUpdateDuctMeasurement}
              onAutoFillDuctSegmentFromCad={onAutoFillDuctSegmentFromCad}
              onOpenEditDuctSpecs={onOpenEditDuctSpecs}
              onDeleteRun={onDeleteMeasurement}
              testIdPrefix="duct-cutlist-edit"
            />
          </div>
        )}

        {node.children.map((ch) => renderTreeNode(ch, depth + 1))}
      </div>
    );
  };

  return (
    <div data-testid="duct-fabrication-panel" className="space-y-3">
      {/* Controls: Std Joint Length (1200/1500mm) + Connector Style (TDC / Slip-Drive) */}
      <div className="grid grid-cols-2 gap-2 rounded-lg border border-[#243040] bg-[#0B0F14]/90 p-2 text-[10px]">
        <div>
          <span className="mb-1 block font-semibold text-[#94A3B8]">
            {t.ductCutListStandardJointLabel}
          </span>
          <div className="flex gap-1 rounded border border-[#243040] bg-[#131A22] p-0.5">
            {[1200, 1500].map((lenMm) => (
                <button
                  key={lenMm}
                  type="button"
                  dir="ltr"
                  data-testid={`duct-cutlist-joint-${lenMm}`}
                  onClick={() => setStandardJointMm(lenMm)}
                  className={`font-mono-tabular min-h-[38px] flex-1 rounded py-1 font-semibold transition-colors sm:min-h-0 ${
                    standardJointMm === lenMm
                      ? 'bg-[#F59E0B] text-[#0B0F14]'
                      : 'text-[#94A3B8] hover:text-[#F1F5F9]'
                  }`}
                >
                  {lenMm}mm
                </button>
            ))}
          </div>
        </div>

        <div>
          <span className="mb-1 block font-semibold text-[#94A3B8]">
            {connectorStyle === 'TDC' ? t.ductConnectorTdc : t.ductConnectorSlipDrive}
          </span>
          <div className="flex gap-1 rounded border border-[#243040] bg-[#131A22] p-0.5">
            <button
              type="button"
              data-testid="duct-connector-tdc"
              onClick={() => setConnectorStyle('TDC')}
              className={`min-h-[38px] flex-1 rounded py-1 font-semibold transition-colors sm:min-h-0 ${
                connectorStyle === 'TDC'
                  ? 'bg-[#34D399] text-[#0B0F14]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              TDC
            </button>
            <button
              type="button"
              data-testid="duct-connector-slip"
              onClick={() => setConnectorStyle('SLIP_DRIVE')}
              className={`min-h-[38px] flex-1 rounded py-1 font-semibold transition-colors sm:min-h-0 ${
                connectorStyle === 'SLIP_DRIVE'
                  ? 'bg-[#38BDF8] text-[#0B0F14]'
                  : 'text-[#94A3B8] hover:text-[#F1F5F9]'
              }`}
            >
              Slip
            </button>
          </div>
        </div>
      </div>

      {/* Hardware Summary KPI Cards */}
      <div className="grid grid-cols-3 gap-1.5 text-[10px]">
        <div className="rounded-md border border-[#243040] bg-[#0B0F14] p-2">
          <div className="text-[#94A3B8]">{t.ductFullJointsShort}</div>
          <div className="font-mono-tabular mt-0.5 text-sm font-bold text-[#F59E0B]">
            {cutList.totals.fullJointsCount}
            <span className="ms-1 text-[10px] font-normal text-[#94A3B8]">
              (+{cutList.totals.cutPiecesCount} {t.ductCutRemnantsShort})
            </span>
          </div>
        </div>

        <div className="rounded-md border border-[#243040] bg-[#0B0F14] p-2">
          <div className="text-[#94A3B8]">
            {connectorStyle === 'TDC' ? t.ductTdcCornersShort : t.ductCleatsShort}
          </div>
          <div className="font-mono-tabular mt-0.5 text-sm font-bold text-[#34D399]">
            {connectorStyle === 'TDC'
              ? cutList.totals.tdcCornersCount
              : cutList.totals.slipDriveCleatsCount}
          </div>
        </div>

        <div className="rounded-md border border-[#243040] bg-[#0B0F14] p-2">
          <div className="text-[#94A3B8]">{t.ductTurningVanesShort}</div>
          <div className="font-mono-tabular mt-0.5 text-sm font-bold text-[#38BDF8]">
            {cutList.totals.turningVaneBladesCount}
          </div>
        </div>
      </div>

      {/* Multi-Branch Tree & Airflow Rollup */}
      {branchTree.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-[#243040] bg-[#131A22]/80 p-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#F1F5F9]">
            <GitBranch className="h-3.5 w-3.5 text-[#F59E0B]" aria-hidden="true" />
            <span>{t.ductBranchTreeTitle}</span>
          </div>
          <div className="space-y-1.5">
            {branchTree.map((root) => renderTreeNode(root, 0))}
          </div>
        </div>
      )}

      {/* Straight Cut-List Specs */}
      {cutList.straightSpecs.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-[#243040] bg-[#131A22]/80 p-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#F1F5F9]">
            <Wind className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
            <span>{t.ductFabricationStraightTitle}</span>
          </div>
          <div className="space-y-1.5">
            {cutList.straightSpecs.map((s) => (
              <div
                key={s.key}
                className="rounded-md border border-[#243040] bg-[#0B0F14]/90 px-2.5 py-1.5 text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span dir="ltr" className="font-mono-tabular font-bold text-[#F1F5F9]">
                    {s.sizeText}{' '}
                    <span className="text-[10px] font-normal text-[#94A3B8]">
                      ({s.gaugeLabel})
                    </span>
                  </span>
                  <span dir="ltr" className="font-mono-tabular font-semibold text-[#F59E0B]">
                    {s.fullJointsCount} × {s.standardJointMm}mm
                  </span>
                </div>
                {s.cutRemnantsMm.length > 0 && (
                  <div className="font-mono-tabular mt-0.5 text-[10px] text-[#38BDF8]">
                    {t.ductCutRemnantsShort}:{' '}
                    <span dir="ltr">{s.cutRemnantsMm.map((r) => `${r}mm`).join(' + ')}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Fabricated Fittings & Turning Vanes */}
      {cutList.fittingSpecs.length > 0 && (
        <div className="space-y-1.5 rounded-lg border border-[#243040] bg-[#131A22]/80 p-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-[#F1F5F9]">
            <Hammer className="h-3.5 w-3.5 text-[#34D399]" aria-hidden="true" />
            <span>{t.ductFabricationFittingsTitle}</span>
          </div>
          <div className="space-y-1">
            {cutList.fittingSpecs.map((f) => (
              <div
                key={f.key}
                className="flex items-center justify-between gap-2 rounded-md border border-[#243040] bg-[#0B0F14]/90 px-2.5 py-1 text-[11px]"
              >
                <div className="min-w-0 flex-1">
                  <span className="font-semibold text-[#F1F5F9]">{f.label}</span>
                  {f.sizeDetail && (
                    <span dir="ltr" className="font-mono-tabular ms-1.5 text-[10px] text-[#94A3B8]">
                      [{f.sizeDetail}]
                    </span>
                  )}
                  {f.turningVaneBladesCount > 0 && (
                    <span className="font-mono-tabular ms-1.5 rounded bg-[#38BDF8]/15 px-1 py-0.5 text-[9px] text-[#38BDF8]">
                      {f.turningVaneBladesCount} {t.ductTurningVanesShort}
                    </span>
                  )}
                </div>
                <span dir="ltr" className="font-mono-tabular shrink-0 font-bold text-[#34D399]">
                  ×{f.count}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {connectorStyle === 'TDC' && cutList.totals.gasketMeters > 0 && (
        <div className="font-mono-tabular flex items-center justify-between rounded-md border border-[#243040] bg-[#0B0F14] px-2.5 py-1.5 text-[10px] text-[#94A3B8]">
          <span>
            {t.ductGasketShort}: <span dir="ltr">{cutList.totals.gasketMeters.toFixed(1)} m</span> ·{' '}
            {t.ductCleatsShort}: <span dir="ltr">{cutList.totals.tdcCleatsCount}</span>
          </span>
          <span dir="ltr">Sealant: {cutList.totals.sealantTubes}</span>
        </div>
      )}

      {/* Copy & Export Shop Cut-List Actions */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid="duct-copy-cutlist-btn"
          onClick={handleCopyCutList}
          className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#34D399]/40 bg-[#34D399]/15 px-2.5 py-1.5 text-xs font-semibold text-[#34D399] transition-colors hover:bg-[#34D399]/25 sm:min-h-[36px] sm:text-[11px]"
        >
          {copied ? (
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ClipboardCopy className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{copied ? t.ductOrderCopiedBtn : t.ductCopyCutListBtn}</span>
        </button>

        <button
          type="button"
          data-testid="duct-export-cutlist-csv-btn"
          onClick={handleExportCutCsv}
          className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#38BDF8]/40 bg-[#38BDF8]/15 px-2.5 py-1.5 text-xs font-semibold text-[#38BDF8] transition-colors hover:bg-[#38BDF8]/25 sm:min-h-[36px] sm:text-[11px]"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{t.ductExportCutListCsvBtn}</span>
        </button>

        {canUseWebShare() && (
          <button
            type="button"
            data-testid="duct-share-cutlist-btn"
            onClick={handleShareCutCsv}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#00E5FF]/45 bg-[#00E5FF]/15 px-3 py-1.5 text-xs font-semibold text-[#00E5FF] transition-colors hover:bg-[#00E5FF]/25 sm:min-h-[36px] sm:text-[11px]"
          >
            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.shareBtn}</span>
          </button>
        )}
      </div>
    </div>
  );
};
