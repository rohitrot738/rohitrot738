#!/usr/bin/env node
// Runs the debug build of the app on an Android emulator and checks, from inside its page, the things that only
// exist on a phone and that no test on a computer can see: that the page reaches the native side at all, that the
// full-screen clock hides the phone's bars and fills the screen whatever font size the phone is set to, that its
// parts can be sized and moved by touch from its gear, and that a journey goes on being recorded natively with the
// screen off.
//
// The page is driven through the WebView's own debugging socket (Chrome DevTools Protocol, open in debug builds).
// Screenshots are saved to e2e-shots/ and also printed to the log, small, as lines of "SHOT <name> <base64>".
//
// Usage: node scripts/android_e2e.mjs path/to/app-debug.apk   (an emulator must be running and seen by adb)
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';

const PACKAGE = 'com.railtrack.app';
const PORT = 9333;
const apk = process.argv[2];
if (!apk || !fs.existsSync(apk)) { console.error('Give the path of the debug APK'); process.exit(2); }

const failures = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const log = (...parts) => console.log(new Date().toISOString().slice(11, 19), ...parts);
const adb = (...args) => execFileSync('adb', args, {encoding: 'utf8', maxBuffer: 64 << 20});
const shell = command => adb('shell', command).trim();
const quiet = fn => { try { return fn(); } catch (e) { return String(e.stderr || e.message || e).trim(); } };
// The window Android gives keys to, Back among them: the app's, unless a system dialog is over it.
const keyWindow = () => (quiet(() => shell('dumpsys window')).match(/mCurrentFocus=(.*)/) || [])[1] || '';
// Closes another app's "... isn't responding" dialog, and says so in the log: the emulator's home screen hangs at
// times on a busy machine (once while ML Kit read a page), and its dialog then stood over the app for the rest of the
// run, in every screenshot, while the page was still driven through DevTools. The window with the keys does not
// always show it: that stayed the hung home screen's own. One for this app is left alone: that would be the app's own
// fault, for the checks to find. Whether one was closed.
function closeHungDialogs() {
  const hung = [...new Set([...quiet(() => shell('dumpsys window windows')).matchAll(/Not Responding: ([\w.]+)/g)]
    .map(found => found[1]))].filter(name => name !== PACKAGE);
  for (const name of hung) log('closing', name, 'which is not responding:', quiet(() => shell(`am force-stop ${name}`)) || 'ok');
  if (hung.length) quiet(() => shell('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS'));
  return hung.length > 0;
}
// The phone's Back key, once the app's window is the one that gets it. A system dialog over the app takes the keys,
// and Back was lost on it: such a dialog is closed first.
async function pressBack() {
  for (let attempt = 0; attempt < 10 && !keyWindow().includes(PACKAGE + '/'); attempt++) {
    log('Back would go to another window:', keyWindow());
    closeHungDialogs();
    quiet(() => shell('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS'));
    await sleep(1000);
  }
  shell('input keyevent 4');
}
function check(ok, what, detail = '') {
  log(ok ? 'PASS' : 'FAIL', what, detail);
  if (!ok) failures.push(what + (detail ? ' — ' + detail : ''));
}

