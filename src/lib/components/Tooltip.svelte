
<script lang="ts">
    let {
        text = "",
        html = "",
        offset = 0,
        children
    }: {
        text: string;
        html?: string;
        offset?: number,
        children?: import('svelte').Snippet;
    } = $props();
</script>

<div class="tooltip-wrapper">
    {@render children?.()}

    <div class="tooltip shadow" style="--offset: {offset}rem">
        {#if html}
            {@html html}
        {:else}
            {text}
        {/if}
    </div>
</div>

<style>
    .tooltip-wrapper {
        position: relative;
        display: inline-block;
    }

    .tooltip {
        position: absolute;
        bottom: calc(100% + 0.5rem + var(--offset, 0rem));
        left: 50%;
        transform: translateX(-50%);

        padding: 0.35rem 0.45rem;
        border-radius: 0.3rem;
        background: var(--black);
        text-align: center;
        white-space: nowrap;

        opacity: 0;
        visibility: hidden;
        pointer-events: none;
        z-index: 312790390219309891879304351627890;

        font-size: var(--tSize05);
        border: 1px var(--offBlack) solid;
    }

    .tooltip::before,
    .tooltip::after {
        content: "";
        position: absolute;
        top: 100%;
        left: 50%;
        transform: translateX(-50%);
        border-left: 8px solid transparent;
        border-right: 8px solid transparent;
    }

    /* Border */
    .tooltip::before {
        border-top: 8px solid var(--offBlack);
    }

    /* Inner fill */
    .tooltip::after {
        margin-top: -1px;
        border-left-width: 7px;
        border-right-width: 7px;
        border-top: 7px solid var(--black);
    }

    .tooltip-wrapper:hover .tooltip {
        opacity: 1;
        visibility: visible;
    }
</style>
