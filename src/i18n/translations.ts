import { AppLanguage, EngineLoadStage, MeasurementUnit } from '../types/scalemeter';

export interface TranslationDict {
  appName: string;
  projectsTitle: string;
  projectsSubtitle: string;
  searchPlaceholder: string;
  filterAll: string;
  filterPdf: string;
  filterDwg: string;
  filterImages: string;
  importPlan: string;
  importPdf: string;
  importDwg: string;
  importImage: string;
  dropOverlayTitle: string;
  dropOverlaySubtitle: string;
  trySample: string;
  sampleProjectTitle: string;
  defaultUnitLabel: string;
  pagesLabel: (count: number) => string;
  measurementsCountLabel: (count: number) => string;
  calibratedStatus: string;
  uncalibratedStatus: string;
  renameAction: string;
  deleteAction: string;
  openAction: string;
  emptyTitle: string;
  emptyStep1: string;
  emptyStep2: string;
  noSearchResults: string;
  confirmDeleteTitle: string;
  confirmDeleteBody: (title: string) => string;
  renameModalTitle: string;
  projectNameLabel: string;
  save: string;
  cancel: string;
  backToProjects: string;
  uncalibratedBanner: string;
  scaleReadout: (unit: string, pxPerUnit: string) => string;
  pageCounter: (current: number, total: number) => string;
  copyScaleToAll: string;
  copiedScaleNotice: string;
  undo: string;
  redo: string;
  exportBtn: string;
  fitView: string;
  focusDrawing: string;
  fullView: string;
  zoomLabel: string;
  toolPan: string;
  toolScale: string;
  toolDistance: string;
  toolAngle: string;
  toolArea: string;
  toolNote: string;
  toolDuct: string;
  toolClearance: string;
  hintPan: string;
  hintScale: string;
  hintScaleAdjust: string;
  hintDistance: string;
  hintDistanceChain: string;
  hintAngle: (step: number) => string;
  hintArea: (count: number) => string;
  hintNote: string;
  finishArea: string;
  finishChain: string;
  cancelDrawing: string;
  calibrationTitle: string;
  calibrationSubtitle: string;
  realLengthLabel: string;
  referenceUnitLabel: string;
  pixelSpanLabel: string;
  resultingRatioLabel: string;
  applyToAllPdfPages: string;
  applyCalibration: string;
  invalidLengthError: string;
  editCalibration: string;
  clearCalibration: string;
  cancelScale: string;
  clearScaleCurrentPage: string;
  clearScaleAllPages: string;
  clearedScaleNotice: string;
  scaleInspectorTitle: string;
  clearPageMeasurements: string;
  clearedMeasurementsNotice: string;
  contextCancelDraw: string;
  contextUndoPoint: string;
  contextDeleteLine: string;
  contextEditScale: string;
  contextCancelScale: string;
  commandsBtn: string;
  commandsTitle: string;
  cmdCancelScaleTitle: string;
  cmdCancelScaleDesc: string;
  cmdDeleteLineTitle: string;
  cmdDeleteLineDesc: string;
  cmdCancelDrawTitle: string;
  cmdCancelDrawDesc: string;
  cmdUndoTitle: string;
  cmdUndoDesc: string;
  inspectorTitle: string;
  labelInputTitle: string;
  labelPlaceholder: string;
  distanceLabel: string;
  angleLabel: string;
  areaLabel: string;
  perimeterLabel: string;
  noteLabel: string;
  notePlaceholder: string;
  deleteMeasurement: string;
  exportTitle: string;
  exportSubtitle: string;
  exportFormat: string;
  formatPdf: string;
  formatPng: string;
  exportScope: string;
  scopeCurrentPage: string;
  scopeAllPages: string;
  includeScaleBar: string;
  includeNotes: string;
  downloadExport: string;
  shareExport: string;
  exportingProgress: string;
  loadingFile: string;
  loadingCadFile: string;
  importingBlueprint: string;
  engineProgressTitle: string;
  enginePdfIndexing: (percent: number) => string;
  engineStages: Record<EngineLoadStage, string>;
  engineMetricFile: (mb: string) => string;
  engineMetricEntities: (done: string, total?: string) => string;
  engineMetricVectors: (count: string) => string;
  engineMetricGpuVerts: (count: string) => string;
  engineMetricSnaps: (count: string) => string;
  engineMetricPages: (count: number) => string;
  mobilePickerTip: string;
  importErrorTitle: string;
  importErrorBody: string;
  languageToggleLabel: string;
  snapLabel: string;
  orthoLabel: string;
  chainLabel: string;
  segmentEdgesLabel: string;
  quantitiesBtn: string;
  aiScanBtn: string;
  aiScanning: string;
  aiPanelTitle: string;
  localPdfRecognitionTitle: string;
  localPdfNoResults: string;
  aiVisionSectionTitle: string;
  aiSuggestedScales: string;
  aiDetectedDimensions: string;
  aiApplyScale: string;
  aiAddMeasurement: string;
  aiAddAllDimensions: string;
  aiNoResults: string;
  aiErrorPrefix: string;
  aiAppliedNotice: string;
  quickScaleTitle: string;
  quickScaleDragTip: string;
  quickScalePdfMatch: string;
  quickScaleLastUsed: string;
  quickScaleCustom: string;
  quantitiesTitle: string;
  quantitiesEmpty: string;
  quantitiesScopePage: string;
  quantitiesScopeAll: string;
  quantitiesColType: string;
  quantitiesColLabel: string;
  quantitiesColPrimary: string;
  quantitiesColSecondary: string;
  quantitiesTotalLength: string;
  quantitiesTotalArea: string;
  quantitiesExportCsv: string;
  snapCornerTag: string;
  snapEdgeTag: string;
  snapVertexTag: string;
  snapMidpointTag: string;
  snapIntersectionTag: string;
  snapPerpTag: string;
  snapCenterTag: string;
  snapQuadrantTag: string;
  snapTangentTag: string;
  snapCenterlineTag: string;
  snapCommonAngleTag: string;
  snapGeometryLabel: string;
  commonAngleSnapLabel: string;
  commonAngleSnapTitle: string;
  angleSnapThreshold90Label: string;
  angleSnapThreshold45Label: string;
  angleSnapOffLabel: string;
  hoverMeasureLabel: string;
  lineStyleLabel: string;
  lineColorLabel: string;
  lineWidthLabel: string;
  widthThin: string;
  widthStandard: string;
  widthBold: string;
  autoScaleDetected: (ratioLabel: string) => string;
  cadScaleDetected: (label: string) => string;
  applyAutoScaleBtn: string;
  pdfRatioPlaceholder: string;
  appliedRatioNotice: (ratioLabel: string) => string;
  cadScaleAppliedNotice: (label: string) => string;
  hoverTapToMeasure: string;
  hoverTapToSetScale: string;
  inlineScaleApply: string;
  inlineScalePlaceholder: string;
  plusAddStart: string;
  plusAddEnd: string;
  plusSetScaleStart: string;
  plusSetScaleEnd: string;
  plusAddVertex: string;
  plusPlaceNote: string;
  plusCaptureLine: string;
  plusCaptureDuct: string;
  finishDuctRun: string;
  quickUndoBtn: string;
  quickDeleteBtn: string;
  crosshairReadyLabel: string;
  moreActions: string;
  assistsLabel: string;
  zoomInLabel: string;
  zoomOutLabel: string;
  hintMobilePan: string;
  hintMobileCrosshair: string;
  hintMobileScale: string;
  pagesNavigatorTitle: string;
  jumpToPagePlaceholder: string;
  goToPage: string;
  searchFloorsPlaceholder: string;
  pageOutlineLabel: string;
  minimapLabel: string;
  zoomPresetsTitle: string;
  displaySettingsTitle: string;
  sheetThemeLabel: string;
  themeLightPaper: string;
  themeDarkBlueprint: string;
  cadCrispnessLabel: string;
  crispStandard: string;
  crispMedium: string;
  crispBold: string;
  layersBtn: string;
  layersTitle: string;
  layersSearchPlaceholder: string;
  layersShowAll: string;
  layersHideAll: string;
  layersIsolate: string;
  layersIsolated: string;
  layersEmpty: string;
  layersVisibleCount: (visible: number, total: number) => string;
  plusCapturePolyline: string;
  plusCapturePolygon: string;
  polylineTag: string;
  polygonTag: string;
  perimeterShort: string;
  hoverTapToMeasurePolyline: string;
  hoverTapToMeasurePolygon: string;
  polylineCapturedNotice: string;
  polygonCapturedNotice: string;
  layersFilterAll: string;
  layersFilterVisible: string;
  layersFilterHidden: string;
  layersFilterNonEmpty: string;
  pickLayerFromCanvas: string;
  pickLayerActiveHint: string;
  markDuctLayerBtn: string;
  markDuctLayerActiveHint: string;
  layerMarkedDuctNotice: (name: string) => string;
  layerRoleLabel: string;
  layerRoles: Record<'DUCT' | 'FLEX' | 'DIFFUSER' | 'IGNORE', string>;
  layerPickedNotice: (name: string) => string;
  layerNotFoundAtTap: string;
  layerTagLabel: string;
  layerTakeoffAllBtn: string;
  layerTakeoffLayerTitle: (layerName: string, count: number) => string;
  layerTakeoffNotice: (count: number, layerName: string) => string;
  layerTakeoffEmptyNotice: string;
  layerShapesBadge: (count: number) => string;
  allLabelsBtn: string;
  measurementLabelSizeLabel: string;
  labelSizeNames: Record<'COMPACT' | 'NORMAL' | 'LARGE', string>;
  labelSizeShortTags: Record<'COMPACT' | 'NORMAL' | 'LARGE', string>;
  highlightLayerBtn: string;
  isolatedHudExit: string;
  measurementsHudCount: (count: number) => string;
  shapeInfoBtn: string;
  shapeInfoTitle: string;
  shapeKinds: Record<'POLYLINE' | 'POLYGON' | 'CIRCLE' | 'ARC' | 'ELLIPSE' | 'SPLINE' | 'SEGMENT', string>;
  shapeVerticesLabel: string;
  shapeSegmentsLabel: string;
  shapeBoundsLabel: string;
  shapeLayerLabel: string;
  shapeEdgesTitle: string;
  shapeEdgeCol: string;
  shapeLengthCol: string;
  shapeAngleCol: string;
  shapeActionDistance: string;
  shapeActionArea: string;
  shapeActionScale: string;
  shapeActionRadius: string;
  shapeActionDiameter: string;
  shapeRadiusLabel: string;
  shapeDiameterLabel: string;
  shapeSweepAngleLabel: string;
  shapeIsolateLayer: string;
  shapeHideLayer: string;
  shapeShowLayer: string;
  aiSelectLineBtn: string;
  aiSelectLineTitle: string;
  aiSelectPromptPlaceholder: string;
  aiSelectTapAreaBtn: string;
  aiSelectTapAreaHint: string;
  aiSelectRunBtn: string;
  aiSelectNextAltBtn: string;
  aiSelectConfidence: (pct: number) => string;
  aiSelectNoMatch: string;
  aiTracePathBtn: string;
  aiTracePathHint: string;
  aiTraceVerifying: string;
  aiTraceVerified: string;
  aiTraceLocalOnly: string;
  shapeBridgedGaps: (count: number) => string;
  shapeToggleCloseLoop: string;
  shapeToggleOpenPath: string;
  engineCadIndexing: (percent: number) => string;
  formatSvg: string;
  formatSvgDesc: string;
  formatHtml: string;
  formatHtmlDesc: string;
  shxFontsTitle: string;
  shxUploadBtn: string;
  shxMissingHint: string;
  shxLoadedLabel: string;
  shxDeleteFont: string;
  shxUploadSuccess: (name: string) => string;
  shxUploadError: string;
  layoutsTabHint: string;
  compareRevisionBtn: string;
  diffOverlayMode: string;
  diffBaseMode: string;
  diffRevMode: string;
  diffAddedLabel: (count: number) => string;
  diffRemovedLabel: (count: number) => string;
  diffUnchangedLabel: (count: number) => string;
  diffAlignWorld: string;
  diffAlignBounds: string;
  diffCloseBtn: string;
  diffLoading: string;
  diffError: string;
  ductOrderBtn: string;
  ductOrderTitle: string;
  ductOrderSubtitle: string;
  ductSystems: Record<'SUPPLY' | 'RETURN' | 'EXHAUST' | 'FRESH' | 'FLEX' | 'MAIN_DUCT' | 'OTHER', string>;
  ductWallModeLabel: string;
  ductWallModeAuto: string;
  ductWallModeCenterline: string;
  ductWallModeRaw: string;
  ductWasteLabel: string;
  ductStickLenLabel: string;
  ductNetLengthLabel: string;
  ductBuyLengthLabel: string;
  ductSticksCountLabel: string;
  ductIncludeAllLayers: string;
  ductDuctLayersOnly: string;
  ductCaptureRunsBtn: string;
  ductExportCsvBtn: string;
  ductDoubleWallTag: string;
  ductSingleLineTag: string;
  ductGiantCapturedNotice: (count: number, label: string) => string;
  ductRunsAddedNotice: (count: number) => string;
  ductEmptyLayers: string;
  ductScaleBannerTitle: string;
  ductScaleBannerBody: string;
  ductSelectAllBtn: string;
  ductSelectNoneBtn: string;
  hintDuctRun: string;
  hintMobileDuctRun: string;
  hoverTapToMeasureDuct: string;
  ductSegmentsLabel: (count: number) => string;
  recognizedLineTag: string;
  lineCapturedNotice: (segs: number, label: string) => string;
  scaleLineAppliedNotice: (label: string) => string;
  hoverTapToSetLineScale: string;
  hoverTapToMeasureChain: string;
  toastAllOnLayerBtn: string;
  ductWidthShort: string;
  hoverTapToMeasureCenterline: string;
  ductCenterlineCapturedNotice: (label: string, widthText?: string) => string;
  snapGeometryEdgeSource: string;
  snapGeometryVecSource: string;
  aiSnapDuctsBtn: string;
  aiSnapDuctsScanning: string;
  aiDuctRunsAddedNotice: (count: number) => string;
  aiDuctNoResults: string;
  hintGeometrySnap: string;
  ductTabLayers: string;
  ductTabSizes: string;
  ductTabFittings: string;
  ductSystemAll: string;
  ductIsolateSystemBtn: string;
  ductShowAllSystemsBtn: string;
  ductTotalSheetAreaLabel: string;
  ductGaugeShort: string;
  ductSizeCalibrateHint: string;
  ductNoSizesNotice: string;
  ductTotalFittingsLabel: string;
  ductNoFittingsNotice: string;
  ductCountSimilarBtn: string;
  ductCountSimilarActive: string;
  ductSymbolMatchPrompt: string;
  ductSymbolMatchFoundNotice: (count: number, label: string) => string;
  ductSymbolMatchNoneNotice: string;
  ductHighlightOnCanvasBtn: string;
  ductExportBomCsvBtn: string;
  fittingKinds: Record<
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
    | 'CUSTOM_SYMBOL',
    string
  >;
  colorNames: Record<string, string>;
  units: Record<MeasurementUnit, { short: string; name: string }>;
  areaUnits: Record<MeasurementUnit, string>;
  typeNames: {
    DISTANCE: string;
    ANGLE: string;
    AREA: string;
    CURVE: string;
    NOTE: string;
    CLEARANCE: string;
  };
  sampleNotes: {
    livingRoom: string;
    referenceWall: string;
    detailBracket: string;
  };
  aiScanViewBtn: string;
  aiScanViewRunning: string;
  aiScanViewMatches: (count: number) => string;
  aiAddAllShapesBtn: string;
  aiScanFittingsBtn: string;
  aiScanFittingsRunning: string;
  aiFittingsFoundNotice: (count: number) => string;
  ductSmartModeP2P: string;
  ductSmartModeAuto: string;
  ductLengthAutoLabel: string;
  ductWidthMmLabel: string;
  ductHeightMmLabel: string;
  ductDiameterMmLabel: string;
  ductElevationMmLabel: string;
  ductShapeRect: string;
  ductShapeRound: string;
  ductShapeFlex: string;
  ductAreaSqmLabel: string;
  ductAiReadRunBtn: string;
  ductAiReadingRun: string;
  ductNotesPlaceholder: string;
  ductVertexEventsTitle: string;
  ductArcDetectedTag: string;
  ductMiterDetectedTag: string;
  ductBranchSizeLabel: string;
  ductAngleDegLabel: string;
  ductRadiusMmLabel: string;
  ductOffsetDepthMmLabel: string;
  ductVertexNotePlaceholder: string;
  ductVertexTypes: Record<
    | 'NONE'
    | 'ELBOW_ARC'
    | 'ELBOW_90'
    | 'ELBOW_60'
    | 'ELBOW_45'
    | 'ELBOW_30'
    | 'OFFSET'
    | 'TEE_CONNECTION'
    | 'REDUCER'
    | 'DAMPER'
    | 'DIFFUSER'
    | 'VAV_EQUIPMENT'
    | 'END_CAP',
    string
  >;
  ductEditDetailsBtn: string;
  ductUpdateRunBtn: string;
  ductSavedNotice: (label: string) => string;
  ductTabOrder: string;
  ductLayerSearchPlaceholder: string;
  ductDrawnRunsTitle: string;
  ductNoDrawnRunsNotice: string;
  ductIncludeCadLabel: string;
  ductIncludeDrawnLabel: string;
  ductGiSheetsTitle: string;
  ductSheetCountUnit: string;
  ductEstWeightLabel: string;
  ductTotalSheetsLabel: string;
  ductConsumablesTitle: string;
  ductToggleInsulation: string;
  ductToggleHangers: string;
  ductHangerSpacingLabel: string;
  ductHangerSetsLabel: string;
  ductThreadedRodLabel: string;
  ductFlangeCornersLabel: string;
  ductSealantTubesLabel: string;
  ductFoilTapeLabel: string;
  ductFlexBoxesLabel: string;
  ductAddCustomItemPlaceholder: string;
  ductAddCustomBtn: string;
  ductCopyOrderBtn: string;
  ductOrderCopiedBtn: string;
  ductResetOverridesBtn: string;
  ductJumpToRunBtn: string;
  ductSourcesHeader: string;
  ductNoOrderItemsNotice: string;
  ductPlaceStraight: string;
  ductPlaceElbowArc: string;
  ductPlaceReducer: string;
  ductPlaceOffset: string;
  ductArcApexHint: string;
  ductArcSnappedNotice: string;
  ductReducerEndWidthLabel: string;
  ductReducerEndHeightLabel: string;
  ductReducerEndDiaLabel: string;
  vertexDeletePointBtn: string;
  vertexDragOrMidpointHint: string;
  cadAutoScaleBadge: string;
  cadChangeScaleBtn: string;
  ductBoxScanBtn: string;
  ductBoxScanExitBtn: string;
  ductBoxScanHint: string;
  ductFastScanAllLayersBtn: string;
  ductLayerSizeGroupTitle: string;
  ductBoxScanSummaryNotice: (runs: number, paired: number, gaps: number) => string;
  ductSpecsShort: string;
  ductPlaceArcShort: string;
  ductPlaceReducerShort: string;
  editBarAddMidBtn: string;
  editBarDelPtBtn: string;
  editBarSegBtn: string;
  editBarAllPtsBtn: string;
  editBarMultiPtHint: string;
  editBarSelectedCount: (count: number) => string;
  editBarStyleBtn: string;
  editBarDuctShortBtn: string;
  ductElbowRadiusModeLabel: string;
  ductRadiusModeCenterline: string;
  ductRadiusModeHeel: string;
  ductHeelRadiusMmLabel: string;
  ductThroatRadiusMmLabel: string;
  ductTargetRadiusPlaceholder: string;
  ductApplyHeelRadiusHint: string;
  ductTotalArcLengthLabel: string;
  ductHeelArcLengthLabel: string;
  ductPickedArcTitle: string;
  ductPickedArcTapPrompt: string;
  ductPickedArcRolePrompt: string;
  ductPickedArcRoleThroat: string;
  ductPickedArcRoleCenter: string;
  ductPickedArcRoleHeel: string;
  ductPickedArcSecondWallHint: string;
  ductPickedArcNeedWidthHint: string;
  ductPickedArcConfirmedWidth: (widthMm: number) => string;
  ductPickedArcApplyBtn: string;
  ductPickedArcClearBtn: string;
  ductRadiusSourcePickedFromDrawing: string;
  ductAutoAlignBtn: string;
  ductAutoAlignNotice: (snapped: number, arcs: number) => string;
  ductBridgeDetectedTag: string;
  ductBridgeConnectedNotice: (sweepDeg: number, radiusMm?: number) => string;
  ductContinueEndpointTag: string;
  ductContinueEndpointNotice: (sizeText?: string, groupName?: string) => string;
  ductContinueAnyPointTag: string;
  ductContinueAnyPointNotice: (sizeText?: string, groupName?: string) => string;
  ductCfmLabel: string;
  ductVelocityLabel: string;
  ductVelocityHighBadge: string;
  ductBranchHereBtn: string;
  ductBranchStartedNotice: (code: string) => string;
  ductVertexNextElLabel: string;
  ductRiserReadout: (riserM: string, elbows: number) => string;
  ductDownstreamSizeHint: string;
  ductTabCutList: string;
  ductCutListStandardJointLabel: string;
  ductConnectorTdc: string;
  ductConnectorSlipDrive: string;
  ductFabricationStraightTitle: string;
  ductFabricationFittingsTitle: string;
  ductBranchTreeTitle: string;
  ductFullJointsShort: string;
  ductCutRemnantsShort: string;
  ductTurningVanesShort: string;
  ductTdcCornersShort: string;
  ductCleatsShort: string;
  ductGasketShort: string;
  ductCopyCutListBtn: string;
  ductExportCutListCsvBtn: string;
  ductZoneNetworkBtn: string;
  ductZoneNetworkHint: string;
  ductZoneNetworkSuccessNotice: (trunks: number, branches: number, tees: number, cfmCount: number) => string;
  ductZoneNetworkEmptyNotice: string;
  ductStopCrossLinesLabel: string;
  ductSnapToStopBtn: string;
  ductCaptureBoundedSegBtn: string;
  ductStopLineBadge: string;
  ductOffsetStopBadge: string;
  ductEndCapStopBadge: string;
  ductDamperStopBadge: string;
  ductCrossWallStopBadge: string;
  ductLineInfoTitle: string;
  ductLineLayerLabel: string;
  ductLineSizeLabel: string;
  ductLineSegTotalLabel: string;
  ductLineTagsLabel: string;
  ductLineAheadLabel: string;
  ductLineAutoFillHint: string;
  ductSizeSourceTag: string;
  ductSizeSourceWall: string;
  ductSizeSourceManual: string;
  nudgeVertexTitle: string;
  nudgeStepFine: string;
  nudgeStepCoarse: string;
  touchHoldAimHint: string;
  mouseDirectAimHint: string;
  smartDuctStripTitle: string;
  smartToggleLines: string;
  smartToggleSymbols: string;
  smartToggleTags: string;
  smartAiAssistBtn: string;
  smartAiAssistRunning: string;
  smartAutoProfileLabel: string;
  smartLockedProfileLabel: string;
  smartTraceLineBtn: string;
  smartTraceLineBranchesBtn: string;
  smartCountMatchingBtn: (count: number) => string;
  smartAttachSymbolsBtn: (count: number) => string;
  smartAttachRunBtn: string;
  smartAttachedNotice: (count: number) => string;
  smartTracedBranchesNotice: (mainSegs: number, branchCount: number, attachedCount: number) => string;
  smartProfileSwitchedNotice: (shapeLabel: string) => string;
  smartAiOverlayNotice: (lines: number, symbols: number) => string;
  smartShapeShort: Record<'RECTANGULAR' | 'ROUND' | 'FLEX', string>;
  smartSymbolLabels: Record<'DIFFUSER' | 'VAV' | 'FCU' | 'DAMPER' | 'REDUCER' | 'TEE', string>;
  ductSnapModeLabel: string;
  ductSnapStraight: string;
  ductSnapFree: string;
  ductSnapCad: string;
  ductSnapFreeShort: string;
  ductSnapStraightShort: string;
  ductSnapCadShort: string;
  ductTargetLayersLabel: string;
  ductTargetLayersAllVisible: string;
  ductTargetLayersAutoDuct: string;
  ductTargetLayersActiveCount: (count: number) => string;
  ductTargetLayersHint: string;
  ductTargetLayersNoneMatch: string;
  ductPickLayerFromDrawingBtn: string;
  ductPickLayerPrompt: string;
  ductPickLayerCancel: string;
  ductLayerPickedNotice: (name: string) => string;
  ductTargetThisLayerBtn: string;
  ductLineInfoCollapseBtn: string;
  ductLineInfoExpandBtn: string;
  ductReducerNextSizeBtn: string;
  ductReducerNextSizeShort: string;
  ductReducerContinuedNotice: (sizeText: string) => string;
  ductReducerRecordedHint: string;
  ductReducerEndShapeLabel: string;
  ductMainLineNameLabel: string;
  ductMainLineNamePlaceholder: string;
  ductInsideSegmentsTitle: string;
  ductSegmentPrefix: string;
  ductSegModeNormal: string;
  ductSegModeAi: string;
  ductSegNameLabel: string;
  ductSegNamePlaceholder: string;
  ductSegInfoLabel: string;
  ductSegInfoPlaceholder: string;
  ductSegAiReadBtn: string;
  ductSegAiReadingBtn: string;
  ductSegCadFillBtn: string;
  ductSegResetBtn: string;
  ductAiReadAllSegmentsBtn: string;
  ductSegSourceManual: string;
  ductSegSourceAi: string;
  ductSegSourceCad: string;
  ductSegInheritDefault: string;
  ductSegCadNoTagNotice: string;
  quantitiesTotalGiArea: string;
  quantitiesTotalFittings: string;
  quantitiesMainLineBaseLabel: string;
  quantitiesPointsFittingsTitle: string;
  quantitiesAddPointBtn: string;
  quantitiesOpenOnCanvasBtn: string;
  quantitiesMainLineExpandBtn: string;
  quantitiesSystemLabel: string;
  quantitiesExpandSummary: (pts: number, segs: number, fittings: number) => string;
  quantitiesSearchPlaceholder: string;
  quantitiesFilterAll: string;
  quantitiesFilterDucts: string;
  quantitiesFilterOther: string;
  quantitiesExpandAllBtn: string;
  quantitiesCollapseAllBtn: string;
  quantitiesSplitSegBtn: string;
  quantitiesSegCadBtn: string;
  quantitiesQuickAddOffset: string;
  quantitiesQuickAddElbow90: string;
  quantitiesQuickAddElbowArc: string;
  quantitiesQuickAddReducer: string;
  quantitiesQuickAddDamper: string;
  quantitiesOffsetTravelLabel: string;
  quantitiesOffsetRunLabel: string;
  quantitiesNoMatches: string;
  ductOrderPointsFittingsLabel: string;
  ductEditLineBtn: string;
  ductLayerLinkedRunsLabel: string;
  ductLayerCaptureToEditBtn: string;
  ductLayerNoCapturedRunsHint: string;
  ductActiveZoneTitle: (fromPt: number, toPt: number, segNum: number) => string;
  ductActiveZoneSpanLabel: string;
  ductAutoReducerOnChangeLabel: string;
  ductZoneNamePlaceholder: string;
  ductSplitNewLineHint: string;
  ductDimUnitLabel: string;
  ductWidthUnitLabel: (u: 'mm' | 'cm') => string;
  ductHeightUnitLabel: (u: 'mm' | 'cm') => string;
  ductDiameterUnitLabel: (u: 'mm' | 'cm') => string;
  ductElevationUnitLabel: (u: 'mm' | 'cm') => string;
  ductReducerStartGroupLabel: string;
  ductReducerEndGroupLabel: string;
  ductReducerStartWidthUnitLabel: (u: 'mm' | 'cm') => string;
  ductReducerStartHeightUnitLabel: (u: 'mm' | 'cm') => string;
  ductReducerStartDiaUnitLabel: (u: 'mm' | 'cm') => string;
  ductReducerEndWidthUnitLabel: (u: 'mm' | 'cm') => string;
  ductReducerEndHeightUnitLabel: (u: 'mm' | 'cm') => string;
  ductReducerEndDiaUnitLabel: (u: 'mm' | 'cm') => string;
  ductOffsetDepthUnitLabel: (u: 'mm' | 'cm') => string;
  ductReducerAlignLabel: string;
  ductAlignMiddle: string;
  ductAlignFlatTop: string;
  ductAlignFlatBottom: string;
  ductAlignMiddleShort: string;
  ductAlignFlatTopShort: string;
  ductAlignFlatBottomShort: string;
  ductEccentricSideLabel: string;
  ductSideCenter: string;
  ductSideLeft: string;
  ductSideRight: string;
  ductElRefLabel: string;
  ductElRefCl: string;
  ductElRefBop: string;
  ductElRefTop: string;
  ductOffsetDropLabel: string;
  ductOffsetRiseLabel: string;
  ductOffsetLateralLabel: string;
  ductOffsetUpName: string;
  ductOffsetDownName: string;
  ductElbowName: string;
  ductOffsetSlantLabel: string;
  ductOffsetElbowsLabel: (deg: number) => string;
  ductOffsetAutoSyncedHint: string;
  ductReducerTwoWaySyncHint: string;
  ductQuickChipsTitle: string;
  ductSegKindLabel: string;
  ductSegKindStraight: string;
  ductSegKindReducer: string;
  ductSegKindOffset: string;
  ductAutoTag: string;
  ductAutoReducerToast: (segLabel: string, fromSize: string, toSize: string) => string;
  ductAutoOffsetToast: (segLabel: string, depthText: string) => string;
  measureHeelWidthLabel: string;
  measureSegLevelLabel: string;
  measureSegSizeLabel: string;
  measureGeneralFittingBadgeLabel: string;
  quantitiesExportHtml: string;
  quantitiesWideViewBtn: string;
  quantitiesCompactViewBtn: string;
  quantitiesCatStraight: string;
  quantitiesCatReducer: string;
  quantitiesCatOffset: string;
  quantitiesCatElbow: string;
  quantitiesCatFittings: string;
  quantitiesLocateBtn: string;
  quantitiesEditItemBtn: string;
  quantitiesColorLabel: string;
  quantitiesBreakdownTitle: string;
  quantitiesOffsetDirLabel: string;
  quantitiesOffsetAngleLabel: string;
  quantitiesHtmlStraightSchedule: string;
  quantitiesHtmlReducerSchedule: string;
  quantitiesHtmlOffsetSchedule: string;
  quantitiesHtmlElbowSchedule: string;
  ductPickLeaderBtn: string;
  ductPickLeaderShortBtn: string;
  ductPickLeaderActiveHint: string;
  ductPickLeaderBoxBadge: string;
  ductPickLeaderReadingAi: string;
  ductPickLeaderAppliedToast: (summary: string) => string;
  ductPickLeaderAppliedForwardToast: (fromPointNum: number, summary: string) => string;
  ductPickLeaderSelectSegmentFirstToast: string;
  ductActiveZoneForwardHint: string;
  ductPickLeaderNoTagToast: string;
  ductLeaderTagBadge: string;
  measurePickTextBtn: string;
  measurePickTextShort: string;
  measurePickTextActiveHint: string;
  measurePickTextReading: string;
  measurePickTextAppliedToast: (summary: string) => string;
  measurePickTextNoTextToast: string;
  measureDraftInfoBadge: (label: string) => string;
  measureClearDraftInfoAria: string;
  measureReadSplitReducerOffsetToast: (redSummary: string, offSummary: string) => string;
  measureReadTargetSelectedBadge: string;
  measureReadTargetNextBadge: string;
  measureReadAdvanceNextBtn: string;
  ductLineApplyBtn: string;
  ductFlowUnitLabel: string;
  ductFlowLpsShort: string;
  ductFlowCfmShort: string;
  ductQuickEditCloseLabel: string;
  ductQuickEditDoneBtn: string;
  hintClearance: string;
  hintMobileClearance: string;
  clearanceModeAuto: string;
  clearanceModeCross: string;
  clearanceModePick: string;
  clearancePickPrompt: string;
  clearancePickTargetHint: string;
  clearanceUnlockBtn: string;
  clearanceNoTargetHint: string;
  clearanceSavedNotice: (gapText: string) => string;
  clearanceLockedNotice: (label: string) => string;
  clearanceAxisDirLabels: Record<'AUTO_SHORTEST' | 'N' | 'S' | 'E' | 'W', string>;
  clearanceAxisLockLabels: Record<'AUTO' | 'H' | 'V', string>;
  clearanceSnapBtn: string;
  clearanceSnapOffBtn: string;
  clearanceAnchorPointBtn: string;
  clearanceAnchorEdgeBtn: string;
  clearancePointLockedNotice: string;
  clearanceSurfaceNames: Record<'DUCT_OUTER' | 'CAD_WALL' | 'CAD_OBJECT' | 'RASTER_EDGE' | 'MANUAL', string>;
  clearanceRulePresetLabel: string;
  clearanceRulePresetNames: Record<'WALL_DUCT' | 'DUCT_DUCT' | 'ACCESS_SIDE' | 'VERTICAL_Z' | 'CUSTOM', string>;
  clearanceRuleShortNames: Record<'WALL_DUCT' | 'DUCT_DUCT' | 'ACCESS_SIDE' | 'VERTICAL_Z' | 'CUSTOM', string>;
  clearanceSaveAllBtn: string;
  clearanceAutoAuditBtn: string;
  clearanceSlabElLabel: string;
  clearanceSlabElPlaceholder: string;
  clearanceFixNoteLabel: string;
  clearanceFixNotePlaceholder: string;
  clearanceZClashLabel: string;
  clearanceZGapLabel: string;
  clearanceSavedAllNotice: (count: number) => string;
  clearanceAuditDoneNotice: (savedCount: number, clashCount: number) => string;
  clearanceAuditEmptyNotice: string;
  quantitiesFilterClearance: string;
  quantitiesClearanceGapTag: string;
  pwaInstallBtn: string;
  pwaInstallModalTitle: string;
  pwaInstallSubtitle: string;
  pwaInstallNowBtn: string;
  pwaInstallStep1Android: string;
  pwaInstallStep2Android: string;
  pwaInstallOfflineTitle: string;
  pwaInstallOfflinePoints: string[];
  pwaApkBuildNote: string;
  pwaIosInstallBody: string;
  pwaAndroidChromeHint: string;
  offlineBannerText: string;
  shareBtn: string;
  androidSavedToDocumentsNotice: (file: string) => string;
  androidSharedNotice: (file: string) => string;
  ductLineCounterBadge: (lineNum: number, startedCount: number, isStarted: boolean) => string;
  ductOptionGroupLabel: string;
  ductOptionGroupPlaceholder: string;
  ductOptionGroupOwnBtn: string;
  ductExportStatusAll: string;
  ductExportStatusPending: string;
  ductExportStatusExported: string;
  ductExportProgressLabel: (exported: number, total: number) => string;
  ductOrderRemainingOnlyBtn: string;
  ductExportStatusDoneBadge: string;
  ductExportStatusPendingBadge: string;
  ductMarkExportedBtn: string;
  ductResetPendingBtn: string;
  ductMarkGroupDoneBtn: string;
  ductResetGroupPendingBtn: string;
  ductResetAllPendingBtn: string;
  ductSmartNameGroupsBtn: string;
  ductSmartNameGroupsTitle: string;
  ductSmartStrategyAuto: string;
  ductSmartStrategySysSize: string;
  ductSmartStrategySplitOwn: string;
  ductSmartStrategyPrefix: string;
  ductSmartPrefixPlaceholder: string;
  ductApplySmartNamesBtn: string;
  ductSmartNamesAppliedToast: (groupCount: number) => string;
  ductMarkedExportedToast: (count: number) => string;
  ductRenameGroupPlaceholder: string;
  ductMoveToGroupLabel: string;
  ductExportedFilterEmptyNotice: string;
  ductExportSelectAllBtn: string;
  ductExportSelectNoneBtn: string;
  ductExportSelectNotDoneBtn: string;
  ductExportSelectDoneBtn: string;
  ductExportSelectedCountLabel: (selected: number, total: number) => string;
  ductMarkSelectedDoneBtn: string;
  ductMarkSelectedNotDoneBtn: string;
  ductExportHtmlBtn: string;
  ductGuidelineTitle: string;
  ductGuidelineSubtitle: string;
  ductGuidelinePresetSmacna: string;
  ductGuidelinePresetMetric: string;
  ductGuidelinePresetHeavy: string;
  ductGuidelineResetBtn: string;
  ductGuidelineAddRuleBtn: string;
  ductGuidelineMaxSizeMLabel: string;
  ductGuidelineGaugeLabel: string;
  ductGuidelineUpperGaugeLabel: string;
  ductGuidelineSheetWidthLabel: string;
  ductGuidelineSheetLengthLabel: string;
  ductGuidelineWeightChartBtn: string;
  ductGuidelineOpenBtn: string;
  ductTabGuideline: string;
  ductCadToolsToggleBtn: string;
  ductGuidelineRangeCol: string;
  ductGuidelineThickCol: string;
  ductGuidelineKgPerSqMCol: string;
  ductGuidelineKgPerSheetCol: string;
  quantitiesTotalGiWeight: string;
  quantitiesGroupFlat: string;
  quantitiesGroupSystem: string;
  quantitiesGroupShape: string;
  quantitiesGroupGauge: string;
  quantitiesGroupPage: string;
  quantitiesGroupStatus: string;
  quantitiesSortSize: string;
  quantitiesSortPage: string;
  quantitiesViewRunsBtn: string;
  quantitiesViewMatrixBtn: string;
  quantitiesResetFiltersBtn: string;
  quantitiesSearchMatchCount: (shown: number, total: number) => string;
  ductGuidelinePresetShopWidth: string;
  ductJointingWeightLabel: string;
  ductNetWeightLabel: string;
  ductTotalWeightLabel: string;
  ductShopWidthTableTitle: string;
  ductCalcTitle: string;
  ductCalcFittingLabel: string;
  ductCalcAddToListBtn: string;
  ductCalcClearListBtn: string;
  ductCalcBatchListTitle: string;
  ductCalcFittingNames: Record<
    | 'STRAIGHT'
    | 'ELBOW'
    | 'REDUCING_ELBOW'
    | 'REDUCER'
    | 'DROP_NECK'
    | 'END_CAP'
    | 'OFFSET'
    | 'TRANSITION'
    | 'TEE'
    | 'RADIUS_TEE',
    string
  >;
  settingsPanelTitle: string;
  settingsOpenBtnLabel: string;
  settingsSearchPlaceholder: string;
  settingsNoMatches: string;
  settingsClearSearchBtn: string;
  settingsTabDisplay: string;
  settingsTabSnapDraw: string;
  settingsTabHvac: string;
  settingsTabGeneral: string;
  settingsGroupSheetAppearance: string;
  settingsGroupOverlays: string;
  settingsGroupLineStyle: string;
  settingsGroupPrecisionSnap: string;
  settingsGroupDrawingFlow: string;
  settingsGroupToolDefaults: string;
  settingsGroupDuctSpecs: string;
  settingsGroupSheetDimensions: string;
  settingsGroupLocaleUnits: string;
  settingsGroupCalibrationScope: string;
  settingsGroupActionsReset: string;
  settingsDescSheetTheme: string;
  settingsDescCadWeight: string;
  settingsDescLabels: string;
  settingsDescLabelSize: string;
  settingsDescSegmentEdges: string;
  settingsDescHighlightShapes: string;
  settingsDescSnapEnabled: string;
  settingsDescGeometrySnap: string;
  settingsDescOrtho: string;
  settingsDescCommonAngleSnap: string;
  settingsDescChainMode: string;
  settingsDescHoverMeasure: string;
  settingsDescDuctSnapMode: string;
  settingsDescClearanceMode: string;
  settingsDescDuctDimUnit: string;
  settingsDescApplyAllPages: string;
  settingsOpenFullGuidelineBtn: string;
  settingsOpenShortcutsBtn: string;
  settingsResetDefaultsBtn: string;
  settingsResetDoneNotice: string;
  settingsResetTabBtn: string;
  settingsSearchMatchCount: (count: number) => string;
  settingsCustomizedCount: (count: number) => string;
  settingsAllDefaultLabel: string;
  settingsLivePreviewLabel: string;
  guidelineSubTabRules: string;
  guidelineSubTabWeights: string;
  guidelineSubTabCalculator: string;
  quantitiesSettingsBtn: string;
  quantitiesSettingsTitle: string;
  quantitiesSettingsSortLabel: string;
  quantitiesSortDefault: string;
  quantitiesSortLength: string;
  quantitiesSortGiArea: string;
  quantitiesSortWeight: string;
  quantitiesSortName: string;
  quantitiesShowBreakdownLabel: string;
  quantitiesShowBreakdownOn: string;
  quantitiesShowBreakdownOff: string;
  quantitiesTabMainLine: string;
  quantitiesTabSegments: string;
  quantitiesTabPoints: string;
  quantitiesStrokeWidthLabel: string;
  quantitiesDoneEditingBtn: string;
  quantitiesReturnToTableBtn: string;
  quantitiesJumpHintText: string;
  quantitiesJumpSegmentTitle: string;
  quantitiesJumpPointTitle: string;
  fittingsNavSearchPlaceholder: string;
  fittingsCatAll: string;
  fittingsCatElbow: string;
  fittingsCatOffsetReducer: string;
  fittingsCatTeeBranch: string;
  fittingsCatDamperTerm: string;
  fittingsCatCapSymbol: string;
  fittingsPrevBtn: string;
  fittingsNextBtn: string;
  fittingsClearFocusBtn: string;
  fittingsOpenCalcBtn: string;
  fittingsCadGroupsHeading: string;
  fittingsDrawnHeading: string;
  fittingsExpandInstances: string;
  fittingsJumpToBtn: string;
  fittingsPrevRunPointBtn: string;
  fittingsNextRunPointBtn: string;
  minClearanceLabel: string;
  clearancePassLabel: string;
  clearanceWarnLabel: string;
  clearanceClashLabel: string;
  clearanceDeficitText: (deficitText: string) => string;
  clearanceMarginText: (marginText: string) => string;
  clearanceFilterAll: string;
  clearanceFilterClash: string;
  clearanceFilterWarn: string;
  clearanceFilterPass: string;
  settingsDescMinClearance: string;
  ductFrictionLabel: string;
  ductEqDiaLabel: string;
  ductAspectAlertLabel: string;
  ductInsulLabel: string;
  ductWeightShort: string;
  ductSheetsShort: string;
  ductHudMoreDetailsBtn: string;
  ductHudShowLessBtn: string;
  ductInsulationLabel: string;
  ductInsulationThicknessLabel: string;
  settingsDescDuctInsulation: string;
  ductCalcAddToProjectBtn: string;
  ductCalcAddBatchToProjectBtn: string;
  ductCalcAddedNotice: (count: number) => string;
  ductCalcTakeoffSourceTag: string;
  measureModeP2P: string;
  measureModeArc: string;
  measureModeAuto: string;
  measureFinishBtn: string;
  measureSegmentStraightShort: string;
  measureSegmentArcShort: string;
  measureArcMethodAuto2Pt: string;
  measureArcMethod90: string;
  measureArcMethod180: string;
  measureArcMethod3Pt: string;
  measureArcFlipBtn: string;
  measureArcStepHint: (
    step: number,
    method?: 'AUTO_2PT' | 'ELBOW_90' | 'HALF_180' | 'THREE_PT'
  ) => string;
  measureArcCapturedNotice: string;
  ductElbowSubModeAuto: string;
  ductElbowSubModeManual: string;
  ductElbowManualPrompt: string;
  ductElbowManualStepHint: (step: number) => string;
  groupBarNewGroupBtn: string;
  groupBarResumeLabel: string;
  groupBarPlaceholder: string;
  groupBarStartBtn: string;
  groupBarEndBtn: string;
  groupBarReadInfoBtn: string;
  groupBarClearSpecBtn: string;
  groupBarNoSpecHint: string;
  groupBarNextLineTag: string;
  groupBarStartedNotice: (name: string) => string;
  groupBarResumedNotice: (name: string) => string;
  groupBarEndedNotice: string;
  groupBarSpecClearedNotice: string;
  groupBarSpecCapturedNotice: (summary: string) => string;
  groupBarQueuedReducerNotice: (fromTo: string, alignmentLabel: string) => string;
  groupBarAppliedReducerNotice: (fromTo: string, alignmentLabel: string) => string;
  reducerAlignLabel: string;
  reducerAlignFlatTop: string;
  reducerAlignMiddle: string;
  reducerAlignFlatBottom: string;
  quantitiesGroupSession: string;
  quantitiesGroupRollupsHeading: string;
  quantitiesUngroupedLabel: string;
  angleModeThreePt: string;
  angleModeTwoLines: string;
  angleModeBaselineH: string;
  angleModeBaselineV: string;
  angleSpanInterior: string;
  angleSpanSupplement: string;
  angleSpanReflex: string;
  angleSlopeBtn: string;
  anglePrecisionBtn: string;
  angleStepHint: (
    mode: 'THREE_PT' | 'TWO_LINES' | 'BASELINE_H' | 'BASELINE_V',
    step: number
  ) => string;
  anglePickSecondEdgeNotice: string;
  angleParallelNotice: string;
  angleNeedEdgeNotice: string;
  ductTracedLineModeLabel: string;
  ductTracedLineOuterBtn: string;
  ductTracedLineCenterBtn: string;
  ductFlipSideBtn: string;
  ductSideSourceAutoCad: string;
  ductSideSourceSideA: string;
  ductSideSourceSideB: string;
  ductEdgeFlippedNotice: string;
  ductNeedWidthOuterNotice: string;
  convertAllToDuctBtn: string;
  convertGroupToDuctBtn: string;
  convertBatchHeader: (count: number) => string;
  convertBatchOuterHint: string;
  convertBatchFallbackWidthLabel: string;
  convertBatchConfirmBtn: (count: number) => string;
  convertBatchDoneNotice: (count: number, isOuter: boolean) => string;
  convertBatchScopeSelectedBtn: string;
  convertBatchScopePageBtn: string;
}

