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
    sched.crossFade(plan.crossFade.from, plan.crossFade.to, trackStart, trackLength);


    sched.isolator(s.start, 0, [0, -0.4, -0.6]);
    sched.isolator(s.start, Math.min(s.end-(s.start), rng.int(16,48)), [0, 0, 0]);
};