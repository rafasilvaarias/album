// src/routes/(site)/+layout.server.ts
import { pickUndiscoveredSeed } from "$lib/server/db";

/**
 * Runs on every full page load of the homepage or the archive.
 * `nextSeed` is a seed that is not in the database yet; the homepage
 * button starts the EP with it. It stays the same during client-side
 * navigation between the two pages.
 */
export const load = () => ({
  nextSeed: pickUndiscoveredSeed(),
});