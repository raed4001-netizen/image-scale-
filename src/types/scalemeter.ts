export type AppLanguage = 'ar' | 'en';

export type MeasurementUnit = 'mm' | 'cm' | 'm' | 'in' | 'ft';

export type ProjectSourceType = 'PDF' | 'IMAGE' | 'DWG';

export type MeasurementType = 'DISTANCE' | 'ANGLE' | 'AREA' | 'CURVE' | 'NOTE';

export type ToolMode = 'PAN' | 'SCALE' | 'DISTANCE' | 'CLEARANCE' | 'ANGLE' | 'AREA' | 'NOTE' | 'DUCT';

export interface NormalizedPoint {
  x: number; // [0.0 .. 1.0] relative to page width
  y: number; // [0.0 .. 1.0] relative to page height
}

export interface NormalizedRect {
  x: number; // [0.0 .. 1.0] left offset
  y: number; // [0.0 .. 1.0] top offset
  w: number; // (0.0 .. 1.0] width fraction
  h: number; // (0.0 .. 1.0] height fraction
}

export type ProjectLayerRole = 'DUCT' | 'FLEX' | 'DIFFUSER' | 'IGNORE';

export type ProjectLayerRolesMap = Record<string, ProjectLayerRole>;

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
  layerRoles?: ProjectLayerRolesMap;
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
  cadAutoApplied?: boolean;
  pendingReconcile?: boolean;
}

export type DuctPlacementMode = 'STRAIGHT' | 'ELBOW_ARC' | 'REDUCER' | 'OFFSET';

export type DuctSnapMode = 'STRAIGHT' | 'FREE' | 'CAD';

export type DuctElbowRadiusRef = 'CENTERLINE' | 'HEEL';

export type DuctReducerAlignment = 'MIDDLE' | 'FLAT_TOP' | 'FLAT_BOTTOM';

export type DuctElevationRef = 'CL' | 'BOP' | 'TOP';

export type DuctEccentricSide = 'CENTER' | 'LEFT' | 'RIGHT';

export type DuctOffsetDirection = 'RISE' | 'DROP' | 'LATERAL';

export type DuctVertexFittingType =
  | 'NONE'
  | 'ELBOW_90'
  | 'ELBOW_60'
  | 'ELBOW_45'
  | 'ELBOW_30'
  | 'ELBOW_ARC'
  | 'OFFSET'
  | 'TEE_CONNECTION'
  | 'REDUCER'
  | 'DAMPER'
  | 'DIFFUSER'
  | 'VAV_EQUIPMENT'
  | 'END_CAP';

export type SmartDuctSymbolCategory =
  | 'DIFFUSER'
  | 'VAV'
  | 'FCU'
  | 'DAMPER'
  | 'REDUCER'
  | 'TEE';

export type SmartDuctShapeSource =
  | 'TAG'
  | 'LAYER'
  | 'DOUBLE_WALL'
  | 'FLEX_WAVE'
  | 'SINGLE_LINE'
  | 'AI_VISION'
  | 'MANUAL';

export interface DuctAttachedSymbol {
  id: string;
  category: SmartDuctSymbolCategory;
  label: string;
  sizeTag?: string;
  cfm?: number;
  center: NormalizedPoint;
  vertexIndex: number;
  source: 'CAD_BLOCK' | 'GEOMETRY_TOPOLOGY' | 'TEXT_TAG' | 'AI_VISION';
}

export type DuctElbowRadiusSource = 'picked from drawing' | 'manual' | 'cad_auto';

export type DuctPickedArcRole = 'THROAT' | 'CENTER' | 'HEEL';

export interface DuctVertexEvent {
  vertexIndex: number;
  segmentIndex?: number;
  fittingType: DuctVertexFittingType;
  angleDeg?: number;
  throatRadiusMm?: number;
  arcRadiusMm?: number;
  heelRadiusMm?: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
  radiusSource?: DuctElbowRadiusSource;
  offsetDepthMm?: number;
  offsetDirection?: DuctOffsetDirection;
  endWidthMm?: number;
  endHeightMm?: number;
  endDiameterMm?: number;
  reducerAlignment?: DuctReducerAlignment;
  eccentricSide?: DuctEccentricSide;
  connectionSize?: string;
  downstreamElevationMm?: number;
  downstreamCfm?: number;
  parentBranchId?: string;
  note?: string;
  detectedFromCad?: boolean;
}

export interface DuctSegmentCurve {
  segmentIndex: number;
  kind: 'ELBOW_ARC' | 'REDUCER' | 'OFFSET';
  apex?: NormalizedPoint;
  endWidthMm?: number;
  endHeightMm?: number;
  endDiameterMm?: number;
  reducerAlignment?: DuctReducerAlignment;
  eccentricSide?: DuctEccentricSide;
  offsetDepthMm?: number;
  offsetDirection?: DuctOffsetDirection;
  offsetElbowAngleDeg?: number;
  angleDeg?: number;
  throatRadiusMm?: number;
  arcRadiusMm?: number;
  heelRadiusMm?: number;
  arcLengthMm?: number;
  heelArcLengthMm?: number;
  radiusSource?: DuctElbowRadiusSource;
}

