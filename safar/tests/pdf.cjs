// The journey log as a PDF (pdf.js, main.js: logPdf and "PDF download"): what the CSV has, on A4 pages across.
const assert = require('assert');
const {setup, stationFetcher} = require('./helpers.cjs');

// A PDF's parts, as a reader takes them: its objects by number, found through its cross-reference table, and each page's
// text (what its Tj write, in order) and pictures.
function readPdf(file) {
  assert.ok(file.startsWith('%PDF-1.4\n') && file.endsWith('%%EOF\n'), 'a PDF, whole');
  assert.ok([...file].every(ch => ch.charCodeAt(0) < 128), 'all ASCII, as saveText keeps it');
  const xref = +/startxref\n(\d+)\n%%EOF\n$/.exec(file)[1];
  assert.equal(file.slice(xref, xref + 5), 'xref\n');
  const [, count, table] = /^xref\n0 (\d+)\n([\s\S]*?)trailer\n/.exec(file.slice(xref));
  const entries = table.match(/.{20}/gs);
  assert.equal(entries.length, +count);
  assert.equal(entries[0], '0000000000 65535 f \n');
  const objects = {};
  entries.slice(1).forEach((entry, i) => {
    assert.match(entry, /^\d{10} 00000 n \n$/);
    const at = +entry.slice(0, 10), head = `${i + 1} 0 obj\n`;
    assert.equal(file.slice(at, at + head.length), head, `object ${i + 1} is where the table says`);
    const body = file.slice(at + head.length, file.indexOf('\nendobj\n', at));
    const stream = /^(<<[\s\S]*?\/Length (\d+) >>)\nstream\n([\s\S]*)\nendstream$/.exec(body);
    if (stream) assert.equal(stream[3].length, +stream[2], `object ${i + 1}: its stream as long as it says`);
    objects[i + 1] = stream ? {dictionary: stream[1], data: stream[3]} : {dictionary: body};
  });
  assert.match(file, new RegExp(`trailer\\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>`));
  const kids = /\/Kids \[([^\]]*)\] \/Count (\d+)/.exec(objects[2].dictionary);
  const pageNumbers = kids[1].split(' 0 R').map(s => s.trim()).filter(Boolean).map(Number);
  assert.equal(pageNumbers.length, +kids[2]);
  // WinAnsi's codes from 128 to 159 that are not Unicode's (the rest from 160 are).
  const WIN_ANSI = {0x85: '\u2026', 0x91: '\u2018', 0x92: '\u2019', 0x93: '\u201c', 0x94: '\u201d', 0x95: '\u2022', 0x96: '\u2013', 0x97: '\u2014'};
  const unescape = text => text.replace(/\\([0-7]{3}|[\\()])/g, (m, c) => {
    if (c.length < 3) return c;
    const code = parseInt(c, 8);
    return WIN_ANSI[code] || String.fromCharCode(code);
  });
  return pageNumbers.map(n => {
    const page = objects[n].dictionary;
    assert.match(page, /\/MediaBox \[0 0 842 595\]/);
    const contents = objects[+/\/Contents (\d+) 0 R/.exec(page)[1]].data;
    const pictures = [...page.matchAll(/\/(Im\d+) (\d+) 0 R/g)].map(([, name, number]) => ({name, ...objects[+number]}));
    return {contents, pictures, text: [...contents.matchAll(/\(((?:[^\\()]|\\.)*)\) Tj/g)].map(m => unescape(m[1]))};
  });
}

