/**
 * How the pit display looks and what it says: THE FILE TO EDIT. Nothing here is logic, so a change here can't break a rule.
 *
 * Try a change without building anything: Tools > Pit display > "Change the look", edit the text, and the display
 * follows as you type. Then copy what you settled on into this file. docs/pit-display.md has recipes.
 */
export type CardState = 'fault' | 'check' | 'software' | 'fixed'
export type BannerState = 'notReady' | 'checkFirst' | 'runCheck' | 'noData'

export interface Words {
  /** Which card colour. 'hide' leaves it off the display (it stays on the Board and in the count at the bottom). */
  state: CardState | 'hide'
  /** The big line. {name} is the part the finding names; any other {…} is one of the finding's evidence labels, as Match review lists them. */
  say?: string
  /** The one thing to do. Left out: the check's own next step, up to its first full stop. */
  do?: string
  /** Put it on this tile whatever part it names. */
  area?: string
  /** Leave out what pit runs show (pulling the cable in the pit looks like lost comms). */
  matchesOnly?: boolean
}

export const LOOK = {
  colors: {
    background: '#0d1014', panel: '#181d24', text: '#ffffff', quietText: '#c9cfd8',
    /** On the cards and tiles, which have fills of their own. */
    cardText: '#ffffff', cardQuietText: '#c9cfd8',
    /** `edge`: the bar. `word`: the icon and state word. `fill`: behind them. */
    fault: { edge: '#ff5a4d', word: '#ffa79f', fill: '#5a1512' },
    check: { edge: '#ffb02e', word: '#ffb02e', fill: '#4a3208' },
    software: { edge: '#6db1ff', word: '#a5d0ff', fill: '#123a6b' },
    fixed: { edge: '#4cc36f', word: '#4cc36f', fill: '#1b3324' },
    ok: { edge: '#4cc36f', word: '#4cc36f', fill: '#13281a' },
    older: { edge: '#ffb02e', word: '#ffb02e', fill: '#2b2410' },
    noData: { edge: '#a9b0ba', word: '#a9b0ba', fill: '#1f242b' },
    banner: {
      notReady: { fill: '#c9281c', text: '#ffffff' },
      checkFirst: { fill: '#f5a21a', text: '#17130a' },
      runCheck: { fill: '#4a525e', text: '#ffffff' },
      noData: { fill: '#30363f', text: '#ffffff' },
    },
  },
  /** Every state has a shape and a word as well as a colour (WCAG 1.4.1). */
  words: {
    fault: '✕ FAULT', check: '▲ CHECK', software: '◆ SOFTWARE', fixed: '✓ FIXED? CHECK',
    ok: '✓', older: '▲', noData: '–',
    banner: { notReady: '✕ NOT READY', checkFirst: '▲ CHECK FIRST', runCheck: '– RUN ROBOT CHECK', noData: '– NO MATCH LOG YET' },
  },
  /** Sizes in pixels on a 1920 x 1080 screen; the whole picture scales to the monitor. */
  size: {
    banner: 100, bannerSide: 46, matchName: 116, matchTime: 52, battery: 72, cardName: 56, cardState: 46, cardSay: 42, cardDo: 36, tile: 37, label: 36, small: 35, foot: 34,
  },
  layout: {
    /** Move a panel by moving its word. Every row needs the same number of words; a word used twice in a rectangle spans it. */
    areas: ['banner banner', 'match cards', 'battery cards', 'cameras tiles', 'foot foot'],
    columns: '730px 1fr',
    rows: '150px auto auto 1fr 46px',
    gap: 16,
    tilesAcross: 3,
    /** More cards than this: the rest are named in one line. */
    maxCards: 3,
  },
  /** At this many minutes before the match, the minutes take over the match panel. 0 turns it off. */
  countdownMinutes: 10,
  /** One flash when a new fault appears. */
  flashOnNewFault: true,
  /** Tiles that join several of the robot profile's parts. A part no line names gets a tile of its own. */
  areas: [
    { name: 'Drivetrain', parts: ['drive', 'steer', 'turn', 'swerve', 'front left', 'front right', 'back left cancoder', 'back right cancoder', 'gyro'] },
    { name: 'Intake', parts: ['intake'] },
  ] as { name: string; parts: string[] }[],
  /**
   * What each check looks like on the display. A check not listed: red on the Board is a fault, anything else is hidden.
   * Add " · some words" to a check's name to match only findings about something with those words in it.
   * Someone setting a priority on the Board beats this table: red shows as a fault, low hides it.
   */
  checks: {
    'mech/motor-running-free': { state: 'fault', say: '{free motor} came loose', do: 'Hold the roller. Turn each motor shaft by hand.' },
    'mech/pair-decoupled': { state: 'fault', say: '{name} motors came apart', do: 'Hold the roller. Turn each motor shaft by hand.' },
    'can/device-dropout': { state: 'fault', say: '{name} dropped off CAN', do: 'Tug-test its CAN and power wires.' },
    'can/bus-dropout': { state: 'fault', say: 'Several CAN devices dropped together' },
    'comms/loss': { state: 'fault', say: 'Lost comms {losses} times', do: 'Check radio power and the Ethernet cable.', matchesOnly: true },
    'comms/emergency-stop': { state: 'check', say: 'Robot was E-stopped', do: 'Ask the drive team if it was planned.', matchesOnly: true },
    'power/brownout': { state: 'check', say: 'Browned out {brownout onsets} times', do: 'Load-test the battery before reusing it.' },
    'power/battery-collapse': { state: 'check', say: 'Battery fell far below a healthy one', do: 'Capacity-test it before reusing it.' },
    'power/limit-not-applied': { state: 'hide' },
    'vision/stale': { state: 'software', say: '{name} camera lost its picture', do: 'Check its cable and power, then PhotonVision.' },
    'alerts/passthrough': { state: 'fault', say: '{name}' },
    'alerts/passthrough · Camera': { state: 'software', say: '{name}', do: 'Check its cable and power, then PhotonVision.' },
    'auto/none-at-enable': { state: 'check', say: 'No auto was chosen', do: 'Pick the auto on the dashboard.' },
    'auto/early-disable': { state: 'check', say: 'Robot was disabled during auto', do: 'Ask the drive team what happened.' },
  } as Record<string, Words>,
}

