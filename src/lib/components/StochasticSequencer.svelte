<script lang="ts">
  import { onMount, untrack } from "svelte";
  import * as Tone from "tone";
  import { Draw } from "tone";
  import type { Rng } from "$lib/engine/rng";
  import type { TrackMessage } from "$lib/engine/types";
  import type { VisualMessage } from "$lib/engine/visualizer";

  type Sample = {
    name: string;
    sample: number;
    /** optional: sent to the visualizer when this sample plays */
    message?: string;
    probability?: number; probabilityMin?: number; probabilityMax?: number;
    gain?: number;        gainMin?: number;        gainMax?: number;
    delay?: number;       delayMin?: number;       delayMax?: number;
    offset?: number;      offsetMin?: number;      offsetMax?: number;
    duration?: number;    durationMin?: number;    durationMax?: number;
    attack?: number;      attackMin?: number;      attackMax?: number;
    decay?: number;       decayMin?: number;       decayMax?: number;
  };

  type Sequence = (Sample | null | Sequence)[];
  type QueueItem = { sample: Sample; time: number; duration: number };

  type VisualWindow = {
    end: number;
  };

  let visualWindow: VisualWindow | undefined;

  const FIELDS = [
    "probability", "gain", "delay", "offset",
    "duration", "attack", "decay"
  ] as const;

  let {
    sampleSchema,
    beatDuration,
    metaSequenceIndex,
    channel,
    time,
    rng,
    monitor = false,
    onMessage,
    message = $bindable<TrackMessage>([[], 1000, [], 1000]),
    reset = $bindable(0),
    halt = $bindable(0),
    loaded = $bindable(false),
  }: {
    sampleSchema: any;
    beatDuration: number;
    metaSequenceIndex: number;
    channel: Tone.ToneAudioNode;
    time: number;
    rng: Rng;
    monitor?: boolean;
    onMessage?: (m: VisualMessage) => void;
    message: TrackMessage;
    reset: number;
    halt: number;
    loaded: boolean;
  } = $props();

  let samples: Tone.Player[] = [];
  let gainNode: Tone.Gain | undefined;

  let sequenceIndex = 0;
  let beatIndex = -1;
  let beatOfQueue = 0;

  let ready = false;
  let disposed = false;
  let sequences: any;
  let interjections: any;
  let queue: QueueItem[] = [];

  function resolveRange(param?: number, min?: number, max?: number): number | undefined {
    if (param !== undefined) return param;
    if (min !== undefined && max !== undefined) return rng.range(min, max);
    return undefined;
  }

  function pickOption(options: number[] | number | undefined): number | undefined {
    if (Array.isArray(options)) return options.length === 0 ? undefined : rng.pick(options);
    return options;
  }

  function setSequence(sequence: any[]): Sequence {
    return sequence.map((step: any) => {
      if (step === null) return null;
      if (Array.isArray(step)) return setSequence(step);

      const src = typeof step === "number" ? sampleSchema.types[step] : step;
      if (!src) return null;

      // message is a plain string: copied as-is, not drawn from the rng
      const out: any = { name: src.name, sample: src.sample, message: src.message };

      for (const f of FIELDS) {
        out[f] = pickOption(src[f]);
        out[`${f}Min`] = src[`${f}Min`];
        out[`${f}Max`] = src[`${f}Max`];
      }

      return out as Sample;
    });
  }

  function currentSequence(): any[] {
    const metaSeq = sampleSchema.metaSequences[metaSequenceIndex];
    const metaSequence = metaSeq?.sequence ?? [0];
    return sequences[metaSequence[sequenceIndex]];
  }

  function addSequenceToQueue(
    sequence: Sequence,
    at: number,
    duration: number,
    seqRef?: number,
    beatIdx?: number,
    isInterjection = false
  ): void {
    const stepDuration = duration / sequence.length;
    let i = 0;

    while (i < sequence.length) {
      const cell = sequence[i];
      const cellTime = at + i * stepDuration;
      let interjected = false;

      if (!isInterjection && interjections && seqRef !== undefined && beatIdx !== undefined) {
        for (const interjection of interjections) {
          const { when } = interjection;

          if (
            when.sequences.includes(seqRef) &&
            when.beats.includes(beatIdx + i) &&
            interjection.sequence &&
            rng() < interjection.probability
          ) {
            addSequenceToQueue(
              interjection.sequence,
              cellTime,
              stepDuration * interjection.sequence.length,
              seqRef,
              beatIdx + i,
              true
            );

            i += interjection.sequence.length;
            interjected = true;
            break;
          }
        }
      }

      if (interjected) continue;
      if (cell === null || cell === undefined) {
        i++;
        continue;
      }

      if (Array.isArray(cell)) {
        addSequenceToQueue(cell, cellTime, stepDuration, undefined, undefined, isInterjection);
      } else {
        const p = resolveRange(cell.probability, cell.probabilityMin, cell.probabilityMax);

        if (p === undefined || rng() <= p) {
          const { probability, probabilityMin, probabilityMax, ...playbackSample } = cell;
          queue.push({ sample: playbackSample, time: cellTime, duration: stepDuration });
        }
      }

      i++;
    }
  }

  function delayOf(s: Sample) {
    return (resolveRange(s.delay, s.delayMin, s.delayMax) ?? 0) * beatDuration;
  }

  function scheduleQueue(q: QueueItem[], at: number, sequenceEnd: number) {
    //console.log("queue", q.length, (at - Tone.now()).toFixed(3), q[0]?.time - at);

    if (visualWindow) {
      visualWindow.end = Math.min(visualWindow.end, at);
    }

    const thisVisualWindow: VisualWindow = {
      end: sequenceEnd,
    };

    visualWindow = thisVisualWindow;

    samples.forEach((p) => p.stop(at));

    for (let i = 0; i < q.length; i++) {
      const { sample, time: t, duration } = q[i];
      const player = samples[sample.sample];

      if (!player || !player.loaded) continue;

      const delay = delayOf(sample);
      const startTime = t + delay;
      const nextDelay = i + 1 < q.length ? delayOf(q[i + 1].sample) : 0;
      const timeToNext = i + 1 < q.length
        ? q[i + 1].time + nextDelay - t - delay
        : Infinity;
      const timeToEnd = sequenceEnd - t;

      const explicit = resolveRange(sample.duration, sample.durationMin, sample.durationMax);
      const wanted = explicit !== undefined ? explicit * beatDuration : duration;
      const dur = Math.min(wanted, timeToNext, timeToEnd);

      const gain = resolveRange(sample.gain, sample.gainMin, sample.gainMax) ?? 1;
      const sampleOffset = (resolveRange(sample.offset, sample.offsetMin, sample.offsetMax) ?? 0) * beatDuration;

      player.start(startTime, sampleOffset, dur);
      if (monitor) Draw.schedule(() => onBeat(), startTime);

      // visualizer message: fires at the frame closest to when the sample is heard
      if (sample.message) {
        const info = sample.message;

        Draw.schedule(() => {
          // Only emit if this event is still inside its audio playback window.
          if (startTime < thisVisualWindow.end) {
            onMessage?.({ info, time: startTime });
          }
        }, startTime);
      }

      let attack = resolveRange(sample.attack, sample.attackMin, sample.attackMax) ?? 0.001;
      attack = Math.min(attack, dur - 0.005);

      let decay = resolveRange(sample.decay, sample.decayMin, sample.decayMax) ?? 0.001;
      decay = Math.min(decay, dur - attack - 0.005);

      const g = gainNode!.gain;
      g.cancelScheduledValues(startTime);

      if (attack === 0) {
        g.setValueAtTime(gain, startTime);
      } else {
        g.setValueAtTime(0, startTime);
        g.linearRampToValueAtTime(gain, startTime + attack);
      }

      g.setValueAtTime(gain, startTime + dur - decay - 0.005);
      g.linearRampToValueAtTime(0, startTime + dur - 0.005);
    }
  }

  function updateBeat(now: number) {
    if (!ready) return;

    beatIndex++;

    const metaSeq = sampleSchema.metaSequences[metaSequenceIndex];
    const metaSequence = metaSeq?.sequence ?? [0];
    const metaSequenceType = metaSeq?.type ?? "sequential";
    const seq = currentSequence();

    if (beatIndex === seq.length) {
      beatIndex = 0;
      beatOfQueue = 0;

      if (metaSequenceType === "random") {
        sequenceIndex = Math.floor(rng() * metaSequence.length);
      } else if (metaSequenceType === "markovian" && metaSeq.markovMatrix) {
        const probabilities = metaSeq.markovMatrix[sequenceIndex % metaSeq.markovMatrix.length];
        const total = probabilities.reduce((sum: number, p: number) => sum + p, 0);
        let r = rng() * total;

        for (let i = 0; i < probabilities.length; i++) {
          r -= probabilities[i];
          if (r <= 0) {
            sequenceIndex = i;
            break;
          }
        }
      } else if (metaSequenceType === "sequential") {
        sequenceIndex = (sequenceIndex + 1) % metaSequence.length;
      } else {
        console.warn("unknown metaSequenceType:", metaSequenceType);
      }
    }

    if (beatIndex === 0) {
      const nextSeq = currentSequence();
      const seqDuration = beatDuration * nextSeq.length;

      addSequenceToQueue(nextSeq, now, seqDuration, metaSequence[sequenceIndex], 0, false);
      updateMessage({ metaSequenceIndex, sequenceIndex, queue, beatOfQueue });
      scheduleQueue(queue, now, now + seqDuration);
      queue = [];
    }
  }

  function onBeat() {
    beatOfQueue++;
    updateMessage({ beatOfQueue });
  }

  function updateMessage(p: {
    metaSequenceIndex?: number;
    sequenceIndex?: number;
    queue?: QueueItem[];
    beatOfQueue?: number;
  }) {
    if (!monitor) return;
    if (p.metaSequenceIndex !== undefined) {
      message[0] = sampleSchema.metaSequences[p.metaSequenceIndex]?.sequence ?? [0];
    }

    if (p.sequenceIndex !== undefined) message[1] = p.sequenceIndex;
    if (p.queue !== undefined) message[2] = p.queue.map((q) => q.sample.name);
    if (p.beatOfQueue !== undefined) message[3] = p.beatOfQueue;
  }

  function hardStop() {
    if (visualWindow) {
      visualWindow.end = Math.min(visualWindow.end, Tone.now());
    }

    samples.forEach((p) => p.stop());
    Draw.cancel();
    queue = [];

    if (gainNode) {
      gainNode.gain.cancelScheduledValues(0);
      gainNode.gain.value = 0;
    }
  }

  onMount(() => {
    loaded = false;

    sequences = Array.isArray(sampleSchema.sequences)
      ? sampleSchema.sequences.map((seq: any) => setSequence(seq))
      : [];

    interjections = Array.isArray(sampleSchema.interjections)
      ? sampleSchema.interjections.map((interjection: any) => ({
          ...interjection,
          sequence: interjection.sequence ? setSequence(interjection.sequence) : undefined,
        }))
      : undefined;

    sequenceIndex = 0;

    (async () => {
      try {
        await Tone.loaded();
        if (disposed) return;

        gainNode = new Tone.Gain(1).connect(channel);

        samples = await Promise.all(
          sampleSchema.samples.map(
            (url: string) =>
              new Promise<Tone.Player>((resolve, reject) => {
                const player = new Tone.Player({
                  url: sampleSchema.samplesFolder + url,
                  onload: () => resolve(player),
                  onerror: (error: Error) => reject(error),
                }).connect(gainNode!);
              })
          )
        );

        if (disposed) {
          samples.forEach((p) => p.dispose());
          return;
        }

        ready = true;
        loaded = true;
      } catch (error) {
        console.error("Failed to load sequencer samples:", error);
        loaded = false;
      }
    })();

    return () => {
      disposed = true;
      ready = false;
      loaded = false;
      samples.forEach((p) => p.dispose());
      gainNode?.dispose();
    };
  });

  $effect(() => {
    if (reset === 0) return;

    untrack(() => {
      beatIndex = -1;
      sequenceIndex = 0;
      queue = [];
    });
  });

  $effect(() => {
    if (halt === 0) return;
    untrack(hardStop);
  });

  $effect(() => {
    const t = time;
    if (!ready) return;
    untrack(() => updateBeat(t));
  });
</script>