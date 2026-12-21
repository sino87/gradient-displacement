import { getActiveEffects, MAX_COLORS } from '../model.js';
import { RenderError } from './errors.js';

const vertex = `#version 300 es
precision highp float;
out vec2 uv;
void main(){
  vec2 p=vec2(float((gl_VertexID << 1) & 2),float(gl_VertexID & 2));
  uv=p;
  gl_Position=vec4(p*2.0-1.0,0.0,1.0);
}`;

const common = `#version 300 es
precision highp float;
in vec2 uv;
out vec4 frag;
// Hash without Sine by David Hoskins (MIT); see THIRD_PARTY_NOTICES.md.
float hash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*0.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);
}
// RGB to HSV by Sam Hocevar (WTFPL); see THIRD_PARTY_NOTICES.md.
vec3 rgb2hsv(vec3 c){
  vec4 K=vec4(0.0,-1.0/3.0,2.0/3.0,-1.0);
  vec4 p=mix(vec4(c.bg,K.wz),vec4(c.gb,K.xy),step(c.b,c.g));
  vec4 q=mix(vec4(p.xyw,c.r),vec4(c.r,p.yzx),step(p.x,c.r));
  float d=q.x-min(q.w,q.y), e=1e-10;
  return vec3(abs(q.z+(q.w-q.y)/(6.0*d+e)),d/(q.x+e),q.x);
}
float lum(vec3 c){return dot(c,vec3(.2126,.7152,.0722));}
`;

const baseFragment = common + `
uniform vec3 colors[${MAX_COLORS}];
uniform vec2 anchors[${MAX_COLORS}];
uniform int count;
uniform float softness,saturation,levels;
uniform int gradientOn,textureOn;
void main(){
  vec3 col=colors[0];
  if(gradientOn==1){
    col=vec3(0.0);
    float total=0.0;
    float power=mix(5.5,1.1,softness);
    for(int i=0;i<${MAX_COLORS};i++){
      if(i>=count)break;
      vec2 d=uv-anchors[i];
      float w=pow(0.025+dot(d,d),-power);
      col+=colors[i]*w;
      total+=w;
    }
    col/=max(total,0.00001);
  }
  col=mix(vec3(lum(col)),col,saturation);
  if(textureOn==1)col=floor(clamp(col,0.0,1.0)*(levels-1.0)+0.5)/(levels-1.0);
  frag=vec4(clamp(col,0.0,1.0),1.0);
}`;

const warpFragment = common + `
uniform sampler2D source;
uniform vec2 ratio;
uniform float amount,scale,detail,colorWarp,angle,warpSeed;
float fbm(vec2 p){
  float v=0.0, a=0.5, sum=0.0;
  mat2 rot=mat2(.8,.6,-.6,.8);
  for(int i=0;i<5;i++){
    float w=clamp(detail-float(i),0.0,1.0);
    v+=a*noise(p)*w;sum+=a*w;
    p=rot*p*2.07+vec2(7.3,11.1);a*=.5;
  }
  return v/max(sum,.01);
}
void main(){
  vec2 p=(uv-.5)*ratio;
  mat2 rotation=mat2(cos(angle),sin(angle),-sin(angle),cos(angle));
  vec2 q=rotation*p*scale+vec2(warpSeed*.017,warpSeed*.031);
  vec2 n=vec2(fbm(q+vec2(5.7,17.2)),fbm(q+vec2(21.8,3.9)))-.5;
  vec2 bent=q+n*1.4;
  vec2 n2=vec2(fbm(bent+vec2(13.0,4.0)),fbm(bent+vec2(2.0,32.0)))-.5;
  vec2 displace=(n*.9+n2*.55)*amount*1.55;
  vec2 location=uv+rotation*displace/ratio;
  vec3 ref=texture(source,clamp(location,0.0,1.0)).rgb;
  vec3 hsv=rgb2hsv(ref);
  float h=hsv.x*6.2831853+angle;
  vec2 colorDir=vec2(cos(h),sin(h))*(.25+hsv.y*.75);
  location+=colorDir*(colorWarp*.24)/ratio;
  frag=texture(source,clamp(location,0.0,1.0));
}`;

