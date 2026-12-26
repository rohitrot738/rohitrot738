// The app's native side, by plugin name, or null in a browser. The page is not built with Capacitor's own script, so
// its registerPlugin is not there (the page asked for it for a long time and so never reached the native side at
// all); the app itself puts every native plugin on Capacitor.Plugins, and that is what is used.
function nativePlugin(name) {
  const capacitor = window.Capacitor;
  if (!capacitor?.isNativePlatform?.()) return null;
  return capacitor.registerPlugin?.(name) || capacitor.Plugins?.[name] || null;
}

// With the screen off or the app minimised Android may stop running this page, and the fixes of that time never
// reach it. The app keeps them on the native side; here the page reads the ones it missed, in order and each with
// its own time, so the log comes out as if it had been running all along.
let fixBuffer = null, lastFixTime = 0, draining = false, drainAgain = false, replaying = false;
let liveFixes = []; // fixes from the plugin waiting for the next drain
// Tells the user what still stands in the way of tracking with the screen off, by what Android reports.
async function showBackgroundStatus() {
  const card = $('background-status');
  if (!tracking || !fixBuffer?.status) { card.hidden = true; return; }
  try {
    const status = await fixBuffer.status();
    const missing = [];
    if (status.locationOn === false) missing.push('Turn on Location (GPS)');
    if (status.backgroundLocation === false) missing.push('Set the location permission to "Allow all the time"');
    if (status.batteryUnrestricted === false) missing.push('Set battery use to "Unrestricted / No restrictions"');
    if (status.notifications === false) missing.push('Turn on notifications');
    if (status.powerSaving === true) missing.push('Turn off Battery saver');
    const text = document.createElement('div');
    text.textContent = (missing.length
      ? 'To log with the screen off, in the phone settings: ' + missing.join(' · ')
      : 'Tracking with the screen off: settings are fine ✓')
      + (status.version ? ` · app version ${status.version}` : '');
    card.replaceChildren();
    card.append(text);
    // Android does not always show its own question; this opens the app's settings page directly.
    if (missing.length && fixBuffer.openSettings) {
      const open = document.createElement('button');
      open.type = 'button';
      open.textContent = 'Open phone settings';
      open.onclick = () => { try { fixBuffer.openSettings()?.catch?.(() => {}); } catch (e) { /* not native */ } };
      card.append(open);
    }
    card.hidden = !tracking;
  } catch (e) { card.hidden = true; }
}

function usePosition(fix, time) {
  onPos({coords: {latitude: fix.latitude, longitude: fix.longitude, accuracy: fix.accuracy, speed: fix.speed},
    timestamp: time});
}

// Takes the fixes the page has not had yet from the native list, in time order, and then any live fix the list
// did not have. One drain runs at a time; one asked for meanwhile runs right after it.
async function drainFixes() {
  if (!tracking || !fixBuffer?.drain) return;
  if (draining) { drainAgain = true; return; }
  draining = true;
  const mySession = session;
  try {
    do {
      drainAgain = false;
      let fixes = [];
      try {
        const result = await fixBuffer.drain({after: lastFixTime});
        fixes = Array.isArray(result?.fixes) ? result.fixes : [];
      } catch (e) { console.warn('Missed locations could not be read', e); }
      const live = liveFixes.splice(0);
      replaying = true;
      for (let i = 0; i < fixes.length + live.length; i++) {
        if (mySession !== session || !tracking) return;
        const fix = i < fixes.length ? fixes[i] : live[i - fixes.length];
        if (!Number.isFinite(fix.time) || fix.time <= lastFixTime) continue;
        lastFixTime = fix.time;
        usePosition(fix, fix.time);
        // A long gap is replayed in pieces so the screen stays responsive.
        if (i % 200 === 199) await new Promise(resolve => setTimeout(resolve, 0));
      }
      replaying = false;
    } while (drainAgain && mySession === session && tracking);
  } finally {
    replaying = false;
    draining = false;
    drainAgain = false;
    if (mySession === session) {
      saveActive();
      speedTick();
    }
  }
}

function saveActive() {
  if (replaying) return; // saved once, when the replay ends
  try {
    if (!tracking) { localStorage.removeItem(ACTIVE_KEY); return; }
    localStorage.setItem(ACTIVE_KEY, JSON.stringify({
      mode: $('mode').value, route: route ? route.map(s => s.id) : null, skip: [...skipIds], state, last, openStop, closed, recent, loggedStops,
      lastFixTime, watcher: nativeWatcher ? nativeWatcher.id : null, leaving
    }));
  } catch (e) { console.warn('Tracking state not saved', e); }
}

