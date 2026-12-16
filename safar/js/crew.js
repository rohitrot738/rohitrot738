// The crew scanner, on the Train details page: "Scan LP/ALP", a card of scan.js, reads the sign-on screen of CMS (the
// Crew Management System), the one that says "You have been signed in" over its LIST OF ASSOCIATED CREW, a line for
// each of them:
//   RAM KUMAR II (DFC)(XYZ1234) - LPG (919876543210)
// that is the name, CMS's marks ((DFC)), the crew ID (the lobby's code and a number), the designation (LPG, SALP) and
// the mobile number, 91 before it. readCrew makes the Loco Pilot's and the Assistant Loco Pilot's name, H/Q (the crew
// ID's lobby), ID and CUG out of what was read; they are shown with a tick each, for the guard to check before they
// fill in the boxes, and what the scanner read under them.

// The boxes it can fill, in the page's order.
const CREW_FIELDS = ['lp-name', 'lp-hq', 'lp-id', 'lp-cug', 'alp-name', 'alp-hq', 'alp-id', 'alp-cug'];
// The mobile number after a designation, as a reader can read it: in brackets or not, with +91 or 91, spaces in it,
// a reader's letters in it (O for 0, l for 1); on the next line too.
const CREW_MOBILE = String.raw`(?:\s*[(\[{]?\s*\+?\s*([\dOoIl|SB][\dOoIl|SB ]{8,14}[\dOoIl|SB]))?`;
// A crew line's crew ID, designation and mobile number, as a reader can read them: a bracket as ( [ or {, or not at
// all, the one after the number as a J too; the dash as - – — ~ : . _ | or none; a reader's letters in the numbers,
// and a mark or a space read in the crew ID's four digits, right after its letters (XYZ1:234, XYZ12 34; not a time
// after a word: AT 14:28). The designation, if it was read, is on the crew ID's line (else a line whose designation
// was not read would take the next one's name for it). The name is what is before them on the line (crewName).
const CREW_LINE = new RegExp(
  // 1, 2: the crew ID: the lobby's letters (with whatever was run into them: crewLobby) and the number
  String.raw`[(\[{]?[^\S\n]*([A-Z]{2,10})[^\S\n]*(` +
  String.raw`(?<=[A-Z])\d(?:[.,:' ][\dOoIl|SB]{3}|[\dOoIl|SB][.,:' ][\dOoIl|SB]{2}|[\dOoIl|SB]{2}[.,:' ][\dOoIl|SB])` +
  String.raw`|\d[\dOoIl|SB]{2,5}|[Il|]\d{2,5})(?![\dA-IK-Za-ik-z])` +
  String.raw`[^\S\n]*[)\]}Jj]?[^\S\n]*[-–—~:._|]*[^\S\n]*` +
  // 3: the designation (with a reader's 1 or | for its L: 1PG)
  String.raw`(?:([A-Za-z1|][A-Za-z.]{1,7})(?![A-Za-z]))?` +
  // 4: the mobile number
  CREW_MOBILE, 'g');
// A crew line read as two lines: the next one begins with its designation (one CMS writes), its number after it.
const CREW_NEXT = new RegExp(String.raw`^[^\S\n]*\n[^\S\n]*[-–—~:._|]*[^\S\n]*((?:S?A)?[L1I|]P[GMPS]?)(?![A-Za-z])` + CREW_MOBILE);

