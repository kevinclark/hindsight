<!--
  The pit display's picture: one 1920 x 1080 page, scaled to whatever it is shown on, read from across the pit and never
  touched. Every colour, size, word and place comes from src/pit/look.ts; what it shows from src/pit/model.ts. Its styles
  travel with it (css="injected") because it is also drawn in a window of its own.
-->
<svelte:options css="injected" />
<script lang="ts">
  import { untrack } from 'svelte'
  import type { Look } from '../pit/look.ts'
  import type { PitState } from '../pit/model.ts'

  let { pit, look }: { pit: PitState; look: Look } = $props()
  const c = $derived(look.colors)
  const w = $derived(look.words)
  /** A panel the layout doesn't name is left out. */
  const placed = $derived(new Set(look.layout.areas.flatMap((r) => r.trim().split(/\s+/))))
  const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const minutes = (ms: number) => Math.round((ms - pit.now) / 60e3)
  const span = (min: number) => (min < 100 ? `${min} min` : `${Math.round(min / 60)} h`)
  /** What the pit is racing: the queue while it is still ahead, else the start. */
  /** Nexus has called it: that replaces any estimate (ADR 12). */
  const called = $derived(pit.next?.status && pit.next.status !== 'Queuing soon' ? pit.next.status : null)
  const target = $derived.by(() => {
    const n = pit.next
    if (!n || called) return null
    if (n.queueAt !== null && n.queueAt > pit.now) return { word: 'Queue', at: n.queueAt }
    return n.startsAt === null || minutes(n.startsAt) <= 0 ? null : { word: 'Starts', at: n.startsAt }
  })
  const countdown = $derived(!!target && look.countdownMinutes > 0 && minutes(target.at) <= look.countdownMinutes)
  const shown = $derived(pit.cards.slice(0, look.layout.maxCards))
  const rest = $derived(pit.cards.slice(look.layout.maxCards))
  const banner = $derived(c.banner[pit.banner])
  const showing = $derived(pit.missing ? `Waiting for ${pit.missing}'s log · showing ${pit.last ?? 'nothing'}` : pit.last ? `Showing ${pit.last}'s log` : 'Pull a match log')

  // Shrink to fit, both ways: a longer list or bigger text makes the whole picture smaller, never cut off.
  let frame: HTMLDivElement
  let stage: HTMLDivElement
  let scale = $state(1)
  $effect(() => {
    const fit = () => { scale = Math.min(frame.clientWidth / 1920, frame.clientHeight / Math.max(1080, stage.offsetHeight)) }
    const watch = new (frame.ownerDocument.defaultView ?? window).ResizeObserver(fit) // the pit window's own: this page's can sleep
    watch.observe(frame); watch.observe(stage)
    fit()
    return () => watch.disconnect()
  })
  // One flash when a fault appears that was not on the last picture; none for the ones there when it opened.
  let seen: Set<string> | null = null
  let flash = $state(0)
  $effect(() => {
    const faults = pit.cards.filter((x) => x.state === 'fault').map((x) => x.key)
    if (seen && look.flashOnNewFault && faults.some((k) => !seen!.has(k))) untrack(() => { flash++ })
    seen = new Set(faults)
  })
</script>

