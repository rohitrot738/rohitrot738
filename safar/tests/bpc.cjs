// The BPC scanner on the Train details page: what is read on a Brake Power Certificate (readBpc), and the page's
// "Scan BPC" with its list to tick. The pages here are made up, in the layouts of two real BPCs (a closed-circuit
// rake's and a premium rake's), with other numbers and no names.
const {assert, setup, flush, stationFetcher} = require('./helpers.cjs');

// A page as the scanner reads it: rows of [x, text] cells at a height, the page slanted (each line's corners say
// so), and the lines in no particular order, as ML Kit gives them, by blocks.
function scanned(rows, {slope = 0.03, codes = []} = {}) {
  const lines = [];
  for (const [y, ...cells] of rows) {
    for (const [x, text] of cells) {
      const width = 13 * text.length, height = 28, top = y + slope * x, end = top + slope * width;
      lines.push({text, box: [x, Math.round(Math.min(top, end)), x + width, Math.round(Math.max(top, end) + height)],
        corners: [[x, top], [x + width, end], [x + width, end + height], [x, top + height]].map(p => p.map(Math.round))});
    }
  }
  const order = lines.map((line, i) => [(i * 7919) % lines.length, line]).sort((p, q) => p[0] - q[0]);
  return {width: 1654, height: 2339, lines: order.map(p => p[1]), codes};
}

// A closed-circuit rake's BPC (yellow, from a twin depot), its Hindi read as the Latin reader makes it out.
const closedRows = [
  [80, [480, 'BRAKE POWER CERTIFICATE OF AIR BRAKE (GOODS) CLOSE CIRCUIT RAKES']],
  [190, [60, 'is'], [235, 'CONV.+ESCORTS BMBS'], [530, '30'], [600, 'KBD'], [690, '9'], [805, 'KBD11'], [950, '5'],
    [1065, 'KBD BMBS %'], [1260, '18.75%']],
  [270, [90, 'Hfr (urern/Hsvr/v) / ISSUED BY (ExamPoint/Division/Rly)'], [835, 'DRY/GMO-YARD/DHN/ECR (Twin Depot)']],
  [312, [90, 'URT YT Hreeit / BPC No.'], [405, '50001234567'], [755, 'fRAte / Date'], [915, '03-10-2026'],
    [1175, '( Twin Pipe Rake )']],
  [355, [60, 'aE da ura YHI Ya35 fa a f tey HI 6 06-11-2026'], [670, 'IT/OR'], [765, 'fe. #t. 3 7 Gt t 1/10000'],
    [1085, 'oyrSis g'], [1340, 'XYZ 010126000001']],
  [392, [60, 'This BPC is valid for 35 days, i.e. upto'], [760, 'KMs,whichever is earlier'], [1100, 'FOIS ID']],
  [440, [60, 'G fraila TRIG/NOMINATED CLOSED CIRCUIT']],
  [480, [60, 'EMM-FOIS ait at RcH/ FMM-FOIS linking status'], [670, 'Yes'], [850, 'ft s a BIt/BPC count by Twin Depot']],
  [520, [60, 'tar / Rake Name'], [310, 'XYZ-TEST-121212'], [840, 'ia sr / Base Depot'], [1090, 'XYZ (Test Yard)/ABC/WCR']],
  [600, [45, 'A further grace period of 5 days is allowed if the rake is moving towards the base depot.']],
  [690, [50, '1. g Hen / Train No. XYZ-TEST-121212'], [850, '2. si den / Loco No'], [1190, '31234']],
  [730, [50, '3. TR Te / Load & Stock'], [670, '48'], [850, '4. y a fae/ Total No. of Bk. Cyls'], [1460, '96']],
  [772, [50, '5. h a e / No. of Operating Cyls.'], [670, '94'], [850, '6. a uTar % / Brake Power %'], [1460, '97.92']],
  [815, [50, '7. TE R e / Engine on Train (Time)'], [670, '09:05:00'], [850, '8. g Gary dR / Air Pressure ready at'],
    [1460, '10:00:00']],
  [880, [60, 'Air Pressure on Departure'], [505, 'BP Pressure in KG/CM2'], [860, 'FP Pressure in KG/CM2 (in case of Twin pipe rakes)']],
  [920, [60, 'nr  / In Locomotive'], [505, '5'], [860, '6']],
  [960, [60, 'h a / In Brake Van'], [505, '4.8'], [860, '5.8']],
  [1050, [60, 'A. tit IR / LIST OF WAGONS IN ORDER']],
  [1140, [50, 'S.No'], [145, 'Wagon(Owner/Number/Type/IR'], [590, 'S.No'], [690, 'Wagon(Owner/Number/Type/IR'],
    [1130, 'S.No'], [1220, 'Wagon(Owner/Number/Type/IR']],
  [1225, [45, '1 X'], [140, 'SECR 30000000001 BVZI 100'], [595, '17'], [688, 'WCR 30000000017 BOXNHL 100/75 100/100'],
    [1130, '33'], [1223, 'ECR 30000000033 BOXNHL 100/75 100/100']],
  [1252, [45, '2'], [140, 'WCR 30000000002 BOXNHL 100/75 100/100'], [595, '18'], [688, 'ECoR 30000000018 BOXNHSM1 75/60'],
    [1130, '34'], [1223, 'SER 30000000034 BOXNM2 100/75 100/100']],
  [1279, [45, '3'], [140, 'SER 30000000003 BOXNM2 100/75 100/100'], [595, '19'], [688, 'ECR 30000000019 BOXNHL 100/75 100/100'],
    [1130, '47'], [1223, 'NR 30000000047 BOXNHL 100/75 100/100']],
  [1306, [45, '4'], [140, 'WCR 30000000004 BOXNHL 100/75 100/100'], [595, '20'], [688, 'CR 30000000020 BOXNHL 100/75 100/100'],
    [1130, '48 X'], [1223, 'ECoR 30000000048 BVCM 100']],
  [2120, [1270, 'SSE/JE (C&W)'], [120, "LOCO PILOT'S NAME & SIGN"], [640, "TRAIN MANAGER'S NAME & SIGN."]]
];
const closed = {trainno: 'XYZ-TEST-121212', engine: '31234', bpc: '50001234567', bpcfrom: 'DRY/GMO-YARD/DHN/ECR',
  issued: '2026-10-03', validity: '03/10/2026 to 06/11/2026', load: '48 BOXNHL', bp: '97.92%', bmbs: '18.75%',
  bptype: 'Twin', last: 'ECoR 30000000048 BVCM'};

