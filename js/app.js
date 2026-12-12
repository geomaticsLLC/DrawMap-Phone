// app.js - DrawMap in the browser: draws the Shape file layers named in DrawMap_LinesAndPoints.cfg
// (LAYER1 on top), each with its own symbol, with the same tools as the desktop DrawMap.
//
// The map is a simple equirectangular view: longitude is scaled by cos(middle latitude) so one
// degree east and one degree north have about the same length on screen.  Zoom 1 shows the whole
// search box; each Zoom In doubles the scale.  The view center (centerLon, centerLat) is drawn at
// the center of the map.  All map drawing is in device pixels (CSS pixels x devicePixelRatio).
// The map image is drawn by a Web Worker (worker.js), OVERSCAN of the map size larger on every
// side, so dragging shows real map at the edges; the old image is shown moved/scaled meanwhile.

import { parseConfig, CONFIG_FILE_NAME, cssColor } from './config.js?v=31';
import { pickFolder, folderFromFileList, storedFolder, canPickFolder, readText, findShapeFile, sampleFolder } from './sources.js?v=31';
import { geodeticDistance, geodeticAzimuth, quadrantBearing } from './geo.js?v=31';
import { polygonAreaSqMeters, areaText, parseLatLon, MAX_LAT, MIN_WEST, MAX_WEST } from './areatools.js?v=31';

const MARGIN_MM = 6;
const MAX_ZOOM = 2 ** 20;
const MIN_ZOOM = 2 ** -10;
const PAN_FRACTION = 0.25;          // Each pan click moves the view by this part of the map size.
const HIGHLIGHT_MS = 2000;
const OVERSCAN = 0.5;
const SCALEBAR_MAX_MM = 40;
const NORTH_ARROW_MM = 14;
const FEET_PER_MILE = 5280;
const MEASURE_PROMPT = 'Measure Distance: tap the points one after another.  Done finishes a measurement; End stops measuring.';
const AREA_PROMPT = 'Measure Area: tap the corners.  Done finishes the area; End stops measuring.';
const MEASURE_DONE_PROMPT = 'Measure Distance: tap to start a new measurement, or End to stop.';
const AREA_DONE_PROMPT = 'Measure Area: tap to start a new area, or End to stop.';
const ZOOM_PROMPT_1 = 'Drag a box over the area to show.  Tap Window again to stop.';
const ZOOM_PROMPT_2 = 'Drag to the opposite corner and let go.';
const DRAG_PROMPT = 'Drag the map with one finger.';
const ID_PROMPT = 'Tap near a symbol to see its record (tap ID again to stop)';
const DOUBLE_TAP_MS = 350;          // Two taps this close in time (and DOUBLE_TAP_MM in place) zoom in.
const DOUBLE_TAP_MM = 8;
const HELP_TEXT =
  'Move the map: drag it with one finger.\n' +
  'Zoom: pinch with two fingers, double-tap to zoom in, or use + and −.\n' +
  'Full: shows the whole map again.\n' +
  'Window: drag a box over the area to zoom to it.\n' +
  'Drag: turns the other tools off, so a finger on the map only moves it; tap Drag again to stop.\n' +
  '◀ Prev and Next ▶: go back to the last map view, and forward again.\n' +
  'Show my location (in Tools, or the round button at the lower right): centers the map on where you are, with a blue dot; the pale circle shows how accurate it is.  ' +
  'The browser asks once whether this page may use your location.  Tap it again to update.\n' +
  'Follow my location (in Tools): keeps the map centered on you as you move, at the scale on the screen.  Dragging the map (or going to another place) pauses it; ' +
  'tap the round button to follow again.  Zooming does not pause it.  Choose it again to stop.  ' +
  'The screen stays on if the phone allows it; following stops while the phone is locked or another app is in front.\n' +
  'Tools ▾ opens a list:\n' +
  '  Find Street, Find Intersection: type a name (or two names separated by & for where they meet), then pick one of the matches.\n' +
  '  Find Route: tap the start point, then the end point; the fastest route is drawn and its streets are listed in miles.  ' +
  'Each further tap adds a leg, listed after a line with the running total.  ' +
  'Done finishes the route (the next tap starts a new one); End stops Find Route; ✕ removes the route.  ' +
  'The road network (about 31 MB) is downloaded the first time.\n' +
  '  Go to Lat Lon: type a latitude and longitude (or paste ones copied in Google Maps); Go to centers the map there with a yellow dot.\n' +
  '  Copy Lat Lon: then tap a spot on the map; its latitude and longitude are copied (to paste into Go to Lat Lon or Google Maps).  ' +
  'It stays on for the next tap; choose it again to stop.\n' +
  '  Measure Distance: tap the points one after another; the distances are listed in feet and miles.  ' +
  'A + crosshair marks the middle of the map: drag the map to put it on the next spot, and the green box shows the distance and bearing to it.  ' +
  'Done finishes a measurement (the next tap starts a new one); End stops measuring.\n' +
  '  Measure Area: tap the corners of an area; it is shaded and its perimeter and area are shown in feet, square feet, acres and square miles.  ' +
  'The green box shows them with the crosshair as the next corner.  Done finishes the area; End stops measuring.\n' +
  '  Launch Google Map: opens Google Maps at the center of the map, at about the same scale.\n' +
  '  Manage Bookmarks: New… saves the map view on the screen under a name; tap a name to go back to it.  ' +
  'Bookmarks are kept in this browser on this phone.\n' +
  '  Manage Markups: your own points and lines with a text, drawn in magenta.  New… asks Point or Line and the text; ' +
  'then tap the spot (a line: tap its points, then Done).  Tap a markup in the list to go to it at the scale it was made at; ' +
  'Delete removes the one picked.  Markups are kept in this browser on this phone.\n' +
  '  ID: then tap near a road or a point to see its record.  Close keeps ID on for the next tap; Cancel (or choosing ID again) stops it.\n' +
  '  How to use DrawMap Phone: this help.\n' +
  'Choosing a tool turns the other tools off; zooming, moving the map, Prev and Next do not.';

const $ = (id) => document.getElementById(id);
const canvas = $('map');
const ctx = canvas.getContext('2d');
const ui = {
  full: $('btnFull'), zoomIn: $('btnZoomIn'), zoomOut: $('btnZoomOut'), zoomWindow: $('btnZoomWindow'), drag: $('btnDrag'),
  prev: $('btnPrev'), next: $('btnNext'),
  id: $('btnId'), measure: $('btnMeasure'), zoomLabel: $('zoomLabel'),
  bookmarks: $('btnBookmarks'), bmMenu: $('bmMenu'), markups: $('btnMarkups'),
  tools: $('btnTools'), toolsMenu: $('toolsMenu'), findItems: $('findItems'), measureDone: $('measureDone'), measureEnd: $('measureEnd'),
  measureLive: $('measureLive'),
  route: $('btnRoute'), routeBox: $('routeBox'), routeText: $('routeText'), routeClear: $('routeClear'),
  area: $('btnArea'), latLon: $('btnLatLon'), copyLatLon: $('btnCopyLatLon'), google: $('btnGoogle'),
  pans: [...document.querySelectorAll('[data-pan]')],
  prompt: $('prompt'), measureBox: $('measureBox'), start: $('startPanel'),
  status: $('statusText'), progress: $('progress'), coords: $('coordText'),
};

// ---- Worker requests ----
const worker = new Worker(new URL('./worker.js?v=31', import.meta.url), { type: 'module' });
const pending = new Map();
let nextId = 1;
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'progress') { ui.progress.value = m.percent; return; }
  if (m.type === 'loaded') { settle('load', m, true); return; }
  if (m.type === 'loadError') { settle('load', m, false); return; }
  const p = pending.get(m.id);
  if (!p) return;
  pending.delete(m.id);
  if (m.type.endsWith('Error')) p.reject(new Error(m.message));
  else p.resolve(m);
};
worker.onerror = (e) => console.error('Worker error', e.message);
function settle(key, m, ok) {
  const p = pending.get(key);
  if (!p) return;
  pending.delete(key);
  if (ok) p.resolve(m); else p.reject(new Error(m.message));
}
function request(type, payload, key) {
  const id = key || nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    worker.postMessage({ ...payload, type, id });
  });
}

// ---- State ----
let cfg = null;             // Parsed configuration (with the files found for each layer).
let data = null;            // {searchBox, layers: [{isLine, featureCount, ...}], elapsedMs} once loaded.
let background = [255, 255, 255];
let zoomFactor = 1;
let centerLon = 0, centerLat = 0;
// <Prev / Next>: every view shown (zoom, window, wheel, pan, drag, Full Extent, Find) is kept;
// <Prev steps back through them and Next> forward again.  A new view after <Prev drops the
// views ahead of it, as a browser's Back/Forward do.
const MAX_VIEWS = 100;
let viewHistory = [], viewIndex = -1, navigating = false;
let cosLat = 1, mapScale = 0, offsetX = 0, offsetY = 0;     // screenX = offsetX + (lon - box.minX) * cosLat * mapScale
let dpr = 1, W = 0, H = 0;                                // Device pixel ratio and map size (device pixels).

let mapImage = null, mapImageView = null;                 // ImageBitmap and the view it was drawn for.
let renderBusy = false, renderingView = null, failedView = null;

let idMode = false, idBusy = false;
let measureMode = false, measurePoints = [], measureTotalFeet = 0;
let measureMouse = null;              // Distance, Area: mouse position for the rubber-band line (a mouse only), or null.
let measureArea = false;              // True: measureMode is the Area tool (it shares Distance's mode).
let measureFinished = false;          // Done was tapped: the measurement stays shown; the next tap starts a new one.
const MEASURE_LINE_COLOR = 'rgb(0,100,0)';         // Dark green.
const MEASURE_BAND_COLOR = 'rgb(144,238,144)';     // Pale green.
const AREA_FILL_COLOR = 'rgba(144,238,144,0.32)';  // Pale green, see-through.
let myLocation = null;                // Show my location: {lat, lon, accuracy (m)} of the blue dot, or null.
let goTo = null;                      // Lat, Lon: {lat, lon} of the pale yellow dot, or null.
let lastLatText = '', lastLonText = '';
let copyMode = false;                 // Copy Lat Lon: the next tap on the map copies its latitude and longitude.
const COPY_PROMPT = 'Copy Lat Lon: tap a spot on the map to copy its latitude and longitude.  Choose Copy Lat Lon again to stop.';
let dragMode = false;
let lookups = [];                                         // Find items: [{layerIndex, label, fields, search, built, lastText}].
// Route tool: the road network is loaded by its own worker (routeworker.js) the first time Route
// is chosen (it is a large download for a phone).
let routeMode = false, routeReady = false, routeBusy = false;
let routeLoading = null;              // Promise while the road network is being loaded.
let routeStart = null;                // Snapped start point {lat, lon} while waiting for the end point.
let routeLegs = [];                   // The legs of the route shown (see route() in routeworker.js; all found), in order.
let routeExtending = false;           // The next tap adds a leg to routeLegs.
let routeLoadId = 0;                  // Stops an older folder's network from being used.
let found = null;                                         // Features found with the lookup box (highlighted).
let labelsVersion = 0;                                    // Raised when a layer's label texts arrive.
let loadStatus = '';                                      // Status bar text after loading.
let zoomWindowMode = false, zoomCornerSet = false, zoomCorner = null, zoomMouse = { x: 0, y: 0 };
let bookmarkKey = '';
let markupKey = '';                  // localStorage key of the open data folder's markups (see Manage Markups).                 // localStorage key of the open data folder's bookmarks (see Bookmarks).
// Layers on and off: a check box in front of each legend row.  A click on the row turns its layer
// off (not drawn, not found by ID) or on again.  The choice is kept in this browser, like the
// bookmarks, for each data folder (by Shape file name), so it lasts from one visit to the next.
let layersKey = '';                   // localStorage key of the open data folder's layer settings.
// Last view: the map area on the screen is kept in this browser for each data folder (saved a
// moment after each change, and when the page is closed or hidden) and shown again at the next
// visit, if it overlaps the map frame.  Full Extent shows the whole frame.
let lastViewKey = '';
let lastViewSaved = '', lastViewTimer = 0;
let layerVisible = [];                // One per layer, LAYER1 first.
let legendRows = [];                  // Legend rows on the canvas {x, y, w, h}, LAYER1 first (for clicks).
let legendClick = -1;                 // Legend row the finger (or mouse) went down on, or -1.
let highlight = null, highlightTimer = 0;
let dragging = false, dragStart = { x: 0, y: 0 }, dragOffset = { x: 0, y: 0 }, dragMoved = false, lastDragMoved = false;
let wheelDelta = 0;
const touches = new Map();          // Fingers (pointers) on the map: pointerId -> position.
let pinch = null;                   // Two fingers down: {d0, z0, ll0} (start distance, zoom, Lat/Lon under the midpoint).
let pinchEnded = false;             // Ignore the last finger after a pinch until all fingers are up.
let lastTap = null;                 // {t, x, y} of the last tap, for double-tap.
let dragSlop = 3;                   // Device pixels a pointer may move before a tap becomes a drag.

// ======================================================================================
// Opening a folder and loading the layers
async function openFolder(folder) {
  let entries;
  try {
    entries = await folder.entries();
  } catch (err) {
    showMessage('DrawMap', 'The folder cannot be read: ' + err.message);
    return;
  }
  // The configuration file: any .cfg file, or a .txt file whose name starts with "DrawMap" (some
  // browsers do not show .cfg files to web pages).  DrawMap_LinesAndPoints.cfg/.txt come first.
  const cfgs = entries.filter((e) => e.kind === 'file' && (/\.cfg$/i.test(e.name) || /^drawmap.*\.txt$/i.test(e.name)))
    .map((e) => e.name);
  const stem = CONFIG_FILE_NAME.replace(/\.cfg$/i, '').toLowerCase();
  let name = cfgs.find((n) => n.toLowerCase() === stem + '.cfg') || cfgs.find((n) => n.toLowerCase() === stem + '.txt');
  if (!name && cfgs.length === 1) name = cfgs[0];
  if (!name && cfgs.length > 1) name = await chooseConfig(cfgs);
  if (!name) {
    if (cfgs.length === 0) {
      // Say what the browser listed (counts and file types only), to tell a browser that hides
      // files apart from a wrong folder.
      const files = entries.filter((e) => e.kind === 'file');
      const types = new Map();
      for (const f of files) {
        const dot = f.name.lastIndexOf('.');
        const ext = dot > 0 ? f.name.substring(dot).toLowerCase() : '(none)';
        types.set(ext, (types.get(ext) || 0) + 1);
      }
      const typeList = [...types].sort((a, b) => a[0].localeCompare(b[0])).map(([e, n]) => `${e} ${n}`).join(', ');
      showMessage('DrawMap - configuration',
        `${CONFIG_FILE_NAME} was not found in the folder "${folder.name}".\n\n` +
        'Put the configuration file in the folder that holds the Shape files (or in a folder above them) and open that folder.  ' +
        'If it is there, rename it DrawMap_LinesAndPoints.txt: some browsers do not show .cfg files to web pages.\n\n' +
        `The browser listed ${files.length} files and ${entries.length - files.length} folders there` +
        (typeList ? ` (file types: ${typeList})` : '') + `; read with: ${folder.mode || 'unknown'}; ` +
        `browser: ${browserName()}.`);
    }
    return;
  }

  setStatus(`Reading ${name}...`);
  const c = parseConfig(await readText(await folder.file(name)));
  const cache = new Map();
  for (const lc of c.layers) {
    const fileName = lc.shapePath.split(/[\\/]/).pop();
    lc.displayName = `${lc.name} (${fileName})`;
    if (!/\.shp$/i.test(lc.shapePath)) continue;
    const found = await findShapeFile(folder, lc.shapePath, cache);
    if (!found) {
      c.errors.push(`${lc.name} file not found: ${lc.shapePath} (looked for ${fileName} in the folder "${folder.name}" and its subfolders).`);
    } else {
      lc.files = found;
    }
  }
  // Route tool: the road network file is found by name, like the layers.  Missing is not an
  // error: Route then says how to make it.
  if (c.routing) {
    const g = await findShapeFile(folder, c.routing.graphName, cache);
    c.routing.desc = g ? g.shp : null;
  }
  if (c.errors.length > 0) {
    setStatus('Configuration problems - see message.');
    showMessage('DrawMap - configuration', `Problems in ${folder.name}/${name}:\n` + c.errors.map((s) => '  - ' + s).join('\n'));
    return;
  }
  document.title = 'DrawMap Phone';
  bookmarkKey = 'drawmap.bookmarks:' + folder.name;   // Each data folder keeps its own bookmarks.
  markupKey = 'drawmap.markups:' + folder.name;
  markupCache = null;
  layersKey = 'drawmap.layers:' + folder.name;
  lastViewKey = 'drawmap.lastview:' + folder.name;
  await loadLayers(c);
}

