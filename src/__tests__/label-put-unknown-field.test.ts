// PUT /api/kanban/labels/:id told the same lie the card route did, in two forms.
//
// The card route (fixed in a7c1c663) passed the raw body into updateKanbanCard()'s
// {...row, ...fields} merge. This route does NOT -- it destructures { name, color } and hands
// db.ts only those two. The card's mechanism therefore does not apply here, which is worth
// stating plainly because the card that asked for this work assumed it did.
//
// The SYMPTOM survives anyway:
//   1. A misspelled key ({"nev":"..."}) produced an EMPTY fields object. The UPDATE still ran
//      with the old values, sqlite still reported a changed row, ok:true came back, and
//      nothing had changed.
//   2. An unknown COLOUR was silently replaced with the first palette entry. You asked for
//      one colour, got another, and the response said ok. A silent substitution on a VALUE is
//      the same class as a silent drop on a KEY: the caller ends up believing something false.
//
// The negative arm carries the weight here: rejecting must leave the row untouched. A partial
// write behind a 400 is worse than either bug, because the caller reads 400 as "nothing
// happened".

import { describe, it, expect, beforeEach } from 'vitest'
import http from 'node:http'
import { Readable } from 'node:stream'
import { initDatabase, createLabel, getLabel } from '../db.js'
import { tryHandleKanban } from '../web/routes/kanban.js'
import { checkLabelPutFields } from '../web/kanban-patch-fields.js'
import { KANBAN_LABEL_COLORS } from '../config.js'

beforeEach(() => {
  initDatabase(':memory:')
})

function makeCtx(method: string, path: string, body?: unknown) {
  const req = Readable.from([Buffer.from(body === undefined ? '' : JSON.stringify(body))]) as unknown as http.IncomingMessage
  req.headers = {}
  req.method = method
  req.url = path

  let status = 200
  let payload = ''
  const res = {
    writeHead(code: number) { status = code; return this },
    setHeader() { return this },
    end(chunk?: string) { if (chunk) payload = chunk },
  } as unknown as http.ServerResponse

  return {
    ctx: { req, res, path, method, url: new URL('http://localhost' + path) },
    read: () => ({ status, payload }),
  }
}

/** The palette is configurable via env, so the tests pin to what is actually loaded. */
const GOOD_COLOR = KANBAN_LABEL_COLORS[0]
const OTHER_COLOR = KANBAN_LABEL_COLORS[1] ?? KANBAN_LABEL_COLORS[0]

describe('checkLabelPutFields', () => {
  it('accepts what the endpoint really writes', () => {
    expect(checkLabelPutFields({ name: 'Sürgős' }).ok).toBe(true)
    expect(checkLabelPutFields({ color: GOOD_COLOR }).ok).toBe(true)
    expect(checkLabelPutFields({ name: 'x', color: GOOD_COLOR }).ok).toBe(true)
    expect(checkLabelPutFields({}).ok).toBe(true)
  })

  it('refuses a misspelled key instead of quietly writing nothing', () => {
    const r = checkLabelPutFields({ nev: 'Sürgős' })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejected).toEqual(['nev'])
    expect(r.message).toContain('name')   // the list has to be in the message
  })
})

describe('PUT /api/kanban/labels/:id', () => {
  it('400s on a misspelled key -- this used to be ok:true with nothing written', async () => {
    createLabel({ id: 'lab-a', name: 'Eredeti', color: GOOD_COLOR })

    const { ctx, read } = makeCtx('PUT', '/api/kanban/labels/lab-a', { nev: 'Sürgős' })
    const handled = await tryHandleKanban(ctx as never)
    const { status, payload } = read()

    expect(handled).toBe(true)
    expect(status).toBe(400)
    expect(JSON.parse(payload).unknown_fields).toEqual(['nev'])
    // NEGATIVE ARM: the row is untouched, not half-written
    expect(getLabel('lab-a')?.name).toBe('Eredeti')
  })

  it('400s on an unknown colour instead of silently substituting a different one', async () => {
    createLabel({ id: 'lab-b', name: 'Szines', color: GOOD_COLOR })

    const { ctx, read } = makeCtx('PUT', '/api/kanban/labels/lab-b', { color: '#ff00ff' })
    await tryHandleKanban(ctx as never)
    const { status, payload } = read()

    expect(status).toBe(400)
    const body = JSON.parse(payload)
    expect(body.allowed_colors).toEqual(KANBAN_LABEL_COLORS)
    // The old behaviour: colour quietly became KANBAN_LABEL_COLORS[0] and the answer was ok.
    // The assertion that matters is that it is still the ORIGINAL, not the substitute.
    expect(getLabel('lab-b')?.color).toBe(GOOD_COLOR)
  })

  it('NEGATIVE ARM: a rejected request does not write the VALID field sent alongside it', async () => {
    createLabel({ id: 'lab-c', name: 'Erintetlen', color: GOOD_COLOR })

    const { ctx } = makeCtx('PUT', '/api/kanban/labels/lab-c', { name: 'Uj nev', nev: 'elgepelt' })
    await tryHandleKanban(ctx as never)

    // `name` was valid and would have been written on its own. Because the request was
    // refused as a whole, it must not land -- otherwise a 400 the caller reads as "nothing
    // happened" would hide a real change.
    expect(getLabel('lab-c')?.name).toBe('Erintetlen')
  })

  it('the valid path still works (the fix must not block real edits)', async () => {
    createLabel({ id: 'lab-d', name: 'Regi', color: GOOD_COLOR })

    const { ctx, read } = makeCtx('PUT', '/api/kanban/labels/lab-d', { name: 'Uj', color: OTHER_COLOR })
    await tryHandleKanban(ctx as never)

    expect(read().status).toBe(200)
    const label = getLabel('lab-d')
    expect(label?.name).toBe('Uj')
    expect(label?.color).toBe(OTHER_COLOR)
  })

  it('an empty body is still accepted as an explicit no-op, not an error', async () => {
    // Matches the card route's behaviour: {} is a caller saying "change nothing", which is
    // different from a caller misspelling a field and believing something happened.
    createLabel({ id: 'lab-e', name: 'Valtozatlan', color: GOOD_COLOR })

    const { ctx, read } = makeCtx('PUT', '/api/kanban/labels/lab-e', {})
    await tryHandleKanban(ctx as never)

    expect(read().status).toBe(200)
    expect(getLabel('lab-e')?.name).toBe('Valtozatlan')
  })
})
