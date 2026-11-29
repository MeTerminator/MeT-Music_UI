import { getPlaybackAnalysisSource, getPlayerInstance } from "@met/core";

type Source = ReturnType<typeof getPlaybackAnalysisSource>;
export interface Pulse { frame: number; strength: number; speed: number; }
const clamp = (n: number) => Math.min(1, Math.max(0, n));

/** Last 30 Hz frame whose integer millisecond timestamp has been reached. */
export function waveFrame(seconds: number) {
  const ms = Math.floor(seconds * 1000 + 1e-8);
  const frame = Math.floor((ms * 30 + 29) / 1000);
  // Match the native seconds-to-ms truncation even at floating-point edges.
  return Math.trunc((frame + 1) / 30 * 1000) <= ms ? frame + 1 : frame;
}

/** Meter the existing output. The tap never feeds the speakers. */
export class AudioMotion {
  private player: ReturnType<typeof getPlayerInstance> = null;
  private source: Source = null;
  private analyser?: AnalyserNode;
  private detach?: () => void;
  private decoded?: AudioBuffer;
  private samples = new Float32Array(2048);
  private frame = -1;
  private bass = 0;
  private treble = 0;
  private lastHit = -Infinity;
  level = 0.3;
  intensity = 0.3;
  sharpness = 0.3;
  rings: Pulse[] = [];

  private attach(output: AudioNode) {
    const analyser = output.context.createAnalyser();
    analyser.fftSize = this.samples.length;
    output.connect(analyser);
    this.analyser = analyser;
    return () => {
      try { output.disconnect(analyser); } catch { /* Engine already unloaded. */ }
      analyser.disconnect();
    };
  }

  private bind(source: Source) {
    this.dispose();
    this.source = source;
    if (!source) return;
    if (!(source instanceof HTMLMediaElement)) {
      this.detach = this.attach(source);
      return;
    }
    const media = source as HTMLMediaElement & { captureStream?: () => MediaStream };
    // captureStream leaves Howler's pooled media element and its native audio
    // route intact, including when the player later reuses it for another URL.
    if (media.captureStream && !media.src.startsWith("blob:")) {
      let stream: MediaStream | undefined;
      let context: AudioContext | undefined;
      try {
        stream = media.captureStream();
        if (stream.getAudioTracks().length) {
          context = new AudioContext();
          const tap = this.attach(context.createMediaStreamSource(stream));
          const owned = context, tracks = stream;
          this.detach = () => {
            tap();
            tracks.getTracks().forEach(track => track.stop());
            void owned.close().catch(() => {});
          };
          void context.resume().catch(() => {});
          return;
        }
      } catch { /* Capture can be unavailable for native or opaque media. */ }
      stream?.getTracks().forEach(track => track.stop());
      void context?.close().catch(() => {});
    }

    // Safari has no media-element capture. Decode a separate, low-rate analysis
    // buffer at the current URL; all time lookups still use the player clock.
    const url = media.currentSrc || media.src;
    if (!url) return;
    const controller = new AbortController();
    this.detach = () => controller.abort();
    void (async () => {
      const res = await fetch(url, { signal: controller.signal });
      if (!res.ok) return;
      const bytes = await res.arrayBuffer();
      controller.signal.throwIfAborted();
      const buffer = await new OfflineAudioContext(1, 1, 12000).decodeAudioData(bytes);
      if (!controller.signal.aborted) this.decoded = buffer;
    })().catch(() => {});
  }

  private reset() {
    this.inAttack = false;
    this.frame = -1;
    this.lastHit = -Infinity;
    this.bass = this.treble = 0;
    this.level = this.intensity = this.sharpness = .3;
    this.rings = [];
  }

  dispose() {
    this.detach?.();
    this.detach = undefined;
    this.decoded = this.analyser = undefined;
    this.source = null;
    this.reset();
  }

  private score?: Pulse[];
  private scoreIndex = -1;

