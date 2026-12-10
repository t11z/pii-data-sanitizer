import type { NameSource, Script, Span, Tier, Token } from '../types';
import { tokenize } from '../tokenize';
import { isParticle } from '../context/particles';
import { isTitle } from '../context/titles';
import { isAmbiguousWord } from '../context/commonWords';
import {
  isRoleWord,
  isRoleAbbreviation,
  isNonNameWord,
  isHandoffFrame,
  isSourceFrame,
} from '../context/roleWords';
import { isSentenceOpener } from '../context/sentenceOpeners';
import { isLikelyAcronym } from '../context/acronyms';
import { isCountryName, isCityName, isPlacePrefix } from '../context/places';
import { scoreName } from '../scoring';
import { latinFold } from '../latinFold';

function isCapitalized(token: string): boolean {
  const first = token[0];
  return !!first && first !== first.toLowerCase() && first === first.toUpperCase();
}

/**
 * ASCII-folds the surface form so an accented or precomposed-Latin spelling
 * ("García", "Jørgensen", "Łukasz", "Reuß") matches the folded dictionary entry
 * ("garcia", "jorgensen", "lukasz", "reuss") that the ingest sources already
 * ship. The single rule is shared with the build-time `asciiFold` so what gets
 * stored at build time is exactly what gets looked up at runtime — see
 * `src/core/latinFold.ts` for the per-character rationale.
 *
 * Only used on the Latin path: combining marks in Arabic harakat, Hebrew niqqud
 * and Devanagari matras are lexically meaningful, so folding them would corrupt
 * native-script lookups (see callers, gated on script === 'Latin').
 */
export function foldLatin(word: string): string {
  return latinFold(word);
}

/** Membership for one already-lowercased word, with a Latin diacritic-fold fallback. */
function lookup(
  has: (name: string, script: Script) => boolean,
  word: string,
  script: Script
): boolean {
  if (has(word, script)) return true;
  if (script === 'Latin') {
    const folded = foldLatin(word);
    if (folded !== word && has(folded, script)) return true;
  }
  return false;
}

/**
 * Roots to try for a single-letter apostrophe-prefixed token — `O'`, `D'`,
 * `L'`, `M'`. Restricted to the apostrophe sitting at index 1 of the lowercased
 * token: that is exactly the Irish `O'`, Italian/French `D'`, French `L'`/`M'`
 * particle shape the ingest sources glue into one lexeme but don't index by the
 * compound surface form. Every other apostrophe placement (contractions like
 * "don't", place-names like "Ta'if") either has the apostrophe elsewhere or is
 * filtered upstream by `isCapitalized`, so this fallback can't loosen matching
 * beyond that one morphological class.
 *
 * Two spellings coexist across sources for this class, so we try BOTH:
 *   - the post-particle root — "sullivan" from "o'sullivan" — for surnames the
 *     DB indexes with the particle stripped (the Irish/patronymic convention);
 *   - the apostrophe-elided solid form — "darcy" from "d'arcy", "death" from
 *     "d'eath" — for the Anglo-Norman surnames the DB indexes as one word (the
 *     apostrophe is orthographic, not a separable particle). Without this, a
 *     name like "d'Arcy" only probed "arcy" (absent) and was missed even though
 *     "darcy" is on file. Mirrors the hyphen-split fallback: probe the forms the
 *     DB actually stores, not just the compound surface form.
 */
function apostropheRoots(lowered: string): string[] {
  if (lowered[1] !== "'" && lowered[1] !== '’') return [];
  if (lowered.length <= 2) return [];
  const tail = lowered.slice(2);
  return [tail, lowered[0] + tail];
}

export function givenHit(source: NameSource, token: string, script: Script): boolean {
  const l = token.toLowerCase();
  const has = source.hasGiven.bind(source);
  if (lookup(has, l, script)) return true;
  if (l.includes('-')) return l.split('-').some((p) => lookup(has, p, script));
  return apostropheRoots(l).some((root) => lookup(has, root, script));
}

export function familyHit(source: NameSource, token: string, script: Script): boolean {
  const l = token.toLowerCase();
  const has = source.hasFamily.bind(source);
  if (lookup(has, l, script)) return true;
  if (l.includes('-')) return l.split('-').some((p) => lookup(has, p, script));
  return apostropheRoots(l).some((root) => lookup(has, root, script));
}

function anyHit(source: NameSource, token: Token): boolean {
  return givenHit(source, token.text, token.script) || familyHit(source, token.text, token.script);
}

/** Best tier a token (or any of its hyphen parts) was found in. */
function tierOf(source: NameSource, token: Token): Tier | null {
  const matchTier = source.matchTier;
  if (!matchTier) return 'core'; // sources without tier info count as core
  const l = token.text.toLowerCase();
  const parts = l.includes('-') ? [l, ...l.split('-')] : [l];
  parts.push(...apostropheRoots(l));
  // Mirror the diacritic-fold semantic already used for membership (`lookup()`
  // above): on Latin script the accented and folded spellings are the SAME
  // name, so tier reporting must too. Ingest coverage happens to split common
  // Latin diacritic names across tiers — 'garcía' / 'lópez' / 'josé' / 'maría'
  // land in `ext` while their folded forms 'garcia' / 'lopez' / 'jose' /
  // 'maria' are in the curated `core` pack — so returning the raw lookup on
  // its own mis-tiers the accented form as ext and the single-token ext
  // penalty in scoring drops it below threshold. Query BOTH forms and return
  // the stronger tier (core > ext > null); a diacritic-free token folds to
  // itself so this short-circuits to the raw tier, leaving ASCII paths
  // (including the ext-corroborator backward anchor) unchanged.
  const tierLookup = (p: string): Tier | null => {
    const t = matchTier.call(source, p, token.script);
    if (token.script !== 'Latin') return t;
    const folded = foldLatin(p);
    if (folded === p) return t;
    const tFolded = matchTier.call(source, folded, token.script);
    if (t === 'core' || tFolded === 'core') return 'core';
    if (t === 'ext' || tFolded === 'ext') return 'ext';
    return null;
  };
  let best: Tier | null = null;
  for (const p of parts) {
    const t = tierLookup(p);
    if (t === 'core') return 'core';
    if (t === 'ext') best = 'ext';
  }
  return best;
}

