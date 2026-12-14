// LoRaHiveSim - GeoJSON Import Web Worker (v1.6.0)
// Handles large GeoJSON parsing and world-space metric simplification asynchronously.

try {
  importScripts('physics.js');
} catch (_) {
  // Fallback helpers below are used if physics.js cannot be loaded via importScripts.
}

const P = (typeof self !== 'undefined' && self.LoRaPhysics) ? self.LoRaPhysics : null;

const getMaterialAlphaFn = P ? P.getMaterialAlpha : function (material) {
  const table = {
    field: 0.0005, water: 0.001, sand: 0.002, wood: 0.015,
    forest: 0.025, urban_mix: 0.045, default: 0.10, brick: 0.18,
    concrete: 0.35, rock: 0.60, metal: 0.90
  };
  return table[material] ?? table.default;
};

const parseObstacleHeightMFn = P ? P.parseObstacleHeightM : function (props, material = 'default') {
  const defaults = {
    concrete: 12, brick: 8, urban_mix: 10, metal: 8,
    forest: 16, wood: 12, rock: 10, default: 8,
    field: 0.5, water: 0, sand: 0
  };
  if (props && typeof props === 'object') {
    const hRaw = props.height ?? props['building:height'];
    if (hRaw !== undefined && hRaw !== null && hRaw !== '') {
      const h = Number(String(hRaw).trim().replace(/\s*m$/i, '').replace(',', '.'));
      if (Number.isFinite(h) && h >= 0) return Math.max(0, Math.min(300, h));
    }
    const lvlRaw = props['building:levels'];
    if (lvlRaw !== undefined && lvlRaw !== null && lvlRaw !== '') {
      const lvls = Number(String(lvlRaw).trim().replace(',', '.'));
      if (Number.isFinite(lvls) && lvls > 0) return Math.max(0, Math.min(300, lvls * 3.2));
    }
  }
  return Object.prototype.hasOwnProperty.call(defaults, material) ? defaults[material] : defaults.default;
};

const mapGeoFeatureToMaterialFn = P ? P.mapGeoFeatureToMaterial : function (props) {
  if (!props || typeof props !== 'object') return { material: 'default', k: 0.25 };
  const rules = [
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
  for (const r of rules) {
    const val = props[r.key];
    if (val != null && r.match.test(String(val))) {
      return { material: r.material, k: getMaterialAlphaFn(r.material) };
    }
  }
  return { material: 'default', k: 0.25 };
};

const llToXYFn = P ? P.llToXY : function (lat, lon, originLat, originLon, mpp) {
  const R = 6378137;
  const x = (lon - originLon) * (Math.PI / 180) * R * Math.cos(originLat * (Math.PI / 180));
  const y = (lat - originLat) * (Math.PI / 180) * R;
  return { x: x / mpp, y: -y / mpp };
};

const cleanPolygonRingFn = P ? P.cleanPolygonRing : function (points, eps = 1e-9) {
  if (!Array.isArray(points) || points.length === 0) return [];
  const eps2 = eps * eps;
  const cleaned = [];
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (!pt || !Number.isFinite(pt.x) || !Number.isFinite(pt.y)) continue;
    if (cleaned.length > 0) {
      const prev = cleaned[cleaned.length - 1];
      const dx = pt.x - prev.x;
      const dy = pt.y - prev.y;
      if (dx * dx + dy * dy <= eps2) continue;
    }
    cleaned.push({ x: pt.x, y: pt.y });
  }
  if (cleaned.length > 1) {
    const first = cleaned[0];
    const last = cleaned[cleaned.length - 1];
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    if (dx * dx + dy * dy <= eps2) cleaned.pop();
  }
  return cleaned;
};

const polygonAreaXYFn = P ? P.polygonAreaXY : function (points) {
  if (!points || points.length < 3) return 0;
  let area = 0;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    area += points[j].x * points[i].y - points[i].x * points[j].y;
  }
  return Math.abs(area) * 0.5;
};

const simplifyPolygonRingFn = P ? P.simplifyPolygonRing : function (points) {
  return cleanPolygonRingFn(points);
};

function parseNumeric(val) {
  if (val === undefined || val === null || val === '') return NaN;
  const n = Number(val);
  return Number.isFinite(n) ? n : NaN;
}

