import React from 'react';
import {
  HdViewportTile,
  ProjectSourceType,
  RenderedPage,
} from '../../types/scalemeter';
import { WebGLCadViewportController } from '../../utils/webglCadRenderer';
import { getHdTileUid, HdRoiTileLayer } from './HdRoiTileLayer';
import { LiveViewportTransform, shouldApplyCssDarkInvertFilter } from './viewportHelpers';

export interface CanvasViewportStageProps {
  projectTitle: string;
  sourceType: ProjectSourceType;
  renderedPage: RenderedPage;
  isWebGLCadActive: boolean;
  cadDarkMode: boolean;
  visibleHdTiles: HdViewportTile[];
  activeSpotlightLayerIndex: number | null;
  zoom: number;
  pan: { x: number; y: number };
  baseTransformRef: React.RefObject<HTMLDivElement | null>;
  stageTransformRef: React.RefObject<HTMLDivElement | null>;
  baseCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  webglCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  cadTextCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  layerSpotlightCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  interactiveOverlayCanvasRef?: React.RefObject<HTMLCanvasElement | null>;
  webglCtrlRef: React.MutableRefObject<WebGLCadViewportController | null>;
  liveTransformRef: React.MutableRefObject<LiveViewportTransform>;
  hdTileWrapperRefs: React.MutableRefObject<Map<HdViewportTile, HTMLDivElement>>;
  children: React.ReactNode;
}

const CanvasViewportStageInner: React.FC<CanvasViewportStageProps> = ({
  projectTitle,
  sourceType,
  renderedPage,
  isWebGLCadActive,
  cadDarkMode,
  visibleHdTiles,
  activeSpotlightLayerIndex,
  zoom,
  pan,
  baseTransformRef,
  stageTransformRef,
  baseCanvasRef,
  webglCanvasRef,
  cadTextCanvasRef,
  layerSpotlightCanvasRef,
  interactiveOverlayCanvasRef,
  webglCtrlRef,
  liveTransformRef,
  hdTileWrapperRefs,
  children,
}) => {
  const applyCssDarkInvert = shouldApplyCssDarkInvertFilter(
    cadDarkMode,
    sourceType,
    isWebGLCadActive
  );

  return (
    <>
      <div
        ref={baseTransformRef}
        className={`pointer-events-none absolute left-0 top-0 z-0 origin-top-left ${
          isWebGLCadActive ? 'opacity-0' : ''
        }`}
        style={{
          width: renderedPage.width,
          height: renderedPage.height,
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
        }}
      >
        <canvas
          ref={baseCanvasRef}
          aria-label={projectTitle}
          className={`pointer-events-none block h-full w-full ${
            isWebGLCadActive ? '' : 'shadow-2xl'
          }`}
          style={
            applyCssDarkInvert
              ? { filter: 'invert(0.91) hue-rotate(180deg) contrast(1.06)' }
              : undefined
          }
        />
      </div>

      {!isWebGLCadActive &&
        visibleHdTiles.map((tile, idx) => (
          <HdRoiTileLayer
            key={getHdTileUid(tile)}
            tile={tile}
            isPrimary={idx === visibleHdTiles.length - 1}
            applyCssDarkInvert={applyCssDarkInvert}
            liveTransformRef={liveTransformRef}
            tileWrapperRefs={hdTileWrapperRefs}
          />
        ))}

      {sourceType === 'DWG' && (
        <>
          <canvas
            ref={webglCanvasRef}
            data-testid="webgl-cad-canvas"
            data-webgl-active={isWebGLCadActive ? 'true' : 'false'}
            data-webgl-aa={
              isWebGLCadActive && webglCtrlRef.current?.isInstancedAAActive()
                ? 'instanced'
                : 'basic'
            }
            className={`pointer-events-none absolute inset-0 z-[3] h-full w-full ${
              isWebGLCadActive ? 'block' : 'hidden'
            }`}
          />
          <canvas
            ref={cadTextCanvasRef}
            data-testid="cad-text-canvas"
            className={`pointer-events-none absolute inset-0 z-[4] h-full w-full ${
              isWebGLCadActive ? 'block' : 'hidden'
            }`}
          />
        </>
      )}

      <canvas
        ref={layerSpotlightCanvasRef}
        data-testid="layer-spotlight-canvas"
        data-spotlight-layer={activeSpotlightLayerIndex ?? ''}
        className="pointer-events-none absolute inset-0 z-[6] h-full w-full"
      />

      {interactiveOverlayCanvasRef && (
        <canvas
          ref={interactiveOverlayCanvasRef}
          data-testid="interactive-overlay-canvas"
          className="pointer-events-none absolute inset-0 z-[7] h-full w-full"
        />
      )}

      <div
        ref={stageTransformRef}
        className="pointer-events-none absolute left-0 top-0 z-[8] origin-top-left"
        style={{
          width: renderedPage.width,
          height: renderedPage.height,
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
        }}
      >
        <svg
          width={renderedPage.width}
          height={renderedPage.height}
          viewBox={`0 0 ${renderedPage.width} ${renderedPage.height}`}
          className="pointer-events-none absolute inset-0 overflow-visible"
        >
          {children}
        </svg>
      </div>
    </>
  );
};

export const CanvasViewportStage = React.memo(CanvasViewportStageInner);
