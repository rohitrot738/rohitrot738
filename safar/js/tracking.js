// Where a station goes on a route, from the hop nearest to it: before the first station or after the last one when
// it lies beyond that end, otherwise between the two.
function placeAt(best, length) {
  return best.fraction === 0 && best.i === 0 ? 0 : best.fraction === 1 && best.i === length - 2 ? length : best.i + 1;
}

// The route segment nearest to a point: its index, how far along it, and how far off it (metres).
function nearestSegment(lat, lon, list = route) {
  let best = null;
  for (let i = 0; i < list.length - 1; i++) {
    const a = list[i], b = list[i + 1], scale = Math.cos(lat * Math.PI / 180);
    const ax = (a.lon - lon) * scale, ay = a.lat - lat;
    const dx = (b.lon - a.lon) * scale, dy = b.lat - a.lat;
    const length = dx * dx + dy * dy;
    if (!length) continue;
    const fraction = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length));
    const gap = Math.hypot(ax + fraction * dx, ay + fraction * dy) * Math.PI / 180 * 6371000;
    if (!best || gap < best.gap) best = {i, fraction, gap, span: Math.sqrt(length) * Math.PI / 180 * 6371000};
  }
  return best;
}

function routePosition(p) {
  const lat = p.coords.latitude, lon = p.coords.longitude;
  const best = nearestSegment(lat, lon);
  // Track curves between stations, so a long gap between two stations allows a wider miss.
  if (!best || best.gap > Math.max(2000, best.span * 0.25)) return null;
  const nearStart = dist(lat, lon, route[best.i].lat, route[best.i].lon) <= NEAR;
  const candidate = nearStart ? best.i : best.i + 1;
  routeIndex = routeIndex == null ? candidate : Math.max(routeIndex, candidate);
  return routeIndex;
}

