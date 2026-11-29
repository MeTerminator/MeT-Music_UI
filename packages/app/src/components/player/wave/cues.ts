import { prepareAmllLines, type AMLine, type ParsedLyric } from "@met/core";
import { timedLyricRows } from "./layout.js";
import type { WaveCue } from "./scene.js";

type VocalLine = Pick<AMLine, "startTime" | "endTime" | "isBG"> & {
  words: Pick<AMLine["words"][number], "startTime" | "endTime" | "word">[];
};

function lineCue(line: VocalLine): WaveCue {
  const words = line.words.map(word => word.word);
  return { start: line.startTime / 1000, end: line.endTime / 1000, text: words.join(""), words,
    times: line.words.map(word => [word.startTime / 1000, word.endTime / 1000]) };
}

// All rows that begin together share one layout and one animation interval.
export function lineBlocks(source: WaveCue[], duration: number): WaveCue[] {
  const blocks: WaveCue[] = [];
  const sorted = source.filter(row => Number.isFinite(row.start) && row.text.trim())
    .sort((a, b) => a.start - b.start);
  for (const row of sorted) {
    const last = blocks.at(-1);
    if (last && last.start === row.start) {
      if (!last.text.split("\n").includes(row.text)) {
        if (last.rowStarts || row.rowStarts) {
          last.rowStarts = [...(last.rowStarts ?? last.text.split("\n").map(() => last.start)),
            ...(row.rowStarts ?? row.text.split("\n").map(() => row.start))];
        }
        last.text += "\n" + row.text;
        last.words.push("\n", ...row.words);
      }
      last.end = Math.max(last.end, row.end);
    } else {
      blocks.push({ ...row, words: [...row.words] });
    }
  }
  for (const [i, block] of blocks.entries()) {
    const next = blocks[i + 1]?.start ?? (duration > block.start ? duration : block.start + 8);
    block.end = block.end > block.start ? Math.min(block.end, next) : next;
  }
  return blocks;
}

export function waveCues(lyrics: ParsedLyric): WaveCue[] {
  const vocal = (lines?: VocalLine[]) => lines?.filter(line =>
    !line.isBG && line.words.some(word => word.word.trim())) ?? [];
  const ttml = vocal(lyrics.ttml);
  const qrc = vocal(lyrics.yrcAM);
  const timed = ttml.length ? ttml : qrc;
  if (timed.length) return prepareAmllLines(timed).map(lineCue);
  if (lyrics.yrc?.length) return lyrics.yrc.map(line => {
    const words = line.content.map(word => word.content);
    return { start: line.time, end: line.endTime, text: words.join(""), words,
      times: line.content.map(word => [word.time, word.time + word.duration]) };
  });
  const plain = lyrics.lrc?.map(line => ({
    start: line.time, end: Infinity, words: [line.content], text: line.content,
  }));
  return plain?.length ? plain : vocal(lyrics.lrcAM).map(lineCue);
}

// QQ can supply successive kinetic fragments for one sentence in the lyric file.
export function sentenceCues(rows: WaveCue[], lyrics: WaveCue[]): WaveCue[] {
  const compact = (text: string) => text.replace(/\s+/g, "");
  const result: WaveCue[] = [];
  for (let i = 0; i < rows.length; i++) {
    const first = rows[i];
    const prefix = compact(first.text);
    const sentence = prefix && lyrics.find(line =>
      Math.abs(line.start - first.start) < 1 && compact(line.text).startsWith(prefix));
    if (sentence) {
      const target = compact(sentence.text);
      let joined = prefix;
      let last = i;
      while (joined.length < target.length && target.startsWith(joined) && last + 1 < rows.length &&
        rows[last + 1].start > rows[last].start && rows[last + 1].start < sentence.end) {
        joined += compact(rows[++last].text);
      }
      if (last > i && joined === target) {
        const fragments = rows.slice(i, last + 1);
        const words = fragments.flatMap(row => row.words);
        const times = fragments.flatMap(row => row.times ?? []);
        // Preserve the original spacing, including spaces between English fragments.
        let offset = 0;
        const spaced = words.map(word => {
          const count = compact(word).length;
          const start = offset;
          let consumed = 0;
          while (offset < sentence.text.length && consumed < count) {
            if (!/\s/.test(sentence.text[offset])) consumed++;
            offset++;
          }
          while (offset < sentence.text.length && /\s/.test(sentence.text[offset])) offset++;
          return sentence.text.slice(start, offset);
        });
        result.push({ start: first.start, end: rows[last].end, text: sentence.text,
          words: spaced, times: times.length === words.length ? times : undefined });
        i = last;
        continue;
      }
    }
    result.push(first);
  }
  return result;
}

// Use the original word intervals at visual breaks. Inside an oversized token
// (or a plain LRC line), interpolate only where a finer timestamp is missing.
export function splitForPlayback(source: WaveCue[], duration: number, width: number) {
  const sorted = [...source].sort((a, b) => a.start - b.start);
  const starts = [...new Set(sorted.map(cue => cue.start))];
  const nextStart = new Map(starts.map((start, index) => [start, starts[index + 1] ?? duration]));
  const split = sorted.flatMap(cue => {
    const parts = timedLyricRows(cue, width);
    if (!parts || parts.length < 2) return [cue];
    const next = nextStart.get(cue.start) ?? duration;
    const limit = next > cue.start ? next : Infinity;
    const end = Number.isFinite(cue.end) && cue.end > cue.start ? Math.min(cue.end, limit) :
      Number.isFinite(limit) ? limit : cue.start + 8;
    let offset = 0;
    const spans = cue.words.map((word, index) => {
      const from = offset;
      offset += word.length;
      const times = cue.times?.[index];
      return { from, to: offset, times };
    });
    function boundary(pos: number) {
      const span = spans.find(s => pos >= s.from && pos < s.to);
      if (span?.times) {
        const [start, stop] = span.times;
        if (Number.isFinite(start) && Number.isFinite(stop) && stop >= start) {
          let fraction = (pos - span.from) / (span.to - span.from);
          if (!cue.text.slice(span.from, pos).trim()) fraction = 0;
          return Math.min(end, Math.max(cue.start, start + (stop - start) * fraction));
        }
      }
      return cue.start + (end - cue.start) * pos / cue.text.length;
    }
    const lines: string[] = [];
    const rowStarts: number[] = [];
    let cursor = 0;
    for (const words of parts) {
      const text = words.join("");
      const from = cue.text.indexOf(text, cursor);
      cursor = from + text.length;
      if (!text.trim()) continue;
      const start = boundary(from + text.length - text.trimStart().length);
      lines.push(text);
      rowStarts.push(Math.max(rowStarts.at(-1) ?? cue.start, start));
    }
    return [{ ...cue, text: lines.join("\n"), end, rowStarts }];
  });
  return lineBlocks(split, duration);
}

export function activeCue(cues: WaveCue[], time: number) {
  let low = 0, high = cues.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (cues[mid].start <= time) low = mid + 1;
    else high = mid;
  }
  const cue = cues[low - 1];
  return cue && time < cue.end ? cue : undefined;
}

export function vocalKineticRows(rows: WaveCue[], title: string) {
  return rows.filter((row, index) => {
    const text = row.text.trim();
    return text && !(index === 0 && title && text.includes(title) && text.includes("-")) &&
        !/^(?:词|曲|编曲|作词|作曲|制作人|词曲|混音|录音|母带|吉他|监制|演唱|原唱|和声)\s*[：:]/.test(text);
  });
}