async function loadLayers(c) {
  resetMap();
  cfg = c;
  background = c.background;
  ui.start.hidden = true;
  setStatus('Loading...');
  ui.progress.value = 0;
  ui.progress.hidden = false;
  invalidate();
  let res;
  try {
    res = await request('load', {
      searchBox: c.useWholeFiles ? null : c.searchBox,
      layers: c.layers.map((lc) => ({
        name: lc.name, displayName: lc.displayName, files: lc.files,
        symbolType: lc.symbolType, symbolTypeGiven: lc.symbolTypeGiven, fill: lc.fill,
        colorField: lc.colorField, colorRanges: lc.colorRanges, colorByValue: lc.colorByValue,
      })),
    }, 'load');
  } catch (err) {
    ui.progress.hidden = true;
    setStatus('Error - see message.');
    showMessage('DrawMap', err.message);
    return;
  }
  ui.progress.hidden = true;
  // data.searchBox (used for the view from here on) is the map frame: the extent plus 10%.
  const box = res.searchBox;
  data = { ...res, extent: res.searchBox, searchBox: res.frameBox };
  const counts = data.layers.map((l, k) =>
    `${cfg.layers[k].name}: ${l.featureCount.toLocaleString()} ${l.isLine ? 'lines' : 'points'}`).join(';  ');
  loadStatus = `${counts}   Lat ${box.minY.toFixed(6)} to ${box.maxY.toFixed(6)}, Lon ${box.minX.toFixed(6)} to ${box.maxX.toFixed(6)}  ` +
    `(${(data.elapsedMs / 1000).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s)` +
    (cfg.useWholeFiles ? '  - whole Shape files' : '');
  setStatus(loadStatus);
  loadLayerVisibility();
  setupLookup();
  setupRouting(c);
  showFullExtent();
  restoreLastView();
  loadLabels();
}

function resetMap() {
  stopFollow();
  setIdMode(false);
  setMeasureMode(false);
  setZoomWindowMode(false);
  setDragMode(false);
  setRouteMode(false);
  clearRoute();
  goTo = null;                         // Lat, Lon dot.
  routeReady = false;
  routeLoading = null;
  routeLoadId++;
  ui.route.hidden = true;
  closeToolsMenu();
  closeBookmarkMenu();
  data = null;
  highlight = null;
  found = null;
  lookups = [];
  ui.findItems.replaceChildren();
  if (mapImage) mapImage.close();
  mapImage = null;
  mapImageView = null;
  failedView = null;
  viewHistory = [];
  viewIndex = -1;
  setZoom(1);
}

function browserName() {
  const ua = navigator.userAgent;
  const m = ua.match(/Edg\/[\d.]+/) || ua.match(/Firefox\/[\d.]+/) || ua.match(/Chrome\/[\d.]+/) || ua.match(/Version\/[\d.]+.*Safari/);
  return m ? m[0].replace('Edg/', 'Edge/') : 'unknown';
}

function chooseConfig(names) {
  const dlg = $('cfgDlg'), sel = $('cfgSelect');
  sel.innerHTML = '';
  for (const n of names) sel.add(new Option(n, n));
  sel.selectedIndex = 0;
  return new Promise((resolve) => {
    dlg.onclose = () => resolve(dlg.returnValue === 'ok' ? sel.value : null);
    sel.ondblclick = () => dlg.close('ok');
    dlg.returnValue = '';
    dlg.showModal();
  });
}

// ======================================================================================
// View
function showFullExtent() {
  if (!data) return;
  const box = data.searchBox;
  centerLon = (box.minX + box.maxX) / 2;
  centerLat = (box.minY + box.maxY) / 2;
  setZoom(1);
}

function pan(dx, dy) {
  if (!data || mapScale <= 0) return;
  centerLon += dx * PAN_FRACTION * W / (cosLat * mapScale);
  centerLat += dy * PAN_FRACTION * H / mapScale;
  recordView();
  invalidate();
}

/** Add the current view to the <Prev/Next> list (unless it is the view already there). */
function recordView() {
  if (!data || navigating) return;
  const cur = viewHistory[viewIndex];
  if (cur && cur.zoom === zoomFactor && cur.lon === centerLon && cur.lat === centerLat) return;
  viewHistory.splice(viewIndex + 1);
  viewHistory.push({ zoom: zoomFactor, lon: centerLon, lat: centerLat });
  if (viewHistory.length > MAX_VIEWS) viewHistory.shift();
  viewIndex = viewHistory.length - 1;
  updateHistoryButtons();
}

function updateHistoryButtons() {
  ui.prev.disabled = !(data && viewIndex > 0);
  ui.next.disabled = !(data && viewIndex < viewHistory.length - 1);
}

/** <Prev (step -1) or Next> (step +1). */
function stepView(step) {
  const i = viewIndex + step;
  if (!data || i < 0 || i >= viewHistory.length) return;
  viewIndex = i;
  const v = viewHistory[i];
  centerLon = v.lon;
  centerLat = v.lat;
  navigating = true;
  setZoom(v.zoom);
  navigating = false;
}

function setZoom(z) {
  zoomFactor = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  const loaded = !!data;
  ui.zoomIn.disabled = !(loaded && zoomFactor < MAX_ZOOM);
  ui.zoomOut.disabled = !(loaded && zoomFactor > MIN_ZOOM);
  for (const b of [ui.full, ui.zoomWindow, ui.drag, ui.id, ui.measure, ui.area, ui.latLon, ui.copyLatLon, ui.bookmarks, ui.markups, ui.google, ui.route, ...ui.pans]) b.disabled = !loaded;
  $('btnLocate').hidden = !loaded;
  $('btnLocateMenu').disabled = !loaded;
  $('btnFollow').disabled = !loaded;
  for (const b of ui.findItems.children) b.disabled = !loaded;
  recordView();
  updateHistoryButtons();
  ui.zoomLabel.textContent = loaded ? zoomText() : '';
  invalidate();
}

function zoomText() {
  return zoomFactor >= 1
    ? `Zoom: ${Math.round(zoomFactor).toLocaleString()}x`
    : `Zoom: 1/${Math.round(1 / zoomFactor).toLocaleString()}x`;
}

function marginPx() { return MARGIN_MM * 96 * dpr / 25.4; }

function computeTransform(width, height) {
  const box = data.searchBox;
  cosLat = Math.cos((box.minY + box.maxY) / 2 * Math.PI / 180);
  if (cosLat < 0.01) cosLat = 0.01;
  const m = marginPx();
  const w = Math.max(1, width - 2 * m), h = Math.max(1, height - 2 * m);
  mapScale = Math.min(w / ((box.maxX - box.minX) * cosLat), h / (box.maxY - box.minY)) * zoomFactor;
  offsetX = width / 2 - (centerLon - box.minX) * cosLat * mapScale;
  offsetY = height / 2 - (box.maxY - centerLat) * mapScale;
}

/** The current transform as a view, extended by margin pixels on every side and moved by shift. */
function currentView(margin, shift) {
  const box = data.searchBox;
  const kx = cosLat * mapScale;
  return {
    kx, ky: mapScale,
    ox: offsetX - box.minX * kx + margin + shift.x,
    oy: offsetY + box.maxY * mapScale + margin + shift.y,
    width: W + 2 * margin, height: H + 2 * margin, dpr, vis: layerVisible.map((v) => (v ? 1 : 0)).join(''), labels: labelsVersion,
  };
}

function sameView(a, b) {
  return a && b && a.ox === b.ox && a.oy === b.oy && a.kx === b.kx && a.ky === b.ky &&
    a.width === b.width && a.height === b.height && a.dpr === b.dpr && a.vis === b.vis && a.labels === b.labels;
}

function targetView() {
  computeTransform(W, H);
  return currentView(Math.round(Math.max(W, H) * OVERSCAN), { x: 0, y: 0 });
}

function toScreen(lon, lat) {
  const box = data.searchBox;
  return { x: offsetX + (lon - box.minX) * cosLat * mapScale, y: offsetY + (box.maxY - lat) * mapScale };
}

function screenToLatLon(p) {
  const box = data.searchBox;
  return { lon: box.minX + (p.x - offsetX) / (cosLat * mapScale), lat: box.maxY - (p.y - offsetY) / mapScale };
}

/** Symbol size (or line width for LINE layers) in device pixels. */
function dotPixels(k) {
  const lc = cfg.layers[k];
  const isLine = data ? data.layers[k].isLine : lc.symbolType === 'LINE';
  return Math.max(isLine ? 1 : 2, lc.symbolSizeMm * 96 * dpr / 25.4);
}

function symbolsForWorker() {
  return cfg.layers.map((lc, k) => ({ sizePx: dotPixels(k), color: lc.color, fill: lc.fill, fillOpacity: lc.fillOpacity, hidden: !isLayerVisible(k),
    label: lc.labelFields.length ? { scale: lc.labelScale, dpi: 96 * dpr } : null }));
}

/** Labels (LAYERn_LABEL_FIELDS): the worker reads each layer's texts once; the map is then redrawn. */
async function loadLabels() {
  const loadedData = data;
  for (let k = 0; k < cfg.layers.length; k++) {
    const lc = cfg.layers[k];
    if (!lc.labelFields.length || !data.layers[k].isLine) continue;
    try {
      await request('labelBuild', { layerIndex: k, fields: lc.labelFields });
    } catch (err) {
      if (data === loadedData) showMessage('Labels', err.message);
      continue;
    }
    if (data !== loadedData) return;               // Another folder was opened meanwhile.
    labelsVersion++;
    invalidate();
  }
}

// ======================================================================================
// Painting
let paintQueued = false;
function invalidate() {
  if (!paintQueued) {
    paintQueued = true;
    requestAnimationFrame(paint);
  }
}

function fitCanvas() {
  const r = canvas.getBoundingClientRect();
  dpr = window.devicePixelRatio || 1;
  const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
  if (w !== canvas.width || h !== canvas.height) {
    canvas.width = w;
    canvas.height = h;
  }
  W = w;
  H = h;
}

function paint() {
  paintQueued = false;
  fitCanvas();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = cssColor(background);
  ctx.fillRect(0, 0, W, H);
  if (!data || W < 2 || H < 2) return;
  checkFollowMoved();          // Follow my location pauses when the map is moved.

  // Start a new background drawing if the view has changed (not while dragging: the overscan
  // margin is shown meanwhile, and the map is redrawn when the button is released).
  const target = targetView();
  if (!dragging && !pinch && (!mapImage || !sameView(mapImageView, target)) && !(renderBusy && sameView(renderingView, target)) &&
      !sameView(failedView, target)) {
    startRender(target);
  }
  if (mapImage) drawMapImage();
  if (found) drawFound();
  if (highlight) drawHighlight();
  drawMeasureLine();          // Distance and Area.
  drawMarkups();              // Manage Markups.
  drawGoToDot();              // Lat, Lon.
  drawMyLocation();           // Show my location.
  drawRoute();
  drawZoomWindow();
  if (!dragging) scheduleSaveLastView();
  const R = furnitureRect();
  const legendRight = drawLegend(R);
  drawScaleBar(scaleBarRect(R), legendRight);
  drawNorthArrow(R);
}

/**
 * Where the legend, scale bar and north arrow go: the map frame on the screen (moved with the map
 * while dragging), cut to the canvas so they stay visible when the frame is larger than the
 * window.  The whole canvas if the frame is off the screen.
 */
function furnitureRect() {
  const box = data.searchBox;
  const a = toScreen(box.minX, box.maxY), b = toScreen(box.maxX, box.minY);
  const r = {
    left: Math.max(0, a.x + dragOffset.x), top: Math.max(0, a.y + dragOffset.y),
    right: Math.min(W, b.x + dragOffset.x), bottom: Math.min(H, b.y + dragOffset.y),
  };
  return r.right > r.left && r.bottom > r.top ? r : { left: 0, top: 0, right: W, bottom: H };
}

/** R made narrower so the scale bar stays left of the zoom box when they are at the same height. */
function scaleBarRect(R) {
  const el = ui.zoomLabel;
  if (!el.textContent || !el.offsetWidth) return R;
  const left = el.offsetLeft * dpr, top = el.offsetTop * dpr;
  if (R.bottom <= top - 4 * dpr || R.right <= left) return R;
  return { ...R, right: Math.max(R.left + 1, left - 4 * dpr) };
}

function startRender(v) {
  if (renderBusy) return;
  renderBusy = true;
  renderingView = v;
  request('render', { view: v, symbols: symbolsForWorker(), background }).then((res) => {
    renderBusy = false;
    if (!data) { res.bitmap.close(); return; }
    if (mapImage) mapImage.close();
    mapImage = res.bitmap;
    mapImageView = v;
    invalidate();
  }, (err) => {
    renderBusy = false;
    failedView = v;
    ui.coords.textContent = 'Drawing error: ' + err.message;
  });
}

/** mapImage where it belongs in the current view (moved by the drag; scaled as a preview). */
function drawMapImage() {
  const img = mapImageView;
  const cur = currentView(0, dragOffset);
  const sx = cur.kx / img.kx, sy = cur.ky / img.ky;
  const dx = cur.ox - img.ox * sx, dy = cur.oy - img.oy * sy;
  if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) {
    ctx.drawImage(mapImage, Math.round(dx), Math.round(dy));
  } else {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(mapImage, dx, dy, img.width * sx, img.height * sy);
    ctx.imageSmoothingEnabled = true;
  }
}

function drawSymbol(c, shape, x, y, size) {
  const h = size / 2;
  c.beginPath();
  switch (shape) {
    case 'SQUARE': c.fillRect(x - h, y - h, size, size); return;
    case 'TRIANGLE': c.moveTo(x, y - h); c.lineTo(x + h, y + h); c.lineTo(x - h, y + h); c.closePath(); c.fill(); return;
    case 'DIAMOND': c.moveTo(x, y - h); c.lineTo(x + h, y); c.lineTo(x, y + h); c.lineTo(x - h, y); c.closePath(); c.fill(); return;
    case 'CROSS':
      c.lineWidth = Math.max(2, size / 5);
      c.moveTo(x - h, y); c.lineTo(x + h, y); c.moveTo(x, y - h); c.lineTo(x, y + h); c.stroke(); return;
    case 'STAR':                           // Five points, one straight up; the inner corners are at 0.4 of the radius.
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? h * 0.4 : h, a = (i * 36 - 90) * Math.PI / 180;
        c.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
      }
      c.closePath(); c.fill(); return;
    default: c.ellipse(x, y, h, h, 0, 0, 2 * Math.PI); c.fill();
  }
}

