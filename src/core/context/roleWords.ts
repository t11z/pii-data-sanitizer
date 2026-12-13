/**
 * Appositive role nouns that strongly introduce a following person name in
 * business / support prose ("Account holder Meera Chatterjee", "Engineer Amir
 * al-Rashid", "Merchant Pradeep Kumar-Singh", "Kundin Anna Schmidt"). They let the
 * name detector start a span on *context* even when the name is not in the
 * database — the heuristic that generalizes beyond the dictionary.
 *
 * Entries are grouped by language (like `titles.ts` / `particles.ts`), so adding a
 * language is a data change. Stored lowercased and matched case-insensitively —
 * German nouns are capitalized in prose, but the lookup lowercases first.
 *
 * To keep precision, a role cue only yields a PERSON when it is followed by a
 * multi-token candidate (see scoring: roleBefore credited with parts >= 2) and no
 * part is a NON_NAME_WORD, so "Customer Service", "Account Approval Form",
 * "Kundenservice Team" etc. do not fire.
 */
export const ROLE_WORDS = new Set<string>([
  // --- English ---
  // account / commerce
  'customer',
  'client',
  'cardholder',
  'holder',
  'accountholder',
  'merchant',
  'buyer',
  'seller',
  'vendor',
  'supplier',
  'payee',
  'payer',
  // support / engineering roles
  'engineer',
  'technician',
  'developer',
  'administrator',
  // "admin"/"sysadmin" are the ubiquitous IT/support shorthand for the role noun
  // "administrator" (already a cue). They introduce a following person name the
  // same way ("network admin Per Larsson", "sysadmin: Jane Doe") yet were absent,
  // so the full word detected but its far more common abbreviation did not. They
  // ride the same precision contract as every other role cue — only credited at
  // parts >= 2 (see scoring) and blocked by NON_NAME_WORDS — so "admin Console
  // Dashboard" / lowercase "admin panel" never promote.
  'admin',
  'sysadmin',
  'agent',
  'representative',
  'operator',
  'analyst',
  'specialist',
  'consultant',
  'contractor',
  'supervisor',
  'dispatcher',
  // people in a process / case
  'applicant',
  'patient',
  'recipient',
  'sender',
  'caller',
  'requester',
  'requestor',
  'assignee',
  'reporter',
  'claimant',
  'beneficiary',
  'nominee',
  'signatory',
  'witness',
  'tenant',
  'landlord',
  'passenger',
  'attendee',
  'guest',
  'member',
  'owner',
  'partner',
  'colleague',
  'candidate',
  'employee',
  'contact',
  'guardian',
  // --- German --- (capitalized in prose; lookup lowercases. Feminine -in forms
  // are listed separately because they are distinct surface tokens.)
  'kunde',
  'kundin',
  'mandant',
  'mandantin',
  'antragsteller',
  'antragstellerin',
  'sachbearbeiter',
  'sachbearbeiterin',
  'mitarbeiter',
  'mitarbeiterin',
  'ansprechpartner',
  'betreuer',
  'techniker',
  'ingenieur',
  'entwickler',
  'berater',
  'lieferant',
  'händler',
  'verkäufer',
  'käufer',
  'empfänger',
  'absender',
  'anrufer',
  'zeuge',
  'zeugin',
  'mieter',
  'vermieter',
  'eigentümer',
  'inhaber',
  'kontoinhaber',
  'karteninhaber',
  'begünstigter',
  'bewerber',
  'kollege',
  'kollegin',
]);

/**
 * Structural / business nouns that must NOT be accepted as a name part on the
 * unknown-capitalization (title/role) path, so capitalized phrases like "Customer
 * Service Team", "Account Approval Form" or "Kundenservice Abteilung" are not
 * mistaken for people. Grouped by language; stored lowercased.
 */
