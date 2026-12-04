import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceSettingsResetPatch,
  countModifiedSettingsByTab,
  filterSettingsCatalog,
  getNextTabId,
  GUIDELINE_SUBTAB_ORDER,
  WORKSPACE_SETTINGS_CATALOG,
  WORKSPACE_SETTINGS_TAB_ORDER,
} from './settingsTabsConfig';

test('filterSettingsCatalog returns all settings for empty query', () => {
  const all = filterSettingsCatalog('   ', 'en');
  assert.equal(all.length, WORKSPACE_SETTINGS_CATALOG.length);
});

test('filterSettingsCatalog filters cross-tab in English and Arabic', () => {
  const snapMatches = filterSettingsCatalog('snap', 'en');
  assert.ok(snapMatches.some((e) => e.id === 'snapEnabled'));
  assert.ok(snapMatches.some((e) => e.id === 'geometrySnapEnabled'));
  assert.ok(snapMatches.some((e) => e.id === 'commonAngleSnap'));
  assert.ok(snapMatches.some((e) => e.id === 'ductSnapMode'));

  const arSheetMatches = filterSettingsCatalog('صاج', 'ar');
  assert.ok(arSheetMatches.some((e) => e.id === 'ductGaugeGuideline'));
  assert.ok(arSheetMatches.some((e) => e.id === 'ductSheetSize'));
});

test('getNextTabId cycles tabs and respects RTL direction', () => {
  assert.equal(
    getNextTabId(WORKSPACE_SETTINGS_TAB_ORDER, 'DISPLAY', 'ArrowRight', false),
    'SNAP_DRAW'
  );
  assert.equal(
    getNextTabId(WORKSPACE_SETTINGS_TAB_ORDER, 'DISPLAY', 'ArrowLeft', false),
    'GENERAL'
  );
  // In RTL, ArrowLeft advances forward and ArrowRight steps back
  assert.equal(
    getNextTabId(WORKSPACE_SETTINGS_TAB_ORDER, 'DISPLAY', 'ArrowLeft', true),
    'SNAP_DRAW'
  );
  assert.equal(
    getNextTabId(WORKSPACE_SETTINGS_TAB_ORDER, 'DISPLAY', 'ArrowRight', true),
    'GENERAL'
  );
  assert.equal(getNextTabId(GUIDELINE_SUBTAB_ORDER, 'RULES', 'End', false), 'CALCULATOR');
  assert.equal(getNextTabId(GUIDELINE_SUBTAB_ORDER, 'CALCULATOR', 'Home', false), 'RULES');
});

test('countModifiedSettingsByTab reflects customized preferences accurately', () => {
  const cleanCounts = countModifiedSettingsByTab({}, 1.22, 2.44);
  assert.deepEqual(cleanCounts, {
    DISPLAY: 0,
    SNAP_DRAW: 0,
    HVAC_STANDARDS: 0,
    GENERAL: 0,
  });

  const modifiedCounts = countModifiedSettingsByTab(
    {
      darkBlueprint: true,
      cadLineWeight: 2.0,
      geometrySnapEnabled: true,
      angleSnapThreshold45Deg: 7,
      ductSnapMode: 'CAD',
      ductDimensionUnit: 'cm',
      applyScaleToAllPages: false,
    },
    1.22,
    2.44
  );
  assert.equal(modifiedCounts.DISPLAY, 2);
  assert.equal(modifiedCounts.SNAP_DRAW, 3);
  assert.equal(modifiedCounts.HVAC_STANDARDS, 1);
  assert.equal(modifiedCounts.GENERAL, 1);
});

test('buildWorkspaceSettingsResetPatch restores factory drawing/display defaults without wiping language/unit', () => {
  const patch = buildWorkspaceSettingsResetPatch(1.22, 2.44);
  assert.equal(patch.darkBlueprint, false);
  assert.equal(patch.cadLineWeight, 1.0);
  assert.equal(patch.snapEnabled, true);
  assert.equal(patch.geometrySnapEnabled, false);
  assert.equal(patch.commonAngleSnapEnabled, true);
  assert.equal(patch.angleSnapThreshold45Deg, 4);
  assert.equal(patch.angleSnapThreshold90Deg, 5);
  assert.equal(patch.ductSnapMode, 'STRAIGHT');
  assert.equal(patch.ductDimensionUnit, 'mm');
  assert.equal(patch.ductSheetWidthM, 1.22);
  assert.equal(patch.ductSheetLengthM, 2.44);
  assert.equal('language' in patch, false);
  assert.equal('defaultUnit' in patch, false);
});

test('WORKSPACE_SETTINGS_SECTIONS_BY_TAB covers every catalog item without duplicates', async () => {
  const { WORKSPACE_SETTINGS_SECTIONS_BY_TAB } = await import('./settingsTabsConfig');
  const seen = new Set<string>();
  for (const tabId of WORKSPACE_SETTINGS_TAB_ORDER) {
    const sections = WORKSPACE_SETTINGS_SECTIONS_BY_TAB[tabId];
    assert.ok(sections.length >= 2, `Expected sections for tab ${tabId}`);
    for (const sec of sections) {
      for (const id of sec.settingIds) {
        assert.equal(seen.has(id), false, `Duplicate section setting id ${id}`);
        seen.add(id);
      }
    }
  }
  for (const entry of WORKSPACE_SETTINGS_CATALOG) {
    assert.equal(seen.has(entry.id), true, `Catalog entry ${entry.id} missing from section anchors`);
  }
});

test('resolveActiveSectionFromOffsets picks active section cleanly while scrolling', async () => {
  const { resolveActiveSectionFromOffsets } = await import('./settingsTabsConfig');
  const sections = [
    { id: 'precision-snap', offsetTop: 0 },
    { id: 'drawing-flow', offsetTop: 320 },
    { id: 'tool-defaults', offsetTop: 540 },
  ];
  assert.equal(resolveActiveSectionFromOffsets(sections, 0), 'precision-snap');
  assert.equal(resolveActiveSectionFromOffsets(sections, 300), 'drawing-flow');
  assert.equal(resolveActiveSectionFromOffsets(sections, 520), 'tool-defaults');
  assert.equal(resolveActiveSectionFromOffsets(sections, 250, 28, true), 'tool-defaults');
  assert.equal(resolveActiveSectionFromOffsets([], 100), null);
});

test('buildTabSettingsResetPatch scopes reset strictly to the chosen tab', async () => {
  const { buildTabSettingsResetPatch, sumModifiedSettings } = await import('./settingsTabsConfig');
  const displayReset = buildTabSettingsResetPatch('DISPLAY', 1.22, 2.44);
  assert.equal(displayReset.darkBlueprint, false);
  assert.equal(displayReset.preferredStrokeColor, '#00E5FF');
  assert.equal('snapEnabled' in displayReset, false);

  const hvacReset = buildTabSettingsResetPatch('HVAC_STANDARDS', 1.22, 2.44);
  assert.equal(hvacReset.ductDimensionUnit, 'mm');
  assert.equal(hvacReset.ductSheetWidthM, 1.22);
  assert.equal('darkBlueprint' in hvacReset, false);

  assert.equal(
    sumModifiedSettings({ DISPLAY: 2, SNAP_DRAW: 3, HVAC_STANDARDS: 1, GENERAL: 0 }),
    6
  );
});


