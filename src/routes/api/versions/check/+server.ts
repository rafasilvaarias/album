import { json, error } from "@sveltejs/kit";
import { isNameTaken } from "$lib/server/db";

export const GET = ({ url }) => {
  const name = (url.searchParams.get("name") ?? "").toUpperCase();
  if (!/^[A-Z]{5}$/.test(name)) error(400, "invalid name");
  return json({ available: !isNameTaken(name) });
};