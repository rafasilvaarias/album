import { compoundValue, unit, type Point, type Rng } from "$lib/engine";

/**
 * Gestures (single, syncopated, multi, roll, random) build neutral nodes that keep
 * their grid position as floats. Nothing is rounded until `finalize` turns them into
 * schema objects. That is what lets repetition shift a whole gesture along the path
 * without losing the movement inside it.
 */

// ---- types ------------------------------------------------------------------------------

export type Drum = "k" | "s" | "h";

/** everything a gesture needs to know about one step */
export type Chars = {
  sample: number;
  /** which drum this is. Every hit and ghost reports it to the visualizer */
  letter: Drum;
  gain: { value: number; min: number };
  /** where the path is at this step */
  anchor: Point;
  /** where the path is heading from the anchor (a hit lands somewhere between anchor and anchor + drift) */
  drift: Point;
  density: number;
};

export type Hit = {
  kind: "hit";
  name: string;
  sample: number;
  letter: Drum;
  gain: number;
  delay: number;
  x: number;
  y: number;
  /** marks a strong hit: the drum letter ("k" | "s" | "h"). Sends "xk" / "xs" / "xh" */
  message?: string;
};
export type Ghost = { kind: "ghost"; letter: Drum; delay: number; x: number; y: number };
/** a step in a sequence: a hit, a ghost, silence, or a nested group of them */
export type Node = Hit | Ghost | null | Node[];

// ---- tuning ------------------------------------------------------------------------------

const GHOST_WINDOW = 1 / 4;      // ghosts land within the first quarter of a step
const RANDOM_SLOTS = 32;         // a random() gesture lives in one step split into this many slots

// ghosts pick a random gain in this range, so the visualizer gets the midpoint
const GHOST_GAIN_MIN = 0.05;
const GHOST_GAIN_MAX = 0.15;

// voice: the anchor's x slides the offset inside a base sample, y slides the duration
const VOICE_OFFSET_MAX = 0.5;    // x = 0 -> base + 0.5, x = 1 -> base + 0
const VOICE_DURATION_MIN = 0.08; // y = 0
const VOICE_DURATION_MAX = 0.5;  // y = 1

const RANDOM_MIN_GAP = 1 / 8;    // random() hits must be at least this far apart (in steps)
const RANDOM_MAX_TRIES = 20;

// ---- small helpers ----------------------------------------------------------------------

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);

/** 0.1 -> "0.1", 0.5 -> "0.5", 1 -> "1" (max 2 decimals, no trailing zeros) */
const fmt = (n: number) => String(Math.round(n * 100) / 100);

/** "k" + (0.1, 0.1) -> "k0.1x0.1y" */
const withCoords = (letter: string, x: number, y: number) =>
  `${letter}${fmt(x)}x${fmt(y)}y`;

/**
 * Visualizer messages for one hit, space separated:
 *   every hit     -> "k0.93"
 *   strong hit    -> "xk k0.93"
 */
function hitMessage(letter: Drum, gain: number, strong?: string): string {
  const out: string[] = [];
  if (strong) out.push(`x${strong.charAt(0).toLowerCase()}`);
  out.push(`${letter}${fmt(clamp01(gain))}`);
  return out.join(" ");
}

/** a value between a and b, pulled toward a. higher `power` = stronger pull */
const biased = (a: number, b: number, power: number, rng: Rng) =>
  lerp(a, b, Math.pow(rng.range(0, 1), power));

/** a point between the anchor and anchor + drift, pulled toward the anchor */
const wander = (c: Chars, power: number, rng: Rng): Point => ({
  x: biased(c.anchor.x, c.anchor.x + c.drift.x, power, rng),
  y: biased(c.anchor.y, c.anchor.y + c.drift.y, power, rng),
});

/** a point a fraction `f` of the way along the drift */
const slide = (c: Chars, f: number): Point => ({
  x: c.anchor.x + c.drift.x * f,
  y: c.anchor.y + c.drift.y * f,
});

/** a uniformly random point between the anchor and anchor + drift */
const scatter = (c: Chars, rng: Rng): Point => ({
  x: rng.range(c.anchor.x, c.anchor.x + c.drift.x),
  y: rng.range(c.anchor.y, c.anchor.y + c.drift.y),
});

export const hit = (
  name: string,
  c: Chars,
  gain: number,
  delay: number,
  at: Point,
  message?: string,
): Hit => ({
  kind: "hit",
  name,
  sample: c.sample,
  letter: c.letter,
  gain,
  delay,
  x: at.x,
  y: at.y,
  message,
});

export const ghost = (c: Chars, delay: number, rng: Rng): Ghost => {
  const at = wander(c, 0.5, rng);
  return { kind: "ghost", letter: c.letter, delay, x: at.x, y: at.y };
};

// ---- nodes -> schema ----------------------------------------------------------------------

/**
 * Turn nodes into schema objects. `shift` moves every hit across the grid first,
 * keeping the distances between hits. Rounding happens only here, in compoundValue.
 */