/** The selected feature in yellow: a point symbol with a dark ring, or the whole line, wider. */
function drawHighlight() {
  const size = dotPixels(highlight.layerIndex);
  if (highlight.parts) {
    const v = currentView(0, dragOffset);
    const w = Math.max(4, size + 3);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [color, width] of [['rgb(105,105,105)', w + 2], ['rgb(255,255,0)', w]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const part of highlight.parts) {
        for (let i = 0; i < part.length; i += 2) {
          const x = v.ox + part[i] * v.kx, y = v.oy - part[i + 1] * v.ky;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  } else {
    const s = toScreen(highlight.lon, highlight.lat);
    s.x += dragOffset.x;
    s.y += dragOffset.y;
    ctx.fillStyle = 'rgb(255,255,0)';
    ctx.strokeStyle = 'rgb(255,255,0)';
    drawSymbol(ctx, data.layers[highlight.layerIndex].symbolType, s.x, s.y, size);
    const ring = size * 0.75 + 2;
    ctx.strokeStyle = 'rgb(105,105,105)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, ring, ring, 0, 0, 2 * Math.PI);
    ctx.stroke();
  }
}

/** Features found with the lookup box, in yellow (lines wider, with a dark edge). */
function drawFound() {
  const size = dotPixels(found.layerIndex);
  const v = currentView(0, dragOffset);
  if (found.isLine) {
    const w = Math.max(4, size + 3);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    for (const [color, width] of [['rgb(105,105,105)', w + 2], ['rgb(255,255,0)', w]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      for (const f of found.features) {
        for (const part of f.parts) {
          for (let i = 0; i < part.length; i += 2) {
            const x = v.ox + part[i] * v.kx, y = v.oy - part[i + 1] * v.ky;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
          }
        }
      }
      ctx.stroke();
    }
    ctx.lineCap = 'butt';
  } else {
    for (const f of found.features) {
      const x = v.ox + f.lon * v.kx, y = v.oy - f.lat * v.ky;
      ctx.fillStyle = 'rgb(255,255,0)';
      ctx.strokeStyle = 'rgb(255,255,0)';
      drawSymbol(ctx, data.layers[found.layerIndex].symbolType, x, y, size);
      const ring = size * 0.75 + 2;
      ctx.strokeStyle = 'rgb(105,105,105)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(x, y, ring, ring, 0, 0, 2 * Math.PI);
      ctx.stroke();
    }
  }
}

// ---- Find (LAYERn_LOOKUP_FIELDS) ----
/** "Find Street" for the label "Street" (a label that starts with Find is kept). */
function findItemText(label) {
  return /^find\b/i.test(label) ? label : 'Find ' + label;
}

/**
 * After loading: one "Find <LOOKUP_LABEL>" item at the top of the Tools list per layer with
 * LOOKUP_FIELDS, in LOOKUP_ORDER.  It asks for the name, then lists the matches (indexes are built
 * on first use).
 */
function setupLookup() {
  found = null;
  ui.findItems.replaceChildren();
  lookups = cfg.layers
    .map((lc, layerIndex) => ({ lc, layerIndex }))
    .filter((x) => x.lc.lookupFields.length > 0)
    .sort((a, b) => a.lc.lookupOrder - b.lc.lookupOrder || a.layerIndex - b.layerIndex)
    .map(({ lc, layerIndex }) => ({
      layerIndex, label: lc.lookupLabel, fields: lc.lookupFields, search: lc.lookupSearch, sort: lc.lookupSort, built: null, lastText: '',
    }));
  for (const lk of lookups) {
    const btn = Object.assign(document.createElement('button'), {
      className: 'menuItem', type: 'button', textContent: findItemText(lk.label) + '…', disabled: !data,
    });
    btn.setAttribute('role', 'menuitem');
    btn.onclick = () => { closeToolsMenu(); askLookup(lk); };
    ui.findItems.append(btn);
  }
}

/** Find Street, Find Intersection ...: ask for the name, then find it. */
function askLookup(lk) {
  if (!data) return;
  const dlg = $('findDlg'), input = $('findText');
  $('findTitle').textContent = findItemText(lk.label);
  $('findHelp').textContent = lk.search.length > 1
    ? `Type one name, or two names separated by & to find where they meet (for example MAIN ST & ELM).\nSearches ${lk.search.join(' and ')}.`
    : `Type a name, or part of one.\nSearches ${lk.search[0]}.`;
  input.value = lk.lastText;
  input.onkeydown = (e) => e.stopPropagation();       // Typing here is not a map shortcut.
  $('findCancel').onclick = () => dlg.close('cancel');  // Not a submit button, so Enter finds.
  dlg.onclose = () => {
    const text = input.value.trim();
    if (dlg.returnValue !== 'ok' || !text) return;
    lk.lastText = text;
    runLookup(lk, text);
  };
  dlg.returnValue = '';
  dlg.showModal();
  input.select();
}

function ensureLookup(lk) {
  if (!lk.built) {
    const lc = cfg.layers[lk.layerIndex];
    setStatus(`Building the ${lk.label} lookup index (reading ${lc.displayName}'s .DBF file)...`);
    ui.progress.value = 0;
    ui.progress.hidden = false;
    lk.built = request('lookupBuild', { layerIndex: lk.layerIndex, fields: lk.fields, searchFields: lk.search, sortFields: lk.sort }).finally(() => {
      ui.progress.hidden = true;
      setStatus(loadStatus);
    });
    lk.built.catch(() => { lk.built = null; });         // Try again on the next Find.
  }
  return lk.built;
}

async function runLookup(lk, text) {
  if (!data || !text) return;
  let res;
  try {
    await ensureLookup(lk);
    res = await request('lookupFind', { layerIndex: lk.layerIndex, text });
  } catch (err) {
    showMessage('Find', err.message);
    return;
  }
  if (res.rows.length === 0) {
    showMessage('Find', `No ${res.searchFields.join(' or ')} contains "${text}".`);
  } else if (res.rows.length === 1) {
    await zoomToEntry(lk, res.rows[0].index);
  } else {
    const index = await chooseEntry(lk, res, text);
    if (index !== null) await zoomToEntry(lk, index);
  }
}

/** The pick list: one row per different combination of the lookup fields.  Resolves to the entry or null. */
function chooseEntry(lk, res, text) {
  const dlg = $('lookupDlg'), table = $('lookupTable');
  const isLine = data.layers[lk.layerIndex].isLine;
  $('lookupTitle').textContent = `${lk.label}: ${res.total.toLocaleString()} matches for "${text}"`;
  const head = table.tHead.rows[0];
  head.innerHTML = '';
  for (const f of res.fields) head.insertCell().outerHTML = `<th>${f.replace(/[<>&]/g, '')}</th>`;
  head.insertCell().outerHTML = `<th>${isLine ? 'Segments' : 'Points'}</th>`;
  const body = table.tBodies[0];
  body.innerHTML = '';
  let sel = 0;
  const select = (i) => {
    body.rows[sel]?.classList.remove('sel');
    sel = Math.max(0, Math.min(body.rows.length - 1, i));
    body.rows[sel].classList.add('sel');
    body.rows[sel].scrollIntoView({ block: 'nearest' });
  };
  res.rows.forEach((r, i) => {
    const tr = body.insertRow();
    for (const v of r.values) tr.insertCell().textContent = v;
    const n = tr.insertCell();
    n.textContent = r.count.toLocaleString();
    n.className = 'num';
    tr.onclick = () => { select(i); dlg.close('ok'); };   // A click zooms to that entry.
  });
  $('lookupNote').textContent = (res.total > res.rows.length
    ? `Showing the first ${res.rows.length.toLocaleString()} of ${res.total.toLocaleString()}.  Type more of the name to narrow the list.  `
    : '') + 'Click a row to zoom to it.';
  select(0);
  return new Promise((resolve) => {
    dlg.onkeydown = (e) => {
      if (e.key === 'ArrowDown') { select(sel + 1); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { select(sel - 1); e.preventDefault(); }
      else if (e.key === 'Enter') { dlg.close('ok'); e.preventDefault(); }
    };
    dlg.onclose = () => resolve(dlg.returnValue === 'ok' ? res.rows[sel].index : null);
    dlg.returnValue = '';
    dlg.showModal();
    $('lookupOk').focus();
  });
}
/** Zoom to the features of a lookup entry and highlight them until Esc or the next Find. */
async function zoomToEntry(lk, index) {
  let r;
  try {
    r = await request('lookupFeatures', { layerIndex: lk.layerIndex, index });
  } catch (err) {
    showMessage('Find', err.message);
    return;
  }
  found = { layerIndex: r.layerIndex, isLine: r.isLine, features: r.features };
  const b = r.bounds;
  computeTransform(W, H);
  const MIN_SPAN = 0.004;                              // About 400 m: a single point is not zoomed in too far.
  const bw = Math.max((b.maxX - b.minX) * 1.1, MIN_SPAN), bh = Math.max((b.maxY - b.minY) * 1.1, MIN_SPAN);
  const m = marginPx();
  const need = Math.min(Math.max(1, W - 2 * m) / (bw * cosLat), Math.max(1, H - 2 * m) / bh);
  centerLon = (b.minX + b.maxX) / 2;
  centerLat = (b.minY + b.maxY) / 2;
  const n = r.features.length;
  setStatus(`Found ${r.values.join(', ')}: ${n.toLocaleString()} ${r.isLine ? (n === 1 ? 'segment' : 'segments') : (n === 1 ? 'point' : 'points')} ` +
    '(highlighted in yellow; Esc clears it).');
  setZoom(zoomFactor * need / mapScale);
}

function clearFound() {
  found = null;
  setStatus(loadStatus);
  invalidate();
}

function drawMeasureLine() {
  updateMeasureLive();
  if (!measureMode || measurePoints.length === 0) return;
  const pts = measurePoints.map((m) => {
    const s = toScreen(m.lon, m.lat);
    return { x: s.x + dragOffset.x, y: s.y + dragOffset.y };
  });
  ctx.lineWidth = 2 * dpr;
  ctx.lineJoin = 'miter';
  const cur = measureCursor();
  if (measureArea) drawAreaShape(pts, cur);
  // Rubber band: pale green from the last point to the mouse or the center crosshair.
  if (cur) {
    const last = pts[pts.length - 1];
    ctx.strokeStyle = MEASURE_BAND_COLOR;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(cur.x, cur.y);
    ctx.stroke();
  }
  ctx.strokeStyle = MEASURE_LINE_COLOR;
  if (pts.length >= 2) {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.stroke();
  }
  const r = 3 * dpr;
  ctx.lineWidth = 1;
  for (const p of pts) {
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r, 0, 0, 2 * Math.PI);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.stroke();
  }
  if (cur && cur.crosshair) drawCrosshair(cur);
}

/**
 * The next point of Distance or Area, on the screen: the mouse (when there is one on the map and
 * the map is not being dragged), else the + crosshair in the middle of the map; null when there is
 * no point yet or the measurement is finished.  On a touch screen, dragging the map moves the map
 * under the crosshair, so the live readout follows.
 */
function measureCursor() {
  if (!measureMode || measureFinished || measurePoints.length === 0 || mapScale <= 0) return null;
  if (measureMouse) return dragging ? null : measureMouse;
  return { x: W / 2, y: H / 2, crosshair: true };
}

/** The ground point under measureCursor() (the map may be offset by a drag in progress). */
function measureCursorLatLon(cur) {
  return screenToLatLon({ x: cur.x - dragOffset.x, y: cur.y - dragOffset.y });
}

/** The + crosshair in the middle of the map: black with a white edge, so it shows on any map. */
function drawCrosshair(c) {
  const arm = 12 * dpr;
  ctx.lineCap = 'butt';
  for (const [color, width] of [['#fff', 4 * dpr], ['#000', 1.5 * dpr]]) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(c.x - arm, c.y);
    ctx.lineTo(c.x + arm, c.y);
    ctx.moveTo(c.x, c.y - arm);
    ctx.lineTo(c.x, c.y + arm);
    ctx.stroke();
  }
}

/**
 * The live readout (pale green box): Distance: the bearing and distance from the last tapped point
 * to the mouse or crosshair, and the total with it.  Area (from the 2nd corner on): the perimeter
 * and area with the mouse or crosshair as the next corner.
 */
function updateMeasureLive() {
  const cur = measureCursor();
  if (!cur || measurePoints.length < (measureArea ? 2 : 1)) {
    ui.measureLive.hidden = true;
    return;
  }
  const m = measureCursorLatLon(cur);
  const to = cur.crosshair ? 'crosshair' : 'cursor';
  if (measureArea) {
    ui.measureLive.textContent = `With ${to}:  ` + areaLine([...measurePoints, m]);
  } else {
    const a = measurePoints[measurePoints.length - 1];
    const feet = geodeticDistance(a.lat, a.lon, m.lat, m.lon) / 0.3048;
    const bearing = feet > 0 ? quadrantBearing(geodeticAzimuth(a.lat, a.lon, m.lat, m.lon)) : '-';
    ui.measureLive.textContent = `To ${to}:  ${bearing}, ${feetAndMiles(feet)}    Total:  ${feetAndMiles(measureTotalFeet + feet)}`;
  }
  const above = ui.measureBox.hidden ? ui.prompt : ui.measureBox;
  ui.measureLive.style.top = (above.offsetTop + above.offsetHeight + 8) + 'px';
  ui.measureLive.hidden = false;
}

/**
 * Area: the shading (pale green; cur, the mouse or crosshair, is the next corner) and the dashed
 * pale green line that closes the polygon: from cur, or from the last corner, to the first corner.
 */
function drawAreaShape(pts, cur) {
  const haveMouse = !!cur;
  const shape = haveMouse ? [...pts, cur] : pts;
  if (shape.length >= 3) {
    ctx.fillStyle = AREA_FILL_COLOR;
    ctx.beginPath();
    shape.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    ctx.fill();
  }
  const from = haveMouse && pts.length >= 2 ? cur : !haveMouse && pts.length >= 3 ? pts[pts.length - 1] : null;
  if (from) {
    ctx.strokeStyle = MEASURE_BAND_COLOR;
    ctx.setLineDash([6 * dpr, 4 * dpr]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(pts[0].x, pts[0].y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

/** Lat, Lon: the pale see-through yellow dot. */
function drawGoToDot() {
  if (!goTo) return;
  const s = toScreen(goTo.lon, goTo.lat), r = 10 * dpr;
  ctx.beginPath();
  ctx.ellipse(s.x + dragOffset.x, s.y + dragOffset.y, r, r, 0, 0, 2 * Math.PI);
  ctx.fillStyle = 'rgba(255,255,0,0.5)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(190,160,0,0.7)';
  ctx.lineWidth = dpr;
  ctx.stroke();
}

function drawZoomWindow() {
  if (!zoomWindowMode || !zoomCornerSet) return;
  const a = toScreen(zoomCorner.lon, zoomCorner.lat);
  const x = Math.min(a.x, zoomMouse.x), y = Math.min(a.y, zoomMouse.y);
  const w = Math.abs(a.x - zoomMouse.x), h = Math.abs(a.y - zoomMouse.y);
  ctx.fillStyle = 'rgba(65,105,225,0.16)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgb(65,105,225)';
  ctx.lineWidth = dpr;
  ctx.setLineDash([3 * dpr, 1 * dpr]);
  ctx.strokeRect(Math.round(x) + 0.5, Math.round(y) + 0.5, Math.round(w), Math.round(h));
  ctx.setLineDash([]);
}

function uiFont(scale = 1, bold = false) {
  return `${bold ? 'bold ' : ''}${12 * scale * dpr}px "Segoe UI", system-ui, sans-serif`;
}

/** Ground distance of one screen pixel, east-west along the view center latitude. */
function metersPerPixel() {
  if (mapScale <= 0) return 0;
  const degPerPixel = 1 / (cosLat * mapScale);
  const pixels = Math.max(1, Math.min(100, 1 / degPerPixel));       // Keep the test line <= 1 degree.
  const lat = Math.max(-89, Math.min(89, centerLat));
  return geodeticDistance(lat, centerLon, lat, centerLon + pixels * degPerPixel) / pixels;
}

function niceNumber(max) {
  if (max <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(max));
  for (const m of [5, 2, 1]) if (m * p <= max) return m * p;
  return p;
}

/**
 * Scale bar centered at the bottom of R: 4 black/white segments in feet (under 1 mile) or miles.
 * It moves right if it would overlap the legend (minLeft = the legend's right edge).
 */
function drawScaleBar(R, minLeft = 0) {
  const mpp = metersPerPixel();
  if (!(mpp > 0)) return;
  const pxPerMm = 96 * dpr / 25.4;
  const margin = 4 * pxPerMm;
  ctx.font = uiFont();
  const minX = minLeft > 0 ? minLeft + 3 * pxPerMm + ctx.measureText('0').width / 2 + 4 * dpr : 0;
  // Shorter than SCALEBAR_MAX_MM if R has less room (keeping space for the end label).
  const room = R.right - margin - 4 * dpr - ctx.measureText('000 miles').width / 2 - Math.max(minX, R.left + margin);
  const maxPx = Math.max(10 * dpr, Math.min(SCALEBAR_MAX_MM * pxPerMm, room));
  const maxFeet = maxPx * mpp / 0.3048;
  let length, unit, feet;
  if (maxFeet < FEET_PER_MILE) {
    length = niceNumber(maxFeet); unit = 'ft'; feet = length;
  } else {
    length = niceNumber(maxFeet / FEET_PER_MILE); unit = length === 1 ? 'mile' : 'miles'; feet = length * FEET_PER_MILE;
  }
  if (length <= 0) return;
  const barW = feet * 0.3048 / mpp, barH = 1.6 * pxPerMm;
  const label = `${length.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${unit}`;
  ctx.textBaseline = 'top';
  const textH = 15 * dpr;
  const labelW = ctx.measureText(label).width;
  const maxLeft = R.right - margin - 4 * dpr - labelW / 2 - barW;
  const x = Math.round(Math.min(Math.max((R.left + R.right - barW) / 2, minX), Math.max(minX, maxLeft)));
  const y = Math.round(R.bottom - margin - barH);
  ctx.fillStyle = 'rgba(255,255,255,0.784)';
  ctx.fillRect(x - 4 * dpr, y - textH - 4 * dpr, barW + labelW / 2 + 8 * dpr, textH + barH + 8 * dpr);
  const segW = barW / 4;
  for (let k = 0; k < 4; k++) {
    ctx.fillStyle = k % 2 === 0 ? '#000' : '#fff';
    ctx.fillRect(x + k * segW, y, segW, barH);
  }
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, Math.round(barW), Math.round(barH));
  ctx.fillStyle = '#000';
  ctx.fillText('0', x - ctx.measureText('0').width / 2, y - textH);
  ctx.fillText(label, x + barW - labelW / 2, y - textH);
}

/** True north arrow at the upper right of R (meridians are vertical, so north is straight up). */
function drawNorthArrow(R) {
  const pxPerMm = 96 * dpr / 25.4;
  const h = NORTH_ARROW_MM * pxPerMm, w = h * 0.5, margin = 4 * pxPerMm;
  ctx.font = uiFont(1.3, true);
  ctx.textBaseline = 'top';
  const nW = ctx.measureText('N').width, nH = 20 * dpr;
  const cx = R.right - margin - Math.max(w, nW) / 2;
  const nTop = R.top + margin;
  const top = nTop + nH;
  const bw = Math.max(w, nW) + 8 * dpr;
  ctx.fillStyle = 'rgba(255,255,255,0.784)';
  ctx.fillRect(cx - bw / 2, nTop - 4 * dpr, bw, nH + h + 8 * dpr);
  const tip = [cx, top], notch = [cx, top + h * 0.75], left = [cx - w / 2, top + h], right = [cx + w / 2, top + h];
  const poly = (pts, fill) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  poly([tip, left, notch], '#000');
  poly([tip, notch, right], '#fff');
  ctx.strokeStyle = '#000';
  ctx.lineWidth = 1;
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  [tip, left, notch, right].forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = '#000';
  ctx.fillText('N', cx - nW / 2, nTop);
}

/**
 * Legend at the lower left of R: the title LEGEND, then one row per layer (LAYER1 first) with a check
 * box (checked = the layer is drawn; a click on the row turns it off or on), its symbol, in its color and size, and the Shape file name.  Point layers show their symbol, line
 * layers a line, polygon layers an outlined square.  A layer with COLOR_FIELD has its name and field, then
 * a row for each range or value.  Returns the legend's right edge (0 if none).
 */
const LEGEND_TITLE = 'LEGEND';
function drawLegend(R) {
  legendRows = [];
  if (!cfg || !data) return 0;
  const pxPerMm = 96 * dpr / 25.4;
  const margin = 4 * pxPerMm, pad = 4 * dpr, gap = 6 * dpr;
  const sampleW = 8 * pxPerMm;
  ctx.font = uiFont();
  ctx.textBaseline = 'middle';
  const textH = 15 * dpr;
  const rows = cfg.layers.flatMap((lc, k) => {
    const size = dotPixels(k);
    const row = {
      k, first: true, hasSymbol: true,
      label: lc.shapePath.split(/[\\/]/).pop().replace(/\.shp$/i, ''),
      size, color: cssColor(lc.color), isLine: data.layers[k].isLine,
      polygon: /^POLYGON/.test(data.layers[k].shapeType), symbol: data.layers[k].symbolType,
      fill: lc.fill ? cssColor(lc.fill, lc.fillOpacity) : null,
      h: Math.max(textH, Math.min(size, 3 * textH)) + 2 * dpr,
    };
    if (!lc.colorField) return [row];
    const list = [{ ...row, label: `${row.label} (${lc.colorField})`, hasSymbol: false, h: textH + 2 * dpr }];
    for (const g of lc.colorRanges) {
      list.push({ ...row, first: false, label: g.label, ...(row.polygon ? { fill: cssColor(g.color, lc.fillOpacity) } : { color: cssColor(g.color) }) });
    }
    if (data.layers[k].classCounts[0] > 0) list.push({ ...row, first: false, label: 'other' });
    return list;
  });
  const textW = Math.max(...rows.map((r) => ctx.measureText(r.label).width));
  ctx.font = uiFont(1, true);
  const titleW = ctx.measureText(LEGEND_TITLE).width, titleH = textH + 4 * dpr;
  ctx.font = uiFont();
  const checkW = Math.max(9 * dpr, Math.round(textH * 0.75));
  const sx = pad + checkW + gap;   // Symbol sample, right of the check box.
  const boxW = Math.max(sx + sampleW + gap + textW + pad, pad + titleW + pad);
  const boxH = pad + titleH + rows.reduce((s, r) => s + r.h, 0) + pad;
  const x0 = Math.round(R.left + margin), y0 = Math.round(R.bottom - margin - boxH);
  ctx.fillStyle = 'rgba(255,255,255,0.784)';
  ctx.fillRect(x0, y0, boxW, boxH);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x0 + 0.5, y0 + 0.5, Math.round(boxW) - 1, Math.round(boxH) - 1);
  ctx.font = uiFont(1, true);
  ctx.fillStyle = '#000';
  ctx.fillText(LEGEND_TITLE, x0 + (boxW - titleW) / 2, y0 + pad + titleH / 2);
  ctx.font = uiFont();
  let y = y0 + pad + titleH;
  rows.forEach((r) => {
    const cx = x0 + sx + sampleW / 2, cy = y + r.h / 2;
    const visible = isLayerVisible(r.k);
    if (r.first) {
      legendRows.push({ x: x0, y, w: boxW, h: r.h });
      drawCheckBox(Math.round(x0 + pad), Math.round(cy - checkW / 2), checkW, visible);
    } else {
      legendRows[r.k].h += r.h;                             // A click on a range's row is a click on its layer.
    }
    ctx.fillStyle = r.color;
    ctx.strokeStyle = r.color;
    if (!r.hasSymbol) {
      // The first row of a layer with COLOR_FIELD: only its name.
    } else if (r.polygon) {
      const s = Math.min(sampleW, textH) * 0.8;
      if (r.fill) {
        ctx.fillStyle = r.fill;
        ctx.fillRect(cx - s / 2, cy - s / 2, s, s);
      }
      ctx.lineWidth = r.size;
      ctx.strokeRect(cx - s / 2, cy - s / 2, s, s);
    } else if (r.isLine) {
      ctx.lineWidth = r.size;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      ctx.moveTo(x0 + sx, cy);
      ctx.lineTo(x0 + sx + sampleW, cy);
      ctx.stroke();
    } else {
      drawSymbol(ctx, r.symbol, cx, cy, Math.min(r.size, 3 * textH));
    }
    ctx.fillStyle = visible ? '#000' : '#808080';
    ctx.fillText(r.label, x0 + sx + sampleW + gap, cy);
    y += r.h;
  });
  return x0 + boxW;
}

// ======================================================================================
// Modes: ID, Measure Dist, Window and Drag exclude each other.
function setCursor() {
  canvas.classList.toggle('cross', idMode || measureMode || zoomWindowMode || routeMode || copyMode || markupMode);
  canvas.classList.toggle('grab', dragMode);
}

/** Drag: the left button held down on the map moves the map (same scale). */
function setDragMode(on) {
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  dragMode = on;
  ui.drag.setAttribute('aria-pressed', String(on));
  setCursor();
  showPrompt(on ? DRAG_PROMPT : '');
}

function showPrompt(text) {
  ui.prompt.textContent = text;
  ui.prompt.hidden = text.length === 0;
}

function setIdMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  idMode = on;
  ui.id.setAttribute('aria-pressed', String(on));
  setCursor();
  ui.coords.textContent = on ? ID_PROMPT : '';
}

function setMeasureMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  measureMode = on;
  ui.measure.setAttribute('aria-pressed', String(on && !measureArea));
  ui.area.setAttribute('aria-pressed', String(on && measureArea));
  ui.measureDone.hidden = !(measureMode || routeMode);
  ui.measureEnd.hidden = !(measureMode || routeMode);
  measureMouse = null;
  clearMeasurement();
  showPrompt(on ? (measureArea ? AREA_PROMPT : MEASURE_PROMPT) : '');
  setCursor();
  invalidate();
}

function clearMeasurement() {
  measurePoints = [];
  measureTotalFeet = 0;
  measureFinished = false;
  ui.measureBox.value = '';
  ui.measureBox.hidden = true;
}

/** Done (or a right-click): finish this measurement; it stays shown, the tool stays on, and the next tap starts a new one. */
function finishMeasurement() {
  if (!measureMode || measurePoints.length === 0 || measureFinished) return;
  measureFinished = true;
  showPrompt(measureArea ? AREA_DONE_PROMPT : MEASURE_DONE_PROMPT);
  invalidate();
}

function setZoomWindowMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  zoomWindowMode = on;
  zoomCornerSet = false;
  ui.zoomWindow.setAttribute('aria-pressed', String(on));
  setCursor();
  showPrompt(on ? ZOOM_PROMPT_1 : '');
  invalidate();
}

/** "1,234 ft (0.23 mi.)": whole feet, then miles to two decimals. */
function feetAndMiles(feet) {
  const mi = (feet / 5280).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${Math.round(feet).toLocaleString()} ft (${mi} mi.)`;
}

/** Area: the number of corners, the closed perimeter and the area of the tapped corners. */
function showAreaText() {
  if (measurePoints.length < 3) { ui.measureBox.hidden = true; return; }
  ui.measureBox.value = areaLine(measurePoints);
  ui.measureBox.hidden = false;
  ui.measureBox.style.top = (ui.prompt.offsetTop + ui.prompt.offsetHeight + 8) + 'px';
}

/** "Corners: 4    Perimeter:  1,234 ft (0.23 mi.)    Area:  12,345 sq ft ..." for a closed polygon. */
function areaLine(pts) {
  const sqFt = polygonAreaSqMeters(pts) / 0.09290304;
  return `Corners: ${pts.length}    Perimeter:  ${feetAndMiles(polygonPerimeterFeet(pts))}    Area:  ${areaText(sqFt)}`;
}

/** Geodetic perimeter of a closed polygon of {lat, lon} points, in feet. */
function polygonPerimeterFeet(pts) {
  if (pts.length < 2) return 0;
  let meters = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    meters += geodeticDistance(a.lat, a.lon, b.lat, b.lon);
  }
  return meters / 0.3048;
}

/** Distance (area false) or Area (true) chosen in the Tools list: on, switch, or off. */
function toggleMeasure(area) {
  closeToolsMenu();
  if (!data) return;
  if (measureMode && measureArea === area) { setMeasureMode(false); return; }
  measureArea = area;
  setMeasureMode(true);
}

// ---- Lat, Lon: go to a latitude and longitude ----
function askLatLon() {
  closeToolsMenu();
  if (!data) return;
  const dlg = $('latLonDlg'), latBox = $('latText'), lonBox = $('lonText'), note = $('latLonNote'), remove = $('latLonRemove');
  $('latLonHelp').textContent = `Decimal degrees, for example 44.3106 and -69.7795.  Latitude up to ${MAX_LAT}; ` +
    `longitude ${MIN_WEST} to ${MAX_WEST} west (the minus sign may be left out).  The point may be outside the map.`;
  latBox.value = lastLatText;
  lonBox.value = lastLonText;
  note.textContent = '';
  remove.hidden = !goTo;
  remove.onclick = () => { goTo = null; invalidate(); dlg.close('cancel'); };
  for (const b of [latBox, lonBox]) b.onkeydown = (e) => e.stopPropagation();   // Typing here is not a map shortcut.
  $('latLonCancel').onclick = () => dlg.close('cancel');
  $('latLonGo').onclick = (e) => {
    const r = parseLatLon(latBox.value, lonBox.value);
    if (r.error) { e.preventDefault(); note.textContent = r.error; return; }
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return;
      lastLatText = latBox.value.trim();
      lastLonText = lonBox.value.trim();
      goToLatLon(r.lat, r.lon);
    };
  };
  dlg.onclose = null;
  dlg.returnValue = '';
  dlg.showModal();
}

// ---- Copy Lat Lon: the next tap (not a drag) on the map copies that point ----
function setCopyMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && markupMode) setMarkupMode(false);
  copyMode = on;
  ui.copyLatLon.setAttribute('aria-pressed', String(on));
  showPrompt(on ? COPY_PROMPT : '');
  setCursor();
}

/** "43.657012, -70.258134": latitude first, six decimals (about 10 cm); Go to Lat Lon and Google Maps take it. */
function latLonText(lat, lon) {
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}

/** A tap of Copy Lat Lon: copy the point and mark it with the pale yellow dot (the tool stays on for the next tap). */
function copyLatLonAt(p) {
  const ll = screenToLatLon(p), text = latLonText(ll.lat, ll.lon);
  goTo = { lat: ll.lat, lon: ll.lon };
  invalidate();
  const done = () => setStatus(`Copied:  ${text}`);
  const failed = () => showMessage('Copy Lat Lon', `This browser did not allow copying.  The point is ${text}`);
  const oldWay = () => (copyTextOldWay(text) ? done() : failed());   // For browsers that refuse the clipboard API.
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, oldWay);
  else oldWay();
}

/** Copy text through a hidden text box (document.execCommand); true if the browser copied it. */
function copyTextOldWay(text) {
  const box = document.createElement('textarea');
  box.value = text;
  box.setAttribute('readonly', '');
  box.style.cssText = 'position:fixed;left:-1000px;top:0;opacity:0';
  document.body.appendChild(box);
  box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }
  box.remove();
  return ok;
}

/** Center the map on (lat, lon) at the current scale and mark it with the pale yellow dot. */
function goToLatLon(lat, lon) {
  goTo = { lat, lon };
  centerLon = lon;
  centerLat = lat;
  setZoom(zoomFactor);                 // Records the view (for Prev) and redraws.
  setStatus(`Go to:  Lat ${lat.toFixed(6)}  Lon ${lon.toFixed(6)}`);
}

function addMeasurePoint(p) {
  if (mapScale <= 0) return;
  if (measureFinished) {                 // The first tap after Done starts a new measurement.
    clearMeasurement();
    showPrompt(measureArea ? AREA_PROMPT : MEASURE_PROMPT);
  }
  const pt = screenToLatLon(p);
  measurePoints.push(pt);
  if (measureArea) {
    showAreaText();
  } else if (measurePoints.length >= 2) {
    const a = measurePoints[measurePoints.length - 2];
    const feet = geodeticDistance(a.lat, a.lon, pt.lat, pt.lon) / 0.3048;
    measureTotalFeet += feet;
    const bearing = quadrantBearing(geodeticAzimuth(a.lat, a.lon, pt.lat, pt.lon));
    const line = `Segment ${measurePoints.length - 1}, ${bearing}, ${feetAndMiles(feet)}    Total:  ${feetAndMiles(measureTotalFeet)}`;
    ui.measureBox.value += (ui.measureBox.value.length > 0 ? '\n' : '') + line;
    ui.measureBox.hidden = false;
    ui.measureBox.style.top = (ui.prompt.offsetTop + ui.prompt.offsetHeight + 8) + 'px';
    ui.measureBox.scrollTop = ui.measureBox.scrollHeight;
  }
  invalidate();
}

function zoomWindowClick(button, p, minPx = 3 * dpr) {
  if (mapScale <= 0) return;
  if (button === 0) {
    zoomCorner = screenToLatLon(p);
    zoomCornerSet = true;
    zoomMouse = p;
    showPrompt(ZOOM_PROMPT_2);
    invalidate();
  } else if (button === 2 && zoomCornerSet) {
    const a = toScreen(zoomCorner.lon, zoomCorner.lat);
    const rectW = Math.abs(p.x - a.x), rectH = Math.abs(p.y - a.y);
    if (rectW < minPx || rectH < minPx) return;            // Too small: wait for another try.
    const b = screenToLatLon(p);
    const m = marginPx();
    const ratio = Math.min(Math.max(1, W - 2 * m) / rectW, Math.max(1, H - 2 * m) / rectH);
    centerLon = (zoomCorner.lon + b.lon) / 2;
    centerLat = (zoomCorner.lat + b.lat) / 2;
    // Window stays on for the next box (tap Window again to stop).
    zoomCornerSet = false;
    showPrompt(ZOOM_PROMPT_1);
    setZoom(zoomFactor * ratio);
  }
}

// ---- Route ----
// Fastest route between two tapped points on the roads of ROADS_SHAPEFILE, read from the road
// network file (.rgraph) that the Windows DrawMap builds.  The same search as the Windows DrawMap.
const ROUTE_PROMPT_1 = 'Find Route: tap the START point.  End stops Find Route.';
const ROUTE_PROMPT_2 = 'Find Route: now tap the END point.';
const ROUTE_PROMPT_3 = 'Find Route: tap the NEXT point to extend the route.  Done finishes this route; End stops Find Route.';
const ROUTE_PROMPT_DONE = 'Find Route: tap the START point of a new route, or End to stop.  ✕ removes the route.';
const ROUTE_PROMPT_LOADING = 'Find Route: downloading the road network (about 31 MB)...';
const ROUTE_COLOR = 'rgba(0,90,255,0.82)';
const MAX_SNAP_FEET = 3281;           // 1,000 m, as in routeworker.js.

let routeWorker = null;
const routePending = new Map();
let routeNextId = 1;
function routeRequest(type, payload) {
  if (!routeWorker) {
    routeWorker = new Worker(new URL('./routeworker.js?v=31', import.meta.url), { type: 'module' });
    routeWorker.onmessage = (e) => {
      const m = e.data, p = routePending.get(m.id);
      if (!p) return;
      routePending.delete(m.id);
      if (m.type.endsWith('Error')) p.reject(new Error(m.message)); else p.resolve(m);
    };
    routeWorker.onerror = (e) => {
      for (const p of routePending.values()) p.reject(new Error(e.message || 'The routing worker failed.'));
      routePending.clear();
    };
  }
  const id = routeNextId++;
  return new Promise((resolve, reject) => {
    routePending.set(id, { resolve, reject });
    routeWorker.postMessage({ ...payload, type, id });
  });
}

/** After loading: Route is in the Tools list when the configuration has ROADS_SHAPEFILE. */
function setupRouting(c) {
  ui.route.hidden = !c.routing;
  ui.route.disabled = !data;
}

/** Load the road network the first time Route is chosen.  Resolves to true when it is ready. */
function ensureRouting() {
  if (routeReady) return Promise.resolve(true);
  if (routeLoading) return routeLoading;
  const c = cfg;
  if (!c || !c.routing) return Promise.resolve(false);
  if (!c.routing.desc) {
    showMessage('DrawMap - routing', `Route is not available: the road network file ${c.routing.graphName} was not found in the folder.  ` +
      'Open the same configuration once in the Windows DrawMap to build it, then put it beside the roads Shape file.');
    return Promise.resolve(false);
  }
  const myLoad = ++routeLoadId;
  const base = loadStatus;
  setStatus(base + '   Loading the road network...');
  routeLoading = routeRequest('load', { desc: c.routing.desc, penaltyFactor: c.routing.penaltyFactor }).then((res) => {
    if (myLoad !== routeLoadId) return false;
    routeReady = true;
    loadStatus = base + `   Routing ready (${(res.ms / 1000).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} s).`;
    if (ui.status.textContent.startsWith(base)) setStatus(loadStatus);
    return true;
  }, (err) => {
    if (myLoad !== routeLoadId) return false;
    routeLoading = null;                // Try again the next time Route is chosen.
    setStatus(base);
    showMessage('DrawMap - routing', 'The road network could not be loaded:\n' + err.message);
    return false;
  });
  return routeLoading;
}

/** Route chosen in the Tools list: on (loading the network if needed) or off. */
async function toggleRoute() {
  if (!data || !cfg.routing) return;
  if (routeMode) { setRouteMode(false); return; }
  setRouteMode(true);
  if (routeReady) return;
  showPrompt(ROUTE_PROMPT_LOADING);
  const ok = await ensureRouting();
  if (!routeMode) return;
  if (ok) showPrompt(routeStart ? ROUTE_PROMPT_2 : routeExtending ? ROUTE_PROMPT_3 : ROUTE_PROMPT_1);
  else setRouteMode(false);
}

function setRouteMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && copyMode) setCopyMode(false);
  if (on && markupMode) setMarkupMode(false);
  routeMode = on;
  routeStart = null;
  routeExtending = false;               // A new Route starts a new route.
  ui.route.setAttribute('aria-pressed', String(on));
  ui.measureDone.hidden = !(measureMode || routeMode);
  ui.measureEnd.hidden = !(measureMode || routeMode);
  showPrompt(on ? ROUTE_PROMPT_1 : '');
  setCursor();
  positionRouteBox();
  invalidate();
}

/** Done (or a right-click): finish this route; it stays drawn and listed, the tool stays on, and the next tap starts a new route. */
function finishRoute() {
  if (!routeMode || routeBusy) return;
  routeStart = null;
  routeExtending = false;
  showPrompt(ROUTE_PROMPT_DONE);
  positionRouteBox();
  invalidate();
}

function clearRoute() {
  routeLegs = [];
  routeExtending = false;
  routeStart = null;
  ui.routeText.textContent = '';
  ui.routeBox.hidden = true;
  invalidate();
}

function positionRouteBox() {
  ui.routeBox.style.top = (ui.prompt.hidden ? 8 : ui.prompt.offsetTop + ui.prompt.offsetHeight + 8) + 'px';
}

async function routeClick(p) {
  // First tap = start point, second = end point (then find the route); each later tap adds a leg
  // from the current end to the point tapped.
  if (!routeReady || routeBusy || mapScale <= 0) return;
  const clicked = screenToLatLon(p);
  routeBusy = true;
  try {
    if (!routeExtending && !routeStart) {
      const s = (await routeRequest('snap', clicked)).point;
      if (!routeMode) return;
      if (!s) {
        showPrompt(`Find Route: no drivable road within ${MAX_SNAP_FEET.toLocaleString()} ft of that point.  Tap the START point again.`);
        return;
      }
      routeStart = s;
      routeLegs = [];
      ui.routeBox.hidden = true;
      showPrompt(ROUTE_PROMPT_2);
      invalidate();
      return;
    }
    const from = routeExtending ? routeLegs[routeLegs.length - 1].finish : routeStart;
    const info = (await routeRequest('route', { from, to: clicked })).info;
    if (!routeMode) return;
    if (routeExtending) {
      // A further leg: if it fails, the route so far stays and another point can be tapped.
      if (!info.found) {
        showPrompt('Find Route: ' + (info.snapFailed ? info.message : 'no route to that point. ' + info.message) + '  Tap another NEXT point, or Done.');
        return;
      }
      routeLegs.push(info);
      showPrompt(ROUTE_PROMPT_3);
      showRouteText();
      fitRoute();
      invalidate();
      return;
    }
    routeStart = null;
    if (info.snapFailed) {
      showPrompt('Find Route: ' + info.message + '  Tap the START point again.');
      invalidate();
      return;
    }
    if (!info.found) {
      showPrompt(ROUTE_PROMPT_1);
      showRouteLines([['No route found.', info.message]], true);
      invalidate();
      return;
    }
    routeLegs = [info];
    routeExtending = true;
    showPrompt(ROUTE_PROMPT_3);
    showRouteText();
    fitRoute();
    invalidate();
  } catch (err) {
    showMessage('DrawMap - routing', err.message);
  } finally {
    routeBusy = false;
  }
}

/** "1 h 05 min", "12 min" or "45 s". */
function formatTime(seconds) {
  if (seconds < 60) return `${Math.round(seconds)} s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

/** Miles, or feet under a tenth of a mile (for how far a tapped point is from the road). */
function formatDistance(meters) {
  const miles = meters / 1609.344;
  if (miles < 0.1) return `${Math.round(meters / 0.3048).toLocaleString()} ft`;
  return `${miles.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} mi`;
}

/** Miles to two decimals: "1.25 mi". */
function miles(meters) {
  return `${(meters / 1609.344).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} mi`;
}

/**
 * The box: for each leg its distance and time (from the second leg on, also the totals), then its
 * streets; after the first leg each street also shows the total distance from the start.  A line
 * follows every leg.
 */
function showRouteText() {
  const blocks = [];
  let totalMeters = 0, totalSeconds = 0, n = 0;
  routeLegs.forEach((info, leg) => {
    const lines = [];
    totalMeters += info.meters;
    totalSeconds += info.seconds;
    if (leg === 0) {
      lines.push(`${routeLegs.length === 1 ? 'Fastest route' : 'Leg 1'}:  ${miles(info.meters)},  ${formatTime(info.seconds)}`);
      lines.push(`Start ${formatDistance(info.startSnapMeters)} and end ${formatDistance(info.finishSnapMeters)} from the points tapped.`);
    } else {
      lines.push(`Leg ${leg + 1}:  ${miles(info.meters)},  ${formatTime(info.seconds)}     Total:  ${miles(totalMeters)},  ${formatTime(totalSeconds)}`);
      lines.push(`End ${formatDistance(info.finishSnapMeters)} from the point tapped.`);
    }
    if (info.movedToMainNetwork) {
      lines.push('(The nearest road to a tapped point is not joined to the road network;', ' the nearest joined road was used.)');
    }
    lines.push('');
    let running = totalMeters - info.meters;
    for (const s of info.steps) {
      n++;
      running += s.meters;
      lines.push(`${String(n).padStart(3)}. ${s.name}  -  ${miles(s.meters)}` + (leg === 0 ? '' : `    Total:  ${miles(running)}`));
    }
    blocks.push(lines);
  });
  showRouteLines(blocks, false);
}

/** Show blocks of lines in the route box, with a line after each block (wrap = false), or wrapped text. */
function showRouteLines(blocks, wrap) {
  const box = ui.routeText;
  box.replaceChildren();
  for (const lines of blocks) {
    box.append(lines.join('\n'));
    if (!wrap) box.append(document.createElement('hr'));
  }
  box.style.whiteSpace = wrap ? 'pre-wrap' : 'pre';
  ui.routeBox.hidden = false;
  positionRouteBox();
  ui.routeBox.scrollTop = ui.routeBox.scrollHeight;     // Show the newest leg.
}

/** Zoom out (keeping the scale if it already fits) so the whole route is on screen. */
function fitRoute() {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const leg of routeLegs) {
    for (const [lon, lat] of leg.path) {
      if (lon < minX) minX = lon;
      if (lon > maxX) maxX = lon;
      if (lat < minY) minY = lat;
      if (lat > maxY) maxY = lat;
    }
  }
  if (minX === Infinity) return;
  computeTransform(W, H);
  const a = toScreen(minX, maxY), b = toScreen(maxX, minY);
  const m = marginPx();
  if (a.x >= m && a.y >= m && b.x <= W - m && b.y <= H - m) return;
  const rectW = Math.max(1, b.x - a.x), rectH = Math.max(1, b.y - a.y);
  const ratio = Math.min(Math.max(1, W - 2 * m) / rectW, Math.max(1, H - 2 * m) / rectH) * 0.9;
  centerLon = (minX + maxX) / 2;
  centerLat = (minY + maxY) / 2;
  setZoom(zoomFactor * Math.min(1, ratio));
}

function drawRoute() {
  if (routeStart) drawRouteDot(routeStart, '#32cd32');
  if (!routeLegs.length) return;
  ctx.strokeStyle = ROUTE_COLOR;
  ctx.lineWidth = 5 * dpr;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const leg of routeLegs) {
    ctx.beginPath();
    leg.path.forEach(([lon, lat], i) => {
      const s = toScreen(lon, lat);
      if (i === 0) ctx.moveTo(s.x + dragOffset.x, s.y + dragOffset.y); else ctx.lineTo(s.x + dragOffset.x, s.y + dragOffset.y);
    });
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
  drawRouteDot(routeLegs[0].start, '#32cd32');
  for (let i = 0; i < routeLegs.length - 1; i++) drawRouteDot(routeLegs[i].finish, '#ffffff');   // Points between legs.
  drawRouteDot(routeLegs[routeLegs.length - 1].finish, '#ff0000');
}
function drawRouteDot(p, color) {
  const s = toScreen(p.lon, p.lat), r = 6 * dpr;
  ctx.beginPath();
  ctx.ellipse(s.x + dragOffset.x, s.y + dragOffset.y, r, r, 0, 0, 2 * Math.PI);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = '#000';
  ctx.lineWidth = dpr;
  ctx.stroke();
}

// ---- ID ----
const ID_PREFER_POINT_FEET = 25;   // A point (intersection) this close to the street found is shown instead.

async function identify(p) {
  // ID mode stays on, so the user can identify one feature after another.
  computeTransform(W, H);
  const v = currentView(0, { x: 0, y: 0 });
  const halves = cfg.layers.map((_, k) => dotPixels(k) / 2);
  const mpp = metersPerPixel();
  const preferPx = mpp > 0 ? ID_PREFER_POINT_FEET * 0.3048 / mpp : 0;
  const sel = (await request('nearest', { view: v, x: p.x, y: p.y, halves, preferPx, hidden: cfg.layers.map((_, k) => !isLayerVisible(k)) })).result;
  if (!sel) {
    showMessage('ID', 'There is no map feature in the map area.');
    return;
  }
  highlight = sel;
  clearTimeout(highlightTimer);
  highlightTimer = setTimeout(() => { highlight = null; invalidate(); }, HIGHLIGHT_MS);
  invalidate();

  idBusy = true;
  document.body.style.cursor = 'progress';
  let rec;
  try {
    rec = await request('record', { layerIndex: sel.layerIndex, record: sel.record });
  } catch (err) {
    showMessage('ID', err.message);
    return;
  } finally {
    idBusy = false;
    document.body.style.cursor = '';
  }
  showRecord(sel, rec);
}

function showRecord(sel, rec) {
  $('recordTitle').textContent = `DBF Record ${sel.record.toLocaleString()}`;
  $('recordInfo').textContent = `${cfg.layers[sel.layerIndex].displayName}\n` +
    `Record ${sel.record.toLocaleString()}   Lat ${sel.lat.toFixed(6)}   Lon ${sel.lon.toFixed(6)}` +
    (rec.deleted ? '\n(This record is marked as deleted in the .DBF file.)' : '');
  const body = $('recordTable').tBodies[0];
  body.innerHTML = '';
  for (const f of rec.fields) {
    const tr = body.insertRow();
    tr.insertCell().textContent = f.name;
    tr.insertCell().textContent = f.value;
  }
  $('recordCopy').onclick = () => {
    navigator.clipboard.writeText(rec.fields.map((f) => `${f.name}\t${f.value}`).join('\n')).catch(() => {});
  };
  // Close keeps ID on for the next tap; Cancel (or Esc) ends ID.
  const dlg = $('recordDlg');
  dlg.oncancel = () => { dlg.returnValue = 'cancel'; };
  dlg.onclose = () => { if (dlg.returnValue === 'cancel' && idMode) setIdMode(false); };
  dlg.returnValue = '';
  dlg.showModal();
}

function showMessage(title, text) {
  $('msgTitle').textContent = title;
  $('msgText').textContent = text;
  const dlg = $('msgDlg');
  if (!dlg.open) dlg.showModal();
}

function setStatus(text) {
  ui.status.textContent = text;
  ui.status.title = text;
}

// ======================================================================================
// Mouse and keyboard
function eventPos(e) {
  const r = canvas.getBoundingClientRect();
  return { x: (e.clientX - r.left) * dpr, y: (e.clientY - r.top) * dpr };
}

// One finger (or the left mouse button) drags the map; two fingers pinch to zoom; a double-tap
// zooms in on the tapped place.  In Zoom to a box mode a drag draws the box instead.
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const mmPx = (mm) => mm * 96 * dpr / 25.4;

/** Set the zoom so that ll (a Lat/Lon) is drawn at the screen point p.  No redraw is started. */
function placeAt(ll, p, z) {
  zoomFactor = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
  computeTransform(W, H);
  centerLon = ll.lon - (p.x - W / 2) / (cosLat * mapScale);
  centerLat = ll.lat + (p.y - H / 2) / mapScale;
}

/** Zoom to z keeping the place under the screen point p where it is. */
function zoomAbout(p, z) {
  computeTransform(W, H);
  placeAt(screenToLatLon(p), p, z);
  followZoomed();
  setZoom(zoomFactor);
}

function startPinch() {
  if (dragging) endDrag();
  if (zoomWindowMode && zoomCornerSet) { zoomCornerSet = false; showPrompt(ZOOM_PROMPT_1); }
  const [a, b] = [...touches.values()];
  computeTransform(W, H);
  pinch = { d0: Math.max(1, dist(a, b)), z0: zoomFactor, ll0: screenToLatLon(mid(a, b)) };
  lastTap = null;
}

function movePinch() {
  const [a, b] = [...touches.values()];
  placeAt(pinch.ll0, mid(a, b), pinch.z0 * dist(a, b) / pinch.d0);
  ui.zoomLabel.textContent = zoomText();
  invalidate();
}

function endPinch() {
  pinch = null;
  pinchEnded = touches.size > 0;         // The finger still down must not start a drag.
  followZoomed();
  setZoom(zoomFactor);                   // Records the view and draws the map at the new scale.
}

canvas.addEventListener('pointerdown', (e) => {
  canvas.focus();
  if (!data || mapScale <= 0) return;
  const p = eventPos(e);
  touches.set(e.pointerId, p);
  try { canvas.setPointerCapture(e.pointerId); } catch { /* Not capturable. */ }
  if (touches.size === 2) { legendClick = -1; startPinch(); return; }
  if (touches.size > 2 || pinch || pinchEnded || e.button !== 0) return;
  lastDragMoved = false;
  // A tap on a legend row turns its layer off or on (whatever tool is active).
  legendClick = legendRowAt(p);
  if (legendClick >= 0) return;
  if (zoomWindowMode) { zoomWindowClick(0, p); return; }
  dragging = true;
  dragMoved = false;
  dragSlop = e.pointerType === 'mouse' ? 3 * dpr : mmPx(2);
  dragStart = p;
  dragOffset = { x: 0, y: 0 };
});

canvas.addEventListener('pointermove', (e) => {
  if (!data || mapScale <= 0) return;
  const p = eventPos(e);
  if (touches.has(e.pointerId)) touches.set(e.pointerId, p);
  if (pinch) { if (touches.size >= 2) movePinch(); return; }
  if (e.pointerType === 'mouse') canvas.classList.toggle('legendRow', !dragging && legendRowAt(p) >= 0);
  if (dragging) {
    const dx = p.x - dragStart.x, dy = p.y - dragStart.y;
    if (!dragMoved && (Math.abs(dx) > dragSlop || Math.abs(dy) > dragSlop)) {
      dragMoved = true;
      canvas.classList.add('move');
    }
    if (dragMoved) {
      dragOffset = { x: Math.round(dx), y: Math.round(dy) };
      invalidate();
    }
  }
  if (zoomWindowMode && zoomCornerSet) {
    zoomMouse = p;
    invalidate();
  }
  if (measureMode && measurePoints.length > 0 && e.pointerType === 'mouse') {   // With a mouse, the rubber band follows it.
    measureMouse = p;
    invalidate();
  }
  if (!idMode) {
    const ll = screenToLatLon({ x: p.x - dragOffset.x, y: p.y - dragOffset.y });
    ui.coords.textContent = `Lat ${ll.lat.toFixed(6)}  Lon ${ll.lon.toFixed(6)}`;
  }
});

function pointerEnd(e, cancelled) {
  touches.delete(e.pointerId);
  if (pinch) { if (touches.size < 2) endPinch(); return true; }
  if (pinchEnded) { if (touches.size === 0) pinchEnded = false; endDrag(); return true; }
  if (cancelled) { endDrag(); return true; }
  return false;
}

canvas.addEventListener('pointerup', (e) => {
  if (pointerEnd(e, false) || !data) { legendClick = -1; return; }
  const p = eventPos(e);
  if (legendClick >= 0) {                // Lifted on the same legend row: a tap on it.
    const row = legendClick;
    legendClick = -1;
    if (e.button === 0 && legendRowAt(p) === row) toggleLayer(row);
    return;
  }
  if (zoomWindowMode) {
    // Right-click, or letting go after dragging a box (a tap only sets the first corner).
    if (e.button === 2) zoomWindowClick(2, p, 3 * dpr);
    else if (e.button === 0 && zoomCornerSet) zoomWindowClick(2, p, mmPx(3));
  } else if (e.button === 0) {
    endDrag();
    if (lastDragMoved) {
      if (following) setStatus('Following is paused.  Tap the round location button to follow again.');
      return;
    }
    if (measureMode) addMeasurePoint(p);
    else if (routeMode) routeClick(p);
    else if (copyMode) copyLatLonAt(p);
    else if (markupMode) markupClick(p);
    else if (idMode) { if (!idBusy) identify(p); }
    else if (lastTap && e.timeStamp - lastTap.t < DOUBLE_TAP_MS && dist(lastTap, p) < mmPx(DOUBLE_TAP_MM)) {
      lastTap = null;
      zoomAbout(p, zoomFactor * 2);         // Double-tap: zoom in on that place.
    } else {
      lastTap = { t: e.timeStamp, x: p.x, y: p.y };
    }
  } else if (e.button === 2 && measureMode) {
    finishMeasurement();                // Right-click finishes the measurement, as Done.
  } else if (e.button === 2 && routeMode) {
    finishRoute();                      // Right-click finishes the route, as Done.
  }
});
canvas.addEventListener('pointercancel', (e) => { legendClick = -1; pointerEnd(e, true); });
canvas.addEventListener('lostpointercapture', endDrag);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
// Distance, Area: the rubber-band line goes when the mouse leaves the map.
canvas.addEventListener('pointerleave', () => {
  if (measureMouse) { measureMouse = null; invalidate(); }
});

function endDrag() {
  if (!dragging) return;
  dragging = false;
  lastDragMoved = dragMoved;
  dragMoved = false;
  canvas.classList.remove('move');
  const d = dragOffset;
  dragOffset = { x: 0, y: 0 };
  if (d.x !== 0 || d.y !== 0) {
    centerLon -= d.x / (cosLat * mapScale);
    centerLat += d.y / mapScale;
    recordView();
  }
  invalidate();
}

// Each wheel notch forward zooms in (x2), back zooms out; the point under the mouse becomes the
// center of the zoomed map.  Touchpads send less than a notch at a time, so movement adds up.
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (!data || mapScale <= 0) return;
  const unit = e.deltaMode === 1 ? 100 / 3 : e.deltaMode === 2 ? 300 : 1;
  wheelDelta -= e.deltaY * unit;
  const n = wheelDelta / 100;                       // A notch can arrive as 99.9999997 on scaled displays.
  const notches = Math.trunc(n + Math.sign(n) * 0.001);
  if (notches === 0) return;
  wheelDelta -= notches * 100;
  const newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoomFactor * 2 ** notches));
  if (newZoom === zoomFactor) return;
  const ll = screenToLatLon(eventPos(e));
  centerLon = ll.lon;
  centerLat = ll.lat;
  followZoomed();
  setZoom(newZoom);
}, { passive: false });

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return;
  if (!ui.toolsMenu.hidden) closeToolsMenu();
  else if (!ui.bmMenu.hidden) closeBookmarkMenu();
  else if (idMode) setIdMode(false);
  else if (copyMode) setCopyMode(false);
  else if (markupMode) setMarkupMode(false);
  else if (measureMode) setMeasureMode(false);
  else if (zoomWindowMode) setZoomWindowMode(false);
  else if (dragMode) setDragMode(false);
  else if (routeMode || routeLegs.length || routeStart || !ui.routeBox.hidden) { setRouteMode(false); clearRoute(); }
  else if (found) clearFound();
  else if (goTo) { goTo = null; invalidate(); }          // Lat, Lon dot.
  else if (following) stopFollow();
  else if (myLocation) { myLocation = null; invalidate(); }   // Show my location dot.
  else return;
  e.preventDefault();
});

