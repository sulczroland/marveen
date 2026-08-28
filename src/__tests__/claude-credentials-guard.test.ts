import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync, rmSync, existsSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

// The guard reads HOME (~/.claude) and STORE_DIR at module-eval time via
// config/os, so we drive it through a temp HOME + a controllable env flag and
// only assert the PURE, side-effect-scoped behaviour we can isolate:
// looksLikeSetupToken (structural), the enabled flag, and the platform gate.
import { looksLikeSetupToken, credentialsGuardEnabled } from '../web/claude-credentials-guard.js'

describe('looksLikeSetupToken', () => {
  it('accepts a well-formed setup-token', () => {
    expect(looksLikeSetupToken('sk-ant-oat01-' + 'A'.repeat(80))).toBe(true)
  })
  it('rejects a truncated token (the ~80-byte failure mode)', () => {
    expect(looksLikeSetupToken('sk-ant-oat01-' + 'A'.repeat(10))).toBe(false)
  })
  it('rejects the wrong prefix (e.g. a credentials JSON blob or api key)', () => {
    expect(looksLikeSetupToken('sk-ant-api03-' + 'A'.repeat(80))).toBe(false)
    expect(looksLikeSetupToken('{"claudeAiOauth":{}}')).toBe(false)
    expect(looksLikeSetupToken('')).toBe(false)
  })
  it('rejects a token with a stray newline / whitespace', () => {
    expect(looksLikeSetupToken('sk-ant-oat01-' + 'A'.repeat(80) + '\n')).toBe(false)
    expect(looksLikeSetupToken('  sk-ant-oat01-' + 'A'.repeat(80))).toBe(false)
  })
})

describe('credentialsGuardEnabled', () => {
  const prev = process.env['CLAUDE_CREDENTIALS_GUARD']
  afterEach(() => {
    if (prev === undefined) delete process.env['CLAUDE_CREDENTIALS_GUARD']
    else process.env['CLAUDE_CREDENTIALS_GUARD'] = prev
  })
  it('is OFF by default (flag unset)', () => {
    delete process.env['CLAUDE_CREDENTIALS_GUARD']
    expect(credentialsGuardEnabled()).toBe(false)
  })
  it('is OFF for any value other than exactly "1"', () => {
    process.env['CLAUDE_CREDENTIALS_GUARD'] = 'true'
    expect(credentialsGuardEnabled()).toBe(false)
    process.env['CLAUDE_CREDENTIALS_GUARD'] = '0'
    expect(credentialsGuardEnabled()).toBe(false)
  })
  it('is ON only for "1"', () => {
    process.env['CLAUDE_CREDENTIALS_GUARD'] = '1'
    expect(credentialsGuardEnabled()).toBe(true)
  })
})

describe('renameSharedCredentialsIfSafe (flag/platform gates, no fs mutation)', () => {
  const prev = process.env['CLAUDE_CREDENTIALS_GUARD']
  afterEach(() => {
    if (prev === undefined) delete process.env['CLAUDE_CREDENTIALS_GUARD']
    else process.env['CLAUDE_CREDENTIALS_GUARD'] = prev
    vi.resetModules()
  })

  it('returns "disabled" and never touches fs when the flag is off', async () => {
    delete process.env['CLAUDE_CREDENTIALS_GUARD']
    const { renameSharedCredentialsIfSafe } = await import('../web/claude-credentials-guard.js')
    expect(renameSharedCredentialsIfSafe('/nonexistent/claude')).toBe('disabled')
  })

  it('returns "not-linux" on macOS even with the flag on (never renames)', async () => {
    // PLATFORM resolves from process.platform at import; on the CI/dev mac this
    // is 'macos'. Guard the assertion to the host so the test is deterministic.
    process.env['CLAUDE_CREDENTIALS_GUARD'] = '1'
    const { renameSharedCredentialsIfSafe } = await import('../web/claude-credentials-guard.js')
    const r = renameSharedCredentialsIfSafe('/nonexistent/claude')
    if (process.platform === 'darwin') {
      expect(r).toBe('not-linux')
    } else {
      // On Linux CI: no fleet token / no credentials.json in the test HOME, so
      // it must resolve to a SAFE non-renaming outcome, never 'renamed'.
      expect(['no-credentials', 'already-renamed', 'token-invalid']).toContain(r)
    }
  })
})

