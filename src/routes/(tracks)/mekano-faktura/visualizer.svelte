<script lang="ts">
  import { onMount } from "svelte";
  import type { VisualMessage } from "$lib/engine/visualizer";

  let { visuals }: { visuals: { subscribe: (fn: (m: VisualMessage) => void) => () => void } } = $props();

  const WHITE = "#fff";
  const RED = "#AB4F4F";
  const GREEN = "#3C7747";
  const BLUE = "#4C86E4";
  const YELLOW = "#D7D474";
  const CORAL = "#CA659C";
  const PINK = "#AE6CD4";
  const BLACK = "var(--black)";   // default stroke, so superimposed rects stay distinguishable

  const PALETTE = { white: WHITE, red: RED, green: GREEN, blue: BLUE, yellow: YELLOW, coral: CORAL, pink: PINK };
  type ColorName = keyof typeof PALETTE;

  // ---- types -------------------------------------------------------------------
  type Rect = {
    x: number; y: number;          // center, from the middle of the screen
    len: number; thick: number;
    rot: number;                   // degrees
    fill: string; stroke: string;
  };
  type Mood = {
    count: [number, number];
    thick: [number, number];
    len: [number, number];
    spread: number;                // how far the stacks extend from the center
    fan: [number, number];         // tiny cumulative rotation per rectangle, degrees
    colors: Record<ColorName, number>;  // relative weights of each color (they don't need to add up to 1)
    fillShare: number;             // the rest are outlines only
    aShare: number;                // share of rectangles on the first angle
  };

  // K: deep and robust. q: quick stabbing needles. Q: the octave up, small scattered shards
  const MOODS: Record<string, Mood> = {
    deep: {
      count: [4, 8], thick: [0.07, 0.21], len: [0.2, 0.4], spread: 0.28, fan: [0.2, 0.6],
      colors: { white: 40, red: 15, green: 12, blue: 12, yellow: 8, coral: 7, pink: 6 },
      fillShare: 0.85, aShare: 0.6,
    },
    stab: {
      count: [14, 28], thick: [0.004, 0.05], len: [0.4, 0.7], spread: 0.3, fan: [0.4, 1.4],
      colors: { white: 55, red: 8, green: 8, blue: 8, yellow: 8, coral: 7, pink: 6 },
      fillShare: 0.45, aShare: 0.3,
    },
    high: {
      count: [19, 67], thick: [0.003, 0.014], len: [0.06, 0.3], spread: 0.5, fan: [3, 7],
      colors: { white: 5, red: 20, green: 15, blue: 5, yellow: 5, coral: 15, pink: 35 },
      fillShare: 0.8, aShare: 0.8,
    },
  };

  // ---- containment knobs -------------------------------------------------------
  // each rect's edge lands somewhere between 1.5rem inside and 0.5rem past the stage border
  const INSET_MIN = -0.5;  // rem, negative = past the border
  const INSET_MAX = 1.5;   // rem, inside the border
  const rem = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

  // ---- helpers -----------------------------------------------------------------
  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  const sign = () => (Math.random() < 0.5 ? -1 : 1);
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);

  // ---- state -------------------------------------------------------------------
  let w = $state(0);
  let h = $state(0);
  const min = $derived(Math.min(w, h));
  const strokeWidth = 1;

  // screen size in "min" units: the short side is 1, the long side is the aspect ratio
  const ex = () => w / Math.max(min, 1);
  const ey = () => h / Math.max(min, 1);

  /** room along a line through the center at `deg`, in min units (what actually fits on screen) */
  const chord = (deg: number) => {
    const r = rad(deg);
    const c = Math.abs(Math.cos(r));
    const s = Math.abs(Math.sin(r));
    return Math.min(c < 1e-6 ? Infinity : ex() / c, s < 1e-6 ? Infinity : ey() / s);
  };

  /** shrink and nudge each rect so its rotated bounding box stays inside the stage */
  /** shrink and nudge each rect so its rotated bounding box stays near the stage edge,
 *  at a random distance from 1.5rem inside to 0.5rem outside the border */
  function contain(list: Rect[]): Rect[] {
    const remUnits = rem() / Math.max(min, 1);   // 1rem expressed in "min" units

    return list.map((r) => {
      // a different margin per rect, so the border is never a visible line
      const inset = rand(INSET_MIN, INSET_MAX) * remUnits;
      const hx = ex() / 2 - inset;
      const hy = ey() / 2 - inset;

      const t = rad(r.rot);
      const c = Math.abs(Math.cos(t));
      const s = Math.abs(Math.sin(t));
      const pad = r.thick / 2;

      // longest this rect can be at its angle and still fit
      const maxLen = Math.min(
        c > 1e-3 ? (2 * (hx - s * pad)) / c : Infinity,
        s > 1e-3 ? (2 * (hy - c * pad)) / s : Infinity,
      );
      // too long ones get shortened to a varied length, not all pinned to the edges
      const len = r.len > maxLen ? Math.max(maxLen * rand(0.7, 1), r.thick) : r.len;

      // keep the center where the whole rect still fits
      const mx = Math.max(0, hx - ((len / 2) * c + pad * s));
      const my = Math.max(0, hy - ((len / 2) * s + pad * c));

      return { ...r, len, x: clamp(r.x, -mx, mx), y: clamp(r.y, -my, my) };
    });
  }

  let rects = $state<Rect[]>([]);
  let planned: Rect[] = [];        // the full synth stack, revealed hit by hit
  let lastIndex = -1;

  // emojis: nothing until the first message, then the last message stays forever
  let progress = $state<{ p: number; to: "b" | "m" } | null>(null);
  const machineOp = $derived(progress ? (progress.to === "m" ? progress.p : 1 - progress.p) : 0);
  const breathingOp = $derived(progress ? (progress.to === "b" ? progress.p : 1 - progress.p) : 0);

  // ---- synth: one stack per sequence -------------------------------------------
  /** n hits: n - 1 bars stacked perpendicular to angle A, then one red bar on angle B */
  function buildStack(n: number): Rect[] {
    const a = rand(0, 180);
    const b = a + sign() * rand(88, 92);
    const bars = Math.max(0, n - 1);

    const s = chord(a);        // room along the stack direction
    const sv = chord(a + 90);  // room along the bars' length

    const grow = Math.random() < 0.5;
    const tMin = rand(0.008, 0.016);
    const tMax = rand(0.06, 0.12);
    const ratio = bars > 1 ? Math.pow(tMax / tMin, 1 / (bars - 1)) : 1;
    const thick = Array.from({ length: bars }, (_, i) => tMin * Math.pow(ratio, grow ? i : bars - 1 - i));

    // spread the stack over a good chunk of the available span instead of scaling the bars
    const sumThick = thick.reduce((acc, t) => acc + t, 0);
    const target = s * rand(0.35, 0.7);
    const gap = bars > 1 ? Math.max(rand(0.012, 0.04), (target - sumThick) / (bars - 1)) : 0;
    const total = sumThick + gap * Math.max(0, bars - 1);

    // center wanders left/right (or up/down) across the screen
    const ox = rand(-0.12, 0.12) * ex();
    const oy = rand(-0.12, 0.12) * ey();
    const u = { x: Math.cos(rad(a)), y: Math.sin(rad(a)) };   // the stack runs along A
    const v = { x: -u.y, y: u.x };

    const out: Rect[] = [];
    let cursor = -total / 2;
    for (const t of thick) {
      const along = cursor + t / 2;
      const across = rand(-0.12, 0.12) * sv;
      out.push({
        x: ox + u.x * along + v.x * across,
        y: oy + u.y * along + v.y * across,
        len: rand(0.45, 1.05) * sv, thick: t, rot: a + 90,       // perpendicular to A
        fill: WHITE, stroke: BLACK,
      });
      cursor += t + gap;
    }

    if (n > 0) {
      const across = rand(-0.1, 0.1) * sv;
      out.push({
        x: ox + v.x * across, y: oy + v.y * across,
        len: Math.min(Math.max(0.4, total * rand(1.15, 1.4)), s * 0.95),
        thick: rand(0.02, 0.04), rot: b + 90,                    // perpendicular to B: crosses the stack
        fill: RED, stroke: BLACK,
      });
    }
    return contain(out);
  }

  // ---- section C: a whole composition at once -----------------------------------
  /** weighted random color name, optionally skipping one */
  function pick(weights: Record<ColorName, number>, skip?: string): string {
    const entries = (Object.entries(weights) as [ColorName, number][]).filter(([k]) => PALETTE[k] !== skip);
    let r = Math.random() * entries.reduce((acc, [, wt]) => acc + wt, 0);
    for (const [k, wt] of entries) {
      r -= wt;
      if (r <= 0) return PALETTE[k];
    }
    return PALETTE[entries[entries.length - 1][0]];
  }

  function style(m: Mood): Pick<Rect, "fill" | "stroke"> {
    if (Math.random() < m.fillShare) {
      const fill = pick(m.colors);
      // mostly the default black stroke, sometimes a funky one in another color
      return { fill, stroke: Math.random() < 0.25 ? pick(m.colors, fill) : BLACK };
    }
    return { fill: "none", stroke: pick(m.colors) };   // transparent with a colored border
  }

  function compose(m: Mood): Rect[] {
    const a = rand(0, 180);
    const angles = [a, a + sign() * rand(88, 92)];
    const count = Math.round(rand(m.count[0], m.count[1]));
    const family = Array.from({ length: count }, () => (Math.random() < m.aShare ? 0 : 1));
    const nIn = [family.filter((f) => f === 0).length, family.filter((f) => f === 1).length];

    // room along each family's axis, and across it (the rects' length direction)
    const along = angles.map((g) => chord(g));
    const perp = angles.map((g) => chord(g + 90));

    // each family: its own cursor along its axis, and a tiny rotation that creeps up per rectangle
    const cursor = [-m.spread * along[0] * rand(0.8, 1.2), -m.spread * along[1] * rand(0.8, 1.2)];
    const fan = [sign() * rand(...m.fan), sign() * rand(...m.fan)];
    const twist = [0, 0];

    return contain(
      family.map((f) => {
        // uneven spacing: sometimes bunched, sometimes far apart, sometimes on top of each other
        cursor[f] += ((2 * m.spread * along[f]) / Math.max(1, nIn[f])) * rand(0, 2);
        twist[f] += fan[f];
        const dir = rad(angles[f]);
        const across = rand(-m.spread, m.spread) * 0.8 * perp[f];
        return {
          x: Math.cos(dir) * cursor[f] - Math.sin(dir) * across,
          y: Math.sin(dir) * cursor[f] + Math.cos(dir) * across,
          len: rand(...m.len), thick: rand(...m.thick),   // sizes stay unscaled
          rot: angles[f] + 90 + twist[f],
          ...style(m),
        };
      }),
    );
  }

  // ---- messages ----------------------------------------------------------------
  const CLEAR = /^clear$/i;                      // "clear"    wipe the rectangles (very first breathing hit)
  const PROGRESS = /^p(\d*\.?\d+)([bm])$/i;      // "p0.37m"   piece progress + where the crossfade ends
  const SYNTH = /^r(\d+)of(\d+)$/i;              // "r3of8"    synth hit 3 of 8
  const COMP = /^c(deep|stab|high)$/i;           // "cdeep"    a full composition

  function handle(token: string) {
    if (CLEAR.test(token)) {
      planned = [];
      lastIndex = -1;
      rects = [];
      return;
    }

    let m = PROGRESS.exec(token);
    if (m) {
      progress = { p: Math.min(Math.max(parseFloat(m[1]), 0), 1), to: m[2].toLowerCase() as "b" | "m" };
      return;
    }

    m = SYNTH.exec(token);
    if (m) {
      const i = parseInt(m[1]);
      const n = parseInt(m[2]);
      if (i === 0 || i <= lastIndex || n !== planned.length) planned = buildStack(n);
      lastIndex = i;
      rects = planned.slice(0, i + 1);
      return;
    }

    m = COMP.exec(token);
    if (m) {
      planned = [];
      lastIndex = -1;
      rects = compose(MOODS[m[1].toLowerCase()]);
    }
  }

  function onMessage(message: VisualMessage) {
    for (const token of message.info.trim().split(/\s+/)) handle(token);
  }

  onMount(() => visuals.subscribe(onMessage));
