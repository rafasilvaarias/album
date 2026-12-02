import type { SectionHandler } from "$lib/engine";
import type { Tracks } from "../tracks";
import type { Plan, SectionName } from "../plan";

const TRACK_NAMES = ["one", "two", "three", "four"] as const;

export const b: SectionHandler<Tracks, SectionName, Plan> = ({ s, sched, plan, rng }) => {
  sched.stopPoint(s.start);

  for (const name of TRACK_NAMES) sched.seq(s.start, name, "b");
  sched.seq(s.start, "five", "b"); // drums only play in B

  // plan.eq holds absolute beats: sweep the ones that start inside this section
  for (let i = 0; i < plan.eq.length - 1; i++) {
    const from = plan.eq[i];
    const to = plan.eq[i + 1];
    if (from.beat < s.start || from.beat >= s.end) continue;

    const duration = to.beat - from.beat;

    for (const name of TRACK_NAMES) {
      const { low, mid, high } = to.tracks[name];
      sched.eqSweep(name, from.beat, duration, [low, mid, high]);
    }
  }

  for (const name of TRACK_NAMES) {
    const beats = rng.pick([1,2,2,3,3,3,4]); 
    sched.fadeOut(name, s.end - beats, beats);
  }
};