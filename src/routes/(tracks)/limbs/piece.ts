import { definePiece } from "$lib/engine";
import { tracks } from "./tracks";
import { makePlan } from "./plan";
import { sections } from "./sections";
import visualizer from "./visualizer.svelte";

export const piece = definePiece({
  name: "Perfect Limbs",
  bpm: 167,
  subdivision: 2,
  tracks,
  plan: makePlan,
  visualizer: visualizer,

  compose({ rng, sched, plan }) {
    const { structure } = plan;

    structure.forEach((s, i) => sections[s.name]({ s, i, structure, rng, sched, plan }));

    sched.end(structure[structure.length - 1].end);
  },
});