module.exports = async function pdfChecks() {
  const trip = [
    {name: 'Native Station', id: 'NAT', source: 'DataMeet + project fallback', near: 40, type: 'pass', t: Date.UTC(2026, 10, 13, 5, 0), kmh: 52},
    {name: 'Halt', id: 'HLT', source: 'OpenStreetMap', near: 60, type: 'halt', arr: Date.UTC(2026, 10, 13, 5, 10), dep: Date.UTC(2026, 10, 13, 5, 12),
      remark: 'Home Signal ON — (red)'}];
  const details = {date: '2026-11-13', trainno: 'GPTH', bp: '97.92', speed: '75/65', tonnage: '3850', validity: '2027-01-09',
    gdrdate: '2026-12-14', gdr: 'PT.DEEN DAYAL UPADHYAYA JN. (DDU), ECR', 'lp-name': 'RAM KUMAR II', 'lp-id': 'XYZ1234', vhf: '5'};
  const fetcher = () => stationFetcher([['NAT', 'Native Station', 28, 77]]);
  const app = setup(fetcher(), [['trainlog', JSON.stringify(trip)], ['safar-train-details', JSON.stringify(details)]]);
  const made = new Date(Date.UTC(2026, 10, 13, 9, 15));
  const [first, ...more] = readPdf(app.context.logPdf(made));

  // One page: the title and when it was made (in the phone's time, as the CSV's times are), the train details' three
  // tables (each field's name, then what was filled in: dates day first, a unit after its number, the GDR's date and
  // its place in one cell, broken into lines to fit), then the journey log: its column names and its rows, the
  // times written day first too. The foot of the page says its number.
  assert.equal(more.length, 0);
  const text = first.text;
  assert.deepEqual(text.slice(0, 2), ['Train log', 'Made on 13/11/2026 14:45']);
  const after = (name, count = 1) => text.slice(text.indexOf(name) + 1, text.indexOf(name) + 1 + count);
  assert.deepEqual(text.slice(2, 6), ['Date', '13/11/2026', 'Train No', 'GPTH']);
  assert.deepEqual(after('Validity'), ['09/01/2027']);
  assert.deepEqual(after('BP percentage'), ['97.92%']);
  assert.deepEqual(after('Speed'), ['75/65 kmph']);
  assert.deepEqual(after('GDR', 2), ['14/12/2026, PT.DEEN DAYAL', 'UPADHYAYA JN. (DDU), ECR']);
  assert.ok(first.contents.includes('(Tonnage \\(T\\)) Tj'), 'brackets marked in a PDF string');
  // A field not filled in: its name, and an empty cell (nothing written in it).
  assert.deepEqual(after('Engine No'), ['Loco Shed']);
  // The crew's table: a line of the Loco Pilot's fields' names and a line of what was filled in; then the others.
  const crewAt = text.indexOf('Loco Pilot Name');
  assert.deepEqual(text.slice(crewAt, crewAt + 6), ['Loco Pilot Name', 'Loco Pilot H/Q', 'Loco Pilot ID', 'LP CUG', 'RAM KUMAR II', 'XYZ1234']);
  assert.deepEqual(after('VHF'), ['5']);
  const logAt = text.indexOf('Journey log');
  assert.ok(logAt > crewAt);
  assert.deepEqual(text.slice(logAt, logAt + 14), ['Journey log', 'Station', 'Station', 'Code', 'Halt/Pass', 'Arrival', 'Departure', 'Passing',
    'speed (km/h)', 'Top speed on', 'the way (km/h)', 'Remark', 'Native Station', 'NAT']);
  assert.deepEqual(text.slice(logAt + 14), ['pass', '13/11/2026 10:30:00', '52',
    'Halt', 'HLT', 'halt', '13/11/2026 10:40:00', '13/11/2026 10:42:00', 'Home Signal ON — (red)', 'Page 1 of 1']);
  // The station passed has its time under Departure, where the halt's departure is, and no Arrival.
  const xOf = written => Number(new RegExp(`([\\d.]+) [\\d.]+ Td \\(${written}\\) Tj`).exec(first.contents)[1]);
  assert.equal(xOf('13/11/2026 10:30:00'), xOf('13/11/2026 10:42:00'));
  assert.ok(xOf('13/11/2026 10:40:00') < xOf('13/11/2026 10:42:00'));
  // A dash beyond ASCII written with its code in the PDF's encoding (WinAnsi).
  assert.ok(first.contents.includes('(Home Signal ON \\227 \\(red\\)) Tj'));
  assert.deepEqual(first.pictures, []);

  // A long journey: as many pages as it takes, the log's column names at the top of each, every page numbered.
  const long = Array.from({length: 70}, (_, i) => ({name: `Station ${i}`, id: `S${i}`, source: 'OpenStreetMap', near: 40, type: 'pass',
    t: Date.UTC(2026, 10, 13, 5, i)}));
  const pages = readPdf(setup(fetcher(), [['trainlog', JSON.stringify(long)]]).context.logPdf(made));
  assert.equal(pages.length, 3);
  pages.forEach((page, i) => {
    const at = page.text.indexOf('Station');
    assert.deepEqual(page.text.slice(at, at + 3), ['Station', 'Station', 'Code'], `page ${i + 1} starts the log with its column names`);
    assert.equal(page.text.at(-1), `Page ${i + 1} of 3`);
  });
  const written = pages.flatMap(page => page.text.filter(t => /^Station \d+$/.test(t)));
  assert.deepEqual(written, long.map(e => e.name), 'every entry once, in order');
  assert.ok(!pages[1].text.includes('Journey log') && !pages[1].text.includes('Train log'));

  // An empty log: its column names, and a line saying it is empty. Nothing filled in: the names, with empty cells.
  const empty = readPdf(setup(fetcher()).context.logPdf(made));
  assert.equal(empty.length, 1);
  assert.deepEqual(empty[0].text.slice(-2), ['Nothing in the journey log yet.', 'Page 1 of 1']);
  assert.deepEqual(empty[0].text.slice(2, 5), ['Date', 'Train No', 'Engine No']);

  // A text with letters Helvetica has not (Hindi): drawn by the phone as a picture in its cell, its lines further apart.
  // Where there is no canvas to draw with, those letters are written as ?.
  const hindi = [{...trip[1], remark: 'सिग्नल लाल'}];
  const noCanvas = readPdf(setup(fetcher(), [['trainlog', JSON.stringify(hindi)]]).context.logPdf(made));
  assert.ok(noCanvas[0].text.includes('?????? ???'));
  const drawnApp = setup(fetcher(), [['trainlog', JSON.stringify(hindi)]]);
  const drawn = [], makeElement = drawnApp.context.document.createElement;
  drawnApp.context.document.createElement = tag => {
    if (tag !== 'canvas') return makeElement(tag);
    const canvas = {width: 300, height: 150, toDataURL: type => `data:${type};base64,/9j/4AAQ`};
    const pen = {canvas, font: '', measureText: t => ({width: [...t].length * 20}), fillRect() {}, fillText: (t, x, y) => drawn.push({t, font: pen.font, x, y})};
    canvas.getContext = kind => (kind === '2d' ? pen : null);
    return canvas;
  };
  const [pictured] = readPdf(drawnApp.context.logPdf(made));
  assert.ok(!pictured.text.some(t => t.includes('?')));
  assert.deepEqual(drawn, [{t: 'सिग्नल लाल', font: '32px sans-serif', x: 1, y: 30}]);
  assert.equal(pictured.pictures.length, 1);
  const [picture] = pictured.pictures;
  // 10 letters at 20 dots each and 2 to spare, one line of 15 points at 4 dots a point; the JPEG as it came.
  assert.match(picture.dictionary, /\/Subtype \/Image \/Width 202 \/Height 60 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \[\/ASCIIHexDecode \/DCTDecode\]/);
  assert.equal(picture.data, 'ffd8ffe00010>');
  assert.match(pictured.contents, new RegExp(`q 50.5 0 0 15 \\d+(\\.\\d+)? \\d+(\\.\\d+)? cm /${picture.name} Do Q`));

  // Lines that fit: broken at spaces, and a word too long for a line where it has to be.
  const lines = (text, width) => app.context.pdfLines(text, width, t => t.length);
  assert.deepEqual(lines('one two three', 7), ['one two', 'three']);
  assert.deepEqual(lines('abcdefghij xy', 4), ['abcd', 'efgh', 'ij', 'xy']);
  assert.deepEqual(lines('', 4), ['']);
  assert.equal(app.context.pdfWidth('Halt/Pass', 8, true), 36.016);

  // "PDF download": saved in the phone's Download folder as a PDF, the page saying where; in a browser, downloaded.
  const saved = [];
  const nativeFiles = answer => ({isNativePlatform: () => true, Plugins: {SafarFiles: {saveText: async options => { saved.push(options); return answer(options); }}}});
  const inApp = setup(fetcher(), [['trainlog', JSON.stringify(trip)]], nativeFiles(options => ({saved: true, name: options.name})));
  await inApp.elements.pdf.onclick();
  assert.equal(saved.length, 1);
  assert.match(saved[0].name, /^train-log-\d{4}-\d{2}-\d{2}-\d{4}\.pdf$/);
  assert.equal(saved[0].mimeType, 'application/pdf');
  assert.ok(readPdf(saved[0].text)[0].text.includes('Native Station'));
  assert.equal(inApp.elements['csv-status'].textContent, `Saved to Download: ${saved[0].name}`);
  const refused = setup(fetcher(), [['trainlog', JSON.stringify(trip)]],
    {isNativePlatform: () => true, Plugins: {SafarFiles: {saveText: async () => { throw new Error('No space left'); }}}});
  await refused.elements.pdf.onclick();
  assert.equal(refused.elements['csv-status'].textContent, 'Could not save the PDF: No space left');
  const browser = setup(fetcher(), [['trainlog', JSON.stringify(trip)]]);
  const links = [], makeLink = browser.context.document.createElement;
  browser.context.document.createElement = tag => { const one = makeLink(tag); links.push(one); return one; };
  await browser.elements.pdf.onclick();
  assert.equal(links.length, 1);
  assert.match(links[0].download, /^train-log-\d{4}-\d{2}-\d{2}-\d{4}\.pdf$/);
  assert.match(links[0].href, /^blob:/);
};
