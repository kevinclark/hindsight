<!--
  Tools > Pit display: opens the display in a window for the pit monitor, says which battery goes in next, replays a past event,
  and tries out a change of look. The display itself (PitDisplay.svelte) has nothing to press.
-->
<script lang="ts">
  import { mount, onDestroy, unmount, untrack } from 'svelte'
  import { hub } from '../hub/bridge.ts'
  import { buildBoard } from '../board/model.ts'
  import { eventSessionFor } from '../now/now.ts'
  import { LOOK, lookFrom, type Look } from '../pit/look.ts'
  import { pitState, type PitState } from '../pit/model.ts'
  import { asOf, moments } from '../pit/replay.ts'
  import { PROFILES, profileId } from '../profiles/index.ts'
  import { dateText } from '../session/day.ts'
  import { todayMode } from '../session/mode.ts'
  import type { Session } from '../session/session.ts'
  import { trendLabel } from '../session/trends.ts'
  import type { ScheduledMatch } from '../tba/schedule.ts'
  import { sessionSchedule } from '../tba/session-schedule.ts'
  import { triage, type HistoryEvent } from '../triage/history.ts'
  import { sessionWithMarks } from '../triage/track-record.ts'
  import PitScreen from './PitScreen.svelte'
  import { profilesNow } from './kept-profiles.svelte.ts'
  import { sessionNames } from './session-names.svelte.ts'
  import { nexusGetter, nexusHasKey, tbaGetter, tbaHasKey, tbaTeam } from './tba-setting.svelte.ts'
  import type { TodaySignal } from './today-signal.svelte.ts'
  import { typedNextFor } from './typed-next.svelte.ts'

  // `onLoadToday`, `onLoadLatest`: put today's, or the newest event's, library logs into the Session view, which this reads.
  // `active`: this tool is on screen. With it hidden and no display open, nothing here is worked out.
  let { active, sessions, history, signal, onLoadToday, onLoadLatest }: {
    active: boolean; sessions: Session[]; history: HistoryEvent[]; signal: TodaySignal
    onLoadToday: () => Promise<void>; onLoadLatest: () => Promise<void>
  } = $props()

  // ---- what is shown: today's event, or a past one at a moment ----
  const events = $derived(sessions.filter((s) => s.kind === 'event' && s.matches.length))
  let replayId = $state('')
  let step = $state(0)
  /** Minutes past the step's own moment. */
  let extra = $state(0)
  const replayed = $derived(events.find((s) => s.id === replayId) ?? null)
  const steps = $derived(replayed ? moments(replayed, (m) => trendLabel(m, replayed.matches.indexOf(m))) : [])
  const today = $derived(todayMode(sessions, signal.clock, sessionNames(), signal.external))
  const live = $derived.by((): Session | null => {
    if (today.mode !== 'event') return null
    const found = eventSessionFor(sessions, today.sessionId, signal.external, signal.clock)
    return found ?? { id: 'pit:none', label: signal.external?.name ?? 'Today', kind: 'event', matches: [], pitRuns: sessions.flatMap((s) => s.matches).filter((m) => !m.onField && m.playedAt !== null && dateText(m.playedAt) === dateText(signal.clock)), ...(signal.external?.key ? { event: { key: signal.external.key, name: signal.external.name } as Session['event'] } : {}) }
  })
  const session = $derived(replayed ?? live)
  const now = $derived(replayed ? (steps[Math.min(step, steps.length - 1)]?.at ?? 0) + extra * 60e3 : signal.clock)
  function replay(id: string) { replayId = id; step = 0; extra = 0; playing = false }
  function go(by: number) { step = Math.max(0, Math.min(steps.length - 1, step + by)); extra = 0 }
  /** Playing: a minute of the event each second, on to the next log as it lands. */
  let playing = $state(false)
  $effect(() => {
    if (!playing) return
    const t = setInterval(() => {
      const next = steps[step + 1]
      if (!next) { playing = false; return }
      if (next.at <= now + 60e3) go(1); else extra++
    }, 1000)
    return () => clearInterval(t)
  })

  // The schedule, read again every minute with a Nexus key (its times move), else every 10.
  let schedule = $state.raw<ScheduledMatch[] | null>(null)
  let scheduleNote = $state<string | null>(null)
  const scheduleSig = $derived(session ? [session.id, session.event?.key, session.matches.length, tbaTeam(), tbaHasKey(), nexusHasKey(), replayed ? '' : Math.floor(signal.clock / (nexusHasKey() ? 60e3 : 600e3))].join('|') : '')
  let scheduleOf = ''
  $effect(() => {
    const sig = scheduleSig
    const [s, get, team] = [untrack(() => session), tbaGetter(), tbaTeam()]
    if (`${s?.id}` !== scheduleOf) { schedule = null; scheduleNote = null; scheduleOf = `${s?.id}` }
    if (!sig || !s || !get || team === null) return
    let stale = false
    void sessionSchedule(s, team, get, replayed ? null : nexusGetter()).then((got) => { if (!stale) { schedule = got.schedule; scheduleNote = got.note } })
    return () => { stale = true }
  })

  // ---- the battery for the next match: it lasts until that match is played ----
  let battery = $state({ match: '', name: '' })
  const batteryFor = (p: PitState | null) => [session?.id, p?.last, p?.next?.label].join('|')
  const batteries = $derived([...new Set((session?.matches ?? []).flatMap((m) => (m.batteryId ? [m.batteryId] : [])))].sort())
  const typedBatteries = $derived.by((): Record<string, string> => { void sessions; void signal.clock; try { return JSON.parse(localStorage.getItem('hindsight.typedBatteries') ?? '{}') } catch { return {} } })

  // ---- the look: look.ts, with this laptop's changes on top ----
  const KEPT = 'hindsight.pitLook'
  let text = $state((() => { try { return localStorage.getItem(KEPT) ?? '' } catch { return '' } })())
  let look = $state.raw<Look>(LOOK)
  let lookError = $state('')
  $effect(() => {
    try { look = lookFrom(text); lookError = '' } catch (e) { lookError = e instanceof Error ? e.message : String(e); return }
    try { localStorage.setItem(KEPT, text) } catch { /* a private window: it lasts until the page closes */ }
  })
  /** Every colour or size in the look as a path and its value. */
  function leaves(o: object, at: string[]): { path: string[]; value: string | number }[] {
    return Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? leaves(v, [...at, k]) : [{ path: [...at, k], value: v }]))
  }
  function change(path: string[], value: string | number) {
    const over = text.trim() ? JSON.parse(text) : {}
    let at = over
    for (const k of path.slice(0, -1)) at = at[k] ??= {}
    at[path.at(-1)!] = value
    text = JSON.stringify(over, null, 2)
  }
  let copied = $state('')
  async function copy(what: string) { try { await navigator.clipboard.writeText(what); copied = 'Copied.' } catch { copied = 'The clipboard is blocked: select the text and copy it.' } }

  // ---- the picture ----
  const drawnNow = $derived.by((): { pit: PitState | null; error: string } => {
    if (!session || !(active || popup)) return { pit: null, error: '' }
    try { return { pit: draw(session), error: '' } } catch (e) { return { pit: null, error: e instanceof Error ? e.message : String(e) } }
  })
  const pit = $derived(drawnNow.pit)
  function draw(session: Session): PitState {
    const seen = replayed ? asOf(now, { session, history, schedule }) : { session, history, schedule }
    const profiles = [...PROFILES, ...profilesNow()]
    const marks = triage(seen.history)
    const marked = sessionWithMarks(seen.session, marks)
    const board = buildBoard({ session: marked, history: seen.history, marks, schedule: seen.schedule, profiles, now: new Date(now), typedNext: replayed ? null : typedNextFor(session) })
    const input = {
      board, session: marked, schedule: seen.schedule, look, now, replay: !!replayed, typedBatteries,
      profile: profiles.find((p) => profileId(p) === [...(seen.session.pitRuns ?? []), ...seen.session.matches].at(-1)?.robot.profileId),
    }
    const plain = pitState(input)
    return battery.name && battery.match === batteryFor(plain) ? pitState({ ...input, battery: battery.name }) : plain
  }

  // ---- the window: drawn from this page, so it follows what this page knows; opened by a press, as browsers ask ----
  let popup = $state.raw<Window | null>(null)
  let popupNote = $state('')
  let shown = $state<{ pit: PitState | null; look: Look }>({ pit: null, look: LOOK })
  let drawn: object | null = null
  $effect(() => { shown.pit = pit; shown.look = look })
  function open() {
    if (popup && !popup.closed) { popup.focus(); return }
    const w = window.open('', 'hindsight-pit', 'popup,width=1280,height=720')
    if (!w) { popupNote = 'The window was blocked. Allow pop-ups for this page and press it again.'; return }
    popupNote = ''
    w.document.title = 'Pit display'
    w.document.documentElement.style.cssText = w.document.body.style.cssText = 'margin:0;height:100%;overflow:hidden;background:#000'
    w.document.body.replaceChildren()
    const full = () => { void (w.document.fullscreenElement ? w.document.exitFullscreen() : w.document.documentElement.requestFullscreen()).catch(() => {}) }
    w.document.body.ondblclick = full
    w.document.body.onkeydown = (e) => { if (e.key === 'f') full() }
    drawn = mount(PitScreen, { target: w.document.body, props: shown })
    popup = w
    w.addEventListener('pagehide', closed)
  }
  function closed() {
    if (drawn) void unmount(drawn)
    drawn = null
    popup = null
  }
  function close() { const w = popup; closed(); w?.close() }
  // A reload of this page would leave a picture that no longer changes: close it with the page.
  $effect(() => { addEventListener('pagehide', close); return () => removeEventListener('pagehide', close) })
  onDestroy(close)

  // Today's logs come from the library when the Session view holds none of today's yet (it does not watch the library).
  const libraryToday = $derived(signal.libraryLogs.filter((r) => !r.stub && r.playedAt !== null && dateText(r.playedAt) === dateText(signal.clock)).length)
  $effect(() => { if (popup && today.mode === 'event' && libraryToday) untrack(() => { if (!live?.matches.length) void onLoadToday() }) })
  let loading = $state(false)
  let loadNote = $state('')
  async function loadLatest() {
    loading = true
    loadNote = ''
    try { await onLoadLatest() } catch (e) { loadNote = `The library could not be read: ${e instanceof Error ? e.message : e}` } finally { loading = false }
    if (!events.length) loadNote ||= 'The library has no logs from an event.'
    replay(events.at(-1)?.id ?? '')
  }
