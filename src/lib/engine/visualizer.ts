export type VisualMessage = {
  /** what the visualizer should do, e.g. "flash" */
  info: string;
  /** audio-clock time (seconds) the sample sounds at */
  time: number;
};

/** One bus for the whole piece: every message lands here, no per-track routing. */
export class VisualBus {
  #listeners = new Set<(m: VisualMessage) => void>();

  /** arrow property so it can be passed around as a bare callback */
  emit = (m: VisualMessage) => {
    for (const l of this.#listeners) l(m);
  };

  subscribe(fn: (m: VisualMessage) => void) {
    this.#listeners.add(fn);
    return () => {
      this.#listeners.delete(fn);
    };
  }
}