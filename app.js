const APP_VERSION = window.APP_VERSION || "1.7.9";

const P = window.LoRaPhysics;
const {
  NEPER_TO_DB,
  TWO_PI,
  MATERIALS,
  PROPAGATION_MODELS,
  clamp,
  isNum,
  getMaterialAlpha,
  getMaterialRgb,
  getMaterialDefaultHeight,
  getObstacleAlpha,
  mapGeoFeatureToMaterial,
  parseObstacleHeightM,
  loraSensitivityDbm,
  radioHorizonMeters,
  fresnelRadiusMeters,
  calcLinkRangeMeters,
  gaussianSample,
  loraTimeOnAirMs,
  waveEaseProgress,
  angleFromPoint,
  sectorIndexFromAngle,
  sectorRange,
  getPolygonBounds,
  obstacleContainsPoint,
  obstacleAngularSpan,
  rayObstaclePathLength,
  sampleTerrainElevation,
  computeTerrainProfile,
  evaluateLink,
  analyzeNetwork,
  generateSyntheticTerrain,
  suggestRelayPositions,
  llToXY,
  xyToLL,
  latLonToTile,
  tileToLatLon,
  cleanPolygonRing,
  polygonAreaXY
} = P;

const MapData = window.LoRaMapData || {};
const {
  BASEMAP_LAYERS = {},
  TileCache,
  parseLatLonString,
  searchPlace,
  loadTerrariumTerrain,
  parseEsriAsciiGrid,
  renderHillshadeCanvas,
  fetchOverpassObstacles
} = MapData;

// --- DOM ---
const playground = document.getElementById("playground");
const canvas = document.getElementById("simCanvas");
const ctx = canvas.getContext("2d");
const logs = document.getElementById("logs");
const debugLogs = document.getElementById("debugLogs");
const statePre = document.getElementById("state");
const statsPre = document.getElementById("statsPre");
const minimap = document.getElementById("minimap");
const mctx = minimap.getContext("2d");
const minimapWrap = document.getElementById("minimapWrap");

// Drawer & Mobile HUD
const drawerBackdrop = document.getElementById("drawerBackdrop");
const drawerToggleBtn = document.getElementById("drawerToggleBtn");
const drawerCloseBtn = document.getElementById("drawerCloseBtn");
const quickAddHiveBtn = document.getElementById("quickAddHiveBtn");
const quickAddRelayBtn = document.getElementById("quickAddRelayBtn");
const quickAddObsBtn = document.getElementById("quickAddObsBtn");
const coverageToggleBtn = document.getElementById("coverageToggleBtn");
const quickFocusBtn = document.getElementById("quickFocusBtn");
const quickMeasureBtn = document.getElementById("quickMeasureBtn");
const minimapToggleBtn = document.getElementById("minimapToggleBtn");
const networkHealthPill = document.getElementById("networkHealthPill");
const placeModeBanner = document.getElementById("placeModeBanner");
const placeModeText = document.getElementById("placeModeText");
const cancelPlaceBtn = document.getElementById("cancelPlaceBtn");
const canvasMeasurePill = document.getElementById("canvasMeasurePill");
const zoomInBtn = document.getElementById("zoomInBtn");
const zoomOutBtn = document.getElementById("zoomOutBtn");
const selectionQuickBar = document.getElementById("selectionQuickBar");
const selQuickLabel = document.getElementById("selQuickLabel");
const selQuickSendBtn = document.getElementById("selQuickSendBtn");
const selQuickProfileBtn = document.getElementById("selQuickProfileBtn");
const selQuickEditBtn = document.getElementById("selQuickEditBtn");
const selQuickDeleteBtn = document.getElementById("selQuickDeleteBtn");
const elevationProfilePanel = document.getElementById("elevationProfilePanel");
const profileTitle = document.getElementById("profileTitle");
const profileSummary = document.getElementById("profileSummary");
const profileCloseBtn = document.getElementById("profileCloseBtn");
const profileCanvas = document.getElementById("profileCanvas");
const mapAttribution = document.getElementById("mapAttribution");

// Buttons
const focusServerBtn = document.getElementById("focusServerBtn");
const measureToggleBtn = document.getElementById("measureToggleBtn");
const measurePanel = document.getElementById("measurePanel");
const measureResult = document.getElementById("measureResult");
const measureClearBtn = document.getElementById("measureClearBtn");

// Map & Terrain (Relief)
const mapTerrainHeader = document.getElementById("mapTerrainHeader");
const mapTerrainBody = document.getElementById("mapTerrainBody");
const mapSearchInput = document.getElementById("mapSearchInput");
const mapSearchBtn = document.getElementById("mapSearchBtn");
const mapSearchResults = document.getElementById("mapSearchResults");
const mapLatInput = document.getElementById("mapLatInput");
const mapLonInput = document.getElementById("mapLonInput");
const mapRadiusSelect = document.getElementById("mapRadiusSelect");
const basemapSelect = document.getElementById("basemapSelect");
const basemapOpacity = document.getElementById("basemapOpacity");
const loadRealTerrainBtn = document.getElementById("loadRealTerrainBtn");
const loadOsmObstaclesBtn = document.getElementById("loadOsmObstaclesBtn");
const importDemBtn = document.getElementById("importDemBtn");
const importDemFile = document.getElementById("importDemFile");
const osmIncludeBuildingsChk = document.getElementById("osmIncludeBuildingsChk");
const showHillshadeChk = document.getElementById("showHillshadeChk");
const use3dObstaclesChk = document.getElementById("use3dObstaclesChk");
const clearTerrainBtn = document.getElementById("clearTerrainBtn");
const clearObstaclesBtn = document.getElementById("clearObstaclesBtn");
const showObstaclesChk = document.getElementById("showObstaclesChk");
const obstacleToggleBtn = document.getElementById("obstacleToggleBtn");
const mapStatus = document.getElementById("mapStatus");

// Context & Selection Panels
const obCtxHint = document.getElementById("obCtxHint");
const lblRadius = document.getElementById("lblRadius");
const lblHeight = document.getElementById("lblHeight");
const lblMaterial = document.getElementById("lblMaterial");
const lblLoss = document.getElementById("lblAbsorption");
const obsRadiusInput = document.getElementById("obsRadius");
const obsRadiusNum   = document.getElementById("obsRadiusNum");
const obsHeightInput = document.getElementById("obsHeight");
const obsLossInput   = document.getElementById("obsAbsorption");
const obsLossNum     = document.getElementById("obsAbsorptionNum");
const obsMaterial    = document.getElementById("obsMaterial");

const noSelection = document.getElementById("noSelection");
const selHivePanel = document.getElementById("selHivePanel");
const selHiveId = document.getElementById("selHiveId");
const selHiveAlt = document.getElementById("selHiveAlt");
const selHiveHeight = document.getElementById("selHiveHeight");
const selHiveGain = document.getElementById("selHiveGain");
const selHiveTxDbm = document.getElementById("selHiveTxDbm");
const selHiveCanRelay = document.getElementById("selHiveCanRelay");
const selHiveLinkInfo = document.getElementById("selHiveLinkInfo");
const txPower = document.getElementById("txPower");
const txPowerNum = document.getElementById("txPowerNum");

const selRelayPanel = document.getElementById("selRelayPanel");
const selRelayId = document.getElementById("selRelayId");
const selRelayAlt = document.getElementById("selRelayAlt");
const selRelayHeight = document.getElementById("selRelayHeight");
const selRelayGain = document.getElementById("selRelayGain");
const selRelayTxDbm = document.getElementById("selRelayTxDbm");
const selRelayLinkInfo = document.getElementById("selRelayLinkInfo");

const selServerPanel = document.getElementById("selServerPanel");
const selServerId = document.getElementById("selServerId");
const selServerAlt = document.getElementById("selServerAlt");
const selServerHeight = document.getElementById("selServerHeight");
const selServerGain = document.getElementById("selServerGain");
const selServerTxDbm = document.getElementById("selServerTxDbm");

const selObstaclePanel = document.getElementById("selObstaclePanel");
const selObstacleId = document.getElementById("selObstacleId");
const selObstacleRadiusRow = document.getElementById("selObstacleRadiusRow");
const selObsRadius = document.getElementById("selObsRadius");
const selObsRadiusNum = document.getElementById("selObsRadiusNum");
const selObsHeight = document.getElementById("selObsHeight");
const selObsMaterial = document.getElementById("selObsMaterial");
const selObsAbsorption = document.getElementById("selObsAbsorption");
const selObsAbsorptionNum = document.getElementById("selObsAbsorptionNum");

const deleteBtn = document.getElementById("deleteBtn");
const resetBtn = document.getElementById("resetBtn");
const resetStatsBtn = document.getElementById("resetStatsBtn");
const copyShareUrlBtn = document.getElementById("copyShareUrlBtn");
const loadFromUrlBtn = document.getElementById("loadFromUrlBtn");

// LoRa & Propagation params
const propModelInput = document.getElementById("propModelInput");
const sfInput = document.getElementById("sfInput");
const bwInput = document.getElementById("bwInput");
const crInput = document.getElementById("crInput");
const mppInput = document.getElementById("mppInput");
const realisticChk = document.getElementById("realisticChk");
const freqInput = document.getElementById("freqInput");
const txDbmInput = document.getElementById("txDbmInput");
const fadeMarginInput = document.getElementById("fadeMarginInput");
const showLinksChk = document.getElementById("showLinksChk");
const showCoverageChk = document.getElementById("showCoverageChk");
const shadowFadingChk = document.getElementById("shadowFadingChk");
const dutyCycleChk = document.getElementById("dutyCycleChk");

// Import/Export
const accHeader = document.getElementById("accHeader");
const accBody = document.getElementById("accBody");
const exportBtn = document.getElementById("exportBtn");
const exportToZoneBtn = document.getElementById("exportToZoneBtn");
const copyExportBtn = document.getElementById("copyExportBtn");
const importBtn = document.getElementById("importBtn");
const importFile = document.getElementById("importFile");
const exportArea = document.getElementById("exportArea");
const importArea = document.getElementById("importArea");
const importFromZoneBtn = document.getElementById("importFromZoneBtn");
const clearImportBtn = document.getElementById("clearImportBtn");

// Geo
const geoHeader = document.getElementById("geoHeader");
const geoBody = document.getElementById("geoBody");
const geoLat = document.getElementById("geoLat");
const geoLon = document.getElementById("geoLon");
const geoMPP = document.getElementById("geoMPP");
const geoOptimize = document.getElementById("geoOptimize");
const geoTolerance = document.getElementById("geoTolerance");
const geoProgress = document.getElementById("geoProgress");
const geoProgressText = document.getElementById("geoProgressText");
const geoJsonArea = document.getElementById("geoJsonArea");
const loadGeoBtn = document.getElementById("loadGeoBtn");

// Model toggles
const cumulativeChk = document.getElementById("cumulativeChk");
const maxAttenuationInput = document.getElementById("maxAttenuationInput");
const clutterInput = document.getElementById("clutterInput");
const debugAngleChk = document.getElementById("debugAngleChk");

// Palette drag + click/tap to place
const paletteHiveItem = document.querySelector('.rucherItem');
const paletteRelayItem = document.querySelector('.relayItem');
const paletteObsItem = document.querySelector('.obstacleItem');
if (paletteHiveItem) {
  paletteHiveItem.addEventListener('dragstart', startDrag);
  paletteHiveItem.addEventListener('click', () => setPlaceMode(placeMode === 'hive' ? null : 'hive'));
}
if (paletteRelayItem) {
  paletteRelayItem.addEventListener('dragstart', startDrag);
  paletteRelayItem.addEventListener('click', () => setPlaceMode(placeMode === 'relay' ? null : 'relay'));
}
if (paletteObsItem) {
  paletteObsItem.addEventListener('dragstart', startDrag);
  paletteObsItem.addEventListener('click', () => setPlaceMode(placeMode === 'obstacle' ? null : 'obstacle'));
}

// --- Model ---
let hives = [];
let relays = [];
let obstacles = []; // {id,type:'circle',x,y,radius,heightM,material,k,absorption,loss} OR {id,type:'polygon',points,bounds,heightM,material,k,absorption,loss}
const server = {
  x: 450,
  y: 280,
  id: "Central Server",
  role: 'server',
  txPowerDbm: 14,
  heightM: 10,
  antennaGainDbi: 5,
  canRelay: true,
  dutyBlockedUntil: 0
};

// --- Performance Optimization ---
let spatialIndex = new SpatialIndex(); // Stores obstacles ONLY
let geoWorker = null;
let path2DCache = new Map(); // World-space Path2D cache keyed by polygon obstacle id

// Coverage & Hillshade offscreen canvases
const covCanvas = document.createElement('canvas');
const covCtx = covCanvas.getContext('2d');
let showObstacles = true;
let covBounds = null;
let coverageDirty = true;
let coverageRefineTimer = null;

// Terrain, Basemap & Relay Advisor State
let currentTerrain = null;
const hillshadeCanvas = document.createElement('canvas');
let suggestedRelays = [];
let profileDismissed = false;
let geoRef = {
  enabled: false,
  originLat: 45.8326,
  originLon: 6.8652,
  radiusKm: 5,
  placeName: '',
  basemap: 'none',
  basemapOpacity: 0.72,
  showHillshade: true
};
const tileCache = TileCache ? new TileCache(220, null) : null;

// Network graph analysis
let networkDirty = true;
let networkAnalysis = null;

// Visual / legacy engine
let waveSpeed = 3;
let attenuation = 0.005;
let baseRange = 340;
let baseRxThresh = 0.08;

// Wave timing & LoRa parameters
const WAVE_DURATION_MS = 10000;
let lora = { sf: 7, bw: 125, cr: 5 };
let maxRetrans = 2;

// Radio / propagation / planning parameters
let metersPerPixel = 2;
let fMHz = 868;
let txDbmDefault = 14;
let realistic = true;
let propagationModel = 'two_ray';
let fadeMarginDb = 10;
let showLinks = true;
let showCoverage = false;
let shadowFading = false;
let enforceDutyCycle = false;
let use3dObstacles = true;

const SECTORS = 72;
const SECTOR_RAD = TWO_PI / SECTORS;
const ALL_SECTORS = Array.from({ length: SECTORS }, (_, i) => i);
const SECTOR_COS = new Float64Array(SECTORS);
const SECTOR_SIN = new Float64Array(SECTORS);
for (let s = 0; s < SECTORS; s++) {
  const th = (s + 0.5) * SECTOR_RAD;
  SECTOR_COS[s] = Math.cos(th);
  SECTOR_SIN[s] = Math.sin(th);
}

let MAX_OBSTACLE_DB = 35;
let CLUTTER_DB_PER_KM = 0;
let ALPHA_MIN = 0.08;
let useCumulativeAttenuation = true;
let DEBUG_ANGLE = false;

let waves = [];
let pendingRelays = [];
let seqCounter = 1;
let obsCounter = 1;
let hiveCounter = 1;
let relayCounter = 1;

function nextHiveId() {
  let id;
  do {
    id = `Hive ${hiveCounter++}`;
  } while (hives.some(h => h.id === id));
  return id;
}

function nextRelayId() {
  let id;
  do {
    id = `Relay ${relayCounter++}`;
  } while (relays.some(r => r.id === id));
  return id;
}

const camera = { x: 0, y: 0, scale: 1 };
const minScale = 0.01;
const MIN_GROUND_MPP = 0.05; // allow zooming in to 5 cm/px (~50m across 1000px viewport, past z=19)
function getMaxScale() {
  return clamp(metersPerPixel / MIN_GROUND_MPP, 20, 1000);
}
let viewWidth = 1000, viewHeight = 640, viewDpr = 1;
let hasInitializedViewport = false;

let selected = null;
let currentDrag = null;
let panning = false;
let spaceDown = false;
let lastMouse = { x: 0, y: 0 };

const serverSeen = new Set();

const stats = {
  dataSent: 0, dataDelivered: 0, originAcked: 0,
  relaysData: 0, relaysAck: 0,
  ttlDrops: 0, shadowDrops: 0, collisionDrops: 0, dutyCycleDrops: 0, dupIgnored: 0,
  deliveries: 0, totalHops: 0, latencySumMs: 0, radioRttSumMs: 0
};
const emittedAt = new Map();

let stateDirty = true;
let statsDirty = true;

// Measure & Tap-to-place modes
let measureMode = false;
let measurePts = []; // [{x,y,label}], world coords
let placeMode = null; // 'hive' | 'relay' | 'obstacle' | null

// --- i18n ---
const langSelect = document.getElementById("langSelect");
let currentLang = detectDefaultLang();
langSelect.value = currentLang;
applyI18n(currentLang);
langSelect.addEventListener("change", () => {
  currentLang = langSelect.value;
  applyI18n(currentLang);
  setSelected(selected);
  if (placeMode) setPlaceMode(placeMode);
  stateDirty = true;
});

// --- RF Parameters & Network Analysis ---
function getRfParams() {
  return {
    metersPerPixel,
    fMHz,
    sf: lora.sf,
    bw: lora.bw,
    model: propagationModel,
    cumulative: useCumulativeAttenuation,
    maxObstacleDb: MAX_OBSTACLE_DB,
    clutterDbPerKm: CLUTTER_DB_PER_KM,
    fadeMarginDb,
    txDbmDefault,
    maxRetrans,
    terrain: currentTerrain,
    use3dObstacles
  };
}

function invalidateRf(recalcCoverage = true) {
  networkDirty = true;
  stateDirty = true;
  if (recalcCoverage) coverageDirty = true;
}

function updateSelectionAltitudes() {
  const fmt = (node) => currentTerrain
    ? `${sampleTerrainElevation(currentTerrain, node.x, node.y).toFixed(0)} m ASL`
    : '—';
  if (selHiveAlt && selected?.type === 'hive') selHiveAlt.textContent = fmt(selected.ref);
  if (selRelayAlt && selected?.type === 'relay') selRelayAlt.textContent = fmt(selected.ref);
  if (selServerAlt && selected?.type === 'server') selServerAlt.textContent = fmt(server);
}

function formatNodeLinkInfo(node) {
  if (!networkAnalysis || !node) return '—';
  const info = networkAnalysis.nodeStatus.get(node.id);
  if (!info) return '—';
  const isFr = currentLang === 'fr';
  const badge = info.status === 'reliable' ? '🟢' : (info.status === 'marginal' ? '🟡' : '🔴');
  const label = info.status === 'reliable'
    ? (isFr ? 'Fiable' : 'Reliable')
    : (info.status === 'marginal' ? (isFr ? 'Limite' : 'Marginal') : (isFr ? 'Hors portée' : 'Offline'));

  if (info.status === 'offline') {
    const direct = evaluateLink(node, server, spatialIndex.querySegment(node.x, node.y, server.x, server.y), getRfParams());
    const terrInfo = currentTerrain
      ? `\n${direct.losClear ? (isFr ? 'LOS dégagé' : 'LOS clear') : (isFr ? 'Relief bloquant' : 'Terrain blocked')}${direct.terrainLossDb > 0.2 ? ` (−${direct.terrainLossDb.toFixed(1)} dB)` : ''}`
      : '';
    return `${badge} ${label}\n` +
      `${isFr ? 'Direct serveur' : 'Direct to server'}: ${direct.dMeters.toFixed(0)} m | ${direct.marginDb.toFixed(1)} dB (${isFr ? 'manque' : 'deficit'} ${(-direct.marginDb).toFixed(1)} dB)${terrInfo}`;
  }

  const hopLabel = isFr ? (info.hops > 1 ? 'sauts' : 'saut') : (info.hops > 1 ? 'hops' : 'hop');
  const pathStr = info.path.join(' → ');
  const parentDist = info.linkToParent ? `${info.linkToParent.dMeters.toFixed(0)} m` : '';
  const fresnel = info.linkToParent ? `Fresnel R₁=${info.linkToParent.fresnelMidM.toFixed(1)} m` : '';
  const terrSuffix = currentTerrain && info.linkToParent
    ? (info.linkToParent.terrainLossDb > 0.2
      ? `, Relief −${info.linkToParent.terrainLossDb.toFixed(1)} dB`
      : `, ${isFr ? 'LOS dégagé' : 'LOS clear'}`)
    : '';
  return `${badge} ${label} (${info.hops} ${hopLabel}, min +${info.bottleneckMarginDb.toFixed(1)} dB)\n` +
    `${pathStr}${parentDist ? ` (${parentDist}, ${fresnel}${terrSuffix})` : ''}`;
}

function updateNetworkHealthPill() {
  if (!networkHealthPill || !networkAnalysis) return;
  const s = networkAnalysis.summary;
  const fr = currentLang === 'fr';
  if (s.totalHives === 0 && s.totalRelays === 0) {
    networkHealthPill.textContent = fr ? 'Aucune ruche' : 'No hives';
    networkHealthPill.title = '';
    return;
  }
  const parts = [`🟢 ${s.reliableHives}/${s.totalHives} ${fr ? 'fiables' : 'reliable'}`];
  if (s.marginalHives > 0) parts.push(`🟡 ${s.marginalHives} ${fr ? 'limite' : 'marginal'}`);
  if (s.offlineHives > 0) parts.push(`🔴 ${s.offlineHives} ${fr ? 'hors ligne' : 'offline'}`);
  if (s.offlineRelays > 0) parts.push(`⚠️ ${s.offlineRelays} ${fr ? 'relais hors ligne' : (s.offlineRelays > 1 ? 'relays offline' : 'relay offline')}`);
  networkHealthPill.textContent = parts.join(' · ');
  networkHealthPill.title = fr
    ? '🟢 fiable : marge de liaison ≥ marge de fading · 🟡 limite : liaison possible mais marge faible · 🔴 hors ligne : aucune liaison vers le serveur'
    : '🟢 reliable: link margin ≥ fade margin · 🟡 marginal: link works but thin margin · 🔴 offline: no path to the server';
}

function recomputeNetwork() {
  networkAnalysis = analyzeNetwork(
    server,
    relays,
    hives,
    (x0, y0, x1, y1) => spatialIndex.querySegment(x0, y0, x1, y1),
    getRfParams()
  );
  networkDirty = false;
  updateNetworkHealthPill();
  if (selected?.type === 'hive' && selHiveLinkInfo) {
    selHiveLinkInfo.textContent = formatNodeLinkInfo(selected.ref);
    updateSelectionQuickLabel();
  } else if (selected?.type === 'relay' && selRelayLinkInfo) {
    selRelayLinkInfo.textContent = formatNodeLinkInfo(selected.ref);
    updateSelectionQuickLabel();
  }
  updateSelectionAltitudes();
  updateElevationProfile();
}

function updateSelectionQuickLabel() {
  if (!selQuickLabel || !selected) return;
  if (selected.type === 'hive') {
    const st = networkAnalysis?.nodeStatus?.get(selected.ref.id)?.status;
    const dot = st === 'reliable' ? '🟢 ' : (st === 'marginal' ? '🟡 ' : (st === 'offline' ? '🔴 ' : ''));
    selQuickLabel.textContent = `${dot}${selected.ref.id}`;
  } else if (selected.type === 'relay') {
    const st = networkAnalysis?.nodeStatus?.get(selected.ref.id)?.status;
    const dot = st === 'reliable' ? '🟢 ' : (st === 'marginal' ? '🟡 ' : (st === 'offline' ? '🔴 ' : ''));
    selQuickLabel.textContent = `${dot}${selected.ref.id}`;
  } else if (selected.type === 'server') {
    selQuickLabel.textContent = `📡 ${selected.ref.id}`;
  } else if (selected.type === 'obstacle') {
    const mat = (selected.ref.material && MATERIALS[selected.ref.material]) ? selected.ref.material : 'default';
    selQuickLabel.textContent = `Obs ${selected.ref.id} · ${MATERIALS[mat]?.name || mat}`;
  }
}