function bearing(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180, y = Math.sin((lon2 - lon1) * r) * Math.cos(lat2 * r);
  const x = Math.cos(lat1 * r) * Math.sin(lat2 * r) - Math.sin(lat1 * r) * Math.cos(lat2 * r) * Math.cos((lon2 - lon1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}

// The direction of travel, from two fixes at least 150 m apart.
function updateHeading(lat, lon) {
  if (!headingFrom) { headingFrom = {lat, lon}; return; }
  if (dist(headingFrom.lat, headingFrom.lon, lat, lon) < 150) return;
  heading = bearing(headingFrom.lat, headingFrom.lon, lat, lon);
  headingFrom = {lat, lon};
}

// A line of the full-screen clock: what it says, cut short with "…" when it is too long for the line, and what
// follows it (a distance or a time), always shown whole.
function setLine(line, what, far = '') {
  const said = document.createElement('span'), after = document.createElement('span');
  said.className = 'what';
  said.textContent = what;
  after.className = 'far';
  after.textContent = far;
  line.replaceChildren(said, after);
}
// The next station: in full on the main screen, in short in the full-screen clock.
function showNext(text, what, far = '') {
  $('next').textContent = text;
  setLine($('clock-next'), what, far);
}

// Without a route: the nearest station ahead in the direction of travel. Off the route: the same among its stations
// that are logged (the ticked ones).
function showAheadStation(lat, lon) {
  if (heading == null) { showNext('Next station: shown once the train moves.', 'Next: shown once the train moves.'); return; }
  let best = null;
  for (const s of route ? route.filter(s => !skipIds.has(s.id)) : stations) {
    const d = dist(lat, lon, s.lat, s.lon);
    if (d <= NEAR || d > 80000) continue;
    const turn = Math.abs((bearing(lat, lon, s.lat, s.lon) - heading + 540) % 360 - 180);
    if (turn > 40) continue;
    const score = d * (1 + turn / 40);
    if (!best || score < best.score) best = {s, d, score};
  }
  if (!best) {
    if (route) showNext('Next station: off the route, and none of its stations within 80 km in this direction.', 'Next: off the route, none of its stations ahead.');
    else showNext('Next station: none within 80 km in this direction.', 'Next: none within 80 km in this direction.');
    return;
  }
  const km = `${(best.d / 1000).toFixed(2)} km`;
  showNext(`Next station (estimated from direction): ${stationLabel(best.s)}, ${km}`, `Next: ${stationLabel(best.s)}`, ` · ${km}`);
}

function showRoutePosition(p, index) {
  // The next station whose log is wanted: the ones with their tick taken off are passed over here too.
  while (index < route.length - 1 && skipIds.has(route[index].id)) index++;
  const s = route[index], d = dist(p.coords.latitude, p.coords.longitude, s.lat, s.lon);
  const atStation = d <= NEAR, km = `${(d / 1000).toFixed(2)} km`;
  showNext(`${atStation ? 'Near a station on the route' : 'Likely next station'}: ${stationLabel(s)}, ${km} — estimated`,
    `${atStation ? 'Near' : 'Next'}: ${stationLabel(s)}`, ` · ${km}`);
}

async function loadStations() {
  if (stationListsLoaded || loading || Date.now() < retryAfter) return;
  loading = true;
  if (!stations.length) dataStatus('Downloading the station list...', false);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const [r, osmResponse] = await Promise.all([
      fetch('stations.json', {signal: controller.signal}),
      fetch('osm-stations.json', {signal: controller.signal})
    ]);
    if (!r.ok) throw new Error('Station list HTTP ' + r.status);
    if (!osmResponse.ok) throw new Error('OSM station list HTTP ' + osmResponse.status);
    const rows = await r.json(), osmRows = await osmResponse.json();
    const catalog = parseStations(rows, 'DataMeet + project fallback');
    const osmCatalog = parseStations(osmRows, 'OpenStreetMap');
    useLists(catalog, osmCatalog);
    stationListsLoaded = true;
    edgeGraph = null;   // links were filtered by the stations known when the graph was built
    restoreRoute();
    renameWayStops();
    // A page open meanwhile (the Account page, say) stays open: Back then leads to the route screen.
    if (!route && !tracking) { if (PAGES.some(page => !$('page-' + page).hidden)) screenNow = 'route'; else showScreen('route'); }
    try { localStorage.setItem('safar-stations-v2', JSON.stringify({catalog: rows, osm: osmRows})); }
    catch (e) {
      console.warn('Station list not saved for offline use', e);
      dataStatus('The station list is ready but was not saved for offline use; the internet will be needed.', false);
    }
    if (!$('data-status').textContent.includes('offline save'))
      dataStatus(`Station list ready: DataMeet/project ${catalog.length} + OSM ${osmCatalog.length} stations`, false);
    const queued = pending;
    pending = [];
    for (const p of queued) processPosition(p);
    if (!queued.length && latestPosition && watchId != null) showNearest(latestPosition);
  } catch (e) {
    console.warn('Station list did not load', e);
    retryAfter = Date.now() + 30000;
    if (stations.length) {
      dataStatus('Saved station list in use; the OSM station list could not be fetched. Check the internet.', true);
      const queued = pending;
      pending = [];
      for (const p of queued) processPosition(p);
      if (!queued.length && latestPosition && watchId != null) showNearest(latestPosition);
    } else {
      dataStatus('No station list. Check the internet and refresh the page.', true);
    }
  } finally {
    clearTimeout(timer);
    loading = false;
  }
}

function showNearest(p) {
  let nearest = null;
  for (const s of stations) {
    const d = dist(p.coords.latitude, p.coords.longitude, s.lat, s.lon);
    if (!nearest || d < nearest.d) nearest = {s, d};
  }
  if (nearest) $('now').textContent = `Nearest station: ${nearest.s.name} (${(nearest.d/1000).toFixed(2)} km, estimated)`;
}

// Remarks waiting for a stop go to its halt as the log is written (details.js).
function saveLog() { attachRemarks(); localStorage.setItem(KEY, JSON.stringify(log)); render(); }
function addLog(e) { log.push(e); saveLog(); }

// A fix's speed (m/s, or null when not known) into the speed record.
function recordSpeed(t, speed) {
  if (speed == null || !Number.isFinite(t)) return;
  const start = Math.floor(t / SPEED_WINDOW) * SPEED_WINDOW, newest = speedLog[speedLog.length - 1];
  if (newest && start < newest[0]) return;                       // older than the record: a fix out of order
  if (speedWindow?.start === start) {
    speedWindow.sum += speed * 3.6;
    speedWindow.n++;
  } else {
    speedWindow = {start, sum: speed * 3.6, n: 1};
    if (newest?.[0] !== start) {
      speedLog.push([start, 0]);
      if (speedLog.length > SPEED_KEEP) speedLog.splice(0, speedLog.length - SPEED_KEEP);
      speedDirty = true;
    }
  }
  speedLog[speedLog.length - 1][1] = Math.round(speedWindow.sum / speedWindow.n);
}
// Once a window has begun since the record was saved: saved and shown again (not in the middle of a replay).
function speedTick() {
  if (!speedDirty || replaying) return;
  speedDirty = false;
  try { localStorage.setItem(SPEED_KEY, JSON.stringify(speedLog)); } catch (e) { console.warn('Speed record not saved', e); }
  showSpeedRecord();
}
// The highest speed recorded from `from` (inclusive) to `to` (exclusive), or null with none.
function topSpeed(from, to) {
  let low = 0, high = speedLog.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (speedLog[mid][0] < from) low = mid + 1; else high = mid;
  }
  let top = null;
  for (let i = low; i < speedLog.length && speedLog[i][0] < to; i++) if (top == null || speedLog[i][1] > top) top = speedLog[i][1];
  return top;
}
const entryStart = e => e.type === 'halt' ? e.arr : e.t, entryEnd = e => e.type === 'halt' ? e.dep : e.t;
// The log in order of time, as it is shown and exported: each entry by when it began. The log itself keeps the order
// the entries were written in, which addStation goes by: a station is written once the train is away from it, after
// the stops on the way it saw while in range, also those that came later.
const logByTime = () => log.slice().sort((a, b) => entryStart(a) - entryStart(b));
// For each entry, the one before it in time: the one that ended last by the time it began.
function entriesBefore() {
  const byEnd = log.slice().sort((a, b) => entryEnd(a) - entryEnd(b)), before = new Map();
  for (const e of log) {
    let low = 0, high = byEnd.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (entryEnd(byEnd[mid]) <= entryStart(e)) low = mid + 1; else high = mid;
    }
    let j = low - 1;
    if (byEnd[j] === e) j--;
    before.set(e, byEnd[j] || null);
  }
  return before;
}
// The highest speed on the way to an entry, from the end of the one before it; only once the train ran (5 km/h).
function topOnTheWay(e, prev) {
  const top = topSpeed(prev ? entryEnd(prev) : -Infinity, entryStart(e));
  return top != null && top >= 5 ? top : null;
}
function stationKey(s) { return s.id || s.name + s.lat; }