// ---- Buttons ----
ui.full.onclick = showFullExtent;
ui.zoomIn.onclick = () => setZoom(zoomFactor * 2);
ui.zoomOut.onclick = () => setZoom(zoomFactor / 2);
ui.zoomWindow.onclick = () => { if (data) setZoomWindowMode(!zoomWindowMode); };
ui.drag.onclick = () => { if (data) setDragMode(!dragMode); };
ui.prev.onclick = () => stepView(-1);
ui.next.onclick = () => stepView(1);
for (const b of ui.pans) {
  const [dx, dy] = b.dataset.pan.split(',').map(Number);
  b.onclick = () => pan(dx, dy);
}
ui.id.onclick = () => { closeToolsMenu(); if (data && !idBusy) setIdMode(!idMode); };
ui.measure.onclick = () => toggleMeasure(false);
ui.area.onclick = () => toggleMeasure(true);
ui.latLon.onclick = askLatLon;
ui.copyLatLon.onclick = () => { closeToolsMenu(); if (data) setCopyMode(!copyMode); };
ui.route.onclick = () => { closeToolsMenu(); toggleRoute(); };
// Done (on the map) finishes the measurement or route and keeps the tool on (the next tap starts a
// new one); End turns Distance, Area or Route off.  A route stays on the map until its ✕ is tapped.
ui.measureDone.onclick = () => { if (markupMode) { markupFinishLine(); return; } if (measureMode) finishMeasurement(); if (routeMode) finishRoute(); };
ui.measureEnd.onclick = () => { if (measureMode) setMeasureMode(false); if (routeMode) setRouteMode(false); };
ui.routeClear.onclick = () => clearRoute();
$('btnHelp').onclick = () => { closeToolsMenu(); showMessage('How to use DrawMap Phone', HELP_TEXT); };

