import {
  AppLanguage,
  DuctGaugeGuidelineConfig,
  MeasurementItem,
  MeasurementUnit,
  PageCalibration,
  Project,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatNumeric } from './geometry';
import { DuctDimUnit } from './hvacFittingAutoNameInfo';
import { buildQuantitiesBreakdown, DuctRunBreakdown } from './quantitiesBreakdown';
import { computeQuantitiesRowsAndTotals, QuantitiesComputedRow } from './quantitiesDuctSummary';
import {
  computeGiWeightKg,
  formatDimMmInMeters,
  normalizeGuidelineConfig,
  SMACNA_GAUGE_CHART,
  SMACNA_GAUGE_LIST,
} from './smacnaGaugeGuideline';

export interface OfflineHtmlExportInput {
  project: Project;
  measurements: MeasurementItem[];
  calibrations: Record<number, PageCalibration | undefined>;
  pageDimensions: Record<number, { width: number; height: number }>;
  displayUnit: MeasurementUnit;
  language: AppLanguage;
  scopePageIndex?: number;
  ductDimUnit?: DuctDimUnit;
  selectedIds?: ReadonlySet<string>;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildRunBadgesHtml(runBd: DuctRunBreakdown | undefined, language: AppLanguage): string {
  if (!runBd) return '—';
  const t = TRANSLATIONS[language];
  const chips: string[] = [];
  if (runBd.straights.length > 0) {
    chips.push(
      `<span class="badge badge-straight">${escapeHtml(t.quantitiesCatStraight)}: <b dir="ltr">${runBd.straightLengthMeters.toFixed(2)} m</b> (${runBd.straights.length})</span>`
    );
  }
  if (runBd.reducers.length > 0) {
    chips.push(
      `<span class="badge badge-reducer">${escapeHtml(t.quantitiesCatReducer)}: <b dir="ltr">${runBd.reducers.length}</b></span>`
    );
  }
  if (runBd.offsets.length > 0) {
    chips.push(
      `<span class="badge badge-offset">${escapeHtml(t.quantitiesCatOffset)}: <b dir="ltr">${runBd.offsets.length}</b></span>`
    );
  }
  if (runBd.elbowCount > 0) {
    chips.push(
      `<span class="badge badge-elbow">${escapeHtml(t.quantitiesCatElbow)}: <b dir="ltr">${runBd.elbowCount}</b></span>`
    );
  }
  if (runBd.otherCount > 0) {
    chips.push(
      `<span class="badge badge-other">${escapeHtml(t.quantitiesCatFittings)}: <b dir="ltr">${runBd.otherCount}</b></span>`
    );
  }
  return chips.length > 0 ? `<div class="badge-wrap">${chips.join('')}</div>` : '—';
}

export function buildQuantitiesOfflineHtml(input: OfflineHtmlExportInput): {
  htmlContent: string;
  filename: string;
} {
  const {
    project,
    measurements,
    calibrations,
    pageDimensions,
    displayUnit,
    language,
    scopePageIndex,
    ductDimUnit = displayUnit === 'cm' ? 'cm' : 'mm',
  } = input;

  const t = TRANSLATIONS[language];
  const ar = language === 'ar';
  const dir = ar ? 'rtl' : 'ltr';
  const dimUnitTag = ar ? (ductDimUnit === 'cm' ? 'سم' : 'مم') : ductDimUnit;

  const scopeFiltered =
    scopePageIndex !== undefined
      ? measurements.filter((m) => m.pageIndex === scopePageIndex)
      : measurements;
  const filtered = input.selectedIds
    ? scopeFiltered.filter((m) => input.selectedIds!.has(m.id))
    : scopeFiltered;

  const defaultDims = pageDimensions[scopePageIndex ?? 0] ?? { width: 1000, height: 1000 };
  const summary = computeQuantitiesRowsAndTotals(
    filtered,
    calibrations,
    defaultDims.width,
    defaultDims.height,
    displayUnit,
    language,
    t.typeNames.NOTE,
    ductDimUnit,
    input.gaugeGuideline
  );
  const activeGuideline = normalizeGuidelineConfig(input.gaugeGuideline);

  const breakdown = buildQuantitiesBreakdown(summary.rows, language, ductDimUnit);
  const lenUnit = t.units[displayUnit].short;
  const areaUnit = t.areaUnits[displayUnit];
  const sqMUnit = ar ? 'م²' : 'm²';
  const meterUnit = ar ? 'م' : 'm';

  const calibratedPages = Object.values(calibrations).filter(Boolean) as PageCalibration[];
  const calBadgeText =
    calibratedPages.length > 0
      ? calibratedPages
          .slice(0, 4)
          .map(
            (c) =>
              `P${c.pageIndex + 1}: ${formatNumeric(c.realLength)} ${t.units[c.unit].short}`
          )
          .join(' · ')
      : t.uncalibratedStatus;

  const scopeLabel =
    scopePageIndex !== undefined
      ? `${ar ? 'الصفحة' : 'Page'} ${scopePageIndex + 1}`
      : `${t.quantitiesScopeAll} (${project.pageCount})`;

  const exportedAt = new Date().toLocaleString(ar ? 'ar-EG' : 'en-US');

  const mainRowsHtml = summary.rows
    .map((row: QuantitiesComputedRow, idx: number) => {
      const { item, primary, secondary, ductDetails } = row;
      const runBd = breakdown.byRunId[item.id];
      const rowCategory = item.ductMeta
        ? 'DUCT'
        : item.clearanceMeta
          ? 'CLEARANCE'
          : item.type;
      const typeLabel = item.ductMeta
        ? t.toolDuct
        : item.clearanceMeta
          ? t.typeNames.CLEARANCE
          : t.typeNames[item.type];
      const desc = ductDetails ? ductDetails.mainLineDisplayName : item.label || '—';
      const subText = item.ductMeta?.notes || (secondary !== '—' ? secondary : '');
      const giOrPerim = ductDetails?.ductAreaText
        ? ductDetails.ductAreaText
        : item.type === 'AREA' && secondary !== '—'
          ? `${ar ? 'محيط:' : 'P:'} ${secondary}`
          : '—';

      const statusBadge = item.ductMeta
        ? item.ductMeta.exportStatus === 'EXPORTED'
          ? `<span class="badge badge-straight">${escapeHtml(t.ductExportStatusDoneBadge)}</span>`
          : `<span class="badge badge-elbow">${escapeHtml(t.ductExportStatusPendingBadge)}</span>`
        : '—';
      const weightOrPerim =
        ductDetails && ductDetails.totalWeightKg > 0
          ? `${ductDetails.ductAreaText ?? ''} (${ductDetails.totalWeightKg.toFixed(1)} kg)`
          : giOrPerim;

      return `<tr class="q-row" data-cat="${escapeHtml(rowCategory)}">
        <td class="num">${idx + 1}</td>
        <td class="num">P${item.pageIndex + 1}</td>
        <td><span class="type-dot" style="background:${escapeHtml(item.color)}"></span><b>${escapeHtml(typeLabel)}</b></td>
        <td>
          <div class="row-title">${escapeHtml(desc)}</div>
          ${subText ? `<div class="row-sub">${escapeHtml(subText)}</div>` : ''}
        </td>
        <td>${buildRunBadgesHtml(runBd, language)}</td>
        <td>${statusBadge}</td>
        <td class="muted">${escapeHtml(item.cadLayerName || '—')}</td>
        <td class="num strong" dir="ltr">${escapeHtml(item.type === 'NOTE' ? '—' : primary)}</td>
        <td class="num accent" dir="ltr">${escapeHtml(weightOrPerim)}</td>
      </tr>`;
    })
    .join('\n');

  const straightRowsHtml = breakdown.straights
    .map(
      (s) => `<tr class="q-row" data-cat="DUCT">
        <td><b>${escapeHtml(s.runName)}</b></td>
        <td class="num">${escapeHtml(s.code)}</td>
        <td>${escapeHtml(s.name)}</td>
        <td class="num strong" dir="ltr">${escapeHtml(s.sizeText)}</td>
        <td class="num" dir="ltr">${escapeHtml(s.gaugeLabel)}</td>
        <td class="num strong" dir="ltr">${s.lengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}</td>
        <td class="num accent" dir="ltr">${s.giAreaSqM.toFixed(2)} ${escapeHtml(sqMUnit)} · ${computeGiWeightKg(s.giAreaSqM, s.gaugeLabel).toFixed(1)} kg</td>
        <td class="num" dir="ltr">${s.elevationMm !== undefined ? s.elevationMm : '—'}</td>
        <td class="num" dir="ltr">${s.cfm ?? '—'}</td>
        <td class="muted">${escapeHtml(s.info || s.sourceLabel)}</td>
      </tr>`
    )
    .join('\n');

  const reducerRowsHtml = breakdown.reducers
    .map(
      (r) => `<tr class="q-row" data-cat="DUCT">
        <td><b>${escapeHtml(r.runName)}</b></td>
        <td class="num">${escapeHtml(r.code)}</td>
        <td class="num" dir="ltr">${escapeHtml(r.fromSizeText)}</td>
        <td class="num strong" dir="ltr">${escapeHtml(r.toSizeText)}</td>
        <td class="num" dir="ltr">${r.lengthMeters > 0 ? `${r.lengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}` : '—'}</td>
        <td>${escapeHtml(r.alignmentText)}</td>
        <td class="num accent" dir="ltr">${r.giAreaSqM > 0 ? `${r.giAreaSqM.toFixed(2)} ${escapeHtml(sqMUnit)}` : '—'}</td>
        <td class="muted">${escapeHtml(r.info)}</td>
      </tr>`
    )
    .join('\n');

  const offsetRowsHtml = breakdown.offsets
    .map(
      (o) => `<tr class="q-row" data-cat="DUCT">
        <td><b>${escapeHtml(o.runName)}</b></td>
        <td class="num">${escapeHtml(o.code)}</td>
        <td class="num" dir="ltr">${escapeHtml(o.sizeText)}</td>
        <td><span class="badge badge-offset">${escapeHtml(o.directionText)}</span></td>
        <td class="num strong" dir="ltr">${escapeHtml(o.depthText)}</td>
        <td class="num" dir="ltr">2×${o.angleDeg}°</td>
        <td class="num strong" dir="ltr">${o.travelMeters > 0 ? `${o.travelMeters.toFixed(2)} ${escapeHtml(meterUnit)}` : '—'}</td>
        <td class="num" dir="ltr">${o.horizRunMeters > 0 ? `${o.horizRunMeters.toFixed(2)} ${escapeHtml(meterUnit)}` : '—'}</td>
        <td class="num accent" dir="ltr">${o.giAreaSqM > 0 ? `${o.giAreaSqM.toFixed(2)} ${escapeHtml(sqMUnit)}` : '—'}</td>
      </tr>`
    )
    .join('\n');

  const elbowRowsHtml = breakdown.elbowsAndFittings
    .map(
      (f) => `<tr class="q-row" data-cat="DUCT">
        <td><b>${escapeHtml(f.runName)}</b></td>
        <td class="num">${escapeHtml(f.code)}</td>
        <td><span class="badge ${f.category === 'ELBOW' ? 'badge-elbow' : 'badge-other'}">${escapeHtml(f.name)}</span></td>
        <td class="num" dir="ltr">${escapeHtml(f.sizeText)}</td>
        <td class="num" dir="ltr">${f.angleDeg !== undefined ? `${f.angleDeg}°` : '—'}</td>
        <td class="num" dir="ltr">${
          f.radiusClMm || f.radiusHeelMm
            ? `CL ${f.radiusClMm ?? '—'} / Heel ${f.radiusHeelMm ?? '—'} mm`
            : '—'
        }</td>
        <td class="num" dir="ltr">${f.arcLengthMm ? `${f.arcLengthMm} mm` : '—'}</td>
        <td class="muted">${escapeHtml(f.info || f.note || f.connectionSize || '—')}</td>
      </tr>`
    )
    .join('\n');

  const perRunCardsHtml = breakdown.runs
    .map((run) => {
      const pieceRows: string[] = [];
      for (const s of run.straights) {
        pieceRows.push(`<tr>
          <td><span class="badge badge-straight">${escapeHtml(t.quantitiesCatStraight)}</span></td>
          <td class="num">${escapeHtml(s.code)}</td>
          <td>${escapeHtml(s.name)}</td>
          <td class="num" dir="ltr">${escapeHtml(s.sizeText)} · ${escapeHtml(s.gaugeLabel)}</td>
          <td class="num strong" dir="ltr">${s.lengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}</td>
          <td class="num accent" dir="ltr">${s.giAreaSqM.toFixed(2)} ${escapeHtml(sqMUnit)}</td>
          <td class="muted">${escapeHtml(s.info || s.sourceLabel)}</td>
        </tr>`);
      }
      for (const r of run.reducers) {
        pieceRows.push(`<tr>
          <td><span class="badge badge-reducer">${escapeHtml(t.quantitiesCatReducer)}</span></td>
          <td class="num">${escapeHtml(r.code)}</td>
          <td>${escapeHtml(t.quantitiesCatReducer)}</td>
          <td class="num" dir="ltr">${escapeHtml(r.fromSizeText)} → ${escapeHtml(r.toSizeText)}</td>
          <td class="num strong" dir="ltr">${r.lengthMeters > 0 ? `${r.lengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}` : '—'}</td>
          <td class="num accent" dir="ltr">${r.giAreaSqM > 0 ? `${r.giAreaSqM.toFixed(2)} ${escapeHtml(sqMUnit)}` : '—'}</td>
          <td class="muted">${escapeHtml(r.alignmentText)}</td>
        </tr>`);
      }
      for (const o of run.offsets) {
        pieceRows.push(`<tr>
          <td><span class="badge badge-offset">${escapeHtml(t.quantitiesCatOffset)}</span></td>
          <td class="num">${escapeHtml(o.code)}</td>
          <td>${escapeHtml(o.directionText)}</td>
          <td class="num" dir="ltr">${escapeHtml(o.sizeText)} · ${escapeHtml(o.depthText)} (2×${o.angleDeg}°)</td>
          <td class="num strong" dir="ltr">${o.travelMeters > 0 ? `${o.travelMeters.toFixed(2)} ${escapeHtml(meterUnit)}` : '—'}</td>
          <td class="num accent" dir="ltr">${o.giAreaSqM > 0 ? `${o.giAreaSqM.toFixed(2)} ${escapeHtml(sqMUnit)}` : '—'}</td>
          <td class="muted">${escapeHtml(o.info)}</td>
        </tr>`);
      }
      for (const e of [...run.elbows, ...run.otherFittings]) {
        pieceRows.push(`<tr>
          <td><span class="badge ${e.category === 'ELBOW' ? 'badge-elbow' : 'badge-other'}">${escapeHtml(e.name)}</span></td>
          <td class="num">${escapeHtml(e.code)}</td>
          <td>${escapeHtml(e.name)}</td>
          <td class="num" dir="ltr">${escapeHtml(e.sizeText)}</td>
          <td class="num" dir="ltr">${e.angleDeg !== undefined ? `${e.angleDeg}°` : '—'}</td>
          <td class="num">—</td>
          <td class="muted">${escapeHtml(e.info || '—')}</td>
        </tr>`);
      }

      return `<details class="run-card q-card" open>
        <summary>
          <div class="run-head">
            <div>
              <span class="run-title">${escapeHtml(run.runName)}</span>
              <span class="run-meta">${escapeHtml(run.systemLabel)} · P${run.pageNumber}</span>
            </div>
            <div class="run-stats" dir="ltr">
              <span>${run.netLengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}</span>
              <span class="accent">${run.totalGiAreaSqM.toFixed(1)} ${escapeHtml(sqMUnit)}</span>
            </div>
          </div>
          ${buildRunBadgesHtml(run, language)}
        </summary>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>${ar ? 'الفئة' : 'Category'}</th>
                <th>#</th>
                <th>${ar ? 'القطعة' : 'Component'}</th>
                <th>${ar ? 'المقاس / التفاصيل' : 'Size / Spec'}</th>
                <th>${ar ? 'الطول / الزاوية' : 'Length / Angle'}</th>
                <th>${ar ? 'صاج GI' : 'GI Area'}</th>
                <th>${ar ? 'ملاحظات' : 'Notes'}</th>
              </tr>
            </thead>
            <tbody>${pieceRows.join('')}</tbody>
          </table>
        </div>
      </details>`;
    })
    .join('\n');

  const htmlContent = `<!DOCTYPE html>
<html lang="${ar ? 'ar' : 'en'}" dir="${dir}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(project.title)} — ${escapeHtml(t.quantitiesTitle)}</title>
  <style>
    :root {
      --bg: #f8fafc;
      --card: #ffffff;
      --border: #cbd5e1;
      --border-soft: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --accent: #0284c7;
      --green: #059669;
      --amber: #d97706;
      --purple: #7c3aed;
      --teal: #0d9488;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      background: var(--bg);
      color: var(--text);
      font-family: system-ui, -apple-system, "Segoe UI", Tahoma, Arial, sans-serif;
      font-size: 13px;
      line-height: 1.5;
    }
    .container { max-width: 1220px; margin: 0 auto; }
    .report-header {
      background: #0f172a;
      color: #f8fafc;
      border-radius: 12px;
      padding: 20px 24px;
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      margin-bottom: 18px;
    }
    .report-header h1 { margin: 0 0 4px; font-size: 20px; }
    .meta-row { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: #cbd5e1; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
      margin-bottom: 18px;
    }
    .kpi-card {
      background: var(--card);
      border: 1px solid var(--border-soft);
      border-radius: 10px;
      padding: 12px 14px;
    }
    .kpi-label { font-size: 11px; color: var(--muted); display: block; margin-bottom: 4px; }
    .kpi-value { font-size: 18px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .toolbar {
      background: var(--card);
      border: 1px solid var(--border-soft);
      border-radius: 10px;
      padding: 12px 14px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 18px;
    }
    .toolbar input {
      flex: 1 1 240px;
      padding: 8px 12px;
      border: 1px solid var(--border);
      border-radius: 8px;
      font-size: 13px;
      color: var(--text);
    }
    .btn-group { display: flex; flex-wrap: wrap; gap: 6px; }
    .btn {
      border: 1px solid var(--border);
      background: #fff;
      color: var(--text);
      padding: 7px 12px;
      border-radius: 8px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn.active { background: #0f172a; color: #fff; border-color: #0f172a; }
    .btn-primary { background: var(--accent); color: #fff; border-color: var(--accent); }
    section.panel {
      background: var(--card);
      border: 1px solid var(--border-soft);
      border-radius: 12px;
      padding: 16px;
      margin-bottom: 18px;
    }
    section.panel h2 {
      margin: 0 0 12px;
      font-size: 15px;
      border-bottom: 1px solid var(--border-soft);
      padding-bottom: 8px;
    }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
    th, td { padding: 8px 10px; border-bottom: 1px solid var(--border-soft); text-align: start; vertical-align: top; }
    th { background: #f1f5f9; color: #334155; font-weight: 700; white-space: nowrap; }
    tr:hover td { background: #f8fafc; }
    .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
    .strong { font-weight: 700; }
    .accent { color: var(--accent); font-weight: 700; }
    .muted { color: var(--muted); }
    .row-title { font-weight: 600; }
    .row-sub { font-size: 11px; color: var(--muted); margin-top: 2px; }
    .type-dot { display: inline-block; width: 9px; height: 9px; border-radius: 50%; margin-inline-end: 6px; vertical-align: middle; }
    .badge-wrap { display: flex; flex-wrap: wrap; gap: 4px; }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 7px;
      border-radius: 6px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid transparent;
    }
    .badge-straight { background: #ecfdf5; color: #065f46; border-color: #a7f3d0; }
    .badge-reducer { background: #e0f2fe; color: #075985; border-color: #bae6fd; }
    .badge-offset { background: #f3e8ff; color: #6b21a8; border-color: #ddd6fe; }
    .badge-elbow { background: #fef3c7; color: #92400e; border-color: #fde68a; }
    .badge-other { background: #f1f5f9; color: #334155; border-color: #cbd5e1; }
    .run-card {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 14px;
      margin-bottom: 12px;
      background: #fff;
      break-inside: avoid;
    }
    .run-card summary { cursor: pointer; list-style: none; margin-bottom: 8px; }
    .run-head { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-bottom: 6px; }
    .run-title { font-size: 14px; font-weight: 700; margin-inline-end: 8px; }
    .run-meta { font-size: 11.5px; color: var(--muted); }
    .run-stats { display: flex; gap: 12px; font-weight: 700; font-size: 13px; }
    .hidden-row { display: none !important; }
    @media print {
      body { background: #fff; padding: 0; }
      .no-print { display: none !important; }
      section.panel, .kpi-card, .run-card { border-color: #94a3b8; box-shadow: none; }
    }
  </style>
</head>
<body>
  <div class="container">
    <header class="report-header">
      <div>
        <h1>${escapeHtml(project.title)} — ${escapeHtml(t.quantitiesTitle)}</h1>
        <div class="meta-row">
          <span>${ar ? 'النطاق:' : 'Scope:'} <b>${escapeHtml(scopeLabel)}</b></span>
          <span>${ar ? 'الوحدة:' : 'Unit:'} <b>${escapeHtml(lenUnit)} (${escapeHtml(dimUnitTag)})</b></span>
          <span>${ar ? 'المقياس:' : 'Scale:'} <b>${escapeHtml(calBadgeText)}</b></span>
          <span>${ar ? 'تاريخ التصدير:' : 'Exported:'} <b>${escapeHtml(exportedAt)}</b></span>
        </div>
      </div>
      <div class="no-print btn-group">
        <button type="button" class="btn btn-primary" onclick="window.print()">${ar ? 'طباعة / حفظ PDF' : 'Print / Save PDF'}</button>
      </div>
    </header>

    <div class="kpi-grid">
      <div class="kpi-card">
        <span class="kpi-label">${escapeHtml(t.quantitiesTotalLength)}</span>
        <span class="kpi-value" style="color:var(--accent)" dir="ltr">${escapeHtml(formatNumeric(summary.totalLength))} ${escapeHtml(lenUnit)}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">${escapeHtml(t.quantitiesTotalArea)}</span>
        <span class="kpi-value" style="color:var(--green)" dir="ltr">${escapeHtml(formatNumeric(summary.totalArea))} ${escapeHtml(areaUnit)}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">${escapeHtml(t.quantitiesCatStraight)}</span>
        <span class="kpi-value" style="color:var(--teal)" dir="ltr">${breakdown.totals.totalStraightLengthMeters.toFixed(2)} ${escapeHtml(meterUnit)}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">${escapeHtml(t.quantitiesTotalGiArea)}</span>
        <span class="kpi-value" style="color:var(--accent)" dir="ltr">${summary.totalDuctGiAreaSqM.toFixed(1)} ${escapeHtml(sqMUnit)}</span>
      </div>
      ${
        summary.totalDuctWeightKg > 0
          ? `<div class="kpi-card">
        <span class="kpi-label">${ar ? 'وزن الصاج (SMACNA)' : 'GI Weight (SMACNA)'}</span>
        <span class="kpi-value" style="color:var(--amber)" dir="ltr">${summary.totalDuctWeightKg.toFixed(1)} kg</span>
      </div>`
          : ''
      }
      <div class="kpi-card">
        <span class="kpi-label">${escapeHtml(t.quantitiesCatReducer)}</span>
        <span class="kpi-value" style="color:var(--accent)" dir="ltr">${breakdown.totals.totalReducerCount}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">${escapeHtml(t.quantitiesCatOffset)}</span>
        <span class="kpi-value" style="color:var(--purple)" dir="ltr">${breakdown.totals.totalOffsetCount}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">${escapeHtml(t.quantitiesCatElbow)}</span>
        <span class="kpi-value" style="color:var(--amber)" dir="ltr">${breakdown.totals.totalElbowCount}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">${escapeHtml(t.quantitiesCatFittings)}</span>
        <span class="kpi-value" dir="ltr">${breakdown.totals.totalOtherFittingsCount}</span>
      </div>
    </div>

    <div class="toolbar no-print">
      <input id="q-search" type="search" placeholder="${escapeHtml(t.quantitiesSearchPlaceholder)}" oninput="filterReport()" />
      <div class="btn-group">
        <button type="button" class="btn active" data-filter="ALL" onclick="setCatFilter('ALL', this)">${escapeHtml(t.quantitiesFilterAll)}</button>
        <button type="button" class="btn" data-filter="DUCT" onclick="setCatFilter('DUCT', this)">${escapeHtml(t.quantitiesFilterDucts)}</button>
        <button type="button" class="btn" data-filter="CLEARANCE" onclick="setCatFilter('CLEARANCE', this)">${escapeHtml(t.quantitiesFilterClearance)}</button>
        <button type="button" class="btn" data-filter="DISTANCE" onclick="setCatFilter('DISTANCE', this)">${escapeHtml(t.typeNames.DISTANCE)}</button>
        <button type="button" class="btn" data-filter="AREA" onclick="setCatFilter('AREA', this)">${escapeHtml(t.typeNames.AREA)}</button>
        <button type="button" class="btn" data-filter="ANGLE" onclick="setCatFilter('ANGLE', this)">${escapeHtml(t.typeNames.ANGLE)}</button>
        <button type="button" class="btn" data-filter="NOTE" onclick="setCatFilter('NOTE', this)">${escapeHtml(t.typeNames.NOTE)}</button>
        <button type="button" class="btn" onclick="toggleAllRuns(true)">${escapeHtml(t.quantitiesExpandAllBtn)}</button>
        <button type="button" class="btn" onclick="toggleAllRuns(false)">${escapeHtml(t.quantitiesCollapseAllBtn)}</button>
      </div>
    </div>

    <section class="panel">
      <h2>${escapeHtml(t.quantitiesTitle)} (${summary.rows.length})</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>${ar ? 'صفحة' : 'Page'}</th>
              <th>${escapeHtml(t.quantitiesColType)}</th>
              <th>${escapeHtml(t.quantitiesColLabel)}</th>
              <th>${escapeHtml(t.quantitiesBreakdownTitle)}</th>
              <th>${ar ? 'الحالة' : 'Status'}</th>
              <th>${escapeHtml(t.layerTagLabel)}</th>
              <th>${escapeHtml(t.quantitiesColPrimary)}</th>
              <th>${ar ? 'صاج GI / الوزن' : 'GI / Weight'}</th>
            </tr>
          </thead>
          <tbody>${mainRowsHtml || `<tr><td colspan="9" class="muted">${escapeHtml(t.quantitiesEmpty)}</td></tr>`}</tbody>
        </table>
      </div>
    </section>

    ${
      breakdown.straights.length > 0
        ? `<section class="panel">
      <h2>${escapeHtml(t.quantitiesHtmlStraightSchedule)} (${breakdown.straights.length})</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${ar ? 'الخط الرئيسي' : 'Main Line'}</th>
              <th>#</th>
              <th>${ar ? 'الاسم' : 'Segment'}</th>
              <th>${ar ? 'المقاس' : 'Size'}</th>
              <th>${ar ? 'الجيج' : 'Gauge'}</th>
              <th>${ar ? 'الطول' : 'Length'}</th>
              <th>${ar ? 'صاج GI' : 'GI Area'}</th>
              <th>EL</th>
              <th>CFM</th>
              <th>${ar ? 'ملاحظات' : 'Notes'}</th>
            </tr>
          </thead>
          <tbody>${straightRowsHtml}</tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      breakdown.reducers.length > 0
        ? `<section class="panel">
      <h2>${escapeHtml(t.quantitiesHtmlReducerSchedule)} (${breakdown.reducers.length})</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${ar ? 'الخط الرئيسي' : 'Main Line'}</th>
              <th>#</th>
              <th>${ar ? 'من مقاس' : 'From Size'}</th>
              <th>${ar ? 'إلى مقاس' : 'To Size'}</th>
              <th>${ar ? 'الطول' : 'Length'}</th>
              <th>${escapeHtml(t.ductReducerAlignLabel)}</th>
              <th>${ar ? 'صاج GI' : 'GI Area'}</th>
              <th>${ar ? 'التفاصيل' : 'Details'}</th>
            </tr>
          </thead>
          <tbody>${reducerRowsHtml}</tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      breakdown.offsets.length > 0
        ? `<section class="panel">
      <h2>${escapeHtml(t.quantitiesHtmlOffsetSchedule)} (${breakdown.offsets.length})</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${ar ? 'الخط الرئيسي' : 'Main Line'}</th>
              <th>#</th>
              <th>${ar ? 'المقاس' : 'Duct Size'}</th>
              <th>${escapeHtml(t.quantitiesOffsetDirLabel)}</th>
              <th>${ar ? 'عمق الأوفست' : 'Offset Depth'}</th>
              <th>${escapeHtml(t.quantitiesOffsetAngleLabel)}</th>
              <th>${escapeHtml(t.quantitiesOffsetTravelLabel)}</th>
              <th>${escapeHtml(t.quantitiesOffsetRunLabel)}</th>
              <th>${ar ? 'صاج GI' : 'GI Area'}</th>
            </tr>
          </thead>
          <tbody>${offsetRowsHtml}</tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      breakdown.elbowsAndFittings.length > 0
        ? `<section class="panel">
      <h2>${escapeHtml(t.quantitiesHtmlElbowSchedule)} (${breakdown.elbowsAndFittings.length})</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${ar ? 'الخط الرئيسي' : 'Main Line'}</th>
              <th>#</th>
              <th>${ar ? 'القطعة / الكوع' : 'Fitting'}</th>
              <th>${ar ? 'المقاس' : 'Size'}</th>
              <th>${ar ? 'الزاوية' : 'Angle'}</th>
              <th>${ar ? 'نصف القطر' : 'Radius (CL / Heel)'}</th>
              <th>${ar ? 'طول القوس' : 'Arc Length'}</th>
              <th>${ar ? 'التفاصيل' : 'Details'}</th>
            </tr>
          </thead>
          <tbody>${elbowRowsHtml}</tbody>
        </table>
      </div>
    </section>`
        : ''
    }