// Which box a designation is for: the Assistant Loco Pilot's (ALP, SALP), the Loco Pilot's (LPG, LPM, LPP, LPS), or
// none (a guard's). A reader's 1, I or | for the L before its P is an L (1PG, IPG).
function crewRole(designation) {
  const d = designation.toUpperCase().replace(/[1I|](?=P)/g, 'L').replace(/[^A-Z]/g, '');
  return /ALP|ASST|ASSISTANT/.test(d) ? 'alp' : /LP|LOCO|PILOT/.test(d) ? 'lp' : null;
}
// A designation read with a letter lost, whose it is not sure: PG (LPG, or a passenger guard's PG), PM, PP, PS, LG
// and the like are likely the Loco Pilot's, AP and SAP the Assistant's; null for any other.
function crewHint(designation) {
  const d = designation.toUpperCase().replace(/[^A-Z]/g, '');
  return /^(?:P[GMPS]|L[GMPS])$/.test(d) ? 'lp' : /^S?AP$/.test(d) ? 'alp' : null;
}
// A name as CMS writes it, out of what is before the crew ID on its line: without CMS's marks ((DFC), its brackets
// read or not: (DFC, DFC)), the list's heading or a reader's stray marks; capitals, single spaces; its number after it
// as I's (KUMAR Ill, as read, is KUMAR III, and RAI XIl is RAI XII; a reader's | is an I too).
function crewName(text) {
  const words = text.replace(/[(\[{][^()[\]{}\n]{0,8}(?:[)\]}]|$)/g, ' ').replace(/\|/g, 'I').toUpperCase()
    .replace(/^.*\bCREW\b/, '').replace(/[^A-Z. ]+/g, ' ').replace(/\bD[FE]C[. ]*$/, '')
    .split(' ').filter(word => /[A-Z]/.test(word));
  const last = words.length - 1;
  if (last > 0 && /^(?:[XV]{1,3}[IL]{1,4}|[IL]{2,4})$/.test(words[last])) words[last] = words[last].replace(/L/g, 'I');
  return words.join(' ');
}
// The mobile number, its 10 digits (919876543210 is 9876543210), or '' if it is not one.
function crewNumber(text) {
  const digits = asDigits(text || '').replace(/\D/g, '');
  const number = digits.length === 12 && digits.startsWith('91') ? digits.slice(2)
    : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  return /^[6-9]\d{9}$/.test(number) ? number : '';
}
// The crew ID's lobby, out of the letters read before its number. A lobby can be a station's code (XYZ) or a code of
// CMS's own that is no station's (QWYZ), so the letters are kept as they were read, but for what a reader runs into
// them: CMS's mark ((DFC)(QWYZ1234) read as DFCXQWYZ1234, DFCQWYZ1234: what is after the mark, and after the brackets
// read as a letter, X J I L K or C, unless that letter starts a station's code with the rest); other letters run in
// (more than five: the longest end of three to five letters that is a station's code); a bracket read as a letter
// before a station's code (IXYZ is XYZ), or before four letters (CMS's crew IDs have four at most: CQWYZ is QWYZ).
function crewLobby(letters, codes) {
  if (codes.has(letters)) return letters;
  const mark = /^D[FE]C([XJILKC]?)([A-Z]{2,5})$/.exec(letters);
  if (mark) return codes.has(mark[1] + mark[2]) ? mark[1] + mark[2] : mark[2];
  if (letters.length > 5) {
    for (let n = 5; n > 2; n--) if (codes.has(letters.slice(-n))) return letters.slice(-n);
    return letters;
  }
  return /^[CILKXJ]/.test(letters) && (letters.length === 5 || codes.has(letters.slice(1))) ? letters.slice(1) : letters;
}