// --- Elevation & Fresnel Profile Chart ---
function drawElevationProfile(tx, rx, titleLabel) {
  if (!elevationProfilePanel || !profileCanvas) return;
  elevationProfilePanel.style.display = 'block';

  const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  const cssW = Math.max(240, profileCanvas.clientWidth || 340);
  const cssH = Math.max(96, profileCanvas.clientHeight || 135);
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);
  if (profileCanvas.width !== targetW || profileCanvas.height !== targetH) {
    profileCanvas.width = targetW;
    profileCanvas.height = targetH;
  }

  const pCtx = profileCanvas.getContext('2d');
  pCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  pCtx.clearRect(0, 0, cssW, cssH);

  const prof = computeTerrainProfile(tx, rx, currentTerrain, {
    fMHz,
    metersPerPixel,
    numSamples: 96
  });
  const obs = spatialIndex.querySegment(tx.x, tx.y, rx.x, rx.y);
  const link = evaluateLink(tx, rx, obs, getRfParams());

  const isFr = currentLang === 'fr';
  if (profileTitle) {
    profileTitle.textContent = titleLabel;
  }
  if (profileSummary) {
    const statusTxt = !prof.losClear
      ? (isFr ? 'LOS bloqué' : 'LOS blocked')
      : (prof.fresnel60Clear ? (isFr ? 'Fresnel 60% dégagé' : '60% Fresnel clear') : (isFr ? 'Fresnel entamé' : 'Fresnel grazed'));
    const marginTxt = `${link.marginDb >= 0 ? '+' : ''}${link.marginDb.toFixed(1)} dB`;
    const reliefTxt = prof.diffractionLossDb > 0.1
      ? (isFr ? ` · Relief −${prof.diffractionLossDb.toFixed(1)} dB` : ` · Relief −${prof.diffractionLossDb.toFixed(1)} dB`)
      : '';
    profileSummary.textContent = `${(prof.dMeters / 1000).toFixed(2)} km · ${marginTxt} · ${statusTxt}${reliefTxt}`;
  }

  const legendEl = document.getElementById('profileLegend');
  if (legendEl) legendEl.innerHTML = isFr
    ? '<b>Coupe du terrain entre les deux points.</b> Gris = sol · tirets = ligne de vue directe · zone colorée = zone de Fresnel (volume que le signal utilise ; verte = dégagée, orange = frôlée, rouge = ligne de vue coupée par le relief) · ▲ = obstacle principal · axe X = distance, axe Y = altitude.'
    : '<b>Terrain cross-section between the two points.</b> Grey = ground · dashed = direct line of sight · coloured band = Fresnel zone (volume the signal needs; green = clear, orange = grazed, red = line of sight blocked) · ▲ = main obstruction · X = distance, Y = altitude.';

  const padL = 36, padR = 10, padT = 12, padB = 18;
  const plotW = Math.max(10, cssW - padL - padR);
  const plotH = Math.max(10, cssH - padT - padB);

  let minY = Math.min(prof.zTxGround, prof.zRxGround);
  let maxY = Math.max(prof.zTxAnt, prof.zRxAnt);
  for (let i = 0; i < prof.samples.length; i++) {
    const s = prof.samples[i];
    if (s.terrainBulgeM < minY) minY = s.terrainBulgeM;
    if (s.terrainBulgeM > maxY) maxY = s.terrainBulgeM;
    if (s.fresnel60LowM < minY) minY = s.fresnel60LowM;
    if (s.fresnel60HighM > maxY) maxY = s.fresnel60HighM;
  }
  const spanY = Math.max(16, maxY - minY);
  minY -= spanY * 0.08;
  maxY += spanY * 0.12;
  const finalSpanY = Math.max(16, maxY - minY);

  const pxX = (dM) => padL + (dM / prof.dMeters) * plotW;
  const pxY = (zM) => padT + (1 - (zM - minY) / finalSpanY) * plotH;

  // Grid & Y-axis labels
  pCtx.strokeStyle = 'rgba(15, 23, 42, 0.09)';
  pCtx.fillStyle = '#475569';
  pCtx.font = '10px sans-serif';
  pCtx.lineWidth = 1;
  for (let g = 0; g <= 2; g++) {
    const frac = g / 2;
    const zVal = minY + frac * finalSpanY;
    const yPos = padT + (1 - frac) * plotH;
    pCtx.beginPath();
    pCtx.moveTo(padL, yPos);
    pCtx.lineTo(cssW - padR, yPos);
    pCtx.stroke();
    pCtx.textAlign = 'right';
    pCtx.textBaseline = 'middle';
    pCtx.fillText(`${Math.round(zVal)}m`, padL - 4, yPos);
  }

  // 60% Fresnel ellipsoid polygon
  pCtx.save();
  pCtx.beginPath();
  for (let i = 0; i < prof.samples.length; i++) {
    const s = prof.samples[i];
    const x = pxX(s.dM);
    const y = pxY(s.fresnel60HighM);
    if (i === 0) pCtx.moveTo(x, y);
    else pCtx.lineTo(x, y);
  }
  for (let i = prof.samples.length - 1; i >= 0; i--) {
    const s = prof.samples[i];
    pCtx.lineTo(pxX(s.dM), pxY(s.fresnel60LowM));
  }
  pCtx.closePath();
  pCtx.fillStyle = !prof.losClear
    ? 'rgba(239, 68, 68, 0.22)'
    : (prof.fresnel60Clear ? 'rgba(34, 197, 94, 0.22)' : 'rgba(245, 158, 11, 0.24)');
  pCtx.fill();
  pCtx.restore();

  // Terrain silhouette
  pCtx.save();
  pCtx.beginPath();
  pCtx.moveTo(padL, padT + plotH);
  for (let i = 0; i < prof.samples.length; i++) {
    const s = prof.samples[i];
    pCtx.lineTo(pxX(s.dM), pxY(s.terrainBulgeM));
  }
  pCtx.lineTo(padL + plotW, padT + plotH);
  pCtx.closePath();
  pCtx.fillStyle = 'rgba(120, 113, 108, 0.42)';
  pCtx.fill();

  pCtx.beginPath();
  for (let i = 0; i < prof.samples.length; i++) {
    const s = prof.samples[i];
    const x = pxX(s.dM);
    const y = pxY(s.terrainBulgeM);
    if (i === 0) pCtx.moveTo(x, y);
    else pCtx.lineTo(x, y);
  }
  pCtx.strokeStyle = '#475569';
  pCtx.lineWidth = 1.6;
  pCtx.stroke();
  pCtx.restore();

  // Line of sight
  const x0 = pxX(0), y0Ant = pxY(prof.zTxAnt), y0Gnd = pxY(prof.zTxGround);
  const x1 = pxX(prof.dMeters), y1Ant = pxY(prof.zRxAnt), y1Gnd = pxY(prof.zRxGround);
  pCtx.save();
  pCtx.setLineDash([4, 3]);
  pCtx.strokeStyle = !prof.losClear ? '#dc2626' : '#2563eb';
  pCtx.lineWidth = 1.6;
  pCtx.beginPath();
  pCtx.moveTo(x0, y0Ant);
  pCtx.lineTo(x1, y1Ant);
  pCtx.stroke();
  pCtx.restore();

  // Masts
  pCtx.strokeStyle = '#0f172a';
  pCtx.lineWidth = 2;
  pCtx.beginPath();
  pCtx.moveTo(x0, y0Gnd); pCtx.lineTo(x0, y0Ant);
  pCtx.moveTo(x1, y1Gnd); pCtx.lineTo(x1, y1Ant);
  pCtx.stroke();

  pCtx.fillStyle = '#15803d';
  pCtx.beginPath(); pCtx.arc(x0, y0Ant, 3.5, 0, TWO_PI); pCtx.fill();
  pCtx.fillStyle = '#dc2626';
  pCtx.beginPath(); pCtx.arc(x1, y1Ant, 3.5, 0, TWO_PI); pCtx.fill();

  // Dominant diffraction ridge marker
  if (prof.maxNu > -0.78 && prof.peakIndex >= 0 && prof.peakIndex < prof.samples.length) {
    const pk = prof.samples[prof.peakIndex];
    const pkX = pxX(pk.dM);
    const pkY = pxY(pk.terrainBulgeM);
    pCtx.fillStyle = !prof.losClear ? '#dc2626' : '#d97706';
    pCtx.beginPath();
    pCtx.moveTo(pkX, pkY - 6);
    pCtx.lineTo(pkX - 4, pkY + 1);
    pCtx.lineTo(pkX + 4, pkY + 1);
    pCtx.closePath();
    pCtx.fill();
  }

  // Distance axis
  pCtx.fillStyle = '#64748b';
  pCtx.font = '10px sans-serif';
  pCtx.textAlign = 'left';
  pCtx.textBaseline = 'bottom';
  pCtx.fillText('0 m', padL, cssH - 2);
  pCtx.textAlign = 'right';
  pCtx.fillText(`${(prof.dMeters / 1000).toFixed(2)} km`, cssW - padR, cssH - 2);
}

function updateElevationProfile(forceOpen = false) {
  if (!elevationProfilePanel) return;

  if (measurePts.length === 2) {
    const a = measurePts[0];
    const b = measurePts[1];
    const tx = a.ref || { id: a.label || 'A', x: a.x, y: a.y, role: 'hive', heightM: 1.2 };
    const rx = b.ref || { id: b.label || 'B', x: b.x, y: b.y, role: 'server', heightM: server.heightM };
    drawElevationProfile(tx, rx, `${a.label || 'A'} → ${b.label || 'B'}`);
    return;
  }

  if (selected && (selected.type === 'hive' || selected.type === 'relay') && (!profileDismissed || forceOpen)) {
    const node = selected.ref;
    const info = networkAnalysis?.nodeStatus?.get(node.id);
    const parent = (info && info.parentId) ? (resolveNode(info.parentId) || server) : server;
    if (parent && Math.hypot(parent.x - node.x, parent.y - node.y) > 0.5) {
      drawElevationProfile(node, parent, `${node.id} → ${parent.id}`);
      return;
    }
  }

  elevationProfilePanel.style.display = 'none';
}

// --- Coverage Heatmap ---
// Coverage is computed ONCE over fixed world bounds (loaded relief, or the radio range around the
// transmitters) into an offscreen grid, progressively in small time slices. The camera never enters
// the computation: panning / zooming only re-draws the cached image, so it cannot change.
let covJob = null;
const covWork = document.createElement('canvas');
const covWorkCtx = covWork.getContext('2d');
let covJobRaf = 0;

function startCoverageJob() {
  if (networkDirty) recomputeNetwork();
  const baseRf = getRfParams();
  const rf = currentTerrain ? { ...baseRf, terrainSamples: 26 } : baseRf;
  const maxHopsAllowed = Math.max(1, maxRetrans + 1);

  const txNodes = [server];
  if (networkAnalysis) {
    for (const r of relays) {
      const st = networkAnalysis.nodeStatus.get(r.id);
      if (st && st.status !== 'offline' && st.hops < maxHopsAllowed) txNodes.push(r);
    }
    for (const h of hives) {
      if (!h.canRelay) continue;
      const st = networkAnalysis.nodeStatus.get(h.id);
      if (st && st.status !== 'offline' && st.hops < maxHopsAllowed) txNodes.push(h);
    }
  }

  const probe = { id: '__cov_probe__', role: 'hive', txPowerDbm: txDbmDefault, heightM: 1.2, antennaGainDbi: 0, x: 0, y: 0 };
  const txMeta = txNodes.map(tx => {
    const txDbm = isNum(tx.txPowerDbm) ? tx.txPowerDbm : txDbmDefault;
    const minTxDbm = Math.min(txDbm, probe.txPowerDbm);
    const txGain = isNum(tx.antennaGainDbi) ? tx.antennaGainDbi : (tx.role === 'server' ? 5 : (tx.role === 'relay' ? 3 : 0));
    const baseHt = isNum(tx.heightM) ? tx.heightM : (tx.role === 'server' ? 10 : (tx.role === 'relay' ? 5 : 1.2));
    const elevBonus = currentTerrain
      ? Math.max(0, sampleTerrainElevation(currentTerrain, tx.x, tx.y) - currentTerrain.minElev)
      : 0;
    const maxRangeM = calcLinkRangeMeters({
      sf: lora.sf, bw: lora.bw, txDbm: minTxDbm, txGainDbi: txGain, rxGainDbi: probe.antennaGainDbi,
      fMHz, model: propagationModel, ht_m: baseHt + elevBonus, hr_m: probe.heightM, fadeMarginDb: 0
    });
    return { tx, maxRangePx: maxRangeM / Math.max(0.0001, metersPerPixel) };
  });

  // Fixed bounds: relief extent if loaded, else union of the transmitters' range boxes.
  let b;
  if (currentTerrain) {
    b = { minX: currentTerrain.minX, minY: currentTerrain.minY, maxX: currentTerrain.maxX, maxY: currentTerrain.maxY };
  } else {
    b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const m of txMeta) {
      b.minX = Math.min(b.minX, m.tx.x - m.maxRangePx); b.maxX = Math.max(b.maxX, m.tx.x + m.maxRangePx);
      b.minY = Math.min(b.minY, m.tx.y - m.maxRangePx); b.maxY = Math.max(b.maxY, m.tx.y + m.maxRangePx);
    }
  }
  const spanX = Math.max(1, b.maxX - b.minX);
  const spanY = Math.max(1, b.maxY - b.minY);
  const N = 220;
  const cols = spanX >= spanY ? N : Math.max(8, Math.round(N * spanX / spanY));
  const rows = spanY > spanX ? N : Math.max(8, Math.round(N * spanY / spanX));

  covWork.width = cols;
  covWork.height = rows;
  covJob = {
    b, spanX, spanY, cols, rows, row: 0, rf, txMeta, probe,
    img: covWorkCtx.createImageData(cols, rows)
  };
  coverageDirty = false;
  if (!covJobRaf) covJobRaf = requestAnimationFrame(stepCoverageJob);
}

function stepCoverageJob() {
  covJobRaf = 0;
  const j = covJob;
  if (!j || !showCoverage) return;
  const t0 = performance.now();
  const data = j.img.data;
  while (j.row < j.rows && performance.now() - t0 < 10) {
    const row = j.row++;
    const wy = j.b.minY + ((row + 0.5) / j.rows) * j.spanY;
    for (let col = 0; col < j.cols; col++) {
      const wx = j.b.minX + ((col + 0.5) / j.cols) * j.spanX;
      j.probe.x = wx;
      j.probe.y = wy;
      let bestMargin = -Infinity;
      for (let t = 0; t < j.txMeta.length; t++) {
        const { tx, maxRangePx } = j.txMeta[t];
        if (Math.hypot(wx - tx.x, wy - tx.y) > maxRangePx) continue;
        const obs = spatialIndex.querySegment(tx.x, tx.y, wx, wy);
        const link = evaluateLink(
          { ...tx, txPowerDbm: Math.min(tx.txPowerDbm ?? txDbmDefault, j.probe.txPowerDbm) },
          j.probe, obs, j.rf
        );
        if (link.marginDb > bestMargin) bestMargin = link.marginDb;
      }
      const idx = (row * j.cols + col) * 4;
      if (bestMargin >= fadeMarginDb + 10) {
        data[idx] = 22; data[idx + 1] = 163; data[idx + 2] = 74; data[idx + 3] = 92;
      } else if (bestMargin >= fadeMarginDb) {
        data[idx] = 34; data[idx + 1] = 197; data[idx + 2] = 94; data[idx + 3] = 62;
      } else if (bestMargin >= 0) {
        data[idx] = 245; data[idx + 1] = 158; data[idx + 2] = 11; data[idx + 3] = 68;
      }
    }
  }
  if (j.row < j.rows) {
    covJobRaf = requestAnimationFrame(stepCoverageJob);
    return;
  }
  covWorkCtx.putImageData(j.img, 0, 0);
  covCanvas.width = j.cols;
  covCanvas.height = j.rows;
  covCtx.clearRect(0, 0, j.cols, j.rows);
  covCtx.drawImage(covWork, 0, 0);
  covBounds = { minX: j.b.minX, minY: j.b.minY, maxX: j.b.maxX, maxY: j.b.maxY };
  covJob = null;
}

function updateCoverageCanvas() {
  if (!showCoverage) return;
  startCoverageJob();
}

function setCoverageEnabled(enabled) {
  showCoverage = !!enabled;
  if (showCoverageChk) showCoverageChk.checked = showCoverage;
  if (coverageToggleBtn) coverageToggleBtn.classList.toggle('active', showCoverage);
  coverageDirty = true;
  stateDirty = true;
  if (!showCoverage && coverageRefineTimer) {
    clearTimeout(coverageRefineTimer);
    coverageRefineTimer = null;
  }
}

if (coverageToggleBtn) {
  coverageToggleBtn.addEventListener('click', () => setCoverageEnabled(!showCoverage));
}

// --- Responsive Drawer, Canvas HiDPI Sizing & HUD Helpers ---
function isMobileLayout() {
  return window.innerWidth <= 900;
}

function openDrawer() {
  document.body.classList.add('drawer-open');
}

function closeDrawer() {
  document.body.classList.remove('drawer-open');
}

function toggleDrawer() {
  document.body.classList.toggle('drawer-open');
}

if (drawerToggleBtn) drawerToggleBtn.addEventListener('click', toggleDrawer);
if (drawerCloseBtn) drawerCloseBtn.addEventListener('click', closeDrawer);
if (drawerBackdrop) drawerBackdrop.addEventListener('click', closeDrawer);

let minimapUserToggled = false;
let wasMobileLayout = isMobileLayout();
if (wasMobileLayout && minimapWrap) {
  minimapWrap.classList.add('collapsed');
}
if (minimapToggleBtn && minimapWrap) {
  minimapToggleBtn.classList.toggle('active', !minimapWrap.classList.contains('collapsed'));
  minimapToggleBtn.addEventListener('click', () => {
    minimapUserToggled = true;
    minimapWrap.classList.toggle('collapsed');
    minimapToggleBtn.classList.toggle('active', !minimapWrap.classList.contains('collapsed'));
  });
}

function resizeCanvas(initial = false) {
  if (!playground) return;
  const nowMob = isMobileLayout();
  if (nowMob && !wasMobileLayout && minimapWrap && !minimapUserToggled) {
    minimapWrap.classList.add('collapsed');
    if (minimapToggleBtn) minimapToggleBtn.classList.remove('active');
  }
  wasMobileLayout = nowMob;
  const w = Math.max(1, playground.clientWidth || window.innerWidth || 1000);
  const h = Math.max(1, playground.clientHeight || window.innerHeight || 640);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  const prevCenterX = camera.x + viewWidth / (2 * camera.scale);
  const prevCenterY = camera.y + viewHeight / (2 * camera.scale);

  viewWidth = w;
  viewHeight = h;
  viewDpr = dpr;

  const targetW = Math.round(w * dpr);
  const targetH = Math.round(h * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  if (initial || !hasInitializedViewport) {
    hasInitializedViewport = true;
    camera.x = server.x - viewWidth / (2 * camera.scale);
    camera.y = server.y - viewHeight / (2 * camera.scale);
  } else {
    camera.x = prevCenterX - viewWidth / (2 * camera.scale);
    camera.y = prevCenterY - viewHeight / (2 * camera.scale);
  }
  stateDirty = true;
}

resizeCanvas(true);
if (typeof ResizeObserver !== 'undefined' && playground) {
  const ro = new ResizeObserver(() => resizeCanvas(false));
  ro.observe(playground);
} else {
  window.addEventListener('resize', () => resizeCanvas(false));
}

function setMeasureMode(on) {
  measureMode = !!on;
  if (measurePanel) measurePanel.style.display = measureMode ? '' : 'none';
  if (measureToggleBtn) measureToggleBtn.classList.toggle('active', measureMode);
  if (quickMeasureBtn) quickMeasureBtn.classList.toggle('active', measureMode);
  if (measureMode) {
    setPlaceMode(null);
    if (isMobileLayout()) closeDrawer();
  } else {
    measurePts.length = 0;
    if (measureResult) measureResult.textContent = '';
    if (canvasMeasurePill) {
      canvasMeasurePill.textContent = '';
      canvasMeasurePill.style.display = 'none';
    }
  }
}

function setPlaceMode(mode) {
  placeMode = (mode === 'hive' || mode === 'relay' || mode === 'obstacle') ? mode : null;
  const dict = STRINGS[currentLang] || STRINGS.en;
  if (placeModeBanner && placeModeText) {
    if (placeMode) {
      placeModeText.textContent = placeMode === 'hive'
        ? dict.placeHiveHint
        : (placeMode === 'relay' ? dict.placeRelayHint : dict.placeObsHint);
      placeModeBanner.style.display = 'flex';
    } else {
      placeModeBanner.style.display = 'none';
    }
  }
  if (quickAddHiveBtn) quickAddHiveBtn.classList.toggle('active', placeMode === 'hive');
  if (quickAddRelayBtn) quickAddRelayBtn.classList.toggle('active', placeMode === 'relay');
  if (quickAddObsBtn) quickAddObsBtn.classList.toggle('active', placeMode === 'obstacle');
  if (placeMode) {
    if (measureMode) setMeasureMode(false);
    if (isMobileLayout()) closeDrawer();
  }
}

if (quickAddHiveBtn) quickAddHiveBtn.addEventListener('click', () => setPlaceMode(placeMode === 'hive' ? null : 'hive'));
if (quickAddRelayBtn) quickAddRelayBtn.addEventListener('click', () => setPlaceMode(placeMode === 'relay' ? null : 'relay'));
if (quickAddObsBtn) quickAddObsBtn.addEventListener('click', () => setPlaceMode(placeMode === 'obstacle' ? null : 'obstacle'));
if (cancelPlaceBtn) cancelPlaceBtn.addEventListener('click', () => setPlaceMode(null));
if (quickFocusBtn) quickFocusBtn.addEventListener('click', () => focusServer('fit', 600));
if (quickMeasureBtn) quickMeasureBtn.addEventListener('click', () => setMeasureMode(!measureMode));

let tileFetchPausedUntil = 0;
let tileFetchResumeTimer = null;
function deferTileFetches(delayMs = 280) {
  tileFetchPausedUntil = performance.now() + delayMs;
  if (tileFetchResumeTimer) clearTimeout(tileFetchResumeTimer);
  tileFetchResumeTimer = setTimeout(() => {
    tileFetchResumeTimer = null;
    stateDirty = true;
  }, delayMs + 16);
}

function zoomAt(sx, sy, factor) {
  const old = camera.scale;
  const neu = clamp(old * factor, minScale, getMaxScale());
  if (neu === old) return;
  const mWorld = s2w(sx, sy);
  camera.x = mWorld.x - (sx / neu);
  camera.y = mWorld.y - (sy / neu);
  camera.scale = neu;
  deferTileFetches(280);
  stateDirty = true;
}

if (zoomInBtn) zoomInBtn.addEventListener('click', () => zoomAt(viewWidth / 2, viewHeight / 2, 1.4));
if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => zoomAt(viewWidth / 2, viewHeight / 2, 1 / 1.4));

// --- Utils ---
function appendCapped(el, msg, maxLines = 300) {
  const lines = el.textContent ? el.textContent.split("\n") : [];
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  lines.push(msg);
  if (lines.length > maxLines) {
    lines.splice(0, lines.length - maxLines);
  }
  el.textContent = lines.join("\n") + "\n";
  el.scrollTop = el.scrollHeight;
}

function log(msg) { appendCapped(logs, msg, 300); }
function debug(msg) { appendCapped(debugLogs, msg, 300); }

function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
const keyOS = (o, s) => `${o}#${s}`;
function loraRangeFactor() {
  const sf = clamp(lora.sf, 7, 12);
  const sfF = 1 + (sf - 7) * 0.24;
  const bw = +lora.bw;
  const bwF = (bw === 500) ? 0.9 : (bw === 250 ? 1.0 : 1.2);
  const cr = clamp(+lora.cr, 5, 8);
  const crF = 1 + (cr - 5) * 0.05;
  return sfF * bwF * crF;
}
function getRange() { return clamp(baseRange * loraRangeFactor(), 80, 4000); }
function getRxThresh() { return clamp(baseRxThresh / loraRangeFactor(), 0.01, 0.2); }
function w2s(wx, wy) { return { x: (wx - camera.x) * camera.scale, y: (wy - camera.y) * camera.scale }; }
function s2w(sx, sy) { return { x: sx / camera.scale + camera.x, y: sy / camera.scale + camera.y }; }
function resolveNode(id) {
  if (id === server.id) return server;
  return relays.find(r => r.id === id) || hives.find(h => h.id === id) || null;
}

function syncAllUiFromModel() {
  if (propModelInput) propModelInput.value = PROPAGATION_MODELS[propagationModel] ? propagationModel : 'two_ray';
  sfInput.value = lora.sf;
  bwInput.value = String(lora.bw);
  crInput.value = String(lora.cr);
  mppInput.value = metersPerPixel;
  if (geoMPP) geoMPP.value = metersPerPixel;
  realisticChk.checked = realistic;
  freqInput.value = fMHz;
  txDbmInput.value = txDbmDefault;
  if (fadeMarginInput) fadeMarginInput.value = fadeMarginDb;
  if (showLinksChk) showLinksChk.checked = showLinks;
  if (showCoverageChk) showCoverageChk.checked = showCoverage;
  if (coverageToggleBtn) coverageToggleBtn.classList.toggle('active', showCoverage);
  if (shadowFadingChk) shadowFadingChk.checked = shadowFading;
  if (dutyCycleChk) dutyCycleChk.checked = enforceDutyCycle;
  if (cumulativeChk) cumulativeChk.checked = useCumulativeAttenuation;
  if (maxAttenuationInput) maxAttenuationInput.value = MAX_OBSTACLE_DB;
  if (clutterInput) clutterInput.value = CLUTTER_DB_PER_KM;
  if (debugAngleChk) debugAngleChk.checked = DEBUG_ANGLE;
  if (typeof syncGeoInputsFromRef === 'function') syncGeoInputsFromRef();
}

