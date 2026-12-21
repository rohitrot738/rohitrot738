// What the checks share: the page put together as the app ships it, a stand-in for its browser (setup), and helpers.
// The tests run on Indian time, as the phone of the app's user does: times the app writes in the phone's own time are
// then told apart from UTC ones.
process.env.TZ = 'Asia/Kolkata';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');
const path = require('path');

// The app's folder (safar/), where its data files are.
const SAFAR = path.join(__dirname, '..');

// The page as the app ships it: index.html with app.css and js/ put in it (assemble.cjs, as scripts/build_www.sh does).
const html = require('../assemble.cjs').assemble();
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
// SAFAR_FILES=separate runs the page's files one by one, as a browser does that opens safar/index.html itself.
const separateFiles = process.env.SAFAR_FILES === 'separate' && require('../assemble.cjs').scriptFiles()
  .map(file => new vm.Script(fs.readFileSync(file, 'utf8'), {filename: file}));

// What the page writes to its console. Many checks make things go wrong on purpose (no network, a full storage), and
// the page says so there; it is kept here and shown only when a check fails (SAFAR_LOG=all shows it as it comes).
const pageMessages = [];
const pageConsole = Object.assign(Object.create(console), process.env.SAFAR_LOG === 'all' ? {} : {
  log: (...items) => pageMessages.push(['log', items]),
  info: (...items) => pageMessages.push(['info', items]),
  warn: (...items) => pageMessages.push(['warn', items]),
  error: (...items) => pageMessages.push(['error', items])
});

// WebCrypto's SHA-256, answered at once. Node's own answers from another thread, later than the rest of the page's
// work that the checks wait for (they wait for the page's promises, not for time).
const subtle = {
  async digest(algorithm, data) {
    assert.equal(algorithm, 'SHA-256');
    const out = require('crypto').createHash('sha256').update(Buffer.from(data)).digest();
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
  }
};

// browser: more of navigator, as the battery (getBattery).
function setup(fetch, saved, capacitor = null, screen = null, browser = null) {
  const elements = {};
  function element() {
    return {
      textContent: '', value: 'auto', children: [], style: {}, dataset: {},
      append(...items) { this.children.push(...items); },
      replaceChildren(...items) { this.children = items; this.textContent = ''; },
      click() {}
    };
  }
  const documentElement = Object.assign(element(), {style: {setProperty(name, value) { this[name] = value; }}});
  const document = {getElementById(id) { return elements[id] ||= element(); }, createElement: element, body: elements.body = element(), documentElement};
  const store = new Map(saved || []);
  const localStorage = {getItem: k => store.get(k) || null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k)};
  const watches = [], currents = [];
  const geolocation = {
    watchPosition(success, error, options) { watches.push({success, error, options}); return watches.length; },
    clearWatch(id) { watches[id - 1].cleared = true; },
    getCurrentPosition(success, error, options) { currents.push({success, error, options}); }
  };
  const context = {document, localStorage, navigator: {geolocation, ...browser}, window: {Capacitor: capacitor, ...screen}, fetch, AbortController, setTimeout, clearTimeout, setInterval: (fn, ms) => { (elements.intervals ||= []).push({fn, ms}); elements.clockTick = fn; return 0; }, String,
    console: pageConsole, Date, Math, Number, JSON, Blob, URL, TextEncoder, crypto: {subtle}, confirm: () => true};
  if (separateFiles) {
    vm.createContext(context);
    for (const file of separateFiles) file.runInContext(context);
  } else vm.runInNewContext(script, context);
  return {elements, store, watches, currents, context};
}

// A route-list row is <li><label><input type=checkbox><span>name</span></label></li>.
const rowName = li => li.children[0].children[1].textContent;
// A line of the full-screen clock: its parts' text together. The time as the log writes it.
const lineText = el => el.children.map(part => part.textContent).join('');
const clockTime = t => new Date(t).toLocaleTimeString('hi-IN', {hour12: false});
const rowBox = li => li.children[0].children[0];
const fix = (lat, t, speed = 10, accuracy = 10) =>
  ({coords: {latitude: lat, longitude: 77, accuracy, speed}, timestamp: t});
const flush = () => new Promise(resolve => setImmediate(resolve));
const routeSummary = {
  station_seeds: 100, station_codes_with_candidate_route_edges: 90,
  station_catalog_records: 8702, candidate_station_route_edges: 80,
  osm_snapshot_timestamp: '2026-11-05T21:23:02Z',
  status: 'candidate paths only; no train timetable, train-specific route, or live train position'
};
const stationFetcher = (rows, osmRows = []) => async url => ({
  ok: true,
  json: async () => url === 'stations.json' ? rows
    : url === 'osm-stations.json' ? osmRows
    : routeSummary
});
// A data file of the app.
const read = name => JSON.parse(fs.readFileSync(path.join(SAFAR, name), 'utf8'));
// Fixes along longitude 77, [lat, time, speed] each; and the log's entries as [type, name, from, to].
const glide = (app, steps) => { for (const [lat, t, speed] of steps) app.watches[0].success(fix(lat, t, speed)); };
const entriesOf = app => JSON.parse(app.store.get('trainlog') || '[]').map(e => [e.type, e.name, e.arr ?? e.t, e.dep ?? null]);
// A CSV download in its parts: the lines above the journey log's line of column names (the train details, and an
// empty line), and the log's rows under it.
const LOG_HEAD = 'Station,Station Code,Halt/Pass,Arrival,Departure,Passing speed (km/h),Top speed on the way (km/h),Remark';
const csvParts = text => {
  const lines = text.split('\n'), at = lines.indexOf(LOG_HEAD);
  assert.ok(at >= 0, text);
  return {top: lines.slice(0, at), rows: lines.slice(at + 1)};
};

// A page as the scanner (SafarScan) reads it: rows of [x, text] cells at a height, the page slanted (each line's
// corners say so), and the lines in no particular order, as ML Kit gives them, by blocks.
function scanned(rows, {slope = 0.03, codes = []} = {}) {
  const lines = [];
  for (const [y, ...cells] of rows) {
    for (const [x, text] of cells) {
      const width = 13 * text.length, height = 28, top = y + slope * x, end = top + slope * width;
      lines.push({text, box: [x, Math.round(Math.min(top, end)), x + width, Math.round(Math.max(top, end) + height)],
        corners: [[x, top], [x + width, end], [x + width, end + height], [x, top + height]].map(p => p.map(Math.round))});
    }
  }
  const order = lines.map((line, i) => [(i * 7919) % lines.length, line]).sort((p, q) => p[0] - q[0]);
  return {width: 1654, height: 2339, lines: order.map(p => p[1]), codes};
}

module.exports = {scanned, fs, vm, assert, SAFAR, html, script, pageMessages, setup, rowName, lineText, clockTime, rowBox, fix, flush,
  routeSummary, stationFetcher, read, glide, entriesOf, LOG_HEAD, csvParts};
