// A reference marker — '#' or its European equivalent '№' — immediately preceding a
// digit run marks it as a case / ticket / order / bug / invoice identifier, never a
// piece of personal PII. Support desks and issue trackers write "Case #567-89-1234",
// "Ticket № 345-67-8901", "Order #12 345 678". A structured-ID detector (SSN, phone)
// whose pattern would otherwise fire on the digits must defer to this marker: it is a
// pure structural signal, independent of the label's language or the identifier scheme.

/**
 * True when `start` is immediately preceded by a '#' or '№' reference marker, allowing
 * only horizontal whitespace ("Case # 567-89-1234") between the marker and the run.
 */
export function precededByRefMarker(text: string, start: number): boolean {
  let i = start - 1;
  while (i >= 0 && (text[i] === ' ' || text[i] === '\t')) i--;
  return i >= 0 && (text[i] === '#' || text[i] === '№');
}

// The textual twin of the '#'/'№' marker above: a reference-label *noun* right
// before a digit run plays the exact same role, naming it a transaction /
// order / invoice / confirmation identifier rather than personal PII. Prose
// that omits the symbol still carries the cue in words — "transaction
// 456-23-1890", "invoice 123-45-6789", "confirmation 234 56 7890" — and a
// detector keyed on a bare 3-2-4 (or similar) shape would otherwise redact the
// reference number as an SSN. This is a pure structural/lexical signal: the
// nouns below denote machine-issued reference codes, a set disjoint from the
// identity cues that mark a *real* SSN ("SSN", "social security", an "ssn-"
// stem), so it suppresses the reference class without ever masking a cued SSN.
const REFERENCE_LABEL_RE =
  /(?:^|[^A-Za-z])(?:transaction|txn|trans|invoice|inv|order|reference|ref|confirmation|confirm|conf|receipt|auth|authorization|authorisation)[ \t]*(?:no\.?|number|code|id|#|:)?[ \t]*$/i;

// How far back to look for a label. Long enough for the longest noun plus a
// trailing "number"/"no." filler and whitespace, short enough to stay local.
const REFERENCE_LABEL_LOOKBACK = 32;

/**
 * True when `start` is immediately preceded by a reference-label noun
 * (`transaction`, `invoice`, `order`, `confirmation`, …), optionally followed
 * by a `no.`/`number`/`code`/`id`/`#`/`:` filler and horizontal whitespace.
 * Marks the following digit run as a machine-issued reference code, not PII.
 */
export function precededByReferenceLabel(text: string, start: number): boolean {
  const from = Math.max(0, start - REFERENCE_LABEL_LOOKBACK);
  return REFERENCE_LABEL_RE.test(text.slice(from, start));
}