export type DuctSegmentEditSource = 'MANUAL' | 'AI' | 'CAD';

export interface DuctLeaderTagLink {
  tagAnchor: NormalizedPoint;
  ductAttachPoint: NormalizedPoint;
  leaderPolyline?: NormalizedPoint[];
  rawTagText?: string;
}

export interface DuctSegmentSpec {
  segmentIndex: number;
  name?: string;
  shape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  reducerAlignment?: DuctReducerAlignment;
  eccentricSide?: DuctEccentricSide;
  offsetDepthMm?: number;
  offsetDirection?: DuctOffsetDirection;
  offsetElbowAngleDeg?: number;
  cfm?: number;
  info?: string;
  source?: DuctSegmentEditSource;
  autoDetectedKind?: 'REDUCER' | 'OFFSET';
  manualStraightLock?: boolean;
  leaderLink?: DuctLeaderTagLink;
}

export interface DuctRunMetadata {
  mainLineName?: string;
  system: HvacSystemCategory;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  cfm?: number;
  connectorStyle?: 'TDC' | 'SLIP_DRIVE';
  turnVanes?: boolean;
  parentRunId?: string;
  branchVertexIndex?: number;
  branchLabel?: string;
  elbowRadiusMode?: DuctElbowRadiusRef;
  defaultElbowRadiusMm?: number;
  lineNumber?: number;
  optionGroup?: string;
  exportStatus?: 'PENDING' | 'EXPORTED';
  exportedAt?: number;
  notes?: string;
  tracedFromLineMode?: 'CENTERLINE' | 'OUTER_EDGE';
  tracedEdgeOffsetSign?: 1 | -1;
  tracedOuterPoints?: NormalizedPoint[];
  tracedOuterCurves?: DuctSegmentCurve[];
  events: DuctVertexEvent[];
  segmentCurves?: DuctSegmentCurve[];
  segments?: DuctSegmentSpec[];
  attachedSymbols?: DuctAttachedSymbol[];
}

export interface CurveMeasurementMeta {
  kind?: 'ARC' | 'CIRCLE' | 'ELLIPSE' | 'SPLINE' | 'POLYLINE';
  closed?: boolean;
  lengthIso?: number;
  radiusIso?: number;
  areaIso?: number;
  sweepDeg?: number;
  chordIso?: number;
  center?: NormalizedPoint;
  ductWidthMm?: number;
}

export type ClearanceLaserMode = 'AUTO_PAIR' | 'FOUR_WAY_CROSS' | 'PICK_SOURCE';

export type ClearanceAxisLock = 'AUTO' | 'H' | 'V';

export type ClearancePickAnchorMode = 'POINT' | 'EDGE';

export type ClearanceSurfaceKind =
  | 'DUCT_OUTER'
  | 'CAD_WALL'
  | 'CAD_OBJECT'
  | 'RASTER_EDGE'
  | 'MANUAL';

export type ClearanceAxisOrientation = 'H' | 'V' | 'PERP';

export type ClearanceStatus = 'PASS' | 'WARN' | 'CLASH' | 'UNRATED';

export type ClearanceRulePreset =
  | 'WALL_DUCT'
  | 'DUCT_DUCT'
  | 'ACCESS_SIDE'
  | 'VERTICAL_Z'
  | 'CUSTOM';

export interface ClearanceMeasurementMeta {
  mode: ClearanceLaserMode;
  sourceKind: ClearanceSurfaceKind;
  targetKind: ClearanceSurfaceKind;
  sourceLabel?: string;
  targetLabel?: string;
  orientation: ClearanceAxisOrientation;
  trueGapMm?: number;
  fromDuctRunId?: string;
  toDuctRunId?: string;
  rulePreset?: ClearanceRulePreset;
  minClearanceMm?: number;
  verticalGapMm?: number;
  slabElevationMm?: number;
  isVerticalClash?: boolean;
  fixNote?: string;
  isAutoAudit?: boolean;
}

export type AngleMeasureMode = 'THREE_PT' | 'TWO_LINES' | 'BASELINE_H' | 'BASELINE_V';

export type AngleMeasureSpanMode = 'INTERIOR' | 'REFLEX' | 'SUPPLEMENT';

export interface AngleMeasurementMeta {
  mode?: AngleMeasureMode;
  spanMode?: AngleMeasureSpanMode;
  precisionDecimals?: 1 | 2;
  showSlopePct?: boolean;
}

export interface CarriedHvacSpecSnapshot {
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  system: HvacSystemCategory;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  cfm?: number;
  lps?: number;
  tagId?: string;
  rawLabel: string;
}

