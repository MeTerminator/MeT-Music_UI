import { afterEach, expect, it, vi } from "vitest";
import { AudioMotion } from "../src/components/player/wave/audio-motion";

const playback = vi.hoisted(() => ({ output: null as object | null }));
vi.mock("@met/core", () => ({
  getPlaybackAnalysisSource: () => playback.output,
  getPlayerInstance: () => playback.output,
}));

afterEach(() => vi.unstubAllGlobals());

it("opens a ring within one native frame of the 100 ms lookahead boundary", () => {
  vi.stubGlobal("HTMLMediaElement", class {});
  const rate = 12000;
  const pcm = new Float32Array(rate * 3);
  for (let i = rate; i < rate * 1.2; i++) {
    pcm[i] = .8 * Math.sin(2 * Math.PI * 90 * i / rate);
  }
  playback.output = {
    bufferSource: { buffer: { sampleRate: rate, numberOfChannels: 1, getChannelData: () => pcm } },
    context: { createAnalyser: () => ({ disconnect() {} }) }, connect() {}, disconnect() {},
  };
  const motion = new AudioMotion();
  for (let frame = 0; frame <= 45; frame++) motion.update(frame / 30, 0, true);
  expect(motion.rings).toHaveLength(1);
  const [pulse] = motion.rings;
  expect(pulse.frame).toBeGreaterThanOrEqual(27);
  expect(pulse.frame).toBeLessThanOrEqual(28);
  expect(pulse.strength).toBeGreaterThan(.9);
  expect(pulse.speed).toBeLessThan(pulse.strength);
  motion.update(0, 1, false);
  expect(motion.rings).toHaveLength(0);
  motion.dispose();
});

it("prefers TMH, restores the five active rings on seeks and clears them when switching back to audio", () => {
  playback.output = null;
  const score = Array.from({ length: 7 }, (_, i) => ({ frame: i + 1, speed: .6, strength: .85 }));
  const motion = new AudioMotion();
  motion.update(.033, 0, true, score);
  expect(motion.rings.map(ring => ring.frame)).toEqual([1]);
  motion.update(1, 1, false, score);
  expect(motion.rings.map(ring => ring.frame)).toEqual([3, 4, 5, 6, 7]);
  motion.update(0, 2, false, score);
  expect(motion.rings).toEqual([]);
  motion.update(1, 3, true, score);
  motion.update(1.1, 3, true);
  expect(motion.rings).toEqual([]);
});
