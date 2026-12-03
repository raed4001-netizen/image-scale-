import {
  AppLanguage,
  DuctConnectorStyle,
  DuctFabricationFittingSpec,
  DuctFabricationStraightSpec,
  DuctFabricationSummary,
  DuctGaugeGuidelineConfig,
  HvacSystemCategory,
  MeasurementItem,
  PageCalibration,
} from '../types/scalemeter';
import { TRANSLATIONS } from '../i18n/translations';
import { formatMmForUnit } from './ductSnapAndReducer';
import { resolveRunSectionsWithElevations } from './hvacSectionSizingEngine';
import {
  DuctDimUnit,
  formatDuctSizeTupleForUnit,
  resolveDuctSegmentDisplayNameAndInfo,
  resolveDuctVertexFittingDisplayNameAndInfo,
} from './hvacFittingAutoNameInfo';

export interface BuildFabricationCutListInput {
  measurements: MeasurementItem[];
  pageWidthPx: number;
  pageHeightPx: number;
  calibration: PageCalibration | undefined;
  language: AppLanguage;
  standardJointMm?: number;
  connectorStyle?: DuctConnectorStyle;
  dimUnit?: DuctDimUnit;
  gaugeGuideline?: DuctGaugeGuidelineConfig | null;
}

export function buildHvacFabricationCutList(
  input: BuildFabricationCutListInput
): DuctFabricationSummary {
  const {
    measurements,
    pageWidthPx,
    pageHeightPx,
    calibration,
    language,
    standardJointMm = 1200,
    connectorStyle = 'TDC',
    dimUnit = 'mm',
    gaugeGuideline,
  } = input;

  const t = TRANSLATIONS[language];
  const stdMm = Math.max(600, Math.round(standardJointMm));
  const aspect = pageWidthPx / Math.max(1, pageHeightPx);

  const straightMap = new Map<
    string,
    {
      system: HvacSystemCategory;
      shape: 'RECTANGULAR' | 'ROUND' | 'FLEX';
      sizeText: string;
      gaugeLabel: string;
      totalMeters: number;
      segmentPiecesMm: number[];
      perimeterM: number;
    }
  >();

  const fittingMap = new Map<string, DuctFabricationFittingSpec>();

  const addFitting = (
    kind: string,
    label: string,
    system: HvacSystemCategory,
    sizeDetail: string,
    vanesPerPiece: number,
    count = 1
  ) => {
    const key = `${kind}::${system}::${label}::${sizeDetail}`;
    const prev = fittingMap.get(key);
    if (prev) {
      prev.count += count;
      prev.turningVaneBladesCount += vanesPerPiece * count;
    } else {
      fittingMap.set(key, {
        key,
        kind,
        label,
        system,
        sizeDetail,
        count,
        turningVaneBladesCount: vanesPerPiece * count,
      });
    }
  };

  for (const m of measurements) {
    if (!m.ductMeta) continue;
    const dm = m.ductMeta;
    const resolved = resolveRunSectionsWithElevations(
      m.points,
      dm,
      calibration,
      aspect,
      undefined,
      gaugeGuideline
    );

    const offsetHandledSegs = new Set<number>();
    const reducerHandledSegs = new Set<number>();

    for (let secPos = 0; secPos < resolved.sections.length; secPos++) {
      const sec = resolved.sections[secPos];
      const prevSec = secPos > 0 ? resolved.sections[secPos - 1] : undefined;
      const spec = dm.segments?.find((s) => s.segmentIndex === sec.segmentIndex);
      const curve = dm.segmentCurves?.find((c) => c.segmentIndex === sec.segmentIndex);

      // Group straight lengths + risers per size/gauge
      const straightLenMm = Math.round(sec.totalLengthMeters * 1000);
      if (straightLenMm >= 50) {
        const sKey = `${dm.system}::${sec.shape}::${sec.sizeText}::${sec.gaugeLabel}`;
        let bucket = straightMap.get(sKey);
        if (!bucket) {
          const perimM =
            sec.shape === 'ROUND' || sec.shape === 'FLEX'
              ? sec.diameterMm
                ? (Math.PI * sec.diameterMm) / 1000
                : 0.9
              : sec.widthMm
                ? (2 * (sec.widthMm + (sec.heightMm || sec.widthMm))) / 1000
                : 1.6;
          bucket = {
            system: dm.system,
            shape: sec.shape,
            sizeText: sec.sizeText,
            gaugeLabel: sec.gaugeLabel,
            totalMeters: 0,
            segmentPiecesMm: [],
            perimeterM: perimM,
          };
          straightMap.set(sKey, bucket);
        }
        bucket.totalMeters += sec.totalLengthMeters;
        bucket.segmentPiecesMm.push(straightLenMm);
      }

      if (sec.isReducer) {
        reducerHandledSegs.add(sec.segmentIndex);
        const disp = resolveDuctSegmentDisplayNameAndInfo({
          segmentIndex: sec.segmentIndex,
          spec,
          section: sec,
          prevSection: prevSec,
          curve,
          language,
          dimUnit,
        });
        addFitting('REDUCER', disp.displayName, dm.system, disp.displayInfo || sec.sizeText, 0, 1);
      }

      if (sec.isOffset) {
        offsetHandledSegs.add(sec.segmentIndex);
        const disp = resolveDuctSegmentDisplayNameAndInfo({
          segmentIndex: sec.segmentIndex,
          spec,
          section: sec,
          prevSection: prevSec,
          curve,
          language,
          dimUnit,
        });
        addFitting('OFFSET', disp.displayName, dm.system, disp.displayInfo || sec.sizeText, 0, 1);
      }

      if (sec.riserElbowsAdded > 0 && (sec.riserDeltaMm >= 50 || sec.isOffset)) {
        const sizeInUnit =
          formatDuctSizeTupleForUnit(
            sec.shape,
            sec.widthMm,
            sec.heightMm,
            sec.diameterMm,
            dimUnit
          ) || sec.sizeText;
        if (sec.isOffset) {
          const angle = sec.offsetElbowAngleDeg ?? 45;
          const dirArrow =
            sec.offsetDirection === 'DROP' ? '↓' : sec.offsetDirection === 'RISE' ? '↑' : '↔';
          const depthTxt = sec.offsetDepthMm
            ? `${dirArrow}${formatMmForUnit(sec.offsetDepthMm, dimUnit)}${dimUnit}`
            : dirArrow;
          const slantTxt = sec.offsetSlantLengthMeters
            ? ` 3D L ${formatMmForUnit(Math.round(sec.offsetSlantLengthMeters * 1000), dimUnit)}${dimUnit}`
            : '';
          addFitting(
            'OFFSET_ELBOW',
            language === 'ar' ? `كوع أوفست ${angle}°` : `Offset Elbow ${angle}°`,
            dm.system,
            `${sizeInUnit} ${dimUnit} (${depthTxt}${slantTxt})`,
            0,
            sec.riserElbowsAdded
          );
        } else {
          addFitting(
            'RISER_ELBOW',
            language === 'ar' ? 'كوع رايزر عمودي ΔEL' : 'Vertical Riser Elbow',
            dm.system,
            `${sizeInUnit} ${dimUnit} (ΔEL ${formatMmForUnit(sec.riserDeltaMm, dimUnit)}${dimUnit})`,
            0,
            sec.riserElbowsAdded
          );
        }
      }
    }

    // Also include vertex fittings from run metadata
    for (const ev of dm.events) {
      if (ev.fittingType === 'NONE') continue;
      const segIdx = ev.segmentIndex ?? Math.max(0, ev.vertexIndex - 1);
      const sec =
        resolved.sections[Math.min(resolved.sections.length - 1, Math.max(0, segIdx))];
      const baseSize = sec?.sizeText || '—';
      const wForVanes = sec?.widthMm ?? dm.widthMm ?? 400;

      if (
        ev.fittingType === 'ELBOW_90' ||
        ev.fittingType === 'ELBOW_60' ||
        ev.fittingType === 'ELBOW_45' ||
        ev.fittingType === 'ELBOW_30' ||
        ev.fittingType === 'ELBOW_ARC'
      ) {
        const disp = resolveDuctVertexFittingDisplayNameAndInfo({
          event: ev,
          section: sec,
          baseMeta: dm,
          language,
          dimUnit,
        });
        const vanes =
          ev.fittingType === 'ELBOW_90' && dm.shape === 'RECTANGULAR' && dm.turnVanes !== false
            ? Math.max(3, Math.ceil(wForVanes / 100))
            : ev.fittingType === 'ELBOW_60' && dm.shape === 'RECTANGULAR' && dm.turnVanes !== false
              ? Math.max(2, Math.ceil(wForVanes / 125))
              : (ev.fittingType === 'ELBOW_45' || ev.fittingType === 'ELBOW_30') &&
                  dm.shape === 'RECTANGULAR' &&
                  dm.turnVanes !== false
                ? Math.max(2, Math.ceil(wForVanes / 140))
                : 0;
        addFitting(ev.fittingType, disp.displayName, dm.system, disp.displayInfo || baseSize, vanes, 1);
      } else if (ev.fittingType === 'OFFSET') {
        if (offsetHandledSegs.has(segIdx)) continue;
        const disp = resolveDuctVertexFittingDisplayNameAndInfo({
          event: ev,
          section: sec,
          baseMeta: dm,
          language,
          dimUnit,
        });
        addFitting('OFFSET', disp.displayName, dm.system, disp.displayInfo || baseSize, 0, 1);
      } else if (ev.fittingType === 'REDUCER') {
        if (reducerHandledSegs.has(segIdx)) continue;
        const disp = resolveDuctVertexFittingDisplayNameAndInfo({
          event: ev,
          section: sec,
          baseMeta: dm,
          language,
          dimUnit,
        });
        addFitting('REDUCER', disp.displayName, dm.system, disp.displayInfo || baseSize, 0, 1);
      } else if (ev.fittingType === 'TEE_CONNECTION') {
        const detail = ev.connectionSize ? `${baseSize} → ${ev.connectionSize}` : baseSize;
        addFitting('TEE_CONNECTION', t.ductVertexTypes.TEE_CONNECTION, dm.system, detail, 0, 1);
      } else if (ev.fittingType === 'DAMPER') {
        addFitting('DAMPER', t.ductVertexTypes.DAMPER, dm.system, baseSize, 0, 1);
      } else if (ev.fittingType === 'DIFFUSER') {
        const detail = ev.connectionSize ? `${baseSize} (${ev.connectionSize})` : baseSize;
        addFitting('DIFFUSER', t.ductVertexTypes.DIFFUSER, dm.system, detail, 0, 1);
      } else if (ev.fittingType === 'VAV_EQUIPMENT') {
        const detail = ev.connectionSize ? `${baseSize} (${ev.connectionSize})` : baseSize;
        addFitting('VAV_EQUIPMENT', t.ductVertexTypes.VAV_EQUIPMENT, dm.system, detail, 0, 1);
      } else if (ev.fittingType === 'END_CAP') {
        addFitting('END_CAP', t.ductVertexTypes.END_CAP, dm.system, baseSize, 0, 1);
      }
    }
  }

  const straightSpecs: DuctFabricationStraightSpec[] = [];
  let straightLengthMeters = 0;
  let fullJointsCount = 0;
  let cutPiecesCount = 0;
  let tdcFlangeFramesCount = 0;
  let tdcCornersCount = 0;
  let tdcCleatsCount = 0;
  let slipDriveCleatsCount = 0;
  let gasketMeters = 0;

  for (const [key, b] of straightMap.entries()) {
    let full = 0;
    const remnants: number[] = [];
    for (const segMm of b.segmentPiecesMm) {
      const f = Math.floor(segMm / stdMm);
      full += f;
      const rem = Math.round((segMm - f * stdMm) / 10) * 10;
      if (rem >= 80) {
        remnants.push(rem);
      }
    }
    const totalJoints = full + remnants.length;
    const isRectRigid = b.shape === 'RECTANGULAR';
    // Two flange frames per installed section seam (approx totalJoints + 1 seams)
    const frames = isRectRigid && totalJoints > 0 ? totalJoints + 1 : 0;
    const corners = connectorStyle === 'TDC' ? frames * 4 : 0;
    const cleats =
      connectorStyle === 'TDC'
        ? frames * Math.max(2, Math.round(b.perimeterM / 0.35))
        : totalJoints * 4; // 2 S-cleats + 2 drive cleats per joint

    straightLengthMeters += b.totalMeters;
    fullJointsCount += full;
    cutPiecesCount += remnants.length;
    if (connectorStyle === 'TDC') {
      tdcFlangeFramesCount += frames;
      tdcCornersCount += corners;
      tdcCleatsCount += cleats;
      gasketMeters += frames * b.perimeterM;
    } else {
      slipDriveCleatsCount += cleats;
    }

    straightSpecs.push({
      key,
      system: b.system,
      shape: b.shape,
      sizeText: b.sizeText,
      gaugeLabel: b.gaugeLabel,
      totalMeters: b.totalMeters,
      fullJointsCount: full,
      standardJointMm: stdMm,
      cutRemnantsMm: remnants,
      tdcFlangeFramesCount: connectorStyle === 'TDC' ? frames : 0,
      tdcCornersCount: corners,
      slipDriveCleatsCount: connectorStyle === 'SLIP_DRIVE' ? cleats : 0,
    });
  }

  straightSpecs.sort((a, b) => b.totalMeters - a.totalMeters);

  const fittingSpecs = Array.from(fittingMap.values()).sort((a, b) => b.count - a.count);
  let turningVaneBladesCount = 0;
  let totalFittingsCount = 0;
  for (const f of fittingSpecs) {
    turningVaneBladesCount += f.turningVaneBladesCount;
    totalFittingsCount += f.count;
  }

  const sealantTubes =
    straightLengthMeters > 0 || totalFittingsCount > 0
      ? Math.max(1, Math.ceil((straightLengthMeters + totalFittingsCount * 0.6) / 14))
      : 0;

  return {
    standardJointMm: stdMm,
    connectorStyle,
    straightSpecs,
    fittingSpecs,
    totals: {
      straightLengthMeters,
      fullJointsCount,
      cutPiecesCount,
      tdcFlangeFramesCount,
      tdcCornersCount,
      tdcCleatsCount,
      slipDriveCleatsCount,
      turningVaneBladesCount,
      gasketMeters,
      sealantTubes,
      totalFittingsCount,
    },
  };
}