/**
 * Bicameral scripts whose names carry case, so capitalization is a real signal:
 * Latin, Cyrillic, and Greek. These flow through the same capitalization-gated
 * path (require a Cap-initial token plus a DB hit, or an unknown-cap
 * corroborator) — unlike the caseless scripts below, where a bare DB hit
 * suffices. Keeping Cyrillic and Greek here rather than in
 * `isCaselessNameScript` is what stops an ordinary lowercase word in those
 * scripts that happens to collide with a name from detecting. The Latin-only
 * sub-rules the shared path invokes (particle folding, `al-`/`d'` gluing) are
 * themselves gated on `script === 'Latin'`, so they stay inert for Cyrillic and
 * Greek.
 */
function isBicameralNameScript(script: Script): boolean {
  // Armenian carries case (Ա/ա) like Latin/Cyrillic/Greek, so capitalization is
  // a real signal and it flows through the same capitalization-gated path.
  return script === 'Latin' || script === 'Cyrillic' || script === 'Greek' || script === 'Armenian';
}

function isCaselessNameScript(token: Token): boolean {
  return (
    token.script === 'Arabic' ||
    token.script === 'Hebrew' ||
    token.script === 'Devanagari' ||
    token.script === 'Hangul' ||
    token.script === 'Bengali' ||
    token.script === 'Tamil' ||
    token.script === 'Telugu' ||
    token.script === 'Gujarati' ||
    token.script === 'Kannada' ||
    token.script === 'Malayalam' ||
    // Odia (Oriya script) is another unicameral/caseless Indic script.
    token.script === 'Oriya' ||
    // Georgian (Mkhedruli) is unicameral — no case distinction — so a bare DB
    // hit suffices, like the Indic caseless scripts above.
    token.script === 'Georgian' ||
    // Gurmukhi (Punjabi) is caseless too, like the other Indic scripts.
    token.script === 'Gurmukhi' ||
    // Thai is likewise caseless (no upper/lower distinction), so a bare DB hit
    // suffices, matching the Georgian/Indic treatment.
    token.script === 'Thai'
  );
}

/**
 * A hyphen-joined token whose head is a particle and whose tail is capitalized,
 * e.g. "al-Rashid", "al-Najjar", "al-Farouk". The tokenizer glues these into one
 * lowercase-initial token, so without this they would fail the capitalization
 * check and break the name chain.
 */
function particleHyphenName(token: Token): boolean {
  if (token.script !== 'Latin') return false;
  const idx = token.text.indexOf('-');
  if (idx <= 0) return false;
  const head = token.text.slice(0, idx);
  const tail = token.text.slice(idx + 1);
  return isParticle(head) && isCapitalized(tail);
}

/**
 * The apostrophe sibling of `particleHyphenName`: a single-letter elided
 * particle glued by an apostrophe to a capitalized tail — "d'Arcy", "l'Amour",
 * "d'Eath". The particle letter is lowercase, so `isCapitalized` sees the token
 * as uncapitalized and the chain would break on it — exactly the failure
 * `particleHyphenName` fixes for "al-Rashid". Gated on the apostrophe at index 1
 * (the O'/D'/L'/M' class), the same morphological shape `apostropheRoots`
 * probes, so shape recognition and DB membership stay in lock-step. Shape only:
 * `nameLike`/the extension gates still require a DB hit (or an explicit context
 * cue) before promoting, so a non-name like "O'Clock" is not swept in.
 */
function particleApostropheName(token: Token): boolean {
  if (token.script !== 'Latin') return false;
  const t = token.text;
  if (t[1] !== "'" && t[1] !== '’') return false;
  return t.length > 2 && isCapitalized(t.slice(2));
}

function nameLike(token: Token, source: NameSource, allowUnknownCap: boolean): boolean {
  if (isBicameralNameScript(token.script)) {
    if (!isCapitalized(token.text) && !particleHyphenName(token) && !particleApostropheName(token))
      return false;
    // Short ALL-CAPS Latin runs are acronyms / initialisms in prose (ID, PIN,
    // DOB, URL, HQ, ...), never a name part — even when the lowercased form
    // coincidentally appears in the long-tail surname list. Rejecting them here
    // keeps a chain like "Sarah Smith DOB" / "Sarah Smith PIN" from absorbing
    // the label. The check is structural (no closed list), so it generalizes to
    // every acronym, including ones the engine has never seen.
    if (isLikelyAcronym(token.text)) return false;
    return anyHit(source, token) || allowUnknownCap;
  }
  if (isCaselessNameScript(token)) {
    return anyHit(source, token);
  }
  return false;
}

// Horizontal whitespace (space, tab, NBSP, ...) but never a line break: name
// parts may be joined by spaces, not across newlines.
const SINGLE_GAP = /^[^\S\n\r]+$/;
// Middle-initial join: a single dot immediately after a one-letter token, then
// horizontal whitespace ("John D. Smith", "Rajesh R. Iyer"). Permitted only when
// the prior token is an initial (see initialDot below), so a real sentence
// boundary ("…engineer arrived. Bob…") never bridges the gap.
const INITIAL_DOT_GAP = /^\.[^\S\n\r]+$/;
/**
 * A token whose final character is directly followed in the source text by a
 * decimal digit is part of a structured identifier ("CZ6508", "PT50", "XR250",
 * "EU2025-0123"), not a human name. The tokenizer splits the letter prefix off
 * the digit run, throwing away that adjacency cue — this restores it. Human
 * names in real prose are not written fused to digits without whitespace, so
 * the guard generalizes far beyond IBAN/BIC/SWIFT (it also blocks model
 * numbers, ticker symbols, and any letter-then-digit identifier prefix from
 * starting or extending a name chain).
 */
