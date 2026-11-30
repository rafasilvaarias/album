import { BAR, type SectionHandler } from "$lib/engine";
import type { Tracks } from "../tracks";
import type { Plan, SectionName } from "../plan";

// maximalist
export const a: SectionHandler<Tracks, SectionName, Plan> = ({ s, sched, plan, rng }) => {
    const [first, ...rest] = plan.structure;
    const last = rest.at(-1) ?? first;
    const trackStart = first.start;
    const trackLength = last.end - first.start;  
    
    sched.seq(s.start, "breathing", "a");
    sched.seq(s.start, "machine", "a");
    sched.seq(Math.min(s.start + rng.pick([16,32]), s.end), "clicks", "a");

    // one crossfade over the entire track, scheduled once, from the first section
    if (rng.chance(0.5)) sched.crossFade("machine", "breathing", trackStart, trackLength);
    else sched.crossFade("breathing", "machine", trackStart, trackLength);
};