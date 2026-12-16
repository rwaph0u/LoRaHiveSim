'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const P = require(path.join(ROOT, 'physics.js'));
const MapData = require(path.join(ROOT, 'map-data.js'));
const SpatialIndex = require(path.join(ROOT, 'spatial-index.js'));
const { STRINGS } = require(path.join(ROOT, 'i18n.js'));

function approxEqual(actual, expected, eps = 1e-6, msg = '') {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `${msg} expected ${expected} ± ${eps}, got ${actual}`
  );
}

// Deterministic PRNG for reproducible geometry & BVH stress tests
function makeRng(seed = 1337) {
  let s = seed >>> 0;
  return function rand() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('FSPL and calcRealisticRangeMeters are exact inverses across SF, BW, TX, freq', () => {
  const sfs = [7, 8, 9, 10, 11, 12];
  const bws = [125, 250, 500];
  const txs = [0, 10, 14, 22];
  const freqs = [433, 868, 915];

  for (const sf of sfs) {
    for (const bw of bws) {
      const sens = P.loraSensitivityDbm(sf, bw);
      for (const tx of txs) {
        for (const f of freqs) {
          const rangeM = P.calcRealisticRangeMeters(sf, bw, tx, f);
          assert.ok(Number.isFinite(rangeM) && rangeM >= 1);
          const loss = P.fsplDb(rangeM, f);
          const rx = tx - loss;
          if (rangeM > 1) {
            approxEqual(rx, sens, 1e-9, `SF${sf} BW${bw} TX${tx} f${f}`);
          } else {
            assert.ok(rx >= sens - 1e-9);
          }
        }
      }
    }
  }
});

test('pathLossDb and calcLinkRangeMeters handle Two-Ray Ground, horizon diffraction, and log-distance models', () => {
  // Exact continuity at Two-Ray crossover distance dc = 4 * pi * ht * hr / lambda
  const f = 868;
  const ht = 1.2, hr = 10;
  const lambda = P.SPEED_OF_LIGHT / (f * 1e6);
  const dc = (4 * Math.PI * ht * hr) / lambda;
  const plBefore = P.pathLossDb(dc - 1e-6, f, { model: 'two_ray', ht_m: ht, hr_m: hr });
  const plAt = P.pathLossDb(dc, f, { model: 'two_ray', ht_m: ht, hr_m: hr });
  const plAfter = P.pathLossDb(dc + 1e-6, f, { model: 'two_ray', ht_m: ht, hr_m: hr });
  approxEqual(plBefore, plAt, 1e-4, 'continuity before dc');
  approxEqual(plAfter, plAt, 1e-4, 'continuity after dc');

  // Higher gateway antenna increases Two-Ray range significantly
  const rLow = P.calcLinkRangeMeters({ sf: 7, bw: 125, txDbm: 14, model: 'two_ray', ht_m: 1.2, hr_m: 2, fadeMarginDb: 10 });
  const rHigh = P.calcLinkRangeMeters({ sf: 7, bw: 125, txDbm: 14, model: 'two_ray', ht_m: 1.2, hr_m: 15, fadeMarginDb: 10 });
  assert.ok(rHigh > rLow * 2.2, `expected higher antenna (${rHigh}m) >> low (${rLow}m)`);
  assert.ok(rLow > 500 && rLow < 10000, `realistic rural hive-to-low-gw range (${rLow}m)`);

  // Smooth-Earth horizon diffraction adds extra loss past radioHorizonMeters
  const dHor = P.radioHorizonMeters(ht, hr);
  const plPreHor = P.pathLossDb(dHor, f, { model: 'two_ray', ht_m: ht, hr_m: hr });
  const plPostHor = P.pathLossDb(dHor + 5000, f, { model: 'two_ray', ht_m: ht, hr_m: hr });
  const twoRayOnlyDelta = 40 * Math.log10((dHor + 5000) / dHor);
  assert.ok(plPostHor - plPreHor > twoRayOnlyDelta + 2, 'horizon diffraction adds loss beyond dHorizon');

  // Exact inversion for all propagation models
  for (const model of ['two_ray', 'rural', 'suburban', 'urban', 'fspl']) {
    const r = P.calcLinkRangeMeters({ sf: 9, bw: 125, txDbm: 14, txGainDbi: 2, rxGainDbi: 5, fMHz: 868, model, ht_m: 1.5, hr_m: 10, fadeMarginDb: 10 });
    const loss = P.pathLossDb(r, 868, { model, ht_m: 1.5, hr_m: 10 });
    const expectedMaxPl = 14 + 2 + 5 - P.loraSensitivityDbm(9, 125) - 10;
    approxEqual(loss, expectedMaxPl, 1e-5, `calcLinkRangeMeters inverse for ${model}`);
  }
});

test('loraSensitivityDbm has exact 2.5 dB/SF and 10*log10(2) BW scaling', () => {
  const stepBw = 10 * Math.log10(2);
  for (let sf = 7; sf < 12; sf++) {
    const s1 = P.loraSensitivityDbm(sf, 125);
    const s2 = P.loraSensitivityDbm(sf + 1, 125);
    approxEqual(s1 - s2, 2.5, 1e-12, `SF${sf} -> SF${sf + 1}`);
  }
  for (let sf = 7; sf <= 12; sf++) {
    const s125 = P.loraSensitivityDbm(sf, 125);
    const s250 = P.loraSensitivityDbm(sf, 250);
    const s500 = P.loraSensitivityDbm(sf, 500);
    approxEqual(s250 - s125, stepBw, 1e-12, `BW 125->250 at SF${sf}`);
    approxEqual(s500 - s250, stepBw, 1e-12, `BW 250->500 at SF${sf}`);
  }
});

test('loraTimeOnAirMs matches Semtech AN1200.13 reference values', () => {
  const toaSf7 = P.loraTimeOnAirMs(7, 125, 5, 20, 8, true, true);
  approxEqual(toaSf7, 56.576, 1e-3, 'SF7 20B ToA');

  const toaSf12 = P.loraTimeOnAirMs(12, 125, 5, 20, 8, true, true);
  approxEqual(toaSf12, 1318.912, 1e-3, 'SF12 20B ToA');
});

test('waveEaseProgress satisfies boundaries, strict monotonicity, and C1 continuity', () => {
  assert.equal(P.waveEaseProgress(-0.1), 0);
  assert.equal(P.waveEaseProgress(0), 0);
  assert.equal(P.waveEaseProgress(1), 1);
  assert.equal(P.waveEaseProgress(1.5), 1);

  let prev = -1;
  for (let i = 0; i <= 1000; i++) {
    const p = i / 1000;
    const val = P.waveEaseProgress(p);
    assert.ok(val > prev, `not strictly monotone at p=${p}`);
    prev = val;
  }

  const eps = 1e-6;
  for (const knot of [0.2, 0.6]) {
    const vL = P.waveEaseProgress(knot - eps);
    const vM = P.waveEaseProgress(knot);
    const vR = P.waveEaseProgress(knot + eps);
    approxEqual(vL, vM, 1e-5, `value continuity at ${knot}`);
    approxEqual(vR, vM, 1e-5, `value continuity at ${knot}`);
    const dL = (vM - vL) / eps;
    const dR = (vR - vM) / eps;
    approxEqual(dL, dR, 1e-4, `C1 slope continuity at ${knot}`);
  }
});

test('rayCirclePathLength handles center chord, off-center, tangent, miss, inside, and annulus partition', () => {
  const cx = 100, cy = 50, R = 30;
  approxEqual(P.rayCirclePathLength(0, 50, 1, 0, 0, 200, cx, cy, R), 60, 1e-9, 'center chord');
  approxEqual(P.rayCirclePathLength(0, 68, 1, 0, 0, 200, cx, cy, R), 48, 1e-9, 'off-center chord');
  approxEqual(P.rayCirclePathLength(0, 80, 1, 0, 0, 200, cx, cy, R), 0, 1e-9, 'tangent');
  approxEqual(P.rayCirclePathLength(0, 90, 1, 0, 0, 200, cx, cy, R), 0, 1e-9, 'miss');
  approxEqual(P.rayCirclePathLength(100, 50, 1, 0, 0, 200, cx, cy, R), 30, 1e-9, 'origin inside');
  approxEqual(P.rayCirclePathLength(0, 50, 1, 0, 0, 100, cx, cy, R), 30, 1e-9, 'target inside');
  approxEqual(P.rayCirclePathLength(0, 50, 1, 0, 0, 500, cx, cy, R), 60, 1e-9, 'single step no tunneling');

  const rand = makeRng(42);
  let sum = 0;
  let rPrev = 0;
  while (rPrev < 200) {
    const rNext = Math.min(200, rPrev + 0.5 + rand() * 45);
    sum += P.rayCirclePathLength(0, 62, 1, 0, rPrev, rNext, cx, cy, R);
    rPrev = rNext;
  }
  const direct = P.rayCirclePathLength(0, 62, 1, 0, 0, 200, cx, cy, R);
  approxEqual(sum, direct, 1e-9, 'circle annulus partition additivity');
});

test('rayPolygonPathLength handles square, diamond vertex, graze, concave U-shape, inside, closed ring, and annulus additivity', () => {
  const square = [{ x: 40, y: -10 }, { x: 80, y: -10 }, { x: 80, y: 30 }, { x: 40, y: 30 }];
  approxEqual(P.rayPolygonPathLength(0, 10, 1, 0, 0, 150, square), 40, 1e-9, 'square');

  const diamond = [{ x: 40, y: 0 }, { x: 50, y: 10 }, { x: 60, y: 0 }, { x: 50, y: -10 }];
  approxEqual(P.rayPolygonPathLength(0, 0, 1, 0, 0, 150, diamond), 20, 1e-9, 'diamond through vertices');
  approxEqual(P.rayPolygonPathLength(0, 10, 1, 0, 0, 150, diamond), 0, 1e-9, 'diamond top vertex graze');
  approxEqual(P.rayPolygonPathLength(0, -10, 1, 0, 0, 150, diamond), 0, 1e-9, 'diamond bottom vertex graze');

  const uShape = [
    { x: 20, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 40 },
    { x: 60, y: 40 }, { x: 60, y: 20 }, { x: 40, y: 20 },
    { x: 40, y: 40 }, { x: 20, y: 40 }
  ];
  approxEqual(P.rayPolygonPathLength(0, 30, 1, 0, 0, 150, uShape), 40, 1e-9, 'concave U-shape two arms');
  approxEqual(P.rayPolygonPathLength(30, 30, 1, 0, 0, 150, uShape), 30, 1e-9, 'origin inside U-shape arm');
  approxEqual(P.rayPolygonPathLength(0, 30, 1, 0, 0, 50, uShape), 20, 1e-9, 'target in courtyard');

  const closedSquare = [...square, { ...square[0] }];
  approxEqual(P.rayPolygonPathLength(0, 10, 1, 0, 0, 150, closedSquare), 40, 1e-9, 'closed GeoJSON ring');

  const rand = makeRng(99);
  let sum = 0;
  let rPrev = 0;
  while (rPrev < 120) {
    const rNext = Math.min(120, rPrev + 0.3 + rand() * 19);
    sum += P.rayPolygonPathLength(0, 30, 1, 0, rPrev, rNext, uShape);
    rPrev = rNext;
  }
  approxEqual(sum, 40, 1e-9, 'polygon annulus partition additivity');
});

test('computeSegmentAttenuation satisfies strict TX/RX reciprocity, ITU-R material ordering, and 80 dB cap', () => {
  const obstacles = [
    { id: 1, type: 'circle', x: 150, y: 100, radius: 35, material: 'brick', k: P.getMaterialAlpha('brick') },
    {
      id: 2, type: 'polygon',
      points: [{ x: 220, y: 60 }, { x: 290, y: 60 }, { x: 290, y: 160 }, { x: 260, y: 160 }, { x: 260, y: 100 }, { x: 220, y: 100 }],
      bounds: { minX: 220, minY: 60, maxX: 290, maxY: 160 },
      material: 'concrete',
      k: P.getMaterialAlpha('concrete')
    },
    { id: 3, type: 'circle', x: 280, y: 110, radius: 25, material: 'water', k: P.getMaterialAlpha('water') }
  ];

  const pairs = [
    [{ x: 50, y: 80 }, { x: 350, y: 120 }],
    [{ x: 155, y: 100 }, { x: 280, y: 110 }],
    [{ x: 100, y: 20 }, { x: 320, y: 200 }]
  ];

  for (const [A, B] of pairs) {
    const abCum = P.computeSegmentAttenuation(A.x, A.y, B.x, B.y, obstacles, 2, true, 80);
    const baCum = P.computeSegmentAttenuation(B.x, B.y, A.x, A.y, obstacles, 2, true, 80);
    approxEqual(abCum.totalPathMeters, baCum.totalPathMeters, 1e-9, 'reciprocity path length');
    approxEqual(abCum.lossDb, baCum.lossDb, 1e-9, 'reciprocity cumulative dB');

    const abNon = P.computeSegmentAttenuation(A.x, A.y, B.x, B.y, obstacles, 2, false, 80);
    const baNon = P.computeSegmentAttenuation(B.x, B.y, A.x, A.y, obstacles, 2, false, 80);
    approxEqual(abNon.lossDb, baNon.lossDb, 1e-9, 'reciprocity non-cumulative dB');
    assert.ok(abCum.lossDb >= abNon.lossDb - 1e-12);
  }

  // ITU-R EU868 material differentiation order (water is near-zero open surface!)
  const order = ['field', 'water', 'sand', 'wood', 'forest', 'urban_mix', 'default', 'brick', 'concrete', 'rock', 'metal'];
  let prevLoss = -1;
  for (const mat of order) {
    const ob = [{ id: 10, type: 'circle', x: 50, y: 0, radius: 5, material: mat, k: P.getMaterialAlpha(mat) }];
    const att = P.computeSegmentAttenuation(0, 0, 100, 0, ob, 1, true, 100);
    assert.ok(att.lossDb > prevLoss, `expected ${mat} (${att.lossDb}) > prev (${prevLoss})`);
    prevLoss = att.lossDb;
  }
  assert.ok(P.MATERIALS.water.loss_db < 0.02, 'open water loss near 0 dB/m');
  assert.ok(P.MATERIALS.forest.loss_db < 0.35, 'ITU-R forest loss <= 0.35 dB/m');
  assert.ok(P.MATERIALS.concrete.loss_db > 2.5, 'concrete wall attenuation > 2.5 dB/m');

  const zeroOb = [{ id: 11, type: 'circle', x: 50, y: 0, radius: 20, material: 'metal', k: 0, absorption: 0 }];
  const zeroAtt = P.computeSegmentAttenuation(0, 0, 100, 0, zeroOb, 2, true, 35);
  assert.equal(zeroAtt.lossDb, 0);
  assert.equal(zeroAtt.powerFactor, 1);

  const thickMetal = [{ id: 12, type: 'circle', x: 50, y: 0, radius: 20, material: 'metal', k: 1.2 }];
  const highAtt = P.computeSegmentAttenuation(0, 0, 100, 0, thickMetal, 2, true, 80);
  approxEqual(highAtt.lossDb, 80, 1e-9, '80 dB cap without 60 dB truncation');
});

test('evaluateBidirectionalLink and analyzeNetwork validate relay backhaul, multi-hop routing, and battery hive isolation', () => {
  const rf = {
    metersPerPixel: 10, // 10 m/px so 1000 px = 10 km
    fMHz: 868,
    sf: 7,
    bw: 125,
    model: 'two_ray',
    cumulative: true,
    maxObstacleDb: 35,
    fadeMarginDb: 10,
    txDbmDefault: 14,
    maxRetrans: 2
  };
  const server = { id: 'Central Server', x: 0, y: 0, role: 'server', txPowerDbm: 14, heightM: 10, antennaGainDbi: 5, canRelay: true };

  // Check asymmetrical TX power makes bidirectional bottleneck equal to weaker link
  const weakHive = { id: 'Hive Weak', x: 400, y: 0, role: 'hive', txPowerDbm: 5, heightM: 1.2, antennaGainDbi: 0, canRelay: false };
  const bi = P.evaluateBidirectionalLink(server, weakHive, [], rf);
  assert.ok(bi.ab.marginDb > bi.ba.marginDb + 8, 'uplink weaker than 14 dBm downlink');
  approxEqual(bi.marginDb, bi.ba.marginDb, 1e-9, 'bidirectional margin equals bottleneck');

  // 1) At 10 km (1000 px), direct SF7 Two-Ray link has margin between 0 and 10 dB -> 'marginal'
  const hiveMarginal = { id: 'Hive Marg', x: 1000, y: 0, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0, canRelay: false };
  const netMarg = P.analyzeNetwork(server, [], [hiveMarginal], () => [], rf);
  assert.equal(netMarg.nodeStatus.get('Hive Marg').status, 'marginal');

  // Adding Relay 1 at 7 km (700 px) upgrades Hive Marg from marginal 1-hop to reliable 2-hop!
  const relayBridge = { id: 'Relay 1', x: 700, y: 0, role: 'relay', txPowerDbm: 14, heightM: 5, antennaGainDbi: 3, canRelay: true };
  const netUpgraded = P.analyzeNetwork(server, [relayBridge], [hiveMarginal], () => [], rf);
  assert.equal(netUpgraded.nodeStatus.get('Relay 1').status, 'reliable');
  assert.equal(netUpgraded.nodeStatus.get('Hive Marg').status, 'reliable');
  assert.equal(netUpgraded.nodeStatus.get('Hive Marg').hops, 2);
  assert.deepEqual(netUpgraded.nodeStatus.get('Hive Marg').path, ['Central Server', 'Relay 1', 'Hive Marg']);

  // 2) At 14 km (1400 px), direct SF7 Two-Ray link is strictly 'offline'
  const hiveFar = { id: 'Hive Far', x: 1400, y: 0, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0, canRelay: false };
  const netOffline = P.analyzeNetwork(server, [], [hiveFar], () => [], rf);
  assert.equal(netOffline.nodeStatus.get('Hive Far').status, 'offline');
  assert.equal(netOffline.summary.offlineHives, 1);

  // Disconnected relay at 25 km (2500 px) stays offline and cannot bridge Hive Far
  const relayTooFar = { id: 'Relay Off', x: 2500, y: 0, role: 'relay', txPowerDbm: 14, heightM: 5, antennaGainDbi: 3, canRelay: true };
  const netDeadRelay = P.analyzeNetwork(server, [relayTooFar], [hiveFar], () => [], rf);
  assert.equal(netDeadRelay.nodeStatus.get('Relay Off').status, 'offline');
  assert.equal(netDeadRelay.summary.offlineRelays, 1);
  assert.equal(netDeadRelay.nodeStatus.get('Hive Far').status, 'offline');

  // 3) Battery hive (canRelay: false) does NOT forward around an obstacle, while powered hive (canRelay: true) does
  const batteryHive = { id: 'Hive Bat', x: 150, y: 0, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0, canRelay: false };
  const blockedHive = { id: 'Hive Blocked', x: 150, y: 100, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0, canRelay: false };
  const wallObs = [{ id: 99, type: 'circle', x: 75, y: 50, radius: 30, material: 'metal', k: P.getMaterialAlpha('metal') }];
  const netNoHop = P.analyzeNetwork(server, [], [batteryHive, blockedHive], () => wallObs, rf);
  assert.equal(netNoHop.nodeStatus.get('Hive Bat').status, 'reliable');
  assert.equal(netNoHop.nodeStatus.get('Hive Blocked').status, 'offline');

  const defaultMeshHive = { id: 'Hive DefaultMesh', x: 150, y: 0, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0 };
  const netDefaultMesh = P.analyzeNetwork(server, [], [defaultMeshHive, blockedHive], () => wallObs, rf);
  assert.equal(netDefaultMesh.nodeStatus.get('Hive Blocked').status, 'reliable');
  assert.equal(netDefaultMesh.nodeStatus.get('Hive Blocked').hops, 2);

  batteryHive.canRelay = true;
  const netWithHop = P.analyzeNetwork(server, [], [batteryHive, blockedHive], () => wallObs, rf);
  assert.equal(netWithHop.nodeStatus.get('Hive Blocked').status, 'reliable');
  assert.equal(netWithHop.nodeStatus.get('Hive Blocked').hops, 2);
});

test('gaussianSample produces zero-mean unit-variance distribution', () => {
  const rand = makeRng(777);
  let sum = 0;
  let sumSq = 0;
  const N = 4000;
  for (let i = 0; i < N; i++) {
    const z = P.gaussianSample(rand);
    assert.ok(Number.isFinite(z));
    sum += z;
    sumSq += z * z;
  }
  const mean = sum / N;
  const variance = sumSq / N - mean * mean;
  assert.ok(Math.abs(mean) < 0.08, `gaussian mean ${mean}`);
  assert.ok(Math.abs(variance - 1) < 0.12, `gaussian variance ${variance}`);
});

test('sectorRange handles full span, i0=0/i1=71, and wrap-around across 2pi', () => {
  const N = 72;
  const full = P.sectorRange(0.01, P.TWO_PI - 0.01, N);
  assert.equal(full.length, N, 'nearly full circle covers all 72 sectors');
  assert.equal(full[0], 0);
  assert.equal(full[N - 1], 71);

  const fullExact = P.sectorRange(0, P.TWO_PI, N);
  assert.equal(fullExact.length, N);

  const wrap = P.sectorRange(P.TWO_PI - 0.05, P.TWO_PI + 0.05, N);
  assert.deepEqual(wrap, [71, 0]);

  const single = P.sectorRange(0.01, 0.02, N);
  assert.deepEqual(single, [0]);
});

test('SpatialIndex BVH matches brute-force with zero false negatives across 500 random obstacles', () => {
  const rand = makeRng(2026);
  const idx = new SpatialIndex();
  const obs = [];

  for (let i = 0; i < 500; i++) {
    const x = (rand() - 0.5) * 4000;
    const y = (rand() - 0.5) * 4000;
    let ob;
    if (i % 2 === 0) {
      ob = { id: i, type: 'circle', x, y, radius: 5 + rand() * 80 };
    } else {
      const w = 10 + rand() * 100;
      const h = 10 + rand() * 100;
      const points = [
        { x: x - w / 2, y: y - h / 2 },
        { x: x + w / 2, y: y - h / 2 },
        { x: x + w / 3, y: y + h / 2 },
        { x: x - w / 2, y: y + h / 3 }
      ];
      ob = { id: i, type: 'polygon', points, bounds: P.getPolygonBounds(points) };
    }
    obs.push(ob);
    idx.add(ob);
  }

  for (let q = 0; q < 50; q++) {
    const x0 = (rand() - 0.5) * 3500;
    const y0 = (rand() - 0.5) * 3500;
    const vp = { minX: x0, minY: y0, maxX: x0 + 600, maxY: y0 + 500 };
    const got = new Set(idx.query(vp).map(o => o.id));
    for (const ob of obs) {
      if (idx.intersects(ob.bbox, vp)) {
        assert.ok(got.has(ob.id), `BVH query missed obstacle ${ob.id}`);
      }
    }
  }

  for (let q = 0; q < 50; q++) {
    const cx = (rand() - 0.5) * 2000;
    const cy = (rand() - 0.5) * 2000;
    const rMin = rand() * 800;
    const rMax = rMin + 50 + rand() * 600;
    const got = new Set(idx.queryAnnulus(cx, cy, rMin, rMax).map(o => o.id));

    for (const ob of obs) {
      const span = P.obstacleAngularSpan(ob, cx, cy);
      const testAngle = span.centerAngle;
      const len = P.rayObstaclePathLength(cx, cy, Math.cos(testAngle), Math.sin(testAngle), rMin, rMax, ob);
      if (len > 1e-6) {
        assert.ok(got.has(ob.id), `BVH queryAnnulus missed obstacle ${ob.id}`);
      }
    }
  }

  for (let q = 0; q < 80; q++) {
    const x0 = (rand() - 0.5) * 3000;
    const y0 = (rand() - 0.5) * 3000;
    const x1 = (rand() - 0.5) * 3000;
    const y1 = (rand() - 0.5) * 3000;
    const candidates = idx.querySegment(x0, y0, x1, y1);
    const attBVH = P.computeSegmentAttenuation(x0, y0, x1, y1, candidates, 2, true, 100);
    const attAll = P.computeSegmentAttenuation(x0, y0, x1, y1, obs, 2, true, 100);
    approxEqual(attBVH.totalPathMeters, attAll.totalPathMeters, 1e-9, `segment query ${q}`);
  }

  const target = obs[10];
  if (target.type === 'circle') {
    target.x = 9999;
    target.y = 9999;
  } else {
    for (const pt of target.points) { pt.x += 12000; pt.y += 12000; }
    target.bounds = P.getPolygonBounds(target.points);
  }
  idx.updateBbox(target);
  const movedQuery = idx.query({ minX: target.bbox.minX - 1, minY: target.bbox.minY - 1, maxX: target.bbox.maxX + 1, maxY: target.bbox.maxY + 1 });
  assert.ok(movedQuery.some(o => o.id === target.id), 'updateBbox relocates obstacle in BVH');

  idx.remove(target);
  const afterRemove = idx.query({ minX: target.bbox.minX - 10, minY: target.bbox.minY - 10, maxX: target.bbox.maxX + 10, maxY: target.bbox.maxY + 10 });
  assert.ok(!afterRemove.some(o => o.id === target.id), 'removed obstacle no longer returned');

  idx.clear();
  assert.equal(idx.getAll().length, 0);
  assert.deepEqual(idx.query({ minX: -1e6, minY: -1e6, maxX: 1e6, maxY: 1e6 }), []);
});

test('GeoJSON helpers clean, measure, and simplify closed building rings cleanly', () => {
  const originLat = 48.8566, originLon = 2.3522, mpp = 2;
  const dLat = 10 / 111320;
  const dLon = 10 / (111320 * Math.cos(originLat * Math.PI / 180));
  const coords = [
    [originLon, originLat],
    [originLon + dLon, originLat],
    [originLon + dLon, originLat + dLat],
    [originLon, originLat + dLat],
    [originLon, originLat]
  ];
  const raw = coords.map(([lon, lat]) => P.llToXY(lat, lon, originLat, originLon, mpp));
  const cleaned = P.cleanPolygonRing(raw);
  assert.equal(cleaned.length, 4);
  const areaM2 = P.polygonAreaXY(cleaned) * mpp * mpp;
  approxEqual(areaM2, 100, 1.0, '10x10m house area');

  const dense = [
    { x: 0, y: 0 }, { x: 5, y: 0 }, { x: 10, y: 0 },
    { x: 10, y: 5 }, { x: 10, y: 10 },
    { x: 5, y: 10 }, { x: 0, y: 10 },
    { x: 0, y: 5 }, { x: 0, y: 0 }
  ];
  const simplified = P.simplifyPolygonRing(dense, 0.5);
  assert.equal(simplified.length, 4);
  approxEqual(P.polygonAreaXY(simplified), 100, 1e-9, 'simplified rectangle preserves exact area');
});

test('Geodesy helpers invert llToXY, Web Mercator tiles, and decode Terrarium RGB accurately', () => {
  const originLat = 45.8326, originLon = 6.8652, mpp = 15;
  const samples = [
    { x: 0, y: 0 },
    { x: 250, y: -180 },
    { x: -320, y: 410 }
  ];
  for (const pt of samples) {
    const ll = P.xyToLL(pt.x, pt.y, originLat, originLon, mpp);
    const back = P.llToXY(ll.lat, ll.lon, originLat, originLon, mpp);
    approxEqual(back.x, pt.x, 1e-6, 'xyToLL -> llToXY x');
    approxEqual(back.y, pt.y, 1e-6, 'xyToLL -> llToXY y');
  }

  const t = P.latLonToTile(originLat, originLon, 12);
  const llBack = P.tileToLatLon(t.x, t.y, 12);
  approxEqual(llBack.lat, originLat, 1e-7, 'tileToLatLon lat');
  approxEqual(llBack.lon, originLon, 1e-7, 'tileToLatLon lon');

  approxEqual(P.decodeTerrariumPixel(128, 0, 0), 0, 1e-9, 'sea level 0m');
  approxEqual(P.decodeTerrariumPixel(128, 100, 128), 100.5, 1e-9, '100.5m');
  approxEqual(P.decodeTerrariumPixel(129, 0, 0), 256, 1e-9, '256m');
  approxEqual(P.decodeTerrariumPixel(127, 255, 0), -1, 1e-9, '-1m');
});

test('knifeEdgeLossDb and Deygout terrain diffraction enforce ITU-R P.526 physics, flat-Earth equivalence, and TX/RX reciprocity', () => {
  assert.equal(P.knifeEdgeLossDb(-1.2), 0);
  assert.equal(P.knifeEdgeLossDb(-0.78), 0);
  approxEqual(P.knifeEdgeLossDb(0), 6.0206, 0.05, 'grazing J(0) ~ 6.02 dB');
  assert.ok(P.knifeEdgeLossDb(1) > P.knifeEdgeLossDb(0));
  assert.ok(P.knifeEdgeLossDb(3) > P.knifeEdgeLossDb(1));

  // Constant flat terrain must match flat Two-Ray identically inside and beyond horizon
  const flatTerrain = {
    width: 32,
    height: 32,
    minX: -3000,
    minY: -3000,
    maxX: 3000,
    maxY: 3000,
    minElev: 150,
    maxElev: 150,
    elevations: new Float32Array(32 * 32).fill(150)
  };
  const tx = { id: 'T', x: 0, y: 0, role: 'server', txPowerDbm: 14, heightM: 10, antennaGainDbi: 5 };
  const rxIn = { id: 'R1', x: 300, y: 0, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0 };
  const rxFar = { id: 'R2', x: 2200, y: 0, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0 };
  const rfFlat = { metersPerPixel: 10, fMHz: 868, sf: 7, bw: 125, model: 'two_ray', fadeMarginDb: 10 };

  const noTerrIn = P.evaluateLink(tx, rxIn, [], rfFlat);
  const withTerrIn = P.evaluateLink(tx, rxIn, [], { ...rfFlat, terrain: flatTerrain });
  approxEqual(withTerrIn.terrainLossDb, 0, 1e-9, 'flat terrain 0 dB diffraction inside horizon');
  approxEqual(withTerrIn.marginDb, noTerrIn.marginDb, 1e-9, 'flat terrain matches Two-Ray inside horizon');

  const noTerrFar = P.evaluateLink(tx, rxFar, [], rfFlat);
  const withTerrFar = P.evaluateLink(tx, rxFar, [], { ...rfFlat, terrain: flatTerrain });
  approxEqual(withTerrFar.terrainLossDb, 0, 1e-9, 'flat terrain 0 dB diffraction past horizon');
  approxEqual(withTerrFar.marginDb, noTerrFar.marginDb, 1e-9, 'flat terrain matches Two-Ray past horizon');

  // Ridge preset: central hill blocks direct link; hilltop relay restores reliable 2-hop connectivity
  const ridgeBounds = { minX: -400, minY: -400, maxX: 400, maxY: 400 };
  const ridgeTerrain = P.generateSyntheticTerrain(ridgeBounds, 'ridge', 42);
  const rfRidge = { metersPerPixel: 15, fMHz: 868, sf: 7, bw: 125, model: 'two_ray', fadeMarginDb: 10, txDbmDefault: 14, maxRetrans: 2, terrain: ridgeTerrain };
  const srv = { id: 'Central Server', x: 0, y: 0, role: 'server', txPowerDbm: 14, heightM: 10, antennaGainDbi: 5, canRelay: true };
  const hive = { id: 'Hive 1', x: 260, y: 0, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0, canRelay: false };

  const blockedAB = P.evaluateLink(srv, hive, [], rfRidge);
  const blockedBA = P.evaluateLink(hive, srv, [], rfRidge);
  assert.equal(blockedAB.losClear, false, 'central ridge blocks LOS');
  assert.ok(blockedAB.terrainLossDb > 15, `ridge diffraction > 15 dB, got ${blockedAB.terrainLossDb}`);
  approxEqual(blockedAB.terrainLossDb, blockedBA.terrainLossDb, 1e-6, 'terrain diffraction TX/RX reciprocity');
  approxEqual(blockedAB.pathDb, blockedBA.pathDb, 1e-6, 'terrain pathDb TX/RX reciprocity');

  const netBlocked = P.analyzeNetwork(srv, [], [hive], () => [], rfRidge);
  assert.equal(netBlocked.nodeStatus.get('Hive 1').status, 'offline');

  const crestRelay = { id: 'Relay 1', x: 96, y: 0, role: 'relay', txPowerDbm: 14, heightM: 5, antennaGainDbi: 3, canRelay: true };
  const netRelayed = P.analyzeNetwork(srv, [crestRelay], [hive], () => [], rfRidge);
  assert.equal(netRelayed.nodeStatus.get('Relay 1').status, 'reliable');
  assert.equal(netRelayed.nodeStatus.get('Hive 1').status, 'reliable');
  assert.equal(netRelayed.nodeStatus.get('Hive 1').hops, 2);
});

test('2.5D obstacle heights allow elevated links to shoot cleanly over buildings while attenuating ground links', () => {
  const flatTerrain = {
    width: 16, height: 16,
    minX: -200, minY: -200, maxX: 200, maxY: 200,
    minElev: 100, maxElev: 100,
    elevations: new Float32Array(16 * 16).fill(100)
  };
  const building = [{ id: 1, type: 'circle', x: 50, y: 0, radius: 10, heightM: 8, material: 'brick', k: P.getMaterialAlpha('brick') }];
  const rf = { metersPerPixel: 10, fMHz: 868, sf: 7, bw: 125, model: 'two_ray', cumulative: true, maxObstacleDb: 50, terrain: flatTerrain, use3dObstacles: true };

  const lowA = { id: 'A', x: 0, y: 0, role: 'hive', heightM: 1.2, antennaGainDbi: 0, txPowerDbm: 14 };
  const lowB = { id: 'B', x: 100, y: 0, role: 'hive', heightM: 1.2, antennaGainDbi: 0, txPowerDbm: 14 };
  const lowLink = P.evaluateLink(lowA, lowB, building, rf);
  assert.ok(lowLink.obstacleLossDb > 15, `ground link cut through 8m brick house (${lowLink.obstacleLossDb} dB)`);

  const highA = { ...lowA, heightM: 25 };
  const highB = { ...lowB, heightM: 25 };
  const highLink = P.evaluateLink(highA, highB, building, rf);
  approxEqual(highLink.obstacleLossDb, 0, 1e-9, '25m rooftop link shoots cleanly above 8m house');
});

test('suggestRelayPositions finds optimal hilltop spot connecting an offline hive behind a ridge', () => {
  const bounds = { minX: -400, minY: -400, maxX: 400, maxY: 400 };
  const ridgeTerrain = P.generateSyntheticTerrain(bounds, 'ridge', 42);
  const rf = { metersPerPixel: 15, fMHz: 868, sf: 7, bw: 125, model: 'two_ray', fadeMarginDb: 10, txDbmDefault: 14, maxRetrans: 2, terrain: ridgeTerrain };
  const srv = { id: 'Central Server', x: 0, y: 0, role: 'server', txPowerDbm: 14, heightM: 10, antennaGainDbi: 5, canRelay: true };
  const hive = { id: 'Hive 1', x: 260, y: 0, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0, canRelay: false };

  const picks = P.suggestRelayPositions(srv, [], [hive], () => [], bounds, rf, 3);
  assert.ok(picks.length >= 1, 'at least one suggested relay position found');
  assert.ok(picks[0].newlyReliableCount >= 1, 'top relay pick rescues offline hive');
  assert.ok(picks[0].groundM > 200, `suggested relay sits on elevated ridge (${picks[0].groundM}m)`);

  const pickedRelay = { id: 'Relay 1', x: picks[0].x, y: picks[0].y, role: 'relay', txPowerDbm: 14, heightM: 5, antennaGainDbi: 3, canRelay: true };
  const net = P.analyzeNetwork(srv, [pickedRelay], [hive], () => [], rf);
  assert.equal(net.nodeStatus.get('Hive 1').status, 'reliable');
});

test('suggestRelayPositions chains off a relaying hive to rescue a 3-hop distant hive', () => {
  const bounds = { minX: 300, minY: 360, maxX: 850, maxY: 460 };
  const flatTerrain = {
    width: 16, height: 16,
    minX: -100, minY: -100, maxX: 1200, maxY: 600,
    minElev: 100, maxElev: 100,
    elevations: new Float32Array(16 * 16).fill(100)
  };
  const rf = { metersPerPixel: 5, fMHz: 868, sf: 7, bw: 125, model: 'two_ray', cumulative: true, maxObstacleDb: 80, fadeMarginDb: 10, txDbmDefault: 14, maxRetrans: 2, terrain: flatTerrain };
  const srv = { id: 'Central Server', x: 0, y: 0, role: 'server', txPowerDbm: 14, heightM: 10, antennaGainDbi: 5, canRelay: true };
  // Large metal barrier blocks direct paths from Server into the eastern valley; Server -> Hive 1 (south) clears it
  const wallObs = [{ id: 1, type: 'circle', x: 250, y: 120, radius: 210, material: 'metal', k: P.getMaterialAlpha('metal') }];
  const hiveRelay = { id: 'Hive 1', x: 0, y: 400, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0, canRelay: true };
  const hiveFar = { id: 'Hive 2', x: 1050, y: 400, role: 'hive', txPowerDbm: 14, heightM: 1.2, antennaGainDbi: 0 };

  const pre = P.analyzeNetwork(srv, [], [hiveRelay, hiveFar], () => wallObs, rf);
  assert.equal(pre.nodeStatus.get('Hive 1').status, 'reliable');
  assert.equal(pre.nodeStatus.get('Hive 2').status, 'offline');

  const picks = P.suggestRelayPositions(srv, [], [hiveRelay, hiveFar], () => wallObs, bounds, rf, 3);
  assert.ok(picks.length >= 1, 'suggested relay spot found');
  assert.equal(picks[0].parentId, 'Hive 1', 'top relay chains off relaying Hive 1');
  assert.ok(picks[0].newlyReliableCount >= 1, 'top spot rescues distant hive');

  const relay = { id: 'Relay 1', x: picks[0].x, y: picks[0].y, role: 'relay', txPowerDbm: 14, heightM: 5, antennaGainDbi: 3, canRelay: true };
  const post = P.analyzeNetwork(srv, [relay], [hiveRelay, hiveFar], () => wallObs, rf);
  assert.equal(post.nodeStatus.get('Hive 2').status, 'reliable');
  assert.equal(post.nodeStatus.get('Hive 2').hops, 3);
  assert.deepEqual(post.nodeStatus.get('Hive 2').path, ['Central Server', 'Hive 1', 'Relay 1', 'Hive 2']);
});

test('map-data overpassToGeoJSON and parseEsriAsciiGrid parse OSM features and DEM grids cleanly', () => {
  const overpassSample = {
    elements: [
      { type: 'node', id: 1, lat: 45.8300, lon: 6.8600 },
      { type: 'node', id: 2, lat: 45.8300, lon: 6.8603 },
      { type: 'node', id: 3, lat: 45.8303, lon: 6.8603 },
      { type: 'node', id: 4, lat: 45.8303, lon: 6.8600 },
      { type: 'way', id: 10, nodes: [1, 2, 3, 4, 1], tags: { building: 'yes', 'building:levels': '3' } },
      { type: 'node', id: 11, lat: 45.8310, lon: 6.8610 },
      { type: 'node', id: 12, lat: 45.8310, lon: 6.8620 },
      { type: 'node', id: 13, lat: 45.8320, lon: 6.8620 },
      { type: 'node', id: 14, lat: 45.8320, lon: 6.8610 },
      { type: 'way', id: 21, nodes: [11, 12, 13] },
      { type: 'way', id: 22, nodes: [13, 14, 11] },
      { type: 'relation', id: 30, tags: { type: 'multipolygon', landuse: 'forest' }, members: [
        { type: 'way', ref: 21, role: 'outer' },
        { type: 'way', ref: 22, role: 'outer' }
      ]}
    ]
  };
  const fc = MapData.overpassToGeoJSON(overpassSample);
  assert.equal(fc.type, 'FeatureCollection');
  assert.equal(fc.features.length, 2, 'building way + multipolygon forest assembled');
  const bldg = fc.features.find(f => f.properties.building === 'yes');
  const forest = fc.features.find(f => f.properties.landuse === 'forest');
  assert.ok(bldg && forest);
  approxEqual(P.parseObstacleHeightM(bldg.properties, 'brick'), 9.6, 1e-6, '3-level building height 9.6m');
  assert.equal(P.parseObstacleHeightM(forest.properties, 'forest'), 16, 'forest default 16m height');

  const ascText = [
    'ncols 4',
    'nrows 4',
    'xllcorner 0',
    'yllcorner 0',
    'cellsize 25',
    'NODATA_value -9999',
    '100 110 120 130',
    '100 150 -9999 130',
    '100 140 160 130',
    '90  100 110 120'
  ].join('\n');
  const dem = MapData.parseEsriAsciiGrid(ascText, 45.8326, 6.8652, 5);
  assert.equal(dem.width, 4);
  assert.equal(dem.height, 4);
  assert.equal(dem.minElev, 90);
  assert.equal(dem.maxElev, 160);
  assert.ok(dem.elevations[1 * 4 + 2] > 90 && dem.elevations[1 * 4 + 2] < 160, 'NODATA replaced cleanly');

  const p1 = MapData.parseLatLonString('(45.62793897873901, 3.6522603857451803)');
  assert.ok(p1);
  approxEqual(p1.lat, 45.62793897873901, 1e-12, 'parenthesized lat');
  approxEqual(p1.lon, 3.6522603857451803, 1e-12, 'parenthesized lon');

  const p2 = MapData.parseLatLonString('45.6279, 3.6522');
  approxEqual(p2.lat, 45.6279, 1e-9);
  approxEqual(p2.lon, 3.6522, 1e-9);

  const p3 = MapData.parseLatLonString('45,6279 ; 3,6522');
  approxEqual(p3.lat, 45.6279, 1e-9);
  approxEqual(p3.lon, 3.6522, 1e-9);

  const p4 = MapData.parseLatLonString('45.6279° N, 3.6522° W');
  approxEqual(p4.lat, 45.6279, 1e-9);
  approxEqual(p4.lon, -3.6522, 1e-9);

  const p5 = MapData.parseLatLonString('[12.34°S 56.78°E]');
  approxEqual(p5.lat, -12.34, 1e-9);
  approxEqual(p5.lon, 56.78, 1e-9);

  assert.equal(MapData.parseLatLonString('Ambert, France'), null);
  assert.equal(MapData.parseLatLonString('95.0, 3.6'), null);
  assert.equal(MapData.parseLatLonString('45.6'), null);

  assert.equal(MapData.apiUrl('api/health'), 'api/health', 'apiUrl avoids root-absolute slash');
  assert.equal(MapData.apiUrl('/api/elev/grid'), 'api/elev/grid', 'apiUrl strips leading slashes');
  assert.deepEqual(
    MapData.getCandidateApiBases(),
    ['/api/', 'api/', 'http://localhost:8080/api/'],
    'getCandidateApiBases provides sandbox-safe API candidates outside HTTP pages'
  );

  assert.equal(MapData.BASEMAP_LAYERS.ign_ortho.maxZoom, 19);
  assert.equal(MapData.BASEMAP_LAYERS.ign_plan.maxZoom, 19);
  assert.equal(MapData.BASEMAP_LAYERS.osm.maxZoom, 19);
  assert.equal(MapData.BASEMAP_LAYERS.opentopomap.maxZoom, 16);
  const tc = new MapData.TileCache(32);
  tc.map.set('ign_ortho/19/100/200', { status: 'ready', img: { mock: true } });
  tc.map.set('ign_ortho/19/100/201', { status: 'loading', img: null });
  assert.deepEqual(tc.peekTile('ign_ortho', 19, 100, 200), { mock: true });
  assert.equal(tc.peekTile('ign_ortho', 19, 100, 201), null);
  assert.equal(tc.peekTile('ign_ortho', 19, 100, -1), null);

  const xmlErr = '<?xml version="1.0" encoding="UTF-8"?><html><body><p><strong style="color:#FF0000">Error</strong>: runtime error: open64: 2 No such file or directory /opt/osm/db//osm3s_osm_base</p></body></html>';
  assert.throws(
    () => MapData.parseOverpassResponseText(xmlErr, 'text/html'),
    (err) => /runtime error/i.test(err.message) && !/Unexpected token/i.test(err.message),
    'parseOverpassResponseText extracts readable error from Overpass XML/HTML error responses'
  );
  assert.throws(
    () => MapData.parseOverpassResponseText(JSON.stringify({ elements: [], remark: 'runtime error: Query timed out' }), 'application/json'),
    /runtime error/i
  );
  const validOv = MapData.parseOverpassResponseText(
    JSON.stringify({ elements: [{ type: 'node', id: 1, lat: 45, lon: 3 }] }),
    'application/json'
  );
  assert.equal(validOv.elements.length, 1);
});

test('Static integrity: HTML IDs, data-i18n keys, and UTF-8 cleanliness', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
  const i18nJs = fs.readFileSync(path.join(ROOT, 'i18n.js'), 'utf8');
  const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const physicsJs = fs.readFileSync(path.join(ROOT, 'physics.js'), 'utf8');
  const mapDataJs = fs.readFileSync(path.join(ROOT, 'map-data.js'), 'utf8');
  const workerJs = fs.readFileSync(path.join(ROOT, 'geo-import-worker.js'), 'utf8');
  const spatialJs = fs.readFileSync(path.join(ROOT, 'spatial-index.js'), 'utf8');

  for (const [name, content] of [
    ['index.html', html], ['app.js', appJs], ['i18n.js', i18nJs],
    ['README.md', readme], ['physics.js', physicsJs], ['map-data.js', mapDataJs],
    ['geo-import-worker.js', workerJs], ['spatial-index.js', spatialJs]
  ]) {
    assert.ok(!content.includes('\uFFFD'), `${name} contains U+FFFD replacement character`);
  }

  const idMatches = [...appJs.matchAll(/document\.getElementById\(["']([^"']+)["']\)/g)].map(m => m[1]);
  assert.ok(idMatches.length > 40);
  for (const id of new Set(idMatches)) {
    assert.ok(html.includes(`id="${id}"`) || html.includes(`id='${id}'`), `Missing element id="${id}" in index.html`);
  }

  const i18nMatches = [...html.matchAll(/data-i18n=["']([^"']+)["']/g)].map(m => m[1]);
  assert.ok(i18nMatches.length > 40);
  for (const key of new Set(i18nMatches)) {
    assert.ok(typeof STRINGS.en[key] === 'string' && STRINGS.en[key].length > 0, `Missing STRINGS.en.${key}`);
    assert.ok(typeof STRINGS.fr[key] === 'string' && STRINGS.fr[key].length > 0, `Missing STRINGS.fr.${key}`);
  }
});

