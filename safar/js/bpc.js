// The BPC scanner, on the Train details page. "Scan BPC" opens the phone's document scanner (the app's SafarScan:
// Google's scanner takes the page and ML Kit reads it, both on the phone); readBpc makes the Brake Power
// Certificate's details out of what was read, and they are shown with a tick each, for the guard to check before they
// fill in the boxes. What the scanner answers: {width, height, lines: [{text, box: [left, top, right, bottom],
// corners: [[x, y] x 4]}], codes: [{format, value}]}, the lines in no particular order; or {cancelled: true}.

// The boxes a BPC can fill, in the page's order. Ticked at first: all but the BPC's own train number, which is often
// the rake's name (ABC-RAKE-123456) rather than the train's.
const BPC_FIELDS = ['trainno', 'engine', 'bpc', 'bpcfrom', 'issued', 'validity', 'load', 'bp', 'bmbs', 'bptype', 'speed', 'last'];
const BPC_UNTICKED = ['trainno'];
// Railway zones, the last part of a BPC's "issued by" (XYZ-YARD/R/SECR).
const ZONES = 'CR|ER|ECR|ECoR|NR|NCR|NER|NFR|NWR|SR|SCR|SER|SECR|SWR|WR|WCR|KR|MR';

// The page's lines in rows, top to bottom, each row's lines (cells) left to right: lines level with each other are a
// row once the page's slant is taken out (the middle one of its long lines' slants, from their corners). Two lines
// one above the other are never one row, however close.
function bpcRows(read) {
  const lines = [];
  for (const line of Array.isArray(read?.lines) ? read.lines : []) {
    const text = String(line?.text ?? '').replace(/\s+/g, ' ').trim(), box = line?.box;
    if (!text || !Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite) || box[2] <= box[0]) continue;
    const [a, b] = Array.isArray(line.corners) ? line.corners : [];
    const slope = Array.isArray(a) && Array.isArray(b) && b[0] - a[0] > 0 ? (b[1] - a[1]) / (b[0] - a[0]) : null;
    lines.push({text, box, slope});
  }
  const slopes = lines.filter(l => l.slope !== null && l.box[2] - l.box[0] > 2 * (l.box[3] - l.box[1]))
    .map(l => l.slope).sort((p, q) => p - q);
  const slope = slopes.length ? slopes[slopes.length >> 1] : 0;
  for (const l of lines) {
    const [left, top, right, bottom] = l.box;
    Object.assign(l, {left, right, y: (top + bottom) / 2 - slope * (left + right) / 2,
      h: Math.max(4, bottom - top - Math.abs(slope) * (right - left))});
  }
  lines.sort((p, q) => p.y - q.y);
  const rows = [];
  for (const l of lines) {
    let best = null;
    for (const row of rows.slice(-8)) {
      const gap = Math.abs(row.y - l.y);
      if (gap > 0.6 * Math.min(row.h, l.h) || (best && gap >= best.gap)) continue;
      const above = row.cells.some(c => Math.min(c.right, l.right) - Math.max(c.left, l.left) >
        0.3 * Math.min(c.right - c.left, l.right - l.left));
      if (!above) best = {row, gap};
    }
    if (best) {
      const row = best.row;
      row.cells.push(l);
      row.y += (l.y - row.y) / row.cells.length;
      row.h += (l.h - row.h) / row.cells.length;
    } else rows.push({y: l.y, h: l.h, cells: [l]});
  }
  for (const row of rows) {
    row.cells.sort((p, q) => p.left - q.left);
    row.text = row.cells.map(c => c.text).join(' | ');
  }
  return rows.sort((p, q) => p.y - q.y);
}

// Letters a reader takes for digits, in what must be a number (5000C123456 is 50000123456).
const DIGIT_LOOKALIKES = {O: '0', o: '0', Q: '0', D: '0', C: '0', c: '0', I: '1', l: '1', i: '1', '|': '1', '!': '1',
  Z: '2', z: '2', S: '5', s: '5', G: '6', b: '6', B: '8', g: '9', q: '9'};
