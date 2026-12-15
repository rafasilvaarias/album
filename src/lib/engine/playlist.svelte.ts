// src/lib/engine/playlist.svelte.ts
import { browser } from "$app/environment";
import { getPieceName } from "./pieces";

const KEY = "playlist";

export const PIECES = [
  "/something-to-say",
  "/limbs",
  "/mekano-faktura",
  "/persons",
];

const PERMUTATIONS = [
  [0, 1, 2],
  [0, 2, 1],
  [1, 0, 2],
  [2, 0, 1],
  [1, 2, 0],
  [2, 1, 0],
];

/** Small, fast, deterministic PRNG: same seed -> same sequence. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The EP order for a seed, as route paths. Deterministic: the same seed
 * always returns the same order.
 */
export function getTrackOrder(
  seed: number,
  pieces: string[] = PIECES
): string[] {
  const first = pieces[0];
  const rest = pieces.slice(1);

  const permutation = PERMUTATIONS[
    ((seed % 6) + 6) % 6
  ];

  return [
    first,
    ...permutation.map((i) => rest[i]),
  ];
}

export type Progress = {
  /** index into `tracks` */
  piece: number;
  /** beat of the last stop point at or before the current beat */
  stopPoint: number;
};

export type StartOptions = {
  seed?: number;
  /** version name, shown at the top once discovered */
  name?: string;
  discovered?: boolean;
  /** where the "back" link in a piece goes */
  backLink?: string;
  /** where the playlist goes after its last piece */
  endLink?: string;
};

type Saved = {
  tracks: string[];
  seed: number;
  name: string;
  backLink: string;
  endLink: string;
  playing: boolean;
  progress: Progress;
  reached: Progress;
  discovered: boolean;
};

const randomSeed = () => 1 + Math.floor(Math.random() * 100000);
const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

export class Playlist {
  /** route paths in play order, e.g. ["/something-to-say", "/limbs"] */
  tracks = $state<string[]>([]);
  /** one seed shared by every piece in the playlist */
  seed = $state(0);
  name = $state("");
  backLink = $state("/");
  endLink = $state("/");
  playing = $state(false);
  progress = $state<Progress>({ piece: 0, stopPoint: 0 });
  /** furthest point ever reached; only matters while undiscovered */
  reached = $state<Progress>({ piece: 0, stopPoint: 0 });
  discovered = $state(false);

  constructor() {
    if (browser) this.load();
  }

  get exists() { return this.tracks.length > 0; }
  get index() { return this.progress.piece; }
  get hasPrev() { return this.progress.piece > 0; }
  get isLast() { return this.progress.piece === this.tracks.length - 1; }

  /** Title shown at the top of a piece. */
  get displayName() {
    return this.discovered && this.name ? this.name : "?????";
  }

  /** Can the user press "next"? (Natural end-of-piece advance ignores this.) */
  get canNext() {
    return this.discovered || this.progress.piece < this.reached.piece;
  }

  /** Undiscovered playlists only allow stops behind the furthest progress. */
  canMoveTo(piece: number, beat: number) {
    if (this.discovered) return true;
    if (piece < this.reached.piece) return true;
    return piece === this.reached.piece && beat <= this.reached.stopPoint;
  }

  /** Create a fresh playlist. Returns the path of its first piece. */
  start(tracks: string[], opts: StartOptions = {}) {
    this.tracks = [...tracks];
    this.seed = opts.seed ?? randomSeed();
    this.name = opts.name ?? "";
    this.discovered = opts.discovered ?? false;
    this.backLink = opts.backLink ?? "/";
    this.endLink = opts.endLink ?? "/";
    this.playing = true; // first piece autoplays
    this.progress = { piece: 0, stopPoint: 0 };
    this.reached = { piece: 0, stopPoint: 0 };
    this.save();
    return this.tracks[0];
  }

  /** Start the full EP for a seed (order comes from getTrackOrder). */
  startSeed(seed: number, opts: Omit<StartOptions, "seed"> = {}) {
    return this.start(getTrackOrder(seed), { ...opts, seed });
  }