// Stops on the way within WAY_MERGE of where the first of them was, one after another, are one entry, for a mail
// train and a goods train alike: a train standing at a signal and drawing up a little at a time is logged once, from
// its first stop to the end of its last. An entry keeps the place of its first stop (way, lat, lon).
const WAY_MERGE = 300, WAY_MERGE_GAP = 3600000; // m; and at most an hour between two stops, so not across journeys
// The stop on the way that a stop joins: the entry just before it (the one that began last before it), when that is
// a stop on the way within WAY_MERGE of it.
function wayEntryFor(stop) {
  if (!Number.isFinite(stop.lat) || !Number.isFinite(stop.lon)) return null;
  let prev = null;
  for (const e of log) if (entryStart(e) <= stop.start && (!prev || entryStart(e) >= entryStart(prev))) prev = e;
  return prev?.way && Number.isFinite(prev.lat) && Number.isFinite(prev.lon) && stop.start - prev.dep <= WAY_MERGE_GAP
    && dist(prev.lat, prev.lon, stop.lat, stop.lon) <= WAY_MERGE ? prev : null;
}

// A stop on the way is named from a station chosen for the log, by how far from it the stop was: with a route from one
// of its ticked stations, however near one without its tick is.
const wayName = (name, d) => (name ? `On the way (${(d / 1000).toFixed(2)} km from ${name})` : 'On the way');
// The nearest of the stations chosen for the log to a place, and how far it is ({s, d}); null with none ticked, or
// when the place is not known.
function nearestLogged(lat, lon) {
  let best = null;
  for (const s of route || stations) {
    if (skipIds.has(s.id)) continue; // unticked in the route list
    const d = dist(lat, lon, s.lat, s.lon);
    if (d < (best ? best.d : Infinity)) best = {s, d};
  }
  return best;
}
// Up to version 100207 a stop was named from the nearest station of the route, its tick on or off. As the app opens
// with its route, the log's stops named from a station without its tick are named from the nearest with one.
function renameWayStops() {
  if (!route) return;
  let renamed = false;
  for (const e of log) {
    const from = e.way && /^On the way \([\d.]+ km from (.+)\)$/.exec(e.name)?.[1];
    const named = from ? route.filter(s => s.name === from) : [];
    const near = named.length && named.every(s => skipIds.has(s.id)) ? nearestLogged(e.lat, e.lon) : null;
    if (!near) continue;
    e.name = wayName(near.s.name, near.d);
    renamed = true;
  }
  if (renamed) saveLog();
}

