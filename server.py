#!/usr/bin/env python3
"""
LoRaHiveSim v1.7.9 — Local static server + same-origin & JSONP map/DEM proxy.

Serves LoRaHiveSim static files and exposes both /api/* routes AND root-level
asset fallbacks (health.js, elev-grid.js, geocode.js, tile-proxy.png) so
browsers, reverse-proxy previews, and mobile clients load DEM relief & maps
reliably even if a proxy filters /api/* or fetch() fails.
"""

from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
import gzip
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import math
import mimetypes
import os
import re
import signal
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

try:
    from PIL import Image as PilImage
except ImportError:
    PilImage = None

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
APP_VERSION = "1.7.9"
USER_AGENT = "LoRaHiveSim/1.6 (https://github.com/rwaph0u/LoRaHiveSim)"
TILE_TIMEOUT_SEC = 10.0
API_TIMEOUT_SEC = 10.0
OVERPASS_TIMEOUT_SEC = 55.0
OVERPASS_TOTAL_BUDGET_SEC = 95.0
MAX_OVERPASS_BODY = 32 * 1024
UPSTREAM_TILE_SEM = threading.Semaphore(6)

BASEMAP_TEMPLATES = {
    "opentopomap": (
        "https://{sub}.tile.opentopomap.org/{z}/{x}/{y}.png",
        "image/png",
    ),
    "osm": (
        "https://tile.openstreetmap.org/{z}/{x}/{y}.png",
        "image/png",
    ),
    "ign_plan": (
        "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0"
        "&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&FORMAT=image/png"
        "&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
        "image/png",
    ),
    "ign_ortho": (
        "https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0"
        "&LAYER=ORTHOIMAGERY.ORTHOPHOTOS&STYLE=normal&FORMAT=image/jpeg"
        "&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}",
        "image/jpeg",
    ),
}

BASEMAP_MAX_ZOOM = {
    "opentopomap": 17,
    "osm": 19,
    "ign_plan": 19,
    "ign_ortho": 19,
}

OVERPASS_MIRRORS = (
    "https://overpass-api.de/api/interpreter",
    "https://ovp.dresel.systems/api/interpreter",
    "https://maps.vk.com/osm/tools/overpass/api/interpreter",
    "https://lz4.overpass-api.de/api/interpreter",
)
_OVERPASS_LOCK = threading.Lock()
_LAST_GOOD_OVERPASS = [None, 0.0]
RE_OVERPASS_BBOX = re.compile(
    r"\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*\)"
)
RE_HTML_ERROR = re.compile(r"Error\s*</strong>\s*:\s*([^<]+)", re.IGNORECASE)


def _select_dresel_mirror(query_text):
    m = RE_OVERPASS_BBOX.search(query_text or "")
    if not m:
        return None
    try:
        south, west, north, east = (float(m.group(i)) for i in range(1, 5))
    except ValueError:
        return None
    lat = 0.5 * (south + north)
    lon = 0.5 * (west + east)
    if 34.0 <= lat <= 72.0 and -25.0 <= lon <= 45.0:
        return "https://ovp.dresel.systems/api/interpreter"
    if 24.0 <= lat <= 75.0 and -170.0 <= lon <= -50.0:
        return "https://ovp.dresel.systems/api-na/interpreter"
    if 7.0 <= lat < 24.0 and -118.0 <= lon <= -58.0:
        return "https://ovp.dresel.systems/api-ca/interpreter"
    if -58.0 <= lat <= 13.0 and -85.0 <= lon <= -32.0:
        return "https://ovp.dresel.systems/api-sa/interpreter"
    if -36.0 <= lat < 34.0 and -20.0 <= lon <= 55.0:
        return "https://ovp.dresel.systems/api-af/interpreter"
    if -50.0 <= lat <= 0.0 and 110.0 <= lon <= 180.0:
        return "https://ovp.dresel.systems/api-oc/interpreter"
    if -12.0 <= lat <= 75.0 and 26.0 <= lon <= 180.0:
        return "https://ovp.dresel.systems/api-as/interpreter"
    return None


def _validate_overpass_json(data, content_type=""):
    if not data:
        return False, "Empty response body"
    stripped = data.lstrip()
    if not stripped.startswith(b"{"):
        snippet = stripped[:600].decode("utf-8", errors="replace")
        err_match = RE_HTML_ERROR.search(snippet)
        if err_match:
            return False, err_match.group(1).strip()
        return False, f"Non-JSON response ({content_type or 'unknown'})"
    try:
        parsed = json.loads(data.decode("utf-8"))
    except Exception as exc:
        return False, f"Invalid JSON ({exc})"
    if not isinstance(parsed, dict) or not isinstance(parsed.get("elements"), list):
        return False, "Missing Overpass elements array"
    remark = str(parsed.get("remark") or "")
    remark_low = remark.lower()
    if "runtime error" in remark_low and (
        len(parsed["elements"]) == 0
        or "out of memory" in remark_low
        or "timed out" in remark_low
    ):
        return False, f"Overpass runtime error: {remark}"
    return True, None

