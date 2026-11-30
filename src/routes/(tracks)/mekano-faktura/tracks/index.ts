import { breathing } from "./breathing";
import { machine } from "./machine";
import { clicks } from "./clicks";
import { synth } from "./synth";
import { pad } from "./pad";
import { voice } from "./voice";
export const tracks = { breathing, machine, clicks, synth, pad, voice };
export type Tracks = typeof tracks;
