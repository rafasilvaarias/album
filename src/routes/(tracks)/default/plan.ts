import { BAR, type Rng, type Section, type Mutation } from "$lib/engine";

export type SectionName = "A";

export type Plan = {
  structure: Section<SectionName>[];
};

// ---- stages (order lives in makePlan) ---------------------------------------

export function makePlan(rng: Rng): Plan {
  const structure: Section<SectionName>[] = [{ name: "A", start: 0, end: 8 }];

  return { structure } as Plan;
}