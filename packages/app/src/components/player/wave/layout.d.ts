import type { WaveCue } from "./scene.js";

export function shapeLyricText(text: string): string;
export function timedLyricRows(cue: WaveCue | undefined, available: number): string[][] | undefined;
