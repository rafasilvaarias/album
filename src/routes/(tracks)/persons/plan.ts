import { type Rng, type Section, type Mutation } from "$lib/engine";
import {
  planBeats, planBeatsWithLock, planLockedBeats, pickLockDivisions, fillLocked, silentSegment, toMutations,
  type LockedBeats,
} from "./beats";

export type SectionName = "A" | "B";

// tracks that take part in the probability and eq sweeps (the drums are independent)
const TRACK_NAMES = ["one", "two", "three", "four"] as const;
export type TrackName = (typeof TRACK_NAMES)[number];

const EQ_MIN = -0.7;
const EQ_MAX = 0.15;
const EQ_SUM = -1;
const EQ_POINTS_MIN = 3;
const EQ_POINTS_MAX = 5;

const PROB_MIN = 0;
const PROB_MAX = 1;
const PROB_START_SUM = TRACK_NAMES.length * PROB_MAX; // B starts with every track at 1
const PROB_END_SUM = 1;                               // and decays until they sum to 1
const PROB_POINTS_MIN = 3;
const PROB_POINTS_MAX = 5;

// section A: how likely a hit is to be played before anything locks
const SPARSE_MIN = 0.5;
const SPARSE_MAX = 1;
const SPARSE_SPAN = 16;              // beats over which the sparse probability drifts

const B_LENGTHS = [5,7,9];

// whole beats between the last lock in A and the start of B, and between the drums' lock and the end of B
const WAIT_BEATS = [2,3,3,3,4,4,5,5,6];
const DRUMS_STUCK_BEATS = [2,3,3,4,4,5];

// indexes in each track's "metaSequences"
const META_A = 1; // same as seq.a in the track file
const META_B = 2;
const EXISTING_SEQUENCES = 1; // sequences already in the track's json

export type Eq = { low: number; mid: number; high: number };

/** one eq point: a position in beats plus the eq of every track at that moment */
export type EqPoint = { beat: number; tracks: Record<TrackName, Eq> };

/** one probability point: a position in beats plus the probability of every track at that moment */
export type ProbabilityPoint = { beat: number; tracks: Record<TrackName, number> };

export type Plan = {
  structure: Section<SectionName>[];
  one: Mutation[];
  two: Mutation[];
  three: Mutation[];
  four: Mutation[];
  /** drums: independent, silent in A, always probability 1 in B, no eq sweep, stuck at the end of B */
  five: Mutation[];
  eq: EqPoint[];
  /** probability sweep of section B only (A is sparse and locks, see `locks`) */
  probability: ProbabilityPoint[];
  /** beat (inside A) where each track locked */
  locks: Record<TrackName, number>;
};

// ---- eq ---------------------------------------------------------------------------------

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** low + mid + high = -1, each inside [EQ_MIN, EQ_MAX] */
function makeEq(rng: Rng): Eq {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const low = rng.range(EQ_MIN, EQ_MAX);
    const mid = rng.range(EQ_MIN, EQ_MAX);
    const high = EQ_SUM - low - mid;
    if (high < EQ_MIN || high > EQ_MAX) continue;

    // rounding can push the sum off by 0.001, so the last value absorbs the difference
    const l = round3(low);
    const m = round3(mid);
    return { low: l, mid: m, high: round3(EQ_SUM - l - m) };
  }
  // practically unreachable: an even split is always valid
  const third = round3(EQ_SUM / 3);
  return { low: third, mid: third, high: round3(EQ_SUM - 2 * third) };
}

const ZERO_EQ: Eq = { low: 0, mid: 0, high: 0 };

/**
 * Starts and ends at 0,0,0, and passes through 0,0,0 where A turns into B. Inside each
 * section, 3 to 5 points spread evenly, every track with its own eq (low + mid + high = -1).
 */
function planEq(rng: Rng, structure: Section<SectionName>[]): EqPoint[] {
  const a = structure.find((s) => s.name === "A");
  const b = structure.find((s) => s.name === "B");
  if (!a || !b) return [];

  const zeros = (beat: number): EqPoint => {
    const tracks = {} as Record<TrackName, Eq>;
    for (const name of TRACK_NAMES) tracks[name] = { ...ZERO_EQ };
    return { beat, tracks };
  };

  const inner = (section: Section<SectionName>): EqPoint[] => {
    const count = rng.int(EQ_POINTS_MIN, EQ_POINTS_MAX);
    const length = section.end - section.start;
    const points: EqPoint[] = [];
    for (let i = 1; i <= count; i++) {
      const tracks = {} as Record<TrackName, Eq>;
      for (const name of TRACK_NAMES) tracks[name] = makeEq(rng);
      points.push({ beat: round3(section.start + (i * length) / (count + 1)), tracks });
    }
    return points;
  };

  return [zeros(a.start), ...inner(a), zeros(a.end), ...inner(b), zeros(b.end)];
}

// ---- probability ------------------------------------------------------------------------

/**
 * One value per track, each in [PROB_MIN, PROB_MAX], summing to exactly `sum`.
 * Works in thousandths (integers), so rounding can never break the sum or the bounds.
 */
function makeProbabilities(rng: Rng, sum: number): Record<TrackName, number> {
  const unitSteps = 1000;
  const lo = PROB_MIN * unitSteps;
  const hi = PROB_MAX * unitSteps;
  const total = Math.round(sum * unitSteps);
  const count = TRACK_NAMES.length;

  let values: number[] | null = null;
  for (let attempt = 0; attempt < 1000 && !values; attempt++) {
    const picked: number[] = [];
    for (let i = 0; i < count - 1; i++) picked.push(rng.int(lo, hi));
    const last = total - picked.reduce((s, v) => s + v, 0);
    if (last >= lo && last <= hi) values = [...picked, last];
  }
  if (!values) {
    // practically unreachable: an even split is always valid
    const base = Math.floor(total / count);
    values = TRACK_NAMES.map(() => base);
    values[0] += total - base * count;
  }

  // the last value is forced by the others, so shuffle to avoid biasing one track
  for (let i = values.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [values[i], values[j]] = [values[j], values[i]];
  }

  const tracks = {} as Record<TrackName, number>;
  TRACK_NAMES.forEach((name, i) => (tracks[name] = values![i] / unitSteps));
  return tracks;
}