// A stop away from a station (signal, crossing, outer), written once; only after the train has moved, so sitting
// still before the journey is not one.
function logWayStop(stop, name, d) {
  if (!stop.moved || loggedStops.includes(stop.start)) return;
  loggedStops.push(stop.start);
  const joins = wayEntryFor(stop);
  if (joins) {
    joins.dep = Math.max(joins.dep, stop.end);
    saveLog();
    return;
  }
  addLog({name: wayName(name, d), id: '', source: 'GPS', type: 'halt', arr: stop.start, dep: stop.end,
    ...(Number.isFinite(stop.lat) && Number.isFinite(stop.lon) ? {way: true, lat: stop.lat, lon: stop.lon} : {})});
}

// Writes a station visit: a halt when the train stood near the station, otherwise a pass at its closest moment.
// "Near" is the ring the visit reached, and at least NEAR so a long platform still counts. Stops inside the zone
// but farther out are stops on the way.
function logVisit(key, s, v) {
  const reach = reachOf(v);
  // Its halts: the stops within its reach, and those it has as a slow train's station (owner). A stop that another
  // station has that way is left to that one.
  const here = stop => stop.d <= reach || stop.owner === key;
  const halts = v.stops.filter(stop => here(stop) && !loggedStops.includes(stop.start));
  for (const stop of v.stops) if (!here(stop) && !stop.owner) logWayStop(stop, s.name, stop.d);
  const station = {name: s.name, id: s.id, source: s.source, near: Math.round(v.bestD)};
  if (s.code) station.code = s.code;
  if (halts.length) {
    for (const stop of halts) loggedStops.push(stop.start);
    addStation({...station, type: 'halt', arr: Math.min(...halts.map(stop => stop.start)), dep: Math.max(...halts.map(stop => stop.end))}, s);
  } else {
    // A station passed keeps the speed it was passed at.
    addStation({...station, type: 'pass', t: v.bestT, ...(Number.isFinite(v.bestV) ? {kmh: Math.round(v.bestV * 3.6)} : {})}, s);
  }
  recent.push({key, enter: v.enter, exit: v.exit ?? null, ring: ring(v.bestD)});
}

// A station is written once each time the train is there. Weak GPS can make a visit seem to end and begin again
// while the train stands or crawls near the station, and the station was written again and again (four times in
// half an hour once, three of them as passed while the train stood 1.3 km before it). So an entry for the station
// written last (no other station since), within REPEAT_GAP of it, joins that entry instead of being written anew:
// - a pass after its pass: the closer of the two is kept, in its own place (after the stops on the way before it);
// - a halt after its pass: the halt takes the place of the pass;
// - after its halt, a halt or a pass: one halt, with the stops on the way written between them, when all of those
//   are within SLOW_REACH of the station (the train stood there all along); else the train went away and came back,
//   and the entry is written anew.
function addStation(e, s) {
  let at = log.length - 1;
  while (at >= 0 && !log[at].id) at--;
  const before = log[at];
  if (!before || before.id !== e.id || entryStart(e) - entryEnd(before) > REPEAT_GAP) { addLog(e); return; }
  const between = log.slice(at + 1), near = [before.near, e.near].filter(Number.isFinite);
  if (before.type === 'pass') {
    if (e.type === 'pass' && !(e.near < before.near)) return;
    log.splice(at, 1);
    addLog(e);
  } else if (!between.every(w => Number.isFinite(w.lat) && Number.isFinite(w.lon) && dist(w.lat, w.lon, s.lat, s.lon) <= SLOW_REACH)) {
    addLog(e);
  } else {
    const stays = [before, ...between, ...(e.type === 'halt' ? [e] : [])];
    before.arr = Math.min(...stays.map(x => x.arr));
    before.dep = Math.max(...stays.map(x => x.dep));
    if (near.length) before.near = Math.min(...near);
    const remarks = [...new Set(stays.flatMap(x => (x.remark ? x.remark.split('; ') : [])))];
    if (remarks.length) before.remark = remarks.join('; ');
    delete before.end; // the journey went on from there (Start again)
    log.splice(at + 1, between.length);
    saveLog();
  }
}

