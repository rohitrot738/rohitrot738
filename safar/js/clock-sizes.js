// The sizes chosen for the full-screen clock, Auto's and Custom's each, and which of the two is in use; kept.
const CLOCK_SIZES_KEY = 'safar-clock-sizes', CLOCK_PARTS = ['time', 'dial', 'date', 'next', 'log'];
const clockSizes = {mode: 'auto', auto: {time: 1, dial: 1, date: 1, next: 1, log: 1}, custom: {time: 1, dial: 1, date: 1, next: 1, log: 1}};
try {
  const saved = JSON.parse(localStorage.getItem(CLOCK_SIZES_KEY) || 'null');
  if (saved) {
    clockSizes.mode = saved.mode === 'custom' ? 'custom' : 'auto';
    for (const mode of ['auto', 'custom']) for (const part of CLOCK_PARTS) {
      const value = Number(saved[mode]?.[part]);
      if (Number.isFinite(value) && value > 0) clockSizes[mode][part] = value;
    }
  }
} catch (e) { console.warn('Could not read the clock sizes', e); }
// The sizes bar: whether it is open, the part being sized, and the limits and sizes of the last layout (before there
// is one, as in a browser without a screen size, the widest limits either way allows).
let clockEditing = false, sizePart = 'time', sizeLimits = null, sizesShown = null, sizeSliding = false;
// Where the parts were put by hand, Auto's and Custom's each (part -> [across, down]: the point it grows from, as
// shares of the screen's width and height); kept. Parts not in it stand in their own places.
const CLOCK_PLACES_KEY = 'safar-clock-places';
const clockPlaces = {auto: {}, custom: {}};
try {
  const saved = JSON.parse(localStorage.getItem(CLOCK_PLACES_KEY) || 'null');
  for (const mode of ['auto', 'custom']) for (const part of CLOCK_PARTS) {
    const at = saved?.[mode]?.[part];
    if (Array.isArray(at) && at.length === 2 && at.every(Number.isFinite)) clockPlaces[mode][part] = at;
  }
} catch (e) { console.warn('Could not read the clock places', e); }
const placesInUse = () => clockPlaces[clockSizes.mode];
function saveClockPlaces() {
  try { localStorage.setItem(CLOCK_PLACES_KEY, JSON.stringify(clockPlaces)); } catch (e) { console.warn('Clock places not saved', e); }
}
let laidNow = null; // the last layout's boxes, and the clock's measure (long, short): what a finger lands on
const SIZE_LIMITS = {
  auto: {time: [0.3, 1], dial: [0.4, 2], date: [0.3, 1], next: [0.5, 1.5], log: [0.5, 1.5]},
  custom: {time: [0.3, 1.3], dial: [0.4, 2], date: [0.3, 1.5], next: [0.5, 2], log: [0.5, 2]}
};
const sizesInUse = () => clockSizes[clockSizes.mode];
const partLimits = () => (sizeLimits || SIZE_LIMITS[clockSizes.mode])[sizePart];

// The speed dial at a size, its ring, number and unit in proportion; without one, at its everyday size.
function sizeDial(size) {
  const dial = $('speedo'), k = size / DIAL_SIZE;
  dial.style.width = dial.style.height = size ? size + 'px' : '';
  dial.style.borderWidth = size ? 6 * k + 'px' : '';
  $('speed').style.fontSize = size ? 66 * k + 'px' : '';
  $('speed-unit').style.fontSize = size ? 18 * k + 'px' : '';
  $('speed-unit').style.marginTop = size ? 4 * k + 'px' : '';
}
// The speed dial, which lies outside the clock's own box, put on the page where the clock has it (box, in the
// clock's measure): turned, the clock's left-to-right runs down the page and its top-to-bottom from the page's right
// edge leftwards. Without a box, back to its everyday place.
function placeDial(box, turned) {
  const style = $('speedo').style;
  if (!box) { style.left = style.top = style.right = style.bottom = ''; return; }
  style.left = (turned ? window.innerWidth - box[3] : box[0]) + 'px';
  style.top = (turned ? box[0] : box[1]) + 'px';
  style.right = style.bottom = 'auto';
}

