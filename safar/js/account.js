// ---- The account: a Google sign-in and a free trial of 7 days, then a subscription. Once the stages below are on, a
// new journey (Start) needs one of the two; a journey going on is never stopped, and the log, the CSV and everything
// else stay open.
//
// The trial starts when the account is first signed in, at the time the server takes (Firestore's rules let a new
// record in only with a start within 5 minutes of the server's own clock; see firebase/safar-users.rules), so neither
// a phone clock put back nor the app installed again starts it anew. What the server said is kept on the phone, so
// the app works without a network on the train; it asks again once a day when it can. A subscription is a paidUntil
// the server writes (the app cannot); it comes with the payments.
//
// Only the signed Android app asks for it: the web page and test builds (debug, signed with another key, where Google's
// sign-in cannot work) have no account and are not held back.
//
// What the account holds back comes in stages, so that nothing stops the app before it has been seen to work:
// - signInRequired: Start needs a signed-in account. To be turned on once sign-in has worked on a real phone.
// - subscriptionRequired: after the trial, Start needs a subscription (and so a sign-in). To be turned on with the
//   payments: before them a subscription cannot be bought.
// Until then the account only asks: the Account page is in the menu, the line under Start says where it stands, and
// a journey starts whether or not anyone signed in and whatever the trial says.
const ACCOUNT_RULES = {signInRequired: false, subscriptionRequired: false};
const ACCOUNT_KEY = 'safar-account', TRIAL_DAYS = 7, DAY_MS = 86400000, ACCOUNT_RECHECK = DAY_MS;
// Accounts that neither the trial nor the subscription holds back: the app owner's. Each is the SHA-256 of the
// account's email in lower case, not the email itself, since the app and its code are public.
const ACCOUNT_UNLIMITED = ['0ca6dd797b3382c08d4a0134f33be8955ba36b7e9420e42c83ea241a1922010e'];
const ACCOUNT_COLLECTION = 'safar_users';
let account = readAccount();
let accountInApp = false, accountBusy = false;

function readAccount() {
  try {
    const saved = JSON.parse(localStorage.getItem(ACCOUNT_KEY) || 'null');
    return saved && typeof saved.uid === 'string' && Number.isFinite(saved.trialStart) ? saved : null;
  } catch (e) { console.warn('Not read: ' + ACCOUNT_KEY, e); return null; }
}
function saveAccount(next) {
  account = next;
  try { if (next) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(next)); else localStorage.removeItem(ACCOUNT_KEY); }
  catch (e) { console.warn('Account not saved', e); }
}
// The time as the app counts it for the trial: the phone's, but never before a time it has already seen, so that
// putting the clock back does not bring days back.
function accountNow() {
  const now = Date.now();
  return account && Number.isFinite(account.seenAt) && account.seenAt > now ? account.seenAt : now;
}
function trialEnd(a = account) { return a ? a.trialStart + TRIAL_DAYS * DAY_MS : 0; }
function accessUntil(a = account) {
  if (!a) return 0;
  return a.unlimited === true ? Infinity : Math.max(trialEnd(a), Number(a.paidUntil) || 0);
}
// Whether an email is one of ACCOUNT_UNLIMITED (false when it cannot be worked out).
async function unlimitedEmail(email) {
  if (!email) return false;
  try {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(email).trim().toLowerCase()));
    const hex = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
    return ACCOUNT_UNLIMITED.includes(hex);
  } catch (e) { console.warn('The email could not be checked', e); return false; }
}
function signInNeeded() { return ACCOUNT_RULES.signInRequired || ACCOUNT_RULES.subscriptionRequired; }
function accessOk() {
  if (!accountInApp) return true;
  if (!account) return !signInNeeded();
  return !ACCOUNT_RULES.subscriptionRequired || accountNow() < accessUntil();
}
function daysLeft(until) { return Math.max(0, Math.ceil((until - accountNow()) / DAY_MS)); }

// What the account says, for the Account page and the line under Start.
function accountText() {
  if (!account) {
    return signInNeeded() ? 'Not signed in. Sign in with Google to start a journey: the first 7 days are free.'
      : 'Not signed in. Signing in with Google will be needed later; for now journeys start without it.';
  }
  const who = account.email || account.name || 'your Google account';
  if (account.unlimited === true) return `Signed in as ${who}. No trial or subscription needed for this account.`;
  const paid = Number(account.paidUntil) || 0;
  if (paid > accountNow()) return `Signed in as ${who}. Subscription until ${new Date(paid).toLocaleDateString('en-IN')}.`;
  const left = daysLeft(trialEnd());
  if (left > 0) return `Signed in as ${who}. Free trial: ${left} ${left === 1 ? 'day' : 'days'} left.`;
  return ACCOUNT_RULES.subscriptionRequired
    ? `Signed in as ${who}. The free trial has ended: a subscription is needed to start a new journey. Your log and CSV stay open.`
    : `Signed in as ${who}. The free trial has ended; subscriptions have not started yet, so journeys start as before.`;
}
function renderAccount(status) {
  $('account-state').textContent = accountText();
  $('account-signin').hidden = !!account;
  $('account-signout').hidden = !account;
  $('account-check').hidden = !account;
  if (status !== undefined) $('account-status').textContent = status;
  const line = $('account-line');
  line.hidden = !accountInApp;
  line.textContent = accountInApp ? accountText() : '';
}

