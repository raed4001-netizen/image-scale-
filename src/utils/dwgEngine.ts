import type {
  DwgArcEntity,
  DwgBlockRecordTableEntry,
  DwgCircleEntity,
  DwgDatabase,
  DwgDimensionEntity,
  DwgEllipseEntity,
  DwgEntity,
  DwgHatchEntity,
  DwgInsertEntity,
  DwgLayerTableEntry,
  DwgLeaderEntity,
  DwgLineEntity,
  DwgLWPolylineEntity,
  DwgMTextEntity,
  DwgPointEntity,
  DwgPolyline2dEntity,
  DwgPolyline3dEntity,
  DwgSolidEntity,
  DwgSplineEntity,
  DwgTextEntity,
  LibreDwg as LibreDwgClass,
} from '@mlightcad/libredwg-web';
import { isDxfBuffer } from './fileDetection';
import {
  CadAutoScaleInfo,
  HdViewportTile,
  MeasurementUnit,
  PdfDimensionTextHint,
  PdfVectorSegment,
  RenderedPage,
} from '../types/scalemeter';
import {
  aciToDisplayHex,
  bulgeToArcPoints,
  CadWorldBounds,
  cleanCadText,
  computeRobustBounds,
  computeSegmentIntersectionsFast,
  evaluateBSpline,
  mapInsUnitsToUnit,
  Point2D,
  transformPoint2D,
} from './cadGeometry';
import { SpatialGridIndex, ViewportRoiPlan } from './spatialIndex';

export interface DwgPolylinePrimitive {
  kind: 'POLYLINE';
  coords: number[]; // flat [x0, y0, x1, y1, ...] in CAD WCS
  closed: boolean;
  color: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DwgCirclePrimitive {
  kind: 'CIRCLE' | 'ARC';
  cx: number;
  cy: number;
  r: number;
  startAngle: number;
  endAngle: number;
  color: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DwgTextPrimitive {
  kind: 'TEXT';
  x: number;
  y: number;
  text: string;
  height: number;
  rotation: number;
  color: string;
}

export type DwgPrimitive = DwgPolylinePrimitive | DwgCirclePrimitive | DwgTextPrimitive;

export interface DwgScene {
  primitives: DwgPrimitive[];
  bounds: CadWorldBounds;
  paddedBounds: CadWorldBounds;
  aspectRatio: number;
  insUnitsCode: number;
  cadAutoScale: CadAutoScaleInfo | null;
  textHints: PdfDimensionTextHint[];
  vectorSegments: PdfVectorSegment[];
  intersections: { x: number; y: number }[];
  spatialIndex: SpatialGridIndex;
}

const DIM_REGEX = /(\d+(?:[.,]\d+)?)\s*(mm|cm|m|in|ft|مم|سم|م|بوصة|قدم)?/i;

let libreDwgPromise: Promise<LibreDwgClass> | null = null;
let cachedWasmPath = '/wasm';

export async function getLibreDwgInstance(wasmBasePath = '/wasm'): Promise<LibreDwgClass> {
  if (!libreDwgPromise || wasmBasePath !== cachedWasmPath) {
    cachedWasmPath = wasmBasePath;
    libreDwgPromise = import('@mlightcad/libredwg-web').then(({ LibreDwg }) =>
      LibreDwg.create(wasmBasePath)
    );
  }
  return libreDwgPromise;
}

interface FlattenContext {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  rot: number;
  blockColorIndex?: number;
  depth: number;
}

function composeTransform(
  parent: FlattenContext,
  localTx: number,
  localTy: number,
  localSx: number,
  localSy: number,
  localRot: number,
  blockColorIndex?: number
): FlattenContext {
  const origin = transformPoint2D(
    localTx,
    localTy,
    parent.tx,
    parent.ty,
    parent.sx,
    parent.sy,
    parent.rot
  );
  return {
    tx: origin.x,
    ty: origin.y,
    sx: parent.sx * localSx,
    sy: parent.sy * localSy,
    rot: parent.rot + localRot,
    blockColorIndex: blockColorIndex ?? parent.blockColorIndex,
    depth: parent.depth + 1,
  };
}

function mapDimUnitFallback(unit: MeasurementUnit): MeasurementUnit {
  return unit;
}

/**
 * Pure converter from a parsed `DwgDatabase` object into a flattened, bounded,
 * spatially indexed `DwgScene` ready for instant canvas rendering and CAD snapping.
 */
export function buildDwgSceneFromDatabase(db: DwgDatabase): DwgScene {
  const layerMap = new Map<string, DwgLayerTableEntry>();
  for (const layer of db.tables?.LAYER?.entries ?? []) {
    if (layer?.name) {
      layerMap.set(layer.name.toLowerCase(), layer);
    }
  }

  const blockMap = new Map<string, DwgBlockRecordTableEntry>();
  for (const blk of db.tables?.BLOCK_RECORD?.entries ?? []) {
    if (blk?.name) {
      blockMap.set(blk.name.toLowerCase(), blk);
    }
  }

  const primitives: DwgPrimitive[] = [];
  const allXs: number[] = [];
  const allYs: number[] = [];
  const rawTexts: DwgTextPrimitive[] = [];

  const recordPoint = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    allXs.push(x);
    allYs.push(y);
  };

  const pushPolyline = (pts: Point2D[], closed: boolean, color: string) => {
    if (pts.length < 2) return;
    const coords: number[] = [];
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const p of pts) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      coords.push(p.x, p.y);
      recordPoint(p.x, p.y);
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    if (coords.length >= 4) {
      primitives.push({
        kind: 'POLYLINE',
        coords,
        closed,
        color,
        minX,
        minY,
        maxX,
        maxY,
      });
    }
  };

