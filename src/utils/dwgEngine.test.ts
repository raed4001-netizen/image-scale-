import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  aciToDisplayHex,
  bridgePolygonHoles,
  bulgeToArcPoints,
  cleanCadText,
  collectLayerPolylinesForOrder,
  computeNormalizedFocusBounds,
  computeRobustBounds,
  computeSegmentIntersectionsFast,
  decodeMLeaderRawColor,
  evaluateBSpline,
  extractConnectedVectorShapes,
  lookupNamedCadColor,
  mapInsUnitsToUnit,
  rgbToDisplayHex,
  simplifyCollinearNormPoints,
  transformPoint2D,
  triangulateSimplePolygon,
} from './cadGeometry';
import {
  DwgPrimitive,
  buildDwgSceneFromDatabase,
  buildDwgSceneFromDatabaseProgressive,
  collectDwgLayouts,
  extractDwgSnapAndShapesPhase,
  filterDwgGpuBuffersByLayers,
  filterDwgGpuBuffersBySingleLayer,
  getDwgLayoutScene,
  hasRenderableDwgGeometry,
  iterateDwgBlockInstanceSegments,
  packDwgSceneGpuBuffers,
  parseDwgBufferToScene,
} from './dwgEngine';
import { computeDwgDiff } from './dwgDiffEngine';
import { decodeCadTextEscapes, normalizeShxFontKey } from './shxFontRegistry';
import { exportDocumentToSvg } from './svgExport';
import { findHoveredVectorShape, findMagneticSnap } from './snapEngine';
import { colorHexToRgbaBytes } from './webglCadRenderer';
import {
  clearCachedLoadedDocuments,
  evictCachedLoadedDocument,
  getCachedLoadedDocument,
  isDocumentCached,
  setCachedLoadedDocument,
} from './docMemoryCache';
import {
  detectBlueprintSourceType,
  isDxfBuffer,
  sniffBlueprintSourceTypeFromHeader,
} from './fileDetection';
import { CadCurvePrimitive, CadDetectedShape, EngineLoadProgress, PdfVectorSegment } from '../types/scalemeter';
import type { LoadedDocument } from './pdfEngine';

test('cadGeometry maps ACI colors, transforms, bulges, B-splines, INSUNITS, and MTEXT cleanly', () => {
  // ACI #7 turns to deep ink for white architectural sheet background
  assert.equal(aciToDisplayHex(7), '#111827');
  // 24-bit RGB trueColor preserved cleanly when dark enough
  assert.equal(aciToDisplayHex(256, 0x0044aa), '#0044aa');

  // 90-degree block rotation transform around origin
  const rotated = transformPoint2D(2, 0, 10, 20, 1, 1, Math.PI / 2);
  assert.ok(Math.abs(rotated.x - 10) < 1e-6);
  assert.ok(Math.abs(rotated.y - 22) < 1e-6);

  // Semicircle bulge (bulge = 1.0) produces smooth intermediate arc vertices
  const arcPts = bulgeToArcPoints({ x: 0, y: 0 }, { x: 10, y: 0 }, 1.0);
  assert.ok(arcPts.length >= 4);
  const midArc = arcPts[Math.floor(arcPts.length / 2)];
  assert.ok(Math.abs(midArc.x - 5) < 1.5);
  assert.ok(midArc.y < -3.5);

  // Quadratic B-spline evaluation stays bounded inside control polygon
  const splinePts = evaluateBSpline(
    2,
    [0, 0, 0, 1, 2, 2, 2],
    [
      { x: 0, y: 0 },
      { x: 5, y: 10 },
      { x: 10, y: 0 },
      { x: 15, y: 10 },
    ],
    undefined,
    20
  );
  assert.ok(splinePts.length >= 12);
  for (const pt of splinePts) {
    assert.ok(pt.x >= -0.01 && pt.x <= 15.01);
    assert.ok(pt.y >= -0.01 && pt.y <= 10.01);
  }

  // INSUNITS mapping (1=in, 2=ft, 4=mm, 5=cm, 6=m)
  assert.deepEqual(mapInsUnitsToUnit(6), { unit: 'm', multiplierToUnit: 1 });
  assert.deepEqual(mapInsUnitsToUnit(4), { unit: 'mm', multiplierToUnit: 1 });
  assert.deepEqual(mapInsUnitsToUnit(2), { unit: 'ft', multiplierToUnit: 1 });
  assert.equal(mapInsUnitsToUnit(0), null);

  // Clean AutoCAD MTEXT markup & special symbols
  assert.equal(cleanCadText('{\\A1;\\fArial|b0|i0;Room A\\P5.25 m%%d %%c200}'), 'Room A 5.25 m° Ø200');
});

test('computeRobustBounds protects floorplan framing against stray extreme outlier coordinates', () => {
  const xs: number[] = [];
  const ys: number[] = [];
  // 50 normal points inside 0..100m x 0..80m architectural plan
  for (let i = 0; i < 50; i++) {
    xs.push((i % 10) * 10);
    ys.push(Math.floor(i / 10) * 20);
  }
  // Inject 1 stray entity far out at 1,000,000
  xs.push(1_000_000);
  ys.push(1_000_000);

  const bounds = computeRobustBounds(xs, ys);
  assert.ok(bounds !== null);
  assert.ok(bounds.maxX < 500, `expected outlier filtered, got maxX=${bounds.maxX}`);
  assert.ok(bounds.maxY < 500, `expected outlier filtered, got maxY=${bounds.maxY}`);
});

test('computeSegmentIntersectionsFast detects dense grid intersections rapidly without quadratic blowup', () => {
  const segments: PdfVectorSegment[] = [];
  // 20 horizontal + 20 vertical lines -> 400 exact grid intersections
  for (let i = 0; i < 20; i++) {
    const pos = 0.05 + (i / 19) * 0.9;
    segments.push({ p1: { x: 0.02, y: pos }, p2: { x: 0.98, y: pos }, lengthNorm: 0.96 });
    segments.push({ p1: { x: pos, y: 0.02 }, p2: { x: pos, y: 0.98 }, lengthNorm: 0.96 });
  }

  const startMs = Date.now();
  const intersections = computeSegmentIntersectionsFast(segments, 10000, 6000);
  const elapsedMs = Date.now() - startMs;

  assert.equal(intersections.length, 400);
  assert.ok(elapsedMs < 200, `expected fast intersection pass (<200ms), took ${elapsedMs}ms`);
});

test('buildDwgSceneFromDatabase flattens nested block INSERTs, skips frozen layers, and extracts CAD scale', () => {
  const scene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 5, MEASUREMENT: 1 },
    tables: {
      LAYER: {
        entries: [
          { name: 'WALLS', colorIndex: 7, off: false, frozen: false } as never,
          { name: 'DEFPOINTS', colorIndex: 8, off: false, frozen: true } as never,
        ],
      },
      BLOCK_RECORD: {
        entries: [
          {
            name: 'DESK_BLOCK',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              {
                type: 'LINE',
                layer: 'WALLS',
                colorIndex: 256,
                startPoint: { x: 0, y: 0, z: 0 },
                endPoint: { x: 200, y: 0, z: 0 },
              },
              {
                type: 'LINE',
                layer: 'WALLS',
                colorIndex: 256,
                startPoint: { x: 200, y: 0, z: 0 },
                endPoint: { x: 200, y: 100, z: 0 },
              },
            ],
          } as never,
        ],
      },
    },
    entities: [
      {
        type: 'LINE',
        layer: 'WALLS',
        colorIndex: 256,
        startPoint: { x: 0, y: 0, z: 0 },
        endPoint: { x: 1000, y: 0, z: 0 },
      },
      {
        type: 'LINE',
        layer: 'WALLS',
        colorIndex: 256,
        startPoint: { x: 0, y: 500, z: 0 },
        endPoint: { x: 1000, y: 500, z: 0 },
      },
      {
        type: 'LINE',
        layer: 'DEFPOINTS',
        colorIndex: 256,
        startPoint: { x: -50000, y: -50000, z: 0 },
        endPoint: { x: 50000, y: 50000, z: 0 },
      },
      {
        type: 'INSERT',
        layer: 'WALLS',
        name: 'DESK_BLOCK',
        insertionPoint: { x: 300, y: 150, z: 0 },
        xScale: 1,
        yScale: 1,
        rotation: 0,
      },
    ],
  } as never);

  assert.equal(scene.cadAutoScale?.unit, 'cm');
  assert.equal(scene.vectorSegments.length, 4, '2 walls + 2 block lines; frozen layer skipped');
  assert.ok(scene.bounds.maxX === 1000 && scene.bounds.minX === 0, 'frozen layer outliers ignored');
});

test('buildDwgSceneFromDatabase isolates *Model_Space from distant *Paper_Space sheets and renders LEADER/HATCH', () => {
  const scene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6 },
    tables: {
      BLOCK_RECORD: {
        entries: [
          {
            name: '*Model_Space',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              {
                type: 'LINE',
                colorIndex: 7,
                startPoint: { x: 100, y: 100, z: 0 },
                endPoint: { x: 120, y: 100, z: 0 },
              },
              {
                type: 'LEADER',
                colorIndex: 3,
                vertices: [
                  { x: 105, y: 105, z: 0 },
                  { x: 115, y: 112, z: 0 },
                ],
              },
              {
                type: 'HATCH',
                colorIndex: 2,
                boundaryPaths: [
                  {
                    boundaryPathTypeFlag: 2,
                    hasBulge: false,
                    isClosed: true,
                    numberOfVertices: 4,
                    vertices: [
                      { x: 102, y: 102, bulge: 0 },
                      { x: 108, y: 102, bulge: 0 },
                      { x: 108, y: 108, bulge: 0 },
                      { x: 102, y: 108, bulge: 0 },
                    ],
                  },
                ],
              },
            ],
          } as never,
          {
            name: '*Paper_Space',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              {
                type: 'LINE',
                colorIndex: 7,
                startPoint: { x: 500000, y: 500000, z: 0 },
                endPoint: { x: 500841, y: 500594, z: 0 },
              },
            ],
          } as never,
        ],
      },
    },
    entities: [
      {
        type: 'LINE',
        colorIndex: 7,
        startPoint: { x: 500000, y: 500000, z: 0 },
        endPoint: { x: 500841, y: 500594, z: 0 },
      },
    ],
  } as never);

  assert.equal(scene.primitives.length, 3, 'LINE + LEADER + HATCH boundary rendered');
  assert.ok(scene.bounds.maxX <= 121 && scene.bounds.minX >= 100, 'Paper_Space coordinates isolated cleanly');
});

test('fileDetection identifies DWG/DXF across extensionless URIs, generic MIMEs, image/vnd.dwg, and unfiltered PDF/Image picks', () => {
  const enc = new TextEncoder();

  // Binary AutoCAD R2000/R2018 DWG header even with NO extension and generic octet-stream MIME
  const dwgHeader = enc.encode('AC1032\x00\x00\x00\x00\x00\x00');
  assert.equal(sniffBlueprintSourceTypeFromHeader(dwgHeader), 'DWG');
  assert.equal(
    detectBlueprintSourceType({ name: 'content_uri_9912', type: 'application/octet-stream' }, dwgHeader),
    'DWG'
  );
  assert.equal(
    isDxfBuffer(dwgHeader.buffer.slice(dwgHeader.byteOffset, dwgHeader.byteOffset + dwgHeader.byteLength), 'plan.dwg'),
    false
  );

  // image/vnd.dwg MIME must NOT be misclassified as IMAGE
  assert.equal(
    detectBlueprintSourceType({ name: 'blueprint', type: 'image/vnd.dwg' }),
    'DWG'
  );

  // UTF-8 BOM + 999 comment DXF header
  const bomDxf = new Uint8Array([
    0xef, 0xbb, 0xbf,
    ...enc.encode('999\r\nExported from AutoCAD\r\n  0\r\nSECTION\r\n  2\r\nHEADER\r\n'),
  ]);
  assert.equal(sniffBlueprintSourceTypeFromHeader(bomDxf), 'DWG');
  assert.equal(
    isDxfBuffer(bomDxf.buffer.slice(bomDxf.byteOffset, bomDxf.byteOffset + bomDxf.byteLength)),
    true
  );

  // PDF chosen inside unfiltered DWG picker still resolves as PDF
  const pdfHead = enc.encode('%PDF-1.7\n');
  assert.equal(
    detectBlueprintSourceType({ name: 'floorplan.pdf', type: 'application/pdf' }, pdfHead, 'DWG'),
    'PDF'
  );

  // PNG chosen inside unfiltered DWG picker still resolves as IMAGE
  const pngHead = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(
    detectBlueprintSourceType({ name: 'site.png', type: 'image/png' }, pngHead, 'DWG'),
    'IMAGE'
  );
});

test('parseDwgBufferToScene parses real ASCII DXF (including UTF-8 BOM & 999 header) via libredwg WASM', async () => {
  const dxfContent = [
    '999', 'Generated DXF comment',
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$INSUNITS',
    '70', '6',
    '9', '$MEASUREMENT',
    '70', '1',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    // Outer 10m x 6m room perimeter LWPOLYLINE
    '0', 'LWPOLYLINE',
    '90', '4',
    '70', '1',
    '10', '0.0', '20', '0.0',
    '10', '10.0', '20', '0.0',
    '10', '10.0', '20', '6.0',
    '10', '0.0', '20', '6.0',
    // Vertical interior partition wall intersecting horizontal borders
    '0', 'LINE',
    '10', '5.0', '20', '-0.5', '30', '0.0',
    '11', '5.0', '21', '6.5', '31', '0.0',
    // Horizontal interior corridor wall intersecting vertical partition wall
    '0', 'LINE',
    '10', '-0.5', '20', '3.0', '30', '0.0',
    '11', '10.5', '21', '3.0', '31', '0.0',
    // Structural column CIRCLE & door swing ARC
    '0', 'CIRCLE',
    '10', '2.5', '20', '4.5', '30', '0.0',
    '40', '0.25',
    '0', 'ARC',
    '10', '5.0', '20', '0.0', '30', '0.0',
    '40', '0.9',
    '50', '0.0',
    '51', '90.0',
    // Dimension label TEXT
    '0', 'TEXT',
    '10', '5.0', '20', '3.2', '30', '0.0',
    '40', '0.35',
    '1', '5.00 m',
    '0', 'ENDSEC',
    '0', 'EOF',
  ].join('\n');

  const encoder = new TextEncoder();
  const payload = encoder.encode(dxfContent);
  const bytes = new Uint8Array(3 + payload.length);
  bytes[0] = 0xef;
  bytes[1] = 0xbb;
  bytes[2] = 0xbf;
  bytes.set(payload, 3);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);

  const scene = await parseDwgBufferToScene(
    buffer,
    'floorplan.dxf',
    './node_modules/@mlightcad/libredwg-web/wasm'
  );

  assert.equal(scene.insUnitsCode, 6);
  assert.ok(scene.cadAutoScale !== null, 'expected CAD INSUNITS auto-scale');
  assert.equal(scene.cadAutoScale.unit, 'm');
  assert.equal(scene.cadAutoScale.label, 'CAD 1:1 (m)');
  assert.ok(scene.cadAutoScale.realLength > 10, 'padded width should exceed 10m room span');

  assert.ok(scene.vectorSegments.length >= 6, `expected >=6 vector segments, got ${scene.vectorSegments.length}`);
  assert.ok(scene.intersections.length >= 3, `expected wall intersections, got ${scene.intersections.length}`);
  assert.ok(scene.primitives.some((p) => p.kind === 'CIRCLE'), 'expected CIRCLE primitive');
  assert.ok(scene.primitives.some((p) => p.kind === 'ARC'), 'expected ARC primitive');

  const hintMatch = scene.textHints.find((h) => Math.abs(h.numericValue - 5) < 1e-6 && h.unit === 'm');
  assert.ok(hintMatch !== undefined, 'expected dimension text hint 5.00 m');

  // Verify O(1) spatial grid lookup hits the partition wall near center (~0.5, 0.5)
  const nearCenter = scene.spatialIndex.querySegmentsNear({ x: 0.5, y: 0.5 }, 0.08, 0.08);
  assert.ok(nearCenter.length >= 1, 'expected spatialIndex to return partition wall near center');
});

