// src/routes/(site)/archive/+page.server.ts
import { getAllVersions, MAX_SEED, type Version } from "$lib/server/db";

/** How many undiscovered seeds to show on each side of a discovered one. */
const RADIUS = 100;
/** Undiscovered filter: first and last N seeds. */
const EDGE = 101;

export type Filter = "all" | "discovered" | "undiscovered";

export type ArchiveRow =
  | { kind: "row"; seed: number; name: string | null; date: string | null }
  | { kind: "gap" };

type Range = [number, number];

/** Merge overlapping or touching ranges (input sorted by start). */
function merge(ranges: Range[]): Range[] {
  const out: Range[] = [];
  for (const [lo, hi] of ranges) {
    const last = out.at(-1);
    if (last && lo <= last[1] + 1) last[1] = Math.max(last[1], hi);
    else out.push([lo, hi]);
  }
  return out;
}

/** Turn ranges of seeds into rows, with a gap marker wherever seeds are hidden. */
function rowsFromRanges(
  ranges: Range[],
  bySeed: Map<number, Version>,
  skipDiscovered: boolean,
): ArchiveRow[] {
  const rows: ArchiveRow[] = [];
  let cursor = 1;
  for (const [lo, hi] of ranges) {
    if (lo > cursor) rows.push({ kind: "gap" });
    for (let seed = lo; seed <= hi; seed++) {
      const v = bySeed.get(seed);
      if (v && skipDiscovered) continue;
      rows.push({
        kind: "row",
        seed,
        name: v?.name ?? null,
        date: v?.date ?? null,
      });
    }
    cursor = hi + 1;
  }
  if (cursor <= MAX_SEED) rows.push({ kind: "gap" });
  return rows;
}

export const load = ({ url }) => {
  const param = url.searchParams.get("filter");
  const filter: Filter =
    param === "discovered" || param === "undiscovered" ? param : "all";

  const versions = getAllVersions(); // sorted by seed
  const bySeed = new Map(versions.map((v) => [v.seed, v]));

  const edges: Range[] = [
    [1, Math.min(EDGE, MAX_SEED)],
    [Math.max(1, MAX_SEED - EDGE + 1), MAX_SEED],
  ];

  let rows: ArchiveRow[];
  if (filter === "discovered") {
    rows = versions.map((v) => ({
      kind: "row",
      seed: v.seed,
      name: v.name,
      date: v.date,
    }));
  } else if (filter === "undiscovered" || versions.length === 0) {
    rows = rowsFromRanges(merge(edges), bySeed, true);
  } else {
    const clusters = versions.map(
      (v): Range => [
        Math.max(1, v.seed - RADIUS),
        Math.min(MAX_SEED, v.seed + RADIUS),
      ],
    );
    rows = rowsFromRanges(merge(clusters), bySeed, false);
  }

  return {
    filter,
    rows,
    counts: {
      all: MAX_SEED,
      discovered: versions.length,
      undiscovered: MAX_SEED - versions.length,
    },
  };
};