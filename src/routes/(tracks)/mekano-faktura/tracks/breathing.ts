import { defineTrack} from "$lib/engine";
import schema from "../schemas/breathing.json";
import { type Plan } from "../plan";

export const breathing = defineTrack({
  schema,
  gain: .2,
  pan: null,
  eq: {low: 0, mid: 0, high: 0},
  reverb: 0.1,
  seq: { off: 0, a:1, b:2, c:3 }, // metaSequence indices

  mutations: (rng, plan: Plan) => {
    const muts = [
      ...plan.breathing
    ];
  
    return muts;
  },
});