test('buildDwgSceneFromDatabase renders MLINE, MULTILEADER, ACAD_TABLE, INSERT.attribs, and Paper_Space/hidden-layer fallbacks', () => {
  // 1. Extended CAD entities in *Model_Space
  const extendedScene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6 },
    tables: {
      BLOCK_RECORD: {
        entries: [
          {
            name: '*Model_Space',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              {
                type: 'MLINE',
                colorIndex: 7,
                flags: 0,
                scale: 1,
                vertices: [
                  {
                    vertex: { x: 0, y: 0, z: 0 },
                    miterDirection: { x: 0, y: 1, z: 0 },
                    lines: [{ segmentParams: [0.1] }, { segmentParams: [-0.1] }],
                  },
                  {
                    vertex: { x: 10, y: 0, z: 0 },
                    miterDirection: { x: 0, y: 1, z: 0 },
                    lines: [{ segmentParams: [0.1] }, { segmentParams: [-0.1] }],
                  },
                ],
              },
              {
                type: 'MULTILEADER',
                colorIndex: 3,
                leaderSections: [
                  {
                    leaderLines: [
                      {
                        vertices: [
                          { x: 2, y: 2, z: 0 },
                          { x: 4, y: 5, z: 0 },
                        ],
                      },
                    ],
                  },
                ],
                textContent: 'Wall A',
                textAnchor: { x: 4.5, y: 5, z: 0 },
                textHeight: 0.3,
              },
              {
                type: 'ACAD_TABLE',
                colorIndex: 7,
                startPoint: { x: 12, y: 8, z: 0 },
                rowHeightArr: [2, 2],
                columnWidthArr: [3, 3],
              },
              {
                type: 'INSERT',
                name: 'MISSING_BLK',
                insertionPoint: { x: 5, y: 5, z: 0 },
                attribs: [
                  {
                    type: 'ATTRIB',
                    text: 'DOOR-01',
                    startPoint: { x: 5.2, y: 5.2, z: 0 },
                    textHeight: 0.25,
                  },
                ],
              },
            ],
          } as never,
        ],
      },
    },
    entities: [],
  } as never);

  const polylineCount = extendedScene.primitives.filter((p) => p.kind === 'POLYLINE').length;
  const textLabels = extendedScene.primitives
    .filter((p) => p.kind === 'TEXT')
    .map((p) => p.text);
  // 2 MLINE parallel lines + 1 MULTILEADER line + 6 ACAD_TABLE grid lines (3 horiz + 3 vert) = 9 polylines
  assert.equal(polylineCount, 9);
  assert.ok(textLabels.includes('Wall A'));
  assert.ok(textLabels.includes('DOOR-01'));

  // 2. *Paper_Space fallback when *Model_Space is empty
  const paperFallbackScene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 4 },
    tables: {
      BLOCK_RECORD: {
        entries: [
          { name: '*Model_Space', entities: [] } as never,
          {
            name: '*Paper_Space0',
            entities: [
              {
                type: 'LINE',
                colorIndex: 7,
                startPoint: { x: 0, y: 0, z: 0 },
                endPoint: { x: 420, y: 297, z: 0 },
              },
            ],
          } as never,
        ],
      },
    },
    entities: [],
  } as never);
  assert.equal(paperFallbackScene.primitives.length, 1);

  // 3. Hidden-layer fallback when all entities reside on off/frozen layers
  const hiddenLayerScene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6 },
    tables: {
      LAYER: {
        entries: [{ name: 'HIDDEN_WALLS', colorIndex: 7, off: true, frozen: false } as never],
      },
    },
    entities: [
      {
        type: 'LINE',
        layer: 'HIDDEN_WALLS',
        colorIndex: 256,
        startPoint: { x: 0, y: 0, z: 0 },
        endPoint: { x: 15, y: 0, z: 0 },
      },
    ],
  } as never);
  assert.equal(hiddenLayerScene.primitives.length, 1);
});

test('fileDetection supports Binary DXF, .dwt templates, >512-byte comment DXFs, and computeRobustBounds flat-axis safety', () => {
  const enc = new TextEncoder();

  // Binary DXF header
  const binDxf = enc.encode('AutoCAD Binary DXF\r\n\x1a\x00');
  assert.equal(sniffBlueprintSourceTypeFromHeader(binDxf), 'DWG');
  assert.equal(
    isDxfBuffer(binDxf.buffer.slice(binDxf.byteOffset, binDxf.byteOffset + binDxf.byteLength)),
    true
  );

  // Long (>512-byte) 999 comment preceding 0\nSECTION
  const longComment = 'A'.repeat(620);
  const longDxf = enc.encode(`999\n${longComment}\n0\nSECTION\n2\nHEADER\n`);
  assert.equal(sniffBlueprintSourceTypeFromHeader(longDxf), 'DWG');
  assert.equal(
    isDxfBuffer(longDxf.buffer.slice(longDxf.byteOffset, longDxf.byteOffset + longDxf.byteLength)),
    true
  );

  // .dwt extension recognized as DWG
  assert.equal(detectBlueprintSourceType({ name: 'arch_template.dwt', type: '' }), 'DWG');

  // computeRobustBounds must not collapse when >95% of vertices share a single X coordinate
  const xs = Array(30).fill(50);
  const ys = Array.from({ length: 30 }, (_, i) => i * 2);
  xs[0] = 2000; // wide horizontal outlier
  ys[0] = 60;
  const bounds = computeRobustBounds(xs, ys);
  assert.ok(bounds !== null);
  assert.equal(bounds.maxX, 2000);
  assert.equal(bounds.minX, 50);
});

test('packDwgSceneGpuBuffers packs polylines, circles, and arcs into normalized GPU typed arrays & colorHexToRgbaBytes parses hex', () => {
  assert.deepEqual(colorHexToRgbaBytes('#111827'), [17, 24, 39, 255]);
  assert.deepEqual(colorHexToRgbaBytes('#f0a'), [255, 0, 170, 255]);

  const packed = packDwgSceneGpuBuffers(
    [
      {
        kind: 'POLYLINE',
        coords: [0, 0, 100, 0, 100, 100],
        closed: true,
        color: '#ff0000',
        minX: 0,
        minY: 0,
        maxX: 100,
        maxY: 100,
      },
      {
        kind: 'CIRCLE',
        cx: 50,
        cy: 50,
        r: 20,
        startAngle: 0,
        endAngle: Math.PI * 2,
        color: '#00ff00',
        minX: 30,
        minY: 30,
        maxX: 70,
        maxY: 70,
      },
      {
        kind: 'ARC',
        cx: 50,
        cy: 50,
        r: 10,
        startAngle: 0,
        endAngle: Math.PI / 2,
        color: '#0000ff',
        minX: 50,
        minY: 50,
        maxX: 60,
        maxY: 60,
      },
      {
        kind: 'TEXT',
        x: 50,
        y: 50,
        text: '10.00 m',
        height: 2,
        rotation: 0,
        color: '#111827',
      },
    ],
    { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 }
  );

  // 3 closed polyline segments (6 verts) + 64 circle segments (128 verts) + 36 arc segments (72 verts) = 206 verts
  assert.equal(packed.gpuLineVertexCount, 206);
  assert.equal(packed.gpuLineCoords.length, 206 * 2);
  assert.equal(packed.gpuLineColors.length, 206 * 4);

  // First segment: (0,0) -> (100,0) in CAD Y-up becomes (0,1) -> (1,1) in normalized screen space
  assert.ok(Math.abs(packed.gpuLineCoords[0] - 0) < 1e-6);
  assert.ok(Math.abs(packed.gpuLineCoords[1] - 1) < 1e-6);
  assert.ok(Math.abs(packed.gpuLineCoords[2] - 1) < 1e-6);
  assert.ok(Math.abs(packed.gpuLineCoords[3] - 1) < 1e-6);
  // Color of first vertex is #ff0000
  assert.deepEqual(Array.from(packed.gpuLineColors.slice(0, 4)), [255, 0, 0, 255]);
});

test('docMemoryCache avoids duplicate parsing and triggers cleanup only on eviction', () => {
  clearCachedLoadedDocuments();
  const cleaned: string[] = [];
  const makeDoc = (id: string) => ({
    sourceType: 'DWG' as const,
    pageCount: 1,
    cleanup: () => {
      cleaned.push(id);
    },
  });

  const d1 = makeDoc('p1');
  const d2 = makeDoc('p2');
  const d3 = makeDoc('p3');
  const d4 = makeDoc('p4');

  setCachedLoadedDocument('p1', d1);
  setCachedLoadedDocument('p2', d2);
  setCachedLoadedDocument('p3', d3);
  assert.equal(getCachedLoadedDocument('p1'), d1); // refreshes p1 recency so p2 becomes oldest
  assert.equal(isDocumentCached(d1), true);

  setCachedLoadedDocument('p4', d4);
  assert.deepEqual(cleaned, ['p2']);
  assert.equal(isDocumentCached(d2), false);
  assert.equal(isDocumentCached(d1), true);

  evictCachedLoadedDocument('p3');
  assert.deepEqual(cleaned, ['p2', 'p3']);
  clearCachedLoadedDocuments();
});

test('buildDwgSceneFromDatabase decodes nested LibreDWG ATTRIB/ATTDEF, aligned TEXT endPoint, and OCS Z=-1 mirrored entities', () => {
  const scene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6 },
    tables: {
      LAYER: {
        entries: [{ name: 'DOORS', colorIndex: 1, off: false, frozen: false } as never],
      },
      BLOCK_RECORD: {
        entries: [
          {
            name: 'DOOR_LEAF',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              // Layer '0' inside INSERT inherits INSERT layer 'DOORS' color (red ACI 1 -> #ff0000)
              {
                type: 'LINE',
                layer: '0',
                colorIndex: 256,
                startPoint: { x: 0, y: 0, z: 0 },
                endPoint: { x: 0, y: 1, z: 0 },
              },
              {
                type: 'ARC',
                layer: '0',
                colorIndex: 256,
                center: { x: 0, y: 0, z: 0 },
                radius: 1,
                startAngle: 0,
                endAngle: Math.PI / 2,
              },
              // Non-constant ATTDEF inside block should be skipped in favor of INSERT.attribs
              {
                type: 'ATTDEF',
                flags: 0,
                text: {
                  text: 'TEMPLATE_TAG',
                  startPoint: { x: 0.5, y: 0.5 },
                  textHeight: 0.2,
                  rotation: 0,
                  halign: 0,
                  valign: 0,
                },
              },
            ],
          } as never,
        ],
      },
    },
    entities: [
      // Mirrored INSERT via OCS extrusion (0, 0, -1) at OCS (10, 5) -> WCS (-10, 5)
      {
        type: 'INSERT',
        layer: 'DOORS',
        colorIndex: 256,
        name: 'DOOR_LEAF',
        insertionPoint: { x: 10, y: 5, z: 0 },
        xScale: 1,
        yScale: 1,
        rotation: 0,
        extrusionDirection: { x: 0, y: 0, z: -1 },
        attribs: [
          // Real LibreDWG nested ATTRIB structure
          {
            type: 'ATTRIB',
            flags: 0,
            text: {
              text: 'D-104',
              startPoint: { x: 0, y: 0 },
              endPoint: { x: -10.5, y: 5.5 },
              textHeight: 0.3,
              rotation: 0,
              halign: 1,
              valign: 2,
            },
          },
          // Invisible ATTRIB (flags & 1) must be hidden
          {
            type: 'ATTRIB',
            flags: 1,
            text: {
              text: 'HIDDEN_META',
              startPoint: { x: 0, y: 0 },
              endPoint: { x: -10.5, y: 6.0 },
              textHeight: 0.3,
              rotation: 0,
              halign: 0,
              valign: 0,
            },
          },
        ],
      },
      // Centered TEXT whose startPoint LibreDWG zeros to (0,0) while endPoint holds real coords (20, 12)
      {
        type: 'TEXT',
        layer: 'DOORS',
        colorIndex: 7,
        text: 'Living Room',
        startPoint: { x: 0, y: 0 },
        endPoint: { x: 20, y: 12 },
        textHeight: 0.4,
        rotation: 0,
        halign: 1,
        valign: 2,
      },
      // Aligned TEXT where endPoint is bogus (0,0) while startPoint is valid -> preserve startPoint
      {
        type: 'TEXT',
        layer: 'DOORS',
        colorIndex: 7,
        text: 'Kitchen',
        startPoint: { x: 15, y: 8 },
        endPoint: { x: 0, y: 0 },
        textHeight: 0.4,
        rotation: 0,
        halign: 1,
        valign: 2,
      },
      // Mirrored LWPOLYLINE via OCS extrusion (0, 0, -1)
      {
        type: 'LWPOLYLINE',
        layer: 'DOORS',
        colorIndex: 7,
        flag: 0,
        extrusionDirection: { x: 0, y: 0, z: -1 },
        vertices: [
          { x: 3, y: 2, bulge: 0 },
          { x: 5, y: 2, bulge: 0 },
        ],
      },
    ],
  } as never);

  const texts = scene.primitives.filter((p) => p.kind === 'TEXT');
  const doorLabel = texts.find((t) => t.text === 'D-104');
  const livingLabel = texts.find((t) => t.text === 'Living Room');
  const kitchenLabel = texts.find((t) => t.text === 'Kitchen');

  assert.ok(doorLabel, 'expected nested LibreDWG ATTRIB text D-104');
  assert.ok(Math.abs(doorLabel.x - -10.5) < 1e-4 && Math.abs(doorLabel.y - 5.5) < 1e-4);
  assert.equal(texts.some((t) => t.text === 'HIDDEN_META'), false, 'invisible ATTRIB skipped');
  assert.equal(texts.some((t) => t.text === 'TEMPLATE_TAG'), false, 'non-constant ATTDEF in INSERT skipped');

  assert.ok(livingLabel, 'expected centered TEXT Living Room');
  assert.ok(Math.abs(livingLabel.x - 20) < 1e-4 && Math.abs(livingLabel.y - 12) < 1e-4);
  assert.equal(livingLabel.align, 'center');
  assert.equal(livingLabel.baseline, 'middle');

  assert.ok(kitchenLabel, 'expected Kitchen to keep startPoint when endPoint is (0,0)');
  assert.ok(Math.abs(kitchenLabel.x - 15) < 1e-4 && Math.abs(kitchenLabel.y - 8) < 1e-4);

  // Verify Z=-1 mirrored LWPOLYLINE flipped X from [3,5] to [-3,-5]
  const polys = scene.primitives.filter((p) => p.kind === 'POLYLINE');
  assert.ok(
    polys.some((p) => p.coords.includes(-3) && p.coords.includes(-5)),
    'expected OCS z=-1 LWPOLYLINE mirrored X coords'
  );
  // Verify mirrored INSERT at OCS (10,5) flattened ARC to WCS around cx=-10 and inherited red layer color
  assert.ok(
    polys.some((p) => p.color === '#ff0000' && p.minX <= -10 && p.maxX <= -9.9),
    'expected mirrored INSERT door leaf + layer 0 inheritance'
  );
});

