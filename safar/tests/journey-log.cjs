// The journey log: halts and passes logged from the fixes, the station lists, the native side, speed monitoring.
const {fs, assert, SAFAR, html, setup, lineText, clockTime, fix, flush, routeSummary, stationFetcher, csvParts} = require('./helpers.cjs');

module.exports = async () => {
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
  // A halt's remark has its own column.
  const loggedTrip = JSON.stringify([
    {name: 'Native Station', id: 'NAT', source: 'DataMeet + project fallback', near: 40, type: 'pass', t: Date.UTC(2026, 10, 13, 5, 0)},
    {name: 'Halt "Two"', id: 'HTW', source: 'OpenStreetMap', near: 60, type: 'halt', arr: Date.UTC(2026, 10, 13, 5, 10), dep: Date.UTC(2026, 10, 13, 5, 12),
      remark: 'Home Signal ON, "red"'}]);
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
  // The train details come first (none filled in here: their names, with empty cells), in three tables side by side:
  // the train's in two, ten rows, and the crew's in the third, a line of names and one of empty cells for the Loco
  // Pilot, the Assistant Loco Pilot, the Previous Guard and the radio in turn. Then an empty line, and the log, where
  // a station's data came from is not written.
  assert.deepEqual(csvParts(savedFiles[0].text).top, [
    'Date,,,Commodity,,,Loco Pilot Name,Loco Pilot H/Q,Loco Pilot ID,LP CUG',
    'Train No,,,Ex,,,,,,',
    'Engine No,,,Tonnage (T),,,Assistant Loco Pilot Name,Assistant Loco Pilot H/Q,Assistant Loco Pilot ID,ALP CUG',
    'Loco Shed,,,BP percentage,,,,,,',
    'Loco Due,,,BMBS,,,Previous Guard Name,Previous Guard H/Q,Previous Guard ID',
    'OPRS/BPC No,,,BP Type,,,,,',
    'BPC Issued From,,,Speed,,,VHF',
    'Issue Date,,,GDR,,,',
    'Validity,,,Last Vehicle,',
    'Load,,,Sign ON,', '']);
  assert.deepEqual(csvParts(savedFiles[0].text).rows, ['"Native Station","NAT",pass,,2026-11-13 10:30:00,,,',
    '"Halt ""Two""","HTW",halt,2026-11-13 10:40:00,2026-11-13 10:42:00,,,"Home Signal ON, ""red"""']);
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
  assert.equal(csvParts(speedyFiles[0].text).rows[0], '"Test Station","TST",pass,,1970-01-01 05:31:58,72,63,');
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
  assert.equal(JSON.parse(fs.readFileSync(require('path').join(SAFAR, '..', 'capacitor.config.json'), 'utf8')).android.useLegacyBridge, true);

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
};