// The least of a WebSocket client that the DevTools socket needs: one text message per frame each way.
class DevTools {
  static async open(url) {
    const {hostname, port, pathname} = new URL(url);
    const socket = net.connect(Number(port), hostname);
    await new Promise((resolve, reject) => { socket.once('connect', resolve); socket.once('error', reject); });
    socket.write(`GET ${pathname} HTTP/1.1\r\nHost: ${hostname}:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${crypto.randomBytes(16).toString('base64')}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    const tools = new DevTools(socket);
    await tools.ready;
    return tools;
  }

  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.upgraded = false;
    this.message = [];
    this.waiting = new Map();
    this.next = 0;
    this.ready = new Promise((resolve, reject) => { this.opened = resolve; this.failed = reject; });
    socket.on('data', chunk => { this.buffer = Buffer.concat([this.buffer, chunk]); this.read(); });
    socket.on('error', e => this.fail(e));
    socket.on('close', () => this.fail(new Error('DevTools socket closed')));
  }

  fail(error) {
    this.failed(error);
    for (const {reject} of this.waiting.values()) reject(error);
    this.waiting.clear();
  }

  read() {
    if (!this.upgraded) {
      const end = this.buffer.indexOf('\r\n\r\n');
      if (end < 0) return;
      const head = this.buffer.subarray(0, end).toString();
      this.buffer = this.buffer.subarray(end + 4);
      if (!/^HTTP\/1\.1 101/.test(head)) { this.fail(new Error('DevTools refused the socket: ' + head.split('\r\n')[0])); return; }
      this.upgraded = true;
      this.opened();
    }
    for (;;) {
      if (this.buffer.length < 2) return;
      const first = this.buffer[0], second = this.buffer[1];
      let length = second & 0x7f, offset = 2;
      if (length === 126) { if (this.buffer.length < 4) return; length = this.buffer.readUInt16BE(2); offset = 4; }
      else if (length === 127) { if (this.buffer.length < 10) return; length = Number(this.buffer.readBigUInt64BE(2)); offset = 10; }
      if (this.buffer.length < offset + length) return;
      const payload = this.buffer.subarray(offset, offset + length);
      this.buffer = this.buffer.subarray(offset + length);
      const opcode = first & 0x0f;
      if (opcode === 9) { this.frame(10, payload); continue; }     // ping: answer it
      if (opcode !== 0 && opcode !== 1) continue;                  // pong, close, binary: nothing to do
      this.message.push(payload);
      if (!(first & 0x80)) continue;                               // more pieces of this message follow
      const text = Buffer.concat(this.message).toString();
      this.message = [];
      const answer = JSON.parse(text), waiting = this.waiting.get(answer.id);
      if (!waiting) continue;                                      // an event, not an answer
      this.waiting.delete(answer.id);
      if (answer.error) waiting.reject(new Error(answer.error.message)); else waiting.resolve(answer.result);
    }
  }

  frame(opcode, payload) {
    const mask = crypto.randomBytes(4), length = payload.length;
    const head = length < 126 ? Buffer.from([0x80 | opcode, 0x80 | length])
      : length < 65536 ? Buffer.from([0x80 | opcode, 0x80 | 126, length >> 8, length & 0xff])
      : Buffer.concat([Buffer.from([0x80 | opcode, 0x80 | 127]), (() => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(length)); return b; })()]);
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i % 4];
    this.socket.write(Buffer.concat([head, mask, masked]));
  }

  send(method, params = {}) {
    if (this.socket.destroyed) return Promise.reject(new Error('DevTools socket closed'));
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, {resolve, reject});
      this.frame(1, Buffer.from(JSON.stringify({id, method, params})));
      setTimeout(() => { if (this.waiting.delete(id)) reject(new Error(`No answer to ${method} in 30 s`)); }, 30000);
    });
  }

  // Runs the statements in the page, as the body of an async function, and gives back what it returns.
  async run(body) {
    const answer = await this.send('Runtime.evaluate', {expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true});
    if (answer.exceptionDetails) {
      const e = answer.exceptionDetails;
      throw new Error('In the page: ' + (e.exception?.description || e.text));
    }
    return answer.result.value;
  }

  close() { this.socket.destroy(); }
}

// Opens the app's page for driving: finds the WebView's debugging socket, forwards it, and connects.
async function openPage() {
  let last = '';
  for (let attempt = 0; attempt < 40; attempt++) {
    await sleep(1500);
    try {
      const unix = shell('cat /proc/net/unix');
      const pid = shell(`pidof ${PACKAGE}`).split(/\s+/)[0];
      const names = [...unix.matchAll(/@(webview_devtools_remote_(\d+))/g)];
      const mine = names.find(match => match[2] === pid) || names[0];
      if (!mine) { last = 'no WebView debugging socket yet'; continue; }
      quiet(() => adb('forward', '--remove', `tcp:${PORT}`));
      adb('forward', `tcp:${PORT}`, `localabstract:${mine[1]}`);
      const pages = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      const page = pages.find(entry => entry.type === 'page' && entry.webSocketDebuggerUrl);
      if (!page) { last = 'no page listed: ' + JSON.stringify(pages).slice(0, 200); continue; }
      const tools = await DevTools.open(page.webSocketDebuggerUrl.replace('localhost', '127.0.0.1'));
      await tools.send('Runtime.enable');
      // The page is ready once its station lists are in.
      for (let wait = 0; wait < 40; wait++) {
        const count = await tools.run(`return typeof stations === 'undefined' ? -1 : stations.length;`).catch(e => { last = e.message; return -1; });
        if (count > 5000) { log('page ready:', page.url, count, 'stations'); return tools; }
        await sleep(1000);
      }
      tools.close();
      last = 'the page never loaded its stations (' + last + ')';
    } catch (e) { last = e.message; }
  }
  throw new Error('Could not open the app page: ' + last);
}

function shot(name) {
  // Another app's hung dialog is not the app's: closed first, and the screen given a moment to be drawn without it.
  if (closeHungDialogs()) execFileSync('sleep', ['1.5']);
  fs.mkdirSync('e2e-shots', {recursive: true});
  const file = `e2e-shots/${name}.png`;
  fs.writeFileSync(file, execFileSync('adb', ['exec-out', 'screencap', '-p'], {maxBuffer: 64 << 20}));
  // A small copy in the log, for reading the run where its files cannot be fetched.
  try {
    const small = execFileSync('convert', [file, '-resize', '50%', '-quality', '60', 'jpg:-'], {maxBuffer: 64 << 20});
    const text = small.toString('base64');
    for (let i = 0; i < text.length; i += 4000) console.log(`SHOT ${name} ${text.slice(i, i + 4000)}`);
    console.log(`SHOT ${name} END`);
  } catch (e) { log('no small copy of the screenshot (ImageMagick is not installed):', e.message.split('\n')[0]); }
  log('screenshot', file);
}

const deviceTime = () => Math.round(parseFloat(shell('echo $EPOCHREALTIME')) * 1000);
function launch() {
  adb('shell', 'am', 'start', '-W', '-n', `${PACKAGE}/.MainActivity`);
}
// What Android did with the app since the logs were last cleared: activities created, destroyed or relaunched,
// the process started or killed, crashes, configuration changes. For explaining a page that was reloaded.
function lifeEvents() {
  const events = quiet(() => adb('logcat', '-d', '-b', 'events', '-v', 'time')).split('\n')
    .filter(line => line.includes(PACKAGE) || /configuration_changed|am_crash|am_anr|am_low_memory/.test(line));
  const crashes = quiet(() => adb('logcat', '-d', '-b', 'crash', '-v', 'time')).split('\n').filter(Boolean);
  const system = quiet(() => adb('logcat', '-d', '-b', 'system', '-v', 'time')).split('\n')
    .filter(line => line.includes(PACKAGE) && /Kill|Start proc|died|crash|Relaunch|relaunch|config/i.test(line));
  return [...events.slice(-40), ...crashes.slice(-40), ...system.slice(-20)].join('\n') || '(none)';
}
// The app's connections to other apps' content providers, as Android lists them ("- <provider>-><client> sS/N uU/N
// <age>"). A stable one (s1 and up) ties the app's life to the provider's process: when that dies, Android ends the
// app as well ("depends on provider ... in dying proc"). It ended the app mid-journey on the emulator once, through
// Google Play services' font provider, whose process died.
function providerLinks() {
  return quiet(() => shell(`dumpsys activity processes ${PACKAGE}`)).split('\n').map(line => line.trim())
    .filter(line => /^- \S+->\d+:/.test(line));
}
// The files the app's process has open that are not its own (a font from Play services, say), to tell who holds a
// provider connection: a file opened through a provider holds it while it is open.
function foreignFiles() {
  const pid = shell(`pidof ${PACKAGE}`).split(/\s+/)[0];
  const fds = quiet(() => shell(`run-as ${PACKAGE} ls -l /proc/${pid}/fd`)).split('\n')
    .map(line => line.replace(/^.* (\d+) -> /, '$1 -> ')).filter(line => /-> \/(data|storage|mnt)\//.test(line) && !line.includes(`/${PACKAGE}/`) && !line.includes('/app/'));
  const maps = [...new Set(quiet(() => shell(`run-as ${PACKAGE} cat /proc/${pid}/maps`)).split('\n')
    .map(line => line.trim().split(/\s+/).slice(5).join(' ')).filter(path => /font|\.ttf|\.otf|gms/i.test(path) && !path.startsWith('/system/')))];
  return {fds, maps};
}
// Waits until the app holds no stable connection to a Play services provider, for up to "within" milliseconds.
async function untilUntied(when, within) {
  const from = Date.now();
  let tied = [];
  do {
    tied = providerLinks().filter(line => /com\.google\.android\.gms/.test(line.split('->')[0]) && / s[1-9]\d*\//.test(line));
    if (!tied.length) break;
    await sleep(2000);
  } while (Date.now() - from < within);
  log(`${when}: tied to Play services for ${Math.round((Date.now() - from) / 1000)} s more`, tied.join(' | '));
  check(!tied.length, `${when}: the app's life is not tied to a Google Play services provider for long`, tied.join(' | '));
}
function checkProviderLinks(when) {
  const links = providerLinks();
  log(`provider connections (${when}):`, links.join(' | ') || '(none)');
  const tied = links.filter(line => /com\.google\.android\.gms/.test(line.split('->')[0]) && / s[1-9]\d*\//.test(line));
  if (tied.length) log('files open that are not the app\'s own:', JSON.stringify(foreignFiles()));
  check(!tied.length, `${when}: the app's life is not tied to a Google Play services provider`, tied.join(' | '));
}

// Whether the app is the activity in front, running (resumed).
const inFront = () => new RegExp(`(topResumedActivity|mResumedActivity)=[^\\n]*${PACKAGE.replace(/\./g, '\\.')}`)
  .test(quiet(() => shell('dumpsys activity activities')));
// The activity in front, as Android names it (the app's page is "com.railtrack.app/.MainActivity"), or '' if it
// cannot be told.
const frontActivity = () => (quiet(() => shell('dumpsys activity activities'))
  .match(/(?:topResumedActivity|mResumedActivity)=ActivityRecord\{\S+ \S+ ([^\s}]+)/) || [])[1] || '';
// A GPS fix on the emulator, with the speed the phone is going at (km/h; the emulator takes knots, after the altitude
// and the number of satellites). Without a speed the emulator gives every fix a speed of 0, and the app goes by the
// GPS's own speed: a journey here was a standstill to it, but for a chance fix that came without a speed (the speed
// record and "<station> is here" failed when none came). The emulator repeats the last fix every second, speed and
// all, so where the train stops it is given a fix at 0 km/h.
function setFix(lat, lon, kmh = 0) {
  const said = quiet(() => adb('emu', 'geo', 'fix', String(lon), String(lat), '0', '12', (kmh / 1.852).toFixed(1)));
  if (/KO/.test(said)) log('the emulator refused the fix:', said);
}

// Where things are in the full-screen clock, in the page's own measure. "blank" is how much of the digits' line
// is empty above the digits themselves, on the screen: the line reaches further up than the ink does.
const CLOCK = `
  const box = id => { const r = document.getElementById(id).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
  const dial = (r => [r.left, r.top, r.right, r.bottom].map(Math.round))(document.querySelector('.speedo').getBoundingClientRect());
  const time = document.getElementById('clock-time'), font = time.style.fontSize, scale = time.style.transform.match(/[\\d.]+/g).map(Number);
  const metrics = clockMetrics(time);
  time.style.fontSize = font;
  return {inner: [innerWidth, innerHeight], body: document.body.className, time: box('clock-time'), hm: box('clock-hm'),
    sec: box('clock-sec'), date: box('clock-date'), exit: box('clock-full'), next: box('clock-next'), log: box('clock-log'),
    nextText: document.getElementById('clock-next').textContent, logText: document.getElementById('clock-log').textContent,
    battery: box('clock-battery'), batteryShown: !document.getElementById('clock-battery').hidden,
    batteryText: document.getElementById('battery-level').textContent,
    dial, font, scale, metrics, card: getComputedStyle(document.getElementById('clock-card')).backgroundColor,
    blank: (metrics.foot - metrics.digit) * parseFloat(font) / 100 * scale[1]};`;
const overlap = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

// The phone's battery on the clock card: beside the date, or under it on a narrow phone.
const CARD = `
  const box = id => { const r = document.getElementById(id).getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map(Math.round); };
  return {shown: !document.getElementById('clock-battery').hidden, text: document.getElementById('battery-level').textContent,
    look: document.getElementById('clock-battery').className, battery: box('clock-battery'), date: box('clock-date'),
    time: box('clock-hm'), seconds: box('clock-sec'), full: box('clock-full'), colour: box('clock-color-row')};`;

async function clockCheck(page, label) {
  const before = await page.run(`return [innerWidth, innerHeight];`);
  // The browser tells the page the phone's battery (navigator.getBattery), and the clock shows it, clear of the time,
  // the date and the buttons in its corners.
  const card = await page.run(CARD);
  log(label, 'battery on the clock:', JSON.stringify(card));
  check(card.shown && /^\d{1,3}%$/.test(card.text), `${label}: the clock shows the phone's battery`, JSON.stringify(card));
  const cardHits = [['date', card.date], ['time', card.time], ['seconds', card.seconds], ['full-screen button', card.full],
    ['colour', card.colour]].filter(([, r]) => overlap(card.battery, r)).map(([name]) => name);
  check(!cardHits.length, `${label}: the battery on the clock covers nothing`, cardHits.join(', '));
  await page.run(`document.getElementById('speed').textContent = '105'; document.getElementById('clock-full').click();`);
  await sleep(2500);
  const clock = await page.run(CLOCK);
  log(label, 'clock:', JSON.stringify(clock), 'before:', JSON.stringify(before));
  shot(`clock-${label}`);
  const [width, height] = clock.inner, long = Math.max(width, height);
  check(/clockmode/.test(clock.body), `${label}: the clock is full screen`);
  // The clock lies over the whole screen and the speed dial under it: the clock must be see-through to show the dial.
  check(clock.card === 'rgba(0, 0, 0, 0)', `${label}: the speed dial shows through the clock`, clock.card);
  check(height > before[1], `${label}: the phone's bars are hidden (the page grew taller)`, `${before[1]} -> ${height}`);
  // The time runs along the long side of the screen, edge to edge.
  const along = height > width ? [clock.time[1], clock.time[3]] : [clock.time[0], clock.time[2]];
  check(along[0] >= 8 && along[0] <= 16 && along[1] <= long - 8 && along[1] >= long - 16,
    `${label}: the time fills the screen from edge to edge`, `${along[0]} to ${along[1]} of ${long}`);
  // The digits themselves, without the empty top of their line: turned, the top of the line is its right side.
  const ink = [...clock.hm];
  if (height > width) ink[2] -= clock.blank; else ink[1] += clock.blank;
  check(!overlap(ink, clock.dial), `${label}: the hours and minutes stay clear of the speed dial`, `${JSON.stringify(ink.map(Math.round))} against ${JSON.stringify(clock.dial)}`);
  check(!overlap(clock.date, clock.dial) && !overlap(clock.exit, clock.dial), `${label}: the date and EXIT stay clear of the speed dial`);
  check(!overlap(clock.date, clock.hm) && !overlap(clock.exit, clock.date), `${label}: the date, EXIT and the time do not cover one another`);
  // The next station and the journey log, a line each under the date: on the screen, saying what they are, and
  // clear of the dial, the date, EXIT, the digits and each other.
  const shown = r => r[0] >= 0 && r[1] >= 0 && r[2] <= width && r[3] <= height && Math.max(r[2] - r[0], r[3] - r[1]) > 100 && Math.min(r[2] - r[0], r[3] - r[1]) > 12;
  check(shown(clock.next) && shown(clock.log), `${label}: the next station and the journey log are on the screen`, JSON.stringify([clock.next, clock.log]));
  check(/^(Next|Near): /.test(clock.nextText) && /^▸ /.test(clock.logText), `${label}: the two lines say what they are`, `${clock.nextText} | ${clock.logText}`);
  const lineHits = [];
  for (const [name, line] of [['next', clock.next], ['log', clock.log]])
    for (const [other, box] of [['dial', clock.dial], ['date', clock.date], ['EXIT', clock.exit], ['digits', ink]])
      if (overlap(line, box)) lineHits.push(`${name} ${JSON.stringify(line)} / ${other} ${JSON.stringify(box.map(Math.round))}`);
  if (overlap(clock.next, clock.log)) lineHits.push(`next ${JSON.stringify(clock.next)} / log ${JSON.stringify(clock.log)}`);
  check(!lineHits.length, `${label}: the two lines cover nothing and nothing covers them`, lineHits.join('; '));
  // The battery beside EXIT and the gear, since the phone's own top bar (which shows it) is hidden: on the screen,
  // saying how full it is, and clear of the dial, the date, the digits and the two lines.
  const onScreen = r => r[0] >= 0 && r[1] >= 0 && r[2] <= width && r[3] <= height && r[2] - r[0] > 10 && r[3] - r[1] > 10;
  check(clock.batteryShown && /^\d{1,3}%$/.test(clock.batteryText) && onScreen(clock.battery),
    `${label}: the full-screen clock shows the phone's battery`, `${clock.batteryText} ${JSON.stringify(clock.battery)}`);
  const batteryHits = [['dial', clock.dial], ['date', clock.date], ['digits', ink], ['next', clock.next], ['log', clock.log]]
    .filter(([, r]) => overlap(clock.battery, r)).map(([name, r]) => `${name} ${JSON.stringify(r.map(Math.round))}`);
  check(!batteryHits.length, `${label}: the battery covers nothing in the full-screen clock`, `${JSON.stringify(clock.battery)} / ${batteryHits.join('; ')}`);
  // A tap opens the log over the clock to its last entries; a second tap closes it.
  const LOG = `const el = document.getElementById('clock-log'); return {open: el.className, rows: el.children.length, text: el.textContent};`;
  await tap(page, '#clock-log');
  const opened = await page.run(LOG);
  await settledShot(`clock-log-open-${label}`);
  check(opened.open === 'open' && opened.rows >= 2 && /^▾ Journey log/.test(opened.text), `${label}: a tap opens the journey log`, JSON.stringify(opened));
  await tap(page, '#clock-log');
  const closed = await page.run(LOG);
  check(closed.open === '' && closed.rows === 1, `${label}: a second tap closes the journey log`, JSON.stringify(closed));
  await page.run(`document.getElementById('clock-full').click();`);
  await sleep(2000);
  const after = await page.run(`return [innerWidth, innerHeight, document.body.className];`);
  check(after[2] === '' && after[1] === before[1], `${label}: EXIT brings the page and the phone's bars back`, JSON.stringify(after));
}

// A finger on the page: a tap on an element's middle, or a slide along the sizes slider from one share of it to
// another (the slider lies across the clock, so down the screen while the clock is turned).
async function tap(page, selector) {
  const [x, y, width, height] = await page.run(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2, innerWidth, innerHeight];`);
  // A tap off the screen touches nothing, and the check after it fails for that: said here, with where it was.
  if (x < 0 || y < 0 || x > width || y > height) log('tap:', selector, 'is off the screen, at', Math.round(x), Math.round(y));
  await page.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
  await page.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await sleep(400);
}
async function slide(page, from, to) {
  const [left, top, width, height, turned] = await page.run(`const r = document.getElementById('size-track').getBoundingClientRect();
    return [r.left, r.top, r.width, r.height, document.body.className.includes('turned')];`);
  const at = share => turned ? {x: left + width / 2, y: top + share * height} : {x: left + share * width, y: top + height / 2};
  await page.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [at(from)]});
  for (let step = 1; step <= 10; step++) {
    await page.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [at(from + (to - from) * step / 10)]});
    await sleep(16);
  }
  await page.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
}
// A finger drawn from one point of the page to another; two fingers on a line through a point (along the page's
// width or height), from one distance apart to another.
async function drag(page, from, to) {
  const at = share => ({x: from[0] + (to[0] - from[0]) * share, y: from[1] + (to[1] - from[1]) * share});
  await page.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [at(0)]});
  for (let step = 1; step <= 12; step++) {
    await page.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [at(step / 12)]});
    await sleep(16);
  }
  await page.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await sleep(300);
}
async function pinchAt(page, [x, y], from, to, acrossWidth) {
  const fingers = gap => acrossWidth ? [{x: x - gap / 2, y, id: 0}, {x: x + gap / 2, y, id: 1}] : [{x, y: y - gap / 2, id: 0}, {x, y: y + gap / 2, id: 1}];
  await page.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: fingers(from)});
  for (let step = 1; step <= 12; step++) {
    await page.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: fingers(from + (to - from) * step / 12)});
    await sleep(16);
  }
  await page.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await sleep(300);
}
// A screenshot once the emulator's screen has caught up: it draws in software, and a frame can lag a second behind.
async function settledShot(name) { await sleep(1200); shot(name); }
// The clock's parts as they stand, with the sizes bar.
const SIZES = CLOCK.replace(/return \{/, `const own = id => box(id).map(Math.round);
  return {open: !document.getElementById('clock-sizes').hidden, part: sizePart, mode: clockSizes.mode, saved: localStorage.getItem('safar-clock-sizes'),
    value: document.getElementById('size-value').textContent, gear: own('clock-edit'), bar: own('clock-sizes'),
    dateFont: parseFloat(document.getElementById('clock-date').style.fontSize), logFont: parseFloat(document.getElementById('clock-log').style.fontSize),
    places: localStorage.getItem('safar-clock-places'),`);
// The clock's parts that must not cover one another, the time by its digits alone (see clockCheck).
function clearOfEachOther(clock) {
  const ink = [...clock.hm];
  if (clock.inner[1] > clock.inner[0]) ink[2] -= clock.blank; else ink[1] += clock.blank;
  const parts = {time: ink, dial: clock.dial, date: clock.date, exit: clock.exit, gear: clock.gear, next: clock.next, log: clock.log};
  const names = Object.keys(parts), touching = [];
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++)
    if (overlap(parts[names[i]], parts[names[j]])) touching.push(`${names[i]} ${JSON.stringify(parts[names[i]].map(Math.round))} / ${names[j]} ${JSON.stringify(parts[names[j]].map(Math.round))}`);
  return touching;
}

// The sizes of the full-screen clock, worked as a finger would: the gear opens the bar, a part is picked and slid
// larger, Auto makes room for a larger dial, the sizes stay after leaving the clock, Custom keeps each part's own
// size, and "Reset" brings the first layout back.
async function clockSizesCheck(page) {
  await page.run(`localStorage.removeItem('safar-clock-sizes'); clockSizes.mode = 'auto';
    for (const mode of ['auto', 'custom']) for (const part of CLOCK_PARTS) clockSizes[mode][part] = 1;
    document.getElementById('speed').textContent = '105';`);
  await tap(page, '#clock-full');
  await sleep(2500);
  const plain = await page.run(SIZES);
  log('sizes, plain clock:', JSON.stringify(plain));
  const [width, height] = plain.inner;
  check(/clockmode/.test(plain.body) && !plain.open, 'sizes: the full-screen clock opens with the sizes bar closed');
  check(plain.gear[2] - plain.gear[0] >= 24 && plain.gear[3] - plain.gear[1] >= 24 && plain.gear[0] >= 0 && plain.gear[2] <= width && plain.gear[3] <= height,
    'sizes: the gear is on the screen, large enough to tap', JSON.stringify(plain.gear));
  check(!clearOfEachOther(plain).length, 'sizes: the gear, EXIT, the date, the two lines, the time and the dial do not cover one another', clearOfEachOther(plain).join('; '));
  await tap(page, '#clock-time');
  check(!(await page.run(SIZES)).open, 'sizes: a tap on the clock changes nothing until the gear is pressed');

  await tap(page, '#clock-edit');
  const opened = await page.run(SIZES);
  check(opened.open && opened.part === 'time' && opened.mode === 'auto', 'sizes: the gear opens the bar, on the time, in Auto', JSON.stringify([opened.open, opened.part, opened.mode]));
  await settledShot('clock-sizes-bar');
  await tap(page, '#size-dial');
  await slide(page, 0.3, 0.8);
  await sleep(150);
  await tap(page, '#size-done');   // straight after sliding, as a hand would
  const larger = await page.run(SIZES);
  log('sizes, Auto with a larger dial:', JSON.stringify(larger));
  await settledShot('clock-sizes-auto-larger-dial');
  const dialOf = clock => clock.dial[2] - clock.dial[0];
  check(dialOf(larger) > dialOf(plain) + 40, 'sizes: sliding makes the dial larger', `${dialOf(plain)} -> ${dialOf(larger)} px, ${larger.value}`);
  check(!larger.open, 'sizes: "Done" right after sliding closes the bar');
  check(larger.dateFont < plain.dateFont, 'sizes: in Auto the date gives the larger dial room', `${plain.dateFont} -> ${larger.dateFont}`);
  check(!clearOfEachOther(larger).length, 'sizes: in Auto nothing covers anything with the larger dial', clearOfEachOther(larger).join('; '));
  // The journey log's line, picked with its button and made larger with +: in Auto the time makes room for it.
  await tap(page, '#clock-edit');
  await tap(page, '#size-log');
  await tap(page, '#size-up');
  await tap(page, '#size-up');
  await tap(page, '#size-done');
  const largerLog = await page.run(SIZES);
  log('sizes, Auto with a larger journey log:', JSON.stringify(largerLog));
  await settledShot('clock-sizes-auto-larger-log');
  check(largerLog.logFont > larger.logFont * 1.05, 'sizes: + makes the journey log larger', `${larger.logFont} -> ${largerLog.logFont}`);
  check(!clearOfEachOther(largerLog).length, 'sizes: in Auto nothing covers anything with the larger journey log', clearOfEachOther(largerLog).join('; '));
  // Moved by hand: the date, picked with its button (the bar moves out of its way), drawn with one finger 120 px along
  // the clock and 60 px down, goes there. EXIT and the gear stay where they are. (Turned, the clock's along runs down
  // the page and its down from the page's right edge leftwards.)
  await tap(page, '#clock-edit');
  await tap(page, '#size-date');
  const picked = await page.run(SIZES);
  const turnedNow = height > width, [mx, my] = [(picked.date[0] + picked.date[2]) / 2, (picked.date[1] + picked.date[3]) / 2];
  await drag(page, [mx, my], turnedNow ? [mx - 60, my + 120] : [mx + 120, my + 60]);
  await tap(page, '#size-done');
  const movedDate = await page.run(SIZES);
  log('moving, the date drawn by hand:', JSON.stringify(picked.date), '->', JSON.stringify(movedDate.date), movedDate.places);
  await settledShot('clock-moved-date');
  const shift = turnedNow ? [movedDate.date[1] - picked.date[1], picked.date[0] - movedDate.date[0]]
    : [movedDate.date[0] - picked.date[0], movedDate.date[1] - picked.date[1]];
  check(Math.abs(shift[0] - 120) <= 4 && Math.abs(shift[1] - 60) <= 4, 'moving: one finger draws the date where it is taken', JSON.stringify(shift));
  check(JSON.stringify(movedDate.exit) === JSON.stringify(plain.exit) && JSON.stringify(movedDate.gear) === JSON.stringify(plain.gear),
    'moving: EXIT and the gear stay where they are', JSON.stringify([movedDate.exit, movedDate.gear]));
  check(JSON.parse(movedDate.places || '{}').auto?.date?.length === 2, 'moving: where the date was put is kept', movedDate.places);

  await tap(page, '#clock-full');
  await sleep(2000);
  await tap(page, '#clock-full');
  await sleep(2500);
  const back = await page.run(SIZES);
  check(dialOf(back) === dialOf(larger) && JSON.parse(back.saved || '{}').auto?.dial > 1, 'sizes: the sizes stay after leaving the clock and coming back',
    `${dialOf(larger)} -> ${dialOf(back)} px; kept: ${back.saved}`);

  await tap(page, '#clock-edit');
  await tap(page, '#size-custom');
  const custom = await page.run(SIZES);
  check(custom.mode === 'custom' && dialOf(custom) === dialOf(plain) && custom.font === plain.font,
    'sizes: Custom starts from the first layout, with sizes of its own', `${dialOf(custom)} px, ${custom.font}`);
  await tap(page, '#size-dial');
  for (let i = 0; i < 4; i++) await tap(page, '#size-up');
  const own = await page.run(SIZES);
  log('sizes, Custom with a larger dial:', JSON.stringify(own));
  await settledShot('clock-sizes-custom-larger-dial');
  check(own.value === '120%' && dialOf(own) > dialOf(plain) + 30, 'sizes: + makes the dial larger in steps', `${own.value}, ${dialOf(own)} px`);
  check(own.font === plain.font && own.dateFont === plain.dateFont, 'sizes: in Custom the time and the date keep their sizes when the dial grows',
    `${own.font} / ${own.dateFont} against ${plain.font} / ${plain.dateFont}`);

  // Like a picture: the dial's bottom left handle drawn out, away from the dial's top right corner, makes it larger;
  // two fingers pinched to half their distance halve it; "Done" straight after the pinch still closes the bar.
  const [hx, hy, turned, zoom] = await page.run(`const r = document.getElementById('size-handle-3').getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2, document.body.className.includes('turned'), visualViewport.scale];`);
  await drag(page, [hx, hy], turned ? [hx - 60, hy - 60] : [hx - 60, hy + 60]);
  const drawnOut = await page.run(SIZES);
  log('sizes, a corner drawn out:', drawnOut.value, dialOf(drawnOut), 'px');
  await settledShot('clock-sizes-corner-handles');
  check(dialOf(drawnOut) > dialOf(own) + 40, 'sizes: a corner handle drawn out makes the dial larger, like a picture', `${dialOf(own)} -> ${dialOf(drawnOut)} px, ${drawnOut.value}`);
  // Clear of the bar, which lies along the clock's bottom (the page's left edge while turned).
  await pinchAt(page, turned ? [width / 2 + 60, height / 2] : [width / 2, height / 2 - 60], 240, 120, !turned);
  const pinched = await page.run(SIZES);
  const halfOf = Math.max(0.4, Math.round(parseInt(drawnOut.value) / 2) / 100);
  check(Math.abs(parseInt(pinched.value) / 100 - halfOf) <= 0.02, 'sizes: two fingers pinched to half their distance halve the dial', `${drawnOut.value} -> ${pinched.value}`);
  check((await page.run(`return visualViewport.scale;`)) === zoom, 'sizes: the page itself does not zoom under two fingers');
  await tap(page, '#size-done');
  check(!(await page.run(SIZES)).open, 'sizes: "Done" right after a pinch closes the bar');
  await tap(page, '#clock-edit');

  await tap(page, '#size-reset');
  await tap(page, '#size-auto');
  await tap(page, '#size-reset');
  await tap(page, '#size-done');
  const reset = await page.run(SIZES);
  check(dialOf(reset) === dialOf(plain) && reset.font === plain.font && reset.dateFont === plain.dateFont && !reset.open &&
    JSON.stringify(reset.date) === JSON.stringify(plain.date),
    '"Reset" brings back the first layout, the date in its own place', `${dialOf(reset)} px, ${reset.font}, ${reset.dateFont}, ${JSON.stringify(reset.date)}`);
  await tap(page, '#clock-full');
  await sleep(2000);
  check((await page.run(`return document.body.className;`)) === '', 'sizes: EXIT leaves the full-screen clock');
}

// A BPC for the BPC reader, drawn in the page: the closed-circuit BPC's layout with made-up values and no names,
// marked as a test sample, turned a little as a scan can be, with its square code (a Data Matrix of the made-up BPC
// number, its pattern made with zxing-cpp) and its Hindi line. BPC_FOUND is what the page must make of it.
const BPC_CODE = ['10101010101010', '11011010011111', '10001010001000', '10101110011001', '10000101101100', '10111010101111',
  '10000100100100', '10001100010101', '10111011000110', '10001011101101', '10001001101110', '11100011010001', '10010110011000',
  '11111111111111'];
const BPC_SAMPLE = `
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 1754;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.translate(620, 877);
  g.rotate(1.2 * Math.PI / 180);
  g.translate(-620, -877);
  const write = (x, y, text, size = 26, weight = '') => {
    g.font = weight + ' ' + size + 'px sans-serif';
    g.fillText(text, x, y);
  };
  g.fillStyle = '#b91c1c';
  write(60, 70, 'TEST SAMPLE - NOT A REAL BPC', 30, 'bold');
  g.fillStyle = '#000';
  write(60, 130, 'BRAKE POWER CERTIFICATE (CLOSED CIRCUIT RAKE)', 30, 'bold');
  ${JSON.stringify(BPC_CODE)}.forEach((row, r) => [...row].forEach((bit, c) => {
    if (bit === '1') g.fillRect(1070 + c * 9, 40 + r * 9, 9, 9);
  }));
  write(60, 220, 'CONV.+ESCORTS BMBS 40');
  write(440, 220, 'KBD 8');
  write(620, 220, 'KBD11 4');
  write(840, 220, 'KBD BMBS % 16.67%');
  write(60, 280, 'ISSUED BY (ExamPoint/Division/Rly)');
  write(600, 280, 'TEST/ABC-YARD/XYZ/ECR (Twin Depot)');
  write(60, 340, 'BPC No. 50001234567');
  write(520, 340, 'Date 03-10-2026');
  write(860, 340, '(Twin Pipe Rake)');
  write(60, 400, 'यह बी.पी.सी. 35 दिन अथवा 6000 कि.मी. तक मान्य है, 07-11-2026 या/OR', 24);
  write(60, 450, 'This BPC is valid for 35 days, i.e. upto 07-11-2026 or 6000 KMs, whichever is earlier', 24);
  [['1. Train No.', 'TEST-RAKE-121212', '2. Loco No', '31234'],
   ['3. Load & Stock', '48', '4. Total No. of Bk. Cyls', '96'],
   ['5. No. of Operating Cyls', '96', '6. Brake Power %', '100.00'],
   ['7. Engine on Train (Time)', '09:40:00', '8. Air Pressure ready at', '10:35:00']].forEach((row, i) => {
    row.forEach((text, j) => write([60, 400, 690, 1050][j], 530 + i * 56, text));
  });
  write(60, 760, 'LIST OF WAGONS IN ORDER', 26, 'bold');
  for (let n = 1; n <= 48; n++) {
    const x = 60 + Math.floor((n - 1) / 16) * 400, y = 810 + ((n - 1) % 16) * 40;
    const owner = n === 48 ? 'ECR' : ['ECR', 'NR', 'SECR', 'WR', 'NFR'][n % 5];
    const type = n === 48 ? 'BVCM' : n % 15 === 0 ? 'BOXN' : 'BOXNHL';
    g.textAlign = 'right';
    write(x + 34, y, String(n), 22);
    g.textAlign = 'left';
    write(x + 48, y, owner + ' ' + (31000000000 + n * 1234567) + ' ' + type, 22);
  }
  write(60, 1600, "LOCO PILOT'S SIGN");
  write(520, 1600, "TRAIN MANAGER'S SIGN");
  write(960, 1600, 'SSE/JE (C&W)');
  return canvas.toDataURL('image/png');
`;
const BPC_FOUND = {trainno: 'TEST-RAKE-121212', engine: '31234', bpc: '50001234567', bpcfrom: 'TEST/ABC-YARD/XYZ/ECR',
  issued: '2026-10-03', validity: '2026-11-07', load: '48 BOXNHL', bp: '100', bmbs: '16.67', bptype: 'Twin',
  last: 'ECR 31059259216 BVCM'};
// CMS's sign-on screen for Scan LP/ALP, drawn in the page as a photo of it is: white letters on blue, the box saying
// the guard is signed in, with its list of associated crew, made up and marked as a test sample, turned a little.
// CREW_FOUND is what the page must make of it.
const CREW_SAMPLE = `
  const canvas = document.createElement('canvas');
  canvas.width = 1240;
  canvas.height = 900;
  const g = canvas.getContext('2d');
  g.fillStyle = '#1e3a8a';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.translate(620, 450);
  g.rotate(-1.5 * Math.PI / 180);
  g.translate(-620, -450);
  g.fillStyle = '#2f6fd1';
  g.fillRect(40, 40, 1160, 820);
  g.strokeStyle = '#fff';
  g.lineWidth = 6;
  g.strokeRect(40, 40, 1160, 820);
  const write = (x, y, text, size, color = '#fff', align = 'center') => {
    g.font = 'bold ' + size + 'px sans-serif';
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(text, x, y);
  };
  write(70, 95, 'TEST SAMPLE - NOT A REAL SIGN-ON', 24, '#fde047', 'left');
  write(600, 170, 'You have been signed in', 52);
  g.fillStyle = '#fff';
  g.fillRect(990, 120, 190, 60);
  write(1085, 162, 'Hold Page', 30, '#111');
  write(620, 230, 'LIST OF ASSOCIATED CREW -', 32);
  write(620, 278, 'RAM KUMAR II (DFC)(XYZ1234) - LPG (919876543210)', 32);
  write(620, 326, 'SHYAM SUNDAR(DFC)(XYZ5678) - SALP (919123456789)', 32);
  g.fillStyle = '#cbd5e1';
  g.fillRect(100, 360, 1040, 340);
  write(620, 770, 'Welcome In Crew Management System', 36);
  write(620, 820, 'WE WISH YOU A SAFE JOURNEY', 36);
  return canvas.toDataURL('image/png');
`;
const CREW_FOUND = {'lp-name': 'RAM KUMAR II', 'lp-hq': 'XYZ', 'lp-id': 'XYZ1234', 'lp-cug': '9876543210',
  'alp-name': 'SHYAM SUNDAR', 'alp-hq': 'XYZ', 'alp-id': 'XYZ5678', 'alp-cug': '9123456789'};
// A harder one, as a photo of a screen taken at a slant is: the screen turned and leaning back, its letters soft and
// striped by its lines; the crew's lobby is no station's code, though its end is one (HEMR: MR is a station's).
// CREW_FOUND_2 is what the page must make of it.
const CREW_SAMPLE_2 = `
  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 720;
  const g = canvas.getContext('2d');
  g.fillStyle = '#0f172a';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.setTransform(0.98, -0.055, -0.1, 0.88, 90, 110);
  g.fillStyle = '#2563eb';
  g.fillRect(0, 0, 1120, 560);
  g.filter = 'blur(0.7px)';
  const write = (x, y, text, size, color = '#eef2ff') => {
    g.font = 'bold ' + size + 'px sans-serif';
    g.fillStyle = color;
    g.textAlign = 'center';
    g.fillText(text, x, y);
  };
  write(560, 50, 'TEST SAMPLE 2 - NOT A REAL SIGN-ON', 22, '#fde047');
  write(560, 120, 'You have been signed in', 46);
  write(560, 180, 'LIST OF ASSOCIATED CREW -', 30);
  write(560, 226, 'MOHAN DAS (DFC)(HEMR2468) - LPG (919988776655)', 30);
  write(560, 272, 'GOPAL RAI XII (DFC)(HEMR1357) - SALP (918877665544)', 30);
  write(560, 470, 'Welcome In Crew Management System', 32);
  write(560, 520, 'WE WISH YOU A SAFE JOURNEY', 32);
  g.filter = 'none';
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = 'rgba(0, 0, 0, 0.12)';
  for (let y = 0; y < canvas.height; y += 4) g.fillRect(0, y, canvas.width, 1);
  return canvas.toDataURL('image/png');
`;
const CREW_FOUND_2 = {'lp-name': 'MOHAN DAS', 'lp-hq': 'HEMR', 'lp-id': 'HEMR2468', 'lp-cug': '9988776655',
  'alp-name': 'GOPAL RAI XII', 'alp-hq': 'HEMR', 'alp-id': 'HEMR1357', 'alp-cug': '8877665544'};

// Whether the built app still starts EmojiCompat (its manifest names the initializer), read with aapt2.
function emojiCompatInManifest() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk || !fs.existsSync(`${sdk}/build-tools`)) return 'no SDK found';
  const tools = fs.readdirSync(`${sdk}/build-tools`).sort().reverse().map(v => `${sdk}/build-tools/${v}/aapt2`).find(f => fs.existsSync(f));
  if (!tools) return 'no aapt2 found';
  const tree = quiet(() => execFileSync(tools, ['dump', 'xmltree', '--file', 'AndroidManifest.xml', apk], {encoding: 'utf8', maxBuffer: 64 << 20}));
  return tree.includes('EmojiCompatInitializer') ? 'yes' : tree.includes('InitializationProvider') ? 'no (start-up provider there without it)' : 'no';
}

async function main() {
  log('EmojiCompat started by the app:', emojiCompatInManifest());
  log('installing', apk);
  adb('wait-for-device');
  quiet(() => adb('uninstall', PACKAGE));
  adb('install', '-g', apk);
  for (const permission of ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'ACCESS_BACKGROUND_LOCATION', 'POST_NOTIFICATIONS'])
    log('grant', permission, quiet(() => adb('shell', 'pm', 'grant', PACKAGE, `android.permission.${permission}`)) || 'ok');
  // What the app would otherwise ask the user for when it opens: no battery restriction, location switched on.
  shell(`dumpsys deviceidle whitelist +${PACKAGE}`);
  quiet(() => shell('settings put secure location_mode 3'));
  quiet(() => shell('locksettings set-disabled true'));
  // Android's one-time "Viewing full screen" hint would cover the clock in the screenshots.
  quiet(() => shell('settings put secure immersive_mode_confirmations confirmed'));
  // Another app's "isn't responding" dialog would stand over the app and take its keys (see pressBack): Android just
  // closes an app that hangs instead of asking.
  quiet(() => shell('settings put global hide_error_dialogs 1'));
  shell('input keyevent KEYCODE_WAKEUP');
  quiet(() => shell('wm dismiss-keyguard'));
  // A screen 360 wide in the page's measure, like the phone the trouble was seen on.
  const pixels = Number((shell('wm size').match(/(\d+)x\d+/) || [])[1]);
  if (pixels >= 720) shell(`wm density ${Math.round(pixels / 360 * 160)}`);
  log('screen:', shell('wm size').replace(/\n/g, ', '), '|', shell('wm density').replace(/\n/g, ', '));

  // ---- The phone's font size set to small, as on the phone where the clock came out too small.
  shell('settings put system font_scale 0.8');
  setFix(25.548889, 84.662596);
  launch();
  let page = await openPage();
  shot('home-small-font');

  // When its page starts, the WebView fetches fonts (Google Sans and an emoji font) from Play services' font
  // provider, and its stable connection to the provider used to linger for minutes: Android then ends the app
  // whenever Play services' process dies, as it did here twice. The app has the leftovers collected; the connection
  // must be gone within 20 seconds of the page opening.
  log('fonts, page open:', providerLinks().join(' | ') || '(none)', JSON.stringify(foreignFiles()));
  await untilUntied('page open', 20000);

  const bridge = await page.run(`
    const c = window.Capacitor || {};
    return {registerPlugin: typeof c.registerPlugin, plugins: Object.keys(c.Plugins || {}),
      reach: !!nativePlugin('BackgroundGeolocation') && !!nativePlugin('SafarBuffer'),
      status: await nativePlugin('SafarBuffer')?.status?.()};`);
  log('bridge:', JSON.stringify(bridge));
  check(bridge.plugins.includes('BackgroundGeolocation') && bridge.plugins.includes('SafarBuffer'), 'the app offers its native plugins to the page');
  check(bridge.reach, 'the page reaches the native plugins');
  check(bridge.status && typeof bridge.status.version !== 'undefined', 'the native side answers the page', JSON.stringify(bridge.status));

  // ---- The route comes first: the app opens on the route screen, and the clock and tracking wait for a route.
  const firstScreen = await page.run(`return {screens: [document.getElementById('route-screen').hidden, document.getElementById('main-screen').hidden], clock: document.getElementById('clock-card').getBoundingClientRect().height};`);
  check(firstScreen.screens[0] === false && firstScreen.screens[1] === true && firstScreen.clock === 0,
    'the app opens on the route screen, without the clock', JSON.stringify(firstScreen));
  shot('route-screen');

  // ---- A route, built in the app: the stations a link passes by are on it.
  await page.run(`
    document.getElementById('origin').value = 'PNBE';
    document.getElementById('destination').value = 'MGS';
    document.getElementById('find-route').click();`);
  let routeNames = [];
  for (let wait = 0; wait < 30 && !routeNames.length; wait++) {
    await sleep(1000);
    routeNames = await page.run(`return Array.from(document.querySelectorAll('#route-list li')).map(li => li.textContent.trim());`);
  }
  log('route:', routeNames.length, 'stations;', await page.run(`return document.getElementById('route-status').textContent;`));
  const typed = await page.run(`return [document.getElementById('origin').value, document.getElementById('destination').value];`);
  check(typed[0] === 'PATNA JN (PNBE)' && typed[1] === 'MUGHAL SARAI JN (MGS)', 'a typed code is shown with its station name once the route is built', typed.join(' / '));
  const afterRoute = await page.run(`return {screens: [document.getElementById('route-screen').hidden, document.getElementById('main-screen').hidden], note: document.getElementById('route-note').textContent};`);
  check(afterRoute.screens[0] === true && afterRoute.screens[1] === false, 'a found route opens the main screen', afterRoute.note);
  const place = code => routeNames.findIndex(name => name.endsWith(`(${code})`));
  for (const [before, code, after] of [['DNR', 'NEO', 'SDE'], ['JMIR', 'ARA', 'JGWL'], ['KCA', 'EOCM', 'MGS']])
    check(place(before) >= 0 && place(before) < place(code) && place(code) < place(after), `the Patna to Mughal Sarai route has ${code} in its place`);
  await page.run(`document.getElementById('route-list').scrollIntoView({block: 'start'});`);
  await sleep(800);
  shot('route');
  await page.run(`window.scrollTo(0, 0);`);
  await clockCheck(page, 'small-font');

  // ---- A journey: started in the app, it must be recorded natively, with the screen off as well.
  await page.run(`document.getElementById('start').click();`);
  await sleep(4000);
  for (let i = 0; i < 8; i++) { setFix(25.548889 + i * 0.0003, 84.662596, 80); await sleep(1500); }   // 33 m in 1.5 s
  const started = await page.run(`
    return {watcher: nativeWatcher && nativeWatcher.id, browserWatch: watchId, tracking, status: document.getElementById('status').textContent,
      now: document.getElementById('now').textContent, last: last && last.t, lastFixTime, native: await fixBuffer?.status?.()};`);
  log('journey started:', JSON.stringify(started));
  check(started.tracking && started.watcher != null, 'starting a journey starts the native location watcher', String(started.watcher));
  check(started.native && started.native.fixes > 0, 'the native side receives location fixes', JSON.stringify(started.native));
  check(started.last != null, 'the page receives the fixes', started.status);
  const services = quiet(() => shell(`dumpsys activity services ${PACKAGE}`));
  check(/isForeground=true/.test(services), 'the location service runs in the foreground (what keeps Android from stopping it)');
  const notifications = quiet(() => shell('dumpsys notification --noredact'));
  check(notifications.includes(PACKAGE), 'the tracking notification is shown');
  shot('journey');

  checkProviderLinks('during the journey');
  await page.run(`window.e2eMark = 'before the screen went off';`);
  const pidBefore = shell(`pidof ${PACKAGE}`);
  quiet(() => adb('logcat', '-b', 'all', '-c'));
  const offStart = deviceTime();
  shell('input keyevent KEYCODE_SLEEP');
  for (let i = 0; i < 20; i++) { setFix(25.5513 + i * 0.0003, 84.662596, 60); await sleep(2000); }   // 33 m in 2 s
  setFix(25.5513 + 19 * 0.0003, 84.662596);   // and the train stops there (see "<station> is here")
  const power = quiet(() => shell('dumpsys power'));
  log('screen while off:', (power.match(/mWakefulness=\w+/) || ['?'])[0]);
  const offEnd = deviceTime();
  shell('input keyevent KEYCODE_WAKEUP');
  quiet(() => shell('wm dismiss-keyguard'));
  quiet(() => shell('input keyevent 82'));
  await sleep(4000);
  // The test's own connection to the page may not survive the screen going off; the app's state is what is
  // checked, so the app is brought to the front if it is not, and the page is opened afresh.
  if (!inFront()) { log('the app was not in front after the screen came on; bringing it back'); launch(); }
  page.close();
  page = await openPage();
  await sleep(5000);
  const samePage = await page.run(`return window.e2eMark === 'before the screen went off';`);
  const pidAfter = shell(`pidof ${PACKAGE}`);
  log('the same page as before the screen went off:', samePage, '| process', pidBefore, '->', pidAfter);
  if (!samePage) log('what Android did meanwhile:\n' + lifeEvents());
  const woke = await page.run(`
    const fixes = (await fixBuffer.drain({after: 0})).fixes.map(f => f.time);
    return {fixes, lastFixTime, last: last && last.t, visible: document.visibilityState, status: document.getElementById('status').textContent,
      now: document.getElementById('now').textContent, native: await fixBuffer.status()};`);
  const during = woke.fixes.filter(time => time > offStart + 3000 && time < offEnd - 1000);
  log('after the screen was off for', Math.round((offEnd - offStart) / 1000), 's:', during.length, 'fixes of that time;',
    JSON.stringify({...woke, fixes: woke.fixes.length}));
  check(/Asleep|Dozing/.test(power), 'the screen really was off');
  check(during.length >= 8, 'fixes kept arriving natively while the screen was off', `${during.length} in ${Math.round((offEnd - offStart) / 1000)} s`);
  check(woke.lastFixTime >= offEnd - 15000, 'the page caught up with the fixes it missed', `${woke.lastFixTime} against ${offEnd}`);
  shot('journey-after-screen-off');

  // The native side gives the page only the fixes it has not had: those after the time it asks for, in time
  // order, each once. (A time in milliseconds was once read as 0 there, so every 5 seconds the whole journey's
  // fixes were sent again.)
  const order = await page.run(`
    const all = (await fixBuffer.drain({after: 0})).fixes.map(f => f.time);
    const cut = all[Math.max(0, all.length - 5)];
    const later = (await fixBuffer.drain({after: cut})).fixes.map(f => f.time);
    return {count: all.length, ordered: all.every((t, i) => !i || t > all[i - 1]), cut, later};`);
  log('native fixes:', JSON.stringify(order));
  check(order.count > 5 && order.ordered, 'the native fixes are kept in time order, each once', `${order.count} fixes`);
  check(order.later.length > 0 && order.later.length < order.count && order.later.every(t => t > order.cut),
    'the native side gives only the fixes after the time asked for', `${order.later.length} of ${order.count}`);

  // ---- "<station> is here" while the train stands (the phone has stayed at its last place): the station named goes
  // where the phone is, and Undo puts it back, so the rest of the run keeps the list's location.
  let hereNamed = null;
  for (let i = 0; i < 20 && !hereNamed; i++) {
    hereNamed = await page.run(`return document.getElementById('here-row').hidden ? null : document.getElementById('here-button').textContent;`);
    if (!hereNamed) await sleep(2000);
  }
  check(hereNamed != null, 'standing, the app offers to put the station named where the phone is', String(hereNamed));
  if (hereNamed) {
    await page.run(`document.getElementById('here-button').scrollIntoView({block: 'center'});`);
    await sleep(300);
    await tap(page, '#here-button');
    const hereSet = await page.run(`const kept = JSON.parse(localStorage.getItem('safar-station-places') || '{}'), ids = Object.keys(kept);
      const p = latestPosition && latestPosition.coords, place = ids.length === 1 ? kept[ids[0]] : null;
      return {said: document.getElementById('here-status').textContent, ids,
        off: place && p ? Math.round(dist(place.lat, place.lon, p.latitude, p.longitude)) : null};`);
    check(/ is now here \(±\d+ m\)\.$/.test(hereSet.said) && hereSet.ids.length === 1 && hereSet.off != null && hereSet.off <= 30,
      '"<station> is here" puts the station where the phone is', JSON.stringify(hereSet));
    shot('station-here');
    await tap(page, '#here-undo');
    const hereUndone = await page.run(`return {said: document.getElementById('here-status').textContent, kept: localStorage.getItem('safar-station-places')};`);
    check(/ is back where it was\.$/.test(hereUndone.said) && hereUndone.kept === '{}', 'Undo puts the station back', JSON.stringify(hereUndone));
  }

  // ---- A remark while the train stands: the dropdown under the stop opens its list (made in the page, so a tap on it
  // is checked here as a finger's), and a remark chosen from it is kept, to go to the stop's halt once that is
  // written; the CSV is checked for it at the end.
  let remarkShown = false, remarkChosen = null;
  for (let i = 0; i < 15 && !remarkShown; i++) {
    remarkShown = await page.run(`return !document.getElementById('stop-remark').hidden;`);
    if (!remarkShown) await sleep(2000);
  }
  check(remarkShown, 'standing, the stop has its remark dropdown');
  if (remarkShown) {
    await page.run(`document.getElementById('stop-remark').scrollIntoView({block: 'start'});`);
    await sleep(300);
    await tap(page, '#stop-remark-pick');
    const listOpen = await page.run(`return !document.getElementById('stop-remark-menu').hidden;`);
    shot('remark-list');
    await tap(page, '#stop-remark-menu button:nth-child(3)');
    remarkChosen = {listOpen, ...await page.run(`return {shown: document.getElementById('stop-remark-now').textContent,
      closed: document.getElementById('stop-remark-menu').hidden, kept: remarkAt(stopRemarkAt)};`)};
    check(remarkChosen.listOpen && remarkChosen.shown === 'Home Signal ON' && remarkChosen.closed && remarkChosen.kept === 'Home Signal ON',
      'the remark dropdown opens its list and keeps the remark chosen', JSON.stringify(remarkChosen));
    shot('remark-chosen');
  }

  // ---- The page's own process (the WebView's renderer) ends during the journey with the screen off, as Android
  // may end it then. The app must go on: the screen is made again, its page takes the journey up again, the fixes
  // of the time between reach it from the native list, and the old page's location watcher does not linger.
  await page.run(`window.e2eMark = 'before the page process ended';`);
  const pidBeforeCrash = shell(`pidof ${PACKAGE}`);
  quiet(() => adb('logcat', '-b', 'all', '-c'));
  const crashFrom = deviceTime();
  shell('input keyevent KEYCODE_SLEEP');
  for (let i = 0; i < 2; i++) { setFix(25.5573 + i * 0.0003, 84.662596, 60); await sleep(2000); }
  const crashAnswer = page.send('Page.crash').then(() => 'answered', e => e.message);
  await sleep(1500);
  log('Page.crash with the screen off:', await Promise.race([crashAnswer, sleep(10).then(() => 'no answer yet')]));
  page.close();
  for (let i = 2; i < 17; i++) { setFix(25.5573 + i * 0.0003, 84.662596, 60); await sleep(2000); }
  const crashTo = deviceTime();
  shell('input keyevent KEYCODE_WAKEUP');
  quiet(() => shell('wm dismiss-keyguard'));
  quiet(() => shell('input keyevent 82'));
  await sleep(4000);
  if (!inFront()) { log('the app was not in front after the screen came on; bringing it back'); launch(); }
  page = await openPage();
  await sleep(6000);
  const pidAfterCrash = shell(`pidof ${PACKAGE}`);
  const recovered = await page.run(`
    return {mark: window.e2eMark || null, tracking, watcher: nativeWatcher && nativeWatcher.id, lastFixTime,
      status: document.getElementById('status').textContent, native: await fixBuffer?.status?.(),
      times: fixBuffer ? (await fixBuffer.drain({after: 0})).fixes.map(f => f.time) : []};`);
  log("after the page's process ended:", JSON.stringify({...recovered, times: recovered.times.length}), '| process', pidBeforeCrash, '->', pidAfterCrash);
  log('what Android did meanwhile:\n' + lifeEvents());
  const meanwhile = recovered.times.filter(time => time > crashFrom + 4000 && time < crashTo - 1000);
  check(pidAfterCrash === pidBeforeCrash, "the app goes on when the page's process ends", `${pidBeforeCrash} -> ${pidAfterCrash}`);
  check(recovered.mark == null && recovered.tracking && recovered.watcher != null, 'the page is made again and takes the journey up again', recovered.status);
  check(meanwhile.length >= 5, 'fixes were kept natively while the page was gone', `${meanwhile.length} in ${Math.round((crashTo - crashFrom) / 1000)} s`);
  check(recovered.lastFixTime >= crashTo - 15000, 'the new page has the fixes of the time between', `${recovered.lastFixTime} against ${crashTo}`);
  shot('journey-after-page-process-ended');

  await untilUntied('after the page was made again', 20000);
  await page.run(`document.getElementById('stop').click();`);
  await sleep(2500);
  const stopped = await page.run(`return {watcher: nativeWatcher, tracking};`);
  check(!stopped.tracking && stopped.watcher == null, 'Stop ends the native watcher');
  check(!/isForeground=true/.test(quiet(() => shell(`dumpsys activity services ${PACKAGE}`))), 'Stop takes the tracking notification away');

  // ---- Speed monitoring: the journey's speed (screen off and page gone too) was recorded in 10-second windows, and
  // the "Speed" part shows its top and draws it.
  const speedSeen = await page.run(`const card = document.getElementById('speed-card'); card.open = true; card.scrollIntoView({block: 'start'});
    const record = JSON.parse(localStorage.getItem('safar-speed') || '[]');
    return {windows: record.length, top: Math.max(0, ...record.map(s => s[1])), summary: document.getElementById('speed-summary').textContent,
      lines: (document.getElementById('speed-graph').innerHTML.match(/<polyline /g) || []).length,
      notes: Array.from(document.getElementById('speed-notes').children).map(line => line.textContent)};`);
  log('speed record:', JSON.stringify(speedSeen));
  await sleep(800);
  shot('speed-record');
  check(speedSeen.windows >= 10 && speedSeen.top >= 5, "the journey's speed is recorded", `${speedSeen.windows} windows, top ${speedSeen.top} km/h`);
  check(speedSeen.summary.startsWith(`Speed: top ${speedSeen.top} km/h`) && speedSeen.lines >= 1 && /^Top speed: /.test(speedSeen.notes[0] || ''),
    'the Speed part shows the top speed and draws the journey', JSON.stringify(speedSeen));

  // ---- CSV download: the journey log ends up in the phone's Download folder. (Android's WebView has no downloads,
  // so the page's own download link did nothing in the app.)
  quiet(() => shell('rm -f /sdcard/Download/train-log-*.csv'));
  await page.run(`document.getElementById('csv').scrollIntoView({block: 'center'});`);
  await sleep(600);
  await tap(page, '#csv');
  let csvFiles = [];
  for (let wait = 0; wait < 10 && !csvFiles.length; wait++) {
    await sleep(1000);
    csvFiles = quiet(() => shell('ls /sdcard/Download')).split(/\s+/).filter(name => /^train-log-.*\.csv$/.test(name));
  }
  const csvNote = await page.run(`return document.getElementById('csv-status').textContent;`);
  check(csvFiles.length === 1, "CSV download saves the log in the phone's Download folder", csvFiles.join(', ') || 'nothing there');
  // The train details first (nothing filled in yet: their names, with empty cells), in three tables side by side: the
  // train's in two, ten rows, and the crew's in the third, a line of names and one of empty cells for the Loco Pilot,
  // the Assistant Loco Pilot, the Previous Guard and the radio in turn; an empty line; then the log, a line of its
  // column names and a row for each entry. The halt where the train stood has the remark chosen from the dropdown.
  const csvLines = csvFiles.length ? quiet(() => shell(`cat /sdcard/Download/${csvFiles[0]}`)).replace(/\r/g, '').replace(/\n+$/, '').split('\n') : [];
  const csvLogHead = 'Station,Station Code,Halt/Pass,Arrival,Departure,Passing speed (km/h),Top speed on the way (km/h),Remark';
  const logAt = csvLines.indexOf(csvLogHead);
  const csvTop = logAt < 0 ? csvLines : csvLines.slice(0, logAt), csvRows = logAt < 0 ? [] : csvLines.slice(logAt + 1);
  const emptyDetails = [
    'Date,,,Commodity,,,Loco Pilot Name,Loco Pilot H/Q,Loco Pilot ID,LP CUG',
    'Train No,,,Ex,,,,,,',
    'Engine No,,,Tonnage (T),,,Assistant Loco Pilot Name,Assistant Loco Pilot H/Q,Assistant Loco Pilot ID,ALP CUG',
    'Loco Shed,,,BP percentage,,,,,,',
    'Loco Due,,,BMBS,,,Previous Guard Name,Previous Guard H/Q,Previous Guard ID',
    'OPRS/BPC No,,,BP Type,,,,,',
    'BPC Issued From,,,Speed,,,VHF',
    'Issue Date,,,GDR,,,',
    'Validity,,,Last Vehicle,',
    'Load,,,Sign ON,', ''];
  check(JSON.stringify(csvTop) === JSON.stringify(emptyDetails) && csvRows.length > 0,
    'the saved CSV has the train details at its top (three tables side by side), then the journey log',
    csvRows[0] || csvLines.slice(0, 12).join(' / '));
  // The log in order of time, by each row's Arrival (a station passed: its Departure).
  const rowTimes = csvRows.map(row => /,(?:halt|pass),([^,]*),([^,]*),/.exec(row)).map(times => times && (times[1] || times[2]));
  check(rowTimes.every(Boolean) && rowTimes.join() === rowTimes.slice().sort().join(), "the CSV's rows are in order of time", rowTimes.join(' | '));
  // A station passed: its time under Departure, and no Arrival.
  const passRows = csvRows.filter(row => /,pass,/.test(row));
  if (passRows.length) check(passRows.every(row => /,pass,,\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2},/.test(row)),
    'a station passed has its time under Departure in the CSV', passRows.join(' | '));
  else log('no station was passed on the way, so no pass row to check in the CSV');
  if (remarkChosen) check(csvRows.some(row => /,halt,/.test(row) && row.endsWith(',"Home Signal ON"')), 'the remark chosen is in the CSV, with its halt',
    csvRows.filter(row => /,halt,/.test(row)).join(' | ') || 'no halt');
  check(csvFiles.length === 1 && csvNote === `Saved to Download: ${csvFiles[0]}`, 'the app says where the CSV went', csvNote);
  shot('csv-saved');
  // ---- PDF download: the same, as a PDF (its text in the PDF's own Helvetica, so it can be read here as it is).
  quiet(() => shell('rm -f /sdcard/Download/train-log-*.pdf'));
  await page.run(`document.getElementById('pdf').scrollIntoView({block: 'center'});`);
  await sleep(600);
  await tap(page, '#pdf');
  let pdfFiles = [];
  for (let wait = 0; wait < 10 && !pdfFiles.length; wait++) {
    await sleep(1000);
    pdfFiles = quiet(() => shell('ls /sdcard/Download')).split(/\s+/).filter(name => /^train-log-.*\.pdf$/.test(name));
  }
  const pdfNote = await page.run(`return document.getElementById('csv-status').textContent;`);
  check(pdfFiles.length === 1 && pdfNote === `Saved to Download: ${pdfFiles[0]}`, "PDF download saves the log as a PDF in the phone's Download folder, and says so",
    `${pdfFiles.join(', ') || 'nothing there'}; ${pdfNote}`);
  const pdfText = pdfFiles.length ? quiet(() => shell(`cat /sdcard/Download/${pdfFiles[0]}`)) : '';
  const pdfWrites = [...pdfText.matchAll(/\(((?:[^\\()]|\\.)*)\) Tj/g)].map(m => m[1]);
  check(pdfText.startsWith('%PDF-1.4') && /%%EOF\s*$/.test(pdfText) && pdfWrites[0] === 'Train log' && pdfWrites.includes('Journey log') &&
    pdfWrites.includes('Loco Pilot Name') && (!remarkChosen || pdfWrites.includes('Home Signal ON')),
    'the saved PDF has the train details, then the journey log (with the remark chosen)', pdfWrites.slice(0, 8).join(' | ') || pdfText.slice(0, 60));
  page.close();

  // ---- The same clock at the phone's ordinary font size.
  shell(`am force-stop ${PACKAGE}`);
  shell('settings put system font_scale 1.0');
  await sleep(1500);
  launch();
  page = await openPage();
  await clockCheck(page, 'normal-font');
  await clockSizesCheck(page);

  // ---- Clearing the log starts over from the route screen, with empty boxes; the journey goes to Log history.
  const loggedBefore = await page.run(`const before = JSON.parse(localStorage.getItem('trainlog') || '[]').length;
    window.confirm = () => true; document.getElementById('clear').click(); return before;`);
  await sleep(800);
  const cleared = await page.run(`return {screens: [document.getElementById('route-screen').hidden, document.getElementById('main-screen').hidden], origin: document.getElementById('origin').value,
    entries: document.getElementById('log').children.length, saved: localStorage.getItem('safar-route'), speed: localStorage.getItem('safar-speed'),
    summary: document.getElementById('speed-summary').textContent};`);
  check(cleared.screens[0] === false && cleared.screens[1] === true && cleared.origin === '' && cleared.entries === 0 && cleared.saved === null,
    'Clear log goes back to the route screen, with empty boxes', JSON.stringify(cleared));
  check(cleared.speed === null && cleared.summary === 'Speed: no record yet', 'Clear log clears the speed record too', JSON.stringify([cleared.speed, cleared.summary]));
  shot('route-screen-after-clear');

  // ---- Log history, from the menu: the journey just cleared is there whole, a card with its entries and its log (seen
  // with a tap), and its CSV download saves it as it was (the train details at its top, then its whole log), named for
  // when the journey began. Back returns to the route screen.
  await tap(page, '#menu-open');
  await sleep(700);
  await tap(page, '#menu-history');
  await sleep(700);
  const historySeen = await page.run(`const kept = JSON.parse(localStorage.getItem('safar-log-history') || '[]');
    const cards = document.querySelectorAll('#history-list .journey');
    return {page: !document.getElementById('page-history').hidden, kept: kept.length, rows: kept[0] ? kept[0].rows.length : 0,
      cards: cards.length, line: cards[0] ? cards[0].children[1].textContent : '',
      name: kept[0] ? logFileName('csv', new Date(journeyStart(kept[0]))) : ''};`);
  check(historySeen.page && loggedBefore > 0 && historySeen.kept === 1 && historySeen.rows === loggedBefore && historySeen.cards === 1 &&
    historySeen.line.endsWith(`${loggedBefore} ${loggedBefore === 1 ? 'entry' : 'entries'}`),
    'Clear log keeps the whole journey in Log history, shown there from the menu', JSON.stringify([loggedBefore, historySeen]));
  await page.run(`const card = document.querySelector('#history-list .journey');
    if (card) { card.querySelector('details').open = true; card.scrollIntoView({block: 'start'}); }`);
  await sleep(800);
  shot('log-history');
  quiet(() => shell('rm -f /sdcard/Download/train-log-*.csv'));
  if (historySeen.cards) {
    await page.run(`document.querySelector('#history-list .journey .buttons button').scrollIntoView({block: 'center'});`);
    await sleep(600);
    await tap(page, '#history-list .journey .buttons button');
  }
  let keptFiles = [];
  for (let wait = 0; wait < 10 && !keptFiles.length; wait++) {
    await sleep(1000);
    keptFiles = quiet(() => shell('ls -1 /sdcard/Download')).split('\n').map(name => name.trim()).filter(name => /^train-log-.*\.csv$/.test(name));
  }
  // (Android adds a number to the name when it is taken: the CSV saved from the main screen may have had this name.)
  const keptNote = await page.run(`const card = document.querySelector('#history-list .journey'); return card ? card.lastChild.textContent : '';`);
  check(keptFiles.length === 1 && historySeen.name && keptFiles[0].startsWith(historySeen.name.replace(/\.csv$/, '')) &&
    keptNote === `Saved to Download: ${keptFiles[0]}`,
    "Log history's CSV download saves the journey kept in the Download folder, named for when it began, and says so",
    `${keptFiles.join(', ') || 'nothing there'}; ${keptNote}`);
  const keptLines = keptFiles.length ? quiet(() => shell(`cat "/sdcard/Download/${keptFiles[0]}"`)).replace(/\r/g, '').replace(/\n+$/, '').split('\n') : [];
  const keptAt = keptLines.indexOf(csvLogHead);
  check(keptAt >= 0 && JSON.stringify(keptLines.slice(0, keptAt)) === JSON.stringify(emptyDetails) && keptLines.length - keptAt - 1 === loggedBefore &&
    keptLines[keptAt + 1] === csvRows[0], "the CSV from Log history has the journey's train details, then its whole log",
    `${keptLines.length - keptAt - 1} rows; ${keptLines[keptAt + 1] || keptLines.slice(0, 12).join(' / ')}`);
  shot('log-history-csv');
  await tap(page, '#back-history');
  await sleep(700);
  check(await page.run(`return document.getElementById('page-history').hidden && !document.getElementById('route-screen').hidden;`),
    'Back from Log history returns to the route screen');

  // ---- A station of the user's own, at the phone's location, and a route made by hand with it: both stay on the
  // phone, and the route comes back with the app. They are on their own page, opened from the route screen.
  await tap(page, '#mine-open');
  await sleep(800);
  check(await page.run(`return !document.getElementById('page-mine').hidden && document.getElementById('route-screen').hidden;`),
    'the route screen opens My stations and routes');
  await page.run(`const card = document.getElementById('mine-card'); card.open = true; card.scrollIntoView({block: 'start'});`);
  await sleep(800);
  await tap(page, '#mine-here');
  let herePlace = '';
  for (let wait = 0; wait < 20 && !herePlace; wait++) {
    setFix(25.58, 84.9);
    await sleep(1000);
    herePlace = await page.run(`return document.getElementById('mine-place').value;`);
  }
  const hereSaid = await page.run(`return document.getElementById('mine-status').textContent;`);
  // The emulator gives the place back a little off its own numbers (25.579998 for 25.58).
  const [hereLat, hereLon] = herePlace.split(',').map(Number);
  check(Math.abs(hereLat - 25.58) < 0.0005 && Math.abs(hereLon - 84.9) < 0.0005, "Use my location puts the phone's position in the Location box",
    `${herePlace} | ${hereSaid}`);
  await page.run(`
    document.getElementById('mine-name').value = 'E2E Halt';
    document.getElementById('mine-code').value = 'eeh';
    if (!document.getElementById('mine-place').value) document.getElementById('mine-place').value = '25.58, 84.9';`);
  await tap(page, '#mine-save');
  await sleep(500);
  const added = await page.run(`return {said: document.getElementById('mine-status').textContent, kept: JSON.parse(localStorage.getItem('safar-my-stations') || '[]'),
    rows: Array.from(document.querySelectorAll('#mine-list li span')).map(span => span.textContent)};`);
  log('station added:', JSON.stringify(added));
  check(added.kept.length === 1 && added.kept[0].code === 'EEH' && /^Saved: E2E Halt \(EEH\) at 25\.58/.test(added.said) && added.rows.length === 1,
    'a station is added with its location and listed', added.said);
  shot('station-added');
  await page.run(`const card = document.getElementById('hand-card'); card.open = true; card.scrollIntoView({block: 'start'});`);
  for (const code of ['PNBE', 'ARA', 'EEH'])
    await page.run(`const box = document.getElementById('hand-station'); box.value = '${code}'; box.dispatchEvent(new Event('input'));
      document.getElementById('hand-station-options').firstElementChild.click(); document.getElementById('hand-add').click();`);
  const handNames = await page.run(`return Array.from(document.querySelectorAll('#hand-list li span')).map(span => span.textContent);`);
  check(handNames.length === 3 && handNames[0].endsWith('(PNBE)') && handNames[1] === 'E2E Halt (EEH)' && handNames[2].endsWith('(ARA)'),
    'a station added to a route by hand goes in its place along it', handNames.join(' / '));
  await page.run(`document.getElementById('hand-name').value = 'E2E route'; document.getElementById('hand-use').scrollIntoView({block: 'center'});`);
  await sleep(600);
  shot('route-by-hand');
  await tap(page, '#hand-use');
  await sleep(1000);
  const byHand = await page.run(`return {screens: [document.getElementById('route-screen').hidden, document.getElementById('main-screen').hidden],
    rows: Array.from(document.querySelectorAll('#route-list li')).map(li => li.textContent.trim()), note: document.getElementById('route-note').textContent};`);
  check(byHand.screens[0] === true && byHand.screens[1] === false && byHand.rows.length === 3 && byHand.rows[1] === 'E2E Halt (EEH)',
    'Use this route makes the route by hand the route in use', byHand.note);
  page.close();
  shell(`am force-stop ${PACKAGE}`);
  await sleep(1500);
  launch();
  page = await openPage();
  await sleep(3000);
  const reopened = await page.run(`return {rows: Array.from(document.querySelectorAll('#route-list li')).map(li => li.textContent.trim()),
    mine: Array.from(document.querySelectorAll('#mine-list li span')).map(span => span.textContent),
    routes: Array.from(document.querySelectorAll('#my-routes li span')).map(span => span.textContent)};`);
  log('after the app was opened again:', JSON.stringify(reopened));
  check(reopened.rows[1] === 'E2E Halt (EEH)' && reopened.mine.length === 1 && reopened.routes[0] === 'E2E route · 3 stations',
    'the station, the route by hand and My routes are there after the app is opened again', JSON.stringify(reopened));

  // ---- The menu: each page opens over the screen and Back returns to it. Goods is chosen in Settings (and shows by
  // Start), a theme changes the app's colours, the profile is kept, and Update and About show the version (a test
  // build does not update itself).
  const openFromMenu = async name => {
    await tap(page, '#menu-open');
    await sleep(700);
    await tap(page, '#menu-' + name);
    await sleep(700);
  };
  await tap(page, '#menu-open');
  await sleep(700);
  const menuShown = await page.run(`const menu = document.getElementById('menu'); return !menu.hidden && menu.getBoundingClientRect().width > 100;`);
  check(menuShown, 'the ☰ button opens the menu');
  shot('menu');
  await tap(page, '#menu-settings');
  await sleep(700);
  await tap(page, '#set-goods');
  await sleep(400);
  const goodsChosen = await page.run(`return {kept: localStorage.getItem('safar-train'), byStart: document.getElementById('train-goods').className,
    page: !document.getElementById('page-settings').hidden, menu: document.getElementById('menu').hidden};`);
  check(goodsChosen.kept === 'goods' && goodsChosen.byStart === 'on' && goodsChosen.page && goodsChosen.menu, 'Settings: a goods train, shown by Start too',
    JSON.stringify(goodsChosen));
  // The journey stops by itself at the destination, as it comes; a finger turns that off, and on again.
  const endSwitch = async () => page.run(`return {on: document.getElementById('stop-at-end').checked, kept: localStorage.getItem('safar-stop-at-end')};`);
  const endFirst = await endSwitch();
  await page.run(`document.getElementById('stop-at-end').scrollIntoView({block: 'center'});`);
  await sleep(300);
  await tap(page, '#stop-at-end');
  await sleep(300);
  const endOff = await endSwitch();
  await tap(page, '#stop-at-end');
  await sleep(300);
  const endOn = await endSwitch();
  check(endFirst.on && !endOff.on && endOff.kept === 'off' && endOn.on && endOn.kept === 'on',
    'Settings: "Stop by itself at the destination" is on, and a finger turns it off and on', JSON.stringify([endFirst, endOff, endOn]));
  await page.run(`window.scrollTo(0, 0);`);
  shot('settings');
  await tap(page, '#back-settings');
  await sleep(500);
  await openFromMenu('theme');
  await page.run(`document.getElementById('theme-list').children[1].click();`);
  await sleep(500);
  const lightColour = await page.run(`return getComputedStyle(document.body).backgroundColor;`);
  check(lightColour === 'rgb(241, 245, 249)', 'a theme changes the colours of the app', lightColour);
  const dialNumber = await page.run(`return getComputedStyle(document.getElementById('speed')).color;`);
  check(dialNumber === 'rgb(226, 232, 240)', 'the speed dial keeps its light number on its dark face in a light theme', dialNumber);
  shot('theme-light');
  await page.run(`document.getElementById('theme-list').children[0].click();`);
  await tap(page, '#back-theme');
  await sleep(500);
  await openFromMenu('profile');
  await page.run(`document.getElementById('profile-name').value = 'Test Driver'; document.getElementById('profile-mobile').value = '+91 98765 43210';
    document.getElementById('profile-email').value = 'driver@example.com';`);
  await tap(page, '#profile-save');
  await sleep(400);
  const profileKept = await page.run(`return {said: document.getElementById('profile-status').textContent, kept: localStorage.getItem('safar-profile')};`);
  check(profileKept.said === 'Saved on this phone.' && JSON.parse(profileKept.kept || '{}').mobile === '9876543210', 'the profile is kept on the phone',
    JSON.stringify(profileKept));
  await tap(page, '#back-profile');
  await sleep(500);
  // Train details: a box is kept on the phone as it is filled in.
  await openFromMenu('train');
  await page.run(`const box = document.getElementById('td-trainno'); box.value = 'E2E 123'; box.dispatchEvent(new Event('input'));`);
  await sleep(400);
  const trainKept = await page.run(`return {said: document.getElementById('td-status').textContent, kept: localStorage.getItem('safar-train-details'),
    page: !document.getElementById('page-train').hidden};`);
  check(trainKept.page && trainKept.said === 'Saved on this phone.' && JSON.parse(trainKept.kept || '{}').trainno === 'E2E 123',
    'Train details are kept on the phone', JSON.stringify(trainKept));
  shot('train-details');
  // GDR: its date, and its place picked from IR's list of stations and sidings, which comes with the app and is
  // fetched from it as the box is first used: typed in, the list shows under the box, and a finger on a place puts it
  // in the box; both are kept.
  await page.run(`const date = document.getElementById('td-gdrdate'); date.value = '2026-12-14'; date.dispatchEvent(new Event('input'));
    const box = document.getElementById('td-gdr'); box.value = 'DDU'; box.dispatchEvent(new Event('input')); return true;`);
  let gdrPlaces = [];
  for (let wait = 0; wait < 20 && !gdrPlaces.length; wait++) {
    await sleep(500);
    gdrPlaces = await page.run(`return Array.from(document.getElementById('td-gdr-options').children).map(option => option.textContent);`);
  }
  check(gdrPlaces[0] === 'PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR', "GDR lists IR's stations and sidings for what is typed",
    gdrPlaces.slice(0, 3).join(' | ') || 'no list');
  await page.run(`document.getElementById('td-gdr').scrollIntoView({block: 'start'}); return true;`);
  await settledShot('gdr-list');
  if (gdrPlaces.length) await tap(page, '#td-gdr-options > button');
  // The box shows the place whole, its zone too, on more lines than a box of one line has (none of it hidden).
  const gdrKept = await page.run(`const kept = JSON.parse(localStorage.getItem('safar-train-details') || '{}');
    const box = document.getElementById('td-gdr'), one = document.getElementById('td-last');
    return {box: box.value, list: document.getElementById('td-gdr-options').children.length, date: kept.gdrdate,
      place: kept.gdr, tall: [box.offsetHeight, box.scrollHeight, box.clientHeight, one.offsetHeight]};`);
  const [gdrTall, gdrWords, gdrInside, oneLine] = gdrKept.tall;
  check(gdrKept.box === 'PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR' && gdrKept.list === 0 && gdrKept.date === '2026-12-14' && gdrKept.place === gdrKept.box
    && gdrWords <= gdrInside + 1 && gdrTall > oneLine + 8,
    'a finger on a place puts it in the GDR box, whole, and the GDR is kept', JSON.stringify(gdrKept));
  await settledShot('gdr-picked');
  // Ex: a station or a siding from the same list, in a list of its own under its box (no date).
  await page.run(`const box = document.getElementById('td-ex'); box.value = 'KUR'; box.dispatchEvent(new Event('input')); return true;`);
  let exPlaces = [];
  for (let wait = 0; wait < 20 && !exPlaces.length; wait++) {
    await sleep(500);
    exPlaces = await page.run(`return Array.from(document.getElementById('td-ex-options').children).map(option => option.textContent);`);
  }
  check(exPlaces[0] === 'KHURDA ROAD JN. (KUR), ECoR', "Ex lists IR's stations and sidings for what is typed", exPlaces.slice(0, 3).join(' | ') || 'no list');
  await page.run(`document.getElementById('td-ex').scrollIntoView({block: 'center'}); return true;`);
  if (exPlaces.length) await tap(page, '#td-ex-options > button');
  const exKept = await page.run(`const kept = JSON.parse(localStorage.getItem('safar-train-details') || '{}');
    return {box: document.getElementById('td-ex').value, list: document.getElementById('td-ex-options').children.length, place: kept.ex,
      gdr: kept.gdr};`);
  check(exKept.box === 'KHURDA ROAD JN. (KUR), ECoR' && exKept.list === 0 && exKept.place === exKept.box && exKept.gdr === gdrKept.place,
    'a finger on a place puts it in the Ex box, and Ex is kept (the GDR as it was)', JSON.stringify(exKept));
  await settledShot('ex-picked');
  await page.run(`window.scrollTo(0, 0); return true;`);
  // Scan BPC, in the app only: the BPC reader (ML Kit, which the debug build carries) reads the made-up BPC drawn in
  // the page, its square code too, and the page makes the train details out of it; they are listed with a tick each,
  // and "Fill in" fills the ticked boxes, marked. (Google's scanner, which takes the picture, is tried at the end.)
  const bpcOffered = await page.run(`return !document.getElementById('bpc-card').hidden;`);
  check(bpcOffered, 'Train details offers "Scan BPC" in the app');
  await page.run(`window.bpcSample = null;
    nativePlugin('SafarScan').read({image: (() => { ${BPC_SAMPLE} })()})
      .then(read => { window.bpcSample = {read}; }, e => { window.bpcSample = {error: (e.code || '') + ' ' + e.message}; });
    return true;`);
  for (let wait = 0; wait < 120 && !await page.run(`return !!window.bpcSample;`); wait++) await sleep(1000);
  // Reading is hard work for the emulator: the home screen hung through it once ("Pixel Launcher isn't responding").
  closeHungDialogs();
  const sample = await page.run(`const s = window.bpcSample;
    return s && s.read ? {found: readBpc(s.read), rows: bpcRows(s.read).map(r => r.text), read: {width: s.read.width, height: s.read.height,
      lines: s.read.lines.map(({text, box, corners}) => ({text, box, corners})), codes: s.read.codes}} : s;`);
  check(!!sample?.read, 'the BPC reader reads a page on the phone', sample ? sample.error : 'no answer in 2 minutes');
  if (sample?.read) {
    // What ML Kit read, as the page gets it: for the page's own tests.
    log('BPC sample as read:', JSON.stringify(sample.read));
    log('BPC sample in rows:', sample.rows.join(' / '));
    check(sample.read.codes.some(code => code.format === 'datamatrix' && code.value === BPC_FOUND.bpc), "the BPC reader reads the BPC's square code",
      JSON.stringify(sample.read.codes));
    const wrong = Object.keys({...BPC_FOUND, ...sample.found}).filter(key => sample.found[key] !== BPC_FOUND[key])
      .map(key => `${key}: ${sample.found[key]} (not ${BPC_FOUND[key]})`);
    check(!wrong.length, 'Scan BPC makes the train details out of what the reader read', wrong.join('; '));
    await page.run(`bpcScan.show(readBpc(window.bpcSample.read)); document.getElementById('bpc-card').scrollIntoView({block: 'start'}); return true;`);
    await settledShot('bpc-review');
    await page.run(`document.getElementById('bpc-fill').scrollIntoView({block: 'center'}); return true;`);
    await tap(page, '#bpc-fill');
    const filled = await page.run(`const box = key => [document.getElementById('td-' + key).value, document.getElementById('td-' + key).className];
      return {said: document.getElementById('bpc-status').textContent, review: document.getElementById('bpc-review').hidden,
        bpc: box('bpc'), issued: box('issued'), last: box('last'), trainno: box('trainno'), validity: box('validity'), bp: box('bp'), bmbs: box('bmbs'),
        kept: JSON.parse(localStorage.getItem('safar-train-details') || '{}').bpc};`);
    check(filled.review && /^Filled in \d+ boxes from the BPC/.test(filled.said) && filled.bpc.join() === `${BPC_FOUND.bpc},from-bpc` &&
      filled.issued[0] === BPC_FOUND.issued && filled.last[0] === BPC_FOUND.last && filled.trainno.join() === 'E2E 123,' &&
      filled.validity[0] === BPC_FOUND.validity && filled.bp[0] === BPC_FOUND.bp && filled.bmbs[0] === BPC_FOUND.bmbs &&
      filled.kept === BPC_FOUND.bpc, '"Fill in" fills the ticked boxes from the BPC, marked, and keeps them', JSON.stringify(filled));
    await page.run(`document.getElementById('td-bpc').scrollIntoView({block: 'center'}); return true;`);
    await settledShot('bpc-filled');
    // Validity is a date box as Issue Date is, and the shares have their % in the box, after the number.
    const units = await page.run(`const near = (box, unit) => { const b = box.getBoundingClientRect(), u = unit.getBoundingClientRect();
        return u.left > b.left + 40 && u.right <= b.right && u.top >= b.top && u.bottom <= b.bottom; };
      return ['bp', 'bmbs', 'speed'].map(key => { const box = document.getElementById('td-' + key), unit = box.nextElementSibling;
        return [key, unit && unit.textContent, !!unit && near(box, unit)]; }).concat([[document.getElementById('td-validity').type]]);`);
    check(JSON.stringify(units) === '[["bp","%",true],["bmbs","%",true],["speed","kmph",true],["date"]]',
      'BP percentage and BMBS show % in their boxes, Speed kmph, and Validity is a date', JSON.stringify(units));
    await page.run(`document.getElementById('td-validity').scrollIntoView({block: 'start'}); return true;`);
    await settledShot('units');
  }
  // Scan LP/ALP, in the app only: the reader reads the made-up CMS sign-on screen drawn in the page, and the page makes
  // the Loco Pilot's and the Assistant Loco Pilot's details out of it; they are listed with a tick each, and "Fill in"
  // fills their boxes, marked.
  const crewOffered = await page.run(`return !document.getElementById('crew-card').hidden;`);
  check(crewOffered, 'Train details offers "Scan LP/ALP" in the app');
  await page.run(`window.crewSample = null;
    nativePlugin('SafarScan').read({image: (() => { ${CREW_SAMPLE} })()})
      .then(read => { window.crewSample = {read}; }, e => { window.crewSample = {error: (e.code || '') + ' ' + e.message}; });
    return true;`);
  for (let wait = 0; wait < 120 && !await page.run(`return !!window.crewSample;`); wait++) await sleep(1000);
  closeHungDialogs();
  const crewRead = await page.run(`const s = window.crewSample;
    return s && s.read ? {found: readCrew(s.read), rows: bpcRows(s.read).map(r => r.text)} : s;`);
  check(!!crewRead?.found, 'the reader reads a CMS sign-on screen on the phone', crewRead ? crewRead.error : 'no answer in 2 minutes');
  if (crewRead?.found) {
    // What ML Kit read, as the page gets it: for the page's own tests.
    log('CMS sample in rows:', crewRead.rows.join(' / '));
    const wrong = Object.keys({...CREW_FOUND, ...crewRead.found}).filter(key => crewRead.found[key] !== CREW_FOUND[key])
      .map(key => `${key}: ${crewRead.found[key]} (not ${CREW_FOUND[key]})`);
    check(!wrong.length, 'Scan LP/ALP makes the crew details out of what the reader read', wrong.join('; '));
    await page.run(`crewScan.show(readCrew(window.crewSample.read)); document.getElementById('crew-card').scrollIntoView({block: 'start'}); return true;`);
    await settledShot('crew-review');
    await page.run(`document.getElementById('crew-fill').scrollIntoView({block: 'center'}); return true;`);
    await tap(page, '#crew-fill');
    const crewFilled = await page.run(`const box = key => [document.getElementById('td-' + key).value, document.getElementById('td-' + key).className];
      const kept = JSON.parse(localStorage.getItem('safar-train-details') || '{}');
      return {said: document.getElementById('crew-status').textContent, review: document.getElementById('crew-review').hidden,
        name: box('lp-name'), cug: box('alp-cug'), kept: [kept['lp-id'], kept['alp-name']]};`);
    check(crewFilled.review && /^Filled in \d+ boxes from the CMS screen, marked yellow/.test(crewFilled.said) &&
      crewFilled.name.join() === `${crewRead.found['lp-name']},from-cms` && crewFilled.cug.join() === `${crewRead.found['alp-cug']},from-cms` &&
      crewFilled.kept.join() === `${crewRead.found['lp-id']},${crewRead.found['alp-name']}`,
      '"Fill in" fills the Loco Pilot\'s and the Assistant Loco Pilot\'s boxes, marked, and keeps them', JSON.stringify(crewFilled));
    await page.run(`document.getElementById('td-lp-name').scrollIntoView({block: 'start'}); return true;`);
    await settledShot('crew-filled');
  }
  // The harder photo: both of the crew read, their lobby whole. What the reader read is logged, for the page's own
  // tests, and shown in the card's "What the scanner read".
  await page.run(`window.crewSample2 = null;
    nativePlugin('SafarScan').read({image: (() => { ${CREW_SAMPLE_2} })()})
      .then(read => { window.crewSample2 = {read}; }, e => { window.crewSample2 = {error: (e.code || '') + ' ' + e.message}; });
    return true;`);
  for (let wait = 0; wait < 60 && !await page.run(`return !!window.crewSample2;`); wait++) await sleep(1000);
  closeHungDialogs();
  const crewRead2 = await page.run(`const s = window.crewSample2, found = s && s.read && readCrew(s.read);
    return found ? {found, notes: found.notes, rows: bpcRows(s.read).map(r => r.text)} : s;`);
  check(!!crewRead2?.found, 'the reader reads a harder photo of a CMS sign-on screen', crewRead2 ? crewRead2.error : 'no answer in a minute');
  if (crewRead2?.found) {
    log('CMS sample 2 in rows:', crewRead2.rows.join(' / '));
    log('CMS sample 2 notes:', JSON.stringify(crewRead2.notes));
    const wrong = Object.keys({...CREW_FOUND_2, ...crewRead2.found}).filter(key => crewRead2.found[key] !== CREW_FOUND_2[key])
      .map(key => `${key}: ${crewRead2.found[key]} (not ${CREW_FOUND_2[key]})`);
    check(!wrong.length, 'Scan LP/ALP reads both of the crew on a harder photo, their lobby whole (HEMR, not MR)', wrong.join('; '));
    await page.run(`crewScan.show(readCrew(window.crewSample2.read)); document.getElementById('crew-seen-box').open = true;
      document.getElementById('crew-card').scrollIntoView({block: 'start'}); return true;`);
    const seenShown = await page.run(`const box = document.getElementById('crew-seen-box');
      return !box.hidden && box.open && document.getElementById('crew-seen').textContent.includes('HEMR')
        && document.getElementById('crew-seen').getBoundingClientRect().height > 40;`);
    check(seenShown, 'the crew card shows what the scanner read, folded under the list');
    await settledShot('crew-seen');
    await page.run(`document.getElementById('crew-cancel').click(); return document.getElementById('crew-seen-box').hidden;`);
  }
  // Back to the page's top, where its Back button is (and the ☰ button, once back): taps off the screen touch nothing.
  await page.run(`window.scrollTo(0, 0); return true;`);
  await tap(page, '#back-train');
  await sleep(500);
  // Station locations: a station moved by a pasted location, listed as changed, and put back at the list's location.
  await openFromMenu('places');
  await page.run(`const box = document.getElementById('places-station'); box.value = 'ARA'; box.dispatchEvent(new Event('input'));
    document.getElementById('places-station-options').children[0].click();
    document.getElementById('places-place').value = '25.56, 84.67';`);
  await tap(page, '#places-save');
  const placeMoved = await page.run(`return {said: document.getElementById('places-status').textContent,
    rows: Array.from(document.getElementById('places-list').children).map(li => li.children[0].textContent)};`);
  check(/\(ARA\) is now at 25\.56000, 84\.67000\.$/.test(placeMoved.said) && placeMoved.rows.length === 1 &&
    /\(ARA\) · 25\.56000, 84\.67000$/.test(placeMoved.rows[0]), 'Station locations moves a station and lists it', JSON.stringify(placeMoved));
  shot('station-locations');
  await tap(page, '#places-back');
  const placeBack = await page.run(`return {said: document.getElementById('places-status').textContent,
    rows: document.getElementById('places-list').children.length, kept: localStorage.getItem('safar-station-places')};`);
  check(/\(ARA\) is back at the list's location\.$/.test(placeBack.said) && placeBack.rows === 0 && placeBack.kept === '{}',
    "Back to the list's location puts the station back", JSON.stringify(placeBack));
  await tap(page, '#back-places');
  await sleep(500);
  await openFromMenu('update');
  await tap(page, '#update-check');
  await sleep(1500);
  const updateSeen = await page.run(`return {version: document.getElementById('update-version').textContent, said: document.getElementById('update-status').textContent};`);
  log('update page:', JSON.stringify(updateSeen));
  check(/^Installed: version \d+$/.test(updateSeen.version) && updateSeen.said === 'This is a test build: it does not update itself.',
    'Update shows the version and checks', JSON.stringify(updateSeen));
  shot('update');
  await tap(page, '#back-update');
  await sleep(500);
  await openFromMenu('about');
  const aboutSeen = await page.run(`return document.getElementById('about-version').textContent;`);
  check(/^Version \d+$/.test(aboutSeen), 'About shows the version', aboutSeen);
  shot('about');
  // About opens the Licenses (the software and the data the app is made with); Back returns to About.
  await page.run(`document.getElementById('about-licenses').scrollIntoView({block: 'center'});`);
  await sleep(300);
  await tap(page, '#about-licenses');
  await sleep(700);
  const licenses = await page.run(`const shown = !document.getElementById('page-licenses').hidden, text = document.getElementById('page-licenses').innerText;
    return {shown, about: document.getElementById('page-about').hidden, mit: text.includes('MIT License, Copyright (c) 2017-present Drifty Co.'),
      osm: text.includes('© OpenStreetMap contributors')};`);
  check(licenses.shown && licenses.about && licenses.mit && licenses.osm, 'About opens the Licenses, with the software and the data and their licences',
    JSON.stringify(licenses));
  shot('licenses');
  await tap(page, '#back-licenses');
  await sleep(500);
  check(await page.run(`return !document.getElementById('page-about').hidden && document.getElementById('page-licenses').hidden;`),
    'Back from the Licenses returns to About');
  await tap(page, '#back-about');
  await sleep(500);
  // The phone's Back closes the menu, then a page, and the app stays open.
  await tap(page, '#menu-open');
  await sleep(700);
  await pressBack();
  await sleep(1000);
  const menuClosed = await page.run(`return document.getElementById('menu').hidden;`);
  await openFromMenu('settings');
  await pressBack();
  await sleep(1000);
  const pageClosed = await page.run(`return document.getElementById('page-settings').hidden && !document.getElementById('main-screen').hidden;`);
  check(menuClosed === true && pageClosed === true, "the phone's Back closes the menu and a page", JSON.stringify({menuClosed, pageClosed}));
  const backAtMain = await page.run(`return [document.getElementById('main-screen').hidden, ...['settings', 'profile', 'mine', 'theme', 'update', 'about']
    .map(name => document.getElementById('page-' + name).hidden)];`);
  check(backAtMain.join() === 'false,true,true,true,true,true,true', 'Back returns to the screen the page was opened from', backAtMain.join());
  // Android 13 and later hand Back to the app through its back callback (Android 16 does it for every app made for
  // it), older Android as a key: the emulator's Android 14 should do what most phones now do.
  const backRoutes = quiet(() => adb('logcat', '-d', '-v', 'brief', '-s', 'SathiBack:V')).split('\n')
    .filter(line => line.includes('asking the page'));
  check(backRoutes.length === 2 && backRoutes.every(line => line.includes('Back (callback)')),
    "Back reaches the app through Android's back callback", backRoutes.join(' | '));
  // With nothing open, Back leaves the app as usual, and the app opens again. (The test starts the app by its name,
  // not from the launcher, so Android closes it on Back rather than putting it behind: the page is opened afresh.)
  await pressBack();
  await sleep(1500);
  const leftOnBack = !inFront();
  launch();
  page.close();
  page = await openPage();
  const openedAgain = inFront() && await page.run(`return !!document.getElementById('menu-open');`);
  check(leftOnBack && openedAgain, 'with nothing open, Back leaves the app, and the app opens again', JSON.stringify({leftOnBack, openedAgain}));

  await untilUntied('a second start of the app', 20000);

  // ---- "Scan BPC" opens Google's document scanner, a part of Google Play services that it downloads the first time
  // (this emulator may not get it), or says why it did not; Back from the scanner says no page was scanned, and the
  // app carries on either way. The scanner is told by the activity in front, not by the window with the keys: that
  // stayed a hung home screen's once, with the app in front. The app may wait for the scanner's download for up to
  // 3 minutes before it answers.
  await openFromMenu('train');
  await page.run(`document.getElementById('bpc-scan').scrollIntoView({block: 'center'}); return true;`);
  await tap(page, '#bpc-scan');
  let scanner = '', scanSaid = '';
  for (const until = Date.now() + 240000; Date.now() < until;) {
    await sleep(1000);
    const front = frontActivity();
    if (front && front !== `${PACKAGE}/.MainActivity`) {
      if (!scanner) { scanner = front; log('Scan BPC: in front now:', front); await settledShot('bpc-scanner'); }
      shell('input keyevent 4');
      await sleep(1500);
      continue;
    }
    scanSaid = await page.run(`return document.getElementById('bpc-status').textContent;`).catch(e => 'no page: ' + e.message);
    if (!/^Scan the whole BPC/.test(scanSaid)) break;
  }
  log('Scan BPC: the scanner', scanner || '(not seen)', '| then the page said:', scanSaid);
  await settledShot('bpc-scan-answer');
  const SCAN_ANSWER = new RegExp('^(No page was scanned\\.' +
    '|The scanner did not open \\(.+\\)\\. It needs Google Play services, and the internet the first time\\.' +
    '|The scanner is still being downloaded by Google Play services\\. Please try again in a minute, with the internet on\\.' +
    '|Google Play services could not (download|get) the scanner(: .+)?\\. Please turn on the internet and try again\\.)$');
  check(inFront() && SCAN_ANSWER.test(scanSaid), 'Scan BPC opens the scanner or says why not, and the app carries on',
    JSON.stringify({scanner, scanSaid}));
  page.close();
}

main().catch(error => {
  failures.push('the run broke off: ' + (error.stack || error.message));
}).finally(() => {
  if (failures.length) {
    console.log('\n--- app log');
    console.log(quiet(() => adb('logcat', '-d', '-t', '400', '-s', 'SathiTracking:V', 'SathiUpdate:V', 'SathiBack:V', 'Capacitor:V', 'Capacitor/Console:V', 'Capacitor/Plugin:V', 'AndroidRuntime:E', 'chromium:W')));
    console.log(`\n${failures.length} FAILED:`);
    for (const failure of failures) console.log(' - ' + failure);
    process.exit(1);
  }
  console.log('\nAll app checks passed.');
  process.exit(0);
});
