import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { api, type ParsedLyric } from "@met/core";
import { WaveScene, defaultColors, colorsFromArtwork, type WaveCue, type PlaybackFrame } from "./scene.js";
import { sentenceCues, waveCues, splitForPlayback, activeCue, vocalKineticRows } from "./cues";
import "./wave.css";

interface Props {
  lyrics: ParsedLyric;
  qqKey?: string;
  title: string;
  timeMs: number;
  playback: PlaybackFrame;
  cover?: string;
  duration: number;
}

export default function WaveLyrics({ lyrics, qqKey, title, timeMs, playback, duration, cover }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<WaveScene | null>(null);
  const [ready, setReady] = useState(false);
  const [colors, setColors] = useState(defaultColors);
  const [received, setReceived] = useState<{
    key: string; pulses: PlaybackFrame["score"]; rows: WaveCue[];
  }>();
  useEffect(() => {
    if (!qqKey) return;
    const controller = new AbortController();
    void (async () => {
      const data = await api.apiClient.get("player/qq-wave/" + encodeURIComponent(qqKey), {
        signal: controller.signal,
      }).json<{ rows: WaveCue[]; pulses: PlaybackFrame["score"] }>();
      if (!controller.signal.aborted && Array.isArray(data.rows) && Array.isArray(data.pulses)) {
        setReceived({ key: qqKey, rows: data.rows, pulses: data.pulses });
      }
    })().catch(() => { /* Keep both local fallbacks available while offline. */ });
    return () => controller.abort();
  }, [qqKey]);
  const data = qqKey && received?.key === qqKey ? received : undefined;
  const [layout, setLayout] = useState({ width: 1344, fontReady: false });
  const source = useMemo(() => {
    const rows = data && vocalKineticRows(data.rows, title);
    const local = waveCues(lyrics);
    return rows?.length ? sentenceCues(rows, local) : local;
  }, [lyrics, data, title]);
  const cues = useMemo(() => splitForPlayback(source, duration, layout.width), [source, duration, layout]);
  const clock = useMemo(() => ({ ...playback, score: data?.pulses }), [playback, data]);
  const intro = useMemo<WaveCue>(() => ({
    start: 0, end: cues[0]?.start ?? Infinity, text: title, words: [title], intro: true,
  }), [title, cues]);
  const time = Math.max(0, timeMs) / 1000;
  const cue = time < intro.end ? intro : activeCue(cues, time);
  const frame = useRef({ time, cue, playback: clock });
  useLayoutEffect(() => {
    frame.current = { time, cue, playback: clock };
    scene.current?.render(time, cue, clock);
  }, [time, cue, clock]);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let active = true;
    const renderer = new WaveScene(el);
    scene.current = renderer;
    const redraw = () => renderer.render(frame.current.time, frame.current.cue, frame.current.playback, true);
    const measure = () => {
      if (!active || !el.clientWidth || !el.clientHeight) return;
      const width = Math.trunc(.7 * el.clientWidth / Math.min(el.clientWidth / 1920, el.clientHeight / 1080));
      const fontReady = document.fonts.check("109px TekSerif");
      setLayout(old => old.width === width && old.fontReady === fontReady ? old : {width, fontReady});
      redraw();
    };
    measure();
    void document.fonts.load("109px TekSerif").then(measure, () => {});
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    const lost = () => setReady(false);
    el.addEventListener("webglcontextlost", lost);
    void renderer.ready.then(ok => {
      if (active && ok) {
        redraw();
        setReady(true);
      }
    });
    return () => {
      active = false;
      scene.current = null;
      observer.disconnect();
      el.removeEventListener("webglcontextlost", lost);
      renderer.dispose();
    };
  }, []);
  useEffect(() => {
    if (!cover) {
      setColors(defaultColors);
      return;
    }
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      try {
        setColors(colorsFromArtwork(image));
      } catch { setColors(defaultColors); }
    };
    image.onerror = () => setColors(defaultColors);
    image.src = cover;
    return () => { image.onload = image.onerror = null; };
  }, [cover]);
  useEffect(() => {
    scene.current?.setColors(colors);
    scene.current?.render(frame.current.time, frame.current.cue, frame.current.playback, true);
  }, [colors]);
  return (
    <div className="pointer-events-none absolute inset-0 grid place-items-center" style={{
      background: `linear-gradient(100deg, ${colors[3]}, ${colors[1]})`,
    }}>
      <span className={ready ? "sr-only" : "max-w-[72%] whitespace-pre-line text-center text-[clamp(24px,5.7vw,109px)]"}
        style={{ color: colors[2], fontFamily: "TekSerif, serif" }}>{cue?.rowStarts ? cue.text.split("\n").map((line, i) => (
          <span key={i} className="block" aria-hidden={time < cue.rowStarts![i]}
            style={{visibility: time < cue.rowStarts![i] ? "hidden" : "visible"}}>{line}</span>
        )) : cue?.text}</span>
      <canvas aria-hidden="true" ref={canvas} className="absolute inset-0 h-full w-full" style={{opacity: ready ? 1 : 0}} />
    </div>
  );
}
