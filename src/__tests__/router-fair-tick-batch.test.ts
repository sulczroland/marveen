// Fairness contract for the per-tick batch selection in the message router.
//
// The per-tick cap used to be a plain slice() over a globally oldest-first
// list. That starves every other recipient the moment ONE agent's backlog
// reaches the cap: its messages fill all 25 slots, so an IDLE agent's message
// never enters the loop and is never delivered -- measured 2026-08-25, one
// agent held 32 pending while an idle agent waited 20+ minutes.
//
// These tests pin the two halves that matter: every recipient gets a slot, and
// order is still oldest-first WITHIN one recipient's own queue.

import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetPendingMessages = vi.fn()
const mockSessionExistsOnHost = vi.fn((..._a: unknown[]) => false)

vi.mock('../logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() },
}))

vi.mock('../config.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../config.js')>()),
  MAIN_AGENT_ID: 'orin',
  SUBAGENT_TELEGRAM_WAKE_ENABLED: false,
}))

vi.mock('../db.js', () => ({
  getPendingMessages: (toAgent?: string) => {
    if (toAgent) return []
    return mockGetPendingMessages()
  },
  markMessageDelivered: (..._a: unknown[]) => true,
  markMessageFailed: (..._a: unknown[]) => true,
  markMessageDone: (..._a: unknown[]) => true,
  createAgentMessage: (..._a: unknown[]) => ({ id: 999 }),
  stampMessageTrace: (..._a: unknown[]) => false,
  upsertOtelSpan: (..._a: unknown[]) => undefined,
  closeOtelSpan: (..._a: unknown[]) => false,
}))

vi.mock('../web/voice-directive.js', () => ({
  resolveAgentChannelStateDir: () => '/tmp/none',
}))

vi.mock('../web/agent-config.js', () => ({
  readAgentRemoteHost: () => null,
  readAgentVoiceConfig: () => ({ responseMode: 'text' }),
}))

vi.mock('../web/agent-process.js', () => ({
  agentSessionName: (name: string) => `agent-${name}`,
  isSessionReadyForPrompt: vi.fn(() => false),
  clearStaleParkedInput: vi.fn(() => false),
  sendPromptToSession: vi.fn(),
  sessionExistsOnHost: (...a: unknown[]) => mockSessionExistsOnHost(...a),
}))

vi.mock('../web/voice-modality.js', () => ({
  setLastInboundModality: vi.fn(),
}))

vi.mock('../web/main-agent.js', () => ({
  MAIN_CHANNELS_SESSION: 'orin-channels',
}))

vi.mock('../web/agent-message-wrap.js', () => ({
  classifyAgentMessage: () => ({ category: 'trusted-peer', safeFrom: 'orin' }),
  wrapAgentMessageForDelivery: () => ({ prefix: '', wrapped: '' }),
}))

import {
  runMessageRouterTick,
  selectFairTickBatch,
  MAX_MESSAGES_PER_TICK,
} from '../web/message-router.js'

type Pending = { id: number; from_agent: string; to_agent: string; content: string; created_at: number }

function pendingFor(to: string, count: number, startId: number): Pending[] {
  const nowSec = Math.floor(Date.now() / 1000)
  return Array.from({ length: count }, (_, i) => ({
    id: startId + i,
    from_agent: 'orin',
    to_agent: to,
    content: 'ping',
    created_at: nowSec,
  }))
}

describe('selectFairTickBatch', () => {
  it('gives a starving recipient a slot even when another fills the whole cap', () => {
    // 'busy' alone exceeds the cap; under the old slice() 'idle' never appeared.
    const queue = [...pendingFor('busy', 32, 1), ...pendingFor('idle', 2, 100)]

    const picked = selectFairTickBatch(queue as never, MAX_MESSAGES_PER_TICK)

    expect(picked.length).toBe(MAX_MESSAGES_PER_TICK)
    expect(picked.some((m) => m.to_agent === 'idle')).toBe(true)
  })

  it('keeps oldest-first order within one recipient queue', () => {
    const queue = [...pendingFor('busy', 30, 1), ...pendingFor('idle', 30, 100)]

    const picked = selectFairTickBatch(queue as never, MAX_MESSAGES_PER_TICK)

    const busyIds = picked.filter((m) => m.to_agent === 'busy').map((m) => m.id)
    expect(busyIds).toEqual([...busyIds].sort((a, b) => a - b))
    // Round-robin over two recipients splits the budget evenly.
    expect(busyIds.length).toBeGreaterThan(0)
    expect(picked.filter((m) => m.to_agent === 'idle').length).toBeGreaterThan(0)
  })

  it('returns the list untouched when the backlog is under the cap', () => {
    const queue = pendingFor('solo', 5, 1)

    expect(selectFairTickBatch(queue as never, MAX_MESSAGES_PER_TICK)).toBe(queue)
  })

  it('stops at the cap and never invents messages', () => {
    const queue = [...pendingFor('a', 40, 1), ...pendingFor('b', 40, 100), ...pendingFor('c', 40, 200)]

    const picked = selectFairTickBatch(queue as never, MAX_MESSAGES_PER_TICK)

    expect(picked.length).toBe(MAX_MESSAGES_PER_TICK)
    expect(new Set(picked.map((m) => m.id)).size).toBe(MAX_MESSAGES_PER_TICK)
  })
})

describe('router tick reaches every recipient', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockSessionExistsOnHost.mockReturnValue(false)
  })

  it('checks the idle recipient session even when a busy peer holds a full backlog', async () => {
    mockGetPendingMessages.mockReturnValue([
      ...pendingFor('busy', 32, 1),
      ...pendingFor('idle', 2, 100),
    ])

    await runMessageRouterTick()

    // One sessionExistsOnHost call per UNIQUE receiver in the tick. Two
    // recipients must be probed; the pre-fix code probed only 'busy'.
    const probed = mockSessionExistsOnHost.mock.calls.map((c) => c[1])
    expect(probed).toContain('agent-idle')
    expect(probed).toContain('agent-busy')
  })
})
