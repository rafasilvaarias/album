import {
  coordinates, unit, makeEpicycles,
  type Rng, type Section, type Mutation,
} from "$lib/engine";
import type { SectionName } from "./plan";

/**
 * Clicks mutations. Sections A, B and C each get a run of 8-step bars, one sequence per bar.
 *
 * Every bar has its own epicycle path (progress 0..1 = position 0..8 inside the bar):
 *  - x -> the time until the next hit, between 1 and 0.0625 steps.
 *  - y -> which click offset to play, at the same progress as the x that was read.
 * Even bars: x=0 -> time 1, x=1 -> time 0.0625; y=0 -> lowest offset, y=1 -> highest.
 * Odd bars:  both are inverted: x=0 -> time 0.0625, x=1 -> time 1; y=0 -> highest offset.
 *
 * Bar shape (all hits live in one innermost array):
 *   [[[[hit, hit, ..., hit], null x7], null x7], null x7]
 * Each hit's `delay` = real time - inherent position, so it can reach ~8 steps.
 */

const BAR_STEPS = 8;
const DIVISIONS = 8;
const WRAPS = 3;                                   // [hits,null x7] wrapped 3 times
const INNER_SLOT = 1 / DIVISIONS ** (WRAPS - 1);   // slot holding the hits array: 1/64 step

const MAX_TIME = 0.75;
const MIN_TIME = 0.0625;

const CLICK_SAMPLE = 0;
const CLICK_OFFSETS = [0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75];
const CLICK_DURATION = 0.25;

const EXISTING_SEQUENCES = 1;
const META_SEQUENCES: Record<string, number> = { A: 1, B: 2, C: 3 };

type Hit = {
  name: string; sample: number; gain: number; offset: number; duration: number; delay: number;
};
type Slot = Hit | null | Slot[];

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

/** [content, null x7] */
const wrap = (content: Slot): Slot[] => [content, ...Array<null>(DIVISIONS - 1).fill(null)];

function planBar(rng: Rng, inverted: boolean): Slot[] {
  const path = makeEpicycles(rng);
  const events: { at: number; offset: number; duration: number }[] = [];

  const ODD_CUTOFF = 7.5;   // odd bars end slow, so no hits past this position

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

  // hit i of n sits at i/n of the innermost slot; delay carries the rest of the way
  const n = events.length;
  const hits: Hit[] = events.map((e, i) => ({
    name: "K", sample: CLICK_SAMPLE, gain: 1,
    offset: e.offset, duration: e.duration,
    delay: round4(e.at - (i / n) * INNER_SLOT),
    attack: 0,
  }));

  let bar: Slot = hits;
  for (let l = 0; l < WRAPS; l++) bar = wrap(bar);
  return bar as Slot[];
}

export function planClicks(rng: Rng, structure: Section<SectionName>[]): Mutation[] {
  const mutations: Mutation[] = [];
  let sequenceCount = 0;
  let bars = 0;   // global bar counter, drives the even/odd inversion

  for (const name of ["A", "B", "C"] as const) {
    const section = structure.find((s) => s.name === name);
    if (!section) continue;

    const count = Math.floor((section.end - section.start) / BAR_STEPS);
    const first = sequenceCount;

    for (let i = 0; i < count; i++) {
      mutations.push({
        type: "add", where: ["sequences"], probability: 1,
        injection: planBar(rng, bars % 2 === 1),
      } as Mutation);
      sequenceCount++;
      bars++;
    }

    if (count === 0) continue;
    mutations.push({
      type: "change",
      where: ["metaSequences", META_SEQUENCES[name]],
      probability: 1,
      injection: {
        type: "sequential",
        sequence: Array.from({ length: count }, (_, i) => EXISTING_SEQUENCES + first + i),
      },
    } as Mutation);
  }

  return mutations;
}