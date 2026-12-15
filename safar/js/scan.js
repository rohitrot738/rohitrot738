// The scanners of the Train details page: Scan BPC (bpc.js) and Scan LP/ALP (crew.js). Each is a card with its button,
// which opens the phone's document scanner (the app's SafarScan: Google's scanner takes the picture, with the camera
// or from the gallery, and ML Kit reads it, both on the phone); a line saying how it went; and what was read, with a
// tick each, for the guard to check before "Fill in" puts the ticked ones in their boxes, marked until changed.
// What the scanner answers: {width, height, lines: [{text, box: [left, top, right, bottom], corners: [[x, y] x 4]}],
// codes: [{format, value}]}, the lines in no particular order; or {cancelled: true}. A card can also show what the
// scanner read (its <id>-seen-box), for the guard to look at when something was not read.

// A date box's date (2026-11-20) as it is written (20/11/2026).
const dmy = iso => iso.split('-').reverse().join('/');

// A card, made ready:
//   id: the start of its elements' names (bpc: bpc-card, bpc-scan, bpc-status, bpc-review, bpc-list, bpc-missing,
//     bpc-fill, bpc-cancel); fields: the boxes it can fill, in the page's order; unticked: those not ticked at first;
//   notes: {key: a note under what was read for that box}; read: the scanner's answer made into {key: value}, a date
//   as a date box keeps it (2026-11-20), with notes of its own for this answer ({key: note}) and the text read (seen)
//   if it has them; mark: the class of a box it filled;
//   words: {ask: said while the scanner is open, nothing: said when nothing was read, from: 'the BPC',
//     here: 'this BPC', failed: 'The BPC'}.
// Returns {show (what was read, to tick), offer (the card, in the app only)}.
function scanCard({id, fields, unticked = [], notes = {}, read, mark, words}) {
  const el = name => $(`${id}-${name}`);
  let found = null, ticks = [];
  const say = text => {
    el('status').textContent = text;
    el('status').hidden = !text;
  };
  // What the scanner read, folded up under the card, where the card has room for it.
  const seen = text => {
    if (!el('seen-box')) return;
    el('seen-box').hidden = !text;
    el('seen').textContent = text || '';
  };
  // What was read, with a tick for each box it can fill and what the box has now, if something else; what the scanner
  // read under it.
  const show = what => {
    found = what;
    ticks = [];
    el('list').replaceChildren();
    for (const key of fields.filter(k => what[k])) {
      const field = TRAIN_FIELDS.find(f => f.key === key), now = String($('td-' + key).value || '').trim();
      const item = document.createElement('label'), tick = document.createElement('input');
      tick.type = 'checkbox';
      tick.checked = !unticked.includes(key);
      const name = document.createElement('b'), value = document.createElement('span');
      name.textContent = field.label;
      // as the guard writes it: a date as 20/11/2026, a number with its unit (75 kmph, 100%)
      const shown = text => (field.date ? dmy(text) : withUnit(field, text));
      value.textContent = shown(what[key]);
      item.append(tick, name, value);
      for (const text of [notes[key], what.notes?.[key], now && now !== what[key] && `Now: ${shown(now)}`]) {
        if (!text) continue;
        const note = document.createElement('span');
        note.className = 'note';
        note.textContent = text;
        item.append(note);
      }
      el('list').append(item);
      ticks.push({key, tick});
    }
    const missing = fields.filter(k => !what[k]).map(k => TRAIN_FIELDS.find(f => f.key === k).label);
    el('missing').textContent = missing.length ? `Not read on ${words.here}: ${missing.join(', ')}.` : '';
    el('review').hidden = false;
    seen(what.seen);
  };
  const close = () => {
    found = null;
    ticks = [];
    el('review').hidden = true;
    seen('');
  };
  // The ticked ones go in their boxes, marked until changed, and are kept as the boxes are.
  const fill = () => {
    const filled = ticks.filter(t => t.tick.checked);
    for (const {key} of filled) {
      const box = $('td-' + key);
      box.value = found[key];
      box.className = mark;
    }
    close();
    if (!filled.length) { say('Nothing was filled in.'); return; }
    saveTrainDetails(true);
    say(`Filled in ${filled.length} ${filled.length === 1 ? 'box' : 'boxes'} from ${words.from}, marked yellow. Please check them.`);
  };
  const scan = async () => {
    const scanner = nativePlugin('SafarScan');
    if (!scanner?.scan || el('scan').disabled) return; // one scan at a time
    close();
    el('scan').disabled = true;
    say(words.ask);
    try {
      const answer = await scanner.scan();
      if (answer?.cancelled) { say('No page was scanned.'); return; }
      const what = await read(answer);
      if (!Object.keys(what).length) { seen(what.seen); say(words.nothing); return; }
      say('');
      show(what);
    } catch (e) {
      const why = e?.message || String(e);
      say(e?.code === 'NO_SCANNER'
        ? `The scanner did not open (${why}). It needs Google Play services, and the internet the first time.`
        : e?.code === 'DOWNLOAD' ? why : `${words.failed} could not be read (${why}). Please try again.`);
    } finally {
      el('scan').disabled = false;
    }
  };
  el('scan').onclick = () => { scan(); };
  el('fill').onclick = fill;
  el('cancel').onclick = () => { close(); say(''); };
  // Scanning is the app's: in a browser the page has no scanners. Asked when the page opens (main.js), not before.
  const offer = () => { el('card').hidden = !nativePlugin('SafarScan'); };
  return {show, offer};
}
