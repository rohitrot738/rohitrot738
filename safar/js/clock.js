// Clock: date and time with seconds, and the phone's battery. clockMode: whether it is the full-screen clock (below).
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
let clockMode = false, clockLock = null;
function showClock() {
  const now = new Date(), two = n => String(n).padStart(2, '0');
  $('clock-hm').textContent = `${two(now.getHours())}:${two(now.getMinutes())}`;
  $('clock-sec').textContent = two(now.getSeconds());
  // The standing time keeps counting between fixes.
  if (tracking && liveStop && !replaying) showLiveStop(now.getTime());
  const date = `${DAYS[now.getDay()]}, ${two(now.getDate())} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
  if ($('clock-date').textContent !== date) {
    $('clock-date').textContent = date;
    // A new day may be longer to write ("Wednesday" after "Tuesday"): the full-screen clock is laid out again.
    if (clockMode) fitClock();
  }
  showBattery();
}
// The phone's battery: beside the date in the clock, and beside EXIT in the full-screen clock, where the phone's own
// top bar (which shows it) is hidden. The browser tells how full it is and whether it is charging
// (navigator.getBattery). It is read again at every tick of the clock, so a change shows within a second even if
// the browser's word of it was missed. The fill turns amber at 30 % and red at 15 % (the number red too), and a bolt
// lies over it while it charges. Where the browser cannot tell, nothing is shown.
const BATTERY_HALF = 30, BATTERY_LOW = 15;
let battery = null;
function showBattery() {
  const shown = $('clock-battery'), level = Number(battery?.level);
  if (!(level >= 0 && level <= 1)) { shown.hidden = true; return; }
  const percent = Math.round(level * 100), charging = battery.charging === true;
  const look = (percent <= BATTERY_LOW ? 'low' : percent <= BATTERY_HALF ? 'half' : 'full') + (charging ? ' charging' : '');
  if (shown.hidden === false && shown.className === look && $('battery-level').textContent === percent + '%') return;
  shown.hidden = false;
  shown.className = look;
  $('battery-fill').style.width = percent + '%';
  $('battery-level').textContent = percent + '%';
}
try {
  Promise.resolve(navigator.getBattery?.()).then(found => {
    battery = found || null;
    battery?.addEventListener?.('levelchange', showBattery);
    battery?.addEventListener?.('chargingchange', showBattery);
    showBattery();
  }).catch(e => console.warn('The battery cannot be read', e));
} catch (e) { console.warn('The battery cannot be read', e); }
showClock();
setInterval(showClock, 1000);

// Full-screen clock. Only the look changes: tracking and the log go on underneath, and the screen is kept on.
// The four-corners sign video apps use for full screen.
const FULLSCREEN_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>';
// What the clock's time really measures here, for every 100 px of font size: its width (hours, minutes and the
// small seconds with their gap), the height of a digit, and how far under the top of the line the digits stand.
// They are measured and not assumed, because the font differs from phone to phone and Android applies the phone's
// own font-size setting to text inside the app: with that set to "small" the digits came out a fifth smaller than
// planned.
function clockMetrics(time) {
  time.style.fontSize = '100px';
  const width = time.offsetWidth || 305;
  const line = time.offsetHeight || 100;        // the line is as tall as the font is really drawn
  const foot = $('clock-foot').offsetTop || line * 0.845;
  let digit = line * 0.711;
  try {
    // The share of the font's size that a digit stands tall, from the font itself.
    const style = getComputedStyle($('clock-hm')), pen = document.createElement('canvas').getContext('2d');
    pen.font = `${style.fontWeight} 100px ${style.fontFamily}`;
    const ink = pen.measureText('0123456789').actualBoundingBoxAscent;
    if (ink > 40 && ink < 100) digit = line * ink / 100;
  } catch (e) { /* the usual share stands in */ }
  return {width, digit, foot};
}

// Where the full-screen clock's parts go on a screen `long` wide and `short` tall (the clock's own measure, turned
// or not). m: the time's measures for 100 px of font (width, digit, foot, as clockMetrics gives them), the date's
// (dateWide, dateTall) and where it starts (dateTop), how tall a line of the next station or the log is (lineTall),
// and how wide EXIT and the gear are together (buttonsWide).
//
// By itself (every size 1) the dial is 182 px in the top corner, the date runs from the left edge towards it, the
// next station and the log follow the date a line each, and the time fills the room under the dial from edge to
// edge, stretched a little either way (up to STRETCH) if its own shape would leave some of that room empty. The two
// lines take the room left of the dial down to its foot where that is enough for them, so the time keeps its size;
// where it is not (the date is tall there), they push the time down. sizes = {time, dial, date, next, log} changes
// that in one of two ways:
// - auto: the dial is made larger or smaller, and the time and the date fill what it leaves them, scaled down by
//   their own sizes (1 = all of it; the date no larger than with the dial as it comes, or it would push the lines
//   down onto the time). The lines keep their own sizes, and the time makes room for them. A larger dial takes room
//   from the time and the date, a smaller one gives the time room back, and nothing covers anything. A dial too
//   tall to leave the time room under it has the time beside it instead.
// - otherwise (Custom): each part keeps the size it is given against that first layout, whatever the others do, and
//   may run into another. The time, which already fills the width, grows taller once it does.
// Either way, a part the user has put somewhere by hand (places, below) stands there instead, at the size it has.
// Gives the sizes used (held to their limits), the limits, the dial's size, the font sizes of the date and of the
// two lines (next, log), the time's font size, stretch and place, and the boxes the parts take (the time's without
// the empty top of its line; a line's as wide as it may run: up to the dial beside it, across the screen below it).
const CLOCK_EDGE = 12, DIAL_SIZE = 182, DIAL_EDGE = 14, CLOCK_GAP = 8, CLOCK_SIDE = 16, STRETCH = 1.3;
function clockLayout(long, short, m, sizes, auto, places) {
  const fitTime = (wide, tall) => {
    const font = Math.max(10, Math.min(wide / m.width, tall / m.digit) * 100);
    return {font, wide: Math.max(1, Math.min(STRETCH, wide / (m.width * font / 100))),
      tall: Math.max(1, Math.min(STRETCH, tall / (m.digit * font / 100)))};
  };
  const under = dial => DIAL_EDGE + dial + CLOCK_GAP;                    // the dial's corner and the gap below it
  // The date's font size when it takes the room left of a dial, up to a share of the screen's height.
  const dateFont = (dial, share) =>
    Math.max(12, Math.min((long - under(dial) - 2 * CLOCK_SIDE - CLOCK_GAP) / m.dateWide, short * share / m.dateTall) * 100);
  const date1 = dateFont(DIAL_SIZE, 0.17);
  const time1 = fitTime(long - 2 * CLOCK_EDGE, short - under(DIAL_SIZE) - CLOCK_EDGE);
  const timeWide1 = m.width * time1.font / 100 * time1.wide, timeTall1 = m.digit * time1.font / 100 * time1.tall;
  const widest = long - 2 * CLOCK_EDGE, grow = Math.max(1, widest / timeWide1);   // larger than this, it is too wide
  // How tall each of the two lines is by itself: what the room between the date and the dial's foot gives it, but
  // from 6.5 % to 9 % of the screen's height, and no more than three fifths of the date's height.
  const dateTall1 = m.dateTall * date1 / 100;
  const lineMost = Math.min(short * 0.09, dateTall1 * 0.6), lineLeast = Math.min(lineMost, short * 0.065);
  const lineRoom = (DIAL_EDGE + DIAL_SIZE - m.dateTop - dateTall1 - 2 * CLOCK_GAP) / 2;
  const line1 = Math.min(lineMost, Math.max(lineLeast, lineRoom)) / m.lineTall * 100;   // as a font size
  const limits = {
    dial: [0.4, Math.max(0.4, Math.min(short - 2 * DIAL_EDGE, long * 0.55) / DIAL_SIZE)],
    time: [0.3, auto ? 1 : Math.max(1, Math.min(grow * STRETCH / time1.tall, (short - 2 * CLOCK_EDGE) / timeTall1))],
    date: [0.3, auto ? 1 : Math.max(1, Math.min((long - 2 * CLOCK_SIDE) / m.dateWide, short * 0.3 / m.dateTall) * 100 / date1)],
    next: [0.5, auto ? 1.5 : 2],
    log: [0.5, auto ? 1.5 : 2]
  };
  const held = {};
  for (const part of ['time', 'dial', 'date', 'next', 'log']) {
    const value = Number(sizes?.[part]);
    held[part] = Math.min(limits[part][1], Math.max(limits[part][0], Number.isFinite(value) ? value : 1));
  }
  const dial = DIAL_SIZE * held.dial, dialLeft = long - DIAL_EDGE - dial, dialFoot = DIAL_EDGE + dial;
  const date = (auto ? Math.min(dateFont(dial, 0.17), date1) : date1) * held.date;
  const nextFont = line1 * held.next, logFont = line1 * held.log;
  // The date, then a line each for the next station and the log; a line that starts beside the dial ends before it.
  const lineBox = (top, font) => [CLOCK_SIDE, top, top < dialFoot ? dialLeft - CLOCK_GAP : long - CLOCK_SIDE, top + m.lineTall * font / 100];
  const nextBox = lineBox(m.dateTop + m.dateTall * date / 100 + CLOCK_GAP, nextFont);
  const logBox = lineBox(nextBox[3] + CLOCK_GAP, logFont);
  let time, room;
  if (auto) {
    // The time's room: the whole width under the dial and the lines, or beside the dial under the lines; the one
    // where it comes out larger.
    const rooms = [
      {left: CLOCK_EDGE, wide: widest, top: Math.max(under(dial), logBox[3] + CLOCK_GAP)},
      {left: CLOCK_EDGE, wide: dialLeft - CLOCK_GAP - CLOCK_EDGE, top: logBox[3] + CLOCK_GAP}
    ].map(r => ({...r, tall: short - CLOCK_EDGE - r.top})).filter(r => r.wide > 0 && r.tall > 0).map(r => {
      const fit = fitTime(r.wide, r.tall);
      return {...r, fit, area: m.width * fit.font / 100 * fit.wide * m.digit * fit.font / 100 * fit.tall};
    });
    room = rooms.reduce((best, r) => !best || r.area > best.area ? r : best, null)
      || {left: CLOCK_EDGE, wide: widest, fit: time1};
    time = {font: room.fit.font * held.time, wide: room.fit.wide, tall: room.fit.tall};
  } else {
    const across = Math.min(held.time, grow);
    time = {font: time1.font * across, wide: time1.wide, tall: time1.tall * held.time / across};
    room = {left: CLOCK_EDGE, wide: widest};
  }
  const timeWide = m.width * time.font / 100 * time.wide;
  time.left = Math.max(0, room.left + (room.wide - timeWide) / 2);
  time.top = short - CLOCK_EDGE - m.foot * time.font / 100 * time.tall;   // the digits stand near the bottom edge
  const rects = {
    dial: [dialLeft, DIAL_EDGE, long - DIAL_EDGE, dialFoot],
    date: [CLOCK_SIDE, m.dateTop, CLOCK_SIDE + m.dateWide * date / 100, m.dateTop + m.dateTall * date / 100],
    next: nextBox,
    log: logBox,
    time: [time.left, time.top + (m.foot - m.digit) * time.font / 100 * time.tall, time.left + timeWide, short - CLOCK_EDGE],
    buttons: [CLOCK_SIDE, DIAL_EDGE, CLOCK_SIDE + m.buttonsWide, m.dateTop - 10]
  };
  // Parts put somewhere by hand (places: part -> [across, down], the point it grows from as shares of the screen):
  // each is drawn there, and back onto the screen if it would stick out; the rest stay in their own places. A line
  // put somewhere runs from there to 16 px short of the right edge, no wider than in its own place and no narrower
  // than 8 times its font.
  const spot = part => {
    const at = places?.[part];
    return Array.isArray(at) && at.length === 2 && at.every(Number.isFinite) ? [at[0] * long, at[1] * short] : null;
  };
  const onScreen = box => {
    const across = Math.max(-box[0], Math.min(0, long - box[2])), down = Math.max(-box[1], Math.min(0, short - box[3]));
    return [box[0] + across, box[1] + down, box[2] + across, box[3] + down];
  };
  const wide = r => r[2] - r[0], tall = r => r[3] - r[1];
  let at;
  if ((at = spot('dial'))) rects.dial = onScreen([at[0] - dial, at[1], at[0], at[1] + dial]);
  if ((at = spot('date'))) rects.date = onScreen([at[0], at[1], at[0] + wide(rects.date), at[1] + tall(rects.date)]);
  if ((at = spot('time'))) {
    const w = wide(rects.time), h = tall(rects.time);
    rects.time = onScreen([at[0] - w / 2, at[1] - h, at[0] + w / 2, at[1]]);
    time.left = rects.time[0];
    time.top = rects.time[3] - m.foot * time.font / 100 * time.tall;
  }
  for (const [part, font] of [['next', nextFont], ['log', logFont]]) {
    if (!(at = spot(part))) continue;
    const own = wide(rects[part]), left = Math.min(at[0], long - CLOCK_SIDE - Math.min(own, 8 * font));
    rects[part] = onScreen([left, at[1], left + Math.min(own, long - CLOCK_SIDE - left), at[1] + tall(rects[part])]);
  }
  return {sizes: held, limits, dial, date, next: nextFont, log: logFont, time, rects};
}

