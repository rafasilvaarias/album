import { defineTrack} from "$lib/engine";
import schema from "../schemas/cct.json";
import { type Plan } from "../plan";

export const cct = defineTrack({
  schema,
  gain: 0.3,
  pan: -0.1,
  eq: null,
  reverb: 0.4,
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
