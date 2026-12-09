import { BAR, type SectionHandler } from "$lib/engine";
import type { Tracks } from "../tracks";
import type { Plan, SectionName } from "../plan";

const STEPS_PER_BAR = 12;                       // same bar the plan uses to build plan.times
const PERCUSSION = ["cct", "ts", "hh", "rc"] as const;

export const a: SectionHandler<Tracks, SectionName, Plan> = ({ s, sched, plan, rng }) => {
  sched.seq(s.end - 120, "ks", "off");

  const [part1, transition1, part2] = plan.times;

  // random order of the four tracks: the first three enter in part 1, the 4th joins at part 2
  const pool = [...PERCUSSION];
  const order: (typeof PERCUSSION)[number][] = [];
  while (pool.length) {
    const t = rng.pick(pool);
    pool.splice(pool.indexOf(t), 1);
    order.push(t);
  }

  // part 1: gamelan alone for the 1st quarter, then one random track per following quarter
  const quarter = Math.floor((transition1 - part1) / STEPS_PER_BAR / 4) * STEPS_PER_BAR;   // on a bar line
  order.slice(0, 3).forEach((track, k) => sched.seq(part1 + (k + 1) * quarter, track, "a"));

  // part 2: all four come in together, exactly at its start (the 4th included)
  for (const track of order) sched.seq(part2, track, "a");

  // part, transition, part, transition, part -> metaSequences 1..5
  plan.times.forEach((t, i) => {
    sched.seq(t, "gamelan", i + 1);
    if ((i + 1) >= 3) sched.seq(t, "gamelan2", i + 1);

    // transitions stop the percussion
    if ((i + 1) % 2 === 0) {
      sched.stopPoint(t);
      for (const track of PERCUSSION) sched.seq(t, track, "off");
    }

    if ((i + 1) === 5) {
      sched.seq(t, "cct", "a");
      sched.fadeOut("cct", t, (s.end - 72) - t);
    }
  });
};