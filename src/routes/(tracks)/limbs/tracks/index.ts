import { ks } from "./ks";
import { cct } from "./cct";
import { ts } from "./ts";
import { rc } from "./rc";
import { hh } from "./hh";
import { gamelan } from "./gamelan";
import { gamelan2 } from "./gamelan2";

export const tracks = { ks, cct, ts, rc, hh, gamelan, gamelan2 };
export type Tracks = typeof tracks;
