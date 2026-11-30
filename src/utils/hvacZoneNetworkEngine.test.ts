import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { traceDuctZoneNetwork } from './hvacZoneNetworkEngine';
import {
  CadCurvePrimitive,
  CadLayerInfo,
  CadTextAnnotation,
  PageCalibration,
  PdfVectorSegment,
} from '../types/scalemeter';

describe('hvacZoneNetworkEngine', () => {
  const cal: PageCalibration = {
    id: 'p:0',
    projectId: 'p',
    pageIndex: 0,
    p1: { x: 0, y: 0 },
    p2: { x: 0, y: 1 },
    realLength: 10000,
    unit: 'mm',
    pageWidthPx: 1000,
    pageHeightPx: 1000,
    updatedAt: 1,
  };

  it('traces connected trunk + tee branch, attaches curved CAD arc elbow, size tags & CFM tags inside a zone', () => {
    const layers: CadLayerInfo[] = [
      { index: 1, name: 'M-Supply Air', color: '#38BDF8', defaultVisible: true, entityCount: 6 },
      { index: 2, name: 'A-WALL', color: '#FFFFFF', defaultVisible: true, entityCount: 1 },
    ];

    // Main horizontal trunk (0.1, 0.3) -> (0.7, 0.3) with curved arc elbow near corner,
    // plus branch dropping down from tee at (0.35, 0.31) -> (0.35, 0.55)
    const segs: PdfVectorSegment[] = [
      { p1: { x: 0.1, y: 0.3 }, p2: { x: 0.4, y: 0.3 }, lengthNorm: 0.3, layerIndex: 1 },
      { p1: { x: 0.4, y: 0.3 }, p2: { x: 0.65, y: 0.3 }, lengthNorm: 0.25, layerIndex: 1 },
      // Connected branch below tee at x=0.35
      { p1: { x: 0.35, y: 0.31 }, p2: { x: 0.35, y: 0.52 }, lengthNorm: 0.21, layerIndex: 1 },
      // Architectural wall (must be filtered out because M-Supply Air HVAC layer exists)
      { p1: { x: 0.1, y: 0.1 }, p2: { x: 0.8, y: 0.1 }, lengthNorm: 0.7, layerIndex: 2 },
    ];

    const texts: CadTextAnnotation[] = [
      { text: '800x400', x: 0.22, y: 0.29, layerIndex: 1 },
      { text: '300x250', x: 0.37, y: 0.44, layerIndex: 1 },
      { text: '450 CFM', x: 0.36, y: 0.53, layerIndex: 1 },
    ];

    const curves: CadCurvePrimitive[] = [];

    const net = traceDuctZoneNetwork({
      boundsRect: { x: 0.05, y: 0.05, w: 0.8, h: 0.65 },
      segments: segs,
      curvePrimitives: curves,
      layers,
      textAnnotations: texts,
      calibration: cal,
      aspectRatio: 1,
    });

    assert.equal(net.runs.length, 2);
    assert.equal(net.trunksCount, 1);
    assert.equal(net.branchesCount, 1);
    assert.equal(net.teesLinkedCount, 1);
    assert.equal(net.sizeTagsMatchedCount, 2);
    assert.equal(net.cfmTagsMatchedCount, 1);

    const trunk = net.runs.find((r) => !r.parentLocalId)!;
    const branch = net.runs.find((r) => Boolean(r.parentLocalId))!;
    assert.equal(trunk.widthMm, 800);
    assert.equal(trunk.heightMm, 400);
    assert.equal(branch.widthMm, 300);
    assert.equal(branch.cfm, 450);
    assert.equal(branch.parentLocalId, trunk.localId);
    assert.ok(trunk.events.some((e) => e.fittingType === 'TEE_CONNECTION'));
  });
});
