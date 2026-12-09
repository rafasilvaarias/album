<!-- src/routes/+page.svelte -->
<script lang="ts">
  import { goto } from "$app/navigation";
  import { playlist } from "$lib/engine/playlist.svelte";

  // order here = playlist order
  const PIECES = [
    "/something-to-say",
    "/limbs",
    "/mekano-faktura",
    "/persons",
  ];

  const PIECES_NAME = [
    "Something to Say",
    "7 Limbs Stitched",
    "Mekano-Faktura",
    "Persons",
  ]

  function startPlaylist(tracks: string[]) {
    // new random seed each time; start() returns the first piece's path
    goto(playlist.start(tracks));
  }
</script>

<p>
  {#each PIECES as path, i}
    <a
      href={path}
      onclick={(e) => {
        e.preventDefault();
        startPlaylist([path]); // one-song playlist
      }}>{PIECES_NAME[i]}</a
    >
    <br>
  {/each}
</p>
<br>
<p>
  <a
    href={PIECES[0]}
    onclick={(e) => {
      e.preventDefault();
      startPlaylist(PIECES);
    }}>Full Playlist</a
  >
</p>