// Choosing a tool (Window, Drag, or a tool in the Tools list) ends the other tools; its own tap
// (handled first) turned it on or off.  Zoom, pan, Prev, Next, Show my location, Follow my location, Launch Google Map,
// Manage Bookmarks (it only moves the map) and the help do not.
$('toolbar').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || b === ui.tools) return;
  const notTools = [ui.google, ui.bookmarks, $('btnLocateMenu'), $('btnFollow'), $('btnHelp')];
  if (b === ui.zoomWindow || b === ui.drag || (b.closest('#toolsMenu') && !notTools.includes(b))) endOtherTools(b);
});

/** End every tool except keep's (the toolbar button or Tools item just chosen). */
function endOtherTools(keep) {
  if (idMode && keep !== ui.id) setIdMode(false);
  if (dragMode && keep !== ui.drag) setDragMode(false);
  if (zoomWindowMode && keep !== ui.zoomWindow) setZoomWindowMode(false);
  if (measureMode && keep !== (measureArea ? ui.area : ui.measure)) setMeasureMode(false);
  if (routeMode && keep !== ui.route) setRouteMode(false);
  if (copyMode && keep !== ui.copyLatLon) setCopyMode(false);
  if (markupMode && keep !== ui.markups) setMarkupMode(false);
}

