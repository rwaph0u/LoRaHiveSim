# LoRaHiveSim — v1.7.9

> **Realistic 868 MHz LoRa terrain, relief & relay placement planner** featuring **3D DEM relief with ITU-R P.526 Deygout diffraction**, **open-source basemaps (OpenTopoMap, OpenStreetMap, IGN France Plan V2 & Satellite)**, **AWS Terrarium & `.ASC` DEM loaders**, **one-click Overpass OSM obstacles with 2.5D heights**, **Fresnel & terrain elevation profile charts**, **automatic relay spot suggestions**, **Two-Ray Ground RF propagation**, **coverage heatmap**, and **bilingual mobile-first UI (EN/FR)**.  
> License: **MIT**

---

## 🚀 Overview

LoRaHiveSim simulates **868 MHz LoRa propagation** between **mesh hives (relaying by default, toggleable per hive for battery-only leaves)**, **optional dedicated hilltop relays (solar/mains masts)**, and a **central server / gateway** over real terrain. It helps you decide **where to place hives and relays on hills or high ground, what mast heights/gains are required, and how LoRa settings (SF/BW/margin) perform across real relief and buildings/forests**.

- **Version**: 1.7.9 (SemVer)
- **Languages**: English / French (auto-detected, switchable)
- **License**: MIT

---

## 🗂️ Files & Installation

No build step required — run the included local HTTP server (recommended: includes a same-origin tile/DEM proxy & cache), use Docker, or serve with any static HTTP server:

```bash
python3 server.py 8080
```

Or run with **Docker** / **Docker Compose** (includes Python 3.12 + Pillow for server-side DEM decoding):

```bash
docker build -t lorahivesim .
docker run -d --name lorahivesim -p 8080:8080 lorahivesim
```

```bash
docker compose up -d --build
```

```
server.py
requirements.txt
Dockerfile
docker-compose.yml
.dockerignore
index.html
styles.css
i18n.js
physics.js
spatial-index.js
map-data.js
geo-import-worker.js
app.js
tests/physics.test.js
```

---

## ✨ Features

- **Real Terrain Relief & Diffraction (ITU-R P.526 Deygout)**:
  - Samples terrain grids (`Float32Array` bilinear interpolation) with $k = 4/3$ Earth curvature bulge ($R_{\text{eff}} = 8495\text{ km}$) and single/double-edge Deygout knife-edge diffraction loss.
  - Combines **Two-Ray Ground** reflection and path mean-terrain antenna height clearance without double-counting horizon diffraction.
- **Open-Source Maps, Elevation & Obstacle Auto-Import**:
  - **Place Search / GPS**: geocoding via French BAN API (`api-adresse.data.gouv.fr`) + Nominatim + direct `lat, lon` or `(lat, lon)` entry.
  - **Basemaps**: OpenTopoMap (contours), OpenStreetMap, IGN Plan V2 (FR), IGN Satellite Ortho (FR).
  - **Elevation Sources**: multi-provider DEM chain (AWS Mapzen Terrarium → Mapterhorn Terrarium → Open-Meteo Elevation, via same-origin proxy when using `server.py` or direct CORS on static hosting), local **ESRI `.ASC` DEM** files, and built-in **Demo Hill / Demo Valley** offline presets with shaded relief + contour lines.
  - **Overpass OSM Obstacles**: one-click import of buildings (`height` / `building:levels` -> 2.5D heights), forests, water, cliffs, and landuse polygons.
- **Interactive Planning & Relay Decision Tools**:
  - **Fresnel & Elevation Profile (`📈`)**: displays ground silhouette + Earth bulge, line-of-sight, 60% 1st Fresnel ellipsoid (green/amber/red), diffraction loss, and blocking ridge crest.
  - **Automatic Relay Spot Advisor (`★`)**: sweeps the terrain/viewport to propose top relay locations maximizing reliable hive connectivity with clickable `★1`–`★3` markers.
  - **Dedicated Relays, Mobile Responsive Drawer, Coverage Heatmap (`📶`) & Live RF Links**: hop-bounded routing, bidirectional fade margins, Co-SF 6 dB capture collisions, CAD relay backoff, shadow fading, EU868 1% duty-cycle, and v9 JSON save/load.

