function smallButton(text, onclick, label) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'alt';
  b.textContent = text;
  b.onclick = onclick;
  if (label) b.ariaLabel = label;
  return b;
}

function renderMine() {
  $('mine-list').replaceChildren();
  $('mine-title').hidden = !myStations.length;
  for (const s of myStations) {
    const li = document.createElement('li'), text = document.createElement('span');
    text.textContent = `${stationLabel(s)} · ${s.lat.toFixed(5)}, ${s.lon.toFixed(5)}`;
    li.append(text, smallButton('Edit', () => editMine(s)), smallButton('Delete', () => deleteMine(s)));
    $('mine-list').append(li);
  }
}

// The user's stations as they are now, kept on the phone and put in use: search and Find route take them (the
// network is built again, so one on a line is taken in), and the route in use and the one by hand follow an edit.
function replaceMine(list) {
  try {
    localStorage.setItem(MY_STATIONS_KEY, JSON.stringify(list.map(({id, name, code, lat, lon}) => (code ? {id, name, code, lat, lon} : {id, name, lat, lon}))));
  } catch (e) {
    console.warn('Stations not saved', e);
    $('mine-status').textContent = 'Not saved: the phone has no room for it.';
    return false;
  }
  myStations = list;
  const byId = new Map(list.map(s => [s.id, s])), now = s => byId.get(s.id) || s;
  if (route) route = route.map(now);
  handStops = handStops.filter(s => !s.id.startsWith('MY:') || byId.has(s.id)).map(now);
  useStations(listed);
  edgeGraph = null;
  renderMine();
  renderHand();
  return true;
}

function newMineId() {
  for (let n = Date.now(); ; n++) {
    const id = 'MY:' + n.toString(36);
    if (!myStations.some(s => s.id === id)) return id;
  }
}

function saveMyStation() {
  const say = text => { $('mine-status').textContent = text; };
  const editing = myStations.find(s => s.id === editingMine);
  if (editing && tracking) { say('Press Stop before changing a station.'); return; }
  const name = $('mine-name').value.trim().replace(/\s+/g, ' '), code = $('mine-code').value.trim().toUpperCase();
  const text = $('mine-place').value, place = readPlace(text);
  if (!name) { say('Type the station name.'); return; }
  if (code && !/^[A-Z0-9]{1,6}$/.test(code)) { say('A station code has only letters and digits, at most 6 (like MDH); or leave it empty.'); return; }
  // A code names one station, also one a station was renamed to (findStation takes a typed code as that station).
  const taken = code && stations.find(s => s !== editing && (stationCode(s).toUpperCase() === code || RENAMED[s.id]?.[0] === code));
  if (taken) { say(`The code ${code} is already used by ${stationLabel(taken)}. Use another code, or leave it empty.`); return; }
  if (!place) {
    say(/https?:\/\/|goo\.gl/i.test(text)
      ? 'This link has no location in it. In Google Maps, touch and hold the place, copy the two numbers shown (like 25.5489, 84.6626) and paste them here.'
      : 'Location not understood. Paste it as two numbers, latitude first (like 25.5489, 84.6626), or a map link with the place in it, or tap Use my location.');
    return;
  }
  const station = {id: editing ? editing.id : newMineId(), name, lat: place.lat, lon: place.lon, source: MY_SOURCE, ...(code ? {code} : {})};
  // The nearest other station, so that a place typed wrong (the numbers swapped, say) shows at once.
  let near = null;
  for (const s of stations) {
    const d = dist(station.lat, station.lon, s.lat, s.lon);
    if (s.id !== station.id && (!near || d < near.d)) near = {s, d};
  }
  if (!replaceMine(editing ? myStations.map(s => (s === editing ? station : s)) : [...myStations, station])) return;
  stopEditing();
  say(`Saved: ${stationLabel(station)} at ${station.lat.toFixed(5)}, ${station.lon.toFixed(5)}` +
    `${near ? `, ${(near.d / 1000).toFixed(1)} km from ${stationLabel(near.s)}` : ''}. Search finds it like any other station.`);
}

