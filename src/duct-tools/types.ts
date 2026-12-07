import { Dispatch, SetStateAction } from 'react';
import { ActiveDuctZoneState } from '../utils/ductSnapAndReducer';
import {
  DuctElevationRef,
  DuctSegmentCurve,
  DuctSegmentSpec,
  DuctVertexEvent,
  NormalizedPoint,
} from '../types/scalemeter';
import { TranslationDict } from '../i18n/translations';

/**
 * Per-tool modules for the four duct placement tools (STRAIGHT, ELBOW_ARC,
 * REDUCER, OFFSET). Each tool owns its commit logic in its own file instead
 * of interleaving every branch inside one 21k-line workspace component.
 */

export type DuctToolSetState<T> = Dispatch<SetStateAction<T>>;

/** Vertex-focus selection shared by the duct draft flows. */
export interface DuctFocusedVertexState {
  scope: 'DRAFT' | 'MEASUREMENT';
  itemId?: string;
  vertexIndex: number;
}

/** Draft fallback meta derived from the HUD inputs (shape/size/elevation/CFM). */
export interface DuctFallbackMeta {
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  cfm?: number;
}

/** Setters every duct tool commit may drive. */
export interface DuctToolSetters {
  setDraftPoints: DuctToolSetState<NormalizedPoint[]>;
  setDraftSegmentCurves: DuctToolSetState<DuctSegmentCurve[]>;
  setDuctDraftSegments: DuctToolSetState<DuctSegmentSpec[]>;
  setDuctVertexOverrides: DuctToolSetState<Record<number, Partial<DuctVertexEvent>>>;
  setActiveDuctZone: DuctToolSetState<ActiveDuctZoneState>;
  setFocusedVertex: DuctToolSetState<DuctFocusedVertexState | null>;
}

/** Inputs shared by every per-tool commit function. */
export interface DuctToolCommitContext extends DuctToolSetters {
  /** Screen aspect ratio (page width / height) for isotropic distances. */
  aspect: number;
  /** mm per page-height unit from the active calibration, or null. */
  mmPerH: number | null;
  activeDuctZone: ActiveDuctZoneState;
  ductMainFallbackMeta: DuctFallbackMeta;
  showToast: (msg: string) => void;
  t: TranslationDict;
}
