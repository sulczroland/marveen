import { describe, it, expect } from 'vitest'
import { findMixedScriptTokens, mixedScriptWarnings } from '../web/mixed-script.js'

// The four checks tars asked for on the send-time gate, plus the two failure
// modes we measured on our own gates during the night of 2026-07-26.
describe('mixed-script (Cyrillic homoglyph) detector', () => {
  it('POSITIVE: flags a Cyrillic letter inside a Latin word', () => {
    // "munkaterulei" with Cyrillic U+0438 in place of the final t.
    const hits = findMixedScriptTokens(`a сajat munkateruleи nem erintett`)
    expect(hits.length).toBeGreaterThanOrEqual(1)
    const tokens = hits.map(h => h.token)
    expect(tokens).toContain('munkateruleи')
  })

  it('NEGATIVE: clean Hungarian text with accents produces no warning', () => {
    const text = 'A méréseket összevetettem, és a következtetés áll: őrült hosszú árvíztűrő tükörfúrógép.'
    expect(mixedScriptWarnings(text)).toEqual([])
  })

  it('FALSE-POSITIVE CONTROL: Greek + Latin (maths notation) is not flagged', () => {
    // Greek is deliberately out of scope: 15 of 17 corpus hits were maths.
    const text = 'cosφ = 0, halfπ es dλ szerint integralunk'
    expect(mixedScriptWarnings(text)).toEqual([])
  })

  it('FALSE-POSITIVE CONTROL: wholly Cyrillic words are language content, not homoglyphs', () => {
    expect(mixedScriptWarnings('Скасовано')).toEqual([])
  })

  it('identifier suffixes cannot masquerade as contaminated words', () => {
    // Pod agent names double as Postgres DB suffixes; a whitespace tokenizer
    // measured 42 "own-origin" tokens where word-level tokenizing found 22.
    expect(mixedScriptWarnings('agendy_cloud_test_plex es agendy_cloud_test_case')).toEqual([])
  })

  it('reports CODE POINTS, never the raw character', () => {
    // A warning carrying the literal homoglyph makes the bug report trip the
    // next gate -- observed three times in one night on three agents.
    const [warning] = mixedScriptWarnings(`lefutе`)
    expect(warning).toContain('[U+0435]')
    expect(warning).not.toContain('е')
    expect(warning).toMatch(/at offset \d+/)
  })

  it('catches a multi-character Cyrillic run mid-word', () => {
    // `duplikazd` with к, а, з -- the "phonetic switch" shape, 7% of the corpus.
    const hits = findMixedScriptTokens(`dupliказd`)
    expect(hits).toHaveLength(1)
    expect(hits[0].codepoints).toBe('dupli[U+043A][U+0430][U+0437]d')
  })

  it('offsets point at the token so a long report can be located', () => {
    const prefix = 'x'.repeat(200)
    const [hit] = findMixedScriptTokens(`${prefix} hаrmat`)
    expect(hit.offset).toBe(201)
  })
})
