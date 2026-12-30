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
    const p = show([played(3, [{ key: 'power/brownout', evidence: { 'brownout onsets': 40 } }], { quiet: ['comms/loss'] })], { pit: [run] })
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
    expect(show(m, { history: [board(KICKER, 'priority', 'medium')] })).toMatchObject({ banner: 'checkFirst', cards: [{ state: 'check' }] })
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

describe('a part is never ok while something is open or nothing looked', () => {
  const tile = (p: ReturnType<typeof show>, area = 'Flywheel') => p.tiles.find((t) => t.area === area)
  const looked = { quiet: ['can/device-dropout'] }
  it('ok only when the last log let a check run on it', () => {
    expect(tile(show([played(3)]))!.state).toBe('noData')
    expect(tile(show([played(3, [], looked)]))!.state).toBe('ok')
  })
  it('a deferred red, and one not seen for many matches, stay small tiles', () => {
    const put = { ...board(KICKER, 'defer', 'x'), until: { kind: 'end-of-event' } } as HistoryEvent
    expect(tile(show([played(3, [loose], looked)], { history: [put] }))).toEqual({ area: 'Flywheel', state: 'older', from: 'later' })
    const long = [played(2, [loose]), ...[3, 4, 5, 6, 7].map((n) => played(n, [], { quiet: ['mech/pair-decoupled'] }))]
    expect(tile(show(long, { now: min(360) }))).toEqual({ area: 'Flywheel', state: 'older', from: 'Q2' })
  })
  it('one marked not a real problem is no sighting: the last real one counts', () => {
    const m = [played(2, [loose]), played(3, [loose], looked)]
    Object.assign(m[1].rules['mech/pair-decoupled'].findings[0], { wrongMark: { reason: 'test', when: '2099-03-05T00:00:00Z' } })
    expect(show(m)).toMatchObject({ banner: 'runCheck' })
    expect(tile(show(m))).toEqual({ area: 'Flywheel', state: 'older', from: 'Q2' })
  })
  it('devices that dropped together, and an alert about one, are one card; each part they touch is marked', () => {
    const names = ['Flywheel left', 'Flywheel right', 'Gyro']
    const m = played(3, [...names.map((n) => ({ key: `can/device-dropout · ${n}`, about: n })), { key: 'alerts/passthrough · Flywheel left Disconnected', about: 'Flywheel left Disconnected' }])
    const s = session([m])
    const b = buildBoard({ ...input(s), now: new Date(min(70)) })
    const members = b.rows.map((r) => r)
    const grouped = { ...members[0], group: { head: '3 CAN devices dropped together', parent: 'can/together', members, open: members } } as unknown as (typeof b.rows)[number]
    const p = pitState({ board: { ...b, rows: [grouped] }, session: s, schedule: SCHEDULE, profile, look: LOOK, now: min(70) })
    expect(p.cards).toMatchObject([{ area: 'CAN bus', state: 'fault', say: '3 CAN devices dropped together' }])
    expect(tile(p)).toMatchObject({ state: 'older', from: 'Q3' })
  })
  it('an alert goes to the part it names, and a second problem there is counted', () => {
    const p = show([played(3, [loose, { key: 'alerts/passthrough · Flywheel stuck', about: 'Flywheel stuck' }])])
    expect(p.cards).toMatchObject([{ area: 'Flywheel', more: 1 }])
  })
  it('a pit log moved in by hand, with no date, is not the last match', () => {
    const stray = { ...played(9, [], { onField: false }), playedAt: null }
    expect(show([played(3, [loose]), stray])).toMatchObject({ banner: 'notReady', cards: [{ from: 'Q3' }] })
  })
  it('a fault in a pit run before the first match shows', () => {
    expect(show([], { pit: [played(0, [loose], { onField: false, offsetMin: 5 })] })).toMatchObject({ banner: 'notReady', cards: [{ from: 'pit run' }] })
  })
  it('says what a camera did from the log itself, whatever the Board did with it', () => {
    const cam = (f: object[], over = {}) => show([played(3, f as never, over)], { history: [board('vision/stale · Front camera', 'priority', 'low')] }).cameras[0].line
    const stale = (n: number) => [{ key: 'vision/stale · Front camera', about: 'Front camera', evidence: { 'dropouts during the match': n, 'stale share of the match (%)': 20 } }]
    expect([cam(stale(1)), cam(stale(0)), cam([]), cam([], { quiet: ['vision/stale'] })]).toEqual(['dropped out in Q3', 'stale 20 % of Q3', 'not checked in Q3', 'no problem in Q3'])
  })
})

describe('the battery', () => {
  const on = (n: number, id: string, low: number) => { const m = played(n); m.batteryId = id; m.metrics = { belowHealthyVolts: low, belowHealthyAh: 5 } as never; return m }
  const used = [on(2, 'A', 0.1), on(3, 'B', 2.4), on(4, 'C', 0.2), on(5, 'D', 0.2)]
  it('suggests the longest rested one with no bad match, never the one in the robot', () => {
    expect(show(used, { now: min(300) }).battery).toMatchObject({ name: 'A', state: 'ok', chosen: false })
    expect(show([on(3, 'B', 2.4), on(4, 'C', 0.2)], { now: min(200) }).battery).toMatchObject({ name: null, state: 'noData' })
  })
  it('never suggests one that browned out, nor the one a pit run just used', () => {
    used[0].rules['power/brownout'] = { status: 'fired', findings: [] } as never
    expect(show(used, { now: min(300) }).battery.name).toBe('C')
    const run = { ...on(0, 'C', 0.1), onField: false, matchLabel: '', playedAt: min(290) }
    expect(show(used, { now: min(300), pit: [run] }).battery.name).toBe('D')
    delete used[0].rules['power/brownout']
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
    ['{"areas":[{"name":"Shooter"}]}', 'list of "parts"'], ['{"checks":{"loop/overrun":{"state":"check","say":5}}}', 'words in quotes'],
    ['{"layout":{"areas":["banner","match"]}}', 'needs "cards"'],
  ])('says what is wrong with %s', (text, words) => { expect(() => lookFrom(text)).toThrow(words) })
})
