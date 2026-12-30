'use strict';

// English (British, Irish, US) rule-based findings. Called by
// patterns.detectPatterns for every text, next to the German rules: mixed
// texts are common and there is no language setting. Pure functions, no
// Electron: covered by test/patterns-en.test.js and measured by
// scripts/eval.js (test/corpus/en*.txt).
//
// Structured data is checked as far as its form allows (UK postcodes,
// National Insurance prefixes, NHS and PPS check digits, SSN ranges, ABA
// checksums); weaker shapes (an undashed SSN, a routing number, a sort code)
// only after a label.

const { germanAt, placeClass } = require('./places');

const MONTHS ='January|February|March|April|May|June|July|August|September|October|November|December';
const MONTHS_SHORT = 'Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec';
const MONTH = String.raw`(?:${MONTHS}|(?:${MONTHS_SHORT})\.?)`;
const WEEKDAY = String.raw`(?:Mon|Tue|Tues|Wed|Weds|Thu|Thur|Thurs|Fri|Sat|Sun)(?:day|nesday|sday|rsday|urday)?\.?`;
const ORD = '(?:st|nd|rd|th)?';
const YEAR = String.raw`(?:19|20)\d{2}`;
// "3 March 2025", "3rd of March, 2025", "Thursday 14 January", "March 3, 2025", "Mar 3rd"
const DAY_MONTH = String.raw`(?:${WEEKDAY},?[ \t]+)?(?:the[ \t]+)?(?:[1-9]|[12]\d|3[01])${ORD}[ \t]+(?:of[ \t]+)?${MONTH}(?:,?[ \t]+${YEAR})?`;
const MONTH_DAY = String.raw`(?:${WEEKDAY},?[ \t]+)?${MONTH}[ \t]+(?:the[ \t]+)?(?:[1-9]|[12]\d|3[01])${ORD}(?:,?[ \t]+${YEAR})?`;
// 03/12/1985 (day or month first), 1985-12-03, 03/12/85 (only after a birth label)
const NUMERIC_DATE = String.raw`\d{1,2}[/.-]\d{1,2}[/.-](?:${YEAR}|\d{2})|${YEAR}-\d{2}-\d{2}`;

const US_STATES = 'AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|PR';
const US_STATE_NAMES = 'Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming';

// UK postcode (validated shape, capitals) and Irish Eircode.
const UK_POSTCODE = String.raw`(?:GIR[ \t]?0AA|[A-PR-UWYZ](?:\d{1,2}|[A-HK-Y]\d{1,2}|\d[A-HJKPSTUW]|[A-HK-Y]\d[ABEHMNPRV-Y])[ \t]?\d[ABD-HJLNP-UW-Z]{2})`;
const EIRCODE = String.raw`(?:[AC-FHKNPRTV-Y]\d{2}|D6W)[ \t]?[0-9AC-FHKNPRTV-Y]{4}`;

// Words that end a street name.
const STREET_SUFFIX = 'Street|St|Road|Rd|Avenue|Ave|Av|Lane|Ln|Drive|Dr|Close|Cl|Crescent|Cres|Way|Court|Ct|Place|Pl|Boulevard|Blvd|Terrace|Terr?|Gardens|Gdns|Square|Sq|Mews|Row|Hill|Grove|Gr|Park|Parade|Pde|Walk|Highway|Hwy|Parkway|Pkwy|Circle|Cir|Trail|Trl|Bend|Hollow|Holw|Vale|View|Rise|Green|Gate|Wynd|Brae|Loan|Quay|Wharf|Yard|Heights|Hts|Fields|Meadows|Chase|Path|Pike|Run|Loop|Crossing|Xing|Point|Pt|Ridge|Rdg|Approach|End|Croft|Orchard|Common|Embankment|Promenade|Broadway|Causeway|Esplanade|Market|Village|Glen|Dale|Lea|Mount|Mt|Ter|Ext|Expressway|Fwy|Freeway|Turnpike|Tpke|Alley|Aly|Plaza|Plz|Manor|Downs|Copse|Paddock|Pastures|Spur|Hey|Brow|Gait|Gardens|Avenue|Bvd|Crt|Rd\.|St\.|Ave\.';
const UNIT = String.raw`(?:Flat|Apartment|Apt|Unit|Suite|Ste|Room|Rm|Floor|Fl|Block|Lot|#)\.?[ \t]*[0-9A-Z][0-9A-Za-z-]{0,5}`;
const CAP_WORD = String.raw`[\p{Lu}][\p{L}'’.-]{0,30}`;
// 221B Baker Street, 14 Larkspur Close, 4512 Oak Ridge Dr, 8841 E Cholla Vista Dr,
// 1147 W Hays St, Unit B, 123 Main St, Apt 4B, Flat 2, 88 Abbeydale Road, 2/1, 48 Hyndland Street
// … also "522 S 7th Ave", "3F2, 21 Marchmont Crescent" (Edinburgh flat: third floor, second door)
const STREET_EN = String.raw`(?:(?:${UNIT}|\d{1,3}\/\d{1,3}|\d{1,2}F\d{1,2}),?[ \t]+)?\d{1,5}[A-Za-z]?(?:[-–]\d{1,5}[A-Za-z]?)?,?[ \t]+(?:[NSEW]{1,2}\.?[ \t]+)?(?:(?:${CAP_WORD}|\d{1,3}(?:st|nd|rd|th))[ \t]+){0,3}(?:${STREET_SUFFIX})\.?(?:[ \t]+(?:[NS][EW]|[NSEW]|North|South|East|West|Upper|Lower)(?![\p{L}\p{N}]))?(?:,?[ \t]+${UNIT})?(?![\p{L}\p{N}])`;

// Labels of numbers that identify a person or their case, account or contract.
const ID_LABEL = [
  'account(?:[ \\t]+(?:number|no\\.?|num|ref(?:erence)?|id))?', 'acc(?:t)?\\.?(?:[ \\t]+(?:no\\.?|number))?', 'checking(?:[ \\t]+account)?',
  'savings(?:[ \\t]+account)?', 'sort[ \\t]+code', 'routing(?:[ \\t]+(?:number|no\\.?))?', 'ABA(?:[ \\t]+(?:number|no\\.?))?', 'RTN',
  'polic(?:y|ies)(?:[ \\t]+(?:number|no\\.?|ref(?:erence)?))?', 'member(?:ship)?(?:[ \\t]+(?:number|no\\.?|id))?', 'subscriber[ \\t]+id',
  'group(?:[ \\t]+(?:number|no\\.?))', 'customer(?:[ \\t]+(?:number|no\\.?|ref(?:erence)?|id|account))?', 'client(?:[ \\t]+(?:number|no\\.?|ref(?:erence)?|id))',
  'reference(?:[ \\t]+(?:number|no\\.?))?', 'ref\\.?(?:[ \\t]+(?:number|no\\.?))?', 'case(?:[ \\t]+(?:number|no\\.?|ref(?:erence)?|id))',
  'claim(?:[ \\t]+(?:number|no\\.?|ref(?:erence)?|id))?', 'patient(?:[ \\t]+(?:number|no\\.?|ref(?:erence)?|id))', 'hospital[ \\t]+(?:number|no\\.?)',
  'MRN', 'NHS[ \\t]*(?:number|no\\.?|num)?', 'CHI(?:[ \\t]+(?:number|no\\.?))?', 'H&C(?:[ \\t]+(?:number|no\\.?))?', 'health[ \\t]+and[ \\t]+care[ \\t]+number',
  'medicare(?:[ \\t]+(?:number|no\\.?|id|card))?', 'medicaid(?:[ \\t]+(?:number|no\\.?|id))?', 'MBI',
  'employee(?:[ \\t]+(?:number|no\\.?|id))?', 'staff(?:[ \\t]+(?:number|no\\.?|id))', 'payroll(?:[ \\t]+(?:number|no\\.?|id))', 'works[ \\t]+number',
  'student(?:[ \\t]+(?:number|no\\.?|id))', 'pupil(?:[ \\t]+(?:number|no\\.?|id))', 'matriculation(?:[ \\t]+(?:number|no\\.?))?', 'candidate(?:[ \\t]+(?:number|no\\.?|ref(?:erence)?|id))',
  'tenant(?:[ \\t]+(?:number|no\\.?|id|ref(?:erence)?))', 'tenancy(?:[ \\t]+(?:number|no\\.?|id|ref(?:erence)?|registration(?:[ \\t]+number)?))',
  'RTB(?:[ \\t]+registration)?(?:[ \\t]+(?:number|no\\.?))?', 'registration(?:[ \\t]+(?:number|no\\.?))?', 'reg(?:istration)?\\.?(?:[ \\t]+(?:number|no\\.?|plate))?',
  'booking(?:[ \\t]+(?:reference|ref|number|no\\.?|code))?', 'confirmation(?:[ \\t]+(?:number|no\\.?|code))', 'order(?:[ \\t]+(?:number|no\\.?|id))',
  'invoice(?:[ \\t]+(?:number|no\\.?))?', 'ticket(?:[ \\t]+(?:number|no\\.?))?', 'loan(?:[ \\t]+(?:number|no\\.?))', 'mortgage(?:[ \\t]+(?:number|no\\.?|account))',
  'file(?:[ \\t]+(?:number|no\\.?))', 'control(?:[ \\t]+(?:number|no\\.?))', 'notice(?:[ \\t]+(?:number|no\\.?))', 'certificate(?:[ \\t]+(?:number|no\\.?))',
  'permit(?:[ \\t]+(?:number|no\\.?))', 'visa(?:[ \\t]+(?:number|no\\.?))', 'BRP(?:[ \\t]+(?:number|no\\.?))?', 'share[ \\t]+code',
  'passport(?:[ \\t]+(?:number|no\\.?))?', "driv(?:ing|er'?s)[ \\t]+licen[cs]e(?:[ \\t]+(?:number|no\\.?))?", 'licen[cs]e(?:[ \\t]+(?:number|no\\.?))',
  '(?:licen[cs]e|number)[ \\t]+plate', 'plate(?:[ \\t]+(?:number|no\\.?))?', 'VIN', 'serial(?:[ \\t]+(?:number|no\\.?))', 'IMEI', 'MPRN', 'GPRN', 'MPAN',
  'meter(?:[ \\t]+(?:number|no\\.?|serial))', 'application(?:[ \\t]+(?:number|no\\.?|ref(?:erence)?|id))', 'planning[ \\t]+application',
  'council[ \\t]+tax(?:[ \\t]+(?:account|reference|ref))?(?:[ \\t]+(?:number|no\\.?))?', 'badge(?:[ \\t]+(?:number|no\\.?))', 'NI(?:NO)?(?:[ \\t]+(?:number|no\\.?))?',
  'national[ \\t]+insurance(?:[ \\t]+(?:number|no\\.?))?', 'UTR', 'unique[ \\t]+taxpayer[ \\t]+reference', 'tax(?:payer)?[ \\t]+(?:reference|ref|id|number)',
  'PPSN?(?:[ \\t]+(?:number|no\\.?))?', 'SSN', 'social[ \\t]+security(?:[ \\t]+(?:number|no\\.?))?', 'ITIN', 'EIN', 'TIN', 'username', 'user[ \\t]+name',
  'user[ \\t]+id', 'login(?:[ \\t]+id)?', 'student[ \\t]+loan(?:[ \\t]+(?:reference|ref|number))?', 'HCPC', 'NMC(?:[ \\t]+pin)?', 'GMC(?:[ \\t]+(?:number|no\\.?))?',
  'pin[ \\t]+number', 'licen[cs]e', 'membership', 'ID(?:[ \\t]+(?:number|no\\.?))?', 'id[ \\t]+number', 'asset[ \\t]+tag', 'tracking(?:[ \\t]+(?:number|no\\.?))?',
].join('|');
// The source of a pattern, in upper and lower case. Not (?i:…): V8 loses matches
// of such groups once it has optimised the pattern (seen in Node 24.22 and
// 26.13), and a lost match is a detail that goes out unprotected.
const anyCase = (source) => source.replace(/\\.|\[(?:\\.|[^\]\\])*\]|[a-z]/gi, (part) => {
  const both = (x) => x.toLowerCase() + x.toUpperCase();
  if (part[0] === '\\') return part;
  if (part[0] === '[') return part.replace(/\\.|[a-z]/gi, (x) => (x[0] === '\\' ? x : both(x)));
  return `[${both(part)}]`;
});
const ID_OWNER = anyCase(String.raw`(?:my[ \t]+|your[ \t]+|our[ \t]+|his[ \t]+|her[ \t]+|the[ \t]+)?`);
const ID_LABEL_ANY = anyCase(ID_LABEL);
const ID_VALUE = String.raw`((?:[A-Za-z]{1,5}[ -]?)?\d[\dA-Za-z/.-]*(?:[ ](?:\d[\dA-Z/.-]*|[A-Z]{1,3}(?![\p{L}\p{N}])))*|[A-Z][A-Z0-9/.-]*\d[A-Z0-9/.-]*|[a-z][a-z0-9._-]*\d[a-z0-9._-]*)`;

