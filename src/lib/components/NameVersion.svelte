<script lang="ts">
  import Modal from "./Modal.svelte";

  let {
    open = $bindable(false),
    seed,
    onsaved,
  }: { open?: boolean; seed: number; onsaved: () => void } = $props();

  type Status = "idle" | "checking" | "taken" | "free" | "error";

  let letters = $state(["", "", "", "", ""]);
  let inputs = $state<HTMLInputElement[]>([]);
  let status = $state<Status>("idle");
  let saving = $state(false);
  let submitError = $state("");

  const name = $derived(letters.join(""));

  // look the name up once all five letters are in (debounced, cancels stale requests)
  $effect(() => {
    const n = name;
    if (n.length !== 5) {
      status = "idle";
      return;
    }
    status = "checking";
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/versions/check?name=${n}`, {
          signal: ctrl.signal,
        });
        if (!res.ok) throw new Error();
        const { available } = await res.json();
        status = available ? "free" : "taken";
      } catch (e) {
        if ((e as Error).name !== "AbortError") status = "error";
      }
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  });

  const clean = (s: string) => s.toUpperCase().replace(/[^A-Z]/g, "");

  function fill(start: number, chars: string) {
    let k = start;
    for (const c of chars) {
      if (k > 4) break;
      letters[k++] = c;
    }
    inputs[Math.min(k, 4)]?.focus();
  }

  function onInput(i: number, e: Event) {
    const el = e.currentTarget as HTMLInputElement;
    const chars = clean(el.value);
    el.value = letters[i]; // reject anything that isn't a letter
    if (!chars) {
      letters[i] = "";
      el.value = "";
      return;
    }
    fill(i, chars);
  }

  function onPaste(i: number, e: ClipboardEvent) {
    e.preventDefault();
    fill(i, clean(e.clipboardData?.getData("text") ?? ""));
  }

  function onKeydown(i: number, e: KeyboardEvent) {
    if (e.key === "Backspace" && !letters[i] && i > 0) {
      e.preventDefault();
      letters[i - 1] = "";
      inputs[i - 1]?.focus();
    } else if (e.key === "ArrowLeft" && i > 0) {
      e.preventDefault();
      inputs[i - 1]?.focus();
    } else if (e.key === "ArrowRight" && i < 4) {
      e.preventDefault();
      inputs[i + 1]?.focus();
    } else if (e.key === "Enter") {
      e.preventDefault();
      submit();
    }
  }

  async function submit() {
    if (status !== "free" || saving) return;
    saving = true;
    submitError = "";
    try {
      const res = await fetch("/api/versions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seed, name }),
      });
      if (res.ok) return onsaved();
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && body.error === "name") status = "taken";
      else if (res.status === 409)
        submitError = "This version has already been named by someone else.";
      else submitError = "Something went wrong. Try again.";
    } catch {
      submitError = "Something went wrong. Try again.";
    } finally {
      saving = false;
    }
  }
</script>

<Modal bind:open title="Name this version" dismissible={false}>
  Thank you for hearing WBMSC. Please name the unique version you've just heard. Doing so will save it on the archive for others to enjoy.
  <br><br>
  

  <div class="fields" class:taken={status === "taken"}>
    {#each letters as _, i}
      <input
        bind:this={inputs[i]}
        value={letters[i]}
        maxlength="1"
        inputmode="text"
        autocapitalize="characters"
        autocomplete="off"
        spellcheck="false"
        aria-label="letter {i + 1}"
        oninput={(e) => onInput(i, e)}
        onkeydown={(e) => onKeydown(i, e)}
        onpaste={(e) => onPaste(i, e)}
        onfocus={(e) => e.currentTarget.select()}
      />
    {/each}
  </div>

  {#snippet actions()}
    <p
        class="status"
        class:bad={status === "taken" || status === "error" || !!submitError}
        aria-live="polite"
    >
        {#if submitError}{submitError}
        {:else if status === "checking"}Checking…
        {:else if status === "taken"}Name is taken.
        {:else if status === "free"}Name is available.
        {:else if status === "error"}Couldn't check. Try Again.
        {:else}&nbsp;{/if}
    </p>
    <button disabled={status !== "free" || saving} onclick={submit}>
      {saving ? "Saving…" : "Name this Version"}
    </button>
  {/snippet}
</Modal>

<style>
  .fields {
    display: flex;
    justify-content: center;
    gap: var(--tSize05);
    margin-top: 0rem;
    margin-bottom: 2rem;
  }
  input {
    width: 2rem;
    padding: 0.35rem 0;
    text-align: center;
    text-transform: uppercase;
    font: inherit;
    font-size: var(--tSize2);
    color: var(--white);
    background: none;
    border: 0;
    border-bottom: 1px solid var(--offBlack);
    border-radius: 0;
    outline: none;
    transition: var(--quickTransition);
  }
  input:focus {
    border-bottom-color: var(--white);
  }
  .status {
    margin: 0 auto 0 0;   /* auto on the right pushes the button to the far side */
    min-width: 0;
    text-align: left;
    color: var(--offBlack);
    }
    .status.bad {
    color: #e5736d;
    }
  /* the button lives in Modal's slot, so it needs :global */
  :global(.actions button:disabled) {
    color: var(--offBlack);
    cursor: default;
  }
</style>