import {
  coordinates, unit, makeEpicycles,
  type Rng, type Section, type Mutation,
} from "$lib/engine";

export type SectionName = "A";

export type Plan = {
  structure: Section<SectionName>[];
  times: number[];               // start (in steps) of each of the 5 metaSequences: part, transition, part, transition, part
  gamelan: Mutation[];
  gamelan2: Mutation[];
};

// ---- structure ---------------------------------------------------------------

// bars per segment (1 bar = 1 sequence = 12 steps): part, transition, part, transition, part
const SEGMENT_BARS: [number, number][] = [[15, 31], [3, 6], [15, 31], [4, 9], [32, 50]];
const TRANSITIONS = new Set([1, 3]);            // segments that play the muted rhythm
const LAST_SEGMENT = SEGMENT_BARS.length - 1;   // the last part has its own voices + the dramatic ending
const FIRST_META = 1;                           // segment i plays metaSequence FIRST_META + i  (1..5)

// ---- gamelan -----------------------------------------------------------------

const HIT_COUNT = 35;                // 35 different hits in the sample
const HIT_SPACING = 48;              // each hit is offset 48 apart
const HIT_DURATION = 48;             // normal hit duration
const SEQUENCE_STEPS = 12;           // one sequence = one bar = 12 top-level steps (matches the patterns)
const MIN_OFFSETS = 5;               // each voice picks between 5 and 10 offsets
const MAX_OFFSETS = 10;

const MIN_GAIN = 0.7;                // each voice picks two gains in this range
const MAX_GAIN = 1.1;
const GAIN_STEP = 0.01;              // gains are picked on this grid (rng.pick only)

// the dramatic ending (last part): 1st third untouched, 2nd third decay rises, 3rd third duration shrinks
const DECAY_MIN = 0.05;
const DURATION_END = 0.05;
const CURVE_WOBBLE = 0.4;            // how far the epicycles pull the transition away from a straight line (0 = linear)

// r = own voice (epicycle + offsets + gains), a = the one shared voice,
// null = rest, [x, y] = the step split in two halves
type Token = "r" | "a" | null | Token[];

type GamelanConfig = {
  layer: 1 | 2;                      // which stickman this gamelan drives
  sample: number;                    // index in the json's samples array
  existingSequences: number;         // sequences already in the json; ours are added after them
  pattern: Token[];                  // the 12 steps of a sequence
  mutedKeep: boolean[];              // muted rhythm (transitions): which top-level steps still sound
  decayMax: number;                  // decay the ending rises to, and keeps until the end
  durationStart: number;             // duration at the start of the 3rd third (goes down to DURATION_END)
};

// r r a r r a r a r a r a
const PATTERN_1: Token[] = ["r", "r", "a", "r", "r", "a", "r", "a", "r", "a", "r", "a"];
// r null null r null null r null r null r null
const MUTED_1 = [true, false, false, true, false, false, true, false, true, false, true, false];

// r null a null  x3
const PATTERN_2: Token[] = [
  "r", null, "a", null,
  "r", null, "a", null,
  "r", null, "a", null,
];
// muted: only the main-beat r's sound, the a's go silent
const MUTED_2 = [true, false, false, false, true, false, false, false, true, false, false, false];

const GAMELAN: GamelanConfig = {
  layer: 1, sample: 0, existingSequences: 1, pattern: PATTERN_1, mutedKeep: MUTED_1,
  decayMax: 1, durationStart: 1,
};
const GAMELAN2: GamelanConfig = {
  layer: 2, sample: 0, existingSequences: 1, pattern: PATTERN_2, mutedKeep: MUTED_2,
  decayMax: 2, durationStart: 2,
};

type Hit = {
  name: string; sample: number; gain: number; offset: number; duration: number; decay?: number; message?: string;
};
type Slot = Hit | null | Slot[];
type Voice = { path: ReturnType<typeof makeEpicycles>; offsets: number[]; gains: [number, number] };
type Cell = { kind: "r"; voice: Voice } | { kind: "a" } | null | Cell[];
type Voices = { cells: Cell[]; aVoice: Voice };
type HitOpts = { decay?: number; duration?: number };
type OptsAt = (pos: number) => HitOpts;   // pos = position of the hit inside its bar, in steps (fractional for splits)
type Ending = { decay: (p: number) => number; duration: (p: number) => number };

const round3 = (v: number) => Math.round(v * 1000) / 1000;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** continuous grid value -> slot 0..n-1 */
const slot = (v: number, n: number) => Math.min(n - 1, Math.floor(unit(v) * n));

