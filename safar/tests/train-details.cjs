// Train details (the guard's form: the train, its brake power certificate, load and brakes, and the crew), at the top
// of the CSV; and remarks, why the train stopped, chosen from a dropdown, for the stop in progress and for each halt
// in the log.
const {fs, assert, SAFAR, html, setup, lineText, clockTime, fix, flush, stationFetcher, read, glide, LOG_HEAD, csvParts} = require('./helpers.cjs');
const path = require('path');

// The form's fields, each by its box (td-<key>) and its name in the CSV: the train's own in the order the user asked
// for (the page's, and the CSV's two tables'), then the crew's.
const FIELDS = [['date', 'Date'], ['trainno', 'Train No'], ['engine', 'Engine No'], ['shed', 'Loco Shed'], ['locodue', 'Loco Due'],
  ['bpc', 'OPRS/BPC No'], ['bpcfrom', 'BPC Issued From'], ['issued', 'Issue Date'], ['validity', 'Validity'], ['load', 'Load'],
  ['commodity', 'Commodity'], ['ex', 'Ex'], ['tonnage', 'Tonnage (T)'], ['bp', 'BP percentage'], ['bmbs', 'BMBS'],
  ['bptype', 'BP Type'], ['speed', 'Speed'], ['gdrdate', 'GDR Date'], ['gdr', 'GDR'], ['last', 'Last Vehicle'], ['signon', 'Sign ON'],
  ['lp-name', 'Loco Pilot Name'], ['lp-hq', 'Loco Pilot H/Q'], ['lp-id', 'Loco Pilot ID'],
  ['alp-name', 'Assistant Loco Pilot Name'], ['alp-hq', 'Assistant Loco Pilot H/Q'], ['alp-id', 'Assistant Loco Pilot ID'],
  ['guard-name', 'Previous Guard Name'], ['guard-hq', 'Previous Guard H/Q'], ['guard-id', 'Previous Guard ID'],
  ['lp-cug', 'LP CUG'], ['alp-cug', 'ALP CUG'], ['vhf', 'VHF']];
const REMARKS = ['Loop ON', 'Starter ON', 'Home Signal ON', 'Gate Signal ON', 'IBH ON', 'ACP', 'Advance Signal ON', 'Stopped by unknown reason'];