    ${
      breakdown.runs.length > 0
        ? `<section class="panel">
      <h2>${escapeHtml(t.quantitiesBreakdownTitle)} (${breakdown.runs.length})</h2>
      ${perRunCardsHtml}
    </section>`
        : ''
    }

    ${
      summary.ductRunCount > 0
        ? `<section class="panel">
      <h2>${ar ? 'دليل الجيج والوزن المعتمد (SMACNA)' : 'SMACNA Duct Gauge Guideline & Weight Chart'}</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>${ar ? 'أقصى مقاس (م / مم)' : 'Max Duct Side'}</th>
              <th>${ar ? 'الجيج' : 'Gauge'}</th>
              <th>${ar ? 'السماكة (مم)' : 'Thickness (mm)'}</th>
              <th>kg/m²</th>
              <th>lb/ft²</th>
            </tr>
          </thead>
          <tbody>
            ${activeGuideline.rules
              .map((rule) => {
                const spec = SMACNA_GAUGE_CHART[rule.gaugeLabel];
                return `<tr>
                  <td class="num strong" dir="ltr">&le; ${escapeHtml(formatDimMmInMeters(rule.maxDimMm))} m (${rule.maxDimMm} mm)</td>
                  <td class="num strong" dir="ltr">${escapeHtml(rule.gaugeLabel)}</td>
                  <td class="num" dir="ltr">${spec.thicknessMm.toFixed(2)}</td>
                  <td class="num" dir="ltr">${spec.kgPerSqM.toFixed(2)}</td>
                  <td class="num" dir="ltr">${spec.lbPerSqFt.toFixed(3)}</td>
                </tr>`;
              })
              .join('\n')}
            <tr>
              <td class="num strong" dir="ltr">&gt; ${escapeHtml(
                activeGuideline.rules.length > 0
                  ? `${formatDimMmInMeters(activeGuideline.rules[activeGuideline.rules.length - 1].maxDimMm)} m`
                  : '1.25 m'
              )}</td>
              <td class="num strong" dir="ltr">${escapeHtml(activeGuideline.upperGaugeLabel)}</td>
              <td class="num" dir="ltr">${SMACNA_GAUGE_CHART[activeGuideline.upperGaugeLabel].thicknessMm.toFixed(2)}</td>
              <td class="num" dir="ltr">${SMACNA_GAUGE_CHART[activeGuideline.upperGaugeLabel].kgPerSqM.toFixed(2)}</td>
              <td class="num" dir="ltr">${SMACNA_GAUGE_CHART[activeGuideline.upperGaugeLabel].lbPerSqFt.toFixed(3)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div style="margin-top:10px" class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>SMACNA Gauge</th>
              <th>mm</th>
              <th>in</th>
              <th>kg/m²</th>
              <th>lb/ft²</th>
              <th>${ar ? 'الحد الأقصى SMACNA' : 'SMACNA Max Duct'}</th>
            </tr>
          </thead>
          <tbody>
            ${SMACNA_GAUGE_LIST.map(
              (g) => `<tr>
                <td class="num strong" dir="ltr">${escapeHtml(g.gaugeLabel)}</td>
                <td class="num" dir="ltr">${g.thicknessMm.toFixed(2)}</td>
                <td class="num" dir="ltr">${g.thicknessIn.toFixed(4)}</td>
                <td class="num" dir="ltr">${g.kgPerSqM.toFixed(2)}</td>
                <td class="num" dir="ltr">${g.lbPerSqFt.toFixed(3)}</td>
                <td class="num" dir="ltr">&le; ${escapeHtml(formatDimMmInMeters(g.smacnaMaxDimMm))} m</td>
              </tr>`
            ).join('\n')}
          </tbody>
        </table>
      </div>
    </section>`
        : ''
    }
  </div>

