// src/lib/engine/playlist.svelte.ts
import { browser } from "$app/environment";

const KEY = "playlist";

export type Progress = {
  /** index into `tracks` */
  piece: number;
  /** beat of the last stop point at or before the current beat */
  stopPoint: number;
};

type Saved = {
  tracks: string[];
  seed: number;
  playing: boolean;
  progress: Progress;
  discovered: boolean;
};

const randomSeed = () => 1 + Math.floor(Math.random() * 100000);
const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

export class Playlist {
  /** route paths in play order, e.g. ["/something-to-say", "/limbs"] */
  tracks = $state<string[]>([]);
  /** one seed shared by every piece in the playlist */
  seed = $state(0);
  playing = $state(false);
  progress = $state<Progress>({ piece: 0, stopPoint: 0 });
  discovered = $state(false);

  constructor() {
    if (browser) this.load();
  }

  get exists() { return this.tracks.length > 0; }
  get index() { return this.progress.piece; }
  get hasPrev() { return this.progress.piece > 0; }

  /** Create a fresh playlist. Returns the path of its first piece. */
  start(tracks: string[], seed = randomSeed()) {
    this.tracks = [...tracks];
    this.seed = seed;
    this.playing = true; // first piece autoplays
    this.progress = { piece: 0, stopPoint: 0 };
    this.discovered = false;
    this.save();
    return this.tracks[0];
  }

  /**
   * Called by a piece page on arrival. Returns false if there is no playlist
   * or this route isn't in it (caller should redirect home). Also keeps the
   * playlist position in sync when the user arrives via browser back/forward.
   */
  syncToPath(path: string) {
    const i = this.tracks.indexOf(norm(path));
    if (i === -1) return false;
    if (i !== this.progress.piece) {
      this.progress = { piece: i, stopPoint: 0 };
      this.save();
    }
    return true;
  }

  /** Advance. Returns the path to navigate to; "/" after the last piece. */
  next() {
    if (this.progress.piece < this.tracks.length - 1) {
      this.progress = { piece: this.progress.piece + 1, stopPoint: 0 };
      this.save();
      return this.tracks[this.progress.piece];
    }
    this.playing = false;
    this.save();
    return "/";
  }

  /** Go back one piece (no-op if already first). Returns the path to navigate to. */
  prev() {
    if (this.hasPrev) {
      this.progress = { piece: this.progress.piece - 1, stopPoint: 0 };
      this.save();
    }
    return this.tracks[this.progress.piece];
  }

  setPlaying(v: boolean) {
    if (this.playing === v) return;
    this.playing = v;
    this.save();
  }

  /** `piece` guards against a piece that is already leaving overwriting the new one's progress */
  setStopPoint(piece: number, beat: number) {
    if (piece !== this.progress.piece || this.progress.stopPoint === beat) return;
    this.progress.stopPoint = beat;
    this.save();
  }

  private save() {
    if (!browser) return;
    const data: Saved = {
      tracks: [...this.tracks],
      seed: this.seed,
      playing: this.playing,
      progress: { ...this.progress },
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
      this.progress = d.progress;
      this.discovered = !!d.discovered;
      this.playing = false; // browsers won't autostart audio after a reload
    } catch {
      /* corrupt data: start empty */
    }
  }
}

export const playlist = new Playlist();