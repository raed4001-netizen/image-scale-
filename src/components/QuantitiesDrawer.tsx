import React, { useEffect, useMemo, useState } from 'react';
import { Download, TableProperties, Trash2, X } from 'lucide-react';
import {
  AppLanguage,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
  Project,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import {
  computeAngleDegrees,
  computePolygonMetrics,
  computePolylineMetrics,
  formatNumeric,
} from '../utils/geometry';
import { buildMeasurementsCsv } from '../utils/csvExport';
import { triggerBlobDownload } from '../utils/exportEngine';
import { summarizeDuctVertexEvents } from '../utils/smartDuctPathEngine';

interface QuantitiesDrawerProps {
  isOpen: boolean;
  language: AppLanguage;
  project: Project;
  currentPageIndex: number;
  pageWidthPx: number;
  pageHeightPx: number;
  measurements: MeasurementItem[];
  calibrations: Record<number, PageCalibration | undefined>;
  displayUnit: MeasurementUnit;
  selectedId: string | null;
  hoveredMeasurementId?: string | null;
  onSelectMeasurement: (item: MeasurementItem) => void;
  onHoverMeasurement?: (id: string | null) => void;
  onUpdateLabel: (id: string, label: string) => void;
  onDeleteMeasurement: (id: string) => void;
  onClearScopeMeasurements?: (scope: 'PAGE' | 'ALL') => void;
  onClose: () => void;
}

export const QuantitiesDrawer: React.FC<QuantitiesDrawerProps> = ({
  isOpen,
  language,
  project,
  currentPageIndex,
  pageWidthPx,
  pageHeightPx,
  measurements,
  calibrations,
  displayUnit,
  selectedId,
  hoveredMeasurementId,
  onSelectMeasurement,
  onHoverMeasurement,
  onUpdateLabel,
  onDeleteMeasurement,
  onClearScopeMeasurements,
  onClose,
}) => {
  const t = TRANSLATIONS[language];
  const [scope, setScope] = useState<'PAGE' | 'ALL'>('PAGE');
  const [showAllRows, setShowAllRows] = useState(false);

  const onCloseRef = React.useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  const filtered = useMemo(() => {
    if (scope === 'ALL' || project.pageCount <= 1) return measurements;
    return measurements.filter((m) => m.pageIndex === currentPageIndex);
  }, [measurements, scope, project.pageCount, currentPageIndex]);

  const { rows, totalLength, totalArea } = useMemo(() => {
    let sumLen = 0;
    let sumArea = 0;

    const computedRows = filtered.map((item) => {
      const cal = calibrations[item.pageIndex];
      const w = cal?.pageWidthPx ?? pageWidthPx;
      const h = cal?.pageHeightPx ?? pageHeightPx;
      const aspect = w / Math.max(1, h);

      let primary = '—';
      let secondary = '—';
      let ductAreaText: string | null = null;
      let ductSummaryLine: string | null = null;

      if (item.type === 'DISTANCE' && item.points.length >= 2) {
        const d = computePolylineMetrics(
          item.points,
          w,
          h,
          cal,
          displayUnit,
          language
        );
        primary = d.text;
        if (item.points.length > 2) {
          secondary = `${item.points.length - 1} ${language === 'ar' ? 'أضلاع' : 'segs'}`;
        }
        if (d.calibrated) sumLen += d.totalValue;

        if (item.ductMeta) {
          const dm = item.ductMeta;
          const dmMeters = computePolylineMetrics(item.points, w, h, cal, 'm', language);
          const perimM =
            dm.shape === 'ROUND' && dm.diameterMm
              ? (Math.PI * dm.diameterMm) / 1000
              : dm.widthMm
                ? (2 * (dm.widthMm + (dm.heightMm || dm.widthMm))) / 1000
                : 0;
          if (dmMeters.calibrated && perimM > 0) {
            ductAreaText = `${(dmMeters.totalValue * perimM).toFixed(1)} ${language === 'ar' ? 'م²' : 'm²'}`;
          }
          const c = summarizeDuctVertexEvents(dm.events);
          const ar = language === 'ar';
          const bits: string[] = [];
          if (dm.shape === 'ROUND' && dm.diameterMm) bits.push(`Ø${dm.diameterMm}`);
          else if (dm.widthMm && dm.heightMm) bits.push(`${dm.widthMm}×${dm.heightMm}`);
          else if (dm.widthMm) bits.push(`${dm.widthMm}${ar ? 'مم' : 'mm'}`);
          if (dm.elevationMm) bits.push(ar ? `ارتفاع ${dm.elevationMm}` : `H:${dm.elevationMm}`);
          if (c.elbowsArc > 0) bits.push(ar ? `${c.elbowsArc} كوع آرك` : `${c.elbowsArc} Arc`);
          if (c.elbows90 + c.elbows45 > 0) {
            bits.push(ar ? `${c.elbows90 + c.elbows45} كوع` : `${c.elbows90 + c.elbows45} Elbow`);
          }
          if (c.offsets > 0) bits.push(ar ? `${c.offsets} أوفست` : `${c.offsets} Offset`);
          if (c.connections > 0) bits.push(ar ? `${c.connections} كونيكشن` : `${c.connections} Conn`);
          if (c.reducers > 0) bits.push(ar ? `${c.reducers} نقّاص` : `${c.reducers} Red`);
          if (c.dampers > 0) bits.push(ar ? `${c.dampers} دنبر` : `${c.dampers} Damper`);
          if (bits.length > 0) ductSummaryLine = bits.join(' · ');
        }
      } else if (item.type === 'AREA' && item.points.length >= 3) {
        const m = computePolygonMetrics(
          item.points,
          w,
          h,
          cal,
          displayUnit,
          language
        );
        primary = m.areaText;
        secondary = m.perimeterText;
        if (m.calibrated) sumArea += m.areaValue;
      } else if (item.type === 'ANGLE' && item.points.length >= 3) {
        primary = `${computeAngleDegrees(
          item.points[0],
          item.points[1],
          item.points[2],
          aspect
        ).toFixed(1)}°`;
      } else if (item.type === 'NOTE') {
        primary = item.label || t.typeNames.NOTE;
      }

      return { item, primary, secondary, ductAreaText, ductSummaryLine };
    });

    return { rows: computedRows, totalLength: sumLen, totalArea: sumArea };
  }, [filtered, calibrations, pageWidthPx, pageHeightPx, displayUnit, language, t.typeNames.NOTE]);

  const MAX_INITIAL_ROWS = 120;
  const visibleRows =
    showAllRows || rows.length <= MAX_INITIAL_ROWS ? rows : rows.slice(0, MAX_INITIAL_ROWS);
  const hiddenRowCount = Math.max(0, rows.length - visibleRows.length);

  if (!isOpen) return null;

  const handleExportCsv = () => {
    const dimsMap: Record<number, { width: number; height: number }> = {
      [currentPageIndex]: { width: pageWidthPx, height: pageHeightPx },
    };
    const { csvContent, filename } = buildMeasurementsCsv(
      project,
      measurements,
      calibrations,
      dimsMap,
      displayUnit,
      language,
      scope === 'PAGE' ? currentPageIndex : undefined
    );
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    triggerBlobDownload(blob, filename);
  };

  return (
    <>
      {/* Mobile Backdrop */}
      <div
        className="fixed inset-0 z-30 bg-black/55 backdrop-blur-[1px] sm:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label={t.quantitiesTitle}
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[72dvh] w-full shrink-0 flex-col rounded-t-2xl border-t border-[#243040] bg-[#131A22] shadow-2xl sm:static sm:z-20 sm:h-full sm:max-h-none sm:max-w-[380px] sm:rounded-none sm:border-t-0 sm:border-s sm:shadow-none"
      >
        {/* Mobile Grab Affordance */}
        <div className="flex justify-center pt-2 sm:hidden" aria-hidden="true">
          <div className="h-1 w-10 rounded-full bg-[#334155]" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-[#243040] px-4 py-2.5 sm:py-3">
          <div className="flex min-w-0 items-center gap-2">
            <TableProperties className="h-4 w-4 shrink-0 text-[#00E5FF]" aria-hidden="true" />
            <h2 className="truncate text-sm font-semibold text-[#F1F5F9]">{t.quantitiesTitle}</h2>
            {rows.length > 0 && (
              <span className="font-mono-tabular shrink-0 text-[11px] text-[#94A3B8]">
                ({rows.length})
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {project.pageCount > 1 && (
              <div className="flex items-center rounded-lg border border-[#243040] bg-[#0B0F14] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setScope('PAGE')}
                  className={`min-h-[36px] rounded px-2 py-1 font-medium transition-colors whitespace-nowrap sm:min-h-0 sm:px-2 ${
                    scope === 'PAGE' ? 'bg-[#1B2430] text-[#00E5FF]' : 'text-[#94A3B8]'
                  }`}
                >
                  <span className="sm:hidden">{language === 'ar' ? 'الصفحة' : 'Page'}</span>
                  <span className="hidden sm:inline">{t.quantitiesScopePage}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScope('ALL')}
                  className={`min-h-[36px] rounded px-2 py-1 font-medium transition-colors whitespace-nowrap sm:min-h-0 sm:px-2 ${
                    scope === 'ALL' ? 'bg-[#1B2430] text-[#00E5FF]' : 'text-[#94A3B8]'
                  }`}
                >
                  <span className="sm:hidden">{language === 'ar' ? 'الكل' : 'All'}</span>
                  <span className="hidden sm:inline">{t.quantitiesScopeAll}</span>
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label={t.cancel}
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg p-1.5 text-[#94A3B8] hover:bg-[#1B2430] hover:text-[#F1F5F9] sm:min-h-0 sm:min-w-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Table Body */}
        <div className="flex-1 overflow-y-auto">
          {rows.length === 0 ? (
            <div className="p-6 text-center text-xs leading-relaxed text-[#94A3B8]">
              {t.quantitiesEmpty}
            </div>
          ) : (
            <>
              {/* Mobile Card List (Zero horizontal clipping on narrow screens) */}
              <div className="divide-y divide-[#243040]/70 sm:hidden">
                {visibleRows.map(({ item, primary, secondary, ductAreaText, ductSummaryLine }) => {
                  const isSelected = item.id === selectedId;
                  return (
                    <div
                      key={`m-${item.id}`}
                      data-testid={`quantity-mobile-row-${item.id}`}
                      onClick={() => onSelectMeasurement(item)}
                      className={`space-y-1.5 px-4 py-3 transition-colors ${
                        isSelected
                          ? 'bg-[#1B2430] ring-1 ring-inset ring-[#00E5FF]/60'
                          : 'active:bg-[#1B2430]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="text-xs font-semibold whitespace-nowrap"
                            style={{ color: item.color }}
                          >
                            {item.ductMeta ? t.toolDuct : t.typeNames[item.type]}
                          </span>
                          {scope === 'ALL' && project.pageCount > 1 && (
                            <span className="font-mono-tabular text-[10px] text-[#64748B]">
                              P{item.pageIndex + 1}
                            </span>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.type !== 'NOTE' && (
                            <div className="font-mono-tabular text-end leading-tight">
                              <span className="text-xs font-bold text-[#F1F5F9]">{primary}</span>
                              {ductAreaText && (
                                <span className="ms-1.5 text-[11px] font-semibold text-[#38BDF8]">
                                  · {ductAreaText}
                                </span>
                              )}
                              {secondary !== '—' && (
                                <div className="text-[10px] text-[#94A3B8]">
                                  {item.type === 'AREA'
                                    ? `${language === 'ar' ? 'محيط:' : 'P:'} ${secondary}`
                                    : secondary}
                                </div>
                              )}
                            </div>
                          )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteMeasurement(item.id);
                            }}
                            aria-label={t.deleteMeasurement}
                            className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#64748B] transition-colors hover:bg-[#FB7185]/10 hover:text-[#FB7185]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>

                      <div onClick={(e) => e.stopPropagation()} className="space-y-1">
                        <input
                          type="text"
                          aria-label={t.labelInputTitle}
                          value={item.label}
                          placeholder={t.labelPlaceholder}
                          onChange={(e) => onUpdateLabel(item.id, e.target.value)}
                          className="min-h-[38px] w-full rounded-lg border border-[#243040]/80 bg-[#0B0F14]/70 px-2.5 py-1 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#00E5FF] focus:bg-[#0B0F14]"
                        />
                        {ductSummaryLine && (
                          <div className="font-mono-tabular text-[11px] text-[#F59E0B]">
                            {ductSummaryLine}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop / Tablet Structured Table */}
              <table className="hidden w-full border-collapse text-xs sm:table">
                <thead className="sticky top-0 border-b border-[#243040] bg-[#0B0F14] text-[#94A3B8]">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">{t.quantitiesColType}</th>
                    <th className="px-2 py-2 text-start font-medium">{t.quantitiesColLabel}</th>
                    <th className="px-2 py-2 text-end font-medium">{t.quantitiesColPrimary}</th>
                    <th className="w-10 px-2 py-2" />
                  </tr>
                </thead>
                <tbody
                  className="divide-y divide-[#243040]/70"
                  onMouseLeave={() => onHoverMeasurement?.(null)}
                >
                  {visibleRows.map(({ item, primary, secondary, ductAreaText, ductSummaryLine }) => {
                    const isSelected = item.id === selectedId;
                    const isHovered = item.id === hoveredMeasurementId;
                    return (
                      <tr
                        key={item.id}
                        data-testid={`quantity-row-${item.id}`}
                        onClick={() => onSelectMeasurement(item)}
                        onMouseEnter={() => onHoverMeasurement?.(item.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#1B2430] ring-1 ring-inset ring-[#00E5FF]/60'
                            : isHovered
                              ? 'bg-[#00E5FF]/12 ring-1 ring-inset ring-[#00E5FF]/35'
                              : 'hover:bg-[#1B2430]/50'
                        }`}
                      >
                        <td className="px-3 py-2.5 align-top whitespace-nowrap">
                          <span
                            className="font-semibold"
                            style={{ color: item.color }}
                          >
                            {item.ductMeta ? t.toolDuct : t.typeNames[item.type]}
                          </span>
                          {scope === 'ALL' && project.pageCount > 1 && (
                            <div className="font-mono-tabular text-[10px] text-[#64748B]">
                              P{item.pageIndex + 1}
                            </div>
                          )}
                        </td>
                        <td
                          className="px-2 py-2 align-top"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            aria-label={t.labelInputTitle}
                            value={item.label}
                            placeholder={t.labelPlaceholder}
                            onChange={(e) => onUpdateLabel(item.id, e.target.value)}
                            className="min-h-[34px] w-full min-w-[90px] rounded border border-transparent bg-transparent px-1.5 py-0.5 text-xs text-[#F1F5F9] placeholder-[#64748B] outline-none focus:border-[#243040] focus:bg-[#0B0F14] sm:min-h-0"
                          />
                          {ductSummaryLine && (
                            <div className="font-mono-tabular px-1.5 text-[10px] text-[#F59E0B]">
                              {ductSummaryLine}
                            </div>
                          )}
                        </td>
                        <td className="font-mono-tabular px-2 py-2.5 text-end align-top whitespace-nowrap">
                          <div className="font-semibold text-[#F1F5F9]">{primary}</div>
                          {ductAreaText && (
                            <div className="text-[10px] font-semibold text-[#38BDF8]">
                              {ductAreaText}
                            </div>
                          )}
                          {secondary !== '—' && (
                            <div className="text-[10px] text-[#94A3B8]">
                              {item.type === 'AREA'
                                ? `${language === 'ar' ? 'محيط:' : 'P:'} ${secondary}`
                                : secondary}
                            </div>
                          )}
                        </td>
                        <td
                          className="px-2 py-2 align-top text-end"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => onDeleteMeasurement(item.id)}
                            aria-label={t.deleteMeasurement}
                            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded p-1 text-[#64748B] transition-colors hover:text-[#FB7185] sm:min-h-0 sm:min-w-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {hiddenRowCount > 0 && (
                <div className="border-t border-[#243040] p-2.5 text-center">
                  <button
                    type="button"
                    data-testid="quantities-show-all-btn"
                    onClick={() => setShowAllRows(true)}
                    className="w-full rounded-lg border border-[#243040] bg-[#0B0F14] px-3 py-1.5 text-xs font-medium text-[#00E5FF] transition-colors hover:border-[#00E5FF]/60"
                  >
                    {language === 'ar'
                      ? `عرض كل العناصر (+${hiddenRowCount} متبقية من ${rows.length})`
                      : `Show all ${rows.length} items (+${hiddenRowCount} more)`}
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Totals & CSV Footer */}
        <div className="space-y-3 border-t border-[#243040] bg-[#0B0F14] p-4 pb-safe">
          <div className="grid grid-cols-2 gap-3 text-xs">
            <div>
              <span className="block text-[11px] text-[#94A3B8]">
                {t.quantitiesTotalLength}
              </span>
              <span className="font-mono-tabular text-sm font-semibold text-[#00E5FF]">
                {formatNumeric(totalLength)}{' '}
                <span className="text-[11px] font-normal text-[#94A3B8]">
                  {t.units[displayUnit].short}
                </span>
              </span>
            </div>
            <div>
              <span className="block text-[11px] text-[#94A3B8]">
                {t.quantitiesTotalArea}
              </span>
              <span className="font-mono-tabular text-sm font-semibold text-[#34D399]">
                {formatNumeric(totalArea)}{' '}
                <span className="text-[11px] font-normal text-[#94A3B8]">
                  {t.areaUnits[displayUnit]}
                </span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={rows.length === 0}
              onClick={handleExportCsv}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-lg border border-[#243040] bg-[#131A22] px-3 py-2 text-xs font-semibold text-[#F1F5F9] transition-colors hover:border-[#00E5FF] hover:text-[#00E5FF] disabled:opacity-40 whitespace-nowrap sm:min-h-0"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.quantitiesExportCsv}</span>
            </button>

            {onClearScopeMeasurements && rows.length > 0 && (
              <button
                type="button"
                onClick={() => onClearScopeMeasurements(scope)}
                className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-[#FB7185]/40 bg-[#FB7185]/10 px-3 py-2 text-xs font-semibold text-[#FB7185] transition-colors hover:bg-[#FB7185]/20 whitespace-nowrap shrink-0 sm:min-h-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t.clearPageMeasurements}</span>
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
};
