// Where stations stand, a slow train's station, mail or goods, and routes: found, via stations, ticks, the two screens.
const {fs, assert, SAFAR, html, setup, rowName, lineText, clockTime, rowBox, fix, flush, stationFetcher, read, glide, entriesOf,
  LOG_HEAD, csvParts} = require('./helpers.cjs');

module.exports = async () => {
  const database = JSON.parse(fs.readFileSync(require('path').join(SAFAR, 'stations.json'), 'utf8'));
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
  const links = JSON.parse(fs.readFileSync(require('path').join(SAFAR, 'edges.json'), 'utf8'));
  const rowOf = new Map(database.map(row => [row[0], row]));
  assert.deepEqual(links.filter(([a, b, length]) => rowOf.has(a) && rowOf.has(b)
    && Math.abs(length - straight(rowOf.get(a).slice(2), rowOf.get(b).slice(2))) > 0.002), []);
  // And no station is left on top of a differently named one while OpenStreetMap has it, under its code and name,
  // more than a kilometre away and on its line.
  const mapped = new Map();
  for (const row of JSON.parse(fs.readFileSync(require('path').join(SAFAR, 'osm-stations.json'), 'utf8')))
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
  // And one that a user who travels the line found wrong: DataMeet had Chiraila Pauthu (CPBH) 1.2 km west of the
  // station. It stands where OpenStreetMap has it, on its line between Son Nagar and Anugraha Narayan Road.
  assert.ok(straight(placeOf('CPBH'), [24.8618, 84.2806]) < 0.05, 'CPBH stands where OpenStreetMap has it');
  assert.ok((straight(placeOf('SEB'), placeOf('CPBH')) + straight(placeOf('CPBH'), placeOf('AUBR')))
    / straight(placeOf('SEB'), placeOf('AUBR')) < 1.05, 'CPBH is on its line, between SEB and AUBR');
  // Wherever a third source could tell, OSM was the one that was right (Wikidata 100 times to DataMeet's twice; that
  // user 3 times out of 3). So of the rest that disagreed by more than a kilometre, 655 stand where OSM has them, when
  // its spot has the same name, lies on the track, in its line's order and on no other station: Bagahabishunpur and
  // Barkisalaiya where the user put them (36 m and 31 m from OSM's spot; DataMeet had Barkisalaiya 7.6 km off),
  // Petlad Junction 14.7 km off and 336 m from the track, Murthiha 19.9 km off.
  for (const [code, lat, lon] of [['BCJ', 24.8231, 84.2134], ['BSYA', 24.7163, 84.1383], ['PTD', 22.4857, 72.8017],
    ['MUH', 28.1825, 81.2720]])
    assert.ok(straight(placeOf(code), [lat, lon]) < 0.05, `${code} stands where OpenStreetMap has it`);
  // Every station moved from DataMeet's place is written down with that place and why, and the credits count them.
  const moved = JSON.parse(fs.readFileSync(require('path').join(SAFAR, '..', 'irsd', 'osm', 'moved-stations.json'), 'utf8')).stations;
  assert.deepEqual(moved.filter(m => !rowOf.has(m.code) || straight(placeOf(m.code), m.to) > 0.001
    || Math.abs(straight(m.from, m.to) - m.km) > 0.01).map(m => m.code), []);
  assert.equal(new Set(moved.map(m => m.code)).size, moved.length);
  assert.ok(html.includes(`with ${moved.length} positions taken from OpenStreetMap`), 'the credits count the moved stations');
  for (const group of [['ABW', 'DHH', 'FLM', 'NGTG', 'BXT'], ['COB', 'DWT', 'VTG']])
    for (const [n, a] of group.entries()) for (const b of group.slice(n + 1))
      assert.ok(straight(placeOf(a), placeOf(b)) > 1, `${a} and ${b} no longer share a spot`);
  // OpenStreetMap's list holds only places where trains stop. OSM maps bus stands, ferry ghats, taxi stands and
  // ropeways as public-transport stations too; 3,486 of them were in the list, and passing near one logged it as a
  // station. A public-transport station on a track stays (OSM has some railway stations mapped only that way).
  const osmList = JSON.parse(fs.readFileSync(require('path').join(SAFAR, 'osm-stations.json'), 'utf8'));
  const osmIds = new Set(osmList.map(row => row[0]));
  assert.equal(osmList.length, 3482);
  for (const [id, what] of [['OSM:306104406', "Chennai's bus terminus"], ['OSM:6868662856', "Karimnagar's bus station"],
    ['OSM:13280854188', 'a boat jetty in Kerala']]) assert.ok(!osmIds.has(id), `${what} is not a station`);
  assert.ok(osmIds.has('OSM:2064788425') && osmIds.has('OSM:718549318'), 'stations mapped only as public transport on a track stay');
  // Nor does it hold OSM stations that carry a code but stand away from that station, out of the line's order where
  // the catalog has it in order: OSM had Kumahu and Khurmabad Road swapped, 11 km apart on the Grand Chord.
  const misplaced = JSON.parse(fs.readFileSync(require('path').join(SAFAR, '..', 'irsd', 'osm', 'misplaced-stations.json'), 'utf8'));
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
  // Off the chosen route the tracker keeps going, and the next station is the route's next one ahead in the
  // direction of travel (below, with the train on a bend); with none of them ahead it says so.
  assert.equal(routed.elements.next.textContent, 'Next station: off the route, and none of its stations within 80 km in this direction.');
  assert.equal(lineText(routed.elements['clock-next']), 'Next: off the route, none of its stations ahead.');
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

  // ---- A slow train's station reaches 700 m either side. Under 20 km/h, a stop up to 700 m before or after a
  // station is a halt at that station: before it the train is coming in (and slowing); after it, only if it stayed
  // under 20 km/h from its closest point to the stop. Passed at 60 km/h and stopped 355 m on, it is a stop on the way
  // as before. (Speeds in m/s: 4 is 14.4 km/h, 16.7 is 60 km/h; 0.001 degree of latitude is 111 m.)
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
  glide(slowPast, [[28.0035, 210000, 2], [28.004, 215000, 4], [28.0058, 260000, 4]]);
  assert.equal(slowPast.store.get('trainlog'), undefined);       // still slow within 700 m (645 m on): it may yet stop
  glide(slowPast, [[28.0065, 280000, 5]]);                        // 723 m on: written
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
    [28.0035, 230000, 4], [28.005, 240000, 5], [28.007, 250000, 6]]);
  assert.deepEqual(entriesOf(comingIn), [['halt', 'Test Station', 120000, 190000]]);
  // Slow, and stopped 600 m on: within 700 m, the station's halt (with 500 m, up to version 100165, a stop on the way).
  const slowFar = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.995, 100000, 4], [28, 110000, 4], [28.003, 120000, 4],
    [28.0054, 130000, 0.3], [28.0054, 150000, 0], [28.0054, 190000, 0], [28.006, 200000, 2], [28.008, 210000, 5]]);
  assert.deepEqual(entriesOf(slowFar), [['halt', 'Test Station', 130000, 200000]]);
  // Slow, but stopped 800 m on: farther than 700 m, so a stop on the way as before.
  const slowBeyond = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.995, 100000, 4], [28, 110000, 4], [28.004, 120000, 4],
    [28.0072, 130000, 0.3], [28.0072, 150000, 0], [28.0072, 190000, 0], [28.0078, 200000, 2], [28.0098, 210000, 5]]);
  assert.deepEqual(entriesOf(slowBeyond).sort(), [['halt', 'On the way (0.80 km from Test Station)', 130000, 200000], ['pass', 'Test Station', 110000, null]].sort());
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
    [28.0036, 130000, 0.3], [28.0036, 150000, 0], [28.0036, 170000, 0], [28.004, 180000, 2], [28.006, 190000, 5], [28.0075, 200000, 6]]);
  assert.deepEqual(entriesOf(thenStopped), [['halt', 'Test Station', 130000, 180000]]);
  // The stop belongs to the station ahead (278 m before Bravo, 556 m past Alpha), and Alpha, behind, is written
  // first: Alpha is passed and leaves the stop to Bravo, whose halt it is.
  const aheadOwns = await slowTrip([['AAA', 'Alpha', 28, 77], ['BBB', 'Bravo', 28.0075, 77]], [[27.995, 100000, 4], [28, 110000, 4],
    [28.003, 120000, 4], [28.005, 130000, 0.3], [28.005, 150000, 0], [28.005, 170000, 0], [28.0055, 180000, 2], [28.0075, 190000, 4],
    [28.01, 200000, 8], [28.014, 210000, 10]]);
  assert.deepEqual(entriesOf(aheadOwns), [['pass', 'Alpha', 110000, null], ['halt', 'Bravo', 130000, 180000]]);
  // Halted at the station, then standing there while the GPS wanders: the position 400 m off, and speeds over
  // 20 km/h in between (as at Rafiganj, where a train that stood from 18:16 to 18:34 got a halt to 18:22 and two
  // stops on the way 0.40 km off). Once the train has halted at a station, a stop within 700 m of it is its halt for
  // the rest of the visit, whatever the speed in between; the visit waits until the train is 700 m away.
  // It came in braking, nearest the station point at 22 km/h, so only its halt there makes the station span 700 m.
  const stoodOn = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.99, 100000, 12], [27.995, 110000, 8], [27.9996, 120000, 6],
    [27.9996, 130000, 0], [27.9996, 400000, 0], [27.9996, 410000, 6], [28.0036, 420000, 0], [28.0036, 440000, 0], [28.0036, 600000, 0],
    [27.9996, 610000, 5], [28.0036, 620000, 0], [28.0036, 640000, 0], [28.0036, 1000000, 0]]);
  assert.match(stoodOn.elements['live-stop'].textContent, /^Stopped now: Test Station \(TST\) — since /);
  glide(stoodOn, [[28.0036, 1010000, 5], [28.0044, 1020000, 8], [28.006, 1030000, 10]]);
  assert.equal(stoodOn.store.get('trainlog'), undefined);
  glide(stoodOn, [[28.0075, 1040000, 10]]);
  assert.deepEqual(entriesOf(stoodOn), [['halt', 'Test Station', 130000, 1010000]]);
  // Its halt as a slow train's station (355 m on) counts the same: a reading of 25 km/h, then a stop 420 m on, is the
  // same halt.
  const slowThenStood = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.995, 100000, 4], [27.999, 110000, 4], [28, 120000, 4],
    [28.002, 130000, 4], [28.0032, 140000, 0.3], [28.0032, 160000, 0], [28.0032, 200000, 0], [28.0034, 205000, 7], [28.0038, 210000, 0.3],
    [28.0038, 230000, 0], [28.0038, 300000, 0], [28.004, 310000, 2], [28.0044, 320000, 4], [28.006, 330000, 8], [28.0075, 340000, 9]]);
  assert.deepEqual(entriesOf(slowThenStood), [['halt', 'Test Station', 140000, 310000]]);
  // Halted at the station, then stopped 650 m on: within 700 m, the same halt.
  const haltedNear = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.99, 100000, 12], [27.9996, 110000, 3], [27.9996, 120000, 0],
    [27.9996, 200000, 0], [28.002, 210000, 8], [28.0058, 220000, 0.3], [28.0058, 240000, 0], [28.0058, 300000, 0], [28.006, 310000, 2],
    [28.008, 320000, 5]]);
  assert.deepEqual(entriesOf(haltedNear), [['halt', 'Test Station', 120000, 310000]]);
  // Halted at the station, then stopped 800 m on: past 700 m, a stop on the way as before.
  const haltedFar = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.99, 100000, 12], [27.9996, 110000, 3], [27.9996, 120000, 0],
    [27.9996, 200000, 0], [28.002, 210000, 8], [28.0072, 220000, 0.3], [28.0072, 240000, 0], [28.0072, 300000, 0], [28.0078, 310000, 2],
    [28.0098, 320000, 5]]);
  assert.deepEqual(entriesOf(haltedFar).sort(), [['halt', 'On the way (0.80 km from Test Station)', 220000, 310000], ['halt', 'Test Station', 120000, 210000]]);

  // "Up to N km/h on the way" runs from the entry before in time, not the one written before it: the station passed
  // at 60 km/h is written after the stop 355 m on, though the stop came later. The log and the clock's log, the latest
  // on top, and the CSV, the earliest first (log-order.cjs).
  const upTo = text => (/up to (\d+) km\/h on the way/.exec(text) || [])[1] ?? null;
  assert.deepEqual(fastPast.elements.log.children.map(card => upTo(card.children[1].textContent)), ['29', '60']);
  fastPast.elements['clock-full'].onclick();
  fastPast.elements['clock-log'].onclick();
  assert.deepEqual(fastPast.elements['clock-log'].children.slice(1).map(row => upTo(lineText(row))), ['29', '60']);
  const topColumn = LOG_HEAD.split(',').indexOf('Top speed on the way (km/h)');
  assert.deepEqual(csvParts(fastPast.context.logCsv()).rows.map(row => row.split(',')[topColumn]), ['60', '29']);

  // ---- A fix without a speed of its own (from Wi-Fi or mobile towers, or a phone that gives none): its speed is worked
  // out from the distance from the fix before it when both are within 50 m, shown on the dial and recorded, as up to
  // version 100134. (Version 100136 took the GPS receiver's reading only and left such fixes out while the GPS gave
  // fixes: the speed came late.)
  const worked = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.98, 100000, null], [27.982, 110000, null], [27.984, 120000, null]]);
  assert.equal(worked.elements.speed.textContent, '80');            // 222 m in 10 s
  worked.context.speedTick();
  assert.match(worked.elements['speed-summary'].textContent, /^Speed: top 80 km\/h/);
  // Right after a GPS fix, a fix without a speed is taken too: for the place and the speed.
  glide(worked, [[27.986, 130000, 22.2]]);
  worked.watches[0].success(fix(27.9865, 135000, null, 50));
  assert.match(worked.elements.status.textContent, /^Location found \(±50 m\)/);
  assert.equal(worked.elements.speed.textContent, '40');            // 56 m in 5 s

  // In a tunnel the GPS gives no fixes; the phone gives mobile-tower fixes without a speed instead, hundreds of
  // metres out and often from one place again and again. A speed worked out from them read 0 km/h at 50 km/h (and
  // 592 km/h for the jump into the tunnel). For 30 s after the last GPS fix they are left out (weak-gps.cjs), so the
  // dial keeps its reading; then the dial shows — for them, and they start no stop, nor does a silence between two
  // of them, so no halt is logged in the tunnel. Out of it, the GPS speed shows again.
  const tunnel = await slowTrip([['TST', 'Test Station', 28.2, 77]], [[27.95, 100000, 14], [27.9513, 110000, 14], [27.9526, 120000, 14]]);
  assert.equal(tunnel.elements.speed.textContent, '50');
  tunnel.watches[0].success(fix(27.96, 125000, null, 300));          // 823 m on in 5 s: left out
  assert.equal(tunnel.elements.speed.textContent, '50');
  assert.match(tunnel.elements.status.textContent, /^Location found \(±10 m\)/);
  for (let t = 130000; t <= 165000; t += 5000) tunnel.watches[0].success(fix(27.96, t, null, 300));
  assert.equal(tunnel.elements.speed.textContent, '—');               // taken from 155000 on, 35 s after the GPS
  assert.match(tunnel.elements.status.textContent, /^Location found \(±300 m\)/);
  assert.equal(tunnel.elements['live-stop'].hidden, true);
  tunnel.watches[0].success(fix(27.96, 185000, null, 300));          // the same place after 20 s of silence
  assert.equal(tunnel.elements['live-stop'].hidden, true);
  glide(tunnel, [[27.9636, 200000, 14], [27.9649, 210000, 14]]);
  assert.equal(tunnel.elements.speed.textContent, '50');
  assert.deepEqual(entriesOf(tunnel), []);
  tunnel.context.speedTick();
  assert.match(tunnel.elements['speed-summary'].textContent, /^Speed: top 50 km\/h/);
  // Standing still with fixes without a speed that are within 50 m is still a halt: their speed is worked out as 0.
  const sharpStand = await slowTrip([['TST', 'Test Station', 28, 77]], [[27.998, 100000, 4], [27.9984, 110000, null],
    [27.9988, 115000, null], [27.9988, 120000, null], [27.9988, 130000, null], [27.9988, 140000, null], [27.9995, 150000, 5],
    [28.01, 160000, 10]]);
  assert.deepEqual(entriesOf(sharpStand), [['halt', 'Test Station', 120000, 150000]]);

  // ---- Mail or goods train. A goods train counts as stopped only at 0 km/h, as the speed dial shows it (below
  // 0.5 km/h), and moves off at 2.7 km/h; a mail train as before (below 5 km/h, moving off at 2.7 km/h once it has
  // stood still). The choice is kept on the phone.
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
  // Crawling at 1.8 km/h for 25 s a goods train is still moving: it passes. Standing at 0 km/h for 25 s (or at
  // 0.4 km/h, which the dial shows as 0) is its halt, and a reading of 1.8 km/h while it stands does not cut the halt
  // in two. A fix every 10 seconds: a longer silence from one place would be taken for standing still.
  const goodsTrip = (...middle) => typedTrip('goods', [[27.995, 100000, 4], ...middle, [28, 135000, 4], [28.01, 145000, 10]]);
  assert.deepEqual(entriesOf(await goodsTrip([27.99985, 110000, 0.5], [27.99994, 120000, 0.5], [28.00003, 130000, 0.5])),
    [['pass', 'Test Station', 135000, null]]);
  const standing = speeds => goodsTrip(...speeds.map((speed, i) => [27.9999, 110000 + i * 10000, speed]));
  assert.deepEqual(entriesOf(await standing([0, 0, 0])), [['halt', 'Test Station', 110000, 135000]]);
  assert.deepEqual(entriesOf(await standing([0.11, 0.11, 0.11])), [['halt', 'Test Station', 110000, 135000]]);
  assert.deepEqual(entriesOf(await standing([0, 0.5, 0])), [['halt', 'Test Station', 110000, 135000]]);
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
  // Switched to goods just after a mail train moved off from a standstill (at 2.9 km/h, under 5 km/h): a crawl at
  // 1.8 km/h is no stop for the goods train.
  const movedOff = await typedTrip('mail', [[27.99, 100000, 10], [27.993, 110000, 0], [27.993, 120000, 0], [27.993, 130000, 0],
    [27.9931, 135000, 0.8]]);
  movedOff.elements['train-goods'].onclick();
  glide(movedOff, [[27.9932, 140000, 0.5], [27.9933, 150000, 0.5], [27.9934, 160000, 0.5], [27.9935, 170000, 0.5],
    [28, 180000, 10], [28.01, 190000, 10]]);
  assert.deepEqual(entriesOf(movedOff), [['halt', 'On the way (0.78 km from Test Station)', 110000, 135000], ['pass', 'Test Station', 180000, null]]);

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
  const readJson = name => JSON.parse(fs.readFileSync(require('path').join(SAFAR, name), 'utf8'));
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

  // ---- A station the network joins to one neighbour only. Middle is linked to Alpha, not to Beta, and the link from
  // Alpha to Beta goes past it: the route from Alpha to Beta left it out (Barkisalaiya, between Ankorha and Nabinagar
  // Road). track-links.json has the links that were wanting, found along OpenStreetMap's track, and with them the
  // route has it; from Middle it goes straight on to Beta, not back by Alpha. Cabin has no link in the other two
  // files and lies on the line between Beta and Gamma: a track link of its own, to a yard, leaves it on that route.
  const oneSided = stationFetcher([['A', 'Alpha', 28, 77], ['M', 'Middle', 28.05, 77.001], ['B', 'Beta', 28.1, 77],
    ['K', 'Cabin', 28.15, 77.0003], ['Y', 'Yard', 28.15, 77.03], ['D', 'Bend', 28.15, 77.05], ['C', 'Gamma', 28.2, 77]]);
  const oneSidedRoute = async (from, to, trackLinks, passing) => {
    const app = setup(async url => url === 'edges.json'
      ? {ok: true, json: async () => [['A', 'B', 11.12], ['A', 'M', 5.56], ['B', 'C', 11.12]]}
      : url === 'osm-station-routes.json' ? {ok: true, json: async () => ({schema_version: 1, edges: []})}
      : url === 'track-links.json' ? {ok: !!trackLinks, status: 404, json: async () => ({schema_version: 1, edges: trackLinks, passing})}
      : oneSided(url));
    await flush();
    app.elements.origin.value = from;
    app.elements.destination.value = to;
    await app.elements['find-route'].onclick();
    return app.elements['route-list'].children.map(rowName);
  };
  const trackLinks = [['M', 'B', 5561], ['K', 'Y', 2920]];
  assert.deepEqual(await oneSidedRoute('A', 'C', trackLinks),
    ['Alpha (A)', 'Middle (M)', 'Beta (B)', 'Cabin (K)', 'Gamma (C)']);
  assert.deepEqual(await oneSidedRoute('M', 'B', trackLinks), ['Middle (M)', 'Beta (B)']);
  // Bend is on the track from Beta to Gamma, but the line goes a long way round to it, longer than the link between
  // the two says: that link is one that passes a station by (the file says so), and gives way to the two by Bend.
  assert.deepEqual(await oneSidedRoute('A', 'C', [...trackLinks, ['B', 'D', 7440], ['D', 'C', 7440]], [['B', 'C'], ['A', 'B']]),
    ['Alpha (A)', 'Middle (M)', 'Beta (B)', 'Bend (D)', 'Gamma (C)']);
  // Without the file (it did not load) the other two still make the route.
  assert.deepEqual(await oneSidedRoute('A', 'B', null), ['Alpha (A)', 'Beta (B)']);

  // The same on the real data: Mughal Sarai to Barwadih goes by Barkisalaiya, and other routes by the stations that
  // were left out the same way, each between its two neighbours.
  const realRoute = async (from, to) => {
    const app = setup(async url => ({ok: true, json: async () => read(url)}));
    await flush();
    app.elements.origin.value = from;
    app.elements.destination.value = to;
    await app.elements['find-route'].onclick();
    return app.elements['route-list'].children.map(rowName).map(name => name.match(/\(([^)]+)\)$/)?.[1] || name);
  };
  const trackFile = read('track-links.json'), everyStation = new Map([...database, ...readJson('osm-stations.json').map(row => [row[0], row[1], row[2], row[3]])]
    .map(row => [row[0], row]));
  const linkKey = (a, b) => [a, b].sort().join(' ');
  const oldLinks = new Set([...readJson('edges.json'), ...readJson('osm-station-routes.json').edges].map(([a, b]) => linkKey(a, b)));
  // Each of its links joins two stations of the lists, as far apart as the link says; each link it takes away is one
  // the other files have, and there is still a way between its two stations, by one or more others and hardly longer.
  assert.deepEqual(trackFile.edges.filter(([a, b, metres]) => !everyStation.has(a) || !everyStation.has(b)
    || Math.abs(metres / 1000 - straight(everyStation.get(a).slice(2), everyStation.get(b).slice(2))) > 0.02), []);
  assert.ok(trackFile.edges.length > 2000 && trackFile.passing.length > 1500);
  assert.deepEqual(trackFile.passing.filter(([a, b]) => !oldLinks.has(linkKey(a, b))), []);
  const network = setup(async url => ({ok: true, json: async () => read(url)}));
  await flush();
  const graph = await network.context.getGraph();
  assert.deepEqual(trackFile.passing.filter(([a, b]) => {
    const way = network.context.shortestRoute(graph, a, b);
    const metres = way ? way.slice(1).reduce((sum, id, i) => sum + graph.get(way[i]).get(id), 0) : Infinity;
    return !way || way.length < 3 || metres > 2000 * straight(everyStation.get(a).slice(2), everyStation.get(b).slice(2)) + 300;
  }), []);
  for (const [from, to, ...parts] of [['DDU', 'BRWD', 'ANH BSYA NBG'], ['BRWD', 'DDU', 'NBG BSYA ANH'], ['BSYA', 'BRWD', 'BSYA NBG'],
    ['GAYA', 'KQR', 'GAYA SICY MPO', 'GAP YGM BSCP NGY DLW LBZ GJD'], ['KQR', 'GMO', 'DSME CBH KSHR HZD GRBH CCK KRMB CDB CEME PNME'], ['GAYA', 'PNBE', 'PFT JTDM PPN'], ['PNBE', 'KIUL', 'PNC DDGJ BKG', 'KOO MJM SMBH']]) {
    const codes = ` ${(await realRoute(from, to)).join(' ')} `;
    for (const part of parts) assert.ok(codes.includes(` ${part} `), `${from} to ${to} goes by ${part}: ${codes}`);
  }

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
  // On the other way along the Grand Chord, from Son Nagar to Anugraha Narayan Road, past Chiraila Pauthu where it
  // really is. It is logged as CHIRAILA (CPBH) when the train is there. At DataMeet's place, 1.2 km before it, a
  // route logged it 46 seconds early, and without a route OSM's own Chirailla Pauthu (then more than a kilometre off,
  // so another station) was logged in its place, without the code.
  for (const withRoute of [true, false]) {
    const chord = setup(async url => ({ok: url in realFiles, json: async () => realFiles[url]}));
    await flush();
    const line = ['SEB', 'CPBH', 'AUBR'];
    if (withRoute) {
      chord.elements.origin.value = 'SEB';
      chord.elements.destination.value = 'AUBR';
      await chord.elements['find-route'].onclick();
      assert.deepEqual(chord.elements['route-list'].children.map(rowName).map(name => name.match(/\(([^)]+)\)$/)?.[1]), line);
    }
    chord.elements.start.onclick();
    const [sonNagar, chiraila, anugraha] = line.map(placeOf), real = [24.8617611, 84.2805557];
    let when = 1000000, closest = null;
    for (const [from, to] of [[toward(sonNagar, real, -0.2), sonNagar], [sonNagar, real], [real, anugraha], [anugraha, toward(real, anugraha, 1.2)]]) {
      const steps = Math.max(1, Math.round(straight(from, to) / 0.05));
      for (let step = 0; step < steps; step++, when += 2000) {
        const [latitude, longitude] = toward(from, to, step / steps);
        if (straight([latitude, longitude], real) < 0.03) closest ??= when;
        chord.watches[0].success({coords: {latitude, longitude, accuracy: 10, speed: 25}, timestamp: when});
      }
    }
    const what = withRoute ? 'with a route' : 'without a route';
    const chordLog = JSON.parse(chord.store.get('trainlog'));
    assert.deepEqual(chordLog.map(entry => entry.id), line, what);
    assert.ok(straight(chiraila, real) < 0.05, `${what}: CPBH is watched at its real place`);
    assert.ok(Math.abs(chordLog[1].t - closest) <= 20000, `${what}: CPBH is passed when the train is at it`);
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

  // During a journey a station the route missed can be added too: only the route's stations are logged, so it would
  // never be. It goes in its place, is kept with the journey, and is logged when passed.
  const during = setup(async url => url === 'edges.json'
    ? {ok: true, json: async () => [['A', 'B', 11], ['B', 'C', 11], ['C', 'D', 11], ['X', 'Y', 6]]} : chosenStations(url));
  await flush();
  during.elements.origin.value = 'A';
  during.elements.destination.value = 'D';
  await during.elements['find-route'].onclick();
  during.elements.start.onclick();
  const duringRun = during.watches[during.watches.length - 1];
  for (let i = 0; i <= 30; i++) duringRun.success(fix(27.98 + i * 0.0045, 100000 + i * 10000, 30));
  during.elements['add-station'].value = 'X';
  during.elements['add-station-btn'].onclick();
  assert.equal(during.elements['add-station-status'].textContent, 'Extra (X) added.');
  assert.deepEqual(during.elements['route-list'].children.map(rowName), ['Alpha (A)', 'Beta (B)', 'Extra (X)', 'Gamma (C)', 'Delta (D)']);
  assert.deepEqual(JSON.parse(during.store.get('safar-active')).route, ['A', 'B', 'X', 'C', 'D']);
  for (let i = 31; i <= 80; i++) duringRun.success(fix(27.98 + i * 0.0045, 100000 + i * 10000, 30));
  assert.deepEqual(JSON.parse(during.store.get('trainlog')).map(entry => entry.id), ['A', 'B', 'X', 'C', 'D']);
  // A station added during a journey is watched in place of its OpenStreetMap twin on the route (the same code, 55 m
  // off), so the station is logged once.
  const twin = setup(stationFetcher([['A', 'Alpha', 28, 77], ['TST', 'Test Station', 28.1, 77], ['D', 'Delta', 28.3, 77]],
    [['OSM:1', 'Test Station', 28.1005, 77, 'TST']]), [['safar-route', JSON.stringify({route: ['A', 'OSM:1', 'D'], skip: []})]]);
  await flush();
  twin.elements.start.onclick();
  const twinRun = twin.watches[twin.watches.length - 1];
  for (let i = 0; i <= 10; i++) twinRun.success(fix(27.98 + i * 0.0045, 100000 + i * 10000, 30));
  twin.elements['add-station'].value = 'TST';
  twin.elements['add-station-btn'].onclick();
  assert.equal(twin.elements['add-station-status'].textContent, 'Test Station (TST) added.');
  for (let i = 11; i <= 80; i++) twinRun.success(fix(27.98 + i * 0.0045, 100000 + i * 10000, 30));
  assert.deepEqual(JSON.parse(twin.store.get('trainlog')).map(entry => entry.id), ['A', 'TST', 'D']);
  // A station added by the user goes on the route however far it is from it (the route runs straight from station to
  // station, and the line, or a freight corridor, can run far from that); the status says how far. One from the lists
  // that far off is still left out: most likely another station of the same name.
  const ownFar = setup(async url => url === 'edges.json'
    ? {ok: true, json: async () => [['A', 'B', 11], ['B', 'C', 11], ['C', 'D', 11]]}
    : stationFetcher([['A', 'Alpha', 28, 77], ['B', 'Beta', 28.1, 77], ['C', 'Gamma', 28.2, 77], ['D', 'Delta', 28.3, 77],
      ['Z', 'Zed', 28.15, 77.35]])(url), [['safar-my-stations', JSON.stringify([{id: 'MY:far', name: 'Corridor Halt', lat: 28.15, lon: 77.35}])]]);
  await flush();
  ownFar.elements.origin.value = 'A';
  ownFar.elements.destination.value = 'D';
  await ownFar.elements['find-route'].onclick();
  ownFar.elements['add-station'].value = 'Z';
  ownFar.elements['add-station-btn'].onclick();
  assert.equal(ownFar.elements['add-station-status'].textContent, 'Zed (Z) is 34 km from this route; not added.');
  ownFar.elements['add-station'].value = 'Corridor Halt';
  ownFar.elements['add-station-btn'].onclick();
  assert.equal(ownFar.elements['add-station-status'].textContent, 'Corridor Halt added, 34 km from the route.');
  assert.deepEqual(ownFar.elements['route-list'].children.map(rowName), ['Alpha (A)', 'Beta (B)', 'Corridor Halt', 'Gamma (C)', 'Delta (D)']);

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
  assert.equal(fresh.elements['route-status'].textContent, 'Log cleared and kept in Log history (in the menu). Choose the route of the next journey.');
  // The journey went to Log history whole (log-history.cjs).
  assert.equal(JSON.parse(fresh.store.get('safar-log-history'))[0].rows.length, JSON.parse(freshLog).length);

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

  // With a route, only its ticked stations are logged, also where the train is off it. The route runs straight from
  // station to station, and the line can curve kilometres away from that: out of the yard at DDU, a goods train on
  // the route New DDU to Barwadih logged two cabins of the yard (ICBN, FOCM) that the route did not have. Here the
  // line bends 4.5 km away from the straight way between two stations 10 km apart, past two cabins.
  const curve = setup(stationFetcher([['ST1', 'Start', 25, 83], ['ST2', 'End', 25, 83.1],
    ['CAB', 'Yard Cabin', 25.04, 83.04], ['CB2', 'Second Cabin', 25.03, 83.055]]));
  await flush();
  curve.context.useRoute(['ST1', 'ST2'].map(id => curve.context.searchStations(id).find(s => s.id === id)), 'Test route');
  curve.elements.start.onclick();
  const bend = [[25, 83], [25.04, 83.04], [25, 83.1], [25, 83.106]];
  let curveTime = 100000, offRoute = null;
  for (let i = 0; i < bend.length - 1; i++) {
    const [a, b] = [bend[i], bend[i + 1]], steps = Math.ceil(curve.context.dist(a[0], a[1], b[0], b[1]) / 200);
    for (let k = 0; k < steps; k++) {
      // A fix every 10 seconds at 72 km/h.
      const lat = a[0] + (b[0] - a[0]) * k / steps, lon = a[1] + (b[1] - a[1]) * k / steps;
      curve.watches[0].success({coords: {latitude: lat, longitude: lon, accuracy: 4, speed: 20}, timestamp: curveTime += 10000});
      // 600 m past the bend, 4 km off the straight way: heading for the second cabin and, beyond it, the end.
      if (i === 1 && k === 3) offRoute = [curve.elements.next.textContent, lineText(curve.elements['clock-next'])];
    }
  }
  curve.watches[0].success({coords: {latitude: 25, longitude: 83.106, accuracy: 4, speed: 20}, timestamp: curveTime += 10000});
  assert.deepEqual(entriesOf(curve).map(e => e[0] + ' ' + e[1]), ['pass Start', 'pass End']);
  // Off the route, the next station is the route's next station ahead, not a cabin it does not log.
  const offKm = offRoute[0].match(/, (\d+\.\d\d km)$/)?.[1];
  assert.deepEqual(offRoute, [`Next station (estimated from direction): End (ST2), ${offKm}`, `Next: End (ST2) · ${offKm}`]);

  // Stops on the way within 300 m of where the first of them was, one after another, are one entry, mail or goods:
  // a train standing at a signal and drawing up a little at a time is logged once, from its first stop to the end
  // of its last. Here it stops 3.34 km past a halt, draws up 111 m and 278 m from there, stopping each time, and then
  // stops again 445 m from the first stop: a new entry.
  const drawingUp = [[28.02, 100000, 10], [28.025, 150000, 10],
    [28.03, 200000, 0], [28.03, 230000, 0], [28.03, 260000, 0], [28.0305, 265000, 3],
    [28.031, 270000, 0], [28.031, 300000, 0], [28.031, 330000, 0], [28.0318, 335000, 3],
    [28.0325, 340000, 0], [28.0325, 370000, 0], [28.0325, 400000, 0], [28.0332, 405000, 3],
    [28.034, 410000, 0], [28.034, 440000, 0], [28.034, 470000, 0], [28.035, 475000, 10], [28.045, 500000, 10]];
  const signalStops = [['halt', 'On the way (3.34 km from Halt)', 200000, 405000], ['halt', 'On the way (3.78 km from Halt)', 410000, 475000]];
  for (const type of ['mail', 'goods']) {
    const signal = setup(stationFetcher([['HLT', 'Halt', 28, 77]]));
    signal.elements['train-' + type].onclick();
    signal.elements.start.onclick();
    signal.watches[0].success(fix(...drawingUp[0]));
    await flush();
    glide(signal, drawingUp.slice(1, 12));
    // Standing at the third stop for 30 s: it shows as the one entry it joins, since its first stop.
    assert.match(signal.elements['live-stop'].textContent, new RegExp(`^Stopped now: On the way \\(3\\.34 km from Halt\\) — since ${clockTime(200000)} `), type);
    glide(signal, drawingUp.slice(12));
    assert.deepEqual(entriesOf(signal), signalStops, type);
    assert.deepEqual(signal.elements.log.children.map(card => card.children[1].textContent.split(' · ')[0]),
      [`Stopped: ${clockTime(410000)} to ${clockTime(475000)} (1.1 min)`, `Stopped: ${clockTime(200000)} to ${clockTime(405000)} (3.4 min)`], type);
  }
  // Not with a stop of an earlier journey at the same place, an hour or more before.
  const nextDay = setup(stationFetcher([['HLT', 'Halt', 28, 77]]), [['trainlog', JSON.stringify([
    {name: 'On the way (3.34 km from Halt)', id: '', source: 'GPS', type: 'halt', arr: 100000 - 86400000, dep: 160000 - 86400000, way: true, lat: 28.03, lon: 77}])]]);
  nextDay.elements.start.onclick();
  nextDay.watches[0].success(fix(...drawingUp[0]));
  await flush();
  glide(nextDay, drawingUp.slice(1, 6));
  assert.deepEqual(entriesOf(nextDay).map(e => e.slice(2)), [[100000 - 86400000, 160000 - 86400000], [200000, 265000]]);
};