// Shows the sizes bar as things stand: open only in the full-screen clock after the gear, the part being sized
// picked, the way in use, and the slider and percentage at that part's size.
function showSizes(shown) {
  sizesShown = shown;
  const open = clockMode && clockEditing, bar = $('clock-sizes');
  bar.hidden = !open;
  if (!open) fingers.clear();
  // The bar keeps to the half of the screen away from the part being sized (before there is a layout: at the top
  // for the time, which stands at the bottom, and at the bottom for the rest).
  const r = laidNow?.rects[sizePart];
  bar.className = (r ? r[1] + r[3] > laidNow.short : sizePart === 'time') ? '' : 'low';
  $('clock-edit').className = open ? 'on' : '';
  for (const part of CLOCK_PARTS) $('size-' + part).className = part === sizePart ? 'on' : '';
  $('size-auto').className = clockSizes.mode === 'auto' ? 'on' : '';
  $('size-custom').className = clockSizes.mode === 'custom' ? 'on' : '';
  const [low, high] = partLimits(), value = shown[sizePart];
  $('size-value').textContent = Math.round(value * 100) + '%';
  $('size-fill').style.width = $('size-thumb').style.left = (high > low ? (value - low) / (high - low) * 100 : 100).toFixed(1) + '%';
}

// Lays the full-screen clock out for the real screen (see clockLayout), turned when the phone is upright.
function fitClock() {
  const card = $('clock-card'), time = $('clock-time'), date = $('clock-date'), nextLine = $('clock-next'), logLine = $('clock-log');
  const w = window.innerWidth, h = window.innerHeight, known = Number.isFinite(w) && Number.isFinite(h);
  const turned = clockMode && known && h > w;
  document.body.className = clockMode ? (turned ? 'clockmode turned' : 'clockmode') : '';
  if (!clockMode) clockEditing = false;
  if (!clockMode || !known) {
    card.style.width = card.style.height = time.style.fontSize = date.style.fontSize = '';
    time.style.transform = time.style.left = time.style.top = '';
    for (const line of [nextLine, logLine]) line.style.fontSize = line.style.left = line.style.top = line.style.width = '';
    logLine.style.maxHeight = date.style.left = date.style.top = '';
    laidNow = null;
    sizeDial(null);
    placeDial(null);
    sizeLimits = null;
    showSizes(sizesInUse());
    placeSizeBox(null);
    return;
  }
  const long = Math.max(w, h), short = Math.min(w, h);
  card.style.width = turned ? long + 'px' : '';
  card.style.height = turned ? short + 'px' : '';
  time.style.transform = time.style.left = time.style.top = '';
  const m = clockMetrics(time);
  date.style.fontSize = '100px';
  m.dateWide = date.offsetWidth || 1150;
  m.dateTall = date.offsetHeight || 117;
  // The date's own place: 10 px under EXIT and the gear.
  const buttons = $('clock-buttons');
  m.dateTop = buttons.offsetTop + buttons.offsetHeight + 10 || 59;
  m.buttonsWide = buttons.offsetWidth || 92;
  nextLine.style.fontSize = '100px';
  m.lineTall = nextLine.offsetHeight || 120;
  const laid = clockLayout(long, short, m, sizesInUse(), clockSizes.mode !== 'custom', placesInUse());
  laidNow = {rects: laid.rects, long, short};
  date.style.left = laid.rects.date[0] + 'px';
  date.style.top = laid.rects.date[1] + 'px';
  placeDial(laid.rects.dial, turned);
  time.style.fontSize = laid.time.font + 'px';
  time.style.transform = `scale(${laid.time.wide.toFixed(3)}, ${laid.time.tall.toFixed(3)})`;
  time.style.left = laid.time.left + 'px';
  time.style.top = laid.time.top + 'px';
  date.style.fontSize = laid.date + 'px';
  for (const [line, font, r] of [[nextLine, laid.next, laid.rects.next], [logLine, laid.log, laid.rects.log]])
    Object.assign(line.style, {fontSize: font + 'px', left: r[0] + 'px', top: r[1] + 'px', width: r[2] - r[0] + 'px'});
  // Opened, the log runs down over the clock as far as the bottom edge (its panel reaches 6 px past its lines).
  logLine.style.maxHeight = short - CLOCK_EDGE - 6 - laid.rects.log[1] + 'px';
  sizeDial(laid.dial);
  sizeLimits = laid.limits;
  // While the dial is sized, the bar keeps to its left, where there is room for it.
  const leftOfDial = laid.rects.dial[0] - CLOCK_GAP - CLOCK_EDGE;
  $('clock-sizes').style.right = sizePart === 'dial' && leftOfDial >= 300 ? long - laid.rects.dial[0] + CLOCK_GAP + 'px' : '';
  showSizes(laid.sizes);
  placeSizeBox(laid, long, short);
}