test('buildDwgSceneFromDatabase renders HATCH elliptic/spline edges, fallback DIMENSIONs, ACAD_TABLE cells, MULTILEADER blocks, RAY/XLINE, and extra entities', () => {
  const scene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6 },
    tables: {
      BLOCK_RECORD: {
        entries: [
          {
            name: 'CALLOUT_BUBBLE',
            handle: 'A1',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              { type: 'CIRCLE', center: { x: 0, y: 0 }, radius: 1, colorIndex: 3 },
            ],
          } as never,
        ],
      },
    },
    entities: [
      // Solid frame (establishes 0..40 x 0..30 bounds)
      {
        type: 'LWPOLYLINE',
        colorIndex: 7,
        flag: 1,
        vertices: [
          { x: 0, y: 0, bulge: 0 },
          { x: 40, y: 0, bulge: 0 },
          { x: 40, y: 30, bulge: 0 },
          { x: 0, y: 30, bulge: 0 },
        ],
      },
      // HATCH with Elliptic + Spline + Circular CW edges
      {
        type: 'HATCH',
        colorIndex: 4,
        boundaryPaths: [
          {
            boundaryPathTypeFlag: 0,
            edges: [
              {
                type: 2,
                center: { x: 10, y: 10 },
                radius: 2,
                startAngle: 0,
                endAngle: Math.PI / 2,
                isCCW: false,
              },
              {
                type: 3,
                center: { x: 20, y: 10 },
                end: { x: 3, y: 0 },
                lengthOfMinorAxis: 0.5,
                startAngle: 0,
                endAngle: Math.PI,
                isCCW: true,
              },
              {
                type: 4,
                degree: 2,
                knots: [0, 0, 0, 1, 1, 1],
                controlPoints: [
                  { x: 5, y: 20 },
                  { x: 8, y: 25 },
                  { x: 12, y: 20 },
                ],
              },
            ],
          },
        ],
      },
      // Fallback Rotated DIMENSION with '<> m' substitution (no *D block)
      {
        type: 'DIMENSION',
        subclassMarker: 'AcDbRotatedDimension',
        dimensionType: 0,
        definitionPoint: { x: 35, y: 5, z: 0 },
        subDefinitionPoint1: { x: 5, y: 2, z: 0 },
        subDefinitionPoint2: { x: 35, y: 2, z: 0 },
        rotationAngle: 0,
        measurement: 30,
        text: '<> m',
      },
      // Fallback Angular DIMENSION in radians (Math.PI / 2 -> 90°)
      {
        type: 'DIMENSION',
        subclassMarker: 'AcDb3PointAngularDimension',
        dimensionType: 5,
        centerPoint: { x: 20, y: 15, z: 0 },
        subDefinitionPoint1: { x: 25, y: 15, z: 0 },
        subDefinitionPoint2: { x: 20, y: 20, z: 0 },
        arcPoint: { x: 23, y: 18, z: 0 },
        measurement: Math.PI / 2,
      },
      // MULTILEADER with blockContent handle & blockAttributes
      {
        type: 'MULTILEADER',
        hasBlock: true,
        textHeight: 0.8,
        blockContent: {
          blockContentId: '0xA1',
          position: { x: 30, y: 24, z: 0 },
        },
        blockAttributes: [{ text: 'K-07' }],
        leaderSections: [
          {
            leaderLines: [{ vertices: [{ x: 26, y: 20, z: 0 }, { x: 29, y: 24, z: 0 }] }],
          },
        ],
      },
      // ACAD_TABLE with cell strings
      {
        type: 'ACAD_TABLE',
        startPoint: { x: 2, y: 28, z: 0 },
        rowHeightArr: [2],
        columnWidthArr: [6, 6],
        rowCount: 1,
        columnCount: 2,
        cells: [
          { text: 'DOOR SCHEDULE', textHeight: 0.6 },
          { text: 'QTY', textHeight: 0.6 },
        ],
      },
      // Construction XLINE & RAY + ARCALIGNEDTEXT + IMAGE + WIPEOUT + TOLERANCE + SECTION + OLE2FRAME
      { type: 'XLINE', firstPoint: { x: 20, y: 15, z: 0 }, unitDirection: { x: 1, y: 0, z: 0 } },
      { type: 'RAY', firstPoint: { x: 10, y: 15, z: 0 }, unitDirection: { x: 0, y: 1, z: 0 } },
      {
        type: 'ARCALIGNEDTEXT',
        text: 'CURVED SIGN',
        center: { x: 20, y: 5, z: 0 },
        radius: 3,
        startAngle: 0,
        endAngle: Math.PI,
        textSize: 0.5,
      },
      {
        type: 'IMAGE',
        position: { x: 1, y: 1, z: 0 },
        uPixel: { x: 0.01, y: 0, z: 0 },
        vPixel: { x: 0, y: 0.01, z: 0 },
        imageSize: { x: 200, y: 100 },
      },
      {
        type: 'WIPEOUT',
        position: { x: 12, y: 12, z: 0 },
        uPixel: { x: 4, y: 0, z: 0 },
        vPixel: { x: 0, y: 3, z: 0 },
        imageSize: { x: 1, y: 1 },
        clippingBoundaryPath: [
          { x: -0.5, y: -0.5 },
          { x: 0.5, y: -0.5 },
          { x: 0.5, y: 0.5 },
          { x: -0.5, y: 0.5 },
        ],
      },
      { type: 'TOLERANCE', text: '%%v0.05%%vA', insertionPoint: { x: 8, y: 8, z: 0 } },
      {
        type: 'SECTION',
        name: 'SEC-A',
        vertices: [{ x: 1, y: 25, z: 0 }, { x: 8, y: 25, z: 0 }],
      },
      {
        type: 'OLE2FRAME',
        leftUpPoint: { x: 32, y: 28, z: 0 },
        rightDownPoint: { x: 38, y: 22, z: 0 },
      },
    ],
  } as never);

  const texts = scene.primitives.filter((p) => p.kind === 'TEXT').map((t) => t.text);
  assert.ok(texts.includes('30 m'), 'expected <> substitution on DIMENSION');
  assert.ok(texts.includes('90°'), 'expected angular dimension conversion to degrees');
  assert.ok(texts.includes('K-07'), 'expected MULTILEADER block attribute text');
  assert.ok(texts.includes('DOOR SCHEDULE') && texts.includes('QTY'), 'expected ACAD_TABLE cell texts');
  assert.ok(texts.includes('CURVED SIGN'), 'expected ARCALIGNEDTEXT');
  assert.ok(texts.includes('| 0.05 | A'), 'expected TOLERANCE text');
  assert.ok(texts.includes('SEC-A'), 'expected SECTION label');
  assert.ok(
    scene.primitives.some((p) => p.kind === 'CIRCLE' && Math.abs(p.cx - 30) < 1e-4 && Math.abs(p.cy - 24) < 1e-4),
    'expected MULTILEADER blockContent geometry resolved by handle'
  );
  // Clipped XLINE & RAY should stay tightly within paddedBounds (bounds remained 0..40 x 0..30)
  assert.equal(scene.bounds.minX, 0);
  assert.equal(scene.bounds.maxX, 40);
  assert.ok(scene.gpuLineVertexCount > 0);
});

test('computeRobustBounds preserves wide asymmetric architectural wings while filtering 1e6 extreme outliers', () => {
  const xs: number[] = [];
  const ys: number[] = [];
  // Dense furniture cluster in one room (0..10 x 0..10, 60 vertices)
  for (let i = 0; i < 60; i++) {
    xs.push((i % 10));
    ys.push(Math.floor(i / 10));
  }
  // Real east wing / site boundary spanning up to 220 (22x core width)
  xs.push(220, 220, 0, 180);
  ys.push(0, 160, 160, 160);

  const wingBounds = computeRobustBounds(xs, ys);
  assert.ok(wingBounds !== null);
  assert.equal(wingBounds.maxX, 220, 'wide architectural wing (22x dense core) must not be cropped');
  assert.equal(wingBounds.maxY, 160);
});

test('parseDwgBufferToScene decodes DXF ATTRIBs inside INSERT, centered TEXT endPoint, Z=-1 INSERT, and RAY via WASM', async () => {
  const dxf = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$INSUNITS',
    '70', '6',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'BLOCKS',
    '0', 'BLOCK',
    '8', '0',
    '2', 'TAG_SYM',
    '70', '2',
    '10', '0.0', '20', '0.0', '30', '0.0',
    '0', 'CIRCLE',
    '8', '0',
    '10', '0.0', '20', '0.0', '30', '0.0',
    '40', '0.6',
    '0', 'ATTDEF',
    '8', '0',
    '10', '0.0', '20', '0.0', '30', '0.0',
    '40', '0.4',
    '1', 'DEFAULT_TAG',
    '2', 'ROOM_TAG',
    '3', 'Tag:',
    '70', '0',
    '0', 'ENDBLK',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    '0', 'LWPOLYLINE',
    '90', '4',
    '70', '1',
    '10', '0.0', '20', '0.0',
    '10', '20.0', '20', '0.0',
    '10', '20.0', '20', '12.0',
    '10', '0.0', '20', '12.0',
    // INSERT with OCS Z=-1 (mirrored X from OCS 5,6 -> WCS -5,6... wait use negative OCS -5,6 -> WCS +5,6!)
    '0', 'INSERT',
    '8', '0',
    '2', 'TAG_SYM',
    '66', '1',
    '10', '-5.0', '20', '6.0', '30', '0.0',
    '210', '0.0', '220', '0.0', '230', '-1.0',
    '0', 'ATTRIB',
    '8', '0',
    '10', '5.0', '20', '6.0', '30', '0.0',
    '40', '0.45',
    '1', 'RM-101',
    '2', 'ROOM_TAG',
    '70', '0',
    '0', 'SEQEND',
    // Centered TEXT anchored via 11/21 = (12, 8)
    '0', 'TEXT',
    '8', '0',
    '10', '0.0', '20', '0.0', '30', '0.0',
    '40', '0.5',
    '1', 'CONFERENCE',
    '72', '1',
    '73', '2',
    '11', '12.0', '21', '8.0', '31', '0.0',
    // Construction RAY
    '0', 'RAY',
    '8', '0',
    '10', '1.0', '20', '1.0', '30', '0.0',
    '11', '1.0', '21', '0.0', '31', '0.0',
    '0', 'ENDSEC',
    '0', 'EOF',
  ].join('\n');

  const enc = new TextEncoder().encode(dxf);
  const scene = await parseDwgBufferToScene(
    enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength),
    'complete.dxf',
    './node_modules/@mlightcad/libredwg-web/wasm'
  );

  const texts = scene.primitives.filter((p) => p.kind === 'TEXT');
  assert.ok(texts.some((t) => t.text === 'RM-101'), 'expected real DXF ATTRIB RM-101');
  assert.equal(texts.some((t) => t.text === 'DEFAULT_TAG'), false, 'template ATTDEF skipped');
  const conf = texts.find((t) => t.text === 'CONFERENCE');
  assert.ok(conf && Math.abs(conf.x - 12) < 1e-4 && Math.abs(conf.y - 8) < 1e-4, 'expected centered TEXT at (12,8)');
  assert.ok(
    scene.primitives.some((p) => p.kind === 'CIRCLE' && Math.abs(p.cx - 5) < 1e-4 && Math.abs(p.cy - 6) < 1e-4),
    'expected OCS z=-1 INSERT circle mirrored to WCS (+5, +6)'
  );
  // RAY adds horizontal segment starting at x=1, y=1
  assert.ok(
    scene.primitives.some((p) => p.kind === 'POLYLINE' && p.coords.length === 4 && Math.abs(p.coords[0] - 1) < 1e-3 && Math.abs(p.coords[1] - 1) < 1e-3),
    'expected clipped construction RAY'
  );
});

test('cadGeometry preserves vivid chromatic hues for yellow, cyan, green, TrueColor layers, named colors, and MULTILEADER raw colors', () => {
  const hexSat = (hex: string): number => {
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    return max === min ? 0 : (max - min) / (1 - Math.abs(max + min - 1));
  };

  // Bright yellow (#FFFF00 / ACI 2) and cyan (ACI 4) must keep chromatic hue & saturation, never turn gray
  const yellowHex = aciToDisplayHex(2);
  assert.notEqual(yellowHex, '#1e293b');
  assert.notEqual(yellowHex, '#111827');
  assert.ok(hexSat(yellowHex) > 0.7, `expected vivid gold/amber for ACI #2, got ${yellowHex}`);

  const cyanHex = aciToDisplayHex(4);
  assert.ok(hexSat(cyanHex) > 0.7, `expected vivid cyan/teal for ACI #4, got ${cyanHex}`);

  // Pure white (#FFFFFF) inverts cleanly to dark ink
  assert.equal(rgbToDisplayHex(0xffffff), '#111827');
  // Bright green (#00FF00) keeps chromatic green
  const greenHex = rgbToDisplayHex(0x00ff00);
  assert.ok(hexSat(greenHex) > 0.8 && parseInt(greenHex.slice(3, 5), 16) > parseInt(greenHex.slice(1, 3), 16));

  // TrueColor layer (colorIndex 256, layerTrueColor = 0x0088FF) resolves cleanly
  const layerTcHex = aciToDisplayHex(256, undefined, 256, 0x0088ff);
  assert.ok(parseInt(layerTcHex.slice(5, 7), 16) > 180, `expected blue channel > 180, got ${layerTcHex}`);

  // Named Pantone/RAL fallback
  const namedHex = aciToDisplayHex(undefined, undefined, 7, undefined, 'PANTONE Red', false);
  assert.ok(parseInt(namedHex.slice(1, 3), 16) > 150, `expected PANTONE Red, got ${namedHex}`);

  // MULTILEADER raw 0xC2 (TrueColor) and 0xC3 (ACI) decoding
  assert.deepEqual(decodeMLeaderRawColor(0xc2_ff5500), { trueColor: 0xff5500 });
  assert.deepEqual(decodeMLeaderRawColor(0xc3_000001), { colorIndex: 1 });
  assert.deepEqual(decodeMLeaderRawColor(0xc0_000000), { colorIndex: 256 });
});