const finishFragment = common + `
uniform sampler2D source;
uniform vec2 ratio;
uniform float blurAmount,gloss,grain,grainSize,noiseSeed;
uniform int blurOn,textureOn;
void main(){
  vec3 c=texture(source,uv).rgb;
  if(blurOn==1){
    vec2 eps=vec2(.004)/ratio;
    vec3 dx=texture(source,clamp(uv+vec2(eps.x,0),0.0,1.0)).rgb-texture(source,clamp(uv-vec2(eps.x,0),0.0,1.0)).rgb;
    vec3 dy=texture(source,clamp(uv+vec2(0,eps.y),0.0,1.0)).rgb-texture(source,clamp(uv-vec2(0,eps.y),0.0,1.0)).rgb;
    vec2 g=vec2(dot(dx,vec3(.3,.59,.11)),dot(dy,vec3(.3,.59,.11)));
    vec2 direction=normalize(vec2(-g.y,g.x)+vec2(.00001));
    vec2 delta=direction/ratio*(blurAmount*.045);
    vec3 accum=vec3(0.0);float total=0.0;
    for(int i=-4;i<=4;i++){
      float t=float(i)/4.0,weight=exp(-t*t*2.0);
      accum+=texture(source,clamp(uv+delta*t,0.0,1.0)).rgb*weight;total+=weight;
    }
    c=accum/total;
    float ridge=clamp(length(dx)+length(dy),0.0,.21)*4.45;
    float light=dot(normalize(g+vec2(.00001)),normalize(vec2(-.6,.8)));
    c+=gloss*ridge*(.12+.20*light);
  }
  if(textureOn==1){
    vec2 pixel=floor(gl_FragCoord.xy/max(grainSize,.5));
    float n=(hash(pixel+noiseSeed)-.5)+(hash(pixel.yx+vec2(noiseSeed+91.7,21.3))-.5);
    c+=n*grain;
  }
  frag=vec4(clamp(c,0.0,1.0),1.0);
}`;

export function createGLRenderer(canvas) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  gl.bindVertexArray(gl.createVertexArray());

  function shader(type, code) {
    const s = gl.createShader(type);
    gl.shaderSource(s, code);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  function program(fragment) {
    const p = gl.createProgram();
    const vs = shader(gl.VERTEX_SHADER, vertex), fs = shader(gl.FRAGMENT_SHADER, fragment);
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.linkProgram(p);
    gl.deleteShader(vs); gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const uniforms = new Map();
    return { use: () => gl.useProgram(p), loc: name => { if (!uniforms.has(name)) uniforms.set(name, gl.getUniformLocation(p, name)); return uniforms.get(name); } };
  }

  const base = program(baseFragment), warp = program(warpFragment), finish = program(finishFragment);
  const maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), ...gl.getParameter(gl.MAX_VIEWPORT_DIMS));
  const targets = [];
  let width = 0, height = 0;

  function createTarget() {
    const texture = gl.createTexture(), fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, fb, width: 0, height: 0 };
  }

  function resize(w, h, useWarp) {
    if (w > maxSize || h > maxSize) throw new RenderError('gpuSizeLimit', { max: maxSize });
    if (width !== w || height !== h) {
      canvas.width = width = w; canvas.height = height = h;
    }
    if (!useWarp && targets[1]) {
      const target = targets.pop();
      gl.deleteFramebuffer(target.fb); gl.deleteTexture(target.texture);
    }
    for (let i = 0; i < (useWarp ? 2 : 1); i++) {
      const t = targets[i] ??= createTarget();
      if (t.width === w && t.height === h) continue;
      gl.bindTexture(gl.TEXTURE_2D, t.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new RenderError('gpuMemory');
      t.width = w; t.height = h;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function pass(p, target, input) {
    p.use(); gl.bindFramebuffer(gl.FRAMEBUFFER, target?.fb || null);
    gl.viewport(0, 0, width, height);
    if (input) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, input.texture); gl.uniform1i(p.loc('source'), 0); }
  }
  const draw = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
  const float = (p, name, value) => gl.uniform1f(p.loc(name), value);
  const int = (p, name, value) => gl.uniform1i(p.loc(name), value);
  const vec2 = (p, name, x, y) => gl.uniform2f(p.loc(name), x, y);

  function render(s, w, h) {
    const { warp: useWarp, blur: useBlur, grain: useGrain } = getActiveEffects(s);
    resize(w, h, useWarp);
    const rx = Math.max(1, w / h), ry = Math.max(1, h / w);
    const rgb = new Float32Array(MAX_COLORS * 3), pos = new Float32Array(MAX_COLORS * 2);
    s.colors.forEach((color, i) => {
      const v = Number.parseInt(color.hex.slice(1), 16);
      rgb.set([((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255], i * 3);
      pos.set([color.x, 1 - color.y], i * 2);
    });
    pass(base, targets[0]);
    gl.uniform3fv(base.loc('colors[0]'), rgb); gl.uniform2fv(base.loc('anchors[0]'), pos);
    int(base, 'count', s.colors.length);
    int(base, 'gradientOn', Number(s.enabled.gradient)); int(base, 'textureOn', Number(s.enabled.texture));
    for (const key of ['softness', 'saturation', 'levels']) float(base, key, s[key]);
    draw();

    let source = targets[0];
    if (useWarp) {
      pass(warp, targets[1], source);
      vec2(warp, 'ratio', rx, ry);
      float(warp, 'amount', s.warpAmount); float(warp, 'angle', s.angle * Math.PI / 180);
      for (const key of ['scale', 'detail', 'colorWarp', 'warpSeed']) float(warp, key, s[key]);
      draw();
      source = targets[1];
    }

    pass(finish, null, source);
    vec2(finish, 'ratio', rx, ry);
    int(finish, 'blurOn', Number(useBlur)); int(finish, 'textureOn', Number(useGrain));
    for (const key of ['blurAmount', 'gloss', 'grain', 'grainSize', 'noiseSeed']) float(finish, key, s[key]);
    draw();
  }
  return { render, maxPreviewSize: 1200 };
}