// 2026-07-16 review blocker 1: the sk-ant-oat01 prefix ALONE does not
// discriminate a long-lived setup-token from a rotating browser-login access
// token (both can carry it). Promotion must be longevity-gated, or the boot
// sync would flip healthy rotating-login installs into env-token mode and
// self-inflict the bootcamp incident when the token rotates.
describe('isPromotableSetupCredential', () => {
  const NOW = 1_784_000_000_000
  const DAY = 24 * 60 * 60 * 1000
  const oat = 'sk-ant-oat01-' + 'A'.repeat(80)

  it('promotes the bootcamp shape: oat01 + ~1-year expiry (refreshToken presence is irrelevant)', async () => {
    const { isPromotableSetupCredential } = await import('../web/claude-credentials-guard.js')
    expect(isPromotableSetupCredential({ accessToken: oat, expiresAt: NOW + 365 * DAY }, NOW)).toBe(true)
  })

  it('REJECTS a rotating-family oat01 with short expiry (hours/days)', async () => {
    const { isPromotableSetupCredential } = await import('../web/claude-credentials-guard.js')
    expect(isPromotableSetupCredential({ accessToken: oat, expiresAt: NOW + 8 * 60 * 60 * 1000 }, NOW)).toBe(false)
    expect(isPromotableSetupCredential({ accessToken: oat, expiresAt: NOW + 30 * DAY }, NOW)).toBe(false)
  })

  it('rejects at exactly the boundary minus one, accepts at the 90-day boundary', async () => {
    const { isPromotableSetupCredential, MIN_PROMOTABLE_LIFETIME_MS } = await import('../web/claude-credentials-guard.js')
    expect(isPromotableSetupCredential({ accessToken: oat, expiresAt: NOW + MIN_PROMOTABLE_LIFETIME_MS }, NOW)).toBe(true)
    expect(isPromotableSetupCredential({ accessToken: oat, expiresAt: NOW + MIN_PROMOTABLE_LIFETIME_MS - 1 }, NOW)).toBe(false)
  })

  it('rejects a non-setup-token prefix and a missing/absent expiresAt (conservative)', async () => {
    const { isPromotableSetupCredential } = await import('../web/claude-credentials-guard.js')
    expect(isPromotableSetupCredential({ accessToken: 'sk-ant-sid01-' + 'A'.repeat(80), expiresAt: NOW + 365 * DAY }, NOW)).toBe(false)
    expect(isPromotableSetupCredential({ accessToken: oat }, NOW)).toBe(false)
    expect(isPromotableSetupCredential({}, NOW)).toBe(false)
  })
})

