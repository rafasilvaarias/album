<script lang="ts">
  import { onMount } from "svelte";
  import type { VisualMessage } from "$lib/engine/visualizer";

  let { visuals }: { visuals: { subscribe: (fn: (m: VisualMessage) => void) => () => void } } = $props();

  // ---- tuning (all sizes are fractions of min(width, height)) -------------------
  const LETTER_SIZE = 1;
  const HIT_MS = 65;
  const GLOW_PEAK = 0.3;   // strong-hit circle opacity, whatever the value
  const LETTER_MS_MIN = 20;
  const LETTER_MS_MAX = 200;
  const EASE = "cubic-bezier(0.65, 0, 0.35, 1)"; // cubic in-out

  const DRUMS = ["k", "s", "h"] as const;

  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);

  // size of the visualizer, bound to its element
  let w = $state(0);
  let h = $state(0);
  const min = $derived(Math.min(w, h));

  // persistent elements: one letter and one glow per drum, always in the DOM
  const wordEls: Record<string, HTMLElement> = {};
  const glowEls: Record<string, HTMLElement> = {};
  const wordAnims: Record<string, Animation | undefined> = {};
  const glowAnims: Record<string, Animation | undefined> = {};

  // persistent big voice letter: one element, text swapped + animation restarted
  let voiceEl: HTMLElement;
  let voiceAnim: Animation | undefined;

  // restart: cancel whatever is running, then play `from` -> 0 again
  function flash(el: HTMLElement, from: number, prev?: Animation): Animation {
    prev?.cancel();
    return el.animate([{ opacity: from }, { opacity: 0 }], {
      duration: HIT_MS,
      easing: EASE,
      fill: "none", // afterwards falls back to the CSS default (opacity 0)
    });
  }

  function flashVoice(value: string, ms: number) {
    if (!voiceEl) return;
    voiceEl.textContent = value;
    voiceAnim?.cancel();
    voiceAnim = voiceEl.animate(
      [
        { opacity: 1, scale: 1 },
        { opacity: 0, scale: 0.99 },
      ],
      { duration: ms, easing: "ease-out", fill: "none" }
    );
  }

  const num = String.raw`(-?\d*\.?\d+)`;
  const STRONG = /^x([ksh])$/i;                              // "xk"        strong hit (circle)
  const HIT = new RegExp(`^([ksh])${num}$`, "i");             // "k0.93"     any hit + gain (letter)
  const VOICE = new RegExp(`^([a-z]+)${num}x${num}y$`, "i");  // "e0.1x0.1y" voice letter

  function handle(token: string) {
    let m = STRONG.exec(token);
    if (m) {
      const d = m[1].toLowerCase();
      if (glowEls[d]) glowAnims[d] = flash(glowEls[d], GLOW_PEAK, glowAnims[d]);
      return;
    }

    m = HIT.exec(token);
    if (m) {
      const d = m[1].toLowerCase();
      const value = clamp01(parseFloat(m[2]));

      if (wordEls[d]) {
        wordEls[d].textContent = value < 0.65 ? d : d.toUpperCase();
        wordAnims[d] = flash(wordEls[d], value, wordAnims[d]);
      }
      return;
    }

    m = VOICE.exec(token);
    if (m) {
      flashVoice(
        m[1].toLowerCase(),
        lerp(LETTER_MS_MIN, LETTER_MS_MAX, parseFloat(m[3]))
      );
    }
  }

  function onMessage(message: VisualMessage) {
    console.log("visual message:", message);
    // a hit can carry several messages separated by spaces, e.g. "xk k0.93"
    for (const token of message.info.trim().split(/\s+/)) handle(token);
  }

  onMount(() => visuals.subscribe(onMessage));
</script>

<div class="visualizer" bind:clientWidth={w} bind:clientHeight={h}>
  <div class="words">
    {#each DRUMS as d (d)}
      <div class="slot">
        <div class="glow" bind:this={glowEls[d]}></div>
        <span class="word" bind:this={wordEls[d]}>{d.toUpperCase()}</span>
      </div>
    {/each}
  </div>

  <div
    class="letter"
    bind:this={voiceEl}
    style="font-size: {LETTER_SIZE * min}px"
  ></div>
</div>

<style>
  .visualizer {
    position: absolute;
    inset: 0;
    pointer-events: none;
    filter:
      drop-shadow(0 0 4px rgba(255, 255, 255, 0.3))
      drop-shadow(0 0 14px rgba(255, 255, 255, 0.5));
  }

  .words {
    font-size: 1rem;
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2rem;
  }

  .slot {
    position: relative;
    display: grid;
    place-items: center;
    width: 2rem; /* fixed box: wider than the widest glyph so case changes don't shift neighbors */
  }

  .glow {
    position: absolute;
    left: 50%;
    top: 50%;
    width: 6rem;
    height: 6rem;
    translate: -50% -50%;
    border-radius: 50%;
    background: radial-gradient(circle, rgba(255, 255, 255, 0.03) 0%, transparent 70%);
    opacity: 0; /* default: invisible */
  }

  .word {
    position: relative; /* above the glow */
    font-family: "Aujournuit", serif;
    color: white;
    line-height: 1;
    text-align: center;
    opacity: 0; /* default: invisible */
  }

  .letter {
    font-family: "Aujournuit", serif;
    position: absolute;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    width: 1em; /* fixed box so different glyph widths stay centered */
    text-align: center;
    color: white;
    line-height: 1;
    opacity: 0; /* invisible between hits */
  }
</style>