import { expect, test } from "@playwright/test";
import { fileURLToPath } from "node:url";
import { seedPlayback } from "./seed";

const engineUrl = "/app/@fs" + fileURLToPath(new URL("../../core/src/player/engine.ts", import.meta.url));

// 使用真实 HTMLAudioElement/Howler，不走 simulationPlaying 时钟。
function pulseWav() {
  const samples = 30 * 8000;
  const wav = Buffer.alloc(44 + samples, 128);
  wav.write("RIFF", 0); wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8); wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(8000, 28);
  wav.writeUInt16LE(1, 32); wav.writeUInt16LE(8, 34);
  wav.write("data", 36); wav.writeUInt32LE(samples, 40);
  for (let i = 0; i < samples; i++) {
    const t = i / 8000;
    if (t % 1 < .35) wav[44 + i] = 128 + Math.round(105 * Math.sin(2 * Math.PI * 90 * t));
  }
  return wav;
}

test("波纹随实际音频起伏并随封面切换配色", async ({ page }) => {
  await seedPlayback(page);
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const names = new WeakMap<WebGLUniformLocation, string>();
    const locate = proto.getUniformLocation, one = proto.uniform1f, four = proto.uniform4f;
    const meter = { min: 1, max: 0, pulse: false, backgroundTime: 0 };
    (window as any).__waveMeter = meter;
    proto.getUniformLocation = function(program, name) {
      const loc = locate.call(this, program, name);
      if (loc) names.set(loc, name);
      return loc;
    };
    proto.uniform1f = function(loc, value) {
      if (loc && names.get(loc) === "cTime") meter.backgroundTime = value;
      if (loc && names.get(loc) === "cLeftCircleR") {
        meter.min = Math.min(meter.min, value);
        meter.max = Math.max(meter.max, value);
      }
      one.call(this, loc, value);
    };
    proto.uniform4f = function(loc, t, speed, strength, w) {
      if (loc && names.get(loc)?.startsWith("cWaveCircle") && strength > 0) meter.pulse = true;
      four.call(this, loc, t, speed, strength, w);
    };
  });
  await page.route("http://localhost:3000/api/**", (route) => route.fulfill({ json: {
    code: 200, source: "network", lrc: "", lrctrans: "", qrc: "", qrctrans: "", qrcroma: "",
  } }));
  const wav = pulseWav();
  await page.route("**/wave-beats.wav", (route) => {
    const range = /bytes=(\d+)-(\d*)/.exec(route.request().headers().range || "");
    const start = range ? Number(range[1]) : 0;
    const end = range?.[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
    return route.fulfill({ status: range ? 206 : 200, contentType: "audio/wav",
      headers: { "accept-ranges": "bytes", ...(range ? { "content-range": `bytes ${start}-${end}/${wav.length}` } : {}) },
      body: wav.subarray(start, end + 1) });
  });
  await page.goto("/app/#/");
  await page.addStyleTag({ content: ".met-fp-in { animation: none !important; } * { transition-duration: 0s !important; }" });
  await page.waitForFunction(() => (window as any).__debugStores?.music.getState().playSongLyricStatus === "ready");
  const loadedEngine = await page.evaluate(fallback =>
    performance.getEntriesByType("resource").find(entry =>
      entry.name.split("?")[0].endsWith("/core/src/player/engine.ts"))?.name ?? fallback, engineUrl);
  await page.evaluate(async (url) => {
    const w = window as any;
    w.__debugStores.settings.setState({ simulationPlaying: false, html5Player: true,
      useMusicCache: false, songVolumeFade: false, useAMLyrics: true });
    const engine = await import(url);
    await engine.createPlayer(`${location.origin}/app/wave-beats.wav`, false);
  }, loadedEngine);
  await expect.poll(() => page.evaluate(async (url) => (await import(url)).getPlayerInstance()?.state(), loadedEngine)).toBe("loaded");
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).$MeTMusic_getState().state)).toBe("playing");

  await page.evaluate(() => (window as any).__debugStores.status.setState({ showFullPlayer: true }));
  await page.getByRole("button", { name: "波纹歌词" }).click();
  await expect.poll(() => page.evaluate(() => {
    const meter = (window as any).__waveMeter;
    return meter.pulse && meter.min < .24 && meter.max > .40;
  })).toBe(true);

  const stage = page.locator(".met-fp-in canvas[aria-hidden=true]").locator("..");
  for (const [cover, background] of [["#e02020", "255, 88, 101"], ["#1040ec", "101, 113, 255"]]) {
    await page.evaluate(color => {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const music = (window as any).__debugStores.music;
      music.setState({playSongData: {...music.getState().playSongData, coverSize: {s: canvas.toDataURL()}}});
    }, cover);
    await expect(stage).toHaveCSS("background-image", new RegExp(background));
  }

  await page.mouse.move(640, 620);
  await page.locator(".met-fp-in").getByTitle("暂停", { exact: true }).click();
  await expect.poll(() => page.evaluate(() => (window as any).__debugStores.status.getState().playState)).toBe(false);
  await page.evaluate(() => {
    const { music, status, settings } = (window as any).__debugStores;
    const line = (prefix: string) => ({
      startTime: 5000, endTime: 10000, isBG: false, isDuet: false,
      words: [prefix, "起", "落"].map((word, i) => ({
        word, startTime: 5250 + i * 500, endTime: 5500 + i * 500,
      })),
    });
    settings.setState({ lyricsShiftMs: 0, lyricsAMttmlUseOffset: false, useAMLyrics: false, showYrc: false });
    music.setState({
      playSongData: { ...music.getState().playSongData, name: "前奏测试" },
      playSongLyric: { lrc: [{time: 5, content: "普通歌词"}], yrc: [],
        ttml: [line("风")], yrcAM: [line("云")] },
    });
    status.setState({playSeekMs: 2000});
  });
  const caption = stage.locator("span");
  await expect(caption).toHaveText("前奏测试");
  const seek = (ms: number) => page.evaluate(value =>
    (window as any).__debugStores.status.setState({ playSeekMs: value }), ms);
  await seek(5050);
  await expect(caption).toHaveText("风起落");
  const pausedPhase = await page.evaluate(() => (window as any).__waveMeter.backgroundTime);
  await expect.poll(() => page.evaluate(() => (window as any).__waveMeter.backgroundTime)).toBeGreaterThan(pausedPhase + .25);
  await expect(caption).toHaveText("风起落");
  await page.evaluate(() => {
    const music = (window as any).__debugStores.music;
    music.setState({playSongLyric: {...music.getState().playSongLyric, ttml: []}});
  });
  await expect(caption).toHaveText("云起落");
  await seek(5050);
  await expect(caption).toHaveText("云起落");
  await page.evaluate(() => {
    const music = (window as any).__debugStores.music;
    music.setState({playSongLyric: {...music.getState().playSongLyric, yrcAM: []}});
  });
  await expect(caption).toHaveText("普通歌词");
});
