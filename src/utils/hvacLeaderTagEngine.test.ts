import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  detectLeaderTagForDuctSegment,
  formatMeasurementInfoFromCallout,
  gatherStackedCalloutCluster,
  hasNumericDuctSpec,
  parseElevationDetailedFromCadText,
  parseElevationWithRefFromCadText,
  parseHvacCalloutTexts,
  readDuctTagInBox,
  readDuctTagOrLeaderAtClick,
  readMeasurementTextAtClick,
  readMeasurementTextInBox,
  traceLeaderChainFromPoint,
} from './hvacLeaderTagEngine';
import { detectLocalSegmentDuctInfo, sanitizeDuctSegmentsList } from './ductMainLineSegments';
import { resolveDuctLineInfo } from './ductLineInfoEngine';
import type { CadTextAnnotation, PdfVectorSegment } from '../types/scalemeter';

function seg(x1: number, y1: number, x2: number, y2: number, layerIndex = 2): PdfVectorSegment {
  return {
    p1: { x: x1, y: y1 },
    p2: { x: x2, y: y2 },
    lengthNorm: Math.hypot(x2 - x1, y2 - y1),
    layerIndex,
  };
}

describe('hvacLeaderTagEngine', () => {
  it('parses stacked callout text clusters including size, elevation ref (BOP/TOP/CL), CFM, system, and unit tag', () => {
    const elBop = parseElevationWithRefFromCadText('BOP +3.20m');
    assert.deepEqual(elBop, { elevationMm: 3200, elevationRef: 'BOP' });

    const elTop = parseElevationWithRefFromCadText('TOP 3850 mm');
    assert.deepEqual(elTop, { elevationMm: 3850, elevationRef: 'TOP' });

    const parsed = parseHvacCalloutTexts([
      '600x400',
      'BOP +3.20m',
      '1,400 CFM',
      'AHU-1 SA (25mm INSUL)',
    ]);
    assert.equal(parsed.found, true);
    assert.equal(parsed.shape, 'RECTANGULAR');
    assert.equal(parsed.widthMm, 600);
    assert.equal(parsed.heightMm, 400);
    assert.equal(parsed.elevationMm, 3200);
    assert.equal(parsed.elevationRef, 'BOP');
    assert.equal(parsed.cfm, 1400);
    assert.equal(parsed.system, 'SUPPLY');
    assert.ok(parsed.name?.includes('AHU-1'));
    assert.ok(parsed.info?.includes('600x400'));
  });

  it('readDuctTagOrLeaderAtClick extracts distant stacked callouts and tethers back to active duct', () => {
    const textAnnotations: CadTextAnnotation[] = [
      { text: '800x400', x: 0.72, y: 0.18, layerIndex: 2 },
      { text: 'BOP +3450', x: 0.72, y: 0.195, layerIndex: 2 },
      { text: '2200 CFM', x: 0.72, y: 0.21, layerIndex: 2 },
      // Far away unrelated tag must NOT be pulled into cluster
      { text: '200x200', x: 0.2, y: 0.85, layerIndex: 2 },
    ];

    const res = readDuctTagOrLeaderAtClick({
      clickPoint: { x: 0.72, y: 0.19 },
      ductPoints: [
        { x: 0.2, y: 0.5 },
        { x: 0.8, y: 0.5 },
      ],
      segments: [],
      textAnnotations,
      aspectRatio: 1,
    });

    assert.equal(res.found, true);
    assert.equal(res.parsed.widthMm, 800);
    assert.equal(res.parsed.heightMm, 400);
    assert.equal(res.parsed.elevationMm, 3450);
    assert.equal(res.parsed.elevationRef, 'BOP');
    assert.equal(res.parsed.cfm, 2200);
    assert.ok(res.leaderLink);
    assert.ok(Math.abs(res.leaderLink.ductAttachPoint.y - 0.5) < 1e-6);
    assert.ok(Math.abs(res.leaderLink.tagAnchor.x - 0.72) < 0.01);
  });

  it('traces a bent leader arrow with landing shelf and chevron barbs when clicking mid-leader', () => {
    const segments: PdfVectorSegment[] = [
      // Arrowhead tiny barbs at duct attach point (0.4, 0.5) — should NOT break leader tracing
      seg(0.4, 0.5, 0.405, 0.492),
      seg(0.4, 0.5, 0.409, 0.497),
      // Diagonal leader shaft from duct (0.4, 0.5) up-right to elbow (0.55, 0.30)
      seg(0.4, 0.5, 0.55, 0.3),
      // Horizontal landing shelf from (0.55, 0.30) to (0.64, 0.30)
      seg(0.55, 0.3, 0.64, 0.3),
    ];
    const textAnnotations: CadTextAnnotation[] = [
      { text: 'Ø315', x: 0.68, y: 0.295, layerIndex: 2 },
      { text: 'EL +2900', x: 0.68, y: 0.312, layerIndex: 2 },
      { text: '650 CFM', x: 0.68, y: 0.328, layerIndex: 2 },
    ];

    const chain = traceLeaderChainFromPoint({ x: 0.48, y: 0.39 }, segments, {
      aspectRatio: 1,
    });
    assert.ok(chain);
    assert.ok(chain.polyline.length >= 3);

    const clickRes = readDuctTagOrLeaderAtClick({
      clickPoint: { x: 0.48, y: 0.39 }, // middle of diagonal leader shaft
      ductPoints: [
        { x: 0.2, y: 0.5 },
        { x: 0.7, y: 0.5 },
      ],
      segments,
      textAnnotations,
      aspectRatio: 1,
    });

    assert.equal(clickRes.found, true);
    assert.equal(clickRes.parsed.shape, 'ROUND');
    assert.equal(clickRes.parsed.diameterMm, 315);
    assert.equal(clickRes.parsed.elevationMm, 2900);
    assert.equal(clickRes.parsed.cfm, 650);
    assert.ok(clickRes.leaderLink);
    assert.ok(Math.abs(clickRes.leaderLink.ductAttachPoint.x - 0.4) < 0.01);
    assert.ok(Math.abs(clickRes.leaderLink.ductAttachPoint.y - 0.5) < 0.01);
  });

  it('passively detects leader arrow touching a duct segment and skips unrelated disconnected text', () => {
    const segments: PdfVectorSegment[] = [
      // Duct walls at y=0.58..0.62
      seg(0.2, 0.58, 0.7, 0.58, 1),
      seg(0.2, 0.62, 0.7, 0.62, 1),
      // Leader starting at wall y=0.58 up to elbow (0.48, 0.42) then horizontal shelf to (0.58, 0.42)
      seg(0.38, 0.58, 0.48, 0.42, 2),
      seg(0.48, 0.42, 0.58, 0.42, 2),
      // Arrowhead barbs
      seg(0.38, 0.58, 0.384, 0.571, 2),
      seg(0.38, 0.58, 0.389, 0.574, 2),
    ];
    const textAnnotations: CadTextAnnotation[] = [
      // Distant tag connected via the leader above (well outside local 0.06 text search)
      { text: '1000x500', x: 0.61, y: 0.415, layerIndex: 2 },
      { text: 'TOP +4.10m', x: 0.61, y: 0.43, layerIndex: 2 },
      { text: '3200 CFM', x: 0.61, y: 0.445, layerIndex: 2 },
      // Disconnected closer-ish tag with no leader
      { text: '250x250', x: 0.15, y: 0.45, layerIndex: 2 },
    ];

    const passive = detectLeaderTagForDuctSegment({
      p1: { x: 0.2, y: 0.6 },
      p2: { x: 0.7, y: 0.6 },
      segments,
      textAnnotations,
      aspectRatio: 1,
      ductHalfWidthIso: 0.02,
    });

    assert.ok(passive?.found);
    assert.equal(passive?.parsed.widthMm, 1000);
    assert.equal(passive?.parsed.heightMm, 500);
    assert.equal(passive?.parsed.elevationMm, 4100);
    assert.equal(passive?.parsed.elevationRef, 'TOP');
    assert.equal(passive?.parsed.cfm, 3200);
    assert.ok(passive?.leaderLink?.leaderPolyline && passive.leaderLink.leaderPolyline.length >= 3);

    // No leader pointing to unrelated text -> returns null
    const none = detectLeaderTagForDuctSegment({
      p1: { x: 0.2, y: 0.9 },
      p2: { x: 0.7, y: 0.9 },
      segments: [],
      textAnnotations,
      aspectRatio: 1,
    });
    assert.equal(none, null);
  });

  it('requests AI raster fallback with suggestedCropCenter when leader vector has no CAD text', () => {
    const segments: PdfVectorSegment[] = [
      seg(0.3, 0.6, 0.45, 0.35),
      seg(0.45, 0.35, 0.55, 0.35),
    ];

    const res = readDuctTagOrLeaderAtClick({
      clickPoint: { x: 0.38, y: 0.47 },
      ductPoints: [
        { x: 0.1, y: 0.6 },
        { x: 0.8, y: 0.6 },
      ],
      segments,
      textAnnotations: [],
      aspectRatio: 1,
    });

    assert.equal(res.found, false);
    assert.equal(res.needsAiFallback, true);
    assert.ok(res.suggestedCropCenter);
    assert.ok(Math.abs(res.suggestedCropCenter.x - 0.55) < 0.01);
    assert.ok(Math.abs(res.suggestedCropCenter.y - 0.35) < 0.01);
  });

  it('gatherStackedCalloutCluster keeps companion lines and excludes distant layer-mismatched notes', () => {
    const cluster = gatherStackedCalloutCluster(
      { x: 0.5, y: 0.5 },
      [
        { text: '500x300', x: 0.5, y: 0.495, layerIndex: 1 },
        { text: 'EL +3100', x: 0.505, y: 0.512, layerIndex: 1 },
        { text: 'WRONG LAYER', x: 0.502, y: 0.525, layerIndex: 9 },
        { text: 'TOO FAR', x: 0.7, y: 0.5, layerIndex: 1 },
      ],
      1
    );
    assert.deepEqual(cluster.texts, ['500x300', 'EL +3100']);
  });

  it('integrates distant leader callouts through detectLocalSegmentDuctInfo and resolveDuctLineInfo', () => {
    const segments: PdfVectorSegment[] = [
      seg(0.2, 0.58, 0.7, 0.58, 1),
      seg(0.2, 0.62, 0.7, 0.62, 1),
      seg(0.42, 0.58, 0.52, 0.36, 2),
      seg(0.52, 0.36, 0.62, 0.36, 2),
    ];
    const textAnnotations: CadTextAnnotation[] = [
      { text: '900x450', x: 0.65, y: 0.355, layerIndex: 2 },
      { text: 'BOP +3.60m', x: 0.65, y: 0.37, layerIndex: 2 },
      { text: '2600 CFM', x: 0.65, y: 0.385, layerIndex: 2 },
    ];

    const segInfo = detectLocalSegmentDuctInfo({
      p1: { x: 0.2, y: 0.6 },
      p2: { x: 0.7, y: 0.6 },
      segments,
      textAnnotations,
      aspectRatio: 1,
    });
    assert.equal(segInfo.found, true);
    assert.equal(segInfo.widthMm, 900);
    assert.equal(segInfo.heightMm, 450);
    assert.equal(segInfo.elevationMm, 3600);
    assert.equal(segInfo.elevationRef, 'BOP');
    assert.equal(segInfo.cfm, 2600);
    assert.ok(segInfo.leaderLink);

    const sanitized = sanitizeDuctSegmentsList([
      { segmentIndex: 0, widthMm: 900, heightMm: 450, leaderLink: segInfo.leaderLink },
    ]);
    assert.equal(sanitized.length, 1);
    assert.ok(sanitized[0].leaderLink);

    const liveInfo = resolveDuctLineInfo({
      cursorNorm: { x: 0.45, y: 0.6 },
      draftPoints: [
        { x: 0.2, y: 0.6 },
        { x: 0.7, y: 0.6 },
      ],
      textAnnotations,
      segments,
      displayUnit: 'm',
      aspectRatio: 1,
      language: 'en',
    });
    assert.ok(liveInfo);
    assert.equal(liveInfo?.widthMm, 900);
    assert.equal(liveInfo?.heightMm, 450);
    assert.equal(liveInfo?.elevationMm, 3600);
    assert.equal(liveInfo?.cfm, 2600);
    assert.ok(liveInfo?.leaderTagLink);
  });

  it('tight crosshair click picks the exact local callout on crowded sheets without pulling adjacent callouts', () => {
    const textAnnotations: CadTextAnnotation[] = [
      // Target cluster at (0.30, 0.40)
      { text: '400x300', x: 0.30, y: 0.40, layerIndex: 2 },
      { text: 'EL +2850', x: 0.304, y: 0.411, layerIndex: 2 },
      // Crowded adjacent callout only ~0.045 away — old 0.095 cluster radius used to pull this!
      { text: '1000x500', x: 0.345, y: 0.40, layerIndex: 2 },
      { text: '3500 CFM', x: 0.345, y: 0.412, layerIndex: 2 },
    ];

    const res = readDuctTagOrLeaderAtClick({
      clickPoint: { x: 0.301, y: 0.402 },
      ductPoints: [
        { x: 0.1, y: 0.5 },
        { x: 0.6, y: 0.5 },
      ],
      segments: [],
      textAnnotations,
      aspectRatio: 1,
    });

    assert.equal(res.found, true);
    assert.equal(res.needsAiFallback, false);
    assert.equal(res.parsed.widthMm, 400);
    assert.equal(res.parsed.heightMm, 300);
    assert.equal(res.parsed.elevationMm, 2850);
    assert.equal(res.parsed.cfm, undefined);
  });

  it('triggers needsAiFallback when matched text lacks numeric duct dimensions', () => {
    assert.equal(hasNumericDuctSpec({ found: true, system: 'SUPPLY', rawTexts: ['SA'] }), false);
    assert.equal(hasNumericDuctSpec({ found: true, widthMm: 500, rawTexts: ['500x300'] }), true);

    const res = readDuctTagOrLeaderAtClick({
      clickPoint: { x: 0.5, y: 0.5 },
      ductPoints: [],
      segments: [],
      textAnnotations: [{ text: 'SA DUCT', x: 0.5, y: 0.5, layerIndex: 1 }],
      aspectRatio: 1,
    });
    assert.equal(res.found, true);
    assert.equal(res.needsAiFallback, true);
  });

  it('readDuctTagInBox reads strictly inside user box, ignores outside clutter, and sets suggestedBoxRect for AI fallback', () => {
    const textAnnotations: CadTextAnnotation[] = [
      // Crowded neighbors right outside the box
      { text: '1200x600', x: 0.44, y: 0.30, layerIndex: 2 },
      { text: '4800 CFM', x: 0.44, y: 0.32, layerIndex: 2 },
      // Target inside the box (0.48..0.56, 0.28..0.35)
      { text: 'Ø350', x: 0.51, y: 0.30, layerIndex: 2 },
      { text: 'BOP +3100', x: 0.515, y: 0.32, layerIndex: 2 },
      { text: 'EA', x: 0.515, y: 0.335, layerIndex: 2 },
    ];

    const boxRes = readDuctTagInBox({
      boxRect: { x: 0.48, y: 0.28, w: 0.08, h: 0.07 },
      ductPoints: [
        { x: 0.2, y: 0.5 },
        { x: 0.8, y: 0.5 },
      ],
      segments: [],
      textAnnotations,
      aspectRatio: 1,
    });

    assert.equal(boxRes.found, true);
    assert.equal(boxRes.needsAiFallback, undefined);
    assert.equal(boxRes.parsed.shape, 'ROUND');
    assert.equal(boxRes.parsed.diameterMm, 350);
    assert.equal(boxRes.parsed.elevationMm, 3100);
    assert.equal(boxRes.parsed.elevationRef, 'BOP');
    assert.equal(boxRes.parsed.system, 'EXHAUST');
    assert.equal(boxRes.parsed.widthMm, undefined);

    // Empty / raster box returns needsAiFallback + suggestedBoxRect
    const rasterRes = readDuctTagInBox({
      boxRect: { x: 0.65, y: 0.60, w: 0.09, h: 0.06 },
      ductPoints: [],
      segments: [],
      textAnnotations,
      aspectRatio: 1,
    });
    assert.equal(rasterRes.found, false);
    assert.equal(rasterRes.needsAiFallback, true);
    assert.deepEqual(rasterRes.suggestedBoxRect, { x: 0.65, y: 0.60, w: 0.09, h: 0.06 });
  });

  it('recognizes all HVAC elevation datum symbols (BOD, INVERT LVL, ILVL, BOE, FLL, TOD, dotted prefixes) and stacked flow callouts', () => {
    const cases: Array<[string, number, 'BOP' | 'CL' | 'TOP', string]> = [
      ['BOD +3.20m', 3200, 'BOP', 'BOD'],
      ['BOD LVL +3200', 3200, 'BOP', 'BOD'],
      ['BOD LEVEL +3.45m', 3450, 'BOP', 'BOD'],
      ['B.O.D. +3400 mm', 3400, 'BOP', 'BOD'],
      ['BOE +3.15m', 3150, 'BOP', 'BOE'],
      ['B.O.E=2850', 2850, 'BOP', 'BOE'],
      ['INV +2950', 2950, 'BOP', 'INV'],
      ['INVERT LVL +3.10m', 3100, 'BOP', 'INVERTLVL'],
      ['INV. LVL = 2900 mm', 2900, 'BOP', 'INVLVL'],
      ['ILVL +2950', 2950, 'BOP', 'ILVL'],
      ['I.LVL -0.45m', -450, 'BOP', 'ILVL'],
      ['FLL +3100', 3100, 'CL', 'FLL'],
      ['F.F.L. +3.00m', 3000, 'CL', 'FFL'],
      ['TOD +4.10m', 4100, 'TOP', 'TOD'],
      ['T.O.S. 3950 mm', 3950, 'TOP', 'TOS'],
      ['SOFFIT +2.90m', 2900, 'BOP', 'SOFFIT'],
    ];
    for (const [text, expectedMm, expectedRef, expectedPrefix] of cases) {
      const detail = parseElevationDetailedFromCadText(text);
      assert.ok(detail, `Expected elevation detail for "${text}"`);
      assert.equal(detail.elevationMm, expectedMm, `mm mismatch for "${text}"`);
      assert.equal(detail.elevationRef, expectedRef, `ref mismatch for "${text}"`);
      assert.equal(detail.matchedPrefix, expectedPrefix, `prefix mismatch for "${text}"`);
    }

    const combined = parseHvacCalloutTexts([
      'AHU-02 SAD 850x550 BOD +3.20m 850 L/s',
    ]);
    assert.equal(combined.found, true);
    assert.equal(combined.shape, 'RECTANGULAR');
    assert.equal(combined.widthMm, 850);
    assert.equal(combined.heightMm, 550);
    assert.equal(combined.elevationMm, 3200);
    assert.equal(combined.elevationRef, 'BOP');
    assert.equal(combined.matchedElevationPrefix, 'BOD');
    assert.equal(combined.lps, 850);
    assert.equal(combined.cfm, 1801);
    assert.equal(combined.system, 'SUPPLY');
    assert.equal(combined.name, 'AHU-02');

    // Stacked multi-line label + value callout (e.g. AutoCAD MTEXT lines)
    const stacked = parseHvacCalloutTexts([
      '600x350',
      'INVERT LVL',
      '+2.95 m',
      'FLOW',
      '1450',
      'CFM',
    ]);
    assert.equal(stacked.widthMm, 600);
    assert.equal(stacked.heightMm, 350);
    assert.equal(stacked.elevationMm, 2950);
    assert.equal(stacked.elevationRef, 'BOP');
    assert.equal(stacked.cfm, 1450);

    // CMH & combined L/s + CFM parsing
    const cmhCallout = parseHvacCalloutTexts(['Ø315', 'BOD LVL +3.10m', '2400 CMH']);
    assert.equal(cmhCallout.diameterMm, 315);
    assert.equal(cmhCallout.elevationMm, 3100);
    assert.equal(cmhCallout.elevationRef, 'BOP');
    assert.equal(cmhCallout.cfm, 1413);
  });

  it('readMeasurementTextAtClick and readMeasurementTextInBox extract general CAD/PDF info (e.g. duct 30830, room labels) without needing numeric duct sizes', () => {
    const segments: PdfVectorSegment[] = [
      seg(0.25, 0.55, 0.35, 0.42, 3),
      seg(0.35, 0.42, 0.42, 0.42, 3),
    ];
    const annotations: CadTextAnnotation[] = [
      { text: 'duct 30830', x: 0.45, y: 0.42, layerIndex: 3 },
      { text: 'DESIGN LAB', x: 0.62, y: 0.25, layerIndex: 1 },
      { text: 'HIDDEN TAG', x: 0.15, y: 0.15, layerIndex: 9 },
    ];
    const hidden = new Set<number>([9]);

    // 1) Click directly on general label
    const labHit = readMeasurementTextAtClick({
      clickPoint: { x: 0.625, y: 0.252 },
      targetPoints: [{ x: 0.6, y: 0.2 }, { x: 0.7, y: 0.2 }],
      segments,
      textAnnotations: annotations,
      hiddenLayerIndices: hidden,
      aspectRatio: 1.4,
    });
    assert.equal(labHit.detection.found, true);
    assert.equal(labHit.detection.needsAiFallback, false);
    assert.equal(labHit.formattedText, 'DESIGN LAB');

    // 2) Click on leader pointing to "duct 30830"
    const leaderHit = readMeasurementTextAtClick({
      clickPoint: { x: 0.30, y: 0.485 },
      targetPoints: [{ x: 0.20, y: 0.55 }, { x: 0.30, y: 0.55 }],
      segments,
      textAnnotations: annotations,
      hiddenLayerIndices: hidden,
      aspectRatio: 1,
    });
    assert.equal(leaderHit.detection.found, true);
    assert.equal(leaderHit.detection.needsAiFallback, false);
    assert.equal(leaderHit.formattedText, 'duct 30830');

    // 3) Box capture strictly inside marquee
    const boxHit = readMeasurementTextInBox({
      boxRect: { x: 0.43, y: 0.39, w: 0.08, h: 0.06 },
      segments,
      textAnnotations: annotations,
      hiddenLayerIndices: hidden,
      aspectRatio: 1,
    });
    assert.equal(boxHit.detection.found, true);
    assert.equal(boxHit.formattedText, 'duct 30830');

    // 4) Hidden layer text is ignored and triggers AI raster fallback
    const hiddenMiss = readMeasurementTextAtClick({
      clickPoint: { x: 0.15, y: 0.15 },
      segments: [],
      textAnnotations: annotations,
      hiddenLayerIndices: hidden,
      aspectRatio: 1,
    });
    assert.equal(hiddenMiss.detection.found, false);
    assert.equal(hiddenMiss.detection.needsAiFallback, true);
    assert.equal(hiddenMiss.formattedText, '');

    // 5) Formatting deduplicates and skips bare punctuation
    assert.equal(
      formatMeasurementInfoFromCallout({
        found: true,
        rawTexts: ['duct 30830', '-', 'DUCT 30830', 'SUPPLY'],
      }),
      'duct 30830 · SUPPLY'
    );
  });

  it('parses two-size reducer callouts preserving start -> end order and strictly excludes adjacent box tags', () => {
    const parsed = parseHvacCalloutTexts([
      'EAD 750x450 mm · BOD=3825 mm · EAD 500x350 mm · Flow= 1560.0 L/s',
    ]);
    assert.equal(parsed.found, true);
    assert.equal(parsed.system, 'EXHAUST');
    assert.equal(parsed.shape, 'RECTANGULAR');
    assert.equal(parsed.widthMm, 750);
    assert.equal(parsed.heightMm, 450);
    assert.equal(parsed.isReducer, true);
    assert.equal(parsed.endShape, 'RECTANGULAR');
    assert.equal(parsed.endWidthMm, 500);
    assert.equal(parsed.endHeightMm, 350);
    assert.equal(parsed.elevationMm, 3825);
    assert.equal(parsed.elevationRef, 'BOP');
    assert.equal(parsed.lps, 1560);

    // Adjacent neighboring callout sitting just outside the box edge must NOT leak inside
    const textAnnotations: CadTextAnnotation[] = [
      { text: '500x350', x: 0.51, y: 0.505, layerIndex: 2 },
      { text: 'BOP +3825', x: 0.51, y: 0.518, layerIndex: 2 },
      // Right outside box bottom/right edge
      { text: '1200x800', x: 0.59, y: 0.51, layerIndex: 2 },
      { text: '900x500', x: 0.51, y: 0.545, layerIndex: 2 },
    ];
    const strictBox = readDuctTagInBox({
      boxRect: { x: 0.49, y: 0.49, w: 0.08, h: 0.045 },
      ductPoints: [],
      segments: [],
      textAnnotations,
      aspectRatio: 1,
    });
    assert.equal(strictBox.found, true);
    assert.equal(strictBox.parsed.widthMm, 500);
    assert.equal(strictBox.parsed.heightMm, 350);
    assert.equal(strictBox.parsed.isReducer, undefined);
  });
});

