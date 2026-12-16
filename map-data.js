// LoRaHiveSim — Open-Source Maps, Terrarium/ASCII DEM, Hillshade & Overpass OSM Loader (v1.7.9)
// UMD module usable in browser main thread and Node.js.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./physics.js'));
  } else {
    root.LoRaMapData = factory(root.LoRaPhysics);
  }
}(typeof self !== 'undefined' ? self : this, function (Physics) {
  'use strict';

  const {
    clamp,
    llToXY,
    xyToLL,
    latLonToTile,
    tileToLatLon,
    decodeTerrariumPixel,
    parseObstacleHeightM
  } = Physics;

  const BASEMAP_LAYERS = {
    none: {
      id: 'none',
      name: 'None',
      maxZoom: 19,
      url: null,
      attribution: ''
    },
    opentopomap: {
      id: 'opentopomap',
      name: 'OpenTopoMap',
      maxZoom: 16,
      url: (z, x, y) => `https://a.tile.opentopomap.org/${z}/${x}/${y}.png`,
      attribution: '© OpenStreetMap · OpenTopoMap (CC-BY-SA)'
    },
    osm: {
      id: 'osm',
      name: 'OpenStreetMap',
      maxZoom: 19,
      url: (z, x, y) => `https://tile.openstreetmap.org/${z}/${x}/${y}.png`,
      attribution: '© OpenStreetMap contributors'
    },
    ign_plan: {
      id: 'ign_plan',
      name: 'IGN Plan V2 (FR)',
      maxZoom: 19,
      url: (z, x, y) =>
        `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`,
      attribution: '© IGN Géoplateforme (Licence Ouverte 2.0)'
    },
    ign_ortho: {
      id: 'ign_ortho',
      name: 'IGN Satellite (FR)',
      maxZoom: 19,
      url: (z, x, y) =>
        `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg&TILEMATRIXSET=PM&TILEMATRIX=${z}&TILEROW=${y}&TILECOL=${x}`,
      attribution: '© IGN Géoplateforme Ortho (Licence Ouverte 2.0)'
    }
  };

  const SCRIPT_BASE_URL = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src)
    ? new URL('./', document.currentScript.src).href
    : null;

  function apiUrl(relPath) {
    const clean = String(relPath || '').replace(/^\/+/, '');
    try {
      const base = SCRIPT_BASE_URL
        || (typeof document !== 'undefined' && document.baseURI)
        || (typeof window !== 'undefined' && window.location && window.location.href);
      if (base) return new URL(clean, base).href;
    } catch (_) {
      // Fallback to relative path in non-DOM/Node environments
    }
    return clean;
  }

  function hasHttpBaseUrl() {
    const base = SCRIPT_BASE_URL
      || (typeof document !== 'undefined' && document.baseURI)
      || (typeof window !== 'undefined' && window.location && window.location.href)
      || '';
    return /^https?:/i.test(base);
  }

  function isFileProtocol() {
    return typeof window !== 'undefined' && window.location && window.location.protocol === 'file:';
  }

  function getCandidateApiBases() {
    if (hasHttpBaseUrl()) {
      let primary = apiUrl('api/');
      if (!primary.endsWith('/')) primary += '/';
      try {
        const u = new URL(primary);
        if (u.pathname === '/api/') return [primary];
      } catch (_) {}
      return [primary, '/api/'];
    }
    return ['/api/', 'api/', 'http://localhost:8080/api/'];
  }

  async function decodeBlobToDrawable(blob, timeoutMs = 12000) {
    if (typeof createImageBitmap === 'function') {
      return createImageBitmap(blob);
    }
    if (typeof FileReader === 'function' && typeof Image !== 'undefined') {
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('FileReader decode failed'));
        reader.readAsDataURL(blob);
      });
      return new Promise((resolve, reject) => {
        const img = new Image();
        const timer = setTimeout(() => reject(new Error('DataURL image decode timeout')), timeoutMs);
        img.onload = () => { clearTimeout(timer); resolve(img); };
        img.onerror = () => { clearTimeout(timer); reject(new Error('DataURL image decode failed')); };
        img.src = dataUrl;
      });
    }
    throw new Error('No image decoder available');
  }

  let jsonpSeq = 0;

  function loadJsonp(relPath, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      if (typeof document === 'undefined' || typeof window === 'undefined') {
        reject(new Error('JSONP unavailable outside browser DOM'));
        return;
      }
      const cbName = `__loraCb_${++jsonpSeq}_${Math.floor(Math.random() * 1e6)}`;
      const sep = String(relPath).includes('?') ? '&' : '?';
      const src = apiUrl(`${relPath}${sep}cb=${encodeURIComponent(cbName)}`);
      const script = document.createElement('script');
      script.async = true;

      let settled = false;
      const cleanup = () => {
        try {
          delete window[cbName];
        } catch (_) {
          window[cbName] = undefined;
        }
        if (script.parentNode) script.parentNode.removeChild(script);
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new Error('JSONP timeout'));
      }, timeoutMs);

      window[cbName] = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        resolve(payload);
      };

      script.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        reject(new Error('JSONP script load error'));
      };

      script.src = src;
      (document.head || document.documentElement).appendChild(script);
    });
  }

  let localProxyAvailable = null; // null = not probed yet, boolean once probed
  let localProxyMode = 'api'; // 'api' (/api/*) or 'root' (health.js / elev-grid.js / geocode.js / tile-proxy.png)
  let resolvedApiBase = null;
  let proxyProbePromise = null;

  async function detectLocalProxy(forceRefresh = false) {
    if (!forceRefresh) {
      if (localProxyAvailable === true) return true;
      if (proxyProbePromise) return proxyProbePromise;
    }
    if (typeof fetch !== 'function' || isFileProtocol()) {
      localProxyAvailable = false;
      return false;
    }
    proxyProbePromise = (async () => {
      const bases = getCandidateApiBases();
      for (let i = 0; i < bases.length; i++) {
        const base = bases[i];
        try {
          const res = await fetchWithTimeout(`${base}health`, { cache: 'no-store' }, 4000);
          if (res.ok) {
            const data = await res.json();
            if (data && data.ok && data.proxy === true) {
              resolvedApiBase = base;
              localProxyAvailable = true;
              localProxyMode = 'api';
              return true;
            }
          }
        } catch (_) {
          // Try next candidate base
        }
      }

      if (hasHttpBaseUrl()) {
        try {
          const jData = await loadJsonp('health.js', 5000);
          if (jData && jData.ok && jData.proxy === true) {
            localProxyAvailable = true;
            localProxyMode = 'root';
            return true;
          }
        } catch (_) {
          // JSONP health unavailable
        }
      }

      localProxyAvailable = false;
      return false;
    })();
    try {
      return await proxyProbePromise;
    } finally {
      proxyProbePromise = null;
    }
  }

  if (typeof window !== 'undefined' && typeof fetch === 'function' && !isFileProtocol()) {
    detectLocalProxy().catch(() => {});
  }

  class TileCache {
    constructor(maxEntries = 320, onTileLoaded = null) {
      this.maxEntries = Math.max(32, maxEntries | 0);
      this.onTileLoaded = typeof onTileLoaded === 'function' ? onTileLoaded : null;
      this.map = new Map();
      this._rafScheduled = false;
      this._waitingForProxy = false;
      this._apiTileSucceeded = false;
    }

    _notify() {
      if (!this.onTileLoaded) return;
      if (typeof requestAnimationFrame === 'function') {
        if (!this._rafScheduled) {
          this._rafScheduled = true;
          requestAnimationFrame(() => {
            this._rafScheduled = false;
            this.onTileLoaded();
          });
        }
      } else {
        this.onTileLoaded();
      }
    }

    _disposeEntry(entry) {
      if (entry && entry.img && typeof entry.img.close === 'function') {
        try {
          entry.img.close();
        } catch (_) {}
      }
    }

    _evictIfNeeded() {
      while (this.map.size > this.maxEntries) {
        const oldestKey = this.map.keys().next().value;
        if (oldestKey === undefined) break;
        const oldEntry = this.map.get(oldestKey);
        this._disposeEntry(oldEntry);
        this.map.delete(oldestKey);
      }
    }

    peekTile(layerId, z, tx, ty) {
      const n = Math.pow(2, z);
      if (ty < 0 || ty >= n) return null;
      const wx = ((tx % n) + n) % n;
      const key = `${layerId}/${z}/${wx}/${ty}`;
      const existing = this.map.get(key);
      return existing && existing.status === 'ready' ? existing.img : null;
    }

    getTile(layerId, z, tx, ty) {
      const layer = BASEMAP_LAYERS[layerId];
      if (!layer || !layer.url) return null;
      const n = Math.pow(2, z);
      if (ty < 0 || ty >= n) return null;
      const wx = ((tx % n) + n) % n;

      if (localProxyAvailable === null && proxyProbePromise) {
        if (!this._waitingForProxy) {
          this._waitingForProxy = true;
          proxyProbePromise.then(() => {
            this._waitingForProxy = false;
            this._notify();
          });
        }
        return null;
      }

      const key = `${layerId}/${z}/${wx}/${ty}`;
      const existing = this.map.get(key);
      if (existing) {
        if (existing.status === 'error' && existing.errorAt && (Date.now() - existing.errorAt) > 8000) {
          this.map.delete(key);
        } else {
          // Touch for LRU ordering
          this.map.delete(key);
          this.map.set(key, existing);
          return existing.status === 'ready' ? existing.img : null;
        }
      }

      const entry = { status: 'loading', img: null };
      this.map.set(key, entry);
      this._evictIfNeeded();

      const apiBase = resolvedApiBase || apiUrl('api/');
      const apiTileUrl = `${apiBase}tiles/${encodeURIComponent(layerId)}/${z}/${wx}/${ty}`;

      // In sandbox previews (about:srcdoc / blob:), <img> relative URLs don't resolve against the preview host,
      // while fetch() + createImageBitmap succeeds cleanly through the preview bridge.
      if (localProxyAvailable === true && !hasHttpBaseUrl() && typeof fetch === 'function') {
        (async () => {
          try {
            const res = await fetchWithTimeout(apiTileUrl, {}, 10000);
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            const blob = await res.blob();
            const drawable = await decodeBlobToDrawable(blob, 10000);
            if (this.map.get(key) !== entry) {
              if (drawable && typeof drawable.close === 'function') drawable.close();
              return;
            }
            entry.img = drawable;
            entry.status = 'ready';
            this._apiTileSucceeded = true;
            this._notify();
          } catch (_) {
            entry.status = 'error';
            entry.errorAt = Date.now();
            entry.img = null;
          }
        })();
        return null;
      }

      if (typeof Image === 'undefined') return null;
      const rootTileUrl = apiUrl(`tile-proxy.png?layer=${encodeURIComponent(layerId)}&z=${z}&x=${wx}&y=${ty}`);
      const url = localProxyAvailable === true
        ? (localProxyMode === 'root' ? rootTileUrl : apiTileUrl)
        : layer.url(z, wx, ty);

      const img = new Image();
      let triedRootFallback = false;
      img.onload = () => {
        if (triedRootFallback) {
          localProxyMode = 'root';
        } else if (url === apiTileUrl) {
          this._apiTileSucceeded = true;
        }
        entry.status = 'ready';
        entry.img = img;
        this._notify();
      };
      img.onerror = () => {
        if (!triedRootFallback && !this._apiTileSucceeded && localProxyAvailable === true && url === apiTileUrl && hasHttpBaseUrl()) {
          triedRootFallback = true;
          img.src = rootTileUrl;
          return;
        }
        entry.status = 'error';
        entry.errorAt = Date.now();
        entry.img = null;
      };
      img.src = url;
      return null;
    }

    clear() {
      for (const entry of this.map.values()) {
        this._disposeEntry(entry);
      }
      this.map.clear();
    }
  }

  async function fetchWithTimeout(url, options = {}, timeoutMs = 8000) {
    if (typeof fetch !== 'function') {
      throw new Error('Fetch API unavailable in this environment');
    }
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    let timedOut = false;
    const timer = ctrl ? setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs) : null;
    try {
      return await fetch(url, { ...options, signal: ctrl ? ctrl.signal : undefined });
    } catch (err) {
      if (timedOut) {
        throw new Error(`Timeout after ${Math.round(timeoutMs / 1000)}s`);
      }
      throw err;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  function parseCoordComponent(raw, expectedAxes) {
    let s = String(raw || '').trim();
    if (!s) return null;
    s = s.replace(/°/g, '').trim();

    let hemi = null;
    const lead = /^([NSEW])\s*([+-]?\d+(?:[.,]\d+)?)$/i.exec(s);
    const trail = /^([+-]?\d+(?:[.,]\d+)?)\s*([NSEW])$/i.exec(s);
    let numStr;
    if (lead) {
      hemi = lead[1].toUpperCase();
      numStr = lead[2];
    } else if (trail) {
      numStr = trail[1];
      hemi = trail[2].toUpperCase();
    } else if (/^[+-]?\d+(?:[.,]\d+)?$/.test(s)) {
      numStr = s;
    } else {
      return null;
    }

    if (hemi && expectedAxes && !expectedAxes.includes(hemi)) {
      return null;
    }

    let val = Number(numStr.replace(',', '.'));
    if (!Number.isFinite(val)) return null;
    if (hemi === 'S' || hemi === 'W') {
      val = -Math.abs(val);
    } else if (hemi === 'N' || hemi === 'E') {
      val = Math.abs(val);
    }
    return val;
  }

  function parseLatLonString(query) {
    let s = String(query || '').trim();
    if (!s) return null;
    if ((s.startsWith('(') && s.endsWith(')')) || (s.startsWith('[') && s.endsWith(']'))) {
      s = s.slice(1, -1).trim();
    }
    if (!s) return null;

    // Normalize whitespace around degree signs and hemisphere letters
    s = s
      .replace(/\s*°\s*/g, '°')
      .replace(/(\d|°)\s+([NSEW])(?=$|[\s,;])/gi, '$1$2')
      .replace(/(^|[\s,;])([NSEW])\s+([+-]?\d)/gi, '$1$2$3');

    let parts = null;
    if (s.includes(';')) {
      const sp = s.split(';').map(p => p.trim()).filter(Boolean);
      if (sp.length === 2) parts = sp;
    } else {
      const commaParts = s.split(',').map(p => p.trim()).filter(Boolean);
      if (
        commaParts.length === 2 &&
        !/\s/.test(commaParts[0]) &&
        !/\s/.test(commaParts[1]) &&
        (/[.°NSEW]/i.test(s) || /,\s+/.test(s))
      ) {
        parts = commaParts;
      }
      if (!parts) {
        const wsParts = s.split(/\s+/).map(p => p.trim()).filter(Boolean);
        if (wsParts.length === 2) parts = wsParts;
      }
    }

    if (!parts || parts.length !== 2) return null;

    const lat = parseCoordComponent(parts[0], 'NS');
    const lon = parseCoordComponent(parts[1], 'EW');
    if (lat === null || lon === null) return null;
    if (Math.abs(lat) > 85 || Math.abs(lon) > 180) return null;

    return { lat, lon };
  }

  async function searchPlace(query, timeoutMs = 8000) {
    const q = String(query || '').trim();
    if (!q) return [];

    // Direct lat, lon input — zero network latency
    const parsedCoords = parseLatLonString(q);
    if (parsedCoords) {
      return [{
        label: `${parsedCoords.lat.toFixed(5)}, ${parsedCoords.lon.toFixed(5)} (GPS)`,
        lat: parsedCoords.lat,
        lon: parsedCoords.lon,
        source: 'coords'
      }];
    }

    const useProxy = localProxyAvailable === true || (localProxyAvailable === null ? await detectLocalProxy() : false);
    if (useProxy && localProxyMode === 'api') {
      try {
        const apiBase = resolvedApiBase || apiUrl('api/');
        const res = await fetchWithTimeout(`${apiBase}geocode?q=${encodeURIComponent(q)}`, {}, timeoutMs);
        if (res.ok) {
          const arr = await res.json();
          if (Array.isArray(arr)) {
            return arr.filter(r => r && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon))).map(r => ({
              label: r.label || q,
              lat: Number(r.lat),
              lon: Number(r.lon),
              source: r.source || 'proxy'
            }));
          }
        }
      } catch (_) {
        // Fallback to geocode.js JSONP or direct BAN / Nominatim below
      }
    }
    if (hasHttpBaseUrl()) {
      try {
        const arr = await loadJsonp(`geocode.js?q=${encodeURIComponent(q)}`, timeoutMs);
        if (Array.isArray(arr)) {
          localProxyAvailable = true;
          localProxyMode = 'root';
          return arr.filter(r => r && Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lon))).map(r => ({
            label: r.label || q,
            lat: Number(r.lat),
            lon: Number(r.lon),
            source: r.source || 'proxy'
          }));
        }
      } catch (_) {
        // Fallback to direct BAN / Nominatim below
      }
    }

    let networkFailures = 0;

    // 1. French BAN API (fast, rich commune/rural address coverage)
    try {
      const banUrl = `https://api-adresse.data.gouv.fr/search/?q=${encodeURIComponent(q)}&limit=5`;
      const res = await fetchWithTimeout(banUrl, {}, timeoutMs);
      if (res.ok) {
        const data = await res.json();
        const feats = Array.isArray(data?.features) ? data.features : [];
        if (feats.length > 0) {
          return feats.map(f => ({
            label: f?.properties?.label || f?.properties?.name || q,
            lat: Number(f.geometry.coordinates[1]),
            lon: Number(f.geometry.coordinates[0]),
            source: 'ban'
          })).filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lon));
        }
      }
    } catch (_) {
      networkFailures++;
    }

    // 2. Worldwide fallback via Nominatim
    try {
      const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=5&q=${encodeURIComponent(q)}`;
      const res = await fetchWithTimeout(nomUrl, { headers: { Accept: 'application/json' } }, timeoutMs);
      if (res.ok) {
        const arr = await res.json();
        if (Array.isArray(arr) && arr.length > 0) {
          return arr.map(item => ({
            label: item.display_name || q,
            lat: Number(item.lat),
            lon: Number(item.lon),
            source: 'nominatim'
          })).filter(r => Number.isFinite(r.lat) && Number.isFinite(r.lon));
        }
        return [];
      }
    } catch (_) {
      networkFailures++;
    }

    if (networkFailures >= 2) {
      throw new Error('Geocoding unavailable (offline or blocked). Enter GPS "lat, lon" directly.');
    }
    return [];
  }

  function loadImageWithTimeout(url, timeoutMs = 12000, useCrossOrigin = true) {
    return new Promise((resolve, reject) => {
      if (typeof Image === 'undefined') {
        reject(new Error('Image constructor unavailable'));
        return;
      }
      const img = new Image();
      if (useCrossOrigin) {
        img.crossOrigin = 'anonymous';
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('Tile load timeout'));
      }, timeoutMs);
      img.onload = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(img);
      };
      img.onerror = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(new Error('Tile load failed'));
      };
      img.src = url;
    });
  }

  async function loadTileImageBlob(url, timeoutMs = 12000) {
    if (
      typeof fetch === 'function' &&
      typeof url === 'string' &&
      resolvedApiBase &&
      url.startsWith(resolvedApiBase) &&
      !hasHttpBaseUrl()
    ) {
      const res = await fetchWithTimeout(url, {}, timeoutMs);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      return decodeBlobToDrawable(blob, timeoutMs);
    }

    let isSameOrigin = false;
    try {
      const baseHref = typeof window !== 'undefined' && window.location ? window.location.href : 'http://localhost/';
      const resolved = new URL(url, baseHref);
      isSameOrigin = typeof window !== 'undefined' && window.location && resolved.origin === window.location.origin;
    } catch (_) {
      isSameOrigin = typeof url === 'string' && !/^https?:\/\//i.test(url);
    }

    if (isSameOrigin) {
      // Same-origin <img> without blob: or crossOrigin satisfies img-src 'self' CSP and keeps canvas untainted
      return loadImageWithTimeout(url, timeoutMs, false);
    }

    if (typeof fetch === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      try {
        const res = await fetchWithTimeout(url, { mode: 'cors' }, timeoutMs);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const objUrl = URL.createObjectURL(blob);
        try {
          return await new Promise((resolve, reject) => {
            const img = new Image();
            const timer = setTimeout(() => {
              URL.revokeObjectURL(objUrl);
              reject(new Error('Blob image decode timeout'));
            }, timeoutMs);
            img.onload = () => {
              clearTimeout(timer);
              URL.revokeObjectURL(objUrl);
              resolve(img);
            };
            img.onerror = () => {
              clearTimeout(timer);
              URL.revokeObjectURL(objUrl);
              reject(new Error('Blob image decode failed'));
            };
            img.src = objUrl;
          });
        } catch (err) {
          URL.revokeObjectURL(objUrl);
          throw err;
        }
      } catch (_) {
        // Fallback once to <img crossOrigin="anonymous"> for cross-origin hosts
        return loadImageWithTimeout(url, timeoutMs, true);
      }
    }
    return loadImageWithTimeout(url, timeoutMs, true);
  }

  function buildTerrariumFallbackGrid(width, height, minX, minY, maxX, maxY, boundsLL) {
    const elevations = new Float32Array(width * height);
    return {
      width,
      height,
      minX,
      minY,
      maxX,
      maxY,
      boundsLL,
      elevations,
      minElev: 0,
      maxElev: 0,
      source: 'terrarium'
    };
  }

  async function loadTiledDemProvider(
    providerName,
    urlForTile,
    defaultTilePx,
    tasks,
    minTx,
    minTy,
    tileCols,
    tileRows,
    originLat,
    originLon,
    minX,
    minY,
    maxX,
    maxY,
    mpp,
    boundsLL,
    z,
    onProgress
  ) {
    let doneCount = 0;
    const total = tasks.length;
    let cursor = 0;
    const loaded = [];
    let firstError = null;

    async function worker() {
      while (cursor < tasks.length) {
        const task = tasks[cursor++];
        const url = urlForTile(z, task.wx, task.ty);
        try {
          const img = await loadTileImageBlob(url, 12000);
          loaded.push({ task, img });
        } catch (err) {
          if (!firstError) firstError = err?.message || 'tile failed';
        } finally {
          doneCount++;
          if (typeof onProgress === 'function') {
            onProgress(doneCount, total);
          }
        }
      }
    }

    const workers = [];
    const concurrency = Math.min(6, tasks.length);
    for (let i = 0; i < concurrency; i++) workers.push(worker());
    await Promise.all(workers);

    if (loaded.length === 0) {
      throw new Error(firstError || '0 tiles loaded');
    }

    const tilePx = loaded[0].img.naturalWidth || loaded[0].img.width || defaultTilePx || 256;
    const cw = tileCols * tilePx;
    const ch = tileRows * tilePx;
    const compCanvas = document.createElement('canvas');
    compCanvas.width = cw;
    compCanvas.height = ch;
    const compCtx = compCanvas.getContext('2d');
    compCtx.imageSmoothingEnabled = false;

    for (let i = 0; i < loaded.length; i++) {
      const { task, img } = loaded[i];
      compCtx.drawImage(
        img,
        (task.tx - minTx) * tilePx,
        (task.ty - minTy) * tilePx,
        tilePx,
        tilePx
      );
    }

    let rgba;
    try {
      rgba = compCtx.getImageData(0, 0, cw, ch).data;
    } catch (err) {
      throw new Error(`canvas read blocked (${err?.message || 'tainted'})`);
    }

    const gridW = 256;
    const gridH = 256;
    const terrain = buildTerrariumFallbackGrid(gridW, gridH, minX, minY, maxX, maxY, boundsLL);
    terrain.source = providerName;
    const elev = terrain.elevations;

    const decodeAt = (px, py) => {
      const idx = (py * cw + px) * 4;
      if (rgba[idx + 3] === 0) return null;
      return decodeTerrariumPixel(rgba[idx], rgba[idx + 1], rgba[idx + 2]);
    };

    let minElev = Infinity;
    let maxElev = -Infinity;

    for (let row = 0; row < gridH; row++) {
      const wy = minY + (row / (gridH - 1)) * (maxY - minY);
      for (let col = 0; col < gridW; col++) {
        const wx = minX + (col / (gridW - 1)) * (maxX - minX);
        const ll = xyToLL(wx, wy, originLat, originLon, mpp);
        const tf = latLonToTile(ll.lat, ll.lon, z);
        const fx = clamp((tf.x - minTx) * tilePx - 0.5, 0, cw - 1);
        const fy = clamp((tf.y - minTy) * tilePx - 0.5, 0, ch - 1);

        const x0 = Math.min(cw - 2, Math.floor(fx));
        const y0 = Math.min(ch - 2, Math.floor(fy));
        const tx = fx - x0;
        const ty = fy - y0;

        const z00 = decodeAt(x0, y0);
        const z10 = decodeAt(x0 + 1, y0);
        const z01 = decodeAt(x0, y0 + 1);
        const z11 = decodeAt(x0 + 1, y0 + 1);

        let val = 0;
        if (z00 !== null && z10 !== null && z01 !== null && z11 !== null) {
          const za = z00 + tx * (z10 - z00);
          const zb = z01 + tx * (z11 - z01);
          val = za + ty * (zb - za);
        } else {
          val = z00 ?? z10 ?? z01 ?? z11 ?? 0;
        }

        elev[row * gridW + col] = val;
        if (val < minElev) minElev = val;
        if (val > maxElev) maxElev = val;
      }
    }

    terrain.minElev = Number.isFinite(minElev) ? minElev : 0;
    terrain.maxElev = Number.isFinite(maxElev) ? maxElev : 0;
    return terrain;
  }

  async function loadOpenMeteoElevationGrid(
    originLat,
    originLon,
    minX,
    minY,
    maxX,
    maxY,
    mpp,
    boundsLL,
    useProxy,
    onProgress
  ) {
    if (typeof fetch !== 'function') return null;
    const coarseN = 24;
    const totalPts = coarseN * coarseN;
    const lats = new Array(totalPts);
    const lons = new Array(totalPts);
    for (let r = 0; r < coarseN; r++) {
      const wy = minY + (r / (coarseN - 1)) * (maxY - minY);
      for (let c = 0; c < coarseN; c++) {
        const wx = minX + (c / (coarseN - 1)) * (maxX - minX);
        const ll = xyToLL(wx, wy, originLat, originLon, mpp);
        const idx = r * coarseN + c;
        lats[idx] = ll.lat.toFixed(6);
        lons[idx] = ll.lon.toFixed(6);
      }
    }

    const batchSize = 96;
    const totalBatches = Math.ceil(totalPts / batchSize);
    const coarseElev = new Float32Array(totalPts);
    let okBatches = 0;
    let firstOmErr = null;

    const apiBase = resolvedApiBase || apiUrl('api/');
    for (let b = 0; b < totalBatches; b++) {
      const start = b * batchSize;
      const end = Math.min(totalPts, start + batchSize);
      const base = useProxy ? `${apiBase}elev/openmeteo` : 'https://api.open-meteo.com/v1/elevation';
      const url = `${base}?latitude=${lats.slice(start, end).join(',')}&longitude=${lons.slice(start, end).join(',')}`;
      try {
        const res = await fetchWithTimeout(url, {}, 10000);
        if (res.ok) {
          const data = await res.json();
          const arr = Array.isArray(data?.elevation) ? data.elevation : null;
          if (arr && arr.length === end - start) {
            for (let k = 0; k < arr.length; k++) {
              const v = Number(arr[k]);
              coarseElev[start + k] = Number.isFinite(v) ? v : 0;
            }
            okBatches++;
          } else if (!firstOmErr) {
            firstOmErr = 'invalid elevation array';
          }
        } else if (!firstOmErr) {
          firstOmErr = `HTTP ${res.status}`;
        }
      } catch (err) {
        if (!firstOmErr) firstOmErr = err?.message || 'network error';
      } finally {
        if (typeof onProgress === 'function') {
          onProgress(b + 1, totalBatches);
        }
      }
    }

    if (okBatches === 0) {
      throw new Error(firstOmErr || '0 elevation batches');
    }

    const gridW = 128;
    const gridH = 128;
    const terrain = buildTerrariumFallbackGrid(gridW, gridH, minX, minY, maxX, maxY, boundsLL);
    terrain.source = 'open-meteo';
    const elev = terrain.elevations;
    let minElev = Infinity;
    let maxElev = -Infinity;

    for (let row = 0; row < gridH; row++) {
      const v = (row / (gridH - 1)) * (coarseN - 1);
      const r0 = Math.min(coarseN - 2, Math.floor(v));
      const fy = v - r0;
      for (let col = 0; col < gridW; col++) {
        const u = (col / (gridW - 1)) * (coarseN - 1);
        const c0 = Math.min(coarseN - 2, Math.floor(u));
        const fx = u - c0;

        const z00 = coarseElev[r0 * coarseN + c0];
        const z10 = coarseElev[r0 * coarseN + (c0 + 1)];
        const z01 = coarseElev[(r0 + 1) * coarseN + c0];
        const z11 = coarseElev[(r0 + 1) * coarseN + (c0 + 1)];
        const za = z00 + fx * (z10 - z00);
        const zb = z01 + fx * (z11 - z01);
        const val = za + fy * (zb - za);
        elev[row * gridW + col] = val;
        if (val < minElev) minElev = val;
        if (val > maxElev) maxElev = val;
      }
    }

    terrain.minElev = Number.isFinite(minElev) ? minElev : 0;
    terrain.maxElev = Number.isFinite(maxElev) ? maxElev : 0;
    return terrain;
  }

  function parseServerGridPayload(data, onProgress) {
    const w = Number(data?.width);
    const h = Number(data?.height);
    if (!data?.ok || !Number.isFinite(w) || !Number.isFinite(h) || !Array.isArray(data?.elevations) || data.elevations.length !== w * h) {
      throw new Error(data?.error || 'invalid DEM grid JSON');
    }
    if (typeof onProgress === 'function') {
      onProgress(1, 1);
    }
    return {
      width: w,
      height: h,
      minX: Number(data.minX),
      minY: Number(data.minY),
      maxX: Number(data.maxX),
      maxY: Number(data.maxY),
      boundsLL: data.boundsLL,
      elevations: Float32Array.from(data.elevations),
      minElev: Number(data.minElev),
      maxElev: Number(data.maxElev),
      source: data.source || 'terrarium'
    };
  }

  async function loadServerElevationGrid(originLat, originLon, radiusKm, mpp, onProgress) {
    const rKm = Math.max(0.5, Number(radiusKm) || 5);
    const scaleMpp = Math.max(0.01, Number(mpp) || 10);
    const query = `elev/grid?lat=${encodeURIComponent(originLat)}&lon=${encodeURIComponent(originLon)}&radiusKm=${encodeURIComponent(rKm)}&mpp=${encodeURIComponent(scaleMpp)}&size=192`;
    const candidates = resolvedApiBase ? [resolvedApiBase] : getCandidateApiBases();
    const errs = [];
    for (let i = 0; i < candidates.length; i++) {
      const base = candidates[i];
      const url = `${base}${query}`;
      try {
        const res = await fetchWithTimeout(url, { cache: 'no-store' }, 18000);
        if (!res.ok) {
          errs.push(`${base} HTTP ${res.status}`);
          continue;
        }
        const data = await res.json();
        const terrain = parseServerGridPayload(data, onProgress);
        resolvedApiBase = base;
        localProxyAvailable = true;
        localProxyMode = 'api';
        return terrain;
      } catch (err) {
        errs.push(`${base} ${err?.message || 'failed'}`);
      }
    }
    throw new Error(errs.join('; ') || 'No API base succeeded');
  }

  async function loadServerElevationGridJsonp(originLat, originLon, radiusKm, mpp, onProgress) {
    const rKm = Math.max(0.5, Number(radiusKm) || 5);
    const scaleMpp = Math.max(0.01, Number(mpp) || 10);
    const data = await loadJsonp(
      `elev-grid.js?lat=${encodeURIComponent(originLat)}&lon=${encodeURIComponent(originLon)}&radiusKm=${encodeURIComponent(rKm)}&mpp=${encodeURIComponent(scaleMpp)}&size=192`,
      22000
    );
    return parseServerGridPayload(data, onProgress);
  }

  async function loadTerrariumTerrain(originLat, originLon, radiusKm = 5, metersPerPixel = 10, onProgress = null) {
    if (typeof document === 'undefined') {
      throw new Error('Canvas unavailable outside browser');
    }
    const rKm = Math.max(0.5, Number(radiusKm) || 5);
    const mpp = Math.max(0.01, Number(metersPerPixel) || 10);
    const halfPx = (rKm * 1000) / mpp;
    const minX = -halfPx;
    const maxX = halfPx;
    const minY = -halfPx;
    const maxY = halfPx;

    const sw = xyToLL(minX, maxY, originLat, originLon, mpp);
    const ne = xyToLL(maxX, minY, originLat, originLon, mpp);
    const boundsLL = {
      south: sw.lat,
      west: sw.lon,
      north: ne.lat,
      east: ne.lon
    };

    const z = rKm <= 3 ? 13 : (rKm <= 8 ? 12 : (rKm <= 18 ? 11 : 10));
    const nTiles = Math.pow(2, z);
    const tNW = latLonToTile(boundsLL.north, boundsLL.west, z);
    const tSE = latLonToTile(boundsLL.south, boundsLL.east, z);

    const minTx = Math.floor(tNW.x);
    let maxTx = Math.floor(tSE.x);
    const minTy = clamp(Math.floor(tNW.y), 0, nTiles - 1);
    let maxTy = clamp(Math.floor(tSE.y), 0, nTiles - 1);

    // Safety cap on tile spans (e.g. zoom mismatch)
    if (maxTx - minTx > 9) maxTx = minTx + 9;
    if (maxTy - minTy > 9) maxTy = minTy + 9;

    const tasks = [];
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const wx = ((tx % nTiles) + nTiles) % nTiles;
        tasks.push({ tx, ty, wx });
      }
    }

    const tileCols = maxTx - minTx + 1;
    const tileRows = maxTy - minTy + 1;
    const useProxy = await detectLocalProxy(localProxyAvailable !== true);

    const tryTile = (name, urlFn, defaultPx) => loadTiledDemProvider(
      name,
      urlFn,
      defaultPx,
      tasks,
      minTx,
      minTy,
      tileCols,
      tileRows,
      originLat,
      originLon,
      minX,
      minY,
      maxX,
      maxY,
      mpp,
      boundsLL,
      z,
      onProgress
    );

    const tryOpenMeteo = (withProxy) => loadOpenMeteoElevationGrid(
      originLat,
      originLon,
      minX,
      minY,
      maxX,
      maxY,
      mpp,
      boundsLL,
      withProxy,
      onProgress
    );

    const directAws = (tz, wx, ty) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${tz}/${wx}/${ty}.png`;
    const directMapterhorn = (tz, wx, ty) => `https://tiles.mapterhorn.com/${tz}/${wx}/${ty}.webp`;
    const proxyAws = (tz, wx, ty) => `${resolvedApiBase || apiUrl('api/')}elev/terrarium/${tz}/${wx}/${ty}.png`;
    const proxyMapterhorn = (tz, wx, ty) => `${resolvedApiBase || apiUrl('api/')}elev/mapterhorn/${tz}/${wx}/${ty}.webp`;

    const providers = [];
    if (typeof fetch === 'function' && !isFileProtocol()) {
      providers.push(
        ['server-grid', async () => {
          const t = await loadServerElevationGrid(originLat, originLon, rKm, mpp, onProgress);
          localProxyAvailable = true;
          localProxyMode = 'api';
          return t;
        }]
      );
    }
    if (hasHttpBaseUrl()) {
      providers.push(
        ['server-jsonp', async () => {
          const t = await loadServerElevationGridJsonp(originLat, originLon, rKm, mpp, onProgress);
          localProxyAvailable = true;
          localProxyMode = 'root';
          return t;
        }]
      );
    }
    if (useProxy || resolvedApiBase) {
      providers.push(
        ['proxy-terrarium', () => tryTile('terrarium', proxyAws, 256)],
        ['proxy-mapterhorn', () => tryTile('mapterhorn', proxyMapterhorn, 512)],
        ['proxy-openmeteo', () => tryOpenMeteo(true)]
      );
    }
    providers.push(
      ['direct-terrarium', () => tryTile('terrarium', directAws, 256)],
      ['direct-mapterhorn', () => tryTile('mapterhorn', directMapterhorn, 512)],
      ['direct-openmeteo', () => tryOpenMeteo(false)]
    );

    const failures = [];
    for (let i = 0; i < providers.length; i++) {
      const [label, fn] = providers[i];
      try {
        const terrain = await fn();
        if (terrain) return terrain;
        failures.push(`${label}: empty`);
      } catch (err) {
        failures.push(`${label}: ${err?.message || 'failed'}`);
      }
    }

    const proto = typeof window !== 'undefined' ? (window.location?.protocol || 'none') : 'node';
    throw new Error(
      `Terrarium elevation tiles could not be loaded [proto=${proto}; proxy=${localProxyAvailable}/${localProxyMode}; ${failures.slice(0, 6).join(', ')}]. Use Demo Hill or import an .ASC DEM file.`
    );
  }

  function parseEsriAsciiGrid(text, originLat = 45.8326, originLon = 6.8652, metersPerPixel = 10) {
    if (typeof text !== 'string' || !text.trim()) {
      throw new Error('Empty ASCII grid');
    }
    const lines = text.trim().split(/\r?\n/);
    const header = {};
    let dataStartLine = 0;

    for (let i = 0; i < lines.length && i < 16; i++) {
      const line = lines[i].trim();
      if (!line) {
        dataStartLine = i + 1;
        continue;
      }
      const m = /^([a-zA-Z_]+)\s+([-+]?\d+(?:[.,]\d+)?(?:[eE][-+]?\d+)?)$/.exec(line);
      if (m) {
        header[m[1].toLowerCase()] = Number(m[2].replace(',', '.'));
        dataStartLine = i + 1;
      } else {
        break;
      }
    }

    const ncols = Math.floor(header.ncols);
    const nrows = Math.floor(header.nrows);
    const cellsize = header.cellsize;
    const nodata = Number.isFinite(header.nodata_value) ? header.nodata_value : -9999;

    if (!Number.isFinite(ncols) || !Number.isFinite(nrows) || ncols < 2 || nrows < 2) {
      throw new Error('Invalid ESRI ASCII header: missing ncols / nrows');
    }
    if (!Number.isFinite(cellsize) || cellsize <= 0) {
      throw new Error('Invalid ESRI ASCII header: missing cellsize');
    }

    const totalExpected = ncols * nrows;
    const rawValues = new Float32Array(totalExpected);
    let idx = 0;
    let sumValid = 0;
    let validCount = 0;

    for (let i = dataStartLine; i < lines.length && idx < totalExpected; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const parts = line.split(/\s+/);
      for (let p = 0; p < parts.length && idx < totalExpected; p++) {
        const v = Number(parts[p]);
        rawValues[idx++] = Number.isFinite(v) ? v : nodata;
        if (Number.isFinite(v) && Math.abs(v - nodata) > 1e-6) {
          sumValid += v;
          validCount++;
        }
      }
    }

    if (idx < totalExpected) {
      throw new Error(`Incomplete ESRI ASCII grid (${idx} of ${totalExpected} cells parsed)`);
    }

    const fallbackMean = validCount > 0 ? sumValid / validCount : 0;
    for (let i = 0; i < totalExpected; i++) {
      if (!Number.isFinite(rawValues[i]) || Math.abs(rawValues[i] - nodata) <= 1e-6) {
        rawValues[i] = fallbackMean;
      }
    }

    // Downsample if grid exceeds 384x384 to keep simulation interactive
    const maxDim = 384;
    let outW = ncols;
    let outH = nrows;
    let elevations;

    if (ncols > maxDim || nrows > maxDim) {
      const scaleDown = Math.max(ncols / maxDim, nrows / maxDim);
      outW = Math.max(2, Math.round(ncols / scaleDown));
      outH = Math.max(2, Math.round(nrows / scaleDown));
      elevations = new Float32Array(outW * outH);
      for (let r = 0; r < outH; r++) {
        const sr = Math.min(nrows - 1, Math.round((r / (outH - 1)) * (nrows - 1)));
        for (let c = 0; c < outW; c++) {
          const sc = Math.min(ncols - 1, Math.round((c / (outW - 1)) * (ncols - 1)));
          elevations[r * outW + c] = rawValues[sr * ncols + sc];
        }
      }
    } else {
      elevations = rawValues;
    }

    let minElev = Infinity;
    let maxElev = -Infinity;
    for (let i = 0; i < elevations.length; i++) {
      const z = elevations[i];
      if (z < minElev) minElev = z;
      if (z > maxElev) maxElev = z;
    }

    const mpp = Math.max(0.01, Number(metersPerPixel) || 10);
    const xll = Number.isFinite(header.xllcorner) ? header.xllcorner : (header.xllcenter ?? 0);
    const yll = Number.isFinite(header.yllcorner) ? header.yllcorner : (header.yllcenter ?? 0);
    const isGeographicDeg = Math.abs(xll) <= 180 && Math.abs(yll) <= 90 && cellsize < 0.5;

    let minX, maxX, minY, maxY;
    let boundsLL = null;

    if (isGeographicDeg) {
      const west = xll;
      const south = yll;
      const east = west + ncols * cellsize;
      const north = south + nrows * cellsize;
      const spanM_x = (east - west) * (Math.PI / 180) * 6378137 * Math.cos(originLat * (Math.PI / 180));
      const spanM_y = (north - south) * (Math.PI / 180) * 6378137;

      if (Math.abs(west - originLon) < 2 && Math.abs(south - originLat) < 2) {
        const nw = llToXY(north, west, originLat, originLon, mpp);
        const se = llToXY(south, east, originLat, originLon, mpp);
        minX = nw.x; maxX = se.x;
        minY = nw.y; maxY = se.y;
        boundsLL = { south, west, north, east };
      } else {
        const halfW = (spanM_x / mpp) * 0.5;
        const halfH = (spanM_y / mpp) * 0.5;
        minX = -halfW; maxX = halfW;
        minY = -halfH; maxY = halfH;
      }
    } else {
      const spanX = (ncols * cellsize) / mpp;
      const spanY = (nrows * cellsize) / mpp;
      minX = -spanX * 0.5;
      maxX = spanX * 0.5;
      minY = -spanY * 0.5;
      maxY = spanY * 0.5;
    }

    return {
      width: outW,
      height: outH,
      minX,
      minY,
      maxX,
      maxY,
      boundsLL,
      elevations,
      minElev,
      maxElev,
      source: 'ascii_dem'
    };
  }

  function renderHillshadeCanvas(terrain, targetCanvas, metersPerPixel = 10) {
    if (!terrain || !terrain.elevations || !targetCanvas) return null;
    const w = terrain.width | 0;
    const h = terrain.height | 0;
    if (w < 3 || h < 3) return null;

    if (targetCanvas.width !== w || targetCanvas.height !== h) {
      targetCanvas.width = w;
      targetCanvas.height = h;
    }

    const tCtx = targetCanvas.getContext('2d');
    const img = tCtx.createImageData(w, h);
    const data = img.data;
    const elev = terrain.elevations;

    const minE = Number.isFinite(terrain.minElev) ? terrain.minElev : 0;
    const maxE = Number.isFinite(terrain.maxElev) ? terrain.maxElev : (minE + 1);
    const elevSpan = Math.max(1, maxE - minE);

    const mpp = Math.max(0.01, Number(metersPerPixel) || 10);
    const cellX = Math.max(1, ((terrain.maxX - terrain.minX) / (w - 1)) * mpp);
    const cellY = Math.max(1, ((terrain.maxY - terrain.minY) / (h - 1)) * mpp);

    // Choose clean contour interval for 8-18 lines across range
    const rawStep = elevSpan / 12;
    let contourStep = 10;
    if (rawStep > 140) contourStep = 200;
    else if (rawStep > 70) contourStep = 100;
    else if (rawStep > 32) contourStep = 50;
    else if (rawStep > 14) contourStep = 20;

    // NW light source: azimuth 315 deg, altitude 45 deg
    const zenith = (45 * Math.PI) / 180;
    const sunUp = Math.cos(zenith);
    const sunSin = Math.sin(zenith);
    const sunEast = -sunSin * Math.SQRT1_2;
    const sunNorth = sunSin * Math.SQRT1_2;
    const zFactor = 1.6;

    for (let r = 0; r < h; r++) {
      const rm1 = Math.max(0, r - 1);
      const rp1 = Math.min(h - 1, r + 1);
      for (let c = 0; c < w; c++) {
        const cm1 = Math.max(0, c - 1);
        const cp1 = Math.min(w - 1, c + 1);

        const ztl = elev[rm1 * w + cm1];
        const ztm = elev[rm1 * w + c];
        const ztr = elev[rm1 * w + cp1];
        const zml = elev[r * w + cm1];
        const zc  = elev[r * w + c];
        const zmr = elev[r * w + cp1];
        const zbl = elev[rp1 * w + cm1];
        const zbm = elev[rp1 * w + c];
        const zbr = elev[rp1 * w + cp1];

        const dzdx = (((ztr + 2 * zmr + zbr) - (ztl + 2 * zml + zbl)) / (8 * cellX)) * zFactor;
        const dzdy = (((zbl + 2 * zbm + zbr) - (ztl + 2 * ztm + ztr)) / (8 * cellY)) * zFactor;

        // Normal vector in (East, North, Up): (-dzdx, +dzdy, 1)
        const invLen = 1 / Math.sqrt(dzdx * dzdx + dzdy * dzdy + 1);
        const shadeRaw = ((-dzdx * sunEast) + (dzdy * sunNorth) + sunUp) * invLen;
        const shade = clamp(0.28 + 0.72 * shadeRaw, 0.18, 1.0);

        // Hypsometric tint: soft green -> warm ochre -> pale alpine ridge
        const t = clamp((zc - minE) / elevSpan, 0, 1);
        let br, bg, bb;
        if (t < 0.5) {
          const u = t * 2;
          br = 158 + u * (216 - 158);
          bg = 204 + u * (198 - 204);
          bb = 148 + u * (150 - 148);
        } else {
          const u = (t - 0.5) * 2;
          br = 216 + u * (232 - 216);
          bg = 198 + u * (224 - 198);
          bb = 150 + u * (216 - 150);
        }

        let cr = br * shade;
        let cg = bg * shade;
        let cb = bb * shade;
        let alpha = 145;

        // Crisp contour lines where contour bin changes right or down
        const binC = Math.floor(zc / contourStep);
        const binR = Math.floor(zmr / contourStep);
        const binD = Math.floor(zbm / contourStep);
        if (binC !== binR || binC !== binD) {
          const isMajor = (Math.max(binC, binR, binD) % 5) === 0;
          const kLine = isMajor ? 0.48 : 0.74;
          cr *= kLine;
          cg *= kLine;
          cb *= kLine;
          alpha = isMajor ? 185 : 162;
        }

        const idx = (r * w + c) * 4;
        data[idx] = clamp(Math.round(cr), 0, 255);
        data[idx + 1] = clamp(Math.round(cg), 0, 255);
        data[idx + 2] = clamp(Math.round(cb), 0, 255);
        data[idx + 3] = alpha;
      }
    }

    tCtx.putImageData(img, 0, 0);
    return targetCanvas;
  }

  function stitchWaysToRings(wayNodeLists, nodeMap) {
    // Converts lists of OSM way node arrays (both closed and chained open ways) into lon/lat rings
    const rings = [];
    const open = [];

    for (const nds of wayNodeLists) {
      if (!Array.isArray(nds) || nds.length < 2) continue;
      if (nds[0] === nds[nds.length - 1] && nds.length >= 4) {
        const coords = [];
        for (const nid of nds) {
          const nd = nodeMap.get(nid);
          if (nd) coords.push([nd.lon, nd.lat]);
        }
        if (coords.length >= 4) rings.push(coords);
      } else {
        open.push(nds.slice());
      }
    }

    while (open.length > 0) {
      let current = open.pop();
      let progress = true;
      while (progress && current[0] !== current[current.length - 1]) {
        progress = false;
        const head = current[0];
        const tail = current[current.length - 1];
        for (let i = 0; i < open.length; i++) {
          const w = open[i];
          const wHead = w[0];
          const wTail = w[w.length - 1];
          if (wHead === tail) {
            current = current.concat(w.slice(1));
            open.splice(i, 1);
            progress = true;
            break;
          } else if (wTail === tail) {
            current = current.concat(w.slice(0, -1).reverse());
            open.splice(i, 1);
            progress = true;
            break;
          } else if (wTail === head) {
            current = w.slice(0, -1).concat(current);
            open.splice(i, 1);
            progress = true;
            break;
          } else if (wHead === head) {
            current = w.slice(1).reverse().concat(current);
            open.splice(i, 1);
            progress = true;
            break;
          }
        }
      }
      if (current[0] === current[current.length - 1] && current.length >= 4) {
        const coords = [];
        for (const nid of current) {
          const nd = nodeMap.get(nid);
          if (nd) coords.push([nd.lon, nd.lat]);
        }
        if (coords.length >= 4) rings.push(coords);
      }
    }

    return rings;
  }

  function overpassToGeoJSON(overpassJson) {
    const elements = Array.isArray(overpassJson?.elements) ? overpassJson.elements : [];
    const nodeMap = new Map();
    const wayMap = new Map();
    const usedRelationWayIds = new Set();

    for (const el of elements) {
      if (!el) continue;
      if (el.type === 'node' && Number.isFinite(el.lat) && Number.isFinite(el.lon)) {
        nodeMap.set(el.id, { lat: el.lat, lon: el.lon });
      } else if (el.type === 'way' && Array.isArray(el.nodes)) {
        wayMap.set(el.id, el);
      }
    }

    const features = [];

    // First process multipolygon relations (outer rings)
    for (const el of elements) {
      if (!el || el.type !== 'relation' || !el.tags || el.tags.type !== 'multipolygon' || !Array.isArray(el.members)) {
        continue;
      }
      const outerWayNodes = [];
      for (const m of el.members) {
        if (m && m.type === 'way' && (m.role === 'outer' || m.role === '')) {
          const w = wayMap.get(m.ref);
          if (w && Array.isArray(w.nodes)) {
            outerWayNodes.push(w.nodes);
            usedRelationWayIds.add(w.id);
          }
        }
      }
      const rings = stitchWaysToRings(outerWayNodes, nodeMap);
      if (rings.length === 0) continue;

      const props = { ...el.tags };
      if (parseObstacleHeightM && props.height == null && props['building:height'] == null && props['building:levels'] == null) {
        // Height fallback preserved in worker via mapGeoFeatureToMaterial + parseObstacleHeightM
      }

      if (rings.length === 1) {
        features.push({
          type: 'Feature',
          properties: props,
          geometry: { type: 'Polygon', coordinates: [rings[0]] }
        });
      } else {
        features.push({
          type: 'Feature',
          properties: props,
          geometry: { type: 'MultiPolygon', coordinates: rings.map(r => [r]) }
        });
      }
    }

    // Then standalone tagged ways with closed geometries
    for (const el of elements) {
      if (!el || el.type !== 'way' || !el.tags || !Array.isArray(el.nodes) || el.nodes.length < 4) continue;
      // If a member way has its own distinct building/feature tags keep it, otherwise skip relation parts
      const hasOwnFeatureTags = !!(el.tags.building || el.tags.landuse || el.tags.natural);
      if (!hasOwnFeatureTags || (usedRelationWayIds.has(el.id) && Object.keys(el.tags).length === 0)) continue;

      const nds = el.nodes;
      if (nds[0] !== nds[nds.length - 1]) continue;

      const coords = [];
      for (const nid of nds) {
        const nd = nodeMap.get(nid);
        if (nd) coords.push([nd.lon, nd.lat]);
      }
      if (coords.length < 4) continue;
      if (coords[0][0] !== coords[coords.length - 1][0] || coords[0][1] !== coords[coords.length - 1][1]) {
        coords.push(coords[0]);
      }

      features.push({
        type: 'Feature',
        properties: { ...el.tags },
        geometry: { type: 'Polygon', coordinates: [coords] }
      });
    }

    return {
      type: 'FeatureCollection',
      features
    };
  }

  function selectDreselOverpassUrl(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat >= 34 && lat <= 72 && lon >= -25 && lon <= 45) return 'https://ovp.dresel.systems/api/interpreter';
    if (lat >= 24 && lat <= 75 && lon >= -170 && lon <= -50) return 'https://ovp.dresel.systems/api-na/interpreter';
    if (lat >= 7 && lat < 24 && lon >= -118 && lon <= -58) return 'https://ovp.dresel.systems/api-ca/interpreter';
    if (lat >= -58 && lat <= 13 && lon >= -85 && lon <= -32) return 'https://ovp.dresel.systems/api-sa/interpreter';
    if (lat >= -36 && lat < 34 && lon >= -20 && lon <= 55) return 'https://ovp.dresel.systems/api-af/interpreter';
    if (lat >= -50 && lat <= 0 && lon >= 110 && lon <= 180) return 'https://ovp.dresel.systems/api-oc/interpreter';
    if (lat >= -12 && lat <= 75 && lon >= 26 && lon <= 180) return 'https://ovp.dresel.systems/api-as/interpreter';
    return null;
  }

  function parseOverpassResponseText(text, contentType = '') {
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!trimmed) {
      throw new Error('Empty Overpass response');
    }
    if (!trimmed.startsWith('{')) {
      const m = trimmed.match(/<strong[^>]*>\s*Error\s*<\/strong>\s*:\s*([^<]+)/i)
        || trimmed.match(/Error\s*:\s*([^<\n]+)/i);
      if (m && m[1]) {
        throw new Error(m[1].trim());
      }
      throw new Error(`Overpass returned non-JSON (${contentType || 'HTML/XML'})`);
    }
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`Overpass returned invalid JSON (${err?.message || 'parse failed'})`);
    }
    if (!parsed || !Array.isArray(parsed.elements)) {
      throw new Error('Overpass response missing elements array');
    }
    if (
      typeof parsed.remark === 'string' &&
      /runtime error/i.test(parsed.remark) &&
      (parsed.elements.length === 0 || /out of memory|timed out/i.test(parsed.remark))
    ) {
      throw new Error(`Overpass ${parsed.remark.trim()}`);
    }
    return parsed;
  }

  function buildOverpassQuery(originLat, originLon, radiusKm = 5, opts = {}) {
    const rKm = Math.max(0.2, Math.min(25, Number(radiusKm) || 5));
    const cosLat = Math.max(0.1, Math.cos((originLat * Math.PI) / 180));
    const makeBbox = (radKm) => {
      const latDelta = (radKm * 1000) / 111320;
      const lonDelta = (radKm * 1000) / (111320 * cosLat);
      const south = (originLat - latDelta).toFixed(6);
      const north = (originLat + latDelta).toFixed(6);
      const west = (originLon - lonDelta).toFixed(6);
      const east = (originLon + lonDelta).toFixed(6);
      return `${south},${west},${north},${east}`;
    };

    const bbox = makeBbox(rKm);
    const includeBuildings = opts.includeBuildings !== undefined ? !!opts.includeBuildings : (rKm <= 3);
    const maxBuildingRadiusKm = Number.isFinite(Number(opts.maxBuildingRadiusKm))
      ? Math.max(0.5, Number(opts.maxBuildingRadiusKm))
      : 5;
    const buildingsCappedRadiusKm = (includeBuildings && rKm > maxBuildingRadiusKm) ? maxBuildingRadiusKm : null;
    const bldgBbox = includeBuildings ? (buildingsCappedRadiusKm ? makeBbox(buildingsCappedRadiusKm) : bbox) : null;

    const parts = [
      `way["landuse"~"forest|wood|residential|industrial|commercial"](${bbox});`,
      `relation["landuse"~"forest|wood"](${bbox});`,
      `way["natural"~"wood|water|cliff|bare_rock"](${bbox});`,
      `relation["natural"~"wood|water"](${bbox});`
    ];
    if (includeBuildings) {
      parts.unshift(`way["building"](${bldgBbox});`);
    }

    const ovTimeout = rKm >= 10 ? 60 : 35;
    const ovMaxSize = rKm >= 10 ? 134217728 : 67108864;
    const query = `[out:json][timeout:${ovTimeout}][maxsize:${ovMaxSize}];(\n  ${parts.join('\n  ')}\n);\nout body;\n>;\nout skel qt;`;

    return {
      query,
      rKm,
      bbox,
      bldgBbox,
      includeBuildings,
      buildingsCappedRadiusKm,
      ovTimeout,
      ovMaxSize
    };
  }

  async function fetchOverpassObstacles(originLat, originLon, radiusKm = 5, opts = {}) {
    const spec = buildOverpassQuery(originLat, originLon, radiusKm, opts);
    const useProxy = localProxyAvailable === true || (localProxyAvailable === null ? await detectLocalProxy() : false);
    const proxyOverpassUrl = `${resolvedApiBase || apiUrl('api/')}overpass`;
    const directEndpoints = [
      selectDreselOverpassUrl(originLat, originLon),
      'https://overpass-api.de/api/interpreter',
      'https://maps.vk.com/osm/tools/overpass/api/interpreter'
    ].filter(Boolean);
    const rawEndpoints = useProxy ? [proxyOverpassUrl, ...directEndpoints] : directEndpoints;
    const endpoints = [];
    for (const ep of rawEndpoints) {
      if (ep && !endpoints.includes(ep)) endpoints.push(ep);
    }

    const proxyTimeoutMs = spec.rKm >= 10 ? 110000 : 60000;
    const directTimeoutMs = spec.rKm >= 10 ? 65000 : 35000;
    const hostOf = (u) => { try { return new URL(u, 'http://x').host === 'x' ? 'proxy' : new URL(u).host; } catch (_) { return String(u); } };

    async function tryEndpoints(queryText) {
      let lastErr = null;
      const allErrs = [];
      for (const endpoint of endpoints) {
        const timeoutMs = endpoint === proxyOverpassUrl ? proxyTimeoutMs : directTimeoutMs;
        try {
          const res = await fetchWithTimeout(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: 'data=' + encodeURIComponent(queryText)
          }, timeoutMs);
          const text = await res.text();
          if (!res.ok) {
            let detail = `Overpass HTTP ${res.status}`;
            try {
              const errJson = JSON.parse(text);
              if (errJson && errJson.error) detail = errJson.error;
            } catch (_) {}
            lastErr = new Error(detail);
            allErrs.push(`${hostOf(endpoint)}: ${detail}`);
            continue;
          }
          const ct = res.headers && typeof res.headers.get === 'function' ? (res.headers.get('content-type') || '') : '';
          const json = parseOverpassResponseText(text, ct);
          const fc = overpassToGeoJSON(json);
          return {
            fc,
            geojsonText: JSON.stringify(fc)
          };
        } catch (err) {
          lastErr = err;
          allErrs.push(`${hostOf(endpoint)}: ${err && err.message ? err.message : err}`);
        }
      }
      throw new Error(lastErr ? `Overpass fetch failed [${allErrs.join(' | ')}]` : 'Overpass fetch failed');
    }

    try {
      const { fc, geojsonText } = await tryEndpoints(spec.query);
      return {
        geojson: fc,
        geojsonText,
        featureCount: fc.features.length,
        buildingsCappedRadiusKm: spec.buildingsCappedRadiusKm,
        buildingsSkippedDueToSize: false
      };
    } catch (primaryErr) {
      if (spec.includeBuildings && spec.rKm > 5) {
        const fallbackSpec = buildOverpassQuery(originLat, originLon, radiusKm, {
          ...opts,
          includeBuildings: false
        });
        const { fc, geojsonText } = await tryEndpoints(fallbackSpec.query);
        return {
          geojson: fc,
          geojsonText,
          featureCount: fc.features.length,
          buildingsCappedRadiusKm: null,
          buildingsSkippedDueToSize: true
        };
      }
      throw primaryErr;
    }
  }

  return {
    BASEMAP_LAYERS,
    TileCache,
    apiUrl,
    getCandidateApiBases,
    detectLocalProxy,
    parseLatLonString,
    searchPlace,
    loadTerrariumTerrain,
    parseEsriAsciiGrid,
    renderHillshadeCanvas,
    overpassToGeoJSON,
    parseOverpassResponseText,
    buildOverpassQuery,
    fetchOverpassObstacles
  };
}));