export type Look = typeof LOOK

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

/** `over` on top of `base`, key by key; a list replaces the whole list. Throws, naming the place, on a value of another kind. */
export function mergeLook<T>(base: T, over: unknown, at = 'look'): T {
  if (over === undefined) return base
  if (isObject(base)) {
    if (!isObject(over)) throw new Error(`${at} should be a { … } group`)
    const free = at === 'look.checks' || at.startsWith('look.checks.')
    const out: Record<string, unknown> = { ...base }
    for (const [k, v] of Object.entries(over)) {
      if (!(k in base) && !free) throw new Error(`${at} has nothing called "${k}"`)
      out[k] = k in base ? mergeLook((base as Record<string, unknown>)[k], v, `${at}.${k}`) : v
    }
    return out as T
  }
  if (Array.isArray(base) !== Array.isArray(over) || typeof base !== typeof over) throw new Error(`${at} should be ${Array.isArray(base) ? 'a [ … ] list' : `a ${typeof base}`}`)
  return over as T
}

const STATES = ['fault', 'check', 'software', 'fixed', 'hide']
const PANELS = ['banner', 'match', 'battery', 'cameras', 'cards', 'tiles', 'foot']

/** The look with a person's changes (the JSON text) on top. Throws words a person can act on; '' is the look as shipped. */
export function lookFrom(text: string): Look {
  if (!text.trim()) return LOOK
  let over: unknown
  try { over = JSON.parse(text) } catch (e) { throw new Error(`Not finished yet: ${e instanceof Error ? e.message : e}`) }
  const look = mergeLook(LOOK, over)
  for (const a of look.areas) if (!isObject(a) || typeof a.name !== 'string' || !Array.isArray(a.parts) || a.parts.some((p: unknown) => typeof p !== 'string')) throw new Error('look.areas: each one needs a "name" and a list of "parts"')
  for (const [rule, w] of Object.entries(look.checks)) for (const k of ['say', 'do', 'area'] as const) if (isObject(w) && w[k] !== undefined && typeof w[k] !== 'string') throw new Error(`look.checks["${rule}"].${k} should be words in quotes`)
  for (const [rule, w] of Object.entries(look.checks)) if (!isObject(w) || !STATES.includes(w.state)) throw new Error(`look.checks["${rule}"].state should be one of ${STATES.join(', ')}`)
  if (look.layout.areas.some((r: unknown) => typeof r !== 'string')) throw new Error('look.layout.areas: each row is words in quotes')
  const rows = look.layout.areas.map((r) => String(r).trim().split(/\s+/))
  if (new Set(rows.map((r) => r.length)).size !== 1) throw new Error('look.layout.areas: every row needs the same number of words')
  for (const must of ['banner', 'cards']) if (!rows.flat().includes(must)) throw new Error(`look.layout.areas needs "${must}": without it a problem would not show`)
  const unknown = rows.flat().find((w) => w !== '.' && !PANELS.includes(w))
  if (unknown) throw new Error(`look.layout.areas: "${unknown}" is not a panel (${PANELS.join(', ')}; a dot leaves a gap)`)
  return look
}
