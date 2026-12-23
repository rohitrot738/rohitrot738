// The log in order of time: wherever its entries are shown or exported they go by their own times, not by the order
// they were written in (logByTime). A station is written once the train is away from it, after the stops on the way
// seen while it was in range, so a stop just past a station used to stand before the station's own halt.
const {assert, setup, fix, flush, lineText, stationFetcher, glide, entriesOf, csvParts} = require('./helpers.cjs');

module.exports = async function logOrderChecks() {
  const metre = 1 / 111320; // of latitude
  const titles = app => app.elements.log.children.map(card => card.children[0].textContent);
  const WAY = 'On the way (0.78 km from Test Station)';

  // ---- The train stands two minutes at a station (350 m from its listed place), stops again 780 m from it for 50
  // seconds, and goes on. Both are written once it is 1 km away, the later stop first.
  const app = setup(stationFetcher([['TST', 'Test Station', 28, 77], ['NXT', 'Next Station', 28.05, 77]]));
  app.elements.start.onclick();
  app.watches[0].success(fix(28 + 350 * metre, 100000, 0));
  await flush();
  glide(app, [[28 + 350 * metre, 130000, 0], [28 + 350 * metre, 220000, 0], [28 + 450 * metre, 230000, 4],
    [28 + 600 * metre, 250000, 8], [28 + 780 * metre, 270000, 0], [28 + 780 * metre, 320000, 0],
    [28 + 850 * metre, 330000, 5], [28 + 1100 * metre, 350000, 15]]);
  const written = [['halt', WAY, 270000, 330000], ['halt', 'Test Station', 100000, 230000]];
  assert.deepEqual(entriesOf(app), written);
  // The log, newest first, has the later stop on top; the clock's line calls it the last.
  assert.deepEqual(titles(app), [WAY, 'Test Station (TST)']);
  assert.match(lineText(app.elements['clock-log'].children[0]), /^▸ Last: On the way \(0\.78 km from Test Station\) · /);

  // ---- On past the next station, fastest after the second stop: the speed notes say between which two that was.
  glide(app, [[28.03, 500000, 20], [28.05, 620000, 10], [28.053, 640000, 10]]);
  assert.deepEqual(titles(app), ['Next Station (NXT)', WAY, 'Test Station (TST)']);
  assert.match(app.elements['speed-notes'].children[0].textContent,
    /^Top speed: 72 km\/h at \S+, between On the way \(0\.78 km from Test Station\) and Next Station \(NXT\)\.$/);
  // The clock's log, opened.
  app.elements['clock-full'].onclick();
  app.elements['clock-log'].onclick();
  assert.deepEqual(app.elements['clock-log'].children.slice(1).map(row => row.children[0].textContent),
    ['Next Station (NXT)', WAY, 'Test Station (TST)']);

  // ---- The CSV and the PDF, oldest first.
  const inOrder = ['Test Station', WAY, 'Next Station'];
  assert.deepEqual(app.context.logRows().map(row => row[0]), inOrder);
  assert.deepEqual(csvParts(app.context.logCsv()).rows.map(row => row.split(',')[0]), inOrder.map(name => `"${name}"`));
  const pdf = app.context.logPdf(), places = ['(TST)', '(On the way', '(NXT)'].map(text => pdf.indexOf(text));
  assert.ok(places[0] > 0 && places[0] < places[1] && places[1] < places[2], `in the PDF at ${places}`);

  // ---- The log itself stays as it was written: the joining of a station's entries goes by that (addStation).
  assert.deepEqual(entriesOf(app).slice(0, 2), written);

  // ---- Clear log keeps the journey in that order.
  app.elements.stop.onclick();
  app.elements.clear.onclick();
  assert.deepEqual(app.context.readLogHistory()[0].rows.map(row => row[0]), inOrder);

  // ---- A log already on the phone, written out of order: the clock's opened log has the last five by their times.
  const pass = (n, t) => ({name: `Station ${n}`, id: `S${n}`, source: 'DataMeet + project fallback', near: 10, type: 'pass', t});
  const jumbled = setup(stationFetcher([['TST', 'Test Station', 28, 77]]),
    [['trainlog', JSON.stringify([pass(2, 2000), pass(1, 1000), pass(4, 4000), pass(6, 6000), pass(3, 3000), pass(5, 5000)])]]);
  assert.deepEqual(titles(jumbled), [6, 5, 4, 3, 2, 1].map(n => `Station ${n} (S${n})`));
  jumbled.elements['clock-full'].onclick();
  jumbled.elements['clock-log'].onclick();
  assert.deepEqual(jumbled.elements['clock-log'].children.slice(1).map(row => row.children[0].textContent),
    [6, 5, 4, 3, 2].map(n => `Station ${n} (S${n})`));

  // ---- A journey kept in Log history by an earlier version, its rows as they were written (and a station passed under
  // Arrival, as up to version 100201): it is read in order of time, its card and its CSV too. A row with no time at
  // all comes last.
  const T = Date.UTC(2026, 10, 13, 5, 0); // 10:30 in the phone's time (India)
  const rows = [['Lost Station', 'LST', 'pass', '', null, '', '', ''], ['Next Station', 'NXT', 'pass', '', T + 900000, 52, '', ''],
    ['On the way (0.78 km from Test Station)', '', 'halt', T + 300000, T + 350000, '', '', ''],
    ['Test Station', 'TST', 'halt', T, T + 120000, '', '', ''], ['Middle Station', 'MID', 'pass', T + 600000, '', 50, '', '']];
  const older = setup(stationFetcher([['TST', 'Test Station', 28, 77]]),
    [['safar-log-history', JSON.stringify([{saved: T + 990000, details: {}, rows}])]]);
  const [kept] = older.context.readLogHistory();
  assert.deepEqual(kept.rows.map(row => row[0]), ['Test Station', WAY, 'Middle Station', 'Next Station', 'Lost Station']);
  assert.deepEqual(csvParts(older.context.logCsv(kept)).rows.map(row => row.split(',')[1]), ['"TST"', '""', '"MID"', '"NXT"', '"LST"']);
  older.elements['menu-history'].onclick();
  const [, line, more] = older.elements['history-list'].children[0].children;
  assert.equal(line.textContent, 'Test Station to Lost Station · 5 entries');
  assert.deepEqual(more.children[1].children.map(li => li.textContent), ['Test Station (TST): halt 10:30 to 10:32',
    `${WAY}: halt 10:35 to 10:35`, 'Middle Station (MID): passed 10:40 at 50 km/h', 'Next Station (NXT): passed 10:45 at 52 km/h',
    'Lost Station (LST): passed ?']);
};