// 2026-07-16 live-verify FAIL on the reference VPS: `claude auth status` exits
// 0 for a garbage token (it reports the auth SOURCE, it does not validate).
// The real validator is a `claude -p` probe; this classifier turns its outcome
// into ok / auth-rejected / inconclusive so callers never treat a network
// flake as a dead credential.
describe('classifyAuthProbe', () => {
  it('ok: ran clean and answered OK', async () => {
    const { classifyAuthProbe } = await import('../web/claude-credentials-guard.js')
    expect(classifyAuthProbe({ ran: true, exitedNonZero: false, output: 'OK' })).toBe('ok')
  })

  it('auth-rejected: the live bug-3 signature (401 Invalid bearer token)', async () => {
    const { classifyAuthProbe } = await import('../web/claude-credentials-guard.js')
    expect(classifyAuthProbe({
      ran: true, exitedNonZero: true,
      output: 'Failed to authenticate. API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"Invalid bearer token"}}',
    })).toBe('auth-rejected')
  })

  it('auth-rejected: invalid API key variant', async () => {
    const { classifyAuthProbe } = await import('../web/claude-credentials-guard.js')
    expect(classifyAuthProbe({ ran: true, exitedNonZero: true, output: 'Invalid API key' })).toBe('auth-rejected')
  })

  it('inconclusive: nonzero exit WITHOUT an auth signature (network flake) must not kill a credential', async () => {
    const { classifyAuthProbe } = await import('../web/claude-credentials-guard.js')
    expect(classifyAuthProbe({ ran: true, exitedNonZero: true, output: 'fetch failed: ETIMEDOUT' })).toBe('inconclusive')
  })

  it('inconclusive: the probe never ran (binary missing)', async () => {
    const { classifyAuthProbe } = await import('../web/claude-credentials-guard.js')
    expect(classifyAuthProbe({ ran: false, exitedNonZero: true, output: '' })).toBe('inconclusive')
  })

  it('inconclusive: clean exit with an unexpected answer (no OK)', async () => {
    const { classifyAuthProbe } = await import('../web/claude-credentials-guard.js')
    expect(classifyAuthProbe({ ran: true, exitedNonZero: false, output: 'I cannot comply' })).toBe('inconclusive')
  })
})

// 2026-08-28: the verified stamp used to be the bare sha256 of the token --
// keyed to the token VALUE and to nothing else. A short-lived token stamped
// green at 09:00 stayed "validated-cached" after it expired at noon: the boot
// pass never re-probed, never quarantined, and every new agent launch 401'd
// while the guard reported health. The stamp now carries time.
describe('verified stamp freshness (pure)', () => {
  const NOW = 1_787_000_000_000
  const HOUR = 60 * 60 * 1000
  const hash = 'a'.repeat(64)

  it('parses the JSON form and rejects the LEGACY bare-hash form (unknown age -> stale)', async () => {
    const { parseVerifiedStamp } = await import('../web/claude-credentials-guard.js')
    expect(parseVerifiedStamp(JSON.stringify({ hash, verifiedAt: NOW, expiresAt: null }))).toEqual({ hash, verifiedAt: NOW, expiresAt: null })
    expect(parseVerifiedStamp(hash + '\n')).toBeNull()
    expect(parseVerifiedStamp('')).toBeNull()
    expect(parseVerifiedStamp('{"hash":"x"}')).toBeNull() // no verifiedAt
  })

  it('fresh when the hash matches and the stamp is young (no expiry known)', async () => {
    const { stampIsCurrent } = await import('../web/claude-credentials-guard.js')
    expect(stampIsCurrent({ hash, verifiedAt: NOW - HOUR, expiresAt: null }, hash, NOW)).toBe(true)
  })

  it('STALE once older than the max age when the credential expiry is unknown', async () => {
    const { stampIsCurrent, VERIFIED_STAMP_MAX_AGE_MS } = await import('../web/claude-credentials-guard.js')
    expect(stampIsCurrent({ hash, verifiedAt: NOW - VERIFIED_STAMP_MAX_AGE_MS, expiresAt: null }, hash, NOW)).toBe(false)
    expect(stampIsCurrent({ hash, verifiedAt: NOW - VERIFIED_STAMP_MAX_AGE_MS + 1, expiresAt: null }, hash, NOW)).toBe(true)
  })

  it('uses the credential own expiry when known: dead credential -> stale even if just stamped', async () => {
    const { stampIsCurrent } = await import('../web/claude-credentials-guard.js')
    // Stamped one minute ago, but the token itself expired an hour ago.
    expect(stampIsCurrent({ hash, verifiedAt: NOW - 60_000, expiresAt: NOW - HOUR }, hash, NOW)).toBe(false)
    // Long-lived credential, old stamp: still fresh (expiry beats max-age).
    expect(stampIsCurrent({ hash, verifiedAt: NOW - 30 * 24 * HOUR, expiresAt: NOW + 300 * 24 * HOUR }, hash, NOW)).toBe(true)
  })

  it('is stale inside the skew window before expiry (never hand out a credential dying mid-launch)', async () => {
    const { stampIsCurrent, VERIFIED_STAMP_EXPIRY_SKEW_MS } = await import('../web/claude-credentials-guard.js')
    expect(stampIsCurrent({ hash, verifiedAt: NOW, expiresAt: NOW + VERIFIED_STAMP_EXPIRY_SKEW_MS - 1 }, hash, NOW)).toBe(false)
    expect(stampIsCurrent({ hash, verifiedAt: NOW, expiresAt: NOW + VERIFIED_STAMP_EXPIRY_SKEW_MS + 1 }, hash, NOW)).toBe(true)
  })

  it('still requires the hash to match the token in hand, and rejects a future-dated stamp', async () => {
    const { stampIsCurrent } = await import('../web/claude-credentials-guard.js')
    expect(stampIsCurrent({ hash, verifiedAt: NOW, expiresAt: null }, 'b'.repeat(64), NOW)).toBe(false)
    expect(stampIsCurrent({ hash, verifiedAt: NOW + HOUR, expiresAt: null }, hash, NOW)).toBe(false)
    expect(stampIsCurrent(null, hash, NOW)).toBe(false)
  })
})

