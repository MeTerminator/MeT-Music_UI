'use strict';

// TekLyricDivider minimizes the sum of absolute deviations from the target
// width. It tries the shortest final segment first and keeps the first tie.
function divideLyric(widths, rowCount) {
  const count=widths.length;
  const total=widths.reduce((a,b)=>Math.fround(a+b),0);
  const target=Math.fround(total/rowCount);
  let costs=new Float32Array(count+1);
  let width=0;
  for (let end=1;end<=count;end++) {
    width=Math.fround(width+widths[end-1]);
    costs[end]=Math.abs(width-target);
  }
  const starts=[];
  for (let row=2;row<=rowCount;row++) {
    const next=new Float32Array(count+1).fill(Infinity);
    const split=new Uint32Array(count+1);
    for (let end=row;end<=count;end++) {
      let span=0;
      for (let start=end-1;start>=row-1;start--) {
        span=Math.fround(span+widths[start]);
        const deviation=Math.fround(Math.abs(span-target));
        if (span>=target && deviation>=next[end]) break;
        const cost=Math.fround(costs[start]+deviation);
        if (cost<next[end]) {
          next[end]=cost;
          split[end]=start;
        }
      }
    }
    starts.push(split);
    costs=next;
  }
  const breaks=[count];
  for (let row=starts.length-1;row>=0;row--) breaks.unshift(starts[row][breaks[0]]);
  return breaks;
}

// These five substitutions are enabled in the lyric font's horizontal
// ligature table. The divider and the rasterizer must measure the same run.
const lyricLigatures={ffi:'ﬃ',ffl:'ﬄ',ff:'ﬀ',fi:'ﬁ',fl:'ﬂ'};
export function shapeLyricText(text) {
  // These spaces also map to the same proportional space glyph in TekSerif.
  return text.replace(/[\u2002\u2003\u3000]/g,' ').replace(/ffi|ffl|ff|fi|fl/g,s=>lyricLigatures[s]);
}

const wordBreaks = new Intl.Segmenter(undefined, { granularity: "word" });
const graphemeBreaks = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const keepWholeWord = part => part.isWordLike &&
  !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(part.segment);
const layoutCache=new WeakMap();
const measureLyrics=document.createElement('canvas').getContext('2d');
export function timedLyricRows(cue, available) {
  available=Math.trunc(available);
  if (!cue?.text || available<=0) return;
  const loaded=document.fonts.check('109px TekSerif');
  const cached=layoutCache.get(cue);
  if (cached?.available===available && cached.loaded===loaded) return cached.rows;
  measureLyrics.font='109px TekSerif,"Songti SC",serif';
  measureLyrics.fontKerning='normal';
  const rows = [];
  const measure = word => Math.fround(measureLyrics.measureText(shapeLyricText(word)).width);
  const paragraphs = [[]];
  for (const token of cue.words) {
    token.split(/\r?\n/).forEach((part, index) => {
      if (index) paragraphs.push([]);
      if (part) paragraphs.at(-1).push(part);
    });
  }
  for (const paragraph of paragraphs) {
    if (!paragraph.length) continue;
    if (measure(paragraph.join('')) <= available) {
      rows.push(paragraph);
      continue;
    }
    // TTML timestamps can end inside a word. Only the layout joins those
    // pieces, leaving the original timed spans available for row onset.
    const unbreakable = Array.from(wordBreaks.segment(paragraph.join(''))).filter(keepWholeWord);
    const pieces = paragraph.flatMap(word => {
      if (measure(word) <= available) return [word];
      return Array.from(wordBreaks.segment(word)).flatMap(part =>
        keepWholeWord(part) || measure(part.segment) <= available ? [part.segment] :
          Array.from(graphemeBreaks.segment(part.segment), glyph => glyph.segment));
    });
    const words = [];
    let offset = 0;
    let wordIndex = 0;
    for (const piece of pieces) {
      while (wordIndex < unbreakable.length &&
          unbreakable[wordIndex].index + unbreakable[wordIndex].segment.length <= offset) wordIndex++;
      if (words.length && unbreakable[wordIndex]?.index < offset) words[words.length - 1] += piece;
      else words.push(piece);
      offset += piece.length;
    }
    const widths = words.map(measure);
    const total = widths.reduce((sum, width) => Math.fround(sum + width), 0);
    const count = Math.min(3, widths.length, Math.max(1, Math.ceil(total / available)));
    let start = 0;
    for (const end of divideLyric(widths, count)) {
      rows.push(words.slice(start, end));
      start = end;
    }
  }
  layoutCache.set(cue,{available,loaded,rows});
  return rows;
}