// --- Batch Import Helpers ---
function addObstaclesBatch(batch) {
  for (const item of batch) {
    if (item.type === 'point') {
      const { x, y, properties } = item;
      const nm = (properties.name || '').toLowerCase();
      const role = (properties.role || '').toLowerCase();
      if (nm === 'server') {
        server.x = x;
        server.y = y;
      } else if (role === 'relay' || nm.startsWith('relay')) {
        relays.push({
          x, y,
          id: nextRelayId(),
          role: 'relay',
          txPower: 1,
          txPowerDbm: txDbmDefault,
          heightM: 5,
          antennaGainDbi: 3,
          canRelay: true,
          seenData: new Set(),
          seenAck: new Set(),
          ackPulses: [],
          dutyBlockedUntil: 0
        });
      } else {
        hives.push({
          x, y,
          id: nextHiveId(),
          role: 'hive',
          txPower: 1,
          txPowerDbm: txDbmDefault,
          heightM: 1.2,
          antennaGainDbi: 0,
          canRelay: properties.canRelay !== undefined ? !!properties.canRelay : true,
          seenData: new Set(),
          seenAck: new Set(),
          ackPulses: [],
          dutyBlockedUntil: 0
        });
      }
    } else if (item.type === 'polygon') {
      const { points, properties = {}, material, k } = item;
      const cleaned = cleanPolygonRing(points);
      if (cleaned.length >= 3) {
        const bounds = getPolygonBounds(cleaned);
        const mat = (typeof material === 'string' && MATERIALS[material]) ? material : 'default';
        const rawAbs = properties.absorption !== undefined && properties.absorption !== '' ? Number(properties.absorption) : NaN;
        const absorption = Number.isFinite(rawAbs)
          ? clamp(rawAbs, 0, 5)
          : (isNum(k) ? clamp(k, 0, 5) : getMaterialAlpha(mat));
        const rawLoss = properties.loss !== undefined && properties.loss !== '' ? Number(properties.loss) : NaN;
        const loss = Number.isFinite(rawLoss) ? clamp(rawLoss, 0, 0.95) : clamp(absorption * 0.1, 0, 0.95);
        const heightM = isNum(item.heightM) ? clamp(item.heightM, 0, 300) : parseObstacleHeightM(properties, mat);

        const no = {
          id: obsCounter++,
          type: 'polygon',
          points: cleaned,
          loss,
          absorption,
          heightM,
          bounds,
          material: mat,
          k: absorption,
          locked: true
        };

        obstacles.push(no);
        spatialIndex.add(no);
      }
    }
  }
  invalidateRf(!pendingOsmImportMeta);
}

function getPolygonPath2D(obstacle) {
  let path = path2DCache.get(obstacle.id);
  if (!path) {
    path = new Path2D();
    const pts = obstacle.points;
    if (pts && pts.length > 0) {
      path.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        path.lineTo(pts[i].x, pts[i].y);
      }
      path.closePath();
    }
    path2DCache.set(obstacle.id, path);
  }
  return path;
}

function getViewport() {
  return {
    minX: camera.x,
    minY: camera.y,
    maxX: camera.x + viewWidth / camera.scale,
    maxY: camera.y + viewHeight / camera.scale
  };
}

// --- Debug & RX Decisions ---
function debugRxDecision(tag, srcId, dstId, theta, link, Ptx_dBm, ok, reason) {
  const terrStr = (link.terrainLossDb && link.terrainLossDb > 0.05) ? ` terr=${link.terrainLossDb.toFixed(1)}dB` : '';
  const msg = `[${tag}] ${srcId}→${dstId} (${propagationModel}) θ=${(theta * 180 / Math.PI).toFixed(1)}° ` +
    `d=${link.dMeters.toFixed(1)}m path=${link.pathDb.toFixed(1)}dB${terrStr} obs=${link.obstacleLossDb.toFixed(1)}dB(${link.obstaclePathMeters.toFixed(1)}m) ` +
    `Ptx=${Ptx_dBm}dBm Prx=${link.rxDbm.toFixed(1)}dBm sens=${link.sensDbm.toFixed(1)}dBm ` +
    `margin=${link.marginDb.toFixed(1)}dB RX=${ok ? 'OK' : reason.toUpperCase()}`;
  console.debug(msg);
  debug(msg);
}

function canReceive(wave, target) {
  const candidates = spatialIndex.querySegment(wave.x, wave.y, target.x, target.y);
  const rf = getRfParams();

  if (realistic) {
    const shadowDb = shadowFading ? gaussianSample() * 6 : 0;
    const link = evaluateLink(wave, target, candidates, { ...rf, shadowDb });
    let ok = link.reachable;
    let reason = ok ? 'ok' : 'shadow';

    // Co-SF collision & 6 dB capture effect check against simultaneously arriving waves
    if (ok) {
      const arrivalTol = Math.max(8, (wave.maxRadius || 300) * 0.015);
      for (const other of waves) {
        if (other === wave || other.emitterId === wave.emitterId) continue;
        if (Math.abs(dist(other, target) - other.r) <= arrivalTol) {
          const otherObs = spatialIndex.querySegment(other.x, other.y, target.x, target.y);
          const otherLink = evaluateLink(other, target, otherObs, { ...rf, shadowDb: 0 });
          if (otherLink.reachable && otherLink.rxDbm > link.rxDbm - 6) {
            ok = false;
            reason = 'collision';
            break;
          }
        }
      }
    }

    if (DEBUG_ANGLE) {
      const th = angleFromPoint(wave.x, wave.y, target.x, target.y);
      debugRxDecision(wave.type, wave.emitterId, target.id, th, link, wave.txPowerDbm ?? txDbmDefault, ok, reason);
    }
    return { ok, reason, link };
  }

  // Non-realistic visual mode fallback
  const att = P.computeSegmentAttenuation(
    wave.x, wave.y, target.x, target.y,
    candidates, metersPerPixel, useCumulativeAttenuation, MAX_OBSTACLE_DB
  );
  const rxT = getRxThresh();
  const eff = wave.alpha * att.powerFactor;
  const ok = eff >= rxT;
  if (DEBUG_ANGLE) {
    debug(`[${wave.type}] ${wave.emitterId}→${target.id} visual eff=${eff.toFixed(4)} thresh=${rxT.toFixed(4)} lossObs=${att.lossDb.toFixed(1)}dB RX=${ok ? 'OK' : 'DROP'}`);
  }
  return { ok, reason: ok ? 'ok' : 'shadow', link: null };
}

// Camera bounds & fit
function getWorldBounds(includeViewport = false) {
  let minX = server.x, minY = server.y, maxX = server.x, maxY = server.y;
  for (const h of hives) {
    minX = Math.min(minX, h.x); minY = Math.min(minY, h.y);
    maxX = Math.max(maxX, h.x); maxY = Math.max(maxY, h.y);
  }
  for (const r of relays) {
    minX = Math.min(minX, r.x); minY = Math.min(minY, r.y);
    maxX = Math.max(maxX, r.x); maxY = Math.max(maxY, r.y);
  }
  for (const o of obstacles) {
    if (o.type === 'polygon') {
      const b = o.bounds || getPolygonBounds(o.points);
      minX = Math.min(minX, b.minX); minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX); maxY = Math.max(maxY, b.maxY);
    } else {
      minX = Math.min(minX, o.x - o.radius); minY = Math.min(minY, o.y - o.radius);
      maxX = Math.max(maxX, o.x + o.radius); maxY = Math.max(maxY, o.y + o.radius);
    }
  }
  if (includeViewport) {
    const vmin = { x: camera.x, y: camera.y };
    const vmax = { x: camera.x + viewWidth / camera.scale, y: camera.y + viewHeight / camera.scale };
    minX = Math.min(minX, vmin.x); minY = Math.min(minY, vmin.y);
    maxX = Math.max(maxX, vmax.x); maxY = Math.max(maxY, vmax.y);
  }
  return { minX, minY, maxX, maxY };
}

function fitCameraToBounds(bounds, paddingPx = 60) {
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const pad = Math.min(paddingPx, Math.floor(Math.min(viewWidth, viewHeight) * 0.14));
  const sx = Math.max(1, viewWidth - 2 * pad) / width;
  const sy = Math.max(1, viewHeight - 2 * pad) / height;
  const newScale = clamp(Math.min(sx, sy), minScale, Math.min(getMaxScale(), 10));
  const cx = (bounds.minX + bounds.maxX) * 0.5;
  const cy = (bounds.minY + bounds.maxY) * 0.5;
  camera.scale = newScale;
  camera.x = cx - (viewWidth / (2 * camera.scale));
  camera.y = cy - (viewHeight / (2 * camera.scale));
  stateDirty = true;
}

function focusServer(mode = 'fit', radiusPx = 600) {
  if (mode === 'fit') {
    fitCameraToBounds({ minX: server.x - radiusPx, minY: server.y - radiusPx, maxX: server.x + radiusPx, maxY: server.y + radiusPx });
  } else {
    camera.x = server.x - (viewWidth / 2) / camera.scale;
    camera.y = server.y - (viewHeight / 2) / camera.scale;
    stateDirty = true;
  }
}
focusServerBtn.addEventListener('click', () => focusServer('fit', 600));

// --- Data & waves ---
function createData(h, toaMs = 56.6) {
  const seq = seqCounter++;
  const d = {
    seq,
    id: h.id,
    timestamp: Date.now(),
    temperature: (20 + Math.random() * 5).toFixed(1),
    hops: 0,
    radioTimeMs: toaMs
  };
  emittedAt.set(keyOS(h.id, seq), performance.now());
  stats.dataSent++;
  statsDirty = true;
  return d;
}

function computeVisualMaxRadiusPx(source, type = 'DATA', origin = null) {
  if (!realistic) return getRange();
  const txDbm = isNum(source?.txPowerDbm) ? source.txPowerDbm : txDbmDefault;
  const txGainDbi = isNum(source?.antennaGainDbi) ? source.antennaGainDbi : (source?.role === 'server' ? 5 : (source?.role === 'relay' ? 3 : 0));
  const baseHt = isNum(source?.heightM) ? source.heightM : (source?.role === 'server' ? 10 : (source?.role === 'relay' ? 5 : 1.2));
  const srcElevBonus = (currentTerrain && isNum(source?.x) && isNum(source?.y))
    ? Math.max(0, sampleTerrainElevation(currentTerrain, source.x, source.y) - currentTerrain.minElev)
    : 0;
  const ht_m = baseHt + srcElevBonus;

  const targets = [];
  if (type === 'DATA') {
    targets.push(server);
  } else {
    targets.push(resolveNode(origin) || { role: 'hive', heightM: 1.2, antennaGainDbi: 0 });
  }
  for (const r of relays) {
    if (r !== source) targets.push(r);
  }
  for (const h of hives) {
    if (h !== source && (h.canRelay || (origin && h.id === origin))) targets.push(h);
  }

  let maxRangeM = 0;
  for (const rxRef of targets) {
    if (!rxRef || rxRef === source) continue;
    const rxGainDbi = isNum(rxRef.antennaGainDbi) ? rxRef.antennaGainDbi : (rxRef.role === 'server' ? 5 : (rxRef.role === 'relay' ? 3 : 0));
    const baseHr = isNum(rxRef.heightM) ? rxRef.heightM : (rxRef.role === 'server' ? 10 : (rxRef.role === 'relay' ? 5 : 1.2));
    const rxElevBonus = (currentTerrain && isNum(rxRef.x) && isNum(rxRef.y))
      ? Math.max(0, sampleTerrainElevation(currentTerrain, rxRef.x, rxRef.y) - currentTerrain.minElev)
      : 0;
    const hr_m = baseHr + rxElevBonus;
    const rangeM = calcLinkRangeMeters({
      sf: lora.sf,
      bw: lora.bw,
      txDbm,
      txGainDbi,
      rxGainDbi,
      fMHz,
      model: propagationModel,
      ht_m,
      hr_m,
      fadeMarginDb: 0
    });
    if (rangeM > maxRangeM) maxRangeM = rangeM;
  }

  if (maxRangeM <= 0) {
    maxRangeM = calcLinkRangeMeters({
      sf: lora.sf,
      bw: lora.bw,
      txDbm,
      txGainDbi,
      rxGainDbi: 0,
      fMHz,
      model: propagationModel,
      ht_m,
      hr_m: 1.2,
      fadeMarginDb: 0
    });
  }

  const px = maxRangeM / Math.max(0.0001, metersPerPixel);
  return clamp(px, 10, 200000);
}

function emitWave(source, type = "DATA", data = null, origin = null, ttl = maxRetrans) {
  const startTime = performance.now();
  const payloadBytes = type === 'ACK' ? 12 : 20;
  const toaMs = loraTimeOnAirMs(lora.sf, lora.bw, lora.cr, payloadBytes);

  if (enforceDutyCycle && startTime < (source.dutyBlockedUntil || 0)) {
    const waitS = ((source.dutyBlockedUntil - startTime) / 1000).toFixed(1);
    stats.dutyCycleDrops++;
    statsDirty = true;
    log(`${source.id} TX blocked by EU868 1% duty-cycle (${waitS}s remaining).`);
    return false;
  }

  source.dutyBlockedUntil = startTime + toaMs * 99;

  const startAlpha = (source && typeof source.txPower === 'number') ? clamp(source.txPower, 0.2, 2) : 1;
  const maxR = computeVisualMaxRadiusPx(source, type, origin);
  const payload = data || createData(source, toaMs);
  const txPowerDbm = isNum(source?.txPowerDbm) ? source.txPowerDbm : txDbmDefault;
  const role = source?.role || (source === server ? 'server' : 'hive');
  const heightM = isNum(source?.heightM) ? source.heightM : (role === 'server' ? 10 : (role === 'relay' ? 5 : 1.2));
  const antennaGainDbi = isNum(source?.antennaGainDbi) ? source.antennaGainDbi : (role === 'server' ? 5 : (role === 'relay' ? 3 : 0));

  const w = {
    x: source.x,
    y: source.y,
    r: 0,
    rPrev: 0,
    alpha: startAlpha,
    startAlpha,
    txPowerDbm,
    role,
    heightM,
    antennaGainDbi,
    toaMs,
    type,
    data: payload,
    origin: origin || source.id,
    emitterId: source.id,
    hit: {},
    ttl,
    alphaSectors: new Array(SECTORS).fill(1),
    pathMeters: new Float32Array(SECTORS),
    opticalDepth: new Float32Array(SECTORS),
    marginSectors: new Float32Array(SECTORS).fill(30),
    lossSectors: new Float32Array(SECTORS),
    sectorCursor: 0,
    maxRadius: maxR,
    startTime,
    lastUpdateTime: startTime
  };

  waves.push(w);
  log(`${source.id} emits ${type} seq:${payload.seq ?? ''} TTL=${ttl} range≈${(w.maxRadius * metersPerPixel) | 0} m (ToA ${toaMs.toFixed(1)}ms)`);
  return true;
}

// --- Update ---
function updateWaves() {
  const defaultRange = getRange();
  const currentTime = performance.now();
  const HIT_TOLERANCE_PX = 1.5;

  // Flush queued relay/ACK transmissions whose CAD backoff expired
  if (pendingRelays.length > 0) {
    const remaining = [];
    for (const pr of pendingRelays) {
      if (currentTime >= pr.emitAt) {
        emitWave(pr.source, pr.type, pr.data, pr.origin, pr.ttl);
      } else {
        remaining.push(pr);
      }
    }
    pendingRelays = remaining;
  }

  waves = waves.filter(o => {
    const elapsed = currentTime - o.startTime;
    const progress = elapsed / WAVE_DURATION_MS;
    if (o.ttl < 0) return false;
    return realistic ? (progress < 1.1) : (progress < 1.0 && o.alpha > 0.001);
  });

  const rxNodes = relays.length > 0 ? [...relays, ...hives] : hives;
  const rfWave = (realistic && waves.length > 0)
    ? { ...getRfParams(), terrainSamples: 16, shadowDb: 0 }
    : null;
  const waveProbe = rfWave
    ? { role: 'hive', heightM: 1.2, antennaGainDbi: 0, x: 0, y: 0 }
    : null;

  for (const o of waves) {
    const cap = o.maxRadius ?? defaultRange;
    const elapsed = currentTime - o.startTime;
    const progress = Math.min(1.1, elapsed / WAVE_DURATION_MS);
    const easedProgress = waveEaseProgress(Math.min(1, progress));

    o.r = Math.min(cap, cap * easedProgress);

    if (realistic) {
      o.alpha = progress <= 1
        ? Math.max(0.12, 1 - 0.85 * (o.r / cap))
        : Math.max(0, 0.12 * (1 - (progress - 1) / 0.1));
    } else {
      o.alpha = o.startAlpha * Math.max(0, 1 - (o.r / cap));
    }
    o.lastUpdateTime = currentTime;

    // Incremental visual attenuation across annulus [r0, r1]
    const r0 = o.rPrev || 0;
    const r1 = o.r;
    o.rPrev = r1;

    if (r1 > r0) {
      const nearbyObstacles = spatialIndex.queryAnnulus(o.x, o.y, r0, r1);
      for (let oi = 0; oi < nearbyObstacles.length; oi++) {
        const ob = nearbyObstacles[oi];
        const k = getObstacleAlpha(ob);
        const span = obstacleAngularSpan(ob, o.x, o.y);
        const sectors = span.fullCircle
          ? ALL_SECTORS
          : sectorRange(span.minAngle, span.maxAngle, SECTORS);
        let hitAny = false;

        for (let si = 0; si < sectors.length; si++) {
          const s = sectors[si];
          const deltaLenPx = rayObstaclePathLength(o.x, o.y, SECTOR_COS[s], SECTOR_SIN[s], r0, r1, ob);
          if (deltaLenPx > 0) {
            hitAny = true;
            const deltaLenM = deltaLenPx * metersPerPixel;
            o.pathMeters[s] += deltaLenM;
            if (useCumulativeAttenuation) {
              o.opticalDepth[s] += k * deltaLenM;
            } else {
              const fullLenPx = rayObstaclePathLength(o.x, o.y, SECTOR_COS[s], SECTOR_SIN[s], 0, r1, ob);
              o.opticalDepth[s] = Math.max(o.opticalDepth[s], k * fullLenPx * metersPerPixel);
            }
          }
        }

        if (!hitAny && !span.fullCircle) {
          const cUx = Math.cos(span.centerAngle);
          const cUy = Math.sin(span.centerAngle);
          const deltaLenPx = rayObstaclePathLength(o.x, o.y, cUx, cUy, r0, r1, ob);
          if (deltaLenPx > 0) {
            const s = sectorIndexFromAngle(span.centerAngle, SECTORS);
            const deltaLenM = deltaLenPx * metersPerPixel;
            o.pathMeters[s] += deltaLenM;
            if (useCumulativeAttenuation) {
              o.opticalDepth[s] += k * deltaLenM;
            } else {
              const fullLenPx = rayObstaclePathLength(o.x, o.y, cUx, cUy, 0, r1, ob);
              o.opticalDepth[s] = Math.max(o.opticalDepth[s], k * fullLenPx * metersPerPixel);
            }
          }
        }
      }

      for (let s = 0; s < SECTORS; s++) {
        const dB = Math.min(MAX_OBSTACLE_DB, NEPER_TO_DB * o.opticalDepth[s]);
        o.alphaSectors[s] = Math.max(ALPHA_MIN, Math.pow(10, -dB / 20));
      }
    }

    if (rfWave && r1 > 0 && o.marginSectors) {
      if (o.type === 'DATA') {
        waveProbe.role = 'server';
        waveProbe.heightM = isNum(server.heightM) ? server.heightM : 10;
        waveProbe.antennaGainDbi = isNum(server.antennaGainDbi) ? server.antennaGainDbi : 5;
      } else {
        const orig = resolveNode(o.origin);
        waveProbe.role = 'hive';
        waveProbe.heightM = (orig && isNum(orig.heightM)) ? orig.heightM : 1.2;
        waveProbe.antennaGainDbi = (orig && isNum(orig.antennaGainDbi)) ? orig.antennaGainDbi : 0;
      }
      const count = (r0 === 0) ? SECTORS : 24;
      const cur = o.sectorCursor || 0;
      for (let k = 0; k < count; k++) {
        const s = (cur + k) % SECTORS;
        waveProbe.x = o.x + SECTOR_COS[s] * r1;
        waveProbe.y = o.y + SECTOR_SIN[s] * r1;
        const linkNoObs = evaluateLink(o, waveProbe, [], rfWave);
        const obsLossDb = Math.min(MAX_OBSTACLE_DB, NEPER_TO_DB * o.opticalDepth[s]);
        o.marginSectors[s] = linkNoObs.marginDb - obsLossDb;
        o.lossSectors[s] = (linkNoObs.terrainLossDb || 0) + obsLossDb;
      }
      o.sectorCursor = (cur + count) % SECTORS;
    }

    // Server RX
    if (o.type === 'DATA' && dist(o, server) <= o.r + HIT_TOLERANCE_PX && !o.hit[server.id]) {
      o.hit[server.id] = true;
      const rxRes = canReceive(o, server);
      if (rxRes.ok) {
        const k = keyOS(o.origin, o.data.seq);
        if (!serverSeen.has(k)) {
          serverSeen.add(k);
          stats.dataDelivered++;
          statsDirty = true;
          stateDirty = true;
          log(`${server.id} received DATA seq:${o.data.seq} from ${o.origin}`);
          const hopsUsed = (o.data && typeof o.data.hops === 'number') ? o.data.hops : (maxRetrans - o.ttl);
          const ackToaMs = loraTimeOnAirMs(lora.sf, lora.bw, lora.cr, 12);
          const ackData = { ...o.data, radioTimeMs: (o.data?.radioTimeMs || 0) + 40 + ackToaMs };
          pendingRelays.push({
            source: server,
            type: 'ACK',
            data: ackData,
            origin: o.origin,
            ttl: Math.max(1, hopsUsed),
            emitAt: currentTime + 40,
            backoffMs: 40
          });
        } else {
          stats.dupIgnored++;
          statsDirty = true;
        }
      } else {
        if (rxRes.reason === 'collision') stats.collisionDrops++;
        else stats.shadowDrops++;
        statsDirty = true;
      }
    }

    // Relays & Hives RX
    for (const node of rxNodes) {
      if (dist(o, node) <= o.r + HIT_TOLERANCE_PX && !o.hit[node.id]) {
        if (o.emitterId && node.id === o.emitterId) {
          o.hit[node.id] = true;
          continue;
        }
        o.hit[node.id] = true;
        const rxRes = canReceive(o, node);
        if (!rxRes.ok) {
          if (rxRes.reason === 'collision') stats.collisionDrops++;
          else stats.shadowDrops++;
          statsDirty = true;
          continue;
        }

        node.seenData ||= new Set();
        node.seenAck ||= new Set();
        node.ackPulses ||= [];

        if (o.type === 'DATA' && node.id !== o.origin) {
          if (!node.canRelay) continue; // Non-relaying battery hive ignores DATA intended for server
          const dk = keyOS(o.origin, o.data.seq);
          if (!node.seenData.has(dk)) {
            node.seenData.add(dk);
            if (o.ttl > 0) {
              stats.relaysData++;
              statsDirty = true;
              const backoffMs = 80 + Math.random() * 180;
              const fwdToaMs = loraTimeOnAirMs(lora.sf, lora.bw, lora.cr, 20);
              const nd = {
                ...o.data,
                hops: (o.data?.hops ?? 0) + 1,
                radioTimeMs: (o.data?.radioTimeMs || 0) + backoffMs + fwdToaMs
              };
              pendingRelays.push({
                source: node,
                type: 'DATA',
                data: nd,
                origin: o.origin,
                ttl: o.ttl - 1,
                emitAt: currentTime + backoffMs,
                backoffMs
              });
            } else {
              stats.ttlDrops++;
              statsDirty = true;
            }
          } else {
            stats.dupIgnored++;
            statsDirty = true;
          }
        }

        if (o.type === 'ACK') {
          const ak = keyOS(o.origin, o.data.seq);
          if (node.id === o.origin) {
            if (!node.seenAck.has(ak)) {
              node.seenAck.add(ak);
              node.ackPulses.push({ seq: o.data.seq, t: currentTime });
              const t0 = emittedAt.get(ak);
              if (t0 !== undefined) {
                stats.latencySumMs += (currentTime - t0);
                emittedAt.delete(ak);
              }
              stats.radioRttSumMs += (o.data?.radioTimeMs || 0);
              stats.deliveries++;
              stats.totalHops += (o.data?.hops ?? 0);
              stats.originAcked++;
              statsDirty = true;
              log(`${node.id} received its ACK seq:${o.data.seq} (radio RTT ≈ ${(o.data?.radioTimeMs || 0).toFixed(0)} ms).`);
            }
          } else if (node.canRelay && o.ttl > 0) {
            if (!node.seenAck.has(ak)) {
              node.seenAck.add(ak);
              stats.relaysAck++;
              statsDirty = true;
              const backoffMs = 80 + Math.random() * 180;
              const ackToaMs = loraTimeOnAirMs(lora.sf, lora.bw, lora.cr, 12);
              const nd = {
                ...o.data,
                radioTimeMs: (o.data?.radioTimeMs || 0) + backoffMs + ackToaMs
              };
              pendingRelays.push({
                source: node,
                type: 'ACK',
                data: nd,
                origin: o.origin,
                ttl: o.ttl - 1,
                emitAt: currentTime + backoffMs,
                backoffMs
              });
            }
          }
        }
      }
    }
  }
}