// NEGATIVE CONTROL, end to end: it is not enough to show that a VALID stamp is
// accepted -- the bug was that an EXPIRED one was accepted too. These drive the
// real fleetTokenBootPass against injected paths (never the live store/) and a
// fake `claude` binary that hard-fails with the 401 signature, and assert on
// what the pass DID: probe or no probe, quarantine or no quarantine.
describe('fleetTokenBootPass: an expired stamp must NOT pass (negative control)', () => {
  const HOUR = 60 * 60 * 1000
  const token = 'sk-ant-oat01-' + 'A'.repeat(80)
  let dir: string
  let paths: { fleetToken: string; verifiedStamp: string; homeCredentials: string }
  let fakeClaude: string
  let probeMarker: string

  const tokenSha = async () => {
    const { createHash } = await import('node:crypto')
    return createHash('sha256').update(token).digest('hex')
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'guard-stamp-'))
    paths = {
      fleetToken: join(dir, '.claude-oauth-token'),
      verifiedStamp: join(dir, '.claude-oauth-token.verified'),
      homeCredentials: join(dir, 'credentials.json'), // absent on purpose
    }
    probeMarker = join(dir, 'probe-ran')
    fakeClaude = join(dir, 'fake-claude.sh')
    // Fails exactly like a revoked credential does (bug-3 signature).
    writeFileSync(fakeClaude, '#!/bin/sh\ntouch "' + probeMarker + '"\n'
      + 'echo \'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"Invalid bearer token"}}\' >&2\n'
      + 'exit 1\n', { mode: 0o755 })
    writeFileSync(paths.fleetToken, token, { mode: 0o600 })
  })
  afterEach(() => { rmSync(dir, { recursive: true, force: true }) })

  it('EXPIRED stamp (credential expiry in the past): probes, gets 401, QUARANTINES the token', async () => {
    const now = 1_787_000_000_000
    writeFileSync(paths.verifiedStamp, JSON.stringify({
      hash: await tokenSha(), verifiedAt: now - 8 * HOUR, expiresAt: now - HOUR,
    }))
    const { fleetTokenBootPass } = await import('../web/claude-credentials-guard.js')
    const r = await fleetTokenBootPass(fakeClaude, { paths, nowMs: now })
    expect(r).toBe('quarantined')
    expect(existsSync(probeMarker)).toBe(true)          // the probe actually ran
    expect(existsSync(paths.fleetToken)).toBe(false)    // demoted...
    expect(existsSync(paths.fleetToken + '.bad')).toBe(true)
    expect(existsSync(paths.verifiedStamp)).toBe(false) // ...and the lying stamp is gone
  })

  it('AGED-OUT stamp (no expiry known, older than the max age): probes and quarantines', async () => {
    const { VERIFIED_STAMP_MAX_AGE_MS, fleetTokenBootPass } = await import('../web/claude-credentials-guard.js')
    const now = 1_787_000_000_000
    writeFileSync(paths.verifiedStamp, JSON.stringify({
      hash: await tokenSha(), verifiedAt: now - VERIFIED_STAMP_MAX_AGE_MS - 1, expiresAt: null,
    }))
    expect(await fleetTokenBootPass(fakeClaude, { paths, nowMs: now })).toBe('quarantined')
    expect(existsSync(probeMarker)).toBe(true)
  })

  it('LEGACY bare-hash stamp (the old format): treated as stale, so it probes', async () => {
    const now = 1_787_000_000_000
    writeFileSync(paths.verifiedStamp, (await tokenSha()) + '\n')
    const { fleetTokenBootPass } = await import('../web/claude-credentials-guard.js')
    expect(await fleetTokenBootPass(fakeClaude, { paths, nowMs: now })).toBe('quarantined')
    expect(existsSync(probeMarker)).toBe(true)
  })

  it('POSITIVE control: a fresh stamp short-circuits -- no probe, nothing touched', async () => {
    const now = 1_787_000_000_000
    writeFileSync(paths.verifiedStamp, JSON.stringify({
      hash: await tokenSha(), verifiedAt: now - 60_000, expiresAt: now + 300 * 24 * HOUR,
    }))
    const { fleetTokenBootPass } = await import('../web/claude-credentials-guard.js')
    expect(await fleetTokenBootPass(fakeClaude, { paths, nowMs: now })).toBe('validated-cached')
    expect(existsSync(probeMarker)).toBe(false)
    expect(existsSync(paths.fleetToken)).toBe(true)
    expect(existsSync(paths.fleetToken + '.bad')).toBe(false)
  })

  it('a stamp for a DIFFERENT token does not vouch for this one', async () => {
    const now = 1_787_000_000_000
    writeFileSync(paths.verifiedStamp, JSON.stringify({ hash: 'f'.repeat(64), verifiedAt: now, expiresAt: null }))
    const { fleetTokenBootPass } = await import('../web/claude-credentials-guard.js')
    expect(await fleetTokenBootPass(fakeClaude, { paths, nowMs: now })).toBe('quarantined')
    expect(existsSync(probeMarker)).toBe(true)
  })
})

