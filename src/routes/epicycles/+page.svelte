<script lang="ts">
  import { onMount } from "svelte";
  import { replaceState } from "$app/navigation";
  import * as Tone from "tone";
  import { coordinates, tangent, makeEpicycles, unit, type Epicycle } from "$lib/engine";

  // =====================================================================================
  //  TWEAKABLES: change these and nothing else
  // =====================================================================================

  // ---- sample files ---------------------------------------------------------------------
  /** the kick / snare files are an 8x8 grid of slices */
  const GRID = 8;
  /** every slice is this many beats long (same as the engine's compoundValue) */
  const BEATS_PER_CELL = 2;
  /**
   * Length of one "beat" inside the files (piece: 142 bpm, subdivision 2).
   * Offsets are multiplied by this, not by the live tempo, so the tempo slider
   * never moves a hit onto the wrong slice.
   */
  const SAMPLE_STEP = 60 / 142 / 2;

  // ---- controls: options and starting values --------------------------------------------
  // The share link stores the POSITION in these lists, so append new options at the end
  // instead of reordering (TARGETS can hold at most 10 entries).
  const TEMPO = { min: 40, max: 200, default: 142 };
  const STEP_OPTIONS = [8, 16, 32, 64];
  const DEFAULT_STEPS = 16;
  const SUBDIVISION_OPTIONS = [1, 2, 3, 4];
  const DEFAULT_SUBDIVISION = 1;

  // ---- playback ---------------------------------------------------------------------------
  const MASTER_GAIN = 0.9;
  /** subdivision hits play at this fraction of the gain a normal hit would have */
  const SUB_GAIN = 0.4;
  /** play forward, then backward over the main points (the tangent hits always follow their point) */
  const PING_PONG = true;
  /** true: the first and last point play twice at the turnaround */
  const PING_PONG_REPEAT_ENDS = false;
  /** shortest a hit may be, in seconds */
  const MIN_DURATION = 0.02;
  /** silence kept at the end of a hit so the release never clicks, in seconds */
  const TAIL = 0.005;

  // ---- what an axis does to each Sample field ---------------------------------------------
  // [value when the axis is at 0, value when it is at 1]. Swap them to invert an axis.
  const RANGES = {
    gain:        [1, 0.2],
    probability: [1, 0],
    delay:       [0, 0.25],      // in steps
    duration:    [0.5, 0.02],     // in steps
    attack:      [0, 0.15],     // seconds
    decay:       [0, 1],  // seconds
    offset:      [0, GRID * GRID * BEATS_PER_CELL - BEATS_PER_CELL], // beats; the last cell is the end of the file
  } as const;

  /** what a field is when no axis drives it (these are what finalize() writes for a hit) */
  const UNDRIVEN = { gain: 1, probability: 1, delay: 0, duration: 1, attack: 0, decay: 0.001 };

  // =====================================================================================

  const MAX = GRID - 1e-9;
  const MAX_OFFSET = RANGES.offset[1];
  const SEED_MAX = 36 ** 5; // seeds stay at 5 characters or fewer in the link

  const URLS = {
    kick: "/samples/piece-02/kick.mp3",
    snare: "/samples/piece-02/snare.mp3",
    hiHat: "/samples/piece-02/hiHat.mp3",
  } as const;
  type Role = keyof typeof URLS;
  const ROLES: Role[] = ["kick", "snare", "hiHat"];

  const cell = (v: number) => Math.floor(Math.max(0, Math.min(MAX, v)));
  const lerp = (r: readonly [number, number], u: number) => r[0] + (r[1] - r[0]) * u;

  // ---- the Sample fields an axis can drive ----------------------------------------------

  type Target =
    | "none" | "sampleX" | "sampleY" | "offset"
    | "probability" | "gain" | "delay" | "duration" | "attack" | "decay";

  const TARGETS: { id: Target; label: string }[] = [
    { id: "sampleX", label: "sampleX" },
    { id: "sampleY", label: "sampleY" },
    { id: "offset", label: "offset" },
    { id: "gain", label: "gain" },
    { id: "probability", label: "probability" },
    { id: "delay", label: "delay" },
    { id: "duration", label: "duration" },
    { id: "attack", label: "attack" },
    { id: "decay", label: "decay" },
    { id: "none", label: "nothing" },
  ];

  const DEFAULT_X: Target = "sampleX";
  const DEFAULT_Y: Target = "sampleY";

  /** the Sample fields of one hit */
  type Voice = {
    offset: number;       // in sample beats
    probability: number;
    gain: number;
    delay: number;        // in steps
    duration: number;     // in steps
    attack: number;       // seconds
    decay: number;        // seconds
  };

  function voiceFor(x: number, y: number, xt: Target, yt: Target): Voice {
    const v: Voice = { offset: 0, ...UNDRIVEN };

    const apply = (t: Target, value: number) => {
      const u = unit(value);
      switch (t) {
        // column / row of the grid, added to the offset (columns are 2 beats, rows are 16)
        case "sampleX":     v.offset += cell(value) * BEATS_PER_CELL; break;
        case "sampleY":     v.offset += cell(value) * BEATS_PER_CELL * GRID; break;
        case "offset":      v.offset += lerp(RANGES.offset, u); break;
        case "probability": v.probability = lerp(RANGES.probability, u); break;
        case "gain":        v.gain = lerp(RANGES.gain, u); break;
        case "delay":       v.delay = lerp(RANGES.delay, u); break;
        case "duration":    v.duration = lerp(RANGES.duration, u); break;
        case "attack":      v.attack = lerp(RANGES.attack, u); break;
        case "decay":       v.decay = lerp(RANGES.decay, u); break;
      }
    };

    apply(xt, x);
    apply(yt, y);
    v.offset = Math.min(v.offset, MAX_OFFSET);
    return v;
  }

  // ---- state --------------------------------------------------------------------------

  // a fixed starting seed keeps the server and client render identical;
  // onMount swaps in the seed from the link, or a random one
  let seed = $state(1);

  let role = $state<Role>("kick");
  let xTarget = $state<Target>(DEFAULT_X);
  let yTarget = $state<Target>(DEFAULT_Y);
  let bpm = $state(TEMPO.default);
  let steps = $state(DEFAULT_STEPS);
  let subdivision = $state(DEFAULT_SUBDIVISION);

  let loaded = $state(false);
  let playing = $state(false);
  /** index into `layout.hits` of the hit that is sounding */
  let current = $state(-1);

  const targetLabel = (id: Target) => TARGETS.find((t) => t.id === id)?.label ?? "";

  function mulberry32(a: number) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const randomSeed = () => Math.floor(Math.random() * SEED_MAX);
  const generate = () => (seed = randomSeed());

  const epicycles = $derived.by<Epicycle[]>(() => {
    const r = mulberry32(seed);
    return makeEpicycles({ range: (a, b) => a + r() * (b - a) });
  });

  type Hit = { x: number; y: number; main: boolean };
  type Segment = { x1: number; y1: number; x2: number; y2: number };

  /**
   * Every step has an anchor and a tangent (where the path heads from the anchor).
   * With subdivision n the step is played as n hits spread evenly along the tangent:
   * the first on the anchor, the last at anchor + tangent (n = 2: anchor, then the
   * end of the tangent; n = 3: anchor, middle, end; n = 1: just the anchor).
   * Hit index = step * subdivision + k.
   */
  const layout = $derived.by(() => {
    const hits: Hit[] = [];
    const segments: Segment[] = [];

    for (let i = 0; i < steps; i++) {
      const progress = i / steps;
      const a = coordinates(progress, epicycles);
      const t = tangent(progress, epicycles);

      segments.push({ x1: a.x, y1: GRID - a.y, x2: a.x + t.x, y2: GRID - (a.y + t.y) });

      for (let k = 0; k < subdivision; k++) {
        const f = subdivision === 1 ? 0 : k / (subdivision - 1);
        hits.push({ x: a.x + t.x * f, y: a.y + t.y * f, main: k === 0 });
      }
    }
    return { hits, segments };
  });

  const curve = $derived(
    Array.from({ length: 201 }, (_, i) => coordinates(i / 200, epicycles))
      .map((p, i) => `${i === 0 ? "M" : "L"}${p.x},${GRID - p.y}`)
      .join(" "),
  );

  /**
   * The order the steps are played in. Forward, then (ping pong) backward over the main
   * points only. Subdivision hits are not part of this: each step always plays its
   * anchor first and then its tangent hits, whichever way the path is running.
   */
  function playOrder(n: number): number[] {
    const forward = Array.from({ length: n }, (_, i) => i);
    if (!PING_PONG || n < 2) return forward;

    const back: number[] = [];
    const from = PING_PONG_REPEAT_ENDS ? n - 1 : n - 2;
    const to = PING_PONG_REPEAT_ENDS ? 0 : 1;
    for (let i = from; i >= to; i--) back.push(i);
    return [...forward, ...back];
  }
  const order = $derived(playOrder(steps));

  // ---- share link ---------------------------------------------------------------------
  // #<bpm: 2 chars><drum><steps><subdivision><x><y: 1 digit each><seed>
  // e.g. #3y01101k2f9a = 142 bpm, kick, 16 hits, subdivision 1, x on sampleX, y on sampleY, seed k2f9a.
  // Targets are numbered by their position in TARGETS (0 = sampleX, 1 = sampleY, ...).

  function encodeState(): string {
    const digits = [
      ROLES.indexOf(role),
      STEP_OPTIONS.indexOf(steps),
      subdivision,
      TARGETS.findIndex((t) => t.id === xTarget),
      TARGETS.findIndex((t) => t.id === yTarget),
    ].join("");
    return Math.round(bpm).toString(36).padStart(2, "0") + digits + seed.toString(36);
  }

  /** returns false (and changes nothing) if the text is not a valid link */
  function applyHash(raw: string): boolean {
    const m = /^([0-9a-z]{2})(\d)(\d)(\d)(\d)(\d)([0-9a-z]+)$/.exec(raw);
    if (!m) return false;

    const nextBpm = parseInt(m[1], 36);
    const nextRole = ROLES[+m[2]];
    const nextSteps = STEP_OPTIONS[+m[3]];
    const nextSub = +m[4];
    const nextX = TARGETS[+m[5]]?.id;
    const nextY = TARGETS[+m[6]]?.id;
    const nextSeed = parseInt(m[7], 36);

    if (
      nextBpm < TEMPO.min || nextBpm > TEMPO.max ||
      !nextRole || !nextSteps || !SUBDIVISION_OPTIONS.includes(nextSub) ||
      !nextX || !nextY || Number.isNaN(nextSeed)
    ) return false;

    bpm = nextBpm;
    role = nextRole;
    steps = nextSteps;
    subdivision = nextSub;
    xTarget = nextX;
    yTarget = nextY;
    seed = nextSeed;
    return true;
  }

  let mounted = $state(false);

  // keep the address bar in sync with every setting
  $effect(() => {
    const hash = `#${encodeState()}`;
    if (!mounted) return;
    try {
      replaceState(hash, {});
    } catch {
      history.replaceState(history.state, "", hash);
    }
  });

  // ---- audio --------------------------------------------------------------------------

  let master: Tone.Gain | undefined;
  let buffers: Record<Role, Tone.ToneAudioBuffer> | undefined;
  let step = 0;

  const voiceAt = (e: number) => {
    const hits = layout.hits;
    const h = hits[e % hits.length];
    return voiceFor(h.x, h.y, xTarget, yTarget);
  };

  /**
   * Same playback maths as the sequencer's scheduleQueue. `e` is the hit's index in
   * layout.hits and `next` the one that plays after it (it ends this hit).
   */
  function playHit(e: number, next: number, time: number, stepSec: number, subSec: number) {
    Tone.getDraw().schedule(() => (current = e), time);
    if (!buffers || !master) return;

    const v = voiceAt(e);
    if (Math.random() > v.probability) return; // engine: plays when rng() <= probability

    const delay = v.delay * stepSec;
    const start = time + delay;

    // a hit ends when the next one starts (hits are evenly spaced, one sub-slot apart)
    const nextDelay = voiceAt(next).delay * stepSec;
    const timeToNext = subSec + nextDelay - delay;

    const dur = Math.max(MIN_DURATION, Math.min(v.duration * stepSec, timeToNext));

    const gain = v.gain * (layout.hits[e % layout.hits.length].main ? 1 : SUB_GAIN);
    const attack = Math.max(0, Math.min(v.attack, dur - TAIL));
    const decay = Math.max(0, Math.min(v.decay, dur - attack - TAIL));

    const player = new Tone.Player(buffers[role]);
    const env = new Tone.Gain(0);
    player.chain(env, master);

    const g = env.gain;
    if (attack === 0) {
      g.setValueAtTime(gain, start);
    } else {
      g.setValueAtTime(0, start);
      g.linearRampToValueAtTime(gain, start + attack);
    }
    g.setValueAtTime(gain, start + dur - decay - TAIL);
    g.linearRampToValueAtTime(0, start + dur - TAIL);

    player.onstop = () => setTimeout(() => { player.dispose(); env.dispose(); }, 50);
    player.start(start, v.offset * SAMPLE_STEP, dur);
  }

  function tick(time: number) {
    const pos = step % order.length;
    step++;

    const stepSec = 60 / Tone.getTransport().bpm.value / 2;
    const subSec = stepSec / subdivision;

    const first = order[pos] * subdivision;
    const nextFirst = order[(pos + 1) % order.length] * subdivision;

    for (let k = 0; k < subdivision; k++) {
      const next = k < subdivision - 1 ? first + k + 1 : nextFirst;
      playHit(first + k, next, time + k * subSec, stepSec, subSec);
    }
  }

  async function play() {
    if (playing || !loaded) return;
    await Tone.start();
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    transport.bpm.value = bpm;
    step = 0;
    transport.scheduleRepeat(tick, "8n", 0);
    transport.start("+0.05");
    playing = true;
  }

  function stop() {
    const transport = Tone.getTransport();
    transport.stop();
    transport.cancel();
    Tone.getDraw().cancel();
    playing = false;
    current = -1;
  }

  $effect(() => {
    Tone.getTransport().bpm.value = bpm;
  });

  onMount(() => {
    if (!applyHash(location.hash.slice(1))) seed = randomSeed();
    mounted = true;

    master = new Tone.Gain(MASTER_GAIN).toDestination();
    buffers = {
      kick: new Tone.ToneAudioBuffer(URLS.kick),
      snare: new Tone.ToneAudioBuffer(URLS.snare),
      hiHat: new Tone.ToneAudioBuffer(URLS.hiHat),
    };
    Tone.loaded()
      .then(() => (loaded = true))
      .catch((e) => console.error("failed to load samples", e));

    return () => {
      stop();
      master?.dispose();
      buffers?.kick.dispose();
      buffers?.snare.dispose();
    };
  });
