// The limits of a halt and a pass, the screen off, the native list of fixes, the rings, and Stop while standing.
const {assert, setup, lineText, fix, flush, stationFetcher} = require('./helpers.cjs');

module.exports = async () => {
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
  sessionsEnded = 0;                                       // the page opened with no journey to take up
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
  for (let i = 1; i <= 15; i++) silent.watches[0].success(fix(Math.round((28.0001 + i * 0.0005) * 1e4) / 1e4, 420000 + i * 2000, 27));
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
};
