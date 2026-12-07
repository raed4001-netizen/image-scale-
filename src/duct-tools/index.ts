/**
 * Registry of the four duct placement tools. Each tool owns its placement
 * logic in its own module; the workspace dispatcher calls the matching tool
 * functions instead of carrying every branch inline.
 *
 *  STRAIGHT   → ./straightTool   (default run placement + stop boundaries + reconcile)
 *  ELBOW_ARC  → ./elbowArcTool   (CAD-arc capture paths + 3-point curve capture)
 *  REDUCER    → ./reducerTool    (grab flow + in-line size transition)
 *  OFFSET     → ./offsetTool     (45° jog with measured depth)
 */
import type { DuctPlacementMode } from '../types/scalemeter';
import * as straightTool from './straightTool';
import * as elbowArcTool from './elbowArcTool';
import * as reducerTool from './reducerTool';
import * as offsetTool from './offsetTool';

export const DUCT_TOOL_MODULE_NAMES: Record<DuctPlacementMode, string> = {
  STRAIGHT: 'straightTool',
  ELBOW_ARC: 'elbowArcTool',
  REDUCER: 'reducerTool',
  OFFSET: 'offsetTool',
};

export {
  // STRAIGHT
  commitStraightPoint,
  resolveStraightStopOverride,
  resolveStraightTriggerKind,
  type StraightPointContext,
} from './straightTool';
export {
  // ELBOW_ARC
  buildAutoElbowShape,
  captureCadArcElbowFirstPoint,
  captureCadArcElbowSpan,
  commitAutoElbowFit,
  commitElbowArcApexClose,
  computeArcSpanTopology,
  fitElbowCommitPoint,
  resolveCadArcElbowGeometry,
  resolveRouteConnectionDirs,
  solveAutoElbowFit,
  solveLiveAutoElbow,
  type AutoElbowCommitContext,
  type AutoElbowFitResult,
  type AutoElbowShape,
  type CadArcElbowCaptureContext,
  type CadArcElbowSpanContext,
  type ElbowArcApexCloseContext,
  type ElbowRouteFitResult,
} from './elbowArcTool';
export {
  // REDUCER
  commitReducerTransition,
  createResetReducerEndMeta,
  useReducerTool,
  type ReducerGrabCapture,
  type ReducerToolDeps,
  type ReducerTransitionContext,
} from './reducerTool';
export {
  // OFFSET
  commitOffsetJog,
  computeOffsetJogDepthMm,
  type OffsetJogContext,
} from './offsetTool';
export type {
  DuctFallbackMeta,
  DuctFocusedVertexState,
  DuctToolCommitContext,
  DuctToolSetters,
  DuctToolSetState,
} from './types';

export { straightTool, elbowArcTool, reducerTool, offsetTool };
