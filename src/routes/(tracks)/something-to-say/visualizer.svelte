
<script lang="ts">
  import { onMount } from "svelte";
  import type { VisualMessage } from "$lib/engine/visualizer";

  type Glow = {
    id: number;
    x: number;
    y: number;
    color: "kick" | "snare";
  };

  let { visuals }: { visuals: { subscribe: (fn: (m: VisualMessage) => void) => () => void } } = $props();

  let glows = $state<Glow[]>([]);
  let nextId = 0;

  function addGlow(message: VisualMessage) {
    if (message.info === "kick" || message.info === "snare") {
      glows.push({
        id: nextId++,
        x: 8 + Math.random() * 84,
        y: 8 + Math.random() * 84,
        color: message.info,
      });
      return;
    }

    letters.push({
      id: nextLetterId++,
      value: message.info,
    });
  }

  function removeGlow(id: number) {
    glows = glows.filter((glow) => glow.id !== id);
  }

  onMount(() => visuals.subscribe(addGlow));

  type LetterFlash = {
    id: number;
    value: string;
  };

  let letters = $state<LetterFlash[]>([]);
  let nextLetterId = 0;

  function removeLetter(id: number) {
    letters = letters.filter((letter) => letter.id !== id);
  }
</script>

<div class="visualizer">
  {#each glows as glow (glow.id)}
    <div
      class="glow"
      class:kick={glow.color === "kick"}
      class:snare={glow.color === "snare"}
      style={`left: ${glow.x}%; top: ${glow.y}%`}
      onanimationend={() => removeGlow(glow.id)}
    ></div>
  {/each}

  {#each letters as letter (letter.id)}
    <div
      class="letter"
      onanimationend={() => removeLetter(letter.id)}
    >
      {letter.value}
    </div>
  {/each}
</div>

<style>
  .visualizer {
    position: fixed;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
    z-index: 10;
  }

  .glow {
    position: absolute;
    width: 22rem;
    height: 22rem;
    border-radius: 50%;
    transform: translate(-50%, -50%);
    opacity: 0;
    animation: fade-out 200ms ease-out forwards;
    pointer-events: none;
  }

  .glow.kick {
    background: radial-gradient(
      circle,
      rgba(190, 255, 190, 0.2) 0%,
      rgba(205, 255, 205, 0.1) 30%,
      transparent 72%
    );
  }

  .glow.snare {
    background: radial-gradient(
      circle,
      rgba(190, 225, 255, 0.2) 0%,
      rgba(205, 235, 255, 0.1) 30%,
      transparent 72%
    );
  }

  .letter {
    position: absolute;
    left: 50%;
    top: 50%;
    color: white;
    font-size: 20rem;
    font-weight: 600;
    pointer-events: none;
    transform-origin: center;
    animation: fade-out2 200ms ease-out forwards;
  }

  @keyframes fade-out {
    0% {
      opacity: 0.4;
      scale: 1;
    }
    100% {
      opacity: 0;
      scale: 1.2;
    }
  }

  @keyframes fade-out2 {
    0% {
      opacity: 1;
      transform: translate(-50%, -50%) scale(1);
    }
    100% {
      opacity: 0;
      transform: translate(-50%, -50%) scale(0.9);
    }
  }
</style>
