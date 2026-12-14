import {
  coordinates, tangent, unit, makeEpicycles,
  type Rng, type Section, type Mutation,
} from "$lib/engine";
import type { SectionName } from "./plan";

/**
 * Beats mutations, shared by several tracks. One sequence per beat (except locked beats, which
 * share a single sequence), one metaSequence over all of them.
 *
 * Every normal beat has the shape [[r, r], [r, r, r]]: the first half of the beat holds two
 * rhythm slots, the second half holds three. Each slot picks a pattern from RHYTHM_GRADIENT and
 * writes it inside its own time window (nested arrays subdivide the window evenly).
 *
 * Everything travels from a start value to an end value over the section (progress = beat / beats):
 *  - duration, offset, strongStep: one epicycle each, value = lerp(start, end, unit(x))
 *  - rhythm index: one epicycle per slot (5), lerp then round to a gradient index
 *  - start and end of each property are at most `spread` (default 25%) of the range apart
 *
 * Every hit sits at a position 0..1 inside the beat. Its closeness to the strongStep gives a
 * weight (sine, 0 at the beat edges, 1 on the strongStep). The weight scales how much of the
 * epicycle's tangent is added to the duration and to the offset, which are then clamped.
 *
 * Two flavours:
 *  - planBeats (section B): every hit carries a probability, given by the track's probability
 *    function evaluated at the hit's absolute beat.
 *  - planLockedBeats (section A): hits are rolled at PLAN time (so we know which ones were really
 *    played). Every played hit has a chance to "lock": from the next beat on the track repeats
 *    that exact hit at a fast, regular, unchanging rate.
 *  - planBeatsWithLock (drums in section B): normal beats, then the first hit at or after
 *    `stuckBeats` before the end of the section locks the same way.
 *
 * Visualizer messages (only when `options.track` is set): every hit carries "<track><phase>",
 * e.g. "1a" (track one, section A), "1l" (track one, locked cycle in A), "1b" (track one, section B).
 */

export const RHYTHM_GRADIENT = [
  [null], [0], [0, 0], [0, null, null, null, 0, null, null], [0, null, null, 0, null], [0, null, 0, 0],
  [null, 0, null, 0], [null, 0, null, null], [null, 0, 0, null], [0, null, 0], [0, 0, 0], [0, 0, 0, 0],
  [0, [0, 0], 0, [0, 0]], [null, [0, 0], 0, [0, 0]], [null, 0, 0, 0], [null, null, null, 0],
  [null, null, 0], [null, null, null, null, 0], [[null, 0], [null, null, 0]], [[0, [null, 0], [0, null, [0, 0]]]],
] as Pattern[];

type Pattern = number | null | Pattern[];

/** what changes from track to track */
export type BeatsOptions = {
  /** index in the json samples array */
  sample?: number;
  /** hit name */
  name?: string;
  /** probability of a hit at an absolute beat (0..1); defaults to always 1 */
  probability?: (beat: number) => number;
  /** [min, max] of the hit offset; defaults to OFFSET_RANGE */
  offsetRange?: readonly [number, number];
  /** how far start and end may be apart, as a fraction of the range (0..1); defaults to SPREAD */
  spread?: number;
  /** 1-based track number; when set, every hit carries a visualizer message */
  track?: number;
};

/** a segment plus the metaSequence (index in the track's "metaSequences") that plays it */
export type TrackPart = { segment: BeatSegment; metaSequence: number };

/** a run of beats: the sequences to add, and which of them plays on each beat (in order) */
export type BeatSegment = { sequences: any[]; order: number[] };

/** section A result for one track, before it is stretched to the final length of A */
export type LockedBeats = BeatSegment & {
  /** beat where the track locked (the lock itself happens inside this beat) */
  lockBeat: number;
  /** index in `sequences` of the repeating locked beat */
  lockedIndex: number;
};

// ---- constants --------------------------------------------------------------------------

const SPREAD = 0.25;                 // default: start and end are at most 25% of the range apart

const DURATION_RANGE = [0.01, 0.05] as const;   // was [0.02, 0.1]: every hit is half as long
const OFFSET_RANGE = [0, 22.5] as const;
const STRONG_RANGE = [0, 1] as const;

