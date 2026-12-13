import type { PieceDef } from "./types";

const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p);

// Parentheses are glob syntax, so they must be escaped to match the literal "(tracks)" folder
const modules = import.meta.glob<{ piece: PieceDef<any> }>(
  "../../routes/\\(tracks\\)/**/piece.ts",
  { eager: true }
);

const pieces = new Map<string, PieceDef<any>>();

for (const [file, module] of Object.entries(modules)) {
  const path = file
    .replace("../../routes/(tracks)", "")
    .replace("/piece.ts", "");
  pieces.set(norm(path), module.piece);
}

export function getPiece(path: string) {
  return pieces.get(norm(path));
}

export function getPieceName(path: string) {
  const piece = getPiece(path);
  if (!piece) {
    console.warn("Unknown piece:", JSON.stringify(path), "known:", [...pieces.keys()]);
    return "Unknown piece";
  }
  return piece.name;
}