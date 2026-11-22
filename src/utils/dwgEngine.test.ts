import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aciToDisplayHex,
  bulgeToArcPoints,
  cleanCadText,
  computeRobustBounds,
  computeSegmentIntersectionsFast,
  evaluateBSpline,
  mapInsUnitsToUnit,
  transformPoint2D,
} from './cadGeometry';
import { buildDwgSceneFromDatabase, parseDwgBufferToScene } from './dwgEngine';
import {
  detectBlueprintSourceType,
  isDxfBuffer,
  sniffBlueprintSourceTypeFromHeader,
} from './fileDetection';
import { PdfVectorSegment } from '../types/scalemeter';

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
