import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDuctFittingAreaAndWeight,
  computeElbowHeelArcMeters,
  computeTransitionEquivalentDiaMm,
  resolveShopWidthGauge,
  SHOP_WIDTH_GAUGE_TABLE,
  SHOP_WIDTH_GUIDELINE_CONFIG,
} from './ductAreaWeightFormulas';
import { resolveGaugeFromGuideline } from './smacnaGaugeGuideline';

function approx(actual: number, expected: number, tol = 1e-4, label = ''): void {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${label ? `${label}: ` : ''}expected ${expected}, got ${actual}`
  );
}

test('Shop width W gauge lookup matches boundary thresholds and kg/m² table', () => {
  assert.equal(SHOP_WIDTH_GAUGE_TABLE.length, 4);

  // Under 750 -> 24 Ga (5.64)
  assert.equal(resolveShopWidthGauge(500).gaugeNumber, 24);
  assert.equal(resolveShopWidthGauge(749).kgPerSqM, 5.64);

  // 750 to 1200 -> 22 Ga (6.86)
  assert.equal(resolveShopWidthGauge(750).gaugeNumber, 22);
  assert.equal(resolveShopWidthGauge(750).kgPerSqM, 6.86);
  assert.equal(resolveShopWidthGauge(1200).gaugeNumber, 22);

  // 1201 to 1800 -> 20 Ga (8.08)
  assert.equal(resolveShopWidthGauge(1201).gaugeNumber, 20);
  assert.equal(resolveShopWidthGauge(1201).kgPerSqM, 8.08);
  assert.equal(resolveShopWidthGauge(1800).gaugeNumber, 20);

  // Over 1800 -> 18 Ga (10.52)
  assert.equal(resolveShopWidthGauge(1801).gaugeNumber, 18);
  assert.equal(resolveShopWidthGauge(1801).kgPerSqM, 10.52);

  // Guideline config preset parity
  assert.equal(resolveGaugeFromGuideline(749, SHOP_WIDTH_GUIDELINE_CONFIG), '24 Ga');
  assert.equal(resolveGaugeFromGuideline(750, SHOP_WIDTH_GUIDELINE_CONFIG), '22 Ga');
  assert.equal(resolveGaugeFromGuideline(1200, SHOP_WIDTH_GUIDELINE_CONFIG), '22 Ga');
  assert.equal(resolveGaugeFromGuideline(1201, SHOP_WIDTH_GUIDELINE_CONFIG), '20 Ga');
  assert.equal(resolveGaugeFromGuideline(1800, SHOP_WIDTH_GUIDELINE_CONFIG), '20 Ga');
  assert.equal(resolveGaugeFromGuideline(1801, SHOP_WIDTH_GUIDELINE_CONFIG), '18 Ga');
});

test('Heel arc defaults R = W/2 when blank and angle = 90°', () => {
  // W = 800mm, blank R -> R = 400mm, 90° -> (90/180)*pi*(400+800)/1000 = pi/2 * 1.2 = 1.8849556 m
  const arcBlank = computeElbowHeelArcMeters({ widthMm: 800, radiusMm: null, angleDeg: null });
  assert.equal(arcBlank.resolvedRadiusMm, 400);
  assert.equal(arcBlank.resolvedAngleDeg, 90);
  approx(arcBlank.heelArcM, (Math.PI / 2) * 1.2);

  // Custom R = 300mm, angle = 45° -> (45/180)*pi*(300+800)/1000
  const arc45 = computeElbowHeelArcMeters({ widthMm: 800, radiusMm: 300, angleDeg: 45 });
  assert.equal(arc45.resolvedRadiusMm, 300);
  assert.equal(arc45.resolvedAngleDeg, 45);
  approx(arc45.heelArcM, (45 / 180) * Math.PI * 1.1);
});

test('Straight, Elbow, Reducing Elbow, Reducer, Drop Neck, End Cap, Offset formulas', () => {
  // 1. Straight: 800 x 400 mm, L = 2.5 m -> 2*(0.8+0.4)*2.5 = 6.0 m², 22 Ga (6.86), jointing 4.2 -> net 41.16, total 45.36
  const straight = calculateDuctFittingAreaAndWeight({
    fittingType: 'STRAIGHT',
    widthMm: 800,
    heightMm: 400,
    lengthM: 2.5,
    jointingKg: 4.2,
  });
  approx(straight.unitAreaSqM, 6.0, 1e-6, 'Straight area');
  assert.equal(straight.gauge.gaugeNumber, 22);
  approx(straight.netWeightKg, 41.16, 1e-4, 'Straight net weight');
  approx(straight.totalWeightKg, 45.36, 1e-4, 'Straight total weight');

  // 2. Elbow: W=600, H=400, R blank (->300), angle blank (->90)
  // heelArc = pi/2 * (0.3+0.6) = 1.4137167 m, area = 2*(0.6+0.4)*heelArc = 2.827433 m²
  const elbow = calculateDuctFittingAreaAndWeight({
    fittingType: 'ELBOW',
    widthMm: 600,
    heightMm: 400,
  });
  approx(elbow.unitAreaSqM, 2 * 1.0 * (Math.PI / 2) * 0.9, 1e-5, 'Elbow area');
  assert.equal(elbow.gauge.gaugeNumber, 24);

  // 3. Reducing elbow: W=1000, H=500, w=700, h=400, R=300, 90°
  const redElbow = calculateDuctFittingAreaAndWeight({
    fittingType: 'REDUCING_ELBOW',
    widthMm: 1000,
    heightMm: 500,
    smallWidthMm: 700,
    smallHeightMm: 400,
    radiusMm: 300,
  });
  approx(redElbow.unitAreaSqM, ((1000 + 500 + 700 + 400) / 1000) * ((Math.PI / 2) * 1.3), 1e-5);

  // 4 & 5. Reducer & Drop neck: (W + H + w + h)/1000 * L
  const reducer = calculateDuctFittingAreaAndWeight({
    fittingType: 'REDUCER',
    widthMm: 1400,
    heightMm: 600,
    smallWidthMm: 1000,
    smallHeightMm: 500,
    lengthM: 1.2,
  });
  approx(reducer.unitAreaSqM, 3.5 * 1.2, 1e-6);
  assert.equal(reducer.gauge.gaugeNumber, 20);
  approx(reducer.netWeightKg, 4.2 * 8.08, 1e-4);

  const dropNeck = calculateDuctFittingAreaAndWeight({
    fittingType: 'DROP_NECK',
    widthMm: 800,
    heightMm: 500,
    smallWidthMm: 400,
    smallHeightMm: 300,
    lengthM: 0.4,
  });
  approx(dropNeck.unitAreaSqM, 2.0 * 0.4, 1e-6);

  // 6. End cap: W * H / 1,000,000
  const endCap = calculateDuctFittingAreaAndWeight({
    fittingType: 'END_CAP',
    widthMm: 1000,
    heightMm: 500,
    quantity: 3,
    jointingKg: 0.5,
  });
  approx(endCap.unitAreaSqM, 0.5, 1e-6, 'End cap unit area');
  approx(endCap.totalAreaSqM, 1.5, 1e-6, 'End cap total area');
  approx(endCap.netWeightKg, 1.5 * 6.86, 1e-4);
  approx(endCap.totalWeightKg, 1.5 * 6.86 + 0.5, 1e-4);

  // 7. Offset: 2 * (W + H) / 1000 * (L1 + L2)
  const offset = calculateDuctFittingAreaAndWeight({
    fittingType: 'OFFSET',
    widthMm: 2000,
    heightMm: 800,
    length1M: 0.6,
    length2M: 0.9,
  });
  approx(offset.unitAreaSqM, 2 * 2.8 * 1.5, 1e-6);
  assert.equal(offset.gauge.gaugeNumber, 18);
  approx(offset.netWeightKg, 8.4 * 10.52, 1e-4);
});

test('Transition computes D = sqrt(4*W*H/pi) when D is omitted, and uses given D when provided', () => {
  const eqD = computeTransitionEquivalentDiaMm(800, 400);
  approx(eqD, Math.sqrt((4 * 800 * 400) / Math.PI), 1e-5);

  const transAutoD = calculateDuctFittingAreaAndWeight({
    fittingType: 'TRANSITION',
    widthMm: 800,
    heightMm: 400,
    lengthM: 1.0,
  });
  approx(transAutoD.derived.resolvedDiameterMm ?? 0, eqD, 1e-5);
  approx(transAutoD.unitAreaSqM, (800 + 400 + Math.PI * eqD) / 1000, 1e-5);

  const transCustomD = calculateDuctFittingAreaAndWeight({
    fittingType: 'TRANSITION',
    widthMm: 800,
    heightMm: 400,
    diameterMm: 600,
    lengthM: 1.0,
  });
  approx(transCustomD.unitAreaSqM, (800 + 400 + Math.PI * 600) / 1000, 1e-5);
});

test('Tee and Radius Tee formulas compute L1 throat arc, L2 heel arc, and L3 branch correctly', () => {
  const tee = calculateDuctFittingAreaAndWeight({
    fittingType: 'TEE',
    widthMm: 1000,
    heightMm: 500,
    w2Mm: 800,
    h2Mm: 500,
    w3Mm: 500,
    h3Mm: 400,
    length1M: 0.5,
    length2M: 0.6,
    length3M: 0.4,
  });
  const expectedTee = 2 * ((1.5 * 0.5) + (1.3 * 0.6) + (0.9 * 0.4));
  approx(tee.unitAreaSqM, expectedTee, 1e-6);

  // Radius tee: L1 = R * (pi/2)/1000, L2 = (R + W) * (pi/2)/1000, L3 = 0.3m
  const radTee = calculateDuctFittingAreaAndWeight({
    fittingType: 'RADIUS_TEE',
    widthMm: 800,
    heightMm: 400,
    smallWidthMm: 500,
    smallHeightMm: 400,
    radiusMm: 300,
    length3M: 0.3,
  });
  const l1 = (0.3 * Math.PI) / 2;
  const l2 = (1.1 * Math.PI) / 2;
  const expectedRadTee = 2 * (((800 + 400) / 1000) * l1 + ((800 + 400) / 1000) * l2 + ((500 + 400) / 1000) * 0.3);
  approx(radTee.derived.l1M ?? 0, l1, 1e-5);
  approx(radTee.derived.l2M ?? 0, l2, 1e-5);
  approx(radTee.unitAreaSqM, expectedRadTee, 1e-5);
});

test('computeGuidelineRangeBrackets formats Shop Width W preset intervals cleanly', async () => {
  const { computeGuidelineRangeBrackets } = await import('./smacnaGaugeGuideline');
  const brackets = computeGuidelineRangeBrackets(SHOP_WIDTH_GUIDELINE_CONFIG);
  assert.equal(brackets[0].rangeMetersLabel, '0.00 – 0.749 m');
  assert.equal(brackets[1].rangeMetersLabel, '0.75 – 1.20 m');
  assert.equal(brackets[2].rangeMetersLabel, '1.21 – 1.80 m');
  assert.equal(brackets[3].rangeMetersLabel, '> 1.80 m');
});