RE_ELEV_TERRARIUM = re.compile(r"^/api/elev/terrarium/(\d+)/(\d+)/(\d+)\.png$")
RE_ELEV_MAPTERHORN = re.compile(r"^/api/elev/mapterhorn/(\d+)/(\d+)/(\d+)\.webp$")
RE_BASEMAP_TILE = re.compile(
    r"^/api/tiles/([a-z0-9_]+)/(\d+)/(\d+)/(\d+)(?:\.(?:png|jpg|jpeg|webp))?$"
)
RE_JSONP_CB = re.compile(r"^__loraCb_[0-9A-Za-z_]{1,40}$")
DYNAMIC_PATHS = {"/health.js", "/elev-grid.js", "/geocode.js", "/tile-proxy.png"}


class BinaryLruCache:
    """Thread-safe bounded LRU cache for fetched tiles and DEM responses."""

    def __init__(self, max_entries=512, max_bytes=40 * 1024 * 1024):
        self.max_entries = max_entries
        self.max_bytes = max_bytes
        self.total_bytes = 0
        self._lock = threading.Lock()
        self._store = OrderedDict()

    def get(self, key):
        with self._lock:
            entry = self._store.get(key)
            if entry is None:
                return None
            self._store.move_to_end(key)
            return entry

    def set(self, key, content_type, data):
        size = len(data)
        if size <= 0 or size > 4 * 1024 * 1024:
            return
        with self._lock:
            old = self._store.pop(key, None)
            if old is not None:
                self.total_bytes -= len(old[1])
            while self._store and (
                len(self._store) >= self.max_entries
                or self.total_bytes + size > self.max_bytes
            ):
                _, evicted = self._store.popitem(last=False)
                self.total_bytes -= len(evicted[1])
            self._store[key] = (content_type, data)
            self.total_bytes += size


TILE_CACHE = BinaryLruCache()


def clamp_num(val, lo, hi):
    return lo if val < lo else (hi if val > hi else val)


def validate_xyz(z_str, x_str, y_str, max_zoom):
    try:
        z = int(z_str)
        x = int(x_str)
        y = int(y_str)
    except (TypeError, ValueError):
        return None
    if z < 0 or z > max_zoom:
        return None
    limit = 1 << z
    if x < 0 or x >= limit or y < 0 or y >= limit:
        return None
    return z, x, y


