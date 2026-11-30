import {
  coordinates, unit, makeEpicycles,
  type Rng, type Section, type Mutation,
} from "$lib/engine";
import type { SectionName } from "./plan";

/**
 * Voice mutations. One sample (samples[0]), only in the middle of B -> the middle of C.
 *
 * Two points are picked on bar boundaries: `start` around the middle of B and `end` around
 * the middle of C (both in steps, see VoicePoints). Two curves run between them:
 *  - rise: start -> start of C   (duration 0.03 -> 0.25, offset 0 -> 0.25)
 *  - fall: start of C -> end     (duration 0.25 -> 0.03, offset 0.25 -> 0)
 * Each curve has its own epicycle path: x wobbles the duration, y wobbles the offset.
 * The wobble is multiplied by sin(pi * progress), so the curve is pinned exactly at its
 * start and gets its freedom in the middle.
 *
 * A bar is 8 steps, each step is [null, hit, null, hit]. Bars before `start` in B and
 * after `end` in C are a silent bar, so the metaSequences keep the length of the sections.
 */

export type VoicePoints = { start: number; end: number };   // absolute positions, in steps

const BAR_STEPS = 8;
const HIT_SLOTS = [1, 3];            // [null, hit, null, hit]
const SLOTS_PER_STEP = 4;
const POINT_SPREAD = 1;              // the points sit at the middle ± this many bars

const MIN_DURATION = 0.03;
const MAX_DURATION = 0.25;
const MIN_OFFSET = 0.25;
const MAX_OFFSET = 0;
const WOBBLE = 0.35;                 // how far the epicycle can pull a value off the straight line

const VOICE_SAMPLE = 0;
const EXISTING_SEQUENCES = 1;        // sequences already in the json
const SILENT_BAR = EXISTING_SEQUENCES;   // index of the silent bar we add first
const B_META_SEQUENCE = 1;
const C_META_SEQUENCE = 2;

type Hit = { name: string; sample: number; gain: number; offset: number; duration: number };
type Slot = Hit | null | Slot[];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const round4 = (v: number) => Math.round(v * 10000) / 10000;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const barsOf = (s: Section<SectionName>) => Math.floor((s.end - s.start) / BAR_STEPS);

/** picks the two points: around the middle of B and around the middle of C, on bar boundaries */
export function pickVoicePoints(rng: Rng, structure: Section<SectionName>[]): VoicePoints | null {
  const b = structure.find((s) => s.name === "B");
  const c = structure.find((s) => s.name === "C");
  if (!b || !c) return null;

  const bBars = barsOf(b);
  const cBars = barsOf(c);
  if (bBars < 2 || cBars < 2) return null;

  const pick = (bars: number) =>
    Math.min(bars - 1, Math.max(1, Math.round(bars / 2) + rng.int(-POINT_SPREAD, POINT_SPREAD)));

  return {
    start: b.start + pick(bBars) * BAR_STEPS,
    end: c.start + pick(cBars) * BAR_STEPS,
  };
}

/** `bars` bars of voice along one curve. rising: low -> high, otherwise high -> low */
function planSegment(rng: Rng, bars: number, rising: boolean): Slot[][] {
  const path = makeEpicycles(rng);
  const totalHits = bars * BAR_STEPS * HIT_SLOTS.length;
  const result: Slot[][] = [];

  for (let b = 0; b < bars; b++) {
    const bar: Slot[] = [];
    for (let k = 0; k < BAR_STEPS; k++) {
      const step: Slot[] = Array(SLOTS_PER_STEP).fill(null);

      HIT_SLOTS.forEach((slotIndex, h) => {
        // stops one hit short of the far end: the next curve starts there
        const p = ((b * BAR_STEPS + k) * HIT_SLOTS.length + h) / totalHits;
        const { x, y } = coordinates(p, path);

        const trend = rising ? p : 1 - p;
        const wobble = 2 * WOBBLE * Math.sin(Math.PI * p);
        const mixDuration = clamp01(trend + (unit(x) - 0.5) * wobble);
        const mixOffset = clamp01(trend + (unit(y) - 0.5) * wobble);

        step[slotIndex] = {
          name: "V", sample: VOICE_SAMPLE, gain: 1,
          offset: round4(lerp(MIN_OFFSET, MAX_OFFSET, mixOffset)),
          duration: round4(lerp(MIN_DURATION, MAX_DURATION, mixDuration)),
        };
      });

      bar.push(step);
    }
    result.push(bar);
  }
  return result;
}

export function planVoice(
  rng: Rng, structure: Section<SectionName>[], points: VoicePoints | null,
): Mutation[] {
  const mutations: Mutation[] = [];
  const b = structure.find((s) => s.name === "B");
  const c = structure.find((s) => s.name === "C");
  if (!points || !b || !c) return mutations;

  const voiceInB = barsOf(b) - (points.start - b.start) / BAR_STEPS;   // bars from start to the end of B
  const voiceInC = (points.end - c.start) / BAR_STEPS;                 // bars from the start of C to end

  const add = (injection: Slot[]) =>
    mutations.push({ type: "add", where: ["sequences"], probability: 1, injection } as Mutation);

  const meta = (index: number, sequence: number[]) =>
    mutations.push({
      type: "change", where: ["metaSequences", index], probability: 1,
      injection: { type: "sequential", sequence },
    } as Mutation);

  // sequences are added after the existing ones, so the first voice bar is EXISTING_SEQUENCES
  let next = EXISTING_SEQUENCES;

  const bIndexes = planSegment(rng, voiceInB, true).map((bar) => { add(bar); return next++; });
  const cIndexes = planSegment(rng, voiceInC, false).map((bar) => { add(bar); return next++; });

  if (bIndexes.length > 0) meta(B_META_SEQUENCE, bIndexes);
  if (cIndexes.length > 0) meta(C_META_SEQUENCE, cIndexes);

  return mutations;
}