// --- Rendering ---
function drawBasemapTiles() {
  if (!geoRef.enabled || geoRef.basemap === 'none' || !tileCache) return false;
  const layer = BASEMAP_LAYERS[geoRef.basemap];
  if (!layer || !layer.url) return false;

  const vp = getViewport();
  const nw = xyToLL(vp.minX, vp.minY, geoRef.originLat, geoRef.originLon, metersPerPixel);
  const se = xyToLL(vp.maxX, vp.maxY, geoRef.originLat, geoRef.originLon, metersPerPixel);
  const north = clamp(nw.lat, -85, 85);
  const south = clamp(se.lat, -85, 85);
  if (north <= south) return false;

  const cosLat = Math.max(0.1, Math.cos((geoRef.originLat * Math.PI) / 180));
  const groundMpp = metersPerPixel / Math.max(0.001, camera.scale);
  let z = clamp(Math.round(Math.log2((156543.03392 * cosLat) / Math.max(0.05, groundMpp))), 4, layer.maxZoom);

  let minTx, maxTx, minTy, maxTy, nTiles;
  for (;;) {
    nTiles = Math.pow(2, z);
    const tNW = latLonToTile(north, nw.lon, z);
    const tSE = latLonToTile(south, se.lon, z);
    minTx = Math.floor(tNW.x);
    maxTx = Math.floor(tSE.x);
    minTy = clamp(Math.floor(tNW.y), 0, nTiles - 1);
    maxTy = clamp(Math.floor(tSE.y), 0, nTiles - 1);
    const cnt = (maxTx - minTx + 1) * (maxTy - minTy + 1);
    if (cnt <= 64 || z <= 4) break;
    z--;
  }

  const allowTileFetch = performance.now() >= tileFetchPausedUntil;
  ctx.save();
  ctx.globalAlpha = clamp(geoRef.basemapOpacity ?? 0.72, 0.05, 1);
  ctx.imageSmoothingEnabled = true;
  for (let ty = minTy; ty <= maxTy; ty++) {
    for (let tx = minTx; tx <= maxTx; tx++) {
      const cNW = tileToLatLon(tx, ty, z);
      const cSE = tileToLatLon(tx + 1, ty + 1, z);
      const xyNW = llToXY(cNW.lat, cNW.lon, geoRef.originLat, geoRef.originLon, metersPerPixel);
      const xySE = llToXY(cSE.lat, cSE.lon, geoRef.originLat, geoRef.originLon, metersPerPixel);
      const pNW = w2s(xyNW.x, xyNW.y);
      const pSE = w2s(xySE.x, xySE.y);
      const x0 = Math.round(pNW.x);
      const y0 = Math.round(pNW.y);
      const x1 = Math.round(pSE.x);
      const y1 = Math.round(pSE.y);
      const rw = x1 - x0;
      const rh = y1 - y0;
      if (!(rw > 0 && rh > 0)) continue;

      const img = allowTileFetch
        ? tileCache.getTile(geoRef.basemap, z, tx, ty)
        : (typeof tileCache.peekTile === 'function' ? tileCache.peekTile(geoRef.basemap, z, tx, ty) : null);
      if (img) {
        ctx.drawImage(img, x0, y0, rw, rh);
      } else if (typeof tileCache.peekTile === 'function') {
        const wx = ((tx % nTiles) + nTiles) % nTiles;
        const minAz = 4;
        for (let az = z - 1; az >= minAz; az--) {
          const factor = 1 << (z - az);
          const atx = Math.floor(wx / factor);
          const aty = Math.floor(ty / factor);
          const parentImg = tileCache.peekTile(geoRef.basemap, az, atx, aty);
          if (parentImg) {
            const iw = parentImg.naturalWidth || parentImg.width || 256;
            const ih = parentImg.naturalHeight || parentImg.height || 256;
            const sw = iw / factor;
            const sh = ih / factor;
            const sx = (wx - atx * factor) * sw;
            const sy = (ty - aty * factor) * sh;
            ctx.drawImage(parentImg, sx, sy, sw, sh, x0, y0, rw, rh);
            break;
          }
        }
      }
    }
  }
  ctx.restore();
  return true;
}

function drawGrid(subtle = false) {
  ctx.strokeStyle = subtle ? 'rgba(0,0,0,0.03)' : 'rgba(0,0,0,0.05)';
  ctx.lineWidth = 1;
  const stepWorld = 100, stepScreen = stepWorld * camera.scale;
  if (stepScreen < 25) return;
  const startX = Math.floor(camera.x / stepWorld) * stepWorld;
  const startY = Math.floor(camera.y / stepWorld) * stepWorld;
  const endX = camera.x + viewWidth / camera.scale;
  const endY = camera.y + viewHeight / camera.scale;
  for (let x = startX; x <= endX; x += stepWorld) {
    const s = w2s(x, 0);
    ctx.beginPath(); ctx.moveTo(s.x, 0); ctx.lineTo(s.x, viewHeight); ctx.stroke();
  }
  for (let y = startY; y <= endY; y += stepWorld) {
    const s = w2s(0, y);
    ctx.beginPath(); ctx.moveTo(0, s.y); ctx.lineTo(viewWidth, s.y); ctx.stroke();
  }
}

function drawStatic() {
  if (networkDirty) recomputeNetwork();
  if (showCoverage && coverageDirty) {
    updateCoverageCanvas();
  }

  ctx.setTransform(viewDpr, 0, 0, viewDpr, 0, 0);
  ctx.clearRect(0, 0, viewWidth, viewHeight);
  const hasMap = drawBasemapTiles();
  drawGrid(hasMap);

  // Shaded DEM hillshade & contour lines overlay (viewport-cropped for deep zoom stability)
  if (currentTerrain && geoRef.showHillshade && hillshadeCanvas.width > 0 && hillshadeCanvas.height > 0) {
    const tl = w2s(currentTerrain.minX, currentTerrain.minY);
    const br = w2s(currentTerrain.maxX, currentTerrain.maxY);
    const dstW = br.x - tl.x;
    const dstH = br.y - tl.y;
    if (dstW > 0.5 && dstH > 0.5) {
      const dx0 = Math.max(0, tl.x);
      const dy0 = Math.max(0, tl.y);
      const dx1 = Math.min(viewWidth, br.x);
      const dy1 = Math.min(viewHeight, br.y);
      if (dx1 > dx0 && dy1 > dy0) {
        const sx = ((dx0 - tl.x) / dstW) * hillshadeCanvas.width;
        const sy = ((dy0 - tl.y) / dstH) * hillshadeCanvas.height;
        const sw = ((dx1 - dx0) / dstW) * hillshadeCanvas.width;
        const sh = ((dy1 - dy0) / dstH) * hillshadeCanvas.height;
        ctx.save();
        ctx.imageSmoothingEnabled = true;
        ctx.globalAlpha = hasMap ? 0.55 : 0.85;
        ctx.drawImage(hillshadeCanvas, sx, sy, sw, sh, dx0, dy0, dx1 - dx0, dy1 - dy0);
        ctx.restore();
      }
    }
  }

  // Coverage heatmap overlay
  if (showCoverage && covBounds && covCanvas.width > 0 && covCanvas.height > 0) {
    const tl = w2s(covBounds.minX, covBounds.minY);
    const wPx = (covBounds.maxX - covBounds.minX) * camera.scale;
    const hPx = (covBounds.maxY - covBounds.minY) * camera.scale;
    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(covCanvas, tl.x, tl.y, wPx, hPx);
    ctx.restore();
  }

  // Measurement line
  if (measurePts.length) {
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const a = w2s(measurePts[0].x, measurePts[0].y);
    ctx.moveTo(a.x, a.y);
    const b = measurePts[1] ? w2s(measurePts[1].x, measurePts[1].y) : null;
    const m = b || w2s(lastMouseWorld.x, lastMouseWorld.y);
    ctx.lineTo(m.x, m.y);
    ctx.stroke();
    if (measurePts.length === 2) {
      const mid = { x: (measurePts[0].x + measurePts[1].x) / 2, y: (measurePts[0].y + measurePts[1].y) / 2 };
      const ms = w2s(mid.x, mid.y);
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.font = '12px sans-serif';
      ctx.fillText(measureResult.textContent || '', ms.x + 6, ms.y - 6);
    }
  }

  // Obstacles (BVH viewport culling + world-space Path2D cache)
  const viewport = getViewport();
  const visibleObstacles = showObstacles ? spatialIndex.query(viewport) : [];
  const labelFontPx = 12;

  for (const ob of visibleObstacles) {
    const obBounds = ob.type === 'polygon' ? (ob.bounds || getPolygonBounds(ob.points)) : null;
    const screenSize = ob.type === 'polygon'
      ? Math.min(obBounds.maxX - obBounds.minX, obBounds.maxY - obBounds.minY) * camera.scale
      : ob.radius * 2 * camera.scale;

    if (screenSize < 2) continue;

    const material = ob.material || 'default';
    const rgb = getMaterialRgb(material);
    const matAlpha = getMaterialAlpha(material);
    const fillAlpha = Math.max(0.3, Math.min(0.8, 0.4 + matAlpha * 0.1));
    const strokeAlpha = Math.max(0.5, Math.min(1.0, fillAlpha + 0.2));

    if (ob.type === 'polygon') {
      const path = getPolygonPath2D(ob);
      ctx.save();
      ctx.scale(camera.scale, camera.scale);
      ctx.translate(-camera.x, -camera.y);
      ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${fillAlpha})`;
      ctx.fill(path);
      ctx.lineWidth = 1.5 / camera.scale;
      ctx.strokeStyle = `rgba(${Math.max(0, rgb[0] - 40)},${Math.max(0, rgb[1] - 40)},${Math.max(0, rgb[2] - 40)},${strokeAlpha})`;
      ctx.stroke(path);

      if (selected && selected.type === 'obstacle' && selected.ref === ob) {
        ctx.lineWidth = 2.5 / camera.scale;
        ctx.strokeStyle = 'rgba(0,120,255,0.9)';
        ctx.stroke(path);
      }
      ctx.restore();

      if (screenSize > 30) {
        const centerX = (obBounds.minX + obBounds.maxX) * 0.5;
        const centerY = (obBounds.minY + obBounds.maxY) * 0.5;
        const labelPos = w2s(centerX, centerY);
        ctx.fillStyle = '#000';
        ctx.font = `${labelFontPx}px sans-serif`;
        ctx.fillText(`Obs ${ob.id} (${MATERIALS[material]?.name || material})`, labelPos.x - 45, labelPos.y - 4);
      }
    } else {
      const s = w2s(ob.x, ob.y);
      const r = ob.radius * camera.scale;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, TWO_PI);
      ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${fillAlpha})`;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = `rgba(${Math.max(0, rgb[0] - 40)},${Math.max(0, rgb[1] - 40)},${Math.max(0, rgb[2] - 40)},${strokeAlpha})`;
      ctx.stroke();

      if (selected && selected.type === 'obstacle' && selected.ref === ob) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, r + 4, 0, TWO_PI);
        ctx.strokeStyle = 'rgba(0,120,255,0.9)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }

      if (screenSize > 30) {
        ctx.fillStyle = '#000';
        ctx.font = `${labelFontPx}px sans-serif`;
        ctx.fillText(`Obs ${ob.id} (${MATERIALS[material]?.name || material})`, s.x - r, s.y - r - 6);
      }
    }
  }

  // Live RF Links Overlay
  if (showLinks && networkAnalysis) {
    for (const edge of networkAnalysis.activeEdges) {
      const p1 = w2s(edge.fromNode.x, edge.fromNode.y);
      const p2 = w2s(edge.toNode.x, edge.toNode.y);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      if (edge.status === 'reliable') {
        ctx.strokeStyle = edge.isBackhaul ? 'rgba(13, 148, 136, 0.88)' : 'rgba(22, 163, 74, 0.85)';
        ctx.lineWidth = edge.isBackhaul ? 2.5 : 2;
      } else {
        ctx.setLineDash([6, 4]);
        ctx.strokeStyle = 'rgba(217, 119, 6, 0.88)';
        ctx.lineWidth = 2;
      }
      ctx.stroke();
      ctx.restore();

      const segLenPx = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (segLenPx > 55) {
        const mx = (p1.x + p2.x) * 0.5;
        const my = (p1.y + p2.y) * 0.5;
        const terrDb = networkAnalysis.nodeStatus?.get(edge.toNode.id)?.linkToParent?.terrainLossDb || 0;
        const txt = `+${edge.marginDb.toFixed(0)} dB${terrDb > 3 ? ' ⛰️' : ''}`;
        ctx.save();
        ctx.font = 'bold 10px sans-serif';
        const tw = ctx.measureText(txt).width + 8;
        ctx.fillStyle = 'rgba(255,255,255,0.9)';
        ctx.strokeStyle = edge.status === 'reliable' ? 'rgba(22,163,74,0.45)' : 'rgba(217,119,6,0.55)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.rect(mx - tw / 2, my - 9, tw, 16);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = edge.status === 'reliable' ? '#166534' : '#92400e';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, mx, my - 1);
        ctx.restore();
      }
    }
  }

  // Suggested Relay Spot Markers (★1..★3)
  if (suggestedRelays.length > 0) {
    const tPulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.005);
    for (let i = 0; i < suggestedRelays.length; i++) {
      const sr = suggestedRelays[i];
      const sp = w2s(sr.x, sr.y);
      ctx.save();
      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 16 + tPulse * 5, 0, TWO_PI);
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.78)';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.beginPath();
      ctx.arc(sp.x, sp.y, 11, 0, TWO_PI);
      ctx.fillStyle = '#f59e0b';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`★${i + 1}`, sp.x, sp.y + 0.5);

      const altStr = currentTerrain ? `${sr.groundM.toFixed(0)}m` : '';
      const rescueStr = sr.newlyReliableCount > 0 ? `+${sr.newlyReliableCount}` : '';
      const subLabel = [altStr, rescueStr].filter(Boolean).join(' · ');
      if (subLabel) {
        ctx.font = '600 10px sans-serif';
        const bw = ctx.measureText(subLabel).width + 8;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
        ctx.fillRect(sp.x - bw / 2, sp.y + 14, bw, 15);
        ctx.fillStyle = '#fef3c7';
        ctx.fillText(subLabel, sp.x, sp.y + 21.5);
      }
      ctx.restore();
    }
  }

  // Constant screen-space radii for network nodes so markers never balloon on zoom
  const relayScreenR = 9;
  const hiveScreenR = 7.5;
  const serverScreenR = 9.5;
  const drawNodeLabel = (text, x, y, font) => {
    ctx.save();
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(255,255,255,0.88)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = '#0f172a';
    ctx.fillText(text, x, y);
    ctx.restore();
  };

  // ACK halos (confirmation pulse on hives & relays when an ACK arrives)
  const now = performance.now(), pulseDuration = 2000;
  for (const n of [...relays, ...hives]) {
    if (!n.ackPulses) continue;
    n.ackPulses = n.ackPulses.filter(p => (now - p.t) < pulseDuration);
    const baseR = (n.role === 'relay' || relays.includes(n)) ? relayScreenR : hiveScreenR;
    for (const p of n.ackPulses) {
      const k = Math.min(1, (now - p.t) / pulseDuration);
      const fade = 1 - k;
      const s = w2s(n.x, n.y);
      ctx.beginPath();
      ctx.arc(s.x, s.y, baseR + 4 + 22 * k, 0, TWO_PI);
      ctx.strokeStyle = `rgba(15,23,42,${0.6 * fade})`;
      ctx.lineWidth = 5;
      ctx.stroke();

      ctx.strokeStyle = `rgba(34,197,94,${fade})`;
      ctx.lineWidth = 2.8;
      ctx.stroke();
    }
  }

  // Relays (teal rotated diamond)
  for (const r of relays) {
    const s = w2s(r.x, r.y);
    const st = networkAnalysis?.nodeStatus?.get(r.id)?.status;

    if (st === 'offline' || st === 'marginal') {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, relayScreenR + 5, 0, TWO_PI);
      ctx.strokeStyle = st === 'offline' ? '#dc2626' : '#d97706';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = '#0d9488';
    ctx.beginPath();
    ctx.moveTo(s.x, s.y - relayScreenR);
    ctx.lineTo(s.x + relayScreenR, s.y);
    ctx.lineTo(s.x, s.y + relayScreenR);
    ctx.lineTo(s.x - relayScreenR, s.y);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(s.x, s.y, 2.6, 0, TWO_PI);
    ctx.fill();

    if (selected && selected.type === 'relay' && selected.ref === r) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, relayScreenR + 4.5, 0, TWO_PI);
      ctx.strokeStyle = 'rgba(0,120,255,0.9)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    if (st === 'offline') {
      ctx.fillStyle = '#dc2626';
      ctx.font = 'bold 11px sans-serif';
      ctx.fillText('!', s.x + relayScreenR + 5, s.y + 4);
    }

    if (camera.scale >= 0.08) {
      const altSuffix = currentTerrain ? ` · ${sampleTerrainElevation(currentTerrain, r.x, r.y).toFixed(0)}m` : '';
      drawNodeLabel(`${r.id} (${r.heightM ?? 5}m${altSuffix})`, s.x, s.y - relayScreenR - 6, `600 ${labelFontPx}px sans-serif`);
    }
  }

  // Hives
  for (const h of hives) {
    const s = w2s(h.x, h.y);
    const st = networkAnalysis?.nodeStatus?.get(h.id)?.status;

    if (st === 'offline' || st === 'marginal') {
      ctx.save();
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(s.x, s.y, hiveScreenR + 4, 0, TWO_PI);
      ctx.strokeStyle = st === 'offline' ? '#dc2626' : '#d97706';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.arc(s.x, s.y, hiveScreenR, 0, TWO_PI);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();

    if (h.canRelay) {
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(s.x, s.y, 4.2, 0, TWO_PI);
      ctx.stroke();
    }

    if (selected && selected.type === 'hive' && selected.ref === h) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, hiveScreenR + 4, 0, TWO_PI);
      ctx.strokeStyle = 'rgba(0,120,255,0.9)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    if (camera.scale >= 0.08) {
      const altSuffix = currentTerrain ? ` · ${sampleTerrainElevation(currentTerrain, h.x, h.y).toFixed(0)}m` : '';
      drawNodeLabel(`${h.id} (${h.heightM ?? 1.2}m${altSuffix})`, s.x, s.y - hiveScreenR - 6, `${labelFontPx}px sans-serif`);
    }
  }

  // Server
  const ss = w2s(server.x, server.y);
  ctx.beginPath();
  ctx.arc(ss.x, ss.y, serverScreenR + 5, 0, TWO_PI);
  ctx.strokeStyle = 'rgba(255,255,255,0.88)';
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(220,38,38,0.92)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(ss.x, ss.y, serverScreenR, 0, TWO_PI);
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(15,23,42,0.75)';
  ctx.stroke();

  if (selected && selected.type === 'server') {
    ctx.beginPath();
    ctx.arc(ss.x, ss.y, serverScreenR + 9, 0, TWO_PI);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 5.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(0,120,255,0.95)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  const srvAltSuffix = currentTerrain ? ` · ${sampleTerrainElevation(currentTerrain, server.x, server.y).toFixed(0)}m` : '';
  drawNodeLabel(`${server.id} (${server.heightM ?? 10}m${srvAltSuffix})`, ss.x, ss.y - serverScreenR - 8, `600 ${labelFontPx}px sans-serif`);
}

