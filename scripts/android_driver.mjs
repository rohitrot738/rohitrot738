// What the checks on an Android emulator share: adb, the app's page through the WebView's own debugging socket (Chrome
// DevTools Protocol, open in debug builds), GPS fixes, screenshots, and what Android did with the app.
import {execFileSync} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';

export const PACKAGE = 'com.railtrack.app';
export const PORT = 9333;

export const failures = [];
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export const log = (...parts) => console.log(new Date().toISOString().slice(11, 19), ...parts);
export const adb = (...args) => execFileSync('adb', args, {encoding: 'utf8', maxBuffer: 64 << 20});
export const shell = command => adb('shell', command).trim();
export const quiet = fn => { try { return fn(); } catch (e) { return String(e.stderr || e.message || e).trim(); } };
// The window Android gives keys to, Back among them: the app's, unless a system dialog is over it.
export const keyWindow = () => (quiet(() => shell('dumpsys window')).match(/mCurrentFocus=(.*)/) || [])[1] || '';
// Closes another app's "... isn't responding" dialog, and says so in the log: the emulator's home screen hangs at
// times on a busy machine (once while ML Kit read a page), and its dialog then stood over the app for the rest of the
// run, in every screenshot, while the page was still driven through DevTools. The window with the keys does not
// always show it: that stayed the hung home screen's own. One for this app is left alone: that would be the app's own
// fault, for the checks to find. Whether one was closed.
export function closeHungDialogs() {
  const hung = [...new Set([...quiet(() => shell('dumpsys window windows')).matchAll(/Not Responding: ([\w.]+)/g)]
    .map(found => found[1]))].filter(name => name !== PACKAGE);
  for (const name of hung) log('closing', name, 'which is not responding:', quiet(() => shell(`am force-stop ${name}`)) || 'ok');
  if (hung.length) quiet(() => shell('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS'));
  return hung.length > 0;
}
// The phone's Back key, once the app's window is the one that gets it. A system dialog over the app takes the keys,
// and Back was lost on it: such a dialog is closed first.
export async function pressBack() {
  for (let attempt = 0; attempt < 10 && !keyWindow().includes(PACKAGE + '/'); attempt++) {
    log('Back would go to another window:', keyWindow());
    closeHungDialogs();
    quiet(() => shell('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS'));
    await sleep(1000);
  }
  shell('input keyevent 4');
}
export function check(ok, what, detail = '') {
  log(ok ? 'PASS' : 'FAIL', what, detail);
  if (!ok) failures.push(what + (detail ? ' — ' + detail : ''));
}

// The least of a WebSocket client that the DevTools socket needs: one text message per frame each way.
export class DevTools {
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
export async function openPage() {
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

export function shot(name) {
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

export const deviceTime = () => Math.round(parseFloat(shell('echo $EPOCHREALTIME')) * 1000);
export function launch() {
  adb('shell', 'am', 'start', '-W', '-n', `${PACKAGE}/.MainActivity`);
}
// What Android did with the app since the logs were last cleared: activities created, destroyed or relaunched,
// the process started or killed, crashes, configuration changes. For explaining a page that was reloaded.
export function lifeEvents() {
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
export function providerLinks() {
  return quiet(() => shell(`dumpsys activity processes ${PACKAGE}`)).split('\n').map(line => line.trim())
    .filter(line => /^- \S+->\d+:/.test(line));
}
// The files the app's process has open that are not its own (a font from Play services, say), to tell who holds a
// provider connection: a file opened through a provider holds it while it is open.
export function foreignFiles() {
  const pid = shell(`pidof ${PACKAGE}`).split(/\s+/)[0];
  const fds = quiet(() => shell(`run-as ${PACKAGE} ls -l /proc/${pid}/fd`)).split('\n')
    .map(line => line.replace(/^.* (\d+) -> /, '$1 -> ')).filter(line => /-> \/(data|storage|mnt)\//.test(line) && !line.includes(`/${PACKAGE}/`) && !line.includes('/app/'));
  const maps = [...new Set(quiet(() => shell(`run-as ${PACKAGE} cat /proc/${pid}/maps`)).split('\n')
    .map(line => line.trim().split(/\s+/).slice(5).join(' ')).filter(path => /font|\.ttf|\.otf|gms/i.test(path) && !path.startsWith('/system/')))];
  return {fds, maps};
}
// Waits until the app holds no stable connection to a Play services provider, for up to "within" milliseconds.
export async function untilUntied(when, within) {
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
export function checkProviderLinks(when) {
  const links = providerLinks();
  log(`provider connections (${when}):`, links.join(' | ') || '(none)');
  const tied = links.filter(line => /com\.google\.android\.gms/.test(line.split('->')[0]) && / s[1-9]\d*\//.test(line));
  if (tied.length) log('files open that are not the app\'s own:', JSON.stringify(foreignFiles()));
  check(!tied.length, `${when}: the app's life is not tied to a Google Play services provider`, tied.join(' | '));
}

// Whether the app is the activity in front, running (resumed).
export const inFront = () => new RegExp(`(topResumedActivity|mResumedActivity)=[^\\n]*${PACKAGE.replace(/\./g, '\\.')}`)
  .test(quiet(() => shell('dumpsys activity activities')));
// The activity in front, as Android names it (the app's page is "com.railtrack.app/.MainActivity"), or '' if it
// cannot be told.
export const frontActivity = () => (quiet(() => shell('dumpsys activity activities'))
  .match(/(?:topResumedActivity|mResumedActivity)=ActivityRecord\{\S+ \S+ ([^\s}]+)/) || [])[1] || '';
// A GPS fix on the emulator, with the speed the phone is going at (km/h; the emulator takes knots, after the altitude
// and the number of satellites). Without a speed the emulator gives every fix a speed of 0, and the app goes by the
// GPS's own speed: a journey here was a standstill to it, but for a chance fix that came without a speed (the speed
// record and "<station> is here" failed when none came). The emulator repeats the last fix every second, speed and
// all, so where the train stops it is given a fix at 0 km/h.
export function setFix(lat, lon, kmh = 0) {
  const said = quiet(() => adb('emu', 'geo', 'fix', String(lon), String(lat), '0', '12', (kmh / 1.852).toFixed(1)));
  if (/KO/.test(said)) log('the emulator refused the fix:', said);
}

// Installs the app afresh and gives it what it would otherwise ask the user for, and keeps Android's own dialogs away.
export function install(apk) {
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
}

// Runs a script's checks and ends with what failed.
export function runChecks(main) {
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
}