export const NON_NAME_WORDS = new Set<string>([
  // --- English ---
  'service',
  'services',
  'team',
  'department',
  'dept',
  'support',
  'care',
  'center',
  'centre',
  'desk',
  'group',
  'division',
  'unit',
  'account',
  'approval',
  'confirmation',
  'form',
  'review',
  'request',
  'ticket',
  'case',
  'report',
  'invoice',
  'payment',
  'refund',
  'order',
  'agreement',
  'contract',
  'policy',
  'portal',
  'system',
  'platform',
  'dashboard',
  'notification',
  'escalation',
  'priority',
  'status',
  'update',
  'summary',
  'reference',
  // "ref" is the ubiquitous abbreviation of "reference" in support/ticket prose
  // ("case ref", "Passport Ref:"); like its full form it is a label, not a name.
  'ref',
  'manual',
  'guide',
  'document',
  // Identity/travel document nouns. These land in the long-tail ext dictionary as
  // surface name tokens, so a capitalized document label followed by another such
  // token ("Passport Ref") chains into a bogus PERSON span. Guarding them blocks
  // that class while the structured PASSPORT/NATIONAL_ID detectors still claim the
  // actual number that follows.
  'passport',
  'attachment',
  'schedule',
  'meeting',
  'project',
  'product',
  'feature',
  'version',
  'release',
  'server',
  'database',
  'network',
  'application',
  'module',
  'console',
  'license',
  'subscription',
  'balance',
  'transaction',
  'statement',
  'receipt',
  // Payment-instrument modifiers. "credit"/"debit"/"prepaid" are ext-tier surface
  // tokens in the long-tail census data, so "Credit Card", "Debit Card", "Prepaid
  // Card" chain into a two-token PERSON span (dbHits=2, parts>=2 → 0.95) even
  // though the phrase names a payment method, not a person. Exactly the
  // "manager"/"corp" ext-surname bug class above: guarding the modifier breaks the
  // chain, and the trailing "Card" is left a lone ext token (0.4) that drops below
  // threshold — while the real surname "Card" ("Orson Scott Card") stays
  // detectable because "card" itself is NOT guarded. Deliberately EXCLUDED, same
  // as the "Church"/"Street" exclusions: "card", "cash", "gift", "check", "wire",
  // "master", "loan" — all genuine surnames on file ("Johnny Cash") that the
  // engine must still catch. These three modifiers are essentially never personal
  // surnames, so guarding them never drops a real person.
  'credit',
  'debit',
  'prepaid',
  // Organization / venue designators. A known given name directly followed by one
  // of these ("Grace Hospital", "Kingston University", "Victoria College") is an
  // institution named after a person, not a person — but the DB hit on the given
  // name lets the chain absorb the (unknown-cap) designator as a surname and emit a
  // PERSON span. Treating the designator as a structural noun breaks the chain so
  // only the real given name remains (and, being lone/ambiguous, drops below
  // threshold). Only designators that are essentially never personal surnames are
  // listed: "Church", "Temple", "Chapel", "Abbey", "Hall" are deliberately EXCLUDED
  // because they are common real surnames ("Alonzo Church", "Shirley Temple") the
  // engine must still detect. Plurals are listed as distinct surface tokens.
  'hospital',
  'hospitals',
  'clinic',
  'clinics',
  'university',
  'universities',
  'college',
  'colleges',
  'institute',
  'institutes',
  'academy',
  'academies',
  'foundation',
  'foundations',
  'hotel',
  'hotels',
  'museum',
  'museums',
  'library',
  'libraries',
  'laboratory',
  'laboratories',
  'cathedral',
  'cathedrals',
  // Street / thoroughfare designators. A known given- or family-name token
  // ("Baker", "Oxford", "Park", "Abbey") directly followed by one of these
  // ("Baker Street", "Park Avenue", "Abbey Road") is a street address, not a
  // person — but the DB hit on the leading word lets the chain absorb the
  // designator as an (unknown- or ambiguous-cap) surname and emit a PERSON span.
  // Exactly the "Grace Hospital" / "Kingston University" class above: treating
  // the designator as a structural noun breaks the chain, leaving only the
  // leading word (lone, below threshold). Only designators that are essentially
  // never personal surnames are listed. Deliberately EXCLUDED: "Lane", "Court",
  // "Close", "Square", "Place", "Way", "Walk" — all established real surnames
  // ("Diane Lane", "Margaret Court", "Glenn Close") the engine must still detect,
  // same reasoning as the "Church"/"Temple"/"Hall" exclusions above. Also
  // EXCLUDED, for the same reason: "Street", "Streets", "Roads", "Crescent" — all
  // four are surnames on file in the committed dictionary ("Picabo Street",
  // "Della Street"). Guarding them does not just trim an address: it breaks the
  // chain on a real person, so "Julie Street" vanished entirely and "Anna Street"
  // shrank to the given name, leaking the surname. A missed name is a leak, a
  // "Baker Street" span is only over-redaction, so these stay detectable until a
  // structural gate (house number / preposition) can tell the two apart.
  'avenue',
  'avenues',
  'road',
  'boulevard',
  'boulevards',
  'drive',
  'terrace',
  'terraces',
  'highway',
  'parkway',
  // IT access-control / configuration nouns. The "admin"/"sysadmin" role cues
  // sit directly beside these in support prose ("admin Access Rights", "sysadmin
  // Login Credentials", "admin Settings Options"), so they are the structural
  // follow-ons most likely to be mistaken for a surname on the role-cue path.
  // None is a name in the committed DB, so guarding them never drops a real
  // person. (Not "page"/"panel" etc. — those collide with real surnames.)
  'access',
  'rights',
  'settings',
  'options',
  'credentials',
  'login',
  'permissions',
  // Common role nouns. Several of these ("Manager", "Director", "Lead", "Head",
  // "Chief") land in the long-tail ext dictionary as both given- and family-name
  // surface tokens (real census surnames), which lets them chain into adjacent
  // capitalized words ("Sarah Manager", "Anna Director") and slip through the
  // AKA-in-parens cue ("Sarah Lopez (Manager)") as person spans. Treating them
  // as structural nouns blocks the FP across both paths — they remain valid
  // role-cue *introducers* (e.g. "Manager Sarah Brown") wherever ROLE_WORDS
  // also lists them, but they cannot be a name part themselves.
  'manager',
  'director',
  'lead',
  'head',
  'chief',
  // Ticket / case status vocabulary that follows a name in parens or extends a
  // chain in business prose ("Sarah Lopez (Active)", "Maria Closed the case").
  // Same precision argument: capitalized in context, lexically a status rather
  // than a person, and previously unguarded.
  'active',
  'inactive',
  'closed',
  'open',
  'pending',
  'resolved',
  // Company / legal-entity designators. These trail an organization name in
  // prose ("Acme Corp", "Falkenberg Holding") and several ("Corp", "Holding")
  // also land in the long-tail ext surname list, so the chain-extension used to
  // absorb them into a two-token PERSON span ("Acme Corp", even "Just Corp").
  // Exactly the "manager/director/lead/head/chief" bug class above: capitalized
  // in context, lexically a legal suffix rather than a person, so treating them
  // as structural nouns breaks the chain and the preceding stem (a company name,
  // not a person) is left as a lone unknown token that cannot promote. Only the
  // unambiguous suffixes are listed — short forms that collide with genuine
  // surnames ("Co", "Sá"→"Sa", Swedish "AB", "KG") are deliberately omitted so
  // real names are not suppressed.
  'corp',
  'corporation',
  'inc',
  'incorporated',
  'ltd',
  'limited',
  'llc',
  'llp',
  'plc',
  'gmbh',
  'holding',
  'holdings',
  // Organization-type descriptor nouns. These trail a company stem — itself often
  // a real surname — in prose ("von Neumann Systems", "Takeda Pharmaceuticals",
  // "Falk Industries"), and the chain-extension absorbs the descriptor into the
  // surname slot via the unknown-capitalization path (the stem's DB hit sets
  // allowUnknownCap), emitting a bogus two-token PERSON span. Same class as the
  // legal-entity suffixes above, but these are the *what-they-do* descriptors
  // rather than the legal form. Guarding them breaks the chain so only the stem
  // remains, which — being a lone ext-tier token — then drops below threshold.
  // None of these is a personal surname in the committed dictionary (unlike
  // "Labs", a real ext surname, which is deliberately omitted), so the guard
  // never suppresses a real person. Plurals are the dominant org-suffix surface
  // form and are listed as the distinct tokens they are.
  'systems',
  'industries',
  'technologies',
  'solutions',
  'enterprises',
  'ventures',
  'logistics',
  'pharmaceuticals',
  'consulting',
  'communications',
  'networks',
  // --- German --- (German compounds most multi-word structures into a single
  // token, so these mainly guard the handoff/role path against the common
  // standalone ticket nouns that can follow a cue.)
  'abteilung',
  'fachabteilung',
  'kundenservice',
  'kundendienst',
  'dienst',
  'vertrieb',
  'buchhaltung',
  'zentrale',
  'hotline',
  'geschäftsstelle',
  'niederlassung',
  'filiale',
  'reklamation',
  'beschwerde',
  'postfach',
  'leitung',
  'bereich',
  'gruppe',
  'stelle',
  'anfrage',
  'vorgang',
  'rechnung',
  'auftrag',
  'bestellung',
  'mahnung',
  'antrag',
  'konto',
  'nummer',
]);

