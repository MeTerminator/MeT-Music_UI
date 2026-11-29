// QMTekEffectViewManager(Color).innerAiColorMap, in native lookup order.
export const tekColorMap = [{"range": [0, 11, 0, 11], "colors": ["#1CC260", "#666666", "#8F8F94", "#1A1A1A"]},
  {"range": [0, 10], "colors": ["#FFABA6", "#FF5865", "#FFABA6", "#4E1512"]},
  {"range": [11, 20], "colors": ["#FFB395", "#FF814E", "#FFB395", "#482314"]},
  {"range": [21, 30], "colors": ["#FFB881", "#FF913E", "#FFB881", "#492A12"]},
  {"range": [31, 40], "colors": ["#FFC677", "#FFAC38", "#FFC677", "#513610"]},
  {"range": [41, 52], "colors": ["#FFDC6D", "#FFD23F", "#FFDC6D", "#48390C"]},
  {"range": [53, 63], "colors": ["#FFFA73", "#FFF94A", "#FFFA73", "#46440B"]},
  {"range": [64, 75], "colors": ["#E9FF76", "#E2FF4B", "#E9FF76", "#434E08"]},
  {"range": [76, 88], "colors": ["#CEFF7B", "#BBFF46", "#CEFF7B", "#364E0E"]},
  {"range": [89, 100], "colors": ["#B9FF85", "#A0FF5C", "#B9FF85", "#2B4C12"]},
  {"range": [101, 121], "colors": ["#A3FF90", "#7EFF64", "#A3FF90", "#1C4B12"]},
  {"range": [122, 136], "colors": ["#8EFFA3", "#5EFF7B", "#8EFFA3", "#10471B"]},
  {"range": [137, 152], "colors": ["#90FFBE", "#29F07A", "#90FFBE", "#113D1A"]},
  {"range": [153, 165], "colors": ["#81FFD3", "#3BE5AA", "#81FFD3", "#0B3F2D"]},
  {"range": [166, 180], "colors": ["#8DFFF1", "#38ECD6", "#8DFFF1", "#083832"]},
  {"range": [181, 200], "colors": ["#72E2FF", "#23D4FF", "#72E2FF", "#0B3743"]},
  {"range": [201, 220], "colors": ["#90BEFF", "#408FFF", "#90BEFF", "#022845"]},
  {"range": [221, 256], "colors": ["#8E97FF", "#6571FF", "#8E97FF", "#171B51"]},
  {"range": [257, 265], "colors": ["#B791FF", "#8E50FF", "#B791FF", "#24104A"]},
  {"range": [266, 278], "colors": ["#CA8DFF", "#A55BE7", "#CA8DFF", "#2C0F45"]},
  {"range": [279, 290], "colors": ["#DE8EFF", "#C85DF2", "#DE8EFF", "#31193B"]},
  {"range": [291, 305], "colors": ["#FB84FF", "#F768FC", "#FB84FF", "#421D43"]},
  {"range": [306, 321], "colors": ["#FF8AE6", "#FF6BDF", "#FF8AE6", "#401737"]},
  {"range": [322, 334], "colors": ["#FF8DCD", "#FF71C1", "#FF8DCD", "#481D35"]},
  {"range": [335, 347], "colors": ["#FF99BC", "#F36394", "#FF99BC", "#3E1C28"]},
  {"range": [348, 360], "colors": ["#F3616F", "#FF5A67", "#F3616F", "#4E1319"]}];