test('buildDwgSceneFromDatabase handles ByBlock inheritance, HATCH solid+pattern fills, SPLINE fitPoints, SOLID quads, POINTs, MULTILEADER colors, and GPU fills', () => {
  const db = {
    header: { $INSUNITS: 6 },
    tables: {
      LAYER: {
        entries: [
          { name: 'WALLS', standardFlag: 0, colorIndex: 1, frozen: false, off: false },
          { name: 'GREEN_TC', standardFlag: 0, colorIndex: 256, color: 0x00aa44, frozen: false, off: false },
          { name: 'YELLOW_L', standardFlag: 0, colorIndex: 2, frozen: false, off: false },
        ],
      },
      BLOCK_RECORD: {
        entries: [
          {
            name: '*Model_Space',
            entities: [
              // Regular ByLayer entity with bogus color: 0 (__hasTrueColor falsy) -> must use YELLOW_L gold, NOT black!
              {
                type: 'LINE',
                layer: 'YELLOW_L',
                colorIndex: 256,
                color: 0,
                startPoint: { x: 0, y: 0, z: 0 },
                endPoint: { x: 20, y: 0, z: 0 },
              },
              // Explicit TrueColor #000000 with __hasTrueColor: true -> stays #000000
              {
                type: 'LINE',
                layer: 'YELLOW_L',
                colorIndex: 256,
                color: 0,
                __hasTrueColor: true,
                startPoint: { x: 0, y: 20, z: 0 },
                endPoint: { x: 20, y: 20, z: 0 },
              },
              // Solid HATCH -> triangulated FILL + GPU fill buffers
              {
                type: 'HATCH',
                layer: 'GREEN_TC',
                colorIndex: 256,
                solidFill: 1,
                boundaryPaths: [
                  {
                    boundaryPathTypeFlag: 2,
                    vertices: [
                      { x: 2, y: 2 },
                      { x: 8, y: 2 },
                      { x: 8, y: 8 },
                      { x: 2, y: 8 },
                    ],
                  },
                ],
              },
              // Patterned HATCH -> diagonal pattern segments inside box
              {
                type: 'HATCH',
                layer: 'WALLS',
                colorIndex: 256,
                solidFill: 0,
                definitionLines: [
                  { angle: Math.PI / 4, base: { x: 0, y: 0 }, offset: { x: 0, y: 1.5 }, dashLengths: [] },
                ],
                boundaryPaths: [
                  {
                    boundaryPathTypeFlag: 2,
                    vertices: [
                      { x: 10, y: 2 },
                      { x: 16, y: 2 },
                      { x: 16, y: 8 },
                      { x: 10, y: 8 },
                    ],
                  },
                ],
              },
              // SPLINE using fitPoints only (no controlPoints)
              {
                type: 'SPLINE',
                layer: 'WALLS',
                colorIndex: 256,
                controlPoints: [],
                fitPoints: [
                  { x: 1, y: 12, z: 0 },
                  { x: 5, y: 15, z: 0 },
                  { x: 10, y: 11, z: 0 },
                  { x: 14, y: 14, z: 0 },
                ],
              },
              // SOLID quad -> FILL + outline
              {
                type: 'SOLID',
                layer: 'WALLS',
                colorIndex: 256,
                corner1: { x: 22, y: 2, z: 0 },
                corner2: { x: 26, y: 2, z: 0 },
                corner3: { x: 22, y: 6, z: 0 },
                corner4: { x: 26, y: 6, z: 0 },
              },
              // INSERT whose child CIRCLE uses ByBlock (colorIndex: 0)
              {
                type: 'INSERT',
                name: 'BYBLOCK_SYM',
                layer: '0',
                colorIndex: 5, // Blue!
                insertionPoint: { x: 30, y: 10, z: 0 },
                xScale: 1,
                yScale: 1,
                zScale: 1,
                rotation: 0,
              },
              // POINT entity -> crosshair lines
              {
                type: 'POINT',
                layer: 'WALLS',
                colorIndex: 256,
                position: { x: 25, y: 15, z: 0 },
              },
              // MULTILEADER with independent leader/text/block colors
              {
                type: 'MULTILEADER',
                layer: '0',
                leaderLineColor: 0xc3_000001, // ACI 1 red
                textColor: 0xc2_007700, // TrueColor green
                textContent: 'CALLOUT-A',
                textAnchor: { x: 34, y: 18, z: 0 },
                textHeight: 1.0,
                doglegEnabled: true,
                doglegLength: 1.2,
                leaderSections: [
                  {
                    doglegVectorSet: true,
                    doglegVector: { x: 1, y: 0, z: 0 },
                    doglegLength: 1.2,
                    lastLeaderLinePoint: { x: 31, y: 18, z: 0 },
                    leaderLines: [
                      {
                        vertices: [
                          { x: 28, y: 14, z: 0 },
                          { x: 31, y: 18, z: 0 },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            name: 'BYBLOCK_SYM',
            entities: [
              {
                type: 'CIRCLE',
                layer: '0',
                colorIndex: 0, // ByBlock -> inherits INSERT ACI 5 Blue
                center: { x: 0, y: 0, z: 0 },
                radius: 2,
              },
            ],
          },
        ],
      },
    },
    entities: [],
  };

  const scene = buildDwgSceneFromDatabase(db as unknown as Parameters<typeof buildDwgSceneFromDatabase>[0]);

  const yellowLine = scene.primitives.find(
    (p) => p.kind === 'POLYLINE' && p.coords[0] === 0 && p.coords[1] === 0 && p.coords[2] === 20
  );
  assert.ok(yellowLine && yellowLine.color !== '#000000' && yellowLine.color !== '#1e293b', `expected yellow layer color, got ${yellowLine?.color}`);

  const trueBlackLine = scene.primitives.find(
    (p) => p.kind === 'POLYLINE' && p.coords[0] === 0 && p.coords[1] === 20
  );
  assert.equal(trueBlackLine?.color, '#000000', 'explicit TrueColor #000000 should be preserved');

  // Solid HATCH + SOLID quad produce FILL primitives and GPU fill triangles
  const fills = scene.primitives.filter((p) => p.kind === 'FILL');
  assert.ok(fills.length >= 2, `expected FILL primitives from HATCH + SOLID, got ${fills.length}`);
  assert.ok(scene.gpuFillVertexCount >= 6, 'expected GPU fill triangle vertices');
  assert.equal(scene.gpuFillCoords.length, scene.gpuFillVertexCount * 2);
  assert.equal(scene.gpuFillColors.length, scene.gpuFillVertexCount * 4);

  // Patterned HATCH creates diagonal line segments inside x:[10..16], y:[2..8]
  const hatchPatternSegs = scene.primitives.filter(
    (p) =>
      p.kind === 'POLYLINE' &&
      p.coords.length === 4 &&
      p.coords[0] >= 9.9 &&
      p.coords[2] <= 16.1 &&
      p.coords[1] >= 1.9 &&
      p.coords[3] <= 8.1
  );
  assert.ok(hatchPatternSegs.length >= 3, 'expected patterned HATCH diagonal fill lines');

  // SPLINE fitPoints smoothed to > 4 polyline vertices
  const splinePoly = scene.primitives.find(
    (p) => p.kind === 'POLYLINE' && p.coords.length > 20 && Math.abs(p.coords[0] - 1) < 1e-3 && Math.abs(p.coords[1] - 12) < 1e-3
  );
  assert.ok(splinePoly, 'expected smoothed SPLINE from fitPoints');

  // ByBlock CIRCLE inside INSERT inherits blue color (#2563eb / ACI 5)
  const byBlockCircle = scene.primitives.find((p) => p.kind === 'CIRCLE' && Math.abs(p.cx - 30) < 1e-4);
  assert.equal(byBlockCircle?.color, aciToDisplayHex(5), 'ByBlock entity must inherit parent INSERT color');

  // POINT produces 2 crosshair POLYLINE primitives at (25, 15)
  const crosshairs = scene.primitives.filter(
    (p) =>
      p.kind === 'POLYLINE' &&
      p.coords.length === 4 &&
      Math.abs((p.coords[0] + p.coords[2]) / 2 - 25) < 1e-3 &&
      Math.abs((p.coords[1] + p.coords[3]) / 2 - 15) < 1e-3
  );
  assert.equal(crosshairs.length, 2, 'expected 2 crosshair segments for POINT');

  // MULTILEADER text uses green TrueColor while leader uses red ACI 1
  const mleaderText = scene.primitives.find((p) => p.kind === 'TEXT' && p.text === 'CALLOUT-A');
  assert.ok(mleaderText, 'expected CALLOUT-A multileader text');
  assert.equal(mleaderText.color, rgbToDisplayHex(0x007700));
});

test('buildDwgSceneFromDatabase merges duplicate *Model_Space blocks and falls back to *Paper_Space when Model only contains VIEWPORTs', () => {
  // Case 1: Duplicate *Model_Space blocks + top-level entities not in block
  const dupDb = {
    tables: {
      LAYER: { entries: [{ name: '0', colorIndex: 7 }] },
      BLOCK_RECORD: {
        entries: [
          {
            name: '*Model_Space',
            handle: '1F',
            entities: [{ type: 'LINE', handle: 'L1', layer: '0', startPoint: { x: 0, y: 0 }, endPoint: { x: 10, y: 0 } }],
          },
          {
            name: '*Model_Space',
            handle: '1F',
            entities: [{ type: 'LINE', handle: 'L2', layer: '0', startPoint: { x: 10, y: 0 }, endPoint: { x: 10, y: 10 } }],
          },
        ],
      },
    },
    entities: [
      { type: 'LINE', handle: 'L1', ownerBlockRecordSoftId: '1F', layer: '0', startPoint: { x: 0, y: 0 }, endPoint: { x: 10, y: 0 } }, // duplicate of block[0]
      { type: 'LINE', handle: 'L3', ownerBlockRecordSoftId: '1F', layer: '0', startPoint: { x: 10, y: 10 }, endPoint: { x: 0, y: 10 } }, // unique *Model_Space owner entity
    ],
  };
  const dupScene = buildDwgSceneFromDatabase(dupDb as unknown as Parameters<typeof buildDwgSceneFromDatabase>[0]);
  assert.equal(dupScene.primitives.length, 3, 'all 3 unique lines across duplicate *Model_Space + db.entities must render without duplicate');

  // Case 2: Model Space has only 1 VIEWPORT placeholder, while *Paper_Space has full layout
  const paperOnlyDb = {
    tables: {
      LAYER: { entries: [{ name: '0', colorIndex: 7 }] },
      BLOCK_RECORD: {
        entries: [
          {
            name: '*Model_Space',
            entities: [
              { type: 'VIEWPORT', layer: '0', centerPoint: { x: 50, y: 50 }, width: 100, height: 100 },
            ],
          },
          {
            name: '*Paper_Space',
            entities: [
              { type: 'LINE', layer: '0', startPoint: { x: 0, y: 0 }, endPoint: { x: 100, y: 0 } },
              { type: 'LINE', layer: '0', startPoint: { x: 100, y: 0 }, endPoint: { x: 100, y: 60 } },
              { type: 'LINE', layer: '0', startPoint: { x: 100, y: 60 }, endPoint: { x: 0, y: 60 } },
              { type: 'LINE', layer: '0', startPoint: { x: 0, y: 60 }, endPoint: { x: 0, y: 0 } },
            ],
          },
        ],
      },
    },
    entities: [],
  };
  const paperScene = buildDwgSceneFromDatabase(paperOnlyDb as unknown as Parameters<typeof buildDwgSceneFromDatabase>[0]);
  assert.equal(paperScene.primitives.length, 4, 'Paper_Space layout should be used when Model Space only contains VIEWPORTs');
});

test('parseDwgBufferToScene enriches colors, SOLID fills, SPLINE fitPoints, and entity TrueColor/ACI via real LibreDWG WASM', async () => {
  const dxfLayers = [
    '0', 'SECTION',
    '2', 'HEADER',
    '9', '$ACADVER', '1', 'AC1027',
    '9', '$DWGCODEPAGE', '1', 'ANSI_1252',
    '9', '$INSUNITS', '70', '6',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'TABLES',
    '0', 'TABLE', '2', 'LAYER', '70', '4',
    '0', 'LAYER', '2', 'WALL_RED', '70', '0', '62', '1', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'ANNO_YELLOW', '70', '0', '62', '2', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'UTIL_CYAN', '70', '0', '62', '4', '6', 'CONTINUOUS',
    '0', 'LAYER', '2', 'DOOR_GREEN', '70', '0', '62', '3', '6', 'CONTINUOUS',
    '0', 'ENDTAB',
    '0', 'ENDSEC',
    '0', 'SECTION',
    '2', 'ENTITIES',
    // Red wall rectangle on WALL_RED (ByLayer)
    '0', 'LWPOLYLINE', '8', 'WALL_RED', '90', '4', '70', '1',
    '10', '0.0', '20', '0.0',
    '10', '30.0', '20', '0.0',
    '10', '30.0', '20', '20.0',
    '10', '0.0', '20', '20.0',
    // Yellow line on ANNO_YELLOW (ByLayer)
    '0', 'LINE', '8', 'ANNO_YELLOW', '10', '2.0', '20', '2.0', '30', '0.0', '11', '28.0', '21', '2.0', '31', '0.0',
    // Cyan pipe on UTIL_CYAN (ByLayer)
    '0', 'LINE', '8', 'UTIL_CYAN', '10', '2.0', '20', '18.0', '30', '0.0', '11', '28.0', '21', '18.0', '31', '0.0',
    // Green SOLID quad on DOOR_GREEN (produces FILL)
    '0', 'SOLID', '8', 'DOOR_GREEN',
    '10', '5.0', '20', '5.0', '30', '0.0',
    '11', '10.0', '21', '5.0', '31', '0.0',
    '12', '5.0', '22', '10.0', '32', '0.0',
    '13', '10.0', '23', '10.0', '33', '0.0',
    // Explicit 24-bit TrueColor circle (0x0066CC blue)
    '0', 'CIRCLE', '8', '0', '420', String(0x0066cc), '10', '20.0', '20', '10.0', '30', '0.0', '40', '2.0',
    // SPLINE with fitPoints only
    '0', 'SPLINE', '8', 'UTIL_CYAN', '70', '0', '71', '3', '72', '0', '73', '0', '74', '4',
    '11', '12.0', '21', '6.0', '31', '0.0',
    '11', '15.0', '21', '12.0', '31', '0.0',
    '11', '19.0', '21', '7.0', '31', '0.0',
    '11', '23.0', '21', '14.0', '31', '0.0',
    '0', 'ENDSEC',
    '0', 'EOF',
  ].join('\n');

  const enc = new TextEncoder().encode(dxfLayers);
  const scene = await parseDwgBufferToScene(
    enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength),
    'colored-plan.dxf',
    './node_modules/@mlightcad/libredwg-web/wasm'
  );

  const distinctColors = new Set(scene.primitives.map((p) => p.color));
  assert.ok(distinctColors.size >= 5, `expected >= 5 distinct CAD colors, got ${Array.from(distinctColors).join(', ')}`);
  assert.equal(distinctColors.has(aciToDisplayHex(1)), true, 'expected WALL_RED color');
  assert.equal(distinctColors.has(aciToDisplayHex(2)), true, 'expected ANNO_YELLOW color');
  assert.equal(distinctColors.has(aciToDisplayHex(4)), true, 'expected UTIL_CYAN color');
  assert.equal(distinctColors.has(rgbToDisplayHex(0x0066cc)), true, 'expected 24-bit TrueColor #0066cc');
  assert.ok(scene.gpuFillVertexCount >= 3, 'expected GPU fill triangles from SOLID');
  assert.ok(
    scene.primitives.some((p) => p.kind === 'POLYLINE' && p.coords.length >= 20),
    'expected SPLINE fitPoints polyline via WASM'
  );

  // Also test ByBlock inheritance inside INSERT via real WASM (omitting partial TABLES section so LibreDWG auto-registers BLOCKS)
  const dxfBlock = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'BLOCKS',
    '0', 'BLOCK', '8', '0', '2', 'VALVE_SYM', '70', '0', '10', '0.0', '20', '0.0', '30', '0.0',
    '0', 'CIRCLE', '8', '0', '62', '0', '10', '0.0', '20', '0.0', '30', '0.0', '40', '1.2',
    '0', 'ENDBLK',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'INSERT', '8', '0', '2', 'VALVE_SYM', '62', '6', '10', '20.0', '20', '10.0', '30', '0.0',
    '0', 'ENDSEC', '0', 'EOF',
  ].join('\n');
  const encBlk = new TextEncoder().encode(dxfBlock);
  const blkScene = await parseDwgBufferToScene(
    encBlk.buffer.slice(encBlk.byteOffset, encBlk.byteOffset + encBlk.byteLength),
    'byblock-insert.dxf',
    './node_modules/@mlightcad/libredwg-web/wasm'
  );
  const byBlockCircle = blkScene.primitives.find((p) => p.kind === 'CIRCLE' && Math.abs(p.cx - 20) < 1e-4);
  assert.equal(byBlockCircle?.color, aciToDisplayHex(6), 'expected ByBlock Magenta INSERT color via WASM');
});

test('deep CAD fixes: HATCH island holes, patterned HATCH fallback, large-knot BSpline, and wide curved LWPOLYLINE', () => {
  // 1) bridgePolygonHoles keeps central island hollow during triangulation
  const outer = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ];
  const hole = [
    { x: 3, y: 3 },
    { x: 7, y: 3 },
    { x: 7, y: 7 },
    { x: 3, y: 7 },
  ];
  const bridged = bridgePolygonHoles(outer, [hole]);
  const tris = triangulateSimplePolygon(bridged);
  assert.ok(tris.length >= 18, `expected hollow ring triangulation, got ${tris.length / 6} tris`);
  for (let i = 0; i < tris.length; i += 6) {
    const cx = (tris[i] + tris[i + 2] + tris[i + 4]) / 3;
    const cy = (tris[i + 1] + tris[i + 3] + tris[i + 5]) / 3;
    const insideIsland = cx > 3.2 && cx < 6.8 && cy > 3.2 && cy < 6.8;
    assert.equal(insideIsland, false, `triangle centroid (${cx}, ${cy}) should not fill hollow island`);
  }

  // 2) evaluateBSpline with large knot range [0..100000] reaches final control point accurately
  const largeSpline = evaluateBSpline(
    3,
    [0, 0, 0, 0, 100000, 100000, 100000, 100000],
    [
      { x: 0, y: 0 },
      { x: 10, y: 20 },
      { x: 30, y: 25 },
      { x: 40, y: 5 },
    ],
    undefined,
    24
  );
  const lastPt = largeSpline[largeSpline.length - 1];
  assert.ok(Math.hypot(lastPt.x - 40, lastPt.y - 5) < 1e-4, `expected spline endpoint (40,5), got (${lastPt.x},${lastPt.y})`);

  // 3) HATCH island cutout, patterned HATCH without definitionLines, and curved wide LWPOLYLINE
  const db = {
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LAYER: { entries: [{ name: '0', colorIndex: 7, color: 0xffffff }] },
      BLOCK_RECORD: { entries: [] },
    },
    entities: [
      {
        type: 'HATCH',
        layer: '0',
        colorIndex: 1,
        solidFill: 1,
        boundaryPaths: [
          { boundaryPathTypeFlag: 1, vertices: outer },
          { boundaryPathTypeFlag: 16, vertices: hole },
        ],
      },
      {
        type: 'HATCH',
        layer: '0',
        colorIndex: 3,
        solidFill: 0,
        patternName: 'ANSI31',
        patternAngle: Math.PI / 4,
        patternScale: 1,
        boundaryPaths: [
          {
            boundaryPathTypeFlag: 2,
            isClosed: true,
            vertices: [
              { x: 20, y: 0 },
              { x: 30, y: 0 },
              { x: 30, y: 10 },
              { x: 20, y: 10 },
            ],
          },
        ],
      },
      {
        type: 'LWPOLYLINE',
        layer: '0',
        colorIndex: 5,
        constantWidth: 1.5,
        flag: 0,
        vertices: [
          { x: 40, y: 0, bulge: 1.0 },
          { x: 50, y: 0, bulge: 0 },
        ],
      },
    ],
  } as unknown as Parameters<typeof buildDwgSceneFromDatabase>[0];

  const scene = buildDwgSceneFromDatabase(db, { skipSpatialIndex: true });
  const redFills = scene.primitives.filter(
    (p): p is Extract<(typeof scene.primitives)[number], { kind: 'FILL' }> =>
      p.kind === 'FILL' && p.color === aciToDisplayHex(1)
  );
  assert.ok(redFills.length > 0, 'expected solid HATCH fill triangles');
  for (const rf of redFills) {
    for (let i = 0; i < rf.coords.length; i += 6) {
      const cx = (rf.coords[i] + rf.coords[i + 2] + rf.coords[i + 4]) / 3;
      const cy = (rf.coords[i + 1] + rf.coords[i + 3] + rf.coords[i + 5]) / 3;
      assert.equal(cx > 3.2 && cx < 6.8 && cy > 3.2 && cy < 6.8, false, 'HATCH hole must stay unfilled');
    }
  }
  const greenLines = scene.primitives.filter((p) => p.kind === 'POLYLINE' && p.color === aciToDisplayHex(3));
  assert.ok(greenLines.length >= 5, `expected synthesized pattern hatch lines + border, got ${greenLines.length}`);
  const blueRibbonFills = scene.primitives.filter((p) => p.kind === 'FILL' && p.color === aciToDisplayHex(5));
  assert.ok(blueRibbonFills.length >= 1, 'expected curved wide LWPOLYLINE to emit FILL ribbon triangles');
});

test('deep CAD fixes: MULTILEADER contextData, empty *D DIMENSION fallback, unnamed INSERT handle, POLYLINE_PFACE, RAL/CAD text', () => {
  assert.equal(lookupNamedCadColor('RAL 3020'), 0xc1121c);
  assert.equal(cleanCadText('{\\fArial|b0|i0;Temp 45\\U+00B0 \\S1^2;}'), 'Temp 45° 1/2');

  const db = {
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LAYER: { entries: [{ name: '0', colorIndex: 7, color: 0xffffff }] },
      BLOCK_RECORD: {
        entries: [
          {
            name: '*D10',
            handle: 'D10',
            basePoint: { x: 0, y: 0, z: 0 },
            // Only POINT entity inside *D block -> produces 0 vector/text primitives during flattening
            entities: [{ type: 'POINT', layer: '0', position: { x: 0, y: 0, z: 0 } }],
          },
          {
            name: 'CUSTOM_SYM',
            handle: 'A4B',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [{ type: 'CIRCLE', layer: '0', colorIndex: 256, center: { x: 0, y: 0, z: 0 }, radius: 2.5 }],
          },
        ],
      },
    },
    entities: [
      {
        type: 'MULTILEADER',
        layer: '0',
        colorIndex: 4,
        contextData: {
          hasTextContent: true,
          textString: 'NOTE A',
          textLocation: { x: 15, y: 12, z: 0 },
          textHeight: 2.0,
          leaders: [
            {
              leaderLines: [{ vertices: [{ x: 0, y: 0, z: 0 }, { x: 10, y: 12, z: 0 }] }],
              doglegVectorSet: true,
              doglegVector: { x: 1, y: 0, z: 0 },
              doglegLength: 3,
              lastLeaderLinePoint: { x: 10, y: 12, z: 0 },
            },
          ],
        },
      },
      {
        type: 'DIMENSION',
        layer: '0',
        colorIndex: 1,
        name: '*D10',
        dimensionType: 1,
        measurement: 12.5,
        definitionPoint: { x: 0, y: 5, z: 0 },
        subDefinitionPoint1: { x: 0, y: 0, z: 0 },
        subDefinitionPoint2: { x: 12.5, y: 0, z: 0 },
        textPoint: { x: 6.25, y: 6, z: 0 },
      },
      {
        type: 'INSERT',
        layer: '0',
        colorIndex: 6,
        __blockHeaderHandle: '0xA4B',
        insertionPoint: { x: 30, y: 30, z: 0 },
      },
      {
        type: 'POLYLINE_PFACE',
        layer: '0',
        colorIndex: 3,
        vertices: [
          { x: 50, y: 0, z: 0 },
          { x: 55, y: 0, z: 0 },
          { x: 55, y: 5, z: 0 },
          { x: 50, y: 5, z: 0 },
        ],
        faces: [[1, 2, 3, -4]],
      },
    ],
  } as unknown as Parameters<typeof buildDwgSceneFromDatabase>[0];

  const scene = buildDwgSceneFromDatabase(db, { skipSpatialIndex: true });
  assert.ok(
    scene.primitives.some((p) => p.kind === 'TEXT' && p.text === 'NOTE A'),
    'expected MULTILEADER contextData text NOTE A'
  );
  assert.ok(
    scene.primitives.some((p) => p.kind === 'TEXT' && p.text === '12.5'),
    'expected parametric DIMENSION fallback when *D block emitted zero vectors/texts'
  );
  assert.ok(
    scene.primitives.some((p) => p.kind === 'CIRCLE' && Math.abs(p.cx - 30) < 1e-4 && Math.abs(p.r - 2.5) < 1e-4),
    'expected unnamed INSERT resolved via __blockHeaderHandle'
  );
  assert.ok(
    scene.primitives.some((p) => p.kind === 'POLYLINE' && p.color === aciToDisplayHex(3) && p.closed === true),
    'expected POLYLINE_PFACE face polygon edges'
  );
});

test('real LibreDWG WASM recovers ATTDEF default_value cleanly', async () => {
  const dxfAttdef = [
    '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '6', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'BLOCKS',
    '0', 'BLOCK', '8', '0', '2', 'DOORBLK', '70', '2', '10', '0.0', '20', '0.0', '30', '0.0',
    '0', 'ATTDEF', '8', '0', '62', '3',
    '100', 'AcDbEntity', '100', 'AcDbText',
    '10', '5.0', '20', '5.0', '30', '0.0', '40', '2.5', '1', 'DOOR_D1',
    '100', 'AcDbAttributeDefinition', '3', 'Door Tag:', '2', 'TAG_ID', '70', '2',
    '0', 'ENDBLK',
    '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'INSERT', '8', '0', '2', 'DOORBLK', '10', '0.0', '20', '0.0', '30', '0.0',
    '0', 'ENDSEC', '0', 'EOF',
  ].join('\n');
  const enc = new TextEncoder().encode(dxfAttdef);
  const scene = await parseDwgBufferToScene(
    enc.buffer.slice(enc.byteOffset, enc.byteOffset + enc.byteLength),
    'attdef-test.dxf',
    './node_modules/@mlightcad/libredwg-web/wasm'
  );
  const attText = scene.primitives.find((p) => p.kind === 'TEXT' && p.text === 'DOOR_D1');
  assert.ok(attText, 'expected ATTDEF default_value DOOR_D1 recovered via WASM');
  assert.equal(attText?.color, aciToDisplayHex(3));
});

test('high-primitive >260k mega drawings preserve trailing MTEXT/DIMENSION, architectural grays, and uniform snap coverage', () => {
  // Architectural Revit TrueColor light grays (#eaeaea, #d6d6d6) must stay subtle gray, while pure white becomes dark ink
  assert.equal(rgbToDisplayHex(0xffffff), '#111827');
  const wallGray = rgbToDisplayHex(0xeaeaea);
  assert.notEqual(wallGray, '#111827');
  assert.notEqual(wallGray, '#000000');

  // Heavy background block (1,400 x 200 = 280,000 LINEs > old 260,000 cap!) followed by trailing MTEXT, DIMENSION & upper-wing line
  const blkLines = Array.from({ length: 200 }, (_, i) => ({
    type: 'LINE',
    layer: '0',
    colorIndex: 256,
    startPoint: { x: 0, y: i * 0.1, z: 0 },
    endPoint: { x: 10, y: i * 0.1, z: 0 },
  }));
  const inserts = Array.from({ length: 1400 }, (_, k) => ({
    type: 'INSERT',
    layer: 'BG',
    name: 'HEAVY_BG',
    insertionPoint: { x: (k % 40) * 15, y: Math.floor(k / 40) * 15, z: 0 },
    xScale: 1,
    yScale: 1,
    rotation: 0,
  }));

  const db = {
    header: { INSUNITS: 4, MEASUREMENT: 1 },
    tables: {
      LAYER: {
        entries: [
          { name: 'BG', colorIndex: 256, color: 0xd6d6d6, __hasTrueColor: true },
          { name: 'MEP_SUPPLY', colorIndex: 4 },
        ],
      },
      BLOCK_RECORD: {
        entries: [
          { name: 'HEAVY_BG', entities: blkLines },
          {
            name: '*Model_Space',
            entities: [
              ...inserts,
              ...Array.from({ length: 24 }, (_, m) => ({
                type: 'LINE',
                layer: 'MEP_SUPPLY',
                colorIndex: 256,
                startPoint: { x: m * 25, y: 1200 + (m % 2) * 15, z: 0 },
                endPoint: { x: (m + 1) * 25, y: 1200 + (m % 2) * 15, z: 0 },
              })),
              {
                type: 'MTEXT',
                layer: 'MEP_SUPPLY',
                colorIndex: 256,
                text: 'AHU-ROOF-01',
                insertionPoint: { x: 300, y: 1220, z: 0 },
                textHeight: 25,
              },
              {
                type: 'DIMENSION',
                layer: 'MEP_SUPPLY',
                colorIndex: 1,
                dimensionType: 1,
                measurement: 600,
                definitionPoint: { x: 600, y: 1250, z: 0 },
                subDefinitionPoint1: { x: 0, y: 1200, z: 0 },
                subDefinitionPoint2: { x: 600, y: 1200, z: 0 },
                textPoint: { x: 300, y: 1260, z: 0 },
              },
            ],
          },
        ],
      },
    },
    entities: [],
  } as unknown as Parameters<typeof buildDwgSceneFromDatabase>[0];

  const scene = buildDwgSceneFromDatabase(db, { skipSpatialIndex: true });
  assert.ok(scene.primitives.length > 280000, `expected >280k primitives, got ${scene.primitives.length}`);
  assert.ok(scene.texts?.some((t) => t.text === 'AHU-ROOF-01'), 'trailing MTEXT after 280k block lines must not be truncated');
  assert.ok(scene.texts?.some((t) => t.text === '600'), 'trailing DIMENSION after 280k block lines must not be truncated');
  assert.ok(scene.bounds.maxY >= 1250, 'upper sheet trailing entities must be included in bounds');
  // Uniform snap sampling must reach upper trailing segments (normY near top edge < 0.15)
  assert.ok(
    scene.vectorSegments.some((s) => s.p1.y < 0.15 && s.p2.y < 0.15),
    'snap vectorSegments must span upper sheet even past 24,000 block lines'
  );
});

test('parseDwgBufferToScene renders full uploaded real shop drawing SD-P3AB-HSP-MHD-F03-112-01-00.dwg with all MTEXT, DIMENSION, MEP colors & fills', async (t) => {
  const realDwgPath = './SD-P3AB-HSP-MHD-F03-112-01-00.dwg';
  if (!fs.existsSync(realDwgPath)) {
    t.skip('Real shop drawing fixture not present');
    return;
  }
  const buf = fs.readFileSync(realDwgPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const events: EngineLoadProgress[] = [];
  const scene = await parseDwgBufferToScene(
    ab,
    'SD-P3AB-HSP-MHD-F03-112-01-00.dwg',
    './node_modules/@mlightcad/libredwg-web/wasm',
    (p) => events.push(p)
  );

  assert.ok(scene.primitives.length > 300_000, `expected >300k primitives, got ${scene.primitives.length}`);
  assert.ok((scene.texts?.length ?? 0) >= 700, `expected >=700 TEXT/MTEXT/DIM primitives, got ${scene.texts?.length}`);
  assert.ok(scene.texts?.some((tx) => tx.text.includes('AHU-OR-03-8')), 'expected AHU equipment tag MTEXT');
  assert.ok(scene.texts?.some((tx) => tx.text === 'MFSD'), 'expected MFSD damper tag MTEXT');

  const fillCount = scene.primitives.reduce((acc, p) => (p.kind === 'FILL' ? acc + 1 : acc), 0);
  assert.ok(fillCount >= 10_000, `expected >=10k solid fills, got ${fillCount}`);

  const colors = new Set(scene.primitives.map((p) => p.color));
  assert.ok(colors.size >= 25, `expected >=25 distinct CAD/MEP layer colors, got ${colors.size}`);
  assert.equal(scene.cadAutoScale?.unit, 'mm');
  assert.ok(scene.bounds.maxY > 0, `expected full floorplan upper bounds maxY > 0, got ${scene.bounds.maxY}`);
  assert.ok(scene.bounds.minX < -30_000 && scene.bounds.maxX > 50_000, 'expected full floorplan horizontal span');
  assert.ok(scene.textHints.length >= 100, `expected dimension/equipment text hints, got ${scene.textHints.length}`);
  assert.ok(scene.gpuLineVertexCount > 1_000_000 && scene.gpuFillVertexCount > 50_000);

  // Verify dense full-sheet snap segments & intersections (fixed sparse snap sampling regression)
  assert.ok(scene.vectorSegments.length >= 10_000, `expected >=10k snap segments, got ${scene.vectorSegments.length}`);
  assert.ok(scene.intersections.length >= 500, `expected >=500 snap intersections, got ${scene.intersections.length}`);

  // Verify smart drawing focus isolates dense lower floorplan while keeping full bounds intact
  assert.ok(scene.focusNormBounds, 'expected focusNormBounds on asymmetric/sparse real DWG sheet');
  const fb = scene.focusNormBounds!;
  assert.ok(fb.y >= 0.40, `expected focus top edge below empty upper void, got y=${fb.y}`);
  assert.ok(fb.w * fb.h < 0.6, `expected tight inner drawing area <60%, got ${(fb.w * fb.h).toFixed(3)}`);

  // Verify CAD layer metadata and detected polyline/polygon shapes on real shop drawing
  assert.ok((scene.layers?.length ?? 0) >= 10, `expected >=10 CAD layers, got ${scene.layers?.length ?? 0}`);
  assert.ok(
    (scene.vectorShapes?.length ?? 0) >= 20,
    `expected >=20 detected polylines/polygons, got ${scene.vectorShapes?.length ?? 0}`
  );

  // Verify live monotonic 0..100% progress instrumentation across all DWG pipeline stages
  assert.ok(events.length >= 15, `expected granular progress stream, got ${events.length} events`);
  for (let i = 1; i < events.length; i++) {
    assert.ok(
      events[i].percent >= events[i - 1].percent,
      `progress percent regressed from ${events[i - 1].percent} to ${events[i].percent}`
    );
  }
  const stages = new Set(events.map((e) => e.stage));
  assert.ok(stages.has('WASM_INIT'), 'expected WASM_INIT progress stage');
  assert.ok(stages.has('READING_DWG_BINARY'), 'expected READING_DWG_BINARY progress stage');
  assert.ok(stages.has('CONVERTING_ENTITIES'), 'expected CONVERTING_ENTITIES progress stage');
  assert.ok(stages.has('ENRICHING_METADATA'), 'expected ENRICHING_METADATA progress stage');
  assert.ok(stages.has('PACKING_GPU_BUFFERS'), 'expected PACKING_GPU_BUFFERS progress stage');
  assert.ok(stages.has('INDEXING_SPATIAL_GRID'), 'expected INDEXING_SPATIAL_GRID progress stage');
  assert.equal(events[events.length - 1].stage, 'READY');
  assert.equal(events[events.length - 1].percent, 100);
});

test('CIRCLE and ARC primitives emit snap vectorSegments and spatial index hits + buildDwgSceneFromDatabase progress', () => {
  const db = {
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LAYER: { entries: [{ name: '0', colorIndex: 7, color: 0xffffff }] },
      BLOCK_RECORD: { entries: [] },
    },
    entities: [
      {
        type: 'CIRCLE',
        layer: '0',
        colorIndex: 1,
        center: { x: 25, y: 25, z: 0 },
        radius: 15,
      },
      {
        type: 'ARC',
        layer: '0',
        colorIndex: 3,
        center: { x: 70, y: 50, z: 0 },
        radius: 20,
        startAngle: 0,
        endAngle: Math.PI,
      },
    ],
  } as unknown as Parameters<typeof buildDwgSceneFromDatabase>[0];

  const events: EngineLoadProgress[] = [];
  const scene = buildDwgSceneFromDatabase(db, {
    fileSizeBytes: 2048,
    onProgress: (p) => events.push(p),
  });

  // 8 octant chords from CIRCLE + 8 chords from ARC = 16 snap segments
  assert.equal(scene.vectorSegments.length, 16, `expected 16 curved snap segments, got ${scene.vectorSegments.length}`);
  assert.ok(events.length >= 3, 'expected progress callbacks during scene build');
  for (let i = 1; i < events.length; i++) {
    assert.ok(events[i].percent >= events[i - 1].percent);
  }
  const topCircleNormY = (scene.paddedBounds.maxY - 40) / scene.paddedBounds.height;
  const topCircleNormX = (25 - scene.paddedBounds.minX) / scene.paddedBounds.width;
  const nearby = scene.spatialIndex.querySegmentsNear({ x: topCircleNormX, y: topCircleNormY }, 0.05, 0.05);
  assert.ok(nearby.length >= 1, 'spatial index must hit circle octant snap segments');
});

test('computeNormalizedFocusBounds isolates inner drawing inside huge outer square while preserving full bounds', () => {
  const entities: Record<string, unknown>[] = [
    // Huge 1000x1000 outer square border frame
    {
      type: 'LWPOLYLINE',
      layer: '0',
      colorIndex: 7,
      flag: 1,
      vertices: [
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
        { x: 1000, y: 1000 },
        { x: 0, y: 1000 },
      ],
    },
  ];

  // Dense inner floorplan centered inside (350..650, 300..600)
  for (let i = 0; i <= 10; i++) {
    const pos = 350 + i * 30;
    entities.push({
      type: 'LINE',
      layer: '0',
      colorIndex: 1,
      startPoint: { x: 350, y: pos - 50, z: 0 },
      endPoint: { x: 650, y: pos - 50, z: 0 },
    });
    entities.push({
      type: 'LINE',
      layer: '0',
      colorIndex: 3,
      startPoint: { x: pos, y: 300, z: 0 },
      endPoint: { x: pos, y: 600, z: 0 },
    });
  }

  const scene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LAYER: { entries: [{ name: '0', colorIndex: 7, color: 0xffffff }] },
      BLOCK_RECORD: { entries: [] },
    },
    entities,
  } as unknown as Parameters<typeof buildDwgSceneFromDatabase>[0]);

  // Full outer square bounds remain completely preserved
  assert.ok(scene.bounds.minX === 0 && scene.bounds.maxX === 1000);
  assert.ok(scene.bounds.minY === 0 && scene.bounds.maxY === 1000);
  assert.ok(scene.vectorSegments.some((s) => s.lengthNorm > 0.85), 'outer square segments preserved');

  // Focus bounds zoom tightly onto the inner 300x300 drawing
  assert.ok(scene.focusNormBounds, 'expected focusNormBounds when inner drawing sits inside huge outer square');
  const fb = scene.focusNormBounds!;
  assert.ok(fb.x > 0.25 && fb.x < 0.40, `expected focus x near 0.33, got ${fb.x}`);
  assert.ok(fb.y > 0.30 && fb.y < 0.45, `expected focus y near 0.37, got ${fb.y}`);
  assert.ok(fb.w < 0.42 && fb.h < 0.42, `expected tight focus size (<0.42), got ${fb.w}x${fb.h}`);

  // Normal full-sheet grid without huge margins returns null
  const fullGridCoords: number[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = 0.05 + i * 0.09;
    fullGridCoords.push(0.05, t, 0.95, t);
    fullGridCoords.push(t, 0.05, t, 0.95);
  }
  const fullFocus = computeNormalizedFocusBounds(
    new Float32Array(fullGridCoords),
    fullGridCoords.length / 2
  );
  assert.equal(fullFocus, null, 'well-framed full sheet should not emit redundant focusBounds');
});