function nhsValid(d) {
  if (!/^\d{10}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(d[i]) * (10 - i);
  const check = 11 - (sum % 11);
  return (check === 11 ? 0 : check) === Number(d[9]) && check !== 10;
}

function ppsValid(v) {
  const m = /^(\d{7})([A-W])([A-IW]?)$/i.exec(v);
  if (!m) return false;
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += Number(m[1][i]) * (8 - i);
  if (m[3]) sum += (m[3].toUpperCase() === 'W' ? 0 : m[3].toUpperCase().charCodeAt(0) - 64) * 9;
  const r = sum % 23;
  return (r === 0 ? 'W' : String.fromCharCode(64 + r)) === m[2].toUpperCase();
}

function abaValid(d) {
  if (!/^\d{9}$/.test(d) || /^0{9}$/.test(d)) return false;
  const n = d.split('').map(Number);
  return (3 * (n[0] + n[3] + n[6]) + 7 * (n[1] + n[4] + n[7]) + (n[2] + n[5] + n[8])) % 10 === 0;
}

const ABBREVIATION = /^(?:EIN|TIN|ITIN|SSN|MRN|UTR|VIN|MBI|RTN|ABA|BRP|NI|NINO|CHI|IMEI|MPRN|GPRN|MPAN|HCPC|NMC|GMC|RTB|PPSN?|ID|HOA)$/i;
const ssnValid =(a, g, s) => a !== '000' && a !== '666' && a[0] !== '9' && g !== '00' && s !== '0000';
const isDate = (v) => /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(v) || /^(?:19|20)\d{2}(?:-\d{2}-\d{2})?$/.test(v);
// "Phone number: 07700 900123": the number is a phone, not an id.
const PHONE_WORD = /(?:phone|mobile|mob|cell|tel|telephone|fax|landline|contact|whatsapp|text|call|ring)(?:[ \t]*(?:number|no\.?|num|#))?[ \t]*[:#]?(?:[ \t]*(?:is|was))?[ \t]*$/i;

/**
 * Adds the English findings.
 * @param {string} text
 * @param {Function} scan   patterns.js scan(re, kind, group, validate)
 * @param {Array} hits      the list scan() fills
 * @param {object} c        building blocks of patterns.js: { NAME_SEQ, NAME }
 */
function detectEnglish(text, scan, hits, c) {
  const push = (start, end, kind, extra) => hits.push({ start, end, kind, source: 'pattern', ...extra });
  const before = (i, n = 40) => text.slice(Math.max(0, i - n), i);

  // ---- Phones ---------------------------------------------------------------
  // US/Canada (NANP): (212) 555-0142, 212-555-0142, 212.555.0142, +1 415 555 0177, 1-843-555-0170.
  scan(/(?<![\p{L}\p{N}+\-/.])(?:\+?1[ .-]?)?(?:\(\d{3}\)[ \t.-]?|\d{3}[ .-])\d{3}[ .-]\d{4}(?![\p{L}\p{N}]|[-/.]\d)/gu, 'PHONE', 0, (v, m) => {
    const d = v.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
    if (d.length !== 10 || !/^[2-9]\d{2}[2-9]/.test(d)) return false;
    // "999 123 4567" with an NHS label is an NHS number
    if (/(?:NHS|CHI|H&C|health and care)(?:[ \t]*(?:number|no\.?|num))?(?:[ \t]*[:#])?[ \t]*$/i.test(before(m.index, 30))) return false;
    return !/^\d{3}-\d{2}-\d{4}$/.test(v);
  });
  // Undashed 10 digits only next to a phone word or in a list with a phone column.
  scan(/(?<![\p{L}\p{N}+\-/.])(?:\+?1)?[2-9]\d{2}[2-9]\d{6}(?![\p{L}\p{N}])/gu, 'PHONE', 0, (v, m) => {
    if (/[ \t]*(?:phone|mobile|cell|tel|fax|call|text|number)[^\n]{0,25}$/i.test(before(m.index, 40))) return true;
    return /(?:^|[,;\t])$/.test(before(m.index, 1)) && /^(?:$|[,;\t\n])/.test(text.slice(m.index + v.length, m.index + v.length + 1))
      && /(?<![\p{L}])(?:phone|mobile|cell|tel)(?![\p{L}])/iu.test(text);
  });

  // ---- Postcodes and addresses -----------------------------------------------
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}-])${UK_POSTCODE}(?![\p{L}\p{N}-])`, 'gu'), 'ADDRESS', 0, (v, m) => {
    // without the space only after a place or at the start of a line ("Leeds LS61HR")
    if (!/[ \t]/.test(v) && !/(?:^|\n|[\p{L}.],?[ \t]+)$/u.test(before(m.index, 3))) return false;
    // a ticket or flight number ("BA117", "M62") is no postcode: it needs the inward code
    return /\d[A-Z]{2}$/.test(v);
  });
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}-])${EIRCODE}(?![\p{L}\p{N}-])`, 'gu'), 'ADDRESS', 0, (v, m) => {
    const unique = v.replace(/^\S{3}[ \t]?/, '');
    if (/[A-Z]/.test(unique) && /\d/.test(unique) && /[ \t]/.test(v)) return true;
    // all digits or no space: only with "Eircode" or a county close before
    return /(?:Eircode|Co\.?[ \t]+[\p{Lu}][\p{L}]+|Dublin(?:[ \t]+\d{1,2})?|Ireland)[ \t,:]*$/iu.test(before(m.index, 30)) && /[A-Z\d]{4}$/.test(unique);
  });
  // US: "Springfield, IL 62704", "Tucson, AZ 85719-1234", "Boise, Idaho 83702" (the town belongs to it).
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:[\p{Lu}][\p{L}.'’-]{1,25}(?:[ \t]+[\p{Lu}][\p{L}.'’-]{1,25}){0,3},?[ \t]+)?(?:${US_STATES}|${US_STATE_NAMES})\.?,?[ \t]+\d{5}(?:-\d{4})?(?![\p{L}\p{N}])`, 'gu'), 'ADDRESS', 0,
    (v) => !/^(?:Suite|Ste|Apt|Unit|PO|P\.O\.)\b/.test(v));
  // Streets with a house number.
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}/])${STREET_EN}`, 'gu'), 'ADDRESS', 0, (v) => {
    // "5 Ave", "3 Way" alone or "2 St" are no street; nor "100 Road miles"
    if (FAMOUS_ADDRESS.test(v)) return false;
    const bare = v.replace(/^(?:(?:Flat|Apartment|Apt|Unit|Suite|Ste|Room|Rm|Floor|Fl|Block|Lot|#)\.?[ \t]*\S+?,?[ \t]+|\d{1,3}\/\d{1,3},?[ \t]+|\d{1,2}F\d{1,2},?[ \t]+)(?=\d)/, '');
    if (!/^\d+[A-Za-z]?(?:[-–]\d+[A-Za-z]?)?,?[ \t]+(?:[NSEW]{1,2}\.?[ \t]+)?(?:\p{Lu}|\d{1,3}(?:st|nd|rd|th)[ \t])/u.test(bare)) return false;
    const words = v.replace(/^[^A-Za-z]*\d[A-Za-z]?,?[ \t]+/, '').split(/[ \t]+/);
    return words.length >= 2;
  });
  // A street after "Address:", "live at", "lives on", "moved to …" without a known suffix:
  // "Address: 12 Bóthar na Trá", "I live at 7 Summerhill".
  scan(new RegExp(String.raw`(?=\S)(?<=(?<![\p{L}])(?:[Aa]ddress(?:[ \t]+is)?|[Hh]ome address|[Ss]ervice address|[Pp]roperty|[Ll]ive[sd]?[ \t]+at|[Ll]iving[ \t]+at|[Mm]oved[ \t]+(?:in)?to|[Rr]esiding[ \t]+at|[Ss]ituated[ \t]+at|[Pp]remises)(?:[ \t]*:)?[ \t]*)(?:${UNIT},?[ \t]+)?\d{1,5}[A-Za-z]?[ \t]+${CAP_WORD}(?:[ \t]+(?:na|an|of|the|on|upon|le|la|de|y|yr)?[ \t]*${CAP_WORD}){0,3}`, 'gu'), 'ADDRESS', 0,
    (v) => !FAMOUS_ADDRESS.test(v));
  // Irish and Welsh streets, named first: "12 Bóthar na Trá", "4 Ffordd Caergybi", "3 Ard Na Gréine".
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])\d{1,5}[A-Za-z]?,?[ \t]+(?:Bóthar|Bothar|Sráid|Sraid|Ascaill|Lána|Ard|Cnoc|Páirc|Pairc|Cúl|Bóithrín|Ffordd|Heol|Stryd|Lôn|Rhodfa|Maes|Bryn|Ystad|Plas|Clos|Cilgant)[ \t]+(?:(?:na|an|y|yr|Na|An)[ \t]+)?${CAP_WORD}(?:[ \t]+${CAP_WORD}){0,2}`, 'gu'), 'ADDRESS');
  // Unit or flat with the street right after it: "Unit 2, Clonminch Road".
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:Flat|Apartment|Apt|Unit|Suite)\.?[ \t]+[0-9A-Z]{1,4},[ \t]+(?:${CAP_WORD}[ \t]+){1,3}(?:${STREET_SUFFIX})\.?(?![\p{L}\p{N}])`, 'gu'), 'ADDRESS');
  // A house number and name at the start of a line, over or next to a postcode:
  // "7 Summerhill, Nenagh, Co. Tipperary E45 …", "12 Bóthar na Trá\nSalthill\nGalway\nH91 …".
  // House names in that block: "Rose Cottage", "The Old Forge", "Taigh na Mara", "Ty Gwyn".
  const postcodeNear = (end) => hits.some((h) => h.kind === 'ADDRESS' && h.start >= end && h.start - end <= 90
    && /\d/.test(text.slice(h.start, h.end)) && text.slice(end, h.start).split('\n').length <= 4)
    || /^(?:[^\n]*\n){0,3}[ \t]*Co\.?[ \t]+\p{Lu}\p{Ll}+[ \t]*(?:\n|$)/u.test(text.slice(end, end + 90));
  scan(new RegExp(String.raw`(?=\S)(?<=(?:^|\n)[ \t]*)\d{1,5}[A-Za-z]?[ \t]+${CAP_WORD}(?:[ \t]+(?:na|an|y|yr|of|the)?[ \t]*${CAP_WORD}){0,3}(?=[ \t]*(?:,|\n))`, 'gu'), 'ADDRESS', 0,
    (v, m) => postcodeNear(m.index + v.length));
  scan(new RegExp(String.raw`(?=\S)(?<=(?:^|\n|,|(?<![\p{L}])(?:of|at))[ \t]*)(?:(?:The[ \t]+)?(?:${CAP_WORD}[ \t]+){0,2}(?:Cottage|Farmhouse|Farm|House|Lodge|Barn|Mill|Forge|Grange|Manor|Mains|Croft|Rectory|Vicarage|Bungalow|Villa|Chalet|View|Cottages)|(?:Taigh|Tigh|Teach|Tŷ|Ty)[ \t]+(?:(?:na|an|y|yr)[ \t]+)?${CAP_WORD})(?=[ \t]*(?:,|\n))`, 'gu'), 'ADDRESS', 0,
    (v, m) => postcodeNear(m.index + v.length) && !/^(?:Crookes|Head|Main|Office|Council|Town|Court|White|Opera|Guest|Care|Nursing|Public|Open)[ \t]+House$/.test(v));
  // A street without a number where someone lives or something happened: "on Larkspur Close",
  // "lives on Tullow Street" (weak: replaced in a text about someone, else suggested).
  for (const m of text.matchAll(new RegExp(String.raw`(?=\S)(?<=(?<![\p{L}])(?:on|along|off|in|at|near|into|onto|from|to|down|up)[ \t]+)(?:${CAP_WORD}[ \t]+){1,2}(?:Street|Road|Lane|Avenue|Close|Crescent|Drive|Terrace|Gardens|Grove|Mews|Boulevard|Cul-de-sac|Wynd)(?![\p{L}\p{N}])`, 'gu'))) {
    if (germanAt(text, m.index) || NOT_STREET_EN.test(m[0])) continue;
    push(m.index, m.index + m[0].length, 'ADDRESS', { weak: true });
  }
  // Flats without a house number: "Apt 6, Riverbank House", "Flat 4, Block C, Hanover Quay".
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:Flat|Apartment|Apt|Unit)\.?[ \t]+[0-9A-Z]{1,4},?[ \t]+(?:Block[ \t]+[A-Z0-9]{1,3},?[ \t]+)?(?:${CAP_WORD}[ \t]+){0,3}(?:House|Court|Building|Lodge|Mansions|Apartments|Tower|Hall|Quay|Point|Wharf|Centre|Center|Park|Village|Place|Plaza|Business Park|Industrial Estate|Estate|Mews)(?![\p{L}\p{N}])`, 'gu'), 'ADDRESS');

  // ---- Numbers that identify someone ------------------------------------------
  // UK National Insurance number: QQ 12 34 56 C (QQ is the example prefix).
  scan(/(?<![\p{L}\p{N}])(?:QQ|(?!BG|GB|KN|NK|NT|TN|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z])[ \t]?\d{2}[ \t]?\d{2}[ \t]?\d{2}[ \t]?[A-D](?![\p{L}\p{N}])/gu, 'ID', 0,
    (v) => /[ \t]/.test(v) || /^[A-Z]{2}\d{6}[A-D]$/.test(v));
  // NHS / CHI / H&C number: mod 11; with a label, or in its usual 3-3-4 form.
  scan(/(?<![\p{L}\p{N}])\d{3}[ \t-]?\d{3}[ \t-]?\d{4}(?![\p{L}\p{N}]|[-/.]\d)/gu, 'ID', 0, (v, m) => {
    const d = v.replace(/\D/g, '');
    const label = /(?:NHS|CHI|H&C|health and care|patient)(?:[ \t]*(?:number|no\.?|num|#))?(?:[ \t]*[:#])?[ \t]*(?:is[ \t]+)?$/i.test(before(m.index, 30));
    if (label) return /^\d{10}$/.test(d);
    if (PHONE_WORD.test(before(m.index, 30)) || /\+$/.test(before(m.index, 2))) return false;
    // the usual form "943 476 5919" with a valid check digit; not a US phone number
    return /^\d{3} \d{3} \d{4}$/.test(v) && nhsValid(d) && !/^[2-8]\d{2}[2-9]/.test(d);
  });
  // US Social Security number: valid ranges anywhere when dashed; with a label any form.
  scan(/(?<![\p{L}\p{N}-])(\d{3})([ -])(\d{2})\2(\d{4})(?![\p{L}\p{N}]|-\d)/gu, 'ID', 0, (v, m) => {
    const label = /(?:SSN|social security(?:[ \t]+(?:number|no\.?))?|ITIN|TIN|SS#|SS no\.?)(?:[ \t]*[:#])?[ \t]*(?:is[ \t]+)?$/i.test(before(m.index, 30));
    return label || (m[2] === '-' && ssnValid(m[1], m[3], m[4]));
  });
  scan(/(?=\S)(?<=(?<![\p{L}])(?:SSN|[Ss]ocial [Ss]ecurity(?:[ \t]+(?:[Nn]umber|[Nn]o\.?))?|ITIN|SS#)(?:[ \t]*[:#])?[ \t]*(?:is[ \t]+)?)\d{9}(?![\p{L}\p{N}])/gu, 'ID');
  // Irish PPS number: 7 digits and a check letter (and an optional second letter).
  scan(/(?<![\p{L}\p{N}])\d{7}[A-Wa-w][A-IWa-iw]?(?![\p{L}\p{N}])/gu, 'ID', 0, (v, m) => ppsValid(v)
    || /(?:PPSN?|personal public service)(?:[ \t]*(?:number|no\.?))?(?:[ \t]*[:#])?[ \t]*$/i.test(before(m.index, 40)));
  // US Medicare number (MBI): 1EG4-TE5-MK72
  scan(/(?<![\p{L}\p{N}])[1-9][AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y\d]\d-?[AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y\d]\d-?[AC-HJKMNP-RT-Y]{2}\d{2}(?![\p{L}\p{N}])/gu, 'ID');
  // UK sort code: 12-34-56 after "sort code" or before an account number.
  scan(/(?<![\p{L}\p{N}-])\d{2}([- ])\d{2}\1\d{2}(?![\p{L}\p{N}]|-\d)/gu, 'ID', 0, (v, m) => /sort[ \t]*code(?:[ \t]*[:#])?[ \t]*(?:is[ \t]+)?$/i.test(before(m.index, 20))
    || /^[ \t,]+(?:and[ \t]+)?(?:account|acc(?:t)?\.?)[ \t]*(?:number|no\.?)?/i.test(text.slice(m.index + v.length, m.index + v.length + 30)));
  // UK number plates (current format, valid age identifier): KX71 ZQP; older ones and
  // plates without a space only after "reg", "registration", "plate", "car" …
  scan(/(?<![\p{L}\p{N}-])[A-Z]{2}(\d{2})[ ]?[A-Z]{3}(?![\p{L}\p{N}-])/gu, 'ID', 0, (v, m) => {
    const age = Number(m[1]);
    const valid = (age >= 2 && age <= 29) || (age >= 51 && age <= 79);
    const context = /(?:reg|registration|plate|car|van|vehicle|motorbike|reg\.)[^\n]{0,30}$/i.test(before(m.index, 40));
    return context || (valid && / /.test(v));
  });
  scan(/(?=\S)(?<=(?<![\p{L}])(?:[Rr]eg(?:istration)?|[Pp]late|[Nn]umber plate)\.?(?:[ \t]*(?:[Nn]o\.?|[Nn]umber))?(?:[ \t]*[:#])?[ \t]*(?:is[ \t]+)?)[A-Z]{1,3}\d{1,4}[ ]?[A-Z]{1,3}(?![\p{L}\p{N}])/gu, 'ID');
  // Irish plates: 191-D-12345
  scan(/(?<![\p{L}\p{N}-])\d{2,3}-[A-Z]{1,2}-\d{1,6}(?![\p{L}\p{N}-])/gu, 'ID');
  // After a label: "account number 31926819", "routing 121000358", "Policy number: WCI-MTR-5521904",
  // "PPS: 8765432S", "username: rkeane04", "invoice #INV-2025-0117".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])${ID_OWNER}(${ID_LABEL_ANY})(?![\p{L}])(?:[ \t]*(?:[:#]|is|was|=))?[ \t]*(?:is[ \t]+|was[ \t]+|of[ \t]+)?[#(]?${ID_VALUE}`, 'gu'))) {
    const label = m[1];
    const value = m[2];
    if (!value || value.length < 3 || value.length > 34 || !/\d/.test(value)) continue;
    // abbreviations only in capitals: "EIN" is no "ein", "TIN" no "tin"
    if (ABBREVIATION.test(label) && label !== label.toUpperCase()) continue;
    // a label in a German sentence is German ("Ticket e 5" never): the German rules have it
    if (germanAt(text, m.index) && !/\d{3}/.test(value)) continue;
    if (isDate(value) || /^\d{1,2}$/.test(value) || /^\d+(?:[.,]\d+)?$/.test(value) && value.length < 5) continue;
    if (/^(?:19|20)\d{2}(?:[/-]\d{2}(?:\d{2})?)?$/.test(value)) continue; // a year or season ("2025/26")
    // an ordinary word before the number: "policy year 2025", "account for 30 days", "ref in 2024"
    if (/^(?:year|years|yr|week|weeks|day|days|month|months|in|on|at|for|from|of|to|and|since|until|by|no|ends?|starts?|from|age|aged|over|under|about|per|is|was)[ -]/i.test(value)) continue;
    // money, times, sizes ("account for 30 days", "ref 2pm")
    if (/^\d+(?:am|pm|st|nd|rd|th|kg|mg|ml|km|mph|k|m|%)$/i.test(value)) continue;
    if (/^(?:licen[cs]e|ID|membership|registration|reg|ticket|order|invoice|account|reference|ref)$/i.test(label.replace(/[ \t.]+/g, ' ').trim())
      && !/\d{3}|[A-Z]{2,}\d|\d[A-Z]|-/.test(value)) continue;
    // "phone number 07700 …": a phone
    if (/^(?:ID|id number|NI|NINO)$/i.test(label) && /^0\d{3,4}[ \t]\d/.test(value)) continue;
    const start = m.index + m[0].length - value.length;
    let end = start + value.length;
    // the sentence's full stop or a trailing separator is not part of it
    while (end > start + 3 && /[.\-/]/.test(text[end - 1])) end--;
    // "ABA 121000358": routing numbers need their checksum without "routing" written out
    if (/^(?:ABA|RTN)/i.test(label) && !abaValid(text.slice(start, end))) continue;
    push(start, end, 'ID');
  }

  // Codes that open a door or an account: "The gate code is 4471", "Key safe code 2719",
  // "passcode ruby1957", "memorable word Pembroke".
  scan(/(?<![\p{L}])(?:[Gg]ate|[Dd]oor|[Kk]ey[ \t]?[Ss]afe|[Kk]eysafe|[Aa]larm|[Kk]eypad|[Ll]ock[ \t]?[Bb]ox|[Ee]ntry|[Aa]ccess|[Gg]arage|[Bb]uilding|[Pp]adlock|[Ss]afe)[ \t]+(?:[Cc]ode|PIN|[Nn]umber)(?:[ \t]+is)?(?:[ \t]*[:=-])?[ \t]*([0-9]{3,8}[#*]?|[0-9A-Z]{4,8}(?<=\d.*))(?![\p{L}\p{N}])/gu, 'SECRET', 1);
  scan(/(?<![\p{L}])(?:[Pp]asscode|[Pp]ass[ \t]code|[Ss]ecurity[ \t]+(?:code|answer)|[Mm]emorable[ \t]+(?:word|answer|name|place|date|information))(?:[ \t]+is)?(?:[ \t]*[:=-])?[ \t]*([^\s,;]{3,40})/gu, 'SECRET', 1,
    (v) => !/\?$/.test(v) && !/^(?:is|was|and|the|a|an|for|of|to|on|in|it|my|your|please|question|questions|that|this|which|here|should|must|can|could|would|will)[.!:]*$/i.test(v));
  // User names: "Username: ottilie.fairweather-nash", "login = rkeane04", "user JMARCH58".
  scan(/(?<![\p{L}])(?:[Uu]ser[ \t]*[Nn]ame|[Uu]ser[ \t]+ID|[Ll]ogin(?:[ \t]+(?:name|ID))?|[Hh]andle)[ \t]*[:=][ \t]*([A-Za-z0-9][A-Za-z0-9._-]{2,40}[A-Za-z0-9])(?![\p{L}\p{N}@])/gu, 'ID', 1,
    (v) => /[\d._-]/.test(v) || v.length >= 5);
  scan(/(?<![\p{L}])user[ \t]+([A-Za-z][A-Za-z0-9._-]*\d[A-Za-z0-9._-]*)(?![\p{L}\p{N}@])/gu, 'ID', 1);
  // Tables with a header line: the column says what a value is ("zip", "dob", "emp no").
  detectColumns(text, push, hits);

  // ---- Dates ------------------------------------------------------------------
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${DAY_MONTH}|${MONTH_DAY})(?![\p{L}\p{N}])`, 'gu'), 'DATE', 0, (v, m) => {
    // public holidays and sayings: "4th of July", "July 4th"
    if (/^(?:the[ \t]+)?4(?:th)?[ \t]+(?:of[ \t]+)?July$|^July[ \t]+4(?:th)?$/i.test(v)) return false;
    // "May 5" needs a day; "may 2 be" is no date; months that are words need a capital
    if (/^May[ \t]+\d/.test(v) && !/^May[ \t]+(?:[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?(?:,?[ \t]+\d{4})?$/.test(v)) return false;
    // a number of things: "3 March deliveries"? keep. Prices "£3 March"? no.
    return !/[£$€]$/.test(before(m.index, 1));
  });
  // US order 07/22/1986 (the German rule reads day first).
  scan(/(?<![\p{L}\p{N}./-])(\d{1,2})\/(\d{1,2})\/((?:19|20)\d{2})(?![\p{L}\p{N}]|[./-]\d)/gu, 'DATE', 0, (v, m) => {
    const a = Number(m[1]);
    const b = Number(m[2]);
    return a >= 1 && a <= 12 && b > 12 && b <= 31;
  });
  // "March 2025" in a sentence about someone: only with a personal cue close before.
  // "started there in September 2019", "left in May 2023"
  scan(new RegExp(String.raw`(?=\S)(?<=(?<![\p{L}])(?:since|from|until|till|(?:referred|admitted|diagnosed|started|began|ended|moved|left|joined|graduated|retired|married|divorced)(?:[ \t]+(?:there|here|work|school|college|university|the[ \t]+(?:job|company|firm|team)|him|her|them|us|me))?(?:[ \t]+in)?)[ \t]+)(?:${MONTHS})[ \t]+${YEAR}(?![\p{L}\p{N}])`, 'gu'), 'DATE', 0,
    (v, m) => !germanAt(text, m.index) && /(?<![\p{L}])(?:I|my|me|we|our|he|she|his|her|they|their)(?![\p{L}])/u.test(before(m.index, 80)));
  // Birth dates: replaced even with "Datum" off (like "geb. am").
  const BIRTH = new RegExp(String.raw`(?<![\p{L}])(?:date[ \t]+of[ \t]+birth|D\.?O\.?B\.?|DoB|birth[ \t]*date|birthdate|born(?:[ \t]+on)?|b\.|birthday(?:[ \t]+is)?(?:[ \t]+on)?)(?:[ \t]*[:,])?[ \t]*(?:is[ \t]+)?(?:the[ \t]+)?(${DAY_MONTH}|${MONTH_DAY}|${NUMERIC_DATE})(?![\p{L}\p{N}])`, 'giu');
  for (const m of text.matchAll(BIRTH)) {
    const value = m[1];
    if (/^\d+[./-]\d+[./-]\d{2}$/.test(value) && !/(?:D\.?O\.?B|birth)/i.test(m[0])) continue;
    const start = m.index + m[0].length - value.length;
    const same = hits.find((h) => h.kind === 'DATE' && h.start <= start && h.end >= start + value.length);
    if (same) same.birth = true;
    else push(start, start + value.length, 'DATE', { birth: true });
  }

  // ---- Names --------------------------------------------------------------------
  // Irish and Welsh names: "Saoirse Ní Bhraonáin", "Seamus Ó Cuilinn", "Oisín Mac Giolla
  // Phádraig", "Hywel ap Rhys"; up to four words, on one line.
  const NAME_SEQ = String.raw`${c.NAME}(?:[ ](?:(?:${c.PARTICLES}|Ó|Ní|Nic|Mhic|Uí|Ua|ap|ab)[ \t]+)?${c.NAME}){0,3}`;
  const NOT_NAME = /^(?:Ich|Er|Es|Wir|Ihr|Sie|Der|Die|Das|Ein|Eine|Mein|Meine|Bitte|Und|Oder|Aber|Wenn|Wie|Was|Wo|Hier|Danke|Hallo|Liebe|Lieber|Herr|Frau|Tel|Fax|Mobil|Handy|Telefon|E-Mail|Email|Mail|Web|Phone|Mob|Cell|Mobile|Address|Postcode|Zip|Ref|The|A|An|And|Or|To|Of|In|On|At|For|From|With|My|Your|Our|His|Her|Their|This|That|These|Those|It|I|We|You|He|She|They|Mr|Mrs|Ms|Miss|Dr|Prof|Sir|Madam|Dear|Re|Fwd|Fw|Subject|Hi|Hello|Hey|Thanks|Thank|Regards|Best|Kind|Yours|Sincerely|Please|Sorry|Yes|No|Not|Just|So|Very|All|Everyone|Team|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|January|February|March|April|June|July|August|September|October|November|December|Christmas|Easter|Today|Tomorrow|Yesterday|Morning|Afternoon|Evening|Night|Good|Great|Happy|Merry|Welcome|Congratulations)$/;
  const firstWord = (v) => v.split(/[ \t]+/)[0];
  // Not a name: a function word first ("I'm"), a role or department last ("Laboratory Manager",
  // "Claims Department", "Billing Disputes").
  const ok = (v) => !NOT_NAME.test(firstWord(v)) && !ROLE_WORDS_EN.test(firstWord(v)) && !/^I['’]/.test(v)
    && !ROLE_LAST.test(v.split(/[ \t]+/).pop());
  const possessive = (v) => v.replace(/['’]s$/, '');
  // Titles: "Mr Okonkwo-Barraclough", "Dr Ysolde Penhaligon", "Mrs. Castellanos-Whitby",
  // "Mr and Mrs Gallacher-Wynne", "Coach Brandvold", "Sister Ama Duckworth".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof|Sir|Dame|Lady|Lord|Rev|Revd|Fr|Cllr|Sgt|Det|Capt|Coach|Sister|Nurse|Judge|Officer|Inspector|Councillor|Doctor|Professor)(?:\.|(?![\p{L}]))(?:[ \t]+(?:and|&)[ \t]+(?:Mr|Mrs|Ms|Dr)\.?)?[ \t]+(${NAME_SEQ})`, 'gu'))) {
    const v = possessive(m[1]);
    if (!ok(v)) continue;
    const start = m.index + m[0].length - m[1].length;
    push(start, start + v.length, 'PERSON');
  }
  // Self-introductions: "I'm called …", "this is … from", "it's … here", "call me …".
  for (const re of [
    new RegExp(String.raw`(?<![\p{L}])(?:[Mm]y name(?:'s| is)|[Ii]'?m called|[Ii] am called|[Cc]all me|[Tt]hey call me|[Mm]y nickname is|[Tt]his is|[Ii]t'?s|[Ii]ts|[Nn]ame'?s)[ \t]+(${NAME_SEQ})(?=[ \t]*(?:here|from|at|of|calling|speaking|,|\n|[.!]|$))`, 'gu'),
    new RegExp(String.raw`(?<![\p{L}])(?:I'?m|I am)[ \t]+(${NAME_SEQ})(?=[ \t]*(?:,|\(|from|and[ \t]+I|here|[.!]|$|\n))`, 'gu'),
  ]) {
    for (const m of text.matchAll(re)) {
      const v = possessive(m[1]);
      if (!ok(v) || germanAt(text, m.index) || NOT_SELF.test(firstWord(v)) || /(?:ing|ed|ish|ese|ian|an)$/.test(firstWord(v)) && !/^(?:Brian|Ian|Julian|Adrian|Damian|Christian|Vivian|Gillian|Lillian|Morgan|Megan|Logan|Ryan|Evan|Dylan|Bryan|Nathan|Ethan|Jordan|Rowan|Ronan|Declan|Cormac|Oisín|Fran|Jan|Dan|Stan|Alan|Allan|Joan|Susan|Duncan|Hannah|Siobhan|Aidan|Rohan|Tristan|Keegan|Teagan|Reagan|Ffion)$/.test(firstWord(v))) continue;
      const start = m.index + m[0].length - m[1].length;
      push(start, start + v.length, 'PERSON');
    }
  }
  // Labels: "Name:", "Patient:", "Tenant:", "Account name:" … (also lists: "Passengers: A, B")
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:(?:Full |First |Last |Middle |Maiden |Account |Patient'?s? |Child'?s? |Customer |Client |Tenant'?s? |Employee |Student |Applicant'?s? |Policyholder'?s? )?[Nn]ame|Surname|Forenames?|Patient|Client|Customer|Tenants?|Landlord|Employee|Applicant|Claimant|Policy ?holder|Insured|Contact|Attn|Attention|Student|Child|Pupil|Parent(?:/[Gg]uardian)?|Guardian|Member|Account holder|Next of kin|Emergency contact|Witness|Driver|Signed|Signature|Prepared by|Requested by|Referred by|Ordering provider|Provider|Consultant|GP|Doctor|Physician|Attending|Caseworker|Case officer|Payee|Beneficiary|Executor|Deceased|Passengers?|Guests?|Attendees|Present|Apologies|Chair|Minutes|Taken by|Interviewer|Candidate|Resident|Occupant|Owner|Seller|Buyer|Purchaser|Vendor|Spouse|Partner|Mother|Father|Carer|Midwife|Therapist|Teacher|Tutor|Coach|Manager|Supervisor|Line manager|Reviewer|Author|Assigned to|Owner|Lead|Host|Visitor|Caller|Recipient|Sender|Addressee|Engineer|Technician|Adjuster|Assessor|Agent|Officer|Contact person|Person|Name of (?:child|patient|deceased|applicant))[ \t]*:[ \t]*`, 'gu'))) {
    if (germanAt(text, m.index)) continue;
    let at = m.index + m[0].length;
    for (let n = 0; n < 12; n++) {
      const rest = text.slice(at);
      const t = new RegExp(String.raw`^(?:(?:Mr|Mrs|Ms|Miss|Mx|Dr|Prof)\.?[ \t]+)?(${NAME_SEQ})`, 'u').exec(rest);
      if (!t) break;
      const v = possessive(t[1]);
      if (ok(v)) push(at + t[0].length - t[1].length, at + t[0].length - t[1].length + v.length, 'PERSON');
      // a list goes on after ", " or " and "; a role in brackets is skipped ("Ann Lee (chair), Bo Wu");
      // only after a label for several people ("Name: Ann Lee, Lee Consulting" is a name and a firm)
      const sep = /^[ \t]*(?:\([^()\n]{0,40}\))?[ \t]*(?:,|;|&|and|\/)[ \t]*/.exec(text.slice(at + t[0].length));
      if (!sep || !/(?:s|Present|Parent\/[Gg]uardian)[ \t]*:[ \t]*$/.test(m[0])) break;
      at += t[0].length + sep[0].length;
    }
  }
  // E-mail headers: "From: Marcus Teague-Oduya <m.teague@example.com>"
  scan(new RegExp(String.raw`(?<![\p{L}])(?:From|To|Cc|Bcc|Reply-To|Sender)[ \t]*:[ \t]*(?:"?)(${NAME_SEQ})"?[ \t]*<`, 'gu'), 'PERSON', 1, ok);
  // Greetings: "Dear Tamsin,", "Hi Gareth,", "Hiya Kez", "Morning Sharon!", "Dear Mr and Mrs …" (titles above).
  scan(new RegExp(String.raw`(?<![\p{L}])(?:Dear|Dearest|Hi|Hiya|Hey|Hello|Hallo|Morning|Evening|Afternoon|Good (?:morning|afternoon|evening)|Thanks|Thank you|Cheers|Congratulations|Congrats|Happy birthday|Love you|Miss you|Welcome)[ \t,]+(${NAME_SEQ})(?=[ \t]*(?:[,!:\n]|$|and[ \t]+\p{Lu}))`, 'gu'), 'PERSON', 1,
    (v) => ok(v) && !/^(?:Sir|Madam|Sirs|Colleague|Colleagues|Hiring|Recruiting|Team|All|Everyone|Friends?|Parents?|Customer|Valued|Members?|Neighbours?|Neighbors?|Applicant|Recruiter|Committee|Board|Editor|Manager|Admissions|Selection|Financial|Claims|Customer|Folks|Guys|Ladies|Gents|There|Again|Both|Coach|Doctor|Nurse|Mum|Mom|Dad|Nan|Gran|Grandma|Grandad|Auntie|Uncle|Bestie|Babe|Love|Mate|Pal|Boss|Chief|Partner|Housemate|Flatmate|Landlord|Students|Class|Year|Form|Support|Billing|Accounts|Payroll|Human|Office|Reception|Residents|Tenants|Community|Council|Planning|Customer Services|Patient|Patients|Doc)(?![\p{L}])/.test(v));
  // Sign-offs: "Kind regards,\nDelphine Okafor-Ruddock", "Cheers,\nRhodri", "Thanks\n\nSioned x"
  scan(new RegExp(String.raw`(?:^|\n)[ \t]*(?:(?:Kind|Best|Warm|Warmest|Many|With best|With kind|Fond)[ \t]+(?:regards|wishes|thanks)|Regards|Best|Cheers|Thanks(?:[ \t]+(?:so much|again|a million|a lot|in advance))?|Many thanks|Thank you(?:[ \t]+(?:so much|again))?|Sincerely|Yours(?:[ \t]+(?:sincerely|faithfully|truly))?|Sincerely yours|Respectfully|Love|Lots of love|Take care|All the best|Speak soon|Talk soon|See you soon|Diolch|Go raibh maith agat|Thanks again|Best regards|Kindest regards|Ta|Peace|Signed|xx?)(?:[ \t]*[,.!])?[ \t]*\n(?:[ \t]*\n)?[ \t]*(${NAME_SEQ})(?=(?:[ \t]*(?:x{1,3}|xo))?[ \t]*(?:\n|$|,))`, 'gu'), 'PERSON', 1, ok);

  // a German text quoting an English line keeps to the German rules
  const germanDoc = germanText(text);
  const english = (i) => !germanDoc && !germanAt(text, i);
  // A relation or role and a name: "my son Callum", "my sister-in-law Delphine Okafor-Ruddock",
  // "our neighbours Hamish and Morag", "my landlord, Brídín Kavanagh-Shore", "Your technician,
  // Wade Pruett"; without "my" only full names ("parent Anneke Lindgren").
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:((?:[Mm]y|[Oo]ur|[Hh]is|[Hh]er|[Tt]heir|[Yy]our)[ \t]+)(?:(?:little|baby|big|older|younger|eldest|oldest|youngest|late|former|new|current|best|dear|lovely|step|ex)[ \t-]?)?)?(?:${RELATION})(?:[ \t]+(?:is|was|called|named))?[ \t]*,?[ \t]+(${NAME_SEQ})(?:[ \t]+(?:and|&)[ \t]+(${c.NAME}))?`, 'gu'))) {
    if (!english(m.index)) continue;
    const owned = Boolean(m[1]);
    const v = possessive(m[2]);
    if (!owned && !/[ \t]/.test(v)) continue;
    if (!ok(v) || NOT_SELF.test(firstWord(v)) || RELATION_NOT_NAME.test(firstWord(v))) continue;
    const start = m.index + m[0].indexOf(m[2], m[0].length - m[2].length - (m[3] ? m[3].length + 8 : 0) - 2);
    push(start, start + v.length, 'PERSON');
    if (m[3] && owned && ok(m[3]) && !RELATION_NOT_NAME.test(m[3])) {
      const s3 = m.index + m[0].length - m[3].length;
      push(s3, s3 + possessive(m[3]).length, 'PERSON');
    }
  }
  // "her name is Philomena", "under the name Ottilie Brannagh", "gave his name as Kieran Stobbart",
  // "account name Caoimhe Dunleavy-Okoro", "name Jolene Vasquez-Hartigan".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:(?:[Hh]is|[Hh]er|[Tt]heir|[Tt]he)[ \t]+(?:full[ \t]+)?name[ \t]+(?:is|was|as)|(?:under|in)[ \t]+the[ \t]+name(?:[ \t]+of)?|gave[ \t]+(?:his|her|their)[ \t]+name[ \t]+as|(?:account|full|maiden|legal|first|middle|last)[ \t]+name(?:[ \t]+(?:is|was))?|[Nn]ame(?:[ \t]+(?:is|was))?|(?:someone|somebody|a[ \t]+(?:guy|man|woman|lady|girl|boy|bloke|lad|kid|child|baby|friend|colleague|client|patient|tenant|student))[ \t]+(?:named|called)|signed[ \t]+by|[Ss]igned|[Ss]ubmitted[ \t]+by|[Pp]repared[ \t]+by|[Ee]lectronically[ \t]+signed[ \t]+by|[Ii][ \t]+have[ \t]+known|confirm[ \t]+that|certify[ \t]+that|[Rr]eferring|[Pp]ayable[ \t]+to|[Tt]ransfer(?:red)?[ \t]+to|[Ss]old[ \t]+to|[Rr]eported[ \t]+by|[Ii][ \t]*,)[ \t]+(${NAME_SEQ})`, 'gu'))) {
    if (!english(m.index)) continue;
    const v = possessive(m[1]);
    // "named Bob" alone is fine after "her/his name"; for the looser ones a full name
    const loose = !/name[ \t]+(?:is|was|as)$|(?:named|called)$/.test(m[0].slice(0, m[0].length - m[1].length).trim());
    if (loose && !/[ \t]/.test(v)) continue;
    if (!ok(v) || NOT_SELF.test(firstWord(v)) || RELATION_NOT_NAME.test(firstWord(v))) continue;
    const start = m.index + m[0].length - m[1].length;
    push(start, start + v.length, 'PERSON');
  }
  // "Re: Augustin Kowalczyk-Reyes, DOB …" / "Re: Lachlan Bhattacharya-Muir\nSSN: …"
  scan(new RegExp(String.raw`(?<![\p{L}])(?:Re|RE|Regarding|Subject|Patient|Client)[ \t]*:[ \t]*(${NAME_SEQ})(?=[ \t]*(?:,[ \t]*|\([ \t]*|\n[ \t]*)(?:DOB|D\.O\.B|born|b\.|NHS|CHI|H&C|SSN|MRN|PPS|date of birth|Date of birth|age|aged|Age|\d))`, 'gu'), 'PERSON', 1,
    (v, m) => ok(v) && /[ \t]/.test(v) && english(m.index));
  // Sign-off with kisses after a blank line: "\n\nSioned x\n".
  scan(new RegExp(String.raw`(?:^|\n[ \t]*\n)[ \t]*(${c.NAME})[ \t]+x{1,3}[ \t]*(?=\n|$)`, 'gu'), 'PERSON', 1, ok);
  // Rotas: "Mon: Aoibhinn 8-4, Tomás 11-7".
  scan(new RegExp(String.raw`(?=\S)(?<=(?:^|\n|[:,])[ \t]*)(${c.NAME}(?:[ \t]+\p{Lu}(?![\p{L}]))?)(?=[ \t]+\d{1,2}(?::\d\d)?(?:am|pm)?[ \t]*[-–][ \t]*\d{1,2}(?::\d\d)?(?:am|pm)?[ \t]*(?:,|\n|$|\())`, 'gu'), 'PERSON', 1,
    (v, m) => ok(v) && english(m.index) && !/^(?:Room|Rooms|Ages?|Pages?|Years?|Week|Weeks|Days?|Score|Lines?|Items?|Steps?|Chapter|Section|Table|Figure|Level|Grade|Group|Groups|Floor|Gate|Platform|Bus|Route|Exit|Junction|Under|Over|Aged|Mins?|Hours?|Opening|Open|Closed|Lunch|Break|Shift|Shifts|Mon|Tue|Tues|Wed|Thu|Thur|Thurs|Fri|Sat|Sun|Daily|Weekdays|Weekends)$/.test(firstWord(v)));

  // ---- Organisations -------------------------------------------------------------
  // Legal forms: "Harrowgate Plumbing Ltd", "Vance and Merriweather Ltd", "Glacier Peak Mortgage, LLC",
  // "Ní Shúilleabháin & Co.", "Brough & Linklater Joinery" (no form: below).
  const ORG_WORDS = String.raw`(?:[\p{Lu}][\p{L}\p{N}&.'’-]{0,40}[ \t]+(?:(?:and|&|of|the|for|de|na)[ \t]+)?){0,4}[\p{Lu}][\p{L}\p{N}&.'’-]{0,40}`;
  const LEAD = /^(?:(?:The|A|An|My|Our|Your|His|Her|Their|This|That|Dear|To|From|At|In|On|Hi|Hello|And|Or|For|With|By|Re|Fwd|Please|Thanks|Every|Each|Any|Some|No|Which|What|Is|Was|Does|Did|Do|Can|Could|Should|Would|Will|When|Where|Why|How|If|Since|After|Before|Called|Rang|Phoned|Emailed|Contacted|Joined|Left|Visited|Attended|Ask|Tell)[ \t]+)+/;
  // weak: the engine replaces it in a text about someone and only suggests it elsewhere.
  const orgScan = (re, weak, minWords = 2, group = 0) => {
    for (const m of text.matchAll(re)) {
      let v = m[group];
      if (!v) continue;
      let start = m.index + (group ? m[0].indexOf(v) : 0);
      const lead = LEAD.exec(v);
      if (lead) { start += lead[0].length; v = v.slice(lead[0].length); }
      const w = v.split(/[ \t]+/);
      if (w.length < minWords || !/^\p{Lu}/u.test(v)) continue;
      // a German sentence ("Die Bank", "Social Media Manager*in"): the German rules decide
      if (weak && (germanAt(text, m.index) || GERMAN_LEAD.test(w[0]))) continue;
      // a generic head after one generic word ("Primary School", "Local Council", "Social Media")
      if (weak && (w.length === 2 || minWords >= 3) && (GENERIC_FIRST.test(w[0]) || /^[A-Z]{2,5}$/.test(w[0]))) continue;
      push(start, start + v.length, 'ORG', weak ? { weak: true } : undefined);
    }
  };
  // "University of Limerick", "Clydebank College of Art", "Bank of Scotland", "University of Wisconsin-Oshkosh"
  orgScan(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:[\p{Lu}][\p{L}'’-]{1,30}[ \t]+){0,3}(?:University|College|Institute|Academy|School|Museum|Hospital|Infirmary|Diocese|Society|Federation|Association|Bank|Friends|Cathedral|Conservatoire|Conservatory|Faculty)[ \t]+of[ \t]+(?:the[ \t]+)?[\p{Lu}][\p{L}'’-]{1,30}(?:[ \t]+(?:and[ \t]+|&[ \t]+)?[\p{Lu}][\p{L}'’-]{1,30}){0,3}`, 'gu'), true);
  // "Dear Northwind Airways Customer Relations,", "Dear Westcountry Insure Claims Team,"
  orgScan(new RegExp(String.raw`(?<![\p{L}])Dear[ \t]+(${ORG_WORDS})[ \t]+(?:Customer[ \t]+(?:Relations|Services?|Care|Support)|Claims(?:[ \t]+(?:Team|Department))?|Complaints(?:[ \t]+(?:Team|Department))?|Accounts(?:[ \t]+Team)?|Billing(?:[ \t]+Department)?|Lettings(?:[ \t]+Team)?|Support(?:[ \t]+Team)?|Admissions(?:[ \t]+Team)?|Team|Department)[ \t]*[,\n]`, 'gu'), true, 1, 1);
  orgScan(new RegExp(String.raw`(?<![\p{L}\p{N}])${ORG_WORDS},?[ \t]+(?:Limited|Ltd\.?|PLC|plc|LLP|LLC|L\.L\.C\.|Inc\.?|Incorporated|Corp\.?|Corporation|(?:&|and)[ \t]+(?:Co\.?|Company|Sons|Daughters|Partners|Associates)|NHS (?:Foundation )?Trust|CIC|Credit Union|Building Society)(?![\p{L}\p{N}])`, 'gu'), false);
  // Head words that also end ordinary phrases: only in English sentences and
  // where the phrase ends ("Social Media Assistant" is a job).
  orgScan(new RegExp(String.raw`(?<![\p{L}\p{N}])${ORG_WORDS}[ \t]+(?:Company|Holdings|Group|Partners|Partnership|Associates|Trust|Foundation|Charity|Co-op|Co-operative|Cooperative|Bank|Insurance|Assurance|Solicitors|Accountants|Chartered Accountants|Lettings|Letting Agents|Estate Agents|Property Management|Properties|Homes|Housing(?: Association)?|Homeowners Association|HOA|Surgery|Medical Practice|Medical Centre|Medical Center|Medical Group|Health Centre|Health Center|Clinic|Hospital|Infirmary|Hospice|Pharmacy|Chemist|Dental(?: Care| Practice| Clinic)?|Dentistry|Veterinary(?: Clinic| Practice| Surgery| Hospital)?|Vets|Physio(?:therapy)?|Primary(?: School)?|National School|Secondary School|High School|Elementary(?: School)?|Middle School|Grammar School|Academy|School|College|University|Nursery|Preschool|Montessori|Childcare|Creche|Church|Parish|Club|FC|GAA|Society|Association|Council|Authority|Agency|Services|Solutions|Consulting|Consultants|Logistics|Freight|Transport|Haulage|Builders|Construction|Plumbing|Electrical|Roofing|Joinery|Landscaping|Cleaning|Removals|Motors|Garage|Autos|Studio|Studios|Design|Media|Marketing|Recruitment|Talent|Staffing|Analytics|Software|Technologies|Tech|Systems|Labs|Energy|Power|Utilities|Water|Telecom|Broadband|Financial|Finance|Capital|Investments|Mortgages?|Realty|Realtors|Title(?: & Escrow)?|Escrow|Bakery|Café|Cafe|Restaurant|Hotel|Pub|Inn|Salon|Barbers|Gym|Fitness|Care Homes?|Nursing Home|Home Care|Homecare|Health(?:care)?|Health Plan|Health Insurance|Mutual|Union|Federation|Institute|Centre|Center|Hub|Works|Mills?|Farm|Farms|Store|Stores|Shop|Supplies|Merchants|Traders|Distributors|Wholesale|Components|Manufacturing|Industries|Engineering|Devices|Airways|Airlines|Insure|Pediatrics|Paediatrics|Arborists|Contractors|Pensions|Harriers|Gallery|Theatre|Theater|Larder|Manor)(?:[ \t]+&[ \t]+[\p{Lu}][\p{L}]{1,20})?(?![\p{L}\p{N}])(?![ \t]+(?:\p{Lu}\p{Ll}|of[ \t]))`, 'gu'), true);
  // Heads that name a ward or a field as often: three words or more ("Lochside Maternity Unit",
  // "Green Mountain Internal Medicine", "Red River Cold Storage", "Aire Valley Pathology").
  orgScan(new RegExp(String.raw`(?<![\p{L}\p{N}])${ORG_WORDS}[ \t]+(?:Unit|Medicine|Storage|Collection|Pathology|Imaging|Radiology|Law|Legal Aid|Estate|Castings|Payroll|Food Share|Service)(?![\p{L}\p{N}])(?![ \t]+(?:\p{Lu}\p{Ll}|of[ \t]))`, 'gu'), true, 3);

  // Names by layout. Not where an organisation was found ("Pratt Hoffmann Consulting, +49 …").
  const organisations = hits.filter((h) => h.kind === 'ORG');
  const organisation = (s0, e0) => organisations.some((h) => h.start < e0 && h.end > s0);
  // A name line over an address, phone or e-mail (letterheads, CVs, envelopes):
  // "Oisín Mac Giolla Phádraig\n14 Larkspur Close", "JAMAL WINTHROP-ESPARZA\nAtlanta, GA 30316".
  const CAPS_NAME = String.raw`[\p{Lu}][\p{Lu}'’]{1,40}(?:-[\p{Lu}][\p{Lu}'’]{1,40})*(?:[ \t]+(?:Ó|NÍ|MAC|AP|DE|VAN)?[ \t]*[\p{Lu}][\p{Lu}'’]{1,40}(?:-[\p{Lu}][\p{Lu}'’]{1,40})*){1,3}`;
  for (const m of text.matchAll(new RegExp(String.raw`(?:^|\n)[ \t]*(${NAME_SEQ}|${CAPS_NAME})(?:[ \t]*,[ \t]*(?:[A-Z]{2,5}(?:-[A-Z])?|Ph\.?D|M\.?D|MSc|BSc|BA|MA|LLB)(?:,[ \t]*(?:[A-Z]{2,5}|PhD|MSc|BSc|BA|MA))*)?[ \t]*(?=\n)`, 'gu'))) {
    const v = m[1];
    if (!/[ \t]/.test(v) || !ok(v) || !english(m.index + m[0].length - 1) || LEAD_ROLE.test(firstWord(v))) continue;
    if (placeClass(v) >= 0) continue; // the town line of an address ("Little Snoring")
    const lineEnd = m.index + m[0].length;
    const next = text.indexOf('\n', lineEnd + 1);
    const nextEnd = next < 0 ? text.length : next;
    const below = hits.some((h) => h.start > lineEnd && h.start <= lineEnd + 4 && h.end <= nextEnd + 1
      && (h.kind === 'ADDRESS' || h.kind === 'PHONE' || h.kind === 'EMAIL'));
    if (!below) continue;
    const start = m.index + m[0].indexOf(v);
    if (organisation(start, start + v.length)) continue;
    if (/[a-z]/.test(v) || v.length > 6) push(start, start + v.length, 'PERSON');
  }
  // A full name right before contact details or a relation: "Tamsin Greaves - 07700 900103",
  // "Odessa Fairbairn,odessa.f@example.com", "Amara Delacourt - mom Simone Delacourt".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])(${NAME_SEQ})(?:[ \t]+(?:and|&)[ \t]+(${NAME_SEQ}))?(?:[ \t]*[-–|,;(][ \t]*|[ \t]+)(?=(?:mom|mum|dad|grandma|grandpa|nan|parent|guardian)[ \t]|[\p{L}\p{N}.+_-]{1,64}@|[+(]?\d[\d ()-]{8,})`, 'gu'))) {
    if (!english(m.index)) continue;
    for (const v of [m[1], m[2]]) {
      if (!v || !/[ \t]/.test(v) || !ok(v) || NOT_SELF.test(firstWord(v)) || LEAD_ROLE.test(firstWord(v))) continue;
      const start = m.index + m[0].indexOf(v);
      if (organisation(start, start + v.length)) continue;
      push(start, start + possessive(v).length, 'PERSON');
    }
  }

  // A US ZIP code is no German postcode: "Lexington, KY 40502\n\nTo whom …" must not
  // take the next line along ("PLZ Ort" rule of patterns.js).
  const zip = new RegExp(String.raw`(?:${US_STATES}|${US_STATE_NAMES})\.?,?[ \t]+$`, 'u');
  for (let i = hits.length - 1; i >= 0; i--) {
    const h = hits[i];
    if (h.kind === 'ADDRESS' && /^\d{5}\s/.test(text.slice(h.start, h.end)) && zip.test(before(h.start, 30))) hits.splice(i, 1);
  }
}

const GERMAN_LEAD = /^(?:Die|Der|Das|Den|Dem|Des|Ein|Eine|Einer|Einem|Einen|Mein|Meine|Meiner|Unser|Unsere|Ihr|Ihre|Dein|Deine|Sein|Seine|Jede|Jeder|Welche|Welcher|Diese|Dieser|Bei|Zur|Zum|Vom|Im|Am|Und|Oder|Mit|Für|Auf|Aus|Nach|Von)$/;
const GENERIC_FIRST = /^(?:Sexual|Assessment|Outpatient|Outpatients|Inpatient|Emergency|Urgent|Primary|Community|Real|Maternity|Intensive|Neonatal|Coronary|Acute|Surgical|Internal|Cold|Case|Contract|Employment|Criminal|Civil|Tax|Property|Local|Nearest|New|Old|Big|Small|Private|Public|State|National|Federal|Primary|Secondary|Junior|Senior|Head|General|Main|Community|District|County|City|Town|Village|Parish|Royal|Catholic|Christian|Islamic|Jewish|Social|Digital|Online|Mobile|Mental|Health|Home|Family|Financial|Medical|Dental|Legal|Data|Software|Customer|Tech|Global|International|European|American|British|Irish|English|Scottish|Welsh|German|Graphic|Web|Content|Sales|Marketing|Product|Project|Human|Our|Your|Their|Investment|Retail|Commercial|Central|Regional|Building|Housing|Student|Students|Medical|Elementary|Middle|High|Grammar|Nursery|Sixth|Further|Higher|Art|Arts|Music|Dance|Drama|Sports?|Football|Rugby|Cricket|Golf|Tennis|Book|Film|Youth|Credit|Debit|Savings|Insurance|Energy|Water|Power|Phone|Broadband|Internet|Cloud|Care|Nursing|Day|Night|Summer|Winter|Weekend|Evening|Morning|Bank|Holiday|Food|Coffee|Pet|Car|Auto|Motor)$/;

// Words that are never the name after "I'm …" ("I'm Jewish", "I'm Irish", "I'm Sorry").
const NOT_SELF = /^(?:Jewish|Muslim|Catholic|Christian|Protestant|Hindu|Sikh|Buddhist|Atheist|Agnostic|Mormon|Irish|British|English|Scottish|Welsh|American|Canadian|Australian|German|French|Polish|Italian|Spanish|Indian|Pakistani|Nigerian|Chinese|Japanese|Black|White|Asian|Latino|Latina|Hispanic|Gay|Lesbian|Bi|Bisexual|Trans|Queer|Straight|Vegan|Vegetarian|Sorry|Fine|Good|Okay|OK|Ok|Happy|So|Very|Really|Just|Still|Also|Currently|Not|Here|Back|Off|On|In|Out|Up|Down|Over|Afraid|Glad|Sure|Free|Busy|Available|Unable|Able|Pregnant|Disabled|Deaf|Blind|Autistic|Dyslexic|Diabetic|Epileptic|Allergic|Self-employed|Retired|Unemployed|Single|Married|Divorced|Widowed|Separated|New|Old|Late|Early|Done|Sick|Ill|Unwell|Tired|Exhausted|Stressed|Worried|Scared|Nervous|Excited|Thrilled|Delighted|Pleased|Grateful|Thankful|Hoping|Looking|Writing|Trying|Planning|Going|Applying|Interested|Based|Moving|Starting|Thinking|Wondering|Struggling|Working|Living|Considering|Due|About|Ready|Responsible|Entitled|Eligible|Aware|Unsure|Confused|Stuck|Lost|Desperate|Fed|Gutted|Absolutely|Totally|Completely|Quite|Pretty|Fairly|Rather|Sort|Kind|Always|Never|Often|Usually|Only|Even|Already|Now|Then|Literally|Honestly|Seriously|Probably|Definitely|Certainly|Wearing|Bringing|Taking|Getting|Having|Doing|Making|Feeling|Being|Head|Chair|Lead|Senior|Junior|Assistant|Deputy|Manager|Director|Owner|Founder|Partner|Member|Volunteer|Parent|Mother|Father|Mum|Mom|Dad|Teacher|Nurse|Doctor|Student|Carer|Caregiver|Tenant|Landlord|Homeowner|Customer|Client|Patient|Applicant|Candidate|Graduate|Postgraduate|Undergraduate|Freelance|Freelancer|Contractor|Consultant|Engineer|Developer|Designer|Writer|Author|Editor|Admin|Administrator|Secretary|Treasurer|President|Captain|Coach|Officer|Agent|Executor|Trustee|Guarantor|Witness|Defendant|Claimant|Plaintiff|Appellant|Respondent|Executive|Specialist|Coordinator|Supervisor|Technician|Analyst|Accountant|Solicitor|Lawyer|Attorney|Barrister|Paralegal|Pharmacist|Dentist|Surgeon|Paramedic|Midwife|Therapist|Counsellor|Counselor|Psychologist|Psychiatrist|Physio|Physiotherapist|Electrician|Plumber|Builder|Driver|Chef|Cook|Waiter|Waitress|Barista|Bartender|Cleaner|Receptionist|Cashier|Clerk|Apprentice|Intern|Trainee|Probationer|Hairdresser|Barber|Mechanic|Joiner|Carpenter|Plasterer|Painter|Decorator|Gardener|Farmer|Fisherman|Soldier|Veteran|Pensioner|Doing|First|Second|Third|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten|Twenty|Thirty|Forty|Fifty|Sixty|Seventy|Eighty|Ninety|Hundred)$/;

// Roles and titles before a name in a list or a letterhead (German ones too: "Mutter Nicole …").
const LEAD_ROLE = /^(?:Herr|Herrn|Frau|Mutter|Vater|Oma|Opa|Tochter|Sohn|Kind|Ehemann|Ehefrau|Bruder|Schwester|Partner|Partnerin|Kontakt|Ansprechpartner|Ansprechpartnerin|Mom|Mum|Dad|Grandma|Grandpa|Nan|Parent|Guardian|Contact|Tenant|Landlord|Client|Patient|Customer|Flat|Unit|Apt|Room|Office|Team|Dept|Department)$/;

/** True if a text is mostly German (more German than English function words). */
function germanText(text) {
  const sample = text.length > 20000 ? text.slice(0, 20000) : text;
  const de = (sample.match(GERMAN_FN) || []).length;
  const en = (sample.match(ENGLISH_FN) || []).length;
  return de > en;
}
const GERMAN_FN = /(?<![\p{L}])(?:der|die|das|und|ist|nicht|ich|wir|mit|für|auf|eine?|einen|einem|dem|den|des|sie|habe|hat|sind|wird|oder|aber|auch|noch|mein|meine|bei|zum|zur|vom|nach|aus|wie|kann|bitte|sehr|seit|über|im|zu|von|ihnen|wenn|dass|nur|uns|euch|du|dir|dich)(?![\p{L}])/giu;
const ENGLISH_FN = /(?<![\p{L}])(?:the|and|is|are|was|were|of|to|you|for|with|my|your|it|this|that|have|has|on|at|be|will|can|please|we|our|from|not|but|if|i|me|he|she|they|his|her|their)(?![\p{L}])/giu;

// Addresses from books, films and history.
const FAMOUS_ADDRESS = /^(?:221B Baker Street|10 Downing Street|1600 Pennsylvania Avenue|742 Evergreen Terrace|4 Privet Drive|12 Grimmauld Place|7 Eccles Street|62 West Wallaby Street|31 Spooner Street|124 Conch Street|17 Cherry Tree Lane|32 Windsor Gardens)\b/;
// Streets that everyone knows: no one's address on their own.
const NOT_STREET_EN = /^(?:Oxford Street|Regent Street|Bond Street|Baker Street|Abbey Road|Downing Street|Carnaby Street|Grafton Street|O'Connell Street|Henry Street|Princes Street|Royal Mile|Fleet Street|Wall Street|Broadway|Fifth Avenue|Park Avenue|Madison Avenue|Sunset Boulevard|Hollywood Boulevard|Bourbon Street|Lombard Street|Penny Lane|Coronation Street|Sesame Street|Electric Avenue|Easy Street|High Street|Main Street|Church Street|Station Road|Park Lane|Mulholland Drive|Pennsylvania Avenue)$/;

// Last words of job titles, departments and teams: never the end of a name.
const ROLE_LAST = /^(?:Limited|Ltd|PLC|Plc|LLP|LLC|Inc|Corp|Corporation|Company|Holdings|Lettings|Solicitors|Associates|Partners|Surgery|Clinic|Hospital|School|College|University|Academy|Bank|Insurance|Trust|Foundation|Council|Association|Agency|Consulting|Society|Group|Manager|Managers|Technician|Department|Dept|Disputes|Team|Officer|Director|Assistant|Coordinator|Co-ordinator|Administrator|Services|Service|Support|Office|Unit|Desk|Lead|Supervisor|Consultant|Specialist|Engineer|Analyst|Secretary|Treasurer|Chair|Chairperson|Clerk|Advisor|Adviser|Executive|Representative|Agent|Nurse|Practitioner|Registrar|Physician|Therapist|Teacher|Lecturer|Professor|Head|Principal|Receptionist|Worker|Operative|Inspector|Surveyor|Partner|Associate|Intern|Apprentice|Trainee|Volunteer|Committee|Board|Panel|Group|Section|Division|Branch|Admissions|Enquiries|Inquiries|Accounts|Payroll|Billing|Claims|Complaints|Resources|Relations|Operations|Development|Management|Recruitment|Procurement|Compliance|Finance|Marketing|Sales|Security|Reception|Helpdesk|Helpline|Hotline|Centre|Center)$/;

// Relations and roles before a name ("my son Callum", "my landlord, Fergal Mulqueen").
const RELATION = [
  '(?:sister|brother|mother|father|son|daughter)-in-law', 'son', 'daughter', 'child', 'kid', 'boy', 'girl', 'baby', 'husband', 'wife',
  'partner', 'fianc[ée]e?', 'boyfriend', 'girlfriend', 'bf', 'gf', 'ex', 'mum', 'mom', 'mam', 'mammy', 'mother', 'dad', 'daddy', 'father', 'parent',
  'nan', 'nana', 'nanna', 'gran', 'granny', 'grandma', 'grandmother', 'grandad', 'granddad', 'grandpa', 'grandfather', 'grandson',
  'granddaughter', 'grandchild', 'aunt', 'auntie', 'aunty', 'uncle', 'cousin', 'niece', 'nephew', 'brother', 'sister', 'bro', 'sis', 'twin',
  'stepson', 'stepdaughter', 'stepmum', 'stepmom', 'stepdad', 'godson', 'goddaughter', 'godmother', 'godfather', 'friend', 'best friend',
  'mate', 'pal', 'bestie', 'flatmate', 'housemate', 'roommate', 'neighbours?', 'neighbors?', 'colleague', 'co-?worker', 'boss',
  '(?:line[ \\t]+)?manager', 'supervisor', 'team lead', 'employee', 'employer', 'landlord', 'landlady', 'tenant', 'lodger', 'client', 'patient',
  'student', 'pupil', '(?:son\'s|daughter\'s|kid\'s|child\'s)[ \\t]+teacher', 'teacher', 'tutor', 'coach', 'GP', 'doctor', 'consultant', 'surgeon', 'dentist',
  'midwife', 'nurse', 'health visitor', 'therapist', 'counsell?or', 'psychiatrist', 'psychologist', 'solicitor', 'lawyer', 'attorney',
  'accountant', 'caseworker', 'case worker', 'social worker', 'carer', 'caregiver', 'nanny', 'childminder', 'babysitter', 'cleaner',
  'plumber', 'electrician', 'builder', 'recruiter', 'interviewer', 'agent', 'adjuster', 'technician', 'engineer', 'driver', 'mentor',
  'sponsor', 'pastor', 'priest', 'vicar', 'executor', 'guarantor', 'witness', 'referee', 'former employee', 'apprentice', 'assistant',
].join('|');
// Words after a relation that are no name ("my son Is", "my GP Surgery", "my manager Said").
const RELATION_NOT_NAME = /^(?:Is|Was|Has|Had|And|But|Surgery|Practice|Clinic|Centre|Center|Hospital|School|College|University|Office|Team|Group|Services?|Account|Agency|Company|Group|Said|Says|Told|Asked|Wants|Thinks|Keeps|Got|Gets|Gave|Will|Would|Can|Could|Should|Did|Does|Also|Just|Still|Never|Always|Who|Which|When|Where|Lives|Lived|Works|Worked|Uses|Used|Needs|Needed|Called|Rang|Emailed|Texted|Sent|Left|Moved|Died|Passed|Christmas|Easter|Day|Birthday|Party|Wedding|Funeral|Card|Gift|Present|Letter|Email|Message|Text|Note|Report|Appointment|Meeting|Review|Reference|Contract|Agreement|Deposit|Rent|Bill|Bills|Fees?)$/;

// Roles, relations and origins: a person is meant, but the word is no name.
const ROLE_WORDS_EN = /^(?:Landlord|Landlady|Tenant|Solicitor|Claimant|Defendant|Doctor|Nurse|Midwife|Manager|Boss|Neighbour|Neighbor|Flatmate|Housemate|Roommate|Colleague|Client|Customer|Patient|Carer|Caseworker|Plumber|Electrician|Builder|Contractor|Teacher|Headteacher|Principal|Tutor|Therapist|Counsellor|Consultant|Surgeon|Dentist|Optician|Pharmacist|Paramedic|Recruiter|Employer|Employee|Applicant|Executor|Trustee|Guarantor|Witness|Accountant|Receptionist|Mum|Mom|Mam|Dad|Nan|Nana|Gran|Granny|Grandad|Grandpa|Grandma|Aunt|Auntie|Uncle|Cousin|Niece|Nephew|Son|Daughter|Husband|Wife|Partner|Boyfriend|Girlfriend|Fiancé|Fiancée|Ex|Sister|Brother|Baby|Bestie|Mate|Lad|Lads|Team|Everyone|All|Folks|Chair|Secretary|Treasurer|Coach|Captain|Officer|Sergeant|Inspector|Constable|Judge|Magistrate|Registrar|Caretaker|Janitor|Supervisor|Director|Chairman|Chairwoman|Chairperson|President|Governor|Mayor|Councillor|Senator|Pastor|Priest|Vicar|Rabbi|Imam|Father|Mother|Sir|Madam)$/;

// ---- Tables -------------------------------------------------------------------
// A header line names its columns ("Employee, Emp no, NI number, DOB"); the
// values below it are what the column says, whatever they look like. Only
// headers with at least two personal columns count, so a price list with a
// "Name" column stays untouched.
const COLUMN_KINDS = [
  ['PERSON', /^(?:(?:full|first|last|sur|given|family|fore|employee|patient|client|customer|tenant|student|pupil|member|staff|contact|applicant|guest|resident)[ ]?name|name|employee|surname|forename|patient|client|tenant|student|pupil|member|staff member|applicant|resident)$/i],
  ['ID', /^(?:(?:emp(?:loyee)?|staff|member|membership|student|pupil|patient|customer|account|acct|policy|payroll|client|case|claim|ref(?:erence)?|nhs|ni|nino|ssn|pps|ppsn|mrn|hospital|passport|licen[cs]e|badge|tenant|unit)\.?[ ]?(?:no\.?|nr\.?|number|num|#|id|ref)|id|nhs|ni|nino|ssn|mrn|ppsn?|tin|ein|utr)$/i],
  ['DATE', /^(?:dob|d\.o\.b\.?|date of birth|birth[ ]?date|birthday|born)$/i],
  ['ADDRESS', /^(?:zip|zip[ ]?code|post[ ]?code|postal[ ]?code|eircode|address|street|street address|home address|address line[ ]?\d)$/i],
  ['PHONE', /^(?:phone|tel\.?|telephone|mobile|cell|phone[ ](?:no\.?|number)|mobile[ ](?:no\.?|number)|contact[ ]number)$/i],
  // French and Spanish tables ("Nom;Prénom;Date de naissance;NIR", "Nombre | Apellidos | DNI").
  ['PERSON', /^(?:nom|prénom|prenom|nom de famille|nom et prénom|nom complet|nom d['’]usage|nom de naissance|salarié|salariée|employé|employée|élève|eleve|patient|patiente|locataire|adhérent|adhérente|nombre|apellidos?|primer apellido|segundo apellido|nombre y apellidos|nombre completo|trabajador|trabajadora|empleado|empleada|alumno|alumna|paciente|inquilino|inquilina|socio|socia|titular)$/i],
  ['ID', /^(?:matricule|n° (?:de )?(?:sécurité sociale|ss|salarié|adhérent|dossier|client|contrat)|nir|nss|n° ss|numéro de sécurité sociale|siret|siren|nas|avs|n° avs|niss|dni|nie|nif|dni\/nie|nif\/nie|cif|naf|nuss|n\.?º? (?:afiliación|ss|seguridad social)|tarjeta sanitaria|cip|nhc|expediente|póliza|n\.?º? de póliza|id)$/i],
  ['DATE', /^(?:date de naissance|né\(?e?\)? le|ddn|fecha de nacimiento|f\. ?nac\.?|fecha nac\.?|nacimiento)$/i],
  ['ADDRESS', /^(?:adresse|domicile|code postal|cp|rue|dirección|direccion|domicilio|código postal|codigo postal|c\.p\.|calle)$/i],
  ['PHONE', /^(?:téléphone|telephone|tél\.?|portable|mobile|gsm|teléfono|telefono|tel[ée]f\.?|tlf\.?|móvil|movil)$/i],
];
const columnKind = (cell) => {
  const name = cell.trim().replace(/[ ]+/g, ' ');
  for (const [kind, re] of COLUMN_KINDS) if (re.test(name)) return kind;
  return null;
};
const cellsOf = (line, sep) => {
  const cells = [];
  let at = 0;
  for (const part of line.split(sep)) {
    const lead = part.length - part.trimStart().length;
    cells.push({ value: part.trim(), start: at + lead, end: at + lead + part.trim().length });
    at += part.length + sep.length;
  }
  return cells;
};
const CELL_OK = {
  PERSON: (v) => /^[\p{L}][\p{L}'’., -]{1,60}$/u.test(v) && !ROLE_WORDS_EN.test(v),
  ID: (v) => /\d/.test(v) && v.length <= 30,
  DATE: (v) => /\d/.test(v) && v.length <= 24,
  ADDRESS: (v) => /[\p{L}\d]/u.test(v) && v.length <= 80,
  PHONE: (v) => (v.match(/\d/g) || []).length >= 6,
};

function detectColumns(text, push, hits = []) {
  const lines = [];
  for (const m of text.matchAll(/[^\n]+/g)) lines.push({ text: m[0], start: m.index });
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].text;
    const sep = ['\t', ';', '|', ','].find((s) => head.split(s).length >= 3);
    if (!sep) continue;
    const header = cellsOf(head, sep);
    if (header.some((c) => !/^[\p{L}][\p{L} .#/°º'’()-]{0,30}$/u.test(c.value))) continue;
    const kinds = header.map((c) => columnKind(c.value));
    if (kinds.filter(Boolean).length < 2) continue;
    const nameAt = kinds.indexOf('PERSON');
    for (let j = i + 1; j < lines.length; j++) {
      const line = lines[j];
      let cells = cellsOf(line.text, sep);
      // Thousands separators ("£2,145.00") are no column break.
      if (sep === ',') {
        cells = cells.reduce((out, c) => {
          const prev = out[out.length - 1];
          if (prev && c.start === prev.end + 1 && /^\d{3}(?:\.\d+)?$/.test(c.value) && /\d$/.test(prev.value)) {
            out[out.length - 1] = { ...prev, end: c.end, value: line.text.slice(prev.start, c.end) };
          } else out.push(c);
          return out;
        }, []);
      }
      // "Surname, Firstname" in a comma table takes one cell more than the header.
      if (sep === ',' && nameAt >= 0 && cells.length === header.length + 1
        && /^[\p{Lu}][\p{L}'’-]+$/u.test(cells[nameAt].value) && /^[\p{Lu}][\p{L}'’-]+$/u.test(cells[nameAt + 1].value)) {
        cells = [...cells.slice(0, nameAt), { ...cells[nameAt], end: cells[nameAt + 1].end, value: '' }, ...cells.slice(nameAt + 2)];
        cells[nameAt].value = line.text.slice(cells[nameAt].start, cells[nameAt].end);
      }
      if (cells.length !== header.length) break;
      // The next table's header ends this one.
      if (cells.filter((c) => columnKind(c.value)).length >= 2) break;
      cells.forEach((c, k) => {
        const kind = kinds[k];
        if (!kind || !c.value || !CELL_OK[kind](c.value)) return;
        const start = line.start + c.start;
        const end = line.start + c.end;
        // A date found already (without the column) is a birth date all the same.
        if (kind === 'DATE') for (const h of hits) if (h.kind === 'DATE' && h.start <= start && h.end >= end) h.birth = true;
        push(start, end, kind, kind === 'DATE' ? { birth: true } : undefined);
      });
    }
  }
}

module.exports = { detectEnglish, germanText, NOT_SELF, nhsValid, ppsValid, abaValid, ROLE_WORDS_EN, UK_POSTCODE, EIRCODE, US_STATES };