function drawWaves() {
  ctx.setTransform(viewDpr, 0, 0, viewDpr, 0, 0);
  const nowMs = performance.now();
  const softBand = Math.max(6, fadeMarginDb);
  ctx.save();
  ctx.lineCap = 'butt';
  for (const o of waves) {
    const cap = o.maxRadius ?? getRange();
    const s = w2s(o.x, o.y);
    const radiusScreen = Math.min(o.r, cap) * camera.scale;
    if (radiusScreen <= 0.5) continue;

    const isServerOrAck = (o.type === 'ACK' || o.emitterId === server.id);
    const progress = (nowMs - o.startTime) / WAVE_DURATION_MS;
    const tailFade = realistic
      ? (progress <= 1 ? 1 : clamp(1 - (progress - 1) / 0.1, 0, 1))
      : clamp(o.alpha / Math.max(0.01, o.startAlpha), 0, 1);
    if (tailFade <= 0.01) continue;

    for (let i = 0; i < SECTORS; i++) {
      const a0 = i * SECTOR_RAD;
      const a1 = (i + 1) * SECTOR_RAD;

      if (realistic && o.marginSectors) {
        const marginDb = o.marginSectors[i];
        if (marginDb < 0) continue; // Undecodable / blocked by terrain or obstacles

        const lossDb = o.lossSectors ? o.lossSectors[i] : 0;
        const attFactor = clamp(1 - lossDb / 40, 0.35, 1);

        if (marginDb >= softBand) {
          const strength = clamp((marginDb - softBand) / 25, 0, 1);
          const vis = clamp((0.68 + 0.32 * strength) * (0.55 + 0.45 * attFactor) * tailFade, 0, 1);
          const wScale = 0.65 + 0.35 * attFactor;

          ctx.beginPath();
          ctx.arc(s.x, s.y, radiusScreen, a0, a1, false);
          ctx.lineWidth = (isServerOrAck ? 8.0 : 6.2) * wScale;
          ctx.strokeStyle = `rgba(15,23,42,${(isServerOrAck ? 0.78 : 0.64) * vis})`;
          ctx.stroke();

          ctx.lineWidth = (isServerOrAck ? 4.2 : 3.2) * wScale;
          ctx.strokeStyle = isServerOrAck
            ? `rgba(255,95,0,${Math.min(1, 0.15 + 0.85 * vis)})`
            : `rgba(14,165,233,${Math.min(1, 0.15 + 0.85 * vis)})`;
          ctx.stroke();

          if (attFactor > 0.65) {
            ctx.lineWidth = isServerOrAck ? 1.6 : 1.1;
            ctx.strokeStyle = isServerOrAck
              ? `rgba(255,248,210,${0.9 * vis * attFactor})`
              : `rgba(224,242,254,${0.85 * vis * attFactor})`;
            ctx.stroke();
          }
        } else {
          const mFrac = clamp(marginDb / softBand, 0, 1);
          const vis = clamp((0.24 + 0.44 * mFrac) * tailFade, 0, 1);
          const wScale = 0.52 + 0.28 * mFrac;

          ctx.beginPath();
          ctx.arc(s.x, s.y, radiusScreen, a0, a1, false);
          ctx.lineWidth = (isServerOrAck ? 5.2 : 4.2) * wScale;
          ctx.strokeStyle = `rgba(15,23,42,${0.55 * vis})`;
          ctx.stroke();

          ctx.lineWidth = (isServerOrAck ? 2.8 : 2.2) * wScale;
          ctx.strokeStyle = isServerOrAck
            ? `rgba(255,140,0,${vis})`
            : `rgba(56,189,248,${vis})`;
          ctx.stroke();
        }
      } else {
        const eff = clamp(o.alpha * o.alphaSectors[i], 0, 1);
        if (eff <= 0.10) continue;

        ctx.beginPath();
        ctx.arc(s.x, s.y, radiusScreen, a0, a1, false);
        ctx.lineWidth = isServerOrAck ? 6.5 : 5.2;
        ctx.strokeStyle = `rgba(15,23,42,${0.65 * eff})`;
        ctx.stroke();

        ctx.lineWidth = isServerOrAck ? 3.5 : 2.8;
        ctx.strokeStyle = isServerOrAck
          ? `rgba(255,95,0,${eff})`
          : `rgba(14,165,233,${eff})`;
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function renderState() {
  if (!stateDirty) return;
  if (networkDirty) recomputeNetwork();
  const out = [];
  out.push(`[App] LoRaHiveSim v${APP_VERSION}`);
  out.push(`[Camera] x=${camera.x.toFixed(1)} y=${camera.y.toFixed(1)} scale=${camera.scale.toFixed(3)}`);
  const sensDbm = loraSensitivityDbm(lora.sf, lora.bw);
  const toaMs = loraTimeOnAirMs(lora.sf, lora.bw, lora.cr, 20);
  const dutyWaitS = (toaMs * 99) / 1000;
  out.push(`[LoRa] SF=${lora.sf}, BW=${lora.bw}kHz, CR=4/${lora.cr}, Sens=${sensDbm.toFixed(1)} dBm`);
  out.push(`  ToA(20B)=${toaMs.toFixed(1)} ms | EU868 1% DC interval=${dutyWaitS.toFixed(2)} s`);
  const rangeHiveToServerM = calcLinkRangeMeters({
    sf: lora.sf,
    bw: lora.bw,
    txDbm: txDbmDefault,
    txGainDbi: 0,
    rxGainDbi: server.antennaGainDbi,
    fMHz,
    model: propagationModel,
    ht_m: 1.2,
    hr_m: server.heightM,
    fadeMarginDb
  });
  const horizonM = radioHorizonMeters(1.2, server.heightM);
  const fresnel1km = fresnelRadiusMeters(1000, fMHz);
  out.push(`  Model=${propagationModel}, Margin=${fadeMarginDb}dB, Hive(1.2m)↔Srv(${server.heightM}m) ≈ ${rangeHiveToServerM.toFixed(0)} m`);
  out.push(`  Horizon=${(horizonM / 1000).toFixed(1)} km | 1st Fresnel @1km=${fresnel1km.toFixed(1)} m`);
  if (networkAnalysis) {
    const s = networkAnalysis.summary;
    out.push(`[Network] Hives: ${s.reliableHives} reliable, ${s.marginalHives} marginal, ${s.offlineHives} offline | Relays: ${s.connectedRelays}/${s.totalRelays}`);
  }
  if (currentTerrain) {
    out.push(`[Terrain] src=${currentTerrain.source} elev=${currentTerrain.minElev.toFixed(0)}..${currentTerrain.maxElev.toFixed(0)}m grid=${currentTerrain.width}x${currentTerrain.height} 3dObs=${use3dObstacles} hillshade=${geoRef.showHillshade}`);
  }
  if (geoRef.enabled) {
    out.push(`[Geo] lat=${geoRef.originLat.toFixed(4)} lon=${geoRef.originLon.toFixed(4)} map=${geoRef.basemap} (${geoRef.radiusKm}km)`);
  }
  out.push(`[Radio] realistic=${realistic} cumulative=${useCumulativeAttenuation} maxObs=${MAX_OBSTACLE_DB}dB f=${fMHz}MHz m/p=${metersPerPixel} fading=${shadowFading} dc=${enforceDutyCycle}`);
  out.push(`[Obstacles] ${obstacles.length}`);
  const limit = Math.min(obstacles.length, 50);
  for (let i = 0; i < limit; i++) {
    const o = obstacles[i];
    const k = getObstacleAlpha(o);
    const dbPerM = (k * NEPER_TO_DB).toFixed(1);
    const mat = o.material || 'default';
    if (o.type === 'polygon') {
      const b = o.bounds || getPolygonBounds(o.points);
      const centerX = (b.minX + b.maxX) / 2;
      const centerY = (b.minY + b.maxY) / 2;
      out.push(`  Obs ${o.id}: polygon (${o.points.length} pts), center:(${centerX.toFixed(0)}, ${centerY.toFixed(0)}), mat=${mat}, α=${k.toFixed(3)} Np/m (${dbPerM} dB/m)`);
    } else {
      out.push(`  Obs ${o.id}: (x:${o.x.toFixed(0)}, y:${o.y.toFixed(0)}), R=${o.radius}, mat=${mat}, α=${k.toFixed(3)} Np/m (${dbPerM} dB/m)`);
    }
  }
  if (obstacles.length > 50) {
    out.push(`  ... (+${obstacles.length - 50} more)`);
  }
  out.push(`[Server] ${server.id} (${server.heightM}m, ${server.antennaGainDbi}dBi, ${server.txPowerDbm}dBm) seen:${serverSeen.size}`);
  for (const r of relays) {
    const st = networkAnalysis?.nodeStatus?.get(r.id)?.status || '—';
    out.push(`[Relay] ${r.id} (${r.heightM}m, ${r.antennaGainDbi}dBi, ${r.txPowerDbm}dBm) [${st}]`);
  }
  for (const h of hives) {
    const st = networkAnalysis?.nodeStatus?.get(h.id)?.status || '—';
    out.push(`[Hive] ${h.id} (${h.heightM}m, ${h.antennaGainDbi}dBi, ${h.txPowerDbm}dBm${h.canRelay ? ', relay' : ''}) [${st}]`);
  }
  statePre.textContent = out.join("\n");
  stateDirty = false;
}

function renderStats() {
  if (!statsDirty) return;
  const success = stats.dataSent ? (stats.originAcked / stats.dataSent * 100).toFixed(1) : '—';
  const avgHops = stats.deliveries ? (stats.totalHops / stats.deliveries).toFixed(2) : '—';
  const avgLat = stats.deliveries ? (stats.latencySumMs / stats.deliveries).toFixed(0) + ' ms' : '—';
  const avgRadioRtt = stats.deliveries ? (stats.radioRttSumMs / stats.deliveries).toFixed(0) + ' ms' : '—';
  statsPre.textContent =
`DATA sent:       ${stats.dataSent}
To server:       ${stats.dataDelivered}
ACK to origin:   ${stats.originAcked} (success: ${success}%)
Relayed DATA:    ${stats.relaysData}
Relayed ACK:     ${stats.relaysAck}
TTL drops:       ${stats.ttlDrops}
Shadow drops:    ${stats.shadowDrops}
Collision drops: ${stats.collisionDrops}
Duty-cycle blk:  ${stats.dutyCycleDrops}
Dup ignored:     ${stats.dupIgnored}
Avg hops:        ${avgHops}
Avg radio RTT:   ${avgRadioRtt}
Avg anim lat:    ${avgLat}`;
  statsDirty = false;
}

function loop() {
  drawStatic();
  updateWaves();
  drawWaves();
  renderState();
  renderStats();
  drawMinimap();
  requestAnimationFrame(loop);
}
loop();

// --- Minimap ---
function drawMinimap() {
  if (minimapWrap && minimapWrap.classList.contains('collapsed')) return;
  const w = minimap.width, h = minimap.height;
  mctx.clearRect(0, 0, w, h);
  const rawB = getWorldBounds();
  const padHalfW = Math.max(200, (rawB.maxX - rawB.minX) * 0.55);
  const padHalfH = Math.max(200, (rawB.maxY - rawB.minY) * 0.55);
  const bCx = (rawB.minX + rawB.maxX) * 0.5;
  const bCy = (rawB.minY + rawB.maxY) * 0.5;
  const b = { minX: bCx - padHalfW, maxX: bCx + padHalfW, minY: bCy - padHalfH, maxY: bCy + padHalfH };

  const sx = w / (b.maxX - b.minX || 1);
  const sy = h / (b.maxY - b.minY || 1);
  const ms = Math.min(sx, sy);
  const offX = (w - (b.maxX - b.minX) * ms) / 2;
  const offY = (h - (b.maxY - b.minY) * ms) / 2;
  function mmx(wx) { return offX + (wx - b.minX) * ms; }
  function mmy(wy) { return offY + (wy - b.minY) * ms; }

  for (const o of obstacles) {
    const rgb = getMaterialRgb(o.material);
    mctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.55)`;
    mctx.strokeStyle = 'rgba(30,30,30,0.6)';
    if (o.type === 'polygon') {
      mctx.beginPath();
      mctx.moveTo(mmx(o.points[0].x), mmy(o.points[0].y));
      for (let i = 1; i < o.points.length; i++) {
        mctx.lineTo(mmx(o.points[i].x), mmy(o.points[i].y));
      }
      mctx.closePath();
      mctx.fill();
      mctx.stroke();
    } else {
      mctx.beginPath();
      mctx.arc(mmx(o.x), mmy(o.y), Math.max(2, o.radius * ms), 0, TWO_PI);
      mctx.fill();
      mctx.stroke();
    }
  }
  for (const r of relays) {
    mctx.beginPath(); mctx.arc(mmx(r.x), mmy(r.y), 3.5, 0, TWO_PI); mctx.fillStyle = '#0d9488'; mctx.fill();
  }
  for (const hv of hives) {
    mctx.beginPath(); mctx.arc(mmx(hv.x), mmy(hv.y), 3, 0, TWO_PI); mctx.fillStyle = '#15803d'; mctx.fill();
  }
  mctx.beginPath(); mctx.arc(mmx(server.x), mmy(server.y), 4, 0, TWO_PI); mctx.fillStyle = '#dc2626'; mctx.fill();

  const vx = mmx(camera.x), vy = mmy(camera.y);
  const vw = (viewWidth / camera.scale) * ms, vh = (viewHeight / camera.scale) * ms;
  const dw = Math.max(4, vw), dh = Math.max(4, vh);
  const dx = vx + (vw - dw) * 0.5, dy = vy + (vh - dh) * 0.5;
  mctx.strokeStyle = '#007bff'; mctx.lineWidth = 2; mctx.strokeRect(dx, dy, dw, dh);
  minimap._map = { b, ms, offX, offY, mmx, mmy };
}

let miniDragging = false;
minimap.addEventListener('pointerdown', e => {
  miniDragging = true;
  try { minimap.setPointerCapture(e.pointerId); } catch (_) {}
  panViaMinimap(e);
});
minimap.addEventListener('pointermove', e => {
  if (miniDragging) panViaMinimap(e);
});
function stopMiniDrag(e) {
  miniDragging = false;
  if (e && e.pointerId !== undefined) {
    try { minimap.releasePointerCapture(e.pointerId); } catch (_) {}
  }
}
minimap.addEventListener('pointerup', stopMiniDrag);
minimap.addEventListener('pointercancel', stopMiniDrag);

function panViaMinimap(e) {
  const mm = minimap._map;
  if (!mm) return;
  const rect = minimap.getBoundingClientRect();
  const scaleX = minimap.width / Math.max(1, rect.width);
  const scaleY = minimap.height / Math.max(1, rect.height);
  const sx = (e.clientX - rect.left) * scaleX;
  const sy = (e.clientY - rect.top) * scaleY;
  const wx = (sx - mm.offX) / mm.ms + mm.b.minX;
  const wy = (sy - mm.offY) / mm.ms + mm.b.minY;
  camera.x = wx - (viewWidth / 2) / camera.scale;
  camera.y = wy - (viewHeight / 2) / camera.scale;
  stateDirty = true;
}

// --- Interactions ---
function isEditableTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

canvas.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('keydown', e => {
  if (isEditableTarget(e.target)) return;
  if (e.code === 'Space') {
    e.preventDefault();
    spaceDown = true;
    document.body.style.cursor = 'grab';
  }
  if (e.key === 'Escape') {
    if (measureMode) setMeasureMode(false);
    if (placeMode) setPlaceMode(null);
    closeDrawer();
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selected && selected.type !== 'server') {
    e.preventDefault();
    deleteSelection();
  }
});
window.addEventListener('keyup', e => {
  if (e.code === 'Space') {
    spaceDown = false;
    document.body.style.cursor = '';
  }
});

let downInfo = null;
let lastMouseWorld = { x: 0, y: 0 };
const activePointers = new Map();
let pinchState = null;
let emptyPanCandidate = null;

function createHiveAt(wx, wy) {
  const nh = {
    x: wx, y: wy,
    id: nextHiveId(),
    role: 'hive',
    txPower: 1,
    txPowerDbm: txDbmDefault,
    heightM: 1.2,
    antennaGainDbi: 0,
    canRelay: true,
    seenData: new Set(),
    seenAck: new Set(),
    ackPulses: [],
    dutyBlockedUntil: 0
  };
  hives.push(nh);
  invalidateRf(true);
  recomputeNetwork();
  setSelected({ type: 'hive', ref: nh });
  return nh;
}

function createRelayAt(wx, wy) {
  const nr = {
    x: wx, y: wy,
    id: nextRelayId(),
    role: 'relay',
    txPower: 1,
    txPowerDbm: txDbmDefault,
    heightM: 5,
    antennaGainDbi: 3,
    canRelay: true,
    seenData: new Set(),
    seenAck: new Set(),
    ackPulses: [],
    dutyBlockedUntil: 0
  };
  relays.push(nr);
  invalidateRf(true);
  recomputeNetwork();
  setSelected({ type: 'relay', ref: nr });
  return nr;
}

function createObstacleAt(wx, wy) {
  const r = clamp(Number.isFinite(Number(obsRadiusInput.value)) ? Number(obsRadiusInput.value) : 40, 5, 500);
  const material = obsMaterial?.value || 'brick';
  const rawAbs = Number(obsLossInput.value);
  const absorption = Number.isFinite(rawAbs) ? clamp(rawAbs, 0, 5) : getMaterialAlpha(material);
  const rawH = obsHeightInput ? Number(obsHeightInput.value) : NaN;
  const heightM = Number.isFinite(rawH) ? clamp(rawH, 0, 300) : getMaterialDefaultHeight(material);
  const no = {
    id: obsCounter++,
    type: 'circle',
    x: wx, y: wy,
    radius: r,
    heightM,
    loss: clamp(absorption * 0.1, 0, 0.95),
    absorption,
    material,
    k: absorption
  };
  obstacles.push(no);
  spatialIndex.add(no);
  invalidateRf(true);
  recomputeNetwork();
  setSelected({ type: 'obstacle', ref: no });
  return no;
}

canvas.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
  const rect = canvas.getBoundingClientRect();
  const s = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  activePointers.set(e.pointerId, { sx: s.x, sy: s.y, pointerType: e.pointerType });
  try { canvas.setPointerCapture(e.pointerId); } catch (_) {}

  if (activePointers.size >= 2) {
    currentDrag = null;
    downInfo = null;
    emptyPanCandidate = null;
    panning = false;
    const pts = Array.from(activePointers.values());
    const p1 = pts[0], p2 = pts[1];
    const midSx = (p1.sx + p2.sx) * 0.5;
    const midSy = (p1.sy + p2.sy) * 0.5;
    const d = Math.max(1, Math.hypot(p2.sx - p1.sx, p2.sy - p1.sy));
    const midW = s2w(midSx, midSy);
    pinchState = { startDist: d, startScale: camera.scale, midWorldX: midW.x, midWorldY: midW.y };
    return;
  }

  const m = s2w(s.x, s.y);
  lastMouseWorld = m;

  if (spaceDown || e.button === 1 || e.button === 2) {
    panning = true;
    lastMouse = s;
    downInfo = null;
    emptyPanCandidate = null;
    return;
  }

  if (placeMode) {
    if (placeMode === 'hive') createHiveAt(m.x, m.y);
    else if (placeMode === 'relay') createRelayAt(m.x, m.y);
    else createObstacleAt(m.x, m.y);
    setPlaceMode(null);
    downInfo = null;
    return;
  }

  if (measureMode) {
    const snap = findSnapPoint(m);
    measurePts.push(snap || { x: m.x, y: m.y, label: 'pt' });
    if (measurePts.length > 2) measurePts.shift();
    updateMeasureResult();
    downInfo = null;
    return;
  }

  // Click a ★ suggested relay pin directly to convert it to a real Relay
  const isTouch = e.pointerType === 'touch';
  const R = (isTouch ? 26 : 14) / camera.scale;
  if (suggestedRelays.length > 0 && !e.shiftKey) {
    for (let i = 0; i < suggestedRelays.length; i++) {
      const sr = suggestedRelays[i];
      if (Math.hypot(m.x - sr.x, m.y - sr.y) < R * 1.4) {
        const created = createRelayAt(sr.x, sr.y);
        suggestedRelays = [];
        const msg = currentLang === 'fr'
          ? `${created.id} posé sur ★${i + 1} (alt ${sr.groundM.toFixed(0)} m)`
          : `${created.id} placed at ★${i + 1} (${sr.groundM.toFixed(0)} m ASL)`;
        setMapStatus(msg);
        log(msg);
        downInfo = null;
        return;
      }
    }
  }

  // Priority-based picking: Hives & Relays -> Server -> Obstacles
  const forceObstacle = e.shiftKey;
  const forceNode = e.altKey;

  if (!forceObstacle) {
    for (const h of hives) {
      if (Math.hypot(m.x - h.x, m.y - h.y) < R) {
        setSelected({ type: 'hive', ref: h });
        currentDrag = { type: 'hive', ref: h, dx: h.x - m.x, dy: h.y - m.y };
        downInfo = { type: 'hive', ref: h, startScreen: s, time: performance.now(), isTouch };
        return;
      }
    }
    for (const r of relays) {
      if (Math.hypot(m.x - r.x, m.y - r.y) < R) {
        setSelected({ type: 'relay', ref: r });
        currentDrag = { type: 'relay', ref: r, dx: r.x - m.x, dy: r.y - m.y };
        downInfo = { type: 'relay', ref: r, startScreen: s, time: performance.now(), isTouch };
        return;
      }
    }
    if (Math.hypot(m.x - server.x, m.y - server.y) < R * 1.15) {
      setSelected({ type: 'server', ref: server });
      currentDrag = { type: 'server', ref: server, dx: server.x - m.x, dy: server.y - m.y };
      downInfo = { type: 'server', ref: server, startScreen: s, time: performance.now(), isTouch };
      return;
    }
  }

  if (!forceNode && showObstacles) {
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const ob = obstacles[i];
      if (obstacleContainsPoint(ob, m.x, m.y)) {
        setSelected({ type: 'obstacle', ref: ob });
        if (ob.locked) {
          // Imported (OSM / GeoJSON) obstacles are fixed to their real-world location.
          currentDrag = null;
          downInfo = null;
          return;
        }
        if (ob.type === 'polygon') {
          const b = ob.bounds || getPolygonBounds(ob.points);
          const centerX = (b.minX + b.maxX) / 2;
          const centerY = (b.minY + b.maxY) / 2;
          currentDrag = { type: 'obstacle', ref: ob, dx: centerX - m.x, dy: centerY - m.y, isPolygon: true };
        } else {
          currentDrag = { type: 'obstacle', ref: ob, dx: ob.x - m.x, dy: ob.y - m.y };
        }
        downInfo = null;
        return;
      }
    }
  }

  emptyPanCandidate = { startSx: s.x, startSy: s.y, lastSx: s.x, lastSy: s.y, moved: false };
  downInfo = { type: 'empty', startScreen: s, time: performance.now(), isTouch };
});

canvas.addEventListener('pointermove', e => {
  const rect = canvas.getBoundingClientRect();
  const s = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  if (activePointers.has(e.pointerId)) {
    const p = activePointers.get(e.pointerId);
    p.sx = s.x;
    p.sy = s.y;
  }

  if (activePointers.size >= 2 && pinchState) {
    const pts = Array.from(activePointers.values());
    const p1 = pts[0], p2 = pts[1];
    const midSx = (p1.sx + p2.sx) * 0.5;
    const midSy = (p1.sy + p2.sy) * 0.5;
    const d = Math.max(1, Math.hypot(p2.sx - p1.sx, p2.sy - p1.sy));
    const neu = clamp(pinchState.startScale * (d / pinchState.startDist), minScale, getMaxScale());
    camera.scale = neu;
    camera.x = pinchState.midWorldX - (midSx / neu);
    camera.y = pinchState.midWorldY - (midSy / neu);
    deferTileFetches(280);
    stateDirty = true;
    return;
  }

  const m = s2w(s.x, s.y);
  lastMouseWorld = m;

  if (panning) {
    const dx = (s.x - lastMouse.x) / camera.scale;
    const dy = (s.y - lastMouse.y) / camera.scale;
    camera.x -= dx;
    camera.y -= dy;
    lastMouse = s;
    stateDirty = true;
    return;
  }

  if (emptyPanCandidate) {
    if (!emptyPanCandidate.moved &&
        Math.hypot(s.x - emptyPanCandidate.startSx, s.y - emptyPanCandidate.startSy) >= 6) {
      emptyPanCandidate.moved = true;
    }
    if (emptyPanCandidate.moved) {
      camera.x -= (s.x - emptyPanCandidate.lastSx) / camera.scale;
      camera.y -= (s.y - emptyPanCandidate.lastSy) / camera.scale;
      stateDirty = true;
    }
    emptyPanCandidate.lastSx = s.x;
    emptyPanCandidate.lastSy = s.y;
    return;
  }

  if (!currentDrag) return;

  if (downInfo && (downInfo.type === 'hive' || downInfo.type === 'relay' || downInfo.type === 'server') && downInfo.isTouch) {
    if (Math.hypot(s.x - downInfo.startScreen.x, s.y - downInfo.startScreen.y) <= 6) {
      return;
    }
  }

  if (currentDrag.type === 'obstacle') {
    const ob = currentDrag.ref;
    if (currentDrag.isPolygon) {
      const b = ob.bounds || getPolygonBounds(ob.points);
      const newCenterX = m.x + currentDrag.dx;
      const newCenterY = m.y + currentDrag.dy;
      const oldCenterX = (b.minX + b.maxX) / 2;
      const oldCenterY = (b.minY + b.maxY) / 2;
      const deltaX = newCenterX - oldCenterX;
      const deltaY = newCenterY - oldCenterY;
      for (const point of ob.points) {
        point.x += deltaX;
        point.y += deltaY;
      }
      ob.bounds = getPolygonBounds(ob.points);
      path2DCache.delete(ob.id);
    } else {
      ob.x = m.x + currentDrag.dx;
      ob.y = m.y + currentDrag.dy;
    }
    spatialIndex.updateBbox(ob);
    invalidateRf(true);
  } else if (currentDrag.type === 'hive' || currentDrag.type === 'relay' || currentDrag.type === 'server') {
    currentDrag.ref.x = m.x + currentDrag.dx;
    currentDrag.ref.y = m.y + currentDrag.dy;
    invalidateRf(currentDrag.type !== 'hive' || !!currentDrag.ref.canRelay);
  }
});

function finishCanvasPointer(e) {
  activePointers.delete(e.pointerId);
  try { canvas.releasePointerCapture(e.pointerId); } catch (_) {}

  if (activePointers.size < 2) {
    pinchState = null;
  }

  if (activePointers.size === 0) {
    panning = false;

    if (emptyPanCandidate) {
      if (e.type === 'pointerup' && !emptyPanCandidate.moved) {
        setSelected(null);
      }
      emptyPanCandidate = null;
    }

    if (e.type === 'pointerup' && downInfo && downInfo.type === 'hive') {
      const rect = canvas.getBoundingClientRect();
      const sEnd = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const movedPx = Math.hypot(sEnd.x - downInfo.startScreen.x, sEnd.y - downInfo.startScreen.y);
      const dt = performance.now() - downInfo.time;
      const maxTapMove = downInfo.isTouch ? 12 : 6;
      const maxTapMs = downInfo.isTouch ? 450 : 350;
      if (movedPx <= maxTapMove && dt < maxTapMs) {
        emitWave(downInfo.ref, 'DATA');
      }
    }

    currentDrag = null;
    downInfo = null;
    if (showCoverage && coverageDirty) updateCoverageCanvas();
  }
}

canvas.addEventListener('pointerup', finishCanvasPointer);
canvas.addEventListener('pointercancel', finishCanvasPointer);

canvas.addEventListener('wheel', e => {
  const rect = canvas.getBoundingClientRect();
  const s = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  const m = s2w(s.x, s.y);

  if (selected && selected.type === 'obstacle') {
    const ob = selected.ref;
    const hitWheel = ob.type === 'polygon'
      ? obstacleContainsPoint(ob, m.x, m.y)
      : Math.hypot(m.x - ob.x, m.y - ob.y) <= ob.radius + 20 / camera.scale;
    if (hitWheel) {
      if (e.shiftKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.02 : -0.02;
        applyObstacleAbsorption(delta, true);
        return;
      } else if (ob.type !== 'polygon') {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 2 : -2;
        applyObstacleRadius(delta, true);
        return;
      }
    }
  }

  e.preventDefault();
  const zoomStep = 1.18;
  const factor = (e.deltaY < 0) ? zoomStep : (1 / zoomStep);
  zoomAt(s.x, s.y, factor);
}, { passive: false });

// Palette drop
function startDrag(e) {
  const type = e.target.getAttribute('data-type');
  e.dataTransfer.setData('text/plain', type);
}
canvas.addEventListener('dragover', e => { e.preventDefault(); });
canvas.addEventListener('drop', e => {
  e.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const s = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  const m = s2w(s.x, s.y);
  const type = e.dataTransfer.getData('text/plain');
  if (type === 'hive') {
    createHiveAt(m.x, m.y);
  } else if (type === 'relay') {
    createRelayAt(m.x, m.y);
  } else if (type === 'obstacle') {
    createObstacleAt(m.x, m.y);
  }
  setPlaceMode(null);
});

// --- Selection & Panels ---
function setSelected(sel) {
  const prevRef = selected?.ref;
  selected = sel;
  if (sel && sel.ref !== prevRef) {
    profileDismissed = false;
  }
  if (deleteBtn) deleteBtn.disabled = !selected || selected.type === 'server';
  const dict = STRINGS[currentLang] || STRINGS.en;

  if (!selected || selected.type !== 'obstacle') {
    obCtxHint.textContent = dict.obstacleContextHint;
    lblRadius.textContent = dict.radiusDefault;
    if (lblHeight) lblHeight.textContent = dict.obstacleHeightDefault || 'Height (default)';
    if (lblMaterial) lblMaterial.textContent = dict.materialDefault;
    lblLoss.textContent = dict.absorptionDefault;
    obsRadiusInput.disabled = obsRadiusNum.disabled = false;
  } else {
    const ob = selected.ref;
    const isPoly = ob.type === 'polygon';
    obCtxHint.textContent = `${dict.editingObstacle} ${ob.id}`;
    lblRadius.textContent = dict.radiusSelected;
    if (lblHeight) lblHeight.textContent = dict.obstacleHeightSelected || 'Height (selected)';
    if (lblMaterial) lblMaterial.textContent = dict.materialSelected;
    lblLoss.textContent = dict.absorptionSelected;
    obsRadiusInput.disabled = obsRadiusNum.disabled = isPoly;

    if (!isPoly) {
      obsRadiusInput.value = obsRadiusNum.value = ob.radius;
      if (selObsRadius && selObsRadiusNum) {
        selObsRadius.value = selObsRadiusNum.value = ob.radius;
      }
    }

    const mat = (ob.material && MATERIALS[ob.material]) ? ob.material : 'default';
    const hVal = isNum(ob.heightM) ? ob.heightM : getMaterialDefaultHeight(mat);
    if (obsHeightInput) obsHeightInput.value = hVal;
    if (selObsHeight) selObsHeight.value = hVal;

    const kVal = getObstacleAlpha(ob);
    obsLossInput.value = obsLossNum.value = kVal;
    if (selObsAbsorption && selObsAbsorptionNum) {
      selObsAbsorption.value = selObsAbsorptionNum.value = kVal;
    }

    if (obsMaterial) obsMaterial.value = mat;
    if (selObsMaterial) selObsMaterial.value = mat;
  }

  noSelection.style.display = selected ? 'none' : '';
  selHivePanel.style.display = selected?.type === 'hive' ? '' : 'none';
  if (selRelayPanel) selRelayPanel.style.display = selected?.type === 'relay' ? '' : 'none';
  if (selServerPanel) selServerPanel.style.display = selected?.type === 'server' ? '' : 'none';
  if (selObstaclePanel) selObstaclePanel.style.display = selected?.type === 'obstacle' ? '' : 'none';

  if (!selected) {
    if (selectionQuickBar) selectionQuickBar.style.display = 'none';
  } else if (selected.type === 'hive') {
    const h = selected.ref;
    selHiveId.textContent = h.id;
    if (selHiveHeight) selHiveHeight.value = h.heightM ?? 1.2;
    if (selHiveGain) selHiveGain.value = h.antennaGainDbi ?? 0;
    if (selHiveTxDbm) selHiveTxDbm.value = h.txPowerDbm ?? txDbmDefault;
    if (selHiveCanRelay) selHiveCanRelay.checked = !!h.canRelay;
    txPower.value = txPowerNum.value = h.txPower ?? 1;
    if (selHiveLinkInfo) selHiveLinkInfo.textContent = formatNodeLinkInfo(h);
    if (selectionQuickBar) {
      selectionQuickBar.style.display = 'flex';
      if (selQuickSendBtn) selQuickSendBtn.style.display = '';
      if (selQuickProfileBtn) selQuickProfileBtn.style.display = '';
      if (selQuickDeleteBtn) selQuickDeleteBtn.style.display = '';
      updateSelectionQuickLabel();
    }
  } else if (selected.type === 'relay') {
    const r = selected.ref;
    if (selRelayId) selRelayId.textContent = r.id;
    if (selRelayHeight) selRelayHeight.value = r.heightM ?? 5;
    if (selRelayGain) selRelayGain.value = r.antennaGainDbi ?? 3;
    if (selRelayTxDbm) selRelayTxDbm.value = r.txPowerDbm ?? txDbmDefault;
    if (selRelayLinkInfo) selRelayLinkInfo.textContent = formatNodeLinkInfo(r);
    if (selectionQuickBar) {
      selectionQuickBar.style.display = 'flex';
      if (selQuickSendBtn) selQuickSendBtn.style.display = 'none';
      if (selQuickProfileBtn) selQuickProfileBtn.style.display = '';
      if (selQuickDeleteBtn) selQuickDeleteBtn.style.display = '';
      updateSelectionQuickLabel();
    }
  } else if (selected.type === 'server') {
    if (selServerId) selServerId.textContent = server.id;
    if (selServerHeight) selServerHeight.value = server.heightM ?? 10;
    if (selServerGain) selServerGain.value = server.antennaGainDbi ?? 5;
    if (selServerTxDbm) selServerTxDbm.value = server.txPowerDbm ?? txDbmDefault;
    if (selectionQuickBar) {
      selectionQuickBar.style.display = 'flex';
      if (selQuickSendBtn) selQuickSendBtn.style.display = 'none';
      if (selQuickProfileBtn) selQuickProfileBtn.style.display = 'none';
      if (selQuickDeleteBtn) selQuickDeleteBtn.style.display = 'none';
      updateSelectionQuickLabel();
    }
  } else {
    const ob = selected.ref;
    const isPoly = ob.type === 'polygon';
    if (selObstacleId) {
      selObstacleId.textContent = isPoly ? `${ob.id} (polygon, ${ob.points.length} pts)` : `${ob.id}`;
    }
    if (selObstacleRadiusRow) {
      selObstacleRadiusRow.style.display = isPoly ? 'none' : '';
    }
    if (selectionQuickBar) {
      selectionQuickBar.style.display = 'flex';
      if (selQuickSendBtn) selQuickSendBtn.style.display = 'none';
      if (selQuickProfileBtn) selQuickProfileBtn.style.display = 'none';
      if (selQuickDeleteBtn) selQuickDeleteBtn.style.display = '';
      updateSelectionQuickLabel();
    }
  }

  updateSelectionAltitudes();
  updateElevationProfile();
}

if (selQuickSendBtn) {
  selQuickSendBtn.addEventListener('click', () => {
    if (selected?.type === 'hive') emitWave(selected.ref, 'DATA');
  });
}
if (selQuickEditBtn) {
  selQuickEditBtn.addEventListener('click', () => {
    if (!selected) return;
    openDrawer();
    const targetEl = selected.type === 'hive'
      ? selHivePanel
      : (selected.type === 'relay' ? selRelayPanel : (selected.type === 'server' ? selServerPanel : selObstaclePanel));
    if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}
if (selQuickDeleteBtn) {
  selQuickDeleteBtn.addEventListener('click', () => deleteSelection());
}

// Per-node RF bindings
if (selHiveHeight) {
  selHiveHeight.addEventListener('input', () => {
    const v = Number(selHiveHeight.value);
    if (selected?.type === 'hive' && Number.isFinite(v)) {
      selected.ref.heightM = clamp(v, 0.2, 50);
      invalidateRf(!!selected.ref.canRelay);
      recomputeNetwork();
    }
  });
}
if (selHiveGain) {
  selHiveGain.addEventListener('input', () => {
    const v = Number(selHiveGain.value);
    if (selected?.type === 'hive' && Number.isFinite(v)) {
      selected.ref.antennaGainDbi = clamp(v, -5, 15);
      invalidateRf(!!selected.ref.canRelay);
      recomputeNetwork();
    }
  });
}
if (selHiveTxDbm) {
  selHiveTxDbm.addEventListener('input', () => {
    const v = Number(selHiveTxDbm.value);
    if (selected?.type === 'hive' && Number.isFinite(v)) {
      selected.ref.txPowerDbm = clamp(v, 0, 22);
      invalidateRf(!!selected.ref.canRelay);
      recomputeNetwork();
    }
  });
}
if (selHiveCanRelay) {
  selHiveCanRelay.addEventListener('change', () => {
    if (selected?.type === 'hive') {
      selected.ref.canRelay = selHiveCanRelay.checked;
      invalidateRf(true);
      recomputeNetwork();
    }
  });
}

if (selRelayHeight) {
  selRelayHeight.addEventListener('input', () => {
    const v = Number(selRelayHeight.value);
    if (selected?.type === 'relay' && Number.isFinite(v)) {
      selected.ref.heightM = clamp(v, 0.2, 50);
      invalidateRf(true);
      recomputeNetwork();
    }
  });
}
if (selRelayGain) {
  selRelayGain.addEventListener('input', () => {
    const v = Number(selRelayGain.value);
    if (selected?.type === 'relay' && Number.isFinite(v)) {
      selected.ref.antennaGainDbi = clamp(v, -5, 15);
      invalidateRf(true);
      recomputeNetwork();
    }
  });
}
if (selRelayTxDbm) {
  selRelayTxDbm.addEventListener('input', () => {
    const v = Number(selRelayTxDbm.value);
    if (selected?.type === 'relay' && Number.isFinite(v)) {
      selected.ref.txPowerDbm = clamp(v, 0, 22);
      invalidateRf(true);
      recomputeNetwork();
    }
  });
}

if (selServerHeight) {
  selServerHeight.addEventListener('input', () => {
    const v = Number(selServerHeight.value);
    if (Number.isFinite(v)) {
      server.heightM = clamp(v, 0.2, 50);
      invalidateRf(true);
      recomputeNetwork();
    }
  });
}
if (selServerGain) {
  selServerGain.addEventListener('input', () => {
    const v = Number(selServerGain.value);
    if (Number.isFinite(v)) {
      server.antennaGainDbi = clamp(v, -5, 15);
      invalidateRf(true);
      recomputeNetwork();
    }
  });
}
if (selServerTxDbm) {
  selServerTxDbm.addEventListener('input', () => {
    const v = Number(selServerTxDbm.value);
    if (Number.isFinite(v)) {
      server.txPowerDbm = clamp(v, 0, 22);
      invalidateRf(true);
      recomputeNetwork();
    }
  });
}

function syncPair(r, n, apply) {
  if (!r || !n) return;
  function fr() {
    const v = Number(r.value);
    if (!Number.isFinite(v)) return;
    n.value = v;
    apply(v);
  }
  function fn() {
    const v = Number(n.value);
    if (!Number.isFinite(v)) return;
    r.value = v;
    apply(v);
  }
  r.addEventListener('input', fr);
  n.addEventListener('input', fn);
}

function applyObstacleRadius(v, delta = false) {
  if (selected && selected.type === 'obstacle') {
    if (selected.ref.type === 'polygon') return;
    const base = isNum(selected.ref.radius) ? selected.ref.radius : 40;
    const nv = clamp(delta ? base + v : v, 5, 500);
    selected.ref.radius = nv;
    obsRadiusInput.value = obsRadiusNum.value = nv;
    if (selObsRadius && selObsRadiusNum) {
      selObsRadius.value = selObsRadiusNum.value = nv;
    }
    spatialIndex.updateBbox(selected.ref);
    invalidateRf(true);
    recomputeNetwork();
  } else {
    const cur = Number.isFinite(Number(obsRadiusInput.value)) ? Number(obsRadiusInput.value) : 40;
    const nv = clamp(delta ? cur + v : v, 5, 500);
    obsRadiusInput.value = obsRadiusNum.value = nv;
  }
}

function applyObstacleAbsorption(v, delta = false) {
  if (selected && selected.type === 'obstacle') {
    const cur = getObstacleAlpha(selected.ref);
    const raw = delta ? cur + v : v;
    const nv = clamp(raw, 0, 5);
    selected.ref.k = nv;
    selected.ref.absorption = nv;
    selected.ref.loss = clamp(nv * 0.1, 0, 0.95);
    obsLossInput.value = obsLossNum.value = nv;
    if (selObsAbsorption && selObsAbsorptionNum) {
      selObsAbsorption.value = selObsAbsorptionNum.value = nv;
    }
    invalidateRf(true);
    recomputeNetwork();
  } else {
    const cur = Number.isFinite(Number(obsLossInput.value)) ? Number(obsLossInput.value) : 0.18;
    const nv = clamp(delta ? cur + v : v, 0, 5);
    obsLossInput.value = obsLossNum.value = nv;
  }
}

function applyObstacleHeight(v) {
  const hv = clamp(Number.isFinite(Number(v)) ? Number(v) : 8, 0, 300);
  if (obsHeightInput) obsHeightInput.value = hv;
  if (selected && selected.type === 'obstacle') {
    selected.ref.heightM = hv;
    if (selObsHeight) selObsHeight.value = hv;
    invalidateRf(true);
    recomputeNetwork();
  }
}

function applyObstacleMaterial(material) {
  const mat = MATERIALS[material] ? material : 'default';
  const alpha = getMaterialAlpha(mat);
  const defH = getMaterialDefaultHeight(mat);
  obsLossInput.value = obsLossNum.value = alpha;
  if (obsMaterial) obsMaterial.value = mat;
  if (obsHeightInput && (!selected || selected.type !== 'obstacle')) {
    obsHeightInput.value = defH;
  }

  if (selected && selected.type === 'obstacle') {
    selected.ref.material = mat;
    selected.ref.k = alpha;
    selected.ref.absorption = alpha;
    selected.ref.loss = clamp(alpha * 0.1, 0, 0.95);
    selected.ref.heightM = defH;
    if (obsHeightInput) obsHeightInput.value = defH;
    if (selObsHeight) selObsHeight.value = defH;
    if (selObsMaterial) selObsMaterial.value = mat;
    if (selObsAbsorption && selObsAbsorptionNum) {
      selObsAbsorption.value = selObsAbsorptionNum.value = alpha;
    }
    invalidateRf(true);
    recomputeNetwork();
    updateSelectionQuickLabel();
  }
}

syncPair(obsRadiusInput, obsRadiusNum, v => applyObstacleRadius(v, false));
syncPair(selObsRadius, selObsRadiusNum, v => applyObstacleRadius(v, false));
syncPair(obsLossInput, obsLossNum, v => applyObstacleAbsorption(v, false));
syncPair(selObsAbsorption, selObsAbsorptionNum, v => applyObstacleAbsorption(v, false));
syncPair(txPower, txPowerNum, v => {
  if (selected?.type === 'hive') {
    selected.ref.txPower = clamp(v, 0.2, 2);
    stateDirty = true;
  }
});

if (obsHeightInput) {
  obsHeightInput.addEventListener('input', () => {
    const v = Number(obsHeightInput.value);
    if (Number.isFinite(v)) applyObstacleHeight(v);
  });
}
if (selObsHeight) {
  selObsHeight.addEventListener('input', () => {
    const v = Number(selObsHeight.value);
    if (Number.isFinite(v)) applyObstacleHeight(v);
  });
}
if (obsMaterial) {
  obsMaterial.addEventListener('change', () => applyObstacleMaterial(obsMaterial.value));
}
if (selObsMaterial) {
  selObsMaterial.addEventListener('change', () => applyObstacleMaterial(selObsMaterial.value));
}

// Initialize context absorption & height cleanly on boot
if (obsMaterial && obsLossInput && obsLossNum) {
  const defaultMaterial = obsMaterial.value || 'brick';
  const defaultAlpha = getMaterialAlpha(defaultMaterial);
  obsLossInput.value = obsLossNum.value = defaultAlpha;
  if (obsHeightInput) obsHeightInput.value = getMaterialDefaultHeight(defaultMaterial);
}
syncAllUiFromModel();
recomputeNetwork();
setSelected(null);

// Measure tool helpers
function findSnapPoint(m) {
  const snapDistH = 16 / camera.scale;
  const snapDistS = 18 / camera.scale;
  for (const h of hives) {
    if (Math.hypot(m.x - h.x, m.y - h.y) < snapDistH) return { x: h.x, y: h.y, label: h.id, ref: h };
  }
  for (const r of relays) {
    if (Math.hypot(m.x - r.x, m.y - r.y) < snapDistH) return { x: r.x, y: r.y, label: r.id, ref: r };
  }
  if (Math.hypot(m.x - server.x, m.y - server.y) < snapDistS) return { x: server.x, y: server.y, label: server.id, ref: server };
  return null;
}

function updateMeasureResult() {
  if (measurePts.length < 2) {
    measureResult.textContent = '';
    if (canvasMeasurePill) {
      canvasMeasurePill.textContent = '';
      canvasMeasurePill.style.display = 'none';
    }
    updateElevationProfile();
    return;
  }
  const [a, b] = measurePts;
  const d_px = Math.hypot(a.x - b.x, a.y - b.y);
  const d_m = d_px * metersPerPixel;
  const txt = `${d_px.toFixed(1)} px  —  ${d_m.toFixed(1)} m  @ ${metersPerPixel} m/px`;
  measureResult.textContent = txt;
  if (canvasMeasurePill) {
    canvasMeasurePill.textContent = txt;
    canvasMeasurePill.style.display = 'block';
  }
  updateElevationProfile(true);
}

// Delete & reset
function deleteSelection() {
  if (!selected || selected.type === 'server') return;
  if (selected.type === 'obstacle') {
    obstacles = obstacles.filter(o => o !== selected.ref);
    spatialIndex.remove(selected.ref);
    path2DCache.delete(selected.ref.id);
  } else if (selected.type === 'hive') {
    hives = hives.filter(h => h !== selected.ref);
  } else if (selected.type === 'relay') {
    relays = relays.filter(r => r !== selected.ref);
  }
  invalidateRf(true);
  recomputeNetwork();
  setSelected(null);
}
if (deleteBtn) deleteBtn.addEventListener('click', deleteSelection);

function resetStats() {
  for (const k in stats) stats[k] = 0;
  emittedAt.clear();
  statsDirty = true;
}
resetStatsBtn.addEventListener('click', resetStats);

function resetBoard() {
  hives = [];
  relays = [];
  obstacles = [];
  waves = [];
  pendingRelays = [];
  suggestedRelays = [];
  spatialIndex.clear();
  path2DCache.clear();
  serverSeen.clear();
  emittedAt.clear();
  seqCounter = 1;
  obsCounter = 1;
  hiveCounter = 1;
  relayCounter = 1;
  setPlaceMode(null);
  setMeasureMode(false);
  setSelected(null);
  logs.textContent = '';
  debugLogs.textContent = '';
  camera.scale = 1;
  camera.x = server.x - viewWidth / 2;
  camera.y = server.y - viewHeight / 2;
  resetStats();
  invalidateRf(true);
  recomputeNetwork();
  updateElevationProfile();
}
if (resetBtn) resetBtn.addEventListener('click', resetBoard);

// Export / Import / URL share
function bytesToBase64(bytes) {
  let bin = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function serializeTerrainCompact(terrain) {
  if (!terrain || !terrain.elevations) return null;
  const len = terrain.width * terrain.height;
  if (len <= 0 || len > 256 * 256) return null;
  const minE = Number.isFinite(terrain.minElev) ? terrain.minElev : 0;
  const maxE = Number.isFinite(terrain.maxElev) ? terrain.maxElev : minE;
  const span = Math.max(0.1, maxE - minE);
  const scale = span <= 6500 ? 10 : (65000 / span);
  const quant = new Uint16Array(len);
  const elev = terrain.elevations;
  for (let i = 0; i < len; i++) {
    quant[i] = clamp(Math.round((elev[i] - minE) * scale), 0, 65535);
  }
  return {
    width: terrain.width,
    height: terrain.height,
    minX: terrain.minX,
    minY: terrain.minY,
    maxX: terrain.maxX,
    maxY: terrain.maxY,
    boundsLL: terrain.boundsLL || null,
    minElev: minE,
    maxElev: maxE,
    scale,
    source: terrain.source || 'dem',
    preset: terrain.preset || null,
    dataB64: bytesToBase64(new Uint8Array(quant.buffer))
  };
}

function deserializeTerrainCompact(t) {
  if (!t || typeof t !== 'object') return null;
  const w = Math.floor(t.width);
  const h = Math.floor(t.height);
  if (!(w >= 2 && h >= 2 && w * h <= 384 * 384)) return null;
  const len = w * h;
  const elevations = new Float32Array(len);
  const minE = Number.isFinite(t.minElev) ? t.minElev : 0;
  const scale = Number.isFinite(t.scale) && t.scale > 0 ? t.scale : 10;

  if (typeof t.dataB64 === 'string' && t.dataB64.length > 0) {
    const bytes = base64ToBytes(t.dataB64);
    if (bytes.byteLength < len * 2) return null;
    const aligned = new Uint8Array(len * 2);
    aligned.set(bytes.subarray(0, len * 2));
    const quant = new Uint16Array(aligned.buffer);
    for (let i = 0; i < len; i++) {
      elevations[i] = minE + quant[i] / scale;
    }
  } else if (Array.isArray(t.elevations) && t.elevations.length >= len) {
    for (let i = 0; i < len; i++) {
      elevations[i] = Number.isFinite(Number(t.elevations[i])) ? Number(t.elevations[i]) : 0;
    }
  } else {
    return null;
  }

  let compMin = Infinity, compMax = -Infinity;
  for (let i = 0; i < len; i++) {
    if (elevations[i] < compMin) compMin = elevations[i];
    if (elevations[i] > compMax) compMax = elevations[i];
  }

  return {
    width: w,
    height: h,
    minX: Number.isFinite(t.minX) ? t.minX : -400,
    minY: Number.isFinite(t.minY) ? t.minY : -400,
    maxX: Number.isFinite(t.maxX) ? t.maxX : 400,
    maxY: Number.isFinite(t.maxY) ? t.maxY : 400,
    boundsLL: t.boundsLL || null,
    elevations,
    minElev: Number.isFinite(compMin) ? compMin : minE,
    maxElev: Number.isFinite(compMax) ? compMax : minE,
    source: t.source || 'dem',
    preset: t.preset || null
  };
}

function serializeState(opts = { includeTerrain: true }) {
  const includeTerrain = opts?.includeTerrain !== false;
  const state = {
    version: 9,
    meta: { exportedAt: new Date().toISOString(), note: "LoRaHiveSim export", appVersion: APP_VERSION },
    server: {
      x: server.x,
      y: server.y,
      id: server.id,
      txPowerDbm: server.txPowerDbm,
      heightM: server.heightM,
      antennaGainDbi: server.antennaGainDbi
    },
    settings: {
      waveSpeed, attenuation, baseRange, baseRxThresh, maxRetrans,
      sectors: SECTORS,
      lora: { ...lora },
      seqCounter,
      hiveCounter,
      relayCounter,
      metersPerPixel,
      fMHz,
      txDbmDefault,
      realistic,
      propagationModel,
      fadeMarginDb,
      showLinks,
      showCoverage,
      shadowFading,
      enforceDutyCycle,
      useCumulativeAttenuation,
      use3dObstacles,
      MAX_OBSTACLE_DB,
      CLUTTER_DB_PER_KM
    },
    geoRef: { ...geoRef },
    camera: { ...camera },
    relays: relays.map(r => ({
      id: r.id,
      x: r.x,
      y: r.y,
      txPower: r.txPower ?? 1,
      txPowerDbm: r.txPowerDbm ?? txDbmDefault,
      heightM: r.heightM ?? 5,
      antennaGainDbi: r.antennaGainDbi ?? 3,
      seenData: [...(r.seenData || [])],
      seenAck: [...(r.seenAck || [])]
    })),
    hives: hives.map(h => ({
      id: h.id,
      x: h.x,
      y: h.y,
      txPower: h.txPower ?? 1,
      txPowerDbm: h.txPowerDbm ?? txDbmDefault,
      heightM: h.heightM ?? 1.2,
      antennaGainDbi: h.antennaGainDbi ?? 0,
      canRelay: !!h.canRelay,
      seenData: [...(h.seenData || [])],
      seenAck: [...(h.seenAck || [])]
    })),
    obstacles: obstacles.map(o => {
      const k = getObstacleAlpha(o);
      const heightM = isNum(o.heightM) ? o.heightM : getMaterialDefaultHeight(o.material);
      if (o.type === 'polygon') {
        return {
          id: o.id,
          type: 'polygon',
          points: o.points.map(pt => ({ x: pt.x, y: pt.y })),
          material: o.material || 'default',
          heightM,
          k,
          absorption: k,
          loss: o.loss
        };
      }
      return {
        id: o.id,
        type: 'circle',
        x: o.x,
        y: o.y,
        radius: o.radius,
        material: o.material || 'default',
        heightM,
        k,
        absorption: k,
        loss: o.loss
      };
    }),
    serverSeen: [...serverSeen]
  };
  if (includeTerrain && currentTerrain) {
    const packed = serializeTerrainCompact(currentTerrain);
    if (packed) state.terrain = packed;
  }
  return state;
}

function downloadJSON(filename, obj) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
function updateExportArea() { exportArea.value = JSON.stringify(serializeState({ includeTerrain: true }), null, 2); }
exportBtn.addEventListener('click', () => {
  const d = serializeState({ includeTerrain: true });
  downloadJSON('lorahivesim.json', d);
  exportArea.value = JSON.stringify(d, null, 2);
});
exportToZoneBtn.addEventListener('click', updateExportArea);
copyExportBtn.addEventListener('click', async () => {
  if (!exportArea.value) updateExportArea();
  try { await navigator.clipboard.writeText(exportArea.value); }
  catch (e) { debug('Clipboard error: ' + e.message); }
});
importBtn.addEventListener('click', () => importFile.click());
importFile.addEventListener('change', async (e) => {
  const f = e.target.files && e.target.files[0];
  if (!f) return;
  try {
    const txt = await f.text();
    const obj = JSON.parse(txt);
    loadState(obj, { fit: true });
    updateExportArea();
  } catch (err) {
    debug('Import error: ' + err.message);
  } finally {
    importFile.value = '';
  }
});
importFromZoneBtn.addEventListener('click', () => {
  try {
    const txt = importArea.value.trim();
    if (!txt) throw new Error('Empty');
    const obj = JSON.parse(txt);
    loadState(obj, { fit: true });
    updateExportArea();
  } catch (err) {
    debug('Import error: ' + err.message);
  }
});
clearImportBtn.addEventListener('click', () => { importArea.value = ''; });

function loadState(obj, opts) {
  if (!obj || typeof obj !== 'object') throw new Error('Invalid object');
  const s = obj.settings || {};
  if (obj.server && isNum(obj.server.x) && isNum(obj.server.y)) { server.x = obj.server.x; server.y = obj.server.y; }
  if (obj.server && typeof obj.server.id === 'string' && obj.server.id.trim()) server.id = obj.server.id;
  if (isNum(obj.server?.txPowerDbm)) server.txPowerDbm = clamp(obj.server.txPowerDbm, 0, 30);
  if (isNum(obj.server?.heightM)) server.heightM = clamp(obj.server.heightM, 0.2, 50);
  if (isNum(obj.server?.antennaGainDbi)) server.antennaGainDbi = clamp(obj.server.antennaGainDbi, -5, 15);
  if (isNum(s.waveSpeed)) waveSpeed = clamp(s.waveSpeed, 0.5, 20);
  if (isNum(s.attenuation)) attenuation = clamp(s.attenuation, 0.0005, 0.05);
  if (isNum(s.baseRange)) baseRange = clamp(s.baseRange, 80, 4000);
  if (isNum(s.baseRxThresh)) baseRxThresh = clamp(s.baseRxThresh, 0.005, 0.3);
  if (isNum(s.maxRetrans)) maxRetrans = clamp(s.maxRetrans, 0, 10);
  if (s.lora) {
    if (isNum(+s.lora.sf)) lora.sf = clamp(Math.round(+s.lora.sf), 7, 12);
    if (isNum(+s.lora.bw)) lora.bw = (+s.lora.bw === 125 || +s.lora.bw === 250 || +s.lora.bw === 500) ? +s.lora.bw : 125;
    if (isNum(+s.lora.cr)) lora.cr = clamp(Math.round(+s.lora.cr), 5, 8);
  }
  if (isNum(s.seqCounter)) seqCounter = Math.max(1, Math.floor(s.seqCounter));
  if (obj.camera && isNum(obj.camera.x) && isNum(obj.camera.y) && isNum(obj.camera.scale)) {
    camera.x = obj.camera.x;
    camera.y = obj.camera.y;
    camera.scale = clamp(obj.camera.scale, minScale, getMaxScale());
  }
  if (isNum(s.metersPerPixel)) metersPerPixel = clamp(s.metersPerPixel, 0.001, 10000);
  if (isNum(s.fMHz)) fMHz = clamp(s.fMHz, 100, 10000);
  if (isNum(s.txDbmDefault)) txDbmDefault = clamp(s.txDbmDefault, 0, 30);
  if (typeof s.realistic === 'boolean') realistic = s.realistic;
  if (typeof s.propagationModel === 'string' && PROPAGATION_MODELS[s.propagationModel]) propagationModel = s.propagationModel;
  if (isNum(s.fadeMarginDb)) fadeMarginDb = clamp(s.fadeMarginDb, 0, 25);
  if (typeof s.showLinks === 'boolean') showLinks = s.showLinks;
  if (typeof s.showCoverage === 'boolean') showCoverage = s.showCoverage;
  if (typeof s.shadowFading === 'boolean') shadowFading = s.shadowFading;
  if (typeof s.enforceDutyCycle === 'boolean') enforceDutyCycle = s.enforceDutyCycle;
  if (typeof s.useCumulativeAttenuation === 'boolean') useCumulativeAttenuation = s.useCumulativeAttenuation;
  if (typeof s.use3dObstacles === 'boolean') use3dObstacles = s.use3dObstacles;
  if (isNum(s.MAX_OBSTACLE_DB)) MAX_OBSTACLE_DB = clamp(s.MAX_OBSTACLE_DB, 5, 80);
  if (isNum(s.CLUTTER_DB_PER_KM)) CLUTTER_DB_PER_KM = clamp(s.CLUTTER_DB_PER_KM, 0, 20);

  if (obj.geoRef && typeof obj.geoRef === 'object') {
    geoRef.enabled = !!obj.geoRef.enabled;
    if (isNum(obj.geoRef.originLat)) geoRef.originLat = clamp(obj.geoRef.originLat, -85, 85);
    if (isNum(obj.geoRef.originLon)) geoRef.originLon = clamp(obj.geoRef.originLon, -180, 180);
    if (isNum(obj.geoRef.radiusKm)) geoRef.radiusKm = clamp(obj.geoRef.radiusKm, 0.5, 50);
    geoRef.placeName = typeof obj.geoRef.placeName === 'string' ? obj.geoRef.placeName : '';
    geoRef.basemap = (typeof obj.geoRef.basemap === 'string' && BASEMAP_LAYERS[obj.geoRef.basemap]) ? obj.geoRef.basemap : 'none';
    if (isNum(obj.geoRef.basemapOpacity)) geoRef.basemapOpacity = clamp(obj.geoRef.basemapOpacity, 0.1, 1);
    if (typeof obj.geoRef.showHillshade === 'boolean') geoRef.showHillshade = obj.geoRef.showHillshade;
  }

  suggestedRelays = [];
  if (obj.terrain) {
    currentTerrain = deserializeTerrainCompact(obj.terrain);
    if (currentTerrain && renderHillshadeCanvas) {
      renderHillshadeCanvas(currentTerrain, hillshadeCanvas, metersPerPixel);
    }
  } else {
    currentTerrain = null;
    hillshadeCanvas.width = 0;
    hillshadeCanvas.height = 0;
  }

  syncAllUiFromModel();

  relays = (obj.relays || []).map((r, idx) => {
    const x = isNum(r.x) ? r.x : 0;
    const y = isNum(r.y) ? r.y : 0;
    const id = (typeof r.id === 'string' && r.id.trim()) ? r.id.trim() : `Relay ${idx + 1}`;
    const txPwr = isNum(r.txPower) ? clamp(r.txPower, 0.2, 2) : 1;
    const txPowerDbm = isNum(r.txPowerDbm) ? clamp(r.txPowerDbm, 0, 30) : txDbmDefault;
    const heightM = isNum(r.heightM) ? clamp(r.heightM, 0.2, 50) : 5;
    const antennaGainDbi = isNum(r.antennaGainDbi) ? clamp(r.antennaGainDbi, -5, 15) : 3;
    const seenData = new Set(Array.isArray(r.seenData) ? r.seenData.filter(v => typeof v === 'string') : []);
    const seenAck = new Set(Array.isArray(r.seenAck) ? r.seenAck.filter(v => typeof v === 'string') : []);
    return { x, y, id, role: 'relay', txPower: txPwr, txPowerDbm, heightM, antennaGainDbi, canRelay: true, seenData, seenAck, ackPulses: [], dutyBlockedUntil: 0 };
  });

  let maxRelayNum = 0;
  for (const r of relays) {
    const m = /^Relay\s+(\d+)$/i.exec(r.id);
    if (m) maxRelayNum = Math.max(maxRelayNum, parseInt(m[1], 10));
  }
  relayCounter = Math.max(
    isNum(s.relayCounter) ? Math.floor(s.relayCounter) : 1,
    maxRelayNum + 1,
    relays.length + 1
  );

  hives = (obj.hives || []).map((h, idx) => {
    const x = isNum(h.x) ? h.x : 0;
    const y = isNum(h.y) ? h.y : 0;
    const id = (typeof h.id === 'string' && h.id.trim()) ? h.id.trim() : `Hive ${idx + 1}`;
    const txPwr = isNum(h.txPower) ? clamp(h.txPower, 0.2, 2) : 1;
    const txPowerDbm = isNum(h.txPowerDbm) ? clamp(h.txPowerDbm, 0, 30) : txDbmDefault;
    const heightM = isNum(h.heightM) ? clamp(h.heightM, 0.2, 50) : 1.2;
    const antennaGainDbi = isNum(h.antennaGainDbi) ? clamp(h.antennaGainDbi, -5, 15) : 0;
    const canRelay = h.canRelay !== undefined ? !!h.canRelay : true;
    const seenData = new Set(Array.isArray(h.seenData) ? h.seenData.filter(v => typeof v === 'string') : []);
    const seenAck = new Set(Array.isArray(h.seenAck) ? h.seenAck.filter(v => typeof v === 'string') : []);
    return { x, y, id, role: 'hive', txPower: txPwr, txPowerDbm, heightM, antennaGainDbi, canRelay, seenData, seenAck, ackPulses: [], dutyBlockedUntil: 0 };
  });

  let maxHiveNum = 0;
  for (const h of hives) {
    const m = /^Hive\s+(\d+)$/i.exec(h.id);
    if (m) maxHiveNum = Math.max(maxHiveNum, parseInt(m[1], 10));
  }
  hiveCounter = Math.max(
    isNum(s.hiveCounter) ? Math.floor(s.hiveCounter) : 1,
    maxHiveNum + 1,
    hives.length + 1
  );

  obstacles = [];
  for (const o of (obj.obstacles || [])) {
    if (!o || typeof o !== 'object') continue;
    const id = Number.isInteger(o.id) ? o.id : null;
    const mat = (typeof o.material === 'string' && MATERIALS[o.material]) ? o.material : 'default';
    const k = isNum(o.k) ? clamp(o.k, 0, 5)
      : (isNum(o.absorption) ? clamp(o.absorption, 0, 5)
      : (isNum(o.loss) ? clamp(o.loss * 10, 0, 5) : getMaterialAlpha(mat)));
    const loss = isNum(o.loss) ? clamp(o.loss, 0, 0.95) : clamp(k * 0.1, 0, 0.95);
    const heightM = isNum(o.heightM) ? clamp(o.heightM, 0, 300) : getMaterialDefaultHeight(mat);

    if (o.type === 'polygon' && Array.isArray(o.points)) {
      const pts = cleanPolygonRing(o.points.filter(pt => pt && isNum(pt.x) && isNum(pt.y)));
      if (pts.length >= 3) {
        obstacles.push({
          id,
          type: 'polygon',
          points: pts,
          bounds: getPolygonBounds(pts),
          material: mat,
          heightM,
          k,
          absorption: k,
          loss
        });
      }
    } else {
      const x = isNum(o.x) ? o.x : 0;
      const y = isNum(o.y) ? o.y : 0;
      const radius = isNum(o.radius) ? clamp(o.radius, 5, 500) : 40;
      obstacles.push({
        id,
        type: 'circle',
        x,
        y,
        radius,
        material: mat,
        heightM,
        k,
        absorption: k,
        loss
      });
    }
  }

  const maxId = obstacles.reduce((m, o) => Math.max(m, Number.isInteger(o.id) ? o.id : 0), 0);
  obsCounter = maxId + 1;
  for (const o of obstacles) {
    if (!Number.isInteger(o.id)) o.id = obsCounter++;
  }

  spatialIndex.clear();
  path2DCache.clear();
  for (const o of obstacles) {
    spatialIndex.add(o);
  }

  serverSeen.clear();
  if (Array.isArray(obj.serverSeen)) {
    for (const k of obj.serverSeen) {
      if (typeof k === 'string') serverSeen.add(k);
    }
  }

  waves = [];
  pendingRelays = [];
  invalidateRf(true);
  recomputeNetwork();
  setSelected(null);
  updateSelectionAltitudes();
  updateElevationProfile();
  statsDirty = true;

  if (opts && opts.fit) {
    if (currentTerrain) {
      fitCameraToBounds(currentTerrain, 40);
    } else if (hives.length > 0 || relays.length > 0 || obstacles.length > 0) {
      fitCameraToBounds(getWorldBounds());
    } else {
      focusServer('fit', 600);
    }
  }
}

// URL share (UTF-8 TextEncoder/TextDecoder safe base64)
function utf8ToBase64(str) {
  return bytesToBase64(new TextEncoder().encode(str));
}

function base64ToUtf8(b64) {
  return new TextDecoder().decode(base64ToBytes(b64));
}

function encodeToUrl() {
  const b64 = utf8ToBase64(JSON.stringify(serializeState({ includeTerrain: false })));
  return `${location.origin}${location.pathname}#data=${b64}`;
}
async function copyShareUrl() {
  try {
    const url = encodeToUrl();
    history.replaceState(null, '', url);
    await navigator.clipboard.writeText(url);
  } catch (e) {
    debug('URL copy error: ' + e.message);
  }
}
function loadFromUrl() {
  try {
    const h = location.hash;
    if (!h || !h.startsWith('#data=')) return;
    const json = base64ToUtf8(h.slice(6));
    loadState(JSON.parse(json), { fit: true });
    updateExportArea();
  } catch (e) {
    debug('URL load error: ' + e.message);
  }
}
copyShareUrlBtn.addEventListener('click', copyShareUrl);
loadFromUrlBtn.addEventListener('click', loadFromUrl);
if (location.hash && location.hash.startsWith('#data=')) loadFromUrl();

// Accordions
accHeader.addEventListener('click', () => {
  const isOpen = accBody.classList.contains('open');
  accBody.classList.toggle('open', !isOpen);
  accHeader.classList.toggle('open', !isOpen);
});
geoHeader.addEventListener('click', () => {
  const isOpen = geoBody.classList.contains('open');
  geoBody.classList.toggle('open', !isOpen);
  geoHeader.classList.toggle('open', !isOpen);
});

// LoRa & Propagation bindings
if (propModelInput) {
  propModelInput.addEventListener('change', () => {
    propagationModel = PROPAGATION_MODELS[propModelInput.value] ? propModelInput.value : 'two_ray';
    invalidateRf(true);
    recomputeNetwork();
  });
}
sfInput.addEventListener('input', () => {
  const v = Number(sfInput.value);
  if (!Number.isFinite(v)) return;
  lora.sf = clamp(Math.round(v), 7, 12);
  invalidateRf(true);
  recomputeNetwork();
  statsDirty = true;
});
bwInput.addEventListener('change', () => {
  const v = +bwInput.value;
  lora.bw = (v === 125 || v === 250 || v === 500) ? v : 125;
  invalidateRf(true);
  recomputeNetwork();
  statsDirty = true;
});
crInput.addEventListener('change', () => {
  lora.cr = clamp(Math.round(+crInput.value), 5, 8);
  stateDirty = true;
  statsDirty = true;
});
mppInput.addEventListener('input', () => {
  const v = Number(mppInput.value);
  if (!Number.isFinite(v) || v <= 0) return;
  metersPerPixel = clamp(v, 0.001, 10000);
  if (geoMPP) geoMPP.value = metersPerPixel;
  if (currentTerrain) {
    if (currentTerrain.boundsLL) {
      const nw = llToXY(currentTerrain.boundsLL.north, currentTerrain.boundsLL.west, geoRef.originLat, geoRef.originLon, metersPerPixel);
      const se = llToXY(currentTerrain.boundsLL.south, currentTerrain.boundsLL.east, geoRef.originLat, geoRef.originLon, metersPerPixel);
      currentTerrain.minX = nw.x;
      currentTerrain.maxX = se.x;
      currentTerrain.minY = nw.y;
      currentTerrain.maxY = se.y;
    }
    if (renderHillshadeCanvas) {
      renderHillshadeCanvas(currentTerrain, hillshadeCanvas, metersPerPixel);
    }
  }
  if (measurePts.length === 2) updateMeasureResult();
  invalidateRf(true);
  recomputeNetwork();
});
realisticChk.addEventListener('change', () => {
  realistic = realisticChk.checked;
  invalidateRf(true);
});
freqInput.addEventListener('input', () => {
  const v = Number(freqInput.value);
  if (!Number.isFinite(v)) return;
  fMHz = clamp(v, 100, 10000);
  invalidateRf(true);
  recomputeNetwork();
});
txDbmInput.addEventListener('input', () => {
  const v = Number(txDbmInput.value);
  if (!Number.isFinite(v)) return;
  txDbmDefault = clamp(v, 0, 30);
  server.txPowerDbm = txDbmDefault;
  for (const h of hives) h.txPowerDbm = txDbmDefault;
  for (const r of relays) r.txPowerDbm = txDbmDefault;
  invalidateRf(true);
  recomputeNetwork();
});
if (fadeMarginInput) {
  fadeMarginInput.addEventListener('input', () => {
    const v = Number(fadeMarginInput.value);
    if (!Number.isFinite(v)) return;
    fadeMarginDb = clamp(v, 0, 25);
    invalidateRf(true);
    recomputeNetwork();
  });
}
if (showLinksChk) {
  showLinksChk.addEventListener('change', () => {
    showLinks = showLinksChk.checked;
    stateDirty = true;
  });
}
if (showCoverageChk) {
  showCoverageChk.addEventListener('change', () => {
    setCoverageEnabled(showCoverageChk.checked);
  });
}
if (shadowFadingChk) {
  shadowFadingChk.addEventListener('change', () => {
    shadowFading = shadowFadingChk.checked;
    stateDirty = true;
  });
}
if (dutyCycleChk) {
  dutyCycleChk.addEventListener('change', () => {
    enforceDutyCycle = dutyCycleChk.checked;
    stateDirty = true;
  });
}

// Geo import
loadGeoBtn.addEventListener('click', () => {
  try {
    const originLat = parseFloat(geoLat.value);
    const originLon = parseFloat(geoLon.value);
    const mpp = parseFloat(geoMPP.value);
    if (!Number.isFinite(originLat) || !Number.isFinite(originLon) || !Number.isFinite(mpp) || mpp <= 0) {
      throw new Error('Invalid origin coordinates or meters/pixel');
    }

    const optimize = geoOptimize?.checked ?? true;
    const tolerance = parseFloat(geoTolerance?.value || 1);
    const simplifyToleranceMeters = Number.isFinite(tolerance) ? Math.max(0, tolerance) : 1;

    metersPerPixel = clamp(mpp, 0.001, 10000);
    mppInput.value = metersPerPixel;
    if (measurePts.length === 2) updateMeasureResult();

    const text = geoJsonArea.value;
    const textSize = new Blob([text]).size;

    if (optimize && textSize > 50000) {
      importGeoJSONAsync(text, {
        originLat,
        originLon,
        metersPerPixel,
        simplifyToleranceMeters,
        minAreaM2: 4,
        batchSize: 1000
      });
    } else {
      importGeoJSONSync(text, originLat, originLon, metersPerPixel);
    }
  } catch (e) {
    debug('Geo import error: ' + e.message);
  }
});

function importGeoJSONAsync(text, options) {
  if (!geoWorker) {
    try {
      geoWorker = new Worker('geo-import-worker.js');
      geoWorker.onmessage = handleWorkerMessage;
      geoWorker.onerror = (error) => {
        debug('Worker error: ' + (error.message || 'Unknown worker error'));
        geoProgress.style.display = 'none';
        loadGeoBtn.disabled = false;
        if (pendingOsmImportMeta) {
          pendingOsmImportMeta = null;
          setMapStatus(error.message || 'OSM worker error', true);
        }
      };
    } catch (e) {
      debug('Worker creation failed, falling back to sync import: ' + e.message);
      importGeoJSONSync(text, options.originLat, options.originLon, options.metersPerPixel);
      if (pendingOsmImportMeta) {
        const meta = pendingOsmImportMeta;
        pendingOsmImportMeta = null;
        setMapStatus(formatOsmImportedMessage(obstacles.length, meta));
      }
      return;
    }
  }

  geoProgress.style.display = 'block';
  geoProgressText.textContent = 'Parsing GeoJSON...';
  loadGeoBtn.disabled = true;

  geoWorker.postMessage({
    type: 'parse',
    payload: { text, options }
  });
}

function handleWorkerMessage(e) {
  const { type, payload } = e.data || {};

  if (type === 'start') {
    if (payload && payload.hasPolygons) {
      obstacles = [];
      spatialIndex.clear();
      path2DCache.clear();
      waves = [];
      pendingRelays = [];
      setSelected(null);
      invalidateRf(true);
    }
    geoProgressText.textContent = `0 / ${payload?.total ?? 0} features processed`;
  } else if (type === 'batch') {
    addObstaclesBatch(payload);
  } else if (type === 'progress') {
    geoProgressText.textContent = `${payload.processed} / ${payload.total} features processed`;
  } else if (type === 'done') {
    geoProgress.style.display = 'none';
    loadGeoBtn.disabled = false;
    log(`GeoJSON import complete: ${payload.count} features processed from ${payload.features} total`);
    if (pendingOsmImportMeta) {
      const meta = pendingOsmImportMeta;
      pendingOsmImportMeta = null;
      setMapStatus(formatOsmImportedMessage(payload.count, meta));
    }
    invalidateRf(true);
    recomputeNetwork();
    if (hives.length > 0 || relays.length > 0 || obstacles.length > 0) {
      fitCameraToBounds(getWorldBounds());
    } else {
      focusServer('fit', 600);
    }
  } else if (type === 'error') {
    geoProgress.style.display = 'none';
    loadGeoBtn.disabled = false;
    if (pendingOsmImportMeta) {
      pendingOsmImportMeta = null;
      setMapStatus(payload || 'OSM worker error', true);
    }
    debug('Worker import error: ' + payload);
  }
}

function importGeoJSONSync(text, originLat, originLon, mpp) {
  const obj = JSON.parse(text);
  if (!obj || obj.type !== 'FeatureCollection' || !Array.isArray(obj.features)) {
    throw new Error('Must be a GeoJSON FeatureCollection');
  }

  const hasPolygons = obj.features.some(f => {
    const gt = f && f.geometry && f.geometry.type;
    return gt === 'Polygon' || gt === 'MultiPolygon';
  });
  if (hasPolygons) {
    obstacles = [];
    spatialIndex.clear();
    path2DCache.clear();
    waves = [];
    pendingRelays = [];
    setSelected(null);
  }

  let bminX = Infinity, bminY = Infinity, bmaxX = -Infinity, bmaxY = -Infinity;
  let importedCount = 0;

  for (const f of obj.features) {
    const g = (f && f.geometry) || {};
    const p = (f && f.properties) || {};

    if (g.type === 'Point' && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
      const lon = Number(g.coordinates[0]);
      const lat = Number(g.coordinates[1]);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const xy = llToXY(lat, lon, originLat, originLon, mpp);
      bminX = Math.min(bminX, xy.x); bminY = Math.min(bminY, xy.y);
      bmaxX = Math.max(bmaxX, xy.x); bmaxY = Math.max(bmaxY, xy.y);
      const nm = (p.name || '').toLowerCase();
      const role = (p.role || '').toLowerCase();
      if (nm === 'server') {
        server.x = xy.x;
        server.y = xy.y;
      } else if (role === 'relay' || nm.startsWith('relay')) {
        relays.push({
          x: xy.x, y: xy.y,
          id: nextRelayId(),
          role: 'relay',
          txPower: 1,
          txPowerDbm: txDbmDefault,
          heightM: 5,
          antennaGainDbi: 3,
          canRelay: true,
          seenData: new Set(),
          seenAck: new Set(),
          ackPulses: [],
          dutyBlockedUntil: 0
        });
      } else {
        hives.push({
          x: xy.x, y: xy.y,
          id: nextHiveId(),
          role: 'hive',
          txPower: 1,
          txPowerDbm: txDbmDefault,
          heightM: 1.2,
          antennaGainDbi: 0,
          canRelay: p.canRelay !== undefined ? !!p.canRelay : true,
          seenData: new Set(),
          seenAck: new Set(),
          ackPulses: [],
          dutyBlockedUntil: 0
        });
      }
      importedCount++;
    } else if ((g.type === 'Polygon' || g.type === 'MultiPolygon') && Array.isArray(g.coordinates)) {
      const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;

      for (const polygonCoords of polygons) {
        if (!Array.isArray(polygonCoords) || !Array.isArray(polygonCoords[0])) continue;
        const rawPoints = [];
        for (const coord of polygonCoords[0]) {
          if (!Array.isArray(coord) || coord.length < 2) continue;
          const lon = Number(coord[0]);
          const lat = Number(coord[1]);
          if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
          rawPoints.push(llToXY(lat, lon, originLat, originLon, mpp));
        }

        const points = cleanPolygonRing(rawPoints);
        if (points.length >= 3 && polygonAreaXY(points) > 0) {
          const bounds = getPolygonBounds(points);
          bminX = Math.min(bminX, bounds.minX); bminY = Math.min(bminY, bounds.minY);
          bmaxX = Math.max(bmaxX, bounds.maxX); bmaxY = Math.max(bmaxY, bounds.maxY);

          let material, k;
          if (typeof p.material === 'string' && p.material.trim()) {
            material = MATERIALS[p.material.trim()] ? p.material.trim() : 'default';
            k = getMaterialAlpha(material);
          } else {
            const mapped = mapGeoFeatureToMaterial(p);
            material = mapped.material;
            k = mapped.k;
          }

          const rawK = (p.k !== undefined && p.k !== null && p.k !== '') ? Number(p.k) : NaN;
          const rawAbs = (p.absorption !== undefined && p.absorption !== null && p.absorption !== '') ? Number(p.absorption) : NaN;
          const absorption = Number.isFinite(rawK)
            ? clamp(rawK, 0, 5)
            : (Number.isFinite(rawAbs) ? clamp(rawAbs, 0, 5) : k);

          const rawLoss = (p.loss !== undefined && p.loss !== null && p.loss !== '') ? Number(p.loss) : NaN;
          const loss = Number.isFinite(rawLoss) ? clamp(rawLoss, 0, 0.95) : clamp(absorption * 0.1, 0, 0.95);
          const heightM = isNum(p.heightM) ? clamp(p.heightM, 0, 300) : parseObstacleHeightM(p, material);

          const no = {
            id: obsCounter++,
            type: 'polygon',
            points,
            loss,
            absorption,
            heightM,
            bounds,
            material,
            k: absorption,
            locked: true
          };
          obstacles.push(no);
          spatialIndex.add(no);
          importedCount++;
        }
      }
    }
  }

  invalidateRf(true);
  recomputeNetwork();
  log(`GeoJSON import complete: ${importedCount} geometries imported.`);
  if (Number.isFinite(bminX) && Number.isFinite(bminY) && Number.isFinite(bmaxX) && Number.isFinite(bmaxY)) {
    fitCameraToBounds({ minX: bminX, minY: bminY, maxX: bmaxX, maxY: bmaxY });
  } else if (hives.length > 0 || relays.length > 0 || obstacles.length > 0) {
    fitCameraToBounds(getWorldBounds());
  } else {
    focusServer('fit', 600);
  }
}

// Measure UI
measureToggleBtn.addEventListener('click', () => {
  setMeasureMode(!measureMode);
});
measureClearBtn.addEventListener('click', () => {
  measurePts.length = 0;
  updateMeasureResult();
});

// Model Controls
if (cumulativeChk) {
  cumulativeChk.addEventListener('change', () => {
    useCumulativeAttenuation = cumulativeChk.checked;
    invalidateRf(true);
    recomputeNetwork();
    debug(`Cumulative attenuation model: ${useCumulativeAttenuation ? 'ON' : 'OFF'}`);
  });
}

if (maxAttenuationInput) {
  maxAttenuationInput.addEventListener('input', () => {
    const v = Number(maxAttenuationInput.value);
    if (!Number.isFinite(v)) return;
    MAX_OBSTACLE_DB = clamp(v, 5, 80);
    invalidateRf(true);
    recomputeNetwork();
    debug(`Max attenuation cap set to ${MAX_OBSTACLE_DB} dB`);
  });
}

if (clutterInput) {
  clutterInput.addEventListener('input', () => {
    const v = Number(clutterInput.value);
    if (!Number.isFinite(v)) return;
    CLUTTER_DB_PER_KM = clamp(v, 0, 20);
    invalidateRf(true);
    recomputeNetwork();
  });
}

if (debugAngleChk) {
  debugAngleChk.addEventListener('change', () => {
    DEBUG_ANGLE = debugAngleChk.checked;
    debug(`Debug RF & angles: ${DEBUG_ANGLE ? 'ON' : 'OFF'}`);
  });
}

// --- Map, Terrain Relief, Overpass OSM, Profile & Relay Advisor Controls ---
function setMapStatus(msg, isError = false) {
  if (!mapStatus) return;
  mapStatus.textContent = msg || '';
  mapStatus.style.color = isError ? '#dc2626' : '';
}

function updateMapAttribution() {
  if (!mapAttribution) return;
  const layer = BASEMAP_LAYERS[geoRef.basemap];
  if (geoRef.enabled && layer && layer.url && layer.attribution) {
    mapAttribution.textContent = layer.attribution;
    mapAttribution.style.display = 'block';
  } else {
    mapAttribution.textContent = '';
    mapAttribution.style.display = 'none';
  }
}

function syncGeoInputsFromRef() {
  if (mapLatInput) mapLatInput.value = Number(geoRef.originLat.toFixed(5));
  if (mapLonInput) mapLonInput.value = Number(geoRef.originLon.toFixed(5));
  if (geoLat) geoLat.value = Number(geoRef.originLat.toFixed(5));
  if (geoLon) geoLon.value = Number(geoRef.originLon.toFixed(5));
  if (mapRadiusSelect) mapRadiusSelect.value = String(geoRef.radiusKm || 5);
  if (basemapSelect) basemapSelect.value = BASEMAP_LAYERS[geoRef.basemap] ? geoRef.basemap : 'none';
  if (basemapOpacity) basemapOpacity.value = clamp(geoRef.basemapOpacity ?? 0.72, 0.1, 1);
  if (showHillshadeChk) showHillshadeChk.checked = geoRef.showHillshade !== false;
  if (use3dObstaclesChk) use3dObstaclesChk.checked = use3dObstacles;
  updateMapAttribution();
}

function applyNewTerrain(terrainObj, opts = {}) {
  currentTerrain = terrainObj;
  suggestedRelays = [];
  if (currentTerrain && renderHillshadeCanvas) {
    renderHillshadeCanvas(currentTerrain, hillshadeCanvas, metersPerPixel);
  }
  if (opts.fit && currentTerrain) {
    fitCameraToBounds(currentTerrain, 40);
  }
  invalidateRf(true);
  recomputeNetwork();
  updateSelectionAltitudes();
  updateElevationProfile();
  if (selected) setSelected(selected);
}

if (mapTerrainHeader && mapTerrainBody) {
  mapTerrainHeader.addEventListener('click', () => {
    const isOpen = mapTerrainBody.classList.contains('open');
    mapTerrainBody.classList.toggle('open', !isOpen);
    mapTerrainHeader.classList.toggle('open', !isOpen);
  });
}

let latLonManuallyEdited = false;

function applyParsedCoordsToInputs(coords, announce = false) {
  if (!coords) return false;
  geoRef.originLat = coords.lat;
  geoRef.originLon = coords.lon;
  if (mapLatInput) mapLatInput.value = coords.lat;
  if (mapLonInput) mapLonInput.value = coords.lon;
  if (geoLat) geoLat.value = coords.lat;
  if (geoLon) geoLon.value = coords.lon;
  stateDirty = true;
  if (announce) {
    setMapStatus(
      currentLang === 'fr'
        ? `GPS détecté : ${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`
        : `GPS parsed: ${coords.lat.toFixed(5)}, ${coords.lon.toFixed(5)}`
    );
  }
  return true;
}

function attachCoordPasteHandler(inputEl) {
  if (!inputEl || typeof parseLatLonString !== 'function') return;
  inputEl.addEventListener('paste', (e) => {
    const txt = (e.clipboardData || window.clipboardData)?.getData('text') || '';
    const coords = parseLatLonString(txt);
    if (coords) {
      e.preventDefault();
      latLonManuallyEdited = false;
      applyParsedCoordsToInputs(coords, true);
    }
  });
}

if (mapLatInput) {
  mapLatInput.addEventListener('input', () => {
    const coords = typeof parseLatLonString === 'function' ? parseLatLonString(mapLatInput.value) : null;
    if (coords) {
      applyParsedCoordsToInputs(coords, true);
      return;
    }
    const v = Number(mapLatInput.value);
    if (Number.isFinite(v) && v >= -85 && v <= 85) {
      latLonManuallyEdited = true;
      geoRef.originLat = v;
      if (geoLat) geoLat.value = v;
      stateDirty = true;
    }
  });
  attachCoordPasteHandler(mapLatInput);
}
if (mapLonInput) {
  mapLonInput.addEventListener('input', () => {
    const coords = typeof parseLatLonString === 'function' ? parseLatLonString(mapLonInput.value) : null;
    if (coords) {
      applyParsedCoordsToInputs(coords, true);
      return;
    }
    const v = Number(mapLonInput.value);
    if (Number.isFinite(v) && v >= -180 && v <= 180) {
      latLonManuallyEdited = true;
      geoRef.originLon = v;
      if (geoLon) geoLon.value = v;
      stateDirty = true;
    }
  });
  attachCoordPasteHandler(mapLonInput);
}
if (mapSearchInput && typeof parseLatLonString === 'function') {
  mapSearchInput.addEventListener('input', () => {
    const coords = parseLatLonString(mapSearchInput.value);
    if (coords) {
      latLonManuallyEdited = false;
      applyParsedCoordsToInputs(coords, true);
    }
  });
}
if (mapRadiusSelect) {
  mapRadiusSelect.addEventListener('change', () => {
    const r = Number(mapRadiusSelect.value);
    if (Number.isFinite(r) && r > 0) {
      geoRef.radiusKm = r;
      stateDirty = true;
      setMapStatus(currentLang === 'fr'
        ? `Rayon ${r} km sélectionné : cliquez « Charger relief » pour appliquer (zone ${2 * r}×${2 * r} km).`
        : `${r} km radius selected: click “Load Relief” to apply (${2 * r}×${2 * r} km area).`);
    }
  });
}
if (basemapSelect) {
  basemapSelect.addEventListener('change', () => {
    geoRef.basemap = BASEMAP_LAYERS[basemapSelect.value] ? basemapSelect.value : 'none';
    if (geoRef.basemap !== 'none') geoRef.enabled = true;
    updateMapAttribution();
    stateDirty = true;
  });
}
if (basemapOpacity) {
  basemapOpacity.addEventListener('input', () => {
    const v = Number(basemapOpacity.value);
    if (Number.isFinite(v)) {
      geoRef.basemapOpacity = clamp(v, 0.1, 1);
      stateDirty = true;
    }
  });
}
if (showHillshadeChk) {
  showHillshadeChk.addEventListener('change', () => {
    geoRef.showHillshade = showHillshadeChk.checked;
    stateDirty = true;
  });
}
if (use3dObstaclesChk) {
  use3dObstaclesChk.addEventListener('change', () => {
    use3dObstacles = use3dObstaclesChk.checked;
    invalidateRf(true);
    recomputeNetwork();
  });
}

function formatDemSourceName(src) {
  if (src === 'mapterhorn') return 'Mapterhorn';
  if (src === 'open-meteo') return 'Open-Meteo';
  if (src === 'terrarium') return 'Terrarium';
  return src || 'DEM';
}

async function loadRealTerrainForCurrentLocation() {
  if (!loadTerrariumTerrain) {
    setMapStatus('MapData module unavailable.', true);
    return;
  }
  if (!latLonManuallyEdited && mapSearchInput && typeof parseLatLonString === 'function') {
    const searchCoords = parseLatLonString(mapSearchInput.value);
    if (searchCoords) {
      applyParsedCoordsToInputs(searchCoords, false);
    }
  }
  const lat = Number(mapLatInput?.value ?? geoRef.originLat);
  const lon = Number(mapLonInput?.value ?? geoRef.originLon);
  const radiusKm = Number(mapRadiusSelect?.value ?? geoRef.radiusKm) || 5;
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 85 || Math.abs(lon) > 180) {
    setMapStatus(currentLang === 'fr' ? 'Coordonnées GPS invalides.' : 'Invalid GPS coordinates.', true);
    return;
  }

  const mppAuto = clamp(Math.round((radiusKm * 1000) / 500), 2, 50);
  // A previous measurement is expressed in old pixels/scale: drop it.
  measurePts.length = 0;
  if (measureResult) measureResult.textContent = '';
  metersPerPixel = mppAuto;
  mppInput.value = metersPerPixel;
  if (geoMPP) geoMPP.value = metersPerPixel;

  const wasGeoEnabled = geoRef.enabled;
  geoRef.enabled = true;
  if (!wasGeoEnabled && geoRef.basemap === 'none') {
    geoRef.basemap = 'opentopomap';
    if (basemapSelect) basemapSelect.value = 'opentopomap';
  }
  geoRef.originLat = lat;
  geoRef.originLon = lon;
  geoRef.radiusKm = radiusKm;
  geoRef.showHillshade = true;
  if (showHillshadeChk) showHillshadeChk.checked = true;
  if (geoLat) geoLat.value = lat;
  if (geoLon) geoLon.value = lon;
  server.x = 0;
  server.y = 0;
  updateMapAttribution();

  if (loadRealTerrainBtn) loadRealTerrainBtn.disabled = true;
  setMapStatus(currentLang === 'fr' ? 'Téléchargement des tuiles d’altitude…' : 'Downloading DEM elevation tiles…');

  try {
    const terrain = await loadTerrariumTerrain(lat, lon, radiusKm, metersPerPixel, (done, total) => {
      setMapStatus(`${currentLang === 'fr' ? 'Altitude' : 'Elevation'}: ${done}/${total}`);
    });
    applyNewTerrain(terrain, { fit: true });
    const srcLabel = formatDemSourceName(terrain.source);
    const msg = currentLang === 'fr'
      ? `Relief chargé (${srcLabel} · ${terrain.minElev.toFixed(0)}–${terrain.maxElev.toFixed(0)} m, ±${radiusKm} km @ ${metersPerPixel} m/px)`
      : `Relief loaded (${srcLabel} · ${terrain.minElev.toFixed(0)}–${terrain.maxElev.toFixed(0)} m, ±${radiusKm} km @ ${metersPerPixel} m/px)`;
    setMapStatus(msg);
    log(msg);
  } catch (err) {
    const msg = err && err.message ? err.message : 'Terrain load failed';
    setMapStatus(msg, true);
    debug('Terrain load error: ' + msg);
  } finally {
    if (loadRealTerrainBtn) loadRealTerrainBtn.disabled = false;
  }
}

async function handlePlaceSearch() {
  if (!searchPlace || !mapSearchInput) return;
  const q = mapSearchInput.value.trim();
  if (!q) return;
  if (mapSearchBtn) mapSearchBtn.disabled = true;
  setMapStatus(currentLang === 'fr' ? 'Recherche du lieu…' : 'Searching location…');
  if (mapSearchResults) {
    mapSearchResults.innerHTML = '';
    mapSearchResults.style.display = 'none';
  }
  try {
    const results = await searchPlace(q, 8000);
    if (!results || results.length === 0) {
      setMapStatus(currentLang === 'fr' ? 'Aucun lieu trouvé.' : 'No location found.', true);
      return;
    }
    const selectLocation = (item) => {
      geoRef.enabled = true;
      geoRef.originLat = item.lat;
      geoRef.originLon = item.lon;
      geoRef.placeName = item.label;
      if (geoRef.basemap === 'none') geoRef.basemap = 'opentopomap';
      syncGeoInputsFromRef();
      if (mapSearchResults) mapSearchResults.style.display = 'none';
      loadRealTerrainForCurrentLocation();
    };
    if (results.length === 1) {
      selectLocation(results[0]);
    } else if (mapSearchResults) {
      mapSearchResults.style.display = 'flex';
      for (const item of results) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'search-result-btn';
        btn.textContent = item.label;
        btn.addEventListener('click', () => selectLocation(item));
        mapSearchResults.appendChild(btn);
      }
      setMapStatus(currentLang === 'fr' ? 'Choisissez un résultat ci-dessus.' : 'Pick a search result above.');
    }
  } catch (err) {
    setMapStatus(err.message || 'Search failed', true);
    debug('Geocoding error: ' + (err.message || err));
  } finally {
    if (mapSearchBtn) mapSearchBtn.disabled = false;
  }
}

if (mapSearchBtn) mapSearchBtn.addEventListener('click', handlePlaceSearch);
if (mapSearchInput) {
  mapSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handlePlaceSearch();
    }
  });
}
if (loadRealTerrainBtn) loadRealTerrainBtn.addEventListener('click', loadRealTerrainForCurrentLocation);

