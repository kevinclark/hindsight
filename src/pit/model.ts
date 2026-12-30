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
import { batteryTable } from '../session/batteries.ts'
import type { Session } from '../session/session.ts'
import type { MatchSummary, SummaryFinding } from '../session/summary.ts'
import type { ScheduledMatch } from '../tba/schedule.ts'
import type { BannerState, CardState, Look, Words } from './look.ts'

export interface PitCard { key: string; area: string; state: CardState; say: string; do: string; from: string }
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
  const lastIndex = session.matches.length - 1
  const wanted = (i: BoardIssue) => i.open && !i.grey && !i.awaitingClean && i.status !== 'deferred'
  const issues = board.rows.flatMap((r) => r.group?.open ?? [r]).filter(wanted)
  // Devices that dropped together are one event: one card in the group's words, and a small tile on each part it touched.
  const heads = new Map(board.rows.flatMap((r) => (r.group ? r.group.open.map((i) => [i, r.group!.head] as const) : [])))
  const areas = areasOf(profile, look)
  const shown = issues.flatMap((issue) => {
    const words = wordsFor(issue, look)
    return words.state === 'hide' ? [] : [{ issue, state: words.state, words, area: words.area ?? areaOf(issue, profile, look) }]
  })
  // One card per part, its worst issue. Seen in the last match or in a pit run since; else it is an older one.
  const byArea = new Map<string, PitCard>()
  const older = new Map<string, string>()
  for (const s of shown) {
    const seen = lastSeen(s.issue, session, last, !!s.words.matchesOnly)
    if (!seen) continue
    if (!seen.fresh) {
      if (s.issue.priority === 'red') older.set(s.area, seen.label)
      continue
    }
    const state: CardState = s.issue.status === 'check' ? 'fixed' : s.state
    const head = heads.get(s.issue)
    if (head) older.set(s.area, seen.label)
    const card: PitCard = head ? { key: head, area: FAMILY[s.issue.rule.split('/')[0]] ?? s.area, state, say: head, do: 'Check the wiring they share.', from: seen.label } : { key: s.issue.key, area: s.area, state, say: fill(s.words.say, s.issue, seen.finding), do: s.words.do ?? firstSentence(s.issue.nextStep), from: seen.label }
    const had = byArea.get(card.area)
    if (!had || RANK[state] < RANK[had.state]) byArea.set(card.area, card)
  }
  const cards = [...byArea.values()].sort((a, b) => RANK[a.state] - RANK[b.state])
  const names = [...new Set([...areas, ...older.keys()])].filter((a) => !byArea.has(a))
  const tiles = names.map((area): PitTile => (last === null ? { area, state: 'noData', from: null } : older.has(area) ? { area, state: 'older', from: older.get(area)! } : { area, state: 'ok', from: null }))
  const count = (s: CardState) => cards.filter((c) => c.state === s).length
  const counts = { fault: count('fault'), check: count('check'), software: count('software'), fixed: count('fixed'), ok: tiles.filter((t) => t.state === 'ok').length, older: tiles.filter((t) => t.state === 'older').length }
  const next = input.schedule ? upcoming(input.schedule, now, board.tl.nextPos) : null
  return {
    now, replay: !!input.replay, last, missing: missingLog(input),
    banner: last === null ? 'noData' : counts.fault ? 'notReady' : counts.check || counts.fixed ? 'checkFirst' : 'runCheck',
    next: next ? { label: next.label, startsAt: next.startsAt, queueAt: next.nexus?.queue ?? null, status: next.nexus?.status ?? null } : board.tl.next ? { label: board.tl.next.label, startsAt: board.tl.next.startsAt, queueAt: null, status: null } : null,
    battery: batteryFor(input), cameras: camerasOf(profile, shown.map((s) => s.issue), lastIndex, last), cards, tiles, counts, open: board.rows.length,
  }
}

/** What look.ts says about an issue; a priority a person set on the Board wins. */
function wordsFor(issue: BoardIssue, look: Look): Words {
  const narrow = Object.keys(look.checks).find((k) => k.startsWith(`${issue.rule} · `) && (issue.about ?? '').toLowerCase().includes(k.split(' · ')[1].toLowerCase()))
  const listed: Words = look.checks[narrow ?? issue.rule] ?? { state: issue.priority === 'red' ? 'fault' : 'hide' }
  if (issue.prioritySet && issue.priority === 'low') return { ...listed, state: 'hide' }
  if (issue.prioritySet && issue.priority === 'red') return { ...listed, state: 'fault' }
  // An alert the Board does not call red says nothing worth reading across a pit.
  return issue.rule === 'alerts/passthrough' && issue.priority !== 'red' ? { ...listed, state: 'hide' } : listed
}