// A visit that left the zone (or whose station is no longer followed): a certain one is written, a wide one waits.
function closeVisit(key, s, v, t) {
  if (v.done) {
    const entry = recent.find(r => r.key === key && r.enter === v.enter);
    if (entry) entry.exit = t;
    return;
  }
  v.exit = t;
  if (v.bestD <= NEAR) logVisit(key, s, v);
  else closed.push({...v, key, s: {name: s.name, id: s.id, source: s.source, code: s.code}});
}

// Decides the waiting wide visits. One waits while a station that was in range at the same time is still being
// approached; then it is dropped when such a station was reached at a smaller ring, and written otherwise.
function decideClosed(force = false) {
  const open = Object.values(state).filter(v => !v.done);
  closed.sort((a, b) => ring(a.bestD) - ring(b.bestD) || a.exit - b.exit);
  closed = closed.filter(v => {
    if (!force && open.some(o => o.enter < v.exit)) return true;
    const beaten = recent.some(r => r.key !== v.key && r.enter < v.exit && (r.exit ?? Infinity) > v.enter && r.ring < ring(v.bestD));
    if (beaten) {
      // Its stops are stops on the way, but for one another station has as a slow train's station.
      for (const stop of v.stops) if (!stop.owner || stop.owner === v.key) logWayStop(stop, v.s.name, stop.d);
    } else logVisit(v.key, v.s, v);
    return false;
  });
  const oldest = (last ? last.t : 0) - 30 * 60000;
  recent = recent.filter(r => r.exit == null || r.exit > oldest).slice(-60);
  loggedStops = loggedStops.slice(-100);
}

// The stop in progress is over at time t: every station in range remembers it with its own distance; with none in
// range it is a stop on the way, named from the nearest station chosen for the log.
function endStop(t) {
  if (!openStop) return;
  if (t - openStop.start >= MIN_HALT * 1000) {
    const stop = {start: openStop.start, end: t, moved: openStop.moved,
      ...(Number.isFinite(openStop.lat) ? {lat: openStop.lat, lon: openStop.lon} : {})};
    // The stop belongs to the nearest station within SLOW_REACH that spans it (owner): as a slow train's station, or
    // one the train has halted at.
    let owner = null;
    for (const [key, v] of Object.entries(state)) {
      if (v.done || v.stopD == null || v.stopD > SLOW_REACH || !spans(v, key)) continue;
      if (owner == null || v.stopD < state[owner].stopD) owner = key;
    }
    let seen = false;
    for (const v of Object.values(state)) {
      if (v.done || v.stopD == null) continue;
      v.stops.push({...stop, d: v.stopD, owner});
      seen = true;
    }
    if (!seen) {
      const near = nearestLogged(stop.lat, stop.lon);
      logWayStop(stop, near?.s.name, near?.d);
    }
  }
  for (const v of Object.values(state)) v.stopD = null;
  openStop = null;
}

// A fix's speed in m/s, or null when it is not known: the GPS receiver's own reading, or else one worked out from the
// distance from the fix before it ({lat, lon, t, acc}), but only when both fixes are within SPEED_ACCURACY. In a
// tunnel the GPS gives no fixes and the phone gives mobile-tower fixes without a speed instead, hundreds of metres
// out and often from one place again and again: a speed worked out from them read 0 km/h at 50 km/h, and started
// stops, and the jump into the tunnel read hundreds of km/h.
function fixSpeed(p, before) {
  if (Number.isFinite(p.coords.speed)) return p.coords.speed;
  if (!before || !sharp(p.coords.accuracy) || !sharp(before.acc)) return null;
  const dt = (p.timestamp - before.t) / 1000;
  return dt > 0 ? dist(before.lat, before.lon, p.coords.latitude, p.coords.longitude) / dt : null;
}

function showSpeed(p, prev) {
  const v = fixSpeed(p, prev && {lat: prev.coords.latitude, lon: prev.coords.longitude, t: prev.timestamp, acc: prev.coords.accuracy});
  $('speed').textContent = v != null && p.coords.accuracy <= ACCURACY_LIMIT ? String(Math.round(v * 3.6)) : '—';
}

// A rough fix (less accurate than ROUGH_ACCURACY: from mobile towers, when the GPS is weak, as in a closed metal van)
// is hundreds of metres out and jumps about. Taken in, it carried a train standing 1.3 km before a station into the
// station's zone and out again, three times in two minutes, and the station was written as passed each time. So it
// is left out while finer fixes come: for ROUGH_AFTER after one, and while the train stands for ROUGH_STAND after
// one. With none for longer (in a tunnel, or with the GPS gone) it is taken, as before: then it is all there is, and
// with a stop it may end (a GPS fix that is rough can still have its speed). lastFineAt: when the last finer fix was
// taken (its own time).
let lastFineAt = -Infinity;
function roughLeftOut(p) {
  const accuracy = p.coords.accuracy;
  if (!(accuracy > ROUGH_ACCURACY)) {
    if (Number.isFinite(accuracy)) lastFineAt = Math.max(lastFineAt, p.timestamp);
    return false;
  }
  return p.timestamp - lastFineAt <= (openStop ? ROUGH_STAND : ROUGH_AFTER);
}