  <script>
    var activeCat = 'ALL';
    function setCatFilter(cat, btn) {
      activeCat = cat;
      var buttons = document.querySelectorAll('[data-filter]');
      for (var i = 0; i < buttons.length; i++) buttons[i].classList.remove('active');
      if (btn) btn.classList.add('active');
      filterReport();
    }
    function filterReport() {
      var q = (document.getElementById('q-search').value || '').trim().toLowerCase();
      var rows = document.querySelectorAll('.q-row');
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var cat = row.getAttribute('data-cat') || '';
        var catMatch = activeCat === 'ALL' || cat === activeCat;
        var textMatch = !q || row.textContent.toLowerCase().indexOf(q) !== -1;
        row.classList.toggle('hidden-row', !(catMatch && textMatch));
      }
      var cards = document.querySelectorAll('.q-card');
      for (var j = 0; j < cards.length; j++) {
        var card = cards[j];
        var cardCatOk = activeCat === 'ALL' || activeCat === 'DUCT';
        var cardTextOk = !q || card.textContent.toLowerCase().indexOf(q) !== -1;
        card.classList.toggle('hidden-row', !(cardCatOk && cardTextOk));
      }
    }
    function toggleAllRuns(openState) {
      var cards = document.querySelectorAll('details.run-card');
      for (var i = 0; i < cards.length; i++) cards[i].open = !!openState;
    }
  </script>
</body>
</html>`;

  const safeTitle =
    project.title.replace(/[^\p{L}\p{N}_-]+/gu, '_').replace(/^_+|_+$/g, '') || 'ScaleMeter';

  return {
    htmlContent,
    filename: `${safeTitle}_quantities.html`,
  };
}
