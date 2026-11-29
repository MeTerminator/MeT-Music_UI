import { AudioMotion, waveFrame } from "./audio-motion";
import textureUrl from "./wave-texture.png";
import { shapeLyricText, timedLyricRows } from "./layout.js";
import { tekColorMap, colorsFromArtwork } from "./palette.js";
const shaders = import.meta.glob("./shaders/*.frag", { eager: true, query: "?raw", import: "default" });
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
export { colorsFromArtwork };
export const defaultColors = tekColorMap[3].colors;


const phases = {
  Normal: ['AnimIn_NormalGatherIn','AnimMiddle_NormalStatic','AnimOut_NormalFadeOut'],
  Key: ['AnimIn_KeyGatherIn','AnimMiddle_KeyStatic','AnimOut_KeyFadeOut']
};
// Tek selects a material in seconds, then passes single-precision
// milliseconds to its shader. Subsecond cues use the static material.
function lyricAnimation(age,interval) {
  let intro=1,outro=1,hold=interval-2;
  if (interval<1) {intro=0;outro=0;hold=interval;}
  else if (interval<=2) {intro=interval/2;outro=interval/(1+intro);hold=0;}
  const phase=age<intro ? 0 : outro>0 && age>=intro+hold ? 2 : 1;
  const seconds=phase===0 ? age : phase===2 ? age-(intro+hold) : age-intro;
  const milliseconds=t=>Math.trunc(Math.fround(Math.fround(t)*1000));
  return {phase,elapsed:Math.max(0,milliseconds(seconds)),
    duration:Math.max(1,milliseconds([intro,hold,outro][phase]))};
}
const vertexSource = `#version 300 es
out vec2 vTexCoord;
out vec4 vColor;
void main() {
  vec2 uv = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vTexCoord = vec2(uv.x,1.0-uv.y);
  vColor = vec4(1.0);
  gl_Position = vec4(uv*2.0-1.0,0.0,1.0);
}`;