self.onmessage = function (e) {
  const { type, payload } = e.data || {};

  if (type === 'parse') {
    try {
      const { text, options = {} } = payload || {};
      const {
        batchSize = 1000,
        simplifyToleranceMeters = 1,
        minAreaM2 = 4,
        originLat,
        originLon,
        metersPerPixel
      } = options;

      if (!Number.isFinite(originLat) || !Number.isFinite(originLon) ||
          !Number.isFinite(metersPerPixel) || metersPerPixel <= 0) {
        throw new Error('Invalid origin coordinates or metersPerPixel');
      }

      const obj = JSON.parse(text);
      if (!obj || obj.type !== 'FeatureCollection' || !Array.isArray(obj.features)) {
        throw new Error('Must be a valid GeoJSON FeatureCollection');
      }

      const features = obj.features;
      let hasPolygons = false;
      for (let i = 0; i < features.length; i++) {
        const gt = features[i] && features[i].geometry && features[i].geometry.type;
        if (gt === 'Polygon' || gt === 'MultiPolygon') {
          hasPolygons = true;
          break;
        }
      }

      self.postMessage({
        type: 'start',
        payload: { total: features.length, hasPolygons }
      });

      const tolPx = Math.max(0, Number(simplifyToleranceMeters) || 0) / metersPerPixel;
      const areaPx2Scale = metersPerPixel * metersPerPixel;
      let processedCount = 0;
      let batch = [];

      for (const f of features) {
        const g = (f && f.geometry) || {};
        const p = (f && f.properties) || {};

        if (g.type === 'Point' && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
          const lon = Number(g.coordinates[0]);
          const lat = Number(g.coordinates[1]);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            const xy = llToXYFn(lat, lon, originLat, originLon, metersPerPixel);
            batch.push({
              type: 'point',
              x: xy.x,
              y: xy.y,
              properties: p
            });
          }
        } else if ((g.type === 'Polygon' || g.type === 'MultiPolygon') && Array.isArray(g.coordinates)) {
          const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;

          for (const polygonCoords of polygons) {
            if (!Array.isArray(polygonCoords) || !Array.isArray(polygonCoords[0])) continue;
            const ring = polygonCoords[0]; // Exterior ring

            const rawPoints = [];
            for (let i = 0; i < ring.length; i++) {
              const coord = ring[i];
              if (!Array.isArray(coord) || coord.length < 2) continue;
              const lon = Number(coord[0]);
              const lat = Number(coord[1]);
              if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
              rawPoints.push(llToXYFn(lat, lon, originLat, originLon, metersPerPixel));
            }

            const cleaned = cleanPolygonRingFn(rawPoints);
            if (cleaned.length < 3) continue;

            const areaM2 = polygonAreaXYFn(cleaned) * areaPx2Scale;
            if (areaM2 < minAreaM2) continue;

            const points = tolPx > 0 ? simplifyPolygonRingFn(cleaned, tolPx) : cleaned;
            if (points.length < 3) continue;

            const parsedK = parseNumeric(p.k);
            const parsedAbs = parseNumeric(p.absorption);
            let material, k;
            if (typeof p.material === 'string' && p.material.trim()) {
              material = p.material.trim();
              if (Number.isFinite(parsedK)) k = Math.max(0, parsedK);
              else if (Number.isFinite(parsedAbs)) k = Math.max(0, parsedAbs);
              else k = getMaterialAlphaFn(material);
            } else {
              const mapped = mapGeoFeatureToMaterialFn(p);
              material = mapped.material;
              if (Number.isFinite(parsedK)) k = Math.max(0, parsedK);
              else if (Number.isFinite(parsedAbs)) k = Math.max(0, parsedAbs);
              else k = mapped.k;
            }

            const heightM = parseObstacleHeightMFn(p, material);

            batch.push({
              type: 'polygon',
              points,
              properties: p,
              material,
              k,
              heightM,
              originalVertices: cleaned.length,
              simplifiedVertices: points.length
            });
          }
        }

        processedCount++;

        if (batch.length >= batchSize) {
          self.postMessage({ type: 'batch', payload: batch });
          batch = [];
        }

        if (processedCount % 5000 === 0) {
          self.postMessage({
            type: 'progress',
            payload: { processed: processedCount, total: features.length }
          });
        }
      }

      if (batch.length > 0) {
        self.postMessage({ type: 'batch', payload: batch });
      }

      self.postMessage({
        type: 'done',
        payload: { count: processedCount, features: features.length }
      });
    } catch (error) {
      self.postMessage({
        type: 'error',
        payload: error.message
      });
    }
  }
};