// Asks the server: the signed-in user (or, with signIn, Google's sign-in first) and its record, which is made with
// the trial's start the first time. Answers what to tell the user.
async function refreshAccount({signIn = false} = {}) {
  const auth = nativePlugin('FirebaseAuthentication'), db = nativePlugin('FirebaseFirestore');
  if (!auth || !db) return 'Signing in works in the Android app.';
  if (accountBusy) return 'Please wait…';
  accountBusy = true;
  // What was being done when it went wrong: Google's sign-in, reading the record or making it. The server refusing a
  // read means its rules do not let the app in; refusing the new record, that the phone's clock is far off.
  let step = 'sign-in';
  try {
    const user = signIn ? (await auth.signInWithGoogle())?.user : (await auth.getCurrentUser())?.user;
    if (!user?.uid) {
      if (!signIn) saveAccount(null);
      return signIn ? 'Not signed in.' : '';
    }
    const reference = `${ACCOUNT_COLLECTION}/${user.uid}`;
    step = 'read';
    let data = (await db.getDocument({reference}))?.snapshot?.data;
    if (!data) {
      step = 'create';
      await db.setDocument({reference, data: {trialStart: Date.now()}});
      step = 'read';
      data = (await db.getDocument({reference}))?.snapshot?.data;
    }
    const trialStart = Number(data?.trialStart);
    if (!Number.isFinite(trialStart)) throw new Error('The account record has no trial start');
    const unlimited = await unlimitedEmail(user.email);
    const now = Date.now();
    saveAccount({uid: user.uid, email: user.email || '', name: user.displayName || '', trialStart,
      paidUntil: Number(data.paidUntil) || 0, unlimited, checkedAt: now, seenAt: Math.max(now, account?.seenAt || 0)});
    return signIn ? 'Signed in.' : 'Checked just now.';
  } catch (e) {
    console.warn('Account not reached', e);
    const text = String(e?.message || e);
    if (/cancel/i.test(text)) return 'Sign-in was cancelled.';
    const offline = /network|offline|unavailable|timed? ?out|unreachable/i.test(text);
    if (step === 'sign-in' && signIn && !offline) return `Google sign-in did not work: ${text}`;
    if (step === 'create' && /permission|denied/i.test(text)) return "The server did not take it: is the phone's date and time right?";
    if (/permission|denied/i.test(text)) {
      return account ? 'The server refused the account check: the saved account is in use.'
        : 'The server refused the account check: please try again later.';
    }
    return account ? 'Could not check now (no network?): the saved account is in use.' : 'Could not sign in: is the phone online?';
  } finally {
    accountBusy = false;
  }
}

async function signInAccount() {
  $('account-status').textContent = 'Signing in…';
  renderAccount(await refreshAccount({signIn: true}));
}
async function checkAccount() {
  $('account-status').textContent = 'Checking…';
  renderAccount(await refreshAccount());
}
async function signOutAccount() {
  if (tracking) { renderAccount('Press Stop before signing out.'); return; }
  try { await nativePlugin('FirebaseAuthentication')?.signOut(); } catch (e) { console.warn('Sign-out failed', e); }
  saveAccount(null);
  renderAccount('Signed out.');
}

// Start pressed: false (and the Account page opened, saying why) when no new journey may begin.
function accountAllowsStart() {
  if (accessOk()) return true;
  renderAccount(account ? 'The free trial has ended: a subscription is needed to start a new journey.'
    : 'Sign in with Google to start a journey: the first 7 days are free.');
  openPage('account');
  return false;
}

// When the page opens: is this the signed Android app with sign-in in it? Then the account is shown, a time seen is
// kept, and the server asked again when a day has gone by. Without an account, once a sign-in is needed, the Account
// page opens by itself.
async function initAccount() {
  let info = null;
  try { info = await nativePlugin('SafarBuffer')?.appInfo?.(); } catch (e) { info = null; }
  accountInApp = !!(info && info.debug === false && nativePlugin('FirebaseAuthentication') && nativePlugin('FirebaseFirestore'));
  if (account) saveAccount({...account, seenAt: Math.max(Date.now(), account.seenAt || 0)});
  renderAccount();
  if (!accountInApp) return;
  if (!account && !tracking && signInNeeded()) openPage('account');
  if (!account || Date.now() - (account.checkedAt || 0) > ACCOUNT_RECHECK) renderAccount(await refreshAccount());
}
