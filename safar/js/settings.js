// A station is watched from ZONE away. How close the train came decides what is written: the smallest of RINGS it
// reached. A visit that came within NEAR is certain: it is written as soon as the train leaves that ring and is
// never dropped. A visit that only reached a wider ring waits until the train has left the zone, and is dropped
// when a station seen at the same time was reached at a smaller ring.
const ZONE = 1000, RINGS = [100, 250, 500, 750, 1000], NEAR = 250;
// A slow train's station: under SLOW_SPEED (20 km/h), a stop up to SLOW_REACH (700 m) before or after a station is a
// halt at it. Before the station the train is coming in; after it, the train must have stayed that slow since it was
// closest to the station (v.fastest), so a train that passed fast and stopped at a signal beyond is a stop on the way.
const SLOW_SPEED = 20 / 3.6, SLOW_REACH = 700;
const slowSince = v => Number.isFinite(v.fastest) && v.fastest < SLOW_SPEED;
// A station's reach: the ring its visit came within, and at least NEAR, so a long platform still counts.
const reachOf = v => Math.max(NEAR, ring(v.bestD));
// The station spans SLOW_REACH either side for a slow train, and once the train has halted at it (a stop within its
// reach, or one it has as a slow train's station): from then on, for the rest of the visit, whatever the speed in
// between, since a train standing at a station can show the GPS position hundreds of metres off and speeds well over
// 20 km/h (as at Rafiganj).
const spans = (v, key) => slowSince(v) || v.stops.some(stop => stop.d <= reachOf(v) || stop.owner === key);
const ACCURACY_LIMIT = 500; // m; a fix less accurate than this is not used
// m; a speed is worked out from the distance between two fixes only when both are this accurate (see fixSpeed)
const SPEED_ACCURACY = 50;
const sharp = accuracy => Number.isFinite(accuracy) && accuracy <= SPEED_ACCURACY;
// m: a fix less accurate than this is rough (mobile towers, when the GPS is weak); left out for ROUGH_AFTER (ms)
// after a finer one, and while the train stands for ROUGH_STAND after it (see roughLeftOut)
const ROUGH_ACCURACY = 100, ROUGH_AFTER = 30000, ROUGH_STAND = 2 * 60000;
// The same station written again within this long of its last entry, with no other station between, joins that
// entry (see addStation)
const REPEAT_GAP = 30 * 60000;
const ring = d => RINGS.find(r => d <= r) ?? ZONE;
const STOP_SPEED = 5 / 3.6; // m/s: 5 km/h se kam = rukna shuru (15 sec tak rahe to halt)
const MOVE_SPEED = 0.75;    // m/s (2.7 km/h): khadi gaadi (2.7 se neeche aa chuki) itne par chal padi maani jaati hai
const GOODS_STOP_SPEED = 0.5 / 3.6; // m/s: a goods train is stopped only at 0 km/h, as the speed dial shows it (below 0.5)
const MIN_HALT = 15;      // sec, isse zyada ruke to "halt"
// Mail or goods train, kept on the phone. A goods train counts as stopped only at 0 km/h (it crawls at walking pace
// where a mail train would be stopping), and moves off at 2.7 km/h, so a reading of a km/h or two from the GPS while
// it stands does not cut a halt in two; a mail train is stopped below 5 km/h.
const TRAIN_KEY = 'safar-train';
let trainType = readTrainType();
function readTrainType() {
  try { return localStorage.getItem(TRAIN_KEY) === 'goods' ? 'goods' : 'mail'; } catch (e) { return 'mail'; }
}
const stopSpeed = () => (trainType === 'goods' ? GOODS_STOP_SPEED : STOP_SPEED);
// With a route the journey stops by itself once the train has halted where the route ends (see arriveAtEnd), unless
// that is turned off in Settings; kept on the phone.
const STOP_AT_END_KEY = 'safar-stop-at-end';
let stopAtEnd = readStopAtEnd();
function readStopAtEnd() {
  try { return localStorage.getItem(STOP_AT_END_KEY) !== 'off'; } catch (e) { return true; }
}
function setStopAtEnd(on) {
  stopAtEnd = Boolean(on);
  try { localStorage.setItem(STOP_AT_END_KEY, stopAtEnd ? 'on' : 'off'); } catch (e) { console.warn('Setting not saved', e); }
  $('stop-at-end').checked = stopAtEnd;
}
function setTrainType(type) {
  trainType = type === 'goods' ? 'goods' : 'mail';
  try { localStorage.setItem(TRAIN_KEY, trainType); } catch (e) { console.warn('Train type not saved', e); }
  renderTrainType();
}
function renderTrainType() {
  for (const type of ['mail', 'goods']) {
    const on = type === trainType;
    $('train-' + type).className = on ? 'on' : '';
    $('train-' + type).ariaPressed = String(on);
    $('set-' + type).checked = on;
  }
}

