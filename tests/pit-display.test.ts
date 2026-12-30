// The pit display (ADR 16): the board rolled up to one banner and one state per part, a past event replayed, and the look a
// person can change. Everything here is invented: event TEST, robot "Test robot", a made-up schedule.
import { describe, expect, it } from 'vitest'
import { buildBoard } from '../src/board/model.ts'
import { LOOK, lookFrom, type Look } from '../src/pit/look.ts'
import { fill, pitState, type PitInput } from '../src/pit/model.ts'
import { asOf, LANDED, moments } from '../src/pit/replay.ts'
import { RULES } from '../src/rules/index.ts'
import type { MatchSummary } from '../src/session/summary.ts'
import type { HistoryEvent } from '../src/triage/history.ts'
import { BASE, SCHEDULE, input, match, profile, ROBOT, session } from './helpers/board-scene.ts'

const min = (m: number) => BASE + m * 60e3
const KICKER = 'mech/pair-decoupled · Flywheel'
/** A match whose findings name a part, as a real one's do. */
function played(n: number, fires: { key: string; about?: string; severity?: 'error' | 'warning'; evidence?: Record<string, unknown> }[] = [], over: Parameters<typeof match>[1] = {}): MatchSummary {
  const m = match(n, { ...over, fires })
  for (const f of fires) Object.assign(m.rules[f.key.split(' · ')[0]].findings.find((x) => x.key === f.key)!, { about: f.about ?? null, evidence: f.evidence ?? {} })
  return m
}
function show(matches: MatchSummary[], over: Partial<PitInput> & { pit?: MatchSummary[]; history?: HistoryEvent[] } = {}) {
  const s = session(matches, over.pit)
  const now = over.now ?? min(70)
  const board = buildBoard({ ...input(s, over.history ?? []), now: new Date(now) })
  return pitState({ board, session: s, schedule: SCHEDULE, profile, look: LOOK, now, ...over })
}
const board = (key: string, op: string, value: string): HistoryEvent => ({ type: 'board', v: 1, key, robot: ROBOT, op, value, by: { role: 'pit', device: 'aaaa0000' }, when: new Date(min(65)).toISOString(), seq: 1, event: 'TEST' }) as unknown as HistoryEvent
const loose = { key: KICKER, about: 'Flywheel' }

describe('the banner', () => {
  it('a fault from the last match: NOT READY, and its part is a card, not a tile', () => {
    const p = show([played(2), played(3, [loose])])
    expect(p.banner).toBe('notReady')
    expect(p.cards).toMatchObject([{ area: 'Flywheel', state: 'fault', say: 'Flywheel motors came apart', from: 'Q3' }])
    expect(p.tiles.map((t) => t.area)).not.toContain('Flywheel')
  })
  it('a check only: CHECK FIRST; software only, or nothing: RUN ROBOT CHECK, never ready', () => {
    expect(show([played(3, [{ key: 'power/brownout', evidence: { 'brownout onsets': 3 } }])]).banner).toBe('checkFirst')
    expect(show([played(3, [{ key: 'vision/stale · Front camera', about: 'Front camera', severity: 'warning' }])]).banner).toBe('runCheck')
    expect(show([played(3)]).banner).toBe('runCheck')
    expect(Object.keys(LOOK.words.banner)).not.toContain('ready')
  })
  it('no log yet: says so, and no part reads ok', () => {
    const p = show([])
    expect(p.banner).toBe('noData')
    expect(new Set(p.tiles.map((t) => t.state))).toEqual(new Set(['noData']))
  })
  it('names the match whose log is not in yet', () => {
    const later = SCHEDULE.map((m) => (m.number <= 4 && m.level === 'qm' ? { ...m, actual: m.scheduled } : m))
    expect(show([played(2), played(3)], { schedule: later, now: min(200) }).missing).toBe('Q4')
    expect(show([played(2), played(3), played(4)], { schedule: later, now: min(200) }).missing).toBeNull()
  })
})