  const resolveColor = (entity: DwgEntity, ctx: FlattenContext): string => {
    const layer = entity.layer ? layerMap.get(entity.layer.toLowerCase()) : undefined;
    let cIdx = entity.colorIndex;
    if (cIdx === 0 && ctx.blockColorIndex !== undefined) {
      cIdx = ctx.blockColorIndex;
    }
    return aciToDisplayHex(cIdx, entity.color, layer?.colorIndex);
  };

  const isEntityHidden = (entity: DwgEntity): boolean => {
    if (entity.isVisible === false) return true;
    if (typeof entity.colorIndex === 'number' && entity.colorIndex < 0) return true;
    if (entity.layer) {
      const layer = layerMap.get(entity.layer.toLowerCase());
      if (layer && (layer.off || layer.frozen)) return true;
    }
    return false;
  };

  const MAX_PRIMITIVES = 85000;

  const visitEntities = (entities: DwgEntity[], ctx: FlattenContext) => {
    if (!Array.isArray(entities) || ctx.depth > 6) return;

    for (let i = 0; i < entities.length; i++) {
      if (primitives.length >= MAX_PRIMITIVES) return;
      const ent = entities[i];
      if (!ent || isEntityHidden(ent)) continue;

      const tp = ent.type;
      const color = resolveColor(ent, ctx);

      if (tp === 'LINE') {
        const line = ent as DwgLineEntity;
        if (!line.startPoint || !line.endPoint) continue;
        const p1 = transformPoint2D(
          line.startPoint.x,
          line.startPoint.y,
          ctx.tx,
          ctx.ty,
          ctx.sx,
          ctx.sy,
          ctx.rot
        );
        const p2 = transformPoint2D(
          line.endPoint.x,
          line.endPoint.y,
          ctx.tx,
          ctx.ty,
          ctx.sx,
          ctx.sy,
          ctx.rot
        );
        pushPolyline([p1, p2], false, color);
      } else if (tp === 'LWPOLYLINE') {
        const lw = ent as DwgLWPolylineEntity;
        const verts = lw.vertices;
        if (!Array.isArray(verts) || verts.length < 2) continue;
        const closed = Boolean(((lw.flag ?? 0) & 512) || ((lw.flag ?? 0) & 1));
        const polyPts: Point2D[] = [];
        for (let v = 0; v < verts.length; v++) {
          const curr = verts[v];
          const pCurr = transformPoint2D(curr.x, curr.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          if (v === 0) polyPts.push(pCurr);

          const nextIdx = v + 1 < verts.length ? v + 1 : closed ? 0 : -1;
          if (nextIdx >= 0) {
            const nextV = verts[nextIdx];
            const pNext = transformPoint2D(nextV.x, nextV.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
            if (curr.bulge && Math.abs(curr.bulge) > 1e-5) {
              // Invert bulge sign if reflection scale flips orientation
              const bulgeSign = ctx.sx * ctx.sy < 0 ? -1 : 1;
              const arcPts = bulgeToArcPoints(pCurr, pNext, curr.bulge * bulgeSign, 16);
              for (const ap of arcPts) polyPts.push(ap);
            } else {
              polyPts.push(pNext);
            }
          }
        }
        // Closing vertex (and any closing bulge arc) is already appended cleanly in polyPts
        pushPolyline(polyPts, false, color);
      } else if (tp === 'POLYLINE2D' || tp === 'POLYLINE3D' || tp === 'POLYLINE') {
        const pl = ent as DwgPolyline2dEntity | DwgPolyline3dEntity;
        const verts = pl.vertices;
        if (!Array.isArray(verts) || verts.length < 2) continue;
        const closed = Boolean(((pl.flag ?? 0) & 512) || ((pl.flag ?? 0) & 1));
        const pts: Point2D[] = [];
        for (let v = 0; v < verts.length; v++) {
          const curr = verts[v];
          const pCurr = transformPoint2D(curr.x, curr.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          if (v === 0) pts.push(pCurr);
          const nextIdx = v + 1 < verts.length ? v + 1 : closed ? 0 : -1;
          if (nextIdx >= 0) {
            const nextV = verts[nextIdx];
            const pNext = transformPoint2D(nextV.x, nextV.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
            const bulge = 'bulge' in curr ? curr.bulge : 0;
            if (bulge && Math.abs(bulge) > 1e-5) {
              const arcPts = bulgeToArcPoints(pCurr, pNext, bulge, 16);
              for (const ap of arcPts) pts.push(ap);
            } else {
              pts.push(pNext);
            }
          }
        }
        pushPolyline(pts, false, color);
      } else if (tp === 'CIRCLE') {
        const c = ent as DwgCircleEntity;
        if (!c.center || !Number.isFinite(c.radius) || c.radius <= 0) continue;
        const scaleAbs = Math.max(Math.abs(ctx.sx), Math.abs(ctx.sy));
        const r = c.radius * scaleAbs;
        const center = transformPoint2D(
          c.center.x,
          c.center.y,
          ctx.tx,
          ctx.ty,
          ctx.sx,
          ctx.sy,
          ctx.rot
        );
        if (Math.abs(Math.abs(ctx.sx) - Math.abs(ctx.sy)) < 1e-3) {
          recordPoint(center.x - r, center.y - r);
          recordPoint(center.x + r, center.y + r);
          primitives.push({
            kind: 'CIRCLE',
            cx: center.x,
            cy: center.y,
            r,
            startAngle: 0,
            endAngle: Math.PI * 2,
            color,
            minX: center.x - r,
            minY: center.y - r,
            maxX: center.x + r,
            maxY: center.y + r,
          });
        } else {
          // Non-uniformly scaled circle -> ellipse polyline
          const pts: Point2D[] = [];
          for (let s = 0; s <= 32; s++) {
            const a = (s / 32) * Math.PI * 2;
            pts.push(
              transformPoint2D(
                c.center.x + Math.cos(a) * c.radius,
                c.center.y + Math.sin(a) * c.radius,
                ctx.tx,
                ctx.ty,
                ctx.sx,
                ctx.sy,
                ctx.rot
              )
            );
          }
          pushPolyline(pts, true, color);
        }
      } else if (tp === 'ARC') {
        const a = ent as DwgArcEntity;
        if (!a.center || !Number.isFinite(a.radius) || a.radius <= 0) continue;
        const uniform = Math.abs(ctx.sx - ctx.sy) < 1e-3 && ctx.sx > 0;
        if (uniform) {
          const center = transformPoint2D(
            a.center.x,
            a.center.y,
            ctx.tx,
            ctx.ty,
            ctx.sx,
            ctx.sy,
            ctx.rot
          );
          const r = a.radius * ctx.sx;
          const sa = a.startAngle + ctx.rot;
          let ea = a.endAngle + ctx.rot;
          while (ea <= sa) ea += Math.PI * 2;
          const steps = 16;
          for (let s = 0; s <= steps; s++) {
            const ang = sa + ((ea - sa) * s) / steps;
            recordPoint(center.x + Math.cos(ang) * r, center.y + Math.sin(ang) * r);
          }
          primitives.push({
            kind: 'ARC',
            cx: center.x,
            cy: center.y,
            r,
            startAngle: sa,
            endAngle: ea,
            color,
            minX: center.x - r,
            minY: center.y - r,
            maxX: center.x + r,
            maxY: center.y + r,
          });
        } else {
          const sa = a.startAngle;
          let ea = a.endAngle;
          while (ea <= sa) ea += Math.PI * 2;
          const pts: Point2D[] = [];
          for (let s = 0; s <= 24; s++) {
            const ang = sa + ((ea - sa) * s) / 24;
            pts.push(
              transformPoint2D(
                a.center.x + Math.cos(ang) * a.radius,
                a.center.y + Math.sin(ang) * a.radius,
                ctx.tx,
                ctx.ty,
                ctx.sx,
                ctx.sy,
                ctx.rot
              )
            );
          }
          pushPolyline(pts, false, color);
        }
      } else if (tp === 'ELLIPSE') {
        const el = ent as DwgEllipseEntity;
        if (!el.center || !el.majorAxisEndPoint) continue;
        const mx = el.majorAxisEndPoint.x;
        const my = el.majorAxisEndPoint.y;
        const majorR = Math.hypot(mx, my);
        if (majorR < 1e-8) continue;
        const minorR = majorR * Math.max(0.01, el.axisRatio ?? 1);
        const rotEl = Math.atan2(my, mx);
        const sa = el.startAngle ?? 0;
        let ea = el.endAngle ?? Math.PI * 2;
        if (ea <= sa) ea += Math.PI * 2;
        const closed = Math.abs(ea - sa - Math.PI * 2) < 1e-3;
        const pts: Point2D[] = [];
        for (let s = 0; s <= 32; s++) {
          const t = sa + ((ea - sa) * s) / 32;
          const lx = majorR * Math.cos(t);
          const ly = minorR * Math.sin(t);
          const wx = el.center.x + lx * Math.cos(rotEl) - ly * Math.sin(rotEl);
          const wy = el.center.y + lx * Math.sin(rotEl) + ly * Math.cos(rotEl);
          pts.push(transformPoint2D(wx, wy, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot));
        }
        pushPolyline(pts, closed, color);
      } else if (tp === 'SPLINE') {
        const sp = ent as DwgSplineEntity;
        const rawCtrl = sp.controlPoints?.length ? sp.controlPoints : sp.fitPoints;
        if (!Array.isArray(rawCtrl) || rawCtrl.length < 2) continue;
        const ctrl2d = rawCtrl.map((pt) =>
          transformPoint2D(pt.x, pt.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
        );
        const evaluated = sp.controlPoints?.length
          ? evaluateBSpline(sp.degree || 3, sp.knots || [], ctrl2d, sp.weights, 36)
          : ctrl2d;
        pushPolyline(evaluated, Boolean((sp.flag ?? 0) & 1), color);
      } else if (tp === 'SOLID' || tp === '3DFACE' || tp === 'TRACE') {
        const solid = ent as DwgSolidEntity;
        if (solid.corner1 && solid.corner2 && solid.corner3) {
          // AutoCAD SOLID corners order is 1 -> 2 -> 4 -> 3 for non-bow-tie quad
          const c1 = transformPoint2D(solid.corner1.x, solid.corner1.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          const c2 = transformPoint2D(solid.corner2.x, solid.corner2.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          const c3 = transformPoint2D(solid.corner3.x, solid.corner3.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          const c4Raw = solid.corner4 ?? solid.corner3;
          const c4 = transformPoint2D(c4Raw.x, c4Raw.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          pushPolyline([c1, c2, c4, c3], true, color);
        }
      } else if (tp === 'LEADER') {
        const leader = ent as DwgLeaderEntity;
        if (Array.isArray(leader.vertices) && leader.vertices.length >= 2) {
          const pts = leader.vertices.map((pt) =>
            transformPoint2D(pt.x, pt.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
          );
          pushPolyline(pts, false, color);
        }
      } else if (tp === 'HATCH') {
        const hatch = ent as DwgHatchEntity;
        for (const path of hatch.boundaryPaths ?? []) {
          if ('vertices' in path && Array.isArray(path.vertices) && path.vertices.length >= 2) {
            const verts = path.vertices;
            const pts: Point2D[] = [];
            const closed = Boolean(path.isClosed);
            for (let v = 0; v < verts.length; v++) {
              const curr = verts[v];
              const pCurr = transformPoint2D(curr.x, curr.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
              if (v === 0) pts.push(pCurr);
              const nextIdx = v + 1 < verts.length ? v + 1 : closed ? 0 : -1;
              if (nextIdx >= 0) {
                const nextV = verts[nextIdx];
                const pNext = transformPoint2D(nextV.x, nextV.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
                if (curr.bulge && Math.abs(curr.bulge) > 1e-5) {
                  const bulgeSign = ctx.sx * ctx.sy < 0 ? -1 : 1;
                  for (const ap of bulgeToArcPoints(pCurr, pNext, curr.bulge * bulgeSign, 12)) {
                    pts.push(ap);
                  }
                } else {
                  pts.push(pNext);
                }
              }
            }
            pushPolyline(pts, false, color);
          } else if ('edges' in path && Array.isArray(path.edges)) {
            for (const edge of path.edges) {
              if ('start' in edge && 'end' in edge && edge.start && edge.end) {
                const p1 = transformPoint2D(edge.start.x, edge.start.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
                const p2 = transformPoint2D(edge.end.x, edge.end.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
                pushPolyline([p1, p2], false, color);
              } else if ('center' in edge && 'radius' in edge && edge.center && Number.isFinite(edge.radius)) {
                const cPt = transformPoint2D(edge.center.x, edge.center.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
                const r = edge.radius * Math.max(Math.abs(ctx.sx), Math.abs(ctx.sy));
                const sa = edge.startAngle ?? 0;
                let ea = edge.endAngle ?? Math.PI * 2;
                while (ea <= sa) ea += Math.PI * 2;
                const arcPts: Point2D[] = [];
                for (let s = 0; s <= 16; s++) {
                  const ang = sa + ((ea - sa) * s) / 16;
                  arcPts.push({ x: cPt.x + Math.cos(ang) * r, y: cPt.y + Math.sin(ang) * r });
                }
                pushPolyline(arcPts, false, color);
              }
            }
          }
        }
      } else if (tp === 'POINT') {
        const pt = ent as DwgPointEntity;
        if (pt.position) {
          const p = transformPoint2D(pt.position.x, pt.position.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
          recordPoint(p.x, p.y);
        }
      } else if (tp === 'TEXT' || tp === 'ATTRIB' || tp === 'ATTDEF') {
        const txt = ent as DwgTextEntity;
        const cleaned = cleanCadText(txt.text ?? '');
        if (!cleaned || !txt.startPoint) continue;
        const pos = transformPoint2D(txt.startPoint.x, txt.startPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot);
        const h = Math.max(1e-4, (txt.textHeight || 2.5) * Math.abs(ctx.sy));
        recordPoint(pos.x, pos.y);
        const item: DwgTextPrimitive = {
          kind: 'TEXT',
          x: pos.x,
          y: pos.y,
          text: cleaned,
          height: h,
          rotation: (txt.rotation || 0) + ctx.rot,
          color,
        };
        primitives.push(item);
        rawTexts.push(item);
      } else if (tp === 'MTEXT') {
        const mt = ent as DwgMTextEntity;
        const cleaned = cleanCadText(mt.text ?? '');
        if (!cleaned || !mt.insertionPoint) continue;
        const pos = transformPoint2D(
          mt.insertionPoint.x,
          mt.insertionPoint.y,
          ctx.tx,
          ctx.ty,
          ctx.sx,
          ctx.sy,
          ctx.rot
        );
        const h = Math.max(1e-4, (mt.textHeight || 2.5) * Math.abs(ctx.sy));
        const rot =
          mt.direction && (Math.abs(mt.direction.x) > 1e-6 || Math.abs(mt.direction.y) > 1e-6)
            ? Math.atan2(mt.direction.y, mt.direction.x) + ctx.rot
            : (mt.rotation || 0) + ctx.rot;
        recordPoint(pos.x, pos.y);
        const item: DwgTextPrimitive = {
          kind: 'TEXT',
          x: pos.x,
          y: pos.y,
          text: cleaned,
          height: h,
          rotation: rot,
          color,
        };
        primitives.push(item);
        rawTexts.push(item);
      } else if (tp === 'INSERT' || tp === 'MINSERT') {
        const ins = ent as DwgInsertEntity;
        if (!ins.name || !ins.insertionPoint) continue;
        const blk = blockMap.get(ins.name.toLowerCase());
        if (!blk || !blk.entities?.length) continue;

        const cols = Math.max(1, Math.min(20, ins.columnCount || 1));
        const rows = Math.max(1, Math.min(20, ins.rowCount || 1));
        const colSp = ins.columnSpacing || 0;
        const rowSp = ins.rowSpacing || 0;
        const sx = Number.isFinite(ins.xScale) && ins.xScale !== 0 ? ins.xScale : 1;
        const sy = Number.isFinite(ins.yScale) && ins.yScale !== 0 ? ins.yScale : 1;
        const rot = ins.rotation || 0;
        const baseX = blk.basePoint?.x ?? 0;
        const baseY = blk.basePoint?.y ?? 0;

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const ox = ins.insertionPoint.x + c * colSp;
            const oy = ins.insertionPoint.y + r * rowSp;
            const shiftedBase = transformPoint2D(-baseX, -baseY, ox, oy, sx, sy, rot);
            const nextCtx = composeTransform(
              ctx,
              shiftedBase.x,
              shiftedBase.y,
              sx,
              sy,
              rot,
              ins.colorIndex
            );
            visitEntities(blk.entities, nextCtx);
          }
        }
      } else if (tp === 'DIMENSION') {
        const dim = ent as DwgDimensionEntity;
        const dimBlk = dim.name ? blockMap.get(dim.name.toLowerCase()) : undefined;
        if (dimBlk && dimBlk.entities?.length) {
          visitEntities(dimBlk.entities, {
            ...ctx,
            blockColorIndex: dim.colorIndex,
            depth: ctx.depth + 1,
          });
        } else if (
          'subDefinitionPoint1' in dim &&
          'subDefinitionPoint2' in dim &&
          dim.subDefinitionPoint1 &&
          dim.subDefinitionPoint2
        ) {
          const p1 = transformPoint2D(
            dim.subDefinitionPoint1.x,
            dim.subDefinitionPoint1.y,
            ctx.tx,
            ctx.ty,
            ctx.sx,
            ctx.sy,
            ctx.rot
          );
          const p2 = transformPoint2D(
            dim.subDefinitionPoint2.x,
            dim.subDefinitionPoint2.y,
            ctx.tx,
            ctx.ty,
            ctx.sx,
            ctx.sy,
            ctx.rot
          );
          pushPolyline([p1, p2], false, color);
          if (dim.text && dim.text !== '<>') {
            const txPt = dim.textPoint
              ? transformPoint2D(dim.textPoint.x, dim.textPoint.y, ctx.tx, ctx.ty, ctx.sx, ctx.sy, ctx.rot)
              : { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
            rawTexts.push({
              kind: 'TEXT',
              x: txPt.x,
              y: txPt.y,
              text: cleanCadText(dim.text),
              height: Math.hypot(p2.x - p1.x, p2.y - p1.y) * 0.06,
              rotation: 0,
              color,
            });
          }
        }
      }
    }
  };

  // Prefer *Model_Space entities when populated so Paper Space layout borders never distort CAD bounds
  const modelSpaceBlk = blockMap.get('*model_space');
  const rootEntities =
    modelSpaceBlk && modelSpaceBlk.entities?.length
      ? modelSpaceBlk.entities
      : db.entities?.length
        ? db.entities
        : blockMap.get('*paper_space')?.entities ?? [];

  visitEntities(rootEntities, { tx: 0, ty: 0, sx: 1, sy: 1, rot: 0, depth: 0 });

  // Compute robust bounding box (fallback to header EXTMIN/EXTMAX if empty)
  let bounds = computeRobustBounds(allXs, allYs);
  if (!bounds) {
    const extMin = db.header?.EXTMIN;
    const extMax = db.header?.EXTMAX;
    if (
      extMin &&
      extMax &&
      Number.isFinite(extMin.x) &&
      Number.isFinite(extMax.x) &&
      extMax.x > extMin.x &&
      extMax.y > extMin.y
    ) {
      bounds = {
        minX: extMin.x,
        minY: extMin.y,
        maxX: extMax.x,
        maxY: extMax.y,
        width: extMax.x - extMin.x,
        height: extMax.y - extMin.y,
      };
    } else {
      bounds = { minX: 0, minY: 0, maxX: 100, maxY: 100, width: 100, height: 100 };
    }
  }

  // Add clean 4% margin around the CAD drawing sheet
  const pad = Math.max(bounds.width, bounds.height) * 0.04;
  const paddedBounds: CadWorldBounds = {
    minX: bounds.minX - pad,
    minY: bounds.minY - pad,
    maxX: bounds.maxX + pad,
    maxY: bounds.maxY + pad,
    width: bounds.width + pad * 2,
    height: bounds.height + pad * 2,
  };

  const aspectRatio = paddedBounds.width / Math.max(1e-9, paddedBounds.height);

  // Convert CAD world coordinates (Y-up) into normalized canvas coordinates [0..1] (Y-down)
  const toNormX = (wx: number) => (wx - paddedBounds.minX) / paddedBounds.width;
  const toNormY = (wy: number) => 1 - (wy - paddedBounds.minY) / paddedBounds.height;

  // Build normalized vector segments for ScaleMeter CAD magnetic snapping & hover-measure
  const vectorSegments: PdfVectorSegment[] = [];
  const MAX_SNAP_SEGMENTS = 24000;

  for (let i = 0; i < primitives.length; i++) {
    if (vectorSegments.length >= MAX_SNAP_SEGMENTS) break;
    const prim = primitives[i];
    if (prim.kind === 'POLYLINE') {
      const coords = prim.coords;
      const numPts = coords.length / 2;
      const limit = prim.closed ? numPts : numPts - 1;
      for (let k = 0; k < limit; k++) {
        const nextIdx = (k + 1) % numPts;
        const x1 = toNormX(coords[k * 2]);
        const y1 = toNormY(coords[k * 2 + 1]);
        const x2 = toNormX(coords[nextIdx * 2]);
        const y2 = toNormY(coords[nextIdx * 2 + 1]);
        if (x1 < -0.02 || x1 > 1.02 || x2 < -0.02 || x2 > 1.02 || y1 < -0.02 || y1 > 1.02 || y2 < -0.02 || y2 > 1.02) {
          continue;
        }
        const lenNorm = Math.hypot(x2 - x1, y2 - y1);
        if (lenNorm < 0.0012) continue;
        vectorSegments.push({
          p1: { x: Math.max(0, Math.min(1, x1)), y: Math.max(0, Math.min(1, y1)) },
          p2: { x: Math.max(0, Math.min(1, x2)), y: Math.max(0, Math.min(1, y2)) },
          lengthNorm: lenNorm,
        });
        if (vectorSegments.length >= MAX_SNAP_SEGMENTS) break;
      }
    }
  }

  const intersections = computeSegmentIntersectionsFast(vectorSegments, 10000, 6000);
  const spatialIndex = new SpatialGridIndex(vectorSegments, intersections, { gridSize: 64 });

  // Auto-detect $INSUNITS for 1-click CAD 1:1 scale
  const insUnitsCode = db.header?.INSUNITS ?? 0;
  const unitInfo = mapInsUnitsToUnit(insUnitsCode, db.header?.MEASUREMENT);
  const cadAutoScale: CadAutoScaleInfo | null = unitInfo
    ? {
        unit: mapDimUnitFallback(unitInfo.unit),
        realLength: paddedBounds.width * unitInfo.multiplierToUnit,
        label: `CAD 1:1 (${unitInfo.unit})`,
        insUnitsCode,
      }
    : null;

  // Build dimension text hints from CAD text entities
  const textHints: PdfDimensionTextHint[] = [];
  const defaultUnit: MeasurementUnit = unitInfo?.unit ?? 'm';
  for (const rt of rawTexts) {
    const m = DIM_REGEX.exec(rt.text);
    if (!m) continue;
    const val = Number.parseFloat(m[1].replace(',', '.'));
    if (!Number.isFinite(val) || val <= 0) continue;
    const nx = Math.max(0, Math.min(1, toNormX(rt.x)));
    const ny = Math.max(0, Math.min(1, toNormY(rt.y)));
    let u = defaultUnit;
    const rawU = (m[2] ?? '').toLowerCase();
    if (rawU === 'mm' || rawU === 'مم') u = 'mm';
    else if (rawU === 'cm' || rawU === 'سم') u = 'cm';
    else if (rawU === 'm' || rawU === 'م') u = 'm';
    else if (rawU === 'in' || rawU === 'بوصة') u = 'in';
    else if (rawU === 'ft' || rawU === 'قدم') u = 'ft';
    textHints.push({
      text: rt.text,
      numericValue: val,
      unit: u,
      x: nx,
      y: ny,
    });
  }

  return {
    primitives,
    bounds,
    paddedBounds,
    aspectRatio,
    insUnitsCode,
    cadAutoScale,
    textHints,
    vectorSegments,
    intersections,
    spatialIndex,
  };
}

/**
 * Parses a DWG or DXF `ArrayBuffer` (or ASCII DXF string) into a `DwgScene`.
 */
export async function parseDwgBufferToScene(
  buffer: ArrayBuffer,
  filename?: string,
  wasmBasePath = '/wasm'
): Promise<DwgScene> {
  const { Dwg_File_Type } = await import('@mlightcad/libredwg-web');
  const libredwg = await getLibreDwgInstance(wasmBasePath);

  // Detect DXF vs binary DWG cleanly via magic header or extension (BOM-safe)
  const isDxf = isDxfBuffer(buffer, filename);
  const fileType = isDxf ? Dwg_File_Type.DXF : Dwg_File_Type.DWG;
  const inputData = isDxf
    ? new TextDecoder('utf-8', { fatal: false }).decode(buffer).replace(/^\uFEFF/, '')
    : buffer;

  const dwgPtr = libredwg.dwg_read_data(inputData, fileType);
  if (!dwgPtr) {
    throw new Error(
      'Could not parse AutoCAD DWG/DXF file. Please verify it is a valid non-encrypted DWG (R13–R2018+) or DXF drawing.'
    );
  }

  try {
    const db = libredwg.convert(dwgPtr);
    return buildDwgSceneFromDatabase(db);
  } finally {
    libredwg.dwg_free(dwgPtr);
  }
}

/**
 * Computes canvas dimensions preserving exact CAD aspect ratio inside `maxDim`.
 */
export function computeDwgCanvasSize(aspectRatio: number, maxDim = 2200): { width: number; height: number } {
  const safeRatio = Math.max(0.1, Math.min(10, Number.isFinite(aspectRatio) ? aspectRatio : 1));
  if (safeRatio >= 1) {
    const w = maxDim;
    const h = Math.max(240, Math.round(maxDim / safeRatio));
    return { width: w, height: h };
  }
  const h = maxDim;
  const w = Math.max(240, Math.round(maxDim * safeRatio));
  return { width: w, height: h };
}

/**
 * Renders full `DwgScene` (or a clipped normalized ROI box `[normX..normX+normW, normY..normY+normH]`)
 * directly onto an HTMLCanvasElement with sub-pixel CAD hairlines and AABB culling.
 */
export function renderDwgSceneToCanvas(
  scene: DwgScene,
  canvasWidth: number,
  canvasHeight: number,
  roi?: { normX: number; normY: number; normW: number; normH: number },
  strokeMultiplier = 1
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(canvasWidth));
  canvas.height = Math.max(1, Math.round(canvasHeight));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not create 2D canvas context');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const pb = scene.paddedBounds;
  const normX = roi ? roi.normX : 0;
  const normY = roi ? roi.normY : 0;
  const normW = roi ? Math.max(1e-6, roi.normW) : 1;
  const normH = roi ? Math.max(1e-6, roi.normH) : 1;

  // World region visible in this canvas
  const visMinX = pb.minX + normX * pb.width;
  const visMaxX = pb.minX + (normX + normW) * pb.width;
  const visMaxY = pb.maxY - normY * pb.height;
  const visMinY = pb.maxY - (normY + normH) * pb.height;

  const scaleX = canvas.width / Math.max(1e-9, visMaxX - visMinX);
  const scaleY = canvas.height / Math.max(1e-9, visMaxY - visMinY);

  const toCanvasX = (wx: number) => (wx - visMinX) * scaleX;
  const toCanvasY = (wy: number) => (visMaxY - wy) * scaleY;

  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const baseLineWidth = Math.max(0.85, Math.min(2.0, (Math.min(canvas.width, canvas.height) / 1150) * strokeMultiplier));

  // Batch consecutive segments by color to minimize canvas state switches
  let activeColor = '';
  ctx.lineWidth = baseLineWidth;

  for (let i = 0; i < scene.primitives.length; i++) {
    const prim = scene.primitives[i];
    if (prim.kind === 'TEXT') {
      if (prim.x < visMinX - pb.width * 0.1 || prim.x > visMaxX + pb.width * 0.1) continue;
      if (prim.y < visMinY - pb.height * 0.1 || prim.y > visMaxY + pb.height * 0.1) continue;
      const fontPx = prim.height * scaleY;
      if (fontPx < 4) continue;
      ctx.save();
      ctx.translate(toCanvasX(prim.x), toCanvasY(prim.y));
      if (Math.abs(prim.rotation) > 1e-4) {
        ctx.rotate(-prim.rotation);
      }
      ctx.fillStyle = prim.color;
      ctx.font = `500 ${Math.min(72, Math.max(6, fontPx))}px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(prim.text, 0, 0);
      ctx.restore();
      continue;
    }

    // Fast AABB viewport cull
    if (prim.maxX < visMinX || prim.minX > visMaxX || prim.maxY < visMinY || prim.minY > visMaxY) {
      continue;
    }

    if (prim.color !== activeColor) {
      activeColor = prim.color;
      ctx.strokeStyle = activeColor;
    }

    if (prim.kind === 'POLYLINE') {
      const coords = prim.coords;
      ctx.beginPath();
      ctx.moveTo(toCanvasX(coords[0]), toCanvasY(coords[1]));
      for (let k = 2; k < coords.length; k += 2) {
        ctx.lineTo(toCanvasX(coords[k]), toCanvasY(coords[k + 1]));
      }
      if (prim.closed) ctx.closePath();
      ctx.stroke();
    } else if (prim.kind === 'CIRCLE') {
      const rPx = prim.r * scaleX;
      if (rPx < 0.4) continue;
      ctx.beginPath();
      ctx.arc(toCanvasX(prim.cx), toCanvasY(prim.cy), rPx, 0, Math.PI * 2);
      ctx.stroke();
    } else if (prim.kind === 'ARC') {
      const rPx = prim.r * scaleX;
      if (rPx < 0.4) continue;
      ctx.beginPath();
      // World Y-up CCW translates to Canvas Y-down CW (anticlockwise=true)
      ctx.arc(
        toCanvasX(prim.cx),
        toCanvasY(prim.cy),
        rPx,
        -prim.startAngle,
        -prim.endAngle,
        true
      );
      ctx.stroke();
    }
  }

  return canvas;
}

export function buildRenderedDwgPage(scene: DwgScene, maxDim = 2200): RenderedPage {
  const { width, height } = computeDwgCanvasSize(scene.aspectRatio, maxDim);
  const canvas = renderDwgSceneToCanvas(scene, width, height);
  return {
    pageIndex: 0,
    width,
    height,
    baseScale: 1,
    detectedPdfScale: null,
    cadAutoScale: scene.cadAutoScale,
    canvas,
    cadReady: true,
    textHints: scene.textHints,
    vectorSegments: scene.vectorSegments,
    intersections: scene.intersections,
    spatialIndex: scene.spatialIndex,
  };
}

export function renderDwgRegionRoi(
  scene: DwgScene,
  pageIndex: number,
  plan: ViewportRoiPlan
): HdViewportTile {
  const canvas = renderDwgSceneToCanvas(
    scene,
    plan.canvasWidth,
    plan.canvasHeight,
    {
      normX: plan.normX,
      normY: plan.normY,
      normW: plan.normW,
      normH: plan.normH,
    },
    1.05
  );
  return {
    pageIndex,
    baseX: plan.baseX,
    baseY: plan.baseY,
    baseW: plan.baseW,
    baseH: plan.baseH,
    normX: plan.normX,
    normY: plan.normY,
    normW: plan.normW,
    normH: plan.normH,
    canvas,
    pdfScale: plan.targetPdfScale,
  };
}
