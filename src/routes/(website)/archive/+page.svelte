<script lang="ts">
  import { goto } from "$app/navigation";
  import { MediaQuery } from "svelte/reactivity";
  import { playlist, getTrackOrder } from "$lib/engine/playlist.svelte";
  import { getPieceName } from "$lib/engine/pieces";
  import Tooltip from "$lib/components/Tooltip.svelte";
  import Modal from "$lib/components/Modal.svelte";

  let { data } = $props();

  const narrow = new MediaQuery("max-width: 78rem");

  let modalOpen = $state(false);
  let selected = $state<{ seed: number; name: string; date: string } | null>(null);

  function openRow(seed: number, name: string, date: string) {
    selected = { seed, name, date };
    modalOpen = true;
  }

  function onRowKey(e: KeyboardEvent, seed: number, name: string, date: string) {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openRow(seed, name, date);
    }
  }

  const fmt = (n: number) => n.toLocaleString("de-DE");
  const fmtDate = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });

  const filters = $derived([
    { key: "all", label: "All versions", count: data.counts.all },
    { key: "discovered", label: "Discovered", count: data.counts.discovered },
    { key: "undiscovered", label: "Undiscovered", count: data.counts.undiscovered },
  ] as const);

  const archiveLink = (seed: number) =>
    `/archive${data.filter === "all" ? "" : `?filter=${data.filter}`}#${seed}`;

  /** Full EP with this seed */
  function playVersion(seed: number, name: string | null) {
    goto(
      playlist.startSeed(seed, {
        name: name ?? "",
        discovered: true,
        backLink: archiveLink(seed),
        endLink: archiveLink(seed),
      })
    );
  }

  /** Just one piece, with this seed */
  function playSong(path: string, seed: number, name: string | null) {
    goto(
      playlist.start([path], {
        seed,
        name: name ?? "",
        discovered: true,
        backLink: archiveLink(seed),
        endLink: archiveLink(seed),
      })
    );
  }

  const phone = new MediaQuery("max-width: 39rem");

  const currentFilter = $derived(filters.find((f) => f.key === data.filter) ?? filters[0]);

  function onFilterChange(e: Event) {
    const key = (e.currentTarget as HTMLSelectElement).value;
    goto(key === "all" ? "/archive" : `/archive?filter=${key}`, { noScroll: true });
  }
</script>

<svelte:head>
	<title>WBMSC | Archive</title>
</svelte:head>

