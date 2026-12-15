import { BAR, type SectionHandler } from "$lib/engine";
import type { Tracks } from "../tracks";
import type { Plan, SectionName } from "../plan";

// maximalist
export const c: SectionHandler<Tracks, SectionName, Plan> = ({ s, sched, plan, rng }) => {
  //sched.seq(s.start - 32, "drums", "a");
  sched.seq(s.start, "breathing", "c");
  sched.seq(s.start, "machine", "c");
  sched.seq(s.start, "synth", "c");
  sched.seq(s.start, "pad", "off");
  sched.seq(s.start, "clicks", "c");

  sched.seq(Math.max(s.end - rng.pick([32, 40, 40, 48, 48]), s.start), "synth", "off");
  sched.seq(Math.max(s.end - rng.pick([16, 32, 32, 48, 64]), s.start), "clicks", "off");

  sched.seq(s.start, "voice", "c");
  sched.seq(plan.voicePoints?.end ?? s.end, "voice", "off");
  sched.fadeOut("voice", s.start + 1, (plan.voicePoints?.end ?? s.end) - s.start);

  const sweepDuration = Math.min(s.end-(s.start), rng.int(16,48));
  sched.isolator(s.end - sweepDuration, sweepDuration, [-0.6, -0.4, 0]);
};