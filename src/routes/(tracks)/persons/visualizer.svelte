<script lang="ts">
  import { onMount } from "svelte";
  import type { VisualMessage } from "$lib/engine/visualizer";

  let { visuals }: { visuals: { subscribe: (fn: (m: VisualMessage) => void) => () => void } } = $props();

  // ---- tuning ---------------------------------------------------------------
  const PHOTO_COUNT = 6;
  const SIZE_MIN = 0.2;          // box width/height, fraction of the visualizer
  const SIZE_MAX = 0.7;

  // lock cycle: zoom multiplier per hit, different for every track and for x vs y
  const LOCK_INC_X = [1.01, 1.02, 1.04, 1.005];
  const LOCK_INC_Y = [1.05, 1.002, 1.009, 1.015];
  const ZOOM_CAP = 200;

  // section B: gnarly range (crop only, so never below 1)
  const B_ZOOM_MIN = 1;
  const B_ZOOM_MAX = 12;
  const B_FLIP_CHANCE = 0.15;

  // section B placement: how far from the center a photo may land (percent of the visualizer)
  const B_SPREAD = 30;      // 30 -> positions stay between 20% and 80%
  const B_CENTER_BIAS = 2;  // 1 = uniform, higher = pulled harder toward the center
  const B_ROTATION = 2;     // degrees, -2..2

  /** a value around 50, within ±B_SPREAD, pulled toward 50 */
  const nearCenter = () => {
    const dir = Math.random() < 0.5 ? -1 : 1;
    return 50 + dir * B_SPREAD * Math.pow(Math.random(), B_CENTER_BIAS);
  };

  const TOKEN = /^([1-4])([alb])$/i;

  const rand = (a: number, b: number) => a + Math.random() * (b - a);
  // log-uniform, so mild crops and extreme ones are equally likely
  const randZoom = () => Math.exp(rand(Math.log(B_ZOOM_MIN), Math.log(B_ZOOM_MAX)));

  type Person = {
    src: string;
    wFrac: number;
    hFrac: number;
    lockX: number; // accumulated zoom during the lock cycle
    lockY: number;
  };

  let box: HTMLDivElement;
  let img: HTMLImageElement;
  let people: Person[] = [];
  let currentSrc = "";

  function setup() {
    const pool = Array.from({ length: PHOTO_COUNT }, (_, i) => i + 1);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    people = pool.slice(0, 4).map((n) => ({
      src: `/persons/${n}.webp`,
      wFrac: rand(SIZE_MIN, SIZE_MAX),
      hFrac: rand(SIZE_MIN, SIZE_MAX),
      lockX: 1,
      lockY: 1,
    }));
    // preload so switching never flashes
    for (const p of people) new Image().src = p.src;
  }

  /**
   * The only thing that touches the img. The box (width, height, position) stays fixed.
   * Zoom scales the element, then clip-path cuts it back to the original box, so the
   * visible rectangle never changes size and the photo inside it is cropped and stretched.
   * zx / zy are >= 1 in size; the sign only flips the picture.
   */
  function show(p: Person, xPct: number, yPct: number, zx: number, zy: number, rot = 0) {
    if (currentSrc !== p.src) {
      img.src = p.src;
      currentSrc = p.src;
    }
    const ax = Math.max(1, Math.abs(zx));
    const ay = Math.max(1, Math.abs(zy));
    const insetX = ((1 - 1 / ax) / 2) * 100;
    const insetY = ((1 - 1 / ay) / 2) * 100;

    const s = img.style;
    s.width = `${p.wFrac * box.clientWidth}px`;
    s.height = `${p.hFrac * box.clientHeight}px`;
    s.left = `${xPct}%`;
    s.top = `${yPct}%`;
    s.clipPath = `inset(${insetY}% ${insetX}% ${insetY}% ${insetX}%)`;
    s.transform = `translate(-50%, -50%) rotate(${rot}deg) scale(${zx < 0 ? -ax : ax}, ${zy < 0 ? -ay : ay})`;
    s.opacity = "1";
  }

  function handle(token: string) {
    const m = TOKEN.exec(token);
    if (!m) return;
    const t = parseInt(m[1], 10) - 1;
    const phase = m[2].toLowerCase();
    const p = people[t];
    if (!p) return;

    if (phase === "a") {
      // section A, sparse hit: centered, no zoom, forget any earlier lock zoom
      p.lockX = 1;
      p.lockY = 1;
      show(p, 50, 50, 1, 1);
    } else if (phase === "l") {
      // locked cycle: every hit crops in more, x and y at different rates
      p.lockX = Math.min(p.lockX * LOCK_INC_X[t], ZOOM_CAP);
      p.lockY = Math.min(p.lockY * LOCK_INC_Y[t], ZOOM_CAP);
      show(p, 50, 50, p.lockX, p.lockY);
    } else {
      // section B: random position near the center, slight tilt, over-the-top crop
      const fx = Math.random() < B_FLIP_CHANCE ? -1 : 1;
      const fy = Math.random() < B_FLIP_CHANCE ? -1 : 1;
      show(
        p,
        nearCenter(),
        nearCenter(),
        randZoom() * fx,
        randZoom() * fy,
        rand(-B_ROTATION, B_ROTATION),
      );
    }
  }

  function onMessage(message: VisualMessage) {
    for (const token of message.info.trim().split(/\s+/)) handle(token);
  }

  onMount(() => {
    setup();
    return visuals.subscribe(onMessage);
  });
</script>

<div class="visualizer" bind:this={box}>
  <img class="shadow" bind:this={img} alt="" />
</div>

<style>
  .visualizer {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }

  img {
    position: absolute;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    object-fit: cover; /* the photo always fills the whole element */
    opacity: 0;        /* hidden until the first message */
    will-change: transform, clip-path;
    border-radius: 0.25rem;
  }
</style>