/** [[r, r], [r, r, r]]: start and width of each rhythm slot, as a fraction of the beat */
const SLOTS: { start: number; width: number }[] = [
  { start: 0, width: 1 / 4 },
  { start: 1 / 4, width: 1 / 4 },
  { start: 1 / 2, width: 1 / 6 },
  { start: 1 / 2 + 1 / 6, width: 1 / 6 },
  { start: 1 / 2 + 2 / 6, width: 1 / 6 },
];
const SLOT_GROUPS = [2, 3];          // how the 5 slots split into the two halves

// locking (section A)
const LOCK_SPAN = 16;                // beats that the epicycles in A are stretched over (progress is clamped at 1)
const LOCK_BASE_CHANCE = 0.007;        // chance that a played hit locks the track...
const LOCK_GROWTH = 0.003;            // ...plus this much per beat, so A always ends
const LOCK_MAX_BEATS = 40;           // at this beat the next hit locks no matter what
const LOCK_DIVISIONS: number[] = [7, 8, 11, 15, 10]; // hits per beat once locked (fast, regular)

// ---- helpers ----------------------------------------------------------------------------

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const round4 = (v: number) => Math.round(v * 10000) / 10000;

type Pair = { from: number; to: number };

/** a hit before its probability is known */
type Hit = {
  name: string;
  sample: number;
  gain: number;
  offset: number;
  duration: number;
  /** visualizer message, e.g. "1a" */
  message?: string;
};
type PlayedHit = Hit & { probability: number };

/** decides what happens to a hit: keep it (with its probability) or drop it */
type Gate = (hit: Hit, at: number) => PlayedHit | null;

const withProbability = (hit: Hit, probability: number): PlayedHit => ({
  name: hit.name,
  sample: hit.sample,
  gain: hit.gain,
  probability,
  offset: hit.offset,
  duration: hit.duration,
  ...(hit.message ? { message: hit.message } : {}),
});

/** start anywhere in the range, end within `spread` of the range width from the start */
function pickPair(
  rng: Rng, [lo, hi]: readonly [number, number], spread = SPREAD,
): Pair {
  const from = rng.range(lo, hi);
  const reach = (hi - lo) * spread;
  const to = rng.range(Math.max(lo, from - reach), Math.min(hi, from + reach));
  return { from, to };
}

/** same rule for integer indexes 0..count-1 */
function pickIndexPair(rng: Rng, count: number, spread = SPREAD): Pair {
  const from = rng.int(0, count - 1);
  const reach = Math.round(count * spread);
  const to = rng.int(Math.max(0, from - reach), Math.min(count - 1, from + reach));
  return { from, to };
}

/** a property that travels from `from` to `to` driven by its own epicycle */
function makeTravel(rng: Rng, pair: Pair) {
  const path = makeEpicycles(rng);
  return {
    at: (progress: number) => lerp(pair.from, pair.to, unit(coordinates(progress, path).x)),
    drift: (progress: number) => tangent(progress, path).x,
  };
}

/** 0 on the beat edges, 1 on the strong step, sine-shaped in between */
function weightAt(position: number, strong: number): number {
  const s = clamp(strong, 1e-6, 1 - 1e-6);
  const t = position <= s ? position / s : (1 - position) / (1 - s);
  return Math.sin((Math.PI / 2) * clamp(t, 0, 1));
}

/**
 * Writes a pattern into the window [start, start + width). Arrays subdivide the window evenly,
 * null stays silent, a number becomes a hit made by `make(position)` (which may return null).
 */
function writePattern(
  pattern: Pattern, start: number, width: number, make: (position: number) => object | null,
): any {
  if (pattern === null) return null;
  if (Array.isArray(pattern)) {
    const w = width / pattern.length;
    return pattern.map((child, i) => writePattern(child, start + i * w, w, make));
  }
  return make(start);
}

/**
 * Shared by both flavours: owns the travelling values and turns a beat number into a sequence.
 * `span` is the number of beats the travel is stretched over. The gate decides about each hit.
 * `phase` is the visualizer phase of the hits this builder makes ("a" = section A, "b" = section B).
 */
