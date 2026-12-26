// The journey stops by itself where the route ends (arriveAtEnd): once the train has halted at the route's last
// station, or in its zone past it, after moving; the station is written with its arrival only.
const {assert, setup, fix, flush, stationFetcher, entriesOf} = require('./helpers.cjs');

module.exports = async function destinationChecks() {
  const metre = 1 / 111320; // of latitude
  const kept = app => JSON.parse(app.store.get('trainlog') || '[]');
  const STATIONS = [['STA', 'Start Station', 28, 77], ['MID', 'Middle Station', 28.03, 77], ['END', 'End Station', 28.06, 77]];
  const stationsOf = app => ['STA', 'MID', 'END'].map(id => app.context.searchStations(id).find(s => s.id === id));
  const journey = async (saved = [], capacitor = null) => {
    const app = setup(stationFetcher(STATIONS), saved, capacitor);
    await flush();
    app.context.useRoute(stationsOf(app), 'Test route');
    return app;
  };
  const watch = app => app.watches[app.watches.length - 1];
  // Runs north at 10 m/s, a fix every 5 s (50 m), from latitude `from` to `to`, after time t; the last fix's time.
  const run = (app, from, to, t, speed = 10) => {
    for (let lat = from; lat <= to + 1e-9; lat += 50 * metre) watch(app).success(fix(lat, t += 5000, speed));
    return t;
  };
  // Stands at latitude `lat` for `seconds`, a fix every 5 s from t: when the stop began, and the last fix's time.
  const stand = (app, lat, t, seconds) => {
    for (let s = 5; s <= seconds; s += 5) watch(app).success(fix(lat, t + s * 1000, 0));
    return {from: t + 5000, t: t + seconds * 1000};
  };
  const arrived = 'Arrived at End Station (END): the journey stopped by itself. Press Start to go on.';

  // ---- The train passes the first station, halts at the middle one a minute (the journey goes on), and halts at
  // the last: 15 s after it stopped there the journey stops, as Stop does. The station is the journey's end, with
  // its arrival only; what follows (the guard walking off) is not logged.
  const ends = await journey();
  ends.elements.start.onclick();
  watch(ends).success(fix(27.995, 100000));
  let t = run(ends, 27.995 + 50 * metre, 28.03, 100000);
  const middle = stand(ends, 28.03, t, 60);
  assert.equal(ends.elements['live-stop'].textContent.startsWith('Stopped now: Middle Station (MID) — since'), true);
  t = run(ends, 28.03 + 50 * metre, 28.06, middle.t);
  const leftMiddle = middle.t + 5000;
  const atEnd = stand(ends, 28.06, t, 20);
  assert.equal(ends.elements.status.textContent, arrived);
  assert.deepEqual(entriesOf(ends).map(([type, name]) => `${type} ${name}`), ['pass Start Station', 'halt Middle Station', 'halt End Station']);
  assert.deepEqual(entriesOf(ends).slice(1), [['halt', 'Middle Station', middle.from, leftMiddle], ['halt', 'End Station', atEnd.from, atEnd.t]]);
  assert.equal(kept(ends)[2].end, true);
  assert.equal(kept(ends)[1].end, undefined);
  assert.equal(ends.elements['live-stop'].hidden, true);
  assert.match(ends.elements.log.children[0].children[1].textContent, /^Arrived: \S+ · the journey ended here · within 0 m/);
  // In the CSV: its arrival, and no departure.
  const csvLast = ends.context.logCsv().split('\n').slice(-1)[0];
  assert.match(csvLast, /^"End Station","END",halt,\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},,/);
  assert.equal(ends.context.logRows()[2][4], '');
  // The guard gets off and walks away: nothing more is logged.
  const before = ends.store.get('trainlog');
  for (let s = 5; s <= 180; s += 5) watch(ends).success(fix(28.06 + s * 1.4 * metre, atEnd.t + s * 1000, 1.4));
  assert.equal(ends.store.get('trainlog'), before);
  assert.equal(ends.store.has('safar-active'), false);

  // ---- Start again: the journey goes on from there. The station is joined by its next entry, as one halt until
  // the train left, and is no longer the end.
  ends.elements.start.onclick();
  const again = stand(ends, 28.06, atEnd.t + 20000, 30);
  run(ends, 28.06 + 50 * metre, 28.075, again.t);
  ends.elements.stop.onclick();
  assert.deepEqual(entriesOf(ends).slice(2), [['halt', 'End Station', atEnd.from, again.t + 5000]]);
  assert.equal(kept(ends)[2].end, undefined);

  // ---- Off in Settings (kept on the phone): the journey goes on at the last station until Stop.
  const off = await journey();
  assert.equal(off.elements['stop-at-end'].checked, true);
  off.elements['stop-at-end'].checked = false;
  off.elements['stop-at-end'].onchange();
  assert.equal(off.store.get('safar-stop-at-end'), 'off');
  off.elements.start.onclick();
  watch(off).success(fix(28.05, 100000));
  const offEnd = stand(off, 28.06, run(off, 28.05 + 50 * metre, 28.06, 100000), 60);
  assert.match(off.elements.status.textContent, /^Location found/);
  assert.match(off.elements['live-stop'].textContent, /^Stopped now: End Station \(END\) — since/);
  off.elements.stop.onclick();
  assert.deepEqual(entriesOf(off), [['halt', 'End Station', offEnd.from, offEnd.t]]);
  assert.equal(kept(off)[0].end, undefined);
  const offAgain = setup(stationFetcher(STATIONS), [['safar-stop-at-end', 'off']]);
  assert.equal(offAgain.elements['stop-at-end'].checked, false);

  // ---- A goods train runs past the last station (at 36 km/h, 20 m from it) into its yard and halts 600 m on: that
  // is its arrival there too. The station is written once, as the halt, in place of its pass.
  const yard = await journey();
  yard.elements.start.onclick();
  watch(yard).success(fix(28.05, 100000));
  const inYard = stand(yard, 28.06 + 600 * metre, run(yard, 28.05 + 50 * metre, 28.06 + 600 * metre, 100000), 20);
  assert.equal(yard.elements.status.textContent, arrived);
  assert.deepEqual(entriesOf(yard), [['halt', 'End Station', inYard.from, inYard.t]]);
  assert.deepEqual([kept(yard)[0].end, kept(yard)[0].near < 30], [true, true]);

  // ---- Its home signal, 800 m before it: a stop on the way, and the journey goes on; it ends at the station.
  const signal = await journey();
  signal.elements.start.onclick();
  watch(signal).success(fix(28.05, 100000));
  const atSignal = stand(signal, 28.06 - 800 * metre, run(signal, 28.05 + 50 * metre, 28.06 - 800 * metre, 100000), 120);
  assert.match(signal.elements.status.textContent, /^Location found/);
  const atStation = stand(signal, 28.06, run(signal, 28.06 - 750 * metre, 28.06, atSignal.t), 20);
  assert.equal(signal.elements.status.textContent, arrived);
  assert.deepEqual(entriesOf(signal), [['halt', 'On the way (0.80 km from End Station)', atSignal.from, atSignal.t + 5000],
    ['halt', 'End Station', atStation.from, atStation.t]]);
  assert.equal(kept(signal)[1].end, true);

  // ---- Started at the last station, standing: the train has not moved, so the journey goes on.
  const standing = await journey();
  standing.elements.start.onclick();
  stand(standing, 28.06, 100000, 60);
  assert.match(standing.elements.status.textContent, /^Location found/);
  assert.match(standing.elements['live-stop'].textContent, /^Stopped now: End Station \(END\)/);

  // ---- The last station unticked: the route ends at its last ticked one.
  const shorter = await journey();
  const endBox = shorter.elements['route-list'].children[2].children[0].children[0];
  endBox.checked = false;
  endBox.onchange();
  shorter.elements.start.onclick();
  watch(shorter).success(fix(28.02, 100000));
  stand(shorter, 28.03, run(shorter, 28.02 + 50 * metre, 28.03, 100000), 20);
  assert.equal(shorter.elements.status.textContent, 'Arrived at Middle Station (MID): the journey stopped by itself. Press Start to go on.');
  assert.deepEqual(kept(shorter).map(e => [e.id, e.type, e.end]), [['MID', 'halt', true]]);

  // ---- No route: no end, the journey goes on.
  const free = setup(stationFetcher(STATIONS));
  await flush();
  free.elements.start.onclick();
  watch(free).success(fix(28.05, 100000));
  stand(free, 28.06, run(free, 28.05 + 50 * metre, 28.06, 100000), 60);
  assert.match(free.elements.status.textContent, /^Location found/);

  // ---- With the screen off the page hears nothing; the app keeps the fixes, and the page takes them in when it runs
  // again: the train came in and halted at the last station, and the guard walked off. The journey ends at the
  // halt, the walk is not logged, and the app's session ends (it does not take the journey up again on opening).
  const missed = [];
  let liveFix, sessionsEnded = 0;
  const asleep = await journey([], {
    isNativePlatform: () => true,
    registerPlugin: name => name === 'SafarBuffer'
      ? {drain: async ({after}) => ({fixes: missed.filter(f => f.time > after)}), begin: async () => {}, end: async () => { sessionsEnded++; },
        status: async () => ({backgroundLocation: true, batteryUnrestricted: true, notifications: true, version: 100200}), openSettings: async () => {}}
      : {addWatcher: async (_options, callback) => { liveFix = callback; return 'w'; }, removeWatcher: async () => {}}
  });
  sessionsEnded = 0;   // the page opened with no journey to take up
  asleep.elements.start.onclick();
  await flush();
  liveFix({latitude: 28.05, longitude: 77, accuracy: 10, speed: 10, time: 100000}, null);
  await flush();
  let time = 100000;
  for (let lat = 28.05 + 50 * metre; lat <= 28.06 + 1e-9; lat += 50 * metre) missed.push({time: time += 5000, latitude: lat, longitude: 77, accuracy: 10, speed: 10});
  const sleptFrom = time + 5000;
  for (let s = 5; s <= 60; s += 5) missed.push({time: time + s * 1000, latitude: 28.06, longitude: 77, accuracy: 10, speed: 0});
  time += 60000;
  for (let s = 5; s <= 300; s += 5) missed.push({time: time + s * 1000, latitude: 28.06 + s * 1.4 * metre, longitude: 77, accuracy: 10, speed: 1.4});
  await asleep.elements.intervals.find(timer => timer.ms === 5000).fn();
  await flush();
  assert.equal(asleep.elements.status.textContent, arrived);
  assert.deepEqual(entriesOf(asleep), [['halt', 'End Station', sleptFrom, sleptFrom + 15000]]);
  assert.equal(kept(asleep)[0].end, true);
  assert.equal(sessionsEnded, 1);
  assert.equal(asleep.store.has('safar-active'), false);
};
