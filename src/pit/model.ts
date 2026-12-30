/**
 * The pit display's model: the team's board, rolled up to one banner and one state per part of the robot, for people
 * standing at the robot who will never touch the laptop. Pure: the board, the session, the schedule and `now` come in.
 *
 * It judges nothing itself. What is open, and how serious, is the Board's; which colour and words that gets is look.ts.
 * It shows what the last match (and any pit run since) showed. It never says "ready": that needs the robot on and checked,
 * and this reads only logs. A red still open from an earlier match is a small tile with that match on it, never "OK".
 */
import type { Board, BoardIssue } from '../board/model.ts'
import { startedAt, upcoming } from '../now/now.ts'
import type { RobotProfile } from '../profiles/types.ts'
import { batteryTable, type BatteryRow } from '../session/batteries.ts'
import type { Session } from '../session/session.ts'
import type { MatchSummary, SummaryFinding } from '../session/summary.ts'
import { trendLabel } from '../session/trends.ts'
import type { ScheduledMatch } from '../tba/schedule.ts'
import type { BannerState, CardState, Look, Words } from './look.ts'

export interface PitCard { key: string; area: string; state: CardState; say: string; do: string; from: string; /** Other problems on the same part with something else to do. */ more: number }
export interface PitTile { area: string; state: 'ok' | 'older' | 'noData'; from: string | null }
export interface PitBattery { name: string | null; state: 'ok' | 'check' | 'noData'; line: string; chosen: boolean }
export interface PitState {
  /** The moment shown (ms): the laptop's clock, or the replayed one. */
  now: number
  replay: boolean
  banner: BannerState
  last: string | null
  /** The match whose log is still on the robot: played after the last log here. */
  missing: string | null
  next: { label: string; startsAt: number | null; queueAt: number | null; status: string | null } | null
  battery: PitBattery
  cameras: { name: string; line: string }[]
  cards: PitCard[]
  tiles: PitTile[]
  counts: Record<CardState | 'ok' | 'older', number>
  /** Open rows on the Board. */
  open: number
}

export interface PitInput {
  board: Pick<Board, 'rows' | 'tl'>
  session: Pick<Session, 'matches' | 'pitRuns'>
  schedule: readonly ScheduledMatch[] | null
  profile: RobotProfile | undefined
  look: Look
  now: number
  replay?: boolean
  /** The battery a person said goes in next. */
  battery?: string | null
  typedBatteries?: Record<string, string>
}

const RANK: Record<CardState, number> = { fault: 0, check: 1, fixed: 2, software: 3 }
const GENERAL = ['Power', 'CAN bus', 'Comms', 'Code']
/** The general tile for a rule that names no part: its family. */
const FAMILY: Record<string, string> = { power: 'Power', battery: 'Power', can: 'CAN bus', comms: 'Comms', vision: 'Vision' }

