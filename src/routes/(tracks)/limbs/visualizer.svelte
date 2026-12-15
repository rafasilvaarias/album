<script lang="ts">
  import { onMount } from "svelte";
  import type { VisualMessage } from "$lib/engine/visualizer";

  let { visuals }: { visuals: { subscribe: (fn: (m: VisualMessage) => void) => () => void } } = $props();

  // ---- tuning ---------------------------------------------------------------
  const SWING = 17.5;            // each limb sits at the centered pose, or 22.5 above / below it

  // 3 positions ^ 4 limbs = 81 poses. Notes are spread over them with a stride coprime to 81,
  // so neighbouring notes get clearly different poses and no two notes share one.
  const POSES = 81;
  const POSE_STRIDE = 37;

  // geometry, straight from the svg (viewBox 10 x 14, stroke 1)
  // each limb is one rigid path, rotating around the point where it touches the body
  const LIMBS = [
    { d: "M4.5 5H0.5V1", pivot: "4.5px 5px" },   // left arm: out 4, up 4
    { d: "M4.5 5H8.5V9", pivot: "4.5px 5px" },   // right arm: out 4, down 4
    { d: "M4.5 8H0.5V12", pivot: "4.5px 8px" },  // left leg: out 4, down 4
    { d: "M4.5 8L9.5 13", pivot: "4.5px 8px" },  // right leg: straight diagonal
  ];

  // only the gamelan and the note matter; anything after the note (decay, duration) is ignored
  const TOKEN = /^([12])n(\d+)/;

  // one element per gamelan, always in the DOM
  const men: (SVGSVGElement | undefined)[] = [undefined, undefined];

  function setPose(el: SVGSVGElement, note: number) {
    const code = (note * POSE_STRIDE) % POSES;
    for (let k = 0; k < 4; k++) {
      const digit = Math.floor(code / 3 ** k) % 3;       // 0, 1, 2
      el.style.setProperty(`--a${k}`, `${(digit - 1) * SWING}deg`);
    }
  }

  function handle(token: string) {
    const m = TOKEN.exec(token);
    if (!m) return;
    const el = men[parseInt(m[1], 10) - 1];
    if (el) setPose(el, parseInt(m[2], 10));
  }

  function onMessage(message: VisualMessage) {
    for (const token of message.info.trim().split(/\s+/)) handle(token);
  }

  onMount(() => visuals.subscribe(onMessage));
</script>

<div class="visualizer">
  {#each [0, 1] as i (i)}
    <svg
      class="man"
      viewBox="0 0 10 14"
      bind:this={men[i]}
      aria-hidden="true"
    >
      <!-- the left figure is flipped around its body (x = 4.5), so it looks right, toward the other one -->
      <g transform={i === 0 ? "translate(9 0) scale(-1 1)" : undefined}>
        {#each LIMBS as limb, k (k)}
          <path
            class="limb"
            d={limb.d}
            style="transform: rotate(var(--a{k}, 0deg)); transform-origin: {limb.pivot};"
          />
        {/each}

        <path class="line" d="M4.5 5V3" />
        <path class="line" d="M4.5 5V8" />
        <circle class="head" cx="4.5" cy="2" r="2" />
      </g>
    </svg>
  {/each}
</div>

<style>
  .visualizer {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2rem;            /* distance between the two figures */
    pointer-events: none;
    --ink: white;
    --man-height: 3rem;    /* figure size, fixed */
  }

  .man {
    flex: none;
    height: var(--man-height);
    width: calc(var(--man-height) * 10 / 14);
    overflow: visible;
  }

  .limb,
  .line {
    fill: none;
    stroke: var(--ink);
    stroke-width: 1;
    stroke-linecap: butt;
    stroke-linejoin: miter;
  }

  .head {
    fill: var(--ink);
    stroke: none;
  }

  .limb {
    transform-box: view-box;
  }
</style>