// A stop on the way is named from a station that is logged: with a route, the nearest of its ticked stations, however
// near one without its tick is (a route list has both the old line's stations and the ones on the line beside it, and
// the user ticks those of the line the train takes). So is the stop in progress, "Stopped now".
const {assert, setup, fix, flush, lineText, rowBox, rowName, stationFetcher, glide, entriesOf} = require('./helpers.cjs');

module.exports = async function wayNameChecks() {
  const STATIONS = [['STA', 'Start Station', 28, 77], ['PAR', 'Parallel Station', 28.05, 77], ['NEW', 'New Station', 28.06, 77],
    ['END', 'End Station', 28.1, 77]];
  // A journey on the route of these stations (ids), the ones in `off` without their tick, from `from` northwards.
  const journey = async ({ids = ['STA', 'PAR', 'NEW', 'END'], off = [], stations = STATIONS, osm = [], from = 28.03} = {}) => {
    const app = setup(stationFetcher(stations, osm));
    await flush();
    app.context.useRoute(ids.map(id => app.context.searchStations(id).find(s => s.id === id)), 'Test route');
    for (const id of off) {
      const box = rowBox(app.elements['route-list'].children[ids.indexOf(id)]);
      box.checked = false;
      box.onchange();
    }
    app.elements.start.onclick();
    app.watches[0].success(fix(from, 100000));
    return app;
  };
  const shown = app => app.elements['live-stop'].textContent.replace(/ — since .*/, '');
  // Stands 55 m before Parallel Station, 1.17 km before New Station, for 40 seconds.
  const BESIDE = [[28.045, 200000, 10], [28.0495, 250000, 0], [28.0495, 290000, 0]];
  const ON = [[28.0497, 300000, 5], [28.055, 360000, 10], [28.06, 420000, 10], [28.063, 450000, 10]];

  // ---- Parallel Station without its tick: the stop is on the way, 1.17 km from New Station, as it shows while the
  // train stands (in the clock too, and for "... is here") and as it is logged. Parallel Station is not in the log.
  const beside = await journey({off: ['PAR']});
  glide(beside, BESIDE);
  assert.equal(shown(beside), 'Stopped now: On the way (1.17 km from New Station)');
  assert.match(lineText(beside.elements['clock-log'].children[0]), /^▸ Stopped now: On the way \(1\.17 km from New Station\) · /);
  assert.equal(beside.elements['here-button'].textContent, 'New Station is here');
  glide(beside, ON);
  assert.deepEqual(entriesOf(beside), [['halt', 'On the way (1.17 km from New Station)', 250000, 300000], ['pass', 'New Station', 420000, null]]);
  // With its tick it is the station's halt, as before.
  const ticked = await journey();
  glide(ticked, BESIDE);
  assert.equal(shown(ticked), 'Stopped now: Parallel Station (PAR)');
  glide(ticked, ON);
  assert.deepEqual(entriesOf(ticked), [['halt', 'Parallel Station', 250000, 300000], ['pass', 'New Station', 420000, null]]);

  // ---- Its tick taken off while the train stands there: from then on the stop is on the way, and logged so. (A stop
  // is named as it is written, not as it began: so too one that was going on when the app was updated, below.)
  const unticked = await journey();
  glide(unticked, BESIDE);
  const itsBox = rowBox(unticked.elements['route-list'].children[1]);
  itsBox.checked = false;
  itsBox.onchange();
  glide(unticked, [[28.0495, 295000, 0]]);
  assert.equal(shown(unticked), 'Stopped now: On the way (1.17 km from New Station)');
  glide(unticked, ON);
  assert.deepEqual(entriesOf(unticked).map(e => e[1]), ['On the way (1.17 km from New Station)', 'New Station']);

  // ---- In a ticked station's own kilometre (0.83 km before New Station) and nearer to the other: it shows as it is
  // logged, from New Station.
  const inZone = await journey({off: ['PAR']});
  glide(inZone, [[28.045, 200000, 10], [28.0525, 250000, 0], [28.0525, 290000, 0]]);
  assert.equal(shown(inZone), 'Stopped now: On the way (0.83 km from New Station)');
  glide(inZone, [[28.053, 300000, 5], [28.06, 380000, 10], [28.075, 520000, 10]]);
  assert.deepEqual(entriesOf(inZone).map(e => e[1]), ['On the way (0.83 km from New Station)', 'New Station']);

  // ---- An OpenStreetMap twin of the unticked station, on the route with a tick of its own: ticked, so it names the
  // stop (the two are one station, watched by the catalog's, so with that one unticked neither is logged). With its
  // tick off too it does not.
  const TWIN = {ids: ['STA', 'PAR', 'OSM:1', 'NEW', 'END'], osm: [['OSM:1', 'Parallel Halt', 28.0496, 77, 'PAR']]};
  for (const [off, name] of [[['PAR'], 'On the way (0.01 km from Parallel Halt)'], [['PAR', 'OSM:1'], 'On the way (1.17 km from New Station)']]) {
    const twin = await journey({...TWIN, off});
    assert.equal(rowName(twin.elements['route-list'].children[2]), 'Parallel Halt');
    glide(twin, [...BESIDE, ...ON]);
    assert.deepEqual(entriesOf(twin).map(e => e[1]), [name, 'New Station']);
  }
  // Such a twin as the route's last ticked station: the journey still ends as the train halts at it.
  const twinEnd = await journey({ids: ['STA', 'NEW', 'END', 'OSM:2'], off: ['END'], osm: [['OSM:2', 'End Halt', 28.1002, 77, 'END']]});
  glide(twinEnd, [[28.06, 420000, 10], [28.095, 800000, 10], [28.1004, 860000, 0], [28.1004, 880000, 0]]);
  assert.equal(twinEnd.elements.status.textContent, 'Arrived at End Halt: the journey stopped by itself. Press Start to go on.');

  // ---- No station ticked: a stop on the way with no station named, and with its remark's dropdown while it lasts.
  const none = await journey({off: ['STA', 'PAR', 'NEW', 'END']});
  glide(none, BESIDE);
  assert.equal(shown(none), 'Stopped now: On the way');
  assert.deepEqual([none.elements['stop-remark'].hidden, none.elements['here-row'].hidden], [false, true]);
  glide(none, ON);
  assert.deepEqual(entriesOf(none), [['halt', 'On the way', 250000, 300000]]);

  // ---- The journey's end, reached beside a station without its tick: a slow train stands 380 m before End Station (a
  // halt at it, see SLOW_REACH) and 22 m from Yard Station. It has arrived at End Station.
  const yard = await journey({ids: ['STA', 'YRD', 'END'], off: ['YRD'], from: 28.09,
    stations: [['STA', 'Start Station', 28, 77], ['YRD', 'Yard Station', 28.0968, 77], ['END', 'End Station', 28.1, 77]]});
  glide(yard, [[28.095, 210000, 5], [28.0966, 240000, 0], [28.0966, 260000, 0]]);
  assert.equal(yard.elements.status.textContent, 'Arrived at End Station (END): the journey stopped by itself. Press Start to go on.');
  assert.deepEqual(entriesOf(yard), [['halt', 'End Station', 240000, 260000]]);

  // ---- A log written by an earlier version (up to 100207), which named a stop from the nearest station of the route,
  // its tick on or off: as the app opens with that route, stops named from a station without its tick are named from
  // the nearest with one, in the log and in the CSV. The others stay as they are: named from a ticked station, from
  // one not on the route, or by a version that did not keep where the stop was (no way, lat, lon).
  const way = (name, lat, arr) => ({name, id: '', source: 'GPS', type: 'halt', arr, dep: arr + 60000, way: true, lat, lon: 77});
  const WROTE = [way('On the way (0.06 km from Parallel Station)', 28.0495, 250000), way('On the way (0.83 km from New Station)', 28.0525, 400000),
    way('On the way (2.10 km from Other Station)', 28.07, 600000),
    {name: 'On the way (0.40 km from Parallel Station)', id: '', source: 'GPS', type: 'halt', arr: 800000, dep: 860000}];
  const renamed = ['On the way (1.17 km from New Station)', ...WROTE.slice(1).map(e => e.name)];
  const routeWithout = (...skip) => ['safar-route', JSON.stringify({route: ['STA', 'PAR', 'NEW', 'END'], skip, origin: {value: ''}, destination: {value: ''}, via: []})];
  const opened = async (...more) => {
    const app = setup(stationFetcher(STATIONS), [['trainlog', JSON.stringify(WROTE)], ...more]);
    await flush();
    return app;
  };
  const names = app => entriesOf(app).map(e => e[1]);
  const old = await opened(routeWithout('PAR'));
  assert.deepEqual(names(old), renamed);
  assert.deepEqual(old.elements.log.children.map(card => card.children[0].textContent), renamed.slice().reverse());
  assert.equal(old.context.logRows()[0][0], renamed[0]);
  // The same with the station list kept on the phone, and in a journey that was going on when the app was updated.
  const LISTS = ['safar-stations-v2', JSON.stringify({catalog: STATIONS, osm: []})];
  assert.deepEqual(names(await opened(LISTS, routeWithout('PAR'))), renamed);
  const goingOn = {mode: 'auto', route: ['STA', 'PAR', 'NEW', 'END'], skip: ['PAR'], state: {}, last: {lat: 28.07, lon: 77, t: 900000, acc: 10}};
  assert.deepEqual(names(await opened(LISTS, ['safar-active', JSON.stringify(goingOn)])), renamed);
  // The stop it was standing at then, which the version before had already named; by a much older one, which did not
  // keep where the stop was, it is named from no station.
  for (const [place, name] of [[{lat: 28.0495, lon: 77}, 'On the way (1.17 km from New Station)'], [{}, 'On the way']]) {
    const standing = setup(stationFetcher(STATIONS), [LISTS, ['safar-active', JSON.stringify({...goingOn, last: {lat: 28.0495, lon: 77, t: 290000, acc: 10},
      openStop: {start: 250000, moved: true, near: 'Parallel Station', d: 56, still: true, ...place}})]]);
    await flush();
    glide(standing, ON);
    assert.deepEqual(names(standing), [name, 'New Station']);
  }
  // Left as they are: with that station's tick on, with none ticked to name them from, and with no route.
  for (const kept of [[routeWithout()], [routeWithout('STA', 'PAR', 'NEW', 'END')], []])
    assert.deepEqual(names(await opened(...kept)), WROTE.map(e => e.name));

  // ---- With no route every station is logged, and the nearest of all names the stop.
  const free = setup(stationFetcher(STATIONS));
  free.elements.start.onclick();
  free.watches[0].success(fix(28.03, 100000));
  await flush();
  glide(free, [[28.036, 200000, 10], [28.0375, 250000, 0], [28.0375, 290000, 0]]);
  assert.equal(shown(free), 'Stopped now: On the way (1.39 km from Parallel Station)');
};