let pendingOsmImportMeta = null;
function formatOsmImportedMessage(count, meta) {
  const isFr = currentLang === 'fr';
  if (meta && meta.buildingsSkippedDueToSize) {
    return isFr
      ? `${count} obstacles OSM importés (forêts/zones ±${meta.radiusKm} km ; bâtiments ignorés car zone trop dense).`
      : `${count} OSM obstacles imported (forests/zones ±${meta.radiusKm} km; buildings skipped due to area size).`;
  }
  if (meta && meta.buildingsCappedRadiusKm) {
    return isFr
      ? `${count} obstacles OSM importés (forêts/zones ±${meta.radiusKm} km, bâtiments ±${meta.buildingsCappedRadiusKm} km).`
      : `${count} OSM obstacles imported (forests/zones ±${meta.radiusKm} km, buildings ±${meta.buildingsCappedRadiusKm} km).`;
  }
  return isFr ? `${count} obstacles OSM importés.` : `${count} OSM obstacles imported.`;
}

if (loadOsmObstaclesBtn) {
  loadOsmObstaclesBtn.addEventListener('click', async () => {
    if (!fetchOverpassObstacles) return;
    const lat = Number(mapLatInput?.value ?? geoRef.originLat);
    const lon = Number(mapLonInput?.value ?? geoRef.originLon);
    const radiusKm = Number(mapRadiusSelect?.value ?? geoRef.radiusKm) || 5;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      setMapStatus('Invalid GPS coordinates.', true);
      return;
    }
    loadOsmObstaclesBtn.disabled = true;
    pendingOsmImportMeta = null;
    if (radiusKm >= 10) {
      setMapStatus(currentLang === 'fr'
        ? `Import des forêts/bâtiments OSM (±${radiusKm} km, peut prendre 15–30 s)…`
        : `Fetching OSM forests & buildings (±${radiusKm} km, may take 15–30 s)…`);
    } else {
      setMapStatus(currentLang === 'fr' ? 'Import des forêts/bâtiments OSM…' : 'Fetching OSM forests & buildings…');
    }
    try {
      geoRef.enabled = true;
      geoRef.originLat = lat;
      geoRef.originLon = lon;
      geoRef.radiusKm = radiusKm;
      if (geoLat) geoLat.value = lat;
      if (geoLon) geoLon.value = lon;
      if (geoMPP) geoMPP.value = metersPerPixel;
      updateMapAttribution();

      const includeBuildings = osmIncludeBuildingsChk ? osmIncludeBuildingsChk.checked : true;
      const res = await fetchOverpassObstacles(lat, lon, radiusKm, { includeBuildings });
      if (res.featureCount === 0) {
        setMapStatus(currentLang === 'fr' ? 'Aucun obstacle OSM trouvé dans cette zone.' : 'No OSM obstacles found in this area.');
        return;
      }
      const meta = {
        radiusKm,
        buildingsCappedRadiusKm: res.buildingsCappedRadiusKm || null,
        buildingsSkippedDueToSize: !!res.buildingsSkippedDueToSize
      };
      setMapStatus(currentLang === 'fr' ? `Import de ${res.featureCount} obstacles OSM…` : `Importing ${res.featureCount} OSM obstacles…`);
      if (res.geojsonText.length > 50000) {
        const simplifyTol = Math.max(2, Math.min(12, Math.round(metersPerPixel * 0.3)));
        pendingOsmImportMeta = meta;
        importGeoJSONAsync(res.geojsonText, {
          originLat: lat,
          originLon: lon,
          metersPerPixel,
          simplifyToleranceMeters: simplifyTol,
          minAreaM2: 20,
          batchSize: 800
        });
      } else {
        importGeoJSONSync(res.geojsonText, lat, lon, metersPerPixel);
        setMapStatus(formatOsmImportedMessage(res.featureCount, meta));
      }
      log(`Overpass OSM loaded ${res.featureCount} polygon features.`);
    } catch (err) {
      pendingOsmImportMeta = null;
      setMapStatus(err.message || 'OSM import failed', true);
      debug('Overpass error: ' + (err.message || err));
    } finally {
      loadOsmObstaclesBtn.disabled = false;
    }
  });
}

