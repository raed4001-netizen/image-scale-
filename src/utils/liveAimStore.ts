import type {
  DuctCenterlineSnapResult,
  DuctSmartCursorGuide,
  NormalizedPoint,
  SmartDetectedHvacSymbol,
  SnapResult,
} from '../types/scalemeter';
import type {
  CadArcElbowHit,
  CadViewportElbowHighlight,
} from './smartDuctPathEngine';

export interface LiveTouchAimState {
  norm: NormalizedPoint;
  snap: SnapResult | null;
  screenX: number;
  screenY: number;
}

export interface LiveAimSnapshot {
  hoverNorm: NormalizedPoint | null;
  hoveredCenterline: DuctCenterlineSnapResult | null;
  hoveredDuctGuide: DuctSmartCursorGuide | null;
  hoveredCadArc: { hit: CadArcElbowHit; label: string } | null;
  hoveredCadElbow: { hit: CadViewportElbowHighlight; label: string } | null;
  hoveredSmartSymbol: SmartDetectedHvacSymbol | null;
  touchAimState: LiveTouchAimState | null;
  isPanningGesture: boolean;
  isGesturingFast: boolean;
}

export interface LiveAimStore {
  getSnapshot: () => LiveAimSnapshot;
  setState: (patch: Partial<LiveAimSnapshot>) => void;
  subscribe: (listener: () => void) => () => void;
}

export const EMPTY_LIVE_AIM_SNAPSHOT: LiveAimSnapshot = {
  hoverNorm: null,
  hoveredCenterline: null,
  hoveredDuctGuide: null,
  hoveredCadArc: null,
  hoveredCadElbow: null,
  hoveredSmartSymbol: null,
  touchAimState: null,
  isPanningGesture: false,
  isGesturingFast: false,
};

export function createLiveAimStore(): LiveAimStore {
  let snapshot: LiveAimSnapshot = EMPTY_LIVE_AIM_SNAPSHOT;
  const listeners = new Set<() => void>();

  return {
    getSnapshot: () => snapshot,
    setState: (patch: Partial<LiveAimSnapshot>) => {
      let changed = false;
      for (const key of Object.keys(patch) as (keyof LiveAimSnapshot)[]) {
        if (!Object.is(snapshot[key], patch[key])) {
          changed = true;
          break;
        }
      }
      if (!changed) return;
      snapshot = { ...snapshot, ...patch };
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
