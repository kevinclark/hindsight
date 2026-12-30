/**
 * A past event as it looked at one moment, so the pit display can be tried in the shop: only the logs, marks and actual
 * times that existed then. Logs count from when they ended up on a laptop, taken as `LANDED` after the robot started them.
 */
import type { Session } from '../session/session.ts'
import type { MatchSummary } from '../session/summary.ts'
import { startOf, type ScheduledMatch } from '../tba/schedule.ts'
import type { HistoryEvent } from '../triage/history.ts'

/** Judgment: a match is under 3 minutes and the walk back and the pull take a few more. */
export const LANDED = 8 * 60e3

export interface Moment { at: number; label: string }

const landed = (m: MatchSummary): number | null => (m.playedAt === null ? null : m.playedAt + (m.onField ? LANDED : 2 * 60e3))

/** One moment as each log lands, in order. */
export function moments(session: Session, labelOf: (m: MatchSummary) => string): Moment[] {
  return [...session.matches, ...(session.pitRuns ?? [])]
    .flatMap((m) => { const at = landed(m); return at === null ? [] : [{ at, label: m.onField ? `after ${labelOf(m)}` : 'after a pit run' }] })
    .sort((a, b) => a.at - b.at)
}

export function asOf(t: number, from: { session: Session; history: HistoryEvent[]; schedule: ScheduledMatch[] | null }): { session: Session; history: HistoryEvent[]; schedule: ScheduledMatch[] | null } {
  const had = (m: MatchSummary) => { const at = landed(m); return at !== null && at <= t }
  return {
    session: { ...from.session, matches: from.session.matches.filter(had), pitRuns: from.session.pitRuns?.filter(had) },
    history: from.history.filter((e) => Date.parse(e.when) <= t),
    // Nexus's times are live ones, so a replay has none. A start is "actual" only once it has happened.
    schedule: from.schedule?.map((m) => { const start = m.actual ?? startOf(m); return { ...m, nexus: null, actual: start !== null && start <= t ? start : null } }) ?? null,
  }
}
