import { defineTrack} from "$lib/engine";
import schema from "../schemas/ts.json";
import { type Plan } from "../plan";

export const ts = defineTrack({
  schema,
  gain: 0.2,
  pan: 0.3,
  eq: null,
  reverb: 0.3,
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
