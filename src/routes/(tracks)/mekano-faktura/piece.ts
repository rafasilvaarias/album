import { definePiece } from "$lib/engine";
import { tracks } from "./tracks";
import { makePlan } from "./plan";
import { sections } from "./sections";
import visualizer from "./visualizer.svelte";

export const piece = definePiece({
  name: "Mekano-Faktura",
  bpm: 93,
  subdivision: 1,
  tracks,
  plan: makePlan,
  visualizer: visualizer,

  compose({ rng, sched, plan }) {
    const { structure } = plan;

    structure.forEach((s, i) => sections[s.name]({ s, i, structure, rng, sched, plan }));

    sched.stopPoints(structure.map((s) => s.start));
    sched.end(structure[structure.length - 1].end);
  },
});
