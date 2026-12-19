// Log history (history.js): each journey cleared from the main screen kept whole, the last 10, newest first; its log
// seen again, downloaded as CSV or PDF as it was, or deleted.
const assert = require('assert');
const {html, setup, stationFetcher} = require('./helpers.cjs');

module.exports = async function logHistoryChecks() {
  const T = Date.UTC(2026, 10, 13, 5, 0); // 10:30 in the phone's time (India)
  const trip = [
    {name: 'Native Station', id: 'NAT', source: 'DataMeet + project fallback', near: 40, type: 'pass', t: T, kmh: 52},
    {name: 'Halt', id: 'HLT', source: 'OpenStreetMap', near: 60, type: 'halt', arr: T + 600000, dep: T + 720000, remark: 'Home Signal ON'}];
  // The speed record: 61 km/h on the way to the station, 64 on the way to the halt.
  const speed = [[T - 60000, 48], [T - 50000, 61], [T + 120000, 64], [T + 130000, 30]];
  const details = {date: '2026-11-13', trainno: 'GPTH', bp: '97.92', 'lp-name': 'RAM KUMAR II'};
  const fetcher = () => stationFetcher([['NAT', 'Native Station', 28, 77]]);
  const saved = [];
  const nativeFiles = {isNativePlatform: () => true,
    Plugins: {SafarFiles: {saveText: async options => { saved.push(options); return {saved: true, name: options.name}; }}}};
  const app = setup(fetcher(), [['trainlog', JSON.stringify(trip)], ['safar-train-details', JSON.stringify(details)],
    ['safar-speed', JSON.stringify(speed)]], nativeFiles);
  const made = new Date(Date.UTC(2026, 10, 13, 9, 15));
  const csvBefore = app.context.logCsv(), pdfBefore = app.context.logPdf(made);
  assert.ok(csvBefore.includes('"Native Station","NAT",pass,,2026-11-13 10:30:00,52,61,'));
  assert.ok(csvBefore.includes('"Halt","HLT",halt,2026-11-13 10:40:00,2026-11-13 10:42:00,,64,"Home Signal ON"'));

  // ---- "Clear log": the journey goes to Log history whole, its log and its train details; the log, the speed record
  // and the route go as before. Its CSV and its PDF are then as they were, top speeds on the way too (worked out as it
  // was kept, as the speed record goes with the log).
  const asked = [];
  app.context.confirm = question => { asked.push(question); return true; };
  app.elements.clear.onclick();
  assert.deepEqual(asked, ['Clear the log and choose a new route? The whole journey is kept in Log history (the last 10).']);
  assert.equal(app.store.has('trainlog'), false);
  assert.equal(app.store.has('safar-speed'), false);
  const kept = JSON.parse(app.store.get('safar-log-history'));
  assert.equal(kept.length, 1);
  assert.deepEqual(kept[0].details, details);
  assert.deepEqual(kept[0].rows, [['Native Station', 'NAT', 'pass', '', T, 52, 61, ''],
    ['Halt', 'HLT', 'halt', T + 600000, T + 720000, '', 64, 'Home Signal ON']]);
  assert.ok(Number.isFinite(kept[0].saved));
  const [journey] = app.context.readLogHistory();
  assert.equal(app.context.logCsv(journey), csvBefore);
  assert.equal(app.context.logPdf(made, journey), pdfBefore);
  // The train details stay for the next train until "Empty the form", as before.
  assert.ok(app.store.has('safar-train-details'));

  // ---- The Log history page, from the menu: a card for the journey, when it began and its train, from where to where
  // in how many entries, its log opened with a tap, and its buttons.
  app.elements['menu-history'].onclick();
  assert.equal(app.elements['page-history'].hidden, false);
  assert.equal(app.elements['history-empty'].hidden, true);
  const cards = app.elements['history-list'].children;
  assert.equal(cards.length, 1);
  const [title, line, more, buttons, said] = cards[0].children;
  assert.deepEqual([title.textContent, line.textContent], ['13/11/2026 10:30 · Train No GPTH', 'Native Station to Halt · 2 entries']);
  assert.deepEqual([more.children[0].textContent, more.children[1].children.map(li => li.textContent)], ['Show the log',
    ['Native Station (NAT): passed 10:30 at 52 km/h', 'Halt (HLT): halt 10:40 to 10:42, Home Signal ON']]);
  // A journey kept by version 100201 had a station passed with its time under Arrival: it reads with it under
  // Departure, as a journey kept now has it, and begins then.
  const oldRows = [['Native Station', 'NAT', 'pass', T, '', 52, '', ''], ['Halt', 'HLT', 'halt', T + 600000, T + 720000, '', '', '']];
  const older = setup(fetcher(), [['safar-log-history', JSON.stringify([{saved: T + 900000, details: {}, rows: oldRows}])]]);
  const olderKept = older.context.readLogHistory();
  assert.deepEqual(olderKept[0].rows, [['Native Station', 'NAT', 'pass', '', T, 52, '', ''], oldRows[1]]);
  assert.equal(older.context.journeyStart(olderKept[0]), T);
  // A stop on the way (no code) where the train still stood as the log was cleared: no departure yet.
  assert.equal(app.context.historyLine(['On the way', '', 'halt', T, null, '', '', '']), 'On the way: halt from 10:30');
  // From where to where: the first station and the last, not a stop on the way.
  const station = ['Native Station', 'NAT', 'pass', T, '', 52, '', ''], halt = ['Halt', 'HLT', 'halt', T + 600000, T + 720000, '', '', ''];
  const way = ['On the way (1.20 km from Native Station)', '', 'halt', T + 60000, T + 120000, '', '', ''];
  const span = rows => app.context.historyCard({saved: T, details: {}, rows}).children[1].textContent;
  assert.deepEqual([span([station, way, halt, way]), span([way, station, way]), span([way]), span([station, way, station])],
    ['Native Station to Halt · 4 entries', 'Native Station · 3 entries', '1 entry', 'Native Station · 3 entries']);
  assert.deepEqual(buttons.children.map(b => b.textContent), ['CSV download', 'PDF download', 'Delete']);
  // Its CSV and PDF, named for when the journey began, saved as the main screen's are; the card says where.
  await buttons.children[0].onclick();
  assert.deepEqual([saved[0].name, saved[0].mimeType, saved[0].text], ['train-log-2026-11-13-1030.csv', 'text/csv', csvBefore]);
  assert.deepEqual([said.hidden, said.textContent], [false, 'Saved to Download: train-log-2026-11-13-1030.csv']);
  await buttons.children[1].onclick();
  assert.deepEqual([saved[1].name, saved[1].mimeType], ['train-log-2026-11-13-1030.pdf', 'application/pdf']);
  assert.equal(saved[1].text.replace(/\(Made on [^)]*\)/, ''), pdfBefore.replace(/\(Made on [^)]*\)/, ''));
  assert.equal(said.textContent, 'Saved to Download: train-log-2026-11-13-1030.pdf');
  // The main screen's buttons now save the journey now (an empty log), named for now.
  await app.elements.csv.onclick();
  assert.match(saved[2].name, /^train-log-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/);
  assert.ok(!saved[2].text.includes('Native Station'));

  // ---- At most 10 journeys, newest first; the oldest go. A Clear log with nothing logged keeps nothing.
  let store = [...app.store];
  for (let n = 1; n <= 11; n++) {
    const next = setup(fetcher(), [...store.filter(([key]) => key !== 'trainlog'),
      ['trainlog', JSON.stringify([{...trip[0], name: `Station ${n}`, t: T + n * 86400000}])]]);
    next.elements.clear.onclick();
    store = [...next.store];
  }
  const ten = JSON.parse(new Map(store).get('safar-log-history'));
  assert.deepEqual(ten.map(j => j.rows[0][0]), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map(n => `Station ${n}`));
  assert.match(html, /The last 10 journeys are kept on this phone, newest first\./);
  const nothing = setup(fetcher(), store);
  nothing.elements.clear.onclick();
  assert.equal(nothing.store.get('safar-log-history'), new Map(store).get('safar-log-history'));

  // ---- The phone short of room: the oldest go until the journey fits. With no room even for it alone, the log is
  // deleted only when the guard says so, and the history stays as it was.
  const roomFor = (one, most) => {
    const keep = one.context.localStorage.setItem;
    one.context.localStorage.setItem = (key, value) => {
      if (key === 'safar-log-history' && JSON.parse(value).length > most) throw new Error('QuotaExceededError');
      keep(key, value);
    };
  };
  const tight = setup(fetcher(), [...store.filter(([key]) => key !== 'trainlog'), ['trainlog', JSON.stringify(trip)]]);
  roomFor(tight, 3);
  tight.elements.clear.onclick();
  assert.deepEqual(JSON.parse(tight.store.get('safar-log-history')).map(j => j.rows[0][0]), ['Native Station', 'Station 11', 'Station 10']);
  const full = () => {
    const one = setup(fetcher(), [...store.filter(([key]) => key !== 'trainlog'), ['trainlog', JSON.stringify(trip)]]);
    roomFor(one, 0);
    return one;
  };
  const refused = full(), questions = [];
  refused.context.confirm = question => { questions.push(question); return questions.length === 1; };
  refused.elements.clear.onclick();
  assert.equal(questions[1], 'The phone has no room to keep this journey in Log history. Delete its log anyway? (CSV download or PDF download keeps it in a file.)');
  assert.equal(refused.store.get('trainlog'), JSON.stringify(trip));
  assert.equal(refused.store.get('safar-log-history'), new Map(store).get('safar-log-history'));
  const anyway = full();
  anyway.elements.clear.onclick();
  assert.equal(anyway.store.has('trainlog'), false);
  assert.equal(anyway.store.get('safar-log-history'), new Map(store).get('safar-log-history'));

  // ---- Delete: asked first, then gone from the list and the phone, the page saying so.
  const deleting = setup(fetcher(), store);
  deleting.elements['menu-history'].onclick();
  assert.equal(deleting.elements['history-list'].children.length, 10);
  deleting.context.confirm = () => false;
  deleting.elements['history-list'].children[0].children[3].children[2].onclick();
  assert.equal(JSON.parse(deleting.store.get('safar-log-history')).length, 10);
  deleting.context.confirm = () => true;
  deleting.elements['history-list'].children[0].children[3].children[2].onclick();
  assert.deepEqual(JSON.parse(deleting.store.get('safar-log-history')).map(j => j.rows[0][0]).slice(0, 2), ['Station 10', 'Station 9']);
  assert.equal(deleting.elements['history-list'].children.length, 9);
  assert.deepEqual([deleting.elements['history-status'].hidden, deleting.elements['history-status'].textContent], [false, 'Deleted from Log history.']);

  // ---- None kept yet, or what is kept not a list of journeys: the page says there is none, and Clear log keeps
  // the journey all the same.
  for (const odd of [null, '{x', '[1, {"saved": "x"}, {"saved": 5, "rows": [], "details": []}]']) {
    const empty = setup(fetcher(), [['trainlog', JSON.stringify(trip)], ...(odd ? [['safar-log-history', odd]] : [])]);
    empty.elements['menu-history'].onclick();
    assert.deepEqual([empty.elements['history-empty'].hidden, empty.elements['history-list'].children.length], [false, 0]);
    empty.elements.clear.onclick();
    assert.equal(JSON.parse(empty.store.get('safar-log-history')).length, 1);
  }
};
