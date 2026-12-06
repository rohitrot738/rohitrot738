// The tests run on Indian time, as the phone of the app's user does: times the app writes in the phone's own time are
// then told apart from UTC ones.
process.env.TZ = 'Asia/Kolkata';
const fs = require('fs');
const vm = require('vm');
const assert = require('assert');

const html = fs.readFileSync(require('path').join(__dirname, 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];

function setup(fetch, saved, capacitor = null, screen = null) {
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
  const context = {document, localStorage, navigator: {geolocation}, window: {Capacitor: capacitor, ...screen}, fetch, AbortController, setTimeout, clearTimeout, setInterval: (fn, ms) => { (elements.intervals ||= []).push({fn, ms}); elements.clockTick = fn; return 0; }, String,
    console, Date, Math, Number, JSON, Blob, URL, confirm: () => true};
  vm.runInNewContext(script, context);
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

(async () => {
  let requests = 0;
  const app = setup(async url => {
    if (url === 'stations.json') {
      requests++;
      return {ok: true, json: async () => [['TST', 'Test Station', 28, 77]]};
    }
    if (url === 'osm-stations.json') return {ok: true, json: async () => [['OSM:77', 'Mapped Test', 28.1, 77]]};
    if (url === 'osm-station-route-summary.json') return {ok: true, json: async () => routeSummary};
    throw new Error('unexpected URL ' + url);
  });
  app.elements.start.onclick();
  app.watches[0].success(fix(28, 100000));
  await flush();
  assert.equal(requests, 1);
  assert.equal(JSON.parse(app.store.get('safar-stations-v2')).osm.length, 1);
  assert.match(app.elements.now.textContent, /Test Station/);
  assert.match(app.elements['data-status'].textContent, /ready/);
  assert.equal(app.elements['data-status'].hidden, true);
  assert.doesNotMatch(html, /network-status|App updates dekhein|suffer-sathi-updates/);
  // The log's colours: amber for a halt, green for a pass. (A style rewrite once dropped these rules.)
  assert.match(html, /\.stop\{border-left:4px solid #f59e0b\}/);
  assert.match(html, /\.pass\{border-left:4px solid #22c55e\}/);
  app.watches[0].success(fix(28.01, 160000));
  assert.equal(JSON.parse(app.store.get('trainlog'))[0].name, 'Test Station');
  assert.equal(JSON.parse(app.store.get('trainlog'))[0].id, 'TST');
  assert.equal(JSON.parse(app.store.get('trainlog'))[0].source, 'DataMeet + project fallback');
  assert.equal(JSON.parse(app.store.get('trainlog'))[0].type, 'pass');
  // The full-screen clock's log line: the latest entry in short, the station and when it was passed, marked green.
  const passEntry = JSON.parse(app.store.get('trainlog'))[0];
  assert.equal(lineText(app.elements['clock-log'].children[0]), `▸ Last: Test Station (TST) · ${clockTime(passEntry.t)}`);
  assert.equal(app.elements['clock-log'].children[0].className, 'head pass');
  // Its next-station line follows the main screen's, in short.
  app.watches[0].success(fix(28.02, 200000, 10, 600));
  assert.equal(app.elements.next.textContent, 'GPS accuracy is low; the next station cannot be worked out.');
  assert.equal(lineText(app.elements['clock-next']), 'Next: GPS accuracy is low.');

  const halt = setup(stationFetcher([['HLT', 'Halt', 28, 77]]));
  halt.elements.start.onclick();
  halt.watches[0].success(fix(28, 100000, 0));
  await flush();
  halt.watches[0].success(fix(28, 140000, 0));
  halt.watches[0].success(fix(28, 145000, 10));
  halt.watches[0].success(fix(28.01, 160000, 10));
  const event = JSON.parse(halt.store.get('trainlog'))[0];
  assert.equal(event.type, 'halt');
  assert.equal(event.arr, 100000);
  assert.equal(event.dep, 145000);
  // A halt in the clock's log line: from when to when it stood, marked amber.
  assert.equal(lineText(halt.elements['clock-log'].children[0]), `▸ Last: Halt (HLT) · ${clockTime(100000)}–${clockTime(145000)}`);
  assert.equal(halt.elements['clock-log'].children[0].className, 'head stop');

  let nativeCallback, removedNativeWatcher = false;
  const nativeCapacitor = {
    isNativePlatform: () => true,
    registerPlugin: name => {
      if (name === 'SafarBuffer') return {drain: async () => ({fixes: []}), clear: async () => {}};
      assert.equal(name, 'BackgroundGeolocation');
      return {
        addWatcher: async (_options, callback) => { nativeCallback = callback; return 'native-watch'; },
        removeWatcher: async ({id}) => { assert.equal(id, 'native-watch'); removedNativeWatcher = true; }
      };
    }
  };
  const native = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), null, nativeCapacitor);
  native.elements.start.onclick();
  await flush();
  nativeCallback({latitude: 28, longitude: 77, accuracy: 10, speed: 0, time: 100000}, null);
  await flush();
  nativeCallback({latitude: 28, longitude: 77, accuracy: 10, speed: 0, time: 145000}, null);
  nativeCallback({latitude: 28.01, longitude: 77, accuracy: 10, speed: 10, time: 160000}, null);
  await flush(); // a fix the native list does not have is used after the list is read
  assert.equal(JSON.parse(native.store.get('trainlog'))[0].name, 'Native Station');
  native.elements.stop.onclick();
  await flush();
  assert.equal(removedNativeWatcher, true);

  // The app as it really is. Capacitor's registerPlugin is not on the page (the page is not built with Capacitor's
  // script); the native plugins are plain objects on Capacitor.Plugins, and a watcher's id comes back directly, not
  // as a promise. The page must reach them all the same: for a long time it asked only for registerPlugin and so
  // never used the native side at all.
  let appCallback, appRemoved = false, appBegun = 0;
  const appBars = [];
  const inApp = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), null, {
    isNativePlatform: () => true,
    Plugins: {
      BackgroundGeolocation: {
        addWatcher: (_options, callback) => { appCallback = callback; return '17'; },
        removeWatcher: async ({id}) => { assert.equal(id, '17'); appRemoved = true; }
      },
      SafarBuffer: {
        drain: async () => ({fixes: []}), begin: async () => { appBegun++; }, end: async () => {},
        status: async () => ({}), fullScreen: async ({on}) => { appBars.push(on); }
      }
    }
  });
  inApp.elements.start.onclick();
  await flush();
  assert.equal(appBegun, 1);

  // CSV download. Android's WebView has no downloads, so in the app a link to the file did nothing: the native side
  // saves it in the phone's Download folder (Android 10 and later) or opens the share menu, and the page says which.
  const loggedTrip = JSON.stringify([
    {name: 'Native Station', id: 'NAT', source: 'DataMeet + project fallback', near: 40, type: 'pass', t: Date.UTC(2026, 10, 13, 5, 0)},
    {name: 'Halt "Two"', id: 'HTW', source: 'OpenStreetMap', near: 60, type: 'halt', arr: Date.UTC(2026, 10, 13, 5, 10), dep: Date.UTC(2026, 10, 13, 5, 12)}]);
  const savedFiles = [];
  const nativeFiles = answer => ({
    isNativePlatform: () => true,
    Plugins: {SafarFiles: {saveText: async options => { savedFiles.push(options); return answer(options); }}}
  });
  const csvApp = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), [['trainlog', loggedTrip]],
    nativeFiles(options => ({saved: true, name: options.name, folder: 'Download'})));
  await csvApp.elements.csv.onclick();
  assert.equal(savedFiles.length, 1);
  assert.match(savedFiles[0].name, /^train-log-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/);
  assert.equal(savedFiles[0].mimeType, 'text/csv');
  assert.equal(savedFiles[0].text, 'station,station_id,source,type,arrival,departure,speed_kmh,top_kmh\n'
    + '"Native Station","NAT","DataMeet + project fallback",pass,2026-11-13 10:30:00,,,\n'
    + '"Halt ""Two""","HTW","OpenStreetMap",halt,2026-11-13 10:40:00,2026-11-13 10:42:00,,');
  assert.equal(csvApp.elements['csv-status'].hidden, false);
  assert.equal(csvApp.elements['csv-status'].textContent, `Saved to Download: ${savedFiles[0].name}`);
  // Older Android: the share menu, to send it on or keep it.
  const sharedApp = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), [['trainlog', loggedTrip]],
    nativeFiles(options => ({shared: true, name: options.name})));
  await sharedApp.elements.csv.onclick();
  assert.equal(sharedApp.elements['csv-status'].textContent, `Choose where to send ${savedFiles[1].name}`);
  // When the phone refuses, the page says so instead of doing nothing.
  const refusedApp = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), [['trainlog', loggedTrip]],
    {isNativePlatform: () => true, Plugins: {SafarFiles: {saveText: async () => { throw new Error('No space left'); }}}});
  await refusedApp.elements.csv.onclick();
  assert.equal(refusedApp.elements['csv-status'].textContent, 'Could not save the CSV: No space left');
  // In a browser the file is downloaded as before, under the same kind of name.
  const browserCsv = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), [['trainlog', loggedTrip]]);
  const made = [];
  const makeElement = browserCsv.context.document.createElement;
  browserCsv.context.document.createElement = tag => { const one = makeElement(tag); made.push(one); return one; };
  await browserCsv.elements.csv.onclick();
  assert.equal(made.length, 1);
  assert.match(made[0].download, /^train-log-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/);
  assert.match(made[0].href, /^blob:/);

  // ---- Speed monitoring. Every fix's speed goes into a record of 10-second windows ([window start, mean km/h]),
  // kept with the log; a station passed keeps the speed it was passed at, and each entry shows the highest speed
  // on the way to it (from the end of the entry before).
  const nearly = (a, b, what) => assert.ok(Math.abs(a - b) < 0.01, `${what}: ${a} against ${b}`);
  const speedy = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  assert.equal(speedy.elements['speed-summary'].textContent, 'Speed: no record yet');
  speedy.elements.start.onclick();
  speedy.watches[0].success(fix(27.99, 100000, 0));
  await flush();
  speedy.watches[0].success(fix(27.9905, 105000, 20));   // window 100 000: 0 and 72 km/h -> 36
  speedy.watches[0].success(fix(27.998, 112000, 15));    // window 110 000: 54 (222 m before the station) and 72
  speedy.watches[0].success(fix(28, 118000, 20));        // at the station, at 72 km/h
  speedy.watches[0].success(fix(28.004, 124000, 25));    // window 120 000: 90; 445 m past, so written
  speedy.watches[0].success(fix(28.01, 131000, 25));     // window 130 000: 90
  assert.deepEqual(JSON.parse(speedy.store.get('safar-speed')), [[100000, 36], [110000, 63], [120000, 90], [130000, 90]]);
  const passedAt = JSON.parse(speedy.store.get('trainlog'))[0];
  assert.equal(passedAt.kmh, 72);                        // at its closest moment, not when it came in range
  assert.equal(speedy.elements.log.children[0].children[1].textContent,
    `Passed: ${clockTime(118000)} at 72 km/h · within 0 m · up to 63 km/h on the way`);
  assert.equal(speedy.elements['speed-summary'].textContent, 'Speed: top 90 km/h · average 70 km/h');
  // A fix older than the record (out of order) is left out, so the record stays in time order.
  speedy.context.recordSpeed(90000, 30);
  speedy.watches[0].success(fix(28.015, 141000, 25));    // window 140 000
  assert.deepEqual(JSON.parse(speedy.store.get('safar-speed')).map(s => s[0]), [100000, 110000, 120000, 130000, 140000]);
  // The CSV carries both: the speed at the station, and the highest on the way to it.
  const speedyFiles = [];
  speedy.context.window.Capacitor = nativeFiles(options => { speedyFiles.push(options); return {saved: true, name: options.name}; });
  await speedy.elements.csv.onclick();
  assert.equal(speedyFiles[0].text.split('\n')[1], `"Test Station","TST","${passedAt.source}",pass,1970-01-01 05:31:58,,72,63`);
  // A record and a log kept from before: the top speed (as 10-second averages) and the average while running, in
  // one line; opened, a graph of the journey's speed with the stations on it, when and between which stations the
  // top speed was, and how long the train ran and stood. Here: 5 min standing, 30 min at 100 km/h, 1 min at 120,
  // 20 min at 60, 5 min standing; First passed during the 100 km/h run, Second a halt at the end.
  const T0 = Date.UTC(2026, 11, 5, 8, 0);
  const series = [...Array(30).fill(0), ...Array(180).fill(100), ...Array(6).fill(120), ...Array(120).fill(60), ...Array(30).fill(0)];
  const record = series.map((kmh, i) => [T0 + i * 10000, kmh]);
  const trip = [
    {name: 'First', id: 'FST', type: 'pass', t: T0 + 100 * 10000, kmh: 98, near: 20},
    {name: 'Second', id: 'SND', type: 'halt', arr: T0 + 340 * 10000, dep: T0 + 365 * 10000, near: 30}];
  const speedKept = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['trainlog', JSON.stringify(trip)], ['safar-speed', JSON.stringify(record)]]);
  const ks = speedKept.elements;
  // Average while running: (180 x 100 + 6 x 120 + 120 x 60) / 306 = 84.7.
  assert.equal(ks['speed-summary'].textContent, 'Speed: top 120 km/h · average 85 km/h');
  assert.equal(ks['speed-notes'].children.map(line => line.textContent).join('\n'), [
    `Top speed: 120 km/h at ${clockTime(T0 + 2100000)}, between First (FST) and Second (SND).`,
    'Average while running: 85 km/h · running 51 min, standing 10 min.',
    `Each point is the GPS speed averaged over 10 seconds, from ${clockTime(T0)} to ${clockTime(T0 + 3650000)}.`].join('\n'));
  assert.match(ks['speed-graph'].innerHTML, /^<svg [^>]*viewBox="0 0 600 160"/);
  assert.equal((ks['speed-graph'].innerHTML.match(/<polyline /g) || []).length, 1);
  // Each card says the highest speed on the way to it: up to 100 before First, 120 between First and Second.
  assert.equal(ks.log.children[1].children[1].textContent, `Passed: ${clockTime(T0 + 1000000)} at 98 km/h · within 20 m · up to 100 km/h on the way`);
  assert.equal(ks.log.children[0].children[1].textContent,
    `Stopped: ${clockTime(T0 + 3400000)} to ${clockTime(T0 + 3650000)} (4.2 min) · within 30 m · up to 120 km/h on the way`);
  // The graph by itself: the time across (34 to 590 px), the speed up (138 to 12 px) to a round number at least half
  // a step above the top (step 20 below 160 km/h: 140), every sample's speed kept at its highest in each of at most
  // 240 columns,
  // each station a mark at the foot (green passed, amber halt), and the top speed marked.
  const chart = speedKept.context.speedChart(record, trip, 600, 160);
  assert.equal(chart.yMax, 140);
  assert.deepEqual(chart.grid.map(g => g.kmh), [0, 20, 40, 60, 80, 100, 120, 140]);
  nearly(chart.grid[7].y, 12, 'the top grid line');
  assert.equal(chart.segments.length, 1);
  assert.ok(chart.segments[0].length <= 240, `${chart.segments[0].length} points`);
  nearly(chart.segments[0][0][0], 34, 'the line starts at the left');
  nearly(chart.segments[0].at(-1)[0], 590, 'and ends at the right');
  nearly(Math.min(...chart.segments[0].map(point => point[1])), 138 - 120 / 140 * 126, 'the 120 km/h minute is kept');
  assert.deepEqual([chart.top.kmh, chart.top.t], [120, T0 + 2100000]);
  assert.deepEqual(chart.ticks.map(tick => [Math.round(tick.x * 100) / 100, tick.type]), [[34 + 1000 / 3650 * 556, 'pass'], [34 + 3400 / 3650 * 556, 'stop']].map(([x, type]) => [Math.round(x * 100) / 100, type]));
  // On the way to an entry runs from the end of the one before: after a halt, from when the train left it. Only a
  // run counts (5 km/h or more): standing all the way, nothing is said.
  assert.equal(speedKept.context.topOnTheWay({type: 'pass', t: T0 + 3000000}, {type: 'halt', arr: T0 + 2000000, dep: T0 + 2200000}), 60);
  assert.equal(speedKept.context.topOnTheWay({type: 'pass', t: T0 + 290000}, undefined), null);
  // A single 10-second peak among the ten windows of one column still shows: 2 400 windows at 50 km/h, one at 90.
  const peaky = speedKept.context.speedChart(Array.from({length: 2400}, (_, i) => [T0 + i * 10000, i === 1205 ? 90 : 50]), [], 600, 160);
  nearly(Math.min(...peaky.segments[0].map(point => point[1])), 138 - 90 / 120 * 126, 'a lone peak is kept');
  // A top just under a round number leaves room above it: 119 km/h goes up to 140, not 120; 109 to 120 (11 to spare);
  // 159 to 180; from 160 in steps of 40, so 160 to 200.
  assert.deepEqual([119, 109, 159, 160].map(top => speedKept.context.speedChart([[T0, top]], [], 600, 160).yMax), [140, 120, 180, 200]);
  // More than a minute without a sample breaks the line.
  const broken = speedKept.context.speedChart([[T0, 50], [T0 + 10000, 60], [T0 + 200000, 70], [T0 + 210000, 80]], [], 600, 160);
  assert.equal(broken.segments.length, 2);
  // "Clear log" clears the speed record with it.
  ks.clear.onclick();
  assert.equal(speedKept.store.get('safar-speed'), undefined);
  assert.equal(ks['speed-summary'].textContent, 'Speed: no record yet');
  assert.equal(ks['speed-graph'].innerHTML, '');

  assert.equal(inApp.watches.length, 0); // the browser's location, which stops with the screen, is not what runs
  appCallback({latitude: 28, longitude: 77, accuracy: 10, speed: 0, time: 100000}, null);
  await flush();
  appCallback({latitude: 28, longitude: 77, accuracy: 10, speed: 0, time: 145000}, null);
  appCallback({latitude: 28.01, longitude: 77, accuracy: 10, speed: 10, time: 160000}, null);
  await flush();
  assert.equal(JSON.parse(inApp.store.get('trainlog'))[0].name, 'Native Station');
  inApp.elements.stop.onclick();
  await flush();
  assert.equal(appRemoved, true);
  // The full-screen clock hides the phone's own bars through the native side, and brings them back.
  inApp.elements['clock-full'].onclick();
  inApp.elements['clock-full'].onclick();
  assert.deepEqual(appBars, [true, false]);

  // A slow first native fix adds browser location beside the native watcher, which alone works with the screen
  // off; it is not replaced, and its first fix takes over again.
  const realSetTimeout = global.setTimeout, timers = [];
  global.setTimeout = (fn, ms) => { timers.push({fn, ms}); return timers.length; };
  let slowCallback, slowRemoved = false;
  const slow = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), null, {
    isNativePlatform: () => true,
    registerPlugin: () => ({
      addWatcher: async (_options, callback) => { slowCallback = callback; return 'slow-watch'; },
      removeWatcher: async () => { slowRemoved = true; }
    })
  });
  global.setTimeout = realSetTimeout;
  slow.elements.start.onclick();
  await flush();
  timers.find(timer => timer.ms === 20000).fn();
  assert.equal(slow.watches.length, 1);
  assert.equal(slowRemoved, false);
  slowCallback({latitude: 28, longitude: 77, accuracy: 10, speed: 0, time: 100000}, null);
  assert.equal(slow.watches[0].cleared, true);
  assert.equal(slowRemoved, false);
  assert.match(slow.elements.status.textContent, /Location found/);
  assert.equal(JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'capacitor.config.json'), 'utf8')).android.useLegacyBridge, true);

  const geo = setup(async () => { throw new Error('offline'); });
  geo.elements.start.onclick();
  geo.watches[0].error({code: 3});
  assert.equal(geo.watches[0].cleared, true);
  assert.equal(geo.watches[1].options.enableHighAccuracy, false);
  geo.watches[1].error({code: 1});
  assert.match(geo.elements.status.textContent, /permission/);
  assert.equal(geo.watches[1].cleared, true);

  const noData = setup(async () => { throw new Error('offline'); });
  noData.elements.start.onclick();
  noData.watches[0].success(fix(28, 100000));
  await flush();
  assert.match(noData.elements['data-status'].textContent, /Check the internet/);
  assert.equal(noData.elements['data-status'].hidden, false);
  assert.equal(noData.store.has('trainlog'), false);

  const inaccurate = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  inaccurate.elements.start.onclick();
  inaccurate.watches[0].success(fix(28, 100000, 10, 1000));
  await flush();
  assert.match(inaccurate.elements.status.textContent, /Accuracy is low/);
  assert.match(inaccurate.elements.now.textContent, /Test Station/);
  assert.equal(inaccurate.store.has('trainlog'), false);

  // With no network the saved list carries on (the shipped list is still asked for, and fails).
  const offline = setup(async () => { throw new Error('offline'); }, app.store);
  offline.elements.start.onclick();
  offline.watches[0].success(fix(28, 100000));
  assert.match(offline.elements.now.textContent, /Test Station/);
  assert.match(offline.elements['data-status'].textContent, /Saved station list/);
  await flush();
  assert.match(offline.elements.now.textContent, /Test Station/);
  assert.match(offline.elements['data-status'].textContent, /Saved station list/);

  const legacyOffline = setup(async () => { throw new Error('offline'); }, [
    ['safar-stations-v1', JSON.stringify([['OLD', 'Cached Station', 28, 77]])]
  ]);
  legacyOffline.elements.start.onclick();
  legacyOffline.watches[0].success(fix(28, 100000));
  await flush();
  assert.match(legacyOffline.elements.now.textContent, /Cached Station/);
  assert.match(legacyOffline.elements['data-status'].textContent, /Saved station list in use/);

  const database = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'stations.json'), 'utf8'));
  assert.equal(database.length, 8703);
  const delhi = database.find(row => row[0] === 'NDLS');
  assert.equal(delhi[1], 'NEW DELHI');

  // ---- Where stations stand. The DataMeet catalog had some stations written down at the spot of a neighbouring,
  // differently named station: Muthani (MTGE) sat 30 m from Bhabua Road (BBU), so passing Bhabua Road logged
  // Muthani as well, and the real Muthani, 5 km on, went by. Such a station stands where OpenStreetMap has it under
  // the same code and name, when that spot is on its line: between two of its neighbours.
  const straight = (a, b) => {   // the catalog's own measure of a link: a straight line on a sphere of 6371 km
    const rad = Math.PI / 180, dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.sqrt(h));
  };
  const placeOf = code => database.find(row => row[0] === code).slice(2, 4);
  assert.ok(straight(placeOf('MTGE'), [25.1420, 83.6613]) < 0.3, 'Muthani stands at Muthani');   // as Wikipedia has it
  assert.ok(straight(placeOf('BBU'), [25.1728, 83.6173]) < 0.3, 'Bhabua Road stays at Bhabua Road');
  const muthaniGap = straight(placeOf('MTGE'), placeOf('BBU'));
  assert.ok(muthaniGap > 4.5 && muthaniGap < 6.5, `Muthani is about 5 km from Bhabua Road, not ${muthaniGap}`);
  // Every link between two stations is as long as the straight line between them, a moved station's too.
  const links = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'edges.json'), 'utf8'));
  const rowOf = new Map(database.map(row => [row[0], row]));
  assert.deepEqual(links.filter(([a, b, length]) => rowOf.has(a) && rowOf.has(b)
    && Math.abs(length - straight(rowOf.get(a).slice(2), rowOf.get(b).slice(2))) > 0.002), []);
  // And no station is left on top of a differently named one while OpenStreetMap has it, under its code and name,
  // more than a kilometre away and on its line.
  const mapped = new Map();
  for (const row of JSON.parse(fs.readFileSync(require('path').join(__dirname, 'osm-stations.json'), 'utf8')))
    if (row[4]) mapped.set(row[4], [...(mapped.get(row[4]) || []), row]);
  const letters = name => name.toUpperCase().replace(/JUNCTION/g, 'JN').replace(/ROAD/g, 'RD').replace(/HALT/g, '').replace(/[^A-Z]/g, '');
  const neighbours = new Map();
  for (const [a, b] of links) neighbours.set(a, [...(neighbours.get(a) || []), b]);
  const byLatitude = [...database].sort((a, b) => a[2] - b[2]), onTop = [];
  for (let i = 0; i < byLatitude.length; i++) for (let j = i + 1; j < byLatitude.length && byLatitude[j][2] - byLatitude[i][2] <= 0.002; j++) {
    const pair = [byLatitude[i], byLatitude[j]];
    if (straight(pair[0].slice(2), pair[1].slice(2)) >= 0.1 || letters(pair[0][1]) === letters(pair[1][1])) continue;
    for (const [me, other] of [pair, [pair[1], pair[0]]]) for (const there of mapped.get(me[0]) || []) {
      const spot = there.slice(2, 4);
      if (letters(there[1]).slice(0, 5) !== letters(me[1]).slice(0, 5) || straight(me.slice(2), spot) <= 1) continue;
      const near = (neighbours.get(me[0]) || []).filter(code => rowOf.has(code)).map(code => rowOf.get(code).slice(2));
      if (near.some((x, n) => near.slice(n + 1).some(y => straight(x, y) > 0.5
        && (straight(x, spot) + straight(spot, y)) / straight(x, y) <= 1.2))) onTop.push(`${me[0]} on ${other[0]}`);
    }
  }
  assert.deepEqual(onTop, []);
  // The same check across the whole country, against OpenStreetMap's track network and the order the timetables give
  // each line, put 84 more stations where OSM has them under their code and name: ones the catalog had off the
  // railway (Durgapur, a kilometre from the track), out of their line's order (Kartauli, 23 km off), or at the spot of
  // another station (Chauri Chaura at Sardarnagar; Abutara Halt, Dinhata, Falimari and New Gitaldaha all at Bamanhat,
  // and Bamanhat itself 4 km off the line).
  for (const [code, lat, lon] of [['DGR', 23.4949, 87.3182], ['KRTL', 28.1713, 79.2486], ['CC', 26.6450, 83.5873],
    ['SANR', 26.6741, 83.5449], ['BXT', 26.0708, 89.5869], ['JAJ', 24.7729, 86.3863]])
    assert.ok(straight(placeOf(code), [lat, lon]) < 0.05, `${code} stands where OpenStreetMap has it`);
  // Where the catalog and OSM still disagreed by more than a kilometre, Wikidata decided 97 more: its own place for the
  // station (not one copied from DataMeet, as most of its places are) agrees with OSM's. Khamanon stood at New
  // Morinda, 16 km off; Kirandul 13 km off; Ling 1,108 km away.
  for (const [code, lat, lon] of [['KMNN', 30.8079, 76.3248], ['NMDA', 30.7760, 76.4885], ['KRDL', 18.6389, 81.2599],
    ['LING', 20.3619, 77.9616]])
    assert.ok(straight(placeOf(code), [lat, lon]) < 0.05, `${code} stands where OpenStreetMap and Wikidata have it`);
  for (const group of [['ABW', 'DHH', 'FLM', 'NGTG', 'BXT'], ['COB', 'DWT', 'VTG']])
    for (const [n, a] of group.entries()) for (const b of group.slice(n + 1))
      assert.ok(straight(placeOf(a), placeOf(b)) > 1, `${a} and ${b} no longer share a spot`);
  // OpenStreetMap's list holds only places where trains stop. OSM maps bus stands, ferry ghats, taxi stands and
  // ropeways as public-transport stations too; 3,486 of them were in the list, and passing near one logged it as a
  // station. A public-transport station on a track stays (OSM has some railway stations mapped only that way).
  const osmList = JSON.parse(fs.readFileSync(require('path').join(__dirname, 'osm-stations.json'), 'utf8'));
  const osmIds = new Set(osmList.map(row => row[0]));
  assert.equal(osmList.length, 3482);
  for (const [id, what] of [['OSM:306104406', "Chennai's bus terminus"], ['OSM:6868662856', "Karimnagar's bus station"],
    ['OSM:13280854188', 'a boat jetty in Kerala']]) assert.ok(!osmIds.has(id), `${what} is not a station`);
  assert.ok(osmIds.has('OSM:2064788425') && osmIds.has('OSM:718549318'), 'stations mapped only as public transport on a track stay');
  // Nor does it hold OSM stations that carry a code but stand away from that station, out of the line's order where
  // the catalog has it in order: OSM had Kumahu and Khurmabad Road swapped, 11 km apart on the Grand Chord.
  const misplaced = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'irsd', 'osm', 'misplaced-stations.json'), 'utf8'));
  assert.ok(misplaced.nodes.some(node => node.ref === 'KMGE') && misplaced.nodes.some(node => node.ref === 'KVD'));
  assert.deepEqual(misplaced.nodes.filter(node => osmIds.has(`OSM:${node.osm_node}`)), []);
  // An OSM station with the catalog's code (or the code a catalog station was renamed to) within a kilometre of that
  // catalog station is the same station: it stays in the list, without the code, marked as that station. Farther
  // off it is only without the code; with a code the catalog lacks it keeps its code.
  const combine = setup(stationFetcher([['TST', 'Test Station', 28, 77]])).context.combineStations;
  assert.deepEqual(combine(
    [{id: 'MTGE', name: 'MUTHANI', lat: 25.1420, lon: 83.6617}, {id: 'BBU', name: 'BHABUA ROAD', lat: 25.1730, lon: 83.6189},
      {id: 'MGS', name: 'MUGHAL SARAI JN', lat: 25.2800, lon: 83.1200}],
    [{id: 'OSM:1', name: 'Muthani', lat: 25.1425, lon: 83.6610, code: 'MTGE'},
      {id: 'OSM:2', name: 'Bhabua Road', lat: 25.1500, lon: 83.6189, code: 'BBU'},
      {id: 'OSM:3', name: 'Pt. Deen Dayal Upadhyaya Junction', lat: 25.2803, lon: 83.1196, code: 'DDU'},
      {id: 'OSM:4', name: 'New Halt', lat: 25.2, lon: 83.7, code: 'NWH'}]).map(s => [s.id, s.code, s.sameAs]),
    [['MTGE', undefined, undefined], ['BBU', undefined, undefined], ['MGS', undefined, undefined], ['OSM:1', undefined, 'MTGE'],
      ['OSM:2', undefined, undefined], ['OSM:3', undefined, 'MGS'], ['OSM:4', 'NWH', undefined]]);
  const real = setup(stationFetcher(database));
  await flush();
  real.elements.start.onclick();
  real.watches[0].success({coords: {latitude: delhi[2], longitude: delhi[3], accuracy: 10, speed: 10}, timestamp: 100000});
  assert.match(real.elements.now.textContent, /NEW DELHI/);

  const edges = [['SEB', 'DOS', 100]];
  const routed = setup(async url => url === 'osm-station-routes.json'
    ? {ok: true, json: async () => ({schema_version: 1, stations_unreviewed: true, edges})}
    : stationFetcher(database)(url));
  await flush();
  routed.elements.origin.value = 'SEB';
  routed.elements.destination.value = 'DOS';
  await routed.elements['find-route'].onclick();
  // ADSR has no link of its own but lies on the line between the two, so the route takes it in.
  assert.match(routed.elements['route-note'].textContent, /Route ready: 3 stations/);
  assert.deepEqual(routed.elements['route-list'].children.map(rowName), ['SON NAGAR (SEB)', 'ADSR (ADSR)', 'DEHRI ON SONE (DOS)']);
  // Its tick taken off, it is not logged though the train passes right over it.
  const adsrBox = routed.elements['route-list'].children[1].children[0].children[0];
  adsrBox.checked = false;
  adsrBox.onchange();
  assert.equal(lineText(routed.elements['clock-next']), 'Next: press Start and wait for the location.');
  routed.elements.start.onclick();
  routed.watches[0].success({coords: {latitude: 24.9, longitude: 84.208, accuracy: 4, speed: 10}, timestamp: 100000});
  assert.match(routed.elements.next.textContent, /Likely next station: DEHRI ON SONE \(DOS\)/);
  // In the full-screen clock, in short: the station and how far, the same as on the main screen. The distance is a
  // part of its own, so a long name is cut short before it is.
  const routeKm = routed.elements.next.textContent.match(/, (\d+\.\d\d km) — estimated$/)[1];
  assert.equal(lineText(routed.elements['clock-next']), `Next: DEHRI ON SONE (DOS) · ${routeKm}`);
  assert.deepEqual(routed.elements['clock-next'].children.map(part => part.className), ['what', 'far']);
  assert.equal(routed.elements['clock-next'].children[1].textContent, ` · ${routeKm}`);
  assert.equal(routed.elements.speed.textContent, '36');
  routed.watches[0].success({coords: {latitude: 24.909345, longitude: 84.192214, accuracy: 4, speed: 10}, timestamp: 160000});
  routed.watches[0].success({coords: {latitude: 24.914895, longitude: 84.185434, accuracy: 4, speed: 10}, timestamp: 220000});
  assert.doesNotMatch(routed.store.get('trainlog') || '', /ADSR/);
  // At a station of the route the clock says the train is near it.
  assert.equal(routed.elements.next.textContent, 'Near a station on the route: DEHRI ON SONE (DOS), 0.00 km — estimated');
  assert.equal(lineText(routed.elements['clock-next']), 'Near: DEHRI ON SONE (DOS) · 0.00 km');
  routed.watches[0].success({coords: {latitude: 25.5, longitude: 85, accuracy: 4, speed: 10}, timestamp: 280000});
  // Off the chosen route the tracker keeps going: the next station comes from the direction of travel.
  assert.match(routed.elements.next.textContent, /Next station \(estimated from direction\): .+ km/);
  const [, ahead, aheadKm] = routed.elements.next.textContent.match(/\): (.+), (\d+\.\d\d km)$/);
  assert.equal(lineText(routed.elements['clock-next']), `Next: ${ahead} · ${aheadKm}`);
  await routed.elements['find-route'].onclick();
  assert.match(routed.elements['route-status'].textContent, /^Press Stop before changing the route/);

  const osmRoute = setup(async url => url === 'osm-station-routes.json'
    ? {
      ok: true,
      json: async () => ({
        schema_version: 1, stations_unreviewed: true, edges: [['OSM:77', 'OSM:78', 100]]
      })
    }
    : url === 'osm-stations.json'
      ? {ok: true, json: async () => [['OSM:77', 'OSM Alpha', 28, 77], ['OSM:78', 'OSM Beta', 29, 77]]}
      : stationFetcher([['PROJ', 'Project Station', 27, 77]])(url));
  await flush();
  osmRoute.elements.origin.value = 'OSM:77';
  osmRoute.elements.destination.value = 'OSM:78';
  await osmRoute.elements['find-route'].onclick();
  assert.match(osmRoute.elements['route-note'].textContent, /Route ready: 2 stations/);
  assert.deepEqual(osmRoute.elements['route-list'].children.map(rowName),
    ['OSM Alpha', 'OSM Beta']);

  osmRoute.elements.origin.dataset = {};
  osmRoute.elements.origin.value = 'alpha';
  osmRoute.elements.origin.oninput();
  const options = osmRoute.elements['origin-options'].children;
  assert.equal(options.length, 1);
  options[0].onclick();
  assert.equal(osmRoute.elements.origin.value, 'OSM Alpha');
  assert.equal(osmRoute.elements.origin.dataset.stationId, 'OSM:77');
  assert.equal(osmRoute.elements['origin-options'].children.length, 0);

  osmRoute.elements.start.onclick();
  assert.ok(osmRoute.store.get('safar-active'));
  const savedActive = osmRoute.store.get('safar-active');
  const resumed = setup(stationFetcher([['A', 'A', 28, 77]]),
    [['safar-active', savedActive], ['safar-stations-v2', JSON.stringify({catalog: [['A', 'A', 28, 77]], osm: [['OSM:77', 'OSM Alpha', 28, 77], ['OSM:78', 'OSM Beta', 29, 77]]})]]);
  assert.equal(resumed.watches.length, 1);
  // A journey that was going on opens on the main screen, even with no saved route (one started before the route came
  // first); the route screen would hide it.
  assert.deepEqual([resumed.elements['route-screen'].hidden, resumed.elements['main-screen'].hidden], [true, false]);
  await flush();
  assert.deepEqual([resumed.elements['route-screen'].hidden, resumed.elements['main-screen'].hidden], [true, false]);
  osmRoute.elements.stop.onclick();
  assert.equal(osmRoute.store.get('safar-active'), undefined);

  // A station list saved by an older version must not hide the list this version ships: the new stations and the
  // links through them have to be there after an update.
  const updated = setup(async url => url === 'edges.json'
    ? {ok: true, json: async () => [['A','N',50],['N','B',50],['A','X',10],['X','Y',400],['Y','B',10]]}
    : url === 'osm-station-routes.json' ? {ok: true, json: async () => ({schema_version: 1, edges: []})}
    : stationFetcher([['A','A',28,77],['B','B',29,77],['X','X',28.1,78],['Y','Y',28.9,78],['N','New Cabin',28.5,77]])(url),
    [['safar-stations-v2', JSON.stringify({catalog: [['A','A',28,77],['B','B',29,77],['X','X',28.1,78],['Y','Y',28.9,78]], osm: []})]]);
  await flush();
  updated.elements.origin.value = 'A';
  updated.elements.destination.value = 'B';
  await updated.elements['find-route'].onclick();
  assert.deepEqual(updated.elements['route-list'].children.map(rowName), ['A (A)', 'New Cabin (N)', 'B (B)']);
  assert.equal(JSON.parse(updated.store.get('safar-stations-v2')).catalog.length, 5);

  const badRoute = setup(async url => url === 'osm-station-routes.json'
    ? {ok: true, json: async () => ({schema_version: 1, stations_unreviewed: true, edges: [['A','B',100]]})}
    : stationFetcher([['A','A',28,77],['B','B',29,77],['C','C',30,77]])(url));
  await flush();
  badRoute.elements.origin.value = 'A';
  badRoute.elements.destination.value = 'C';
  await badRoute.elements['find-route'].onclick();
  assert.match(badRoute.elements['route-status'].textContent, /no path found between these stations/);
  assert.match(badRoute.elements['route-status'].textContent, /Try another station nearby, or make the route by hand\.$/);
  assert.equal(badRoute.elements['hand-open'].hidden, false);
  assert.equal(badRoute.elements['hand-card'].open, true);
  assert.deepEqual(badRoute.elements['hand-list'].children.map(li => li.children[0].textContent), ['A (A)', 'C (C)']);
  // A route by hand begun is left as it is.
  badRoute.elements['hand-list'].children[1].children[3].onclick();
  await badRoute.elements['find-route'].onclick();
  assert.deepEqual(badRoute.elements['hand-list'].children.map(li => li.children[0].textContent), ['A (A)']);
  // Its button opens the route by hand on its page; made there and used, the route opens the main screen and the
  // button goes. (Find route failing for another reason, the route files not loading, does not offer it.)
  const noFiles = setup(async url => {
    if (url === 'osm-station-routes.json' || url === 'edges.json') throw new Error('offline');
    return stationFetcher([['A','A',28,77],['B','B',29,77],['C','C',30,77]])(url);
  });
  await flush();
  noFiles.elements.origin.value = 'A';
  noFiles.elements.destination.value = 'C';
  await noFiles.elements['find-route'].onclick();
  assert.match(noFiles.elements['route-status'].textContent, /^Could not make the route: /);
  assert.doesNotMatch(noFiles.elements['route-status'].textContent, /no path found/);
  assert.notEqual(noFiles.elements['hand-open'].hidden, false);
  badRoute.elements['hand-open'].onclick();
  assert.equal(badRoute.elements['page-mine'].hidden, false);
  badRoute.elements['hand-station'].value = 'C';
  badRoute.elements['hand-station'].oninput();
  badRoute.elements['hand-station-options'].children[0].onclick();
  badRoute.elements['hand-add'].onclick();
  badRoute.context.document.getElementById('hand-name').value = '';   // a box the app has not touched yet
  badRoute.elements['hand-use'].onclick();
  assert.deepEqual([badRoute.elements['page-mine'].hidden, badRoute.elements['main-screen'].hidden, badRoute.elements['hand-open'].hidden], [true, false, true]);

  // The bundled data: the stations from the bug report route to each other, with no link of their own in the
  // OSM graph (the OSM-only station joins its nearest linked neighbour), and step station by station.
  const read = name => JSON.parse(fs.readFileSync(require('path').join(__dirname, name), 'utf8'));
  const bundled = setup(async url => ({ok: true, json: async () => read(url)}));
  await flush();
  const pick = (input, list, text, label) => {
    bundled.elements[input].dataset = {};
    bundled.elements[input].value = text;
    bundled.elements[input].oninput();
    bundled.elements[list].children.find(option => option.textContent === label).onclick();
  };
  pick('origin', 'origin-options', 'Deen Dayal Upadhyaya', 'MUGHAL SARAI JN (MGS) — now Deen Dayal Upadhyaya Jn (DDU)');
  pick('destination', 'destination-options', 'ALD', 'ALLAHABAD JN (ALD) — now Prayagraj Jn (PRYJ)');
  await bundled.elements['find-route'].onclick();
  assert.match(bundled.elements['route-note'].textContent, /Route ready: \d+ stations, about 1\d\d km/);
  const names = bundled.elements['route-list'].children.map(rowName);
  assert.equal(names[0], 'MUGHAL SARAI JN (MGS)');
  assert.equal(names[names.length - 1], 'ALLAHABAD JN (ALD)');
  assert.ok(names.length > 10);

  pick('origin', 'origin-options', 'NDLS', 'NEW DELHI (NDLS)');
  pick('destination', 'destination-options', 'HWH', 'HOWRAH JN (HWH)');
  await bundled.elements['find-route'].onclick();
  assert.ok(bundled.elements['route-list'].children.length > 150);

  // A code comes first even when many names contain it, and a renamed station answers to its new code.
  const firstOption = text => {
    bundled.elements.origin.dataset = {};
    bundled.elements.origin.value = text;
    bundled.elements.origin.oninput();
    return bundled.elements['origin-options'].children[0].textContent;
  };
  for (const [code, label] of [['MB', 'MORADABAD (MB)'], ['HW', 'HARIDWAR JN (HW)'], ['ara', 'ARA (ARA)']])
    assert.equal(firstOption(code), label);
  assert.match(firstOption('DDU'), /^MUGHAL SARAI JN \(MGS\) — now Deen Dayal Upadhyaya Jn \(DDU\)$/);
  assert.match(firstOption('PRYJ'), /^ALLAHABAD JN \(ALD\)/);
  assert.match(firstOption('prayagraj jn'), /^ALLAHABAD JN \(ALD\)/);
  bundled.elements.origin.dataset = {};
  bundled.elements.origin.value = 'DDU';
  bundled.elements.destination.dataset = {};
  bundled.elements.destination.value = 'PRYJ';
  await bundled.elements['find-route'].onclick();
  assert.match(bundled.elements['route-note'].textContent, /Route ready/);
  assert.doesNotMatch(html, /RailTrack|railtrack/);

  // A stop between stations is logged with its times once the train moves on; standing before the journey is not.
  const outer = setup(stationFetcher([['HLT', 'Halt', 28, 77]]));
  outer.elements.start.onclick();
  outer.watches[0].success(fix(28.05, 100000, 0));
  await flush();
  outer.watches[0].success(fix(28.05, 160000, 0));
  outer.watches[0].success(fix(28.055, 170000, 10));
  assert.equal(outer.store.has('trainlog'), false);
  outer.watches[0].success(fix(28.06, 200000, 0));
  outer.watches[0].success(fix(28.06, 260000, 0));
  assert.match(outer.elements['live-stop'].textContent, /^Stopped now: On the way \(6\.\d\d km from Halt\) — since .+ \(1 min\)$/);
  assert.equal(outer.elements['live-stop'].hidden, false);
  assert.match(lineText(outer.elements['clock-log'].children[0]), /^▸ Stopped now: On the way \(6\.\d\d km from Halt\) · 1 min$/);
  outer.watches[0].success(fix(28.061, 270000, 10));
  const outerLog = JSON.parse(outer.store.get('trainlog'));
  assert.equal(outerLog.length, 1);
  assert.match(outerLog[0].name, /^On the way \(6\.\d\d km from Halt\)$/);
  assert.deepEqual([outerLog[0].type, outerLog[0].arr, outerLog[0].dep], ['halt', 200000, 270000]);
  // Stops on the way that earlier versions wrote down in Hinglish ("Raste mein (NAME se 1.20 km)") show in English.
  const older = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['trainlog', JSON.stringify([
    {name: 'Raste mein (BUXAR se 1.20 km)', id: '', source: 'GPS', type: 'halt', arr: 1000, dep: 61000},
    {name: 'Raste mein', id: '', source: 'GPS', type: 'halt', arr: 70000, dep: 130000}])]]);
  assert.deepEqual(older.elements.log.children.map(card => card.children[0].textContent), ['On the way', 'On the way (1.20 km from BUXAR)']);
  outer.watches[0].success(fix(28.07, 300000, 0));
  outer.watches[0].success(fix(28.07, 310000, 10));
  assert.equal(JSON.parse(outer.store.get('trainlog')).length, 1);

  // ---- A slow train's station reaches 500 m either side. Under 20 km/h, a stop up to 500 m before or after a
  // station is a halt at that station: before it the train is coming in (and slowing); after it, only if it stayed
  // under 20 km/h from its closest point to the stop. Passed at 60 km/h and stopped 355 m on, it is a stop on the way
  // as before. (Speeds in m/s: 4 is 14.4 km/h, 16.7 is 60 km/h; 0.001 degree of latitude is 111 m.)
  const glide = (app, steps) => { for (const [lat, t, speed] of steps) app.watches[0].success(fix(lat, t, speed)); };
  const entriesOf = app => JSON.parse(app.store.get('trainlog') || '[]').map(e => [e.type, e.name, e.arr ?? e.t, e.dep ?? null]);
  const slowTrip = async (stations, steps) => {
    const app = setup(stationFetcher(stations));
    app.elements.start.onclick();
    app.watches[0].success(fix(...steps[0]));
    await flush();
    glide(app, steps.slice(1));
    return app;
  };
  // Passed slowly within a few metres, then stopped 355 m beyond it for 70 s: the station's halt.
  const slowPast = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.995, 100000, 4], [27.999, 110000, 4], [28, 120000, 4],
    [28.002, 130000, 4], [28.0032, 140000, 0.3], [28.0032, 160000, 0], [28.0032, 200000, 0]]);
  assert.match(slowPast.elements['live-stop'].textContent, /^Stopped now: Test Station \(TST\) — since /);
  glide(slowPast, [[28.0035, 210000, 2], [28.004, 215000, 4]]);
  assert.equal(slowPast.store.get('trainlog'), undefined);       // still slow within 500 m: it may yet stop
  glide(slowPast, [[28.005, 220000, 5]]);                         // 556 m on: written
  assert.deepEqual(entriesOf(slowPast), [['halt', 'Test Station', 140000, 210000]]);
  // Passed at 60 km/h, then stopped 355 m on: a stop on the way, and the station passed, as before.
  const fastPast = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.99, 100000, 16.7], [27.995, 103000, 16.7], [28, 106000, 16.7],
    [28.002, 110000, 8], [28.0032, 120000, 0.3], [28.0032, 160000, 0]]);
  assert.match(fastPast.elements['live-stop'].textContent, /^Stopped now: On the way \(0\.36 km from Test Station\)/);
  glide(fastPast, [[28.0035, 190000, 2], [28.005, 200000, 5]]);
  assert.deepEqual(entriesOf(fastPast).sort(), [['halt', 'On the way (0.36 km from Test Station)', 120000, 190000], ['pass', 'Test Station', 106000, null]].sort());
  // Stopped 400 m before the station (coming in), then crept past it: the stop is the station's halt, no pass.
  const comingIn = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.99, 100000, 10], [27.9955, 110000, 5], [27.9964, 120000, 0.3],
    [27.9964, 140000, 0], [27.9964, 180000, 0], [27.997, 190000, 2], [27.999, 200000, 3], [28, 210000, 3], [28.002, 220000, 4],
    [28.0035, 230000, 4], [28.005, 240000, 5]]);
  assert.deepEqual(entriesOf(comingIn), [['halt', 'Test Station', 120000, 190000]]);
  // Slow, but stopped 600 m on: farther than 500 m, so a stop on the way as before.
  const slowFar = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.995, 100000, 4], [28, 110000, 4], [28.003, 120000, 4],
    [28.0054, 130000, 0.3], [28.0054, 150000, 0], [28.0054, 190000, 0], [28.006, 200000, 2], [28.008, 210000, 5]]);
  assert.deepEqual(entriesOf(slowFar).sort(), [['halt', 'On the way (0.60 km from Test Station)', 130000, 200000], ['pass', 'Test Station', 110000, null]].sort());
  // Passed slowly, then up to 43 km/h, then stopped 445 m on: no longer slow, so a stop on the way.
  const spedUp = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.995, 100000, 4], [28, 110000, 4], [28.002, 120000, 12],
    [28.004, 130000, 0.3], [28.004, 150000, 0], [28.004, 170000, 0], [28.0045, 180000, 2], [28.006, 190000, 5]]);
  assert.deepEqual(entriesOf(spedUp).sort(), [['halt', 'On the way (0.44 km from Test Station)', 130000, 180000], ['pass', 'Test Station', 110000, null]].sort());
  // Two stations 778 m apart: the stop (355 m past Alpha, 422 m before Bravo) is the halt of the nearer, Alpha, and
  // Bravo is passed.
  const closePair = await slowTrip([['AAA', 'Alpha', 28, 77], ['BBB', 'Bravo', 28.007, 77]], [[27.995, 100000, 4], [27.999, 110000, 4],
    [28, 120000, 4], [28.002, 130000, 4], [28.0032, 140000, 0.3], [28.0032, 160000, 0], [28.0032, 200000, 0], [28.0035, 210000, 2],
    [28.005, 220000, 4], [28.007, 230000, 4], [28.009, 240000, 5], [28.012, 250000, 8], [28.02, 260000, 10]]);
  assert.deepEqual(entriesOf(closePair), [['halt', 'Alpha', 140000, 210000], ['pass', 'Bravo', 230000, null]]);
  // Out of the 250 m ring still slow (300 m), then stopped 400 m on: the visit waited, so the stop is its halt.
  const thenStopped = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.995, 100000, 4], [28, 110000, 4], [28.0027, 120000, 4],
    [28.0036, 130000, 0.3], [28.0036, 150000, 0], [28.0036, 170000, 0], [28.004, 180000, 2], [28.006, 190000, 5]]);
  assert.deepEqual(entriesOf(thenStopped), [['halt', 'Test Station', 130000, 180000]]);
  // The stop belongs to the station ahead (278 m before Bravo, 556 m past Alpha), and Alpha, behind, is written
  // first: Alpha is passed and leaves the stop to Bravo, whose halt it is.
  const aheadOwns = await slowTrip([['AAA', 'Alpha', 28, 77], ['BBB', 'Bravo', 28.0075, 77]], [[27.995, 100000, 4], [28, 110000, 4],
    [28.003, 120000, 4], [28.005, 130000, 0.3], [28.005, 150000, 0], [28.005, 170000, 0], [28.0055, 180000, 2], [28.0075, 190000, 4],
    [28.01, 200000, 8], [28.014, 210000, 10]]);
  assert.deepEqual(entriesOf(aheadOwns), [['pass', 'Alpha', 110000, null], ['halt', 'Bravo', 130000, 180000]]);
  // Halted at the station, then standing there while the GPS wanders: the position 400 m off, and speeds over
  // 20 km/h in between (as at Rafiganj, where a train that stood from 18:16 to 18:34 got a halt to 18:22 and two
  // stops on the way 0.40 km off). Once the train has halted at a station, a stop within 500 m of it is its halt for
  // the rest of the visit, whatever the speed in between; the visit waits until the train is 500 m away.
  // It came in braking, nearest the station point at 22 km/h, so only its halt there makes the station span 500 m.
  const stoodOn = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.99, 100000, 12], [27.995, 110000, 8], [27.9996, 120000, 6],
    [27.9996, 130000, 0], [27.9996, 400000, 0], [27.9996, 410000, 6], [28.0036, 420000, 0], [28.0036, 440000, 0], [28.0036, 600000, 0],
    [27.9996, 610000, 5], [28.0036, 620000, 0], [28.0036, 640000, 0], [28.0036, 1000000, 0]]);
  assert.match(stoodOn.elements['live-stop'].textContent, /^Stopped now: Test Station \(TST\) — since /);
  glide(stoodOn, [[28.0036, 1010000, 5], [28.0044, 1020000, 8]]);
  assert.equal(stoodOn.store.get('trainlog'), undefined);
  glide(stoodOn, [[28.006, 1030000, 10]]);
  assert.deepEqual(entriesOf(stoodOn), [['halt', 'Test Station', 130000, 1010000]]);
  // Its halt as a slow train's station (355 m on) counts the same: a reading of 25 km/h, then a stop 420 m on, is the
  // same halt.
  const slowThenStood = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.995, 100000, 4], [27.999, 110000, 4], [28, 120000, 4],
    [28.002, 130000, 4], [28.0032, 140000, 0.3], [28.0032, 160000, 0], [28.0032, 200000, 0], [28.0034, 205000, 7], [28.0038, 210000, 0.3],
    [28.0038, 230000, 0], [28.0038, 300000, 0], [28.004, 310000, 2], [28.0044, 320000, 4], [28.006, 330000, 8]]);
  assert.deepEqual(entriesOf(slowThenStood), [['halt', 'Test Station', 140000, 310000]]);
  // Halted at the station, then stopped 600 m on: past 500 m, a stop on the way as before.
  const haltedFar = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.99, 100000, 12], [27.9996, 110000, 3], [27.9996, 120000, 0],
    [27.9996, 200000, 0], [28.002, 210000, 8], [28.0054, 220000, 0.3], [28.0054, 240000, 0], [28.0054, 300000, 0], [28.006, 310000, 2],
    [28.008, 320000, 5]]);
  assert.deepEqual(entriesOf(haltedFar).sort(), [['halt', 'On the way (0.60 km from Test Station)', 220000, 310000], ['halt', 'Test Station', 120000, 210000]]);

  // "Up to N km/h on the way" runs from the entry before in time, not the one written before it: the station passed
  // at 60 km/h is written after the stop 355 m on, though the stop came later. The log, the clock's log and the CSV.
  const upTo = text => (/up to (\d+) km\/h on the way/.exec(text) || [])[1] ?? null;
  assert.deepEqual(fastPast.elements.log.children.map(card => upTo(card.children[1].textContent)), ['60', '29']);
  fastPast.elements['clock-full'].onclick();
  fastPast.elements['clock-log'].onclick();
  assert.deepEqual(fastPast.elements['clock-log'].children.slice(1).map(row => upTo(lineText(row))), ['60', '29']);
  assert.deepEqual(fastPast.context.logCsv().split('\n').slice(1).map(row => row.split(',').pop()), ['29', '60']);

  // ---- A fix without a speed of its own (from Wi-Fi or mobile towers, or a phone that gives none): its speed is worked
  // out from the distance from the fix before it, shown on the dial and recorded, as up to version 100134. (Version
  // 100136 took the GPS receiver's reading only and left such fixes out while the GPS gave fixes: the speed came late.)
  const worked = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.98, 100000, null], [27.982, 110000, null], [27.984, 120000, null]]);
  assert.equal(worked.elements.speed.textContent, '80');            // 222 m in 10 s
  worked.context.speedTick();
  assert.match(worked.elements['speed-summary'].textContent, /^Speed: top 80 km\/h/);
  // Right after a GPS fix, a fix without a speed is taken too: for the place and the speed.
  glide(worked, [[27.986, 130000, 22.2]]);
  worked.watches[0].success(fix(27.9865, 135000, null, 50));
  assert.match(worked.elements.status.textContent, /^Location found \(±50 m\)/);
  assert.equal(worked.elements.speed.textContent, '40');            // 56 m in 5 s

  // ---- Mail or goods train. A goods train counts as stopped only below 2.7 km/h, the speed it moves off at; a mail
  // train as before (below 5 km/h, moving off at 2.7 km/h once it has stood still). The choice is kept on the phone.
  const typedTrip = async (type, steps) => {
    const app = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
    app.elements['train-' + type].onclick();
    app.elements.start.onclick();
    app.watches[0].success(fix(...steps[0]));
    await flush();
    glide(app, steps.slice(1));
    return app;
  };
  // Crawling at 4 km/h by the station for 90 s: a mail train's halt, a goods train passing.
  const byStation = [[27.995, 100000, 4], [27.999, 110000, 1.1], [27.9993, 140000, 1.1], [27.9996, 170000, 1.1], [28, 200000, 4],
    [28.004, 210000, 8], [28.012, 220000, 10]];
  assert.deepEqual(entriesOf(await typedTrip('mail', byStation)), [['halt', 'Test Station', 110000, 200000]]);
  const goodsCrawl = await typedTrip('goods', byStation);
  assert.deepEqual(entriesOf(goodsCrawl), [['pass', 'Test Station', 200000, null]]);
  // At 2 km/h for 25 s, a goods train's halt.
  assert.deepEqual(entriesOf(await typedTrip('goods', [[27.995, 100000, 4], [27.9999, 110000, 0.5], [27.9999, 130000, 0.5],
    [28, 135000, 4], [28.01, 145000, 10]])), [['halt', 'Test Station', 110000, 135000]]);
  // The choice shows by Start, is kept, and comes back when the app is opened again; anything else kept is mail.
  assert.equal(goodsCrawl.store.get('safar-train'), 'goods');
  assert.deepEqual([goodsCrawl.elements['train-mail'].className, goodsCrawl.elements['train-goods'].className], ['', 'on']);
  assert.deepEqual([goodsCrawl.elements['train-mail'].ariaPressed, goodsCrawl.elements['train-goods'].ariaPressed], ['false', 'true']);
  const goodsKept = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-train', 'goods']]);
  assert.deepEqual([goodsKept.elements['train-mail'].className, goodsKept.elements['train-goods'].className], ['', 'on']);
  const unknownType = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-train', 'freight']]);
  assert.deepEqual([unknownType.elements['train-mail'].className, unknownType.elements['train-goods'].className], ['on', '']);
  // Changed while tracking, it holds from the next fix: a mail train's crawl is a stop, which a goods train's 4 km/h
  // then ends.
  const switched = await typedTrip('mail', byStation.slice(0, 3));
  switched.elements['train-goods'].onclick();
  glide(switched, byStation.slice(3));
  assert.deepEqual(entriesOf(switched), [['halt', 'Test Station', 110000, 170000]]);

  // Son Nagar Flyover Cabin (FOCS) is found by name and code, and a route down the Garhwa Road line passes it.
  assert.equal(firstOption('FOCS'), 'SON NAGAR FLYOVER CABIN (FOCS)');
  assert.equal(firstOption('son nagar fly'), 'SON NAGAR FLYOVER CABIN (FOCS)');
  pick('origin', 'origin-options', 'SEB', 'SON NAGAR (SEB)');
  pick('destination', 'destination-options', 'ANH', 'ANKORAH AKORHA (ANH)');
  await bundled.elements['find-route'].onclick();
  assert.deepEqual(bundled.elements['route-list'].children.map(rowName),
    ['SON NAGAR (SEB)', 'SON NAGAR FLYOVER CABIN (FOCS)', 'BAGAHABISHUNPUR (BCJ)', 'ANKORAH AKORHA (ANH)']);

  // Via: the shortest DDU -> Prayagraj route runs through Varanasi; a via station takes it along the Mirzapur line.
  const routeNames = () => bundled.elements['route-list'].children.map(rowName);
  const pickVia = (i, text, label) => {
    bundled.elements['via-' + i].dataset = {};
    bundled.elements['via-' + i].value = text;
    bundled.elements['via-' + i].oninput();
    bundled.elements[`via-${i}-options`].children.find(option => option.textContent === label).onclick();
  };
  pick('origin', 'origin-options', 'DDU', 'MUGHAL SARAI JN (MGS) — now Deen Dayal Upadhyaya Jn (DDU)');
  pick('destination', 'destination-options', 'ALD', 'ALLAHABAD JN (ALD) — now Prayagraj Jn (PRYJ)');
  await bundled.elements['find-route'].onclick();
  assert.ok(routeNames().includes('VARANASI JN (BSB)'));
  assert.ok(!routeNames().includes('MIRZAPUR (MZP)'));
  bundled.elements['add-via'].onclick();
  assert.equal(bundled.elements['via-row-1'].hidden, false);
  pickVia(1, 'MZP', 'MIRZAPUR (MZP)');
  await bundled.elements['find-route'].onclick();
  assert.match(bundled.elements['route-note'].textContent, /^Route ready \(via MIRZAPUR\): \d+ stations/);
  const viaRoute = routeNames();
  assert.equal(viaRoute[0], 'MUGHAL SARAI JN (MGS)');
  assert.equal(viaRoute[viaRoute.length - 1], 'ALLAHABAD JN (ALD)');
  assert.ok(viaRoute.includes('MIRZAPUR (MZP)') && !viaRoute.includes('VARANASI JN (BSB)'));
  assert.equal(viaRoute.filter(name => name === 'MIRZAPUR (MZP)').length, 1);
  // A via box with text that is no station stops the route; an empty one is skipped.
  bundled.elements['via-1'].dataset = {};
  bundled.elements['via-1'].value = 'zzzz';
  await bundled.elements['find-route'].onclick();
  assert.match(bundled.elements['route-status'].textContent, /Via station 1 not found/);
  bundled.elements['via-1'].value = '';
  await bundled.elements['find-route'].onclick();
  assert.ok(routeNames().includes('VARANASI JN (BSB)'));

  // Only a code typed, not picked from the list: after the route is built the boxes show the stations that were
  // found, by name and code.
  for (const [id, code] of [['origin', 'ddu'], ['via-1', 'mzp'], ['destination', 'ald']]) {
    bundled.elements[id].dataset = {};
    bundled.elements[id].value = code;
  }
  await bundled.elements['find-route'].onclick();
  assert.match(bundled.elements['route-note'].textContent, /^Route ready \(via MIRZAPUR\)/);
  assert.deepEqual(['origin', 'via-1', 'destination'].map(id => bundled.elements[id].value),
    ['MUGHAL SARAI JN (MGS)', 'MIRZAPUR (MZP)', 'ALLAHABAD JN (ALD)']);
  assert.deepEqual(JSON.parse(bundled.store.get('safar-route')).origin, {value: 'MUGHAL SARAI JN (MGS)', id: 'MGS'});
  // Suggestions left open under a box are put away once the route is built.
  bundled.elements.destination.value = 'ald';
  bundled.elements.destination.oninput();
  assert.ok(bundled.elements['destination-options'].children.length > 0);
  await bundled.elements['find-route'].onclick();
  assert.equal(bundled.elements['destination-options'].children.length, 0);
  assert.equal(bundled.elements.destination.value, 'ALLAHABAD JN (ALD)');
  // A new start station begins another journey: the via boxes are emptied and put away, and the next route has
  // no via in it.
  pick('origin', 'origin-options', 'DDU', 'MUGHAL SARAI JN (MGS) — now Deen Dayal Upadhyaya Jn (DDU)');
  assert.equal(bundled.elements['via-1'].value, '');
  assert.equal(bundled.elements['via-row-1'].hidden, true);
  assert.equal(bundled.elements['add-via'].hidden, false);
  await bundled.elements['find-route'].onclick();
  assert.match(bundled.elements['route-note'].textContent, /^Route ready: \d+ stations/);
  assert.ok(routeNames().includes('VARANASI JN (BSB)') && !routeNames().includes('MIRZAPUR (MZP)'));
  // The first via box comes back empty when asked for again.
  bundled.elements['add-via'].onclick();
  assert.equal(bundled.elements['via-row-1'].hidden, false);
  assert.equal(bundled.elements['via-1'].value, '');

  // A link that passes stations by: the route puts them back. North is known to the timetable between Alpha and
  // Beta, which an OSM link joins directly; Halt has no link at all but lies on the line; Twin is the same place
  // under a second code; Aside is too far off the line, and Loop is linked but lies a long way round.
  const passedStations = stationFetcher([['A', 'Alpha', 28, 77], ['N', 'North', 28.05, 77.002], ['B', 'Beta', 28.1, 77],
    ['H', 'Halt', 28.13, 77.0005], ['T', 'Twin', 28.1301, 77.0005], ['S', 'Aside', 28.15, 77.02], ['L', 'Loop', 28.15, 77.08],
    ['C', 'Gamma', 28.2, 77]]);
  const passed = setup(async url => url === 'edges.json'
    ? {ok: true, json: async () => [['A', 'N', 5.57], ['N', 'B', 5.57], ['B', 'C', 11.12], ['B', 'L', 9.6], ['L', 'C', 9.6]]}
    : url === 'osm-station-routes.json'
      ? {ok: true, json: async () => ({schema_version: 1, edges: [['A', 'B', 11100]]})}
      : passedStations(url));
  await flush();
  passed.elements.origin.value = 'A';
  passed.elements.destination.value = 'C';
  await passed.elements['find-route'].onclick();
  assert.deepEqual(passed.elements['route-list'].children.map(rowName),
    ['Alpha (A)', 'North (N)', 'Beta (B)', 'Halt (H)', 'Gamma (C)']);

  // The same on the real data: Patna to Mughal Sarai goes by Neora, Ara and the cabins before Mughal Sarai, which
  // the shortest links pass by.
  const readJson = name => JSON.parse(fs.readFileSync(require('path').join(__dirname, name), 'utf8'));
  const realFiles = {'stations.json': database, 'osm-stations.json': readJson('osm-stations.json'),
    'edges.json': readJson('edges.json'), 'osm-station-routes.json': readJson('osm-station-routes.json')};
  const patna = setup(async url => ({ok: url in realFiles, json: async () => realFiles[url]}));
  await flush();
  patna.elements.origin.value = 'PNBE';
  patna.elements.destination.value = 'MGS';
  await patna.elements['find-route'].onclick();
  const patnaCodes = patna.elements['route-list'].children.map(rowName).map(name => name.match(/\(([^)]+)\)$/)?.[1]);
  const place = code => patnaCodes.indexOf(code);
  for (const [before, code, after] of [['DNR', 'NEO', 'SDE'], ['JMIR', 'ARA', 'JGWL'], ['KCA', 'EOCM', 'MGS']]) {
    assert.ok(place(before) >= 0 && place(before) < place(code) && place(code) < place(after),
      `${code} is missing between ${before} and ${after}`);
  }
  assert.equal(new Set(patnaCodes).size, patnaCodes.length);

  // The journey from the report, on the real data: down the Grand Chord from before Bhabua Road to past Pusauli, a
  // fix every 2 seconds at 90 km/h. Bhabua Road, Muthani and Pusauli are each logged once, as the train reaches
  // them, with a route and without one. (Muthani was logged at Bhabua Road; without a route OSM's own Muthani was
  // logged as well, and once both stood at Muthani it would have been logged twice there.)
  const toward = (a, b, share) => [a[0] + (b[0] - a[0]) * share, a[1] + (b[1] - a[1]) * share];
  for (const withRoute of [true, false]) {
    const chord = setup(async url => ({ok: url in realFiles, json: async () => realFiles[url]}));
    await flush();
    if (withRoute) {
      chord.elements.origin.value = 'BBU';
      chord.elements.destination.value = 'PSE';
      await chord.elements['find-route'].onclick();
      assert.deepEqual(chord.elements['route-list'].children.map(rowName), ['BHABUA ROAD (BBU)', 'MUTHANI (MTGE)', 'PUSAULI (PSE)']);
    }
    chord.elements.start.onclick();
    const [bhabua, muthani, pusauli] = ['BBU', 'MTGE', 'PSE'].map(placeOf);
    let when = 1000000;
    for (const [from, to] of [[toward(bhabua, muthani, -0.3), bhabua], [bhabua, muthani], [muthani, pusauli], [pusauli, toward(muthani, pusauli, 1.2)]]) {
      const steps = Math.max(1, Math.round(straight(from, to) / 0.05));
      for (let step = 0; step < steps; step++, when += 2000) {
        const [latitude, longitude] = toward(from, to, step / steps);
        chord.watches[0].success({coords: {latitude, longitude, accuracy: 10, speed: 25}, timestamp: when});
      }
    }
    const chordLog = JSON.parse(chord.store.get('trainlog'));
    const what = withRoute ? 'with a route' : 'without a route';
    assert.deepEqual(chordLog.map(entry => entry.id), ['BBU', 'MTGE', 'PSE'], what);
    assert.ok(chordLog[1].t - chordLog[0].t > 180000, `${what}: Muthani is passed minutes after Bhabua Road`);
  }
  // On along the Grand Chord, from Kudra to Sasaram. Going by without a route logged Kudra Bus Stand twice (two OSM
  // bus stands), then Kumahu at Khurmabad Road and Khurmabad at Kumahu (OSM has the two swapped). Now each station is
  // logged once, at its own place, in the timetable's order.
  for (const withRoute of [true, false]) {
    const chord = setup(async url => ({ok: url in realFiles, json: async () => realFiles[url]}));
    await flush();
    const line = ['KTQ', 'KVD', 'SSG', 'KMGE', 'SSM'];
    if (withRoute) {
      chord.elements.origin.value = 'KTQ';
      chord.elements.destination.value = 'SSM';
      await chord.elements['find-route'].onclick();
      assert.deepEqual(chord.elements['route-list'].children.map(rowName).map(name => name.match(/\(([^)]+)\)$/)?.[1]), line);
    }
    chord.elements.start.onclick();
    const spots = line.map(placeOf);
    const legs = [[toward(spots[0], spots[1], -0.3), spots[0]], ...spots.slice(1).map((spot, n) => [spots[n], spot]),
      [spots[spots.length - 1], toward(spots[spots.length - 2], spots[spots.length - 1], 1.3)]];
    let when = 1000000;
    for (const [from, to] of legs) {
      const steps = Math.max(1, Math.round(straight(from, to) / 0.05));
      for (let step = 0; step < steps; step++, when += 2000) {
        const [latitude, longitude] = toward(from, to, step / steps);
        chord.watches[0].success({coords: {latitude, longitude, accuracy: 10, speed: 25}, timestamp: when});
      }
    }
    const chordLog = JSON.parse(chord.store.get('trainlog'));
    assert.deepEqual(chordLog.map(entry => entry.id), line, withRoute ? 'with a route' : 'without a route');
  }

  // Choosing which stations are logged: an unticked route station is skipped, a ticked one is logged, and a
  // station the route missed can be added at its place.
  // Extra stands by the line but belongs to a side line of its own (its link to Side), so the route does not take
  // it in by itself.
  const chosenStations = stationFetcher([['A', 'Alpha', 28, 77], ['B', 'Beta', 28.1, 77], ['C', 'Gamma', 28.2, 77],
    ['D', 'Delta', 28.3, 77], ['X', 'Extra', 28.15, 77.001], ['Y', 'Side', 28.15, 77.06], ['FAR', 'Far Away', 20, 70]]);
  const chosen = setup(async url => url === 'edges.json'
    ? {ok: true, json: async () => [['A', 'B', 11], ['B', 'C', 11], ['C', 'D', 11], ['X', 'Y', 6]]} : chosenStations(url));
  await flush();
  chosen.elements.origin.value = 'A';
  chosen.elements.destination.value = 'D';
  await chosen.elements['find-route'].onclick();
  const rows = () => chosen.elements['route-list'].children;
  assert.deepEqual(rows().map(rowName), ['Alpha (A)', 'Beta (B)', 'Gamma (C)', 'Delta (D)']);
  assert.match(chosen.elements['route-choice'].textContent, /^4 \/ 4 station/);
  rowBox(rows()[1]).checked = false;
  rowBox(rows()[1]).onchange();
  assert.match(chosen.elements['route-choice'].textContent, /^3 \/ 4 station/);
  chosen.elements['add-station'].value = 'FAR';
  chosen.elements['add-station-btn'].onclick();
  assert.match(chosen.elements['add-station-status'].textContent, /from this route; not added/);
  chosen.elements['add-station'].value = 'X';
  chosen.elements['add-station-btn'].onclick();
  assert.deepEqual(rows().map(rowName), ['Alpha (A)', 'Beta (B)', 'Extra (X)', 'Gamma (C)', 'Delta (D)']);
  assert.deepEqual(rows().map(li => rowBox(li).checked), [true, false, true, true, true]);
  chosen.elements.start.onclick();
  const run = chosen.watches[chosen.watches.length - 1];
  for (let i = 0; i <= 80; i++) run.success(fix(27.98 + i * 0.0045, 100000 + i * 10000, 30));
  assert.deepEqual(JSON.parse(chosen.store.get('trainlog')).map(entry => entry.id), ['A', 'X', 'C', 'D']);
  // The route and its ticks are kept: a fresh start of the app on the same phone shows them again.
  chosen.elements.stop.onclick();
  chosen.elements['route-save'].onclick();
  assert.match(chosen.elements['route-note'].textContent, /^Saved: Alpha to Delta, 4 \/ 5 stations/);
  assert.equal(chosen.elements['route-details'].open, false);
  const reopened = setup(async url => url === 'edges.json'
    ? {ok: true, json: async () => [['A', 'B', 11], ['B', 'C', 11], ['C', 'D', 11]]} : chosenStations(url), chosen.store);
  await flush();
  assert.deepEqual(reopened.elements['route-list'].children.map(rowName), ['Alpha (A)', 'Beta (B)', 'Extra (X)', 'Gamma (C)', 'Delta (D)']);
  assert.deepEqual(reopened.elements['route-list'].children.map(li => rowBox(li).checked), [true, false, true, true, true]);
  assert.match(reopened.elements['route-note'].textContent, /^Saved route: Alpha to Delta\. 4 \/ 5 stations/);
  assert.equal(reopened.elements.origin.value, 'Alpha (A)'); // typed as "A": the box shows the station found
  reopened.elements['route-clear'].onclick();
  assert.equal(reopened.store.has('safar-route'), false);
  assert.equal(reopened.elements['route-details'].hidden, true);
  assert.match(reopened.elements['clock-hm'].textContent, /^\d\d:\d\d$/);
  assert.match(reopened.elements['clock-sec'].textContent, /^\d\d$/);
  assert.match(reopened.elements['clock-date'].textContent, /^[A-Z][a-z]+day, \d\d [A-Z][a-z]{2} \d{4}$/);
  assert.equal(typeof reopened.elements.clockTick, 'function');

  // Two screens, the route first. With no route the app opens on the route screen; the clock, tracking and log (the
  // main screen) open once a route is found, and a saved route opens the main screen straight away.
  const lineEdges = async url => url === 'edges.json'
    ? {ok: true, json: async () => [['A', 'B', 11], ['B', 'C', 11], ['C', 'D', 11]]} : chosenStations(url);
  const onScreen = page => (page.elements['route-screen'].hidden === false ? 'route' : '')
    + (page.elements['main-screen'].hidden === false ? 'main' : '');
  const fresh = setup(lineEdges);
  assert.equal(onScreen(fresh), 'route');
  await flush();
  assert.equal(onScreen(fresh), 'route');
  fresh.elements.origin.value = 'A';
  fresh.elements.destination.value = 'A';
  await fresh.elements['find-route'].onclick();
  assert.equal(onScreen(fresh), 'route');   // no route, no main screen
  fresh.elements.destination.value = 'D';
  await fresh.elements['find-route'].onclick();
  assert.equal(onScreen(fresh), 'main');
  assert.equal(fresh.elements['route-details'].hidden, false);
  assert.equal(fresh.elements['route-details'].open, true);
  assert.match(fresh.elements['route-note'].textContent, /^Route ready: \d+ stations/);
  // During a journey neither the route nor the log can be cleared away: Stop comes first.
  fresh.elements.start.onclick();
  const freshRun = fresh.watches[fresh.watches.length - 1];
  for (let i = 0; i <= 80; i++) freshRun.success(fix(27.98 + i * 0.0045, 100000 + i * 10000, 30));
  const freshLog = fresh.store.get('trainlog');
  assert.ok(JSON.parse(freshLog).length > 0);
  fresh.elements['route-clear'].onclick();
  assert.equal(fresh.elements['route-note'].textContent, 'Press Stop before removing the route.');
  fresh.elements.clear.onclick();
  assert.equal(fresh.elements['csv-status'].textContent, 'Press Stop before clearing the log.');
  assert.equal(onScreen(fresh), 'main');
  assert.equal(fresh.store.get('trainlog'), freshLog);
  fresh.elements.stop.onclick();
  // Opened again, the app shows the main screen at once, before its station list is even in.
  const noList = [...fresh.store].filter(([key]) => key !== 'safar-stations-v2');
  assert.equal(onScreen(setup(async () => new Promise(() => {}), noList)), 'main');
  // A saved route that no longer opens with the station list sends the app back to the route screen.
  const lost = setup(stationFetcher([['Q', 'Elsewhere', 20, 80]]), noList);
  await flush();
  assert.equal(onScreen(lost), 'route');
  // Removing the route goes back to the route screen and keeps the log; the boxes keep the stations, to change them.
  fresh.elements['route-clear'].onclick();
  assert.equal(onScreen(fresh), 'route');
  assert.match(fresh.elements['route-status'].textContent, /^Route removed/);
  assert.equal(fresh.store.has('safar-route'), false);
  assert.equal(fresh.store.get('trainlog'), freshLog);
  assert.equal(fresh.elements.origin.value, 'Alpha (A)');
  // Clearing the log starts over: the route screen again, with empty boxes and no via stations.
  fresh.elements['add-via'].onclick();
  fresh.elements['via-1'].value = 'B';
  await fresh.elements['find-route'].onclick();
  assert.equal(onScreen(fresh), 'main');
  fresh.elements.clear.onclick();
  assert.equal(onScreen(fresh), 'route');
  assert.equal(fresh.store.has('trainlog'), false);
  assert.equal(fresh.store.has('safar-route'), false);
  assert.deepEqual(['origin', 'via-1', 'destination'].map(id => fresh.elements[id].value), ['', '', '']);
  assert.equal(fresh.elements['via-row-1'].hidden, true);
  assert.equal(fresh.elements['add-via'].hidden, false);
  assert.equal(fresh.elements['route-details'].hidden, true);
  assert.equal(fresh.elements['route-status'].textContent, 'Log cleared. Choose the route of the next journey.');

  // The limits: a station counts within 250 m, the train is stopping below 5 km/h (1.39 m/s), and a stop of
  // 15 seconds or more is a halt. A train that only crawled, never below 2.7 km/h, moves off again at 5 km/h.
  const limits = setup(stationFetcher([['LIM', 'Limit Station', 28, 77]]));
  limits.elements.start.onclick();
  limits.watches[0].success(fix(27.99, 100000));
  await flush();
  limits.watches[0].success(fix(27.9975, 110000));          // 278 m away: outside the station
  limits.watches[0].success(fix(27.9975, 130000, 0));       // standing there is a stop on the way, not at the station
  limits.watches[0].success(fix(27.998, 160000));           // 222 m away: inside
  limits.watches[0].success(fix(28, 170000, 1.3));          // 4.7 km/h, below 5 km/h: stopped
  limits.watches[0].success(fix(28, 180000, 1.0));          // 3.6 km/h: still stopping (it was moving below 2.7 km/h)
  limits.watches[0].success(fix(28, 190000, 1.4));          // 5.04 km/h: moving again, 20 s after it stopped
  limits.watches[0].success(fix(28.01, 260000));
  const limitLog = JSON.parse(limits.store.get('trainlog'));
  const stationEntry = limitLog.find(entry => entry.id === 'LIM');
  assert.deepEqual([stationEntry.type, stationEntry.arr, stationEntry.dep], ['halt', 170000, 190000]);
  assert.ok(limitLog.some(entry => /^On the way \(0\.28 km from Limit Station\)$/.test(entry.name) && entry.arr === 110001));   // same spot since the fix at 110000: the silence counts

  // Standing still, the train moves off at 2.7 km/h, as asked: the halt runs from the first reading below 5 km/h to
  // the first at 2.7 km/h or more, and the train speeding up from there (3.6 and 4.3 km/h) is not a new stop.
  const metre = 1 / 111320;
  const still = setup(stationFetcher([['STL', 'Still Station', 28, 77]]));
  still.elements.start.onclick();
  still.watches[0].success(fix(27.995, 100000));
  await flush();
  still.watches[0].success(fix(28, 110000, 1.3));            // 4.7 km/h: stopping
  still.watches[0].success(fix(28, 115000, 0.2));            // standing
  still.watches[0].success(fix(28, 140000, 0.2));            // 25 s later, same spot
  still.watches[0].success(fix(28, 150000, 0.8));            // 2.9 km/h: moved off
  still.watches[0].success(fix(28 + 5 * metre, 155000, 1.0));
  still.watches[0].success(fix(28 + 29 * metre, 175000, 1.2));
  still.watches[0].success(fix(28.01, 200000));
  const stillLog = JSON.parse(still.store.get('trainlog'));
  assert.deepEqual(stillLog.map(entry => [entry.id || entry.name, entry.type, entry.arr, entry.dep]),
    [['STL', 'halt', 110000, 150000]]);
  // Crawling at 3.6 km/h for 40 s, never standing: one halt, over when the train is at 5 km/h again (7.2 km/h here),
  // not a halt for every 15 seconds.
  const crawl = setup(stationFetcher([['CRL', 'Crawl Station', 28, 77]]));
  crawl.elements.start.onclick();
  crawl.watches[0].success(fix(27.995, 100000));
  await flush();
  for (let i = 0; i <= 8; i++) crawl.watches[0].success(fix(28 - (55 - 5 * i) * metre, 110000 + 5000 * i, 1.0));
  crawl.watches[0].success(fix(28 - 10 * metre, 155000, 2.0));
  crawl.watches[0].success(fix(28.01, 200000));
  assert.deepEqual(JSON.parse(crawl.store.get('trainlog')).map(entry => [entry.id || entry.name, entry.type, entry.arr, entry.dep]),
    [['CRL', 'halt', 110000, 155000]]);

  // Screen off: the page hears nothing while the train passes a station, but the app kept the fixes. When the
  // page runs again it reads them and the log has the station, at the time the train was really there.
  const missed = [];
  let liveFix, buffersCleared = 0, sessionsEnded = 0, settingsOpened = 0;
  let backgroundState = {backgroundLocation: false, batteryUnrestricted: false, notifications: true, version: 100080};
  const asleep = setup(stationFetcher([['SLP', 'Sleep Station', 28, 77.0005]]), null, {
    isNativePlatform: () => true,
    registerPlugin: name => name === 'SafarBuffer'
      ? {
        drain: async ({after}) => ({fixes: missed.filter(f => f.time > after)}),
        begin: async () => { buffersCleared++; },
        end: async () => { sessionsEnded++; },
        status: async () => backgroundState,
        openSettings: async () => { settingsOpened++; }
      }
      : {addWatcher: async (_options, callback) => { liveFix = callback; return 'w'; }, removeWatcher: async () => {}}
  });
  asleep.elements.start.onclick();
  await flush();
  assert.equal(buffersCleared, 1);
  liveFix({latitude: 27.98, longitude: 77, accuracy: 10, speed: 27, time: 100000}, null);
  await flush();
  for (let i = 1; i <= 100; i++)
    missed.push({time: 100000 + i * 2000, latitude: Math.round((27.98 + i * 0.0005) * 1e4) / 1e4, longitude: 77, accuracy: 10, speed: 27});
  assert.equal(asleep.store.has('trainlog'), false);
  // The page says what Android still needs for tracking with the screen off, and when it is all in place.
  const backgroundCard = asleep.elements['background-status'];
  assert.match(backgroundCard.children[0].textContent, /location permission to "Allow all the time" · Set battery use to "Unrestricted \/ No restrictions" · app version 100080$/);
  assert.equal(backgroundCard.hidden, false);
  // With something missing there is a button that opens the phone's settings for the app.
  assert.equal(backgroundCard.children[1].textContent, 'Open phone settings');
  backgroundCard.children[1].onclick();
  assert.equal(settingsOpened, 1);
  backgroundState = {backgroundLocation: true, batteryUnrestricted: true, notifications: true, version: 100080};
  await asleep.elements.intervals.find(timer => timer.ms === 5000).fn();
  await flush();
  assert.match(backgroundCard.children[0].textContent, /settings are fine ✓ · app version 100080$/);
  assert.equal(backgroundCard.children.length, 1);
  const sleptLog = JSON.parse(asleep.store.get('trainlog'));
  assert.deepEqual(sleptLog.map(entry => [entry.id, entry.type, entry.t]), [['SLP', 'pass', 180000]]);
  // A fix the page already read from the buffer is not used twice when it arrives late.
  liveFix({latitude: 28, longitude: 77, accuracy: 10, speed: 0, time: 180000}, null);
  liveFix({latitude: 28, longitude: 77, accuracy: 10, speed: 0, time: 290000}, null);
  assert.equal(JSON.parse(asleep.store.get('trainlog')).length, 1);
  assert.match(asleep.elements.status.textContent, /Location found/);
  await asleep.elements.stop.onclick();
  assert.equal(sessionsEnded, 1);
  assert.equal(asleep.elements['background-status'].hidden, true);

  // The native list as the app really keeps it: every fix the plugin gives is in it, and it outlives the page.
  // While the page is held up (screen off) it gets no fixes; when it runs again, a live fix may reach it before the
  // next drain. It still takes the fixes it missed first, so a station passed meanwhile is in the log. Then the page
  // is closed and opened again during the journey (Android may do that while the screen is off): the journey is
  // taken up from the last fix the page had, the native list is kept (not dropped as for a new journey), and a
  // station passed while the page was closed is in the log too, at the time the train was there.
  const kept = [], keepAsked = [], running = [];
  let watcher = null, watchers = 0;
  const nativeList = name => name === 'SafarBuffer'
    ? {
      drain: async ({after}) => ({fixes: kept.filter(f => f.time > after)}),
      begin: async ({keep} = {}) => { keepAsked.push(keep); if (!keep) kept.length = 0; },
      end: async () => {}, status: async () => ({})
    }
    : {
      addWatcher: async (_options, callback) => { watcher = callback; running.push('w' + ++watchers); return 'w' + watchers; },
      removeWatcher: async ({id}) => { if (running.includes(id)) running.splice(running.indexOf(id), 1); }
    };
  const along = i => ({time: 100000 + i * 2000, latitude: Math.round((27.98 + i * 0.0005) * 1e4) / 1e4, longitude: 77, accuracy: 10, speed: 27});
  const twoStations = stationFetcher([['ONE', 'Station One', 28, 77.0005], ['TWO', 'Station Two', 28.05, 77.0005]]);
  const firstPage = setup(twoStations, null, {isNativePlatform: () => true, registerPlugin: nativeList});
  firstPage.elements.start.onclick();
  await flush();
  for (let i = 0; i <= 10; i++) { kept.push(along(i)); watcher(along(i), null); }
  await flush();
  for (let i = 11; i <= 60; i++) kept.push(along(i));      // the page is held up: Station One passes at 180000
  kept.push(along(61));
  watcher(along(61), null);                                // the first fix the page hears again
  await flush();
  assert.deepEqual(JSON.parse(firstPage.store.get('trainlog')).map(entry => [entry.id, entry.type, entry.t]), [['ONE', 'pass', 180000]]);
  watcher = null;                                          // the page is closed; Station Two passes at 380000
  for (let i = 62; i <= 200; i++) kept.push(along(i));
  const secondPage = setup(twoStations, firstPage.store, {isNativePlatform: () => true, registerPlugin: nativeList});
  await flush();
  await flush();
  assert.deepEqual(keepAsked, [false, true]);
  assert.deepEqual(JSON.parse(secondPage.store.get('trainlog')).map(entry => [entry.id, entry.type, entry.t]),
    [['ONE', 'pass', 180000], ['TWO', 'pass', 380000]]);
  // The location service still ran the first page's watcher; the second page removed it once its own was running,
  // so after Stop none is left to keep the GPS and the notification on.
  assert.deepEqual(running, ['w2']);
  await secondPage.elements.stop.onclick();
  await flush();
  assert.deepEqual(running, []);

  // A standing train with the screen off: the phone sends no fixes while it sits still. The silence is filled in
  // as a stop from the last fix, so the halt has its real start, not the time fixes came back.
  const silent = setup(stationFetcher([['SIL', 'Silent Station', 28, 77.0005]]));
  silent.elements.start.onclick();
  silent.watches[0].success(fix(27.98, 100000, 27));
  await flush();
  for (let i = 1; i <= 40; i++) silent.watches[0].success(fix(Math.round((27.98 + i * 0.0005) * 1e4) / 1e4, 100000 + i * 2000, i === 40 ? 4 : 27));
  // The last fix, at the platform, still shows the train rolling in at 4 m/s. Then four minutes of silence.
  assert.equal(silent.elements['live-stop'].hidden, true);
  silent.watches[0].success(fix(28.0001, 420000, 3));       // rolling out again, 11 m on
  assert.equal(silent.elements['live-stop'].hidden, true);
  for (let i = 1; i <= 10; i++) silent.watches[0].success(fix(Math.round((28.0001 + i * 0.0005) * 1e4) / 1e4, 420000 + i * 2000, 27));
  const silentEntry = JSON.parse(silent.store.get('trainlog'))[0];
  assert.deepEqual([silentEntry.id, silentEntry.type, silentEntry.arr, silentEntry.dep], ['SIL', 'halt', 180001, 420000]);

  // The stop in progress shows above the log as soon as it counts, at a station by the station's name.
  const standing = setup(stationFetcher([['STD', 'Standing Station', 28, 77.0005]]));
  standing.elements.start.onclick();
  standing.watches[0].success(fix(27.999, 100000, 27));
  await flush();
  standing.watches[0].success(fix(28, 104000, 0));
  standing.watches[0].success(fix(28, 110000, 0));
  assert.equal(standing.elements['live-stop'].hidden, true);  // 6 seconds: not a halt yet
  standing.watches[0].success(fix(28, 119000, 0));
  assert.match(standing.elements['live-stop'].textContent, /^Stopped now: Standing Station \(STD\) — since .+ \(0\.3 min\)$/);
  // The clock's log line shows the stop in progress first, with how long the train has stood so far.
  assert.equal(lineText(standing.elements['clock-log'].children[0]), '▸ Stopped now: Standing Station (STD) · 0.3 min');
  assert.equal(standing.elements['clock-log'].children[0].className, 'head stop');
  standing.watches[0].success(fix(28.0005, 130000, 10));
  assert.equal(standing.elements['live-stop'].hidden, true);
  assert.doesNotMatch(lineText(standing.elements['clock-log'].children[0]), /Stopped now/);

  // Rings. The train runs north along longitude 77 in 55 m steps; 0.001 degrees of longitude is about 98 m here.
  const drive = (app, from, to, t0, speed = 27) => {
    const watch = app.watches[app.watches.length - 1];
    let t = t0;
    for (let lat = from; lat <= to + 1e-9; lat += 0.0005, t += 2000) watch.success(fix(Math.round(lat * 1e4) / 1e4, t, speed));
    return t;
  };
  const logIds = app => JSON.parse(app.store.get('trainlog') || '[]').map(entry => entry.id);

  // A station passed within 100 m is written as soon as the train is 250 m past it, not at the edge of the zone;
  // one that was in range at the same time but only reached a wide ring is dropped.
  const rings = setup(stationFetcher([['CLS', 'Close', 28, 77.0005], ['WID', 'Wide', 28.002, 77.006]]));
  rings.elements.start.onclick();
  rings.watches[0].success(fix(27.98, 100000, 27));
  await flush();
  let clock = drive(rings, 27.9805, 28.002, 102000);
  assert.deepEqual(logIds(rings), []);                       // 222 m past: still inside the 250 m ring
  clock = drive(rings, 28.0025, 28.003, clock);
  assert.deepEqual(logIds(rings), ['CLS']);                  // 278 m past: written, 700 m before the zone ends
  const closeEntry = JSON.parse(rings.store.get('trainlog'))[0];
  assert.equal(closeEntry.type, 'pass');
  assert.ok(closeEntry.near >= 45 && closeEntry.near <= 55);
  assert.match(rings.elements.log.children[0].children[1].textContent, /^Passed: .+ at \d+ km\/h · within \d+ m · up to \d+ km\/h on the way$/);
  drive(rings, 28.0035, 28.03, clock);
  assert.deepEqual(logIds(rings), ['CLS']);                  // Wide (589 m off the line) was beaten by Close

  // A station whose listed position is 589 m off the line is still found, by the 750 m ring, once the zone is left.
  const wide = setup(stationFetcher([['WID', 'Wide', 28, 77.006]]));
  wide.elements.start.onclick();
  wide.watches[0].success(fix(27.98, 100000, 27));
  await flush();
  clock = drive(wide, 27.9805, 28.007, 102000);
  assert.deepEqual(logIds(wide), []);                        // 779 m along: 976 m away, still in the zone
  drive(wide, 28.0075, 28.01, clock);
  assert.deepEqual(logIds(wide), ['WID']);
  const wideEntry = JSON.parse(wide.store.get('trainlog'))[0];
  assert.ok(wideEntry.near >= 580 && wideEntry.near <= 600);

  // Two stations both passed closely are both written, though they were in range together.
  const pair = setup(stationFetcher([['ONE', 'One', 28, 77.0005], ['TWO', 'Two', 28.004, 77.002]]));
  pair.elements.start.onclick();
  pair.watches[0].success(fix(27.98, 100000, 27));
  await flush();
  drive(pair, 27.9805, 28.03, 102000);
  assert.deepEqual(logIds(pair), ['ONE', 'TWO']);

  // Stop pressed while standing at a station: the halt so far is written, not lost.
  const arrived = setup(stationFetcher([['END', 'Terminus', 28, 77.0005]]));
  arrived.elements.start.onclick();
  arrived.watches[0].success(fix(27.98, 100000, 27));
  await flush();
  clock = drive(arrived, 27.9805, 28, 102000);
  arrived.watches[0].success(fix(28, clock, 0));
  arrived.watches[0].success(fix(28, clock + 60000, 0));
  arrived.elements.stop.onclick();
  const endEntry = JSON.parse(arrived.store.get('trainlog'))[0];
  assert.deepEqual([endEntry.id, endEntry.type, endEntry.arr, endEntry.dep], ['END', 'halt', clock, clock + 60000]);

  // Full-screen clock: only the look changes; a station passed meanwhile is still logged, with its speed shown.
  const big = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  big.elements.start.onclick();
  big.elements['clock-full'].onclick();
  assert.equal(big.elements.body.className, 'clockmode');
  assert.equal(big.elements['clock-full'].innerHTML, 'EXIT');
  big.watches[0].success(fix(27.99, 100000));
  await flush();
  big.watches[0].success(fix(28, 110000));
  big.watches[0].success(fix(28.01, 120000));
  assert.equal(JSON.parse(big.store.get('trainlog'))[0].id, 'TST');
  assert.equal(big.elements.speed.textContent, '36');
  big.elements['clock-full'].onclick();
  assert.equal(big.elements.body.className, '');
  // Ten colours for the time in a dropdown that shows the colours themselves; the pick is kept for the next start.
  const menu = big.elements['clock-color-menu'];
  assert.equal(menu.children.length, 10);
  assert.ok(menu.children.every(choice => !choice.textContent && /^#[0-9a-f]{6}$/.test(choice.style.background)));
  assert.equal(menu.hidden, true);
  assert.equal(big.elements['clock-time'].style.color, '#f8fafc');
  big.elements['clock-color'].onclick();
  assert.equal(menu.hidden, false);
  menu.children[4].onclick();
  assert.equal(menu.hidden, true);
  assert.equal(big.elements['clock-time'].style.color, '#f472b6');
  assert.equal(big.elements['clock-color-now'].style.background, '#f472b6');
  const recoloured = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), big.store);
  assert.equal(recoloured.elements['clock-time'].style.color, '#f472b6');
  assert.equal(recoloured.elements['clock-color-now'].style.background, '#f472b6');
  assert.match(big.elements['clock-full'].innerHTML, /^<svg /);

  // ---- Sizes of the full-screen clock. A small gear next to EXIT, there only in full screen, opens a bar where the
  // time (hours, minutes and seconds together), the speed dial and the date are each made larger or smaller, in two
  // ways: Auto, where the time and the date fill what the dial leaves them, and Custom, where each keeps its own size.
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.01, `${what}: ${a} against ${b}`);
  const tallness = box => box[3] - box[1], wideness = box => box[2] - box[0];
  const covers = (a, b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;
  const within = (box, long, short) => box[0] >= -0.5 && box[1] >= -0.5 && box[2] <= long + 0.5 && box[3] <= short + 0.5;
  const layout = big.context.clockLayout;
  // lineTall: how tall a line of the next station or the log is, for 100 px of font.
  const measures = {width: 304, digit: 72, foot: 84, dateWide: 1150, dateTall: 117, dateTop: 59, buttonsWide: 92, lineTall: 120};
  const ones = {time: 1, dial: 1, date: 1, next: 1, log: 1};
  // Untouched, either way lays the clock out exactly as before its sizes could be set.
  const smallFont = {...measures, width: 244, digit: 57.6, foot: 67, dateWide: 920, dateTall: 94, dateTop: 55, lineTall: 96};
  for (const [long, short, m] of [[780, 360, measures], [735, 360, smallFont], [891, 411, measures], [640, 360, measures], [1280, 800, measures]]) {
    const font = Math.max(40, Math.min((long - 24) / m.width, (short - 216) / m.digit) * 100);
    const wide = Math.max(1, Math.min(1.3, (long - 24) / (m.width * font / 100)));
    const tall = Math.max(1, Math.min(1.3, (short - 216) / (m.digit * font / 100)));
    const date = Math.max(12, Math.min((long - 244) / m.dateWide, short * 0.17 / m.dateTall) * 100);
    for (const auto of [true, false]) {
      const got = layout(long, short, m, ones, auto), what = `${long}x${short} ${auto ? 'Auto' : 'Custom'}`;
      near(got.dial, 182, what + ' dial');
      near(got.date, date, what + ' date');
      near(got.time.font, font, what + ' time font');
      near(got.time.wide, wide, what + ' time stretch across');
      near(got.time.tall, tall, what + ' time stretch up');
      near(got.time.left, Math.max(0, (long - m.width * font / 100 * wide) / 2), what + ' time left');
      near(got.time.top, short - 12 - m.foot * font / 100 * tall, what + ' time top');
    }
  }
  // Auto: a larger dial takes room from the time and the date, a smaller one gives it back. (The time may go beside
  // a large dial, taller but narrower there; what it takes of the screen only ever shrinks as the dial grows.)
  const area = box => wideness(box) * tallness(box);
  const plain = layout(780, 360, measures, ones, true);
  const larger = layout(780, 360, measures, {...ones, dial: 1.4}, true);
  const smaller = layout(780, 360, measures, {...ones, dial: 0.6}, true);
  near(larger.dial, 182 * 1.4, 'larger dial');
  near(smaller.dial, 182 * 0.6, 'smaller dial');
  assert.ok(larger.date < plain.date && area(larger.rects.time) < area(plain.rects.time), 'a larger dial makes room');
  // A smaller dial gives room back to the time. The date keeps its size then: larger, it would push the next station
  // and the log down onto the time, and the time would come out smaller for a smaller dial.
  near(smaller.date, plain.date, 'the date with a smaller dial');
  assert.ok(tallness(smaller.rects.time) > tallness(plain.rects.time), 'a smaller dial gives room back');
  for (const [long, short] of [[780, 360], [891, 411], [640, 360]]) {
    let before = Infinity;
    for (let dial = 0.4; dial <= 2.2; dial += 0.05) {
      const now = area(layout(long, short, measures, {...ones, dial}, true).rects.time);
      assert.ok(now <= before + 0.5, `${long}x${short}: the time never grows as the dial grows (${dial.toFixed(2)})`);
      before = now;
    }
  }
  // The time's own size: hours, minutes and seconds together, in the same shape, still standing at the bottom.
  const halfTime = layout(780, 360, measures, {...ones, time: 0.5}, true);
  near(halfTime.time.font, plain.time.font / 2, 'half time');
  near(halfTime.time.wide, plain.time.wide, 'half time, same shape');
  near(halfTime.rects.time[3], 348, 'half time at the bottom');
  near(layout(780, 360, measures, {...ones, date: 0.5}, true).date, plain.date / 2, 'half date');
  // Never past what fits: in Auto the time and the date go up to 100 %, the dial up to the screen's height.
  const most = layout(780, 360, measures, {time: 3, dial: 9, date: 3}, true);
  assert.deepEqual(most.sizes, {time: 1, dial: most.limits.dial[1], date: 1, next: 1, log: 1});
  near(most.dial, 360 - 28, 'largest dial');
  assert.deepEqual(layout(780, 360, measures, {time: 0, dial: 0, date: 0}, true).sizes, {time: 0.3, dial: 0.4, date: 0.3, next: 1, log: 1});
  // With the dial as tall as the screen, the time goes beside it instead of under it.
  assert.ok(most.rects.time[2] <= most.rects.dial[0] && tallness(most.rects.time) > 60, 'the time beside a tall dial');
  // Whatever the sizes, nothing covers anything else and everything stays on the screen.
  for (const [long, short] of [[780, 360], [891, 411], [640, 360], [1280, 800], [735, 360]])
    for (const dial of [0.4, 0.7, 1, 1.3, 1.6, 2, 9]) for (const time of [0.3, 0.7, 1]) for (const date of [0.3, 1]) for (const line of [0.5, 1, 1.5]) {
      const got = layout(long, short, measures, {time, dial, date, next: line, log: line}, true), r = got.rects;
      const what = `Auto ${long}x${short} ${dial}/${time}/${date}/${line}`;
      for (const [name, box] of Object.entries(r)) assert.ok(within(box, long, short), `${what}: ${name} on the screen ${box}`);
      const names = ['dial', 'time', 'date', 'buttons', 'next', 'log'];
      assert.deepEqual(Object.keys(r).sort(), names.slice().sort());
      for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
        const [a, b] = [names[i], names[j]];
        assert.ok(!covers(r[a], r[b]), `${what}: ${a} ${r[a].map(Math.round)} clear of ${b} ${r[b].map(Math.round)}`);
      }
    }
  // Custom: each keeps its own size; a larger dial leaves the time and the date as they were.
  const own = layout(780, 360, measures, {...ones, dial: 1.5}, false);
  near(own.dial, 273, 'Custom dial');
  near(own.date, plain.date, 'Custom date untouched by the dial');
  near(own.time.font, plain.time.font, 'Custom time untouched by the dial');
  // The time already fills the width: larger, it grows taller (up to 1.3 times), smaller it keeps its shape.
  const tallerTime = layout(780, 360, measures, {...ones, time: 1.2}, false);
  near(tallness(tallerTime.rects.time), 1.2 * tallness(plain.rects.time), 'Custom taller time');
  near(wideness(tallerTime.rects.time), wideness(plain.rects.time), 'Custom taller time, same width');
  const smallerTime = layout(780, 360, measures, {...ones, time: 0.5}, false);
  near(smallerTime.time.font, plain.time.font / 2, 'Custom smaller time');
  near(smallerTime.time.wide, plain.time.wide, 'Custom smaller time, same shape');
  near(layout(780, 360, measures, {...ones, date: 1.3}, false).date, plain.date * 1.3, 'Custom larger date');
  const ownMost = layout(780, 360, measures, {time: 9, dial: 9, date: 9}, false);
  assert.deepEqual(ownMost.sizes, {time: ownMost.limits.time[1], dial: ownMost.limits.dial[1], date: ownMost.limits.date[1], next: 1, log: 1});
  near(ownMost.limits.time[1], 1.3, 'Custom time limit');
  for (const [name, box] of Object.entries(ownMost.rects)) assert.ok(within(box, 780, 360), `Custom largest: ${name} on the screen ${box}`);

  // ---- The next station and the journey log, one line each under the date. By themselves they take the room
  // between the date and the dial's foot, so the time keeps its size: at most 9 % of the screen's height and three
  // fifths of the date's height each, at least 6.5 % of the screen's height (then they push the time down instead).
  // Worked by hand for 780 x 360: the date (46.609 px of font, 117 tall per 100) ends at 59 + 54.533 = 113.533. Two
  // lines with a gap of 8 above each would have (196 - 113.533 - 16) / 2 = 33.23 px each; 9 % of 360 is 32.4, so
  // each line is 32.4 px tall: 27 px of font at 120 per 100. Beside the dial they end 8 px before it (584 - 8).
  const lines = layout(780, 360, measures, ones, true);
  near(lines.next, 27, 'next station font');
  near(lines.log, 27, 'journey log font');
  assert.deepEqual(lines.rects.next.map(v => Math.round(v * 100) / 100), [16, 121.53, 576, 153.93]);
  assert.deepEqual(lines.rects.log.map(v => Math.round(v * 100) / 100), [16, 161.93, 576, 194.33]);
  // A tablet, 1280 x 800: the date (90.087 px, ending at 164.40) leaves 7.8 px a line beside the dial, too little;
  // each line is 6.5 % of 800 = 52 px tall. The first still starts beside the dial and ends before it; the second
  // starts below the dial's foot (196) and reaches across. The time, which fills the width anyway, keeps its size.
  const tablet = layout(1280, 800, measures, ones, true);
  near(tablet.next, 52 / 1.2, 'tablet line font');
  assert.deepEqual(tablet.rects.next.map(v => Math.round(v * 100) / 100), [16, 172.4, 1076, 224.4]);
  assert.deepEqual(tablet.rects.log.map(v => Math.round(v * 100) / 100), [16, 232.4, 1264, 284.4]);
  // Their own sizes: larger in Auto they push the time down (smaller) rather than cover it.
  const bigLines = layout(780, 360, measures, {...ones, next: 1.5, log: 1.5}, true);
  near(bigLines.next, 40.5, 'next station at 150 %');
  near(bigLines.log, 40.5, 'journey log at 150 %');
  near(bigLines.rects.log[3], 113.533 + 8 + 48.6 + 8 + 48.6, 'larger lines end lower');
  assert.ok(bigLines.time.font < lines.time.font && bigLines.rects.time[1] >= bigLines.rects.log[3] + 8 - 0.01, 'larger lines push the time down');
  near(layout(780, 360, measures, {...ones, log: 0.5}, true).log, 13.5, 'journey log at 50 %');
  // 50 % to 150 % in Auto, 50 % to 200 % in Custom.
  assert.deepEqual(layout(780, 360, measures, {...ones, next: 9, log: 0}, true).sizes, {...ones, next: 1.5, log: 0.5});
  assert.deepEqual(layout(780, 360, measures, {...ones, next: 9, log: 0}, false).sizes, {...ones, next: 2, log: 0.5});
  // Custom: each keeps its own size whatever the dial does; beside a larger dial the lines end before it.
  const ownLines = layout(780, 360, measures, {...ones, dial: 1.5, next: 1.2}, false);
  near(ownLines.next, 27 * 1.2, 'Custom next station');
  near(ownLines.log, 27, 'Custom log untouched by the dial');
  near(ownLines.rects.next[2], 780 - 14 - 273 - 8, 'Custom next ends before the larger dial');

  // ---- Places. With the gear's bar open, a part drawn with one finger goes where the finger takes it. Where it was
  // put is kept as the point it grows from (the dial's top right corner, the middle of the time's foot, the top left
  // of the date and of each line), as a share of the screen's width and height. A part never goes past the screen's
  // edges, and the others stay where they were.
  const placed = (places, auto = true) => layout(780, 360, measures, ones, auto, places);
  const r2 = box => box.map(v => Math.round(v * 100) / 100);
  // The dial's corner put 10 % across and half way down would stick out on the left and at the bottom: it is drawn
  // back onto the screen. The rest is where it was.
  const dialPut = placed({dial: [0.1, 0.5]});
  assert.deepEqual(r2(dialPut.rects.dial), [0, 178, 182, 360]);
  for (const part of ['time', 'date', 'next', 'log']) assert.deepEqual(r2(dialPut.rects[part]), r2(lines.rects[part]), part);
  // The date (536 px wide here) put with its corner in the middle would run off the right edge: it ends there.
  assert.deepEqual(r2(placed({date: [0.5, 0.5]}).rects.date), [244, 180, 780, 234.53]);
  // The time (756 x 144, the foot of its line 168 px under the line's top) with the middle of its foot 200 px down.
  const lifted = placed({time: [0.5, 200 / 360]});
  assert.deepEqual(r2(lifted.rects.time), [12, 56, 768, 200]);
  near(lifted.time.top, 200 - 168, 'the line of the time goes with it');
  near(lifted.time.left, 12, 'the time across');
  near(lifted.time.font, lines.time.font, 'the time keeps its size');
  // A line runs from where it is put to 16 px short of the right edge, no wider than in its own place (560 px) and
  // no narrower than 8 times its font (216 px).
  assert.deepEqual(r2(placed({next: [500 / 780, 300 / 360]}).rects.next), [500, 300, 764, 332.4]);
  assert.deepEqual(r2(placed({next: [760 / 780, 340 / 360]}).rects.next), [548, 327.6, 764, 360]);
  assert.deepEqual(r2(placed({log: [0.05, 0.9]}).rects.log), [39, 324, 599, 356.4]);
  // Custom places the same way.
  assert.deepEqual(r2(placed({date: [0.5, 0.5]}, false).rects.date), [244, 180, 780, 234.53]);
  // Anything else kept there is let be: the part stays in its own place.
  const junk = placed({dial: [NaN, 1], date: 'x', time: [0.5]});
  for (const part of ['dial', 'date', 'time']) assert.deepEqual(r2(junk.rects[part]), r2(lines.rects[part]), part);

  // The gear and its bar, as the user works them.
  const sized = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  const knob = sized.elements;
  assert.equal(knob['clock-sizes'].hidden, true);
  knob['clock-edit'].onclick();                       // not in full screen: nothing opens
  assert.equal(knob['clock-sizes'].hidden, true);
  knob['clock-full'].onclick();
  knob['clock-time'].onclick?.();                     // the clock itself changes nothing until the gear is pressed
  assert.equal(knob['clock-sizes'].hidden, true);
  knob['clock-edit'].onclick();
  assert.equal(knob['clock-sizes'].hidden, false);
  assert.equal(knob['size-time'].className, 'on');    // the time first, in Auto
  assert.equal(knob['size-auto'].className, 'on');
  assert.equal(knob['size-value'].textContent, '100%');
  knob['size-down'].onclick();
  assert.equal(knob['size-value'].textContent, '95%');
  knob['size-dial'].onclick();
  assert.equal(knob['size-dial'].className, 'on');
  assert.equal(knob['size-time'].className, '');
  assert.equal(knob['clock-sizes'].className, 'low');  // the bar keeps out of the way of what is being sized
  knob['size-up'].onclick();
  knob['size-up'].onclick();
  assert.equal(knob['size-value'].textContent, '110%');
  knob['clock-date'].onclick();                       // a tap on the date picks the date
  assert.equal(knob['size-date'].className, 'on');
  knob['size-custom'].onclick();                      // Custom has sizes of its own
  assert.equal(knob['size-custom'].className, 'on');
  assert.equal(knob['size-auto'].className, '');
  assert.equal(knob['size-value'].textContent, '100%');
  knob['size-up'].onclick();
  assert.equal(knob['size-value'].textContent, '105%');
  // The next station and the journey log are sized the same way, each with a button of its own; the bar keeps out
  // of their way at the bottom.
  knob['size-log'].onclick();
  assert.equal(knob['size-log'].className, 'on');
  assert.equal(knob['size-date'].className, '');
  assert.equal(knob['clock-sizes'].className, 'low');
  assert.equal(knob['size-value'].textContent, '100%');
  knob['size-up'].onclick();
  knob['size-next'].onclick();
  assert.equal(knob['size-next'].className, 'on');
  knob['size-down'].onclick();
  assert.equal(knob['size-value'].textContent, '95%');
  assert.deepEqual(JSON.parse(sized.store.get('safar-clock-sizes')),
    {mode: 'custom', auto: {time: 0.95, dial: 1.1, date: 1, next: 1, log: 1}, custom: {time: 1, dial: 1, date: 1.05, next: 0.95, log: 1.05}});
  knob['size-done'].onclick();
  assert.equal(knob['clock-sizes'].hidden, true);
  // Kept for the next start; "Reset" puts the sizes of the way in use back.
  const resized = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), sized.store);
  const again = resized.elements;
  again['clock-full'].onclick();
  again['clock-edit'].onclick();
  assert.equal(again['size-custom'].className, 'on');
  again['size-date'].onclick();
  assert.equal(again['size-value'].textContent, '105%');
  again['size-reset'].onclick();
  assert.equal(again['size-value'].textContent, '100%');
  assert.deepEqual(JSON.parse(resized.store.get('safar-clock-sizes')),
    {mode: 'custom', auto: {time: 0.95, dial: 1.1, date: 1, next: 1, log: 1}, custom: ones});
  // EXIT closes the bar with the full-screen clock, and the dial goes back to its everyday size.
  again['clock-full'].onclick();
  assert.equal(again['clock-sizes'].hidden, true);
  assert.equal(again.body.className, '');
  assert.equal(again.speedo.style.width, '');

  // ---- Sizing like a picture. With the bar open, the part being sized sits in a dashed box with a handle at each
  // corner (top left, top right, bottom right, bottom left, in the clock's own measure). A corner drawn away from
  // where the part stands makes it larger, drawn towards it smaller, by how much farther or nearer the finger is; two
  // fingers spread or pinched anywhere on the clock do the same by how much farther apart they are.
  const fallback = {width: 305, digit: 71.1, foot: 84.5, dateWide: 1150, dateTall: 117, dateTop: 59, buttonsWide: 92, lineTall: 120};
  const drawn = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, {innerWidth: 360, innerHeight: 735});
  const hand = drawn.elements;
  const keptSizes = () => JSON.parse(drawn.store.get('safar-clock-sizes'));
  const reach = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // The clock is turned: its left-to-right runs down the page, its top-to-bottom from the page's right edge.
  const onPage = ([u, v]) => ({clientX: 360 - v, clientY: u});
  hand['clock-full'].onclick();
  assert.equal(hand.body.className, 'clockmode turned');
  assert.equal(hand['size-box'].hidden, true);        // no box or handles until the gear is pressed
  assert.equal(hand['size-handle-0'].hidden, true);
  hand['clock-edit'].onclick();
  hand['size-dial'].onclick();
  assert.equal(hand['size-box'].hidden, false);
  for (let i = 0; i < 4; i++) assert.equal(hand[`size-handle-${i}`].hidden, false);
  const dialBox = drawn.context.clockLayout(735, 360, fallback, ones, true).rects.dial;
  near(parseFloat(hand['size-box'].style.left), dialBox[0] - 6, 'box round the dial, left');
  near(parseFloat(hand['size-box'].style.width), dialBox[2] - dialBox[0] + 12, 'box round the dial, width');
  const lowLeft = [dialBox[0] - 6, dialBox[3] + 6], dialCorner = [dialBox[2], dialBox[1]];
  near(parseFloat(hand['size-handle-3'].style.left), lowLeft[0], 'bottom left handle, across');
  near(parseFloat(hand['size-handle-3'].style.top), lowLeft[1], 'bottom left handle, down');
  // The dial stands in its top right corner: its bottom left corner drawn out makes it larger.
  const out = [lowLeft[0] - 40, lowLeft[1] + 40];
  hand['size-handle-3'].onpointerdown({pointerId: 7, ...onPage(lowLeft)});
  hand['size-handle-3'].onpointermove({pointerId: 7, ...onPage(out)});
  hand['size-handle-3'].onpointerup({pointerId: 7});
  const drawnOut = Math.round(reach(out, dialCorner) / reach(lowLeft, dialCorner) * 100) / 100;
  assert.ok(drawnOut > 1.2);
  near(keptSizes().auto.dial, drawnOut, 'a corner drawn out');
  // The handles moved with the larger dial; another finger on another handle, drawn in, makes it smaller again.
  const grown = drawn.context.clockLayout(735, 360, fallback, {...ones, dial: drawnOut}, true).rects.dial;
  near(parseFloat(hand['size-handle-0'].style.left), grown[0] - 6, 'top left handle follows the dial');
  const topLeft = [grown[0] - 6, grown[1] - 6], inward = [topLeft[0] + 60, topLeft[1]];
  hand['size-handle-0'].onpointerdown({pointerId: 8, ...onPage(topLeft)});
  hand['size-handle-0'].onpointermove({pointerId: 9, ...onPage([0, 0])});   // another finger's move is not this drag
  near(keptSizes().auto.dial, drawnOut, 'another finger does not drag');
  hand['size-handle-0'].onpointermove({pointerId: 8, ...onPage(inward)});
  hand['size-handle-0'].onpointerup({pointerId: 8});
  const drawnIn = Math.round(drawnOut * reach(inward, [grown[2], grown[1]]) / reach(topLeft, [grown[2], grown[1]]) * 100) / 100;
  assert.ok(drawnIn < drawnOut);
  near(keptSizes().auto.dial, drawnIn, 'a corner drawn in');
  // The time stands on the middle of its foot; the date in its top left corner.
  hand['size-time'].onclick();
  const timeBox = drawn.context.clockLayout(735, 360, fallback, {...ones, dial: drawnIn}, true).rects.time;
  near(parseFloat(hand['size-box'].style.top), timeBox[1] - 6, 'box round the time');
  hand['size-date'].onclick();
  const dateBox = drawn.context.clockLayout(735, 360, fallback, {...ones, dial: drawnIn}, true).rects.date;
  near(parseFloat(hand['size-box'].style.left), dateBox[0] - 6, 'box round the date');
  // Two fingers on the dial's size: pinched to half their distance apart, it halves; spread to twice, it doubles.
  // One finger alone changes nothing.
  hand['size-dial'].onclick();
  const body = hand.body;
  // (The first finger is drawn less than a move: drawn farther, one finger on a part moves it, as below.)
  body.onpointerdown({pointerId: 1, clientX: 100, clientY: 300, target: body});
  body.onpointermove({pointerId: 1, clientX: 97, clientY: 300, target: body});
  near(keptSizes().auto.dial, drawnIn, 'one finger does not pinch');
  body.onpointerdown({pointerId: 2, clientX: 197, clientY: 300, target: body});
  body.onpointermove({pointerId: 2, clientX: 147, clientY: 300, target: body});   // 100 apart -> 50 apart
  body.onpointerup({pointerId: 2, target: body});
  body.onpointerup({pointerId: 1, target: body});
  assert.ok(!drawn.store.get('safar-clock-places'), 'nothing was moved');
  near(keptSizes().auto.dial, Math.round(drawnIn / 2 * 100) / 100, 'pinched to half');
  const halved = keptSizes().auto.dial;
  body.onpointerdown({pointerId: 3, clientX: 100, clientY: 300, target: body});
  body.onpointerdown({pointerId: 4, clientX: 150, clientY: 300, target: body});
  body.onpointermove({pointerId: 4, clientX: 200, clientY: 300, target: body});  // 50 apart -> 100 apart
  body.onpointerup({pointerId: 3, target: body});
  body.onpointerup({pointerId: 4, target: body});
  near(keptSizes().auto.dial, Math.round(halved * 2 * 100) / 100, 'spread to twice');
  // Fingers on the bar or a handle are not a pinch.
  const onBar = {closest: selector => selector.includes('#clock-sizes') ? {} : null};
  body.onpointerdown({pointerId: 5, clientX: 100, clientY: 300, target: onBar});
  body.onpointerdown({pointerId: 6, clientX: 150, clientY: 300, target: body});
  body.onpointermove({pointerId: 6, clientX: 300, clientY: 300, target: body});
  body.onpointerup({pointerId: 5, target: onBar});
  body.onpointerup({pointerId: 6, target: body});
  near(keptSizes().auto.dial, Math.round(halved * 2 * 100) / 100, 'a finger on the bar is not a pinch');
  // The other finger, alone, moved the part it came down on: the time, 150 px up the clock.
  assert.ok(JSON.parse(drawn.store.get('safar-clock-places')).auto.time, 'the lone finger moved the time');
  // With the bar closed, no box, no handles, and two fingers change nothing.
  hand['size-done'].onclick();
  assert.equal(hand['size-box'].hidden, true);
  assert.equal(hand['size-handle-2'].hidden, true);
  const closedSize = keptSizes().auto.dial;
  body.onpointerdown({pointerId: 10, clientX: 100, clientY: 300, target: body});
  body.onpointerdown({pointerId: 11, clientX: 150, clientY: 300, target: body});
  body.onpointermove({pointerId: 11, clientX: 300, clientY: 300, target: body});
  body.onpointerup({pointerId: 10, target: body});
  body.onpointerup({pointerId: 11, target: body});
  near(keptSizes().auto.dial, closedSize, 'no pinch with the bar closed');

  // ---- The journey log in the full-screen clock: one line, which a tap opens to the stop in progress and the last
  // five entries, newest first, each as the main screen's log has it (halts amber, stations passed green); a second
  // tap closes it. The gear and EXIT close it too, and while the gear's bar is open a tap on it picks it for sizing.
  const entries = [1, 2, 3, 4, 5, 6, 7].map(i => i % 3
    ? {name: `Station ${i}`, id: `ST${i}`, type: 'pass', t: i * 600000, near: 20 + i}
    : {name: `Station ${i}`, id: `ST${i}`, type: 'halt', arr: i * 600000, dep: i * 600000 + 120000, near: 30});
  // Sizes kept by the version before these lines: the lines come at their own size.
  const oldSizes = JSON.stringify({mode: 'auto', auto: {time: 0.9, dial: 1.2, date: 1}, custom: {time: 1, dial: 1, date: 1}});
  const shelf = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['trainlog', JSON.stringify(entries)], ['safar-clock-sizes', oldSizes]]);
  const sh = shelf.elements, logBox = sh['clock-log'], headOf = () => lineText(logBox.children[0]);
  assert.equal(headOf(), `▸ Last: Station 7 (ST7) · ${clockTime(4200000)}`);
  assert.equal(logBox.children.length, 1);
  logBox.onclick();                                    // not in the full-screen clock: nothing opens
  assert.equal(logBox.children.length, 1);
  sh['clock-full'].onclick();
  logBox.onclick();
  assert.equal(logBox.className, 'open');
  assert.equal(headOf(), '▾ Journey log');
  assert.deepEqual(logBox.children.slice(1).map(item => [item.className, item.children[0].textContent]),
    [['item pass', 'Station 7 (ST7)'], ['item stop', 'Station 6 (ST6)'], ['item pass', 'Station 5 (ST5)'],
      ['item pass', 'Station 4 (ST4)'], ['item stop', 'Station 3 (ST3)']]);
  assert.equal(logBox.children[1].children[1].textContent, ` Passed: ${clockTime(4200000)} · within 27 m`);
  assert.equal(logBox.children[2].children[1].textContent, ` Stopped: ${clockTime(3600000)} to ${clockTime(3720000)} (2 min) · within 30 m`);
  logBox.onclick();
  assert.equal(logBox.className, '');
  assert.equal(logBox.children.length, 1);
  assert.match(headOf(), /^▸ Last: Station 7 \(ST7\)/);
  // Open, a new entry comes in at the top and the oldest of the five goes.
  logBox.onclick();
  shelf.elements.start.onclick();
  shelf.watches[0].success(fix(27.99, 5000000));
  await flush();
  shelf.watches[0].success(fix(28, 5010000));
  shelf.watches[0].success(fix(28.01, 5020000));
  assert.deepEqual(logBox.children.slice(1).map(item => item.children[0].textContent),
    ['Test Station (TST)', 'Station 7 (ST7)', 'Station 6 (ST6)', 'Station 5 (ST5)', 'Station 4 (ST4)']);
  // The stop in progress stands above the entries.
  shelf.watches[0].success(fix(28.02, 5030000, 0));
  shelf.watches[0].success(fix(28.02, 5050000, 0));
  assert.equal(logBox.children.length, 7);
  assert.equal(logBox.children[1].className, 'item stop');
  assert.match(logBox.children[1].children[0].textContent, /^Stopped now: On the way \(\d\.\d\d km from Test Station\)$/);
  assert.equal(logBox.children[1].children[1].textContent, ` since ${clockTime(5030000)} (0.3 min)`);
  // The gear closes it, so the line can be sized: a tap on it then picks it rather than opening it, and a tap on the
  // next station picks that. The old sizes came in whole, the new parts at 100 %.
  sh['clock-edit'].onclick();
  assert.equal(logBox.children.length, 1);
  logBox.onclick();
  assert.equal(sh['size-log'].className, 'on');
  assert.equal(logBox.children.length, 1);
  assert.equal(sh['size-value'].textContent, '100%');
  sh['clock-next'].onclick();
  assert.equal(sh['size-next'].className, 'on');
  sh['size-up'].onclick();
  assert.deepEqual(JSON.parse(shelf.store.get('safar-clock-sizes')).auto, {time: 0.9, dial: 1.2, date: 1, next: 1.05, log: 1});
  sh['size-done'].onclick();
  // EXIT closes it too.
  logBox.onclick();
  assert.equal(logBox.className, 'open');
  sh['clock-full'].onclick();
  assert.equal(logBox.className, '');
  assert.equal(logBox.children.length, 1);
  // The clock is laid out with EXIT already in place. The full-screen sign it replaces is taller: laid out under that
  // sign, the date stood 12 px lower than where it comes out, and the two lines, placed after it, 12 px too low. (The
  // date stands 10 px under EXIT and the gear: 14 px from the top, then the buttons, 35 px tall with EXIT.)
  const exitFirst = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, {innerWidth: 735, innerHeight: 360});
  const exitButtons = exitFirst.context.document.getElementById('clock-buttons');
  Object.defineProperty(exitButtons, 'offsetTop', {get: () => 14});
  Object.defineProperty(exitButtons, 'offsetHeight',
    {get: () => /^<svg/.test(exitFirst.elements['clock-full'].innerHTML) ? 47 : 35});
  exitFirst.elements['clock-full'].onclick();
  const exitLaid = exitFirst.context.clockLayout(735, 360, fallback, ones, true);
  near(parseFloat(exitFirst.elements['clock-date'].style.top), 59, 'the date under EXIT and the gear');
  near(parseFloat(exitFirst.elements['clock-next'].style.top), exitLaid.rects.next[1], 'the next station under the date as it stands');
  near(parseFloat(exitFirst.elements['clock-log'].style.top), exitLaid.rects.log[1], 'the log under the next station');
  near(parseFloat(exitFirst.elements['clock-next'].style.fontSize), exitLaid.next, 'the lines sized for where they stand');
  // ---- Moving by hand, as the user works it: with the gear's bar open, one finger on a part drawn away moves it there
  // (and picks it for sizing). EXIT and the gear stay where they are.
  const mover = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, {innerWidth: 780, innerHeight: 360});
  const mv = mover.elements, keptPlaces = () => JSON.parse(mover.store.get('safar-clock-places') || 'null');
  const finger = (type, id, x, y, target = mv.body) => mv.body['onpointer' + type]({pointerId: id, clientX: x, clientY: y, target});
  const draw = (id, from, to, target) => {
    finger('down', id, ...from, target);
    finger('move', id, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, target);
    finger('move', id, ...to, target);
    finger('up', id, ...to, target);
  };
  const home = mover.context.clockLayout(780, 360, fallback, ones, true).rects;
  const inDate = [home.date[0] + 20, home.date[1] + 20];
  // As in a browser: EXIT and the gear 35 px tall, 14 px from the top, and the date, which stands on its own, as far
  // down as it was put.
  const moverEl = id => mover.context.document.getElementById(id);
  Object.defineProperty(moverEl('clock-buttons'), 'offsetTop', {get: () => 14});
  Object.defineProperty(moverEl('clock-buttons'), 'offsetHeight', {get: () => 35});
  Object.defineProperty(moverEl('clock-date'), 'offsetTop', {get: () => parseFloat(moverEl('clock-date').style.top) || 0});
  mv['clock-full'].onclick();
  const nextTop = mv['clock-next'].style.top;
  near(parseFloat(mv['clock-date'].style.left), 16, 'the date in its own place');
  near(parseFloat(mv['clock-date'].style.top), 59, 'the date in its own place, down');
  near(parseFloat(mv.speedo.style.left), 780 - 14 - 182, 'the dial in its own corner');
  near(parseFloat(mv.speedo.style.top), 14, 'the dial in its own corner, down');
  draw(1, inDate, [inDate[0] + 100, inDate[1] + 50]);             // without the gear's bar nothing moves
  assert.equal(keptPlaces(), null);
  mv['clock-edit'].onclick();
  draw(2, inDate, [inDate[0] + 3, inDate[1] + 2]);                // hardly moved: a tap, nothing moves
  assert.equal(keptPlaces(), null);
  const onButtons = {closest: selector => selector.includes('#clock-buttons') ? {} : null};
  draw(3, inDate, [inDate[0] + 100, inDate[1] + 50], onButtons);  // a finger that came down on EXIT or the gear
  assert.equal(keptPlaces(), null);
  // The date drawn 100 across and 50 down goes there, picked for sizing, and is kept.
  draw(4, inDate, [inDate[0] + 100, inDate[1] + 50]);
  assert.equal(mv['size-date'].className, 'on');
  near(parseFloat(mv['clock-date'].style.left), 116, 'the date moved across');
  near(parseFloat(mv['clock-date'].style.top), 109, 'the date moved down');
  near(keptPlaces().auto.date[0] * 780, 116, 'kept across');
  near(keptPlaces().auto.date[1] * 360, 109, 'kept down');
  assert.equal(mv['clock-next'].style.top, nextTop, 'the lines stay in their own places');
  // The dial, outside the clock's own box, moves the same way: its top right corner from (766, 14) to (666, 64).
  draw(5, [700, 100], [600, 150]);
  assert.equal(mv['size-dial'].className, 'on');
  near(parseFloat(mv.speedo.style.left), 666 - 182, 'the dial moved across');
  near(parseFloat(mv.speedo.style.top), 64, 'the dial moved down');
  // The time drawn to the top: the middle of its foot from (390, 348) to (390, 148). The bar keeps to the half of the
  // screen away from the part being sized, now the bottom.
  draw(6, [390, 300], [390, 100]);
  assert.equal(mv['size-time'].className, 'on');
  near(keptPlaces().auto.time[0] * 780, 390, 'the time kept across');
  near(keptPlaces().auto.time[1] * 360, 148, 'the time kept down');
  assert.equal(mv['clock-sizes'].className, 'low');
  // A part drawn past the screen's edge stops at it, and is kept where it stopped (the dial now at 484..666 across).
  draw(7, [600, 200], [800, 200]);
  near(keptPlaces().auto.dial[0] * 780, 780, 'the dial stopped at the right edge');
  // Two fingers size the part rather than move it.
  const timePlace = keptPlaces().auto.time;
  finger('down', 8, 300, 100); finger('down', 9, 400, 100);
  finger('move', 8, 250, 100); finger('move', 9, 450, 100);     // both fingers spread, as in a real pinch
  finger('up', 9, 450, 100); finger('up', 8, 250, 100);
  assert.deepEqual(keptPlaces().auto.time, timePlace);
  // "Reset" puts the way in use back: its sizes and its places.
  mv['size-reset'].onclick();
  assert.deepEqual(keptPlaces().auto, {});
  near(parseFloat(mv['clock-date'].style.left), 16, 'the date back in its place');
  near(parseFloat(mv.speedo.style.left), 780 - 14 - 182, 'the dial back in its corner');
  // Custom has places of its own.
  draw(10, inDate, [inDate[0] + 50, inDate[1]]);                  // Auto: the date 50 across
  mv['size-custom'].onclick();
  near(parseFloat(mv['clock-date'].style.left), 16, 'Custom: the date in its own place');
  draw(11, inDate, [inDate[0], inDate[1] + 60]);                  // Custom: the date 60 down
  assert.deepEqual(Object.keys(keptPlaces().custom), ['date']);
  near(keptPlaces().custom.date[1] * 360, 119, 'Custom kept down');
  near(keptPlaces().auto.date[0] * 780, 66, 'Auto kept across');
  // Kept for the next start.
  const moved = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), mover.store, null, {innerWidth: 780, innerHeight: 360});
  moved.elements['clock-full'].onclick();
  near(parseFloat(moved.elements['clock-date'].style.top), 119, 'kept for the next start');
  // Turned, as when the phone is held upright, the dial is placed on the page as the clock is turned: the clock's
  // left-to-right runs down the page, its top-to-bottom from the page's right edge leftwards. Its corner put at
  // (400, 200) of the clock's 735 x 360 would take it past the clock's bottom edge, so it stands 178..360 down the
  // clock and 218..400 along it: on the page, 0..182 across and 218..400 down.
  const turnedPlaces = JSON.stringify({auto: {dial: [400 / 735, 200 / 360]}, custom: {}});
  const upright = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-clock-places', turnedPlaces]], null, {innerWidth: 360, innerHeight: 735});
  upright.elements['clock-full'].onclick();
  near(parseFloat(upright.elements.speedo.style.left), 0, 'turned: the dial across the page');
  near(parseFloat(upright.elements.speedo.style.top), 218, 'turned: the dial down the page');
  // Leaving the clock gives the dial back to the page, at its everyday place.
  upright.elements['clock-full'].onclick();
  assert.deepEqual([upright.elements.speedo.style.left, upright.elements.speedo.style.top], ['', '']);
  // In its own place and turned, the dial is where it always was: the page's bottom right corner.
  const uprightHome = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, {innerWidth: 360, innerHeight: 735});
  uprightHome.elements['clock-full'].onclick();
  near(parseFloat(uprightHome.elements.speedo.style.left), 360 - 14 - 182, 'turned: the dial in its own corner, across');
  near(parseFloat(uprightHome.elements.speedo.style.top), 735 - 14 - 182, 'turned: the dial in its own corner, down');

  // No entries yet: the line says so, and open it says so too.
  const empty = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  assert.equal(lineText(empty.elements['clock-log'].children[0]), '▸ No station logged yet.');
  empty.elements['clock-full'].onclick();
  empty.elements['clock-log'].onclick();
  assert.deepEqual(empty.elements['clock-log'].children.slice(1).map(item => [item.className, lineText(item)]), [['item', 'No station logged yet.']]);

  chosen.elements['route-none'].onclick();
  assert.match(chosen.elements['route-choice'].textContent, /^0 \/ 5 station/);
  chosen.elements['route-all'].onclick();
  assert.match(chosen.elements['route-choice'].textContent, /^5 \/ 5 station/);

  // Every station of both lists is offered, each at its own position: the catalog's entry with its code and
  // OpenStreetMap's entry by name, without its internal id.
  const labels = text => {
    bundled.elements.origin.dataset = {};
    bundled.elements.origin.value = text;
    bundled.elements.origin.oninput();
    return bundled.elements['origin-options'].children.map(option => option.textContent);
  };
  assert.deepEqual(labels('Baruna').filter(label => /^baruna( \(|$)/i.test(label)).sort(), ['BARUNA (BUE)', 'Baruna']);
  assert.ok(labels('Deen Dayal Upadhyaya').includes('Deen Dayal Upadhyaya Junction'));
  // An OpenStreetMap station shows the code OSM has for it and is found by it, unless the catalog already has a
  // station of that code or one renamed to it: then only the catalog's entry carries it, so that a typed code
  // names one station and a route does not get the same junction twice.
  assert.equal(labels('EKNR')[0], 'Kevadiya (EKNR)');
  assert.equal(labels('NKMG')[0], 'New Karimganj Junction (NKMG)');
  assert.deepEqual(labels('PRYJ').filter(label => /PRYJ/.test(label)), ['ALLAHABAD JN (ALD) — now Prayagraj Jn (PRYJ)']);
  assert.deepEqual(labels('DDU').filter(label => /\(DDU\)/.test(label)), ['MUGHAL SARAI JN (MGS) — now Deen Dayal Upadhyaya Jn (DDU)']);
  assert.deepEqual(labels('Baruna').filter(label => /\(BUE\)/.test(label)), ['BARUNA (BUE)']);
  assert.ok(labels('Deen Dayal Upadhyaya').includes('MUGHAL SARAI JN (MGS) — now Deen Dayal Upadhyaya Jn (DDU)'));
  assert.ok(labels('Baruna').every(label => !/OSM:/.test(label)));

  // No route chosen: the next station is the nearest one ahead in the direction of travel (Buxar towards DDU).
  const free = setup(async url => ({ok: true, json: async () => read(url)}));
  await flush();
  free.elements.start.onclick();
  const at = (lat, lon, t) => ({coords: {latitude: lat, longitude: lon, accuracy: 4, speed: 30}, timestamp: t});
  free.watches[0].success(at(25.5600, 83.9600, 100000));
  assert.match(free.elements.next.textContent, /shown once the train moves/);
  assert.equal(lineText(free.elements['clock-next']), 'Next: shown once the train moves.');
  free.watches[0].success(at(25.5560, 83.9300, 200000));
  assert.match(free.elements.next.textContent, /Next station \(estimated from direction\): .+\), \d+\.\d\d km/);
  assert.doesNotMatch(free.elements.next.textContent, /BUXAR/);
  // ---- Stations the user adds, with their location, and routes made by hand: for a station the lists do not have
  // and a route Find route cannot make. Both stay on the phone. A station added is found, routed and logged like any
  // other, with the source "Added by you".
  {
    const myFetch = async url => url === 'osm-station-routes.json'
      ? {ok: true, json: async () => ({schema_version: 1, stations_unreviewed: true, edges: [['A', 'B', 11120]]})}
      : stationFetcher([['A', 'Alpha', 28, 77], ['B', 'Bravo', 28.1, 77], ['MGS', 'Mughal Sarai Jn', 25.27, 83.12]])(url);
    const mine = setup(myFetch);
    await flush();
    const el = id => mine.context.document.getElementById(id);   // also a box the app has not touched yet
    const said = () => el('mine-status').textContent, handSaid = () => el('hand-status').textContent;
    const kept = () => JSON.parse(mine.store.get('safar-my-stations') || '[]');
    const myRoutes = () => JSON.parse(mine.store.get('safar-my-routes') || '[]');
    const fill = (name, code, place) => { el('mine-name').value = name; el('mine-code').value = code; el('mine-place').value = place; };
    const boxes = () => ['mine-name', 'mine-code', 'mine-place'].map(id => el(id).value);
    const pick = (input, text) => {
      el(input).value = text;
      el(input).oninput();
      el(input + '-options').children[0].onclick();
    };
    const findRoute = async (from, to) => { pick('origin', from); pick('destination', to); await el('find-route').onclick(); };
    const routeRows = () => el('route-list').children.map(rowName);
    const handRows = () => el('hand-list').children.map(li => li.children[0].textContent);
    const handButton = (row, n) => el('hand-list').children[row].children[n];   // 1 ↑, 2 ↓, 3 ✕
    const addHand = text => { pick('hand-station', text); el('hand-add').onclick(); };
    const mineRow = i => el('mine-list').children[i];                             // 1 Edit, 2 Delete
    const myRouteRows = () => el('my-routes').children.map(li => li.children[0].textContent);
    const myRouteRow = i => el('my-routes').children[i];                          // 1 Use, 2 Edit, 3 Delete

    await findRoute('alpha', 'bravo');
    assert.deepEqual(routeRows(), ['Alpha (A)', 'Bravo (B)']);
    assert.equal(el('mine-title').hidden, true);

    // What is not saved, and why.
    fill('', '', '28.04, 77.0');
    el('mine-save').onclick();
    assert.equal(said(), 'Type the station name.');
    fill('Middle Halt', 'M-1', '28.04, 77.0');
    el('mine-save').onclick();
    assert.equal(said(), 'A station code has only letters and digits, at most 6 (like MDH); or leave it empty.');
    fill('Middle Halt', 'b', '28.04, 77.0');
    el('mine-save').onclick();
    assert.equal(said(), 'The code B is already used by Bravo (B). Use another code, or leave it empty.');
    fill('Middle Halt', 'ddu', '28.04, 77.0');   // the code MGS was renamed to
    el('mine-save').onclick();
    assert.equal(said(), 'The code DDU is already used by Mughal Sarai Jn (MGS). Use another code, or leave it empty.');
    for (const place of ['', 'near the river', '28.04', '95.5, 77.1', '28.04, 190.5', '0.000000, 0.000000']) {
      fill('Middle Halt', '', place);
      el('mine-save').onclick();
      assert.equal(said(), 'Location not understood. Paste it as two numbers, latitude first (like 25.5489, 84.6626), ' +
        'or a map link with the place in it, or tap Use my location.', place);
    }
    fill('Middle Halt', '', 'https://maps.app.goo.gl/AbCdEf123');
    el('mine-save').onclick();
    assert.equal(said(), 'This link has no location in it. In Google Maps, touch and hold the place, copy the two numbers ' +
      'shown (like 25.5489, 84.6626) and paste them here.');
    assert.equal(mine.store.has('safar-my-stations'), false);

    // Saved: the name tidied, the code in capitals, and the nearest station named so a mistyped place shows up.
    fill('  Middle   Halt ', 'mdh', '28.04, 77.0');
    el('mine-save').onclick();
    const middle = kept()[0];
    assert.match(middle.id, /^MY:\w+$/);
    assert.deepEqual(kept(), [{id: middle.id, name: 'Middle Halt', code: 'MDH', lat: 28.04, lon: 77}]);
    assert.equal(said(), 'Saved: Middle Halt (MDH) at 28.04000, 77.00000, 4.4 km from Alpha (A). Search finds it like any other station.');
    assert.deepEqual(boxes(), ['', '', '']);
    assert.equal(mineRow(0).children[0].textContent, 'Middle Halt (MDH) · 28.04000, 77.00000');
    assert.equal(el('mine-title').hidden, false);
    // Find route takes it in where it lies on the line between two stations of the route.
    await findRoute('alpha', 'bravo');
    assert.deepEqual(routeRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)']);

    // The location as typed or pasted: numbers, degrees, or a map link (its pin before the middle of the map).
    const place = text => { const p = mine.context.readPlace(text); return p && [+p.lat.toFixed(6), +p.lon.toFixed(6)]; };
    for (const [text, want] of [
      ['25.5489, 84.6626', [25.5489, 84.6626]],
      ['25.5489 84.6626', [25.5489, 84.6626]],
      ['geo:25.5489,84.6626', [25.5489, 84.6626]],
      ['https://maps.google.com/?q=25.5489%2C84.6626', [25.5489, 84.6626]],
      ['https://www.google.com/maps/search/25.5489,+84.6626?entry=tts', [25.5489, 84.6626]],
      ['https://www.google.com/maps/place/X/@25.6,85.1,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d25.6026!4d85.1376', [25.6026, 85.1376]],
      [`25°32'56.0"N 84°37'45.4"E`, [25.548889, 84.629278]],
      ['25°32′56″N 84°37′45″E', [25.548889, 84.629167]],
      ['25°32’56”N 84°37’45”E', [25.548889, 84.629167]],
      [`25°32'56''N 84°37'45''E`, [25.548889, 84.629167]],
      [`https://www.google.com/maps/place/25%C2%B032'56.0%22N+84%C2%B037'45.4%22E`, [25.548889, 84.629278]],
      ['25.549°N, 84.629°E', [25.549, 84.629]],
      ['33°52′S 151°12′E', [-33.866667, 151.2]],
      ['84°37′45″E 25°32′56″N', [25.548889, 84.629167]],
      ['-33.8688, 151.2093', [-33.8688, 151.2093]],
      ['28.05, 77', [28.05, 77]],
      ['125.5, 84.6', null],
      ['Platform 2, 3 km away', null],
      ['Platform No.1 is 25 m away', null]
    ]) assert.deepEqual(place(text), want, text);

    fill('Quiet Halt', '', 'https://www.google.com/maps/place/Quiet/@28.2,77.3,15z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d28.15!4d77.0');
    el('mine-save').onclick();
    assert.deepEqual(kept().map(s => [s.name, s.code, s.lat, s.lon]), [['Middle Halt', 'MDH', 28.04, 77], ['Quiet Halt', undefined, 28.15, 77]]);
    assert.equal(said(), 'Saved: Quiet Halt at 28.15000, 77.00000, 5.6 km from Bravo (B). Search finds it like any other station.');
    // Search offers them, marked; one with no code shows none.
    el('origin').value = 'halt';
    el('origin').oninput();
    assert.deepEqual(el('origin-options').children.map(o => o.textContent), ['Quiet Halt — added by you', 'Middle Halt (MDH) — added by you']);
    // One off every link joins the network at its nearest stations, as a station of the lists does.
    await findRoute('alpha', 'quiet');
    assert.deepEqual(routeRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)', 'Quiet Halt']);

    // Use my location: the phone's position into the box, to check before saving.
    el('mine-here').onclick();
    assert.equal(mine.currents.length, 1);
    assert.equal(mine.currents[0].options.enableHighAccuracy, true);
    assert.equal(said(), 'Finding your location...');
    mine.currents[0].success({coords: {latitude: 28.123456789, longitude: 77.0000004, accuracy: 7.6}, timestamp: 1});
    assert.equal(el('mine-place').value, '28.123457, 77.000000');
    assert.equal(said(), 'Your location (±8 m) is in the Location box. Type the name, then tap Save station.');
    el('mine-here').onclick();
    mine.currents[1].success({coords: {latitude: 28.2, longitude: 77.1, accuracy: 240}, timestamp: 2});
    assert.equal(el('mine-place').value, '28.200000, 77.100000');
    assert.equal(said(), 'Your location (±240 m) is in the Location box, but it may be off by that much. Wait under the open ' +
      'sky and tap Use my location again, or paste the location.');
    el('mine-here').onclick();
    mine.currents[2].error({code: 3});
    assert.equal(said(), 'Your location was not found. Turn on the GPS and allow location for the app, or paste the location.');
    const geolocation = mine.context.navigator.geolocation;
    mine.context.navigator.geolocation = undefined;
    el('mine-here').onclick();
    assert.equal(said(), 'This phone gives no location here. Paste the location instead.');
    mine.context.navigator.geolocation = geolocation;

    // A route by hand: each station goes in its place along the route; ↑ ↓ ✕ change it.
    el('hand-use').onclick();
    assert.equal(handSaid(), 'Add at least two stations, in the order the train goes.');
    el('hand-station').value = 'nowhere';
    el('hand-add').onclick();
    assert.equal(handSaid(), 'Type a station and tap it in the list below.');
    addHand('alpha');
    el('hand-use').onclick();
    assert.equal(handSaid(), 'Add at least two stations, in the order the train goes.');
    addHand('bravo');
    addHand('mdh');
    assert.deepEqual(handRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)']);
    assert.equal(handSaid(), 'Middle Halt (MDH) added in its place along the route. ↑ ↓ change the order.');
    assert.equal(el('hand-station').value, '');
    addHand('alpha');
    assert.equal(handSaid(), 'Alpha (A) is already on this route.');
    assert.deepEqual([handButton(0, 1).disabled, handButton(0, 2).disabled, handButton(2, 1).disabled, handButton(2, 2).disabled],
      [true, false, false, true]);
    handButton(0, 2).onclick();
    assert.deepEqual(handRows(), ['Middle Halt (MDH)', 'Alpha (A)', 'Bravo (B)']);
    handButton(1, 1).onclick();
    assert.deepEqual(handRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)']);
    addHand('mgs');      // beyond the first station: before it
    assert.deepEqual(handRows(), ['Mughal Sarai Jn (MGS)', 'Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)']);
    handButton(0, 3).onclick();
    fill('Third Halt', '', '28.3, 77');
    el('mine-save').onclick();
    addHand('third');
    addHand('quiet');
    assert.deepEqual(handRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)', 'Quiet Halt', 'Third Halt']);
    // Use this route: it is the route now, as one found would be, and is kept in My routes. The boxes above show
    // its ends, with no via station.
    el('add-via').onclick();
    el('via-1').value = 'Bravo (B)';
    el('hand-name').value = ' Long ';
    el('hand-use').onclick();
    assert.deepEqual([el('via-1').value, el('via-row-1').hidden], ['', true]);
    assert.equal(el('main-screen').hidden, false);
    assert.deepEqual(routeRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)', 'Quiet Halt', 'Third Halt']);
    assert.equal(el('route-note').textContent, 'Route ready (made by hand): 5 stations, about 33 km. Kept in My routes as "Long". ' +
      'In the list above, untick any station you do not want logged.');
    const ids = JSON.parse(mine.store.get('safar-my-stations')).map(s => s.id);
    assert.deepEqual(JSON.parse(mine.store.get('safar-route')).route, ['A', ids[0], 'B', ids[1], ids[2]]);
    assert.deepEqual([el('origin').value, el('destination').value], ['Alpha (A)', 'Third Halt']);
    assert.deepEqual(myRoutes(), [{name: 'Long', ids: ['A', ids[0], 'B', ids[1], ids[2]]}]);
    // No name: it is kept by its ends. The same name again (in any case) replaces the route kept under it.
    handButton(4, 3).onclick();
    handButton(3, 3).onclick();
    el('hand-name').value = '';
    el('hand-use').onclick();
    assert.deepEqual(myRouteRows(), ['Long · 5 stations', 'Alpha to Bravo · 3 stations']);
    handButton(1, 3).onclick();
    el('hand-name').value = 'alpha TO bravo';
    el('hand-use').onclick();
    assert.deepEqual(myRoutes()[1], {name: 'alpha TO bravo', ids: ['A', 'B']});
    assert.deepEqual(myRouteRows(), ['Long · 5 stations', 'alpha TO bravo · 2 stations']);
    assert.equal(el('my-routes-title').hidden, false);
    // My routes: Delete (after asking), Edit (back into the list above) and Use.
    const asked = [];
    mine.context.confirm = text => { asked.push(text); return false; };
    myRouteRow(1).children[3].onclick();
    assert.deepEqual(myRouteRows(), ['Long · 5 stations', 'alpha TO bravo · 2 stations']);
    mine.context.confirm = text => { asked.push(text); return true; };
    myRouteRow(1).children[3].onclick();
    assert.deepEqual(asked, ['Delete the route "alpha TO bravo"?', 'Delete the route "alpha TO bravo"?']);
    assert.deepEqual(myRouteRows(), ['Long · 5 stations']);
    myRouteRow(0).children[2].onclick();
    assert.deepEqual(handRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)', 'Quiet Halt', 'Third Halt']);
    assert.equal(el('hand-name').value, 'Long');
    assert.equal(handSaid(), 'Editing "Long": change it, then tap Use this route.');
    handButton(4, 3).onclick();
    handButton(3, 3).onclick();
    el('hand-name').value = 'Daily';
    el('hand-use').onclick();
    assert.deepEqual(myRouteRows(), ['Long · 5 stations', 'Daily · 3 stations']);
    myRouteRow(0).children[1].onclick();
    assert.deepEqual(routeRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)', 'Quiet Halt', 'Third Halt']);
    assert.equal(el('route-note').textContent, 'Route ready (My routes: "Long"): 5 stations, about 33 km. ' +
      'In the list above, untick any station you do not want logged.');
    myRouteRow(1).children[1].onclick();
    assert.deepEqual(routeRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)']);

    // Edit: the boxes take the station; Save changes keeps its id, so routes keep it, and the route in use follows.
    mineRow(0).children[1].onclick();
    assert.deepEqual(boxes(), ['Middle Halt', 'MDH', '28.040000, 77.000000']);
    assert.equal(el('mine-save').textContent, 'Save changes');
    assert.equal(el('mine-cancel').hidden, false);
    assert.equal(said(), 'Editing Middle Halt (MDH): change the boxes, then tap Save changes.');
    el('mine-place').value = '28.05, 77';
    el('mine-save').onclick();
    assert.deepEqual(kept().map(s => [s.id, s.name, s.lat]), [[ids[0], 'Middle Halt', 28.05], [ids[1], 'Quiet Halt', 28.15], [ids[2], 'Third Halt', 28.3]]);
    assert.match(said(), /^Saved: Middle Halt \(MDH\) at 28\.05000, 77\.00000, 5\.6 km from (Alpha \(A\)|Bravo \(B\))\./);
    assert.equal(el('mine-save').textContent, 'Save station');
    assert.equal(el('mine-cancel').hidden, true);
    // Cancel leaves the station as it was, and the next Save adds a new one.
    mineRow(1).children[1].onclick();
    el('mine-cancel').onclick();
    assert.deepEqual(boxes(), ['', '', '']);
    assert.equal(el('mine-save').textContent, 'Save station');
    assert.equal(el('mine-cancel').hidden, true);
    assert.equal(said(), '');
    fill('Fourth Halt', '', '28.045, 77');
    el('mine-save').onclick();
    assert.deepEqual(kept().map(s => [s.name, s.lat]), [['Middle Halt', 28.05], ['Quiet Halt', 28.15], ['Third Halt', 28.3], ['Fourth Halt', 28.045]]);
    // The route by hand has the station at its new place too: one added between goes before it now.
    addHand('fourth');
    assert.deepEqual(handRows(), ['Alpha (A)', 'Fourth Halt', 'Middle Halt (MDH)', 'Bravo (B)']);
    handButton(1, 3).onclick();

    // Tracking on the route: the station added is logged at its new place, with its source. While tracking, the
    // route and the stations stay as they are.
    el('start').onclick();
    const watch = mine.watches[0];
    watch.success(fix(28, 100000));
    watch.success(fix(28.025, 160000));
    watch.success(fix(28.05, 220000));
    const during = [...mine.store];
    el('hand-use').onclick();
    assert.equal(handSaid(), 'Press Stop before changing the route; a visit in progress would not be saved.');
    el('hand-status').textContent = '';
    myRouteRow(0).children[1].onclick();
    assert.equal(handSaid(), 'Press Stop before changing the route; a visit in progress would not be saved.');
    mineRow(1).children[1].onclick();
    el('mine-save').onclick();
    assert.equal(said(), 'Press Stop before changing a station.');
    el('mine-cancel').onclick();
    mineRow(3).children[2].onclick();
    assert.equal(said(), 'Press Stop before deleting a station.');
    watch.success(fix(28.075, 280000));
    watch.success(fix(28.1, 340000));
    watch.success(fix(28.125, 400000));
    el('stop').onclick();
    const passed = JSON.parse(mine.store.get('trainlog')).find(e => e.id === ids[0]);
    assert.deepEqual([passed.name, passed.code, passed.source, passed.type, passed.near], ['Middle Halt', 'MDH', 'Added by you', 'pass', 0]);
    assert.deepEqual(kept().map(s => s.name), ['Middle Halt', 'Quiet Halt', 'Third Halt', 'Fourth Halt']);
    // A journey on it goes on after the app is opened again.
    const resumed = setup(myFetch, during);
    assert.match(resumed.elements.status.textContent, /^The last tracking session was resumed/);
    assert.deepEqual(resumed.elements['route-list'].children.map(rowName), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)']);
    await flush();

    // Delete: not a station of the route in use; one of a route kept asks first, and leaves the list above too.
    mineRow(0).children[2].onclick();
    assert.equal(said(), 'Middle Halt (MDH) is on the route in use. Remove that route first, or choose another one.');
    addHand('third');
    asked.length = 0;
    mine.context.confirm = text => { asked.push(text); return false; };
    mineRow(2).children[2].onclick();
    assert.equal(kept().length, 4);
    mine.context.confirm = text => { asked.push(text); return true; };
    mineRow(2).children[1].onclick();      // a station being edited, deleted: the boxes are emptied
    mineRow(2).children[2].onclick();
    assert.deepEqual(boxes(), ['', '', '']);
    assert.equal(el('mine-save').textContent, 'Save station');
    mineRow(2).children[2].onclick();
    assert.deepEqual(asked, ['Delete Third Halt? It is on 1 of your routes.', 'Delete Third Halt? It is on 1 of your routes.', 'Delete Fourth Halt?']);
    assert.deepEqual(kept().map(s => s.name), ['Middle Halt', 'Quiet Halt']);
    assert.equal(said(), 'Fourth Halt deleted.');
    assert.deepEqual(handRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)']);
    el('origin').value = 'third';
    el('origin').oninput();
    assert.equal(el('origin-options').children.length, 0);
    // A route kept with it: Use says so; Edit takes in the rest.
    myRouteRow(0).children[1].onclick();
    assert.equal(handSaid(), '"Long" cannot be used now: a station on it is not in the station list. Tap Edit to fix it.');
    assert.deepEqual(routeRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)']);
    myRouteRow(0).children[2].onclick();
    assert.deepEqual(handRows(), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)', 'Quiet Halt']);
    assert.equal(handSaid(), 'Editing "Long": stations not in the station list were left out.');
    // When the phone has no room left, nothing is lost and the user is told.
    const setItem = mine.context.localStorage.setItem;
    mine.context.localStorage.setItem = (k, v) => { if (k.startsWith('safar-my-')) throw new Error('QuotaExceededError'); setItem(k, v); };
    fill('Fifth Halt', '', '28.5, 77');
    el('mine-save').onclick();
    assert.equal(said(), 'Not saved: the phone has no room for it.');
    assert.deepEqual(kept().map(s => s.name), ['Middle Halt', 'Quiet Halt']);
    assert.equal(el('mine-list').children.length, 2);
    assert.deepEqual(boxes(), ['Fifth Halt', '', '28.5, 77']);
    el('hand-name').value = 'Full';
    el('hand-use').onclick();
    assert.equal(el('route-note').textContent, 'Route ready (made by hand): 4 stations, about 17 km. It could not be kept in My routes: ' +
      'the phone has no room for it. In the list above, untick any station you do not want logged.');
    assert.deepEqual(myRouteRows(), ['Long · 5 stations', 'Daily · 3 stations']);
    mine.context.localStorage.setItem = setItem;

    // All of it is there when the app is opened again.
    const again = setup(myFetch, [...mine.store]);
    await flush();
    assert.deepEqual(again.elements['mine-list'].children.map(li => li.children[0].textContent),
      ['Middle Halt (MDH) · 28.05000, 77.00000', 'Quiet Halt · 28.15000, 77.00000']);
    assert.deepEqual(again.elements['my-routes'].children.map(li => li.children[0].textContent), ['Long · 5 stations', 'Daily · 3 stations']);
    assert.deepEqual(again.elements['route-list'].children.map(rowName), ['Alpha (A)', 'Middle Halt (MDH)', 'Bravo (B)', 'Quiet Halt']);

    // What is kept but not right is left out.
    const junk = setup(myFetch, [
      ['safar-my-stations', JSON.stringify([{id: 'MY:ok', name: 'Fine Halt', code: 'FNH', lat: 28.2, lon: 77},
        {id: 'OSM:1', name: 'Wrong id', lat: 28.2, lon: 77}, {id: 'MY:n', name: '  ', lat: 28.2, lon: 77},
        {id: 'MY:p', name: 'No place', lat: 'x', lon: 77}, {id: 'MY:f', name: 'Off the map', lat: 128.2, lon: 77}, 'junk', null])],
      ['safar-my-routes', JSON.stringify([{name: 'Fine', ids: ['A', 'MY:ok']}, {name: 'One', ids: ['A']}, {ids: ['A', 'B']},
        {name: 'Text', ids: 'AB'}, {name: 'Numbers', ids: [1, 2]}, null])]]);
    await flush();
    assert.deepEqual(junk.elements['mine-list'].children.map(li => li.children[0].textContent), ['Fine Halt (FNH) · 28.20000, 77.00000']);
    assert.deepEqual(junk.elements['my-routes'].children.map(li => li.children[0].textContent), ['Fine · 2 stations']);
    const broken = setup(myFetch, [['safar-my-stations', '{not json'], ['safar-my-routes', '{"name": "Not a list"}']]);
    await flush();
    assert.equal(broken.elements['mine-list'].children.length, 0);
    assert.equal(broken.elements['my-routes'].children.length, 0);
  }

  // ---- Station locations: a station's location changed on the phone is kept by its id and put on the station lists
  // before they are combined, so all of the app uses it; a reload and a new station list keep it. (0.001 degree of
  // latitude is 111 m.)
  {
    const placesFetch = stationFetcher([['TST', 'Test Station', 28, 77], ['FAR', 'Far Station', 28.5, 77]],
      [['OSM:1', 'Test Station', 28.02, 77, 'TST']]);
    const station = (app, id) => app.context.searchStations(id === 'OSM:1' ? 'TEST STATION' : id).find(s => s.id === id);
    const kept = app => JSON.parse(app.store.get('safar-station-places') || '{}');
    // Without a change OpenStreetMap's Test Station is 2.2 km from the catalog's: two places, each watched.
    const plain = setup(placesFetch);
    await flush();
    assert.equal(station(plain, 'OSM:1').sameAs, undefined);
    // Moved to 122 m from it, the catalog's Test Station has the OSM one as the same station. Saved places that are not
    // places are left out.
    const moved = setup(placesFetch, [['safar-station-places', JSON.stringify({TST: {lat: 28.0189, lon: 77}, BAD: 'x', FAR: {lat: 200, lon: 1}})]]);
    await flush();
    assert.deepEqual([station(moved, 'TST').lat, station(moved, 'TST').lon], [28.0189, 77]);
    assert.equal(station(moved, 'OSM:1').sameAs, 'TST');
    assert.equal(station(moved, 'FAR').lat, 28.5);
    assert.deepEqual(moved.context.listPlace(station(moved, 'TST')), {lat: 28, lon: 77});
    assert.equal(moved.context.loggedStation(station(moved, 'OSM:1')).id, 'TST');
    // A station the user has put somewhere takes its OpenStreetMap twin (the same code) as the same station however far
    // the twin is: the user has said where the station is.
    const far = setup(placesFetch, [['safar-station-places', JSON.stringify({TST: {lat: 28.05, lon: 77}})]]);
    await flush();
    assert.equal(station(far, 'OSM:1').sameAs, 'TST');
    // A change to an OpenStreetMap station goes to the catalog station of its code, also when the two are not taken
    // as one (2.2 km apart, unchanged).
    assert.equal(plain.context.loggedStation(station(plain, 'OSM:1')).id, 'TST');
    // A change during the session: kept, and the route in use goes by it at once.
    moved.context.useRoute([station(moved, 'TST'), station(moved, 'FAR')], 'Test route');
    assert.equal(moved.context.setPlace(station(moved, 'FAR'), {lat: 28.6, lon: 77}), true);
    assert.deepEqual(kept(moved).FAR, {lat: 28.6, lon: 77});
    assert.equal(station(moved, 'FAR').lat, 28.6);
    moved.elements.start.onclick();
    moved.watches[0].success(fix(28.58, 100000));
    assert.match(moved.elements.next.textContent, /^Likely next station: Far Station \(FAR\), 2\.22 km/);
    moved.elements.stop.onclick();
    // A reload, and the saved station list alone (no internet), keep it.
    const again = setup(placesFetch, [...moved.store]);
    await flush();
    assert.equal(station(again, 'FAR').lat, 28.6);
    const offline = setup(async () => { throw new Error('offline'); }, [...moved.store]);
    await flush();
    assert.equal(station(offline, 'FAR').lat, 28.6);
    // Back to the list's location: the change is gone.
    assert.equal(moved.context.setPlace(station(moved, 'FAR'), null), true);
    assert.equal(station(moved, 'FAR').lat, 28.5);
    assert.equal('FAR' in kept(moved), false);
    // A full storage saves nothing and changes nothing.
    const setItem = moved.context.localStorage.setItem;
    moved.context.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    assert.equal(moved.context.setPlace(station(moved, 'FAR'), {lat: 28.7, lon: 77}), false);
    moved.context.localStorage.setItem = setItem;
    assert.equal(station(moved, 'FAR').lat, 28.5);
    assert.equal('FAR' in kept(moved), false);
    // A station of the user's own changes its own record; it has no list location.
    const own = setup(placesFetch, [['safar-my-stations', JSON.stringify([{id: 'MY:a', name: 'Own Halt', lat: 28.3, lon: 77}])]]);
    await flush();
    const ownHalt = own.context.searchStations('OWN HALT')[0];
    assert.equal(own.context.listPlace(ownHalt), null);
    assert.equal(own.context.setPlace(ownHalt, {lat: 28.31, lon: 77.01}), true);
    assert.deepEqual(JSON.parse(own.store.get('safar-my-stations'))[0], {id: 'MY:a', name: 'Own Halt', lat: 28.31, lon: 77.01});
    assert.equal(own.context.searchStations('OWN HALT')[0].lat, 28.31);
    assert.equal(own.store.has('safar-station-places'), false);
  }

  // ---- The Station locations page (☰): find any station, see where the list has it and where you put it, change it
  // by pasted coordinates, a Google Maps link or the phone's location, or put back the list's location.
  {
    const app = setup(stationFetcher([['TST', 'Test Station', 28, 77]], [['OSM:9', 'Osm Halt', 28.2, 77.1], ['OSM:7', 'Test Station', 28.03, 77, 'TST']]),
      [['safar-my-stations', JSON.stringify([{id: 'MY:a', name: 'Own Halt', lat: 28.3, lon: 77}])]]);
    await flush();
    const el = id => app.context.document.getElementById(id);
    const said = () => el('places-status').textContent;
    const kept = () => JSON.parse(app.store.get('safar-station-places') || '{}');
    const rows = () => el('places-list').children.map(li => li.children[0].textContent);
    const choose = text => { el('places-station').value = text; el('places-station').oninput(); el('places-station-options').children[0].onclick(); };
    el('menu-places').onclick();
    assert.equal(el('page-places').hidden, false);
    el('places-place').value = '28.0201, 77.0003';
    el('places-save').onclick();
    assert.equal(said(), 'Choose a station from the list first.');
    choose('TST');
    assert.equal(el('places-station').value, 'Test Station (TST)');
    assert.equal(el('places-chosen').textContent, "Test Station (TST) — from DataMeet. The list's location: 28.00000, 77.00000.");
    assert.equal(el('places-back').hidden, true);
    el('places-place').value = 'platform 2';
    el('places-save').onclick();
    assert.equal(said(), 'The location is not clear: paste two numbers (25.5489, 84.6626) or a Google Maps link.');
    assert.equal(app.store.has('safar-station-places'), false);
    el('places-place').value = '28.0201, 77.0003';
    el('places-save').onclick();
    assert.equal(said(), 'Test Station (TST) is now at 28.02010, 77.00030.');
    assert.deepEqual(kept(), {TST: {lat: 28.0201, lon: 77.0003}});
    assert.equal(el('places-place').value, '');
    assert.equal(el('places-chosen').textContent,
      "Test Station (TST) — from DataMeet. The list's location: 28.00000, 77.00000. Set by you: 28.02010, 77.00030.");
    assert.equal(el('places-back').hidden, false);
    assert.equal(el('places-title').hidden, false);
    assert.deepEqual(rows(), ['Test Station (TST) · 28.02010, 77.00030']);
    // A Google Maps link: the place's pin, not the middle of the map.
    el('places-place').value = 'https://www.google.com/maps/place/Test/@28.1,77.1,15z/data=!3d28.03!4d77.01';
    el('places-save').onclick();
    assert.deepEqual(kept(), {TST: {lat: 28.03, lon: 77.01}});
    // The phone's location into the box.
    el('places-here').onclick();
    app.currents.at(-1).success({coords: {latitude: 28.04, longitude: 77, accuracy: 12}, timestamp: 1});
    assert.equal(el('places-place').value, '28.040000, 77.000000');
    assert.equal(said(), 'Your location (±12 m) is in the Location box. Tap Save location.');
    // An OpenStreetMap station, saved at that location.
    choose('OSM HALT');
    assert.equal(el('places-chosen').textContent, "Osm Halt — from OpenStreetMap. The list's location: 28.20000, 77.10000.");
    el('places-save').onclick();
    assert.deepEqual(kept()['OSM:9'], {lat: 28.04, lon: 77});
    assert.deepEqual(rows().sort(), ['Osm Halt · 28.04000, 77.00000', 'Test Station (TST) · 28.03000, 77.01000']);
    // Back to the list's location: from the list of changed stations, and by the station chosen.
    el('places-list').children.find(li => li.children[0].textContent.startsWith('Test Station')).children[1].onclick();
    assert.equal(said(), "Test Station (TST) is back at the list's location.");
    assert.deepEqual(Object.keys(kept()), ['OSM:9']);
    el('places-back').onclick();
    assert.equal(said(), "Osm Halt is back at the list's location.");
    assert.deepEqual(kept(), {});
    assert.equal(el('places-title').hidden, true);
    assert.equal(el('places-back').hidden, true);
    // A station of the user's own: its own record changes, and there is no list location to go back to.
    choose('OWN HALT');
    assert.equal(el('places-chosen').textContent, 'Own Halt — added by you: 28.30000, 77.00000.');
    el('places-place').value = '28.31, 77.01';
    el('places-save').onclick();
    assert.equal(said(), 'Own Halt is now at 28.31000, 77.01000.');
    assert.deepEqual(JSON.parse(app.store.get('safar-my-stations'))[0], {id: 'MY:a', name: 'Own Halt', lat: 28.31, lon: 77.01});
    assert.equal(el('places-back').hidden, true);
    assert.deepEqual(rows(), []);
    // A full storage: nothing saved.
    choose('TST');
    el('places-place').value = '28.05, 77';
    const setItem = app.context.localStorage.setItem;
    app.context.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
    el('places-save').onclick();
    app.context.localStorage.setItem = setItem;
    assert.equal(said(), 'Not saved: the phone has no room for it.');
    assert.deepEqual(kept(), {});
    // OpenStreetMap's Test Station (its twin, 3.3 km off) chosen: the change goes to the catalog's, the one logged.
    el('places-station').value = 'TEST STATION';
    el('places-station').oninput();
    el('places-station-options').children.find(option => option.textContent === 'Test Station').onclick();
    assert.equal(el('places-chosen').textContent, "Test Station (TST) — from DataMeet. The list's location: 28.00000, 77.00000.");
    // Typing in the station box again lets go of the station chosen before.
    el('places-station').value = 'TS';
    el('places-station').oninput();
    assert.equal(el('places-chosen').textContent, '');
  }

  // ---- One tap while the train stands: when the "Stopped now" line names a station (here a stop 0.36 km past it, on
  // the way), "<station> is here" puts that station where the phone is, and the halt is then logged at it. Undo puts
  // it back; a fix that is not good enough or not recent moves nothing. (Fix times from now: a fix's age counts.)
  {
    const T = Date.now() - 165000, at = t => T + t;
    // Passed at 60 km/h, then standing 0.36 km on; the last fix 5 seconds ago (with "base" 165 s ago).
    const stepsFrom = base => [[27.99, base + 100000, 16.7], [27.995, base + 103000, 16.7], [28, base + 106000, 16.7],
      [28.002, base + 110000, 8], [28.0032, base + 120000, 0.3], [28.0032, base + 160000, 0]];
    const standing = async (osmRows = [], base = T, rows = [['TST', 'Test Station', 28, 77]]) => {
      const steps = stepsFrom(base);
      const app = setup(stationFetcher(rows, osmRows));
      app.elements.start.onclick();
      app.watches[0].success(fix(...steps[0]));
      await flush();
      glide(app, steps.slice(1));
      return {app, el: id => app.context.document.getElementById(id), kept: () => JSON.parse(app.store.get('safar-station-places') || '{}')};
    };
    const {app: here, el, kept} = await standing();
    assert.match(here.elements['live-stop'].textContent, /^Stopped now: On the way \(0\.36 km from Test Station\)/);
    assert.equal(el('here-row').hidden, false);
    assert.equal(el('here-button').textContent, 'Test Station is here');
    el('here-button').onclick();
    assert.equal(el('here-status').textContent, 'Test Station (TST) is now here (±10 m).');
    assert.equal(el('here-undo').hidden, false);
    assert.deepEqual(kept(), {TST: {lat: 28.0032, lon: 77}});
    glide(here, [[28.0032, at(170000), 0], [28.0035, at(190000), 2], [28.005, at(200000), 5], [28.02, at(240000), 10]]);
    assert.deepEqual(entriesOf(here), [['halt', 'Test Station', at(120000), at(190000)]]);
    assert.equal(el('here-row').hidden, true);
    // Undo: the station goes back to where it was (here the list's location).
    const {app: undone, el: u, kept: undoneKept} = await standing();
    u('here-button').onclick();
    u('here-undo').onclick();
    assert.equal(u('here-status').textContent, 'Test Station (TST) is back where it was.');
    assert.equal(u('here-undo').hidden, true);
    assert.deepEqual(undoneKept(), {});
    assert.equal(undone.context.searchStations('TST')[0].lat, 28);
    // A fix of ±150 m moves nothing.
    const {app: poor, el: p, kept: poorKept} = await standing();
    poor.watches[0].success(fix(28.0032, at(161000), 0, 150));
    p('here-button').onclick();
    assert.equal(p('here-status').textContent, 'Wait for a better GPS fix (±150 m) before setting the station here.');
    assert.deepEqual(poorKept(), {});
    // Nor does the last fix when it is two minutes old (no fix since).
    const {el: o, kept: oldKept} = await standing([], Date.now() - 285000);
    o('here-button').onclick();
    assert.equal(o('here-status').textContent, 'No recent GPS fix: wait for one, then tap again.');
    assert.deepEqual(oldKept(), {});
    // Named by OpenStreetMap's twin of the catalog station (the nearer one here): the catalog station, the one logged,
    // is moved.
    const {el: t, kept: twinKept} = await standing([['OSM:1', 'Test Station', 28.0005, 77, 'TST']]);
    t('here-button').onclick();
    assert.deepEqual(twinKept(), {TST: {lat: 28.0032, lon: 77}});
    // The twin at the real place, the catalog's 2.6 km off (two places, each watched): standing by the twin, the button
    // moves the catalog station there, and the twin is then the same station.
    const {app: real, el: r, kept: realKept} = await standing([['OSM:1', 'Test Station', 28.0035, 77, 'TST']], T, [['TST', 'Test Station', 27.98, 77]]);
    assert.match(real.elements['live-stop'].textContent, /^Stopped now: Test Station — since /);
    r('here-button').onclick();
    assert.deepEqual(realKept(), {TST: {lat: 28.0032, lon: 77}});
    assert.equal(real.context.searchStations('TEST STATION').find(s => s.id === 'OSM:1').sameAs, 'TST');
  }

  // ---- The menu (☰). Each of its pages takes the place of the screen it was opened from; Back returns to that screen,
  // and a route put in use from a page opens the main screen.
  const withMenu = setup(stationFetcher([['TST', 'Test Station', 28, 77], ['NXT', 'Next Station', 28.1, 77]]));
  await flush();
  const PAGES = ['settings', 'profile', 'mine', 'theme', 'update', 'about'];
  const screensHidden = app => ['route-screen', 'main-screen'].map(id => app.elements[id].hidden);
  const pagesShown = app => PAGES.filter(page => app.elements['page-' + page].hidden === false);
  assert.deepEqual(screensHidden(withMenu), [false, true]);
  withMenu.elements['menu-open'].onclick();
  assert.deepEqual([withMenu.elements.menu.hidden, withMenu.elements['menu-shade'].hidden], [false, false]);
  withMenu.elements['menu-shade'].onclick();
  assert.deepEqual([withMenu.elements.menu.hidden, withMenu.elements['menu-shade'].hidden], [true, true]);
  for (const page of PAGES) {
    withMenu.elements['menu-open'].onclick();
    withMenu.elements['menu-' + page].onclick();
    assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu), withMenu.elements.menu.hidden, withMenu.elements['menu-shade'].hidden],
      [[page], [true, true], true, true], page);
    withMenu.elements['back-' + page].onclick();
    assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [false, true]], page);
  }
  withMenu.elements['mine-open'].onclick();
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [['mine'], [true, true]]);
  for (const code of ['TST', 'NXT']) {
    withMenu.elements['hand-station'].value = code;
    withMenu.elements['hand-station'].oninput();
    withMenu.elements['hand-station-options'].children[0].onclick();
    withMenu.elements['hand-add'].onclick();
  }
  withMenu.context.document.getElementById('hand-name').value = '';   // a box the app has not touched yet
  withMenu.elements['hand-use'].onclick();
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [true, false]]);
  withMenu.elements['menu-open'].onclick();
  withMenu.elements['menu-about'].onclick();
  withMenu.elements['back-about'].onclick();
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [true, false]]);
  // The phone's Back button (the Android side asks the page first): it closes the menu, then the page, and is
  // otherwise the phone's own.
  withMenu.elements['menu-open'].onclick();
  assert.equal(withMenu.context.window.safarBack(), true);
  assert.equal(withMenu.elements.menu.hidden, true);
  withMenu.elements['menu-open'].onclick();
  withMenu.elements['menu-theme'].onclick();
  assert.equal(withMenu.context.window.safarBack(), true);
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [true, false]]);
  assert.equal(withMenu.context.window.safarBack(), false);
  // The full-screen clock has no menu button.
  assert.match(html, /body\.clockmode #menu-open\{display:none\}/);

  // ---- Settings: the train (the same choice as by Start). Profile: a name, a mobile number and an email address, kept
  // on this phone only.
  const settings = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  await flush();
  settings.elements['set-goods'].onchange();
  assert.deepEqual([settings.store.get('safar-train'), settings.elements['train-goods'].className, settings.elements['set-goods'].checked,
    settings.elements['set-mail'].checked], ['goods', 'on', true, false]);
  settings.elements['train-mail'].onclick();
  assert.deepEqual([settings.elements['set-mail'].checked, settings.elements['set-goods'].checked], [true, false]);
  const box = id => settings.context.document.getElementById(id);
  box('profile-name').value = '  Asha   Verma ';
  box('profile-mobile').value = '+91 98765 43210';
  box('profile-email').value = 'asha@example.com';
  box('profile-save').onclick();
  const asha = {name: 'Asha Verma', mobile: '9876543210', email: 'asha@example.com'};
  assert.deepEqual(JSON.parse(settings.store.get('safar-profile')), asha);
  assert.equal(box('profile-status').textContent, 'Saved on this phone.');
  assert.deepEqual(['profile-name', 'profile-mobile', 'profile-email'].map(id => box(id).value), ['Asha Verma', '9876543210', 'asha@example.com']);
  box('profile-mobile').value = '098765-43211';
  box('profile-save').onclick();
  assert.deepEqual([JSON.parse(settings.store.get('safar-profile')).mobile, box('profile-status').textContent], ['9876543211', 'Saved on this phone.']);
  box('profile-mobile').value = '9876543210';
  box('profile-save').onclick();
  box('profile-mobile').value = '12345';
  box('profile-save').onclick();
  assert.equal(box('profile-status').textContent, 'The mobile number has 10 digits.');
  box('profile-mobile').value = '';
  box('profile-email').value = 'asha@example';
  box('profile-save').onclick();
  assert.equal(box('profile-status').textContent, 'The email address is not right.');
  assert.deepEqual(JSON.parse(settings.store.get('safar-profile')), asha);
  const keep = settings.context.localStorage.setItem;
  settings.context.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  box('profile-email').value = 'asha@example.org';
  box('profile-save').onclick();
  assert.equal(box('profile-status').textContent, 'Not saved: the phone has no room for it.');
  settings.context.localStorage.setItem = keep;
  // Back when the app is opened again; anything else kept leaves the boxes empty.
  const profileKept = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-profile', JSON.stringify(asha)]]);
  assert.deepEqual(['profile-name', 'profile-mobile', 'profile-email'].map(id => profileKept.elements[id].value), ['Asha Verma', '9876543210', 'asha@example.com']);
  for (const junk of ['{x', 'null', JSON.stringify({name: 7, mobile: null, email: ['x']})]) {
    const profileBroken = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-profile', junk]]);
    assert.deepEqual(['profile-name', 'profile-mobile', 'profile-email'].map(id => profileBroken.elements[id].value), ['', '', ''], junk);
  }

  // ---- Themes: twelve, each setting the page's colours (the clock keeps its own dark colours). Every pair of colours
  // that text is shown in reads clearly (WCAG contrast 4.5 or more). The choice is kept and comes back.
  const themed = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  await flush();
  const themeRows = () => themed.elements['theme-list'].children;
  const rootStyle = themed.context.document.documentElement.style;
  assert.deepEqual(themeRows().map(b => b.children[1].textContent), ['Night', 'Light', 'Black', 'Ocean', 'Forest', 'Maroon', 'Purple', 'Teal',
    'Charcoal', 'Saffron', 'Sepia', 'High contrast']);
  assert.deepEqual([themeRows()[0].className, themeRows()[0].ariaPressed, rootStyle['--bg']], ['theme on', 'true', '#0f172a']);
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (let i = 0; i < 12; i++) {
    themeRows()[i].onclick();
    const v = name => rootStyle['--' + name];
    assert.deepEqual(Object.keys(rootStyle).filter(k => k.startsWith('--')).sort(),
      ['--accent', '--alt', '--bg', '--card', '--muted', '--on-accent', '--on-alt', '--raised', '--text'], i);
    for (const [fore, back] of [['text', 'bg'], ['text', 'card'], ['muted', 'card'], ['on-accent', 'accent'], ['on-alt', 'alt'], ['on-alt', 'raised']])
      assert.ok(contrast(v(fore), v(back)) >= 4.5, `${themeRows()[i].children[1].textContent}: ${fore} on ${back}`);
    assert.deepEqual(themeRows().map(b => b.className), Array.from({length: 12}, (_, j) => (j === i ? 'theme on' : 'theme')));
  }
  themeRows()[1].onclick();
  assert.deepEqual([rootStyle['--bg'], rootStyle['--text'], themed.store.get('safar-theme')], ['#f1f5f9', '#0f172a', 'light']);
  assert.equal(setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-theme', 'light']]).context.document.documentElement.style['--bg'], '#f1f5f9');
  assert.equal(setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-theme', 'nope']]).context.document.documentElement.style['--bg'], '#0f172a');
  assert.match(html, /#clock-card\{background:#1e293b;color:#e2e8f0\}/);
  // In the full-screen clock the card lies over the whole screen, the speed dial under it: there it is see-through, or
  // its own background hides the dial (as in version 100141, whose card colour outranked the clock's 'transparent').
  assert.match(html, /body\.clockmode #clock-card\{background:transparent\}/);
  // The speed dial keeps its dark face in every theme, so its number keeps its own light colour: on a light theme the
  // page's dark text vanished on it.
  assert.match(html, /\.speedo\{[^}]*color:#e2e8f0/);
  // A box shows its edge on a light theme too (white boxes on white cards).
  assert.match(html, /input:not\(\[type=checkbox\]\):not\(\[type=radio\]\),select\{border:1px solid var\(--muted\)\}/);
  assert.match(html, /body\.clockmode::before\{[^}]*background:#0f172a\}/);

  // ---- Update: the version installed, and a check made now; the Android side offers the download or the install as it
  // does by itself, and says what it found.
  let updateAnswer = {state: 'latest', installed: 100136, latest: 100136};
  const updater = {
    isNativePlatform: () => true,
    registerPlugin: name => (name === 'SafarBuffer' ? {
      drain: async () => ({fixes: []}), clear: async () => {},
      appInfo: async () => ({versionName: '1.0.100136', versionCode: 100136}),
      checkUpdate: async () => { if (updateAnswer instanceof Error) throw updateAnswer; return updateAnswer; }
    } : null)
  };
  const updates = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, updater);
  await flush();
  assert.equal(updates.elements['update-version'].textContent, 'Installed: version 100136');
  const checkSaid = async answer => {
    updateAnswer = answer;
    const checking = updates.elements['update-check'].onclick();
    assert.equal(updates.elements['update-status'].textContent, 'Checking...');
    await checking;
    return updates.elements['update-status'].textContent;
  };
  assert.equal(await checkSaid({state: 'latest', installed: 100136, latest: 100136}), 'You have the latest version (100136).');
  assert.equal(await checkSaid({state: 'newer', installed: 100136, latest: 100138}), 'Version 100138 is out: Android shows its download.');
  assert.equal(await checkSaid({state: 'ready', installed: 100136, latest: 100138}), 'Version 100138 has downloaded: Android asks to install it.');
  assert.equal(await checkSaid({state: 'running', installed: 100136, latest: 100138}), 'Version 100138 is downloading.');
  assert.equal(await checkSaid({state: 'debug', installed: 100136, latest: 0}), 'This is a test build: it does not update itself.');
  assert.equal(await checkSaid({state: 'failed', installed: 100136, latest: 0}), 'Could not check: is the phone online?');
  assert.equal(await checkSaid(new Error('no network')), 'Could not check: is the phone online?');
  // About: the app, its version and where its stations come from.
  assert.equal(updates.elements['about-version'].textContent, 'Version 100136');
  const aboutPage = html.slice(html.indexOf('id="page-about"'), html.indexOf('</section>', html.indexOf('id="page-about"')));
  for (const words of [/Suffer Sathi/, /DataMeet \(CC0\)/, /OpenStreetMap contributors/, /stays on this phone/]) assert.match(aboutPage, words);
  // In a browser there is no app to update.
  const inBrowser = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  await flush();
  assert.equal(inBrowser.elements['update-version'].textContent, 'This is the web page, not the Android app.');
  assert.equal(inBrowser.elements['about-version'].textContent, 'The web page');
  await inBrowser.elements['update-check'].onclick();
  assert.equal(inBrowser.elements['update-status'].textContent, 'Updates come with the Android app.');

  // ---- Everything the app shows is in English (its name, Suffer Sathi, aside): the page's text, placeholders and
  // labels, every message its script writes, and the native side's dialogs, toasts and notifications.
  const HINGLISH = new RegExp('\\b(' + ['karein', 'karo', 'kare', 'karke', 'karne', 'karna', 'kar', 'kiya', 'kiye', 'nahi',
    'nahin', 'hai', 'hain', 'mein', 'aur', 'abhi', 'pehle', 'baad', 'agla', 'agle', 'nazdiki', 'nazdeeki', 'safar', 'samay',
    'ghadi', 'tarikh', 'gola', 'shuru', 'antim', 'apna', 'raste', 'rasta', 'ruka', 'ruki', 'rukne', 'anumaan', 'disha',
    'dobara', 'pichla', 'pichle', 'naya', 'taiyar', 'koshish', 'chalu', 'chahiye', 'sakte', 'saka', 'sakti', 'jaisa',
    'lagbhag', 'khaali', 'khali', 'dhoondh', 'kholein', 'theek', 'bada', 'chhota', 'padhe', 'hua', 'hui', 'rahe', 'raha',
    'rahi', 'wali', 'wala', 'kuch', 'koi', 'sab', 'sabse', 'bina', 'zaroori', 'jis', 'jiska', 'uska', 'kiska', 'hata',
    'hatayein', 'hatane', 'badalne', 'badlein', 'likhein', 'likhkar', 'neeche', 'aayi', 'chunkar', 'chunein', 'chuna',
    'chunna', 'dekhein', 'mila', 'mili', 'jodein', 'joda', 'jodne', 'dabayein', 'banayein', 'banega', 'bana', 'gaya',
    'gayi', 'ho', 'ka', 'ki', 'ke', 'ko', 'se', 'tak', 'ya', 'yahi', 'phir', 'sahi', 'intezar', 'aasman', 'khule',
    'jayein', 'laga', 'hokar', 'jaana', 'chhod', 'paas', 'paar', 'dono', 'alag', 'ek', 'beech', 'doosra', 'liye',
    'sambhavit', 'nirdharit', 'purani', 'chhoot', 'chhooti', 'maangega', 'pushti', 'sawaal', 'aayega', 'poora', 'ab',
    'dein', 'dikhega', 'hoga', 'hogi', 'wahi', 'yeh', 'tha', 'thi', 'aaya', 'padh', 'paye', 'dabaiye', 'hue',
    'gola', 'rang', 'badal', 'kam', 'zaroorat', 'baaki', 'adhoora', 'aane', 'naam', 'bahut', 'jab', 'tab', 'kya', 'bhi',
    'sirf', 'apni', 'apne', 'upar', 'andar', 'zyada', 'thoda', 'pura', 'poori', 'dabakar', 'chalne', 'rukna', 'intezaar'].join('|') + ')\\b', 'i');
  // The texts in a script (JavaScript or Java): its strings and the text of its templates, with the strings inside
  // a template's ${...} too (read the same way), and not its comments or regular expressions.
  function texts(code) {
    const found = [];
    // Reads from i to the end, or (inner) to the } that closes a template's ${, and gives where it stopped.
    function scan(i, inner) {
      let before = 'operator', depth = 0;
      while (i < code.length) {
        const c = code[i], next = code[i + 1];
        if (c === '/' && next === '/') { const end = code.indexOf('\n', i); i = end < 0 ? code.length : end; continue; }
        if (c === '/' && next === '*') { const end = code.indexOf('*/', i + 2); i = end < 0 ? code.length : end + 2; continue; }
        if (c === "'" || c === '"') {
          let text = '';
          for (i++; i < code.length && code[i] !== c; i++) text += code[i] === '\\' ? code[++i] : code[i];
          found.push(text);
          i++;
          before = 'value';
          continue;
        }
        if (c === '`') {
          let text = '';
          for (i++; i < code.length && code[i] !== '`'; i++) {
            if (code[i] === '\\') { text += code[++i]; continue; }
            if (code[i] === '$' && code[i + 1] === '{') { i = scan(i + 2, true); text += ' '; continue; }
            text += code[i];
          }
          found.push(text);
          i++;
          before = 'value';
          continue;
        }
        if (c === '/' && before !== 'value') {           // a regular expression: no value stands before it
          let inClass = false;
          for (i++; i < code.length && (code[i] !== '/' || inClass); i++) {
            if (code[i] === '\\') i++;
            else if (code[i] === '[') inClass = true;
            else if (code[i] === ']') inClass = false;
          }
          for (i++; /[a-z]/i.test(code[i] || ''); i++);
          before = 'value';
          continue;
        }
        if (inner && c === '{') { depth++; before = 'operator'; i++; continue; }
        if (inner && c === '}') { if (!depth) return i; depth--; before = 'value'; i++; continue; }
        if (/\s/.test(c)) { i++; continue; }
        if (/[\w$]/.test(c)) {
          let j = i;
          while (j < code.length && /[\w$]/.test(code[j])) j++;
          before = /^(return|typeof|case|in|of)$/.test(code.slice(i, j)) ? 'keyword' : 'value';
          i = j;
          continue;
        }
        before = c === ')' || c === ']' || c === '}' ? 'value' : 'operator';
        i++;
      }
      return i;
    }
    scan(0, false);
    return found;
  }
  const shown = [];
  const page = html.replace(/<script>[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>/g, '');
  for (const match of page.matchAll(/>([^<]+)</g)) shown.push(match[1]);
  for (const match of page.matchAll(/\b(?:placeholder|aria-label|title|alt)="([^"]*)"/g)) shown.push(match[1]);
  // Keys and file names (no spaces, with - . / or _) are not shown.
  const words = text => /\s/.test(text.trim()) || !/[-./_]/.test(text);
  for (const text of texts(script)) if (words(text)) shown.push(text);
  const nativeDir = require('path').join(__dirname, '..', 'android', 'app', 'src', 'main');
  const javaDir = require('path').join(nativeDir, 'java', 'com', 'railtrack', 'app');
  for (const file of fs.readdirSync(javaDir).filter(name => name.endsWith('.java')))
    for (const text of texts(fs.readFileSync(require('path').join(javaDir, file), 'utf8'))) if (words(text)) shown.push(text);
  for (const match of fs.readFileSync(require('path').join(nativeDir, 'res', 'values', 'strings.xml'), 'utf8').matchAll(/<string name="[^"]*">([^<]*)</g))
    shown.push(match[1]);
  assert.ok(shown.some(text => text.includes('Suffer Sathi')) && shown.length > 100, 'the texts are found');
  const inHinglish = shown.filter(text => HINGLISH.test(text));
  assert.deepEqual(inHinglish, [], 'text in Hinglish on the screen:\n' + inHinglish.join('\n'));
  console.log('Safar tracker checks passed');
})().catch(err => { console.error(err); process.exitCode = 1; });