const asDigits = text => String(text).replace(/\s+/g, '').replace(/[OoQDCcIli|!ZzSsGbBgq]/g, c => DIGIT_LOOKALIKES[c]);
// A date as a date box keeps it (2026-11-20), or null if it is no date.
function bpcDate(day, month, year) {
  const date = new Date(Date.UTC(+year, +month - 1, +day));
  if (date.getUTCFullYear() !== +year || date.getUTCMonth() !== +month - 1 || date.getUTCDate() !== +day) return null;
  return date.toISOString().slice(0, 10);
}
const dmy = iso => iso.split('-').reverse().join('/');
const DATE = String.raw`(\d{1,2})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(20\d\d)(?!\d)`;
// A wagon of the list, as printed: owner, number, type (SECR 30000000001 BVZI 100); the owner and type as letters
// (a reader's 0 in them made O), the type without the speeds after it.
const WAGON = /([A-Z][A-Za-z0]{0,4})\s*(\d{11})\s*([A-Z][A-Z0]{1,8})/;
// Every wagon in a text, each with the serial number before it if there is one (14 SECR 30000000014; a mark after
// the number, 14 X or 14/, is often read too).
const WAGONS = new RegExp(String.raw`(?:(?<!\d)(\d{1,3})\s*[xX×/|.]?\s*)?` + WAGON.source, 'g');

