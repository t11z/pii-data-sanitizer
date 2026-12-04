/**
 * Single-token sovereign-state names (ISO 3166 English short forms). Support and
 * CRM prose annotates a customer's nationality or location in parentheses right
 * after their name —
 * "Ingrid Bergman (Sweden)", "Klaus Müller (Germany)" — and the AKA-in-parens
 * cue in `detectors/names.ts` otherwise reads that bracketed word as an alias /
 * nickname and emits it as a PERSON. A country name in that appositive slot is a
 * geographic annotation, not a person, so it is guarded here.
 *
 * Why a curated list rather than a structural rule: nothing in the surface shape
 * distinguishes "(Sweden)" from a genuine nickname "(Johann)" — both are single
 * Cap-initial Latin tokens — so the geographic sense can only be recognised by
 * vocabulary. This is a closed, public-domain set (national short names change
 * rarely), so the list generalises to every `<Name> (<Country>)` case, including
 * countries the corpus has never carried, without touching name data.
 *
 * Deliberately EXCLUDED: country names that are also established personal given
 * names — "Chad", "Georgia", "Jordan", "India", "Ireland", "Israel". In the
 * `<Name> (X)` alias frame those are genuinely ambiguous, and under precision-
 * first we would rather keep detecting a plausible person than suppress one on a
 * word that is at least as often a name. None of these six is in the name DB, so
 * they detect only via this heuristic anyway; leaving them out keeps the guard
 * to unambiguously geographic tokens. Stored lowercased.
 */
export const COUNTRY_NAMES = new Set<string>([
  'afghanistan',
  'albania',
  'algeria',
  'andorra',
  'angola',
  'argentina',
  'armenia',
  'australia',
  'austria',
  'azerbaijan',
  'bahamas',
  'bahrain',
  'bangladesh',
  'barbados',
  'belarus',
  'belgium',
  'belize',
  'benin',
  'bhutan',
  'bolivia',
  'botswana',
  'brazil',
  'brunei',
  'bulgaria',
  'burundi',
  'cambodia',
  'cameroon',
  'canada',
  'chile',
  'china',
  'colombia',
  'comoros',
  'congo',
  'croatia',
  'cuba',
  'cyprus',
  'denmark',
  'djibouti',
  'dominica',
  'ecuador',
  'egypt',
  'eritrea',
  'estonia',
  'eswatini',
  'ethiopia',
  'fiji',
  'finland',
  'france',
  'gabon',
  'gambia',
  'germany',
  'ghana',
  'greece',
  'grenada',
  'guatemala',
  'guinea',
  'guyana',
  'haiti',
  'honduras',
  'hungary',
  'iceland',
  'indonesia',
  'iran',
  'iraq',
  'italy',
  'jamaica',
  'japan',
  'kazakhstan',
  'kenya',
  'kiribati',
  'kosovo',
  'kuwait',
  'kyrgyzstan',
  'laos',
  'latvia',
  'lebanon',
  'lesotho',
  'liberia',
  'libya',
  'liechtenstein',
  'lithuania',
  'luxembourg',
  'madagascar',
  'malawi',
  'malaysia',
  'maldives',
  'mali',
  'malta',
  'mauritania',
  'mauritius',
  'mexico',
  'micronesia',
  'moldova',
  'monaco',
  'mongolia',
  'montenegro',
  'morocco',
  'mozambique',
  'myanmar',
  'namibia',
  'nauru',
  'nepal',
  'netherlands',
  'nicaragua',
  'niger',
  'nigeria',
  'norway',
  'oman',
  'pakistan',
  'palau',
  'panama',
  'paraguay',
  'peru',
  'philippines',
  'poland',
  'portugal',
  'qatar',
  'romania',
  'russia',
  'rwanda',
  'samoa',
  'senegal',
  'serbia',
  'seychelles',
  'singapore',
  'slovakia',
  'slovenia',
  'somalia',
  'spain',
  'sudan',
  'suriname',
  'sweden',
  'switzerland',
  'syria',
  'taiwan',
  'tajikistan',
  'tanzania',
  'thailand',
  'togo',
  'tonga',
  'tunisia',
  'turkey',
  'turkmenistan',
  'tuvalu',
  'uganda',
  'ukraine',
  'uruguay',
  'uzbekistan',
  'vanuatu',
  'venezuela',
  'vietnam',
  'yemen',
  'zambia',
  'zimbabwe',
]);

/** Membership test for one already-lowercased token. */
export function isCountryName(lower: string): boolean {
  return COUNTRY_NAMES.has(lower);
}

