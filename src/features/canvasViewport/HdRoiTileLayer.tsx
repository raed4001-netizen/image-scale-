import React, { useEffect, useRef } from 'react';
import { HdViewportTile } from '../../types/scalemeter';
import { LiveViewportTransform } from './viewportHelpers';

let nextHdTileUid = 1;
const hdTileUidMap = new WeakMap<HdViewportTile, number>();

export function getHdTileUid(tile: HdViewportTile): number {
  let id = hdTileUidMap.get(tile);
  if (!id) {
    id = nextHdTileUid++;
    hdTileUidMap.set(tile, id);
  }
  return id;
}

export interface HdRoiTileLayerProps {
  tile: HdViewportTile;
  isPrimary: boolean;
  applyCssDarkInvert: boolean;
  liveTransformRef: React.MutableRefObject<LiveViewportTransform>;
  tileWrapperRefs: React.MutableRefObject<Map<HdViewportTile, HTMLDivElement>>;
}

export const HdRoiTileLayer: React.FC<HdRoiTileLayerProps> = React.memo(
  ({ tile, isPrimary, applyCssDarkInvert, liveTransformRef, tileWrapperRefs }) => {
    const wrapperRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);

    useEffect(() => {
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      tileWrapperRefs.current.set(tile, wrapper);
      const cur = liveTransformRef.current;
      wrapper.style.transform = `translate3d(${cur.panX + tile.baseX * cur.zoom}px, ${cur.panY + tile.baseY * cur.zoom}px, 0)`;
      wrapper.style.width = `${tile.baseW * cur.zoom}px`;
      wrapper.style.height = `${tile.baseH * cur.zoom}px`;
      return () => {
        if (tileWrapperRefs.current.get(tile) === wrapper) {
          tileWrapperRefs.current.delete(tile);
        }
      };
    }, [tile, liveTransformRef, tileWrapperRefs]);

    useEffect(() => {
      const target = canvasRef.current;
      if (!target) return;
      if (target.width !== tile.canvas.width || target.height !== tile.canvas.height) {
        target.width = tile.canvas.width;
        target.height = tile.canvas.height;
      }
      const ctx = target.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, target.width, target.height);
      if (tile.canvas.width > 0 && tile.canvas.height > 0) {
        ctx.drawImage(tile.canvas, 0, 0);
      }
    }, [tile]);

    const cur = liveTransformRef.current;
    return (
      <div
        ref={wrapperRef}
        className="pointer-events-none absolute left-0 top-0 z-[2] overflow-hidden"
        style={{
          transform: `translate3d(${cur.panX + tile.baseX * cur.zoom}px, ${cur.panY + tile.baseY * cur.zoom}px, 0)`,
          width: tile.baseW * cur.zoom,
          height: tile.baseH * cur.zoom,
        }}
      >
        <canvas
          ref={canvasRef}
          data-testid={isPrimary ? 'hd-roi-canvas' : 'hd-roi-tile-bg'}
          className="block h-full w-full"
          style={
            applyCssDarkInvert
              ? { filter: 'invert(0.91) hue-rotate(180deg) contrast(1.06)' }
              : undefined
          }
        />
      </div>
    );
  }
);

HdRoiTileLayer.displayName = 'HdRoiTileLayer';