function adjoinsDigit(token: Token, text: string): boolean {
  const next = text.charCodeAt(token.end);
  return next >= 48 && next <= 57;
}
/**
 * Symmetric sibling of `adjoinsDigit`: the character immediately BEFORE the
 * token — with no intervening whitespace — is a decimal digit, so the token is
 * the letter tail of an alphanumeric identifier that the tokenizer split at a
 * digit boundary ("G7K2X9M" → …"X","M"; "PT50X" → "X"). Such a fragment can
 * coincide with a title or role cue ("M" = Monsieur, "No", …), but it is never a
 * real honorific: a genuine title/role word is always preceded by whitespace,
 * punctuation, or the start of text, never glued onto a digit. Rejecting the cue
 * in that position keeps an identifier's trailing letter (passport / BIC /
 * serial / model-number fragment) from spuriously title-anchoring the next
 * capitalized word ("…Passport No. G7K2X9M. Billing to …" → FP "Billing"). The
 * check is structural, so it generalizes to every identifier shape and every
 * title/role token the tokenizer might strand after a digit.
 *
 * Only ONE-letter cues qualify. The stranded identifier tail is a single letter
 * ("M"); a multi-letter honorific glued to a digit ("Ticket 55Mr. Brown", "4Mrs.
 * Lane", "Zimmer 5Mme Laurent") is real text whose whitespace was lost in
 * table / PDF / OCR extraction, and rejecting that cue drops the genuine surname
 * below threshold — a leak, which is worse than the over-redaction we are fixing.
 *
 * The digit run must itself be preceded by a letter, i.e. the cue really sits
 * inside a MIXED alphanumeric identifier ("G7K2X9M", "ABCD12M"). A bare number
 * then a letter ("Ref 12M Dupont", "Code 7M. Hollande") is just as likely a real
 * "M." whose space was lost, so it keeps its title boost. The walk only spans the
 * single digit run before the token, so it stays linear.
 */
function precededByDigit(token: Token, text: string): boolean {
  if (token.start === 0 || token.end - token.start !== 1) return false;
  let k = token.start - 1;
  while (k >= 0 && text.charCodeAt(k) >= 48 && text.charCodeAt(k) <= 57) k--;
  if (k === token.start - 1 || k < 0) return false;
  return /[A-Za-z]/.test(text[k]);
}
/**
 * The "number" abbreviation — "No."/"Nr." (trailing dot) and the ordinal
 * ligatures "Nº"/"N°" — as it appears in support / KYC / CRM prose: "Passport
 * No. A2B4D7K9", "Account Nr. 55-01", "Serial Nº 7788". The tokenizer keeps the
 * letters as a standalone capitalized token, and because "No"/"Nr" *also* sit in
 * the long-tail ext surname list (Korean/Vietnamese "No", …), the chain detector
 * reads the label as a real surname and drags the preceding structural noun
 * ("Passport", "Account", "Serial") in with it — a whole class of false PERSON
 * spans ("Passport No", "Account Nr"). Recognising the abbreviation structurally
 * — the letters immediately followed by '.', or the °-ligature form — blocks the
 * class without touching the dictionary.
 *
 * In practice the dot is frequently dropped ("Passport No L898902C3", "Account
 * No: 55-01", "Ref No ABX-7"), so the dot alone under-covers the class. We also
 * treat "No"/"Nr" as the abbreviation when it directly introduces the value it
 * labels — an identifier token (one containing a digit), reached across optional
 * horizontal whitespace and an optional ':' value separator. That value shape is
 * the discriminator: a genuine "No"/"Nr" *surname* is followed by an ordinary
 * word or another name part ("Kevin No called", "No Yong-Jin"), never by a bare
 * identifier, so those still detect. Only the rare surname sitting directly
 * before a '.' or an identifier is given up — an acceptable trade under the
 * precision-first rule.
 */
function isNumberLabel(token: Token, text: string): boolean {
  if (token.script !== 'Latin') return false;
  const l = token.text.toLowerCase();
  if (l === 'nº' || l === 'n°') return true;
  if (l !== 'no' && l !== 'nr') return false;
  if (text.charCodeAt(token.end) === 46 /* '.' */) return true;
  return labelsIdentifierValue(text, token.end);
}

/**
 * True when the text starting at `pos` (the end of a "No"/"Nr" token) is an
 * identifier value the label introduces: optional horizontal whitespace, an
 * optional single ':' value separator, then an ASCII alphanumeric/hyphen run
 * that contains at least one digit. The digit requirement is what keeps an
 * ordinary following word ("called") or a plain name part ("Yong-Jin") from
 * being read as a labeled value.
 */
function labelsIdentifierValue(text: string, pos: number): boolean {
  let j = pos;
  while (j < text.length && HORIZONTAL_WS.test(text[j])) j++;
  if (text.charCodeAt(j) === 58 /* ':' */) {
    j++;
    while (j < text.length && HORIZONTAL_WS.test(text[j])) j++;
  }
  let hasDigit = false;
  let any = false;
  for (; j < text.length; j++) {
    const c = text.charCodeAt(j);
    if (c >= 48 && c <= 57) {
      hasDigit = true;
      any = true;
    } else if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 45 /* '-' */) {
      any = true;
    } else {
      break;
    }
  }
  return any && hasDigit;
}
// Whitespace plus an optional abbreviation dot, so "Dr. Smith" (the common form)
// gets the title boost — not just "Dr Smith". Never spans a line break.
const TITLE_GAP = /^[^\S\n\r]*\.?[^\S\n\r]*$/;
// Same shape as TITLE_GAP, applied only to abbreviated role cues ("Eng. Petrov")
// so the abbreviation's trailing dot does not break the role-cue link. Full role
// words keep the strict whitespace-only SINGLE_GAP, so a real sentence boundary
// ("...the engineer. Bob ...") never starts a name.
const ROLE_ABBR_GAP = /^[^\S\n\r]*\.?[^\S\n\r]*$/;
// Label-style colon between a role cue and the name: "Engineer: Per Aarvik",
// "Customer: Mary Jones", "Account holder: Bob Davis" — saturates ticket / log /
// form prose. The colon is required (so a sentence boundary "...engineer. Bob..."
// still cannot match this branch), and at least one whitespace must follow it
// (no run-together "Engineer:Per"). Used additively alongside SINGLE_GAP /
// ROLE_ABBR_GAP, so the existing whitespace-only and abbreviation-dot paths are
// unchanged — this only widens the role-cue lookback to accept the label form.
const ROLE_LABEL_GAP = /^[^\S\n\r]*:[^\S\n\r]+$/;
const HORIZONTAL_WS = /[^\S\n\r]/;
const SENTENCE_BOUNDARY = '.!?:;\n\r"“”(';
// "AKA in parens": gap between the last token of a just-emitted name span and
// the alias candidate must be optional horizontal whitespace, an open paren,
// then optional horizontal whitespace — and the closing paren must follow the
// alias directly with at most horizontal whitespace. Both regexes stay
// horizontal so the cue cannot bridge a line break.
const ALIAS_OPEN_GAP = /^[^\S\n\r]*\([^\S\n\r]*$/;
const ALIAS_CLOSE = /^[^\S\n\r]*\)/;

