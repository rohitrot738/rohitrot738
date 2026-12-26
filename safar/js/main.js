$('start').onclick = () => { if (accountAllowsStart()) start(); };
// What the page missed is read first, so stopping does not lose it.
$('stop').onclick = () => (tracking && fixBuffer?.drain ? drainFixes().then(stop, stop) : stop());
// Back on screen, and every 5 seconds while it is running: read whatever was missed.
document.addEventListener?.('visibilitychange', () => { if (!document.hidden) { showBackgroundStatus(); drainFixes(); } });
setInterval(() => { showBackgroundStatus(); drainFixes(); }, 5000);
$('find-route').onclick = selectRoute;
// The via stations belong to the journey that was being planned. A new start station begins another one, so the
// via boxes are emptied and put away again.
function resetVia() {
  for (let i = 1; i <= 3; i++) {
    const input = $('via-' + i);
    input.value = '';
    if (input.dataset) delete input.dataset.stationId;
    $(`via-${i}-options`).replaceChildren();
    $('via-row-' + i).hidden = true;
  }
  viaCount = 0;
  $('add-via').hidden = false;
}
stationSuggestions('origin', 'origin-options', resetVia);
stationSuggestions('destination', 'destination-options');
for (let i = 1; i <= 3; i++) stationSuggestions('via-' + i, `via-${i}-options`);
stationSuggestions('add-station', 'add-station-options');
$('add-station-btn').onclick = addRouteStation;
$('menu-open').onclick = openMenu;
$('menu-shade').onclick = closeMenu;
for (const page of PAGES) {
  $('menu-' + page).onclick = () => openPage(page);
  $('back-' + page).onclick = closePage;
}
$('menu-places').onclick = () => { renderPlaces(); openPage('places'); };
$('menu-history').onclick = () => { renderLogHistory(); openPage('history'); };
// Train details, from the menu and from the main screen: the boxes as kept (an empty form with today's date), in the
// app "Scan BPC" and "Scan LP/ALP", and the places' boxes (the GDR's, Ex) as tall as their words.
$('menu-train').onclick = $('details-open').onclick = () => {
  showTrainDetails(); bpcScan.offer(); crewScan.offer(); openPage('train'); fitPlaceBoxes();
};
for (const from of ['about', 'account']) for (const page of ['privacy', 'terms'])
  $(`${from}-${page}`).onclick = () => openPage(page, from);
