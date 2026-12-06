function parseStations(rows, source = 'DataMeet + project fallback') {
  if (!Array.isArray(rows) || (!rows.length && source !== 'OpenStreetMap')) throw new Error('The station list is empty');
  const parsed = rows.filter(r => Array.isArray(r) && typeof r[0] === 'string' &&
    typeof r[1] === 'string' && Number.isFinite(r[2]) && Number.isFinite(r[3]))
    .map(([id, name, lat, lon, code]) => (typeof code === 'string' && code ? {id, name, lat, lon, source, code} : {id, name, lat, lon, source}));
  if (!parsed.length && source !== 'OpenStreetMap') throw new Error('The station list is not valid');
  return parsed;
}

// A catalog station's id is its station code. An OpenStreetMap station has an internal id, which is not shown, and
// a code of its own when OSM has one.
function stationCode(s) { return s.code || (s.id && !/^(OSM|MY):/.test(s.id) ? s.id : ''); }
function stationLabel(s) { const code = stationCode(s); return code ? `${s.name} (${code})` : s.name; }

// Both lists together. An OSM station keeps its code only when the catalog has no station of that code, nor one
// renamed to it (DDU is the catalog's MGS), so a code names one station.
// Within a kilometre of that catalog station it is the same station (sameAs), still offered and still on its OSM
// routes, but not logged beside it; farther off, one of the two places is wrong, and each is watched on its own,
// unless the user has put the catalog station somewhere (places): then that is where the station is.
function combineStations(catalog, osmCatalog) {
  const byCode = new Map(catalog.map(s => [s.id, s]));
  for (const id of Object.keys(RENAMED)) if (byCode.has(id) && !byCode.has(RENAMED[id][0])) byCode.set(RENAMED[id][0], byCode.get(id));
  return [...catalog, ...osmCatalog.map(s => {
    const same = s.code && byCode.get(s.code);
    if (!same) return s;
    return dist(s.lat, s.lon, same.lat, same.lon) <= 1000 || places[same.id] ? {...s, code: undefined, sameAs: same.id} : {...s, code: undefined};
  })];
}

// Stations renamed since the catalog was made: catalog code -> [today's code, today's name], so both find them.
const RENAMED = {
  MGS: ['DDU', 'Deen Dayal Upadhyaya Jn'], ALD: ['PRYJ', 'Prayagraj Jn'], ALY: ['PRRB', 'Prayagraj Rambagh'],
  PRG: ['PYGS', 'Prayagraj Sangam'], MUV: ['BSBS', 'Banaras'], FD: ['AYC', 'Ayodhya Cantt'],
  JHS: ['VGLJ', 'Virangana Lakshmibai Jhansi'], HBJ: ['RKMP', 'Rani Kamlapati'],
  BCT: ['MMCT', 'Mumbai Central'], CSTM: ['CSMT', 'Chhatrapati Shivaji Maharaj Terminus']
};

// Best matches first: the exact code, then codes starting with the text, then names starting with it, then names
// containing it. Without the order a short code was pushed out of the list by every name that contains it.
function searchStations(text, limit = 40) {
  const found = [];
  for (const s of stations) {
    const id = s.id.toUpperCase(), code = stationCode(s).toUpperCase(), name = s.name.toUpperCase(), renamed = RENAMED[s.id];
    const newId = renamed ? renamed[0] : '', newName = renamed ? renamed[1].toUpperCase() : '';
    let rank;
    if (code === text || newId === text) rank = 0;
    else if ((code && code.startsWith(text)) || newId.startsWith(text)) rank = 1;
    else if (name.startsWith(text) || newName.startsWith(text)) rank = 2;
    else if (name.includes(text) || newName.includes(text) || id.startsWith(text)) rank = 3;
    else continue;
    found.push([rank, s]);
  }
  found.sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length || (a[1].name < b[1].name ? -1 : a[1].name > b[1].name ? 1 : 0));
  return found.slice(0, limit).map(item => item[1]);
}

// "changed" is called whenever what is in the box is changed by hand, "chosen" with the station picked from the list
// (a box with it is not one of the route's).
function stationSuggestions(inputId, listId, changed, chosen) {
  const input = $(inputId);
  // Keeps the box and its list above the keyboard.
  input.onfocus = () => input.scrollIntoView?.({block: 'start', behavior: 'smooth'});
  input.oninput = () => {
    if (input.dataset) delete input.dataset.stationId;
    changed?.();
    if (route && tracking && !chosen) $('route-status').textContent = `Chosen route: ${route[0].name} to ${route[route.length - 1].name}. To change it, press Stop, then Find route.`;
    const text = input.value.trim().toUpperCase();
    const list = $(listId);
    list.replaceChildren();
    if (!text) return;
    for (const s of searchStations(text)) {
      const option = document.createElement('button'), renamed = RENAMED[s.id];
      option.type = 'button';
      option.className = 'alt';
      option.textContent = stationLabel(s) + (renamed ? ` — now ${renamed[1]} (${renamed[0]})` : '') +
        (s.source === MY_SOURCE ? ' — added by you' : '');
      option.onclick = () => {
        input.value = stationLabel(s);
        if (input.dataset) input.dataset.stationId = s.id;
        list.replaceChildren();
        chosen?.(s);
      };
      list.append(option);
    }
  };
}

function findStation(input) {
  const picked = input.dataset?.stationId;
  if (picked) {
    const byId = stations.find(s => s.id === picked);
    if (byId && stationLabel(byId) === input.value) return byId;
  }
  const value = input.value.trim().toUpperCase();
  // A station's own code or id first; a renamed station's new code only when no station carries that code itself.
  const own = stations.filter(s => s.id.toUpperCase() === value || stationCode(s).toUpperCase() === value);
  if (own.length === 1) return own[0];
  const matches = stations.filter(s => s.id.toUpperCase() === value || stationCode(s).toUpperCase() === value ||
    RENAMED[s.id]?.[0] === value || stationLabel(s).toUpperCase() === value || s.name.toUpperCase() === value);
  return matches.length === 1 ? matches[0] : null;
}