function isSentenceStart(text: string, pos: number): boolean {
  let i = pos - 1;
  while (i >= 0 && HORIZONTAL_WS.test(text[i])) i--;
  if (i < 0) return true;
  return SENTENCE_BOUNDARY.includes(text[i]);
}

interface StartInfo {
  titleBefore: boolean;
  roleBefore: boolean;
  dbHit: boolean;
}

/**
 * Does the token at index `i` lead directly into a *second* name part — another
 * capitalized, non-structural token, reached either immediately or across a run
 * of connective particles ("de", "van der", ...)? All steps stay whitespace-
 * joined on one line. This is the corroboration that lets an otherwise-weak
 * sentence-initial ext token anchor a name: "Bahar Mehrabad", "Marcus de Wilde"
 * carry a real surname after them, whereas a lone "Ask the ...", "Reach out ..."
 * does not (the next token is lowercase). Mirrors the chain-extension rule, so a
 * structural noun ("Service Desk"), role cue ("Dear Customer") or title is not
 * mistaken for the corroborating part.
 */
function nameContinuation(tokens: Token[], i: number, text: string): boolean {
  let j = i;
  while (
    j + 1 < tokens.length &&
    isParticle(tokens[j + 1].text) &&
    SINGLE_GAP.test(text.slice(tokens[j].end, tokens[j + 1].start))
  ) {
    j++;
  }
  const next = tokens[j + 1];
  if (!next) return false;
  if (!SINGLE_GAP.test(text.slice(tokens[j].end, next.start))) return false;
  if (!isBicameralNameScript(next.script)) return false;
  // A bare capitalized follower OR a particle-hyphen-Cap surname the tokenizer
  // keeps as one lowercase-initial unit ("al-Rashid", "el-Sayyid", "abu-Yusuf")
  // — both carry a real surname after the anchor. Without the second clause an
  // Arabic-style sentence start "Muhammad al-Rashid called." is dropped, while
  // the morphologically equivalent bare-Cap form "Bahar Qorvanni called." is
  // accepted by the same path: an asymmetry, not a precision lever.
  if (!isCapitalized(next.text) && !particleHyphenName(next) && !particleApostropheName(next))
    return false;
  if (adjoinsDigit(next, text)) return false;
  if (isNumberLabel(next, text)) return false;
  // A short ALL-CAPS continuation is an acronym label (the "Tech ID" / "Sales QA"
  // shape), not a corroborating second name part — never let it rescue an
  // otherwise-weak ext-tier sentence-start anchor.
  if (isLikelyAcronym(next.text)) return false;
  // A toponym-generic prefix that itself leads into another capitalized token
  // ("... New Zealand", "... San Francisco") is the head of a place name, not a
  // corroborating surname. Without this a weak sentence-opener / ext-tier
  // anchor is rescued by the place ("Visiting New Zealand", "Exploring San
  // Francisco", "Touring New England") and the verb+place promotes as a PERSON.
  // Scoped to the two-token toponym shape: a bare trailing "New"/"San" after a
  // real given name is still a valid continuation. See context/places.ts.
  if (isPlacePrefix(next.text.toLowerCase())) {
    const after = tokens[j + 2];
    if (
      after &&
      SINGLE_GAP.test(text.slice(next.end, after.start)) &&
      isBicameralNameScript(after.script) &&
      isCapitalized(after.text)
    ) {
      return false;
    }
  }
  return !isNonNameWord(next.text) && !isRoleWord(next.text) && !isTitle(next.text);
}

/**
 * Stricter sibling of `nameContinuation` used by the backward-unknown-cap
 * anchor rule below: returns true only when the corroborating token is a
 * DB-confirmed name that is itself `ext`-tier and not in `AMBIGUOUS_WORDS`.
 *
 * Why the tier+ambiguous gate. The backward extension rescues the population
 * "<unknown cap> <known surname>" that the scoring currently drops — a single
 * `ext`-tier hit on its own is below threshold (the `parts === 1 && extOnly`
 * penalty subtracts 0.2 from 0.6 = 0.4 < 0.5). Restricting the corroborator
 * to `ext`-tier means we rescue ONLY the cases that would otherwise lose
 * altogether, while leaving every shape that already detects untouched.
 * Equally important, `core` is dominated by common Anglo names (Anna, John,
 * Smith), so allowing a `core` corroborator would let "<imperative verb> +
 * <core given name>" — "Email John Smith", "Visit Anna" — promote into a
 * person span and break the existing corpus precision. The `AMBIGUOUS_WORDS`
 * filter on the corroborator suppresses the same kind of accidental match on
 * dictionary collisions like pinyin "wei" / month-name "may" that the single-
 * token path is already careful with.
 */
