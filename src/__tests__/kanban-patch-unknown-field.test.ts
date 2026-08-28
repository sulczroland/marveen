// PATCH /api/kanban/:id used to report success for a write it did not perform, and there was
// no way to read a single card back to notice.
//
// MEASURED 2026-08-27 against the running dashboard: PATCH /api/kanban/9e5adb14 with
// {"agent":"tars"} answered {ok:true} and left the card UNASSIGNED. The column is `assignee`;
// `agent` joined updateKanbanCard()'s {...card, ...fields} merge and was dropped at the fixed
// column list in the SQL. The boolean the route trusted was `.changes > 0`, and since
// updated_at is rewritten on every run, .changes was ALWAYS 1 -- so `ok:true` never meant
// "something changed", only "the card exists".
//
// Why that is worse than an error: the caller moves on. The card sat unowned on the board, and
// the next reader takes an unowned card as "nobody is on this" -- the OPPOSITE of what the API
// just confirmed. A 500 would have been safer than this 200.
//
// The negative arm is the point of these tests: asserting that a rejected field leaves the row
// UNCHANGED. Without it, "we now return 400" could sit happily on top of a write that still
// half-happened.

import { describe, it, expect, beforeEach } from 'vitest'
import http from 'node:http'
import { Readable } from 'node:stream'
import { initDatabase, createKanbanCard, getKanbanCard } from '../db.js'
import { tryHandleKanban } from '../web/routes/kanban.js'
import { checkKanbanPatchFields } from '../web/kanban-patch-fields.js'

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

describe('checkKanbanPatchFields', () => {
  it('accepts the payloads the dashboard and the dispatch instructions actually send', () => {
    // kanbanMoveInstructions() hands agents this exact PUT body -- if it ever starts failing,
    // every blocked-card handoff breaks, so it is pinned here deliberately.
    expect(checkKanbanPatchFields({ assignee: 'marveen' }).ok).toBe(true)
    expect(checkKanbanPatchFields({ status: 'done' }).ok).toBe(true)
    expect(checkKanbanPatchFields({ title: 'x', description: 'y', priority: 'high' }).ok).toBe(true)
    expect(checkKanbanPatchFields({}).ok).toBe(true)
  })

  it('names the right field instead of just refusing', () => {
    const r = checkKanbanPatchFields({ agent: 'tars' })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejected).toEqual(['agent'])
    // The alternative has to be in the message: every OTHER endpoint in this API keys the
    // agent as `agent`, so a caller who guesses wrong here will guess again rather than go
    // looking for a field list.
    expect(r.message).toContain('assignee')
  })

  it('refuses a field nobody has heard of, rather than ignoring it', () => {
    const r = checkKanbanPatchFields({ status: 'done', tipoField: 1 })
    expect(r.ok).toBe(false)
    if (r.ok) return
    expect(r.rejected).toEqual(['tipoField'])
  })
})

describe('PATCH /api/kanban/:id refuses a field it cannot write', () => {
  it('answers 400 and does NOT report success for the exact payload measured on 2026-08-27', async () => {
    createKanbanCard({ id: 'card-x', title: 'Gazdatlan', status: 'planned' })

    const { ctx, read } = makeCtx('PATCH', '/api/kanban/card-x', { agent: 'tars' })
    const handled = await tryHandleKanban(ctx as never)
    const { status, payload } = read()

    expect(handled).toBe(true)
    expect(status).toBe(400)
    const body = JSON.parse(payload)
    expect(body.unknown_fields).toEqual(['agent'])
    expect(body.allowed_fields).toContain('assignee')
    expect(body.ok).toBeUndefined()   // never claim success for a write that did not happen
  })

  it('NEGATIVE ARM: the rejected request leaves the row untouched', async () => {
    createKanbanCard({ id: 'card-y', title: 'Erintetlen', status: 'planned', assignee: 'kipp' })
    const before = getKanbanCard('card-y')

    const { ctx } = makeCtx('PATCH', '/api/kanban/card-y', { agent: 'tars', status: 'done' })
    await tryHandleKanban(ctx as never)

    const after = getKanbanCard('card-y')
    // Not just the unknown field: the WHOLE request is refused, so the valid `status` in the
    // same body must not land either. A partial write would be the worst of both worlds --
    // a 400 the caller treats as "nothing happened" while something did.
    expect(after?.assignee).toBe('kipp')
    expect(after?.status).toBe('planned')
    expect(after?.updated_at).toBe(before?.updated_at)
  })

  it('the field that actually works still works (the fix must not block the real one)', async () => {
    createKanbanCard({ id: 'card-z', title: 'Jo mezo', status: 'planned' })

    const { ctx, read } = makeCtx('PATCH', '/api/kanban/card-z', { assignee: 'tars' })
    await tryHandleKanban(ctx as never)

    expect(read().status).toBe(200)
    expect(getKanbanCard('card-z')?.assignee).toBe('tars')
  })
})

describe('GET /api/kanban/:id', () => {
  it('reads back the id the POST handed out', async () => {
    // The POST answers {ok:true, id}. Reading that id back is the next natural step, and it
    // used to fall through to the router's generic "Not found" -- which reads as "no such
    // card" and sends the caller hunting for a wrong id when the ENDPOINT was missing.
    createKanbanCard({ id: 'card-get', title: 'Visszaolvasható', status: 'planned', assignee: 'tars' })

    const { ctx, read } = makeCtx('GET', '/api/kanban/card-get')
    const handled = await tryHandleKanban(ctx as never)
    const { status, payload } = read()

    expect(handled).toBe(true)
    expect(status).toBe(200)
    const card = JSON.parse(payload)
    expect(card.id).toBe('card-get')
    expect(card.title).toBe('Visszaolvasható')
    expect(card.assignee).toBe('tars')
    expect(Array.isArray(card.labels)).toBe(true)   // same shape as the list route
  })

  it('a genuinely unknown id is still a 404 (the fix adds an endpoint, it does not swallow errors)', async () => {
    const { ctx, read } = makeCtx('GET', '/api/kanban/nincs-ilyen')
    const handled = await tryHandleKanban(ctx as never)

    expect(handled).toBe(true)
    expect(read().status).toBe(404)
  })
})
