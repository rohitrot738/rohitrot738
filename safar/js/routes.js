async function fetchEdges(url, read) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  try {
    const r = await fetch(url, {signal: controller.signal});
    if (!r.ok) throw new Error(url + ' HTTP ' + r.status);
    const rows = read(await r.json());
    return Array.isArray(rows) ? rows : [];
  } catch (e) {
    console.warn('Route data did not load: ' + url, e);
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function getGraph() {
  if (edgeGraph) return edgeGraph;
  const inMetres = data => data && data.schema_version === 1 ? data.edges : null;
  let passing = [];   // the links that pass stations by, from the file that has the links to those stations
  const [osm, timetable, track] = await Promise.all([
    fetchEdges('osm-station-routes.json', inMetres),
    fetchEdges('edges.json', data => data),
    fetchEdges('track-links.json', data => { passing = data?.passing || []; return inMetres(data); })
  ]);
  const known = new Set(stations.map(s => s.id));
  const graph = new Map();
  const add = (a, b, metres) => {
    if (!known.has(a) || !known.has(b) || a === b || !Number.isFinite(metres) || metres <= 0) return;
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!graph.has(x)) graph.set(x, new Map());
      const links = graph.get(x);
      if (!links.has(y) || metres < links.get(y)) links.set(y, metres);
    }
  };
  for (const edge of timetable) if (Array.isArray(edge)) add(edge[0], edge[1], edge[2] * 1000);
  for (const edge of osm) if (Array.isArray(edge)) add(edge[0], edge[1], edge[2]);
  if (!graph.size) throw new Error('No route data');
  // Catalog stations that no link shorter than a long hop reaches: halts, cabins and block huts the timetable links
  // pass over. A route takes them in where they lie on its line (stationsOnLine).
  unlinked = stations.filter(s => !s.id.startsWith('OSM:')
    && ![...(graph.get(s.id)?.values() || [])].some(metres => metres <= LONG_HOP));
  // A link of the two can pass stations by that no other link joins to both sides. Such a link gives way to the links
  // from station to station along the track. A station only these reach is still taken in where it lies on a line.
  for (const edge of track) if (Array.isArray(edge)) add(edge[0], edge[1], edge[2]);
  for (const [a, b] of passing) { graph.get(a)?.delete(b); graph.get(b)?.delete(a); }
  edgeGraph = graph;
  return graph;
}

const LONG_HOP = 40000, LONG_HOP_PENALTY = 4; // a long jump skips stations; prefer the station-by-station line
const SNAP_LIMIT = 15000;                      // a station with no link joins the nearest linked stations this close

// Links for a station the network does not know: its nearest linked stations, by straight line plus a margin.
function snapLinks(graph, station, byId) {
  const near = [];
  for (const id of graph.keys()) {
    const s = byId.get(id), d = dist(station.lat, station.lon, s.lat, s.lon);
    if (d <= SNAP_LIMIT) near.push([id, Math.max(d * 1.3, 1)]);
  }
  return near.sort((a, b) => a[1] - b[1]).slice(0, 2);
}

function shortestRoute(graph, from, to, extra = new Map()) {
  const distances = new Map([[from, 0]]), previous = new Map(), queue = [[0, from]];
  function push(item) {
    queue.push(item);
    for (let i = queue.length - 1; i > 0;) {
      const parent = Math.floor((i - 1) / 2);
      if (queue[parent][0] <= queue[i][0]) break;
      [queue[parent], queue[i]] = [queue[i], queue[parent]];
      i = parent;
    }
  }
  function pop() {
    const first = queue[0], last = queue.pop();
    if (queue.length) {
      queue[0] = last;
      for (let i = 0;;) {
        let min = i, left = 2 * i + 1, right = left + 1;
        if (left < queue.length && queue[left][0] < queue[min][0]) min = left;
        if (right < queue.length && queue[right][0] < queue[min][0]) min = right;
        if (min === i) break;
        [queue[i], queue[min]] = [queue[min], queue[i]];
        i = min;
      }
    }
    return first;
  }
  while (queue.length) {
    const [cost, id] = pop();
    if (cost !== distances.get(id)) continue;
    if (id === to) {
      const ids = [id];
      while (ids[0] !== from) ids.unshift(previous.get(ids[0]));
      return ids;
    }
    const links = [...(graph.get(id) || []), ...(extra.get(id) || [])];
    for (const [next, metres] of links) {
      const candidate = cost + (metres > LONG_HOP ? metres * LONG_HOP_PENALTY : metres);
      if (candidate < (distances.get(next) ?? Infinity)) {
        distances.set(next, candidate);
        previous.set(next, id);
        push([candidate, next]);
      }
    }
  }
  return null;
}

