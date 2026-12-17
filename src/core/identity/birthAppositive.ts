import type { Span } from '../types';
import { isTitle } from '../context/titles';
import { isRoleWord, isRoleAbbreviation, isNonNameWord } from '../context/roleWords';
import { isAmbiguousWord } from '../context/commonWords';
import { isCountryName, isCityName } from '../context/places';
import { isSentenceOpener } from '../context/sentenceOpeners';

// Latin letter classes (mirrors identity/emailNames.ts): accept diacritics so an
// accented out-of-dictionary surname ("Grębowicz", "Wróblewska") is still a
// name-shaped token here.
const LATIN_UPPER = 'A-Z\\u00C0-\\u00D6\\u00D8-\\u00DE\\u0100-\\u024F';
const LATIN_LOWER = 'a-z\\u00DF-\\u00F6\\u00F8-\\u00FF\\u0100-\\u024F';
const LATIN_ANY =
  'A-Za-z\\u00C0-\\u00D6\\u00D8-\\u00DE\\u00DF-\\u00F6\\u00F8-\\u00FF\\u0100-\\u024F';
const TITLECASE_TOKEN = `[${LATIN_UPPER}][${LATIN_LOWER}]+(?:-[${LATIN_UPPER}][${LATIN_LOWER}]+)*`;

// A 2–3 Title-Case token run sitting flush against the end of the substring that
// precedes the opening paren. A non-letter boundary (or string start) in front
// keeps us from biting into the middle of a longer chain, and the Title-Case
// shape (cap-initial + at least one lowercase letter) already excludes all-caps
// acronyms ("DOB", "CEO", "HR") without a separate guard.
const RUN_BEFORE_PAREN = new RegExp(
  `(?:^|[^${LATIN_ANY}])(${TITLECASE_TOKEN}(?:\\s+${TITLECASE_TOKEN}){1,2})\\s*$`
);

// The parenthetical interior that must sit between the '(' and the birth date:
// an explicit birth cue (mirrors the cue set in detectors/structured/dateOfBirth.ts)
// followed only by separators, flush against the date. Requiring the cue — not
// just any '(' — is the precision gate: it fires on "(DOB: …)" / "(born …)" /
// "(geb. …)" but never on an incidental parenthetical that happens to contain a
// date. The DATE_OF_BIRTH span the caller passes in has already confirmed the
// cue binds the date; this check additionally confirms the cue+date are wrapped
// in parens directly behind the name run.
const PAREN_CUE_BEFORE_DATE = new RegExp(
  '\\(\\s*(?:' +
    'date\\s+of\\s+birth|birth\\s*date|d\\.?\\s*o\\.?\\s*b\\.?|born(?:\\s+on)?|birthday|' +
    'geburtsdatum|geburtstag|geboren(?:\\s+am)?|geb\\.?' +
    ')[\\s:.,-]*$',
  'i'
);

// How far back to look for the opening paren + cue. "(date of birth on: " is the
// longest realistic interior; 32 chars covers it and bounds the scan.
const MAX_CUE_LOOKBACK = 32;

function isNameShapedToken(token: string): boolean {
  const lower = token.toLowerCase();
  // Structural / role / title cues and ambiguous vocabulary (cities, months,
  // "April", "Baker") are never carried as a name part — the same gates the
  // chain detector applies. A sentence opener ("Per", "Van", "Mai") is NOT
  // rejected here: the birth-date appositive is strong enough to vouch for a
  // name token that collides with a function word, which is exactly the class
  // this anchor exists to recover.
  return !(
    isTitle(token) ||
    isRoleWord(token) ||
    isRoleAbbreviation(token) ||
    isNonNameWord(token) ||
    isAmbiguousWord(lower) ||
    isCountryName(lower) ||
    isCityName(lower)
  );
}

/**
 * Birth-date appositive anchor: a Title-Case name run immediately followed by a
 * parenthetical date of birth — "Per Eriksen (DOB: 1991-09-03)", "Jana Novák
 * (born 03/14/1985)", "X Y (geb. …)" — is a person, regardless of whether any
 * token is in the dictionary. A parenthetical DOB is an explicit identity
 * annotation that attaches to a named subject, so it generalizes the whole class
 * of names (any language, any OOV surname, and — crucially — given names that
 * collide with function words like the Scandinavian "Per", which the chain
 * detector's sentence-opener guard otherwise refuses to anchor).
 *
 * Precision is held structurally, not by the dictionary:
 *   - The appositive must be a genuine birth-date span (passed in by the caller)
 *     wrapped in parens with only a birth cue between '(' and the date.
 *   - The run is 2–3 Title-Case tokens, each name-shaped (not a title, role,
 *     structural noun, ambiguous vocab, country, or city).
 *   - A leading sentence-opener token ("Hi", "Dear", "Regards") is trimmed as
 *     long as ≥ 2 name tokens remain, so a greeting is not redacted as part of
 *     the name while "Per Eriksen" (where "Per" is the only opener and dropping
 *     it would leave a lone surname) is kept intact.
 *
 * Emits a PERSON span over the run; overlap resolution dedupes it against any
 * chain span the normal detector already produced for the same name.
 */
export function detectNamesByBirthAppositive(text: string, dobSpans: readonly Span[]): Span[] {
  const out: Span[] = [];

  for (const dob of dobSpans) {
    if (dob.type !== 'DATE_OF_BIRTH') continue;

    // The text immediately before the date must be "( <birth cue> " — the
    // parenthesized DOB form. This locates the opening paren.
    const cueWindow = text.slice(Math.max(0, dob.start - MAX_CUE_LOOKBACK), dob.start);
    const cueMatch = cueWindow.match(PAREN_CUE_BEFORE_DATE);
    if (!cueMatch) continue;
    // Offset of the '(' that opens the appositive, in the full text.
    const parenIdx = dob.start - (cueWindow.length - (cueMatch.index ?? 0));

    const runMatch = text.slice(0, parenIdx).match(RUN_BEFORE_PAREN);
    if (!runMatch) continue;
    let tokens = runMatch[1].split(/\s+/);

    // Trim a leading clause-opener ("Hi Per Eriksen" → "Per Eriksen") while a
    // 2-token name still remains, so the greeting is not swept into the span.
    while (tokens.length > 2 && isSentenceOpener(tokens[0])) tokens = tokens.slice(1);

    if (tokens.length < 2) continue;
    if (!tokens.every(isNameShapedToken)) continue;

    const runText = tokens.join(' ');
    // Re-anchor the (possibly trimmed) run to its real offset: it ends at the
    // char before parenIdx, so find its last occurrence in the preceding slice.
    const spanStart = text.lastIndexOf(runText, parenIdx);
    if (spanStart < 0) continue;

    out.push({
      start: spanStart,
      end: spanStart + runText.length,
      type: 'PERSON',
      text: runText,
      // An explicit birth-date appositive is a strong, cue-backed identity
      // signal — above the chain detector's default 0.5 threshold and on par
      // with the parenthetical alias cue (aliasInParens), but below a
      // title-backed 1.0 chain so a future precision tweak can re-rank.
      confidence: 0.9,
      source: 'names',
    });
  }

  return out;
}