---

## ⚙️ LoRa & RF Parameters (European defaults)

| Parameter | Description | Default |
| --------- | ----------- | ------- |
| Model | Propagation model | Two-Ray Ground + Deygout Relief |
| Frequency | MHz | 868 |
| TX Power | dBm | 14 |
| Fade Margin | Reliability margin | 10 dB |
| SF / BW / CR | LoRa modulation | SF7 / 125 kHz / 4/5 |
| Server / Relay / Hive | Default height & gain | 10m +5dBi / 5m +3dBi / 1.2m 0dBi |
| Meters/px | Scale world ↔ screen | 2 m/px (auto-scaled on terrain load) |

---

## 🧱 Realistic Material-Based 2.5D Obstacles (ITU-R P.833 / P.2040 @ 868 MHz)

Obstacles apply Beer-Lambert field attenuation scaled by 3D Fresnel roof clearance ($z_{\text{top}} = z_{\text{ground}} + h_{\text{obstacle}}$ vs $0.6 R_1$):

| Material  | ID          | Alpha α (Np/m) | Default Height | Loss (dB/m) | Notes |
| --------- | ----------- | -------------- | -------------- | ----------- | ----- |
| Field     | `field`     | 0.0005         | 0.5 m          | 0.004       | Open grassland |
| Water     | `water`     | 0.001          | 0 m            | 0.009       | Open lake/river surface |
| Sand      | `sand`      | 0.002          | 0 m            | 0.017       | Open beach / sand |
| Wood      | `wood`      | 0.015          | 12 m           | 0.130       | Park / sparse hedgerows |
| Forest    | `forest`    | 0.025          | 16 m           | 0.217       | ITU-R P.833 dense woodland |
| Urban Mix | `urban_mix` | 0.045          | 10 m           | 0.391       | Suburban residential area |
| Default   | `default`   | 0.10           | 8 m            | 0.869       | Moderate obstacle |
| Brick     | `brick`     | 0.18           | 8 m            | 1.563       | Typical house / masonry |
| Concrete  | `concrete`  | 0.35           | 12 m           | 3.040       | Concrete warehouse / building |
| Rock      | `rock`      | 0.60           | 10 m           | 5.212       | Rocky ridge / cliff |
| Metal     | `metal`     | 0.90           | 8 m            | 7.817       | Metal hangar / silo |

---

## 🧪 Automated Tests

```bash
node --check physics.js map-data.js spatial-index.js geo-import-worker.js i18n.js app.js
node --test tests/physics.test.js
```

---

## 📜 Changelog

- **1.7.9** — Signal-strength-driven wavefronts (`marginSectors`/`lossSectors` computed with real terrain diffraction + path loss + incremental obstacles: dims/thins under attenuation and cleanly cuts off below 0 dB LoRa sensitivity while preserving high contrast) and removed duplicate inner orange server ACK halo so only the true expanding orange ACK wave emits.
- **1.7.8** — Fixed 20 km Overpass OSM obstacle loading (128 MB Overpass RAM cap, adaptive timeout + readable timeout error, regional Dresel mirror prioritized, buildings capped to ±5 km with automatic forest-only fallback at >5 km, gzip upstream/downstream proxy compression, adaptive polygon simplification) and added a high-contrast 3-layer server ping/ACK pulse & locator ring.
- **1.7.7** — Quick tools (+Hive, +Relay, +Obs, focus, measure) now also shown in the top bar on desktop.
- **1.7.6** — Radius change now shows a "click Load Relief to apply" hint; stale measurement cleared when relief reloaded.
- **1.7.5** — Unmapped-clutter loss now defaults to 0 dB/km (pure computed physics); optional.
- **1.7.4** — New "unmapped clutter (dB/km)" loss (default 3) for hedges/lone trees absent from OSM; tunable and saved with state.
- **1.7.3** — 🌲 button in the top bar to hide/show obstacles (they keep affecting the network).
- **1.7.2** — Coverage computed once over fixed bounds (relief extent or radio range), progressively, independent of the camera: pan/zoom no longer changes it.
- **1.7.1** — Overpass: dropped broken mirror (private.coffee: `open64 … osm3s_osm_base`), error message now lists every endpoint tried.
- **1.7.0** — **UX & coverage overhaul**: coverage heatmap now sampled on a world-anchored lattice (stable when panning) and limited to the loaded relief; imported OSM/GeoJSON obstacles are locked (not draggable); new "Show obstacles" toggle and "Clear obstacles" button; demo-terrain and "Suggest relay spots" UI removed; sidebar simplified (collapsible sections, duplicate geo fields hidden); explicit health-pill legend and profile-chart legend; relief grid raised to 192×192.
- **1.6.6** — **Resilient Overpass OSM Obstacle Loading**:
  - Added strict Overpass JSON vs XML/HTML error validation (`_validate_overpass_json` & `parseOverpassResponseText`) and automatic multi-mirror failover (`overpass-api.de`, regional `ovp.dresel.systems`, `maps.vk.com`, `overpass.private.coffee`) in [`server.py`](server.py) and [`map-data.js`](map-data.js).
