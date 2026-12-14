<script lang="ts" generics="T extends TracksMap">
  import { onMount, onDestroy } from "svelte";
  import { Tween } from "svelte/motion";
  import { cubicInOut } from "svelte/easing";
  import StochasticSequencer from "./StochasticSequencer.svelte";
  import TrackMonitor from "./TrackMonitor.svelte";
  import { Player } from "$lib/engine/player.svelte";
  import type { PieceDef, TracksMap } from "$lib/engine/types";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { playlist } from "$lib/engine/playlist.svelte";
  import Tooltip from "./Tooltip.svelte";
  import Modal from "./Modal.svelte";
  import NameVersion from "./NameVersion.svelte";

  let leaveOpen = $state(false);
  let nameOpen = $state(false);

  let debug = false;

  let { piece, seed }: { piece: PieceDef<T, any>; seed?: number } = $props();

  // no playlist, or this route isn't in it → redirect home (done in onMount)
  const valid = playlist.syncToPath(page.url.pathname);
  const myIndex = playlist.index;
  let autoplay = playlist.playing; // true when arriving via a button or auto-advance

  const player = new Player(piece, seed ?? playlist.seed);
  player.onEnd = () => {
    // end of an undiscovered full play: must name the version before leaving
    if (!playlist.discovered && playlist.isLast) {
      playlist.setPlaying(false);
      nameOpen = true;
      return;
    }
    goto(playlist.next());
  };

  // resume at the saved stop point (after a reload)
  const saved = playlist.progress.stopPoint;
  if (player.built.sched.stops.some((s) => s.beat === saved)) player.resumeBeat = saved;

  // ---- curve ---------------------------------------------------------------
  const D = "M2.50018 56C2.50018 56 76.7002 2.5 199.5 2.5C322.3 2.5 395.5 56 395.5 56";

  // the path's box plus margin for ticks, labels and the counter
  const VB = { x: -50, y: -65, w: 498, h: 155 };

  let path = $state<SVGPathElement>();
  let len = $state(0);
  const ready = $derived(len > 0);

  onMount(() => {
    if (!valid) { goto("/"); return; }
    player.init();
    len = path!.getTotalLength();
  });
  onDestroy(() => player.destroy());

  // ---- responsive scale ----------------------------------------------------
  // The svg stretches to its container, so 1 viewBox unit = `scale` real pixels.
  let svgWidth = $state(400);
  const scale = $derived(Math.max(svgWidth, 1) / VB.w);

  // ---- spacing knobs -------------------------------------------------------
  const HALF_BAR   = 2.5;
  const TICK_BELOW = 0;  // tick sticking out under the bar
  const TICK_ABOVE = 16; // tick reaching above the bar (arrow tip)

  const LABEL_GAP_PX   = 6;  // arrow tip -> pause/play/move text
  const COUNTER_GAP_PX = 16; // lowest tick point -> beat counter

  const tickFrom  = -(HALF_BAR + TICK_BELOW);
  const tickTo    = HALF_BAR + TICK_ABOVE;
  const labelAt   = $derived(tickTo + LABEL_GAP_PX / scale);
  const counterAt = $derived(tickFrom - COUNTER_GAP_PX / scale);

  /** point on the curve at t∈[0,1] by arc length, with its "up" normal and tangent angle (deg) */
  function at(t: number) {
    const d = Math.min(Math.max(t, 0), 1) * len;
    const p = path!.getPointAtLength(d);
    const a = path!.getPointAtLength(Math.min(d + 1, len));
    const b = path!.getPointAtLength(Math.max(d - 1, 0));
    const ang = Math.atan2(a.y - b.y, a.x - b.x);
    return {
      x: p.x,
      y: p.y,
      nx: Math.sin(ang),
      ny: -Math.cos(ang),
      deg: (ang * 180) / Math.PI,
    };
  }
  type Pt = ReturnType<typeof at>;

  /** move k units along the normal (positive = above the curve) */
  const off = (p: Pt, k: number) => ({ x: p.x + p.nx * k, y: p.y + p.ny * k });

  // ---- progress ------------------------------------------------------------
  const total = $derived(Math.max(player.endBeat, 1));
  const progress = $derived(Math.min(player.displayBeat / total, 1));

  // glide between beats instead of jumping
  const prog = new Tween(0, { easing: cubicInOut });
  $effect(() => {
    prog.set(progress, { duration: player.playing ? 0 : 250 });
  });

  // the beat counter rides the progress point, below the curve
  const counter = $derived.by(() => {
    if (!ready) return null;
    const p = at(prog.current);
    return { ...off(p, counterAt), deg: p.deg };
  });

  // the stop at or before the current beat (closest from behind), else the first one
  const activeStop = $derived.by(() => {
    const stops = player.built.sched.stops;
    let best = stops[0];
    for (const s of stops) {
      if (s.beat <= player.displayBeat && s.beat >= best.beat) best = s;
    }
    return best;
  });

  // undiscovered: only stops behind the furthest progress (or the current one) can be used
  const unlocked = (beat: number) =>
    beat <= activeStop.beat || playlist.canMoveTo(myIndex, beat);

  const samplesLoaded = $derived(
    player.names.every((name) => player.trackLoaded[name])
  );

  // autoplay once all samples are loaded
  $effect(() => {
    if (autoplay && samplesLoaded) {
      autoplay = false;
      player.play().then(() => playlist.setPlaying(player.playing));
    }
  });

  // keep the playlist's stop point in sync with the one the UI shows
  $effect(() => {
    const beat = activeStop.beat;
    if (valid) untrack(() => playlist.setStopPoint(myIndex, beat));
  });

  // ---- stop points ---------------------------------------------------------
  const marks = $derived(
    ready
      ? player.built.sched.stops.map((s) => {
          const p = at(s.beat / total);
          return {
            beat: s.beat,
            deg: p.deg,
            base: off(p, tickFrom),
            label: off(p, labelAt),
            showLabel:
              (!player.playing || s.beat === activeStop.beat) && unlocked(s.beat),
          };
        })
      : []
  );

  function labelFor(beat: number) {
    if (player.playing) return "stop";
    return beat === player.resumeBeat ? "play" : "move";
  }

  async function onMark(beat: number) {
    if (!unlocked(beat)) return;
    if (!player.playing && beat === player.resumeBeat) await player.play();
    else player.stopAt(beat);
    playlist.setPlaying(player.playing);
  }

  // ---- leaving -------------------------------------------------------------
  function onBack(e: MouseEvent) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    if (!playlist.discovered) {
      leaveOpen = true; // undiscovered: ask first
      return;
    }
    leave();
  }

  function leave() {
    leaveOpen = false;
    const to = playlist.backLink; // read before clearing
    player.destroy();
    playlist.clear();
    goto(to);
  }

  function finishNaming() {
    const to = playlist.endLink; // /archive#seed, read before clearing
    player.destroy();
    playlist.clear();
    nameOpen = false;
    goto(to, { invalidateAll: true }); // reload archive data so the new version shows up
  }