function knownNameAfter(tokens: Token[], i: number, source: NameSource, text: string): boolean {
  let j = i;
  while (
    j + 1 < tokens.length &&
    isParticle(tokens[j + 1].text) &&
    SINGLE_GAP.test(text.slice(tokens[j].end, tokens[j + 1].start))
  ) {
    j++;
  }
  const next = tokens[j + 1];
  if (!next) return false;
  if (!SINGLE_GAP.test(text.slice(tokens[j].end, next.start))) return false;
  if (!isBicameralNameScript(next.script)) return false;
  if (!isCapitalized(next.text) && !particleHyphenName(next) && !particleApostropheName(next))
    return false;
  if (adjoinsDigit(next, text)) return false;
  if (isNumberLabel(next, text)) return false;
  if (isLikelyAcronym(next.text)) return false;
  if (isNonNameWord(next.text) || isRoleWord(next.text) || isTitle(next.text)) return false;
  // A place-prefix corroborator that leads a toponym ("Exploring San Francisco",
  // "Visiting New Zealand") is the head of a place name, not a surname that
  // vouches for the unknown-cap anchor. Same toponym-shape scope as the sibling
  // guard in nameContinuation — see context/places.ts.
  if (isPlacePrefix(next.text.toLowerCase())) {
    const after = tokens[j + 2];
    if (
      after &&
      SINGLE_GAP.test(text.slice(next.end, after.start)) &&
      isBicameralNameScript(after.script) &&
      isCapitalized(after.text)
    ) {
      return false;
    }
  }
  if (!anyHit(source, next)) return false;
  if (tierOf(source, next) !== 'ext') return false;
  if (isAmbiguousWord(next.text.toLowerCase())) return false;
  return true;
}