// A fix that is left out still says how fast the train goes: the screen used to stand still with a weak GPS, on the
// speed of the last finer fix, for up to 2 minutes. Once that fix is ROUGH_SHOWN old, the GPS receiver's own speed is
// shown from the rough one; a mobile tower's fix has none, and with the train running the speed is then not known.
const ROUGH_SHOWN = 5000;
function showRough(p) {
  const accuracy = p.coords.accuracy;
  if (p.timestamp - lastFineAt <= ROUGH_SHOWN || accuracy > ACCURACY_LIMIT) return;
  if (Number.isFinite(p.coords.speed) || !openStop) showSpeed(p, null);
  $('status').textContent = `Weak GPS (±${Math.round(accuracy)} m); the last exact location is from ${fmt(lastFineAt)}.`;
}

function onPos(p) {
  if (!tracking) return;
  if (roughLeftOut(p)) {
    showRough(p);
    return;
  }
  showSpeed(p, latestPosition);
  latestPosition = p;
  const {latitude: lat, longitude: lon, accuracy} = p.coords;
  $('status').textContent = `Location found (±${Math.round(accuracy)} m)`;
  if (accuracy > ACCURACY_LIMIT) {
    showNearest(p);
    showNext('GPS accuracy is low; the next station cannot be worked out.', 'Next: GPS accuracy is low.');
    $('status').textContent += '. Accuracy is low; turn GPS on and try under the open sky.';
    loadStations();
    return;
  }
  if (!stations.length) {
    pending.push(p);
    if (pending.length > 200) {
      pending.shift();
      dataStatus('Station data not loaded yet; some earlier locations may be missed.', true);
    }
  } else {
    processPosition(p);
  }
  loadStations();
}

// A phone that sits still with its screen off stops sending fixes, so a standing train shows up as a silence: the
// next fix comes minutes later, from almost the same spot. That silence is filled in as a stop, from just after the
// last fix until just before this one, so the stop is noted with its real start and not from when fixes resumed.
// It is filled in as standing still, so only when the train moved slower than 2.7 km/h on average meanwhile, and only
// between two fixes within SPEED_ACCURACY: mobile-tower fixes (in a tunnel) come from one place again and again
// while the train runs.
const GAP_MS = 10000;
let fillingGap = false;
function fillGap(p) {
  if (fillingGap || !last || !sharp(last.acc) || !sharp(p.coords.accuracy)) return;
  const t = p.timestamp, seconds = (t - last.t) / 1000;
  if (t - last.t <= GAP_MS || dist(last.lat, last.lon, p.coords.latitude, p.coords.longitude) / seconds >= MOVE_SPEED) return;
  const still = time => ({coords: {latitude: last.lat, longitude: last.lon, accuracy: p.coords.accuracy, speed: 0}, timestamp: time});
  const first = still(last.t + 1), second = still(t - 1);
  fillingGap = true;
  try { processPosition(first); processPosition(second); } finally { fillingGap = false; }
}

// The stop in progress, shown above the log from the moment it counts as a halt; the finished entry follows when
// the train moves on. It is shown in the full-screen clock's log line too. liveStopAt: the time it was last shown
// at, which says how long the train has stood so far.
let liveStop = null, liveStopAt = 0; // {where, start}
const stoodFor = () => Math.round(Math.max(0, liveStopAt - liveStop.start) / 6000) / 10;   // minutes, to a tenth
function showLiveStop(now) {
  const card = $('live-stop');
  liveStopAt = now;
  if (!liveStop) card.hidden = true;
  else {
    card.textContent = `Stopped now: ${liveStop.where} — since ${fmt(liveStop.start)} (${stoodFor()} min)`;
    card.hidden = false;
  }
  showStopRemark();
  showHere();
  showClockLog();
}