<nav class="filters">
  {#if phone.current}
    <label class="filterSelect">
      <span class="filterLabel">{currentFilter.label} ({fmt(currentFilter.count)})<span class="upDownArrow">↕</span></span>
      <select value={data.filter} onchange={onFilterChange} aria-label="Filter versions">
        {#each filters as f}
          <option value={f.key}>{f.label} ({fmt(f.count)})</option>
        {/each}
      </select>
    </label>
  {:else}
    {#each filters as f}
      <a
        href={f.key === "all" ? "/archive" : `/archive?filter=${f.key}`}
        class:active={data.filter === f.key}
        data-sveltekit-noscroll
      >
        {f.label} ({fmt(f.count)})
      </a>
    {/each}
  {/if}
</nav>

<table>
  <thead>
    <tr>
      <th class="seed">seed</th>
      <th class="col-name">name</th>
      <th class="col-extra col-tracklist">tracklist</th>
      <th class="col-extra">date discovered</th>
    </tr>
  </thead>
  <tbody>
    {#each data.rows as row, i (row.kind === "row" ? row.seed : `gap-${i}`)}
      {#if row.kind === "gap"}
        <tr class="gap"><td colspan="4">(...)</td></tr>
      {:else if row.name !== null && row.date !== null}
        {@const name = row.name}
        <tr
          class="discovered"
          class:clickable={narrow.current}
          role={narrow.current ? "button" : undefined}
          tabindex={narrow.current ? 0 : undefined}
          onclick={narrow.current ? () => openRow(row.seed, name, row.date) : undefined}
          onkeydown={narrow.current ? (e) => onRowKey(e, row.seed, name, row.date) : undefined}
        >
          <td class="seed" id={row.seed.toString()}>#{fmt(row.seed)}</td>
          <td class="col-name">
            {#if narrow.current}
              {name}
            {:else}
              <Tooltip text="play full version" offset={0.075}>
                <button class="link hoverUnderline" onclick={() => playVersion(row.seed, name)}>
                  {name}
                </button>
              </Tooltip>
            {/if}
          </td>
          <td class="tracklist col-extra col-tracklist">
            {#each getTrackOrder(row.seed) as path, j}
              {#if j > 0}<span class="arrow"> → </span>{/if}
              <Tooltip text="play song" offset={0.075}>
                <button class="link hoverUnderline" onclick={() => playSong(path, row.seed, name)}>
                  {getPieceName(path)}
                </button>
              </Tooltip>
            {/each}
          </td>
          <td class="date col-extra">{fmtDate(row.date)}</td>
        </tr>
      {:else}
        <tr class="undiscovered">
          <td class="seed" id={row.seed.toString()}>#{fmt(row.seed)}</td>
          <td class="col-name">???</td>
          <td class="col-extra col-tracklist">???</td>
          <td class="col-extra">???</td>
        </tr>
      {/if}
    {/each}
  </tbody>
</table>

<Modal bind:open={modalOpen} title={selected?.name}>
  {#if selected}
    Discovered on {fmtDate(selected.date)}
    <br><br>
    <ul class="modalTracks">
      {#each getTrackOrder(selected.seed) as path}
        <li>
          <span class="trackName">{getPieceName(path)}</span>
          <a
            href="#listen"
            class="hoverUnderline"
            onclick={(e) => {
              e.preventDefault();
              playSong(path, selected!.seed, selected!.name);
            }}
          >
            listen
          </a>
        </li>
      {/each}
    </ul>
  {/if}

  {#snippet actions()}
    <button class="secondary hoverUnderline" onclick={() => (modalOpen = false)}>Close</button>
    <button onclick={() => selected && playVersion(selected.seed, selected.name)}>
      Listen to full version
    </button>
  {/snippet}
</Modal>

<style>
  .filters {
    display: flex;
    gap: 0.5rem;
    margin-bottom: 1rem;
    flex-wrap: wrap;
    position: sticky;
    top: var(--bodyPadding);
    z-index: 1000;
  }

  .filters a {
    padding: 0.5rem 0.8rem;
    border: 1px solid var(--offBlack);
    border-radius: 0.25rem;
    background: var(--black);
    color: var(--white);
    transition: var(--quickTransition);
  }

  .filterSelect {
    position: relative;
    display: inline-block;
  }

  .filterLabel {
    display: block;
    padding: 0.5rem 0.8rem;
    border: 1px solid var(--offBlack);
    border-radius: 0.25rem;
    background: var(--black);
    color: var(--white);
  }

  /* invisible native select stretched over the visible label,
    so the tap opens the OS picker */
  .filterSelect select {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
    font-size: 16px; /* prevents iOS Safari zoom on focus */
  }

  .filters a:hover,
  .filters a.active {
    background: var(--black2);
  }

  .upDownArrow{
    margin-left: 1rem;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-variant-numeric: tabular-nums;
    
  }

  th,
  td {
    text-align: left;
    padding: 0.4rem 1.6rem;
    border-bottom: 1px solid var(--offBlack);
    width: 1%;
    white-space: nowrap;
  }

  th.seed,
  td.seed{
    padding-left: 0px;
  }

  tr.undiscovered {
    color: var(--offBlack);
  }

  tr.gap td {
    width: auto;
    text-align: center;
    color: var(--offBlack);
  }

  .col-tracklist {
    width: 100%;
    white-space: normal;
  }

  .arrow {
    color: var(--offWhite);
    margin: 0 0.35rem;
    white-space: pre;
  }

  button.link {
    all: unset;
    cursor: pointer;
  }

  tr th{
    font-size: var(--tSize05);
    color: var(--offWhite);
    font-weight: 400;
  }

  .discovered .seed{
    color: var(--offWhite);
  }

  .discovered .date{
    color: var(--offWhite);
  }

  button.link:hover {
    text-decoration: underline;
    text-underline-offset: 0.2rem;
  }

  .seed {
    scroll-margin-top: 5rem;
  }

  tr.clickable {
    cursor: pointer;
    transition: var(--quickTransition);
  }

  tr.clickable:hover,
  tr.clickable:focus-visible {
    background: var(--black3);
    outline: none;
  }

  .modalTracks {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
  }

  .modalTracks li {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    border-bottom: 1px var(--offBlack) solid;
    padding: 0.4rem 0;
    
    span{
      color: var(--white) !important;
    }
  }
  .modalTracks > :nth-child(1){
    border-top: 1px var(--offBlack) solid;
  }

  .modalTracks a {
    color: var(--offWhite);
    flex: none;
  }

  .modalTracks .trackName {
    color: var(--offWhite);
  }

  @media (max-width: 78rem) {
  .col-extra {
    display: none;
  }

  /* mobile: name takes the free space */
  .col-name {
    width: 100%;
    white-space: normal;
  }

  @media (max-width: 54rem) {
    .filters{
      top: calc(2*var(--bodyPadding) + 1.375rem);
    }
  }
}

</style>