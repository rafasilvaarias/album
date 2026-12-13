// src/lib/server/db.ts
import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import schema from "../../../db/schema.sql?raw";

/** 26^5: every possible 5-letter name has exactly one seed */
export const MAX_SEED = 11_881_376;

export type Version = {
  seed: number;
  name: string;
  /** ISO date, YYYY-MM-DD */
  date: string;
};

const dbPath = resolve(process.env.DB_PATH ?? "data/wbmsc.db");
mkdirSync(dirname(dbPath), { recursive: true });

const db = new Database(dbPath);
db.pragma("journal_mode = WAL");
db.exec(schema);

const qAll = db.prepare("SELECT seed, name, date FROM versions ORDER BY seed");
const qCount = db.prepare("SELECT COUNT(*) AS n FROM versions");
const qExists = db.prepare("SELECT 1 FROM versions WHERE seed = ?");
const qNameTaken = db.prepare("SELECT 1 FROM versions WHERE name = ?");
const qInsert = db.prepare(
  "INSERT INTO versions (seed, name, date) VALUES (?, ?, ?)",
);

/** All discovered versions, sorted by seed. */
export const getAllVersions = () => qAll.all() as Version[];

export const countVersions = () => (qCount.get() as { n: number }).n;

export const isDiscovered = (seed: number) => qExists.get(seed) !== undefined;

export const isNameTaken = (name: string) => qNameTaken.get(name) !== undefined;

/** A random seed that is not in the database (null if every seed is taken). */
export function pickUndiscoveredSeed(): number | null {
  if (countVersions() >= MAX_SEED) return null;
  // The table is tiny compared to 11.8M, so this practically never loops.
  for (;;) {
    const seed = 1 + Math.floor(Math.random() * MAX_SEED);
    if (!isDiscovered(seed)) return seed;
  }
}

/** "ok", or which unique constraint was hit. */
export function insertVersion(
  seed: number,
  name: string,
  date: string,
): "ok" | "name" | "seed" {
  try {
    qInsert.run(seed, name, date);
    return "ok";
  } catch (e: any) {
    if (String(e?.code).startsWith("SQLITE_CONSTRAINT")) {
      return isNameTaken(name) ? "name" : "seed";
    }
    throw e;
  }
}