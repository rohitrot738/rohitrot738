// Log history: each journey cleared from the main screen ("Clear log"), kept whole on the phone, the last
// LOG_HISTORY_KEEP of them, newest first: the train details as they were then and the log's rows (logRows: the times
// as they were, and the top speed on the way to each entry worked out then, as the speed record goes with the log).
// The Log history page (from the menu) lists them: a journey's log can be looked at again, downloaded as CSV or PDF
// as it was, or deleted.
const LOG_HISTORY_KEY = 'safar-log-history', LOG_HISTORY_KEEP = 10;
// The journeys kept, newest first ({saved, details, rows}), each with its rows in order of time (up to version 100207
// they were kept in the order they were written in); anything else kept is left out.
function readLogHistory() {
  try {
    const kept = JSON.parse(localStorage.getItem(LOG_HISTORY_KEY) || '[]');
    return Array.isArray(kept) ? kept.filter(j => j && Number.isFinite(j.saved) && Array.isArray(j.rows) && j.rows.every(Array.isArray) &&
      j.details && typeof j.details === 'object' && !Array.isArray(j.details)).map(j => ({...j,
      rows: j.rows.map(passUnderDeparture).sort((a, b) => rowStart(a) - rowStart(b))})) : [];
  } catch (e) { return []; }
}
// A station passed has its time under Departure (logRows); a journey kept before that (version 100201) had it under
// Arrival, and reads the same way.
const passUnderDeparture = row => row[2] === 'pass' && Number.isFinite(row[3]) && !Number.isFinite(row[4])
  ? [...row.slice(0, 3), '', row[3], ...row.slice(5)] : row;
// When a row's entry began: its Arrival, or a station passed's Departure; Infinity for one with no time.
const rowStart = row => Math.min(...[row[3], row[4]].filter(Number.isFinite));
// When a journey began: its earliest entry, or when it was kept if it has no time.
function journeyStart(journey) {
  const start = Math.min(...journey.rows.map(rowStart));
  return Number.isFinite(start) ? start : journey.saved;
}
// The journey now (journeyNow), kept at the head of Log history: true. The oldest go when there are more than
// LOG_HISTORY_KEEP, or when the phone has no room for them all; false when there is no room even for this one alone
// (the history is then as it was).
function keepJourney(now = Date.now()) {
  const list = [{saved: now, ...journeyNow()}, ...readLogHistory()].slice(0, LOG_HISTORY_KEEP);
  for (let count = list.length; count > 0; count--) {
    try { localStorage.setItem(LOG_HISTORY_KEY, JSON.stringify(list.slice(0, count))); return true; }
    catch (e) { console.warn(`Log history not saved with ${count} journeys`, e); }
  }
  return false;
}

// The Log history page: a card for each journey kept, newest first, or a line saying there is none yet.
function renderLogHistory() {
  const list = readLogHistory();
  $('history-empty').hidden = list.length > 0;
  $('history-list').replaceChildren(...list.map(historyCard));
  historyStatus('');
}
function historyStatus(text) {
  $('history-status').textContent = text;
  $('history-status').hidden = !text;
}
// A journey's card: when it began and its train, from where to where (its first station and its last, not a stop on
// the way) in how many entries, its log (opened with a tap), and its buttons: CSV download, PDF download (each saying
// under them where the file went) and Delete.
function historyCard(journey) {
  const make = (tag, className = '', text = '') => {
    const one = document.createElement(tag);
    if (className) one.className = className;
    if (text) one.textContent = text;
    return one;
  };
  const rows = journey.rows, card = make('div', 'card journey');
  card.append(make('b', '', [dayFirst(journeyStart(journey), false), journey.details.trainno && `Train No ${journey.details.trainno}`]
    .filter(Boolean).join(' · ')));
  const places = rows.map(row => row[0]).filter(name => !/^On the way\b/.test(name));
  const span = places.length > 1 && places[0] !== places[places.length - 1] ? `${places[0]} to ${places[places.length - 1]}` : places[0];
  card.append(make('div', 'small', `${span ? `${span} · ` : ''}${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`));
  const more = make('details'), list = make('ol');
  more.append(make('summary', 'small', 'Show the log'), list);
  for (const row of rows) list.append(make('li', '', historyLine(row)));
  const buttons = make('div', 'buttons'), said = make('div', 'small');
  said.hidden = true;
  const say = text => { said.textContent = text; said.hidden = !text; };
  for (const type of ['csv', 'pdf']) {
    const button = make('button', 'alt', `${type.toUpperCase()} download`);
    button.type = 'button';
    button.onclick = () => downloadLog(type, say, journey);
    buttons.append(button);
  }
  const remove = make('button', 'alt', 'Delete');
  remove.type = 'button';
  remove.onclick = () => deleteJourney(journey);
  buttons.append(remove);
  card.append(more, buttons, said);
  return card;
}
// An entry of a journey kept, as its list shows it: "Halt (HLT): halt 10:40 to 10:42, Home Signal ON" ("halt from
// 10:40" when the train still stood there as the log was cleared) or "Native Station (NAT): passed 10:30 at 52 km/h".
function historyLine([station, code, kind, arrival, departure, passing, , remark]) {
  const hm = t => (Number.isFinite(t) ? dayFirst(t).slice(11, 16) : '?');
  const what = kind !== 'halt' ? `passed ${hm(departure)}${passing !== '' && passing != null ? ` at ${passing} km/h` : ''}`
    : Number.isFinite(departure) ? `halt ${hm(arrival)} to ${hm(departure)}` : `halt from ${hm(arrival)}`;
  return `${code ? `${station} (${code})` : station}: ${what}${remark ? `, ${remark}` : ''}`;
}
function deleteJourney(journey) {
  if (!confirm('Delete this journey from Log history?')) return;
  try { localStorage.setItem(LOG_HISTORY_KEY, JSON.stringify(readLogHistory().filter(j => j.saved !== journey.saved))); }
  catch (e) { historyStatus(`Not deleted: ${e?.message || e}`); return; }
  renderLogHistory();
  historyStatus('Deleted from Log history.');
}
