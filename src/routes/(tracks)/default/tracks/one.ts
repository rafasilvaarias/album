import { defineTrack} from "$lib/engine";
import schema from "../schemas/voice.json";
import { type Plan } from "../plan";

export const one = defineTrack({
  schema,
  gain: 1,
  pan: null,
  eq: null,
  reverb: null,
  seq: { off: 0, a:1 }, // metaSequence indices

  mutations: (rng, plan: Plan) => {
    const muts = [
      ...plan.one
    ];

    return muts;
  },
  
});
