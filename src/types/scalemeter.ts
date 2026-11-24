export type AppLanguage = 'ar' | 'en';

export type MeasurementUnit = 'mm' | 'cm' | 'm' | 'in' | 'ft';

export type ProjectSourceType = 'PDF' | 'IMAGE' | 'DWG';

export type MeasurementType = 'DISTANCE' | 'ANGLE' | 'AREA' | 'NOTE';

export type ToolMode = 'PAN' | 'SCALE' | 'DISTANCE' | 'ANGLE' | 'AREA' | 'NOTE';

export interface NormalizedPoint {
  x: number; // [0.0 .. 1.0] relative to page width
  y: number; // [0.0 .. 1.0] relative to page height
}

export interface Project {
  id: string;
  title: string;
  sourceType: ProjectSourceType;
  mimeType: string;
  pageCount: number;
  thumbnailDataUrl: string;
  createdAt: number;
  updatedAt: number;
  isSample?: boolean;
}

export interface PageCalibration {
  id: string; // `${projectId}:${pageIndex}`
  projectId: string;
  pageIndex: number;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  realLength: number;
  unit: MeasurementUnit;
  pageWidthPx: number;
  pageHeightPx: number;
  updatedAt: number;
}

export interface MeasurementItem {
  id: string;
  projectId: string;
  pageIndex: number;
  type: MeasurementType;
  points: NormalizedPoint[];
  label: string;
  color: string;
  strokeWidth?: number;
  createdAt: number;
}

export interface UserPreferences {
  language: AppLanguage;
  defaultUnit: MeasurementUnit;
  snapEnabled?: boolean;
  orthoEnabled?: boolean;
  chainMode?: boolean;
  showSegmentLengths?: boolean;
  hoverMeasureEnabled?: boolean;
  preferredStrokeColor?: string;
  preferredStrokeWidth?: number;
  lastReferenceLength?: number;
  lastReferenceUnit?: MeasurementUnit;
  applyScaleToAllPages?: boolean;
  darkBlueprint?: boolean;
  cadLineWeight?: number;
}

export interface PdfDimensionTextHint {
  text: string;
  numericValue: number;
  unit: MeasurementUnit;
  x: number; // normalized [0..1]
  y: number; // normalized [0..1]
}

export interface PdfVectorSegment {
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  lengthNorm: number;
}

export interface DetectedPdfScale {
  ratio: number; // e.g., 100 for 1:100
  label: string; // e.g., "1:100"
  sourceText: string;
}

export interface CadAutoScaleInfo {
  unit: MeasurementUnit;
  realLength: number; // Full horizontal span of normalized width [0..1] in `unit`
  label: string; // e.g., "CAD 1:1 (m)"
  insUnitsCode: number;
}

export interface PdfOutlineItem {
  title: string;
  pageIndex: number;
}

export interface SpatialIndexLike {
  querySegmentsNear: (
    pt: NormalizedPoint,
    radiusNormX: number,
    radiusNormY: number
  ) => PdfVectorSegment[];
  queryIntersectionsNear: (
    pt: NormalizedPoint,
    radiusNormX: number,
    radiusNormY: number
  ) => NormalizedPoint[];
}

export interface HdViewportTile {
  pageIndex: number;
  baseX: number;
  baseY: number;
  baseW: number;
  baseH: number;
  normX: number;
  normY: number;
  normW: number;
  normH: number;
  canvas: HTMLCanvasElement;
  pdfScale: number;
}

export interface RenderedPage {
  pageIndex: number;
  width: number;
  height: number;
  baseScale?: number;
  pdfPointsWidth?: number;
  pdfPointsHeight?: number;
  detectedPdfScale?: DetectedPdfScale | null;
  cadAutoScale?: CadAutoScaleInfo | null;
  pageTitle?: string;
  canvas: HTMLCanvasElement;
  dataUrl?: string;
  cadReady?: boolean;
  textHints: PdfDimensionTextHint[];
  vectorSegments: PdfVectorSegment[];
  intersections: NormalizedPoint[];
  spatialIndex?: SpatialIndexLike;
}

export interface WorkspaceSnapshot {
  calibrations: Record<number, PageCalibration | undefined>;
  measurements: MeasurementItem[];
}

export type SnapKind =
  | 'VERTEX'
  | 'INTERSECTION'
  | 'CORNER'
  | 'MIDPOINT'
  | 'PERPENDICULAR'
  | 'EDGE';

export interface SnapResult {
  point: NormalizedPoint;
  kind: SnapKind;
  snappedSegment?: PdfVectorSegment;
}

export interface AiSuggestedScale {
  label: string;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  length: number;
  unit: MeasurementUnit;
  confidence: number;
}

export interface AiDetectedDimension {
  label: string;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  numericValue: number;
  unit: MeasurementUnit;
}

export interface AiBlueprintAnalysis {
  summary: string;
  suggestedScales: AiSuggestedScale[];
  detectedDimensions: AiDetectedDimension[];
}

export type EngineLoadStage =
  | 'DETECTING_FILE'
  | 'WASM_INIT'
  | 'READING_DWG_BINARY'
  | 'CONVERTING_ENTITIES'
  | 'ENRICHING_METADATA'
  | 'FLATTENING_BLOCKS'
  | 'PACKING_GPU_BUFFERS'
  | 'INDEXING_SPATIAL_GRID'
  | 'RESTORING_SCENE_CACHE'
  | 'LOADING_PDF_STREAM'
  | 'READING_PDF_BOOKMARKS'
  | 'RENDERING_PREVIEW'
  | 'SAVING_PROJECT'
  | 'EXTRACTING_PDF_TEXT'
  | 'EXTRACTING_PDF_VECTORS'
  | 'COMPUTING_INTERSECTIONS'
  | 'DECODING_IMAGE'
  | 'READY';

export interface EngineLoadMetrics {
  fileSizeBytes?: number;
  entityCount?: number;
  totalEntities?: number;
  primitiveCount?: number;
  fillCount?: number;
  textCount?: number;
  gpuVertexCount?: number;
  snapSegmentCount?: number;
  intersectionCount?: number;
  pageCount?: number;
}

export interface EngineLoadProgress {
  percent: number;
  stage: EngineLoadStage;
  metrics?: EngineLoadMetrics;
}