<div class="frame" bind:this={frame} style:background={c.background}>
  <div class="stage" bind:this={stage} data-pit={pit.banner} style:transform="translateX(-50%) scale({scale})" style:color={c.text} style:background={c.background}
    style:gap="{look.layout.gap}px" style:grid-template-areas={look.layout.areas.map((r) => `"${r}"`).join(' ')} style:grid-template-columns={look.layout.columns} style:grid-template-rows={look.layout.rows}>
    <div class="banner" style:grid-area="banner" style:background={banner.fill} style:color={banner.text}>
      <b style:font-size="{look.size.banner}px">{w.banner[pit.banner]}</b>
      <span style:font-size="{look.size.bannerSide}px"><strong>{#if pit.next}{pit.next.label}{#if target}{' '}{target.word === 'Queue' ? 'queues' : ''} in {span(minutes(target.at))}{:else if called}: {called.toLowerCase()}{:else if pit.next.startsAt} is due{/if}{:else}No next match{/if}</strong><br>{pit.replay ? 'REPLAY · ' : ''}{showing}</span>
    </div>

    {#if placed.has('match')}<div class="panel" style:grid-area="match" style:background={c.panel}>
      <div class="row" style:font-size="{look.size.label}px" style:color={c.quietText}><span>{countdown ? `${pit.next!.label} ${target!.word.toLowerCase()} in` : 'Next match'}</span><span>{pit.replay ? 'replay' : 'now'} {clock(pit.now)}</span></div>
      <div class="big" style:font-size="{look.size.matchName}px">{countdown ? `${minutes(target!.at)} min` : pit.next?.label ?? '–'}</div>
      {#if pit.next?.queueAt}<div style:font-size="{look.size.matchTime}px"><b>Queue {clock(pit.next.queueAt)}</b></div>{/if}
      {#if pit.next?.startsAt}<div style:font-size="{pit.next.queueAt ? look.size.small : look.size.matchTime}px"><b>Starts {clock(pit.next.startsAt)}</b></div>{/if}
      {#if called}<div style:font-size="{look.size.small}px" ><b>{called}</b></div>{/if}
    </div>{/if}

    {#if placed.has('battery')}<div class="panel edged" style:grid-area="battery" style:background={c.panel} style:border-color={c[pit.battery.state].edge}>
      <div class="row" style:font-size="{look.size.label}px" style:color={c.quietText}><span>{pit.battery.chosen || !pit.battery.name ? 'Battery' : 'Try battery'}{pit.next ? ` for ${pit.next.label}` : ''}</span><b style:color={c[pit.battery.state].word}>{pit.battery.state === 'ok' ? `${w.ok} NO BAD MATCH` : pit.battery.state === 'check' ? w.check : `${w.noData} NOT MEASURED`}</b></div>
      <div class="one-line" style:font-size="{look.size.battery}px"><b>{pit.battery.name ?? 'Not known'}</b></div>
      <div style:font-size="{look.size.small}px" style:color={c.quietText}>{pit.battery.line}</div>
    </div>{/if}

    {#if placed.has('cameras')}<div class="panel" style:grid-area="cameras" style:background={c.panel} style:font-size="{look.size.small}px">
      <div style:font-size="{look.size.label}px" style:color={c.quietText}>Cameras</div>
      {#each pit.cameras as cam (cam.name)}<div>{cam.name}: {cam.line}</div>{:else}<div>None in the robot profile</div>{/each}
    </div>{/if}

    <div class="cards" style:grid-area="cards" style:color={c.cardText}>
      {#each shown as card (card.area)}
        <div class="card edged" data-card={card.state} style:background={c[card.state].fill} style:border-color={c[card.state].edge}>
          <div class="row"><span><b style:font-size="{look.size.cardName}px">{card.area}</b><span class="from" style:font-size="{look.size.small}px" style:color={c.cardQuietText}>{card.from}{card.more ? ` · +${card.more} more here` : ''}</span></span><b class="state" style:font-size="{look.size.cardState}px" style:color={c[card.state].word}>{w[card.state]}</b></div>
          <div class="say" style:font-size="{look.size.cardSay}px">{card.say}</div>
          {#if card.do}<div class="do" style:font-size="{look.size.cardDo}px" style:color={c.cardQuietText}>→ {card.do}</div>{/if}
        </div>
      {/each}
      {#if rest.length}<div class="panel" style:background={c[rest[0].state].fill} style:font-size="{look.size.small}px"><b>+ {rest.length} more:</b> {rest.map((r) => `${r.area} ${w[r.state].split(' ')[0]}`).join(', ')}</div>{/if}
      {#if !pit.cards.length && pit.last}<div class="panel" style:background={c.ok.fill} style:font-size="{look.size.cardSay}px">Nothing to fix from {pit.last}</div>{/if}
    </div>

    {#if placed.has('tiles')}<div class="tiles" style:grid-area="tiles" style:color={c.cardText} style:grid-template-columns="repeat({look.layout.tilesAcross}, 1fr)" style:font-size="{look.size.tile}px">
      {#each pit.tiles as t (t.area)}<div class="tile edged" data-tile={t.state} style:background={c[t.state].fill} style:border-color={c[t.state].edge}><span class="one-line">{t.area}</span><b style:color={c[t.state].word}>{w[t.state]}{t.from ? ` ${t.from}` : ''}</b></div>{/each}
    </div>{/if}

    {#if placed.has('foot')}<div class="row foot" style:grid-area="foot" style:font-size="{look.size.foot}px" style:color={c.quietText}>
      <span>{#each ['fault', 'check', 'fixed', 'software', 'ok'] as const as s (s)}{#if s !== 'fixed' || pit.counts.fixed}<b class="count" style:color={c[s].word}>{w[s].split(' ')[0]} {pit.counts[s]} {{ fault: 'fault', check: 'check', fixed: 'fixed?', software: 'software', ok: 'ok' }[s]}</b>{/if}{/each}{#if pit.counts.older}<b style:color={c.older.word}>{w.older} {pit.counts.older} also open</b>{/if}</span>
      <span>{pit.open} on the Board</span>
    </div>{/if}
    {#key flash}{#if flash}<div class="flash" style:background={c.fault.edge}></div>{/if}{/key}
  </div>
</div>

<style>
  .frame { position: relative; width: 100%; height: 100%; overflow: hidden; }
  .stage { position: absolute; left: 50%; top: 0; width: 1920px; min-height: 1080px; box-sizing: border-box; padding: 20px 26px 14px; transform-origin: 50% 0; display: grid; font: 500 36px/1.2 'Helvetica Neue', Arial, sans-serif; font-variant-numeric: tabular-nums; }
  .stage > * { min-width: 0; }
  .banner { display: flex; align-items: center; justify-content: space-between; gap: 30px; border-radius: 14px; padding: 0 38px; line-height: 1.15; }
  .banner b { white-space: nowrap; letter-spacing: -1px; }
  .banner span { text-align: right; }
  .panel { border-radius: 14px; padding: 14px 28px; }
  .edged { border-left: 18px solid; }
  .row { display: flex; justify-content: space-between; align-items: baseline; gap: 16px; }
  .big { font-weight: 700; line-height: 1.02; letter-spacing: -3px; }
  .cards { display: flex; flex-direction: column; gap: 14px; }
  .card { border-radius: 12px; padding: 11px 28px 13px; }
  .card .row b { line-height: 1.1; }
  .state { white-space: nowrap; }
  .from { margin-left: 18px; font-weight: 600; }
  .say { font-weight: 600; line-height: 1.15; }
  .say, .do { overflow-wrap: anywhere; }
  .tiles { display: grid; gap: 10px; align-content: end; }
  .tile { display: flex; justify-content: space-between; gap: 10px; border-left-width: 10px; border-radius: 10px; padding: 5px 18px; font-weight: 600; min-width: 0; }
  .tile b { white-space: nowrap; }
  .one-line { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .foot { align-items: center; }
  .count { margin-right: 34px; }
  .flash { position: absolute; inset: 0; opacity: 0; pointer-events: none; animation: flash 700ms ease-out 1; }
  @keyframes flash { from { opacity: 0.85; } to { opacity: 0; } }
  @media (prefers-reduced-motion: reduce) { .flash { animation: none; } }
</style>
