// The account: a Google sign-in and a free trial of 7 days that only the signed Android app asks for. Once its stages
// are on, Start needs it; a journey going on is never stopped. Until then it only asks.
const {vm, assert, setup, fix, flush, stationFetcher} = require('./helpers.cjs');
const {createHash} = require('crypto');

const DAY = 86400000;
// The signed app's native side: its version (debug or not), Google's sign-in and the server's records.
function nativeApp({debug = false, user = null, records = {}, signInUser = null, signInError = 'Sign-in cancelled by the user', failGet = null, failSet = null} = {}) {
  const calls = {signIn: 0, get: [], set: [], signOut: 0};
  let current = user;
  const plugins = {
    SafarBuffer: {appInfo: async () => ({versionCode: 100200, versionName: 'build-200', debug})},
    FirebaseAuthentication: {
      getCurrentUser: async () => ({user: current}),
      signInWithGoogle: async () => {
        calls.signIn++;
        if (!signInUser) throw new Error(signInError);
        current = signInUser;
        return {user: current};
      },
      signOut: async () => { calls.signOut++; current = null; }
    },
    FirebaseFirestore: {
      getDocument: async ({reference}) => {
        calls.get.push(reference);
        if (failGet) throw new Error(failGet);
        return {snapshot: {id: reference.split('/')[1], path: reference, data: records[reference] || null}};
      },
      setDocument: async ({reference, data}) => {
        calls.set.push({reference, data});
        if (failSet) throw new Error(failSet);
        records[reference] = data;
      }
    }
  };
  return {capacitor: {isNativePlatform: () => true, Plugins: plugins}, calls, records};
}
const settle = async () => { for (let i = 0; i < 6; i++) await flush(); };
// The stages of the account turned on in a page just made (before it has read them: that waits for the native side).
const turnOn = (app, rules = 'signInRequired = ACCOUNT_RULES.subscriptionRequired') => vm.runInContext(`ACCOUNT_RULES.${rules} = true;`, app.context);
const rows = [['TST', 'Test Station', 28, 77]];
const ravi = {uid: 'u1', email: 'ravi@example.com', displayName: 'Ravi'};

