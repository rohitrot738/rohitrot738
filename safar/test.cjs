// The app's checks: node safar/test.cjs (SAFAR_FILES=separate: the page's files one by one, as a browser loads
// safar/index.html; SAFAR_LOG=all: the page's console as it comes). Each file of tests/ checks one part of the app.
const {pageMessages} = require('./tests/helpers.cjs');

const PARTS = ['journey-log', 'stations-and-routes', 'detection', 'clock', 'my-stations', 'menu-pages', 'train-details', 'bpc', 'crew', 'pdf', 'log-history', 'weak-gps', 'background', 'destination', 'log-order', 'way-names', 'account', 'english'];

(async () => {
  for (const part of PARTS) await require(`./tests/${part}.cjs`)();
  console.log('Safar tracker checks passed');
})().catch(err => {
  const last = pageMessages.slice(-20);
  if (last.length) console.error(`The page's last ${last.length} console messages:`);
  for (const [kind, items] of last) console.error(`  [${kind}]`, ...items.map(item => (item instanceof Error ? item.message : item)));
  console.error(err);
  process.exitCode = 1;
});

