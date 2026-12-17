import { describe, it, expect } from 'vitest';
import { detect } from '../index';
import { nameSourceFromBuildInputs } from '../db/fromSources';

// Use the FULL committed dictionary (curated core + ingested ext) so a name that
// reads as "absent" here is genuinely unknown to the shipped app — the only way
// to prove this anchor fires on the heuristic (the parenthetical birth-date
// appositive), not on a dictionary hit.
const nameSource = nameSourceFromBuildInputs();

const persons = (text: string) =>
  detect(text, { nameSource })
    .filter((s) => s.type === 'PERSON')
    .map((s) => s.text);

describe('birth-date appositive name anchor', () => {
  // Held-out tokens, verified absent from the full DB below. Detection of these
  // runs can therefore only come from the "(DOB …)" appositive heuristic.
  it('proves the held-out tokens are absent from the full dictionary', () => {
    for (const w of ['zephyrine', 'vellamont', 'per', 'nyquister', 'brexwallow']) {
      expect(nameSource.hasGiven(w, 'Latin')).toBe(false);
      expect(nameSource.hasFamily(w, 'Latin')).toBe(false);
    }
  });

  it('anchors a fully out-of-dictionary name on a parenthetical DOB', () => {
    expect(persons('Zephyrine Vellamont (DOB: 1991-09-03) opened the ticket.')).toContain(
      'Zephyrine Vellamont'
    );
  });

  it('recovers a given name that collides with a function word (sentence opener)', () => {
    // "Per" is a preposition / clause opener, so the chain detector refuses to
    // anchor it; the surname "Vellamont" is OOV. Only the DOB appositive makes
    // the full name recoverable — and it must work mid-sentence too, where "per"
    // is still blocked as an anchor.
    expect(persons('Per Vellamont (born 03/14/1985) filed the ticket.')).toEqual(['Per Vellamont']);
    expect(persons('The outage report from Per Vellamont (DOB: 1991-09-03) stalled.')).toContain(
      'Per Vellamont'
    );
  });

  it('generalizes across date forms and the German "geb." cue', () => {
    expect(persons('Nyquister Brexwallow (geb. 1975-11-02) meldete den Fehler.')).toContain(
      'Nyquister Brexwallow'
    );
  });

  it('trims a leading greeting so it is not swept into the name span', () => {
    // "Hi" is a clause opener; it is dropped while the 2-token name survives.
    expect(persons('Hi Per Vellamont (DOB: 1988-03-21) called the desk.')).toEqual([
      'Per Vellamont',
    ]);
  });

  // ---- precision guards ----

  it('does not anchor when the parenthetical has no birth cue', () => {
    // A date in parens is not enough — the explicit birth cue is the precision
    // gate, so an incidental "(ref <date>)" must not promote an OOV run.
    expect(persons('Nyquister Brexwallow (ref 1991-09-03) shipped the unit.')).toHaveLength(0);
  });

  it('does not promote an unnamed role subject before a DOB', () => {
    // The person is unnamed ("account holder"); only the date is PII.
    expect(persons('Account holder (DOB: 1990-05-05) called.')).toHaveLength(0);
  });

  it('does not promote a structural role phrase before a DOB', () => {
    expect(persons('Customer Service (DOB: 1990-05-05) replied to the case.')).toHaveLength(0);
  });

  it('does not anchor a lone single token before a DOB', () => {
    // A 2-token run is required; a single Title-Case word is too weak even with
    // a DOB appositive.
    expect(persons('Zephyrine (DOB: 1991-09-03) checked in.')).not.toContain('Zephyrine');
  });
});