/**
 * Abbreviated professional-role prefixes written with a trailing period in prose
 * ("Eng. Dimitri Petrov"). They behave like role cues but the period is intrinsic
 * to the abbreviation, so the name detector tolerates that period in the gap (see
 * the abbreviation branch in nameStart). Kept SEPARATE from ROLE_WORDS on purpose:
 * a full role word followed by a period is a sentence boundary ("...notified the
 * engineer. Bob arrived."), which must NOT start a name — only genuine
 * abbreviations get the dot tolerance. Stored lowercased, without the dot.
 */
export const ROLE_ABBREVIATIONS = new Set<string>(['eng']);

/**
 * Past-tense / participle ticket-routing verbs that take a person as their object
 * via a connector preposition: EN "Escalated to Göran Andström", "forwarded to
 * Rajesh Iyer"; DE "Eskaliert an Anna Schmidt", "Weitergeleitet an Rajesh Iyer".
 * Recognized as a *two-token* role cue (verb + connector) in nameStart, so the
 * candidate name two tokens after the verb gets the same roleBefore boost as the
 * role nouns above.
 *
 * Each frame pairs a CLOSED verb set with the connector preposition(s) of THAT
 * language, and the pairing is load-bearing, not cosmetic: English "an" is the
 * indefinite article ("delegated an Urgent Ticket"), while German "an" is the
 * recipient marker ("eskaliert an …"). Unioning verbs and connectors across
 * languages would let "delegated an Urgent Ticket" mis-fire — so isHandoffFrame
 * requires verb and connector from the *same* entry. The closed verb set is
 * likewise deliberate: a general "verb + preposition" rule would catch
 * imperative/structural frames like EN "Reset to Default Settings" or DE "zurück
 * an Absender". Stored lowercased.
 *
 * Frame shape is participle-first (verb, connector, name) — the telegraphic style
 * of ticket logs ("Eskaliert an …"). German verb-final clauses ("… wurde an X
 * weitergeleitet", participle after the name) are NOT covered, mirroring the
 * English limitation that only "verb to Name", not "Name was the recipient", fires.
 */