test('DWG layer extraction, GPU buffer layer filtering, polyline/polygon detection, and hidden layer hover/snap exclusion', () => {
  const scene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LAYER: {
        entries: [
          { name: 'WALLS', colorIndex: 1, off: false, frozen: false } as never,
          { name: 'DUCTS', colorIndex: 4, off: false, frozen: false } as never,
          { name: 'FURNITURE', colorIndex: 3, off: true, frozen: false } as never,
        ],
      },
      BLOCK_RECORD: { entries: [] },
    },
    entities: [
      // Closed room polygon on WALLS via native LWPOLYLINE
      {
        type: 'LWPOLYLINE',
        layer: 'WALLS',
        colorIndex: 256,
        flag: 1,
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 60 },
          { x: 0, y: 60 },
        ],
      },
      // Open multi-segment polyline on DUCTS via native LWPOLYLINE
      {
        type: 'LWPOLYLINE',
        layer: 'DUCTS',
        colorIndex: 256,
        flag: 0,
        vertices: [
          { x: 10, y: 30 },
          { x: 50, y: 30 },
          { x: 50, y: 50 },
          { x: 90, y: 50 },
        ],
      },
      // Off layer entity
      {
        type: 'LINE',
        layer: 'FURNITURE',
        colorIndex: 256,
        startPoint: { x: 20, y: 10, z: 0 },
        endPoint: { x: 30, y: 10, z: 0 },
      },
    ],
  } as never);

  const wallsLayer = scene.layers?.find((l) => l.name === 'WALLS');
  const ductsLayer = scene.layers?.find((l) => l.name === 'DUCTS');
  const furnLayer = scene.layers?.find((l) => l.name === 'FURNITURE');
  assert.ok(wallsLayer && ductsLayer && furnLayer, 'expected all 3 layers populated');
  assert.equal(wallsLayer.defaultVisible, true);
  assert.equal(ductsLayer.defaultVisible, true);
  assert.equal(furnLayer.defaultVisible, false);
  assert.equal(wallsLayer.entityCount, 1);
  assert.equal(ductsLayer.entityCount, 1);
  assert.equal(furnLayer.entityCount, 1);

  // GPU layer filtering excludes hidden layers cleanly
  const allGpu = filterDwgGpuBuffersByLayers(scene, new Set());
  assert.equal(allGpu.gpuLineVertexCount, scene.gpuLineVertexCount);
  const onlyWallsGpu = filterDwgGpuBuffersByLayers(
    scene,
    new Set([ductsLayer.index, furnLayer.index])
  );
  assert.equal(onlyWallsGpu.gpuLineVertexCount, 8, '4 edges * 2 vertices = 8');

  // Native shapes include closed room polygon + open duct polyline
  const closedPoly = scene.vectorShapes?.find((s) => s.closed && s.layerIndex === wallsLayer.index);
  const openPoly = scene.vectorShapes?.find((s) => !s.closed && s.layerIndex === ductsLayer.index);
  assert.ok(closedPoly && closedPoly.points.length === 4, 'expected 4-vertex closed polygon');
  assert.ok(openPoly && openPoly.points.length === 4, 'expected 4-vertex open polyline');

  // Exploded segments (separate LINE walls forming a closed rectangle + open L-chain) reconstruct shapes
  const explodedShapes = extractConnectedVectorShapes([
    { p1: { x: 0.2, y: 0.2 }, p2: { x: 0.5, y: 0.2 }, lengthNorm: 0.3, layerIndex: 0 },
    { p1: { x: 0.5, y: 0.2 }, p2: { x: 0.5, y: 0.4 }, lengthNorm: 0.2, layerIndex: 0 },
    { p1: { x: 0.5, y: 0.4 }, p2: { x: 0.2, y: 0.4 }, lengthNorm: 0.3, layerIndex: 0 },
    { p1: { x: 0.2, y: 0.4 }, p2: { x: 0.2, y: 0.2 }, lengthNorm: 0.2, layerIndex: 0 },
    { p1: { x: 0.6, y: 0.2 }, p2: { x: 0.8, y: 0.2 }, lengthNorm: 0.2, layerIndex: 1 },
    { p1: { x: 0.8, y: 0.2 }, p2: { x: 0.8, y: 0.5 }, lengthNorm: 0.3, layerIndex: 1 },
  ]);
  assert.ok(explodedShapes.some((s) => s.closed && s.points.length === 4), 'reconstructed closed room');
  assert.ok(explodedShapes.some((s) => !s.closed && s.points.length === 3), 'reconstructed open polyline');

  // Hover shape detection finds open polyline edge and closed room interior, respecting hiddenLayerIndices
  const midDuct = openPoly!.points[1];
  const hitOpen = findHoveredVectorShape(
    midDuct,
    scene.vectorShapes,
    1000,
    1000,
    14,
    new Set(),
    true
  );
  assert.ok(hitOpen && !hitOpen.shape.closed, 'edge hover on duct hits open polyline');

  const hitHiddenDuct = findHoveredVectorShape(
    midDuct,
    scene.vectorShapes,
    1000,
    1000,
    14,
    new Set([ductsLayer.index]),
    true
  );
  assert.ok(
    hitHiddenDuct?.shape.closed === true,
    'hiding DUCTS layer suppresses duct polyline and falls through to WALLS room interior'
  );

  // Magnetic snap skips hidden layer vertices
  const snapVisible = findMagneticSnap(
    midDuct,
    null,
    [],
    undefined,
    scene.vectorSegments,
    scene.intersections,
    null,
    1000,
    1000,
    15,
    scene.spatialIndex,
    new Set()
  );
  assert.ok(snapVisible !== null);
  const snapHidden = findMagneticSnap(
    midDuct,
    null,
    [],
    undefined,
    scene.vectorSegments,
    scene.intersections,
    null,
    1000,
    1000,
    15,
    scene.spatialIndex,
    new Set([ductsLayer.index, wallsLayer.index])
  );
  assert.equal(snapHidden, null, 'snap must ignore vertices on hidden layers');
});