export const TRANSLATIONS: Record<AppLanguage, TranslationDict> = {
  en: {
    appName: 'ScaleMeter',
    projectsTitle: 'Projects Library',
    projectsSubtitle: 'Import PDF blueprints, AutoCAD DWG/DXF plans, or field photos, calibrate real-world scale, and extract exact dimensions locally.',
    searchPlaceholder: 'Search projects...',
    filterAll: 'All',
    filterPdf: 'PDF',
    filterDwg: 'DWG / CAD',
    filterImages: 'Images',
    importPlan: 'Import PDF / DWG',
    importPdf: 'Import PDF',
    importDwg: 'Import DWG / DXF',
    importImage: 'Import Image',
    dropOverlayTitle: 'Drop Blueprint to Import',
    dropOverlaySubtitle: 'Supports PDF, AutoCAD (.dwg, .dxf), and Images',
    trySample: 'Load Sample Blueprint',
    sampleProjectTitle: 'Studio Floorplan & Mechanical Bracket',
    defaultUnitLabel: 'Default Unit',
    pagesLabel: (n) => (n === 1 ? '1 page' : `${n} pages`),
    measurementsCountLabel: (n) => (n === 1 ? '1 item' : `${n} items`),
    calibratedStatus: 'Calibrated',
    uncalibratedStatus: 'Uncalibrated',
    renameAction: 'Rename',
    deleteAction: 'Delete',
    openAction: 'Open Workspace',
    emptyTitle: 'Start Measuring with Engineering Precision',
    emptyStep1: '1. Import or drag & drop a PDF blueprint, AutoCAD (.dwg / .dxf) file, image, or load the sample plan.',
    emptyStep2: '2. Draw the gold Scale Reference line over any known edge, drag its two endpoints freely, and apply across the entire PDF.',
    noSearchResults: 'No projects match your current filter.',
    confirmDeleteTitle: 'Delete Project',
    confirmDeleteBody: (title) => `Remove "${title}" and all saved page calibrations and measurements from this device?`,
    renameModalTitle: 'Rename Project',
    projectNameLabel: 'Project Title',
    save: 'Save',
    cancel: 'Cancel',
    backToProjects: 'Projects',
    uncalibratedBanner: 'Uncalibrated — Draw Scale Reference',
    scaleReadout: (unit, pxPerUnit) => `1 ${unit} = ${pxPerUnit} px`,
    pageCounter: (current, total) => `Page ${current} / ${total}`,
    copyScaleToAll: 'Copy Scale to All Pages',
    copiedScaleNotice: 'Scale applied to all PDF pages',
    undo: 'Undo',
    redo: 'Redo',
    exportBtn: 'Export',
    fitView: 'Fit',
    focusDrawing: 'Focus Drawing',
    fullView: 'Full View',
    zoomLabel: 'Zoom',
    toolPan: 'Pan & Select',
    toolScale: 'Scale Ref',
    toolDistance: 'Distance',
    toolAngle: 'Angle',
    toolArea: 'Area',
    toolNote: 'Note',
    toolDuct: 'Duct Run',
    toolClearance: 'Clearance',
    hintPan: 'Drag to pan · Tap any line to select, or drag gold/colored endpoints to adjust',
    hintScale: 'Pan & zoom freely to aim the center crosshair, then press + to set Start & End',
    hintScaleAdjust: 'Drag gold endpoints freely to align, then enter length directly in the box',
    hintDistance: 'Pan freely to aim crosshair · Press + to set Start & End (touch never drops stray points)',
    hintDistanceChain: 'Chain Mode: Aim crosshair & press + for continuous runs · Press End Chain when done',
    hintAngle: (step) =>
      step === 0
        ? 'Aim crosshair at first arm endpoint and press +'
        : step === 1
          ? 'Aim crosshair at angle vertex and press +'
          : 'Aim crosshair at second arm endpoint and press +',
    hintArea: (count) =>
      count < 3
        ? `Aim crosshair & press + for vertices (${count} placed · min 3)`
        : `${count} vertices placed · Press + to add more or Finish Area`,
    hintNote: 'Aim crosshair at target location and press + to place note',
    finishArea: 'Finish Area',
    finishChain: 'End Chain',
    cancelDrawing: 'Cancel',
    calibrationTitle: 'Set Scale Calibration',
    calibrationSubtitle: 'Enter the exact physical length represented by the gold reference line.',
    realLengthLabel: 'Real-World Length',
    referenceUnitLabel: 'Reference Unit',
    pixelSpanLabel: 'Reference Span',
    resultingRatioLabel: 'Calculated Scale Ratio',
    applyToAllPdfPages: 'Apply to entire PDF (all pages)',
    applyCalibration: 'Apply Scale',
    invalidLengthError: 'Please enter a valid number greater than 0.',
    editCalibration: 'Edit Scale',
    clearCalibration: 'Clear Scale',
    cancelScale: 'Cancel Scale',
    clearScaleCurrentPage: 'Clear This Page',
    clearScaleAllPages: 'Clear Entire PDF',
    clearedScaleNotice: 'Scale calibration cancelled',
    scaleInspectorTitle: 'Active Scale Reference',
    clearPageMeasurements: 'Clear Page Lines',
    clearedMeasurementsNotice: 'Measurements cleared (Ctrl+Z to undo)',
    contextCancelDraw: 'Cancel Current Drawing (Esc)',
    contextUndoPoint: 'Undo Last Point',
    contextDeleteLine: 'Delete This Line (Del)',
    contextEditScale: 'Edit Scale Length',
    contextCancelScale: 'Cancel / Clear Scale',
    commandsBtn: 'Commands',
    commandsTitle: 'Cancel & Delete Commands',
    cmdCancelScaleTitle: 'Cancel / Clear Scale',
    cmdCancelScaleDesc: 'Click "Cancel Scale" in the top bar, click the gold Scale line and press Delete, or right-click it.',
    cmdDeleteLineTitle: 'Delete Any Measured Line',
    cmdDeleteLineDesc: 'Click any line then click Delete (or press Del/Backspace), right-click a line directly, or delete from Quantities.',
    cmdCancelDrawTitle: 'Cancel Active Drawing',
    cmdCancelDrawDesc: 'Press Esc, right-click on the canvas, or click Cancel at the top-left before finishing the line.',
    cmdUndoTitle: 'Undo / Redo Any Action',
    cmdUndoDesc: 'Press Ctrl+Z (or Undo button) to restore any accidentally deleted line or scale.',
    inspectorTitle: 'Selected Measurement',
    labelInputTitle: 'Item Label',
    labelPlaceholder: 'e.g. North Wall, Living Room...',
    distanceLabel: 'Distance',
    angleLabel: 'Angle',
    areaLabel: 'Area',
    perimeterLabel: 'Perimeter',
    noteLabel: 'Annotation Text',
    notePlaceholder: 'Enter engineering note...',
    deleteMeasurement: 'Delete',
    exportTitle: 'Export & Share Blueprint',
    exportSubtitle: 'Render high-resolution annotated pages locally for sharing or archival.',
    exportFormat: 'Export Format',
    formatPdf: 'Annotated PDF',
    formatPng: 'High-Res PNG',
    exportScope: 'Page Scope',
    scopeCurrentPage: 'Current Page Only',
    scopeAllPages: 'All Pages',
    includeScaleBar: 'Show Scale Reference Bar',
    includeNotes: 'Show Text Notes',
    downloadExport: 'Download File',
    shareExport: 'Share',
    exportingProgress: 'Rendering high-resolution export...',
    loadingFile: 'Rendering document...',
    loadingCadFile: 'Parsing AutoCAD DWG/DXF vectors...',
    importingBlueprint: 'Importing blueprint and parsing CAD vectors...',
    engineProgressTitle: 'CAD & Document Engine',
    enginePdfIndexing: (pct) => `Indexing CAD snap vectors · ${pct}%`,
    engineStages: {
      DETECTING_FILE: 'Detecting blueprint format...',
      WASM_INIT: 'Initializing WebAssembly CAD kernel...',
      READING_DWG_BINARY: 'Decoding AutoCAD DWG/DXF binary...',
      CONVERTING_ENTITIES: 'Converting CAD entities & block hierarchy...',
      ENRICHING_METADATA: 'Resolving TrueColor & metadata layers...',
      FLATTENING_BLOCKS: 'Building vector geometry & fills...',
      PACKING_GPU_BUFFERS: 'Packing WebGL2 GPU shader buffers...',
      INDEXING_SPATIAL_GRID: 'Indexing spatial CAD snap grid...',
      RESTORING_SCENE_CACHE: 'Restoring cached GPU CAD scene...',
      LOADING_PDF_STREAM: 'Streaming PDF blueprint pages...',
      READING_PDF_BOOKMARKS: 'Reading floor bookmarks & sheet labels...',
      RENDERING_PREVIEW: 'Rendering crisp sheet preview...',
      SAVING_PROJECT: 'Saving project & GPU cache locally...',
      EXTRACTING_PDF_TEXT: 'Scanning PDF dimension labels & scales...',
      EXTRACTING_PDF_VECTORS: 'Extracting PDF vector wall segments...',
      COMPUTING_INTERSECTIONS: 'Computing wall & duct intersections...',
      DECODING_IMAGE: 'Decoding high-resolution blueprint image...',
      READY: 'Workspace ready',
    },
    engineMetricFile: (mb) => `${mb} MB`,
    engineMetricEntities: (done, total) =>
      total ? `${done} / ${total} entities` : `${done} entities`,
    engineMetricVectors: (count) => `${count} primitives`,
    engineMetricGpuVerts: (count) => `${count} GPU vertices`,
    engineMetricSnaps: (count) => `${count} snap lines`,
    engineMetricPages: (count) => (count === 1 ? '1 page' : `${count} pages`),
    mobilePickerTip: 'Tip: On Android/iOS, choose "Browse / Files / Downloads" in the system picker so .dwg and .dxf files appear (or drag & drop here on desktop).',
    importErrorTitle: 'Could Not Import File',
    importErrorBody: 'Please select a valid PDF, AutoCAD DWG/DXF (.dwg, .dxf), or image file (PNG, JPG, WEBP).',
    languageToggleLabel: 'عربي',
    snapLabel: 'Snap',
    orthoLabel: 'Ortho',
    chainLabel: 'Chain',
    segmentEdgesLabel: 'Edges',
    quantitiesBtn: 'Quantities',
    aiScanBtn: 'Smart Scan',
    aiScanning: 'Analyzing...',
    aiPanelTitle: 'Hybrid PDF & AI Recognition',
    localPdfRecognitionTitle: 'Local PDF Vector & Text Matches',
    localPdfNoResults: 'No labeled vector dimension pairs found in PDF text layer.',
    aiVisionSectionTitle: 'AI Vision Analysis (Gemini)',
    aiSuggestedScales: 'Suggested Scale References',
    aiDetectedDimensions: 'Detected Dimension Spans',
    aiApplyScale: 'Apply as Scale',
    aiAddMeasurement: 'Add Line',
    aiAddAllDimensions: 'Add All Lines',
    aiNoResults: 'No additional AI scale bars detected on this view.',
    aiErrorPrefix: 'AI Vision unavailable',
    aiAppliedNotice: 'Scale reference applied',
    quickScaleTitle: 'Quick Scale',
    quickScaleDragTip: 'Drag gold endpoints freely to align before applying',
    quickScalePdfMatch: 'PDF Text',
    quickScaleLastUsed: 'Last',
    quickScaleCustom: 'Custom...',
    quantitiesTitle: 'Quantities Summary',
    quantitiesEmpty: 'Draw distances, areas, or angles to populate the quantities table.',
    quantitiesScopePage: 'This Page',
    quantitiesScopeAll: 'All Pages',
    quantitiesColType: 'Type',
    quantitiesColLabel: 'Label',
    quantitiesColPrimary: 'Primary',
    quantitiesColSecondary: 'Perimeter',
    quantitiesTotalLength: 'Total Distance',
    quantitiesTotalArea: 'Total Area',
    quantitiesExportCsv: 'Export CSV',
    snapCornerTag: 'CORNER',
    snapEdgeTag: 'EDGE',
    snapVertexTag: 'POINT',
    snapMidpointTag: 'MIDPOINT',
    snapIntersectionTag: 'INTERSECT',
    snapPerpTag: 'PERP 90°',
    snapCenterTag: 'CENTER',
    snapQuadrantTag: 'QUADRANT',
    snapTangentTag: 'TANGENT',
    snapCenterlineTag: 'CENTERLINE',
    snapCommonAngleTag: 'ANGLE',
    snapGeometryLabel: 'Snap to Geometry',
    commonAngleSnapLabel: 'Angles 45°/90°',
    commonAngleSnapTitle: 'Snap to Common Angles',
    angleSnapThreshold90Label: '90° Cardinal Sensitivity',
    angleSnapThreshold45Label: '45° Diagonal Sensitivity',
    angleSnapOffLabel: 'Off',
    hoverMeasureLabel: 'Hover Measure',
    lineStyleLabel: 'Line Style',
    lineColorLabel: 'Color',
    lineWidthLabel: 'Thickness',
    widthThin: 'Thin',
    widthStandard: 'Normal',
    widthBold: 'Bold',
    autoScaleDetected: (ratioLabel) => `Scale ${ratioLabel}`,
    cadScaleDetected: (label) => (label.startsWith('CAD ') ? label : `CAD ${label}`),
    applyAutoScaleBtn: 'Apply',
    pdfRatioPlaceholder: '1:N Ratio',
    appliedRatioNotice: (ratioLabel) => `PDF Scale ${ratioLabel} applied`,
    cadScaleAppliedNotice: (label) => `AutoCAD 1:1 scale applied (${label})`,
    hoverTapToMeasure: 'Tap line to measure',
    hoverTapToSetScale: 'Tap line for Scale',
    inlineScaleApply: 'Apply',
    inlineScalePlaceholder: 'Length...',
    plusAddStart: 'Add Start (+)',
    plusAddEnd: 'Add End (+)',
    plusSetScaleStart: 'Scale Start (+)',
    plusSetScaleEnd: 'Scale End (+)',
    plusAddVertex: 'Add Point (+)',
    plusPlaceNote: 'Place Note (+)',
    plusCaptureLine: 'Pick PDF Line',
    plusCaptureDuct: 'Capture Duct Run',
    finishDuctRun: 'Finish Duct Line',
    quickUndoBtn: 'Undo',
    quickDeleteBtn: 'Delete',
    crosshairReadyLabel: 'Aim crosshair & press +',
    moreActions: 'More',
    assistsLabel: 'Assists',
    zoomInLabel: 'Zoom In',
    zoomOutLabel: 'Zoom Out',
    hintMobilePan: 'Drag to pan · Tap line to edit',
    hintMobileCrosshair: 'Pan to aim · Press + to set point',
    hintMobileScale: 'Drag gold dots, then enter length',
    pagesNavigatorTitle: 'Floors & Sheets',
    jumpToPagePlaceholder: 'Page #',
    goToPage: 'Go',
    searchFloorsPlaceholder: 'Filter sheets or bookmarks...',
    pageOutlineLabel: 'Bookmarks',
    minimapLabel: 'Blueprint Minimap',
    zoomPresetsTitle: 'Zoom Presets',
    displaySettingsTitle: 'Reading & GPU',
    sheetThemeLabel: 'Sheet Background',
    themeLightPaper: 'Crisp Paper',
    themeDarkBlueprint: 'Dark CAD',
    cadCrispnessLabel: 'CAD Line Weight',
    crispStandard: '1.0x',
    crispMedium: '1.5x',
    crispBold: '2.0x',
    layersBtn: 'Layers',
    layersTitle: 'DWG Layers',
    layersSearchPlaceholder: 'Search layers...',
    layersShowAll: 'Show All',
    layersHideAll: 'Hide All',
    layersIsolate: 'Isolate',
    layersIsolated: 'Isolated',
    layersEmpty: 'No matching layers found.',
    layersVisibleCount: (visible, total) => `${visible} / ${total}`,
    plusCapturePolyline: 'Pick Polyline',
    plusCapturePolygon: 'Pick Polygon',
    polylineTag: 'POLYLINE',
    polygonTag: 'POLYGON',
    perimeterShort: 'P',
    hoverTapToMeasurePolyline: 'Tap polyline to measure',
    hoverTapToMeasurePolygon: 'Tap polygon for Area',
    polylineCapturedNotice: 'Polyline measured',
    polygonCapturedNotice: 'Polygon area captured',
    layersFilterAll: 'All',
    layersFilterVisible: 'Visible',
    layersFilterHidden: 'Hidden',
    layersFilterNonEmpty: 'Non-Empty',
    pickLayerFromCanvas: 'Pick from Canvas',
    pickLayerActiveHint: 'Tap any line or shape on the drawing to pick its layer',
    markDuctLayerBtn: 'Tap a duct line to mark its layer',
    markDuctLayerActiveHint: 'Tap any rigid duct line on the drawing to mark its layer as Duct',
    layerMarkedDuctNotice: (name) => `Marked layer "${name}" as Duct`,
    layerRoleLabel: 'Layer Type',
    layerRoles: {
      DUCT: 'Duct',
      FLEX: 'Flex duct',
      DIFFUSER: 'Diffuser/Grille',
      IGNORE: 'Ignore',
    },
    layerPickedNotice: (name) => `Picked layer: ${name}`,
    layerNotFoundAtTap: 'No CAD geometry at that spot — zoom in or tap directly on a line',
    layerTagLabel: 'CAD Layer',
    layerTakeoffAllBtn: 'Order Layer',
    layerTakeoffLayerTitle: (layerName, count) => `Order all ${count} detected shapes on ${layerName}`,
    layerTakeoffNotice: (count, layerName) => `Added ${count} items from "${layerName}" to Quantities`,
    layerTakeoffEmptyNotice: 'No measurable polylines or segments found on this layer.',
    layerShapesBadge: (count) => `${count} shapes`,
    allLabelsBtn: 'Labels',
    measurementLabelSizeLabel: 'Text Size',
    labelSizeNames: {
      COMPACT: 'Small',
      NORMAL: 'Medium',
      LARGE: 'Large',
    },
    labelSizeShortTags: {
      COMPACT: 'Aa-',
      NORMAL: 'Aa',
      LARGE: 'Aa+',
    },
    highlightLayerBtn: 'Highlight',
    isolatedHudExit: 'Show All Layers',
    measurementsHudCount: (count) => (count === 1 ? '1 item' : `${count} items`),
    shapeInfoBtn: 'Info',
    shapeInfoTitle: 'Shape & Polyline Info',
    shapeKinds: {
      POLYLINE: 'Polyline',
      POLYGON: 'Polygon',
      CIRCLE: 'Circle',
      ARC: 'Arc',
      ELLIPSE: 'Ellipse',
      SPLINE: 'Spline',
      SEGMENT: 'Segment',
    },
    shapeVerticesLabel: 'Vertices',
    shapeSegmentsLabel: 'Segments',
    shapeBoundsLabel: 'Bounds',
    shapeLayerLabel: 'Layer',
    shapeEdgesTitle: 'Edge Breakdown',
    shapeEdgeCol: '#',
    shapeLengthCol: 'Length',
    shapeAngleCol: 'Angle',
    shapeActionDistance: 'Measure Distance',
    shapeActionArea: 'Measure Area',
    shapeActionScale: 'Set as Scale',
    shapeActionRadius: 'Radius',
    shapeActionDiameter: 'Diameter',
    shapeRadiusLabel: 'Radius (R)',
    shapeDiameterLabel: 'Diameter (Ø)',
    shapeSweepAngleLabel: 'Arc Sweep',
    shapeIsolateLayer: 'Isolate',
    shapeHideLayer: 'Hide Layer',
    shapeShowLayer: 'Show Layer',
    aiSelectLineBtn: 'AI Pick',
    aiSelectLineTitle: 'AI Line & Polyline Selector',
    aiSelectPromptPlaceholder: 'Describe line, wall, duct, or room...',
    aiSelectTapAreaBtn: 'Tap Area',
    aiSelectTapAreaHint: 'Tap any crowded area on the canvas so AI picks the exact line',
    aiSelectRunBtn: 'Find',
    aiSelectNextAltBtn: 'Next Match',
    aiSelectConfidence: (pct) => `${pct}% confidence`,
    aiSelectNoMatch: 'No matching CAD line or polyline found nearby.',
    aiTracePathBtn: 'Trace Path',
    aiTracePathHint: 'Tap any segment of a broken polyline or room perimeter to trace & verify',
    aiTraceVerifying: 'AI verifying traced path...',
    aiTraceVerified: 'AI verified',
    aiTraceLocalOnly: 'Local pathfinder',
    shapeBridgedGaps: (count) => (count === 1 ? '1 bridged gap' : `${count} bridged gaps`),
    shapeToggleCloseLoop: 'Close Loop',
    shapeToggleOpenPath: 'Open Path',
    engineCadIndexing: (percent) => `Indexing CAD snap & shapes (${percent}%)...`,
    formatSvg: 'Vector SVG',
    formatSvgDesc: 'Layered CAD vector SVG with linetypes, reusable block definitions, and SHX glyph paths.',
    formatHtml: 'Offline HTML',
    formatHtmlDesc: 'Standalone interactive Quantities & HVAC Duct Schedules report (.html) — works offline in any browser & prints cleanly to PDF.',
    shxFontsTitle: 'SHX CAD Fonts',
    shxUploadBtn: 'Upload .shx',
    shxMissingHint: 'Missing .shx',
    shxLoadedLabel: 'SHX loaded',
    shxDeleteFont: 'Remove font',
    shxUploadSuccess: (name) => `SHX font loaded: ${name}`,
    shxUploadError: 'Could not read that .shx font file.',
    layoutsTabHint: 'Model & Paper Space layouts',
    compareRevisionBtn: 'Compare DWG',
    diffOverlayMode: 'Diff Overlay',
    diffBaseMode: 'Base Only',
    diffRevMode: 'Revision Only',
    diffAddedLabel: (count) => `+${count} Added`,
    diffRemovedLabel: (count) => `-${count} Removed`,
    diffUnchangedLabel: (count) => `${count} Unchanged`,
    diffAlignWorld: 'World Coords',
    diffAlignBounds: 'Fit Bounds',
    diffCloseBtn: 'Exit Diff',
    diffLoading: 'Comparing revision DWG...',
    diffError: 'Could not compare that revision file.',
    ductOrderBtn: 'Duct Order',
    ductOrderTitle: 'HVAC Duct Order & Buy Lengths',
    ductOrderSubtitle: 'Instant full-drawing duct length takeoff with double-wall ÷2 adjustment & waste allowance.',
    ductSystems: {
      SUPPLY: 'Supply',
      RETURN: 'Return',
      EXHAUST: 'Exhaust',
      FRESH: 'Fresh Air',
      FLEX: 'Flex Duct',
      MAIN_DUCT: 'Main Duct',
      OTHER: 'Other Layer',
    },
    ductWallModeLabel: 'Wall Deduction',
    ductWallModeAuto: 'Auto ÷2',
    ductWallModeCenterline: '2-Wall ÷2',
    ductWallModeRaw: 'Raw ×1',
    ductWasteLabel: 'Waste / Fittings',
    ductStickLenLabel: 'Section Length',
    ductNetLengthLabel: 'Net Duct Length',
    ductBuyLengthLabel: 'Buy Length',
    ductSticksCountLabel: 'Sections',
    ductIncludeAllLayers: 'All Layers',
    ductDuctLayersOnly: 'HVAC Ducts',
    ductCaptureRunsBtn: 'Add Runs to Quantities',
    ductExportCsvBtn: 'Export Order CSV',
    ductDoubleWallTag: '2-Wall ÷2',
    ductSingleLineTag: 'Single ×1',
    ductGiantCapturedNotice: (count, label) => `Giant duct run (${count} segs) added · ${label}`,
    ductRunsAddedNotice: (count) => `Added ${count} continuous giant duct runs to Quantities`,
    ductEmptyLayers: 'No HVAC duct layers detected yet — switch to "All Layers" to pick custom layers.',
    ductScaleBannerTitle: 'CAD Scale Ready',
    ductScaleBannerBody: 'Apply CAD 1:1 scale to get real meters/feet instead of pixels.',
    ductSelectAllBtn: 'Select All',
    ductSelectNoneBtn: 'Clear',
    hintDuctRun: 'Hover & click any duct to capture the full giant trunk line, or place points (+) and Finish',
    hintMobileDuctRun: 'Aim crosshair on duct to trace giant line, or tap +',
    hoverTapToMeasureDuct: 'Click to capture Giant Duct Run',
    ductSegmentsLabel: (count) => `${count} segs`,
    recognizedLineTag: 'LINE CHAIN',
    lineCapturedNotice: (segs, label) =>
      segs > 1 ? `Measured ${label} (${segs} segs)` : `Measured ${label}`,
    scaleLineAppliedNotice: (label) => `Scale line snapped to ${label}`,
    hoverTapToSetLineScale: 'Click line to set Scale',
    hoverTapToMeasureChain: 'Click to capture full line chain',
    toastAllOnLayerBtn: 'All on Layer',
    ductWidthShort: 'W',
    hoverTapToMeasureCenterline: 'Click to measure duct centerline',
    ductCenterlineCapturedNotice: (label, widthText) =>
      widthText ? `Centerline captured · ${label} (${widthText})` : `Centerline captured · ${label}`,
    snapGeometryEdgeSource: 'Edge Contrast',
    snapGeometryVecSource: 'CAD Centerline',
    aiSnapDuctsBtn: 'AI Snap Ducts',
    aiSnapDuctsScanning: 'AI Scanning Ducts...',
    aiDuctRunsAddedNotice: (count) => `AI snapped ${count} sized HVAC duct runs to Quantities`,
    aiDuctNoResults: 'No labeled HVAC duct runs detected in current view — zoom closer to ductwork.',
    hintGeometrySnap: 'Snap to Geometry ON: Hover double-wall ducts for high-contrast centerline snap & 1-click capture',
    ductTabLayers: 'By Layer',
    ductTabSizes: 'Sizes & m²',
    ductTabFittings: 'Fittings',
    ductSystemAll: 'All',
    ductIsolateSystemBtn: 'Isolate',
    ductShowAllSystemsBtn: 'Show All',
    ductTotalSheetAreaLabel: 'GI Sheet Area',
    ductGaugeShort: 'Gauge',
    ductSizeCalibrateHint: 'Apply scale to compute sheet metal m² & sticks.',
    ductNoSizesNotice: 'No duct segments match current filter.',
    ductTotalFittingsLabel: 'Fittings & Equip',
    ductNoFittingsNotice: 'No fittings detected for active system filter.',
    ductCountSimilarBtn: 'Select One, Count All',
    ductCountSimilarActive: 'Click Symbol on Plan...',
    ductSymbolMatchPrompt: 'Click any fitting, damper, or diffuser on the drawing to count every match across the plan',
    ductSymbolMatchFoundNotice: (count, label) => `Found ${count} matching "${label}" symbols across drawing`,
    ductSymbolMatchNoneNotice: 'No clear symbol cluster found at clicked point — click directly on a fitting or block.',
    ductHighlightOnCanvasBtn: 'Highlight',
    ductExportBomCsvBtn: 'Full BOM CSV',
    fittingKinds: {
      ELBOW_90: '90° Elbow',
      ELBOW_60: '60° Elbow',
      ELBOW_45: '45° Elbow',
      ELBOW_30: '30° Elbow',
      TEE: 'Tee / Branch',
      REDUCER: 'Reducer / Transition',
      END_CAP: 'End Cap',
      DAMPER: 'Damper (VCD/FD)',
      FLEX_CONN: 'Flex Connector',
      DIFFUSER: 'Diffuser / Grille',
      VAV_EQUIPMENT: 'VAV / Equipment',
      CUSTOM_SYMBOL: 'Matched Symbol',
    },
    colorNames: {
      '#00E5FF': 'Cyan',
      '#34D399': 'Emerald',
      '#FFB300': 'Amber',
      '#FB7185': 'Rose',
      '#A78BFA': 'Violet',
      '#F8FAFC': 'White',
    },
    units: {
      mm: { short: 'mm', name: 'Millimeters (mm)' },
      cm: { short: 'cm', name: 'Centimeters (cm)' },
      m: { short: 'm', name: 'Meters (m)' },
      in: { short: 'in', name: 'Inches (in)' },
      ft: { short: 'ft', name: 'Feet (ft)' },
    },
    areaUnits: {
      mm: 'mm²',
      cm: 'cm²',
      m: 'm²',
      in: 'in²',
      ft: 'ft²',
    },
    typeNames: {
      DISTANCE: 'Distance',
      ANGLE: 'Angle',
      AREA: 'Area Polygon',
      CURVE: 'Curve / Arc',
      NOTE: 'Note',
      CLEARANCE: 'Clearance',
    },
    sampleNotes: {
      livingRoom: 'Main Gallery Zone · Clear ceiling 3.20 m',
      referenceWall: 'Known Reference Wall = 5.00 m',
      detailBracket: 'M8 Mounting Flange Clearance',
    },
    aiScanViewBtn: 'AI Scan View',
    aiScanViewRunning: 'Scanning...',
    aiScanViewMatches: (count) => `${count} shapes`,
    aiAddAllShapesBtn: 'Add All to Quantities',
    aiScanFittingsBtn: 'AI Scan Fittings',
    aiScanFittingsRunning: 'AI Scanning...',
    aiFittingsFoundNotice: (count) => `AI recognized ${count} fittings & components in view`,
    ductSmartModeP2P: 'Smart P→P',
    ductSmartModeAuto: 'Auto 1-Tap',
    ductLengthAutoLabel: 'Length',
    ductWidthMmLabel: 'Width (mm)',
    ductHeightMmLabel: 'Height (mm)',
    ductDiameterMmLabel: 'Dia Ø (mm)',
    ductElevationMmLabel: 'Elev (mm)',
    ductShapeRect: 'Rect',
    ductShapeRound: 'Round',
    ductShapeFlex: 'Flex',
    ductAreaSqmLabel: 'GI Sheet',
    ductAiReadRunBtn: 'AI Read Run',
    ductAiReadingRun: 'Reading...',
    ductNotesPlaceholder: 'Notes (specs, insulation, damper, offset...)',
    ductVertexEventsTitle: 'Corners, Arcs, Offsets & Connections',
    ductArcDetectedTag: 'CAD Arc Elbow',
    ductMiterDetectedTag: 'CAD Miter Elbow',
    ductBranchSizeLabel: 'Branch Size',
    ductAngleDegLabel: 'Angle (°)',
    ductRadiusMmLabel: 'Radius R (mm)',
    ductOffsetDepthMmLabel: 'Offset (mm)',
    ductVertexNotePlaceholder: 'Vertex note (e.g. R=400, 45° offset)...',
    ductVertexTypes: {
      NONE: 'Point',
      ELBOW_ARC: 'Arc Elbow',
      ELBOW_90: '90° Elbow',
      ELBOW_60: '60° Elbow',
      ELBOW_45: '45° Elbow',
      ELBOW_30: '30° Elbow',
      OFFSET: 'Offset',
      TEE_CONNECTION: 'Connection / Tee',
      REDUCER: 'Reducer',
      DAMPER: 'Damper',
      DIFFUSER: 'Diffuser / Grille',
      VAV_EQUIPMENT: 'VAV / FCU Unit',
      END_CAP: 'End Cap',
    },
    ductEditDetailsBtn: 'Edit Duct Specs',
    ductUpdateRunBtn: 'Update Run',
    ductSavedNotice: (label) => `Duct saved · ${label}`,
    ductTabOrder: 'Order BOM',
    ductLayerSearchPlaceholder: 'Search layers...',
    ductDrawnRunsTitle: 'My Drawn Duct Runs',
    ductNoDrawnRunsNotice: 'Use the Duct Run tool to draw runs with size, elevation & fittings — they appear here automatically.',
    ductIncludeCadLabel: 'CAD Layers',
    ductIncludeDrawnLabel: 'Drawn Runs',
    ductGiSheetsTitle: 'Galvanized Steel Sheets (1.22 × 2.44 m)',
    ductSheetCountUnit: 'sheets',
    ductEstWeightLabel: 'Est. Weight',
    ductTotalSheetsLabel: 'GI Sheets',
    ductConsumablesTitle: 'Insulation, Hangers & Mounting',
    ductToggleInsulation: 'External Insulation (+5%)',
    ductToggleHangers: 'Hangers, TDC Flanges & Sealant',
    ductHangerSpacingLabel: 'Spacing',
    ductHangerSetsLabel: 'Trapeze Hangers',
    ductThreadedRodLabel: 'Threaded Rods',
    ductFlangeCornersLabel: 'TDC Flange Corners',
    ductSealantTubesLabel: 'Duct Sealant',
    ductFoilTapeLabel: 'Aluminum Foil Tape',
    ductFlexBoxesLabel: 'Flex Duct (10m Boxes)',
    ductAddCustomItemPlaceholder: 'Custom item (Access Door, Canvas)...',
    ductAddCustomBtn: 'Add',
    ductCopyOrderBtn: 'Copy Order',
    ductOrderCopiedBtn: 'Copied!',
    ductResetOverridesBtn: 'Reset',
    ductJumpToRunBtn: 'Locate on Plan',
    ductSourcesHeader: 'Included Sources',
    ductNoOrderItemsNotice: 'Select duct layers or draw Smart Duct runs to generate your purchase order.',
    ductPlaceStraight: 'Straight',
    ductPlaceElbowArc: 'Elbow Arc',
    ductPlaceReducer: 'Reducer',
    ductPlaceOffset: 'Offset',
    ductArcApexHint: 'Tap curve mid-apex or hover a CAD arc to snap 1-tap',
    ductArcSnappedNotice: 'Snapped to CAD Arc Elbow',
    ductReducerEndWidthLabel: 'End W (mm)',
    ductReducerEndHeightLabel: 'End H (mm)',
    ductReducerEndDiaLabel: 'End Ø (mm)',
    vertexDeletePointBtn: 'Delete Point',
    vertexDragOrMidpointHint: 'Drag any vertex, tap + on edge to insert, or Delete to remove',
    cadAutoScaleBadge: 'CAD Auto',
    cadChangeScaleBtn: 'Change Scale',
    ductBoxScanBtn: 'Box Scan',
    ductBoxScanExitBtn: 'Cancel Box',
    ductBoxScanHint: 'Drag a box over duct runs to pair double walls & extract sizes',
    ductFastScanAllLayersBtn: 'Fast Scan Layers',
    ductLayerSizeGroupTitle: 'Layer × Duct Size Breakdown',
    ductBoxScanSummaryNotice: (runs, paired, gaps) =>
      `Scanned ${runs} duct runs (${paired} double-wall paired, ${gaps} gaps bridged)`,
    ductSpecsShort: 'Specs',
    ductPlaceArcShort: 'Arc',
    ductPlaceReducerShort: 'Red',
    editBarAddMidBtn: '+ Mid',
    editBarDelPtBtn: '- Pt',
    editBarSegBtn: 'Seg',
    editBarAllPtsBtn: 'All',
    editBarMultiPtHint: 'Multi-select points',
    editBarSelectedCount: (count) => `${count} pts`,
    editBarStyleBtn: 'Style',
    editBarDuctShortBtn: 'Duct',
    ductElbowRadiusModeLabel: 'Elbow R',
    ductRadiusModeCenterline: 'Centerline R',
    ductRadiusModeHeel: 'Heel Radius',
    ductHeelRadiusMmLabel: 'Heel R (mm)',
    ductThroatRadiusMmLabel: 'Throat R (mm)',
    ductTargetRadiusPlaceholder: 'Target R (mm)',
    ductApplyHeelRadiusHint: 'Optional Heel R lock (R_Heel = R_CL + W/2)',
    ductTotalArcLengthLabel: 'Elbow Total Arc',
    ductHeelArcLengthLabel: 'Heel Arc',
    ductPickedArcTitle: 'Tap Arc to Set Elbow',
    ductPickedArcTapPrompt:
      'Tap between 2 straight ducts to snap an elbow between their endpoints, tap a CAD arc, or pick Start & End points',
    ductPickedArcRolePrompt: 'Choose which arc you tapped:',
    ductPickedArcRoleThroat: 'Throat',
    ductPickedArcRoleCenter: 'Center',
    ductPickedArcRoleHeel: 'Heel',
    ductPickedArcSecondWallHint: 'Tap other wall arc to confirm duct width',
    ductPickedArcNeedWidthHint: 'Enter duct Width (mm) or tap other wall arc to compute all 3 radii',
    ductPickedArcConfirmedWidth: (widthMm) => `Width confirmed: ${widthMm} mm`,
    ductPickedArcApplyBtn: 'Set Elbow',
    ductPickedArcClearBtn: 'Clear',
    ductRadiusSourcePickedFromDrawing: 'picked from drawing',
    ductAutoAlignBtn: 'Align Lines',
    ductAutoAlignNotice: (snapped, arcs) =>
      `CAD Align: ${snapped} point(s) snapped · ${arcs} elbow arc(s) fitted`,
    ductBridgeDetectedTag: '2-Pt Elbow Bridge',
    ductBridgeConnectedNotice: (sweepDeg, radiusMm) =>
      radiusMm
        ? `Connected 2 straight ducts with ${sweepDeg}° elbow (R=${radiusMm} mm)`
        : `Connected 2 straight ducts with ${sweepDeg}° elbow`,
    ductContinueEndpointTag: 'Continue',
    ductContinueEndpointNotice: (sizeText, groupName) => {
      const details = [sizeText, groupName].filter(Boolean).join(' · ');
      return details
        ? `Continuing from duct endpoint (${details})`
        : 'Continuing from duct endpoint';
    },
    ductContinueAnyPointTag: 'Cont / Branch',
    ductContinueAnyPointNotice: (sizeText, groupName) => {
      const details = [sizeText, groupName].filter(Boolean).join(' · ');
      return details
        ? `Continuing from line point (${details})`
        : 'Continuing from line point';
    },
    ductCfmLabel: 'CFM',
    ductVelocityLabel: 'Velocity',
    ductVelocityHighBadge: 'High Vel',
    ductBranchHereBtn: 'Branch From Here',
    ductBranchStartedNotice: (code) => `Branch ${code} started at tee — tap next point along branch`,
    ductVertexNextElLabel: 'Next Elevation ΔEL (mm)',
    ductRiserReadout: (riserM, elbows) => `Vertical Riser: +${riserM} m (${elbows} elbows)`,
    ductDownstreamSizeHint: 'Applies downstream from this vertex',
    ductTabCutList: 'Cut List',
    ductCutListStandardJointLabel: 'Std Joint',
    ductConnectorTdc: 'TDC Flange',
    ductConnectorSlipDrive: 'Slip & Drive',
    ductFabricationStraightTitle: 'Shop Straight Cut-List & Remnants',
    ductFabricationFittingsTitle: 'Fabricated Fittings & Turning Vanes',
    ductBranchTreeTitle: 'Branch Tree & Airflow Rollup',
    ductFullJointsShort: 'Full Joints',
    ductCutRemnantsShort: 'Cut Pieces',
    ductTurningVanesShort: 'Turning Vanes',
    ductTdcCornersShort: 'TDC Corners',
    ductCleatsShort: 'Cleats',
    ductGasketShort: 'Gasket',
    ductCopyCutListBtn: 'Copy Cut List',
    ductExportCutListCsvBtn: 'Export Cut CSV',
    ductZoneNetworkBtn: 'Zone Network',
    ductZoneNetworkHint: 'Drag box across a zone to capture linked trunks, branches, arcs & CFM tags.',
    ductZoneNetworkSuccessNotice: (trunks, branches, tees, cfmCount) =>
      `Zone Network: ${trunks} trunk(s), ${branches} branch(es), ${tees} tee(s)${cfmCount > 0 ? `, ${cfmCount} CFM tags` : ''}`,
    ductZoneNetworkEmptyNotice: 'No connected duct network found inside that zone.',
    ductStopCrossLinesLabel: 'Stop @ Cross Lines',
    ductSnapToStopBtn: 'To Stop Line',
    ductCaptureBoundedSegBtn: 'Snap Segment',
    ductStopLineBadge: 'Stop Line',
    ductOffsetStopBadge: 'Offset Step',
    ductEndCapStopBadge: 'End Cap Stop',
    ductDamperStopBadge: 'Damper / Seam',
    ductCrossWallStopBadge: 'Cross Line',
    ductLineInfoTitle: 'Duct Line Info',
    ductLineLayerLabel: 'Layer',
    ductLineSizeLabel: 'Size',
    ductLineSegTotalLabel: 'Seg / Run',
    ductLineTagsLabel: 'CAD Tags',
    ductLineAheadLabel: 'Ahead',
    ductLineAutoFillHint: 'Click/tap line to snap centerline & auto-fill specs',
    ductSizeSourceTag: 'CAD Tag',
    ductSizeSourceWall: 'Wall Span',
    ductSizeSourceManual: 'Manual',
    nudgeVertexTitle: 'Nudge',
    nudgeStepFine: '1px',
    nudgeStepCoarse: '5px',
    touchHoldAimHint: 'Tap to place · Hold & slide for loupe aim · Swipe to pan',
    mouseDirectAimHint: 'Move cursor to aim · Click to place · Arrows nudge active point',
    smartDuctStripTitle: 'Smart Detect',
    smartToggleLines: 'Lines',
    smartToggleSymbols: 'Symbols',
    smartToggleTags: 'Tags',
    smartAiAssistBtn: 'AI Assist',
    smartAiAssistRunning: 'Scanning...',
    smartAutoProfileLabel: 'Auto Profile',
    smartLockedProfileLabel: 'Profile Locked',
    smartTraceLineBtn: 'Trace Full Line',
    smartTraceLineBranchesBtn: 'Line + Branches',
    smartCountMatchingBtn: (count) => `Count All (${count})`,
    smartAttachSymbolsBtn: (count) => `Attach (${count})`,
    smartAttachRunBtn: 'Attach to Run',
    smartAttachedNotice: (count) => `Attached ${count} detected HVAC symbol(s) to duct run`,
    smartTracedBranchesNotice: (mainSegs, branchCount, attachedCount) =>
      `Traced main run (${mainSegs} segs) + ${branchCount} branch(es)${attachedCount > 0 ? ` · ${attachedCount} symbol(s) attached` : ''}`,
    smartProfileSwitchedNotice: (shapeLabel) => `Auto profile → ${shapeLabel}`,
    smartAiOverlayNotice: (lines, symbols) => `AI Assist detected ${lines} duct line(s) & ${symbols} symbol(s)`,
    smartShapeShort: {
      RECTANGULAR: 'RECT',
      ROUND: 'ROUND',
      FLEX: 'FLEX',
    },
    smartSymbolLabels: {
      DIFFUSER: 'Diffuser',
      VAV: 'VAV Box',
      FCU: 'FCU Unit',
      DAMPER: 'Damper',
      REDUCER: 'Reducer',
      TEE: 'Branch Tee',
    },
    ductSnapModeLabel: 'Duct Snap',
    ductSnapStraight: 'Straight 90°',
    ductSnapFree: 'No Snap',
    ductSnapCad: 'CAD Snap',
    ductSnapFreeShort: 'No Snap',
    ductSnapStraightShort: '90°/45°',
    ductSnapCadShort: 'CAD',
    ductTargetLayersLabel: 'Target Layers',
    ductTargetLayersAllVisible: 'All Visible',
    ductTargetLayersAutoDuct: 'Duct Layers',
    ductTargetLayersActiveCount: (count) => `${count} layer${count === 1 ? '' : 's'}`,
    ductTargetLayersHint: 'Restrict DUCT snap, elbow & trace detection to selected CAD layers',
    ductTargetLayersNoneMatch: 'No HVAC duct layers matched automatically',
    ductPickLayerFromDrawingBtn: 'Pick from Blueprint',
    ductPickLayerPrompt: 'Click any duct line on the blueprint to detect its layer',
    ductPickLayerCancel: 'Cancel Pick',
    ductLayerPickedNotice: (name) => `Duct layer detected: ${name}. Tool restricted to this layer!`,
    ductTargetThisLayerBtn: 'Lock to this Layer',
    ductLineInfoCollapseBtn: 'Collapse Details',
    ductLineInfoExpandBtn: 'Expand Duct Details',
    ductReducerNextSizeBtn: 'Reducer → Next Size',
    ductReducerNextSizeShort: '→ Next Size',
    ductReducerContinuedNotice: (sizeText) =>
      sizeText
        ? `Saved run at reducer — continue drawing ${sizeText}`
        : 'Saved run at reducer — enter new duct size & continue',
    ductReducerRecordedHint: 'Reducer point added — enter next size or continue drawing',
    ductReducerEndShapeLabel: 'Next Shape',
    ductMainLineNameLabel: 'Main Line Name',
    ductMainLineNamePlaceholder: 'e.g. Main Supply Trunk AHU-1',
    ductInsideSegmentsTitle: 'Segments Inside Main Line',
    ductSegmentPrefix: 'Seg',
    ductSegModeNormal: 'Normal',
    ductSegModeAi: 'AI Read',
    ductSegNameLabel: 'Segment Name',
    ductSegNamePlaceholder: 'e.g. Zone A / Before VAV-01',
    ductSegInfoLabel: 'Info / Notes',
    ductSegInfoPlaceholder: 'e.g. 25mm insulated · motorized damper',
    ductSegAiReadBtn: 'AI Read Segment',
    ductSegAiReadingBtn: 'Reading Seg...',
    ductSegCadFillBtn: 'Auto CAD Tags',
    ductSegResetBtn: 'Use Main',
    ductAiReadAllSegmentsBtn: 'AI Read All',
    ductSegSourceManual: 'Normal',
    ductSegSourceAi: 'AI',
    ductSegSourceCad: 'CAD',
    ductSegInheritDefault: 'Main Specs',
    ductSegCadNoTagNotice: 'No CAD size or text tag found near this segment',
    quantitiesTotalGiArea: 'Total GI Sheet',
    quantitiesTotalFittings: 'Elbows, Offsets & Fittings',
    quantitiesMainLineBaseLabel: 'Main Line Specs',
    quantitiesPointsFittingsTitle: 'Points, Elbows & Offsets',
    quantitiesAddPointBtn: '+ Add Point',
    quantitiesOpenOnCanvasBtn: 'Edit on Plan',
    quantitiesMainLineExpandBtn: 'Details',
    quantitiesSystemLabel: 'System',
    quantitiesExpandSummary: (pts, segs, fittings) =>
      `${pts} pts · ${segs} segs${fittings > 0 ? ` · ${fittings} fittings` : ''}`,
    quantitiesSearchPlaceholder: 'Search line, 800x400, Supply, 22ga, >5m...',
    quantitiesFilterAll: 'All',
    quantitiesFilterDucts: 'Ducts',
    quantitiesFilterOther: 'Other',
    quantitiesExpandAllBtn: 'Expand all',
    quantitiesCollapseAllBtn: 'Collapse all',
    quantitiesSplitSegBtn: '+ Split Pt',
    quantitiesSegCadBtn: 'CAD',
    quantitiesQuickAddOffset: '+ Offset',
    quantitiesQuickAddElbow90: '+ 90°',
    quantitiesQuickAddElbowArc: '+ Arc',
    quantitiesQuickAddReducer: '+ Red',
    quantitiesQuickAddDamper: '+ Damper',
    quantitiesOffsetTravelLabel: 'Travel',
    quantitiesOffsetRunLabel: 'Run',
    quantitiesNoMatches: 'No measurements match your search or filter.',
    ductOrderPointsFittingsLabel: 'Linked Points & Fittings',
    ductEditLineBtn: 'Edit Info',
    ductLayerLinkedRunsLabel: 'Editable Lines on Layer',
    ductLayerCaptureToEditBtn: 'Capture Lines to Edit',
    ductLayerNoCapturedRunsHint: 'No captured editable runs on this DWG layer yet. Capture this layer to edit its sizes, offsets, elbows, and segments.',
    ductActiveZoneTitle: (fromPt, toPt, segNum) =>
      `Active Zone · P${fromPt} → P${toPt} (S${segNum})`,
    ductActiveZoneSpanLabel: 'This Span',
    ductAutoReducerOnChangeLabel: 'Auto Reducer',
    ductZoneNamePlaceholder: 'Zone name (optional)...',
    ductSplitNewLineHint: 'Or split into separate downstream run',
    ductDimUnitLabel: 'Input Unit',
    ductWidthUnitLabel: (u) => `Width (${u})`,
    ductHeightUnitLabel: (u) => `Height (${u})`,
    ductDiameterUnitLabel: (u) => `Dia Ø (${u})`,
    ductElevationUnitLabel: (u) => `Elev (${u})`,
    ductReducerStartGroupLabel: 'Start Size (W1 × H1)',
    ductReducerEndGroupLabel: 'End Size (W2 × H2)',
    ductReducerStartWidthUnitLabel: (u) => `W1 (${u})`,
    ductReducerStartHeightUnitLabel: (u) => `H1 (${u})`,
    ductReducerStartDiaUnitLabel: (u) => `Ø1 (${u})`,
    ductReducerEndWidthUnitLabel: (u) => `W2 (${u})`,
    ductReducerEndHeightUnitLabel: (u) => `H2 (${u})`,
    ductReducerEndDiaUnitLabel: (u) => `Ø2 (${u})`,
    ductOffsetDepthUnitLabel: (u) => `Offset (${u})`,
    ductReducerAlignLabel: 'Level Align',
    ductAlignMiddle: 'Middle',
    ductAlignFlatTop: 'Flat Top',
    ductAlignFlatBottom: 'Flat Bottom',
    ductAlignMiddleShort: 'MID',
    ductAlignFlatTopShort: 'FOT',
    ductAlignFlatBottomShort: 'FOB',
    ductEccentricSideLabel: 'Cheek',
    ductSideCenter: 'Center',
    ductSideLeft: 'Left',
    ductSideRight: 'Right',
    ductElRefLabel: 'Ref',
    ductElRefCl: 'CL',
    ductElRefBop: 'BOP',
    ductElRefTop: 'TOP',
    ductOffsetDropLabel: 'Offset Down ↓',
    ductOffsetRiseLabel: 'Offset Up ↑',
    ductOffsetLateralLabel: 'Lateral ↔',
    ductOffsetUpName: 'Offset Up',
    ductOffsetDownName: 'Offset Down',
    ductElbowName: 'Elbow',
    ductOffsetSlantLabel: '3D Len',
    ductOffsetElbowsLabel: (deg) => `2×${deg}° Elbows`,
    ductOffsetAutoSyncedHint: 'Auto from ΔEL',
    ductReducerTwoWaySyncHint: '2-way synced with reducer & next seg',
    ductQuickChipsTitle: 'Segments',
    ductSegKindLabel: 'Seg Type',
    ductSegKindStraight: 'Straight',
    ductSegKindReducer: 'Reducer',
    ductSegKindOffset: 'Offset',
    ductAutoTag: 'Auto',
    ductAutoReducerToast: (segLabel, fromSize, toSize) =>
      `${segLabel} auto-detected as Reducer (${fromSize} → ${toSize})`,
    ductAutoOffsetToast: (segLabel, depthText) =>
      `${segLabel} auto-detected as Offset (${depthText})`,
    measureHeelWidthLabel: 'W (Heel)',
    measureSegLevelLabel: 'Lvl / EL',
    measureSegSizeLabel: 'Size (W×H)',
    measureGeneralFittingBadgeLabel: 'Auto Fitting',
    quantitiesExportHtml: 'Offline HTML',
    quantitiesWideViewBtn: 'Wide Table',
    quantitiesCompactViewBtn: 'Compact',
    quantitiesCatStraight: 'Straight',
    quantitiesCatReducer: 'Reducer',
    quantitiesCatOffset: 'Offset',
    quantitiesCatElbow: 'Elbow',
    quantitiesCatFittings: 'Fittings',
    quantitiesLocateBtn: 'Locate on plan',
    quantitiesEditItemBtn: 'Edit',
    quantitiesColorLabel: 'Color',
    quantitiesBreakdownTitle: 'Run Breakdown',
    quantitiesOffsetDirLabel: 'Offset Direction',
    quantitiesOffsetAngleLabel: 'Elbow Angle',
    quantitiesHtmlStraightSchedule: 'Straight Ducts Schedule',
    quantitiesHtmlReducerSchedule: 'Reducers & Transitions Schedule',
    quantitiesHtmlOffsetSchedule: 'Offsets Schedule',
    quantitiesHtmlElbowSchedule: 'Elbows & Fittings Schedule',
    ductPickLeaderBtn: 'Pick Tag / Arrow',
    ductPickLeaderShortBtn: 'Tag / Arrow',
    ductPickLeaderActiveHint: 'Tap an arrow/tag with the crosshair OR drag a square around exact W×H / EL / CFM text to feed the duct tool.',
    ductPickLeaderBoxBadge: 'Read Inside Box',
    ductPickLeaderReadingAi: 'Reading tag...',
    ductPickLeaderAppliedToast: (summary: string) => `Fed from tag: ${summary}`,
    ductPickLeaderAppliedForwardToast: (fromPointNum: number, summary: string) =>
      `Applied from P${fromPointNum} onward: ${summary}`,
    ductPickLeaderSelectSegmentFirstToast:
      'Select a segment first to apply an arrow tag while editing a saved run.',
    ductActiveZoneForwardHint: 'Forward tag active until changed',
    ductPickLeaderNoTagToast: 'No duct size, elevation, or flow (CFM / L/s) tag found at that location.',
    ductLeaderTagBadge: 'Leader Tag',
    measurePickTextBtn: 'Read Text',
    measurePickTextShort: 'Read',
    measurePickTextActiveHint: 'Tap drawing text/arrow OR drag a box around text (e.g. duct 30830) to add info.',
    measurePickTextReading: 'Reading text...',
    measurePickTextAppliedToast: (summary: string) => `Added info: ${summary}`,
    measurePickTextNoTextToast: 'No readable text found at that location.',
    measureDraftInfoBadge: (label: string) => `Info: ${label}`,
    measureClearDraftInfoAria: 'Clear captured info',
    measureReadSplitReducerOffsetToast: (redSummary, offSummary) =>
      `Split pieces: Reducer (${redSummary}) + Offset (${offSummary})`,
    measureReadTargetSelectedBadge: 'Selected Piece',
    measureReadTargetNextBadge: 'Next Line',
    measureReadAdvanceNextBtn: 'Next Piece',
    ductLineApplyBtn: 'Fill Duct Tool',
    ductFlowUnitLabel: 'Flow',
    ductFlowLpsShort: 'L/s',
    ductFlowCfmShort: 'CFM',
    ductQuickEditCloseLabel: 'Close segment editor',
    ductQuickEditDoneBtn: 'Done',
    hintClearance: 'Sweep between duct outer face and walls to measure true gap · Click to save line',
    hintMobileClearance: 'Tap or hold-drag to snap laser clearance',
    clearanceModeAuto: 'Auto Laser',
    clearanceModeCross: '4-Way Cross',
    clearanceModePick: 'Pick Start',
    clearancePickPrompt: 'Click start point (or edge) to begin',
    clearancePickTargetHint: 'Move to end point or wall, then click to save',
    clearanceUnlockBtn: 'Unlock',
    clearanceNoTargetHint: 'Move between duct outer face and wall',
    clearanceSavedNotice: (gapText) => `Clearance saved · ${gapText}`,
    clearanceLockedNotice: (label) => `Reference locked: ${label}`,
    clearanceAxisDirLabels: {
      AUTO_SHORTEST: 'Min',
      N: 'N',
      S: 'S',
      E: 'E',
      W: 'W',
    },
    clearanceAxisLockLabels: {
      AUTO: 'Auto',
      H: 'H ↔',
      V: 'V ↕',
    },
    clearanceSnapBtn: 'Edge Snap',
    clearanceSnapOffBtn: 'Free Aim',
    clearanceAnchorPointBtn: 'Point',
    clearanceAnchorEdgeBtn: 'Slide Edge',
    clearancePointLockedNotice: 'Start point locked · Click end point',
    clearanceSurfaceNames: {
      DUCT_OUTER: 'Duct Outer',
      CAD_WALL: 'Wall',
      CAD_OBJECT: 'Object',
      RASTER_EDGE: 'Plan Edge',
      MANUAL: 'Point',
    },
    clearanceRulePresetLabel: 'Rule',
    clearanceRulePresetNames: {
      WALL_DUCT: 'Wall ↔ Duct (100mm)',
      DUCT_DUCT: 'Duct ↔ Duct (150mm)',
      ACCESS_SIDE: 'Service Access (400mm)',
      VERTICAL_Z: 'Vertical / Slab (150mm)',
      CUSTOM: 'Custom Limit',
    },
    clearanceRuleShortNames: {
      WALL_DUCT: 'Wall 100',
      DUCT_DUCT: 'Duct 150',
      ACCESS_SIDE: 'Access 400',
      VERTICAL_Z: 'Vert 150',
      CUSTOM: 'Custom',
    },
    clearanceSaveAllBtn: 'Save All',
    clearanceAutoAuditBtn: 'Auto-Audit',
    clearanceSlabElLabel: 'Slab EL',
    clearanceSlabElPlaceholder: 'Soffit mm',
    clearanceFixNoteLabel: 'Fix Note',
    clearanceFixNotePlaceholder: 'Add site fix note...',
    clearanceZClashLabel: 'Z-CLASH',
    clearanceZGapLabel: 'Z Gap',
    clearanceSavedAllNotice: (count) => `Saved ${count} clearance sides`,
    clearanceAuditDoneNotice: (savedCount, clashCount) =>
      clashCount > 0
        ? `Audit complete · ${savedCount} clearances (${clashCount} clashes)`
        : `Audit complete · ${savedCount} clearances verified`,
    clearanceAuditEmptyNotice: 'Draw or trace ducts first to run Clearance Auto-Audit',
    quantitiesFilterClearance: 'Clearances',
    quantitiesClearanceGapTag: 'GAP',
    pwaInstallBtn: 'Install App',
    pwaInstallModalTitle: 'Install ScaleMeter on Android',
    pwaInstallSubtitle: 'Instant full-screen field app · Zero browser bars · Works offline',
    pwaInstallNowBtn: 'Install Now (1-Tap)',
    pwaInstallStep1Android: '1. Tap the Chrome / Edge menu (⋮) in the top corner.',
    pwaInstallStep2Android: '2. Choose "Install app" or "Add to Home screen" for a native icon.',
    pwaInstallOfflineTitle: 'Built for Android Field Work',
    pwaInstallOfflinePoints: [
      'Full offline PDF, DWG/DXF & image measurement stored locally',
      'Hardware Back button steps out of panels before exiting',
      'Direct Android share & Documents/ScaleMeter offline HTML/CSV export',
    ],
    pwaApkBuildNote: 'Native APK builds are packaged via Capacitor Android (npm run cap:sync or GitHub Actions).',
    pwaIosInstallBody: 'Tap the Share button in Safari, then choose "Add to Home Screen" for full-screen offline CAD measurement.',
    pwaAndroidChromeHint: 'Tap the Chrome menu (⋮) and select "Install app" or "Add to Home screen" to use offline in the field.',
    offlineBannerText: 'Offline Mode · Local projects, DWG/PDF tools, and exports remain ready.',
    shareBtn: 'Share',
    androidSavedToDocumentsNotice: (file) => `Saved to Documents/ScaleMeter/${file}`,
    androidSharedNotice: (file) => `Shared ${file}`,
    ductLineCounterBadge: (lineNum, startedCount, isStarted) =>
      isStarted
        ? `Line #${lineNum} · ${startedCount} started`
        : `Next #${lineNum} · ${startedCount} saved`,
    ductOptionGroupLabel: 'Option Group',
    ductOptionGroupPlaceholder: 'Auto own group (or enter Zone / AHU)...',
    ductOptionGroupOwnBtn: 'Own Group',
    ductExportStatusAll: 'All',
    ductExportStatusPending: 'Not Done',
    ductExportStatusExported: 'Done',
    ductExportProgressLabel: (exported, total) => `${exported}/${total} done`,
    ductOrderRemainingOnlyBtn: 'Remaining Only',
    ductExportStatusDoneBadge: 'Done',
    ductExportStatusPendingBadge: 'Not Done',
    ductMarkExportedBtn: 'Mark Done',
    ductResetPendingBtn: 'Mark Not Done',
    ductMarkGroupDoneBtn: 'Mark Group Done',
    ductResetGroupPendingBtn: 'Reset Group',
    ductResetAllPendingBtn: 'Reset All Not Done',
    ductSmartNameGroupsBtn: 'Smart Name All',
    ductSmartNameGroupsTitle: 'Smart Auto-Name All Groups',
    ductSmartStrategyAuto: 'Smart Auto',
    ductSmartStrategySysSize: 'System + Size',
    ductSmartStrategySplitOwn: 'Own Group / Line',
    ductSmartStrategyPrefix: 'Custom Prefix',
    ductSmartPrefixPlaceholder: 'Prefix (e.g. Zone, Floor-1)...',
    ductApplySmartNamesBtn: 'Apply Names',
    ductSmartNamesAppliedToast: (groupCount) => `Smart-named ${groupCount} option group(s)`,
    ductMarkedExportedToast: (count) => `Marked ${count} duct line(s) as Done`,
    ductRenameGroupPlaceholder: 'Group name...',
    ductMoveToGroupLabel: 'Group',
    ductExportedFilterEmptyNotice: 'No duct runs match the current status filter.',
    ductExportSelectAllBtn: 'All',
    ductExportSelectNoneBtn: 'None',
    ductExportSelectNotDoneBtn: 'Not Done',
    ductExportSelectDoneBtn: 'Done',
    ductExportSelectedCountLabel: (selected, total) => `Selected ${selected} / ${total} lines`,
    ductMarkSelectedDoneBtn: 'Mark Selected Done',
    ductMarkSelectedNotDoneBtn: 'Mark Selected Not Done',
    ductExportHtmlBtn: 'Export HTML',
    ductGuidelineTitle: 'Duct Gauge Guideline (SMACNA 0.50m–1.25m)',
    ductGuidelineSubtitle: 'Set max duct size (m) to SMACNA gauge & sheet width/length for exact kg weight.',
    ductGuidelinePresetSmacna: 'SMACNA Std',
    ductGuidelinePresetMetric: '0.50m–1.25m',
    ductGuidelinePresetHeavy: 'Heavy 0.5–1.25m',
    ductGuidelineResetBtn: 'Reset',
    ductGuidelineAddRuleBtn: 'Add Rule',
    ductGuidelineMaxSizeMLabel: 'Max Size (m)',
    ductGuidelineGaugeLabel: 'Gauge',
    ductGuidelineUpperGaugeLabel: 'Above Max Gauge',
    ductGuidelineSheetWidthLabel: 'Sheet Width (m)',
    ductGuidelineSheetLengthLabel: 'Sheet Length (m)',
    ductGuidelineWeightChartBtn: 'SMACNA Weight Chart (26–16 Ga)',
    ductGuidelineOpenBtn: 'Duct Guideline',
    ductTabGuideline: 'Guideline',
    ductCadToolsToggleBtn: 'CAD Scan Tools',
    ductGuidelineRangeCol: 'Size Range (m)',
    ductGuidelineThickCol: 'Thick',
    ductGuidelineKgPerSqMCol: 'kg/m²',
    ductGuidelineKgPerSheetCol: 'kg/Sheet',
    quantitiesTotalGiWeight: 'Est. GI Weight',
    quantitiesGroupFlat: 'Flat',
    quantitiesGroupSystem: 'System',
    quantitiesGroupShape: 'Shape',
    quantitiesGroupGauge: 'Gauge',
    quantitiesGroupPage: 'Page',
    quantitiesGroupStatus: 'Status',
    quantitiesSortSize: 'Size ↓',
    quantitiesSortPage: 'Page',
    quantitiesViewRunsBtn: 'Lines & Runs',
    quantitiesViewMatrixBtn: 'Size & Gauge Matrix',
    quantitiesResetFiltersBtn: 'Reset Filters',
    quantitiesSearchMatchCount: (shown: number, total: number) => `${shown} of ${total}`,
    ductGuidelinePresetShopWidth: 'Width W Rule',
    ductJointingWeightLabel: 'Jointing (kg)',
    ductNetWeightLabel: 'Net Weight',
    ductTotalWeightLabel: 'Total Weight',
    ductShopWidthTableTitle: 'Gauge from Width W (mm)',
    ductCalcTitle: 'Area & Weight Calculator',
    ductCalcFittingLabel: 'Fitting Type',
    ductCalcAddToListBtn: 'Add to List',
    ductCalcClearListBtn: 'Clear',
    ductCalcBatchListTitle: 'Calculated Items',
    ductCalcFittingNames: {
      STRAIGHT: 'Straight',
      ELBOW: 'Elbow',
      REDUCING_ELBOW: 'Reducing elbow',
      REDUCER: 'Reducer',
      DROP_NECK: 'Drop neck',
      END_CAP: 'End cap',
      OFFSET: 'Offset',
      TRANSITION: 'Transition',
      TEE: 'Tee',
      RADIUS_TEE: 'Radius tee',
    },
    settingsPanelTitle: 'Workspace Settings',
    settingsOpenBtnLabel: 'Settings',
    settingsSearchPlaceholder: 'Search settings (e.g. snap, dark, gauge, mm)...',
    settingsNoMatches: 'No settings match your search.',
    settingsClearSearchBtn: 'Clear Search',
    settingsTabDisplay: 'Display & CAD',
    settingsTabSnapDraw: 'Snap & Draw',
    settingsTabHvac: 'Duct & Sheet',
    settingsTabGeneral: 'General & Units',
    settingsGroupSheetAppearance: 'Sheet Theme & Crispness',
    settingsGroupOverlays: 'Annotations & Overlays',
    settingsGroupLineStyle: 'Default Line Appearance',
    settingsGroupPrecisionSnap: 'Precision Snapping',
    settingsGroupDrawingFlow: 'Drawing Workflow',
    settingsGroupToolDefaults: 'Tool Defaults',
    settingsGroupDuctSpecs: 'Duct Size & Gauge Standard',
    settingsGroupSheetDimensions: 'GI Sheet / Coil Dimensions',
    settingsGroupLocaleUnits: 'Language & Plan Units',
    settingsGroupCalibrationScope: 'Multi-Page Calibration',
    settingsGroupActionsReset: 'Shortcuts & Reset',
    settingsDescSheetTheme: 'Switch between Crisp Paper and Dark CAD blueprint mode.',
    settingsDescCadWeight: 'Enhance thin CAD/DWG vector lines for easier reading.',
    settingsDescLabels: 'Display dimension pills and labels over drawn lines.',
    settingsDescLabelSize: 'Make measurement callouts smaller and clearer over tight details.',
    settingsDescSegmentEdges: 'Show length on each individual segment of polylines and ducts.',
    settingsDescHighlightShapes: 'Highlight CAD polylines and duct geometry under hover cursor.',
    settingsDescSnapEnabled: 'Magnetic snapping to CAD endpoints, corners, and midpoints.',
    settingsDescGeometrySnap: 'Snap directly onto CAD vector geometry, walls, and centerlines.',
    settingsDescOrtho: 'Lock drawing movement strictly horizontal or vertical (90°).',
    settingsDescCommonAngleSnap: 'Soft magnetic snap to 45° diagonals and 90° cardinals within your sensitivity thresholds.',
    settingsDescChainMode: 'Automatically start the next line at the previous endpoint.',
    settingsDescHoverMeasure: 'Preview line lengths and clearances live while aiming.',
    settingsDescDuctSnapMode: 'Default automatic fitting behavior between drawn duct points.',
    settingsDescClearanceMode: 'Laser clearance detection mode between duct face and walls.',
    settingsDescDuctDimUnit: 'Preferred unit for typing duct width, height, and elevations.',
    settingsDescApplyAllPages: 'Copy newly calibrated blueprint scale to all pages in PDF.',
    settingsOpenFullGuidelineBtn: 'Open Gauge Rules & Fitting Calculator',
    settingsOpenShortcutsBtn: 'View Keyboard Shortcuts',
    settingsResetDefaultsBtn: 'Reset Display & Snap Defaults',
    settingsResetDoneNotice: 'Display & drawing settings restored to defaults.',
    settingsResetTabBtn: 'Reset Tab',
    settingsSearchMatchCount: (count) => `${count} ${count === 1 ? 'setting matches' : 'settings match'}`,
    settingsCustomizedCount: (count) => `${count} customized`,
    settingsAllDefaultLabel: 'Standard presets active',
    settingsLivePreviewLabel: 'Live Canvas Preview',
    guidelineSubTabRules: 'Gauge Rules',
    guidelineSubTabWeights: 'Sheet & Weights',
    guidelineSubTabCalculator: 'Calculator',
    quantitiesSettingsBtn: 'Settings',
    quantitiesSettingsTitle: 'Table Organization & Filters',
    quantitiesSettingsSortLabel: 'Sort Rows',
    quantitiesSortDefault: 'Order Drawn',
    quantitiesSortLength: 'Length ↓',
    quantitiesSortGiArea: 'GI Area ↓',
    quantitiesSortWeight: 'Weight ↓',
    quantitiesSortName: 'Name A–Z',
    quantitiesShowBreakdownLabel: 'Row Detail',
    quantitiesShowBreakdownOn: 'Detailed',
    quantitiesShowBreakdownOff: 'Compact',
    quantitiesTabMainLine: 'Line Info',
    quantitiesTabSegments: 'Segments',
    quantitiesTabPoints: 'Points & Fittings',
    quantitiesStrokeWidthLabel: 'Line Thickness',
    quantitiesDoneEditingBtn: 'Done',
    quantitiesReturnToTableBtn: 'Back to Quantities',
    quantitiesJumpHintText: 'Click any line or piece to jump on drawing',
    quantitiesJumpSegmentTitle: 'Jump to segment on drawing',
    quantitiesJumpPointTitle: 'Jump to point on drawing',
    fittingsNavSearchPlaceholder: 'Search fittings, sizes, or runs...',
    fittingsCatAll: 'All',
    fittingsCatElbow: 'Elbows',
    fittingsCatOffsetReducer: 'Reducers & Offsets',
    fittingsCatTeeBranch: 'Tees & Branches',
    fittingsCatDamperTerm: 'Dampers & Terms',
    fittingsCatCapSymbol: 'Caps & Symbols',
    fittingsPrevBtn: 'Prev',
    fittingsNextBtn: 'Next',
    fittingsClearFocusBtn: 'Clear',
    fittingsOpenCalcBtn: 'Area & Weight Calc',
    fittingsCadGroupsHeading: 'Detected & Order Fittings',
    fittingsDrawnHeading: 'Drawn Run Fittings',
    fittingsExpandInstances: 'Items',
    fittingsJumpToBtn: 'Locate',
    fittingsPrevRunPointBtn: 'Prev Fitting',
    fittingsNextRunPointBtn: 'Next Fitting',
    minClearanceLabel: 'Min Gap',
    clearancePassLabel: 'PASS',
    clearanceWarnLabel: 'TIGHT',
    clearanceClashLabel: 'CLASH',
    clearanceDeficitText: (deficitText) => `-${deficitText} short`,
    clearanceMarginText: (marginText) => `+${marginText} margin`,
    clearanceFilterAll: 'All Gaps',
    clearanceFilterClash: 'Clash',
    clearanceFilterWarn: 'Tight',
    clearanceFilterPass: 'Pass',
    settingsDescMinClearance: 'Minimum required gap in mm used to flag Pass, Tight (+20%), and Clash.',
    ductFrictionLabel: 'Friction',
    ductEqDiaLabel: 'Eq. Ø',
    ductAspectAlertLabel: 'AR > 4:1',
    ductInsulLabel: 'Insul',
    ductWeightShort: 'Weight',
    ductSheetsShort: 'Sheets',
    ductHudMoreDetailsBtn: 'More Controls',
    ductHudShowLessBtn: 'Compact',
    ductInsulationLabel: 'External Duct Insulation',
    ductInsulationThicknessLabel: 'Insulation Thickness (mm)',
    settingsDescDuctInsulation: 'Calculate outer insulation wrap area (m²) accounting for thickness.',
    ductCalcAddToProjectBtn: 'Add to Project Order',
    ductCalcAddBatchToProjectBtn: 'Add All to Project Order',
    ductCalcAddedNotice: (count) => `Added ${count} item(s) to Project Duct Order`,
    ductCalcTakeoffSourceTag: 'Calc',
    measureModeP2P: 'Point-to-Point',
    measureModeArc: 'Arc / Radial',
    measureModeAuto: 'Auto Pick',
    measureFinishBtn: 'Finish',
    measureSegmentStraightShort: 'Line',
    measureSegmentArcShort: 'Arc Seg',
    measureArcMethodAuto2Pt: 'Smart 2-Pt',
    measureArcMethod90: '90° Heel',
    measureArcMethod180: '180° Half',
    measureArcMethod3Pt: '3-Pt',
    measureArcFlipBtn: 'Flip',
    measureArcStepHint: (step, method = 'AUTO_2PT') =>
      method === 'THREE_PT'
        ? step === 0
          ? 'Tap any CAD arc/circle or click Arc Start (1/3)'
          : step === 1
            ? 'Click a point along the curve (2/3)'
            : 'Click Arc End (3/3)'
        : step === 0
          ? 'Tap CAD arc/circle or click Tip 1 of elbow / half-circle (1/2)'
          : 'Click Tip 2 to finish arc · Press F or Flip to invert side (2/2)',
    measureArcCapturedNotice: 'Radial arc captured',
    ductElbowSubModeAuto: 'Auto / Tap Arc',
    ductElbowSubModeManual: '3-Pt Manual',
    ductElbowManualPrompt: '3-Pt Manual Elbow: Click Start → Curve Mid → End',
    ductElbowManualStepHint: (step) =>
      step === 0
        ? '1/3 Elbow Start'
        : step === 1
          ? '2/3 Curve Mid'
          : '3/3 Elbow End',
    groupBarNewGroupBtn: 'New Group',
    groupBarResumeLabel: 'Resume',
    groupBarPlaceholder: 'Group name (e.g. Duct ISU)...',
    groupBarStartBtn: 'Start',
    groupBarEndBtn: 'End',
    groupBarReadInfoBtn: 'Read Info',
    groupBarClearSpecBtn: 'Clear Spec',
    groupBarNoSpecHint: 'Read Info or draw to carry specs',
    groupBarNextLineTag: 'Next line',
    groupBarStartedNotice: (name) => `Started group "${name}"`,
    groupBarResumedNotice: (name) => `Resumed group "${name}"`,
    groupBarEndedNotice: 'Exited measurement group',
    groupBarSpecClearedNotice: 'Cleared carried spec — group stays active',
    groupBarSpecCapturedNotice: (summary) => `Carrying spec: ${summary}`,
    groupBarQueuedReducerNotice: (fromTo, alignmentLabel) =>
      `Next line queued as Reducer (${fromTo}) · ${alignmentLabel}`,
    groupBarAppliedReducerNotice: (fromTo, alignmentLabel) =>
      `Tagged Reducer (${fromTo}) · ${alignmentLabel}`,
    reducerAlignLabel: 'Reducer Level',
    reducerAlignFlatTop: 'Top Straight',
    reducerAlignMiddle: 'Middle',
    reducerAlignFlatBottom: 'Bottom Straight',
    quantitiesGroupSession: 'Group',
    quantitiesGroupRollupsHeading: 'Measurement Groups Summary',
    quantitiesUngroupedLabel: 'Ungrouped Items',
    angleModeThreePt: '3-Point',
    angleModeTwoLines: '2-Edge Auto',
    angleModeBaselineH: 'From H ↔',
    angleModeBaselineV: 'From V ↕',
    angleSpanInterior: '0–180°',
    angleSpanSupplement: '180°−θ',
    angleSpanReflex: '>180°',
    angleSlopeBtn: 'Slope %',
    anglePrecisionBtn: '0.01°',
    angleStepHint: (mode, step) =>
      mode === 'TWO_LINES'
        ? step === 0
          ? '2-Edge Auto: Click any CAD or drawn edge (1/2)'
          : '2-Edge Auto: Click intersecting edge to measure corner (2/2)'
        : mode === 'BASELINE_H'
          ? step === 0
            ? 'Slope vs Horizontal: Click 1 CAD edge directly, or click start point'
            : 'Click end point to measure angle & % grade vs Horizontal'
          : mode === 'BASELINE_V'
            ? step === 0
              ? 'Plumb vs Vertical: Click 1 CAD edge directly, or click start point'
              : 'Click end point to measure plumb deviation vs Vertical'
            : step === 0
              ? '3-Point Angle: Click first arm endpoint (1/3)'
              : step === 1
                ? 'Click angle vertex (2/3)'
                : 'Click second arm endpoint (3/3)',
    anglePickSecondEdgeNotice: 'Edge 1 locked · Click second intersecting edge',
    angleParallelNotice: 'Lines are parallel — choose two intersecting edges',
    angleNeedEdgeNotice: 'Hover directly over a CAD or measurement line first',
    ductTracedLineModeLabel: 'Traced Line',
    ductTracedLineOuterBtn: 'Outer Wall → Center',
    ductTracedLineCenterBtn: 'Centerline',
    ductFlipSideBtn: 'Flip Side',
    ductSideSourceAutoCad: 'CAD Auto',
    ductSideSourceSideA: 'Side A',
    ductSideSourceSideB: 'Side B',
    ductEdgeFlippedNotice: 'Flipped duct side relative to traced outer line',
    ductNeedWidthOuterNotice: 'Enter W (width) to shift outer edge to centerline',
    convertAllToDuctBtn: 'To Duct Tool',
    convertGroupToDuctBtn: 'To Duct',
    convertBatchHeader: (count) =>
      `Convert ${count} measurement${count === 1 ? '' : 's'} to Duct Tool`,
    convertBatchOuterHint: 'Shifts straight edges & elbow arcs by W/2 onto centerline',
    convertBatchFallbackWidthLabel: 'Fallback W',
    convertBatchConfirmBtn: (count) => `Convert (${count})`,
    convertBatchDoneNotice: (count, isOuter) =>
      isOuter
        ? `Converted ${count} measurement${count === 1 ? '' : 's'} from Outer Wall to Duct Centerline`
        : `Converted ${count} measurement${count === 1 ? '' : 's'} to Duct Tool`,
    convertBatchScopeSelectedBtn: 'Checked',
    convertBatchScopePageBtn: 'All Page',
  },
  ar: {
    appName: 'ScaleMeter',
    projectsTitle: 'مكتبة المشاريع',
    projectsSubtitle: 'استورد مخططات PDF أو رسومات أوتوكاد DWG/DXF أو الصور الميدانية، واضبط مقياس الرسم، واستخرج الأبعاد الدقيقة محلياً.',
    searchPlaceholder: 'ابحث في المشاريع...',
    filterAll: 'الكل',
    filterPdf: 'PDF',
    filterDwg: 'DWG / CAD',
    filterImages: 'الصور',
    importPlan: 'استيراد PDF / DWG',
    importPdf: 'استيراد PDF',
    importDwg: 'استيراد أوتوكاد DWG',
    importImage: 'استيراد صورة',
    dropOverlayTitle: 'أفلت المخطط للاستيراد',
    dropOverlaySubtitle: 'يدعم PDF وملفات أوتوكاد (DWG / DXF) والصور',
    trySample: 'تجربة المخطط الجاهز',
    sampleProjectTitle: 'مخطط معماري وتفصيل ميكانيكي',
    defaultUnitLabel: 'الوحدة الافتراضية',
    pagesLabel: (n) => (n === 1 ? 'صفحة واحدة' : n === 2 ? 'صفحتان' : `${n} صفحات`),
    measurementsCountLabel: (n) => (n === 0 ? '0 قياسات' : n === 1 ? 'قياس واحد' : `${n} قياسات`),
    calibratedStatus: 'معاير',
    uncalibratedStatus: 'غير معاير',
    renameAction: 'إعادة تسمية',
    deleteAction: 'حذف',
    openAction: 'فتح مساحة العمل',
    emptyTitle: 'ابدأ القياس بدقة هندسية',
    emptyStep1: '1. استورد أو اسحب وأفلت ملف PDF أو رسم أوتوكاد (DWG / DXF) أو صورة، أو افتح المخطط التجريبي.',
    emptyStep2: '2. ارسم خط المرجع الذهبي، وحرّك نقطتيه بحرية لتثبيتهما على الحواف، ثم طبّق السكال على كامل الـ PDF.',
    noSearchResults: 'لا توجد مشاريع مطابقة لخيارات البحث الحالية.',
    confirmDeleteTitle: 'حذف المشروع',
    confirmDeleteBody: (title) => `هل تريد حذف "${title}" وجميع المعايرات والقياسات المحفوظة محلياً؟`,
    renameModalTitle: 'إعادة تسمية المشروع',
    projectNameLabel: 'اسم المشروع',
    save: 'حفظ',
    cancel: 'إلغاء',
    backToProjects: 'المشاريع',
    uncalibratedBanner: 'غير معاير — ارسم خط المرجع',
    scaleReadout: (unit, pxPerUnit) => `1 ${unit} = ${pxPerUnit} px`,
    pageCounter: (current, total) => `صفحة ${current} / ${total}`,
    copyScaleToAll: 'نسخ لكامل الـ PDF',
    copiedScaleNotice: 'تم تطبيق السكال على كامل صفحات الـ PDF',
    undo: 'تراجع',
    redo: 'إعادة',
    exportBtn: 'تصدير',
    fitView: 'ملاءمة',
    focusDrawing: 'تركيز الرسم',
    fullView: 'عرض كامل',
    zoomLabel: 'تكبير',
    toolPan: 'تحريك وتحديد',
    toolScale: 'ضبط السكال',
    toolDistance: 'طول',
    toolAngle: 'زاوية',
    toolArea: 'مساحة',
    toolNote: 'ملاحظة',
    toolDuct: 'مسار دكت',
    toolClearance: 'خلوص',
    hintPan: 'اسحب للتحريك · انقر على أي خط لتحديده أو اسحب النقاط لتعديلها بدقة',
    hintScale: 'حرّك المخطط بحرية ليقع التصويب على البداية ثم اضغط +، وحرّك للنهاية ثم اضغط +',
    hintScaleAdjust: 'حرّك النقطتين الذهبيتين بحرية ثم اكتب الطول مباشرة في المربع الفوري',
    hintDistance: 'حرّك المخطط بيدك بحرية واضغط + لتثبيت البداية والنهاية (اللمس لا يضع نقاطاً بالخطأ)',
    hintDistanceChain: 'الوضع المتسلسل: حرّك المخطط واضغط + لكل نقطة متتالية · اضغط إنهاء السلسلة عند الاكتمال',
    hintAngle: (step) =>
      step === 0
        ? 'وجّه مؤشر التصويب لنهاية الضلع الأول واضغط +'
        : step === 1
          ? 'وجّه مؤشر التصويب لرأس الزاوية واضغط +'
          : 'وجّه مؤشر التصويب لنهاية الضلع الثاني واضغط +',
    hintArea: (count) =>
      count < 3
        ? `وجّه المؤشر واضغط + لإضافة نقاط المضلع (${count} محددة · 3 على الأقل)`
        : `${count} نقاط محددة · اضغط + لإضافة نقطة أو اضغط إنهاء المساحة`,
    hintNote: 'وجّه مؤشر التصويب للموقع المطلوب واضغط + لإضافة الملاحظة',
    finishArea: 'إنهاء المساحة',
    finishChain: 'إنهاء السلسلة',
    cancelDrawing: 'إلغاء',
    calibrationTitle: 'ضبط مقياس الرسم (Scale)',
    calibrationSubtitle: 'أدخل الطول الحقيقي الفعلي الذي يمثله خط المرجع الذهبي.',
    realLengthLabel: 'الطول الحقيقي',
    referenceUnitLabel: 'وحدة المرجع',
    pixelSpanLabel: 'طول المرجع بالبكسل',
    resultingRatioLabel: 'معامل المقياس المحسوب',
    applyToAllPdfPages: 'تطبيق السكال على كامل ملف الـ PDF (جميع الصفحات)',
    applyCalibration: 'اعتماد المقياس',
    invalidLengthError: 'يرجى إدخال قيمة رقمية صحيحة أكبر من صفر.',
    editCalibration: 'تعديل السكال',
    clearCalibration: 'مسح السكال',
    cancelScale: 'إلغاء السكال',
    clearScaleCurrentPage: 'إلغاء من هذه الصفحة',
    clearScaleAllPages: 'إلغاء من كامل الـ PDF',
    clearedScaleNotice: 'تم إلغاء مقياس الرسم (السكال)',
    scaleInspectorTitle: 'خط السكال المرجعي النشط',
    clearPageMeasurements: 'مسح قياسات الصفحة',
    clearedMeasurementsNotice: 'تم مسح القياسات (اضغط Ctrl+Z للتراجع)',
    contextCancelDraw: 'إلغاء الرسم الحالي (Esc)',
    contextUndoPoint: 'تراجع عن آخر نقطة',
    contextDeleteLine: 'حذف هذا الخط / القياس (Del)',
    contextEditScale: 'تعديل قيمة السكال',
    contextCancelScale: 'إلغاء / مسح السكال',
    commandsBtn: 'الأوامر',
    commandsTitle: 'أوامر إلغاء السكال وحذف القياسات',
    cmdCancelScaleTitle: 'إلغاء مقياس الرسم (السكال)',
    cmdCancelScaleDesc: 'اضغط زر "إلغاء السكال" في الشريط العلوي، أو انقر على الخط الذهبي ثم Delete، أو بزر الفأرة الأيمن فوقه.',
    cmdDeleteLineTitle: 'إلغاء / حذف أي خط قياس',
    cmdDeleteLineDesc: 'انقر على أي خط ثم اضغط حذف (أو Delete)، أو انقر بزر الفأرة الأيمن على الخط مباشرة، أو من جدول الكميات.',
    cmdCancelDrawTitle: 'إلغاء الرسم أثناء السحب',
    cmdCancelDrawDesc: 'اضغط Esc أو بزر الفأرة الأيمن أو زر "إلغاء" أعلى اللوحة قبل إكمال النقطة الأخيرة.',
    cmdUndoTitle: 'التراجع الفوري عن أي حذف',
    cmdUndoDesc: 'اضغط Ctrl+Z أو زر التراجع في الأعلى لاستعادة أي خط أو سكال تم حذفه.',
    inspectorTitle: 'القياس المحدد',
    labelInputTitle: 'تسمية القياس',
    labelPlaceholder: 'مثال: الجدار الشمالي، الصالة...',
    distanceLabel: 'الطول',
    angleLabel: 'الزاوية',
    areaLabel: 'المساحة',
    perimeterLabel: 'المحيط',
    noteLabel: 'نص الملاحظة',
    notePlaceholder: 'اكتب ملاحظة هندسية...',
    deleteMeasurement: 'حذف',
    exportTitle: 'تصدير ومشاركة المخطط',
    exportSubtitle: 'إنشاء ملف عالي الدقة مع كافة القياسات والملاحظات للمشاركة أو الأرشفة.',
    exportFormat: 'صيغة التصدير',
    formatPdf: 'ملف PDF مُعنون',
    formatPng: 'صورة PNG عالية الدقة',
    exportScope: 'نطاق الصفحات',
    scopeCurrentPage: 'الصفحة الحالية فقط',
    scopeAllPages: 'جميع الصفحات',
    includeScaleBar: 'إظهار خط السكال المرجعي',
    includeNotes: 'إظهار الملاحظات النصية',
    downloadExport: 'تنزيل الملف',
    shareExport: 'مشاركة',
    exportingProgress: 'جاري تصيير الملف بدقة عالية...',
    loadingFile: 'جاري تحميل المخطط...',
    loadingCadFile: 'جاري قراءة متجهات أوتوكاد DWG/DXF...',
    importingBlueprint: 'جاري استيراد المخطط وقراءة ملف أوتوكاد...',
    engineProgressTitle: 'محرك المخططات وأوتوكاد',
    enginePdfIndexing: (pct) => `فهرسة نقاط الالتقاط الهندسي · ${pct}%`,
    engineStages: {
      DETECTING_FILE: 'جاري فحص صيغة المخطط...',
      WASM_INIT: 'جاري تهيئة نواة أوتوكاد WebAssembly...',
      READING_DWG_BINARY: 'جاري فك تشفير بيانات DWG / DXF...',
      CONVERTING_ENTITIES: 'جاري تحويل عناصر الرسم والبلوكات...',
      ENRICHING_METADATA: 'جاري استخلاص الألوان والطبقات والخصائص...',
      FLATTENING_BLOCKS: 'جاري بناء المتجهات والتظليلات الهندسية...',
      PACKING_GPU_BUFFERS: 'جاري تجهيز مسرّع الرسوميات WebGL2 GPU...',
      INDEXING_SPATIAL_GRID: 'جاري فهرسة شبكة الالتقاط الهندسي...',
      RESTORING_SCENE_CACHE: 'جاري استرجاع مشهد GPU المحفوظ محلياً...',
      LOADING_PDF_STREAM: 'جاري تحميل صفحات ملف الـ PDF...',
      READING_PDF_BOOKMARKS: 'جاري قراءة فهرس الطوابق والصفحات...',
      RENDERING_PREVIEW: 'جاري تصيير معاينة المخطط...',
      SAVING_PROJECT: 'جاري حفظ المشروع وذاكرة GPU محلياً...',
      EXTRACTING_PDF_TEXT: 'جاري قراءة النصوص ومقياس الرسم في PDF...',
      EXTRACTING_PDF_VECTORS: 'جاري استخراج خطوط ومتجهات الـ PDF...',
      COMPUTING_INTERSECTIONS: 'جاري حساب نقاط التقاطع الهندسية...',
      DECODING_IMAGE: 'جاري معالجة الصورة عالية الدقة...',
      READY: 'المحرك جاهز',
    },
    engineMetricFile: (mb) => `\u2066${mb}\u2069 م.ب`,
    engineMetricEntities: (done, total) =>
      total ? `\u2066${done} / ${total}\u2069 عنصر` : `\u2066${done}\u2069 عنصر`,
    engineMetricVectors: (count) => `\u2066${count}\u2069 متجه`,
    engineMetricGpuVerts: (count) => `\u2066${count}\u2069 نقطة GPU`,
    engineMetricSnaps: (count) => `\u2066${count}\u2069 خط التقاط`,
    engineMetricPages: (count) => (count === 1 ? 'صفحة واحدة' : count === 2 ? 'صفحتان' : `\u2066${count}\u2069 صفحات`),
    mobilePickerTip: 'ملاحظة للهاتف: إذا فتح لك الهاتف معرض الصور، اختر "تصفح / الملفات / التنزيلات" لتظهر لك ملفات أوتوكاد (.dwg / .dxf)، أو اسحب الملف وأفلته هنا.',
    importErrorTitle: 'تعذر استيراد الملف',
    importErrorBody: 'يرجى اختيار ملف PDF أو رسم أوتوكاد DWG/DXF أو صورة صالحة (PNG, JPG, WEBP).',
    languageToggleLabel: 'EN',
    snapLabel: 'التقاط',
    orthoLabel: 'تعامد 90°',
    chainLabel: 'متسلسل',
    segmentEdgesLabel: 'أطوال الأضلاع',
    quantitiesBtn: 'الكميات',
    aiScanBtn: 'تعرف ذكي',
    aiScanning: 'جاري التحليل...',
    aiPanelTitle: 'التعرف الذكي الهجين (PDF + AI)',
    localPdfRecognitionTitle: 'استخراج محلي فوري من خطوط ونصوص PDF',
    localPdfNoResults: 'لم يتم العثور على أزواج خطوط وأبعاد نصية مطابقة داخل بنية PDF.',
    aiVisionSectionTitle: 'تحليل الرؤية بالذكاء الاصطناعي (Gemini)',
    aiSuggestedScales: 'مراجع السكال المقترحة',
    aiDetectedDimensions: 'أبعاد مكتشفة على الرسم',
    aiApplyScale: 'اعتماد كسكال',
    aiAddMeasurement: 'إضافة كقياس',
    aiAddAllDimensions: 'إضافة جميع الأبعاد',
    aiNoResults: 'لم يتم العثور على خطوط مقياس إضافية في التحليل البصري.',
    aiErrorPrefix: 'تعذر التحليل بالذكاء الاصطناعي',
    aiAppliedNotice: 'تم اعتماد خط السكال وتطبيقه',
    quickScaleTitle: 'ضبط السكال السريع',
    quickScaleDragTip: 'حرّك النقطتين الذهبيتين بحرية على الرسم قبل الاعتماد',
    quickScalePdfMatch: 'من النص',
    quickScaleLastUsed: 'السابق',
    quickScaleCustom: 'مخصص...',
    quantitiesTitle: 'جدول ملخص الكميات',
    quantitiesEmpty: 'ارسم أطوالاً أو مساحات أو زوايا ليظهر ملخص الكميات هنا.',
    quantitiesScopePage: 'هذه الصفحة',
    quantitiesScopeAll: 'كل الصفحات',
    quantitiesColType: 'النوع',
    quantitiesColLabel: 'الوصف',
    quantitiesColPrimary: 'القيمة',
    quantitiesColSecondary: 'المحيط',
    quantitiesTotalLength: 'إجمالي الأطوال',
    quantitiesTotalArea: 'إجمالي المساحات',
    quantitiesExportCsv: 'تصدير CSV',
    snapCornerTag: 'ركن / نهاية',
    snapEdgeTag: 'حافة خط',
    snapVertexTag: 'نقطة قياس',
    snapMidpointTag: 'منتصف ضلع',
    snapIntersectionTag: 'تقاطع',
    snapPerpTag: 'تعامد 90°',
    snapCenterTag: 'مركز الدائرة',
    snapQuadrantTag: 'ربع المحيط',
    snapTangentTag: 'مماس',
    snapCenterlineTag: 'سنترلاين',
    snapCommonAngleTag: 'زاوية',
    snapGeometryLabel: 'التقاط الهندسة',
    commonAngleSnapLabel: 'زوايا 45°/90°',
    commonAngleSnapTitle: 'الالتقاط بالزوايا الشائعة',
    angleSnapThreshold90Label: 'حساسية زوايا 90° الأساسية',
    angleSnapThreshold45Label: 'حساسية زوايا 45° القطرية',
    angleSnapOffLabel: 'متوقف',
    hoverMeasureLabel: 'معاينة الخط',
    lineStyleLabel: 'نمط الخط',
    lineColorLabel: 'اللون',
    lineWidthLabel: 'السمك',
    widthThin: 'رفيع',
    widthStandard: 'وسط',
    widthBold: 'عريض',
    autoScaleDetected: (ratioLabel) => `مقياس مكتشف ${ratioLabel}`,
    cadScaleDetected: (label) => `أوتوكاد ${label}`,
    applyAutoScaleBtn: 'اعتماد',
    pdfRatioPlaceholder: 'مقياس 1:N',
    appliedRatioNotice: (ratioLabel) => `تم اعتماد مقياس الرسم ${ratioLabel}`,
    cadScaleAppliedNotice: (label) => `تم تطبيق مقياس أوتوكاد 1:1 (${label})`,
    hoverTapToMeasure: 'انقر لقياس الخط',
    hoverTapToSetScale: 'انقر لاعتماده كسكال',
    inlineScaleApply: 'تثبيت',
    inlineScalePlaceholder: 'الطول...',
    plusAddStart: 'تثبيت البداية',
    plusAddEnd: 'تثبيت النهاية',
    plusSetScaleStart: 'بداية السكال',
    plusSetScaleEnd: 'نهاية السكال',
    plusAddVertex: 'إضافة نقطة',
    plusPlaceNote: 'وضع ملاحظة',
    plusCaptureLine: 'التقاط الخط',
    plusCaptureDuct: 'التقاط مسار الدكت',
    finishDuctRun: 'إنهاء خط الدكت',
    quickUndoBtn: 'تراجع',
    quickDeleteBtn: 'حذف',
    crosshairReadyLabel: 'وجّه المؤشر واضغط +',
    moreActions: 'المزيد',
    assistsLabel: 'مساعدات',
    zoomInLabel: 'تكبير',
    zoomOutLabel: 'تصغير',
    hintMobilePan: 'اسحب للتحريك · انقر على خط للتعديل',
    hintMobileCrosshair: 'حرّك للتصويب · اضغط + للتثبيت',
    hintMobileScale: 'اسحب النقطتين ثم أدخل الطول',
    pagesNavigatorTitle: 'الطوابق والصفحات',
    jumpToPagePlaceholder: 'رقم الصفحة',
    goToPage: 'انتقال',
    searchFloorsPlaceholder: 'ابحث في الطوابق أو العناوين...',
    pageOutlineLabel: 'فهرس المخطط',
    minimapLabel: 'خريطة المخطط المصغرة',
    zoomPresetsTitle: 'مستويات التكبير',
    displaySettingsTitle: 'القراءة و GPU',
    sheetThemeLabel: 'خلفية المخطط',
    themeLightPaper: 'ورق أبيض',
    themeDarkBlueprint: 'أوتوكاد داكن',
    cadCrispnessLabel: 'وضوح وسماكة الخطوط',
    crispStandard: '1.0x',
    crispMedium: '1.5x',
    crispBold: '2.0x',
    layersBtn: 'الطبقات',
    layersTitle: 'طبقات DWG',
    layersSearchPlaceholder: 'ابحث في الطبقات...',
    layersShowAll: 'إظهار الكل',
    layersHideAll: 'إخفاء الكل',
    layersIsolate: 'عزل',
    layersIsolated: 'معزولة',
    layersEmpty: 'لا توجد طبقات مطابقة.',
    layersVisibleCount: (visible, total) => `\u2066${visible} / ${total}\u2069`,
    plusCapturePolyline: 'التقاط خط متعدد',
    plusCapturePolygon: 'التقاط مضلع مغلق',
    polylineTag: 'خط متعدد',
    polygonTag: 'مضلع مغلق',
    perimeterShort: 'المحيط',
    hoverTapToMeasurePolyline: 'انقر لقياس الخط المتعدد',
    hoverTapToMeasurePolygon: 'انقر لقياس المضلع',
    polylineCapturedNotice: 'تم قياس الخط المتعدد',
    polygonCapturedNotice: 'تم قياس مساحة المضلع',
    layersFilterAll: 'الكل',
    layersFilterVisible: 'الظاهرة',
    layersFilterHidden: 'المخفية',
    layersFilterNonEmpty: 'غير الفارغة',
    pickLayerFromCanvas: 'التقاط من الرسم',
    pickLayerActiveHint: 'انقر على أي خط أو شكل في المخطط لتحديد طبقته',
    markDuctLayerBtn: 'انقر على خط دكت لتحديد طبقته',
    markDuctLayerActiveHint: 'انقر على أي خط دكت صلب في المخطط لتعيين طبقته كـ دكت',
    layerMarkedDuctNotice: (name) => `تم تعيين الطبقة "${name}" كطبقة دكت`,
    layerRoleLabel: 'نوع الطبقة',
    layerRoles: {
      DUCT: 'دكت',
      FLEX: 'دكت مرن',
      DIFFUSER: 'دفيوزر / جريل',
      IGNORE: 'تجاهل',
    },
    layerPickedNotice: (name) => `تم تحديد الطبقة: ${name}`,
    layerNotFoundAtTap: 'لا يوجد عنصر CAD في هذه النقطة — قرّب العرض أو انقر على الخط مباشرة',
    layerTagLabel: 'طبقة CAD',
    layerTakeoffAllBtn: 'حصر الطبقة',
    layerTakeoffLayerTitle: (layerName, count) => `إضافة كل الأشكال (${count}) في طبقة ${layerName} للكميات`,
    layerTakeoffNotice: (count, layerName) => `تمت إضافة \u2066${count}\u2069 عنصر من "${layerName}" إلى جدول الكميات`,
    layerTakeoffEmptyNotice: 'لم يتم العثور على خطوط متعددة أو أضلاع قابلة للحصر في هذه الطبقة.',
    layerShapesBadge: (count) => `\u2066${count}\u2069 شكل`,
    allLabelsBtn: 'الأرقام',
    measurementLabelSizeLabel: 'حجم الكتابة',
    labelSizeNames: {
      COMPACT: 'صغير',
      NORMAL: 'وسط',
      LARGE: 'كبير',
    },
    labelSizeShortTags: {
      COMPACT: 'صغير',
      NORMAL: 'وسط',
      LARGE: 'كبير',
    },
    highlightLayerBtn: 'إبراز',
    isolatedHudExit: 'إظهار كل الطبقات',
    measurementsHudCount: (count) => (count === 1 ? 'قياس واحد' : `\u2066${count}\u2069 قياس`),
    shapeInfoBtn: 'معلومات',
    shapeInfoTitle: 'تفاصيل الشكل والخط المتعدد',
    shapeKinds: {
      POLYLINE: 'خط متعدد',
      POLYGON: 'مضلع مغلق',
      CIRCLE: 'دائرة',
      ARC: 'قوس',
      ELLIPSE: 'قطع ناقص',
      SPLINE: 'منحنى مرن',
      SEGMENT: 'قطعة مستقيمة',
    },
    shapeVerticesLabel: 'النقاط',
    shapeSegmentsLabel: 'الأضلاع',
    shapeBoundsLabel: 'الأبعاد',
    shapeLayerLabel: 'الطبقة',
    shapeEdgesTitle: 'تفاصيل الأضلاع والزوايا',
    shapeEdgeCol: '#',
    shapeLengthCol: 'الطول',
    shapeAngleCol: 'الزاوية',
    shapeActionDistance: 'قياس كمسافة',
    shapeActionArea: 'قياس كمساحة',
    shapeActionScale: 'اعتماد كسكال',
    shapeActionRadius: 'قياس نصف القطر',
    shapeActionDiameter: 'قياس القطر',
    shapeRadiusLabel: 'نصف القطر (R)',
    shapeDiameterLabel: 'القطر (Ø)',
    shapeSweepAngleLabel: 'زاوية القوس',
    shapeIsolateLayer: 'عزل الطبقة',
    shapeHideLayer: 'إخفاء الطبقة',
    shapeShowLayer: 'إظهار الطبقة',
    aiSelectLineBtn: 'اختيار AI',
    aiSelectLineTitle: 'تحديد الخط بالذكاء الاصطناعي',
    aiSelectPromptPlaceholder: 'صف الخط أو الجدار أو المجرى أو الغرفة...',
    aiSelectTapAreaBtn: 'نقر على منطقة',
    aiSelectTapAreaHint: 'انقر فوق منطقة مزدحمة في الرسم ليختار AI الخط الأدق',
    aiSelectRunBtn: 'تحديد',
    aiSelectNextAltBtn: 'البديل التالي',
    aiSelectConfidence: (pct) => `دقة \u2066${pct}%\u2069`,
    aiSelectNoMatch: 'لم يتم العثور على خط أو شكل مطابق بالقرب من هذا الموضع.',
    aiTracePathBtn: 'تتبع المسار',
    aiTracePathHint: 'انقر فوق أي قطعة من خط متقطع أو محيط غرفة لتتبع المسار والتحقق منه',
    aiTraceVerifying: 'جارٍ التحقق من المسار بالذكاء الاصطناعي...',
    aiTraceVerified: 'تم التحقق بـ AI',
    aiTraceLocalOnly: 'التتبع الهندسي المحلي',
    shapeBridgedGaps: (count) =>
      count === 1 ? 'فجوة موصولة واحدة' : `${count} فجوات موصولة`,
    shapeToggleCloseLoop: 'إغلاق المسار',
    shapeToggleOpenPath: 'فتح المسار',
    engineCadIndexing: (percent) => `فهرسة نقاط الالتقاط والأشكال (${percent}%)...`,
    formatSvg: 'متجهات SVG',
    formatSvgDesc: 'تصدير متجهات CAD نظيفة مع الطبقات وأنواع الخطوط والبلوكات ونصوص SHX.',
    formatHtml: 'تقرير HTML أوفلاين',
    formatHtmlDesc: 'تقرير HTML تفاعلي مستقل لجدول الكميات وتفاصيل الدكت — يعمل بدون إنترنت في أي متصفح ويطبع إلى PDF.',
    shxFontsTitle: 'خطوط أوتوكاد SHX',
    shxUploadBtn: 'رفع خط .shx',
    shxMissingHint: 'غير مرفوع',
    shxLoadedLabel: 'محمّل',
    shxDeleteFont: 'حذف الخط',
    shxUploadSuccess: (name) => `تم تحميل خط SHX: ${name}`,
    shxUploadError: 'تعذر قراءة ملف خط .shx المحدد.',
    layoutsTabHint: 'تخطيطات Model و Paper Space',
    compareRevisionBtn: 'مقارنة نسخة DWG',
    diffOverlayMode: 'تطابق الفروقات',
    diffBaseMode: 'الأصلي فقط',
    diffRevMode: 'النسخة الجديدة',
    diffAddedLabel: (count) => `+\u2066${count}\u2069 مضاف`,
    diffRemovedLabel: (count) => `-\u2066${count}\u2069 محذوف`,
    diffUnchangedLabel: (count) => `\u2066${count}\u2069 متطابق`,
    diffAlignWorld: 'إحداثيات حقيقية',
    diffAlignBounds: 'تطابق الحدود',
    diffCloseBtn: 'إغلاق المقارنة',
    diffLoading: 'جارٍ مقارنة نسخة DWG...',
    diffError: 'تعذر قراءة ومقارنة ملف النسخة الجديدة.',
    ductOrderBtn: 'طلبية الدكت',
    ductOrderTitle: 'حصر وطلب شراء الدكت (HVAC)',
    ductOrderSubtitle: 'حساب فوري لإجمالي أطوال الدكت في المخطط مع خصم الخط المزدوج ÷2 ونسبة الهالك.',
    ductSystems: {
      SUPPLY: 'إمداد (Supply)',
      RETURN: 'راجع (Return)',
      EXHAUST: 'طرد (Exhaust)',
      FRESH: 'هواء نقي',
      FLEX: 'دكت مرن',
      MAIN_DUCT: 'دكت رئيسي',
      OTHER: 'طبقة أخرى',
    },
    ductWallModeLabel: 'حساب الخط المزدوج',
    ductWallModeAuto: 'تلقائي ÷2',
    ductWallModeCenterline: 'جدارين ÷2',
    ductWallModeRaw: 'خام ×1',
    ductWasteLabel: 'نسبة الهالك والوصلات',
    ductStickLenLabel: 'طول القطعة القياسي',
    ductNetLengthLabel: 'الطول الصافي',
    ductBuyLengthLabel: 'طول الشراء المطلوب',
    ductSticksCountLabel: 'عدد القطع',
    ductIncludeAllLayers: 'كل الطبقات',
    ductDuctLayersOnly: 'طبقات التكييف',
    ductCaptureRunsBtn: 'إضافة المسارات للكميات',
    ductExportCsvBtn: 'تصدير طلبية CSV',
    ductDoubleWallTag: 'مزدوج ÷2',
    ductSingleLineTag: 'مفرد ×1',
    ductGiantCapturedNotice: (count, label) => `تم قياس خط دكت طويل (\u2066${count}\u2069 قطعة) · ${label}`,
    ductRunsAddedNotice: (count) => `تمت إضافة \u2066${count}\u2069 مسار دكت طويل لجدول الكميات`,
    ductEmptyLayers: 'لم يتم اكتشاف طبقات دكت قياسية — فعّل "كل الطبقات" لاختيار أي طبقة مخصصة.',
    ductScaleBannerTitle: 'مقياس أوتوكاد جاهز',
    ductScaleBannerBody: 'طبّق مقياس 1:1 لقراءة أطوال الشراء بالمتر أو القدم بدلاً من البكسل.',
    ductSelectAllBtn: 'تحديد الكل',
    ductSelectNoneBtn: 'إلغاء التحديد',
    hintDuctRun: 'مرّر وانقر على أي دكت لالتقاط المسار الطويل كاملاً، أو ضع نقاطاً (+) ثم أنهِ الخط',
    hintMobileDuctRun: 'وجّه المؤشر على الدكت لتتبع الخط الطويل، أو اضغط +',
    hoverTapToMeasureDuct: 'انقر لالتقاط مسار الدكت الكامل',
    ductSegmentsLabel: (count) => `\u2066${count}\u2069 قطعة`,
    recognizedLineTag: 'خط متصل',
    lineCapturedNotice: (segs, label) =>
      segs > 1
        ? `تم قياس ${label} (\u2066${segs}\u2069 أجزاء)`
        : `تم قياس ${label}`,
    scaleLineAppliedNotice: (label) => `تم تثبيت مرجع السكال على ${label}`,
    hoverTapToSetLineScale: 'انقر على الخط لضبط السكال',
    hoverTapToMeasureChain: 'انقر لقياس الخط المتصل كاملاً',
    toastAllOnLayerBtn: 'كل الطبقة',
    ductWidthShort: 'عرض',
    hoverTapToMeasureCenterline: 'انقر لقياس سنترلاين الدكت',
    ductCenterlineCapturedNotice: (label, widthText) =>
      widthText ? `تم قياس السنترلاين · ${label} (${widthText})` : `تم قياس السنترلاين · ${label}`,
    snapGeometryEdgeSource: 'حواف عالية التباين',
    snapGeometryVecSource: 'سنترلاين CAD',
    aiSnapDuctsBtn: 'التقاط الدكت بالـ AI',
    aiSnapDuctsScanning: 'جارٍ التقاط الدكت...',
    aiDuctRunsAddedNotice: (count) => `التقط الذكاء الاصطناعي \u2066${count}\u2069 مسار دكت مع المقاس للكميات`,
    aiDuctNoResults: 'لم يتم اكتشاف مسارات دكت واضحة في المنظور الحالي — قرّب العرض فوق مجاري الهواء.',
    hintGeometrySnap: 'التقاط الهندسة نشط: مرّر فوق جدران الدكت لالتقاط السنترلاين بدقة عالية وبضغطة واحدة',
    ductTabLayers: 'الطبقات',
    ductTabSizes: 'المقاسات و m²',
    ductTabFittings: 'القطع والاكسسوار',
    ductSystemAll: 'الكل',
    ductIsolateSystemBtn: 'عزل النظام',
    ductShowAllSystemsBtn: 'إظهار الكل',
    ductTotalSheetAreaLabel: 'مساحة الصاج m²',
    ductGaugeShort: 'السماكة',
    ductSizeCalibrateHint: 'طبّق السكال لحساب مساحة الصاج m² وعدد القطع.',
    ductNoSizesNotice: 'لا توجد مسارات دكت مطابقة للنظام المحدد.',
    ductTotalFittingsLabel: 'إجمالي القطع',
    ductNoFittingsNotice: 'لم يتم اكتشاف قطع أو ملحقات للنظام المحدد.',
    ductCountSimilarBtn: 'اختر رمزاً وعدّ الكل',
    ductCountSimilarActive: 'انقر على الرمز بالمخطط...',
    ductSymbolMatchPrompt: 'انقر على أي كوع أو دنبر أو جريلة في المخطط لعدّ كل الرموز المطابقة تلقائياً',
    ductSymbolMatchFoundNotice: (count, label) => `تم العثور على \u2066${count}\u2069 رمز مطابق (${label}) في المخطط`,
    ductSymbolMatchNoneNotice: 'لم يتم العثور على رمز واضح عند هذه النقطة — انقر مباشرة فوق الكوع أو القطعة.',
    ductHighlightOnCanvasBtn: 'تمييز',
    ductExportBomCsvBtn: 'تصدير BOM شامل',
    fittingKinds: {
      ELBOW_90: 'كوع 90°',
      ELBOW_60: 'كوع 60°',
      ELBOW_45: 'كوع 45°',
      ELBOW_30: 'كوع 30°',
      TEE: 'مشترك / تفريعة (Tee)',
      REDUCER: 'نقّاص / تحويلة',
      END_CAP: 'طبة نهاية (End Cap)',
      DAMPER: 'دنبر (VCD / FD)',
      FLEX_CONN: 'وصلة فلكسبل',
      DIFFUSER: 'موزع هواء / جريلة',
      VAV_EQUIPMENT: 'صندوق VAV / معدة',
      CUSTOM_SYMBOL: 'رمز مطابق',
    },
    colorNames: {
      '#00E5FF': 'سماوي',
      '#34D399': 'أخضر زمردي',
      '#FFB300': 'ذهبي',
      '#FB7185': 'وردي',
      '#A78BFA': 'بنفسجي',
      '#F8FAFC': 'أبيض',
    },
    units: {
      mm: { short: 'مم', name: 'ملليمتر (mm)' },
      cm: { short: 'سم', name: 'سنتيمتر (cm)' },
      m: { short: 'م', name: 'متر (m)' },
      in: { short: 'بوصة', name: 'بوصة (in)' },
      ft: { short: 'قدم', name: 'قدم (ft)' },
    },
    areaUnits: {
      mm: 'مم²',
      cm: 'سم²',
      m: 'م²',
      in: 'بوصة²',
      ft: 'قدم²',
    },
    typeNames: {
      DISTANCE: 'مسافة',
      ANGLE: 'زاوية',
      AREA: 'مساحة مضلع',
      CURVE: 'منحنى / قوس',
      NOTE: 'ملاحظة',
      CLEARANCE: 'خلوص',
    },
    sampleNotes: {
      livingRoom: 'صالة العرض الرئيسية · ارتفاع الصافي 3.20 م',
      referenceWall: 'جدار مرجعي معلوم = 5.00 م',
      detailBracket: 'خلوص فلانشة التثبيت M8',
    },
    aiScanViewBtn: 'مسح المنظور AI',
    aiScanViewRunning: 'جارٍ المسح...',
    aiScanViewMatches: (count) => `\u2066${count}\u2069 شكل`,
    aiAddAllShapesBtn: 'إضافة الكل للكميات',
    aiScanFittingsBtn: 'تعرف القطع بالـ AI',
    aiScanFittingsRunning: 'جارٍ المسح...',
    aiFittingsFoundNotice: (count) => `تعرّف الذكاء الاصطناعي على \u2066${count}\u2069 قطعة وكوع في المنظور`,
    ductSmartModeP2P: 'ذكي نقطة لنقطة',
    ductSmartModeAuto: 'التقاط تلقائي',
    ductLengthAutoLabel: 'الطول',
    ductWidthMmLabel: 'العرض (mm)',
    ductHeightMmLabel: 'الارتفاع (mm)',
    ductDiameterMmLabel: 'القطر Ø (mm)',
    ductElevationMmLabel: 'المنسوب (mm)',
    ductShapeRect: 'مربع',
    ductShapeRound: 'دائري',
    ductShapeFlex: 'فلكسبل',
    ductAreaSqmLabel: 'مساحة الصاج',
    ductAiReadRunBtn: 'قراءة المسار AI',
    ductAiReadingRun: 'يقرأ...',
    ductNotesPlaceholder: 'ملاحظات (عزل، دنبر، أوفست، تفاصيل...)',
    ductVertexEventsTitle: 'الأكواع والآرك والأوفست والكونيكشن',
    ductArcDetectedTag: 'كوع آرك CAD',
    ductMiterDetectedTag: 'كوع زاوية CAD',
    ductBranchSizeLabel: 'مقاس الكونيكشن',
    ductAngleDegLabel: 'الزاوية (°)',
    ductRadiusMmLabel: 'نصف القطر R (mm)',
    ductOffsetDepthMmLabel: 'عمق الأوفست (mm)',
    ductVertexNotePlaceholder: 'ملاحظة النقطة (مثال: كوع آرك R400 أو أوفست)...',
    ductVertexTypes: {
      NONE: 'نقطة عادية',
      ELBOW_ARC: 'كوع آرك',
      ELBOW_90: 'كوع 90°',
      ELBOW_60: 'كوع 60°',
      ELBOW_45: 'كوع 45°',
      ELBOW_30: 'كوع 30°',
      OFFSET: 'أوفست (Offset)',
      TEE_CONNECTION: 'كونيكشن / تفريعة',
      REDUCER: 'نقّاص (Reducer)',
      DAMPER: 'دنبر (Damper)',
      DIFFUSER: 'ديفيوزر / جريل',
      VAV_EQUIPMENT: 'وحدة VAV / FCU',
      END_CAP: 'طبة نهاية',
    },
    ductEditDetailsBtn: 'تعديل مواصفات الدكت',
    ductUpdateRunBtn: 'تحديث الدكت',
    ductSavedNotice: (label) => `تم حفظ مسار الدكت · ${label}`,
    ductTabOrder: 'طلب الشراء',
    ductLayerSearchPlaceholder: 'ابحث في الطبقات...',
    ductDrawnRunsTitle: 'مساراتي المرسومة',
    ductNoDrawnRunsNotice: 'ارسم مسار دكت بأداة مسار الدكت (الطول، المقاس، المنسوب، الأكواع) ليظهر هنا تلقائياً في طلب الشراء.',
    ductIncludeCadLabel: 'طبقات المخطط',
    ductIncludeDrawnLabel: 'المسارات المرسومة',
    ductGiSheetsTitle: 'ألواح الصاج المجلفن (1.22 × 2.44 م)',
    ductSheetCountUnit: 'لوح',
    ductEstWeightLabel: 'الوزن',
    ductTotalSheetsLabel: 'ألواح الصاج',
    ductConsumablesTitle: 'العزل والتعليقات ومستلزمات التركيب',
    ductToggleInsulation: 'عزل خارجي (+5%)',
    ductToggleHangers: 'تعليقات وفلانشات وسيلانت',
    ductHangerSpacingLabel: 'مسافة التعليق',
    ductHangerSetsLabel: 'أطقم تعليق دكت',
    ductThreadedRodLabel: 'تيش تعليق',
    ductFlangeCornersLabel: 'زوايا فلانش TDC',
    ductSealantTubesLabel: 'أنابيب سيلانت',
    ductFoilTapeLabel: 'رولات شريط ألمنيوم',
    ductFlexBoxesLabel: 'فلكسبل (كراتين 10م)',
    ductAddCustomItemPlaceholder: 'بند إضافي (باب كشف، كانفاس)...',
    ductAddCustomBtn: 'إضافة',
    ductCopyOrderBtn: 'نسخ الطلبية',
    ductOrderCopiedBtn: 'تم النسخ',
    ductResetOverridesBtn: 'إعادة ضبط',
    ductJumpToRunBtn: 'تحديد بالمخطط',
    ductSourcesHeader: 'مصادر الطلبية',
    ductNoOrderItemsNotice: 'فعّل طبقات دكت أو ارسم مساراً بأداة الدكت لتجهيز طلبية الشراء.',
    ductPlaceStraight: 'مستقيم',
    ductPlaceElbowArc: 'كوع آرك',
    ductPlaceReducer: 'نقّاص',
    ductPlaceOffset: 'أوفست',
    ductArcApexHint: 'انقر منتصف القوس (3 نقاط) أو قرّب من كوع أوتوكاد لالتقاطه تلقائياً',
    ductArcSnappedNotice: 'تم التقاط كوع أوتوكاد تلقائياً',
    ductReducerEndWidthLabel: 'عرض نهاية (mm)',
    ductReducerEndHeightLabel: 'ارتفاع نهاية (mm)',
    ductReducerEndDiaLabel: 'قطر نهاية Ø (mm)',
    vertexDeletePointBtn: 'حذف النقطة',
    vertexDragOrMidpointHint: 'اسحب أي نقطة لتعديلها أو اضغط + على الضلع لإضافة نقطة',
    cadAutoScaleBadge: 'مقياس CAD',
    cadChangeScaleBtn: 'تغيير المقياس',
    ductBoxScanBtn: 'تحديد بالصندوق',
    ductBoxScanExitBtn: 'إلغاء الصندوق',
    ductBoxScanHint: 'اسحب مربعاً حول مسارات الدكت لالتقاط الجدارين والمقاسات تلقائياً',
    ductFastScanAllLayersBtn: 'مسح سريع للطبقات',
    ductLayerSizeGroupTitle: 'ملخص الطبقات × مقاسات الدكت',
    ductBoxScanSummaryNotice: (runs, paired, gaps) =>
      `تم استخراج \u2066${runs}\u2069 مسار دكت (\u2066${paired}\u2069 جدارين مزدوج، \u2066${gaps}\u2069 فراغ موصول)`,
    ductSpecsShort: 'المقاس',
    ductPlaceArcShort: 'كوع',
    ductPlaceReducerShort: 'نقّاص',
    editBarAddMidBtn: '+ نقطة',
    editBarDelPtBtn: '- حذف',
    editBarSegBtn: 'ضلع',
    editBarAllPtsBtn: 'الكل',
    editBarMultiPtHint: 'تحديد عدة نقاط',
    editBarSelectedCount: (count) => `\u2066${count}\u2069 نقاط`,
    editBarStyleBtn: 'لون',
    editBarDuctShortBtn: 'الدكت',
    ductElbowRadiusModeLabel: 'نصف القطر',
    ductRadiusModeCenterline: 'سنترلاين R',
    ductRadiusModeHeel: 'نصف قطر خارجي (Heel)',
    ductHeelRadiusMmLabel: 'نصف قطر خارجي (mm)',
    ductThroatRadiusMmLabel: 'نصف قطر داخلي (mm)',
    ductTargetRadiusPlaceholder: 'نصف القطر (mm)',
    ductApplyHeelRadiusHint: 'تثبيت نصف القطر الخارجي (R_Heel = R_CL + W/2)',
    ductTotalArcLengthLabel: 'طول القوس الكلي',
    ductHeelArcLengthLabel: 'طول القوس الخارجي',
    ductPickedArcTitle: 'التقاط قوس لضبط الكوع',
    ductPickedArcTapPrompt:
      'انقر بين خطين مستقيمين لربط كوع بين النقطتين، أو قرب أي قوس بالمخطط',
    ductPickedArcRolePrompt: 'حدد أي قوس تم اختياره:',
    ductPickedArcRoleThroat: 'Throat (داخلي)',
    ductPickedArcRoleCenter: 'Center (منتصف)',
    ductPickedArcRoleHeel: 'Heel (خارجي)',
    ductPickedArcSecondWallHint: 'انقر قوس الجدار المقابل لتأكيد عرض الدكت',
    ductPickedArcNeedWidthHint: 'أدخل عرض الدكت (مم) أو انقر قوس الجدار المقابل لحساب الأنصاف الثلاثة',
    ductPickedArcConfirmedWidth: (widthMm) => `تم تأكيد العرض: \u2066${widthMm}\u2069 مم`,
    ductPickedArcApplyBtn: 'اعتماد الكوع',
    ductPickedArcClearBtn: 'مسح',
    ductRadiusSourcePickedFromDrawing: 'مختار من المخطط',
    ductAutoAlignBtn: 'محاذاة الخطوط',
    ductAutoAlignNotice: (snapped, arcs) =>
      `محاذاة CAD: ضبط \u2066${snapped}\u2069 نقطة · \u2066${arcs}\u2069 كوع آرك`,
    ductBridgeDetectedTag: 'ربط كوع بين نقطتين',
    ductBridgeConnectedNotice: (sweepDeg, radiusMm) =>
      radiusMm
        ? `تم ربط الخطين المستقيمين بكوع \u2066${sweepDeg}\u2069° (R=\u2066${radiusMm}\u2069 مم)`
        : `تم ربط الخطين المستقيمين بكوع \u2066${sweepDeg}\u2069°`,
    ductContinueEndpointTag: 'استكمال',
    ductContinueEndpointNotice: (sizeText, groupName) => {
      const details = [sizeText, groupName].filter(Boolean).join(' · ');
      return details
        ? `استكمال الرسم والطلبية من نقطة النهاية (\u2066${details}\u2069)`
        : 'استكمال الرسم والطلبية من نقطة نهاية الدكت';
    },
    ductContinueAnyPointTag: 'استكمال / تفريع',
    ductContinueAnyPointNotice: (sizeText, groupName) => {
      const details = [sizeText, groupName].filter(Boolean).join(' · ');
      return details
        ? `الاستكمال من نقطة على الخط (\u2066${details}\u2069)`
        : 'الاستكمال من نقطة على الخط';
    },
    ductCfmLabel: 'CFM التدفق',
    ductVelocityLabel: 'السرعة',
    ductVelocityHighBadge: 'سرعة عالية',
    ductBranchHereBtn: 'تفريع من هنا',
    ductBranchStartedNotice: (code) => `تم بدء فرع ${code} من نقطة الكونيكشن — حدّد نقاط الفرع`,
    ductVertexNextElLabel: 'المنسوب التالي ΔEL (mm)',
    ductRiserReadout: (riserM, elbows) => `رايزر رأسي: +\u2066${riserM}\u2069 م (\u2066${elbows}\u2069 كوع)`,
    ductDownstreamSizeHint: 'يمتد المقاس الجديد لما بعد هذه النقطة',
    ductTabCutList: 'قصّ التصنيع',
    ductCutListStandardJointLabel: 'طول الوصلة',
    ductConnectorTdc: 'فلانشة TDC',
    ductConnectorSlipDrive: 'Slip & Drive',
    ductFabricationStraightTitle: 'جدول قص القطع المستقيمة والفضلات',
    ductFabricationFittingsTitle: 'تفصيل الأكواع والريش التوجيهية',
    ductBranchTreeTitle: 'شجرة التفريعات وتجميع التدفق CFM',
    ductFullJointsShort: 'وصلات كاملة',
    ductCutRemnantsShort: 'قصّات',
    ductTurningVanesShort: 'ريش توجيه',
    ductTdcCornersShort: 'زوايا TDC',
    ductCleatsShort: 'كليتس',
    ductGasketShort: 'جوان عزل',
    ductCopyCutListBtn: 'نسخ قائمة القص',
    ductExportCutListCsvBtn: 'تصدير CSV القص',
    ductZoneNetworkBtn: 'شبكة المنطقة',
    ductZoneNetworkHint: 'اسحب مربعاً على منطقة لالتقاط الرئيسي والفروع والكونيكشن والأقواس وCFM دفعة واحدة.',
    ductZoneNetworkSuccessNotice: (trunks, branches, tees, cfmCount) =>
      `شبكة المنطقة: \u2066${trunks}\u2069 رئيسي · \u2066${branches}\u2069 فرع · \u2066${tees}\u2069 كونيكشن${cfmCount > 0 ? ` · \u2066${cfmCount}\u2069 CFM` : ''}`,
    ductZoneNetworkEmptyNotice: 'لم يتم العثور على شبكة دكت متصلة داخل هذه المنطقة.',
    ductStopCrossLinesLabel: 'توقف عند الخطوط العرضية',
    ductSnapToStopBtn: 'مد لخط الإيقاف',
    ductCaptureBoundedSegBtn: 'التقاط المقطع',
    ductStopLineBadge: 'خط إيقاف',
    ductOffsetStopBadge: 'بداية أوفست',
    ductEndCapStopBadge: 'نهاية دكت',
    ductDamperStopBadge: 'دنبر / فاصل',
    ductCrossWallStopBadge: 'خط قاطع',
    ductLineInfoTitle: 'معلومات خط الدكت',
    ductLineLayerLabel: 'الطبقة',
    ductLineSizeLabel: 'المقاس',
    ductLineSegTotalLabel: 'المقطع / الإجمالي',
    ductLineTagsLabel: 'نصوص الكاد',
    ductLineAheadLabel: 'أمام المسار',
    ductLineAutoFillHint: 'انقر لالتقاط خط الوسط وتعبئة المواصفات تلقائياً',
    ductSizeSourceTag: 'نص كاد',
    ductSizeSourceWall: 'عرض الجدارين',
    ductSizeSourceManual: 'يدوي',
    nudgeVertexTitle: 'تحريك',
    nudgeStepFine: '1px',
    nudgeStepCoarse: '5px',
    touchHoldAimHint: 'اضغط للوضع · اضغط مطولاً واسحب بالعدسة للتصويب · اسحب للتحريك',
    mouseDirectAimHint: 'حرّك المؤشر للتصويب · انقر للوضع · الأسهم لتحريك النقطة بدقة',
    smartDuctStripTitle: 'كشف ذكي',
    smartToggleLines: 'المسارات',
    smartToggleSymbols: 'الرموز',
    smartToggleTags: 'النصوص',
    smartAiAssistBtn: 'مساعد AI',
    smartAiAssistRunning: 'جاري المسح...',
    smartAutoProfileLabel: 'بروفايل تلقائي',
    smartLockedProfileLabel: 'مقفل',
    smartTraceLineBtn: 'تتبع الخط كامل',
    smartTraceLineBranchesBtn: 'الخط + الفروع',
    smartCountMatchingBtn: (count) => `عدّ الكل (\u2066${count}\u2069)`,
    smartAttachSymbolsBtn: (count) => `ربط الرموز (\u2066${count}\u2069)`,
    smartAttachRunBtn: 'ربط بالمسار',
    smartAttachedNotice: (count) => `تم ربط \u2066${count}\u2069 رمز تكييف مكتشف بمسار الدكت`,
    smartTracedBranchesNotice: (mainSegs, branchCount, attachedCount) =>
      `تم تتبع الخط الرئيسي (\u2066${mainSegs}\u2069 قطعة) + \u2066${branchCount}\u2069 فرع${attachedCount > 0 ? ` · ربط \u2066${attachedCount}\u2069 رمز` : ''}`,
    smartProfileSwitchedNotice: (shapeLabel) => `تحويل البروفايل تلقائياً → ${shapeLabel}`,
    smartAiOverlayNotice: (lines, symbols) =>
      `رصد مساعد AI \u2066${lines}\u2069 مسار دكت و\u2066${symbols}\u2069 رمز`,
    smartShapeShort: {
      RECTANGULAR: 'مربع',
      ROUND: 'دائري',
      FLEX: 'فلكسبل',
    },
    smartSymbolLabels: {
      DIFFUSER: 'ديفيوزر',
      VAV: 'صندوق VAV',
      FCU: 'وحدة FCU',
      DAMPER: 'دنبر',
      REDUCER: 'نقّاص',
      TEE: 'مشترك T',
    },
    ductSnapModeLabel: 'سناب الدكت',
    ductSnapStraight: 'مستقيم 90°',
    ductSnapFree: 'بدون سناب',
    ductSnapCad: 'سناب CAD',
    ductSnapFreeShort: 'حر',
    ductSnapStraightShort: '90°/45°',
    ductSnapCadShort: 'CAD',
    ductTargetLayersLabel: 'طبقات الدكت',
    ductTargetLayersAllVisible: 'كل المرئي',
    ductTargetLayersAutoDuct: 'تلقائي (دكت)',
    ductTargetLayersActiveCount: (count) => `\u2066${count}\u2069 ${count === 1 ? 'طبقة' : 'طبقات'}`,
    ductTargetLayersHint: 'حصر التقاط الدكت والكيعان والتتبع على الطبقات المختارة فقط',
    ductTargetLayersNoneMatch: 'لم يتم العثور على طبقات دكت تلقائياً',
    ductPickLayerFromDrawingBtn: 'التقاط من المخطط',
    ductPickLayerPrompt: 'انقر على أي خط دكت في المخطط لاكتشاف طبقته',
    ductPickLayerCancel: 'إلغاء الالتقاط',
    ductLayerPickedNotice: (name) => `تم اكتشاف طبقة الدكت: ${name}. تم حصر الأداة على هذه الطبقة!`,
    ductTargetThisLayerBtn: 'حصر على هذه الطبقة',
    ductLineInfoCollapseBtn: 'طي التفاصيل',
    ductLineInfoExpandBtn: 'عرض تفاصيل الدكت',
    ductReducerNextSizeBtn: 'نقّاص ← مقاس جديد',
    ductReducerNextSizeShort: 'مقاس جديد',
    ductReducerContinuedNotice: (sizeText) =>
      sizeText
        ? `تم حفظ المسار عند النقّاص — تابع الرسم بمقاس ${sizeText}`
        : 'تم حفظ المسار عند النقّاص — اكتب المقاس الجديد وتابع الرسم',
    ductReducerRecordedHint: 'تمت إضافة نقطة النقّاص — أدخل المقاس التالي أو تابع الرسم',
    ductReducerEndShapeLabel: 'الشكل التالي',
    ductMainLineNameLabel: 'اسم الخط الرئيسي',
    ductMainLineNamePlaceholder: 'مثال: خط التغذية الرئيسي AHU-1',
    ductInsideSegmentsTitle: 'القياسات داخل الخط الرئيسي',
    ductSegmentPrefix: 'قطعة',
    ductSegModeNormal: 'عادي / يدوي',
    ductSegModeAi: 'ذكاء AI',
    ductSegNameLabel: 'اسم المقطع',
    ductSegNamePlaceholder: 'مثال: منطقة A / قبل VAV-01',
    ductSegInfoLabel: 'معلومات / ملاحظات',
    ductSegInfoPlaceholder: 'مثال: معزول 25 مم · دنبر تحكم',
    ductSegAiReadBtn: 'قراءة المقطع بالـ AI',
    ductSegAiReadingBtn: 'جاري قراءة المقطع...',
    ductSegCadFillBtn: 'قراءة نصوص CAD',
    ductSegResetBtn: 'تبع الرئيسي',
    ductAiReadAllSegmentsBtn: 'قراءة الكل AI',
    ductSegSourceManual: 'يدوي',
    ductSegSourceAi: 'AI',
    ductSegSourceCad: 'CAD',
    ductSegInheritDefault: 'مقاس الرئيسي',
    ductSegCadNoTagNotice: 'لم يتم العثور على نص مقاس أو وسم كاد قريب من هذا المقطع',
    quantitiesTotalGiArea: 'إجمالي صاج الدكت',
    quantitiesTotalFittings: 'الأكواع والأوفست والقطع',
    quantitiesMainLineBaseLabel: 'مواصفات الخط الرئيسي',
    quantitiesPointsFittingsTitle: 'النقاط والأكواع والأوفست',
    quantitiesAddPointBtn: '+ إضافة نقطة',
    quantitiesOpenOnCanvasBtn: 'تعديل بالمخطط',
    quantitiesMainLineExpandBtn: 'التفاصيل',
    quantitiesSystemLabel: 'النظام',
    quantitiesExpandSummary: (pts, segs, fittings) =>
      `\u2066${pts}\u2069 نقطة · \u2066${segs}\u2069 مقطع${fittings > 0 ? ` · \u2066${fittings}\u2069 قطعة` : ''}`,
    quantitiesSearchPlaceholder: 'ابحث بالاسم، المقاس، النظام، الجيج...',
    quantitiesFilterAll: 'الكل',
    quantitiesFilterDucts: 'الدكت',
    quantitiesFilterOther: 'أخرى',
    quantitiesExpandAllBtn: 'فتح الكل',
    quantitiesCollapseAllBtn: 'طي الكل',
    quantitiesSplitSegBtn: '+ تقسيم',
    quantitiesSegCadBtn: 'CAD',
    quantitiesQuickAddOffset: '+ أوفست',
    quantitiesQuickAddElbow90: '+ كوع 90°',
    quantitiesQuickAddElbowArc: '+ آرك',
    quantitiesQuickAddReducer: '+ نقّاص',
    quantitiesQuickAddDamper: '+ دنبر',
    quantitiesOffsetTravelLabel: 'الوتر المائل',
    quantitiesOffsetRunLabel: 'المسافة الأفقية',
    quantitiesNoMatches: 'لا توجد قياسات تطابق البحث أو التصفية.',
    ductOrderPointsFittingsLabel: 'النقاط والقطع المرتبطة بالخط',
    ductEditLineBtn: 'تعديل المعلومات',
    ductLayerLinkedRunsLabel: 'الخطوط القابلة للتعديل بهذه الطبقة',
    ductLayerCaptureToEditBtn: 'التقاط خطوط الطبقة للتعديل',
    ductLayerNoCapturedRunsHint: 'لا توجد خطوط ملتقطة قابلة للتعديل لهذه الطبقة بعد. التقط خطوط الطبقة لتعديل مقاساتها وأكواعها وأوفستاتها.',
    ductActiveZoneTitle: (fromPt, toPt, segNum) =>
      `المنطقة النشطة · P${fromPt} ← P${toPt} (S${segNum})`,
    ductActiveZoneSpanLabel: 'هذا الضلع',
    ductAutoReducerOnChangeLabel: 'نقّاص تلقائي',
    ductZoneNamePlaceholder: 'اسم المنطقة (اختياري)...',
    ductSplitNewLineHint: 'أو فصل كمسار مستقل',
    ductDimUnitLabel: 'وحدة الإدخال',
    ductWidthUnitLabel: (u) => `العرض (${u})`,
    ductHeightUnitLabel: (u) => `الارتفاع (${u})`,
    ductDiameterUnitLabel: (u) => `القطر Ø (${u})`,
    ductElevationUnitLabel: (u) => `المنسوب (${u})`,
    ductReducerStartGroupLabel: 'مقاس البداية (W1 × H1)',
    ductReducerEndGroupLabel: 'مقاس النهاية (W2 × H2)',
    ductReducerStartWidthUnitLabel: (u) => `W1 عرض البداية (${u})`,
    ductReducerStartHeightUnitLabel: (u) => `H1 ارتفاع البداية (${u})`,
    ductReducerStartDiaUnitLabel: (u) => `Ø1 قطر البداية (${u})`,
    ductReducerEndWidthUnitLabel: (u) => `W2 عرض النهاية (${u})`,
    ductReducerEndHeightUnitLabel: (u) => `H2 ارتفاع النهاية (${u})`,
    ductReducerEndDiaUnitLabel: (u) => `Ø2 قطر النهاية (${u})`,
    ductOffsetDepthUnitLabel: (u) => `الأوفست (${u})`,
    ductReducerAlignLabel: 'اللفل (رأسي)',
    ductAlignMiddle: 'وسط',
    ductAlignFlatTop: 'سطح علوي',
    ductAlignFlatBottom: 'سطح سفلي',
    ductAlignMiddleShort: 'وسط',
    ductAlignFlatTopShort: 'علوي',
    ductAlignFlatBottomShort: 'سفلي',
    ductEccentricSideLabel: 'الجانب (أفقي)',
    ductSideCenter: 'وسط',
    ductSideLeft: 'يسار',
    ductSideRight: 'يمين',
    ductElRefLabel: 'المرجع',
    ductElRefCl: 'CL',
    ductElRefBop: 'BOP',
    ductElRefTop: 'TOP',
    ductOffsetDropLabel: 'أوفست نزول ↓',
    ductOffsetRiseLabel: 'أوفست صعود ↑',
    ductOffsetLateralLabel: 'أوفست جانبي ↔',
    ductOffsetUpName: 'أوفست صعود',
    ductOffsetDownName: 'أوفست نزول',
    ductElbowName: 'كوع',
    ductOffsetSlantLabel: 'الطول 3D',
    ductOffsetElbowsLabel: (deg) => `2× كوع ${deg}°`,
    ductOffsetAutoSyncedHint: 'محسوب تلقائياً من فرق المنسوب',
    ductReducerTwoWaySyncHint: 'مرتبط ثنائياً مع النقّاص والقطعة التالية',
    ductQuickChipsTitle: 'القطع',
    ductSegKindLabel: 'نوع القطعة',
    ductSegKindStraight: 'مستقيم',
    ductSegKindReducer: 'نقّاص',
    ductSegKindOffset: 'أوفست',
    ductAutoTag: 'تلقائي',
    ductAutoReducerToast: (segLabel, fromSize, toSize) =>
      `تم تحويل ${segLabel} تلقائياً إلى نقّاص (${fromSize} ← ${toSize})`,
    ductAutoOffsetToast: (segLabel, depthText) =>
      `تم تحويل ${segLabel} تلقائياً إلى أوفست (${depthText})`,
    measureHeelWidthLabel: 'العرض (للكوع)',
    measureSegLevelLabel: 'المنسوب Lvl',
    measureSegSizeLabel: 'المقاس W×H',
    measureGeneralFittingBadgeLabel: 'تصنيف تلقائي',
    quantitiesExportHtml: 'تصدير HTML أوفلاين',
    quantitiesWideViewBtn: 'توسيع الجدول',
    quantitiesCompactViewBtn: 'تصغير',
    quantitiesCatStraight: 'مستقيم',
    quantitiesCatReducer: 'نقّاص',
    quantitiesCatOffset: 'أوفست',
    quantitiesCatElbow: 'كوع',
    quantitiesCatFittings: 'ملحقات',
    quantitiesLocateBtn: 'تحديد على المخطط',
    quantitiesEditItemBtn: 'تعديل',
    quantitiesColorLabel: 'اللون',
    quantitiesBreakdownTitle: 'تفصيل المسار',
    quantitiesOffsetDirLabel: 'اتجاه الأوفست',
    quantitiesOffsetAngleLabel: 'زاوية الكوع',
    quantitiesHtmlStraightSchedule: 'جدول القطع المستقيمة (Straight Ducts)',
    quantitiesHtmlReducerSchedule: 'جدول النقّاصات والانتقالات (Reducers)',
    quantitiesHtmlOffsetSchedule: 'جدول الأوفستات (Offsets)',
    quantitiesHtmlElbowSchedule: 'جدول الأكواع والملحقات (Elbows & Fittings)',
    ductPickLeaderBtn: 'قراءة سهم / تاج',
    ductPickLeaderShortBtn: 'سهم / تاج',
    ductPickLeaderActiveHint: 'اضغط بالشبكة على السهم/التاج أو اسحب مربعاً حول نص المقاس/المنسوب/CFM لقراءة ما داخل المربع فقط.',
    ductPickLeaderBoxBadge: 'قراءة داخل المربع',
    ductPickLeaderReadingAi: 'جاري قراءة التاج...',
    ductPickLeaderAppliedToast: (summary: string) => `تمت تغذية الدكت من التاج: ${summary}`,
    ductPickLeaderAppliedForwardToast: (fromPointNum: number, summary: string) =>
      `تم التطبيق من P${fromPointNum} فصاعداً: ${summary}`,
    ductPickLeaderSelectSegmentFirstToast:
      'اختر مقطعاً أولاً لتطبيق قراءة السهم أثناء تعديل مسار محفوظ.',
    ductActiveZoneForwardHint: 'التاج النشط للأمام حتى تغييره',
    ductPickLeaderNoTagToast: 'لم يُعثر على مقاس أو منسوب أو تدفق (CFM / L/s) في هذا الموضع.',
    ductLeaderTagBadge: 'تاج بسهم إشارة',
    measurePickTextBtn: 'قراءة نص',
    measurePickTextShort: 'نص',
    measurePickTextActiveHint: 'اضغط على النص/السهم أو اسحب مربعاً حول النص (مثل duct 30830) لإضافته كمعلومة للقياس.',
    measurePickTextReading: 'جاري قراءة النص...',
    measurePickTextAppliedToast: (summary: string) => `تمت إضافة المعلومة: ${summary}`,
    measurePickTextNoTextToast: 'لم يُعثر على نص مقروء في هذا الموضع.',
    measureDraftInfoBadge: (label: string) => `المعلومة: ${label}`,
    measureClearDraftInfoAria: 'مسح المعلومة الملتقطة',
    measureReadSplitReducerOffsetToast: (redSummary, offSummary) =>
      `تم فصل القطع: نقّاص (${redSummary}) + أوفست (${offSummary})`,
    measureReadTargetSelectedBadge: 'القطعة المحددة',
    measureReadTargetNextBadge: 'الخط القادم',
    measureReadAdvanceNextBtn: 'القطعة التالية',
    ductLineApplyBtn: 'تعبئة الأداة',
    ductFlowUnitLabel: 'التدفق',
    ductFlowLpsShort: 'L/s',
    ductFlowCfmShort: 'CFM',
    ductQuickEditCloseLabel: 'إغلاق محرر المقطع',
    ductQuickEditDoneBtn: 'تم',
    hintClearance: 'مرّر المؤشر بين وجه الدكت والجدار لقياس الخلوص الصافي تلقائياً · انقر لحفظ البعد',
    hintMobileClearance: 'انقر أو اسحب بالعدسة لقياس الخلوص بالليزر',
    clearanceModeAuto: 'ليزر تلقائي',
    clearanceModeCross: '4 اتجاهات',
    clearanceModePick: 'نقطة بداية',
    clearancePickPrompt: 'انقر نقطة البداية (أو حافة) لبدء القياس',
    clearancePickTargetHint: 'وجّه المؤشر لنقطة النهاية أو الجدار ثم انقر للحفظ',
    clearanceUnlockBtn: 'فك القفل',
    clearanceNoTargetHint: 'حرّك المؤشر بين جدار ودكت',
    clearanceSavedNotice: (gapText) => `تم حفظ الخلوص · ${gapText}`,
    clearanceLockedNotice: (label) => `تم تثبيت المرجع: ${label}`,
    clearanceAxisDirLabels: {
      AUTO_SHORTEST: 'الأصغر',
      N: 'أعلى',
      S: 'أسفل',
      E: 'يمين',
      W: 'يسار',
    },
    clearanceAxisLockLabels: {
      AUTO: 'تلقائي',
      H: 'أفقي ↔',
      V: 'رأسي ↕',
    },
    clearanceSnapBtn: 'التقاط الحواف',
    clearanceSnapOffBtn: 'تحريك حر',
    clearanceAnchorPointBtn: 'من نقطة',
    clearanceAnchorEdgeBtn: 'حافة منزلقة',
    clearancePointLockedNotice: 'تم تثبيت نقطة البداية · انقر نقطة النهاية',
    clearanceSurfaceNames: {
      DUCT_OUTER: 'وجه الدكت',
      CAD_WALL: 'جدار',
      CAD_OBJECT: 'عنصر CAD',
      RASTER_EDGE: 'حافة المخطط',
      MANUAL: 'نقطة',
    },
    clearanceRulePresetLabel: 'القاعدة',
    clearanceRulePresetNames: {
      WALL_DUCT: 'جدار ↔ دكت (100 مم)',
      DUCT_DUCT: 'دكت ↔ دكت (150 مم)',
      ACCESS_SIDE: 'ممر صيانة (400 مم)',
      VERTICAL_Z: 'خلوص رأسي / سقف (150 مم)',
      CUSTOM: 'مخصص',
    },
    clearanceRuleShortNames: {
      WALL_DUCT: 'جدار 100',
      DUCT_DUCT: 'دكت 150',
      ACCESS_SIDE: 'صيانة 400',
      VERTICAL_Z: 'رأسي 150',
      CUSTOM: 'مخصص',
    },
    clearanceSaveAllBtn: 'حفظ الكل',
    clearanceAutoAuditBtn: 'فحص تلقائي',
    clearanceSlabElLabel: 'منسوب السقف',
    clearanceSlabElPlaceholder: 'مم',
    clearanceFixNoteLabel: 'ملاحظة التعديل',
    clearanceFixNotePlaceholder: 'أضف ملاحظة تعديل موقعي...',
    clearanceZClashLabel: 'تعارض رأسي',
    clearanceZGapLabel: 'خلوص رأسي',
    clearanceSavedAllNotice: (count) => `تم حفظ ${count} اتجاهات خلوص`,
    clearanceAuditDoneNotice: (savedCount, clashCount) =>
      clashCount > 0
        ? `اكتمل الفحص · ${savedCount} خلوص (${clashCount} تعارض)`
        : `اكتمل الفحص · تم فحص ${savedCount} خلوص`,
    clearanceAuditEmptyNotice: 'ارسم الدكت أولاً لتشغيل الفحص التلقائي للخلوص',
    quantitiesFilterClearance: 'الخلوصات',
    quantitiesClearanceGapTag: 'خلوص',
    pwaInstallBtn: 'تثبيت التطبيق',
    pwaInstallModalTitle: 'تثبيت ScaleMeter على أندرويد',
    pwaInstallSubtitle: 'تطبيق ميداني بملء الشاشة · بدون أشرطة المتصفح · يعمل بدون إنترنت',
    pwaInstallNowBtn: 'تثبيت مباشر بضغطة واحدة',
    pwaInstallStep1Android: '1. اضغط قائمة متصفح كروم أو إيدج (⋮) في أعلى الزاوية.',
    pwaInstallStep2Android: '2. اختر "تثبيت التطبيق" أو "الإضافة إلى الشاشة الرئيسية" للحصول على أيقونة التطبيق.',
    pwaInstallOfflineTitle: 'جاهز للعمل الميداني على أندرويد',
    pwaInstallOfflinePoints: [
      'قياس ملفات PDF وDWG/DXF والصور محلياً بالكامل بدون إنترنت',
      'دعم زر الرجوع في أندرويد لإغلاق النوافذ والأدوات بسلاسة',
      'تصدير ومشاركة فورية لملفات HTML/CSV داخل Documents/ScaleMeter',
    ],
    pwaApkBuildNote: 'ملف التثبيت APK الأصلي يُبنى عبر Capacitor Android (الأمر npm run cap:sync أو عبر GitHub Actions).',
    pwaIosInstallBody: 'اضغط زر المشاركة في المتصفح ثم اختر "إضافة إلى الشاشة الرئيسية" للعمل بملء الشاشة وبدون إنترنت.',
    pwaAndroidChromeHint: 'من قائمة متصفح كروم (⋮) اختر "تثبيت التطبيق" أو "الإضافة إلى الشاشة الرئيسية" للعمل بالموقع بدون إنترنت.',
    offlineBannerText: 'وضع عدم الاتصال · مشاريعك المحفوظة وأدوات القياس والتصدير تعمل محلياً بالكامل.',
    shareBtn: 'مشاركة',
    androidSavedToDocumentsNotice: (file) => `تم الحفظ في Documents/ScaleMeter/${file}`,
    androidSharedNotice: (file) => `تمت مشاركة ${file}`,
    ductLineCounterBadge: (lineNum, startedCount, isStarted) =>
      isStarted
        ? `خط #\u2066${lineNum}\u2069 · \u2066${startedCount}\u2069 مبدوء`
        : `التالي #\u2066${lineNum}\u2069 · \u2066${startedCount}\u2069 محفوظ`,
    ductOptionGroupLabel: 'مجموعة الخيارات',
    ductOptionGroupPlaceholder: 'مجموعة مستقلة تلقائياً (أو اكتب Zone / AHU)...',
    ductOptionGroupOwnBtn: 'مجموعة مستقلة',
    ductExportStatusAll: 'الكل',
    ductExportStatusPending: 'غير منتهي',
    ductExportStatusExported: 'منتهي',
    ductExportProgressLabel: (exported, total) => `منتهي \u2066${exported}/${total}\u2069`,
    ductOrderRemainingOnlyBtn: 'المتبقي فقط',
    ductExportStatusDoneBadge: 'منتهي',
    ductExportStatusPendingBadge: 'غير منتهي',
    ductMarkExportedBtn: 'تحديد كمنتهي',
    ductResetPendingBtn: 'تحديد كغير منتهي',
    ductMarkGroupDoneBtn: 'تحديد المجموعة كمنتهية',
    ductResetGroupPendingBtn: 'إعادة تعيين المجموعة',
    ductResetAllPendingBtn: 'إرجاع الكل لغير منتهي',
    ductSmartNameGroupsBtn: 'تسمية ذكية للكل',
    ductSmartNameGroupsTitle: 'تسمية ذكية لجميع المجموعات تلقائياً',
    ductSmartStrategyAuto: 'تسمية ذكية',
    ductSmartStrategySysSize: 'النظام + المقاس',
    ductSmartStrategySplitOwn: 'مجموعة لكل خط',
    ductSmartStrategyPrefix: 'بادئة مخصصة',
    ductSmartPrefixPlaceholder: 'البادئة (مثال: منطقة، دور-1)...',
    ductApplySmartNamesBtn: 'تطبيق الأسماء',
    ductSmartNamesAppliedToast: (groupCount) => `تمت التسمية الذكية لـ \u2066${groupCount}\u2069 مجموعة`,
    ductMarkedExportedToast: (count) => `تم تحديد \u2066${count}\u2069 خط دكت كمنتهي`,
    ductRenameGroupPlaceholder: 'اسم المجموعة...',
    ductMoveToGroupLabel: 'المجموعة',
    ductExportedFilterEmptyNotice: 'لا توجد خطوط دكت تطابق فلتر الحالة الحالي.',
    ductExportSelectAllBtn: 'الكل',
    ductExportSelectNoneBtn: 'لا شيء',
    ductExportSelectNotDoneBtn: 'غير منتهي',
    ductExportSelectDoneBtn: 'منتهي',
    ductExportSelectedCountLabel: (selected, total) => `محدد \u2066${selected} / ${total}\u2069 خط`,
    ductMarkSelectedDoneBtn: 'تحديد المحدد كمنتهي',
    ductMarkSelectedNotDoneBtn: 'تحديد المحدد كغير منتهي',
    ductExportHtmlBtn: 'تصدير HTML',
    ductGuidelineTitle: 'دليل الجيج والوزن (SMACNA 0.50m–1.25m)',
    ductGuidelineSubtitle: 'حدد مقاس الدكت (بالمتر) والجيج وعرض/طول اللوح لحساب الوزن كجم بدقة.',
    ductGuidelinePresetSmacna: 'قياسي SMACNA',
    ductGuidelinePresetMetric: '0.50م–1.25م',
    ductGuidelinePresetHeavy: 'ثقيل 0.5–1.25م',
    ductGuidelineResetBtn: 'استعادة',
    ductGuidelineAddRuleBtn: 'إضافة قاعدة',
    ductGuidelineMaxSizeMLabel: 'أقصى مقاس (م)',
    ductGuidelineGaugeLabel: 'الجيج',
    ductGuidelineUpperGaugeLabel: 'جيج فوق الحد الأقصى',
    ductGuidelineSheetWidthLabel: 'عرض اللوح (م)',
    ductGuidelineSheetLengthLabel: 'طول اللوح (م)',
    ductGuidelineWeightChartBtn: 'جدول أوزان SMACNA (26–16 Ga)',
    ductGuidelineOpenBtn: 'دليل الجيج',
    ductTabGuideline: 'الدليل',
    ductCadToolsToggleBtn: 'أدوات المسح',
    ductGuidelineRangeCol: 'نطاق المقاس (م)',
    ductGuidelineThickCol: 'السمك',
    ductGuidelineKgPerSqMCol: 'كجم/م²',
    ductGuidelineKgPerSheetCol: 'كجم/لوح',
    quantitiesTotalGiWeight: 'الوزن التقديري GI',
    quantitiesGroupFlat: 'قائمة',
    quantitiesGroupSystem: 'النظام',
    quantitiesGroupShape: 'الشكل',
    quantitiesGroupGauge: 'الجيج',
    quantitiesGroupPage: 'الصفحة',
    quantitiesGroupStatus: 'الحالة',
    quantitiesSortSize: 'المقاس ↓',
    quantitiesSortPage: 'الصفحة',
    quantitiesViewRunsBtn: 'الخطوط والبنود',
    quantitiesViewMatrixBtn: 'تجميع المقاسات والجيج',
    quantitiesResetFiltersBtn: 'إعادة ضبط الفلاتر',
    quantitiesSearchMatchCount: (shown: number, total: number) => `${shown} من ${total}`,
    ductGuidelinePresetShopWidth: 'حسب العرض W',
    ductJointingWeightLabel: 'الوصلات (كجم)',
    ductNetWeightLabel: 'الوزن الصافي',
    ductTotalWeightLabel: 'الوزن الإجمالي',
    ductShopWidthTableTitle: 'جدول الجيج حسب العرض W (مم)',
    ductCalcTitle: 'حاسبة المساحة والوزن للقطع',
    ductCalcFittingLabel: 'نوع القطعة',
    ductCalcAddToListBtn: 'إضافة للقائمة',
    ductCalcClearListBtn: 'مسح',
    ductCalcBatchListTitle: 'البنود المحسوبة',
    ductCalcFittingNames: {
      STRAIGHT: 'مستقيم (Straight)',
      ELBOW: 'كوع (Elbow)',
      REDUCING_ELBOW: 'كوع نقّاص (Reducing elbow)',
      REDUCER: 'نقّاص (Reducer)',
      DROP_NECK: 'رقبة نازلة (Drop neck)',
      END_CAP: 'طبة نهاية (End cap)',
      OFFSET: 'أوفست (Offset)',
      TRANSITION: 'تحويلة دائري (Transition)',
      TEE: 'مشترك (Tee)',
      RADIUS_TEE: 'مشترك دائري (Radius tee)',
    },
    settingsPanelTitle: 'إعدادات مساحة العمل',
    settingsOpenBtnLabel: 'الإعدادات',
    settingsSearchPlaceholder: 'ابحث في الإعدادات (مثال: التقاط، داكن، جيج، ملم)...',
    settingsNoMatches: 'لا توجد إعدادات تطابق البحث.',
    settingsClearSearchBtn: 'مسح البحث',
    settingsTabDisplay: 'العرض و CAD',
    settingsTabSnapDraw: 'الالتقاط والرسم',
    settingsTabHvac: 'الدكت والصاج',
    settingsTabGeneral: 'عام والوحدات',
    settingsGroupSheetAppearance: 'خلفية المخطط والوضوح',
    settingsGroupOverlays: 'التسميات والعناصر الإيضاحية',
    settingsGroupLineStyle: 'النمط الافتراضي للخطوط',
    settingsGroupPrecisionSnap: 'دقة الالتقاط المغناطيسي',
    settingsGroupDrawingFlow: 'سلوك الرسم والقياس',
    settingsGroupToolDefaults: 'افتراضيات الأدوات',
    settingsGroupDuctSpecs: 'وحدة الدكت ومعيار الجيج',
    settingsGroupSheetDimensions: 'أبعاد لوح الصاج GI',
    settingsGroupLocaleUnits: 'اللغة ووحدات المخطط',
    settingsGroupCalibrationScope: 'نطاق معايرة المقياس',
    settingsGroupActionsReset: 'الاختصارات والاستعادة',
    settingsDescSheetTheme: 'التبديل بين خلفية الورق الفاتحة ووضع المخطط الداكن Dark CAD.',
    settingsDescCadWeight: 'تقوية سماكة خطوط DWG/CAD لتسهيل قراءتها على الشاشة.',
    settingsDescLabels: 'إظهار أو إخفاء تسميات القياسات والأبعاد على المخطط.',
    settingsDescLabelSize: 'تصغير حجم مربعات الأبعاد حتى لا تغطي تفاصيل المخطط.',
    settingsDescSegmentEdges: 'عرض طول كل مقطع منفصل على المسارات المتعددة والدكت.',
    settingsDescHighlightShapes: 'تمييز أشكال وخطوط الطبقات الهندسية تلقائياً عند التمرير.',
    settingsDescSnapEnabled: 'الالتقاط المغناطيسي بنقاط النهاية والزوايا والمنتصف.',
    settingsDescGeometrySnap: 'الالتقاط المباشر على خطوط وجدران ومراكز CAD.',
    settingsDescOrtho: 'تقييد الرسم بالزاوية القائمة 90° أفقياً وعمودياً.',
    settingsDescCommonAngleSnap: 'جذب مغناطيسي مرن للزوايا الشائعة 45° و 90° ضمن حدود الحساسية المحددة.',
    settingsDescChainMode: 'بدء القياس الجديد تلقائياً من نقطة نهاية القياس السابق.',
    settingsDescHoverMeasure: 'عرض القياس والخلوص مباشرة أثناء تحريك المؤشر.',
    settingsDescDuctSnapMode: 'السلوك الافتراضي للتوصيل التلقائي أثناء رسم مسار الدكت.',
    settingsDescClearanceMode: 'وضع قياس الخلوص بالليزر بين وجه الدكت والجدران.',
    settingsDescDuctDimUnit: 'وحدة إدخال مقاسات العرض والارتفاع والمناسيب في أداة الدكت.',
    settingsDescApplyAllPages: 'تطبيق المقياس المعايَر حديثاً على جميع صفحات ملف PDF.',
    settingsOpenFullGuidelineBtn: 'فتح جدول الجيج وحاسبة القطع',
    settingsOpenShortcutsBtn: 'عرض اختصارات لوحة المفاتيح',
    settingsResetDefaultsBtn: 'استعادة افتراضيات العرض والالتقاط',
    settingsResetDoneNotice: 'تمت استعادة إعدادات العرض والرسم للافتراضي.',
    settingsResetTabBtn: 'استعادة التبويب',
    settingsSearchMatchCount: (count) => `${count} إعداد مطابق`,
    settingsCustomizedCount: (count) => `${count} مخصص`,
    settingsAllDefaultLabel: 'الإعدادات الافتراضية مفعّلة',
    settingsLivePreviewLabel: 'معاينة مباشرة على المخطط',
    guidelineSubTabRules: 'قواعد الجيج',
    guidelineSubTabWeights: 'الألواح والأوزان',
    guidelineSubTabCalculator: 'الحاسبة',
    quantitiesSettingsBtn: 'الإعدادات',
    quantitiesSettingsTitle: 'تنظيم الجدول والتصفية',
    quantitiesSettingsSortLabel: 'ترتيب الصفوف',
    quantitiesSortDefault: 'ترتيب الرسم',
    quantitiesSortLength: 'الطول ↓',
    quantitiesSortGiArea: 'مساحة الصاج ↓',
    quantitiesSortWeight: 'الوزن ↓',
    quantitiesSortName: 'الاسم (أ–ي)',
    quantitiesShowBreakdownLabel: 'عرض التفاصيل',
    quantitiesShowBreakdownOn: 'مفصّل',
    quantitiesShowBreakdownOff: 'مختصر',
    quantitiesTabMainLine: 'الخط الرئيسي',
    quantitiesTabSegments: 'المقاطع',
    quantitiesTabPoints: 'النقاط والقطع',
    quantitiesStrokeWidthLabel: 'سماكة الخط',
    quantitiesDoneEditingBtn: 'تم',
    quantitiesReturnToTableBtn: 'العودة للكميات',
    quantitiesJumpHintText: 'انقر على أي صف أو قطعة للانتقال إليها على المخطط',
    quantitiesJumpSegmentTitle: 'انتقال للمقطع على المخطط',
    quantitiesJumpPointTitle: 'انتقال للنقطة على المخطط',
    fittingsNavSearchPlaceholder: 'ابحث في القطع أو المقاسات أو الخطوط...',
    fittingsCatAll: 'الكل',
    fittingsCatElbow: 'أكواع',
    fittingsCatOffsetReducer: 'نقّاصات وأوفست',
    fittingsCatTeeBranch: 'تفريعات Tee',
    fittingsCatDamperTerm: 'دنابر ومخارج',
    fittingsCatCapSymbol: 'أغطية ورموز',
    fittingsPrevBtn: 'السابق',
    fittingsNextBtn: 'التالي',
    fittingsClearFocusBtn: 'إلغاء',
    fittingsOpenCalcBtn: 'حاسبة المساحة والوزن',
    fittingsCadGroupsHeading: 'القطع المكتشفة والطلبية',
    fittingsDrawnHeading: 'قطع المسارات المرسومة',
    fittingsExpandInstances: 'العناصر',
    fittingsJumpToBtn: 'تركيز',
    fittingsPrevRunPointBtn: 'القطعة السابقة',
    fittingsNextRunPointBtn: 'القطعة التالية',
    minClearanceLabel: 'الحد الأدنى',
    clearancePassLabel: 'مطابق',
    clearanceWarnLabel: 'ضيق',
    clearanceClashLabel: 'تعارض',
    clearanceDeficitText: (deficitText) => `عجز ${deficitText}`,
    clearanceMarginText: (marginText) => `+${marginText} سماح`,
    clearanceFilterAll: 'كل الخلوصات',
    clearanceFilterClash: 'تعارض',
    clearanceFilterWarn: 'ضيق',
    clearanceFilterPass: 'مطابق',
    settingsDescMinClearance: 'الحد الأدنى للخلوص (مم) لتصنيف القياس كـ مطابق أو ضيق (+20%) أو تعارض.',
    ductFrictionLabel: 'الاحتكاك',
    ductEqDiaLabel: 'قطر مكافئ',
    ductAspectAlertLabel: 'نسبة > 4:1',
    ductInsulLabel: 'العزل',
    ductWeightShort: 'الوزن',
    ductSheetsShort: 'الألواح',
    ductHudMoreDetailsBtn: 'تفاصيل أكثر',
    ductHudShowLessBtn: 'مختصر',
    ductInsulationLabel: 'العزل الحراري للدكت',
    ductInsulationThicknessLabel: 'سماكة العزل (مم)',
    settingsDescDuctInsulation: 'حساب مساحة العزل الخارجي (م²) مع احتساب سماكة العزل.',
    ductCalcAddToProjectBtn: 'إضافة لطلبية المشروع',
    ductCalcAddBatchToProjectBtn: 'إضافة الكل لطلبية المشروع',
    ductCalcAddedNotice: (count) => `تمت إضافة \u2066${count}\u2069 بند إلى طلبية المشروع`,
    ductCalcTakeoffSourceTag: 'حاسبة',
    measureModeP2P: 'نقطة لنقطة',
    measureModeArc: 'قوس / نصف قطر',
    measureModeAuto: 'التقاط تلقائي',
    measureFinishBtn: 'إنهاء',
    measureSegmentStraightShort: 'خط',
    measureSegmentArcShort: 'مقطع قوس',
    measureArcMethodAuto2Pt: 'ذكي ٢ نقطة',
    measureArcMethod90: 'كوع ٩٠°',
    measureArcMethod180: 'نصف دائرة ١٨٠°',
    measureArcMethod3Pt: '٣ نقاط',
    measureArcFlipBtn: 'عكس',
    measureArcStepHint: (step, method = 'AUTO_2PT') =>
      method === 'THREE_PT'
        ? step === 0
          ? 'انقر على قوس/دائرة CAD أو اختر بداية القوس (١/٣)'
          : step === 1
            ? 'اختر نقطة على القوس (٢/٣)'
            : 'اختر نهاية القوس (٣/٣)'
        : step === 0
          ? 'انقر قوس/دائرة CAD أو اضغط الطرف الأول للكوع/نصف الدائرة (١/٢)'
          : 'اضغط الطرف الثاني لإكمال القوس · اضغط F أو عكس لتبديل الجهة (٢/٢)',
    measureArcCapturedNotice: 'تم قياس القوس ونصف القطر',
    ductElbowSubModeAuto: 'تلقائي / قوس CAD',
    ductElbowSubModeManual: 'يدوي ٣ نقاط',
    ductElbowManualPrompt: 'كوع يدوي ٣ نقاط: اختر البداية ← نقطة المنتصف ← النهاية',
    ductElbowManualStepHint: (step) =>
      step === 0
        ? '١/٣ بداية الكوع'
        : step === 1
          ? '٢/٣ منتصف القوس'
          : '٣/٣ نهاية الكوع',
    groupBarNewGroupBtn: 'مجموعة جديدة',
    groupBarResumeLabel: 'متابعة',
    groupBarPlaceholder: 'اسم المجموعة (مثال: Duct ISU)...',
    groupBarStartBtn: 'بدء',
    groupBarEndBtn: 'إنهاء',
    groupBarReadInfoBtn: 'قراءة Info',
    groupBarClearSpecBtn: 'مسح المقاس',
    groupBarNoSpecHint: 'اقرأ Info أو ارسم لتثبيت المقاس',
    groupBarNextLineTag: 'الخط القادم',
    groupBarStartedNotice: (name) => `تم بدء مجموعة "${name}"`,
    groupBarResumedNotice: (name) => `تمت متابعة مجموعة "${name}"`,
    groupBarEndedNotice: 'تم إغلاق جلسة المجموعة',
    groupBarSpecClearedNotice: 'تم مسح المقاس المحمول مع بقاء المجموعة فعالة',
    groupBarSpecCapturedNotice: (summary) => `المقاس المحمول: ${summary}`,
    groupBarQueuedReducerNotice: (fromTo, alignmentLabel) =>
      `الخط القادم سيُحسب نقّاص (${fromTo}) · ${alignmentLabel}`,
    groupBarAppliedReducerNotice: (fromTo, alignmentLabel) =>
      `تم اعتماد النقّاص (${fromTo}) · ${alignmentLabel}`,
    reducerAlignLabel: 'مستوى النقّاص',
    reducerAlignFlatTop: 'سطح علوي',
    reducerAlignMiddle: 'وسط',
    reducerAlignFlatBottom: 'سطح سفلي',
    quantitiesGroupSession: 'المجموعة',
    quantitiesGroupRollupsHeading: 'ملخص مجموعات القياس',
    quantitiesUngroupedLabel: 'قياسات غير مجمّعة',
    angleModeThreePt: '٣ نقاط',
    angleModeTwoLines: 'تقاطع خطين',
    angleModeBaselineH: 'عن الأفقي ↔',
    angleModeBaselineV: 'عن الرأسي ↕',
    angleSpanInterior: '0–180°',
    angleSpanSupplement: '180°−θ',
    angleSpanReflex: '>180°',
    angleSlopeBtn: 'الميل %',
    anglePrecisionBtn: '0.01°',
    angleStepHint: (mode, step) =>
      mode === 'TWO_LINES'
        ? step === 0
          ? 'تقاطع خطين: انقر على الضلع الأول أو خط CAD (١/٢)'
          : 'تقاطع خطين: انقر الضلع الثاني لحساب تقاطع الزاوية تلقائياً (٢/٢)'
        : mode === 'BASELINE_H'
          ? step === 0
            ? 'الميل عن الأفقي: انقر ضلعاً واحداً مباشرة أو حدد البداية والنهاية'
            : 'انقر نقطة النهاية لحساب الزاوية ونسبة الميل % عن الأفقي'
          : mode === 'BASELINE_V'
            ? step === 0
              ? 'الانحراف عن الرأسي: انقر ضلعاً واحداً مباشرة أو حدد نقطتين'
              : 'انقر نقطة النهاية لقياس الانحراف عن الرأسي'
            : step === 0
              ? 'زاوية ٣ نقاط: انقر نهاية الضلع الأول (١/٣)'
              : step === 1
                ? 'انقر رأس الزاوية (٢/٣)'
                : 'انقر نهاية الضلع الثاني (٣/٣)',
    anglePickSecondEdgeNotice: 'تم تثبيت الضلع ١ · انقر الضلع ٢ المتقاطع معه',
    angleParallelNotice: 'الخطان متوازيان — اختر خطين متقاطعين',
    angleNeedEdgeNotice: 'حرّك المؤشر مباشرة فوق ضلع أو خط أولاً',
    ductTracedLineModeLabel: 'مرجع الخط',
    ductTracedLineOuterBtn: 'حافة خارجية ← المنتصف',
    ductTracedLineCenterBtn: 'خط المنتصف',
    ductFlipSideBtn: 'عكس الاتجاه',
    ductSideSourceAutoCad: 'كشف CAD',
    ductSideSourceSideA: 'الجهة أ',
    ductSideSourceSideB: 'الجهة ب',
    ductEdgeFlippedNotice: 'تم عكس جهة الدكت بالنسبة للخط الخارجي المرسوم',
    ductNeedWidthOuterNotice: 'أدخل العرض (W) لإزاحة الخط الخارجي إلى المنتصف',
    convertAllToDuctBtn: 'تحويل للدكت',
    convertGroupToDuctBtn: 'تحويل للدكت',
    convertBatchHeader: (count) => `تحويل ${count} قياس إلى أداة الدكت`,
    convertBatchOuterHint: 'يزيح الخطوط والأكواع بمقدار نصف العرض (W/2) إلى خط المنتصف',
    convertBatchFallbackWidthLabel: 'عرض افتراضي',
    convertBatchConfirmBtn: (count) => `تحويل (${count})`,
    convertBatchDoneNotice: (count, isOuter) =>
      isOuter
        ? `تم تحويل ${count} قياس من الحافة الخارجية إلى خط المنتصف للدكت`
        : `تم تحويل ${count} قياس إلى أداة الدكت`,
    convertBatchScopeSelectedBtn: 'المحدد',
    convertBatchScopePageBtn: 'كل الصفحة',
  },
};