// The dashed box round the part being sized, with a handle at each corner (top left, top right, bottom right,
// bottom left), in the clock's own measure, while the bar is open. sizeBox: the point the part grows from, which
// stays put as it does: the dial's top right corner, the middle of the time's foot, and the top left of the date
// and of each line.
let sizeBox = null;
function placeSizeBox(laid, long, short) {
  const open = Boolean(laid && clockMode && clockEditing);
  $('size-box').hidden = !open;
  for (let i = 0; i < 4; i++) $('size-handle-' + i).hidden = !open;
  sizeBox = null;
  if (!open) return;
  const r = laid.rects[sizePart], [left, top, right, bottom] = [r[0] - 6, r[1] - 6, r[2] + 6, r[3] + 6];
  Object.assign($('size-box').style, {left: left + 'px', top: top + 'px', width: right - left + 'px', height: bottom - top + 'px'});
  // A handle never goes past the screen's edge, so a finger always finds it.
  const onScreen = (value, most) => Math.min(most - 14, Math.max(14, value)) + 'px';
  [[left, top], [right, top], [right, bottom], [left, bottom]].forEach(([across, down], i) => {
    Object.assign($('size-handle-' + i).style, {left: onScreen(across, long), top: onScreen(down, short)});
  });
  sizeBox = {stays: sizePart === 'dial' ? [r[2], r[1]] : sizePart === 'time' ? [(r[0] + r[2]) / 2, r[3]] : [r[0], r[1]]};
}
window.addEventListener?.('resize', fitClock);

function saveClockSizes() {
  try { localStorage.setItem(CLOCK_SIZES_KEY, JSON.stringify(clockSizes)); } catch (e) { console.warn('Clock sizes not saved', e); }
  fitClock();
}
// Sets the size of the part being sized, held to its limits.
function setClockSize(value) {
  const [low, high] = partLimits();
  sizesInUse()[sizePart] = Math.round(Math.min(high, Math.max(low, value)) * 100) / 100;
  saveClockSizes();
}
function pickSizePart(part) { sizePart = part; fitClock(); }
function setSizeMode(mode) { clockSizes.mode = mode; saveClockSizes(); }
// The gear closes the log if it was opened, so its line can be sized.
$('clock-edit').onclick = () => {
  if (!clockMode) return;
  clockEditing = !clockEditing;
  if (clockEditing) closeClockLog();
  fitClock();
};
$('size-done').onclick = () => { clockEditing = false; fitClock(); };
for (const part of CLOCK_PARTS) $('size-' + part).onclick = () => pickSizePart(part);
// While the bar is open, a tap on the time, the dial, the date or a line picks it too. Otherwise a tap on the log
// opens or closes it.
$('clock-time').onclick = () => { if (clockMode && clockEditing) pickSizePart('time'); };
$('clock-date').onclick = () => { if (clockMode && clockEditing) pickSizePart('date'); };
$('speedo').onclick = () => { if (clockMode && clockEditing) pickSizePart('dial'); };
$('clock-next').onclick = () => { if (clockMode && clockEditing) pickSizePart('next'); };
$('clock-log').onclick = () => {
  if (!clockMode) return;
  if (clockEditing) { pickSizePart('log'); return; }
  clockLogOpen = !clockLogOpen;
  showClockLog();
};
$('size-auto').onclick = () => setSizeMode('auto');
$('size-custom').onclick = () => setSizeMode('custom');
$('size-down').onclick = () => setClockSize((sizesShown || sizesInUse())[sizePart] - 0.05);
$('size-up').onclick = () => setClockSize((sizesShown || sizesInUse())[sizePart] + 0.05);
// "Reset": the way in use goes back to the sizes and places the clock lays out by itself.
$('size-reset').onclick = () => {
  for (const part of CLOCK_PARTS) sizesInUse()[part] = 1;
  clockPlaces[clockSizes.mode] = {};
  saveClockPlaces();
  saveClockSizes();
};
// The slider: a touch on its track, and the finger drawn along it, set the size. The track lies across the clock,
// which is turned on its side while the phone is upright, so then it runs down the screen.
function slideClockSize(event) {
  const track = $('size-track').getBoundingClientRect(), turned = document.body.className.includes('turned');
  const along = turned ? (event.clientY - track.top) / track.height : (event.clientX - track.left) / track.width;
  const [low, high] = partLimits();
  setClockSize(low + Math.min(1, Math.max(0, along)) * (high - low));
}
$('size-track').onpointerdown = event => {
  sizeSliding = true;
  try { $('size-track').setPointerCapture?.(event.pointerId); } catch (e) { /* the finger is followed anyway */ }
  slideClockSize(event);
};
$('size-track').onpointermove = event => { if (sizeSliding) slideClockSize(event); };
$('size-track').onpointerup = $('size-track').onpointercancel = () => { sizeSliding = false; };
// The slider's touches are the page's own. Otherwise a quick slide ends in a "fling", and the browser drops a tap
// made while that lasts (it takes it for stopping a scroll): "Done" right after sliding did nothing, a few
// times in ten.
$('size-track').addEventListener?.('touchstart', event => event.preventDefault(), {passive: false});

