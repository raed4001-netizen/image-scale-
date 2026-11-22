export type AppLanguage = 'ar' | 'en';

export type MeasurementUnit = 'mm' | 'cm' | 'm' | 'in' | 'ft';

export type ProjectSourceType = 'PDF' | 'IMAGE';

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

export interface RenderedPage {
  pageIndex: number;
  width: number;
  height: number;
  pdfPointsWidth?: number;
  pdfPointsHeight?: number;
  detectedPdfScale?: DetectedPdfScale | null;
  canvas: HTMLCanvasElement;
  dataUrl: string;
  textHints: PdfDimensionTextHint[];
  vectorSegments: PdfVectorSegment[];
  intersections: NormalizedPoint[];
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
