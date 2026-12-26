#!/usr/bin/env node
// Runs the debug build of the app on an Android emulator and checks that a journey goes on being recorded however the
// app is left: with Home, with Back, swiped away from the recent apps, with power saving on, and when Android ends the
// app's process. Each time the train passes a station while the app is away; back in the app, that station must be in
// the journey log with the time it was passed.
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
    quiet(() => shell('cmd battery unplug'));
    quiet(() => shell('cmd power set-mode 1'));
    await sleep(1000);
    shell('input keyevent KEYCODE_SLEEP');
    log('power saving:', (quiet(() => shell('dumpsys power')).match(/mBatterySaverEnabled=\w+|Battery Saver is currently: \w+|mIsPowerSaveMode=\w+/g) || ['?']).join(' '));
  }, () => {
    shell('input keyevent KEYCODE_WAKEUP');
    quiet(() => shell('wm dismiss-keyguard'));
    quiet(() => shell('cmd power set-mode 0'));
    quiet(() => shell('cmd battery reset'));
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

async function main() {
  install(apk);
  log('Android', shell('getprop ro.build.version.release'), 'API', shell('getprop ro.build.version.sdk'));
  setFix(25.548889, 84.662596);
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
