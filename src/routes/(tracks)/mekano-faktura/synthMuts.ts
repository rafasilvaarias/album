import {
  coordinates, tangent, unit, makeEpicycles,
  type Rng, type Section, type Mutation,
} from "$lib/engine";
import type { SectionName } from "./plan";

/**
 * Synth mutations. Only section B has material for now.
 *
 * B is a run of 2-step sequences, one per loop, so the metaSequence "b" plays them in
 * order: loop, loop, loop, fill, loop, loop, loop, fill, ...
 * Every sequence has the shape  [loop, [note, loop, note, loop]]: the loop (or fill) is
 * interrupted by a note, resumes where it would have been (+1.25, +1.75), and so on.
 *
 * Three epicycle paths run over the whole of B (progress 0..1):
 *  - loop path: x -> which loop variation (first to last over B),
 *               y -> a negative delay on the resuming hits (syncopated -> grid)
 *  - fill path: x -> which fill variation (1st to 11th over the fills of B)
 *  - note path: x -> which lead step (offset = step * 0.5), y -> which BL sample.
 *               Per loop, the first note sits on the anchor and the second on anchor + tangent.
 */

// the two bases: one of them replaces samples[0]. `variations` = how many 2-step loops it has
const BASES = [
  { name: "synthB1.wav", variations: 18 },
  { name: "synthB2.wav", variations: 13 },
];

const FILL_VARIATIONS = 11;          // 2-step variations in synthBF
const FILL_EVERY = 4;                // loop, loop, loop, fill

const LEAD_STEPS = 13;               // lead notes: step * 0.5 of offset, steps 0..12
const LEAD_SAMPLES = [1, 2, 3];      // synthBL1..3 in the json's samples array
const LOOP_SAMPLE = 0;               // samples[0], swapped for the chosen base
const FILL_SAMPLE = 4;               // synthBF in the json's samples array

const LOOP_STEPS = 2;                // a loop / fill variation (and its spacing) is 2 steps
const NOTE_OFFSET_UNIT = 0.5;        // offset between lead steps
const SUB_DURATION = 0.25;           // a note / a resumed hit lasts one quarter step
const RESUME_OFFSETS = [1.25, 1.75]; // where the loop would be when it resumes after each note
const MAX_DELAY = 0.125;             // the resuming hits start up to this early, then relax to 0

const EXISTING_SEQUENCES = 7;        // sequences already in the json; ours are added after them
const B_META_SEQUENCE = 1;           // index in "metaSequences" (the "b" placeholder)

type Hit = {
  name: string; sample: number; gain: number; offset: number; duration: number; delay?: number;
};
type Slot = Hit | Slot[];

const hit = (sample: number, offset: number, duration: number, delay?: number): Hit => ({
  name: "K", sample, gain: 1, offset, duration, ...(delay === undefined ? {} : { delay }),
});

/** continuous grid value -> slot 0..n-1 */
const slot = (v: number, n: number) => Math.min(n - 1, Math.floor(unit(v) * n));

/** i-th of n items -> progress 0..1, the last one lands exactly on 1 */
const progressOf = (i: number, n: number) => (n > 1 ? i / (n - 1) : 0);

const round3 = (v: number) => Math.round(v * 1000) / 1000;

export function tagHits(sequence: unknown, skip?: Set<unknown>) {
  const hits: { message?: string }[] = [];
  const walk = (n: unknown) => {
    if (n === null || n === undefined) return;
    if (Array.isArray(n)) n.forEach(walk);
    else if (!skip?.has(n)) hits.push(n as { message?: string });
  };
  walk(sequence);
  hits.forEach((h, i) => {
    const m = `r${i}of${hits.length}`;
    h.message = h.message ? `${h.message} ${m}` : m;
  });
}

export function planSynth(rng: Rng, structure: Section<SectionName>[]): Mutation[] {
  const mutations: Mutation[] = [];

  const b = structure.find((s) => s.name === "B");
  if (!b) return mutations;

  // 50/50: which base replaces the first sample
  const base = rng.pick(BASES);

  const loops = Math.floor((b.end - b.start) / LOOP_STEPS);   // exactly the duration of B
  const fills = Math.floor(loops / FILL_EVERY);
  const loopPath = makeEpicycles(rng);
  const fillPath = makeEpicycles(rng);
  const notePath = makeEpicycles(rng);

  for (let l = 0; l < loops; l++) {
    const isFill = l % FILL_EVERY === FILL_EVERY - 1;
    const sample = isFill ? FILL_SAMPLE : LOOP_SAMPLE;

    const loop = coordinates(progressOf(l, loops), loopPath);
    // the variation comes from the fill path on fills, from the loop path otherwise
    const variation = isFill
      ? slot(coordinates(progressOf((l + 1) / FILL_EVERY - 1, fills), fillPath).x, FILL_VARIATIONS)
      : slot(loop.x, base.variations);
    const offset = variation * LOOP_STEPS;

    // y goes 0 -> 8 over B: -MAX_DELAY at the start (syncopated), 0 at the end (on the grid)
    const delay = round3(-MAX_DELAY * Math.abs(Math.cos(Math.PI * loop.y)));

    

    // first note: the anchor of the note path. second note: anchor + drift (x and y)
    const anchor = coordinates(progressOf(l, loops), notePath);
    const drift = tangent(progressOf(l, loops), notePath);
    const notePoints = [anchor, { x: anchor.x + drift.x, y: anchor.y + drift.y }];

    const note = (n: number): Hit => {
      const p = notePoints[n];
      return hit(LEAD_SAMPLES[slot(p.y, LEAD_SAMPLES.length)], slot(p.x, LEAD_STEPS) * NOTE_OFFSET_UNIT, SUB_DURATION);
    };
    const resume = (n: number): Hit => hit(sample, offset + RESUME_OFFSETS[n], SUB_DURATION, delay);

    // one sequence = 2 steps
    // normal loops: 4 straight quarter-hits. fills: 2 long hits covering the same 4 positions
    const straight = isFill
      ? Array.from({ length: 2 }, (_, k) =>
          hit(sample, offset + k * 2 * SUB_DURATION, 2 * SUB_DURATION),
        )
      : Array.from({ length: 4 }, (_, k) =>
          hit(sample, offset + k * SUB_DURATION, SUB_DURATION),
        );

    const resumes = [resume(0), resume(1)];
    const sequence: Slot[] = [
      straight,
      [note(0), resumes[0], note(1), resumes[1]],
    ];

    // fills: resumes get no message, so the 4 messages are
    // long, long, note, note -> [m,_,m,_,m,h,m,h]
    tagHits(sequence, isFill ? new Set(resumes) : undefined);

    mutations.push({ type: "add", where: ["sequences"], probability: 1, injection: sequence } as Mutation);
  }

  mutations.unshift(
    { type: "change", where: ["samples", LOOP_SAMPLE], probability: 1, injection: base.name } as Mutation,
  );

  // metaSequence "b" plays the sequences we just added: EXISTING_SEQUENCES .. last
  if (loops > 0) {
    mutations.push({
      type: "change",
      where: ["metaSequences", B_META_SEQUENCE],
      probability: 1,
      injection: {
        type: "sequential",
        sequence: Array.from({ length: loops }, (_, i) => EXISTING_SEQUENCES + i),
      },
    } as Mutation);
  }

  return mutations;
}