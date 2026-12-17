import { normalize } from './normalize';
import { resolveOverlaps } from './resolve';
import { applySanitization } from './sanitize';
import { PackNameSource } from './db/packSource';
import { detectEmails } from './detectors/structured/email';
import { detectPhones } from './detectors/structured/phone';
import { detectIbans } from './detectors/structured/iban';
import { detectCreditCards } from './detectors/structured/creditCard';
import { detectIps } from './detectors/structured/ip';
import { detectMacs } from './detectors/structured/mac';
import { detectNationalIds } from './detectors/structured/nationalId';
import { detectPassports } from './detectors/structured/passport';
import { detectDatesOfBirth } from './detectors/structured/dateOfBirth';
import { detectNames } from './detectors/names';
import { detectNamesInUrls } from './detectors/structured/urlNames';
import { detectNamesByBirthAppositive } from './identity/birthAppositive';
import { deriveNamesFromEmail, deriveNamesFromAdjacentEmails } from './identity/emailNames';
import { detectNameVariants } from './identity/nameVariants';
import { withDerivedNames } from './identity/augmentedSource';
import { resolveIdentities } from './identity/resolve';
import { linkNameParts } from './identity/coref';
import { ALL_PII_TYPES } from './types';
import type { DetectOptions, PiiType, SanitizeOptions, SanitizeResult, Span } from './types';

const STRUCTURED: Record<string, (text: string) => Span[]> = {
  EMAIL: detectEmails,
  PHONE: detectPhones,
  IBAN: detectIbans,
  CREDIT_CARD: detectCreditCards,
  IP: detectIps,
  MAC: detectMacs,
  NATIONAL_ID: detectNationalIds,
  PASSPORT: detectPassports,
  DATE_OF_BIRTH: detectDatesOfBirth,
};

// No names without packs: callers (worker/tests) inject a populated source.
const EMPTY_NAME_SOURCE = new PackNameSource();

/** Detects PII spans in `text`. Offsets are relative to the NFC-normalized text. */
export function detect(text: string, options: DetectOptions = {}): Span[] {
  const normalized = normalize(text);
  const types = new Set<PiiType>(options.types ?? ALL_PII_TYPES);
  const minConfidence = options.minConfidence ?? 0.5;
  const nameSource = options.nameSource ?? EMPTY_NAME_SOURCE;

  const spans: Span[] = [];
  for (const type of Object.keys(STRUCTURED) as PiiType[]) {
    if (types.has(type)) spans.push(...STRUCTURED[type](normalized));
  }
  if (types.has('PERSON')) {
    spans.push(...detectNames(normalized, nameSource, minConfidence));

    // Second pass: derive candidate names from emails in THIS text and re-run
    // name detection with them added, so standalone mentions of the same person
    // elsewhere are caught (e.g. "gmueller@..." → "Müller" later in the text).
    // resolveOverlaps keeps the email span over any overlapping in-email name,
    // so an email is never split into name spans.
    const emailSpans = spans.filter((s) => s.type === 'EMAIL');
    const sourceEmails = emailSpans.length > 0 ? emailSpans : detectEmails(normalized);
    const derived = [
      ...sourceEmails.flatMap((s) =>
        deriveNamesFromEmail(s.text.slice(0, s.text.indexOf('@')), nameSource)
      ),
      // Email-adjacency anchor: "<TitleCase Run> (<email>)" with CRM
      // name-plus-initial local-part is itself proof the run is a person, even
      // when none of its tokens hit the dictionary (Greek, Japanese transliterated,
      // any long-tail OOV name). The derived tokens fold into the same second-pass.
      ...deriveNamesFromAdjacentEmails(normalized, sourceEmails),
    ];
    if (derived.length > 0) {
      spans.push(...detectNames(normalized, withDerivedNames(nameSource, derived), minConfidence));
    }

    // Slug/handle spellings of a person already named in this text (e.g. the path
    // "joost.vandenberg" once "Joost van den Berg" is known), anchored to the
    // confirmed full name for precision.
    const personSpans = spans.filter((s) => s.type === 'PERSON');
    spans.push(...detectNameVariants(normalized, personSpans));

    // Names embedded in URL paths ("https://host/meet/joost.vandenberg"), found by
    // a conservative DB-gated scan that requires two corroborating name parts.
    spans.push(...detectNamesInUrls(normalized, nameSource));

    // Birth-date appositive anchor: a Title-Case run immediately before a
    // parenthetical date of birth ("Per Eriksen (DOB: 1991-09-03)") is a person
    // regardless of dictionary membership. Anchored on the DATE_OF_BIRTH spans
    // (reuse the ones already detected, or re-run the DOB detector when that type
    // was not requested), so the explicit birth cue carries the precision.
    const dobSpans = spans.filter((s) => s.type === 'DATE_OF_BIRTH');
    const sourceDob = dobSpans.length > 0 ? dobSpans : detectDatesOfBirth(normalized);
    spans.push(...detectNamesByBirthAppositive(normalized, sourceDob));
  }

  // Externally-produced spans (e.g. the optional LLM second layer). Filtered by
  // type and confidence like everything else; resolveOverlaps dedupes against
  // and prefers higher-confidence/longer heuristic spans where they overlap.
  if (options.extraSpans?.length) {
    spans.push(...options.extraSpans.filter((s) => types.has(s.type)));
  }

  const filtered = spans.filter((s) => s.confidence >= minConfidence);
  return resolveOverlaps(filtered);
}

/** Detects and replaces PII, returning the sanitized text plus a mapping. */
export function sanitize(text: string, options: SanitizeOptions = {}): SanitizeResult {
  const normalized = normalize(text);
  const spans = detect(normalized, options);
  const mode = options.mode ?? 'redact';
  // Fold partial name mentions onto the full name they corefer with, so one
  // person gets one placeholder. Only meaningful when placeholders are distinct.
  const personLinks = mode === 'pseudonymize' ? linkNameParts(spans) : new Map();
  const { text: sanitized, mapping } = applySanitization(normalized, spans, mode, personLinks);
  if (mode === 'pseudonymize') {
    const grouped = resolveIdentities(spans, mapping, normalized);
    return { text: sanitized, spans, mapping: grouped.mapping, identities: grouped.identities };
  }
  return { text: sanitized, spans, mapping };
}

export { normalize } from './normalize';
export { resolveOverlaps } from './resolve';
export { applySanitization } from './sanitize';
export { resolveIdentities } from './identity/resolve';
export { linkNameParts } from './identity/coref';
export { tokenize, detectScript } from './tokenize';
export { BloomFilter } from './db/bloom';
export { PackNameSource } from './db/packSource';
export type { PackMeta, Tier } from './db/packSource';
export { PackLoader } from './db/loader';
export type { PackManifest, PackManifestEntry } from './db/loader';
export { ALL_PII_TYPES } from './types';
export type {
  DetectOptions,
  Identity,
  MappingEntry,
  NameSource,
  PiiType,
  SanitizeMode,
  SanitizeOptions,
  SanitizeResult,
  Span,
  Token,
  Script,
} from './types';
