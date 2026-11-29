export interface WaveCue {
  start: number;
  end: number;
  text: string;
  words: string[];
  times?: [number, number][];
  rowStarts?: number[];
  intro?: boolean;
}
export const defaultColors: string[];
export interface PlaybackFrame { time: number; playing: boolean; revision: number; score?: import("./audio-motion").Pulse[] }
export function colorsFromArtwork(image: HTMLImageElement): string[];
export class WaveScene {
  constructor(canvas: HTMLCanvasElement);
  ready: Promise<boolean>;
  dispose(): void;
  setColors(colors: string[]): void;
  render(time: number, cue: WaveCue | undefined, playback: PlaybackFrame, force?: boolean): void;
}
