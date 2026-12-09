import { defineTrack} from "$lib/engine";
import schema from "../schemas/hh.json";
import { type Plan } from "../plan";

export const hh = defineTrack({
  schema,
  gain: 0.05,
  pan: -0.3,
  eq: null,
  reverb: 0.2,
  seq: { off: 0, a:1 }, // metaSequence indices

  /*
  mutations: (rng, plan: Plan) => {
    const muts = [
      ...plan.kickSnare
    ];

    return muts;
  },
  */
  
});