test('evaluateLink: unmapped clutter loss reduces margin by dB/km * distance', () => {
  const tx = { x: 0, y: 0, role: 'server' };
  const rx = { x: 1000, y: 0, role: 'hive' };
  const base = { metersPerPixel: 5, fMHz: 868, sf: 7, bw: 125, model: 'two_ray' };
  const a = P.evaluateLink(tx, rx, [], base);
  const b = P.evaluateLink(tx, rx, [], { ...base, clutterDbPerKm: 4 });
  assert.ok(Math.abs((a.marginDb - b.marginDb) - 20) < 1e-6);
});

test('MapData Overpass query sizing & OOM remark handling', () => {
  const q20 = MapData.buildOverpassQuery(45.6279, 3.6522, 20, { includeBuildings: true });
  assert.equal(q20.ovMaxSize, 134217728);
  assert.equal(q20.ovTimeout, 60);
  assert.equal(q20.buildingsCappedRadiusKm, 5);
  assert.notEqual(q20.bldgBbox, q20.bbox);
  assert.ok(q20.query.includes('[timeout:60][maxsize:134217728]'));
  assert.ok(q20.query.includes(`way["building"](${q20.bldgBbox});`));
  assert.ok(q20.query.includes(`way["landuse"~"forest|wood|residential|industrial|commercial"](${q20.bbox});`));

  const q5 = MapData.buildOverpassQuery(45.6279, 3.6522, 5, { includeBuildings: true });
  assert.equal(q5.ovMaxSize, 67108864);
  assert.equal(q5.buildingsCappedRadiusKm, null);
  assert.equal(q5.bldgBbox, q5.bbox);

  assert.throws(
    () => MapData.parseOverpassResponseText(
      JSON.stringify({
        elements: [{ type: 'node', id: 1, lat: 45, lon: 3 }],
        remark: 'runtime error: Query ran out of memory in "query" at line 3.'
      }),
      'application/json'
    ),
    /out of memory/i
  );
});

