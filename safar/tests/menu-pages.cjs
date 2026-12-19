// The menu (☰) and its pages: train details, settings, profile, themes, update, about, the privacy policy, the terms
// and the licenses.
const {assert, html, setup, flush, stationFetcher} = require('./helpers.cjs');

module.exports = async () => {
  // ---- The menu (☰). Each of its pages takes the place of the screen it was opened from; Back returns to that screen,
  // and a route put in use from a page opens the main screen.
  const withMenu = setup(stationFetcher([['TST', 'Test Station', 28, 77], ['NXT', 'Next Station', 28.1, 77]]));
  await flush();
  const PAGES = ['train', 'history', 'settings', 'profile', 'mine', 'theme', 'update', 'about', 'privacy', 'terms', 'licenses'];
  const screensHidden = app => ['route-screen', 'main-screen'].map(id => app.elements[id].hidden);
  const pagesShown = app => [...PAGES, 'places', 'account'].filter(page => app.elements['page-' + page].hidden === false);
  assert.deepEqual(screensHidden(withMenu), [false, true]);
  withMenu.elements['menu-open'].onclick();
  assert.deepEqual([withMenu.elements.menu.hidden, withMenu.elements['menu-shade'].hidden], [false, false]);
  withMenu.elements['menu-shade'].onclick();
  assert.deepEqual([withMenu.elements.menu.hidden, withMenu.elements['menu-shade'].hidden], [true, true]);
  for (const page of PAGES) {
    withMenu.elements['menu-open'].onclick();
    withMenu.elements['menu-' + page].onclick();
    assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu), withMenu.elements.menu.hidden, withMenu.elements['menu-shade'].hidden],
      [[page], [true, true], true, true], page);
    withMenu.elements['back-' + page].onclick();
    assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [false, true]], page);
  }
  withMenu.elements['mine-open'].onclick();
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [['mine'], [true, true]]);
  for (const code of ['TST', 'NXT']) {
    withMenu.elements['hand-station'].value = code;
    withMenu.elements['hand-station'].oninput();
    withMenu.elements['hand-station-options'].children[0].onclick();
    withMenu.elements['hand-add'].onclick();
  }
  withMenu.context.document.getElementById('hand-name').value = '';   // a box the app has not touched yet
  withMenu.elements['hand-use'].onclick();
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [true, false]]);
  withMenu.elements['menu-open'].onclick();
  withMenu.elements['menu-about'].onclick();
  withMenu.elements['back-about'].onclick();
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [true, false]]);
  // The phone's Back button (the Android side asks the page first): it closes the menu, then the page, and is
  // otherwise the phone's own.
  withMenu.elements['menu-open'].onclick();
  assert.equal(withMenu.context.window.safarBack(), true);
  assert.equal(withMenu.elements.menu.hidden, true);
  withMenu.elements['menu-open'].onclick();
  withMenu.elements['menu-theme'].onclick();
  assert.equal(withMenu.context.window.safarBack(), true);
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [true, false]]);
  assert.equal(withMenu.context.window.safarBack(), false);
  // The Privacy policy and the Terms and conditions are in the menu, and are opened from About and from Account too;
  // from there, Back (and the phone's Back button) returns to that page, and that page's Back to the screen.
  for (const from of ['about', 'account']) for (const page of ['privacy', 'terms']) {
    withMenu.elements['menu-open'].onclick();
    withMenu.elements['menu-' + from].onclick();
    withMenu.elements[`${from}-${page}`].onclick();
    assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[page], [true, true]], `${from} to ${page}`);
    withMenu.elements['back-' + page].onclick();
    assert.deepEqual(pagesShown(withMenu), [from], `Back from ${page} to ${from}`);
    withMenu.elements[`${from}-${page}`].onclick();
    assert.equal(withMenu.context.window.safarBack(), true);
    assert.deepEqual(pagesShown(withMenu), [from], `the phone's Back from ${page} to ${from}`);
    withMenu.elements['back-' + from].onclick();
    assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [true, false]], `Back from ${from}`);
  }
  // What they say: whom to write to, that the location and everything else stay on the phone, what a Google sign-in
  // and the update check send, and that the app is not Indian Railways' and can be wrong.
  const pageText = id => html.slice(html.indexOf(`id="page-${id}"`), html.indexOf('</section>', html.indexOf(`id="page-${id}"`)));
  for (const words of [/Last updated \d+ \w+ 20\d\d/, /araj5945@gmail\.com/, /Kept on your phone only/, /Your location\./,
    /None of this is sent/, /your remarks on stops/, /the train details you fill in/, /Firebase Authentication/, /GitHub \(github\.com\)/, /No advertising, no analytics/,
    /"Allow all the time"/, /under 18/, /within 30 days/, /Google's ML Kit reads the picture's text/, /deletes the picture; it sends nothing anywhere/,
    /developers\.google\.com\/ml-kit\/terms/, /No camera or photos permission/]) assert.match(pageText('privacy'), words);
  assert.doesNotMatch(pageText('privacy'), /It does not read your contacts, photos/);
  for (const words of [/Last updated \d+ \w+ 20\d\d/, /araj5945@gmail\.com/, /not an app of Indian Railways/,
    /logged early, late, twice or not at all/, /"Scan BPC" can misread a BPC/, /free trial of 7 days/, /"as is"/, /laws of India/])
    assert.match(pageText('terms'), words);
  assert.match(pageText('account'), /Signing in means you agree to the Terms and conditions and the Privacy policy/);
  // The Licenses, in the menu and from About (Back returns there): the software and the data the app is made with,
  // each with its licence, and the MIT and Apache licences' texts.
  withMenu.elements['menu-open'].onclick();
  withMenu.elements['menu-about'].onclick();
  withMenu.elements['about-licenses'].onclick();
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [['licenses'], [true, true]]);
  withMenu.elements['back-licenses'].onclick();
  assert.deepEqual(pagesShown(withMenu), ['about']);
  withMenu.elements['back-about'].onclick();
  assert.deepEqual([pagesShown(withMenu), screensHidden(withMenu)], [[], [true, false]]);
  for (const words of [/Capacitor<\/b>[^<]*: MIT License, Copyright \(c\) 2017-present Drifty Co\./, /MIT License, Copyright 2021 James Diacono/,
    /Apache License 2\.0, Copyright 2022 Robin Genz/, /The Android Open Source Project/, /ML Kit Terms/, /DataMeet's list of Indian railway stations, CC0 1\.0/,
    /© OpenStreetMap contributors, under the Open Database License \(ODbL\) 1\.0/, /Wikidata, CC0 1\.0/, /no licence is stated with it/,
    /The above copyright notice and this permission notice shall be included/, /TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION/,
    /END OF TERMS AND CONDITIONS/]) assert.match(pageText('licenses'), words);
  // The full-screen clock has no menu button.
  assert.match(html, /body\.clockmode #menu-open\{display:none\}/);

  // ---- Settings: the train (the same choice as by Start). Profile: a name, a mobile number and an email address, kept
  // on this phone only.
  const settings = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  await flush();
  settings.elements['set-goods'].onchange();
  assert.deepEqual([settings.store.get('safar-train'), settings.elements['train-goods'].className, settings.elements['set-goods'].checked,
    settings.elements['set-mail'].checked], ['goods', 'on', true, false]);
  settings.elements['train-mail'].onclick();
  assert.deepEqual([settings.elements['set-mail'].checked, settings.elements['set-goods'].checked], [true, false]);
  const box = id => settings.context.document.getElementById(id);
  box('profile-name').value = '  Asha   Verma ';
  box('profile-mobile').value = '+91 98765 43210';
  box('profile-email').value = 'asha@example.com';
  box('profile-save').onclick();
  const asha = {name: 'Asha Verma', mobile: '9876543210', email: 'asha@example.com'};
  assert.deepEqual(JSON.parse(settings.store.get('safar-profile')), asha);
  assert.equal(box('profile-status').textContent, 'Saved on this phone.');
  assert.deepEqual(['profile-name', 'profile-mobile', 'profile-email'].map(id => box(id).value), ['Asha Verma', '9876543210', 'asha@example.com']);
  box('profile-mobile').value = '098765-43211';
  box('profile-save').onclick();
  assert.deepEqual([JSON.parse(settings.store.get('safar-profile')).mobile, box('profile-status').textContent], ['9876543211', 'Saved on this phone.']);
  box('profile-mobile').value = '9876543210';
  box('profile-save').onclick();
  box('profile-mobile').value = '12345';
  box('profile-save').onclick();
  assert.equal(box('profile-status').textContent, 'The mobile number has 10 digits.');
  box('profile-mobile').value = '';
  box('profile-email').value = 'asha@example';
  box('profile-save').onclick();
  assert.equal(box('profile-status').textContent, 'The email address is not right.');
  assert.deepEqual(JSON.parse(settings.store.get('safar-profile')), asha);
  const keep = settings.context.localStorage.setItem;
  settings.context.localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  box('profile-email').value = 'asha@example.org';
  box('profile-save').onclick();
  assert.equal(box('profile-status').textContent, 'Not saved: the phone has no room for it.');
  settings.context.localStorage.setItem = keep;
  // Back when the app is opened again; anything else kept leaves the boxes empty.
  const profileKept = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-profile', JSON.stringify(asha)]]);
  assert.deepEqual(['profile-name', 'profile-mobile', 'profile-email'].map(id => profileKept.elements[id].value), ['Asha Verma', '9876543210', 'asha@example.com']);
  for (const junk of ['{x', 'null', JSON.stringify({name: 7, mobile: null, email: ['x']})]) {
    const profileBroken = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-profile', junk]]);
    assert.deepEqual(['profile-name', 'profile-mobile', 'profile-email'].map(id => profileBroken.elements[id].value), ['', '', ''], junk);
  }

  // ---- Themes: twelve, each setting the page's colours (the clock keeps its own dark colours). Every pair of colours
  // that text is shown in reads clearly (WCAG contrast 4.5 or more). The choice is kept and comes back.
  const themed = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  await flush();
  const themeRows = () => themed.elements['theme-list'].children;
  const rootStyle = themed.context.document.documentElement.style;
  assert.deepEqual(themeRows().map(b => b.children[1].textContent), ['Night', 'Light', 'Black', 'Ocean', 'Forest', 'Maroon', 'Purple', 'Teal',
    'Charcoal', 'Saffron', 'Sepia', 'High contrast']);
  assert.deepEqual([themeRows()[0].className, themeRows()[0].ariaPressed, rootStyle['--bg']], ['theme on', 'true', '#0f172a']);
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  for (let i = 0; i < 12; i++) {
    themeRows()[i].onclick();
    const v = name => rootStyle['--' + name];
    assert.deepEqual(Object.keys(rootStyle).filter(k => k.startsWith('--')).sort(),
      ['--accent', '--alt', '--bg', '--card', '--muted', '--on-accent', '--on-alt', '--raised', '--text'], i);
    for (const [fore, back] of [['text', 'bg'], ['text', 'card'], ['muted', 'card'], ['on-accent', 'accent'], ['on-alt', 'alt'], ['on-alt', 'raised']])
      assert.ok(contrast(v(fore), v(back)) >= 4.5, `${themeRows()[i].children[1].textContent}: ${fore} on ${back}`);
    assert.deepEqual(themeRows().map(b => b.className), Array.from({length: 12}, (_, j) => (j === i ? 'theme on' : 'theme')));
  }
  themeRows()[1].onclick();
  assert.deepEqual([rootStyle['--bg'], rootStyle['--text'], themed.store.get('safar-theme')], ['#f1f5f9', '#0f172a', 'light']);
  assert.equal(setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-theme', 'light']]).context.document.documentElement.style['--bg'], '#f1f5f9');
  assert.equal(setup(stationFetcher([['TST', 'Test Station', 28, 77]]), [['safar-theme', 'nope']]).context.document.documentElement.style['--bg'], '#0f172a');
  assert.match(html, /#clock-card\{background:#1e293b;color:#e2e8f0\}/);
  // In the full-screen clock the card lies over the whole screen, the speed dial under it: there it is see-through, or
  // its own background hides the dial (as in version 100141, whose card colour outranked the clock's 'transparent').
  assert.match(html, /body\.clockmode #clock-card\{background:transparent\}/);
  // The speed dial keeps its dark face in every theme, so its number keeps its own light colour: on a light theme the
  // page's dark text vanished on it.
  assert.match(html, /\.speedo\{[^}]*color:#e2e8f0/);
  // A box shows its edge on a light theme too (white boxes on white cards), a box of several lines too.
  assert.match(html, /input:not\(\[type=checkbox\]\):not\(\[type=radio\]\),select,textarea\{border:1px solid var\(--muted\)\}/);
  assert.match(html, /body\.clockmode::before\{[^}]*background:#0f172a\}/);

  // ---- Update: the version installed, and a check made now; the Android side offers the download or the install as it
  // does by itself, and says what it found.
  let updateAnswer = {state: 'latest', installed: 100136, latest: 100136};
  const updater = {
    isNativePlatform: () => true,
    registerPlugin: name => (name === 'SafarBuffer' ? {
      drain: async () => ({fixes: []}), clear: async () => {},
      appInfo: async () => ({versionName: '1.0.100136', versionCode: 100136}),
      checkUpdate: async () => { if (updateAnswer instanceof Error) throw updateAnswer; return updateAnswer; }
    } : null)
  };
  const updates = setup(stationFetcher([['TST', 'Test Station', 28, 77]]), null, updater);
  await flush();
  assert.equal(updates.elements['update-version'].textContent, 'Installed: version 100136');
  const checkSaid = async answer => {
    updateAnswer = answer;
    const checking = updates.elements['update-check'].onclick();
    assert.equal(updates.elements['update-status'].textContent, 'Checking...');
    await checking;
    return updates.elements['update-status'].textContent;
  };
  assert.equal(await checkSaid({state: 'latest', installed: 100136, latest: 100136}), 'You have the latest version (100136).');
  assert.equal(await checkSaid({state: 'newer', installed: 100136, latest: 100138}), 'Version 100138 is out: Android shows its download.');
  assert.equal(await checkSaid({state: 'ready', installed: 100136, latest: 100138}), 'Version 100138 has downloaded: Android asks to install it.');
  assert.equal(await checkSaid({state: 'running', installed: 100136, latest: 100138}), 'Version 100138 is downloading.');
  assert.equal(await checkSaid({state: 'debug', installed: 100136, latest: 0}), 'This is a test build: it does not update itself.');
  assert.equal(await checkSaid({state: 'failed', installed: 100136, latest: 0}), 'Could not check: is the phone online?');
  assert.equal(await checkSaid(new Error('no network')), 'Could not check: is the phone online?');
  // About: the app, its version and where its stations come from.
  assert.equal(updates.elements['about-version'].textContent, 'Version 100136');
  const aboutPage = html.slice(html.indexOf('id="page-about"'), html.indexOf('</section>', html.indexOf('id="page-about"')));
  for (const words of [/Safar Saathi/, /DataMeet \(CC0\)/, /OpenStreetMap contributors/, /stays on this phone/]) assert.match(aboutPage, words);
  // In a browser there is no app to update.
  const inBrowser = setup(stationFetcher([['TST', 'Test Station', 28, 77]]));
  await flush();
  assert.equal(inBrowser.elements['update-version'].textContent, 'This is the web page, not the Android app.');
  assert.equal(inBrowser.elements['about-version'].textContent, 'The web page');
  await inBrowser.elements['update-check'].onclick();
  assert.equal(inBrowser.elements['update-status'].textContent, 'Updates come with the Android app.');
};