describe('what becomes a card', () => {
  it('a red from an earlier match is a small tile with that match on it, never ok', () => {
    const p = show([played(2, [loose]), played(3)])
    expect(p.banner).toBe('runCheck')
    expect(p.tiles.find((t) => t.area === 'Flywheel')).toEqual({ area: 'Flywheel', state: 'older', from: 'Q2' })
  })
  it('a pit run since the last match counts, in its own numbers; lost comms in one does not', () => {
    const run = played(0, [{ key: 'power/brownout', evidence: { 'brownout onsets': 5 } }, { key: 'comms/loss', evidence: { losses: 1 } }], { onField: false, offsetMin: 65 })
    const p = show([played(3, [{ key: 'power/brownout', evidence: { 'brownout onsets': 40 } }])], { pit: [run] })
    expect(p.cards).toMatchObject([{ area: 'Power', say: 'Browned out 5 times', from: 'pit run' }])
    expect(p.tiles.find((t) => t.area === 'Comms')!.state).toBe('ok')
  })
  it('an unlisted check shows only when the Board has it red', () => {
    expect(show([played(3, [{ key: 'mech/stuck-state · Arm', about: 'Arm' }])]).cards).toMatchObject([{ area: 'Arm', state: 'fault' }])
    expect(show([played(3, [{ key: 'loop/overrun', severity: 'warning' }])]).cards).toEqual([])
  })
  it('what a person did on the Board wins: low hides it, fixed asks for a check, high makes it a fault', () => {
    const m = [played(3, [loose])]
    expect(show(m, { history: [board(KICKER, 'priority', 'low')] }).cards).toEqual([])
    expect(show(m, { history: [board(KICKER, 'status', 'check')] })).toMatchObject({ banner: 'checkFirst', cards: [{ state: 'fixed' }] })
    expect(show([played(3, [{ key: 'power/brownout' }])], { history: [board('power/brownout', 'priority', 'high')] }).banner).toBe('notReady')
  })
  it('one card per part, the worst first', () => {
    const p = show([played(3, [{ key: 'power/brownout' }, { key: 'vision/stale · Front camera', about: 'Front camera' }, loose])])
    expect(p.cards.map((c) => c.state)).toEqual(['fault', 'check', 'software'])
  })
  it('fills {name} and evidence labels, and falls back to the check\'s title when one is missing', () => {
    const issue = { about: 'Back_Left', ruleTitle: 'Camera stale' }
    expect(fill('{name} out {n} times', issue, { evidence: { n: 2 } })).toBe('Back Left out twice')
    expect(fill('{name} out {n} times', issue, { evidence: {} })).toBe('Camera stale')
  })
})

describe('the battery', () => {
  const on = (n: number, id: string, low: number) => { const m = played(n); m.batteryId = id; m.metrics = { belowHealthyVolts: low, belowHealthyAh: 5 } as never; return m }
  const used = [on(2, 'A', 0.1), on(3, 'B', 2.4), on(4, 'C', 0.2), on(5, 'D', 0.2)]
  it('suggests the longest rested one with no bad match, never the one in the robot', () => {
    expect(show(used, { now: min(300) }).battery).toMatchObject({ name: 'A', state: 'ok', chosen: false })
    expect(show([on(3, 'B', 2.4), on(4, 'C', 0.2)], { now: min(200) }).battery).toMatchObject({ name: null, state: 'noData' })
  })
  it('a chosen bad one is kept, and said to be bad', () => {
    expect(show(used, { now: min(300), battery: 'B' }).battery).toMatchObject({ name: 'B', state: 'check', line: 'Fell 2.4 V low in Q3', chosen: true })
  })
})

describe('replay', () => {
  const s = session([played(2), played(3, [loose])], [played(0, [], { onField: false, offsetMin: 75 })])
  it('steps through the logs in the order they landed', () => {
    expect(moments(s, (m) => m.matchLabel).map((m) => m.label)).toEqual(['after Qualification 2', 'after Qualification 3', 'after a pit run'])
  })
  it('knows only what had happened: no later log, mark, actual time or Nexus time', () => {
    const history = [board(KICKER, 'priority', 'low')]
    const schedule = SCHEDULE.map((m) => ({ ...m, actual: m.scheduled, nexus: { queue: 1, start: 1, status: null } }))
    const then = asOf(min(40) + LANDED, { session: s, history, schedule })
    expect([then.session.matches.length, then.session.pitRuns!.length, then.history.length]).toEqual([1, 0, 0])
    expect(then.schedule!.filter((m) => m.actual !== null).map((m) => m.number)).toEqual([2])
    expect(then.schedule!.every((m) => !m.nexus)).toBe(true)
    expect(asOf(min(90), { session: s, history, schedule }).history).toHaveLength(1)
  })
})

describe('changing the look', () => {
  it('names only checks Hindsight has', () => {
    const ids = new Set(RULES.map((r) => r.id))
    const named = Object.keys(LOOK.checks).map((k) => k.split(' · ')[0])
    expect(named.length).toBeGreaterThan(5)
    expect(named.filter((k) => !ids.has(k))).toEqual([])
  })
  it('puts a person\'s changes on top and leaves the rest', () => {
    const look: Look = lookFrom('{"colors":{"fault":{"edge":"#ff0000"}},"checks":{"power/brownout":{"state":"fault"},"loop/overrun":{"state":"check","say":"Slow loops"}}}')
    expect(look.colors.fault).toEqual({ ...LOOK.colors.fault, edge: '#ff0000' })
    expect(show([played(3, [{ key: 'power/brownout' }])], { look }).banner).toBe('notReady')
    expect(show([played(3, [{ key: 'loop/overrun', severity: 'warning' }])], { look }).cards).toMatchObject([{ say: 'Slow loops', state: 'check' }])
    expect(lookFrom('')).toBe(LOOK)
  })
  it.each([
    ['{"colors":', 'Not finished yet'], ['{"colours":{}}', 'look has nothing called "colours"'], ['{"size":{"banner":"big"}}', 'look.size.banner should be a number'],
    ['{"checks":{"power/brownout":{"state":"red"}}}', 'should be one of'], ['{"layout":{"areas":["banner banner","cards"]}}', 'same number of words'], ['{"layout":{"areas":["banner cards bannner"]}}', 'is not a panel'],
    ['{"layout":{"areas":["banner","match"]}}', 'needs "cards"'],
  ])('says what is wrong with %s', (text, words) => { expect(() => lookFrom(text)).toThrow(words) })
})