// "<station> is here": while the train stands and the line above names a station, that station can be put where the
// phone is (the one logged, for an OpenStreetMap twin), with Undo while the train stands there.
let hereUndo = null;
function showHere() {
  if (!liveStop?.station) {
    $('here-row').hidden = true;
    $('here-undo').hidden = true;
    $('here-status').textContent = '';
    hereUndo = null;
    return;
  }
  $('here-button').textContent = `${loggedStation(liveStop.station).name} is here`;
  $('here-row').hidden = false;
}
function placeHere() {
  const say = text => { $('here-status').textContent = text; };
  if (!liveStop?.station) return;
  const s = loggedStation(liveStop.station), p = latestPosition;
  if (!p || !(Date.now() - p.timestamp <= 60000)) { say('No recent GPS fix: wait for one, then tap again.'); return; }
  const within = Math.round(p.coords.accuracy);
  if (!(p.coords.accuracy <= PLACE_ACCURACY)) { say(`Wait for a better GPS fix (±${within} m) before setting the station here.`); return; }
  // What Undo puts back: the location changed before, the user's own station's, or (none) the list's.
  const before = places[s.id] || (s.source === MY_SOURCE ? {lat: s.lat, lon: s.lon} : null);
  if (!setPlace(s, {lat: p.coords.latitude, lon: p.coords.longitude})) { say('Not saved: the phone has no room for it.'); return; }
  hereUndo = {id: s.id, before};
  $('here-undo').hidden = false;
  say(`${stationLabel(s)} is now here (±${within} m).`);
}
function undoHere() {
  const s = hereUndo && stations.find(other => other.id === hereUndo.id);
  if (!s) return;
  if (!setPlace(s, hereUndo.before)) { $('here-status').textContent = 'Not saved: the phone has no room for it.'; return; }
  hereUndo = null;
  $('here-undo').hidden = true;
  $('here-status').textContent = `${stationLabel(s)} is back where it was.`;
}