export function pitState(input: PitInput): PitState {
  const { board, session, look, profile, now } = input
  const last = board.tl.last?.label ?? null
  // The last match on the field: a pit log moved into the event by hand, or one with no date, sorts after it.
  const lastIndex = session.matches.indexOf(lastOnField(session)!)
  // One card per part: its worst problem, and how many others there ask for something else to be done.
  const byArea = new Map<string, PitCard[]>()
  const older = new Map<string, string>()
  const add = (card: PitCard) => byArea.set(card.area, [...(byArea.get(card.area) ?? []), card])
  const cardFor = (issue: BoardIssue): PitCard | null => {
    const words = wordsFor(issue, look)
    const area = words.area ?? areaOf(issue, profile, look)
    const seen = lastSeen(issue, session, lastIndex, last, !!words.matchesOnly)
    if (!seen) return null
    // Put off, not seen lately, or left off the display: a red is still open, so its part never reads ok.
    if (!seen.fresh || words.state === 'hide' || issue.status === 'deferred' || issue.grey || issue.awaitingClean) {
      if (issue.priority === 'red') older.set(area, issue.status === 'deferred' ? 'later' : seen.label)
      return null
    }
    return { key: issue.key, area, state: issue.status === 'check' ? 'fixed' : words.state, say: fill(words.say, issue, seen.finding), do: words.do ?? firstSentence(issue.nextStep), from: seen.label, more: 0 }
  }
  for (const row of board.rows) {
    if (!row.group) { const card = row.open ? cardFor(row) : null; if (card) add(card); continue }
    // Devices that dropped together are one event: one card in the group's words, and a small tile on each part it touched.
    const cards = row.group.open.flatMap((i) => cardFor(i) ?? []).sort(worstFirst)
    if (!cards.length) continue
    for (const c of cards) older.set(c.area, c.from)
    add({ ...cards[0], key: row.group.head, area: FAMILY[family(row.group.members[0].rule)] ?? 'Code', say: row.group.head, do: 'Check the wiring they share.' })
  }
  const cards = [...byArea.values()].map((all) => {
    const [worst] = all.sort(worstFirst)
    return { ...worst, more: new Set(all.map((c) => c.do)).size - 1 }
  }).sort(worstFirst)
  const names = [...new Set([...areasOf(profile, look), ...older.keys()])].filter((a) => !byArea.has(a))
  const tiles = names.map((area): PitTile => {
    if (older.has(area)) return { area, state: 'older', from: older.get(area)! }
    return { area, state: checked(area, session.matches[lastIndex]) ? 'ok' : 'noData', from: null }
  })
  const count = (s: CardState) => cards.filter((c) => c.state === s).length
  const counts = { fault: count('fault'), check: count('check'), software: count('software'), fixed: count('fixed'), ok: tiles.filter((t) => t.state === 'ok').length, older: tiles.filter((t) => t.state === 'older').length }
  const next = input.schedule ? upcoming(input.schedule, now, board.tl.nextPos) : null
  return {
    now, replay: !!input.replay, last, missing: missingLog(input),
    banner: counts.fault ? 'notReady' : counts.check || counts.fixed ? 'checkFirst' : last === null ? 'noData' : 'runCheck',
    next: next ? { label: next.label, startsAt: next.startsAt, queueAt: next.nexus?.queue ?? null, status: next.nexus?.status ?? null } : board.tl.next ? { label: board.tl.next.label, startsAt: board.tl.next.startsAt, queueAt: null, status: null } : null,
    battery: batteryFor(input), cameras: camerasOf(profile, session.matches[lastIndex], last), cards, tiles, counts, open: board.rows.length,
  }
}
const worstFirst = (a: PitCard, b: PitCard) => RANK[a.state] - RANK[b.state]
const lastOnField = (session: PitInput['session']) => session.matches.filter((m) => m.onField && m.playedAt !== null).at(-1)
const family = (rule: string) => rule.split('/')[0]

/** Whether the last match's log let any check of this kind run: a tile is ok only when something looked. */
function checked(area: string, last: MatchSummary | undefined): boolean {
  const kinds = Object.keys(FAMILY).filter((f) => FAMILY[f] === area)
  const own = area === 'Code' ? ['loop', 'auto', 'build', 'alerts'] : kinds.length ? kinds : ['can', 'mech']
  return Object.entries(last?.rules ?? {}).some(([rule, r]) => own.includes(family(rule)) && r.status !== 'not checked')
}

/** What look.ts says about an issue; a priority a person set on the Board wins. */
function wordsFor(issue: BoardIssue, look: Look): Words {
  const narrow = Object.keys(look.checks).find((k) => k.startsWith(`${issue.rule} · `) && (issue.about ?? '').toLowerCase().includes(k.split(' · ')[1].toLowerCase()))
  const listed: Words = look.checks[narrow ?? issue.rule] ?? { state: issue.priority === 'red' ? 'fault' : 'hide' }
  if (issue.prioritySet && issue.priority === 'low') return { ...listed, state: 'hide' }
  if (issue.prioritySet && issue.priority === 'red') return { ...listed, state: 'fault' }
  if (issue.prioritySet && listed.state === 'fault') return { ...listed, state: 'check' }
  // An alert the Board does not call red says nothing worth reading across a pit.
  return issue.rule === 'alerts/passthrough' && issue.priority !== 'red' ? { ...listed, state: 'hide' } : listed
}

