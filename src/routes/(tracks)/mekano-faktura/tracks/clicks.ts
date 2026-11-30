import { defineTrack} from "$lib/engine";
import schema from "../schemas/clicks.json";
import { type Plan } from "../plan";

export const clicks = defineTrack({
  schema,
  gain: 0.35,
  pan: null,
  eq: null,
  reverb: 0.5,
  seq: { off: 0, a:1, b:2, c:3 }, // metaSequence indices

  
  mutations: (rng, plan: Plan) => {
    const muts = [
      ...plan.clicks
    ];
  
    return muts;
  },
  
});

