// Stops on the way that earlier versions wrote down in Hinglish, "Raste mein (NAME se 1.23 km)", are shown and
// exported in English; every other name as it is.
function englishName(name) {
  const old = /^Raste mein(?: \((.+) se ([\d.]+) km\))?$/.exec(name || '');
  return !old ? name : old[1] ? `On the way (${old[2]} km from ${old[1]})` : 'On the way';
}

// A log entry as the log shows it: the station, when the train passed it (and how fast) or stood there (or arrived,
// where the journey ended), how close it came, and the highest speed on the way to it from the entry before (prev).
function entryText(e, prev) {
  let details = e.end ? `Arrived: ${fmt(e.arr)} · the journey ended here`
    : e.type === 'halt' ? `Stopped: ${fmt(e.arr)} to ${fmt(e.dep)} (${Math.round((e.dep - e.arr)/60000*10)/10} min)`
    : `Passed: ${fmt(e.t)}${Number.isFinite(e.kmh) ? ` at ${e.kmh} km/h` : ''}`;
  // How close the train came to the station's listed position.
  if (Number.isFinite(e.near)) details += ` · within ${e.near} m`;
  const top = topOnTheWay(e, prev);
  if (top != null) details += ` · up to ${top} km/h on the way`;
  return {title: stationLabel({...e, name: englishName(e.name)}), details};
}

// A halt's times, in short: 10:40:00–10:42:00, or "arrived 10:40:00" where the journey ended.
const haltTimes = e => (e.end ? `arrived ${fmt(e.arr)}` : `${fmt(e.arr)}–${fmt(e.dep)}`);

// The log on the main screen: a card for each entry, the latest on top.
function render() {
  $('log').replaceChildren();
  if (!log.length) $('log').textContent = 'No station logged yet.';
  const before = entriesBefore();
  for (const e of logByTime().reverse()) {
    const card = document.createElement('div'), title = document.createElement('b'), details = document.createElement('div');
    const text = entryText(e, before.get(e));
    card.className = 'card ' + (e.type === 'halt' ? 'stop' : 'pass');
    title.textContent = text.title;
    details.textContent = text.details;
    card.append(title, details);
    if (e.type === 'halt') card.append(remarkRow(e));
    $('log').append(card);
  }
  showClockLog();
  showSpeedRecord();
}

// The "Speed" part above the journey log: the top speed and the average while running in one line; opened, a graph
// of the journey's speed with its stations, when and between which stations the top speed was, and how long the
// train ran and stood.
function showSpeedRecord() {
  const notes = $('speed-notes');
  notes.replaceChildren();
  if (!speedLog.length) {
    $('speed-summary').textContent = 'Speed: no record yet';
    $('speed-graph').innerHTML = '';
    return;
  }
  const chart = speedChart(speedLog, log), running = speedLog.filter(s => s[1] >= 5);
  const average = running.length ? Math.round(running.reduce((sum, s) => sum + s[1], 0) / running.length) : null;
  $('speed-summary').textContent = `Speed: top ${chart.top.kmh} km/h` + (average != null ? ` · average ${average} km/h` : '');
  $('speed-graph').innerHTML = speedSvg(chart);
  const label = e => stationLabel({...e, name: englishName(e.name)});
  const entries = logByTime();
  const before = entries.filter(e => entryEnd(e) <= chart.top.t).at(-1), after = entries.find(e => entryStart(e) > chart.top.t);
  const place = before && after ? `, between ${label(before)} and ${label(after)}` : before ? `, after ${label(before)}` : after ? `, before ${label(after)}` : '';
  const duration = seconds => {
    const minutes = Math.round(seconds / 60);
    return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
  };
  const times = `running ${duration(running.length * SPEED_WINDOW / 1000)}, standing ${duration((speedLog.length - running.length) * SPEED_WINDOW / 1000)}`;
  for (const text of [
    `Top speed: ${chart.top.kmh} km/h at ${fmt(chart.top.t)}${place}.`,
    average != null ? `Average while running: ${average} km/h · ${times}.` : `R${times.slice(1)}.`,
    `Each point is the GPS speed averaged over 10 seconds, from ${fmt(chart.from)} to ${fmt(chart.to)}.`]) {
    const line = document.createElement('div');
    line.textContent = text;
    notes.append(line);
  }
}