function shaderProgram(gl,fragment) {
  function compile(type,source) {
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    return shader;
  }
  // The Tek materials use GLSL ES 1.00 names and dynamic word-array indexing.
  const fs='#version 300 es\nprecision highp float;\nout vec4 result;\n'+fragment
    .replace(/\bvarying\b/g,'in').replace(/\btexture2D\b/g,'texture').replace(/\bgl_FragColor\b/g,'result');
  const p=gl.createProgram();
  for (const shader of [compile(gl.VERTEX_SHADER,vertexSource),compile(gl.FRAGMENT_SHADER,fs)]) {
    gl.attachShader(p,shader);gl.deleteShader(shader);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
  const uniforms={};
  for (let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);i++) {
    const {name}=gl.getActiveUniform(p,i);
    uniforms[name.replace('[0]','')]=gl.getUniformLocation(p,name);
  }
  return {p,u:uniforms};
}
function rgb(hex) {
  return [...hex.slice(1).matchAll(/../g)].map(m=>parseInt(m[0],16)/255);
}
// Tek's macOS shadow path uses three vImage box convolutions with extended
// border pixels. Keep horizontal sums unrounded until the vertical pass.
function blurLyricShadow(ctx,radius,color) {
  const {width,height}=ctx.canvas;
  const kernel=Math.floor(3*radius*Math.sqrt(2*Math.PI)/4+.5)|1;
  const half=kernel>>1,area=kernel*kernel;
  const image=ctx.getImageData(0,0,width,height);
  const rgba=image.data;
  const mask=new Uint8Array(width*height);
  const sums=new Uint32Array(mask.length);
  for (let i=0;i<mask.length;i++) mask[i]=rgba[4*i+3];
  for (let pass=0;pass<3;pass++) {
    for (let y=0;y<height;y++) {
      const row=y*width;
      let sum=half*mask[row];
      for (let x=0;x<=half;x++) sum+=mask[row+Math.min(x,width-1)];
      for (let x=0;x<width;x++) {
        sums[row+x]=sum;
        sum+=mask[row+Math.min(width-1,x+half+1)]-mask[row+Math.max(0,x-half)];
      }
    }
    for (let x=0;x<width;x++) {
      let sum=half*sums[x];
      for (let y=0;y<=half;y++) sum+=sums[Math.min(y,height-1)*width+x];
      for (let y=0;y<height;y++) {
        mask[y*width+x]=Math.round(sum/area);
        sum+=sums[Math.min(height-1,y+half+1)*width+x]-sums[Math.max(0,y-half)*width+x];
      }
    }
  }
  const ink=parseInt(color.slice(1),16);
  for (let i=0;i<mask.length;i++) {
    rgba[4*i]=ink>>16;rgba[4*i+1]=(ink>>8)&255;
    rgba[4*i+2]=ink&255;rgba[4*i+3]=mask[i];
  }
  ctx.putImageData(image,0,0);
}
export class WaveScene {
  constructor(canvas) {
    this.motion = new AudioMotion();
    this.idleOffset = 0;
    this.canvas=canvas;
    this.programs={};this.layers=[];this.lastFrame=-1;
    this.setColors(defaultColors);
    this.state={lines:[],age:2,interval:6,visible:true};
    this.gl=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false});
    this.ready=this.gl ? this.init().catch(e=>{console.error('歌词渲染器',e);return false;}) : Promise.resolve(false);
  }
  async init() {
    const gl=this.gl, img=new Image();
    // Lossless export of the source texture decoded by Tek's macOS image loader.
    const imageReady=new Promise((resolve,reject)=>{
      img.onload=resolve;
      img.onerror=()=>reject(Error('无法加载波纹纹理'));
    });
    img.src=textureUrl;
    await Promise.all([
      imageReady,
      document.fonts.load('109px TekSerif'),
    ]);
    if (this.disposed) return false;
    for (const name of ['WaveFragment', ...phases.Normal, ...phases.Key]) {
      this.programs[name] = shaderProgram(gl, shaders['./shaders/' + name + '.frag']);
    }
    this.maxTextureSize=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.background=this.texture(img);
    this.lastFrame=-1;

    return true;
  }
  texture(source) {
    const gl=this.gl, t=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,t);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
    return t;
  }
  dispose() {
    cancelAnimationFrame(this.idleFrame);
    this.motion.dispose();
    this.disposed = true;
    cancelAnimationFrame(this.colorFrame);
    for (const layer of this.layers) this.gl.deleteTexture(layer.tex);
    for (const program of Object.values(this.programs)) this.gl.deleteProgram(program.p);
    if (this.background) this.gl.deleteTexture(this.background);
    // StrictMode immediately remounts on the same canvas. Release the context
    // only once React has actually detached that canvas.
    queueMicrotask(() => {
      if (!this.canvas.isConnected) this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
    });
  }
  render(time, cue, playback, force = false) {
    const {clientWidth: width, clientHeight: height} = this.canvas;
    if (!width || !height || !this.background) return;
    const available = .7 * width / Math.min(width / 1920, height / 1080);
    const rows = cue?.intro ? timedLyricRows(cue, available) : undefined;
    const lines = rows ? rows.map(row => row.join('')) : cue?.text.split(/\r?\n/) ?? [];
    const words = cue?.words ?? [];
    const first = words[0]?.trim() ?? '';
    const backdrop = words.length > 1 || /^[A-Za-z]+$/.test(first) ? first : Array.from(first)[0];
    const age = cue ? time - cue.start : 0;
    const interval = cue ? cue.end - cue.start : 1;
    this.state = {lines, backdrop: cue?.intro ? "" : backdrop, age, interval, cue, visible: true};
    const now = performance.now();
    if (this.idleSince != null && playback.playing) {
      this.idleOffset += (now - this.idleSince) / 1000;
      this.idleSince = null;
      cancelAnimationFrame(this.idleFrame);
    }
    if (!playback.playing && this.idleSince == null) {
      this.idleSince = now;
      const redrawIdle = () => {
        if (this.disposed || this.idleSince == null) return;
        this.draw(this.time);
        this.idleFrame = requestAnimationFrame(redrawIdle);
      };
      this.idleFrame = requestAnimationFrame(redrawIdle);
    }
    this.motion.update(playback.time, playback.revision, playback.playing, playback.score);
    this.draw(playback.time, force || cue !== this.previousCue || this.offset !== time - playback.time);
    this.offset = time - playback.time;
    this.previousCue = cue;
  }
  setColors(colors) {
    this.colors = colors;
    cancelAnimationFrame(this.colorFrame);
    const from = this.waveColors;
    const target = [rgb(colors[1]), rgb(colors[2])];
    if (from && this.background) {
      const start = performance.now();
      const blend = now => {
        const t = Math.min(1, (now - start) / 350);
        this.waveColors = target.map((color, i) => color.map((v, j) => from[i][j] + (v - from[i][j]) * t));
        this.draw(this.time ?? 0, true);
        if (t < 1) this.colorFrame = requestAnimationFrame(blend);
      };
      this.colorFrame = requestAnimationFrame(blend);
    } else {
      this.waveColors = target;
    }
    this.lastFrame = -1;
    this.layerKey = '';
  }
  textLayer(text,type,row) {
    const isKey=type==='Key';
    let fontSize=isKey?262:109;
    const canvas=document.createElement('canvas'), ctx=canvas.getContext('2d');
    function applyFont(size) {
      ctx.font=size+'px TekSerif,"Songti SC",serif';
      ctx.fontKerning='normal';
      ctx.letterSpacing='0px';
    }
    // Tek obtains animation intervals from the shaped text run. Lyric
    // timestamps govern line layout independently of these visual boundaries.
    const shapedText=shapeLyricText(text);
    const units=Array.from(graphemes.segment(shapedText),part=>part.segment);
    // OCTextureLoader shapes a kerned run and reserves 0.30 em above
    // and below its typographic line box for the material animation.
    // Core Text accumulates advances in double precision. Add tracking after
    // measuring the run to avoid accumulating Canvas letter-spacing roundoff.
    const measuredWidth=(s,count,size)=>ctx.measureText(s).width+count*size*Math.fround(.01);
    applyFont(fontSize);
    const viewportScale=Math.min(this.canvas.clientWidth/1920,this.canvas.clientHeight/1080);
    const maxRunWidth=Math.ceil(.7*this.canvas.clientWidth/viewportScale);
    // OCTextureLoader reduces the point size in whole steps before rasterizing.
    // Search the same sizes without reshaping a long cue once per point.
    if (measuredWidth(shapedText,units.length,fontSize)>maxRunWidth) {
      let low=0,high=fontSize;
      while (high-low>1) {
        const candidate=Math.floor((low+high)/2);
        applyFont(candidate);
        if (measuredWidth(shapedText,units.length,candidate)<=maxRunWidth) low=candidate;
        else high=candidate;
      }
      fontSize=low||.1;
      applyFont(fontSize);
    }
    const tracking=fontSize*.01;
    const runWidth=(s,count)=>measuredWidth(s,count,fontSize);
    const width=runWidth(shapedText,units.length);
    const metric=ctx.measureText(shapedText);
    const shadowOffset=5*Math.SQRT1_2;
    const shadowMargin=isKey ? 15+shadowOffset : 0;
    const pad=tracking+shadowMargin;
    const layoutWidth=Math.max(1,Math.floor(Math.ceil(width)+pad+shadowMargin));
    const lineHeight=metric.fontBoundingBoxAscent+metric.fontBoundingBoxDescent;
    const layoutHeight=Math.floor(Math.ceil(lineHeight)+2*(fontSize*.3+shadowMargin));
    const rasterScale=Math.min(1,this.maxTextureSize/layoutWidth);
    canvas.width=Math.max(1,Math.floor(layoutWidth*rasterScale));
    canvas.height=Math.max(1,Math.ceil(layoutHeight*rasterScale));
    ctx.scale(canvas.width/layoutWidth,canvas.height/layoutHeight);
    applyFont(fontSize);
    ctx.letterSpacing=tracking+'px';
    ctx.textBaseline='alphabetic';
    // Center the font's line box so CJK, Latin and punctuation share a baseline.
    const baseline=(layoutHeight+metric.fontBoundingBoxAscent-metric.fontBoundingBoxDescent)/2;
    ctx.fillStyle=isKey ? this.colors[3] : this.colors[2];
    if (isKey) {
      // Tek draws the blurred, offset glyphs first, then the crisp 25% fill.
      // Core Graphics uses a bottom-left origin for the template's −45° angle.
      ctx.save();
      ctx.globalAlpha=.9;
      ctx.fillText(shapedText,pad+shadowOffset,baseline+shadowOffset);
      ctx.restore();
      blurLyricShadow(ctx,15*rasterScale,this.colors[3]);
      ctx.globalAlpha=.25;
    }
    // A neutral mask keeps browser text contrast adjustment independent of
    // the cover palette. Apply the material color after shaping the glyphs.
    if (!isKey) ctx.fillStyle='#000';
    ctx.fillText(shapedText,pad,baseline);
    if (!isKey) {
      ctx.globalCompositeOperation='source-in';
      ctx.fillStyle=this.colors[2];
      ctx.fillRect(0,0,layoutWidth,layoutHeight);
    }
    ctx.letterSpacing='0px';
    const pos=new Float32Array(40);
    // Animate the foreground as a single line. The backdrop keeps its glyph motion.
    const groups=isKey && units.length<=20 ? units.length : 1;
    let previousEnd=pad/layoutWidth;
    for (let i=0;i<groups;i++) {
      const boundary=i===groups-1 ? Math.max(1,(pad+width)/layoutWidth) :
        (pad+runWidth(units.slice(0,i+2).join(''),i+2)-runWidth(units[i+1],1))/layoutWidth;
      pos[i*2]=previousEnd;
      pos[i*2+1]=boundary;
      previousEnd=boundary;
    }
    return {type,row,width:layoutWidth,height:layoutHeight,count:groups,pos,tex:this.texture(canvas)};
  }
  captureLayers() {
    const {lines,backdrop,cue}=this.state,key=JSON.stringify([lines,backdrop,this.canvas.clientWidth,this.canvas.clientHeight]);
    if (key===this.layerKey && cue===this.layerCue) return;
    for (const l of this.layers) this.gl.deleteTexture(l.tex);
    this.layers=[];this.layerKey=key;this.layerCue=cue;
    if (backdrop) this.layers.push(this.textLayer(backdrop,'Key',0));
    lines.forEach((text,i) => {
      if (!text) return;
      const layer = this.textLayer(text,'Normal',i-(lines.length-1)/2);
      layer.start = cue?.rowStarts?.[i];
      this.layers.push(layer);
    });
  }
  draw(time,force=false) {
    this.time=time;
    if (!this.background) return;
    const ambientTime = time + this.idleOffset +
      (this.idleSince == null ? 0 : (performance.now() - this.idleSince) / 1000);
    const {gl,canvas}=this, frame=waveFrame(ambientTime),dpr=Math.min(devicePixelRatio,3);
    const width=Math.max(1,Math.round(canvas.clientWidth*dpr)), height=Math.max(1,Math.round(canvas.clientHeight*dpr));
    if (!force && frame===this.lastFrame && width===canvas.width && height===canvas.height) return;
    this.lastFrame=frame;
    if (canvas.width!==width || canvas.height!==height) {canvas.width=width;canvas.height=height;}
    gl.viewport(0,0,width,height);
    const {p,u}=this.programs.WaveFragment;
    gl.useProgram(p);gl.disable(gl.BLEND);
    gl.bindTexture(gl.TEXTURE_2D,this.background);
    gl.uniform1f(u.cTime,frame/30);gl.uniform2f(u.cCanvasSize,canvas.clientWidth*3,canvas.clientHeight*3);
    const [backgroundColor,rippleColor]=this.waveColors;
    gl.uniform4f(u.cMagicColor,...backgroundColor,1);
    gl.uniform4f(u.cLyricsColor,...rippleColor,1);
    const motion = this.motion;
    const r = .15 + .4 * Math.max(.1, motion.level);
    for (let i = 0; i < 5; i++) {
      const pulse = motion.rings[i];
      if (pulse && pulse.visualFrame === undefined) {
        pulse.visualFrame = pulse.frame + Math.floor(this.idleOffset * 30);
      }
      const age = pulse ? frame - pulse.visualFrame + 1 : 0;
      const active = pulse && age > 0 && age < 600;
      gl.uniform4f(u['cWaveCircle' + (i + 1)],
        active ? 2 * pulse.speed * age : 0, active ? pulse.speed : 0,
        active ? pulse.strength : 0, 0);
    }
    for (const [name,value] of Object.entries({
      CurveIntensity:motion.intensity,CurveSharpness:motion.sharpness,LeftCircleR:r,RightCircleR:r,
      LeftWaveHeight:.2,LeftWaveWidth:.4,LeftWaveSpeed:4,LeftWaveRadius:.4,
      RightWaveHeight:1,RightWaveWidth:.4,RightWaveSpeed:2,RightWaveRadius:.4
    })) gl.uniform1f(u['c'+name],value);
    gl.drawArrays(gl.TRIANGLES,0,3);
    if (!this.state.visible) return;
    this.captureLayers();
    gl.enable(gl.BLEND);gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
    const {age,interval}=this.state;
    const cue = this.state.cue;
    const lastStart = Math.max(cue?.start ?? 0, ...(cue?.rowStarts ?? []));
    const timeInSong = (cue?.start ?? 0) + age;
    const sharedExit = cue?.rowStarts && lyricAnimation(timeInSong-lastStart, cue.end-lastStart);
    const baseAnimation=cue?.intro ? {phase:1,elapsed:0,duration:1} : lyricAnimation(age,interval);
    for(const l of this.layers){
      if (l.start != null && timeInSong < l.start) continue;
      let animation = baseAnimation;
      if (cue?.rowStarts) {
        const start = l.start ?? cue.start;
        const entry = lyricAnimation(timeInSong-start, cue.end-start);
        animation = sharedExit.phase === 2 ? sharedExit : entry.phase === 0 ? entry : {phase:1,elapsed:0,duration:1};
      }
      const {phase,elapsed,duration} = animation;
      const {p,u}=this.programs[phases[l.type][phase]];
      gl.useProgram(p);gl.bindTexture(gl.TEXTURE_2D,l.tex);
      const scale=Math.min(width/1920,height/1080);
      gl.uniform1f(u.cRatio,l.width/l.height);
      gl.uniform2f(u.cScaleRatio,l.width*scale/width,l.height*scale/height);
      gl.uniform2f(u.cLrcPos,.5,.5+l.row*.14);
      gl.uniform1i(u.cAlignmentType,1);
      gl.uniform1i(u.cWordCount,l.count);
      if(u.cWordPos) gl.uniform2fv(u.cWordPos,l.pos);
      gl.uniform1i(u.cCurrentTime,elapsed);
      gl.uniform1i(u.cCurrentDuration,duration);
      gl.drawArrays(gl.TRIANGLES,0,3);
    }
  }
}