function makeBeatBuilder(rng: Rng, span: number, options: BeatsOptions, phase: "a" | "b") {
  const { sample = 0, name = "ht", offsetRange = OFFSET_RANGE, spread = SPREAD, track } = options;
  const message = track ? `${track}${phase}` : undefined;

  const duration = makeTravel(rng, pickPair(rng, DURATION_RANGE, spread));
  const offset = makeTravel(rng, pickPair(rng, offsetRange, spread));
  const strong = makeTravel(rng, pickPair(rng, STRONG_RANGE, spread));
  const rhythms = SLOTS.map(() => makeTravel(rng, pickIndexPair(rng, RHYTHM_GRADIENT.length, spread)));

  /** progress of a point at `position` (0..1) inside `beat`: continuous over the whole section */
  const progressAt = (beat: number, position: number) => clamp((beat + position) / span, 0, 1);

  return (beat: number, gate: Gate): any[] => {
    const make = (position: number) => {
      // every hit reads the travelling values at its own moment, not at the start of the beat
      const progress = progressAt(beat, position);

      const baseDuration = duration.at(progress);
      const baseOffset = offset.at(progress);
      const tangentDuration = duration.drift(progress);
      const tangentOffset = offset.drift(progress);
      const strongStep = clamp(strong.at(progress), STRONG_RANGE[0], STRONG_RANGE[1]);

      const weight = weightAt(position, strongStep);
      const hit: Hit = {
        name,
        sample,
        gain: 1,
        offset: round4(clamp(baseOffset + weight * tangentOffset, offsetRange[0], offsetRange[1])),
        duration: round4(clamp(baseDuration + weight * tangentDuration, DURATION_RANGE[0], DURATION_RANGE[1])),
        message,
      };
      return gate(hit, beat + position);
    };

    // each slot picks its rhythm pattern at the moment where the slot starts
    const slots = SLOTS.map((slot, i) => {
      const index = clamp(
        Math.round(rhythms[i].at(progressAt(beat, slot.start))),
        0,
        RHYTHM_GRADIENT.length - 1,
      );
      return writePattern(RHYTHM_GRADIENT[index], slot.start, slot.width, make);
    });

    // one step holding [[r, r], [r, r, r]]: the whole thing is a single beat
    const halves: any[] = [];
    let cursor = 0;
    for (const size of SLOT_GROUPS) {
      halves.push(slots.slice(cursor, cursor + size));
      cursor += size;
    }
    return [halves];
  };
}

// ---- section B: probability beats --------------------------------------------------------

export function planBeats(
  rng: Rng, section: Section<SectionName>, options: BeatsOptions,
): BeatSegment {
  const { probability = () => 1 } = options;
  const beats = Math.floor(section.end - section.start);
  if (beats <= 0) return { sequences: [], order: [] };

  const build = makeBeatBuilder(rng, beats, options, "b");
  const sequences: any[] = [];

  for (let beat = 0; beat < beats; beat++) {
    sequences.push(
      build(beat, (hit, at) =>
        withProbability(hit, round3(clamp(probability(section.start + at), 0, 1)))),
    );
  }

  return { sequences, order: sequences.map((_, i) => i) };
}

// ---- locking: section A, and the drums at the end of section B ---------------------------

const lockChance = (beat: number) => clamp(LOCK_BASE_CHANCE + LOCK_GROWTH * beat, 0, 1);

type LockRules = {
  /** absolute beat where this run of beats starts */
  start: number;
  /** beats that the travelling values are stretched over */
  span: number;
  /** from this beat (relative to start) the next hit locks no matter what */
  forceAt: number;
  /** the run stops at this beat (relative to start), locked or not */
  endBeat: number;
  /** is a hit at this absolute beat played at all? */
  plays: (at: number) => boolean;
  /** does a played hit at this absolute beat lock the track? */
  locks: (at: number, beat: number) => boolean;
  /** hits per beat once locked; picked from LOCK_DIVISIONS when omitted */
  divisions?: number;
};

/**
 * Plays hits until one locks. Hits are rolled here, at plan time, so the hit that locks was
 * really played. The lock beat keeps the hits before the locking hit and goes silent after it.
 * From the next beat on, the track plays the locked hit `divisions` times per beat, always the
 * same (one shared sequence). Returns only the beats up to the lock: use fillLocked to stretch it.
 *
 * Messages: hits before the lock carry "<track>a", the repeating locked hits carry "<track>l".
 */
