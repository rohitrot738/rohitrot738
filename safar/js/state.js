const KEY = 'trainlog';
let stations = [], watchId = null, nativeWatcher = null, last = null, state = {};
let loading = false, stationListsLoaded = false, retryAfter = 0, pending = [], latestPosition = null, session = 0;
let nativeFallbackTimer = null, tracking = false;
const ACTIVE_KEY = 'safar-active';
const ROUTE_KEY = 'safar-route'; // the chosen route and its ticks, kept until the user removes them
let wakeLock = null;
let route = null, routeIndex = null, edgeGraph = null, unlinked = [];
let heading = null, headingFrom = null, lastActive = null;
let skipIds = new Set(); // route stations the user unticked: never logged
let viaCount = 0; // via boxes shown so far (up to 3)
// Stations the user added, with their location, and routes made by hand; both kept on the phone. The stations join
// the lists the app ships and downloads (listed) in stations, so search, routes and the log take them like any other.
const MY_STATIONS_KEY = 'safar-my-stations', MY_ROUTES_KEY = 'safar-my-routes', MY_SOURCE = 'Added by you';
const PLACES_KEY = 'safar-station-places';
const PLACE_ACCURACY = 100; // m; a position less accurate than this is offered with a warning
let myStations = readMine(), myRoutes = readMyRoutes(), listed = [], handStops = [], editingMine = null;
// The station lists as read, before the user's changes of location (places) are put on them.
let places = readPlaces(), catalogList = [], osmList = [];
let openStop = null;  // the stop in progress: {start, moved, still, lat, lon}, its place where it began
let leaving = false;  // moved off from a standstill at 2.7 km/h and not yet at 5 km/h
let closed = [];      // visits that only reached a wide ring and left the zone, waiting to be compared
let activeKeys = new Set(); // the stations watched now, by key
let recent = [];      // decided visits {key, enter, exit, ring}, for comparing later ones against
let loggedStops = []; // start times of the stops already written to the log
let log = JSON.parse(localStorage.getItem(KEY) || '[]');
let clockLogOpen = false; // the full-screen clock's log line, opened to its last entries
// Speed monitoring: every fix's speed, as the mean of each 10-second window in km/h ([window start, km/h]), kept
// with the log and cleared with it; at most SPEED_KEEP windows (about two days), the oldest going first.
const SPEED_KEY = 'safar-speed', SPEED_WINDOW = 10000, SPEED_KEEP = 20000;
let speedLog = [];
try {
  const saved = JSON.parse(localStorage.getItem(SPEED_KEY) || '[]');
  if (Array.isArray(saved)) speedLog = saved.filter(s => Array.isArray(s) && s.length === 2 && s.every(Number.isFinite));
} catch (e) { console.warn('Could not read the speed record', e); }
let speedWindow = null, speedDirty = false; // the window being filled ({start, sum, n}); a window begun since saving
const $ = id => document.getElementById(id);
// Station-list status stays off screen unless something went wrong.
function dataStatus(text, problem = false) { const el = $('data-status'); el.textContent = text; el.hidden = !problem; }
// Two screens. The route screen comes first; the main screen (the clock, tracking and the log) opens once there is a
// route, saved or just found, or a journey that was going on when the app was opened again.
// The menu's pages. A page takes the place of the screen it was opened from (screenNow); Back returns to it, and a
// screen shown meanwhile (a route put in use from a page) closes the page. A page opened from another page (the
// Privacy policy from About or Account) returns to that page (pageBack).
const PAGES = ['train', 'history', 'settings', 'profile', 'mine', 'places', 'theme', 'account', 'update', 'about', 'privacy', 'terms', 'licenses'];
let screenNow = 'route', pageBack = null;
function showScreen(name) {
  screenNow = name;
  pageBack = null;
  $('route-screen').hidden = name !== 'route';
  $('main-screen').hidden = name !== 'main';
  for (const page of PAGES) $('page-' + page).hidden = true;
  window.scrollTo?.(0, 0);
}
function openMenu() { $('menu').hidden = false; $('menu-shade').hidden = false; }
function closeMenu() { $('menu').hidden = true; $('menu-shade').hidden = true; }
function openPage(name, from = null) {
  closeMenu();
  pageBack = from;
  $('route-screen').hidden = true;
  $('main-screen').hidden = true;
  for (const page of PAGES) $('page-' + page).hidden = page !== name;
  window.scrollTo?.(0, 0);
}
function closePage() { if (pageBack) openPage(pageBack); else showScreen(screenNow); }
// The phone's Back button: the Android side asks here first. It closes the remark window, the menu, then a page
// (true: done here); otherwise it is the phone's own.
window.safarBack = () => {
  if ($('remark-sheet').hidden === false) { closeRemarkSheet(); return true; }
  if ($('menu').hidden === false) { closeMenu(); return true; }
  if (PAGES.some(page => $('page-' + page).hidden === false)) { closePage(); return true; }
  return false;
};
function hasSavedRoute() {
  try { return Array.isArray(JSON.parse(localStorage.getItem(ROUTE_KEY) || 'null')?.route); } catch (e) { return false; }
}
// The note at the foot of the route's stations on the main screen.
function routeNote(text) {
  $('route-note').textContent = text;
  $('route-note').hidden = !text;
}
const fmt = t => new Date(t).toLocaleTimeString('hi-IN', {hour12:false});

function dist(a, b, c, d) {
  const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r * Math.cos((a + c) * r / 2);
  return 6371000 * Math.hypot(x, y);
}

// What the phone keeps of the user's own stations, station locations and routes, read when the page opens (above)
// and from a file (places.js), and kept only when it makes sense.
function readSaved(key) {
  try {
    const list = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) { console.warn('Not read: ' + key, e); return []; }
}
function goodPlace(lat, lon) {
  return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
}
function readMine() { return cleanMine(readSaved(MY_STATIONS_KEY)); }
function cleanMine(list) {
  return list
    .filter(s => s && typeof s.id === 'string' && s.id.startsWith('MY:') && typeof s.name === 'string' && s.name.trim() && goodPlace(s.lat, s.lon))
    .map(s => ({id: s.id, name: s.name, lat: s.lat, lon: s.lon, source: MY_SOURCE, ...(typeof s.code === 'string' && s.code ? {code: s.code} : {})}));
}
function readPlaces() {
  try { return cleanPlaces(JSON.parse(localStorage.getItem(PLACES_KEY) || '{}')); }
  catch (e) { console.warn('Not read: ' + PLACES_KEY, e); return {}; }
}
function cleanPlaces(saved) {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const kept = {};
  for (const [id, place] of Object.entries(saved)) if (place && goodPlace(place.lat, place.lon)) kept[id] = {lat: place.lat, lon: place.lon};
  return kept;
}
function readMyRoutes() { return cleanRoutes(readSaved(MY_ROUTES_KEY)); }
function cleanRoutes(list) {
  return list
    .filter(r => r && typeof r.name === 'string' && r.name.trim() && Array.isArray(r.ids) && r.ids.length >= 2 && r.ids.every(id => typeof id === 'string'))
    .map(r => ({name: r.name, ids: r.ids}));
}
