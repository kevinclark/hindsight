<!-- The pit display, or why there is none: a picture that can't be drawn says so instead of freezing on the last one. -->
<svelte:options css="injected" />
<script lang="ts">
  import type { Look } from '../pit/look.ts'
  import type { PitState } from '../pit/model.ts'
  import PitDisplay from './PitDisplay.svelte'

  let { pit, look }: { pit: PitState | null; look: Look } = $props()
</script>

{#if pit}
  <svelte:boundary>
    <PitDisplay {pit} {look} />
    {#snippet failed(e, again)}<div class="none"><p>The display could not be drawn: {e instanceof Error ? e.message : String(e)}</p><button onclick={again}>Try again</button></div>{/snippet}
  </svelte:boundary>
{:else}<div class="none"><p>Nothing to show. Look at Pit display on the laptop.</p></div>{/if}

<style>
  .none { height: 100%; display: grid; place-content: center; text-align: center; background: #30363f; color: #fff; font: 600 4vmin/1.3 'Helvetica Neue', Arial, sans-serif; }
</style>
