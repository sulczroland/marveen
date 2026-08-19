// The card-update route must answer PATCH, not only PUT.
//
// Root cause: the handler matched `method === 'PUT'` only, so a PATCH fell through to the
// router's generic 404 "Not found". That 404 reads as "no such card" -- it sends the caller
// looking for a wrong id when the id was fine and the VERB was the problem. Measured against
// the running dashboard before the fix: PATCH on an existing card returned 404 (tars, card
// infra-kanban-api-patch-notfound-20260818).
//
// PATCH is also the semantically correct verb here: updateKanbanCard() merges the posted
// fields over the stored card ({ ...card, ...fields }), so a caller sending one field keeps
// the rest. The handler always had PATCH semantics; only the method name disagreed.
//
// The negative arm matters as much as the positive one: an unsupported verb on this path must
// STILL be refused, or "accept PATCH" would have quietly become "accept anything".

import { describe, it, expect, beforeEach } from 'vitest'
import http from 'node:http'
import { Readable } from 'node:stream'
import { initDatabase, createKanbanCard, getKanbanCard } from '../db.js'
import { tryHandleKanban } from '../web/routes/kanban.js'

beforeEach(() => {
  initDatabase(':memory:')
})

/** A request/response pair thin enough to drive one route and read what it answered. */
function makeCtx(method: string, path: string, body?: unknown) {
  // Buffer chunks, not strings: readBody() ends with Buffer.concat(), which rejects string
  // chunks outright (ERR_INVALID_ARG_TYPE). A string-chunk mock fails for a reason that has
  // nothing to do with the route under test.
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

describe('kanban card update accepts PATCH', () => {
  it('PATCH updates the card and answers ok', async () => {
    createKanbanCard({ id: 'card-a', title: 'Eredeti', status: 'planned' })

    const { ctx, read } = makeCtx('PATCH', '/api/kanban/card-a', { status: 'in_progress' })
    const handled = await tryHandleKanban(ctx as never)

    expect(handled).toBe(true)
    expect(read().status).toBe(200)
    expect(getKanbanCard('card-a')?.status).toBe('in_progress')
  })

  it('PATCH leaves unsent fields alone (it is a merge, not a replace)', async () => {
    // If PATCH replaced the whole row, the title would come back null/empty here -- which is
    // exactly the failure that would make "PATCH is supported" a worse answer than a 404.
    createKanbanCard({ id: 'card-b', title: 'Meg kell maradnia', status: 'planned', priority: 'high' })

    const { ctx } = makeCtx('PATCH', '/api/kanban/card-b', { status: 'done' })
    await tryHandleKanban(ctx as never)

    const card = getKanbanCard('card-b')
    expect(card?.status).toBe('done')
    expect(card?.title).toBe('Meg kell maradnia')
    expect(card?.priority).toBe('high')
  })

  it('PUT still works (the fix adds a verb, it does not swap one)', async () => {
    createKanbanCard({ id: 'card-c', title: 'Regi ut', status: 'planned' })

    const { ctx, read } = makeCtx('PUT', '/api/kanban/card-c', { status: 'waiting' })
    await tryHandleKanban(ctx as never)

    expect(read().status).toBe(200)
    expect(getKanbanCard('card-c')?.status).toBe('waiting')
  })

  it('PATCH on a card that really does not exist still answers 404', async () => {
    // The 404 was never wrong in principle -- it was wrong about WHY. It has to stay reachable
    // for the case it actually describes.
    const { ctx, read } = makeCtx('PATCH', '/api/kanban/nincs-ilyen', { status: 'done' })
    const handled = await tryHandleKanban(ctx as never)

    expect(handled).toBe(true)
    expect(read().status).toBe(404)
  })

  it('an unsupported verb on the same path is still not handled here', async () => {
    createKanbanCard({ id: 'card-d', title: 'Nem valtozhat', status: 'planned' })

    const { ctx } = makeCtx('HEAD', '/api/kanban/card-d')
    const handled = await tryHandleKanban(ctx as never)

    expect(handled).toBe(false)
    expect(getKanbanCard('card-d')?.status).toBe('planned')
  })
})
