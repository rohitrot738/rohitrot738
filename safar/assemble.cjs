// Puts the page together as one file, as the app ships it: index.html with app.css in its <style> and the files of
// js/ (in the order index.html loads them) in one <script>. One script, as the page always was: its functions and
// values are shared by all its parts whatever their order. scripts/build_www.sh writes it for the APK, and test.cjs
// tests it.
//   node safar/assemble.cjs <out.html>
const fs = require('fs');
const path = require('path');

const STYLE_LINK = '<link rel="stylesheet" href="app.css">';
const SCRIPTS = /(?:<script src="(js\/[\w.-]+\.js)"><\/script>\n?)+/;

function assemble(dir = __dirname) {
  const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  if (page.split(STYLE_LINK).length !== 2) throw new Error('index.html must link app.css once');
  const tags = SCRIPTS.exec(page);
  if (!tags || SCRIPTS.exec(page.slice(tags.index + tags[0].length))) throw new Error('index.html must load js/ in one block');
  const files = [...tags[0].matchAll(/src="([^"]+)"/g)].map(m => m[1]);
  const script = files.map(file => fs.readFileSync(path.join(dir, file), 'utf8')).join('');
  const css = fs.readFileSync(path.join(dir, 'app.css'), 'utf8');
  const end = tags[0].endsWith('\n') ? '\n' : '';
  return page.slice(0, tags.index).replace(STYLE_LINK, () => `<style>\n${css}</style>`) +
    `<script>\n${script}</script>${end}` + page.slice(tags.index + tags[0].length);
}

// The page's script files, in order, as index.html loads them.
function scriptFiles(dir = __dirname) {
  const page = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  return [...SCRIPTS.exec(page)[0].matchAll(/src="([^"]+)"/g)].map(m => path.join(dir, m[1]));
}

module.exports = {assemble, scriptFiles};

if (require.main === module) {
  const out = process.argv[2];
  if (!out) { console.error('usage: node safar/assemble.cjs <out.html>'); process.exit(2); }
  fs.writeFileSync(out, assemble());
}