</script>

<div class="visualizer" bind:clientWidth={w} bind:clientHeight={h}>
  <svg class="rects" width={w} height={h}>
    <g transform="translate({w / 2} {h / 2})">
      {#each rects as r, i (i)}
        <rect
          x={(-r.len * min) / 2}
          y={(-r.thick * min) / 2}
          width={r.len * min}
          height={r.thick * min}
          style:fill={r.fill}
          style:stroke={r.stroke}
          stroke-width={strokeWidth}
          transform="translate({r.x * min} {r.y * min}) rotate({r.rot})"
        />
      {/each}
    </g>
  </svg>

  <div class="emojis">
    <span class="emoji" style="opacity: {breathingOp};">𖦹</span>
    <span class="emoji" style="opacity: {machineOp};">⏣</span>
  </div>
</div>

<style>
  .visualizer {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  .rects {
    position: absolute;
    inset: 0;
    z-index: 1;
    overflow: visible;
  }

  .emojis {
    position: absolute;
    inset: 0;
    z-index: 2;                       /* emojis on top */
    display: grid;
    place-items: center;
  }

  .emoji {
    grid-area: 1 / 1;                 /* both in the same cell, superimposed */
    line-height: 1;
    opacity: 0;                       /* invisible until the first progress message */
    transition-property: opacity;
    transition-timing-function: linear;
    filter:
      drop-shadow(0 0 4px rgba(255, 255, 255, 0.3))
      drop-shadow(0 0 14px rgba(255, 255, 255, 0.5));
  }
</style>