export interface PendingGroupTransition {
  fromSpec: CarriedHvacSpecSnapshot;
  toSpec: CarriedHvacSpecSnapshot;
  isReducer: boolean;
  reducerAlignment: DuctReducerAlignment;
  isOffset: boolean;
  offsetDirection?: 'RISE' | 'DROP';
  offsetDepthMm?: number;
  alignmentReason:
    | 'TOP_FLUSH'
    | 'BOTTOM_FLUSH'
    | 'CENTER_ALIGNED'
    | 'NEAREST_OFFSET'
    | 'DEFAULT_MIDDLE';
}

export interface MeasurementGroupSession {
  groupId: string;
  groupName: string;
  seqCounter: number;
  carriedSpec?: CarriedHvacSpecSnapshot;
  pendingTransition?: PendingGroupTransition;
}

export interface MeasurementGroupMeta {
  groupId: string;
  groupName: string;
  seqIndex: number;
  partCode?: string;
  tagId?: string;
  isAutoNamed?: boolean;
  carriedSpec?: CarriedHvacSpecSnapshot;
  transitionFromSpec?: CarriedHvacSpecSnapshot;
  reducerAlignment?: DuctReducerAlignment;
  offsetDirection?: 'RISE' | 'DROP';
  offsetDepthMm?: number;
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
  cadLayerName?: string;
  cadLayerIndex?: number;
  curveMeta?: CurveMeasurementMeta;
  clearanceMeta?: ClearanceMeasurementMeta;
  angleMeta?: AngleMeasurementMeta;
  createdAt: number;
  ductMeta?: DuctRunMetadata;
  segmentCurves?: DuctSegmentCurve[];
  segmentSpecs?: DuctSegmentSpec[];
  groupMeta?: MeasurementGroupMeta;
}

export type SmacnaGaugeCode = '26 Ga' | '24 Ga' | '22 Ga' | '20 Ga' | '18 Ga' | '16 Ga';

export interface DuctGaugeGuidelineRule {
  id: string;
  /** Maximum duct dimension (longest side or diameter) in mm for this bracket (e.g. 500 for 0.50 m, 1250 for 1.25 m). */
  maxDimMm: number;
  gaugeLabel: SmacnaGaugeCode;
}

export interface DuctGaugeGuidelineConfig {
  rules: DuctGaugeGuidelineRule[];
  /** Gauge applied above the largest rule maxDimMm. */
  upperGaugeLabel: SmacnaGaugeCode;
}

export type MeasurementLabelSize = 'COMPACT' | 'NORMAL' | 'LARGE';

export interface UserPreferences {
  language: AppLanguage;
  defaultUnit: MeasurementUnit;
  snapEnabled?: boolean;
  orthoEnabled?: boolean;
  commonAngleSnapEnabled?: boolean;
  angleSnapThreshold45Deg?: number;
  angleSnapThreshold90Deg?: number;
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
  showMeasurementLabels?: boolean;
  measurementLabelSize?: MeasurementLabelSize;
  highlightLayerShapes?: boolean;
  geometrySnapEnabled?: boolean;
  ductSnapMode?: DuctSnapMode;
  ductDimensionUnit?: 'mm' | 'cm';
  clearanceLaserMode?: ClearanceLaserMode;
  clearancePickAnchorMode?: ClearancePickAnchorMode;
  clearanceEdgeSnap?: boolean;
  clearanceRulePreset?: ClearanceRulePreset;
  clearanceSlabElevationMm?: number;
  minClearanceMm?: number;
  clearanceWarnBufferPct?: number;
  ductInsulationEnabled?: boolean;
  ductInsulationThicknessMm?: number;
  ductGaugeGuideline?: DuctGaugeGuidelineConfig;
  ductSheetWidthM?: number;
  ductSheetLengthM?: number;
  angleMeasureMode?: AngleMeasureMode;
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
  layerIndex?: number;
}

export interface CadLayerInfo {
  index: number;
  name: string;
  color: string;
  defaultVisible: boolean;
  entityCount: number;
  lineCount?: number;
  polylineCount?: number;
  curveCount?: number;
}

export interface LayerVisibilityFilter {
  hiddenLayers?: ReadonlySet<number>;
  focusedLayers?: ReadonlySet<number>;
}

export type CadLayerFilterTab = 'ALL' | 'VISIBLE' | 'HIDDEN' | 'NON_EMPTY';

export interface CadLayoutMeta {
  index: number;
  name: string;
  blockName: string;
  isModelSpace: boolean;
  entityCount: number;
  viewportCount: number;
}

export interface CadStyleFontInfo {
  styleName: string;
  fontFile: string;
  bigFontFile?: string;
  widthFactor?: number;
  obliqueAngle?: number;
}

export interface CadGpuBlockTemplate {
  name: string;
  lineStartSeg: number;
  lineSegCount: number;
  fillStartTri: number;
  fillTriCount: number;
}