module.exports = async () => {
  const two = n => String(n).padStart(2, '0'), now = new Date();
  const today = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  const boxesOf = app => FIELDS.map(([key]) => app.elements['td-' + key].value);
  const emptyForm = FIELDS.map(([key]) => key === 'date' ? today : '');

  // ---- The page: from the menu and from the main screen, each field a name beside its box; five of them dates. The
  // places (the GDR's, Ex), each a box of as many lines as its words take, have their lists of stations and sidings
  // under them. Speed, BP percentage and BMBS have their units in their boxes.
  const placeKeys = ['gdr', 'ex'], units = {bp: '%', bmbs: '%', speed: 'kmph'};
  for (const [key] of FIELDS) {
    assert.match(html, new RegExp(`<label for="td-${key}">[^<]+</label>${units[key] ? '<span class="unit-box">' : ''}` +
      `<${placeKeys.includes(key) ? 'textarea' : 'input'} id="td-${key}"`), key);
  }
  for (const key of ['date', 'issued', 'locodue', 'validity', 'gdrdate']) assert.match(html, new RegExp(`<input id="td-${key}" type="date">`), key);
  assert.match(html, /<label for="td-gdrdate">GDR Date<\/label><input id="td-gdrdate" type="date">\n  <label for="td-gdr">GDR Station\/Siding<\/label><textarea id="td-gdr" rows="1" [^>]*><\/textarea>\n  <div class="suggest" id="td-gdr-options"><\/div>/);
  assert.match(html, /<label for="td-ex">Ex Station\/Siding<\/label><textarea id="td-ex" rows="1" [^>]*><\/textarea>\n  <div class="suggest" id="td-ex-options"><\/div>/);
  for (const [key, unit] of Object.entries(units))
    assert.match(html, new RegExp(`<input id="td-${key}" [^>]*><span class="unit">${unit}</span></span>`), key);
  // The page has the train's own fields in the order of the CSV's two tables (the user's): Loco Due under Loco Shed,
  // BPC Issued From under OPRS/BPC No.
  const crewKey = /^(lp|alp|guard)-|^vhf$/;
  assert.deepEqual([...html.matchAll(/<(?:input|textarea) id="td-([a-z-]+)"/g)].map(m => m[1]).filter(key => !crewKey.test(key)),
    FIELDS.map(([key]) => key).filter(key => !crewKey.test(key)));
  const app = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  await flush();
  const el = id => app.context.document.getElementById(id);
  assert.deepEqual(boxesOf(app), emptyForm);           // an empty form starts with today's date
  app.elements['menu-open'].onclick();
  app.elements['menu-train'].onclick();
  assert.deepEqual([app.elements['page-train'].hidden, app.elements['route-screen'].hidden], [false, true]);
  app.elements['back-train'].onclick();
  assert.deepEqual([app.elements['page-train'].hidden, app.elements['route-screen'].hidden], [true, false]);
  app.elements['details-open'].onclick();
  assert.equal(app.elements['page-train'].hidden, false);
  // Each box is kept as it is filled in, tidied (spaces at the ends and runs of them go); Save tidies the boxes too.
  el('td-trainno').value = ' 12345  UP ';
  el('td-trainno').oninput();
  assert.deepEqual(JSON.parse(app.store.get('safar-train-details')), {date: today, trainno: '12345 UP'});
  assert.equal(el('td-status').textContent, 'Saved on this phone.');
  assert.equal(el('td-trainno').value, ' 12345  UP ');  // not changed under the fingers
  el('td-save').onclick();
  assert.equal(el('td-trainno').value, '12345 UP');
  const dates = {date: '2026-12-12', issued: '2026-12-06', locodue: '2026-12-20', validity: '2027-01-09', gdrdate: '2026-12-14'};
  const filled = Object.fromEntries(FIELDS.map(([key], i) => [key, dates[key] || `${key} ${i}`]));
  for (const [key] of FIELDS) el('td-' + key).value = filled[key];
  el('td-vhf').oninput();
  assert.deepEqual(JSON.parse(app.store.get('safar-train-details')), filled);
  // Back when the app is opened again; anything else kept is left out.
  const again = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), app.store);
  assert.deepEqual(boxesOf(again), FIELDS.map(([key]) => filled[key]));
  for (const junk of ['{x', 'null', '[1]', JSON.stringify({trainno: 7, engine: ['x'], other: 'y'})]) {
    const broken = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-train-details', junk]]);
    assert.deepEqual(boxesOf(broken), emptyForm, junk);
  }
  const partly = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-train-details', JSON.stringify({engine: '33049', shed: 7})]]);
  assert.deepEqual(boxesOf(partly), FIELDS.map(([key]) => key === 'engine' ? '33049' : ''));
  // As an older app kept them: the Validity as text (its last date is the date, day first), a number with its unit (the
  // number alone, its unit beside the box). A Validity with no date in it is left out.
  for (const [older, boxes] of [
    [{validity: '03/10/2026 to 07/11/2026', bp: '100%', bmbs: '16.67 %', speed: '75 kmph'}, {validity: '2026-11-07', bp: '100', bmbs: '16.67', speed: '75'}],
    [{validity: 'upto 6-2-27', speed: '75/65 KMPH'}, {validity: '2027-02-06', speed: '75/65'}],
    [{validity: '31/02/2026', speed: '60 km/h'}, {speed: '60'}],
    [{validity: '35 days', bp: '%'}, {}]]) {
    const old = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-train-details', JSON.stringify(older)]]);
    assert.deepEqual(boxesOf(old), FIELDS.map(([key]) => boxes[key] || (key === 'date' && !Object.keys(boxes).length ? today : '')), JSON.stringify(older));
  }
  // A unit typed after a number is not kept twice: the box keeps the number alone (and shows it so with Save).
  for (const [key, typed, kept] of [['speed', '75 kmph', '75'], ['speed', '75KMPH', '75'], ['bp', '100 %', '100'], ['bmbs', '18.75%', '18.75'],
    ['speed', '75', '75'], ['load', '58 BOXN 100%', '58 BOXN 100%']]) {
    el('td-' + key).value = typed;
    el('td-' + key).oninput();
    assert.equal(JSON.parse(app.store.get('safar-train-details'))[key], kept, typed);
    el('td-save').onclick();
    assert.equal(el('td-' + key).value, kept, typed);
    el('td-' + key).value = filled[key];
    el('td-' + key).oninput();
  }
  // A full phone says so.
  const keep = app.context.localStorage.setItem;
  app.context.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  el('td-load').value = '58 BOXN';
  el('td-load').oninput();
  assert.equal(el('td-status').textContent, 'Not saved: the phone has no room for it.');
  app.context.localStorage.setItem = keep;
  // Opened again, the page shows what is kept, not what was left in a box unsaved.
  app.elements['menu-open'].onclick();
  app.elements['menu-train'].onclick();
  assert.equal(el('td-load').value, filled.load);
  // "Empty the form", for the next train: asked first; then every box empty, and the date today's.
  app.context.confirm = () => false;
  el('td-clear').onclick();
  assert.deepEqual(JSON.parse(app.store.get('safar-train-details')), filled);
  app.context.confirm = () => true;
  el('td-clear').onclick();
  assert.deepEqual([app.store.has('safar-train-details'), boxesOf(app), el('td-status').textContent],
    [false, emptyForm, 'Emptied: fill in the next train.']);

  // ---- The CSV: the train details first. The train's own, twenty, are two tables side by side, ten in each: a row for
  // each field, its name and beside it what was filled in (a date as 12/12/2026; one not filled in, an empty cell; the
  // GDR its date and its place, in one cell),
  // then an empty column and the other table's. Beside them, after another empty column, a third table, of the crew:
  // for the Loco Pilot (Name, H/Q, ID, CUG), the Assistant Loco Pilot (the same), the Previous Guard (Name, H/Q, ID)
  // and the radio (VHF) in turn, a line of the fields' names and under it a line of what was filled in. Then an empty line,
  // and the log: a line of its column names, and a row for each entry. A station is named with its code, and where its
  // data came from is not written. With nothing filled in, the names and empty cells; with the log empty, its names
  // alone.
  const trip = [
    {name: 'Native Station', id: 'NAT', source: 'DataMeet + project fallback', near: 40, type: 'pass', t: Date.UTC(2026, 10, 13, 5, 0)},
    {name: 'Halt', id: 'HLT', source: 'OpenStreetMap', near: 60, type: 'halt', arr: Date.UTC(2026, 10, 13, 5, 10), dep: Date.UTC(2026, 10, 13, 5, 12), remark: 'ACP'}];
  const someDetails = {date: '2026-12-12', trainno: 'GPTH', engine: '33049 + 33240', issued: '2026-12-06', locodue: '2026-12-20', validity: '2027-01-09',
    ex: 'TEST SIDING NEAR DDU (DDUX)', bp: '97.92', bmbs: '18.75%', speed: '75/65',
    gdrdate: '2026-12-14', gdr: 'PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR', 'lp-name': 'Ramesh "Babu" Kumar', vhf: '5'};
  const withDetails = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]),
    [['trainlog', JSON.stringify(trip)], ['safar-train-details', JSON.stringify(someDetails)]]);
  const tables = [
    'Date,"12/12/2026",,Commodity,',
    'Train No,"GPTH",,Ex,"TEST SIDING NEAR DDU (DDUX)"',
    'Engine No,"33049 + 33240",,Tonnage (T),',
    'Loco Shed,,,BP percentage,"97.92%"',
    'Loco Due,"20/12/2026",,BMBS,"18.75%"',
    'OPRS/BPC No,,,BP Type,',
    'BPC Issued From,,,Speed,"75/65 kmph"',
    'Issue Date,"06/12/2026",,GDR,"14/12/2026, PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR"',
    'Validity,"09/01/2027",,Last Vehicle,',
    'Load,,,Sign ON,'];
  const crew = [
    'Loco Pilot Name,Loco Pilot H/Q,Loco Pilot ID,LP CUG', '"Ramesh ""Babu"" Kumar",,,',
    'Assistant Loco Pilot Name,Assistant Loco Pilot H/Q,Assistant Loco Pilot ID,ALP CUG', ',,,',
    'Previous Guard Name,Previous Guard H/Q,Previous Guard ID', ',,',
    'VHF', '"5"'];
  const details = tables.map((row, i) => i < crew.length ? `${row},,${crew[i]}` : row);
  const noDetails = details.map(row => row.replace(/"(?:[^"]|"")*"/g, ''));
  assert.deepEqual(noDetails, [
    'Date,,,Commodity,,,Loco Pilot Name,Loco Pilot H/Q,Loco Pilot ID,LP CUG',
    'Train No,,,Ex,,,,,,',
    'Engine No,,,Tonnage (T),,,Assistant Loco Pilot Name,Assistant Loco Pilot H/Q,Assistant Loco Pilot ID,ALP CUG',
    'Loco Shed,,,BP percentage,,,,,,',
    'Loco Due,,,BMBS,,,Previous Guard Name,Previous Guard H/Q,Previous Guard ID',
    'OPRS/BPC No,,,BP Type,,,,,',
    'BPC Issued From,,,Speed,,,VHF',
    'Issue Date,,,GDR,,,',
    'Validity,,,Last Vehicle,',
    'Load,,,Sign ON,']);
  const entries = ['"Native Station","NAT",pass,2026-11-13 10:30:00,,,,', '"Halt","HLT",halt,2026-11-13 10:40:00,2026-11-13 10:42:00,,,"ACP"'];
  assert.deepEqual(withDetails.context.logCsv().split('\n'), [...details, '', LOG_HEAD, ...entries]);
  // Every field of the form is in it, once (the GDR's date in the GDR's row).
  const named = [...noDetails.slice(0, tables.length).flatMap(row => row.split(',').filter((cell, i) => i % 3 === 0 && i < 6)),
    ...crew.filter((row, i) => i % 2 === 0).flatMap(row => row.split(','))];
  assert.deepEqual(named.sort(), FIELDS.filter(([key]) => key !== 'gdrdate').map(([, label]) => label).sort());
  // The GDR with only its date, or only its place.
  for (const [gdrOnly, cell] of [[{gdrdate: '2026-12-14'}, '"14/12/2026"'], [{gdr: 'MY OWN SIDING'}, '"MY OWN SIDING"']]) {
    const one = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), [['safar-train-details', JSON.stringify(gdrOnly)]]);
    assert.equal(one.context.logCsv().split('\n')[7], `Issue Date,,,GDR,${cell},,`);
  }
  const without = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), [['trainlog', JSON.stringify(trip)]]);
  assert.deepEqual(without.context.logCsv().split('\n'), [...noDetails, '', LOG_HEAD, ...entries]);
  const detailsOnly = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), [['safar-train-details', JSON.stringify(someDetails)]]);
  assert.deepEqual(detailsOnly.context.logCsv().split('\n'), [...details, '', LOG_HEAD]);
  assert.deepEqual(setup(stationFetcher([['NAT', 'Native Station', 28, 77]])).context.logCsv().split('\n'), [...noDetails, '', LOG_HEAD]);
  // What was filled in with a comma or quotes in it stays in its own cell.
  const awkward = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), [['safar-train-details', JSON.stringify({ex: 'DDU, "yard" 2'})]]);
  assert.equal(awkward.context.logCsv().split('\n')[1], 'Train No,,,Ex,"DDU, ""yard"" 2",,,,,');
  // A unit goes after a number only: words written in a box with a unit are written as they are.
  const csvWords = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]),
    [['safar-train-details', JSON.stringify({bp: 'NA', bmbs: '12', speed: 'not given'})]]).context.logCsv();
  for (const cell of ['BP percentage,"NA",', 'BMBS,"12%",', 'Speed,"not given",']) assert.ok(csvWords.includes(cell), cell);
  // The station's code: an OpenStreetMap station's own when it has one, never the app's names for its stations
  // (OSM:..., MY:...); a stop on the way has none.
  const codes = setup(stationFetcher([['NAT', 'Native Station', 28, 77]]), [['trainlog', JSON.stringify([
    {name: 'Ranjangaon Road', id: 'OSM:30519796', code: 'RNJD', source: 'OpenStreetMap', type: 'pass', t: 1000},
    {name: 'Wagah', id: 'OSM:99902837', source: 'OpenStreetMap', type: 'pass', t: 2000},
    {name: 'My Halt', id: 'MY:abc', source: 'Added by you', type: 'pass', t: 3000},
    {name: 'On the way', id: '', source: 'GPS', type: 'halt', arr: 4000, dep: 5000}])]]);
  assert.deepEqual(csvParts(codes.context.logCsv()).rows.map(row => row.split(',').slice(0, 3)),
    [['"Ranjangaon Road"', '"RNJD"', 'pass'], ['"Wagah"', '""', 'pass'], ['"My Halt"', '""', 'pass'], ['"On the way"', '""', 'halt']]);
  assert.doesNotMatch(codes.context.logCsv(), /OpenStreetMap|Added by you|GPS|OSM:|MY:/);

  // ---- The GDR's place: a station or a siding anywhere on Indian Railways, picked by code or name from IR's list of
  // codes (ir-codes.json, fetched once, as the box is first used) and from the app's own stations that the list does
  // not have, or written in as it is. The list: the code itself first, then codes starting with what was typed, names
  // starting with it, names with it in them, names with each word typed in them; IR's own with their zone. A place
  // picked goes in the box and is kept.
  const IR = [['AACS', 'M/S AMLAI COLLIERY SDG, AMLAI', 'SECR'], ['DDU', 'PT.DEEN DAYAL UPADHYAYA JN.', 'ECR'],
    ['DDUX', 'TEST SIDING NEAR DDU'], ['KUR', 'ADB COAL HANDLING PLANT'], ['KUR', 'KHURDA ROAD JN.', 'ECoR'],
    ['NAT', 'NATIVE STATION', 'NR'], 'junk', [7, 'X'], ['ODD']];
  let irAsked = 0, irFails = 0;
  const gdrFetch = async url => {
    if (url === 'ir-codes.json') {
      irAsked++;
      if (irFails-- > 0) throw new Error('offline');
      return {ok: true, json: async () => IR};
    }
    return stationFetcher([['NAT', 'Native Station', 28, 77], ['ZZZ', 'Zed Halt', 28.2, 77]],
      [['OSM:1', 'Osm Siding', 26, 80], ['OSM:7', 'Native Station', 28.003, 77, 'NAT']])(url);
  };
  const mineKept = ['safar-my-stations', JSON.stringify([{id: 'MY:x1', name: 'My Ballast Siding', lat: 27, lon: 78}])];
  const gdrApp = setup(gdrFetch, [mineKept]);
  await flush();
  const g = gdrApp.elements, places = () => g['td-gdr-options'].children.map(option => option.textContent);
  const type = async text => { g['td-gdr'].value = text; g['td-gdr'].oninput(); await flush(); };
  assert.equal(irAsked, 0);                            // not before it is wanted
  g['td-gdr'].onfocus();
  g['td-gdr'].onfocus();
  await flush();
  assert.equal(irAsked, 1);
  await type('ddu');
  assert.deepEqual(places(), ['PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR', 'TEST SIDING NEAR DDU (DDUX)']);
  assert.equal(JSON.parse(gdrApp.store.get('safar-train-details')).gdr, 'ddu');   // kept as it is typed
  g['td-gdr-options'].children[0].onclick();
  assert.deepEqual([g['td-gdr'].value, places(), JSON.parse(gdrApp.store.get('safar-train-details')).gdr],
    ['PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR', [], 'PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR']);
  // The box as tall as its words, the name and its zone whole, on the page: as a place is picked, as it is typed, as
  // the page opens. Not while the page is hidden (no size then).
  const box = g['td-gdr'], tall = () => box.style.height;
  assert.equal(tall(), undefined);                    // a hidden page: left as it is
  Object.assign(box, {offsetParent: {}, scrollHeight: 64, offsetHeight: 42, clientHeight: 40});
  g['td-gdr-options'].children = [];
  await type('ddu');
  assert.equal(tall(), '66px');                       // the words' height and the border's
  box.scrollHeight = 88;
  g['td-gdr-options'].children[0].onclick();
  assert.equal(tall(), '90px');
  box.scrollHeight = 40;
  g['menu-train'].onclick();
  assert.deepEqual([tall(), box.value], ['42px', 'PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR']);
  box.offsetParent = null;
  box.scrollHeight = 500;
  await type('pt');
  assert.equal(tall(), '42px');
  // One line of words: Enter ends it, as Done does (the keyboard closes), and does not go in; a line break pasted in
  // is a space.
  let blurred = 0, kept = 0;
  box.blur = () => blurred++;
  const key = name => ({key: name, preventDefault() { kept++; }});
  box.onkeydown(key('Enter'));
  box.onkeydown(key('D'));
  assert.deepEqual([kept, blurred], [1, 1]);
  await type('DDU\n');
  assert.deepEqual([box.value, blurred, JSON.parse(gdrApp.store.get('safar-train-details')).gdr], ['DDU', 2, 'DDU']);
  await type('PT.DEEN\r\n  DAYAL\n');
  assert.deepEqual([box.value, blurred], ['PT.DEEN DAYAL', 3]);
  await type('pt  deen ');                            // spaces as typed, without a line break, are left alone
  assert.deepEqual([box.value, blurred], ['pt  deen ', 3]);
  await type('pt deen');
  assert.deepEqual(places(), ['PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR']);
  await type(' amlai  sdg');
  assert.deepEqual(places(), ['M/S AMLAI COLLIERY SDG, AMLAI (AACS), SECR']);
  await type('m/s.amlai');                             // written "M/S." as often as "M/S"
  assert.deepEqual(places(), ['M/S AMLAI COLLIERY SDG, AMLAI (AACS), SECR']);
  await type('KUR');                                   // a code the list gives two names: both
  assert.deepEqual(places(), ['KHURDA ROAD JN. (KUR), ECoR', 'ADB COAL HANDLING PLANT (KUR)']);
  // The app's own stations that the list does not have: a catalog station of another code, OpenStreetMap's without a
  // code, the user's own. A station the list has (NAT), and OpenStreetMap's copy of it, are listed once, as the list's.
  await type('nat');
  assert.deepEqual(places(), ['NATIVE STATION (NAT), NR']);
  await type('siding');
  assert.deepEqual(places(), ['Osm Siding', 'My Ballast Siding — added by you', 'TEST SIDING NEAR DDU (DDUX)']);
  await type('zz');
  assert.deepEqual(places(), ['Zed Halt (ZZZ)']);
  // Nothing typed, or nothing found: no list; what is written is kept all the same.
  await type('  ');
  assert.deepEqual(places(), []);
  await type('Ballast siding near KM 412');
  assert.deepEqual([places(), JSON.parse(gdrApp.store.get('safar-train-details')).gdr], [[], 'Ballast siding near KM 412']);
  g['td-gdr-options'].children = [{}];                // "Empty the form" empties the list too
  g['td-clear'].onclick();
  assert.deepEqual([g['td-gdr'].value, g['td-gdrdate'].value, places()], ['', '', []]);
  // Ex: a station or a siding the same way, with a list of its own and no date; each box lists for itself.
  const ex = g['td-ex'], exPlaces = () => g['td-ex-options'].children.map(option => option.textContent);
  ex.value = 'kur';
  ex.oninput();
  await flush();
  assert.deepEqual([exPlaces(), places()], [['KHURDA ROAD JN. (KUR), ECoR', 'ADB COAL HANDLING PLANT (KUR)'], []]);
  g['td-ex-options'].children[0].onclick();
  assert.deepEqual([ex.value, exPlaces(), JSON.parse(gdrApp.store.get('safar-train-details')).ex, g['td-gdr'].value],
    ['KHURDA ROAD JN. (KUR), ECoR', [], 'KHURDA ROAD JN. (KUR), ECoR', '']);
  // As tall as its words, and one line of them, as the GDR's.
  Object.assign(ex, {offsetParent: {}, scrollHeight: 64, offsetHeight: 42, clientHeight: 40});
  ex.value = 'khurda\n';
  ex.oninput();
  assert.deepEqual([ex.style.height, ex.value], ['66px', 'khurda']);
  g['td-ex-options'].children = [{}];
  g['td-clear'].onclick();
  assert.deepEqual([ex.value, exPlaces()], ['', []]);
  // Typed before the list is there: the app's stations at once, then the list's too once it has come. A list that
  // did not come is asked for again the next time, the app's stations listed meanwhile.
  irAsked = 0;
  irFails = 1;
  const early = setup(gdrFetch, [mineKept]);
  await flush();
  const e = early.elements, earlyPlaces = () => e['td-gdr-options'].children.map(option => option.textContent);
  e['td-gdr'].value = 'z';
  e['td-gdr'].oninput();
  assert.deepEqual(earlyPlaces(), ['Zed Halt (ZZZ)']);
  await flush();
  assert.deepEqual([irAsked, earlyPlaces()], [1, ['Zed Halt (ZZZ)']]);
  e['td-gdr'].value = 'ddu';
  e['td-gdr'].oninput();
  assert.deepEqual(earlyPlaces(), []);
  await flush();
  assert.deepEqual([irAsked, earlyPlaces()], [2, ['PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR', 'TEST SIDING NEAR DDU (DDUX)']]);
  // At most 40 places are listed.
  const many = setup(async url => url === 'ir-codes.json'
    ? {ok: true, json: async () => Array.from({length: 60}, (_, i) => [`S${i}`, `SIDING ${i}`])}
    : stationFetcher([['NAT', 'Native Station', 28, 77]])(url));
  await flush();
  many.elements['td-gdr'].onfocus();
  await flush();
  many.elements['td-gdr'].value = 'siding';
  many.elements['td-gdr'].oninput();
  assert.equal(many.elements['td-gdr-options'].children.length, 40);
  // The list as shipped (scripts/build_www.sh puts it in the app): IR's codes, each [code, name] or [code, name,
  // zone], in the order of their codes; the page finds a station and a siding in it.
  const shipped = read('ir-codes.json');
  assert.ok(shipped.length > 13000, String(shipped.length));
  for (const entry of shipped) {
    assert.ok(Array.isArray(entry) && (entry.length === 2 || (entry.length === 3 && /^[A-Za-z]{2,4}$/.test(entry[2]))) &&
      /^[A-Z][A-Z0-9]{0,5}$/.test(entry[0]) && typeof entry[1] === 'string' && entry[1] === entry[1].trim() && entry[1] !== '', JSON.stringify(entry));
  }
  const shippedCodes = shipped.map(entry => entry[0]);
  assert.deepEqual(shippedCodes, [...shippedCodes].sort());
  assert.match(fs.readFileSync(path.join(SAFAR, '..', 'scripts', 'build_www.sh'), 'utf8'), /\ncp [^\n]* safar\/ir-codes\.json [^\n]*www\/\n/);
  const real = setup(async url => url === 'ir-codes.json' ? {ok: true, json: async () => shipped}
    : stationFetcher([['NAT', 'Native Station', 28, 77]])(url));
  await flush();
  real.elements['td-gdr'].onfocus();
  await flush();
  for (const [typed, first] of [['ddu', ['PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR']],
    ['amlai colliery', ['AMLAI COLLIERY SDG, AMLAI (ACLA), SECR', 'M/S AMLAI COLLIERY SDG, AMLAI (AACS), SECR']]]) {
    real.elements['td-gdr'].value = typed;
    real.elements['td-gdr'].oninput();
    assert.deepEqual(real.elements['td-gdr-options'].children.slice(0, first.length).map(option => option.textContent), first, typed);
  }

  // ---- Remarks. While the train stands, a dropdown is under the stop in progress. It opens a list of the remarks and
  // "Write your own"; a remark chosen from it is written, shown in the dropdown and marked in the list, and the list
  // closes. The halt takes the remark once it is written.
  const halt = setup(stationFetcher([['HLT', 'Halt', 28, 77]]));
  const h = halt.elements, pending = () => JSON.parse(halt.store.get('safar-remarks') || '[]'), OWN = '✎ Write your own';
  // The dropdown: what it shows, whether its list is closed, whether the box for one's own words is hidden, and
  // whether Remove is.
  const dropdown = (prefix = 'stop-remark') => [h[prefix + '-now'].textContent, h[prefix + '-menu'].hidden, h[prefix + '-own'].hidden,
    h[prefix + '-remove'].hidden];
  const marked = (prefix = 'stop-remark') => h[prefix + '-menu'].children.map(option => option.className);
  for (const id of ['stop-remark-menu', 'remark-menu']) assert.deepEqual(h[id].children.map(b => b.textContent), [...REMARKS, OWN], id);
  assert.match(html, /<button id="stop-remark-pick" type="button" aria-haspopup="listbox" aria-expanded="false"><span id="stop-remark-now">Choose a remark<\/span><span aria-hidden="true">▾<\/span><\/button>/);
  assert.match(html, /<div class="remark-menu" id="remark-menu" role="listbox" aria-label="Remark" hidden><\/div>/);
  assert.deepEqual([h['stop-remark'].hidden, h['clock-remark'].hidden, h['remark-sheet'].hidden], [true, true, true]);
  halt.elements.start.onclick();
  halt.watches[0].success(fix(28, 100000, 0));
  await flush();
  assert.equal(h['stop-remark'].hidden, true);         // not a halt yet
  halt.watches[0].success(fix(28, 120000, 0));
  assert.deepEqual([h['stop-remark'].hidden, ...dropdown(), h['stop-remark-text'].value], [false, 'Choose a remark', true, true, true, '']);
  h['stop-remark-pick'].onclick();                     // the list opens, and closes again
  assert.equal(h['stop-remark-menu'].hidden, false);
  h['stop-remark-pick'].onclick();
  assert.equal(h['stop-remark-menu'].hidden, true);
  h['stop-remark-pick'].onclick();
  h['stop-remark-menu'].children[2].onclick();
  assert.deepEqual(pending(), [[100000, 'Home Signal ON']]);
  assert.deepEqual(dropdown(), ['Home Signal ON', true, true, false]);
  assert.deepEqual(marked(), ['', '', 'on', '', '', '', '', '', '']);
  // "Write your own" shows the box, holding the remark there is to add to; nothing is written by it alone. Words
  // written in the box are kept as they come (the train may move on before Save), and the box is left alone while
  // the train stands.
  h['stop-remark-pick'].onclick();
  h['stop-remark-menu'].children[8].onclick();
  assert.deepEqual([...dropdown(), h['stop-remark-text'].value, pending()], [OWN, true, false, false, 'Home Signal ON', [[100000, 'Home Signal ON']]]);
  assert.deepEqual(marked(), ['', '', '', '', '', '', '', '', 'on']);
  h['stop-remark-text'].value = 'Home Signal ON,  crossing ';
  h['stop-remark-text'].oninput();
  assert.deepEqual([pending(), dropdown()], [[[100000, 'Home Signal ON, crossing']], [OWN, true, false, false]]);
  halt.watches[0].success(fix(28, 130000, 0));
  halt.context.showClock();
  assert.equal(h['stop-remark-text'].value, 'Home Signal ON,  crossing ');
  h['stop-remark-save'].onclick();
  assert.deepEqual([h['stop-remark-text'].value, ...dropdown()], ['Home Signal ON, crossing', OWN, true, false, false]);
  // Words that are one of the remarks are that remark; the box emptied is no remark.
  h['stop-remark-text'].value = ' ACP ';
  h['stop-remark-save'].onclick();
  assert.deepEqual([pending(), dropdown(), marked()[5]], [[[100000, 'ACP']], ['ACP', true, true, false], 'on']);
  h['stop-remark-pick'].onclick();
  h['stop-remark-menu'].children[8].onclick();
  h['stop-remark-text'].value = '';
  h['stop-remark-text'].oninput();
  assert.deepEqual([pending(), dropdown()], [[], [OWN, true, false, true]]);
  h['stop-remark-text'].value = 'Home Signal ON, crossing';
  h['stop-remark-text'].oninput();
  halt.watches[0].success(fix(28, 145000, 10));
  halt.watches[0].success(fix(28.01, 160000, 10));
  const written = JSON.parse(halt.store.get('trainlog'))[0];
  assert.deepEqual([written.type, written.arr, written.dep, written.remark], ['halt', 100000, 145000, 'Home Signal ON, crossing']);
  assert.deepEqual([pending(), h['stop-remark'].hidden], [[], true]);
  // In the log, under the halt, with a button to change it; it opens the remark window, with its own dropdown.
  const remarkOf = () => h.log.children[0].children[2];
  assert.equal(remarkOf().className, 'log-remark');
  assert.deepEqual(remarkOf().children.map(part => part.textContent), ['Remark: Home Signal ON, crossing', '✎ Change']);
  remarkOf().children[1].onclick();
  assert.deepEqual([h['remark-sheet'].hidden, h['remark-for'].textContent, h['remark-text'].value, ...dropdown('remark')],
    [false, `Halt (HLT) · ${clockTime(100000)}–${clockTime(145000)}`, 'Home Signal ON, crossing', OWN, true, false, false]);
  h['remark-pick'].onclick();
  assert.equal(h['remark-menu'].hidden, false);
  h['remark-menu'].children[5].onclick();              // a remark chosen writes it and closes the window
  assert.deepEqual([h['remark-sheet'].hidden, JSON.parse(halt.store.get('trainlog'))[0].remark], [true, 'ACP']);
  assert.deepEqual(remarkOf().children.map(part => part.textContent), ['Remark: ACP', '✎ Change']);
  remarkOf().children[1].onclick();
  assert.deepEqual([...dropdown('remark'), marked('remark')[5]], ['ACP', true, true, false, 'on']);
  h['remark-pick'].onclick();
  h['remark-menu'].children[8].onclick();
  assert.deepEqual([h['remark-text'].value, ...dropdown('remark'), h['remark-sheet'].hidden], ['ACP', OWN, true, false, false, false]);
  h['remark-text'].value = '  Gate   closed ';
  h['remark-save'].onclick();
  assert.deepEqual([h['remark-sheet'].hidden, JSON.parse(halt.store.get('trainlog'))[0].remark], [true, 'Gate closed']);
  remarkOf().children[1].onclick();
  h['remark-remove'].onclick();
  assert.equal('remark' in JSON.parse(halt.store.get('trainlog'))[0], false);
  assert.deepEqual(remarkOf().children.map(part => part.textContent), ['✎ Add remark']);
  remarkOf().children[0].onclick();
  assert.deepEqual([...dropdown('remark'), h['remark-text'].value], ['Choose a remark', true, true, true, '']);
  // Close, or the phone's Back, leaves it as it was.
  h['remark-pick'].onclick();
  h['remark-menu'].children[8].onclick();
  h['remark-text'].value = 'not this';
  h['remark-close'].onclick();
  assert.deepEqual([h['remark-sheet'].hidden, 'remark' in JSON.parse(halt.store.get('trainlog'))[0]], [true, false]);
  remarkOf().children[0].onclick();
  assert.deepEqual(dropdown('remark'), ['Choose a remark', true, true, true]);   // opened again, as it is
  assert.equal(halt.context.window.safarBack(), true);
  assert.equal(h['remark-sheet'].hidden, true);
  // So does a tap on the dark round the window, but not one inside it.
  remarkOf().children[0].onclick();
  h['remark-sheet'].onclick({target: h['remark-text']});
  assert.equal(h['remark-sheet'].hidden, false);
  h['remark-sheet'].onclick({target: h['remark-sheet']});
  assert.equal(h['remark-sheet'].hidden, true);
  remarkOf().children[0].onclick();
  h['remark-pick'].onclick();
  h['remark-menu'].children[7].onclick();
  assert.equal(csvParts(halt.context.logCsv()).rows[0].split(',').pop(), '"Stopped by unknown reason"');
  // A station passed has no remark.
  const passed = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['trainlog', JSON.stringify(trip.slice(0, 1))]]);
  assert.equal(passed.elements.log.children[0].children.length, 2);

  // ---- In the full-screen clock: a Remark button beside EXIT while the train stands, opening the remark window over
  // the clock; the clock's log shows the remark, and the dropdown on the main screen shows it too.
  const clockApp = setup(stationFetcher([['HLT', 'Halt', 28, 77]]));
  const c = clockApp.elements;
  clockApp.elements.start.onclick();
  clockApp.watches[0].success(fix(28, 100000, 0));
  await flush();
  c['clock-full'].onclick();
  assert.equal(c['clock-remark'].hidden, true);
  clockApp.watches[0].success(fix(28, 120000, 0));
  assert.deepEqual([c['clock-remark'].hidden, c['clock-remark'].textContent], [false, '✎ Remark']);
  // It closes the sizes bar, so a finger on it moves nothing of the clock.
  c['clock-edit'].onclick();
  assert.equal(c['clock-sizes'].hidden, false);
  c['clock-remark'].onclick();
  assert.equal(c['clock-sizes'].hidden, true);
  assert.deepEqual([c['remark-sheet'].hidden, c['remark-for'].textContent, c['remark-text'].value, c['remark-now'].textContent],
    [false, 'Stopped now: Halt (HLT)', '', 'Choose a remark']);
  c['remark-pick'].onclick();
  c['remark-menu'].children[1].onclick();
  assert.deepEqual([c['remark-sheet'].hidden, c['clock-remark'].textContent], [true, '✓ Remark']);
  assert.deepEqual([c['stop-remark-text'].value, c['stop-remark-now'].textContent, c['stop-remark-menu'].children[1].className],
    ['Starter ON', 'Starter ON', 'on']);
  c['clock-log'].onclick();
  assert.equal(c['clock-log'].children[1].children[1].textContent, ` since ${clockTime(100000)} (0.3 min) · Remark: Starter ON`);
  clockApp.watches[0].success(fix(28, 145000, 10));
  clockApp.watches[0].success(fix(28.01, 160000, 10));
  assert.equal(c['clock-remark'].hidden, true);
  assert.equal(lineText(c['clock-log'].children[1]), `Halt (HLT) Stopped: ${clockTime(100000)} to ${clockTime(145000)} (0.8 min) · within 0 m · Remark: Starter ON`);

  // ---- A stop that joins the stop on the way before it (within 300 m) shows as that one: its remark is that entry's,
  // and a remark chosen anew changes it. A stop 445 m on is an entry of its own, with no remark.
  const drawingUp = [[28.02, 100000, 10], [28.025, 150000, 10],
    [28.03, 200000, 0], [28.03, 230000, 0], [28.03, 260000, 0], [28.0305, 265000, 3],
    [28.031, 270000, 0], [28.031, 300000, 0], [28.031, 330000, 0], [28.0318, 335000, 3],
    [28.0325, 340000, 0], [28.0325, 370000, 0], [28.0325, 400000, 0], [28.0332, 405000, 3],
    [28.034, 410000, 0], [28.034, 440000, 0], [28.034, 470000, 0], [28.035, 475000, 10], [28.045, 500000, 10]];
  const signal = setup(stationFetcher([['HLT', 'Halt', 28, 77]]));
  const s = signal.elements;
  signal.elements.start.onclick();
  signal.watches[0].success(fix(...drawingUp[0]));
  await flush();
  glide(signal, drawingUp.slice(1, 4));
  s['stop-remark-menu'].children[2].onclick();
  s['stop-remark-pick'].onclick();                      // left open as the train moves on: closed at the next stop
  glide(signal, drawingUp.slice(4, 6));
  assert.deepEqual(JSON.parse(signal.store.get('trainlog')).map(e => [e.arr, e.dep, e.remark]), [[200000, 265000, 'Home Signal ON']]);
  glide(signal, drawingUp.slice(6, 8));
  assert.match(s['live-stop'].textContent, new RegExp(`^Stopped now: On the way \\(3\\.34 km from Halt\\) — since ${clockTime(200000)} `));
  assert.deepEqual([s['stop-remark-text'].value, s['stop-remark-now'].textContent, s['stop-remark-menu'].children[2].className,
    s['stop-remark-menu'].hidden], ['Home Signal ON', 'Home Signal ON', 'on', true]);
  s['stop-remark-menu'].children[1].onclick();
  glide(signal, drawingUp.slice(8));
  assert.deepEqual(JSON.parse(signal.store.get('trainlog')).map(e => [e.arr, e.dep, e.remark]),
    [[200000, 405000, 'Starter ON'], [410000, 475000, undefined]]);
  assert.deepEqual(JSON.parse(signal.store.get('safar-remarks')), []);

  // ---- Several stops in one halt: each one's remark, once each. A remark whose stop is not written yet waits for it;
  // what is kept that is not a remark is left out.
  const several = setup(stationFetcher([['HLT', 'Halt', 28, 77]]), [
    ['trainlog', JSON.stringify([{name: 'Halt', id: 'HLT', type: 'halt', arr: 1000, dep: 9000, remark: 'Home Signal ON'}])],
    ['safar-remarks', JSON.stringify([[1000, 'Home Signal ON'], [5000, 'Starter ON'], [20000, 'ACP'], ['x', 'Loop ON'], [30000, 7], [40000, '']])]]);
  assert.deepEqual([several.context.remarkAt(5000), several.context.remarkAt(20000), several.context.remarkAt(30000)], ['Home Signal ON', 'ACP', '']);
  several.context.saveLog();
  assert.equal(JSON.parse(several.store.get('trainlog'))[0].remark, 'Home Signal ON; Starter ON');
  assert.deepEqual(JSON.parse(several.store.get('safar-remarks')), [[20000, 'ACP']]);
  assert.equal(setup(stationFetcher([['HLT', 'Halt', 28, 77]]), [['safar-remarks', '{x']]).context.remarkAt(1000), '');
  // Clear log takes the waiting remarks with it; so does Stop, once every stop is in the log.
  several.elements.clear.onclick();
  assert.deepEqual(JSON.parse(several.store.get('safar-remarks')), []);
  const stopped = setup(stationFetcher([['HLT', 'Halt', 28, 77]]), [['safar-remarks', JSON.stringify([[5, 'Loop ON']])]]);
  stopped.elements.start.onclick();
  stopped.watches[0].success(fix(28.5, 100000, 10));
  await flush();
  stopped.elements.stop.onclick();
  assert.deepEqual(JSON.parse(stopped.store.get('safar-remarks')), []);
};
