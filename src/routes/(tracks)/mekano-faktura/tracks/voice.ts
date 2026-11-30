import { defineTrack} from "$lib/engine";
import schema from "../schemas/voice.json";
import { type Plan } from "../plan";

export const voice = defineTrack({
  schema,
  gain: 0.4,
  pan: null,
  eq: null,
  reverb: 0.5,
  seq: { off: 0, b:1, c:2}, // metaSequence indices

  
  mutations: (rng, plan: Plan) => {
    const muts = [
      ...plan.voice
    ];
  
    return muts;
  },
  
});

