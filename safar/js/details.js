// Train details: what a guard notes down for each train (the date, the train, its engine and brake power
// certificate, its load and brakes, and the crew), filled in on the Train details page and kept on this phone only.
// The CSV download starts with them (trainDetailsCsv). Each field: its key (its box is td-<key>), its name in the CSV,
// whether it is a date (kept as 2026-12-12, as a date box gives it, and written in the CSV as 12/12/2026), and for
// the GDR's date the field whose cell it is written in, before what that one has (the GDR: its date, then where it
// was; one row of the CSV's tables). The train's own fields are in the order the user asked for, the order of the
// page and of the CSV's tables. A field with a unit (UNITS) shows it beside its box, which keeps the number alone;
// the CSV writes the number with its unit (75 kmph, 100%).
const TRAIN_DETAILS_KEY = 'safar-train-details';
const UNITS = {bp: '%', bmbs: '%', speed: 'kmph'};
const TRAIN_FIELDS = [
  ['date', 'Date', true], ['trainno', 'Train No'], ['engine', 'Engine No'], ['shed', 'Loco Shed'],
  ['locodue', 'Loco Due', true], ['bpc', 'OPRS/BPC No'], ['bpcfrom', 'BPC Issued From'], ['issued', 'Issue Date', true],
  ['validity', 'Validity', true], ['load', 'Load'], ['commodity', 'Commodity'], ['ex', 'Ex'], ['tonnage', 'Tonnage (T)'],
  ['bp', 'BP percentage'], ['bmbs', 'BMBS'], ['bptype', 'BP Type'], ['speed', 'Speed'],
  ['gdrdate', 'GDR Date', true, 'gdr'], ['gdr', 'GDR'], ['last', 'Last Vehicle'], ['signon', 'Sign ON'],
  ['lp-name', 'Loco Pilot Name'], ['lp-hq', 'Loco Pilot H/Q'], ['lp-id', 'Loco Pilot ID'],
  ['alp-name', 'Assistant Loco Pilot Name'], ['alp-hq', 'Assistant Loco Pilot H/Q'], ['alp-id', 'Assistant Loco Pilot ID'],
  ['guard-name', 'Previous Guard Name'], ['guard-hq', 'Previous Guard H/Q'], ['guard-id', 'Previous Guard ID'],
  ['lp-cug', 'LP CUG'], ['alp-cug', 'ALP CUG'], ['vhf', 'VHF']
].map(([key, label, date = false, partOf = null]) => ({key, label, date, partOf, unit: UNITS[key] || ''}));
// The boxes that take a station or a siding from all of Indian Railways (showPlaces): the GDR's place, and Ex.
const PLACE_FIELDS = ['gdr', 'ex'];

// A value with its field's unit after it, as the guard writes it: 75 kmph, 75/65 kmph, 100%; words written in such
// a box (NA) as they are.
const withUnit = (f, value) => (!f.unit || !/\d$/.test(value) ? value : f.unit === '%' ? `${value}%` : `${value} ${f.unit}`);
// A value without its field's unit, as its box keeps it: 100 for "100%", 75 for "75 kmph", "75 km/h" or "75 KMPH" (a
// unit typed in, or kept by an older app).
const UNIT_WRITTEN = {'%': /\s*%+$/, kmph: /\s*(?:k\.?m\.?\s*(?:p\.?\s*h\.?|\/\s*h(?:r|our)?\.?)|kph\.?)$/i};
const withoutUnit = (f, value) => (f.unit ? value.replace(UNIT_WRITTEN[f.unit], '') : value);
// A date as a date box keeps it (2026-11-07), out of what was kept: that, or else the last date written in it, as a
// guard writes it, day first (an older app kept the Validity as "03/10/2026 to 07/11/2026"); '' if it has none.
function keptDate(text) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const m = [...text.matchAll(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/g)].pop();
  if (!m) return '';
  const [day, month, year] = [+m[1], +m[2], m[3].length === 2 ? 2000 + +m[3] : +m[3]], date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date.toISOString().slice(0, 10) : '';
}