function rgbToHsv(r,g,b) {
  // NSColor.getHue works in normalized doubles. Its choice of sector matters
  // at inclusive integer boundaries, including 360 degrees for pure red.
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r,g,b), min = Math.min(r,g,b), delta = max-min;
  if (!delta) return {h:0,s:0,v:max};
  const dr=(max-r)/delta, dg=(max-g)/delta, db=(max-b)/delta;
  let sector;
  if (max===r) sector=min===g ? 5+db : 1-dg;
  else if (max===g) sector=min===b ? 1+dr : 3-db;
  else sector=min===r ? 3+dg : 5-dr;
  return {h:Math.trunc(sector/6*360),s:delta/max,v:max};
}
function paletteForCover(pixels) {
  // QMAlbumColorPicker first votes among eight chromatic hue groups. Within
  // the winning group it chooses the sample nearest (S,B) = (0.6,0.6).
  const buckets = Array.from({length:8}, () => ({count:0,distance:Infinity}));

  for (let i=0; i<pixels.length; i+=4) {
    // The native picker reads premultiplied bitmap channels as opaque RGB.
    const alpha=pixels[i+3]/255;
    const r=Math.round(pixels[i]*alpha), g=Math.round(pixels[i+1]*alpha), b=Math.round(pixels[i+2]*alpha);
    const {h,s,v} = rgbToHsv(r,g,b);
    if (s*100 < 12 || v*100 < 12) {
      continue;
    }
    const bucket = buckets[h>=330 || h<21 ? 0 : h<41 ? 1 : h<76 ? 2 : h<156 ? 3 : h<191 ? 4 : h<257 ? 5 : h<296 ? 6 : 7];
    bucket.count++;
    const distance = (s-.6)**2 + (v-.6)**2;
    if (distance < bucket.distance) Object.assign(bucket,{distance,h});
  }
  const best = buckets.reduce((a,b) => b.count>a.count ? b : a);
  if (!best.count) return tekColorMap[0].colors;
  return tekColorMap.slice(1).find(row => best.h>=row.range[0] && best.h<=row.range[1]).colors;
}
// The macOS picker resizes in the display profile, then draws through Generic
// RGB into Device RGB. The matrices are derived from the reference Mac's ICC
// colorants. Stage boundaries use the same eight-bit samples as AppKit.
function colorTransform(matrix,decode,encode) {
  const input=Float64Array.from({length:256},(_,i)=>decode(i/255));
  const output=Uint8Array.from({length:65536},(_,i)=>Math.round(255*encode(i/65535)));
  return (data,i)=>{
    const r=input[data[i]],g=input[data[i+1]],b=input[data[i+2]];
    for (let c=0;c<3;c++) {
      const m=matrix[c],v=m[0]*r+m[1]*g+m[2]*b;
      data[i+c]=output[Math.round(Math.min(1,Math.max(0,v))*65535)];
    }
  };
}
const displayGamma=1.96099853515625,genericGamma=1.80078125;
const toDisplay=colorTransform([
  [.761667623,.241783167,-.003460639],[.020265250,.968182809,.011554867],[.013663813,.059686310,.926662532]
],v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4,v=>v**(1/displayGamma));
const toGeneric=colorTransform([
  [1.287503506,-.293852991,.006174852],[-.054759735,1.105754947,-.050894133],[-.015465681,-.060888584,1.076048274]
],v=>v**displayGamma,v=>v**(1/genericGamma));
const toDevice=colorTransform([
  [1.025329321,-.026417435,.001284103],[.019389013,.947953959,.032571414],[-.001768054,-.001415202,1.003476488]
],v=>v**genericGamma,v=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055);

function coverAxisWeights(length) {
  const step=(length-1)/9,scale=Math.max(1,step);
  return Array.from({length:10},(_,i)=>{
    const center=i*step;
    const left=Math.ceil(center-2*scale),right=Math.floor(center+2*scale);
    const start=Math.max(0,left),last=Math.min(length-1,right);
    const weights=new Float64Array(last-start+1);
    let total=0;
    for (let j=left;j<=right;j++) {
      const x=Math.PI*(j-center)/scale;
      const weight=x===0 ? 1 : 2*Math.sin(x)*Math.sin(x/2)/(x*x);
      weights[Math.min(last,Math.max(start,j))-start]+=weight;
      total+=weight;
    }
    for (let k=0;k<weights.length;k++) weights[k]/=total;
    return {start,weights};
  });
}

function coverThumbnail(ctx,width,height) {
  const horizontal=coverAxisWeights(width),vertical=coverAxisWeights(height);
  const rows=new Float64Array(height*40);
  // Process strips to bound readback memory for high-resolution artwork.
  for (let top=0;top<height;top+=64) {
    const count=Math.min(64,height-top),data=ctx.getImageData(0,top,width,count).data;
    for (let i=0;i<data.length;i+=4) {
      toDisplay(data,i);
      const opacity=data[i+3]/255;
      for (let c=0;c<3;c++) data[i+c]*=opacity;
    }
    for (let y=0;y<count;y++) {
      for (let x=0;x<10;x++) {
        const {start,weights}=horizontal[x],offset=((top+y)*10+x)*4;
        let src=(y*width+start)*4;
        for (const weight of weights) {
          for (let c=0;c<4;c++) rows[offset+c]+=weight*data[src+c];
          src+=4;
        }
      }
    }
  }
  const out=new Uint8ClampedArray(400);
  for (let y=0;y<10;y++) {
    const {start,weights}=vertical[y];
    for (let x=0;x<10;x++) {
      const offset=(y*10+x)*4;
      for (let c=0;c<4;c++) {
        let sum=0,src=(start*10+x)*4+c;
        for (const weight of weights) {sum+=weight*rows[src];src+=40;}
        out[offset+c]=sum;
      }
      const alpha=out[offset+3]/255;
      if (alpha>0) for (let c=0;c<3;c++) out[offset+c]/=alpha;
      toGeneric(out,offset);
      toDevice(out,offset);
    }
  }
  return out;
}
export function colorsFromArtwork(image) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 256 / Math.max(image.naturalWidth, image.naturalHeight));
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return paletteForCover(coverThumbnail(ctx, canvas.width, canvas.height));
}
