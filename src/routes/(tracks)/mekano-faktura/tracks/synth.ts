import { defineTrack} from "$lib/engine";
import schema from "../schemas/synth.json";
import { type Plan } from "../plan";

export const synth = defineTrack({
  schema,
  gain: .5,
  pan: null,
  eq: null,
  reverb: 0.4,
  seq: { off: 0, b:1, c:2}, // metaSequence indices

  
  mutations: (rng, plan: Plan) => {
    const muts = [
      ...plan.synth
    ];
  
    return muts;
  },
  
});