interface HandoffFrame {
  /** Past-tense / participle routing verbs, lowercased. */
  verbs: Set<string>;
  /** Connector preposition(s) for this language, lowercased. */
  connectors: Set<string>;
}

/**
 * Source-noun frames: "<noun> <connector> <Name>" — origin-of-message cues that
 * also sit two tokens before the name, parallel to HANDOFF_FRAMES. Ubiquitous in
 * support, email, and news prose ("Complaint from Sven Larsson", "Email from
 * Anna Schmidt", "Bericht von Hans Müller"). Without this lookback an unknown
 * given name like "Sven" (no DB hit, no title, no role noun before it) can't
 * start a chain even when a strong source noun introduces it — the name is
 * missed even though the cue is unambiguous.
 *
 * Same closed, language-paired shape as HANDOFF_FRAMES: an English noun pairs
 * only with "from", a German noun pairs only with "von", so a cross-language
 * mix ("update von …" / "Anfrage from …") never fires. The closed noun set is
 * deliberate: a generic "any noun + from" rule would catch geographic /
 * temporal frames like "Letter from London arrived" or "Update from yesterday's
 * meeting" where the capitalized follower is a place or label, not a person.
 *
 * Precision relies on the existing layers: single-token candidates after the
 * cue still fall under the parts === 1 + extOnly penalty in scoreName, so a
 * lone city / weekday / brand after "from" never promotes; structural follow-on
 * tokens (NON_NAME_WORDS) still break the chain. The cue only earns its scoring
 * bonus when parts >= 2 (see scoreName), matching the handoff frame's contract.
 * Stored lowercased.
 */