</script>

<section class="pit">
  <h2>Pit display</h2>
  <p>What to fix, what's next and which battery, big enough to read from across the pit. It shows what the last match's log showed, so pull each log when the robot is back.</p>

  <div class="line">
    <button class="primary" onclick={open} disabled={!pit && !popup}>{popup ? 'Show the display window' : 'Open the display'}</button>
    {#if popup}<button onclick={close}>Close it</button>{/if}
    <span class="hint">Double-click it, or press F, for full screen.</span>
  </div>
  {#if lookError}<p role="alert">Your changes to the look: {lookError}. The display keeps the last look that worked.</p>{/if}
  {#if popupNote}<p role="alert">{popupNote}</p>{/if}
  {#if drawnNow.error}<p role="alert">The display could not be worked out: {drawnNow.error}</p>
  {:else if !pit}<p role="status">Today is not an event day, so there is nothing live to show. Replay a past event below.</p>{/if}

  <div class="line">
    <label>Replay a past event <select value={replayId} onchange={(e) => replay(e.currentTarget.value)}><option value="">Off: show today</option>{#each events as s (s.id)}<option value={s.id}>{s.label}</option>{/each}</select></label>
    {#if !events.length && !hub()}<span class="hint">Open an event's logs in Session first.</span>{:else if !events.length}<button onclick={loadLatest} disabled={loading}>{loading ? 'Reading its logs…' : 'Load the latest event'}</button>{/if}{#if loadNote}<span role="alert">{loadNote}</span>{/if}
    {#if replayed && steps.length}
      <button onclick={() => go(-1)} disabled={step === 0}>Back</button>
      <button onclick={() => go(1)} disabled={step >= steps.length - 1}>Next log</button>
      <button onclick={() => (playing = !playing)}>{playing ? 'Pause' : 'Play, a minute a second'}</button>
      <input type="range" min="0" max={steps.length - 1} value={step} oninput={(e) => { step = Number(e.currentTarget.value); extra = 0 }} aria-label="Moment" />
      <span>{new Date(now).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}, {steps[Math.min(step, steps.length - 1)].label}</span>
    {/if}
  </div>
  {#if session && !schedule}<p class="hint">{scheduleNote ?? 'No schedule: set the team number and The Blue Alliance key in Now to show the next match.'}</p>{/if}

  {#if pit}
    <div class="line">
      <label>Battery going in{pit.next ? ` for ${pit.next.label}` : ''} <input list="pit-batteries" value={battery.match === batteryFor(pit) ? battery.name : ''} placeholder={pit.battery.name ?? 'name'} onchange={(e) => (battery = { match: batteryFor(pit), name: e.currentTarget.value.trim() })} /></label>
      <datalist id="pit-batteries">{#each batteries as b (b)}<option value={b}></option>{/each}</datalist>
      <span class="hint">Left empty, it suggests the longest rested one with no brownout or weak match.</span>
    </div>
    <div class="preview" data-pit-preview><PitScreen {pit} {look} /></div>
  {/if}

  <details>
    <summary>Change the look</summary>
    <p class="hint">Changes show at once and stay on this laptop. To make them everyone's, copy them and put them in src/pit/look.ts.</p>
    <h3>Colors</h3>
    <div class="knobs">{#each leaves(look.colors, ['colors']) as k (k.path.join('.'))}<label><input type="color" value={k.value} disabled={!!lookError} oninput={(e) => change(k.path, e.currentTarget.value)} /> {k.path.slice(1).join(' ')}</label>{/each}</div>
    <h3>Text sizes</h3>
    <div class="knobs">{#each leaves(look.size, ['size']) as k (k.path.join('.'))}<label><input type="number" min="12" max="300" value={k.value} disabled={!!lookError} onchange={(e) => { const n = Number(e.currentTarget.value); if (n >= 12) change(k.path, n) }} /> {k.path[1]}</label>{/each}</div>
    <h3>Everything else: layout, words, which problem gets which color</h3>
    <div class="texts">
      <label>Your changes<textarea bind:value={text} spellcheck="false" rows="16" placeholder={'{\n  "layout": { "columns": "1fr 730px", "areas": ["banner banner", "cards match", "cards battery", "tiles cameras", "foot foot"] },\n  "checks": { "power/brownout": { "state": "fault" } }\n}'}></textarea></label>
      <label>All of it, as shown now<textarea readonly rows="16" value={JSON.stringify(look, null, 2)}></textarea></label>
    </div>
    <div class="line"><button onclick={() => copy(text)} disabled={!text.trim()}>Copy my changes</button><button onclick={() => (text = '')} disabled={!text.trim()}>Back to the shipped look</button><span role="status">{copied}</span></div>
  </details>
</section>

<style>
  .line { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin: 12px 0; }
  .primary { font-weight: 700; }
  .hint { opacity: 0.75; }
  .preview { width: 100%; max-width: 1100px; aspect-ratio: 16 / 9; }
  .knobs { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 6px 14px; }
  .knobs input[type='number'] { width: 5em; }
  .texts { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .texts textarea { display: block; width: 100%; box-sizing: border-box; font: 13px/1.4 ui-monospace, Menlo, monospace; }
</style>