// A premium rake's BPC (green, from an exchange yard), which says the rake's speed over two lines.
const premiumRows = [
  [80, [300, 'BRAKE POWER CERTIFICATE OF AIR BRAKE (GOODS) PREMIUM RAKE']],
  [190, [100, 'BMBS'], [400, '22'], [600, 'KBD'], [700, '5'], [1065, 'KBD BMBS %'], [1260, '11.36%']],
  [270, [90, 'ISSUED BY (ExamPoint/Division/Rly)'], [835, 'EXCHANGE YARD-Testpur/R/SECR']],
  [312, [90, 'BPC No.'], [405, '50000120001'], [755, 'Date'], [915, '09-12-2026'], [1175, '( Twin Pipe Rake )']],
  [392, [60, 'Valid upto'], [400, '06-02-2027'], [760, 'or 7500 KMs, whichever is earlier']],
  [690, [50, '1. Train No. TST/ABC/1'], [850, '2. Loco No.'], [1190, '41234']],
  [730, [50, '3. Load & Stock'], [670, '44'], [850, '4. Total No. of Bk. Cyls'], [1460, '87']],
  [772, [50, '5. No. of Operating Cyls.'], [670, '83'], [850, '6. Brake Power %'], [1460, '94.30']],
  [1250, [45, '1'], [140, 'SECR 31000000001 BOSTHSM1'], [595, '23'], [688, 'NFR 31000000023 BRN22.9']],
  [1277, [45, '2'], [140, 'SECR 31000000002 BOSTHSM1'], [595, '44'], [688, 'SWR 31000000044 BRN22.9']],
  [1304, [45, '3'], [140, 'SR 31000000003 BOSTHSM3'], [595, '24'], [688, 'ER 31000000024 BFNS']],
  [1331, [45, '4'], [140, 'SECR 31000000004 BOSTHS']],
  [1600, [1030, 'This rake of composition giving below is allowed to run at maximum speed ......75/']],
  [1640, [1030, '65...kmph in load / empty condition over SECR territory.']]
];
const premium = {trainno: 'TST/ABC/1', engine: '41234', bpc: '50000120001', bpcfrom: 'EXCHANGE YARD-Testpur/R/SECR',
  issued: '2026-12-09', validity: '09/12/2026 to 06/02/2027', load: '44', bp: '94.3%', bmbs: '11.36%', bptype: 'Twin',
  speed: '75/65', last: 'SWR 31000000044 BRN'};

