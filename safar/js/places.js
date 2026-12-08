// ---- Stations the user adds, with their location, and routes made by hand.
function useStations(list) { listed = list; stations = [...list, ...myStations]; }
// ---- Station locations changed on the phone: kept by station id and put on the stations of the lists (DataMeet and
// project, OpenStreetMap) before the two are combined, so all of the app goes by them and a new list keeps them. A
// station of the user's own has its own record changed instead.
function withPlaces(list) { return list.map(s => (places[s.id] ? {...s, ...places[s.id]} : s)); }
function useLists(catalog, osm) {
  catalogList = catalog;
  osmList = osm;
  useStations(combineStations(withPlaces(catalog), withPlaces(osm)));
}
// The list's own location of a station; none for a station of the user's own.
function listPlace(s) {
  if (s.source === MY_SOURCE) return null;
  const original = catalogList.find(item => item.id === s.id) || osmList.find(item => item.id === s.id);
  return original ? {lat: original.lat, lon: original.lon} : null;
}
// The station a change of location goes to: for an OpenStreetMap station with a catalog station of its code (the
// same station, or one place of the two wrong), the catalog station; then the twin counts as the same station.
function loggedStation(s) {
  const code = s.sameAs || (s.id.startsWith('OSM:') ? osmList.find(item => item.id === s.id)?.code : null);
  return (code && stations.find(other => other.id === code || RENAMED[other.id]?.[0] === code)) || s;
}
// A station's location changed (place: {lat, lon}), or put back to the list's (null). False when it could not be kept.
function setPlace(s, place) {
  if (s.source === MY_SOURCE) {
    const mine = myStations.find(other => other.id === s.id);
    if (!mine || !place) return false;
    return replaceMine(myStations.map(other => (other === mine ? {...mine, lat: place.lat, lon: place.lon} : other)));
  }
  const next = {...places};
  if (place) next[s.id] = {lat: place.lat, lon: place.lon};
  else delete next[s.id];
  try { localStorage.setItem(PLACES_KEY, JSON.stringify(next)); }
  catch (e) { console.warn('Station location not saved', e); return false; }
  places = next;
  refreshStations();
  return true;
}
// The lists combined again after a change: the route in use and the one made by hand take the new stations, and
// Find route's network is made again.
function refreshStations() {
  useStations(combineStations(withPlaces(catalogList), withPlaces(osmList)));
  const byId = new Map(stations.map(s => [s.id, s])), now = s => byId.get(s.id) || s;
  if (route) route = route.map(now);
  handStops = handStops.map(now);
  edgeGraph = null;
  renderHand();
}

// The Station locations page. The station chosen there is kept by its id: a change makes the station objects anew.
let placeStation = null;
const coordsOf = p => `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`;
function placeText(s) {
  if (s.source === MY_SOURCE) return `${stationLabel(s)} — added by you: ${coordsOf(s)}.`;
  return `${stationLabel(s)} — from ${s.source === 'OpenStreetMap' ? 'OpenStreetMap' : 'DataMeet'}. The list's location: ${coordsOf(listPlace(s) || s)}.` +
    (places[s.id] ? ` Set by you: ${coordsOf(s)}.` : '');
}
function renderPlaces() {
  const s = stations.find(other => other.id === placeStation), changed = stations.filter(other => places[other.id]);
  $('places-chosen').textContent = s ? placeText(s) : '';
  $('places-back').hidden = !(s && places[s.id]);
  $('places-title').hidden = !changed.length;
  $('places-list').replaceChildren(...changed.map(other => {
    const li = document.createElement('li'), text = document.createElement('span');
    text.textContent = `${stationLabel(other)} · ${coordsOf(other)}`;
    li.append(text, smallButton("Back to the list's location", () => placeBack(other)));
    return li;
  }));
}
function choosePlace(s) {
  placeStation = loggedStation(s).id;
  $('places-status').textContent = '';
  renderPlaces();
}
function savePlace() {
  const say = text => { $('places-status').textContent = text; };
  const s = stations.find(other => other.id === placeStation);
  if (!s) { say('Choose a station from the list first.'); return; }
  const place = readPlace($('places-place').value);
  if (!place) { say('The location is not clear: paste two numbers (25.5489, 84.6626) or a Google Maps link.'); return; }
  if (!setPlace(s, place)) { say('Not saved: the phone has no room for it.'); return; }
  $('places-place').value = '';
  say(`${stationLabel(s)} is now at ${coordsOf(place)}.`);
  renderPlaces();
}
function placeBack(s) {
  if (!setPlace(s, null)) { $('places-status').textContent = 'Not saved: the phone has no room for it.'; return; }
  $('places-status').textContent = `${stationLabel(s)} is back at the list's location.`;
  renderPlaces();
}

