// Which fields PATCH/PUT /api/kanban/:id will actually act on.
//
// Same shape as agent-put-fields.ts, and for the same reason: the failure mode of
// this rule is SILENCE, so the decision lives in its own module where it can be
// tested without standing up an HTTP context.
//
// Background: updateKanbanCard() merges the posted fields over the stored card
// ({ ...card, ...fields }) and then writes a FIXED column list. A field that is not
// a column joins the merge and is dropped at the SQL, and because updated_at changes
// on every run, `.changes` was always 1 -- so the route answered {ok:true}. Measured
// 2026-08-27: PATCH /api/kanban/9e5adb14 {"agent":"tars"} returned ok:true and left
// the card UNASSIGNED. The board then showed the opposite of what the call claimed:
// an unowned card, which the next reader takes as "nobody is on this".

export const KANBAN_PATCH_WRITABLE_FIELDS = [
  'title', 'description', 'status', 'assignee', 'priority',
  'project', 'parent_id', 'due_date', 'sort_order', 'archived_at',
] as const

// Fields that name a real concept but the wrong key here. Listed separately from
// "unknown" so the error can say what to use instead -- a bare refusal sends people
// looking for a way around the check rather than at the right field name.
const INSTEAD: Record<string, string> = {
  // The one that actually happened. It is a natural guess: every OTHER endpoint in
  // this API (/api/memories, /api/messages, /api/schedules) keys the agent as `agent`.
  agent: 'assignee',
  agent_id: 'assignee',
  // Route-owned, not card fields: moving has its own endpoint because it also fires
  // the dispatch/wake-up, which a plain field write would skip.
  sortOrder: 'sort_order',
  parentId: 'parent_id',
  dueDate: 'due_date',
}

export type KanbanPatchFieldCheck =
  | { ok: true }
  | { ok: false; rejected: string[]; message: string }

// Rejects the UNKNOWN rather than allow-listing at the call site: a field someone adds
// to the client tomorrow surfaces as a loud 400 instead of disappearing quietly.
export function checkKanbanPatchFields(fields: Record<string, unknown>): KanbanPatchFieldCheck {
  const allowed = KANBAN_PATCH_WRITABLE_FIELDS as readonly string[]
  const rejected = Object.keys(fields).filter((k) => !allowed.includes(k))
  if (rejected.length === 0) return { ok: true }

  const parts = rejected.map((k) => (INSTEAD[k] ? `${k} (használd helyette: ${INSTEAD[k]})` : k))
  return {
    ok: false,
    rejected,
    message: `Ismeretlen mező: ${parts.join(', ')}. Írható mezők: ${allowed.join(', ')}`,
  }
}

// ---------------------------------------------------------------------------------------
// PUT /api/kanban/labels/:id -- same rule, same shape, one module. Kept here rather than in
// a second file so there is ONE place that answers "which fields may this part of the kanban
// API write"; two files with the same rule in two shapes is what we are trying to avoid.
//
// The label route's exposure is NOT identical to the card route's, and the difference matters
// (measured 2026-08-28 while implementing this): the route destructures { name, color } and
// hands updateLabel() only those two, so an unknown key never reaches the {...row, ...fields}
// merge in db.ts. The card route passed the raw body straight through; this one does not.
//
// The SYMPTOM survives that difference in two forms, which is why this exists anyway:
//   1. A misspelled key (e.g. {"nev":"Sürgős"}) simply produces an EMPTY fields object. The
//      UPDATE still runs with the old values, sqlite still reports a changed row, and the
//      caller gets ok:true for a write that changed nothing. Same lie, one layer up.
//   2. An unknown COLOR was silently replaced with the first palette entry. You asked for
//      blue, you got whatever is first in the list, and the response said ok. A silent
//      substitution on a value is the same class as a silent drop on a key: the caller
//      believes something that is not true, and only a human looking at the board finds out.
export const LABEL_PUT_WRITABLE_FIELDS = ['name', 'color'] as const

export function checkLabelPutFields(fields: Record<string, unknown>): KanbanPatchFieldCheck {
  const allowed = LABEL_PUT_WRITABLE_FIELDS as readonly string[]
  const rejected = Object.keys(fields).filter((k) => !allowed.includes(k))
  if (rejected.length === 0) return { ok: true }
  return {
    ok: false,
    rejected,
    message: `Ismeretlen mező: ${rejected.join(', ')}. Írható mezők: ${allowed.join(', ')}`,
  }
}