interface Seen { label: string; fresh: boolean; finding: SummaryFinding | undefined }
/** Its latest sighting and that log's own finding; fresh when it is the last match or a pit run since. One marked "not a real problem" is no sighting. Null: none left. */
function lastSeen(issue: BoardIssue, session: PitInput['session'], lastIndex: number, last: string | null, matchesOnly: boolean): Seen | null {
  const findingIn = (m: MatchSummary | undefined) => m?.rules[issue.rule]?.findings.find((f) => f.key === issue.key && f.severity !== 'info' && !f.wrongMark)
  const lastAt = session.matches[lastIndex]?.playedAt ?? -Infinity
  const pits = matchesOnly ? [] : (session.pitRuns ?? []).filter(findingIn)
  const pit = pits.filter((p) => (p.playedAt ?? -Infinity) > lastAt).at(-1)
  if (pit) return { label: 'pit run', fresh: true, finding: findingIn(pit) }
  const match = issue.firedIn.filter((i) => findingIn(session.matches[i])).at(-1)
  if (match !== undefined) return { label: match === lastIndex ? last! : trendLabel(session.matches[match], match), fresh: match === lastIndex, finding: findingIn(session.matches[match]) }
  return pits.length ? { label: 'pit run', fresh: false, finding: undefined } : null
}

const joined = (part: string, look: Look): string | null => look.areas.find((a) => a.parts.some((p) => part.toLowerCase().startsWith(p.toLowerCase())))?.name ?? null

/** Every tile the robot has: its profile's parts, joined as look.ts says, then the general ones. */
function areasOf(profile: RobotProfile | undefined, look: Look): string[] {
  const parts = (profile?.motorGroups ?? []).map((g) => joined(g.name, look) ?? g.name)
  return [...new Set([...parts, ...(profile?.cameras.length ? ['Vision'] : []), ...GENERAL])]
}
function areaOf(issue: BoardIssue, profile: RobotProfile | undefined, look: Look): string {
  if (issue.byProfile && !profile?.cameras.some((c) => c.name === issue.mechanism)) return joined(issue.mechanism, look) ?? issue.mechanism
  // An alert names its part in the robot code's own words: "Flywheel Follower Disconnected".
  const about = (issue.about ?? '').toLowerCase()
  const named = (name: string) => about.includes(name.toLowerCase())
  if (profile?.cameras.some((c) => named(c.name))) return 'Vision'
  const part = profile?.motorGroups.find((g) => named(g.name) || g.motors.some((m) => named(m.name)))
  if (part) return joined(part.name, look) ?? part.name
  return FAMILY[family(issue.rule)] ?? 'Code'
}

/** The words with {name} and {evidence label} filled in; a label that log's finding lacks leaves the check's own title. */
export function fill(say: string | undefined, issue: Pick<BoardIssue, 'about' | 'ruleTitle'>, finding: Pick<SummaryFinding, 'evidence'> | undefined): string {
  if (!say) return issue.ruleTitle
  let lost = false
  const text = say.replace(/\{([^}]+)\}/g, (_, label: string) => {
    const value = label === 'name' ? issue.about : finding?.evidence[label]
    if (value === undefined || value === null) lost = true
    return String(value ?? '').replaceAll('_', ' ')
  })
  return lost ? issue.ruleTitle : text.replace(/\b1 times\b/, 'once').replace(/\b2 times\b/, 'twice')
}
const firstSentence = (s: string): string => /^.*?[.](?=\s|$)/.exec(s)?.[0] ?? s