export function formatFabricationCutListText(input: {
  projectTitle: string;
  language: AppLanguage;
  cutList: DuctFabricationSummary;
}): string {
  const { projectTitle, language, cutList } = input;
  const ar = language === 'ar';
  const t = TRANSLATIONS[language];
  const lines: string[] = [];

  lines.push(ar ? '🛠️ قائمة قص وتصنيع الدكت (Shop Cut-List)' : '🛠️ HVAC SHOP FABRICATION CUT-LIST');
  lines.push(ar ? `المشروع: ${projectTitle}` : `Project: ${projectTitle}`);
  lines.push(
    ar
      ? `الوصلة القياسية: ${cutList.standardJointMm} مم | التوصيل: ${cutList.connectorStyle === 'TDC' ? 'فلانشة TDC' : 'Slip & Drive'}`
      : `Std Joint: ${cutList.standardJointMm} mm | Connector: ${cutList.connectorStyle === 'TDC' ? 'TDC Flange' : 'Slip & Drive'}`
  );
  lines.push('----------------------------------------');

  if (cutList.straightSpecs.length > 0) {
    lines.push(ar ? '1) القطع المستقيمة والفضلات:' : '1) STRAIGHT JOINTS & CUT PIECES:');
    for (const s of cutList.straightSpecs) {
      const cuts = s.cutRemnantsMm.length > 0 ? ` + cuts [${s.cutRemnantsMm.join('mm, ')}mm]` : '';
      lines.push(
        `  - ${s.sizeText} (${t.ductSystems[s.system]} | ${s.gaugeLabel}): ${s.fullJointsCount} × ${s.standardJointMm}mm${cuts} = ${s.totalMeters.toFixed(2)}m`
      );
    }
  }

  if (cutList.fittingSpecs.length > 0) {
    lines.push('');
    lines.push(ar ? '2) الأكواع والقطع والتشكيل:' : '2) FITTINGS & TURNING VANES:');
    for (const f of cutList.fittingSpecs) {
      const vaneTxt =
        f.turningVaneBladesCount > 0
          ? ar
            ? ` (${f.turningVaneBladesCount} ريشة توجيه)`
            : ` (${f.turningVaneBladesCount} vane blades)`
          : '';
      lines.push(`  - ${f.label} [${f.sizeDetail}] (${t.ductSystems[f.system]}): ×${f.count}${vaneTxt}`);
    }
  }

  lines.push('');
  lines.push(ar ? '3) مستلزمات الورشة:' : '3) WORKSHOP HARDWARE:');
  if (cutList.connectorStyle === 'TDC') {
    lines.push(
      ar
        ? `  - زوايا TDC: ${cutList.totals.tdcCornersCount} زاوية | كليتس: ${cutList.totals.tdcCleatsCount} | جوان عزل: ${cutList.totals.gasketMeters.toFixed(1)} م`
        : `  - TDC Corners: ${cutList.totals.tdcCornersCount} | Cleats: ${cutList.totals.tdcCleatsCount} | Gasket: ${cutList.totals.gasketMeters.toFixed(1)} m`
    );
  } else {
    lines.push(
      ar
        ? `  - شرائح S & Drive Cleats: ${cutList.totals.slipDriveCleatsCount} قطعة`
        : `  - Slip & Drive Cleats: ${cutList.totals.slipDriveCleatsCount} pcs`
    );
  }
  if (cutList.totals.turningVaneBladesCount > 0) {
    lines.push(
      ar
        ? `  - إجمالي ريش التوجيه (Turning Vanes): ${cutList.totals.turningVaneBladesCount} ريشة`
        : `  - Total Turning Vane Blades: ${cutList.totals.turningVaneBladesCount} pcs`
    );
  }
  lines.push(
    ar
      ? `  - سيلانت: ${cutList.totals.sealantTubes} أنبوب`
      : `  - Duct Sealant: ${cutList.totals.sealantTubes} tubes`
  );

  return lines.join('\n');
}

export function buildFabricationCutListCsv(cutList: DuctFabricationSummary): string {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const rows: string[] = [
    'Section,System,Size / Spec,Gauge,Full Joints,Joint Len (mm),Cut Pieces (mm),Total (m) / Count,Turning Vanes,TDC Corners,Cleats',
  ];
  for (const s of cutList.straightSpecs) {
    rows.push(
      [
        'STRAIGHT',
        s.system,
        esc(s.sizeText),
        esc(s.gaugeLabel),
        s.fullJointsCount,
        s.standardJointMm,
        esc(s.cutRemnantsMm.join(';')),
        s.totalMeters.toFixed(2),
        0,
        s.tdcCornersCount,
        s.slipDriveCleatsCount,
      ].join(',')
    );
  }
  for (const f of cutList.fittingSpecs) {
    rows.push(
      [
        f.kind,
        f.system,
        esc(f.sizeDetail || f.label),
        '',
        '',
        '',
        esc(f.label),
        f.count,
        f.turningVaneBladesCount,
        '',
        '',
      ].join(',')
    );
  }
  return rows.join('\r\n');
}
