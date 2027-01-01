import type { CustomLayerInterface, CustomRenderMethodInput, Map as GlMap } from "maplibre-gl";
import { centre } from "../shared/grid.ts";

const W = 1440; // mask size: four dots per degree
const H = 720;
const MAX_NEW = 12;
const GROW_MS = 2600;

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
uniform vec4 u_new[${MAX_NEW}];
uniform float u_shell;
uniform float u_horizon;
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
    o=vec4(vec3(.955,.970,.966)*m,m);
    return;
  }
  float a=fog(p,z);
  // Light from the upper left of whatever the visitor is looking at.
  vec3 e=normalize(u_eye), r=normalize(cross(vec3(0,1,0),e)), up=cross(e,r);
  vec3 l=normalize(up*.8-r*.6);
  float b=fog(normalize(p+l*.075*exp2(-z)),z);
  float clear=texture(u_mask,vec2(lon/(2.*PI)+.5,.5-lat/PI)).r;
  for(int i=0;i<${MAX_NEW};i++){
    if(u_new[i].w<=0.) continue;
    float d=acos(clamp(dot(p,u_new[i].xyz),-1.,1.));
    clear=max(clear,1.-smoothstep(u_new[i].w*.45,u_new[i].w,d));
  }
  float thick=1.-clear;
  float d=smoothstep(.14,.80,thick+a*.9*(1.-abs(2.*thick-1.)));
  float lit=clamp(.60+(a-b)*1.9+a*.75,0.,1.);
  vec3 col=mix(vec3(.640,.715,.745),vec3(.955,.968,.962),lit);
  float facing=dot(p,e);
  float edge=mix(1.,smoothstep(u_horizon,mix(u_horizon,1.,.62),facing),u_globe);
  col=mix(vec3(.56,.655,.70),col,.35+.65*edge);
  // A faint shade where fog stands over cleared ground.
  float rim=smoothstep(.0,.5,d)*(1.-smoothstep(.5,1.,d));
  col-=rim*vec3(.10,.07,.06);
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
out vec2 v_m;
out vec3 v_s;
void main(){
  v_m=a_m;
  float lon=a_m.x*6.28318530718-3.14159265359;
  float lat=2.*atan(exp(3.14159265359-6.28318530718*a_m.y))-1.57079632679;
  v_s=a_pole<-1.?vec3(0,1,0):a_pole>1.?vec3(0,-1,0):vec3(cos(lat)*sin(lon),sin(lat),cos(lat)*cos(lon));
#ifdef GLOBE
  if(u_shell>.5){ gl_Position=interpolateProjection(vec2(a_m.x,a_m.y), v_s-globeTileOrigin(), 420000.0); return; }
#endif
  gl_Position=projectTile(a_m, vec2(0.0, a_pole));
}`;

type Prog = { p: WebGLProgram; u: (n: string) => WebGLUniformLocation | null };
type Growing = { cell: number; xyz: [number, number, number]; start: number };

export class FogLayer implements CustomLayerInterface {
  id = "fog";
  type = "custom" as const;
  renderingMode = "2d" as const;
  private map!: GlMap;
  private progs = new Map<string, Prog>();
  private vao!: WebGLVertexArrayObject;
  private count = 0;
  private tex!: WebGLTexture;
  private noise!: WebGLTexture;
  private canvas = Object.assign(document.createElement("canvas"), { width: W, height: H });
  private ctx = this.canvas.getContext("2d")!;
  private dirty = true;
  private growing: Growing[] = [];
  private buffers: WebGLBuffer[] = [];

  constructor() {
    this.ctx.fillStyle = "#000";
    this.ctx.fillRect(0, 0, W, H);
  }

  /** Marks squares as clear. New ones open up slowly, the rest are simply already open. */
  open(cells: number[], slowly: boolean) {
    for (const cell of cells) {
      if (slowly && this.growing.length < MAX_NEW) {
        const { lat, lon } = centre(cell);
        const a = (lat * Math.PI) / 180;
        const o = (lon * Math.PI) / 180;
        this.growing.push({ cell, start: performance.now(), xyz: [Math.cos(a) * Math.sin(o), Math.sin(a), Math.cos(a) * Math.cos(o)] });
      } else this.bake(cell);
    }
    this.map?.triggerRepaint();
  }

  private bake(cell: number) {
    const { lat, lon } = centre(cell);
    const y = ((90 - lat) / 180) * H;
    const ry = 1.45 * (H / 180);
    const rx = ry / Math.max(0.05, Math.cos((lat * Math.PI) / 180));
    const x0 = ((lon + 180) / 360) * W;
    for (const x of [x0, x0 - W, x0 + W]) {
      if (x + rx < 0 || x - rx > W) continue;
      this.ctx.save();
      this.ctx.translate(x, y);
      this.ctx.scale(rx, ry);
      const g = this.ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, "#fff");
      g.addColorStop(0.45, "#fff");
      g.addColorStop(1, "rgba(255,255,255,0)");
      this.ctx.fillStyle = g;
      this.ctx.fillRect(-1, -1, 2, 2);
      this.ctx.restore();
    }
    this.dirty = true;
  }

  onAdd(map: GlMap, gl: WebGL2RenderingContext) {
    this.map = map;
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
    this.tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.dirty = true;
  }

  onRemove(_: GlMap, gl: WebGL2RenderingContext) {
    for (const { p } of this.progs.values()) gl.deleteProgram(p);
    for (const b of this.buffers) gl.deleteBuffer(b);
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.tex);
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

    const grown = new Float32Array(MAX_NEW * 4);
    this.growing = this.growing.filter((g, i) => {
      const t = Math.min(1, (now - g.start) / GROW_MS);
      const ease = 1 - (1 - t) ** 3;
      grown.set([...g.xyz, ease * 1.45 * (Math.PI / 180)], i * 4);
      if (t < 1) return true;
      this.bake(g.cell);
      return false;
    });
    if (this.dirty) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, this.canvas);
      this.dirty = false;
    }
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