test('simplifyCollinearNormPoints and extractConnectedVectorShapes merge collinear segments and bridge tiny endpoint gaps', () => {
  const collinearChain = [
    { x: 0.1, y: 0.2 },
    { x: 0.25, y: 0.2 },
    { x: 0.4, y: 0.20005 },
    { x: 0.6, y: 0.2 },
    { x: 0.6, y: 0.5 },
  ];
  const simplified = simplifyCollinearNormPoints(collinearChain, false);
  assert.equal(simplified.length, 3, 'collinear interior points should collapse to corner endpoints');
  assert.ok(Math.abs(simplified[0].x - 0.1) < 1e-6);
  assert.ok(Math.abs(simplified[1].x - 0.6) < 1e-6 && Math.abs(simplified[1].y - 0.2) < 1e-6);
  assert.ok(Math.abs(simplified[2].y - 0.5) < 1e-6);

  // Two walls meeting with a 0.00035 normalized gap (<= 0.0006 default bridgeToleranceNorm) plus a 3rd leg
  const gappedShapes = extractConnectedVectorShapes([
    { p1: { x: 0.1, y: 0.2 }, p2: { x: 0.3, y: 0.2 }, lengthNorm: 0.2, layerIndex: 2 },
    { p1: { x: 0.30035, y: 0.2 }, p2: { x: 0.5, y: 0.2 }, lengthNorm: 0.19965, layerIndex: 2 },
    { p1: { x: 0.5, y: 0.2 }, p2: { x: 0.5, y: 0.6 }, lengthNorm: 0.4, layerIndex: 2 },
  ]);
  assert.equal(gappedShapes.length, 1, 'tiny collinear gap should bridge into one continuous polyline');
  assert.equal(gappedShapes[0].points.length, 3, 'collinear split along top edge should simplify to 3 corner points');
  assert.equal(gappedShapes[0].layerIndex, 2);
});

test('buildDwgSceneFromDatabase emits native curved shapes (CIRCLE, ARC, ELLIPSE, SPLINE) and filterDwgGpuBuffersBySingleLayer isolates spotlight layer', () => {
  const scene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LAYER: {
        entries: [
          { name: 'CURVES', colorIndex: 2, off: false, frozen: false } as never,
          { name: 'ZONES', colorIndex: 4, off: false, frozen: false } as never,
        ],
      },
      BLOCK_RECORD: { entries: [] },
    },
    entities: [
      {
        type: 'CIRCLE',
        layer: 'CURVES',
        colorIndex: 256,
        center: { x: 20, y: 20, z: 0 },
        radius: 8,
      },
      {
        type: 'ARC',
        layer: 'CURVES',
        colorIndex: 256,
        center: { x: 50, y: 20, z: 0 },
        radius: 10,
        startAngle: 0,
        endAngle: Math.PI,
      },
      {
        type: 'ELLIPSE',
        layer: 'CURVES',
        colorIndex: 256,
        center: { x: 80, y: 20, z: 0 },
        majorAxisEndPoint: { x: 10, y: 0, z: 0 },
        axisRatio: 0.5,
        startAngle: 0,
        endAngle: Math.PI * 2,
      },
      {
        type: 'SPLINE',
        layer: 'CURVES',
        colorIndex: 256,
        controlPoints: [
          { x: 10, y: 50 },
          { x: 30, y: 65 },
          { x: 50, y: 50 },
        ],
        knots: [0, 0, 0, 1, 1, 1],
        degreeOfSplineCurve: 2,
      },
      {
        type: 'SOLID',
        layer: 'ZONES',
        colorIndex: 256,
        corner1: { x: 70, y: 45, z: 0 },
        corner2: { x: 90, y: 45, z: 0 },
        corner3: { x: 70, y: 65, z: 0 },
        corner4: { x: 90, y: 65, z: 0 },
      },
    ],
  } as never);

  const curvesLayer = scene.layers?.find((l) => l.name === 'CURVES');
  const zonesLayer = scene.layers?.find((l) => l.name === 'ZONES');
  assert.ok(curvesLayer && zonesLayer);

  const kinds = new Set((scene.vectorShapes ?? []).map((s) => s.sourceKind));
  assert.ok(kinds.has('CIRCLE'), 'expected native CIRCLE shape');
  assert.ok(kinds.has('ARC'), 'expected native ARC shape');
  assert.ok(kinds.has('ELLIPSE'), 'expected native ELLIPSE shape');
  assert.ok(kinds.has('SPLINE'), 'expected native SPLINE shape');

  // Curved shapes must retain smooth tessellation (must not collapse below 10 vertices)
  const circleShape = scene.vectorShapes?.find((s) => s.sourceKind === 'CIRCLE');
  assert.ok(circleShape && circleShape.closed && circleShape.points.length >= 16);

  // Single-layer spotlight filter keeps only target layer lines/fills
  const zonesSpotlight = filterDwgGpuBuffersBySingleLayer(scene, zonesLayer.index);
  assert.ok(zonesSpotlight.gpuFillVertexCount >= 6, 'expected ZONES fill triangles in spotlight');
  assert.ok(zonesSpotlight.gpuLineVertexCount > 0 && zonesSpotlight.gpuLineVertexCount < scene.gpuLineVertexCount);
});

test('buildDwgSceneFromDatabaseProgressive emits lightweight GPU paint scene first and hydrates full snap/shapes cleanly', () => {
  const db = {
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LAYER: {
        entries: [
          { name: '0', colorIndex: 7, color: 0xffffff },
          { name: 'WALLS', colorIndex: 3, color: 0x00ff00 },
        ],
      },
      BLOCK_RECORD: { entries: [] },
    },
    entities: [
      {
        type: 'LWPOLYLINE',
        layer: 'WALLS',
        colorIndex: 256,
        flag: 1,
        vertices: [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 80 },
          { x: 0, y: 80 },
        ],
      },
      {
        type: 'LINE',
        layer: 'WALLS',
        colorIndex: 256,
        startPoint: { x: 0, y: 40, z: 0 },
        endPoint: { x: 100, y: 40, z: 0 },
      },
      {
        type: 'TEXT',
        layer: 'WALLS',
        text: '5.00 m',
        height: 4,
        startPoint: { x: 50, y: 45, z: 0 },
      },
    ],
  } as never;

  const fullScene = buildDwgSceneFromDatabase(db);
  const { scene: paintScene, deferredSnapInputs } = buildDwgSceneFromDatabaseProgressive(db, {
    deferSnapAndShapes: true,
  });

  // Paint stage must have zero-copy GPU buffers + texts + layers immediately, with primitives=[] & cadReady=false
  assert.equal(paintScene.cadReady, false);
  assert.equal(paintScene.primitives.length, 0);
  assert.equal(paintScene.gpuLineVertexCount, fullScene.gpuLineVertexCount);
  assert.equal(paintScene.texts?.length, fullScene.texts?.length);
  assert.equal(paintScene.layers?.length, fullScene.layers?.length);
  assert.equal(paintScene.vectorSegments.length, 0);
  assert.equal(hasRenderableDwgGeometry(paintScene), true);
  assert.ok(deferredSnapInputs && deferredSnapInputs.primitives.length > 0);

  // Lazy post-paint hydration matches synchronous build 1:1
  const hydrated = extractDwgSnapAndShapesPhase(
    deferredSnapInputs!.primitives,
    deferredSnapInputs!.rawNativeShapes,
    deferredSnapInputs!.paddedBounds
  );
  assert.equal(hydrated.vectorSegments.length, fullScene.vectorSegments.length);
  assert.equal(hydrated.vectorShapes.length, fullScene.vectorShapes?.length);
  assert.equal(hydrated.intersections.length, fullScene.intersections.length);
});