// What is kept: the fields filled in, as text (a date as a date box keeps it, a number without its unit); anything
// else kept is left out.
function readTrainDetails() {
  try {
    const kept = JSON.parse(localStorage.getItem(TRAIN_DETAILS_KEY) || '{}'), details = {};
    if (kept && typeof kept === 'object' && !Array.isArray(kept)) {
      for (const f of TRAIN_FIELDS) {
        if (typeof kept[f.key] !== 'string' || !kept[f.key]) continue;
        const value = f.date ? keptDate(kept[f.key]) : withoutUnit(f, kept[f.key]).trim();
        if (value) details[f.key] = value;
      }
    }
    return details;
  } catch (e) { return {}; }
}
// Today in the phone's own time, as a date box writes it.
function todayValue(now = new Date()) {
  const two = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
// The boxes as kept; an empty form starts with today's date.
function showTrainDetails() {
  const kept = readTrainDetails();
  for (const {key} of TRAIN_FIELDS) $('td-' + key).value = kept[key] || '';
  if (!Object.keys(kept).length) $('td-date').value = todayValue();
  for (const key of PLACE_FIELDS) $(`td-${key}-options`).replaceChildren();
  fitPlaceBoxes();
}
// Kept as the boxes are, each a change (tidy: spaces at the ends and runs of spaces go, and a unit typed after a
// number, as it is beside the box); with Save the boxes show it tidied too.
function saveTrainDetails(tidyBoxes = false) {
  const say = text => { $('td-status').textContent = text; }, details = {};
  for (const f of TRAIN_FIELDS) {
    const value = withoutUnit(f, String($('td-' + f.key).value || '').trim().replace(/\s+/g, ' ')).trim();
    if (value) details[f.key] = value;
    if (tidyBoxes) $('td-' + f.key).value = value;
  }
  try { localStorage.setItem(TRAIN_DETAILS_KEY, JSON.stringify(details)); }
  catch (e) { say('Not saved: the phone has no room for it.'); return; }
  say('Saved on this phone.');
}
// For the next train: every box emptied, and the date today's.
function emptyTrainDetails() {
  if (!confirm('Empty the train details, for the next train?')) return;
  try { localStorage.removeItem(TRAIN_DETAILS_KEY); } catch (e) { console.warn('Train details not emptied', e); }
  for (const {key} of TRAIN_FIELDS) $('td-' + key).className = '';
  showTrainDetails();
  $('td-status').textContent = 'Emptied: fill in the next train.';
}
// The train details as the CSV and the PDF have them: three tables. The first two (left and right) are the train's own
// fields (all but the crew and their radio), half in each: a row for each field, [its name, what was filled in]. The
// third (crew) is the crew's: a line of the Loco Pilot's fields' names (Name, H/Q, ID, CUG) and under it a line of what
// was filled in; the same for the Assistant Loco Pilot, then for the Previous Guard (Name, H/Q, ID), then for the radio
// (VHF). A field not filled in is ''. kept: the details as readTrainDetails gives them (those of now, or of a journey
// in Log history).
const CREW = ['lp', 'alp', 'guard', 'vhf'];
// Which of CREW a field is about (lp-name: the Loco Pilot), or -1 for the train's own.
const crewOf = f => CREW.indexOf(f.key.split('-')[0]);
function trainDetailsTables(kept = readTrainDetails()) {
  const date = value => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); return m ? `${m[3]}/${m[2]}/${m[1]}` : value; };
  const text = f => kept[f.key] ? (f.date ? date(kept[f.key]) : withUnit(f, kept[f.key])) : '';
  // What was filled in for a field, after what its parts have (the GDR: "15/12/2026, <where>").
  const value = f => [...TRAIN_FIELDS.filter(part => part.partOf === f.key), f].map(text).filter(Boolean).join(', ');
  const train = TRAIN_FIELDS.filter(f => crewOf(f) < 0 && !f.partOf), half = Math.ceil(train.length / 2);
  const rows = fields => fields.map(f => [f.label, value(f)]);
  return {left: rows(train.slice(0, half)), right: rows(train.slice(half)),
    crew: CREW.flatMap((who, i) => { const fields = TRAIN_FIELDS.filter(f => crewOf(f) === i); return [fields.map(f => f.label), fields.map(value)]; })};
}
// The train details at the top of the CSV, as its lines: the three tables side by side, an empty column between each
// two. A field not filled in is an empty cell; name quotes a field's name if it has to be.
function trainDetailsCsv(quote, name, kept = readTrainDetails()) {
  const {left, right, crew} = trainDetailsTables(kept), cell = value => (value ? quote(value) : '');
  const pair = field => field ? [name(field[0]), cell(field[1])] : ['', ''];
  const third = crew.map((line, i) => line.map(i % 2 ? cell : name));
  return Array.from({length: Math.max(left.length, third.length)}, (_, i) =>
    [...pair(left[i]), '', ...pair(right[i]), ...(third[i] ? ['', ...third[i]] : [])].join(','));
}