function processPosition(p) {
  fillGap(p);
  const {latitude: lat, longitude: lon} = p.coords, t = p.timestamp;
  updateHeading(lat, lon);
  // With a route only its stations are logged (the ticked ones), off it as well as on it: the route runs straight
  // from station to station, so where the line curves the train can be kilometres off it (as out of the yard at DDU),
  // and a station the user did not choose does not belong in the log. With no route every station is logged.
  const index = route ? routePosition(p) : null;
  const active = route || stations;
  if (active !== lastActive) {
    const keep = activeKeys = new Set(active.map(stationKey));
    const byKey = new Map(stations.map(s => [stationKey(s), s]));
    for (const k of Object.keys(state)) {
      if (keep.has(k)) continue;
      if (byKey.has(k)) closeVisit(k, byKey.get(k), state[k], t);
      delete state[k];
    }
    lastActive = active;
  }
  const speed = fixSpeed(p, last);
  last = {lat, lon, t, acc: p.coords.accuracy};
  recordSpeed(t, speed);

  // Stopping: below 5 km/h, a goods train only at 0 km/h (below 0.5 km/h, see stopSpeed); a stop of 15 seconds or
  // more is a halt. Moving off: at 2.7 km/h once the train has stood still (below 2.7 km/h) during the stop. A mail
  // train that only crawled below 5 km/h, never standing, moves off at 5 km/h: at 2.7 km/h each 15 seconds of
  // crawling would be a halt of its own. After moving off from a standstill a mail train is not taken as stopping
  // again until it is below 2.7 km/h, or has been above 5 km/h first (a goods train: until it is at 0 km/h).
  if (speed != null) {
    if (openStop) {
      if (speed < MOVE_SPEED) openStop.still = true;
      if (speed >= (openStop.still ? MOVE_SPEED : stopSpeed())) {
        endStop(t);
        leaving = speed < stopSpeed();
      }
    } else if (speed < (leaving ? Math.min(MOVE_SPEED, stopSpeed()) : stopSpeed())) {
      openStop = {start: t, moved: heading != null, still: speed < MOVE_SPEED, lat, lon};
      leaving = false;
    } else if (speed >= stopSpeed()) {
      leaving = false;
    }
  }
  const stopped = openStop != null;

  let nearest = null;
  for (const s of active) {
    const d = dist(lat, lon, s.lat, s.lon);
    if (!nearest || d < nearest.d) nearest = {s, d};
    if (skipIds.has(s.id)) continue; // unticked in the route list
    if (s.sameAs && activeKeys.has(s.sameAs)) continue; // the catalog's entry is watched for this station
    const k = stationKey(s);
    let v = state[k];
    if (d <= ZONE) {
      if (!v) v = state[k] = {enter: t, bestD: d, bestT: t, bestV: speed, fastest: speed, stops: [], stopD: null, done: false};
      if (v.done) continue;
      // bestV: the speed at the closest moment; fastest: the highest speed since it.
      if (d < v.bestD) { v.bestD = d; v.bestT = t; v.bestV = speed; v.fastest = speed; }
      else if (speed != null && !(v.fastest >= speed)) v.fastest = speed;
      if (stopped) v.stopD = v.stopD == null ? d : Math.min(v.stopD, d);
      // Came within NEAR and is leaving it: written now, without waiting for the edge of the zone. A slow train, or
      // one that has halted at the station, is waited for until it is SLOW_REACH away, in case it stops there.
      if (v.bestD <= NEAR && d > NEAR && v.stopD == null && (d > SLOW_REACH || !spans(v, k))) {
        logVisit(k, s, v);
        v.done = true;
        v.stops = [];
      }
    } else if (v) {
      closeVisit(k, s, v, t);
      delete state[k];
    }
  }
  decideClosed();
  if (nearest) $('now').textContent = `Nearest station: ${nearest.s.name} (${(nearest.d/1000).toFixed(2)} km, estimated)`;
  else $('now').textContent = 'Nearest station: no data';
  liveStop = null;
  // The station the stop in progress is named from; without a route the nearest of all.
  const named = openStop && (route ? nearestLogged(lat, lon) : nearest);
  let atStation = false;
  if (openStop && t - openStop.start >= MIN_HALT * 1000) {
    const station = named?.s, visit = station && state[stationKey(station)];
    atStation = station && (named.d <= NEAR || (named.d <= SLOW_REACH && visit && !visit.done && spans(visit, stationKey(station))));
    if (atStation) liveStop = {where: stationLabel(station), start: openStop.start, station};
    else if (openStop.moved) {
      // A stop that will join the stop on the way before it shows as that one: its place, and since its first stop.
      const joins = wayEntryFor(openStop);
      liveStop = joins ? {where: englishName(joins.name), start: joins.arr, station}
        : {where: wayName(station?.name, named?.d), start: openStop.start, station};
    }
  }
  // Halted where the route ends, after moving: at its last station, or in that station's zone after coming within
  // NEAR of it (a goods train runs past the station into its yard).
  if (liveStop && openStop.moved && stopAtEnd) {
    const end = routeEnd(), v = end && state[stationKey(end)];
    if (end && ((atStation && named.s === end) || (v && v.bestD <= NEAR))) arrival = {end, from: openStop.start};
  }
  showLiveStop(t);
  if (index != null) showRoutePosition(p, index);
  else showAheadStation(lat, lon);
  saveActive();
  speedTick();
  // The journey ends once this fix is taken in (and the silence before it, see fillGap).
  if (arrival && !fillingGap) {
    const reached = arrival;
    arrival = null;
    arriveAtEnd(reached);
  }
}

// The station a route ends at: its last station that is logged (ticked).
function routeEnd() {
  if (!route) return null;
  for (let i = route.length - 1; i >= 0; i--) if (!skipIds.has(route[i].id)) return route[i];
  return null;
}
// The journey ends by itself where the route does (unless Settings turns that off, stopAtEnd): tracking stops as Stop
// does, so what follows (the guard getting off and walking away, or going home) is not logged, and the station is
// written with its arrival only (end). A stop in its zone that was written as one on the way (past the station, in
// its yard) becomes the station's halt, in place of its pass. Start goes on with the journey: the station's entry is
// then joined by its next (addStation), and is no longer the end.
let arrival = null; // {end, from}: the route's end station, and when the stop there began
function arriveAtEnd({end, from}) {
  stop();
  const final = haltAt(from);
  if (final?.way) {
    log.splice(log.indexOf(final), 1);
    const passed = [...log].reverse().find(e => e.id === end.id);
    addStation({name: end.name, id: end.id, source: end.source, ...(end.code ? {code: end.code} : {}), type: 'halt',
      arr: final.arr, dep: final.dep, near: passed?.near ?? Math.round(dist(final.lat, final.lon, end.lat, end.lon)),
      ...(final.remark ? {remark: final.remark} : {})}, end);
  }
  const ended = haltAt(from);
  if (ended && ended.id === end.id) {
    ended.end = true;
    saveLog();
  }
  $('status').textContent = `Arrived at ${stationLabel(end)}: the journey stopped by itself. Press Start to go on.`;
}