function planLock(rng: Rng, options: BeatsOptions, rules: LockRules): LockedBeats {
  const build = makeBeatBuilder(rng, rules.span, options, "a");
  const lockedMessage = options.track ? `${options.track}l` : undefined;

  const sequences: any[] = [];
  const order: number[] = [];

  for (let beat = 0; beat < rules.endBeat; beat++) {
    const force = beat >= rules.forceAt;
    const state = { locked: null as PlayedHit | null };

    const sequence = build(beat, (hit, at) => {
      if (state.locked) return null; // silent after the lock, inside the lock beat
      const absolute = rules.start + at;
      if (!force && !rules.plays(absolute)) return null;

      const out = withProbability(hit, 1); // already rolled, so it always plays
      if (force || rules.locks(absolute, beat)) state.locked = out;
      return out;
    });

    sequences.push(sequence);
    order.push(sequences.length - 1);

    const locked = state.locked;
    if (locked) {
      const divisions = rules.divisions ?? rng.pick(LOCK_DIVISIONS);
      // one step holding `divisions` identical hits: evenly spaced, nothing ever changes.
      // The repeating hits get their own message so the visualizer knows the cycle started.
      sequences.push([
        Array.from({ length: divisions }, () => ({
          ...locked,
          ...(lockedMessage ? { message: lockedMessage } : {}),
        })),
      ]);
      return { sequences, order, lockBeat: beat, lockedIndex: sequences.length - 1 };
    }
  }

  // never locked (only possible when the run has an end, e.g. no hit left to lock onto)
  return { sequences, order, lockBeat: -1, lockedIndex: -1 };
}

/**
 * Section A: sparse hits (the low probability in `options.probability`), every played hit may
 * lock the track. Beats are absolute and A starts at 0. No end: it runs until the lock.
 */
export function planLockedBeats(rng: Rng, options: BeatsOptions, divisions?: number): LockedBeats {
  const { probability = () => 0.1 } = options;
  return planLock(rng, options, {
    start: 0,
    span: LOCK_SPAN,
    forceAt: LOCK_MAX_BEATS - 1,
    endBeat: Number.POSITIVE_INFINITY,
    plays: (at) => rng.range(0, 1) < clamp(probability(at), 0, 1),
    locks: (_at, beat) => rng.range(0, 1) < lockChance(beat),
    divisions,
  });
}

/**
 * `count` lock rates, all different (drawn without replacement from LOCK_DIVISIONS), so no two
 * tracks lock to the same rhythm. With more tracks than rates it starts over after using them all.
 */
export function pickLockDivisions(rng: Rng, count: number): number[] {
  const pool = [...LOCK_DIVISIONS];
  for (let i = 0; i < pool.length - 1; i++) {
    const j = rng.int(i, pool.length - 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return Array.from({ length: count }, (_, i) => pool[i % pool.length]);
}

/**
 * A section where every hit plays (probability 1) until `stuckBeats` before the end: the first
 * hit at or after that point locks, and the track repeats it until the section ends.
 */
export function planBeatsWithLock(
  rng: Rng, section: Section<SectionName>, options: BeatsOptions, stuckBeats: number,
): BeatSegment {
  const beats = Math.floor(section.end - section.start);
  if (beats <= 0) return { sequences: [], order: [] };

  const lockAt = section.end - stuckBeats;
  const locked = planLock(rng, options, {
    start: section.start,
    span: beats,
    forceAt: beats - 1,
    endBeat: beats,
    plays: () => true,
    locks: (at) => at >= lockAt,
  });
  return fillLocked(locked, beats);
}

/** repeats the locked beat until the segment is `beats` long */
export function fillLocked(locked: LockedBeats, beats: number): BeatSegment {
  if (locked.lockedIndex < 0) return { sequences: locked.sequences, order: locked.order };
  const missing = Math.max(0, beats - locked.order.length);
  return {
    sequences: locked.sequences,
    order: [...locked.order, ...Array.from({ length: missing }, () => locked.lockedIndex)],
  };
}

// ---- glue -------------------------------------------------------------------------------

/** a segment of silence: one empty beat, reused `beats` times */
export function silentSegment(beats: number): BeatSegment {
  return { sequences: [[null]], order: Array.from({ length: beats }, () => 0) };
}

/**
 * Mutations of a single track. Every part adds its sequences (after the `existingSequences`
 * already in the json, parts one after another) and fills its own metaSequence with them.
 */
export function toMutations(parts: TrackPart[], existingSequences: number): Mutation[] {
  const mutations: Mutation[] = [];
  let added = 0;

  for (const { segment, metaSequence } of parts) {
    const base = existingSequences + added;

    for (const s of segment.sequences) {
      mutations.push({ type: "add", where: ["sequences"], probability: 1, injection: s } as Mutation);
    }

    mutations.push({
      type: "change",
      where: ["metaSequences", metaSequence],
      probability: 1,
      injection: { type: "sequential", sequence: segment.order.map((index) => base + index) },
    } as Mutation);

    added += segment.sequences.length;
  }

  return mutations;
}