// How much longer a path through other stations may be than the hop it replaces, in all and for each of its
// stations (measured from the hop's two ends); and how far off the straight line of a hop a station may lie
// (the extra metres of going by it) and how near another one it may be, before it counts as the same place.
const FILL_RATIO = 1.1, FILL_SLACK = 300, ON_LINE = 300;

// A link can pass stations by: an OSM link joins two stations it knows and passes the ones it does not, and a fast
// train's hop passes the halts. Where other stations make a path between the two ends of a hop that is hardly
// longer, and each of them lies between those ends, these are the stations the hop left out, in order.
function stationsBetween(graph, a, b, byId, used) {
  const direct = graph.get(a)?.get(b), A = byId.get(a), B = byId.get(b);
  if (!direct || direct > LONG_HOP || !A || !B) return [];
  const chord = dist(A.lat, A.lon, B.lat, B.lon);
  const limit = direct * FILL_RATIO + FILL_SLACK, reach = chord * FILL_RATIO + FILL_SLACK;
  const open = new Map([[a, 0]]), done = new Set(), previous = new Map();
  while (open.size) {
    let id = null, cost = Infinity;
    for (const [key, value] of open) if (value < cost) { id = key; cost = value; }
    open.delete(id);
    done.add(id);
    if (id === b) {
      const ids = [];
      for (let key = previous.get(b); key !== a; key = previous.get(key)) ids.unshift(key);
      return ids;
    }
    for (const [next, metres] of graph.get(id) || []) {
      if (done.has(next) || (id === a && next === b)) continue;
      if (next !== b) {
        const s = byId.get(next);
        if (used.has(next) || !s || dist(A.lat, A.lon, s.lat, s.lon) + dist(s.lat, s.lon, B.lat, B.lon) > reach) continue;
      }
      const candidate = cost + metres;
      if (candidate <= limit && candidate < (open.get(next) ?? Infinity)) {
        open.set(next, candidate);
        previous.set(next, id);
      }
    }
  }
  return [];
}

// The stations no link reaches (unlinked) that lie on the straight line of a hop, in order from its first end.
function stationsOnLine(a, b, byId, used) {
  const A = byId.get(a), B = byId.get(b);
  if (!A || !B) return [];
  const chord = dist(A.lat, A.lon, B.lat, B.lon), found = [];
  if (chord > LONG_HOP) return [];
  for (const s of unlinked) {
    if (used.has(s.id) || Math.abs(s.lat - A.lat) > 0.5 || Math.abs(s.lon - A.lon) > 0.5) continue;
    const fromA = dist(A.lat, A.lon, s.lat, s.lon), toB = dist(s.lat, s.lon, B.lat, B.lon);
    if (fromA >= ON_LINE && toB >= ON_LINE && fromA + toB - chord <= ON_LINE) found.push([fromA, s]);
  }
  found.sort((x, y) => x[0] - y[0]);
  const ids = [];
  let last = null;
  for (const [, s] of found) {
    if (last && dist(last.lat, last.lon, s.lat, s.lon) < ON_LINE) continue; // one place listed under two codes
    ids.push(s.id);
    last = s;
  }
  return ids;
}

// The shortest way goes link by link, and a link may pass stations by. This puts them back, so that every station
// of the line is on the route: first the ones other links know, then the ones no link reaches.
function fillRoute(graph, ids, byId) {
  const used = new Set(ids);
  for (let i = 0, added = 0; i < ids.length - 1 && added < 2000;) {
    const between = stationsBetween(graph, ids[i], ids[i + 1], byId, used);
    if (!between.length) { i++; continue; }
    ids.splice(i + 1, 0, ...between); // the first new hop is looked at again
    between.forEach(id => used.add(id));
    added += between.length;
  }
  for (let i = 0; i < ids.length - 1; i++) {
    const onLine = stationsOnLine(ids[i], ids[i + 1], byId, used);
    ids.splice(i + 1, 0, ...onLine);
    onLine.forEach(id => used.add(id));
    i += onLine.length;
  }
  return ids;
}

