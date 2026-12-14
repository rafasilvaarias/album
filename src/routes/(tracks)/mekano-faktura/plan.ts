import type { Rng, Section, Mutation } from "$lib/engine";
import { planBreathing, STEPS_PER_SEQUENCE, type Phase } from "./breathingMuts";
import { planClicks } from "./clicksMuts";
import { planSynth } from "./synthMuts";
import { planVoice, pickVoicePoints, type VoicePoints } from "./voiceMuts";

export type SectionName = "A" | "B" | "C";

export type CrossFade = { from: "breathing" | "machine"; to: "breathing" | "machine" };



/**
 * The phases of the breathing. Each phase is one metaSequence and one section:
 * the length of a section is the length of its phase (the sum of its parts' sequences).
 * Change the parts here and the sections, and everything that depends on them
 * (the synth), follow.
 */
export function makePhases(rng: Rng): Phase<SectionName>[] {
  return [
    {
      name: "A", metaSequence: 1,
      parts: [
        { kind: "hold", sequences: rng.pick([3,3,4,4,4,2,5]) },                                   // default
        { kind: "move", to: "rhythm", mode: "absolute", sequences: rng.pick([2,2,2,2,3,3,4]) },   // -> rhythm A
        { kind: "hold", sequences: rng.pick([1,1,1,2,2,3]) },
      ],
    },
    {
      name: "B", metaSequence: 2,
      parts: [
        { kind: "move", to: "random", mode: "absolute",    sequences: rng.pick([2,2,4,4,6,6]) },    // -> random A
        { kind: "move", to: "random", mode: "progressive", sequences: rng.pick([8,8,10,10,10,12,12,12,14]) }, // -> random B
        { kind: "move", to: "rhythm", mode: "absolute",    sequences: rng.pick([4,6,6,8]) },    // -> rhythm B
      ],
    },
    {
      name: "C", metaSequence: 3,
      parts: [
        { kind: "hold", sequences: rng.pick([4,3,2,3,4,3]) },                                   // rhythm B
        { kind: "move", to: "default", mode: "absolute", sequences: rng.pick([4,4,5,5,5,6,6,6,7]) },  // -> default
        { kind: "hold", sequences: rng.pick([2,2,3,3,4,4,4,4]) },                                   // default, then finish
      ],
    },
  ];

  return [
    {
      name: "A", metaSequence: 1,
      parts: [
        { kind: "hold", sequences: rng.pick([0]) },                                   // default
        { kind: "move", to: "rhythm", mode: "absolute", sequences: rng.pick([0]) },   // -> rhythm A
        { kind: "hold", sequences: rng.pick([0]) },
      ],
    },
    {
      name: "B", metaSequence: 2,
      parts: [
        { kind: "move", to: "random", mode: "absolute",    sequences: rng.pick([2]) },    // -> random A
        { kind: "move", to: "random", mode: "progressive", sequences: rng.pick([4]) }, // -> random B
        { kind: "move", to: "rhythm", mode: "absolute",    sequences: rng.pick([4]) },    // -> rhythm B
      ],
    },
    {
      name: "C", metaSequence: 3,
      parts: [
        { kind: "hold", sequences: rng.pick([2]) },                                   // rhythm B
        { kind: "move", to: "default", mode: "absolute", sequences: rng.pick([4]) },  // -> default
        { kind: "hold", sequences: rng.pick([4]) },                                   // default, then finish
      ],
    },
  ];
}

export type Plan = {
  structure: Section<SectionName>[];
  voicePoints: VoicePoints | null;
  breathing: Mutation[];
  clicks: Mutation[];
  synth: Mutation[];
  voice: Mutation[];
  crossFade: CrossFade;
};


/** sections laid end to end, sized by their breathing phase. start/end are in steps */
function makeStructure(phases: { name: SectionName; sequences: number }[]): Section<SectionName>[] {
  let start = 0;
  return phases.map(({ name, sequences }) => {
    const end = start + sequences * STEPS_PER_SEQUENCE;
    const section = { name, start, end };
    start = end;
    return section;
  });
}

export function makePlan(rng: Rng, phases: Phase<SectionName>[] = makePhases(rng)): Plan {
  const breathing = planBreathing(rng, phases);
  const structure = makeStructure(breathing.phases);
  const clicks = planClicks(rng, structure);
  const synth = planSynth(rng, structure);
  const voicePoints = pickVoicePoints(rng, structure);
  const voice = planVoice(rng, structure, voicePoints);

  const crossFade: CrossFade = rng.chance(0.5)
    ? { from: "machine", to: "breathing" }
    : { from: "breathing", to: "machine" };
  breathing.announce(crossFade.to); // stamps the progress messages now that the direction is known

  return { structure, voicePoints, breathing: breathing.mutations, clicks, synth, voice, crossFade };
}