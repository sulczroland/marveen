// Contract test for addKanbanComment's card-existence check.
//
// Root cause (found live on store/claudeclaw.db, 2026-07-26): addKanbanComment() inserted
// into kanban_comments unconditionally. The follow-up `UPDATE kanban_cards SET updated_at = ?
// WHERE id = ?` silently affected 0 rows when the card did not exist, and nobody read
// `.changes` -- the caller got a 201 response with a real comment object. The comment was
// physically written and permanently invisible everywhere else ("write-to-nowhere"): three
// such orphans were found on the live table, one from an empty-string card_id (the column
// is `NOT NULL`, which does not forbid '') and one from a short-id typo with zero matching
// cards, not even a prefix match.
//
// Fix: check the card exists (and cardId is non-empty) before writing anything, and return
// null instead. The HTTP route turns that into a 404 the caller sees immediately, instead of
// a 200 that silently goes nowhere.

import { describe, it, expect, beforeEach } from 'vitest'
import { initDatabase, createKanbanCard, addKanbanComment, getKanbanComments } from '../db.js'

beforeEach(() => {
  initDatabase(':memory:')
})

describe('addKanbanComment orphan guard', () => {
  it('writes the comment when the card exists', () => {
    createKanbanCard({ id: 'card-a', title: 'Real card' })
    const comment = addKanbanComment('card-a', 'case', 'hello')
    expect(comment).not.toBeNull()
    expect(comment!.card_id).toBe('card-a')
    expect(getKanbanComments('card-a')).toHaveLength(1)
  })

  it('returns null for a nonexistent card id, and writes nothing', () => {
    const comment = addKanbanComment('does-not-exist', 'case', 'hello')
    expect(comment).toBeNull()
    expect(getKanbanComments('does-not-exist')).toHaveLength(0)
  })

  it('returns null for an empty-string card id -- NOT NULL does not mean non-empty', () => {
    const comment = addKanbanComment('', 'case', 'hello')
    expect(comment).toBeNull()
    expect(getKanbanComments('')).toHaveLength(0)
  })

  it('returns null for a short-id typo that matches no card, not even by prefix', () => {
    createKanbanCard({ id: 'abcdef12', title: 'Unrelated card' })
    const comment = addKanbanComment('abcdef99', 'case', 'hello')
    expect(comment).toBeNull()
  })

  it('does not touch a different card when the target id does not exist', () => {
    createKanbanCard({ id: 'card-a', title: 'Untouched card' })
    addKanbanComment('nonexistent', 'case', 'hello')
    // The bug this guards against is silent: a caller could believe the comment
    // landed on a related card. Assert the real card's comment list stayed empty.
    expect(getKanbanComments('card-a')).toHaveLength(0)
  })

  // SELF-CHECK: a comment count assertion that WOULD catch a regression to the old
  // unconditional-INSERT behavior, run against what the old code actually did.
  it('self-check: the guard is load-bearing, not incidental', () => {
    // Without the guard, this would have inserted a row with card_id='ghost' and
    // returned a non-null comment object -- exactly the live incident.
    const comment = addKanbanComment('ghost', 'case', 'would have been an orphan')
    expect(comment).toBeNull()
  })
})