/**
 * Single-token major world-city names. Exactly the same AKA-in-parens problem as
 * COUNTRY_NAMES, one administrative level down: ticket / CRM prose annotates
 * *where* a person is with a bracketed city right after their name — "Eng. Klaus
 * von Höfling (Darmstadt)", "Dr. Priya Mehta (Heidelberg)", "Sarah Connor
 * (Munich)". The bracketed token is a single Cap-initial Latin word, structurally
 * identical to a genuine nickname "(Johann)", so the AKA cue in
 * `detectors/names.ts` promotes the city as a PERSON alias. A handful of cities
 * (Berlin, …) already sit in AMBIGUOUS_WORDS and were blocked incidentally, but
 * the vast majority are not ordinary vocabulary and slipped straight through.
 *
 * Why a curated list rather than a structural rule: identical to the
 * COUNTRY_NAMES reasoning — surface shape cannot separate "(Darmstadt)" from
 * "(Johann)", so the geographic sense is recognisable only by vocabulary. This
 * is a closed, public-domain set of well-known place names, so the guard
 * generalises to every `<Name> (<City>)` case, including cities the corpus has
 * never carried, without touching name data. It is consulted ONLY by the
 * AKA-in-parens appositive frame, so it can only suppress a would-be alias in
 * that slot — never a name on any other detection path.
 *
 * Deliberately EXCLUDED: city names that are also established personal given or
 * family names — "Paris", "Florence", "Milan", "Austin", "Sydney", "Santiago",
 * "Valencia", "Alexandria", "Victoria", "Savannah", "Phoenix", "Jackson",
 * "Lincoln", "Washington", "Houston", "Dallas", "Cleveland", "Columbus",
 * "Salvador", "Rio", "Nice", and likewise "Sofia", "Kobe", "Roma", "Denver",
 * "Geneva", "Vienna", "Basel", "Cairo", "Doha" (established given names: the
 * frame's own documented use is the given-name disambiguator "Dr. Patel
 * (Sofia)", "Müller (Roma)", which a city guard on these would silently drop).
 * In the `<Name> (X)` slot those are genuinely
 * ambiguous and, under precision-first, we keep detecting a plausible person
 * rather than suppress one on a word that is at least as often a name — mirroring
 * the dual-use exclusions in COUNTRY_NAMES. Stored lowercased; endonym/exonym
 * variants (München/Munich, Köln/Cologne, Praha/Prague) are both
 * listed so either spelling in prose is caught.
 */
export const CITY_NAMES = new Set<string>([
  // Germany
  'darmstadt',
  'mannheim',
  'heidelberg',
  'munich',
  'münchen',
  'muenchen',
  'hamburg',
  'frankfurt',
  'stuttgart',
  'düsseldorf',
  'duesseldorf',
  'dusseldorf',
  'dortmund',
  'essen',
  'leipzig',
  'dresden',
  'nuremberg',
  'nürnberg',
  'nuernberg',
  'hannover',
  'hanover',
  'bremen',
  'wuppertal',
  'bielefeld',
  'bochum',
  'karlsruhe',
  'wiesbaden',
  'münster',
  'muenster',
  'augsburg',
  'braunschweig',
  'chemnitz',
  'freiburg',
  'krefeld',
  'mainz',
  'aachen',
  'regensburg',
  'würzburg',
  'wuerzburg',
  'wolfsburg',
  'potsdam',
  'heilbronn',
  'göttingen',
  'goettingen',
  'koblenz',
  'ingolstadt',
  'cologne',
  'köln',
  'koeln',
  // Rest of Europe
  'amsterdam',
  'rotterdam',
  'eindhoven',
  'utrecht',
  'antwerp',
  'antwerpen',
  'brussels',
  'bruges',
  'ghent',
  'copenhagen',
  'aarhus',
  'helsinki',
  'oslo',
  'bergen',
  'gothenburg',
  'reykjavik',
  'zurich',
  'zürich',
  'lausanne',
  'wien',
  'salzburg',
  'graz',
  'innsbruck',
  'prague',
  'praha',
  'brno',
  'bratislava',
  'warsaw',
  'krakow',
  'kraków',
  'wroclaw',
  'poznan',
  'gdansk',
  'budapest',
  'bucharest',
  'belgrade',
  'zagreb',
  'ljubljana',
  'lisbon',
  'porto',
  'madrid',
  'barcelona',
  'seville',
  'sevilla',
  'zaragoza',
  'malaga',
  'bilbao',
  'rome',
  'naples',
  'napoli',
  'turin',
  'torino',
  'bologna',
  'venice',
  'venezia',
  'genoa',
  'palermo',
  'athens',
  'thessaloniki',
  'istanbul',
  'ankara',
  'izmir',
  'dublin',
  'belfast',
  'glasgow',
  'edinburgh',
  'manchester',
  'liverpool',
  'birmingham',
  'leeds',
  'nottingham',
  'sheffield',
  'cardiff',
  'lyon',
  'marseille',
  'toulouse',
  'nantes',
  'strasbourg',
  'montpellier',
  'bordeaux',
  'lille',
  'rennes',
  'moscow',
  'kyiv',
  'kiev',
  'minsk',
  'riga',
  'tallinn',
  'vilnius',
  // Asia & Middle East
  'tokyo',
  'osaka',
  'kyoto',
  'yokohama',
  'nagoya',
  'sapporo',
  'fukuoka',
  'shanghai',
  'beijing',
  'guangzhou',
  'shenzhen',
  'chengdu',
  'wuhan',
  'tianjin',
  'chongqing',
  'hangzhou',
  'nanjing',
  'qingdao',
  'seoul',
  'busan',
  'incheon',
  'mumbai',
  'delhi',
  'bangalore',
  'bengaluru',
  'hyderabad',
  'chennai',
  'kolkata',
  'ahmedabad',
  'jaipur',
  'karachi',
  'lahore',
  'islamabad',
  'dhaka',
  'bangkok',
  'jakarta',
  'surabaya',
  'bandung',
  'manila',
  'hanoi',
  'taipei',
  'kaohsiung',
  'dubai',
  'riyadh',
  'jeddah',
  'tehran',
  'baghdad',
  'beirut',
  'amman',
  // Africa
  'casablanca',
  'nairobi',
  'lagos',
  'johannesburg',
  'pretoria',
  'durban',
  'accra',
  // Americas
  'toronto',
  'montreal',
  'ottawa',
  'calgary',
  'edmonton',
  'winnipeg',
  'vancouver',
  'quebec',
  'chicago',
  'seattle',
  'atlanta',
  'boston',
  'philadelphia',
  'detroit',
  'minneapolis',
  'baltimore',
  'milwaukee',
  'portland',
  'pittsburgh',
  'cincinnati',
  'albuquerque',
  'omaha',
  'honolulu',
  'guadalajara',
  'monterrey',
  'tijuana',
  'puebla',
  'bogota',
  'bogotá',
  'medellin',
  'medellín',
  'lima',
  'quito',
  'caracas',
  'montevideo',
  'brasilia',
  'recife',
  'fortaleza',
  'curitiba',
  'manaus',
  'guayaquil',
]);