$('about-licenses').onclick = () => openPage('licenses', 'about');
$('here-button').onclick = placeHere;
$('here-undo').onclick = undoHere;
stationSuggestions('places-station', 'places-station-options', () => { placeStation = null; renderPlaces(); }, choosePlace);
$('places-here').onclick = () => fillHere('places-place', text => { $('places-status').textContent = text; }, 'Tap Save location.');
$('places-save').onclick = savePlace;
$('places-back').onclick = () => { const s = stations.find(other => other.id === placeStation); if (s) placeBack(s); };
$('mine-open').onclick = () => openPage('mine');
$('hand-open').onclick = () => { $('hand-card').open = true; openPage('mine'); };
$('set-mail').onchange = () => setTrainType('mail');
$('set-goods').onchange = () => setTrainType('goods');
$('stop-at-end').onchange = () => setStopAtEnd($('stop-at-end').checked);
$('profile-save').onclick = saveProfile;
$('update-check').onclick = checkUpdate;
$('account-signin').onclick = signInAccount;
$('account-check').onclick = checkAccount;
$('account-signout').onclick = signOutAccount;
showVersion();
applyTheme((() => { try { return localStorage.getItem(THEME_KEY); } catch (e) { return null; } })());
showProfile();
$('train-mail').onclick = () => setTrainType('mail');
$('train-goods').onclick = () => setTrainType('goods');
renderTrainType();
$('stop-at-end').checked = stopAtEnd;
stationSuggestions('hand-station', 'hand-station-options');
$('hand-add').onclick = addHandStop;
$('hand-use').onclick = useHandRoute;
$('mine-save').onclick = saveMyStation;
$('mine-cancel').onclick = stopEditing;
$('mine-here').onclick = useMyPlace;
renderMine();
renderMyRoutes();
$('route-save').onclick = confirmRouteSaved;
$('route-clear').onclick = clearRoute;
$('route-all').onclick = () => setAllRouteStations(true);
$('route-none').onclick = () => setAllRouteStations(false);
$('add-via').onclick = () => {
  if (viaCount >= 3) return;
  viaCount++;
  $('via-row-' + viaCount).hidden = false;
  if (viaCount === 3) $('add-via').hidden = true;
};
$('clear').onclick = () => {
  if (tracking) { csvStatus('Press Stop before clearing the log.'); return; }
  if (!confirm(`Clear the log and choose a new route? The whole journey is kept in Log history (the last ${LOG_HISTORY_KEEP}).`)) return;
  // Kept in Log history first; when the phone has no room even for it, the log goes only when the guard says so.
  if (log.length && !keepJourney() &&
    !confirm('The phone has no room to keep this journey in Log history. Delete its log anyway? (CSV download or PDF download keeps it in a file.)')) return;
  speedLog = []; speedWindow = null; speedDirty = false; localStorage.removeItem(SPEED_KEY);   // the speed record goes with it
  log = []; localStorage.removeItem(KEY); render();
  forgetPendingRemarks();
  csvStatus('');
  forgetRoute();
  for (const id of ['origin', 'destination']) {
    $(id).value = '';
    if ($(id).dataset) delete $(id).dataset.stationId;
    $(id + '-options').replaceChildren();
  }
  resetVia();
  $('route-status').textContent = 'Log cleared and kept in Log history (in the menu). Choose the route of the next journey.';
  showScreen('route');
};
// The journey log as CSV. A browser downloads it from a link; Android's WebView has no downloads, so in the app the
// native side saves it in the phone's Download folder (or, on Android 9 and older, offers the share menu).
// A time in the CSV: in the phone's own time, as the app shows it, and as spreadsheets read it (2026-12-06 11:47:42).
function csvTime(t) {
  const d = new Date(t), two = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`;
}
// The train details first (trainDetailsCsv: three tables side by side, the train's in two and the crew's in the
// third). Then an empty line, and the journey log: a line of its column names, then a row for each entry. A station is
// named with its code (none for a stop on the way); where its data came from is not written.
const CSV_LOG_HEAD = ['Station', 'Station Code', 'Halt/Pass', 'Arrival', 'Departure', 'Passing speed (km/h)',
  'Top speed on the way (km/h)', 'Remark'];
// The journey log's rows, in order of time, a value for each of CSV_LOG_HEAD, its times as time writes them (by
// default as they are, in ms). A station passed has its time under Departure, as a guard's journal has it, with no
// Arrival; the station the journey ended at (end, see arriveAtEnd) has its Arrival only. Passing speed: the speed a
// station was passed at; top speed: the highest speed on the way to the entry from the one before; remark: why the
// train stopped there.
function logRows(time = t => t) {
  const before = entriesBefore();
  return logByTime().map(e => [englishName(e.name), stationCode(e), ...(e.type === 'halt'
    ? ['halt', time(e.arr), e.end ? '' : time(e.dep), '']
    : ['pass', '', time(e.t), Number.isFinite(e.kmh) ? e.kmh : '']),
    topOnTheWay(e, before.get(e)) ?? '', e.type === 'halt' && e.remark ? e.remark : '']);
}
// A journey, as the CSV and the PDF are made of it: the train details kept (readTrainDetails) and the log's rows
// (logRows, their times in ms). The journey now, or one kept in Log history (history.js).
const journeyNow = () => ({details: readTrainDetails(), rows: logRows()});
function logCsv({details, rows} = journeyNow()) {
  const quote = value => `"${String(value || '').replace(/"/g, '""')}"`;
  const name = text => /[",\n]/.test(text) ? quote(text) : text;
  const time = t => (Number.isFinite(t) ? csvTime(t) : '');
  const lines = rows.map(([station, code, kind, arrival, departure, passing, top, remark]) =>
    [quote(station), quote(code), kind, time(arrival), time(departure), passing, top, remark ? quote(remark) : ''].join(','));
  return [...trainDetailsCsv(quote, name, details), '', CSV_LOG_HEAD.map(name).join(','), ...lines].join('\n');
}
// A time written day first, as the PDF's dates are, and Log history's: 13/11/2026 10:30:00 (without seconds,
// 13/11/2026 10:30).
function dayFirst(t, seconds = true) {
  const d = new Date(t), two = n => String(n).padStart(2, '0');
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}` +
    (seconds ? `:${two(d.getSeconds())}` : '');
}
// The journey log as a PDF (pdf.js): what the CSV has, its times written day first, as its dates are.
function logPdf(now = new Date(), {details, rows} = journeyNow()) {
  const time = t => (Number.isFinite(t) ? dayFirst(t) : '');
  return journeyPdf({made: dayFirst(now, false), ...trainDetailsTables(details), head: CSV_LOG_HEAD,
    rows: rows.map(([station, code, kind, arrival, departure, ...rest]) => [station, code, kind, time(arrival), time(departure), ...rest])});
}
// The log's file name: train-log-2026-12-06-1147.csv (or .pdf).
function logFileName(type, now = new Date()) {
  const two = n => String(n).padStart(2, '0');
  return `train-log-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}.${type}`;
}
function csvStatus(text) {
  $('csv-status').textContent = text;
  $('csv-status').hidden = !text;
}
// A file saved: in the app by the native side ({saved, name} or {shared, name}, or it throws); in a browser by a link
// that downloads it ({}).
async function saveFile(name, text, mimeType) {
  const files = nativePlugin('SafarFiles');
  if (files) return (await files.saveText({name, text, mimeType})) || {};
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type: mimeType}));
  a.download = name; a.click();
  return {};
}
// The journey log saved as a file, CSV or PDF (type): the journey now, named for now, or one kept in Log history,
// named for when it began. In the app, say says where it went.
async function downloadLog(type, say, kept = null) {
  const name = logFileName(type, kept ? new Date(journeyStart(kept)) : new Date());
  try {
    const journey = kept || journeyNow();
    const result = await saveFile(name, type === 'pdf' ? logPdf(new Date(), journey) : logCsv(journey), type === 'pdf' ? 'application/pdf' : 'text/csv');
    if (nativePlugin('SafarFiles')) say(result.saved ? `Saved to Download: ${result.name || name}` : `Choose where to send ${result.name || name}`);
  } catch (e) {
    say(`Could not save the ${type.toUpperCase()}: ${e?.message || e}`);
  }
}
// "CSV download" and "PDF download" on the main screen.
for (const type of ['csv', 'pdf']) $(type).onclick = () => downloadLog(type, csvStatus);
// Import and export ("Save to a file", "Load from a file"): on Station locations and on My stations and routes, each
// saying what happened under its own buttons.
for (const page of ['places', 'mine']) {
  const input = $(page + '-file'), say = text => { $(page + '-file-status').textContent = text; };
  $(page + '-export').onclick = () => exportStations(say);
  $(page + '-import').onclick = () => { say(''); input.click(); };
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    let text;
    try { text = await file.text(); } catch (e) { say(`Could not read the file: ${e?.message || e}`); return; }
    finally { input.value = ''; }
    say(importStations(text));
  };
}
render();
try {
  const cached = localStorage.getItem('safar-stations-v2');
  if (cached) {
    const data = JSON.parse(cached);
    const catalog = parseStations(data.catalog, 'DataMeet + project fallback');
    const osmCatalog = parseStations(data.osm, 'OpenStreetMap');
    useLists(catalog, osmCatalog);
    // Not marked as loaded: this is the list an earlier version saved. The list this version ships is still read
    // below, or an update would never bring its new stations.
    dataStatus(`Saved station list ready: DataMeet/project ${catalog.length} + OSM ${osmCatalog.length} stations`, false);
  } else {
    const legacy = localStorage.getItem('safar-stations-v1');
    if (legacy) {
      const rows = JSON.parse(legacy);
      const catalog = parseStations(rows, 'DataMeet + project fallback');
      useLists(catalog, []);
      dataStatus(`Saved station list ready: DataMeet/project ${catalog.length}; OSM update pending`, false);
    }
  }
} catch (e) {
  console.warn('Could not read the saved station list', e);
}
loadStations();
hearNativeFixes();
try {
  const saved = JSON.parse(localStorage.getItem(ACTIVE_KEY) || 'null');
  if (saved && stations.length) {
    const byId = new Map(stations.map(s => [s.id, s]));
    const ids = Array.isArray(saved.route) ? saved.route.map(id => byId.get(id)) : null;
    if (!ids || ids.every(Boolean)) {
      if (ids) {
        route = ids;
        skipIds = new Set(Array.isArray(saved.skip) ? saved.skip : []);
        renderRouteList();
        $('route-details').hidden = false;
      }
      if (saved.state && typeof saved.state === 'object') {
        // A session saved by an older version kept one stop per station; bring it into today's shape.
        for (const [k, v] of Object.entries(saved.state)) {
          if (!v || !Number.isFinite(v.bestD)) continue;
          state[k] = Array.isArray(v.stops) ? v : {
            enter: v.bestT, bestD: v.bestD, bestT: v.bestT, stopD: null, done: false,
            stops: v.stopStart ? [{start: v.stopStart, end: v.stopEnd || v.bestT, d: v.bestD, moved: true}] : []
          };
        }
      }
      if (Array.isArray(saved.closed)) closed = saved.closed;
      if (Array.isArray(saved.recent)) recent = saved.recent;
      if (Array.isArray(saved.loggedStops)) loggedStops = saved.loggedStops;
      leaving = saved.leaving === true;
      if (saved.openStop && Number.isFinite(saved.openStop.start)) {
        openStop = {moved: true, ...saved.openStop};
        heading = 0;
      }
      if (saved.mode) $('mode').value = saved.mode;
      if (saved.last && Number.isFinite(saved.last.t) && Number.isFinite(saved.last.lat) && Number.isFinite(saved.last.lon)) last = saved.last;
      if (last && last.acc <= ROUGH_ACCURACY) lastFineAt = last.t;
      // The page was opened again during a journey (Android may close and reopen it while the screen is off). The
      // journey goes on from the last fix it had: the native side keeps the fixes of the time between, and they
      // are taken from there.
      start({resumed: true, resumeFrom: Number(saved.lastFixTime) || last?.t || 0, previousWatcher: saved.watcher ?? null});
      $('status').textContent = 'The last tracking session was resumed. ' + $('status').textContent;
    }
  }
} catch (e) {
  console.warn('The last tracking session could not be resumed', e);
}
endForgottenRecording();
restoreRoute();
showScreen(route || tracking || hasSavedRoute() ? 'main' : 'route');
initAccount();

