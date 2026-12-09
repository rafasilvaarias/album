import { defineTrack} from "$lib/engine";
import schema from "../schemas/ks.json";
import { type Plan } from "../plan";

export const ks = defineTrack({
  schema,
  gain: 0.6,
  pan: null,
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