// The Loco Pilot's and the Assistant Loco Pilot's details in what the scanner read, {key: value} for the boxes it has
// something for: the first line of each designation, read top to bottom. A line whose designation was not read, or
// not clearly (crewHint), but with a mobile number as a crew line has, or a name of two words or more, is one of the
// two that was not read: the one its designation likely is, else the Loco Pilot (CMS lists them first), then the
// Assistant; a note says so. What the scanner read, its rows top to bottom, comes with them (seen).
function readCrew(read) {
  const codes = new Set([...stations.map(stationCode), ...(irCodes || []).map(p => p.code)]);
  const seen = bpcRows(read).map(row => row.cells.map(c => c.text).join(' ')).join('\n');
  const text = seen
    // What a glare left (== and the like) is no text.
    .replace(/[^\p{L}\p{N}\s()[\]{}+\-–—~:._|/.,']+/gu, ' ').replace(/[^\S\n]+/g, ' ')
    // A crew ID's letters with a mark or a space read in them ((XY Z1234), XY.Z1234) are one word, where a piece is
    // short (not two words, as a mark and a lobby are: (DFC XYZ1234)).
    .replace(/([()[\]{}] ?)([A-Z]{1,10})(?:[.,':|]{1,2} ?| )([A-Z]{1,5})( ?\d)/g,
      (all, bracket, a, b, digit) => (a.length <= 2 || b.length <= 2 ? bracket + a + b + digit : all))
    .replace(/(?<![A-Za-z])([A-Z]{1,4})[.,':|]{1,2} ?([A-Z]{1,5})( ?\d)/g,
      (all, a, b, digit) => (a.length <= 2 || b.length <= 2 ? a + b + digit : all));
  const lines = [];
  let end = 0;
  for (const m of text.matchAll(CREW_LINE)) {
    if (m.index < end) continue;
    let [, letters, number, designation, mobile] = m;
    number = number.replace(/[.,:' ]/g, '');
    // The name: from the line's start, or the end of a crew line before it on the line.
    const before = text.slice(Math.max(end, text.lastIndexOf('\n', m.index - 1) + 1), m.index);
    end = m.index + m[0].length;
    const next = !designation && !mobile && CREW_NEXT.exec(text.slice(end));
    if (next) {
      [, designation, mobile] = next;
      end += next[0].length;
    }
    // Whose: the designation's (null: someone else's, as a guard's), or not read (undefined): none, a word in small
    // letters, which CMS does not write (a reader's misreading), or one with a letter lost (its hint).
    const role = designation ? crewRole(designation) : undefined, hint = role || !designation ? null : crewHint(designation);
    const hq = crewLobby(letters, codes), person = crewName(before);
    lines.push({who: role || (designation && !/[a-z]/.test(designation) && !hint ? null : undefined), hint, details: {
      name: person.replace(/[^A-Z]/g, '').length > 1 ? person : '', hq,
      // the number without a bracket read as an I or l after it (XYZ1234l)
      id: hq + asDigits(number.length > 4 ? number.replace(/[Il|]$/, '') : number), cug: crewNumber(mobile)}});
  }
  const crew = {};
  for (const line of lines) if (line.who && !crew[line.who]) crew[line.who] = line;
  for (const line of lines) {
    if (line.who !== undefined || !(line.details.cug || line.details.name.includes(' '))) continue;
    const who = line.hint && !crew[line.hint] ? line.hint : ['lp', 'alp'].find(w => !crew[w]);
    if (who) crew[who] = {...line, guessed: true};
  }
  const found = {}, notes = {};
  for (const who of ['lp', 'alp']) {
    if (!crew[who]) continue;
    for (const [part, value] of Object.entries(crew[who].details)) if (value) found[`${who}-${part}`] = value;
    if (crew[who].guessed) notes[CREW_FIELDS.find(key => key.startsWith(who + '-') && found[key])] =
      `Its designation was not read clearly: please check this is the ${who === 'lp' ? 'Loco Pilot' : 'Assistant Loco Pilot'}`;
  }
  return Object.defineProperties(found, {notes: {value: notes}, seen: {value: seen}});
}

// The card: "Scan LP/ALP" and what it read, to tick (scan.js). IR's list of codes is fetched first, if it was not
// (details.js): a lobby's code can be one that only it has.
const crewScan = scanCard({id: 'crew', fields: CREW_FIELDS,
  notes: {'lp-hq': 'From the crew ID', 'alp-hq': 'From the crew ID'}, mark: 'from-cms',
  read: async answer => { await loadIrCodes(); return readCrew(answer); }, words: {
    ask: 'Scan the CMS screen where it lists the crew: straight on, close, without glare. The first time, Google Play services downloads the scanner: that needs the internet.',
    nothing: 'No Loco Pilot or Assistant Loco Pilot could be read on that picture. Please scan the CMS screen again: its list of associated crew, straight on and sharp, without glare.',
    from: 'the CMS screen', here: 'this screen', failed: 'The crew'}});
