import type { SectionHandler } from "$lib/engine";
import type { Tracks } from "../tracks";
import type { Plan, SectionName } from "../plan";

const TRACK_NAMES = ["one", "two", "three", "four"] as const;

// sparse hits that lock one by one. The drums are silent here, so only the four tracks.
export const a: SectionHandler<Tracks, SectionName, Plan> = ({ s, sched, plan }) => {
  for (const name of TRACK_NAMES) sched.seq(s.start, name, "a");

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
};