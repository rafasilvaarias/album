import { BAR, type SectionHandler } from "$lib/engine";
import type { Tracks } from "../tracks";
import type { Plan, SectionName } from "../plan";

//minimalist
export const b: SectionHandler<Tracks, SectionName, Plan> = ({ s, rng, sched, plan }) => {
    sched.seq(s.start, "breathing", "b");
    sched.seq(s.start, "machine", "b");
    sched.seq(s.start, "clicks", "b");
    sched.seq(s.start, "synth", "b");
    sched.seq(s.start, "pad", "b");
    sched.seq(plan.voicePoints?.start ?? s.start, "voice", "b");
    sched.fadeIn("voice", plan.voicePoints?.start ?? s.start, s.end - (plan.voicePoints?.start ?? s.start) - 1);

    
    const middlePoint = Math.floor(s.start + ((s.end - s.start) / 2));
    sched.eqSweep("breathing", s.start, middlePoint - s.start, [0,-0.3, -0.5]);
    sched.eqSweep("machine", s.start, middlePoint - s.start, [0,-0.3, -0.5]);

    sched.eqSweep("breathing", middlePoint, s.end-middlePoint, [0,0,0]);
    sched.eqSweep("machine", middlePoint, s.end-middlePoint, [0,0,0]);
}
