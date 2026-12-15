// The crew scanner on the Train details page: what is read on CMS's sign-on screen (readCrew), and the page's "Scan
// LP/ALP" with its list to tick. The screens here are made up, in the layout of a real one, with other names, crew
// IDs and numbers.
const {assert, setup, flush, stationFetcher, scanned} = require('./helpers.cjs');

// A photo of CMS's sign-on screen, as the reader reads it: the browser's bar, the box saying the guard is signed in
// with the crew's lines, and its welcome under them.
const LP = 'RAM KUMAR II (DFC)(XYZ1234) - LPG (919876543210)', ALP = 'SHYAM SUNDAR(DFC)(XYZ5678) - SALP (919123456789)';
const screen = (...crew) => [
  [60, [560, 'Dec 12 14:28']],
  [150, [70, 'CMS'], [560, 'x'], [650, '+']],
  [230, [60, '10.0.0.1/CMS/JSP/freight/crew-sign-on.do']],
  [330, [480, 'You have been signed in'], [1220, 'Hold Page']],
  [390, [460, 'LIST OF ASSOCIATED CREW -']],
  ...crew.map((cells, i) => [430 + 40 * i, ...(typeof cells === 'string' ? [[280, cells]] : cells)]),
  [1450, [280, 'Welcome In Crew Management System']],
  [1500, [330, 'WE WISH YOU A SAFE JOURNEY']]];
const both = {'lp-name': 'RAM KUMAR II', 'lp-hq': 'XYZ', 'lp-id': 'XYZ1234', 'lp-cug': '9876543210',
  'alp-name': 'SHYAM SUNDAR', 'alp-hq': 'XYZ', 'alp-id': 'XYZ5678', 'alp-cug': '9123456789'};