</script>

<!-- pasting a different link into the same tab -->
<svelte:window onhashchange={() => applyHash(location.hash.slice(1))} />

<main>
  <div class="plot">
    <svg viewBox="-0.3 -0.3 {GRID + 0.6} {GRID + 0.6}" role="img" aria-label="Path across the 8 by 8 sample grid">
      {#each Array(GRID + 1) as _, k}
        <line class="grid" x1={k} y1="0" x2={k} y2={GRID} />
        <line class="grid" x1="0" y1={k} x2={GRID} y2={k} />
      {/each}

      <!-- tangents: secondary, behind the path -->
      {#each layout.segments as s}
        <line class="tangent" x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />
      {/each}

      <path class="curve" d={curve} />

      <!-- sub hits first, so the main hits sit on top -->
      {#each layout.hits as h}
        {#if !h.main}
          <circle class="dot sub" cx={h.x} cy={GRID - h.y} r="0.03" />
        {/if}
      {/each}
      {#each layout.hits as h}
        {#if h.main}
          <circle class="dot main" cx={h.x} cy={GRID - h.y} r="0.05" />
        {/if}
      {/each}

      <!-- the sounding hit goes last so it is never hidden (SVG ignores z-index) -->
      {#if layout.hits[current]}
        {@const h = layout.hits[current]}
        <circle class="dot now" cx={h.x} cy={GRID - h.y} r={h.main ? 0.055 : 0.035} />
      {/if}
    </svg>
  </div>

  <form class="controls" onsubmit={(e) => e.preventDefault()}>
    <div class="row">
      <button type="button" onclick={generate}>New path</button>
      <button type="button" class="play" class:active={playing} onclick={playing ? stop : play} disabled={!loaded}>
        {!loaded ? "Loading samples…" : playing ? "Stop" : "Play"}
      </button>
    </div>

    <div class="row">
      <label>
        Drum
        <span class="pick">
          <span class="face">{role === "kick" ? "Kick" : role === "snare" ? "Snare" : "Hi-hat"}<span class="upDownArrow">↕</span></span>
          <select bind:value={role}>
            <option value="kick">Kick</option>
            <option value="snare">Snare</option>
            <option value="hiHat">Hi-hat</option>
          </select>
        </span>
      </label>
      <label>
        Hits in loop
        <span class="pick">
          <span class="face">{steps}<span class="upDownArrow">↕</span></span>
          <select bind:value={steps}>
            {#each STEP_OPTIONS as n}<option value={n}>{n}</option>{/each}
          </select>
        </span>
      </label>
      <label>
        Subdivision
        <span class="pick">
          <span class="face">{subdivision}<span class="upDownArrow">↕</span></span>
          <select bind:value={subdivision}>
            {#each SUBDIVISION_OPTIONS as n}<option value={n}>{n}</option>{/each}
          </select>
        </span>
      </label>
    </div>

    <label class="slider">
      Tempo <output>{bpm} bpm</output>
      <input type="range" min={TEMPO.min} max={TEMPO.max} step="1" bind:value={bpm} />
    </label>

    <div class="row">
      <label>
        X axis drives
        <span class="pick">
          <span class="face">{targetLabel(xTarget)}<span class="upDownArrow">↕</span></span>
          <select bind:value={xTarget}>
            {#each TARGETS as t}<option value={t.id}>{t.label}</option>{/each}
          </select>
        </span>
      </label>
      <label>
        Y axis drives
        <span class="pick">
          <span class="face">{targetLabel(yTarget)}<span class="upDownArrow">↕</span></span>
          <select bind:value={yTarget}>
            {#each TARGETS as t}<option value={t.id}>{t.label}</option>{/each}
          </select>
        </span>
      </label>
    </div>
  </form>
</main>

<style>
  main {
    display: grid;
    grid-template-columns: minmax(280px, 560px) minmax(260px, 380px);
    gap: 2rem;
    align-items: start;
    justify-content: center;
  }

  svg {
    width: 100%;
    height: auto;
    aspect-ratio: 1;
    display: block;
    background: var(--black);
  }
  .grid {
    stroke: var(--black2);
    stroke-width: 0.02;
  }
  .curve {
    fill: none;
    stroke: var(--gray);
    stroke-width: 0.02;
    stroke-linejoin: round;
  }
  .tangent {
    stroke: #1b1b1b;
    stroke-width: 0.02;
  }
  .dot.main {
    fill: var(--offWhite);
  }
  .dot.sub {
    fill: var(--offBlack);
  }
  .dot.now {
    fill: var(--white);
  }

  .controls {
    display: grid;
    gap: 1.25rem;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    align-items: end;
  }
  label {
    display: grid;
    gap: 0.35rem;
    font-size: var(--tSize05);
    color: var(--offWhite);
  }
  .slider {
    grid-template-columns: 1fr auto;
  }
  .slider input {
    grid-column: 1 / -1;
  }
  output {
    font-variant-numeric: tabular-nums;
    color: var(--white);
  }
  input[type="range"] {
    accent-color: var(--white);
  }

  select {
    font-size: var(--tSize05);
    color: var(--white);
    background: var(--black3);
    border: 1px solid var(--offBlack);
    border-radius: 0;
    padding: 0.5rem 0.75rem;
    transition: var(--quickTransition);
  }

  .pick {
    position: relative;
    display: inline-block;
  }
  .upDownArrow {
    margin-left: 1rem;
  }

  /* same as the archive's filter select, on every screen size: a button-looking face
     is shown and the real select is stretched invisibly over it, so a click opens the picker */
  .face {
    display: block;
    padding: 0.5rem 0.8rem;
    border: 1px solid var(--offBlack);
    border-radius: 0.25rem;
    background: var(--black);
    color: var(--white);
    font-size: var(--tSize1);
    white-space: nowrap;
    transition: var(--quickTransition);
  }
  .pick:hover .face {
    background: var(--black2);
  }
  .pick select {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
    font-size: 16px; /* prevents iOS Safari zoom on focus */
  }

  /* same look as the archive's filter buttons */
  button {
    font-size: var(--tSize1);
    padding: 0.5rem 0.8rem;
    border: 1px solid var(--offBlack);
    border-radius: 0.25rem;
    background: var(--black);
    color: var(--white);
    cursor: pointer;
    transition: var(--quickTransition);
  }
  button:hover:not(:disabled),
  button.active {
    background: var(--black2);
  }
  button.play {
    min-width: 9rem;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  button:focus-visible,
  input:focus-visible,
  select:focus-visible {
    outline: 1px solid var(--white);
    outline-offset: 2px;
  }

  @media (max-width: 720px) {
    main {
      grid-template-columns: 1fr;
    }
  }
</style>