/** The team's latest match that has started, when its log is not the last one here: what is shown is out of date. */
function missingLog({ board, schedule, now, session }: PitInput): string | null {
  if (!schedule) return null
  const played = schedule.filter((m) => startedAt(m, schedule, now) !== null).at(-1)
  if (!played) return null
  const at = startedAt(played, schedule, now)!
  const last = lastOnField(session)
  // A log is dated by when its match began on the robot's clock, which can be a little before the schedule's own.
  const in_ = (last?.playedAt ?? -Infinity) > at - 10 * 60e3 || (played.level === 'qm' && (board.tl.last?.qual ?? -1) >= played.number)
  return in_ ? null : played.level === 'qm' ? `Q${played.number}` : 'the last match'
}

/**
 * The battery for the next match: the one a person chose, else the one rested longest that neither browned out nor fell far
 * below a healthy battery. A bad one is never suggested, and a chosen one is said to be bad, never swapped for another.
 */
function batteryFor({ session, battery, typedBatteries }: PitInput): PitBattery {
  const { rows } = batteryTable(session.matches, typedBatteries)
  // A pit run uses a battery too.
  const lastUsed = new Map(batteryTable([...session.matches, ...(session.pitRuns ?? [])], typedBatteries).rows.map((r) => [r.battery, Math.max(...r.matches.map((m) => m.summary.playedAt ?? -Infinity))]))
  const inRobot = [...lastUsed].sort((a, b) => b[1] - a[1])[0]?.[0]
  const brownedOut = (r: BatteryRow) => r.matches.filter((m) => m.summary.rules['power/brownout']?.status === 'fired').at(-1)
  const rested = rows.filter((r) => r.pastCount === 0 && !brownedOut(r) && r.battery !== inRobot).sort((a, b) => lastUsed.get(a.battery)! - lastUsed.get(b.battery)!)[0]
  const picked = battery?.trim() || null
  const row = picked ? rows.find((r) => r.battery === picked) : rested
  if (!row) return picked ? { name: picked, state: 'noData', line: 'No match on record', chosen: true } : { name: null, state: 'noData', line: rows.length ? 'None rested with a clean record' : 'No battery names in the logs', chosen: false }
  const is = (state: PitBattery['state'], line: string): PitBattery => ({ name: row.battery, state, line, chosen: !!picked })
  if (row.pastCount) return is('check', `Fell ${row.worst!.volts!.toFixed(1)} V low in ${row.worst!.label}`)
  const bad = brownedOut(row)
  if (bad) return is('check', `Browned out in ${bad.label}`)
  // Judged over all the charge it gave, every time; else its record says nothing either way.
  const judged = row.matches.every((m) => m.volts !== null && !m.partly)
  return is(judged ? 'ok' : 'noData', `Last played ${row.matches.at(-1)!.label}. Check its charge.`)
}

/** Each camera in the last match, from that log's own checks, whatever the Board or the look did with the finding. */
function camerasOf(profile: RobotProfile | undefined, m: MatchSummary | undefined, last: string | null): PitState['cameras'] {
  const line = (name: string): string => {
    if (!m) return 'no log yet'
    const check = m.rules['vision/stale']
    const stale = check?.findings.find((f) => f.about === name && f.severity !== 'info')
    if (Number(stale?.evidence['dropouts during the match']) > 0) return `dropped out in ${last}`
    if (stale) return `stale ${stale.evidence['stale share of the match (%)'] ?? 'part'} % of ${last}`
    if (m.rules['alerts/passthrough']?.findings.some((f) => f.severity !== 'info' && f.about?.includes(name))) return `raised an alert in ${last}`
    return !check || check.status === 'not checked' ? `not checked in ${last}` : `no problem in ${last}`
  }
  return (profile?.cameras ?? []).map((c) => ({ name: c.name.replaceAll('_', ' '), line: line(c.name) }))
}