/** i-th of n items -> progress 0..1, the last one lands exactly on 1 */
const progressOf = (i: number, n: number) => (n > 1 ? i / (n - 1) : 0);

/** integer between lo and hi, both included */
const pickInt = (rng: Rng, lo: number, hi: number) =>
  rng.pick(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i));

/** between 5 and 10 distinct hit indices, chosen at random */
function pickOffsets(rng: Rng): number[] {
  const count = pickInt(rng, MIN_OFFSETS, MAX_OFFSETS);
  const pool = Array.from({ length: HIT_COUNT }, (_, i) => i);
  const picked: number[] = [];
  for (let i = 0; i < count; i++) {
    const h = rng.pick(pool);
    pool.splice(pool.indexOf(h), 1);
    picked.push(h);
  }
  return picked;
}

/** two random gains between MIN_GAIN and MAX_GAIN */
function pickGains(rng: Rng): [number, number] {
  const n = Math.round((MAX_GAIN - MIN_GAIN) / GAIN_STEP) + 1;
  const grid = Array.from({ length: n }, (_, i) => round3(MIN_GAIN + i * GAIN_STEP));
  return [rng.pick(grid), rng.pick(grid)];
}

const makeVoice = (rng: Rng): Voice => ({
  path: makeEpicycles(rng),
  offsets: pickOffsets(rng),
  gains: pickGains(rng),
});

/** pattern tokens -> cells; every r (nested ones too) gets its own voice */
function resolve(tokens: Token[], rng: Rng): Cell[] {
  return tokens.map((t): Cell => {
    if (t === null) return null;
    if (Array.isArray(t)) return resolve(t, rng);
    return t === "r" ? { kind: "r", voice: makeVoice(rng) } : { kind: "a" };
  });
}

/** a full set of fresh voices: one per r, plus the shared a voice */
const makeVoices = (rng: Rng, pattern: Token[]): Voices => ({
  cells: resolve(pattern, rng),
  aVoice: makeVoice(rng),
});

/**
 * A transition curve 0 -> 1 built from the x of two epicycles.
 * The mean of the two x's pushes the curve away from the straight line (strongest in the middle,
 * nothing at the ends), and a running max means it never goes back down: once it reaches 1 it stays.
 * Call it in playing order (hits are generated chronologically).
 */
function makeCurve(rng: Rng): (p: number) => number {
  const a = makeEpicycles(rng);
  const b = makeEpicycles(rng);
  let best = 0;
  return (p) => {
    const t = clamp01(p);
    if (t >= 1) return 1;
    const mix = (unit(coordinates(t, a).x) + unit(coordinates(t, b).x)) - 1;   // -1..1
    const q = t + CURVE_WOBBLE * 4 * t * (1 - t) * mix;
    best = Math.max(best, clamp01(q));
    return best;
  };
}

/** x selects the hit, y slides the gain between the voice's two gains */
function play(
  voice: Voice, progress: number, sample: number, layer: number, opts: HitOpts, fixedHit?: number,
): Hit {
  const p = coordinates(progress, voice.path);
  const hitIndex = fixedHit ?? voice.offsets[slot(p.x, voice.offsets.length)];
  const [g0, g1] = voice.gains;
  const gain = round3(g0 + (g1 - g0) * unit(p.y));
  const message =
    `${layer}n${hitIndex}` +
    (opts.decay === undefined ? "" : `d${opts.decay}`) +
    (opts.duration === undefined ? "" : `u${opts.duration}`);
  return {
    name: "K", sample, gain, offset: hitIndex * HIT_SPACING,
    duration: opts.duration ?? HIT_DURATION,
    ...(opts.decay === undefined ? {} : { decay: opts.decay }),
    message,
  };
}

/** one bar (12 steps) of a layer at the given progress. decay / duration are asked per hit */
function buildBar(
  voices: Voices, progress: number, cfg: GamelanConfig, muted: boolean, optsAt: OptsAt,
): Slot[] {
  const { cells, aVoice } = voices;

  // all a's play the same hit; its y still gives the gain
  const aHitIndex = aVoice.offsets[slot(coordinates(progress, aVoice.path).x, aVoice.offsets.length)];

  // pos = where this hit sits inside the bar; split steps share their step between their children
  const emit = (cell: Cell, pos: number, span: number): Slot => {
    if (cell === null) return null;
    if (Array.isArray(cell)) {
      return cell.map((c, j) => emit(c, pos + (span * j) / cell.length, span / cell.length));
    }
    const opts = optsAt(pos);
    return cell.kind === "r"
    ? play(cell.voice, progress, cfg.sample, cfg.layer, opts)
    : play(aVoice, progress, cfg.sample, cfg.layer, opts, aHitIndex);
  };

  const sequence: Slot[] = [];
  for (let i = 0; i < cells.length; i++) {
    sequence.push(muted && !cfg.mutedKeep[i] ? null : emit(cells[i], i, 1));
  }
  return sequence;
}