// ---- Last view (restored at the next visit) ----
/** The map area on the screen as [minLon, minLat, maxLon, maxLat], or null. */
function visibleArea() {
  if (!data || mapScale <= 0 || W < 2 || H < 2) return null;
  const a = screenToLatLon({ x: 0, y: 0 }), c = screenToLatLon({ x: W, y: H });
  return [Math.min(a.lon, c.lon), Math.min(a.lat, c.lat), Math.max(a.lon, c.lon), Math.max(a.lat, c.lat)];
}

function saveLastView() {
  clearTimeout(lastViewTimer);
  const v = visibleArea();
  if (!v || !lastViewKey) return;
  const text = JSON.stringify(v);
  if (text === lastViewSaved) return;
  try {
    localStorage.setItem(lastViewKey, text);
    lastViewSaved = text;
  } catch {
    // The next visit shows the whole map instead.
  }
}

/** Save the view a moment after it stops changing (called by each paint). */
function scheduleSaveLastView() {
  clearTimeout(lastViewTimer);
  lastViewTimer = setTimeout(saveLastView, 1000);
}
addEventListener('pagehide', saveLastView);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveLastView(); });

/** Show the area saved at the last visit, as large as it fits (like a bookmark), if it overlaps the frame. */
function restoreLastView() {
  let v;
  try {
    v = JSON.parse(localStorage.getItem(lastViewKey) || 'null');
  } catch {
    return;
  }
  lastViewSaved = '';
  if (!Array.isArray(v) || v.length !== 4 || !v.every(Number.isFinite)) return;
  const [minLon, minLat, maxLon, maxLat] = v, f = data.searchBox;
  if (maxLon <= minLon || maxLat <= minLat || minLon > f.maxX || maxLon < f.minX || minLat > f.maxY || maxLat < f.minY) return;
  fitCanvas();
  computeTransform(W, H);
  const w = (maxLon - minLon) * cosLat * mapScale, h = (maxLat - minLat) * mapScale;
  if (!(w > 0 && h > 0)) return;
  centerLon = (minLon + maxLon) / 2;
  centerLat = (minLat + maxLat) / 2;
  setZoom(zoomFactor * Math.min(W / w, H / h));
}

