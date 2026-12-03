import { DuctGaugeGuidelineConfig, SmacnaGaugeCode } from '../types/scalemeter';

export type ShopWidthGaugeNumber = 24 | 22 | 20 | 18;

export interface ShopWidthGaugeSpec {
  gaugeNumber: ShopWidthGaugeNumber;
  gaugeLabel: SmacnaGaugeCode;
  widthRuleLabel: string;
  minWidthMm: number;
  maxWidthMm: number | null;
  kgPerSqM: number;
}

/**
 * Width-based galvanized sheet-metal gauge schedule (mm -> Gauge & kg/m²):
 * - Under 750 mm      -> 24 Ga (5.64 kg/m²)
 * - 750 to 1200 mm    -> 22 Ga (6.86 kg/m²)
 * - 1201 to 1800 mm   -> 20 Ga (8.08 kg/m²)
 * - Over 1800 mm      -> 18 Ga (10.52 kg/m²)
 */
export const SHOP_WIDTH_GAUGE_TABLE: ReadonlyArray<ShopWidthGaugeSpec> = [
  {
    gaugeNumber: 24,
    gaugeLabel: '24 Ga',
    widthRuleLabel: '< 750 mm',
    minWidthMm: 0,
    maxWidthMm: 749,
    kgPerSqM: 5.64,
  },
  {
    gaugeNumber: 22,
    gaugeLabel: '22 Ga',
    widthRuleLabel: '750 – 1200 mm',
    minWidthMm: 750,
    maxWidthMm: 1200,
    kgPerSqM: 6.86,
  },
  {
    gaugeNumber: 20,
    gaugeLabel: '20 Ga',
    widthRuleLabel: '1201 – 1800 mm',
    minWidthMm: 1201,
    maxWidthMm: 1800,
    kgPerSqM: 8.08,
  },
  {
    gaugeNumber: 18,
    gaugeLabel: '18 Ga',
    widthRuleLabel: '> 1800 mm',
    minWidthMm: 1801,
    maxWidthMm: null,
    kgPerSqM: 10.52,
  },
];

/**
 * Preset compatible with DuctGaugeGuidelineConfig (threshold rules use <= maxDimMm):
 * 0–749 mm -> 24 Ga, 750–1200 mm -> 22 Ga, 1201–1800 mm -> 20 Ga, >1800 mm -> 18 Ga.
 */
export const SHOP_WIDTH_GUIDELINE_CONFIG: DuctGaugeGuidelineConfig = {
  rules: [
    { id: 'shop-749', maxDimMm: 749, gaugeLabel: '24 Ga' },
    { id: 'shop-1200', maxDimMm: 1200, gaugeLabel: '22 Ga' },
    { id: 'shop-1800', maxDimMm: 1800, gaugeLabel: '20 Ga' },
  ],
  upperGaugeLabel: '18 Ga',
};

/**
 * Resolves Shop Gauge & kg/m² directly from duct width W (mm):
 * Under 750 -> 24 Ga (5.64), 750..1200 -> 22 Ga (6.86), 1201..1800 -> 20 Ga (8.08), Over 1800 -> 18 Ga (10.52).
 */
export function resolveShopWidthGauge(widthMm: number): ShopWidthGaugeSpec {
  const safeW = Number.isFinite(widthMm) && widthMm > 0 ? widthMm : 0;
  if (safeW < 750) return SHOP_WIDTH_GAUGE_TABLE[0];
  if (safeW <= 1200) return SHOP_WIDTH_GAUGE_TABLE[1];
  if (safeW <= 1800) return SHOP_WIDTH_GAUGE_TABLE[2];
  return SHOP_WIDTH_GAUGE_TABLE[3];
}

export type DuctAreaFittingType =
  | 'STRAIGHT'
  | 'ELBOW'
  | 'REDUCING_ELBOW'
  | 'REDUCER'
  | 'DROP_NECK'
  | 'END_CAP'
  | 'OFFSET'
  | 'TRANSITION'
  | 'TEE'
  | 'RADIUS_TEE';

export interface DuctFittingAreaInput {
  fittingType: DuctAreaFittingType;
  /** Large end width W (mm) — also W1 for Tee / Radius Tee */
  widthMm: number;
  /** Large end height H (mm) — also H1 for Tee / Radius Tee */
  heightMm: number;
  /** Small end width w (mm) */
  smallWidthMm?: number;
  /** Small end height h (mm) */
  smallHeightMm?: number;
  /** Inner throat radius R (mm). If blank/omitted/<=0, defaults to W / 2 */
  radiusMm?: number | null;
  /** Elbow angle in degrees. Defaults to 90° */
  angleDeg?: number | null;
  /** Transition round diameter D (mm). If blank/omitted/<=0, defaults to √(4 × W × H ÷ π) */
  diameterMm?: number | null;
  /** Length L (m) for Straight, Reducer, Drop neck, Transition */
  lengthM?: number;
  /** Offset L1 or Tee leg L1 (m) */
  length1M?: number;
  /** Offset L2 or Tee leg L2 (m) */
  length2M?: number;
  /** Tee leg L3 or Radius Tee straight branch length (m) */
  length3M?: number;
  /** Tee branch 2 width W2 (mm) — defaults to W */
  w2Mm?: number;
  /** Tee branch 2 height H2 (mm) — defaults to H */
  h2Mm?: number;
  /** Tee branch 3 width W3 (mm) — defaults to smallWidthMm ?? W */
  w3Mm?: number;
  /** Tee branch 3 height H3 (mm) — defaults to smallHeightMm ?? H */
  h3Mm?: number;
  /** Quantity multiplier (default 1) */
  quantity?: number;
  /** Additive jointing weight in kg (default 0) */
  jointingKg?: number;
  /** Optional kg/m² override instead of automatic width-based lookup */
  kgPerSqMOverride?: number;
}