// ---- The station locations changed, the user's own stations and routes in one file, to take them to another phone
// (they are kept on this phone only, and not in Android's backup). Loading one adds to what is here: a station
// location or a station of the file replaces the same one here, and a route the one of the same name.
const STATIONS_FILE = 'safar-saathi-stations';
const mineRecord = ({id, name, code, lat, lon}) => (code ? {id, name, code, lat, lon} : {id, name, lat, lon});
function stationsFileText() {
  return JSON.stringify({app: STATIONS_FILE, version: 1, saved: new Date().toISOString(), places,
    myStations: myStations.map(mineRecord), myRoutes}, null, 1);
}
function stationsFileName(now = new Date()) {
  const two = n => String(n).padStart(2, '0');
  return `${STATIONS_FILE}-${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}.json`;
}
// say: tells the user what happened, under the buttons that were pressed.
async function exportStations(say) {
  if (!Object.keys(places).length && !myStations.length && !myRoutes.length) {
    say('Nothing to save yet: no station location changed, no station of your own and no route.');
    return;
  }
  const name = stationsFileName();
  try {
    const result = await saveFile(name, stationsFileText(), 'application/json');
    say(result.saved ? `Saved to Download: ${result.name || name}` : result.shared ? `Choose where to send ${result.name || name}` : `Saved as ${name}`);
  } catch (e) {
    say(`Could not save the file: ${e?.message || e}`);
  }
}
// Takes in a file's text; answers what to tell the user.
function importStations(text) {
  if (tracking) return 'Press Stop before loading a file.';
  let data = null;
  try { data = JSON.parse(text); } catch (e) { /* not JSON: said below */ }
  if (!data || data.app !== STATIONS_FILE) return 'This is not a file made by "Save to a file".';
  const newPlaces = cleanPlaces(data.places);
  const newMine = cleanMine(Array.isArray(data.myStations) ? data.myStations : []);
  const newRoutes = cleanRoutes(Array.isArray(data.myRoutes) ? data.myRoutes : []);
  const placeCount = Object.keys(newPlaces).length;
  if (!placeCount && !newMine.length && !newRoutes.length) return 'The file has no station locations, stations or routes in it.';
  const nextPlaces = {...places, ...newPlaces};
  const mineIds = new Set(newMine.map(s => s.id)), routeNames = new Set(newRoutes.map(r => r.name));
  const nextMine = [...myStations.filter(s => !mineIds.has(s.id)), ...newMine];
  const nextRoutes = [...myRoutes.filter(r => !routeNames.has(r.name)), ...newRoutes];
  // All three are kept, or none: what was there is put back when the phone has no room.
  const keys = [PLACES_KEY, MY_STATIONS_KEY, MY_ROUTES_KEY], before = keys.map(key => localStorage.getItem(key));
  try {
    localStorage.setItem(PLACES_KEY, JSON.stringify(nextPlaces));
    localStorage.setItem(MY_STATIONS_KEY, JSON.stringify(nextMine.map(mineRecord)));
    localStorage.setItem(MY_ROUTES_KEY, JSON.stringify(nextRoutes));
  } catch (e) {
    console.warn('Stations file not loaded', e);
    keys.forEach((key, i) => {
      try { if (before[i] === null) localStorage.removeItem(key); else localStorage.setItem(key, before[i]); } catch (e2) { /* left as it is */ }
    });
    return 'Not loaded: the phone has no room for it.';
  }
  places = nextPlaces;
  myStations = nextMine;
  myRoutes = nextRoutes;
  refreshStations();
  renderMine();
  renderMyRoutes();
  renderPlaces();
  const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  return `Loaded ${count(placeCount, 'station location', 'station locations')}, ` +
    `${count(newMine.length, 'station of your own', 'stations of your own')} and ${count(newRoutes.length, 'route', 'routes')}.`;
}

// A place typed or pasted: two numbers, latitude first ("25.5489, 84.6626"), degrees ("25°32'56"N 84°37'45"E"), or
// a map link with them in it. Google Maps puts a place's pin in its link as !3d<lat>!4d<lon>, apart from the middle
// of the map (@lat,lon), and the pin is the place.
function readPlace(text) {
  try { text = decodeURIComponent(text); } catch (e) { /* not a link: read as it is */ }
  let lat, lon;
  const pin = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/.exec(text);
  const degrees = /(\d{1,3}(?:\.\d+)?)\s*°\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′’]\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*(?:["″”]|'')\s*)?([NSEW])[\s,;+]*(\d{1,3}(?:\.\d+)?)\s*°\s*(?:(\d{1,2}(?:\.\d+)?)\s*['′’]\s*)?(?:(\d{1,2}(?:\.\d+)?)\s*(?:["″”]|'')\s*)?([NSEW])/i.exec(text);
  // The latitude with its decimals, so that two plain numbers in a text ("platform 2, 3 km") are not taken for one.
  const pair = /(?<![\d.])(-?\d{1,2}\.\d+)\s*[,;\s]\s*\+?(-?\d{1,3}(?:\.\d+)?)(?![\d.])/.exec(text);
  if (pin) [lat, lon] = [Number(pin[1]), Number(pin[2])];
  else if (degrees) {
    const value = (d, m, sec, side) => (Number(d) + (Number(m) || 0) / 60 + (Number(sec) || 0) / 3600) * (/[SW]/i.test(side) ? -1 : 1);
    const first = value(degrees[1], degrees[2], degrees[3], degrees[4]), second = value(degrees[5], degrees[6], degrees[7], degrees[8]);
    [lat, lon] = /[NS]/i.test(degrees[4]) ? [first, second] : [second, first];
  } else if (pair) [lat, lon] = [Number(pair[1]), Number(pair[2])];
  return goodPlace(lat, lon) ? {lat, lon} : null;
}