/** Membership test for one already-lowercased token. */
export function isCityName(lower: string): boolean {
  return CITY_NAMES.has(lower);
}

/**
 * Multi-token place names that collide with a person chain in ORDINARY PROSE —
 * not the parens frame the two sets above guard. "New York", "San Francisco",
 * "Los Angeles" and the like are each built from tokens the name DB carries
 * individually ("new"/"york", "san"/"francisco", "los"/"angeles"), so the
 * whitespace-joined name walker in `detectors/names.ts` chains them into a
 * two-token PERSON and scores them like a given+surname pair ("He grew up in
 * San Francisco" → PERSON "San Francisco"). No single-token guard catches this:
 * the geographic sense only emerges from the exact multi-token sequence.
 *
 * Why a curated set rather than a structural "San/Santa/Los/Las/New + Cap" rule:
 * those prefixes also head genuine Hispanic surnames ("de San Martín", "de los
 * Santos"), so a shape rule would silently drop real people. Matching the whole,
 * closed, well-known place string instead keeps the guard precise — it fires
 * ONLY when the entire assembled span equals a known place, so a longer real
 * name that merely starts with one of these tokens still detects. This is a
 * closed, public-domain gazetteer, so it generalises to every occurrence of
 * these places, including inputs the corpus has never carried, without touching
 * name data.
 *
 * Deliberately EXCLUDED: multi-token places that are also established personal
 * (sur)names — "Santa Cruz", "Santa María", "San Martín", "Santo Domingo", "De
 * la Cruz". Under precision-first we keep detecting a plausible person rather
 * than suppress one on a string that is at least as often a name, mirroring the
 * single-token exclusions above. Stored lowercased and ASCII-folded (callers
 * fold the candidate the same way); endonym/exonym and accented variants are
 * listed where prose spelling varies.
 */
export const MULTI_WORD_PLACES = new Set<string>([
  // United States
  'new york',
  'new york city',
  'los angeles',
  'las vegas',
  'san francisco',
  'san diego',
  'san jose',
  'san antonio',
  'santa barbara',
  'santa monica',
  'santa fe',
  'santa ana',
  'santa clara',
  'san bernardino',
  'salt lake city',
  'kansas city',
  'oklahoma city',
  'fort worth',
  'el paso',
  'long beach',
  'palo alto',
  'new haven',
  'new orleans',
  'san juan',
  'las cruces',
  // Americas (beyond the US)
  'buenos aires',
  'rio de janeiro',
  'sao paulo',
  'são paulo',
  'belo horizonte',
  'porto alegre',
  'mexico city',
  'ciudad de mexico',
  'ciudad juarez',
  'panama city',
  'san salvador',
  'san pedro sula',
  'puerto rico',
  // Europe, Middle East & Africa
  'tel aviv',
  'abu dhabi',
  'cape town',
  'addis ababa',
  'dar es salaam',
  'las palmas',
  'le havre',
  'san marino',
  // Asia-Pacific
  'hong kong',
  'new delhi',
  'kuala lumpur',
  'ho chi minh',
  'ho chi minh city',
  'phnom penh',
  'siem reap',
  'chiang mai',
  'ulaan baatar',
  'ulaanbaatar',
  'new taipei',
]);

/**
 * Membership test for a whole multi-token candidate. The caller passes the
 * assembled span lowercased with runs of whitespace collapsed to one space; it
 * should also try the ASCII-folded form so "São Paulo" matches "sao paulo".
 */
export function isMultiWordPlace(lowerNormalized: string): boolean {
  return MULTI_WORD_PLACES.has(lowerNormalized);
}