function nameStart(
  tokens: Token[],
  i: number,
  source: NameSource,
  text: string,
  prevEmittedTailIdx: number
): StartInfo | null {
  const tok = tokens[i];
  if (tok.script === 'Han' || tok.script === 'Other') return null;
  // Structured-identifier prefix fused with a digit run ("XR250", "CZ6508"):
  // never a person name, even if it happens to match the dictionary.
  if (adjoinsDigit(tok, text)) return null;
  // The "number" abbreviation ("No."/"Nr."/"Nº") is a structural label, never a
  // name anchor — even though "No"/"Nr" collide with ext-tier surnames.
  if (isNumberLabel(tok, text)) return null;

  // A token can be either the tail of a name span OR a title/role cue for the
  // next candidate — never both at once. Many honorifics coincide with common
  // family names ("Hajj", "Haji", "Don", "Sayed", "Sayyid", "Rev", "Sir",
  // "Lord", "Lady", "Imam", "Ustad", "Shri", "Smt", …). When such a token
  // closes a name chain we JUST emitted, TITLE_GAP would otherwise accept the
  // sentence-ending period after it as if it were the "Dr." abbreviation dot,
  // spuriously licensing the next capitalized word as a title-anchored name
  // ("Customer Leila Hajj. Email:…" → FP "Email", "Customer Ayla Hajj.
  // Reference:…" → FP "Reference"). The guard is structural: it does not care
  // WHICH title/name is dual-use, so it generalizes to every honorific ever
  // added to titles.ts and every surface form the tokenizer might see.
  const prevWasEmittedNameTail = i > 0 && i - 1 === prevEmittedTailIdx;

  let titleBefore = false;
  let roleBefore = false;
  // `!precededByDigit(prev)` discards a title/role cue that is really the letter
  // tail of an alphanumeric identifier ("…No. G7K2X9M." strands an "M" that
  // collides with the French title Monsieur) — see precededByDigit.
  if (i > 0 && !prevWasEmittedNameTail && !precededByDigit(tokens[i - 1], text)) {
    const prev = tokens[i - 1];
    const between = text.slice(prev.end, tok.start);
    if (isTitle(prev.text) && TITLE_GAP.test(between)) titleBefore = true;
    if (isRoleWord(prev.text)) {
      const roleGap = isRoleAbbreviation(prev.text) ? ROLE_ABBR_GAP : SINGLE_GAP;
      if (roleGap.test(between) || ROLE_LABEL_GAP.test(between)) roleBefore = true;
    }
  }
  // Two-token handoff frame: "<handoff_verb> <connector> <Name>". The cue sits two
  // tokens before the candidate, so the single-step lookback above misses it.
  // Common in support prose across languages ("Escalated to ...", "Assigned to
  // ...", "Eskaliert an ...", "Weitergeleitet an ...") and a strong indicator that
  // what follows is a person. isHandoffFrame requires the verb and connector to
  // belong to the same language (so the English article in "delegated an Urgent
  // Ticket" never matches). Treated as a role cue: scoring still requires parts >=
  // 2, and NON_NAME_WORDS still blocks structural chains, so "Escalated to Customer
  // Service Team" / "Weitergeleitet an Kundenservice Team" remain non-detections.
  // Same emitted-tail guard as the single-token cues above: if either frame slot
  // was just claimed as part of a preceding name span, the frame is spurious.
  if (!roleBefore && i >= 2 && !prevWasEmittedNameTail) {
    const prev = tokens[i - 1];
    const prev2 = tokens[i - 2];
    if (
      isHandoffFrame(prev2.text, prev.text) &&
      SINGLE_GAP.test(text.slice(prev2.end, prev.start)) &&
      SINGLE_GAP.test(text.slice(prev.end, tok.start))
    ) {
      roleBefore = true;
    }
  }
  // Two-token source frame: "<source-noun> <connector> <Name>", parallel to
  // the handoff frame but for origin-of-message cues ("Complaint from …",
  // "Email from …", "Bericht von …"). Same gating: the noun and connector must
  // belong to the same language entry in SOURCE_FRAMES so cross-language mixes
  // ("update von …" / "Anfrage from …") never fire, and the two cue tokens stay
  // on one whitespace-joined line. Scoring still requires parts >= 2 to credit
  // the cue, and NON_NAME_WORDS still breaks structural follow-ons, so single
  // capitalized words after the connector ("Letter from London arrived") and
  // structural chains ("Notification from Customer Service Team") never
  // promote on the cue alone.
  if (!roleBefore && i >= 2 && !prevWasEmittedNameTail) {
    const prev = tokens[i - 1];
    const prev2 = tokens[i - 2];
    if (
      isSourceFrame(prev2.text, prev.text) &&
      SINGLE_GAP.test(text.slice(prev2.end, prev.start)) &&
      SINGLE_GAP.test(text.slice(prev.end, tok.start))
    ) {
      roleBefore = true;
    }
  }

  const dbHit = anyHit(source, tok);

  if (isBicameralNameScript(tok.script)) {
    // Title/role-anchored particle start: "Dr. van der Berg", "Ms. de Vries",
    // "Engineer de Wilde". A title or role cue sits immediately before a particle
    // that opens a (possibly multi-) particle run leading into a capitalized
    // surname. The chain cannot otherwise begin on the lowercase particle, so the
    // title/role boost is wasted and the name starts only at the bare surname —
    // too weak to clear the threshold and dropped. nameContinuation requires a
    // real capitalized name part after the run (not a structural/role/title word),
    // so "Dr. de Service" / "owner van Department" do not fire. The particle is
    // not itself credited as a DB hit; the surname it leads to is counted during
    // chain extension.
    if (
      (titleBefore || roleBefore) &&
      !isCapitalized(tok.text) &&
      isParticle(tok.text) &&
      nameContinuation(tokens, i, text)
    ) {
      return { titleBefore, roleBefore, dbHit: false };
    }
    // Particle-hyphen surname as the chain's FIRST token, after a title or role
    // cue: "customer al-Rashid al-Makki", "Dr. el-Sayyid Brakkenzoon", "Engineer
    // abu-Yusuf Vandermeerux". The tokenizer glues these as one lowercase-initial
    // token (head = particle, tail = capitalized), so the next bailout would drop
    // them even though the role/title cue strongly licenses a person. Mirrors the
    // bare-particle branch above with the same triple guard — cue + shape +
    // corroborating second name part — so precision holds: a lone particle-hyphen
    // token after the cue ("Customer al-Rashid confirms …"), a structural
    // follower ("Customer al-Rashid Department escalated …"), and a lowercase
    // tail ("Customer al-forno ordered …" → particleHyphenName false) all fail.
    if (
      (titleBefore || roleBefore) &&
      particleHyphenName(tok) &&
      nameContinuation(tokens, i, text)
    ) {
      return { titleBefore, roleBefore, dbHit };
    }
    if (!isCapitalized(tok.text)) return null;
    // Short ALL-CAPS Latin runs are acronyms / initialisms, not name anchors —
    // a title or role cue ("Dr. ID", "Engineer URL") would otherwise push them
    // through the unknownCap path and the title boost alone (0.3 + 0.35 = 0.65)
    // would clear the threshold. Rejecting them here closes the title/role
    // shortcut symmetrically with the chain-extension guard in nameLike.
    if (isLikelyAcronym(tok.text)) return null;
    // A bulk-only (ext) token at a sentence start, with no title/role to vouch
    // for it, is normally too weak to START a name chain: sentence-initial
    // capitalization is uninformative and the long-tail lists contain many
    // ordinary words ("Ask", "Reach", "Daily"). It may anchor ONLY when a
    // following name part corroborates it ("Case escalation: Bahar Mehrabad",
    // "Support note: Marcus de Wilde" — names that open a clause after a label,
    // ubiquitous in support prose) AND the token is not itself a common
    // clause-opener or structural noun. A lone ext word, or a verb/greeting like
    // "Best Regards" / "Call Maria", still falls through to the next genuinely-
    // cased name token.
    if (
      dbHit &&
      !titleBefore &&
      !roleBefore &&
      tierOf(source, tok) !== 'core' &&
      isSentenceStart(text, tok.start) &&
      (isSentenceOpener(tok.text) || isNonNameWord(tok.text) || !nameContinuation(tokens, i, text))
    ) {
      return null;
    }
    // Toponym-generic prefix leading a capitalized two-token chain ("New York",
    // "San Francisco", "Fort Worth"): both halves collide with DB name tokens,
    // so the chain would otherwise score as a confident PERSON. These generics
    // are place constructors, not person given-names, so without a title/role
    // cue they do not anchor a name. Scoped by nameContinuation to the
    // multi-word place shape — a lone prefix never reaches a span, and a title
    // ("Dr. New") still lets a rare genuine person through. See
    // context/places.ts (PLACE_PREFIXES) for the vocabulary and trade-off.
    if (
      !titleBefore &&
      !roleBefore &&
      isPlacePrefix(tok.text.toLowerCase()) &&
      nameContinuation(tokens, i, text)
    ) {
      return null;
    }
    if (titleBefore || dbHit) return { titleBefore, roleBefore, dbHit };
    // Role-only start: generalize beyond the DB, but never start on a structural
    // noun (e.g. "Customer Service") — that path needs a real multi-token name.
    if (roleBefore && !isNonNameWord(tok.text)) return { titleBefore, roleBefore, dbHit };
    // Backward unknown-cap anchor: a capitalized non-DB token anchors the chain
    // when an `ext`-tier DB-confirmed name part immediately follows. Symmetric
    // mirror of the forward unknown-cap extension — today "Anna Kuznetsova"
    // detects because the chain starts at the known given "Anna" and absorbs
    // the unknown surname; without this rule "Vitya Volkov" silently drops
    // (Vitya unknown, Volkov a single `ext` token below threshold). The rule
    // generalizes to every language whose given-name table is sparse but the
    // surname is in the long-tail (Russian, Polish, less-common Indian forms,
    // …) without touching dictionary data. Precision filters on the candidate
    // (sentence opener, ambiguous vocab, non-name / role / title cue) mirror
    // the sentence-initial ext path; the corroborator gate (ext-tier and not
    // ambiguous, see `knownNameAfter`) is what keeps "Email John Smith" /
    // "Visit Anna" / "Pacific Wei" from promoting.
    if (
      !isSentenceOpener(tok.text) &&
      !isAmbiguousWord(tok.text.toLowerCase()) &&
      !isNonNameWord(tok.text) &&
      !isRoleWord(tok.text) &&
      !isRoleAbbreviation(tok.text) &&
      !isTitle(tok.text) &&
      knownNameAfter(tokens, i, source, text)
    ) {
      return { titleBefore: false, roleBefore: false, dbHit: false };
    }
    return null;
  }
  // Caseless scripts: require database membership (or a preceding title/role).
  if (dbHit || titleBefore || roleBefore) return { titleBefore, roleBefore, dbHit };
  return null;
}

