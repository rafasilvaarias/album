import { defineTrack} from "$lib/engine";
import schema from "../schemas/drums.json";
import { type Plan } from "../plan";

export const five = defineTrack({
  schema,
  gain: 0.5,
  pan: 0,
  eq: {low: 0, mid: 0, high: 0},
  reverb: 0.1,
  seq: { off: 0, a:1, b:2 }, // metaSequence indices

  mutations: (rng, plan: Plan) => {
    const muts = [
      ...plan.five
    ];

    return muts;
  },
  
});
