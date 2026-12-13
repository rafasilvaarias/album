<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    open = $bindable(false),
    title,
    dismissible = true,
    onclose,
    children,
    actions,
  }: {
    open?: boolean;
    title?: string;
    /** false = no Escape / backdrop-click close (e.g. the naming popup) */
    dismissible?: boolean;
    onclose?: () => void;
    children?: Snippet;
    actions?: Snippet;
  } = $props();

  let dialog = $state<HTMLDialogElement>();

  $effect(() => {
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  });

  function onBackdrop(e: MouseEvent) {
    // only the dialog element itself is the backdrop; the padding lives on .inner
    if (dismissible && e.target === dialog) open = false;
  }
</script>

<dialog
  bind:this={dialog}
  onclick={onBackdrop}
  oncancel={(e) => { if (!dismissible) e.preventDefault(); }}
  onclose={() => { open = false; onclose?.(); }}
  class="shadow"
>
  <div class="inner">
    {#if title}<h2>{title}</h2>{/if}
    <div class="body">{@render children?.()}</div>
    {#if actions}<div class="actions">{@render actions()}</div>{/if}
  </div>
</dialog>

<style>
  dialog {
    padding: 0;
    margin: auto;
    width: min(calc(100% - (2 * var(--bodyPadding))), 24rem);
    background: var(--black);
    color: var(--white);
    border: 1px solid var(--offBlack);
    border-radius: 0.5rem;

    /* closed state (also the exit target) */
    opacity: 0;
    transform: scale(0.97);
    transition:
        opacity 0.2s ease,
        transform 0.2s ease,
        overlay 0.2s allow-discrete,
        display 0.2s allow-discrete;
    }
    dialog[open] {
    opacity: 1;
    transform: scale(1);
    }

    dialog::backdrop {
    background: rgba(0, 0, 0, 0);
    backdrop-filter: blur(0px);
    transition:
        background 0.2s ease,
        backdrop-filter 0.2s ease,
        overlay 0.2s allow-discrete,
        display 0.2s allow-discrete;
    }
    dialog[open]::backdrop {
    background: rgba(0, 0, 0, 0.2);
    backdrop-filter: blur(2px);
    }

    /* enter animation: where it starts from when opened */
    @starting-style {
    dialog[open] {
        opacity: 0;
        transform: scale(0.97);
    }
    dialog[open]::backdrop {
        background: rgba(0, 0, 0, 0);
        backdrop-filter: blur(0px);
    }
    }
  .inner {
    display: flex;
    flex-direction: column;
    gap: 1rem;
    padding: var(--tSize15);
  }
  h2 { margin: 0; font-size: var(--tSize15); }
  .body { color: var(--offWhite); }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--tSize05);
    margin-top:var(--bodyPadding);
    align-items: baseline;
  }
  .actions :global(button) {
    background: var(--black);
    color: var(--white);
    border: 1px solid var(--offBlack);
    border-radius: 0.25rem;
    padding: 0.6rem 0.7rem;
    cursor: pointer;
    transition: var(--quickTransition);
  }
  .actions :global(button:hover) {
    background: var(--black3);
  }
  .actions :global(button.danger) {
    
    border-color: rgba(229, 115, 109, 0.35);
    }
    .actions :global(button.danger:hover) {
    background: rgba(229, 115, 109, 0.05);
    border-color: rgba(229, 115, 109, 0.6);
    }

    .actions :global(button.secondary){
        color: var(--offWhite);
        border: none !important;
        background: none !important;
    }
</style>