async function selectRoute() {
  if (tracking) {
    $('route-status').textContent = 'Press Stop before changing the route; a visit in progress would not be saved.';
    return;
  }
  const from = findStation($('origin')), to = findStation($('destination'));
  if (!from || !to || from.id === to.id) {
    $('route-status').textContent = stations.length ? 'Type the start and end stations and tap each in the list below; they must be different.' : 'The station list is not ready yet.';
    return;
  }
  // Via stations the route must pass through, in order; an empty box is skipped.
  const boxes = [['origin', from]];
  for (let i = 1; i <= viaCount; i++) {
    if (!$('via-' + i).value.trim()) continue;
    const via = findStation($('via-' + i));
    if (!via) {
      $('route-status').textContent = `Via station ${i} not found. Type it and tap it in the list below, or empty the box.`;
      return;
    }
    boxes.push(['via-' + i, via]);
  }
  boxes.push(['destination', to]);
  const stops = boxes.map(box => box[1]);
  if (stops.some((stop, i) => i && stop.id === stops[i - 1].id)) {
    $('route-status').textContent = 'Stations that follow one another must be different (start, via, end).';
    return;
  }
  // Each box shows the station that was found, by name and code, also when only its code was typed, and the
  // list of suggestions under it is put away.
  for (const [id, station] of boxes) setBox(id, station);
  $('find-route').disabled = true;
  $('start').disabled = true;
  $('route-status').textContent = 'Finding the route...';
  try {
    const graph = await getGraph();
    const byId = new Map(stations.map(s => [s.id, s]));
    const extra = new Map();
    for (const end of new Set(stops)) {
      if (graph.has(end.id)) continue;
      for (const [id, metres] of snapLinks(graph, end, byId)) {
        if (!extra.has(end.id)) extra.set(end.id, []);
        if (!extra.has(id)) extra.set(id, []);
        extra.get(end.id).push([id, metres]);
        extra.get(id).push([end.id, metres]);
      }
    }
    const ids = [from.id];
    for (let i = 1; i < stops.length; i++) {
      const leg = shortestRoute(graph, stops[i - 1].id, stops[i].id, extra);
      if (!leg) throw new Error('No route between these stations');
      ids.push(...leg.slice(1));
    }
    const found = fillRoute(graph, ids, byId).map(id => byId.get(id));
    const viaNames = stops.slice(1, -1).map(stop => stop.name).join(', ');
    useRoute(found, `Route ready${viaNames ? ` (via ${viaNames})` : ''}: ${found.length} stations, about ${routeKm(found)} km (shortest path, estimated). In the list above, untick any station you do not want logged.`);
  } catch (e) {
    console.warn('Could not make the route', e);
    const noPath = e.message === 'No route between these stations';
    const reason = noPath
      ? 'no path found between these stations. Try another station nearby, or make the route by hand.'
      : `${e.message}.`;
    $('route-status').textContent = `Could not make the route: ${reason}${route ? ' The route chosen before is still in use.' : ''}`;
    // The route by hand is offered (its page), with the stations chosen above in it when it is empty.
    $('hand-open').hidden = !noPath;
    if (noPath) {
      $('hand-card').open = true;
      if (!handStops.length) { handStops = stops.slice(); renderHand(); }
    }
  } finally {
    $('find-route').disabled = false;
    $('start').disabled = false;
  }
}

// Where the fix sits on the chosen route: the index of the station ahead, or null when the train is off it.
// The route's stations with a tick each: an unticked station is never logged. Ticks can change during a journey.
function renderRouteList() {
  $('route-list').replaceChildren();
  if (!route) return;
  for (const s of route) {
    const li = document.createElement('li'), label = document.createElement('label');
    const box = document.createElement('input'), name = document.createElement('span');
    box.type = 'checkbox';
    box.checked = !skipIds.has(s.id);
    box.onchange = () => {
      if (box.checked) skipIds.delete(s.id);
      else { skipIds.add(s.id); delete state[stationKey(s)]; }
      // A station the route passes twice has two rows; keep them in step.
      if (route.filter(other => other.id === s.id).length > 1) renderRouteList();
      else showRouteChoice();
      saveActive();
    };
    name.textContent = stationLabel(s);
    label.append(box, name);
    li.append(label);
    $('route-list').append(li);
  }
  showRouteChoice();
}

