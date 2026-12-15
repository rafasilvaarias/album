import {
  coordinates, unit, makeEpicycles,
  type Rng, type Section, type Mutation,
} from "$lib/engine";
import type { SectionName } from "./plan";

/**
 * Clicks mutations. Sections A, B and C each get a run of sequences.
 *
 * Musical shape (unchanged): the section is laid out in 8-step bars. Every bar has its own
 * epicycle path (progress 0..1 = position 0..8 inside the bar):
 *  - x -> the time until the next hit, between MAX_TIME and 0.0625 steps.
 *  - y -> which click offset to play, at the same progress as the x that was read.
 * Even bars: x=0 -> max time, x=1 -> min time; y=0 -> lowest offset, y=1 -> highest.
 * Odd bars:  both are inverted: x=0 -> min time, x=1 -> max time; y=0 -> highest offset.
 *
 * Grouping (new): the hits of the whole section are then cut into sequences of 4 tempos,
 * except the first and last sequence of the section, which have 2 tempos. Bar boundaries
 * and sequence boundaries are independent, so a sequence can span the end of one bar and
 * the start of the next. A 32-step section becomes 2 + 7x4 + 2 = 8 sequences.
 *
 * Sequence shape (all hits live in one innermost array), N = tempos of the sequence:
 *   [[[[hit, hit, ..., hit], null x(N-1)], null x(N-1)], null x(N-1)]
 * Each hit's `delay` = real time inside the sequence - inherent position.
 */

const BAR_STEPS = 8;       // length of one low->high (or high->low) ramp
const FULL_STEPS = 4;      // tempos in a normal sequence
const EDGE_STEPS = 2;      // tempos in the first and last sequence of a section
const WRAPS = 3;           // [hits, null x(N-1)] wrapped 3 times

const MAX_TIME = 0.75;
const MIN_TIME = 0.0625;
const ODD_CUTOFF = 7.5;    // odd bars end slow, so no hits past this position in the bar

const CLICK_SAMPLE = 0;
const CLICK_OFFSETS = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75];
const CLICK_DURATION = 0.25;

const EXISTING_SEQUENCES = 1;
const META_SEQUENCES: Record<string, number> = { A: 1, B: 2, C: 3 };

type Hit = {
  name: string; sample: number; gain: number; offset: number; duration: number; delay: number;
};
type Slot = Hit | null | Slot[];
type Event = { at: number; offset: number; duration: number };

const slot = (v: number, n: number) => Math.min(n - 1, Math.floor(unit(v) * n));
const round4 = (v: number) => Math.round(v * 10000) / 10000;

/** time until the next hit, from x */
function timeOf(x: number, inverted: boolean): number {
  const u = unit(x);
  return inverted
    ? MIN_TIME + u * (MAX_TIME - MIN_TIME)
    : MAX_TIME - u * (MAX_TIME - MIN_TIME);
}

/** click offset from y: low -> high on even bars, high -> low on odd bars */
function offsetOf(y: number, inverted: boolean): number {
  const i = slot(y, CLICK_OFFSETS.length);
  return CLICK_OFFSETS[inverted ? CLICK_OFFSETS.length - 1 - i : i];
}

/** [content, null x(divisions-1)] */
const wrap = (content: Slot, divisions: number): Slot[] =>
  [content, ...Array<null>(divisions - 1).fill(null)];

/** sequence lengths (in steps) for a section: 2, 4, 4, ..., 4, 2 */
function sequenceLengths(totalSteps: number): number[] {
  if (totalSteps < EDGE_STEPS) return [];
  if (totalSteps < EDGE_STEPS * 2) return [totalSteps];   // too short for two edges

  const lengths = [EDGE_STEPS];
  let remaining = totalSteps - EDGE_STEPS * 2;
  while (remaining >= FULL_STEPS) {
    lengths.push(FULL_STEPS);
    remaining -= FULL_STEPS;
  }
  if (remaining > 0) lengths.push(remaining);             // leftover becomes a short sequence
  lengths.push(EDGE_STEPS);
  return lengths;
}

/** one 8-step bar of events, positions relative to the bar start */
function planBarEvents(rng: Rng, inverted: boolean): Event[] {
  const path = makeEpicycles(rng);
  const events: Event[] = [];
  const limit = inverted ? ODD_CUTOFF : BAR_STEPS;

  let pos = 0;
  while (pos <= limit && pos < BAR_STEPS) {
    const p = coordinates(pos / BAR_STEPS, path);
    const time = timeOf(p.x, inverted);
    events.push({
      at: pos,
      offset: offsetOf(p.y, inverted),
      duration: Math.min(CLICK_DURATION, time),
    });
    pos += time;
  }
  return events;
}

/** build one sequence of `steps` tempos from events (positions relative to the sequence start) */
function buildSequence(events: Event[], steps: number): Slot[] {
  // hit i of n sits at i/n of the innermost slot; delay carries the rest of the way
  const innerSlot = 1 / steps ** (WRAPS - 1);
  const n = events.length;
  const hits: Hit[] = events.map((e, i) => ({
    name: "K", sample: CLICK_SAMPLE, gain: 1,
    offset: e.offset, duration: e.duration,
    delay: round4(e.at - (i / n) * innerSlot),
    attack: 0,
  }));

  let seq: Slot = hits;
  for (let l = 0; l < WRAPS; l++) seq = wrap(seq, steps);
  return seq as Slot[];
}

export function planClicks(rng: Rng, structure: Section<SectionName>[]): Mutation[] {
  const mutations: Mutation[] = [];
  let sequenceCount = 0;
  let bars = 0;   // global bar counter, drives the even/odd inversion

  for (const name of ["A", "B", "C"] as const) {
    const section = structure.find((s) => s.name === name);
    if (!section) continue;

    const total = section.end - section.start;
    const lengths = sequenceLengths(total);
    if (lengths.length === 0) continue;

    // 1. the whole section's hits, from 8-step bars (positions relative to the section start)
    const events: Event[] = [];
    const barCount = Math.ceil(total / BAR_STEPS);
    for (let b = 0; b < barCount; b++) {
      const barEvents = planBarEvents(rng, bars % 2 === 1);
      bars++;
      for (const e of barEvents) {
        const at = b * BAR_STEPS + e.at;
        if (at < total) events.push({ ...e, at });
      }
    }

    // 2. cut them into sequences of 2 / 4 / ... / 2 steps
    const first = sequenceCount;
    let start = 0;
    for (const steps of lengths) {
      const end = start + steps;
      const inSeq = events
        .filter((e) => e.at >= start && e.at < end)
        .map((e) => ({ ...e, at: e.at - start }));

      mutations.push({
        type: "add", where: ["sequences"], probability: 1,
        injection: buildSequence(inSeq, steps),
      } as Mutation);
      sequenceCount++;
      start = end;
    }

    mutations.push({
      type: "change",
      where: ["metaSequences", META_SEQUENCES[name]],
      probability: 1,
      injection: {
        type: "sequential",
        sequence: Array.from({ length: lengths.length }, (_, i) => EXISTING_SEQUENCES + first + i),
      },
    } as Mutation);
  }

  return mutations;
}