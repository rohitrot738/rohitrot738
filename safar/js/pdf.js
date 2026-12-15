// The journey log as a PDF, for printing and sending: what the CSV has (main.js: logPdf), on A4 pages across. At the
// top of the first page, the train details' three tables side by side (trainDetailsTables: the train's own fields in
// two, the crew's in the third), and under them the journey log, on as many pages as it takes, its column names at the
// top of each page; each page is numbered at its foot. Written here, with no library: the text in the PDF's own
// Helvetica, sharp at any size, small, and found by a search; a text with letters Helvetica has not (Hindi, say) is
// drawn by the phone as a picture instead. The file is all ASCII, so it is saved as the CSV is (saveFile).

// Helvetica's widths and Helvetica-Bold's, in thousandths of the type size, for the characters from space to ~; then
// PDF_EXTRAS, the characters beyond those that it has: [their code in the PDF's encoding (WinAnsi), width, bold width].
const PDF_WIDTHS = [
  '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,' +
  '584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,' +
  '611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,' +
  '722,500,500,500,334,260,334,584',
  '278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,' +
  '584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,' +
  '611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,' +
  '778,556,556,500,389,280,389,584'
].map(widths => widths.split(',').map(Number));
const PDF_EXTRAS = {'…': [0x85, 1000, 1000], '‘': [0x91, 222, 278], '’': [0x92, 222, 278],
  '“': [0x93, 333, 500], '”': [0x94, 333, 500], '•': [0x95, 350, 350], '–': [0x96, 556, 556],
  '—': [0x97, 1000, 1000], ' ': [0xa0, 278, 278], '°': [0xb0, 400, 400], '·': [0xb7, 278, 278],
  '×': [0xd7, 584, 584]};
const pdfHas = ch => (ch >= ' ' && ch <= '~') || ch in PDF_EXTRAS;
// A text's width in points, in Helvetica (bold or not) at size.
function pdfWidth(text, size, bold = false) {
  let width = 0;
  for (const ch of text) width += ch <= '~' ? PDF_WIDTHS[+bold][ch.charCodeAt(0) - 32] : PDF_EXTRAS[ch][bold ? 2 : 1];
  return width * size / 1000;
}
// A text as a PDF string: in brackets, with \ ( ) marked, and a character beyond ASCII as its code.
const pdfString = text => `(${[...text].map(ch => (ch <= '~' ? ch.replace(/[\\()]/, '\\$&') : `\\${PDF_EXTRAS[ch][0].toString(8)}`)).join('')})`;
// A number as the PDF writes it: 12.5, not 12.500000001.
const pdfNumber = n => String(Math.round(n * 100) / 100);

// A text in lines that each fit in width (measure: a text's width): broken at its spaces, and a word too long for a
// line where it has to be.
function pdfLines(text, width, measure) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const longer = line ? `${line} ${word}` : word;
    if (measure(longer) <= width) { line = longer; continue; }
    if (line) lines.push(line);
    line = word;
    while (line.length > 1 && measure(line) > width) {
      let n = line.length - 1;
      while (n > 1 && measure(line.slice(0, n)) > width) n--;
      lines.push(line.slice(0, n));
      line = line.slice(n);
    }
  }
  return [...lines, line];
}

// A text that Helvetica cannot write is drawn by the phone, on a canvas, PDF_DOTS dots to the point, as a JPEG
// picture; its lines are further apart than Helvetica's, for letters with marks above and below them (Hindi's).
const PDF_DOTS = 4, PDF_PICTURE_LINE = 1.5;
// The canvas's pen, or null where there is none (then a letter Helvetica has not is written as ?).
function pdfPen() {
  const pen = document.createElement('canvas').getContext?.('2d');
  return pen || null;
}
// A JPEG of data: URL as hexadecimal, the way the PDF takes it (ASCIIHexDecode, which ends at >).
function pdfJpegHex(url) {
  const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let bits = 0, count = 0, hex = '';
  for (const ch of url.slice(url.indexOf(',') + 1)) {
    const value = ABC.indexOf(ch);
    if (value < 0) continue;
    bits = (bits << 6) | value;
    count += 6;
    if (count >= 8) {
      count -= 8;
      hex += ((bits >> count) & 255).toString(16).padStart(2, '0');
      bits &= (1 << count) - 1;
    }
  }
  return `${hex}>`;
}