function acquireWakeLock(currentSession) {
  if (!('wakeLock' in navigator)) return;
  navigator.wakeLock.request('screen').then(lock => {
    if (currentSession !== session || !tracking) return lock.release();
    wakeLock = lock;
  }).catch(e => console.warn('No screen wake lock', e));
}

document.addEventListener?.('visibilitychange', () => {
  if (document.visibilityState === 'visible' && tracking && !wakeLock) acquireWakeLock(session);
});

// The app records a journey by itself, whatever becomes of this page. A page that opens with no journey to take up
// ends a recording still going on in the app, as no page is left that would.
function endForgottenRecording() {
  if (tracking) return;
  try { nativePlugin('SafarBuffer')?.end?.()?.catch?.(() => {}); } catch (e) { /* not native */ }
}

// The native side says when it has kept a new fix, from the location plugin or from the GPS receiver itself, which
// can be seconds ahead of the plugin: it is read at once.
function hearNativeFixes() {
  try { nativePlugin('SafarBuffer')?.addListener?.('fix', () => { drainFixes(); }); } catch (e) { /* an older app */ }
}

// A new journey, or ({resumed: true}) one that was running when the page was closed, taken up again from the last
// fix it had (resumeFrom, 0 when it had none yet); previousWatcher is the native location watcher that page had.
function start({resumed = false, resumeFrom = 0, previousWatcher = null} = {}) {
  if (tracking || watchId != null || nativeWatcher != null) return;
  tracking = true;
  const mode = $('mode').value;
  $('status').textContent = 'Finding the location...';
  const currentSession = ++session;
  saveActive();
  const startWeb = highAccuracy => {
    if (!navigator.geolocation) { $('status').textContent = 'Location is not supported here'; return; }
    watchId = navigator.geolocation.watchPosition(onPos, err => {
      if (currentSession !== session) return;
      if (err.code === 1) {
        stop();
        $('status').textContent = 'No location permission. Allow location for the browser and the phone, then press Start.';
      } else if (mode === 'auto' && highAccuracy) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
        $('status').textContent = 'No GPS; trying a lower-accuracy location.';
        startWeb(false);
      } else {
        $('status').textContent = 'No location yet, or it timed out. Turn the phone\'s GPS on and go under the open sky; the app will try again.';
      }
    }, {enableHighAccuracy: highAccuracy, maximumAge: 5000, timeout: 60000});
  };
  const backgroundGeo = nativePlugin('BackgroundGeolocation');
  // The app keeps every fix on the native side too (SafarBuffer); a new journey starts with none, one taken up
  // again keeps them.
  fixBuffer = backgroundGeo ? nativePlugin('SafarBuffer') : null;
  lastFixTime = Number.isFinite(resumeFrom) ? resumeFrom : 0;
  liveFixes = [];
  // The native side drops the last journey's fixes (not when one is taken up again), keeps the phone awake,
  // listens to the GPS receiver itself and asks for "Allow all the time" and for no battery restriction.
  try {
    if (fixBuffer?.begin) fixBuffer.begin({keep: resumed})?.catch?.(() => {});
    else if (!resumed) fixBuffer?.clear?.()?.catch?.(() => {});
  } catch (e) { fixBuffer = null; }
  if (resumed) drainFixes(); // the fixes of the time the page was closed
  showBackgroundStatus();
  if (!backgroundGeo) {
    startWeb(mode !== 'network');
  } else {
    let gotFix = false, webStarted = false, nativeStarting = true, pendingFallback = null;
    // Browser location stops when the screen goes off or the app is minimised; only the native watcher keeps
    // logging then. So a slow first fix adds browser location beside the native watcher (keepNative) instead of
    // replacing it, and the first native fix takes over again.
    const fallback = (reason, keepNative = false) => {
      if (currentSession !== session || webStarted || pendingFallback) return;
      if (nativeStarting) {
        pendingFallback = reason;
        $('status').textContent = `No native GPS; trying the browser's location (${reason}).`;
        return;
      }
      webStarted = true;
      $('status').textContent = `No native GPS; trying the browser's location (${reason}).`;
      if (nativeWatcher && !keepNative) {
        backgroundGeo.removeWatcher({id: nativeWatcher.id}).catch(e => console.warn('The native GPS watcher did not stop', e));
        nativeWatcher = null;
      }
      startWeb(mode !== 'network');
    };
    // The watcher's id comes back directly from the app's own plugin object and as a promise from Capacitor's. No
    // backgroundMessage: with one the plugin shows a notification and keeps the location on only as long as the
    // app's screen is there; the app's own service does both for the whole journey (TrackingService).
    new Promise(resolve => resolve(backgroundGeo.addWatcher({
      requestPermissions: true,
      stale: false,
      distanceFilter: 0
    }, (location, error) => {
      if (currentSession !== session) return;
      if (error) {
        if (error.code === 'NOT_AUTHORIZED') {
          $('status').textContent = 'No location permission. Allow location for Safar Saathi in the phone settings.';
        }
        // The native watcher stays: it starts delivering once location is switched on or allowed, and it alone
        // works with the screen off. Browser location only fills in until then.
        fallback(error.message || 'native location error', true);
        return;
      }
      if (!Number.isFinite(location?.latitude) || !Number.isFinite(location?.longitude)) {
        fallback('no location fix');
        return;
      }
      gotFix = true;
      if (webStarted && nativeWatcher) {
        if (watchId != null) { navigator.geolocation.clearWatch(watchId); watchId = null; }
        webStarted = false;
      }
      const fix = {time: location.time, latitude: location.latitude, longitude: location.longitude,
        accuracy: location.accuracy, speed: location.speed};
      // Every fix the plugin gives is in the native list too (MainActivity puts it there). Taken from that list,
      // fixes come in time order, the ones the page missed while it was not running first; this one is used
      // directly only if the list does not have it.
      if (fixBuffer?.drain && Number.isFinite(fix.time)) {
        liveFixes.push(fix);
        drainFixes();
        return;
      }
      if (Number.isFinite(fix.time)) {
        if (fix.time <= lastFixTime) return; // already written from the native list
        lastFixTime = fix.time;
      }
      usePosition(fix, Date.now());
    }))).then(id => {
      if (id == null) throw new Error('native GPS start fail');
      nativeStarting = false;
      if (currentSession !== session) {
        backgroundGeo.removeWatcher({id}).catch(e => console.warn('The native GPS watcher did not stop', e));
        return;
      }
      nativeWatcher = {id, plugin: backgroundGeo};
      // When the page is made again during a journey, the location service in the app goes on running the watcher
      // of the page before (no page is left to stop it). Left running, it would keep the GPS and the tracking
      // notification on after Stop. It is removed once this page's own watcher runs, and the location service is
      // known to be there.
      if (previousWatcher != null && String(previousWatcher) !== String(id)) {
        Promise.resolve().then(() => backgroundGeo.removeWatcher({id: String(previousWatcher)}))
          .catch(e => console.warn('The previous page\'s GPS watcher did not stop', e));
      }
      saveActive();
      if (pendingFallback) {
        const reason = pendingFallback;
        pendingFallback = null;
        fallback(reason);
      }
      nativeFallbackTimer = setTimeout(() => {
        if (!gotFix && currentSession === session) fallback('No GPS fix in 20 seconds', true);
      }, 20000);
    }).catch(error => {
      nativeStarting = false;
      if (currentSession === session) {
        const reason = pendingFallback || error?.message || 'native GPS start fail';
        pendingFallback = null;
        fallback(reason);
      }
    });
  }
  acquireWakeLock(currentSession);
}
function stop() {
  tracking = false;
  replaying = false; // a replay of the native fixes ends with it (the journey may stop by itself during one)
  saveActive();
  if (speedLog.length) speedDirty = true;   // the last window as it ended
  speedTick();
  if (watchId != null) navigator.geolocation.clearWatch(watchId);
  if (nativeFallbackTimer != null) {
    clearTimeout(nativeFallbackTimer);
    nativeFallbackTimer = null;
  }
  if (nativeWatcher) {
    nativeWatcher.plugin.removeWatcher({id: nativeWatcher.id})
      .catch(e => console.warn('The native GPS watcher did not stop', e));
    nativeWatcher = null;
  }
  session++;
  if (wakeLock) {
    wakeLock.release().catch(e => console.warn('Screen wake lock not released', e));
    wakeLock = null;
  }
  $('speed').textContent = '—';
  // What the journey has shown so far is written before the session is cleared: the stop in progress ends now, and
  // every station in range is treated as left.
  if (last) {
    endStop(last.t);
    const byKey = new Map(stations.map(s => [stationKey(s), s]));
    for (const k of Object.keys(state)) if (byKey.has(k)) closeVisit(k, byKey.get(k), state[k], last.t);
    state = {};
    decideClosed(true);
  }
  watchId = null; last = null; state = {}; pending = []; latestPosition = null; routeIndex = null;
  heading = null; headingFrom = null; lastActive = null; openStop = null; leaving = false; lastFineAt = -Infinity;
  closed = []; recent = []; loggedStops = [];
  liveStop = null; showLiveStop(0);
  forgetPendingRemarks();
  try { fixBuffer?.end?.()?.catch?.(() => {}); } catch (e) { /* not native */ }
  $('background-status').hidden = true;
  $('status').textContent = 'Tracking is off.';
}