  update(time: number, revision: number, playing: boolean, score?: Pulse[]) {
    const frame = waveFrame(time);
    if (score?.length) {
      if (score !== this.score || revision !== this.revision) {
        this.dispose();
        this.score = score;
        this.scoreIndex = -1;
        this.revision = revision;
      }
      // Absolute lookup also reconstructs the five live rings after a seek.
      let lo = 0, hi = score.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (score[mid].frame <= frame) lo = mid + 1;
        else hi = mid;
      }
      if (lo !== this.scoreIndex) {
        const previous = new Map(this.rings.map(ring => [ring.frame, ring]));
        this.rings = score.slice(Math.max(0, lo - 5), lo).map(pulse =>
          previous.get(pulse.frame) ?? { ...pulse });
        this.scoreIndex = lo;
      }
      this.level = .3;
      const latest = this.rings.at(-1);
      this.intensity = latest?.strength ?? .3;
      this.sharpness = .3 + .7 * (latest?.speed ?? 0);
      return;
    }
    if (this.score) {
      this.score = undefined;
      this.dispose();
    }
    const source = getPlaybackAnalysisSource();
    const player = getPlayerInstance();
    if (this.player !== player || this.source !== source) {
      if (playing && source) this.bind(source);
      else if (this.source) this.dispose();
      this.player = player;
    }
    if (this.revision !== revision || frame < this.frame || frame - this.frame > 12) this.reset();
    this.revision = revision;
    if (!playing || frame === this.frame) return;
    const first = this.frame < 0;
    const dt = first ? 1 / 30 : (frame - this.frame) / 30;
    this.frame = frame;
    // Howler Web Audio keeps the decoded track on its gain node's current
    // buffer source. Read ahead when PCM is available without delaying sound.
    const buffered = this.decoded ?? (source as (AudioNode & {
      bufferSource?: AudioBufferSourceNode;
    }) | null)?.bufferSource?.buffer;
    const readAhead = .1;
    let channels: Float32Array[], rate: number;
    if (buffered) {
      rate = buffered.sampleRate;
      const end = Math.round((Math.trunc(time * 1000) / 1000 + readAhead) * rate);
      const start = Math.max(0, end - Math.round(rate * .04));
      channels = Array.from({ length: buffered.numberOfChannels }, (_, i) =>
        buffered.getChannelData(i).subarray(start, end));
    } else if (this.analyser) {
      this.analyser.getFloatTimeDomainData(this.samples);
      rate = this.analyser.context.sampleRate;
      channels = [this.samples.subarray(Math.max(0, this.samples.length - Math.round(rate * .04)))];
    } else return;
    const count = channels[0].length * channels.length;
    if (!count) return;
    const cut = 1 - Math.exp(-2 * Math.PI * 160 / rate);
    let energy = 0, lowEnergy = 0, highEnergy = 0;
    for (const samples of channels) {
      let low = samples[0], previous = low;
      for (const value of samples) {
        low += cut * (value - low);
        energy += value * value;
        lowEnergy += low * low;
        highEnergy += (value - previous) ** 2;
        previous = value;
      }
    }
    const bass = Math.sqrt(lowEnergy / count);
    const treble = Math.sqrt(highEnergy / count);
    const level = clamp((10 * Math.log10(energy / count + 1e-10) + 30) / 30);
    const bassAttack = clamp((bass - this.bass) / (.023 + this.bass));
    const brightAttack = clamp((treble - this.treble) / (.012 + this.treble));
    const attack = Math.max(bassAttack, brightAttack);
    // MHEnvelope maps intensity through a sigmoid. Sharpness is a separate
    // parameter and controls ring velocity, independent of overall loudness.
    const sigmoid = (n: number) => 1 / (1 + Math.exp(-5 * n)) - .5;
    const intensity = clamp(.1 + sigmoid(attack * level) / sigmoid(1) + attack * level);
    const sharpness = clamp((treble / (.012 + bass) + brightAttack) / 2);
    const ticks = dt * 30;
    this.level += (level - this.level) * (1 - .3 ** ticks);
    const followEvent = 1 - .7 ** ticks;
    this.intensity += (.3 + .7 * intensity - this.intensity) * followEvent;
    this.sharpness += (.3 + .7 * sharpness - this.sharpness) * followEvent;
    if (!first && level > .05 && attack > .48 && frame - this.lastHit >= 4 && !this.inAttack) {
      // Live capture cannot predict the next transient. Start its expansion
      // at the phase it would have reached on the native lookahead clock.
      const onsetFrame = buffered ? frame : frame - Math.round(readAhead * 30);
      this.rings.push({ frame: onsetFrame, strength: .3 + .7 * Math.max(.1, intensity),
        speed: Math.max(.1, sharpness) });
      if (this.rings.length > 5) this.rings.shift();
      this.lastHit = frame;
    }
    this.inAttack = attack > .32;
    const follow = first ? 1 : 1 - Math.exp(-dt / .16);
    this.bass += (bass - this.bass) * follow;
    this.treble += (treble - this.treble) * follow;
  }
  private revision = -1;
  private inAttack = false;
}