// The PDF of the journey log: made (when it was made, as it says at the top), left and right (the train's own fields,
// [name, what was filled in]), crew (lines of the crew's field names, each followed by a line of what was filled in),
// head (the log's column names) and rows (the log's entries, a value for each column).
function journeyPdf({made, left, right, crew, head, rows}) {
  const W = 842, H = 595, M = 28, SIZE = 8, LINE = 10, PX = 3, PY = 2.5, FOOT = 18, SHADE = 0.92;
  const pages = [];
  let page = null, y = 0, pictures = 0;
  const newPage = () => { page = {ops: ['0.5 w 0.55 G'], images: []}; pages.push(page); y = M; };
  const Y = down => pdfNumber(H - down); // the PDF counts up from the foot of the page
  const write = (text, x, baseline, size, bold = false) =>
    page.ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${pdfNumber(x)} ${Y(baseline)} Td ${pdfString(text)} Tj ET`);
  // A cell's text laid out to fit width: {lines}, in Helvetica, or {lines, pen} for a picture drawn with the pen.
  const layOut = (text, width, bold) => {
    text = String(text ?? '').replace(/\s+/g, ' ').trim();
    const pen = [...text].every(pdfHas) ? null : pdfPen();
    if (!pen) {
      const plain = [...text].map(ch => (pdfHas(ch) ? ch : '?')).join('');
      return {lines: pdfLines(plain, width, t => pdfWidth(t, SIZE, bold)), lineHeight: LINE};
    }
    pen.font = `${bold ? 'bold ' : ''}${SIZE * PDF_DOTS}px sans-serif`;
    return {lines: pdfLines(text, width, t => pen.measureText(t).width / PDF_DOTS), pen, lineHeight: LINE * PDF_PICTURE_LINE};
  };
  // A row of a table: its cells ({text, bold, shade}) laid out in their columns' widths, and its height.
  const row = (cells, widths) => {
    const laid = cells.map((cell, i) => ({...cell, ...layOut(cell.text, widths[i] - 2 * PX, cell.bold)}));
    return {laid, widths, height: Math.max(...laid.map(cell => cell.lines.length * cell.lineHeight)) + 2 * PY};
  };
  // A picture of a cell's lines, drawn with its pen, put in the page at x, down.
  const picture = (cell, x, down) => {
    const {pen, lines, lineHeight} = cell, font = pen.font, canvas = pen.canvas;
    canvas.width = Math.ceil(Math.max(1, ...lines.map(t => pen.measureText(t).width)) + 2);
    canvas.height = Math.ceil(lines.length * lineHeight * PDF_DOTS);
    pen.fillStyle = cell.shade ? '#ebebeb' : '#ffffff';
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = '#000000';
    pen.font = font;
    pen.textBaseline = 'middle';
    lines.forEach((t, i) => pen.fillText(t, 1, (i + 0.5) * lineHeight * PDF_DOTS));
    const name = `Im${++pictures}`, [w, h] = [canvas.width / PDF_DOTS, canvas.height / PDF_DOTS];
    page.images.push({name, width: canvas.width, height: canvas.height, hex: pdfJpegHex(canvas.toDataURL('image/jpeg', 0.92))});
    page.ops.push(`q ${pdfNumber(w)} 0 0 ${pdfNumber(h)} ${pdfNumber(x)} ${Y(down + h)} cm /${name} Do Q`);
  };
  const draw = ({laid, widths, height}, x) => {
    for (const [i, cell] of laid.entries()) {
      const box = `${pdfNumber(x)} ${Y(y + height)} ${pdfNumber(widths[i])} ${pdfNumber(height)} re`;
      if (cell.shade) page.ops.push(`${SHADE} g ${box} f 0 g`);
      page.ops.push(`${box} S`);
      if (cell.pen) picture(cell, x + PX, y + PY);
      else cell.lines.forEach((t, j) => t && write(t, x + PX, y + PY + SIZE * 0.78 + j * LINE, SIZE, cell.bold));
      x += widths[i];
    }
    y += height;
  };
  const room = height => y + height <= H - M - FOOT;

  newPage();
  write('Train log', M, M + 12, 14, true);
  const madeText = `Made on ${made}`;
  write(madeText, W - M - pdfWidth(madeText, SIZE), M + 12, SIZE);
  // The train details: three tables side by side, from the same line down.
  const top = M + 22;
  let bottom = top;
  const table = (lines, x, widths) => {
    y = top;
    for (const cells of lines) draw(row(cells, widths), x);
    bottom = Math.max(bottom, y);
  };
  const fields = pairs => pairs.map(([name, value]) => [{text: name, bold: true, shade: true}, {text: value}]);
  table(fields(left), M, [80, 148]);
  table(fields(right), M + 238, [80, 148]);
  table(crew.map((line, i) => line.map(text => ({text, bold: i % 2 === 0, shade: i % 2 === 0}))), M + 476, [77.5, 77.5, 77.5, 77.5]);
  // The journey log under them, its column names again at the top of each page.
  const widths = [170, 54, 46, 82, 82, 58, 64, 230];
  const names = row(head.map(text => ({text, bold: true, shade: true})), widths);
  y = bottom + 22;
  if (!room(names.height + LINE + 2 * PY)) { newPage(); y += 16; }
  write('Journey log', M, y - 6, 10, true);
  draw(names, M);
  for (const values of rows) {
    const line = row(values.map(text => ({text})), widths);
    if (!room(line.height)) { newPage(); draw(names, M); }
    draw(line, M);
  }
  if (!rows.length) draw(row([{text: 'Nothing in the journey log yet.'}], [W - 2 * M]), M);
  pages.forEach((one, i) => {
    page = one;
    const number = `Page ${i + 1} of ${pages.length}`;
    write(number, W - M - pdfWidth(number, SIZE), H - M + 4, SIZE);
  });
  return pdfFile(pages, W, H);
}

// The PDF file of pages ({ops: its drawing, images: its pictures}), each w by h points.
function pdfFile(pages, w, h) {
  const objects = [];
  const add = body => objects.push(body);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(null); // the list of pages, once they are numbered
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  add('<< /Title (Train log) /Creator (Safar Saathi) >>');
  const stream = (dictionary, data) => add(`<< ${dictionary} /Length ${data.length} >>\nstream\n${data}\nendstream`);
  const kids = pages.map(({ops, images}) => {
    const pictures = images.map(image => `/${image.name} ${stream(`/Type /XObject /Subtype /Image /Width ${image.width} ` +
      `/Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter [/ASCIIHexDecode /DCTDecode]`, image.hex)} 0 R`);
    const contents = stream('', ops.join('\n'));
    return add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >>` +
      `${pictures.length ? ` /XObject << ${pictures.join(' ')} >>` : ''} >> /Contents ${contents} 0 R >>`);
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.map(n => `${n} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let file = '%PDF-1.4\n';
  const at = objects.map((body, i) => {
    const start = file.length;
    file += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return start;
  });
  const xref = file.length;
  file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map(n => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  return `${file}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}
