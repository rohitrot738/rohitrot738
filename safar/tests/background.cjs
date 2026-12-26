// A journey with the app left, and the speed without delay: the app records the journey by itself (TrackingService),
// whatever becomes of the page. Here the page's side of it: it hears of every fix the app keeps, takes a journey up
// again with what was kept, ends the recording when it has no journey, and shows the speed of a weak GPS too.
const {assert, setup, fix, flush, stationFetcher, entriesOf} = require('./helpers.cjs');

// The app's native side as the page sees it: the list of fixes, which begin() empties for a new journey, the word
// it sends the page for each new one ("fix"), and the location plugin.
function phone() {
  const native = {kept: [], begun: [], ended: 0, options: null, live: null, heard: {}, state: {}};
  native.capacitor = {isNativePlatform: () => true, Plugins: {
    SafarBuffer: {
      drain: async ({after}) => ({fixes: native.kept.filter(f => f.time > after)}),
      begin: async ({keep}) => { native.begun.push(keep); if (!keep) native.kept.length = 0; },
      end: async () => { native.ended++; },
      status: async () => native.state,
      addListener: (event, callback) => { native.heard[event] = callback; }
    },
    BackgroundGeolocation: {
      addWatcher: (options, callback) => { native.options = options; native.live = callback; return '1'; },
      removeWatcher: async () => {}
    }
  }};
  return native;
}
const at = (lat, time, speed, accuracy = 10) => ({time, latitude: lat, longitude: 77, accuracy, speed});

module.exports = async function backgroundChecks() {
  const stations = stationFetcher([['TST', 'Test Station', 28, 77]]);

  // ---- The app listens to the GPS receiver itself, beside the location plugin, which can be slow or quiet for
  // seconds (a train moving off after a long stand). A fix it keeps is on the screen at once, not at the next round
  // of the 5-second timer.
  const first = phone(), app = setup(stations, null, first.capacitor);
  app.elements.start.onclick();
  await flush();
  first.live(at(27.9, 100000, 0), null);
  await flush();
  assert.equal(app.elements.speed.textContent, '0');
  first.kept.push(at(27.9001, 101000, 10));
  first.heard.fix();
  await flush();
  assert.equal(app.elements.speed.textContent, '36');
  // The notification is the app's own (it stays when the screen is closed): the plugin shows none beside it.
  assert.equal(first.options.backgroundMessage, undefined);

  // ---- Left before the first fix came, and opened again: what the app kept meanwhile is the journey's, not dropped
  // as it is for a new one.
  const early = phone();
  const left = setup(stations, null, early.capacitor);
  left.elements.start.onclick();
  await flush();
  early.ended = 0;
  for (let i = 0; i <= 200; i++) early.kept.push(at(27.98 + i * 0.0002, 200000 + i * 1000, 22));
  const back = setup(stations, left.store, early.capacitor);
  await flush();
  await flush();
  assert.deepEqual(early.begun, [false, true]);
  assert.deepEqual(entriesOf(back), [['pass', 'Test Station', 300000, null]]);
  assert.equal(early.ended, 0);

  // ---- The page opens with no journey: a recording that still ran in the app would never be stopped, so it is.
  const idle = phone();
  setup(stations, null, idle.capacitor);
  await flush();
  assert.equal(idle.ended, 1);
  // In a browser there is none to end.
  setup(stations, null);

  // ---- Power saving is named among what can stand in the way.
  first.state = {backgroundLocation: true, batteryUnrestricted: true, notifications: true, locationOn: true, powerSaving: true, version: 1};
  await app.elements.intervals.find(timer => timer.ms === 5000).fn();
  await flush();
  assert.match(app.elements['background-status'].children[0].textContent, /: Turn off Battery saver · app version 1$/);

  // ---- A weak GPS: fixes 180 m out are left out of the log for a while after a finer one (30 s, and 2 minutes while
  // the train stands), and the screen stood still with them, on the speed of the last finer fix. Now the speed they
  // carry, the GPS receiver's own reading, is shown once the finer one is 5 seconds old.
  const weak = setup(stations);
  weak.elements.start.onclick();
  const watch = weak.watches[0];
  watch.success(fix(27.9, 100000, 15));
  await flush();
  assert.equal(weak.elements.speed.textContent, '54');
  watch.success(fix(27.9, 103000, 10, 180));
  assert.equal(weak.elements.speed.textContent, '54');           // a finer one 3 s ago
  watch.success(fix(27.9, 106000, 10, 180));
  assert.equal(weak.elements.speed.textContent, '36');
  assert.match(weak.elements.status.textContent, /^Weak GPS \(±180 m\); the last exact location is from \d\d:\d\d:\d\d\.$/);
  // A mobile tower's fix has no speed: with the train running, the speed is not known.
  watch.success(fix(27.9, 108000, null, 300));
  assert.equal(weak.elements.speed.textContent, '—');
  watch.success(fix(27.901, 110000, 12));
  assert.equal(weak.elements.speed.textContent, '43');
  assert.match(weak.elements.status.textContent, /^Location found \(±10 m\)/);
  // Standing: a tower's fix leaves the 0 there; the receiver's own speed shows the train moving off.
  for (let t = 112000; t <= 140000; t += 2000) watch.success(fix(27.901, t, 0));
  watch.success(fix(27.901, 150000, null, 300));
  assert.equal(weak.elements.speed.textContent, '0');
  watch.success(fix(27.901, 152000, 5, 150));
  assert.equal(weak.elements.speed.textContent, '18');
  assert.deepEqual(entriesOf(weak), []);
  // One further out than 500 m is not believed at all.
  watch.success(fix(27.901, 160000, 9, 900));
  assert.equal(weak.elements.speed.textContent, '18');
};
