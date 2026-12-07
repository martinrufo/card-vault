// Read a graded slab's label: grading company, grade, card number, name and cert number.

const COMPANIES = [
  [/\bPSA\b/, 'PSA'],
  [/\bCGC\b/, 'CGC'],
  [/\b(?:BGS|BECKETT)\b/, 'BGS'],
  [/\bSGC\b/, 'SGC'],
  [/\bTAG\b/, 'TAG'],
];
// PSA's grade words, longest first so "GEM MT" wins over "MT", "NM-MT" over "NM", "VG-EX" over "EX".
const GRADE_WORDS = ['GEM\\s*-?\\s*MT', 'GEM\\s*MINT', 'PRISTINE', 'NM\\s*-\\s*MT\\+?', 'EX\\s*-\\s*MT', 'VG\\s*-\\s*EX', 'MINT\\+?', 'NM', 'EX', 'VG', 'GOOD', 'FR', 'PR'];
const GRADE = '(10|[1-9](?:\\.5)?)(?![\\d.])';
const WORD_THEN_GRADE = new RegExp(`\\b(?:${GRADE_WORDS.join('|')})\\s*${GRADE}`);
// "EX" is both a grade word and part of names like "CHARIZARD EX": only a grade word with a grade rules a line out.
const NAME_STOP = /\b(?:POK[EÉ]MON|PSA|CGC|BGS|BECKETT|SGC|TAG|CERT)\b/i;

const validGrade = (s) => {
  const g = Number(s);
  return Number.isFinite(g) && g >= 1 && g <= 10 ? g : null;
};

/** @returns {{company: string|null, grade: number|null, number: string|null, name: string|null, cert: string|null}} */
export function parseSlabLabel(text) {
  const t = String(text || '');
  const up = t.toUpperCase();

  let company = null;
  let grade = null;
  for (const [re, name] of COMPANIES) {
    const m = up.match(re);
    if (!m) continue;
    company = name;
    // "CGC 9.5", "BECKETT 9.5": the grade right after the company name.
    const after = up.slice(m.index + m[0].length).match(new RegExp(`^\\s*${GRADE}`));
    if (after) grade = validGrade(after[1]);
    break;
  }
  if (grade == null) {
    const m = up.match(WORD_THEN_GRADE);
    if (m) {
      grade = validGrade(m[1]);
      // PSA prints a grade word before the number and rarely its own name on the label.
      if (grade != null && !company) company = 'PSA';
    }
  }

  const num = up.match(/#\s*([A-Z]{0,4}\d{1,3}[A-Z]?)\b/) || up.match(/\b(\d{1,3})\s*\/\s*\d{1,3}\b/);
  const certs = up.match(/\b\d{7,10}\b/g);
  const looksLikeLabel = company || grade != null || num || certs;
  const name = looksLikeLabel
    ? t.split(/\n+/).map((l) => l.trim())
        .find((l) => l.length >= 3 && /^[A-Za-zÀ-ÿ'’&.\- ]+$/.test(l) && !NAME_STOP.test(l) && !WORD_THEN_GRADE.test(l.toUpperCase())) || null
    : null;

  return {
    company: grade != null || company ? company : null,
    grade,
    number: num ? num[1] : null,
    name,
    cert: certs ? certs[certs.length - 1] : null,
  };
}