/**
 * "AKA in parens" frame: a confirmed name span is directly followed by a single
 * capitalized name-shaped token enclosed in parentheses — "Customer von Neumann
 * (Johann) called", "Dr. Patel (Aisha) reviewed", "Müller (Klaus) confirmed".
 * Support and CRM prose marks aliases / nicknames / given-name disambiguators
 * this way, and the inner token sits at a `(`-sentence-start with no title or
 * role cue to vouch for it, so the chain detector's sentence-start guard
 * silently drops it even when it is in the dictionary.
 *
 * Precision is held by the structural fence, not by dictionary membership: the
 * preceding token MUST be the tail of a span we just emitted as PERSON, the
 * alias MUST be a single token directly enclosed by `()` with at most
 * horizontal whitespace, and the token shape MUST be name-like — a Latin
 * Cap-initial token with at least one lowercase letter (which excludes
 * acronyms like "CEO", "HR", "NYC"), not adjoining a digit, and not a known
 * non-name word, role/title cue, or ambiguous common word. Together these
 * gates keep `<Name> (CEO)`, `<Name> (Berlin)`, `<Name> (Sweden)`,
 * `<Name> (Active)` (when the word is in NON_NAME_WORDS / AMBIGUOUS_WORDS /
 * COUNTRY_NAMES / role words) from promoting, while letting a real out-of-DB
 * given-name alias detect on the cue alone.
 */
function aliasInParens(tokens: Token[], prevTailIdx: number, text: string): Span | null {
  const alias = tokens[prevTailIdx + 1];
  if (!alias) return null;
  // The previous token's tail and the alias must be separated by `(` only,
  // with at most horizontal whitespace on either side. No other punctuation,
  // no line break.
  if (!ALIAS_OPEN_GAP.test(text.slice(tokens[prevTailIdx].end, alias.start))) return null;
  if (alias.script !== 'Latin') return null;
  if (!isCapitalized(alias.text)) return null;
  // At least one lowercase letter — filters all-caps acronyms ("CEO", "HR",
  // "NYC", "FBI") which are the dominant non-alias parens content after a
  // name in business / support prose.
  if (!/[a-z]/.test(alias.text)) return null;
  if (adjoinsDigit(alias, text)) return null;
  // Known-non-person guards: title/role cues, structural nouns, and
  // ambiguous common words (cities, months, vocabulary collisions like
  // "Berlin", "April", "Frank") that the dictionary tier system would
  // otherwise let through on a single-token path.
  if (isTitle(alias.text)) return null;
  if (isRoleWord(alias.text) || isRoleAbbreviation(alias.text)) return null;
  if (isNonNameWord(alias.text)) return null;
  if (isAmbiguousWord(alias.text.toLowerCase())) return null;
  // A country name in the appositive slot is a nationality / location note, not
  // a nickname — "Ingrid Bergman (Sweden)", "Klaus Müller (Germany)". Mirrors
  // the AMBIGUOUS_WORDS city/month guard above (see context/places.ts); country
  // short-names are not in AMBIGUOUS_WORDS, so without this the whole
  // `<Name> (<Country>)` class promoted the country as a PERSON alias.
  if (isCountryName(alias.text.toLowerCase())) return null;
  // A city name in the appositive slot is the sub-national analogue of the
  // country guard above — "Klaus von Höfling (Darmstadt)", "Priya Mehta
  // (Heidelberg)", "Sarah Connor (Munich)" annotate *where* the person is, not a
  // nickname. Only a few cities ("Berlin") happen to sit in AMBIGUOUS_WORDS; the
  // rest are not ordinary vocabulary, so without this guard the whole
  // `<Name> (<City>)` class promoted the city as a PERSON alias. See
  // context/places.ts (CITY_NAMES) — dual-use city/given-name tokens ("Paris",
  // "Milan", "Austin") are deliberately excluded there, so a genuine nickname in
  // the slot is still recovered.
  if (isCityName(alias.text.toLowerCase())) return null;
  // The closing paren must follow the alias directly — a second token inside
  // the parens ("(Smith Watson)", "(Berlin office)") is handled (or rejected)
  // by the normal chain path, not this cue.
  if (!ALIAS_CLOSE.test(text.slice(alias.end))) return null;
  return {
    start: alias.start,
    end: alias.end,
    type: 'PERSON',
    text: text.slice(alias.start, alias.end),
    // Structural cue is independently strong: a confirmed name span precedes,
    // the fence is tight, and the alias shape filters block the common
    // non-alias parens content. Set above the default 0.5 threshold but below
    // the title-backed 1.0 chain so a future precision tweak can re-rank.
    confidence: 0.85,
    source: 'names',
  };
}