// Colour themes: each sets the page's colours through CSS variables; the clock and the speed dial keep their own dark
// colours. Every pair that text is shown in reads clearly (contrast 4.5 or more).
const THEME_KEY = 'safar-theme';
const THEMES = [
  ['night', 'Night', '#0f172a #1e293b #334155 #475569 #ffffff #e2e8f0 #94a3b8 #2563eb #ffffff'],
  ['light', 'Light', '#f1f5f9 #ffffff #e2e8f0 #cbd5e1 #0f172a #0f172a #475569 #2563eb #ffffff'],
  ['black', 'Black', '#000000 #141414 #262626 #404040 #ffffff #f5f5f5 #a3a3a3 #2563eb #ffffff'],
  ['ocean', 'Ocean', '#082f49 #0c4a6e #075985 #0e7490 #ffffff #e0f2fe #bae6fd #0369a1 #ffffff'],
  ['forest', 'Forest', '#052e16 #14532d #166534 #15803d #ffffff #dcfce7 #bbf7d0 #15803d #ffffff'],
  ['maroon', 'Maroon', '#2a0a0a #450a0a #7f1d1d #991b1b #ffffff #fee2e2 #fecaca #b91c1c #ffffff'],
  ['purple', 'Purple', '#1e1b4b #312e81 #3730a3 #4338ca #ffffff #e0e7ff #c7d2fe #7c3aed #ffffff'],
  ['teal', 'Teal', '#042f2e #134e4a #115e59 #0f766e #ffffff #ccfbf1 #99f6e4 #0f766e #ffffff'],
  ['charcoal', 'Charcoal', '#18181b #27272a #3f3f46 #52525b #ffffff #f4f4f5 #a1a1aa #c2410c #ffffff'],
  ['saffron', 'Saffron', '#fff7ed #ffffff #ffedd5 #fed7aa #431407 #431407 #9a3412 #c2410c #ffffff'],
  ['sepia', 'Sepia', '#f5ecd7 #fbf6e9 #ebe0c5 #dccca4 #3b2f1e #3b2f1e #6b5638 #7c4f24 #ffffff'],
  ['contrast', 'High contrast', '#000000 #000000 #1f1f1f #333333 #ffffff #ffffff #e5e5e5 #ffd600 #000000']
].map(([id, name, colours]) => ({id, name, colours: colours.split(' ')}));
const THEME_VARS = ['--bg', '--card', '--raised', '--alt', '--on-alt', '--text', '--muted', '--accent', '--on-accent'];
let themeNow = 'night';
function applyTheme(id) {
  const theme = THEMES.find(t => t.id === id) || THEMES[0];
  themeNow = theme.id;
  THEME_VARS.forEach((name, i) => document.documentElement.style.setProperty(name, theme.colours[i]));
  renderThemes();
}
function chooseTheme(id) {
  applyTheme(id);
  try { localStorage.setItem(THEME_KEY, themeNow); } catch (e) { console.warn('Theme not saved', e); }
}
// Each theme as a button in its own colours: its name, and its card, accent and button colours side by side.
function renderThemes() {
  $('theme-list').replaceChildren();
  for (const theme of THEMES) {
    const [bg, card, raised, , , text, , accent] = theme.colours;
    const b = document.createElement('button'), sample = document.createElement('span'), name = document.createElement('span');
    b.type = 'button';
    b.className = theme.id === themeNow ? 'theme on' : 'theme';
    b.ariaPressed = String(theme.id === themeNow);
    b.style.background = bg;
    b.style.color = text;
    sample.className = 'theme-sample';
    for (const colour of [card, accent, raised]) {
      const bar = document.createElement('i');
      bar.style.background = colour;
      sample.append(bar);
    }
    name.textContent = theme.name;
    b.append(sample, name);
    b.onclick = () => chooseTheme(theme.id);
    $('theme-list').append(b);
  }
}