/**
 * The ending of the last part, per hit. pos = steps since the start of the part, n = bars of the part.
 *  1st third: untouched
 *  2nd third: decay rises DECAY_MIN -> decayMax (shaped by two epicycles)
 *  3rd third: decay stays at decayMax until the end; duration falls durationStart -> DURATION_END
 *             (shaped by two epicycles), reaching it when the last bar starts. the last bar plays at DURATION_END
 */
function endingOpts(pos: number, n: number, cfg: GamelanConfig, ending: Ending): HitOpts {
  const third = Math.floor(n / 3) * SEQUENCE_STEPS;
  const lastBar = (n - 1) * SEQUENCE_STEPS;

  if (pos < third) return {};

  if (pos < 2 * third) {
    const p = (pos - third) / Math.max(1, third);
    return { decay: round3(DECAY_MIN + (cfg.decayMax - DECAY_MIN) * ending.decay(p)) };
  }

  const p = (pos - 2 * third) / Math.max(1, lastBar - 2 * third);
  return {
    decay: cfg.decayMax,
    duration: round3(cfg.durationStart + (DURATION_END - cfg.durationStart) * ending.duration(p)),
  };
}

const noOpts: OptsAt = () => ({});

function planGamelanLayer(rng: Rng, bars: number[], cfg: GamelanConfig): Mutation[] {
  const mutations: Mutation[] = [];

  // segments 0..3 share one progression 0..1; the last part gets fresh voices and its own 0..1
  const firstBars = bars.slice(0, LAST_SEGMENT).reduce((a, b) => a + b, 0);
  const lastBars = bars[LAST_SEGMENT];
  const voicesFirst = makeVoices(rng, cfg.pattern);
  const voicesLast = makeVoices(rng, cfg.pattern);
  const ending: Ending = { decay: makeCurve(rng), duration: makeCurve(rng) };

  let g = 0;                 // bar counter over the whole of A (drives the sequence index)
  let barsBefore = 0;        // bars before the current segment, inside the first four
  const segmentSequences: number[][] = [];

  for (let seg = 0; seg < bars.length; seg++) {
    const isLast = seg === LAST_SEGMENT;
    const muted = TRANSITIONS.has(seg);   // transitions play the muted rhythm
    const indices: number[] = [];

    for (let b = 0; b < bars[seg]; b++) {
      const progress = isLast ? progressOf(b, lastBars) : progressOf(barsBefore + b, firstBars);
      const voices = isLast ? voicesLast : voicesFirst;
      const optsAt: OptsAt = isLast
        ? (pos) => endingOpts(b * SEQUENCE_STEPS + pos, lastBars, cfg, ending)
        : noOpts;

      mutations.push({
        type: "add", where: ["sequences"], probability: 1,
        injection: buildBar(voices, progress, cfg, muted, optsAt),
      } as Mutation);

      indices.push(cfg.existingSequences + g);
      g++;
    }

    segmentSequences.push(indices);
    if (!isLast) barsBefore += bars[seg];
  }

  // one metaSequence per segment: FIRST_META .. FIRST_META + 4
  segmentSequences.forEach((sequence, seg) => {
    mutations.push({
      type: "change",
      where: ["metaSequences", FIRST_META + seg],
      probability: 1,
      injection: { type: "sequential", sequence },
    } as Mutation);
  });

  return mutations;
}

// ---- stages (order lives in makePlan) ---------------------------------------

export function makePlan(rng: Rng): Plan {
  // lengths in bars, shared by both layers
  const bars = SEGMENT_BARS.map(([lo, hi]) => pickInt(rng, lo, hi));

  // start of each segment in steps = where each metaSequence kicks in
  const times: number[] = [];
  let at = 0;
  for (const n of bars) {
    times.push(at);
    at += n * SEQUENCE_STEPS;
  }

  const structure: Section<SectionName>[] = [{ name: "A", start: 0, end: at }];
  const gamelan = planGamelanLayer(rng, bars, GAMELAN);
  const gamelan2 = planGamelanLayer(rng, bars, GAMELAN2);

  return { structure, times, gamelan, gamelan2 } as Plan;
}