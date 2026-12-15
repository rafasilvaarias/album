import {
  coordinates, unit, makeEpicycles,
  type Rng, type Mutation, type Epicycle,
} from "$lib/engine";

// ---- constants --------------------------------------------------------------------------

export const STEPS_PER_SEQUENCE = 8;      // one bar = 8 steps (the musical unit; Part.sequences counts bars)
const FULL_STEPS = 4;                     // steps in a normal sequence (scheduling)
const FIRST_STEPS = 1;                    // steps in the first sequence of a phase
const LAST_STEPS = 3;                     // steps in the last sequence of a phase (1 + 3 = 4, so it lines up)

const INDEXES_PER_STEP = 8;               // each step holds 8 indexes (was 16, it was lagging)
const OFFSET_DIVISIONS = INDEXES_PER_STEP; // index -> offset in increments of 1/8
const NOTE_DURATION = INDEXES_PER_STEP;    // a note that keeps playing (was 16)
const TOTAL_INDEXES = STEPS_PER_SEQUENCE * INDEXES_PER_STEP; // 0..63 -> offsets 0 .. 7 + 7/8

const BREATHING_SEQUENCE_START = 1;       // id of the first breathing sequence

const STRONG_STEPS = [4, 6];              // zero-based indexes inside a step (was [8, 12])
const RHYTHM_PICKS = [0, 1, 1, 1, 2, 2, 2]; // early slices of the step (was 0..5 over 16)
const RHYTHM_EXTRA_FROM = 2;              // "rarely, any index after this" (was 4)

/**
 * How a move travels from its start point to its end point:
 *  - "absolute":    every index jumps from its first value straight to its last value, once
 *  - "progressive": every index climbs (or falls) one unit at a time through the values in between
 */
type CrossoverMode = "absolute" | "progressive";

/** the kinds of point a piece can pass through */
type PointKind = "default" | "rhythm" | "random";

/**
 * The piece is a list of parts, played in order, starting from the default point.
 *  - hold: stay on the current point for `sequences` bars (no motion)
 *  - move: travel from the current point to a new point of kind `to`, using `mode`,
 *          over `sequences` bars. Every move gets its own epicycles.
 * `sequences` is the length in bars (1 bar = 8 steps). How the steps are grouped into
 * engine sequences is a separate matter, see sequenceLengths().
 */
export type Part =
  | { kind: "hold"; sequences: number }
  | { kind: "move"; to: PointKind; mode: CrossoverMode; sequences: number };

/**
 * A phase of the breathing: a named group of parts that becomes one metaSequence
 * (and, in plan.ts, one section). Its length is the sum of its parts' bars.
 */
export type Phase<N extends string = string> = {
  name: N;
  metaSequence: number;   // id of the metaSequence in the engine
  parts: Part[];
};

export type BreathingPlan<N extends string = string> = {
  mutations: Mutation[];
  /** `sequences` here is the length of the phase in bars (8 steps each), not in engine sequences */
  phases: { name: N; sequences: number }[];
  /** total length in bars */
  total: number;
  /** stamps the first hit of every engine sequence with the piece progress; call once the crossfade direction is known */
  announce: (to: "breathing" | "machine") => void;
};

// ---- steps ------------------------------------------------------------------------------

/**
 * A "point" is the state of one whole bar: 8 steps of 8 indexes.
 * An index is a global slice of the sample, 0..63 (offset = index / 8).
 */
type Point = number[][];

/** consecutive ascending indexes collapse into one long sample (duration keeps playing) */
function simplify(step: (number | null)[]): (number | null)[] {
  const array = [...step];
  for (let i = 1; i < step.length; i++) {
    const curr = step[i];
    const prev = step[i - 1];
    if (curr === null || (prev !== null && curr === prev + 1)) {
      array[i] = null;
    }
  }
  return array;
}

/** the "home" step k: its own slices (step 0: 0..7, step 1: 8..15, ...) */
const homeStep = (k: number): number[] =>
  Array.from({ length: INDEXES_PER_STEP }, (_, i) => k * INDEXES_PER_STEP + i);

/**
 * A full step of numbers (no nulls, so it can be interpolated). Mostly noise over the
 * whole range; the first index and every second index keep a chance to stay home.
 */