function editMine(s) {
  editingMine = s.id;
  $('mine-name').value = s.name;
  $('mine-code').value = s.code || '';
  $('mine-place').value = `${s.lat.toFixed(6)}, ${s.lon.toFixed(6)}`;
  $('mine-save').textContent = 'Save changes';
  $('mine-cancel').hidden = false;
  $('mine-status').textContent = `Editing ${stationLabel(s)}: change the boxes, then tap Save changes.`;
}
function stopEditing() {
  editingMine = null;
  for (const id of ['mine-name', 'mine-code', 'mine-place']) $(id).value = '';
  $('mine-save').textContent = 'Save station';
  $('mine-cancel').hidden = true;
  $('mine-status').textContent = '';
}

function deleteMine(s) {
  const say = text => { $('mine-status').textContent = text; };
  if (tracking) { say('Press Stop before deleting a station.'); return; }
  // The route in use would not come back after the app is opened again.
  if (route && route.some(other => other.id === s.id)) { say(`${stationLabel(s)} is on the route in use. Remove that route first, or choose another one.`); return; }
  const used = myRoutes.filter(r => r.ids.includes(s.id)).length;
  if (!confirm(`Delete ${stationLabel(s)}?${used ? ` It is on ${used} of your routes.` : ''}`)) return;
  if (editingMine === s.id) stopEditing();
  if (replaceMine(myStations.filter(other => other !== s))) say(`${stationLabel(s)} deleted.`);
}

// The phone's position into a Location box, to be checked before it is saved; "next" says what to do then.
function fillHere(boxId, say, next) {
  const geo = navigator.geolocation;
  if (!geo) { say('This phone gives no location here. Paste the location instead.'); return; }
  say('Finding your location...');
  geo.getCurrentPosition(p => {
    const {latitude: lat, longitude: lon, accuracy} = p.coords, within = Math.round(accuracy);
    $(boxId).value = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
    say(accuracy > PLACE_ACCURACY
      ? `Your location (±${within} m) is in the Location box, but it may be off by that much. Wait under the open sky and tap Use my location again, or paste the location.`
      : `Your location (±${within} m) is in the Location box. ${next}`);
  }, () => say('Your location was not found. Turn on the GPS and allow location for the app, or paste the location.'),
  {enableHighAccuracy: true, timeout: 30000, maximumAge: 0});
}
function useMyPlace() { fillHere('mine-place', text => { $('mine-status').textContent = text; }, 'Type the name, then tap Save station.'); }

// The route by hand: its stations in order, each with ↑ ↓ ✕.
function renderHand() {
  $('hand-list').replaceChildren();
  handStops.forEach((s, i) => {
    const li = document.createElement('li'), text = document.createElement('span');
    text.textContent = stationLabel(s);
    const up = smallButton('↑', () => moveHand(i, i - 1), 'Move up'), down = smallButton('↓', () => moveHand(i, i + 1), 'Move down');
    up.disabled = i === 0;
    down.disabled = i === handStops.length - 1;
    li.append(text, up, down, smallButton('✕', () => { handStops.splice(i, 1); renderHand(); }, 'Remove'));
    $('hand-list').append(li);
  });
}
function moveHand(i, j) {
  [handStops[i], handStops[j]] = [handStops[j], handStops[i]];
  renderHand();
}

function addHandStop() {
  const say = text => { $('hand-status').textContent = text; };
  const s = findStation($('hand-station'));
  if (!s) { say('Type a station and tap it in the list below.'); return; }
  if (handStops.some(other => other.id === s.id)) { say(`${stationLabel(s)} is already on this route.`); return; }
  const best = nearestSegment(s.lat, s.lon, handStops);
  handStops.splice(best ? placeAt(best, handStops.length) : handStops.length, 0, s);
  $('hand-station').value = '';
  renderHand();
  say(`${stationLabel(s)} added in its place along the route. ↑ ↓ change the order.`);
}

const NO_CHANGE = 'Press Stop before changing the route; a visit in progress would not be saved.';