module.exports = async () => {
  // The web page and the tests before (no Firebase in the app): no account, Start as always.
  {
    const app = setup(stationFetcher(rows));
    await settle();
    assert.equal(app.elements['account-line'].hidden, true);
    app.elements.start.onclick();
    assert.equal(app.watches.length, 1, 'a journey starts');
    assert.equal(app.elements['page-account'].hidden, true);
  }
  // A test build (debug) of the app has Firebase but no Google sign-in: not held back either.
  {
    const native = nativeApp({debug: true});
    const app = setup(stationFetcher(rows), null, native.capacitor);
    await settle();
    assert.equal(app.elements['account-line'].hidden, true);
    app.elements.start.onclick();
    assert.equal(native.calls.get.length, 0);
    assert.equal(app.elements['page-account'].hidden, true);
  }

  // The signed app with the account's stages on, never signed in: the Account page opens by itself, and Start leads
  // there too.
  {
    const native = nativeApp({signInUser: ravi});
    const app = setup(stationFetcher(rows), null, native.capacitor);
    turnOn(app);
    await settle();
    assert.equal(app.elements['page-account'].hidden, false);
    assert.equal(app.elements['account-signin'].hidden, false);
    assert.equal(app.elements['account-signout'].hidden, true);
    assert.match(app.elements['account-state'].textContent, /^Not signed in\. Sign in with Google/);
    assert.equal(app.elements['account-line'].hidden, false);
    app.elements['back-account'].onclick();
    app.elements.start.onclick();
    assert.equal(app.watches.length, 0, 'no journey without an account');
    assert.equal(app.elements['page-account'].hidden, false);
    assert.equal(app.elements['account-status'].textContent, 'Sign in with Google to start a journey: the first 7 days are free.');
    // Signed in: the server's record is made with the trial's start, now.
    const before = Date.now();
    await app.elements['account-signin'].onclick();
    assert.equal(native.calls.signIn, 1);
    assert.equal(native.calls.set.length, 1);
    assert.equal(native.calls.set[0].reference, 'safar_users/u1');
    assert.deepEqual(Object.keys(native.calls.set[0].data), ['trialStart']);
    assert.ok(native.calls.set[0].data.trialStart >= before && native.calls.set[0].data.trialStart <= Date.now());
    assert.equal(app.elements['account-status'].textContent, 'Signed in.');
    assert.equal(app.elements['account-state'].textContent, 'Signed in as ravi@example.com. Free trial: 7 days left.');
    assert.equal(app.elements['account-signin'].hidden, true);
    assert.equal(app.elements['account-signout'].hidden, false);
    const kept = JSON.parse(app.store.get('safar-account'));
    assert.equal(kept.uid, 'u1');
    assert.equal(kept.unlimited, false, 'an account like any other');
    assert.equal(kept.trialStart, native.calls.set[0].data.trialStart);
    app.elements['back-account'].onclick();
    app.elements.start.onclick();
    assert.equal(app.watches.length, 1, 'the trial lets a journey start');
    // Signing out is not for the middle of a journey.
    await app.elements['account-signout'].onclick();
    assert.equal(app.elements['account-status'].textContent, 'Press Stop before signing out.');
    assert.equal(native.calls.signOut, 0);
    app.elements.stop.onclick();
    await app.elements['account-signout'].onclick();
    assert.equal(native.calls.signOut, 1);
    assert.equal(app.store.has('safar-account'), false);
    assert.equal(app.elements['account-status'].textContent, 'Signed out.');
  }

  // Sign-in cancelled, or the phone offline: said so, nothing kept.
  {
    const native = nativeApp();
    const app = setup(stationFetcher(rows), null, native.capacitor);
    await settle();
    await app.elements['account-signin'].onclick();
    assert.equal(app.elements['account-status'].textContent, 'Sign-in was cancelled.');
    assert.equal(app.store.has('safar-account'), false);
    const offline = nativeApp({signInUser: ravi, failGet: 'Failed to get document because the client is offline.'});
    const app2 = setup(stationFetcher(rows), null, offline.capacitor);
    await settle();
    await app2.elements['account-signin'].onclick();
    assert.equal(app2.elements['account-status'].textContent, 'Could not sign in: is the phone online?');
    // A record refused by the server's rules: the phone's clock is far off.
    const wrongClock = nativeApp({signInUser: ravi, failSet: 'PERMISSION_DENIED: Missing or insufficient permissions.'});
    const app3 = setup(stationFetcher(rows), null, wrongClock.capacitor);
    await settle();
    await app3.elements['account-signin'].onclick();
    assert.equal(app3.elements['account-status'].textContent, "The server did not take it: is the phone's date and time right?");
    // Reading the record refused: the server's rules do not let the app in (not the phone's clock).
    const refused = nativeApp({signInUser: ravi, failGet: 'PERMISSION_DENIED: Missing or insufficient permissions.'});
    const app4 = setup(stationFetcher(rows), null, refused.capacitor);
    await settle();
    await app4.elements['account-signin'].onclick();
    assert.equal(app4.elements['account-status'].textContent, 'The server refused the account check: please try again later.');
    assert.equal(refused.calls.set.length, 0);
    assert.equal(app4.store.has('safar-account'), false);
    // Google's sign-in itself failing (not cancelled, not offline): what it said is shown.
    const badSetup = nativeApp({signInError: 'Developer console is not set up correctly.'});
    const app5 = setup(stationFetcher(rows), null, badSetup.capacitor);
    await settle();
    await app5.elements['account-signin'].onclick();
    assert.equal(app5.elements['account-status'].textContent, 'Google sign-in did not work: Developer console is not set up correctly.');
    assert.equal(badSetup.calls.get.length, 0);
  }

  // Signed in on another phone before: the server's trial start holds, not a new one.
  {
    const start = Date.now() - 3.5 * DAY;
    const native = nativeApp({signInUser: ravi, records: {'safar_users/u1': {trialStart: start}}});
    const app = setup(stationFetcher(rows), null, native.capacitor);
    await settle();
    await app.elements['account-signin'].onclick();
    assert.equal(native.calls.set.length, 0);
    assert.equal(JSON.parse(app.store.get('safar-account')).trialStart, start);
    assert.equal(app.elements['account-state'].textContent, 'Signed in as ravi@example.com. Free trial: 4 days left.');
  }

  // The trial over: Start leads to the Account page; the log stays, and a journey going on goes on.
  {
    const start = Date.now() - 8 * DAY;
    const saved = {uid: 'u1', email: 'ravi@example.com', name: 'Ravi', trialStart: start, paidUntil: 0, checkedAt: Date.now(), seenAt: Date.now()};
    const native = nativeApp({user: ravi, records: {'safar_users/u1': {trialStart: start}}});
    const app = setup(stationFetcher(rows), [['safar-account', JSON.stringify(saved)],
      ['trainlog', JSON.stringify([{type: 'pass', name: 'Old Station', id: 'OLD', t: 1000}])]], native.capacitor);
    turnOn(app);
    await settle();
    assert.equal(native.calls.get.length, 0, 'checked within the day: not asked again');
    assert.equal(app.elements['page-account'].hidden, true);
    assert.match(app.elements['account-line'].textContent, /The free trial has ended/);
    app.elements.start.onclick();
    assert.equal(app.watches.length, 0);
    assert.equal(app.elements['page-account'].hidden, false);
    assert.equal(app.elements['account-status'].textContent, 'The free trial has ended: a subscription is needed to start a new journey.');
    assert.equal(JSON.parse(app.store.get('trainlog')).length, 1, 'the log is kept');
    // A journey that was going on when the page was opened again is taken up, trial or not.
    const resumed = setup(stationFetcher(rows), [['safar-account', JSON.stringify(saved)],
      ['safar-active', JSON.stringify({start: Date.now() - 60000, lastFixTime: Date.now() - 30000})],
      ['safar-stations-v2', JSON.stringify({catalog: rows, osm: []})]], native.capacitor);
    turnOn(resumed);
    await settle();
    assert.equal(resumed.watches.length, 1, 'the journey goes on');
    resumed.watches[0].success(fix(28, Date.now()));
    assert.equal(resumed.elements['page-account'].hidden, true);
  }

  // A subscription (paidUntil, written by the server) lets journeys start after the trial.
  {
    const paid = Date.now() + 20 * DAY;
    const native = nativeApp({user: ravi, records: {'safar_users/u1': {trialStart: Date.now() - 30 * DAY, paidUntil: paid}}});
    const app = setup(stationFetcher(rows), null, native.capacitor);
    await settle();
    assert.equal(native.calls.get.length, 1, 'signed in on the phone but nothing kept yet: asked');
    assert.match(app.elements['account-state'].textContent, /^Signed in as ravi@example\.com\. Subscription until /);
    app.elements.start.onclick();
    assert.equal(app.watches.length, 1);
  }

  // A day after the last check the server is asked again, and what it says now holds (here: paid meanwhile).
  {
    const start = Date.now() - 9 * DAY;
    const saved = {uid: 'u1', email: 'ravi@example.com', name: 'Ravi', trialStart: start, paidUntil: 0, checkedAt: Date.now() - 2 * DAY, seenAt: Date.now() - 2 * DAY};
    const native = nativeApp({user: ravi, records: {'safar_users/u1': {trialStart: start, paidUntil: Date.now() + 30 * DAY}}});
    const app = setup(stationFetcher(rows), [['safar-account', JSON.stringify(saved)]], native.capacitor);
    await settle();
    assert.equal(native.calls.get.length, 1);
    assert.ok(JSON.parse(app.store.get('safar-account')).paidUntil > Date.now());
    app.elements.start.onclick();
    assert.equal(app.watches.length, 1);
    // Offline then: the saved account goes on.
    const offline = nativeApp({user: ravi, failGet: 'offline'});
    const app2 = setup(stationFetcher(rows), [['safar-account', JSON.stringify({...saved, trialStart: Date.now() - DAY})]], offline.capacitor);
    await settle();
    assert.equal(app2.elements['account-status'].textContent, 'Could not check now (no network?): the saved account is in use.');
    assert.equal(app2.elements['account-state'].textContent, 'Signed in as ravi@example.com. Free trial: 6 days left.');
    app2.elements.start.onclick();
    assert.equal(app2.watches.length, 1);
    // Refused by the server then: the saved account goes on too.
    const refused = nativeApp({user: ravi, failGet: 'PERMISSION_DENIED: Missing or insufficient permissions.'});
    const app3 = setup(stationFetcher(rows), [['safar-account', JSON.stringify({...saved, trialStart: Date.now() - DAY})]], refused.capacitor);
    await settle();
    assert.equal(app3.elements['account-status'].textContent, 'The server refused the account check: the saved account is in use.');
    assert.ok(app3.store.has('safar-account'));
    app3.elements.start.onclick();
    assert.equal(app3.watches.length, 1);
  }

  // The phone's clock put back does not bring days back: the latest time seen counts.
  {
    const start = Date.now() - 10 * DAY;
    const saved = {uid: 'u1', email: '', name: 'Ravi', trialStart: start, paidUntil: 0, checkedAt: Date.now(), seenAt: Date.now() + 5 * DAY};
    const native = nativeApp({user: ravi, records: {'safar_users/u1': {trialStart: start}}});
    const app = setup(stationFetcher(rows), [['safar-account', JSON.stringify({...saved, trialStart: Date.now() - 4 * DAY})]], native.capacitor);
    turnOn(app);
    await settle();
    // Four days into the trial by the phone's clock, but a time five days on was seen: the trial counts as over.
    assert.match(app.elements['account-state'].textContent, /^Signed in as Ravi\. The free trial has ended/);
    app.elements.start.onclick();
    assert.equal(app.watches.length, 0);
  }

  // Signed out elsewhere (no user any more): the saved account is dropped.
  {
    const saved = {uid: 'u1', email: 'ravi@example.com', name: 'Ravi', trialStart: Date.now(), paidUntil: 0, checkedAt: 0, seenAt: Date.now()};
    const native = nativeApp({user: null});
    const app = setup(stationFetcher(rows), [['safar-account', JSON.stringify(saved)]], native.capacitor);
    await settle();
    assert.equal(app.store.has('safar-account'), false);
    assert.match(app.elements['account-state'].textContent, /^Not signed in/);
  }

  // The owner's account (its email's SHA-256 in ACCOUNT_UNLIMITED, whatever the letters' case): neither the trial nor
  // the subscription holds it back, with both stages on and the trial long over; also when the app opens again.
  {
    const owner = {uid: 'o1', email: 'Owner@Example.com', displayName: 'Owner'};
    const sha = createHash('sha256').update('owner@example.com').digest('hex');
    const records = {'safar_users/o1': {trialStart: Date.now() - 30 * DAY}};
    const native = nativeApp({signInUser: owner, records});
    const app = setup(stationFetcher(rows), null, native.capacitor);
    turnOn(app);
    vm.runInContext(`ACCOUNT_UNLIMITED.push('${sha}');`, app.context);
    await settle();
    await app.elements['account-signin'].onclick();
    assert.equal(app.elements['account-state'].textContent, 'Signed in as Owner@Example.com. No trial or subscription needed for this account.');
    assert.equal(JSON.parse(app.store.get('safar-account')).unlimited, true);
    app.elements['back-account'].onclick();
    app.elements.start.onclick();
    assert.equal(app.watches.length, 1, 'the owner starts a journey');
    const again = setup(stationFetcher(rows), [['safar-account', app.store.get('safar-account')]], nativeApp({user: owner, records}).capacitor);
    turnOn(again);
    await settle();
    again.elements.start.onclick();
    assert.equal(again.watches.length, 1, 'and again after the app is opened anew');
    // The same, signed in as someone else: held back.
    const other = nativeApp({signInUser: ravi, records: {'safar_users/u1': {trialStart: Date.now() - 30 * DAY}}});
    const app2 = setup(stationFetcher(rows), null, other.capacitor);
    turnOn(app2);
    vm.runInContext(`ACCOUNT_UNLIMITED.push('${sha}');`, app2.context);
    await settle();
    await app2.elements['account-signin'].onclick();
    assert.equal(JSON.parse(app2.store.get('safar-account')).unlimited, false);
    app2.elements['back-account'].onclick();
    app2.elements.start.onclick();
    assert.equal(app2.watches.length, 0);
  }

  // As shipped now (no stage on): the signed app only asks. Not signed in, the Account page does not open by itself
  // and Start starts a journey; the line under Start says that signing in will be needed later.
  {
    const native = nativeApp({signInUser: ravi});
    const app = setup(stationFetcher(rows), null, native.capacitor);
    await settle();
    assert.equal(app.elements['page-account'].hidden, true);
    assert.equal(app.elements['account-line'].hidden, false);
    assert.equal(app.elements['account-line'].textContent, 'Not signed in. Signing in with Google will be needed later; for now journeys start without it.');
    app.elements.start.onclick();
    assert.equal(app.watches.length, 1, 'a journey starts without an account');
    assert.equal(app.elements['page-account'].hidden, true);
    // Signing in works all the same, and makes the server's record.
    app.elements.stop.onclick();
    await app.elements['account-signin'].onclick();
    assert.equal(native.calls.set.length, 1);
    assert.equal(app.elements['account-state'].textContent, 'Signed in as ravi@example.com. Free trial: 7 days left.');
  }
  // As shipped now, the trial over: Start starts a journey, and the line says so.
  {
    const start = Date.now() - 8 * DAY;
    const saved = {uid: 'u1', email: 'ravi@example.com', name: 'Ravi', trialStart: start, paidUntil: 0, checkedAt: Date.now(), seenAt: Date.now()};
    const native = nativeApp({user: ravi, records: {'safar_users/u1': {trialStart: start}}});
    const app = setup(stationFetcher(rows), [['safar-account', JSON.stringify(saved)]], native.capacitor);
    await settle();
    assert.equal(app.elements['account-line'].textContent,
      'Signed in as ravi@example.com. The free trial has ended; subscriptions have not started yet, so journeys start as before.');
    app.elements.start.onclick();
    assert.equal(app.watches.length, 1, 'the journey starts');
    assert.equal(app.elements['page-account'].hidden, true);
  }
  // Only the sign-in stage on: Start needs a signed-in account, but not a subscription after the trial.
  {
    const native = nativeApp({signInUser: ravi});
    const app = setup(stationFetcher(rows), null, native.capacitor);
    turnOn(app, 'signInRequired');
    await settle();
    assert.equal(app.elements['page-account'].hidden, false, 'the Account page opens by itself');
    app.elements['back-account'].onclick();
    app.elements.start.onclick();
    assert.equal(app.watches.length, 0);
    const start = Date.now() - 8 * DAY;
    const saved = {uid: 'u1', email: 'ravi@example.com', name: 'Ravi', trialStart: start, paidUntil: 0, checkedAt: Date.now(), seenAt: Date.now()};
    const later = nativeApp({user: ravi, records: {'safar_users/u1': {trialStart: start}}});
    const app2 = setup(stationFetcher(rows), [['safar-account', JSON.stringify(saved)]], later.capacitor);
    turnOn(app2, 'signInRequired');
    await settle();
    app2.elements.start.onclick();
    assert.equal(app2.watches.length, 1, 'signed in, the trial over: the journey starts');
  }
};