// ---- Layers on and off (legend check boxes) ----
const layerKey = (lc) => lc.shapePath.split(/[\\/]/).pop().toLowerCase();

/** The saved settings of this data folder: {shape file name: true (on) / false (off)}. */
function readLayerSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(layersKey) || '{}');
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch {
    return {};                          // Every layer on rather than no map.
  }
}

/** Every layer on, except those saved as off. */
function loadLayerVisibility() {
  const saved = readLayerSettings();
  layerVisible = cfg.layers.map((lc) => saved[layerKey(lc)] !== false);
}

/** Save this configuration's layers; settings of Shape files not in it are kept. */
function saveLayerVisibility() {
  const saved = readLayerSettings();
  cfg.layers.forEach((lc, k) => { saved[layerKey(lc)] = layerVisible[k]; });
  try {
    localStorage.setItem(layersKey, JSON.stringify(saved));
  } catch (err) {
    showMessage('Legend', 'The layer settings could not be saved in this browser: ' + err.message);
  }
}

function isLayerVisible(k) {
  return k >= layerVisible.length || layerVisible[k];
}

/** The layer whose legend row is at canvas position p, or -1. */
function legendRowAt(p) {
  return legendRows.findIndex((r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);
}

/** Turn layer k off or on, save the choice, and redraw the map. */
function toggleLayer(k) {
  if (k < 0 || k >= layerVisible.length) return;
  layerVisible[k] = !layerVisible[k];
  if (!layerVisible[k] && highlight && highlight.layerIndex === k) highlight = null;
  saveLayerVisibility();
  const lc = cfg.layers[k];
  setStatus(`${lc.name} (${lc.shapePath.split(/[\\/]/).pop().replace(/\.shp$/i, '')}) ${layerVisible[k] ? 'shown' : 'hidden'}.`);
  invalidate();
}

/** A check box at (x, y): white square, dark border, and a check mark if checked. */
function drawCheckBox(x, y, size, checked) {
  ctx.fillStyle = '#fff';
  ctx.fillRect(x, y, size, size);
  ctx.strokeStyle = 'rgb(80,80,80)';
  ctx.lineWidth = Math.max(1, Math.round(dpr));
  ctx.strokeRect(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, size - ctx.lineWidth, size - ctx.lineWidth);
  if (!checked) return;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = Math.max(1.5 * dpr, size / 7);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x + size * 0.22, y + size * 0.52);
  ctx.lineTo(x + size * 0.42, y + size * 0.72);
  ctx.lineTo(x + size * 0.78, y + size * 0.28);
  ctx.stroke();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
}

// ---- Bookmarks ----
// Map views the user chose to save under a name.  Each is the visible map area in Lat/Lon, kept in
// this browser's local storage (one list per data folder) so they last from one visit to the next.

function loadBookmarks() {
  try {
    const list = JSON.parse(localStorage.getItem(bookmarkKey) || '[]');
    return Array.isArray(list) ? list.filter((b) => b && typeof b.name === 'string' &&
      [b.minLon, b.minLat, b.maxLon, b.maxLat].every(Number.isFinite) && b.maxLon > b.minLon && b.maxLat > b.minLat) : [];
  } catch {
    return [];
  }
}

function saveBookmarks(list) {
  try {
    localStorage.setItem(bookmarkKey, JSON.stringify(list));
    return true;
  } catch (err) {
    showMessage('Bookmarks', 'The bookmarks could not be saved in this browser: ' + err.message);
    return false;
  }
}

function closeBookmarkMenu() {
  ui.bmMenu.hidden = true;
  ui.bookmarks.setAttribute('aria-expanded', 'false');
}

/** The Bookmarks list: New..., then the saved names A-Z (click to zoom; x deletes, after a second click). */
function openBookmarkMenu() {
  const menu = ui.bmMenu;
  menu.textContent = '';
  const add = (tag, props) => menu.appendChild(Object.assign(document.createElement(tag), props));
  add('button', { className: 'bmNew', type: 'button', textContent: 'New…', title: 'Save the map view now on the screen under a name',
    onclick: () => { closeBookmarkMenu(); newBookmark(); } });
  add('hr', {});
  const list = loadBookmarks().sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  if (list.length === 0) add('div', { className: 'bmEmpty', textContent: '(no bookmarks saved yet)' });
  for (const bm of list) {
    const row = add('div', { className: 'bmRow' });
    row.append(
      Object.assign(document.createElement('button'), { className: 'bmName', type: 'button', textContent: bm.name, title: 'Zoom to this view',
        onclick: () => { closeBookmarkMenu(); zoomToBookmark(bm); } }),
      Object.assign(document.createElement('button'), { className: 'bmDel', type: 'button', textContent: '✕', title: 'Delete this bookmark',
        onclick: (e) => {
          const del = e.currentTarget;
          if (!del.classList.contains('confirm')) {           // First click: ask.
            del.classList.add('confirm');
            del.textContent = 'Delete?';
            return;
          }
          if (saveBookmarks(loadBookmarks().filter((b) => b.name !== bm.name))) setStatus(`Bookmark "${bm.name}" deleted.`);
          openBookmarkMenu();
        } }));
  }
  menu.hidden = false;
  ui.bookmarks.setAttribute('aria-expanded', 'true');
}

function newBookmark() {
  if (!data || mapScale <= 0) return;
  const dlg = $('bmDlg'), input = $('bmName'), note = $('bmNote'), save = $('bmSave');
  input.value = '';
  note.textContent = '';
  save.textContent = 'Save';
  let replaceName = null;               // Set once the user has been told the name is taken.
  input.oninput = () => { replaceName = null; note.textContent = ''; save.textContent = 'Save'; };
  save.onclick = (e) => {
    const name = input.value.trim();
    if (!name) { e.preventDefault(); note.textContent = 'Type a name.'; return; }
    const taken = loadBookmarks().find((b) => b.name.toUpperCase() === name.toUpperCase());
    if (taken && replaceName !== taken.name) {
      e.preventDefault();
      replaceName = taken.name;
      note.textContent = `There is already a bookmark "${taken.name}". Click Replace to save this view in its place.`;
      save.textContent = 'Replace';
    }
  };
  dlg.onclose = () => {
    if (dlg.returnValue !== 'ok') return;
    const name = input.value.trim();
    if (!name) return;
    computeTransform(W, H);
    const a = screenToLatLon({ x: 0, y: 0 }), c = screenToLatLon({ x: W, y: H });
    const list = loadBookmarks().filter((b) => b.name.toUpperCase() !== name.toUpperCase());
    list.push({ name, minLon: Math.min(a.lon, c.lon), minLat: Math.min(a.lat, c.lat), maxLon: Math.max(a.lon, c.lon), maxLat: Math.max(a.lat, c.lat) });
    if (saveBookmarks(list)) setStatus(`Bookmark "${name}" saved.`);
  };
  $('bmCancel').onclick = () => dlg.close('cancel');   // Not a submit button, so Enter saves.
  dlg.returnValue = '';
  dlg.showModal();
  input.focus();
}

/** Show the bookmark's area, as large as it fits in the map. */
function zoomToBookmark(bm) {
  if (!data) return;
  computeTransform(W, H);
  const w = (bm.maxLon - bm.minLon) * cosLat * mapScale, h = (bm.maxLat - bm.minLat) * mapScale;   // Its size now, in pixels.
  if (!(w > 0 && h > 0)) return;
  centerLon = (bm.minLon + bm.maxLon) / 2;
  centerLat = (bm.minLat + bm.maxLat) / 2;
  setZoom(zoomFactor * Math.min(W / w, H / h));
  setStatus(`Bookmark "${bm.name}"`);
}

// ======================================================================================
// Manage Markups: points and lines the user draws on the map, each with a text.  Tools >
// Manage Markups opens a small panel with the list and New and Delete buttons.  New asks
// Point or Line and the text; then a point is one click on the map, a line is clicks for its
// points and a right-click to finish (Esc cancels).  A click on an entry recenters the map on
// that markup at the map scale it was made at.  Every markup is drawn in magenta with its text.
// They are kept in this browser's local storage, one list per data folder, as
// {text, line, pts: [[lon, lat], ...], mpp} (mpp: meters per CSS pixel when it was made).
const MARKUP_COLOR = 'rgb(200,0,200)';
let markupMode = false, markupDraft = null, markupSelected = null, markupPanelWasOpen = false;
const MARKUP_POINT_PROMPT = 'New markup point: tap the spot on the map.';
const MARKUP_LINE_PROMPT = 'New markup line: tap its points, then tap Done.';

function loadMarkups() {
  try {
    const list = JSON.parse(localStorage.getItem(markupKey) || '[]');
    return Array.isArray(list) ? list.filter((m) => m && typeof m.text === 'string' && Array.isArray(m.pts) &&
      m.pts.length >= (m.line ? 2 : 1) && m.pts.every((p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))) : [];
  } catch {
    return [];
  }
}

function saveMarkups(list) {
  try {
    localStorage.setItem(markupKey, JSON.stringify(list));
    return true;
  } catch (err) {
    showMessage('Markups', 'The markups could not be saved in this browser: ' + err.message);
    return false;
  }
}

let markupCache = null;                 // The saved list, for drawing (re-read after each change).
function markupList() {
  if (!markupCache) markupCache = loadMarkups();
  return markupCache;
}

function markupLabel(m) {
  return `${m.text}   (${m.line ? `line, ${m.pts.length} points` : 'point'})`;
}

function sameMarkup(a, b) {
  return a && b && a.text === b.text && a.line === b.line && JSON.stringify(a.pts) === JSON.stringify(b.pts);
}

/** The panel: the markups A-Z (click to go there), New and Delete. */
function openMarkupsPanel() {
  if (!data) return;
  closeToolsMenu();
  $('mkPanel').hidden = false;
  fillMarkupsPanel();
  placeMarkupsPanel();
}

// The panel opens in the center of the screen the first time; the user can move it by its title
// bar (mouse or finger), and it opens again where it was left.
let mkPanelPos = null;
function placeMarkupsPanel() {
  const panel = $('mkPanel'), r = panel.getBoundingClientRect();
  const x = mkPanelPos ? mkPanelPos.x : (innerWidth - r.width) / 2, y = mkPanelPos ? mkPanelPos.y : (innerHeight - r.height) / 2;
  panel.style.left = Math.round(Math.max(0, Math.min(x, innerWidth - r.width))) + 'px';
  panel.style.top = Math.round(Math.max(0, Math.min(y, innerHeight - r.height))) + 'px';
}
(() => {
  const head = document.querySelector('#mkPanel .mkHead');
  let grab = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    const r = $('mkPanel').getBoundingClientRect();
    grab = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    head.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  head.addEventListener('pointermove', (e) => {
    if (!grab) return;
    mkPanelPos = { x: e.clientX - grab.dx, y: e.clientY - grab.dy };
    placeMarkupsPanel();
  });
  const end = () => { grab = null; };
  head.addEventListener('pointerup', end);
  head.addEventListener('pointercancel', end);
})();
function fillMarkupsPanel() {
  const box = $('mkList');
  box.textContent = '';
  const list = markupList().slice().sort((a, b) => a.text.localeCompare(b.text, undefined, { sensitivity: 'base' }));
  if (list.length === 0) box.appendChild(Object.assign(document.createElement('div'), { className: 'mkEmpty', textContent: '(no markups yet: New… makes one)' }));
  if (!list.some((m) => sameMarkup(m, markupSelected))) markupSelected = null;
  for (const m of list) {
    box.appendChild(Object.assign(document.createElement('button'), {
      type: 'button', className: 'mkRow' + (sameMarkup(m, markupSelected) ? ' selected' : ''), textContent: markupLabel(m),
      title: 'Go to this markup', onclick: () => { markupSelected = m; fillMarkupsPanel(); goToMarkup(m); } }));
  }
  $('mkDelete').disabled = !markupSelected;
}

function newMarkup() {
  if (!data || mapScale <= 0) return;
  const dlg = $('mkDlg'), input = $('mkText'), note = $('mkNote');
  input.value = '';
  note.textContent = '';
  $('mkPoint').checked = true;
  input.onkeydown = (e) => e.stopPropagation();          // Typing here is not a map shortcut.
  // OK starts the tool itself (not through the dialog's close event).
  $('mkOk').onclick = (e) => {
    e.preventDefault();
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (!text) { note.textContent = 'Type a text for the markup.'; return; }
    const line = $('mkLine').checked;
    dlg.close('ok');
    markupDraft = { text, line, pts: [], mpp: 0 };
    setMarkupMode(true);
  };
  $('mkCancel').onclick = () => dlg.close('cancel');
  dlg.showModal();
  input.focus();
}

function setMarkupMode(on) {
  if (on && dragMode) setDragMode(false);
  if (on && idMode) setIdMode(false);
  if (on && measureMode) setMeasureMode(false);
  if (on && zoomWindowMode) setZoomWindowMode(false);
  if (on && routeMode) setRouteMode(false);
  if (on && copyMode) setCopyMode(false);
  markupMode = on;
  if (!on) markupDraft = null;
  // The panel would cover the map on a phone: hidden while drawing, back afterwards.
  if (on) { markupPanelWasOpen = !$('mkPanel').hidden; $('mkPanel').hidden = true; }
  else if (markupPanelWasOpen) { markupPanelWasOpen = false; $('mkPanel').hidden = false; fillMarkupsPanel(); }
  ui.measureDone.hidden = !(measureMode || routeMode || (on && markupDraft.line));
  showPrompt(on ? (markupDraft.line ? MARKUP_LINE_PROMPT : MARKUP_POINT_PROMPT) : '');
  setCursor();
  invalidate();
}

/** A click on the map while making a markup. */
function markupClick(p) {
  if (!markupDraft || mapScale <= 0) return;
  const ll = screenToLatLon(p);
  markupDraft.pts.push([ll.lon, ll.lat]);
  if (markupDraft.line) invalidate();
  else finishMarkup();
}

/** Done: finish a line (it needs two points). */
function markupFinishLine() {
  if (!markupDraft || !markupDraft.line) return;
  if (markupDraft.pts.length < 2) { setStatus('A markup line needs at least two points; tap more points.'); return; }
  finishMarkup();
}

function finishMarkup() {
  const m = markupDraft;
  m.mpp = metersPerPixel() * dpr;                         // Per CSS pixel.
  const list = loadMarkups();
  list.push(m);
  const saved = saveMarkups(list);
  markupCache = null;
  markupSelected = m;
  setMarkupMode(false);
  if (saved) setStatus(`Markup "${m.text}" saved.`);
  if (!$('mkPanel').hidden) fillMarkupsPanel();
  invalidate();
}

/** Center the map on the markup (a line: the middle of its extent) at the scale it was made at. */
function goToMarkup(m) {
  if (!data || mapScale <= 0) return;
  if (markupMode) setMarkupMode(false);
  const lons = m.pts.map((p) => p[0]), lats = m.pts.map((p) => p[1]);
  centerLon = (Math.min(...lons) + Math.max(...lons)) / 2;
  centerLat = (Math.min(...lats) + Math.max(...lats)) / 2;
  computeTransform(W, H);
  const now = metersPerPixel() * dpr;
  setZoom(now > 0 && m.mpp > 0 ? zoomFactor * now / m.mpp : zoomFactor);
  setStatus(`Markup "${m.text}"`);
}

function deleteMarkup() {
  const m = markupSelected;
  if (!m || !confirm(`Delete the markup "${m.text}"?`)) return;
  if (saveMarkups(loadMarkups().filter((x) => !sameMarkup(x, m)))) setStatus(`Markup "${m.text}" deleted.`);
  markupCache = null;
  markupSelected = null;
  fillMarkupsPanel();
  invalidate();
}

