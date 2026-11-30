import { defineTrack} from "$lib/engine";
import schema from "../schemas/voice.json";
import { type Plan } from "../plan";

export const three = defineTrack({
  schema,
  gain: 1,
  pan: 0.35,
  eq: {low: 0, mid: 0, high: 0},
  reverb: 1,
  seq: { off: 0, a:1, b:2 }, // metaSequence indices

  mutations: (rng, plan: Plan) => {
    const muts = [
      ...plan.three
    ];

    return muts;
  },
  
});