export interface SourceFrame {
  /** Source-of-message nouns, lowercased. */
  nouns: Set<string>;
  /** Connector preposition(s) for this language, lowercased. */
  connectors: Set<string>;
}

export const SOURCE_FRAMES: SourceFrame[] = [
  {
    // English: "<noun> from <Person>". Closed set of message / contact-origin
    // nouns. "by" is intentionally excluded — passive-agent "by" already has
    // wide coverage via the existing title / DB-anchored paths and a "by"-cue
    // would over-trigger on causal frames ("report by region", "filed by
    // department").
    nouns: new Set([
      'complaint',
      'inquiry',
      'enquiry',
      'request',
      'message',
      'email',
      'mail',
      'letter',
      'note',
      'notes',
      'call',
      'report',
      'submission',
      'feedback',
      'response',
      'reply',
      'query',
      'update',
      'notice',
      'notification',
    ]),
    connectors: new Set(['from']),
  },
  {
    // German: "<Substantiv> von <Person>". Closed set of message-origin nouns
    // pairing only with the German "von" (the English noun + German "von" or
    // vice versa never fires — same rule as HANDOFF_FRAMES). "Mail" is left
    // out on purpose: it is an ext-tier dictionary hit and the pre-existing
    // particle path on a sentence-initial ext token + "von" already extends
    // the chain into the surname ("Mail von …" gets detected without help
    // from this frame), so adding it here would only re-anchor a path already
    // covered upstream.
    nouns: new Set([
      'beschwerde',
      'anfrage',
      'nachricht',
      'email',
      'brief',
      'notiz',
      'anruf',
      'bericht',
      'rückmeldung',
      'antwort',
      'mitteilung',
      'meldung',
      'feedback',
    ]),
    connectors: new Set(['von']),
  },
];

export const HANDOFF_FRAMES: HandoffFrame[] = [
  {
    // English
    verbs: new Set([
      'escalated',
      'forwarded',
      'routed',
      'transferred',
      'reassigned',
      'redirected',
      'assigned',
      'referred',
      'handed',
      'delegated',
    ]),
    connectors: new Set(['to']),
  },
  {
    // German — recipient marker is "an" (locative/temporal "zu" is excluded on
    // purpose: "an [Person]" is the dative recipient, "zu" is not used to hand a
    // case to someone).
    verbs: new Set([
      'eskaliert',
      'weitergeleitet',
      'weitergegeben',
      'übergeben',
      'zugewiesen',
      'umgeleitet',
      'weitergereicht',
      'delegiert',
      'verwiesen',
      'überwiesen',
    ]),
    connectors: new Set(['an']),
  },
];

export function isRoleWord(token: string): boolean {
  const l = token.toLowerCase();
  return ROLE_WORDS.has(l) || ROLE_ABBREVIATIONS.has(l);
}

export function isRoleAbbreviation(token: string): boolean {
  return ROLE_ABBREVIATIONS.has(token.toLowerCase());
}

export function isNonNameWord(token: string): boolean {
  return NON_NAME_WORDS.has(token.toLowerCase());
}

/**
 * True when `verb` + `connector` form a handoff frame in the SAME language (see
 * HANDOFF_FRAMES) — e.g. ("escalated", "to") or ("eskaliert", "an"), but never the
 * cross-language mix ("escalated", "an") where "an" is just the English article.
 */
export function isHandoffFrame(verb: string, connector: string): boolean {
  const v = verb.toLowerCase();
  const c = connector.toLowerCase();
  return HANDOFF_FRAMES.some((f) => f.verbs.has(v) && f.connectors.has(c));
}

/**
 * True when `noun` + `connector` form a source frame in the SAME language (see
 * SOURCE_FRAMES) — e.g. ("complaint", "from") or ("Beschwerde", "von"), but
 * never the cross-language mix ("complaint", "von") / ("Beschwerde", "from").
 */
export function isSourceFrame(noun: string, connector: string): boolean {
  const n = noun.toLowerCase();
  const c = connector.toLowerCase();
  return SOURCE_FRAMES.some((f) => f.nouns.has(n) && f.connectors.has(c));
}