</script>

{#if player.ready}
  {#each player.names as name (name)}
    <StochasticSequencer
      sampleSchema={player.schemas[name]}
      rng={player.rng}
      beatDuration={player.beatTime}
      metaSequenceIndex={player.runtime[name].metaSequence}
      channel={player.channel(name)}
      time={player.time}
      monitor={debug}
      onMessage={player.visuals.emit}
      bind:message={player.runtime[name].message}
      bind:reset={player.runtime[name].reset}
      bind:halt={player.runtime[name].halt}
      bind:loaded={player.trackLoaded[name]}
    />
  {/each}
{/if}

<div class="page">

  <header>
    <a class="back hoverUnderline" href={playlist.backLink} onclick={onBack}>back</a>
    <h1>{playlist.displayName}</h1>
    <h2>#{player.seed}</h2>
  </header>

  <main class="stage">
    {#if debug}
      <TrackMonitor runtime={player.runtime} />
    {:else if piece.visualizer}
      <piece.visualizer visuals={player.visuals} />
    {/if}
  </main>

  <footer class="ui">
    <svg
      class="arc"
      viewBox="{VB.x} {VB.y} {VB.w} {VB.h}"
      bind:clientWidth={svgWidth}
      style="--scale: {scale}"
      aria-label="playback progress"
    >

      <!-- stop points -->
      {#each marks as m (m.beat)}
        <g transform="translate({m.base.x} {m.base.y}) rotate({m.deg})">
          <line
            x1="0"
            y1="0"
            x2="0"
            y2={-(tickTo - tickFrom)}
            class="tick"
            class:short={!m.showLabel || !samplesLoaded}
          />
        </g>

        {#if m.showLabel && samplesLoaded}
          <text
            transform="translate({m.label.x} {m.label.y}) rotate({m.deg})"
            class="mark"
            class:move={labelFor(m.beat) === "move"}
            role="button"
            tabindex="0"
            onclick={() => onMark(m.beat)}
            onkeydown={(e) => (e.key === "Enter" || e.key === " ") && onMark(m.beat)}
          >
            {labelFor(m.beat)}
          </text>
        {/if}
      {/each}

      <defs>
        <marker
          id="stop-arrow"
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path class="arrow" d="M2 1 L8 5 L2 9" />
        </marker>
      </defs>

      <!-- base line -->
      <path bind:this={path} d={D} class="track {ready && !samplesLoaded ? 'loading' : ''}" />

      <!-- elapsed portion -->
      {#if ready && samplesLoaded}
        <path
          d={D}
          class="elapsed"
          pathLength="1"
          stroke-dasharray="1 2"
          stroke-dashoffset={1 - prog.current}
        />
      {/if}

      <!-- beat counter, rotated with the tangent -->
      {#if counter}
        <text
          transform="translate({counter.x} {counter.y}) rotate({counter.deg})"
          class="beat"
        >
          {player.displayBeat}/{player.endBeat}
        </text>
      {/if}
    </svg>

    <div>
      {#if playlist.hasPrev}
        <Tooltip text={playlist.prevName ?? ""} offset={0.5}>
          <button class="icon" aria-label="previous"
            onclick={() => goto(playlist.prev())}>
            <svg class="glyph" viewBox="0 0 11 10" fill="none" aria-hidden="true">
              <path d="M10.7062 8.72003L3.28223 5.10402V4.04803L10.7062 0.400024V1.74402L4.73823 4.56002L10.7062 7.31203V8.72003Z" fill="currentColor"/>
              <path d="M0 9.104V0H1.248V9.104H0Z" fill="currentColor"/>
            </svg>
          </button>
        </Tooltip>
      {:else}
        <button class="icon" aria-label="previous" disabled>
          <svg class="glyph" viewBox="0 0 11 10" fill="none" aria-hidden="true">
            <path d="M10.7062 8.72003L3.28223 5.10402V4.04803L10.7062 0.400024V1.74402L4.73823 4.56002L10.7062 7.31203V8.72003Z" fill="currentColor"/>
            <path d="M0 9.104V0H1.248V9.104H0Z" fill="currentColor"/>
          </svg>
        </button>
      {/if}

      <p>{piece.name}</p>

      {#if playlist.canNext}
        <Tooltip text={playlist.nextName ?? "End"} offset={0.5}>
          <button class="icon" aria-label="next" onclick={() => goto(playlist.next())}>
            <svg class="glyph" viewBox="0 0 11 10" fill="none" aria-hidden="true">
              <path d="M-4.76837e-07 8.72003L7.424 5.10402V4.04803L-4.76837e-07 0.400024V1.74402L5.968 4.56002L-4.76837e-07 7.31203V8.72003Z" fill="currentColor"/>
              <path d="M10.7062 9.104V0H9.45823V9.104H10.7062Z" fill="currentColor"/>
            </svg>
          </button>
        </Tooltip>
      {:else}
        <button class="icon" aria-label="next" disabled>
          <svg class="glyph" viewBox="0 0 11 10" fill="none" aria-hidden="true">
            <path d="M-4.76837e-07 8.72003L7.424 5.10402V4.04803L-4.76837e-07 0.400024V1.74402L5.968 4.56002L-4.76837e-07 7.31203V8.72003Z" fill="currentColor"/>
            <path d="M10.7062 9.104V0H9.45823V9.104H10.7062Z" fill="currentColor"/>
          </svg>
        </button>
      {/if}
    </div>
  </footer>

  <Modal bind:open={leaveOpen} title="Are you sure?">
    If you leave now the current progress in this version will be lost.
    <br><br>
    With 11.881.376 versions, it is rather unlikely you will hear this exact version again.
    {#snippet actions()}
      <button class="secondary hoverUnderline" onclick={() => (leaveOpen = false)}>Cancel</button>
      <button class="danger" onclick={leave}>I understand, leave</button>
    {/snippet}
  </Modal>

  <NameVersion bind:open={nameOpen} seed={player.seed} onsaved={finishNaming} />
</div>

<style>
  .page {
    display: flex;
    flex-direction: column;
    height: calc(100dvh - 2 * var(--bodyPadding));
  }

  header {
    z-index: 2;
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.25rem;
    position: relative;

    h2 {
      color: var(--offWhite);
    }

    &::before {
      content: "";
      position: absolute;
      z-index: -1;
      pointer-events: none;
      top: calc(-1 * var(--bodyPadding));
      left: 50%;
      width: 32rem;
      height: 10rem;
      transform: translateX(-50%);
      background: radial-gradient(
        ellipse 50% 100% at 50% 0%,
        var(--black) 0%,

        transparent 100%
      );
    }

    &::after {
      content: "";
      position: absolute;
      z-index: -2; /* behind the black gradient (-1) */
      pointer-events: none;
      top: calc(-1 * var(--bodyPadding));
      left: 50%;
      width: 100vw;
      height: 14rem;
      transform: translateX(-50%);
      backdrop-filter: blur(5px);
      -webkit-backdrop-filter: blur(5px);
      mask-image: radial-gradient(
        ellipse 50% 100% at 50% 0%,
        var(--black) 40%,
        transparent 100%
      );
      -webkit-mask-image: radial-gradient(
        ellipse 50% 100% at 50% 0%,
        var(--black) 40%,
        transparent 100%
      );
    }
  }

  .back {
    position: absolute;
    top: 0;
    left: 0;
    color: var(--offWhite);
  }

  .stage {
    flex: 1;
    min-height: 0;       /* lets it shrink instead of overflowing */
    position: relative;  /* the visualizer's absolute inset: 0 fills this */
  }

  /* footer: fills the screen width up to 25rem, centered at the bottom */
  .ui {
    z-index: 2;
    flex: none;
    box-sizing: border-box;
    width: min(100%, 25rem);
    margin: 0 auto;
    padding: 0 1rem;
    display: flex;
    flex-direction: column;
    position: relative;

    &::before {
      content: "";
      position: absolute;
      z-index: -1;
      pointer-events: none;
      bottom: calc(-1 * var(--bodyPadding));
      left: 50%;
      width: 58rem;
      height: 20rem;
      transform: translateX(-50%);
      background: radial-gradient(
        ellipse 50% 100% at 50% 100%,
        var(--black) 0%,
        transparent 100%
      );
    }
    
    &::after {
        content: "";
        position: absolute;
        z-index: -2; /* behind the black gradient (-1) */
        pointer-events: none;
        bottom: calc(-1 * var(--bodyPadding));
        left: 50%;
        width: 100vw;
        height: 14rem;
        transform: translateX(-50%);
        backdrop-filter: blur(5px);
        -webkit-backdrop-filter: blur(5px);
        mask-image: radial-gradient(
          ellipse 50% 100% at 50% 100%,
          var(--black) 40%,
          transparent 100%
        );
        -webkit-mask-image: radial-gradient(
          ellipse 50% 100% at 50% 100%,
          var(--black) 40%,
          transparent 100%
        );
      }

    > div {
      display: flex;
      flex-direction: row;
      justify-content: space-between;

      > p {
        width: fit-content;
        margin: 0px;
      }
    }
  }

  .glyph {
    display: block;
    width: calc(var(--tSize1) * 11 / 16);
    height: calc(var(--tSize1) * 10 / 16);
  }

  .icon {
    display: grid;
    place-items: center;
    margin: 0;
    padding: 0;
    background: none;
    border: 0;
    color: var(--white);
    cursor: pointer;
  }
  .icon:disabled {
    color: var(--offBlack);
    cursor: default;
  }
  .icon:focus-visible {
    outline: 1px solid var(--white);
    outline-offset: 0.25rem;
  }

  .arc {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }

  .track {
    fill: none;
    stroke: var(--offBlack);
    stroke-width: 5;
    stroke-linecap: round;
  }

  .elapsed {
    fill: none;
    stroke: var(--white);
    stroke-width: 5;
    stroke-linecap: round;
  }

  .tick {
    stroke: var(--offBlack);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
    transform-origin: 0 0;
    transform: scaleY(1);
    transition: var(--quickTransition);
  }
  .tick.short {
    transform: scaleY(0.65); /* shrinks toward the bar */
  }

  .arrow {
    fill: none;
    stroke: var(--offWhite);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }

  /* text: divide by the svg scale so it's always a real 1rem on screen */
  .beat,
  .mark {
    font-weight: 400;
    text-anchor: middle;
    user-select: none;
  }

  .beat {
    fill: var(--offWhite);
    dominant-baseline: hanging;
    font-size: calc(var(--tSize0) / var(--scale));
  }

  .mark {
    fill: var(--white);
    cursor: pointer;
    outline: none;
    font-size: calc(var(--tSize05) / var(--scale));
  }
  .mark.move {
    fill: var(--offWhite);
  }
  .mark:hover,
  .mark:focus-visible {
    text-decoration: underline;
    text-underline-offset: 0.2rem;
  }

  .loading {
    animation: loading 1.5s linear infinite;
  }

  @keyframes loading {
    0%   { stroke: var(--offBlack); }
    50%  { stroke: var(--gray); }
    100% { stroke: var(--offBlack); }
  }
</style>