  /**
   * Called by a piece page on arrival. Returns false if there is no playlist,
   * this route isn't in it, or it's further than an undiscovered playlist allows.
   */
  syncToPath(path: string) {
    const i = this.tracks.indexOf(norm(path));
    if (i === -1) return false;
    if (!this.discovered && i > this.reached.piece) return false;
    if (i !== this.progress.piece) {
      this.progress = { piece: i, stopPoint: 0 };
      this.save();
    }
    return true;
  }

  /** Advance. Returns the path to navigate to; the endLink after the last piece. */
  next() {
    if (this.progress.piece < this.tracks.length - 1) {
      this.progress = { piece: this.progress.piece + 1, stopPoint: 0 };
      if (this.progress.piece > this.reached.piece) {
        this.reached = { piece: this.progress.piece, stopPoint: 0 };
      }
      this.save();
      return this.tracks[this.progress.piece];
    }
    this.playing = false;
    this.save();
    return this.endLink;
  }

  /** Go back one piece (no-op if already first). Returns the path to navigate to. */
  prev() {
    if (this.hasPrev) {
      this.progress = { piece: this.progress.piece - 1, stopPoint: 0 };
      this.save();
    }
    return this.tracks[this.progress.piece];
  }

  /** Wipe the playlist and its saved progress. */
  clear() {
    this.tracks = [];
    this.seed = 0;
    this.name = "";
    this.backLink = "/";
    this.endLink = "/";
    this.playing = false;
    this.progress = { piece: 0, stopPoint: 0 };
    this.reached = { piece: 0, stopPoint: 0 };
    this.discovered = false;
    if (browser) {
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        /* ignore */
      }
    }
  }

  setPlaying(v: boolean) {
    if (!this.exists || this.playing === v) return;
    this.playing = v;
    this.save();
  }

  /** `piece` guards against a piece that is already leaving overwriting the new one's progress */
  setStopPoint(piece: number, beat: number) {
    if (!this.exists || piece !== this.progress.piece) return;
    let changed = false;
    if (this.progress.stopPoint !== beat) {
      this.progress.stopPoint = beat;
      changed = true;
    }
    if (piece === this.reached.piece && beat > this.reached.stopPoint) {
      this.reached.stopPoint = beat;
      changed = true;
    }
    if (changed) this.save();
  }

  private save() {
    if (!browser) return;
    const data: Saved = {
      tracks: [...this.tracks],
      seed: this.seed,
      name: this.name,
      backLink: this.backLink,
      endLink: this.endLink,
      playing: this.playing,
      progress: { ...this.progress },
      reached: { ...this.reached },
      discovered: this.discovered,
    };
    try {
      sessionStorage.setItem(KEY, JSON.stringify(data));
    } catch {
      /* storage blocked/full: playlist just lives in memory */
    }
  }

  private load() {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Saved;
      const ok =
        Array.isArray(d.tracks) &&
        d.tracks.length > 0 &&
        typeof d.seed === "number" &&
        d.progress &&
        d.progress.piece >= 0 &&
        d.progress.piece < d.tracks.length;
      if (!ok) return;
      this.tracks = d.tracks;
      this.seed = d.seed;
      this.name = d.name ?? "";
      this.backLink = d.backLink ?? "/";
      this.endLink = d.endLink ?? "/";
      this.progress = d.progress;
      this.reached = d.reached ?? d.progress;
      this.discovered = !!d.discovered;
      this.playing = false; // browsers won't autostart audio after a reload
    } catch {
      /* corrupt data: start empty */
    }
  }

  get currentName() {
    return getPieceName(this.tracks[this.progress.piece] ?? "");
  }

  get prevName() {
    return this.hasPrev
      ? getPieceName(this.tracks[this.progress.piece - 1])
      : null;
  }

  get nextName() {
    return this.progress.piece < this.tracks.length - 1
      ? getPieceName(this.tracks[this.progress.piece + 1])
      : null;
  }
}

export const playlist = new Playlist();