// The speed graph laid out, `wide` x `tall`: time across the plotting area, the speed up to a round number above the
// top (steps of 20 km/h below 160, else 40, at least half a step above it). In each of at most 240 columns the highest speed in it, so short peaks
// stay; more than a minute without a sample breaks the line. Each entry is a mark at the foot (stop: a halt), and
// the top speed is marked where it was.
function speedChart(record, entries, wide = 600, tall = 160) {
  const area = {left: 34, right: wide - 10, top: 12, bottom: tall - 22};
  const from = record[0][0], to = record[record.length - 1][0], span = Math.max(1, to - from);
  let most = record[0];
  for (const s of record) if (s[1] > most[1]) most = s;
  // A round number above the top, with at least half a step to spare so the top's own label stays inside.
  const step = most[1] < 160 ? 20 : 40, yMax = (Math.floor((most[1] + step / 2) / step) + 1) * step;
  const x = t => area.left + (t - from) / span * (area.right - area.left);
  const y = kmh => area.bottom - kmh / yMax * (area.bottom - area.top);
  const segments = [];
  let segment = null, previous = null, column = null;
  for (const [t, kmh] of record) {
    if (previous == null || t - previous > 60000) { segment = []; segments.push(segment); column = null; }
    const c = Math.round((t - from) / span * 239);
    if (c === column) segment[segment.length - 1].kmh = Math.max(segment[segment.length - 1].kmh, kmh);
    else { segment.push({c, kmh}); column = c; }
    previous = t;
  }
  return {
    wide, tall, area, yMax, from, to,
    grid: Array.from({length: yMax / step + 1}, (_, i) => ({kmh: i * step, y: y(i * step)})),
    segments: segments.map(points => points.map(p => [area.left + p.c / 239 * (area.right - area.left), y(p.kmh)])),
    top: {kmh: most[1], t: most[0], x: x(most[0]), y: y(most[1])},
    ticks: entries.filter(e => entryStart(e) >= from && entryStart(e) <= to)
      .map(e => ({x: x(entryStart(e)), type: e.type === 'halt' ? 'stop' : 'pass'}))
  };
}
function speedSvg(c) {
  const n = v => Math.round(v * 10) / 10, {left, right, top, bottom} = c.area;
  const hm = t => { const d = new Date(t); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${c.wide} ${c.tall}" role="img" aria-label="Speed over the journey" font-family="system-ui,sans-serif" font-size="11">`];
  for (const g of c.grid) {
    parts.push(`<line x1="${left}" x2="${right}" y1="${n(g.y)}" y2="${n(g.y)}" stroke="#334155" stroke-width="1"/>`,
      `<text x="${left - 6}" y="${n(g.y + 4)}" text-anchor="end" fill="#94a3b8">${g.kmh}</text>`);
  }
  for (const tick of c.ticks) {
    parts.push(`<line x1="${n(tick.x)}" x2="${n(tick.x)}" y1="${bottom}" y2="${bottom - 8}" stroke="${tick.type === 'stop' ? '#f59e0b' : '#22c55e'}" stroke-width="2"/>`);
  }
  for (const points of c.segments) {
    parts.push(points.length > 1
      ? `<polyline points="${points.map(p => `${n(p[0])},${n(p[1])}`).join(' ')}" fill="none" stroke="#60a5fa" stroke-width="2" stroke-linejoin="round"/>`
      : `<circle cx="${n(points[0][0])}" cy="${n(points[0][1])}" r="1.5" fill="#60a5fa"/>`);
  }
  parts.push(`<circle cx="${n(c.top.x)}" cy="${n(c.top.y)}" r="3.5" fill="#f59e0b"/>`,
    `<text x="${n(Math.min(right - 12, Math.max(left + 12, c.top.x)))}" y="${n(c.top.y - 7)}" text-anchor="middle" fill="#fbbf24" font-weight="700">${c.top.kmh}</text>`,
    `<text x="${left}" y="${bottom + 16}" fill="#94a3b8">${hm(c.from)}</text>`,
    `<text x="${right}" y="${bottom + 16}" text-anchor="end" fill="#94a3b8">${hm(c.to)}</text>`, '</svg>');
  return parts.join('');
}

// The journey log in the full-screen clock. Closed, it is one line: the stop in progress, or else the latest entry
// in short (the time it was passed, or from when to when the train stood there), marked as in the log. Opened with
// a tap (clockLogOpen), it lists the stop in progress and the last five entries, newest first, as the log has them,
// with their remarks.
function showClockLog() {
  const box = $('clock-log'), head = document.createElement('div'), entries = logByTime();
  box.className = clockLogOpen ? 'open' : '';
  box.replaceChildren(head);
  if (clockLogOpen) {
    head.className = 'head';
    setLine(head, '▾ Journey log');
    const rows = [];
    const withRemark = (text, remark) => remark ? `${text} · Remark: ${remark}` : text;
    if (liveStop) rows.push(['stop', `Stopped now: ${liveStop.where}`, withRemark(`since ${fmt(liveStop.start)} (${stoodFor()} min)`, remarkAt(liveStop.start))]);
    const before = entriesBefore();
    for (const e of entries.slice(-5).reverse()) {
      const text = entryText(e, before.get(e));
      rows.push([e.type === 'halt' ? 'stop' : 'pass', text.title, withRemark(text.details, e.type === 'halt' && e.remark)]);
    }
    if (!rows.length) rows.push(['', '', 'No station logged yet.']);
    for (const [type, title, details] of rows) {
      const row = document.createElement('div'), rest = document.createElement('span');
      row.className = type ? `item ${type}` : 'item';
      if (title) {
        const name = document.createElement('b');
        name.textContent = title;
        row.append(name);
      }
      rest.textContent = title ? ' ' + details : details;
      row.append(rest);
      box.append(row);
    }
    return;
  }
  const newest = entries[entries.length - 1];
  if (liveStop) {
    head.className = 'head stop';
    setLine(head, `▸ Stopped now: ${liveStop.where}`, ` · ${stoodFor()} min`);
  } else if (newest) {
    const halt = newest.type === 'halt';
    head.className = 'head ' + (halt ? 'stop' : 'pass');
    setLine(head, `▸ Last: ${entryText(newest).title}`, ` · ${halt ? haltTimes(newest) : fmt(newest.t)}`);
  } else {
    head.className = 'head';
    setLine(head, '▸ No station logged yet.');
  }
}
function closeClockLog() {
  if (!clockLogOpen) return;
  clockLogOpen = false;
  showClockLog();
}

