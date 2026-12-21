// The full-screen clock: colours, sizes, places, the next station and the journey log in it, moved by hand.
const {assert, setup, lineText, clockTime, fix, flush, stationFetcher} = require('./helpers.cjs');

module.exports = async () => {
  // Full-screen clock: only the look changes; a station passed meanwhile is still logged, with its speed shown.
  const big = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  big.elements.start.onclick();
  big.elements['clock-full'].onclick();
  assert.equal(big.elements.body.className, 'clockmode');
  assert.equal(big.elements['clock-full'].innerHTML, 'EXIT');
  big.watches[0].success(fix(27.99, 100000));
  await flush();
  big.watches[0].success(fix(28, 110000));
  big.watches[0].success(fix(28.01, 120000));
  assert.equal(JSON.parse(big.store.get('trainlog'))[0].id, 'TST');
  assert.equal(big.elements.speed.textContent, '36');
  big.elements['clock-full'].onclick();
  assert.equal(big.elements.body.className, '');
  // Ten colours for the time in a dropdown that shows the colours themselves; the pick is kept for the next start.
  const menu = big.elements['clock-color-menu'];
  assert.equal(menu.children.length, 10);
  assert.ok(menu.children.every(choice => !choice.textContent && /^#[0-9a-f]{6}$/.test(choice.style.background)));
  assert.equal(menu.hidden, true);
  assert.equal(big.elements['clock-time'].style.color, '#f8fafc');
  big.elements['clock-color'].onclick();
  assert.equal(menu.hidden, false);
  menu.children[4].onclick();
  assert.equal(menu.hidden, true);
  assert.equal(big.elements['clock-time'].style.color, '#f472b6');
  assert.equal(big.elements['clock-color-now'].style.background, '#f472b6');
  const recoloured = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), big.store);
  assert.equal(recoloured.elements['clock-time'].style.color, '#f472b6');
  assert.equal(recoloured.elements['clock-color-now'].style.background, '#f472b6');
  assert.match(big.elements['clock-full'].innerHTML, /^<svg /);

  // ---- Sizes of the full-screen clock. A small gear next to EXIT, there only in full screen, opens a bar where the
  // time (hours, minutes and seconds together), the speed dial and the date are each made larger or smaller, in two
  // ways: Auto, where the time and the date fill what the dial leaves them, and Custom, where each keeps its own size.
  const near = (a, b, what) => assert.ok(Math.abs(a - b) < 0.01, `${what}: ${a} against ${b}`);
  const tallness = box => box[3] - box[1], wideness = box => box[2] - box[0];
  const covers = (a, b) => a[0] < b[2] - 0.5 && b[0] < a[2] - 0.5 && a[1] < b[3] - 0.5 && b[1] < a[3] - 0.5;
  const within = (box, long, short) => box[0] >= -0.5 && box[1] >= -0.5 && box[2] <= long + 0.5 && box[3] <= short + 0.5;
  const layout = big.context.clockLayout;
  // lineTall: how tall a line of the next station or the log is, for 100 px of font.
  const measures = {width: 304, digit: 72, foot: 84, dateWide: 1150, dateTall: 117, dateTop: 59, buttonsWide: 92, lineTall: 120};
  const ones = {time: 1, dial: 1, date: 1, next: 1, log: 1};
  // Untouched, either way lays the clock out exactly as before its sizes could be set.
  const smallFont = {...measures, width: 244, digit: 57.6, foot: 67, dateWide: 920, dateTall: 94, dateTop: 55, lineTall: 96};
  for (const [long, short, m] of [[780, 360, measures], [735, 360, smallFont], [891, 411, measures], [640, 360, measures], [1280, 800, measures]]) {
    const font = Math.max(40, Math.min((long - 24) / m.width, (short - 216) / m.digit) * 100);
    const wide = Math.max(1, Math.min(1.3, (long - 24) / (m.width * font / 100)));
    const tall = Math.max(1, Math.min(1.3, (short - 216) / (m.digit * font / 100)));
    const date = Math.max(12, Math.min((long - 244) / m.dateWide, short * 0.17 / m.dateTall) * 100);
    for (const auto of [true, false]) {
      const got = layout(long, short, m, ones, auto), what = `${long}x${short} ${auto ? 'Auto' : 'Custom'}`;
      near(got.dial, 182, what + ' dial');
      near(got.date, date, what + ' date');
      near(got.time.font, font, what + ' time font');
      near(got.time.wide, wide, what + ' time stretch across');
      near(got.time.tall, tall, what + ' time stretch up');
      near(got.time.left, Math.max(0, (long - m.width * font / 100 * wide) / 2), what + ' time left');
      near(got.time.top, short - 12 - m.foot * font / 100 * tall, what + ' time top');
    }
  }
  // Auto: a larger dial takes room from the time and the date, a smaller one gives it back. (The time may go beside
  // a large dial, taller but narrower there; what it takes of the screen only ever shrinks as the dial grows.)
  const area = box => wideness(box) * tallness(box);
  const plain = layout(780, 360, measures, ones, true);
  const larger = layout(780, 360, measures, {...ones, dial: 1.4}, true);
  const smaller = layout(780, 360, measures, {...ones, dial: 0.6}, true);
  near(larger.dial, 182 * 1.4, 'larger dial');
  near(smaller.dial, 182 * 0.6, 'smaller dial');
  assert.ok(larger.date < plain.date && area(larger.rects.time) < area(plain.rects.time), 'a larger dial makes room');
  // A smaller dial gives room back to the time. The date keeps its size then: larger, it would push the next station
  // and the log down onto the time, and the time would come out smaller for a smaller dial.
  near(smaller.date, plain.date, 'the date with a smaller dial');
  assert.ok(tallness(smaller.rects.time) > tallness(plain.rects.time), 'a smaller dial gives room back');
  for (const [long, short] of [[780, 360], [891, 411], [640, 360]]) {
    let before = Infinity;
    for (let dial = 0.4; dial <= 2.2; dial += 0.05) {
      const now = area(layout(long, short, measures, {...ones, dial}, true).rects.time);
      assert.ok(now <= before + 0.5, `${long}x${short}: the time never grows as the dial grows (${dial.toFixed(2)})`);
      before = now;
    }
  }
  // The time's own size: hours, minutes and seconds together, in the same shape, still standing at the bottom.
  const halfTime = layout(780, 360, measures, {...ones, time: 0.5}, true);
  near(halfTime.time.font, plain.time.font / 2, 'half time');
  near(halfTime.time.wide, plain.time.wide, 'half time, same shape');
  near(halfTime.rects.time[3], 348, 'half time at the bottom');
  near(layout(780, 360, measures, {...ones, date: 0.5}, true).date, plain.date / 2, 'half date');
  // Never past what fits: in Auto the time and the date go up to 100 %, the dial up to the screen's height.
  const most = layout(780, 360, measures, {time: 3, dial: 9, date: 3}, true);
  assert.deepEqual(most.sizes, {time: 1, dial: most.limits.dial[1], date: 1, next: 1, log: 1});
  near(most.dial, 360 - 28, 'largest dial');
  assert.deepEqual(layout(780, 360, measures, {time: 0, dial: 0, date: 0}, true).sizes, {time: 0.3, dial: 0.4, date: 0.3, next: 1, log: 1});
  // With the dial as tall as the screen, the time goes beside it instead of under it.
  assert.ok(most.rects.time[2] <= most.rects.dial[0] && tallness(most.rects.time) > 60, 'the time beside a tall dial');
  // Whatever the sizes, nothing covers anything else and everything stays on the screen.
  for (const [long, short] of [[780, 360], [891, 411], [640, 360], [1280, 800], [735, 360]])
    for (const dial of [0.4, 0.7, 1, 1.3, 1.6, 2, 9]) for (const time of [0.3, 0.7, 1]) for (const date of [0.3, 1]) for (const line of [0.5, 1, 1.5]) {
      const got = layout(long, short, measures, {time, dial, date, next: line, log: line}, true), r = got.rects;
      const what = `Auto ${long}x${short} ${dial}/${time}/${date}/${line}`;
      for (const [name, box] of Object.entries(r)) assert.ok(within(box, long, short), `${what}: ${name} on the screen ${box}`);
      const names = ['dial', 'time', 'date', 'buttons', 'next', 'log'];
      assert.deepEqual(Object.keys(r).sort(), names.slice().sort());
      for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
        const [a, b] = [names[i], names[j]];
        assert.ok(!covers(r[a], r[b]), `${what}: ${a} ${r[a].map(Math.round)} clear of ${b} ${r[b].map(Math.round)}`);
      }
    }
  // Custom: each keeps its own size; a larger dial leaves the time and the date as they were.
  const own = layout(780, 360, measures, {...ones, dial: 1.5}, false);
  near(own.dial, 273, 'Custom dial');
  near(own.date, plain.date, 'Custom date untouched by the dial');
  near(own.time.font, plain.time.font, 'Custom time untouched by the dial');
  // The time already fills the width: larger, it grows taller (up to 1.3 times), smaller it keeps its shape.
  const tallerTime = layout(780, 360, measures, {...ones, time: 1.2}, false);
  near(tallness(tallerTime.rects.time), 1.2 * tallness(plain.rects.time), 'Custom taller time');
  near(wideness(tallerTime.rects.time), wideness(plain.rects.time), 'Custom taller time, same width');
  const smallerTime = layout(780, 360, measures, {...ones, time: 0.5}, false);
  near(smallerTime.time.font, plain.time.font / 2, 'Custom smaller time');
  near(smallerTime.time.wide, plain.time.wide, 'Custom smaller time, same shape');
  near(layout(780, 360, measures, {...ones, date: 1.3}, false).date, plain.date * 1.3, 'Custom larger date');
  const ownMost = layout(780, 360, measures, {time: 9, dial: 9, date: 9}, false);
  assert.deepEqual(ownMost.sizes, {time: ownMost.limits.time[1], dial: ownMost.limits.dial[1], date: ownMost.limits.date[1], next: 1, log: 1});
  near(ownMost.limits.time[1], 1.3, 'Custom time limit');
  for (const [name, box] of Object.entries(ownMost.rects)) assert.ok(within(box, 780, 360), `Custom largest: ${name} on the screen ${box}`);

  // ---- The next station and the journey log, one line each under the date. By themselves they take the room
  // between the date and the dial's foot, so the time keeps its size: at most 9 % of the screen's height and three
  // fifths of the date's height each, at least 6.5 % of the screen's height (then they push the time down instead).
  // Worked by hand for 780 x 360: the date (46.609 px of font, 117 tall per 100) ends at 59 + 54.533 = 113.533. Two
  // lines with a gap of 8 above each would have (196 - 113.533 - 16) / 2 = 33.23 px each; 9 % of 360 is 32.4, so
  // each line is 32.4 px tall: 27 px of font at 120 per 100. Beside the dial they end 8 px before it (584 - 8).
  const lines = layout(780, 360, measures, ones, true);
  near(lines.next, 27, 'next station font');
  near(lines.log, 27, 'journey log font');
  assert.deepEqual(lines.rects.next.map(v => Math.round(v * 100) / 100), [16, 121.53, 576, 153.93]);
  assert.deepEqual(lines.rects.log.map(v => Math.round(v * 100) / 100), [16, 161.93, 576, 194.33]);
  // A tablet, 1280 x 800: the date (90.087 px, ending at 164.40) leaves 7.8 px a line beside the dial, too little;
  // each line is 6.5 % of 800 = 52 px tall. The first still starts beside the dial and ends before it; the second
  // starts below the dial's foot (196) and reaches across. The time, which fills the width anyway, keeps its size.
  const tablet = layout(1280, 800, measures, ones, true);
  near(tablet.next, 52 / 1.2, 'tablet line font');
  assert.deepEqual(tablet.rects.next.map(v => Math.round(v * 100) / 100), [16, 172.4, 1076, 224.4]);
  assert.deepEqual(tablet.rects.log.map(v => Math.round(v * 100) / 100), [16, 232.4, 1264, 284.4]);
  // Their own sizes: larger in Auto they push the time down (smaller) rather than cover it.
  const bigLines = layout(780, 360, measures, {...ones, next: 1.5, log: 1.5}, true);
  near(bigLines.next, 40.5, 'next station at 150 %');
  near(bigLines.log, 40.5, 'journey log at 150 %');
  near(bigLines.rects.log[3], 113.533 + 8 + 48.6 + 8 + 48.6, 'larger lines end lower');
  assert.ok(bigLines.time.font < lines.time.font && bigLines.rects.time[1] >= bigLines.rects.log[3] + 8 - 0.01, 'larger lines push the time down');
  near(layout(780, 360, measures, {...ones, log: 0.5}, true).log, 13.5, 'journey log at 50 %');
  // 50 % to 150 % in Auto, 50 % to 200 % in Custom.
  assert.deepEqual(layout(780, 360, measures, {...ones, next: 9, log: 0}, true).sizes, {...ones, next: 1.5, log: 0.5});
  assert.deepEqual(layout(780, 360, measures, {...ones, next: 9, log: 0}, false).sizes, {...ones, next: 2, log: 0.5});
  // Custom: each keeps its own size whatever the dial does; beside a larger dial the lines end before it.
  const ownLines = layout(780, 360, measures, {...ones, dial: 1.5, next: 1.2}, false);
  near(ownLines.next, 27 * 1.2, 'Custom next station');
  near(ownLines.log, 27, 'Custom log untouched by the dial');
  near(ownLines.rects.next[2], 780 - 14 - 273 - 8, 'Custom next ends before the larger dial');

  // ---- Places. With the gear's bar open, a part drawn with one finger goes where the finger takes it. Where it was
  // put is kept as the point it grows from (the dial's top right corner, the middle of the time's foot, the top left
  // of the date and of each line), as a share of the screen's width and height. A part never goes past the screen's
  // edges, and the others stay where they were.
  const placed = (places, auto = true) => layout(780, 360, measures, ones, auto, places);
  const r2 = box => box.map(v => Math.round(v * 100) / 100);
  // The dial's corner put 10 % across and half way down would stick out on the left and at the bottom: it is drawn
  // back onto the screen. The rest is where it was.
  const dialPut = placed({dial: [0.1, 0.5]});
  assert.deepEqual(r2(dialPut.rects.dial), [0, 178, 182, 360]);
  for (const part of ['time', 'date', 'next', 'log']) assert.deepEqual(r2(dialPut.rects[part]), r2(lines.rects[part]), part);
  // The date (536 px wide here) put with its corner in the middle would run off the right edge: it ends there.
  assert.deepEqual(r2(placed({date: [0.5, 0.5]}).rects.date), [244, 180, 780, 234.53]);
  // The time (756 x 144, the foot of its line 168 px under the line's top) with the middle of its foot 200 px down.
  const lifted = placed({time: [0.5, 200 / 360]});
  assert.deepEqual(r2(lifted.rects.time), [12, 56, 768, 200]);
  near(lifted.time.top, 200 - 168, 'the line of the time goes with it');
  near(lifted.time.left, 12, 'the time across');
  near(lifted.time.font, lines.time.font, 'the time keeps its size');
  // A line runs from where it is put to 16 px short of the right edge, no wider than in its own place (560 px) and
  // no narrower than 8 times its font (216 px).
  assert.deepEqual(r2(placed({next: [500 / 780, 300 / 360]}).rects.next), [500, 300, 764, 332.4]);
  assert.deepEqual(r2(placed({next: [760 / 780, 340 / 360]}).rects.next), [548, 327.6, 764, 360]);
  assert.deepEqual(r2(placed({log: [0.05, 0.9]}).rects.log), [39, 324, 599, 356.4]);
  // Custom places the same way.
  assert.deepEqual(r2(placed({date: [0.5, 0.5]}, false).rects.date), [244, 180, 780, 234.53]);
  // Anything else kept there is let be: the part stays in its own place.
  const junk = placed({dial: [NaN, 1], date: 'x', time: [0.5]});
  for (const part of ['dial', 'date', 'time']) assert.deepEqual(r2(junk.rects[part]), r2(lines.rects[part]), part);

  // The gear and its bar, as the user works them.
  const sized = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  const knob = sized.elements;
  assert.equal(knob['clock-sizes'].hidden, true);
  knob['clock-edit'].onclick();                       // not in full screen: nothing opens
  assert.equal(knob['clock-sizes'].hidden, true);
  knob['clock-full'].onclick();
  knob['clock-time'].onclick?.();                     // the clock itself changes nothing until the gear is pressed
  assert.equal(knob['clock-sizes'].hidden, true);
  knob['clock-edit'].onclick();
  assert.equal(knob['clock-sizes'].hidden, false);
  assert.equal(knob['size-time'].className, 'on');    // the time first, in Auto
  assert.equal(knob['size-auto'].className, 'on');
  assert.equal(knob['size-value'].textContent, '100%');
  knob['size-down'].onclick();
  assert.equal(knob['size-value'].textContent, '95%');
  knob['size-dial'].onclick();
  assert.equal(knob['size-dial'].className, 'on');
  assert.equal(knob['size-time'].className, '');
  assert.equal(knob['clock-sizes'].className, 'low');  // the bar keeps out of the way of what is being sized
  knob['size-up'].onclick();
  knob['size-up'].onclick();
  assert.equal(knob['size-value'].textContent, '110%');
  knob['clock-date'].onclick();                       // a tap on the date picks the date
  assert.equal(knob['size-date'].className, 'on');
  knob['size-custom'].onclick();                      // Custom has sizes of its own
  assert.equal(knob['size-custom'].className, 'on');
  assert.equal(knob['size-auto'].className, '');
  assert.equal(knob['size-value'].textContent, '100%');
  knob['size-up'].onclick();
  assert.equal(knob['size-value'].textContent, '105%');
  // The next station and the journey log are sized the same way, each with a button of its own; the bar keeps out
  // of their way at the bottom.
  knob['size-log'].onclick();
  assert.equal(knob['size-log'].className, 'on');
  assert.equal(knob['size-date'].className, '');
  assert.equal(knob['clock-sizes'].className, 'low');
  assert.equal(knob['size-value'].textContent, '100%');
  knob['size-up'].onclick();
  knob['size-next'].onclick();
  assert.equal(knob['size-next'].className, 'on');
  knob['size-down'].onclick();
  assert.equal(knob['size-value'].textContent, '95%');
  assert.deepEqual(JSON.parse(sized.store.get('safar-clock-sizes')),
    {mode: 'custom', auto: {time: 0.95, dial: 1.1, date: 1, next: 1, log: 1}, custom: {time: 1, dial: 1, date: 1.05, next: 0.95, log: 1.05}});
  knob['size-done'].onclick();
  assert.equal(knob['clock-sizes'].hidden, true);
  // Kept for the next start; "Reset" puts the sizes of the way in use back.
  const resized = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), sized.store);
  const again = resized.elements;
  again['clock-full'].onclick();
  again['clock-edit'].onclick();
  assert.equal(again['size-custom'].className, 'on');
  again['size-date'].onclick();
  assert.equal(again['size-value'].textContent, '105%');
  again['size-reset'].onclick();
  assert.equal(again['size-value'].textContent, '100%');
  assert.deepEqual(JSON.parse(resized.store.get('safar-clock-sizes')),
    {mode: 'custom', auto: {time: 0.95, dial: 1.1, date: 1, next: 1, log: 1}, custom: ones});
  // EXIT closes the bar with the full-screen clock, and the dial goes back to its everyday size.
  again['clock-full'].onclick();
  assert.equal(again['clock-sizes'].hidden, true);
  assert.equal(again.body.className, '');
  assert.equal(again.speedo.style.width, '');

  // ---- Sizing like a picture. With the bar open, the part being sized sits in a dashed box with a handle at each
  // corner (top left, top right, bottom right, bottom left, in the clock's own measure). A corner drawn away from
  // where the part stands makes it larger, drawn towards it smaller, by how much farther or nearer the finger is; two
  // fingers spread or pinched anywhere on the clock do the same by how much farther apart they are.
  const fallback = {width: 305, digit: 71.1, foot: 84.5, dateWide: 1150, dateTall: 117, dateTop: 59, buttonsWide: 92, lineTall: 120};
  const drawn = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, {innerWidth: 360, innerHeight: 735});
  const hand = drawn.elements;
  const keptSizes = () => JSON.parse(drawn.store.get('safar-clock-sizes'));
  const reach = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  // The clock is turned: its left-to-right runs down the page, its top-to-bottom from the page's right edge.
  const onPage = ([u, v]) => ({clientX: 360 - v, clientY: u});
  hand['clock-full'].onclick();
  assert.equal(hand.body.className, 'clockmode turned');
  assert.equal(hand['size-box'].hidden, true);        // no box or handles until the gear is pressed
  assert.equal(hand['size-handle-0'].hidden, true);
  hand['clock-edit'].onclick();
  hand['size-dial'].onclick();
  assert.equal(hand['size-box'].hidden, false);
  for (let i = 0; i < 4; i++) assert.equal(hand[`size-handle-${i}`].hidden, false);
  const dialBox = drawn.context.clockLayout(735, 360, fallback, ones, true).rects.dial;
  near(parseFloat(hand['size-box'].style.left), dialBox[0] - 6, 'box round the dial, left');
  near(parseFloat(hand['size-box'].style.width), dialBox[2] - dialBox[0] + 12, 'box round the dial, width');
  const lowLeft = [dialBox[0] - 6, dialBox[3] + 6], dialCorner = [dialBox[2], dialBox[1]];
  near(parseFloat(hand['size-handle-3'].style.left), lowLeft[0], 'bottom left handle, across');
  near(parseFloat(hand['size-handle-3'].style.top), lowLeft[1], 'bottom left handle, down');
  // The dial stands in its top right corner: its bottom left corner drawn out makes it larger.
  const out = [lowLeft[0] - 40, lowLeft[1] + 40];
  hand['size-handle-3'].onpointerdown({pointerId: 7, ...onPage(lowLeft)});
  hand['size-handle-3'].onpointermove({pointerId: 7, ...onPage(out)});
  hand['size-handle-3'].onpointerup({pointerId: 7});
  const drawnOut = Math.round(reach(out, dialCorner) / reach(lowLeft, dialCorner) * 100) / 100;
  assert.ok(drawnOut > 1.2);
  near(keptSizes().auto.dial, drawnOut, 'a corner drawn out');
  // The handles moved with the larger dial; another finger on another handle, drawn in, makes it smaller again.
  const grown = drawn.context.clockLayout(735, 360, fallback, {...ones, dial: drawnOut}, true).rects.dial;
  near(parseFloat(hand['size-handle-0'].style.left), grown[0] - 6, 'top left handle follows the dial');
  const topLeft = [grown[0] - 6, grown[1] - 6], inward = [topLeft[0] + 60, topLeft[1]];
  hand['size-handle-0'].onpointerdown({pointerId: 8, ...onPage(topLeft)});
  hand['size-handle-0'].onpointermove({pointerId: 9, ...onPage([0, 0])});   // another finger's move is not this drag
  near(keptSizes().auto.dial, drawnOut, 'another finger does not drag');
  hand['size-handle-0'].onpointermove({pointerId: 8, ...onPage(inward)});
  hand['size-handle-0'].onpointerup({pointerId: 8});
  const drawnIn = Math.round(drawnOut * reach(inward, [grown[2], grown[1]]) / reach(topLeft, [grown[2], grown[1]]) * 100) / 100;
  assert.ok(drawnIn < drawnOut);
  near(keptSizes().auto.dial, drawnIn, 'a corner drawn in');
  // The time stands on the middle of its foot; the date in its top left corner.
  hand['size-time'].onclick();
  const timeBox = drawn.context.clockLayout(735, 360, fallback, {...ones, dial: drawnIn}, true).rects.time;
  near(parseFloat(hand['size-box'].style.top), timeBox[1] - 6, 'box round the time');
  hand['size-date'].onclick();
  const dateBox = drawn.context.clockLayout(735, 360, fallback, {...ones, dial: drawnIn}, true).rects.date;
  near(parseFloat(hand['size-box'].style.left), dateBox[0] - 6, 'box round the date');
  // Two fingers on the dial's size: pinched to half their distance apart, it halves; spread to twice, it doubles.
  // One finger alone changes nothing.
  hand['size-dial'].onclick();
  const body = hand.body;
  // (The first finger is drawn less than a move: drawn farther, one finger on a part moves it, as below.)
  body.onpointerdown({pointerId: 1, clientX: 100, clientY: 300, target: body});
  body.onpointermove({pointerId: 1, clientX: 97, clientY: 300, target: body});
  near(keptSizes().auto.dial, drawnIn, 'one finger does not pinch');
  body.onpointerdown({pointerId: 2, clientX: 197, clientY: 300, target: body});
  body.onpointermove({pointerId: 2, clientX: 147, clientY: 300, target: body});   // 100 apart -> 50 apart
  body.onpointerup({pointerId: 2, target: body});
  body.onpointerup({pointerId: 1, target: body});
  assert.ok(!drawn.store.get('safar-clock-places'), 'nothing was moved');
  near(keptSizes().auto.dial, Math.round(drawnIn / 2 * 100) / 100, 'pinched to half');
  const halved = keptSizes().auto.dial;
  body.onpointerdown({pointerId: 3, clientX: 100, clientY: 300, target: body});
  body.onpointerdown({pointerId: 4, clientX: 150, clientY: 300, target: body});
  body.onpointermove({pointerId: 4, clientX: 200, clientY: 300, target: body});  // 50 apart -> 100 apart
  body.onpointerup({pointerId: 3, target: body});
  body.onpointerup({pointerId: 4, target: body});
  near(keptSizes().auto.dial, Math.round(halved * 2 * 100) / 100, 'spread to twice');
  // Fingers on the bar or a handle are not a pinch.
  const onBar = {closest: selector => selector.includes('#clock-sizes') ? {} : null};
  body.onpointerdown({pointerId: 5, clientX: 100, clientY: 300, target: onBar});
  body.onpointerdown({pointerId: 6, clientX: 150, clientY: 300, target: body});
  body.onpointermove({pointerId: 6, clientX: 300, clientY: 300, target: body});
  body.onpointerup({pointerId: 5, target: onBar});
  body.onpointerup({pointerId: 6, target: body});
  near(keptSizes().auto.dial, Math.round(halved * 2 * 100) / 100, 'a finger on the bar is not a pinch');
  // The other finger, alone, moved the part it came down on: the time, 150 px up the clock.
  assert.ok(JSON.parse(drawn.store.get('safar-clock-places')).auto.time, 'the lone finger moved the time');
  // With the bar closed, no box, no handles, and two fingers change nothing.
  hand['size-done'].onclick();
  assert.equal(hand['size-box'].hidden, true);
  assert.equal(hand['size-handle-2'].hidden, true);
  const closedSize = keptSizes().auto.dial;
  body.onpointerdown({pointerId: 10, clientX: 100, clientY: 300, target: body});
  body.onpointerdown({pointerId: 11, clientX: 150, clientY: 300, target: body});
  body.onpointermove({pointerId: 11, clientX: 300, clientY: 300, target: body});
  body.onpointerup({pointerId: 10, target: body});
  body.onpointerup({pointerId: 11, target: body});
  near(keptSizes().auto.dial, closedSize, 'no pinch with the bar closed');

  // ---- The journey log in the full-screen clock: one line, which a tap opens to the stop in progress and the last
  // five entries, newest first, each as the main screen's log has it (halts amber, stations passed green); a second
  // tap closes it. The gear and EXIT close it too, and while the gear's bar is open a tap on it picks it for sizing.
  const entries = [1, 2, 3, 4, 5, 6, 7].map(i => i % 3
    ? {name: `Station ${i}`, id: `ST${i}`, type: 'pass', t: i * 600000, near: 20 + i}
    : {name: `Station ${i}`, id: `ST${i}`, type: 'halt', arr: i * 600000, dep: i * 600000 + 120000, near: 30});
  // Sizes kept by the version before these lines: the lines come at their own size.
  const oldSizes = JSON.stringify({mode: 'auto', auto: {time: 0.9, dial: 1.2, date: 1}, custom: {time: 1, dial: 1, date: 1}});
  const shelf = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['trainlog', JSON.stringify(entries)], ['safar-clock-sizes', oldSizes]]);
  const sh = shelf.elements, logBox = sh['clock-log'], headOf = () => lineText(logBox.children[0]);
  assert.equal(headOf(), `▸ Last: Station 7 (ST7) · ${clockTime(4200000)}`);
  assert.equal(logBox.children.length, 1);
  logBox.onclick();                                    // not in the full-screen clock: nothing opens
  assert.equal(logBox.children.length, 1);
  sh['clock-full'].onclick();
  logBox.onclick();
  assert.equal(logBox.className, 'open');
  assert.equal(headOf(), '▾ Journey log');
  assert.deepEqual(logBox.children.slice(1).map(item => [item.className, item.children[0].textContent]),
    [['item pass', 'Station 7 (ST7)'], ['item stop', 'Station 6 (ST6)'], ['item pass', 'Station 5 (ST5)'],
      ['item pass', 'Station 4 (ST4)'], ['item stop', 'Station 3 (ST3)']]);
  assert.equal(logBox.children[1].children[1].textContent, ` Passed: ${clockTime(4200000)} · within 27 m`);
  assert.equal(logBox.children[2].children[1].textContent, ` Stopped: ${clockTime(3600000)} to ${clockTime(3720000)} (2 min) · within 30 m`);
  logBox.onclick();
  assert.equal(logBox.className, '');
  assert.equal(logBox.children.length, 1);
  assert.match(headOf(), /^▸ Last: Station 7 \(ST7\)/);
  // Open, a new entry comes in at the top and the oldest of the five goes.
  logBox.onclick();
  shelf.elements.start.onclick();
  shelf.watches[0].success(fix(27.99, 5000000));
  await flush();
  shelf.watches[0].success(fix(28, 5010000));
  shelf.watches[0].success(fix(28.01, 5020000));
  assert.deepEqual(logBox.children.slice(1).map(item => item.children[0].textContent),
    ['Test Station (TST)', 'Station 7 (ST7)', 'Station 6 (ST6)', 'Station 5 (ST5)', 'Station 4 (ST4)']);
  // The stop in progress stands above the entries.
  shelf.watches[0].success(fix(28.02, 5030000, 0));
  shelf.watches[0].success(fix(28.02, 5050000, 0));
  assert.equal(logBox.children.length, 7);
  assert.equal(logBox.children[1].className, 'item stop');
  assert.match(logBox.children[1].children[0].textContent, /^Stopped now: On the way \(\d\.\d\d km from Test Station\)$/);
  assert.equal(logBox.children[1].children[1].textContent, ` since ${clockTime(5030000)} (0.3 min)`);
  // The gear closes it, so the line can be sized: a tap on it then picks it rather than opening it, and a tap on the
  // next station picks that. The old sizes came in whole, the new parts at 100 %.
  sh['clock-edit'].onclick();
  assert.equal(logBox.children.length, 1);
  logBox.onclick();
  assert.equal(sh['size-log'].className, 'on');
  assert.equal(logBox.children.length, 1);
  assert.equal(sh['size-value'].textContent, '100%');
  sh['clock-next'].onclick();
  assert.equal(sh['size-next'].className, 'on');
  sh['size-up'].onclick();
  assert.deepEqual(JSON.parse(shelf.store.get('safar-clock-sizes')).auto, {time: 0.9, dial: 1.2, date: 1, next: 1.05, log: 1});
  sh['size-done'].onclick();
  // EXIT closes it too.
  logBox.onclick();
  assert.equal(logBox.className, 'open');
  sh['clock-full'].onclick();
  assert.equal(logBox.className, '');
  assert.equal(logBox.children.length, 1);
  // The clock is laid out with EXIT already in place. The full-screen sign it replaces is taller: laid out under that
  // sign, the date stood 12 px lower than where it comes out, and the two lines, placed after it, 12 px too low. (The
  // date stands 10 px under EXIT and the gear: 14 px from the top, then the buttons, 35 px tall with EXIT.)
  const exitFirst = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, {innerWidth: 735, innerHeight: 360});
  const exitButtons = exitFirst.context.document.getElementById('clock-buttons');
  Object.defineProperty(exitButtons, 'offsetTop', {get: () => 14});
  Object.defineProperty(exitButtons, 'offsetHeight',
    {get: () => /^<svg/.test(exitFirst.elements['clock-full'].innerHTML) ? 47 : 35});
  exitFirst.elements['clock-full'].onclick();
  const exitLaid = exitFirst.context.clockLayout(735, 360, fallback, ones, true);
  near(parseFloat(exitFirst.elements['clock-date'].style.top), 59, 'the date under EXIT and the gear');
  near(parseFloat(exitFirst.elements['clock-next'].style.top), exitLaid.rects.next[1], 'the next station under the date as it stands');
  near(parseFloat(exitFirst.elements['clock-log'].style.top), exitLaid.rects.log[1], 'the log under the next station');
  near(parseFloat(exitFirst.elements['clock-next'].style.fontSize), exitLaid.next, 'the lines sized for where they stand');
  // ---- Moving by hand, as the user works it: with the gear's bar open, one finger on a part drawn away moves it there
  // (and picks it for sizing). EXIT and the gear stay where they are.
  const mover = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, {innerWidth: 780, innerHeight: 360});
  const mv = mover.elements, keptPlaces = () => JSON.parse(mover.store.get('safar-clock-places') || 'null');
  const finger = (type, id, x, y, target = mv.body) => mv.body['onpointer' + type]({pointerId: id, clientX: x, clientY: y, target});
  const draw = (id, from, to, target) => {
    finger('down', id, ...from, target);
    finger('move', id, (from[0] + to[0]) / 2, (from[1] + to[1]) / 2, target);
    finger('move', id, ...to, target);
    finger('up', id, ...to, target);
  };
  const home = mover.context.clockLayout(780, 360, fallback, ones, true).rects;
  const inDate = [home.date[0] + 20, home.date[1] + 20];
  // As in a browser: EXIT and the gear 35 px tall, 14 px from the top, and the date, which stands on its own, as far
  // down as it was put.
  const moverEl = id => mover.context.document.getElementById(id);
  Object.defineProperty(moverEl('clock-buttons'), 'offsetTop', {get: () => 14});
  Object.defineProperty(moverEl('clock-buttons'), 'offsetHeight', {get: () => 35});
  Object.defineProperty(moverEl('clock-date'), 'offsetTop', {get: () => parseFloat(moverEl('clock-date').style.top) || 0});
  mv['clock-full'].onclick();
  const nextTop = mv['clock-next'].style.top;
  near(parseFloat(mv['clock-date'].style.left), 16, 'the date in its own place');
  near(parseFloat(mv['clock-date'].style.top), 59, 'the date in its own place, down');
  near(parseFloat(mv.speedo.style.left), 780 - 14 - 182, 'the dial in its own corner');
  near(parseFloat(mv.speedo.style.top), 14, 'the dial in its own corner, down');
  draw(1, inDate, [inDate[0] + 100, inDate[1] + 50]);             // without the gear's bar nothing moves
  assert.equal(keptPlaces(), null);
  mv['clock-edit'].onclick();
  draw(2, inDate, [inDate[0] + 3, inDate[1] + 2]);                // hardly moved: a tap, nothing moves
  assert.equal(keptPlaces(), null);
  const onButtons = {closest: selector => selector.includes('#clock-buttons') ? {} : null};
  draw(3, inDate, [inDate[0] + 100, inDate[1] + 50], onButtons);  // a finger that came down on EXIT or the gear
  assert.equal(keptPlaces(), null);
  // The date drawn 100 across and 50 down goes there, picked for sizing, and is kept.
  draw(4, inDate, [inDate[0] + 100, inDate[1] + 50]);
  assert.equal(mv['size-date'].className, 'on');
  near(parseFloat(mv['clock-date'].style.left), 116, 'the date moved across');
  near(parseFloat(mv['clock-date'].style.top), 109, 'the date moved down');
  near(keptPlaces().auto.date[0] * 780, 116, 'kept across');
  near(keptPlaces().auto.date[1] * 360, 109, 'kept down');
  assert.equal(mv['clock-next'].style.top, nextTop, 'the lines stay in their own places');
  // The dial, outside the clock's own box, moves the same way: its top right corner from (766, 14) to (666, 64).
  draw(5, [700, 100], [600, 150]);
  assert.equal(mv['size-dial'].className, 'on');
  near(parseFloat(mv.speedo.style.left), 666 - 182, 'the dial moved across');
  near(parseFloat(mv.speedo.style.top), 64, 'the dial moved down');
  // The time drawn to the top: the middle of its foot from (390, 348) to (390, 148). The bar keeps to the half of the
  // screen away from the part being sized, now the bottom.
  draw(6, [390, 300], [390, 100]);
  assert.equal(mv['size-time'].className, 'on');
  near(keptPlaces().auto.time[0] * 780, 390, 'the time kept across');
  near(keptPlaces().auto.time[1] * 360, 148, 'the time kept down');
  assert.equal(mv['clock-sizes'].className, 'low');
  // A part drawn past the screen's edge stops at it, and is kept where it stopped (the dial now at 484..666 across).
  draw(7, [600, 200], [800, 200]);
  near(keptPlaces().auto.dial[0] * 780, 780, 'the dial stopped at the right edge');
  // Two fingers size the part rather than move it.
  const timePlace = keptPlaces().auto.time;
  finger('down', 8, 300, 100); finger('down', 9, 400, 100);
  finger('move', 8, 250, 100); finger('move', 9, 450, 100);     // both fingers spread, as in a real pinch
  finger('up', 9, 450, 100); finger('up', 8, 250, 100);
  assert.deepEqual(keptPlaces().auto.time, timePlace);
  // "Reset" puts the way in use back: its sizes and its places.
  mv['size-reset'].onclick();
  assert.deepEqual(keptPlaces().auto, {});
  near(parseFloat(mv['clock-date'].style.left), 16, 'the date back in its place');
  near(parseFloat(mv.speedo.style.left), 780 - 14 - 182, 'the dial back in its corner');
  // Custom has places of its own.
  draw(10, inDate, [inDate[0] + 50, inDate[1]]);                  // Auto: the date 50 across
  mv['size-custom'].onclick();
  near(parseFloat(mv['clock-date'].style.left), 16, 'Custom: the date in its own place');
  draw(11, inDate, [inDate[0], inDate[1] + 60]);                  // Custom: the date 60 down
  assert.deepEqual(Object.keys(keptPlaces().custom), ['date']);
  near(keptPlaces().custom.date[1] * 360, 119, 'Custom kept down');
  near(keptPlaces().auto.date[0] * 780, 66, 'Auto kept across');
  // Kept for the next start.
  const moved = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), mover.store, null, {innerWidth: 780, innerHeight: 360});
  moved.elements['clock-full'].onclick();
  near(parseFloat(moved.elements['clock-date'].style.top), 119, 'kept for the next start');
  // Turned, as when the phone is held upright, the dial is placed on the page as the clock is turned: the clock's
  // left-to-right runs down the page, its top-to-bottom from the page's right edge leftwards. Its corner put at
  // (400, 200) of the clock's 735 x 360 would take it past the clock's bottom edge, so it stands 178..360 down the
  // clock and 218..400 along it: on the page, 0..182 across and 218..400 down.
  const turnedPlaces = JSON.stringify({auto: {dial: [400 / 735, 200 / 360]}, custom: {}});
  const upright = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-clock-places', turnedPlaces]], null, {innerWidth: 360, innerHeight: 735});
  upright.elements['clock-full'].onclick();
  near(parseFloat(upright.elements.speedo.style.left), 0, 'turned: the dial across the page');
  near(parseFloat(upright.elements.speedo.style.top), 218, 'turned: the dial down the page');
  // Leaving the clock gives the dial back to the page, at its everyday place.
  upright.elements['clock-full'].onclick();
  assert.deepEqual([upright.elements.speedo.style.left, upright.elements.speedo.style.top], ['', '']);
  // In its own place and turned, the dial is where it always was: the page's bottom right corner.
  const uprightHome = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, {innerWidth: 360, innerHeight: 735});
  uprightHome.elements['clock-full'].onclick();
  near(parseFloat(uprightHome.elements.speedo.style.left), 360 - 14 - 182, 'turned: the dial in its own corner, across');
  near(parseFloat(uprightHome.elements.speedo.style.top), 735 - 14 - 182, 'turned: the dial in its own corner, down');

  // No entries yet: the line says so, and open it says so too.
  const empty = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  assert.equal(lineText(empty.elements['clock-log'].children[0]), '▸ No station logged yet.');
  empty.elements['clock-full'].onclick();
  empty.elements['clock-log'].onclick();
  assert.deepEqual(empty.elements['clock-log'].children.slice(1).map(item => [item.className, lineText(item)]), [['item', 'No station logged yet.']]);

  // ---- The phone's battery, beside the date (and beside EXIT in the full-screen clock, where the phone's own top
  // bar is hidden): filled as far as it is charged, amber at 30 % and red at 15 %, with a bolt while it charges. It is
  // read again at every tick of the clock, and at once when the browser says it changed.
  const batteryNow = app => {
    const shown = app.elements['clock-battery'];
    return [shown.hidden, shown.className, app.elements['battery-fill'].style.width, app.elements['battery-level'].textContent];
  };
  const heard = {}, cell = {level: 0.85, charging: false, addEventListener(name, fn) { heard[name] = fn; }};
  const powered = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, null, {getBattery: async () => cell});
  await flush();
  assert.deepEqual(batteryNow(powered), [false, 'full', '85%', '85%']);
  cell.level = 0.3;
  powered.elements.clockTick();
  assert.deepEqual(batteryNow(powered), [false, 'half', '30%', '30%']);
  cell.level = 0.15;
  cell.charging = true;
  heard.chargingchange();
  assert.deepEqual(batteryNow(powered), [false, 'low charging', '15%', '15%']);
  cell.level = 0.159;                                              // shown as 16 %: amber
  heard.levelchange();
  assert.deepEqual(batteryNow(powered), [false, 'half charging', '16%', '16%']);
  cell.level = 0.02;
  cell.charging = false;
  powered.elements.clockTick();
  assert.deepEqual(batteryNow(powered), [false, 'low', '2%', '2%']);
  cell.level = 1;
  powered.elements.clockTick();
  assert.deepEqual(batteryNow(powered), [false, 'full', '100%', '100%']);
  // The full-screen clock shows the same battery.
  powered.elements['clock-full'].onclick();
  powered.elements.clockTick();
  assert.deepEqual(batteryNow(powered), [false, 'full', '100%', '100%']);
  // A level the browser cannot tell is not shown, until it can again.
  for (const level of [NaN, undefined, -0.1, 1.2]) {
    cell.level = level;
    powered.elements.clockTick();
    assert.equal(powered.elements['clock-battery'].hidden, true, String(level));
  }
  cell.level = 0.5;
  powered.elements.clockTick();
  assert.deepEqual(batteryNow(powered), [false, 'full', '50%', '50%']);
  // Where the browser cannot tell at all (no getBattery, as in these checks until now), turns the question down, or
  // fails at it, nothing is shown, and the clock goes on.
  assert.equal(empty.elements['clock-battery'].hidden, true);
  for (const getBattery of [() => Promise.reject(new Error('not allowed')), () => { throw new Error('no battery'); }, async () => null]) {
    const none = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, null, null, {getBattery});
    await flush();
    none.elements.clockTick();
    assert.equal(none.elements['clock-battery'].hidden, true);
    assert.match(none.elements['clock-hm'].textContent, /^\d\d:\d\d$/);
  }
};