// The BPC's details in what the scanner read: {key: value} for the boxes it has something for; a date as a date box
// keeps it (2026-11-20).
function readBpc(read) {
  const rows = bpcRows(read), found = {};
  // The first row with this label in one of its cells: what comes after the label, in that cell and the row's next
  // cells (" | " between cells), and the row's place.
  const after = label => {
    for (let r = 0; r < rows.length; r++) {
      const cells = rows[r].cells;
      for (let c = 0; c < cells.length; c++) {
        const m = label.exec(cells[c].text);
        if (m) return {row: r, text: [cells[c].text.slice(m.index + m[0].length), ...cells.slice(c + 1).map(x => x.text)].join(' | ')};
      }
    }
    return null;
  };
  // What follows a label, if it is what the value must look like (just after it: separators aside).
  const value = (label, shape) => {
    const at = after(label), m = at && new RegExp(String.raw`^[\s|:.,\-–]*(?:${shape})`, 'i').exec(at.text);
    return m ? Object.assign(m, {row: at.row}) : null;
  };
  const trainRow = after(/Train\s*N[o0]\b/i)?.row ?? Infinity;

  // The BPC's number: its square code has it exactly; else the printed one, after "BPC No."; else a number of 11
  // digits alone above the train's details (the label may be unread).
  const coded = (Array.isArray(read?.codes) ? read.codes : []).map(c => /\d{8,14}/.exec(String(c?.value ?? ''))?.[0]).find(Boolean);
  const printed = value(/BPC\s*N[o0]\.?/i, String.raw`([0-9OoQDCcIlSB]{8,14})(?![0-9A-Za-z])`);
  const number = printed && asDigits(printed[1]);
  const alone = rows.slice(0, Math.min(trainRow, rows.length)).filter(r => !/FOIS/i.test(r.text))
    .flatMap(r => r.cells).map(c => /^\s*(\d{11})\s*$/.exec(c.text)?.[1]).find(Boolean);
  found.bpc = coded || (number && /^\d{8,14}$/.test(number) ? number : alone);

  // Issued: the date after "Date". Valid up to: a later date on the page, within 120 days (the BPC prints "valid
  // for 35 days i.e. upto 05-01-2027"), the nearest to its "valid"/"upto"; written as the guard writes it, from - to.
  const issuedAt = value(/\bDate\b/i, DATE);
  const issued = issuedAt && bpcDate(issuedAt[1], issuedAt[2], issuedAt[3]);
  if (issued) found.issued = issued;
  const validRow = after(/valid|up\s*to/i)?.row;
  const later = [];
  rows.forEach((row, r) => {
    for (const m of row.text.matchAll(new RegExp(DATE, 'g'))) {
      const date = bpcDate(m[1], m[2], m[3]);
      const days = date && issued ? (Date.parse(date) - Date.parse(issued)) / 864e5 : null;
      if (date && (issued ? days > 0 && days <= 120 : validRow !== undefined && Math.abs(r - validRow) <= 1)) later.push({date, r});
    }
  });
  if (validRow !== undefined) later.sort((p, q) => Math.abs(p.r - validRow) - Math.abs(q.r - validRow));
  if (later.length) found.validity = issued ? `${dmy(issued)} to ${dmy(later[0].date)}` : `upto ${dmy(later[0].date)}`;

  // Issued by (exam point/division/railway): what follows the label, without "(Twin Depot)"; else a cell ending in a
  // railway zone above the train's details that is not the base depot's.
  const tidyPlace = text => text.replace(/\(\s*Twin\s*Dep[o0]t\s*\)?/i, '').split('|').map(t => t.trim()).filter(Boolean)
    .join(' ').replace(/\s*\/\s*/g, '/').replace(/^[\s\-–:.]+|[\s\-–:.]+$/g, '');
  const issuer = after(/IS+U[EB]D\s*BY\s*(?:\([^)]*\)?)?|\(?\s*Exam\s*Point\s*\/\s*Division\s*\/\s*R[il1]y\s*\)?/i);
  let from = issuer && tidyPlace(issuer.text);
  if (!(from && /[A-Za-z]{2}/.test(from) && from.length <= 60)) {
    from = rows.slice(0, Math.min(trainRow, rows.length)).filter(r => !/Base\s*Dep/i.test(r.text)).flatMap(r => r.cells)
      .map(c => tidyPlace(c.text)).find(t => new RegExp(String.raw`[A-Za-z]\S*\/(?:${ZONES})$`).test(t) && t.length <= 60);
  }
  if (from) found.bpcfrom = from;

  const type = rows.map(r => /\b(Twin|Single)\s*Pipe\s*Rake\b(?!s)/i.exec(r.text)).find(Boolean);
  if (type) found.bptype = type[1][0].toUpperCase() + type[1].slice(1).toLowerCase();
  // A share, as the guard writes it: 18.75%, 100% (the BPC prints 100.00).
  const percent = (m, low) => {
    const v = m && parseFloat(m[1].replace(',', '.'));
    return Number.isFinite(v) && v >= low && v <= 100 ? `${v}%` : undefined;
  };
  found.bmbs = percent(value(/KBD\s*BMBS\s*(?:%|9b|96)?/i, String.raw`(\d{1,3}(?:[.,]\d{1,2})?)(?![\d])`), 0);
  found.bp = percent(value(/Brake\s*Pow[eo]r(?!\s*Cert)\s*(?:%|9b|96)?/i, String.raw`(\d{2,3}(?:[.,]\d{1,2})?)(?![\d])`), 30);
  const engine = value(/(?:Loco|Engine)\s*N[o0]s?\b\.?/i, String.raw`(\d{4,6}(?:\s*[+&,]\s*\d{4,6})*)(?!\d)`);
  if (engine) found.engine = engine[1].split(/\s*[+&,]\s*/).join(' + ');
  const train = value(/Train\s*N[o0]\b\.?/i, String.raw`([A-Z0-9][A-Z0-9/-]{2,30})`);
  if (train && /[A-Z]|\d{4}/i.test(train[1])) found.trainno = train[1].toUpperCase();
  // The rake's speed, where the BPC says it: "allowed to run at maximum speed 75/65 kmph" (loaded/empty), at times
  // over two lines.
  const fast = after(/max(?:imum)?\.?\s*speed/i);
  const speed = fast && /^[\s|:._\-–]*(\d{2,3})(?:[\s._|\-–]*\/[\s._|\-–]*(\d{2,3}))?/.exec(`${fast.text} | ${rows[fast.row + 1]?.text || ''}`);
  if (speed) found.speed = speed[2] ? `${speed[1]}/${speed[2]}` : speed[1];

  // The list of wagons: each wagon with its serial number just before it, or for a cell's first wagon in the cell
  // just before it. A cell can hold the wagons of a whole row, the list's columns read as one line.
  const wagons = [];
  for (const row of rows) row.cells.forEach((cell, c) => {
    let first = true;
    for (const m of cell.text.matchAll(WAGONS)) {
      const before = first && c > 0 && !WAGON.test(row.cells[c - 1].text) && /^\s*(\d{1,3})(?!\d)\s*[^\d\s]{0,2}\s*$/.exec(row.cells[c - 1].text);
      const no = m[1] ? +m[1] : before ? +before[1] : null;
      wagons.push({no, owner: m[2].replace(/0/g, 'o'), number: m[3], type: m[4].replace(/0/g, 'O')});
      first = false;
    }
  });
  // Load: the BPC's "Load & Stock", and the type most of its wagons are (brake vans aside), as the guard writes it.
  const load = value(/Load\s*(?:&|and|8|\+)?\s*St[o0]ck/i, String.raw`(\d{1,3})(?!\d)`);
  if (load && +load[1] > 0 && +load[1] <= 200) {
    const counts = {};
    for (const w of wagons) if (!w.type.startsWith('BV')) counts[w.type] = (counts[w.type] || 0) + 1;
    const [main, many] = Object.entries(counts).sort((p, q) => q[1] - p[1])[0] || [];
    found.load = many > wagons.length / 2 ? `${+load[1]} ${main}` : `${+load[1]}`;
  }
  // The last vehicle: the wagon numbered as many as the load. Only that one: the highest numbered of those read could
  // be one before the last, whose line was not read.
  const last = load && wagons.find(w => w.no === +load[1]);
  if (last) found.last = `${last.owner} ${last.number} ${last.type}`;

  for (const key of Object.keys(found)) if (!found[key]) delete found[key];
  return found;
}