if (importDemBtn && importDemFile) {
  importDemBtn.addEventListener('click', () => importDemFile.click());
  importDemFile.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || !parseEsriAsciiGrid) return;
    try {
      const txt = await file.text();
      const lat = Number(mapLatInput?.value ?? geoRef.originLat) || 45.8326;
      const lon = Number(mapLonInput?.value ?? geoRef.originLon) || 6.8652;
      const terrain = parseEsriAsciiGrid(txt, lat, lon, metersPerPixel);
      server.x = 0;
      server.y = 0;
      geoRef.showHillshade = true;
      if (showHillshadeChk) showHillshadeChk.checked = true;
      applyNewTerrain(terrain, { fit: true });
      const msg = `${file.name}: ${terrain.minElev.toFixed(0)}–${terrain.maxElev.toFixed(0)} m (${terrain.width}×${terrain.height})`;
      setMapStatus(msg);
      log('ASCII DEM imported: ' + msg);
    } catch (err) {
      setMapStatus(err.message || 'ASC parse error', true);
      debug('ASC import error: ' + (err.message || err));
    } finally {
      importDemFile.value = '';
    }
  });
}

function setObstaclesVisible(v) {
  showObstacles = !!v;
  if (showObstaclesChk) showObstaclesChk.checked = showObstacles;
  if (obstacleToggleBtn) obstacleToggleBtn.classList.toggle('active', showObstacles);
  // Hidden obstacles stay in the simulation (they still attenuate the network); only drawing is skipped.
  if (!showObstacles && selected && selected.type === 'obstacle') setSelected(null);
  stateDirty = true;
}
if (showObstaclesChk) showObstaclesChk.addEventListener('change', () => setObstaclesVisible(showObstaclesChk.checked));
if (obstacleToggleBtn) obstacleToggleBtn.addEventListener('click', () => setObstaclesVisible(!showObstacles));