module.exports = async () => {
  const page = setup(stationFetcher([['XYZ', 'Test Lobby', 25, 83], ['CXYZ', 'Other Lobby', 25.5, 83.5]]));
  await flush();
  const {readCrew} = page.context;
  const plain = value => JSON.parse(JSON.stringify(value));
  const crewOf = (rows, options) => plain(readCrew(scanned(rows, options)));

  // ---- What is read on the screen: the Loco Pilot's and the Assistant Loco Pilot's name, H/Q (the crew ID's lobby),
  // crew ID and CUG (the mobile number without its 91), on a straight photo or a slanted one.
  assert.deepEqual(crewOf(screen(LP, ALP)), both);
  assert.deepEqual(crewOf(screen(LP, ALP), {slope: -0.04}), both);
  assert.deepEqual(crewOf(screen(LP, ALP), {slope: 0}), both);
  // A reader's slips: Ill for II and III, a dash read as a dot or ~, other brackets, a letter in a number, a number
  // read with +91 and spaces.
  assert.deepEqual(crewOf(screen('RAM KUMAR Ill (DFC)(XYZ1234) . LPG (9198765432lO)',
    'SHYAM SUNDAR[DFC]{XYZ5678} ~ SALP [+91 91234 56789]')), {...both, 'lp-name': 'RAM KUMAR III'});
  assert.deepEqual(crewOf(screen('RAM KUMAR lI (DFC)(XYZl234) LPG (919876543210)', ALP)), both);
  assert.deepEqual(crewOf(screen('RAM KUMAR || (DFC)(XYZ1234) - LPG (919876543210)', ALP)), both);
  // A reader's stray marks after a name, or in it, are no part of it, and the crew ID is still read whole.
  assert.deepEqual(crewOf(screen('RAM KUMAR II] (DFC)(XYZ1234) . LPG (919876543210)', 'SHYAM ~ SUNDAR“(DFC)(XYZ5678) - SALP (919123456789)')), both);
  // The brackets between the mark and the crew ID misread (X, or none): the mark is no part of the lobby, which is a
  // station's code.
  assert.deepEqual(crewOf(screen(LP, 'SHYAM SUNDAR (DFCXXYZ5678) - SALP (919123456789)')), both);
  assert.deepEqual(crewOf(screen(LP, 'SHYAM SUNDAR(DFC)XYZ5678) - SALP (919123456789)')), both);
  // A bracket read as a letter before the lobby's code (I or C for the "("): not part of it. A code that is a
  // station's is kept whole, whatever its first letter, and so is one that is no station's code.
  assert.deepEqual(crewOf(screen(LP, 'SHYAM SUNDAR(DFC)IXYZ5678) - SALP (919123456789)')), both);
  assert.deepEqual(crewOf(screen('RAM KUMAR II (DFC)CXYZ1234) - LPG (919876543210)', ALP))['lp-id'], 'CXYZ1234');
  assert.deepEqual(crewOf(screen('RAM KUMAR II (DFC)(CQQQ1234) - LPG (919876543210)', ALP))['lp-hq'], 'CQQQ');
  assert.deepEqual(crewOf(screen('RAM KUMAR II (DFC)(KXYZ1234) - LPG (919876543210)', ALP))['lp-hq'], 'XYZ');
  // A glare across a name: its marks (==) left out, the name kept whole, whether the reader split the line there or not.
  assert.deepEqual(crewOf(screen(LP, [[280, 'SHYAM'], [380, '~~'], [420, 'SUNDAR(DFC)(XYZ5678) - SALP (919123456789)']])), both);
  assert.deepEqual(crewOf(screen(LP, 'SHYAM == SUNDAR(DFC)(XYZ5678) - SALP (919123456789)')), both);
  assert.deepEqual(crewOf(screen(LP, 'SHYAM SUNDAR(DFC)(XYZ5678) == SALP (919123456789)')), both);
  // A line run on to the next one; the list's heading on the line of the first.
  assert.deepEqual(crewOf(screen('RAM KUMAR II (DFC)(XYZ1234) - LPG', [[600, '(919876543210)']], ALP)), both);
  assert.deepEqual(crewOf([[390, [100, 'LIST OF ASSOCIATED CREW - ' + LP]], [430, [280, ALP]]]), both);
  assert.deepEqual(crewOf([[390, [100, 'LIST OF ASSOCIATED CREW ' + LP]], [430, [280, ALP]]]), both);
  // Both on one line, as a wide screen can show them.
  assert.deepEqual(crewOf([[390, [60, LP + ' ' + ALP]]]), both);
  // Whose box a line is for goes by the designation, not the order; a guard's line is left out, and of two Loco
  // Pilots the first is taken.
  assert.deepEqual(crewOf(screen(ALP, 'MOHAN LAL (XYZ0001) - GG (919000000001)', LP, 'HARI OM (XYZ2222) - LPM (919000000002)')), both);
  // What was not read is left out: a name that a glare left one letter of, a number too short to be a mobile's, an
  // Assistant Loco Pilot not on the screen.
  assert.deepEqual(crewOf(screen('i (DFC)(XYZ1234) - LPG (919876543210)', 'SHYAM SUNDAR(DFC)(XYZ5678) - SALP (91912345)')),
    {'lp-hq': 'XYZ', 'lp-id': 'XYZ1234', 'lp-cug': '9876543210', 'alp-name': 'SHYAM SUNDAR', 'alp-hq': 'XYZ', 'alp-id': 'XYZ5678'});
  assert.deepEqual(crewOf(screen(LP)), {'lp-name': 'RAM KUMAR II', 'lp-hq': 'XYZ', 'lp-id': 'XYZ1234', 'lp-cug': '9876543210'});
  // A number that is no mobile's: a landline's, or one with a digit too many.
  for (const number of ['915123456789', '9191234567890']) {
    assert.equal(crewOf(screen(LP, `SHYAM SUNDAR(DFC)(XYZ5678) - SALP (${number})`))['alp-cug'], undefined);
  }
  // A line whose designation was not read is no one's: the next line's name is not taken for it.
  const alpOnly = {'alp-name': 'SHYAM SUNDAR', 'alp-hq': 'XYZ', 'alp-id': 'XYZ5678', 'alp-cug': '9123456789'};
  assert.deepEqual(crewOf(screen('RAM KUMAR II (DFC)(XYZ1234) -', ALP)), alpOnly);
  assert.deepEqual(crewOf(screen('RAM KUMAR II (DFC)(XYZ1234', ALP)), alpOnly);
  // A lobby that is no station's code is kept as it was read, for the guard to see: a short one as a lobby, a long one
  // (a mark run into it) whole.
  assert.deepEqual(crewOf(screen('RAM KUMAR II (DFC)(QQQ1234) - LPG (919876543210)')),
    {'lp-name': 'RAM KUMAR II', 'lp-hq': 'QQQ', 'lp-id': 'QQQ1234', 'lp-cug': '9876543210'});
  assert.equal(crewOf(screen('RAM KUMAR II (DFCXQQQQ1234) - LPG (919876543210)'))['lp-id'], 'DFCXQQQQ1234');
  // Nothing of a crew on a page that is none.
  for (const nothing of [null, {}, {lines: 'x'}, {lines: [{text: 'Hello'}, {text: 7, box: [0, 0, 1, 1]}]},
    scanned([[100, [50, 'A shopping list'], [600, 'Milk 2']]]), scanned([[312, [90, 'BPC No.'], [405, '50001234567']]]),
    scanned(screen('RAM KUMAR (XYZ1234)', 'Dec 12 14:28 (919876543210)'))]) {
    assert.deepEqual(plain(readCrew(nothing)), {});
  }

  // ---- The page: no "Scan LP/ALP" in a browser; in the app, a scan shows what was read with a tick each, the H/Q's
  // note and what a box has now if it is something else, and what was not read; "Fill in" puts the ticked ones in
  // their boxes, marked, and keeps them. Scan BPC is not touched.
  page.elements['details-open'].onclick();
  assert.equal(page.elements['crew-card'].hidden, true);
  const answers = [];
  const scanner = {scan: () => answers.shift()};
  const app = setup(stationFetcher([['XYZ', 'Test Lobby', 25, 83]]),
    [['safar-train-details', JSON.stringify({date: '2026-12-15', 'lp-cug': '9000000000'})]],
    {isNativePlatform: () => true, Plugins: {SafarScan: scanner}});
  await flush();
  const el = id => app.context.document.getElementById(id);
  el('menu-train').onclick();
  assert.deepEqual([el('crew-card').hidden, el('bpc-card').hidden], [false, false]);
  // Scan BPC's list and line, never shown.
  const bpcUntouched = () => el('bpc-review').hidden !== false && !el('bpc-status').textContent && !el('bpc-list').children.length;
  const rows = () => el('crew-list').children.map(item => [item.children[0].checked, ...item.children.slice(1).map(c => c.textContent)]);
  answers.push(Promise.resolve(scanned(screen(LP, ALP))));
  el('crew-scan').onclick();
  assert.equal(el('crew-scan').disabled, true);
  assert.match(el('crew-status').textContent, /^Scan the CMS screen where it lists the crew/);
  await flush();
  assert.deepEqual([el('crew-scan').disabled, el('crew-review').hidden, el('crew-status').hidden], [false, false, true]);
  assert.deepEqual(rows(), [
    [true, 'Loco Pilot Name', 'RAM KUMAR II'],
    [true, 'Loco Pilot H/Q', 'XYZ', 'From the crew ID'],
    [true, 'Loco Pilot ID', 'XYZ1234'],
    [true, 'LP CUG', '9876543210', 'Now: 9000000000'],
    [true, 'Assistant Loco Pilot Name', 'SHYAM SUNDAR'],
    [true, 'Assistant Loco Pilot H/Q', 'XYZ', 'From the crew ID'],
    [true, 'Assistant Loco Pilot ID', 'XYZ5678'],
    [true, 'ALP CUG', '9123456789']]);
  assert.equal(el('crew-missing').textContent, '');
  assert.ok(bpcUntouched());
  // The LP's CUG is left as it was (unticked).
  el('crew-list').children[3].children[0].checked = false;
  el('crew-fill').onclick();
  assert.equal(el('crew-review').hidden, true);
  assert.deepEqual(JSON.parse(app.store.get('safar-train-details')), {date: '2026-12-15', 'lp-name': 'RAM KUMAR II',
    'lp-hq': 'XYZ', 'lp-id': 'XYZ1234', 'alp-name': 'SHYAM SUNDAR', 'alp-hq': 'XYZ', 'alp-id': 'XYZ5678',
    'lp-cug': '9000000000', 'alp-cug': '9123456789'});
  assert.equal(el('crew-status').textContent, 'Filled in 7 boxes from the CMS screen, marked yellow. Please check them.');
  assert.deepEqual(['lp-name', 'lp-cug', 'alp-id', 'alp-cug', 'guard-name'].map(key => el('td-' + key).className || ''),
    ['from-cms', '', 'from-cms', 'from-cms', '']);
  // A box changed loses its mark; emptying the form, all of them.
  el('td-lp-name').value = 'RAM KUMAR';
  el('td-lp-name').oninput();
  assert.deepEqual([el('td-lp-name').className, el('td-lp-id').className], ['', 'from-cms']);
  el('td-clear').onclick();
  assert.equal(el('td-lp-id').className, '');

  // What was not read is said; nothing ticked fills in nothing; Cancel fills in nothing.
  answers.push(Promise.resolve(scanned(screen('i (DFC)(XYZ1234) - LPG (919876543210)', 'SHYAM SUNDAR(DFC)(XYZ5678) - SALP'))));
  el('crew-scan').onclick();
  await flush();
  assert.equal(el('crew-missing').textContent, 'Not read on this screen: Loco Pilot Name, ALP CUG.');
  for (const item of el('crew-list').children) item.children[0].checked = false;
  el('crew-fill').onclick();
  assert.deepEqual([el('crew-review').hidden, el('crew-status').textContent], [true, 'Nothing was filled in.']);
  answers.push(Promise.resolve(scanned(screen(LP, ALP))));
  el('crew-scan').onclick();
  await flush();
  el('crew-cancel').onclick();
  assert.deepEqual([el('crew-review').hidden, el('crew-status').hidden, el('td-lp-name').value], [true, true, '']);
  // A scan given up, a picture with no crew on it, a scanner that did not open, one still downloading, and anything
  // else each say so.
  const says = async answer => {
    answers.push(answer);
    el('crew-scan').onclick();
    await flush();
    assert.equal(el('crew-review').hidden, true);
    return el('crew-status').textContent;
  };
  assert.equal(await says(Promise.resolve({cancelled: true})), 'No page was scanned.');
  assert.equal(await says(Promise.resolve(scanned([[100, [50, 'A shopping list']]]))),
    'No Loco Pilot or Assistant Loco Pilot could be read on that picture. Please scan the CMS screen again: its list of associated crew, straight on and sharp, without glare.');
  assert.equal(await says(Promise.reject(Object.assign(new Error('UNSUPPORTED'), {code: 'NO_SCANNER'}))),
    'The scanner did not open (UNSUPPORTED). It needs Google Play services, and the internet the first time.');
  assert.equal(await says(Promise.reject(Object.assign(new Error('The text reader is still being downloaded.'), {code: 'DOWNLOAD'}))),
    'The text reader is still being downloaded.');
  assert.equal(await says(Promise.reject(new Error('boom'))), 'The crew could not be read (boom). Please try again.');
  assert.ok(bpcUntouched());
  // While the scanner is open, a second tap does not open it again.
  let open = 0;
  scanner.scan = () => { open++; return new Promise(() => {}); };
  el('crew-scan').onclick();
  el('crew-scan').onclick();
  assert.deepEqual([el('crew-scan').disabled, open], [true, 1]);
};