// The scan's answer, shown with a tick for each box it can fill and what the box has now, if something else.
let bpcRead = null, bpcTicks = [];
function bpcSay(text) {
  $('bpc-status').textContent = text;
  $('bpc-status').hidden = !text;
}
function showBpcReview(found) {
  bpcRead = found;
  const list = $('bpc-list');
  list.replaceChildren();
  bpcTicks = [];
  for (const key of BPC_FIELDS.filter(k => found[k])) {
    const field = TRAIN_FIELDS.find(f => f.key === key), shown = field.date ? dmy(found[key]) : found[key];
    const now = String($('td-' + key).value || '').trim();
    const item = document.createElement('label'), tick = document.createElement('input');
    tick.type = 'checkbox';
    tick.checked = !BPC_UNTICKED.includes(key);
    const name = document.createElement('b'), what = document.createElement('span');
    name.textContent = field.label;
    what.textContent = shown;
    item.append(tick, name, what);
    if (key === 'trainno') {
      const note = document.createElement('span');
      note.className = 'note';
      note.textContent = "The BPC's own: often the rake's name";
      item.append(note);
    }
    if (now && now !== found[key]) {
      const was = document.createElement('span');
      was.className = 'note';
      was.textContent = `Now: ${field.date ? dmy(now) : now}`;
      item.append(was);
    }
    list.append(item);
    bpcTicks.push({key, tick});
  }
  const missing = BPC_FIELDS.filter(k => !found[k]).map(k => TRAIN_FIELDS.find(f => f.key === k).label);
  $('bpc-missing').textContent = missing.length ? `Not read on this BPC: ${missing.join(', ')}.` : '';
  $('bpc-review').hidden = false;
}
function closeBpcReview() {
  bpcRead = null;
  bpcTicks = [];
  $('bpc-review').hidden = true;
}
// The ticked ones go in their boxes, marked until changed, and are kept as the boxes are.
function fillFromBpc() {
  const filled = bpcTicks.filter(t => t.tick.checked);
  for (const {key} of filled) {
    const box = $('td-' + key);
    box.value = bpcRead[key];
    box.className = 'from-bpc';
  }
  closeBpcReview();
  if (!filled.length) { bpcSay('Nothing was filled in.'); return; }
  saveTrainDetails(true);
  bpcSay(`Filled in ${filled.length} ${filled.length === 1 ? 'box' : 'boxes'} from the BPC, marked yellow. Please check them.`);
}
async function scanBpc() {
  const scanner = nativePlugin('SafarScan');
  if (!scanner?.scan || $('bpc-scan').disabled) return; // one scan at a time
  closeBpcReview();
  $('bpc-scan').disabled = true;
  bpcSay('Scan the whole BPC, flat and in good light. The first time, Google Play services downloads the scanner: that needs the internet.');
  try {
    const read = await scanner.scan();
    if (read?.cancelled) { bpcSay('No page was scanned.'); return; }
    const found = readBpc(read);
    if (!Object.keys(found).length) {
      bpcSay('Nothing of a BPC could be read on that page. Please scan it again: the whole page, flat and sharp, in good light.');
      return;
    }
    bpcSay('');
    showBpcReview(found);
  } catch (e) {
    const why = e?.message || String(e);
    bpcSay(e?.code === 'NO_SCANNER'
      ? `The scanner did not open (${why}). It needs Google Play services, and the internet the first time.`
      : e?.code === 'DOWNLOAD' ? why : `The BPC could not be read (${why}). Please try again.`);
  } finally {
    $('bpc-scan').disabled = false;
  }
}
// Scanning is the app's: in a browser the page has no "Scan BPC". Asked when the page opens (main.js), not before.
function showBpcCard() {
  $('bpc-card').hidden = !nativePlugin('SafarScan');
}
$('bpc-scan').onclick = () => { scanBpc(); };
$('bpc-fill').onclick = fillFromBpc;
$('bpc-cancel').onclick = () => { closeBpcReview(); bpcSay(''); };