// Use this route: the route in use, and kept in My routes under its name (or its ends); a route of that name before
// is replaced.
function useHandRoute() {
  const say = text => { $('hand-status').textContent = text; };
  if (tracking) { say(NO_CHANGE); return; }
  if (handStops.length < 2) { say('Add at least two stations, in the order the train goes.'); return; }
  const list = handStops.slice();
  const name = $('hand-name').value.trim().replace(/\s+/g, ' ') || `${list[0].name} to ${list[list.length - 1].name}`;
  const entry = {name, ids: list.map(s => s.id)}, same = myRoutes.findIndex(r => r.name.toLowerCase() === name.toLowerCase());
  const kept = keepMyRoutes(same < 0 ? [...myRoutes, entry] : myRoutes.map((r, i) => (i === same ? entry : r)));
  useOwnRoute(list, `Route ready (made by hand): ${list.length} stations, about ${routeKm(list)} km. ` +
    (kept ? `Kept in My routes as "${name}". ` : 'It could not be kept in My routes: the phone has no room for it. ') +
    'In the list above, untick any station you do not want logged.');
}

function keepMyRoutes(list) {
  try { localStorage.setItem(MY_ROUTES_KEY, JSON.stringify(list)); }
  catch (e) { console.warn('Routes not saved', e); return false; }
  myRoutes = list;
  renderMyRoutes();
  return true;
}

function renderMyRoutes() {
  $('my-routes').replaceChildren();
  $('my-routes-title').hidden = !myRoutes.length;
  for (const r of myRoutes) {
    const li = document.createElement('li'), text = document.createElement('span');
    text.textContent = `${r.name} · ${r.ids.length} stations`;
    li.append(text, smallButton('Use', () => useMyRoute(r)), smallButton('Edit', () => editMyRoute(r)), smallButton('Delete', () => deleteMyRoute(r)));
    $('my-routes').append(li);
  }
}
function myRouteStops(r) {
  const byId = new Map(stations.map(s => [s.id, s]));
  return r.ids.map(id => byId.get(id));
}
function useMyRoute(r) {
  const say = text => { $('hand-status').textContent = text; };
  if (tracking) { say(NO_CHANGE); return; }
  const list = myRouteStops(r);
  if (!list.every(Boolean)) { say(`"${r.name}" cannot be used now: a station on it is not in the station list. Tap Edit to fix it.`); return; }
  useOwnRoute(list, `Route ready (My routes: "${r.name}"): ${list.length} stations, about ${routeKm(list)} km. In the list above, untick any station you do not want logged.`);
}
function editMyRoute(r) {
  const list = myRouteStops(r);
  handStops = list.filter(Boolean);
  $('hand-name').value = r.name;
  renderHand();
  $('hand-status').textContent = list.every(Boolean)
    ? `Editing "${r.name}": change it, then tap Use this route.`
    : `Editing "${r.name}": stations not in the station list were left out.`;
}
function deleteMyRoute(r) {
  if (confirm(`Delete the route "${r.name}"?`)) keepMyRoutes(myRoutes.filter(other => other !== r));
}

function setAllRouteStations(logged) {
  if (!route) return;
  skipIds = new Set(logged ? [] : route.map(s => s.id));
  if (!logged) for (const s of route) delete state[stationKey(s)];
  renderRouteList();
  saveActive();
}

// Adds a station the estimated route missed, at its place along the route; during a journey too, since only the
// route's stations are logged. The stations watched are taken afresh from the next fix on (lastActive).
function addRouteStation() {
  const say = text => { $('add-station-status').textContent = text; };
  if (!route) return;
  const s = findStation($('add-station'));
  if (!s) { say('Type a station and tap it in the list below.'); return; }
  if (route.some(other => other.id === s.id)) {
    skipIds.delete(s.id);
    say(`${stationLabel(s)} is already on the route; it will be logged.`);
  } else {
    // A station from the lists more than 25 km off the route is most likely another of the same name. One added by
    // the user goes on however far it is: the route runs straight from station to station, and the line (or a
    // freight corridor) can run far from that; the user knows where the station is, and is told how far it was.
    const best = nearestSegment(s.lat, s.lon), far = best && best.gap > 25000, km = best && Math.round(best.gap / 1000);
    if (!best || (far && s.source !== MY_SOURCE)) {
      say(`${stationLabel(s)} is ${best ? km + ' km' : 'too far'} from this route; not added.`);
      return;
    }
    route.splice(placeAt(best, route.length), 0, s);
    routeIndex = null;
    lastActive = null;
    say(far ? `${stationLabel(s)} added, ${km} km from the route.` : `${stationLabel(s)} added.`);
  }
  $('add-station').value = '';
  renderRouteList();
  saveActive();
}

