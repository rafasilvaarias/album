import { json, error } from "@sveltejs/kit";
import { insertVersion, MAX_SEED } from "$lib/server/db";

export const POST = async ({ request }) => {
  const body = await request.json().catch(() => null);
  const seed = Number(body?.seed);
  const name = String(body?.name ?? "").toUpperCase();

  if (
    !Number.isInteger(seed) ||
    seed < 1 ||
    seed > MAX_SEED ||
    !/^[A-Z]{5}$/.test(name)
  ) {
    error(400, "invalid version");
  }

  const date = new Date().toISOString().slice(0, 10);
  const result = insertVersion(seed, name, date);

  if (result !== "ok") return json({ error: result }, { status: 409 });
  return json({ ok: true }, { status: 201 });
};