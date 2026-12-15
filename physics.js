// LoRaHiveSim — RF Physics, Terrestrial & Terrain Propagation, Attenuation & 2D/2.5D Geometry Core (v1.6.0)
// Pure dependency-free UMD module usable in browser main thread, Web Workers, and Node.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LoRaPhysics = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SPEED_OF_LIGHT = 299792458; // m/s
  const EARTH_RADIUS_EFF_M = (4 / 3) * 6371000; // k=4/3 effective Earth radius (~8494.7 km)
  // 20 * log10(4 * pi * 1e9 / c) = 32.44778322... dB for f in MHz, d in km
  const FSPL_CONST_DB = 20 * Math.log10((4 * Math.PI * 1e9) / SPEED_OF_LIGHT);
  // Field attenuation exp(-alpha * L) => power loss exp(-2 * alpha * L) => (20 / ln 10) * alpha * L dB
  const NEPER_TO_DB = 20 / Math.LN10;
  const TWO_PI = Math.PI * 2;
  // Receiver noise figure (~6 dB) + real-world implementation margin (~5 dB)
  const LORA_NOISE_PLUS_IMPL_DB = 11.0;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function isNum(n) {
    return typeof n === 'number' && Number.isFinite(n);
  }

  // Physically recalibrated EU868 ITU-R P.833 / P.2040 field attenuation coefficients (Np/m)
  const MATERIALS = {
    field:     { alpha: 0.0005, color: '#B4FF78', rgb: [180, 255, 120], name: '🌾 Field' },
    water:     { alpha: 0.001,  color: '#0064FF', rgb: [0, 100, 255],   name: '💧 Water' },
    sand:      { alpha: 0.002,  color: '#F4A460', rgb: [244, 164, 96],  name: '🏖️ Sand' },
    wood:      { alpha: 0.015,  color: '#8B4513', rgb: [139, 69, 19],   name: '🌳 Wood' },
    forest:    { alpha: 0.025,  color: '#007800', rgb: [0, 120, 0],     name: '🌲 Forest' },
    urban_mix: { alpha: 0.045,  color: '#C8C8C8', rgb: [200, 200, 200], name: '🏘️ Urban' },
    default:   { alpha: 0.10,   color: '#C8C8C8', rgb: [200, 200, 200], name: '❓ Default' },
    brick:     { alpha: 0.18,   color: '#964B00', rgb: [150, 75, 0],    name: '🧱 Brick' },
    concrete:  { alpha: 0.35,   color: '#505050', rgb: [80, 80, 80],    name: '🏢 Concrete' },
    rock:      { alpha: 0.60,   color: '#787878', rgb: [120, 120, 120], name: '🪨 Rock' },
    metal:     { alpha: 0.90,   color: '#9696B4', rgb: [150, 150, 180], name: '🔩 Metal' }
  };

  for (const key of Object.keys(MATERIALS)) {
    MATERIALS[key].loss_db = +(MATERIALS[key].alpha * NEPER_TO_DB).toFixed(4);
  }

  const MATERIAL_HEIGHTS_M = {
    concrete: 12,
    brick: 8,
    urban_mix: 10,
    metal: 8,
    forest: 16,
    wood: 12,
    rock: 10,
    default: 8,
    field: 0.5,
    water: 0,
    sand: 0
  };

  function getMaterialDefaultHeight(material) {
    return Object.prototype.hasOwnProperty.call(MATERIAL_HEIGHTS_M, material)
      ? MATERIAL_HEIGHTS_M[material]
      : MATERIAL_HEIGHTS_M.default;
  }

  function parseObstacleHeightM(props, material = 'default') {
    if (props && typeof props === 'object') {
      const hRaw = props.height ?? props['building:height'];
      if (hRaw !== undefined && hRaw !== null && hRaw !== '') {
        const cleaned = String(hRaw).trim().replace(/\s*m$/i, '').replace(',', '.');
        const h = Number(cleaned);
        if (Number.isFinite(h) && h >= 0) {
          return clamp(h, 0, 300);
        }
      }
      const lvlRaw = props['building:levels'];
      if (lvlRaw !== undefined && lvlRaw !== null && lvlRaw !== '') {
        const lvls = Number(String(lvlRaw).trim().replace(',', '.'));
        if (Number.isFinite(lvls) && lvls > 0) {
          return clamp(lvls * 3.2, 0, 300);
        }
      }
    }
    return getMaterialDefaultHeight(material);
  }

  const PROPAGATION_MODELS = {
    two_ray:  { id: 'two_ray',  name: 'Two-Ray Ground (antenna heights)', n: 4.0 },
    rural:    { id: 'rural',    name: 'Rural (Log-distance n=2.7)', n: 2.7 },
    suburban: { id: 'suburban', name: 'Peri-urban / Bocage (n=3.2)', n: 3.2 },
    urban:    { id: 'urban',    name: 'Dense Urban (n=3.7)', n: 3.7 },
    fspl:     { id: 'fspl',     name: 'Free Space / FSPL (n=2.0)', n: 2.0 }
  };

  function getMaterialAlpha(material) {
    return MATERIALS[material]?.alpha ?? MATERIALS.default.alpha;
  }

  function getMaterialColor(material) {
    return MATERIALS[material]?.color ?? MATERIALS.default.color;
  }

  function getMaterialRgb(material) {
    return MATERIALS[material]?.rgb ?? MATERIALS.default.rgb;
  }

  function getObstacleAlpha(ob) {
    if (!ob) return MATERIALS.default.alpha;
    if (isNum(ob.k)) return Math.max(0, ob.k);
    if (isNum(ob.absorption)) return Math.max(0, ob.absorption);
    return getMaterialAlpha(ob.material);
  }

  const GEO_MATERIAL_RULES = [
    { key: 'building', match: /industrial|warehouse|bunker/i, material: 'concrete' },
    { key: 'building', match: /yes|house|residential|commercial|apartments/i, material: 'brick' },
    { key: 'natural',  match: /^wood$/i, material: 'wood' },
    { key: 'landuse',  match: /forest|scrub|wood/i, material: 'forest' },
    { key: 'landuse',  match: /grass|meadow|pasture|farmland/i, material: 'field' },
    { key: 'natural',  match: /water|wetland|river|lake/i, material: 'water' },
    { key: 'natural',  match: /rock|mountain|cliff/i, material: 'rock' },
    { key: 'landuse',  match: /urban|residential|commercial|retail/i, material: 'urban_mix' },
    { key: 'landuse',  match: /military/i, material: 'metal' },
    { key: 'landuse',  match: /cemetery|park/i, material: 'wood' },
    { key: 'natural',  match: /sand|beach/i, material: 'sand' },
    { key: 'building', match: /.+/, material: 'brick' }
  ];

  function mapGeoFeatureToMaterial(props) {
    if (!props || typeof props !== 'object') {
      return { material: 'default', k: MATERIALS.default.alpha };
    }
    for (const rule of GEO_MATERIAL_RULES) {
      const val = props[rule.key];
      if (val != null && rule.match.test(String(val))) {
        return { material: rule.material, k: getMaterialAlpha(rule.material) };
      }
    }
    return { material: 'default', k: MATERIALS.default.alpha };
  }

  // --- LoRa RF Physics ---
  function loraSensitivityDbm(sf, bwKHz) {
    const sfClamped = Math.round(clamp(Number(sf) || 7, 7, 12));
    const bwHz = Math.max(1, Number(bwKHz) || 125) * 1000;
    const snrDb = -7.5 - (sfClamped - 7) * 2.5;
    return -174 + 10 * Math.log10(bwHz) + LORA_NOISE_PLUS_IMPL_DB + snrDb;
  }

  function fsplDb(d_m, f_MHz) {
    const f = Math.max(1, Number(f_MHz) || 868);
    const dKm = Math.max(1, Number(d_m) || 1) / 1000;
    return FSPL_CONST_DB + 20 * Math.log10(f) + 20 * Math.log10(dKm);
  }

  function calcRealisticRangeMeters(sf, bwKHz, txDbm, f_MHz = 868) {
    const sens = loraSensitivityDbm(sf, bwKHz);
    const f = Math.max(1, Number(f_MHz) || 868);
    const tx = Number.isFinite(Number(txDbm)) ? Number(txDbm) : 14;
    const maxFspl = tx - sens;
    const A = FSPL_CONST_DB + 20 * Math.log10(f);
    const log10_dkm = (maxFspl - A) / 20;
    const dKm = Math.pow(10, log10_dkm);
    return Math.max(1, dKm * 1000);
  }

  function radioHorizonMeters(ht_m = 1.2, hr_m = 10.0) {
    const ht = Math.max(0.2, Number(ht_m) || 0.2);
    const hr = Math.max(0.2, Number(hr_m) || 0.2);
    return Math.sqrt(2 * EARTH_RADIUS_EFF_M * ht) + Math.sqrt(2 * EARTH_RADIUS_EFF_M * hr);
  }

  function fresnelRadiusMeters(d_m, f_MHz = 868) {
    const f = Math.max(1, Number(f_MHz) || 868);
    const d = Math.max(0, Number(d_m) || 0);
    const lambda = SPEED_OF_LIGHT / (f * 1e6);
    return 0.5 * Math.sqrt(lambda * d);
  }

  function pathLossDb(d_m, f_MHz = 868, opts = {}) {
    const d = Math.max(1, Number(d_m) || 1);
    const f = Math.max(1, Number(f_MHz) || 868);
    const model = opts.model || 'two_ray';

    if (model === 'fspl') {
      return fsplDb(d, f);
    }
    if (model === 'rural' || model === 'suburban' || model === 'urban') {
      const n = PROPAGATION_MODELS[model].n;
      return fsplDb(1, f) + 10 * n * Math.log10(d);
    }

    // Two-Ray Ground Reflection + ITU-R P.526 smooth-Earth horizon diffraction
    const ht = Math.max(0.2, Number(opts.ht_m ?? 1.2) || 1.2);
    const hr = Math.max(0.2, Number(opts.hr_m ?? 10.0) || 10.0);
    const lambda = SPEED_OF_LIGHT / (f * 1e6);
    const dc = (4 * Math.PI * ht * hr) / lambda;

    let loss = d <= dc
      ? fsplDb(d, f)
      : fsplDb(dc, f) + 40 * Math.log10(d / dc);

    if (opts.skipHorizonDiffraction !== true) {
      const dHorizon = radioHorizonMeters(ht, hr);
      if (d > dHorizon) {
        const alphaDiffDbPerM = 17.588 * Math.cbrt(Math.PI / (lambda * EARTH_RADIUS_EFF_M * EARTH_RADIUS_EFF_M));
        loss += alphaDiffDbPerM * (d - dHorizon);
      }
    }
    return loss;
  }

  function calcLinkRangeMeters(opts = {}) {
    const sf = opts.sf ?? 7;
    const bw = opts.bw ?? 125;
    const txDbm = Number.isFinite(Number(opts.txDbm)) ? Number(opts.txDbm) : 14;
    const txGainDbi = Number.isFinite(Number(opts.txGainDbi)) ? Number(opts.txGainDbi) : 0;
    const rxGainDbi = Number.isFinite(Number(opts.rxGainDbi)) ? Number(opts.rxGainDbi) : 0;
    const fMHz = Math.max(1, Number(opts.fMHz) || 868);
    const model = PROPAGATION_MODELS[opts.model] ? opts.model : 'two_ray';
    const ht_m = Math.max(0.2, Number(opts.ht_m ?? 1.2) || 1.2);
    const hr_m = Math.max(0.2, Number(opts.hr_m ?? 10.0) || 10.0);
    const fadeMarginDb = Number.isFinite(Number(opts.fadeMarginDb)) ? Number(opts.fadeMarginDb) : 0;

    const sens = loraSensitivityDbm(sf, bw);
    const maxPl = txDbm + txGainDbi + rxGainDbi - sens - fadeMarginDb;

    if (model === 'fspl' || model === 'rural' || model === 'suburban' || model === 'urban') {
      const n = PROPAGATION_MODELS[model].n;
      const pl1 = fsplDb(1, fMHz);
      const log10d = (maxPl - pl1) / (10 * n);
      return Math.max(1, Math.pow(10, log10d));
    }

    let lo = 1;
    let hi = 1e7;
    if (pathLossDb(lo, fMHz, { model, ht_m, hr_m }) >= maxPl) return 1;
    if (pathLossDb(hi, fMHz, { model, ht_m, hr_m }) <= maxPl) return hi;
    for (let i = 0; i < 55; i++) {
      const mid = 0.5 * (lo + hi);
      if (pathLossDb(mid, fMHz, { model, ht_m, hr_m }) <= maxPl) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  function gaussianSample(rng = Math.random) {
    let u1 = rng();
    while (u1 <= 1e-12) u1 = rng();
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(TWO_PI * u2);
  }

  // Semtech AN1200.13 / SX1276 Time-on-Air calculation
  function loraTimeOnAirMs(sf, bwKHz, cr = 5, payloadBytes = 20, preambleSymbols = 8, crc = true, explicitHeader = true) {
    const sfVal = Math.round(clamp(Number(sf) || 7, 7, 12));
    const bwHz = Math.max(1, Number(bwKHz) || 125) * 1000;
    const crOffset = Math.round(clamp(Number(cr) || 5, 5, 8)) - 4; // 1..4
    const pl = Math.max(0, Math.floor(Number(payloadBytes) || 0));
    const preamble = Math.max(0, Number(preambleSymbols) || 8);
    const ih = explicitHeader ? 0 : 1;
    const crcBit = crc ? 1 : 0;

    const tSymMs = (Math.pow(2, sfVal) / bwHz) * 1000;
    const de = tSymMs >= 16 ? 1 : 0;
    const num = 8 * pl - 4 * sfVal + 28 + 16 * crcBit - 20 * ih;
    const den = 4 * (sfVal - 2 * de);
    const payloadSymbNb = 8 + Math.max(Math.ceil(num / den) * (crOffset + 4), 0);
    const tPreambleMs = (preamble + 4.25) * tSymMs;
    const tPayloadMs = payloadSymbNb * tSymMs;
    return tPreambleMs + tPayloadMs;
  }

  // --- C1-Smooth Strictly Monotone 3-Phase Wave Easing ---
  function waveEaseProgress(progress) {
    if (progress <= 0) return 0;
    if (progress >= 1) return 1;
    if (progress < 0.2) {
      return 0.05 * progress;
    }
    if (progress < 0.6) {
      const u = (progress - 0.2) / 0.4;
      return 0.01 + u * (0.02 + u * (0.25 + 0.12 * u));
    }
    const v = (progress - 0.6) / 0.4;
    return 0.40 + v * (0.88 + v * (0.04 - 0.32 * v));
  }

  // --- Angles & Sectors ---
  function normAngle(a) {
    const t = a % TWO_PI;
    return t < 0 ? t + TWO_PI : (t === 0 ? 0 : t);
  }

  function wrapPi(a) {
    let t = (a + Math.PI) % TWO_PI;
    if (t < 0) t += TWO_PI;
    return t - Math.PI;
  }

  function angleFromPoint(x0, y0, x1, y1) {
    return normAngle(Math.atan2(y1 - y0, x1 - x0));
  }

  function sectorIndexFromAngle(theta, sectors = 72) {
    return Math.floor(normAngle(theta) * sectors / TWO_PI) % sectors;
  }

  function sectorRange(a0, a1, sectors = 72) {
    const span = a1 - a0;
    if (span >= TWO_PI - 1e-12) {
      const all = new Array(sectors);
      for (let i = 0; i < sectors; i++) all[i] = i;
      return all;
    }
    const i0 = sectorIndexFromAngle(a0, sectors);
    if (span <= 0) return [i0];
    const i1 = sectorIndexFromAngle(a1, sectors);
    const sectorRad = TWO_PI / sectors;
    const out = [];
    let cur = i0;
    for (let step = 0; step < sectors; step++) {
      out.push(cur);
      if (cur === i1 && (step > 0 || span < sectorRad)) break;
      cur = (cur + 1) % sectors;
    }
    return out;
  }

  // --- 2D Computational Geometry ---
  function getPolygonBounds(points) {
    if (!points || points.length === 0) {
      return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
    }
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { minX, minY, maxX, maxY };
  }

  function pointInPolygon(x, y, points) {
    if (!points || points.length < 3) return false;
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const xi = points[i].x, yi = points[i].y;
      const xj = points[j].x, yj = points[j].y;
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) {
        inside = !inside;
      }
    }
    return inside;
  }

  function obstacleContainsPoint(ob, x, y) {
    if (!ob) return false;
    if (ob.type === 'polygon') {
      const b = ob.bounds || ob.bbox;
      if (b && (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY)) return false;
      return pointInPolygon(x, y, ob.points);
    }
    const dx = x - ob.x;
    const dy = y - ob.y;
    return (dx * dx + dy * dy) <= (ob.radius * ob.radius);
  }

  function obstacleAngularSpan(ob, ox, oy) {
    if (!ob) return { fullCircle: false, minAngle: 0, maxAngle: 0, centerAngle: 0 };
    if (ob.type === 'polygon') {
      const b = ob.bounds || ob.bbox || getPolygonBounds(ob.points);
      if (!ob.points || ob.points.length === 0) {
        return { fullCircle: false, minAngle: 0, maxAngle: 0, centerAngle: 0 };
      }
      if (ox >= b.minX && ox <= b.maxX && oy >= b.minY && oy <= b.maxY) {
        return { fullCircle: true, centerAngle: 0 };
      }
      const cx = (b.minX + b.maxX) * 0.5;
      const cy = (b.minY + b.maxY) * 0.5;
      const centerAngle = angleFromPoint(ox, oy, cx, cy);
      let minOff = Infinity;
      let maxOff = -Infinity;
      const cornersX = [b.minX, b.maxX, b.maxX, b.minX];
      const cornersY = [b.minY, b.minY, b.maxY, b.maxY];
      for (let i = 0; i < 4; i++) {
        const ang = Math.atan2(cornersY[i] - oy, cornersX[i] - ox);
        const off = wrapPi(ang - centerAngle);
        if (off < minOff) minOff = off;
        if (off > maxOff) maxOff = off;
      }
      return {
        fullCircle: false,
        minAngle: centerAngle + minOff,
        maxAngle: centerAngle + maxOff,
        centerAngle
      };
    }

    const dx = ob.x - ox;
    const dy = ob.y - oy;
    const d = Math.hypot(dx, dy);
    if (d <= ob.radius + 1e-9) {
      return { fullCircle: true, centerAngle: 0 };
    }
    const centerAngle = angleFromPoint(ox, oy, ob.x, ob.y);
    const half = Math.asin(Math.min(1, ob.radius / d));
    return {
      fullCircle: false,
      minAngle: centerAngle - half,
      maxAngle: centerAngle + half,
      centerAngle
    };
  }

  function raySegmentIntersectsBbox(ox, oy, ux, uy, rMin, rMax, bbox) {
    if (!bbox) return false;
    let tMin = rMin;
    let tMax = rMax;

    if (Math.abs(ux) < 1e-12) {
      if (ox < bbox.minX || ox > bbox.maxX) return false;
    } else {
      const invX = 1 / ux;
      let tx1 = (bbox.minX - ox) * invX;
      let tx2 = (bbox.maxX - ox) * invX;
      if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
      if (tx1 > tMin) tMin = tx1;
      if (tx2 < tMax) tMax = tx2;
      if (tMin > tMax) return false;
    }

    if (Math.abs(uy) < 1e-12) {
      if (oy < bbox.minY || oy > bbox.maxY) return false;
    } else {
      const invY = 1 / uy;
      let ty1 = (bbox.minY - oy) * invY;
      let ty2 = (bbox.maxY - oy) * invY;
      if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
      if (ty1 > tMin) tMin = ty1;
      if (ty2 < tMax) tMax = ty2;
      if (tMin > tMax) return false;
    }

    return tMax >= tMin;
  }

  function rayCircleIntervals(ox, oy, ux, uy, cx, cy, R) {
    if (R <= 0) return null;
    const dx = cx - ox;
    const dy = cy - oy;
    const tProj = dx * ux + dy * uy;
    const perp = -dx * uy + dy * ux;
    const disc = R * R - perp * perp;
    if (disc <= 0) return null;
    const half = Math.sqrt(disc);
    return [tProj - half, tProj + half];
  }

  function rayCirclePathLength(ox, oy, ux, uy, rMin, rMax, cx, cy, R) {
    if (rMax <= rMin || R <= 0) return 0;
    const dx = cx - ox;
    const dy = cy - oy;
    const tProj = dx * ux + dy * uy;
    const perp = -dx * uy + dy * ux;
    const disc = R * R - perp * perp;
    if (disc <= 0) return 0;
    const half = Math.sqrt(disc);
    const lo = Math.max(rMin, tProj - half);
    const hi = Math.min(rMax, tProj + half);
    return hi > lo ? hi - lo : 0;
  }

  function rayPolygonPathLength(ox, oy, ux, uy, rMin, rMax, points) {
    if (rMax <= rMin || !points || points.length < 3) return 0;
    const n = points.length;
    const crossings = [];

    let p0 = points[n - 1];
    let u0 = (p0.x - ox) * ux + (p0.y - oy) * uy;
    let v0 = -(p0.x - ox) * uy + (p0.y - oy) * ux;

    for (let i = 0; i < n; i++) {
      const p1 = points[i];
      const u1 = (p1.x - ox) * ux + (p1.y - oy) * uy;
      const v1 = -(p1.x - ox) * uy + (p1.y - oy) * ux;

      if ((v0 > 0) !== (v1 > 0)) {
        const t = u0 - v0 * (u1 - u0) / (v1 - v0);
        crossings.push(t);
      }

      u0 = u1;
      v0 = v1;
    }

    if (crossings.length < 2) return 0;
    if (crossings.length === 2) {
      let a = crossings[0];
      let b = crossings[1];
      if (a > b) { const tmp = a; a = b; b = tmp; }
      const lo = Math.max(rMin, a);
      const hi = Math.min(rMax, b);
      return hi > lo ? hi - lo : 0;
    }

    crossings.sort((a, b) => a - b);
    let total = 0;
    for (let m = 0; m + 1 < crossings.length; m += 2) {
      const lo = Math.max(rMin, crossings[m]);
      const hi = Math.min(rMax, crossings[m + 1]);
      if (hi > lo) total += (hi - lo);
    }
    return total;
  }

  function rayObstaclePathLength(ox, oy, ux, uy, rMin, rMax, ob) {
    if (!ob || rMax <= rMin) return 0;
    if (ob.type === 'polygon') {
      const b = ob.bounds || ob.bbox;
      if (b && !raySegmentIntersectsBbox(ox, oy, ux, uy, rMin, rMax, b)) {
        return 0;
      }
      return rayPolygonPathLength(ox, oy, ux, uy, rMin, rMax, ob.points);
    }
    return rayCirclePathLength(ox, oy, ux, uy, rMin, rMax, ob.x, ob.y, ob.radius);
  }

  // --- Terrain Elevation Grid (DEM/MNT) & ITU-R P.526 Deygout Diffraction ---
  function sampleTerrainElevation(terrain, wx, wy) {
    if (!terrain || !terrain.elevations) return 0;
    const w = terrain.width | 0;
    const h = terrain.height | 0;
    if (w < 2 || h < 2) return 0;
    const spanX = terrain.maxX - terrain.minX;
    const spanY = terrain.maxY - terrain.minY;
    if (!(spanX > 0) || !(spanY > 0)) return 0;

    const u = clamp(((wx - terrain.minX) / spanX) * (w - 1), 0, w - 1);
    const v = clamp(((wy - terrain.minY) / spanY) * (h - 1), 0, h - 1);
    const x0 = Math.min(w - 2, Math.floor(u));
    const y0 = Math.min(h - 2, Math.floor(v));
    const tx = u - x0;
    const ty = v - y0;

    const elev = terrain.elevations;
    const idx00 = y0 * w + x0;
    const z00 = elev[idx00];
    const z10 = elev[idx00 + 1];
    const z01 = elev[idx00 + w];
    const z11 = elev[idx00 + w + 1];

    const z0 = z00 + tx * (z10 - z00);
    const z1 = z01 + tx * (z11 - z01);
    const z = z0 + ty * (z1 - z0);
    return Number.isFinite(z) ? z : 0;
  }

  function knifeEdgeLossDb(nu) {
    if (!Number.isFinite(nu) || nu <= -0.78) return 0;
    const d = nu - 0.1;
    return Math.max(0, 6.9 + 20 * Math.log10(Math.sqrt(d * d + 1) + d));
  }

  function scanDeygoutSubEdge(zArr, a, b, zA, zB, N, dMeters, lambda) {
    let maxNu = -Infinity;
    let iMain = -1;
    let peakH = -Infinity;
    let peakR1 = 1;
    if (b - a <= 1 || N <= 0 || dMeters <= 0 || lambda <= 0) {
      return { maxNu, iMain, peakH, peakR1 };
    }
    const dSub = ((b - a) / N) * dMeters;
    for (let i = a + 1; i < b; i++) {
      const t = (i - a) / (b - a);
      const d1 = t * dSub;
      const d2 = (1 - t) * dSub;
      const bulge = (d1 * d2) / (2 * EARTH_RADIUS_EFF_M);
      const zLos = zA + t * (zB - zA);
      const h = (zArr[i] + bulge) - zLos;
      const r1 = Math.sqrt((lambda * d1 * d2) / dSub);
      if (!(r1 > 0)) continue;
      const nu = (h * Math.SQRT2) / r1;
      if (nu > maxNu) {
        maxNu = nu;
        iMain = i;
        peakH = h;
        peakR1 = r1;
      }
    }
    return { maxNu, iMain, peakH, peakR1 };
  }

  function solveDeygout(zArr, count, dMeters, zTxAnt, zRxAnt, lambda) {
    const N = count - 1;
    if (N < 2 || !(dMeters > 0) || !(lambda > 0)) {
      return {
        diffractionLossDb: 0,
        maxNu: -Infinity,
        peakIndex: -1,
        worstClearanceRatio: 1
      };
    }

    const main = scanDeygoutSubEdge(zArr, 0, N, zTxAnt, zRxAnt, N, dMeters, lambda);
    const maxNu = Number.isFinite(main.maxNu) ? main.maxNu : -Infinity;
    const worstClearanceRatio = Number.isFinite(main.maxNu) ? (-main.maxNu / Math.SQRT2) : 1;
    const lossMain = knifeEdgeLossDb(maxNu);

    let lossLeft = 0;
    let lossRight = 0;
    if (main.iMain >= 0 && maxNu > -0.78) {
      if (main.iMain > 1) {
        const left = scanDeygoutSubEdge(zArr, 0, main.iMain, zTxAnt, zArr[main.iMain], N, dMeters, lambda);
        lossLeft = knifeEdgeLossDb(left.maxNu);
      }
      if (main.iMain < N - 1) {
        const right = scanDeygoutSubEdge(zArr, main.iMain, N, zArr[main.iMain], zRxAnt, N, dMeters, lambda);
        lossRight = knifeEdgeLossDb(right.maxNu);
      }
    }

    const T = 1 - Math.exp(-lossMain / 6);
    const diffractionLossDb = lossMain + T * (lossLeft + lossRight);
    return {
      diffractionLossDb,
      maxNu,
      peakIndex: main.iMain,
      worstClearanceRatio
    };
  }

  const SCRATCH_TERRAIN_Z = new Float64Array(257);
  const SCRATCH_CHORD_Z = new Float64Array(257);

  function evaluateTerrainFast(tx, rx, terrain, fMHz = 868, mpp = 1, numSamples = 36) {
    const N = Math.round(clamp(numSamples, 8, 256));
    const count = N + 1;
    const dx = rx.x - tx.x;
    const dy = rx.y - tx.y;
    const dMeters = Math.max(1, Math.hypot(dx, dy) * mpp);
    const ht_m = Number.isFinite(Number(tx.heightM)) ? Number(tx.heightM) : defaultHeightForRole(tx.role);
    const hr_m = Number.isFinite(Number(rx.heightM)) ? Number(rx.heightM) : defaultHeightForRole(rx.role);

    if (!terrain || !terrain.elevations) {
      return {
        dMeters,
        zTxGround: 0,
        zRxGround: 0,
        zTxAnt: ht_m,
        zRxAnt: hr_m,
        meanTerrainM: 0,
        diffractionLossDb: 0,
        rawLossDb: 0,
        baseLossDb: 0,
        maxNu: -Infinity,
        worstClearanceRatio: 1,
        losClear: true,
        fresnel60Clear: true
      };
    }

    let interiorSum = 0;
    for (let i = 0; i < count; i++) {
      const t = i / N;
      const z = sampleTerrainElevation(terrain, tx.x + t * dx, tx.y + t * dy);
      SCRATCH_TERRAIN_Z[i] = z;
      if (i > 0 && i < N) interiorSum += z;
    }

    const zTxGround = SCRATCH_TERRAIN_Z[0];
    const zRxGround = SCRATCH_TERRAIN_Z[N];
    const zTxAnt = zTxGround + ht_m;
    const zRxAnt = zRxGround + hr_m;
    const meanTerrainM = (0.5 * (zTxGround + zRxGround) + interiorSum) / N;

    for (let i = 0; i < count; i++) {
      const t = i / N;
      SCRATCH_CHORD_Z[i] = zTxGround + t * (zRxGround - zTxGround);
    }

    const lambda = SPEED_OF_LIGHT / (Math.max(1, Number(fMHz) || 868) * 1e6);
    const raw = solveDeygout(SCRATCH_TERRAIN_Z, count, dMeters, zTxAnt, zRxAnt, lambda);
    const base = solveDeygout(SCRATCH_CHORD_Z, count, dMeters, zTxAnt, zRxAnt, lambda);
    const diffractionLossDb = Math.max(0, raw.diffractionLossDb - base.diffractionLossDb);

    return {
      dMeters,
      zTxGround,
      zRxGround,
      zTxAnt,
      zRxAnt,
      meanTerrainM,
      diffractionLossDb,
      rawLossDb: raw.diffractionLossDb,
      baseLossDb: base.diffractionLossDb,
      maxNu: raw.maxNu,
      worstClearanceRatio: raw.worstClearanceRatio,
      losClear: raw.maxNu <= 0,
      fresnel60Clear: raw.worstClearanceRatio >= 0.6
    };
  }

  function computeTerrainProfile(tx, rx, terrain, params = {}) {
    const N = Math.round(clamp(params.numSamples ?? 64, 8, 256));
    const count = N + 1;
    const mpp = Math.max(1e-6, Number(params.metersPerPixel) || 1);
    const fMHz = Math.max(1, Number(params.fMHz) || 868);
    const lambda = SPEED_OF_LIGHT / (fMHz * 1e6);

    const dx = rx.x - tx.x;
    const dy = rx.y - tx.y;
    const dMeters = Math.max(1, Math.hypot(dx, dy) * mpp);
    const ht_m = Number.isFinite(Number(tx.heightM)) ? Number(tx.heightM) : defaultHeightForRole(tx.role);
    const hr_m = Number.isFinite(Number(rx.heightM)) ? Number(rx.heightM) : defaultHeightForRole(rx.role);

    const zArr = new Float64Array(count);
    const chordArr = new Float64Array(count);
    let interiorSum = 0;

    for (let i = 0; i < count; i++) {
      const t = i / N;
      const z = terrain ? sampleTerrainElevation(terrain, tx.x + t * dx, tx.y + t * dy) : 0;
      zArr[i] = z;
      if (i > 0 && i < N) interiorSum += z;
    }

    const zTxGround = zArr[0];
    const zRxGround = zArr[N];
    const zTxAnt = zTxGround + ht_m;
    const zRxAnt = zRxGround + hr_m;
    const meanTerrainM = (0.5 * (zTxGround + zRxGround) + interiorSum) / N;

    for (let i = 0; i < count; i++) {
      const t = i / N;
      chordArr[i] = zTxGround + t * (zRxGround - zTxGround);
    }

    const raw = solveDeygout(zArr, count, dMeters, zTxAnt, zRxAnt, lambda);
    const base = solveDeygout(chordArr, count, dMeters, zTxAnt, zRxAnt, lambda);
    const diffractionLossDb = terrain ? Math.max(0, raw.diffractionLossDb - base.diffractionLossDb) : 0;

    const samples = new Array(count);
    for (let i = 0; i < count; i++) {
      const t = i / N;
      const wx = tx.x + t * dx;
      const wy = tx.y + t * dy;
      const d1 = t * dMeters;
      const d2 = (1 - t) * dMeters;
      const bulgeM = (d1 * d2) / (2 * EARTH_RADIUS_EFF_M);
      const groundM = zArr[i];
      const terrainBulgeM = groundM + bulgeM;
      const losM = zTxAnt + t * (zRxAnt - zTxAnt);
      const fresnelM = Math.sqrt((lambda * d1 * d2) / dMeters);
      const f60 = 0.6 * fresnelM;
      samples[i] = {
        dM: d1,
        wx,
        wy,
        groundM,
        bulgeM,
        terrainBulgeM,
        losM,
        fresnelM,
        fresnel60LowM: losM - f60,
        fresnel60HighM: losM + f60
      };
    }

    const peakIndex = raw.peakIndex;
    const peakD = peakIndex >= 0 ? (peakIndex / N) * dMeters : dMeters * 0.5;

    return {
      samples,
      dMeters,
      zTxGround,
      zRxGround,
      zTxAnt,
      zRxAnt,
      meanTerrainM,
      diffractionLossDb,
      rawDiffractionLossDb: raw.diffractionLossDb,
      baseDiffractionLossDb: base.diffractionLossDb,
      maxNu: raw.maxNu,
      worstClearanceRatio: raw.worstClearanceRatio,
      peakIndex,
      peakD,
      losClear: raw.maxNu <= 0,
      fresnel60Clear: raw.worstClearanceRatio >= 0.6
    };
  }

  function computeSegmentAttenuation(x0, y0, x1, y1, obstacles, metersPerPixel, cumulative = true, maxDb = 35, opts3d = null) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dPx = Math.hypot(dx, dy);
    if (dPx < 1e-12 || !obstacles || obstacles.length === 0) {
      return { lossDb: 0, totalPathMeters: 0, opticalDepth: 0, powerFactor: 1, fieldFactor: 1 };
    }
    const ux = dx / dPx;
    const uy = dy / dPx;
    const mpp = Math.max(1e-6, Number(metersPerPixel) || 1);
    const use3d = !!(opts3d && opts3d.use3d && opts3d.terrain);
    const dMeters = Math.max(1, dPx * mpp);
    const lambda = use3d ? SPEED_OF_LIGHT / (Math.max(1, Number(opts3d.fMHz) || 868) * 1e6) : 0;

    let totalPathMeters = 0;
    let opticalDepth = 0;

    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      const lenPx = rayObstaclePathLength(x0, y0, ux, uy, 0, dPx, ob);
      if (lenPx > 0) {
        const lenM = lenPx * mpp;
        const k = getObstacleAlpha(ob);
        let clearanceScale = 1;

        if (use3d) {
          let tMid = 0.5;
          if (ob.type === 'polygon') {
            const b = ob.bounds || ob.bbox || getPolygonBounds(ob.points);
            if (b) {
              const cx = 0.5 * (b.minX + b.maxX);
              const cy = 0.5 * (b.minY + b.maxY);
              tMid = clamp(((cx - x0) * ux + (cy - y0) * uy) / dPx, 0.05, 0.95);
            }
          } else {
            const iv = rayCircleIntervals(x0, y0, ux, uy, ob.x, ob.y, ob.radius);
            if (iv) {
              const tEnter = Math.max(0, iv[0]);
              const tExit = Math.min(dPx, iv[1]);
              tMid = clamp((0.5 * (tEnter + tExit)) / dPx, 0.01, 0.99);
            }
          }

          const mx = x0 + tMid * dx;
          const my = y0 + tMid * dy;
          const zGround = sampleTerrainElevation(opts3d.terrain, mx, my);
          const obHeight = isNum(ob.heightM) ? ob.heightM : getMaterialDefaultHeight(ob.material);
          const zTop = zGround + obHeight;
          const d1 = tMid * dMeters;
          const d2 = (1 - tMid) * dMeters;
          const bulgeMid = (d1 * d2) / (2 * EARTH_RADIUS_EFF_M);
          const r1Mid = Math.sqrt((lambda * d1 * d2) / dMeters);
          const f60 = 0.6 * r1Mid;
          const zLos = opts3d.zTxAnt + tMid * (opts3d.zRxAnt - opts3d.zTxAnt) - bulgeMid;
          clearanceScale = clamp((zTop - (zLos - f60)) / Math.max(0.5, f60), 0, 1);
        }

        if (clearanceScale > 0) {
          const effLenM = lenM * clearanceScale;
          totalPathMeters += effLenM;
          if (cumulative) {
            opticalDepth += k * effLenM;
          } else {
            opticalDepth = Math.max(opticalDepth, k * effLenM);
          }
        }
      }
    }

    const lossDb = Math.min(maxDb, NEPER_TO_DB * opticalDepth);
    const powerFactor = Math.pow(10, -lossDb / 10);
    const fieldFactor = Math.pow(10, -lossDb / 20);
    return { lossDb, totalPathMeters, opticalDepth, powerFactor, fieldFactor };
  }

  // --- Link Budget & Network Connectivity Analyzer ---
  function defaultHeightForRole(role) {
    if (role === 'server') return 10;
    if (role === 'relay') return 5;
    return 1.2;
  }

  function defaultGainForRole(role) {
    if (role === 'server') return 5;
    if (role === 'relay') return 3;
    return 0;
  }

  function evaluateLink(tx, rx, obstacles, params = {}) {
    const mpp = Math.max(1e-6, Number(params.metersPerPixel) || 1);
    const fMHz = Math.max(1, Number(params.fMHz) || 868);
    const sf = params.sf ?? 7;
    const bw = params.bw ?? 125;
    const model = PROPAGATION_MODELS[params.model] ? params.model : 'two_ray';
    const cumulative = params.cumulative !== false;
    const maxDb = Number.isFinite(Number(params.maxObstacleDb)) ? Number(params.maxObstacleDb) : 35;
    const fadeMarginDb = Number.isFinite(Number(params.fadeMarginDb)) ? Number(params.fadeMarginDb) : 10;
    const shadowDb = Number.isFinite(Number(params.shadowDb)) ? Number(params.shadowDb) : 0;
    const clutterRate = Math.max(0, Number(params.clutterDbPerKm) || 0);

    const dPx = Math.hypot(rx.x - tx.x, rx.y - tx.y);
    const dMeters = Math.max(1, dPx * mpp);
    // Unmapped clutter (hedges, isolated trees, walls absent from OSM): distributed loss per km.
    const clutterDb = clutterRate * dMeters / 1000;

    const ht_m = Number.isFinite(Number(tx.heightM)) ? Number(tx.heightM) : defaultHeightForRole(tx.role);
    const hr_m = Number.isFinite(Number(rx.heightM)) ? Number(rx.heightM) : defaultHeightForRole(rx.role);
    const txDbm = Number.isFinite(Number(tx.txPowerDbm))
      ? Number(tx.txPowerDbm)
      : (Number.isFinite(Number(params.txDbmDefault)) ? Number(params.txDbmDefault) : 14);
    const txGainDbi = Number.isFinite(Number(tx.antennaGainDbi)) ? Number(tx.antennaGainDbi) : defaultGainForRole(tx.role);
    const rxGainDbi = Number.isFinite(Number(rx.antennaGainDbi)) ? Number(rx.antennaGainDbi) : defaultGainForRole(rx.role);

    let pathDb;
    let terrainLossDb = 0;
    let losClear = true;
    let fresnel60Clear = true;
    let zTxGround = 0;
    let zRxGround = 0;
    let worstClearanceRatio = 1;
    let att;

    if (params.terrain && params.terrain.elevations) {
      const tm = evaluateTerrainFast(tx, rx, params.terrain, fMHz, mpp, params.terrainSamples || 36);
      const htEff = Math.max(ht_m, tm.zTxAnt - tm.meanTerrainM);
      const hrEff = Math.max(hr_m, tm.zRxAnt - tm.meanTerrainM);
      const pathNoHor = pathLossDb(dMeters, fMHz, { model, ht_m: htEff, hr_m: hrEff, skipHorizonDiffraction: true });
      const pathWithHor = pathLossDb(dMeters, fMHz, { model, ht_m: htEff, hr_m: hrEff, skipHorizonDiffraction: false });
      const horizonDb = pathWithHor - pathNoHor;

      pathDb = pathWithHor;
      if (horizonDb > 0) {
        terrainLossDb = tm.diffractionLossDb > 1e-6
          ? Math.max(0, Math.max(horizonDb, tm.rawLossDb) - horizonDb)
          : 0;
      } else {
        terrainLossDb = tm.diffractionLossDb;
      }

      zTxGround = tm.zTxGround;
      zRxGround = tm.zRxGround;
      losClear = tm.losClear;
      fresnel60Clear = tm.fresnel60Clear;
      worstClearanceRatio = tm.worstClearanceRatio;

      const opts3d = params.use3dObstacles
        ? { use3d: true, terrain: params.terrain, zTxAnt: tm.zTxAnt, zRxAnt: tm.zRxAnt, fMHz }
        : null;
      att = computeSegmentAttenuation(tx.x, tx.y, rx.x, rx.y, obstacles, mpp, cumulative, maxDb, opts3d);
    } else {
      pathDb = pathLossDb(dMeters, fMHz, { model, ht_m, hr_m });
      att = computeSegmentAttenuation(tx.x, tx.y, rx.x, rx.y, obstacles, mpp, cumulative, maxDb);
    }

    const sensDbm = loraSensitivityDbm(sf, bw);
    const rxDbm = txDbm + txGainDbi + rxGainDbi - pathDb - terrainLossDb - att.lossDb - clutterDb + shadowDb;
    const marginDb = rxDbm - sensDbm;

    const bwHz = Math.max(1, Number(bw) || 125) * 1000;
    const noiseFloorDbm = -174 + 10 * Math.log10(bwHz) + LORA_NOISE_PLUS_IMPL_DB;
    const snrEstDb = rxDbm - noiseFloorDbm;
    const fresnelMidM = fresnelRadiusMeters(dMeters, fMHz);

    let status = 'offline';
    if (marginDb >= fadeMarginDb) status = 'reliable';
    else if (marginDb >= 0) status = 'marginal';

    return {
      dMeters,
      pathDb,
      terrainLossDb,
      obstacleLossDb: att.lossDb,
      clutterLossDb: clutterDb,
      obstaclePathMeters: att.totalPathMeters,
      rxDbm,
      sensDbm,
      marginDb,
      snrEstDb,
      fresnelMidM,
      losClear,
      fresnel60Clear,
      zTxGround,
      zRxGround,
      worstClearanceRatio,
      status,
      reachable: marginDb >= 0,
      reliable: marginDb >= fadeMarginDb
    };
  }

  function evaluateBidirectionalLink(a, b, obstacles, params = {}) {
    const ab = evaluateLink(a, b, obstacles, params);
    const ba = evaluateLink(b, a, obstacles, params);
    const marginDb = Math.min(ab.marginDb, ba.marginDb);
    const rxDbm = Math.min(ab.rxDbm, ba.rxDbm);
    const fadeMarginDb = Number.isFinite(Number(params.fadeMarginDb)) ? Number(params.fadeMarginDb) : 10;

    let status = 'offline';
    if (marginDb >= fadeMarginDb) status = 'reliable';
    else if (marginDb >= 0) status = 'marginal';

    return {
      ab,
      ba,
      dMeters: ab.dMeters,
      terrainLossDb: Math.max(ab.terrainLossDb || 0, ba.terrainLossDb || 0),
      obstacleLossDb: ab.obstacleLossDb,
      fresnelMidM: ab.fresnelMidM,
      losClear: !!(ab.losClear && ba.losClear),
      fresnel60Clear: !!(ab.fresnel60Clear && ba.fresnel60Clear),
      marginDb,
      rxDbm,
      status,
      reachable: marginDb >= 0,
      reliable: marginDb >= fadeMarginDb
    };
  }

  function analyzeNetwork(server, relays, hives, queryObstaclesFn, params = {}) {
    const maxHops = Math.max(1, (Number.isFinite(Number(params.maxRetrans)) ? Math.floor(Number(params.maxRetrans)) : 2) + 1);
    const getObs = typeof queryObstaclesFn === 'function' ? queryObstaclesFn : (() => []);

    const nodes = [];
    const serverNode = {
      ref: server,
      id: server.id || 'Central Server',
      x: server.x,
      y: server.y,
      role: 'server',
      canRelay: true,
      txPowerDbm: server.txPowerDbm,
      heightM: server.heightM,
      antennaGainDbi: server.antennaGainDbi
    };
    nodes.push(serverNode);

    const relayList = Array.isArray(relays) ? relays : [];
    for (let i = 0; i < relayList.length; i++) {
      const r = relayList[i];
      nodes.push({
        ref: r,
        id: r.id,
        x: r.x,
        y: r.y,
        role: 'relay',
        canRelay: true,
        txPowerDbm: r.txPowerDbm,
        heightM: r.heightM,
        antennaGainDbi: r.antennaGainDbi
      });
    }

    const hiveList = Array.isArray(hives) ? hives : [];
    for (let i = 0; i < hiveList.length; i++) {
      const h = hiveList[i];
      nodes.push({
        ref: h,
        id: h.id,
        x: h.x,
        y: h.y,
        role: 'hive',
        canRelay: h.canRelay !== undefined ? !!h.canRelay : true,
        txPowerDbm: h.txPowerDbm,
        heightM: h.heightM,
        antennaGainDbi: h.antennaGainDbi
      });
    }

    const n = nodes.length;
    const links = Array.from({ length: n }, () => new Array(n).fill(null));
    const linkParams = { ...params, shadowDb: 0 };

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        // Clear-air check first: if unreachable in clear air, adding obstacles cannot help
        const clearLink = evaluateBidirectionalLink(nodes[i], nodes[j], [], linkParams);
        if (!clearLink.reachable) continue;
        const obs = getObs(nodes[i].x, nodes[i].y, nodes[j].x, nodes[j].y) || [];
        const link = obs.length > 0
          ? evaluateBidirectionalLink(nodes[i], nodes[j], obs, linkParams)
          : clearLink;
        if (link.reachable) {
          links[i][j] = link;
          links[j][i] = link;
        }
      }
    }

    const best = nodes.map(() => ({
      status: 'offline',
      hops: Infinity,
      bottleneckMarginDb: -Infinity,
      parentIdx: -1,
      link: null
    }));
    best[0] = {
      status: 'server',
      hops: 0,
      bottleneckMarginDb: Infinity,
      parentIdx: -1,
      link: null
    };

    // Phase 1: Reliable-only hop-bounded widest-path DP
    for (let hop = 1; hop <= maxHops; hop++) {
      const prev = best.map(b => ({ ...b }));
      for (let u = 0; u < n; u++) {
        if (prev[u].status === 'offline' || prev[u].hops !== hop - 1 || !nodes[u].canRelay) continue;
        for (let v = 1; v < n; v++) {
          if (u === v) continue;
          const link = links[u][v];
          if (!link || !link.reliable) continue;
          const bottleneck = Math.min(prev[u].bottleneckMarginDb, link.marginDb);
          if (best[v].status === 'offline' ||
              hop < best[v].hops ||
              (hop === best[v].hops && bottleneck > best[v].bottleneckMarginDb)) {
            best[v] = {
              status: 'reliable',
              hops: hop,
              bottleneckMarginDb: bottleneck,
              parentIdx: u,
              link
            };
          }
        }
      }
    }

    // Phase 2: All reachable edges (marginal fallback for nodes not reliably reached in Phase 1)
    for (let hop = 1; hop <= maxHops; hop++) {
      const prev = best.map(b => ({ ...b }));
      for (let u = 0; u < n; u++) {
        if (prev[u].status === 'offline' || prev[u].hops > hop - 1 || !nodes[u].canRelay) continue;
        for (let v = 1; v < n; v++) {
          if (u === v || best[v].status === 'reliable') continue;
          const link = links[u][v];
          if (!link || !link.reachable) continue;
          const candHop = prev[u].hops + 1;
          if (candHop > maxHops) continue;
          const bottleneck = Math.min(prev[u].bottleneckMarginDb, link.marginDb);
          if (best[v].status === 'offline' ||
              candHop < best[v].hops ||
              (candHop === best[v].hops && bottleneck > best[v].bottleneckMarginDb)) {
            best[v] = {
              status: 'marginal',
              hops: candHop,
              bottleneckMarginDb: bottleneck,
              parentIdx: u,
              link
            };
          }
        }
      }
    }

    const nodeStatus = new Map();
    const activeEdges = [];
    let reliableHives = 0, marginalHives = 0, offlineHives = 0;
    let connectedRelays = 0, offlineRelays = 0;

    for (let i = 0; i < n; i++) {
      const b = best[i];
      const path = [];
      if (b.status !== 'offline') {
        let cur = i;
        let guard = 0;
        while (cur !== -1 && guard <= maxHops + 1) {
          path.unshift(nodes[cur].id);
          cur = best[cur].parentIdx;
          guard++;
        }
      }

      const info = {
        id: nodes[i].id,
        role: nodes[i].role,
        status: b.status,
        hops: Number.isFinite(b.hops) ? b.hops : Infinity,
        bottleneckMarginDb: Number.isFinite(b.bottleneckMarginDb) ? b.bottleneckMarginDb : -Infinity,
        parentId: b.parentIdx >= 0 ? nodes[b.parentIdx].id : null,
        linkToParent: b.link,
        path
      };
      nodeStatus.set(nodes[i].id, info);

      if (nodes[i].role === 'hive') {
        if (b.status === 'reliable') reliableHives++;
        else if (b.status === 'marginal') marginalHives++;
        else offlineHives++;
      } else if (nodes[i].role === 'relay') {
        if (b.status === 'offline') offlineRelays++;
        else connectedRelays++;
      }

      if (b.parentIdx >= 0 && b.link) {
        activeEdges.push({
          fromNode: nodes[b.parentIdx].ref,
          toNode: nodes[i].ref,
          marginDb: b.link.marginDb,
          status: b.status,
          dMeters: b.link.dMeters,
          isBackhaul: nodes[i].role === 'relay'
        });
      }
    }

    return {
      nodeStatus,
      activeEdges,
      summary: {
        totalHives: hiveList.length,
        reliableHives,
        marginalHives,
        offlineHives,
        totalRelays: relayList.length,
        connectedRelays,
        offlineRelays
      }
    };
  }

  // --- Synthetic Demo Terrains & Optimal Relay Suggester ---
  function generateSyntheticTerrain(bounds, preset = 'ridge', seed = 42) {
    const minX = Number.isFinite(bounds?.minX) ? bounds.minX : -400;
    const minY = Number.isFinite(bounds?.minY) ? bounds.minY : -400;
    const maxX = Number.isFinite(bounds?.maxX) ? bounds.maxX : 400;
    const maxY = Number.isFinite(bounds?.maxY) ? bounds.maxY : 400;
    const width = 192;
    const height = 192;
    const elevations = new Float32Array(width * height);
    let minElev = Infinity;
    let maxElev = -Infinity;

    for (let row = 0; row < height; row++) {
      const v = row / (height - 1);
      const ny = v - 0.5;
      for (let col = 0; col < width; col++) {
        const u = col / (width - 1);
        const nx = u - 0.5;
        let z = 120;

        if (preset === 'valley') {
          const dDiag = (nx + 0.5 * ny) / Math.hypot(1, 0.5);
          z = 100 +
            235 * (1 - Math.exp(-(dDiag * dDiag) / (2 * 0.16 * 0.16))) +
            18 * Math.sin(nx * 11 + ny * 9 + seed) +
            12 * Math.cos(nx * 19 - ny * 15);
        } else if (preset === 'mountains') {
          const p1 = 490 * Math.exp(-((nx - 0.16) * (nx - 0.16) + (ny + 0.10) * (ny + 0.10)) / 0.024);
          const p2 = 430 * Math.exp(-((nx + 0.20) * (nx + 0.20) + (ny - 0.18) * (ny - 0.18)) / 0.028);
          const p3 = 340 * Math.exp(-((nx - 0.04) * (nx - 0.04) + (ny - 0.28) * (ny - 0.28)) / 0.020);
          const saddle = 120 * Math.max(0, Math.sin(nx * 9 + seed) * Math.cos(ny * 8));
          const tex = 25 * Math.sin(nx * 18 + ny * 15);
          z = 200 + p1 + p2 + p3 + saddle + tex;
        } else {
          // 'ridge': broad valley floor ~120m with N-S ridge peaking ~340m at x = centerX + 0.12*spanX
          const nxRidge = 0.12 + 0.016 * Math.sin(ny * 4.5);
          const dxR = nx - nxRidge;
          const uR = Math.hypot(dxR / 0.046, 0.22);
          const ridge = 222 * Math.exp(-(uR - 0.22));
          const colUndul = 14 * Math.cos(ny * 5.8 + seed) * Math.exp(-(dxR * dxR) / (2 * 0.05 * 0.05));
          const sideHill = 42 * Math.exp(-((nx + 0.34) * (nx + 0.34) + (ny - 0.24) * (ny - 0.24)) / (2 * 0.12 * 0.12));
          const rolling = 6 * Math.sin(nx * 12 + seed) * Math.cos(ny * 10);
          z = 118 + ridge + colUndul + sideHill + rolling;
        }

        elevations[row * width + col] = z;
        if (z < minElev) minElev = z;
        if (z > maxElev) maxElev = z;
      }
    }

    return {
      width,
      height,
      minX,
      minY,
      maxX,
      maxY,
      elevations,
      minElev,
      maxElev,
      source: 'synthetic',
      preset
    };
  }

  function suggestRelayPositions(server, relays, hives, queryObstaclesFn, bounds, params = {}, maxResults = 3) {
    const spanX = (bounds?.maxX ?? 400) - (bounds?.minX ?? -400);
    const spanY = (bounds?.maxY ?? 400) - (bounds?.minY ?? -400);
    if (!(spanX > 0) || !(spanY > 0)) return [];

    const getObs = typeof queryObstaclesFn === 'function' ? queryObstaclesFn : (() => []);
    const baseAnalysis = analyzeNetwork(server, relays, hives, getObs, params);
    const hiveList = Array.isArray(hives) ? hives : [];
    const relayList = Array.isArray(relays) ? relays : [];

    const badHives = hiveList.filter(h => {
      const st = baseAnalysis.nodeStatus.get(h.id);
      return !st || st.status !== 'reliable';
    });
    const targetHives = badHives.length > 0 ? badHives : hiveList;

    const maxHops = Math.max(1, (Number.isFinite(Number(params.maxRetrans)) ? Math.floor(Number(params.maxRetrans)) : 2) + 1);
    const backhaulParents = [{ ...server, role: 'server', hops: 0, reliable: true }];
    for (let i = 0; i < relayList.length; i++) {
      const r = relayList[i];
      const st = baseAnalysis.nodeStatus.get(r.id);
      if (st && st.status !== 'offline' && st.hops <= maxHops - 2) {
        backhaulParents.push({ ...r, role: 'relay', hops: st.hops, reliable: st.status === 'reliable' });
      }
    }
    for (let i = 0; i < hiveList.length; i++) {
      const h = hiveList[i];
      const canRelay = h.canRelay !== undefined ? !!h.canRelay : true;
      if (!canRelay) continue;
      const st = baseAnalysis.nodeStatus.get(h.id);
      if (st && st.status !== 'offline' && st.hops <= maxHops - 2) {
        backhaulParents.push({ ...h, role: 'hive', hops: st.hops, reliable: st.status === 'reliable' });
      }
    }

    const linkParams = { ...params, shadowDb: 0, terrainSamples: 20 };
    const txDefault = Number.isFinite(Number(params.txDbmDefault)) ? Number(params.txDbmDefault) : 14;
    const gridN = 24;
    const scored = [];

    for (let row = 0; row < gridN; row++) {
      const wy = bounds.minY + ((row + 0.5) / gridN) * spanY;
      for (let col = 0; col < gridN; col++) {
        const wx = bounds.minX + ((col + 0.5) / gridN) * spanX;
        const cand = {
          id: '__cand_relay__',
          x: wx,
          y: wy,
          role: 'relay',
          heightM: 5,
          antennaGainDbi: 3,
          txPowerDbm: txDefault
        };

        let bestParent = null;
        let bestBackhaul = null;
        let bestBackhaulReliable = false;
        for (let p = 0; p < backhaulParents.length; p++) {
          const parent = backhaulParents[p];
          if (Math.hypot(wx - parent.x, wy - parent.y) < 1) continue;
          const clearB = evaluateBidirectionalLink(parent, cand, [], linkParams);
          if (!clearB.reachable) continue;
          const obs = getObs(parent.x, parent.y, wx, wy) || [];
          const link = obs.length > 0 ? evaluateBidirectionalLink(parent, cand, obs, linkParams) : clearB;
          if (!link.reachable) continue;
          const candReliable = parent.reliable && link.reliable;
          if (!bestBackhaul ||
              (candReliable && !bestBackhaulReliable) ||
              (candReliable === bestBackhaulReliable && link.marginDb > bestBackhaul.marginDb)) {
            bestBackhaul = link;
            bestParent = parent;
            bestBackhaulReliable = candReliable;
          }
        }

        if (!bestBackhaul) continue;

        let newlyReliableCount = 0;
        let newlyMarginalCount = 0;
        let minMarginDb = Infinity;

        for (let hIdx = 0; hIdx < targetHives.length; hIdx++) {
          const h = targetHives[hIdx];
          if (h.id === bestParent.id) continue;
          const prevSt = baseAnalysis.nodeStatus.get(h.id);
          const clearH = evaluateBidirectionalLink(cand, h, [], linkParams);
          if (!clearH.reachable) continue;
          const obsH = getObs(wx, wy, h.x, h.y) || [];
          const linkH = obsH.length > 0 ? evaluateBidirectionalLink(cand, h, obsH, linkParams) : clearH;
          if (!linkH.reachable) continue;

          const combinedMargin = Math.min(bestBackhaul.marginDb, linkH.marginDb);
          if (combinedMargin < minMarginDb) minMarginDb = combinedMargin;

          if (badHives.length > 0) {
            if (bestBackhaulReliable && linkH.reliable) {
              newlyReliableCount++;
            } else if (!prevSt || prevSt.status === 'offline') {
              newlyMarginalCount++;
            }
          } else if (bestBackhaulReliable && linkH.reliable) {
            newlyReliableCount++;
          }
        }

        if (!Number.isFinite(minMarginDb)) minMarginDb = bestBackhaul.marginDb;
        const groundM = params.terrain ? sampleTerrainElevation(params.terrain, wx, wy) : 0;

        let score;
        if (badHives.length > 0) {
          score = newlyReliableCount * 1000 +
            newlyMarginalCount * 200 +
            (bestBackhaulReliable ? 150 : 0) +
            clamp(minMarginDb, -10, 40) * 4 +
            groundM * 0.15;
        } else {
          score = (bestBackhaulReliable ? 150 : 0) +
            newlyReliableCount * 40 +
            clamp(bestBackhaul.marginDb, -10, 40) * 4 +
            groundM * 0.15;
        }

        scored.push({
          x: wx,
          y: wy,
          groundM,
          backhaulMarginDb: bestBackhaul.marginDb,
          backhaulReliable: bestBackhaulReliable,
          parentId: bestParent.id,
          newlyReliableCount,
          newlyMarginalCount,
          score
        });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const minSpacing = 0.12 * Math.min(spanX, spanY);
    const minSpacingSq = minSpacing * minSpacing;
    const picks = [];

    for (let i = 0; i < scored.length && picks.length < maxResults; i++) {
      const s = scored[i];
      let tooClose = false;
      for (let j = 0; j < picks.length; j++) {
        const dx = s.x - picks[j].x;
        const dy = s.y - picks[j].y;
        if (dx * dx + dy * dy < minSpacingSq) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) picks.push(s);
    }

    return picks;
  }

  // --- GeoJSON & Web Mercator Geodesy Utilities ---
  function llToXY(lat, lon, originLat, originLon, mpp) {
    const R = 6378137;
    const dLat = (lat - originLat) * (Math.PI / 180);
    const dLon = (lon - originLon) * (Math.PI / 180);
    const x = R * dLon * Math.cos(originLat * (Math.PI / 180));
    const y = R * dLat;
    const scale = Math.max(1e-6, Number(mpp) || 1);
    return { x: x / scale, y: -y / scale };
  }

  function xyToLL(x, y, originLat, originLon, mpp) {
    const R = 6378137;
    const scale = Math.max(1e-6, Number(mpp) || 1);
    const cosLat = Math.max(1e-6, Math.cos(originLat * (Math.PI / 180)));
    const lat = originLat - ((y * scale) / R) * (180 / Math.PI);
    const lon = originLon + ((x * scale) / (R * cosLat)) * (180 / Math.PI);
    return { lat, lon };
  }

  function latLonToTile(lat, lon, z) {
    const n = Math.pow(2, z);
    const x = ((lon + 180) / 360) * n;
    const latClamped = clamp(lat, -85.05112878, 85.05112878);
    const latRad = (latClamped * Math.PI) / 180;
    const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
    return { x, y };
  }

  function tileToLatLon(tx, ty, z) {
    const n = Math.pow(2, z);
    const lon = (tx / n) * 360 - 180;
    const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n)));
    const lat = (latRad * 180) / Math.PI;
    return { lat, lon };
  }

  function decodeTerrariumPixel(r, g, b) {
    return (r * 256 + g + b / 256) - 32768;
  }

  function cleanPolygonRing(points, eps = 1e-9) {
    if (!Array.isArray(points) || points.length === 0) return [];
    const eps2 = eps * eps;
    const cleaned = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
      if (cleaned.length > 0) {
        const prev = cleaned[cleaned.length - 1];
        const dx = p.x - prev.x;
        const dy = p.y - prev.y;
        if (dx * dx + dy * dy <= eps2) continue;
      }
      cleaned.push({ x: p.x, y: p.y });
    }
    if (cleaned.length > 1) {
      const first = cleaned[0];
      const last = cleaned[cleaned.length - 1];
      const dx = last.x - first.x;
      const dy = last.y - first.y;
      if (dx * dx + dy * dy <= eps2) {
        cleaned.pop();
      }
    }
    return cleaned;
  }

  function polygonAreaXY(points) {
    if (!points || points.length < 3) return 0;
    let area = 0;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      area += points[j].x * points[i].y - points[i].x * points[j].y;
    }
    return Math.abs(area) * 0.5;
  }

  function pointSegmentDistSqXY(p, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (dx === 0 && dy === 0) {
      const ex = p.x - a.x;
      const ey = p.y - a.y;
      return ex * ex + ey * ey;
    }
    let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = a.x + t * dx - p.x;
    const py = a.y + t * dy - p.y;
    return px * px + py * py;
  }

  function rdpOpenChain(pts, tolSq) {
    const n = pts.length;
    if (n <= 2) return pts.slice();
    const keep = new Uint8Array(n);
    keep[0] = 1;
    keep[n - 1] = 1;
    const stack = [[0, n - 1]];
    while (stack.length > 0) {
      const [a, b] = stack.pop();
      if (b - a <= 1) continue;
      let maxDistSq = 0;
      let idx = -1;
      for (let i = a + 1; i < b; i++) {
        const d2 = pointSegmentDistSqXY(pts[i], pts[a], pts[b]);
        if (d2 > maxDistSq) {
          maxDistSq = d2;
          idx = i;
        }
      }
      if (idx !== -1 && maxDistSq > tolSq) {
        keep[idx] = 1;
        stack.push([a, idx], [idx, b]);
      }
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      if (keep[i]) out.push(pts[i]);
    }
    return out;
  }

  function simplifyPolygonRing(points, tol) {
    const cleaned = cleanPolygonRing(points);
    if (cleaned.length <= 3 || !Number.isFinite(tol) || tol <= 0) {
      return cleaned;
    }

    const p0 = cleaned[0];
    let splitIdx = 1;
    let maxD2 = -1;
    for (let i = 1; i < cleaned.length; i++) {
      const dx = cleaned[i].x - p0.x;
      const dy = cleaned[i].y - p0.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > maxD2) {
        maxD2 = d2;
        splitIdx = i;
      }
    }

    const tolSq = tol * tol;
    const firstHalf = cleaned.slice(0, splitIdx + 1);
    const secondHalf = cleaned.slice(splitIdx).concat([cleaned[0]]);

    const simp1 = rdpOpenChain(firstHalf, tolSq);
    const simp2 = rdpOpenChain(secondHalf, tolSq);

    const combined = simp1.concat(simp2.slice(1, simp2.length - 1));
    return combined.length >= 3 ? combined : cleaned;
  }

  return {
    SPEED_OF_LIGHT,
    EARTH_RADIUS_EFF_M,
    FSPL_CONST_DB,
    NEPER_TO_DB,
    TWO_PI,
    LORA_NOISE_PLUS_IMPL_DB,
    MATERIALS,
    MATERIAL_HEIGHTS_M,
    PROPAGATION_MODELS,
    clamp,
    isNum,
    getMaterialAlpha,
    getMaterialColor,
    getMaterialRgb,
    getMaterialDefaultHeight,
    parseObstacleHeightM,
    getObstacleAlpha,
    mapGeoFeatureToMaterial,
    loraSensitivityDbm,
    fsplDb,
    calcRealisticRangeMeters,
    radioHorizonMeters,
    fresnelRadiusMeters,
    pathLossDb,
    calcLinkRangeMeters,
    gaussianSample,
    loraTimeOnAirMs,
    waveEaseProgress,
    normAngle,
    wrapPi,
    angleFromPoint,
    sectorIndexFromAngle,
    sectorRange,
    getPolygonBounds,
    pointInPolygon,
    obstacleContainsPoint,
    obstacleAngularSpan,
    raySegmentIntersectsBbox,
    rayCircleIntervals,
    rayCirclePathLength,
    rayPolygonPathLength,
    rayObstaclePathLength,
    computeSegmentAttenuation,
    sampleTerrainElevation,
    knifeEdgeLossDb,
    evaluateTerrainFast,
    computeTerrainProfile,
    evaluateLink,
    evaluateBidirectionalLink,
    analyzeNetwork,
    generateSyntheticTerrain,
    suggestRelayPositions,
    llToXY,
    xyToLL,
    latLonToTile,
    tileToLatLon,
    decodeTerrariumPixel,
    cleanPolygonRing,
    polygonAreaXY,
    simplifyPolygonRing
  };
}));
