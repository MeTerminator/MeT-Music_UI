import { expect, test } from "@playwright/test";
import { seedPlayback, type DebugWindow } from "./seed";

test("换曲独立选择 TMH、NLP 和本地回退", async ({ page }) => {
  await seedPlayback(page);
  await page.route("**/api/web/**", route => route.fulfill({json: {code: 200, lrc: ""}}));
  const group = {start: 1, end: 20, text: "原版分组", words: ["原版", "分组"]};
  const halves = ["春".repeat(10), "秋".repeat(10)];
  const long = {start: 20, end: 30, text: halves.join(""), words: halves, times: [[20.25, 26.7], [26.7, 29.5]]};
  const fragments = [
    {start: 31, end: 33, text: "春风", words: ["春", "风"], times: [[31, 32], [32, 33]]},
    {start: 33, end: 36, text: "又来", words: ["又", "来"], times: [[33, 34], [34, 36]]},
  ];
  const pulse = {frame: 12, strength: .81, speed: .62};
  await page.route("**/player/qq-wave/*", route => {
    const id = route.request().url().split("/").at(-1);
    return route.fulfill({json: {pulses: id === "1002" ? [pulse] : [], rows: id === "1001" ? [group, {...group, text: "第二行", words: ["第二行"]}, long, ...fragments] : []}});
  });
  await page.goto("/app/#/");
  await page.waitForFunction(() => !!(window as unknown as DebugWindow).__debugStores);
  const select = (id: string) => page.evaluate(id => {
    const {music,status} = (window as unknown as DebugWindow).__debugStores!;
    music.setState({playSongData: {id, name: "测试曲", source: "qqmusic"},
      playSongLyric: {lrc:[{time:1,content:"本地歌词"}, {time:31,content:"春风又来"}],yrc:[],ttml:[]},playSongLyricStatus:"ready"});
    status.setState({showFullPlayer:true, playSeekMs:3500,playState:false});
  }, id);
  await select("1001");
  await page.getByRole("button", {name:"波纹歌词"}).click();
  const caption = page.locator(".met-fp-in canvas[aria-hidden=true]").locator("..").locator(":scope > span");
  await expect(caption).toHaveJSProperty("textContent", "原版分组\n第二行");
  await page.evaluate(() => (window as unknown as DebugWindow).__debugStores!.status.setState({playSeekMs:6000}));
  await expect(caption).toHaveJSProperty("textContent", "原版分组\n第二行");
  const wrapped = await page.evaluate(async () => {
    await document.fonts.load("109px TekSerif");
    const url = "/app/src/components/player/wave/layout.js";
    const {timedLyricRows} = await import(url);
    const words = ["然后", "是", "场", "空 ", "加", "上", "不死", "的", "心痛"];
    const text = words.join("");
    const layout = (tokens: string[]) => timedLyricRows({text, words: tokens}, 730)
      .map((row: string[]) => row.join(""));
    return {timed: layout(words), plain: layout([text])};
  });
  expect(wrapped.timed).toEqual(["然后是场空 加", "上不死的心痛"]);
  expect(wrapped.plain.length).toBeGreaterThan(1);
  expect(wrapped.plain.join("")).toBe(wrapped.timed.join(""));
  const syllables = await page.evaluate(async () => {
    const url = "/app/src/components/player/wave/cues.ts";
    const { splitForPlayback } = await import(url);
    const words = ["Hello ", "won", "der", "ful ", "today"];
    const [cue] = splitForPlayback([{
      start: 1, end: 6, text: words.join(""), words,
      times: [[1, 2], [2, 3], [3, 3.5], [3.5, 4], [4, 6]],
    }], 10, 525);
    return { rows: cue.text.trim().split("\n").map((row: string) => row.trim()), starts: cue.rowStarts };
  });
  expect(syllables).toEqual({ rows: ["Hello", "wonderful", "today"], starts: [1, 2, 4] });
  for (const [ms, expected] of [[20249, ""], [20250, halves[0]], [26699, halves[0]],
    [26700, halves.join("")], [29500, halves.join("")], [30000, ""], [21000, halves[0]], [31000, "春风又来"], [32999, "春风又来"], [33000, "春风又来"]] as const) {
    await page.evaluate(value => (window as unknown as DebugWindow).__debugStores!.status.setState({playSeekMs:value}), ms);
    await expect.poll(() => caption.evaluate(el => Array.from(el.children).length
      ? Array.from(el.children).filter(row => getComputedStyle(row).visibility === "visible").map(row => row.textContent).join("")
      : el.textContent)).toBe(expected);
  }
  const response = page.waitForResponse(r => r.url().endsWith("/qq-wave/1002"));
  await select("1002");
  await response;
  await expect(caption).toHaveText("本地歌词");
});