// The GDR's place, and Ex (PLACE_FIELDS): a station or a siding anywhere on Indian Railways, picked by code or name
// from IR's list of codes (ir-codes.json: stations, halts, cabins, yards, goods sheds and sidings, each with its
// zone), fetched the first time it is wanted, and from the app's own stations that list does not have
// (OpenStreetMap's, and those added by the user); or written in as it is, when it is in neither. Names are matched
// without their dots and commas ("PT DEEN" finds "PT.DEEN DAYAL UPADHYAYA JN."), and by each word typed ("AMLAI SDG"
// finds "M/S AMLAI COLLIERY SDG, AMLAI").
let irCodes = null, irCodesAsked = null;
const plainWords = text => String(text).toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
function loadIrCodes() {
  irCodesAsked ||= fetch('ir-codes.json')
    .then(r => { if (!r.ok) throw new Error('IR codes HTTP ' + r.status); return r.json(); })
    .then(rows => {
      irCodes = (Array.isArray(rows) ? rows : []).filter(r => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string')
        .map(([code, name, zone]) => ({code, name, zone: typeof zone === 'string' ? zone : '', words: plainWords(name)}));
    })
    .catch(e => { console.warn('The list of stations and sidings did not load', e); irCodesAsked = null; });
  return irCodesAsked;
}
// A place as it goes in its box, its zone after it: PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR (a comma, not a dot, so
// that a spreadsheet reads the CSV's text right).
const placeLabel = p => (p.code ? `${p.name} (${p.code})` : p.name) + (p.zone ? `, ${p.zone}` : '');
// Best first, as for a station (searchStations): the code itself, codes starting with what was typed, names starting
// with it, names with it in them, then names with each of its words in them.
function searchPlaces(typed, limit = 40) {
  const text = typed.trim().toUpperCase(), plain = plainWords(typed), words = plain.split(' ').filter(Boolean);
  if (!words.length) return [];
  const places = [...(irCodes || [])], known = new Set(places.map(p => p.code));
  for (const s of stations) {
    const code = stationCode(s);
    if (s.sameAs || (code && known.has(code))) continue;
    if (code) known.add(code);
    places.push({code, name: s.name, zone: '', mine: s.source === MY_SOURCE, words: plainWords(s.name)});
  }
  const found = [];
  for (const p of places) {
    const code = p.code.toUpperCase();
    let rank;
    if (code === text) rank = 0;
    else if (code && code.startsWith(text)) rank = 1;
    else if (p.words.startsWith(plain)) rank = 2;
    else if (p.words.includes(plain)) rank = 3;
    else if (words.every(word => p.words.includes(word))) rank = 4;
    else continue;
    found.push([rank, p]);
  }
  found.sort((a, b) => a[0] - b[0] || a[1].name.length - b[1].name.length || (a[1].name < b[1].name ? -1 : a[1].name > b[1].name ? 1 : 0));
  return found.slice(0, limit).map(item => item[1]);
}
// The list under a place's box (td-<key>-options), for what is in the box now; a place picked from it goes in the
// box, and is kept.
function showPlaces(key) {
  const box = $('td-' + key), list = $(`td-${key}-options`);
  list.replaceChildren();
  for (const p of searchPlaces(String(box.value || ''))) {
    const option = document.createElement('button');
    option.type = 'button';
    option.className = 'alt';
    option.textContent = placeLabel(p) + (p.mine ? ' — added by you' : '');
    option.onclick = () => {
      box.value = placeLabel(p);
      list.replaceChildren();
      fitPlaceBoxes();
      saveTrainDetails();
    };
    list.append(option);
  }
}
// The places' boxes as tall as their words: a long name shows whole, with its zone, on as many lines as it takes. Not
// while the page is hidden, as nothing has a size then: the boxes are fitted as the page opens (main.js).
function fitPlaceBoxes() {
  for (const key of PLACE_FIELDS) {
    const box = $('td-' + key);
    if (!box.offsetParent) continue;
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`;
  }
}

// Remarks: why the train stopped, one of REMARKS or the guard's own words, chosen from a dropdown. The stop in
// progress has its dropdown under it on the main screen, and the full-screen clock a Remark button while the train
// stands; a halt in the log has a button for its remark. A remark for a stop not yet in the log waits (REMARKS_KEY: [time the stop began,
// remark]) until its halt is written, then goes to it; a halt of several stops gets each stop's.
const REMARKS = ['Loop ON', 'Starter ON', 'Home Signal ON', 'Gate Signal ON', 'IBH ON', 'ACP', 'Advance Signal ON',
  'Stopped by unknown reason'];
const REMARKS_KEY = 'safar-remarks';
let pendingRemarks = readPendingRemarks();
let stopRemarkAt = null;   // the stop whose remark is under the stop in progress (the time it began), or null
let remarkTarget = null;   // what the remark window is open for: {entry} (a halt in the log) or {at} (a stop)
function readPendingRemarks() {
  try {
    const kept = JSON.parse(localStorage.getItem(REMARKS_KEY) || '[]');
    return Array.isArray(kept) ? kept.filter(r => Array.isArray(r) && Number.isFinite(r[0]) && typeof r[1] === 'string' && r[1]) : [];
  } catch (e) { return []; }
}
function savePendingRemarks() {
  try { localStorage.setItem(REMARKS_KEY, JSON.stringify(pendingRemarks)); } catch (e) { console.warn('Remarks not saved', e); }
}
const cleanRemark = text => String(text || '').trim().replace(/\s+/g, ' ').slice(0, 200);
// The halt in the log that the train stood at at time t, if it is written yet.
const haltAt = t => log.find(e => e.type === 'halt' && e.arr <= t && t <= e.dep) || null;
// The remark of the stop that began at time t: its halt's, or the one waiting for it.
function remarkAt(t) {
  const e = haltAt(t);
  return e ? e.remark || '' : pendingRemarks.find(r => r[0] === t)?.[1] || '';
}
// Writes a remark (empty: none) for a halt in the log or the stop that began at a time.
function setRemark(target, text) {
  text = cleanRemark(text);
  const entry = target.entry || haltAt(target.at);
  if (entry) {
    if (text) entry.remark = text; else delete entry.remark;
    saveLog();
  } else {
    pendingRemarks = pendingRemarks.filter(r => r[0] !== target.at);
    if (text) pendingRemarks = pendingRemarks.concat([[target.at, text]]).slice(-50);
    savePendingRemarks();
    showClockLog();
  }
  showClockRemark();
}
// Called as the log is saved: remarks whose halt is now written go to it.
function attachRemarks() {
  if (!pendingRemarks.length) return;
  const before = pendingRemarks.length;
  pendingRemarks = pendingRemarks.filter(([t, text]) => {
    const e = haltAt(t);
    if (e) e.remark = !e.remark ? text : e.remark.split('; ').includes(text) ? e.remark : `${e.remark}; ${text}`;
    return !e;
  });
  if (pendingRemarks.length !== before) savePendingRemarks();
}
// Once the journey is stopped every stop is in the log: a remark still waiting belongs to none, and goes.
function forgetPendingRemarks() {
  if (!pendingRemarks.length) return;
  pendingRemarks = [];
  savePendingRemarks();
}

// A remark's dropdown (prefix-pick, showing the remark in prefix-now) opens its list (prefix-menu): the remarks, and
// one's own words, which shows a box for them (prefix-own, prefix-text). The list is part of the page, not the
// phone's own picker, so in the full-screen clock it is turned with the clock. Remove (prefix-remove) is there while
// there is a remark.
const OWN_REMARK = '✎ Write your own';
function showRemarkMenu(prefix, open) {
  $(prefix + '-menu').hidden = !open;
  $(prefix + '-pick').setAttribute?.('aria-expanded', String(open));
}
// The dropdown as for a remark: own, it says so and shows the box.
function markRemark(prefix, text, own) {
  $(prefix + '-now').textContent = own ? OWN_REMARK : text || 'Choose a remark';
  for (const option of $(prefix + '-menu').children) {
    const on = option.textContent === (own ? OWN_REMARK : text);
    option.className = on ? 'on' : '';
    option.setAttribute?.('aria-selected', String(on));
  }
  $(prefix + '-own').hidden = !own;
  $(prefix + '-remove').hidden = !text;
}
// ... and the box holding it, the list closed.
function fillRemark(prefix, text) {
  markRemark(prefix, text, !!text && !REMARKS.includes(text));
  $(prefix + '-text').value = text;
  showRemarkMenu(prefix, false);
}
// Under the stop in progress on the main screen, and the clock's Remark button: there while the train stands. The
// box is filled only when another stop comes, so it is never changed under the fingers writing in it.
function showStopRemark() {
  const at = liveStop ? liveStop.start : null;
  $('stop-remark').hidden = at == null;
  if (at !== stopRemarkAt) {
    stopRemarkAt = at;
    if (at != null) fillRemark('stop-remark', remarkAt(at));
  }
  showClockRemark();
}
function showClockRemark() {
  const button = $('clock-remark');
  button.hidden = stopRemarkAt == null;
  button.textContent = stopRemarkAt != null && remarkAt(stopRemarkAt) ? '✓ Remark' : '✎ Remark';
}
// A halt's remark in the log, with a button to write or change it.
function remarkRow(e) {
  const row = document.createElement('div'), button = document.createElement('button');
  row.className = 'log-remark';
  if (e.remark) {
    const text = document.createElement('span');
    text.textContent = `Remark: ${e.remark}`;
    row.append(text);
  }
  button.type = 'button';
  button.className = 'alt';
  button.textContent = e.remark ? '✎ Change' : '✎ Add remark';
  button.onclick = () => openRemarkSheet({entry: e});
  row.append(button);
  return row;
}
// The remark window, over everything (in the full-screen clock, over the clock and turned with it), for a halt in
// the log or the stop in progress. A remark chosen from its list, Save or Remove writes the remark and closes it. It
// closes the clock's sizes bar, as the gear closes the clock's log: a finger on the window must not move the clock's
// parts under it.
function openRemarkSheet(target) {
  const e = target.entry;
  if (!e && target.at == null) return;
  if (clockEditing) { clockEditing = false; fitClock(); }
  remarkTarget = target;
  $('remark-for').textContent = e ? `${entryText(e).title} · ${fmt(e.arr)}–${fmt(e.dep)}`
    : `Stopped now: ${liveStop?.where || ''}`;
  fillRemark('remark', e ? e.remark || '' : remarkAt(target.at));
  $('remark-sheet').hidden = false;
}
function closeRemarkSheet() {
  $('remark-sheet').hidden = true;
  remarkTarget = null;
}

for (const prefix of ['stop-remark', 'remark']) {
  const write = text => {
    if (prefix === 'remark') {
      if (remarkTarget) setRemark(remarkTarget, text);
      closeRemarkSheet();
      // The stop in progress may be what it was for: its dropdown on the main screen shows it too.
      if (stopRemarkAt != null) fillRemark('stop-remark', remarkAt(stopRemarkAt));
    } else if (stopRemarkAt != null) {
      setRemark({at: stopRemarkAt}, text);
      fillRemark(prefix, cleanRemark(text));
    }
  };
  // One's own words: the box, holding the remark there is to change or add to, ready to write in.
  const writeOwn = () => {
    const box = $(prefix + '-text');
    markRemark(prefix, cleanRemark(box.value), true);
    showRemarkMenu(prefix, false);
    box.focus?.();
    box.select?.();
  };
  for (const text of REMARKS.concat(OWN_REMARK)) {
    const option = document.createElement('button');
    option.type = 'button';
    option.textContent = text;
    option.setAttribute?.('role', 'option');
    option.onclick = () => text === OWN_REMARK ? writeOwn() : write(text);
    $(prefix + '-menu').append(option);
  }
  $(prefix + '-pick').onclick = () => showRemarkMenu(prefix, $(prefix + '-menu').hidden);
  $(prefix + '-save').onclick = () => write($(prefix + '-text').value);
  $(prefix + '-remove').onclick = () => write('');
}
// The train may move on while the guard is still writing: under the stop in progress each change is kept at once.
$('stop-remark-text').oninput = () => {
  if (stopRemarkAt == null) return;
  const text = cleanRemark($('stop-remark-text').value);
  setRemark({at: stopRemarkAt}, text);
  markRemark('stop-remark', text, true);
};
$('remark-close').onclick = closeRemarkSheet;
// A tap on the dark round the window closes it too.
$('remark-sheet').onclick = event => { if (event.target === $('remark-sheet')) closeRemarkSheet(); };
$('clock-remark').onclick = () => { if (liveStop) openRemarkSheet({at: liveStop.start}); };
$('remark-sheet').hidden = true;
$('stop-remark').hidden = true;
$('clock-remark').hidden = true;

// A box filled by a scan (scan.js) is marked until it is changed.
for (const {key} of TRAIN_FIELDS) $('td-' + key).oninput = () => { $('td-' + key).className = ''; saveTrainDetails(); };
// A place (the GDR's, Ex): kept as it is typed, like any box, with the stations and sidings for it listed under it;
// the list of codes is fetched as a box is first used, and the list shown again once it is there.
for (const key of PLACE_FIELDS) {
  const box = $('td-' + key), keep = box.oninput;
  box.oninput = () => {
    // One line of words, however many lines it shows: Enter, or a line break pasted in, ends it as Done does.
    if (/[\r\n]/.test(box.value)) { box.value = box.value.replace(/\s*[\r\n]+\s*/g, ' ').trim(); box.blur?.(); }
    keep();
    fitPlaceBoxes();
    showPlaces(key);
    if (!irCodes) loadIrCodes().then(() => showPlaces(key));
  };
  box.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); box.blur?.(); } };
  // The box and its list above the keyboard.
  box.onfocus = () => {
    loadIrCodes();
    box.scrollIntoView?.({block: 'start', behavior: 'smooth'});
  };
}
window.addEventListener?.('resize', fitPlaceBoxes);
$('td-save').onclick = () => saveTrainDetails(true);
$('td-clear').onclick = emptyTrainDetails;
showTrainDetails();