/**
 * Section B. Starts with every track at 1 (sum 4). Between that and the end, 3 to 5 points
 * at random, distinct whole beats (no repeats), where the sum of all tracks falls steadily
 * with time. Ends with the tracks summing to PROB_END_SUM (1). Every track has its own value.
 */
function planProbability(rng: Rng, b: Section<SectionName>): ProbabilityPoint[] {
  const ones = (beat: number): ProbabilityPoint => {
    const tracks = {} as Record<TrackName, number>;
    for (const name of TRACK_NAMES) tracks[name] = PROB_MAX;
    return { beat, tracks };
  };

  // candidate beats strictly between start and end
  const candidates: number[] = [];
  for (let beat = Math.floor(b.start) + 1; beat < b.end; beat++) candidates.push(beat);

  const inner = Math.min(rng.int(PROB_POINTS_MIN, PROB_POINTS_MAX), candidates.length);

  // partial Fisher-Yates: pick `inner` distinct beats
  for (let i = 0; i < inner; i++) {
    const j = rng.int(i, candidates.length - 1);
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }
  const beats = candidates.slice(0, inner).sort((x, y) => x - y);

  const sumAt = (beat: number) =>
    lerp(PROB_START_SUM, PROB_END_SUM, (beat - b.start) / (b.end - b.start));

  return [
    ones(b.start),
    ...beats.map((beat) => ({ beat, tracks: makeProbabilities(rng, sumAt(beat)) })),
    { beat: b.end, tracks: makeProbabilities(rng, PROB_END_SUM) },
  ];
}

/** linear interpolation of one track's probability between the surrounding points */
function probabilityFor(points: ProbabilityPoint[], name: TrackName) {
  return (beat: number): number => {
    if (points.length === 0) return PROB_MAX;
    if (beat <= points[0].beat) return points[0].tracks[name];
    for (let i = 1; i < points.length; i++) {
      const p0 = points[i - 1];
      const p1 = points[i];
      if (beat <= p1.beat) {
        const t = (beat - p0.beat) / (p1.beat - p0.beat);
        return p0.tracks[name] + (p1.tracks[name] - p0.tracks[name]) * t;
      }
    }
    return points[points.length - 1].tracks[name];
  };
}

/** section A: a low probability that drifts a little over time, per track */
function sparseProbability(rng: Rng) {
  const from = rng.range(SPARSE_MIN, SPARSE_MAX);
  const to = rng.range(SPARSE_MIN, SPARSE_MAX);
  return (beat: number) => lerp(from, to, Math.min(1, Math.max(0, beat / SPARSE_SPAN)));
}

// ---- stages (order lives in makePlan) ---------------------------------------

export function makePlan(rng: Rng): Plan {
  // ---- section A: sparse hits, each track locks onto one of its own hits ----------------
  // every track locks to a different rhythm
  const divisions = pickLockDivisions(rng, TRACK_NAMES.length);

  const locked = {} as Record<TrackName, LockedBeats>;
  TRACK_NAMES.forEach((name, i) => {
    const probability = sparseProbability(rng);
    locked[name] = planLockedBeats(
      rng,
      { sample: 0, name: "ht", probability, track: i + 1 },
      divisions[i],
    );
  });

  const locks = {} as Record<TrackName, number>;
  for (const name of TRACK_NAMES) locks[name] = locked[name].lockBeat;

  // the last lock happens inside a beat: that beat finishes locked, then A waits 1 to 3 more beats
  const wait = rng.pick(WAIT_BEATS);
  const aBeats = Math.max(...TRACK_NAMES.map((name) => locks[name])) + 1 + wait;
  const bBeats = rng.pick(B_LENGTHS);

  const structure: Section<SectionName>[] = [
    { name: "A", start: 0, end: aBeats },
    { name: "B", start: aBeats, end: aBeats + bBeats },
  ];
  const b = structure[1];

  // ---- section B: probability sweep first, the tracks read it while planning ------------
  const probability = planProbability(rng, b);

  const tracks = {} as Record<TrackName, Mutation[]>;
  TRACK_NAMES.forEach((name, i) => {
  tracks[name] = toMutations(
      [
        { segment: fillLocked(locked[name], aBeats), metaSequence: META_A },
        {
          segment: planBeats(rng, b, {
            sample: 0,
            name: "ht",
            probability: probabilityFor(probability, name),
            track: i + 1,
          }),
          metaSequence: META_B,
        },
      ],
      EXISTING_SEQUENCES,
    );
  });

  const eq = planEq(rng, structure);

  // drums: silent through A, then B with probability always 1, independent of the sweeps.
  // They get stuck 1 to 3 beats before B ends.
  const drumsStuck = rng.pick(DRUMS_STUCK_BEATS);
  const five = toMutations(
    [
      { segment: silentSegment(aBeats), metaSequence: META_A },
      {
        segment: planBeatsWithLock(
          rng,
          b,
          { sample: 0, name: "ht", probability: () => 1, offsetRange: [0, 0.3], spread: 0.5 },
          drumsStuck,
        ),
        metaSequence: META_B,
      },
    ],
    EXISTING_SEQUENCES,
  );

  return { structure, ...tracks, five, eq, probability, locks };
}