export interface DuctFittingDerivedMetrics {
  resolvedRadiusMm?: number;
  resolvedAngleDeg?: number;
  heelArcM?: number;
  throatArcM?: number;
  resolvedDiameterMm?: number;
  l1M?: number;
  l2M?: number;
  l3M?: number;
}

export interface DuctFittingCalculationResult {
  fittingType: DuctAreaFittingType;
  quantity: number;
  /** Surface area per piece in m² */
  unitAreaSqM: number;
  /** Total surface area (unitAreaSqM × quantity) in m² */
  totalAreaSqM: number;
  gauge: ShopWidthGaugeSpec;
  kgPerSqM: number;
  /** Net weight = Area × kg/m² (kg) */
  netWeightKg: number;
  /** Additive jointing input weight (kg) */
  jointingKg: number;
  /** Total weight = Net + Jointing (kg) */
  totalWeightKg: number;
  derived: DuctFittingDerivedMetrics;
  formulaExpression: string;
}

function pos(v: number | null | undefined, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : fallback;
}

/**
 * Heel arc (elbows) in meters:
 * Heel arc = ((angle / 180) × π × (R + W)) / 1000
 * Default angle = 90° (~1.57 × (R + W) / 1000). If R is blank/<=0, R = W / 2.
 */
export function computeElbowHeelArcMeters(input: {
  widthMm: number;
  radiusMm?: number | null;
  angleDeg?: number | null;
}): { heelArcM: number; throatArcM: number; resolvedRadiusMm: number; resolvedAngleDeg: number } {
  const W = pos(input.widthMm, 0);
  const resolvedRadiusMm =
    typeof input.radiusMm === 'number' && Number.isFinite(input.radiusMm) && input.radiusMm > 0
      ? input.radiusMm
      : W / 2;
  const resolvedAngleDeg =
    typeof input.angleDeg === 'number' && Number.isFinite(input.angleDeg) && input.angleDeg > 0
      ? input.angleDeg
      : 90;
  const rad = (resolvedAngleDeg / 180) * Math.PI;
  const heelArcM = (rad * (resolvedRadiusMm + W)) / 1000;
  const throatArcM = (rad * resolvedRadiusMm) / 1000;
  return { heelArcM, throatArcM, resolvedRadiusMm, resolvedAngleDeg };
}

/**
 * Transition equivalent round diameter when no round size D is given:
 * D = √(4 × W × H ÷ π) in mm.
 */
export function computeTransitionEquivalentDiaMm(widthMm: number, heightMm: number): number {
  const W = pos(widthMm, 0);
  const H = pos(heightMm, 0);
  if (W <= 0 || H <= 0) return 0;
  return Math.sqrt((4 * W * H) / Math.PI);
}

/**
 * Computes surface area (m²), resolved Shop Width Gauge, Net Weight (kg), and Total Weight (Net + Jointing kg)
 * for any of the 10 duct/fitting formulas.
 */
