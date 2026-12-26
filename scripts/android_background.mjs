#!/usr/bin/env node
// Runs the debug build of the app on an Android emulator and checks that a journey goes on being recorded however the
// app is left: with Home, with Back, swiped away from the recent apps, with power saving on, and when Android ends the
// app's process. Each time the train passes a station while the app is away; back in the app, that station must be in
// the journey log with the time it was passed. And with the app open, how long the speed on the screen takes to follow
// the train's, beside the browser's own location (what the app's first versions went by) and the location plugin's.
//
// Usage: node scripts/android_background.mjs path/to/app-debug.apk   (an emulator must be running and seen by adb)
import fs from 'node:fs';
import {
  PACKAGE, sleep, log, adb, shell, quiet, pressBack, check, openPage, shot, deviceTime, launch, lifeEvents, inFront,
  setFix, install, runChecks
} from './android_driver.mjs';

const apk = process.argv[2];
if (!apk || !fs.existsSync(apk)) { console.error('Give the path of the debug APK'); process.exit(2); }

const FIXES = 14, STEP = 200; // the train's fixes at each station, and the metres between two
const pid = () => quiet(() => shell(`pidof ${PACKAGE}`)).split(/\s+/)[0];
const recording = () => /isForeground=true/.test(quiet(() => shell(`dumpsys activity services ${PACKAGE}`)));

// The train goes by a station from west to east, over it at the middle fix.
async function passStation({lat, lon}) {
  const metre = 1 / (111195 * Math.cos(lat * Math.PI / 180));
  for (let i = 0; i < FIXES; i++) { setFix(lat, lon + (i - FIXES / 2) * STEP * metre, 60); await sleep(1500); }
}

const WAYS = [
  ['with Home', async () => shell('input keyevent KEYCODE_HOME')],
  // The app here is started by its name, as the installer's "Open" does it after an update, not from the launcher:
  // Android then closes it on Back rather than putting it behind.
  ['with Back', pressBack],
  ['with Home, power saving on and the screen off', async () => {
    shell('input keyevent KEYCODE_HOME');
    // A phone on its charger does not save power.
    quiet(() => shell('dumpsys battery unplug'));
    quiet(() => shell('dumpsys battery set level 40'));
    await sleep(2000);
    log('power saving asked for:', quiet(() => shell('cmd power set-mode 1')) || 'ok');
    await sleep(2000);
    const saving = quiet(() => shell('settings get global low_power'));
    check(saving === '1', 'power saving is on', saving);
    shell('input keyevent KEYCODE_SLEEP');
  }, () => {
    shell('input keyevent KEYCODE_WAKEUP');
    quiet(() => shell('wm dismiss-keyguard'));
    quiet(() => shell('cmd power set-mode 0'));
    quiet(() => shell('dumpsys battery reset'));
  }],
  ['by swiping it away from the recent apps', async () => {
    shell('input keyevent KEYCODE_HOME');
    await sleep(1500);
    const stacks = quiet(() => shell('am stack list'));
    const task = (stacks.match(new RegExp(`taskId=(\\d+): ${PACKAGE.replace(/\./g, '\\.')}/`)) || [])[1];
    log('its task:', task || 'not found in\n' + stacks, quiet(() => shell(`am stack remove ${task}`)));
  }],
  ['and Android ended its process', async () => {
    shell('input keyevent KEYCODE_HOME');
    await sleep(1500);
    log('ending process', pid(), quiet(() => shell(`run-as ${PACKAGE} kill -9 ${pid()}`)));
  }]
];

// How long the train's new speed takes to be on the screen, and to come by each way there is: "browser" is what the
// app's first versions went by, "plugin" the location plugin's word to the page, "app" the app's own.
async function speedDelay(page, {lat, lon}) {
  await page.run(`
    window.seen = [];
    const note = (how, speed) => { if (speed != null) seen.push([how, Date.now(), Math.round(speed)]); };
    window.browserWatch = navigator.geolocation.watchPosition(p => note('browser', p.coords.speed * 3.6), () => {}, {enableHighAccuracy: true, maximumAge: 5000, timeout: 60000});
    window.pluginWatch = await Capacitor.Plugins.BackgroundGeolocation.addWatcher({requestPermissions: false, stale: false, distanceFilter: 0},
      p => { if (p) note('plugin', p.speed * 3.6); });
    let read = lastFixTime;
    Capacitor.Plugins.SafarBuffer.addListener('fix', async () => {
      for (const f of (await fixBuffer.drain({after: read})).fixes) { read = Math.max(read, f.time); note('app', f.speed * 3.6); }
    });
    window.speedSeen = new MutationObserver(() => note('screen', Number(document.getElementById('speed').textContent)));
    speedSeen.observe(document.getElementById('speed'), {childList: true, characterData: true, subtree: true});`);
  const metre = 1 / (111195 * Math.cos(lat * Math.PI / 180)), changes = [];
  for (let i = 0; i < 6; i++) {
    const kmh = i % 2 ? 90 : 30;
    changes.push([deviceTime(), kmh]);
    for (let j = 0; j < 4; j++) { setFix(lat, lon + (i * 4 + j) * 15 * metre, kmh); await sleep(1100); }
  }
  const seen = await page.run(`
    navigator.geolocation.clearWatch(browserWatch);
    await Capacitor.Plugins.BackgroundGeolocation.removeWatcher({id: pluginWatch});
    speedSeen.disconnect();
    return seen;`);
  const delays = {};
  for (const how of ['browser', 'plugin', 'app', 'screen']) {
    delays[how] = changes.slice(1).map(([from, kmh], i) => {
      const next = changes[i + 2]?.[0] ?? Infinity;
      const first = seen.find(([by, time, speed]) => by === how && time >= from && time < next && Math.abs(speed - kmh) <= 3);
      return first ? first[1] - from : null;
    });
  }
  log('delay of a new speed, in ms:', JSON.stringify(delays));
  return delays;
}

