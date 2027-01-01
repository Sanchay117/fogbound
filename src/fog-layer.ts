import { sun } from "./sky.ts";
import type { CustomLayerInterface, CustomRenderMethodInput, Map as GlMap } from "maplibre-gl";
import { PER_BLOCK, SIDE, centre, getBit, setBit, squareCentre } from "../shared/grid.ts";

const W = 1440; // the view from space: four dots per degree
const H = 720;
const L = 768; // the view from close up: a window that follows the visitor
const MAX_NEW = 6;
const ROLL_MS = 3600;
const FADE_MS = 700;
const EARTH_KM = 6371;

// Smooth 3D noise, worked out once and looked up after that. Much cheaper than computing it per pixel.
const CUBE = 64;
const PERIOD = 8;
let cube: Uint8Array | null = null;
function noiseCube(): Uint8Array {
  if (cube) return cube;
  const g = new Float32Array(PERIOD ** 3 * 3);
  for (let i = 0; i < g.length; i += 3) {
    const z = Math.random() * 2 - 1;
    const t = Math.random() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    g.set([r * Math.cos(t), r * Math.sin(t), z], i);
  }
  const out = new Uint8Array(CUBE ** 3);
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  const step = PERIOD / CUBE;
  let n = 0;
  for (let k = 0; k < CUBE; k++)
    for (let j = 0; j < CUBE; j++)
      for (let i = 0; i < CUBE; i++) {
        const x = i * step, y = j * step, z = k * step;
        const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z);
        const fx = x - X, fy = y - Y, fz = z - Z;
        let v = 0;
        for (let c = 0; c < 8; c++) {
          const a = c & 1, b = (c >> 1) & 1, d = c >> 2;
          const at = ((((Z + d) % PERIOD) * PERIOD + ((Y + b) % PERIOD)) * PERIOD + ((X + a) % PERIOD)) * 3;
          const dot = g[at] * (fx - a) + g[at + 1] * (fy - b) + g[at + 2] * (fz - d);
          v += dot * (a ? fade(fx) : 1 - fade(fx)) * (b ? fade(fy) : 1 - fade(fy)) * (d ? fade(fz) : 1 - fade(fz));
        }
        out[n++] = Math.round((Math.max(-1, Math.min(1, v)) * 0.5 + 0.5) * 255);
      }
  return (cube = out);
}
function noiseTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_3D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, CUBE, CUBE, CUBE, 0, gl.RED, gl.UNSIGNED_BYTE, noiseCube());
  for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}
const NOISE = /* glsl */ `
uniform highp sampler3D u_noise;
float gn(vec3 p){ return texture(u_noise, p/${PERIOD}.).r*2.-1.; }
`;

const FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 v_m;
in vec3 v_s;
uniform sampler2D u_mask;
uniform float u_time;
uniform float u_zoom;
uniform float u_globe;
uniform vec3 u_eye;
uniform vec3 u_sun;
uniform vec4 u_new[${MAX_NEW}];
uniform float u_shell;
uniform float u_horizon;
uniform sampler2D u_local;
uniform vec4 u_win; // middle lon, middle lat, 1/width, 1/height, in radians
uniform float u_near;
uniform float u_lamp;
out vec4 o;
const float PI = 3.14159265359;
${NOISE}
// Octaves slide with the zoom, so the fog has detail from space and from close up.
float fog(vec3 p, float z){
  float w=exp2(z)*1.5;
  vec3 t=u_time*vec3(.011,.004,-.008);
  p+=vec3(gn(p*w+t),gn(p*w+19.3-t),gn(p*w+41.7+t.zxy))*.42/w;
  float k=floor(z), f=fract(z), s=0., n=0.;
  for(int i=0;i<5;i++){
    float a=pow(.56,float(i)-f);
    if(i==0) a*=1.-f;
    if(i==4) a*=f;
    float q=exp2(k+float(i))*2.3;
    s+=a*gn(p*q+float(i)*7.1+u_time*vec3(.02,.006,-.014)*(1.+float(i)*.5)); n+=a;
  }
  return s/n;
}
void main(){
  float lon=v_m.x*2.*PI-PI;
  float lat=2.*atan(exp(PI-2.*PI*v_m.y))-PI*.5;
  vec3 p=vec3(cos(lat)*sin(lon),sin(lat),cos(lat)*cos(lon));
  if(v_m.y<1e-5||v_m.y>1.-1e-5) p=normalize(v_s); // the caps past the edge of a web map
  float z=clamp(u_zoom-1.2,0.,8.);
  if(u_shell>.5){
    // Mist hanging just off the planet: thickest along its edge, fading both ways.
    float f=dot(p,normalize(u_eye));
    float outer=min(.98,u_horizon*1.0659);
    float limb=cos(acos(clamp(u_horizon,0.,1.))-acos(1./1.0659));
    float out_=smoothstep(outer,limb,f);
    float in_=1.-smoothstep(limb,mix(limb,1.,.45),f);
    float m=(f<limb?out_*out_*out_:in_*in_)*(.66+.7*gn(p*3.5+u_time*.03))*u_globe;
    m=clamp(m,0.,1.);
    o=vec4(vec3(.955,.970,.966)*mix(vec3(.66,.73,.85),vec3(1.),smoothstep(-.2,.14,dot(p,u_sun)))*m,m);
    return;
  }
  float a=fog(p,z);
  // Light from the upper left of whatever the visitor is looking at.
  vec3 e=normalize(u_eye), r=normalize(cross(vec3(0,1,0),e)), up=cross(e,r);
  vec3 l=normalize(up*.8-r*.6);
  float b=fog(normalize(p+l*.075*exp2(-z)),z);
  float clear=texture(u_mask,vec2(lon/(2.*PI)+.5,.5-lat/PI)).r;
  if(u_near>0.){
    float dl=mod(lon-u_win.x+PI,2.*PI)-PI;
    vec2 q=vec2(dl*u_win.z+.5,.5-(lat-u_win.y)*u_win.w);
    vec2 in2=step(vec2(0.),q)*step(q,vec2(1.));
    clear=mix(clear,texture(u_local,q).r*in2.x*in2.y,u_near);
    // The visitor's own lantern. Distances are worked out from the chord: acos is too coarse this close.
    if(u_lamp>0.) clear=max(clear,(1.-smoothstep(u_lamp*.62,u_lamp*1.12,2.*asin(min(1.,length(p-e)*.5))))*u_near);
  }
  for(int i=0;i<${MAX_NEW};i++){
    if(u_new[i].w<=0.) continue;
    float d=2.*asin(min(1.,length(p-u_new[i].xyz)*.5));
    clear=max(clear,1.-smoothstep(u_new[i].w*.72,u_new[i].w,d));
  }
  float thick=1.-clear;
  float d=smoothstep(.14,.80,thick+a*mix(1.5,.9,u_globe)*(1.-abs(2.*thick-1.)));
  float lit=clamp(.60+(a-b)*1.9+a*.75,0.,1.);
  vec3 col=mix(vec3(.640,.715,.745),vec3(.955,.968,.962),lit);
  float facing=dot(p,e);
  float edge=mix(1.,smoothstep(u_horizon,mix(u_horizon,1.,.62),facing),u_globe);
  col=mix(vec3(.56,.655,.70),col,.35+.65*edge);
  // A faint shade where fog stands over cleared ground.
  float rim=smoothstep(.0,.5,d)*(1.-smoothstep(.5,1.,d));
  col-=rim*vec3(.10,.07,.06);
  // Night on the far side from the sun, as it is right now.
  col*=mix(vec3(1.),mix(vec3(.50,.58,.74),vec3(1.),smoothstep(-.2,.14,dot(p,u_sun))),u_globe);
  // From space the fog is thin enough to guess at the land below. Close up it is solid.
  float al=d*mix(.985,clamp(.845+a*.34+.10*(1.-smoothstep(u_horizon,mix(u_horizon,1.,.4),facing)),.70,.97),u_globe);
  o=vec4(col*al,al);
}`;

const vert = (prelude: string, define: string) => `#version 300 es
${prelude}
${define}
in vec2 a_m;
in float a_pole;
uniform float u_shell;
uniform vec4 u_rect; // the part of the map this mesh covers
uniform float u_poles;
out vec2 v_m;
out vec3 v_s;
void main(){
  vec2 m=u_rect.xy+a_m*u_rect.zw;
  float pole=a_pole*u_poles;
  v_m=m;
  float lon=m.x*6.28318530718-3.14159265359;
  float lat=2.*atan(exp(3.14159265359-6.28318530718*m.y))-1.57079632679;
  v_s=pole<-1.?vec3(0,1,0):pole>1.?vec3(0,-1,0):vec3(cos(lat)*sin(lon),sin(lat),cos(lat)*cos(lon));
#ifdef GLOBE
  if(u_shell>.5){ gl_Position=interpolateProjection(vec2(m.x,m.y), v_s-globeTileOrigin(), 420000.0); return; }
#endif
  gl_Position=projectTile(m, vec2(0.0, pole));
}`;

type Prog = { p: WebGLProgram; u: (n: string) => WebGLUniformLocation | null };
type Rolling = { xyz: [number, number, number]; radius: number; start: number };
type Fading = { block: number; i: number; start: number; last: number };
const onSphere = (lat: number, lon: number): [number, number, number] => {
  const a = (lat * Math.PI) / 180;
  const o = (lon * Math.PI) / 180;
  return [Math.cos(a) * Math.sin(o), Math.sin(a), Math.cos(a) * Math.cos(o)];
};
const black = (w: number, h: number) => {
  const canvas = Object.assign(document.createElement("canvas"), { width: w, height: h });
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, w, h);
  return { canvas, ctx };
};

export class FogLayer implements CustomLayerInterface {
  id = "fog";
  type = "custom" as const;
  renderingMode = "2d" as const;
  /** How far the visitor's own light reaches, in km. 0 puts it out. */
  lamp = 0;
  private map!: GlMap;
  private progs = new Map<string, Prog>();
  private vao!: WebGLVertexArrayObject;
  private count = 0;
  private tex!: WebGLTexture;
  private localTex!: WebGLTexture;
  private noise!: WebGLTexture;
  private wide = black(W, H);
  private local = black(L, L);
  private dot = document.createElement("canvas");
  private dirty = true;
  private localDirty = true;
  private known = new Map<number, Uint8Array>();
  private levels = new Map<number, number>();
  private win = { lat: 0, lon: 0, span: 0, cos: 1 };
  private rolling: Rolling[] = [];
  private fading: Fading[] = [];
  private buffers: WebGLBuffer[] = [];

  constructor() {
    this.dot.width = this.dot.height = 64;
    const ctx = this.dot.getContext("2d")!;
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "#fff");
    g.addColorStop(0.34, "#fff");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }

  /** How clear whole blocks are, 0 to 255, for the view from space. */
  setLevels(list: [block: number, level: number][]) {
    for (const [block, level] of list) {
      if ((this.levels.get(block) ?? 0) >= level) continue;
      this.levels.set(block, level);
      const { lat, lon } = centre(block);
      // Even one small clearing should show from up here.
      const share = level / 255;
      const ry = (0.72 + 0.75 * share) * (H / 180);
      const rx = ry / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
      const y = ((90 - lat) / 180) * H;
      const x0 = ((lon + 180) / 360) * W;
      this.wide.ctx.globalAlpha = Math.min(1, 0.5 + share * 1.2);
      for (const x of [x0, x0 - W, x0 + W]) if (x + rx > 0 && x - rx < W) this.wide.ctx.drawImage(this.dot, x - rx, y - ry, rx * 2, ry * 2);
      this.dirty = true;
    }
  }

  isOpen(block: number, i: number) {
    const b = this.known.get(block);
    return !!b && getBit(b, i);
  }
  /** Opens small squares. New ones fade in, unless the page is only catching up. */
  open(block: number, list: Iterable<number>, slowly: boolean) {
    let bits = this.known.get(block);
    if (!bits) this.known.set(block, (bits = new Uint8Array(PER_BLOCK / 8)));
    const now = performance.now();
    for (const i of list) {
      if (getBit(bits, i)) continue;
      setBit(bits, i);
      if (slowly && this.fading.length < 600) this.fading.push({ block, i, start: now, last: now });
      else this.stamp(block, i, 1);
    }
  }
  /** The fog rolling back from one point, for a find. */
  roll(lat: number, lon: number, km: number) {
    this.rolling = [...this.rolling.slice(-(MAX_NEW - 1)), { xyz: onSphere(lat, lon), radius: km / EARTH_KM, start: performance.now() }];
  }

  private stamp(block: number, i: number, alpha: number) {
    const { lat, lon, span, cos } = this.win;
    if (!span) return;
    const c = squareCentre(block, i);
    const dl = ((((c.lon - lon + 180) % 360) + 360) % 360) - 180;
    const x = ((dl * cos) / span + 0.5) * L;
    const y = (0.5 - (c.lat - lat) / span) * L;
    const r = ((1.8 / SIDE) * L) / span;
    if (x < -r || y < -r || x > L + r || y > L + r) return;
    this.local.ctx.globalAlpha = alpha;
    this.local.ctx.drawImage(this.dot, x - r, y - r, r * 2, r * 2);
    this.localDirty = true;
  }
  private follow() {
    const zoom = this.map.getZoom();
    if (zoom < 5.5) return;
    const c = this.map.getCenter();
    const cos = Math.cos((c.lat * Math.PI) / 180);
    const tall = (Math.hypot(innerWidth, innerHeight) * 360 * cos) / (512 * 2 ** zoom);
    const span = Math.min(28, Math.max(1.5, 2 ** Math.ceil(Math.log2(tall * 1.5))));
    const w = this.win;
    const dl = ((((c.lng - w.lon + 180) % 360) + 360) % 360) - 180;
    if (span === w.span && Math.abs(c.lat - w.lat) < span * 0.14 && Math.abs(dl * w.cos) < span * 0.14) return;
    this.win = { lat: c.lat, lon: c.lng, span, cos: Math.max(0.05, cos) };
    const { ctx } = this.local;
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, L, L);
    this.localDirty = true;
    for (const [block, bits] of this.known) {
      const b = centre(block);
      const bl = ((((b.lon - c.lng + 180) % 360) + 360) % 360) - 180;
      if (Math.abs(b.lat - c.lat) > span / 2 + 1 || Math.abs(bl * this.win.cos) > span / 2 + 2) continue;
      for (let i = 0; i < PER_BLOCK; i++) if (getBit(bits, i)) this.stamp(block, i, 1);
    }
  }

  onAdd(map: GlMap, gl: WebGL2RenderingContext) {
    this.map = map;
    this.progs.clear(); // it can be added again after the browser took the graphics away, and the old ones are gone then
    const N = 160;
    const verts: number[] = [];
    const idx: number[] = [];
    // One extra row at each end closes the poles, which web maps normally cut off.
    for (let j = -1; j <= N + 1; j++)
      for (let i = 0; i <= N; i++) verts.push(i / N, Math.min(1, Math.max(0, j / N)), j < 0 ? -32768 : j > N ? 32767 : 0);
    const row = N + 1;
    for (let j = 0; j < N + 2; j++)
      for (let i = 0; i < N; i++) {
        const a = j * row + i;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    this.count = idx.length;
    this.vao = gl.createVertexArray()!;
    gl.bindVertexArray(this.vao);
    const vb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8);
    const ib = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.buffers = [vb, ib];
    this.noise = noiseTexture(gl);
    const mask = (wrap: number) => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      return t;
    };
    this.tex = mask(gl.REPEAT);
    this.localTex = mask(gl.CLAMP_TO_EDGE);
    this.dirty = this.localDirty = true;
  }

  onRemove(_: GlMap, gl: WebGL2RenderingContext) {
    for (const { p } of this.progs.values()) gl.deleteProgram(p);
    for (const b of this.buffers) gl.deleteBuffer(b);
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.tex);
    gl.deleteTexture(this.localTex);
    gl.deleteTexture(this.noise);
  }

  private program(gl: WebGL2RenderingContext, sd: CustomRenderMethodInput["shaderData"]): Prog {
    const had = this.progs.get(sd.variantName);
    if (had) return had;
    const p = gl.createProgram()!;
    for (const [type, src] of [[gl.VERTEX_SHADER, vert(sd.vertexShaderPrelude, sd.define)], [gl.FRAGMENT_SHADER, FRAG]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error("Fog shader: " + gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
      gl.deleteShader(s);
    }
    gl.bindAttribLocation(p, 0, "a_m");
    gl.bindAttribLocation(p, 1, "a_pole");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("Fog program: " + gl.getProgramInfoLog(p));
    const at = new Map<string, WebGLUniformLocation | null>();
    const prog = { p, u: (n: string) => (at.has(n) ? at.get(n)! : (at.set(n, gl.getUniformLocation(p, n)), at.get(n)!)) };
    this.progs.set(sd.variantName, prog);
    return prog;
  }

  render(gl: WebGL2RenderingContext, a: CustomRenderMethodInput) {
    const { p, u } = this.program(gl, a.shaderData);
    const d = a.defaultProjectionData;
    const now = performance.now();
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_3D, this.noise);
    gl.uniform1i(u("u_noise"), 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);

    this.follow();
    this.fading = this.fading.filter((f) => {
      const done = now - f.start >= FADE_MS;
      // Laid on a little each frame, which adds up to fully clear.
      this.stamp(f.block, f.i, done ? 1 : Math.min(1, ((now - f.last) / FADE_MS) * 1.6));
      f.last = now;
      return !done;
    });
    const grown = new Float32Array(MAX_NEW * 4);
    this.rolling = this.rolling.filter((g) => now - g.start < ROLL_MS + 1500);
    this.rolling.forEach((g, i) => {
      const t = Math.min(1, (now - g.start) / ROLL_MS);
      grown.set([...g.xyz, (1 - (1 - t) ** 3) * g.radius], i * 4);
    });
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (this.dirty) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this.wide.canvas);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.localTex);
    if (this.localDirty) gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this.local.canvas);
    gl.activeTexture(gl.TEXTURE0);
    this.dirty = this.localDirty = false;
    const zoom = this.map.getZoom();
    const close = zoom > 5.5;
    gl.uniform1i(u("u_local"), 2);
    const rad = Math.PI / 180;
    gl.uniform4f(u("u_win"), this.win.lon * rad, this.win.lat * rad, this.win.cos / (this.win.span * rad || 1), 1 / (this.win.span * rad || 1));
    gl.uniform1f(u("u_near"), this.win.span ? Math.max(0, Math.min(1, (zoom - 5.6) / 1.2)) : 0);
    gl.uniform1f(u("u_lamp"), this.lamp / EARTH_KM);
    // From space the mesh wraps the planet. Close up it covers only what is on screen, so it stays exact.
    if (close) {
      const c = this.map.getCenter();
      const wide = Math.min(1, (Math.hypot(innerWidth, innerHeight) * 1.7) / (512 * 2 ** zoom));
      const y = 0.5 - Math.log(Math.tan(Math.PI / 4 + (c.lat * rad) / 2)) / (2 * Math.PI);
      const top = Math.max(0, y - wide / 2);
      gl.uniform4f(u("u_rect"), c.lng / 360 + 0.5 - wide / 2, top, wide, Math.min(1, y + wide / 2) - top);
    } else gl.uniform4f(u("u_rect"), 0, 0, 1, 1);
    gl.uniform1f(u("u_poles"), close ? 0 : 1);
    gl.uniformMatrix4fv(u("u_projection_matrix"), false, d.mainMatrix as Float32List);
    gl.uniformMatrix4fv(u("u_projection_fallback_matrix"), false, d.fallbackMatrix as Float32List);
    gl.uniform4f(u("u_projection_tile_mercator_coords"), ...d.tileMercatorCoords);
    gl.uniform4f(u("u_projection_clipping_plane"), ...d.clippingPlane);
    gl.uniform4f(u("u_projection_tile_origin"), ...d.tileOrigin);
    gl.uniform2f(u("u_projection_tile_origin_position"), ...d.tileOriginPosition);
    gl.uniform1f(u("u_projection_transition"), d.projectionTransition);
    const c = this.map.getCenter();
    const la = (c.lat * Math.PI) / 180;
    const lo = (c.lng * Math.PI) / 180;
    const s = sun();
    gl.uniform3f(u("u_sun"), Math.cos(s.lat * rad) * Math.sin(s.lon * rad), Math.sin(s.lat * rad), Math.cos(s.lat * rad) * Math.cos(s.lon * rad));
    gl.uniform3f(u("u_eye"), Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
    const [px, py, pz, pw] = d.clippingPlane;
    gl.uniform1f(u("u_horizon"), Math.max(0, Math.min(0.97, -pw / (Math.hypot(px, py, pz) || 1))));
    gl.uniform1i(u("u_mask"), 0);
    gl.uniform1f(u("u_time"), (now / 1000) % 3600);
    gl.uniform1f(u("u_zoom"), this.map.getZoom());
    gl.uniform1f(u("u_globe"), Math.max(0, Math.min(1, (5 - this.map.getZoom()) / 2)));
    gl.uniform4fv(u("u_new"), grown);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(u("u_shell"), 0);
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    if (this.map.getZoom() < 5) {
      gl.uniform1f(u("u_shell"), 1);
      gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.bindVertexArray(null);
  }
}

/** The fog you fall through: a full-screen layer that thickens, then parts. */
export class Veil {
  density = 0;
  private gl: WebGL2RenderingContext | null;
  private p: WebGLProgram | null = null;
  constructor(private canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true });
    // The browser can take the graphics away and give them back. Without preventDefault it never gives them back.
    canvas.addEventListener("webglcontextlost", (e) => (e.preventDefault(), (this.p = null)));
    canvas.addEventListener("webglcontextrestored", () => this.build());
    this.build();
  }
  private build() {
    const gl = this.gl;
    if (!gl) return;
    const p = gl.createProgram()!;
    const src = [
      [gl.VERTEX_SHADER, `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0,1);}`],
      [gl.FRAGMENT_SHADER, `#version 300 es