// Sizing like a picture. A point of the page in the clock's own measure: turned, the clock's left-to-right runs
// down the page and its top-to-bottom from the page's right edge leftwards.
const clockPoint = event => document.body.className.includes('turned')
  ? [event.clientY, window.innerWidth - event.clientX] : [event.clientX, event.clientY];
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const sizeNow = () => (sizesShown || sizesInUse())[sizePart];
// A corner drawn away from where the part stands makes it larger, towards it smaller: by how much farther or
// nearer the finger is now than where it took the handle.
let cornerDrag = null;
for (let i = 0; i < 4; i++) {
  const handle = $('size-handle-' + i);
  handle.onpointerdown = event => {
    if (!sizeBox) return;
    try { handle.setPointerCapture?.(event.pointerId); } catch (e) { /* the finger is followed anyway */ }
    cornerDrag = {pointer: event.pointerId, from: clockPoint(event), stays: sizeBox.stays, size: sizeNow()};
  };
  handle.onpointermove = event => {
    if (!cornerDrag || event.pointerId !== cornerDrag.pointer) return;
    const reach = point => Math.max(30, apart(point, cornerDrag.stays));
    setClockSize(cornerDrag.size * reach(clockPoint(event)) / reach(cornerDrag.from));
  };
  handle.onpointerup = handle.onpointercancel = event => { if (cornerDrag?.pointer === event.pointerId) cornerDrag = null; };
  handle.addEventListener?.('touchstart', event => event.preventDefault(), {passive: false});
}
// Two fingers anywhere on the clock (not on the bar or a handle), spread or pinched, size the part the same way:
// by how much farther apart or closer together they are than when the second one came down.
const fingers = new Map();
let pinch = null;
// One finger on a part (or in the dashed box round the part being sized), drawn more than MOVE_AFTER px, moves that
// part with it and picks it for sizing; where it ends up is kept. Less than that is a tap. EXIT and the gear stay.
const MOVE_AFTER = 6;
let moving = null;
function partAt(point) {
  if (!laidNow) return null;
  const inside = (r, slack) => point[0] >= r[0] - slack && point[0] <= r[2] + slack && point[1] >= r[1] - slack && point[1] <= r[3] + slack;
  if (inside(laidNow.rects[sizePart], 6)) return sizePart;
  return ['log', 'next', 'date', 'dial', 'time'].find(part => inside(laidNow.rects[part], 0)) || null;
}
// The point a part grows from, where it stands now (as in placeSizeBox).
function anchorOf(part) {
  const r = laidNow.rects[part];
  return part === 'dial' ? [r[2], r[1]] : part === 'time' ? [(r[0] + r[2]) / 2, r[3]] : [r[0], r[1]];
}
document.body.onpointerdown = event => {
  if (!clockMode || !clockEditing || event.target?.closest?.('#clock-sizes, .size-handle, #clock-buttons, #remark-sheet')) return;
  fingers.set(event.pointerId, [event.clientX, event.clientY]);
  const [a, b] = fingers.values();
  pinch = fingers.size === 2 ? {apart: Math.max(20, apart(a, b)), size: sizeNow()} : null;
  moving = null;
  if (fingers.size !== 1) return;
  const from = clockPoint(event), part = partAt(from);
  if (part) moving = {pointer: event.pointerId, part, from, spot: anchorOf(part), going: false};
};
document.body.onpointermove = event => {
  if (!fingers.has(event.pointerId)) return;
  fingers.set(event.pointerId, [event.clientX, event.clientY]);
  if (moving?.pointer === event.pointerId && laidNow) {
    const to = clockPoint(event), across = to[0] - moving.from[0], down = to[1] - moving.from[1];
    if (!moving.going && Math.hypot(across, down) < MOVE_AFTER) return;
    moving.going = true;
    sizePart = moving.part;
    placesInUse()[moving.part] = [(moving.spot[0] + across) / laidNow.long, (moving.spot[1] + down) / laidNow.short];
    fitClock();
    return;
  }
  if (!pinch || fingers.size !== 2) return;
  const [a, b] = fingers.values();
  setClockSize(pinch.size * apart(a, b) / pinch.apart);
};
document.body.onpointerup = document.body.onpointercancel = event => {
  fingers.delete(event.pointerId);
  if (fingers.size !== 2) pinch = null;
  if (moving?.pointer !== event.pointerId) return;
  // Kept where it stands, which is back on the screen if the finger took it past an edge.
  if (moving.going && laidNow) {
    const at = anchorOf(moving.part);
    placesInUse()[moving.part] = [at[0] / laidNow.long, at[1] / laidNow.short];
    saveClockPlaces();
  }
  moving = null;
};
// Two fingers on the full-screen clock are the page's own: the browser neither zooms nor makes a scroll or fling
// of them (one would swallow the next tap, as with the slider).
const ownTouches = event => { if (clockMode && event.touches?.length >= 2) event.preventDefault(); };
document.addEventListener?.('touchstart', ownTouches, {passive: false});
document.addEventListener?.('touchmove', ownTouches, {passive: false});

