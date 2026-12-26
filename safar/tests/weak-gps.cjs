// Weak GPS: rough fixes (mobile towers, hundreds of metres out) left out while finer fixes come (30 s after one, and
// 2 minutes while the train stands), and a station written once each time the train is there (addStation), not
// again and again.
const {assert, setup, fix, flush, stationFetcher, entriesOf} = require('./helpers.cjs');

module.exports = async function weakGpsChecks() {
  const metre = 1 / 111320;                                    // of latitude
  const east = m => m / (111320 * Math.cos(28 * Math.PI / 180)); // of longitude, at latitude 28
  const before = m => 28 - m * metre;                          // m metres south of a station at latitude 28
  const at = (lat, lon, t, speed, accuracy) => ({coords: {latitude: lat, longitude: lon, accuracy, speed}, timestamp: t});
  const kept = app => JSON.parse(app.store.get('trainlog') || '[]');

  // ---- A train comes up at 50 km/h and stands 1.29 km before a station for ten minutes, the GPS giving a fix every
  // 5 s; the phone gives a tower's fix (±300 m, no speed) now and then, 850 m from the station. Those took the
  // standing train into the station's zone and out again, and the station was written as passed every time (as
  // once in a fog: three times in two minutes). Now they are left out while the train stands: the stop shows as
  // "On the way", and Stop writes it; the station is not in the log.
  const approach = () => {
    const app = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
    app.elements.start.onclick();
    return app;
  };
  const comeUpAndStand = async app => {
    let t = 100000;
    app.watches[0].success(fix(before(3000), t, 13.9));
    await flush();
    for (let m = 2930; m > 1300; m -= 70) { t += 5000; app.watches[0].success(fix(before(m), t, 13.9)); }
    t += 5000;
    const stopFrom = t;
    app.watches[0].success(fix(before(1290), t, 1));            // 3.6 km/h: stopping
    for (let i = 0; i < 120; i++) {
      t += 5000;
      app.watches[0].success(fix(before(1290), t, 0));
      if (i % 3 === 1) app.watches[0].success(fix(before(850), t + 2500, null, 300));
    }
    return {stopFrom, t};
  };
  const standing = approach();
  const stood = await comeUpAndStand(standing);
  assert.deepEqual(kept(standing), []);
  assert.match(standing.elements['live-stop'].textContent, /^Stopped now: On the way \(1\.29 km from Test Station\) — since /);
  assert.match(standing.elements.status.textContent, /^Location found \(±10 m\)/);
  standing.elements.stop.onclick();
  assert.deepEqual(entriesOf(standing), [['halt', 'On the way (1.29 km from Test Station)', stood.stopFrom, stood.t]]);

  // The same train then moves off and passes the station at 36 km/h: the stop on the way, and the station passed once.
  const through = approach();
  const waited = await comeUpAndStand(through);
  let t = waited.t;
  const movedAt = t + 5000;
  let passedAt = null;
  for (let m = 1250; m >= -1500; m -= 50) {
    t += 5000;
    through.watches[0].success(fix(before(m), t, 10));
    if (m === 0) passedAt = t;
  }
  assert.deepEqual(entriesOf(through), [['halt', 'On the way (1.29 km from Test Station)', waited.stopFrom, movedAt],
    ['pass', 'Test Station', passedAt, null]]);
  assert.equal(kept(through)[1].kmh, 36);

  // ---- The GPS then goes for good: no finer fix for 2 minutes, and a standing train's rough fixes are taken again,
  // as they are all there is (the stop could have ended meanwhile). The towers' fixes come 850 m and 1350 m from the
  // station by turns, into its zone and out again 24 times: the station is written once, not 24 times.
  const gone = approach();
  let tg = 100000;
  gone.watches[0].success(fix(before(3000), tg, 13.9));
  await flush();
  for (let m = 2930; m > 1300; m -= 70) { tg += 5000; gone.watches[0].success(fix(before(m), tg, 13.9)); }
  tg += 5000;
  const goneFrom = tg;
  gone.watches[0].success(fix(before(1290), tg, 1));
  for (let i = 0; i < 6; i++) { tg += 5000; gone.watches[0].success(fix(before(1290), tg, 0)); }
  const lastFine = tg;
  for (let i = 1; i <= 12; i++) gone.watches[0].success(at(before(i % 2 ? 850 : 1350), 77, lastFine + i * 10000, null, 300));
  assert.match(gone.elements.status.textContent, /^Weak GPS \(±300 m\); the last exact location is from /);   // within 2 minutes: left out
  assert.deepEqual(kept(gone), []);
  for (let i = 13; i <= 60; i++) gone.watches[0].success(at(before(i % 2 ? 850 : 1350), 77, lastFine + i * 10000, null, 300));
  assert.match(gone.elements.status.textContent, /^Location found \(±300 m\)/);
  gone.elements.stop.onclick();
  assert.deepEqual(entriesOf(gone), [['pass', 'Test Station', lastFine + 130000, null],
    ['halt', 'On the way (1.29 km from Test Station)', goneFrom, lastFine + 600000]]);

  // ---- A GPS that gives only rough fixes (±150 m, each with its speed): they are all there is, and taken. The
  // train halts at the station for two minutes and moves on: a halt there, from when it stopped to when it moved off.
  const rough = approach();
  let tr = 100000;
  rough.watches[0].success(at(before(3000), 77, tr, 10, 150));
  await flush();
  for (let m = 2950; m > 100; m -= 50) { tr += 5000; rough.watches[0].success(at(before(m), 77, tr, 10, 150)); }
  tr += 5000;
  const haltFrom = tr;
  for (let i = 0; i <= 24; i++) rough.watches[0].success(at(before(100), 77, haltFrom + i * 5000, 0, 150));
  tr = haltFrom + 24 * 5000;
  const haltTo = tr + 5000;
  for (let m = 50; m >= -1500; m -= 50) { tr += 5000; rough.watches[0].success(at(before(m), 77, tr, 10, 150)); }
  assert.deepEqual(entriesOf(rough), [['halt', 'Test Station', haltFrom, haltTo]]);

  // ---- Running past on a line 1.2 km from a station (out of its zone), with a tower's fix 850 m from it 2 s after
  // a GPS fix now and then: left out, as the GPS gave a finer fix in the last 30 s. The station is not written.
  const parallel = setup(stationFetcher([['PAR', 'Parallel Station', 28, 77 + east(1200)]]));
  parallel.elements.start.onclick();
  parallel.watches[0].success(fix(27.98, 100000, 15));
  await flush();
  for (let i = 1; i <= 60; i++) {
    const lat = 27.98 + i * 75 * metre, time = 100000 + i * 5000;
    parallel.watches[0].success(fix(lat, time, 15));
    if (i % 4 === 0) parallel.watches[0].success(at(lat, 77 + east(350), time + 2000, null, 300));
  }
  assert.deepEqual(kept(parallel), []);
  assert.equal(parallel.elements.speed.textContent, '54');

  // ---- Fixes finer than 100 m can jump too: two that came within the zone (900 m and 880 m from the station),
  // each between fixes out of it, were two visits, and the station was written as passed twice. Now the second joins
  // the first, and the closer of the two is kept.
  const jumpy = setup(stationFetcher([['PAR', 'Parallel Station', 28, 77 + east(1100)]]));
  jumpy.elements.start.onclick();
  jumpy.watches[0].success(fix(27.98, 100000, 15));
  await flush();
  const jumps = {};
  for (let i = 1; i <= 60; i++) {
    const lat = 27.98 + i * 75 * metre, time = 100000 + i * 5000;
    if (i === 26 || i === 30) {
      jumpy.watches[0].success(at(lat, 77 + east(i === 26 ? 200 : 220), time, 15, 60));
      jumps[i] = time;
    } else jumpy.watches[0].success(fix(lat, time, 15));
  }
  const jumped = kept(jumpy);
  assert.deepEqual(jumped.map(e => [e.id, e.type, e.t, e.kmh]), [['PAR', 'pass', jumps[30], 54]]);
  assert.ok(jumped[0].near < 900, String(jumped[0].near));

  // ---- addStation, case by case: an entry for the station written last (no other station since) within 30 minutes
  // of it joins that entry.
  const T = 1000000, station = {lat: 28, lon: 77};
  const tst = more => ({name: 'Test Station', id: 'TST', source: 'DataMeet + project fallback', ...more});
  const way = (m, more) => ({name: `On the way (${(m / 1000).toFixed(2)} km from Test Station)`, id: '', source: 'GPS', type: 'halt',
    way: true, lat: before(m), lon: 77, ...more});
  const joined = (log, entry) => {
    const app = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['trainlog', JSON.stringify(log)]]);
    app.context.addStation(entry, station);
    return kept(app);
  };
  // A pass after its pass: the closer is kept, its time and speed with it; a farther one changes nothing.
  assert.deepEqual(joined([tst({type: 'pass', t: T, near: 849})], tst({type: 'pass', t: T + 300000, near: 12, kmh: 36})),
    [tst({type: 'pass', t: T + 300000, near: 12, kmh: 36})]);
  assert.deepEqual(joined([tst({type: 'pass', t: T, near: 40, kmh: 60})], tst({type: 'pass', t: T + 60000, near: 849})),
    [tst({type: 'pass', t: T, near: 40, kmh: 60})]);
  // A halt after its pass takes the pass's place; the stop on the way between stays.
  const farStop = way(1290, {arr: T - 60000, dep: T + 600000});
  // With a stop on the way between, a closer pass goes after that stop, in the order of time; a farther one changes
  // nothing.
  assert.deepEqual(joined([tst({type: 'pass', t: T, near: 849}), farStop], tst({type: 'pass', t: T + 900000, near: 12, kmh: 36})),
    [farStop, tst({type: 'pass', t: T + 900000, near: 12, kmh: 36})]);
  assert.deepEqual(joined([tst({type: 'pass', t: T, near: 40, kmh: 60}), farStop], tst({type: 'pass', t: T + 900000, near: 849})),
    [tst({type: 'pass', t: T, near: 40, kmh: 60}), farStop]);
  assert.deepEqual(joined([tst({type: 'pass', t: T, near: 849}), farStop], tst({type: 'halt', arr: T + 900000, dep: T + 1000000, near: 30})),
    [farStop, tst({type: 'halt', arr: T + 900000, dep: T + 1000000, near: 30})]);
  // A pass after its halt, with a stop on the way between, 530 m from the station: one halt, to the end of that stop,
  // with both remarks.
  assert.deepEqual(joined([tst({type: 'halt', arr: T, dep: T + 94000, near: 501, remark: 'Loop ON'}),
    way(530, {arr: T + 102000, dep: T + 1200000, remark: 'Home Signal ON'})], tst({type: 'pass', t: T + 1200000, near: 558, kmh: 28})),
  [tst({type: 'halt', arr: T, dep: T + 1200000, near: 501, remark: 'Loop ON; Home Signal ON'})]);
  // A halt after its halt: one halt.
  assert.deepEqual(joined([tst({type: 'halt', arr: T, dep: T + 94000, near: 501})], tst({type: 'halt', arr: T + 102000, dep: T + 1200000, near: 480})),
    [tst({type: 'halt', arr: T, dep: T + 1200000, near: 480})]);
  // Written anew: after a stop on the way 1.2 km off (the train went away and came back), 40 minutes after its halt,
  // or with another station between.
  const away = [tst({type: 'halt', arr: T, dep: T + 94000, near: 60}), way(1200, {arr: T + 300000, dep: T + 400000})];
  assert.equal(joined(away, tst({type: 'halt', arr: T + 600000, dep: T + 700000, near: 50})).length, 3);
  assert.equal(joined([tst({type: 'halt', arr: T, dep: T + 94000, near: 60})], tst({type: 'pass', t: T + 94000 + 40 * 60000, near: 20})).length, 2);
  const other = {name: 'Other Station', id: 'OTH', source: 'OpenStreetMap', type: 'pass', t: T + 60000, near: 30};
  assert.equal(joined([tst({type: 'pass', t: T, near: 30}), other], tst({type: 'pass', t: T + 120000, near: 25})).length, 3);
};