precision highp float;uniform vec2 r;uniform float t,d;out vec4 o;${NOISE}
void main(){vec2 q=(gl_FragCoord.xy-.5*r)/min(r.x,r.y);float s=0.,k=1.,am=.55;
vec3 p=vec3(q*(1.6-t*.14),t*.35);for(int i=0;i<5;i++){s+=am*gn(p*k);k*=2.05;am*=.52;}
float m=length(q);float a=smoothstep(1.-d*1.35,1.35-d*1.1,.55+s*.75+m*.28*(1.-d));
vec3 c=mix(vec3(.70,.765,.785),vec3(.955,.968,.962),clamp(.62+s*.9,0.,1.));o=vec4(c*a,a);}`],
    ] as const;
    for (const [type, code] of src) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error("Veil shader:", gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    noiseTexture(gl);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const at = gl.getAttribLocation(p, "a");
    gl.enableVertexAttribArray(at);
    gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
    this.p = p;
  }
  draw(now: number) {
    const on = this.density > 0.002;
    this.canvas.style.visibility = on ? "visible" : "hidden";
    const gl = this.gl;
    if (!on || !gl || !this.p) return;
    const w = Math.round(innerWidth / 2);
    const h = Math.round(innerHeight / 2);
    if (this.canvas.width !== w || this.canvas.height !== h) Object.assign(this.canvas, { width: w, height: h });
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.p);
    gl.uniform2f(gl.getUniformLocation(this.p, "r"), w, h);
    gl.uniform1f(gl.getUniformLocation(this.p, "t"), (now / 1000) % 600);
    gl.uniform1f(gl.getUniformLocation(this.p, "d"), this.density);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