function randomStep(k: number, rng: Rng): number[] {
  const home = homeStep(k);
  const array: number[] = [];
  for (let i = 0; i < INDEXES_PER_STEP; i++) {
    let index: number;
    if (i === 0 && rng.chance(0.7)) index = home[i];
    else if ((i + 1) % 2 === 0 && rng.chance(0.5)) index = home[i];
    else index = rng.int(0, TOTAL_INDEXES - 3);   // room for index + 1 / index + 2
    array.push(index);
    if (rng.chance(0.4)) {
      array.push(index + 1);
      i = i + 1;
    } else if (rng.chance(0.2)) {
      array.push(index + 1);
      array.push(index + 2);
      i = i + 2;
    }
  }
  return array.slice(0, INDEXES_PER_STEP);   // runs at the end of a step must not overflow it
}

/**
 * A rhythmic step: it never leaves its own step k.
 * Strong steps (and, rarely, any index after RHYTHM_EXTRA_FROM) pick an early slice of
 * the step; everything else stays home.
 */
function rhythmStep(k: number, rng: Rng): number[] {
  const base = k * INDEXES_PER_STEP;
  const array: number[] = [];
  for (let i = 0; i < INDEXES_PER_STEP; i++) {
    if (STRONG_STEPS.includes(i) || (i > RHYTHM_EXTRA_FROM && rng.chance(0.05))) {
      array.push(base + rng.pick(RHYTHM_PICKS));
      if (rng.chance(0.7)) {
        array.push(base + rng.pick(RHYTHM_PICKS) + 1);
        i = i + 1;
      }
    } else {
      array.push(base + i);
    }
  }
  return array.slice(0, INDEXES_PER_STEP);
}

const defaultPoint = (): Point =>
  Array.from({ length: STEPS_PER_SEQUENCE }, (_, k) => homeStep(k));

const randomPoint = (rng: Rng): Point =>
  Array.from({ length: STEPS_PER_SEQUENCE }, (_, k) => randomStep(k, rng));

const rhythmPoint = (rng: Rng): Point =>
  Array.from({ length: STEPS_PER_SEQUENCE }, (_, k) => rhythmStep(k, rng));

function makePoint(kind: PointKind, rng: Rng): Point {
  switch (kind) {
    case "default": return defaultPoint();
    case "rhythm":  return rhythmPoint(rng);
    case "random":  return randomPoint(rng);
  }
}

function writeStep(step: (number | null)[]) {
  return step.map((s) =>
    s === null
      ? null
      : { name: "+", sample: 0, gain: 1, offset: s / OFFSET_DIVISIONS, duration: NOTE_DURATION },
  );
}

type WrittenStep = ReturnType<typeof writeStep>;

// ---- grouping ---------------------------------------------------------------------------

/** sequence lengths (in steps) for a phase: 1, 4, 4, ..., 4, 3 */
function sequenceLengths(totalSteps: number): number[] {
  if (totalSteps <= 0) return [];
  if (totalSteps < FIRST_STEPS + LAST_STEPS) return [totalSteps];   // too short for both edges

  const lengths = [FIRST_STEPS];
  let remaining = totalSteps - FIRST_STEPS - LAST_STEPS;
  while (remaining >= FULL_STEPS) {
    lengths.push(FULL_STEPS);
    remaining -= FULL_STEPS;
  }
  if (remaining > 0) lengths.push(remaining);   // leftover becomes a short sequence
  lengths.push(LAST_STEPS);
  return lengths;
}

// ---- crossover --------------------------------------------------------------------------

/**
 * From one point to the next. For every index of every step, the moments it changes
 * are precomputed as sorted random times in [0, 1]:
 *  - progressive: |to - from| times, one per unit it has to climb (or fall)
 *  - absolute:    a single time (or none if from === to), when it jumps to its end value
 * times[step][index] = sorted times of that index's changes.
 */
type Crossover = { mode: CrossoverMode; from: Point; to: Point; times: number[][][] };

function planCrossover(from: Point, to: Point, mode: CrossoverMode, rng: Rng): Crossover {
  const times = from.map((step, k) =>
    step.map((f, i) => {
      const distance = Math.abs(to[k][i] - f);
      const changes = mode === "absolute" ? Math.min(1, distance) : distance;
      return Array.from({ length: changes }, () => rng.range(0, 1)).sort((a, b) => a - b);
    }),
  );
  return { mode, from, to, times };
}