def fetch_upstream(url, method="GET", body=None, headers=None, timeout=TILE_TIMEOUT_SEC):
    req_headers = {"User-Agent": USER_AGENT}
    if headers:
        req_headers.update(headers)
    req = urllib.request.Request(url, data=body, headers=req_headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        data = resp.read()
        ce = (resp.headers.get("Content-Encoding") or "").lower()
        if "gzip" in ce and data:
            data = gzip.decompress(data)
        ct = resp.headers.get("Content-Type") or "application/octet-stream"
        return resp.status, ct, data


def normalize_coord_list(raw, lo, hi):
    if not raw:
        return None
    parts = [p.strip() for p in raw.split(",") if p.strip()]
    if not parts or len(parts) > 100:
        return None
    vals = []
    for p in parts:
        try:
            v = float(p)
        except ValueError:
            return None
        if not math.isfinite(v) or not (lo <= v <= hi):
            return None
        vals.append(f"{v:.6f}")
    return vals


def xy_to_ll(x, y, origin_lat, origin_lon, mpp):
    r_earth = 6378137.0
    scale = max(1e-6, float(mpp))
    cos_lat = max(1e-6, math.cos(math.radians(origin_lat)))
    lat = origin_lat - ((y * scale) / r_earth) * (180.0 / math.pi)
    lon = origin_lon + ((x * scale) / (r_earth * cos_lat)) * (180.0 / math.pi)
    return lat, lon


def lat_lon_to_tile(lat, lon, z):
    n = float(1 << z)
    x = ((lon + 180.0) / 360.0) * n
    lat_c = clamp_num(lat, -85.05112878, 85.05112878)
    lat_rad = math.radians(lat_c)
    y = ((1.0 - math.log(math.tan(lat_rad) + 1.0 / math.cos(lat_rad)) / math.pi) / 2.0) * n
    return x, y


def fetch_cached_tile_bytes(cache_key, upstream_url, fallback_ct):
    cached = TILE_CACHE.get(cache_key)
    if cached is not None:
        ct, data = cached
        return ct or fallback_ct, data
    status, ct, data = fetch_upstream(upstream_url, timeout=TILE_TIMEOUT_SEC)
    if status != 200 or not data:
        raise RuntimeError(f"Upstream HTTP {status}")
    mime = (ct.split(";")[0].strip() if ct else "") or fallback_ct
    TILE_CACHE.set(cache_key, mime, data)
    return mime, data


def build_tiled_dem_grid(provider_name, url_fn, origin_lat, origin_lon, radius_km, mpp, size):
    if PilImage is None:
        return None
    half_px = (radius_km * 1000.0) / mpp
    min_x, max_x = -half_px, half_px
    min_y, max_y = -half_px, half_px

    sw_lat, sw_lon = xy_to_ll(min_x, max_y, origin_lat, origin_lon, mpp)
    ne_lat, ne_lon = xy_to_ll(max_x, min_y, origin_lat, origin_lon, mpp)
    bounds_ll = {
        "south": sw_lat,
        "west": sw_lon,
        "north": ne_lat,
        "east": ne_lon,
    }

    z = 13 if radius_km <= 3.0 else (12 if radius_km <= 8.0 else (11 if radius_km <= 18.0 else 10))
    n_tiles = 1 << z
    t_nw_x, t_nw_y = lat_lon_to_tile(bounds_ll["north"], bounds_ll["west"], z)
    t_se_x, t_se_y = lat_lon_to_tile(bounds_ll["south"], bounds_ll["east"], z)

    min_tx = int(math.floor(t_nw_x))
    max_tx = int(math.floor(t_se_x))
    min_ty = int(clamp_num(math.floor(t_nw_y), 0, n_tiles - 1))
    max_ty = int(clamp_num(math.floor(t_se_y), 0, n_tiles - 1))
    if max_tx - min_tx > 9:
        max_tx = min_tx + 9
    if max_ty - min_ty > 9:
        max_ty = min_ty + 9

    tasks = []
    for ty in range(min_ty, max_ty + 1):
        for tx in range(min_tx, max_tx + 1):
            wx = ((tx % n_tiles) + n_tiles) % n_tiles
            tasks.append((tx, ty, wx))

    def load_one(task):
        tx, ty, wx = task
        cache_key = f"{provider_name}/{z}/{wx}/{ty}"
        url = url_fn(z, wx, ty)
        try:
            _, raw = fetch_cached_tile_bytes(cache_key, url, "image/png")
            im = PilImage.open(io.BytesIO(raw)).convert("RGB")
            return tx, ty, im.size[0], im.load()
        except Exception:
            return tx, ty, 0, None

    decoded_tiles = {}
    tile_px = 0
    with ThreadPoolExecutor(max_workers=min(6, len(tasks))) as pool:
        for tx, ty, tw, pix in pool.map(load_one, tasks):
            if pix is not None and tw > 0:
                decoded_tiles[(tx, ty)] = pix
                if tile_px == 0:
                    tile_px = tw

    if not decoded_tiles or tile_px <= 0:
        return None

    tile_cols = max_tx - min_tx + 1
    tile_rows = max_ty - min_ty + 1
    cw = tile_cols * tile_px
    ch = tile_rows * tile_px

    def decode_at(px, py):
        rel_tx = px // tile_px
        rel_ty = py // tile_px
        pix = decoded_tiles.get((min_tx + rel_tx, min_ty + rel_ty))
        if pix is None:
            return None
        lx = px - rel_tx * tile_px
        ly = py - rel_ty * tile_px
        r, g, b = pix[lx, ly]
        return (r * 256.0 + g + b / 256.0) - 32768.0

    elevations = [0.0] * (size * size)
    min_elev = float("inf")
    max_elev = float("-inf")

    for row in range(size):
        wy = min_y + (row / (size - 1)) * (max_y - min_y)
        for col in range(size):
            wx = min_x + (col / (size - 1)) * (max_x - min_x)
            lat, lon = xy_to_ll(wx, wy, origin_lat, origin_lon, mpp)
            tfx, tfy = lat_lon_to_tile(lat, lon, z)
            fx = clamp_num((tfx - min_tx) * tile_px - 0.5, 0.0, float(cw - 1))
            fy = clamp_num((tfy - min_ty) * tile_px - 0.5, 0.0, float(ch - 1))

            x0 = min(cw - 2, int(math.floor(fx)))
            y0 = min(ch - 2, int(math.floor(fy)))
            tx_frac = fx - x0
            ty_frac = fy - y0

            z00 = decode_at(x0, y0)
            z10 = decode_at(x0 + 1, y0)
            z01 = decode_at(x0, y0 + 1)
            z11 = decode_at(x0 + 1, y0 + 1)

            if z00 is not None and z10 is not None and z01 is not None and z11 is not None:
                za = z00 + tx_frac * (z10 - z00)
                zb = z01 + tx_frac * (z11 - z01)
                val = za + ty_frac * (zb - za)
            else:
                val = next((v for v in (z00, z10, z01, z11) if v is not None), 0.0)

            r_val = round(val, 1)
            elevations[row * size + col] = r_val
            if r_val < min_elev:
                min_elev = r_val
            if r_val > max_elev:
                max_elev = r_val

    if not math.isfinite(min_elev):
        min_elev = 0.0
    if not math.isfinite(max_elev):
        max_elev = 0.0

    return {
        "ok": True,
        "source": provider_name,
        "width": size,
        "height": size,
        "minX": round(min_x, 3),
        "maxX": round(max_x, 3),
        "minY": round(min_y, 3),
        "maxY": round(max_y, 3),
        "boundsLL": bounds_ll,
        "minElev": min_elev,
        "maxElev": max_elev,
        "elevations": elevations,
    }


def build_openmeteo_dem_grid(origin_lat, origin_lon, radius_km, mpp, size):
    half_px = (radius_km * 1000.0) / mpp
    min_x, max_x = -half_px, half_px
    min_y, max_y = -half_px, half_px

    sw_lat, sw_lon = xy_to_ll(min_x, max_y, origin_lat, origin_lon, mpp)
    ne_lat, ne_lon = xy_to_ll(max_x, min_y, origin_lat, origin_lon, mpp)
    bounds_ll = {
        "south": sw_lat,
        "west": sw_lon,
        "north": ne_lat,
        "east": ne_lon,
    }

    coarse_n = 16
    total_pts = coarse_n * coarse_n
    lats = []
    lons = []
    for r in range(coarse_n):
        wy = min_y + (r / (coarse_n - 1)) * (max_y - min_y)
        for c in range(coarse_n):
            wx = min_x + (c / (coarse_n - 1)) * (max_x - min_x)
            lat, lon = xy_to_ll(wx, wy, origin_lat, origin_lon, mpp)
            lats.append(f"{lat:.6f}")
            lons.append(f"{lon:.6f}")

    batch_size = 90
    coarse_elev = [0.0] * total_pts
    ok_batches = 0
    for start in range(0, total_pts, batch_size):
        end = min(total_pts, start + batch_size)
        url = (
            "https://api.open-meteo.com/v1/elevation?latitude="
            + ",".join(lats[start:end])
            + "&longitude="
            + ",".join(lons[start:end])
        )
        try:
            status, _, data = fetch_upstream(url, timeout=API_TIMEOUT_SEC)
            if status == 200:
                parsed = json.loads(data.decode("utf-8"))
                arr = parsed.get("elevation")
                if isinstance(arr, list) and len(arr) == (end - start):
                    for k, v in enumerate(arr):
                        try:
                            fv = float(v)
                            coarse_elev[start + k] = fv if math.isfinite(fv) else 0.0
                        except (TypeError, ValueError):
                            coarse_elev[start + k] = 0.0
                    ok_batches += 1
        except Exception:
            continue

    if ok_batches == 0:
        return None

    elevations = [0.0] * (size * size)
    min_elev = float("inf")
    max_elev = float("-inf")
    for row in range(size):
        v = (row / (size - 1)) * (coarse_n - 1)
        r0 = min(coarse_n - 2, int(math.floor(v)))
        fy = v - r0
        for col in range(size):
            u = (col / (size - 1)) * (coarse_n - 1)
            c0 = min(coarse_n - 2, int(math.floor(u)))
            fx = u - c0
            z00 = coarse_elev[r0 * coarse_n + c0]
            z10 = coarse_elev[r0 * coarse_n + c0 + 1]
            z01 = coarse_elev[(r0 + 1) * coarse_n + c0]
            z11 = coarse_elev[(r0 + 1) * coarse_n + c0 + 1]
            za = z00 + fx * (z10 - z00)
            zb = z01 + fx * (z11 - z01)
            val = round(za + fy * (zb - za), 1)
            elevations[row * size + col] = val
            if val < min_elev:
                min_elev = val
            if val > max_elev:
                max_elev = val

    return {
        "ok": True,
        "source": "open-meteo",
        "width": size,
        "height": size,
        "minX": round(min_x, 3),
        "maxX": round(max_x, 3),
        "minY": round(min_y, 3),
        "maxY": round(max_y, 3),
        "boundsLL": bounds_ll,
        "minElev": min_elev if math.isfinite(min_elev) else 0.0,
        "maxElev": max_elev if math.isfinite(max_elev) else 0.0,
        "elevations": elevations,
    }


def _build_elev_grid_result(qs):
    try:
        lat = float(qs.get("lat", [""])[0])
        lon = float(qs.get("lon", [""])[0])
        radius_km = float(qs.get("radiusKm", ["5"])[0])
        mpp = float(qs.get("mpp", ["10"])[0])
        size = int(float(qs.get("size", ["128"])[0]))
    except (TypeError, ValueError):
        return 400, {"ok": False, "error": "Invalid lat/lon/radiusKm/mpp/size parameter"}, None

    if (
        not math.isfinite(lat)
        or not math.isfinite(lon)
        or abs(lat) > 85.0
        or abs(lon) > 180.0
        or not math.isfinite(radius_km)
        or not math.isfinite(mpp)
    ):
        return 400, {"ok": False, "error": "Coordinates or scale out of valid bounds"}, None

    radius_km = clamp_num(radius_km, 0.5, 30.0)
    mpp = clamp_num(mpp, 0.5, 100.0)
    size = int(clamp_num(size, 32, 192))

    cache_key = f"grid/{lat:.4f}/{lon:.4f}/{radius_km:.2f}/{mpp:.2f}/{size}"
    cached = TILE_CACHE.get(cache_key)
    if cached is not None:
        _, raw_cached = cached
        return 200, None, raw_cached

    providers = (
        (
            "terrarium",
            lambda z, wx, ty: f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{wx}/{ty}.png",
        ),
        (
            "mapterhorn",
            lambda z, wx, ty: f"https://tiles.mapterhorn.com/{z}/{wx}/{ty}.webp",
        ),
    )

    result = None
    for pname, url_fn in providers:
        try:
            result = build_tiled_dem_grid(pname, url_fn, lat, lon, radius_km, mpp, size)
            if result is not None:
                break
        except Exception:
            result = None

    if result is None:
        try:
            result = build_openmeteo_dem_grid(lat, lon, radius_km, mpp, size)
        except Exception:
            result = None

    if result is None:
        return 502, {"ok": False, "error": "All upstream elevation providers failed"}, None

    raw = json.dumps(result, separators=(",", ":")).encode("utf-8")
    TILE_CACHE.set(cache_key, "application/json; charset=utf-8", raw)
    return 200, result, raw


def _build_geocode_result(qs):
    q = qs.get("q", [""])[0].strip()
    if not q or len(q) > 200:
        return 400, {"error": "Missing or overly long query parameter q"}

    enc_q = urllib.parse.quote(q)
    failures = 0

    # 1. French BAN API
    try:
        ban_url = f"https://api-adresse.data.gouv.fr/search/?q={enc_q}&limit=5"
        status, _, data = fetch_upstream(ban_url, timeout=API_TIMEOUT_SEC)
        if status == 200:
            parsed = json.loads(data.decode("utf-8"))
            feats = parsed.get("features") or []
            results = []
            for f in feats:
                coords = (f.get("geometry") or {}).get("coordinates") or []
                props = f.get("properties") or {}
                if len(coords) >= 2:
                    results.append(
                        {
                            "label": props.get("label") or props.get("name") or q,
                            "lat": float(coords[1]),
                            "lon": float(coords[0]),
                            "source": "ban",
                        }
                    )
            if results:
                return 200, results
    except Exception:
        failures += 1

    # 2. Worldwide fallback via Nominatim
    try:
        nom_url = f"https://nominatim.openstreetmap.org/search?format=json&limit=5&q={enc_q}"
        status, _, data = fetch_upstream(
            nom_url,
            headers={"Accept": "application/json"},
            timeout=API_TIMEOUT_SEC,
        )
        if status == 200:
            arr = json.loads(data.decode("utf-8"))
            results = []
            if isinstance(arr, list):
                for item in arr:
                    try:
                        lat = float(item.get("lat"))
                        lon = float(item.get("lon"))
                    except (TypeError, ValueError):
                        continue
                    results.append(
                        {
                            "label": item.get("display_name") or q,
                            "lat": lat,
                            "lon": lon,
                            "source": "nominatim",
                        }
                    )
            return 200, results
    except Exception:
        failures += 1

    if failures >= 2:
        return 502, {"error": "All geocoding services failed"}
    return 200, []


class LoRaHiveSimHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=BASE_DIR, **kwargs)

    def log_message(self, format, *args):
        if getattr(self, "_req_logged", False):
            return
        path_only = urllib.parse.urlsplit(self.path).path
        code = args[1] if len(args) > 1 else "-"
        print(f"[REQ {time.strftime('%H:%M:%S')}] {self.command} {path_only} -> {code}", flush=True)

    def _send_bytes(self, status, content_type, data, cache_control=None):
        try:
            self._req_logged = True
            path_only = urllib.parse.urlsplit(self.path).path
            print(f"[REQ {time.strftime('%H:%M:%S')}] {self.command} {path_only} -> {status}", flush=True)
            out_data = data
            use_gzip = False
            accept_enc = (self.headers.get("Accept-Encoding") or "").lower()
            if (
                status == 200
                and len(data) > 4096
                and content_type.startswith(("application/json", "text/", "application/javascript"))
                and "gzip" in accept_enc
            ):
                out_data = gzip.compress(data, compresslevel=5)
                use_gzip = True
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            if use_gzip:
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Vary", "Accept-Encoding")
            self.send_header("Content-Length", str(len(out_data)))
            if path_only.startswith("/api/") or path_only in DYNAMIC_PATHS:
                self.send_header("Access-Control-Allow-Origin", "*")
            if cache_control:
                self.send_header("Cache-Control", cache_control)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(out_data)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _send_json(self, status, payload, cache_control="no-store"):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_bytes(status, "application/json; charset=utf-8", raw, cache_control)

    def _send_jsonp(self, cb_name, payload_bytes_or_obj, status=200):
        if not cb_name or not RE_JSONP_CB.match(cb_name):
            self._send_json(400, {"error": "Invalid JSONP callback name"})
            return
        if isinstance(payload_bytes_or_obj, (bytes, bytearray)):
            json_bytes = bytes(payload_bytes_or_obj)
        else:
            json_bytes = json.dumps(payload_bytes_or_obj, separators=(",", ":")).encode("utf-8")
        # Escape '<' inside JS string payloads so '</script>' cannot appear in JSONP output
        safe_json = json_bytes.replace(b"<", b"\\u003c")
        script = b'window["' + cb_name.encode("ascii") + b'"](' + safe_json + b");\n"
        self._send_bytes(status, "application/javascript; charset=utf-8", script, "no-store")

    def end_headers(self):
        path_only = urllib.parse.urlsplit(self.path).path
        if not path_only.startswith("/api/") and path_only not in DYNAMIC_PATHS:
            ext = os.path.splitext(path_only)[1].lower()
            if path_only == "/" or ext in (".html", ".js", ".css", ".json"):
                self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def _handle_cached_upstream(self, cache_key, upstream_urls, fallback_ct, throttled=False):
        cached = TILE_CACHE.get(cache_key)
        if cached is not None:
            ct, data = cached
            self._send_bytes(200, ct or fallback_ct, data, "public, max-age=86400")
            return

        urls = upstream_urls if isinstance(upstream_urls, (list, tuple)) else [upstream_urls]
        last_err = None
        for idx, url in enumerate(urls):
            try:
                if throttled:
                    with UPSTREAM_TILE_SEM:
                        status, ct, data = fetch_upstream(url, timeout=TILE_TIMEOUT_SEC)
                else:
                    status, ct, data = fetch_upstream(url, timeout=TILE_TIMEOUT_SEC)
                if status == 200 and data:
                    mime = (ct.split(";")[0].strip() if ct else "") or fallback_ct
                    TILE_CACHE.set(cache_key, mime, data)
                    self._send_bytes(200, mime, data, "public, max-age=86400")
                    return
                last_err = f"Upstream HTTP {status}"
            except urllib.error.HTTPError as exc:
                last_err = f"Upstream HTTP {exc.code}"
                if exc.code in (403, 429, 500, 502, 503, 504) and idx + 1 < len(urls):
                    time.sleep(0.05)
                    continue
            except Exception as exc:
                last_err = f"Upstream unreachable: {exc}"
                is_timeout = isinstance(exc, TimeoutError) or isinstance(getattr(exc, "reason", None), TimeoutError)
                if idx + 1 < len(urls) and (urls[idx + 1] != url or not is_timeout):
                    time.sleep(0.05)
                    continue

        self._send_json(502, {"error": last_err or "Upstream error"})

    def _serve_basemap_tile(self, layer, xyz):
        z, x, y = xyz
        tmpl, fallback_ct = BASEMAP_TEMPLATES[layer]
        if layer == "opentopomap":
            subs = ("a", "b", "c")
            idx0 = (x + y) % 3
            urls = [
                tmpl.format(sub=subs[idx0], z=z, x=x, y=y),
                tmpl.format(sub=subs[(idx0 + 1) % 3], z=z, x=x, y=y),
            ]
            self._handle_cached_upstream(f"tile/{layer}/{z}/{x}/{y}", urls, fallback_ct, throttled=True)
        else:
            url = tmpl.format(z=z, x=x, y=y)
            self._handle_cached_upstream(f"tile/{layer}/{z}/{x}/{y}", [url, url], fallback_ct, throttled=True)

    def _handle_openmeteo(self, query):
        qs = urllib.parse.parse_qs(query, keep_blank_values=False)
        lats = normalize_coord_list(qs.get("latitude", [""])[0], -85.0, 85.0)
        lons = normalize_coord_list(qs.get("longitude", [""])[0], -180.0, 180.0)
        if lats is None or lons is None or len(lats) != len(lons):
            self._send_json(400, {"error": "Invalid latitude/longitude coordinate list"})
            return
        upstream = (
            "https://api.open-meteo.com/v1/elevation?latitude="
            + ",".join(lats)
            + "&longitude="
            + ",".join(lons)
        )
        try:
            status, _, data = fetch_upstream(upstream, timeout=API_TIMEOUT_SEC)
            if status != 200:
                self._send_json(502, {"error": f"Open-Meteo HTTP {status}"})
                return
            self._send_bytes(200, "application/json; charset=utf-8", data, "public, max-age=3600")
        except Exception as exc:
            self._send_json(502, {"error": f"Open-Meteo error: {exc}"})

    def _handle_overpass(self):
        raw_len = self.headers.get("Content-Length")
        try:
            length = int(raw_len) if raw_len is not None else 0
        except ValueError:
            self._send_json(400, {"error": "Invalid Content-Length"})
            return
        if length <= 0 or length > MAX_OVERPASS_BODY:
            self._send_json(400, {"error": "Invalid request body size"})
            return

        body = self.rfile.read(length)
        text = body.decode("utf-8", errors="replace").strip()
        if not text:
            self._send_json(400, {"error": "Empty Overpass query"})
            return
        if text.startswith("data="):
            encoded_body = text.encode("utf-8")
            raw_query = urllib.parse.unquote_plus(text[5:])
        else:
            encoded_body = ("data=" + urllib.parse.quote(text)).encode("utf-8")
            raw_query = text

        dresel_mirror = _select_dresel_mirror(raw_query)
        candidates = []
        with _OVERPASS_LOCK:
            last_mirror, last_ts = _LAST_GOOD_OVERPASS
            if last_mirror and (time.monotonic() - last_ts) < 600.0:
                if "ovp.dresel.systems" not in last_mirror or last_mirror == dresel_mirror:
                    candidates.append(last_mirror)

        for m in (
            dresel_mirror,
            "https://overpass-api.de/api/interpreter",
            "https://maps.vk.com/osm/tools/overpass/api/interpreter",
            "https://lz4.overpass-api.de/api/interpreter",
        ):
            if m and m not in candidates:
                candidates.append(m)

        errors = []
        deadline = time.monotonic() + OVERPASS_TOTAL_BUDGET_SEC
        for mirror in candidates:
            remaining = deadline - time.monotonic()
            if remaining < 5.0:
                errors.append("Overpass total timeout budget reached")
                break
            try:
                status, ct, data = fetch_upstream(
                    mirror,
                    method="POST",
                    body=encoded_body,
                    headers={
                        "Content-Type": "application/x-www-form-urlencoded",
                        "Accept-Encoding": "gzip",
                    },
                    timeout=min(OVERPASS_TIMEOUT_SEC, remaining),
                )
                if status != 200:
                    errors.append(f"{mirror}: HTTP {status}")
                    continue
                ok, err_reason = _validate_overpass_json(data, ct)
                if ok:
                    with _OVERPASS_LOCK:
                        _LAST_GOOD_OVERPASS[0] = mirror
                        _LAST_GOOD_OVERPASS[1] = time.monotonic()
                    self._send_bytes(200, "application/json; charset=utf-8", data, "no-store")
                    return
                errors.append(f"{mirror}: {err_reason}")
            except Exception as exc:
                errors.append(f"{mirror}: {exc}")

        self._send_json(502, {"error": "; ".join(errors[:4]) or "Overpass mirrors unreachable"})

    def do_GET(self):
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path

        if path == "/api/health":
            self._send_json(200, {"ok": True, "proxy": True, "version": APP_VERSION})
            return

        if path == "/health.js":
            qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=False)
            cb = qs.get("cb", [""])[0]
            self._send_jsonp(cb, {"ok": True, "proxy": True, "version": APP_VERSION}, 200)
            return

        if path == "/api/elev/grid":
            qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=False)
            status, payload, raw = _build_elev_grid_result(qs)
            if status == 200 and raw is not None:
                self._send_bytes(200, "application/json; charset=utf-8", raw, "public, max-age=3600")
            else:
                self._send_json(status, payload)
            return

        if path == "/elev-grid.js":
            qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=False)
            cb = qs.get("cb", [""])[0]
            if not cb or not RE_JSONP_CB.match(cb):
                self._send_json(400, {"error": "Invalid JSONP callback name"})
                return
            status, payload, raw = _build_elev_grid_result(qs)
            if status == 200 and raw is not None:
                self._send_jsonp(cb, raw, 200)
            else:
                self._send_jsonp(cb, payload or {"ok": False, "error": "Elevation unavailable"}, 200)
            return

        m = RE_ELEV_TERRARIUM.match(path)
        if m:
            xyz = validate_xyz(m.group(1), m.group(2), m.group(3), 15)
            if xyz is None:
                self._send_json(400, {"error": "Invalid terrarium tile coordinates"})
                return
            z, x, y = xyz
            url = f"https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"
            self._handle_cached_upstream(f"terrarium/{z}/{x}/{y}", url, "image/png")
            return

        m = RE_ELEV_MAPTERHORN.match(path)
        if m:
            xyz = validate_xyz(m.group(1), m.group(2), m.group(3), 15)
            if xyz is None:
                self._send_json(400, {"error": "Invalid mapterhorn tile coordinates"})
                return
            z, x, y = xyz
            url = f"https://tiles.mapterhorn.com/{z}/{x}/{y}.webp"
            self._handle_cached_upstream(f"mapterhorn/{z}/{x}/{y}", url, "image/webp")
            return

        if path == "/api/elev/openmeteo":
            self._handle_openmeteo(parsed.query)
            return

        if path == "/tile-proxy.png":
            qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=False)
            layer = qs.get("layer", [""])[0]
            if layer not in BASEMAP_TEMPLATES:
                self._send_json(404, {"error": f"Unknown basemap layer: {layer}"})
                return
            xyz = validate_xyz(qs.get("z", [""])[0], qs.get("x", [""])[0], qs.get("y", [""])[0], BASEMAP_MAX_ZOOM.get(layer, 18))
            if xyz is None:
                self._send_json(400, {"error": "Invalid tile coordinates"})
                return
            self._serve_basemap_tile(layer, xyz)
            return

        m = RE_BASEMAP_TILE.match(path)
        if m:
            layer = m.group(1)
            if layer not in BASEMAP_TEMPLATES:
                self._send_json(404, {"error": f"Unknown basemap layer: {layer}"})
                return
            xyz = validate_xyz(m.group(2), m.group(3), m.group(4), BASEMAP_MAX_ZOOM.get(layer, 18))
            if xyz is None:
                self._send_json(400, {"error": "Invalid tile coordinates"})
                return
            self._serve_basemap_tile(layer, xyz)
            return

        if path == "/api/geocode":
            qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=False)
            status, payload = _build_geocode_result(qs)
            self._send_json(status, payload, "public, max-age=300" if status == 200 else "no-store")
            return

        if path == "/geocode.js":
            qs = urllib.parse.parse_qs(parsed.query, keep_blank_values=False)
            cb = qs.get("cb", [""])[0]
            if not cb or not RE_JSONP_CB.match(cb):
                self._send_json(400, {"error": "Invalid JSONP callback name"})
                return
            status, payload = _build_geocode_result(qs)
            if status == 200:
                self._send_jsonp(cb, payload, 200)
            else:
                self._send_jsonp(cb, {"ok": False, "error": payload.get("error", "Geocode failed")}, 200)
            return

        if path.startswith("/api/"):
            self._send_json(404, {"error": "Unknown API endpoint"})
            return

        try:
            super().do_GET()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_OPTIONS(self):
        try:
            self._req_logged = True
            path_only = urllib.parse.urlsplit(self.path).path
            print(f"[REQ {time.strftime('%H:%M:%S')}] OPTIONS {path_only} -> 204", flush=True)
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Max-Age", "86400")
            self.send_header("Content-Length", "0")
            self.end_headers()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_HEAD(self):
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path == "/api/health":
            self._send_json(200, {"ok": True, "proxy": True, "version": APP_VERSION})
            return
        try:
            super().do_HEAD()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def do_POST(self):
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path == "/api/overpass":
            self._handle_overpass()
            return
        if parsed.path.startswith("/api/"):
            self._send_json(404, {"error": "Unknown API endpoint"})
            return
        self.send_error(HTTPStatus.METHOD_NOT_ALLOWED)


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True
    daemon_threads = True


def main():
    def _handle_sigterm(_signum, _frame):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, _handle_sigterm)
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("image/webp", ".webp")
    port = int(sys.argv[1]) if len(sys.argv) > 1 else int(os.environ.get("PORT", "8080"))
    server = ReusableThreadingHTTPServer(("0.0.0.0", port), LoRaHiveSimHandler)
    print(f"LoRaHiveSim v{APP_VERSION} server listening on http://0.0.0.0:{port}", flush=True)
    try:
        server.serve_forever()
    except (KeyboardInterrupt, SystemExit):
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