module.exports = async () => {
  const page = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  await flush();
  const {readBpc, bpcRows} = page.context;
  const plain = value => JSON.parse(JSON.stringify(value));

  // ---- Rows: lines level with each other once the page's slant is out, left to right; a line written over another
  // (a wagon put right by hand under the printed one) is a row of its own, however close.
  const texts = read => bpcRows(read).map(row => row.text);
  assert.deepEqual(texts(scanned([[100, [600, 'right'], [100, 'left']], [160, [100, 'under']]], {slope: 0.05})),
    ['left | right', 'under']);
  assert.deepEqual(texts(scanned([[100, [100, 'ECoR 30000000048 BVCM 100']], [112, [110, 'NFR 30000000148 BVCM']]], {slope: 0})),
    ['ECoR 30000000048 BVCM 100', 'NFR 30000000148 BVCM']);

  // ---- What is read: the code's number, else the printed one; the dates as a date box keeps them, the validity as
  // the guard writes it; the shares as the guard writes them; the load with the type most wagons are; the last
  // vehicle, numbered as many as the load. A premium rake's speed, over two lines.
  assert.deepEqual(plain(readBpc(scanned(closedRows, {codes: [{format: 'datamatrix', value: '50001234567'}]}))), closed);
  assert.deepEqual(plain(readBpc(scanned(closedRows))), closed);
  assert.deepEqual(plain(readBpc(scanned(premiumRows, {slope: -0.02}))), premium);
  assert.deepEqual(plain(readBpc(scanned(premiumRows, {slope: 0}))), premium);
  // The square code's number is exact: it is used over a printed one read wrong.
  assert.equal(readBpc(scanned(closedRows, {codes: [{format: 'datamatrix', value: '50001234568'}]})).bpc, '50001234568');
  // The printed number with letters a reader takes for digits; one too short is no number; an 11-digit number alone
  // above the train's details when its label is not read.
  const withBpc = text => closedRows.map(row => row[0] === 312 ? [312, [90, 'URT YT Hreeit / BPC No.'], [405, text]] : row);
  assert.equal(readBpc(scanned(withBpc('5000C2345O7'))).bpc, '50000234507');
  assert.equal(readBpc(scanned(withBpc('5000123'))).bpc, undefined);
  const unlabelled = closedRows.map(row => row[0] === 312 ? [312, [90, 'URT YT Hreeit'], [405, '50001234567']] : row);
  assert.equal(readBpc(scanned(unlabelled)).bpc, '50001234567');
  // A date that is none (31 February) is not one; with no issue date, the date by "upto" is the validity's end.
  const noIssue = closedRows.map(row => row[0] === 312 ? [312, [755, 'fRAte / Date'], [915, '31-02-2026']] : row);
  assert.deepEqual([readBpc(scanned(noIssue)).issued, readBpc(scanned(noIssue)).validity], [undefined, 'upto 06/11/2026']);
  // A date long after the issue (more than 120 days) is not the validity's end, however near its "upto".
  const farDate = closedRows.map(row => row[0] === 392 ? [...row, [1400, 'ROH due 15-08-2028']] : row);
  assert.equal(readBpc(scanned(farDate)).validity, '03/10/2026 to 06/11/2026');
  // A share over 100 (a reader's 409.00 for 100.00) is no share.
  const misread = closedRows.map(row => row[0] === 772 ? [772, [850, '6. Brake Power %'], [1460, '409.00']] : row);
  assert.equal(readBpc(scanned(misread)).bp, undefined);
  // Without the "issued by" label, the place that ends in a railway zone, not the base depot's.
  const noIssuer = closedRows.map(row => row[0] === 270 ? [270, [90, 'Hfr (urern/Hsvr/v)'], [835, 'DRY/GMO-YARD/DHN/ECR (Twin Depot)']] : row);
  assert.equal(readBpc(scanned(noIssuer)).bpcfrom, 'DRY/GMO-YARD/DHN/ECR');
  const onlyDepot = noIssuer.map(row => row[0] === 270 ? [270, [90, 'Hfr']] : row);
  assert.equal(readBpc(scanned(onlyDepot)).bpcfrom, undefined);
  // The last vehicle only when the wagon numbered as many as the load is read: not one before it.
  assert.equal(readBpc(scanned(closedRows.filter(row => row[0] !== 1306))).last, undefined);
  // The list's columns read as one line: every wagon in it, each with its serial number.
  const oneLine = closedRows.map(row => row[0] === 1306 ? [1306, [45, '4 WCR 30000000004 BOXNHL 100/75 100/100 20 CR ' +
    '30000000020 BOXNHL 100/75 100/100 48 X ECoR 30000000048 BVCM 100']] : row);
  assert.deepEqual(plain(readBpc(scanned(oneLine))), plain(closed));
  // A number run into the serial (a speed with no space after it) is not the serial: 100/1048 ECoR ... is no wagon 48.
  const runTogether = closedRows.map(row => row[0] === 1306 ? [1306, [45, '4 WCR 30000000004 BOXNHL 100/1048 X ECoR 30000000048 BVCM']] : row);
  assert.equal(readBpc(scanned(runTogether)).last, undefined);
  // A mark read after the serial number (48/, 48 E: the pen's tick, a bit of the next word), in its cell or alone.
  for (const marked of [[[1130, '48/'], [1223, 'ECoR 30000000048 BVCM 100']], [[1130, '48 E'], [1223, 'ECoR 30000000048 BVCM 100']],
    [[1130, '48/ ECoR 30000000048 BVCM 100']]]) {
    const markedRows = closedRows.map(row => row[0] === 1306 ? [1306, ...row.slice(1, 5), ...marked] : row);
    assert.equal(readBpc(scanned(markedRows)).last, 'ECoR 30000000048 BVCM', JSON.stringify(marked));
  }
  // "in case of Twin pipe rakes" is not the rake's type; nothing of a BPC on a page that is none.
  assert.equal(readBpc(scanned([[880, [860, 'FP Pressure in KG/CM2 (in case of Twin pipe rakes)']]])).bptype, undefined);
  for (const nothing of [null, {}, {lines: 'x'}, {lines: [{text: 'Hello'}, {text: 7, box: [0, 0, 1, 1]}, {text: 'x', box: [5, 5, 1, 9]}]},
    scanned([[100, [50, 'A shopping list'], [600, 'Milk 2']]])]) {
    assert.deepEqual(plain(readBpc(nothing)), {});
  }

  // ---- The page: no "Scan BPC" in a browser; in the app, a scan shows what was read with a tick each (the BPC's
  // train number not ticked), what a box has now if it is something else, and what was not read; "Fill in" puts the
  // ticked ones in their boxes, marked, and keeps them.
  page.elements['details-open'].onclick();
  assert.equal(page.elements['bpc-card'].hidden, true);
  const answers = [];
  const scanner = {scan: () => answers.shift()};
  const app = setup(stationFetcher([['TST', 'Test Station', 28, 77]]),
    [['safar-train-details', JSON.stringify({date: '2026-12-15', engine: '33049 + 33240', bpc: '50001234567'})]],
    {isNativePlatform: () => true, Plugins: {SafarScan: scanner}});
  await flush();
  const el = id => app.context.document.getElementById(id);
  el('menu-train').onclick();
  assert.equal(el('bpc-card').hidden, false);
  const rows = () => el('bpc-list').children.map(item => [item.children[0].checked, ...item.children.slice(1).map(c => c.textContent)]);
  answers.push(Promise.resolve(scanned(closedRows, {codes: [{format: 'datamatrix', value: '50001234567'}]})));
  el('bpc-scan').onclick();
  assert.equal(el('bpc-scan').disabled, true);
  await flush();
  assert.equal(el('bpc-scan').disabled, false);
  assert.equal(el('bpc-review').hidden, false);
  assert.deepEqual(rows(), [
    [false, 'Train No', 'XYZ-TEST-121212', "The BPC's own: often the rake's name"],
    [true, 'Engine No', '31234', 'Now: 33049 + 33240'],
    [true, 'OPRS/BPC No', '50001234567'],
    [true, 'BPC Issued From', 'DRY/GMO-YARD/DHN/ECR'],
    [true, 'Issue Date', '03/10/2026'],
    [true, 'Validity', '03/10/2026 to 06/11/2026'],
    [true, 'Load', '48 BOXNHL'],
    [true, 'BP percentage', '97.92%'],
    [true, 'BMBS', '18.75%'],
    [true, 'BP Type', 'Twin'],
    [true, 'Last Vehicle', 'ECoR 30000000048 BVCM']]);
  assert.equal(el('bpc-missing').textContent, 'Not read on this BPC: Speed.');
  // The engine is left as it was (unticked), the train number taken (ticked).
  el('bpc-list').children[1].children[0].checked = false;
  el('bpc-list').children[0].children[0].checked = true;
  el('bpc-fill').onclick();
  assert.equal(el('bpc-review').hidden, true);
  assert.deepEqual(JSON.parse(app.store.get('safar-train-details')), {date: '2026-12-15', trainno: 'XYZ-TEST-121212',
    engine: '33049 + 33240', bpc: '50001234567', bpcfrom: 'DRY/GMO-YARD/DHN/ECR', issued: '2026-10-03',
    validity: '03/10/2026 to 06/11/2026', load: '48 BOXNHL', bp: '97.92%', bmbs: '18.75%', bptype: 'Twin',
    last: 'ECoR 30000000048 BVCM'});
  assert.equal(el('bpc-status').textContent, 'Filled in 10 boxes from the BPC, marked yellow. Please check them.');
  assert.deepEqual(['trainno', 'engine', 'bpc', 'issued', 'last'].map(key => el('td-' + key).className || ''), ['from-bpc', '', 'from-bpc', 'from-bpc', 'from-bpc']);
  // A box changed loses its mark; emptying the form, all of them.
  el('td-last').value = 'ECoR 30000000048 BVCM (changed)';
  el('td-last').oninput();
  assert.deepEqual([el('td-last').className, el('td-bpc').className], ['', 'from-bpc']);
  el('td-clear').onclick();
  assert.equal(el('td-bpc').className, '');

  // Cancel fills in nothing; a scan given up, a page with nothing of a BPC, a scanner that did not open, and a reader
  // still downloading each say so.
  answers.push(Promise.resolve(scanned(premiumRows)));
  el('bpc-scan').onclick();
  await flush();
  el('bpc-cancel').onclick();
  assert.deepEqual([el('bpc-review').hidden, el('bpc-status').hidden], [true, true]);
  assert.equal(el('td-speed').value, '');
  const says = async answer => {
    answers.push(answer);
    el('bpc-scan').onclick();
    await flush();
    assert.equal(el('bpc-review').hidden, true);
    return el('bpc-status').textContent;
  };
  assert.equal(await says(Promise.resolve({cancelled: true})), 'No page was scanned.');
  assert.match(await says(Promise.resolve(scanned([[100, [50, 'A shopping list']]]))), /^Nothing of a BPC could be read/);
  assert.equal(await says(Promise.reject(Object.assign(new Error('UNSUPPORTED'), {code: 'NO_SCANNER'}))),
    'The scanner did not open (UNSUPPORTED). It needs Google Play services, and the internet the first time.');
  assert.equal(await says(Promise.reject(Object.assign(new Error('The BPC reader is still being downloaded.'), {code: 'DOWNLOAD'}))),
    'The BPC reader is still being downloaded.');
  assert.equal(await says(Promise.reject(new Error('boom'))), 'The BPC could not be read (boom). Please try again.');
  // While the scanner is open, a second tap does not open it again.
  let open = 0;
  scanner.scan = () => { open++; return new Promise(() => {}); };
  el('bpc-scan').onclick();
  el('bpc-scan').onclick();
  assert.deepEqual([el('bpc-scan').disabled, open], [true, 1]);
};