test('collectDwgLayouts and buildDwgSceneFromDatabase support Model + Paper Space layouts with VIEWPORT projection', () => {
  const db = {
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LAYER: {
        entries: [
          { name: '0', colorIndex: 7, color: 0xffffff },
          { name: 'WALLS', colorIndex: 3, color: 0x00ff00 },
          { name: 'TITLE', colorIndex: 5, color: 0x0000ff },
        ],
      },
      BLOCK_RECORD: {
        entries: [
          { name: '*Model_Space', handle: '1F', entities: [] },
          {
            name: '*Paper_Space',
            handle: '2F',
            entities: [
              // Paper border
              {
                type: 'LWPOLYLINE',
                layer: 'TITLE',
                colorIndex: 256,
                flag: 1,
                vertices: [
                  { x: 0, y: 0 },
                  { x: 200, y: 0 },
                  { x: 200, y: 120 },
                  { x: 0, y: 120 },
                ],
              },
              // Active Paper Space viewport framing model region [0..100, 0..80]
              {
                type: 'VIEWPORT',
                layer: '0',
                viewportId: 2,
                statusBitFlags: 0,
                viewportCenter: { x: 100, y: 60, z: 0 },
                width: 140,
                height: 80,
                displayCenter: { x: 50, y: 40 },
                targetPoint: { x: 0, y: 0, z: 0 },
                viewDirection: { x: 0, y: 0, z: 1 },
                viewHeight: 100,
              },
            ],
          },
        ],
      },
    },
    objects: {
      LAYOUT: [
        { layoutName: 'Model', tabOrder: 0, paperSpaceTableId: '1F' },
        { layoutName: 'Arch Sheet A1', tabOrder: 1, paperSpaceTableId: '2F' },
      ],
    },
    entities: [
      {
        type: 'LINE',
        layer: 'WALLS',
        colorIndex: 256,
        startPoint: { x: 10, y: 10, z: 0 },
        endPoint: { x: 90, y: 10, z: 0 },
      },
      {
        type: 'LINE',
        layer: 'WALLS',
        colorIndex: 256,
        startPoint: { x: 90, y: 10, z: 0 },
        endPoint: { x: 90, y: 70, z: 0 },
      },
      {
        type: 'LINE',
        layer: 'WALLS',
        colorIndex: 256,
        startPoint: { x: 10, y: 70, z: 0 },
        endPoint: { x: 90, y: 70, z: 0 },
      },
    ],
  } as never;

  const targets = collectDwgLayouts(db);
  assert.equal(targets.length, 2);
  assert.equal(targets[0].meta.name, 'Model');
  assert.equal(targets[0].meta.isModelSpace, true);
  assert.equal(targets[1].meta.name, 'Arch Sheet A1');
  assert.equal(targets[1].meta.isModelSpace, false);
  assert.equal(targets[1].meta.viewportCount, 1);

  const rootScene = buildDwgSceneFromDatabase(db, { buildSecondaryLayouts: true });
  assert.equal(rootScene.layouts?.length, 2);
  assert.equal(rootScene.activeLayoutIndex, 0);

  const sheetScene = getDwgLayoutScene(rootScene, 1);
  assert.notEqual(sheetScene, rootScene);
  assert.equal(sheetScene.activeLayoutIndex, 1);
  assert.ok(sheetScene.gpuLineVertexCount >= 14, 'Paper Space should include border + projected model walls');
  assert.equal(getDwgLayoutScene(rootScene, 0), rootScene);
});

test('LTYPE dashed pattern packing and layer filtering preserve gpuLineDashes, and CAD text escapes decode cleanly', () => {
  const db = {
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LTYPE: {
        entries: [
          {
            name: 'DASHED',
            pattern: [
              { elementLength: 6 },
              { elementLength: -4 },
            ],
          },
          {
            name: 'CENTER',
            pattern: [
              { elementLength: 10 },
              { elementLength: -2 },
              { elementLength: 2 },
              { elementLength: -2 },
            ],
          },
        ],
      },
      STYLE: {
        entries: [
          { name: 'ARCHTXT', font: 'C:\\Fonts\\romans.shx', bigFont: '', widthFactor: 0.85 },
        ],
      },
      LAYER: {
        entries: [
          { name: '0', colorIndex: 7, color: 0xffffff },
          { name: 'GRID', colorIndex: 1, color: 0xff0000, lineType: 'CENTER' },
          { name: 'HIDDEN_WALL', colorIndex: 4, color: 0x00ffff, lineType: 'DASHED' },
        ],
      },
      BLOCK_RECORD: { entries: [] },
    },
    entities: [
      {
        type: 'LINE',
        layer: 'GRID',
        colorIndex: 256,
        lineType: 'ByLayer',
        startPoint: { x: 0, y: 0, z: 0 },
        endPoint: { x: 100, y: 0, z: 0 },
      },
      {
        type: 'LINE',
        layer: 'HIDDEN_WALL',
        colorIndex: 256,
        lineType: 'ByLayer',
        startPoint: { x: 0, y: 50, z: 0 },
        endPoint: { x: 100, y: 50, z: 0 },
      },
      {
        type: 'TEXT',
        layer: 'GRID',
        styleName: 'ARCHTXT',
        text: '%%c200 @ 45%%d %%p2mm \\U+00B2',
        height: 4,
        startPoint: { x: 10, y: 10, z: 0 },
      },
    ],
  } as never;

  const scene = buildDwgSceneFromDatabase(db);
  assert.ok(scene.gpuLineDashes && scene.gpuLineDashes.length === scene.gpuLineVertexCount);

  // Verify CENTER has negative dash-dot ratio (< 0) and DASHED has positive ratio (0..1)
  const ratios: number[] = [];
  for (let i = 0; i < scene.gpuLineDashes.length; i += 2) {
    if (scene.gpuLineDashes[i] > 0) ratios.push(scene.gpuLineDashes[i + 1]);
  }
  assert.ok(ratios.some((r) => r < 0), 'expected CENTER negative dash-dot ratio');
  assert.ok(ratios.some((r) => r > 0 && r < 1), 'expected DASHED positive fractional ratio');

  // Verify layer filtering keeps matching dash array length
  const hiddenLayer = scene.layers?.find((l) => l.name === 'HIDDEN_WALL');
  assert.ok(hiddenLayer);
  const filtered = filterDwgGpuBuffersByLayers(scene, new Set([hiddenLayer.index]));
  assert.ok(filtered.gpuLineDashes);
  assert.equal(filtered.gpuLineDashes.length, filtered.gpuLineVertexCount);
  assert.ok(filtered.gpuLineVertexCount > 0 && filtered.gpuLineVertexCount < scene.gpuLineVertexCount);

  // Verify SHX style catalog detection & escape decoding
  assert.ok(scene.cadStyles?.some((s) => s.fontFile.toLowerCase().includes('romans.shx')));
  assert.equal(normalizeShxFontKey('C:\\CAD\\Fonts\\Romans.SHX'), 'romans');
  assert.equal(decodeCadTextEscapes('%%c200 @ 45%%d %%p2mm \\U+00B2'), 'Ø200 @ 45° ±2mm ²');
});

test('GPU block instancing compiles repeated INSERT blocks into templates and iterates transformed segments', () => {
  const db = {
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LAYER: {
        entries: [
          { name: '0', colorIndex: 7, color: 0xffffff },
          { name: 'DOORS', colorIndex: 3, color: 0x00ff00 },
        ],
      },
      BLOCK_RECORD: {
        entries: [
          {
            name: 'DOOR_900',
            handle: 'B1',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              {
                type: 'LWPOLYLINE',
                layer: '0',
                colorIndex: 0, // ByBlock
                flag: 0,
                vertices: [
                  { x: 0, y: 0 },
                  { x: 0, y: 10 },
                  { x: 10, y: 10 },
                  { x: 10, y: 0 },
                ],
              },
            ],
          },
        ],
      },
    },
    entities: [
      { type: 'INSERT', name: 'DOOR_900', layer: 'DOORS', colorIndex: 256, insertionPoint: { x: 0, y: 0, z: 0 } },
      { type: 'INSERT', name: 'DOOR_900', layer: 'DOORS', colorIndex: 256, insertionPoint: { x: 30, y: 0, z: 0 } },
      { type: 'INSERT', name: 'DOOR_900', layer: 'DOORS', colorIndex: 256, insertionPoint: { x: 60, y: 0, z: 0 } },
      { type: 'INSERT', name: 'DOOR_900', layer: 'DOORS', colorIndex: 256, insertionPoint: { x: 90, y: 0, z: 0 } },
      { type: 'INSERT', name: 'DOOR_900', layer: 'DOORS', colorIndex: 256, insertionPoint: { x: 120, y: 0, z: 0 } },
    ],
  } as never;

  const scene = buildDwgSceneFromDatabase(db);
  assert.ok(scene.blockInstances, 'expected blockInstances for 5 repeated DOOR_900 INSERTs');
  assert.equal(scene.blockInstances.instanceCount, 5);
  assert.equal(scene.blockInstances.templates.length, 1);
  assert.equal(scene.blockInstances.templates[0].name, 'DOOR_900');
  assert.equal(scene.blockInstances.templates[0].lineSegCount, 3);

  const iteratedSegs: number[] = [];
  iterateDwgBlockInstanceSegments(scene.blockInstances, (x1, y1, x2, y2) => {
    assert.ok(x1 >= -0.05 && x1 <= 1.05 && y1 >= -0.05 && y1 <= 1.05);
    assert.ok(x2 >= -0.05 && x2 <= 1.05 && y2 >= -0.05 && y2 <= 1.05);
    iteratedSegs.push(x1);
  });
  assert.equal(iteratedSegs.length, 15);
  assert.ok(scene.vectorSegments.length >= 15, 'expected block instance segments in snap index');
});

test('computeDwgDiff classifies unchanged, removed, and added segments and builds cached diff GPU buffers', () => {
  const makeDb = (extraRightWall: boolean, movedMiddle: boolean) =>
    ({
      header: { INSUNITS: 6, MEASUREMENT: 1 },
      tables: {
        LAYER: { entries: [{ name: '0', colorIndex: 7, color: 0xffffff }] },
        BLOCK_RECORD: { entries: [] },
      },
      entities: [
        { type: 'LINE', layer: '0', startPoint: { x: 0, y: 0, z: 0 }, endPoint: { x: 100, y: 0, z: 0 } },
        { type: 'LINE', layer: '0', startPoint: { x: 0, y: 100, z: 0 }, endPoint: { x: 100, y: 100, z: 0 } },
        !movedMiddle
          ? { type: 'LINE', layer: '0', startPoint: { x: 50, y: 0, z: 0 }, endPoint: { x: 50, y: 100, z: 0 } }
          : { type: 'LINE', layer: '0', startPoint: { x: 65, y: 0, z: 0 }, endPoint: { x: 65, y: 100, z: 0 } },
        ...(extraRightWall
          ? [{ type: 'LINE', layer: '0', startPoint: { x: 100, y: 0, z: 0 }, endPoint: { x: 100, y: 100, z: 0 } }]
          : []),
      ],
    }) as never;

  const baseScene = buildDwgSceneFromDatabase(makeDb(false, false));
  const revScene = buildDwgSceneFromDatabase(makeDb(true, true));
  const diff = computeDwgDiff(baseScene, revScene, 'WORLD', 'Rev A', 'Rev B');

  assert.equal(diff.unchangedCount, 2);
  assert.equal(diff.removedCount, 1);
  assert.equal(diff.addedCount, 2);

  const overlay = diff.buildBuffers('OVERLAY');
  assert.equal(overlay.lineVertexCount, 10);
  const baseOnly = diff.buildBuffers('BASE');
  assert.equal(baseOnly.lineVertexCount, 6);
  const revOnly = diff.buildBuffers('REVISION');
  assert.equal(revOnly.lineVertexCount, 8);
});

test('exportDocumentToSvg emits semantic data-layer groups, stroke-dasharray, defs/use blocks, and ScaleMeter annotations', async () => {
  const db = {
    header: { INSUNITS: 6, MEASUREMENT: 1 },
    tables: {
      LTYPE: {
        entries: [{ name: 'DASHED', pattern: [{ elementLength: 5 }, { elementLength: -3 }] }],
      },
      LAYER: {
        entries: [
          { name: '0', colorIndex: 7, color: 0xffffff },
          { name: 'WALLS', colorIndex: 3, color: 0x00ff00, lineType: 'DASHED' },
          { name: 'FURNITURE', colorIndex: 1, color: 0xff0000 },
        ],
      },
      BLOCK_RECORD: {
        entries: [
          {
            name: 'CHAIR',
            handle: 'C1',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              {
                type: 'LWPOLYLINE',
                layer: '0',
                colorIndex: 0,
                flag: 1,
                vertices: [
                  { x: 0, y: 0 },
                  { x: 5, y: 0 },
                  { x: 5, y: 5 },
                  { x: 0, y: 5 },
                ],
              },
            ],
          },
        ],
      },
    },
    entities: [
      { type: 'LINE', layer: 'WALLS', colorIndex: 256, lineType: 'ByLayer', startPoint: { x: 0, y: 0, z: 0 }, endPoint: { x: 100, y: 0, z: 0 } },
      { type: 'INSERT', name: 'CHAIR', layer: 'FURNITURE', colorIndex: 256, insertionPoint: { x: 10, y: 10, z: 0 } },
      { type: 'INSERT', name: 'CHAIR', layer: 'FURNITURE', colorIndex: 256, insertionPoint: { x: 25, y: 10, z: 0 } },
      { type: 'INSERT', name: 'CHAIR', layer: 'FURNITURE', colorIndex: 256, insertionPoint: { x: 40, y: 10, z: 0 } },
      { type: 'INSERT', name: 'CHAIR', layer: 'FURNITURE', colorIndex: 256, insertionPoint: { x: 55, y: 10, z: 0 } },
      { type: 'TEXT', layer: 'WALLS', text: 'ROOM 101', height: 5, startPoint: { x: 20, y: 20, z: 0 } },
    ],
  } as never;

  const scene = buildDwgSceneFromDatabase(db);
  const doc = {
    sourceType: 'DWG',
    pageCount: 1,
    pageLabels: ['Model'],
    dwgScene: scene,
    getPageViewport: async () => ({ width: 1000, height: 600, aspectRatio: 1000 / 600 }),
    renderPage: async () => {
      throw new Error('unused');
    },
    extractPageVectors: async () => [],
    dispose: () => {},
  } as unknown as LoadedDocument;

  const svg = await exportDocumentToSvg(
    doc,
    0,
    {
      id: 'p1:0',
      projectId: 'p1',
      pageIndex: 0,
      p1: { x: 0.1, y: 0.5 },
      p2: { x: 0.9, y: 0.5 },
      realLength: 10,
      unit: 'm',
      pageWidthPx: 1000,
      pageHeightPx: 600,
      updatedAt: 1,
    },
    [
      {
        id: 'm1',
        projectId: 'p1',
        pageIndex: 0,
        type: 'DISTANCE',
        points: [
          { x: 0.2, y: 0.2 },
          { x: 0.6, y: 0.2 },
        ],
        label: 'North Span',
        color: '#00E5FF',
        createdAt: 1,
      },
    ],
    {
      includeScaleBar: true,
      includeNotes: true,
      displayUnit: 'm',
      language: 'en',
    }
  );

  assert.ok(svg.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.ok(svg.includes('<g data-layer="WALLS"'));
  assert.ok(svg.includes('<g data-layer="FURNITURE"'));
  assert.ok(svg.includes('stroke-dasharray="'));
  assert.ok(svg.includes('<defs>') && svg.includes('data-block="CHAIR"'));
  assert.ok(svg.includes('<use href="#blk_'));
  assert.ok(svg.includes('ROOM 101'));
  assert.ok(svg.includes('data-layer="SCALEMETER_ANNOTATIONS"'));
  assert.ok(svg.includes('North Span'));
});