function setClockMode(on) {
  clockMode = on;
  if (!on) {
    clockEditing = false;
    closeClockLog();
  }
  // EXIT first: the clock is laid out round it (the full-screen sign is taller, and the date would come out higher
  // than it was measured, the lines after it with it).
  $('clock-full').innerHTML = on ? 'EXIT' : FULLSCREEN_ICON;
  fitClock();
  // In the app, the phone's own bars (status bar on top, buttons below) are hidden while the clock is up.
  const native = nativePlugin('SafarBuffer');
  try { native?.fullScreen?.({on})?.catch?.(e => console.warn('Full screen failed', e)); }
  catch (e) { console.warn('Full screen failed', e); }
  if (on) {
    navigator.wakeLock?.request('screen').then(lock => {
      if (clockMode) clockLock = lock; else lock.release();
    }).catch(e => console.warn('No screen wake lock', e));
    // In a browser this hides its bars where the phone allows it (the app does it natively, above; there the page's
    // own request is turned down at once). The clock covers the page either way.
    if (!native) { try { document.documentElement?.requestFullscreen?.()?.catch?.(() => {}); } catch (e) { /* not supported */ } }
  } else {
    if (clockLock) { clockLock.release().catch(() => {}); clockLock = null; }
    try { if (document.fullscreenElement) document.exitFullscreen?.()?.catch?.(() => {}); } catch (e) { /* not supported */ }
  }
}
$('clock-full').onclick = () => setClockMode(!clockMode);

$('clock-full').innerHTML = FULLSCREEN_ICON;
fitClock();

// Colour of the time: a dropdown of ten colours shown as colours, not names; the pick is remembered.
const CLOCK_COLOR_KEY = 'safar-clock-color';
const CLOCK_COLORS = ['#f8fafc', '#facc15', '#fb923c', '#f87171', '#f472b6', '#c084fc', '#60a5fa', '#22d3ee', '#4ade80', '#a3e635'];
function setClockColor(color, remember = true) {
  if (!CLOCK_COLORS.includes(color)) color = CLOCK_COLORS[0];
  $('clock-time').style.color = color;
  $('clock-color-now').style.background = color;
  Array.from($('clock-color-menu').children).forEach(choice => { choice.className = choice.dataset.color === color ? 'on' : ''; });
  if (remember) { try { localStorage.setItem(CLOCK_COLOR_KEY, color); } catch (e) { console.warn('Colour not saved', e); } }
}
for (const color of CLOCK_COLORS) {
  const choice = document.createElement('button');
  choice.type = 'button';
  choice.dataset.color = color;
  choice.style.background = color;
  choice.onclick = () => { setClockColor(color); $('clock-color-menu').hidden = true; };
  $('clock-color-menu').append(choice);
}
$('clock-color-menu').hidden = true;
$('clock-color').onclick = () => { $('clock-color-menu').hidden = !$('clock-color-menu').hidden; };
setClockColor(localStorage.getItem(CLOCK_COLOR_KEY) || CLOCK_COLORS[0], false);