function drawMarkups() {
  const list = markupList();
  if (list.length === 0 && !markupDraft) return;
  ctx.save();
  ctx.font = `bold ${12 * dpr}px "Segoe UI", system-ui, sans-serif`;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const m of list) drawOneMarkup(m);
  if (markupDraft && markupDraft.pts.length > 0) drawOneMarkup(markupDraft);
  ctx.restore();
}

function drawOneMarkup(m) {
  const pts = m.pts.map((p) => { const s = toScreen(p[0], p[1]); return { x: s.x + dragOffset.x, y: s.y + dragOffset.y }; });
  const r = 5 * dpr;
  let at = pts[0];
  if (m.line && pts.length >= 2) {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) ctx.lineTo(p.x, p.y);
    ctx.strokeStyle = MARKUP_COLOR;
    ctx.lineWidth = 3 * dpr;
    ctx.stroke();
    at = midwayAlong(pts);
  } else {
    for (const p of pts) {                                // A point, or the first point of a line being drawn.
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r, r, 0, 0, 2 * Math.PI);
      ctx.fillStyle = MARKUP_COLOR;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2 * dpr;
      ctx.stroke();
    }
  }
  // The text to the right of the point (or of the middle of the line), with a white halo.
  const x = at.x + r + 4 * dpr, y = at.y + 4 * dpr;
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 4 * dpr;
  ctx.strokeText(m.text, x, y);
  ctx.fillStyle = MARKUP_COLOR;
  ctx.fillText(m.text, x, y);
}

/** The point halfway along a polyline (by length on the screen). */
function midwayAlong(pts) {
  let total = 0;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  let run = 0;
  for (let i = 1; i < pts.length; i++) {
    const seg = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    if (seg > 0 && run + seg >= total / 2) {
      const t = (total / 2 - run) / seg;
      return { x: pts[i - 1].x + t * (pts[i].x - pts[i - 1].x), y: pts[i - 1].y + t * (pts[i].y - pts[i - 1].y) };
    }
    run += seg;
  }
  return pts[0];
}


// ---- Show my location: the round button at the lower right ----
// Asks the phone for its position (the browser asks the user's permission the first time), then
// centers the map there with a blue dot and a pale circle for the accuracy.  If the map is zoomed
// far out it zooms in to street level.  Another tap updates the position.
const LOCATE_METERS_PER_PX = 1.5;      // Street level, per CSS pixel.
let locating = false;

function showMyLocation() {
  if (!data || locating) return;
  if (following) { resumeFollow(); return; }
  if (!navigator.geolocation || !window.isSecureContext) {
    showMessage('Show my location', 'This browser cannot give your location to this page.');
    return;
  }
  locating = true;
  $('btnLocate').classList.add('busy');
  setStatus('Finding your location…');
  navigator.geolocation.getCurrentPosition((pos) => {
    locating = false;
    showFollowState();
    if (following) return;                                 // Follow my location was turned on meanwhile.
    const lat = pos.coords.latitude, lon = pos.coords.longitude, accuracy = pos.coords.accuracy || 0;
    const box = data.searchBox;
    if (!(lon >= box.minX && lon <= box.maxX && lat >= box.minY && lat <= box.maxY)) {
      myLocation = null;
      invalidate();
      setStatus(`Your location (Lat ${lat.toFixed(6)}  Lon ${lon.toFixed(6)}) is outside this map.`);
      showMessage('Show my location', 'You are outside the area of this map, so the map was not moved.');
      return;
    }
    myLocation = { lat, lon, accuracy };
    centerLon = lon;
    centerLat = lat;
    computeTransform(W, H);
    const now = metersPerPixel() * dpr;
    setZoom(now > LOCATE_METERS_PER_PX * 2 ? zoomFactor * now / LOCATE_METERS_PER_PX : zoomFactor);
    setStatus(`Your location:  Lat ${lat.toFixed(6)}  Lon ${lon.toFixed(6)}  (within about ${Math.round(accuracy / 0.3048).toLocaleString()} ft)`);
  }, (err) => {
    locating = false;
    showFollowState();
    if (following) return;
    setStatus('Your location was not found.');
    showMessage('Show my location', locationErrorText(err));
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 });
}

function locationErrorText(err) {
  return err.code === 1
    ? 'This page may not use your location.  To allow it, turn on Location for this site in the browser settings (and Location Services for the browser in the phone settings).'
    : err.code === 3 ? 'The phone did not find your location in time.  Try again, outdoors if you can.'
      : 'The phone could not find your location: ' + err.message;
}

function drawMyLocation() {
  if (!myLocation) return;
  const s = toScreen(myLocation.lon, myLocation.lat), x = s.x + dragOffset.x, y = s.y + dragOffset.y;
  const mpp = metersPerPixel(), r = 7 * dpr;
  const ra = mpp > 0 ? myLocation.accuracy / mpp : 0;      // The accuracy circle, in device pixels.
  if (ra > r) {
    ctx.beginPath();
    ctx.ellipse(x, y, ra, ra, 0, 0, 2 * Math.PI);
    ctx.fillStyle = 'rgba(30,120,255,0.15)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,120,255,0.5)';
    ctx.lineWidth = dpr;
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(x, y, r, r, 0, 0, 2 * Math.PI);
  ctx.fillStyle = 'rgb(30,120,255)';
  ctx.fill();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2.5 * dpr;
  ctx.stroke();
}
$('btnLocate').onclick = showMyLocation;
$('btnLocateMenu').onclick = () => { closeToolsMenu(); showMyLocation(); };

// ---- Follow my location: keeps the map centered on the phone as it moves ----
// The browser reports each new position (watchPosition): the blue dot moves at once, and every
// FOLLOW_MS the map is centered on it at the scale on the screen.  Anything that moves the map
// elsewhere (a drag, Find, a bookmark...) pauses it, so the map does not jump back; the round button
// resumes.  Zooming does not pause it.  The position is used only in this page; it is not sent.
const FOLLOW_MS = 3000;
const FOLLOW_MIN_METERS = 4;          // GPS wanders by a few feet when standing still: do not move the map for that.
let following = false, followPaused = false;
let followWatch = null, followTimer = 0;
let followFix = null;                 // The last position inside the map {lat, lon}, or null.
let followCenter = null;              // The map center Follow has set; another center means the map was moved.
let wakeLock = null;                  // Keeps the screen on while following (if the browser can).

function toggleFollow() {
  if (!data) return;
  if (following) { stopFollow(); setStatus('Follow my location is off.'); return; }
  if (!navigator.geolocation || !window.isSecureContext) {
    showMessage('Follow my location', 'This browser cannot give your location to this page.');
    return;
  }
  following = true;
  followPaused = false;
  followFix = null;
  followCenter = null;
  setStatus('Finding your location…');
  watchLocation();
  followTimer = setInterval(followStep, FOLLOW_MS);
  keepScreenOn();
  showFollowState();
}

function stopFollow() {
  if (!following) return;
  following = false;
  followPaused = false;
  navigator.geolocation.clearWatch(followWatch);
  clearInterval(followTimer);
  if (wakeLock) wakeLock.release().catch(() => {});
  wakeLock = null;
  showFollowState();
}

function showFollowState() {
  const b = $('btnLocate');
  $('btnFollow').setAttribute('aria-pressed', String(following));
  b.classList.toggle('follow', following && !followPaused);
  b.classList.toggle('followPaused', following && followPaused);
  b.classList.toggle('busy', locating || (following && !followFix));
  b.title = following && followPaused ? 'Follow my location again' : 'Show my location';
  b.setAttribute('aria-label', b.title);
}

function watchLocation() {
  if (followWatch !== null) navigator.geolocation.clearWatch(followWatch);
  followWatch = navigator.geolocation.watchPosition(followPosition, (err) => {
    if (!following) return;
    if (err.code !== 1) {                                  // No position for now: the phone keeps trying.
      setStatus('Follow my location: waiting for the phone to find your location…');
      return;
    }
    stopFollow();
    setStatus('Your location was not found.');
    showMessage('Follow my location', locationErrorText(err));
  }, { enableHighAccuracy: true, timeout: 20000, maximumAge: 2000 });
}

function followPosition(pos) {
  if (!following || !data) return;
  const lat = pos.coords.latitude, lon = pos.coords.longitude, box = data.searchBox;
  const first = !followFix;
  if (!(lon >= box.minX && lon <= box.maxX && lat >= box.minY && lat <= box.maxY)) {
    myLocation = null;
    invalidate();
    if (first) {
      stopFollow();
      showMessage('Follow my location', 'You are outside the area of this map, so the map was not moved.');
    }
    setStatus('Your location is outside this map.');
    return;
  }
  followFix = { lat, lon };
  myLocation = { lat, lon, accuracy: pos.coords.accuracy || 0 };
  invalidate();
  if (first) {
    showFollowState();
    if (!followPaused) setStatus('Following your location.  Drag the map to pause.');
    followStep();
  }
}

/** Center the map on the last position, unless it is paused, hardly moved, or a finger is on the map. */
function followStep() {
  if (!following || !data || !followFix || mapScale <= 0) return;
  checkFollowMoved();
  if (followPaused || dragging || pinch || touches.size > 0 || zoomCornerSet) return;
  const meters = Math.hypot(followFix.lat - centerLat, (followFix.lon - centerLon) * cosLat) * 111320;
  if (followCenter && meters < FOLLOW_MIN_METERS) return;
  // One entry in the Prev list for the whole trip: the entry moves along with the map.
  const v = viewHistory[viewIndex];
  const same = v && followCenter && v.lon === followCenter.lon && v.lat === followCenter.lat;
  centerLon = followFix.lon;
  centerLat = followFix.lat;
  followCenter = { lon: centerLon, lat: centerLat };
  if (same) { v.lon = centerLon; v.lat = centerLat; } else recordView();
  invalidate();
}

/** Pause if the map was moved away from the center set by followStep (called by each paint). */
function checkFollowMoved() {
  if (!following || followPaused || !followCenter || dragging || pinch) return;
  if (centerLon === followCenter.lon && centerLat === followCenter.lat) return;
  followPaused = true;
  showFollowState();
}

/** After a pinch, double-tap or wheel zoom, which also shift the center: that is not a move. */
function followZoomed() {
  if (following && !followPaused && followCenter) followCenter = { lon: centerLon, lat: centerLat };
}

/** The round button (or Show my location) while following: center now, and go on following. */
function resumeFollow() {
  followPaused = false;
  followCenter = null;
  showFollowState();
  setStatus(followFix ? 'Following your location.  Drag the map to pause.' : 'Finding your location…');
  followStep();
}

/** Ask the phone not to turn its screen off: a page gets no positions while the phone is locked. */
async function keepScreenOn() {
  if (!navigator.wakeLock || wakeLock) return;
  try {
    const lock = await navigator.wakeLock.request('screen');
    if (!following || wakeLock) { lock.release().catch(() => {}); return; }
    wakeLock = lock;
    lock.addEventListener('release', () => { if (wakeLock === lock) wakeLock = null; });
  } catch { /* Not allowed now (e.g. battery saver): following works while the screen is on. */ }
}

// Back from another app or the lock screen: the browser has dropped the screen lock and may have
// stopped reporting positions.
document.addEventListener('visibilitychange', () => {
  if (!following || document.visibilityState !== 'visible') return;
  watchLocation();
  keepScreenOn();
});
$('btnFollow').onclick = () => { closeToolsMenu(); toggleFollow(); };

// ---- Tools: the drop-down list of Find, Route, Measure, Bookmarks, Markups and the help ----
function openToolsMenu() {
  closeBookmarkMenu();
  ui.toolsMenu.hidden = false;
  ui.tools.setAttribute('aria-expanded', 'true');
}
function closeToolsMenu() {
  ui.toolsMenu.hidden = true;
  ui.tools.setAttribute('aria-expanded', 'false');
}
ui.tools.onclick = () => {
  if (ui.toolsMenu.hidden && ui.bmMenu.hidden) openToolsMenu();
  else { closeToolsMenu(); closeBookmarkMenu(); }
};
// Bookmarks (in the Tools list) replaces the list with the bookmark list.
ui.bookmarks.onclick = () => { if (!data) return; closeToolsMenu(); openBookmarkMenu(); };
ui.markups.onclick = openMarkupsPanel;
$('mkNew').onclick = newMarkup;
$('mkDelete').onclick = deleteMarkup;
$('mkClose').onclick = () => { $('mkPanel').hidden = true; };

/**
 * Launch Google Map: the Google Maps address for the center of this view at about the same scale
 * (the same as DrawMap Web).  Google's zoom level z shows 156543.03392 * cos(lat) / 2^z meters per
 * CSS pixel; Google takes whole levels only, so the nearest one is used (within about 1.4 times).
 */
function googleMapUrl() {
  const mpp = metersPerPixel() * dpr;
  const lat = Math.max(-85, Math.min(85, centerLat));
  let z = mpp > 0 ? Math.log2(156543.03392 * Math.cos(lat * Math.PI / 180) / mpp) : 15;
  z = Math.max(1, Math.min(21, Math.round(z)));
  return `https://www.google.com/maps/@${lat.toFixed(6)},${centerLon.toFixed(6)},${z}z`;
}
ui.google.onclick = () => {
  if (!data) return;
  closeToolsMenu();
  window.open(googleMapUrl(), '_blank', 'noopener');
};
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest('#toolsWrap')) return;
  if (!ui.toolsMenu.hidden) closeToolsMenu();
  if (!ui.bmMenu.hidden) closeBookmarkMenu();
});

async function chooseFolder() {
  if (canPickFolder) {
    let folder;
    try {
      folder = await pickFolder();
    } catch (err) {
      if (err.name !== 'AbortError') showMessage('DrawMap', 'The folder cannot be opened: ' + err.message);
      return;
    }
    await openFolder(folder);
  } else {
    $('folderInput').click();
  }
}
$('btnStartOpen').onclick = chooseFolder;
$('folderInput').onchange = (e) => {
  if (e.target.files.length > 0) openFolder(folderFromFileList(e.target.files));
  e.target.value = '';
};

/** Open a sample data set published with the page (data/<name>/). */
async function openSample(name) {
  let folder;
  try {
    folder = sampleFolder(name);
    await folder.list();
  } catch (err) {
    showMessage('DrawMap', `The sample data "${name}" cannot be opened: ${err.message}`);
    return;
  }
  await openFolder(folder);
}
$('btnSample').onclick = () => openSample('maine');

new ResizeObserver(invalidate).observe($('mapArea'));
window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener?.('change', invalidate);

// ---- Start: reopen the folder of the last visit if the browser allows it. ----
async function start() {
  setZoom(1);
  $('browserNote').hidden = canPickFolder;
  const params = new URLSearchParams(location.search);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (local && params.has('testdata')) {
    const m = await import('./testhooks.js?v=31');
    m.install({ openFolder, request, routeRequest, getState, setView, invalidate });
    return;
  }
  // ?data=<name> opens a sample data set published with the page (e.g. ?data=maine).
  if (params.get('data')) {
    await openSample(params.get('data'));
    return;
  }
  const stored = await storedFolder();
  if (!stored) return;
  if (await stored.granted()) {
    try { await openFolder(await stored.open()); return; } catch { /* Ask with the button below. */ }
  }
  const btn = $('btnReopen');
  btn.textContent = `Open "${stored.name}" again`;
  $('reopenRow').hidden = false;
  btn.onclick = async () => {
    try {
      await openFolder(await stored.open());
    } catch (err) {
      showMessage('DrawMap', err.message);
    }
  };
}

// ---- For the test page (testhooks.js) ----
function getState() {
  return { cfg, data, zoomFactor, centerLon, centerLat, W, H, dpr, mapImageView, renderBusy, symbols: cfg ? symbolsForWorker() : null,
    routeReady, routeMode, routeStart, routeLegs, toScreen: (lon, lat) => toScreen(lon, lat) };
}
function setView(z, lon, lat) {
  if (lon !== undefined) { centerLon = lon; centerLat = lat; }
  setZoom(z);
}

start();