test('extractConnectedVectorShapes partitions by layerIndex so crossing walls do not split HVAC ducts, keeps short fittings, and preserves 2-point LWPOLYLINEs', () => {
  const segs: PdfVectorSegment[] = [
    // Continuous HVAC duct on layer 2 split into 3 collinear/elbow edges
    { p1: { x: 0.1, y: 0.4 }, p2: { x: 0.3, y: 0.4 }, lengthNorm: 0.2, layerIndex: 2 },
    { p1: { x: 0.3, y: 0.4 }, p2: { x: 0.6, y: 0.4 }, lengthNorm: 0.3, layerIndex: 2 },
    { p1: { x: 0.6, y: 0.4 }, p2: { x: 0.6, y: 0.6 }, lengthNorm: 0.2, layerIndex: 2 },
    // Short duct fitting on layer 2 (~0.0005 lengthNorm)
    { p1: { x: 0.12, y: 0.12 }, p2: { x: 0.1205, y: 0.12 }, lengthNorm: 0.0005, layerIndex: 2 },
    { p1: { x: 0.1205, y: 0.12 }, p2: { x: 0.1205, y: 0.1205 }, lengthNorm: 0.0005, layerIndex: 2 },
    // Architectural wall on layer 1 crossing right through (0.3, 0.4) — must NOT create deg>=3 fork on layer 2
    { p1: { x: 0.3, y: 0.1 }, p2: { x: 0.3, y: 0.4 }, lengthNorm: 0.3, layerIndex: 1 },
    { p1: { x: 0.3, y: 0.4 }, p2: { x: 0.3, y: 0.8 }, lengthNorm: 0.4, layerIndex: 1 },
  ];

  const shapes = extractConnectedVectorShapes(segs);
  const ductShapes = shapes.filter((s) => s.layerIndex === 2);
  const mainDuct = ductShapes.find((s) => s.points.length >= 3 && s.totalLengthNorm > 0.65);
  assert.ok(mainDuct, 'expected uninterrupted main HVAC duct across wall crossing');
  assert.ok(Math.abs(mainDuct.totalLengthNorm - 0.7) < 1e-4, `expected total duct length 0.7, got ${mainDuct.totalLengthNorm}`);
  assert.ok(
    ductShapes.some((s) => s.totalLengthNorm >= 0.0009 && s.totalLengthNorm < 0.002),
    'expected short duct fitting (~0.001 total norm) to be preserved'
  );

  // Also verify 2-point straight native LWPOLYLINEs in buildDwgSceneFromDatabase survive into vectorShapes
  const scene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6 },
    tables: {
      LAYER: { entries: [{ name: 'M-HVAC-DUCT', colorIndex: 4, color: 0x00ffff }] },
      BLOCK_RECORD: { entries: [] },
    },
    entities: [
      {
        type: 'LWPOLYLINE',
        layer: 'M-HVAC-DUCT',
        colorIndex: 256,
        flag: 0,
        vertices: [
          { x: 0, y: 0, bulge: 0 },
          { x: 10, y: 0, bulge: 0 },
        ],
      },
      {
        type: 'LWPOLYLINE',
        layer: 'M-HVAC-DUCT',
        colorIndex: 256,
        flag: 0,
        vertices: [
          { x: 0, y: 5, bulge: 0 },
          { x: 4, y: 5, bulge: 0 },
          { x: 10, y: 5, bulge: 0 },
        ],
      },
    ],
  } as never);

  const ductLayer = scene.layers?.find((l) => l.name === 'M-HVAC-DUCT');
  assert.ok(ductLayer);
  const detectedOnDuctLayer = (scene.vectorShapes ?? []).filter((s) => s.layerIndex === ductLayer.index);
  assert.equal(detectedOnDuctLayer.length, 2, 'both 2-vertex straight and 3-vertex collinear LWPOLYLINEs must be preserved');
});

test('extractDwgSnapAndShapesPhase excludes hatch patterns and reserves slots for instanced block geometry', () => {
  const primitives: DwgPrimitive[] = [];
  // 500 hatch pattern lines on layerIndex 99 (isHatchPattern: true) that must be excluded
  for (let i = 0; i < 500; i++) {
    primitives.push({
      kind: 'POLYLINE',
      coords: [0, i * 0.1, 100, i * 0.1],
      closed: false,
      color: '#475569',
      layerIndex: 99,
      isHatchPattern: true,
      minX: 0,
      minY: i * 0.1,
      maxX: 100,
      maxY: i * 0.1,
    });
  }
  // 105,000 non-hatch structural lines to exceed MAX_SNAP_SEGMENTS if block slots weren't reserved
  for (let i = 0; i < 105_000; i++) {
    const y = (i % 1000) * 0.1;
    const x = Math.floor(i / 1000);
    primitives.push({
      kind: 'POLYLINE',
      coords: [x, y, x + 0.8, y],
      closed: false,
      color: '#111827',
      layerIndex: 0,
      minX: x,
      minY: y,
      maxX: x + 0.8,
      maxY: y,
    });
  }

  // Build scene with repeated block instances via INSERT to obtain a real CadGpuBlockInstances payload
  const blockHolderScene = buildDwgSceneFromDatabase({
    header: { INSUNITS: 6 },
    tables: {
      LAYER: { entries: [{ name: '0', colorIndex: 7 }, { name: 'HVAC_EQUIP', colorIndex: 3 }] },
      BLOCK_RECORD: {
        entries: [
          {
            name: 'VAV_BOX',
            handle: 'V1',
            basePoint: { x: 0, y: 0, z: 0 },
            entities: [
              { type: 'LINE', layer: '0', colorIndex: 0, startPoint: { x: 0, y: 0, z: 0 }, endPoint: { x: 4, y: 0, z: 0 } },
              { type: 'LINE', layer: '0', colorIndex: 0, startPoint: { x: 4, y: 0, z: 0 }, endPoint: { x: 4, y: 3, z: 0 } },
            ],
          },
        ],
      },
    },
    entities: [
      { type: 'INSERT', name: 'VAV_BOX', layer: 'HVAC_EQUIP', colorIndex: 256, insertionPoint: { x: 10, y: 10, z: 0 } },
      { type: 'INSERT', name: 'VAV_BOX', layer: 'HVAC_EQUIP', colorIndex: 256, insertionPoint: { x: 25, y: 10, z: 0 } },
      { type: 'INSERT', name: 'VAV_BOX', layer: 'HVAC_EQUIP', colorIndex: 256, insertionPoint: { x: 40, y: 10, z: 0 } },
      { type: 'INSERT', name: 'VAV_BOX', layer: 'HVAC_EQUIP', colorIndex: 256, insertionPoint: { x: 55, y: 10, z: 0 } },
      { type: 'INSERT', name: 'VAV_BOX', layer: 'HVAC_EQUIP', colorIndex: 256, insertionPoint: { x: 70, y: 10, z: 0 } },
    ],
  } as never);

  assert.ok(blockHolderScene.blockInstances);
  const equipLayer = blockHolderScene.layers?.find((l) => l.name === 'HVAC_EQUIP');
  assert.ok(equipLayer);

  const extracted = extractDwgSnapAndShapesPhase(
    primitives,
    [],
    { minX: 0, minY: 0, maxX: 110, maxY: 110, width: 110, height: 110 },
    undefined,
    blockHolderScene.blockInstances
  );

  // Hatch layerIndex 99 must be completely absent; block instance layerIndex (HVAC_EQUIP) must survive
  assert.equal(
    extracted.vectorSegments.some((s) => s.layerIndex === 99),
    false,
    'hatch pattern primitives must be skipped from vectorSegments'
  );
  const blockSegs = extracted.vectorSegments.filter((s) => s.layerIndex === equipLayer.index);
  assert.equal(blockSegs.length, 10, 'reservedBlockSlots must protect all 10 block instance segments');
});

test('findHoveredVectorShape locates small 8px shapes inside 5000+ shape drawings via cached WeakMap spatial grid', () => {
  const shapes: CadDetectedShape[] = [];
  for (let i = 0; i < 5000; i++) {
    const cx = 0.05 + ((i % 100) / 145);
    const cy = 0.05 + (Math.floor(i / 100) / 80);
    shapes.push({
      id: `bg-${i}`,
      kind: 'POLYLINE',
      sourceKind: 'POLYLINE',
      points: [
        { x: cx, y: cy },
        { x: cx + 0.005, y: cy },
        { x: cx + 0.005, y: cy + 0.005 },
      ],
      closed: false,
      minX: cx,
      minY: cy,
      maxX: cx + 0.005,
      maxY: cy + 0.005,
      totalLengthNorm: 0.01,
      layerIndex: 3,
    });
  }

  // Insert one small 8px target fitting near (0.85, 0.85) on a 1000x1000 viewport
  const target: CadDetectedShape = {
    id: 'target-fitting',
    kind: 'POLYLINE',
    sourceKind: 'POLYLINE',
    points: [
      { x: 0.85, y: 0.85 },
      { x: 0.858, y: 0.85 },
      { x: 0.858, y: 0.856 },
    ],
    closed: false,
    minX: 0.85,
    minY: 0.85,
    maxX: 0.858,
    maxY: 0.856,
    totalLengthNorm: 0.014,
    layerIndex: 7,
  };
  shapes.push(target);

  const hit = findHoveredVectorShape({ x: 0.854, y: 0.85 }, shapes, 1000, 1000, 10);
  assert.ok(hit, 'expected small 8px shape to be detected');
  assert.equal(hit.shape.layerIndex, 7);
  assert.equal(hit.hitKind, 'EDGE');
});

test('collectLayerPolylinesForOrder aggregates AREA, DISTANCE, and uncovered standalone segments per layer cleanly', () => {
  const shapes: CadDetectedShape[] = [
    {
      id: 'room-1',
      kind: 'POLYGON',
      sourceKind: 'POLYGON',
      points: [
        { x: 0.1, y: 0.1 },
        { x: 0.3, y: 0.1 },
        { x: 0.3, y: 0.2 },
        { x: 0.1, y: 0.2 },
      ],
      closed: true,
      minX: 0.1,
      minY: 0.1,
      maxX: 0.3,
      maxY: 0.2,
      totalLengthNorm: 0.6,
      layerIndex: 5,
    },
    {
      id: 'duct-1',
      kind: 'POLYLINE',
      sourceKind: 'POLYLINE',
      points: [
        { x: 0.4, y: 0.4 },
        { x: 0.7, y: 0.4 },
        { x: 0.7, y: 0.6 },
      ],
      closed: false,
      minX: 0.4,
      minY: 0.4,
      maxX: 0.7,
      maxY: 0.6,
      totalLengthNorm: 0.5,
      layerIndex: 5,
    },
    // Different layer — must be excluded
    {
      id: 'other-1',
      kind: 'POLYLINE',
      sourceKind: 'POLYLINE',
      points: [
        { x: 0.1, y: 0.8 },
        { x: 0.5, y: 0.8 },
      ],
      closed: false,
      minX: 0.1,
      minY: 0.8,
      maxX: 0.5,
      maxY: 0.8,
      totalLengthNorm: 0.4,
      layerIndex: 9,
    },
  ];

  const segments: PdfVectorSegment[] = [
    // Already covered edge of the closed shape above — must NOT duplicate
    { p1: { x: 0.1, y: 0.1 }, p2: { x: 0.3, y: 0.1 }, lengthNorm: 0.2, layerIndex: 5 },
    // Uncovered standalone duct run on layer 5
    { p1: { x: 0.75, y: 0.75 }, p2: { x: 0.9, y: 0.75 }, lengthNorm: 0.15, layerIndex: 5 },
    // Sub-threshold noise segment on layer 5
    { p1: { x: 0.1, y: 0.5 }, p2: { x: 0.1003, y: 0.5 }, lengthNorm: 0.0003, layerIndex: 5 },
    // Segment on another layer
    { p1: { x: 0.2, y: 0.9 }, p2: { x: 0.6, y: 0.9 }, lengthNorm: 0.4, layerIndex: 9 },
  ];

  const batch = collectLayerPolylinesForOrder(shapes, segments, 5, { layerName: 'M-SA-DUCT' });
  assert.equal(batch.areaCount, 1);
  assert.equal(batch.distanceCount, 2);
  assert.equal(batch.standaloneSegmentCount, 1);
  assert.equal(batch.items.length, 3);
  assert.deepEqual(
    batch.items.map((it) => it.label),
    ['M-SA-DUCT #1', 'M-SA-DUCT #2', 'M-SA-DUCT #3']
  );
  assert.equal(batch.items[0].type, 'AREA');
  assert.equal(batch.items[1].type, 'DISTANCE');
  assert.equal(batch.items[2].sourceKind, 'SEGMENT');
});

test('findMagneticSnap resolves real-time local intersections on unindexed crossings and respects hidden layers', () => {
  // Simulate a huge DWG where intersections[] was truncated before reaching this crossing (intersections = [])
  const segs: PdfVectorSegment[] = [
    { p1: { x: 0.2, y: 0.5 }, p2: { x: 0.9, y: 0.5 }, lengthNorm: 0.7, layerIndex: 1 },
    { p1: { x: 0.5, y: 0.2 }, p2: { x: 0.5, y: 0.8 }, lengthNorm: 0.6, layerIndex: 2 },
  ];

  // Cursor slightly off exact crossing (0.5, 0.5) should still snap cleanly to INTERSECTION at (0.5, 0.5)
  const snapVisible = findMagneticSnap(
    { x: 0.504, y: 0.496 },
    null,
    [],
    undefined,
    segs,
    [],
    null,
    1000,
    1000,
    15
  );
  assert.ok(snapVisible);
  assert.equal(snapVisible.kind, 'INTERSECTION');
  assert.ok(Math.abs(snapVisible.point.x - 0.5) < 1e-6);
  assert.ok(Math.abs(snapVisible.point.y - 0.5) < 1e-6);

  // Hiding layer 2 removes that crossing; cursor snaps only to horizontal line EDGE on layer 1
  const hidden = new Set<number>([2]);
  const snapHidden = findMagneticSnap(
    { x: 0.504, y: 0.496 },
    null,
    [],
    undefined,
    segs,
    [],
    null,
    1000,
    1000,
    15,
    undefined,
    hidden
  );
  assert.ok(snapHidden);
  assert.equal(snapHidden.kind, 'EDGE');
  assert.ok(Math.abs(snapHidden.point.y - 0.5) < 1e-6);
});

test('extractDwgSnapAndShapesPhase emits CadCurvePrimitive[] and findMagneticSnap resolves CENTER, QUADRANT, and TANGENT snaps', () => {
  const prims: DwgPrimitive[] = [
    {
      kind: 'CIRCLE',
      cx: 50,
      cy: 50,
      r: 20,
      startAngle: 0,
      endAngle: Math.PI * 2,
      color: '#00E5FF',
      layerIndex: 3,
      minX: 30,
      minY: 30,
      maxX: 70,
      maxY: 70,
    },
    {
      kind: 'ARC',
      cx: 120,
      cy: 50,
      r: 15,
      startAngle: 0,
      endAngle: Math.PI,
      color: '#34D399',
      layerIndex: 4,
      minX: 105,
      minY: 50,
      maxX: 135,
      maxY: 65,
    },
  ];
  const bounds = { minX: 0, minY: 0, maxX: 160, maxY: 90, width: 160, height: 90 };
  const snapPhase = extractDwgSnapAndShapesPhase(prims, [], bounds);
  assert.equal(snapPhase.curvePrimitives.length, 2);

  const curves: CadCurvePrimitive[] = snapPhase.curvePrimitives;
  const pageW = 1600;
  const pageH = 900;

  // Center of first circle: cx = 50/160 = 0.3125, cy = (90-50)/90 = 0.444444...
  const expectedCx = 50 / 160;
  const expectedCy = 40 / 90;
  const centerSnap = findMagneticSnap(
    { x: expectedCx + 0.002, y: expectedCy - 0.002 },
    null,
    [],
    undefined,
    [],
    [],
    null,
    pageW,
    pageH,
    15,
    undefined,
    undefined,
    curves
  );
  assert.ok(centerSnap);
  assert.equal(centerSnap.kind, 'CENTER');
  assert.ok(Math.abs(centerSnap.point.x - expectedCx) < 1e-6);
  assert.ok(Math.abs(centerSnap.point.y - expectedCy) < 1e-6);

  // Top quadrant (90°) of first circle: x = 0.3125, y = (90 - 70)/90 = 20/90
  const expectedTopY = 20 / 90;
  const quadSnap = findMagneticSnap(
    { x: expectedCx + 0.001, y: expectedTopY + 0.002 },
    null,
    [],
    undefined,
    [],
    [],
    null,
    pageW,
    pageH,
    15,
    undefined,
    undefined,
    curves
  );
  assert.ok(quadSnap);
  assert.equal(quadSnap.kind, 'QUADRANT');
  assert.ok(Math.abs(quadSnap.point.x - expectedCx) < 1e-6);
  assert.ok(Math.abs(quadSnap.point.y - expectedTopY) < 1e-6);

  // Tangent from exterior anchor (x=0, y=50 world => 0, 40/90 norm): cos(alpha)=20/50=0.4
  const rx = 20 / 160;
  const ry = 20 / 90;
  const baseAng = Math.PI; // anchor is directly to the left of center
  const alpha = Math.acos(20 / 50);
  const tangAng = baseAng - alpha; // upper tangent point
  const tangX = expectedCx + Math.cos(tangAng) * rx;
  const tangY = expectedCy - Math.sin(tangAng) * ry;
  const tangSnap = findMagneticSnap(
    { x: tangX + 0.001, y: tangY + 0.001 },
    null,
    [],
    undefined,
    [],
    [],
    { x: 0, y: expectedCy },
    pageW,
    pageH,
    15,
    undefined,
    undefined,
    curves
  );
  assert.ok(tangSnap);
  assert.equal(tangSnap.kind, 'TANGENT');
  assert.ok(Math.abs(tangSnap.point.x - tangX) < 1e-5);
  assert.ok(Math.abs(tangSnap.point.y - tangY) < 1e-5);
});