if (clearObstaclesBtn) {
  clearObstaclesBtn.addEventListener('click', () => {
    const n = obstacles.length;
    obstacles = [];
    spatialIndex.clear();
    path2DCache.clear();
    setSelected(null);
    invalidateRf(true);
    recomputeNetwork();
    stateDirty = true;
    setMapStatus(currentLang === 'fr' ? `${n} obstacles effacés.` : `${n} obstacles cleared.`);
  });
}

if (clearTerrainBtn) {
  clearTerrainBtn.addEventListener('click', () => {
    currentTerrain = null;
    suggestedRelays = [];
    hillshadeCanvas.width = 0;
    hillshadeCanvas.height = 0;
    invalidateRf(true);
    recomputeNetwork();
    updateSelectionAltitudes();
    updateElevationProfile();
    if (selected) setSelected(selected);
    setMapStatus(currentLang === 'fr' ? 'Relief effacé (Terre lisse).' : 'Relief cleared (smooth Earth).');
  });
}

if (profileCloseBtn) {
  profileCloseBtn.addEventListener('click', () => {
    profileDismissed = true;
    if (elevationProfilePanel) elevationProfilePanel.style.display = 'none';
  });
}

if (selQuickProfileBtn) {
  selQuickProfileBtn.addEventListener('click', () => {
    profileDismissed = false;
    updateElevationProfile(true);
  });
}