export function calculateDuctFittingAreaAndWeight(
  input: DuctFittingAreaInput
): DuctFittingCalculationResult {
  const W = pos(input.widthMm, 0);
  const H = pos(input.heightMm, 0);
  const w = pos(input.smallWidthMm, W);
  const h = pos(input.smallHeightMm, H);
  const L = pos(input.lengthM, 0);
  const qty = Math.max(1, Math.round(pos(input.quantity, 1)));
  const jointingKg = pos(input.jointingKg, 0);

  let unitAreaSqM = 0;
  const derived: DuctFittingDerivedMetrics = {};
  let formulaExpression = '';

  switch (input.fittingType) {
    case 'STRAIGHT': {
      unitAreaSqM = (2 * (W + H) * L) / 1000;
      formulaExpression = `2 × (${W} + ${H}) ÷ 1000 × ${L}`;
      break;
    }
    case 'ELBOW': {
      const arc = computeElbowHeelArcMeters({
        widthMm: W,
        radiusMm: input.radiusMm,
        angleDeg: input.angleDeg,
      });
      derived.heelArcM = arc.heelArcM;
      derived.throatArcM = arc.throatArcM;
      derived.resolvedRadiusMm = arc.resolvedRadiusMm;
      derived.resolvedAngleDeg = arc.resolvedAngleDeg;
      unitAreaSqM = (2 * (W + H) * arc.heelArcM) / 1000;
      formulaExpression = `2 × (${W} + ${H}) ÷ 1000 × ${arc.heelArcM.toFixed(3)} m`;
      break;
    }
    case 'REDUCING_ELBOW': {
      const arc = computeElbowHeelArcMeters({
        widthMm: W,
        radiusMm: input.radiusMm,
        angleDeg: input.angleDeg,
      });
      derived.heelArcM = arc.heelArcM;
      derived.throatArcM = arc.throatArcM;
      derived.resolvedRadiusMm = arc.resolvedRadiusMm;
      derived.resolvedAngleDeg = arc.resolvedAngleDeg;
      unitAreaSqM = ((W + H + w + h) * arc.heelArcM) / 1000;
      formulaExpression = `(${W} + ${H} + ${w} + ${h}) ÷ 1000 × ${arc.heelArcM.toFixed(3)} m`;
      break;
    }
    case 'REDUCER':
    case 'DROP_NECK': {
      unitAreaSqM = ((W + H + w + h) * L) / 1000;
      formulaExpression = `(${W} + ${H} + ${w} + ${h}) ÷ 1000 × ${L}`;
      break;
    }
    case 'END_CAP': {
      unitAreaSqM = (W * H) / 1_000_000;
      formulaExpression = `(${W} × ${H}) ÷ 1,000,000`;
      break;
    }
    case 'OFFSET': {
      const l1 = pos(input.length1M, 0);
      const l2 = pos(input.length2M, 0);
      derived.l1M = l1;
      derived.l2M = l2;
      unitAreaSqM = (2 * (W + H) * (l1 + l2)) / 1000;
      formulaExpression = `2 × (${W} + ${H}) ÷ 1000 × (${l1} + ${l2})`;
      break;
    }
    case 'TRANSITION': {
      const resolvedDia =
        typeof input.diameterMm === 'number' && Number.isFinite(input.diameterMm) && input.diameterMm > 0
          ? input.diameterMm
          : computeTransitionEquivalentDiaMm(W, H);
      derived.resolvedDiameterMm = resolvedDia;
      unitAreaSqM = ((W + H + Math.PI * resolvedDia) * L) / 1000;
      formulaExpression = `(${W} + ${H} + π × ${resolvedDia.toFixed(1)}) ÷ 1000 × ${L}`;
      break;
    }
    case 'TEE': {
      const W2 = pos(input.w2Mm, W);
      const H2 = pos(input.h2Mm, H);
      const W3 = pos(input.w3Mm, w);
      const H3 = pos(input.h3Mm, h);
      const l1 = pos(input.length1M, 0);
      const l2 = pos(input.length2M, 0);
      const l3 = pos(input.length3M, 0);
      derived.l1M = l1;
      derived.l2M = l2;
      derived.l3M = l3;
      unitAreaSqM =
        (2 * ((W + H) * l1 + (W2 + H2) * l2 + (W3 + H3) * l3)) / 1000;
      formulaExpression = `2 × [(${W}+${H})×${l1} + (${W2}+${H2})×${l2} + (${W3}+${H3})×${l3}] ÷ 1000`;
      break;
    }
    case 'RADIUS_TEE': {
      const arc = computeElbowHeelArcMeters({
        widthMm: W,
        radiusMm: input.radiusMm,
        angleDeg: input.angleDeg,
      });
      const l1 = arc.throatArcM; // R * (pi/2) / 1000 (~R * 1.57 / 1000)
      const l2 = arc.heelArcM;   // (R + W) * (pi/2) / 1000
      const l3 = pos(input.length3M, 0);
      const W2 = pos(input.w2Mm, W);
      const H2 = pos(input.h2Mm, H);
      const W3 = pos(input.w3Mm, w);
      const H3 = pos(input.h3Mm, h);
      derived.resolvedRadiusMm = arc.resolvedRadiusMm;
      derived.resolvedAngleDeg = arc.resolvedAngleDeg;
      derived.throatArcM = l1;
      derived.heelArcM = l2;
      derived.l1M = l1;
      derived.l2M = l2;
      derived.l3M = l3;
      unitAreaSqM =
        (2 * ((W + H) * l1 + (W2 + H2) * l2 + (W3 + H3) * l3)) / 1000;
      formulaExpression = `2 × [(${W}+${H})×${l1.toFixed(3)} + (${W2}+${H2})×${l2.toFixed(3)} + (${W3}+${H3})×${l3}] ÷ 1000`;
      break;
    }
  }

  const gauge = resolveShopWidthGauge(W);
  const kgPerSqM =
    typeof input.kgPerSqMOverride === 'number' &&
    Number.isFinite(input.kgPerSqMOverride) &&
    input.kgPerSqMOverride > 0
      ? input.kgPerSqMOverride
      : gauge.kgPerSqM;

  const totalAreaSqM = unitAreaSqM * qty;
  const netWeightKg = totalAreaSqM * kgPerSqM;
  const totalWeightKg = netWeightKg + jointingKg;

  return {
    fittingType: input.fittingType,
    quantity: qty,
    unitAreaSqM,
    totalAreaSqM,
    gauge,
    kgPerSqM,
    netWeightKg,
    jointingKg,
    totalWeightKg,
    derived,
    formulaExpression,
  };
}
