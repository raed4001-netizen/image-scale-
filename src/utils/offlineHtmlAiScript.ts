export interface OfflineHtmlScriptConfig {
  ar: boolean;
  safeTitle: string;
  projectId: string;
  sheetAreaSqM: number;
  sqMUnit: string;
  meterUnit: string;
}

/**
 * Generates the self-contained vanilla JavaScript embedded inside the exported Offline HTML report.
 * Powers normalized bilingual search, multi-dimensional grouping & sorting, interactive Zone tags,
 * the Size & Gauge Matrix with live Waste % sheet calculation, and the 100% free Offline AI Organizer.
 * Strictly zero external URLs and safe for sandboxed / node:vm / file:// execution.
 */
export function buildOfflineHtmlOrganizerAndAiScript(config: OfflineHtmlScriptConfig): string {
  const { ar, safeTitle, projectId, sheetAreaSqM, sqMUnit, meterUnit } = config;
  const safeSheetArea = Number.isFinite(sheetAreaSqM) && sheetAreaSqM > 0 ? sheetAreaSqM : 2.9768;

  const escJson = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

  return `
    var REPORT_LANG = ${ar ? "'ar'" : "'en'"};
    var IS_AR = REPORT_LANG === 'ar';
    var PROJECT_ID = ${escJson(projectId)};
    var STORAGE_KEY = 'scalemeter_offline_' + PROJECT_ID;
    var DEFAULT_SHEET_AREA = ${safeSheetArea.toFixed(4)};
    var SQM_UNIT = ${escJson(sqMUnit)};
    var METER_UNIT = ${escJson(meterUnit)};
    var CSV_WHDL_NAME = ${escJson(`${safeTitle}_whdl.csv`)};
    var CSV_MATRIX_NAME = ${escJson(`${safeTitle}_size_matrix.csv`)};
    var JSON_FILE_NAME = ${escJson(`${safeTitle}_duct_data.json`)};

    var activeCat = 'ALL';
    var activeTab = 'all';
    var collapsedGroups = {};
    var userState = loadUserState();

    function loadUserState() {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          var raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            var parsed = JSON.parse(raw);
            if (parsed && typeof parsed === 'object') {
              return {
                zones: parsed.zones && typeof parsed.zones === 'object' ? parsed.zones : {},
                done: parsed.done && typeof parsed.done === 'object' ? parsed.done : {},
                wastePct: typeof parsed.wastePct === 'number' ? parsed.wastePct : 10,
                sheetArea: typeof parsed.sheetArea === 'number' && parsed.sheetArea > 0 ? parsed.sheetArea : DEFAULT_SHEET_AREA,
                giPricePerKg: typeof parsed.giPricePerKg === 'number' ? parsed.giPricePerKg : 0,
                insPricePerSqM: typeof parsed.insPricePerSqM === 'number' ? parsed.insPricePerSqM : 0
              };
            }
          }
        }
      } catch (e) {}
      return {
        zones: {},
        done: {},
        wastePct: 10,
        sheetArea: DEFAULT_SHEET_AREA,
        giPricePerKg: 0,
        insPricePerSqM: 0
      };
    }

    function saveUserState() {
      try {
        if (typeof localStorage !== 'undefined' && localStorage) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(userState));
        }
      } catch (e) {}
    }

    function getEmbeddedData() {
      var el = document.getElementById('scalemeter-duct-data');
      if (!el) return null;
      try { return JSON.parse(el.textContent || '{}'); } catch (e) { return null; }
    }

    function escHtml(s) {
      return String(s === null || s === undefined ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    var AR_DIGITS = {
      '\\u0660':'0','\\u0661':'1','\\u0662':'2','\\u0663':'3','\\u0664':'4',
      '\\u0665':'5','\\u0666':'6','\\u0667':'7','\\u0668':'8','\\u0669':'9',
      '\\u06F0':'0','\\u06F1':'1','\\u06F2':'2','\\u06F3':'3','\\u06F4':'4',
      '\\u06F5':'5','\\u06F6':'6','\\u06F7':'7','\\u06F8':'8','\\u06F9':'9'
    };

    function normSearch(raw) {
      if (!raw) return '';
      var s = String(raw);
      var out = '';
      for (var i = 0; i < s.length; i++) {
        var ch = s.charAt(i);
        out += AR_DIGITS[ch] || ch;
      }
      return out
        .replace(/[\\u064B-\\u065F\\u0670\\u0640]/g, '')
        .replace(/[أإآ]/g, 'ا')
        .replace(/ى/g, 'ي')
        .replace(/ة/g, 'ه')
        .replace(/ؤ/g, 'و')
        .replace(/ئ/g, 'ي')
        .toLowerCase()
        .replace(/[×*✕✖х]/g, 'x')
        .replace(/[øφΦ]/g, 'ø')
        .replace(/(\\d)\\s*x\\s*(\\d)/g, '$1x$2')
        .replace(/\\s+/g, ' ')
        .trim();
    }

    var SYS_ALIASES = {
      SUPPLY: 'supply تغذيه سبلاي امداد دفع sa sad',
      RETURN: 'return راجع ريتيرن سحب عائد ra rad',
      EXHAUST: 'exhaust طرد عادم اكزوست ea ead',
      FRESH: 'fresh فريش نقي هواء خارجي fa fad oa',
      FLEX: 'flex فليكس مرن',
      MAIN_DUCT: 'main trunk رئيسي ترنك',
      OTHER: 'other اخرى عام'
    };

    var SHAPE_ALIASES = {
      RECTANGULAR: 'rect rectangular مستطيل مربع',
      ROUND: 'round circular دائري مدور حلزوني سبيرال spiral',
      FLEX: 'flex flexible فليكس مرن'
    };

    function getSysDisplay(sys) {
      var mapAr = { SUPPLY: 'تغذية', RETURN: 'راجع', EXHAUST: 'طرد', FRESH: 'فريش', FLEX: 'فليكس', MAIN_DUCT: 'رئيسي', OTHER: 'أخرى' };
      var mapEn = { SUPPLY: 'Supply', RETURN: 'Return', EXHAUST: 'Exhaust', FRESH: 'Fresh Air', FLEX: 'Flex', MAIN_DUCT: 'Main Duct', OTHER: 'Other' };
      return (IS_AR ? mapAr[sys] : mapEn[sys]) || sys || (IS_AR ? 'أخرى' : 'Other');
    }

    function getShapeDisplay(sh) {
      if (sh === 'RECTANGULAR') return IS_AR ? 'مستطيل' : 'Rectangular';
      if (sh === 'ROUND') return IS_AR ? 'دائري' : 'Round';
      if (sh === 'FLEX') return IS_AR ? 'فليكس' : 'Flex';
      return sh || (IS_AR ? 'عام' : 'General');
    }

    function gaugeOrder(g) {
      var m = { '16 Ga': 16, '18 Ga': 18, '20 Ga': 20, '22 Ga': 22, '24 Ga': 24, '26 Ga': 26, 'FLEX': 90 };
      return m[g] || 99;
    }

    function rowSearchHaystack(row) {
      if (!row._cachedBaseHay) {
        var sys = row.getAttribute('data-system') || '';
        var shape = row.getAttribute('data-shape') || '';
        var gauge = row.getAttribute('data-gauge') || '';
        var w = row.getAttribute('data-w-mm') || '';
        var h = row.getAttribute('data-h-mm') || '';
        var d = row.getAttribute('data-d-mm') || '';
        var ew = row.getAttribute('data-end-w-mm') || '';
        var eh = row.getAttribute('data-end-h-mm') || '';
        var page = row.getAttribute('data-page') || '';
        var grp = row.getAttribute('data-group') || '';
        var parts = [
          row.textContent || '',
          sys, SYS_ALIASES[sys] || '',
          shape, SHAPE_ALIASES[shape] || '',
          gauge, gauge.replace(/\\s+/g, ''),
          w && h ? (w + 'x' + h + ' ' + w + ' ' + h) : '',
          ew && eh ? (ew + 'x' + eh) : '',
          d ? ('ø' + d + ' ' + d) : '',
          page ? ('p' + page + ' page' + page) : '',
          grp
        ];
        row._cachedBaseHay = normSearch(parts.join(' '));
      }
      var id = row.getAttribute('data-id') || '';
      var zone = userState.zones[id] || '';
      var doneFlag = id && userState.done[id] ? 'done exported تم منجز' : '';
      var pendingFlag = id && !userState.done[id] && (row.getAttribute('data-cat') === 'DUCT' || row.getAttribute('data-row-kind') === 'run') ? 'pending معلق متبقي' : '';
      return normSearch(row._cachedBaseHay + ' ' + zone + ' ' + doneFlag + ' ' + pendingFlag);
    }

    function rowMaxDimMm(row) {
      var w = parseFloat(row.getAttribute('data-w-mm') || '0') || 0;
      var h = parseFloat(row.getAttribute('data-h-mm') || '0') || 0;
      var d = parseFloat(row.getAttribute('data-d-mm') || '0') || 0;
      var ew = parseFloat(row.getAttribute('data-end-w-mm') || '0') || 0;
      var eh = parseFloat(row.getAttribute('data-end-h-mm') || '0') || 0;
      return Math.max(w, h, d, ew, eh);
    }

    function matchesToken(row, hay, tok) {
      var m = tok.match(/^([><]=?)(\\d+(?:\\.\\d+)?)(mm|m|م|kg|كجم|m2|sqm|م2)?$/);
      if (m) {
        var op = m[1];
        var thr = parseFloat(m[2]);
        var unit = m[3] || '';
        if (!isFinite(thr)) return hay.indexOf(tok) !== -1;
        var actual = 0;
        if (unit === 'kg' || unit === 'كجم') actual = parseFloat(row.getAttribute('data-weight-kg') || '0') || 0;
        else if (unit === 'm2' || unit === 'sqm' || unit === 'م2') actual = parseFloat(row.getAttribute('data-area-sqm') || '0') || 0;
        else if (unit === 'm' || unit === 'م') actual = parseFloat(row.getAttribute('data-l-m') || '0') || 0;
        else if (unit === 'mm') actual = rowMaxDimMm(row);
        else if (thr >= 50) actual = rowMaxDimMm(row);
        else actual = parseFloat(row.getAttribute('data-l-m') || '0') || 0;

        if (op === '>') return actual > thr;
        if (op === '>=') return actual >= thr;
        if (op === '<') return actual > 0 && actual < thr;
        return actual > 0 && actual <= thr;
      }
      if (/^p\\d+$/.test(tok)) {
        var pg = row.getAttribute('data-page') || '';
        return pg ? ('p' + pg === tok) : hay.indexOf(tok) !== -1;
      }
      if (hay.indexOf(tok) !== -1) return true;
      var ga = tok.match(/^(\\d{2})g(?:a)?$/);
      if (ga && hay.indexOf(ga[1] + ' ga') !== -1) return true;
      var noPhi = tok.replace(/^ø/, '');
      if (noPhi !== tok && hay.indexOf(noPhi) !== -1) return true;
      return false;
    }

    function populateFilterSelects() {
      var rows = document.querySelectorAll('table[data-schedule="summary"] tbody tr.q-row, table[data-schedule="straights"] tbody tr.q-row');
      var systems = {};
      var gauges = {};
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var sys = r.getAttribute('data-system');
        if (sys) systems[sys] = true;
        var g = r.getAttribute('data-gauge');
        if (g) gauges[g] = true;
      }
      var sysSel = document.getElementById('f-system');
      if (sysSel && sysSel.options.length <= 1) {
        var sysKeys = ['SUPPLY','RETURN','EXHAUST','FRESH','MAIN_DUCT','FLEX','OTHER'];
        for (var j = 0; j < sysKeys.length; j++) {
          if (systems[sysKeys[j]]) {
            var opt = document.createElement('option');
            opt.value = sysKeys[j];
            opt.textContent = getSysDisplay(sysKeys[j]);
            sysSel.appendChild(opt);
          }
        }
      }
      var gSel = document.getElementById('f-gauge');
      if (gSel && gSel.options.length <= 1) {
        var gList = Object.keys(gauges).sort(function(a, b) {
          var da = gaugeOrder(a) - gaugeOrder(b);
          return da !== 0 ? da : a.localeCompare(b);
        });
        for (var k = 0; k < gList.length; k++) {
          var gOpt = document.createElement('option');
          gOpt.value = gList[k];
          gOpt.textContent = gList[k];
          gSel.appendChild(gOpt);
        }
      }
    }

    function initSummaryRowState() {
      var rows = document.querySelectorAll('table[data-schedule="summary"] tbody tr.q-row');
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        r.setAttribute('data-orig-idx', String(i));
        var id = r.getAttribute('data-id') || '';
        if (!id) continue;
        var zoneInput = r.querySelector('.zone-input');
        if (zoneInput && userState.zones[id]) {
          zoneInput.value = userState.zones[id];
        }
        var statusAttr = r.getAttribute('data-export-status');
        if (statusAttr === 'EXPORTED' && userState.done[id] === undefined) {
          userState.done[id] = true;
        }
        syncRowDoneUi(r);
      }
      var stRows = document.querySelectorAll('table[data-schedule="straights"] tbody tr.q-row');
      for (var j = 0; j < stRows.length; j++) {
        stRows[j].setAttribute('data-orig-idx', String(j));
      }
    }

    function syncRowDoneUi(row) {
      var id = row.getAttribute('data-id') || '';
      var btn = row.querySelector('.done-toggle-btn');
      if (!btn || !id) return;
      var isDone = !!userState.done[id];
      btn.className = 'done-toggle-btn ' + (isDone ? 'status status-ok' : 'status status-warn');
      btn.textContent = isDone ? (IS_AR ? '✓ منجز' : '✓ Done') : (IS_AR ? '◷ معلق' : '◷ Pending');
      btn.setAttribute('aria-pressed', isDone ? 'true' : 'false');
    }

    function toggleRowDone(btn) {
      var id = btn.getAttribute('data-done-for') || '';
      if (!id) return;
      userState.done[id] = !userState.done[id];
      saveUserState();
      var rows = document.querySelectorAll('tr.q-row[data-id="' + id.replace(/"/g, '') + '"]');
      for (var i = 0; i < rows.length; i++) syncRowDoneUi(rows[i]);
      filterReport();
    }

    function onZoneInput(input) {
      var id = input.getAttribute('data-zone-for') || '';
      if (!id) return;
      var val = (input.value || '').trim();
      if (val) userState.zones[id] = val;
      else delete userState.zones[id];
      saveUserState();
      var gSel = document.getElementById('f-group');
      if (gSel && gSel.value === 'ZONE') filterReport();
    }

    function getGroupKeyAndLabel(row, mode) {
      if (mode === 'SYSTEM') {
        var sys = row.getAttribute('data-system');
        if (sys) return { key: 'sys-' + sys, label: getSysDisplay(sys) };
        var cat = row.getAttribute('data-cat');
        return { key: 'sys-other-' + (cat || 'GEN'), label: cat === 'CLEARANCE' ? (IS_AR ? 'فحص الخلوص' : 'Clearances') : (IS_AR ? 'قياسات عامة' : 'General') };
      }
      if (mode === 'GAUGE') {
        var g = row.getAttribute('data-gauge');
        return g ? { key: 'g-' + g, label: (IS_AR ? 'جيج ' : 'Gauge ') + g } : { key: 'g-none', label: IS_AR ? 'بدون جيج / عام' : 'No Gauge / General' };
      }
      if (mode === 'SHAPE') {
        var sh = row.getAttribute('data-shape');
        return sh ? { key: 'sh-' + sh, label: getShapeDisplay(sh) } : { key: 'sh-none', label: IS_AR ? 'غير محدد / عام' : 'General' };
      }
      if (mode === 'GROUP') {
        var grp = row.getAttribute('data-group');
        return grp ? { key: 'grp-' + grp, label: grp } : { key: 'grp-none', label: IS_AR ? 'غير مصنف' : 'Ungrouped' };
      }
      if (mode === 'ZONE') {
        var id = row.getAttribute('data-id') || '';
        var z = id && userState.zones[id] ? userState.zones[id] : '';
        return z ? { key: 'z-' + z.toLowerCase(), label: (IS_AR ? 'منطقة / دفعة: ' : 'Zone / Batch: ') + z } : { key: 'z-none', label: IS_AR ? 'بدون منطقة (Zone)' : 'Unassigned Zone' };
      }
      if (mode === 'STATUS') {
        var rowId = row.getAttribute('data-id') || '';
        var kind = row.getAttribute('data-row-kind') || '';
        if (kind === 'run' || row.getAttribute('data-cat') === 'DUCT') {
          return userState.done[rowId]
            ? { key: 'st-done', label: IS_AR ? '✓ منجز / تم التصدير' : '✓ Done / Exported' }
            : { key: 'st-pend', label: IS_AR ? '◷ معلق / قيد التنفيذ' : '◷ Pending' };
        }
        return { key: 'st-other', label: IS_AR ? 'قياسات وفحوصات أخرى' : 'Other Items' };
      }
      return { key: 'all', label: '' };
    }

    function compareRows(a, b, sortMode) {
      if (sortMode === 'WEIGHT_DESC') {
        var dw = (parseFloat(b.getAttribute('data-weight-kg') || '0') || 0) - (parseFloat(a.getAttribute('data-weight-kg') || '0') || 0);
        if (Math.abs(dw) > 0.01) return dw;
      } else if (sortMode === 'AREA_DESC') {
        var da = (parseFloat(b.getAttribute('data-area-sqm') || '0') || 0) - (parseFloat(a.getAttribute('data-area-sqm') || '0') || 0);
        if (Math.abs(da) > 0.005) return da;
      } else if (sortMode === 'LENGTH_DESC') {
        var dl = (parseFloat(b.getAttribute('data-l-m') || '0') || 0) - (parseFloat(a.getAttribute('data-l-m') || '0') || 0);
        if (Math.abs(dl) > 0.005) return dl;
      } else if (sortMode === 'SIZE_DESC') {
        var ds = rowMaxDimMm(b) - rowMaxDimMm(a);
        if (ds !== 0) return ds;
      } else if (sortMode === 'NAME_ASC') {
        var na = (a.getAttribute('data-run') || a.textContent || '').trim();
        var nb = (b.getAttribute('data-run') || b.textContent || '').trim();
        var c = na.localeCompare(nb, IS_AR ? 'ar' : 'en', { numeric: true });
        if (c !== 0) return c;
      }
      return (parseInt(a.getAttribute('data-orig-idx') || '0', 10)) - (parseInt(b.getAttribute('data-orig-idx') || '0', 10));
    }

    function organizeScheduleTable(tableSelector, groupMode, sortMode) {
      var tbody = document.querySelector(tableSelector + ' tbody');
      if (!tbody) return;
      var oldHeaders = tbody.querySelectorAll('tr.q-group-header');
      for (var h = 0; h < oldHeaders.length; h++) tbody.removeChild(oldHeaders[h]);

      var rowList = [];
      var trs = tbody.querySelectorAll('tr.q-row');
      for (var i = 0; i < trs.length; i++) rowList.push(trs[i]);
      if (rowList.length === 0) return;

      rowList.sort(function(a, b) { return compareRows(a, b, sortMode); });

      if (groupMode === 'NONE') {
        for (var j = 0; j < rowList.length; j++) {
          rowList[j].classList.remove('group-collapsed');
          tbody.appendChild(rowList[j]);
        }
        return;
      }

      var groups = {};
      var order = [];
      for (var k = 0; k < rowList.length; k++) {
        var r = rowList[k];
        var info = getGroupKeyAndLabel(r, groupMode);
        if (!groups[info.key]) {
          groups[info.key] = { key: info.key, label: info.label, rows: [], visCount: 0, visL: 0, visGi: 0, visWt: 0 };
          order.push(info.key);
        }
        var g = groups[info.key];
        g.rows.push(r);
        if (!r.classList.contains('hidden-row')) {
          g.visCount++;
          g.visL += parseFloat(r.getAttribute('data-l-m') || '0') || 0;
          g.visGi += parseFloat(r.getAttribute('data-area-sqm') || '0') || 0;
          g.visWt += parseFloat(r.getAttribute('data-weight-kg') || '0') || 0;
        }
      }

      var colCount = 13;
      var ths = document.querySelectorAll(tableSelector + ' thead th');
      if (ths && ths.length > 0) colCount = ths.length;

      for (var gi = 0; gi < order.length; gi++) {
        var grp = groups[order[gi]];
        if (grp.visCount === 0) {
          for (var hr = 0; hr < grp.rows.length; hr++) tbody.appendChild(grp.rows[hr]);
          continue;
        }
        var isCollapsed = !!collapsedGroups[tableSelector + ':' + grp.key];
        var hdrTr = document.createElement('tr');
        hdrTr.className = 'q-group-header no-print-collapse';
        hdrTr.setAttribute('data-group-key', grp.key);
        var arrow = isCollapsed ? (IS_AR ? '◀' : '▶') : '▼';
        var td = document.createElement('td');
        td.colSpan = colCount;
        td.innerHTML =
          '<button type="button" class="group-toggle-btn" data-tbl="' + escHtml(tableSelector) + '" data-gkey="' + escHtml(grp.key) + '" onclick="toggleGroupCollapse(this)">' +
            '<span class="grp-title">' + arrow + ' ' + escHtml(grp.label) + ' <span class="muted">(' + grp.visCount + ')</span></span>' +
            '<span class="grp-metrics" dir="ltr">' +
              grp.visL.toFixed(2) + ' ' + METER_UNIT + ' · ' +
              grp.visGi.toFixed(1) + ' ' + SQM_UNIT + ' · ' +
              grp.visWt.toFixed(1) + ' kg' +
            '</span>' +
          '</button>';
        hdrTr.appendChild(td);
        tbody.appendChild(hdrTr);

        for (var ri = 0; ri < grp.rows.length; ri++) {
          grp.rows[ri].classList.toggle('group-collapsed', isCollapsed);
          tbody.appendChild(grp.rows[ri]);
        }
      }
    }

    function toggleGroupCollapse(btn) {
      var tbl = btn.getAttribute('data-tbl') || '';
      var key = btn.getAttribute('data-gkey') || '';
      var full = tbl + ':' + key;
      collapsedGroups[full] = !collapsedGroups[full];
      filterReport();
    }

    function setReportTab(tab, btn) {
      activeTab = tab || 'all';
      var tBtns = document.querySelectorAll('[data-tab-btn]');
      for (var i = 0; i < tBtns.length; i++) {
        tBtns[i].classList.toggle('active', tBtns[i].getAttribute('data-tab-btn') === activeTab);
      }
      var sections = document.querySelectorAll('.report-section');
      for (var j = 0; j < sections.length; j++) {
        var sec = sections[j];
        var secName = sec.getAttribute('data-section') || '';
        var hide = activeTab === 'matrix'
          ? secName !== 'matrix'
          : (activeTab !== 'all' && secName !== activeTab);
        sec.classList.toggle('tab-hidden', hide);
      }
      if (activeTab === 'matrix' || activeTab === 'all') {
        renderMatrixTab();
      }
    }

    function setCatFilter(cat, btn) {
      activeCat = cat;
      var buttons = document.querySelectorAll('[data-filter]');
      for (var i = 0; i < buttons.length; i++) {
        buttons[i].classList.toggle('active', buttons[i].getAttribute('data-filter') === cat);
      }
      filterReport();
    }

    function resetAllFilters() {
      var s = document.getElementById('q-search');
      if (s) s.value = '';
      var fs = document.getElementById('f-system');
      if (fs) fs.value = 'ALL';
      var fsh = document.getElementById('f-shape');
      if (fsh) fsh.value = 'ALL';
      var fg = document.getElementById('f-gauge');
      if (fg) fg.value = 'ALL';
      var fgrp = document.getElementById('f-group');
      if (fgrp) fgrp.value = 'NONE';
      var fsort = document.getElementById('f-sort');
      if (fsort) fsort.value = 'DEFAULT';
      collapsedGroups = {};
      setCatFilter('ALL');
    }

    function filterReport() {
      var searchEl = document.getElementById('q-search');
      var qNorm = normSearch(searchEl ? searchEl.value : '');
      var tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
      var sysF = (document.getElementById('f-system') || {}).value || 'ALL';
      var shapeF = (document.getElementById('f-shape') || {}).value || 'ALL';
      var gaugeF = (document.getElementById('f-gauge') || {}).value || 'ALL';
      var groupMode = (document.getElementById('f-group') || {}).value || 'NONE';
      var sortMode = (document.getElementById('f-sort') || {}).value || 'DEFAULT';

      var rows = document.querySelectorAll('.q-row');
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var cat = row.getAttribute('data-cat') || '';
        var rowSys = row.getAttribute('data-system') || '';
        var rowShape = row.getAttribute('data-shape') || '';
        var rowGauge = row.getAttribute('data-gauge') || '';

        var catMatch = activeCat === 'ALL' || cat === activeCat;
        var sysMatch = sysF === 'ALL' || rowSys === sysF;
        var shapeMatch = shapeF === 'ALL' || rowShape === shapeF;
        var gaugeMatch = gaugeF === 'ALL' || rowGauge === gaugeF;

        var textMatch = true;
        if (tokens.length > 0) {
          var hay = rowSearchHaystack(row);
          for (var t = 0; t < tokens.length; t++) {
            if (!matchesToken(row, hay, tokens[t])) {
              textMatch = false;
              break;
            }
          }
        }
        row.classList.toggle('hidden-row', !(catMatch && sysMatch && shapeMatch && gaugeMatch && textMatch));
      }

      var cards = document.querySelectorAll('.q-card');
      for (var j = 0; j < cards.length; j++) {
        var card = cards[j];
        var cardCatOk = activeCat === 'ALL' || activeCat === 'DUCT';
        var cardSysOk = sysF === 'ALL' || (card.getAttribute('data-system') || '') === sysF;
        var cardShapeOk = shapeF === 'ALL' || (card.getAttribute('data-shape') || '') === shapeF;
        var cardGaugeOk = gaugeF === 'ALL' || (card.getAttribute('data-gauge') || '') === gaugeF;
        var cardTextOk = true;
        if (tokens.length > 0) {
          var cHay = normSearch((card.textContent || '') + ' ' + (card.getAttribute('data-system') || '') + ' ' + (card.getAttribute('data-gauge') || ''));
          for (var ct = 0; ct < tokens.length; ct++) {
            if (cHay.indexOf(tokens[ct]) === -1) { cardTextOk = false; break; }
          }
        }
        card.classList.toggle('hidden-row', !(cardCatOk && cardSysOk && cardShapeOk && cardGaugeOk && cardTextOk));
      }

      organizeScheduleTable('table[data-schedule="summary"]', groupMode, sortMode);
      organizeScheduleTable('table[data-schedule="straights"]', groupMode === 'ZONE' || groupMode === 'STATUS' ? 'SYSTEM' : groupMode, sortMode);
      updateFilteredSubtotals();
      renderMatrixTab();
    }

    function updateFilteredSubtotals() {
      var summaryRows = document.querySelectorAll('table[data-schedule="summary"] tbody tr.q-row');
      var visCount = 0;
      var totalCount = summaryRows.length;
      var sumL = 0;
      var sumGi = 0;
      var sumWt = 0;
      var sumSheets = 0;
      for (var i = 0; i < summaryRows.length; i++) {
        var r = summaryRows[i];
        if (r.classList.contains('hidden-row')) continue;
        visCount++;
        sumL += parseFloat(r.getAttribute('data-l-m') || '0') || 0;
        sumGi += parseFloat(r.getAttribute('data-area-sqm') || '0') || 0;
        sumWt += parseFloat(r.getAttribute('data-weight-kg') || '0') || 0;
        sumSheets += parseFloat(r.getAttribute('data-sheets') || '0') || 0;
      }
      var bar = document.getElementById('filtered-subtotals-bar');
      if (bar) {
        bar.innerHTML =
          '<span>' + (IS_AR ? 'الظاهر: ' : 'Showing: ') + '<b>' + visCount + '</b> / ' + totalCount + '</span>' +
          '<span dir="ltr">L: <b>' + sumL.toFixed(2) + ' ' + METER_UNIT + '</b></span>' +
          '<span dir="ltr">GI: <b>' + sumGi.toFixed(1) + ' ' + SQM_UNIT + '</b></span>' +
          '<span dir="ltr">' + (IS_AR ? 'الوزن: ' : 'Wt: ') + '<b>' + sumWt.toFixed(1) + ' kg</b></span>' +
          '<span dir="ltr">' + (IS_AR ? 'الألواح: ' : 'Sheets: ') + '<b>' + Math.ceil(sumSheets) + '</b></span>';
      }
    }

    function computeSizeGaugeMatrix(wastePct, sheetAreaSqM, sysF, shapeF, gaugeF, searchQ) {
      var data = getEmbeddedData();
      if (!data) return { rows: [], gauges: [], totals: { count: 0, lengthM: 0, giSqM: 0, grossSqM: 0, insSqM: 0, weightKg: 0, sheets: 0 } };
      var factor = 1 + Math.max(0, wastePct || 0) / 100;
      var shArea = sheetAreaSqM && sheetAreaSqM > 0 ? sheetAreaSqM : DEFAULT_SHEET_AREA;
      var dimUnit = (data.project && data.project.ductDimUnit) || 'mm';
      var qTokens = searchQ ? normSearch(searchQ).split(' ').filter(Boolean) : [];

      var buckets = {};
      var gaugeMap = {};
      var runCovered = {};
      var items = [];

      var straights = data.straights || [];
      for (var i = 0; i < straights.length; i++) {
        var s = straights[i];
        runCovered[s.runId] = true;
        items.push({
          runName: s.runName,
          system: s.system || 'SUPPLY',
          shape: s.shape || 'RECTANGULAR',
          w: s.widthMm,
          h: s.heightMm,
          d: s.diameterMm,
          gauge: s.gauge || '24 Ga',
          lengthM: s.lengthM || 0,
          giSqM: s.giAreaSqM || 0,
          insSqM: s.insulationSqM || 0,
          weightKg: s.weightKg || 0
        });
      }
      var runs = data.runs || [];
      for (var j = 0; j < runs.length; j++) {
        var r = runs[j];
        if (runCovered[r.id]) continue;
        items.push({
          runName: r.runName,
          system: r.system || 'SUPPLY',
          shape: r.shape || 'RECTANGULAR',
          w: r.widthMm,
          h: r.heightMm,
          d: r.diameterMm,
          gauge: r.gaugeLabel || '24 Ga',
          lengthM: r.lengthM || 0,
          giSqM: r.giAreaSqM || 0,
          insSqM: r.insulationSqM || 0,
          weightKg: r.weightKg || 0
        });
      }

      var tot = { count: 0, lengthM: 0, giSqM: 0, grossSqM: 0, insSqM: 0, weightKg: 0, sheets: 0 };

      for (var k = 0; k < items.length; k++) {
        var it = items[k];
        if (sysF && sysF !== 'ALL' && it.system !== sysF) continue;
        if (shapeF && shapeF !== 'ALL' && it.shape !== shapeF) continue;
        if (gaugeF && gaugeF !== 'ALL' && it.gauge !== gaugeF) continue;

        var sizeTxt = '—';
        if ((it.shape === 'ROUND' || it.shape === 'FLEX') && it.d) {
          sizeTxt = 'Ø' + Math.round(dimUnit === 'cm' ? it.d / 10 : it.d);
        } else if (it.w) {
          var hv = it.h || it.w;
          sizeTxt = Math.round(dimUnit === 'cm' ? it.w / 10 : it.w) + '×' + Math.round(dimUnit === 'cm' ? hv / 10 : hv);
        }

        if (qTokens.length > 0) {
          var mHay = normSearch([it.runName, it.system, SYS_ALIASES[it.system] || '', it.shape, SHAPE_ALIASES[it.shape] || '', sizeTxt, it.gauge, it.gauge.replace(/\\s+/g, '')].join(' '));
          var ok = true;
          for (var qt = 0; qt < qTokens.length; qt++) {
            if (qTokens[qt].charAt(0) === '>' || qTokens[qt].charAt(0) === '<') continue;
            if (mHay.indexOf(qTokens[qt]) === -1) { ok = false; break; }
          }
          if (!ok) continue;
        }

        var key = it.system + '|' + it.shape + '|' + sizeTxt + '|' + it.gauge;
        if (!buckets[key]) {
          buckets[key] = {
            key: key,
            system: it.system,
            shape: it.shape,
            sizeText: sizeTxt,
            gauge: it.gauge,
            count: 0,
            lengthM: 0,
            giSqM: 0,
            grossSqM: 0,
            insSqM: 0,
            weightKg: 0,
            sheets: 0
          };
        }
        var b = buckets[key];
        b.count += 1;
        b.lengthM += it.lengthM;
        b.giSqM += it.giSqM;
        b.grossSqM += it.giSqM * factor;
        b.insSqM += it.insSqM;
        b.weightKg += it.weightKg * factor;
        b.sheets = (b.grossSqM / shArea);

        if (!gaugeMap[it.gauge]) {
          gaugeMap[it.gauge] = { gauge: it.gauge, count: 0, lengthM: 0, giSqM: 0, grossSqM: 0, weightKg: 0, sheets: 0 };
        }
        var gm = gaugeMap[it.gauge];
        gm.count += 1;
        gm.lengthM += it.lengthM;
        gm.giSqM += it.giSqM;
        gm.grossSqM += it.giSqM * factor;
        gm.weightKg += it.weightKg * factor;
        gm.sheets = Math.ceil(gm.grossSqM / shArea);

        tot.count += 1;
        tot.lengthM += it.lengthM;
        tot.giSqM += it.giSqM;
        tot.grossSqM += it.giSqM * factor;
        tot.insSqM += it.insSqM;
        tot.weightKg += it.weightKg * factor;
      }

      var rows = Object.keys(buckets).map(function(k) { return buckets[k]; }).sort(function(a, b) {
        return Math.abs(b.weightKg - a.weightKg) > 0.05 ? b.weightKg - a.weightKg : b.lengthM - a.lengthM;
      });
      var gauges = Object.keys(gaugeMap).map(function(k) { return gaugeMap[k]; }).sort(function(a, b) {
        var da = gaugeOrder(a.gauge) - gaugeOrder(b.gauge);
        return da !== 0 ? da : a.gauge.localeCompare(b.gauge);
      });
      tot.sheets = Math.ceil(tot.grossSqM / shArea);
      return { rows: rows, gauges: gauges, totals: tot };
    }

    function renderMatrixTab() {
      var gaugeWrap = document.getElementById('mx-gauge-summary');
      var tbody = document.getElementById('mx-size-tbody');
      if (!gaugeWrap || !tbody) return;
      var wEl = document.getElementById('mx-waste');
      var sEl = document.getElementById('mx-sheet-area');
      if (wEl) userState.wastePct = Math.max(0, Math.min(50, parseFloat(wEl.value) || 0));
      if (sEl) {
        var sv = parseFloat(sEl.value);
        if (sv > 0.1) userState.sheetArea = sv;
      }
      saveUserState();

      var sysF = (document.getElementById('f-system') || {}).value || 'ALL';
      var shapeF = (document.getElementById('f-shape') || {}).value || 'ALL';
      var gaugeF = (document.getElementById('f-gauge') || {}).value || 'ALL';
      var searchQ = (document.getElementById('q-search') || {}).value || '';

      var res = computeSizeGaugeMatrix(userState.wastePct, userState.sheetArea, sysF, shapeF, gaugeF, searchQ);

      if (res.gauges.length === 0) {
        gaugeWrap.innerHTML = '<div class="muted">' + (IS_AR ? 'لا توجد مقاسات دكت مطابقة للفلتر الحالي.' : 'No duct sizes match the active filters.') + '</div>';
        tbody.innerHTML = '<tr><td colspan="9" class="muted">' + (IS_AR ? 'لا توجد بيانات' : 'No data') + '</td></tr>';
        return;
      }

      var gHtml = '';
      for (var i = 0; i < res.gauges.length; i++) {
        var g = res.gauges[i];
        gHtml += '<div class="mx-gauge-card">' +
          '<div class="mx-g-title" dir="ltr">' + escHtml(g.gauge) + ' <span class="muted">(' + g.count + ')</span></div>' +
          '<div class="mx-g-nums" dir="ltr"><span>' + g.lengthM.toFixed(1) + ' ' + METER_UNIT + '</span> · <b>' + g.grossSqM.toFixed(1) + ' ' + SQM_UNIT + '</b> · ' + g.weightKg.toFixed(1) + ' kg · <b>' + g.sheets + ' sh</b></div>' +
        '</div>';
      }
      gHtml += '<div class="mx-gauge-card mx-gauge-total">' +
        '<div class="mx-g-title">' + (IS_AR ? 'الإجمالي (+ ' + userState.wastePct + '% هالك)' : 'Total (+ ' + userState.wastePct + '% waste)') + '</div>' +
        '<div class="mx-g-nums" dir="ltr"><span>' + res.totals.lengthM.toFixed(1) + ' ' + METER_UNIT + '</span> · <b>' + res.totals.grossSqM.toFixed(1) + ' ' + SQM_UNIT + '</b> · ' + res.totals.weightKg.toFixed(1) + ' kg · <b>' + res.totals.sheets + ' sh</b></div>' +
      '</div>';
      gaugeWrap.innerHTML = gHtml;

      var rHtml = '';
      for (var j = 0; j < res.rows.length; j++) {
        var r = res.rows[j];
        rHtml += '<tr class="mx-row" data-size-pick="' + escHtml(r.sizeText.replace('Ø', '')) + '" onclick="filterByMatrixSize(this)">' +
          '<td><b>' + escHtml(getSysDisplay(r.system)) + '</b></td>' +
          '<td class="muted">' + escHtml(getShapeDisplay(r.shape)) + '</td>' +
          '<td class="strong" dir="ltr">' + escHtml(r.sizeText) + '</td>' +
          '<td class="num" dir="ltr">' + escHtml(r.gauge) + '</td>' +
          '<td class="num">' + r.count + '</td>' +
          '<td class="num strong" dir="ltr">' + r.lengthM.toFixed(2) + '</td>' +
          '<td class="num accent" dir="ltr">' + r.grossSqM.toFixed(2) + '</td>' +
          '<td class="num strong" dir="ltr">' + r.weightKg.toFixed(1) + '</td>' +
          '<td class="num" dir="ltr">' + Math.ceil(r.sheets) + '</td>' +
        '</tr>';
      }
      tbody.innerHTML = rHtml;
    }

    function filterByMatrixSize(tr) {
      var sz = tr.getAttribute('data-size-pick') || '';
      if (!sz) return;
      var sEl = document.getElementById('q-search');
      if (sEl) sEl.value = sz;
      setReportTab('summary');
      filterReport();
    }

    function exportMatrixCsv() {
      var sysF = (document.getElementById('f-system') || {}).value || 'ALL';
      var shapeF = (document.getElementById('f-shape') || {}).value || 'ALL';
      var gaugeF = (document.getElementById('f-gauge') || {}).value || 'ALL';
      var searchQ = (document.getElementById('q-search') || {}).value || '';
      var res = computeSizeGaugeMatrix(userState.wastePct, userState.sheetArea, sysF, shapeF, gaugeF, searchQ);
      var lines = [];
      lines.push(['System','Shape','Size','Gauge','Pieces','Length_m','Net_GI_m2','Gross_GI_m2_With_Waste','Weight_kg_With_Waste','Est_Sheets'].map(csvEsc).join(','));
      for (var i = 0; i < res.rows.length; i++) {
        var r = res.rows[i];
        lines.push([r.system, r.shape, r.sizeText, r.gauge, r.count, r.lengthM.toFixed(2), r.giSqM.toFixed(2), r.grossSqM.toFixed(2), r.weightKg.toFixed(1), Math.ceil(r.sheets)].map(csvEsc).join(','));
      }
      triggerDownload('\\uFEFF' + lines.join('\\r\\n'), 'text/csv;charset=utf-8;', CSV_MATRIX_NAME);
    }

    /* ==================== FREE OFFLINE AI ORGANIZER ==================== */
    function toggleAiPanel() {
      var panel = document.getElementById('offline-ai-panel');
      var btn = document.getElementById('btn-ai-toggle');
      if (!panel) return;
      var hidden = panel.classList.toggle('tab-hidden');
      if (btn) btn.classList.toggle('active', !hidden);
    }

    function askAiQuick(promptText) {
      var input = document.getElementById('ai-prompt-input');
      if (input) input.value = promptText;
      runOfflineAiQuery(promptText);
    }

    function updateAiCostLive() {
      var giEl = document.getElementById('ai-gi-price');
      var insEl = document.getElementById('ai-ins-price');
      if (giEl) userState.giPricePerKg = parseFloat(giEl.value) || 0;
      if (insEl) userState.insPricePerSqM = parseFloat(insEl.value) || 0;
      saveUserState();
      var data = getEmbeddedData();
      if (!data) return;
      var mxCost = computeSizeGaugeMatrix(userState.wastePct, userState.sheetArea, 'ALL', 'ALL', 'ALL', '');
      var grossKg = mxCost.totals.weightKg;
      var insSqM = (data.summary && data.summary.totalInsulationSqM) || 0;
      var giTotalCost = userState.giPricePerKg > 0 ? grossKg * userState.giPricePerKg : 0;
      var insTotalCost = userState.insPricePerSqM > 0 ? insSqM * userState.insPricePerSqM : 0;
      var grand = giTotalCost + insTotalCost;
      var resEl = document.getElementById('ai-cost-result');
      if (resEl) {
        if (userState.giPricePerKg > 0 || userState.insPricePerSqM > 0) {
          resEl.className = 'accent';
          resEl.innerHTML = '<b>' + (IS_AR ? 'إجمالي التكلفة التقديرية للمواد: ' : 'Estimated Material Total: ') + grand.toFixed(2) + '</b> (' + (IS_AR ? 'صاج: ' : 'GI: ') + giTotalCost.toFixed(2) + (userState.insPricePerSqM > 0 ? ' + ' + (IS_AR ? 'عزل: ' : 'Ins: ') + insTotalCost.toFixed(2) : '') + ')';
        } else {
          resEl.className = 'muted';
          resEl.textContent = IS_AR ? 'أدخل سعر الكيلو أعلاه أو اكتب مثلاً: "سعر الكيلو 12"' : 'Enter GI price/kg above or type e.g. "price 12"';
        }
      }
    }

    function runOfflineAiPrompt() {
      var input = document.getElementById('ai-prompt-input');
      var q = input ? (input.value || '').trim() : '';
      if (!q) {
        q = IS_AR ? 'ملخص وتنظيم المشروع' : 'project summary & audit';
      }
      runOfflineAiQuery(q);
    }

    function applyAiPreset(opts) {
      if (opts.system !== undefined) {
        var fs = document.getElementById('f-system');
        if (fs) fs.value = opts.system;
      }
      if (opts.shape !== undefined) {
        var fsh = document.getElementById('f-shape');
        if (fsh) fsh.value = opts.shape;
      }
      if (opts.gauge !== undefined) {
        var fg = document.getElementById('f-gauge');
        if (fg) fg.value = opts.gauge;
      }
      if (opts.group !== undefined) {
        var fgrp = document.getElementById('f-group');
        if (fgrp) fgrp.value = opts.group;
      }
      if (opts.sort !== undefined) {
        var fsort = document.getElementById('f-sort');
        if (fsort) fsort.value = opts.sort;
      }
      if (opts.search !== undefined) {
        var qs = document.getElementById('q-search');
        if (qs) qs.value = opts.search;
      }
      if (opts.cat !== undefined) {
        activeCat = opts.cat;
        var buttons = document.querySelectorAll('[data-filter]');
        for (var i = 0; i < buttons.length; i++) {
          buttons[i].classList.toggle('active', buttons[i].getAttribute('data-filter') === activeCat);
        }
      }
      if (opts.tab) setReportTab(opts.tab);
      filterReport();
    }

    function applyAutoSuggestedZones() {
      var data = getEmbeddedData();
      if (!data || !data.runs) return;
      for (var i = 0; i < data.runs.length; i++) {
        var r = data.runs[i];
        if (userState.zones[r.id]) continue;
        var zone = r.groupName || '';
        if (!zone && r.runName) {
          var m = String(r.runName).match(/^([A-Za-z0-9\\u0600-\\u06FF]+-[A-Za-z0-9]+|[A-Za-z]+[0-9]+)/);
          if (m) zone = m[1].toUpperCase();
        }
        if (!zone) zone = 'P' + (r.pageNumber || 1) + '-' + getSysDisplay(r.system);
        userState.zones[r.id] = zone;
      }
      saveUserState();
      var rows = document.querySelectorAll('table[data-schedule="summary"] tbody tr.q-row');
      for (var j = 0; j < rows.length; j++) {
        var id = rows[j].getAttribute('data-id') || '';
        var zIn = rows[j].querySelector('.zone-input');
        if (zIn && userState.zones[id]) zIn.value = userState.zones[id];
      }
      applyAiPreset({ group: 'ZONE', tab: 'summary' });
    }

    function computeVisibleAudit() {
      var data = getEmbeddedData();
      if (!data) return { clashes: [], highAspect: [], zeroLen: [], pending: [], missingZone: [] };
      var clashes = [];
      var clrs = data.clearances || [];
      for (var i = 0; i < clrs.length; i++) {
        if (clrs[i].status === 'CLASH' || clrs[i].status === 'WARN') clashes.push(clrs[i]);
      }
      var highAspect = [];
      var straights = data.straights || [];
      for (var j = 0; j < straights.length; j++) {
        var s = straights[j];
        if (s.shape === 'RECTANGULAR' && s.widthMm > 0 && s.heightMm > 0) {
          var ratio = Math.max(s.widthMm, s.heightMm) / Math.min(s.widthMm, s.heightMm);
          if (ratio > 4.0) highAspect.push({ runName: s.runName, size: s.widthMm + 'x' + s.heightMm, ratio: ratio });
        }
      }
      var zeroLen = [];
      var pending = [];
      var missingZone = [];
      var runs = data.runs || [];
      for (var k = 0; k < runs.length; k++) {
        var r = runs[k];
        if (!r.lengthM || r.lengthM <= 0) zeroLen.push(r.runName);
        if (!userState.done[r.id] && r.exportStatus !== 'EXPORTED') pending.push(r.runName);
        if (!userState.zones[r.id]) missingZone.push(r.runName);
      }
      return { clashes: clashes, highAspect: highAspect, zeroLen: zeroLen, pending: pending, missingZone: missingZone };
    }

    function evaluateOfflineAiResponse(rawQuery) {
      var data = getEmbeddedData();
      var q = normSearch(rawQuery);
      var outEl = document.getElementById('ai-output');
      if (!data) {
        return { title: 'Error', bodyHtml: '<p>No embedded project data found.</p>', actions: [] };
      }

      var hasWord = function(arr) {
        for (var i = 0; i < arr.length; i++) {
          if (q.indexOf(normSearch(arr[i])) !== -1) return true;
        }
        return false;
      };

      // 1. Auto-zone suggestion / organization
      if (hasWord(['زون', 'زونات', 'تنظيم تلقائي', 'auto zone', 'suggest zone', 'auto organize', 'قسم زون'])) {
        var sampleMap = {};
        var runs = data.runs || [];
        for (var i = 0; i < runs.length; i++) {
          var r = runs[i];
          var z = userState.zones[r.id] || r.groupName || ('P' + (r.pageNumber || 1) + '-' + getSysDisplay(r.system));
          sampleMap[z] = (sampleMap[z] || 0) + 1;
        }
        var zHtml = '<ul class="ai-list">';
        var zKeys = Object.keys(sampleMap);
        for (var zi = 0; zi < zKeys.length; zi++) {
          zHtml += '<li><b>' + escHtml(zKeys[zi]) + '</b>: ' + sampleMap[zKeys[zi]] + (IS_AR ? ' خط' : ' runs') + '</li>';
        }
        zHtml += '</ul>';
        return {
          title: IS_AR ? 'اقتراح تقسيم المناطق (Zones) وتنظيم الجدول' : 'Smart Zone & Batch Organization Plan',
          bodyHtml: '<p>' + (IS_AR ? 'بناءً على الصفحات والأنظمة والمجموعات، يمكن توزيع الخطوط على المناطق التالية:' : 'Based on pages, systems, and group codes, runs organize cleanly into:') + '</p>' + zHtml,
          actions: [
            { label: IS_AR ? 'تطبيق التقسيم تلقائياً' : 'Apply Zones & Group Table', fn: 'applyAutoSuggestedZones()' },
            { label: IS_AR ? 'تجميع حسب النظام' : 'Group by System', fn: "applyAiPreset({group:'SYSTEM',tab:'summary'})" }
          ]
        };
      }

      // 2. Audit / clashes / issues
      if (hasWord(['فحص', 'مراجع', 'تعارض', 'مشاكل', 'اخطاء', 'عيب', 'audit', 'issue', 'clash', 'check', 'aspect', 'problem', 'warn'])) {
        var aud = computeVisibleAudit();
        var items = [];
        if (aud.clashes.length > 0) {
          items.push('<li class="status-clash"><b>' + (IS_AR ? 'تعارضات خلوص (' + aud.clashes.length + '): ' : 'Clearance Clashes/Warnings (' + aud.clashes.length + '): ') + '</b>' +
            aud.clashes.slice(0, 4).map(function(c) {
              return escHtml(c.sourceLabel + ' ↔ ' + c.targetLabel + (c.fixNote ? ' (' + c.fixNote + ')' : ''));
            }).join(' · ') + '</li>');
        } else {
          items.push('<li class="status-ok">' + (IS_AR ? '✓ لا توجد تعارضات خلوص مسجلة.' : '✓ Zero clearance clashes detected.') + '</li>');
        }
        if (aud.highAspect.length > 0) {
          items.push('<li class="status-warn"><b>' + (IS_AR ? 'نسبة عرض/ارتفاع عالية (>4:1): ' : 'High Aspect Ratio >4:1 (' + aud.highAspect.length + '): ') + '</b>' +
            aud.highAspect.slice(0, 4).map(function(a) { return escHtml(a.runName + ' [' + a.size + ', ' + a.ratio.toFixed(1) + ':1]'); }).join(' · ') + '</li>');
        }
        if (aud.zeroLen.length > 0) {
          items.push('<li class="status-warn"><b>' + (IS_AR ? 'بنود بطول صفر (' + aud.zeroLen.length + '): ' : 'Zero-Length Runs (' + aud.zeroLen.length + '): ') + '</b>' + escHtml(aud.zeroLen.slice(0, 3).join(', ')) + '</li>');
        }
        items.push('<li>' + (IS_AR ? 'خطوط قيد الانتظار (Pending): ' : 'Pending Export Runs: ') + '<b>' + aud.pending.length + '</b>' +
          (aud.missingZone.length > 0 ? (IS_AR ? ' · بدون Zone: <b>' + aud.missingZone.length + '</b>' : ' · Unassigned Zone: <b>' + aud.missingZone.length + '</b>') : '') + '</li>');

        var acts = [];
        if (aud.clashes.length > 0) acts.push({ label: IS_AR ? 'عرض التعارضات فقط' : 'Filter Clearances', fn: "applyAiPreset({cat:'CLEARANCE',tab:'summary'})" });
        if (aud.pending.length > 0) acts.push({ label: IS_AR ? 'عرض المعلق فقط' : 'Filter Pending', fn: "applyAiPreset({search:'pending',group:'STATUS',tab:'summary'})" });
        acts.push({ label: IS_AR ? 'إلغاء الفلاتر' : 'Reset Filters', fn: 'resetAllFilters()' });

        return {
          title: IS_AR ? 'تقرير الفحص الهندسي الفوري' : 'Instant Engineering & Quality Audit',
          bodyHtml: '<ul class="ai-list">' + items.join('') + '</ul>',
          actions: acts
        };
      }

      // 3. Material Cost & Budget Estimator
      if (hasWord(['تكلف', 'سعر', 'تسعير', 'ميزان', 'كيلو', 'cost', 'price', 'budget', 'estimate'])) {
        var giPrice = userState.giPricePerKg;
        var insPrice = userState.insPricePerSqM;
        var pMatch = q.match(/(\\d+(?:\\.\\d+)?)/);
        if (pMatch && !hasWord(['%', 'هالك', 'waste'])) {
          giPrice = parseFloat(pMatch[1]);
          userState.giPricePerKg = giPrice;
          saveUserState();
        }
        var wasteP = userState.wastePct;
        var wMatch = q.match(/(\\d+(?:\\.\\d+)?)\\s*%/);
        if (wMatch) wasteP = parseFloat(wMatch[1]);

        var mxCost = computeSizeGaugeMatrix(wasteP, userState.sheetArea, 'ALL', 'ALL', 'ALL', '');
        var netKg = (data.summary && data.summary.totalWeightKg) || 0;
        var grossKg = mxCost.totals.weightKg;
        var insSqM = (data.summary && data.summary.totalInsulationSqM) || 0;
        var giTotalCost = giPrice > 0 ? grossKg * giPrice : 0;
        var insTotalCost = insPrice > 0 ? insSqM * insPrice : 0;
        var grand = giTotalCost + insTotalCost;

        var costHtml =
          '<div class="ai-mini-inputs">' +
            '<label>' + (IS_AR ? 'سعر الكيلو (GI): ' : 'GI / kg: ') + '<input id="ai-gi-price" type="number" min="0" step="0.5" value="' + giPrice + '" oninput="updateAiCostLive()" /></label>' +
            '<label>' + (IS_AR ? 'سعر العزل/م²: ' : 'Insul / m²: ') + '<input id="ai-ins-price" type="number" min="0" step="0.5" value="' + insPrice + '" oninput="updateAiCostLive()" /></label>' +
          '</div>' +
          '<ul class="ai-list">' +
            '<li>' + (IS_AR ? 'الوزن الصافي: ' : 'Net GI Weight: ') + '<b>' + netKg.toFixed(1) + ' kg</b> · ' + (IS_AR ? 'مع هالك ' + wasteP + '%: ' : 'With ' + wasteP + '% waste: ') + '<b id="ai-cost-gross-kg">' + grossKg.toFixed(1) + '</b> <b>kg</b> (' + mxCost.totals.sheets + ' ' + (IS_AR ? 'لوح' : 'sheets') + ')</li>' +
            (insSqM > 0 ? '<li>' + (IS_AR ? 'مساحة العزل: ' : 'Insulation Area: ') + '<b id="ai-cost-ins-sqm">' + insSqM.toFixed(1) + '</b> <b>' + SQM_UNIT + '</b></li>' : '') +
            '<li id="ai-cost-result" class="' + (giPrice > 0 || insPrice > 0 ? 'accent' : 'muted') + '">' +
              (giPrice > 0 || insPrice > 0
                ? '<b>' + (IS_AR ? 'إجمالي التكلفة التقديرية للمواد: ' : 'Estimated Material Total: ') + grand.toFixed(2) + '</b> (' + (IS_AR ? 'صاج: ' : 'GI: ') + giTotalCost.toFixed(2) + (insPrice > 0 ? ' + ' + (IS_AR ? 'عزل: ' : 'Ins: ') + insTotalCost.toFixed(2) : '') + ')'
                : (IS_AR ? 'أدخل سعر الكيلو أعلاه أو اكتب مثلاً: "سعر الكيلو 12"' : 'Enter GI price/kg above or type e.g. "price 12"')) +
            '</li>' +
          '</ul>';

        return {
          title: IS_AR ? 'حاسبة التكلفة والكميات (مع الهالك)' : 'Material Cost & Sheet Estimator',
          bodyHtml: costHtml,
          actions: [
            { label: IS_AR ? 'فتح مصفوفة المقاسات' : 'Open Matrix Tab', fn: "setReportTab('matrix')" },
            { label: IS_AR ? 'تصدير CSV المصفوفة' : 'Export Matrix CSV', fn: 'exportMatrixCsv()' }
          ]
        };
      }

      // 4. Consolidated Size & Gauge / Sheet Cut Plan (unless user is asking for table sort/group/filter)
      var isExplicitTableCmd = hasWord(['حسب', 'رتب', 'فرز', 'فقط', 'sort', 'group by', 'by gauge', 'by system', 'by shape', 'by group', 'by status', 'only', 'filter']);
      if (!isExplicitTableCmd && hasWord(['مقاس', 'جيج', 'الواح', 'لوح', 'هالك', 'تجميع', 'قص', 'وصلات', 'matrix', 'gauge', 'sheet', 'waste', 'cut', 'consolidat', '1.2'])) {
        var wasteVal = userState.wastePct;
        var wm = q.match(/(\\d+(?:\\.\\d+)?)\\s*%?/);
        if (wm && (hasWord(['هالك', 'waste', '%']))) {
          wasteVal = Math.max(0, Math.min(50, parseFloat(wm[1])));
          userState.wastePct = wasteVal;
          var wInput = document.getElementById('mx-waste');
          if (wInput) wInput.value = String(wasteVal);
          saveUserState();
        }
        var mx = computeSizeGaugeMatrix(wasteVal, userState.sheetArea, 'ALL', 'ALL', 'ALL', '');
        var joints = 0;
        var st = data.straights || [];
        for (var si = 0; si < st.length; si++) joints += Math.ceil((st[si].lengthM || 0) / 1.22);

        var gRows = '';
        for (var gi = 0; gi < mx.gauges.length; gi++) {
          var gg = mx.gauges[gi];
          gRows += '<li><b>' + escHtml(gg.gauge) + '</b>: ' + gg.lengthM.toFixed(1) + ' ' + METER_UNIT + ' · ' + gg.grossSqM.toFixed(1) + ' ' + SQM_UNIT + ' · <b>' + gg.weightKg.toFixed(1) + ' kg</b> · <b>' + gg.sheets + ' ' + (IS_AR ? 'لوح' : 'sheets') + '</b></li>';
        }
        var topSizes = mx.rows.slice(0, 4).map(function(r) {
          return escHtml(r.sizeText + ' (' + r.gauge + '): ' + r.lengthM.toFixed(1) + METER_UNIT);
        }).join(' · ');

        return {
          title: IS_AR ? 'خطة التجميع والألواح (هالك ' + wasteVal + '%)' : 'Size & Gauge Consolidation (' + wasteVal + '% Waste)',
          bodyHtml:
            '<ul class="ai-list">' +
              gRows +
              '<li><b>' + (IS_AR ? 'إجمالي الألواح المطلوبة: ' : 'Total Sheets Required: ') + mx.totals.sheets + '</b> (' + mx.totals.grossSqM.toFixed(1) + ' ' + SQM_UNIT + ', ' + mx.totals.weightKg.toFixed(1) + ' kg)</li>' +
              '<li>' + (IS_AR ? 'وصلات الصاج المستقيمة (~1.22م): ' : 'Est. Straight Duct Joints (~1.22m): ') + '<b>' + joints + '</b> · ' +
              (IS_AR ? 'إكسسوارات: ' : 'Fittings: ') + ((data.summary && data.summary.elbowCount) || 0) + ' ' + (IS_AR ? 'كوع' : 'elbows') + ', ' + ((data.summary && data.summary.reducerCount) || 0) + ' ' + (IS_AR ? 'نقاص' : 'reducers') + ', ' + ((data.summary && data.summary.offsetCount) || 0) + ' ' + (IS_AR ? 'أوفست' : 'offsets') + '</li>' +
              (topSizes ? '<li class="muted">' + (IS_AR ? 'أكبر المقاسات: ' : 'Top Sizes: ') + topSizes + '</li>' : '') +
            '</ul>',
          actions: [
            { label: IS_AR ? 'عرض جدول المصفوفة' : 'Open Matrix Tab', fn: "setReportTab('matrix')" },
            { label: IS_AR ? 'تجميع الجدول حسب الجيج' : 'Group Table by Gauge', fn: "applyAiPreset({group:'GAUGE',tab:'summary'})" },
            { label: IS_AR ? 'تصدير CSV المقاسات' : 'Export Matrix CSV', fn: 'exportMatrixCsv()' }
          ]
        };
      }

      // 5. Sort / Group / Filter Natural Language Commands
      var preset = {};
      var desc = [];
      if (hasWord(['الكل', 'الغاء الفلتر', 'reset', 'clear filter', 'show all'])) {
        resetAllFilters();
        return {
          title: IS_AR ? 'تم إعادة ضبط الفلاتر والترتيب' : 'View Reset',
          bodyHtml: '<p>' + (IS_AR ? 'تم إظهار جميع البنود بالترتيب الافتراضي.' : 'All rows are now visible in default order.') + '</p>',
          actions: []
        };
      }

      if (hasWord(['سبلاي', 'تغذيه', 'امداد', 'supply'])) { preset.system = 'SUPPLY'; desc.push(IS_AR ? 'النظام: تغذية' : 'System: Supply'); }
      else if (hasWord(['راجع', 'ريتيرن', 'return'])) { preset.system = 'RETURN'; desc.push(IS_AR ? 'النظام: راجع' : 'System: Return'); }
      else if (hasWord(['طرد', 'عادم', 'اكزوست', 'exhaust'])) { preset.system = 'EXHAUST'; desc.push(IS_AR ? 'النظام: طرد' : 'System: Exhaust'); }
      else if (hasWord(['فريش', 'fresh'])) { preset.system = 'FRESH'; desc.push(IS_AR ? 'النظام: فريش' : 'System: Fresh'); }

      if (hasWord(['مستطيل', 'rect'])) { preset.shape = 'RECTANGULAR'; desc.push(IS_AR ? 'الشكل: مستطيل' : 'Shape: Rectangular'); }
      else if (hasWord(['دائري', 'حلزوني', 'round', 'spiral'])) { preset.shape = 'ROUND'; desc.push(IS_AR ? 'الشكل: دائري' : 'Shape: Round'); }
      else if (hasWord(['فليكس', 'مرن', 'flex'])) { preset.shape = 'FLEX'; desc.push(IS_AR ? 'الشكل: فليكس' : 'Shape: Flex'); }

      var gaMatch = q.match(/(\\d{2})\\s*(?:ga|g|جيج)/);
      if (gaMatch) {
        preset.gauge = gaMatch[1] + ' Ga';
        desc.push('Gauge: ' + preset.gauge);
      }

      if (hasWord(['وزن', 'اثقل', 'weight', 'heav'])) { preset.sort = 'WEIGHT_DESC'; desc.push(IS_AR ? 'الترتيب: الأثقل أولاً' : 'Sort: Weight (High→Low)'); }
      else if (hasWord(['اطول', 'طول', 'length', 'long'])) { preset.sort = 'LENGTH_DESC'; desc.push(IS_AR ? 'الترتيب: الأطول أولاً' : 'Sort: Length (High→Low)'); }
      else if (hasWord(['اكبر مقاس', 'مقاس', 'size'])) { preset.sort = 'SIZE_DESC'; desc.push(IS_AR ? 'الترتيب: الأكبر مقاساً' : 'Sort: Largest Size'); }
      else if (hasWord(['مساحه', 'area'])) { preset.sort = 'AREA_DESC'; desc.push(IS_AR ? 'الترتيب: الأكبر مساحة' : 'Sort: GI Area'); }

      if (hasWord(['حسب النظام', 'بالنظام', 'by system', 'group system'])) { preset.group = 'SYSTEM'; desc.push(IS_AR ? 'تجميع: حسب النظام' : 'Group: System'); }
      else if (hasWord(['حسب الجيج', 'بالجيج', 'by gauge', 'group gauge'])) { preset.group = 'GAUGE'; desc.push(IS_AR ? 'تجميع: حسب الجيج' : 'Group: Gauge'); }
      else if (hasWord(['حسب الشكل', 'بالشكل', 'by shape', 'group shape'])) { preset.group = 'SHAPE'; desc.push(IS_AR ? 'تجميع: حسب الشكل' : 'Group: Shape'); }
      else if (hasWord(['حسب المجموع', 'بالمجموع', 'by group'])) { preset.group = 'GROUP'; desc.push(IS_AR ? 'تجميع: حسب المجموعة' : 'Group: Run Group'); }
      else if (hasWord(['حسب الزون', 'بالزون', 'by zone'])) { preset.group = 'ZONE'; desc.push(IS_AR ? 'تجميع: حسب المنطقة' : 'Group: Zone'); }
      else if (hasWord(['حسب الحاله', 'بالحاله', 'by status'])) { preset.group = 'STATUS'; desc.push(IS_AR ? 'تجميع: حسب الحالة' : 'Group: Status'); }

      if (hasWord(['معلق', 'متبقي', 'pending'])) { preset.search = 'pending'; desc.push(IS_AR ? 'حالة: معلق' : 'Status: Pending'); }
      var numCmp = q.match(/([><]=?\\d+(?:\\.\\d+)?(?:mm|m|kg)?)/);
      if (numCmp) {
        preset.search = numCmp[1];
        desc.push(numCmp[1]);
      }

      if (desc.length > 0) {
        preset.tab = 'summary';
        applyAiPreset(preset);
        var visRows = document.querySelectorAll('table[data-schedule="summary"] tbody tr.q-row:not(.hidden-row)');
        return {
          title: IS_AR ? 'تم تنظيم الجدول حسب طلبك' : 'Table Organized to Match Request',
          bodyHtml: '<p>' + escHtml(desc.join(' · ')) + ' — <b>' + visRows.length + '</b> ' + (IS_AR ? 'بند مطابق.' : 'matching items.') + '</p>',
          actions: [
            { label: IS_AR ? 'إعادة ضبط' : 'Reset View', fn: 'resetAllFilters()' }
          ]
        };
      }

      // 6. Specific entity / keyword match OR Full Summary Overview
      if (!hasWord(['ملخص', 'تقرير', 'مرحب', 'ساعد', 'مساعد', 'summary', 'overview', 'help', 'hi', 'hello'])) {
        var matchedRuns = (data.runs || []).filter(function(r) {
          var hay = normSearch([r.runName, r.groupName || '', r.system, SYS_ALIASES[r.system] || '', r.gaugeLabel, r.widthMm && r.heightMm ? (r.widthMm + 'x' + r.heightMm) : '', r.diameterMm ? ('ø' + r.diameterMm) : ''].join(' '));
          var toks = q.split(' ').filter(Boolean);
          for (var ti = 0; ti < toks.length; ti++) {
            if (hay.indexOf(toks[ti]) === -1) return false;
          }
          return toks.length > 0;
        });
        if (matchedRuns.length > 0) {
          var mL = 0, mGi = 0, mWt = 0;
          var listHtml = '<ul class="ai-list">';
          for (var mi = 0; mi < Math.min(5, matchedRuns.length); mi++) {
            var mr = matchedRuns[mi];
            mL += mr.lengthM || 0;
            mGi += mr.giAreaSqM || 0;
            mWt += mr.weightKg || 0;
            listHtml += '<li><b>' + escHtml(mr.runName) + '</b> (' + escHtml(getSysDisplay(mr.system)) + ' · ' + escHtml(mr.gaugeLabel) + '): ' + (mr.lengthM || 0).toFixed(2) + METER_UNIT + ' · ' + (mr.giAreaSqM || 0).toFixed(1) + SQM_UNIT + ' · ' + (mr.weightKg || 0).toFixed(1) + ' kg</li>';
          }
          for (var mr2 = 5; mr2 < matchedRuns.length; mr2++) {
            mL += matchedRuns[mr2].lengthM || 0;
            mGi += matchedRuns[mr2].giAreaSqM || 0;
            mWt += matchedRuns[mr2].weightKg || 0;
          }
          listHtml += '<li class="accent"><b>' + (IS_AR ? 'الإجمالي (' + matchedRuns.length + '): ' : 'Subtotal (' + matchedRuns.length + '): ') + '</b>' + mL.toFixed(2) + ' ' + METER_UNIT + ' · ' + mGi.toFixed(1) + ' ' + SQM_UNIT + ' · ' + mWt.toFixed(1) + ' kg</li></ul>';
          return {
            title: IS_AR ? 'نتائج البحث الذكي في بيانات المشروع' : 'Smart Project Query Results',
            bodyHtml: listHtml,
            actions: [
              { label: IS_AR ? 'تطبيق على الجدول' : 'Filter Table to Match', fn: 'applyAiPreset({search:' + escJson(rawQuery) + ',tab:"summary"})' },
              { label: IS_AR ? 'عرض الكل' : 'Show All', fn: 'resetAllFilters()' }
            ]
          };
        }
      }

      // Default Summary Overview
      var mxAll = computeSizeGaugeMatrix(userState.wastePct, userState.sheetArea, 'ALL', 'ALL', 'ALL', '');
      var sysSum = {};
      var allRuns = data.runs || [];
      for (var ri2 = 0; ri2 < allRuns.length; ri2++) {
        var rr = allRuns[ri2];
        var sKey = rr.system || 'OTHER';
        if (!sysSum[sKey]) sysSum[sKey] = { count: 0, l: 0, gi: 0, wt: 0 };
        sysSum[sKey].count++;
        sysSum[sKey].l += rr.lengthM || 0;
        sysSum[sKey].gi += rr.giAreaSqM || 0;
        sysSum[sKey].wt += rr.weightKg || 0;
      }
      var sysLines = Object.keys(sysSum).map(function(sk) {
        var v = sysSum[sk];
        return '<li><b>' + escHtml(getSysDisplay(sk)) + '</b> (' + v.count + '): ' + v.l.toFixed(2) + ' ' + METER_UNIT + ' · ' + v.gi.toFixed(1) + ' ' + SQM_UNIT + ' · ' + v.wt.toFixed(1) + ' kg</li>';
      }).join('');

      return {
        title: IS_AR ? 'ملخص المساعد الذكي المجاني (بدون إنترنت)' : 'Free Offline AI Project Overview',
        bodyHtml:
          '<p>' + (IS_AR ? 'إجمالي الخطوط: ' : 'Total Runs: ') + '<b>' + allRuns.length + '</b> · ' +
          (IS_AR ? 'صاج: ' : 'GI: ') + '<b>' + ((data.summary && data.summary.totalGiAreaSqM) || 0).toFixed(1) + ' ' + SQM_UNIT + '</b> · ' +
          (IS_AR ? 'وزن: ' : 'Wt: ') + '<b>' + ((data.summary && data.summary.totalWeightKg) || 0).toFixed(1) + ' kg</b> · ' +
          (IS_AR ? 'الألواح (+' + userState.wastePct + '%): ' : 'Sheets (+' + userState.wastePct + '%): ') + '<b>' + mxAll.totals.sheets + '</b></p>' +
          (sysLines ? '<ul class="ai-list">' + sysLines + '</ul>' : '') +
          '<p class="muted">' + (IS_AR ? 'جرب كتابة: "اجمع حسب الجيج"، "تغذية فقط"، "هالك 15%"، "فحص تعارضات"، أو "سعر الكيلو 12".' : 'Try asking: "group by gauge", "supply only", "waste 15%", "audit clashes", or "price 12".') + '</p>',
        actions: [
          { label: IS_AR ? 'مصفوفة المقاسات والجيج' : 'Size & Gauge Matrix', fn: "setReportTab('matrix')" },
          { label: IS_AR ? 'تنظيم حسب النظام' : 'Group by System', fn: "applyAiPreset({group:'SYSTEM',tab:'summary'})" },
          { label: IS_AR ? 'تقسيم زونات تلقائي' : 'Auto Zones', fn: 'applyAutoSuggestedZones()' }
        ]
      };
    }

    function runOfflineAiQuery(promptText) {
      var res = evaluateOfflineAiResponse(promptText);
      var outEl = document.getElementById('ai-output');
      if (!outEl) return;
      var btnsHtml = '';
      if (res.actions && res.actions.length > 0) {
        btnsHtml = '<div class="ai-actions">';
        for (var i = 0; i < res.actions.length; i++) {
          btnsHtml += '<button type="button" class="btn" onclick="' + escHtml(res.actions[i].fn) + '">' + escHtml(res.actions[i].label) + '</button>';
        }
        btnsHtml += '</div>';
      }
      outEl.innerHTML =
        '<div class="ai-card">' +
          '<div class="ai-card-title">' + escHtml(res.title) + '</div>' +
          '<div class="ai-card-body">' + res.bodyHtml + '</div>' +
          btnsHtml +
        '</div>';
    }

    function toggleAllRuns(openState) {
      var cards = document.querySelectorAll('details.run-card');
      for (var i = 0; i < cards.length; i++) cards[i].open = !!openState;
    }

    function csvEsc(v) {
      var s = v === null || v === undefined ? '' : String(v);
      return '"' + s.replace(/"/g, '""') + '"';
    }

    function triggerDownload(content, mime, filename) {
      var blob = new Blob([content], { type: mime });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function() { URL.revokeObjectURL(url); }, 1000);
    }

    function exportOfflineCsv() {
      var data = getEmbeddedData();
      if (!data) return;
      var lines = [];
      lines.push(['RowKind','MainLine','Code','Name','System','Shape','Zone_Batch','W_mm','H_mm','D_mm','EndW_mm','EndH_mm','EndD_mm','L_m','L_mm','Gauge','GI_m2','Ins_m2','Weight_kg','Angle_deg','Depth_mm','EL_mm','CFM','Notes'].map(csvEsc).join(','));
      var straights = data.straights || [];
      for (var i = 0; i < straights.length; i++) {
        var s = straights[i];
        var z = userState.zones[s.runId] || '';
        lines.push(['STRAIGHT', s.runName, s.code, s.segmentName, s.system, s.shape, z, s.widthMm, s.heightMm, s.diameterMm, '', '', '', s.lengthM, s.lengthMm, s.gauge, s.giAreaSqM, s.insulationSqM, s.weightKg, '', '', s.elevationMm, s.cfm, s.notes].map(csvEsc).join(','));
      }
      var reducers = data.reducers || [];
      for (var j = 0; j < reducers.length; j++) {
        var r = reducers[j];
        var rz = userState.zones[r.runId] || '';
        lines.push(['REDUCER', r.runName, r.code, 'Reducer', r.system, r.fromShape, rz, r.fromWidthMm, r.fromHeightMm, r.fromDiameterMm, r.toWidthMm, r.toHeightMm, r.toDiameterMm, r.lengthM, r.lengthMm, r.gauge, r.giAreaSqM, '', r.weightKg, '', '', '', '', r.alignment + ' ' + r.info].map(csvEsc).join(','));
      }
      var offsets = data.offsets || [];
      for (var k = 0; k < offsets.length; k++) {
        var o = offsets[k];
        var oz = userState.zones[o.runId] || '';
        lines.push(['OFFSET', o.runName, o.code, o.direction, o.system, o.shape, oz, o.widthMm, o.heightMm, o.diameterMm, '', '', '', o.travelM, o.travelMm, o.gauge, o.giAreaSqM, '', o.weightKg, o.angleDeg, o.depthMm, '', '', o.info].map(csvEsc).join(','));
      }
      var fittings = data.elbowsAndFittings || [];
      for (var m = 0; m < fittings.length; m++) {
        var f = fittings[m];
        var fz = userState.zones[f.runId] || '';
        lines.push([f.category, f.runName, f.code, f.name, f.system, f.shape, fz, f.widthMm, f.heightMm, f.diameterMm, '', '', '', '', f.arcLengthMm, '', '', '', '', f.angleDeg, '', f.elevationMm, f.cfm, f.note].map(csvEsc).join(','));
      }
      triggerDownload('\\uFEFF' + lines.join('\\r\\n'), 'text/csv;charset=utf-8;', CSV_WHDL_NAME);
    }

    function downloadEmbeddedJson() {
      var data = getEmbeddedData();
      if (!data) {
        var el = document.getElementById('scalemeter-duct-data');
        if (el) triggerDownload(el.textContent || '{}', 'application/json;charset=utf-8;', JSON_FILE_NAME);
        return;
      }
      data.offlineZones = userState.zones;
      data.offlineDone = userState.done;
      triggerDownload(JSON.stringify(data, null, 2), 'application/json;charset=utf-8;', JSON_FILE_NAME);
    }

    function copyEmbeddedJson(btn) {
      var el = document.getElementById('scalemeter-duct-data');
      if (!el) return;
      var raw = el.textContent || '{}';
      var doneLabel = IS_AR ? 'تم النسخ ✓' : 'Copied ✓';
      var origLabel = btn.textContent;
      var finish = function() {
        btn.textContent = doneLabel;
        setTimeout(function() { btn.textContent = origLabel; }, 1600);
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(raw).then(finish, function() {
          fallbackCopy(raw, finish);
        });
      } else {
        fallbackCopy(raw, finish);
      }
    }

    function fallbackCopy(text, cb) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
      if (cb) cb();
    }

    function initOfflineReport() {
      initSummaryRowState();
      populateFilterSelects();
      var wIn = document.getElementById('mx-waste');
      if (wIn) wIn.value = String(userState.wastePct);
      var sIn = document.getElementById('mx-sheet-area');
      if (sIn) sIn.value = userState.sheetArea.toFixed(2);
      filterReport();
      runOfflineAiQuery(IS_AR ? 'ملخص' : 'overview');
    }

    if (typeof document !== 'undefined') {
      if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initOfflineReport);
      } else {
        initOfflineReport();
      }
    }
  `;
}
