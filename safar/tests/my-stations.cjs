// Stations the user adds, routes made by hand, station locations, the file for another phone, and "<station> is here".
const {assert, html, setup, rowName, fix, flush, stationFetcher, glide, entriesOf} = require('./helpers.cjs');

module.exports = async () => {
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

  // ---- Move them to another phone: "Save to a file" puts the station locations changed, the user's own stations and
  // routes in one JSON file in the Download folder; "Load from a file" on another phone takes them in, adding to what
  // is there (the same station or the same route name replaced), all or nothing.
  {
    const savedFiles = [];
    const capacitor = {isNativePlatform: () => true,
      Plugins: {SafarFiles: {saveText: async options => { savedFiles.push(options); return {saved: true, name: options.name}; }}}};
    const from = setup(stationFetcher([['TST', 'Test Station', 28, 77], ['NXT', 'Next Station', 28.1, 77]]), [
      ['safar-station-places', JSON.stringify({TST: {lat: 28.02, lon: 77.01}})],
      ['safar-my-stations', JSON.stringify([{id: 'MY:a', name: 'Own Halt', code: 'OWN', lat: 28.3, lon: 77}])],
      ['safar-my-routes', JSON.stringify([{name: 'Home run', ids: ['TST', 'MY:a']}])]
    ], capacitor);
    await flush();
    from.elements['places-export'].onclick();
    await flush();
    assert.equal(savedFiles.length, 1);
    assert.match(savedFiles[0].name, /^safar-saathi-stations-\d{4}-\d\d-\d\d-\d{4}\.json$/);
    assert.equal(savedFiles[0].mimeType, 'application/json');
    assert.equal(from.elements['places-file-status'].textContent, `Saved to Download: ${savedFiles[0].name}`);
    const file = JSON.parse(savedFiles[0].text);
    assert.equal(file.app, 'safar-saathi-stations');
    assert.deepEqual(file.places, {TST: {lat: 28.02, lon: 77.01}});
    assert.deepEqual(file.myStations, [{id: 'MY:a', name: 'Own Halt', code: 'OWN', lat: 28.3, lon: 77}]);
    assert.deepEqual(file.myRoutes, [{name: 'Home run', ids: ['TST', 'MY:a']}]);

    // Nothing to save on a phone with none of it.
    const empty = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [], capacitor);
    await flush();
    empty.elements['places-export'].onclick();
    await flush();
    assert.equal(savedFiles.length, 1);
    assert.match(empty.elements['places-file-status'].textContent, /^Nothing to save yet/);

    // The other phone has a route of the same name and a station of its own: the file's route replaces the route,
    // and its own station stays.
    const to = setup(stationFetcher([['TST', 'Test Station', 28, 77], ['NXT', 'Next Station', 28.1, 77]]), [
      ['safar-my-stations', JSON.stringify([{id: 'MY:b', name: 'Other Halt', lat: 28.4, lon: 77}])],
      ['safar-my-routes', JSON.stringify([{name: 'Home run', ids: ['NXT', 'TST']}, {name: 'Other', ids: ['TST', 'NXT']}])]
    ], capacitor);
    await flush();
    const status = () => to.elements['places-file-status'].textContent;
    const load = async text => {
      to.elements['places-file'].files = [{text: async () => text}];
      to.elements['places-file'].value = 'C:\\fakepath\\file.json';
      await to.elements['places-file'].onchange();
      assert.equal(to.elements['places-file'].value, '');
    };
    to.elements['places-import'].onclick();
    await load('not json');
    assert.equal(status(), 'This is not a file made by "Save to a file".');
    await load(JSON.stringify({app: 'safar-saathi-stations', places: {X: {lat: 0, lon: 0}}, myStations: [{id: 'bad'}], myRoutes: 'no'}));
    assert.equal(status(), 'The file has no station locations, stations or routes in it.');
    // A full storage: nothing loaded, and what was there stays.
    const setItem = to.context.localStorage.setItem, before = [...to.store];
    let writes = 0;
    to.context.localStorage.setItem = (k, v) => { if (++writes === 2) throw new Error('QuotaExceededError'); setItem(k, v); };
    await load(savedFiles[0].text);
    to.context.localStorage.setItem = setItem;
    assert.equal(status(), 'Not loaded: the phone has no room for it.');
    assert.deepEqual([...to.store], before);
    // Loaded.
    await load(savedFiles[0].text);
    assert.equal(status(), 'Loaded 1 station location, 1 station of your own and 1 route.');
    assert.deepEqual(JSON.parse(to.store.get('safar-station-places')), {TST: {lat: 28.02, lon: 77.01}});
    assert.deepEqual(JSON.parse(to.store.get('safar-my-stations')).map(s => s.id), ['MY:b', 'MY:a']);
    assert.deepEqual(JSON.parse(to.store.get('safar-my-routes')),
      [{name: 'Other', ids: ['TST', 'NXT']}, {name: 'Home run', ids: ['TST', 'MY:a']}]);
    // At once in use: the station's new place, the station of the file in search and in the lists of the pages.
    to.elements['places-station'].value = 'TST';
    to.elements['places-station'].oninput();
    to.elements['places-station-options'].children[0].onclick();
    assert.match(to.elements['places-chosen'].textContent, /Set by you: 28\.02000, 77\.01000\./);
    to.elements['places-station'].value = 'OWN';
    to.elements['places-station'].oninput();
    assert.ok(to.elements['places-station-options'].children.some(option => /Own Halt/.test(option.textContent)));
    assert.deepEqual(to.elements['mine-list'].children.map(li => li.children[0].textContent),
      ['Other Halt · 28.40000, 77.00000', 'Own Halt (OWN) · 28.30000, 77.00000']);
    assert.deepEqual(to.elements['my-routes'].children.map(li => li.children[0].textContent), ['Other · 2 stations', 'Home run · 2 stations']);
    // Not while a journey is being recorded.
    to.elements.start.onclick();
    await load(savedFiles[0].text);
    assert.equal(status(), 'Press Stop before loading a file.');

    // The same two buttons (import and export) are on My stations and routes, where one's own stations and routes
    // are made; each page says what happened under its own buttons.
    const mineCard = html.match(/<section class="page" id="page-mine"[\s\S]*?<\/section>/)[0];
    assert.match(mineCard, /<b>Import and export<\/b>[\s\S]*id="mine-export"[^>]*>Save to a file<[\s\S]*id="mine-import"[^>]*>Load from a file<[\s\S]*id="mine-file" type="file"/);
    const saves = savedFiles.length;
    from.context.document.getElementById('mine-export').onclick();
    await flush();
    assert.equal(savedFiles.length, saves + 1);
    assert.equal(from.elements['mine-file-status'].textContent, `Saved to Download: ${savedFiles[saves].name}`);
    assert.deepEqual(JSON.parse(savedFiles[saves].text).myRoutes, [{name: 'Home run', ids: ['TST', 'MY:a']}]);
    const other = setup(stationFetcher([['TST', 'Test Station', 28, 77], ['NXT', 'Next Station', 28.1, 77]]), [], capacitor);
    await flush();
    const mineFile = other.context.document.getElementById('mine-file');
    let picked = 0;
    mineFile.click = () => { picked++; };
    other.context.document.getElementById('mine-import').onclick();
    assert.equal(picked, 1);
    mineFile.files = [{text: async () => savedFiles[0].text}];
    mineFile.value = 'C:\\fakepath\\file.json';
    await mineFile.onchange();
    assert.equal(mineFile.value, '');
    assert.equal(other.elements['mine-file-status'].textContent, 'Loaded 1 station location, 1 station of your own and 1 route.');
    assert.equal(other.context.document.getElementById('places-file-status').textContent, '');
    assert.deepEqual(other.elements['my-routes'].children.map(li => li.children[0].textContent), ['Home run · 2 stations']);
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
    // A fix of ±150 m while the train stands is left out (weak-gps.cjs): the station goes where the last fine fix put
    // the phone, a second before it, not where the rough one says.
    const {app: poor, el: p, kept: poorKept} = await standing();
    poor.watches[0].success(fix(28.0042, at(161000), 0, 150));
    p('here-button').onclick();
    assert.equal(p('here-status').textContent, 'Test Station (TST) is now here (±10 m).');
    assert.deepEqual(poorKept(), {TST: {lat: 28.0032, lon: 77}});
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
};