- **1.6.5** — **Constant Screen-Space Node Sizing, Deep `z=19` Map Zoom & Smooth Tile Fallback**:
  - Kept server, relay, hive, selection rings, ACK halos, obstacle borders, and haloed labels at crisp constant screen pixel sizes regardless of zoom level, and fixed zoom-aware hit-testing/snap radii.
  - Raised zoom ceiling down to `0.05 m/px` with full Web Mercator `z=19` support for IGN Satellite/Plan and OpenStreetMap (`maxZoom: 16` overzoomed cleanly for OpenTopoMap) plus ancestor-tile fallback while zooming.
- **1.6.3** — **Universal Reverse-Proxy / Subpath & JSONP DEM Reliability + Mesh-by-Default Hives**:
  - Added [`server.py`](server.py) with both same-origin `/api/*` endpoints (`/api/elev/grid` server-decoded DEM, `/api/tiles/*`, `/api/geocode`, `/api/overpass`) and root-level `.js` JSONP + tile fallbacks (`health.js`, `elev-grid.js`, `geocode.js`, `tile-proxy.png`).
  - Enabled **mesh relaying by default** on hives (`canRelay: true`) while keeping optional dedicated hilltop relays (`+ Relay`), and improved parenthesized `(lat, lon)` coordinate paste parsing.
- **1.6.0** — **3D Terrain Relief, Open-Source Maps, Fresnel Profiles & Relay Spot Advisor**:
  - Added terrain elevation grid (`Float32Array`), $k=4/3$ Earth bulge, and symmetric **ITU-R P.526 Deygout diffraction** in [`physics.js`](physics.js).
  - Added 2.5D obstacle roof clearance (`heightM` from OSM tags `height`/`building:levels` or material defaults).
  - Created [`map-data.js`](map-data.js) for Web Mercator basemaps (OpenTopoMap, OSM, IGN Plan V2 / Ortho), AWS Terrarium elevation tiles, ESRI `.ASC` DEM import, Horn hillshade + contour rendering, place search (BAN + Nominatim), and Overpass OSM obstacle auto-import.
  - Added interactive **Fresnel Elevation Profile** panel, ground altitude readouts, **Demo Hill / Demo Valley** offline terrain presets, **★ Suggest relay spots** advisor (with click-to-place), and v9 JSON state persistence.
- **1.5.0** — **Realistic Terrestrial RF Propagation & Relay Placement Planner**.
- **1.4.0** — **Math, RF Physics, Geometry, BVH & Mobile Responsive Overhaul**.
- **1.3.x** — Priority selection, physical vs visual alpha split, angle/sector mapping fixes, cumulative attenuation.
- **1.2.0** — Material-based obstacles, Web Worker GeoJSON import, spatial index scaffold.
- **1.0.0** — First stable release.