export interface CadGpuBlockInstances {
  templates: CadGpuBlockTemplate[];
  templateLineCoords: Float32Array;
  templateLineColors: Uint8Array;
  templateLineDashes?: Float32Array;
  templateFillCoords: Float32Array;
  templateFillColors: Uint8Array;
  /** Per-instance 2D affine matrix [a, b, c, d, tx, ty] mapping template-local coords into normalized [0..1] coords */
  instanceMatrices: Float32Array;
  /** Per-instance template index */
  instanceTemplateIdx: Uint16Array;
  /** Per-instance layer index */
  instanceLayerIdx: Uint16Array;
  /** Per-instance RGBA color override; alpha === 0 preserves template color */
  instanceColors: Uint8Array;
  instanceCount: number;
}

export type CadDiffViewMode = 'OVERLAY' | 'BASE' | 'REVISION';
export type CadDiffAlignment = 'WORLD' | 'BOUNDS';

export type CadDetectedShapeKind = 'POLYLINE' | 'POLYGON';

export type CadShapeSourceKind =
  | 'POLYLINE'
  | 'POLYGON'
  | 'CIRCLE'
  | 'ARC'
  | 'ELLIPSE'
  | 'SPLINE'
  | 'SEGMENT';

export interface CadDetectedShape {
  id: string;
  kind: CadDetectedShapeKind;
  sourceKind?: CadShapeSourceKind;
  points: NormalizedPoint[];
  closed: boolean;
  totalLengthNorm: number;
  layerIndex?: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CadPickableEntity {
  id?: string;
  kind?: string;
  sourceKind?: CadShapeSourceKind;
  points: NormalizedPoint[];
  closed: boolean;
  layerIndex?: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface ShapeEdgeBreakdown {
  index: number;
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  lengthPx: number;
  calibratedValue: number | null;
  lengthText: string;
  bearingDeg: number;
  turnAngleDeg?: number;
}

export interface CadTraceGap {
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  distanceNorm: number;
}

export interface CadTraceHypothesis {
  id: string;
  label: string;
  points: NormalizedPoint[];
  closed: boolean;
  bridgedGaps: CadTraceGap[];
  matchedSegmentsCount: number;
  layerIndex?: number;
  score: number;
}

export interface InspectedVectorTarget {
  id: string;
  title?: string;
  sourceKind: CadShapeSourceKind;
  closed: boolean;
  points: NormalizedPoint[];
  layerIndex?: number;
  aiReason?: string;
  aiConfidence?: number;
  bridgedGaps?: CadTraceGap[];
  isTraceResult?: boolean;
  matchedSegmentsCount?: number;
  traceVerifying?: boolean;
  traceVerified?: boolean;
}

export interface CadCurvePrimitive {
  kind: 'CIRCLE' | 'ARC';
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  startAngle: number;
  endAngle: number;
  layerIndex?: number;
}

export interface ShapeCurveMetrics {
  kind: 'CIRCLE' | 'ARC';
  center: NormalizedPoint;
  rimPoint: NormalizedPoint;
  oppositeRimPoint: NormalizedPoint;
  radiusText: string;
  diameterText: string;
  sweepAngleDeg?: number;
  exactArcLengthText?: string;
  exactAreaText?: string;
}

export interface ShapeBreakdownSummary {
  sourceKind: CadShapeSourceKind;
  closed: boolean;
  vertexCount: number;
  segmentCount: number;
  totalLengthPx: number;
  totalCalibratedLength: number | null;
  totalLengthText: string;
  areaText: string | null;
  perimeterText: string | null;
  bboxWidthText: string;
  bboxHeightText: string;
  layer?: CadLayerInfo;
  edges: ShapeEdgeBreakdown[];
  longestEdgeIndex: number;
  curveMetrics?: ShapeCurveMetrics;
}

export interface AiSelectLineCandidate {
  candidateId: string;
  kind: 'SHAPE' | 'SEGMENT';
  sourceKind: CadShapeSourceKind;
  points: NormalizedPoint[];
  closed: boolean;
  layerIndex?: number;
  layerName?: string;
  lengthNorm: number;
}

export interface AiSelectLineAlternative {
  candidateId: string;
  reason?: string;
  confidence?: number;
}

export interface AiSelectLineResult {
  matchedCandidateId: string;
  alternatives: AiSelectLineAlternative[];
  points: NormalizedPoint[];
  closed: boolean;
  sourceKind: CadShapeSourceKind;
  layerIndex?: number;
  confidence: number;
  reason: string;
  bridgedGaps?: CadTraceGap[];
  isTraceResult?: boolean;
  matchedSegmentsCount?: number;
  traceVerifying?: boolean;
  traceVerified?: boolean;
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

export interface CadTextAnnotation {
  text: string;
  x: number;
  y: number;
  layerIndex?: number;
  bounds?: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  };
  align?: 'left' | 'center' | 'right';
  heightNorm?: number;
  rotationRad?: number;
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
  cadFocusBounds?: NormalizedRect | null;
  pageTitle?: string;
  canvas: HTMLCanvasElement;
  isLightweightProxyCanvas?: boolean;
  dataUrl?: string;
  cadReady?: boolean;
  textHints: PdfDimensionTextHint[];
  cadTextAnnotations?: CadTextAnnotation[];
  vectorSegments: PdfVectorSegment[];
  vectorShapes?: CadDetectedShape[];
  layers?: CadLayerInfo[];
  layouts?: CadLayoutMeta[];
  cadStyles?: CadStyleFontInfo[];
  intersections: NormalizedPoint[];
  curvePrimitives?: CadCurvePrimitive[];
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
  | 'QUADRANT'
  | 'MIDPOINT'
  | 'CENTER'
  | 'TANGENT'
  | 'PERPENDICULAR'
  | 'EDGE'
  | 'CENTERLINE'
  | 'COMMON_ANGLE';

export interface SnapResult {
  point: NormalizedPoint;
  kind: SnapKind;
  snappedSegment?: PdfVectorSegment;
  centerlineResult?: DuctCenterlineSnapResult;
  stopBoundary?: DuctCorridorBoundary;
  snappedArcSamples?: NormalizedPoint[];
  snappedArcSweepDeg?: number;
  commonAngleDeg?: number;
  commonAngleIncrement?: '45' | '90';
  commonAngleAnchor?: NormalizedPoint;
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

export type HvacSystemCategory =
  | 'SUPPLY'
  | 'RETURN'
  | 'EXHAUST'
  | 'FRESH'
  | 'FLEX'
  | 'MAIN_DUCT'
  | 'OTHER';

export type DuctWallMode = 'AUTO' | 'CENTERLINE' | 'RAW';

export interface DuctLayerOrderRow {
  layerIndex: number;
  layerName: string;
  color: string;
  system: HvacSystemCategory;
  segmentCount: number;
  shapeCount: number;
  isDoubleWallDetected: boolean;
  wallDivisor: 1 | 2;
  rawNormIso: number;
  netValue: number;
  buyValue: number;
  stickCount: number;
  giantRunCount: number;
}

export interface DuctBuySummary {
  rows: DuctLayerOrderRow[];
  totalNetValue: number;
  totalBuyValue: number;
  totalStickCount: number;
  totalGiantRunCount: number;
  calibrated: boolean;
  unitShort: string;
  stickLengthInUnit: number;
  wastePercent: number;
}

export interface GiantDuctTraceResult {
  points: NormalizedPoint[];
  segmentCount: number;
  bridgedGaps: number;
  layerIndex: number | undefined;
  normLengthIso: number;
  isDoubleWallHint: boolean;
  segmentCurves?: DuctSegmentCurve[];
  events?: DuctVertexEvent[];
  widthNormIso?: number;
  detectedShape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  shapeSource?: SmartDuctShapeSource;
  reducersCount?: number;
  branchTeesCount?: number;
}

export interface FastRecognizedLineResult {
  points: NormalizedPoint[];
  p1: NormalizedPoint;
  p2: NormalizedPoint;
  segmentCount: number;
  bridgedGaps: number;
  layerIndex: number | undefined;
  isCollinearChain: boolean;
  normLengthIso: number;
  isDoubleWallHint?: boolean;
}

export type DuctCorridorBoundaryKind =
  | 'END_CAP'
  | 'DAMPER_OR_SEAM'
  | 'OFFSET_STEP'
  | 'REDUCER_NECK'
  | 'CROSS_WALL';

export interface DuctCorridorBoundary {
  kind: DuctCorridorBoundaryKind;
  /** Exact intersection of the duct centerline and the transverse/horizontal stop line */
  stopPoint: NormalizedPoint;
  /** The transverse crossing line segment for canvas highlight */
  lineSegment: [NormalizedPoint, NormalizedPoint];
  /** Longitudinal position along the corridor axis in isotropic units */
  alongIso: number;
  /** Fraction of corridor width W0 spanned by the crossing line (0..1+) */
  spanRatio: number;
  /** Lateral shift in isotropic units if an offset corridor continues past this boundary */
  offsetShiftIso?: number;
  /** Shifted continuation centerline when an offset step exists past the boundary */
  offsetNextCenterline?: [NormalizedPoint, NormalizedPoint];
  /** Shifted corridor width when a reducer/transition exists past the boundary */
  nextWidthNormIso?: number;
}

export interface DuctCenterlineSnapResult {
  centerline: [NormalizedPoint, NormalizedPoint];
  polylinePoints: NormalizedPoint[];
  snappedPoint: NormalizedPoint;
  widthNormIso: number;
  source: 'VECTOR_CENTERLINE' | 'EDGE_CONTRAST';
  confidence: number;
  edgeContrastScore: number;
  layerIndex?: number;
  segmentCount: number;
  wall1?: [NormalizedPoint, NormalizedPoint];
  wall2?: [NormalizedPoint, NormalizedPoint];
  startBoundary?: DuctCorridorBoundary;
  endBoundary?: DuctCorridorBoundary;
  stopClipped?: boolean;
}

export interface DuctSmartCursorGuide {
  /** Final cursor-snapped point (locks to stop line intersection when close, otherwise corridor centerline) */
  snappedPoint: NormalizedPoint;
  snapMode: 'STOP_LINE' | 'OFFSET_TARGET' | 'CENTERLINE';
  /** Trimmed centerline of the corridor under the cursor */
  corridorCenterline: [NormalizedPoint, NormalizedPoint];
  wall1?: [NormalizedPoint, NormalizedPoint];
  wall2?: [NormalizedPoint, NormalizedPoint];
  widthNormIso: number;
  layerIndex?: number;
  /** Next boundary stop line ahead of last placed anchor (or toward cursor) */
  upcomingStop: DuctCorridorBoundary | null;
  /** Start boundary behind cursor (for 1-click full bounded corridor capture when draft is empty) */
  startBoundary: DuctCorridorBoundary | null;
  /** Optional 2-point offset jog continuation when an offset transition sits right past the stop line */
  offsetJogPreview?: {
    stopPoint: NormalizedPoint;
    jogPoint: NormalizedPoint;
    nextPoint: NormalizedPoint;
    shiftIso: number;
    shiftMm?: number;
  };
}

export interface AiDuctTakeoffRun {
  id: string;
  label: string;
  system: HvacSystemCategory;
  ductShape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  sizeLabel: string;
  points: NormalizedPoint[];
  fittingsCount: number;
  confidence: number;
}

export interface AiDuctTakeoffResponse {
  summary: string;
  runs: AiDuctTakeoffRun[];
}

export type DuctFittingKind =
  | 'ELBOW_90'
  | 'ELBOW_60'
  | 'ELBOW_45'
  | 'ELBOW_30'
  | 'TEE'
  | 'REDUCER'
  | 'END_CAP'
  | 'DAMPER'
  | 'FLEX_CONN'
  | 'DIFFUSER'
  | 'VAV_EQUIPMENT'
  | 'CUSTOM_SYMBOL';

export interface DetectedDuctFitting {
  id: string;
  kind: DuctFittingKind;
  label: string;
  system: HvacSystemCategory;
  layerIndex?: number;
  layerName?: string;
  center: NormalizedPoint;
  radiusNorm: number;
  sizeTag?: string;
  angleDeg?: number;
  source: 'CAD_BLOCK' | 'GEOMETRY_TOPOLOGY' | 'TEXT_TAG' | 'SYMBOL_MATCH' | 'AI_VISION';
  confidence: number;
  boundsNorm?: NormalizedRect;
}

export interface DuctFittingGroupRow {
  key: string;
  kind: DuctFittingKind;
  label: string;
  system: HvacSystemCategory;
  count: number;
  sizeBreakdown: string;
  items: DetectedDuctFitting[];
}

export interface DuctFittingScheduleSummary {
  fittings: DetectedDuctFitting[];
  groups: DuctFittingGroupRow[];
  totalCount: number;
}

export interface DuctSizeBreakdownRow {
  sizeKey: string;
  shape: 'RECTANGULAR' | 'ROUND';
  widthMm: number;
  heightMm?: number;
  system: HvacSystemCategory;
  netLengthInUnit: number;
  buyLengthInUnit: number;
  surfaceAreaSqM: number;
  gaugeLabel: string;
  stickCount: number;
  fittingsCount: number;
  segmentCount: number;
  layerIndices: number[];
}

export interface DuctSizeScheduleSummary {
  rows: DuctSizeBreakdownRow[];
  totalSurfaceAreaSqM: number;
  totalNetInUnit: number;
  totalBuyInUnit: number;
  totalStickCount: number;
  unitShort: string;
  calibrated: boolean;
}

export interface SymbolMatchCandidate {
  center: NormalizedPoint;
  layerIndex?: number;
  score: number;
  boundsNorm: NormalizedRect;
}

export interface SymbolMatchResult {
  signatureLabel: string;
  seedPoint: NormalizedPoint;
  layerIndex?: number;
  radiusNorm: number;
  source: 'CAD_BLOCK' | 'VECTOR_SIGNATURE';
  matches: SymbolMatchCandidate[];
}

export type AiRecognizedShapeCategory =
  | 'DUCT'
  | 'WALL'
  | 'ROOM'
  | 'PIPE'
  | 'EQUIPMENT'
  | 'OTHER';

export interface AiRecognizedShapeItem {
  id: string;
  label: string;
  category: AiRecognizedShapeCategory;
  kind: 'POLYLINE' | 'POLYGON' | 'SEGMENT' | 'CIRCLE' | 'CENTERLINE';
  points: NormalizedPoint[];
  closed: boolean;
  snappedToCad: boolean;
  layerIndex?: number;
  confidence: number;
}

export interface AiRecognizedFittingItem {
  kind: DuctFittingKind;
  label: string;
  center: NormalizedPoint;
  sizeTag?: string;
  confidence: number;
}

export interface AiRecognizedShapesResponse {
  summary: string;
  shapes: AiRecognizedShapeItem[];
  fittings: AiRecognizedFittingItem[];
}

export interface DuctLayerSizeGroupRow {
  key: string;
  layerIndex?: number;
  layerName: string;
  system: HvacSystemCategory;
  sizeTag: string;
  shape: 'RECTANGULAR' | 'ROUND';
  widthMm: number;
  heightMm?: number;
  runCount: number;
  netLengthInUnit: number;
  buyLengthInUnit: number;
  surfaceAreaSqM: number;
  gaugeLabel: string;
  stickCount: number;
}

export interface DuctBoxScanResult {
  runs: MeasurementItem[];
  layerSizeGroups: DuctLayerSizeGroupRow[];
  rawVectorCount: number;
  pairedDoubleWallCount: number;
  bridgedGapCount: number;
  matchedSizeCount: number;
  totalNetLengthInUnit: number;
  totalBuyLengthInUnit: number;
  totalSurfaceAreaSqM: number;
  unitShort: string;
}

export type DuctVelocityStatus = 'OK' | 'HIGH_VEL' | 'LOW_VEL' | 'UNRATED';

export interface DuctSectionSizingSegment {
  segmentIndex: number;
  name?: string;
  info?: string;
  source?: DuctSegmentEditSource;
  hasOverride?: boolean;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  sizeText: string;
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  startShape?: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  startWidthMm?: number;
  startHeightMm?: number;
  startDiameterMm?: number;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  bopMm?: number;
  clMm?: number;
  topMm?: number;
  isReducer?: boolean;
  reducerAlignment?: DuctReducerAlignment;
  eccentricSide?: DuctEccentricSide;
  isOffset?: boolean;
  offsetDepthMm?: number;
  offsetDirection?: DuctOffsetDirection;
  offsetElbowAngleDeg?: number;
  offsetSlantLengthMeters?: number;
  riserDeltaMm: number;
  riserDirection?: 'RISE' | 'DROP';
  riserLengthMeters: number;
  riserElbowsAdded: number;
  horizontalLengthMeters: number;
  totalLengthMeters: number;
  surfaceAreaSqM: number;
  gaugeLabel: string;
  cfm?: number;
  velocityMs?: number;
  velocityFpm?: number;
  frictionPaPerM?: number;
  velocityStatus: DuctVelocityStatus;
}

export interface DuctSectionSizingSummary {
  sections: DuctSectionSizingSegment[];
  horizontalLengthMeters: number;
  riserLengthMeters: number;
  totalLengthMeters: number;
  riserElbowsCount: number;
  totalSurfaceAreaSqM: number;
  maxVelocityMs: number;
  maxFrictionPaPerM: number;
  hasSizeChanges: boolean;
  hasElevationChanges: boolean;
}

export interface DuctBranchTreeNode {
  runId: string;
  label: string;
  branchCode: string;
  system: HvacSystemCategory;
  sizeText: string;
  elevationMm?: number;
  parentRunId?: string;
  branchVertexIndex?: number;
  riserFromParentMm: number;
  ownCfm: number;
  rolledUpCfm: number;
  netLengthMeters: number;
  surfaceAreaSqM: number;
  velocityMs?: number;
  velocityStatus: DuctVelocityStatus;
  children: DuctBranchTreeNode[];
}

export type DuctConnectorStyle = 'TDC' | 'SLIP_DRIVE';

export interface DuctFabricationStraightSpec {
  key: string;
  system: HvacSystemCategory;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  sizeText: string;
  gaugeLabel: string;
  totalMeters: number;
  fullJointsCount: number;
  standardJointMm: number;
  cutRemnantsMm: number[];
  tdcFlangeFramesCount: number;
  tdcCornersCount: number;
  slipDriveCleatsCount: number;
}

export interface DuctFabricationFittingSpec {
  key: string;
  kind: string;
  label: string;
  system: HvacSystemCategory;
  sizeDetail: string;
  count: number;
  turningVaneBladesCount: number;
  notes?: string;
}

export interface DuctFabricationSummary {
  standardJointMm: number;
  connectorStyle: DuctConnectorStyle;
  straightSpecs: DuctFabricationStraightSpec[];
  fittingSpecs: DuctFabricationFittingSpec[];
  totals: {
    straightLengthMeters: number;
    fullJointsCount: number;
    cutPiecesCount: number;
    tdcFlangeFramesCount: number;
    tdcCornersCount: number;
    tdcCleatsCount: number;
    slipDriveCleatsCount: number;
    turningVaneBladesCount: number;
    gasketMeters: number;
    sealantTubes: number;
    totalFittingsCount: number;
  };
}

export interface DuctZoneNetworkRun {
  localId: string;
  parentLocalId?: string;
  branchVertexIndex?: number;
  system: HvacSystemCategory;
  shape: 'RECTANGULAR' | 'ROUND';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  cfm?: number;
  points: NormalizedPoint[];
  segmentCurves: DuctSegmentCurve[];
  events: DuctVertexEvent[];
  segmentCount: number;
  layerIndex?: number;
}

export interface DuctZoneNetworkResult {
  runs: DuctZoneNetworkRun[];
  trunksCount: number;
  branchesCount: number;
  teesLinkedCount: number;
  arcsDetectedCount: number;
  sizeTagsMatchedCount: number;
  cfmTagsMatchedCount: number;
  totalNormLengthIso: number;
}

export interface DuctLineInfoSnapshot {
  sourceKind: 'CORRIDOR' | 'GIANT_RUN' | 'CAD_ARC' | 'ACTIVE_RUN';
  layerIndex?: number;
  layerName?: string;
  system: HvacSystemCategory;
  systemInferredFromCad: boolean;
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  sizeLabel: string;
  sizeSource: 'CAD_TAG' | 'WALL_WIDTH' | 'MANUAL' | 'NONE';
  matchedSizeTag?: string;
  elevationMm?: number;
  elevationRef?: DuctElevationRef;
  matchedElevationPrefix?: string;
  matchedElevationTag?: string;
  cfm?: number;
  lps?: number;
  matchedCfmTag?: string;
  mainLineName?: string;
  velocityMs?: number;
  velocityFpm?: number;
  frictionPaPerM?: number;
  velocityStatus?: DuctVelocityStatus;
  equivalentRoundMm?: number;
  aspectRatio?: number;
  aspectRatioWarning?: boolean;
  gaugeLabel: string;
  corridorLengthMeters: number;
  corridorLengthDisplayText: string;
  totalRunLengthMeters: number;
  totalRunLengthDisplayText: string;
  corridorGiAreaSqM: number;
  giAreaSqM: number;
  corridorInsulationAreaSqM?: number;
  insulationAreaSqM?: number;
  insulationThicknessMm?: number;
  estimatedWeightKg?: number;
  estimatedSheetsCount?: number;
  wallWidthMm?: number;
  stopKind?: DuctCorridorBoundaryKind;
  stopLabel?: string;
  offsetShiftMm?: number;
  reducerNextSizeLabel?: string;
  arcElbow?: {
    sweepDeg: number;
    radiusMm?: number;
    heelRadiusMm?: number;
    arcLengthMm?: number;
    heelArcLengthMm?: number;
  };
  detectedFittingsSummary?: string;
  shapeSource?: SmartDuctShapeSource;
  shapeConfidence?: number;
  nearbySymbolSummary?: string;
  nearbyDiffusersCount?: number;
  nearbyDampersCount?: number;
  nearbyVavCount?: number;
  nearbyTeesCount?: number;
  snappedPoint: NormalizedPoint;
  corridorSegment?: [NormalizedPoint, NormalizedPoint];
  leaderTagLink?: DuctLeaderTagLink;
}

export interface SmartDetectedDuctLine {
  id: string;
  points: NormalizedPoint[];
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  shapeSource: SmartDuctShapeSource;
  shapeConfidence: number;
  system: HvacSystemCategory;
  layerIndex?: number;
  layerName?: string;
  widthNormIso?: number;
  sizeLabel?: string;
  widthMm?: number;
  heightMm?: number;
  diameterMm?: number;
  cfm?: number;
  elevationMm?: number;
  isDoubleWall: boolean;
  elbowsCount: number;
  reducersCount: number;
  teesCount: number;
  segmentCurves?: DuctSegmentCurve[];
  events?: DuctVertexEvent[];
  source: 'CAD_VECTOR' | 'AI_VISION';
}

export interface SmartDetectedHvacSymbol {
  id: string;
  category: SmartDuctSymbolCategory;
  shortCode: 'DIFF' | 'VAV' | 'FCU' | 'DMP' | 'RED' | 'TEE';
  label: string;
  sizeTag?: string;
  cfm?: number;
  elevationMm?: number;
  system: HvacSystemCategory;
  layerIndex?: number;
  layerName?: string;
  center: NormalizedPoint;
  radiusNorm: number;
  boundsNorm?: NormalizedRect;
  source: 'CAD_BLOCK' | 'GEOMETRY_TOPOLOGY' | 'TEXT_TAG' | 'AI_VISION';
  confidence: number;
}

export interface SmartViewportDuctScan {
  ductLines: SmartDetectedDuctLine[];
  symbols: SmartDetectedHvacSymbol[];
  shapeCounts: {
    RECTANGULAR: number;
    ROUND: number;
    FLEX: number;
  };
  symbolCounts: Record<SmartDuctSymbolCategory, number>;
  scanMs: number;
}

export interface SmartDuctAiAssistLine {
  shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
  system: HvacSystemCategory;
  sizeTag?: string;
  cfm?: number;
  elevationMm?: number;
  points: NormalizedPoint[];
  confidence: number;
}

export interface SmartDuctAiAssistSymbol {
  category: SmartDuctSymbolCategory;
  label: string;
  sizeTag?: string;
  cfm?: number;
  center: NormalizedPoint;
  confidence: number;
}

export interface SmartDuctAiAssistResponse {
  summary: string;
  ductLines: SmartDuctAiAssistLine[];
  symbols: SmartDuctAiAssistSymbol[];
}

