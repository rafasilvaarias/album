<script lang="ts">
  import { goto } from "$app/navigation";
  import { playlist } from "$lib/engine/playlist.svelte";

  let { data } = $props();

  function discover() {
    if (data.nextSeed === null) return;
    goto(
      playlist.startSeed(data.nextSeed, {
        discovered: false,
        backLink: "/",
        endLink: `/archive#${data.nextSeed}`,
      })
    );
  }
</script>

<svelte:head>
	<title>WBMSC</title>
</svelte:head>

<div
  class="bigDiv shadow pointer"
  onclick={discover}
  role="link"
  tabindex="0"
  onkeydown={(e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      discover();
    }
  }}
>
  <div>
    <h1>WBMSC</h1>
    <button class="active">Discover New Version</button>
  </div>

  <a
    href="/archive"
    class="hoverUnderline"
    onclick={(e) => e.stopPropagation()}
  >
    Explore All Versions
  </a>
</div>

<style>
  .bigDiv {
    display: flex;
    padding: var(--tSize2);
    width: 100%;
    height: 100%;
    flex-direction: row;
    justify-content: space-between;
    align-items: end;

    position: relative;
    isolation: isolate;
    overflow: hidden;

    border: 1px solid var(--offBlack);
    border-radius: 0.5rem;

    --bg: var(--black2);
    transition: var(--quickTransition);

    background:
    radial-gradient(rgba(255, 255, 255, 0.1) 0.7px, transparent 0.7px),
      radial-gradient(
        ellipse 130% 105% at 50% 0%,
        rgba(0, 0, 0, 0) 0%,
        rgba(0, 0, 0, 0.2) 100%
      ),
      var(--bg);

    background-size: 20px 20px, auto, auto;

    h1 {
      font-size: var(--tSize2);
    }

    div {
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    button {
      background: var(--black);
      color: var(--white);
      border: 1px solid var(--offBlack);
      border-radius: 0.25rem;
      padding: 0.7rem;
      font-size: var(--tSize1);
      transition: var(--quickTransition);
      cursor: pointer;
    }

    &:hover button,
    &:focus-within button {
      background: var(--black2);
    }

    &:has(a:hover) button {
      background: var(--black);
    }

    a{
      font-size: var(--tSize05);
    }
  }

  .bigDiv > div,
  .bigDiv > a {
    transition: var(--quickTransition);
  }

  .bigDiv:hover:not(:has(a:hover)),
  .bigDiv:focus-within:not(:has(a:hover)) {
    --bg: var(--black3);
  }

  @media (max-width: 54rem) {
    .bigDiv{
      height: calc(100svh - ( (3 * var(--bodyPadding)) + 1.375rem ));
    }
    
  }

  @media (max-width: 36rem) {
    a{display: none;}
  }
</style>