describe('stampTokenVerified writes a time-carrying stamp', () => {
  let dir: string
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }) })

  it('records verifiedAt and the credential expiry, and the result reads back as fresh', async () => {
    dir = mkdtempSync(join(tmpdir(), 'guard-stampwrite-'))
    const stampPath = join(dir, '.verified')
    const token = 'sk-ant-oat01-' + 'B'.repeat(80)
    const now = 1_787_000_000_000
    const { stampTokenVerified, parseVerifiedStamp, stampIsCurrent } = await import('../web/claude-credentials-guard.js')
    stampTokenVerified(token, { expiresAt: now + 365 * 24 * 60 * 60 * 1000, nowMs: now, stampPath })
    const stamp = parseVerifiedStamp(readFileSync(stampPath, 'utf-8'))
    expect(stamp?.verifiedAt).toBe(now)
    expect(stamp?.expiresAt).toBe(now + 365 * 24 * 60 * 60 * 1000)
    const { createHash } = await import('node:crypto')
    const h = createHash('sha256').update(token).digest('hex')
    expect(stampIsCurrent(stamp, h, now + 60_000)).toBe(true)
    // ...and it does NOT stay fresh past the credential expiry.
    expect(stampIsCurrent(stamp, h, now + 400 * 24 * 60 * 60 * 1000)).toBe(false)
  })
})
