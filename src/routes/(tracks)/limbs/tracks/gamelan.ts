import { defineTrack} from "$lib/engine";
import schema from "../schemas/gamelan.json";
import { type Plan } from "../plan";

export const gamelan = defineTrack({
  schema,
  gain: 1,  
  pan: 0,
  eq: null,
  reverb: 0.5,
  seq: { off: 0, a:1 }, // metaSequence indices

  mutations: (rng, plan: Plan) => {
    const muts = [
      ...plan.gamelan
    ];

    return muts;
  },
  
});