/** one step of the crossover at time t (0..1) */
function stepAt(c: Crossover, k: number, t: number): number[] {
  return c.from[k].map((f, i) => {
    const done = c.times[k][i].filter((time) => time <= t).length;
    if (c.mode === "absolute") return done > 0 ? c.to[k][i] : f;
    return f + Math.sign(c.to[k][i] - f) * done;
  });
}

// ---- plan -------------------------------------------------------------------------------

export function planBreathing<N extends string>(rng: Rng, phases: Phase<N>[]): BreathingPlan<N> {
  const mutations: Mutation[] = [];
  const lengths: { name: N; sequences: number }[] = [];

  let current: Point = defaultPoint();
  let sequenceCount = 0;   // engine sequences added so far (drives the sequence ids)
  let barCount = 0;        // bars (8 steps each) planned so far
  let stepCount = 0;       // steps written so far, across all phases

  const firstHits: { hit: { message?: string }; start: number }[] = [];
  const round3 = (n: number) => Math.round(n * 1000) / 1000;

  /** `start` = global step where this sequence begins, used for the piece progress */
  const pushSequence = (sequence: WrittenStep[], start: number) => {
    firstHits.push({ hit: sequence[0][0] as { message?: string }, start }); // first step, index 0: always a hit
    mutations.push({
      type: "add",
      where: ["sequences"],
      probability: 1,
      injection: sequence,
    } as Mutation);
    sequenceCount++;
  };

  for (const phase of phases) {
    const firstSequence = sequenceCount;
    const firstBar = barCount;
    const steps: WrittenStep[] = [];   // every step of the phase, in order

    for (const part of phase.parts) {
      if (part.kind === "hold") {
        for (let s = 0; s < part.sequences; s++) {
          for (const step of current) steps.push(writeStep(simplify(step)));
          barCount++;
        }
        continue;
      }

      // move: a new target point, a new crossover, and a new set of epicycles
      const target = makePoint(part.to, rng);
      const crossover = planCrossover(current, target, part.mode, rng);
      const epicycles: Epicycle[] = makeEpicycles(rng);
      const stepsPerSegment = part.sequences * STEPS_PER_SEQUENCE;

      for (let s = 0; s < part.sequences; s++) {
        for (let k = 0; k < STEPS_PER_SEQUENCE; k++) {
          const stepIndex = s * STEPS_PER_SEQUENCE + k;   // position inside the move
          const progress = stepIndex / stepsPerSegment;   // 0..1, stops one step short of the target

          // the epicycle's x is the time in the crossover; only the first step is pinned.
          // The target itself is the first step of whatever part comes next.
          const t = stepIndex === 0 ? 0 : unit(coordinates(progress, epicycles).x);

          steps.push(writeStep(simplify(stepAt(crossover, k, t))));
        }
        barCount++;
      }

      current = target;
    }

    // cut the phase's steps into sequences of 1, 4, 4, ..., 4, 3
    let start = 0;
    for (const len of sequenceLengths(steps.length)) {
      pushSequence(steps.slice(start, start + len), stepCount + start);
      start += len;
    }
    stepCount += steps.length;

    // the phase becomes one metaSequence playing its own sequences in order
    const sequences = sequenceCount - firstSequence;
    lengths.push({ name: phase.name, sequences: barCount - firstBar });
    if (sequences === 0) continue;
    mutations.push({
      type: "change",
      where: ["metaSequences", phase.metaSequence],
      probability: 1,
      injection: {
        type: "sequential",
        sequence: Array.from({ length: sequences }, (_, i) => BREATHING_SEQUENCE_START + firstSequence + i),
      },
    } as Mutation);
  }

  const announce = (to: "breathing" | "machine") => {
    const end = to === "machine" ? "m" : "b";
    const lastStart = firstHits.length ? firstHits[firstHits.length - 1].start : 0;
    firstHits.forEach(({ hit, start }, i) => {
      const p = `p${round3(start / Math.max(1, lastStart))}${end}`;
      hit.message = i === 0 ? `clear ${p}` : p;
    });
  };

  return { mutations, phases: lengths, total: barCount, announce };
}