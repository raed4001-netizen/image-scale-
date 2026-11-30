import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFabricationCutListCsv,
  buildHvacFabricationCutList,
  formatFabricationCutListText,
} from './hvacCutListEngine';
import { MeasurementItem, PageCalibration } from '../types/scalemeter';

describe('hvacCutListEngine', () => {
  const cal: PageCalibration = {
    id: 'p:0',
    projectId: 'p',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10, // 10m vertical
    unit: 'm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  it('splits calibrated straight segments into 1200mm standard joints, remnant cuts, TDC corners, and elbow turning vanes', () => {
    const items: MeasurementItem[] = [
      {
        id: 'r1',
        projectId: 'p',
        pageIndex: 0,
        type: 'DISTANCE',
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.4, y: 0.2 }, // 3.0m = 3000mm -> 2x1200mm + 600mm cut
          { x: 0.4, y: 0.4 }, // 2.0m = 2000mm -> 1x1200mm + 800mm cut
        ],
        label: 'Supply Main',
        color: '#F59E0B',
        createdAt: 1,
        ductMeta: {
          system: 'SUPPLY',
          shape: 'RECTANGULAR',
          widthMm: 600,
          heightMm: 400,
          elevationMm: 3200,
          events: [
            { vertexIndex: 1, fittingType: 'ELBOW_90', angleDeg: 90 },
          ],
        },
      },
    ];

    const cutList = buildHvacFabricationCutList({
      measurements: items,
      pageWidthPx: 1000,
      pageHeightPx: 1000,
      calibration: cal,
      language: 'en',
      standardJointMm: 1200,
      connectorStyle: 'TDC',
    });

    assert.equal(cutList.straightSpecs.length, 1);
    const straight = cutList.straightSpecs[0];
    assert.equal(straight.fullJointsCount, 3); // 2 + 1
    assert.deepEqual(straight.cutRemnantsMm, [600, 800]);
    assert.ok(cutList.totals.tdcCornersCount >= 24);
    assert.ok(cutList.totals.gasketMeters > 10);

    // 600mm rectangular elbow 90 -> 6 turning vane blades
    assert.equal(cutList.totals.turningVaneBladesCount, 6);

    const text = formatFabricationCutListText({
      projectTitle: 'Tower M1',
      language: 'en',
      cutList,
    });
    assert.ok(text.includes('3 × 1200mm + cuts [600mm, 800mm]'));
    assert.ok(text.includes('Total Turning Vane Blades: 6'));

    const csv = buildFabricationCutListCsv(cutList);
    assert.ok(csv.includes('600;800'));
    assert.ok(csv.includes('ELBOW_90'));
  });
});
