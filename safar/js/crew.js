// The crew scanner, on the Train details page: "Scan LP/ALP", a card of scan.js, reads the sign-on screen of CMS (the
// Crew Management System), the one that says "You have been signed in" over its LIST OF ASSOCIATED CREW, a line for
// each of them:
//   RAM KUMAR II (DFC)(XYZ1234) - LPG (919876543210)
// that is the name, CMS's marks ((DFC)), the crew ID (the lobby's code and a number), the designation (LPG, SALP) and
// the mobile number, 91 before it. readCrew makes the Loco Pilot's and the Assistant Loco Pilot's name, H/Q (the crew
// ID's lobby), ID and CUG out of what was read; they are shown with a tick each, for the guard to check before they
// fill in the boxes.

// The boxes it can fill, in the page's order.
const CREW_FIELDS = ['lp-name', 'lp-hq', 'lp-id', 'lp-cug', 'alp-name', 'alp-hq', 'alp-id', 'alp-cug'];
// A crew line's crew ID, designation and mobile number, as a reader can read them: a bracket as ( [ or {, or not at
// all; the dash as - – — ~ : . _ | or none; a reader's letters in the numbers (O for 0, l for 1); a mark run into the
// crew ID when the brackets between them are misread ((DFC)(XYZ1234) read as (DFCXXYZ1234)). The designation is on
// the crew ID's line (else a line whose designation was not read would take the next one's name for it); the number
// can be on the next. The name is what is before them on the line (crewName).
const CREW_LINE = new RegExp(
  // 1, 2: the crew ID: the lobby's letters (a mark run into them too) and the number
  String.raw`[(\[{]?[^\S\n]*([A-Z]{2,10})[^\S\n]*(\d[\dOoIl|SB]{2,5}|[Il|]\d{2,5})(?![\dA-Za-z])` +
  String.raw`[^\S\n]*[)\]}]?[^\S\n]*[-–—~:._|]*[^\S\n]*` +
  // 3: the designation
  String.raw`([A-Za-z][A-Za-z.]{1,7})(?![A-Za-z])` +
  // 4: the mobile number
  String.raw`(?:\s*[(\[{]?\s*\+?\s*([\dOoIl|SB][\dOoIl|SB ]{8,14}[\dOoIl|SB]))?`, 'g');

// Which box a designation is for: the Assistant Loco Pilot's (ALP, SALP), the Loco Pilot's (LPG, LPM, LPP, LPS), or
// none (a guard's).
function crewRole(designation) {
  const d = designation.toUpperCase().replace(/[^A-Z]/g, '');
  return /ALP|ASST|ASSISTANT/.test(d) ? 'alp' : /LP|LOCO|PILOT/.test(d) ? 'lp' : null;
}
// A name as CMS writes it, out of what is before the crew ID on its line: without CMS's marks ((DFC)), the list's
// heading or a reader's stray marks; capitals, single spaces; its number after it as I's (KUMAR Ill, as read, is
// KUMAR III; a reader's | is an I too).
function crewName(text) {
  const words = text.replace(/[(\[{][^()[\]{}\n]{0,8}[)\]}]/g, ' ').replace(/\|/g, 'I').toUpperCase()
    .replace(/^.*\bCREW\b/, '').replace(/[^A-Z. ]+/g, ' ').split(' ').filter(word => /[A-Z]/.test(word));
  const last = words.length - 1;
  if (last > 0 && /^[IL]{2,4}$/.test(words[last])) words[last] = words[last].replace(/L/g, 'I');
  return words.join(' ');
}
// The mobile number, its 10 digits (919876543210 is 9876543210), or '' if it is not one.
function crewNumber(text) {
  const digits = asDigits(text || '').replace(/\D/g, '');
  const number = digits.length === 12 && digits.startsWith('91') ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  return /^[6-9]\d{9}$/.test(number) ? number : '';
}

// The Loco Pilot's and the Assistant Loco Pilot's details in what the scanner read, {key: value} for the boxes it has
// something for: the first line of each, read top to bottom.
function readCrew(read) {
  const found = {}, codes = new Set([...stations.map(stationCode), ...(irCodes || []).map(p => p.code)]);
  // The crew ID's lobby, a station's code: its letters as read, unless they are no station's code and, with a mark
  // run into them (more than five: DFCXXYZ) or a bracket read as a letter before them (C, I, L, K or X: IXYZ), an
  // end of them is (XYZ).
  const lobby = letters => {
    if (codes.has(letters)) return letters;
    if (letters.length > 5) {
      for (let n = 5; n > 1; n--) if (codes.has(letters.slice(-n))) return letters.slice(-n);
    } else if (/^[CILKX]/.test(letters) && codes.has(letters.slice(1))) return letters.slice(1);
    return letters;
  };
  // The screen's rows top to bottom, a line to each, without what a glare left (== and the like); a crew line's
  // parts, its number above all, can run on into the next row.
  const text = bpcRows(read).map(row => row.cells.map(c => c.text).join(' ')).join('\n')
    .replace(/[^\p{L}\p{N}\s()[\]{}+\-–—~:._|/.,']+/gu, ' ');
  let end = 0;
  for (const m of text.matchAll(CREW_LINE)) {
    const [, letters, number, designation, mobile] = m;
    // The name: from the line's start, or the end of a crew line before it on the line.
    const before = text.slice(Math.max(end, text.lastIndexOf('\n', m.index - 1) + 1), m.index);
    end = m.index + m[0].length;
    const who = crewRole(designation);
    if (!who || CREW_FIELDS.some(key => key.startsWith(who + '-') && found[key])) continue;
    const hq = lobby(letters), person = crewName(before);
    Object.assign(found, {
      [who + '-name']: person.replace(/[^A-Z]/g, '').length > 1 ? person : '',
      [who + '-hq']: hq, [who + '-id']: hq + asDigits(number), [who + '-cug']: crewNumber(mobile)});
  }
  for (const key of Object.keys(found)) if (!found[key]) delete found[key];
  return found;
}

// The card: "Scan LP/ALP" and what it read, to tick (scan.js).
const crewScan = scanCard({id: 'crew', fields: CREW_FIELDS,
  notes: {'lp-hq': 'From the crew ID', 'alp-hq': 'From the crew ID'}, read: readCrew, mark: 'from-cms', words: {
    ask: 'Scan the CMS screen where it lists the crew: straight on, close, without glare. The first time, Google Play services downloads the scanner: that needs the internet.',
    nothing: 'No Loco Pilot or Assistant Loco Pilot could be read on that picture. Please scan the CMS screen again: its list of associated crew, straight on and sharp, without glare.',
    from: 'the CMS screen', here: 'this screen', failed: 'The crew'}});