export function detectNames(text: string, source: NameSource, minConfidence: number): Span[] {
  const tokens = tokenize(text);
  const spans: Span[] = [];
  let i = 0;
  // Index of the last emitted PERSON span's tail token. Threaded into nameStart
  // so a token that was just consumed as a name-tail cannot double as a title /
  // role / handoff / source cue for the immediately-following candidate — see
  // the "prevWasEmittedNameTail" comment in nameStart for the class of FPs this
  // closes. `-1` when nothing has been emitted yet.
  let prevEmittedTailIdx = -1;

  while (i < tokens.length) {
    const start = nameStart(tokens, i, source, text, prevEmittedTailIdx);
    if (!start) {
      i++;
      continue;
    }

    let dbHits = start.dbHit ? 1 : 0;
    let parts = 1;
    let j = i;
    const allowUnknownCap = start.titleBefore || start.roleBefore || start.dbHit;
    const tiers: Array<Tier | null> = start.dbHit ? [tierOf(source, tokens[i])] : [];

    while (j + 1 < tokens.length) {
      const gap = text.slice(tokens[j].end, tokens[j + 1].start);
      // Bridge a single-letter middle initial's trailing dot ("John D. Smith",
      // "Rajesh R. Iyer", "Dr. Aleksy P. Vonderhaar"): the chain otherwise
      // truncates at the initial because SINGLE_GAP rejects the period, leaving
      // the real surname to start a separate (frequently FP) chain on its own.
      // Restricted to one-letter tokens followed in the source by exactly one
      // '.' so multi-letter sentence-final words ("…arrived. Bob…") never bridge.
      const initialBridge =
        tokens[j].text.length === 1 &&
        isCapitalized(tokens[j].text) &&
        text.charCodeAt(tokens[j].end) === 46 /* '.' */ &&
        INITIAL_DOT_GAP.test(gap);
      if (!SINGLE_GAP.test(gap) && !initialBridge) break;
      const next = tokens[j + 1];

      if (isParticle(next.text)) {
        // A place-article particle ("Las", "Los") directly after a name opens a
        // toponym ("Loving Las Vegas", "Ana Los Angeles"), not a particle
        // surname — unlike "de"/"van"/"von", these Spanish articles lead place
        // names far more often than they continue a person. Stop the chain
        // rather than absorb the place. ("de la"/"de los" surnames are
        // unaffected: there the run begins with "de", not the article.) See
        // context/places.ts (PLACE_PREFIXES).
        if (isPlacePrefix(next.text.toLowerCase())) break;
        // Skip a *run* of one or more consecutive particles, then require a real
        // name token after the run. Multi-particle surnames are common — Spanish
        // "de la Cruz", Dutch "van der Berg" / "van den Heuvel", German "von der
        // Leyen" — and chaining only a single particle stopped at the second one
        // and truncated the name. Each step stays whitespace-joined on one line.
        let k = j + 1;
        while (
          k + 1 < tokens.length &&
          isParticle(tokens[k + 1].text) &&
          SINGLE_GAP.test(text.slice(tokens[k].end, tokens[k + 1].start))
        ) {
          k++;
        }
        const after = tokens[k + 1];
        const gap2 = after ? text.slice(tokens[k].end, after.start) : '';
        if (after && SINGLE_GAP.test(gap2) && nameLike(after, source, true)) {
          const hit = anyHit(source, after);
          // Mirror the direct-extension guard: a structural noun after a particle
          // run ("van der Department", "de la Invoice") must not become a name
          // part — including the ext-tier structural surnames ("van der Manager",
          // "de la Director") that are DB hits, so the guard cannot be gated on
          // `!hit` (see the direct-extension guard below for the full rationale).
          if (isNonNameWord(after.text)) break;
          if (adjoinsDigit(after, text)) break;
          if (isNumberLabel(after, text)) break;
          if (hit) {
            dbHits++;
            tiers.push(tierOf(source, after));
          }
          parts++;
          j = k + 1;
          continue;
        }
        break;
      }

      if (nameLike(next, source, allowUnknownCap || dbHits > 0)) {
        const hit = anyHit(source, next);
        // Don't extend a capitalized token that is a structural noun — keeps
        // "Customer Service Team" from chaining into a fake name. The guard is
        // deliberately NOT gated on `!hit`: several structural nouns
        // ("Manager", "Director", "Lead", "Head", "Chief") are also real
        // ext-tier census surnames, so a DB hit does not vouch for them here.
        // Without this, "Sarah Manager", "Anna Director", "Maria Lead" chain
        // the role noun in as a surname and emit a two-token PERSON span; with
        // it the chain stops and the real given name is emitted on its own.
        // The trade-off (dropping the rare genuine surname "Head" / "Lead")
        // is the same one NON_NAME_WORDS already makes on the parens and
        // continuation paths — see roleWords.ts.
        if (isNonNameWord(next.text)) break;
        if (adjoinsDigit(next, text)) break;
        // Don't absorb a toponym-generic prefix that leads into another
        // capitalized token ("Loving Las Vegas", "Ana San Diego"): "Las Vegas" /
        // "San Diego" is a place name, not a continuation of the person, even
        // though the prefix is a DB hit. Scoped to the two-token toponym shape so
        // a bare trailing "San"/"New" after a real given name still extends. See
        // context/places.ts.
        if (isPlacePrefix(next.text.toLowerCase())) {
          const after = tokens[j + 2];
          if (
            after &&
            SINGLE_GAP.test(text.slice(next.end, after.start)) &&
            isBicameralNameScript(after.script) &&
            isCapitalized(after.text)
          ) {
            break;
          }
        }
        // Don't absorb a trailing "number" abbreviation ("Priya No. 4471") — the
        // label collides with an ext surname but is not a name part.
        if (isNumberLabel(next, text)) break;
        if (hit) {
          dbHits++;
          tiers.push(tierOf(source, next));
        }
        parts++;
        j++;
        continue;
      }
      break;
    }

    // A single-token candidate whose only token is itself a known title or
    // role abbreviation is the cue in isolation ("Customer Dr.", "Sr. Eng.
    // Maria López-García", "Sehr geehrter Herr"), not a person — the real
    // name sits across the cue's trailing abbreviation dot that breaks the
    // chain's whitespace-only join. Without this guard, a preceding title
    // pushes the cue through the unknown-capitalization path
    // (allowUnknownCap) and the title boost alone (0.3 + 0.35 = 0.65) clears
    // the threshold, leaving "Eng" / "Dr" stranded while the real surname
    // detects separately. Multi-part chains like "Don Draper" or "Eng Petrov"
    // (no dot, no break) are unaffected: the cue contributes only as the
    // first part of a longer chain proven by its real surname.
    if (parts === 1 && (isTitle(tokens[i].text) || isRoleAbbreviation(tokens[i].text))) {
      i = j + 1;
      continue;
    }

    const coreHit = tiers.includes('core');
    const extOnly = dbHits > 0 && !coreHit;

    const spanStart = tokens[i].start;
    const spanEnd = tokens[j].end;
    const confidence = scoreName({
      parts,
      titleBefore: start.titleBefore,
      roleBefore: start.roleBefore,
      dbHits,
      singleAmbiguous: parts === 1 && isAmbiguousWord(tokens[i].text.toLowerCase()),
      atSentenceStart: isSentenceStart(text, spanStart),
      coreHit,
      extOnly,
      script: tokens[i].script,
    });

    let nextStart = j + 1;
    if (confidence >= minConfidence) {
      spans.push({
        start: spanStart,
        end: spanEnd,
        type: 'PERSON',
        text: text.slice(spanStart, spanEnd),
        confidence,
        source: 'names',
      });
      prevEmittedTailIdx = j;
      const alias = aliasInParens(tokens, j, text);
      if (alias) {
        spans.push(alias);
        prevEmittedTailIdx = j + 1;
        nextStart = j + 2;
      }
    }

    i = nextStart;
  }

  return spans;
}
