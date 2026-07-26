// Cyrillic-homoglyph detector for generated Hungarian text.
//
// WHY THIS EXISTS: Latin-looking Cyrillic characters keep slipping into
// generated Hungarian output -- not typos, because nothing is typed. In a
// comment they are harmless; in a token name, a column name, a langpack key or
// a `===` comparison they are a SILENT failure, and none of them raises an
// error. Measured on one night's pod traffic (2026-07-26, 7537 messages): 69
// genuine occurrences across five agents, 75% of them on the word's LAST
// letter -- exactly where nobody looks.
//
// THAT 75% IS A PROPERTY OF THE CORPUS, NOT OF THE PHENOMENON. It was measured
// on GENERATED text. In IMPORTED data the same class appears at the word START
// (kipp found two in `ws.products`, and a cached export carried `63х56х33mm`
// with U+0445 for the `x` in a product dimension -- there the homoglyph is the
// user's, not ours, and it is equally silent: `WHERE size = '63x56x33mm'` never
// matches). The detector below is deliberately POSITION-BLIND for exactly this
// reason. Anyone deriving a heuristic from the 75% must re-measure it on their
// own corpus first -- it does not transfer.
//
// The client-side gate that four agents adopted works, but it is forgettable:
// every one of them shipped at least one homoglyph AFTER writing the rule down,
// in a message that was about homoglyphs. The endpoint is one place; a per-agent
// hook is four places and four chances to forget.
//
// SCOPE -- CYRILLIC ONLY (0x0400-0x052F), deliberately:
//   * Greek+Latin mixing is overwhelmingly legitimate maths notation
//     (`cos φ`, `half π`, `dλ`): 15 of 17 occurrences in the same corpus. The
//     two real Greek homoglyphs found (`kereshetο` with U+03BF) belong to a
//     FILE sweep, not to a send-time gate -- here they would be 88% noise, and
//     a gate that cries wolf is a gate people learn to skip.
//   * A wholly-Cyrillic word is language content, not a homoglyph. We require
//     Latin AND Cyrillic in the SAME token, which is what makes the signal
//     specific: 94893 raw character hits collapse to 23 mixed-script tokens.
const CYRILLIC = /[Ѐ-ԯ]/
const LATIN = /[A-Za-z]/
// Letters only: `\p{L}` without digits/underscore, so `agendy_cloud_test_plex`
// splits and an identifier suffix cannot masquerade as a contaminated word.
const WORD = /\p{L}+/gu

export interface MixedScriptHit {
  token: string
  offset: number
  codepoints: string
}

/**
 * Tokens containing BOTH Latin and Cyrillic letters. Returns [] for clean text,
 * for pure Cyrillic, and for Greek+Latin.
 */
export function findMixedScriptTokens(text: string): MixedScriptHit[] {
  const hits: MixedScriptHit[] = []
  for (const m of text.matchAll(WORD)) {
    const token = m[0]
    if (!CYRILLIC.test(token) || !LATIN.test(token)) continue
    hits.push({
      token,
      offset: m.index ?? 0,
      // Report code points, never the raw character: a warning that carries the
      // literal homoglyph makes the bug report itself trip the next gate --
      // measured three times in one night, on three different agents.
      codepoints: [...token]
        .map(c => (c.charCodeAt(0) < 128 ? c : `[U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]`))
        .join(''),
    })
  }
  return hits
}

/** Human-readable warning strings for the API response. */
export function mixedScriptWarnings(text: string): string[] {
  return findMixedScriptTokens(text).map(
    h => `mixed-script token: ${h.codepoints} at offset ${h.offset}`
  )
}