interface Seen { label: string; fresh: boolean; finding: SummaryFinding | undefined }
/** Its latest sighting and that log's own finding; fresh when it is the last match or a pit run since. Null: only in pit runs, which this check leaves out. */
function lastSeen(issue: BoardIssue, session: PitInput['session'], last: string | null, matchesOnly: boolean): Seen | null {
  const findingIn = (m: MatchSummary | undefined) => m?.rules[issue.rule]?.findings.find((f) => f.key === issue.key)
  const lastAt = session.matches.at(-1)?.playedAt ?? -Infinity
  const match = issue.firedIn.at(-1)
  const inLast = match !== undefined && match === session.matches.length - 1
  const pit = matchesOnly ? undefined : (session.pitRuns ?? []).filter((p) => (p.playedAt ?? -Infinity) > lastAt && findingIn(p) && findingIn(p)!.severity !== 'info').at(-1)
  if (pit) return { label: 'pit run', fresh: true, finding: findingIn(pit) }
  if (match !== undefined) return { label: inLast ? last! : issue.sightings.filter((s) => s.kind === 'match').at(-1)!.label, fresh: inLast, finding: findingIn(session.matches[match]) }
  return matchesOnly ? null : { label: 'pit run', fresh: false, finding: undefined }
}

const joined = (part: string, look: Look): string | null => look.areas.find((a) => a.parts.some((p) => part.toLowerCase().startsWith(p.toLowerCase())))?.name ?? null

/** Every tile the robot has: its profile's parts, joined as look.ts says, then the general ones. */
function areasOf(profile: RobotProfile | undefined, look: Look): string[] {
  const parts = (profile?.motorGroups ?? []).map((g) => joined(g.name, look) ?? g.name)
  return [...new Set([...parts, ...(profile?.cameras.length ? ['Vision'] : []), ...GENERAL])]
}
function areaOf(issue: BoardIssue, profile: RobotProfile | undefined, look: Look): string {
  const about = issue.about ?? ''
  if (profile?.cameras.some((c) => about.includes(c.name))) return 'Vision'
  if (issue.byProfile) return joined(issue.mechanism, look) ?? issue.mechanism
  return FAMILY[issue.rule.split('/')[0]] ?? 'Code'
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
  const last = session.matches.at(-1)
  // A log is dated by when its match began on the robot's clock, which can be a little before the schedule's own.
  const in_ = (last?.playedAt ?? -Infinity) > at - 10 * 60e3 || (played.level === 'qm' && (board.tl.last?.qual ?? -1) >= played.number)
  return in_ ? null : played.level === 'qm' ? `Q${played.number}` : 'the last match'
}

/**
 * The battery for the next match: the one a person chose, else the one rested longest that never fell far below a healthy
 * battery. A battery with a bad match is never suggested, and a chosen one is said to be bad, never swapped for another.
 */
function batteryFor({ session, battery, typedBatteries }: PitInput): PitBattery {
  const { rows } = batteryTable(session.matches, typedBatteries)
  const lastUsed = (r: (typeof rows)[number]) => Math.max(...r.matches.map((m) => m.summary.playedAt ?? -Infinity))
  const picked = battery?.trim() || null
  const inRobot = [...rows].sort((a, b) => lastUsed(b) - lastUsed(a))[0]
  const rested = [...rows].filter((r) => r.pastCount === 0 && r !== inRobot).sort((a, b) => lastUsed(a) - lastUsed(b))[0]
  const row = picked ? rows.find((r) => r.battery === picked) : rested
  if (!row) return picked ? { name: picked, state: 'noData', line: 'No match on record', chosen: true } : { name: null, state: 'noData', line: rows.length ? 'No rested battery on record' : 'No battery names in the logs', chosen: false }
  const when = `Last played ${row.matches.at(-1)!.label}. Check its charge.`
  if (row.pastCount) return { name: row.battery, state: 'check', line: `Fell ${row.worst!.volts!.toFixed(1)} V low in ${row.worst!.label}`, chosen: !!picked }
  return { name: row.battery, state: row.measured ? 'ok' : 'noData', line: when, chosen: !!picked }
}

function camerasOf(profile: RobotProfile | undefined, issues: BoardIssue[], lastIndex: number, last: string | null): PitState['cameras'] {
  return (profile?.cameras ?? []).map((c) => {
    const out = issues.some((i) => (i.about ?? '').includes(c.name) && i.firedIn.includes(lastIndex))
    return { name: c.name.replaceAll('_', ' '), line: last === null ? 'no log yet' : out ? `dropped out in ${last}` : `no drop-outs in ${last}` }
  })
}