async function main() {
  install(apk);
  log('Android', shell('getprop ro.build.version.release'), 'API', shell('getprop ro.build.version.sdk'));
  setFix(26.3, 85.9);   // away from the route, so that no station is in the log by the start
  launch();
  let page = await openPage();
  await page.run(`
    document.getElementById('origin').value = 'PNBE';
    document.getElementById('destination').value = 'MGS';
    document.getElementById('find-route').click();`);
  // Stations of the route with no other within 3 km, so that each is passed alone; none of them the last.
  let places = [];
  for (let wait = 0; wait < 30 && !places.length; wait++) {
    await sleep(1000);
    places = await page.run(`return !route ? [] : route.slice(0, -1).filter(s => route.every(o => o === s || dist(s.lat, s.lon, o.lat, o.lon) > 3000))
      .map(s => ({id: s.id, name: s.name, lat: s.lat, lon: s.lon}));`);
  }
  log('stations to pass:', places.map(s => s.id).join(' '));
  await page.run(`document.getElementById('start').click();`);
  await sleep(4000);
  await passStation(places[0]);
  await sleep(2000);
  const logged = await page.run(`return log.map(e => e.id);`);
  check(logged.includes(places[0].id), 'with the app open, the station passed is in the log', logged.join(' '));
  check(recording(), 'the journey is recorded by a service in the foreground');
  const {screen} = await speedDelay(page, {lat: places[0].lat, lon: places[0].lon + 0.02});
  check(screen.every(ms => ms != null && ms <= 3000), 'a new speed is on the screen within 3 seconds', screen.join(' '));

  for (const [i, [how, leave, comeBack]] of WAYS.entries()) {
    const station = places[i + 1], before = pid();
    log(`---- the app left ${how}; the train passes ${station.name} (${station.id})`);
    quiet(() => adb('logcat', '-b', 'all', '-c'));
    await leave();
    page.close();
    await sleep(2500);
    const away = !inFront(), from = deviceTime();
    await passStation(station);
    const to = deviceTime(), service = recording(), during = pid();
    log('meanwhile: recording in the foreground:', service, '| process', before, '->', during || '(none)', '\n' + lifeEvents());
    if (comeBack) await comeBack();
    launch();
    page = await openPage();
    let back = null;
    for (let wait = 0; wait < 15; wait++) {
      await sleep(1500);
      back = await page.run(`
        const times = fixBuffer ? (await fixBuffer.drain({after: 0})).fixes.map(f => f.time) : [];
        return {tracking, status: document.getElementById('status').textContent, native: await fixBuffer?.status?.(),
          during: times.filter(t => t > ${from} && t < ${to}).length, lastFixTime,
          entry: log.find(e => e.id === ${JSON.stringify(station.id)}) || null};`);
      if (back.entry) break;
    }
    log('back in the app:', JSON.stringify(back));
    check(away, `the app left ${how}: it is out of sight`);
    check(back.tracking, `the app left ${how}: the journey is still on when it is opened again`, back.status);
    const time = back.entry && (back.entry.t ?? back.entry.arr);
    check(time > from && time < to, `the app left ${how}: the station passed meanwhile is in the log with its time`,
      `${back.during} fixes in ${Math.round((to - from) / 1000)} s; ${back.entry ? `${back.entry.type} ${Math.round((time - from) / 1000)} s after leaving` : 'not in the log'}`);
    shot(`background-${i + 1}`);
  }

  await page.run(`document.getElementById('stop').click();`);
  await sleep(3000);
  check(!recording(), 'Stop ends the recording in the background');
  page.close();
}

runChecks(main);
