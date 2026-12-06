// Everything the app shows is in English.
const {fs, assert, SAFAR, html, script} = require('./helpers.cjs');

module.exports = async () => {
  // ---- Everything the app shows is in English (its name, Safar Saathi, aside): the page's text, placeholders and
  // labels, every message its script writes, and the native side's dialogs, toasts and notifications.
  const HINGLISH = new RegExp('\\b(' + ['karein', 'karo', 'kare', 'karke', 'karne', 'karna', 'kar', 'kiya', 'kiye', 'nahi',
    'nahin', 'hai', 'hain', 'mein', 'aur', 'abhi', 'pehle', 'baad', 'agla', 'agle', 'nazdiki', 'nazdeeki', 'safar', 'samay',
    'ghadi', 'tarikh', 'gola', 'shuru', 'antim', 'apna', 'raste', 'rasta', 'ruka', 'ruki', 'rukne', 'anumaan', 'disha',
    'dobara', 'pichla', 'pichle', 'naya', 'taiyar', 'koshish', 'chalu', 'chahiye', 'sakte', 'saka', 'sakti', 'jaisa',
    'lagbhag', 'khaali', 'khali', 'dhoondh', 'kholein', 'theek', 'bada', 'chhota', 'padhe', 'hua', 'hui', 'rahe', 'raha',
    'rahi', 'wali', 'wala', 'kuch', 'koi', 'sab', 'sabse', 'bina', 'zaroori', 'jis', 'jiska', 'uska', 'kiska', 'hata',
    'hatayein', 'hatane', 'badalne', 'badlein', 'likhein', 'likhkar', 'neeche', 'aayi', 'chunkar', 'chunein', 'chuna',
    'chunna', 'dekhein', 'mila', 'mili', 'jodein', 'joda', 'jodne', 'dabayein', 'banayein', 'banega', 'bana', 'gaya',
    'gayi', 'ho', 'ka', 'ki', 'ke', 'ko', 'se', 'tak', 'ya', 'yahi', 'phir', 'sahi', 'intezar', 'aasman', 'khule',
    'jayein', 'laga', 'hokar', 'jaana', 'chhod', 'paas', 'paar', 'dono', 'alag', 'ek', 'beech', 'doosra', 'liye',
    'sambhavit', 'nirdharit', 'purani', 'chhoot', 'chhooti', 'maangega', 'pushti', 'sawaal', 'aayega', 'poora', 'ab',
    'dein', 'dikhega', 'hoga', 'hogi', 'wahi', 'yeh', 'tha', 'thi', 'aaya', 'padh', 'paye', 'dabaiye', 'hue',
    'gola', 'rang', 'badal', 'kam', 'zaroorat', 'baaki', 'adhoora', 'aane', 'naam', 'bahut', 'jab', 'tab', 'kya', 'bhi',
    'sirf', 'apni', 'apne', 'upar', 'andar', 'zyada', 'thoda', 'pura', 'poori', 'dabakar', 'chalne', 'rukna', 'intezaar'].join('|') + ')\\b', 'i');
  // The texts in a script (JavaScript or Java): its strings and the text of its templates, with the strings inside
  // a template's ${...} too (read the same way), and not its comments or regular expressions.
  function texts(code) {
    const found = [];
    // Reads from i to the end, or (inner) to the } that closes a template's ${, and gives where it stopped.
    function scan(i, inner) {
      let before = 'operator', depth = 0;
      while (i < code.length) {
        const c = code[i], next = code[i + 1];
        if (c === '/' && next === '/') { const end = code.indexOf('\n', i); i = end < 0 ? code.length : end; continue; }
        if (c === '/' && next === '*') { const end = code.indexOf('*/', i + 2); i = end < 0 ? code.length : end + 2; continue; }
        if (c === "'" || c === '"') {
          let text = '';
          for (i++; i < code.length && code[i] !== c; i++) text += code[i] === '\\' ? code[++i] : code[i];
          found.push(text);
          i++;
          before = 'value';
          continue;
        }
        if (c === '`') {
          let text = '';
          for (i++; i < code.length && code[i] !== '`'; i++) {
            if (code[i] === '\\') { text += code[++i]; continue; }
            if (code[i] === '$' && code[i + 1] === '{') { i = scan(i + 2, true); text += ' '; continue; }
            text += code[i];
          }
          found.push(text);
          i++;
          before = 'value';
          continue;
        }
        if (c === '/' && before !== 'value') {           // a regular expression: no value stands before it
          let inClass = false;
          for (i++; i < code.length && (code[i] !== '/' || inClass); i++) {
            if (code[i] === '\\') i++;
            else if (code[i] === '[') inClass = true;
            else if (code[i] === ']') inClass = false;
          }
          for (i++; /[a-z]/i.test(code[i] || ''); i++);
          before = 'value';
          continue;
        }
        if (inner && c === '{') { depth++; before = 'operator'; i++; continue; }
        if (inner && c === '}') { if (!depth) return i; depth--; before = 'value'; i++; continue; }
        if (/\s/.test(c)) { i++; continue; }
        if (/[\w$]/.test(c)) {
          let j = i;
          while (j < code.length && /[\w$]/.test(code[j])) j++;
          before = /^(return|typeof|case|in|of)$/.test(code.slice(i, j)) ? 'keyword' : 'value';
          i = j;
          continue;
        }
        before = c === ')' || c === ']' || c === '}' ? 'value' : 'operator';
        i++;
      }
      return i;
    }
    scan(0, false);
    return found;
  }
  const shown = [];
  const page = html.replace(/<script>[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>/g, '');
  for (const match of page.matchAll(/>([^<]+)</g)) shown.push(match[1]);
  for (const match of page.matchAll(/\b(?:placeholder|aria-label|title|alt)="([^"]*)"/g)) shown.push(match[1]);
  // Keys and file names (no spaces, with - . / or _) are not shown.
  const words = text => /\s/.test(text.trim()) || !/[-./_]/.test(text);
  for (const text of texts(script)) if (words(text)) shown.push(text);
  const nativeDir = require('path').join(SAFAR, '..', 'android', 'app', 'src', 'main');
  const javaDir = require('path').join(nativeDir, 'java', 'com', 'railtrack', 'app');
  for (const file of fs.readdirSync(javaDir).filter(name => name.endsWith('.java')))
    for (const text of texts(fs.readFileSync(require('path').join(javaDir, file), 'utf8'))) if (words(text)) shown.push(text);
  for (const match of fs.readFileSync(require('path').join(nativeDir, 'res', 'values', 'strings.xml'), 'utf8').matchAll(/<string name="[^"]*">([^<]*)</g))
    shown.push(match[1]);
  assert.ok(shown.some(text => text.includes('Safar Saathi')) && shown.length > 100, 'the texts are found');
  const inHinglish = shown.filter(text => HINGLISH.test(text.replaceAll('Safar Saathi', '')));
  assert.deepEqual(inHinglish, [], 'text in Hinglish on the screen:\n' + inHinglish.join('\n'));
};