export function finalize(node: Node, shift: Point = { x: 0, y: 0 }): any {
  if (node === null) return null;
  if (Array.isArray(node)) return node.map((n) => finalize(n, shift));

  if (node.kind === "ghost") {
    return {
      name: ".",
      sample: 0,
      gainMin: GHOST_GAIN_MIN, gainMax: GHOST_GAIN_MAX,
      delay: node.delay,
      offset: compoundValue(node.x + shift.x, node.y + shift.y),
      duration: 1,
      attack: 0.01,
      message: hitMessage(node.letter, (GHOST_GAIN_MIN + GHOST_GAIN_MAX) / 2),
    };
  }
  const x = node.x + shift.x;
  const y = node.y + shift.y;

  return {
    name: node.name,
    sample: node.sample,
    gain: node.gain,
    delay: node.delay,
    offset: compoundValue(x, y),
    duration: 1,
    attack: 0,
    message: hitMessage(node.letter, node.gain, node.message),
  };
}

// ---- voice ---------------------------------------------------------------------------------

/**
 * One voice hit, already in schema form (it skips compoundValue: voice offsets are not
 * grid cells). `base` is the base sample (offset 0, 1, 2, ...). The anchor only adds to it:
 *   x: 0 -> +0.5 of offset, 1 -> +0
 *   y: 0 -> 0.125 duration, 1 -> 0.5
 */

const VOICE_LETTERS = ["e", "i", "a", "o", "k", "n", "u"];

export function voiceHit(base: number, anchor: Point) {
  const x = unit(anchor.x);
  const y = unit(anchor.y);
  return {
    name: "V",
    sample: 0,
    gain: 1,
    delay: 0,
    offset: base + VOICE_OFFSET_MAX * (1 - x),
    duration: lerp(VOICE_DURATION_MIN, VOICE_DURATION_MAX, y),
    probability: 1,
    message: withCoords(VOICE_LETTERS[base], x, y),
  };
}

// ---- gestures ------------------------------------------------------------------------------

export function single(c: Chars, rng: Rng): Node[] {
  const gain = biased(c.gain.value, c.gain.min, 2, rng);
  const out: Node[] = [hit("Si", c, gain, 0, wander(c, 2, rng))];
  if (rng.chance(c.density)) out.push(ghost(c, rng.range(0, GHOST_WINDOW), rng));
  return out;
}

export function syncopated(c: Chars, rng: Rng): Node[] {
  const lead: Node = rng.chance(c.density) ? ghost(c, rng.range(0, GHOST_WINDOW), rng) : null;
  const gain = biased(c.gain.value, c.gain.min, 2, rng);
  return [lead, hit("Sy", c, gain, 0, wander(c, 2, rng))];
}

export function multi(c: Chars, rng: Rng): Node[] {
  const out: Node[] = [];
  const hits = Math.floor(biased(2, 4 + 4 * c.density, 1 + (1 - c.density) * 2, rng));
  const duplet = hits % 2 === 0;

  for (let i = 0; i < hits; i++) {
    const accent = duplet ? i % 2 === 0 : i % 3 === 0;
    const window = 1 / hits / 2;

    if (!accent && !rng.chance(c.density)) {
      out.push(ghost(c, rng.range(0, window), rng));
      continue;
    }

    const delay = accent ? 0 : rng.range(0, window);
    const gain = biased(c.gain.value, c.gain.min, 1, rng);
    out.push(hit(accent ? "MU" : "mu", c, gain, delay, wander(c, 1, rng)));
  }
  return out;
}

/**
 * `steps` steps filled with fast hits. Gain and position travel from the anchor
 * toward anchor + drift across the hits (or the other way round if `inverted`).
 */
export function roll(c: Chars, steps: number, inverted: boolean, rng: Rng): Node[][] {
  const perStep = Math.floor(rng.range(4, 4 + c.density * 12));
  const total = steps * perStep;
  const hits = Math.round(biased(total, c.density * total, 1, rng));

  const out: Node[][] = [];
  for (let i = 0; i < steps; i++) {
    const micro: Node[] = [];
    for (let a = 0; a < perStep; a++) {
      const n = i * perStep + a;
      if (n >= hits) {
        micro.push(null);
        continue;
      }
      const t = n / hits;
      const f = inverted ? 1 - t : t;
      micro.push(hit("ro", c, lerp(c.gain.value, c.gain.min, f), 0, slide(c, f)));
    }
    out.push(micro);
  }
  return out;
}

function spacedTimes(count: number, steps: number, minGap: number, rng: Rng): number[] {
  const times: number[] = [];
  for (let n = 0; n < count; n++) {
    for (let attempt = 0; attempt < RANDOM_MAX_TRIES; attempt++) {
      const t = rng.range(0, steps);
      if (times.every((other) => Math.abs(other - t) >= minGap)) {
        times.push(t);
        break;
      }
    }
  }
  return times.sort((a, b) => a - b);
}

/** scattered hits at random times inside `steps` steps (all stored in the first step) */
export function random(c: Chars, steps: number, rng: Rng): Node[] {
  const max = Math.max(1, Math.floor(c.density * steps * 2));
  const wanted = rng.int(1, max);

  // never demand a gap the available room can't fit
  const minGap = Math.min(RANDOM_MIN_GAP, steps / (wanted * 2));
  const times = spacedTimes(wanted, steps, minGap, rng);
  const hits = times.length; // can be lower than `wanted` if the space was too crowded

  const micro: Node[] = times.map((time, i) => {
    const delay = time - (1 / RANDOM_SLOTS / hits) * i;
    if (!rng.chance(0.5 + c.density * 0.5)) return ghost(c, delay, rng);
    return hit("ra", c, rng.range(c.gain.min, c.gain.value), delay, scatter(c, rng));
  });

  const slots: Node[] = [micro, ...Array<Node>(RANDOM_SLOTS - 1).fill(null)];
  return [slots, ...Array<Node>(steps - 1).fill(null)];
}