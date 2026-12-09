import { defineTrack} from "$lib/engine";
import schema from "../schemas/rc.json";
import { type Plan } from "../plan";

export const rc = defineTrack({
  schema,
  gain: 0.15,
  pan: -0.7,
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