// Update: the version installed, and a check made now. The Android side fetches the latest release and offers its
// download or install, as it does by itself when the app opens, and says what it found.
let appVersion = null;
async function showVersion() {
  const native = nativePlugin('SafarBuffer');
  try { appVersion = native?.appInfo ? await native.appInfo() : null; } catch (e) { console.warn('No app version', e); appVersion = null; }
  $('update-version').textContent = appVersion ? `Installed: version ${appVersion.versionCode}` : 'This is the web page, not the Android app.';
  $('about-version').textContent = appVersion ? `Version ${appVersion.versionCode}` : 'The web page';
}
async function checkUpdate() {
  const say = text => { $('update-status').textContent = text; };
  const native = nativePlugin('SafarBuffer');
  if (!native?.checkUpdate) { say('Updates come with the Android app.'); return; }
  say('Checking...');
  let found = null;
  try { found = await native.checkUpdate(); } catch (e) { console.warn('Update check failed', e); }
  const latest = found?.latest;
  say({
    latest: `You have the latest version (${latest}).`,
    newer: `Version ${latest} is out: Android shows its download.`,
    ready: `Version ${latest} has downloaded: Android asks to install it.`,
    running: `Version ${latest} is downloading.`,
    debug: 'This is a test build: it does not update itself.'
  }[found?.state] || 'Could not check: is the phone online?');
}

// The profile: a name, a mobile number and an email address, kept on this phone only (not sent, not in the CSV).
const PROFILE_KEY = 'safar-profile';
function readProfile() {
  try {
    const kept = JSON.parse(localStorage.getItem(PROFILE_KEY) || '{}'), text = v => (typeof v === 'string' ? v : '');
    return {name: text(kept?.name), mobile: text(kept?.mobile), email: text(kept?.email)};
  } catch (e) { return {name: '', mobile: '', email: ''}; }
}
function showProfile() {
  const kept = readProfile();
  $('profile-name').value = kept.name;
  $('profile-mobile').value = kept.mobile;
  $('profile-email').value = kept.email;
}
function saveProfile() {
  const say = text => { $('profile-status').textContent = text; };
  const name = $('profile-name').value.trim().replace(/\s+/g, ' '), email = $('profile-email').value.trim();
  // An Indian mobile number, written with +91 or a 0 before it, spaces or dashes, kept as its 10 digits.
  let mobile = $('profile-mobile').value.replace(/[\s-]/g, '');
  if (mobile.startsWith('+91')) mobile = mobile.slice(3);
  else if (/^0\d{10}$/.test(mobile)) mobile = mobile.slice(1);
  if (mobile && !/^\d{10}$/.test(mobile)) { say('The mobile number has 10 digits.'); return; }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { say('The email address is not right.'); return; }
  try { localStorage.setItem(PROFILE_KEY, JSON.stringify({name, mobile, email})); }
  catch (e) { say('Not saved: the phone has no room for it.'); return; }
  $('profile-name').value = name;
  $('profile-mobile').value = mobile;
  $('profile-email').value = email;
  say('Saved on this phone.');
}
