import { useCallback, useRef, useSyncExternalStore } from 'react';
import type {
  DuctCenterlineSnapResult,
  DuctLineInfoSnapshot,
  DuctSmartCursorGuide,
  FastRecognizedLineResult,
  GiantDuctTraceResult,
  NormalizedPoint,
  PdfVectorSegment,
  SmartDetectedHvacSymbol,
  SnapResult,
} from '../../types/scalemeter';
import type { ClearanceProbeResult } from '../../utils/clearanceMeasureEngine';
import type { HoveredVectorShapeHit } from '../../utils/snapEngine';
import type {
  CadArcElbowHit,
  CadViewportElbowHighlight,
} from '../../utils/smartDuctPathEngine';

export interface HoveredSegmentHit {
  segment: PdfVectorSegment;
  distPx: number;
  t: number;
  recognizedChain?: FastRecognizedLineResult | null;
}

export interface HoveredCadArcState {
  hit: CadArcElbowHit;
  label: string;
}

export interface HoveredCadElbowState {
  hit: CadViewportElbowHighlight;
  label: string;
}

export interface CursorHoverSnapshot {
  rawNorm: NormalizedPoint | null;
  hoverNorm: NormalizedPoint | null;
  hoverScreen: { x: number; y: number };
  snapInfo: SnapResult | null;
  hoveredSegment: HoveredSegmentHit | null;
  hoveredShape: HoveredVectorShapeHit | null;
  hoveredGiantDuct: GiantDuctTraceResult | null;
  hoveredCenterline: DuctCenterlineSnapResult | null;
  hoveredDuctGuide: DuctSmartCursorGuide | null;
  hoveredCadArc: HoveredCadArcState | null;
  hoveredCadElbow: HoveredCadElbowState | null;
  hoveredSmartSymbol: SmartDetectedHvacSymbol | null;
  canvasHoveredMeasurementId: string | null;
  clearanceProbe: ClearanceProbeResult | null;
  liveDuctLineInfo: DuctLineInfoSnapshot | null;
  activeDuctSpanLengthText: string | null;
  activeUpcomingStopLabel: string | null;
  canSnapToStop: boolean;
  activeTargetNorm: NormalizedPoint | null;
  activeRawAimNorm: NormalizedPoint | null;
  loupeNormPoint: NormalizedPoint | null;
  loupeSnapInfo: SnapResult | null;
  loupeScreenX: number;
  loupeScreenY: number;
}

export const EMPTY_CURSOR_HOVER_SNAPSHOT: CursorHoverSnapshot = {
  rawNorm: null,
  hoverNorm: null,
  hoverScreen: { x: 0, y: 0 },
  snapInfo: null,
  hoveredSegment: null,
  hoveredShape: null,
  hoveredGiantDuct: null,
  hoveredCenterline: null,
  hoveredDuctGuide: null,
  hoveredCadArc: null,
  hoveredCadElbow: null,
  hoveredSmartSymbol: null,
  canvasHoveredMeasurementId: null,
  clearanceProbe: null,
  liveDuctLineInfo: null,
  activeDuctSpanLengthText: null,
  activeUpcomingStopLabel: null,
  canSnapToStop: false,
  activeTargetNorm: null,
  activeRawAimNorm: null,
  loupeNormPoint: null,
  loupeSnapInfo: null,
  loupeScreenX: 0,
  loupeScreenY: 0,
};

export interface CursorHoverStore {
  getSnapshot: () => CursorHoverSnapshot;
  setSnapshot: (patch: Partial<CursorHoverSnapshot>) => void;
  clearHover: () => void;
  subscribeOverlay: (listener: () => void) => () => void;
  subscribeHud: (listener: () => void) => () => void;
}

export function createCursorHoverStore(): CursorHoverStore {
  let snapshot: CursorHoverSnapshot = EMPTY_CURSOR_HOVER_SNAPSHOT;
  const overlayListeners = new Set<() => void>();
  const hudListeners = new Set<() => void>();

  const notifyAll = () => {
    overlayListeners.forEach((listener) => listener());
    hudListeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => snapshot,
    setSnapshot: (patch: Partial<CursorHoverSnapshot>) => {
      let changed = false;
      for (const key of Object.keys(patch) as (keyof CursorHoverSnapshot)[]) {
        if (!Object.is(snapshot[key], patch[key])) {
          changed = true;
          break;
        }
      }
      if (!changed) return;
      snapshot = { ...snapshot, ...patch };
      notifyAll();
    },
    clearHover: () => {
      if (snapshot === EMPTY_CURSOR_HOVER_SNAPSHOT) return;
      snapshot = EMPTY_CURSOR_HOVER_SNAPSHOT;
      notifyAll();
    },
    subscribeOverlay: (listener: () => void) => {
      overlayListeners.add(listener);
      return () => {
        overlayListeners.delete(listener);
      };
    },
    subscribeHud: (listener: () => void) => {
      hudListeners.add(listener);
      return () => {
        hudListeners.delete(listener);
      };
    },
  };
}

export function shallowEqualSlice<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false;
  }
  const keysA = Object.keys(a as Record<string, unknown>);
  const keysB = Object.keys(b as Record<string, unknown>);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (
      !Object.prototype.hasOwnProperty.call(b, k) ||
      !Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
    ) {
      return false;
    }
  }
  return true;
}

const NOOP_UNSUBSCRIBE = () => {};

export function useCursorHoverSelector<T>(
  store: CursorHoverStore | undefined,
  selector: (snap: CursorHoverSnapshot) => T,
  isEqual: (a: T, b: T) => boolean = shallowEqualSlice
): T {
  const selectorRef = useRef(selector);
  selectorRef.current = selector;
  const isEqualRef = useRef(isEqual);
  isEqualRef.current = isEqual;
  const cachedRef = useRef<{ initialized: boolean; value: T }>({
    initialized: false,
    value: undefined as unknown as T,
  });

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!store) return NOOP_UNSUBSCRIBE;
      return store.subscribeHud(onStoreChange);
    },
    [store]
  );

  const getSelectedSnapshot = useCallback((): T => {
    const nextRaw = selectorRef.current(
      store ? store.getSnapshot() : EMPTY_CURSOR_HOVER_SNAPSHOT
    );
    if (cachedRef.current.initialized && isEqualRef.current(cachedRef.current.value, nextRaw)) {
      return cachedRef.current.value;
    }
    cachedRef.current = { initialized: true, value: nextRaw };
    return nextRaw;
  }, [store]);

  return useSyncExternalStore(subscribe, getSelectedSnapshot, getSelectedSnapshot);
}