function showRouteChoice() {
  const chosen = route.filter(s => !skipIds.has(s.id)).length;
  $('route-choice').textContent = `${chosen} / ${route.length} stations will be logged. Untick any you do not want logged.`;
  saveRoute();
}

// The route, its ticks and the boxes above are kept on the phone on every change, so they are still there after
// the app is closed. "Save karein" confirms that and folds the list away.
function saveRoute() {
  try {
    if (!route) { localStorage.removeItem(ROUTE_KEY); return; }
    const box = id => ({value: $(id).value, id: $(id).dataset?.stationId || null});
    localStorage.setItem(ROUTE_KEY, JSON.stringify({
      route: route.map(s => s.id), skip: [...skipIds], origin: box('origin'), destination: box('destination'),
      via: [1, 2, 3].slice(0, viaCount).map(i => box('via-' + i))
    }));
  } catch (e) { console.warn('Route not saved', e); }
}

function restoreRoute() {
  if (route || !stations.length) return;
  try {
    const saved = JSON.parse(localStorage.getItem(ROUTE_KEY) || 'null');
    if (!saved || !Array.isArray(saved.route)) return;
    const byId = new Map(stations.map(s => [s.id, s]));
    const ids = saved.route.map(id => byId.get(id));
    if (ids.length < 2 || !ids.every(Boolean)) return;
    route = ids;
    skipIds = new Set(Array.isArray(saved.skip) ? saved.skip : []);
    const fill = (id, box) => {
      if (!box || typeof box.value !== 'string') return;
      $(id).value = box.value;
      if (box.id && $(id).dataset) $(id).dataset.stationId = box.id;
    };
    fill('origin', saved.origin);
    fill('destination', saved.destination);
    (Array.isArray(saved.via) ? saved.via.slice(0, 3) : []).forEach((box, i) => {
      viaCount = i + 1;
      $('via-row-' + viaCount).hidden = false;
      fill('via-' + viaCount, box);
    });
    if (viaCount === 3) $('add-via').hidden = true;
    renderRouteList();
    $('route-details').hidden = false;
    const chosen = route.filter(s => !skipIds.has(s.id)).length;
    routeNote(`Saved route: ${route[0].name} to ${route[route.length - 1].name}. ${chosen} / ${route.length} stations will be logged.`);
  } catch (e) { console.warn('The saved route did not open', e); }
}

function confirmRouteSaved() {
  if (!route) return;
  saveRoute();
  $('route-details').open = false;
  const chosen = route.filter(s => !skipIds.has(s.id)).length;
  routeNote(`Saved: ${route[0].name} to ${route[route.length - 1].name}, ${chosen} / ${route.length} stations will be logged. It stays when the app is closed.`);
}

function clearRoute() {
  if (tracking) { routeNote('Press Stop before removing the route.'); return; }
  forgetRoute();
  $('route-status').textContent = 'Route removed. Choose a route to start a journey; the log is kept.';
  showScreen('route');
}
function forgetRoute() {
  route = null; routeIndex = null; skipIds = new Set(); state = {};
  $('route-list').replaceChildren();
  $('route-details').hidden = true;
  routeNote('');
  saveRoute();
}

// A route becomes the one in use: found by Find route, made by hand, or taken from My routes.
function useRoute(list, note) {
  $('hand-open').hidden = true;
  route = list;
  routeIndex = null;
  state = {};
  skipIds = new Set();
  renderRouteList();
  $('route-details').hidden = false;
  $('route-details').open = true;
  routeNote(note);
  $('route-status').textContent = '';
  showNext('Next station: press Start and wait for the location.', 'Next: press Start and wait for the location.');
  showScreen('main');
}
function routeKm(list) {
  let metres = 0;
  list.forEach((s, i) => { if (i) metres += dist(list[i - 1].lat, list[i - 1].lon, s.lat, s.lon); });
  return Math.round(metres / 1000);
}
function setBox(id, s) {
  $(id).value = stationLabel(s);
  if ($(id).dataset) $(id).dataset.stationId = s.id;
  $(id + '-options').replaceChildren();
}
// A route of the user's own: the boxes above show its ends, with no via station.
function useOwnRoute(list, note) {
  resetVia();
  setBox('origin', list[0]);
  setBox('destination', list[list.length - 1]);
  useRoute(list, note);
}

